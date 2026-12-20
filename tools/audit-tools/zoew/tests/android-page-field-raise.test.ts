/**
 * ⛔ វីដេអូម្ចាស់គម្រោង (Android · APK និង PWA · 2.50.289) ៖ «ពេលបើក keyboard រុញ ទាញ ទំព័រកើតឡើងទៀតហើយ»។
 *    រូបដកពីវីដេអូ (១០–១៥ រូប/វិនាទី) ៖
 *    (១) «🔎 មើលលេខ» ៖ ប្រអប់វាយ Barcode ចប់ ~៦២% នៃអេក្រង់ (ក្រោមរបារម៉ាស៊ីនព្រីន ⚡) ➜ keyboard ខ្មែរបាំង ➜ App ទុកឲ្យ Chromium ➜
 *        ទំព័រទាំងមូល និង navbar រុញឡើង (~៤០% អេក្រង់) ~០.៤ វិនាទី ➜ ទាញចុះវិញ ➜ ប្រអប់នៅក្រោម keyboard។
 *    (២) កាមេរ៉ាបើក ៖ ប្រអប់ស្វែងរកក្នុងតារាង (កញ្ចប់ · Locker) នៅក្រោមកាមេរ៉ា ➜ ផ្ទាំងមិនបង្រួម (កាមេរ៉ានៅ) ➜ ទុកឲ្យ Chromium ➜
 *        ទំព័រ និង navbar រុញឡើង · របា Tab អណ្តែតលើ keyboard ➜ ចុះវិញពេល keyboard បិទ។
 * ⛔ ច្បាប់ (Android APK · Chrome · ទូរស័ព្ទ < 992 · គ្មានប្រអប់) ៖ ចុចប្រអប់វាយ Barcode ឬប្រអប់ស្វែងរកតារាង (កាមេរ៉ាបើក) ដែល keyboard នឹងបាំង ➜
 *    App ចាប់ (preventDefault + focus({ preventScroll })) ហើយលើក **`#appPages`** ត្រឹមតែត្រូវការ ➜ document មិនប៉ះ · navbar នៅនឹង ·
 *    keyboard ស្ងប់ខ្ពស់ជាងការប៉ាន់ ➜ លើកបន្ថែម (APK ៖ WebView បង្រួម ➜ បន្ទាត់ = innerHeight) · blur ➜ ចុះវិញ ·
 *    ចុចថយក្រោយបិទ keyboard (ប្រអប់នៅ focus) ➜ ចុះវិញ ហើយការចុចបន្ទាប់ចាប់ម្តងទៀត · iOS មិនប្រែ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import * as modalKeyboard from '../../../../ZoeW/src/app/behaviors/modal-keyboard';
import { listenIOSSearchFocus } from '../../../../ZoeW/src/app/behaviors/ios-viewport';
import { listenEntrySearchPanel } from '../../../../ZoeW/src/app/behaviors/entry-search';
import { refTo } from '../../../../ZoeW/src/app/refs';

const NAV_BOTTOM = 110;
const PLAIN_SIDE_H = 420;
const CAMERA_SIDE_H = 560;
const FIELD_AT = 380;
const FIELD_H = 33;
const VIEW_H = 682;
const W = 393;
const H = 852;
const KB = 360;

const listeners: Array<[EventTarget, string, any, any]> = [];
const disposers: Array<() => void> = [];
let vv: EventTarget & { height: number; offsetTop: number; scale: number };
let box: HTMLElement;
let pages: HTMLElement;
let side: HTMLElement;
let main: HTMLElement;
let scanner: HTMLInputElement;
let search: HTMLInputElement;
let locker: HTMLInputElement;
let st = 0;
let writes = 0;
let clock = 10000;
let scrollTo: ReturnType<typeof vi.spyOn>;
let layoutH = H;

function scope() {
    return {
        disposed: false,
        listen(target: EventTarget | null | undefined, type: string, handler: any, options?: any) {
            if (!target) return;
            target.addEventListener(type, handler, options);
            listeners.push([target, type, handler, options]);
        },
        every() {}, onLoad() {}, onDispose(fn: () => void) { disposers.push(fn); }, dispose() {}
    } as any;
}

function rect(top: number, height: number) {
    return { top, bottom: top + height, left: 0, right: W, width: W, height, x: 0, y: top, toJSON() {} } as DOMRect;
}

const camera = () => scanState.isCameraScanning;
const sideH = () => (uiState.entryPanelCollapsed ? 0 : camera() ? CAMERA_SIDE_H : PLAIN_SIDE_H);
const viewH = () => VIEW_H - (H - layoutH);
const maxScroll = () => sideH() + VIEW_H - viewH();

function setAndroid(on: boolean) {
    Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: on ? { mobile: true, platform: 'Android', brands: [] } : undefined });
}

function setIOSStandalone(on: boolean) {
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: on ? true : undefined });
    Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: (p: string, v: string) => on && p === '-webkit-touch-callout' && v === 'none' } });
}

function setApk(on: boolean) {
    (window as any).Capacitor = on ? { isNativePlatform: () => true, getPlatform: () => 'android' } : undefined;
}

function touch(type: string, target: EventTarget, y: number, active: number) {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    const t = { identifier: 1, clientX: 50, clientY: y, target };
    Object.defineProperty(ev, 'touches', { value: Array.from({ length: active }, () => t) });
    Object.defineProperty(ev, 'changedTouches', { value: [t] });
    Object.defineProperty(ev, 'timeStamp', { value: clock });
    target.dispatchEvent(ev);
    return ev;
}

function tap(target: EventTarget, y = 500) {
    touch('touchstart', target, y, 1);
    clock += 80;
    return touch('touchend', target, y, 0);
}

function keyboard(inset: number) {
    vv.height = layoutH - inset;
    vv.dispatchEvent(new Event('resize'));
}

function shrinkWebView(inset: number) {
    layoutH = H - inset;
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: layoutH });
    uiState.keyboardOpen = inset > 0;
    vv.height = layoutH;
    window.dispatchEvent(new Event('resize'));
    vv.dispatchEvent(new Event('resize'));
}

function remember(inset: number) {
    localStorage.setItem('zoew_keyboard_inset_v1', JSON.stringify({ [W + 'x' + H + '|text']: inset }));
}

const settle = () => vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
const bottomOf = (el: HTMLElement) => el.getBoundingClientRect().bottom;

beforeEach(() => {
    vi.useFakeTimers();
    clock = 10000;
    st = 0;
    writes = 0;
    layoutH = H;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: H });
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: W });
    vv = Object.assign(new EventTarget(), { height: H, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    setIOSStandalone(false);
    setAndroid(true);
    setApk(false);
    scanState.isCameraScanning = false;
    scanState.isCameraStarting = false;
    uiState.keyboardOpen = false;
    uiState.isModalOpen = false;
    uiState.modalDisplay = {};
    uiState.currentAppPage = 'entry';
    uiState.entryPanelCollapsed = false;
    uiState.entrySearchActive = false;
    box = document.createElement('div');
    box.innerHTML = '<div id="appPages"><section id="entrySideSection">' +
        '<div class="scanner-input-wrapper"><span class="icon">⚡</span><input type="text" id="hwScannerInput"></div></section>' +
        '<section id="entryMainSection"><input type="text" id="entryListSearchInput"><input type="text" id="lockerListSearchInput"></section></div>';
    document.body.append(box);
    pages = box.querySelector('#appPages') as HTMLElement;
    side = box.querySelector('#entrySideSection') as HTMLElement;
    main = box.querySelector('#entryMainSection') as HTMLElement;
    scanner = box.querySelector('#hwScannerInput') as HTMLInputElement;
    search = box.querySelector('#entryListSearchInput') as HTMLInputElement;
    locker = box.querySelector('#lockerListSearchInput') as HTMLInputElement;
    const snap = (v: number) => (uiState.panelGliding ? v : (Math.abs(sideH() - v) < v ? sideH() : 0));
    Object.defineProperty(pages, 'scrollTop', {
        configurable: true,
        get() { st = snap(Math.min(Math.max(0, st), maxScroll())); return st; },
        set(v: number) { writes++; st = snap(Math.min(Math.max(0, Number(v) || 0), maxScroll())); }
    });
    Object.defineProperty(pages, 'clientHeight', { configurable: true, get: viewH });
    Object.defineProperty(pages, 'scrollHeight', { configurable: true, get: () => sideH() + VIEW_H });
    pages.getBoundingClientRect = () => rect(NAV_BOTTOM, viewH());
    side.getBoundingClientRect = () => rect(NAV_BOTTOM - pages.scrollTop, sideH());
    main.getBoundingClientRect = () => rect(NAV_BOTTOM + sideH() - pages.scrollTop, VIEW_H);
    scanner.getBoundingClientRect = () => (uiState.entryPanelCollapsed ? rect(0, 0) : rect(NAV_BOTTOM + FIELD_AT - pages.scrollTop, FIELD_H));
    search.getBoundingClientRect = () => rect(main.getBoundingClientRect().top + 40, 40);
    locker.getBoundingClientRect = () => rect(main.getBoundingClientRect().top + 40, 40);
    for (const el of [side, main]) {
        (el as any).animate = () => ({ finished: Promise.resolve(), playState: 'running', pause() {}, play() {}, cancel() {} });
    }
    refTo('appPages')(pages);
    refTo('entrySideSection')(side);
    refTo('entryMainSection')(main);
    refTo('hwScannerInput')(scanner);
    refTo('entryListSearchInput')(search);
    refTo('lockerListSearchInput')(locker);
    modalKeyboard.listenModalKeyboard(scope());
    listenEntrySearchPanel(scope());
    listenIOSSearchFocus(scope());
});

afterEach(() => {
    disposers.splice(0).forEach((fn) => fn());
    listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
    for (const name of ['appPages', 'entrySideSection', 'entryMainSection', 'hwScannerInput', 'entryListSearchInput', 'lockerListSearchInput'] as const) refTo(name)(null);
    box.remove();
    setAndroid(false);
    setApk(false);
    setIOSStandalone(false);
    scanState.isCameraScanning = false;
    scanState.isCameraStarting = false;
    uiState.keyboardOpen = false;
    uiState.currentAppPage = 'data';
    uiState.entryPanelCollapsed = false;
    uiState.entrySearchActive = false;
    try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('⛔ Android ៖ ប្រអប់ទំព័រដែល keyboard នឹងបាំង ➜ App លើក #appPages (ទំព័រ និង navbar មិនរុញ ទាញ)', () => {
    it('⛔ វីដេអូ (១) Chrome ៖ ប្រអប់វាយ Barcode ចប់ក្រោមបន្ទាត់ keyboard ➜ ចាប់ · focus({ preventScroll }) · #appPages ឡើង · document មិនប៉ះ', () => {
        remember(KB);
        const line = H - KB;
        expect(bottomOf(scanner) + modalKeyboard.MODAL_KEYBOARD_GAP_PX).toBeGreaterThan(line);
        const focus = vi.spyOn(scanner, 'focus');
        const end = tap(scanner);
        expect(end.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(scanner);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(pages.scrollTop).toBe(NAV_BOTTOM + FIELD_AT + FIELD_H + modalKeyboard.MODAL_KEYBOARD_GAP_PX - line);
        keyboard(KB);
        settle();
        expect(bottomOf(scanner) + modalKeyboard.MODAL_KEYBOARD_GAP_PX).toBeLessThanOrEqual(line);
        expect(scanner.getBoundingClientRect().top).toBeGreaterThanOrEqual(NAV_BOTTOM);
        expect(uiState.panelGliding).toBe(true);
        expect(scrollTo).not.toHaveBeenCalled();
    });

    it('⛔ វីដេអូ (២) កាមេរ៉ាបើក ៖ ប្រអប់ស្វែងរកតារាងកញ្ចប់ · Locker ➜ ចាប់ · #appPages ឡើង · ផ្ទាំងមិនបង្រួម (កាមេរ៉ានៅ)', () => {
        remember(KB);
        scanState.isCameraScanning = true;
        for (const field of [search, locker]) {
            const end = tap(field, 720);
            expect(end.defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(field);
            expect(uiState.entryPanelCollapsed).toBe(false);
            keyboard(KB);
            settle();
            expect(pages.scrollTop).toBeGreaterThan(0);
            expect(bottomOf(field) + modalKeyboard.MODAL_KEYBOARD_GAP_PX).toBeLessThanOrEqual(H - KB);
            expect(field.getBoundingClientRect().top).toBeGreaterThanOrEqual(NAV_BOTTOM);
            field.blur();
            expect(pages.scrollTop).toBe(0);
            keyboard(0);
            settle();
        }
        expect(scrollTo).not.toHaveBeenCalled();
    });

    it('⛔ keyboard ស្ងប់ខ្ពស់ជាងការប៉ាន់ (ធ្លាប់វាស់ ៣៦០ · ពិត ៤០០) ➜ លើកបន្ថែម មិនចុះ', () => {
        remember(KB);
        tap(scanner);
        const first = pages.scrollTop;
        keyboard(400);
        expect(pages.scrollTop).toBe(first);
        settle();
        expect(bottomOf(scanner) + modalKeyboard.MODAL_KEYBOARD_GAP_PX).toBeLessThanOrEqual(H - 400);
        const raised = pages.scrollTop;
        keyboard(380);
        settle();
        expect(pages.scrollTop).toBe(raised);
    });

    it('⛔ blur ➜ #appPages ចុះវិញត្រឹមចំនួនដែលលើក · snap បើកវិញ', () => {
        remember(KB);
        tap(scanner);
        keyboard(KB);
        settle();
        expect(pages.scrollTop).toBeGreaterThan(0);
        scanner.blur();
        expect(pages.scrollTop).toBe(0);
        vi.advanceTimersByTime(2000);
        expect(uiState.panelGliding).toBe(false);
    });

    it('⛔ ចុចថយក្រោយ (keyboard បិទ · ប្រអប់នៅ focus) ➜ ចុះវិញ · snap បើកវិញ · ចុចប្រអប់ម្តងទៀត ➜ ចាប់ · លើកម្តងទៀត', () => {
        remember(KB);
        tap(scanner);
        keyboard(KB);
        settle();
        expect(pages.scrollTop).toBeGreaterThan(0);
        keyboard(0);
        expect(pages.scrollTop).toBeGreaterThan(0);
        settle();
        expect(document.activeElement).toBe(scanner);
        expect(pages.scrollTop).toBe(0);
        vi.advanceTimersByTime(2000);
        expect(uiState.panelGliding).toBe(false);
        const end = tap(scanner);
        expect(end.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(scanner);
        expect(pages.scrollTop).toBeGreaterThan(0);
        expect(scrollTo).not.toHaveBeenCalled();
    });

    it('⛔ APK ៖ keyboard ចាប់ផ្តើម (WebView រក្សាកម្ពស់) ➜ WebView បង្រួម (keyboardOpen) ➜ ប្រអប់នៅពីលើបាត WebView · keyboard បិទ ➜ ចុះវិញ', () => {
        setApk(true);
        remember(KB);
        const end = tap(scanner);
        expect(end.defaultPrevented).toBe(true);
        keyboard(KB);
        shrinkWebView(400);
        settle();
        expect(bottomOf(scanner) + modalKeyboard.MODAL_KEYBOARD_GAP_PX).toBeLessThanOrEqual(window.innerHeight);
        expect(scanner.getBoundingClientRect().top).toBeGreaterThanOrEqual(NAV_BOTTOM);
        expect(pages.scrollTop).toBeGreaterThan(0);
        shrinkWebView(0);
        settle();
        expect(pages.scrollTop).toBe(0);
        vi.advanceTimersByTime(2000);
        expect(uiState.panelGliding).toBe(false);
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់នៅពីលើ keyboard ➜ ចាប់ដូចមុន · #appPages មិនរំកិល', () => {
        remember(300);
        const end = tap(scanner);
        expect(end.defaultPrevented).toBe(true);
        keyboard(300);
        settle();
        expect(writes).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ កាមេរ៉ាបិទ ➜ ប្រអប់ស្វែងរកតារាងបង្រួមផ្ទាំងដូចមុន (មិនលើក #appPages ដោយផ្លូវនេះ)', () => {
        remember(KB);
        const end = tap(search, 720);
        expect(end.defaultPrevented).toBe(true);
        expect(uiState.entryPanelCollapsed).toBe(true);
        keyboard(KB);
        settle();
        expect(pages.scrollTop).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ ផ្ទាំងបើក ➜ ប្រអប់ទំព័រមិនចាប់ · #appPages មិនរំកិល', () => {
        remember(KB);
        uiState.isModalOpen = true;
        const end = tap(scanner);
        expect(end.defaultPrevented).toBe(false);
        expect(writes).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ browser មិនមែន Android មិនមែន iOS standalone ➜ មិនប៉ះ', () => {
        setAndroid(false);
        remember(KB);
        scanState.isCameraScanning = true;
        expect(tap(scanner).defaultPrevented).toBe(false);
        expect(tap(search, 720).defaultPrevented).toBe(false);
        expect(writes).toBe(0);
    });
});
