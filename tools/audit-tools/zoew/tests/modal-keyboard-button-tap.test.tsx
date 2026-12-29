/**
 * ⛔ របាយការណ៍ម្ចាស់គម្រោង (iPhone · ប្រអប់ «✍️ Sign · ZTO») ៖ ពេល keyboard កំពុងបើក ចុចប៊ូតុង «✍️ Sign» មិន Sign ទេ គ្រាន់តែបិទ keyboard
 *    ទាល់តែ keyboard បិទសិន ទើបចុច Sign បាន។
 * ⛔ ច្បាប់ ៖ iPhone standalone · ប្រអប់បើក · ប្រអប់វាយក្នុងប្រអប់ដដែលកំពុង focus · keyboard បើក ➜ ចុច (ម្រាមដៃមួយ · មិនអូសលើស
 *    `MODAL_TAP_SLOP_PX` · មិនយូរលើស `MODAL_TAP_MAX_MS`) ប៊ូតុងក្នុងប្រអប់នោះ ➜ touchend preventDefault (iOS មិនបិទ keyboard ហើយមិនប្តូរប្លង់មុន click)
 *    ➜ App ចុចប៊ូតុងតែម្តង (លើកលែងពេលកំពុងវាយ composition ៖ ទុកឲ្យ iOS សម្រេចអក្សរមុន) ហើយ click សំយោគដែល WebKit អាចនៅផ្ញើក្រោយ ➜ ទប់ ≤ `CAUGHT_CLICK_MS` (មិនចុចពីរដង)។ ទិសផ្ទុយ ៖ keyboard បិទ · អូស · សង្កត់យូរ · ម្រាមដៃពីរ · ប៊ូតុងបិទ (disabled) · លែងដៃក្រៅប៊ូតុង · ប្រអប់វាយក្រៅប្រអប់ ·
 *    Android · web ➜ មិនប៉ះ (browser ធ្វើខ្លួនឯង)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as modalKeyboard from '../../../../ZoeW/src/app/behaviors/modal-keyboard';
import { Modal } from '../../../../ZoeW/src/app/components/modals/Modal';
import { commitNow } from '../../../../ZoeW/src/app/flush';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { uiState } from '../../../../ZoeW/src/core/state';
import { byId, mount, unmount } from './native/react-harness';

const listeners: Array<[EventTarget, string, any, any]> = [];
const disposers: Array<() => void> = [];
const realInnerHeight = window.innerHeight;
let vv: EventTarget & { height: number; offsetTop: number };
let signClicks = 0;
let otherClicks = 0;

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

function keyboard(inset: number) {
    vv.height = window.innerHeight - inset;
    vv.offsetTop = 0;
    vv.dispatchEvent(new Event('resize'));
}

function setIOSStandalone(on: boolean) {
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: on ? true : undefined });
    Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: (p: string, v: string) => on && p === '-webkit-touch-callout' && v === 'none' } });
}

type Pt = { x: number; y: number; t: number };

function touch(type: string, target: EventTarget, p: Pt, active: number) {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    const t = { identifier: 1, clientX: p.x, clientY: p.y, target };
    const list = Array.from({ length: active }, (_, i) => (i === 0 ? t : { ...t, identifier: 99 + i }));
    Object.defineProperty(ev, 'touches', { value: list });
    Object.defineProperty(ev, 'changedTouches', { value: [t] });
    Object.defineProperty(ev, 'timeStamp', { value: p.t });
    target.dispatchEvent(ev);
    return ev;
}

function tap(start: EventTarget, from: Pt, to: Pt, fingers = 1, end: EventTarget = start) {
    touch('touchstart', start, from, fingers);
    return touch('touchend', end, to, 0);
}

function SignLike({ disabled = false }: { disabled?: boolean }) {
    return (
        <>
            <Modal id="ztoPalmSignModal">
                <div className="modal-content">
                    <input id="btName" type="text" />
                    <div className="modal-btns">
                        <button type="button" id="btSign" disabled={disabled} onClick={() => { signClicks++; }}><span id="btSignLabel">✍️ Sign</span></button>
                        <button type="button" id="btOther" onClick={() => { otherClicks++; }}><svg id="btOtherIcon" viewBox="0 0 24 24" aria-hidden="true" />បិទ</button>
                    </div>
                </div>
            </Modal>
            <input id="btOutside" type="text" />
        </>
    );
}

function setup(opts: { ios?: boolean; disabled?: boolean } = {}) {
    setIOSStandalone(opts.ios ?? true);
    mount(<SignLike disabled={opts.disabled} />);
    modalKeyboard.listenModalKeyboard(scope());
    openModalHelper('ztoPalmSignModal');
    commitNow();
}

beforeEach(() => {
    try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
    vv = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    setIOSStandalone(false);
    signClicks = 0;
    otherClicks = 0;
});

afterEach(() => {
    disposers.splice(0).forEach((fn) => fn());
    listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
    closeModal('ztoPalmSignModal');
    commitNow();
    unmount();
    uiState.isModalOpen = false;
    uiState.modalViewportTop = 0;
    uiState.modalViewportHeight = 0;
    uiState.modalKeyboardFit = null;
    uiState.keyboardCover = 0;
    setIOSStandalone(false);
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: realInnerHeight });
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.restoreAllMocks();
});

describe('iPhone standalone ៖ keyboard បើក ➜ ចុចប៊ូតុងក្នុងប្រអប់ ➜ ប៊ូតុងដំណើរការលើកដំបូង', () => {
    it('⛔ ឈ្មោះអ្នកទទួល focus + keyboard ៣៣៦ ➜ ចុច «✍️ Sign» ➜ touchend preventDefault · Sign ម្តង · ប្រអប់វាយនៅ focus (iOS មិនបិទ keyboard មុន click)', () => {
        setup();
        const name = byId('btName') as HTMLInputElement;
        name.focus();
        keyboard(336);
        const end = tap(byId('btSignLabel'), { x: 100, y: 700, t: 0 }, { x: 102, y: 703, t: 120 });
        expect(end.defaultPrevented).toBe(true);
        expect(signClicks).toBe(1);
        expect(otherClicks).toBe(0);
        expect(document.activeElement).toBe(name);
        const second = tap(byId('btOther'), { x: 200, y: 700, t: 1000 }, { x: 200, y: 700, t: 1080 });
        expect(second.defaultPrevented).toBe(true);
        expect(otherClicks).toBe(1);
        expect(signClicks).toBe(1);
    });

    it('⛔ ម្រាមដៃប៉ះចំរូប (svg) ក្នុងប៊ូតុង ➜ ប៊ូតុងនោះដំណើរការដូចប៉ះចំអក្សរ', () => {
        setup();
        const name = byId('btName') as HTMLInputElement;
        name.focus();
        keyboard(336);
        const icon = byId('btOtherIcon') as unknown as SVGElement;
        expect(icon instanceof HTMLElement).toBe(false);
        const end = tap(icon, { x: 200, y: 700, t: 0 }, { x: 201, y: 701, t: 90 });
        expect(end.defaultPrevented).toBe(true);
        expect(otherClicks).toBe(1);
        expect(document.activeElement).toBe(name);
    });

    it('⛔ click សំយោគដែល WebKit នៅតែផ្ញើក្រោយការចុចនោះ ➜ មិនចុច Sign ជាលើកទី ២ · ប៊ូតុងផ្សេង និងក្រោយ `CAUGHT_CLICK_MS` ➜ ចុចធម្មតា', () => {
        setup();
        const name = byId('btName') as HTMLInputElement;
        name.focus();
        keyboard(336);
        let now = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        tap(byId('btSignLabel'), { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: 80 });
        expect(signClicks).toBe(1);
        const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
        byId('btSignLabel').dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
        byId('btSignLabel').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        expect(signClicks).toBe(1);
        byId('btOther').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        expect(otherClicks).toBe(1);
        tap(byId('btSign'), { x: 100, y: 700, t: 2000 }, { x: 100, y: 700, t: 2080 });
        expect(signClicks).toBe(2);
        now += modalKeyboard.CAUGHT_CLICK_MS + 1;
        byId('btSign').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
        expect(signClicks).toBe(3);
    });

    it('⛔ កំពុងវាយអក្សរមិនទាន់សម្រេច (composition ៖ Pinyin · ភាសាដែលមានបេក្ខអក្សរ) ➜ មិនប៉ះ ➜ iOS បិទ keyboard ហើយសម្រេចអក្សរមុន Sign (មិន Sign ឈ្មោះពាក់កណ្តាល) · ក្រោយ compositionend ➜ ចុចម្តង Sign', () => {
        setup();
        const name = byId('btName') as HTMLInputElement;
        name.focus();
        keyboard(336);
        name.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
        expect(tap(byId('btSign'), { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: 80 }).defaultPrevented).toBe(false);
        expect(signClicks).toBe(0);
        name.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '张' }));
        expect(tap(byId('btSign'), { x: 100, y: 700, t: 1000 }, { x: 100, y: 700, t: 1080 }).defaultPrevented).toBe(true);
        expect(signClicks).toBe(1);
    });

    it('ទិសផ្ទុយ ៖ keyboard បិទ · អូស · សង្កត់យូរ · ម្រាមដៃពីរ · លែងដៃក្រៅប៊ូតុង ➜ មិនប៉ះ (browser ធ្វើខ្លួនឯង)', () => {
        setup();
        const name = byId('btName') as HTMLInputElement;
        const sign = byId('btSign');
        name.focus();
        expect(tap(sign, { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: 80 }).defaultPrevented).toBe(false);
        keyboard(336);
        expect(tap(sign, { x: 100, y: 700, t: 0 }, { x: 100, y: 700 + modalKeyboard.MODAL_TAP_SLOP_PX + 1, t: 80 }).defaultPrevented).toBe(false);
        expect(tap(sign, { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: modalKeyboard.MODAL_TAP_MAX_MS + 1 }).defaultPrevented).toBe(false);
        expect(tap(sign, { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: 80 }, 2).defaultPrevented).toBe(false);
        expect(tap(sign, { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: 80 }, 1, byId('btOther')).defaultPrevented).toBe(false);
        expect(signClicks).toBe(0);
        expect(otherClicks).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ ប៊ូតុង disabled · ប្រអប់វាយក្រៅប្រអប់ focus · គ្មានប្រអប់វាយ focus ➜ មិនប៉ះ · មិនចុច', () => {
        setup({ disabled: true });
        const name = byId('btName') as HTMLInputElement;
        name.focus();
        keyboard(336);
        expect(tap(byId('btSign'), { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: 80 }).defaultPrevented).toBe(false);
        expect(signClicks).toBe(0);
        name.blur();
        (byId('btOutside') as HTMLInputElement).focus();
        expect(tap(byId('btOther'), { x: 200, y: 700, t: 0 }, { x: 200, y: 700, t: 80 }).defaultPrevented).toBe(false);
        (byId('btOutside') as HTMLInputElement).blur();
        expect(tap(byId('btOther'), { x: 200, y: 700, t: 0 }, { x: 200, y: 700, t: 80 }).defaultPrevented).toBe(false);
        expect(otherClicks).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ Android · web (មិនមែន iOS standalone) ➜ មិនប៉ះ', () => {
        setup({ ios: false });
        const name = byId('btName') as HTMLInputElement;
        name.focus();
        keyboard(336);
        expect(tap(byId('btSign'), { x: 100, y: 700, t: 0 }, { x: 100, y: 700, t: 80 }).defaultPrevented).toBe(false);
        expect(signClicks).toBe(0);
    });
});
