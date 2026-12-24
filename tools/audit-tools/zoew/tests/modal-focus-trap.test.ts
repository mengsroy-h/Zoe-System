/**
 * ⛔ ពិនិត្យសុវត្ថិភាព (សំណើម្ចាស់គម្រោង ៖ «ពិនិត្យប្រព័ន្ធសុវត្ថិភាពក្រែងក្រោយកែ modal ច្រើនដងអាចបង្ករចន្លោះ អាច bypass pin ឬ activate key») ៖
 *    browser ពិត (Laptop) ៖ ផ្ទាំង PIN · ផ្ទាំង Activate បើក ➜ Tab ផ្លាស់ focus ទៅ ☰ (navMenuBtn) · 🔔 · «ថ្ងៃនេះ» · កាលបរិច្ឆេទ ខាងក្រោយផ្ទាំង
 *    ➜ Enter បើក ☰ ឬប៊ូតុងទំព័រ ខណៈ Key ត្រូវដកហូត (ទិន្នន័យនៅលើទំព័រ) — កណ្តុរ/ចុចមិនបាន (ផ្ទាំងគ្របគ្រប់ចំណុច) តែ keyboard បាន។
 * ⛔ ច្បាប់ ៖ ពេលផ្ទាំងបើក focus នៅក្នុងផ្ទាំងខាងលើបង្អស់ (`focusTrapLayer()`) · App ចាក់សោ ➜ ផ្ទាំងចាក់សោ · focus ចេញ ➜ ត្រឡប់ចូលធាតុដំបូង
 *    (Shift+Tab ➜ ធាតុចុងក្រោយ) ដោយ preventScroll · toast ក្រៅផ្ទាំងអនុញ្ញាត · គ្មានផ្ទាំង ➜ មិនប៉ះ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { securityState, uiState } from '../../../../ZoeW/src/core/state';
import { keepFocusInLayer, listenModalFocusTrap } from '../../../../ZoeW/src/app/behaviors/modal-focus-trap';
import { refTo } from '../../../../ZoeW/src/app/refs';

vi.mock('../../../../ZoeW/src/app/lifecycle/layers', () => ({ topmostModal: () => (uiStateRef().isModalOpen ? 'activationModal' : null) }));
vi.mock('../../../../ZoeW/src/app/components/modals/Modal', () => ({ modalElement: (id: string) => document.getElementById(id) }));

function uiStateRef() {
    return uiState;
}

const listeners: Array<[EventTarget, string, any, any]> = [];
let box: HTMLElement;
let modal: HTMLElement;

function scope() {
    return {
        disposed: false,
        listen(target: EventTarget | null | undefined, type: string, handler: any, options?: any) {
            if (!target) return;
            target.addEventListener(type, handler, options);
            listeners.push([target, type, handler, options]);
        },
        every() {}, onLoad() {}, onDispose() {}, dispose() {}
    } as any;
}

function visible(...els: HTMLElement[]) {
    for (const el of els) el.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
}

const byId = (id: string) => document.getElementById(id) as HTMLElement;

beforeEach(() => {
    box = document.createElement('div');
    box.innerHTML = '<nav><button id="navMenuBtn">☰</button><button id="navNotifyBtn">🔔</button></nav>' +
        '<main><button id="btnFilterToday">ថ្ងៃនេះ</button><input id="hwScannerInput"></main>' +
        '<div class="modal" id="activationModal" style="display:flex;z-index:1100"><div class="modal-content"><input id="activationKeyInput"><button id="activateBtn">Activate</button></div></div>' +
        '<div class="app-lock" id="appLockScreen"><input id="appLockPinInput"><button id="appLockSubmitBtn">ដោះសោ</button></div>' +
        '<div class="toast-container"><button id="toastAction">↩️</button></div>';
    document.body.append(box);
    modal = byId('activationModal');
    visible(...Array.from(box.querySelectorAll<HTMLElement>('input, button')));
    refTo('appLockPinInput')(byId('appLockPinInput'));
    uiState.modalStack = ['activationModal'];
    uiState.isModalOpen = true;
    uiState.modalDisplay = { activationModal: 'flex' };
    securityState.appIsLocked = false;
    listenModalFocusTrap(scope());
});

afterEach(() => {
    listeners.splice(0).forEach(([t, type, h, o]) => t.removeEventListener(type, h, o));
    refTo('appLockPinInput')(null);
    box.remove();
    uiState.modalStack = [];
    uiState.isModalOpen = false;
    uiState.modalDisplay = {};
    securityState.appIsLocked = false;
});

describe('⛔ ផ្ទាំងបើក ➜ focus មិនចេញទៅប៊ូតុងទំព័រខាងក្រោយ (Tab · keyboard · ម៉ាស៊ីនស្កេន)', () => {
    it('⛔ Tab ពីធាតុចុងក្រោយ ➜ ត្រឡប់ធាតុដំបូង មុន browser យក focus ទៅរបាអាសយដ្ឋាន', () => {
        byId('activateBtn').focus();
        const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        byId('activateBtn').dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('activationKeyInput'));
    });

    it('⛔ Shift+Tab ពីធាតុដំបូង ➜ ទៅធាតុចុងក្រោយដោយមិនចេញពី App', () => {
        byId('activationKeyInput').focus();
        const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
        byId('activationKeyInput').dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('activateBtn'));
    });

    it('ទិសផ្ទុយ ៖ Tab នៅកណ្តាលប្រអប់ ឬព្រឹត្តិការណ៍ដែលបានដោះស្រាយរួច ➜ ទុកឥរិយាបថធម្មតា', () => {
        byId('activationKeyInput').focus();
        const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        byId('activationKeyInput').dispatchEvent(forward);
        expect(forward.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(byId('activationKeyInput'));
        byId('activateBtn').focus();
        const handled = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        handled.preventDefault();
        byId('activateBtn').dispatchEvent(handled);
        expect(document.activeElement).toBe(byId('activateBtn'));
    });

    it('⛔ មានធាតុប្រើបានតែមួយ ➜ Tab ទាំងពីរទិសនៅក្នុងប្រអប់ (ប៊ូតុងបិទមិនរាប់)', () => {
        (byId('activateBtn') as HTMLButtonElement).disabled = true;
        for (const shiftKey of [false, true]) {
            byId('activationKeyInput').focus();
            const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
            byId('activationKeyInput').dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(byId('activationKeyInput'));
        }
    });

    it('⛔ ផ្ទាំងដែលគ្មានធាតុប្រើបាន (ប៊ូតុងបិទទាំងអស់ពេលរង់ចាំ) ➜ Tab មិនចេញទៅទំព័រខាងក្រោយ ហើយគ្មានកំហុស', () => {
        const failures: unknown[] = [];
        const note = (e: ErrorEvent) => { failures.push(e.message); e.preventDefault(); };
        window.addEventListener('error', note);
        (byId('activateBtn') as HTMLButtonElement).disabled = true;
        (byId('activationKeyInput') as HTMLInputElement).disabled = true;
        for (const shiftKey of [false, true]) {
            const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
            document.body.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(document.body);
        }
        window.removeEventListener('error', note);
        expect(failures).toEqual([]);
    });

    it('⛔ ផ្ទាំងចាក់សោនៅលើ modal ➜ Tab នៅតែវិលក្នុងផ្ទាំងចាក់សោ', () => {
        securityState.appIsLocked = true;
        byId('appLockSubmitBtn').focus();
        const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        byId('appLockSubmitBtn').dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('appLockPinInput'));
    });

    it('ទិសផ្ទុយ ៖ toast និងទំព័រគ្មាន modal ➜ Tab មិនត្រូវបានទប់', () => {
        byId('toastAction').focus();
        const toastTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        byId('toastAction').dispatchEvent(toastTab);
        expect(toastTab.defaultPrevented).toBe(false);
        uiState.isModalOpen = false;
        byId('navMenuBtn').focus();
        const pageTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        byId('navMenuBtn').dispatchEvent(pageTab);
        expect(pageTab.defaultPrevented).toBe(false);
    });

    it('⛔ Tab ទៅ ☰ ➜ focus ត្រឡប់ទៅធាតុដំបូងក្នុងផ្ទាំង Activate', () => {
        byId('activationKeyInput').focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        byId('navMenuBtn').focus();
        expect(modal.contains(document.activeElement)).toBe(true);
        expect(document.activeElement && document.activeElement.id).toBe('activationKeyInput');
    });

    it('⛔ Shift+Tab ទៅ «ថ្ងៃនេះ» ➜ focus ទៅធាតុចុងក្រោយក្នុងផ្ទាំង', () => {
        byId('activationKeyInput').focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
        byId('btnFilterToday').focus();
        expect(document.activeElement && document.activeElement.id).toBe('activateBtn');
    });

    it('⛔ App ចាក់សោ ➜ focus ចេញពីផ្ទាំងចាក់សោ ➜ ត្រឡប់ចូលផ្ទាំងចាក់សោ', () => {
        securityState.appIsLocked = true;
        byId('appLockPinInput').focus();
        byId('hwScannerInput').focus();
        expect(byId('appLockScreen').contains(document.activeElement)).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ ធាតុក្នុងផ្ទាំង · toast ➜ មិនប៉ះ · គ្មានផ្ទាំង ➜ ទំព័រ focus ធម្មតា', () => {
        byId('activateBtn').focus();
        expect(document.activeElement && document.activeElement.id).toBe('activateBtn');
        byId('toastAction').focus();
        expect(document.activeElement && document.activeElement.id).toBe('toastAction');
        uiState.modalStack = [];
        uiState.isModalOpen = false;
        uiState.modalDisplay = {};
        byId('navMenuBtn').focus();
        expect(document.activeElement && document.activeElement.id).toBe('navMenuBtn');
    });

    it('ទិសផ្ទុយ ៖ ព្រឹត្តិការណ៍ focusin ដែលគ្មានគោលដៅ ➜ មិនបោះកំហុស', () => {
        expect(() => keepFocusInLayer(new FocusEvent('focusin'))).not.toThrow();
    });
});

/*
 * ⛔ A864 (browser ពិត · PC និង tablet) ៖ focus នៅលើ `<summary>` ឬតារាងរមូរដែល browser ដាក់ជាចំណុច Tab ដោយខ្លួនឯង ➜ Tab បន្ទាប់វិលទៅធាតុទី ១
 *    ➜ ប៊ូតុងខាងក្រោយវា («Login ZTO» · Excel · PDF · «ចាកចេញ» · «បិទ») ចុចដោយក្តារចុចមិនបានទាល់តែសោះ · Tab ដែលវិលជុំ ➜ focus នៅក្រៅផ្នែកមើលឃើញ។
 */
function press(target: HTMLElement, shiftKey = false): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function fill(html: string): void {
    const content = modal.querySelector('.modal-content') as HTMLElement;
    content.innerHTML = html;
    visible(...Array.from(content.querySelectorAll<HTMLElement>('input, button, summary, select, a, div')));
    for (const el of Array.from(content.querySelectorAll<HTMLElement>('summary, [data-scroller]'))) el.tabIndex = -1; // jsdom មិនឲ្យ focus() លើ summary និងតារាងរមូរ ដូច browser ពិត
}

function rect(el: HTMLElement, top: () => number, height: number): void {
    el.getBoundingClientRect = () => ({ top: top(), bottom: top() + height, left: 0, right: 300, width: 300, height, x: 0, y: top(), toJSON() {} }) as DOMRect;
}

describe('⛔ Tab ក្នុងផ្ទាំងទៅដល់គ្រប់ធាតុ ៖ `<summary>` · តារាងរមូរ · ផ្នែកដែលបិទ (A864)', () => {
    it('⛔ focus លើ `<summary>` កណ្តាលផ្ទាំង ➜ Tab និង Shift+Tab ទុកឲ្យ browser ទៅប៊ូតុងបន្ទាប់ មិនវិលទៅដើម', () => {
        fill('<input id="account"><details open><summary id="more">សោភ្ជាប់</summary><p>អត្ថបទ</p></details><button id="login">Login</button><button id="close">បិទ</button>');
        byId('more').focus();
        expect(document.activeElement).toBe(byId('more'));
        expect(press(byId('more')).defaultPrevented).toBe(false);
        expect(press(byId('more'), true).defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(byId('more'));
    });

    it('⛔ តារាងរមូរដែល browser ដាក់ជាចំណុច Tab (គ្មាន tabindex) ➜ Tab បន្តទៅ Excel · PDF · បិទ', () => {
        fill('<select id="month"><option>2026-12</option></select><div id="wrap" data-scroller><table></table></div><button id="excel">Excel</button><button id="close">បិទ</button>');
        byId('wrap').focus();
        expect(document.activeElement).toBe(byId('wrap'));
        expect(press(byId('wrap')).defaultPrevented).toBe(false);
        expect(press(byId('wrap'), true).defaultPrevented).toBe(false);
    });

    it('⛔ `<summary>` ជាធាតុចុងក្រោយ ឬដំបូង ➜ Tab វិលជុំក្នុងផ្ទាំង មិនចេញទៅរបាអាសយដ្ឋាន', () => {
        fill('<button id="first">ទី ១</button><details><summary id="last">ព័ត៌មានលម្អិត</summary><button id="hidden">លាក់</button></details>');
        byId('last').focus();
        expect(press(byId('last')).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('first'));
        expect(press(byId('first'), true).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('last'));
    });

    it('⛔ តារាងរមូរនៅចុងផ្ទាំង ➜ Tab វិលទៅធាតុទី ១ · Shift+Tab ទៅធាតុមុនវាតាម browser', () => {
        fill('<button id="first">ទី ១</button><button id="second">ទី ២</button><div id="wrap" data-scroller></div>');
        byId('wrap').focus();
        expect(press(byId('wrap'), true).defaultPrevented).toBe(false);
        expect(press(byId('wrap')).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('first'));
    });

    it('⛔ Tab វិលជុំទៅធាតុក្រៅផ្នែកមើលឃើញ ➜ រមូរកាតផ្ទាំងឲ្យឃើញវា · នៅក្នុងផ្នែកមើលឃើញ ➜ មិនរមូរ', () => {
        fill('<button id="first">ទី ១</button><button id="last">បិទ</button>');
        const content = modal.querySelector('.modal-content') as HTMLElement;
        content.style.overflowY = 'auto';
        Object.defineProperty(content, 'scrollHeight', { configurable: true, value: 900 });
        Object.defineProperty(content, 'clientHeight', { configurable: true, value: 400 });
        rect(content, () => 50, 400);
        rect(byId('first'), () => 60 - content.scrollTop, 40);
        rect(byId('last'), () => 880 - content.scrollTop, 40);
        byId('first').focus();
        expect(press(byId('first'), true).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('last'));
        expect(byId('last').getBoundingClientRect().bottom).toBeLessThanOrEqual(450);
        const scrolled = content.scrollTop;
        expect(scrolled).toBeGreaterThan(0);
        expect(press(byId('last')).defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(byId('first'));
        expect(byId('first').getBoundingClientRect().top).toBeGreaterThanOrEqual(50);
        content.scrollTop = 0;
        byId('first').focus();
        expect(press(byId('first')).defaultPrevented).toBe(false);
        expect(content.scrollTop).toBe(0);
    });

    it('⛔ focus ពីទំព័រខាងក្រៅ (មិនមែន Tab) ➜ ត្រឡប់ចូលផ្ទាំងដោយមិនរមូរកាត', () => {
        fill('<button id="first">ទី ១</button><button id="last">បិទ</button>');
        const content = modal.querySelector('.modal-content') as HTMLElement;
        content.style.overflowY = 'auto';
        Object.defineProperty(content, 'scrollHeight', { configurable: true, value: 900 });
        Object.defineProperty(content, 'clientHeight', { configurable: true, value: 400 });
        content.scrollTop = 300;
        rect(content, () => 50, 400);
        rect(byId('first'), () => 60 - content.scrollTop, 40);
        byId('hwScannerInput').focus();
        expect(document.activeElement).toBe(byId('first'));
        expect(content.scrollTop).toBe(300);
    });
});

/*
 * ⛔ A883 (browser ពិត · Safari និង Firefox លើ PC · បង្អួចទាប 520px) ៖ Tab ទៅប្រអប់ដែលនៅក្រោមគែមកាត ➜ browser ទុកវាក្រៅផ្នែកមើលឃើញ (Safari ៖ ប្រអប់ Config ឃើញ 6% · Firefox ៖ ប៊ូតុង PDF ឃើញ 53%)។
 *    WebKit ៖ កណ្តុរចុចលើ «អក្សរ» ក្នុងប៊ូតុងដែលទទួល focus ➜ Shift+Tab រកឃើញប៊ូតុងដដែលរហូត (គ្មាន focusout) ➜ ប៊ូតុងមុនវាទៅមិនដល់។
 */
describe('⛔ ក្រោយ Tab ធាតុដែល focus ត្រូវឃើញពេញ ហើយ Shift+Tab មិនជាប់នៅប៊ូតុងដដែល (A883)', () => {
    const frame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
    const tall = (html: string) => {
        fill(html);
        const content = modal.querySelector('.modal-content') as HTMLElement;
        content.style.overflowY = 'auto';
        Object.defineProperty(content, 'scrollHeight', { configurable: true, value: 900 });
        Object.defineProperty(content, 'clientHeight', { configurable: true, value: 400 });
        rect(content, () => 50, 400);
        return content;
    };

    it('⛔ browser ផ្លាស់ focus ទៅប្រអប់ដែលនៅក្រោមគែមកាត ➜ កាតរមូរឲ្យឃើញវាពេញ', async () => {
        const content = tall('<button id="first">ទី ១</button><input id="config"><button id="last">បិទ</button>');
        rect(byId('config'), () => 444 - content.scrollTop, 94);
        byId('first').focus();
        expect(press(byId('first')).defaultPrevented).toBe(false);
        byId('config').focus();
        await frame();
        expect(document.activeElement).toBe(byId('config'));
        expect(byId('config').getBoundingClientRect().bottom).toBeLessThanOrEqual(450);
        expect(byId('config').getBoundingClientRect().top).toBeGreaterThanOrEqual(50);
    });

    it('⛔ Shift+Tab ទៅប្រអប់ដែលនៅលើគែមកាត ➜ ឃើញពេញដែរ', async () => {
        const content = tall('<input id="name"><button id="photo">📷</button>');
        content.scrollTop = 315;
        rect(byId('name'), () => 352 - content.scrollTop, 46);
        byId('photo').focus();
        expect(press(byId('photo'), true).defaultPrevented).toBe(false);
        byId('name').focus();
        await frame();
        expect(byId('name').getBoundingClientRect().top).toBeGreaterThanOrEqual(50);
    });

    it('⛔ browser មិនផ្លាស់ focus សោះ (WebKit ក្រោយចុចកណ្តុរលើអក្សរក្នុងប៊ូតុង) ➜ App ផ្លាស់ទៅធាតុជាប់វា ទាំងពីរទិស', async () => {
        fill('<button id="tabs">រង់ចាំ 3</button><button id="menu1">⋯</button><button id="menu2">⋯</button><button id="save">💾</button>');
        byId('menu2').focus();
        expect(press(byId('menu2'), true).defaultPrevented).toBe(false);
        await frame();
        expect(document.activeElement).toBe(byId('menu1'));
        press(byId('menu1'));
        await frame();
        expect(document.activeElement).toBe(byId('menu2'));
    });

    it('ប៊ូតុងបន្ទាប់ត្រូវបិទមុន browser ផ្លាស់ focus ➜ focus នៅដដែល គ្មានកំហុស', async () => {
        fill('<button id="save">💾 រក្សាទុក</button><button id="close">បិទ</button>');
        const crashed: unknown[] = [];
        const note = (e: Event) => { crashed.push((e as ErrorEvent).message); e.preventDefault(); };
        window.addEventListener('error', note);
        try {
            byId('save').focus();
            press(byId('save'));
            (byId('close') as HTMLButtonElement).disabled = true;
            await frame();
            await frame();
        } finally { window.removeEventListener('error', note); }
        expect([crashed, document.activeElement]).toEqual([[], byId('save')]);
    });

    it('ទិសផ្ទុយ ៖ ប្រអប់ថ្ងៃខែ (Tab ផ្លាស់ពីថ្ងៃទៅខែក្នុងប្រអប់ដដែល) ➜ focus នៅក្នុងប្រអប់នោះ', async () => {
        fill('<input id="from" type="date"><input id="to" type="date"><button id="ok">បញ្ជាក់</button>');
        byId('from').focus();
        expect(press(byId('from')).defaultPrevented).toBe(false);
        await frame();
        expect(document.activeElement).toBe(byId('from'));
    });

    it('ទិសផ្ទុយ ៖ Tab ដែលអ្នកផ្សេងយក (ម៉ាស៊ីនស្កេន) · Ctrl/Alt/⌘+Tab · ផ្ទាំងបិទរួច ➜ focus មិនផ្លាស់', async () => {
        fill('<button id="first">ទី ១</button><button id="second">ទី ២</button>');
        const taken = (e: Event) => e.preventDefault();
        byId('first').addEventListener('keydown', taken);
        byId('first').focus();
        press(byId('first'));
        await frame();
        expect(document.activeElement).toBe(byId('first'));
        byId('first').removeEventListener('keydown', taken);
        for (const key of ['ctrlKey', 'altKey', 'metaKey']) {
            byId('first').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', [key]: true, bubbles: true, cancelable: true }));
            await frame();
            expect(document.activeElement).toBe(byId('first'));
        }
        press(byId('first'));
        uiState.modalStack = [];
        uiState.isModalOpen = false;
        await frame();
        expect(document.activeElement).toBe(byId('first'));
    });
});
