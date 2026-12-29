/**
 * ⛔ QA គ្រប់ឧបករណ៍ (សំណើម្ចាស់គម្រោង ៖ «QA UI/UX, touch, scroll, hardware scanner, focus, គ្រប់ឧបករណ៍ទាំងអស់»)។ វាស់លើ App ពិត
 *    (Chromium · WebKit · Firefox · ១៦ ទំហំ) មុនកែ ៖
 *    ក. ទំព័រទិន្នន័យ ៖ ចុច «✅ បិទ» រួចស្កេន ➜ Enter របស់ម៉ាស៊ីនស្កេនចុចប៊ូតុងនោះម្តងទៀត (confirm បិទ/បើកកញ្ចប់លេចឡើង) · ការស្កេនបាត់ស្ងាត់
 *    ខ. ☰ · 🔔 បើកលើទំព័រស្កេន ៖ ទូរស័ព្ទ ➜ ការស្កេនបាត់ ហើយ Enter ចុចប៊ូតុងក្នុងផ្ទាំង · កុំព្យូទ័រ/iPad ➜ ផ្ទាំងកញ្ចប់បើកនៅក្រោមផ្ទាំងចំហៀង
 *    គ. អក្សរនៅសល់ក្នុងប្រអប់ Barcode · ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ➜ Barcode ពីរជាប់គ្នាជាលេខខុសមួយ
 *    ឃ. iPad (UA Macintosh) · tablet Android (UA Linux) ៖ រាល់ការចុចលើទំព័រស្កេន focus ប្រអប់ Barcode ➜ keyboard លើអេក្រង់
 *    ង. កុំព្យូទ័រ ៖ វាយថ្ងៃខែក្នុងផ្ទាំងមិនចូល · ជ្រើសអត្ថបទលើទំព័រស្កេនបាត់ភ្លាម · Tab ចេញទៅក្រោយ ☰/🔔 · Escape មិនបិទ «⋮»
 *    ច. ម៉ាស៊ីនស្កេនបញ្ចប់ដោយ Tab ពេលផ្ទាំងបើក ហើយគ្មានអ្វី focus ➜ អង្គចាប់ focus យក Tab មុន ➜ ការស្កេនបាត់
 *    ឆ. ប្រអប់ថ្ងៃខែ · បញ្ជីជ្រើស (`<select>`) focus ➜ ការស្កេនប្តូរតម្លៃវា (ថ្ងៃ ➜ ឆ្នាំ 101336 ប្រវត្តិទទេ · ខែរបាយការណ៍ · ជួរឈរ COD ពេលនាំចូល Excel)
 *       ហើយ Barcode បាត់ដោយគ្មានសារ (A865)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as batchScan from '../../../../ZoeW/src/features/batch-scan';
import * as scanAction from '../../../../ZoeW/src/features/scan-action';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { safeFocusScanner } from '../../../../ZoeW/src/core/timezone';
import { SCANNER_KEY_GAP_MS, SCANNER_LEFTOVER_MS, SCANNER_SUFFIX_GAP_MS, SCANNER_SURE_CHARS, SCANNER_UNSENT_NOTICE_MS, noteScannerKeyDown, setupHardwareScanner } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { listenModalFocusTrap } from '../../../../ZoeW/src/app/behaviors/modal-focus-trap';
import { processScannedCode } from '../../../../ZoeW/src/services/scan-engine';
import { startGlobalDismissals } from '../../../../ZoeW/src/app/lifecycle/boot';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { AppPages } from '../../../../ZoeW/src/app/components/AppPages';
import { DrawerBackdrop } from '../../../../ZoeW/src/app/components/DrawerBackdrop';
import { NotifyDrawer } from '../../../../ZoeW/src/app/components/NotifyDrawer';
import { SideDrawer } from '../../../../ZoeW/src/app/components/SideDrawer';
import { AskModal } from '../../../../ZoeW/src/app/components/modals/AskModal';
import { BatchScanModal } from '../../../../ZoeW/src/app/components/modals/BatchScanModal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { MonthlyReportModal } from '../../../../ZoeW/src/app/components/modals/MonthlyReportModal';
import { ZtoListSyncModal } from '../../../../ZoeW/src/app/components/modals/ZtoListSyncModal';
import { CustomerDataTableModal } from '../../../../ZoeW/src/app/components/modals/CustomerDataTableModal';
import { RecentlyDeletedModal } from '../../../../ZoeW/src/app/components/modals/RecentlyDeletedModal';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { fieldValue, setFieldValue } from '../../../../ZoeW/src/app/refs';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';

const CODE = '77100000308751';
const NEXT = '88200000419862';

let clock = 100000;
let scanned: string[];
let toasts: string[];
let scope: LifecycleScope;
let extra: HTMLElement[];

function press(k: string, init: Partial<KeyboardEventInit> = {}) {
    const target = (document.activeElement || document.body) as HTMLElement;
    const code = /^[0-9]$/.test(k) ? 'Digit' + k : (/^[A-Za-z]$/.test(k) ? 'Key' + k.toUpperCase() : k);
    const ev = new KeyboardEvent('keydown', Object.assign({ key: k, code, bubbles: true, cancelable: true }, init));
    Object.defineProperty(ev, 'timeStamp', { value: clock });
    target.dispatchEvent(ev);
    if (ev.defaultPrevented) return ev;
    if ((target instanceof HTMLInputElement && target.type !== 'date' || target instanceof HTMLTextAreaElement) && k.length === 1) {
        target.value += k;
        target.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (k === 'Enter' && target instanceof HTMLTextAreaElement) target.value += '\n';
    if (k === 'Enter' && (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement)) step(() => target.click());
    if (k === 'Enter' && target === byId('hwScannerInput')) {
        target.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', charCode: 13, keyCode: 13, bubbles: true, cancelable: true }));
    }
    return ev;
}

function wait(ms: number) {
    clock += ms;
    vi.advanceTimersByTime(ms);
}

function type(text: string, gap = 10) {
    const events: KeyboardEvent[] = [];
    for (const c of text) {
        if (/[A-Z]/.test(c)) press('Shift', { shiftKey: true });
        events.push(press(c, { shiftKey: /[A-Z]/.test(c) }));
        wait(gap);
    }
    return events;
}

function scan(code: string, suffix = 'Enter', gap = 10) {
    type(code, gap);
    const end = press(suffix);
    step(() => {});
    return end;
}

function pageButton(clicks: { n: number }) {
    const button = document.createElement('button');
    button.addEventListener('click', () => { clicks.n++; });
    document.body.append(button);
    extra.push(button);
    button.focus();
    return button;
}

function device(ua: string, touchPoints: number, coarse = false) {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua);
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: touchPoints, configurable: true });
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: coarse && query === '(pointer: coarse)', media: query, addEventListener() {}, removeEventListener() {} }));
}

const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

const shown = (text: string) => toasts.some((t) => t.includes(text));
const box = () => byId('hwScannerInput') as HTMLInputElement;

beforeEach(() => {
    vi.useFakeTimers();
    clock += 100000;
    scanned = [];
    toasts = [];
    extra = [];
    vi.spyOn(scanAction, 'triggerScanAction').mockImplementation(((code: string) => { scanned.push(code); }) as any);
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { toasts.push(String(message)); return 0; });
    step(() => {
        uiState.modalDisplay = {};
        uiState.modalStack = [];
        uiState.isModalOpen = false;
        uiState.drawerOpen = false;
        uiState.notifyDrawerOpen = false;
        uiState.moreMenuOpen = false;
        uiState.currentAppPage = 'entry';
        uiState.entryScanMode = 'parcel';
        securityState.appIsLocked = false;
    });
    mount(<><AppPages /><SideDrawer /><NotifyDrawer /><DrawerBackdrop /><BatchScanModal /><PhoneModal /><AskModal /><ZtoListSyncModal /><MonthlyReportModal /><RecentlyDeletedModal /><CustomerDataTableModal /></>);
    document.querySelectorAll<HTMLElement>('input, button, select, textarea, a').forEach((el) => {
        el.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
    });
    scope = createLifecycleScope();
    listenModalFocusTrap(scope);
    setupHardwareScanner();
    startGlobalDismissals(scope);
    (document.activeElement as HTMLElement | null)?.blur?.();
});

afterEach(() => {
    step(() => { closeModal('askModal'); closeModal('phoneModal'); closeModal('batchScanModal'); closeModal('ztoListSyncModal'); closeModal('monthlyReportModal'); closeModal('recentlyDeletedModal'); closeModal('customerDataTableModal'); });
    scope.dispose();
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window.navigator as any).maxTouchPoints;
    vi.useRealTimers();
    extra.forEach((el) => el.remove());
    unmount();
    document.body.innerHTML = '';
    step(() => { uiState.currentAppPage = 'data'; uiState.drawerOpen = false; uiState.notifyDrawerOpen = false; uiState.moreMenuOpen = false; });
});

describe('ក. ទំព័រទិន្នន័យ ៖ ម៉ាស៊ីនស្កេនមិនចុចប៊ូតុង · ប្រាប់ឲ្យស្កេននៅទំព័រស្កេន', () => {
    beforeEach(() => step(() => { uiState.currentAppPage = 'data'; }));

    for (const suffix of ['Enter', 'Tab']) {
        it('⛔ ប៊ូតុងនៅ focus (ទើបចុច «✅ បិទ») ➜ ស្កេន + ' + suffix + ' ➜ ប៊ូតុងមិនត្រូវចុច · Barcode ក្នុងសារ', () => {
            const clicks = { n: 0 };
            const button = pageButton(clicks);
            expect(scan(CODE, suffix).defaultPrevented).toBe(true);
            expect(clicks.n).toBe(0);
            expect(document.activeElement).toBe(button);
            expect(shown(CODE) && shown('ទំព័រស្កេន')).toBe(true);
            expect(scanned).toEqual([]);
            expect(box().value).toBe('');
        });
    }

    it('⛔ គ្មានអ្វី focus ➜ ការស្កេនមិនបាត់ស្ងាត់', () => {
        scan(CODE);
        expect(shown(CODE)).toBe(true);
    });

    it('⛔ ម៉ាស៊ីនស្កេនផ្អាក ~100ms កណ្តាលកូដ ➜ Enter មិនចុចប៊ូតុង · ប្រាប់ឲ្យស្កេនម្ដងទៀត (មិនបង្ហាញ Barcode កាត់)', () => {
        const clicks = { n: 0 };
        pageButton(clicks);
        type(CODE.slice(0, 9));
        wait(90);
        scan(CODE.slice(9));
        expect(clicks.n).toBe(0);
        expect(shown('ស្កេនម្ដងទៀត')).toBe(true);
        expect(shown(CODE.slice(9))).toBe(false);
    });

    it('⛔ ម៉ាស៊ីនស្កេនផ្ញើ Enter ពីរដង (CR+LF) ➜ Enter ទី ២ មិនចុចប៊ូតុង · ការស្កេនបន្ទាប់ភ្លាមនៅតែរាប់', () => {
        const clicks = { n: 0 };
        pageButton(clicks);
        scan(CODE);
        wait(5);
        expect(press('Enter').defaultPrevented).toBe(true);
        scan(NEXT, 'Enter', 2);
        press('Enter');
        expect(clicks.n).toBe(0);
        expect(shown(CODE) && shown(NEXT)).toBe(true);
        wait(SCANNER_SUFFIX_GAP_MS + 50);
        press('Enter');
        expect(clicks.n).toBe(1);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សចុច Enter លើប៊ូតុង · វាយយឺតរួច Enter · ៣ តួលឿន + Enter ➜ ប៊ូតុងដំណើរការដូចដើម', () => {
        const clicks = { n: 0 };
        const button = pageButton(clicks);
        press('Enter');
        expect(clicks.n).toBe(1);
        wait(1000);
        button.focus();
        scan('12345', 'Enter', SCANNER_SUFFIX_GAP_MS + 20);
        expect(clicks.n).toBe(2);
        wait(1000);
        button.focus();
        scan('123');
        expect(clicks.n).toBe(3);
        expect(toasts).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ គ្រាប់ចុចមិនត្រូវទប់ · ប្រអប់ស្វែងរកទទួលការស្កេនដោយខ្លួនឯង · Shift+Tab ធម្មតា', () => {
        expect(type('12345').every((e) => !e.defaultPrevented)).toBe(true);
        wait(1000);
        const search = byId('searchPhoneInput') as HTMLInputElement;
        search.focus();
        expect(scan(CODE).defaultPrevented).toBe(false);
        expect(search.value).toBe(CODE);
        expect(toasts).toEqual([]);
        search.blur();
        wait(1000);
        type('12345');
        expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    });
});

describe('ខ. ☰ · 🔔 បើក ៖ ការស្កេនមិនបាត់ មិនចុចប៊ូតុងក្នុងផ្ទាំង', () => {
    const drawers: Array<['drawerOpen' | 'notifyDrawerOpen', string]> = [['drawerOpen', 'sideDrawer'], ['notifyDrawerOpen', 'notifyDrawer']];
    for (const [flag, id] of drawers) {
        for (const suffix of ['Enter', 'Tab']) {
            it('⛔ ទំព័រស្កេន · #' + id + ' បើក · ប៊ូតុងក្នុងផ្ទាំង focus ➜ ស្កេន + ' + suffix + ' ➜ ផ្ទាំងចំហៀងបិទ · Barcode បញ្ជូនម្តង', () => {
                step(() => { uiState[flag] = true; });
                const inside = Array.from(byId(id).querySelectorAll<HTMLElement>('button')).pop()!;
                let clicks = 0;
                inside.addEventListener('click', () => clicks++);
                inside.focus();
                expect(document.activeElement).toBe(inside);
                scan(CODE, suffix);
                expect(clicks).toBe(0);
                expect(scanned).toEqual([CODE]);
                expect(uiState.drawerOpen || uiState.notifyDrawerOpen).toBe(false);
                expect(box().value).toBe('');
            });
        }
    }

    it('⛔ ប្រអប់ Barcode នៅ focus ក្រោយ ☰ ➜ បញ្ជូនម្តង · ☰ បិទមុនផ្ទាំងកញ្ចប់', () => {
        box().focus();
        step(() => { uiState.drawerOpen = true; });
        let drawerAtScan: boolean | null = null;
        vi.mocked(scanAction.triggerScanAction).mockImplementation(((code: string) => { drawerAtScan = uiState.drawerOpen; scanned.push(code); }) as any);
        scan(CODE);
        expect(scanned).toEqual([CODE]);
        expect(drawerAtScan).toBe(false);
    });

    it('⛔ ☰ បើក · ម៉ាស៊ីនស្កេនផ្អាកកណ្តាលកូដ ➜ Barcode កាត់មិនចូល · ប្រាប់', () => {
        step(() => { uiState.drawerOpen = true; });
        type(CODE.slice(0, 8));
        wait(90);
        scan(CODE.slice(8));
        expect(scanned).toEqual([]);
        expect(shown('ស្កេនម្ដងទៀត')).toBe(true);
    });

    it('⛔ កាមេរ៉ាកំពុងស្កេន ហើយ ☰ · 🔔 បើក ➜ ផ្ទាំងកញ្ចប់មិនបើកនៅក្រោយ · បិទផ្ទាំងចំហៀង ➜ Barcode ដដែលចូលភ្លាម', () => {
        for (const [flag] of drawers) {
            step(() => { uiState[flag] = true; scanState.lastScannedCode = ''; });
            processScannedCode(CODE);
            expect(scanned).toEqual([]);
            step(() => { uiState[flag] = false; });
            processScannedCode(CODE);
            expect(scanned.splice(0)).toEqual([CODE]);
        }
    });

    it('☰ បើកលើទំព័រទិន្នន័យ ➜ ប្រាប់ឲ្យស្កេននៅទំព័រស្កេន · ផ្ទាំងចំហៀងនៅបើក', () => {
        step(() => { uiState.currentAppPage = 'data'; uiState.drawerOpen = true; });
        scan(CODE);
        expect(shown(CODE)).toBe(true);
        expect(scanned).toEqual([]);
        expect(uiState.drawerOpen).toBe(true);
    });

    it('⛔ កុំព្យូទ័រ ៖ ☰ បើក ➜ ការចុចមិនទាញ focus ទៅប្រអប់ Barcode ក្រោយផ្ទាំង · បិទ ➜ focus វិញ', () => {
        step(() => { uiState.drawerOpen = true; });
        const pulled = vi.spyOn(box(), 'focus');
        step(() => safeFocusScanner());
        step(() => { byId('pageEntry').click(); });
        expect(pulled).not.toHaveBeenCalled();
        step(() => { uiState.drawerOpen = false; });
        step(() => safeFocusScanner());
        expect(document.activeElement).toBe(box());
    });

    it('⛔ Tab ពេល ☰ · 🔔 បើក ➜ focus នៅក្នុងផ្ទាំងចំហៀង', () => {
        for (const [flag, id] of drawers) {
            step(() => { uiState[flag] = true; });
            expect(document.activeElement, id).toBe(document.body);
            expect(press('Tab').defaultPrevented, id).toBe(true);
            expect(byId(id).contains(document.activeElement)).toBe(true);
            box().focus();
            expect(byId(id).contains(document.activeElement)).toBe(true);
            step(() => { uiState[flag] = false; });
            (document.activeElement as HTMLElement).blur();
            wait(1000);
        }
        expect(press('Tab').defaultPrevented).toBe(false);
    });
});

describe('គ. Barcode ពីរមិនជាប់គ្នា', () => {
    // ម៉ាស៊ីនស្កេនផ្ញើអក្សរធំជា Shift រួចអក្សរ ➜ Shift មិនត្រូវរាប់ជាគ្រាប់ចុចចាស់ (ជុំទី ២ លើ Firefox ពិតរកឃើញ ៖ «77SPX…»)
    for (const [kind, code, next] of [['លេខសុទ្ធ', CODE, NEXT], ['អក្សរធំនៅដើម', 'SPXKH071234567', 'ZT00012345678901']]) {
        it('⛔ [' + kind + '] អក្សរចាស់ «77» នៅសល់ក្នុងប្រអប់ ➜ ស្កេន ➜ Barcode ស្អាត · ប្រាប់អក្សរដែលមិនបានបញ្ចូល', () => {
            box().focus();
            type('77', 120);
            wait(SCANNER_LEFTOVER_MS + 500);
            scan(code);
            expect(scanned).toEqual([code]);
            expect(shown('(77)')).toBe(true);
        });

        it('⛔ [' + kind + '] អត្ថបទបិទភ្ជាប់ដោយ mouse នៅសល់ (គ្មានគ្រាប់ចុច) ➜ ស្កេន ➜ Barcode ស្អាត', () => {
            setFieldValue('hwScannerInput', 'ZT-OLD');
            wait(SCANNER_LEFTOVER_MS + 500);
            scan(code);
            expect(scanned).toEqual([code]);
        });

        it('⛔ [' + kind + '] ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ➜ ប្រាប់ម្តង · ការស្កេនបន្ទាប់មិនជាប់នឹងលេខមុន', () => {
            type(code);
            expect(toasts).toEqual([]);
            wait(SCANNER_UNSENT_NOTICE_MS + 10);
            expect(toasts.filter((t) => t.includes(code) && t.includes('Enter')).length).toBe(1);
            expect(box().value).toBe(code);
            wait(SCANNER_LEFTOVER_MS);
            type(next);
            expect(box().value).toBe(next);
            expect(shown('(' + code + ') ក្នុងប្រអប់')).toBe(true);
            expect(scanned).toEqual([]);
            press('Enter');
            expect(scanned).toEqual([next]);
        });

        it('⛔ [' + kind + '] «📋 បញ្ចូលច្រើន» · ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ➜ កូដនីមួយៗនៅបន្ទាត់របស់វា', () => {
            step(() => openModalHelper('batchScanModal'));
            byId('batchBarcodeInput').focus();
            type(code);
            wait(SCANNER_LEFTOVER_MS + 500);
            type(next);
            expect(fieldValue('batchBarcodeInput')).toBe(code + '\n' + next);
            expect(toasts.filter((t) => t.includes('គ្មាន Enter/Tab')).length).toBe(1);
        });
    }

    it('ទិសផ្ទុយ ៖ ម៉ាស៊ីនស្កេនផ្អាកកណ្តាលកូដ (ខ្លីជាង SCANNER_LEFTOVER_MS) ➜ Barcode ពេញដដែល · គ្មានសារ', () => {
        for (const pause of [SCANNER_KEY_GAP_MS + 30, SCANNER_SUFFIX_GAP_MS + 100, 700]) {
            type(CODE.slice(0, 4));
            wait(pause);
            scan(CODE.slice(4));
            expect(scanned.pop()).toBe(CODE);
            wait(5000);
        }
        expect(toasts).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយដៃ ឈប់អានស្លាក រួចវាយបន្ត ➜ អក្សរមុនមិនបាត់ (យឺត · ឬលឿនត្រឹម ៧ តួ)', () => {
        box().focus();
        type('SPX77', 140);
        wait(SCANNER_LEFTOVER_MS + 3000);
        type('100998', 140);
        wait(SCANNER_LEFTOVER_MS + 3000);
        type('1234567', 30);
        press('Enter');
        expect(scanned).toEqual(['SPX771009981234567']);
        expect(SCANNER_SURE_CHARS).toBe(8);
        expect(toasts).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ចាកចេញពីគណនីមុនពេលសារ (ប្រអប់ត្រូវសម្អាត) ➜ Barcode របស់គណនីមុនមិនបង្ហាញ', () => {
        type(CODE);
        setFieldValue('hwScannerInput', '');
        wait(5000);
        expect(toasts).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ស្កេនធម្មតាជាប់គ្នា + Enter ➜ គ្មានសារ · Enter មុនពេលសារ ➜ គ្មានសារ', () => {
        scan(CODE);
        wait(3000);
        scan(NEXT);
        wait(3000);
        type(CODE);
        wait(SCANNER_UNSENT_NOTICE_MS - 300);
        press('Enter');
        wait(5000);
        expect(scanned).toEqual([CODE, NEXT, CODE]);
        expect(toasts).toEqual([]);
    });
});

describe('ឃ. iPad · tablet Android ដែល UA ដូចកុំព្យូទ័រ ➜ ការចុចមិនទាញ keyboard', () => {
    const tapBlank = () => { step(() => { byId('pageEntry').click(); }); };

    it('⛔ iPad (Macintosh · ចុចច្រើនម្រាម) · tablet Android (Linux · pointer coarse) ➜ ការចុចមិន focus ប្រអប់ Barcode · ការស្កេននៅតែចូល', () => {
        for (const [ua, points, coarse] of [[IPAD, 5, true], [LINUX, 5, true]] as Array<[string, number, boolean]>) {
            device(ua, points, coarse);
            tapBlank();
            step(() => safeFocusScanner());
            expect(document.activeElement).toBe(document.body);
            scan(CODE);
            expect(scanned.pop()).toBe(CODE);
            box().blur();
            wait(3000);
        }
    });

    it('ទិសផ្ទុយ ៖ Mac · Windows អេក្រង់ចុច · Linux laptop អេក្រង់ចុច ➜ ប្រអប់ Barcode focus ដូចដើម', () => {
        for (const [ua, points, coarse] of [[IPAD, 0, false], [WINDOWS, 10, false], [LINUX, 10, false], [LINUX, 0, false]] as Array<[string, number, boolean]>) {
            device(ua, points, coarse);
            box().blur();
            tapBlank();
            expect(document.activeElement).toBe(box());
        }
    });
});

describe('ង. កុំព្យូទ័រ ៖ keyboard និង mouse', () => {
    it('⛔ វាយថ្ងៃខែក្នុងផ្ទាំង «បញ្ជីកញ្ចប់ពី ZTO» ➜ គ្រាប់ចុចទៅ input ថ្ងៃខែ (មិនត្រូវទប់)', () => {
        step(() => openModalHelper('ztoListSyncModal'));
        const from = byId('ztoListSyncFrom') as HTMLInputElement;
        expect(from.type).toBe('date');
        from.focus();
        expect(document.activeElement).toBe(from);
        expect(type('12242026', 120).every((e) => !e.defaultPrevented)).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ ផ្ទាំងដដែល · ប៊ូតុង focus ➜ ការស្កេននៅតែត្រូវទប់ មិនចុចប៊ូតុង', () => {
        step(() => openModalHelper('ztoListSyncModal'));
        const button = byId('ztoListSyncModal').querySelector<HTMLElement>('button')!;
        let clicks = 0;
        button.addEventListener('click', () => clicks++);
        button.focus();
        scan(CODE);
        expect(clicks).toBe(0);
        expect(shown(CODE)).toBe(true);
    });

    it('⛔ ជ្រើសលេខទូរស័ព្ទលើទំព័រស្កេនដើម្បីចម្លង ➜ លែង mouse ➜ ការជ្រើសនៅដដែល · គ្មានការជ្រើស ➜ focus ប្រអប់ Barcode', () => {
        const text = document.createElement('p');
        text.textContent = '012 345 678';
        byId('pageEntry').append(text);
        const range = document.createRange();
        range.selectNodeContents(text);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
        step(() => text.click());
        expect(document.activeElement).not.toBe(box());
        selection.removeAllRanges();
        step(() => text.click());
        expect(document.activeElement).toBe(box());
        text.remove();
    });

    it('⛔ ចុចប៊ូតុងលើទំព័រស្កេន ➜ focus ត្រឡប់ទៅប្រអប់ Barcode · កំពុងវាយក្នុងប្រអប់ផ្សេង ➜ មិនទាញ focus', () => {
        device(WINDOWS, 0);
        const clicks = { n: 0 };
        const button = pageButton(clicks);
        step(() => button.click());
        expect([clicks.n, document.activeElement === box()]).toEqual([1, true]);
        const other = document.createElement('input');
        document.body.append(other);
        extra.push(other);
        other.focus();
        step(() => button.click());
        expect(document.activeElement).toBe(other);
    });

    it('⛔ Escape បិទម៉ឺនុយ «⋮» មុន · ☰ ក្រោយ', () => {
        step(() => { uiState.drawerOpen = true; uiState.moreMenuOpen = true; });
        step(() => { press('Escape'); });
        expect([uiState.moreMenuOpen, uiState.drawerOpen]).toEqual([false, true]);
        step(() => { press('Escape'); });
        expect(uiState.drawerOpen).toBe(false);
    });
});

describe('ច. ម៉ាស៊ីនស្កេនបញ្ចប់ដោយ Tab ឬ Enter ពីរដង ពេលផ្ទាំងបើក', () => {
    it('⛔ Enter ពីរដង (CR+LF) ៖ ប៊ូតុងក្នុងផ្ទាំង focus ➜ មិនត្រូវចុច · ការស្កេនចូលជួរម្តង', () => {
        step(() => { openModalHelper('phoneModal'); });
        const button = byId('phoneModal').querySelector<HTMLElement>('button')!;
        let clicks = 0;
        button.addEventListener('click', () => clicks++);
        button.focus();
        scan(CODE);
        wait(4);
        press('Enter');
        expect(clicks).toBe(0);
        expect(toasts.filter((t) => t.includes('(' + CODE + ') នៅក្នុងជួរ')).length).toBe(1);
        wait(1000);
        press('Enter');
        expect(clicks).toBe(1);
    });

    it('⛔ ទំព័រស្កេន ៖ Enter ពីរដង ➜ បញ្ជូនម្តង · ស្កេនពីរជាប់គ្នាភ្លាម (Enter មួយៗ) ➜ បញ្ជូនទាំងពីរ', () => {
        scan(CODE, 'Enter', 2);
        press('Enter');
        scan(NEXT, 'Enter', 2);
        scan(CODE, 'Enter', 2);
        expect(scanned).toEqual([CODE, NEXT, CODE]);
    });

    it('⛔ ផ្ទាំងកញ្ចប់បើក · គ្មានអ្វី focus (ទូរស័ព្ទ) ➜ ការស្កេន + Tab មិនបាត់ · focus មិនលោត', () => {
        step(() => { openModalHelper('phoneModal'); });
        (document.activeElement as HTMLElement | null)?.blur?.();
        expect(document.activeElement).toBe(document.body);
        scan(CODE, 'Tab');
        wait(SCANNER_SUFFIX_GAP_MS + 50);
        expect(shown('គ្មាន Enter/Tab')).toBe(false);
        expect(shown('(' + CODE + ') នៅក្នុងជួរ')).toBe(true);
        expect(document.activeElement).toBe(document.body);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សចុច Tab ➜ focus នៅក្នុងផ្ទាំងដូចដើម', () => {
        step(() => { openModalHelper('phoneModal'); });
        (document.activeElement as HTMLElement | null)?.blur?.();
        expect(press('Tab').defaultPrevented).toBe(true);
        expect(byId('phoneModal').contains(document.activeElement)).toBe(true);
    });
});

describe('ឆ. ប្រអប់ថ្ងៃខែ · បញ្ជីជ្រើស focus ➜ ការស្កេនមិនប្តូរតម្លៃ មិនបាត់ស្ងាត់ (A865)', () => {
    const DAY = '2026-12-23';

    // browser ពិត ៖ លេខដែលវាយលើ `type=date` · `<select>` ប្តូរតម្លៃវាភ្លាម (jsdom មិនធ្វើ)
    function browserTypes(el: HTMLInputElement | HTMLSelectElement, next: (typed: string) => string) {
        let typed = '';
        const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        const onKey = (e: Event) => {
            const key = (e as KeyboardEvent).key;
            if (e.defaultPrevented || !/^[0-9]$/.test(key)) return;
            typed += key;
            Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, next(typed));
            step(() => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
        };
        el.addEventListener('keydown', onKey);
        el.focus();
        expect(document.activeElement).toBe(el);
        return () => el.removeEventListener('keydown', onKey);
    }
    const garbage = (typed: string) => (typed.length < 3 ? DAY : '0001-07-0' + (typed.length % 9 + 1));

    for (const suffix of ['Enter', 'Tab']) {
        it('⛔ ទំព័រទិន្នន័យ · ទើបរើសថ្ងៃ ➜ ស្កេន + ' + suffix + ' ➜ ថ្ងៃ និងប្រវត្តិនៅដដែល · ប្រាប់ឲ្យស្កេននៅទំព័រស្កេន', () => {
            const date = byId('customDateInput') as HTMLInputElement;
            step(() => { uiState.currentAppPage = 'data'; uiState.currentFilterMode = 'custom'; uiState.customFilterDate = DAY; });
            date.value = DAY;
            browserTypes(date, garbage);
            expect(scan(CODE, suffix).defaultPrevented).toBe(true);
            expect(date.value).toBe(DAY);
            expect([uiState.currentFilterMode, uiState.customFilterDate]).toEqual(['custom', DAY]);
            expect(document.activeElement).toBe(date);
            expect(shown(CODE) && shown('ទំព័រស្កេន')).toBe(true);
            expect(scanned).toEqual([]);
        });
    }

    it('⛔ ប្រអប់ថ្ងៃទទេ ពេលមើល «ម្សិលមិញ» ➜ ស្កេន ➜ នៅ «ម្សិលមិញ» · ប្រអប់ថ្ងៃទទេវិញ', () => {
        const date = byId('customDateInput') as HTMLInputElement;
        step(() => { uiState.currentAppPage = 'data'; uiState.currentFilterMode = 'yesterday'; uiState.customFilterDate = ''; });
        browserTypes(date, (typed) => (typed.length < 3 ? '' : '0001-07-07'));
        scan(CODE);
        expect(date.value).toBe('');
        expect([uiState.currentFilterMode, uiState.customFilterDate]).toEqual(['yesterday', '']);
        expect(shown(CODE)).toBe(true);
    });

    it('⛔ លុយ ៖ «📈 របាយការណ៍ខែ» ទើបរើសខែ ➜ ស្កេន ➜ ខែមិនប្តូរ · ប្រាប់ថា Barcode មិនបានបញ្ចូល', () => {
        step(() => { uiState.monthlyReportMonths = ['2026-12', '2026-11', '2026-10']; uiState.monthlyReportMonth = '2026-12'; openModalHelper('monthlyReportModal'); });
        const month = byId('monthlyReportMonthSel') as HTMLSelectElement;
        browserTypes(month, () => '2026-11');
        expect(scan(CODE).defaultPrevented).toBe(true);
        expect([month.value, uiState.monthlyReportMonth]).toEqual(['2026-12', '2026-12']);
        expect(shown(CODE)).toBe(true);
        expect(uiState.isModalOpen).toBe(true);
        expect(scanned).toEqual([]);
    });

    it('⛔ ទំព័រស្កេន · «📥 បញ្ជីកញ្ចប់ពី ZTO» បើក · ថ្ងៃ focus ➜ ស្កេន ➜ ថ្ងៃនៅដដែល · ឲ្យបិទផ្ទាំង · មិនបញ្ជូនក្រោយផ្ទាំង', () => {
        step(() => openModalHelper('ztoListSyncModal'));
        const from = byId('ztoListSyncFrom') as HTMLInputElement;
        from.value = DAY;
        browserTypes(from, garbage);
        scan(CODE, 'Tab');
        expect(from.value).toBe(DAY);
        expect(shown('(' + CODE + ') មិនបានបញ្ចូល — បិទផ្ទាំងនេះ')).toBe(true);
        expect(scanned).toEqual([]);
        expect(box().value).toBe('');
    });

    it('⛔ ម៉ាស៊ីនស្កេន Bluetooth ផ្អាក ~100ms កណ្តាលកូដ ➜ ថ្ងៃនៅដដែល · ប្រាប់ថាការស្កេនត្រូវកាត់', () => {
        const date = byId('customDateInput') as HTMLInputElement;
        step(() => { uiState.currentAppPage = 'data'; uiState.currentFilterMode = 'custom'; uiState.customFilterDate = DAY; });
        date.value = DAY;
        browserTypes(date, garbage);
        type(CODE.slice(0, 6));
        wait(90);
        scan(CODE.slice(6));
        expect(date.value).toBe(DAY);
        expect(uiState.customFilterDate).toBe(DAY);
        expect(shown('ត្រូវបានកាត់')).toBe(true);
    });

    it('⛔ ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab · ផ្អាកក្រោយ ៦ តួ ➜ ថ្ងៃនៅដដែលភ្លាម (មិនរង់ចាំគ្រាប់បញ្ចប់)', () => {
        const date = byId('customDateInput') as HTMLInputElement;
        step(() => { uiState.currentAppPage = 'data'; uiState.currentFilterMode = 'custom'; uiState.customFilterDate = DAY; });
        date.value = DAY;
        browserTypes(date, garbage);
        type(CODE);
        expect([date.value, uiState.customFilterDate]).toEqual([DAY, DAY]);
        wait(5000);
        type(CODE.slice(0, 6));
        wait(90);
        type(CODE.slice(6));
        expect([date.value, uiState.customFilterDate]).toEqual([DAY, DAY]);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយថ្ងៃខែលឿន (110ms) រួច Tab · Enter ➜ គ្រាប់ចុចទាំងអស់ធម្មតា · តម្លៃមនុស្សនៅដដែល · គ្មានសារ', () => {
        const date = byId('customDateInput') as HTMLInputElement;
        step(() => { uiState.currentAppPage = 'data'; uiState.currentFilterMode = 'today'; uiState.customFilterDate = ''; });
        browserTypes(date, (typed) => (typed.length < 8 ? '' : '2026-12-24'));
        for (const typed of ['12242026', '12/24/2026']) for (const suffix of ['Tab', 'Enter']) {
            const keys = type(typed, 110);
            expect(keys.every((e) => !e.defaultPrevented)).toBe(true);
            expect(press(suffix).defaultPrevented).toBe(false);
            wait(1000);
        }
        expect([date.value, uiState.currentFilterMode, uiState.customFilterDate]).toEqual(['2026-12-24', 'custom', '2026-12-24']);
        expect(toasts).toEqual([]);
    });

    it('App ចាក់សោ ➜ Enter របស់ម៉ាស៊ីនស្កេនមិនចុចអ្វី · លេខកូដមិនបង្ហាញ · បញ្ជីជ្រើសលើទំព័រស្កេន focus ➜ ការស្កេនបញ្ជូនធម្មតា', () => {
        step(() => { uiState.entryScanMode = 'locker'; });
        const filter = byId('lockerListFilter') as HTMLSelectElement;
        filter.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
        filter.focus();
        expect(document.activeElement).toBe(filter);
        scan(CODE);
        expect(scanned).toEqual([CODE]);
        step(() => { uiState.currentAppPage = 'data'; securityState.appIsLocked = true; });
        const date = byId('customDateInput') as HTMLInputElement;
        date.focus();
        expect(scan(NEXT).defaultPrevented).toBe(true);
        expect(shown(NEXT)).toBe(false);
    });
});

describe('ជ. ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab លើទំព័រទិន្នន័យ · ☰ · 🔔 ➜ មិនបាត់ស្ងាត់ (A865)', () => {
    const told = () => toasts.filter((t) => t.includes(CODE) && t.includes('គ្មាន Enter/Tab')).length;

    for (const where of ['data', 'drawerOpen', 'notifyDrawerOpen'] as const) {
        it('⛔ ' + where + ' ➜ ប្រាប់ម្តង · មិនបញ្ជូនអ្វី', () => {
            step(() => { if (where === 'data') uiState.currentAppPage = 'data'; else uiState[where] = true; });
            pageButton({ n: 0 });
            type(CODE);
            wait(SCANNER_UNSENT_NOTICE_MS - 200);
            expect(told()).toBe(0);
            wait(5000);
            expect(told()).toBe(1);
            expect(scanned).toEqual([]);
        });
    }

    it('ទិសផ្ទុយ ៖ មាន Enter ➜ គ្មានសារ «គ្មាន Enter/Tab» · មនុស្សវាយ (110ms) · ៧ តួលឿន · App ចាក់សោមុនពេលសារ ➜ ស្ងាត់', () => {
        step(() => { uiState.currentAppPage = 'data'; });
        pageButton({ n: 0 });
        scan(CODE);
        wait(5000);
        expect(told()).toBe(0);
        toasts.length = 0;
        type(CODE, 110);
        wait(5000);
        type(CODE.slice(0, 7));
        wait(5000);
        type(CODE);
        step(() => { securityState.appIsLocked = true; });
        wait(5000);
        expect(toasts).toEqual([]);
    });
});

describe('ឈ. A888 ៖ ម៉ាស៊ីនស្កេនផ្អាកយូរកណ្តាលលេខ ក្រៅផ្ទាំង ➜ លេខកាត់មិនចូល · Enter/Tab មិនចុច មិនរំកិល · ប្រាប់ឲ្យស្កេនម្ដងទៀត', () => {
    const CUTS = [1, 3, 4, 8, 12, 13];
    const cutTold = () => toasts.filter((t) => t.includes('ត្រូវបានកាត់') && t.includes('ស្កេនម្ដងទៀត')).length;
    const stalled = (cut: number, pause: number, suffix: string) => { type(CODE.slice(0, cut)); wait(pause); return scan(CODE.slice(cut), suffix); };

    for (const where of ['data', 'drawerOpen', 'notifyDrawerOpen'] as const) for (const suffix of ['Enter', 'Tab']) {
        const open = () => step(() => { if (where === 'data') uiState.currentAppPage = 'data'; else uiState[where] = true; });
        const pressed = () => {
            const clicks = { n: 0 };
            const count = () => { clicks.n++; };
            scope.listen(document, 'click', count, true);
            return clicks;
        };

        it('⛔ ' + where + ' · ប៊ូតុង focus · ផ្អាក ២០០ · ៧០០ · ១៥០០ms នៅគ្រប់កន្លែង + ' + suffix, () => {
            const clicks = pressed();
            open();
            pageButton({ n: 0 });
            const at = document.activeElement;
            expect(at).toBeInstanceOf(HTMLButtonElement);
            for (const pause of [SCANNER_SUFFIX_GAP_MS + 50, 700, 1500]) for (const cut of CUTS) {
                toasts.length = 0;
                const end = stalled(cut, pause, suffix);
                expect([pause, cut, end.defaultPrevented, clicks.n, scanned.length, cutTold(), box().value]).toEqual([pause, cut, true, 0, 0, 1, '']);
                expect(document.activeElement).toBe(at);
                expect(shown('(' + CODE.slice(cut) + ')')).toBe(false);
                if (where !== 'data') expect(uiState[where]).toBe(true);
                wait(5000);
            }
        });

        it('⛔ ' + where + ' · លេខពេញ ហើយ ' + suffix + ' មកយឺត ➜ លេខពេញដូចការស្កេនធម្មតា · ប៊ូតុងមិនត្រូវចុច', () => {
            const clicks = pressed();
            open();
            pageButton({ n: 0 });
            expect(stalled(CODE.length, 700, suffix).defaultPrevented).toBe(true);
            expect(clicks.n).toBe(0);
            if (where === 'data') expect(shown('(' + CODE + ') មិនបានបញ្ចូល')).toBe(true);
            else expect(scanned).toEqual([CODE]);
            wait(5000);
            expect(shown('គ្មាន Enter/Tab')).toBe(false);
        });
    }

    it('⛔ ប្រអប់ថ្ងៃ focus · ផ្អាកយូរនៅគ្រប់កន្លែង ➜ ថ្ងៃត្រឡប់ដូចមុនការស្កេន (រួមទាំងតួលេខដែលចូលមុនផ្អាក)', () => {
        const date = byId('customDateInput') as HTMLInputElement;
        for (const pause of [SCANNER_SUFFIX_GAP_MS + 50, 700]) for (const cut of CUTS) {
            step(() => { uiState.currentAppPage = 'data'; uiState.currentFilterMode = 'custom'; uiState.customFilterDate = '2026-12-20'; });
            date.value = '2026-12-20';
            date.focus();
            const native = (e: Event) => { const k = e as KeyboardEvent; if (!k.defaultPrevented && /^[0-9]$/.test(k.key)) { date.value = '2026-0' + (Number(k.key) || 1) + '-20'; date.dispatchEvent(new Event('input', { bubbles: true })); date.dispatchEvent(new Event('change', { bubbles: true })); step(() => {}); } };
            date.addEventListener('keydown', native);
            toasts.length = 0;
            const end = stalled(cut, pause, 'Enter');
            step(() => {});
            date.removeEventListener('keydown', native);
            expect([pause, cut, end.defaultPrevented, date.value, uiState.customFilterDate, cutTold()]).toEqual([pause, cut, true, '2026-12-20', '2026-12-20', 1]);
            date.blur();
            wait(5000);
        }
    });

    it('⛔ ទំព័រស្កេន · ម៉ាស៊ីនស្កេនបញ្ចប់ដោយ Tab ៖ ផ្អាកមុនតួចុងក្រោយ ឬមុន Tab ➜ លេខពេញបញ្ជូនភ្លាម (មុនកែ ៖ ស្ងាត់ ហើយស្កេនម្ដងទៀតក្លាយជាលេខពីរជាប់គ្នា)', () => {
        for (const pause of [90, SCANNER_SUFFIX_GAP_MS + 50, 700]) for (const cut of [4, 11, 12, 13, CODE.length]) {
            scanned.length = 0;
            box().value = '';
            expect(stalled(cut, pause, 'Tab').defaultPrevented).toBe(true);
            expect([pause, cut, scanned.slice()]).toEqual([pause, cut, [CODE]]);
            wait(5000);
        }
        expect(toasts).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយថ្ងៃ (180–400ms ក្នុងមួយគ្រាប់) ហើយចុច Enter/Tab ➜ គ្រាប់ទាំងអស់ធម្មតា · គ្មានសារ', () => {
        const date = byId('customDateInput') as HTMLInputElement;
        step(() => { uiState.currentAppPage = 'data'; });
        for (const gap of [180, 400]) for (const suffix of ['Enter', 'Tab']) {
            date.focus();
            expect(type('12242026', gap).every((e) => !e.defaultPrevented)).toBe(true);
            expect(press(suffix).defaultPrevented).toBe(false);
            wait(3000);
        }
        expect(toasts).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ ការស្កេនពីរជាប់គ្នា (ចន្លោះ ២០០ms) · ស្កេនមួយក្រោយការស្កេនដែលកាត់ ➜ រាប់ធម្មតា', () => {
        step(() => { uiState.currentAppPage = 'data'; });
        pageButton({ n: 0 });
        scan(CODE);
        wait(200);
        scan(NEXT);
        expect([shown('(' + CODE + ')'), shown('(' + NEXT + ')'), cutTold()]).toEqual([true, true, 0]);
        wait(5000);
        stalled(6, 400, 'Enter');
        expect(cutTold()).toBe(1);
        toasts.length = 0;
        wait(300);
        scan(CODE);
        expect([shown('(' + CODE + ')'), cutTold()]).toEqual([true, 0]);
    });
});

describe('ញ. A889 ៖ គ្រាប់ចុចរបស់ម៉ាស៊ីនស្កេន «ជាប់» (Bluetooth ខ្សោយ ➜ ប្រព័ន្ធវាយតួដដែលស្ទួនៗ) ➜ Barcode ត្រឹមត្រូវ · Enter/Tab រត់តែម្តង', () => {
    const stick = (k: string, times: number, hold = 500) => {
        const events: KeyboardEvent[] = [press(k)];
        wait(hold);
        for (let i = 0; i < times; i++) { events.push(press(k, { repeat: true })); wait(33); }
        return events;
    };
    const stuckScan = (code: string, at: number, times: number, suffix = 'Enter', hold = 500) => {
        type(code.slice(0, at));
        if (at < code.length) {
            stick(code[at], times, hold);
            return [scan(code.slice(at + 1), suffix)];
        }
        const events = stick(suffix, times, hold);
        step(() => {});
        return events;
    };
    const POSITIONS = [0, 1, 3, 6, 12, CODE.length - 1, CODE.length];

    for (const suffix of ['Enter', 'Tab']) {
        it('⛔ ទំព័រស្កេន ៖ តួណាក៏ដោយ ឬ ' + suffix + ' ជាប់ ➜ Barcode ពេញម្តងគត់ · គ្មានសារ', () => {
            for (const hold of [260, 900]) for (const times of [3, 40]) for (const at of POSITIONS) {
                scanned.length = 0;
                stuckScan(CODE, at, times, suffix, hold);
                expect([hold, times, at, scanned.slice(), box().value]).toEqual([hold, times, at, [CODE], '']);
                wait(5000);
            }
            expect(toasts).toEqual([]);
        });

        it('⛔ ទំព័រទិន្នន័យ · ប៊ូតុង focus ៖ ' + suffix + ' ជាប់ ➜ ប៊ូតុងមិនត្រូវចុច · focus មិនរំកិល · សារតែមួយ', () => {
            const clicks = { n: 0 };
            step(() => { uiState.currentAppPage = 'data'; });
            pageButton(clicks);
            const at = document.activeElement;
            for (const position of POSITIONS) {
                toasts.length = 0;
                const events = stuckScan(CODE, position, 12, suffix);
                expect([position, events.every((e) => e.defaultPrevented), clicks.n, toasts.filter((t) => t.includes('(' + CODE + ')')).length, toasts.length]).toEqual([position, true, 0, 1, 1]);
                expect(document.activeElement).toBe(at);
                wait(5000);
            }
        });
    }

    it('⛔ «📋 បញ្ចូលច្រើន» ៖ តួណាមួយជាប់ ➜ បន្ទាត់មានតែ Barcode ពេញ', () => {
        step(() => openModalHelper('batchScanModal'));
        byId('batchBarcodeInput').focus();
        for (const at of [0, 5, CODE.length - 1]) {
            setFieldValue('batchBarcodeInput', '');
            stuckScan(CODE, at, 9);
            scan(NEXT);
            expect([at, fieldValue('batchBarcodeInput')]).toEqual([at, CODE + '\n' + NEXT + '\n']);
            wait(5000);
        }
    });

    it('ទិសផ្ទុយ ៖ មនុស្សសង្កត់គ្រាប់ពេលវាយ Barcode ដៃ (លេខ ០ · Backspace · សញ្ញាព្រួញ) ➜ ធម្មតាទាំងអស់', () => {
        box().focus();
        type('SPX', 160);
        expect(stick('0', 6).every((e) => !e.defaultPrevented)).toBe(true);
        expect(box().value).toBe('SPX0000000');
        for (const k of ['Backspace', 'ArrowLeft']) expect(stick(k, 6).every((e) => !e.defaultPrevented)).toBe(true);
        expect(toasts).toEqual([]);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សសង្កត់ Enter លើប៊ូតុង ដោយគ្មានការស្កេនមុន ➜ ធម្មតាដូច browser', () => {
        device(IPAD, 5, true);
        const clicks = { n: 0 };
        step(() => { uiState.currentAppPage = 'data'; });
        pageButton(clicks);
        expect(stick('Enter', 3).every((e) => !e.defaultPrevented)).toBe(true);
        expect(clicks.n).toBe(4);
        scan(CODE);
        wait(1000);
        expect(stick('Enter', 3).every((e) => !e.defaultPrevented)).toBe(true);
        expect(clicks.n).toBe(8);
    });
});

describe('ដ. A890 ៖ ការស្កេនក្នុង «📋 បញ្ចូលច្រើន» និងប្រអប់ Barcode មិនប៉ះពាល់លេខដែលមានរួច', () => {
    const batch = () => byId('batchBarcodeInput') as HTMLTextAreaElement;
    const LIST = 'ZT000011112222\nZT000033334444\n';
    // ដាក់តួអក្សរត្រង់ caret ដូច browser ពិត (press របស់ឯកសារនេះបន្ថែមខាងចុងជានិច្ច)
    const nativeAt = (e: Event) => {
        const k = e as KeyboardEvent;
        if (k.defaultPrevented || k.key.length !== 1) return;
        k.preventDefault();
        const at = batch().selectionStart;
        setFieldValue('batchBarcodeInput', batch().value.slice(0, at) + k.key + batch().value.slice(at));
        batch().setSelectionRange(at + 1, at + 1);
    };
    const openBatch = (value: string) => {
        step(() => openModalHelper('batchScanModal'));
        setFieldValue('batchBarcodeInput', value);
        batch().focus();
    };
    const tapAt = (at: number) => { batch().setSelectionRange(at, at); step(() => batch().click()); };

    for (const pause of [300, 1500, SCANNER_LEFTOVER_MS + 500]) for (const next of [NEXT, 'SPXKH071234567']) {
        it('⛔ ចុចកណ្តាលអត្ថបទ (ឬចុងបន្ទាត់ចាស់) រួចស្កេន ' + next + ' ' + pause + 'ms ក្រោយការស្កេនមុន ➜ លេខចាស់ដដែល · លេខថ្មីនៅបន្ទាត់របស់វា', () => {
            for (const at of [0, 5, 14, 15, 20, 29]) {
                openBatch(LIST);
                scan(CODE);
                expect(fieldValue('batchBarcodeInput')).toBe(LIST + CODE + '\n');
                wait(pause);
                batch().addEventListener('keydown', nativeAt);
                tapAt(at);
                scan(next);
                batch().removeEventListener('keydown', nativeAt);
                expect([at, fieldValue('batchBarcodeInput')]).toEqual([at, LIST + CODE + '\n' + next + '\n']);
                step(() => closeModal('batchScanModal'));
                wait(5000);
            }
            expect(toasts).toEqual([]);
        });
    }

    it('⛔ ផ្ទាំងផ្សេងបើកពីលើកណ្តាលការស្កេន ➜ បញ្ជីដែលស្កេនរួចនៅគ្រប់ · លេខកាត់ត្រូវដកចេញ · ប្រាប់ឲ្យស្កេនម្ដងទៀត', () => {
        for (const cut of [2, 7, 13, CODE.length]) for (const pause of [8, 400]) for (const at of [LIST.length, 15]) {
            openBatch(LIST);
            toasts.length = 0;
            batch().addEventListener('keydown', nativeAt);
            tapAt(at);
            type(CODE.slice(0, cut), 8);
            batch().removeEventListener('keydown', nativeAt);
            const list = cut < SCANNER_SURE_CHARS ? LIST.slice(0, at) + CODE.slice(0, cut) + LIST.slice(at) : LIST + CODE.slice(0, cut);
            expect(fieldValue('batchBarcodeInput')).toBe(list);
            step(() => openModalHelper('askModal'));
            byId('askCancelBtn').focus();
            wait(pause);
            expect(scan(CODE.slice(cut)).defaultPrevented).toBe(true);
            expect([cut, pause, fieldValue('batchBarcodeInput'), toasts.filter((t) => t.includes('ស្កេនម្ដងទៀត')).length, toasts.length]).toEqual([cut, pause, LIST, 1, 1]);
            step(() => { closeModal('askModal'); closeModal('batchScanModal'); });
            wait(5000);
        }
    });

    it('⛔ ប្រអប់ Barcode មានអក្សរចាស់ ហើយបុគ្គលិកទើបកែ (Backspace · ចុច) រួចស្កេនក្នុង ២ វិនាទី ➜ Barcode ស្អាត · ប្រាប់អក្សរដែលមិនបានបញ្ចូល', () => {
        for (const touch of [() => { press('Backspace'); step(() => box().click()); }, () => step(() => box().click())]) for (const cut of [0, 3]) {
            scanned.length = 0;
            toasts.length = 0;
            box().focus();
            type('77', 120);
            touch();
            wait(900);
            type(CODE.slice(0, cut));
            wait(cut ? 400 : 0);
            scan(CODE.slice(cut));
            expect([cut, scanned.slice(), shown('(77)')]).toEqual([cut, [CODE], true]);
            wait(5000);
        }
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយកែកណ្តាលបញ្ជី ➜ អក្សរនៅកន្លែងដែលវាយ · គ្មានការរំកិល', () => {
        openBatch(LIST);
        batch().addEventListener('keydown', nativeAt);
        tapAt(5);
        type('98765432', 150);
        batch().removeEventListener('keydown', nativeAt);
        expect(fieldValue('batchBarcodeInput')).toBe('ZT000' + '98765432' + '011112222\nZT000033334444\n');
        expect(toasts).toEqual([]);
    });
});

describe('ឋ. A891 ៖ ស្កេនក្នុងប្រអប់ស្វែងរក Barcode (បញ្ជីកញ្ចប់ · ធុងសំរាម · តារាងអតិថិជន) ➜ លេខថ្មីជំនួសលេខមុន', () => {
    const places: Array<[string, () => void]> = [
        ['entryListSearchInput', () => {}],
        ['deletedSearchInput', () => step(() => openModalHelper('recentlyDeletedModal'))],
        ['customerDataTableSearchInput', () => step(() => openModalHelper('customerDataTableModal'))]
    ];
    for (const [id, open] of places) {
        const field = () => byId(id) as HTMLInputElement;

        for (const suffix of ['Enter', 'Tab']) it('⛔ #' + id + ' ៖ ស្កេនជាប់គ្នា + ' + suffix + ' ➜ ក្នុងប្រអប់មានតែលេខចុងក្រោយ · focus នៅដដែល · គ្មានការចុះបញ្ជី', () => {
            open();
            field().focus();
            for (const [code, rest] of [[CODE, 400], [NEXT, 1500], ['SPXKH071234567', 300], [CODE, 6000], [NEXT, 100]] as Array<[string, number]>) {
                scan(code, suffix);
                expect([code, field().value, document.activeElement === field()]).toEqual([code, code, true]);
                wait(rest);
            }
            expect([scanned, toasts]).toEqual([[], []]);
        });

        it('⛔ #' + id + ' ៖ លេខទូរស័ព្ទចាស់នៅក្នុងប្រអប់ (វាយ ឬចុចប្រអប់) ➜ ស្កេន ➜ មានតែ Barcode', () => {
            open();
            field().focus();
            type('0123456', 150);
            wait(SCANNER_LEFTOVER_MS + 500);
            scan(CODE);
            expect(field().value).toBe(CODE);
            wait(1000);
            step(() => field().click());
            wait(200);
            type(NEXT);
            wait(5000);
            expect([field().value, toasts]).toEqual([NEXT, []]);
        });

        it('ទិសផ្ទុយ ៖ #' + id + ' ៖ មនុស្សវាយ ឈប់ វាយបន្ត សង្កត់គ្រាប់ Tab ចេញ ➜ អក្សរទាំងអស់នៅ · focus រំកិលធម្មតា', () => {
            open();
            field().focus();
            type('77100', 140);
            wait(SCANNER_LEFTOVER_MS + 500);
            type('0030', 90);
            wait(SCANNER_LEFTOVER_MS + 500);
            press('8');
            wait(500);
            for (let i = 0; i < 3; i++) { expect(press('8', { repeat: true }).defaultPrevented).toBe(false); wait(33); }
            expect(field().value).toBe('7710000308888');
            wait(400);
            if (id === 'entryListSearchInput') expect(press('Tab').defaultPrevented).toBe(false);
            expect(toasts).toEqual([]);
        });
    }

    // ក្តារចុច Windows «ខ្មែរ» ៖ ម៉ាស៊ីនស្កេនផ្ញើគ្រាប់ US ➜ ប្រព័ន្ធប្រែវាជាអក្សរខ្មែរ
    const KHMER: Record<string, string> = { S: 'ៃ', P: 'ភ', X: 'ឃ', K: 'គ', H: 'ះ', Z: 'ឍ', T: 'ទ', A: 'ាំ', k: 'ក', a: 'ា' };
    const khmerKey = (c: string): [string, any] => /[0-9]/.test(c) ? [String.fromCharCode(0x17E0 + Number(c)), { code: 'Digit' + c }] : [KHMER[c], { code: 'Key' + c.toUpperCase(), shiftKey: /[A-Z]/.test(c) }];
    const khmerRun = (code: string, gap = 10) => { for (const c of code) { if (/[A-Z]/.test(c)) press('Shift', { shiftKey: true }); press(...khmerKey(c)); wait(gap); } };
    const native = (code: string) => Array.from(code).map((c) => khmerKey(c)[0]).join('');

    for (const [id, open] of places) {
        const field = () => byId(id) as HTMLInputElement;

        for (const suffix of ['Enter', 'Tab']) it('⛔ A945 · #' + id + ' ៖ ក្តារចុចខ្មែរ + ស្កេន + ' + suffix + ' ➜ ប្រអប់មានលេខដែលបោះពុម្ពលើកញ្ចប់', () => {
            open();
            field().focus();
            for (const [code, rest] of [['SPXKH0277100555', 400], [CODE, 6000], ['ZTA7710003087', 100], [NEXT, 1500]] as Array<[string, number]>) {
                khmerRun(code);
                press(suffix);
                step(() => {});
                expect([code, field().value, document.activeElement === field()]).toEqual([code, code, true]);
                wait(rest);
            }
            expect([scanned, toasts]).toEqual([[], []]);
        });

        it('⛔ A945 · #' + id + ' ៖ អក្សរខ្មែរដែលបុគ្គលិកទើបវាយ នៅក្នុងប្រអប់ (ឬទើបចុចប្រអប់) ➜ ស្កេន ➜ មានតែ Barcode · Bluetooth ផ្អាកពាក់កណ្តាល ក៏ពេញលេខ', () => {
            open();
            field().focus();
            khmerRun('kak', 140);
            expect(field().value).toBe(native('kak'));
            wait(SCANNER_LEFTOVER_MS + 500);
            khmerRun(CODE);
            press('Enter');
            expect(field().value).toBe(CODE);
            wait(1000);
            step(() => field().click());
            khmerRun(NEXT);
            wait(5000);
            expect([field().value, toasts]).toEqual([NEXT, []]);
            khmerRun(CODE.slice(0, 9));
            wait(400);
            khmerRun(CODE.slice(9));
            press('Enter');
            expect([field().value, toasts]).toEqual([CODE, []]);
        });

        it('⛔ A945 · #' + id + ' ៖ ម៉ាស៊ីនស្កេនផ្ញើលេខតាម keypad (key «7» · Numpad7) ហើយអក្សរចេញជាខ្មែរ ➜ ប្រអប់មាន Barcode ពេញ', () => {
            open();
            field().focus();
            for (const code of ['771SPXKH0277', 'SPXKH0277100555', '77100030SPXKH']) {
                for (const c of code) {
                    if (/[0-9]/.test(c)) press(c, { code: 'Numpad' + c });
                    else press(...khmerKey(c));
                    wait(10);
                }
                press('Enter');
                expect(field().value).toBe(code);
                wait(700);
            }
            expect([scanned, toasts]).toEqual([[], []]);
        });

        it('ទិសផ្ទុយ ៖ A945 · #' + id + ' ៖ មនុស្សវាយខ្មែរ (យឺត · លឿន · សង្កត់គ្រាប់) ឬលេខកាត់ខ្លី ➜ អក្សរនៅដូចដែលវាយ', () => {
            open();
            field().focus();
            for (const gap of [150, 95, 70]) {
                field().value = '';
                khmerRun('kakSaka7716555', gap);
                expect([gap, field().value]).toEqual([gap, native('kakSaka7716555')]);
                wait(5000);
            }
            field().value = '';
            for (let i = 0; i < 5; i++) { khmerRun('kaS', 15); wait(150); }
            expect(field().value).toBe(native('kaS'.repeat(5)));
            wait(5000);
            field().value = '';
            khmerRun('7716', 20);
            press('Enter');
            expect([field().value, toasts]).toEqual([native('7716'), []]);
        });
    }

    it('ទិសផ្ទុយ ៖ ក្តារចុចខ្មែរ ➜ អក្សរដែលមនុស្សវាយក្នុងប្រអប់ស្វែងរកមិនត្រូវបម្លែង', () => {
        const field = byId('entryListSearchInput') as HTMLInputElement;
        field.focus();
        for (const [k, code] of [['១', 'Digit1'], ['២', 'Digit2'], ['ក', 'KeyK']]) { expect(press(k, { code }).defaultPrevented).toBe(false); wait(150); }
        expect(field.value).toBe('១២ក');
    });
});

describe('ឌ. A892 ៖ ចុចអេក្រង់ចំពេលម៉ាស៊ីនស្កេនកំពុងបញ្ជូនលេខ ➜ Barcode នៅពេញ', () => {
    const LIST = 'ZT000011112222\nZT000033334444\n';
    const CUTS = [1, 2, 3, 5, 8, 13, CODE.length];
    const batch = () => byId('batchBarcodeInput') as HTMLTextAreaElement;
    const count = () => byId('batchScanCount')!.textContent;
    // `late` ៖ browser ហៅ click ក្រោយគ្រាប់ចុចដែលមកក្រោយម្រាម (ពេលវេលារបស់ click ចាស់ជាងគ្រាប់ចុច)
    let late = 0;
    const tap = (el: Element, ms = 4) => {
        wait(ms);
        const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'timeStamp', { value: clock - late });
        step(() => { el.dispatchEvent(ev); });
        wait(4);
        return ev;
    };
    const blur = () => (document.activeElement as HTMLElement | null)?.blur();
    const label = (text: string) => Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes(text)) as HTMLButtonElement;
    // តួអក្សរចូលត្រង់ caret ឬជំនួសអក្សរដែលជ្រើស ដូច browser ពិត
    const nativeAt = (e: Event) => {
        const k = e as KeyboardEvent;
        const field = e.target as HTMLInputElement;
        const typed = k.key === 'Enter' && field === (batch() as unknown) ? '\n' : k.key;
        if (k.defaultPrevented || typed.length !== 1) return;
        k.preventDefault();
        const from = field.selectionStart ?? field.value.length;
        const to = field.selectionEnd ?? from;
        field.value = field.value.slice(0, from) + typed + field.value.slice(to);
        field.setSelectionRange(from + 1, from + 1);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const openBatch = (value: string) => {
        step(() => openModalHelper('batchScanModal'));
        setFieldValue('batchBarcodeInput', value);
        batch().focus();
        batch().setSelectionRange(value.length, value.length);
        batch().addEventListener('keydown', nativeAt);
    };
    const closeBatch = () => { batch().removeEventListener('keydown', nativeAt); step(() => { if (uiState.modalStack.includes('batchScanModal')) closeModal('batchScanModal'); }); wait(5000); };

    for (const [who, ua, points] of [['ទូរស័ព្ទ', IPAD, 5], ['កុំព្យូទ័រ', WINDOWS, 0]] as Array<[string, string, number]>) for (const suffix of ['Enter', 'Tab']) {
        it('⛔ ទំព័រស្កេន · ' + who + ' + ' + suffix + ' ៖ ចុចលើទំព័រ ឬ «បញ្ជូន» កណ្តាលការស្កេន ➜ បញ្ជូន Barcode ពេញម្តងគត់', () => {
            device(ua, points, points > 0);
            for (const on of ['page', 'button']) for (const cut of CUTS) for (late of [0, 15]) {
                scanned.length = 0;
                toasts.length = 0;
                blur();
                type(CODE.slice(0, cut), 8);
                blur();
                tap(on === 'page' ? byId('pageEntry')! : label('បញ្ជូន'));
                scan(CODE.slice(cut), suffix, 8);
                expect([on, cut, late, scanned.slice(), box().value, toasts.slice()]).toEqual([on, cut, late, [CODE], '', []]);
                wait(5000);
            }
            late = 0;
        });
    }

    it('⛔ ផ្ទាំងកញ្ចប់បើក · focus នៅ COD ៖ ចុចក្នុងផ្ទាំងកណ្តាលការស្កេន ➜ Barcode ពេញចូលជួរ · COD នៅដដែល', () => {
        const queued = vi.spyOn(batchScan, 'queueScannedCode').mockReturnValue(true);
        step(() => { scanState.pendingBarcode = NEXT; openModalHelper('phoneModal'); });
        const cod = byId('modalCodInput') as HTMLInputElement;
        for (const cut of CUTS) {
            queued.mockClear();
            setFieldValue('modalCodInput', '2.5');
            cod.focus();
            type(CODE.slice(0, cut), 8);
            blur();
            tap(byId('phoneModal')!.querySelector('h3')!);
            scan(CODE.slice(cut), 'Enter', 8);
            wait(5000);
            expect([cut, queued.mock.calls.map((c) => c[0]), cod.value, toasts]).toEqual([cut, [CODE], '2.5', []]);
        }
    });

    it('⛔ ☰ បើក ៖ ចុចផ្ទៃក្រោយបិទវាកណ្តាលការស្កេន ➜ Barcode ពេញ', () => {
        for (const cut of CUTS) {
            scanned.length = 0;
            step(() => { uiState.drawerOpen = true; });
            type(CODE.slice(0, cut), 8);
            tap(byId('drawerBackdrop'));
            expect(uiState.drawerOpen).toBe(false);
            scan(CODE.slice(cut), 'Enter', 8);
            expect([cut, scanned.slice(), toasts]).toEqual([cut, [CODE], []]);
            wait(5000);
        }
    });

    it('⛔ «📋 បញ្ចូលច្រើន» ៖ ចុចកណ្តាលបញ្ជីពេលម៉ាស៊ីនកំពុងបញ្ជូន ➜ លេខចាស់ និងថ្មីពេញទាំងអស់', () => {
        for (const suffix of ['Enter', 'Tab']) for (const at of [0, 5, 14, 20, 29]) for (const cut of CUTS) {
            openBatch(LIST);
            type(CODE.slice(0, cut), 8);
            batch().setSelectionRange(at, at);
            tap(batch());
            scan(CODE.slice(cut), suffix, 8);
            expect([suffix, at, cut, fieldValue('batchBarcodeInput'), count()]).toEqual([suffix, at, cut, LIST + CODE + '\n', '3 Barcode']);
            closeBatch();
        }
        expect(toasts).toEqual([]);
    });

    it('⛔ «📋 បញ្ចូលច្រើន» ៖ ចុច ២ ដងជ្រើសលេខចាស់ (អក្សរពណ៌ខៀវ) រួចស្កេន ➜ លេខចាស់មិនបាត់', () => {
        for (const [from, to] of [[0, 14], [15, 29], [0, LIST.length]]) for (const pause of [300, SCANNER_LEFTOVER_MS + 500]) {
            openBatch(LIST);
            wait(pause);
            batch().setSelectionRange(from, to);
            tap(batch());
            wait(300);
            scan(CODE, 'Enter', 8);
            expect([from, pause, fieldValue('batchBarcodeInput'), count()]).toEqual([from, pause, LIST + CODE + '\n', '3 Barcode']);
            closeBatch();
        }
    });

    it('⛔ «📋 បញ្ចូលច្រើន» ៖ ចុច «▶️ ចាប់ផ្តើម» · «បិទ» កណ្តាលការស្កេន ➜ លេខកាត់មិនចូល · ចុចម្តងទៀតក្រោយស្កេនចប់ ➜ ដំណើរការ', () => {
        for (const text of ['ចាប់ផ្តើម', 'បិទ']) for (const cut of CUTS) {
            scanned.length = 0;
            openBatch(LIST);
            const button = Array.from(byId('batchScanModal').querySelectorAll('button')).find((b) => (b.textContent || '').includes(text))!;
            type(CODE.slice(0, cut), 8);
            tap(button);
            expect([text, cut, uiState.modalStack.includes('batchScanModal')]).toEqual([text, cut, true]);
            scan(CODE.slice(cut), 'Enter', 8);
            expect([text, cut, fieldValue('batchBarcodeInput'), scanned.slice()]).toEqual([text, cut, LIST + CODE + '\n', []]);
            wait(400);
            expect(tap(button).defaultPrevented).toBe(false);
            expect([text, cut, uiState.modalStack.includes('batchScanModal'), scanned.slice(0, 1)]).toEqual([text, cut, false, text === 'បិទ' ? [] : ['ZT000011112222']]);
            step(() => batchScan.resetBatchScan());
            closeBatch();
        }
    });

    it('⛔ ចុចប្រអប់ស្វែងរក ឬចុចចេញពីវា កណ្តាលការស្កេន ➜ Barcode ពេញនៅកន្លែងដែលការស្កេនចាប់ផ្តើម · អក្សរក្នុងប្រអប់ផ្សេងនៅដដែល', () => {
        const search = byId('entryListSearchInput') as HTMLInputElement;
        for (const cut of CUTS) {
            scanned.length = 0;
            blur();
            search.value = '012';
            type(CODE.slice(0, cut), 8);
            search.focus();
            expect([cut, tap(search).defaultPrevented], 'ការចុចចូលប្រអប់វាយ មិនត្រូវលុបចោល').toEqual([cut, false]);
            scan(CODE.slice(cut), 'Enter', 8);
            expect(['to search', cut, scanned.slice(), box().value, search.value]).toEqual(['to search', cut, [CODE], '', '012']);
            wait(5000);
            scanned.length = 0;
            search.focus();
            search.value = '';
            type(CODE.slice(0, cut), 8);
            blur();
            tap(byId('pageEntry')!);
            scan(CODE.slice(cut), 'Enter', 8);
            expect(['from search', cut, scanned.slice(), box().value, search.value]).toEqual(['from search', cut, [], '', CODE]);
            wait(5000);
        }
        expect(toasts).toEqual([]);
    });

    it('⛔ ផ្ទាំង «📋 បញ្ចូលច្រើន» បិទដោយ Back កណ្តាលការស្កេន ➜ លេខកាត់មិនបើកជាកញ្ចប់ · បញ្ជីនៅដដែល · ប្រាប់ឲ្យស្កេនម្ដងទៀត', () => {
        for (const cut of CUTS.slice(1)) {
            toasts.length = 0;
            openBatch(LIST);
            type(CODE.slice(0, cut), 8);
            step(() => closeModal('batchScanModal'));
            blur();
            scan(CODE.slice(cut), 'Enter', 8);
            expect([cut, scanned.slice(), box().value, fieldValue('batchBarcodeInput'), count(), toasts.filter((t) => t.includes('ស្កេនម្ដងទៀត')).length, toasts.length]).toEqual([cut, [], '', LIST, '2 Barcode', 1, 1]);
            closeBatch();
        }
    });

    it('⛔ ទំព័រទិន្នន័យ ៖ ចុចប្រអប់ស្វែងរកកណ្តាលការស្កេន ➜ លេខកាត់មិនចូលប្រអប់ · ប្រាប់ម្តងឲ្យស្កេននៅទំព័រស្កេន', () => {
        step(() => { uiState.currentAppPage = 'data'; });
        const search = byId('searchPhoneInput') as HTMLInputElement;
        for (const cut of CUTS.slice(1)) for (const suffix of ['Enter', 'Tab']) {
            toasts.length = 0;
            blur();
            search.value = '';
            type(CODE.slice(0, cut), 8);
            search.focus();
            tap(search);
            expect(scan(CODE.slice(cut), suffix, 8).defaultPrevented).toBe(true);
            expect([cut, suffix, search.value, scanned, toasts.length, shown('ទំព័រស្កេន')]).toEqual([cut, suffix, '', [], 1, true]);
            wait(5000);
        }
        type('0123', 120);
        expect(search.value).toBe('0123');
    });

    for (const typed of ['0961', '77100000308751']) it('⛔ ស្វែងរក «' + typed + '» គ្មាន Enter/Tab ➜ ផ្ទាំងប្តូរ ➜ ការស្កេនបន្ទាប់ចូលកន្លែងថ្មីពេញ · ប្រអប់ស្វែងរកមិនប្រែ', () => {
        const search = byId('entryListSearchInput') as HTMLInputElement;
        search.focus();
        type(typed, 8);
        wait(640);
        openBatch('');
        blur();
        for (const code of [CODE, '7710']) scan(code, 'Tab', 2);
        expect([fieldValue('batchBarcodeInput'), count(), search.value, toasts]).toEqual([CODE + '\n7710\n', '2 Barcode', typed, []]);
        closeBatch();
        for (const [id, modal] of [['deletedSearchInput', 'recentlyDeletedModal'], ['customerDataTableSearchInput', 'customerDataTableModal']]) {
            wait(5000);
            scanned.length = 0;
            step(() => openModalHelper(modal));
            const field = byId(id) as HTMLInputElement;
            field.value = '';
            field.focus();
            type(typed, 8);
            wait(640);
            step(() => closeModal(modal));
            blur();
            scan(NEXT, 'Tab', 2);
            expect([id, scanned.slice(), field.value, toasts]).toEqual([id, [NEXT], typed, []]);
        }
    });

    it('ទិសផ្ទុយ ៖ ផ្ទាំងបើកចំពេលម៉ាស៊ីនស្កេនកំពុងបញ្ជូនលេខទៅប្រអប់ស្វែងរក ➜ លេខដែលនៅសល់មិនក្លាយជា Barcode', () => {
        for (const cut of [2, 4, 9]) {
            toasts.length = 0;
            const search = byId('entryListSearchInput') as HTMLInputElement;
            search.value = '';
            search.focus();
            type(CODE.slice(0, cut), 8);
            openBatch('');
            blur();
            scan(CODE.slice(cut), 'Tab', 8);
            expect([cut, fieldValue('batchBarcodeInput'), scanned, toasts.length]).toEqual([cut, '', [], 1]);
            closeBatch();
            wait(5000);
        }
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយ រួចចុចប៊ូតុង · ចុច រួចស្កេន ➜ ការចុចដំណើរការ ហើយការស្កេនពេញ', () => {
        box().focus();
        type('7710', 120);
        expect(tap(label('បញ្ជូន'), 60).defaultPrevented).toBe(false);
        expect(scanned).toEqual(['7710']);
        wait(700);
        blur();
        scan(CODE);
        expect(scanned).toEqual(['7710', CODE]);
        expect(tap(label('បញ្ជូន'), 200).defaultPrevented).toBe(false);
        type(NEXT, 10);
        expect(tap(label('បញ្ជូន'), SCANNER_SUFFIX_GAP_MS + 50).defaultPrevented).toBe(false);
        expect(scanned).toEqual(['7710', CODE, NEXT]);
        wait(300);
        blur();
        scan(CODE);
        expect([scanned, toasts]).toEqual([['7710', CODE, NEXT, CODE], []]);
    });
});
