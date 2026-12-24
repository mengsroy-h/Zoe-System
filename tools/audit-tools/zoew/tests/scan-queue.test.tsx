import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { acceptFixtureSession } from './helpers/accepted-session';
/**
 * សំណើម្ចាស់គម្រោង ៖ «ពេលមាន API Lookup ស្កេនចូលជួរ queue មិនបាច់លោត modal … ចុចប៊ូតុងបញ្ចូល ➜ ចូល list ប្រវត្តិភ្លាមដូចទាញបញ្ជី ·
 * កញ្ចប់រកមិនឃើញ ដាក់ដោយឡែក ដើម្បីមើល ឬកែតាមក្រោយ · ស្កេនដោយ ZoeW ប្រើម៉ោងខ្លួនឯង · មានប្រភព VN/CN/... ដូចទាញបញ្ជី»។
 * ជម្រើសម្ចាស់គម្រោង ៖ រកមិនឃើញ ➜ ផ្នែក «⚠️» ដាច់ដោយឡែកក្នុងជួរ (✏️ បំពេញ · 🔄 រកម្ដងទៀត) · បន្ទាត់តូច + ផ្ទាំងលម្អិត ·
 * ប្រភពតែ ZTO (Cookie · Palm តាម Function) · Lookup បើក ➜ ចូលជួរជានិច្ច (លែងមាន «រក្សាទុកភ្លាមៗ»)។
 *
 * តេស្តនេះដើរ Function ZTO ពិត (`handler`) · `attemptAutoLookup()` · ជួរ · `claimBarcodeInRegistry()` · `addOrUpdateEntry()` ·
 * `saveBarcodeOrigins()` ពិត។ ក្លែងតែ Firebase SDK (ឃ្លាំងក្នុងអង្គចងចាំ) និង ZTO upstream។ ច្បាប់ Firebase/Supabase ពិត វាស់ក្នុង
 * session-switch-fuzz (Supabase batch) និង emu ដាច់ដោយឡែក ៖ តេស្តនេះមិនបញ្ជាក់វាទេ។
 */

import { fieldValue, refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { SCAN_QUEUE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { autoLookupFailureAt, autoLookupInFlight, lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { resetBatchScan, startBatchScan } from '../../../../ZoeW/src/features/batch-scan';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { SCAN_MONEY_MAX, confirmPhone, triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import {
    SCAN_QUEUE_BUSY_RETRY_MS, SCAN_QUEUE_MAX, SCAN_QUEUE_RETRY_STEPS_MS, enqueueScannedBarcode, enqueueScannedBarcodes, fillScanQueueRow, importScanQueue,
    removeScanQueueRow, resetScanQueue, restoreScanQueue, retryScanQueueLookups, scanQueueActive, scanQueueRowCounts, scanQueueState
} from '../../../../ZoeW/src/features/scan-queue';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { encryptLookupSecret } from '../../../../ZoeW/src/services/crypto';
import { setFieldValue } from '../../../../ZoeW/src/app/refs';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { ScanQueueModal, ScanQueueStrip } from '../../../../ZoeW/src/app/components/modals/ScanQueueModal';
import { mount, step, unmount } from './native/react-harness';

const nodeRequire = createRequire(import.meta.url);
const fn = nodeRequire(path.resolve(__dirname, '../../../../ZoeW', 'netlify', 'functions', '_shared', 'zto-order-detail-core.cjs'));
const KEY = 'scan-queue-proxy-key-0123456789ab';
const ZTO_URL = 'https://example.invalid/.netlify/functions/zto-order-detail?barcode={barcode}';
const H = 'zoew_scan_history_cod_dod';
const R = 'zoew_barcode_registry';
const A1 = '77130500000101';
const A2 = '77130500000102';
const A3 = '77130500000103';
const A4 = '77130500000104';

let memory: ReturnType<typeof createScanMemorySdk>;
let upstream: Record<string, any>;
let fetchMode: 'function' | 'fail';
let functionCalls: URL[];
let toasts: string[];
const savedEnv = { ZTO_PROXY_KEY: process.env.ZTO_PROXY_KEY, ZTO_AUTHORIZATION: process.env.ZTO_AUTHORIZATION };

function lookupConfig(extra: Record<string, unknown> = {}) {
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({
        enabled: true, fastMode: true, url: ZTO_URL, phoneField: 'phone', codField: 'cod', dodField: 'dod', ...extra
    }));
}

async function functionResponse(href: string): Promise<Response> {
    const url = new URL(href);
    functionCalls.push(url);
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
    fetchMode = 'function';
    functionCalls = [];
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
        if (text.startsWith('https://example.invalid/')) {
            if (fetchMode === 'fail') throw new TypeError('Failed to fetch');
            return functionResponse(text);
        }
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
    securityState.lookupSecretKey = null;
});

describe('ជួរ «📥» ៖ Lookup បើក ➜ ស្កេនចូលជួរ ➜ «📥 បញ្ចូល» ➜ ប្រវត្តិ (ម៉ោង ZoeW · ប្រភព ZTO)', () => {
    it('ស្កេន ២ កញ្ចប់ ➜ គ្មានផ្ទាំង · Lookup រកឃើញ + ប្រភព ➜ «📥 បញ្ចូល» ➜ ប្រវត្តិ · registry · ប្រាក់ · ប្រភព · ជួរទទេ', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, fcAmount: 1, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        expect(scanQueueActive()).toBe(true);
        triggerScanAction(A1);
        triggerScanAction(A2);
        expect(uiState.isModalOpen, 'Lookup បើក ➜ មិនបើកផ្ទាំងលេខទូរស័ព្ទ').toBe(false);
        expect(scanState.pendingBarcode).toBe('');
        await settle();
        expect(row(A1)).toMatchObject({ state: 'found', phone: '081000101', cod: 2.5, dod: 1, from: 'Shenzhen' });
        expect(row(A2)).toMatchObject({ state: 'found', phone: '081000102', cod: 4, dod: 0, from: 'Ho Chi Minh' });
        expect(functionCalls.every((u) => !u.searchParams.has('origin')), 'Cookie ៖ /detail ឆ្លើយ from ផ្ទាល់ (origin=1 សម្រាប់តែ Palm)').toBe(true);

        const stored = appLocalStore.getItem(SCAN_QUEUE_KEY)!;
        expect(JSON.parse(stored)).toMatchObject({ v: 2, queues: [{ uid: 'queue-owner', codes: [A1, A2] }] });
        expect(stored, 'ឧបករណ៍ទុកតែ Barcode ៖ គ្មានលេខទូរស័ព្ទ ឬប្រាក់').not.toContain('081000101');

        const before = Date.now();
        await importScanQueue();
        await settle();
        const after = Date.now();
        for (const [code, phone, cod, dod, origin] of [[A1, '081000101', 2.5, 1, 'Shenzhen'], [A2, '081000102', 4, 0, 'Ho Chi Minh']] as const) {
            const item = historyOwning(code);
            expect(item, code + ' ចូលប្រវត្តិ').toBeTruthy();
            expect(item).toMatchObject({ phone, cod, dod });
            expect(item.createdAt).toBeGreaterThanOrEqual(before - 1000);
            expect(item.createdAt).toBeLessThanOrEqual(after + 1000);
            expect(memory.get(R + '/' + barcodeRegistryKey(code))).toMatchObject({ v: 2, actorUid: 'queue-owner' });
            expect(item.origins && item.origins[barcodeRegistryKey(code)]).toBe(origin);
        }
        const revenue = Object.values(memory.get('zoew_daily_revenue_cod_dod') || {}) as any[];
        expect(revenue.reduce((n, r) => n + (r.totalCount || 0), 0)).toBe(2);
        expect(revenue.reduce((n, r) => n + (r.codDollar || 0), 0)).toBe(6.5);
        expect(scanQueueState.rows).toEqual([]);
        expect(JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY)!).queues).toEqual([]);
        expect(toasts.some((t) => t.startsWith('✅ បញ្ចូល 2 កញ្ចប់'))).toBe(true);
    });

    it('🔒 រកពី ZTO ហើយប្តូរ Lookup ទៅ Sheet មុន «📥 បញ្ចូល» ➜ មិនបញ្ចូលតម្លៃ ZTO ក្រោមប្រភព Sheet ឬផ្ទុយមកវិញ · រកម្តងទៀតពីប្រភពថ្មី', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, fcAmount: 1, recSite: 'Shenzhen' } };
        triggerScanAction(A1);
        await settle();
        expect(row(A1)).toMatchObject({ state: 'found', cod: 2.5 });
        lookupConfig({ url: 'https://script.google.com/macros/s/QUEUE_TEST/exec?barcode={barcode}' });
        fetchMode = 'fail';
        await importScanQueue();
        expect(historyOwning(A1)).toBeFalsy();
        expect(row(A1)!.state).not.toBe('found');
        expect(toasts.some((t) => t.startsWith('🔄') && t.includes('Sheet'))).toBe(true);
        expect(toasts.some((t) => t.startsWith('✅'))).toBe(false);
    });

    it('🔒 រកពី ZTO ហើយបិទ Lookup មុន «📥 បញ្ចូល» ➜ មិនបញ្ចូល · ប្រាប់ឲ្យបើក Lookup', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, fcAmount: 1, recSite: 'Shenzhen' } };
        triggerScanAction(A1);
        await settle();
        expect(row(A1)).toMatchObject({ state: 'found' });
        lookupConfig({ enabled: false });
        await importScanQueue();
        await settle();
        expect(historyOwning(A1)).toBeFalsy();
        expect(row(A1)!.state).toBe('wait');
        expect(toasts.some((t) => t.startsWith('⚠️') && t.includes('API ស្វែងរកអតិថិជន'))).toBe(true);
    });

    it('Supabase ៖ server បដិសេធមុនសរសេរ (busy · failed) ➜ ជួរនៅ «បញ្ចូលម្ដងទៀត» · ភស្តុតាងស្កេនបិទ គ្មាន HOLD', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, fcAmount: 1, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await settle();
        expect(row(A1)).toMatchObject({ state: 'found' });
        const statuses = ['busy', 'failed'];
        let commits = 0;
        const base = memory.sdk as any;
        firebaseState.fb = new Proxy(base, { get(target, key) {
            if (key === '__supabase') return true;
            if (key === 'commitScanOperations') return async (_db: any, items: any[]) => {
                commits++;
                return { ok: true, seq: 1, startSeq: 1, now: Date.now(), docs: [],
                    results: items.map((item: any, i: number) => ({ opId: item.opId, status: statuses[i % statuses.length], reason: 'row_active' })) };
            };
            return Reflect.get(target, key);
        } }) as any;
        await importScanQueue();
        await settle();
        expect(commits).toBe(1);
        expect(row(A1)).toMatchObject({ state: 'found' });
        expect(row(A2)).toMatchObject({ state: 'found' });
        expect(JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY)!).queues[0].codes).toEqual([A1, A2]);
        expect(createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope())).toEqual([]);
        expect(historyOwning(A1)).toBeFalsy();
        // A874 ៖ «✅» ពណ៌បៃតង នៅពេលមិនបានរក្សាទុកសូម្បីតែ ១ កញ្ចប់ ➜ បុគ្គលិកមើលមួយភ្លែតថាចូលប្រវត្តិហើយ
        expect(toasts.filter((t) => t.includes('បញ្ចូល 0 កញ្ចប់'))).toEqual(['⚠️ បញ្ចូល 0 កញ្ចប់ · ⚠️ បរាជ័យ 2']);
    });

    it('Palm ➜ សំណើ Lookup របស់ជួរមាន origin=1 (Function អានដំណើរ) · ប្រភពពី Function ចូលជួរ', async () => {
        securityState.lookupSecretKey = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as any;
        lookupConfig({ url: window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}',
            palmTokenEnc: await encryptLookupSecret('synthetic-palm-session') });
        const seen: URL[] = [];
        vi.stubGlobal('fetch', vi.fn(async (href: any) => {
            const url = new URL(String(href));
            seen.push(url);
            return new Response(JSON.stringify({ success: true, found: true, barcode: url.searchParams.get('barcode'), phone: '081000101', cod: 1, dod: 0, from: 'Yiwu' }), { status: 200 });
        }));
        triggerScanAction(A1);
        await settle();
        expect(seen).toHaveLength(1);
        expect(seen[0].searchParams.get('palm')).toBe('1');
        expect(seen[0].searchParams.get('origin')).toBe('1');
        expect(row(A1)).toMatchObject({ state: 'found', from: 'Yiwu' });
    });

    it('ចុច «📥 បញ្ចូល» ២ ដងព្រមគ្នា ➜ បញ្ចូលតែម្ដង', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2 } };
        triggerScanAction(A1);
        await settle();
        await Promise.all([importScanQueue(), importScanQueue()]);
        await settle();
        expect(Object.keys(memory.get(H) || {})).toHaveLength(1);
        expect(historyOwning(A1).count).toBe(1);
        expect(toasts.some((t) => t.includes('កំពុងបញ្ចូលរួចហើយ'))).toBe(true);
    });

    it('កញ្ចប់ដែល registry មានម្ចាស់រួច (ឧបករណ៍ផ្សេងបានស្កេន) ➜ «♻️ ស្ទួន» · មិនចូលប្រវត្តិម្ដងទៀត · ចេញពីជួរ', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2 } };
        memory.put(R + '/' + barcodeRegistryKey(A1), { v: 2, intent: 'scan_' + 'f'.repeat(32), actorUid: 'other-device', birth: Date.now() - 1000 });
        triggerScanAction(A1);
        await settle();
        await importScanQueue();
        await settle();
        expect(historyOwning(A1)).toBeUndefined();
        expect(scanQueueState.rows).toEqual([]);
        expect(toasts.filter((t) => t.includes('♻️ ស្ទួន 1'))).toEqual(['ℹ️ បញ្ចូល 0 កញ្ចប់ · ♻️ ស្ទួន 1']);
    });
});

describe('ជួរ «📥» ៖ រកមិនឃើញ ➜ ផ្នែក «⚠️» ដាច់ដោយឡែក · ✏️ បំពេញ · 🔄 រកម្ដងទៀត', () => {
    it('រកមិនឃើញ · គ្មានលេខទូរស័ព្ទ · COD ធំខុសធម្មតា ➜ «⚠️» · «📥 បញ្ចូល» បញ្ចូលតែ «✅»', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 3 },
            [A3]: { billCode: A3, consigneeMobile: '', agentAmount: 2 },
            [A4]: { billCode: A4, consigneeMobile: '081000104', agentAmount: SCAN_MONEY_MAX + 1 }
        };
        for (const code of [A1, A2, A3, A4]) triggerScanAction(code);
        await settle(80);
        expect(row(A1)!.state).toBe('found');
        expect(row(A2)).toMatchObject({ state: 'missing' });
        expect(row(A2)!.note).toContain('មិនឃើញ');
        expect(row(A3)).toMatchObject({ state: 'missing', cod: 2 });
        expect(row(A3)!.note).toContain('គ្មានលេខទូរស័ព្ទ');
        expect(row(A4)).toMatchObject({ state: 'missing' });
        expect(row(A4)!.note).toContain('ធំខុសធម្មតា');
        expect(scanQueueRowCounts(scanQueueState.rows)).toEqual({ found: 1, missing: 3, looking: 0 });
        await importScanQueue();
        await settle();
        expect(Object.keys(memory.get(H) || {})).toHaveLength(1);
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A2, A3, A4]);
        expect(toasts.some((t) => t.includes('⚠️ រកមិនឃើញ 3 (នៅក្នុងជួរ)'))).toBe(true);
    });

    it('A682 ៖ Lookup Sheet/API ឆ្លើយ COD/DOD អវិជ្ជមាន ឬមិនមែនជាលេខ ➜ «⚠️» មិនបញ្ចូលជា $0 · ក្រឡាទទេ ➜ $0 ធម្មតា · ✏️ ប្រអប់ទទេ', async () => {
        const A5 = '77130500000105';
        lookupConfig({ url: 'https://sheet.example.invalid/api?barcode={barcode}', phoneField: 'data.phone', codField: 'data.cod', dodField: 'data.dod' });
        upstream = {
            [A1]: { phone: '081000201', cod: -5, dod: 0 },
            [A2]: { phone: '081000202', cod: 'abc', dod: 1 },
            [A3]: { phone: '081000203', cod: 4, dod: '-2' },
            [A4]: { phone: '081000204', cod: '', dod: null },
            [A5]: { phone: '081000205', cod: ' 3.5 ', dod: -0.001 }
        };
        for (const code of [A1, A2, A3, A4, A5]) triggerScanAction(code);
        await settle(120);
        expect(functionCalls, 'Lookup Sheet/API មិនឆ្លងកាត់ Function ZTO (ដែលកាត់តម្លៃអវិជ្ជមាន)').toEqual([]);
        expect(row(A1), 'COD -5 ពី Lookup មិនមែន ✅ $0').toMatchObject({ state: 'missing', cod: 0 });
        expect(row(A1)!.note).toContain('COD «-5»');
        expect(row(A2), 'COD «abc» ពី Lookup មិនមែន ✅ $0').toMatchObject({ state: 'missing', cod: 0, dod: 1 });
        expect(row(A2)!.note).toContain('COD «abc»');
        expect(row(A3), 'DOD -2 ពី Lookup មិនមែន ✅ $0').toMatchObject({ state: 'missing', cod: 4, dod: 0 });
        expect(row(A3)!.note).toContain('DOD «-2»');
        expect(row(A4), 'ក្រឡាទទេ ➜ $0 ដូចមុន').toMatchObject({ state: 'found', cod: 0, dod: 0 });
        expect(row(A5), 'លេខមានដកឃ្លា · -0.001 បង្គត់ជា 0 ដូចផ្ទាំងស្កេន').toMatchObject({ state: 'found', cod: 3.5, dod: 0 });
        await importScanQueue();
        await settle(120);
        for (const code of [A1, A2, A3]) {
            expect(historyOwning(code), code + ' មិនចូលប្រវត្តិ').toBeUndefined();
            expect((memory.get(R) || {})[barcodeRegistryKey(code)], code + ' មិន claim registry').toBeUndefined();
        }
        expect(historyOwning(A4)).toBeTruthy();
        expect(historyOwning(A5)).toBeTruthy();
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A1, A2, A3]);
        fillScanQueueRow(A1);
        expect(scanState.pendingBarcode).toBe(A1);
        expect(fieldValue('modalCodInput'), '✏️ មិនដាក់ $0 ជំនួសតម្លៃខុស').toBe('');
        expect(fieldValue('modalPhoneInput')).toBe('081000201');
    });

    it('✏️ បំពេញ ➜ ផ្ទាំងលេខទូរស័ព្ទមាន COD ពី Lookup · គ្មាន Lookup ម្ដងទៀត ➜ វាយលេខ ➜ យល់ព្រម ➜ ចូលប្រវត្តិ ជាមួយប្រភព ZTO · ចេញពីជួរ', async () => {
        upstream = { [A3]: { billCode: A3, consigneeMobile: '', agentAmount: 2, recSite: 'Guangzhou' } };
        triggerScanAction(A3);
        await settle();
        const calls = functionCalls.length;
        fillScanQueueRow(A3);
        expect(uiState.isModalOpen).toBe(true);
        expect(scanState.pendingBarcode).toBe(A3);
        expect(fieldValue('modalPhoneInput')).toBe('');
        expect(fieldValue('modalCodInput')).toBe('2');
        await settle();
        expect(functionCalls.length, 'ផ្ទាំងបំពេញដោយដៃ មិនហៅ Lookup ម្ដងទៀត').toBe(calls);
        setFieldValue('modalPhoneInput', '081000103');
        await confirmPhone(false);
        await settle();
        expect(historyOwning(A3)).toMatchObject({ phone: '081000103', cod: 2 });
        expect(scanQueueState.rows).toEqual([]);
        await settle();
        const origins = historyOwning(A3).origins;
        expect(origins && origins[barcodeRegistryKey(A3)], 'ប្រភព ZTO ដែល Lookup របស់ជួររកឃើញ ចូលប្រវត្តិដូច «📥 បញ្ចូល»').toBe('Guangzhou');
    });

    it('🔒 ភ្ជាប់ ZTO ៖ Lookup មិនឆ្លើយ ➜ ✏️ មិនបើកផ្ទាំង (គ្មាន COD $0 ជាប់សោ) · ZTO ឆ្លើយ «រកមិនឃើញ» ➜ ✏️ បើកបាន', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        fetchMode = 'fail';
        enqueueScannedBarcode(A1);
        for (let i = 0; i < 60 && row(A1)!.state === 'looking' || i === 0; i++) await vi.advanceTimersByTimeAsync(500);
        for (const gap of SCAN_QUEUE_RETRY_STEPS_MS) await vi.advanceTimersByTimeAsync(gap + 500);
        expect(row(A1)!.state).toBe('failed');
        fillScanQueueRow(A1);
        expect(uiState.isModalOpen, 'ZTO មិនឆ្លើយ ➜ មិនបើកផ្ទាំងវាយដោយដៃ').toBe(false);
        expect(scanState.pendingBarcode).toBe('');
        expect(toasts.some((t) => t.includes('ZTO មិនទាន់ឆ្លើយ'))).toBe(true);
        expect(row(A1)).toBeTruthy();
        vi.useRealTimers();
        fetchMode = 'function';
        autoLookupFailureAt.clear();
        enqueueScannedBarcode(A2);
        await settle(80);
        expect(row(A2)!.state).toBe('missing');
        fillScanQueueRow(A2);
        expect(uiState.isModalOpen, 'ZTO ឆ្លើយថាគ្មានទិន្នន័យ ➜ ✏️ បើកបានដូចមុន').toBe(true);
        expect(scanState.pendingBarcode).toBe(A2);
    });

    it('🔒 ភ្ជាប់ ZTO ៖ ផ្ទាំងបើក (ការបញ្ចូលច្រើន) តែ ZTO មិនទាន់ឆ្លើយ ➜ «យល់ព្រម» មិនរក្សាទុក $0 · ដាក់ចូលជួរ «📥» រកម្តងទៀត', async () => {
        fetchMode = 'fail';
        triggerScanAction(A1, () => {});
        expect(uiState.isModalOpen).toBe(true);
        expect(scanState.pendingBarcode).toBe(A1);
        setFieldValue('modalPhoneInput', '081000101');
        await confirmPhone(false);
        await settle();
        expect(historyOwning(A1), 'គ្មាន COD $0 ជាប់សោក្នុងប្រវត្តិ').toBeUndefined();
        expect((memory.get(R) || {})[barcodeRegistryKey(A1)]).toBeUndefined();
        expect(uiState.isModalOpen).toBe(false);
        expect(row(A1), 'Barcode ចូលជួរ «📥» រកពី ZTO ម្តងទៀត').toBeTruthy();
        expect(toasts.some((t) => t.includes('បានដាក់ចូលជួរ «📥»'))).toBe(true);
    });

    it('Lookup Barcode ដដែលកំពុងរត់ពីកន្លែងផ្សេង (busy) ➜ ជួររង់ចាំ SCAN_QUEUE_BUSY_RETRY_MS · មិនវិលរក Lookup ភ្លាមៗរហូត (App មិនគាំង)', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 } };
        autoLookupInFlight.set(A1.toUpperCase(), {});
        enqueueScannedBarcode(A1);
        for (let i = 0; i < 200; i++) await Promise.resolve();
        const state = row(A1)!.state;
        const calls = functionCalls.length;
        autoLookupInFlight.clear();
        if (state !== 'retry') resetScanQueue();
        expect(state, 'busy ➜ ជួររង់ចាំមួយរយៈ មិនមែនវិលរត់ microtask គ្មានទីបញ្ចប់').toBe('retry');
        expect(calls).toBe(0);
        expect(SCAN_QUEUE_BUSY_RETRY_MS).toBeGreaterThanOrEqual(500);
        await new Promise((resolve) => setTimeout(resolve, SCAN_QUEUE_BUSY_RETRY_MS + 400));
        await settle();
        expect(row(A1), 'Lookup ផ្សេងចប់ ➜ ជួររកបានធម្មតា').toMatchObject({ state: 'found', phone: '081000101', cod: 1 });
    });

    it('🔄 រកម្ដងទៀត ➜ Lookup ថ្មី ➜ ZTO មានទិន្នន័យហើយ ➜ «✅»', async () => {
        triggerScanAction(A2);
        await settle();
        expect(row(A2)!.state).toBe('missing');
        upstream = { [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 1 } };
        fn.resetCachesForTests();
        retryScanQueueLookups(A2);
        await settle();
        expect(row(A2)).toMatchObject({ state: 'found', phone: '081000102', cod: 1 });
    });

    it('✕ ដកចេញពីជួរ ➜ មិនចូលប្រវត្តិ · មិនប៉ះប្រាក់', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 3 } };
        triggerScanAction(A1);
        await settle();
        removeScanQueueRow(A1);
        expect(scanQueueState.rows).toEqual([]);
        await importScanQueue();
        expect(memory.get(H)).toBeNull();
        expect(memory.get('zoew_daily_revenue_cod_dod')).toBeNull();
    });
});

describe('ជួរ «📥» ៖ ការចូលជួរ · បណ្តាញ · PIN · ហាង/គណនី', () => {
    it('ស្កេនដដែល ២ ដង ➜ ប្រាប់ «នៅក្នុងជួររួចហើយ» · Barcode មានក្នុងប្រវត្តិ ➜ មិនចូលជួរ · ជួរពេញ ➜ បដិសេធ', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 3 } };
        expect(enqueueScannedBarcode(A1)).toBe(true);
        expect(enqueueScannedBarcode(' ' + A1 + ' ')).toBe(false);
        expect(toasts.some((t) => t.startsWith('ℹ️') && t.includes(A1))).toBe(true);
        dataState.scanHistory = [{ id: 'held', phone: '081', scanDate: '2026-01-01', count: 1, cod: 0, dod: 0, barcodes: [{ code: A2, cod: 0, dod: 0, createdAt: 1 }] }] as any;
        triggerScanAction(A2);
        expect(row(A2)).toBeUndefined();
        expect(toasts.some((t) => t.startsWith('⚠️') && t.includes(A2) && t.includes('មានក្នុងប្រព័ន្ធ'))).toBe(true);
        const many = Array.from({ length: SCAN_QUEUE_MAX + 5 }, (_, i) => 'QF' + String(i).padStart(8, '0'));
        const out = enqueueScannedBarcodes(many);
        expect(scanQueueState.rows).toHaveLength(SCAN_QUEUE_MAX);
        expect(out).toMatchObject({ added: SCAN_QUEUE_MAX - 1, full: 6 });
    });

    it('«📋 បញ្ចូលច្រើន» ពេល Lookup បើក ➜ ចូលជួរទាំងអស់ (គ្មានផ្ទាំងម្ដងមួយ)', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 }, [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 1 } };
        const batch = document.createElement('textarea');
        refTo('batchBarcodeInput')(batch);
        setFieldValue('batchBarcodeInput', A1 + '\n' + A2 + ',' + A1);
        startBatchScan();
        refTo('batchBarcodeInput')(null);
        expect(uiState.isModalOpen).toBe(false);
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A1, A2]);
        expect(toasts.some((t) => t.startsWith('📥 ចូលជួរ 2'))).toBe(true);
        await settle();
        expect(scanQueueRowCounts(scanQueueState.rows).found).toBe(2);
    });

    it('Lookup បិទ ➜ ស្កេនបើកផ្ទាំងលេខទូរស័ព្ទដូចដើម (មិនចូលជួរ)', () => {
        appLocalStore.removeItem('zoew_lookup_api_config');
        expect(scanQueueActive()).toBe(false);
        triggerScanAction(A1);
        expect(uiState.isModalOpen).toBe(true);
        expect(scanState.pendingBarcode).toBe(A1);
        expect(scanQueueState.rows).toEqual([]);
    });

    it('Lookup មិនឆ្លើយ ➜ សាកម្ដងទៀតតាមជំហាន ➜ «⚠️» បរាជ័យ · ក្រៅបណ្ដាញ ➜ រង់ចាំ មិនស៊ីចំនួនសាក', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        fetchMode = 'fail';
        enqueueScannedBarcode(A1);
        for (let i = 0; i < 60 && row(A1)!.state === 'looking' || i === 0; i++) await vi.advanceTimersByTimeAsync(500);
        expect(row(A1)!.state).toBe('retry');
        for (const gap of SCAN_QUEUE_RETRY_STEPS_MS) await vi.advanceTimersByTimeAsync(gap + 500);
        expect(row(A1)!.state).toBe('failed');
        expect(scanQueueRowCounts(scanQueueState.rows).missing).toBe(1);

        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        retryScanQueueLookups(A1);
        await vi.advanceTimersByTimeAsync(120000);
        expect(row(A1)!.state, 'ក្រៅបណ្ដាញ ➜ មិនចាប់ផ្ដើម Lookup ទេ').toBe('wait');
        fetchMode = 'function';
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 } };
        autoLookupFailureAt.clear();
        online.mockReturnValue(true);
        await vi.advanceTimersByTimeAsync(4000);
        expect(row(A1)!.state).toBe('found');
    });

    it('Header Lookup ចាក់សោ (PIN) ➜ «🔒» · សួរ PIN តែម្ដង · គ្មាន fetch ➜ PIN ត្រូវ ➜ Lookup បន្ត', async () => {
        registerModalMeta('pinSetupModal', {});
        const key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as any;
        securityState.lookupSecretKey = key;
        lookupConfig({ headerName: 'X-Zoe-Proxy-Key', headerValueEnc: await encryptLookupSecret(KEY) });
        securityState.lookupSecretKey = null;
        enqueueScannedBarcodes([A1, A2]);
        await settle();
        expect(row(A1)!.state).toBe('locked');
        expect(row(A2)!.state).toBe('locked');
        expect(scanQueueState.locked).toBe(true);
        expect(uiState.modalStack.filter((id) => id === 'pinSetupModal' || id === 'pinModal'), 'សួរ PIN តែម្ដងសម្រាប់ជួរទាំងមូល').toEqual(['pinSetupModal']);
        const generation = securityState.pinFlowGeneration;
        expect(functionCalls).toEqual([]);
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 }, [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 1 } };
        securityState.lookupSecretKey = key;
        closeModal('pinSetupModal');
        expect(securityState.pinFlowGeneration).toBe(generation);
        securityState.pinTargetAction();
        await settle(80);
        expect(scanQueueState.locked).toBe(false);
        expect(scanQueueRowCounts(scanQueueState.rows)).toEqual({ found: 2, missing: 0, looking: 0 });
        unregisterModalMeta('pinSetupModal');
    });

    it('គណនីផ្សេង ➜ ជួរទទេ · ត្រឡប់មកគណនីដើម ➜ Barcode ក្នុងជួរវិញ ហើយ Lookup ម្ដងទៀត · ចាកចេញ ➜ ជួរក្នុងអេក្រង់ទទេ', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 } };
        enqueueScannedBarcode(A1);
        await settle();
        expect(row(A1)!.state).toBe('found');
        signInAs('other-account');
        restoreScanQueue();
        expect(scanQueueState.rows).toEqual([]);
        enqueueScannedBarcode(A2);
        signInAs('queue-owner');
        restoreScanQueue();
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A1]);
        await settle();
        expect(row(A1)).toMatchObject({ state: 'found', phone: '081000101' });
        clearSensitiveModalFields();
        expect(scanQueueState.rows).toEqual([]);
        restoreScanQueue();
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A1]);
    });

    describe('A887 ៖ App បើកក្នុងផ្ទាំង browser ២ (ជួររួមគ្នាក្នុងឧបករណ៍)', () => {
        const B1 = '7711B00000001', B2 = '7711B00000002';
        const saved = (): string[] => (JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY) || '{"queues":[]}').queues.find((q: any) => q.uid === 'queue-owner') || { codes: [] }).codes;
        /** អ្វីដែលផ្ទាំងផ្សេងសរសេរ បន្ទាប់ពីស្កេន · ដកចេញ ឬបញ្ចូលរួចក្នុងផ្ទាំងនោះ */
        function otherTabSaves(codes: string[]) {
            const all = JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY) || '{"v":2,"queues":[]}');
            const mine = all.queues.find((q: any) => q.uid === 'queue-owner');
            if (mine) mine.codes = codes; else all.queues.push({ shop: 'https://scan-queue-fixture.firebaseio.com', uid: 'queue-owner', codes });
            appLocalStore.setItem(SCAN_QUEUE_KEY, JSON.stringify(all));
        }

        it('⛔ ផ្ទាំងផ្សេងស្កេន ➜ ការស្កេន ដកចេញ និងបញ្ចូលក្នុងផ្ទាំងនេះ មិនលុបលេខរបស់ផ្ទាំងនោះ · បើកឡើងវិញ ➜ នៅគ្រប់', async () => {
            upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 }, [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 2 } };
            enqueueScannedBarcode(A1);
            expect(saved()).toEqual([A1]);
            otherTabSaves([A1, B1]);
            enqueueScannedBarcode(A2);
            expect([...saved()].sort()).toEqual([A1, A2, B1].sort());
            otherTabSaves([A1, A2, B1, B2]);
            removeScanQueueRow(A1);
            expect([...saved()].sort()).toEqual([A2, B1, B2].sort());
            await settle();
            await importScanQueue();
            await settle();
            expect(historyOwning(A2), 'លក្ខខណ្ឌមុន ៖ A2 ចូលប្រវត្តិ').toBeTruthy();
            expect([...saved()].sort(), 'ជួរផ្ទាំងនេះទទេ ➜ លេខផ្ទាំងផ្សេងនៅ').toEqual([B1, B2].sort());
            resetScanQueue();
            restoreScanQueue();
            expect(scanQueueState.rows.map((r) => r.code).sort()).toEqual([B1, B2].sort());
        });

        it('លេខដែលផ្ទាំងនេះបានដក ឬបញ្ចូលរួច មិនត្រឡប់មកវិញ · «លុបជួរ» លុបតែជួររបស់ផ្ទាំងនេះ', () => {
            enqueueScannedBarcodes([A1, A2]);
            removeScanQueueRow(A1);
            expect(saved()).toEqual([A2]);
            enqueueScannedBarcode(B1);
            expect(saved()).toEqual([A2, B1]);
            removeScanQueueRow(A2); removeScanQueueRow(B1);
            expect(saved()).toEqual([]);
        });

        it('ជួរ ២ ផ្ទាំងរួមគ្នាលើសពី SCAN_QUEUE_MAX ➜ គ្មានលេខណាបាត់ពីឧបករណ៍', () => {
            const many = (prefix: string) => Array.from({ length: SCAN_QUEUE_MAX - 1 }, (_, i) => prefix + String(i).padStart(8, '0'));
            const mine = many('7711C'), theirs = many('7711D');
            enqueueScannedBarcodes(mine);
            otherTabSaves([...theirs]);
            enqueueScannedBarcode(A1);
            expect(new Set(saved())).toEqual(new Set([...mine, A1, ...theirs]));
            resetScanQueue();
            restoreScanQueue();
            expect(scanQueueState.rows).toHaveLength(SCAN_QUEUE_MAX);
            const shown = scanQueueState.rows[0].code;
            removeScanQueueRow(shown);
            expect(new Set(saved())).toEqual(new Set([...mine, A1, ...theirs].filter((code) => code !== shown)));
        });
    });

    it('A749 ៖ session ថ្មីពេល Lookup ២ កំពុងរត់ ➜ ជួរមិនគាំង 🔎 រហូត · Lookup ចាស់ចប់យឺតមិនស៊ីកន្លែង', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 2 }
        };
        let open!: () => void;
        let gate: Promise<void> | null = new Promise<void>((resolve) => { open = resolve; });
        const base = vi.mocked(globalThis.fetch).getMockImplementation()!;
        vi.stubGlobal('fetch', vi.fn(async (href: any, init: any) => {
            if (gate && String(href).startsWith('https://example.invalid/')) await gate;
            return base(href, init);
        }));
        enqueueScannedBarcode(A1);
        enqueueScannedBarcode(A2);
        await settle();
        expect(row(A1)!.state, 'លក្ខខណ្ឌចាំបាច់ ៖ Lookup ទាំងពីរកំពុងរត់').toBe('looking');
        expect(row(A2)!.state).toBe('looking');
        signInAs('queue-owner');
        restoreScanQueue();
        open(); gate = null;
        await settle(120);
        await new Promise((resolve) => setTimeout(resolve, SCAN_QUEUE_BUSY_RETRY_MS + 300));
        await settle(120);
        expect(row(A1), 'session ថ្មី ➜ Lookup ថ្មីត្រូវរត់ ហើយរកឃើញ').toMatchObject({ state: 'found', phone: '081000101' });
        expect(row(A2)).toMatchObject({ state: 'found', phone: '081000102' });
    });

    it('ប្តូរហាង/គណនីពេលកំពុងបញ្ចូល ➜ ឈប់ · គ្មានការសរសេរក្នុងហាងថ្មី', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 }, [A2]: { billCode: A2, consigneeMobile: '081000101', agentAmount: 1 } };
        enqueueScannedBarcodes([A1, A2]);
        await settle();
        const writes: string[] = [];
        const original = memory.sdk.runTransaction;
        let switched = false;
        firebaseState.fb = { ...memory.sdk, runTransaction: async (ref: any, update: any) => {
            if (switched) writes.push(ref.path);
            if (!switched && String(ref.path).startsWith(R + '/')) { switched = true; signInAs('switched-account'); }
            return original(ref, update);
        }, update: async (ref: any, patch: any) => { if (switched) writes.push(ref.path); return memory.sdk.update(ref, patch); },
        set: async (ref: any, value: any) => { if (switched) writes.push(ref.path); return memory.sdk.set(ref, value); } } as any;
        await importScanQueue();
        await settle();
        expect(switched).toBe(true);
        expect(writes.filter((p) => p.startsWith(H) || p.startsWith('zoew_daily_revenue'))).toEqual([]);
        expect(historyOwning(A2)).toBeUndefined();
    });
});

describe('ជួរ «📥» ៖ បន្ទាត់តូច + ផ្ទាំងលម្អិត', () => {
    afterEach(() => unmount());

    it('បន្ទាត់បង្ហាញចំនួន ✅ · ⚠️ · 🔎 · ប៊ូតុង «📥 បញ្ចូល N» · ផ្ទាំងបង្ហាញផ្នែក «⚠️ រកមិនឃើញ» ជាមួយ ✏️ បំពេញ', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2, recSite: 'Guangzhou' } };
        mount(<><ScanQueueStrip /><ScanQueueModal /></>);
        expect(document.getElementById('scanQueueStrip')).toBeNull();
        step(() => { enqueueScannedBarcodes([A1, A2]); });
        await settle();
        step(() => {});
        const strip = document.getElementById('scanQueueStrip')!;
        expect(strip.textContent).toContain('📥 ជួរ 2 · ✅ 1 · ⚠️ 1 · 🔎 0');
        const go = strip.querySelector('.scan-queue-go') as HTMLButtonElement;
        expect(go.textContent).toBe('📥 បញ្ចូល 1');
        expect(go.disabled).toBe(false);
        step(() => { uiState.modalDisplay = { scanQueueModal: 'flex' } as any; uiState.modalStack = ['scanQueueModal']; uiState.isModalOpen = true; });
        const text = document.body.textContent || '';
        expect(text).toContain('✅ រកឃើញ (1)');
        expect(text).toContain('⚠️ រកមិនឃើញ (1)');
        expect(text).toContain('081000101');
        expect(document.querySelector('[aria-label="បំពេញ ' + A2 + '"]')).not.toBeNull();
        step(() => { uiState.modalDisplay = {}; uiState.modalStack = []; uiState.isModalOpen = false; });
        await importScanQueue();
        await settle();
        step(() => {});
        expect(document.getElementById('scanQueueStrip')!.textContent).toContain('📥 ជួរ 1 · ✅ 0 · ⚠️ 1');
        expect((document.querySelector('.scan-queue-go') as HTMLButtonElement).disabled).toBe(true);
    });
});
