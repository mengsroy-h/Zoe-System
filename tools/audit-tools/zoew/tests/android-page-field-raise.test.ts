/**
 * ⛔ វីដេអូម្ចាស់គម្រោង (APK · PWA Android · ទូរស័ព្ទ 1440×3200) ៖ «បញ្ហា ពេល បើក keyboard រុញ ទាញ ទំព័រកើតឡើងទៀតហើយ apk និង PWA android iOS ក៏ដូចគ្នា»។
 *    រូបដកពីវីដេអូ (១០ រូប/វិនាទី · មិនបានមើលវីដេអូផ្ទាល់) ៖ ទំព័រស្កេន · កាមេរ៉ាកំពុងស្កេន ➜ ចុចប្រអប់ស្វែងរកបញ្ជីកញ្ចប់ ឬបញ្ជី Locker
 *    (ឬប្រអប់វាយ Barcode ក្នុង «🔎 មើលលេខ» ដែលកាតព្រីនស្លាករុញចុះ) ➜ APK ៖ ទំព័រទាំងមូលរអិលឡើងតាម keyboard (navbar ចេញ · ខ្លឹមសារនៅក្រោមរបាម៉ោង)
 *    ~០,៦ វិ. ➜ keyboard ឡើងដល់ ➜ ទំព័រធ្លាក់ត្រឡប់ ➜ ប្រអប់វាយលាក់ក្រោម keyboard · PWA ៖ navbar ចេញ (visual viewport រំកិល)។
 *    មូលហេតុ ៖ WebView ≥ 139 បង្រួម visual viewport តាម IME insets ដូច Chrome (developer.android.com · Understand window insets in WebView)
 *    ➜ Chromium រំកិល visual viewport (ScrollFocusedEditableElementIntoView) ពេល keyboard បាំងប្រអប់ ➜ `KeyboardOpenHold` ចប់ ➜ WebView បង្រួម
 *    ➜ ការរំកិលនោះបាត់ ហើយ `#appPages` មិនបានរំកិល។ ប្រអប់ស្វែងរកពេលកាមេរ៉ាស្កេន ត្រូវទុកឲ្យ browser (មិនបង្រួមផ្ទាំងដើម្បីកុំលាក់កាមេរ៉ា) ·
 *    ប្រអប់វាយ Barcode ចាប់តែពេលនៅពីលើបន្ទាត់ keyboard ➜ ពេល keyboard នឹងបាំង គ្មានអ្នកណាលើក `#appPages` លើ Android ទេ។
 * ⛔ ច្បាប់ (Android APK · Chrome និង iOS standalone · ទូរស័ព្ទ < 992 · គ្មានផ្ទាំង) ៖ ប្រអប់វាយទំព័រ (Barcode · ស្វែងរក tab ស្កេនដែលមិនរើ) ដែល keyboard
 *    នឹងបាំង ➜ App ចាប់ការចុច (preventDefault + focus({ preventScroll })) ហើយលើក **`#appPages`** ត្រឹមតែត្រូវការមុន keyboard មកដល់ (snap ផ្អាក ·
 *    កាមេរ៉ានៅមើលឃើញ ⛔ មិនបង្រួមផ្ទាំង) ➜ browser គ្មានអ្វីត្រូវរំកិល · keyboard ស្ងប់ (visual viewport ឬ WebView បង្រួម) ➜ លើកបន្ថែមបើនៅបាំង ·
 *    Chromium រំកិល visual viewport ក្នុង `PAGE_PAN_GUARD_MS` ក្រោយ focus (គ្មានម្រាមដៃ) ➜ ទាញត្រឡប់កំពូល + លើក `#appPages` ជំនួស · blur ➜ ចុះវិញ ·
 *    ការលើកនឹងហួស `.page-main` ឬគ្មានចន្លោះ ➜ ទុកឲ្យ browser ដូចមុន។
 *    ⛔ សំណើម្ចាស់ ៖ «មិនចង់អោយ ទំព័រ រុញឡើងទាំងមូលទេ … ត្រូវរុញលឹបចូលក្រោម header» ➜ តែ `#appPages` រមូរ (ខ្លឹមសាររអិលចូលក្រោម navbar) ·
 *    navbar · document · visual viewport នៅនឹង · ប្រអប់មិនឡើងក្រោម navbar។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import * as modalKeyboard from '../../../../ZoeW/src/app/behaviors/modal-keyboard';
import { listenIOSSearchFocus } from '../../../../ZoeW/src/app/behaviors/ios-viewport';
import { listenEntrySearchPanel } from '../../../../ZoeW/src/app/behaviors/entry-search';
import { refTo } from '../../../../ZoeW/src/app/refs';

const NAV_BOTTOM = 110;
const SIDE_H = 520;
const SCANNER_AT = 330;
const FIELD_H = 33;
const SEARCH_AT = 40;
const SEARCH_H = 40;
const VIEW_H = 804;
const W = 411;
const H = 914;
const KB = 332;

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
let scannerAt = SCANNER_AT;
let clock = 10000;
let reveals = 0;
let capacitor: any;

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

let sideHeight = SIDE_H;
let viewH = VIEW_H;
let screenH = H;
const sideH = () => (uiState.entryPanelCollapsed ? 0 : sideHeight);

function setIOSStandalone(on: boolean) {
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: on ? true : undefined });
    Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: (p: string, v: string) => on && p === '-webkit-touch-callout' && v === 'none' } });
}

function setChromeAndroid(on: boolean) {
    Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: on ? { mobile: true, platform: 'Android', brands: [] } : undefined });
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

function tap(target: HTMLElement) {
    const y = target.getBoundingClientRect().top + 5;
    touch('touchstart', target, y, 1);
    clock += 80;
    return touch('touchend', target, y, 0);
}

function keyboard(inset: number, offsetTop = 0) {
    vv.height = window.innerHeight - inset;
    vv.offsetTop = offsetTop;
    vv.dispatchEvent(new Event('resize'));
}

function pan(offsetTop: number) {
    vv.offsetTop = offsetTop;
    vv.dispatchEvent(new Event('scroll'));
}

function remember(inset: number) {
    localStorage.setItem('zoew_keyboard_inset_v1', JSON.stringify({ [W + 'x' + screenH + '|text']: inset }));
}

const bottom = (el: HTMLElement) => el.getBoundingClientRect().bottom + modalKeyboard.PAGE_KEYBOARD_GAP_PX;

beforeEach(() => {
    vi.useFakeTimers();
    clock = 10000;
    st = 0;
    writes = 0;
    reveals = 0;
    scannerAt = SCANNER_AT;
    sideHeight = SIDE_H;
    viewH = VIEW_H;
    screenH = H;
    capacitor = (window as any).Capacitor;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: H });
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: W });
    vv = Object.assign(new EventTarget(), { height: H, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    document.documentElement.scrollIntoView = (() => { reveals++; vv.offsetTop = 0; }) as any;
    setIOSStandalone(false);
    setChromeAndroid(false);
    setApk(false);
    uiState.isModalOpen = false;
    uiState.modalDisplay = {};
    uiState.keyboardOpen = false;
    uiState.currentAppPage = 'entry';
    uiState.entryPanelCollapsed = false;
    uiState.entrySearchActive = false;
    viewState.entryModeShown = 'parcel';
    scanState.isCameraScanning = true;
    box = document.createElement('div');
    box.innerHTML = '<div id="appPages"><section id="entrySideSection"><input type="text" id="hwScannerInput"></section>' +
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
        get() { st = snap(Math.min(Math.max(0, st), sideH())); return st; },
        set(v: number) { writes++; st = snap(Math.min(Math.max(0, Number(v) || 0), sideH())); }
    });
    Object.defineProperty(pages, 'clientHeight', { configurable: true, get: () => viewH });
    Object.defineProperty(pages, 'scrollHeight', { configurable: true, get: () => sideH() + viewH });
    pages.getBoundingClientRect = () => rect(NAV_BOTTOM, viewH);
    side.getBoundingClientRect = () => rect(NAV_BOTTOM - pages.scrollTop, sideH());
    main.getBoundingClientRect = () => rect(NAV_BOTTOM + sideH() - pages.scrollTop, viewH);
    scanner.getBoundingClientRect = () => (uiState.entryPanelCollapsed ? rect(0, 0) : rect(NAV_BOTTOM + scannerAt - pages.scrollTop, FIELD_H));
    search.getBoundingClientRect = () => rect(main.getBoundingClientRect().top + SEARCH_AT, SEARCH_H);
    locker.getBoundingClientRect = () => rect(main.getBoundingClientRect().top + SEARCH_AT + 60, SEARCH_H);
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
    (document.activeElement as HTMLElement | null)?.blur?.();
    disposers.splice(0).forEach((fn) => fn());
    listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
    for (const name of ['appPages', 'entrySideSection', 'entryMainSection', 'hwScannerInput', 'entryListSearchInput', 'lockerListSearchInput'] as const) refTo(name)(null);
    box.remove();
    delete (document.documentElement as any).scrollIntoView;
    setIOSStandalone(false);
    setChromeAndroid(false);
    (window as any).Capacitor = capacitor;
    scanState.isCameraScanning = false;
    uiState.keyboardOpen = false;
    uiState.isModalOpen = false;
    uiState.currentAppPage = 'data';
    uiState.entryPanelCollapsed = false;
    uiState.entrySearchActive = false;
    viewState.entryModeShown = 'parcel';
    try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('⛔ វីដេអូ APK ៖ កាមេរ៉ាកំពុងស្កេន ➜ ចុចប្រអប់ស្វែងរក ➜ #appPages ឡើងមុន keyboard · ផ្ទាំងមិនបង្រួម · ទំព័រមិនរអិល មិនធ្លាក់', () => {
    it('⛔ ស្វែងរកបញ្ជីកញ្ចប់ ➜ ចាប់ · focus({ preventScroll }) · លើកត្រឹមបន្ទាត់ keyboard ដែលធ្លាប់វាស់ · WebView បង្រួម (KeyboardOpenHold ចប់) ➜ នៅមើលឃើញ · blur ➜ ចុះវិញ', () => {
        setApk(true);
        remember(KB);
        const line = H - KB;
        expect(bottom(search)).toBeGreaterThan(line);
        const focus = vi.spyOn(search, 'focus');
        const end = tap(search);
        expect(end.defaultPrevented).toBe(true);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(document.activeElement).toBe(search);
        expect(uiState.entryPanelCollapsed).toBe(false);
        expect(uiState.panelGliding).toBe(true);
        expect(bottom(search)).toBe(line);
        expect(side.getBoundingClientRect().top).toBeLessThan(NAV_BOTTOM);
        expect(search.getBoundingClientRect().top).toBeGreaterThanOrEqual(NAV_BOTTOM);
        expect(vv.offsetTop).toBe(0);
        expect(side.getBoundingClientRect().bottom).toBeGreaterThan(NAV_BOTTOM + 200);
        keyboard(KB);
        vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
        expect(bottom(search)).toBeLessThanOrEqual(line);
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: line });
        uiState.keyboardOpen = true;
        keyboard(0);
        vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
        expect(bottom(search)).toBeLessThanOrEqual(window.innerHeight);
        expect(reveals).toBe(0);
        search.blur();
        expect(pages.scrollTop).toBe(0);
        vi.advanceTimersByTime(2000);
        expect(uiState.panelGliding).toBe(false);
    });

    it('⛔ ស្វែងរកបញ្ជី Locker (Chrome · PWA) ➜ ដូចគ្នា · កាមេរ៉ានៅមើលឃើញ', () => {
        setChromeAndroid(true);
        viewState.entryModeShown = 'locker';
        remember(KB);
        const end = tap(locker);
        expect(end.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(locker);
        expect(uiState.entryPanelCollapsed).toBe(false);
        expect(bottom(locker)).toBe(H - KB);
        expect(side.getBoundingClientRect().bottom).toBeGreaterThan(NAV_BOTTOM);
    });

    it('⛔ keyboard ពិតធំជាងការប៉ាន់ (keyboard ខ្មែរ) ➜ WebView បង្រួមរួច ➜ លើកបន្ថែមត្រឹមបាត WebView · មិនដែលចុះ', () => {
        setApk(true);
        remember(KB);
        tap(search);
        const first = pages.scrollTop;
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: H - 380 });
        uiState.keyboardOpen = true;
        keyboard(0);
        expect(pages.scrollTop).toBe(first);
        vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
        expect(bottom(search)).toBe(H - 380);
        expect(pages.scrollTop).toBeGreaterThan(first);
    });

    it('⛔ មិនទាន់ធ្លាប់វាស់ keyboard ➜ ប៉ាន់ ៤៥% (ទូរស័ព្ទ) ➜ នៅតែលើកមុន keyboard មកដល់', () => {
        setApk(true);
        const end = tap(search);
        expect(end.defaultPrevented).toBe(true);
        expect(bottom(search)).toBeLessThanOrEqual(H - Math.round(H * modalKeyboard.PAGE_TAP_PHONE_KEYBOARD_RATIO));
    });
});

describe('⛔ វីដេអូ ៖ ប្រអប់វាយ Barcode ដែល keyboard នឹងបាំង (កាតព្រីនស្លាករុញចុះ) ➜ Android លើក #appPages ដូច iPhone', () => {
    it('⛔ Chrome Android ➜ ចាប់ · លើក · navbar នៅនឹង (visual viewport មិនប៉ះ)', () => {
        setChromeAndroid(true);
        scanState.isCameraScanning = false;
        scannerAt = 470;
        remember(KB);
        expect(bottom(scanner)).toBeGreaterThan(H - KB);
        const end = tap(scanner);
        expect(end.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(scanner);
        expect(bottom(scanner)).toBe(H - KB);
        expect(reveals).toBe(0);
        scanner.blur();
        expect(pages.scrollTop).toBe(0);
    });

    it('⛔ APK ➜ ដូចគ្នា', () => {
        setApk(true);
        scannerAt = 470;
        remember(KB);
        expect(tap(scanner).defaultPrevented).toBe(true);
        expect(bottom(scanner)).toBe(H - KB);
    });
});

function click(target: HTMLElement) {
    clock += 30;
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    target.dispatchEvent(down);
    const up = new MouseEvent('click', { bubbles: true, cancelable: true });
    target.dispatchEvent(up);
    return { down: down.defaultPrevented, click: up.defaultPrevented };
}

function scannerCard() {
    const card = document.createElement('div');
    card.id = 'hardwareScannerBox';
    card.innerHTML = '<label for="hwScannerInput" id="hardwareScannerLabel">ស្កេន Barcode</label>' +
        '<div class="scanner-input-wrapper"><span class="icon">⚡</span></div>' +
        '<button type="button" class="btn-submit-barcode">បញ្ជូន</button>' +
        '<div class="upload-fallback-row"><label class="file-upload-btn" for="fileInput">📁</label><input type="file" id="fileInput"></div>';
    side.append(card);
    const wrapper = card.querySelector('.scanner-input-wrapper') as HTMLElement;
    wrapper.prepend(scanner);
    return {
        card,
        label: card.querySelector('#hardwareScannerLabel') as HTMLElement,
        wrapper,
        icon: card.querySelector('.icon') as HTMLElement,
        send: card.querySelector('.btn-submit-barcode') as HTMLElement,
        file: card.querySelector('.file-upload-btn') as HTMLElement
    };
}

describe('⛔ វីដេអូ IMG_957 ៖ កាមេរ៉ាបើក · ប្រអប់វាយ Barcode មាន keyboard ➜ ប៉ះក្នុងកាតប្រអប់វាយ តែក្រៅប្រអប់ ➜ ទំព័រលោតចុះឡើង', () => {
    /*
     * រូបដកពីវីដេអូ (មិនបានមើលវីដេអូផ្ទាល់) ៖ ប៉ះស្លាក · ⚡ · ចន្លោះកាត ➜ focusout (#appPages ចុះ) ➜ ស្លាក focus ប្រអប់ម្ដងទៀត
     * ➜ Chromium រំកិលទៅប្រអប់ (header ឡើង) ➜ លើកម្ដងទៀត ➜ ទំព័រ snap ទៅបញ្ជី ប្រអប់លាក់ក្រោម header ខណៈ keyboard នៅបើក។
     * ⛔ ច្បាប់ ៖ ប្រអប់ focus ➜ ប៉ះផ្នែកកាតដែលមិនមែនជាប៊ូតុង (ស្លាក · ⚡ · ចន្លោះ) ➜ mousedown · click សំយោគលើផ្នែកនោះត្រូវលេប (មិន blur · ស្លាកមិន focus ម្ដងទៀត)
     *    ➜ ប្រអប់នៅ focus · keyboard នៅ · #appPages មិនរំកិល · ចុចសំយោគដែល browser តម្រង់ទៅប្រអប់ផ្ទាល់ (ប្តូរទីតាំង caret) ➜ មិនប៉ះ ·
     *    ប្រអប់មិនទាន់ focus ➜ focus + លើក ដូចប៉ះប្រអប់ផ្ទាល់ · ប៊ូតុង «បញ្ជូន» · «📁 យក Barcode ពីរូបភាព» ➜ មិនចាប់ (ធ្វើការដូចដើម) · iPhone មិនប៉ះ។
     */
    it('⛔ Chrome Android ៖ ប្រអប់ focus ហើយលើករួច ➜ ប៉ះស្លាក · ⚡ · ចន្លោះកាត ➜ មិន blur · scrollTop ដដែល · គ្មាន focus ម្ដងទៀត', () => {
        setChromeAndroid(true);
        scannerAt = 470;
        remember(KB);
        const parts = scannerCard();
        expect(tap(scanner).defaultPrevented).toBe(true);
        keyboard(KB);
        vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
        const raised = pages.scrollTop;
        expect(raised).toBeGreaterThan(0);
        const blurs = vi.fn();
        scanner.addEventListener('blur', blurs);
        const focus = vi.spyOn(scanner, 'focus');
        const before = writes;
        for (const part of [parts.label, parts.icon, parts.wrapper, parts.card]) {
            expect(modalKeyboard.pageFieldPartOf(part)).toBe(scanner);
            expect(tap(part).defaultPrevented).toBe(false);
            expect(click(part)).toEqual({ down: true, click: true });
            expect(document.activeElement).toBe(scanner);
        }
        tap(parts.wrapper);
        expect(click(scanner)).toEqual({ down: false, click: false });
        clock += 2000;
        expect(click(parts.label)).toEqual({ down: false, click: false });
        expect(blurs).not.toHaveBeenCalled();
        expect(focus).not.toHaveBeenCalled();
        expect(pages.scrollTop).toBe(raised);
        expect(writes).toBe(before);
        expect(bottom(scanner)).toBeLessThanOrEqual(H - KB);
        expect(scanner.getBoundingClientRect().top).toBeGreaterThanOrEqual(NAV_BOTTOM);
        expect(vv.offsetTop).toBe(0);
    });

    it('⛔ APK ៖ ដូចគ្នា (WebView បង្រួមរួច)', () => {
        setApk(true);
        scannerAt = 470;
        remember(KB);
        const parts = scannerCard();
        tap(scanner);
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: H - KB });
        uiState.keyboardOpen = true;
        keyboard(0);
        vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
        const raised = pages.scrollTop;
        tap(parts.label);
        expect(click(parts.label)).toEqual({ down: true, click: true });
        tap(parts.icon);
        expect(click(parts.icon)).toEqual({ down: true, click: true });
        expect(document.activeElement).toBe(scanner);
        expect(pages.scrollTop).toBe(raised);
    });

    it('⛔ ប្រអប់មិនទាន់ focus ➜ ប៉ះស្លាក ➜ ចាប់ · focus({ preventScroll }) · លើកមុន keyboard ដូចប៉ះប្រអប់ផ្ទាល់', () => {
        setChromeAndroid(true);
        scannerAt = 470;
        remember(KB);
        const parts = scannerCard();
        const focus = vi.spyOn(scanner, 'focus');
        expect(tap(parts.label).defaultPrevented).toBe(true);
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(document.activeElement).toBe(scanner);
        expect(bottom(scanner)).toBe(H - KB);
        expect(reveals).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ ប៊ូតុង «បញ្ជូន» · ស្លាក «📁» · ប្រអប់ផ្សេង ➜ មិនចាប់', () => {
        setChromeAndroid(true);
        scannerAt = 470;
        remember(KB);
        const parts = scannerCard();
        tap(scanner);
        for (const other of [parts.send, parts.file, search]) expect(modalKeyboard.pageFieldPartOf(other)).toBe(null);
        expect(tap(parts.send).defaultPrevented).toBe(false);
        expect(click(parts.send)).toEqual({ down: false, click: false });
        expect(tap(parts.file).defaultPrevented).toBe(false);
        expect(click(parts.file)).toEqual({ down: false, click: false });
        expect(modalKeyboard.pageFieldPartOf(scanner)).toBe(null);
    });

    it('iPhone standalone ៖ ប្រអប់ focus · keyboard បង្ហាញ ➜ ចុចស្លាក ➜ touchend មិនចាប់ · mousedown · click លើស្លាកលេប · ប្រអប់ផ្ទាល់ (caret) មិនប៉ះ · ផ្ទាំងបើក · កុំព្យូទ័រ ➜ មិនចាប់', () => {
        const parts = scannerCard();
        expect(modalKeyboard.pageFieldPartOf(parts.label)).toBe(null);
        setIOSStandalone(true);
        expect(modalKeyboard.pageFieldPartOf(parts.label)).toBe(scanner);
        scanner.focus();
        keyboard(KB);
        expect(tap(parts.label).defaultPrevented).toBe(false);
        expect(click(parts.label)).toEqual({ down: true, click: true });
        expect(document.activeElement).toBe(scanner);
        tap(parts.label);
        expect(click(scanner)).toEqual({ down: false, click: false });
        keyboard(0);
        scanner.blur();
        setIOSStandalone(false);
        setChromeAndroid(true);
        expect(modalKeyboard.pageFieldPartOf(parts.label)).toBe(scanner);
        uiState.isModalOpen = true;
        expect(modalKeyboard.pageFieldPartOf(parts.label)).toBe(null);
    });
});

describe('⛔ សំណើម្ចាស់ ៖ «កុំអោយកន្លែងវាយ ប្រអប់វាយ បាំងពីក្រោម keyboard» · «វាស់គ្រប់ករណី» ➜ វាស់គ្រប់ទីតាំងប្រអប់ × keyboard × APK · Chrome · iPhone', () => {
    /*
     * ប្រអប់វាយ Barcode (`.page-side` ៣៨០–៦៤០ · កាមេរ៉ាបើក/បិទ) និងប្រអប់ស្វែងរកបញ្ជី (`.page-main` · កាមេរ៉ាបើក) នៅគ្រប់ទីតាំង × keyboard ២៨–៥២% ×
     * ធ្លាប់វាស់/មិនទាន់វាស់ × អេក្រង់ ៧៤០–៩១៤ × APK (WebView បង្រួម) · Chrome · iPhone standalone ➜ បើប្រអប់អាចនៅចន្លោះ navbar និង keyboard បាន ៖
     * App ចាប់ការចុចជានិច្ច (មិនទុកឲ្យ browser រុញទំព័រទាំងមូល) ➜ keyboard ស្ងប់ ➜ ប្រអប់នៅពីលើ keyboard ពិត · កំពូលនៅក្រោម navbar ·
     * visual viewport ០ · blur ➜ ចុះវិញ ០។ mutation ៖ បិទការលើក `.page-main` ឬការលើកបន្ថែមពេល keyboard ស្ងប់ ➜ FAIL។
     */
    it('⛔ គ្រប់ករណីដែលអាចធ្វើបាន ➜ ប្រអប់មិនដែលបាំងក្រោម keyboard · navbar · visual viewport នៅនឹង', () => {
        const misses: string[] = [];
        const native: string[] = [];
        let cases = 0;
        const reset = () => {
            (document.activeElement as HTMLElement | null)?.blur?.();
            vi.advanceTimersByTime(2000);
            uiState.keyboardOpen = false;
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: screenH });
            keyboard(0);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
            st = 0;
            uiState.entryPanelCollapsed = false;
            clock += 5000;
        };
        for (const screen of [740, 800, 873, 914]) for (const side of [380, 440, 520, 640]) for (const os of ['APK', 'Chrome', 'iPhone'] as const) {
            const apk = os === 'APK';
            screenH = screen;
            viewH = screen - NAV_BOTTOM - 56;
            reset();
            for (const kbRatio of [0.28, 0.33, 0.38, 0.43, 0.47, 0.52]) {
                const kb = Math.round(screenH * kbRatio);
                for (const learned of [true, false]) {
                    for (const kind of ['scanner-live', 'scanner-off', 'search'] as const) {
                        const spots = kind === 'search' ? [SEARCH_AT] : [120, 200, 280, 330, 380, 430, 470, 490, 560, 600].filter((y) => y + FIELD_H + 12 <= side);
                        sideHeight = side;
                        for (const at of spots) {
                            setApk(apk);
                            setChromeAndroid(os === 'Chrome');
                            setIOSStandalone(os === 'iPhone');
                            scanState.isCameraScanning = kind !== 'scanner-off';
                            if (learned) remember(kb); else try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
                            scannerAt = kind === 'search' ? SCANNER_AT : at;
                            const field = kind === 'search' ? search : scanner;
                            const line = screenH - kb;
                            const possible = line - modalKeyboard.MODAL_KEYBOARD_GAP_PX - FIELD_H - 10 >= NAV_BOTTOM + modalKeyboard.PAGE_RAISE_TOP_MARGIN_PX;
                            if (!possible) { reset(); continue; }
                            cases++;
                            const caught = tap(field).defaultPrevented;
                            if (!caught && os === 'iPhone') {
                                field.focus();
                                native.push(screen + '/' + side + '/' + kb + '/' + kind + '@' + at);
                                reset();
                                continue;
                            }
                            if (apk) {
                                keyboard(kb);
                                vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
                                Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: line });
                                uiState.keyboardOpen = true;
                                keyboard(0);
                            } else {
                                keyboard(kb);
                            }
                            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
                            const r = field.getBoundingClientRect();
                            const tag = 'screen ' + screen + ' · side ' + side + ' · ' + os + ' kb ' + kb + (learned ? ' ធ្លាប់វាស់' : ' ប៉ាន់') + ' ' + kind + ' @' + at;
                            if (document.activeElement !== field) misses.push(tag + ' ៖ បាត់ focus');
                            else if (r.bottom + modalKeyboard.MODAL_KEYBOARD_GAP_PX > line) misses.push(tag + ' ៖ បាំងក្រោម keyboard (បាត ' + r.bottom + ' > ' + line + ')');
                            else if (r.top < NAV_BOTTOM) misses.push(tag + ' ៖ ឡើងក្រោម navbar ' + r.top);
                            else if (vv.offsetTop !== 0) misses.push(tag + ' ៖ visual viewport រំកិល ' + vv.offsetTop);
                            field.blur();
                            if (pages.scrollTop !== 0) misses.push(tag + ' ៖ blur មិនចុះវិញ ' + pages.scrollTop);
                            reset();
                        }
                    }
                }
            }
        }
        setIOSStandalone(false);
        expect(cases).toBeGreaterThan(3000);
        expect(misses).toEqual([]);
        expect(native).toEqual([]);
    }, 20000);
});

describe('⛔ Chromium រំកិល visual viewport ក្រោយ focus (navbar ចេញ) ➜ ទាញត្រឡប់កំពូល ហើយលើក #appPages ជំនួស', () => {
    it('⛔ keyboard ពិតធំជាងការប៉ាន់ ➜ visual viewport រំកិល ➜ offsetTop ០ · ប្រអប់នៅពីលើ keyboard ពិត', () => {
        setChromeAndroid(true);
        remember(250);
        tap(search);
        const first = pages.scrollTop;
        keyboard(KB, 0);
        pan(90);
        expect(reveals).toBe(1);
        expect(vv.offsetTop).toBe(0);
        expect(pages.scrollTop).toBeGreaterThan(first);
        expect(bottom(search)).toBeLessThanOrEqual(H - KB);
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់លើកមិនបាន (keyboard ពិតធំពេក) ➜ ការរំកិលរបស់ Chromium នៅដដែល (ទាញត្រឡប់នឹងលាក់ប្រអប់)', () => {
        setChromeAndroid(true);
        remember(250);
        tap(search);
        const first = pages.scrollTop;
        keyboard(760, 0);
        pan(400);
        expect(reveals).toBe(0);
        expect(vv.offsetTop).toBe(400);
        expect(pages.scrollTop).toBe(first);
    });

    it('ទិសផ្ទុយ ៖ ម្រាមដៃកំពុងអូស · ហួស PAGE_PAN_GUARD_MS · iOS · ប្រអប់មិនមែនទំព័រ ➜ មិនទាញ', () => {
        setChromeAndroid(true);
        remember(KB);
        tap(search);
        keyboard(KB, 0);
        touch('touchstart', document.body, 300, 1);
        pan(60);
        expect(reveals).toBe(0);
        touch('touchend', document.body, 300, 0);
        clock += modalKeyboard.PAGE_PAN_GUARD_MS + 1;
        pan(70);
        expect(reveals).toBe(0);
        search.blur();
        const other = document.createElement('input');
        document.body.append(other);
        other.focus();
        clock += 10;
        pan(80);
        expect(reveals).toBe(0);
        other.remove();
    });
});

describe('⛔ iPhone standalone ៖ កាមេរ៉ាកំពុងស្កេន ➜ ប្រអប់ស្វែងរកលើក #appPages ដូចគ្នា (iOS លែងរំកិល document)', () => {
    it('⛔ ចាប់ · លើក · ផ្ទាំងមិនបង្រួម · document មិនប៉ះ', () => {
        setIOSStandalone(true);
        const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
        remember(KB);
        const end = tap(search);
        expect(end.defaultPrevented).toBe(true);
        expect(uiState.entryPanelCollapsed).toBe(false);
        expect(bottom(search)).toBe(H - KB);
        expect(scrollTo).not.toHaveBeenCalled();
        expect(reveals).toBe(0);
    });
});

describe('ទិសផ្ទុយ', () => {
    it('កាមេរ៉ាមិនស្កេន ➜ ផ្ទាំងបង្រួមដូចមុន (ios-viewport) ➜ App មិនលើក #appPages', () => {
        setApk(true);
        scanState.isCameraScanning = false;
        remember(KB);
        const end = tap(search);
        expect(end.defaultPrevented).toBe(true);
        expect(uiState.entryPanelCollapsed).toBe(true);
        expect(pages.scrollTop).toBe(0);
    });

    it('ការលើកនឹងហួស .page-main (keyboard ធំពេក) ➜ ទុកឲ្យ browser · #appPages មិនរំកិល', () => {
        setApk(true);
        remember(760);
        expect(tap(search).defaultPrevented).toBe(false);
        expect(writes).toBe(0);
    });

    it('ផ្ទាំងបើក · អេក្រង់ធំ (≥ 992) · កុំព្យូទ័រ ➜ មិនចាប់ · មិនរំកិល', () => {
        setApk(true);
        remember(KB);
        uiState.isModalOpen = true;
        expect(tap(search).defaultPrevented).toBe(false);
        uiState.isModalOpen = false;
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1180 });
        expect(tap(search).defaultPrevented).toBe(false);
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: W });
        setApk(false);
        expect(tap(search).defaultPrevented).toBe(false);
        expect(writes).toBe(0);
    });

    it('ប្រអប់នៅពីលើ keyboard រួច ទុកចន្លោះ PAGE_KEYBOARD_GAP_PX ➜ ចាប់ (preventScroll) តែ #appPages មិនរំកិល', () => {
        setChromeAndroid(true);
        remember(170);
        expect(bottom(search)).toBeLessThanOrEqual(H - 170);
        expect(tap(search).defaultPrevented).toBe(true);
        expect(writes).toBe(0);
    });

    it('ប្រអប់នៅពីលើ keyboard តែជិតពេក (ចន្លោះ < PAGE_KEYBOARD_GAP_PX) ➜ លើកឲ្យមានចន្លោះស្រួលភ្នែក', () => {
        setChromeAndroid(true);
        const tight = H - Math.ceil(search.getBoundingClientRect().bottom + modalKeyboard.MODAL_KEYBOARD_GAP_PX + 4);
        remember(tight);
        const line = H - tight;
        expect(search.getBoundingClientRect().bottom + modalKeyboard.MODAL_KEYBOARD_GAP_PX).toBeLessThanOrEqual(line);
        expect(bottom(search)).toBeGreaterThan(line);
        expect(tap(search).defaultPrevented).toBe(true);
        expect(bottom(search)).toBe(line);
    });
});
