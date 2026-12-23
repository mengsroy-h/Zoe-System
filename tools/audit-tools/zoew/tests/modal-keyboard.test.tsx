/**
 * ⛔ សំណើម្ចាស់គម្រោង ៖ «modal ណាដែលមានប្រអប់វាយបញ្ចូលអក្សរឬលេខ ឆ្លាតវៃ ចេះរំកិលពេលបាំង keyboard» ហើយបន្ទាប់មក ៖ «កុំអោយរំកិលឡើង
 *    ទាំងមូល ព្រោះ modal ខ្លះវែងអាចផុត (ឧ. API ស្វែងរកអតិថិជន) អោយរំកិលកុំអោយបាំងតែកន្លែងបញ្ចូលអក្សរឬលេខបានហើយ» · «ផ្ទៃថ្លាពីលើ keyboard
 *    ពណ៌ពីរខុសគ្នា»។ iPhone មិនបង្រួម layout viewport ពេល keyboard បើក ➜ `.modal` (fixed · ១០០%) នៅកណ្តាលអេក្រង់ពេញ។
 * ⛔ ច្បាប់ ៖ ប្រអប់បើក + `innerHeight - visualViewport.height` ≥ `KEYBOARD_MIN_INSET_PX` ➜ `uiState.modalViewportTop/Height` (ផ្ទៃមើលឃើញ) ·
 *    `body.modal-keyboard` · `--modal-kb-pan` · `--modal-kb-line` ➜ backdrop `.modal` ពេញ + `::after` ស្រទាប់ស្រអាប់ពណ៌តែមួយពីបន្ទាត់ keyboard ចុះក្រោម ·
 *    ប្រអប់ខាងលើគេដែលបាតនៅក្រោយ keyboard ➜ `uiState.modalKeyboardFit` ➜ `.modal-kb` ៖ ប្រអប់ខ្លីឡើងតែល្មមឲ្យបាតត្រឹម keyboard
 *    (`MODAL_KEYBOARD_GAP_PX`) ➜ ឃើញទាំងមូល (រូបថតម្ចាស់គម្រោង ៖ ប៊ូតុង PIN ត្រូវកាត់) · ប្រអប់វែងជាងផ្ទៃពីលើ keyboard ➜ កំពូលនៅកំពូលផ្ទៃមើលឃើញ
 *    (padding · ក្រោម status bar `--modal-safe-top` + គម្លាត ⛔ មិនដែលផុតអេក្រង់) ហើយរមូរក្នុងខ្លួន · ប្រអប់វាយដែល focus រមូរចូលមើលឃើញ
 *    (`revealFocusedModalField()` ៖ គម្លាត ≤ `MODAL_FIELD_MARGIN_PX`) · APK (viewport បង្រួម) ➜ គ្មានការប្តូរប្លង់ តែ `resize` បង្ហាញប្រអប់វាយ ·
 *    iPhone standalone ៖ ចុចប្រអប់វាយ (មិនទាន់ focus) ក្នុងប្រអប់ ➜ `focus({ preventScroll: true })` (caret នៅចុង) ➜ iOS មិនរំកិលទំព័រទាំងមូល។
 *    browser ពិតគ្រប់ប្រអប់ ៖ `tools/audit-tools/modal-keyboard-test.js` ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { uiState } from '../../../../ZoeW/src/core/state';
import { KEYBOARD_MIN_INSET_PX, noteKeyboardIntent, noteKeyboardViewport } from '../../../../ZoeW/src/app/behaviors/chrome-autohide';
import * as modalKeyboard from '../../../../ZoeW/src/app/behaviors/modal-keyboard';
import { Modal } from '../../../../ZoeW/src/app/components/modals/Modal';
import { DocumentEffects } from '../../../../ZoeW/src/app/components/shell/DocumentEffects';
import { commitNow } from '../../../../ZoeW/src/app/flush';
import { focusField, refTo } from '../../../../ZoeW/src/app/refs';
import { BatchScanModal } from '../../../../ZoeW/src/app/components/modals/BatchScanModal';
import { openBatchScanModal } from '../../../../ZoeW/src/features/batch-scan';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { byId, mount, unmount } from './native/react-harness';

const listeners: Array<[EventTarget, string, any, any]> = [];
const disposers: Array<() => void> = [];
const realInnerHeight = window.innerHeight;
let vv: EventTarget & { height: number; offsetTop: number };
let fakeScope: any;

function scope() {
    fakeScope = {
        disposed: false,
        listen(target: EventTarget | null | undefined, type: string, handler: any, options?: any) {
            if (!target) return;
            target.addEventListener(type, handler, options);
            listeners.push([target, type, handler, options]);
        },
        every() {}, onLoad() {}, onDispose(fn: () => void) { disposers.push(fn); }, dispose() {}
    };
    return fakeScope;
}

function rect(top: number, height: number) {
    return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON() {} } as DOMRect;
}

function keyboard(inset: number, offsetTop = 0) {
    vv.height = window.innerHeight - inset;
    vv.offsetTop = offsetTop;
    vv.dispatchEvent(new Event('resize'));
}

function scrollable(el: HTMLElement, scrollHeight: number, clientHeight: number) {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientHeight });
    el.style.overflowY = 'auto';
}

function box(el: HTMLElement, top: number, height: number) {
    el.getBoundingClientRect = () => rect(top, height);
    Object.defineProperty(el, 'offsetHeight', { configurable: true, value: height });
}

async function settle() {
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    commitNow();
}

function TwoModals() {
    return (
        <>
            <Modal id="manualAdjustModal" style={{ paddingTop: '12px' }}>
                <div className="modal-content" id="mkContent">
                    <input id="mkTop" type="text" />
                    <div id="mkScroll">
                        <input id="mkField" type="tel" />
                        <input id="mkDate" type="date" />
                        <select id="mkSelect"><option>a</option><option>b</option></select>
                        <input id="mkCheck" type="checkbox" />
                        <input id="mkReadonly" type="text" readOnly />
                        <textarea id="mkArea" defaultValue="abc" />
                    </div>
                    <div id="mkFoot" style={{ position: 'sticky', bottom: 0 }} />
                </div>
            </Modal>
            <Modal id="editPhoneModal" style={{ paddingTop: '12px' }}>
                <div className="modal-content" id="mkContent2">
                    <input id="mkPhone" type="tel" />
                </div>
            </Modal>
        </>
    );
}

function setIOSStandalone(on: boolean) {
    Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: on ? true : undefined });
    Object.defineProperty(window, 'CSS', { configurable: true, value: { supports: (p: string, v: string) => on && p === '-webkit-touch-callout' && v === 'none' } });
}

type Pt = { x: number; y: number; t: number; id?: number };

function touch(type: string, target: EventTarget, p: Pt, active: number) {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    const t = { identifier: p.id ?? 1, clientX: p.x, clientY: p.y, target };
    const list = Array.from({ length: active }, (_, i) => (i === 0 ? t : { ...t, identifier: 99 + i }));
    Object.defineProperty(ev, 'touches', { value: list });
    Object.defineProperty(ev, 'changedTouches', { value: [t] });
    Object.defineProperty(ev, 'timeStamp', { value: p.t });
    target.dispatchEvent(ev);
    return ev;
}

function tap(target: EventTarget, from: Pt, to: Pt, fingers = 1) {
    touch('touchstart', target, from, fingers);
    return touch('touchend', target, to, 0);
}

beforeEach(() => {
    try { localStorage.removeItem('zoew_keyboard_inset_v1'); } catch {}
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
    vv = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
    setIOSStandalone(false);
    uiState.modalViewportTop = 0;
    uiState.modalViewportHeight = 0;
    uiState.modalKeyboardFit = null;
    uiState.keyboardCover = 0;
});

afterEach(() => {
    disposers.splice(0).forEach((fn) => fn());
    listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
    ['manualAdjustModal', 'editPhoneModal', 'batchScanModal'].forEach((id) => closeModal(id));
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
});

describe('ប្រអប់ ⟷ keyboard ៖ ផ្ទៃមើលឃើញ (visualViewport)', () => {
    it('⛔ ប្រអប់បើក + keyboard បាំង ≥ KEYBOARD_MIN_INSET_PX ➜ ផ្ទៃមើលឃើញ (top · height) · គម្លាតតូចជាង · ប្រអប់បិទ · គ្មាន visualViewport ➜ null', () => {
        uiState.isModalOpen = true;
        vv.height = 844 - 336;
        expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 0, height: 508 });
        vv.offsetTop = 140;
        expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 140, height: 508 });
        vv.offsetTop = 900;
        expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 336, height: 508 });
        vv.offsetTop = -40;
        expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 0, height: 508 });
        vv.offsetTop = 0;
        vv.height = 844 - (KEYBOARD_MIN_INSET_PX - 1);
        expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
        vv.height = 844 - KEYBOARD_MIN_INSET_PX;
        expect(modalKeyboard.modalKeyboardViewport()).not.toBeNull();
        uiState.isModalOpen = false;
        expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
        uiState.isModalOpen = true;
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
        expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
    });

    it('ទិសផ្ទុយ ៖ តម្លៃខុស (NaN · ០ · អវិជ្ជមាន) មិនបោះ ហើយមិនប្តូរ · offsetTop NaN ➜ ០ · APK (innerHeight = visualViewport) ➜ null', () => {
        uiState.isModalOpen = true;
        for (const bad of [NaN, 0, -10, Infinity]) {
            vv.height = bad;
            expect(() => modalKeyboard.modalKeyboardViewport()).not.toThrow();
            expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
        }
        vv.height = 500;
        vv.offsetTop = NaN;
        expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 0, height: 500 });
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 508 });
        vv.height = 508;
        expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
    });
});

describe('zoom (pinch) មិនមែន keyboard ៖ keyboard = innerHeight − visualViewport.height × scale', () => {
    let field: HTMLInputElement;
    const KEY = 'zoew_keyboard_inset_v1';
    const zoom = (scale: unknown, height: number) => {
        (vv as any).scale = scale;
        vv.height = height;
        vv.dispatchEvent(new Event('resize'));
    };

    beforeEach(() => {
        field = document.createElement('input');
        field.type = 'text';
        document.body.append(field);
        field.focus();
        modalKeyboard.listenModalKeyboard(scope());
    });

    afterEach(() => {
        field.remove();
    });

    it('⛔ Chromium ពិត (កុំព្យូទ័រ trackpad pinch ១.៦) ៖ គ្មាន keyboard ➜ គ្មានផ្ទៃ keyboard · softKeyboardShown false (ម៉ាស៊ីនស្កេនពេលផ្ទាំងបើកចូលជួរ មិនចូល COD) · keyboardCover ០ · មិនចាំជា keyboard', () => {
        zoom(1.6, 844 / 1.6);
        uiState.isModalOpen = true;
        expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
        expect(modalKeyboard.softKeyboardShown()).toBe(false);
        expect(uiState.keyboardCover).toBe(0);
        expect(localStorage.getItem(KEY)).toBeNull();
    });

    it('⛔ zoom ១.៦ + keyboard ៣៣៦ ➜ ផ្ទៃមើលឃើញ (layout px) · ចាំ keyboard ពិត ៣៣៦ (មិនមែន ៥២៦)', () => {
        zoom(1.6, (844 - 336) / 1.6);
        uiState.isModalOpen = true;
        expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 0, height: 318 });
        expect(modalKeyboard.softKeyboardShown()).toBe(true);
        expect(JSON.parse(localStorage.getItem(KEY) || '{}')).toEqual({ [window.innerWidth + 'x844|text']: 336 });
    });

    it('ទិសផ្ទុយ ៖ scale ១ (Android · iPhone ធម្មតា) · គ្មាន scale · scale < ១ · NaN ➜ រូបមន្តដដែល (innerHeight − height)', () => {
        uiState.isModalOpen = true;
        for (const scale of [1, undefined, 0.5, NaN]) {
            zoom(scale, 844 - 336);
            expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 0, height: 508 });
            expect(uiState.keyboardCover).toBe(336);
            zoom(scale, 844 - (KEYBOARD_MIN_INSET_PX - 1));
            expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
        }
    });
});

describe('ប្រអប់ ⟷ keyboard ៖ ការតម្រូវ (modalKeyboardFitFor)', () => {
    const GAP = modalKeyboard.MODAL_KEYBOARD_GAP_PX;

    it('⛔ ប្រអប់នៅពីលើ keyboard រួច (គ្មានការរំកិល) ➜ null (មិនប្តូរអ្វីទាំងអស់)', () => {
        expect(modalKeyboard.modalKeyboardFitFor({ top: 100, height: 300, pad: 12, cap: 717 }, { top: 0, height: 508 })).toBeNull();
        expect(modalKeyboard.modalKeyboardFitFor({ top: 100, height: 508 - GAP - 100, pad: 12, cap: 717 }, { top: 0, height: 508 })).toBeNull();
    });

    it('⛔ ប្រអប់ខ្លី (PIN · កែលេខ) ដែល keyboard បាំង ➜ ឡើងតែល្មមឲ្យបាតត្រឹម keyboard ➜ ឃើញទាំងមូល (ប៊ូតុងមិនកាត់) · រូបថត iPhone 393×852 · keyboard ៤០០', () => {
        const pin = modalKeyboard.modalKeyboardFitFor({ top: 312, height: 228, pad: 12, cap: 724, safe: 47 }, { top: 0, height: 452 });
        expect(pin).toEqual({ top: 452 - GAP - 228, max: 228, shift: 452 - GAP - 228 - 12 });
        expect(pin!.max).toBeGreaterThanOrEqual(228);
        expect(modalKeyboard.modalKeyboardFitFor({ top: 400, height: 200, pad: 12, cap: 717 }, { top: 0, height: 508 }))
            .toEqual({ top: 300, max: 200, shift: 288 });
    });

    it('⛔ ប្រអប់វែងជាងផ្ទៃពីលើ keyboard ➜ កំពូលនៅកំពូលផ្ទៃមើលឃើញ (padding · ក្រោម status bar + គម្លាត) ⛔ មិនដែលផុតអេក្រង់ · បាតត្រឹម keyboard · រមូរក្នុងខ្លួន', () => {
        expect(modalKeyboard.modalKeyboardFitFor({ top: 63, height: 717, pad: 12, cap: 717 }, { top: 0, height: 508 }))
            .toEqual({ top: 12, max: 508 - GAP - 12, shift: 0 });
        expect(modalKeyboard.modalKeyboardFitFor({ top: 221, height: 410, pad: 12, cap: 724, safe: 47 }, { top: 0, height: 452 }))
            .toEqual({ top: 47 + GAP, max: 452 - GAP - 47 - GAP, shift: 47 + GAP - 12 });
        expect(modalKeyboard.modalKeyboardFitFor({ top: 30, height: 1000, pad: 12, cap: 300 }, { top: 0, height: 700 }))
            .toEqual({ top: 12, max: 300, shift: 0 });
    });

    it('⛔ iOS រំកិល visual viewport (offsetTop) ➜ ប្រអប់ខ្លីនៅទីតាំងលើអេក្រង់ដដែល (កំពូល layout = ដើម + offsetTop) · ប្រអប់វែងនៅកំពូលផ្ទៃមើលឃើញ', () => {
        expect(modalKeyboard.modalKeyboardFitFor({ top: 63, height: 717, pad: 12, cap: 717 }, { top: 140, height: 508 }))
            .toEqual({ top: 152, max: 508 - GAP - 12, shift: 140 });
        const small = modalKeyboard.modalKeyboardFitFor({ top: 100, height: 200, pad: 12, cap: 717 }, { top: 140, height: 508 });
        expect(small).toEqual({ top: 240, max: 140 + 508 - GAP - 240, shift: 228 });
        expect(small!.max).toBeGreaterThanOrEqual(200);
    });

    it('ទិសផ្ទុយ ៖ គ្មាន safe (Android · web) ➜ កំពូលអប្បបរមា = padding · តម្លៃខុសមិនបោះ', () => {
        expect(modalKeyboard.modalKeyboardFitFor({ top: 150, height: 300, pad: 12, cap: 717 }, { top: 0, height: 150 }))
            .toEqual({ top: 12, max: 150 - GAP - 12, shift: 0 });
        expect(modalKeyboard.modalKeyboardFitFor({ top: 150, height: 300, pad: 12, cap: 717, safe: NaN }, { top: 0, height: 150 }))
            .toEqual({ top: 12, max: 150 - GAP - 12, shift: 0 });
        expect(() => modalKeyboard.modalKeyboardFitFor({ top: NaN, height: NaN, pad: NaN, cap: Infinity }, { top: 0, height: 500 })).not.toThrow();
    });
});

describe('APK ៖ keyboard កំពុងលោត (KeyboardOpenHold) ➜ ប្រអប់នៅទីតាំងដែល WebView បង្រួមរួចនឹងដាក់ (modalKeyboardHoldFitFor)', () => {
    it('⛔ វីដេអូ APK ៖ ប្រអប់កណ្តាលផ្ទៃពីលើ keyboard = ប្លង់ក្រោយ WebView បង្រួម (padding · ៨៥vh តាមកម្ពស់ថ្មី) ➜ ផ្លាស់ទីតែម្តង', () => {
        expect(modalKeyboard.modalKeyboardHoldFitFor({ top: 252, height: 411, pad: 12, cap: 0.85 * 915 }, { top: 0, height: 585 }, 915))
            .toEqual({ top: 87, max: Math.floor(0.85 * 585), shift: 75, hold: true });
        expect(modalKeyboard.modalKeyboardHoldFitFor({ top: 343, height: 229, pad: 12, cap: 0.85 * 915 }, { top: 0, height: 585 }, 915))
            .toEqual({ top: 178, max: Math.floor(0.85 * 585), shift: 166, hold: true });
        expect(modalKeyboard.modalKeyboardHoldFitFor({ top: 69, height: 777, pad: 12, cap: 0.85 * 915 }, { top: 0, height: 585 }, 915))
            .toEqual({ top: 44, max: Math.floor(0.85 * 585), shift: 32, hold: true });
    });

    it('ទិសផ្ទុយ ៖ គ្មាន cap · ផ្ទៃតូចជាងប្រអប់ ➜ ពេញផ្ទៃ (padding) មិនលើស · តម្លៃខុសមិនបោះ ហើយមិនអវិជ្ជមាន', () => {
        expect(modalKeyboard.modalKeyboardHoldFitFor({ top: 10, height: 900, pad: 12, cap: Infinity }, { top: 0, height: 400 }, 800))
            .toEqual({ top: 12, max: 376, shift: 0, hold: true });
        const odd = modalKeyboard.modalKeyboardHoldFitFor({ top: NaN, height: NaN, pad: 12, cap: NaN }, { top: 0, height: 500 }, NaN);
        expect(() => modalKeyboard.modalKeyboardHoldFitFor({ top: 0, height: -5, pad: 12, cap: 0 }, { top: 0, height: 10 }, 0)).not.toThrow();
        expect(odd).toEqual({ top: 12, max: 476, shift: 0, hold: true });
        expect(modalKeyboard.modalKeyboardHoldFitFor({ top: 0, height: 100, pad: NaN, cap: 0 }, { top: 0, height: 300 }, 600))
            .toEqual({ top: 100, max: 300, shift: 100, hold: true });
    });
});

describe('ប្រអប់ ⟷ keyboard ៖ listener · state · DOM (Modal ពិត)', () => {
    function openLong(): { modal: HTMLElement; content: HTMLElement } {
        mount(<><DocumentEffects /><TwoModals /></>);
        modalKeyboard.listenModalKeyboard(scope());
        openModalHelper('manualAdjustModal');
        commitNow();
        const modal = byId('manualAdjustModal');
        const content = byId('mkContent');
        box(modal, 0, 844);
        box(content, 63, 717);
        return { modal, content };
    }

    it('⛔ keyboard បើក ➜ body.modal-keyboard · .modal-kb + --modal-kb-shift/max លើប្រអប់នោះ · --modal-kb-pan តាម offsetTop · keyboard បិទ ➜ ដក', async () => {
        const { modal } = openLong();
        await settle();
        byId('mkField').focus();
        keyboard(336);
        expect(uiState.modalViewportHeight).toBe(508);
        expect(document.body.classList.contains('modal-keyboard')).toBe(true);
        expect(uiState.modalKeyboardFit).toEqual({ id: 'manualAdjustModal', top: 12, max: 508 - modalKeyboard.MODAL_KEYBOARD_GAP_PX - 12, shift: 0 });
        expect(modal.classList.contains('modal-kb')).toBe(true);
        expect(modal.style.getPropertyValue('--modal-kb-shift')).toBe('0px');
        expect(modal.style.getPropertyValue('--modal-kb-max')).toBe((508 - modalKeyboard.MODAL_KEYBOARD_GAP_PX - 12) + 'px');
        expect(document.documentElement.style.getPropertyValue('--modal-kb-pan')).toBe('0px');
        expect(document.documentElement.style.getPropertyValue('--modal-kb-line')).toBe('508px');
        vv.offsetTop = 120;
        vv.dispatchEvent(new Event('scroll'));
        expect(uiState.modalViewportTop).toBe(120);
        expect(uiState.modalKeyboardFit!.top).toBe(132);
        expect(document.documentElement.style.getPropertyValue('--modal-kb-pan')).toBe('120px');
        expect(document.documentElement.style.getPropertyValue('--modal-kb-line')).toBe('628px');
        keyboard(0);
        expect(uiState.modalViewportHeight).toBe(0);
        expect(uiState.modalKeyboardFit).toBeNull();
        expect(document.body.classList.contains('modal-keyboard')).toBe(false);
        expect(modal.classList.contains('modal-kb')).toBe(false);
        expect(modal.style.getPropertyValue('--modal-kb-shift')).toBe('');
        expect(document.documentElement.style.getPropertyValue('--modal-kb-pan')).toBe('0px');
        expect(document.documentElement.style.getPropertyValue('--modal-kb-line')).toBe('100%');
    });

    it('⛔ ទីតាំងដើមវាស់ពេលមិនទាន់តម្រូវ ហើយរក្សាទុក (keyboard ប្តូរកម្ពស់មិនវាស់ប្រអប់ដែលបានតម្រូវ) · ប្រអប់ដែលនៅពីលើ keyboard ➜ គ្មាន .modal-kb', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const { content } = openLong();
        await settle();
        byId('mkField').focus();
        keyboard(336);
        box(content, 63, 437);
        keyboard(300);
        expect(uiState.modalKeyboardFit!.max).toBe(844 - 336 - modalKeyboard.MODAL_KEYBOARD_GAP_PX - 12);
        vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
        vi.useRealTimers();
        expect(uiState.modalKeyboardFit).toEqual({ id: 'manualAdjustModal', top: 12, max: 844 - 300 - modalKeyboard.MODAL_KEYBOARD_GAP_PX - 12, shift: 0 });
        keyboard(0);
        box(content, 300, 150);
        keyboard(336);
        expect(uiState.modalViewportHeight).toBe(508);
        expect(uiState.modalKeyboardFit).toBeNull();
        expect(byId('manualAdjustModal').classList.contains('modal-kb')).toBe(false);
    });

    it('⛔ iPhone ៖ ប្តូរពីប្រអប់វាយទៅ select · date (កង់ជ្រើសនៅកន្លែង keyboard) ➜ ផ្ទាំងនៅលើ មិនទម្លាក់ · ចាកចេញទៅគ្មានអ្វី ➜ ចុះតែម្តង · ទៅ checkbox ➜ ចុះ', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            openLong();
            await settle();
            byId('mkField').focus();
            keyboard(336);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            expect(uiState.modalViewportHeight).toBe(508);
            const between: number[] = [];
            const note = () => between.push(uiState.modalViewportHeight);
            document.addEventListener('focusout', note, true);
            byId('mkSelect').focus();
            document.removeEventListener('focusout', note, true);
            expect(document.activeElement).toBe(byId('mkSelect'));
            expect(between).toEqual([508]);
            expect(uiState.modalViewportHeight).toBe(508);
            keyboard(260);
            expect(uiState.modalViewportHeight).toBe(584);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            expect(uiState.modalViewportHeight).toBe(584);
            byId('mkSelect').blur();
            expect(uiState.modalViewportHeight).toBe(0);
            keyboard(120);
            expect(uiState.modalViewportHeight).toBe(0);
            byId('mkSelect').focus();
            expect(uiState.modalViewportHeight).toBe(724);
            keyboard(260);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            expect(uiState.modalViewportHeight).toBe(584);
            byId('mkSelect').blur();
            keyboard(0);
            expect(uiState.modalViewportHeight).toBe(0);

            byId('mkField').focus();
            keyboard(336);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            byId('mkDate').focus();
            expect(uiState.modalViewportHeight).toBe(508);
            byId('mkField').focus();
            expect(uiState.modalViewportHeight).toBe(508);
            keyboard(0);

            byId('mkField').focus();
            keyboard(336);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            byId('mkCheck').focus();
            expect(uiState.modalViewportHeight).toBe(0);
            keyboard(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('⛔ ប្រអប់បិទ (keyboard នៅបើក) ➜ ០ · បើកប្រអប់ខណៈ keyboard បើក ➜ វាស់ក្រោយ React គូរ (microtask) · ជាន់ប្រអប់ ➜ តម្រូវតែប្រអប់ខាងលើគេ (ប្រអប់ដែលមើលឃើញ)', async () => {
        openLong();
        await settle();
        byId('mkField').focus();
        keyboard(336);
        expect(uiState.modalKeyboardFit!.id).toBe('manualAdjustModal');
        openModalHelper('editPhoneModal');
        commitNow();
        box(byId('editPhoneModal'), 0, 844);
        box(byId('mkContent2'), 400, 200);
        await settle();
        expect(uiState.modalKeyboardFit!.id).toBe('editPhoneModal');
        expect(byId('manualAdjustModal').classList.contains('modal-kb')).toBe(false);
        expect(byId('editPhoneModal').classList.contains('modal-kb')).toBe(true);
        closeModal('editPhoneModal');
        await settle();
        expect(uiState.modalKeyboardFit!.id).toBe('manualAdjustModal');
        closeModal('manualAdjustModal');
        await settle();
        expect(uiState.modalViewportHeight).toBe(0);
        expect(uiState.modalKeyboardFit).toBeNull();
        expect(document.body.classList.contains('modal-keyboard')).toBe(false);
        openModalHelper('editPhoneModal');
        await settle();
        expect(uiState.modalViewportHeight).toBe(508);
        expect(uiState.modalKeyboardFit!.id).toBe('editPhoneModal');
    });

    it('⛔ ប្រអប់វាយនៅក្រោមផ្ទៃរមូរ ➜ រមូរឡើងឲ្យឃើញ (គម្លាត MODAL_FIELD_MARGIN_PX) · នៅខាងលើ ➜ រមូរចុះ · មើលឃើញហើយ ➜ មិនប៉ះ', async () => {
        const { content } = openLong();
        await settle();
        scrollable(content, 900, 400);
        content.scrollTop = 0;
        box(content, 50, 400);
        let fieldTop = 600;
        const field = byId('mkField');
        field.getBoundingClientRect = () => rect(fieldTop - content.scrollTop, 40);
        field.focus();
        keyboard(336);
        expect(content.scrollTop).toBe(600 + 40 - (450 - modalKeyboard.MODAL_FIELD_MARGIN_PX));
        const after = content.scrollTop;
        modalKeyboard.revealFocusedModalField();
        expect(content.scrollTop).toBe(after);
        fieldTop = 100;
        content.scrollTop = 300;
        modalKeyboard.revealFocusedModalField();
        expect(content.scrollTop).toBe(300 + (100 - 300) - (50 + modalKeyboard.MODAL_FIELD_MARGIN_PX));
    });

    it('⛔ របាខាងក្រោម sticky (ផ្ទាំង Sign) ➜ ប្រអប់វាយរមូរមកពីលើរបា មិនលាក់ពីក្រោយរបា · របាគ្មានកម្ពស់ ➜ ដូចមុន', async () => {
        const { content } = openLong();
        await settle();
        scrollable(content, 900, 400);
        content.scrollTop = 0;
        box(content, 50, 400);
        const foot = byId('mkFoot');
        foot.getBoundingClientRect = () => rect(370, 80);
        const field = byId('mkField');
        field.getBoundingClientRect = () => rect(600 - content.scrollTop, 40);
        field.focus();
        modalKeyboard.revealFocusedModalField();
        expect(field.getBoundingClientRect().bottom).toBe(370 - modalKeyboard.MODAL_FIELD_MARGIN_PX);
        content.scrollTop = 0;
        foot.getBoundingClientRect = () => rect(0, 0);
        modalKeyboard.revealFocusedModalField();
        expect(field.getBoundingClientRect().bottom).toBe(450 - modalKeyboard.MODAL_FIELD_MARGIN_PX);
    });

    it('⛔ អ្នករមូរតូច (ទាបជាងប្រអប់វាយ + គម្លាតពីរ) ➜ គម្លាតបង្រួម ប្រអប់វាយនៅក្នុង · ប្រអប់វាយខ្ពស់ជាងផ្ទៃ ➜ ផ្នែកខាងលើនៅកំពូលផ្ទៃ', async () => {
        const { content } = openLong();
        await settle();
        const inner = byId('mkScroll');
        scrollable(inner, 300, 53);
        inner.scrollTop = 0;
        inner.getBoundingClientRect = () => rect(170, 53);
        const field = byId('mkField');
        field.getBoundingClientRect = () => rect(260 - inner.scrollTop, 46);
        field.focus();
        modalKeyboard.revealFocusedModalField();
        const r = field.getBoundingClientRect();
        expect(r.top).toBeGreaterThanOrEqual(170);
        expect(r.bottom).toBeLessThanOrEqual(223);
        scrollable(content, 900, 300);
        content.scrollTop = 0;
        box(content, 50, 300);
        const area = byId('mkArea');
        area.getBoundingClientRect = () => rect(500 - content.scrollTop, 400);
        area.focus();
        modalKeyboard.revealFocusedModalField();
        expect(area.getBoundingClientRect().top).toBe(50);
    });

    it('⛔ រូបថត iPhone ៖ ប្រអប់ PIN ខ្លី (៣៩៣×៨៥២ · keyboard ៤០០) ➜ ឡើងល្មម ឃើញទាំងមូល · ប្រអប់វែង + status bar (--modal-safe-top) ➜ កំពូលក្រោម status bar + គម្លាត', async () => {
        mount(<><DocumentEffects /><TwoModals /></>);
        modalKeyboard.listenModalKeyboard(scope());
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 852 });
        vv.height = 852;
        openModalHelper('editPhoneModal');
        commitNow();
        const modal = byId('editPhoneModal');
        box(modal, 0, 852);
        box(byId('mkContent2'), 312, 228);
        await settle();
        byId('mkPhone').focus();
        keyboard(400);
        const GAP = modalKeyboard.MODAL_KEYBOARD_GAP_PX;
        expect(uiState.modalKeyboardFit).toEqual({ id: 'editPhoneModal', top: 452 - GAP - 228, max: 228, shift: 452 - GAP - 228 - 12 });
        keyboard(0);
        expect(uiState.modalKeyboardFit).toBeNull();
        box(byId('mkContent2'), 221, 410);
        modal.style.setProperty('--modal-safe-top', '47px');
        keyboard(400);
        expect(uiState.modalKeyboardFit).toEqual({ id: 'editPhoneModal', top: 47 + GAP, max: 452 - GAP - 47 - GAP, shift: 47 + GAP - 12 });
        keyboard(0);
        expect(uiState.modalKeyboardFit).toBeNull();
    });

    it('⛔ APK ៖ WebView បង្រួម (គ្មាន inset) ➜ គ្មាន .modal-kb · resize ➜ ប្រអប់វាយដែល focus រមូរមកមើលឃើញ · focus ក្រៅប្រអប់ ➜ មិនរមូរ', async () => {
        const { content } = openLong();
        await settle();
        scrollable(content, 900, 400);
        content.scrollTop = 0;
        box(content, 30, 400);
        const field = byId('mkField');
        field.getBoundingClientRect = () => rect(700 - content.scrollTop, 40);
        field.focus();
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 508 });
        vv.height = 508;
        vv.dispatchEvent(new Event('resize'));
        window.dispatchEvent(new Event('resize'));
        expect(uiState.modalViewportHeight).toBe(0);
        expect(uiState.modalKeyboardFit).toBeNull();
        expect(content.scrollTop).toBe(700 + 40 - (430 - modalKeyboard.MODAL_FIELD_MARGIN_PX));
        const outside = document.createElement('input');
        document.body.appendChild(outside);
        outside.focus();
        content.scrollTop = 0;
        window.dispatchEvent(new Event('resize'));
        expect(content.scrollTop).toBe(0);
        outside.remove();
    });

    it('⛔ វីដេអូ APK ៖ hold ចប់ ➜ WebView បង្រួម ខណៈ visualViewport នៅរាយការណ៍ keyboard (inset ចាស់ ៣–៥ ស៊ុម) ➜ uiState.keyboardOpen ➜ គ្មាន .modal-kb (ប្រអប់មិនស្ទុះទៅលើ) · លំដាប់ resize ណាក៏ដោយ', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        try {
            const { modal } = openLong();
            await settle();
            noteKeyboardViewport();
            const field = byId('mkField');
            const holdThenRelease = async (visualFirst: boolean) => {
                field.focus();
                noteKeyboardIntent({ target: field } as unknown as Event);
                keyboard(336);
                await settle();
                expect(uiState.keyboardOpen).toBe(false);
                expect(uiState.modalKeyboardFit && uiState.modalKeyboardFit.hold).toBe(true);
                expect(modal.classList.contains('modal-kb')).toBe(true);
                Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 508 });
                if (visualFirst) keyboard(336);
                else noteKeyboardViewport();
                await settle();
                expect(uiState.keyboardOpen).toBe(true);
                expect(uiState.modalViewportHeight).toBe(0);
                expect(uiState.modalKeyboardFit).toBeNull();
                expect(uiState.keyboardCover).toBe(0);
                expect(modal.classList.contains('modal-kb')).toBe(false);
                expect(document.body.classList.contains('modal-keyboard')).toBe(false);
                keyboard(0);
                await settle();
                expect(uiState.modalKeyboardFit).toBeNull();
                Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
                keyboard(0);
                await settle();
                expect(uiState.keyboardOpen).toBe(false);
            };
            await holdThenRelease(true);
            await holdThenRelease(false);
        } finally {
            (window as any).Capacitor = undefined;
            noteKeyboardViewport();
        }
        expect(uiState.keyboardOpen).toBe(false);
    });

    it('⛔ វីដេអូ Sign · ZTO APK ៖ WebView បង្រួម + visual viewport រំកិល ➜ ប្រអប់តាម offsetTop ដោយប្រើកម្ពស់ WebView ពេញ · inset ចាស់មិនច្របាច់កាត · គ្មាន keyboardCover', () => {
        const capacitor = (window as any).Capacitor;
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        uiState.isModalOpen = true;
        uiState.keyboardOpen = true;
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 508 });
        try {
            for (const height of [172, 508]) {
                vv.height = height;
                for (const pan of [1, 100, 180.4]) {
                    vv.offsetTop = pan;
                    expect(modalKeyboard.keyboardVisibleViewport()).toBeNull();
                    modalKeyboard.measureKeyboardCover();
                    expect(uiState.keyboardCover).toBe(0);
                    expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: Math.round(pan), height: 508 });
                }
                for (const pan of [0, -40, NaN, Infinity]) {
                    vv.offsetTop = pan;
                    expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
                }
            }
            vv.offsetTop = 100;
            uiState.isModalOpen = false;
            expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
            uiState.isModalOpen = true;
            uiState.keyboardOpen = false;
            expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
        } finally {
            (window as any).Capacitor = capacitor;
            uiState.keyboardOpen = false;
        }
    });

    it('ទិសផ្ទុយ ៖ Chrome Android PWA និង iOS ➜ visual viewport រំកិលមិនប្រើកម្ពស់ WebView របស់ APK · keyboardOpen គ្មានផ្ទៃ keyboard ដដែល', () => {
        const capacitor = (window as any).Capacitor;
        const userAgentData = Object.getOwnPropertyDescriptor(window.navigator, 'userAgentData');
        (window as any).Capacitor = undefined;
        uiState.isModalOpen = true;
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 508 });
        vv.height = 172;
        vv.offsetTop = 100;
        try {
            for (const ios of [false, true]) {
                setIOSStandalone(ios);
                Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: ios ? undefined : { platform: 'Android' } });
                uiState.keyboardOpen = false;
                expect(modalKeyboard.modalKeyboardViewport()).toEqual({ top: 100, height: 172 });
                modalKeyboard.measureKeyboardCover();
                expect(uiState.keyboardCover).toBe(236);
                uiState.keyboardOpen = true;
                expect(modalKeyboard.modalKeyboardViewport()).toBeNull();
                expect(modalKeyboard.keyboardVisibleViewport()).toBeNull();
                modalKeyboard.measureKeyboardCover();
                expect(uiState.keyboardCover).toBe(0);
            }
        } finally {
            (window as any).Capacitor = capacitor;
            if (userAgentData) Object.defineProperty(window.navigator, 'userAgentData', userAgentData);
            else delete (window.navigator as any).userAgentData;
            setIOSStandalone(false);
            uiState.keyboardOpen = false;
        }
    });

    it('⛔ វីដេអូ Android (ផ្ទាំង «កែប្រែ COD, DOD» · keyboard លេខ) ៖ ពេលចាប់ផ្តើម keyboard ប្រាប់កម្ពស់ចាស់ (QWERTY ៣៨០) ហើយស្ងប់ keyboard លេខ (៣០០) ➜ កាតមិនចុះ (នៅមើលឃើញពេញ) · keyboard ខ្ពស់ជាង ➜ ឡើង · បិទ ➜ ដក · Chrome Android', async () => {
        Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: { platform: 'Android' } });
        try {
            const { content } = openLong();
            box(content, 300, 240);
            await settle();
            byId('mkField').focus();
            keyboard(380);
            await settle();
            expect(uiState.modalKeyboardFit).toEqual({ id: 'manualAdjustModal', top: 112, max: 440, shift: 100, hold: true });
            keyboard(300);
            await settle();
            expect(uiState.modalKeyboardFit && uiState.modalKeyboardFit.top).toBe(112);
            keyboard(420);
            await settle();
            expect(uiState.modalKeyboardFit && uiState.modalKeyboardFit.top).toBe(92);
            keyboard(0);
            await settle();
            expect(uiState.modalKeyboardFit).toBeNull();
            keyboard(300);
            await settle();
            expect(uiState.modalKeyboardFit && uiState.modalKeyboardFit.top).toBe(152);
        } finally {
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: undefined });
        }
    });

    it('⛔ វីដេអូ APK (keyboard លេខ) ៖ hold ប្រាប់ ៣៨០ ➜ កាត 112 · hold ចប់ WebView បង្រួមតាម keyboard ពិត ៣០០ (keyboardOpen) ➜ កាតនៅ 112 (មិនចុះ 152) · keyboard បិទ ➜ ដក · hold ស្មើ WebView ➜ ដកការតម្រូវដូចដើម', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        try {
            const { content } = openLong();
            box(content, 300, 240);
            await settle();
            noteKeyboardViewport();
            const field = byId('mkField');
            field.focus();
            noteKeyboardIntent({ target: field } as unknown as Event);
            keyboard(380);
            await settle();
            expect(uiState.modalKeyboardFit).toEqual({ id: 'manualAdjustModal', top: 112, max: 440, shift: 100, hold: true });
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 - 300 });
            keyboard(300);
            await settle();
            expect(uiState.keyboardOpen).toBe(true);
            keyboard(0);
            await settle();
            expect(uiState.modalKeyboardFit && uiState.modalKeyboardFit.top).toBe(112);
            for (const pan of [1, 100, 180, 0]) {
                keyboard(300, pan);
                await settle();
                expect(uiState.keyboardOpen).toBe(true);
                expect(uiState.keyboardCover).toBe(0);
                expect(uiState.modalKeyboardFit).toEqual({ id: 'manualAdjustModal', top: 112 + pan, max: 440, shift: 100 + pan, hold: true });
            }
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
            keyboard(0);
            await settle();
            expect(uiState.keyboardOpen).toBe(false);
            expect(uiState.modalKeyboardFit).toBeNull();
            field.focus();
            noteKeyboardIntent({ target: field } as unknown as Event);
            keyboard(300);
            await settle();
            expect(uiState.modalKeyboardFit && uiState.modalKeyboardFit.top).toBe(152);
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 - 300 });
            keyboard(300);
            await settle();
            keyboard(0);
            await settle();
            expect(uiState.keyboardOpen).toBe(true);
            expect(uiState.modalKeyboardFit).toBeNull();
        } finally {
            (window as any).Capacitor = undefined;
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
            noteKeyboardViewport();
        }
    });

    it('⛔ ឆ្លាតវៃ (APK) ៖ ចាំកម្ពស់ keyboard ពិតក្រោយ WebView បង្រួម តាមប្រភេទ keyboard (keyboard ក្រុមហ៊ុនផ្សេង · ពង្រីកទំហំ) ➜ បើកលើកក្រោយ keyboard ប្រាប់កម្ពស់ចាស់ (៣៨០) ក៏កាតទៅទីតាំងពិត (152) តែម្តង · keyboard ពង្រីក (៣៦០) ➜ ឡើងម្តង ហើយចាំថ្មី · កម្ពស់ពេល hold មិនចាំ · keyboard អក្សរមិនប្រើកម្ពស់ keyboard លេខ', async () => {
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const KEY = 'zoew_keyboard_inset_v1';
        const memory = () => JSON.parse(localStorage.getItem(KEY) || '{}');
        const tel = window.innerWidth + 'x844|tel';
        try {
            const { content } = openLong();
            box(content, 300, 240);
            await settle();
            noteKeyboardViewport();
            const open = async (field: HTMLElement, announced: number, real: number) => {
                field.focus();
                noteKeyboardIntent({ target: field } as unknown as Event);
                keyboard(announced);
                await settle();
                const hold = uiState.modalKeyboardFit ? uiState.modalKeyboardFit.top : null;
                const before = memory();
                vi.advanceTimersByTime(modalKeyboard.KEYBOARD_TRUST_MS * 3);
                expect(memory()).toEqual(before);
                Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 - real });
                keyboard(0);
                await settle();
                expect(uiState.keyboardOpen).toBe(true);
                const after = uiState.modalKeyboardFit ? uiState.modalKeyboardFit.top : null;
                vi.advanceTimersByTime(modalKeyboard.KEYBOARD_SETTLE_MS);
                await settle();
                return { hold, after };
            };
            const close = async () => {
                Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
                keyboard(0);
                await settle();
                expect(uiState.keyboardOpen).toBe(false);
                expect(uiState.modalKeyboardFit).toBeNull();
            };
            const field = byId('mkField');
            expect(await open(field, 380, 300)).toEqual({ hold: 112, after: 112 });
            expect(memory()[tel]).toBe(300);
            await close();
            expect(await open(field, 380, 300)).toEqual({ hold: 152, after: null });
            expect(memory()[tel]).toBe(300);
            await close();
            expect(await open(field, 360, 360)).toEqual({ hold: 152, after: null });
            expect(memory()[tel]).toBe(360);
            await close();
            expect(await open(field, 380, 360)).toEqual({ hold: 122, after: null });
            await close();
            const text = byId('mkTop');
            expect(await open(text, 380, 380)).toEqual({ hold: 112, after: null });
            expect(memory()[window.innerWidth + 'x844|text']).toBe(380);
            expect(memory()[tel]).toBe(360);
            await close();
        } finally {
            vi.useRealTimers();
            (window as any).Capacitor = undefined;
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
            noteKeyboardViewport();
        }
    });

    it('⛔ ឆ្លាតវៃ (Chrome Android) ៖ keyboard ស្ងប់ KEYBOARD_TRUST_MS (visualViewport) ឬ ទំព័របង្រួម ➜ ចាំកម្ពស់ពិត · បើកលើកក្រោយកាតទៅទីតាំងពិតតែម្តង · ទំព័របង្រួម (keyboard នៅបើក) ➜ កាតមិនចុះ · keyboard ប្តូរខណៈមិនទាន់ស្ងប់ · កំពុងបិទ ➜ មិនចាំ', async () => {
        Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: { platform: 'Android' } });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const KEY = 'zoew_keyboard_inset_v1';
        const memory = () => JSON.parse(localStorage.getItem(KEY) || '{}');
        const tel = window.innerWidth + 'x844|tel';
        const top = () => uiState.modalKeyboardFit ? uiState.modalKeyboardFit.top : null;
        try {
            const { content } = openLong();
            box(content, 300, 240);
            await settle();
            const field = byId('mkField');
            field.focus();
            keyboard(380);
            await settle();
            expect(top()).toBe(112);
            vi.advanceTimersByTime(modalKeyboard.KEYBOARD_TRUST_MS - 100);
            keyboard(300);
            await settle();
            expect(top()).toBe(112);
            vi.advanceTimersByTime(modalKeyboard.KEYBOARD_TRUST_MS - 1);
            expect(memory()[tel]).toBeUndefined();
            vi.advanceTimersByTime(1);
            await settle();
            expect(memory()[tel]).toBe(300);
            expect(top()).toBe(112);
            keyboard(200);
            keyboard(0);
            await settle();
            vi.advanceTimersByTime(modalKeyboard.KEYBOARD_TRUST_MS * 2);
            expect(memory()[tel]).toBe(300);
            expect(top()).toBeNull();
            keyboard(380);
            await settle();
            expect(top()).toBe(152);
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 - 300 });
            keyboard(0);
            await settle();
            expect(uiState.keyboardOpen).toBe(false);
            expect(top()).toBeNull();
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
            keyboard(0);
            await settle();
            byId('mkTop').focus();
            keyboard(380);
            await settle();
            expect(top()).toBe(112);
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 - 300 });
            keyboard(0);
            await settle();
            expect(top()).toBe(112);
            vi.advanceTimersByTime(modalKeyboard.KEYBOARD_SETTLE_MS - 1);
            expect(memory()[window.innerWidth + 'x844|text']).toBeUndefined();
            vi.advanceTimersByTime(1);
            expect(memory()[window.innerWidth + 'x844|text']).toBe(300);
            expect(memory()[tel]).toBe(300);
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
            keyboard(0);
            await settle();
            expect(top()).toBeNull();
        } finally {
            vi.useRealTimers();
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: undefined });
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
        }
    });

    it('⛔ iPhone ៖ កម្ពស់ keyboard ចាំរួច ➜ ចុចប្រអប់វាយ ផ្ទាំងទៅទីតាំងចុងក្រោយតែម្តងមុន keyboard លោត · keyboard មិនមក ➜ ត្រឡប់វិញ ហើយលែងទាយ', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        localStorage.setItem('zoew_keyboard_inset_v1', JSON.stringify({ [window.innerWidth + 'x844|tel']: 336 }));
        const height = () => uiState.modalViewportHeight;
        const tapField = () => {
            tap(byId('mkField'), { x: 50, y: 400, t: 0 }, { x: 50, y: 400, t: 60 });
            byId('mkField').focus();
            return height();
        };
        try {
            openLong();
            await settle();
            expect(tapField()).toBe(508);
            expect([150, 290, 336].map((inset) => { keyboard(inset); return height(); })).toEqual([508, 508, 508]);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            expect(height()).toBe(508);
            byId('mkField').blur();
            keyboard(0);
            expect(height()).toBe(0);
            expect(tapField()).toBe(508);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_FORECAST_MS);
            expect(height(), 'ប្រើ keyboard ខាងក្រៅ ➜ គ្មាន keyboard លើអេក្រង់').toBe(0);
            byId('mkField').blur();
            expect(tapField()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('⛔ iPhone ៖ keyboard នៅប្តូរកម្ពស់ ➜ ផ្ទាំងមិនលោតតាមពាក់កណ្តាលផ្លូវ ៖ ពេលស្ងប់រាប់ពីការប្តូរចុងក្រោយ', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const half = modalKeyboard.IOS_KEYBOARD_SETTLE_MS / 2, seen: number[] = [];
        const wait = (ms: number) => { vi.advanceTimersByTime(ms); seen.push(uiState.modalViewportHeight); };
        try {
            openLong();
            await settle();
            byId('mkField').focus();
            keyboard(250);
            wait(half);
            keyboard(336);
            wait(half);
            wait(half - 1);
            wait(1);
            expect(seen).toEqual([594, 594, 594, 508]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('⛔ keyboard បើករួច ➜ focus ទៅប្រអប់វាយដែល keyboard បាំង (ប៊ូតុង «បន្ទាប់» លើ keyboard) ➜ រមូរឲ្យឃើញភ្លាម', async () => {
        const { content } = openLong();
        await settle();
        scrollable(content, 900, 400);
        content.scrollTop = 0;
        box(content, 50, 400);
        byId('mkTop').getBoundingClientRect = () => rect(80 - content.scrollTop, 40);
        byId('mkField').getBoundingClientRect = () => rect(600 - content.scrollTop, 40);
        byId('mkTop').focus();
        keyboard(336);
        expect(content.scrollTop).toBe(0);
        byId('mkField').focus({ preventScroll: true });
        expect(content.scrollTop).toBe(600 + 40 - (450 - modalKeyboard.MODAL_FIELD_MARGIN_PX));
    });

    it('ទិសផ្ទុយ ៖ focus ក្រៅប្រអប់ (ឧ. ប្រអប់ស្វែងរក) ➜ មិនរមូរ · dispose ➜ ០ ហើយ listener ដក', async () => {
        const { content } = openLong();
        await settle();
        const outside = document.createElement('input');
        document.body.appendChild(outside);
        scrollable(content, 900, 400);
        outside.focus();
        keyboard(336);
        expect(content.scrollTop).toBe(0);
        disposers.splice(0).forEach((fn) => fn());
        listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
        expect(uiState.modalViewportHeight).toBe(0);
        expect(uiState.modalKeyboardFit).toBeNull();
        keyboard(300);
        expect(uiState.modalViewportHeight).toBe(0);
        outside.remove();
    });
});

describe('iPhone standalone ៖ ចុចប្រអប់វាយក្នុងប្រអប់ ➜ focus ដោយគ្មានការរំកិលទំព័រ', () => {
    let focusCalls: Array<{ id: string; options: any; caret: number | null }>;
    let refuse: boolean;

    function setup(ios = true) {
        setIOSStandalone(ios);
        mount(<TwoModals />);
        modalKeyboard.listenModalKeyboard(scope());
        openModalHelper('manualAdjustModal');
        commitNow();
        focusCalls = [];
        refuse = false;
        const realFocus = HTMLElement.prototype.focus;
        for (const id of ['mkField', 'mkArea', 'mkDate', 'mkCheck', 'mkReadonly', 'mkTop']) {
            const el = byId(id) as HTMLInputElement;
            el.focus = function (this: HTMLInputElement, options?: any) {
                let caret: number | null;
                try { caret = this.selectionStart; } catch { caret = null; }
                focusCalls.push({ id, options, caret });
                if (!refuse) realFocus.call(this, options);
            } as any;
        }
    }

    it('⛔ ចុច (មិនអូស · ម្រាមដៃមួយ) ប្រអប់វាយដែលមិនទាន់ focus ➜ touchend preventDefault · focus({ preventScroll: true }) · caret នៅចុង', () => {
        setup();
        const area = byId('mkArea') as HTMLTextAreaElement;
        const end = tap(area, { x: 50, y: 300, t: 0 }, { x: 52, y: 303, t: 120 });
        expect(end.defaultPrevented).toBe(true);
        expect(focusCalls).toEqual([{ id: 'mkArea', options: { preventScroll: true }, caret: 3 }]);
        expect(document.activeElement).toBe(area);
        expect(area.selectionStart).toBe(3);
        expect(area.selectionEnd).toBe(3);
        const field = byId('mkField');
        const second = tap(field, { x: 50, y: 200, t: 1000 }, { x: 50, y: 200, t: 1100 });
        expect(second.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(field);
    });

    it('⛔ វីដេអូ iPhone ៖ ប្រអប់វាយ focus ដោយកូដ (ឧ. «បញ្ចូលច្រើន» ១៥០ms ៖ គ្មាន keyboard) ➜ ចុច ➜ preventDefault · blur + focus({ preventScroll }) (iOS មិនរំកិល document ពេលបើក keyboard)', () => {
        setup();
        const field = byId('mkField');
        field.focus({ preventScroll: true });
        focusCalls = [];
        const end = tap(field, { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 });
        expect(end.defaultPrevented).toBe(true);
        expect(focusCalls).toEqual([{ id: 'mkField', options: { preventScroll: true }, caret: 0 }]);
        expect(document.activeElement).toBe(field);
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់វាយដែល focus រួច + keyboard បើក ➜ iOS ធ្វើខ្លួនឯង (ដាក់ caret តាមកន្លែងចុច) · ចុចរួចម្តង (keyboard អណ្តែតលើ iPad ៖ visualViewport មិនបង្រួម) ➜ iOS ធ្វើខ្លួនឯង · focus ម្តងទៀតដោយកូដ ➜ ចាប់វិញ', () => {
        setup();
        const field = byId('mkField');
        field.focus();
        keyboard(336);
        focusCalls = [];
        expect(tap(field, { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }).defaultPrevented).toBe(false);
        keyboard(0);
        field.blur();
        expect(tap(field, { x: 50, y: 200, t: 100 }, { x: 50, y: 200, t: 180 }).defaultPrevented).toBe(true);
        expect(tap(field, { x: 50, y: 200, t: 300 }, { x: 50, y: 200, t: 380 }).defaultPrevented).toBe(false);
        expect(focusCalls.length).toBe(1);
        field.blur();
        field.focus({ preventScroll: true });
        focusCalls = [];
        expect(tap(field, { x: 50, y: 200, t: 500 }, { x: 50, y: 200, t: 580 }).defaultPrevented).toBe(true);
        expect(focusCalls.length).toBe(1);
    });

    it('ទិសផ្ទុយ ៖ អូស · សង្កត់យូរ · ម្រាមដៃពីរ · date · checkbox · readonly ➜ iOS ធ្វើខ្លួនឯង', () => {
        setup();
        const field = byId('mkField');
        focusCalls = [];
        expect(tap(field, { x: 50, y: 200, t: 0 }, { x: 50, y: 200 + modalKeyboard.MODAL_TAP_SLOP_PX + 1, t: 80 }).defaultPrevented).toBe(false);
        expect(tap(field, { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: modalKeyboard.MODAL_TAP_MAX_MS + 1 }).defaultPrevented).toBe(false);
        expect(tap(field, { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }, 2).defaultPrevented).toBe(false);
        for (const id of ['mkDate', 'mkCheck', 'mkReadonly']) {
            expect(tap(byId(id), { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }).defaultPrevented).toBe(false);
        }
        expect(focusCalls).toEqual([]);
    });

    it('⛔ រាយការណ៍ម្ចាស់គម្រោង (APK · Sign ZTO ៖ ចុចកន្លែងវាយ Barcode ➜ ទំព័រទាំងមូលរុញឡើងមួយភ្លែត) ៖ APK ➜ ចុចប្រអប់វាយក្នុងប្រអប់ ➜ preventDefault · focus({ preventScroll }) (WebView រំលង ScrollFocusedEditableElementIntoView) · រមូរប្រអប់វាយចូលមើលឃើញក្នុងកាតដោយ App · focus រួច + keyboard បើក ➜ មិនប៉ះ · ទិសផ្ទុយ Chrome Android ➜ មិនប៉ះ', () => {
        const capacitor = (window as any).Capacitor;
        setup(false);
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        try {
            const scroller = byId('mkScroll');
            scrollable(scroller, 900, 400);
            box(scroller, 100, 400);
            const field = byId('mkField');
            field.getBoundingClientRect = () => rect(480 - scroller.scrollTop, 40);
            const end = tap(field, { x: 50, y: 490, t: 0 }, { x: 51, y: 491, t: 90 });
            expect(end.defaultPrevented).toBe(true);
            expect(focusCalls).toEqual([{ id: 'mkField', options: { preventScroll: true }, caret: 0 }]);
            expect(document.activeElement).toBe(field);
            expect(scroller.scrollTop).toBe(520 - (500 - modalKeyboard.MODAL_FIELD_MARGIN_PX));
            uiState.keyboardOpen = true;
            focusCalls = [];
            expect(tap(field, { x: 50, y: 460, t: 200 }, { x: 50, y: 460, t: 260 }).defaultPrevented).toBe(false);
            const area = byId('mkArea') as HTMLTextAreaElement;
            expect(tap(area, { x: 50, y: 300, t: 400 }, { x: 50, y: 300, t: 460 }).defaultPrevented).toBe(true);
            expect(focusCalls).toEqual([{ id: 'mkArea', options: { preventScroll: true }, caret: 3 }]);
            expect(document.activeElement).toBe(area);
            uiState.keyboardOpen = false;
            area.blur();
            (window as any).Capacitor = undefined;
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: { platform: 'Android' } });
            focusCalls = [];
            expect(tap(field, { x: 50, y: 300, t: 600 }, { x: 50, y: 300, t: 660 }).defaultPrevented).toBe(false);
            expect(focusCalls).toEqual([]);
        } finally {
            uiState.keyboardOpen = false;
            (window as any).Capacitor = capacitor;
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: undefined });
        }
    });

    it('ទិសផ្ទុយ ៖ មិនមែន iOS standalone (Android · web) ➜ មិនប៉ះ · ប្រអប់បិទ ➜ មិនប៉ះ · ប្រអប់វាយក្រៅប្រអប់ ➜ មិនប៉ះ', () => {
        setup(false);
        expect(tap(byId('mkField'), { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }).defaultPrevented).toBe(false);
        setIOSStandalone(true);
        const outside = document.createElement('input');
        document.body.appendChild(outside);
        expect(tap(outside, { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }).defaultPrevented).toBe(false);
        outside.remove();
        closeModal('manualAdjustModal');
        commitNow();
        expect(tap(byId('mkField'), { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }).defaultPrevented).toBe(false);
        expect(focusCalls).toEqual([]);
    });

    it('⛔ វីដេអូ iPhone ៖ ចុចប្រអប់វាយ Barcode (hwScannerInput · ទំព័រស្កេន) ➜ preventDefault · focus({ preventScroll }) ➜ ទំព័រមិនធ្លាក់ · ទូរស័ព្ទបញ្ឈរ (របៀបដក ៖ បាត ៥២%) ➜ ប៉ាន់ keyboard ៤៥% ➜ ចាប់ · focus ដោយកូដ (iPad) ➜ ចាប់ · keyboard បាំងប្រអប់ (ផ្តេក · keyboard ដែលធ្លាប់វាស់) ➜ iOS ធ្វើខ្លួនឯង', () => {
        setup();
        closeModal('manualAdjustModal');
        commitNow();
        const realWidth = window.innerWidth;
        const scanner = document.createElement('input');
        scanner.type = 'text';
        scanner.id = 'hwScannerInput';
        const other = document.createElement('input');
        document.body.append(scanner, other);
        refTo('hwScannerInput')(scanner);
        let top = 290;
        scanner.getBoundingClientRect = () => rect(top, 30);
        other.getBoundingClientRect = () => rect(top, 30);
        const calls: any[] = [];
        const realFocus = HTMLElement.prototype.focus;
        scanner.focus = function (this: HTMLInputElement, options?: any) { calls.push(options); realFocus.call(this, options); } as any;
        try {
            expect(844 - Math.round(844 * modalKeyboard.PAGE_TAP_KEYBOARD_RATIO)).toBeGreaterThanOrEqual(320 + modalKeyboard.MODAL_KEYBOARD_GAP_PX);
            expect(tap(scanner, { x: 50, y: 300, t: 0 }, { x: 51, y: 302, t: 90 }).defaultPrevented).toBe(true);
            expect(calls).toEqual([{ preventScroll: true }]);
            expect(document.activeElement).toBe(scanner);
            keyboard(336);
            expect(tap(scanner, { x: 50, y: 300, t: 200 }, { x: 50, y: 300, t: 260 }).defaultPrevented).toBe(false);
            keyboard(0);
            scanner.blur();
            top = 440;
            expect(tap(scanner, { x: 50, y: 450, t: 300 }, { x: 50, y: 450, t: 360 }).defaultPrevented).toBe(true);
            scanner.blur();
            top = 844 - 336 - modalKeyboard.MODAL_KEYBOARD_GAP_PX - 30 + 1;
            expect(tap(scanner, { x: 50, y: 480, t: 400 }, { x: 50, y: 480, t: 460 }).defaultPrevented).toBe(false);
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 393 });
            vv.height = 844;
            scanner.blur();
            top = 413;
            expect(844 - Math.round(844 * modalKeyboard.PAGE_TAP_PHONE_KEYBOARD_RATIO)).toBeGreaterThanOrEqual(top + 30 + modalKeyboard.MODAL_KEYBOARD_GAP_PX);
            expect(844 - Math.round(844 * modalKeyboard.PAGE_TAP_KEYBOARD_RATIO)).toBeLessThan(top + 30 + modalKeyboard.MODAL_KEYBOARD_GAP_PX);
            expect(tap(scanner, { x: 50, y: 425, t: 470 }, { x: 50, y: 425, t: 490 }).defaultPrevented).toBe(true);
            scanner.blur();
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 852 });
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 393 });
            vv.height = 393;
            top = 244;
            expect(tap(scanner, { x: 50, y: 250, t: 500 }, { x: 50, y: 250, t: 560 }).defaultPrevented).toBe(false);
            Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 1180 });
            vv.height = 1180;
            scanner.focus({ preventScroll: true });
            calls.length = 0;
            expect(tap(scanner, { x: 50, y: 250, t: 600 }, { x: 50, y: 250, t: 660 }).defaultPrevented).toBe(true);
            expect(calls).toEqual([{ preventScroll: true }]);
            expect(tap(scanner, { x: 50, y: 250, t: 700 }, { x: 50, y: 250, t: 760 }).defaultPrevented).toBe(false);
            scanner.blur();
            expect(tap(other, { x: 50, y: 250, t: 800 }, { x: 50, y: 250, t: 860 }).defaultPrevented).toBe(false);
            openModalHelper('editPhoneModal');
            commitNow();
            expect(tap(scanner, { x: 50, y: 250, t: 900 }, { x: 50, y: 250, t: 960 }).defaultPrevented).toBe(false);
            closeModal('editPhoneModal');
            commitNow();
            setIOSStandalone(false);
            expect(tap(scanner, { x: 50, y: 250, t: 1000 }, { x: 50, y: 250, t: 1060 }).defaultPrevented).toBe(false);
        } finally {
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realWidth });
            refTo('hwScannerInput')(null);
            scanner.remove();
            other.remove();
        }
    });

    it('⛔ វីដេអូ Chrome Android (របៀបដក) ៖ ចុចប្រអប់វាយ Barcode ➜ preventDefault · focus({ preventScroll }) (Chromium រំលង ScrollFocusedEditableElementIntoView ៖ visual viewport មិនរំកិល navbar មិនបាត់ · ចុចម្តងទៀតក៏ដូច្នេះ) · focus ដោយកូដ គ្មាន keyboard ➜ ចាប់ · ប្រអប់វាយក្នុងប្រអប់ (modal) · focus រួច + keyboard · keyboard ពិតបាំង ➜ Android ធ្វើខ្លួនឯង', () => {
        setup(false);
        Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: { platform: 'Android' } });
        const realWidth = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 411 });
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 830 });
        vv.height = 830;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const scanner = document.createElement('input');
        scanner.type = 'text';
        scanner.id = 'hwScannerInput';
        let top = 361;
        scanner.getBoundingClientRect = () => rect(top, 34);
        const calls: any[] = [];
        const realFocus = HTMLElement.prototype.focus;
        scanner.focus = function (this: HTMLInputElement, options?: any) { calls.push(options); realFocus.call(this, options); } as any;
        try {
            expect(tap(byId('mkField'), { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }).defaultPrevented).toBe(false);
            closeModal('manualAdjustModal');
            commitNow();
            document.body.append(scanner);
            refTo('hwScannerInput')(scanner);
            expect(830 - Math.round(830 * modalKeyboard.PAGE_TAP_PHONE_KEYBOARD_RATIO)).toBeGreaterThanOrEqual(395 + modalKeyboard.MODAL_KEYBOARD_GAP_PX);
            expect(tap(scanner, { x: 50, y: 370, t: 100 }, { x: 51, y: 371, t: 190 }).defaultPrevented).toBe(true);
            expect(calls).toEqual([{ preventScroll: true }]);
            expect(document.activeElement).toBe(scanner);
            keyboard(407);
            expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(0);
            vi.advanceTimersByTime(modalKeyboard.KEYBOARD_TRUST_MS);
            expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(407);
            expect(tap(scanner, { x: 50, y: 370, t: 300 }, { x: 50, y: 370, t: 360 }).defaultPrevented).toBe(false);
            expect(calls.length).toBe(1);
            keyboard(0);
            scanner.blur();
            expect(tap(scanner, { x: 50, y: 370, t: 400 }, { x: 50, y: 370, t: 460 }).defaultPrevented).toBe(true);
            expect(calls.length).toBe(2);
            scanner.blur();
            scanner.focus();
            calls.length = 0;
            expect(tap(scanner, { x: 50, y: 370, t: 470 }, { x: 50, y: 370, t: 490 }).defaultPrevented).toBe(true);
            expect(calls).toEqual([{ preventScroll: true }]);
            uiState.keyboardOpen = true;
            scanner.blur();
            scanner.focus();
            calls.length = 0;
            expect(tap(scanner, { x: 50, y: 370, t: 495 }, { x: 50, y: 370, t: 499 }).defaultPrevented).toBe(false);
            uiState.keyboardOpen = false;
            scanner.blur();
            top = 830 - 407 - 34 - modalKeyboard.MODAL_KEYBOARD_GAP_PX + 1;
            expect(tap(scanner, { x: 50, y: top + 5, t: 500 }, { x: 50, y: top + 5, t: 560 }).defaultPrevented).toBe(false);
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: { platform: 'Windows' } });
            top = 361;
            expect(tap(scanner, { x: 50, y: 370, t: 600 }, { x: 50, y: 370, t: 660 }).defaultPrevented).toBe(false);
            expect(calls).toEqual([]);
        } finally {
            vi.useRealTimers();
            uiState.keyboardOpen = false;
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: undefined });
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realWidth });
            refTo('hwScannerInput')(null);
            scanner.remove();
        }
    });

    it('⛔ រាយការណ៍ម្ចាស់គម្រោង (iOS ៖ ចុចកន្លែងវាយ Barcode ទំព័រធ្លាក់ម្តងម្កាល គ្រប់របៀប) ៖ ចុចស្លាក «ស្កេន Barcode…» (label for) ឬរូប ⚡ ➜ ចាប់ដូចចុចប្រអប់ (label មិនដល់ iOS) · keyboard បើក ➜ iOS · ប៊ូតុង · ស្លាកផ្សេង ➜ មិនប៉ះ · Android (វីដេអូ IMG_957 ៖ ប៉ះស្លាក · ⚡ ➜ blur រួច focus វិញ ទំព័រលោត) ➜ ចាប់ដូចគ្នា · ប្រអប់ focus រួច ➜ mousedown លើផ្នែកកាតលេប (មិន blur)', () => {
        setup();
        closeModal('manualAdjustModal');
        commitNow();
        const realWidth = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 393 });
        const box = document.createElement('div');
        box.innerHTML = '<label for="hwScannerInput" id="hardwareScannerLabel">ស្កេន Barcode</label>' +
            '<div class="scanner-input-wrapper"><span class="icon">⚡</span><input type="text" id="hwScannerInput"><button type="button">បញ្ជូន</button></div>' +
            '<label for="fileInput">📁</label>';
        document.body.append(box);
        const scanner = box.querySelector('#hwScannerInput') as HTMLInputElement;
        const label = box.querySelector('#hardwareScannerLabel') as HTMLElement;
        const icon = box.querySelector('.icon') as HTMLElement;
        const button = box.querySelector('button') as HTMLElement;
        const fileLabel = box.querySelector('label[for="fileInput"]') as HTMLElement;
        refTo('hwScannerInput')(scanner);
        scanner.getBoundingClientRect = () => rect(290, 30);
        const calls: any[] = [];
        const realFocus = HTMLElement.prototype.focus;
        scanner.focus = function (this: HTMLInputElement, options?: any) { calls.push(options); realFocus.call(this, options); } as any;
        try {
            expect(tap(label, { x: 60, y: 280, t: 0 }, { x: 60, y: 281, t: 80 }).defaultPrevented).toBe(true);
            expect(calls).toEqual([{ preventScroll: true }]);
            expect(document.activeElement).toBe(scanner);
            scanner.blur();
            expect(tap(icon, { x: 12, y: 305, t: 200 }, { x: 12, y: 305, t: 260 }).defaultPrevented).toBe(true);
            expect(calls).toEqual([{ preventScroll: true }, { preventScroll: true }]);
            expect(document.activeElement).toBe(scanner);
            keyboard(336);
            expect(tap(label, { x: 60, y: 280, t: 300 }, { x: 60, y: 280, t: 360 }).defaultPrevented).toBe(false);
            keyboard(0);
            scanner.blur();
            expect(tap(button, { x: 360, y: 305, t: 400 }, { x: 360, y: 305, t: 460 }).defaultPrevented).toBe(false);
            expect(tap(fileLabel, { x: 60, y: 340, t: 500 }, { x: 60, y: 340, t: 560 }).defaultPrevented).toBe(false);
            expect(tap(label, { x: 60, y: 280, t: 600 }, { x: 60, y: 300, t: 660 }).defaultPrevented).toBe(false);
            expect(calls.length).toBe(2);
            setIOSStandalone(false);
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: { platform: 'Android' } });
            expect(tap(label, { x: 60, y: 280, t: 700 }, { x: 60, y: 280, t: 760 }).defaultPrevented).toBe(true);
            expect(calls).toEqual([{ preventScroll: true }, { preventScroll: true }, { preventScroll: true }]);
            expect(document.activeElement).toBe(scanner);
            expect(tap(icon, { x: 12, y: 305, t: 800 }, { x: 12, y: 305, t: 860 }).defaultPrevented).toBe(false);
            const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            icon.dispatchEvent(down);
            expect(down.defaultPrevented).toBe(true);
            expect(calls.length).toBe(3);
            expect(document.activeElement).toBe(scanner);
            expect(tap(button, { x: 360, y: 305, t: 850 }, { x: 360, y: 305, t: 870 }).defaultPrevented).toBe(false);
            expect(tap(fileLabel, { x: 60, y: 340, t: 880 }, { x: 60, y: 340, t: 890 }).defaultPrevented).toBe(false);
            scanner.blur();
            expect(tap(scanner, { x: 50, y: 305, t: 900 }, { x: 50, y: 305, t: 960 }).defaultPrevented).toBe(true);
        } finally {
            Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: undefined });
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realWidth });
            refTo('hwScannerInput')(null);
            box.remove();
        }
    });

    it('⛔ focus មិនជាប់ ➜ ការចុចបន្ទាប់ទុកឲ្យ iOS (fail-open ៖ វាយបានជានិច្ច)', () => {
        setup();
        refuse = true;
        const field = byId('mkField');
        expect(tap(field, { x: 50, y: 200, t: 0 }, { x: 50, y: 200, t: 80 }).defaultPrevented).toBe(true);
        expect(document.activeElement).not.toBe(field);
        refuse = false;
        expect(tap(field, { x: 50, y: 200, t: 1000 }, { x: 50, y: 200, t: 1080 }).defaultPrevented).toBe(false);
        expect(focusCalls.length).toBe(1);
    });
});

describe('toast ⟷ keyboard ៖ ផ្ទៃដែល keyboard បាំង (keyboardCover · --keyboard-cover)', () => {
    function mountEffects() {
        mount(<DocumentEffects />);
        modalKeyboard.listenModalKeyboard(scope());
        commitNow();
    }
    const cssVar = () => document.documentElement.style.getPropertyValue('--keyboard-cover');

    it('⛔ keyboard បើក (គ្មានប្រអប់ក៏ដោយ) ➜ keyboardCover = innerHeight − (offsetTop + height) · --keyboard-cover · បិទ ➜ ០', () => {
        mountEffects();
        expect(uiState.isModalOpen).toBe(false);
        expect(uiState.keyboardCover).toBe(0);
        expect(cssVar()).toBe('0px');
        keyboard(336);
        commitNow();
        expect(uiState.keyboardCover).toBe(336);
        expect(cssVar()).toBe('336px');
        keyboard(336, 140);
        commitNow();
        expect(uiState.keyboardCover).toBe(196);
        expect(cssVar()).toBe('196px');
        keyboard(0);
        commitNow();
        expect(uiState.keyboardCover).toBe(0);
        expect(cssVar()).toBe('0px');
    });

    it('⛔ ប្រអប់បើក + keyboard ➜ toast គ្របដូចគ្នា (ផ្ទៃស្រទាប់ ::after ចាប់ពី --modal-kb-line)', () => {
        mount(<><DocumentEffects /><TwoModals /></>);
        modalKeyboard.listenModalKeyboard(scope());
        openModalHelper('manualAdjustModal');
        commitNow();
        keyboard(336, 120);
        commitNow();
        expect(document.documentElement.style.getPropertyValue('--modal-kb-line')).toBe((120 + 844 - 336) + 'px');
        expect(uiState.keyboardCover).toBe(844 - (120 + 844 - 336));
    });

    it('ទិសផ្ទុយ ៖ គម្លាតតូចជាង KEYBOARD_MIN_INSET_PX · APK (innerHeight = visualViewport) · តម្លៃខុស · គ្មាន visualViewport ➜ ០ មិនបោះ', () => {
        mountEffects();
        keyboard(KEYBOARD_MIN_INSET_PX - 1);
        expect(uiState.keyboardCover).toBe(0);
        keyboard(KEYBOARD_MIN_INSET_PX);
        expect(uiState.keyboardCover).toBe(KEYBOARD_MIN_INSET_PX);
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 508 });
        vv.height = 508;
        vv.offsetTop = 0;
        vv.dispatchEvent(new Event('resize'));
        expect(uiState.keyboardCover).toBe(0);
        for (const bad of [NaN, 0, -10, Infinity]) {
            vv.height = bad;
            expect(() => vv.dispatchEvent(new Event('resize'))).not.toThrow();
            expect(uiState.keyboardCover).toBe(0);
        }
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: undefined });
        expect(() => modalKeyboard.measureKeyboardCover()).not.toThrow();
        expect(uiState.keyboardCover).toBe(0);
    });

    it('⛔ dispose ➜ ០ · listen ម្តងទៀតចាប់ផ្តើមពី ០ ហើយវាស់ភ្លាម (keyboard បើករួច)', () => {
        mountEffects();
        keyboard(336);
        expect(uiState.keyboardCover).toBe(336);
        disposers.splice(0).forEach((fn) => fn());
        listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
        expect(uiState.keyboardCover).toBe(0);
        modalKeyboard.listenModalKeyboard(scope());
        expect(uiState.keyboardCover).toBe(336);
    });
});

describe('ប្រអប់ ⟷ keyboard ៖ focus ដោយកូដមិនរំកិលទំព័រ (រាយការណ៍ម្ចាស់គម្រោង ៖ «បញ្ចូលច្រើន» ពេលខ្លះទំព័ររអិលឡើង navbar បាត់)', () => {
    it('⛔ focusField() លើប្រអប់វាយក្នុង .modal ➜ focus({ preventScroll: true }) ជានិច្ច (iOS មិនរំកិល document) · ក្រៅប្រអប់ ➜ options ដដែល', () => {
        mount(<><BatchScanModal /><input id="mkOutside" ref={refTo('hwScannerInput')} /></>);
        openModalHelper('batchScanModal');
        commitNow();
        const calls: Array<{ id: string; options: any }> = [];
        const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: any) { calls.push({ id: this.id, options }); });
        focusField('batchBarcodeInput');
        focusField('batchBarcodeInput', { focusVisible: true } as any);
        focusField('hwScannerInput');
        focusField('hwScannerInput', { preventScroll: false });
        spy.mockRestore();
        expect(calls).toEqual([
            { id: 'batchBarcodeInput', options: { preventScroll: true } },
            { id: 'batchBarcodeInput', options: { focusVisible: true, preventScroll: true } },
            { id: 'mkOutside', options: undefined },
            { id: 'mkOutside', options: { preventScroll: false } }
        ]);
    });

    it('⛔ openBatchScanModal() (focus ក្រោយ ១៥០ms ដើម្បីម៉ាស៊ីនស្កេន) ➜ preventScroll', () => {
        vi.useFakeTimers();
        try {
            mount(<BatchScanModal />);
            uiState.entryScanMode = 'parcel';
            const calls: any[] = [];
            const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: any) { calls.push([this.id, options]); });
            openBatchScanModal();
            vi.advanceTimersByTime(200);
            spy.mockRestore();
            expect(calls).toEqual([['batchBarcodeInput', { preventScroll: true }]]);
        } finally {
            closeModal('batchScanModal');
            vi.useRealTimers();
        }
    });
});

describe('iPhone ៖ ចាំកម្ពស់ keyboard ពិត (zoew_keyboard_inset_v1) ➜ ការចុចកន្លែងវាយ Barcode សម្រេចតាម keyboard ពិត', () => {
    const KEY = 'zoew_keyboard_inset_v1';
    let scanner: HTMLInputElement;
    let tel: HTMLInputElement;
    const realWidth = window.innerWidth;

    function screen(w: number, h: number) {
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: w });
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: h });
        vv.height = h;
    }

    function listen() {
        modalKeyboard.listenModalKeyboard(scope());
    }

    function relisten() {
        disposers.splice(0).forEach((fn) => fn());
        listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
        listen();
    }

    const stored = () => JSON.parse(localStorage.getItem(KEY) || 'null');
    const tapScanner = (t: number) => tap(scanner, { x: 50, y: 425, t }, { x: 50, y: 425, t: t + 60 }).defaultPrevented;

    beforeEach(() => {
        setIOSStandalone(true);
        screen(393, 852);
        scanner = document.createElement('input');
        scanner.type = 'text';
        tel = document.createElement('input');
        tel.type = 'tel';
        document.body.append(scanner, tel);
        refTo('hwScannerInput')(scanner);
        scanner.getBoundingClientRect = () => rect(413, 30);
        listen();
    });

    afterEach(() => {
        refTo('hwScannerInput')(null);
        scanner.remove();
        tel.remove();
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realWidth });
    });

    it('⛔ វីដេអូ iPhone (របៀបដក) ៖ keyboard លោតហួស (420) ហើយស្ងប់ (365) ➜ ចាំ 365 (តម្លៃចុងក្រោយ មិនមែនធំបំផុត) ➜ បាត 443 + ៨ ≤ 487 ➜ ចាប់', () => {
        scanner.focus({ preventScroll: true });
        keyboard(420);
        keyboard(365);
        scanner.blur();
        keyboard(0);
        expect(stored()).toEqual({ '393x852|text': 365 });
        expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(365);
        expect(tapScanner(1000)).toBe(true);
    });

    it('⛔ reload / បើក App ឡើងវិញ ➜ នៅចាំ (localStorage) · ឧបករណ៍ថ្មី (គ្មានការវាស់) ➜ ប៉ាន់ ៤៥%', () => {
        expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(0);
        scanner.focus({ preventScroll: true });
        keyboard(300);
        scanner.blur();
        keyboard(0);
        relisten();
        expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(300);
        scanner.getBoundingClientRect = () => rect(500, 30);
        expect(tapScanner(1000)).toBe(true);
        scanner.blur();
        localStorage.removeItem(KEY);
        relisten();
        expect(tapScanner(2000)).toBe(false);
    });

    it('⛔ តាមប្រភេទ keyboard ៖ keyboard លេខ (tel 290) មិនធ្វើឲ្យកន្លែងវាយអក្សរគិតខុស · មិនទាន់វាស់អក្សរ ➜ ប្រើ keyboard ធំបំផុតនៃអេក្រង់នេះ · ទំហំអេក្រង់ផ្សេង (ផ្តេក) ➜ ដាច់ពីគ្នា', () => {
        tel.focus({ preventScroll: true });
        keyboard(290);
        tel.blur();
        keyboard(0);
        expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(290);
        scanner.focus({ preventScroll: true });
        keyboard(380);
        scanner.blur();
        keyboard(0);
        expect(stored()).toEqual({ '393x852|tel': 290, '393x852|text': 380 });
        expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(380);
        expect(modalKeyboard.rememberedKeyboardInset(tel)).toBe(290);
        screen(852, 393);
        expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(0);
    });

    it('ទិសផ្ទុយ ៖ keyboard បើកដោយគ្មានកន្លែងវាយ focus (កំពុងបិទ) ➜ មិនចាំ · តម្លៃខូចក្នុង storage (មិនមែន JSON · array · អវិជ្ជមាន · ធំពេក · អក្សរ) ➜ មិនបោះ មិនប្រើ', () => {
        keyboard(250);
        keyboard(0);
        expect(localStorage.getItem(KEY)).toBeNull();
        for (const bad of ['xx', '[1,2]', '{"393x852|text":-5}', '{"393x852|text":99999}', '{"393x852|text":"abc"}']) {
            localStorage.setItem(KEY, bad);
            relisten();
            expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(0);
        }
        localStorage.setItem(KEY, '{"393x852|text":365,"bad":-1}');
        relisten();
        expect(modalKeyboard.rememberedKeyboardInset(scanner)).toBe(365);
    });

    it('ពិដាន KEYBOARD_MEMORY_MAX ៖ ទំហំអេក្រង់ច្រើន ➜ ទុកតែថ្មីៗ (ចាស់ជាងគេចេញ)', () => {
        scanner.focus({ preventScroll: true });
        for (let i = 0; i < modalKeyboard.KEYBOARD_MEMORY_MAX + 6; i++) {
            screen(300 + i, 852);
            keyboard(300);
        }
        const keys = Object.keys(stored());
        expect(keys.length).toBe(modalKeyboard.KEYBOARD_MEMORY_MAX);
        expect(keys[keys.length - 1]).toBe((300 + modalKeyboard.KEYBOARD_MEMORY_MAX + 5) + 'x852|text');
        expect(keys).not.toContain('300x852|text');
        scanner.blur();
    });
});

/**
 * ⛔ សំណើម្ចាស់គម្រោង ៖ «គ្រប់ modal ពេលបើក keyboard អោយមានចលនារអិល smooth ស្របជាមួយ keyboard កុំអោយអាក់អាក់ ទាំង PWA ios android, apk»។
 *    ⑴ Chromium មិនដាក់ animation `composite: 'add'` លើ compositor ទេ (trace ៖ `compositeFailed` 80 ➜ main thread ប្រជែង React/layout ពេល keyboard លោត)
 *       ➜ ចលនាកាតជា `replace` មាន `transform` តែមួយ (`add` តែពេល animation ផ្សេងកំពុងរត់លើកាត ៖ pop-in)។
 *    ⑵ keyboard ប្តូរកម្ពស់កណ្តាលចលនា ➜ ចលនាថ្មីចាប់ពីទីតាំង **និងល្បឿន** បច្ចុប្បន្ន (គ្មានការឈប់ ហើយស្ទុះម្តងទៀត)។
 *    ⑶ Android (APK · Chrome) ៖ ពេលវេលា IME របស់ Android (`MODAL_GLIDE_ANDROID_MS` · `cubic-bezier(0.2, 0, 0, 1)`)។
 *    ⑷ ស្រទាប់ក្រោយ keyboard (`.modal::after`) ៖ រអិលឡើងជាមួយ keyboard (pseudo-element · compositor) ដោយខ្សែកោង និងរយៈពេលដូចចលនាកាតក្នុងការវាស់ដដែល
 *       ➜ វឌ្ឍនភាពដូចគ្នា ➜ កំពូលស្រទាប់មិនដែលកាត់បាតកាត ⛔ មិនដាក់ស្រទាប់ក្រោមកាត (`z-index: -1`) ៖ ស្រមោលកាតលេចលើស្រទាប់ ➜ keyboard iOS ថ្លាលែងពណ៌តែមួយ
 *       (`modal-keyboard-test` ៖ គម្លាតពណ៌ 14 គ្រប់ករណី)។
 *    ⛔ happy-dom ៖ `animate()` ពិតរត់តាមនាឡិកាពិត ➜ `animate()` ក្លែងកត់ keyframes/options · `currentTime` កំណត់ដោយ test ·
 *       `KeyframeEffect` · `matchMedia` · `userAgentData` ដាក់ត្រឡប់ដូចដើមក្រោយ test នីមួយៗ។
 */
describe('ចលនាកាត · ស្រទាប់ក្រោយ keyboard ៖ compositor · ល្បឿនបន្ត · ពេលវេលា keyboard Android', () => {
    type FakeAnimation = { el: Element; keyframes: Keyframe[]; options: KeyframeAnimationOptions; currentTime: number | null; playState: string; onfinish: (() => void) | null; cancel(): void };
    let anims: FakeAnimation[] = [];
    let effectDescriptor: PropertyDescriptor | undefined;
    let uaData: PropertyDescriptor | undefined;
    let mediaDescriptor: PropertyDescriptor | undefined;

    function fakeAnimate(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        const anim: FakeAnimation = {
            el: this, keyframes, options, currentTime: 0, playState: 'running', onfinish: null,
            cancel() { anim.playState = 'idle'; anim.currentTime = null; }
        };
        anims.push(anim);
        return anim as unknown as Animation;
    }

    function pseudoSupport(on: boolean) {
        class FakeKeyframeEffect {}
        if (on) Object.defineProperty(FakeKeyframeEffect.prototype, 'pseudoElement', { configurable: true, get: () => null });
        Object.defineProperty(globalThis, 'KeyframeEffect', { configurable: true, writable: true, value: FakeKeyframeEffect });
    }

    function android(on: boolean) {
        Object.defineProperty(window.navigator, 'userAgentData', { configurable: true, value: on ? { platform: 'Android' } : undefined });
    }

    beforeEach(() => {
        anims = [];
        expect(Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'animate')).toBe(false);
        Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, writable: true, value: fakeAnimate });
        effectDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'KeyframeEffect');
        uaData = Object.getOwnPropertyDescriptor(window.navigator, 'userAgentData');
        mediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
        pseudoSupport(true);
    });

    afterEach(() => {
        delete (HTMLElement.prototype as any).animate;
        if (effectDescriptor) Object.defineProperty(globalThis, 'KeyframeEffect', effectDescriptor);
        else delete (globalThis as any).KeyframeEffect;
        if (uaData) Object.defineProperty(window.navigator, 'userAgentData', uaData);
        else delete (window.navigator as any).userAgentData;
        if (mediaDescriptor) Object.defineProperty(window, 'matchMedia', mediaDescriptor);
        else delete (window as any).matchMedia;
    });

    function reducedMotion() {
        Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: (q: string) => ({ matches: q.indexOf('prefers-reduced-motion') >= 0 }) });
    }

    function openCard(naturalTop: number, height: number) {
        mount(<><DocumentEffects /><TwoModals /></>);
        modalKeyboard.listenModalKeyboard(scope());
        openModalHelper('manualAdjustModal');
        commitNow();
        const modal = byId('manualAdjustModal');
        const content = byId('mkContent');
        box(modal, 0, 844);
        box(content, naturalTop, height);
        Object.defineProperty(content, 'offsetParent', { configurable: true, get: () => modal });
        Object.defineProperty(content, 'offsetTop', {
            configurable: true,
            get: () => (uiState.modalKeyboardFit && uiState.modalKeyboardFit.id === 'manualAdjustModal' ? uiState.modalKeyboardFit.top : naturalTop)
        });
        return { modal, content };
    }

    function finishAll() {
        for (const a of anims) {
            if (a.playState !== 'running') continue;
            a.currentTime = Number(a.options.duration);
            a.playState = 'finished';
            if (a.onfinish) a.onfinish();
        }
    }

    const cardAnims = (content: HTMLElement) => anims.filter((a) => a.el === content);
    const layerAnims = (modal: HTMLElement) => anims.filter((a) => a.el === modal);
    const shiftOf = (a: FakeAnimation) => Number(/translate3d\(0,(-?[\d.]+)px,0\)/.exec(String(a.keyframes[0].transform))![1]);
    const curveOf = (a: FakeAnimation) => /^cubic-bezier\(([^)]+)\)$/.exec(String(a.options.easing))![1].split(',').map(Number);
    const startVelocity = (a: FakeAnimation) => {
        const c = curveOf(a);
        return -shiftOf(a) * (c[1] / c[0]) / Number(a.options.duration);
    };

    it('⛔ ⑴ keyboard បើក (iOS) ➜ កាតរអិលដោយ animation ដែល compositor រត់បាន ៖ `replace` · keyframes មានតែ transform · MODAL_GLIDE_MS · MODAL_GLIDE_CURVE', async () => {
        const { content } = openCard(222, 400);
        await settle();
        byId('mkField').focus();
        keyboard(336);
        const glide = cardAnims(content);
        expect(glide.length).toBe(1);
        expect(glide[0].options.composite === undefined || glide[0].options.composite === 'replace').toBe(true);
        expect(glide[0].keyframes.every((k) => Object.keys(k).every((p) => p === 'transform' || p === 'offset' || p === 'easing'))).toBe(true);
        expect(glide[0].keyframes[1].transform).toBe('translate3d(0,0,0)');
        expect(shiftOf(glide[0])).toBe(222 - 100);
        expect(glide[0].options.duration).toBe(modalKeyboard.MODAL_GLIDE_MS);
        expect(curveOf(glide[0])).toEqual([...modalKeyboard.MODAL_GLIDE_CURVE]);
        keyboard(0);
    });

    it('⛔ ⑴ animation ផ្សេងកំពុងរត់លើកាត (pop-in ពេលប្រអប់ទើបបើក) ➜ `add` ដើម្បីកុំលុប scale របស់វា · ទិសផ្ទុយ ៖ គ្មាន ➜ replace', async () => {
        const { content } = openCard(222, 400);
        await settle();
        (content as any).getAnimations = () => [{ playState: 'running' }];
        byId('mkField').focus();
        keyboard(336);
        expect(cardAnims(content)[0].options.composite).toBe('add');
        keyboard(0);
        (content as any).getAnimations = () => [{ playState: 'finished' }];
        anims = [];
        keyboard(336);
        expect(cardAnims(content).length).toBe(1);
        expect(cardAnims(content)[0].options.composite).toBeUndefined();
        keyboard(0);
    });

    it('⛔ ⑶ Android (Chrome · APK) ➜ ពេលវេលា IME របស់ Android ៖ MODAL_GLIDE_ANDROID_MS · cubic-bezier(0.2, 0, 0, 1) ចាប់ពីស្ងៀម', async () => {
        expect(modalKeyboard.MODAL_GLIDE_ANDROID_MS).toBe(285);
        expect([...modalKeyboard.MODAL_GLIDE_ANDROID_CURVE]).toEqual([0.2, 0, 0, 1]);
        android(true);
        const { content } = openCard(222, 400);
        await settle();
        byId('mkField').focus();
        keyboard(300);
        const glide = cardAnims(content);
        expect(glide.length).toBe(1);
        expect(glide[0].options.duration).toBe(modalKeyboard.MODAL_GLIDE_ANDROID_MS);
        expect(curveOf(glide[0])).toEqual([0.2, 0, 0, 1]);
        expect(glide[0].options.composite).toBeUndefined();
        expect(shiftOf(glide[0])).toBe(222 - uiState.modalKeyboardFit!.top);
    });

    it('⛔ ⑶ APK ៖ WebView បង្រួមក្រោយ React គូរ (គ្មាន visualViewport) ➜ កាតរអិលពីកន្លែងចាស់ទៅកន្លែងថ្មី មិនលោត · បិទប្រអប់ ➜ លែងតាមដាន', async () => {
        const watched: Element[] = [];
        let resized!: (entries: Array<{ target: Element }>) => void;
        vi.stubGlobal('ResizeObserver', class {
            constructor(cb: typeof resized) { resized = cb; }
            observe(el: Element) { watched.push(el); }
            disconnect() { watched.length = 0; }
        });
        android(true);
        try {
            const { modal, content } = openCard(300, 240);
            await settle();
            expect(watched).toEqual([content, modal]);
            Object.defineProperty(content, 'offsetTop', { configurable: true, get: () => 150 });
            resized([{ target: content }]);
            expect(cardAnims(content), 'មាតិកាប្តូរកម្ពស់ ➜ គ្មានការរអិល').toEqual([]);
            Object.defineProperty(content, 'offsetTop', { configurable: true, get: () => 40 });
            resized([{ target: modal }]);
            expect(cardAnims(content).map(shiftOf)).toEqual([110]);
            finishAll();
            Object.defineProperty(content, 'offsetTop', { configurable: true, get: () => 90 });
            resized([{ target: content }]);
            expect(cardAnims(content), 'ចលនាចប់ហើយ មាតិកាប្តូរកម្ពស់ ➜ គ្មានការរអិលថ្មី').toHaveLength(1);
            closeModal('manualAdjustModal');
            await settle();
            expect(watched).toEqual([]);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('⛔ ⑵ keyboard ប្តូរកម្ពស់កណ្តាលចលនា ➜ ចលនាថ្មីចាប់ពីទីតាំងដែលកំពុងឃើញ និងល្បឿនដដែល (គ្មានឈប់ហើយស្ទុះ) · ឈប់ត្រឹមទីតាំងថ្មី', async () => {
        android(true);
        const { content } = openCard(222, 400);
        await settle();
        byId('mkField').focus();
        keyboard(300);
        const first = cardAnims(content)[0];
        const firstTop = uiState.modalKeyboardFit!.top;
        const from = shiftOf(first);
        const t = Math.round(modalKeyboard.MODAL_GLIDE_ANDROID_MS * 0.4);
        first.currentTime = t;
        const at = modalKeyboard.glideCurveAt(modalKeyboard.MODAL_GLIDE_ANDROID_CURVE, t / modalKeyboard.MODAL_GLIDE_ANDROID_MS);
        const shown = firstTop + from * (1 - at.progress);
        const velocity = -from * at.slope / modalKeyboard.MODAL_GLIDE_ANDROID_MS;
        keyboard(336);
        const nextTop = uiState.modalKeyboardFit!.top;
        expect(nextTop).toBeLessThan(firstTop);
        expect(first.playState).toBe('idle');
        const next = cardAnims(content)[1];
        expect(next).toBeDefined();
        expect(Math.abs(shiftOf(next) - (shown - nextTop))).toBeLessThanOrEqual(1);
        expect(velocity).toBeLessThan(0);
        expect(Math.abs(startVelocity(next) - velocity)).toBeLessThanOrEqual(Math.abs(velocity) * 0.02);
        expect(next.keyframes[1].transform).toBe('translate3d(0,0,0)');
        expect(next.options.duration).toBe(modalKeyboard.MODAL_GLIDE_ANDROID_MS);
    });

    it('⑵ គណិត ៖ glideCurveFrom ចាប់ពីស្ងៀម = ខ្សែកោងដើម · ល្បឿនទៅរកគោលដៅ ➜ ចំណុចត្រួតពិនិត្យទី ១ ក្នុង [0, 1] (មិនហួស · មិនត្រឡប់ក្រោយ) · glideCurveAt ចុងទាំងពីរ', () => {
        const base = modalKeyboard.MODAL_GLIDE_ANDROID_CURVE;
        expect(modalKeyboard.glideCurveFrom(base, 100, null, 285)).toBe(base);
        expect(modalKeyboard.glideCurveFrom(base, 100, -2, 285)).toEqual([0.2, 1, 0, 1]);
        const mid = modalKeyboard.glideCurveFrom(base, 100, -0.5, 285);
        expect(mid[1]).toBeCloseTo(0.2 * 0.5 * 285 / 100, 6);
        expect(modalKeyboard.glideCurveFrom(base, 100, 0.5, 285)).toEqual([0.2, 0, 0, 1]);
        expect(modalKeyboard.glideCurveFrom(base, -100, 0.5, 285)[1]).toBeCloseTo(0.2 * 0.5 * 285 / 100, 6);
        expect(modalKeyboard.glideCurveFrom(base, 0, -0.5, 285)).toEqual([0.2, 0, 0, 1]);
        expect(modalKeyboard.glideCurveFrom(base, 100, NaN, 285)).toEqual([0.2, 0, 0, 1]);
        for (const curve of [base, modalKeyboard.MODAL_GLIDE_CURVE, mid]) {
            expect(modalKeyboard.glideCurveAt(curve, 0).progress).toBeCloseTo(0, 6);
            expect(modalKeyboard.glideCurveAt(curve, 1).progress).toBeCloseTo(1, 6);
            let last = -1;
            for (let i = 0; i <= 40; i++) {
                const p = modalKeyboard.glideCurveAt(curve, i / 40).progress;
                expect(p).toBeGreaterThanOrEqual(last - 1e-9);
                expect(p).toBeLessThanOrEqual(1 + 1e-9);
                last = p;
            }
        }
        expect(modalKeyboard.glideCurveAt(base, 0).slope).toBeCloseTo(0, 6);
        expect(modalKeyboard.glideCurveAt(mid, 0).slope).toBeCloseTo(mid[1] / mid[0], 4);
        expect(modalKeyboard.glideCurveAt(base, NaN).progress).toBeCloseTo(0, 6);
        expect(modalKeyboard.glideCurveAt(base, 7).progress).toBeCloseTo(1, 6);
    });

    it('⛔ ⑷ keyboard បើកក្នុងប្រអប់ដែលបើករួច ➜ ស្រទាប់ក្រោយ keyboard (::after) រអិលឡើងពីក្រោមជាមួយកាត (ពេលវេលាដូចគ្នា) · keyboard ប្តូរកម្ពស់ ➜ រអិលពីទីតាំងដែលកំពុងឃើញ', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const { modal, content } = openCard(222, 400);
            await settle();
            byId('mkField').focus();
            keyboard(336);
            const layer = layerAnims(modal);
            expect(layer.length).toBe(1);
            expect(layer[0].options.pseudoElement).toBe('::after');
            expect(layer[0].options.composite).toBeUndefined();
            expect(shiftOf(layer[0])).toBe(844 - 508);
            expect(layer[0].keyframes[1].transform).toBe('translate3d(0,0,0)');
            const card = cardAnims(content)[0];
            expect(layer[0].options.duration).toBe(card.options.duration);
            expect(layer[0].options.easing).toBe(card.options.easing);
            layer[0].currentTime = Number(layer[0].options.duration);
            keyboard(300);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            expect(uiState.modalViewportHeight).toBe(544);
            const moved = layerAnims(modal);
            expect(moved.length).toBe(2);
            expect(layer[0].playState).toBe('idle');
            expect(shiftOf(moved[1])).toBe(508 - 544);
            const cards = cardAnims(content);
            expect(cards.length).toBe(2);
            expect(moved[1].options.duration).toBe(cards[1].options.duration);
            expect(moved[1].options.easing).toBe(cards[1].options.easing);
            keyboard(0);
            expect(uiState.modalViewportHeight).toBe(0);
            expect(layerAnims(modal).length).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('⑷ កាតនៅពីលើ keyboard រួច (មិនផ្លាស់ទី) ➜ ស្រទាប់នៅតែរអិលពីបាតអេក្រង់ ដោយពេលវេលាខ្លួនឯង (MODAL_GLIDE_MS · MODAL_GLIDE_CURVE)', async () => {
        const { modal, content } = openCard(300, 150);
        await settle();
        byId('mkField').focus();
        keyboard(336);
        expect(uiState.modalKeyboardFit).toBeNull();
        expect(cardAnims(content).length).toBe(0);
        const layer = layerAnims(modal);
        expect(layer.length).toBe(1);
        expect(shiftOf(layer[0])).toBe(844 - 508);
        expect(layer[0].options.duration).toBe(modalKeyboard.MODAL_GLIDE_MS);
        expect(curveOf(layer[0])).toEqual([...modalKeyboard.MODAL_GLIDE_CURVE]);
        keyboard(0);
    });

    it('⑷ ស្រទាប់រអិលចប់ ហើយ keyboard ប្តូរកម្ពស់ក្រោយ ➜ ចលនាថ្មីចាប់ផ្តើមពីស្ងៀមតាមខ្សែកោងដើម', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const { modal } = openCard(300, 150);
            await settle();
            byId('mkField').focus();
            keyboard(336);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            finishAll();
            keyboard(300);
            vi.advanceTimersByTime(modalKeyboard.IOS_KEYBOARD_SETTLE_MS);
            const layer = layerAnims(modal);
            expect(layer.map(shiftOf)).toEqual([844 - 508, 508 - 544]);
            expect(layer.map(curveOf)).toEqual([[...modalKeyboard.MODAL_GLIDE_CURVE], [...modalKeyboard.MODAL_GLIDE_CURVE]]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('⛔ ⑷ ទិសផ្ទុយ ៖ ប្រអប់ថ្មីបើកខណៈ keyboard បើក ➜ ស្រទាប់មិនរអិល · គ្មាន pseudoElement ក្នុង browser ➜ មិនរអិល (មិនដែលរំកិល backdrop ទាំងមូល) · «បន្ថយចលនា» ➜ គ្មានចលនាទាំងពីរ', async () => {
        const { modal, content } = openCard(222, 400);
        await settle();
        byId('mkField').focus();
        keyboard(336);
        expect(layerAnims(modal).length).toBe(1);
        openModalHelper('editPhoneModal');
        await settle();
        expect(layerAnims(byId('editPhoneModal')).length).toBe(0);
        closeModal('editPhoneModal');
        await settle();
        keyboard(0);
        finishAll();
        pseudoSupport(false);
        anims = [];
        keyboard(336);
        expect(cardAnims(content).length).toBe(1);
        expect(layerAnims(modal).length).toBe(0);
        keyboard(0);
        finishAll();
        pseudoSupport(true);
        reducedMotion();
        anims = [];
        keyboard(336);
        expect(uiState.modalKeyboardFit).not.toBeNull();
        expect(anims.length).toBe(0);
        keyboard(0);
    });
});

describe('ខ្សែភ្ជាប់', () => {
    it('⛔ boot ចាក់ listenModalKeyboard · react-root.css ៖ backdrop ::after (safe-area · keyboard ➜ ស្រទាប់ពណ៌តែមួយពី --modal-kb-line ចុះក្រោម) · .modal-kb កំពូល/max-height ពីអថេរ · DocumentEffects', () => {
        const root = path.resolve(__dirname, '../../../../ZoeW');
        const boot = readFileSync(path.join(root, 'src/app/lifecycle/boot.ts'), 'utf8');
        expect(/listenModalKeyboard\(scope\)/.test(boot)).toBe(true);
        const css = readFileSync(path.join(root, 'src/styles/react-root.css'), 'utf8');
        expect(/\.modal::after \{ content: ''; position: absolute; left: 0; right: 0; top: 100%; height: env\(safe-area-inset-bottom, 0px\); background: inherit;/.test(css)).toBe(true);
        expect(/body\.modal-keyboard \.modal::after \{ top: var\(--modal-kb-line, 100%\); height: auto; bottom: calc\(0px - var\(--modal-kb-pan, 0px\) - env\(safe-area-inset-bottom, 0px\)\); background: linear-gradient\(rgba\(15, 23, 42, 0\.6\), rgba\(15, 23, 42, 0\.6\)\), var\(--body-bg\);/.test(css)).toBe(true);
        expect(/\.modal\.modal-kb \{ align-items: flex-start; \}/.test(css)).toBe(true);
        expect(/\.modal\.modal-kb > \.modal-content \{ margin-top: var\(--modal-kb-shift, 0px\); max-height: var\(--modal-kb-max, 85vh\); \}/.test(css)).toBe(true);
        expect(/--modal-vv-/.test(css)).toBe(false);
        expect(/@property --modal-safe-top \{\s*syntax: '<length>';\s*inherits: false;\s*initial-value: 0px;\s*\}/.test(css)).toBe(true);
        expect(/\.modal \{ --modal-safe-top: env\(safe-area-inset-top, 0px\); \}/.test(css)).toBe(true);
        const fx = readFileSync(path.join(root, 'src/app/components/shell/DocumentEffects.tsx'), 'utf8');
        expect(/useBodyClass\('modal-keyboard', modalViewportHeight > 0\)/.test(fx)).toBe(true);
        expect(/useHtmlVar\('--modal-kb-pan', modalViewportHeight > 0 \? modalViewportTop \+ 'px' : '0px'\)/.test(fx)).toBe(true);
        expect(/useHtmlVar\('--modal-kb-line', modalViewportHeight > 0 \? \(modalViewportTop \+ modalViewportHeight\) \+ 'px' : '100%'\)/.test(fx)).toBe(true);
        expect(/useHtmlVar\('--keyboard-cover', keyboardCover > 0 \? keyboardCover \+ 'px' : '0px'\)/.test(fx)).toBe(true);
        expect(/\.toast-container \{ bottom: calc\(24px \+ max\(env\(safe-area-inset-bottom, 0px\), var\(--keyboard-cover, 0px\)\)\); \}/.test(css)).toBe(true);
    });
});
