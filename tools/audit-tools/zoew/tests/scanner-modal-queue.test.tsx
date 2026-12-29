import { createHash, webcrypto } from 'node:crypto';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
/**
 * ⛔ សំណើម្ចាស់គម្រោង ៖ «អោយការស្កេនដោយម៉ាស៊ីនស្កេន … ពិនិត្យផ្លូវ Auto save ពេលស្គាល់លេខទូរស័ព្ទពី lookup ផង ក្រែងកែរួចវាប្រជែងគ្នាជាមួយការបន្ថែមថ្មី»
 *    · «បើកន្លែងណាប៉ះតំបន់លុយ សូមសាងអ្នកយាមមុនកែកូដ»។
 *    វាស់លើកូដមុនកែ ៖ ផ្ទាំង «🎉 ស្កេនបានជោគជ័យ!» របស់ A បើក (lookup កំពុងរក) ➜ ម៉ាស៊ីនស្កេនស្កេន B ➜ លេខ B ចូលប្រអប់ដែល focus ៖
 *    COD ➜ Auto save រក្សាទុក A ជាមួយ COD = លេខ B (លុយខុស) · លេខទូរស័ព្ទ ➜ lookup មិនបំពេញ ➜ គ្មាន Auto save · ប្រអប់ Barcode នៅក្រោយផ្ទាំង ➜
 *    B នៅជាប់ក្នុងប្រអប់ ➜ ការស្កេនបន្ទាប់ក្លាយជា «BC» · ប៊ូតុង «🗑️ បញ្ជាក់ដក» ដែល focus ➜ Enter របស់ម៉ាស៊ីនស្កេនចុចវា (កាត់លុយ) · B បាត់។
 * ⛔ ច្បាប់ ៖ ពេលផ្ទាំង (មិនមែន «📋 បញ្ចូលច្រើន») បើក ការស្កេន (≥ SCANNER_MIN_CHARS គ្រាប់លឿន + Enter/Tab) មិនដែលចូលប្រអប់ ឬចុចប៊ូតុង ៖
 *    គ្រាប់ចុចត្រូវទប់ (ប្រអប់ផ្ទាំងលេខទូរស័ព្ទ · ប្រអប់ Barcode · គ្មានប្រអប់វាយ focus) ➜ ការស្កេនចូលជួរ ➜ បើកតាមលំដាប់ក្រោយផ្ទាំងបិទ
 *    (ផ្លូវស្កេនធម្មតា `triggerScanAction` · របៀបស្កេនដដែល) · ការវាយដោយមនុស្ស (យឺត) ចូលប្រអប់ដូចដើម · Auto save អានតម្លៃស្អាត។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    toasts: [] as string[],
    saves: [] as any[],
    used: new Set<string>(),
    warmups: 0,
}));

vi.mock('../../../../ZoeW/src/services/history-write', async (orig) => ({
    ...(await orig<any>()),
    playBeep: () => {},
    saveSingleHistoryItemToFirebase: (item: any) => {
        h.saves.push(JSON.parse(JSON.stringify(item)));
        return Promise.resolve(item);
    },
    mergeBarcodeIntoHistoryItem: (_id: string, merge: (t: any) => any, item: any) => Promise.resolve().then(() => merge(JSON.parse(JSON.stringify(item)))),
}));
vi.mock('../../../../ZoeW/src/domain/registry', async (orig) => ({
    ...(await orig<any>()),
    isBarcodeAlreadyUsed: (code: string) => h.used.has(String(code).toUpperCase()),
    releaseBarcodesInRegistry: () => {},
    releaseLateBarcodeClaim: () => {},
}));
vi.mock('../../../../ZoeW/src/domain/ledger', async (orig) => ({
    ...(await orig<any>()),
    addRevenueToDailyAndMonthlyRecord: () => ({ isCurrent: () => true }),
    correctRevenueLedgerToActual: () => Promise.resolve({ ok: true }),
    revertRevenueLedgerDelta: () => {},
}));

import { confirmPhone, triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import * as scanRemove from '../../../../ZoeW/src/features/scan-remove';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { fieldValue, setFieldValue, typeIntoElement } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, scanState, securityState, uiState , lookupState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { autoLookupFailureAt, autoLookupInFlight, lookupFastCache } from '../../../../ZoeW/src/features/auto-lookup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { resetBatchScan, startBatchScan, stopBatchScan } from '../../../../ZoeW/src/features/batch-scan';
import { resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { noteScannerClick, noteScannerKeyDown, SCANNER_KEY_GAP_MS, SCANNER_SUFFIX_GAP_MS, SCANNER_UNSENT_NOTICE_MS } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { AppPages } from '../../../../ZoeW/src/app/components/AppPages';
import { BatchScanModal } from '../../../../ZoeW/src/app/components/modals/BatchScanModal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { ScanRemoveModal } from '../../../../ZoeW/src/app/components/modals/ScanRemoveModal';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';
import { acceptFixtureSession } from './helpers/accepted-session';
import { ZTO_MONEY_LOCK_TEXT } from '../../../../ZoeW/src/features/data-source';
import { SCAN_MONEY_MAX } from '../../../../ZoeW/src/domain/parcel-number';

function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((a) => { resolve = a; });
    return { promise, resolve };
}

let clock = 50000;
let fetchGates: ReturnType<typeof deferred<any>>[];
let seq = 0;

async function settle(ms = 1) {
    for (let i = 0; i < 30; i++) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 30; i++) await Promise.resolve();
    step(() => {});
}

function wait(ms: number) {
    clock += ms;
    vi.advanceTimersByTime(ms);
}

function press(k: string, extra: Partial<KeyboardEventInit> = {}) {
    const target = (document.activeElement || document.body) as HTMLElement;
    const code = /^[0-9]$/.test(k) ? 'Digit' + k : (/^[A-Za-z]$/.test(k) ? 'Key' + k.toUpperCase() : k);
    const ev = new KeyboardEvent('keydown', Object.assign({ key: k, code, bubbles: true, cancelable: true }, extra));
    Object.defineProperty(ev, 'timeStamp', { value: clock });
    target.dispatchEvent(ev);
    if (ev.defaultPrevented) return ev;
    if (target instanceof HTMLInputElement && target.type === 'date') {
        if (/^[0-9]$/.test(k)) { target.value = '2026-11-0' + (Number(k) || 9); target.dispatchEvent(new Event('input', { bubbles: true })); }
        return ev;
    }
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && k.length === 1) {
        target.value += k;
        target.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (k === 'Enter' && target instanceof HTMLButtonElement) step(() => target.click());
    if (k === 'Enter' && target === byId('hwScannerInput')) {
        target.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', charCode: 13, keyCode: 13, bubbles: true, cancelable: true }));
    }
    return ev;
}

function scan(code: string, suffix = 'Enter', gap = 8) {
    for (const c of code) {
        press(c, { shiftKey: /[A-Z]/.test(c) });
        wait(gap);
    }
    const end = press(suffix);
    step(() => {});
    return end;
}

function humanType(text: string, gap = 110) {
    for (const c of text) {
        press(c, { shiftKey: /[A-Z]/.test(c) });
        wait(gap);
    }
}

function focus(id: string) {
    step(() => byId(id).focus());
}

const answer = (body: any) => fetchGates.shift()!.resolve({ ok: true, status: 200, json: async () => body });

const ZTO_URL = 'https://shop.example/.netlify/functions/zto-order-detail?barcode={barcode}';
const SHEET_URL = 'https://script.google.com/macros/s/SHEET_TEST/exec?barcode={barcode}';

function lookupOn(autoSubmit = true, url = ZTO_URL) {
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({
        enabled: true, autoSubmit, fastMode: false,
        url,
        phoneField: 'phone', codField: 'cod', dodField: 'dod'
    }));
}

// Lookup បិទ ➜ ផ្ទាំងលេខទូរស័ព្ទជាផ្លូវស្កេន (មនុស្សវាយ)។ Lookup បើក ➜ ការស្កេនចូលជួរ «📥» (scan-queue.ts) មិនបើកផ្ទាំងទេ។
function openScan(code: string) {
    step(() => triggerScanAction(code));
}

// ផ្ទាំង + Lookup នៅសល់តែផ្លូវមួយ ៖ «📋 បញ្ចូលច្រើន» ដែលរត់មុនបើក Lookup (`triggerScanAction(code, report)`)។
function openLookupModal(code: string, url = ZTO_URL) {
    lookupOn(true, url);
    step(() => triggerScanAction(code, () => {}));
}

function typedByPerson(phone: string, cod: string, dod: string) {
    step(() => { setFieldValue('modalPhoneInput', phone); setFieldValue('modalCodInput', cod); setFieldValue('modalDodInput', dod); });
}

const phoneModalOpen = () => (uiState.modalStack || []).includes('phoneModal');

beforeEach(() => {
    firebaseState.sessionExpiryCheck = 'live'; firebaseState.serverClockTrusted = true; firebaseState.serverTimeOffsetMs = 0;
    // Keep real SHA-256 bytes, but avoid worker-pool scheduling under fake timers.
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto), randomUUID: webcrypto.randomUUID.bind(webcrypto), subtle: { digest: async (_algorithm: string, bytes: BufferSource) => {
        const hash = createHash('sha256').update(Buffer.from(bytes as ArrayBuffer)).digest();
        return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
    } } });
    vi.useFakeTimers();
    clock = 50000 + (++seq) * 100000;
    h.toasts.length = 0; h.saves.length = 0; h.used.clear();
    dataState.scanHistory = []; dataState.deletedItems = [];
    const options = { databaseURL: 'https://scanner-queue.firebaseio.com' };
    firebaseState.db = { name: 'db' + seq, app: { options } } as any;
    firebaseState.auth = { currentUser: { uid: 'scanner-user' }, app: { options } } as any;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options;
    firebaseState.authGeneration++;
    const memory = createScanMemorySdk();
    firebaseState.fb = { ...memory.sdk, update: async (ref: any, changes: any) => {
        await memory.sdk.update(ref, changes);
        for (const value of Object.values(changes) as any[]) {
            if (value?.phase === 'committed') h.saves.push(memory.get('zoew_scan_history_cod_dod/' + value.targetId));
        }
    } } as any;
    acceptFixtureSession();
    clearCustomerDataTableCache();
    autoLookupInFlight.clear(); autoLookupFailureAt.clear(); lookupFastCache.clear();
    fetchGates = [];
    h.warmups = 0;
    vi.stubGlobal('fetch', vi.fn((_url: any, init?: RequestInit) => {
        if (init && String(init.method || '').toUpperCase() === 'OPTIONS') { h.warmups++; return Promise.resolve({ ok: true, status: 204, json: async () => ({}) }); }
        const gate = deferred<any>(); fetchGates.push(gate); return gate.promise;
    }));
    vi.spyOn(toast, 'showToast').mockImplementation((m: any) => { h.toasts.push(String(m)); return 0; });
    (lookupState as any).ztoWarmupAt = 0; (lookupState as any).ztoWarmupInFlight = false;
    resetScanQueue();
    mount(<><AppPages /><BatchScanModal /><PhoneModal /><ScanRemoveModal /></>);
    step(() => {
        uiState.modalDisplay = {};
        uiState.modalStack = [];
        uiState.isModalOpen = false;
        uiState.drawerOpen = false;
        uiState.notifyDrawerOpen = false;
        uiState.keyboardOpen = false;
        uiState.currentAppPage = 'entry';
        uiState.entryScanMode = 'parcel';
        uiState.pendingScannedRemoval = null;
        uiState.scanRemoveInFlight = null;
        securityState.appIsLocked = false;
        scanState.pendingBarcode = '';
    });
    document.addEventListener('keydown', noteScannerKeyDown, true);
    document.addEventListener('click', noteScannerClick, true);
});

afterEach(() => {
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    document.removeEventListener('click', noteScannerClick, true);
    resetBatchScan();
    resetScanQueue();
    step(() => { for (const id of (uiState.modalStack || []).slice()) closeModal(id); });
    unmount();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    appLocalStore.clear();
    viewState.phoneModalBusy = false;
});

describe('ម៉ាស៊ីនស្កេន ពេលផ្ទាំងលេខទូរស័ព្ទបើក ៖ យល់ព្រមអានតម្លៃស្អាត · ការស្កេនចូលជួរ', () => {
    for (const field of ['modalCodInput', 'modalPhoneInput', 'modalDodInput', 'modalLockerInput']) {
        it('⛔ លុយ ៖ focus ' + field + ' ➜ ស្កេន B + Enter ➜ ប្រអប់នៅស្អាត · focus មិនរំកិល ➜ យល់ព្រម រក្សាទុក A តាមតម្លៃដែលវាយ ➜ B បើកបន្ទាប់', async () => {
            const a = 'ZTQA' + seq + '0001';
            const b = '7810' + seq + '22334455';
            openScan(a);
            await settle(200);
            typedByPerson('012345678', '5', '1');
            focus(field);
            const fields = ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'] as const;
            const before = fields.map((n) => fieldValue(n));
            scan(b);
            await settle();
            expect(fields.map((n) => fieldValue(n))).toEqual(before);
            expect(document.activeElement && document.activeElement.id).toBe(field);
            expect(scanState.pendingBarcode).toBe(a);
            await confirmPhone(false);
            await settle(50);
            await settle(50);
            expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 5, 1]]);
            expect(h.saves[0].barcodes.map((x: any) => x.code)).toEqual([a]);
            await settle(50);
            expect(scanState.pendingBarcode).toBe(b);
            expect(phoneModalOpen()).toBe(true);
            expect(fieldValue('modalCodInput')).toBe('');
            expect(fieldValue('hwScannerInput')).toBe('');
        });
    }

    it('⛔ ប្រអប់ Barcode focus នៅក្រោយផ្ទាំង ៖ ស្កេន B · C ➜ ប្រអប់ Barcode នៅទទេ (មិនក្លាយ «BC») ➜ បោះបង់ A ➜ B ➜ បោះបង់ B ➜ C', async () => {
        const a = 'ZTQH' + seq + '0001';
        const b = 'ZTQH' + seq + '0002';
        const c = 'ZTQH' + seq + '0003';
        openScan(a);
        await settle(200);
        focus('hwScannerInput');
        scan(b);
        wait(400);
        scan(c, 'Tab');
        await settle();
        expect(fieldValue('hwScannerInput')).toBe('');
        expect(scanState.pendingBarcode).toBe(a);
        step(() => closeModal('phoneModal'));
        await settle();
        expect(scanState.pendingBarcode).toBe(b);
        expect(phoneModalOpen()).toBe(true);
        step(() => closeModal('phoneModal'));
        await settle();
        expect(scanState.pendingBarcode).toBe(c);
        step(() => closeModal('phoneModal'));
        await settle();
        expect(phoneModalOpen()).toBe(false);
        expect(viewState.batchScanStatus).toBe('');
        expect(h.saves).toEqual([]);
    });

    it('⛔ ការស្កេនកំពុងវាយ ហើយផ្ទាំងបិទពាក់កណ្តាល ➜ Barcode ពេញ (មិនកាត់) បើកបន្ទាប់', async () => {
        const a = 'ZTQS' + seq + '0001';
        const b = '7710' + seq + '00308751';
        openScan(a);
        await settle(200);
        focus('modalCodInput');
        for (const ch of b.slice(0, 6)) { press(ch); wait(8); }
        step(() => closeModal('phoneModal'));
        for (const ch of b.slice(6)) { press(ch); wait(8); }
        press('Enter');
        await settle();
        expect(scanState.pendingBarcode).toBe(b);
        expect(phoneModalOpen()).toBe(true);
        expect(fieldValue('hwScannerInput')).toBe('');
        expect(fieldValue('modalCodInput')).toBe('');
    });

    it('ផ្ទាំងបើកពាក់កណ្តាលការស្កេនលើទំព័រ ➜ Barcode កាត់មិនចូលជួរ · ប្រអប់ Barcode សម្អាត · ប្រាប់ឲ្យស្កេនម្ដងទៀត', async () => {
        const b = 'ZTQC' + seq + '00012345';
        focus('hwScannerInput');
        for (const ch of b.slice(0, 5)) { press(ch, { shiftKey: /[A-Z]/.test(ch) }); wait(8); }
        expect(fieldValue('hwScannerInput')).toBe(b.slice(0, 5));
        step(() => openModalHelper('scanRemoveModal'));
        for (const ch of b.slice(5)) { press(ch); wait(8); }
        press('Enter');
        await settle();
        expect(fieldValue('hwScannerInput')).toBe('');
        expect(viewState.batchScanStatus).toBe('');
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('ស្កេនម្ដងទៀត'))).toBe(true);
    });

    it('ទំព័រទិន្នន័យ ៖ ផ្ទាំងបើក · ប៊ូតុង focus ➜ ការស្កេនមិនចុចប៊ូតុង · មិនចូលជួរ · ប្រាប់ឲ្យស្កេននៅទំព័រស្កេន', async () => {
        const clicked: string[] = [];
        step(() => {
            uiState.currentAppPage = 'data';
            uiState.entryScanMode = 'remove';
            uiState.pendingScannedRemoval = { itemId: 'item-d', barcodeCode: 'ZTQE' + seq + '0001' };
            openModalHelper('scanRemoveModal');
        });
        byId('scanRemoveConfirmBtn').addEventListener('click', () => clicked.push('confirm'));
        focus('scanRemoveConfirmBtn');
        scan('ZTQE' + seq + '0002');
        await settle();
        expect(clicked).toEqual([]);
        expect(viewState.batchScanStatus).toBe('');
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('ទំព័រស្កេន'))).toBe(true);
    });

    it('ស្កេន A ម្តងទៀតពេលផ្ទាំង A បើក (អានពីរដង) ➜ មិនចូលជួរ · ប្រាប់', async () => {
        const a = 'ZTQD' + seq + '0001';
        openScan(a);
        await settle();
        scan(a);
        await settle();
        expect(viewState.batchScanStatus).toBe('');
        expect(h.toasts.some((t) => t.includes(a) && t.startsWith('ℹ️'))).toBe(true);
        step(() => closeModal('phoneModal'));
        await settle();
        expect(phoneModalOpen()).toBe(false);
    });

    it('«📋 បញ្ចូលច្រើន» កំពុងរត់ ➜ ការស្កេនថ្មីបន្ថែមចុងជួរ ➜ លំដាប់ X · Y · C', async () => {
        const x = 'ZTQB' + seq + '0001';
        const y = 'ZTQB' + seq + '0002';
        const c = 'ZTQB' + seq + '0003';
        step(() => { setFieldValue('batchBarcodeInput', x + '\n' + y); startBatchScan(); });
        await settle(200);
        expect(scanState.pendingBarcode).toBe(x);
        focus('modalPhoneInput');
        scan(c);
        await settle();
        expect(fieldValue('modalPhoneInput')).toBe('');
        expect(viewState.batchScanStatus).toContain('/3');
        const order = [scanState.pendingBarcode];
        for (let i = 0; i < 3; i++) {
            step(() => closeModal('phoneModal'));
            await settle(200);
            if (phoneModalOpen()) order.push(scanState.pendingBarcode);
        }
        expect(order).toEqual([x, y, c]);
        expect(viewState.batchScanStatus).toBe('');
    });

    it('ប្តូរគណនី/ហាង ពេលការស្កេនរង់ចាំ ➜ ទម្លាក់ស្ងាត់ (មិនបើកក្នុងវគ្គថ្មី)', async () => {
        const a = 'ZTQX' + seq + '0001';
        const b = 'ZTQX' + seq + '0002';
        openScan(a);
        await settle();
        scan(b);
        await settle();
        expect(viewState.batchScanStatus).not.toBe('');
        firebaseState.authGeneration++;
        step(() => closeModal('phoneModal'));
        await settle();
        expect(phoneModalOpen()).toBe(false);
        expect(scanState.pendingBarcode).not.toBe(b);
        expect(viewState.batchScanStatus).toBe('');
    });

    it('⏹️ បញ្ឈប់ ➜ ការស្កេនរង់ចាំត្រូវបោះបង់', async () => {
        const a = 'ZTQP' + seq + '0001';
        const b = 'ZTQP' + seq + '0002';
        openScan(a);
        await settle();
        scan(b);
        await settle();
        step(() => stopBatchScan());
        step(() => closeModal('phoneModal'));
        await settle();
        expect(phoneModalOpen()).toBe(false);
        expect(viewState.batchScanStatus).toBe('');
    });
});

describe('Lookup បើក ៖ ការស្កេនចូលជួរ «📥» មិនបើកផ្ទាំង (scan-queue.ts · សំណើម្ចាស់គម្រោង)', () => {
    it('ប្រអប់ Barcode ៖ ម៉ាស៊ីនស្កេនស្កេន A + Enter ➜ A ចូលជួរ · គ្មានផ្ទាំង · ប្រអប់ Barcode ទទេ · Lookup រក A', async () => {
        lookupOn();
        const a = 'ZTQQ' + seq + '0001';
        focus('hwScannerInput');
        scan(a);
        await settle();
        expect(phoneModalOpen()).toBe(false);
        expect(scanState.pendingBarcode).toBe('');
        expect(scanQueueState.rows.map((r) => r.code)).toEqual([a]);
        expect(fieldValue('hwScannerInput')).toBe('');
        expect(fetchGates.length).toBe(1);
    });

    for (const field of ['modalCodInput', 'modalPhoneInput', 'modalDodInput']) {
        it('⛔ លុយ ៖ ផ្ទាំង ✏️ បំពេញ A បើក · focus ' + field + ' ➜ ស្កេន B ➜ B ចូលជួរ · ប្រអប់ A ស្អាត ➜ យល់ព្រម ➜ A រក្សាទុកតម្លៃក្នុងផ្ទាំង · B មិនបើកផ្ទាំង', async () => {
            lookupOn();
            const a = 'ZTQE' + seq + '0101';
            const b = '7811' + seq + '22334455';
            step(() => triggerScanAction(a, () => {}, { phone: '012345678', cod: 5, dod: 1, src: 'zto' }));
            await settle(200);
            expect(fetchGates.length).toBe(0);
            focus(field);
            const fields = ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'] as const;
            const before = fields.map((n) => fieldValue(n));
            expect(before).toEqual(['012345678', '', '5', '1']);
            scan(b);
            await settle();
            expect(fields.map((n) => fieldValue(n))).toEqual(before);
            expect(scanQueueState.rows.map((r) => r.code)).toEqual([b]);
            expect(scanState.pendingBarcode).toBe(a);
            await confirmPhone(false);
            await settle(50);
            await settle(50);
            expect(h.saves.map((s) => [s.phone, s.cod, s.dod, s.barcodes.map((x: any) => x.code)])).toEqual([['012345678', 5, 1, [a]]]);
            expect(phoneModalOpen()).toBe(false);
            expect(scanQueueState.rows.map((r) => r.code)).toEqual([b]);
        });
    }
});

describe('Fast Mode ៖ ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab · COD/DOD ធំខុសធម្មតា មិនដែលត្រូវរក្សាទុក', () => {
    it('⛔ លុយ ៖ ម៉ាស៊ីនស្កេនគ្មាន suffix ស្កេនចូល COD ➜ COD នៅទទេ · ប្រាប់ ➜ យល់ព្រម រក្សាទុកតម្លៃដែលវាយ', async () => {
        const a = 'ZTQY' + seq + '0001';
        const b = '7810' + seq + '55667788';
        openScan(a);
        await settle(200);
        typedByPerson('012345678', '', '1');
        focus('modalCodInput');
        for (const ch of b) { press(ch); wait(8); }
        wait(SCANNER_UNSENT_NOTICE_MS);
        await settle();
        expect(fieldValue('modalCodInput')).toBe('');
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('Enter'))).toBe(true);
        expect(viewState.batchScanStatus).toBe('');
        await confirmPhone(false);
        await settle(50);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 0, 1]]);
    });

    it('⛔ ម៉ាស៊ីនស្កេនគ្មាន suffix · ប្រអប់ Barcode ក្រោយផ្ទាំង ➜ មិនចូលប្រអប់ (ការស្កេនបន្ទាប់មិនក្លាយជា «BC»)', async () => {
        openScan('ZTQZ' + seq + '0001');
        await settle(200);
        focus('hwScannerInput');
        for (const ch of 'ZTQZ' + seq + '0002') { press(ch, { shiftKey: /[A-Z]/.test(ch) }); wait(8); }
        wait(400);
        await settle();
        expect(fieldValue('hwScannerInput')).toBe('');
    });

    it('⛔ លុយ ៖ COD លើស SCAN_MONEY_MAX (បិទភ្ជាប់ · keyboard លើអេក្រង់) ➜ Auto save មិនរក្សាទុក · ផ្ទាំងនៅ · focus COD ➜ កែ ➜ រក្សាទុក', async () => {
        const a = 'ZTQU' + seq + '0001';
        openLookupModal(a);
        await settle();
        step(() => setFieldValue('modalCodInput', '7810122334455'));
        answer({ found: true, phone: '012345678', cod: 5, dod: 1 });
        await settle(50);
        await settle(50);
        expect(h.saves).toEqual([]);
        expect(phoneModalOpen()).toBe(true);
        expect(scanState.pendingBarcode).toBe(a);
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('COD') && t.includes('7810122334455'))).toBe(true);
        expect(document.activeElement && document.activeElement.id).toBe('modalCodInput');
        expect(viewState.phoneModalBusy).toBe(false);
        step(() => setFieldValue('modalCodInput', '5'));
        await confirmPhone(false);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 5, 1]]);
    });

    it('⛔ លុយ ៖ DOD លើស SCAN_MONEY_MAX · «រំលង» ក៏មិនរក្សាទុក · ទិសផ្ទុយ ៖ ត្រឹម SCAN_MONEY_MAX ➜ រក្សាទុក', async () => {
        openScan('ZTQT' + seq + '0001');
        await settle(200);
        step(() => setFieldValue('modalDodInput', String(SCAN_MONEY_MAX + 0.01)));
        await confirmPhone(true);
        await settle(50);
        expect(h.saves).toEqual([]);
        expect(phoneModalOpen()).toBe(true);
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('DOD'))).toBe(true);
        expect(document.activeElement && document.activeElement.id).toBe('modalDodInput');
        step(() => { setFieldValue('modalDodInput', String(SCAN_MONEY_MAX)); setFieldValue('modalCodInput', String(SCAN_MONEY_MAX)); });
        await confirmPhone(true);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['គ្មានលេខ', SCAN_MONEY_MAX, SCAN_MONEY_MAX]]);
    });
});

describe('Auto save ពី lookup ↔ មនុស្សកំពុងវាយក្នុងផ្ទាំង (auto-lookup.ts · ផ្លូវ «📋 បញ្ចូលច្រើន» ដែលរត់មុនបើក Lookup)', () => {
    it('⛔ លុយ ៖ វាយ COD «1» (ចង់វាយ 15) ពេល lookup កំពុងរក ➜ lookup ស្គាល់ ➜ មិនរក្សាទុកស្វ័យប្រវត្តិ · លេខទូរស័ព្ទបំពេញ · ប្រាប់ចំនួន lookup ➜ វាយបន្ត «5» ➜ យល់ព្រម ➜ COD 15', async () => {
        const a = 'ZTQL' + seq + '0001';
        openLookupModal(a, SHEET_URL);
        await settle();
        focus('modalCodInput');
        humanType('1');
        await settle();
        expect(fieldValue('modalCodInput')).toBe('1');
        answer({ found: true, phone: '012345678', cod: 15, dod: 1 });
        await settle(50);
        await settle(50);
        expect(h.saves).toEqual([]);
        expect(phoneModalOpen()).toBe(true);
        expect(fieldValue('modalPhoneInput')).toBe('012345678');
        expect(fieldValue('modalDodInput')).toBe('1');
        expect(h.toasts.some((t) => t.startsWith('ℹ️') && t.includes('COD 15') && t.includes('យល់ព្រម'))).toBe(true);
        expect(document.activeElement && document.activeElement.id).toBe('modalCodInput');
        humanType('5');
        await settle(200);
        expect(fieldValue('modalCodInput')).toBe('15');
        await confirmPhone(false);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 15, 1]]);
    });

    it('⛔ lookup រកមិនឃើញ ពេលកំពុងវាយ COD ➜ cursor មិនលោតទៅលេខទូរស័ព្ទ (លេខបន្ទាប់មិនចូលប្រអប់ខុស)', async () => {
        const a = 'ZTQO' + seq + '0001';
        openLookupModal(a, SHEET_URL);
        await settle();
        focus('modalCodInput');
        humanType('1');
        answer({ found: false });
        await settle(400);
        await settle(400);
        expect(document.activeElement && document.activeElement.id).toBe('modalCodInput');
        humanType('5');
        await settle(200);
        expect(fieldValue('modalCodInput')).toBe('15');
        expect(fieldValue('modalPhoneInput')).toBe('');
    });

    it('🔒 ភ្ជាប់ ZTO ៖ COD · DOD ជាអានតែប៉ុណ្ណោះ (មនុស្សវាយមិនចូល) · តម្លៃមកពី ZTO · លេខទូរស័ព្ទវាយបាន · កញ្ចប់កត់ src zto', async () => {
        const a = 'ZTQZ' + seq + '0001';
        openLookupModal(a, ZTO_URL);
        await settle();
        expect((byId('modalCodInput') as HTMLInputElement).readOnly).toBe(true);
        expect((byId('modalDodInput') as HTMLInputElement).readOnly).toBe(true);
        expect(byId('scanMoneyLockNote').textContent).toBe(ZTO_MONEY_LOCK_TEXT);
        focus('modalCodInput');
        humanType('9');
        await settle();
        expect(fieldValue('modalCodInput')).toBe('');
        answer({ found: true, phone: '', cod: 7, dod: 2 });
        await settle(50);
        await settle(50);
        expect(fieldValue('modalCodInput')).toBe('7');
        focus('modalPhoneInput');
        humanType('012777888');
        await settle(200);
        expect(fieldValue('modalPhoneInput')).toBe('012777888');
        await confirmPhone(false);
        await settle(50);
        expect(h.saves.map((x) => [x.phone, x.cod, x.dod])).toEqual([['012777888', 7, 2]]);
        expect(Object.values(h.saves[0].barcodes as any).map((b: any) => b.src)).toEqual(['zto']);
    });

    it('Sheet Lookup ៖ COD · DOD វាយបាន · កញ្ចប់កត់ src sheet', async () => {
        const a = 'ZTQS' + seq + '0001';
        openLookupModal(a, SHEET_URL);
        await settle();
        expect((byId('modalCodInput') as HTMLInputElement).readOnly).toBe(false);
        expect(document.getElementById('scanMoneyLockNote')).toBeNull();
        answer({ found: false });
        await settle(400);
        step(() => { setFieldValue('modalPhoneInput', '012555666'); setFieldValue('modalCodInput', '4'); setFieldValue('modalDodInput', '1'); });
        await confirmPhone(false);
        await settle(50);
        expect(h.saves.map((x) => [x.phone, x.cod, x.dod])).toEqual([['012555666', 4, 1]]);
        expect(Object.values(h.saves[0].barcodes as any).map((b: any) => b.src)).toEqual(['sheet']);
    });

    it('🔒 ជួរ «📥» រកពី Sheet ហើយប្តូរទៅ ZTO ➜ COD · DOD មិនយកតម្លៃ Sheet · រកពី ZTO ម្តងទៀត · កញ្ចប់កត់ src zto', async () => {
        const a = 'ZTQM' + seq + '0001';
        lookupOn(true, ZTO_URL);
        step(() => triggerScanAction(a, () => {}, { phone: '012444555', cod: 9, dod: 3, src: 'sheet' }));
        await settle();
        expect(fieldValue('modalPhoneInput')).toBe('012444555');
        expect(fieldValue('modalCodInput')).toBe('');
        expect((byId('modalCodInput') as HTMLInputElement).readOnly).toBe(true);
        answer({ found: true, phone: '012444555', cod: 7, dod: 2 });
        await settle(50);
        await settle(50);
        await confirmPhone(false);
        await settle(50);
        expect(h.saves.map((x) => [x.phone, x.cod, x.dod])).toEqual([['012444555', 7, 2]]);
        expect(Object.values(h.saves[0].barcodes as any).map((b: any) => b.src)).toEqual(['zto']);
    });

    it('🔒 បើកផ្ទាំងពេលភ្ជាប់ Sheet ហើយប្តូរទៅ ZTO មុនចុចយល់ព្រម ➜ មិនរក្សាទុកទេ · សុំស្កេនម្តងទៀត', async () => {
        const a = 'ZTQX' + seq + '0001';
        openLookupModal(a, SHEET_URL);
        await settle();
        answer({ found: false });
        await settle(400);
        step(() => { setFieldValue('modalPhoneInput', '012666777'); setFieldValue('modalCodInput', '8'); });
        lookupOn(true, ZTO_URL);
        await confirmPhone(false);
        await settle(50);
        expect(h.saves).toEqual([]);
        expect(phoneModalOpen()).toBe(false);
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('ការភ្ជាប់ Lookup បានប្តូរ') && t.includes(a))).toBe(true);
    });

    it('⛔ ចុចប្រអប់ Locker (មិនទាន់វាយ) ពេល lookup កំពុងរក ➜ lookup រកមិនឃើញ ➜ cursor នៅ Locker', async () => {
        openLookupModal('ZTQJ' + seq + '0001');
        await settle();
        focus('modalLockerInput');
        answer({ found: false });
        await settle(400);
        await settle(400);
        expect(document.activeElement && document.activeElement.id).toBe('modalLockerInput');
    });

    it('ទិសផ្ទុយ ៖ មិនវាយអ្វីសោះ ➜ lookup ស្គាល់ ➜ Auto save ដូចដើម · lookup រកមិនឃើញ ➜ cursor ទៅលេខទូរស័ព្ទ', async () => {
        const a = 'ZTQI' + seq + '0001';
        openLookupModal(a);
        await settle();
        answer({ found: true, phone: '012345678', cod: 5, dod: 1 });
        await settle(50);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 5, 1]]);
        expect(h.warmups).toBeGreaterThan(0);
        const b = 'ZTQI' + seq + '0002';
        openLookupModal(b);
        await settle();
        answer({ found: false });
        await settle(400);
        await settle(400);
        expect(scanState.pendingBarcode).toBe(b);
        expect(document.activeElement && document.activeElement.id).toBe('modalPhoneInput');
    });
});

describe('ការវាយដោយមនុស្សក្នុងផ្ទាំងលេខទូរស័ព្ទ នៅដូចដើម (ទិសផ្ទុយ)', () => {
    it('វាយលេខទូរស័ព្ទ · Locker · COD ល្បឿនមនុស្ស + Enter ➜ តម្លៃចូលប្រអប់ · Enter ទៅប្រអប់បន្ទាប់ · គ្មានជួរ', async () => {
        openScan('ZTQM' + seq + '0001');
        await settle(200);
        focus('modalPhoneInput');
        humanType('0961234567');
        press('Enter');
        step(() => {});
        expect(fieldValue('modalPhoneInput')).toBe('0961234567');
        expect(document.activeElement && document.activeElement.id).toBe('modalLockerInput');
        humanType('A1', 30);
        wait(SCANNER_KEY_GAP_MS + 5);
        press('Enter');
        step(() => {});
        expect(fieldValue('modalLockerInput')).toBe('A1');
        expect(document.activeElement && document.activeElement.id).toBe('modalCodInput');
        humanType('5');
        press('Enter');
        step(() => {});
        expect(fieldValue('modalCodInput')).toBe('5');
        expect(viewState.batchScanStatus).toBe('');
        expect(h.saves).toEqual([]);
    });

    it('វាយលឿន ៣ តួ (ក្រោម SCANNER_MIN_CHARS) រួចឈប់ ➜ អក្សរមិនបាត់', async () => {
        openScan('ZTQF' + seq + '0001');
        await settle(200);
        focus('modalPhoneInput');
        humanType('096', 20);
        await settle(200);
        expect(fieldValue('modalPhoneInput')).toBe('096');
    });

    it('keyboard លើអេក្រង់ iPhone បង្ហាញ (visual viewport បង្រួម) ➜ គ្រាប់ចុចមិនត្រូវទប់', async () => {
        openScan('ZTQK' + seq + '0001');
        await settle(200);
        focus('modalPhoneInput');
        vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(852);
        vi.stubGlobal('visualViewport', { height: 500, offsetTop: 0, width: 393 });
        press('0');
        expect(fieldValue('modalPhoneInput')).toBe('0');
    });

    it('⛔ លុយ ៖ Android បង្ហាញ keyboard លើអេក្រង់ពេលភ្ជាប់ម៉ាស៊ីនស្កេន ➜ ការស្កេនមិនចូល COD (គ្រាប់ keyboard លើអេក្រង់ Android = Unidentified មិនត្រូវទប់)', async () => {
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36');
        const a = 'ZTQG' + seq + '0001';
        const b = 'ZTQG' + seq + '0002';
        openScan(a);
        await settle(200);
        focus('modalCodInput');
        step(() => { uiState.keyboardOpen = true; });
        const soft = press('Unidentified');
        expect(soft.defaultPrevented).toBe(false);
        wait(500);
        scan(b);
        await settle();
        expect(fieldValue('modalCodInput')).toBe('');
        step(() => closeModal('phoneModal'));
        await settle(200);
        expect(scanState.pendingBarcode).toBe(b);
    });

    it('ផ្ទាំងមិនមែនដំណើរការស្កេន (PIN) · គ្មានប្រអប់ focus ➜ វាយលឿន + Enter ➜ មិនចូលជួរ · ប្រាប់ឲ្យបិទផ្ទាំងសិន', async () => {
        step(() => { uiState.isModalOpen = true; uiState.modalStack = ['pinModal']; });
        scan('135791');
        await settle();
        expect(viewState.batchScanStatus).toBe('');
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('បិទផ្ទាំងនេះ'))).toBe(true);
        step(() => { uiState.modalStack = []; uiState.isModalOpen = false; });
        await settle(200);
        expect(phoneModalOpen()).toBe(false);
    });

    it('ផ្ទាំង PIN (ប្រអប់វាយរបស់ផ្ទាំងផ្សេង) ➜ មិនប៉ះ', async () => {
        const pin = document.createElement('input');
        pin.type = 'password';
        document.body.appendChild(pin);
        openScan('ZTQN' + seq + '0001');
        await settle();
        step(() => { uiState.modalStack = uiState.modalStack.concat(['pinModal']); });
        step(() => pin.focus());
        press('1');
        expect(pin.value).toBe('1');
        pin.remove();
    });
});

describe('គ្រាប់ដែលទប់ត្រឡប់តែចូលប្រអប់វាយអក្សរ', () => {
    it('checkbox ក្នុងផ្ទាំង focus ➜ វាយអក្សរ ➜ `value`/`checked` មិនប្រែ (typeIntoElement បដិសេធ)', async () => {
        const box = document.createElement('input');
        box.type = 'checkbox';
        document.body.appendChild(box);
        openScan('ZTQV' + seq + '0001');
        await settle();
        step(() => box.focus());
        press('x');
        expect(typeIntoElement(box, 'x')).toBe(false);
        await settle(200);
        expect(box.value).toBe('on');
        expect(box.checked).toBe(false);
        box.remove();
    });
});

describe('ផ្ទាំងបញ្ជាក់ «ដក» ៖ Enter របស់ម៉ាស៊ីនស្កេនមិនចុចប៊ូតុង', () => {
    it('ស្កេន Barcode ដែលផ្ទាំងដកកំពុងបង្ហាញម្តងទៀត ➜ មិនចូលជួរ · ប្រាប់', async () => {
        const a = 'ZTQW' + seq + '0001';
        step(() => {
            uiState.entryScanMode = 'remove';
            uiState.pendingScannedRemoval = { itemId: 'item-w', barcodeCode: a };
            openModalHelper('scanRemoveModal');
        });
        scan(a);
        await settle();
        expect(viewState.batchScanStatus).toBe('');
        expect(h.toasts.some((t) => t.startsWith('ℹ️') && t.includes(a))).toBe(true);
    });

    it('⛔ លុយ ៖ ប៊ូតុង «🗑️ បញ្ជាក់ដក» focus ➜ ស្កេន B + Enter ➜ មិនដក · ផ្ទាំងនៅ ➜ បោះបង់ ➜ B ស្កេនក្នុងរបៀបដក', async () => {
        const removeSpy = vi.spyOn(scanRemove, 'confirmScannedRemoval');
        const handled: string[] = [];
        vi.spyOn(scanRemove, 'handleRemoveScan').mockImplementation(((code: string) => { handled.push(code); }) as any);
        step(() => {
            uiState.entryScanMode = 'remove';
            uiState.pendingScannedRemoval = { itemId: 'item-a', barcodeCode: 'ZTQR' + seq + '0001' };
            openModalHelper('scanRemoveModal');
        });
        focus('scanRemoveConfirmBtn');
        const b = 'ZTQR' + seq + '0002';
        scan(b);
        await settle();
        expect(removeSpy).not.toHaveBeenCalled();
        expect(uiState.pendingScannedRemoval).not.toBe(null);
        expect((uiState.modalStack || []).includes('scanRemoveModal')).toBe(true);
        step(() => scanRemove.cancelScannedRemoval());
        await settle();
        expect(handled).toEqual([b]);
    });
});

describe('U2 · U2b · U3 ៖ ម៉ាស៊ីនស្កេន Bluetooth ផ្អាកកណ្តាល Barcode ពេលផ្ទាំងបើក · គ្រាប់ដែលទប់មិនចូលផ្ទាំងកញ្ចប់ផ្សេង', () => {
    const scanWithPause = (code: string, cut: number, pause: number, suffix = 'Enter') => {
        for (const ch of code.slice(0, cut)) { press(ch, { shiftKey: /[A-Z]/.test(ch) }); wait(8); }
        wait(pause);
        scan(code.slice(cut), suffix);
    };

    it('⛔ U2 ៖ ផ្អាក ~100ms ក្រោយ ៦ តួ ➜ Barcode កាត់ (កន្ទុយ) មិនចូលជួរ · ប្រាប់ឲ្យស្កេនម្ដងទៀត', async () => {
        const a = 'ZTQP' + seq + '0001';
        const b = 'ZTQP' + seq + '00012345';
        openScan(a);
        await settle(200);
        focus('modalPhoneInput');
        scanWithPause(b, 6, 100);
        await settle();
        step(() => closeModal('phoneModal'));
        await settle(50);
        expect(phoneModalOpen()).toBe(false);
        expect(scanState.pendingBarcode).not.toBe(b.slice(6));
        expect(viewState.batchScanStatus).toBe('');
        expect(fieldValue('modalPhoneInput')).toBe('');
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('ស្កេនម្ដងទៀត'))).toBe(true);
    });

    it('⛔ U2b លុយ ៖ ផ្អាកក្រោយ ៣ តួ ពេល focus COD ➜ ៣ តួមិននៅក្នុង COD · កន្ទុយមិនចូលជួរ · យល់ព្រមរក្សាទុកតម្លៃដែលវាយ', async () => {
        const a = 'ZTQB' + seq + '0001';
        const b = '7810' + seq + '055667788';
        openScan(a);
        await settle(200);
        typedByPerson('012345678', '', '1');
        focus('modalCodInput');
        scanWithPause(b, 3, 100);
        await settle();
        expect(fieldValue('modalCodInput')).toBe('');
        expect(viewState.batchScanStatus).toBe('');
        await confirmPhone(false);
        await settle(50);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 0, 1]]);
    });

    it('⛔ U2b លុយ ៖ ផ្អាកក្រោយតួទី ១ (តួនោះចូល COD រួច) ➜ COD ត្រឡប់ទៅលេខដែលមនុស្សវាយ · កន្ទុយមិនចូលជួរ · រក្សាទុកលុយត្រូវ', async () => {
        const a = 'ZTQF' + seq + '0001';
        const b = '7810' + seq + '055667788';
        openScan(a);
        await settle(200);
        typedByPerson('012345678', '5', '1');
        focus('modalCodInput');
        press(b[0]);
        wait(100);
        expect(fieldValue('modalCodInput'), 'តួទី ១ មិនទាន់ដឹងថាមកពីម៉ាស៊ីនស្កេន').toBe('57');
        scan(b.slice(1));
        await settle();
        expect(fieldValue('modalCodInput')).toBe('5');
        expect(viewState.batchScanStatus).toBe('');
        expect(h.toasts.some((t) => t.startsWith('⚠️') && t.includes('ស្កេនម្ដងទៀត'))).toBe(true);
        await confirmPhone(false);
        await settle(50);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 5, 1]]);
    });

    it('⛔ U3 ៖ គ្រាប់ដែលមនុស្សវាយក្នុងផ្ទាំង A ទប់នៅខណៈ A រក្សាទុក ហើយ B បើកពីជួរ ➜ មិនចូល COD របស់ B', async () => {
        const a = 'ZTQU' + seq + '0001';
        const b = 'ZTQU' + seq + '0002';
        openScan(a);
        await settle(200);
        typedByPerson('012345678', '', '');
        focus('modalPhoneInput');
        scan(b);
        await settle();
        focus('modalCodInput');
        press('7');
        void confirmPhone(false);
        for (let i = 0; i < 30; i++) await Promise.resolve();
        step(() => {});
        for (let i = 0; i < 30; i++) await Promise.resolve();
        step(() => {});
        await settle(100);
        expect(h.saves.map((s) => s.barcodes.map((x: any) => x.code))).toEqual([[a]]);
        expect(scanState.pendingBarcode).toBe(b);
        expect(fieldValue('modalCodInput')).toBe('');
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយលេខទូរស័ព្ទល្បឿនធម្មតា (110ms) ហើយផ្អាក ➜ អក្សរចូលទាំងអស់ · គ្មានការបដិសេធ', async () => {
        openScan('ZTQN' + seq + '0001');
        await settle(200);
        focus('modalPhoneInput');
        humanType('096', 110);
        wait(120);
        humanType('1234567', 110);
        await settle(300);
        expect(fieldValue('modalPhoneInput')).toBe('0961234567');
        expect(h.toasts.filter((t) => t.startsWith('⚠️'))).toEqual([]);
    });
});

describe('A888 ៖ ម៉ាស៊ីនស្កេនផ្អាកកណ្តាល Barcode (Bluetooth ខ្សោយ) ពេលផ្ទាំងបើក ➜ លេខកាត់មិនចូល · លុយមិនប្រែ · Enter មិនចុចអ្វី', () => {
    const FIELDS = ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'] as const;
    const values = () => FIELDS.map((n) => fieldValue(n));
    const cutMessages = () => h.toasts.filter((t) => t.startsWith('⚠️') && t.includes('ត្រូវបានកាត់') && t.includes('ស្កេនម្ដងទៀត')).length;
    const noSuffixMessages = () => h.toasts.filter((t) => t.includes('គ្មាន Enter/Tab')).length;
    const stalled = (code: string, cut: number, pause: number, suffix = 'Enter') => {
        for (const ch of code.slice(0, cut)) { press(ch); wait(8); }
        wait(pause);
        return scan(code.slice(cut), suffix);
    };
    const openPhone = async (field: string | null) => {
        const a = 'ZTQS' + seq + '0001';
        openScan(a);
        await settle(200);
        typedByPerson('012345678', '5', '1');
        wait(5000);
        await settle();
        if (field) focus(field); else step(() => (document.activeElement as HTMLElement).blur());
        h.toasts.length = 0;
        return a;
    };

    for (const pause of [100, SCANNER_SUFFIX_GAP_MS + 50, 700]) for (const suffix of ['Enter', 'Tab']) {
        it('⛔ លុយ ៖ focus COD · ផ្អាក ' + pause + 'ms នៅគ្រប់កន្លែងក្នុងលេខ + ' + suffix + ' ➜ COD ដដែល · គ្មានអ្វីចូលជួរ · focus ដដែល · ប្រាប់ម្តង', async () => {
            const a = await openPhone('modalCodInput');
            for (const cut of [1, 2, 3, 4, 8, 11]) {
                h.toasts.length = 0;
                const end = stalled('762018493357', cut, pause, suffix);
                await settle();
                wait(3000);
                await settle();
                expect([cut, values(), end.defaultPrevented, document.activeElement!.id, viewState.batchScanStatus, scanState.pendingBarcode])
                    .toEqual([cut, ['012345678', '', '5', '1'], true, 'modalCodInput', '', a]);
                expect([cut, cutMessages(), h.toasts.length]).toEqual([cut, 1, 1]);
            }
            await confirmPhone(false);
            await settle(50);
            await settle(50);
            expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 5, 1]]);
        });
    }

    it('⛔ ប៊ូតុងក្នុងផ្ទាំង focus ➜ Enter ក្រោយកន្ទុយខ្លី ឬ Enter យឺត មិនចុចប៊ូតុង', async () => {
        const a = await openPhone(null);
        let clicks = 0;
        const button = document.createElement('button');
        button.addEventListener('click', () => { clicks++; });
        byId('phoneModal').append(button);
        for (const pause of [100, 400, 700]) for (const cut of [3, 10, 11, 12]) {
            button.focus();
            stalled('762018493357', cut, pause);
            await settle();
            wait(3000);
            await settle();
            resetBatchScan();
        }
        button.remove();
        expect(clicks).toBe(0);
        expect(scanState.pendingBarcode).toBe(a);
    });

    it('⛔ Enter/Tab មកយឺត (លេខពេញមកដល់រួច) ➜ លេខពេញចូលជួរ · គ្មានសារ «គ្មាន Enter/Tab» · focus ដដែល', async () => {
        for (const [i, suffix] of ['Enter', 'Tab'].entries()) for (const pause of [SCANNER_SUFFIX_GAP_MS + 50, 700]) {
            const b = '7620' + seq + i + pause;
            await openPhone('modalCodInput');
            stalled(b, b.length, pause, suffix);
            await settle();
            expect(document.activeElement!.id).toBe('modalCodInput');
            expect(h.toasts.some((t) => t.includes('(' + b + ')') && t.includes('ជួរ'))).toBe(true);
            step(() => closeModal('phoneModal'));
            await settle(50);
            expect(scanState.pendingBarcode).toBe(b);
            wait(3000);
            await settle();
            expect(noSuffixMessages() + cutMessages()).toBe(0);
            step(() => closeModal('phoneModal'));
            resetBatchScan();
        }
    });

    it('⛔ ផ្ទាំងបិទខ្លួនឯង (Auto save) កណ្តាលការផ្អាក ➜ កន្ទុយមិនក្លាយជា Barcode លើទំព័រស្កេន', async () => {
        for (const pause of [100, 500]) for (const cut of [4, 8, 11]) {
            await openPhone('modalCodInput');
            for (const ch of '762018493357'.slice(0, cut)) { press(ch); wait(8); }
            step(() => closeModal('phoneModal'));
            wait(pause);
            scan('762018493357'.slice(cut));
            await settle(50);
            expect([pause, cut, phoneModalOpen(), fieldValue('hwScannerInput'), cutMessages()]).toEqual([pause, cut, false, '', 1]);
        }
    });

    it('⛔ ផ្ទាំងបើកខ្លួនឯង (ជួរបន្ទាប់) កណ្តាលការផ្អាក ឬមុន Enter បន្តិច ➜ ប្រអប់ Barcode ស្អាត · លេខកាត់មិនចូល · ប្រាប់', async () => {
        for (const pause of [8, 100, 500]) for (const cut of [2, 6, 11, 12]) {
            const a = 'ZTQO' + seq + cut + pause;
            focus('hwScannerInput');
            wait(5000);
            for (const ch of '762018493357'.slice(0, cut)) { press(ch); wait(8); }
            openScan(a);
            await settle();
            wait(pause);
            h.toasts.length = 0;
            const end = scan('762018493357'.slice(cut));
            await settle();
            wait(3000);
            await settle();
            expect([pause, cut, end.defaultPrevented, fieldValue('hwScannerInput'), viewState.batchScanStatus, scanState.pendingBarcode, values().join(''), cutMessages()])
                .toEqual([pause, cut, true, '', '', a, '', 1]);
            step(() => closeModal('phoneModal'));
            await settle(50);
        }
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយ COD ២ តួ រួចស្កេនភ្លាម ➜ COD នៅដដែល · លេខពេញចូលជួរ', async () => {
        const b = '7620' + seq + '493357';
        await openPhone('modalPhoneInput');
        step(() => setFieldValue('modalCodInput', ''));
        press('Tab');
        focus('modalCodInput');
        wait(300);
        humanType('12', 180);
        wait(120);
        scan(b);
        await settle();
        expect(fieldValue('modalCodInput')).toBe('12');
        expect(h.toasts.some((t) => t.includes('(' + b + ')') && t.includes('ជួរ'))).toBe(true);
        expect(cutMessages()).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយ COD ១ តួ · ចុច «យល់ព្រម» · ស្កេនកញ្ចប់បន្ទាប់ ក្នុង ១ វិនាទី ➜ រក្សាទុក COD នោះ · លេខថ្មីបើកពេញ', async () => {
        const b = '7620' + seq + '993357';
        await openPhone('modalCodInput');
        step(() => setFieldValue('modalCodInput', ''));
        press('7');
        wait(300);
        step(() => document.body.click());
        await confirmPhone(false);
        await settle(50);
        await settle(50);
        expect(phoneModalOpen()).toBe(false);
        wait(200);
        scan(b);
        await settle(50);
        expect(h.saves.map((s) => [s.phone, s.cod, s.dod])).toEqual([['012345678', 7, 1]]);
        expect(scanState.pendingBarcode).toBe(b);
        expect(cutMessages()).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ហើយមនុស្សវាយ COD ភ្លាម ➜ តួលេខទាំងអស់នៅ · Enter ធម្មតា · ប្រាប់ «គ្មាន Enter/Tab» ម្តង', async () => {
        const a = await openPhone('modalCodInput');
        step(() => setFieldValue('modalCodInput', ''));
        for (const ch of '7620' + seq + '193357') { press(ch); wait(8); }
        wait(400);
        humanType('15', 160);
        const enter = press('Enter');
        step(() => {});
        await settle(200);
        wait(3000);
        await settle();
        expect(enter.defaultPrevented).toBe(true);
        expect(document.activeElement!.id).toBe('modalDodInput');
        expect(fieldValue('modalCodInput')).toBe('15');
        expect([noSuffixMessages(), cutMessages()]).toEqual([1, 0]);
        expect(scanState.pendingBarcode).toBe(a);
        expect(viewState.batchScanStatus).toBe('');
    });

    // ម៉ាស៊ីនស្កេនមួយ ផ្អាក ២–៣ ដងក្នុងលេខតែមួយ (រកឃើញដោយការសាក ១៥០០ លេខចៃដន្យ) ៖ «|» = កន្លែងផ្អាក
    const pieces = (text: string, pauses: number[], suffix = 'Enter') => {
        const parts = text.split('|');
        parts.slice(0, -1).forEach((part, i) => { for (const ch of part) { press(ch); wait(8); } wait(pauses[i % pauses.length]); });
        const end = scan(parts[parts.length - 1], suffix);
        step(() => {});
        return end;
    };

    for (const [text, pauses] of [['151113823|69|37', [300, 300]], ['23|257|26190251573', [250, 400]], ['5|11|138236937', [100, 90]], ['27|5475|508', [300, 500]], ['762|0184|93|357', [200, 700, 120]]] as Array<[string, number[]]>) {
        it('⛔ ផ្អាកច្រើនដង ' + text + ' (' + pauses.join(' · ') + 'ms) ➜ គ្មានតួលេខនៅក្នុង COD ឬលេខទូរស័ព្ទ · គ្មានអ្វីចូលជួរ · ប៊ូតុងមិនត្រូវចុច', async () => {
            for (const place of ['modalCodInput', 'modalPhoneInput', null]) for (const suffix of ['Enter', 'Tab']) {
                const a = await openPhone(place);
                let clicks = 0;
                const button = document.createElement('button');
                button.addEventListener('click', () => { clicks++; });
                byId('phoneModal').append(button);
                if (!place) button.focus();
                const at = document.activeElement;
                const end = pieces(text, pauses, suffix);
                await settle();
                wait(3000);
                await settle();
                expect([place, suffix, values(), clicks, end.defaultPrevented, viewState.batchScanStatus, scanState.pendingBarcode, cutMessages()])
                    .toEqual([place, suffix, ['012345678', '', '5', '1'], 0, true, '', a, 1]);
                expect(document.activeElement).toBe(at);
                button.remove();
                step(() => closeModal('phoneModal'));
                await settle(50);
            }
        });
    }

    // គ្រាប់ចុចជាប់ ៖ សារ «លែងគ្រាប់» របស់ម៉ាស៊ីនស្កេនមកយឺត ➜ ប្រព័ន្ធប្រតិបត្តិការវាយតួដដែលស្ទួន (KeyboardEvent.repeat)
    const stick = (k: string, times: number, hold = 500) => {
        const events = [press(k)];
        wait(hold);
        for (let i = 0; i < times; i++) { events.push(press(k, { repeat: true })); wait(33); }
        return events;
    };
    const stuckScan = (code: string, at: number, suffix: string) => {
        for (const ch of code.slice(0, at)) { press(ch); wait(8); }
        if (at < code.length) { stick(code[at], 8); scan(code.slice(at + 1), suffix); } else stick(suffix, 8);
        step(() => {});
    };

    for (const suffix of ['Enter', 'Tab']) {
        it('⛔ A889 ៖ គ្រាប់ជាប់ (តួណាក៏ដោយ ឬ ' + suffix + ') ពេលផ្ទាំងបើក ➜ លេខពេញចូលជួរម្តងគត់ · COD លេខទូរស័ព្ទ និង focus ដដែល', async () => {
            for (const place of ['modalCodInput', 'modalPhoneInput', null]) for (const at of [0, 1, 3, 6, 11, 12]) {
                const b = '762018' + String(400000 + at);
                const a = await openPhone(place);
                const focused = document.activeElement;
                stuckScan(b, at, suffix);
                await settle();
                expect([place, at, values(), scanState.pendingBarcode, cutMessages(), noSuffixMessages()]).toEqual([place, at, ['012345678', '', '5', '1'], a, 0, 0]);
                expect(document.activeElement).toBe(focused);
                expect(h.toasts.filter((t) => t.includes('(' + b + ')')).length).toBe(1);
                step(() => closeModal('phoneModal'));
                await settle(50);
                expect([place, at, scanState.pendingBarcode]).toEqual([place, at, b]);
                step(() => closeModal('phoneModal'));
                resetBatchScan();
                wait(5000);
                await settle();
            }
        });
    }

    it('⛔ A889 ៖ តួដំបូងជាប់ ហើយម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ➜ COD ត្រឡប់ដូចដើម · ប្រាប់ម្តង', async () => {
        await openPhone('modalCodInput');
        stick('7', 8);
        for (const ch of '62018493357') { press(ch); wait(8); }
        expect(values()).toEqual(['012345678', '', '5', '1']);
        wait(3000);
        await settle();
        expect([values(), noSuffixMessages(), h.toasts.length]).toEqual([['012345678', '', '5', '1'], 1, 1]);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សសង្កត់លេខ ០ ក្នុង COD (ក្រោយឈប់យូរ ឬភ្លាម) ➜ លេខ ០ ទាំងអស់ចូល · Enter ទៅប្រអប់បន្ទាប់', async () => {
        for (const rest of [200, 5000]) {
            await openPhone('modalCodInput');
            step(() => setFieldValue('modalCodInput', ''));
            press('5');
            wait(rest);
            stick('0', 5);
            wait(300);
            expect([rest, fieldValue('modalCodInput')]).toEqual([rest, '5000000']);
            press('Enter');
            step(() => {});
            expect(document.activeElement!.id).toBe('modalDodInput');
            expect(h.toasts).toEqual([]);
            step(() => closeModal('phoneModal'));
            await settle(50);
        }
    });

    it('ទិសផ្ទុយ ៖ ក្រោយការស្កេនគ្មាន Enter/Tab មនុស្សវាយ COD ២ តួលឿន (ចុចជិតគ្នា) ➜ តួលេខនៅដដែល', async () => {
        await openPhone('modalCodInput');
        step(() => setFieldValue('modalCodInput', ''));
        for (const ch of '7620' + seq + '193357') { press(ch); wait(8); }
        wait(700);
        press('1');
        wait(45);
        press('5');
        wait(500);
        expect(fieldValue('modalCodInput')).toBe('15');
        press('Enter');
        step(() => {});
        await settle();
        expect(fieldValue('modalCodInput')).toBe('15');
        expect(document.activeElement!.id).toBe('modalDodInput');
        expect([noSuffixMessages(), cutMessages()]).toEqual([1, 0]);
    });
});

describe('A924 · តារាងស្ថានភាពម៉ាស៊ីនស្កេន ៖ ផ្អាក · ផ្ទាំងបើក/បិទ · ចុច · ចាក់សោ · មនុស្សវាយ នៅគ្រប់កន្លែង', () => {
    // «7710» = គ្រាប់ចុច 15ms ម្តង · «@100» = 100ms ម្តង · «~400» = ផ្អាកមុនជំហានបន្ទាប់ · អក្សរតូច = សកម្មភាព។
    // លទ្ធផល = តែអ្វីដែលប្រែ ៖ blocked (■ ទប់ · · ឲ្យឆ្លង) · ប្រអប់ដែលប្តូរ · clicks (ប៊ូតុងត្រូវចុច) · says (សារ)។
    const FIELDS = { phone: 'modalPhoneInput', locker: 'modalLockerInput', cod: 'modalCodInput', dod: 'modalDodInput', box: 'hwScannerInput', search: 'entryListSearchInput', list: 'batchBarcodeInput', date: 'customDateInput' } as const;
    type Field = keyof typeof FIELDS;
    const OPEN = 'KH5550001239', NEXT_PARCEL = 'KH5550009999', DAY = '2026-12-01', SCANNER_GAP = 15;
    let clicks = 0;
    let extra: HTMLElement | null = null;

    const blurAll = () => (document.activeElement as HTMLElement | null)?.blur();
    const showPage = (page: string) => step(() => { uiState.currentAppPage = page as any; });
    const closeAll = () => step(() => { for (const id of (uiState.modalStack || []).slice()) closeModal(id); });
    const openBatch = () => step(() => openModalHelper('batchScanModal'));
    function button(host: Element = document.body) {
        extra = document.createElement('button');
        extra.id = 'button';
        extra.addEventListener('click', () => { clicks++; });
        host.append(extra);
        extra.focus();
    }
    async function parcelWindow(field?: Field) {
        openScan(OPEN);
        await settle(300);
        wait(5000);
        step(() => { setFieldValue('modalPhoneInput', '012345678'); setFieldValue('modalCodInput', '5'); });
        blurAll();
        if (field) focus(FIELDS[field]);
    }
    const places = {
        page: () => focus(FIELDS.box),
        pageNo: blurAll,
        pageSearch: () => focus(FIELDS.search),
        pageButton: () => button(),
        cod: () => parcelWindow('cod'),
        phone: () => parcelWindow('phone'),
        parcelNo: () => parcelWindow(),
        parcelButton: async () => { await parcelWindow(); button(byId('phoneModal')); },
        window: () => { step(() => openModalHelper('viewListModal')); button(); },
        batch: () => { openBatch(); focus(FIELDS.list); },
        batchNo: () => { openBatch(); blurAll(); },
        batchData: () => { showPage('data'); openBatch(); blurAll(); },
        data: () => { showPage('data'); button(); },
        date: () => {
            showPage('data');
            const field = byId(FIELDS.date) as HTMLInputElement;
            field.getClientRects = () => [{ width: 10, height: 10 }] as any;
            field.value = DAY;
            field.focus();
        },
        drawer: () => { step(() => { uiState.drawerOpen = true; }); button(); }
    };

    function said(text: string): string {
        const code = /\(([^)]*)\)/.exec(text)?.[1] || '';
        if (text.includes('កាត់ដោយផ្ទាំង')) return 'កាត់ដោយផ្ទាំង';
        if (text.includes('កាត់ដោយការផ្អាក')) return 'កាត់ដោយការផ្អាក' + (code && ' · ដក ' + code);
        if (text.includes('អក្សរចាស់')) return 'មិនយកអក្សរចាស់ ' + code;
        if (!text.includes('គ្មាន Enter/Tab')) return text;
        return code + ' គ្មាន Enter' + (text.includes('ក្នុងផ្ទាំងទេ') ? '' : text.includes('«បញ្ជូន»') ? ' · ចុច «បញ្ជូន»' : ' · ម្តងមួយបន្ទាត់');
    }

    function tap(field?: Field) {
        const target = field ? byId(FIELDS[field]) : uiState.isModalOpen ? byId(uiState.modalStack[uiState.modalStack.length - 1]) : byId('pageEntry');
        if (field) target.focus(); else blurAll();
        const event = new MouseEvent('click', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'timeStamp', { value: clock });
        step(() => { target.dispatchEvent(event); });
    }

    const state = () => ({
        ...Object.fromEntries(Object.entries(FIELDS).map(([name, id]) => [name, (byId(id) as HTMLInputElement).value])),
        focus: document.activeElement?.id || '', parcel: scanState.pendingBarcode, clicks
    }) as Record<string, unknown>;

    async function play(place: keyof typeof places, keys: string) {
        await places[place]();
        await settle(10);
        wait(3000);
        if (/No$|Data$/.test(place)) blurAll();
        h.toasts.length = 0;
        const before = state();
        let blocked = '', gap = 0;
        const type = (key: string, init: KeyboardEventInit = {}) => { blocked += press(key, init).defaultPrevented ? '■' : '·'; };
        for (const token of keys.split(' ')) {
            if (token.startsWith('~')) { gap = Number(token.slice(1)); continue; }
            wait(gap);
            gap = SCANNER_GAP;
            const [what, arg = ''] = token.split(':');
            if (/^[0-9A-Z]+(@\d+)?$/.test(token)) {
                const [text, slow = SCANNER_GAP] = token.split('@');
                [...text].forEach((key, i) => { if (i) wait(Number(slow)); type(key, { shiftKey: /[A-Z]/.test(key) }); });
            } else if (what === 'hold') for (let i = 0; i < 5; i++) { type(arg, { repeat: true }); wait(33); }
            else if (what === 'tap') tap(arg as Field);
            else if (what === 'focus') focus(FIELDS[arg as Field]);
            else if (what === 'open') { openScan(OPEN); await settle(5); }
            else if (what === 'close') { closeAll(); await settle(5); }
            else if (what === 'next') step(() => { scanState.pendingBarcode = NEXT_PARCEL; });
            else if (what === 'drawer') step(() => { uiState.drawerOpen = !uiState.drawerOpen; });
            else if (what === 'lock') step(() => { securityState.appIsLocked = true; });
            else if (what === 'session') firebaseState.sessionExpiryCheck = 'expired';
            else if (what === 'set') { const [name, value] = arg.split('='); step(() => setFieldValue(FIELDS[name as Field], value)); }
            else { type(token.replace('Shift+', ''), { shiftKey: token.startsWith('Shift+') }); step(() => {}); await settle(1); }
        }
        await settle(20);
        wait(2600);
        await settle(20);
        const after = state();
        const seen: Record<string, unknown> = { blocked };
        for (const name of Object.keys(after)) if (after[name] !== before[name]) seen[name] = after[name];
        if (h.toasts.length) seen.says = h.toasts.map(said);
        return seen;
    }

    afterEach(() => { extra?.remove(); extra = null; clicks = 0; });

    it.each<[keyof typeof places, string, string, Record<string, unknown>]>([
        ['pageNo', '7710 ~400 open 045', 'ផ្ទាំងកញ្ចប់បើកកណ្តាលការស្កេន ➜ លេខកាត់មិននៅក្នុងប្រអប់ណា', { blocked: '■···■■■', focus: 'modalPhoneInput', parcel: 'KH5550001239', says: ['កាត់ដោយផ្ទាំង'] }],
        ['pageButton', '7 ~2500 710 open 0', 'ដូចខាងលើ ដោយមានអក្សរចាស់ក្នុងប្រអប់ Barcode ➜ ប្រអប់ទទេ', { blocked: '■···■', focus: 'modalPhoneInput', parcel: 'KH5550001239', says: ['កាត់ដោយផ្ទាំង'] }],
        ['drawer', '7 ~400 open 71 ~400 0 Enter', '☰ បើក ៖ ផ្ទាំងបើកកណ្តាល · ម៉ាស៊ីនផ្អាក ➜ Enter មិនបញ្ជូនផ្ទាំង', { blocked: '·■■■■', focus: 'modalPhoneInput', parcel: 'KH5550001239', says: ['កាត់ដោយផ្ទាំង'] }],
        ['pageSearch', '7 open 710', 'តួទី ១ ក្នុងប្រអប់ស្វែងរក ផ្ទាំងបើក ➜ លេខទូរស័ព្ទមិនទទួលលេខសល់', { blocked: '·■■■', focus: 'modalPhoneInput', parcel: 'KH5550001239', says: ['កាត់ដោយផ្ទាំង'] }],
        ['pageSearch', '7 open ~55 7 1', 'វាយក្នុងប្រអប់ស្វែងរក ផ្ទាំងបើក ➜ តួបន្ទាប់នៅប្រអប់ស្វែងរក', { blocked: '·■·', search: '771', focus: 'modalPhoneInput', parcel: 'KH5550001239' }],
        ['pageNo', '7710 open ~1200 Enter', '៤ តួក្នុងប្រអប់ Barcode រួចផ្ទាំងបើក · Enter របស់មនុស្ស ➜ គ្មានសារក្លែង', { blocked: '■···■', box: '7710', focus: 'modalLockerInput', parcel: 'KH5550001239' }],
        ['batchData', '7 close 7 ~400 1004', 'ផ្ទាំងបិទកណ្តាលការស្កេន · ផ្អាក ➜ ដកតួដែលវាយចូល', { blocked: '■■■■■■', focus: 'hwScannerInput', says: ['កាត់ដោយការផ្អាក · ដក 7'] }],
        ['parcelButton', '7710 ~400 0 ~400 Enter', 'ផ្អាកមុនតួចុងក្រោយ និងមុន Enter ➜ ប៊ូតុងមិនត្រូវចុច · ប្រាប់មូលហេតុត្រូវ', { blocked: '■■■■■■', says: ['កាត់ដោយការផ្អាក'] }],
        ['parcelButton', '7710 ~400 0 ~400 Shift+Enter', 'ម៉ាស៊ីនស្កេនផ្ញើ Shift+Enter ➜ ដូច Enter', { blocked: '■■■■■■', says: ['កាត់ដោយការផ្អាក'] }],
        ['window', 'ArrowLeft ~300 7 ~400 71 ~400 0 Enter', 'លេខខ្លី ផ្អាក ២ ដង ក្រោយចុចព្រួញ ➜ ប៊ូតុងមិនត្រូវចុច', { blocked: '·■■■■■', says: ['កាត់ដោយការផ្អាក'] }],
        ['window', '7710 ~1500 Enter', 'Enter 1.5 វិ. ក្រោយ ➜ Enter របស់មនុស្ស ៖ ប៊ូតុងដំណើរការ', { blocked: '■■■■·', clicks: 1, says: ['7710 គ្មាន Enter'] }],
        ['window', '7710@400 Tab', 'មនុស្សវាយយឺត ➜ Tab ដំណើរការ', { blocked: '■■■■·' }],
        ['parcelNo', '7710 Shift+Tab', 'Shift+Tab ➜ របស់មនុស្ស · ការស្កេនគ្មាន Enter ត្រូវប្រាប់', { blocked: '■■■■·', says: ['7710 គ្មាន Enter'] }],
        ['parcelNo', '7 ~400 hold:ArrowLeft', 'សង្កត់ព្រួញក្រោយវាយ ➜ មិនទប់', { blocked: '■·····' }],
        ['window', '7 lock ~400 7', 'App ចាក់សោកណ្តាលការស្កេន ➜ លេខសល់មិនចុចអ្វី', { blocked: '■■' }],
        ['window', '7 ~100 71399 lock ~50 1400 Enter', 'សោលេចកណ្តាលការស្កេនក្នុងផ្ទាំង ➜ កន្ទុយ និង Enter មិនធ្វើអ្វី', { blocked: '■■■■■■■■■■■' }],
        ['parcelButton', 'session ~100 7', 'គណនីមិនទាន់ផ្ទៀង ➜ មិនប៉ះគ្រាប់ចុច', { blocked: '·' }],
        ['parcelButton', '77100458 ~400 tap', 'ចុចផ្ទាំងក្រោយការស្កេនផ្អាក ➜ ប្រាប់ម្តង', { blocked: '■■■■■■■■', focus: '', says: ['77100458 គ្មាន Enter'] }],
        ['cod', 'KH77 ~400 10 ~1500 0 Tab', 'លុយ ៖ លេខពាក់កណ្តាល ២ ដុំ ➜ COD នៅដដែល', { blocked: '■■■■■■■■', says: ['KH77 គ្មាន Enter', 'កាត់ដោយការផ្អាក · ដក 10'] }],
        ['phone', '7710 ~400 04 ~100 5 83', 'ផ្អាកច្រើនដង គ្មាន Enter ➜ លេខទូរស័ព្ទនៅដដែល · ដកតួដែលចូល', { blocked: '■■■■■■■■■', says: ['កាត់ដោយការផ្អាក · ដក 04'] }],
        ['phone', '7710 ~400 0 ~400 45 Tab', 'ផ្អាក ២ ដង + Tab ➜ លេខទូរស័ព្ទនៅដដែល', { blocked: '■■■■■■■■', says: ['7710 គ្មាន Enter', 'កាត់ដោយការផ្អាក · ដក 0'] }],
        ['cod', '7710 Shift', 'Shift ក្រោយលេខ ➜ នៅតែប្រាប់ថាគ្មាន Enter', { blocked: '■■■■·', says: ['7710 គ្មាន Enter'] }],
        ['phone', '7710 ~600 close ~400 04', 'បិទផ្ទាំងក្រោយការស្កេន ➜ លេខដែលវាយបន្ត ចូលប្រអប់ Barcode', { blocked: '■■■■■■', box: '04', focus: 'hwScannerInput', parcel: '', says: ['7710 គ្មាន Enter'] }],
        ['cod', 'set:cod= set:dod=4 4 ~100 focus:dod ~100 8 ~100 5 791', 'លុយ ៖ ប្តូរពី COD ទៅ DOD កណ្តាលការស្កេន ➜ DOD ត្រឡប់ដូចដើម', { blocked: '■■■■■■', cod: '4', dod: '4', focus: 'modalDodInput', says: ['កាត់ដោយការផ្អាក · ដក 8'] }],
        ['phone', '9 ~90 next set:phone= ~100 8 ~100 5 791', 'កញ្ចប់ប្តូរកណ្តាលការស្កេន ➜ លេខទូរស័ព្ទកញ្ចប់មុនមិនចូលកញ្ចប់ថ្មី', { blocked: '■■■■■■', phone: '', parcel: 'KH5550009999', says: ['កាត់ដោយការផ្អាក · ដក 8'] }],
        ['cod', '7 next 7', 'លុយ ៖ លេខដែលវាយឲ្យកញ្ចប់មុន មិនចូល COD កញ្ចប់ថ្មី', { blocked: '■■', cod: '57', parcel: 'KH5550009999' }],
        ['cod', '77 ~100 1 close', 'ផ្ទាំងបិទពេលតួកំពុងរង់ចាំ ➜ គ្មានអ្វីប្រែ', { blocked: '■■■', focus: 'hwScannerInput', parcel: '' }],
        ['phone', '77 tap 1', 'វាយ ២ តួ រួចចុចក្រៅប្រអប់ ➜ ២ តួនោះនៅ', { blocked: '■■■', phone: '01234567877', focus: '' }],
        ['phone', 'set:phone= 012345678901@100 ~100 Enter', 'មនុស្សវាយលេខទូរស័ព្ទលឿន + Enter ➜ លេខគ្រប់ · ទៅប្រអប់បន្ទាប់', { blocked: '■■■■■■■■■■■■■', phone: '012345678901', focus: 'modalLockerInput' }],
        ['phone', '771 ~300 ArrowLeft ~300 0 ~50 Enter', 'មនុស្សវាយ ៣ តួ ព្រួញ ១ តួ Enter ➜ លេខគ្រប់ · Enter ដំណើរការ', { blocked: '■■■·■■', phone: '0123456787710', focus: 'modalLockerInput' }],
        ['phone', '7 session', 'គណនីត្រូវផ្ទៀងភ្លាមក្រោយវាយ ➜ តួមិនចូល', { blocked: '■' }],
        ['date', 'KH ~400 771004583@100 ~100 Enter', 'ថ្ងៃ ៖ ម៉ាស៊ីនយឺត 100ms + ផ្អាក ➜ ថ្ងៃនៅដដែល', { blocked: '···········■', says: ['កាត់ដោយការផ្អាក'] }],
        ['date', '7710 ~1500 0 ~100 Enter', 'ថ្ងៃ ៖ ផ្អាក 1.5 វិ. មុនតួចុងក្រោយ ➜ Enter ត្រូវទប់', { blocked: '···■■■', says: ['កាត់ដោយការផ្អាក'] }],
        ['date', '7710 ~1600 0 ~600 45@600', 'ថ្ងៃ ៖ ២ វិ. ក្រោយស្កេនគ្មាន Enter ➜ តួដែលមនុស្សវាយចូលវិញ', { blocked: '···■■··', date: '2026-11-05' }],
        ['date', 'ArrowLeft ~400 3 ~400 7100', 'ថ្ងៃ ៖ មនុស្សវាយ ១ តួ រួចស្កេន ➜ តួដែលមនុស្សវាយនៅ · លេខស្កេនមិនចូល', { blocked: '·····■', date: '2026-11-03' }],
        ['date', '771004583926@100 ~400 Enter', 'ថ្ងៃ ៖ មនុស្សវាយលឿន ១២ តួ រួច Enter យឺត ➜ មិនទប់', { blocked: '·············', date: '2026-11-06' }],
        ['data', 'KH77 ~400 1004', 'ទំព័រទិន្នន័យ ៖ ផ្អាក គ្មាន Enter ➜ ប្រាប់ថាត្រូវកាត់', { blocked: '········', says: ['កាត់ដោយការផ្អាក'] }],
        ['data', '77100458392@400 ~100 6 ~100 Enter', 'ទំព័រទិន្នន័យ ៖ មនុស្សវាយយឺត + Enter ➜ ប៊ូតុងដំណើរការ', { blocked: '·············', clicks: 1 }],
        ['drawer', '7 ~100 drawer ~100 Shift+Tab', '☰ បិទ ➜ Shift+Tab ដំណើរការ', { blocked: '··' }],
        ['batch', 'KH77 ~400 tap 1 ~400 00 ~400 4', '«បញ្ចូលច្រើន» ៖ ចុចក្រៅកណ្តាលការស្កេន ➜ Barcode ពេញក្នុងបញ្ជី', { blocked: '····■■■■', list: 'KH771004', focus: '' }],
        ['batch', '7 ~400 7 ~1500 100458', '«បញ្ចូលច្រើន» ៖ វាយ រួចស្កេនគ្មាន Enter ➜ ប្រាប់', { blocked: '········', list: '77100458', says: ['77100458 គ្មាន Enter · ម្តងមួយបន្ទាត់'] }],
        ['batch', '77 ~400 close 1', '«បញ្ចូលច្រើន» បិទ ➜ តួបន្ទាប់ចូលប្រអប់ Barcode', { blocked: '··■', box: '1', list: '77', focus: 'hwScannerInput' }],
        ['batchNo', '77100458', '«បញ្ចូលច្រើន» គ្មាន focus · គ្មាន Enter ➜ បញ្ជី + ប្រាប់', { blocked: '■·······', list: '77100458', focus: 'batchBarcodeInput', says: ['77100458 គ្មាន Enter · ម្តងមួយបន្ទាត់'] }],
        ['batchNo', '77100458 session', 'គណនីត្រូវផ្ទៀងមុនសារ ➜ គ្មានសារ', { blocked: '■·······', list: '77100458', focus: 'batchBarcodeInput' }],
        ['batchNo', '7 close ~100 7', '«បញ្ចូលច្រើន» បិទក្រោយតួទី ១ · តួបន្ទាប់យឺត ➜ ចូលប្រអប់ Barcode', { blocked: '■·', box: '7', list: '7', focus: 'hwScannerInput' }],
        ['batchNo', 'KH7 lock 7 Tab Enter', 'App ចាក់សោកណ្តាលការស្កេន ➜ Tab · Enter មិនធ្វើអ្វី · កូដកាត់មិននៅក្នុងបញ្ជី', { blocked: '■··■■■', focus: 'batchBarcodeInput' }],
        ['page', '7 ~2500 KH771004 ~1500 5 ~2 tap 8', 'អក្សរចាស់ + ស្កេនផ្អាក + ចុច ➜ Barcode ពេញ មិនជាប់អក្សរចាស់', { blocked: '··········■', box: 'KH77100458', focus: '', says: ['មិនយកអក្សរចាស់ 7', 'KH771004 គ្មាន Enter · ចុច «បញ្ជូន»', 'KH77100458 គ្មាន Enter · ចុច «បញ្ជូន»'] }],
        ['page', '7 ~400 ArrowLeft ~300 71004583 Enter', 'ព្រំដែនដែលកត់ទុក ៖ អក្សរវាយដៃមុនស្កេនតិចជាង ២ វិ. នៅជាប់', { blocked: '···········', focus: 'modalPhoneInput', parcel: '771004583' }],
        ['page', '7710 ~400 tap:search 0 ~400 4', 'ចុចប្រអប់ស្វែងរកកណ្តាលការស្កេន ➜ លេខសល់នៅប្រអប់ Barcode', { blocked: '····■■', box: '771004', focus: 'entryListSearchInput' }],
        ['page', 'KH77100458 ~200 set:box= ~100 Tab', 'ប្រអប់ត្រូវសម្អាតមុន Tab ➜ មិនបញ្ជូនទទេ', { blocked: '···········' }],
        ['pageNo', '7 tap ~100 7', 'ចុចទំព័រក្រោយតួទី ១ ➜ តួបន្ទាប់នៅប្រអប់ Barcode', { blocked: '■■', box: '77' }],
        ['pageNo', '7 ~400 hold:5', 'សង្កត់លេខដែលមិនមែនតួចុងក្រោយ ➜ របស់មនុស្ស ៖ ចូលទាំងអស់', { blocked: '■·····', box: '755555', focus: 'hwScannerInput' }],
        ['pageSearch', '7710 ~400 0 tap Enter', 'ចុចទំព័រពេលស្កេនក្នុងប្រអប់ស្វែងរក ➜ លេខនៅប្រអប់ស្វែងរក', { blocked: '·····■', search: '77100', focus: '' }]
    ])('%s · %s · %s', async (place, keys, _why, expected) => {
        expect(await play(place, keys)).toEqual(expected);
    });
});
