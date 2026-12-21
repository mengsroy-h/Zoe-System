/**
 * ⛔ សំណើម្ចាស់គម្រោង ៖ «ដោះស្រាយបញ្ហា ញ័រ ពេលចុច ∧/∨ tab បញ្ចូលកញ្ចប់ … សូមវាស់ជាក់ស្តែង»។
 *    ការវាស់ 🔬 លើ iPhone (App លើ Home Screen · PR #499) ៖ ∨ ពីប្រអប់ Barcode ទៅប្រអប់ស្វែងរកបញ្ជីកញ្ចប់ (កាមេរ៉ាបិទ) ➜ ផ្ទាំងបង្រួម
 *    ប្រអប់រអិល 434 ➜ 107 (`PANEL_SEARCH_GLIDE` ៖ រង់ចាំស៊ុមហូរ + 280ms ≈ 440ms) ➜ ~120ms ក្រោយ focus iOS ចាប់ផ្តើមរំកិលទំព័រ
 *    (visual viewport ដល់ ១១ px · document ១–៦ px) ខណៈប្រអប់នៅរអិល ➜ `restoreIOSDocumentScroll()` ទាញត្រឡប់រាល់ frame ➜ ញ័រ
 *    (មិនទាញត្រឡប់ ➜ iOS រុញទំព័រទាំង header ៦៤ px)។ ប្លង់កាតមុន liquid glass (3cac379) ញ័រដដែល ➜ មិនមែនមូលហេតុ។
 *    ការសាក ៖ គ្មានការរអិល ➜ ០ ការរំកិល · រអិល 90ms គ្មានការរង់ចាំស៊ុម ➜ ០ ការរំកិល (ម្ចាស់គម្រោងជ្រើស ៖ «v2 ល្អ»)។
 * ⛔ ច្បាប់ ៖ iPhone standalone · ផ្ទាំងស្កេនបង្រួមសម្រាប់ប្រអប់ស្វែងរក (∧/∨ · ការចុច · focus ដោយកូដ) ➜ `ENTRY_SEARCH_IOS_GLIDE`
 *    (< 110ms · មិនរង់ចាំស៊ុម ➜ ចប់មុន iOS ពិនិត្យ) ដូច v2 ដែលម្ចាស់សាក (2.50.292 ដំបូងប្រើតែ ∧/∨ ➜ ម្ចាស់ ៖ នៅញ័រ) ·
 *    ការបើកផ្ទាំងវិញ · Android · Safari tab ➜ `PANEL_SEARCH_GLIDE` ដដែល។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { PANEL_SEARCH_GLIDE, endPanelGlideSnapPause, stopPanelGlide } from '../../../../ZoeW/src/app/behaviors/panel-motion';
import { ENTRY_SEARCH_IOS_GLIDE, ENTRY_SEARCH_IOS_GLIDE_MS, entrySearchBlurred, entrySearchFocused, listenEntrySearchPanel } from '../../../../ZoeW/src/app/behaviors/entry-search';
import { listenIOSSearchFocus } from '../../../../ZoeW/src/app/behaviors/ios-viewport';

const IOS_PAN_START_MS = 110;
const realInnerWidth = window.innerWidth;
const listeners: Array<[EventTarget, string, any, any]> = [];
const disposers: Array<() => void> = [];
let pages: HTMLElement;
let side: HTMLElement;
let main: HTMLElement;
let entryInput: HTMLInputElement;
let lockerInput: HTMLInputElement;
let timings: Array<{ duration: number; easing: string }>;
let paused: number;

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

function setIOSStandalone(on: boolean) {
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: on ? true : undefined });
    Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: (p: string, v: string) => on && p === '-webkit-touch-callout' && v === 'none' } });
}

function touch(type: string, target: EventTarget, t: number, active: number) {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    const p = { identifier: 1, clientX: 100, clientY: 450, target };
    Object.defineProperty(ev, 'touches', { value: active ? [p] : [] });
    Object.defineProperty(ev, 'changedTouches', { value: [p] });
    Object.defineProperty(ev, 'timeStamp', { value: t });
    target.dispatchEvent(ev);
    return ev;
}

beforeEach(() => {
    timings = [];
    paused = 0;
    vi.stubGlobal('requestAnimationFrame', () => 1);
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    pages = document.createElement('div');
    side = document.createElement('div');
    main = document.createElement('div');
    entryInput = document.createElement('input');
    lockerInput = document.createElement('input');
    main.append(entryInput, lockerInput);
    pages.append(side, main);
    document.body.appendChild(pages);
    (main as any).getBoundingClientRect = () => {
        const top = uiState.entryPanelCollapsed ? 70 : 400;
        return { top, bottom: top + 300, left: 0, right: 390, width: 390, height: 300 };
    };
    (main as any).animate = (_k: any[], timing: any) => {
        timings.push(timing);
        const a: any = {
            playState: 'running', finished: new Promise<void>(() => {}),
            pause() { paused++; a.playState = 'paused'; }, play() { a.playState = 'running'; }, cancel() { a.playState = 'idle'; }
        };
        return a;
    };
    refTo('appPages')(pages);
    refTo('entrySideSection')(side);
    refTo('entryMainSection')(main);
    refTo('entryListSearchInput')(entryInput);
    refTo('lockerListSearchInput')(lockerInput);
    uiState.currentAppPage = 'entry';
    uiState.entryPanelCollapsed = false;
    viewState.entryModeShown = 'parcel';
    scanState.isCameraScanning = false;
    scanState.isCameraStarting = false;
    listenEntrySearchPanel(scope());
    setIOSStandalone(true);
});

afterEach(() => {
    stopPanelGlide(main);
    endPanelGlideSnapPause();
    listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
    disposers.splice(0).forEach((fn) => fn());
    ['appPages', 'entrySideSection', 'entryMainSection', 'entryListSearchInput', 'lockerListSearchInput'].forEach((n: any) => refTo(n)(null));
    pages.remove();
    uiState.entryPanelCollapsed = false;
    uiState.entrySearchActive = false;
    uiState.currentAppPage = 'data';
    setIOSStandalone(false);
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realInnerWidth });
    vi.unstubAllGlobals();
});

describe('iPhone ៖ ∧/∨ ទៅប្រអប់ស្វែងរក tab ស្កេន ➜ ការរអិលចប់មុន iOS រំកិលទំព័រ', () => {
    it('⛔ ការរអិល ∧/∨ ខ្លីជាងពេល iOS ចាប់ផ្តើមរំកិល (~120ms វាស់ · ទុក 110ms) · មិនរង់ចាំស៊ុម · ខ្សែកោងដូចការរអិលស្វែងរក', () => {
        expect(ENTRY_SEARCH_IOS_GLIDE.duration).toBe(ENTRY_SEARCH_IOS_GLIDE_MS);
        expect(ENTRY_SEARCH_IOS_GLIDE_MS).toBeLessThan(IOS_PAN_START_MS);
        expect(ENTRY_SEARCH_IOS_GLIDE.holdUntilFramesFlow).toBe(false);
        expect(ENTRY_SEARCH_IOS_GLIDE.easing).toBe(PANEL_SEARCH_GLIDE.easing);
    });

    it('⛔ iPhone standalone ៖ focus មិនមែនពីការចុច (∨ ពី Barcode) ➜ បង្រួម ហើយរអិល ENTRY_SEARCH_IOS_GLIDE ភ្លាម (មិន pause)', () => {
        entryInput.focus();
        entrySearchFocused();
        expect(uiState.entryPanelCollapsed).toBe(true);
        expect(timings).toEqual([{ duration: ENTRY_SEARCH_IOS_GLIDE_MS, easing: PANEL_SEARCH_GLIDE.easing }]);
        expect(paused).toBe(0);
    });

    it('⛔ tab Locker ដូចគ្នា (ប្រអប់ស្វែងរកបញ្ជី Locker)', () => {
        viewState.entryModeShown = 'locker';
        lockerInput.focus();
        entrySearchFocused();
        expect(uiState.entryPanelCollapsed).toBe(true);
        expect(timings).toEqual([{ duration: ENTRY_SEARCH_IOS_GLIDE_MS, easing: PANEL_SEARCH_GLIDE.easing }]);
    });

    it('⛔ iPhone ៖ ចុចប្រអប់ដោយម្រាមដៃ ➜ preventScroll + ការរអិលលឿនដូចគ្នា (v2 ដែលម្ចាស់សាក)', () => {
        listenIOSSearchFocus(scope());
        touch('touchstart', entryInput, 1000, 1);
        const end = touch('touchend', entryInput, 1100, 0);
        expect(end.defaultPrevented).toBe(true);
        expect(uiState.entryPanelCollapsed).toBe(true);
        expect(timings).toEqual([{ duration: ENTRY_SEARCH_IOS_GLIDE_MS, easing: PANEL_SEARCH_GLIDE.easing }]);
        expect(paused).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ ចាកចេញពីប្រអប់ទទេ ➜ ផ្ទាំងបើកវិញដោយការរអិលស្វែងរកដើម', () => {
        vi.useFakeTimers();
        try {
            entrySearchFocused();
            timings.length = 0;
            entrySearchBlurred();
            vi.advanceTimersByTime(200);
            expect(uiState.entryPanelCollapsed).toBe(false);
            expect(timings).toEqual([{ duration: PANEL_SEARCH_GLIDE.duration, easing: PANEL_SEARCH_GLIDE.easing }]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('ទិសផ្ទុយ ៖ Android · Safari tab (មិនមែន standalone) ➜ ការរអិលស្វែងរកដើម', () => {
        setIOSStandalone(false);
        entrySearchFocused();
        expect(uiState.entryPanelCollapsed).toBe(true);
        expect(timings).toEqual([{ duration: PANEL_SEARCH_GLIDE.duration, easing: PANEL_SEARCH_GLIDE.easing }]);
        expect(paused).toBe(1);
    });

    it('ទិសផ្ទុយ ៖ កាមេរ៉ាកំពុងស្កេន ➜ មិនបង្រួម មិនរអិល (ប្រអប់វាយទំព័រ ៖ android-page-field-raise.test.ts)', () => {
        scanState.isCameraScanning = true;
        try {
            entrySearchFocused();
            expect(uiState.entryPanelCollapsed).toBe(false);
            expect(timings).toEqual([]);
        } finally {
            scanState.isCameraScanning = false;
        }
    });

    it('ទិសផ្ទុយ ៖ ផ្ទាំងបង្រួមរួច ➜ គ្មានការរអិលថ្មី · ស្វែងរកសកម្ម', () => {
        uiState.entryPanelCollapsed = true;
        entrySearchFocused();
        expect(timings).toEqual([]);
        expect(uiState.entrySearchActive).toBe(true);
    });
});
