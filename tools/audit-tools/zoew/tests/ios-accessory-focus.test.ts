/**
 * ⛔ រាយការណ៍ម្ចាស់គម្រោង (iPhone App លើ Home Screen) ៖ «ពេលចុចសញ្ញា ចុះមកប្រអប់បន្ទាប់របស់ keyboard PgUp/PgDn លោតទំព័រ» —
 *    ទំព័រស្កេន (Barcode) · ផ្ទាំងលេខទូរស័ព្ទ/COD · ផ្ទាំងផ្សេង។
 *    WebKit ៖ ∨/∧ លើរបារពីលើ keyboard (`accessoryTab:` ➜ `WebPage::focusNextFocusedElement`) ហៅ `element->focus()` **គ្មាន preventScroll** ➜
 *    `_zoomToRevealFocusedElement` (iPhone ៖ `forceScroll:[self requiresAccessoryView]`) រំកិលទំព័រជានិច្ច ទោះប្រអប់មើលឃើញរួចក៏ដោយ ➜ App ទាញត្រឡប់ ➜ លោត។
 *    ព័ត៌មាន focus ដែលផ្ញើទៅ UI process (`PendingFocusedElementUpdate.options.preventScroll`) យកពីការហៅ `elementDidFocus` ដំបូងរបស់ធាតុនោះ ៖
 *    ព្រឹត្តិការណ៍ `focus` រត់មុនជូនដំណឹង client (`DispatchFocusEventBeforeNotifyingClient`) ➜ `focus({ preventScroll: true })` ក្នុងព្រឹត្តិការណ៍ `focus`
 *    (`elementDidRefocus`) ក្លាយជាព័ត៌មាននោះ ហើយការជូនដំណឹងដើម (គ្មាន preventScroll) ត្រូវបោះចោល (`m_focusedElement == element` + keyboard បង្ហាញ)។
 *    តេស្តនេះក្លែងច្បាប់នោះ (`wk`) លើ App ពិត ៖ ∨/∧ ពេល keyboard បង្ហាញ ➜ preventScroll ទៅដល់ WebKit ➜ ទំព័រមិនរំកិល។
 *    ទិសផ្ទុយ ៖ គ្មាន keyboard (keyboard រឹង ៖ Tab) · ចុចផ្ទាល់ (iOS បង្ហាញប្រអប់ដែលគ្របដោយ keyboard) · ម្រាមដៃនៅលើអេក្រង់ · ប្រអប់ក្រោយ keyboard ដែលមិនផ្លាស់ទី
 *    (ត្រូវឲ្យ iOS រំកិលបង្ហាញ) · Android · ធាតុមិនមែនកន្លែងវាយ ➜ មិនប៉ះ។ ព្រឹត្តិការណ៍ focus/blur មិនកើនឡើង · caret មិនផ្លាស់ទី។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanState, uiState } from '../../../../ZoeW/src/core/state';
import * as modalKeyboard from '../../../../ZoeW/src/app/behaviors/modal-keyboard';
import { refTo } from '../../../../ZoeW/src/app/refs';

const listeners: Array<[EventTarget, string, any, any]> = [];
const disposers: Array<() => void> = [];
const focusProtos = Array.from(new Set(['input', 'select', 'textarea', 'button'].map((tag) => {
    let proto = Object.getPrototypeOf(document.createElement(tag));
    while (proto && !Object.prototype.hasOwnProperty.call(proto, 'focus')) proto = Object.getPrototypeOf(proto);
    return proto as HTMLElement;
})));
const realFocus = new Map(focusProtos.map((proto) => [proto, proto.focus]));
let box: HTMLElement;
let vv: EventTarget & { height: number; offsetTop: number };
let clock = 10000;
const wk: { focused: string | null; pending: { id: string; preventScroll: boolean } | null } = { focused: null, pending: null };
let focusEvents = 0;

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
    return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON() {} } as DOMRect;
}

function setIOSStandalone(on: boolean) {
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: on ? true : undefined });
    Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: (p: string, v: string) => on && p === '-webkit-touch-callout' && v === 'none' } });
}

function keyboard(px: number) {
    vv.height = 844 - px;
    vv.dispatchEvent(new Event('resize'));
}

function installWebKitFocusModel() {
    for (const proto of focusProtos) {
        const real = realFocus.get(proto)!;
        proto.focus = function (this: HTMLElement, options?: FocusOptions) {
            const preventScroll = !!(options && options.preventScroll);
            const isActive = () => !!document.activeElement && document.activeElement.id === this.id;
            if (isActive()) {
                if (wk.focused !== this.id) {
                    wk.focused = this.id;
                    wk.pending = { id: this.id, preventScroll };
                }
                return real.call(this, options);
            }
            real.call(this, options);
            if (isActive() && wk.focused !== this.id) {
                wk.focused = this.id;
                wk.pending = { id: this.id, preventScroll };
            }
        };
    }
    document.addEventListener('focusout', forgetWebKitFocus, true);
    document.addEventListener('focus', countFocus, true);
}

function forgetWebKitFocus(e: Event) {
    if (wk.focused === (e.target as Element).id) wk.focused = null;
}

function countFocus() {
    focusEvents++;
}

function accessoryTo(el: HTMLElement) {
    clock += 2000;
    wk.pending = null;
    el.focus();
    return wk.pending as { id: string; preventScroll: boolean } | null;
}

function touch(type: string, target: EventTarget, active: number, y = 50) {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    const t = { identifier: 1, clientX: 50, clientY: y, target };
    Object.defineProperty(ev, 'touches', { value: Array.from({ length: active }, () => t) });
    Object.defineProperty(ev, 'changedTouches', { value: [t] });
    Object.defineProperty(ev, 'timeStamp', { value: clock });
    target.dispatchEvent(ev);
}

const el = <T extends HTMLElement = HTMLInputElement>(id: string) => box.querySelector('#' + id) as T;

beforeEach(() => {
    clock = 10000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    vv = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    setIOSStandalone(true);
    uiState.isModalOpen = false;
    uiState.modalDisplay = {};
    uiState.currentAppPage = 'entry';
    uiState.entryPanelCollapsed = false;
    scanState.isCameraScanning = false;
    scanState.isCameraStarting = false;
    wk.focused = null;
    wk.pending = null;
    focusEvents = 0;
    box = document.createElement('div');
    box.innerHTML =
        '<div id="appPages"><div id="entrySideSection"><input type="text" id="hwScannerInput"><button type="button" id="sendBtn">បញ្ជូន</button></div>' +
        '<div id="entryMainSection"><input type="search" id="entryListSearchInput"></div></div>' +
        '<div class="modal" id="phoneModal"><div class="modal-content">' +
        '<input type="tel" id="phoneInput" value="012000111"><input type="text" id="lockerInput"><input type="number" id="codInput"><input type="number" id="dodInput">' +
        '<select id="pickSelect"><option>a</option><option>b</option></select><input type="date" id="pickDate">' +
        '<input type="checkbox" id="fastCheck"></div></div>';
    document.body.append(box);
    el('hwScannerInput').getBoundingClientRect = () => rect(290, 30);
    el('entryListSearchInput').getBoundingClientRect = () => rect(700, 36);
    for (const [i, id] of ['phoneInput', 'lockerInput', 'codInput', 'dodInput'].entries()) el(id).getBoundingClientRect = () => rect(200 + i * 50, 40);
    el('pickSelect').getBoundingClientRect = () => rect(400, 40);
    el('pickDate').getBoundingClientRect = () => rect(450, 40);
    refTo('hwScannerInput')(el('hwScannerInput'));
    refTo('entryListSearchInput')(el('entryListSearchInput'));
    refTo('appPages')(el('appPages'));
    installWebKitFocusModel();
    modalKeyboard.listenModalKeyboard(scope());
});

afterEach(() => {
    disposers.splice(0).forEach((fn) => fn());
    listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
    for (const proto of focusProtos) proto.focus = realFocus.get(proto)!;
    document.removeEventListener('focusout', forgetWebKitFocus, true);
    document.removeEventListener('focus', countFocus, true);
    refTo('hwScannerInput')(null);
    refTo('entryListSearchInput')(null);
    refTo('appPages')(null);
    box.remove();
    setIOSStandalone(false);
    Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: undefined });
    uiState.isModalOpen = false;
    uiState.modalDisplay = {};
    vi.restoreAllMocks();
});

function openPhoneModal() {
    uiState.modalDisplay = { phoneModal: 'flex' };
    uiState.isModalOpen = true;
}

describe('iPhone ៖ ∨/∧ លើ keyboard (ប្រអប់បន្ទាប់/មុន) ➜ WebKit ទទួល preventScroll ➜ ទំព័រមិនរំកិល', () => {
    it('⛔ ផ្ទាំងលេខទូរស័ព្ទ/COD ៖ លេខ ➜ Locker ➜ COD ➜ DOD ➜ ត្រឡប់ ∧ ៖ រាល់ការប្តូរ ➜ preventScroll · ព្រឹត្តិការណ៍ focus ម្តង/ការប្តូរ · caret ដដែល', () => {
        openPhoneModal();
        el('phoneInput').focus({ preventScroll: true });
        keyboard(336);
        const order = ['lockerInput', 'codInput', 'dodInput', 'codInput', 'lockerInput', 'phoneInput'];
        const seen = order.map((id) => {
            focusEvents = 0;
            const caret = el(id).selectionStart;
            const pending = accessoryTo(el(id));
            return { id, pending, events: focusEvents, active: document.activeElement === el(id), caret: el(id).selectionStart === caret };
        });
        for (const s of seen) {
            expect(s.active).toBe(true);
            expect(s.pending).toEqual({ id: s.id, preventScroll: true });
            expect(s.events).toBe(1);
            expect(s.caret).toBe(true);
        }
    });

    it('⛔ ផ្ទាំង ៖ ∨ ពីប្រអប់វាយទៅ select · date (កង់ជ្រើស) ហើយ ∧ ត្រឡប់ ➜ preventScroll គ្រប់ការប្តូរ · ព្រឹត្តិការណ៍ focus ម្តង', () => {
        openPhoneModal();
        el('dodInput').focus({ preventScroll: true });
        keyboard(336);
        for (const id of ['pickSelect', 'pickDate', 'pickSelect', 'dodInput']) {
            focusEvents = 0;
            const pending = accessoryTo(el(id));
            expect(document.activeElement).toBe(el(id));
            expect(pending).toEqual({ id, preventScroll: true });
            expect(focusEvents).toBe(1);
        }
    });

    it('⛔ ទំព័រស្កេន ៖ កន្លែងវាយ Barcode (ពីលើ keyboard) ⇄ ស្វែងរកក្នុងបញ្ជី (ផ្ទាំងបង្រួម ➜ ឡើងលើ) ៖ preventScroll ទាំងពីរទិស', () => {
        el('hwScannerInput').focus({ preventScroll: true });
        keyboard(403);
        expect(accessoryTo(el('entryListSearchInput'))).toEqual({ id: 'entryListSearchInput', preventScroll: true });
        expect(accessoryTo(el('hwScannerInput'))).toEqual({ id: 'hwScannerInput', preventScroll: true });
        uiState.entryPanelCollapsed = true;
        expect(accessoryTo(el('entryListSearchInput'))).toEqual({ id: 'entryListSearchInput', preventScroll: true });
    });
});

describe('⛔ វីដេអូ IMG_958 (iPhone · កាមេរ៉ាស្កេន) ៖ «លើ ios ពេលចុច page up page down» ➜ ∨/∧ ទៅប្រអប់ដែល keyboard បាំង ➜ លើក #appPages មិនឲ្យ iOS រុញទំព័រ', () => {
    /*
     * រូបដកពីវីដេអូ (មិនបានមើលវីដេអូផ្ទាល់) ៖ keyboard បើក · ∨/∧ រវាងកន្លែងវាយ Barcode និងស្វែងរកក្នុងបញ្ជី ➜ navbar ចេញ (iOS រំកិល document)
     * ហើយទំព័រលោតឡើងចុះរាល់ការចុច។ ⛔ ច្បាប់ ៖ ប្រអប់ទំព័រ (pageTapField) ដែល keyboard បាំង ហើយ #appPages លើកបាន ➜ focus preventScroll
     * ក្នុងព្រឹត្តិការណ៍ focus + លើក #appPages ត្រឹមតែត្រូវការ (navbar នៅនឹង) · ∧ ត្រឡប់ ➜ ចុះវិញ · preventScroll។
     */
    let st = 0;
    beforeEach(() => {
        st = 0;
        scanState.isCameraScanning = true;
        const pages = el<HTMLElement>('appPages');
        const side = el<HTMLElement>('entrySideSection');
        const main = el<HTMLElement>('entryMainSection');
        Object.defineProperty(pages, 'scrollTop', { configurable: true, get: () => st, set: (v: number) => { st = Math.min(Math.max(0, Number(v) || 0), 520); } });
        Object.defineProperty(pages, 'clientHeight', { configurable: true, get: () => 734 });
        Object.defineProperty(pages, 'scrollHeight', { configurable: true, get: () => 734 + 520 });
        pages.getBoundingClientRect = () => rect(110, 734);
        side.getBoundingClientRect = () => rect(110 - st, 520);
        main.getBoundingClientRect = () => rect(630 - st, 734);
        el('hwScannerInput').getBoundingClientRect = () => rect(290 - st, 30);
        el('entryListSearchInput').getBoundingClientRect = () => rect(700 - st, 36);
        for (const s of [side, main]) (s as any).animate = () => ({ finished: Promise.resolve(), playState: 'running', pause() {}, play() {}, cancel() {} });
        refTo('entrySideSection')(side);
        refTo('entryMainSection')(main);
    });
    afterEach(() => {
        refTo('entrySideSection')(null);
        refTo('entryMainSection')(null);
        scanState.isCameraScanning = false;
    });

    it('⛔ Barcode ➜ ∨ ស្វែងរក (keyboard បាំង) ➜ preventScroll · #appPages ឡើងត្រឹមបន្ទាត់ keyboard · ∧ ត្រឡប់ ➜ ចុះ ០ · preventScroll', () => {
        el('hwScannerInput').focus({ preventScroll: true });
        keyboard(403);
        const line = 844 - 403;
        expect(accessoryTo(el('entryListSearchInput'))).toEqual({ id: 'entryListSearchInput', preventScroll: true });
        expect(el('entryListSearchInput').getBoundingClientRect().bottom + modalKeyboard.PAGE_KEYBOARD_GAP_PX).toBe(line);
        expect(el('entryListSearchInput').getBoundingClientRect().top).toBeGreaterThanOrEqual(110);
        expect(st).toBe(700 + 36 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - line);
        expect(accessoryTo(el('hwScannerInput'))).toEqual({ id: 'hwScannerInput', preventScroll: true });
        expect(st).toBe(0);
        expect(el('hwScannerInput').getBoundingClientRect().bottom).toBeLessThanOrEqual(line);
    });

    it('⛔ ការរអិល #appPages កំពុងរត់ (transform) ➜ វាស់ទីតាំងពិតដោយគ្មាន transform (មិនលើកខ្វះ ➜ មិនបាំង)', () => {
        el('hwScannerInput').focus({ preventScroll: true });
        keyboard(403);
        const line = 844 - 403;
        const main = el<HTMLElement>('entryMainSection');
        main.style.transform = 'matrix(1, 0, 0, 1, 0, -150)';
        el('entryListSearchInput').getBoundingClientRect = () => rect(700 - st - 150, 36);
        main.getBoundingClientRect = () => rect(630 - st - 150, 734);
        accessoryTo(el('entryListSearchInput'));
        expect(st).toBe(700 + 36 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - line);
        main.style.transform = '';
    });

    it('⛔ វីដេអូ IMG_959 ៖ «ពេល keyboard បាំង typing អក្សរទៅលោតទំព័រ» ➜ ∧ ត្រឡប់ទៅ Barcode ដែល keyboard បាំង (របៀប «🔎 មើលលេខ» កាតព្រីនស្លាក) ➜ លើក · វាយអក្សរពេលនៅបាំង ➜ លើកបន្ថែម (iOS មិនបាច់រំកិល document)', () => {
        el('hwScannerInput').getBoundingClientRect = () => rect(430 - st, 30);
        el('hwScannerInput').focus({ preventScroll: true });
        keyboard(403);
        const line = 844 - 403;
        expect(accessoryTo(el('entryListSearchInput'))).toEqual({ id: 'entryListSearchInput', preventScroll: true });
        expect(accessoryTo(el('hwScannerInput'))).toEqual({ id: 'hwScannerInput', preventScroll: true });
        expect(el('hwScannerInput').getBoundingClientRect().bottom + modalKeyboard.PAGE_KEYBOARD_GAP_PX).toBe(line);
        expect(st).toBe(430 + 30 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - line);
        vv.height = 844 - 440;
        el('hwScannerInput').dispatchEvent(new Event('input', { bubbles: true }));
        expect(el('hwScannerInput').getBoundingClientRect().bottom + modalKeyboard.PAGE_KEYBOARD_GAP_PX).toBe(844 - 440);
        const before = st;
        el('hwScannerInput').dispatchEvent(new Event('input', { bubbles: true }));
        expect(st).toBe(before);
    });

    it('⛔ 🔬 trace iPhone (2.50.291 · PWA) ៖ ∧ ពីស្វែងរក (លើករួច) ទៅ Barcode ដែល keyboard បាំង ➜ #appPages ចុះ (រអិល · transform) ➜ ប្រអប់មើលទៅដូចនៅពីលើ keyboard ➜ វាស់ទីតាំងពិតដោយគ្មាន transform ➜ លើក (មិនបាំង)', () => {
        const side = el<HTMLElement>('entrySideSection');
        const main = el<HTMLElement>('entryMainSection');
        const shift = (s: HTMLElement) => {
            const m = /^matrix\(1, 0, 0, 1, 0, (-?[\d.]+)\)$/.exec(s.style.transform);
            return m ? parseFloat(m[1]) : 0;
        };
        for (const s of [side, main]) {
            (s as any).animate = (frames: Keyframe[]) => {
                const m = /translate3d\(0,(-?[\d.]+)px,0\)/.exec(String(frames[0].transform));
                s.style.transform = 'matrix(1, 0, 0, 1, 0, ' + (m ? m[1] : '0') + ')';
                return { finished: new Promise(() => {}), playState: 'running', pause() {}, play() {}, cancel() { s.style.transform = ''; } };
            };
        }
        const glidesDone = () => { side.style.transform = ''; main.style.transform = ''; };
        side.getBoundingClientRect = () => rect(110 - st + shift(side), 520);
        main.getBoundingClientRect = () => rect(630 - st + shift(main), 734);
        el('hwScannerInput').getBoundingClientRect = () => rect(430 - st + shift(side), 30);
        el('entryListSearchInput').getBoundingClientRect = () => rect(700 - st + shift(main), 36);
        el('hwScannerInput').focus({ preventScroll: true });
        keyboard(403);
        const line = 844 - 403;
        expect(accessoryTo(el('entryListSearchInput'))).toEqual({ id: 'entryListSearchInput', preventScroll: true });
        expect(st).toBe(700 + 36 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - line);
        glidesDone();
        expect(accessoryTo(el('hwScannerInput'))).toEqual({ id: 'hwScannerInput', preventScroll: true });
        expect(st).toBe(430 + 30 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - line);
        glidesDone();
        expect(el('hwScannerInput').getBoundingClientRect().bottom + modalKeyboard.PAGE_KEYBOARD_GAP_PX).toBe(line);
        side.style.transform = '';
        main.style.transform = '';
    });

    describe('⛔ 🔬 trace iPhone ៖ ក្រោយ «📁 យក Barcode ពីរូបភាព» ចុចលើកទី ១ គឺបិទម៉ឺនុយ 📁 (iOS មិន focus) · focus ពេល touchend ក្រោយនោះ ➜ គ្មាន keyboard ៤/៨ · iOS focus ដោយខ្លួនឯង ➜ រុញ document ១៦១–៣៥៧ px', () => {
        function tapEnd(target: EventTarget) {
            const ev = new Event('touchend', { bubbles: true, cancelable: true });
            const t = { identifier: 1, clientX: 50, clientY: 50, target };
            Object.defineProperty(ev, 'touches', { value: [] });
            Object.defineProperty(ev, 'changedTouches', { value: [t] });
            Object.defineProperty(ev, 'timeStamp', { value: clock });
            target.dispatchEvent(ev);
            return ev.defaultPrevented;
        }
        function openFilePicker() {
            const file = document.createElement('input');
            file.type = 'file';
            el<HTMLElement>('entrySideSection').append(file);
            file.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            file.remove();
        }
        function nativeFocus(field: HTMLElement) {
            wk.pending = null;
            const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
            field.dispatchEvent(down);
            if (!down.defaultPrevented) field.focus();
            return { prevented: down.defaultPrevented, pending: wk.pending as { id: string; preventScroll: boolean } | null };
        }
        beforeEach(() => {
            el('hwScannerInput').getBoundingClientRect = () => rect(430 - st, 30);
        });

        it('⛔ 🔬 ៖ ក្រោយ 📁 ចុចលើកទី ១ គ្រាន់តែបិទម៉ឺនុយ 📁 (iOS គ្មាន mousedown/focus) ➜ App មិន focus មិនលើក · ចុចលើកទី ២ ➜ មិនចាប់ពេល touchend ➜ focus ពេល mousedown (preventScroll) ➜ keyboard ដូច iOS · មិនរុញ document', () => {
            openFilePicker();
            clock += 1300;
            touch('touchstart', el('hwScannerInput'), 1);
            expect(tapEnd(el('hwScannerInput'))).toBe(false);
            expect(document.activeElement).not.toBe(el('hwScannerInput'));
            expect(st).toBe(0);
            clock += 650;
            touch('touchstart', el('hwScannerInput'), 1);
            expect(tapEnd(el('hwScannerInput'))).toBe(false);
            expect(nativeFocus(el('hwScannerInput'))).toEqual({ prevented: true, pending: { id: 'hwScannerInput', preventScroll: true } });
            expect(document.activeElement).toBe(el('hwScannerInput'));
            expect(st).toBeGreaterThan(0);
            el('hwScannerInput').blur();
            clock += 2000;
            touch('touchstart', el('hwScannerInput'), 1);
            expect(tapEnd(el('hwScannerInput'))).toBe(true);
        });

        it('ក្រោយ 📁 ៖ ចុចកន្លែងផ្សេងបិទម៉ឺនុយ ឬជ្រើសរូប ➜ នៅតែ focus ពេល mousedown រហូតមានប្រអប់ focus', () => {
            openFilePicker();
            touch('touchstart', document.body, 1);
            tapEnd(document.body);
            clock += 2000;
            touch('touchstart', el('hwScannerInput'), 1);
            expect(tapEnd(el('hwScannerInput'))).toBe(false);
            expect(nativeFocus(el('hwScannerInput'))).toEqual({ prevented: true, pending: { id: 'hwScannerInput', preventScroll: true } });
            expect(st).toBeGreaterThan(0);
            el('hwScannerInput').blur();
            expect(st).toBe(0);
        });

        it('⛔ 🔬 ៖ Barcode focus តែគ្មាន keyboard ➜ ចុចម្ដងទៀត ➜ មិន blur ពេលម្រាមដៃប៉ះ (ទំព័រនៅលើ) ➜ focus ម្ដងទៀតពេល mousedown (preventScroll) ➜ មិនរុញ document ១៦១ px · ការលើកដដែល', () => {
            touch('touchstart', el('hwScannerInput'), 1);
            expect(tapEnd(el('hwScannerInput'))).toBe(true);
            expect(document.activeElement).toBe(el('hwScannerInput'));
            const raised = st;
            expect(raised).toBeGreaterThan(0);
            clock += 2000;
            touch('touchstart', el('hwScannerInput'), 1);
            expect(document.activeElement).toBe(el('hwScannerInput'));
            expect(st).toBe(raised);
            expect(tapEnd(el('hwScannerInput'))).toBe(false);
            expect(nativeFocus(el('hwScannerInput'))).toEqual({ prevented: true, pending: { id: 'hwScannerInput', preventScroll: true } });
            expect(st).toBe(raised);
            el('hwScannerInput').blur();
            expect(st).toBe(0);
        });

        it('⛔ 🔬 9d0c441 ៖ keyboard លេចហើយបិទវិញភ្លាម (ប្រអប់នៅ focus) ➜ ចុះ #appPages (មិនលើកគ្មាន keyboard) · ចុចម្ដងទៀត ➜ focus ពេល mousedown (preventScroll) + លើកវិញ', () => {
            vi.useFakeTimers();
            try {
                touch('touchstart', el('hwScannerInput'), 1);
                expect(tapEnd(el('hwScannerInput'))).toBe(true);
                keyboard(403);
                vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 50);
                const raised = st;
                expect(raised).toBeGreaterThan(0);
                keyboard(0);
                vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 1000);
                expect(document.activeElement).toBe(el('hwScannerInput'));
                expect(st).toBe(0);
                clock += 2000;
                touch('touchstart', el('hwScannerInput'), 1);
                expect(tapEnd(el('hwScannerInput'))).toBe(false);
                expect(nativeFocus(el('hwScannerInput'))).toEqual({ prevented: true, pending: { id: 'hwScannerInput', preventScroll: true } });
                expect(st).toBeGreaterThan(0);
            } finally {
                vi.useRealTimers();
            }
        });

        it('ទិសផ្ទុយ ៖ keyboard បង្ហាញ ➜ ចុចប្រអប់ដែល focus (ដាក់ caret) ➜ មិនប៉ះ · ប្រអប់ focus គ្មាន keyboard ➜ អូស (គ្មាន mousedown) ➜ នៅ focus (ម៉ាស៊ីនស្កេននៅវាយចូល)', () => {
            vi.useFakeTimers();
            try {
                touch('touchstart', el('hwScannerInput'), 1);
                tapEnd(el('hwScannerInput'));
                keyboard(403);
                clock += 2000;
                touch('touchstart', el('hwScannerInput'), 1);
                expect(document.activeElement).toBe(el('hwScannerInput'));
                expect(tapEnd(el('hwScannerInput'))).toBe(false);
                keyboard(0);
                vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS + 1000);
                clock += 2000;
                touch('touchstart', el('hwScannerInput'), 1);
                touch('touchcancel', el('hwScannerInput'), 0);
                vi.advanceTimersByTime(modalKeyboard.NATIVE_TAP_FOCUS_MS + 50);
                clock += modalKeyboard.NATIVE_TAP_FOCUS_MS + 50;
                expect(document.activeElement).toBe(el('hwScannerInput'));
                expect(nativeFocus(el('hwScannerInput')).prevented).toBe(false);
            } finally {
                vi.useRealTimers();
            }
        });
        it('⛔ 🔬 c0c300a «ពេលកាម៉េរាបើក ហើយរុញទំព័រ» ៖ keyboard បង្ហាញ ➜ ចុចប្រអប់ដែល focus រួច (ដាក់ caret · គ្មាន focus ថ្មី) ➜ ∨ ក្នុង ១ វិនាទី ➜ នៅតែ preventScroll + លើក #appPages (iOS មិនរុញ document ៣១៥ px)', () => {
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            clock += 2000;
            touch('touchstart', el('hwScannerInput'), 1);
            tapEnd(el('hwScannerInput'));
            clock += 20;
            expect(nativeFocus(el('hwScannerInput')).prevented).toBe(false);
            el('hwScannerInput').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
            expect(document.activeElement).toBe(el('hwScannerInput'));
            clock += 430;
            wk.pending = null;
            el('entryListSearchInput').focus();
            expect(wk.pending).toEqual({ id: 'entryListSearchInput', preventScroll: true });
            expect(st).toBeGreaterThan(0);
        });

        it('ទិសផ្ទុយ ៖ ចុចប៊ូតុងដែល focus ប្រអប់ក្នុង click · ចុច label ➜ focus ពីការចុច (App មិន focus ម្ដងទៀត)', () => {
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            const send = el<HTMLButtonElement>('sendBtn');
            const focusSearch = () => el('entryListSearchInput').focus();
            send.addEventListener('click', focusSearch);
            clock += 2000;
            touch('touchstart', send, 1);
            tapEnd(send);
            wk.pending = null;
            send.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
            send.removeEventListener('click', focusSearch);
            expect(wk.pending).toEqual({ id: 'entryListSearchInput', preventScroll: false });
            el('hwScannerInput').focus({ preventScroll: true });
            const label = document.createElement('label');
            label.htmlFor = 'entryListSearchInput';
            el<HTMLElement>('entryMainSection').append(label);
            clock += 2000;
            touch('touchstart', label, 1);
            tapEnd(label);
            wk.pending = null;
            label.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
            if (document.activeElement !== el('entryListSearchInput')) el('entryListSearchInput').focus();
            expect(wk.pending).toEqual({ id: 'entryListSearchInput', preventScroll: false });
            label.remove();
        });
    });

    describe('⛔ preview iPhone ៖ កាមេរ៉ាបើក ➜ Barcode ➜ ស្វែងរក (លើក) ➜ ចុចជ្រើសទីតាំង Locker (select) ➜ ទំព័រចុះ ➜ ម៉ឺនុយ iOS នៅកន្លែងចាស់ ➜ ទំព័រនៅលើរហូត select ចេញ', () => {
        let select: HTMLSelectElement;
        beforeEach(() => {
            select = document.createElement('select');
            select.id = 'lockerFilterPick';
            select.innerHTML = '<option>ទីតាំងទាំងអស់</option><option>ទូ1</option>';
            el<HTMLElement>('entryMainSection').append(select);
            select.getBoundingClientRect = () => rect(700 - st, 36);
        });
        function raiseSearch() {
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            accessoryTo(el('entryListSearchInput'));
            const raised = 700 + 36 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - (844 - 403);
            expect(st).toBe(raised);
            return raised;
        }

        it('⛔ ស្វែងរក (លើក) ➜ select ក្នុងផ្ទាំងដដែល ➜ #appPages មិនចុះ (ម៉ឺនុយនៅជាប់ select) · select ចេញ ➜ ចុះ ០', () => {
            const raised = raiseSearch();
            select.focus();
            expect(document.activeElement).toBe(select);
            expect(st).toBe(raised);
            keyboard(0);
            expect(st).toBe(raised);
            select.blur();
            expect(st).toBe(0);
        });

        it('⛔ ការចុច (relatedTarget ទទេ) ➜ ប្រើធាតុដែលម្រាមដៃទើបលែង ➜ មិនចុះ', async () => {
            const raised = raiseSearch();
            touch('touchstart', select, 1);
            touch('touchend', select, 0);
            el('entryListSearchInput').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
            select.focus();
            await new Promise((r) => setTimeout(r, 5));
            expect(document.activeElement).toBe(select);
            expect(st).toBe(raised);
        });

        it('⛔ select ទទួល focus យឺត (ក្រោយ keyboard បិទ) ➜ មិនចុះ · select មិនបានទទួល focus សោះ ➜ ចុះក្រោយ NATIVE_TAP_FOCUS_MS (មិនទុកទំព័រលើកចោល)', () => {
            vi.useFakeTimers();
            try {
                const raised = raiseSearch();
                el('entryListSearchInput').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: select }));
                vi.advanceTimersByTime(modalKeyboard.NATIVE_TAP_FOCUS_MS - 100);
                select.focus();
                vi.advanceTimersByTime(200);
                expect(st).toBe(raised);
                select.blur();
                expect(st).toBe(0);
                const again = raiseSearch();
                el('entryListSearchInput').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: select }));
                vi.advanceTimersByTime(modalKeyboard.NATIVE_TAP_FOCUS_MS - 100);
                expect(st).toBe(again);
                vi.advanceTimersByTime(200);
                expect(st).toBe(0);
            } finally {
                vi.useRealTimers();
            }
        });

        it('⛔ select មិនបានទទួល focus ហើយប្រអប់ Barcode ទទួល focus មុន NATIVE_TAP_FOCUS_MS ➜ ការលើកចាស់រួមចូលការលើកថ្មី ➜ ចេញពី Barcode ➜ ចុះ ០ (មិនទុកទំព័រលើកចោល)', () => {
            vi.useFakeTimers();
            try {
                el('hwScannerInput').getBoundingClientRect = () => rect(430 - st, 30);
                raiseSearch();
                el('entryListSearchInput').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: select }));
                accessoryTo(el('hwScannerInput'));
                vi.advanceTimersByTime(modalKeyboard.NATIVE_TAP_FOCUS_MS + 100);
                expect(document.activeElement).toBe(el('hwScannerInput'));
                el('hwScannerInput').blur();
                expect(st).toBe(0);
            } finally {
                vi.useRealTimers();
            }
        });

        it('⛔ គ្រប់ផ្លូវបើក ៖ Barcode (លើក) ➜ select ផ្ទាល់ · ស្វែងរក ➜ ∨ (accessory) ទៅ select ➜ ទំព័រមិនចុះ', () => {
            el('hwScannerInput').getBoundingClientRect = () => rect(430 - st, 30);
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            accessoryTo(el('entryListSearchInput'));
            accessoryTo(el('hwScannerInput'));
            const raised = 430 + 30 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - (844 - 403);
            expect(st).toBe(raised);
            select.focus();
            expect(st).toBe(raised);
            select.blur();
            expect(st).toBe(0);
            const fromSearch = raiseSearch();
            expect(accessoryTo(select)).toEqual({ id: 'lockerFilterPick', preventScroll: true });
            expect(st).toBe(fromSearch);
        });

        it('⛔ select focus ➜ iOS រំកិល document (បង្ហាញ select · keyboard បិទ) ➜ App មិនទាញ document ត្រឡប់ (ម៉ឺនុយ iOS ចងទីតាំងរួច)', () => {
            let sy = 0;
            const calls: number[] = [];
            Object.defineProperty(window, 'scrollY', { configurable: true, get: () => sy });
            vi.spyOn(window, 'scrollTo').mockImplementation(((x: number, y: number) => { calls.push(y); sy = y; }) as any);
            try {
                raiseSearch();
                select.focus();
                keyboard(0);
                sy = 120;
                window.dispatchEvent(new Event('scroll'));
                expect(calls).toEqual([]);
            } finally {
                Object.defineProperty(window, 'scrollY', { configurable: true, value: 0, writable: true });
            }
        });

        it('⛔ វីដេអូ IMG_964 វិនាទី ៩–១០ ៖ ម៉ឺនុយលេចខាងលើ select (iOS ដាក់ម៉ឺនុយពេល keyboard នៅបើក) ➜ ម្រាមដៃប៉ះ select ➜ បិទ keyboard ភ្លាម · ទំព័រនៅលើ ➜ select focus ➜ នៅលើ ➜ select ចេញ ➜ ចុះ', () => {
            const raised = raiseSearch();
            touch('touchstart', select, 1);
            expect(document.activeElement).not.toBe(el('entryListSearchInput'));
            expect(st).toBe(raised);
            touch('touchend', select, 0);
            select.focus();
            expect(st).toBe(raised);
            select.blur();
            expect(st).toBe(0);
        });

        it('ទិសផ្ទុយ ៖ គ្មាន keyboard លើអេក្រង់ (ម៉ាស៊ីនស្កេន) · ប្រអប់ដែល focus មិនមែនប្រអប់ដែល App លើក · ម្រាមដៃពីរ ➜ មិនបិទ focus នៅពេលប៉ះ', () => {
            el('hwScannerInput').focus({ preventScroll: true });
            touch('touchstart', select, 1);
            touch('touchcancel', select, 0);
            expect(document.activeElement).toBe(el('hwScannerInput'));
            raiseSearch();
            touch('touchstart', select, 2);
            touch('touchcancel', select, 0);
            expect(document.activeElement).toBe(el('entryListSearchInput'));
            el('entryListSearchInput').blur();
            el('hwScannerInput').getBoundingClientRect = () => rect(100, 30);
            el('hwScannerInput').focus({ preventScroll: true });
            touch('touchstart', select, 1);
            touch('touchcancel', select, 0);
            expect(document.activeElement).toBe(el('hwScannerInput'));
        });

        it('⛔ ចុច select ពេល #appPages កំពុងរអិល (ឧ. ទើបចុចស្វែងរក) ➜ បញ្ចប់ការរអិលភ្លាម មុន iOS ចងទីតាំងម៉ឺនុយ · ចុចកន្លែងផ្សេង ➜ មិនប៉ះការរអិល', () => {
            const side = el<HTMLElement>('entrySideSection');
            const main = el<HTMLElement>('entryMainSection');
            const cancelled: string[] = [];
            for (const s of [side, main]) {
                (s as any).animate = () => ({ finished: new Promise(() => {}), playState: 'running', pause() {}, play() {}, cancel() { cancelled.push(s.id); } });
            }
            raiseSearch();
            touch('touchstart', el('entryListSearchInput'), 1);
            touch('touchend', el('entryListSearchInput'), 0);
            expect(cancelled).toEqual([]);
            touch('touchstart', select, 1);
            expect(cancelled.sort()).toEqual(['entryMainSection', 'entrySideSection']);
        });

        it('ទិសផ្ទុយ ៖ ស្វែងរក ➜ ប្រអប់វាយ (Barcode) · select ក្នុងផ្ទាំង (modal) · Android ➜ ចុះដូចមុន', () => {
            raiseSearch();
            el('hwScannerInput').focus();
            expect(st).toBe(0);
            raiseSearch();
            el('entryListSearchInput').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: el('pickSelect') }));
            expect(st).toBe(0);
            raiseSearch();
            setIOSStandalone(false);
            el('entryListSearchInput').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: select }));
            setIOSStandalone(true);
            expect(st).toBe(0);
        });
    });

    describe('⛔ preview iPhone ៖ «typing cursor ឆ្លាស់ប្រអប់អត់សូវ smooth ពេលចុច ∧/∨» ➜ caret iOS មិនតាម transform នៃការរអិល ➜ លាក់ caret ពេល #appPages រអិល ➜ រអិលចប់ ➜ caret វិញនៅកន្លែងដដែល', () => {
        let ended: Array<() => void>;
        let caretAnims: Array<{ field: string; frames: Keyframe[]; cancelled: boolean }>;
        let selections: Array<[string, number | null, number | null]>;
        beforeEach(() => {
            ended = [];
            caretAnims = [];
            selections = [];
            for (const s of [el<HTMLElement>('entrySideSection'), el<HTMLElement>('entryMainSection')]) {
                (s as any).animate = () => {
                    let state = 'running';
                    let done!: () => void;
                    const finished = new Promise<void>((r) => { done = r; });
                    ended.push(() => { state = 'finished'; done(); });
                    return { finished, get playState() { return state; }, pause() {}, play() {}, cancel() { state = 'idle'; } };
                };
            }
            for (const id of ['hwScannerInput', 'entryListSearchInput']) {
                const f = el(id);
                (f as any).animate = (frames: Keyframe[]) => {
                    const rec = { field: id, frames, cancelled: false };
                    caretAnims.push(rec);
                    return { finished: new Promise(() => {}), playState: 'running', cancel() { rec.cancelled = true; } };
                };
                const real = f.setSelectionRange.bind(f);
                f.setSelectionRange = (a: number | null, b: number | null, d?: any) => { selections.push([id, a, b]); real(a, b, d); };
            }
        });
        const settle = async () => {
            ended.splice(0).forEach((fn) => fn());
            await new Promise((r) => setTimeout(r, 0));
        };

        it('⛔ Barcode ➜ ∨ ស្វែងរក (លើក) ➜ caret លាក់ពេលរអិល ➜ រអិលចប់ ➜ caret វិញ + selection ដដែល (iOS គូរ caret នៅប្រអប់)', async () => {
            el('entryListSearchInput').value = 'abc';
            el('entryListSearchInput').setSelectionRange(2, 2);
            selections = [];
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            accessoryTo(el('entryListSearchInput'));
            expect(st).toBeGreaterThan(0);
            const hide = caretAnims.filter((a) => a.field === 'entryListSearchInput');
            expect(hide.length).toBeGreaterThan(0);
            expect(hide[hide.length - 1].frames.every((f) => f.caretColor === 'transparent')).toBe(true);
            expect(hide[hide.length - 1].cancelled).toBe(false);
            await new Promise((r) => setTimeout(r, 0));
            expect(hide[hide.length - 1].cancelled, 'កំពុងរអិល').toBe(false);
            await settle();
            expect(hide.every((a) => a.cancelled)).toBe(true);
            expect(selections).toContainEqual(['entryListSearchInput', 2, 2]);
            expect(document.activeElement).toBe(el('entryListSearchInput'));
        });

        it('⛔ ចេញពីប្រអប់មុនរអិលចប់ ➜ caret វិញភ្លាម (មិនទុក caret លាក់) · មិនដាក់ selection លើប្រអប់ដែលលែង focus', async () => {
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            accessoryTo(el('entryListSearchInput'));
            const hide = caretAnims.filter((a) => a.field === 'entryListSearchInput');
            selections = [];
            el('entryListSearchInput').blur();
            expect(hide.every((a) => a.cancelled)).toBe(true);
            await settle();
            expect(selections.filter((x) => x[0] === 'entryListSearchInput')).toEqual([]);
        });

        it('ទិសផ្ទុយ ៖ គ្មានការរអិល (ប្រអប់នៅពីលើ keyboard) · Android ➜ caret មិនប៉ះ', () => {
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            accessoryTo(el('entryListSearchInput'));
            caretAnims = [];
            ended.splice(0).forEach((fn) => fn());
            st = 0;
            el('hwScannerInput').blur();
            el('entryListSearchInput').focus({ preventScroll: true });
            el('entryListSearchInput').blur();
            setIOSStandalone(false);
            accessoryTo(el('hwScannerInput'));
            setIOSStandalone(true);
            expect(caretAnims).toEqual([]);
        });
    });

    describe('⛔ 🔬 trace iPhone ៖ វាយអក្សរ ➜ iOS រំកិល document (sy 0 ➜ 232 · navbar ចេញ) ពេល App លើកប្រអប់ទំព័ររួច ➜ ទាញ document ត្រឡប់ ០ (មិនរុញពីរដង)', () => {
        let sy = 0;
        let scrolledTo: Array<[number, number]> = [];
        beforeEach(() => {
            sy = 0;
            scrolledTo = [];
            Object.defineProperty(window, 'scrollY', { configurable: true, get: () => sy });
            vi.spyOn(window, 'scrollTo').mockImplementation(((x: number, y: number) => { scrolledTo.push([x, y]); sy = y; }) as any);
            el('hwScannerInput').getBoundingClientRect = () => rect(430 - st - sy, 30);
        });
        afterEach(() => {
            Object.defineProperty(window, 'scrollY', { configurable: true, value: 0, writable: true });
        });
        function raiseBarcode() {
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            accessoryTo(el('entryListSearchInput'));
            accessoryTo(el('hwScannerInput'));
            expect(st).toBe(430 + 30 + modalKeyboard.PAGE_KEYBOARD_GAP_PX - (844 - 403));
        }
        function iosScrollsDocument(y: number) {
            sy = y;
            window.dispatchEvent(new Event('scroll'));
        }

        it('⛔ ប្រអប់ដែល App លើកនៅ focus · ពេល ០ មើលឃើញពីលើ keyboard ➜ scrollTo(0, 0)', () => {
            raiseBarcode();
            iosScrollsDocument(34);
            expect(scrolledTo).toEqual([[0, 0]]);
            iosScrollsDocument(232);
            expect(scrolledTo).toEqual([[0, 0], [0, 0]]);
            expect(sy).toBe(0);
        });

        it('ទិសផ្ទុយ ៖ ម្រាមដៃនៅលើអេក្រង់ (អ្នកប្រើអូសខ្លួនឯង) · ផ្ទាំងបើក · ប្រអប់ពេល ០ នៅបាំង · App មិនបានលើក · Android ➜ មិនប៉ះ', () => {
            raiseBarcode();
            touch('touchstart', el('entrySideSection'), 1);
            iosScrollsDocument(120);
            expect(scrolledTo).toEqual([]);
            touch('touchend', el('entrySideSection'), 0);
            sy = 0;
            uiState.isModalOpen = true;
            iosScrollsDocument(120);
            expect(scrolledTo).toEqual([]);
            uiState.isModalOpen = false;
            sy = 0;
            vv.height = 844 - 440;
            iosScrollsDocument(120);
            expect(scrolledTo).toEqual([]);
            vv.height = 844 - 403;
            sy = 0;
            setIOSStandalone(false);
            iosScrollsDocument(120);
            expect(scrolledTo).toEqual([]);
            setIOSStandalone(true);
        });

        it('⛔ 🔬 c0c300a «ពេលកាម៉េរាបើក» ៖ ក្រោយ 📁 iOS ដកម៉ឺនុយ 📁 ចេញ (១.៥–១.៩ វិនាទី) ➜ រំកិល document ១–៤ px រាល់ frame ➜ App មិនទាញ document ត្រឡប់រាល់ frame (មិនញ័រ) · iOS ឈប់រំកិល (08da3ab ៖ ជាប់ ២៦ px) ➜ ទាញត្រឡប់ ០ ម្ដង · ក្រោយ FILE_PICKER_SETTLE_MS ➜ ទាញត្រឡប់ភ្លាមដូចមុន', () => {
            raiseBarcode();
            const file = document.createElement('input');
            file.type = 'file';
            el<HTMLElement>('entrySideSection').append(file);
            file.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            el('hwScannerInput').focus({ preventScroll: true });
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            try {
                clock += 1600;
                iosScrollsDocument(1);
                vi.advanceTimersByTime(modalKeyboard.FILE_PICKER_SCROLL_QUIET_MS - 40);
                for (const y of [3, 9, 17, 26]) {
                    iosScrollsDocument(y);
                    vi.advanceTimersByTime(16);
                }
                expect(scrolledTo).toEqual([]);
                vi.advanceTimersByTime(modalKeyboard.FILE_PICKER_SCROLL_QUIET_MS);
                expect(scrolledTo).toEqual([[0, 0]]);
                expect(sy).toBe(0);
                clock += modalKeyboard.FILE_PICKER_SETTLE_MS;
                iosScrollsDocument(34);
                expect(scrolledTo).toEqual([[0, 0], [0, 0]]);
            } finally {
                vi.useRealTimers();
                file.remove();
            }
        });

        it('ទិសផ្ទុយ ៖ ប្រអប់នៅពីលើ keyboard ស្រាប់ (App មិនលើក) ➜ document រំកិល ➜ មិនប៉ះ (ទុកឲ្យ iOS)', () => {
            el('hwScannerInput').getBoundingClientRect = () => rect(290 - st - sy, 30);
            el('hwScannerInput').focus({ preventScroll: true });
            keyboard(403);
            accessoryTo(el('entryListSearchInput'));
            accessoryTo(el('hwScannerInput'));
            expect(st).toBe(0);
            iosScrollsDocument(80);
            expect(scrolledTo).toEqual([]);
        });
    });

    it('ទិសផ្ទុយ ៖ វាយ (ឬម៉ាស៊ីនស្កេនវាយ) គ្មាន keyboard លើអេក្រង់ ➜ #appPages មិនរំកិល', () => {
        el('hwScannerInput').getBoundingClientRect = () => rect(700 - st, 30);
        el('hwScannerInput').focus({ preventScroll: true });
        el('hwScannerInput').dispatchEvent(new Event('input', { bubbles: true }));
        expect(st).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ ផ្ទាំងបើក · ប្រអប់មិនមែនទំព័រ ➜ មិនលើក #appPages', () => {
        el('hwScannerInput').focus({ preventScroll: true });
        keyboard(403);
        openPhoneModal();
        accessoryTo(el('entryListSearchInput'));
        expect(st).toBe(0);
    });
});

describe('ទិសផ្ទុយ ៖ ករណីដែល iOS ត្រូវបង្ហាញប្រអប់ខ្លួនឯង ឬគ្មាន ∨/∧ ➜ App មិនប៉ះ', () => {
    it('គ្មាន keyboard លើអេក្រង់ (keyboard រឹង ៖ Tab) ➜ មិនប៉ះ', () => {
        openPhoneModal();
        el('phoneInput').focus({ preventScroll: true });
        expect(accessoryTo(el('lockerInput'))).toEqual({ id: 'lockerInput', preventScroll: false });
    });

    it('ចុចផ្ទាល់ដែល App មិនចាប់ (អូស ➜ iOS focus ក្រោយលែងម្រាមដៃ) · ម្រាមដៃនៅលើអេក្រង់ ➜ មិនប៉ះ (iOS បង្ហាញប្រអប់ដែល keyboard គ្រប)', () => {
        openPhoneModal();
        el('phoneInput').focus({ preventScroll: true });
        keyboard(336);
        touch('touchstart', el('codInput'), 1, 50);
        touch('touchend', el('codInput'), 0, 90);
        clock += 120;
        wk.pending = null;
        el('codInput').focus();
        expect(wk.pending).toEqual({ id: 'codInput', preventScroll: false });
        clock += 2000;
        touch('touchstart', el('lockerInput'), 1);
        wk.pending = null;
        el('dodInput').focus();
        expect(wk.pending).toEqual({ id: 'dodInput', preventScroll: false });
        touch('touchend', el('lockerInput'), 0);
    });

    it('ស្វែងរកក្នុងបញ្ជីក្រោយ keyboard ពេលកាមេរ៉ាស្កេន (មិនឡើងលើ) · #appPages លើកមិនបាន ➜ iOS រំកិលបង្ហាញ · កន្លែងវាយ Barcode ក្រោយ keyboard ➜ iOS', () => {
        el('hwScannerInput').focus({ preventScroll: true });
        keyboard(403);
        scanState.isCameraScanning = true;
        expect(accessoryTo(el('entryListSearchInput'))).toEqual({ id: 'entryListSearchInput', preventScroll: false });
        scanState.isCameraScanning = false;
        el('hwScannerInput').getBoundingClientRect = () => rect(430, 30);
        expect(accessoryTo(el('hwScannerInput'))).toEqual({ id: 'hwScannerInput', preventScroll: false });
    });

    it('Android (Chrome · APK) · iOS មិនមែន standalone ➜ មិនប៉ះ', () => {
        setIOSStandalone(false);
        Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: { platform: 'Android', mobile: true } });
        openPhoneModal();
        el('phoneInput').focus({ preventScroll: true });
        keyboard(330);
        expect(accessoryTo(el('lockerInput'))).toEqual({ id: 'lockerInput', preventScroll: false });
    });

    it('ធាតុមិនមែនកន្លែងវាយ (checkbox · ប៊ូតុង) ➜ គ្មាន focus បន្ថែម', () => {
        openPhoneModal();
        el('phoneInput').focus({ preventScroll: true });
        keyboard(336);
        expect(accessoryTo(el('fastCheck'))).toEqual({ id: 'fastCheck', preventScroll: false });
        expect(accessoryTo(el<HTMLElement>('sendBtn'))).toEqual({ id: 'sendBtn', preventScroll: false });
    });
});
