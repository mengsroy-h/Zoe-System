/**
 * ⛔ iPhone Home Screen ៖ របា Tab រំកិលតាមការរមូររាល់ px (scroll-linked) ត្រូវរលូន (សំណើម្ចាស់គម្រោង ៖
 *    «PWA ios Auto hide របស់ tab bar ចលនាអត់សូវ រអិល smooth សោះ»)។
 *    មុននេះ រាល់ស៊ុមរមូរ `uiState.chromeTrackShift` ប្រែ ➜ ឃ្លាំង `uiState` ទាំងមូលប្រែ ➜ គ្រប់ component ដែលតាម `uiState`
 *    ទាំងមូល (`useStore(uiState)`) គូរឡើងវិញក្នុង `commitNow()` ហើយ `--tabbar-shift` ត្រូវសរសេរលើ `<html>` ➜ ទំព័រទាំងមូល
 *    គណនា style ឡើងវិញ ➜ thread មេរវល់ក្នុងស៊ុមដដែលដែលត្រូវរំកិលរបា ➜ របាតាមការរមូរមិនទាន់ (ញ័រ)។
 *    ឥឡូវ ៖ `chromeTrackShift` ជាវាលស្ងាត់ (`markQuiet`) ចម្លងទៅឃ្លាំងតូច `chromeTrackState` ➜ ក្នុងពេលរំកិល មានតែ `PageTabBar`
 *    គូរ ហើយអថេរ `--tabbar-shift` នៅលើរបាផ្ទាល់ (inline) · ថ្នាក់ body `chrome-tracking` ប្តូរតែពេលចាប់ផ្តើម/បញ្ចប់។
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../ZoeW/src/core/action-registry', () => ({
    ACTION_REGISTRY: {},
    ACTION_NAMES: [],
    lookupAction: () => () => {}
}));

import { chromeTrackState, uiState } from '../../../../ZoeW/src/core/state';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { useStore } from '../../../../ZoeW/src/app/hooks/useStore';
import { CHROME_FLIP_SETTLE_MS, CHROME_SCROLL_INTENT_MS, CHROME_TRACK_SETTLE_MS, chromeTracksScroll, setupChromeAutoHide } from '../../../../ZoeW/src/app/behaviors/chrome-autohide';
import { PageTabBar } from '../../../../ZoeW/src/app/components/PageTabBar';
import { DocumentEffects } from '../../../../ZoeW/src/app/components/shell/DocumentEffects';
import { byId, mount, unmount } from './native/react-harness';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let wholeStoreRenders = 0;
function WholeUiStateReader() {
    useStore(uiState);
    wholeStoreRenders++;
    return null;
}

let list: HTMLElement;

function setStandalone(on: boolean) {
    if (on) Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: true });
    else delete (window.navigator as { standalone?: boolean }).standalone;
    document.documentElement.classList.toggle('ios-standalone', on);
}

function touchAt(el: HTMLElement, type: string, y: number | null) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: y === null ? [] : [{ clientY: y }] });
    el.dispatchEvent(event);
}

async function scrollTo(el: HTMLElement, top: number) {
    el.scrollTop = top;
    el.dispatchEvent(new Event('scroll'));
    await wait(40);
}

const bar = () => byId('pageTabBar');
const barShift = () => bar().style.getPropertyValue('--tabbar-shift');
const rootShift = () => document.documentElement.style.getPropertyValue('--tabbar-shift');
const tracking = () => document.body.classList.contains('chrome-tracking');

describe('iPhone Home Screen ៖ របា Tab រំកិលតាមការរមូរ ➜ គូរតែរបា', () => {
    beforeAll(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 412 });
        const pages = document.createElement('div');
        const navbar = document.createElement('nav');
        document.body.append(navbar, pages);
        refTo('appPages')(pages);
        refTo('navbar')(navbar);
        mount(<><DocumentEffects /><PageTabBar /><WholeUiStateReader /></>);
        Object.defineProperty(bar(), 'offsetHeight', { configurable: true, get: () => 62 });
        list = document.createElement('div');
        list.style.overflowY = 'auto';
        let top = 0;
        Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 8000 });
        Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 600 });
        Object.defineProperty(list, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = v; } });
        pages.appendChild(list);
        setStandalone(true);
        setupChromeAutoHide();
    });

    afterAll(() => {
        unmount();
        setStandalone(false);
    });

    it('កំពុងរំកិល ៖ អថេរលើរបាផ្ទាល់ · មិនសរសេរលើ <html> · component ដែលតាម uiState ទាំងមូលមិនគូរ · ឈប់ ➜ សម្អាតទាំងអស់', async () => {
        expect(chromeTracksScroll()).toBe(true);
        await wait(CHROME_SCROLL_INTENT_MS + 20);
        await scrollTo(list, 1000);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        expect(uiState.chromeHidden).toBe(false);
        expect(barShift()).toBe('');
        expect(tracking()).toBe(false);

        const before = wholeStoreRenders;
        touchAt(list, 'touchstart', 600);
        touchAt(list, 'touchmove', 580);
        await scrollTo(list, 1020);
        expect(uiState.chromeTrackShift).toBe(20);
        expect(chromeTrackState.shift).toBe(20);
        expect(tracking()).toBe(true);
        expect(barShift()).toBe('20px');
        expect(rootShift()).toBe('');

        touchAt(list, 'touchmove', 560);
        await scrollTo(list, 1040);
        expect(uiState.chromeTrackShift).toBe(40);
        expect(chromeTrackState.shift).toBe(40);
        expect(barShift()).toBe('40px');
        expect(rootShift()).toBe('');
        expect(wholeStoreRenders).toBe(before);

        touchAt(list, 'touchend', null);
        await wait(CHROME_TRACK_SETTLE_MS + 60);
        expect(uiState.chromeTrackShift).toBe(-1);
        expect(chromeTrackState.shift).toBe(-1);
        expect(tracking()).toBe(false);
        expect(barShift()).toBe('');
        expect(rootShift()).toBe('');
    }, 20000);
});
