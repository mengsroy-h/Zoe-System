/**
 * ⛔ A814 ៖ ផ្ទាំងសួរ `confirm()` របស់ browser ទទួល Enter ពីម៉ាស៊ីនស្កេនជា «យល់ព្រម» ➜ ស្កេនពេលផ្ទាំង «បិទ/លុប» បើក ➜ កញ្ចប់ត្រូវបិទ ឬលុប
 *    (វាស់លើ Chromium និង Firefox ពិតដោយគ្រាប់ចុចកម្រិតអេក្រង់)។ ផ្ទាំង `askModal` របស់ App ត្រូវ ៖
 *    ក. ការស្កេន (Enter · Tab · ពីរដង · ផ្អាក) មិនឆ្លើយ «យល់ព្រម» · Enter របស់មនុស្សលើផ្ទាំងដែលទើបបើក = «ត្រឡប់ក្រោយ»
 *    ខ. ចុចប៊ូតុង ➜ ធ្វើ · «ត្រឡប់ក្រោយ» · Escape · ចុចក្រៅ · ចាកចេញពីគណនី ➜ មិនធ្វើ
 *    គ. ទិន្នន័យ ឬហាងប្តូរពេលផ្ទាំងបើក ➜ មិនធ្វើ ហើយប្រាប់ (`confirm()` ចាស់បង្អាក់ JavaScript ➜ ករណីនេះថ្មី)
 *    ង. កន្លែងដែលសួរទាំង ៧ ៖ ធ្វើតែពេលយល់ព្រម ហើយទិន្នន័យនៅដដែល
 *    ច. A870 ៖ សំណួរបិទ/លុបជួរ ប្រាប់លេខទូរស័ព្ទ និងចំនួនកញ្ចប់ · កញ្ចប់ដែលឧបករណ៍ផ្សេងស្កេនចូលជួរពេលផ្ទាំងបើក មិនត្រូវបិទ/លុបជាមួយ (អតិថិជនយក ៣ ➜ កញ្ចប់ទី ៤ ដែលទើបចូលនៅក្នុងហាង)
 *    ឃ. ផ្ទាំងមិនទាន់ mount ➜ `confirm()` ដដែល (សកម្មភាពមិនគាំង) · ទិន្នន័យនៅតែផ្ទៀងម្តងទៀតក្រោយយល់ព្រម
 *    ឆ. A935 ៖ បិទការចូលដោយក្រយៅដៃ · ជំនួសកូនសោឧបករណ៍ · កែស្ថិតិខែចាស់ · លុបឈ្មោះទូរស័ព្ទ សួរក្នុង App ដូចគ្នា ·
 *       កូដ App គ្មាន `confirm()` ថ្មី (បញ្ជីកន្លែងដែលអនុញ្ញាតជាប់សោ)
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { dataState, firebaseState, scanState, securityState, sheetImportState, uiState } from '../../../../ZoeW/src/core/state';
import { MODAL_IDS, modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { SCANNER_SUFFIX_GAP_MS, setupHardwareScanner, noteScannerKeyDown } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { listenModalFocusTrap } from '../../../../ZoeW/src/app/behaviors/modal-focus-trap';
import { startGlobalDismissals } from '../../../../ZoeW/src/app/lifecycle/boot';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { ActivationModal } from '../../../../ZoeW/src/app/components/modals/ActivationModal';
import { AskModal } from '../../../../ZoeW/src/app/components/modals/AskModal';
import { ManualAdjustModal } from '../../../../ZoeW/src/app/components/modals/ManualAdjustModal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { ASK_CHANGED_TEXT, askInApp } from '../../../../ZoeW/src/ui/ask';
import { closeModal, dismissPhoneModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import * as clock_ from '../../../../ZoeW/src/core/clock';
import * as exportView from '../../../../ZoeW/src/features/export';
import * as dateFilter from '../../../../ZoeW/src/domain/date-filter';
import * as sessionRules from '../../../../ZoeW/src/core/session-verification';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { TRASH_FINAL_CONFIRM_NOTE } from '../../../../ZoeW/src/core/text';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { BIOMETRIC_STORAGE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { toggleBiometricUnlock } from '../../../../ZoeW/src/features/biometric';
import { clearSeatEnrollment, repairSeatEnrollmentIdentity } from '../../../../ZoeW/src/features/license';
import * as shopDevice from '../../../../ZoeW/src/features/shop-device';
import { openManualAdjustModal, renameShopDevice, submitManualAdjustment } from '../../../../ZoeW/src/features/stats-modals';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { plainSource } from './helpers/plain-source';
import { toggleIndividualBarcodeClose } from '../../../../ZoeW/src/features/barcode-ops';
import { clearHistory } from '../../../../ZoeW/src/features/clear-history';
import { deleteSingleItem, toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { clearScanQueue, enqueueScannedBarcodes, resetScanQueue, scanQueueState } from '../../../../ZoeW/src/features/scan-queue';
import { discardPendingWrites } from '../../../../ZoeW/src/features/pending-writes';
import { clearSheetImportSession, runSheetImport, runSheetImportClear } from '../../../../ZoeW/src/features/sheet-import';
import * as connectionFlow from '../../../../ZoeW/src/services/connection-flow';
import { emptySheetImportView } from '../../../../ZoeW/src/features/sheet-import-view';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';
import { resetPickupStats } from '../../../../ZoeW/src/features/pickup-reset-flow';

const CODE = 'SPXKH071234567';
let clock = 500000;
let toasts: string[];
let scope: LifecycleScope;
let trigger: HTMLButtonElement;
let native: ReturnType<typeof vi.fn>;

function press(k: string, init: Partial<KeyboardEventInit> = {}) {
    const target = (document.activeElement || document.body) as HTMLElement;
    const code = /^[0-9]$/.test(k) ? 'Digit' + k : (/^[A-Za-z]$/.test(k) ? 'Key' + k.toUpperCase() : k);
    const ev = new KeyboardEvent('keydown', Object.assign({ key: k, code, bubbles: true, cancelable: true }, init));
    Object.defineProperty(ev, 'timeStamp', { value: clock });
    step(() => { target.dispatchEvent(ev); });
    if (!ev.defaultPrevented && k === 'Enter' && target instanceof HTMLButtonElement) step(() => target.click());
    return ev;
}
function wait(ms: number) { clock += ms; vi.advanceTimersByTime(ms); }
function scan(suffix = 'Enter', pauseAt = -1) {
    [...CODE].forEach((c, i) => {
        if (/[A-Z]/.test(c)) press('Shift', { shiftKey: true });
        press(c, { shiftKey: /[A-Z]/.test(c) });
        wait(i === pauseAt ? 100 : 8);
    });
    return suffix ? press(suffix) : null;
}
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); step(() => {}); };

/** ផ្ទាំងសួរ + អ្វីដែលវាឆ្លើយ (`undefined` = នៅរង់ចាំ) */
function ask(stillHolds: () => boolean = () => true) {
    const out: { answer?: boolean } = {};
    step(() => { void askInApp('តើអ្នកពិតជាចង់លុបទិន្នន័យនេះមែនទេ?', '🗑️ លុប', stillHolds).then((yes) => { out.answer = yes; }); });
    return out;
}

beforeEach(() => {
    vi.useFakeTimers();
    clock += 100000;
    toasts = [];
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { toasts.push(String(message)); return 0; });
    native = vi.fn(() => true);
    vi.stubGlobal('confirm', native);
    step(() => {
        uiState.modalDisplay = {}; uiState.modalStack = []; uiState.isModalOpen = false; uiState.drawerOpen = false; uiState.notifyDrawerOpen = false;
        uiState.moreMenuOpen = false; uiState.currentAppPage = 'data'; uiState.entryScanMode = 'parcel'; securityState.appIsLocked = false;
    });
    mount(<><PhoneModal /><AskModal /></>);
    document.querySelectorAll<HTMLElement>('input, button').forEach((el) => { el.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList; });
    trigger = document.createElement('button');
    document.body.append(trigger);
    trigger.focus();
    scope = createLifecycleScope();
    listenModalFocusTrap(scope);
    setupHardwareScanner();
    startGlobalDismissals(scope);
});

afterEach(() => {
    step(() => { closeModal('askModal'); closeModal('phoneModal'); });
    scope.dispose();
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    trigger.remove();
    unmount();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('ការស្កេនមិនឆ្លើយជំនួសមនុស្ស', () => {
    for (const [name, run] of [
        ['Enter', () => scan('Enter')], ['Tab', () => scan('Tab')], ['Enter ពីរដង', () => { scan('Enter'); wait(4); press('Enter'); }],
        ['ផ្អាកកណ្តាលកូដ', () => scan('Enter', 5)], ['ផ្អាកមុនតួចុងក្រោយ', () => scan('Enter', CODE.length - 2)], ['គ្មាន Enter/Tab', () => scan('')],
        ['Enter មកយឺត', () => { scan(''); wait(SCANNER_SUFFIX_GAP_MS + 200); press('Enter'); }]
    ] as [string, () => void][]) {
        it('⛔ ' + name + ' ➜ មិនយល់ព្រម', async () => {
            const out = ask();
            expect(modalIsOpen('askModal')).toBe(true);
            run();
            wait(2000);
            await settle();
            expect(out.answer).not.toBe(true);
            expect(native).not.toHaveBeenCalled();
        });
    }

    it('⛔ ស្កេនពេញ + Enter ➜ ផ្ទាំងនៅបើក · Barcode ត្រូវប្រាប់', async () => {
        const out = ask();
        scan('Enter');
        await settle();
        expect(out.answer).toBeUndefined();
        expect(modalIsOpen('askModal')).toBe(true);
        expect(toasts.some((t) => t.includes(CODE))).toBe(true);
    });

    it('⛔ បោះបង់កញ្ចប់ ៖ ស្កេនកញ្ចប់បន្ទាប់ពេលផ្ទាំងសួរបើក ➜ កញ្ចប់ដំបូងនៅដដែល', async () => {
        step(() => { uiState.currentAppPage = 'entry'; openModalHelper('phoneModal'); scanState.pendingBarcode = '771009988776'; });
        step(() => { void dismissPhoneModal(); });
        expect(modalIsOpen('askModal')).toBe(true);
        scan('Enter');
        await settle();
        expect(modalIsOpen('phoneModal')).toBe(true);
        expect(scanState.pendingBarcode).toBe('771009988776');
        expect(native).not.toHaveBeenCalled();
    });
});

describe('ចម្លើយរបស់មនុស្ស', () => {
    it('ចុចប៊ូតុងលុប ➜ យល់ព្រមម្តង · អត្ថបទ និងប៊ូតុងត្រូវ', async () => {
        const out = ask();
        expect(byId('askModal').textContent).toContain('តើអ្នកពិតជាចង់លុបទិន្នន័យនេះមែនទេ?');
        expect(byId('askYesBtn').textContent).toBe('🗑️ លុប');
        step(() => byId('askYesBtn').click());
        await settle();
        expect(out.answer).toBe(true);
        expect(modalIsOpen('askModal')).toBe(false);
        expect(toasts).toEqual([]);
    });

    it('⛔ Enter ភ្លាម ➜ «ត្រឡប់ក្រោយ» (ប៊ូតុងនោះ focus) · focus ត្រឡប់ទៅប៊ូតុងដើម', async () => {
        const out = ask();
        expect(document.activeElement).toBe(byId('askCancelBtn'));
        press('Enter');
        await settle();
        expect(out.answer).toBe(false);
        expect(document.activeElement).toBe(trigger);
    });

    for (const [name, close] of [
        ['Escape', () => press('Escape')], ['ចុចក្រៅផ្ទាំង', () => step(() => byId('askModal').click())],
        ['ចាកចេញពីគណនី (បិទផ្ទាំងទាំងអស់)', () => step(() => MODAL_IDS.forEach((id) => closeModal(id)))]
    ] as [string, () => void][]) {
        it(name + ' ➜ មិនធ្វើ', async () => {
            const out = ask();
            close();
            await settle();
            expect(out.answer).toBe(false);
            expect(modalIsOpen('askModal')).toBe(false);
        });
    }

    it('សួរម្តងទៀតពេលផ្ទាំងនៅបើក ➜ សំណួរទី ២ មិនធ្វើ · សំណួរទី ១ នៅដដែល', async () => {
        const first = ask();
        const second = ask();
        await settle();
        expect(second.answer).toBe(false);
        expect(first.answer).toBeUndefined();
        step(() => byId('askYesBtn').click());
        await settle();
        expect(first.answer).toBe(true);
    });
});

describe('ទិន្នន័យប្តូរពេលផ្ទាំងបើក', () => {
    it('⛔ លក្ខខណ្ឌលែងពិត ➜ មិនធ្វើ · ប្រាប់', async () => {
        let holds = true;
        const out = ask(() => holds);
        holds = false;
        step(() => byId('askYesBtn').click());
        await settle();
        expect(out.answer).toBe(false);
        expect(toasts).toEqual([ASK_CHANGED_TEXT]);
    });

    it('⛔ ប្តូរហាង ឬគណនី ➜ មិនធ្វើ', async () => {
        for (const change of [() => { firebaseState.authGeneration++; }, () => { firebaseState.db = { other: true } as never; }]) {
            const db = firebaseState.db;
            const out = ask();
            step(change);
            step(() => byId('askYesBtn').click());
            await settle();
            expect(out.answer).toBe(false);
            step(() => { firebaseState.db = db; });
        }
    });
});

it('ផ្ទាំងមិនទាន់ mount ➜ ប្រើ `confirm()` របស់ browser', async () => {
    unmount();
    native.mockReturnValueOnce(false);
    await expect(askInApp('?', 'បាទ', () => true)).resolves.toBe(false);
    await expect(askInApp('?', 'បាទ', () => true)).resolves.toBe(true);
    expect(toasts).toEqual([]);
    await expect(askInApp('?', 'បាទ', () => false), 'ទិន្នន័យប្តូរ ➜ មិនធ្វើ').resolves.toBe(false);
    expect(toasts).toEqual([ASK_CHANGED_TEXT]);
    expect(native).toHaveBeenCalledTimes(3);
    mount(<><PhoneModal /><AskModal /></>);
});

/** ⛔ រាល់កន្លែងដែលសួរ ៖ ទិន្នន័យដដែល ➜ ធ្វើ · ប្តូរពេលផ្ទាំងបើក ➜ មិនធ្វើ · មិនយល់ព្រម ➜ មិនធ្វើ */
describe('កន្លែងដែលសួរទាំង ៧', () => {
    const today = getFormattedDate();
    const row = () => ({ id: 'row_1', scanDate: today, phone: '081000101', isClosed: false, createdAt: 1, barcodes: [{ code: 'A1', isClosed: false, cod: 1, dod: 0 }, { code: 'A2', isClosed: false, cod: 0, dod: 2 }] }) as any;
    const joined = () => { const r = row(); r.barcodes.push({ code: 'A3', isClosed: false, cod: 9, dod: 0 }); return r; };
    const signedRow = () => { const r = row(); r.barcodes[1].ztoSignedAt = Date.now(); return r; };
    const day = (n: number) => ({ packagesPickedUp: n, countedPickups: { A1: true } }) as any;
    let live: any;

    beforeEach(() => {
        live = row();
        vi.spyOn(clock_, 'captureClockOperation').mockReturnValue({ current: () => true });
        vi.spyOn(exportView, 'pickupStatsAreMeasurable').mockReturnValue(true);
        vi.spyOn(dateFilter, 'getFilteredDataByDate').mockImplementation(() => dataState.scanHistory as any);
        vi.spyOn(sessionRules, 'sessionUserActionAllowed').mockReturnValue(true);
        step(() => {
            firebaseState.db = null as never; firebaseState.fb = null as never;
            uiState.currentFilterMode = 'today';
            dataState.clearHistoryInFlight = false; dataState.pickupResetInFlight = false;
            dataState.dailyPickupData = { [today]: day(3) } as any;
            dataState.scanHistory = [live, { ...row(), id: 'row_2', barcodes: [{ code: 'B1', isClosed: false }] }];
            resetScanQueue();
            enqueueScannedBarcodes(['Q1000000001', 'Q1000000002']);
        });
        toasts.length = 0;
    });
    afterEach(() => { step(() => { resetScanQueue(); dataState.scanHistory = []; dataState.dailyPickupData = {}; dataState.pickupResetInFlight = false; dataState.clearHistoryInFlight = false; }); });

    const sites: { name: string; go: () => unknown; done: () => boolean; changes: [string, () => void][] }[] = [
        { name: 'បិទជួរ', go: () => toggleCloseStatus('row_1'), done: () => toasts.some((t) => t.includes('ស្ថានភាពបញ្ជីមិនត្រូវបានផ្លាស់ប្តូរ')),
            changes: [['ឧបករណ៍ផ្សេងបិទហើយ', () => { dataState.scanHistory = [{ ...row(), isClosed: true }]; }], ['ជួរត្រូវលុប', () => { dataState.scanHistory = []; }],
                ['ជួរកំពុងផ្ទៀងប្រាក់', () => { dataState.scanHistory = [{ ...row(), pricePending: { phase: 'prepared' } }]; }], ['កញ្ចប់ថ្មីចូលជួរនេះ', () => { dataState.scanHistory = [joined()]; }]] },
        { name: 'បិទ Barcode', go: () => toggleIndividualBarcodeClose('row_1', 'A1'), done: () => toasts.some((t) => t.includes('ស្ថានភាព Barcode (A1)')),
            changes: [['ឧបករណ៍ផ្សេងបិទហើយ', () => { const r = row(); r.barcodes[0].isClosed = true; dataState.scanHistory = [r]; }], ['Barcode ត្រូវដក', () => { const r = row(); r.barcodes.shift(); dataState.scanHistory = [r]; }]] },
        { name: 'លុបជួរ', go: () => deleteSingleItem('row_1'), done: () => toasts.some((t) => t.includes('ការលុបមិនបានបញ្ចប់ទេ')),
            changes: [['ជួរត្រូវលុប', () => { dataState.scanHistory = []; }], ['លុបនេះលែងស្តារបាន', () => { dataState.scanHistory = [{ ...row(), restoreBlocked: true }]; }],
                ['កញ្ចប់ថ្មីចូលជួរនេះ', () => { dataState.scanHistory = [joined()]; }], ['ZTO ប្រាប់ថា Sign រួច', () => { dataState.scanHistory = [signedRow()]; }]] },
        { name: 'លុបតាមតម្រង', go: () => clearHistory(), done: () => toasts.some((t) => t.includes('មិនអាចលុបប្រវត្តិបានទេ')),
            changes: [['កំពុងលុបរួចហើយ', () => { dataState.clearHistoryInFlight = true; }], ['លុបនេះលែងស្តារបាន', () => { dataState.scanHistory = [{ ...row(), restoreBlocked: true }]; }],
                ['កញ្ចប់ថ្មីចូលជួរដែលសួរ', () => { dataState.scanHistory = [joined()]; }], ['ZTO ប្រាប់ថា Sign រួច', () => { dataState.scanHistory = [signedRow()]; }]] },
        { name: 'លុបជួរស្កេន', go: () => clearScanQueue(), done: () => scanQueueState.rows.length === 0,
            changes: [['ស្កេនថ្មីចូលជួរ', () => { enqueueScannedBarcodes(['Q1000000003']); }], ['ចំនួនដដែល តែលេខផ្សេង', () => { resetScanQueue(); enqueueScannedBarcodes(['Q1000000001', 'Q1000000004']); }]] },
        { name: 'Reset ចំនួនយករួច', go: () => resetPickupStats(), done: () => toasts.some((t) => t.includes('មិនអាច Reset បានទេ')),
            changes: [['ឧបករណ៍ផ្សេងថែមការយក', () => { dataState.dailyPickupData = { [today]: day(4) } as any; }], ['កំពុង Reset', () => { dataState.pickupResetInFlight = true; }]] },
        { name: 'បោះបង់កញ្ចប់', go: () => { step(() => { openModalHelper('phoneModal'); scanState.pendingBarcode = 'P1'; }); return dismissPhoneModal(); }, done: () => !modalIsOpen('phoneModal'),
            changes: [['កញ្ចប់ផ្សេងចូលជំនួស', () => { scanState.pendingBarcode = 'P2'; }]] }
    ];
    const start = async (site: (typeof sites)[number]) => { step(() => { void Promise.resolve(site.go()).catch((e) => { toasts.push('threw ' + e); }); }); await settle(); };

    for (const site of sites) {
        it(site.name + ' ➜ ចុចយល់ព្រម ➜ ធ្វើ', async () => {
            await start(site);
            expect(modalIsOpen('askModal')).toBe(true);
            expect(site.done()).toBe(false);
            step(() => byId('askYesBtn').click());
            await settle();
            expect(toasts).not.toContain(ASK_CHANGED_TEXT);
            expect(site.done()).toBe(true);
            expect(native).not.toHaveBeenCalled();
        });
        it('⛔ ' + site.name + ' ➜ ស្កេន ឬត្រឡប់ក្រោយ ➜ មិនធ្វើ', async () => {
            await start(site);
            scan('Enter');
            await settle();
            expect(modalIsOpen('askModal')).toBe(true);
            step(() => byId('askCancelBtn').click());
            await settle();
            expect(site.done()).toBe(false);
        });
        for (const [why, change] of site.changes) {
            it('⛔ ' + site.name + ' ៖ ' + why + ' ពេលផ្ទាំងបើក ➜ មិនធ្វើ', async () => {
                await start(site);
                step(change);
                step(() => byId('askYesBtn').click());
                await settle();
                expect(toasts).toEqual([ASK_CHANGED_TEXT]);
                expect(site.done()).toBe(false);
            });
        }
    }

    for (const site of sites.slice(0, 4).filter((x) => x.name !== 'បិទ Barcode')) {
        it(site.name + ' ៖ កញ្ចប់មួយចេញពីជួរ ឬជួរថ្មីចូលបញ្ជីពេលផ្ទាំងបើក ➜ នៅធ្វើតាមការយល់ព្រម', async () => {
            await start(site);
            step(() => { const r = row(); r.barcodes.pop(); dataState.scanHistory = [r, { ...row(), id: 'row_9', barcodes: [{ code: 'Z9', isClosed: false }] }]; });
            step(() => byId('askYesBtn').click());
            await settle();
            expect(toasts).not.toContain(ASK_CHANGED_TEXT);
            expect(site.done()).toBe(true);
        });
    }

    it('⛔ សំណួរបិទ · បើក · លុបជួរ ប្រាប់លេខទូរស័ព្ទ និងចំនួនកញ្ចប់ដែលត្រូវធ្វើ', async () => {
        const closed = row();
        closed.isClosed = true;
        closed.barcodes.forEach((b: any) => { b.isClosed = true; });
        const half = row();
        half.barcodes[0].isClosed = true;
        const nameless = { ...row(), phone: 'គ្មានលេខ' };
        const old = { ...row(), barcodes: undefined, count: 3 };
        for (const [item, go, verb, phone, count] of [
            [row(), () => toggleCloseStatus('row_1'), 'បិទ', '081000101', 2], [half, () => toggleCloseStatus('row_1'), 'បិទ', '081000101', 1], [closed, () => toggleCloseStatus('row_1'), 'បើក', '081000101', 2],
            [nameless, () => toggleCloseStatus('row_1'), 'បិទ', 'គ្មានលេខ', 2], [old, () => toggleCloseStatus('row_1'), 'បិទ', '081000101', 3],
            [half, () => deleteSingleItem('row_1'), 'លុប', '081000101', 2], [nameless, () => deleteSingleItem('row_1'), 'លុប', 'គ្មានលេខ', 2]
        ] as [any, () => unknown, string, string, number][]) {
            step(() => { dataState.scanHistory = [item]; });
            step(() => { void go(); });
            await settle();
            const text = byId('askModal').querySelector('p')!.textContent!;
            expect(text).toContain(verb);
            expect(text).toContain('«' + phone + '»');
            expect(text).toContain('(' + count + ' កញ្ចប់)');
            expect(['បិទ', 'បើក', 'លុប'].filter((word) => byId('askYesBtn').textContent!.includes(word))).toEqual([verb]);
            step(() => byId('askCancelBtn').click());
            await settle();
        }
    });

    it.each([['លុបជួរ', () => deleteSingleItem('row_1')], ['លុបតាមតម្រង', () => clearHistory()]] as [string, () => unknown][])(
        '⛔ %s ៖ មានកញ្ចប់ Sign រួច ➜ សំណួរប្រាប់មុនថាស្តារវិញមិនបាន · មិនទាន់ Sign ➜ មិនប្រាប់', async (_name, go) => {
            for (const signed of [false, true, false]) {
                step(() => { dataState.scanHistory = [signed ? signedRow() : row()]; });
                step(() => { void go(); });
                await settle();
                expect(modalIsOpen('askModal')).toBe(true);
                expect(byId('askModal').textContent!.includes(TRASH_FINAL_CONFIRM_NOTE.trim()), String(signed)).toBe(signed);
                step(() => byId('askCancelBtn').click());
                await settle();
                expect(modalIsOpen('askModal')).toBe(false);
            }
        });

    it('focus នៅវាលអត្ថបទ ➜ «ត្រឡប់ក្រោយ» មិនបើក keyboard លើទូរសព្ទ/iPad', async () => {
        const input = document.createElement('input');
        document.body.append(input);
        for (const touch of [true, false]) {
            const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(touch ? 'Mozilla/5.0 (Linux; Android 14) Mobile' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
            input.focus();
            ask();
            step(() => byId('askCancelBtn').click());
            await settle();
            expect(document.activeElement === input, touch ? 'touch' : 'desktop').toBe(!touch);
            agent.mockRestore();
            input.blur();
        }
        input.remove();
    });
});

/** ⛔ A858 ៖ សកម្មភាពដែលលុបអចិន្ត្រៃយ៍ (Sheet ទាំងមូល · ការសរសេររង់ចាំ) សួរក្នុង App ដូចគ្នា ➜ Enter របស់ម៉ាស៊ីនស្កេនមិនលុប។ */
describe('កន្លែងដែលលុបអចិន្ត្រៃយ៍', () => {
    let calls: string[];
    let discarded: number;
    const table = () => [['Barcode', 'DOD', 'COD'], ['A001', 0, 2.5]];

    beforeEach(() => {
        calls = [];
        discarded = 0;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => { calls.push(JSON.parse(String(init.body)).action); throw new TypeError('offline'); }));
        vi.spyOn(connectionFlow, 'connectionFlowSnapshot').mockReturnValue({ phase: 'blocked' } as never);
        step(() => {
            clearSheetImportSession();
            Object.assign(sheetImportState, { sheetImportUrl: 'https://script.google.com/macros/s/LAB/exec', sheetImportPassword: 'pw', sheetImportSheetRows: table() });
            uiState.sheetImportView = emptySheetImportView();
            for (const [field, index] of Object.entries({ Barcode: 0, Dod: 1, Cod: 2, Phone: -1 })) uiState.sheetImportView.mapping['siMap' + field] = { options: [], value: String(index) };
            for (const id of ['siModeSel', 'siHeaderRowInput', 'siFileInput'] as const) refTo(id)(document.createElement('input'));
            setFieldValue('siModeSel', 'replace');
            firebaseState.db = {} as never;
            firebaseState.fb = { discardPendingWrites: async () => { discarded++; return { count: 1, paths: [] }; }, retryWriteRecovery: async () => {} } as never;
        });
        toasts.length = 0;
    });
    afterEach(() => { step(() => { clearSheetImportSession(); for (const id of ['siModeSel', 'siHeaderRowInput', 'siFileInput'] as const) refTo(id)(null); firebaseState.db = null as never; firebaseState.fb = null as never; }); });

    const sites: { name: string; go: () => unknown; done: () => boolean; changes: [string, () => void][] }[] = [
        { name: 'សម្អាត Sheet ទាំងមូល', go: () => runSheetImportClear(), done: () => calls.length > 0,
            changes: [['ប្តូរ Sheet គោលដៅ', () => { sheetImportState.sheetImportUrl = 'https://script.google.com/macros/s/OTHER/exec'; }], ['ការនាំចូលកំពុងដើរ', () => { sheetImportState.sheetImportBusy = true; }]] },
        { name: 'ជំនួស Sheet ទាំងមូល', go: () => runSheetImport(), done: () => calls.length > 0,
            changes: [['ឯកសារផ្សេងចូលជំនួស', () => { sheetImportState.sheetImportSheetRows = table(); }], ['ប្តូររបៀបនាំចូល', () => { setFieldValue('siModeSel', 'upsert'); }],
                ['ប្តូរការផ្គូផ្គង', () => { uiState.sheetImportView = { ...uiState.sheetImportView, mapping: { ...uiState.sheetImportView.mapping, siMapCod: { options: [], value: '-1' } } }; }]] },
        { name: 'លុបការសរសេររង់ចាំ', go: () => discardPendingWrites(), done: () => discarded > 0,
            changes: [['ការរារាំងបានដោះស្រាយ', () => { vi.mocked(connectionFlow.connectionFlowSnapshot).mockReturnValue({ phase: 'online' } as never); }]] }
    ];
    const start = async (site: (typeof sites)[number]) => { step(() => { void Promise.resolve(site.go()).catch((e) => { toasts.push('threw ' + e); }); }); await settle(); };

    for (const site of sites) {
        it(site.name + ' ➜ ចុចយល់ព្រម ➜ ធ្វើ', async () => {
            await start(site);
            expect(modalIsOpen('askModal')).toBe(true);
            expect(site.done()).toBe(false);
            step(() => byId('askYesBtn').click());
            vi.useRealTimers();
            await vi.waitFor(() => expect(site.done()).toBe(true));
            expect(native).not.toHaveBeenCalled();
        });
        it('⛔ ' + site.name + ' ➜ ស្កេន ឬត្រឡប់ក្រោយ ➜ មិនធ្វើ', async () => {
            await start(site);
            scan('Enter');
            await settle();
            expect(modalIsOpen('askModal')).toBe(true);
            step(() => byId('askCancelBtn').click());
            await settle();
            expect(site.done()).toBe(false);
            expect(native).not.toHaveBeenCalled();
        });
        for (const [why, change] of site.changes) {
            it('⛔ ' + site.name + ' ៖ ' + why + ' ពេលផ្ទាំងបើក ➜ មិនធ្វើ', async () => {
                await start(site);
                step(change);
                step(() => byId('askYesBtn').click());
                await settle();
                expect(toasts).toEqual([ASK_CHANGED_TEXT]);
                expect(site.done()).toBe(false);
            });
        }
    }
});

/** ⛔ A935 ៖ សំណួរដែលនៅប្រើ `confirm()` របស់ browser ➜ Enter របស់ម៉ាស៊ីនស្កេនឆ្លើយ «យល់ព្រម» ជំនួសមនុស្ស ៖ សោក្រយៅដៃបិទ ·
 *  កូនសោឧបករណ៍ត្រូវជំនួស (ត្រូវសុំអ្នកលក់ឡើងវិញ) · លុយខែចាស់ត្រូវកែ · ឈ្មោះទូរស័ព្ទបាត់ */
describe('សំណួរនៃការកំណត់ និងស្ថិតិចាស់', () => {
    const CLOSER = 'dev_ab12cd34ee12';
    let writes: string[];
    let repaired: number;
    let labels: string[];
    let label: string;

    beforeEach(() => {
        writes = []; repaired = 0; labels = []; label = 'បញ្ជរ ១';
        unmount();
        mount(<><PhoneModal /><AskModal /><ManualAdjustModal /><ActivationModal /></>);
        document.querySelectorAll<HTMLElement>('input, button').forEach((el) => { el.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList; });
        appLocalStore.setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify({ mode: 'prf', credentialId: 'AQID', wrapped: { iv: 'a', data: 'b' } }));
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
        configureFixtureBackend('ask-dialog-settings');
        vi.stubGlobal('alert', vi.fn());
        vi.stubGlobal('prompt', vi.fn(() => ''));
        vi.stubGlobal('ZoeLicense', {
            inspectSeatIdentity: vi.fn(async () => ({ valid: true, repairToken: {}, keyId: 'license-lab' })),
            repairSeatIdentity: vi.fn(async () => { repaired++; return { valid: true }; }), activationKeyString: () => ''
        });
        vi.spyOn(sessionRules, 'sessionUserActionAllowed').mockReturnValue(true);
        vi.spyOn(shopDevice, 'shopDeviceCanLabel').mockReturnValue(true);
        vi.spyOn(shopDevice, 'shopDeviceNameOf').mockImplementation(() => ({ model: 'SM-A546E', platform: 'Android 14', label }) as never);
        vi.spyOn(shopDevice, 'setShopDeviceLabel').mockImplementation(async (_closer, value) => { labels.push(String(value)); return 'saved'; });
        vi.spyOn(shopDevice, 'refreshShopDeviceDirectory').mockResolvedValue(false);
        step(() => {
            firebaseState.authGeneration++;
            firebaseState.auth = { currentUser: { uid: 'ask-user' } } as never;
            firebaseState.db = { name: 'ask-dialog-settings' } as never;
            firebaseState.dbRefDailyRevenue = { path: 'zoew_daily_revenue_cod_dod' } as never;
            firebaseState.dbRefMonthlyRevenue = { path: 'zoew_monthly_revenue_cod_dod' } as never;
            /* ហាង Firebase ៖ ការកែដោយដៃចុះក្នុង update() តែមួយ (A1017) ➜ កត់ថ្ងៃ ឬខែដែលវាប៉ះ */
            firebaseState.fb = { ref: (_db: unknown, at = '') => ({ path: at }), increment: (n: number) => ({ '.sv': { increment: n } }),
                get: async (ref: { path: string }) => ({ val: () => (ref.path.startsWith('zoew_daily_revenue_cod_dod/') ? dataState.dailyRevenueData[ref.path.split('/')[1]] : dataState.monthlyRevenueData) }),
                update: async (_ref: unknown, values: Record<string, unknown>) => { writes.push(...Object.keys(values).map((at) => at.split('/').slice(0, 2).join('/'))); },
                runTransaction: async (ref: { path: string }) => { writes.push('transaction ' + ref.path); return { committed: false, snapshot: { val: () => null } }; } } as never;
            acceptFixtureSession();
            viewState.backendKind = 'firebase'; viewState.manualAdjustBusy = false; viewState.activationBusy = false; viewState.seatEnrollmentBusy = false;
            clearSeatEnrollment();
            dataState.dailyRevenueData = { '2020-01-15': { codDollar: 10, dodDollar: 2, totalCount: 2 } } as never;
            dataState.monthlyRevenueData = Object.fromEntries(['2020-08', '2020-09', '2020-10'].map((m) => [m, { codDollar: 1, dodDollar: 0, totalCount: 1 }])) as never;
        });
        toasts.length = 0;
    });
    afterEach(() => { step(() => {
        closeModal('askModal'); closeModal('manualAdjustModal'); closeModal('activationModal'); clearSeatEnrollment(); viewState.manualAdjustBusy = false;
        dataState.dailyRevenueData = {}; dataState.monthlyRevenueData = {}; firebaseState.auth = null as never; firebaseState.db = null as never; firebaseState.fb = null as never;
        firebaseState.dbRefDailyRevenue = null as never; firebaseState.dbRefMonthlyRevenue = null as never;
        appLocalStore.removeItem(BIOMETRIC_STORAGE_KEY); appLocalStore.removeItem('zoew_lookup_api_config');
    }); });

    const oldMonth = () => {
        step(() => openManualAdjustModal());
        step(() => { setFieldValue('manualDateInput', '2020-01-15'); setFieldValue('manualCodChangeInput', '5'); setFieldValue('manualDodChangeInput', '0'); setFieldValue('manualCountChangeInput', '1'); });
        return submitManualAdjustment();
    };
    const repair = () => {
        step(() => { setFieldValue('activationKeyInput', 'ZOEKEY-lab'); openModalHelper('activationModal'); });
        return repairSeatEnrollmentIdentity();
    };
    const sites: { name: string; go: () => unknown; done: () => boolean; changes: [string, () => void][] }[] = [
        { name: 'បិទការចូលដោយក្រយៅដៃ', go: () => toggleBiometricUnlock(), done: () => toasts.some((t) => t.includes('✅ បានបិទ')),
            changes: [['ផ្ទាំង browser ផ្សេងបិទហើយ', () => { appLocalStore.removeItem(BIOMETRIC_STORAGE_KEY); }]] },
        { name: 'ជំនួសកូនសោឧបករណ៍', go: repair, done: () => repaired > 0,
            changes: [['Key ផ្សេងត្រូវវាយចូល', () => { setFieldValue('activationKeyInput', 'ZOEKEY-other'); }], ['ផ្ទាំង Key ត្រូវបិទ', () => { closeModal('activationModal'); }]] },
        { name: 'កែស្ថិតិខែចាស់', go: oldMonth, done: () => writes.length > 0,
            changes: [['ចំនួនក្នុងប្រអប់ប្តូរ', () => { setFieldValue('manualCodChangeInput', '50'); }], ['ផ្ទាំងកែត្រូវបិទ', () => { closeModal('manualAdjustModal'); }]] },
        { name: 'លុបឈ្មោះទូរស័ព្ទ', go: () => renameShopDevice(CLOSER), done: () => labels.length > 0,
            changes: [['ទូរស័ព្ទផ្សេងទើបដាក់ឈ្មោះថ្មី', () => { label = 'បញ្ជរ ២'; }]] }
    ];
    const start = async (site: (typeof sites)[number]) => { step(() => { void Promise.resolve(site.go()).catch((e) => { toasts.push('threw ' + e); }); }); await settle(); await settle(); };

    for (const site of sites) {
        it(site.name + ' ➜ ចុចយល់ព្រម ➜ ធ្វើម្តង', async () => {
            await start(site);
            expect(modalIsOpen('askModal')).toBe(true);
            expect(uiState.modalStack[uiState.modalStack.length - 1], 'ផ្ទាំងសួរនៅលើគេ').toBe('askModal');
            expect(site.done()).toBe(false);
            step(() => byId('askYesBtn').click());
            await settle(); await settle();
            expect(toasts).not.toContain(ASK_CHANGED_TEXT);
            expect(site.done(), JSON.stringify(toasts)).toBe(true);
            expect(modalIsOpen('askModal'), 'មិនសួរម្តងទៀត').toBe(false);
            expect([repaired, labels.length].every((n) => n <= 1)).toBe(true);
            expect(native).not.toHaveBeenCalled();
        });
        it('⛔ ' + site.name + ' ➜ ស្កេន · Enter ពីរដង · ត្រឡប់ក្រោយ ➜ មិនធ្វើ', async () => {
            await start(site);
            scan('Enter'); wait(4); press('Enter');
            await settle();
            if (modalIsOpen('askModal')) step(() => byId('askCancelBtn').click());
            await settle();
            expect(modalIsOpen('askModal')).toBe(false);
            expect(site.done()).toBe(false);
            expect(native).not.toHaveBeenCalled();
        });
        for (const [why, change] of site.changes) {
            it('⛔ ' + site.name + ' ៖ ' + why + ' ពេលផ្ទាំងបើក ➜ មិនធ្វើ', async () => {
                await start(site);
                step(change);
                step(() => byId('askYesBtn').click());
                await settle(); await settle();
                expect(toasts).toEqual([ASK_CHANGED_TEXT]);
                expect(site.done()).toBe(false);
            });
        }
    }

    it('⛔ កែស្ថិតិខែចាស់ ៖ ការយល់ព្រមលើចំនួនផ្សេង មិនរាប់ ➜ សួរម្តងទៀត', async () => {
        step(() => openManualAdjustModal());
        step(() => { setFieldValue('manualDateInput', '2020-01-15'); setFieldValue('manualCodChangeInput', '50'); setFieldValue('manualDodChangeInput', '0'); setFieldValue('manualCountChangeInput', '1'); });
        step(() => { void submitManualAdjustment(['2020-01-15', '5', '0', '1'].join('\n')); });
        await settle(); await settle();
        expect(modalIsOpen('askModal')).toBe(true);
        expect(writes).toEqual([]);
    });

    it('កែស្ថិតិខែចាស់ ៖ សំណួរប្រាប់ខែ និងថ្ងៃ · យល់ព្រម ➜ សរសេរតែស្ថិតិថ្ងៃនោះ', async () => {
        await start(sites[2]);
        expect(byId('askModal').textContent).toContain('2020-01');
        expect(byId('askModal').textContent).toContain('2020-01-15');
        step(() => byId('askYesBtn').click());
        await settle(); await settle();
        expect(new Set(writes)).toEqual(new Set(['zoew_daily_revenue_cod_dod/2020-01-15']));
    });
});

describe('កូដ App', () => {
    const SRC = path.resolve(__dirname, '../../../../ZoeW/src');
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')).map((f) => f.replace(/\\/g, '/'));
    /** `x.confirm(` (ឧ. journal) មិនមែនប្រអប់របស់ browser · `window.confirm(` មែន */
    const calls = (word: string) => files.filter((f) => {
        const raw = readFileSync(path.join(SRC, f), 'utf8');
        return raw.includes(word) && new RegExp('(^|[^.\\w$])(?:window\\.|globalThis\\.|self\\.)?' + word + '\\(', 'm').test(plainSource(raw, f).replace(/^\s*(?:export\s+)?(?:async\s+)?function\s+\w+/gm, ''));
    });

    it('⛔ `confirm()` របស់ browser នៅតែ ៖ ផ្លូវបម្រុងរបស់ `askInApp()` និងការដកដែលមិនមែនមកពីប្រអប់ស្កេន', () => {
        expect(files.length).toBeGreaterThan(200);
        expect(calls('confirm').sort()).toEqual(['features/barcode-remove.ts', 'ui/ask.ts']);
    });
    it('⛔ `prompt()` នៅតែ ៖ Barcode សាកល្បងរបស់ Lookup និងឈ្មោះទូរស័ព្ទ', () => {
        expect(calls('prompt').sort()).toEqual(['features/lookup-config.ts', 'features/stats-modals.ts']);
    });
    it('ផ្លូវតែមួយដែលដក Barcode ពីអេក្រង់ ៖ បានបញ្ជាក់ដោយការស្កេន ➜ `confirm()` ក្នុង `removeSingleBarcode()` មិនលេច', () => {
        const callers = files.filter((f) => f !== 'features/barcode-remove.ts' && /removeSingleBarcode\(/.test(readFileSync(path.join(SRC, f), 'utf8')));
        expect(callers).toEqual(['features/scan-remove.ts']);
        expect(readFileSync(path.join(SRC, callers[0]), 'utf8')).toMatch(/removeSingleBarcode\(job\.itemId, job\.barcodeCode, 'scan-confirmed'\)/);
    });
});
