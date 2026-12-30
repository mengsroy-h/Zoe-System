import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    toasts: [] as string[],
    saves: [] as any[],
    claims: [] as string[],
    claim: null as any,
    save: null as any,
    ledgerOk: true,
    protocol: 1 as 1 | 2,
    preparedVersions: [] as number[],
    finals: 0,
}));

vi.mock('../../../../ZoeW/src/services/scan-pending', async (load) => {
    const original = await load<any>();
    return { ...original, preparePendingScan: (barcode: string, cod: number, dod: number, stamp: number, mode: string) => {
        const handle = original.preparePendingScan(barcode, cod, dod, stamp, mode, h.protocol);
        h.preparedVersions.push(handle.record.v === 2 ? 2 : 1);
        return handle;
    } };
});

vi.mock('../../../../ZoeW/src/ui/toast', async (orig) => ({ ...(await orig<any>()), showToast: (m: string) => { h.toasts.push(String(m)); } }));
vi.mock('../../../../ZoeW/src/services/history-write', async (orig) => ({
    ...(await orig<any>()),
    playBeep: () => {},
    saveSingleHistoryItemToFirebase: (item: any) => {
        h.saves.push(JSON.parse(JSON.stringify(item)));
        return h.save ? h.save.promise.then(() => item) : Promise.resolve(item);
    },
    mergeBarcodeIntoHistoryItem: (_id: string, merge: (t: any) => any, item: any) => (h.save ? h.save.promise : Promise.resolve()).then(() => {
        const serverCopy = JSON.parse(JSON.stringify(item));
        return merge(serverCopy);
    }),
}));
vi.mock('../../../../ZoeW/src/domain/registry', async (orig) => {
    const original = await orig<any>();
    return {
    ...original,
    isBarcodeAlreadyUsed: () => false,
    claimBarcodeInRegistry: (code: string, handle: any) => {
        const first = !h.claims.includes(code);
        h.claims.push(code);
        if (h.protocol === 2) return h.claim.promise.then(() => original.claimBarcodeInRegistry(code, handle));
        return first ? h.claim.promise : h.claim.promise.then(() => 'taken');
    },
    releaseBarcodesInRegistry: () => {},
    releaseLateBarcodeClaim: () => {},
}; });
vi.mock('../../../../ZoeW/src/domain/ledger', async (orig) => ({
    ...(await orig<any>()),
    addRevenueToDailyAndMonthlyRecord: () => ({ isCurrent: () => true }),
    correctRevenueLedgerToActual: () => Promise.resolve({ ok: h.ledgerOk }),
    revertRevenueLedgerDelta: () => {},
}));

import { refTo, fieldValue, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, scanState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { triggerScanAction, confirmPhone } from '../../../../ZoeW/src/features/scan-action';
import { autoLookupFailureAt, autoLookupInFlight, lookupAnswersHeldWhileSaving, lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import { acceptFixtureSession } from './helpers/accepted-session';

function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: any) => void;
    const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
}

let fakeTimers = false;
/** គូសម្ងាត់ពិត (`webcrypto`) រត់ក្រៅ event loop ➜ ចំនួនជុំដែលត្រូវការអាស្រ័យលើម៉ាស៊ីន ➜ `flush()` រង់ចាំរហូតវាចប់ពិត។ */
let hashing = 0;
const subtle = new Proxy(webcrypto.subtle, { get: (target, name) => {
    const method = (target as any)[name];
    return typeof method !== 'function' ? method : (...args: any[]) => { hashing++; return method.apply(target, args).finally(() => { hashing--; }); };
} });
const countedCrypto = { subtle, getRandomValues: webcrypto.getRandomValues.bind(webcrypto), randomUUID: webcrypto.randomUUID.bind(webcrypto) };
const nextTurn = setImmediate;
async function flush(n = 40) {
    do {
        while (hashing) await new Promise<void>((done) => { nextTurn(done); });
        for (let i = 0; i < n; i++) await Promise.resolve();
        if (fakeTimers) await vi.advanceTimersByTimeAsync(1);
        else await new Promise((r) => setTimeout(r, 0));
        for (let i = 0; i < n; i++) await Promise.resolve();
    } while (hashing);
}

const REJECT_TEXT = 'ត្រូវបានបញ្ចូលរួចហើយ';
const FILL_TOAST = '✅ បានទាញយកទិន្នន័យអតិថិជនស្វ័យប្រវត្តិ!';
const AUTO_SAVE_TOAST = '⏳ បានរកឃើញអតិថិជន — កំពុងរក្សាទុកស្វ័យប្រវត្តិ...';
const isMoneyWarning = (t: string) => t.includes('Lookup បង្ហាញ COD') && t.includes('«កែតម្លៃកញ្ចប់»');

let fetchGate: any;
let seq = 0;

const ZTO_LOOKUP_URL = 'https://shop.example/.netlify/functions/zto-order-detail?barcode={barcode}';
const API_LOOKUP_URL = 'https://shop.example/api/lookup?barcode={barcode}';

function useConfig(autoSubmit: boolean, url = API_LOOKUP_URL) {
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({
        enabled: true, autoSubmit, fastMode: false,
        url,
        phoneField: 'phone', codField: 'cod', dodField: 'dod'
    }));
}

// ផ្ទាំង + Lookup នៅសល់តែផ្លូវ «📋 បញ្ចូលច្រើន» ដែលរត់មុនបើក Lookup (`triggerScanAction(code, report)`)។
// Lookup បើក + ស្កេនធម្មតា ➜ ជួរ «📥» (scan-queue.ts · `scan-queue.test.ts`) មិនបើកផ្ទាំងទេ។
const batchRun = () => {};

const answer = (body: any) => fetchGate.resolve({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
    firebaseState.sessionExpiryCheck = 'live'; firebaseState.serverClockTrusted = true; firebaseState.serverTimeOffsetMs = 0;
    vi.stubGlobal('crypto', countedCrypto);
    h.protocol = 1; h.preparedVersions.length = 0; h.finals = 0;
    h.toasts.length = 0; h.saves.length = 0; h.claims.length = 0;
    h.claim = deferred<any>(); h.save = null; h.ledgerOk = true;
    for (const n of ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'] as const) {
        const el = document.createElement('input');
        document.body.appendChild(el);
        refTo(n)(el);
    }
    dataState.scanHistory = []; dataState.deletedItems = [];
    const options = { databaseURL: 'https://lookup-busy-fixture.invalid' };
    firebaseState.db = { name: 'db' + (++seq), app: { options } } as any;
    firebaseState.auth = { currentUser: { uid: 'lookup-user' }, app: { options } } as any;
    firebaseState.authGeneration++;
    firebaseState.isInitializingFirebase = false;
    firebaseState.fb = { ref: (db: any, p: string) => ({ db, p }) } as any;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options;
    acceptFixtureSession();
    clearCustomerDataTableCache();
    autoLookupInFlight.clear(); autoLookupFailureAt.clear(); lookupFastCache.clear();
    fetchGate = deferred<any>();
    vi.stubGlobal('fetch', vi.fn(() => fetchGate.promise));
    useConfig(false);
});

afterEach(() => {
    if (fakeTimers) { vi.clearAllTimers(); vi.useRealTimers(); fakeTimers = false; }
    vi.unstubAllGlobals();
    try { closeModal('phoneModal'); } catch { void 0; }
    appLocalStore.clear();
    viewState.phoneModalBusy = false;
});

// ⛔ ស្កេនពិតប្រើ v2 តែប៉ុណ្ណោះ (`preparePendingScan(…, 2)`) ➜ ករណីនីមួយៗរត់លើ v2 ជាមួយ backend atomic · v1 ទុកសម្រាប់ផ្លូវចាស់។
//    `if (version === 1)` ៖ លទ្ធផលដែលមានតែ v1 (ប្រវត្តិចុះ តែ ledger មិនទាន់ · server ឆ្លើយ «មានរួច» ក្រោយ save)
describe.each([1, 2] as const)('v%s ៖ ចម្លើយ Lookup មកដល់ពេល dialog លេខទូរស័ព្ទកំពុងរក្សាទុក', (version) => {
    beforeEach(() => { if (version === 2) useAtomicV2Backend(); });

    it('🔒 ភ្ជាប់ ZTO ៖ ចុច រំលង ឬ យល់ព្រម មុន ZTO ឆ្លើយ ➜ មិន claim · មិនរក្សាទុក COD $0 ជាប់សោ · Barcode ចូលជួរ «📥»', async () => {
        useConfig(true, ZTO_LOOKUP_URL);
        for (const skip of [true, false]) {
            const bc = 'ZTRF' + String(100000 + (++seq));
            triggerScanAction(bc, batchRun);
            expect(scanState.pendingBarcode).toBe(bc);
            if (!skip) setFieldValue('modalPhoneInput', '098765432');
            await confirmPhone(skip);
            await flush();
            expect(h.claims, 'មិន claim registry មុន ZTO ឆ្លើយ').toEqual([]);
            expect(h.saves).toEqual([]);
            expect(uiState.isModalOpen).toBe(false);
            expect(scanQueueState.rows.map((r) => r.code), 'Barcode ចូលជួររកពី ZTO ម្តងទៀត').toContain(bc);
            expect(h.toasts.some((t) => t.includes('ZTO មិនទាន់ឆ្លើយ'))).toBe(true);
            resetScanQueue();
            autoLookupInFlight.clear();
            h.toasts.length = 0;
        }
    });

    it('autoSubmit ៖ ចុច រំលង ហើយចម្លើយមកយឺត ➜ claim តែម្ដង · គ្មានសារបដិសេធ · គ្មាន ✅ · ព្រមានលុយ ZTO ម្ដង', async () => {
        useConfig(true);
        const bc = 'ZTK6' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        const pressed = confirmPhone(true);
        expect(viewState.phoneModalBusy).toBe(true);
        answer({ found: true, phone: '012345678', cod: 5, dod: 1 });
        await flush();
        expect(h.claims).toEqual([bc]);
        expect(uiState.isModalOpen).toBe(true);
        expect(scanState.pendingBarcode).toBe(bc);
        expect(fieldValue('modalPhoneInput')).toBe('');
        expect(fieldValue('modalCodInput')).toBe('');
        expect(h.toasts.filter((t) => t.includes(REJECT_TEXT))).toEqual([]);
        expect(h.toasts).not.toContain(AUTO_SAVE_TOAST);
        expect(h.toasts).not.toContain(FILL_TOAST);
        h.claim.resolve('claimed');
        await pressed; await flush();
        expect(h.claims).toEqual([bc]);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['គ្មានលេខ', 0, 0]]);
        expect(h.toasts.filter((t) => t.includes(REJECT_TEXT))).toEqual([]);
        expect(h.toasts).not.toContain(FILL_TOAST);
        const warnings = h.toasts.filter(isMoneyWarning);
        expect(warnings.length).toBe(1);
        expect(warnings[0]).toContain('COD 5');
        expect(warnings[0]).toContain('DOD 1');
        expect(warnings[0]).toContain(bc);
        expect(lookupAnswersHeldWhileSaving.size).toBe(0);
    });

    it('គ្មាន autoSubmit ៖ ចុច យល់ព្រម ហើយចម្លើយមកយឺត ➜ form មិនប្ដូរ · គ្មាន ✅ · ព្រមានលុយ ZTO ម្ដង', async () => {
        const bc = 'ZTK7' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 7.5, dod: 2 });
        await flush();
        expect(fieldValue('modalCodInput')).toBe('');
        expect(fieldValue('modalDodInput')).toBe('');
        expect(fieldValue('modalPhoneInput')).toBe('098765432');
        expect(h.toasts).not.toContain(FILL_TOAST);
        h.claim.resolve('claimed');
        await pressed; await flush();
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['098765432', 0, 0]]);
        expect(h.toasts).not.toContain(FILL_TOAST);
        const warnings = h.toasts.filter(isMoneyWarning);
        expect(warnings.length).toBe(1);
        expect(warnings[0]).toContain('COD 7.5');
        expect(warnings[0]).toContain('DOD 2');
        expect(uiState.isModalOpen).toBe(false);
    });

    it('លុយ ZTO ស្មើលុយដែលរក្សាទុក ឬសូន្យ ➜ គ្មានសារព្រមាន', async () => {
        const bc = 'ZTEQ' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        setFieldValue('modalCodInput', '7.5');
        setFieldValue('modalDodInput', '2');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: '7.50', dod: 2 });
        await flush();
        h.claim.resolve('claimed');
        await pressed; await flush();
        expect(h.saves.map((s) => [s.cod, s.dod])).toEqual([[7.5, 2]]);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);

        h.claim = deferred<any>(); fetchGate = deferred<any>(); h.toasts.length = 0;
        const bc2 = 'ZTZERO' + String(100000 + (++seq));
        triggerScanAction(bc2, batchRun);
        setFieldValue('modalCodInput', '3');
        const pressed2 = confirmPhone(true);
        answer({ found: true, phone: '012345678', cod: 0, dod: 0 });
        await flush();
        h.claim.resolve('claimed');
        await pressed2; await flush();
        expect(h.saves.slice(-1).map((s) => [s.cod, s.dod])).toEqual([[3, 0]]);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);

        h.claim = deferred<any>(); fetchGate = deferred<any>(); h.toasts.length = 0;
        const bc3 = 'ZTPART' + String(100000 + (++seq));
        triggerScanAction(bc3, batchRun);
        setFieldValue('modalCodInput', '5');
        setFieldValue('modalDodInput', '2');
        const pressed3 = confirmPhone(true);
        answer({ found: true, phone: '012345678', cod: 5 });
        await flush();
        h.claim.resolve('claimed');
        await pressed3; await flush();
        expect(h.saves.slice(-1).map((s) => [s.cod, s.dod])).toEqual([[5, 2]]);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
    });

    it('claim បរាជ័យ ➜ dialog នៅបើក · ចម្លើយដែលទុកចូល form ទទេ · ចុចម្ដងទៀតរក្សាទុកលុយ ZTO', async () => {
        useConfig(true);
        const bc = 'ZTFAIL' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalCodInput', '');
        const pressed = confirmPhone(true);
        answer({ found: true, phone: '012345678', cod: 7.5, dod: 2 });
        await flush();
        expect(fieldValue('modalCodInput')).toBe('');
        h.claim.reject(new Error('net'));
        await pressed; await flush();
        expect(uiState.isModalOpen).toBe(true);
        expect(viewState.phoneModalBusy).toBe(false);
        expect(fieldValue('modalPhoneInput')).toBe('012345678');
        expect(fieldValue('modalCodInput')).toBe('7.5');
        expect(fieldValue('modalDodInput')).toBe('2');
        expect(h.claims).toEqual([bc]);
        expect(h.saves.length).toBe(0);
        expect(h.toasts).not.toContain(FILL_TOAST);
        expect(h.toasts).not.toContain(AUTO_SAVE_TOAST);
        expect(lookupAnswersHeldWhileSaving.size).toBe(0);

        h.claim = deferred<any>(); h.claims.length = 0;
        const retry = confirmPhone(false);
        h.claim.resolve('claimed');
        await retry; await flush();
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 7.5, 2]]);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
    });

    it('claim បរាជ័យ ➜ មិនសរសេរពីលើលេខដែលអ្នកប្រើវាយរួច', async () => {
        const bc = 'ZTKEEP' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        setFieldValue('modalCodInput', '3');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 7.5, dod: 2 });
        await flush();
        h.claim.reject(new Error('net'));
        await pressed; await flush();
        expect(fieldValue('modalPhoneInput')).toBe('098765432');
        expect(fieldValue('modalCodInput')).toBe('3');
        expect(fieldValue('modalDodInput')).toBe('2');
    });

    if (version === 1) it('រក្សាទុករួច តែស្ថិតិប្រាក់មិនទាន់ Sync ➜ នៅតែព្រមានលុយ ZTO ម្ដង', async () => {
        h.ledgerOk = false;
        const bc = 'ZTLEDGER' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 6, dod: 0 });
        await flush();
        h.claim.resolve('claimed');
        await pressed; await flush();
        expect(h.saves.length).toBe(1);
        expect(uiState.isModalOpen).toBe(false);
        const warnings = h.toasts.filter(isMoneyWarning);
        expect(warnings.length).toBe(1);
        expect(warnings[0]).toContain('COD 6');
    });

    it('save អស់ពេល ➜ ព្រមានលុយ ZTO តែពេល save មកដល់ជោគជ័យ', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        fakeTimers = true;
        h.save = deferred<any>();
        const bc = 'ZTSLOW' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 4, dod: 0 });
        await flush();
        h.claim.resolve('claimed');
        if (version === 2) await vi.waitFor(() => expect(h.finals).toBe(1));
        else await flush();
        await vi.advanceTimersByTimeAsync(15001);
        await pressed; await flush();
        expect(uiState.isModalOpen).toBe(false);
        expect(h.toasts.some((t) => t.startsWith('⏳ កំពុងរក្សាទុក'))).toBe(true);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
        h.save.resolve(true);
        if (version === 2) {
            // v2 លើ Firebase ៖ ពេលកំណត់នៃការសរសេរ = ១៥ វិ. ដដែល ➜ លទ្ធផល «មិនទាន់ដឹង» ហើយការសង្គ្រោះបញ្ចប់វា
            await vi.waitFor(() => expect(h.saves).toHaveLength(1));
            await flush();
            expect(h.finals).toBe(1);
            expect(h.toasts.some((t) => t.includes('កុំស្កេនម្ដងទៀត'))).toBe(true);
            expect(h.toasts.some((t) => t.includes('បរាជ័យ'))).toBe(false);
            return;
        }
        await flush();
        const warnings = h.toasts.filter(isMoneyWarning);
        expect(warnings.length).toBe(1);
        expect(warnings[0]).toContain('COD 4');
    });

    it('save អស់ពេល ហើយបរាជ័យពេលក្រោយ ➜ គ្មានសារព្រមានលុយ', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        fakeTimers = true;
        h.save = deferred<any>();
        h.save.promise.catch(() => {});
        const bc = 'ZTSLOWF' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 4, dod: 0 });
        await flush();
        h.claim.resolve('claimed');
        if (version === 2) await vi.waitFor(() => expect(h.finals).toBe(1));
        else await flush();
        await vi.advanceTimersByTimeAsync(15001);
        await pressed; await flush();
        h.save.reject(new Error('late fail'));
        await flush();
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
    });

    if (version === 1) it('save អស់ពេល ហើយមកដល់ពេលក្រោយ (ស្ថិតិប្រាក់មិនទាន់ Sync) ➜ នៅតែព្រមានលុយ ZTO', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        fakeTimers = true;
        h.save = deferred<any>();
        h.ledgerOk = false;
        const bc = 'ZTSLOWL' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 4, dod: 0 });
        await flush();
        h.claim.resolve('claimed');
        await flush();
        await vi.advanceTimersByTimeAsync(15001);
        await pressed; await flush();
        h.save.resolve(true);
        await flush();
        expect(h.toasts.filter(isMoneyWarning).length).toBe(1);
    });

    if (version === 1) it('Barcode មានក្នុងកញ្ចប់នៅ Server រួច (save ឆ្លើយ null) ➜ គ្មានសារព្រមានលុយ ទាំងលឿន និងយឺត', async () => {
        const today = () => dataState.scanHistory.find((i: any) => i.phone === '098765432');
        const bc = 'ZTDUP' + String(100000 + (++seq));
        triggerScanAction('ZTSEED' + seq, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const seed = confirmPhone(false);
        h.claim.resolve('claimed');
        await seed; await flush();
        expect(today()).toBeTruthy();

        h.claim = deferred<any>(); h.claims.length = 0; fetchGate = deferred<any>(); h.toasts.length = 0;
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 8, dod: 0 });
        await flush();
        h.claim.resolve('claimed');
        await pressed; await flush();
        expect(h.toasts.some((t) => t.includes('មានក្នុងប្រព័ន្ធរួចហើយ'))).toBe(true);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);

        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        fakeTimers = true;
        h.save = deferred<any>();
        h.claim = deferred<any>(); h.claims.length = 0; fetchGate = deferred<any>(); h.toasts.length = 0;
        const bcLate = 'ZTDUPL' + String(100000 + (++seq));
        triggerScanAction(bcLate, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressedLate = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 8, dod: 0 });
        await flush();
        h.claim.resolve('claimed');
        await flush();
        await vi.advanceTimersByTimeAsync(15001);
        await pressedLate; await flush();
        h.save.resolve(true);
        await flush();
        expect(h.toasts.some((t) => t.includes('មានក្នុងប្រព័ន្ធរួចហើយ'))).toBe(true);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
    });

    it('ចម្លើយពី session ចាស់មិនចូល form ក្រោយប្ដូរ session', async () => {
        const bc = 'ZTSESS' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 9, dod: 3 });
        await flush();
        firebaseState.authGeneration++;
        viewState.phoneModalBusy = false;
        h.claim.resolve('claimed');
        await pressed; await flush();
        expect(uiState.isModalOpen).toBe(true);

        h.claim = deferred<any>(); h.claims.length = 0;
        const retry = confirmPhone(false);
        await retry; await flush();
        expect(h.claims, 'a scan dialog of the old session claims nothing in the new one').toEqual([]);
        expect(fieldValue('modalCodInput')).toBe('');
        expect(fieldValue('modalDodInput')).toBe('');
    });

    it('ចុចពីរដងពេលកំពុងរក្សាទុក ➜ claim តែម្ដង', async () => {
        const bc = 'ZTTWICE' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const first = confirmPhone(false);
        const second = confirmPhone(true);
        h.claim.resolve('claimed');
        await first; await second; await flush();
        expect(h.claims).toEqual([bc]);
        expect(h.saves.length).toBe(1);
        expect(h.toasts.filter((t) => t.includes(REJECT_TEXT))).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ចម្លើយមកមុនចុច + autoSubmit ➜ រក្សាទុកម្ដងជាមួយតម្លៃ ZTO', async () => {
        useConfig(true);
        const bc = 'ZTEARLY' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        answer({ found: true, phone: '012345678', cod: 5, dod: 1 });
        await flush();
        expect(h.toasts).toContain(AUTO_SAVE_TOAST);
        expect(viewState.phoneModalBusy).toBe(true);
        h.claim.resolve('claimed');
        await flush();
        expect(h.claims).toEqual([bc]);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 5, 1]]);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
        expect(h.toasts.filter((t) => t.includes(REJECT_TEXT))).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ចម្លើយមកមុនចុច គ្មាន autoSubmit ➜ បំពេញ form + ✅ ហើយមិនរក្សាទុកខ្លួនឯង', async () => {
        const bc = 'ZTFILL' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        answer({ found: true, phone: '012345678', cod: 5, dod: 1 });
        await flush();
        expect(fieldValue('modalPhoneInput')).toBe('012345678');
        expect(fieldValue('modalCodInput')).toBe('5');
        expect(fieldValue('modalDodInput')).toBe('1');
        expect(h.toasts).toContain(FILL_TOAST);
        expect(h.claims).toEqual([]);
        expect(viewState.phoneModalBusy).toBe(false);
    });

    it('ចម្លើយដែលទុកមិនឆ្លង barcode ឬ session ៖ បិទ dialog · ស្កេនថ្មី · ចាកចេញ សម្អាតវា', async () => {
        const bc = 'ZTLEAK' + String(100000 + (++seq));
        triggerScanAction(bc, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 9, dod: 3 });
        await flush();
        expect(lookupAnswersHeldWhileSaving.size).toBe(1);
        closeModal('phoneModal');
        expect(lookupAnswersHeldWhileSaving.size).toBe(0);
        h.claim.resolve('taken');
        await pressed; await flush();

        lookupAnswersHeldWhileSaving.set(bc.toUpperCase(), { phone: '012345678', cod: 9, dod: 3 });
        h.claim = deferred<any>(); h.claims.length = 0; fetchGate = deferred<any>(); h.toasts.length = 0;
        const next = 'ZTNEXT' + String(100000 + (++seq));
        triggerScanAction(next, batchRun);
        expect(lookupAnswersHeldWhileSaving.size).toBe(0);
        expect(fieldValue('modalCodInput')).toBe('');
        setFieldValue('modalPhoneInput', '098765432');
        const pressedNext = confirmPhone(false);
        h.claim.resolve('claimed');
        await pressedNext; await flush();
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);

        lookupAnswersHeldWhileSaving.set('ZTANY', { phone: '1', cod: 1, dod: 1 });
        clearSensitiveModalFields();
        expect(lookupAnswersHeldWhileSaving.size).toBe(0);
    });
});


function useAtomicV2Backend() {
    h.protocol = 2;
    const store: any = {};
    const copy = (value: any) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    const pathOf = (path: string) => path.split('/').filter(Boolean);
    const get = (path: string) => copy(pathOf(path).reduce((value: any, part: string) => value?.[part], store) ?? null);
    const put = (path: string, value: any) => {
        const parts = pathOf(path); const last = parts.pop()!;
        let parent = store;
        for (const part of parts) parent = parent[part] ||= {};
        if (value === null || value === undefined) delete parent[last];
        else parent[last] = typeof value?.['.sv']?.increment === 'number' ? (Number(parent[last]) || 0) + value['.sv'].increment : copy(value);
    };
    firebaseState.isDatabaseConnected = true;
    firebaseState.fb = {
        ref: (db: any, path = '') => ({ db, path }),
        get: async (ref: any) => ({ val: () => get(ref.path), exists: () => get(ref.path) !== null }),
        increment: (amount: number) => ({ '.sv': { increment: amount } }),
        update: async (ref: any, changes: any) => {
            const final = Object.values(changes).find((value: any) => value?.phase === 'committed') as any;
            if (final) {
                h.finals++;
                if (h.save) await h.save.promise;
                if (!h.ledgerOk) throw new Error('final batch refused');
            }
            for (const [path, value] of Object.entries(changes)) put([ref.path, path].filter(Boolean).join('/'), value);
            if (final) h.saves.push(get('zoew_scan_history_cod_dod/' + final.targetId));
        },
        runTransaction: async (ref: any, update: any) => {
            const before = get(ref.path); const next = update(copy(before));
            if (next === undefined) return { committed: false, snapshot: { val: () => before } };
            put(ref.path, next);
            return { committed: true, snapshot: { val: () => get(ref.path) } };
        }
    } as any;
    return store;
}

describe('v2 public confirm៖ ចម្លើយ Lookup យឺត និង atomic save ពិត', () => {
    for (const committed of [true, false]) it('late answer៖ atomic committed=' + committed + ' ➜ ព្រមានតែពេលរក្សាទុកបានភស្តុតាង', async () => {
        const store = useAtomicV2Backend();
        h.ledgerOk = committed;
        triggerScanAction('V2LATE' + committed, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const saving = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 6, dod: 0 });
        await flush();
        expect(h.claims).toHaveLength(1);
        expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
        h.claim.resolve('claimed');
        await saving; await flush();
        expect(h.preparedVersions).toEqual([2]);
        expect(h.saves).toHaveLength(committed ? 1 : 0);
        expect(h.toasts.filter(isMoneyWarning)).toHaveLength(committed ? 1 : 0);
        const operations = Object.values(store.zoew_scan_operations) as any[];
        expect(operations).toHaveLength(1);
        expect(operations[0].phase).toBe(committed ? 'committed' : 'prepared');
        const buckets = Object.values(store.zoew_daily_revenue_cod_dod || {}) as any[];
        expect(buckets.reduce((count, bucket) => count + bucket.totalCount, 0)).toBe(committed ? 1 : 0);
        expect(lookupAnswersHeldWhileSaving.size).toBe(0);
    });

    it('v2 save ព្យួរ៖ ចុចពីរដង claim ម្ដង ហើយមិនព្រមានលុយមុន final ACK', async () => {
        useAtomicV2Backend();
        h.save = deferred<any>();
        triggerScanAction('V2TWICE0001', batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const saving = confirmPhone(false); const duplicate = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 6, dod: 0 });
        await flush(); h.claim.resolve('claimed'); await flush();
        expect(h.claims).toEqual(['V2TWICE0001']);
        expect(h.saves).toEqual([]); expect(h.toasts.filter(isMoneyWarning)).toEqual([]);
        h.save.resolve(true); await saving; await duplicate; await flush();
        expect(h.saves).toHaveLength(1); expect(h.preparedVersions).toEqual([2]);
        expect(h.toasts.filter(isMoneyWarning)).toHaveLength(1);
    });
});

// ផ្ទាំងបិទក្រោយ ១៥ វិនាទី ដោយប្រាប់ «កំពុងរក្សាទុក … កុំស្កេនម្ដងទៀត» ➜ ចម្លើយពិតដែលមកក្រោយត្រូវប្រាប់ជានិច្ច បើមិនដូច្នេះ កញ្ចប់ដែល server បដិសេធបាត់ស្ងាត់ៗ
describe('Supabase ៖ server ឆ្លើយយឺតជាង ១៥ វិនាទី ➜ លទ្ធផលពិតប្រាប់បុគ្គលិកជានិច្ច', () => {
    async function lateReply(status: string | null, change?: () => void) {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        fakeTimers = true;
        h.protocol = 2;
        let sent: any[] = [];
        let reply!: (value: any) => void;
        Object.assign(firebaseState.fb as any, { __supabase: true,
            commitScanOperations: (_db: any, items: any[]) => { sent = items; return new Promise((resolve) => { reply = resolve; }); } });
        const code = 'ZTSB' + String(100000 + (++seq));
        triggerScanAction(code, batchRun);
        setFieldValue('modalPhoneInput', '098765432');
        const pressed = confirmPhone(false);
        answer({ found: true, phone: '012345678', cod: 4, dod: 0 });
        await vi.waitFor(() => expect(sent).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(15001);
        await pressed;
        expect(uiState.isModalOpen).toBe(false);
        expect(h.toasts.at(-1)).toContain('⏳ កំពុងរក្សាទុក (' + code + ')');
        h.toasts.length = 0;
        change?.();
        reply(status && { ok: true, seq: 1, startSeq: 1, now: Date.now(), docs: [], results: [{ opId: sent[0].opId, status }] });
        await flush();
        return { code, toasts: [...h.toasts] };
    }

    it('រក្សាទុកបាន ➜ ✅ និងព្រមានប្រាក់ ZTO ដែលខុសពីតម្លៃបានបញ្ចូល ដូចហាង Firebase', async () => {
        const { code, toasts } = await lateReply('applied');
        expect(toasts[0]).toBe('✅ (' + code + ') រក្សាទុកបានជោគជ័យ!');
        expect(toasts.filter(isMoneyWarning)).toHaveLength(1);
        expect(toasts[1]).toContain('COD 4');
        expect(toasts).toHaveLength(2);
    });

    it.each([['taken', REJECT_TEXT], ['failed', 'រក្សាទុកបរាជ័យ'], ['bad_request', 'រក្សាទុកបរាជ័យ'], ['busy', 'មិនទាន់រក្សាទុក'], ['held', 'មិនទាន់រក្សាទុក'], ['conflict', 'មិនទាន់ដឹងថា']])(
        'server ថា %s ➜ សារតែមួយប្រាប់ឈ្មោះកញ្ចប់ និងលទ្ធផល', async (status, text) => {
            const { code, toasts } = await lateReply(status);
            expect(toasts).toHaveLength(1);
            expect(toasts[0]).toContain(code);
            expect(toasts[0]).toContain(text);
        });

    it('server គ្មាន RPC ស្កេន ➜ គ្មានអ្វីផ្ញើ ៖ ប្រាប់ឲ្យស្កេនម្ដងទៀត ហើយភស្តុតាងបិទ', async () => {
        const { code, toasts } = await lateReply(null);
        expect(toasts).toEqual([expect.stringContaining('(' + code + ') ម្ដងទៀត')]);
        expect(createScanEvidenceJournal(appLocalStore, 2).list(pendingScanScope())).toEqual([]);
    });

    it('ចម្លើយមកក្រោយប្តូរគណនី ➜ មិនបង្ហាញកញ្ចប់របស់គណនីមុន', async () => {
        const { toasts } = await lateReply('failed', () => { firebaseState.authGeneration++; });
        expect(toasts).toEqual([]);
    });
});
