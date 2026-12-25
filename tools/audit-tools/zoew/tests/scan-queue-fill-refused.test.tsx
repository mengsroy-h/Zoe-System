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
import { SCAN_QUEUE_MODE, enqueueScannedBarcodes, fillScanQueueRow, importScanQueue, removeScanQueueRow, resetScanQueue, returnCancelledScan, restoreScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { endScanFlow } from '../../../../ZoeW/src/features/session';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { claimScanOperation, resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { notePendingScan, pendingScanScope, preparePendingScan, releasePendingScan } from '../../../../ZoeW/src/services/scan-pending';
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
const backInQueue = (typed = true) => {
    expect(historyOwning(A3), 'មិនចូលប្រវត្តិ').toBeFalsy();
    expect(heldEvidence(), 'គ្មានភស្តុតាងជាប់').toEqual([]);
    expect(codes(), 'កញ្ចប់មិនបាត់ពីជួរ ៖ ' + toasts.join(' | ')).toEqual([A3]);
    if (typed) expect(row(A3), 'លេខដែលវាយ នៅជាមួយកញ្ចប់').toMatchObject({ state: 'found', phone: '081000103' });
    else expect(row(A3)!.state, 'គ្មានលេខទូរស័ព្ទ ➜ នៅ «⚠️» មិនមែន «រកឃើញ»').toBe('missing');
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
        backInQueue(false);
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
        backInQueue(false);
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
    }, 20000);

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

    describe('លេខ និងតម្លៃដែលបុគ្គលិកវាយ នៅជាមួយកញ្ចប់ ៖ «📥 បញ្ចូល» មិនរក្សាទុកតម្លៃចាស់ពី Lookup', () => {
        const SHEET = 'https://script.google.com/macros/s/AKfycbFILLKEEPFILLKEEP/exec?code={barcode}';
        const edit = async (phone: string, cod: string, ...others: string[]) => {
            lookupConfig({ url: SHEET });
            vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ found: true, phone: '081000101', cod: 2, dod: 0 }), { status: 200 })));
            [A2, ...others].forEach((code) => triggerScanAction(code));
            await settle();
            expect(row(A2)).toMatchObject({ state: 'found', phone: '081000101', cod: 2 });
            fillScanQueueRow(A2);
            await settle();
            setFieldValue('modalPhoneInput', phone);
            setFieldValue('modalCodInput', cod);
        };
        const importTyped = async (days = [[7, 1]]) => {
            expect(row(A2)).toMatchObject({ state: 'found', phone: '081000999', cod: 7, note: expect.stringContaining('បញ្ចូលមិនបាន') });
            firebaseState.fb = memory.sdk as any;
            await importScanQueue();
            await settle();
            expect(historyOwning(A2)).toMatchObject({ phone: '081000999', cod: 7 });
            const ledger = Object.values(memory.get('zoew_daily_revenue_cod_dod') || {}) as any[];
            expect(ledger.map((day) => [day.codDollar, day.totalCount])).toEqual(days);
            expect(codes()).toEqual([]);
        };
        const heldWrite = () => {
            let open!: () => void;
            const gate = new Promise<void>((resolve) => { open = resolve; });
            let first = true;
            const fb = new Proxy(memory.sdk as any, { get(target, key) {
                const real = Reflect.get(target, key);
                if (key !== 'runTransaction') return real;
                return async (ref: any, ...rest: any[]) => {
                    if (!first || !String(ref.path).startsWith(H + '/')) return (real as any)(ref, ...rest);
                    first = false;
                    await gate;
                    throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
                };
            } }) as any;
            return [fb, open] as const;
        };

        it.each(['busy', 'failed'])('ឆ្លើយទាន់ពេល «%s»', async (status) => {
            await edit('081000999', '7');
            firebaseState.fb = server(() => status);
            await confirmPhone(false);
            await settle();
            await importTyped();
        });

        it('ឆ្លើយក្រោយ ១៥ វិនាទី «busy»', async () => {
            await edit('081000999', '7');
            const [fb, open] = gated('busy');
            await late(fb, open);
            await importTyped();
        });

        it('Lookup មិនឆ្លើយ (គ្មានប្រភព) ➜ បំពេញដោយដៃ ➜ មិនបានរក្សាទុក ➜ «📥 បញ្ចូល» ប្រើតម្លៃដែលវាយ', async () => {
            lookupConfig({ url: SHEET });
            vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
            triggerScanAction(A2);
            await vi.waitFor(() => expect(row(A2)?.state).toBe('retry'), { timeout: 4000 });
            fillScanQueueRow(A2);
            await settle();
            setFieldValue('modalPhoneInput', '081000999');
            setFieldValue('modalCodInput', '7');
            firebaseState.fb = server(() => 'busy');
            await confirmPhone(false);
            await settle();
            await importTyped();
        });

        it('«រំលង» (គ្មានលេខ) ហើយមិនបានរក្សាទុក ➜ «⚠️» ឲ្យបំពេញម្តងទៀត មិនប្រើលេខចាស់', async () => {
            await edit('081000999', '7');
            firebaseState.fb = server(() => 'busy');
            await confirmPhone(true);
            await settle();
            expect(row(A2)).toMatchObject({ state: 'missing', phone: '', cod: 7 });
        });

        it('Firebase ៖ ផ្ទាំងបិទហើយ តែកំពុងរក្សាទុក ➜ «📥 បញ្ចូល» បញ្ចូលតែកញ្ចប់ផ្សេង មិនយកកញ្ចប់នេះដោយតម្លៃចាស់', async () => {
            await edit('081000999', '7', A3);
            const [fb, open] = heldWrite();
            firebaseState.fb = fb;
            const pressed = confirmPhone(false);
            await settle();
            expect(uiState.isModalOpen, 'ផ្ទាំងបិទហើយ').toBe(false);
            expect(row(A2)).toMatchObject({ state: 'saving', phone: '081000999', cod: 7 });
            await importScanQueue();
            await settle();
            expect(historyOwning(A3)).toBeTruthy();
            expect(row(A2)?.state, 'ការបញ្ចូលកញ្ចប់ផ្សេងចប់ ➜ កញ្ចប់នេះនៅ «កំពុងរក្សាទុក»').toBe('saving');
            expect(heldEvidence().map((entry) => entry.barcode)).toEqual([A2]);
            open();
            await pressed;
            await settle();
            await importTyped([[9, 2]]);
        }, 20000);

        it('បំពេញ ➜ មិនបានរក្សាទុក ➜ «📥 បញ្ចូល» អស់ពេល ➜ ត្រឡប់មកជួរ ➜ តម្លៃដែលវាយនៅដដែល', async () => {
            await edit('081000999', '7');
            firebaseState.fb = server(() => 'busy');
            await confirmPhone(false);
            await settle();
            firebaseState.fb = server(() => 'lost');
            await importScanQueue();
            await settle();
            expect(codes()).toEqual([]);
            await recover();
            await importTyped();
        });

        it.each([['ម្តងមួយ', () => { triggerScanAction(A2); }], ['ជាបាច់', () => { enqueueScannedBarcodes([A2]); }]])('ស្កេនថ្មី %s ➜ តម្លៃពី Lookup មិនមែនតម្លៃវាយលើកមុន', async (_name, rescan) => {
            await edit('081000999', '7');
            firebaseState.fb = server(() => 'busy');
            await confirmPhone(false);
            await settle();
            removeScanQueueRow(A2);
            firebaseState.fb = memory.sdk as any;
            rescan();
            await settle();
            expect(row(A2)).toMatchObject({ state: 'found', phone: '081000101', cod: 2, note: '' });
            firebaseState.fb = server(() => 'lost');
            await importScanQueue();
            await settle();
            expect(codes()).toEqual([]);
            await recover();
            expect(row(A2)).toMatchObject({ state: 'found', phone: '081000101', cod: 2 });
        });

        it('ចូលគណនីដដែលវិញ ពេលកំពុងរក្សាទុក ➜ តម្លៃដែលវាយនៅដដែល', async () => {
            await edit('081000999', '7');
            const [fb, open] = heldWrite();
            firebaseState.fb = fb;
            const pressed = confirmPhone(false);
            await settle();
            firebaseState.authGeneration++;
            acceptFixtureSession();
            restoreScanQueue();
            await settle();
            expect(row(A2)).toMatchObject({ state: 'found', phone: '081000999', cod: 7 });
            open();
            await pressed;
        });

        it.each([['ចាកចេញពីគណនី', () => { resetScanQueue(); }], ['ប្តូរគណនីដោយមិនទាន់ចាកចេញ', () => { signInAs('next-owner'); }]])('%s ➜ អ្វីដែលវាយមិននៅសល់សម្រាប់គណនីបន្ទាប់', async (_name, leave) => {
            await edit('081000999', '7');
            firebaseState.fb = server(() => 'in_progress');
            await confirmPhone(false);
            await settle();
            expect(codes()).toEqual([]);
            const [record] = heldEvidence();
            leave();
            returnCancelledScan(record);
            await settle();
            expect(row(A2)).toMatchObject({ state: 'found', phone: '081000101', cod: 2 });
        });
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

/**
 * Firebase ៖ ការងារចាស់របស់ឧបករណ៍នេះ (លទ្ធផលមិនទាន់ដឹង) កាន់សោ Barcode ➜ ការងារថ្មីរបស់កញ្ចប់ដដែលទទួល «ស្ទួន»។
 * ការងារចាស់ត្រូវបោះបង់នៅចន្លោះនោះ ➜ គ្មានអ្នកណារក្សាទុកកញ្ចប់ ➜ ជួរត្រូវទុកវា (A838)។ ស្ទួនពិតពីឧបករណ៍ផ្សេង ➜ ចេញពីជួរដដែល។
 */
describe('ជួរ «📥» ៖ «ស្ទួន» ព្រោះការងារចាស់របស់ខ្លួនឯង ដែលត្រូវបោះបង់ (A838)', () => {
    const found = async (...list: string[]) => {
        list.forEach((code, i) => { upstream[code] = { billCode: code, consigneeMobile: '08100010' + (i + 1), agentAmount: 2, recSite: 'Shenzhen' }; });
        list.forEach((code) => triggerScanAction(code));
        await settle();
        expect(scanQueueState.rows.map((r) => [r.code, r.state])).toEqual(list.map((code) => [code, 'found']));
    };
    const stuckClaim = async () => {
        let first = true;
        const claim = memory.sdk.runTransaction;
        firebaseState.fb = new Proxy(memory.sdk as any, { get(target, key) {
            if (key !== 'runTransaction') return Reflect.get(target, key);
            return async (ref: any, update: any) => {
                if (!first || ref.path !== R + '/' + A2) return claim(ref, update);
                first = false;
                await claim(ref, update);
                throw Object.assign(new Error('disconnect'), { txOutcome: 'unknown' });
            };
        } }) as any;
        const read = memory.sdk.get;
        let offline = true;
        memory.sdk.get = (async (ref: any) => { if (offline && !first && ref.path === R + '/' + A2) throw new Error('disconnect'); return read(ref); }) as any;
        await importScanQueue();
        offline = false;
        memory.sdk.get = read;
        expect(heldEvidence().map((entry) => entry.barcode), 'ការងារទី ១ កាន់សោ លទ្ធផលមិនទាន់ដឹង').toEqual([A2]);
        expect(memory.get(R + '/' + A2)).toBeTruthy();
        expect(row(A2)?.state).toBe('found');
    };
    const importWhile = async (hold: (path: string) => boolean, during: () => Promise<void>, press: () => Promise<unknown> = importScanQueue) => {
        let open!: () => void;
        let waiting = false;
        const gate = new Promise<void>((resolve) => { open = resolve; });
        const read = memory.sdk.get;
        memory.sdk.get = (async (ref: any) => { if (!waiting && hold(String(ref.path))) { waiting = true; await gate; } return read(ref); }) as any;
        const importing = press();
        await vi.waitFor(() => expect(waiting).toBe(true));
        await settle();
        await during();
        open();
        await importing;
        memory.sdk.get = read;
        await settle();
    };

    it('បោះបង់ពេលជួរកំពុងបញ្ចូលកញ្ចប់បន្ទាប់ ➜ កញ្ចប់នៅក្នុងជួរ · សារសរុប «បរាជ័យ» មិនមែន «ស្ទួន»', async () => {
        await found(A2);
        await stuckClaim();
        upstream[A3] = { billCode: A3, consigneeMobile: '081000109', agentAmount: 3, recSite: 'Shenzhen' };
        triggerScanAction(A3);
        await settle();
        toasts.length = 0;
        await importWhile((path) => path === R + '/' + A3, async () => {
            await resumePendingScanOperations();
            await settle();
            expect(memory.get(R + '/' + A2), 'ការងារទី ១ បោះបង់ ហើយដោះសោ').toBeNull();
        });
        expect(historyOwning(A3)).toBeTruthy();
        expect(historyOwning(A2)).toBeFalsy();
        expect(codes()).toEqual([A2]);
        expect(row(A2)).toMatchObject({ state: 'found', phone: '081000101', cod: 2 });
        expect(toasts.at(-1)).toContain('✅ បញ្ចូល 1 កញ្ចប់ · ⚠️ បរាជ័យ 1');
        await importScanQueue();
        await settle();
        expect(historyOwning(A2)).toMatchObject({ phone: '081000101', count: 1 });
        expect(codes()).toEqual([]);
        const ledger = Object.values(memory.get('zoew_daily_revenue_cod_dod') || {}) as any[];
        expect(ledger.map((day) => [day.codDollar, day.totalCount])).toEqual([[5, 2]]);
    });

    it('បោះបង់ពេលផ្ទាំង «✏️» កំពុងរក្សាទុកកញ្ចប់ដដែល ➜ កញ្ចប់នៅ «កំពុងរក្សាទុក» មិនឲ្យ «📥 បញ្ចូល» យកទៅស្របគ្នា', async () => {
        await found(A2);
        await stuckClaim();
        fillScanQueueRow(A2);
        await settle();
        setFieldValue('modalPhoneInput', '081000999');
        await importWhile((path) => path.startsWith('zoew_scan_operations/'), async () => {
            await resumePendingScanOperations();
            await settle();
            expect(memory.get(R + '/' + A2), 'ការងារទី ១ បោះបង់ ហើយដោះសោ').toBeNull();
            expect(row(A2)).toMatchObject({ state: 'saving', phone: '081000999' });
        }, () => confirmPhone(false));
        expect(historyOwning(A2)).toMatchObject({ phone: '081000999', count: 1 });
        expect(codes()).toEqual([]);
    });

    it('បោះបង់ចន្លោះ «ស្ទួន» និងការបិទការងារទី ២ ➜ កញ្ចប់នៅក្នុងជួរ', async () => {
        await found(A2);
        await stuckClaim();
        let claims = 0;
        await importWhile((path) => path.startsWith('zoew_scan_operations/') && memory.get(R + '/' + A2) && !path.endsWith(memory.get(R + '/' + A2).intent) && ++claims === 3, async () => {
            await resumePendingScanOperations();
            await settle();
        });
        expect(historyOwning(A2)).toBeFalsy();
        expect(codes()).toEqual([A2]);
        expect(row(A2)?.state).toBe('found');

        memory.put(R + '/' + A2, { v: 2, intent: 'scan_' + 'b'.repeat(32), actorUid: 'other', birth: 1 });
        await importScanQueue();
        await settle();
        expect(codes(), 'ក្រោយមក ឧបករណ៍ផ្សេងកាន់សោពិត ➜ ស្ទួនពិត ➜ ចេញពីជួរ').toEqual([]);
    });

    it('control ៖ ឧបករណ៍ផ្សេងកាន់សោ ➜ «ស្ទួន» ➜ ចេញពីជួរ', async () => {
        await found(A2);
        memory.put(R + '/' + A2, { v: 2, intent: 'scan_' + 'a'.repeat(32), actorUid: 'other', birth: 1 });
        await importScanQueue();
        await settle();
        expect(codes()).toEqual([]);
        expect(toasts.join(' | ')).toContain('♻️ ស្ទួន 1');
        expect(heldEvidence()).toEqual([]);
    });
});

/**
 * ⛔ ចូលគណនីដដែលវិញ ពេល «📥 បញ្ចូល» កំពុងរង់ចាំ Supabase ➜ ការងារចាស់លែងភស្តុតាង និងសោ navigator.locks ➜ ការស្តារផ្ទៀងបានភ្លាម
 *    មិនចាំបិទបើក App (A840)។ មុនកែ ៖ សោជាប់ដរាបផ្ទាំងបើក ➜ «មិនទាន់មានភស្តុតាងបញ្ចប់» មិនចប់។
 */
describe('ជួរ «📥» ៖ session ប្តូរពេល Supabase កំពុងរក្សាទុក (A840)', () => {
    const relogin = () => {
        firebaseState.authGeneration++;
        acceptFixtureSession();
        restoreScanQueue();
    };
    beforeEach(() => {
        const held = new Set<string>();
        vi.stubGlobal('navigator', new Proxy(navigator, { get: (target, key) => (key === 'locks' ? { request: (name: string, options: any, run: any = options) => {
            if (held.has(name)) return Promise.resolve(run(null));
            held.add(name);
            return Promise.resolve(run({ name })).finally(() => held.delete(name));
        } } : Reflect.get(target, key)) }));
        upstream = Object.fromEntries([A2, A3].map((code, i) => [code, { billCode: code, consigneeMobile: '08100010' + (i + 1), agentAmount: 2, recSite: 'Shenzhen' }]));
        triggerScanAction(A2);
        triggerScanAction(A3);
    });

    it.each(['busy', 'lost'] as const)('Server ឆ្លើយ «%s» ក្រោយចូលវិញ ➜ ការស្តារបិទភស្តុតាង · កញ្ចប់នៅក្នុងជួរ', async (status) => {
        await settle();
        const [fb, open] = gated(status);
        firebaseState.fb = fb;
        const before = sent;
        const importing = importScanQueue();
        await vi.waitFor(() => expect(sent).toBe(before + 2));
        relogin();
        open();
        await importing;
        await settle();
        await recover();
        expect(heldEvidence(), 'គ្មានភស្តុតាងជាប់').toEqual([]);
        expect(codes()).toEqual([A2, A3]);
        expect(scanQueueState.importing).toBe(false);
    });

    it('session ប្តូរពេលកំពុងរៀបចំកញ្ចប់ ➜ មិនផ្ញើ ហើយកញ្ចប់បន្ទាប់មិនយកភស្តុតាងក្នុង session ថ្មី', async () => {
        await settle();
        firebaseState.fb = server(() => 'busy');
        const before = sent;
        const digest = webcrypto.subtle.digest.bind(webcrypto.subtle);
        const spy = vi.spyOn(webcrypto.subtle, 'digest').mockImplementation((...args: any[]) => { if (spy.mock.calls.length === 1) relogin(); return (digest as any)(...args); });
        await importScanQueue();
        spy.mockRestore();
        expect(sent).toBe(before);
        expect(heldEvidence().map((entry) => entry.barcode)).toEqual([A2]);
        await settle();
        await recover();
        expect(heldEvidence()).toEqual([]);
        expect(codes()).toEqual([A2, A3]);
    });
});

/**
 * ⛔ Firebase ៖ ចូលគណនីវិញពេលការអានដំបូងមិនទាន់ឆ្លើយ ➜ ការងារចាស់មិនបានផ្ញើអ្វីទាល់តែសោះ ➜ ការស្តាររបស់គណនីនោះបិទភស្តុតាង (A842)។
 *    មុនកែ ៖ operation គ្មានលើ Server ➜ HOLD រហូត ➜ «មិនទាន់មានភស្តុតាងបញ្ចប់» មិនចប់ ហើយស៊ីកន្លែងក្នុងពិដានភស្តុតាង។
 *    operation ដែលគ្មានលើ Server តែមួយមុខ មិនមែនភស្តុតាងទេ ៖ បិទតែពេល App ដឹងថា handle នោះមិនបានផ្ញើ។
 */
describe('Firebase ៖ ចូលគណនីវិញមុនផ្ញើ (A842)', () => {
    const OPS = 'zoew_scan_operations/';
    let writes = 0;
    const slowRead = () => {
        let open!: (v?: any) => void;
        const wait = new Promise((resolve) => { open = resolve; });
        let reads = 0;
        writes = 0;
        firebaseState.fb = new Proxy(memory.sdk as any, { get(target, key) {
            const real: any = Reflect.get(target, key);
            if (key === 'update' || key === 'runTransaction' || key === 'set') return (...args: any[]) => { writes++; return real(...args); };
            if (key !== 'get') return real;
            return async (ref: any) => { if (String(ref.path).startsWith(OPS) && ++reads === 1) await wait; return real(ref); };
        } }) as any;
        return { open, started: () => vi.waitFor(() => expect(reads, 'លក្ខខណ្ឌដើម ៖ ការអានដំបូងកំពុងរង់ចាំ').toBe(1)) };
    };
    const switchTo = (uid: string) => { endScanFlow(); signInAs(uid); restoreScanQueue(); };
    const relogin = () => { endScanFlow(); firebaseState.authGeneration++; acceptFixtureSession(); restoreScanQueue(); };
    const readingFill = async () => {
        await openFill();
        const read = slowRead();
        const pressed = confirmPhone(false);
        await read.started();
        return { finish: async () => { read.open(); await pressed; await settle(); } };
    };

    it.each([false, true])('បំពេញដោយដៃ រួចចូលវិញ (ការស្តាររត់មុនការអានចប់ = %s) ➜ ភស្តុតាងបិទ · កញ្ចប់នៅក្នុងជួរ', async (early) => {
        const fill = await readingFill();
        relogin();
        if (early) {
            await recover();
            expect(heldEvidence().map((entry) => entry.phase), 'មិនទាន់ដឹង ➜ រក្សាភស្តុតាង').toEqual(['hold']);
        }
        await fill.finish();
        await recover();
        expect(writes, 'មិនផ្ញើអ្វីទៅ Server').toBe(0);
        expect(heldEvidence()).toEqual([]);
        expect(codes()).toEqual([A3]);
        expect(storedCodes()).toEqual([A3]);
        expect(toasts.join(' | ')).toContain('(' + A3 + ') មិនបានរក្សាទុក');
    });

    it('ការអានចប់ ➜ ការស្តាររត់ដោយខ្លួនឯង មិនចាំការភ្ជាប់ថ្មី', async () => {
        const fill = await readingFill();
        relogin();
        await fill.finish();
        expect(heldEvidence()).toHaveLength(1);
        await vi.waitFor(() => expect(heldEvidence()).toEqual([]), { timeout: 3000 });
    });

    it('ការស្កេនធម្មតា (គ្មានជួរ) ➜ ភស្តុតាងបិទ · មិនដាក់កញ្ចប់ចូលជួរ', async () => {
        const read = slowRead();
        const handle = preparePendingScan(A3, 2, 0, 0, 'interactive', 2);
        notePendingScan(handle, 'claim-pending');
        const claim = claimScanOperation(handle, A3);
        await read.started();
        relogin();
        read.open();
        expect(await claim).toBe('unknown');
        await recover();
        expect(writes).toBe(0);
        expect(heldEvidence()).toEqual([]);
        expect(codes()).toEqual([]);
        expect(toasts.join(' | ')).toContain('(' + A3 + ') មិនបានរក្សាទុក');
    });

    it('«📥 បញ្ចូល» ហើយចូលវិញមុនផ្ញើ ➜ ភស្តុតាងបិទ · កញ្ចប់នៅក្នុងជួរតែមួយ · បញ្ចូលម្ដងទៀតបាន', async () => {
        upstream = { [A3]: { billCode: A3, consigneeMobile: '081000103', agentAmount: 2, recSite: 'Shenzhen' } };
        triggerScanAction(A3);
        await settle();
        const read = slowRead();
        const importing = importScanQueue();
        await read.started();
        relogin();
        read.open();
        await importing;
        await settle();
        await recover();
        expect(writes).toBe(0);
        expect(heldEvidence()).toEqual([]);
        expect(codes()).toEqual([A3]);
        await importScanQueue();
        await settle();
        expect(historyOwning(A3)).toBeTruthy();
        expect(codes()).toEqual([]);
        expect(heldEvidence()).toEqual([]);
    });

    it('ចាកចេញ ហើយគណនីផ្សេងចូល ➜ មិនប៉ះជួររបស់គណនីនោះ · ម្ចាស់ដើមចូលវិញ ➜ ភស្តុតាងបិទ', async () => {
        const fill = await readingFill();
        switchTo('other-owner');
        await fill.finish();
        await recover();
        expect(codes(), 'ជួររបស់គណនីផ្សេងទទេ').toEqual([]);
        expect(heldEvidence()).toEqual([]);
        switchTo('queue-owner');
        expect(heldEvidence().map((entry) => entry.barcode), 'ភស្តុតាងរបស់ម្ចាស់ដើមនៅដដែល').toEqual([A3]);
        await recover();
        expect(heldEvidence()).toEqual([]);
        expect(codes()).toEqual([A3]);
    });

    it('ទិសផ្ទុយ ៖ operation មានលើ Server ➜ ការស្តារតាម Server មិនបិទភស្តុតាងដោយមិនបោះបង់វា', async () => {
        const read = slowRead();
        const handle = preparePendingScan(A3, 2, 0, 0, SCAN_QUEUE_MODE, 2);
        const claim = claimScanOperation(handle, A3);
        await read.started();
        relogin();
        read.open();
        await claim;
        const { id, barcode, createdAt, scanDate, cod, dod } = handle.record as any;
        memory.put(OPS + id, { v: 2, id, actorUid: 'queue-owner', scope: JSON.parse(handle.record.scope)[0], code: barcode, registryKey: barcode, birth: createdAt,
            scanDate, month: scanDate.slice(0, 7), cod, dod, count: 1, monthToken: 'op_m' + id.slice(5), phase: 'admitted' });
        await recover();
        expect(memory.get(OPS + id).phase).toBe('cancelled');
        expect(heldEvidence()).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ គ្មាន operation លើ Server តែ App មិនដឹងថាបានផ្ញើឬអត់ (បិទបើក App) ➜ នៅ HOLD', async () => {
        const handle = preparePendingScan(A3, 2, 0, 0, SCAN_QUEUE_MODE, 2);
        notePendingScan(handle, 'claim-pending');
        relogin();
        await recover();
        expect(heldEvidence().map((entry) => entry.phase)).toEqual(['hold']);
        expect(codes()).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ចូលវិញក្រោយបានផ្ញើ «admitted» ➜ ការស្តារបោះបង់ operation លើ Server សិន ទើបបិទ', async () => {
        const handle = preparePendingScan(A3, 2, 0, 0, SCAN_QUEUE_MODE, 2);
        const real = memory.sdk.update;
        memory.sdk.update = async (ref: any, patch: any) => { memory.sdk.update = real; await real(ref, patch); relogin(); };
        expect(await claimScanOperation(handle, A3)).toBe('unknown');
        expect(heldEvidence()).toHaveLength(1);
        await recover();
        expect(memory.get(OPS + handle.record.id).phase).toBe('cancelled');
        expect(heldEvidence()).toEqual([]);
        expect(codes()).toEqual([A3]);
    });
});

/**
 * ⛔ Firebase ៖ ការព្យាយាមទី ១ មិនដឹងលទ្ធផល ➜ «📥 បញ្ចូល» ម្ដងទៀត ៖ ការព្យាយាមទី ២ កំពុងរក្សាទុក (លើស ១៥ វិនាទី) ➜ ការស្តារបោះបង់ទី ១ ➜
 *    កញ្ចប់មិនត្រូវត្រឡប់មកជួរទេ ដរាបទី ២ មិនទាន់ចប់ (A843)។ មុនកែ ៖ កញ្ចប់បង្ហាញជា «រកឃើញ» ខណៈកំពុងរក្សាទុក ➜ COD ដែលបុគ្គលិកវាយក្រោយនោះ ចាញ់តម្លៃទី ២
 *    ហើយ App ប្រាប់តែថា «បានបញ្ចូលរួចហើយ»។ ទី ២ ចប់ដោយមិនបានរក្សាទុក ➜ វាដាក់កញ្ចប់ត្រឡប់មកជួរដោយខ្លួនឯង។
 */
describe('ជួរ «📥» ៖ ការព្យាយាមចាស់ត្រូវបោះបង់ ខណៈការព្យាយាមថ្មីកំពុងរក្សាទុក (A843)', () => {
    const secondStillSaving = async () => {
        upstream = { [A3]: { billCode: A3, consigneeMobile: '081000103', agentAmount: 2, recSite: 'Shenzhen' } };
        triggerScanAction(A3);
        await settle();
        let mode = 'lostAdmit', open!: (v?: any) => void, refuse = false;
        const gate = new Promise((resolve) => { open = resolve; });
        firebaseState.fb = new Proxy(memory.sdk as any, { get(target, key) {
            const real: any = Reflect.get(target, key);
            if (key === 'get') return async (ref: any) => { if (mode === 'down') throw new Error('disconnect'); return real(ref); };
            if (key === 'update') return async (ref: any, patch: any) => { await real(ref, patch); if (mode === 'lostAdmit') { mode = 'down'; throw new Error('disconnect'); } };
            if (key === 'runTransaction') return async (ref: any, ...rest: any[]) => {
                if (mode === 'slow' && String(ref.path).startsWith(H + '/')) { await gate; if (refuse) throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' }); }
                return real(ref, ...rest);
            };
            return real;
        } }) as any;
        await importScanQueue();
        expect(codes(), 'ការព្យាយាមទី ១ មិនដឹងលទ្ធផល ➜ នៅក្នុងជួរ').toEqual([A3]);
        mode = 'slow';
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const second = importScanQueue();
        for (let i = 0; i < 40; i++) { await vi.advanceTimersByTimeAsync(500); await new Promise<void>((resolve) => { setImmediate(resolve); }); }
        await second;
        vi.useRealTimers();
        expect(codes(), 'ការព្យាយាមទី ២ កំពុងរក្សាទុក ➜ ចេញពីជួរ').toEqual([]);
        await resumePendingScanOperations();
        await settle();
        expect(heldEvidence().map((entry) => memory.get('zoew_scan_operations/' + entry.id).phase), 'លក្ខខណ្ឌដើម ៖ ទី ១ ត្រូវបោះបង់ · ទី ២ នៅលើផ្លូវ').toEqual(['prepared']);
        return async (saved: boolean) => { refuse = !saved; open(); await settle(); await recover(); };
    };

    it('ទី ២ រក្សាទុកបាន ➜ កញ្ចប់មិនលេចក្នុងជួរសោះ', async () => {
        const finish = await secondStillSaving();
        expect(codes(), 'កំពុងរក្សាទុក ➜ មិនត្រឡប់មកជួរ').toEqual([]);
        await finish(true);
        expect(historyOwning(A3)).toBeTruthy();
        expect(codes()).toEqual([]);
        expect(heldEvidence()).toEqual([]);
    });

    it('ទី ២ មិនបានរក្សាទុក ➜ កញ្ចប់ត្រឡប់មកជួរ', async () => {
        const finish = await secondStillSaving();
        await finish(false);
        expect(historyOwning(A3)).toBeFalsy();
        expect(codes()).toEqual([A3]);
        expect(heldEvidence()).toEqual([]);
    });

    it.each([['ជាការស្កេនធម្មតា (មិនដាក់កញ្ចប់ត្រឡប់មកជួរដោយខ្លួនឯង)', 'interactive', false], ['ជារបស់ session ចាស់ (អាចមិនចប់សោះ)', SCAN_QUEUE_MODE, true]])('ទិសផ្ទុយ ៖ អ្វីដែលកំពុងរក្សាទុក %s ➜ កញ្ចប់ត្រឡប់មកជួរធម្មតា', async (_name, mode, relogin) => {
        const handle = preparePendingScan(A3, 2, 0, 0, mode, 2);
        if (relogin) { firebaseState.authGeneration++; acceptFixtureSession(); }
        restoreScanQueue();
        returnCancelledScan({ id: 'scan_old', barcode: A3, mode: SCAN_QUEUE_MODE });
        expect(codes()).toEqual([A3]);
        releasePendingScan(handle);
    });
});
