/**
 * ⛔ របា Tab ផ្លាស់ទីតែពេលអ្នកប្រើរមូរ (របាយការណ៍ម្ចាស់គម្រោង ៖ វីដេអូ APK «ញ៉ាក់» · «របា tap glitch»)
 *    វីដេអូ (~៩០fps) ៖ ក្រោយលើកម្រាមដៃ បញ្ជីនៅស្ងៀម (០px) តែរបាលាក់/លេចរៀងរាល់ ១–២ ស៊ុមរាប់វិនាទី ➜ ព្រឹត្តិការណ៍ `scroll` ដែលមិនមែន
 *    មកពីអ្នកប្រើ (ការកែទីតាំងរបស់បញ្ជីបង្ហាញតាមទីតាំងរមូរ · clamp ពេល padding បញ្ជីប្តូរតាមរបា) ត្រូវ `processScroll()` យល់ថាជាការរមូរ ➜
 *    របាប្តូរ ➜ ប្លង់ប្តូរ ➜ `scroll` ម្តងទៀត ➜ រង្វង់។ ច្បាប់ ៖ (១) រាប់តែ scroll ពេលប៉ះ/អូស ឬក្រោយ input ≤ CHROME_SCROLL_INTENT_MS
 *    (momentum) (២) ក្រោយ input ចុងក្រោយ របាប្តូរបាន ១ ដងប៉ុណ្ណោះ (៣) ក្រោយរបាប្តូរ មិនរាប់ scroll CHROME_FLIP_SETTLE_MS ·
 *    ការរមូរដល់កំពូលនៅបង្ហាញរបាដដែល។
 * ⛔ iPhone App លើ Home Screen (សំណើម្ចាស់គម្រោង ៖ «auto hide tab bar លើ PWA iOS … scroll up=hide scroll down=show អោយ smooth ដូច android …
 *    ជូនកាល scroll up ក៏នៅ show») ៖ WebKit iOS ឲ្យ `scrollTop` លើស [0, scrollHeight − clientHeight] ពេលបញ្ជីលោតត្រឡប់ (rubber band) ➜
 *    ការលោតត្រឡប់ពីចុងបញ្ជីជាការថយ scrollTop ដែលអ្នកប្រើមិនបានអូសចុះ ➜ របាលេចវិញ។ Android មិនលោតលើសចុង ➜ App វាស់ scrollTop ក្នុងចន្លោះ
 *    (`scrollTopInRange()`) ➜ iOS ប្រព្រឹត្តដូច Android។
 * ⛔ iPhone App លើ Home Screen (សំណើម្ចាស់គម្រោង ៖ «auto hide នៅលើ PWA iOS នៅតែមិនល្អ … research … ពី dev ផ្សេង» · «លេខរៀងលេខ1ក្រោមគេហើយ
 *    តែក្នុងប្រអប់ ប្រវត្តិនៅសល់ចន្លោះទៀត») ៖ ទិសគឺទិសម្រាមដៃ ដូច `UINavigationController.hidesBarsOnSwipe` របស់ Apple ៖ (១) scroll ដែល
 *    ផ្ទុយទិសម្រាមដៃ (ឧ. ការដាក់ `#appPages` ទៅកំពូលពេលកាតប្រវត្តិពង្រីក) មិនរាប់ (២) រាប់ការរមូរគ្រប់ scroller ក្នុងស៊ុមដាច់ពីគ្នា ➜ scroller
 *    ពីរឆ្លាស់គ្នាមិនលុបចម្ងាយ (៣) ទាញម្រាមដៃចុះ ≥ SHOW_AFTER លើបញ្ជីដែលនៅកំពូលរួច ➜ លេច (គ្មាន scroll) (៤) iOS ៖ padding តារាងក្រោម ➜ ០
 *    ពេលរបាលាក់ (ដូច Android) · ការលាក់ជិតចុងលាក់បានដូច Android (រូបម្ចាស់គម្រោង IMG_729 ៖ ការការពារ «មិនលាក់ជិតចុង» ធ្វើឲ្យរបា
 *    នៅលេចជួរចុងក្រោយ) · scroll clamp ពេល padding បង្រួមផ្ទុយទិសម្រាមដៃ ➜ មិនរាប់ (មូលហេតុ A617 គឺរង្វង់នេះ)។
 * ⛔ iPhone App លើ Home Screen (សំណើម្ចាស់គម្រោង ៖ «នៅដដែលសូមអ្នកធ្វើអោយដូច android ទៅ ពេលមានចលនារមូរចុះឬឡើង auto hide ដំណើរការ
 *    តាមហ្នឹងទៅ») ៖ ការរមូរ (រួម momentum) សម្រេចដូច Android ⛔ មិនមែនចម្ងាយម្រាមដៃតែឯង (ការអូសរហ័ស ២០px ➜ បញ្ជីរមូររាប់រយ px ➜ ត្រូវលាក់)។
 * ⛔ iPhone App លើ Home Screen (ម្ចាស់គម្រោង ៖ «សូមresearchមើល ការរចនារបស់ Facebook …» · «Ok ធ្វើទៅ») ៖ `chromeTracksScroll()` ➜ របារំកិលតាម
 *    ការរមូររាល់ px (`uiState.chromeTrackShift` ០..កម្ពស់របា) ដូច Facebook/Instagram ➜ ដល់កម្ពស់ ➜ លាក់ · ដល់ ០ ➜ បង្ហាញ · ឈប់រមូរ
 *    CHROME_TRACK_SETTLE_MS ពាក់កណ្តាល ➜ ចូលតាមទិសរមូរចុងក្រោយ (ម្ចាស់គម្រោង ៖ «ជូនលាក់ជូនអត់») · តិចជាង CHROME_TRACK_MIN_PX ➜ ត្រឡប់ ·
 *    ម្រាមដៃគ្មាន touch event CHROME_TOUCH_STALE_MS ➜ ចាត់ទុកថាលើក · បត់ទិសក្នុងការប៉ះមួយ ➜ របាប្តូរទិសក្រោយលើស CHROME_TRACK_REVERSE_PX
 *    (ម្ចាស់គម្រោង ៖ «scroll ចុះហើយ scroll ឡើងភ្លាម … ម្តងលាក់ម្តងឃើញ») · `showAppChrome()` ពីកន្លែងផ្សេងបញ្ចប់ការរំកិល។
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { uiState } from '../../../../ZoeW/src/core/state';
import { refTo, setElementScrollTop } from '../../../../ZoeW/src/app/refs';
import { CHROME_FINGER_FRESH_MS, CHROME_FLIP_SETTLE_MS, CHROME_SCROLL_INTENT_MS, CHROME_TOUCH_STALE_MS, CHROME_TRACK_CHAIN_MS, CHROME_TRACK_MIN_PX, CHROME_TRACK_SETTLE_MS, FINGER_DIRECTION_SLOP_PX, chromeTracksScroll, setupChromeAutoHide } from '../../../../ZoeW/src/app/behaviors/chrome-autohide';

/** ម៉ោងក្លែង (setTimeout · rAF · performance.now) ៖ App វាស់ចន្លោះ 40–500ms រវាងការរមូរ ➜ ម៉ាស៊ីនដែលផ្អាក 200ms ធ្វើឱ្យ «បញ្ជីឈប់» ពិត ហើយតេស្តក្រហមដោយគ្មានកំហុស */
beforeAll(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }); });
afterAll(() => { vi.useRealTimers(); });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function fakeScroller(parent: HTMLElement) {
    // scrollTop ក្លែងមិន clamp ➜ តំណាង WebKit iOS ពេលលោតលើសចុង (rubber band) · Android មិនដែលចេញក្រៅចន្លោះ
    const el = document.createElement('div');
    el.style.overflowY = 'auto';
    let top = 0;
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => 8000 });
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 600 });
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = v; } });
    parent.appendChild(el);
    return el;
}

let list: HTMLElement;
let pagesEl: HTMLElement;

function iosListScroller(parent: HTMLElement, pad: number) {
    // WebKit iOS ពិត ៖ padding ក្រោមតារាង = `pad` ពេលរបាបង្ហាញ · ០ ពេលលាក់ (react-root.css) ➜ scrollHeight បង្រួម ➜ browser clamp
    //    scrollTop ទៅចុងថ្មី ហើយផ្ញើ `scroll` (ការថយនេះមិនមែនជាការអូសរបស់អ្នកប្រើ)
    const el = document.createElement('div');
    el.style.overflowY = 'auto';
    let top = 0;
    const height = () => 8000 + (uiState.chromeHidden ? 0 : pad);
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: height });
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => 600 });
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = Math.min(Math.max(v, 0), height() - 600); } });
    let clamps = 0;
    const off = uiState.subscribe(() => {
        const max = height() - 600;
        if (top <= max) return;
        top = max;
        clamps++;
        setTimeout(() => el.dispatchEvent(new Event('scroll', { bubbles: true })), 0);
    });
    parent.appendChild(el);
    return { el, clamps: () => clamps, remove: () => { off(); el.remove(); } };
}

function blindTouch(el: HTMLElement, type: string, down: boolean) {
    // touch ដែលគ្មាន `clientY` ➜ App មិនដឹងទិសម្រាមដៃ (WebKit មិនធានាផ្ញើ touchmove ពេលកំពុងរមូរ native)
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: down ? [{}] : [] });
    el.dispatchEvent(event);
}

function setStandalone(on: boolean) {
    // ផ្លូវរកឃើញដូច production ៖ `boot-flags.js` ដាក់ `html.ios-standalone` ពី `navigator.standalone === true` ហើយ `chromeTracksScroll()` អានវាដូចគ្នា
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

async function settle(el: HTMLElement, top: number) {
    await wait(CHROME_SCROLL_INTENT_MS + 20);
    await scrollTo(el, top);
    await wait(CHROME_FLIP_SETTLE_MS + 20);
}

async function fingerDrag(el: HTMLElement, tops: number[], startY = 600, stepY = -30) {
    let y = startY;
    touchAt(el, 'touchstart', y);
    for (const top of tops) {
        y += stepY;
        touchAt(el, 'touchmove', y);
        await scrollTo(el, top);
    }
    touchAt(el, 'touchend', null);
}

async function hideBar() {
    uiState.chromeHidden = true;
    uiState.flush();
    await wait(CHROME_FLIP_SETTLE_MS + 20);
}

function touch(type: string, active: boolean) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: active ? [{}] : [] });
    list.dispatchEvent(event);
}

async function programmaticScroll(top: number) {
    list.scrollTop = top;
    list.dispatchEvent(new Event('scroll'));
    await wait(40);
}

async function userDrag(tops: number[]) {
    touch('touchstart', true);
    for (const top of tops) {
        touch('touchmove', true);
        await programmaticScroll(top);
    }
    touch('touchend', false);
}

async function settleAt(top: number) {
    await wait(CHROME_SCROLL_INTENT_MS + 20);
    await programmaticScroll(top);
    await wait(CHROME_FLIP_SETTLE_MS + 20);
}

function countFlips() {
    let flips = 0;
    let seen = uiState.chromeHidden;
    const off = uiState.subscribe(() => {
        if (uiState.chromeHidden === seen) return;
        seen = uiState.chromeHidden;
        flips++;
    });
    return { get: () => flips, off };
}

describe('របា Tab ↔ ការរមូររបស់អ្នកប្រើ', () => {
    beforeAll(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 412 });
        const pages = document.createElement('div');
        const navbar = document.createElement('nav');
        const tabbar = document.createElement('div');
        Object.defineProperty(tabbar, 'offsetHeight', { configurable: true, get: () => 62 });
        document.body.append(navbar, pages, tabbar);
        refTo('appPages')(pages);
        refTo('navbar')(navbar);
        refTo('pageTabBar')(tabbar);
        list = fakeScroller(pages);
        pagesEl = pages;
        setupChromeAutoHide();
    });

    afterEach(async () => {
        await wait(CHROME_SCROLL_INTENT_MS + 20);
        await programmaticScroll(0);
        uiState.chromeHidden = false;
        uiState.flush();
        await wait(CHROME_FLIP_SETTLE_MS + 20);
    });

    it('អ្នកប្រើអូសចុះ ➜ លាក់ · អូសឡើង ➜ លេច (ការលាក់តាមទិសរមូរនៅដដែល)', async () => {
        await settleAt(1000);
        await userDrag([1100, 1200]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await userDrag([1150, 1080]);
        expect(uiState.chromeHidden).toBe(false);
    });

    it('⛔ scroll ដោយកម្មវិធី គ្មាន input ➜ មិនលាក់', async () => {
        await settleAt(1000);
        await programmaticScroll(1300);
        await programmaticScroll(1600);
        expect(uiState.chromeHidden).toBe(false);
    });

    it('គ្រាប់ចុចរមូរ · mouse អូសរបារមូរ ➜ រាប់ជាអ្នកប្រើ (លាក់) · mouse រំកិលកាត់ដោយមិនចុច ➜ មិនរាប់', async () => {
        const pointer = (type: string, init: Record<string, unknown>) => {
            const event = new Event(type, { bubbles: true });
            for (const [key, value] of Object.entries(init)) Object.defineProperty(event, key, { value });
            list.dispatchEvent(event);
        };
        const inputs: Array<[string, boolean, () => void]> = [
            ['PageDown', true, () => list.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))],
            ['mouse ចុចលើរបារមូរ', true, () => pointer('pointerdown', { pointerType: 'mouse' })],
            ['mouse អូស', true, () => pointer('pointermove', { pointerType: 'mouse', buttons: 1 })],
            ['mouse រំកិលកាត់', false, () => pointer('pointermove', { pointerType: 'mouse', buttons: 0 })]
        ];
        for (const [name, counts, input] of inputs) {
            uiState.chromeHidden = false;
            uiState.flush();
            await settleAt(1000);
            input();
            await programmaticScroll(1100);
            await programmaticScroll(1200);
            expect([name, uiState.chromeHidden]).toEqual([name, counts]);
        }
    }, 20000);

    it('⛔ រង្វង់ឧបករណ៍ ៖ របាប្តូរ ➜ ប្លង់ឆ្លើយតបដោយ scroll បញ្ច្រាស ➜ ក្រោយលើកម្រាមដៃ របាលែងលោត', async () => {
        await settleAt(1000);
        await userDrag([1100, 1200, 1300]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        let busy = false;
        const feedback = uiState.subscribe(() => {
            if (busy) return;
            busy = true;
            const hidden = uiState.chromeHidden;
            setTimeout(async () => {
                for (const step of [1, 2, 3]) await programmaticScroll(list.scrollTop + (hidden ? -30 : 30) * step);
                busy = false;
            }, 5);
        });
        const flips = countFlips();
        await programmaticScroll(list.scrollTop - 70);
        await wait(900);
        feedback();
        flips.off();
        expect(flips.get()).toBeLessThanOrEqual(1);
    });

    it('momentum ក្រោយលើកម្រាមដៃ ➜ ប្តូរបាន ១ ដង · ផុត CHROME_SCROLL_INTENT_MS ➜ មិនប្តូរ', async () => {
        await settleAt(1000);
        await userDrag([1010]);
        expect(uiState.chromeHidden).toBe(false);
        await programmaticScroll(1060);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await programmaticScroll(900);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_SCROLL_INTENT_MS);
        touch('touchmove', true);
        await programmaticScroll(800);
        expect(uiState.chromeHidden).toBe(false);
    });

    it('ម្រាមដៃសង្កត់ស្ងៀម (គ្មាន touchmove) + scroll ដោយកម្មវិធី ➜ ប្តូរយ៉ាងច្រើន ១ ដង', async () => {
        await settleAt(1000);
        touch('touchstart', true);
        const flips = countFlips();
        for (let i = 0; i < 10; i++) {
            await programmaticScroll(1000 + (i % 2 ? 0 : 80));
            await wait(CHROME_FLIP_SETTLE_MS / 2);
        }
        uiState.flush();
        flips.off();
        touch('touchend', false);
        expect(flips.get()).toBeLessThanOrEqual(1);
    });

    it('ការរមូរដល់កំពូល (ឧ. ប្តូរតម្រង) ➜ បង្ហាញរបា ទោះគ្មាន input', async () => {
        await settleAt(1000);
        await userDrag([1100, 1200]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_SCROLL_INTENT_MS + 20);
        await programmaticScroll(20);
        expect(uiState.chromeHidden).toBe(false);
    });

    it('⛔ Android ៖ របាលាក់ · បញ្ជីនៅកំពូល ➜ អ្នកប្រើរមូរចុះក្នុង TOP_ZONE ➜ របាមិនលោតចេញមកហើយបាត់វិញ · រមូរឡើងមកកំពូល ➜ បង្ហាញ', async () => {
        expect(chromeTracksScroll()).toBe(false);
        await settleAt(0);
        await hideBar();
        const flips = countFlips();
        const seen: boolean[] = [];
        let y = 600;
        touchAt(list, 'touchstart', y);
        for (const top of [10, 25, 40, 55, 70, 90, 120, 160]) {
            y -= 15;
            touchAt(list, 'touchmove', y);
            await scrollTo(list, top);
            seen.push(uiState.chromeHidden);
        }
        touchAt(list, 'touchend', null);
        flips.off();
        expect(seen).toEqual([true, true, true, true, true, true, true, true]);
        expect(flips.get()).toBe(0);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await fingerDrag(list, [120, 60, 30], 400, 20);
        expect(uiState.chromeHidden).toBe(false);
    });

    it('⛔ iOS ៖ អូសឡើងដល់ចុងបញ្ជី ➜ លាក់ · បញ្ជីលោតលើសចុងហើយត្រឡប់ (scrollTop > max ➜ max) ➜ របានៅលាក់', async () => {
        const max = 8000 - 600;
        await settleAt(max - 400);
        await userDrag([max - 300, max - 150, max]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await programmaticScroll(max + 90);
        await programmaticScroll(max + 45);
        await programmaticScroll(max);
        expect(uiState.chromeHidden).toBe(true);
        touch('touchstart', true);
        touch('touchmove', true);
        await programmaticScroll(max + 70);
        touch('touchend', false);
        await programmaticScroll(max + 30);
        await programmaticScroll(max);
        expect(uiState.chromeHidden).toBe(true);
    });

    it('iOS ៖ ក្រោយលោតលើសចុង អ្នកប្រើអូសចុះ (រមូរឡើង) ពិត ➜ លេច · លោតលើសកំពូល (scrollTop < 0) ➜ លេច', async () => {
        const max = 8000 - 600;
        await settleAt(max - 300);
        await userDrag([max - 150, max]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await programmaticScroll(max + 60);
        await programmaticScroll(max);
        await userDrag([max - 40, max - 120]);
        expect(uiState.chromeHidden).toBe(false);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await userDrag([max - 300, max - 500]);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await userDrag([max - 400, max - 200]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_SCROLL_INTENT_MS + 20);
        await programmaticScroll(-40);
        expect(uiState.chromeHidden).toBe(false);
    });

    it('⛔ អូសម្រាមដៃឡើង ➜ លាក់ · ក្រោយលើកម្រាមដៃ កម្មវិធីដាក់ scroller ខាងក្រៅទៅកំពូល (កាតប្រវត្តិពង្រីក ៖ `setElementScrollTop`) ➜ របានៅលាក់', async () => {
        const outer = fakeScroller(pagesEl);
        await settle(outer, 200);
        await fingerDrag(outer, [260, 320, 380]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        setElementScrollTop(outer, 0);
        outer.dispatchEvent(new Event('scroll'));
        await wait(40);
        expect(uiState.chromeHidden).toBe(true);
        outer.remove();
    });

    it('⛔ Android ៖ របាលាក់ · ចុចតម្រង ➜ App ដាក់បញ្ជីទៅកំពូល (`setElementScrollTop` ដូច `HistoryTableBody`) ➜ បង្ហាញ', async () => {
        // ផ្លូវពិតនៃការប្តូរតម្រង · ស្វែងរក ៖ `historyViewKey` ថ្មី ➜ `setElementScrollTop(tableResponsive, 0)` ឬ virtualizer `scrollToFn`
        expect(chromeTracksScroll()).toBe(false);
        await settleAt(1000);
        await userDrag([1100, 1200]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        touchAt(list, 'touchstart', 300);
        touchAt(list, 'touchend', null);
        setElementScrollTop(list, 0);
        list.dispatchEvent(new Event('scroll'));
        await wait(40);
        expect(uiState.chromeHidden).toBe(false);
    });

    it('⛔ Android ៖ flick ដែលម្រាមដៃរអិលត្រឡប់ពេលលើក (≥ FINGER_DIRECTION_SLOP_PX) ➜ momentum រមូរចុះបន្ត ➜ លាក់ (ដូច iPhone)', async () => {
        expect(chromeTracksScroll()).toBe(false);
        await settleAt(1000);
        touchAt(list, 'touchstart', 600);
        touchAt(list, 'touchmove', 592);
        await scrollTo(list, 1008);
        touchAt(list, 'touchmove', 600);
        await scrollTo(list, 1000);
        touchAt(list, 'touchend', null);
        for (const top of [1100, 1200, 1300, 1400]) await scrollTo(list, top);
        expect(uiState.chromeHidden).toBe(true);
    });

    it('⛔ iOS ៖ របាលាក់ · បញ្ជីនៅកំពូលរួច · ទាញម្រាមដៃចុះ ≥ SHOW_AFTER (គ្មាន scroll) ➜ លេច · បញ្ជីមិននៅកំពូល ➜ នៅលាក់', async () => {
        await settleAt(500);
        await hideBar();
        touchAt(list, 'touchstart', 300);
        for (const y of [320, 340, 370]) touchAt(list, 'touchmove', y);
        touchAt(list, 'touchend', null);
        uiState.flush();
        expect(uiState.chromeHidden).toBe(true);
        await settleAt(0);
        await hideBar();
        touchAt(list, 'touchstart', 300);
        for (const y of [300 + FINGER_DIRECTION_SLOP_PX, 320, 340, 370]) touchAt(list, 'touchmove', y);
        touchAt(list, 'touchend', null);
        uiState.flush();
        expect(uiState.chromeHidden).toBe(false);
    });

    for (const [where, standalone] of [['Android · PC', false], ['iOS Home Screen + trackpad', true]] as const) it(`⛔ mouse (${where}) ៖ របាលាក់ · បញ្ជីនៅកំពូលរួច (បញ្ជីខ្លី គ្មានអ្វីរមូរ) ➜ កង់ឡើង ➜ លេច · កង់ចុះ · ផ្តេក · បញ្ជីមិននៅកំពូល · ក្នុងផ្ទាំង · អេក្រង់ ≥ 992px ➜ នៅលាក់ (A929)`, async () => {
        const wheel = (el: Element, deltaY: number) => {
            el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY }));
            uiState.flush();
            return uiState.chromeHidden;
        };
        const modal = document.createElement('div');
        modal.className = 'modal';
        modal.innerHTML = '<p></p>';
        setStandalone(standalone);
        try {
            await settleAt(500);
            await hideBar();
            expect(wheel(list, -120)).toBe(true);
            await settleAt(0);
            await hideBar();
            pagesEl.appendChild(modal);
            expect(wheel(list, 120)).toBe(true);
            expect(wheel(list, 0)).toBe(true);
            expect(wheel(modal.firstElementChild!, -120)).toBe(true);
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 992 });
            expect(wheel(list, -120)).toBe(true);
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 412 });
            expect(wheel(list, -120)).toBe(false);
        } finally {
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 412 });
            modal.remove();
            setStandalone(false);
        }
    });

    it('⛔ iOS ៖ scroller ពីរឆ្លាស់គ្នាក្នុងការអូសតែមួយ ➜ ចម្ងាយបញ្ជីមិនត្រូវលុប ➜ លាក់', async () => {
        const other = fakeScroller(pagesEl);
        await settle(other, 3000);
        await settleAt(1000);
        let y = 600;
        touchAt(list, 'touchstart', y);
        for (let i = 1; i <= 4; i++) {
            y -= 20;
            touchAt(list, 'touchmove', y);
            await scrollTo(list, 1000 + 25 * i);
            await scrollTo(other, 3000 - 40 * i);
        }
        touchAt(list, 'touchend', null);
        expect(uiState.chromeHidden).toBe(true);
        other.remove();
    });

    it('⛔ iOS ៖ ម្រាមដៃនៅអូសឡើង · scroll ថយ ៧០px ដោយមិនមែនអ្នកប្រើ ➜ របានៅលាក់', async () => {
        await settleAt(1000);
        let y = 600;
        touchAt(list, 'touchstart', y);
        for (const top of [1060, 1120, 1180]) {
            y -= 30;
            touchAt(list, 'touchmove', y);
            await scrollTo(list, top);
        }
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        touchAt(list, 'touchmove', y - 30);
        await scrollTo(list, 1110);
        touchAt(list, 'touchend', null);
        expect(uiState.chromeHidden).toBe(true);
    });

    it('⛔ iOS ៖ padding តារាង ៤៨px · ជិតចុងបញ្ជី អូសម្រាមដៃឡើង ➜ លាក់ដូច Android · clamp ពេល padding បង្រួម (scroll ថយ) ➜ របានៅលាក់', async () => {
        const main = document.createElement('div');
        main.className = 'page-main';
        pagesEl.appendChild(main);
        const list48 = iosListScroller(main, 48);
        const table = list48.el;
        table.className = 'table-responsive';
        const max = 8000 + 48 - 600;
        setStandalone(true);
        try {
            await settle(table, max - 100);
            let y = 600;
            touchAt(table, 'touchstart', y);
            for (const top of [max - 80, max - 60, max - 40, max - 20, max]) {
                y -= 20;
                touchAt(table, 'touchmove', y);
                await scrollTo(table, top);
            }
            touchAt(table, 'touchend', null);
            await wait(CHROME_TRACK_SETTLE_MS + 100);
            expect(list48.clamps()).toBe(1);
            expect(table.scrollTop).toBe(max - 48);
            expect(uiState.chromeHidden).toBe(true);
            expect(uiState.chromeTrackShift).toBe(-1);
        } finally {
            setStandalone(false);
            list48.remove();
            main.remove();
        }
    }, 20000);

    describe('iPhone ៖ ការរមូរសម្រេចដូច Android', () => {
        const asIOS = async (run: () => Promise<void>) => {
            setStandalone(true);
            try { await run(); } finally { setStandalone(false); }
        };

        it('⛔ អូសឡើងរហ័សតែ ២០px ➜ momentum រមូរចុះ ➜ លាក់', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                await fingerDrag(list, [1010, 1020], 600, -10);
                for (const top of [1100, 1200, 1300]) await scrollTo(list, top);
                expect(uiState.chromeHidden).toBe(true);
            });
        });

        it('⛔ អូសចុះរហ័សតែ ២០px ➜ momentum រមូរឡើង ➜ បង្ហាញ', async () => {
            await asIOS(async () => {
                await settle(list, 3000);
                await hideBar();
                await fingerDrag(list, [2990, 2980], 400, 10);
                for (const top of [2900, 2800, 2700]) await scrollTo(list, top);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('⛔ អូសឡើងពីកំពូលបញ្ជី ➜ លាក់ · ការដាក់ទីតាំងពីកូដទិសផ្ទុយ ➜ នៅលាក់', async () => {
            await asIOS(async () => {
                await settle(list, 0);
                await fingerDrag(list, [30, 60, 90, 120, 150, 180]);
                expect(uiState.chromeHidden).toBe(true);
                setElementScrollTop(list, 40);
                list.dispatchEvent(new Event('scroll'));
                await wait(40);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeHidden).toBe(true);
            });
        });

        it('⛔ ដូច Facebook ៖ រមូរចុះ ២០px ➜ របារំកិល ២០px (មិនទាន់លាក់) · រមូរបន្តដល់កម្ពស់របា ➜ លាក់', async () => {
            await asIOS(async () => {
                expect(chromeTracksScroll()).toBe(true);
                await settle(list, 1000);
                touchAt(list, 'touchstart', 600);
                touchAt(list, 'touchmove', 580);
                await scrollTo(list, 1020);
                expect(uiState.chromeTrackShift).toBe(20);
                expect(uiState.chromeHidden).toBe(false);
                touchAt(list, 'touchmove', 540);
                await scrollTo(list, 1060);
                expect(uiState.chromeTrackShift).toBe(60);
                touchAt(list, 'touchmove', 520);
                await scrollTo(list, 1080);
                touchAt(list, 'touchend', null);
                expect(uiState.chromeHidden).toBe(true);
                expect(uiState.chromeTrackShift).toBe(-1);
            });
        });

        it('⛔ momentum យឺតៗ ➜ របារំកិលតាមរហូតឈប់ (មិនលោតកណ្តាលការរមូរ) · ឈប់ ➜ ចូលតាមទិស', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                await fingerDrag(list, [1012], 600, -12);
                const seen: number[] = [];
                for (let step = 1; step <= 10; step++) { await scrollTo(list, 1012 + step * 4); seen.push(uiState.chromeTrackShift); }
                expect(10 * 40, 'ការរមូរត្រូវវែងជាងពេលរង់ចាំចូល').toBeGreaterThan(CHROME_TRACK_SETTLE_MS * 2);
                expect(seen).toEqual([16, 20, 24, 28, 32, 36, 40, 44, 48, 52]);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect([uiState.chromeTrackShift, uiState.chromeHidden]).toEqual([-1, true]);
            });
        });

        it('⛔ ឈប់រមូរពាក់កណ្តាល ➜ លើសពាក់កណ្តាល ➜ លាក់ · តិចជាង ➜ បង្ហាញ', async () => {
            await asIOS(async () => {
                await settle(list, 2000);
                await fingerDrag(list, [2020, 2040], 600, -20);
                expect(uiState.chromeTrackShift).toBe(40);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeTrackShift).toBe(-1);
                expect(uiState.chromeHidden).toBe(true);
                await settle(list, 3000);
                await fingerDrag(list, [2980, 2960, 2950], 400, 15);
                expect(uiState.chromeTrackShift).toBe(12);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeTrackShift).toBe(-1);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('⛔ លើកម្រាមដៃពេលរបារំកិលតិច ➜ ចូលតាមទិសរមូរចុងក្រោយ ៖ រមូរចុះ ២០px ➜ លាក់ · រមូរឡើង ២០px ➜ បង្ហាញ', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                await fingerDrag(list, [1020], 600, -20);
                expect(uiState.chromeTrackShift).toBe(20);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeTrackShift).toBe(-1);
                expect(uiState.chromeHidden).toBe(true);
                await settle(list, 3000);
                await fingerDrag(list, [2980], 400, 20);
                expect(uiState.chromeTrackShift).toBe(42);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeTrackShift).toBe(-1);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('⛔ ម្រាមដៃមិនលើក ៖ រមូរចុះដល់លាក់ ➜ ម្រាមដៃញ័រឡើងចុះតិចៗពេលបត់ទិស ➜ របាមិនលេចៗបាត់ៗ · រមូរឡើងពិត ➜ បង្ហាញ', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                let y = 600, top = 1000;
                const move = async (dy: number) => { y += dy; top -= dy; touchAt(list, 'touchmove', y); await scrollTo(list, top); };
                touchAt(list, 'touchstart', y);
                for (let i = 0; i < 5; i++) await move(-20);
                expect(uiState.chromeHidden).toBe(true);
                const seen: number[] = [];
                for (const dy of [8, -8, 10, -10, 8, -8]) { await move(dy); seen.push(uiState.chromeTrackShift); }
                expect(seen).toEqual([-1, -1, -1, -1, -1, -1]);
                expect(uiState.chromeHidden).toBe(true);
                for (let i = 0; i < 6; i++) await move(20);
                touchAt(list, 'touchend', null);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('រមូរតិចជាង CHROME_TRACK_MIN_PX ➜ ត្រឡប់ទៅដដែល', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                await fingerDrag(list, [1000 + CHROME_TRACK_MIN_PX - 2], 600, -(CHROME_TRACK_MIN_PX - 2));
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeTrackShift).toBe(-1);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('⛔ touchend មិនមកដល់ (ជួរដែលម្រាមដៃប៉ះត្រូវដកចេញពី DOM) ➜ ក្រោយ CHROME_TOUCH_STALE_MS របានៅតែចូល មិនជាប់ពាក់កណ្តាល', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                touchAt(list, 'touchstart', 600);
                touchAt(list, 'touchmove', 580);
                await scrollTo(list, 1020);
                expect(uiState.chromeTrackShift).toBe(20);
                await wait(CHROME_TOUCH_STALE_MS + CHROME_TRACK_SETTLE_MS * 2 + 60);
                expect(uiState.chromeTrackShift).toBe(-1);
                expect(uiState.chromeHidden).toBe(true);
                touchAt(list, 'touchend', null);
            });
        });

        it('⛔ អូសឡើងចុះញាប់ៗ (វីដេអូម្ចាស់ IMG_822) ៖ អូសម្រាមដៃចុះ ➜ touch event លែងមកដល់ `document` ➜ flick ឡើង (បញ្ជីរមូរចុះ) ➜ លាក់ ⛔ ទិសម្រាមដៃចាស់មិនបិទ', async () => {
            await asIOS(async () => {
                await settle(list, 1200);
                let y = 300;
                touchAt(list, 'touchstart', y);
                for (const top of [1160, 1120, 1080, 1040]) {
                    y += 40;
                    touchAt(list, 'touchmove', y);
                    await scrollTo(list, top);
                }
                expect(uiState.chromeHidden).toBe(false);
                await scrollTo(list, 1020);
                await wait(CHROME_FINGER_FRESH_MS + 20);
                const shifts: number[] = [];
                for (const top of [1070, 1130, 1200, 1270]) {
                    await scrollTo(list, top);
                    shifts.push(uiState.chromeTrackShift);
                }
                expect(uiState.chromeHidden).toBe(true);
                expect(shifts[0]).toBeGreaterThan(0);
                touchAt(list, 'touchend', null);
            });
        });

        it('⛔ flick ពេលបញ្ជីកំពុង momentum (កំណត់ត្រា iPhone ម្ចាស់ A691) ៖ iOS មិនផ្ញើ touch event ➜ ផុត CHROME_SCROLL_INTENT_MS ➜ ការរមូរជាប់គ្នាក្នុង CHROME_TRACK_CHAIN_MS នៅរាប់ ➜ បត់ទិសបង្ហាញ · បត់ម្តងទៀតលាក់', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                await fingerDrag(list, [1040, 1080, 1120, 1160, 1200], 600, -40);
                expect(uiState.chromeHidden).toBe(true);
                let top = 1200;
                const until = performance.now() + CHROME_SCROLL_INTENT_MS + 200;
                while (performance.now() < until) {
                    top += 10;
                    await scrollTo(list, top);
                }
                expect(uiState.chromeHidden).toBe(true);
                for (let i = 0; i < 6; i++) {
                    top -= 40;
                    await scrollTo(list, top);
                }
                expect(uiState.chromeHidden).toBe(false);
                for (let i = 0; i < 6; i++) {
                    top += 40;
                    await scrollTo(list, top);
                }
                expect(uiState.chromeHidden).toBe(true);
            });
        }, 20000);

        it('⛔ ការរមូរដាច់ពីការរមូររបស់អ្នកប្រើលើស CHROME_TRACK_CHAIN_MS ហើយផុត CHROME_SCROLL_INTENT_MS ➜ មិនរាប់ ➜ របានៅដដែល', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                await fingerDrag(list, [1040, 1080, 1120, 1160, 1200], 600, -40);
                expect(uiState.chromeHidden).toBe(true);
                await wait(Math.max(CHROME_SCROLL_INTENT_MS, CHROME_TRACK_CHAIN_MS) + 40);
                for (const next of [1160, 1120, 1080, 1040]) await scrollTo(list, next);
                expect(uiState.chromeHidden).toBe(true);
                expect(uiState.chromeTrackShift).toBe(-1);
            });
        }, 20000);

        it('កំពុងរំកិល ➜ ម្រាមដៃនៅលើអេក្រង់ ➜ មិនទាន់ចូល · `showAppChrome()` ពីកន្លែងផ្សេង ➜ បញ្ចប់ការរំកិល', async () => {
            await asIOS(async () => {
                await settle(list, 1500);
                await hideBar();
                touchAt(list, 'touchstart', 400);
                touchAt(list, 'touchmove', 430);
                await scrollTo(list, 1470);
                expect(uiState.chromeTrackShift).toBe(32);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeTrackShift).toBe(32);
                uiState.chromeHidden = false;
                uiState.flush();
                await wait(10);
                expect(uiState.chromeTrackShift).toBe(-1);
                touchAt(list, 'touchend', null);
            });
        });

        it('⛔ ដល់ចុងបញ្ជីក៏លាក់ (ម្ចាស់គម្រោង ៖ «scroll ដល់ចុងក្រោយក៏នៅតែមិនលាក់») ៖ WebKit មិនផ្ញើទិសម្រាមដៃ · ជិតចុង ➜ លាក់ ➜ padding ៣៦px ធ្លាក់ ➜ scrollTop clamp ថយ ➜ របានៅលាក់', async () => {
            await asIOS(async () => {
                const end = iosListScroller(pagesEl, 36);
                const table = end.el;
                const max = 8000 + 36 - 600;
                try {
                    await settle(table, max - 90);
                    blindTouch(table, 'touchstart', true);
                    for (const top of [max - 60, max - 30, max]) {
                        blindTouch(table, 'touchmove', true);
                        await scrollTo(table, top);
                    }
                    blindTouch(table, 'touchend', false);
                    await wait(CHROME_TRACK_SETTLE_MS * 2 + 100);
                    expect(end.clamps()).toBe(1);
                    expect(table.scrollTop).toBe(max - 36);
                    expect(uiState.chromeTrackShift).toBe(-1);
                    expect(uiState.chromeHidden).toBe(true);
                } finally { end.remove(); }
            });
        });

        it('⛔ ម្រាមដៃរអិលត្រឡប់ពេលលើក (≥ FINGER_DIRECTION_SLOP_PX) ➜ momentum រមូរចុះបន្ត ➜ លាក់ (ទិសម្រាមដៃមិនបិទ momentum)', async () => {
            await asIOS(async () => {
                await settle(list, 1000);
                touchAt(list, 'touchstart', 600);
                touchAt(list, 'touchmove', 592);
                await scrollTo(list, 1008);
                touchAt(list, 'touchmove', 600);
                await scrollTo(list, 1000);
                touchAt(list, 'touchend', null);
                for (const top of [1100, 1200, 1300, 1400]) await scrollTo(list, top);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeTrackShift).toBe(-1);
                expect(uiState.chromeHidden).toBe(true);
            });
        });

        it('⛔ ការរមូរដោយកូដ (`setElementScrollTop` ៖ ឧ. ពង្រីកកាតប្រវត្តិដាក់ `#appPages` ទៅ ០) ពេលម្រាមដៃនៅលើ ហើយ App មិនដឹងទិស ➜ មិនរាប់ ➜ របានៅលាក់', async () => {
            await asIOS(async () => {
                const outer = fakeScroller(pagesEl);
                try {
                    await settle(outer, 300);
                    await settle(list, 2000);
                    await hideBar();
                    blindTouch(list, 'touchstart', true);
                    blindTouch(list, 'touchmove', true);
                    setElementScrollTop(outer, 0);
                    outer.dispatchEvent(new Event('scroll'));
                    await wait(40);
                    blindTouch(list, 'touchend', false);
                    await wait(CHROME_TRACK_SETTLE_MS + 60);
                    expect(uiState.chromeTrackShift).toBe(-1);
                    expect(uiState.chromeHidden).toBe(true);
                } finally { outer.remove(); }
            });
        });

        it('⛔ របាលាក់ · បញ្ជីនៅកំពូល ➜ រមូរចុះក្នុង TOP_ZONE ➜ របាមិនលោតចេញមកហើយបាត់វិញ (កំពូលបង្ហាញតែពេលរមូរឡើងមកដល់)', async () => {
            await asIOS(async () => {
                await settle(list, 0);
                await hideBar();
                const flips = countFlips();
                const shifts: number[] = [];
                let y = 600;
                touchAt(list, 'touchstart', y);
                for (const top of [10, 25, 40, 55, 70, 90, 120, 160]) {
                    y -= 15;
                    touchAt(list, 'touchmove', y);
                    await scrollTo(list, top);
                    shifts.push(uiState.chromeTrackShift);
                }
                touchAt(list, 'touchend', null);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                flips.off();
                expect(shifts).toEqual([-1, -1, -1, -1, -1, -1, -1, -1]);
                expect(flips.get()).toBe(0);
                expect(uiState.chromeHidden).toBe(true);
                await fingerDrag(list, [120, 60, 30], 400, 20);
                await wait(CHROME_TRACK_SETTLE_MS + 60);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('⛔ ទាញម្រាមដៃចុះនៅកំពូល ៖ ទីតាំងដែលចាំបានចាស់ (ទទឹង ≥ 992 មិនវាស់ scroll) មិនរារាំង ➜ វាស់ទីតាំងពិតពេលទាញ', async () => {
            await asIOS(async () => {
                const outer = fakeScroller(pagesEl);
                const inner = fakeScroller(outer);
                try {
                    await settle(outer, 300);
                    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
                    await scrollTo(outer, 0);
                    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 412 });
                    await hideBar();
                    touchAt(inner, 'touchstart', 300);
                    for (const y of [300 + FINGER_DIRECTION_SLOP_PX, 320, 340, 370]) touchAt(inner, 'touchmove', y);
                    touchAt(inner, 'touchend', null);
                    uiState.flush();
                    expect(outer.scrollTop).toBe(0);
                    expect(uiState.chromeHidden).toBe(false);
                    await hideBar();
                    outer.scrollTop = 200;
                    touchAt(inner, 'touchstart', 300);
                    for (const y of [300 + FINGER_DIRECTION_SLOP_PX, 320, 340, 370]) touchAt(inner, 'touchmove', y);
                    touchAt(inner, 'touchend', null);
                    uiState.flush();
                    expect(uiState.chromeHidden).toBe(true);
                } finally {
                    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 412 });
                    outer.remove();
                }
            });
        });

        it('Android ៖ មិនរំកិលតាម px (`chromeTrackShift` នៅ −1)', async () => {
            expect(chromeTracksScroll()).toBe(false);
            await settle(list, 1000);
            await fingerDrag(list, [1020], 600, -20);
            expect(uiState.chromeTrackShift).toBe(-1);
        });
    });
});
