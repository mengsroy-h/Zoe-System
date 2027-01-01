/**
 * ⛔ A926 (សំណើម្ចាស់គម្រោង ៖ «បើមានអីត្រូវកែក្នុងឯកសារចាក់សោ សូមកែចុះ») ៖ «➕ បញ្ចូលកញ្ចប់ថ្មី» ក្នុង «📥 បញ្ជីកញ្ចប់ពី ZTO»
 *    ក. សំណួរជាផ្ទាំងរបស់ App ៖ Enter ពីម៉ាស៊ីនស្កេនមិនឆ្លើយ «យល់ព្រម» ជំនួសបុគ្គលិក (`confirm()` ទទួលវា ➜ លុយឡើងភ្លាម)
 *    ខ. JavaScript លែងឈប់ពេលសំណួរបើក ➜ បញ្ជី · កញ្ចប់ · នាឡិកា · ការតភ្ជាប់ដែលប្តូរ ➜ មិនបញ្ចូល ហើយប្រាប់
 *    គ. សារបញ្ចប់ ៖ «✅» តែពេលមានកញ្ចប់បញ្ចូល ឬបិទបាន
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { DB_LISTENER_KEY_HISTORY, dbListenerFailedPaths } from '../../../../ZoeW/src/core/text';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { noteScannerKeyDown, setupHardwareScanner } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { listenModalFocusTrap } from '../../../../ZoeW/src/app/behaviors/modal-focus-trap';
import { startGlobalDismissals } from '../../../../ZoeW/src/app/lifecycle/boot';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { AskModal } from '../../../../ZoeW/src/app/components/modals/AskModal';
import { ZtoListSyncModal } from '../../../../ZoeW/src/app/components/modals/ZtoListSyncModal';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';
import { ASK_CHANGED_TEXT } from '../../../../ZoeW/src/ui/ask';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';

const h = vi.hoisted(() => ({ closed: [] as any[] }));
vi.mock('../../../../ZoeW/src/features/barcode-ops', () => ({ toggleIndividualBarcodeClose: async () => false,
    openEditBarcodePriceModal: () => {}, closeEditBarcodeModal: () => {}, saveEditedBarcodePrice: () => {},
    applyBarcodeCloseChange: async (id: string, code: string) => { h.closed.push([id, code]); return true; }
}));
vi.mock('../../../../ZoeW/src/features/barcode-remove', async (original) => ({ ...(await original<any>()), openViewListModal: () => {}, removeSingleBarcode: async () => 'failed' }));
vi.mock('../../../../ZoeW/src/services/scan-pending', async (orig) => ({
    ...(await orig() as any),
    preparePendingScan: (barcode: string, cod: number, dod: number, stampMs: number) => ({ barcode,
        record: { v: 2, id: 'op-' + barcode, barcode, cod, dod, createdAt: stampMs || Date.now(), scanDate: '2026-10-05' } }),
    notePendingScan: () => {}, finishPendingScan: () => true, releasePendingScan: () => {}, releasePendingScanAfter: () => {},
    warnPendingScans: () => {}, pendingScanIsCurrent: () => true
}));

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const CODES = ['ZTASK70000000001', 'ZTASK70000000002'];
const listRow = (barcode: string, more: any = {}) => ({ barcode, phone: '0960007345', cod: 2.5, dod: 0, at: '2026-10-05 09:00:00', ztoClosed: null, skip: '', ...more });
const shopRow = (code: string, more: any = {}) => ({ id: 'row-' + code, phone: '0960007345', scanDate: '2026-10-05', timestamp: NOW - 86400000,
    barcodes: [{ code, cod: 2.5, dod: 0, createdAt: NOW - 86400000, ...more }] });
const listOf = (rows: any[]) => ({ rows, signedRows: [], from: '2026-10-03', to: '2026-10-06', total: rows.length,
    signedState: 'ok', returned: [], signed: [], palm: false, verifiedAt: NOW, verifiedServerAt: NOW }) as any;
let commits: string[][];
let toasts: string[];
let status: string;
let native: ReturnType<typeof vi.fn>;
let scope: LifecycleScope;
let tick = 900000;
let running = false;
let onLine: ReturnType<typeof vi.spyOn>;

/** រង់ចាំសំណួរ ការសរសេរ និងសារបញ្ចប់ (ម៉ោងក្លែងតែ `Date` ➜ timer ពិត) */
const settle = async () => {
    let quiet = 0;
    for (let i = 0; i < 200 && quiet < 4; i++) {
        await new Promise((r) => setTimeout(r, 5));
        quiet = ztoState.ztoListSyncInFlight && !running ? 0 : quiet + 1;
    }
    step(() => {});
};
const trustClock = (offset: number) => {
    resetServerClock();
    acceptServerClockOffset(offset, { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
    acceptFixtureSession();
    firebaseState.sessionExpiryCheck = 'live';
};
const pressImport = async () => { step(() => byId('ztoListSyncImportBtn')!.click()); await settle(); };
const asked = () => modalIsOpen('askModal');
function key(k: string, gap = 8) {
    tick += gap;
    const target = (document.activeElement || document.body) as HTMLElement;
    const ev = new KeyboardEvent('keydown', { key: k, code: /^\d$/.test(k) ? 'Digit' + k : /^[A-Z]$/.test(k) ? 'Key' + k : k, shiftKey: /^[A-Z]$/.test(k), bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'timeStamp', { value: tick });
    step(() => { target.dispatchEvent(ev); });
    if (!ev.defaultPrevented && k === 'Enter' && target instanceof HTMLButtonElement) step(() => target.click());
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    vi.setSystemTime(new Date(NOW));
    tick += 100000;
    h.closed = [];
    dbListenerFailedPaths.clear();
    firebaseState.dailyWindowFrom = '';
    firebaseState.dailyArchiveState = 'ready';
    onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    running = false;
    commits = [];
    toasts = [];
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { toasts.push(String(message)); return 0; });
    status = 'applied';
    appLocalStore.clear();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    appLocalStore.setItem('zoew_zto_listsync_v1', '1');
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    step(() => {
        uiState.modalDisplay = {}; uiState.modalStack = []; uiState.isModalOpen = false; uiState.toasts = []; uiState.currentAppPage = 'data';
        ztoState.ztoStatusInFlight = false; ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = listOf(CODES.map((code) => listRow(code)));
        dataState.scanHistory = []; dataState.deletedItems = []; dataState.dailyPickupData = {}; viewState.ztoListSyncNote = '';
    });
    firebaseState.authGeneration++;
    const options = { databaseURL: 'https://zto-question-fixture.firebaseio.com' };
    firebaseState.auth = { currentUser: { uid: 'audit-user' }, app: { options } } as any;
    firebaseState.db = { audit: true, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    firebaseState.fb = Object.assign(createScanMemorySdk('audit-token').sdk as any, { __supabase: true,
        commitScanOperations: async (_db: any, items: any[]) => {
            commits.push(items.map((item) => item.code));
            return { ok: true, seq: 1, startSeq: 1, now: NOW, docs: [], results: items.map((item: any) => ({ opId: item.opId, status })) };
        } });
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options as any;
    trustClock(1);
    native = vi.fn(() => true);
    vi.stubGlobal('confirm', native);
    mount(<><ZtoListSyncModal /><AskModal /></>);
    document.querySelectorAll<HTMLElement>('input, button').forEach((el) => { el.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList; });
    scope = createLifecycleScope();
    listenModalFocusTrap(scope);
    setupHardwareScanner();
    startGlobalDismissals(scope);
    step(() => openModalHelper('ztoListSyncModal'));
});

afterEach(() => {
    step(() => { closeModal('askModal'); closeModal('ztoListSyncModal'); ztoState.ztoListSyncResult = null; ztoState.ztoListSyncInFlight = false; });
    scope.dispose();
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    unmount();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    appLocalStore.clear();
});

describe('«➕ បញ្ចូលកញ្ចប់ថ្មី» ៖ បុគ្គលិកជាអ្នកឆ្លើយ', () => {
    it('⛔ ស្កេន + Enter ពេលសំណួរបើក ➜ មិនបញ្ចូល · ចុចប៊ូតុង ➜ បញ្ចូល', async () => {
        await pressImport();
        expect(asked()).toBe(true);
        expect(uiState.askQuestion!.text).toContain('បញ្ចូល 2 កញ្ចប់ថ្មី');
        for (const c of '775500112233') key(c);
        key('Enter');
        await settle();
        expect(commits).toEqual([]);
        expect(asked()).toBe(true);
        expect(native).not.toHaveBeenCalled();
        step(() => byId('askYesBtn')!.click());
        await settle();
        expect(commits).toEqual([CODES]);
        expect(asked()).toBe(false);
        expect(modalIsOpen('ztoListSyncModal')).toBe(true);
    });

    it('⛔ «ត្រឡប់ក្រោយ» ឬ Escape ➜ មិនបញ្ចូល ហើយបញ្ជីនៅដដែល', async () => {
        const list = ztoState.ztoListSyncResult;
        await pressImport();
        step(() => byId('askCancelBtn')!.click());
        await settle();
        await pressImport();
        key('Escape', 900);
        await settle();
        expect(commits).toEqual([]);
        expect(asked()).toBe(false);
        expect(ztoState.ztoListSyncResult).toBe(list);
        expect(ztoState.ztoListSyncInFlight).toBe(false);
        expect(toasts).toEqual([]);
    });

    for (const [name, change] of [
        ['កញ្ចប់ក្នុងបញ្ជីត្រូវយក និងសម្អាតចេញរួច', () => { dataState.dailyPickupData = { '2026-10-05': { pickedUpBarcodes: { [CODES[0]]: 1 } } } as any; }],
        ['បញ្ជីថ្មីមកជំនួស', () => { ztoState.ztoListSyncResult = listOf(CODES.map((code) => listRow(code))); }],
        ['ការបញ្ចូលផ្សេងកំពុងរត់', () => { running = true; ztoState.ztoListSyncInFlight = true; }],
        ['នាឡិកាប្តូរ', () => { trustClock(2); }],
        ['ការតភ្ជាប់ដាច់ ➜ ទិន្នន័យចាស់', () => { dbListenerFailedPaths.add(DB_LISTENER_KEY_HISTORY); }],
        ['ការកំណត់ ZTO ប្តូរ', () => { ztoState.ztoSessionGeneration++; }],
        ['ថ្ងៃចាស់មិនទាន់ទាញមកវិញ', () => { firebaseState.dailyWindowFrom = '2026-10-01'; firebaseState.dailyArchiveState = 'idle'; }]
    ] as [string, () => void][]) {
        it('⛔ ' + name + ' ពេលសំណួរបើក ➜ មិនបញ្ចូល ហើយប្រាប់', async () => {
            await pressImport();
            step(change);
            step(() => byId('askYesBtn')!.click());
            await settle();
            expect(commits).toEqual([]);
            expect(toasts).toEqual([ASK_CHANGED_TEXT]);
        });
    }

    it('កញ្ចប់ដែលមិនពាក់ព័ន្ធមកដល់ពេលសំណួរបើក ➜ បញ្ចូលធម្មតា', async () => {
        await pressImport();
        step(() => { dataState.scanHistory = [shopRow('OTHER7000000001')]; });
        step(() => byId('askYesBtn')!.click());
        await settle();
        expect(commits).toEqual([CODES]);
    });

    it('⛔ ឧបករណ៍ផ្សេងស្កេនកញ្ចប់ក្នុងបញ្ជីពេលសំណួរបើក ➜ បញ្ចូលតែកញ្ចប់ដែលនៅសល់ ហើយរាប់វាជា «ស្ទួន»', async () => {
        await pressImport();
        step(() => { dataState.scanHistory = [shopRow(CODES[0])]; });
        step(() => byId('askYesBtn')!.click());
        await settle();
        expect(commits).toEqual([[CODES[1]]]);
        expect(toasts.at(-1)!.split(' · 📅')[0]).toBe('✅ បញ្ចូល 1 កញ្ចប់ · ♻️ ស្ទួន 1');
    });

    it('⛔ សំណួរបិទតាម ZTO ៖ ប៊ូតុងថា «បិទ» · កញ្ចប់ដែលឧបករណ៍ផ្សេងបិទរួច ➜ មិនបិទម្តងទៀត', async () => {
        const list = () => listOf([listRow(CODES[0], { ztoClosed: true })]);
        step(() => { dataState.scanHistory = [shopRow(CODES[0])]; ztoState.ztoListSyncResult = list(); });
        await pressImport();
        expect(uiState.askQuestion!.text).toContain('បិទ 1 កញ្ចប់ក្នុង ZoeW');
        expect(byId('askYesBtn')!.textContent).toContain('បិទ');
        step(() => { dataState.scanHistory = [shopRow(CODES[0], { isClosed: true, closedAt: NOW })]; });
        step(() => byId('askYesBtn')!.click());
        await settle();
        expect(h.closed).toEqual([]);
        expect(toasts[0]).toBe('ℹ️ បញ្ចូល 0 កញ្ចប់');
        toasts = [];
        step(() => { dataState.scanHistory = [shopRow(CODES[0])]; ztoState.ztoListSyncResult = list(); });
        await pressImport();
        step(() => byId('askYesBtn')!.click());
        await settle();
        expect(h.closed).toEqual([['row-' + CODES[0], CODES[0]]]);
        expect(toasts[0]).toBe('✅ បញ្ចូល 0 កញ្ចប់ · 🔒 បិទតាម ZTO 1');
    });
});

describe('សារបញ្ចប់ ៖ «✅» តែពេលមានអ្វីបានធ្វើ', () => {
    for (const [name, closed, text] of [
        ['កញ្ចប់ថ្មី', false, '⚠️ បញ្ចូល 0 កញ្ចប់ · ⏸️ មិនទាន់បញ្ចូល 2 (បណ្តាញមិនឆ្លើយ ➜ ឈប់)'],
        ['ការបិទតាម ZTO', true, '⚠️ បញ្ចូល 0 កញ្ចប់ · ⏸️ មិនទាន់បិទ 2 (បណ្តាញមិនឆ្លើយ ➜ ឈប់)']
    ] as [string, boolean, string][]) {
        it('⛔ អ៊ីនធឺណិតដាច់មុនចុចយល់ព្រម ៖ ' + name + ' ➜ ⚠️ ហើយបញ្ជីនៅដដែល', async () => {
            if (closed) step(() => {
                dataState.scanHistory = CODES.map((code) => shopRow(code));
                ztoState.ztoListSyncResult = listOf(CODES.map((code) => listRow(code, { ztoClosed: true })));
            });
            const list = ztoState.ztoListSyncResult;
            await pressImport();
            onLine.mockReturnValue(false);
            step(() => byId('askYesBtn')!.click());
            await settle();
            expect(commits).toEqual([]);
            expect(h.closed).toEqual([]);
            expect(toasts.at(-1)).toBe(text);
            expect(ztoState.ztoListSyncResult).toBe(list);
        });
    }

    for (const [answer, text] of [
        ['applied', '✅ បញ្ចូល 2 កញ្ចប់'], ['taken', 'ℹ️ បញ្ចូល 0 កញ្ចប់ · ♻️ ស្ទួន 2'],
        ['in_progress', '⏳ បញ្ចូល 0 កញ្ចប់ · ⏳ កំពុងរក្សាទុក 2'], ['busy', '⚠️ បញ្ចូល 0 កញ្ចប់ · ⚠️ បរាជ័យ 2']
    ]) {
        it('⛔ Server ឆ្លើយ ' + answer + ' ➜ ' + text.slice(0, 2), async () => {
            status = answer;
            await pressImport();
            step(() => byId('askYesBtn')?.click());
            await settle();
            expect(commits).toEqual([CODES]);
            expect(toasts.at(-1)!.split(' · 📅')[0]).toBe(text);
            expect(viewState.ztoListSyncNote.startsWith(text)).toBe(true);
        });
    }
});
