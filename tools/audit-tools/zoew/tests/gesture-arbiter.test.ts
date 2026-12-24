/**
 * ⛔ ទាញចុះផ្ទុកឡើងវិញ (PTR) និងអូសផ្ទាំង ៖ កូដពិតទាំងពីរភ្ជាប់លើដើមតែមួយដូច App ➜ ម្រាមដៃមួយធ្វើការងារតែមួយ។
 *    `forbidden-zone-lock.test.ts` ចាក់សោអក្សរនៃឯកសារ · `gesture-test.js` វាស់បញ្ជី «ទិន្នន័យ» ក្នុង browser ➜ ទាំងពីរមិនដឹងថា
 *    តំបន់ចាប់ផ្តើម · បញ្ជីដែលរមូរ · ការត្រឡប់ទៅកំពូលក្រោយ reload · ការលែងដៃពេលចេញពី App ឈប់ធ្វើការ។
 * ⛔ តេស្តនេះហៅកូដដែលចាក់សោ មិនដែលកែវា។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupSwipeGestures } from '../../../../ZoeW/src/app/behaviors/panel-motion';
import { PTR_START_ZONE_RATIO, setupIOSPullToRefresh } from '../../../../ZoeW/src/app/behaviors/pull-to-refresh';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { ptrState, uiState } from '../../../../ZoeW/src/core/state';
import { appSessionStore } from '../../../../ZoeW/src/core/storage';

const MARK = 'zoew_ptr_reload_pending', HEIGHT = 800, PULL = 220;
const NAMES = ['appPages', 'ptrIndicator', 'dataSideSection', 'dataMainSection', 'tableResponsive'] as const;
const real = { width: window.innerWidth, height: window.innerHeight, css: (window as any).CSS, restoration: history.scrollRestoration };
let undo: Array<() => void>;
let box: HTMLElement;
let reload: ReturnType<typeof vi.fn>;
const el = (id: string) => box.querySelector('#' + id) as HTMLElement;
const define = (target: object, name: string, value: unknown) => Object.defineProperty(target, name, { configurable: true, writable: true, value });
const row = () => el('row');
const spinning = () => !!ptrState.view?.spinning;

/** ដាក់ PTR លើ document/window ពិត ហើយចាំវិធីដោះ ៖ App ដាក់ម្តងក្នុងមួយទំព័រ តេស្តដាក់ម្តងក្នុងមួយករណី។ */
function track(target: any) {
    const add = target.addEventListener;
    const spy = vi.spyOn(target, 'addEventListener').mockImplementation((...args: any[]) => {
        undo.push(() => target.removeEventListener(...args));
        return add.apply(target, args);
    });
    undo.push(() => spy.mockRestore());
}

function boot() {
    track(document); track(window);
    const subscribe = uiState.subscribe;
    vi.spyOn(uiState, 'subscribe').mockImplementation((fn: any) => { const off = subscribe.call(uiState, fn); undo.push(off as any); return off; });
    setupIOSPullToRefresh();
    setupSwipeGestures();
}

type Point = { id?: number; x?: number; y: number };
function touch(type: string, target: Element, held: Point[], changed: Point[] = held) {
    const event: any = new Event(type, { bubbles: true, cancelable: true });
    const list = (points: Point[]) => points.map((p) => ({ identifier: p.id ?? 1, clientX: p.x ?? 150, clientY: p.y, target }));
    define(event, 'touches', list(held));
    define(event, 'changedTouches', list(changed));
    target.dispatchEvent(event);
    return event as Event;
}
const press = (target: Element, y: number, pointerType = 'touch') => {
    const event: any = new Event('pointerdown', { bubbles: true });
    define(event, 'pointerType', pointerType);
    target.dispatchEvent(event);
    touch('touchstart', target, [{ y }]);
};
const drag = (target: Element, from: number, by: number) => { for (const part of [0.12, 0.5, 1]) touch('touchmove', target, [{ y: from + by * part }]); };
const lift = (target: Element, y: number) => touch('touchend', target, [], [{ y }]);
/** ទាញពេញមួយដង · true = App កំពុងផ្ទុកឡើងវិញ */
function pull(target: Element = row(), from = 100, by = PULL) {
    press(target, from);
    drag(target, from, by);
    lift(target, from + by);
    return spinning();
}
const scrollable = (node: HTMLElement, content: number) => { node.style.overflowY = 'auto'; define(node, 'clientHeight', 500); define(node, 'scrollHeight', content); };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    undo = [];
    appSessionStore.clear();
    define(window, 'innerWidth', 393);
    define(window, 'innerHeight', HEIGHT);
    define(window.navigator, 'standalone', true);
    define(window, 'CSS', { supports: (name: string, value: string) => name === '-webkit-touch-callout' && value === 'none' });
    vi.stubGlobal('scrollTo', () => {});
    reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    box = document.createElement('div');
    box.innerHTML = '<div id="appPages"><section id="dataSideSection"><div id="inner"><p id="innerRow">ក</p></div></section>' +
        '<section id="dataMainSection"><div class="table-responsive" id="tableResponsive"><p id="row">កញ្ចប់</p><button id="rowButton">⋯</button></div></section></div><div id="ptrIndicator"></div>';
    document.body.append(box);
    NAMES.forEach((name) => refTo(name)(el(name)));
    Object.assign(uiState, { currentAppPage: 'data', dataPanelCollapsed: false, dataPanelSearchFocus: false, historyExpanded: false, moreMenuOpen: false });
});

afterEach(() => {
    vi.runOnlyPendingTimers();
    undo.reverse().forEach((off) => off());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    NAMES.forEach((name) => refTo(name)(null));
    box.remove();
    Object.assign(uiState, { dataPanelCollapsed: false, dataPanelSearchFocus: false, historyExpanded: false, moreMenuOpen: false });
    define(window, 'innerWidth', real.width); define(window, 'innerHeight', real.height); define(window, 'CSS', real.css);
    delete (window.navigator as any).standalone;
    history.scrollRestoration = real.restoration;
    appSessionStore.clear();
});

describe('⛔ ទាញចុះផ្ទុកឡើងវិញ', () => {
    it('ទាញពេញ ➜ ⟳ វិល · reload ម្តង · ចុចប៊ូតុងពេលនោះមិនធ្វើការ · reload មិនកើត ➜ App ប្រើបានវិញក្នុង ៥ វិ.', () => {
        const pressed = vi.fn();
        el('rowButton').addEventListener('click', pressed);
        boot();
        el('rowButton').click();
        expect(pressed).toHaveBeenCalledOnce();
        expect(pull()).toBe(true);
        expect([appSessionStore.getItem(MARK), history.scrollRestoration]).toEqual(['1', 'manual']);
        el('rowButton').click();
        expect(pressed, 'ចុចពេលកំពុងផ្ទុក').toHaveBeenCalledOnce();
        vi.advanceTimersByTime(300);
        expect(reload).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(4699);
        expect(spinning()).toBe(true);
        vi.advanceTimersByTime(1);
        expect([spinning(), appSessionStore.getItem(MARK), history.scrollRestoration]).toEqual([false, null, 'auto']);
        el('rowButton').click();
        expect(pressed).toHaveBeenCalledTimes(2);
        expect(pull(), 'ទាញម្តងទៀតបាន').toBe(true);
    });

    it('ទាញខ្លី ➜ មិនផ្ទុក · ចាប់ផ្តើមទាបជាងតំបន់លើ ➜ មិនមែន PTR', () => {
        boot();
        const edge = HEIGHT * PTR_START_ZONE_RATIO;
        expect(pull(row(), 100, 120)).toBe(false);
        expect(pull(row(), edge + 2)).toBe(false);
        expect(pull(row(), edge - 2)).toBe(true);
    });

    it('បញ្ជីដែលម្រាមដៃប៉ះមិននៅកំពូល ➜ ការទាញជារបស់បញ្ជី · បញ្ជីទើបវែងឡើង ➜ ក៏ដឹង', () => {
        boot();
        scrollable(el('inner'), 400);
        expect(pull(el('innerRow'), 100, 60), 'បញ្ជីខ្លី ទាញតិច').toBe(false);
        scrollable(el('inner'), 2000);
        el('inner').scrollTop = 200;
        expect(pull(el('innerRow'))).toBe(false);
        el('inner').scrollTop = 0;
        expect(pull(el('innerRow'))).toBe(true);
    });

    it('ការប៉ះដែលបិទម៉ឺនុយ (…) ➜ មិនមែនការទាញ · កណ្តុរមិនរាប់ · ប៉ះបន្ទាប់ ➜ ទាញបាន', () => {
        const closesMenu = () => { uiState.moreMenuOpen = false; };
        boot();
        row().addEventListener('pointerdown', closesMenu);
        uiState.moreMenuOpen = true;
        expect(pull()).toBe(false);
        uiState.moreMenuOpen = true;
        const click: any = new Event('pointerdown', { bubbles: true });
        define(click, 'pointerType', 'mouse');
        row().dispatchEvent(click);
        touch('touchstart', row(), [{ y: 100 }]);
        drag(row(), 100, PULL);
        lift(row(), 100 + PULL);
        expect(spinning()).toBe(true);
    });

    it('ចេញពី App កណ្តាលការទាញ ➜ សញ្ញាលាក់ · លែងម្រាមដៃក្រោយនោះ ➜ មិនផ្ទុក', () => {
        boot();
        press(row(), 100);
        drag(row(), 100, PULL);
        expect(Number(ptrState.view!.opacity)).toBe(1);
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        hidden.mockRestore();
        expect(Number(ptrState.view!.opacity)).toBe(0);
        lift(row(), 100 + PULL);
        vi.advanceTimersByTime(400);
        expect([spinning(), reload.mock.calls.length]).toEqual([false, 0]);
    });

    it('ប្រអប់ស្វែងរកកំពុងប្រើ ➜ ទាញចុះដើម្បីបិទវា មិនមែនផ្ទុកឡើងវិញ', () => {
        boot();
        uiState.dataPanelSearchFocus = true;
        expect(pull()).toBe(false);
        expect(uiState.dataPanelSearchFocus).toBe(false);
        expect(pull()).toBe(true);
    });
});

describe('⛔ ក្រោយ reload ពីការទាញ ➜ App នៅកំពូល', () => {
    const moved = (top: number) => { el('appPages').scrollTop = top; el('tableResponsive').scrollTop = top; };
    const tops = () => [el('appPages').scrollTop, el('tableResponsive').scrollTop];
    beforeEach(() => { appSessionStore.setItem(MARK, '1'); moved(300); boot(); });

    it('browser ស្តារទីតាំងចាស់យឺតៗ ➜ ត្រឡប់ទៅកំពូលរាល់ដង រហូតដល់នឹង ហើយសញ្ញាត្រូវដោះ', () => {
        expect(tops(), 'ភ្លាមពេលបើក').toEqual([0, 0]);
        for (const when of ['ស៊ុមទី ១', 'ស៊ុមទី ២']) { moved(300); vi.advanceTimersByTime(17); expect(tops(), when).toEqual([0, 0]); }
        moved(300);
        window.dispatchEvent(new Event('pageshow'));
        expect(tops(), 'pageshow').toEqual([0, 0]);
        for (const wait of [80, 180, 360]) { moved(300); vi.advanceTimersByTime(wait); expect(tops(), 'ក្រោយ ' + wait).toEqual([0, 0]); }
        expect([appSessionStore.getItem(MARK), history.scrollRestoration]).toEqual([null, 'auto']);
        moved(300);
        vi.advanceTimersByTime(2000);
        expect(tops(), 'ចប់ហើយ ➜ ទីតាំងជារបស់អ្នកប្រើ').toEqual([300, 300]);
    });

    it('អ្នកប្រើចាប់ផ្តើមរមូរ ➜ App ឈប់ទាញទៅកំពូលភ្លាម', () => {
        press(row(), 500);
        touch('touchmove', row(), [{ y: 440 }]);
        moved(120);
        vi.advanceTimersByTime(2000);
        expect(tops()).toEqual([120, 120]);
        expect([appSessionStore.getItem(MARK), history.scrollRestoration]).toEqual([null, 'auto']);
    });
});

describe('⛔ ម្រាមដៃមួយ ការងារមួយ (PTR ↔ ផ្ទាំង)', () => {
    it('ទាញចុះចូល PTR រួចអូសឡើងវិញ ➜ ផ្ទាំងមិនបង្រួម · អូសឡើងផ្ទាល់ ➜ បង្រួម', () => {
        boot();
        press(row(), 200);
        for (const y of [230, 260, 290, 200, 120]) touch('touchmove', row(), [{ y }]);
        lift(row(), 120);
        expect([uiState.dataPanelCollapsed, spinning()]).toEqual([false, false]);
        press(row(), 200);
        for (const y of [180, 150, 120]) touch('touchmove', row(), [{ y }]);
        lift(row(), 120);
        expect(uiState.dataPanelCollapsed).toBe(true);
    });

    it('PTR កំពុងតាមម្រាមដៃ ហើយផ្ទាំងបង្រួមកណ្តាលទី ➜ លែងដៃមិនពង្រីកវាវិញ', () => {
        boot();
        press(row(), 100);
        touch('touchmove', row(), [{ y: 110 }]);
        uiState.dataPanelCollapsed = true;
        lift(row(), 180);
        expect([uiState.dataPanelCollapsed, spinning()]).toEqual([true, false]);
    });

    it('បញ្ជីកំពុងរមូរ ➜ អូសចុះមិនពង្រីកផ្ទាំង · រមូរដល់កំពូលកណ្តាលការអូស (iPhone) ➜ ពង្រីកពេលលែងដៃ', () => {
        boot();
        const list = el('tableResponsive');
        uiState.dataPanelCollapsed = true;
        list.scrollTop = 200;
        press(row(), 400); drag(row(), 400, 90); lift(row(), 490);
        expect(uiState.dataPanelCollapsed).toBe(true);
        press(row(), 400); drag(row(), 400, 90);
        list.scrollTop = 0;
        list.dispatchEvent(new Event('scroll'));
        list.scrollTop = 5;
        lift(row(), 490);
        expect(uiState.dataPanelCollapsed).toBe(false);
    });

    it.each([['App ដំឡើង (មាន PTR)', true], ['browser ធម្មតា (គ្មាន PTR)', false]])('%s ៖ ម្រាមដៃទី ២ ប៉ះកន្លែងផ្សេង ➜ ការអូសនោះលែងរាប់ · ប្រព័ន្ធបោះបង់ការប៉ះ ➜ ផ្ទាំងនៅដដែល', (_name, standalone) => {
        define(window.navigator, 'standalone', standalone);
        boot();
        press(row(), 400);
        touch('touchmove', row(), [{ y: 390 }, { id: 2, y: 700 }], [{ y: 390 }]);
        touch('touchmove', row(), [{ y: 300 }]);
        lift(row(), 300);
        expect(uiState.dataPanelCollapsed).toBe(false);
        press(row(), 400); drag(row(), 400, -90);
        touch('touchcancel', row(), [], [{ y: 310 }]);
        expect(uiState.dataPanelCollapsed).toBe(false);
        press(row(), 400); drag(row(), 400, -90); lift(row(), 310);
        expect(uiState.dataPanelCollapsed).toBe(true);
    });
});
