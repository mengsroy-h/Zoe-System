import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { acceptFixtureSession } from './helpers/accepted-session';
/**
 * «✏️ បំពេញ» ពីជួរ «📥» ៖ កញ្ចប់ដែល Server មិនបានរក្សាទុក ត្រូវនៅក្នុងជួរ ឬត្រឡប់មកជួរវិញ (A836) · សំណើ Supabase ដែលដាច់មុនដល់ Server (A837)។
 *
 * តេស្តនេះដើរ `fillScanQueueRow()` · `triggerScanAction()` · `confirmPhone()` · ភស្តុតាងស្កេន · ការស្តារ ពិត។ ក្លែងតែ Firebase/Supabase SDK
 * (ឃ្លាំងក្នុងអង្គចងចាំ) និង ZTO upstream។ ច្បាប់ Supabase ពិតវាស់ក្នុង `supabase-scan-commit.pg.test.ts` ៖ តេស្តនេះមិនបញ្ជាក់វាទេ។
 */

import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, scanState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { SCAN_QUEUE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { autoLookupFailureAt, autoLookupInFlight, lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { resetBatchScan } from '../../../../ZoeW/src/features/batch-scan';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { confirmPhone, triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { SCAN_QUEUE_MODE, fillScanQueueRow, importScanQueue, resetScanQueue, restoreScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { claimScanOperation, resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { pendingScanScope, preparePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import * as toast from '../../../../ZoeW/src/ui/toast';

const nodeRequire = createRequire(import.meta.url);
const fn = nodeRequire(path.resolve(__dirname, '../../../../ZoeW', 'netlify', 'functions', '_shared', 'zto-order-detail-core.cjs'));
const KEY = 'scan-queue-proxy-key-0123456789ab';
const ZTO_URL = 'https://example.invalid/.netlify/functions/zto-order-detail?barcode={barcode}';
const H = 'zoew_scan_history_cod_dod';
const R = 'zoew_barcode_registry';
const A2 = '77130500000102';
const A3 = '77130500000103';

let memory: ReturnType<typeof createScanMemorySdk>;
let upstream: Record<string, any>;
let toasts: string[];
const savedEnv = { ZTO_PROXY_KEY: process.env.ZTO_PROXY_KEY, ZTO_AUTHORIZATION: process.env.ZTO_AUTHORIZATION };

function lookupConfig(extra: Record<string, unknown> = {}) {
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({
        enabled: true, fastMode: true, url: ZTO_URL, phoneField: 'phone', codField: 'cod', dodField: 'dod', ...extra
    }));
}

async function functionResponse(href: string): Promise<Response> {
    const url = new URL(href);
    const query: Record<string, string> = {};
    url.searchParams.forEach((value, name) => { query[name] = value; });
    const out = await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: query });
    return new Response(out.body, { status: out.statusCode, headers: { 'content-type': 'application/json' } });
}

function upstreamResponse(href: string, init: any) {
    const sent = href + ' ' + String(init && init.body || '');
    const code = Object.keys(upstream).find((c) => sent.includes(c)) || '';
    const data = upstream[code] || null;
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ success: true, data }) };
}

async function settle(rounds = 40) {
    for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function heldEvidence() {
    return createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope()) as any[];
}

function row(code: string) {
    return scanQueueState.rows.find((r) => r.code === code);
}

function historyOwning(code: string): any {
    return Object.values(memory.get(H) || {}).find((item: any) => (item.barcodes || []).some((b: any) => b.code === code));
}

function signInAs(uid: string, url = 'https://scan-queue-fixture.firebaseio.com') {
    const options = { databaseURL: url };
    firebaseState.db = { name: 'scan-queue-' + uid + '-' + url, app: { options } } as any;
    firebaseState.auth = { currentUser: { uid }, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options;
    firebaseState.authGeneration++;
    acceptFixtureSession();
}

beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    process.env.ZTO_PROXY_KEY = KEY;
    process.env.ZTO_AUTHORIZATION = 'Bearer scan-queue-test';
    fn.resetCachesForTests();
    upstream = {};
    toasts = [];
    appLocalStore.clear();
    lookupConfig();
    clearCustomerDataTableCache();
    lookupFastCache.clear();
    autoLookupFailureAt.clear();
    autoLookupInFlight.clear();
    resetScanQueue();
    resetBatchScan();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    uiState.modalStack = [];
    uiState.entryScanMode = 'parcel';
    scanState.pendingBarcode = '';
    firebaseState.serverClockTrusted = true;
    firebaseState.sessionExpiryCheck = 'live';
    memory = createScanMemorySdk();
    firebaseState.fb = memory.sdk as any;
    firebaseState.dbRefHistory = { path: H } as any;
    signInAs('queue-owner');
    for (const name of ['modalPhoneInput', 'modalCodInput', 'modalDodInput', 'modalLockerInput'] as const) refTo(name)(document.createElement('input'));
    vi.spyOn(toast, 'showToast').mockImplementation((m: any) => { toasts.push(String(m)); return 0; });
    vi.stubGlobal('fetch', vi.fn(async (href: any, init: any) => {
        const text = String(href);
        if (text.startsWith('https://example.invalid/')) return functionResponse(text);
        return upstreamResponse(text, init);
    }));
});

afterEach(() => {
    resetScanQueue();
    resetBatchScan();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    appLocalStore.clear();
    for (const name of ['modalPhoneInput', 'modalCodInput', 'modalDodInput', 'modalLockerInput'] as const) refTo(name)(null);
    if (savedEnv.ZTO_PROXY_KEY === undefined) delete process.env.ZTO_PROXY_KEY; else process.env.ZTO_PROXY_KEY = savedEnv.ZTO_PROXY_KEY;
    if (savedEnv.ZTO_AUTHORIZATION === undefined) delete process.env.ZTO_AUTHORIZATION; else process.env.ZTO_AUTHORIZATION = savedEnv.ZTO_AUTHORIZATION;
    uiState.isModalOpen = false;
    uiState.modalStack = [];
});

/**
 * ⛔ ភស្តុតាងបិទជា «មិនបានរក្សាទុក» ➜ កញ្ចប់នៅក្នុងជួរតាមសភាពដើម (គ្មានលេខទូរស័ព្ទ ➜ មិនក្លាយជា «រកឃើញ»)។
 *    លទ្ធផលមិនទាន់ដឹង ➜ ចេញពីជួរ រហូតការស្តារផ្ទៀងចប់ ៖ មិនបានរក្សាទុក ➜ ត្រឡប់មកវិញ · បានរក្សាទុក ➜ ចូលប្រវត្តិ។
 */
type Answer = string | null | 'lost';
let sent = 0;
const server = (answer: () => Answer, gate?: Promise<any>) => new Proxy(memory.sdk as any, { get(target, key) {
    if (key === '__supabase') return true;
    if (key === 'commitScanOperations') return async (_db: any, items: any[]) => {
        sent += items.length;
        if (gate) await gate;
        const status = answer();
        if (status === 'lost') throw new TypeError('Failed to fetch');
        if (status === null) return null;
        return { ok: true, seq: 1, startSeq: 1, now: Date.now(), docs: [], results: items.map((item: any) => ({ opId: item.opId, status, reason: 'row_active' })) };
    };
    return Reflect.get(target, key);
} }) as any;
const failing = (root: string, down: () => boolean, method = 'runTransaction') => new Proxy(memory.sdk as any, { get(target, key) {
    const real = Reflect.get(target, key);
    if (key !== method) return real;
    return (ref: any, ...rest: any[]) => (down() && String(ref.path).startsWith(root + '/')
        ? Promise.reject(Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' })) : (real as any)(ref, ...rest));
} }) as any;
const openFill = async (code = A3) => {
    upstream = { [code]: { billCode: code, consigneeMobile: '', agentAmount: 2, recSite: 'Guangzhou' } };
    triggerScanAction(code);
    await settle();
    fillScanQueueRow(code);
    await settle();
    setFieldValue('modalPhoneInput', '081000103');
};
const late = async (fb: any, open: () => void) => {
    firebaseState.fb = fb;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pressed = confirmPhone(false);
    await vi.advanceTimersByTimeAsync(15001);
    await pressed;
    vi.useRealTimers();
    expect(codes(), 'មិនទាន់ដឹងលទ្ធផល ➜ ចេញពីជួរ').toEqual([]);
    open();
    await settle();
};
const codes = () => scanQueueState.rows.map((r) => r.code);
const storedCodes = () => (JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY) || '{"queues":[]}').queues || []).flatMap((q: any) => q.codes);
const recover = async () => { for (let i = 0; i < 3; i++) { await resumePendingScanOperations(); await settle(); } };
const backInQueue = () => {
    expect(historyOwning(A3), 'មិនចូលប្រវត្តិ').toBeFalsy();
    expect(heldEvidence(), 'គ្មានភស្តុតាងជាប់').toEqual([]);
    expect(codes(), 'កញ្ចប់មិនបាត់ពីជួរ ៖ ' + toasts.join(' | ')).toEqual([A3]);
    expect(row(A3)!.state, 'គ្មានលេខទូរស័ព្ទ ➜ នៅ «⚠️» មិនមែន «រកឃើញ»').toBe('missing');
    expect(storedCodes(), 'បិទបើក App ➜ នៅតែមាន').toEqual([A3]);
};
const gated = (status: Answer) => {
    let open!: (v?: any) => void;
    const fb = server(() => status, new Promise((r) => { open = r; }));
    return [fb, open] as const;
};

describe('ជួរ «📥» ៖ កញ្ចប់បំពេញដោយដៃ ដែល Server មិនបានរក្សាទុក (A836)', () => {
    it.each(['busy', 'held', 'failed', 'bad_request'])('Supabase ឆ្លើយទាន់ពេល «%s» ➜ នៅក្នុងជួរ', async (status) => {
        await openFill();
        firebaseState.fb = server(() => status);
        await confirmPhone(false);
        await settle();
        backInQueue();
    });

    it.each(['busy', 'held', 'failed', 'bad_request', null])('Supabase ឆ្លើយក្រោយ ១៥ វិនាទី «%s» ➜ ត្រឡប់មកជួរ', async (status) => {
        await openFill();
        const [fb, open] = gated(status);
        await late(fb, open);
        backInQueue();
    });

    it('Firebase ៖ Server បដិសេធការសរសេរប្រវត្តិ (operation cancelled) ➜ នៅក្នុងជួរ', async () => {
        await openFill();
        firebaseState.fb = failing(H, () => true);
        await confirmPhone(false);
        await settle();
        backInQueue();
    });

    it('Firebase ៖ ការអានដំបូងបរាជ័យ មុនផ្ញើអ្វី ➜ ភស្តុតាងបិទភ្លាម ➜ នៅក្នុងជួរ', async () => {
        await openFill();
        firebaseState.fb = failing('zoew_scan_operations', () => true, 'get');
        await confirmPhone(false);
        await settle();
        backInQueue();
    });

    it('Firebase ៖ កញ្ចប់ចេញពីជួររួច (អស់ពេល) ហើយការអានដំបូងបរាជ័យក្រោយនោះ ➜ ភស្តុតាងបិទ ➜ ត្រឡប់មកជួរ', async () => {
        upstream = { [A3]: { billCode: A3, consigneeMobile: '', agentAmount: 2, recSite: 'Guangzhou' } };
        firebaseState.fb = failing('zoew_scan_operations', () => true, 'get');
        const handle = preparePendingScan(A3, 2, 0, 0, SCAN_QUEUE_MODE, 2);
        expect(codes()).toEqual([]);
        expect(await claimScanOperation(handle, A3)).toBe('unknown');
        await settle();
        backInQueue();
    });

    it('Firebase ៖ ផ្ទៀង Barcode ស្ទួនមិនបាន ➜ ការស្តារផ្ទៀងថាមិនបានរក្សាទុក ➜ ត្រឡប់មកជួរ', async () => {
        await openFill();
        let down = true;
        firebaseState.fb = failing(R, () => down);
        await confirmPhone(false);
        await settle();
        expect(heldEvidence()).toHaveLength(1);
        down = false;
        await recover();
        backInQueue();
    });

    it('បិទបើក App ចន្លោះនោះ ➜ ការស្តារដាក់កញ្ចប់ត្រឡប់មកជួរ', async () => {
        await openFill();
        let down = true;
        firebaseState.fb = failing(R, () => down);
        await confirmPhone(false);
        await settle();
        resetScanQueue();
        restoreScanQueue();
        expect(codes()).toEqual([]);
        resetScanQueue();
        down = false;
        await recover();
        backInQueue();
    });

    it('Supabase ៖ សំណើដាច់មុនដល់ Server ➜ ភ្ជាប់វិញ ➜ ត្រឡប់មកជួរ (A837)', async () => {
        await openFill();
        firebaseState.fb = server(() => 'lost');
        await confirmPhone(false);
        await settle();
        expect(codes()).toEqual([]);
        expect(heldEvidence()).toHaveLength(1);
        await recover();
        backInQueue();
    });

    it('កញ្ចប់ត្រឡប់មកវិញ ➜ បំពេញម្តងទៀត ➜ ចូលប្រវត្តិម្តងគត់ ហើយចេញពីជួរ', async () => {
        await openFill();
        firebaseState.fb = failing(H, () => true);
        await confirmPhone(false);
        await settle();
        backInQueue();
        firebaseState.fb = memory.sdk as any;
        fillScanQueueRow(A3);
        await settle();
        setFieldValue('modalPhoneInput', '081000103');
        await confirmPhone(false);
        await settle();
        expect(codes()).toEqual([]);
        expect(historyOwning(A3)).toMatchObject({ phone: '081000103', count: 1 });
        const ledger = Object.values(memory.get('zoew_daily_revenue_cod_dod') || {}) as any[];
        expect(ledger.map((day) => [day.codDollar, day.totalCount])).toEqual([[2, 1]]);
    });

    it('«📥 បញ្ចូល» ៖ Supabase ឆ្លើយក្រោយ ៣០ វិនាទី «bad_request» ➜ ត្រឡប់មកជួរ ដូច «busy»', async () => {
        upstream = { [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 2, recSite: 'Shenzhen' } };
        triggerScanAction(A2);
        await settle();
        const [fb, open] = gated('bad_request');
        firebaseState.fb = fb;
        sent = 0;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const importing = importScanQueue();
        await vi.waitFor(() => expect(sent, 'សំណើចេញទៅ Server ហើយ ➜ ម៉ោងរង់ចាំ ៣០ វិនាទីចាប់ផ្តើម').toBe(1));
        await vi.advanceTimersByTimeAsync(30001);
        await importing;
        vi.useRealTimers();
        expect(codes()).toEqual([]);
        open();
        await settle();
        expect(codes()).toEqual([A2]);
        expect(heldEvidence()).toEqual([]);
        expect(toasts.join(' | ')).toContain('មិនបានរក្សាទុក 1 កញ្ចប់');
    });

    describe('control ៖ ផ្លូវដែលមិនត្រូវប្រែ', () => {
        it('រក្សាទុកបាន ➜ ចេញពីជួរ', async () => {
            await openFill();
            await confirmPhone(false);
            await settle();
            expect(historyOwning(A3)).toBeTruthy();
            expect(codes()).toEqual([]);
            expect(storedCodes()).toEqual([]);
        });

        it('Supabase ឆ្លើយ «in_progress» ➜ មិនទាន់ដឹង ៖ ចេញពីជួរ · ភស្តុតាងនៅ', async () => {
            await openFill();
            firebaseState.fb = server(() => 'in_progress');
            await confirmPhone(false);
            await settle();
            expect(codes()).toEqual([]);
            expect(heldEvidence()).toHaveLength(1);
        });

        it('Supabase ឆ្លើយក្រោយ ១៥ វិនាទី «taken» ➜ កញ្ចប់មានក្នុងប្រព័ន្ធរួច ៖ មិនត្រឡប់មកជួរ', async () => {
            await openFill();
            const [fb, open] = gated('taken');
            await late(fb, open);
            expect(codes()).toEqual([]);
            expect(heldEvidence()).toEqual([]);
        });

        it.each(['ទាន់ពេល', 'ក្រោយ ១៥ វិនាទី'])('ផ្ទាំងស្កេនធម្មតា (មិនមែនពីជួរ) មិនបានរក្សាទុក %s ➜ មិនដាក់អ្វីចូលជួរ', async (when) => {
            lookupConfig({ enabled: false });
            triggerScanAction(A2);
            await settle();
            setFieldValue('modalPhoneInput', '081000102');
            const [fb, open] = gated('busy');
            if (when === 'ទាន់ពេល') {
                firebaseState.fb = server(() => 'busy');
                await confirmPhone(false);
                await settle();
            } else await late(fb, open);
            expect(codes()).toEqual([]);
            expect(storedCodes()).toEqual([]);
            expect(heldEvidence()).toEqual([]);
        });
    });
});
