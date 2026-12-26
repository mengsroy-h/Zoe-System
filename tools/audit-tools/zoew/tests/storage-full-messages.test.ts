import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '../../../../ZoeW/src/app/actions';
import { ACTION_REGISTRY } from '../../../../ZoeW/src/core/action-registry';
import { registerModalMeta, setModalDisplay, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { dataState, firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { SCAN_QUEUE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { STORAGE_ACTION_ROOM, STORAGE_FULL_TEXT, appLocalStore, storageRefused, storeHasRoom } from '../../../../ZoeW/src/core/storage';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { pickupBarcodeKey, pickupIntentTracker, readPickupJournal } from '../../../../ZoeW/src/domain/pickup';
import { resetBatchScan } from '../../../../ZoeW/src/features/batch-scan';
import { healthStorageRow } from '../../../../ZoeW/src/features/health-check';
import { requestPinBeforeConfig, saveNewSecurityPin, verifySecurityPin } from '../../../../ZoeW/src/features/pin';
import { triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { enqueueScannedBarcode, enqueueScannedBarcodes, importScanQueue, removeScanQueueRow, resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { WRITE_ACTIONS } from '../../../../ZoeW/src/services/write-lock';
import { hashPin } from '../../../../ZoeW/src/services/crypto';
import { firebaseLikeError } from '../../../../ZoeW/src/services/supabase-rtdb';
import { setFieldValue, refTo } from '../../../../ZoeW/src/app/refs';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { acceptFixtureSession } from './helpers/accepted-session';

/**
 * A971 ៖ ទូរស័ព្ទដែលរក្សាទុកកំណត់ត្រាមិនបាន (localStorage បដិសេធ `setItem`)។ App ត្រូវការកំណត់ត្រាមុន
 * សរសេរហាង ➜ មិនធ្វើអ្វី (ត្រឹមត្រូវ) ប៉ុន្តែ «បិទ/បើក» និងប្តូរលេខទូរស័ព្ទឈប់ដោយ**គ្មានសារ** ហើយ
 * សកម្មភាពផ្សេងប្រាប់មូលហេតុខុស (Sync · បណ្ដាញ · HTTPS · កូដឆៅ)។ ទ្វារតែមួយប្រាប់មូលហេតុពិតមុនចាប់ផ្ដើម។
 */

const calls = vi.hoisted(() => [] as string[]);
vi.mock('../../../../ZoeW/src/core/action-registry', async (original) => {
    const real: any = await original();
    return { ...real, lookupAction: (name: string) => real.lookupAction(name) && (() => { calls.push(name); }) };
});
vi.mock('../../../../ZoeW/src/services/crypto', async (original) => ({
    ...(await original<any>()), hashPin: async (pin: string) => 'test-pin-hash' + pin, verifyStoredPin: async (pin: string, hash: string) => hash === 'test-pin-hash' + pin, deriveLookupSecretKey: async () => ({ type: 'secret' }), rememberLookupSecretKey: async () => true
}));

const HOST = 'https://storage-room.test', UID = 'storage-room-user';
const CODES = ['77130500000301', '77130500000302', '77130500000303'];
let toasts: string[], memory: ReturnType<typeof createScanMemorySdk>, room = Infinity;
let write: any;
const real = appLocalStore.setItem.bind(appLocalStore);
const used = () => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i)!; n += key.length + localStorage.getItem(key)!.length; } return n; };
const keep = (key: string, value: string) => {
    const old = localStorage.getItem(key), next = used() - (old === null ? 0 : key.length + old.length) + String(key).length + String(value).length;
    if (next > room && next > used()) throw new DOMException('full', 'QuotaExceededError');
    real(key, value);
};
/** ពេញ ៖ អ្វីដែលធំជាងមុនត្រូវបដិសេធ · ខ្លីជាង ឬស្មើនៅបាន (ដូច browser ពិត) */
const fill = (left = 0) => { room = used() + left; };
const storedQueue = () => (JSON.parse(localStorage.getItem(SCAN_QUEUE_KEY) || '{"queues":[]}').queues[0]?.codes || []) as string[];

beforeEach(() => {
    localStorage.clear(); room = Infinity;
    write = vi.spyOn(appLocalStore, 'setItem').mockImplementation(keep);
    calls.length = 0; toasts = [];
    dbListenerPendingPaths.clear();
    const options = { databaseURL: HOST };
    memory = createScanMemorySdk();
    Object.assign(firebaseState, { fb: memory.sdk, db: { app: { options }, recoveryState: () => ({ blocked: 0, recovering: false, pending: 0 }) }, auth: { currentUser: { uid: UID }, app: { options } },
        firebaseConfig: options, dbRefHistory: { path: 'zoew_scan_history_cod_dod' }, isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, isDatabaseInitialized: true,
        dbListenersFailed: false, authLoginOperation: null, sessionExpiryCheck: 'live', serverClockTrusted: true });
    localStorage.setItem('zoew_firebase_config', JSON.stringify(options));
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url: 'https://example.invalid/x?barcode={barcode}', phoneField: 'phone', codField: 'cod', dodField: 'dod' }));
    firebaseState.authGeneration++;
    acceptFixtureSession();
    vi.stubGlobal('fetch', async () => Response.json({ phone: '012345678', cod: 5, dod: 1 }));
    vi.stubGlobal('alert', vi.fn());
    resetScanQueue(); resetBatchScan();
    Object.assign(dataState, { scanHistory: [], deletedItems: [] });
    Object.assign(uiState, { isModalOpen: false, modalStack: [], entryScanMode: 'parcel', activeLocker: 'A1' });
    scanState.pendingBarcode = '';
    for (const name of ['showToast', 'reannounceOrShowToast'] as const) vi.spyOn(toast, name).mockImplementation((message: any) => { toasts.push(String(message)); return 0; });
});
afterEach(() => { resetScanQueue(); resetBatchScan(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

const FULL = '⚠️ មិនបានធ្វើទេ — ' + STORAGE_FULL_TEXT;
const found = async (n: number) => { await vi.waitFor(() => expect(scanQueueState.rows.filter(row => row.state === 'found')).toHaveLength(n), { timeout: 5000 }); };

describe('A971 ៖ ទ្វារតែមួយសម្រាប់ទូរស័ព្ទដែលរក្សាទុកមិនបាន', () => {
    it('សកម្មភាពសរសេរនីមួយៗ ៖ មិនចាប់ផ្ដើម ហើយប្រាប់មូលហេតុពិតម្ដង', () => {
        fill();
        for (const name of WRITE_ACTIONS) { toasts.length = 0; act(name); expect([name, toasts]).toEqual([name, [FULL]]); }
        expect(calls).toEqual([]);
    });

    it('សកម្មភាពមិនសរសេរហាង នៅដើរ គ្មានសារ', () => {
        fill();
        const free = Object.keys(ACTION_REGISTRY).filter(name => !WRITE_ACTIONS.has(name));
        for (const name of free) act(name);
        expect([calls, toasts]).toEqual([free, []]);
    });

    it('មានកន្លែងគ្រប់ ➜ ដូចធម្មតា ហើយការវាស់មិនទុកអ្វីក្នុងទូរស័ព្ទ', () => {
        const before = JSON.stringify(localStorage);
        for (const left of [Infinity, 2 * STORAGE_ACTION_ROOM]) {
            calls.length = 0; toasts.length = 0; room = Infinity; if (left !== Infinity) fill(left);
            for (const name of WRITE_ACTIONS) act(name);
            expect([calls, toasts]).toEqual([[...WRITE_ACTIONS], []]);
            expect(JSON.stringify(localStorage)).toBe(before);
        }
    });

    it('ស្ទើរពេញ ៖ នៅសល់តិចជាងកំណត់ត្រាមួយសកម្មភាព ➜ ចាត់ទុកថាពេញ', () => {
        fill(STORAGE_ACTION_ROOM - 1);
        expect(storeHasRoom(appLocalStore)).toBe(false);
        act('toggleCloseStatus');
        expect([calls, toasts]).toEqual([[], [FULL]]);
    });

    it('browser ដែលមិនបោះ error តែមិនរក្សាទុក ក៏ចាត់ទុកថាពេញ', () => {
        const store: any = { setItem: () => {}, getItem: () => null, removeItem: () => {} };
        expect([storeHasRoom(store), storeHasRoom(null)]).toEqual([false, false]);
    });

    it('ការសរសេរចាស់ជាប់ (`blocked`) ➜ សារនោះមុន ព្រោះផ្លូវចេញខុសគ្នា', () => {
        (firebaseState.db as any).recoveryState = () => ({ blocked: 1, recovering: false, pending: 0 });
        fill();
        act('toggleCloseStatus');
        expect(toasts).toHaveLength(1);
        expect(toasts[0]).toContain('លុបការសរសេររង់ចាំ');
    });

    it.each(['parcel', 'locker', 'remove'])('ស្កេនផ្ទាល់ក្នុងរបៀប «%s» ➜ ប្រាប់លេខ Barcode និងមូលហេតុ', (mode) => {
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: false }));
        fill();
        uiState.entryScanMode = mode as any;
        triggerScanAction(CODES[0]);
        expect([toasts, scanState.pendingBarcode]).toEqual([[`⚠️ Barcode (${CODES[0]}) ៖ មិនបានធ្វើទេ — ${STORAGE_FULL_TEXT}`], '']);
    });

    it('🩺 យល់ស្របជាមួយទ្វារ ៖ ស្ទើរពេញ ➜ ❌ · មានកន្លែង ➜ ✅', () => {
        expect(healthStorageRow().state).toBe('ok');
        fill(STORAGE_ACTION_ROOM - 1);
        expect([healthStorageRow().state, healthStorageRow().detail.includes('localStorage')]).toEqual(['bad', true]);
    });
});

describe('A971 ៖ សំណាញ់ទី ២ ពេលកន្លែងអស់ក្រោយទ្វារ', () => {
    it('បិទ · បើក · ប្តូរលេខទូរស័ព្ទ ៖ កំណត់ត្រាស្ថិតិយករក្សាទុកមិនបាន ➜ មានសារ គ្មានអ្វីផ្ញើ', async () => {
        fill();
        const before = JSON.stringify(memory.get(''));
        expect(await pickupIntentTracker(() => true, 'row_1').prepare('2026-12-26', [pickupBarcodeKey(CODES[0])])).toBeNull();
        expect([toasts, readPickupJournal(), JSON.stringify(memory.get(''))]).toEqual([['⚠️ ' + STORAGE_FULL_TEXT], [], before]);
    });

    it('error របស់ adapter ទាំង ២ ត្រូវស្គាល់ថាជាកន្លែងផ្ទុក · error ផ្សេងមិនច្រឡំ', () => {
        expect([Object.assign(new Error('Write journal unavailable'), { code: 'write_journal_unavailable' }), firebaseLikeError('write_journal_unavailable', ['zoew_scan_history_cod_dod']), new Error('write_journal_unavailable')].map(storageRefused)).toEqual([true, true, true]);
        expect([new Error('write_recovery_pending'), firebaseLikeError('permission_denied', []), null, undefined, 'x', {}].map(storageRefused)).toEqual([false, false, false, false, false, false]);
    });

    it('កំណត់ PIN ដំបូង ➜ ប្រាប់កន្លែងផ្ទុកក្នុងប្រអប់ មិនបន្ទោស HTTPS · មានកន្លែងវិញ ➜ រក្សាទុក', async () => {
        const boxes = (['newSecurityPinInput', 'confirmSecurityPinInput'] as const).map(id => { const box = document.createElement('input'); refTo(id)(box as any); return [id, box] as const; });
        try {
            Object.assign(securityState, { isVerifyingPin: false, pinTargetAction: null, lookupSecretKey: null });
            uiState.modalDisplay = { ...uiState.modalDisplay, pinSetupModal: 'flex' };
            for (const [id] of boxes) setFieldValue(id, '482915');
            fill();
            await saveNewSecurityPin();
            expect([viewState.pinSetupError, localStorage.getItem('zoew_security_pin_hash'), (alert as any).mock.calls.length, securityState.isVerifyingPin]).toEqual(['មិនបានកំណត់ PIN ទេ — ' + STORAGE_FULL_TEXT, null, 0, false]);
            room = Infinity;
            for (const [id] of boxes) setFieldValue(id, '482915');
            await saveNewSecurityPin();
            expect([viewState.pinSetupError, localStorage.getItem('zoew_security_pin_hash')]).toEqual(['', 'test-pin-hash482915']);
        } finally { for (const [id] of boxes) refTo(id)(null); uiState.modalDisplay = { ...uiState.modalDisplay, pinSetupModal: 'none' }; }
    });
});

describe('A971 ៖ វាយ PIN ខុសពេលទូរស័ព្ទពេញ', () => {
    it('ប្រាប់ថា PIN ខុស មិនបន្ទោស HTTPS · PIN ត្រូវនៅដើរ', async () => {
        const box = document.createElement('input'), target = vi.fn(); refTo('securityPinInput')(box as any);
        try {
            localStorage.setItem('zoew_security_pin_hash', await hashPin('482915'));
            Object.assign(securityState, { isVerifyingPin: false, appIsLocked: false });
            registerModalMeta('pinModal', {});
            requestPinBeforeConfig(target, 'config');
            fill();
            setFieldValue('securityPinInput', '111111');
            await verifySecurityPin();
            expect([(alert as any).mock.calls, target.mock.calls.length]).toEqual([[['លេខ PIN មិនត្រឹមត្រូវទេ!']], 0]);
            setFieldValue('securityPinInput', '482915');
            await verifySecurityPin();
            expect([(alert as any).mock.calls.length, target.mock.calls]).toEqual([1, [['482915']]]);
        } finally { refTo('securityPinInput')(null); setModalDisplay('pinModal', 'none'); unregisterModalMeta('pinModal'); }
    });
});

describe('A971 ៖ ជួរស្កេនដែលទូរស័ព្ទរក្សាទុកមិនបាន', () => {
    it('ប្រាប់ម្ដងថាកុំបិទ App · មិនដដែលៗ · មានកន្លែងវិញ ➜ រក្សាទុកទាំងអស់', () => {
        enqueueScannedBarcode(CODES[0]);
        expect([storedQueue(), toasts]).toEqual([[CODES[0]], []]);
        fill();
        enqueueScannedBarcode(CODES[1]); enqueueScannedBarcodes([CODES[2]]);
        expect(scanQueueState.rows.map(row => row.code)).toEqual(CODES);
        expect(storedQueue()).toEqual([CODES[0]]);
        expect(toasts).toEqual(['⚠️ ជួរស្កេនមិនបានរក្សាទុកទេ ៖ កុំបិទ App មុនបញ្ចូលរួច — ' + STORAGE_FULL_TEXT]);
        room = Infinity;
        enqueueScannedBarcode('77130500000304');
        expect([storedQueue(), toasts.length]).toEqual([[...CODES, '77130500000304'], 1]);
        fill();
        enqueueScannedBarcode('77130500000305');
        expect(toasts).toHaveLength(2);
    });

    it('កញ្ចប់ដែលចេញពីជួរខណៈពេញ មិនត្រឡប់មកវិញដូចកញ្ចប់ផ្ទាំងផ្សេង', () => {
        enqueueScannedBarcodes([CODES[0], CODES[1]]);
        fill();
        write.mockImplementationOnce(() => { throw new DOMException('full', 'QuotaExceededError'); });
        removeScanQueueRow(CODES[0]);
        expect(storedQueue()).toEqual([CODES[0], CODES[1]]);
        room = Infinity;
        enqueueScannedBarcode(CODES[2]);
        expect(storedQueue()).toEqual([CODES[1], CODES[2]]);
    });

    it('«📥 បញ្ចូល» ➜ មិនបញ្ចូលអ្វី ជួរនៅដដែល ហើយប្រាប់មូលហេតុពិត', async () => {
        enqueueScannedBarcodes(CODES.slice(0, 2)); await found(2);
        fill(); toasts.length = 0;
        const before = JSON.stringify(memory.get(''));
        await importScanQueue();
        expect([toasts, scanQueueState.rows.map(row => row.state), JSON.stringify(memory.get(''))]).toEqual([[FULL], ['found', 'found'], before]);
        room = Infinity; toasts.length = 0;
        await importScanQueue();
        expect([scanQueueState.rows, toasts]).toEqual([[], ['✅ បញ្ចូល 2 កញ្ចប់']]);
    });

    it('ភស្តុតាងស្កេនត្រូវបដិសេធកណ្តាលទី ➜ សារមិនបន្ទោសបណ្ដាញ', async () => {
        enqueueScannedBarcodes(CODES.slice(0, 2)); await found(2);
        toasts.length = 0;
        write.mockImplementation((key: string, value: string) => { if (key.startsWith('zoew_scan_evidence_')) throw new DOMException('full', 'QuotaExceededError'); keep(key, value); });
        await importScanQueue();
        expect(toasts).toHaveLength(1);
        expect(toasts[0]).toContain('⏸️ មិនទាន់បញ្ចូល 2 — ⚠️ មិនអាចរក្សាទុកភស្តុតាងស្កេន');
        expect(toasts[0]).not.toContain('បណ្ដាញ');
    });
});

describe('A972 ៖ កញ្ចប់ក្នុងជួរដែលទូរស័ព្ទផ្សេងបញ្ចូលរួច', () => {
    const elsewhere = (...codes: string[]) => { dataState.scanHistory = codes.map((code, i) => ({ id: 'other_' + i, phone: '099000111', scanDate: '2026-12-26', createdAt: 1, isClosed: false, barcodes: [{ code, cod: 1, dod: 0, isClosed: false }] })) as any; };

    it('សារបញ្ចូលរាប់វាជា «មានរួច» ➜ ចំនួនត្រូវនឹងជួរ', async () => {
        enqueueScannedBarcodes(CODES); await found(3);
        elsewhere(CODES[1]); toasts.length = 0;
        await importScanQueue();
        expect([scanQueueState.rows, toasts]).toEqual([[], ['✅ បញ្ចូល 2 កញ្ចប់ · ℹ️ មានរួច 1']]);
    });

    it('ទាំងអស់មានរួច ➜ ប្រាប់ថាមានរួច មិនមែន «គ្មានកញ្ចប់ដែលរកឃើញ»', async () => {
        enqueueScannedBarcodes(CODES.slice(0, 2)); await found(2);
        elsewhere(CODES[0], CODES[1]); toasts.length = 0;
        await importScanQueue();
        expect([scanQueueState.rows, toasts]).toEqual([[], ['ℹ️ មានរួច 2']]);
        await importScanQueue();
        expect(toasts[1]).toBe('ℹ️ គ្មានកញ្ចប់ដែលរកឃើញត្រូវបញ្ចូលទេ');
    });
});
