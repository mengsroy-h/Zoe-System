/**
 * ⛔ ទំព័រ «បញ្ចូល» ៖ អូសចុះលើបញ្ជីបើកផ្ទាំងស្កេនវិញ តែពេលបញ្ជីនៅកំពូល ៖ បញ្ជីកំពុងរមូរ ➜ ការអូសជារបស់បញ្ជី។
 *    បញ្ជីដែលមើល = បញ្ជីដែលកំពុងបង្ហាញ (កញ្ចប់ ឬ Locker) ⛔ មិនមែនបញ្ជីដែលលាក់។
 *    ការអូសលើទំព័រ «ទិន្នន័យ» មាន `gesture-test.js` ក្នុង browser ពិត · ទំព័រនេះគ្មានអ្នកវាស់។
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setupSwipeGestures } from '../../../../ZoeW/src/app/behaviors/panel-motion';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';

const NAMES = ['entrySideSection', 'entryMainSection', 'entryTableResponsive', 'lockerTableResponsive'] as const;
const realWidth = window.innerWidth;
let box: HTMLElement;
const el = (id: string) => box.querySelector('#' + id) as HTMLElement;
const width = (value: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });

function touch(type: string, target: EventTarget, y: number, active: number) {
    const event = new Event(type, { bubbles: true, cancelable: true }), point = { identifier: 1, clientX: 150, clientY: y, target };
    Object.defineProperty(event, 'touches', { value: active ? [point] : [] });
    Object.defineProperty(event, 'changedTouches', { value: [point] });
    target.dispatchEvent(event);
}

function swipe(list: string, by: number) {
    const row = el(list).firstElementChild!;
    touch('touchstart', row, 400, 1);
    for (const part of [0.3, 0.7, 1]) touch('touchmove', row, 400 + by * part, 1);
    touch('touchend', row, 400 + by, 0);
    return uiState.entryPanelCollapsed;
}

beforeEach(() => {
    width(393);
    box = document.createElement('div');
    box.innerHTML = '<section id="entrySideSection"></section><section id="entryMainSection">' +
        '<div id="entryTableResponsive"><p>កញ្ចប់</p></div><div id="lockerTableResponsive"><p>Locker</p></div></section>';
    document.body.append(box);
    NAMES.forEach((name) => refTo(name)(el(name)));
    uiState.currentAppPage = 'entry';
    uiState.entryPanelCollapsed = true;
    viewState.entryModeShown = 'parcel';
    setupSwipeGestures();
});

afterEach(() => {
    NAMES.forEach((name) => refTo(name)(null));
    box.remove();
    uiState.entryPanelCollapsed = false;
    uiState.currentAppPage = 'data';
    viewState.entryModeShown = 'parcel';
    width(realWidth);
});

it.each([['parcel', 'entryTableResponsive', 'lockerTableResponsive'], ['locker', 'lockerTableResponsive', 'entryTableResponsive']] as const)(
    '⛔ បញ្ជី %s កំពុងរមូរ ➜ អូសចុះមិនបើកផ្ទាំង · នៅកំពូល ➜ បើក · អូសឡើង ➜ បង្រួម', (mode, shown, hidden) => {
        viewState.entryModeShown = mode;
        el(shown).scrollTop = 200;
        expect(swipe(shown, 90), 'បញ្ជីកំពុងរមូរ').toBe(true);
        el(shown).scrollTop = 0;
        el(hidden).scrollTop = 200;
        expect(swipe(shown, 20), 'អូសខ្លីពេក').toBe(true);
        expect(swipe(shown, 90), 'បញ្ជីនៅកំពូល').toBe(false);
        expect(swipe(shown, -90), 'អូសឡើង').toBe(true);
    });

it('ទិសផ្ទុយ ៖ អេក្រង់ធំ (≥ 992) បង្ហាញផ្ទាំងទាំងពីរ ➜ អូសមិនបង្រួម', () => {
    uiState.entryPanelCollapsed = false;
    width(1200);
    expect(swipe('entryTableResponsive', -90)).toBe(false);
});
