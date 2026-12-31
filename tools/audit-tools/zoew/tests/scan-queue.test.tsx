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
import { dataState, firebaseState, lookupState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { SCAN_QUEUE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope, retainedPendingScans } from '../../../../ZoeW/src/services/scan-pending';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { autoLookupFailureAt, autoLookupInFlight, lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { resetBatchScan, startBatchScan } from '../../../../ZoeW/src/features/batch-scan';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { ORIGIN_RESAVE_MS, originProbeHolds } from '../../../../ZoeW/src/features/origin-probe';
import { addOrUpdateEntry, confirmPhone, triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import {
    SCAN_QUEUE_BUSY_RETRY_MS, SCAN_QUEUE_MAX, SCAN_QUEUE_OFFLINE_RECHECK_MS, SCAN_QUEUE_RETRY_STEPS_MS, enqueueScannedBarcode, enqueueScannedBarcodes, fillScanQueueRow, importScanQueue, returnCancelledScan, SCAN_QUEUE_ROW_TIMEOUT_MS,
    openScanQueueModal, removeScanQueueRow, resetScanQueue, restoreScanQueue, retryScanQueueLookups, scanQueueActive, scanQueueRowCounts, scanQueueState,
    unlockScanQueueLookups
} from '../../../../ZoeW/src/features/scan-queue';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { encryptLookupSecret } from '../../../../ZoeW/src/services/crypto';
import { setFieldValue } from '../../../../ZoeW/src/app/refs';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { ScanQueueModal, ScanQueueStrip } from '../../../../ZoeW/src/app/components/modals/ScanQueueModal';
import { mount, step, unmount } from './native/react-harness';
import { SCAN_MONEY_MAX } from '../../../../ZoeW/src/domain/parcel-number';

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

function until(check: () => void) {
    return vi.waitFor(check, { timeout: 4500 });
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
        // A884 ៖ «✅» ពណ៌បៃតង នៅពេលមិនបានរក្សាទុកសូម្បីតែ ១ កញ្ចប់ ➜ បុគ្គលិកមើលមួយភ្លែតថាចូលប្រវត្តិហើយ
        expect(toasts.filter((t) => t.includes('បញ្ចូល 0 កញ្ចប់'))).toEqual(['⚠️ បញ្ចូល 0 កញ្ចប់ · ⚠️ បរាជ័យ 2']);
    });

    it('Supabase ៖ server មិនឆ្លើយក្នុង ៣០ វិនាទី ➜ ជួរចេញពី «📥» មិនផ្ញើម្ដងទៀត · ភស្តុតាងស្កេននៅ hold ហើយមិនឲ្យការស្តារប៉ះរហូតចម្លើយមកដល់', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, fcAmount: 1, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await settle();
        const sent: string[][] = [];
        let answer!: (value: any) => void;
        firebaseState.fb = new Proxy(memory.sdk as any, { get(target, key) {
            if (key === '__supabase') return true;
            if (key === 'commitScanOperations') return (_db: any, items: any[]) => {
                sent.push(items.map((item: any) => item.opId));
                return new Promise((resolve) => { answer = resolve; });
            };
            return Reflect.get(target, key);
        } }) as any;
        const evidence = () => heldEvidence().map((entry) => [entry.barcode, entry.phase]).sort();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const importing = importScanQueue();
        await until(() => expect(sent.map((ids) => ids.length)).toEqual([2]));
        expect(evidence()).toEqual([[A1, 'claim-pending'], [A2, 'claim-pending']]);
        expect([scanQueueState.importing, scanQueueState.progress]).toEqual([true, '⏳ កំពុងបញ្ចូល 0/2...']);
        await vi.advanceTimersByTimeAsync(30000);
        await importing;
        expect([scanQueueState.importing, scanQueueState.progress]).toEqual([false, '']);
        expect([row(A1), row(A2)]).toEqual([undefined, undefined]);
        expect(evidence()).toEqual([[A1, 'hold'], [A2, 'hold']]);
        expect(retainedPendingScans(), 'server អាចនៅឆ្លើយ ➜ ការស្តារមិនទាន់ប៉ះ').toEqual([]);
        expect(toasts.some((text) => text.includes('⏳ កំពុងរក្សាទុក 2')), toasts.join(' | ')).toBe(true);
        await importScanQueue();
        expect(sent).toHaveLength(1);
        answer({ ok: true, seq: 1, startSeq: 1, now: Date.now(), docs: [], results: sent[0].map((opId) => ({ opId, status: 'applied' })) });
        await until(() => expect(retainedPendingScans().map((entry: any) => entry.barcode).sort(), 'ចម្លើយមកដល់ ➜ ការស្តារផ្ទៀងវា').toEqual([A1, A2]));
    });

    it('Supabase ៖ ចម្លើយមកក្រោយ ៣០ វិនាទីថា «មិនបានសរសេរ» ➜ ភស្តុតាងបិទ មិនជាប់ «ការស្កេនមិនទាន់ចប់» រហូត · កញ្ចប់ត្រឡប់មកជួរ', async () => {
        for (const code of [A1, A2, A3]) upstream[code] = { billCode: code, consigneeMobile: '0810001' + code.slice(-2), agentAmount: 2, recSite: 'Shenzhen' };
        [A1, A2, A3].forEach((code) => triggerScanAction(code));
        await settle();
        const sent: any[][] = [];
        let answer!: (value: any) => void;
        const statuses: Record<string, string> = { [A1]: 'busy', [A2]: 'taken', [A3]: 'conflict' };
        firebaseState.fb = new Proxy(memory.sdk as any, { get(target, key) {
            if (key === '__supabase') return true;
            if (key === 'commitScanOperations') return (_db: any, items: any[]) => { sent.push(items); return new Promise((resolve) => { answer = resolve; }); };
            return Reflect.get(target, key);
        } }) as any;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const importing = importScanQueue();
        await until(() => expect(sent.map((items) => items.length)).toEqual([3]));
        await vi.advanceTimersByTimeAsync(30000);
        await importing;
        expect(scanQueueState.rows).toEqual([]);
        expect(heldEvidence().map((entry) => entry.phase)).toEqual(['hold', 'hold', 'hold']);
        toasts.length = 0;
        const codeOf = (item: any) => heldEvidence().find((entry) => entry.id === item.opId)?.barcode;
        // server ពិតឆ្លើយ «conflict» តែពេលវាមាន operation លេខដដែលដែលខ្លឹមសារខុស (`zoe_scan_commit_v3`) ➜ ការស្តារអានឃើញវា ហើយមិនប៉ះ។
        const clash = sent[0].find((item) => codeOf(item) === A3);
        memory.put('zoew_scan_operations/' + clash.opId, { v: 2, id: clash.opId, phase: 'admitted', code: 'OTHER' });
        answer({ ok: true, seq: 1, startSeq: 1, now: Date.now(), docs: [], results: sent[0].map((item) => ({ opId: item.opId, status: statuses[codeOf(item)] })) });
        await until(() => expect(heldEvidence().map((entry) => entry.barcode), 'server ទុកប្រតិបត្តិការ (conflict) ➜ នៅឲ្យការស្តារផ្ទៀង').toEqual([A3]));
        await until(() => expect(scanQueueState.rows.map((r) => [r.code, r.state, r.phone, r.cod])).toEqual([[A1, 'found', '081000101', 2]]));
        expect(toasts).toEqual([expect.stringContaining('មិនបានរក្សាទុក 1 កញ្ចប់'), expect.stringContaining('ស្ទួន 1 កញ្ចប់')]);
        await resumePendingScanOperations();
        expect(heldEvidence().map((entry) => entry.barcode)).toEqual([A3]);

        const again = importScanQueue();
        await until(() => expect(sent.map((items) => items.length), 'ចុច «បញ្ចូល» ម្ដងទៀត ➜ ផ្ញើតែកញ្ចប់ដែលត្រឡប់មក').toEqual([3, 1]));
        await vi.advanceTimersByTimeAsync(30000);
        await again;
        expect(scanQueueState.rows).toEqual([]);
        answer(null);
        await until(() => expect(scanQueueState.rows.map((r) => [r.code, r.state]), 'server គ្មាន RPC ➜ គ្មានអ្វីផ្ញើ').toEqual([[A1, 'found']]));
        expect(heldEvidence().map((entry) => entry.barcode)).toEqual([A3]);
    });

    it('Supabase ៖ server គ្មាន RPC ជាដុំ (ចម្លើយទទេ) ➜ បញ្ចូលម្ដងមួយៗ · ភស្តុតាងស្កេនជាដុំបិទ · គ្មានកញ្ចប់បាត់ ឬស្ទួន', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, fcAmount: 1, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await settle();
        const asked: number[] = [];
        firebaseState.fb = new Proxy(memory.sdk as any, { get(target, key) {
            if (key === '__supabase') return true;
            if (key === 'commitScanOperations') return async (_db: any, items: any[]) => { asked.push(items.length); return null; };
            return Reflect.get(target, key);
        } }) as any;
        await importScanQueue();
        await settle();
        expect(asked[0], 'ដុំដំបូងសាក RPC').toBe(2);
        expect([historyOwning(A1)?.barcodes.length, historyOwning(A2)?.barcodes.length]).toEqual([1, 1]);
        expect(scanQueueState.rows).toEqual([]);
        expect(toasts.some((text) => text.includes('✅ បញ្ចូល 2')), toasts.join(' | ')).toBe(true);
        expect(createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope())).toEqual([]);
        expect(retainedPendingScans()).toEqual([]);
    });

    it('បញ្ចូលម្ដងមួយៗ ៖ server បដិសេធកញ្ចប់ទី ១ ➜ ដោះលេខវិញ · ជួរនៅ · កញ្ចប់ទី ២ ចូល · សាកម្ដងទៀតបាន', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await settle();
        let refuse = true;
        const commit = memory.sdk.runTransaction;
        memory.sdk.runTransaction = (async (ref: any, update: any) => {
            if (refuse && ref.path.startsWith(H + '/')) {
                const next = update(memory.get(ref.path));
                if (JSON.stringify(next ?? null).includes(A1)) throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });
            }
            return commit(ref, update);
        }) as any;
        await importScanQueue();
        await settle();
        const operations = () => Object.values(memory.get('zoew_scan_operations') || {}).map((op: any) => [op.code, op.phase]).sort();
        expect([historyOwning(A1), historyOwning(A2)?.barcodes.length]).toEqual([undefined, 1]);
        expect(operations()).toEqual([[A1, 'cancelled'], [A2, 'committed']]);
        expect(memory.get('zoew_barcode_registry/' + A1), 'លេខទំនេរសម្រាប់ស្កេនម្ដងទៀត').toBeNull();
        expect(row(A1), 'មិនបានរក្សាទុក ➜ នៅក្នុងជួរ').toMatchObject({ code: A1, state: 'found', phone: '081000101', cod: 2.5 });
        expect(row(A2)).toBeUndefined();
        expect(toasts.join(' | ')).toContain('⚠️ បរាជ័យ 1');
        expect(toasts.join(' | ')).not.toContain('⏳ កំពុងរក្សាទុក 1');
        refuse = false;
        await importScanQueue();
        await settle();
        expect(historyOwning(A1)?.barcodes.map((b: any) => [b.code, b.cod])).toEqual([[A1, 2.5]]);
        expect(scanQueueState.rows).toEqual([]);
    }, 20000);

    it('បញ្ចូលម្ដងមួយៗ ៖ កញ្ចប់ភ្ញៀវដដែលកំពុងជាប់ការងារឧបករណ៍ផ្សេង ➜ កញ្ចប់នៅក្នុងជួរ ➜ សាកម្ដងទៀតចូលកញ្ចប់ដដែល', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' } };
        const day = getFormattedDate();
        const shared = { id: 'id_shared', phone: '081000101', scanDate: day, time: '08:00:00', createdAt: Date.now() - 60000, count: 1, cod: 1, dod: 0, price: 1, isClosed: false, barcode: 'OTHER1',
            barcodes: [{ code: 'OTHER1', time: '08:00:00', cod: 1, dod: 0, locker: 'N/A', isClosed: false, createdAt: Date.now() - 60000 }] };
        const busy = { ...shared, scanPending: { intent: 'scan_otherdevice0001', code: 'OTHER2', at: Date.now() } };
        memory.put(H + '/id_shared', busy);
        dataState.scanHistory = [JSON.parse(JSON.stringify(busy))];
        triggerScanAction(A1);
        await settle();
        await importScanQueue();
        await settle();
        expect(historyOwning(A1)).toBeUndefined();
        expect(memory.get('zoew_barcode_registry/' + A1)).toBeNull();
        expect(row(A1)).toMatchObject({ code: A1, state: 'found' });
        memory.put(H + '/id_shared', shared);
        dataState.scanHistory = [JSON.parse(JSON.stringify(shared))];
        await importScanQueue();
        await settle();
        expect(historyOwning(A1)?.id).toBe('id_shared');
        expect(memory.get(H + '/id_shared').barcodes.map((b: any) => b.code)).toEqual(['OTHER1', A1]);
        expect(scanQueueState.rows).toEqual([]);
    });

    it.each(['អានមិនបាន', 'ខូច'])('A1079 ៖ លទ្ធផលមិនដឹង ហើយ journal %s ➜ ការបញ្ចូលចប់ធម្មតា · កញ្ចប់រង់ចាំការផ្ទៀង ⛔ មិនជាប់ មិនផ្ញើម្ដងទៀត', async (fault) => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5 } };
        triggerScanAction(A1);
        await until(() => expect(scanQueueState.rows.map((r) => r.state)).toEqual(['found']));
        const commit = memory.sdk.runTransaction, key = appLocalStore.key;
        let broken = false;
        memory.sdk.runTransaction = ((ref: any, update: any) => {
            if (!ref.path.startsWith(H + '/')) return commit(ref, update);
            broken = true;
            if (fault === 'ខូច') for (let i = 0; i < appLocalStore.length; i++) { const name = appLocalStore.key(i)!; if (name.includes('scan_') && name.endsWith(':prepared')) appLocalStore.setItem(name, '{'); }
            return Promise.reject(Object.assign(new Error('disconnect'), { txOutcome: 'unknown' }));
        }) as any;
        const spy = vi.spyOn(appLocalStore, 'key').mockImplementation((i: number) => { if (broken && fault === 'អានមិនបាន') throw new Error('storage'); return key.call(appLocalStore, i); });
        try {
            await importScanQueue();
            expect(broken, 'លក្ខខណ្ឌមុន').toBe(true);
            expect([scanQueueState.importing, scanQueueState.rows]).toEqual([false, []]);
            expect(toasts.join(' | ')).toContain('⏳ កំពុងរក្សាទុក 1');
        } finally { spy.mockRestore(); }
    });

    it('បញ្ចូលម្ដងមួយៗ ៖ server ឆ្លើយយឺតជាង ១៥ វិនាទី ➜ ឈប់ផ្ញើ · កញ្ចប់មិនទាន់ផ្ញើនៅក្នុងជួរ · ចុះយឺត ➜ ប្រវត្តិមានម្ដង', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000101', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await until(() => expect(scanQueueState.rows.map((r) => r.state)).toEqual(['found', 'found']));
        const commit = memory.sdk.runTransaction;
        const held: (() => Promise<void>)[] = [];
        memory.sdk.runTransaction = ((ref: any, update: any) => (ref.path.startsWith(H + '/')
            ? new Promise((resolve) => { held.push(async () => resolve(await commit(ref, update) as any)); }) : commit(ref, update))) as any;
        const importing = importScanQueue();
        await until(() => expect(held).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(SCAN_QUEUE_ROW_TIMEOUT_MS + 1);
        await importing;
        expect(held, 'មិនផ្ញើកញ្ចប់បន្ទាប់').toHaveLength(1);
        expect(toasts.join(' | ')).toContain('⏳ កំពុងរក្សាទុក 1 · ⏸️ មិនទាន់បញ្ចូល 1');
        expect(scanQueueState.rows.map((r) => [r.code, r.state])).toEqual([[A2, 'found']]);
        await held[0]();
        await until(() => expect(heldEvidence()).toEqual([]));
        expect(historyOwning(A1)?.barcodes.map((b: any) => [b.code, b.cod])).toEqual([[A1, 2.5]]);
        expect(scanQueueState.rows.map((r) => r.code), 'កញ្ចប់ដែលចុះហើយ មិនត្រឡប់មកជួរ').toEqual([A2]);
        memory.sdk.runTransaction = commit;
        const later = Date.now() + ORIGIN_RESAVE_MS + 1000;
        vi.spyOn(Date, 'now').mockImplementation(() => later);
        const saved = historyOwning(A1);
        originProbeHolds(saved, saved.createdAt, later, false);
        await until(() => expect(historyOwning(A1).origins, 'A1085 ៖ កញ្ចប់ចុះយឺត ➜ ប្រភព ZTO ចូល DB ក្នុងការសម្អាតជុំបន្ទាប់').toEqual({ [barcodeRegistryKey(A1)]: 'Shenzhen' }));
        vi.mocked(Date.now).mockRestore();
    });

    it.each(['សំណើប្រវត្តិអស់ពេល ហើយក្រោយមក server ថាមិនបានចុះ', 'បណ្តាញដាច់មុនសរសេរប្រវត្តិ ➜ ការស្តារបញ្ជាក់ថាមិនបានចុះ'] as const)(
        'កញ្ចប់ដែលបញ្ជាក់ថាមិនបានរក្សាទុក ត្រឡប់មកជួរវិញ ៖ %s', async (how) => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' } };
        triggerScanAction(A1);
        await until(() => expect(row(A1)?.state).toBe('found'));
        const stalled = how.startsWith('សំណើ');
        const commit = memory.sdk.runTransaction;
        let refuse: ((error: unknown) => void) | null = null;
        let offline = !stalled;
        memory.sdk.runTransaction = ((ref: any, update: any) => {
            if (stalled && !refuse && ref.path.startsWith(H + '/')) return new Promise((_resolve, reject) => { refuse = reject; });
            if (offline && ref.path === 'zoew_monthly_revenue_cod_dod') return Promise.reject(Object.assign(new Error('disconnect'), { txOutcome: 'unknown' }));
            return commit(ref, update);
        }) as any;
        const importing = importScanQueue();
        if (stalled) {
            await until(() => expect(refuse).toBeTruthy());
            await vi.advanceTimersByTimeAsync(SCAN_QUEUE_ROW_TIMEOUT_MS + 1);
        }
        await importing;
        expect(scanQueueState.rows, 'លទ្ធផលមិនទាន់ដឹង ➜ មិននៅក្នុងជួរ').toEqual([]);
        expect(heldEvidence()).toHaveLength(1);
        offline = false;
        if (stalled) refuse!(Object.assign(new Error('disconnect'), { txOutcome: 'not-applied' }));
        else await resumePendingScanOperations();
        await until(() => expect(scanQueueState.rows.map((r) => [r.code, r.state, r.phone, r.cod])).toEqual([[A1, 'found', '081000101', 2.5]]));
        expect(historyOwning(A1)).toBeUndefined();
        expect(memory.get('zoew_barcode_registry/' + A1)).toBeNull();
        void importScanQueue();
        await until(() => expect(scanQueueState.importing).toBe(false));
        expect(historyOwning(A1)?.barcodes.map((b: any) => [b.code, b.cod])).toEqual([[A1, 2.5]]);
        expect(scanQueueState.rows).toEqual([]);
    }, 20000);

    it('កញ្ចប់ទី ១ អស់ពេល ហើយបញ្ជាក់ថាមិនចុះ មុនកញ្ចប់ទី ២ ចប់ ➜ ជួរនៅកញ្ចប់ទី ១ · សារសរុបរាប់ជាបរាជ័យ', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await until(() => expect(scanQueueState.rows.map((r) => r.state)).toEqual(['found', 'found']));
        const commit = memory.sdk.runTransaction;
        let refuse: ((error: unknown) => void) | null = null;
        let claimSecond: (() => void) | null = null;
        let saveSecond: (() => void) | null = null;
        memory.sdk.runTransaction = ((ref: any, update: any) => {
            const text = ref.path.startsWith(H + '/') ? JSON.stringify(update(memory.get(ref.path)) ?? null) : '';
            if (!refuse && text.includes(A1)) return new Promise((_resolve, reject) => { refuse = reject; });
            if (!saveSecond && text.includes(A2)) return new Promise((resolve) => { saveSecond = () => resolve(commit(ref, update) as any); });
            if (!claimSecond && ref.path === 'zoew_barcode_registry/' + A2) return new Promise((resolve) => { claimSecond = () => resolve(commit(ref, update) as any); });
            return commit(ref, update);
        }) as any;
        const importing = importScanQueue();
        await until(() => { expect(refuse).toBeTruthy(); expect(claimSecond).toBeTruthy(); });
        await vi.advanceTimersByTimeAsync(SCAN_QUEUE_ROW_TIMEOUT_MS - 5000);
        claimSecond!();
        await until(() => expect(saveSecond).toBeTruthy());
        await vi.advanceTimersByTimeAsync(5000);
        refuse!(Object.assign(new Error('disconnect'), { txOutcome: 'not-applied' }));
        await until(() => expect(toasts.join(' | ')).toContain('(' + A1 + ') មិនបានរក្សាទុក'));
        expect(scanQueueState.importing, 'កញ្ចប់ទី ២ នៅរត់').toBe(true);
        saveSecond!();
        await importing;
        expect(toasts.join(' | ')).toContain('✅ បញ្ចូល 1 កញ្ចប់ · ⚠️ បរាជ័យ 1');
        expect(historyOwning(A1)).toBeUndefined();
        expect(historyOwning(A2)?.barcodes.map((b: any) => b.code)).toEqual([A2]);
        expect(scanQueueState.rows.map((r) => [r.code, r.state])).toEqual([[A1, 'found']]);
        expect(row(A1)!.note).toContain('បញ្ចូលមិនបាន');
    });

    it('ស្កេនផ្ទាល់ដែលមិនបានរក្សាទុក ឬលេខដែលប្រវត្តិមានរួច ➜ មិនចូលជួរ', async () => {
        memory.sdk.runTransaction = ((commit) => (async (ref: any, update: any) => {
            if (ref.path.startsWith(H + '/')) throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });
            return commit(ref, update);
        }))(memory.sdk.runTransaction) as any;
        expect(await addOrUpdateEntry(A1, '081000101', 2.5, 0)).toBe('unknown');
        await settle();
        expect(toasts.join(' | ')).toContain('(' + A1 + ') មិនបានរក្សាទុក');
        expect(scanQueueState.rows).toEqual([]);
        dataState.scanHistory = [{ id: 'id_used', phone: '081000101', scanDate: getFormattedDate(), barcodes: [{ code: A2 }] }] as any;
        returnCancelledScan({ id: 'op_other', barcode: A2, mode: 'queue-import' });
        expect(scanQueueState.rows).toEqual([]);
        returnCancelledScan({ id: 'op_other', barcode: A1, mode: 'queue-import' });
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A1]);
    });

    it('ការងារចាស់របស់លេខដដែលត្រូវបោះបង់ ខណៈការងារថ្មីកំពុងសរសេរ ឬរង់ចាំវេន ➜ ជួរមិនថា «បរាជ័យ»', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000101', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await until(() => expect(scanQueueState.rows.map((r) => r.state)).toEqual(['found', 'found']));
        const commit = memory.sdk.runTransaction;
        let claimLost = true;
        const answers: (() => void)[] = [];
        memory.sdk.runTransaction = ((ref: any, update: any) => {
            if (claimLost && ref.path.startsWith('zoew_barcode_registry/')) return Promise.reject(new Error('disconnect'));
            if (ref.path.startsWith(H + '/')) return new Promise((_resolve, reject) => { answers.push(() => reject(Object.assign(new Error('disconnect'), { txOutcome: 'unknown' }))); });
            return commit(ref, update);
        }) as any;
        await importScanQueue();
        expect(scanQueueState.rows.map((r) => [r.code, r.state, r.note.includes('បញ្ចូលមិនបាន')])).toEqual([[A1, 'found', true], [A2, 'found', true]]);
        const old = heldEvidence().map((entry) => entry.id);
        expect(old).toHaveLength(2);
        claimLost = false;
        const importing = importScanQueue();
        await until(() => expect(answers).toHaveLength(1));
        await resumePendingScanOperations();
        await until(() => expect(heldEvidence().filter((entry) => old.includes(entry.id))).toEqual([]));
        expect(scanQueueState.rows.map((r) => [r.code, r.state])).toEqual([[A1, 'saving'], [A2, 'saving']]);
        answers[0]();
        await until(() => { vi.advanceTimersByTime(500); expect(answers).toHaveLength(2); });
        answers[1]();
        await importing;
        expect(heldEvidence().map((entry) => entry.barcode).sort()).toEqual([A1, A2]);
        expect(toasts[toasts.length - 1]).toContain('⏳ កំពុងរក្សាទុក 2');
        expect(scanQueueState.rows).toEqual([]);
    });

    it('លេខដែល server ថាជារបស់គេរួច (ស្ទួន) ➜ ចេញពីជួរ មិនត្រឡប់មកវិញ', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' } };
        memory.put('zoew_barcode_registry/' + A1, true);
        triggerScanAction(A1);
        await settle();
        await importScanQueue();
        await settle();
        expect(historyOwning(A1)).toBeUndefined();
        expect(memory.get('zoew_barcode_registry/' + A1)).toBe(true);
        expect(toasts.join(' | ')).toContain('♻️ ស្ទួន 1');
        expect(scanQueueState.rows).toEqual([]);
    });

    it('Supabase ៖ ឃ្លាំងឧបករណ៍ពេញនៅកញ្ចប់ទី ២ ➜ មិនផ្ញើអ្វីទៅ server · ភស្តុតាងកញ្ចប់ទី ១ បិទ · ជួរនៅគ្រប់', async () => {
        upstream = {
            [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5, recSite: 'Shenzhen' },
            [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 4, recSite: 'Ho Chi Minh' }
        };
        triggerScanAction(A1);
        triggerScanAction(A2);
        await settle();
        let sent = 0;
        firebaseState.fb = new Proxy(memory.sdk as any, { get(target, key) {
            if (key === '__supabase') return true;
            if (key === 'commitScanOperations') return async () => { sent++; return null; };
            return Reflect.get(target, key);
        } }) as any;
        const write = appLocalStore.setItem.bind(appLocalStore);
        const full = vi.spyOn(appLocalStore, 'setItem').mockImplementation((key: string, value: string) => {
            if (key !== SCAN_QUEUE_KEY && String(value).includes(A2)) throw new DOMException('full', 'QuotaExceededError');
            write(key, value);
        });
        await importScanQueue();
        await settle();
        full.mockRestore();
        expect(sent).toBe(0);
        expect(memory.get(H) || {}).toEqual({});
        expect([row(A1)?.state, row(A2)?.state]).toEqual(['found', 'found']);
        expect(createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope()), 'កញ្ចប់ទី ១ មិនបានផ្ញើ ➜ គ្មានភស្តុតាងជាប់').toEqual([]);
        expect(retainedPendingScans()).toEqual([]);
        firebaseState.fb = memory.sdk as any;
        await importScanQueue();
        await settle();
        expect([historyOwning(A1)?.barcodes.length, historyOwning(A2)?.barcodes.length], 'ឃ្លាំងទំនេរ ➜ បញ្ចូលម្ដងទៀតបាន').toEqual([1, 1]);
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

    it('Lookup Sheet/API ឆ្លើយ COD ជារៀល ឬអក្សរលាយ ➜ «⚠️» មិនអានជាដុល្លារ · «$4.50» និង «4.50 USD» ➜ ដុល្លារធម្មតា', async () => {
        const A5 = '77130500000105';
        const A6 = '77130500000106';
        lookupConfig({ url: 'https://sheet.example.invalid/api?barcode={barcode}', phoneField: 'data.phone', codField: 'data.cod', dodField: 'data.dod' });
        upstream = {
            [A1]: { phone: '081000301', cod: '20000៛', dod: 0 },
            [A2]: { phone: '081000302', cod: 'KHR 5000', dod: 0 },
            [A3]: { phone: '081000303', cod: '1,250', dod: 0 },
            [A4]: { phone: '081000304', cod: 2, dod: '12abc' },
            [A5]: { phone: '081000305', cod: '$4.50', dod: 0 },
            [A6]: { phone: '081000306', cod: '4.50 USD', dod: '1' }
        };
        for (const code of [A1, A2, A3, A4, A5, A6]) triggerScanAction(code);
        await settle(120);
        expect(row(A1), '«20000៛» មិនមែន $20000').toMatchObject({ state: 'missing', cod: 0 });
        expect(row(A1)!.note).toContain('COD «20000៛»');
        expect(row(A2), '«KHR 5000» មិនមែន $5000').toMatchObject({ state: 'missing', cod: 0 });
        expect(row(A3), '«1,250» មិនមែន $1').toMatchObject({ state: 'missing', cod: 0 });
        expect(row(A4), '«12abc» មិនមែន $12').toMatchObject({ state: 'missing', cod: 2, dod: 0 });
        expect(row(A4)!.note).toContain('DOD «12abc»');
        expect(row(A5)).toMatchObject({ state: 'found', cod: 4.5, dod: 0 });
        expect(row(A6)).toMatchObject({ state: 'found', cod: 4.5, dod: 1 });
    });

    it.each(['20000៛', '៛20000', '1,250', 'KHR 5000'].flatMap((cod) => [[cod, true], [cod, false]] as const))('Lookup API ឆ្លើយ COD «%s» ហើយតារាងអតិថិជនទាញរួច (cache លឿន %s) ➜ «🔄» ក្រោយ cache ផុត នៅ «⚠️» · មិនក្លាយជាដុល្លារ ឬ $0', async (cod, fastMode) => {
        lookupConfig({ url: 'https://sheet.example.invalid/api?barcode={barcode}', phoneField: 'data.phone', codField: 'data.cod', dodField: 'data.dod', fastMode });
        lookupState.customerDataTableRows = [{ barcode: A2, phone: '081000302', cod: 3, dod: 0 }];
        lookupState.customerDataTableFetchedAt = Date.now();
        upstream = { [A1]: { phone: '081000301', cod, dod: 0 } };
        triggerScanAction(A1);
        await settle(120);
        expect(row(A1)).toMatchObject({ state: 'missing', cod: 0 });
        lookupFastCache.clear();
        retryScanQueueLookups(A1);
        await settle(120);
        expect(row(A1)).toMatchObject({ state: 'missing', cod: 0 });
        expect(row(A1)!.note).toContain(`COD «${cod}»`);
        await importScanQueue();
        expect(historyOwning(A1)).toBeUndefined();
        expect(lookupState.customerDataTableRows!.map((r) => [r.barcode, r.cod])).toEqual([[A2, 3]]);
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
        triggerScanAction(A2);
        await settle();
        removeScanQueueRow(A1);
        expect(scanQueueState.rows.map((r: any) => r.code), 'ជួរផ្សេងនៅដដែល').toEqual([A2]);
        removeScanQueueRow(A2);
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
        expect(row(A1)!.note, 'មូលហេតុពី Lookup បង្ហាញលើជួរ').toContain('មិនអាចភ្ជាប់ ZTO បាន');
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

    it('ក្រៅបណ្ដាញ ៖ ស្កេន ឬចុច «រកម្ដងទៀត» ប៉ុន្មានដងក៏នាឡិកាពិនិត្យមានតែមួយ · លុបជួរ ➜ គ្មាននាឡិកានៅសល់', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        enqueueScannedBarcodes([A1, A2]);
        for (let i = 0; i < 5; i++) retryScanQueueLookups();
        enqueueScannedBarcode(A3);
        expect(scanQueueState.rows.map((r) => r.state)).toEqual(['wait', 'wait', 'wait']);
        expect(vi.getTimerCount()).toBe(1);
        await vi.advanceTimersByTimeAsync(SCAN_QUEUE_OFFLINE_RECHECK_MS * 3);
        expect(vi.getTimerCount(), 'ការពិនិត្យបន្ទាប់ក៏មានតែមួយ').toBe(1);
        resetScanQueue();
        expect(vi.getTimerCount(), 'ជួរទទេ ➜ គ្មានអ្វីរត់').toBe(0);
        online.mockReturnValue(true);
        await vi.advanceTimersByTimeAsync(SCAN_QUEUE_OFFLINE_RECHECK_MS * 2);
        expect(functionCalls).toEqual([]);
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
        (securityState.pinTargetAction as any)();
        await settle(80);
        expect(scanQueueState.locked).toBe(false);
        expect(scanQueueRowCounts(scanQueueState.rows)).toEqual({ found: 2, missing: 0, looking: 0 });
        unregisterModalMeta('pinSetupModal');
    });

    it('បិទផ្ទាំង PIN ហើយ ➜ ចុច «🔒 វាយ PIN» សួរម្ដងទៀត ➜ PIN ត្រូវ ➜ Lookup បន្ត', async () => {
        registerModalMeta('pinSetupModal', {});
        const key = await webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as any;
        securityState.lookupSecretKey = key;
        lookupConfig({ headerName: 'X-Zoe-Proxy-Key', headerValueEnc: await encryptLookupSecret(KEY) });
        securityState.lookupSecretKey = null;
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 }, [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 1 } };
        enqueueScannedBarcode(A1);
        await settle();
        const asking = () => uiState.modalStack.filter((id) => id === 'pinSetupModal').length;
        expect(asking()).toBe(1);
        closeModal('pinSetupModal');
        securityState.pinTargetAction = null;
        enqueueScannedBarcode(A2);
        await settle();
        expect(row(A2)!.state).toBe('locked');
        expect(asking(), 'ស្កេនថ្មីមិនរំខានដោយផ្ទាំង PIN ម្ដងទៀត').toBe(0);
        unlockScanQueueLookups();
        expect(asking(), 'ចុចប៊ូតុង ➜ សួរ PIN').toBe(1);
        unlockScanQueueLookups();
        expect(asking(), 'ផ្ទាំង PIN កំពុងបើក ➜ មិនបើកស្ទួន').toBe(1);
        securityState.lookupSecretKey = key;
        closeModal('pinSetupModal');
        (securityState.pinTargetAction as any)();
        await settle(80);
        expect(scanQueueState.locked).toBe(false);
        expect([row(A1)?.state, row(A2)?.state]).toEqual(['found', 'found']);
        unregisterModalMeta('pinSetupModal');
    });

    it('👁️ មើល ➜ បើកផ្ទាំងជួរ ហើយដកកញ្ចប់ដែលឧបករណ៍ផ្សេងបញ្ចូលរួច · ✏️ លើកញ្ចប់បែបនោះ ➜ ប្រាប់ មិនបើកផ្ទាំងបំពេញ', async () => {
        registerModalMeta('scanQueueModal', {});
        registerModalMeta('phoneModal', {});
        enqueueScannedBarcodes([A1, A2, A3]);
        await settle();
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A1, A2, A3]);
        const used = (code: string) => ({ id: 'row_' + code, phone: '081', scanDate: '2026-12-01', count: 1, barcodes: [{ code, cod: 1, dod: 0 }] });
        dataState.scanHistory = [used(A1)] as any;
        openScanQueueModal();
        expect(uiState.modalStack).toContain('scanQueueModal');
        expect(scanQueueState.rows.map((r) => r.code), 'កញ្ចប់ដែលមានក្នុងប្រវត្តិ ➜ ចេញពីជួរ').toEqual([A2, A3]);
        dataState.scanHistory = [used(A1), used(A2)] as any;
        toasts.length = 0;
        fillScanQueueRow(A2);
        expect(toasts.join(' | ')).toContain('(' + A2 + ') មានក្នុងប្រព័ន្ធរួចហើយ');
        expect(uiState.modalStack, 'មិនបិទជួរ មិនបើកផ្ទាំងលេខទូរស័ព្ទ').toEqual(['scanQueueModal']);
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([A3]);
        expect(JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY)!).queues[0].codes).toEqual([A3]);
        unregisterModalMeta('phoneModal');
        unregisterModalMeta('scanQueueModal');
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

    describe('A975 ៖ ស្កេនមុនមានអ្នកចូលប្រព័ន្ធ (Firebase SDK មិនទាន់មក) ➜ ជួរនៅក្នុងឧបករណ៍', () => {
        const B1 = '7711B00000001', B2 = '7711B00000002';
        const lists = () => Object.fromEntries((JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY) || '{"queues":[]}').queues as any[]).map((q) => [q.uid || '(គ្មានអ្នកចូល)', q.codes]));
        const nobody = () => { firebaseState.auth = null; firebaseState.db = null; firebaseState.authGeneration++; };
        const pageReloads = () => { resetScanQueue(); restoreScanQueue(); };
        const shown = () => scanQueueState.rows.map((r) => r.code);

        it('⛔ ទំព័រផ្ទុកឡើងវិញ ➜ លេខនៅក្នុងជួរ · ចូលប្រព័ន្ធ ➜ ចូលជួររបស់អ្នកនោះម្ដងគត់ · ដកចេញហើយមិនត្រឡប់មកវិញ', () => {
            enqueueScannedBarcode(B1);
            nobody();
            pageReloads();
            expect(shown(), 'ជួររបស់គណនីមិនបង្ហាញពេលគ្មានអ្នកចូល').toEqual([]);
            enqueueScannedBarcode(A1);
            enqueueScannedBarcode(A2);
            expect(lists()).toEqual({ 'queue-owner': [B1], '(គ្មានអ្នកចូល)': [A1, A2] });
            pageReloads();
            expect(shown()).toEqual([A1, A2]);
            removeScanQueueRow(A2);
            expect(lists()['(គ្មានអ្នកចូល)']).toEqual([A1]);
            enqueueScannedBarcode(A3);
            resetScanQueue();
            signInAs('queue-owner');
            restoreScanQueue();
            expect(shown()).toEqual([B1, A1, A3]);
            expect(lists()).toEqual({ 'queue-owner': [B1, A1, A3] });
            removeScanQueueRow(A1);
            pageReloads();
            expect(shown()).toEqual([B1, A3]);
            signInAs('other-account');
            restoreScanQueue();
            expect(shown()).toEqual([]);
        });

        it('ចូលប្រព័ន្ធដោយគ្មានការផ្ទុកទំព័រឡើងវិញ ➜ លេខចូលជួរ ហើយបញ្ជីគ្មានអ្នកចូលទទេ', () => {
            nobody();
            enqueueScannedBarcodes([A1, A2]);
            signInAs('queue-owner');
            restoreScanQueue();
            expect(shown()).toEqual([A1, A2]);
            expect(lists()).toEqual({ 'queue-owner': [A1, A2] });
        });

        it('⛔ គ្មានអ្នកចូល ➜ មិនសួរ Lookup (លេខទូរស័ព្ទភ្ញៀវមិនលេច · គ្មានផ្ទាំង PIN) · ចូលប្រព័ន្ធ ➜ សួរម្ដងគត់', async () => {
            upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 1 } };
            nobody();
            enqueueScannedBarcode(A1);
            await settle();
            pageReloads();
            await settle();
            expect(functionCalls).toHaveLength(0);
            expect(row(A1)).toMatchObject({ state: 'wait', phone: '' });
            lookupConfig({ headerName: 'x-key', headerValue: '', headerValueEnc: 'locked' });
            pageReloads();
            await settle();
            expect(scanQueueState.locked).toBe(false);
            expect(uiState.modalStack).toEqual([]);
            lookupConfig();
            signInAs('queue-owner');
            restoreScanQueue();
            await settle();
            expect(row(A1)).toMatchObject({ state: 'found', phone: '081000101' });
            expect(functionCalls).toHaveLength(1);
        });

        it('ហាង ២ មាន Barcode ដដែល ➜ បញ្ជីគ្មានអ្នកចូលរបស់ហាងមួយមិនប៉ះពេលធ្វើការក្នុងហាងមួយទៀត', () => {
            signInAs('someone', 'https://other-shop.firebaseio.com');
            nobody();
            resetScanQueue();
            enqueueScannedBarcodes([A1, A2]);
            resetScanQueue();
            signInAs('queue-owner');
            restoreScanQueue();
            expect(shown()).toEqual([]);
            enqueueScannedBarcode(A1);
            expect(lists()).toEqual({ 'queue-owner': [A1], '(គ្មានអ្នកចូល)': [A1, A2] });
        });

        it('ជួរពេញ ➜ លេខដែលមិនចូលនៅក្នុងឧបករណ៍ · ហាងផ្សេងមិនទទួលលេខរបស់ហាងនេះ', () => {
            const many = Array.from({ length: SCAN_QUEUE_MAX - 1 }, (_, i) => '7711E' + String(i).padStart(8, '0'));
            enqueueScannedBarcodes(many);
            nobody();
            resetScanQueue();
            enqueueScannedBarcodes([A1, A2, B2]);
            resetScanQueue();
            signInAs('queue-owner', 'https://other-shop.firebaseio.com');
            restoreScanQueue();
            expect(shown()).toEqual([]);
            signInAs('queue-owner');
            restoreScanQueue();
            expect(shown()).toEqual([...many, A1]);
            expect(lists()['(គ្មានអ្នកចូល)']).toEqual([A2, B2]);
            removeScanQueueRow(many[0]);
            removeScanQueueRow(many[1]);
            pageReloads();
            expect(shown().slice(-3)).toEqual([A1, A2, B2]);
            expect(Object.keys(lists())).not.toContain('(គ្មានអ្នកចូល)');
        });
    });

    describe('A897 ៖ App បើកក្នុងផ្ទាំង browser ២ (ជួររួមគ្នាក្នុងឧបករណ៍)', () => {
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
    afterEach(() => { unmount(); uiState.modalDisplay = {}; });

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
        expect(document.querySelector('.scan-queue-meta')!.textContent).toMatch(/^081000101 · COD \$2\.00/);
        expect(document.querySelector('[aria-label="បំពេញ ' + A2 + '"]')).not.toBeNull();
        const confirm = () => { const el = document.querySelector<HTMLButtonElement>('#scanQueueModal .btn-confirm')!; return [el.textContent, el.disabled]; };
        expect(confirm(), 'ផ្ទាំងរាប់តែកញ្ចប់ដែលបញ្ចូលបាន').toEqual(['📥 បញ្ចូល 1', false]);
        const live = scanQueueState.rows;
        const row = (over: object) => ({ code: A1, state: 'found', phone: '081000101', cod: 0, dod: 0, from: '', note: '', ...over });
        const shown = (over: object) => {
            step(() => { scanQueueState.rows = [row(over)] as any; scanQueueState.flush(); });
            return Array.from(document.querySelectorAll('.scan-queue-section'), (s) => [s.querySelector('h4')!.textContent, s.querySelector('.scan-queue-meta, .scan-queue-note')!.textContent].join(' | '));
        };
        expect(shown({ dod: 3.5 })).toEqual(['✅ រកឃើញ (1) | 081000101 · DOD $3.50']);
        expect(shown({ cod: 1, dod: 2 })).toEqual(['✅ រកឃើញ (1) | 081000101 · COD $1.00 · DOD $2.00']);
        expect(shown({}), 'គ្មានប្រាក់ ➜ បង្ហាញ $0.00 មិនលាក់').toEqual(['✅ រកឃើញ (1) | 081000101 · COD $0.00']);
        expect(shown({ state: 'saving' })).toEqual(['✅ រកឃើញ (1) | 081000101 · COD $0.00']);
        expect(confirm(), 'កំពុងរក្សាទុក ➜ មិនរាប់ម្ដងទៀត').toEqual(['📥 បញ្ចូល 0', true]);
        for (const state of ['wait', 'looking', 'retry']) expect(shown({ state }), state).toEqual(['🔎 កំពុងរក (1) | 🔎 កំពុងរក...']);
        for (const state of ['missing', 'failed', 'locked']) expect(shown({ state }), state).toEqual(['⚠️ រកមិនឃើញ (1) | ⚠️ រកមិនឃើញ']);
        step(() => { scanQueueState.rows = live; scanQueueState.flush(); });
        step(() => { uiState.modalDisplay = {}; uiState.modalStack = []; uiState.isModalOpen = false; });
        await importScanQueue();
        await settle();
        step(() => {});
        expect(document.getElementById('scanQueueStrip')!.textContent).toContain('📥 ជួរ 1 · ✅ 0 · ⚠️ 1');
        expect((document.querySelector('.scan-queue-go') as HTMLButtonElement).disabled).toBe(true);
    });

    const button = (selector: string) => {
        const found = document.querySelector<HTMLButtonElement>(selector);
        if (!found) throw new Error('គ្មានប៊ូតុង ' + selector);
        return found;
    };
    const footer = (label: string) => {
        const found = [...document.querySelectorAll<HTMLButtonElement>('#scanQueueModal > .modal-content > .modal-btns:last-child button')].find((b) => b.textContent!.includes(label));
        if (!found) throw new Error('គ្មានប៊ូតុង ' + label);
        return found;
    };
    const press = async (target: () => HTMLButtonElement) => {
        step(() => { target().click(); });
        await settle();
        step(() => { scanQueueState.flush(); });
    };
    const codes = () => scanQueueState.rows.map((r) => r.code);
    const saved = () => JSON.parse(appLocalStore.getItem(SCAN_QUEUE_KEY) || '{"queues":[]}').queues[0]?.codes ?? [];
    const lookedUp = () => functionCalls.map((url) => url.searchParams.get('barcode'));
    async function openQueue(list: string[]) {
        mount(<><ScanQueueStrip /><ScanQueueModal /></>);
        step(() => { enqueueScannedBarcodes(list); });
        await settle();
        step(() => { scanQueueState.flush(); });
        await press(() => button('#scanQueueStrip .scan-queue-open'));
        expect(uiState.modalStack, 'ផ្ទាំងជួរបើក').toEqual(['scanQueueModal']);
        functionCalls.length = 0;
    }

    it('ប៊ូតុងនៃជួរនីមួយៗ ៖ ✕ ដកតែកញ្ចប់នោះ · 🔄 រកតែកញ្ចប់នោះ · «🔄 រកម្ដងទៀត» រកទាំងអស់ដែលខ្វះ', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2 }, [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 3 } };
        await openQueue([A1, A2, A3, A4]);
        expect(scanQueueState.rows.map((r) => r.state)).toEqual(['found', 'found', 'missing', 'missing']);
        await press(() => button('[aria-label="ដក ' + A2 + ' ចេញពីជួរ"]'));
        expect(codes(), 'ដកកញ្ចប់ដែលរកឃើញ').toEqual([A1, A3, A4]);
        expect(saved(), 'បើក App ឡើងវិញក៏លែងមាន').toEqual([A1, A3, A4]);
        upstream[A3] = { billCode: A3, consigneeMobile: '081000103', agentAmount: 1 };
        fn.resetCachesForTests();
        await press(() => button('[aria-label="រក ' + A3 + ' ម្ដងទៀត"]'));
        expect(lookedUp(), 'រកតែកញ្ចប់ដែលចុច').toEqual([A3]);
        expect([row(A3)!.state, row(A3)!.phone, row(A4)!.state]).toEqual(['found', '081000103', 'missing']);
        await press(() => footer('🔄 រកម្ដងទៀត (1)'));
        expect(lookedUp()).toEqual([A3, A4]);
        expect(row(A4)!.state, 'ZTO នៅតែគ្មាន').toBe('missing');
        await press(() => button('[aria-label="ដក ' + A4 + ' ចេញពីជួរ"]'));
        expect(codes(), 'ដកកញ្ចប់ដែលរកមិនឃើញ').toEqual([A1, A3]);
        expect([...document.querySelectorAll('#scanQueueModal h4')].map((h) => h.textContent)).toEqual(['✅ រកឃើញ (2)']);
    });

    it('✕ លើកញ្ចប់ដែលកំពុងរក ➜ ចេញពីជួរ ហើយចម្លើយដែលមកយឺតមិននាំវាត្រឡប់មកវិញ', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2 } };
        let open!: () => void;
        const gate = new Promise<void>((resolve) => { open = resolve; });
        const base = vi.mocked(globalThis.fetch).getMockImplementation()!;
        vi.stubGlobal('fetch', vi.fn(async (href: any, init: any) => {
            if (String(href).startsWith('https://example.invalid/')) await gate;
            return base(href, init);
        }));
        await openQueue([A1]);
        expect(row(A1)!.state).toBe('looking');
        await press(() => button('[aria-label="ដក ' + A1 + ' ចេញពីជួរ"]'));
        expect(codes()).toEqual([]);
        open();
        await settle(80);
        expect([codes(), saved()]).toEqual([[], []]);
        expect(document.querySelector('#scanQueueModal .scan-queue-empty')).not.toBeNull();
    });

    it.each([['✏️ កែកញ្ចប់រកឃើញ', A1, 'កែ ', '081000101', '2.5'], ['✏️ បំពេញកញ្ចប់រកមិនឃើញ', A2, 'បំពេញ ', '', '']])('%s ➜ បើកផ្ទាំងលេខទូរស័ព្ទនៃកញ្ចប់នោះ', async (_name, code, label, phone, cod) => {
        registerModalMeta('phoneModal', {});
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2.5 } };
        await openQueue([A1, A2]);
        await press(() => button('[aria-label="' + label + code + '"]'));
        expect(uiState.modalStack).toEqual(['phoneModal']);
        expect([scanState.pendingBarcode, fieldValue('modalPhoneInput'), fieldValue('modalCodInput')]).toEqual([code, phone, cod]);
        expect(codes(), 'នៅក្នុងជួររហូតដល់រក្សាទុក').toEqual([A1, A2]);
        unregisterModalMeta('phoneModal');
    });

    it('ប៊ូតុង «📥 បញ្ចូល» ទាំងពីរ (បន្ទាត់ · ផ្ទាំង) រក្សាទុកពិត · «បិទ» បិទតែផ្ទាំង', async () => {
        upstream = { [A1]: { billCode: A1, consigneeMobile: '081000101', agentAmount: 2 }, [A2]: { billCode: A2, consigneeMobile: '081000102', agentAmount: 3 } };
        await openQueue([A1, A3]);
        await press(() => footer('📥 បញ្ចូល 1'));
        expect(historyOwning(A1)).toMatchObject({ phone: '081000101', cod: 2 });
        expect(codes()).toEqual([A3]);
        await press(() => footer('បិទ'));
        expect(uiState.modalStack).toEqual([]);
        expect(codes(), 'បិទផ្ទាំង ➜ ជួរនៅ').toEqual([A3]);
        step(() => { enqueueScannedBarcode(A2); });
        await settle();
        step(() => { scanQueueState.flush(); });
        await press(() => button('#scanQueueStrip .scan-queue-go'));
        expect(historyOwning(A2)).toMatchObject({ phone: '081000102', cod: 3 });
        expect(codes()).toEqual([A3]);
    });

    it('ជួរវែង ➜ បង្ហាញម្ដង ២០ · «បង្ហាញបន្ថែម» បង្ហាញដែលនៅសល់', async () => {
        await openQueue([A1]);
        const long = Array.from({ length: 27 }, (_, i) => ({ code: 'Q' + i, state: 'missing', phone: '', cod: 0, dod: 0, from: '', note: '' }));
        step(() => { scanQueueState.rows = long as any; scanQueueState.flush(); });
        const shown = () => [...document.querySelectorAll('#scanQueueModal .scan-queue-code')].map((el) => el.textContent);
        expect(shown()).toEqual(long.slice(0, 20).map((r) => r.code));
        expect(button('#scanQueueModal .scan-queue-more').textContent).toBe('បង្ហាញបន្ថែម (នៅសល់ 7)');
        step(() => { button('#scanQueueModal .scan-queue-more').click(); });
        expect(shown()).toEqual(long.map((r) => r.code));
        expect(document.querySelector('#scanQueueModal .scan-queue-more')).toBeNull();
    });
});
