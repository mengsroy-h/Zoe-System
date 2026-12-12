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
 * ⛔ iPhone App លើ Home Screen (សំណើម្ចាស់គម្រោង ៖ «ធ្វើអោយពេល អូសម្រាមដៃឡើង លាក់ ម្រាប់ដៃចុះ បង្ហាញ ដូច android មក លាក់បង្ហាញដោយពេល
 *    ពេលខ្លះមិនលាក់សោះហ្មង») ៖ `chromeFollowsFinger()` ➜ ម្រាមដៃខ្លួនឯងសម្រេច ៖ អូសឡើង ≥ HIDE_AFTER ➜ លាក់ · អូសចុះ ≥ SHOW_AFTER ➜ លេច ·
 *    scroll ពេលប៉ះ/momentum មិនរាប់ ➜ (ក) អូសឡើងលើកន្លែងរមូរមិនបាន (កាតបង្រួម/ពង្រីក) ក៏លាក់ (ខ) ចន្លោះកំពូល ៥៦px មិនបង្ហាញវិញ ·
 *    អូសចំហៀង · ម្រាមដៃពីរ · ក្នុង modal/drawer · លើរបាខ្លួនឯង ➜ មិនប្តូរ · Android មិនប្តូរ។
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { uiState } from '../../../../ZoeW/src/core/state';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { CHROME_FLIP_SETTLE_MS, CHROME_SCROLL_INTENT_MS, FINGER_DIRECTION_SLOP_PX, chromeFollowsFinger, setupChromeAutoHide } from '../../../../ZoeW/src/app/behaviors/chrome-autohide';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

function touchAt(el: HTMLElement, type: string, y: number | null) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: y === null ? [] : [{ clientY: y }] });
    el.dispatchEvent(event);
}

function touchXY(el: HTMLElement, type: string, x: number, y: number) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: [{ clientX: x, clientY: y }] });
    el.dispatchEvent(event);
}

async function fingerOnly(el: HTMLElement, ys: number[], xs: number[] = []) {
    touchXY(el, 'touchstart', xs[0] ?? 200, ys[0]);
    for (let i = 1; i < ys.length; i++) {
        touchXY(el, 'touchmove', xs[i] ?? 200, ys[i]);
        await wait(16);
    }
    touchAt(el, 'touchend', null);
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

    it('⛔ iOS ៖ អូសម្រាមដៃឡើង ➜ លាក់ · ក្រោយលើកម្រាមដៃ កម្មវិធីដាក់ scroller ខាងក្រៅទៅកំពូល (កាតប្រវត្តិពង្រីក) ➜ របានៅលាក់', async () => {
        const outer = fakeScroller(pagesEl);
        await settle(outer, 200);
        await fingerDrag(outer, [260, 320, 380]);
        expect(uiState.chromeHidden).toBe(true);
        await wait(CHROME_FLIP_SETTLE_MS + 20);
        await scrollTo(outer, 0);
        expect(uiState.chromeHidden).toBe(true);
        outer.remove();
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
        const table = fakeScroller(main);
        table.className = 'table-responsive';
        table.style.paddingBottom = '48px';
        const max = 8000 - 600;
        document.documentElement.classList.add('ios-standalone');
        try {
            await settle(table, max - 150);
            let y = 600;
            touchAt(table, 'touchstart', y);
            for (const top of [max - 130, max - 110, max - 90, max - 70]) {
                y -= 30;
                touchAt(table, 'touchmove', y);
                await scrollTo(table, top);
            }
            touchAt(table, 'touchend', null);
            expect(uiState.chromeHidden).toBe(true);
            await scrollTo(table, max - 70 - 22);
            await wait(CHROME_FLIP_SETTLE_MS + 20);
            await scrollTo(table, max - 70 - 48);
            expect(uiState.chromeHidden).toBe(true);
        } finally {
            document.documentElement.classList.remove('ios-standalone');
            main.remove();
        }
    }, 20000);

    describe('iPhone ៖ របាតាមម្រាមដៃផ្ទាល់', () => {
        let card: HTMLElement;
        beforeAll(() => {
            card = document.createElement('div');
            pagesEl.appendChild(card);
        });
        const asIOS = async (run: () => Promise<void>) => {
            document.documentElement.classList.add('ios-standalone');
            try { await run(); } finally { document.documentElement.classList.remove('ios-standalone'); }
        };

        it('⛔ អូសម្រាមដៃឡើងលើកន្លែងរមូរមិនបាន ➜ លាក់ · អូសចុះ ➜ លេច', async () => {
            await asIOS(async () => {
                expect(chromeFollowsFinger()).toBe(true);
                await settle(list, 0);
                await fingerOnly(card, [600, 590, 570, 550]);
                expect(uiState.chromeHidden).toBe(true);
                await wait(CHROME_FLIP_SETTLE_MS + 20);
                await fingerOnly(card, [400, 410, 430, 460]);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('⛔ អូសឡើងពីកំពូលបញ្ជី (scroll ក្នុង ៥៦px) ➜ លាក់ ហើយនៅលាក់', async () => {
            await asIOS(async () => {
                await settle(list, 0);
                await fingerDrag(list, [10, 20, 35, 50, 55], 600, -12);
                expect(uiState.chromeHidden).toBe(true);
                await scrollTo(list, 54);
                await scrollTo(list, 40);
                expect(uiState.chromeHidden).toBe(true);
            });
        });

        it('⛔ ពាក់កណ្តាលបញ្ជី ៖ អូសចុះ ៣០px ➜ នៅលាក់ · ៦០px ➜ លេច (scroll ថយ momentum មិនប្តូរ)', async () => {
            await asIOS(async () => {
                await settle(list, 3000);
                await hideBar();
                await fingerDrag(list, [2990, 2975, 2970], 400, 10);
                expect(uiState.chromeHidden).toBe(true);
                await wait(CHROME_FLIP_SETTLE_MS + 20);
                await fingerDrag(list, [2950, 2930, 2900, 2880, 2860, 2840], 400, 12);
                expect(uiState.chromeHidden).toBe(false);
                await scrollTo(list, 2700);
                await scrollTo(list, 2500);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('អូសចំហៀង · ក្នុង modal · ម្រាមដៃពីរ ➜ មិនប្តូរ', async () => {
            await asIOS(async () => {
                await settle(list, 0);
                await fingerOnly(card, [600, 595, 590, 580], [200, 240, 280, 320]);
                expect(uiState.chromeHidden).toBe(false);
                const modal = document.createElement('div');
                modal.className = 'modal';
                const inner = document.createElement('div');
                modal.appendChild(inner);
                document.body.appendChild(modal);
                await fingerOnly(inner, [600, 590, 560, 520]);
                expect(uiState.chromeHidden).toBe(false);
                modal.remove();
                const two = new Event('touchstart', { bubbles: true });
                Object.defineProperty(two, 'touches', { value: [{ clientX: 100, clientY: 600 }, { clientX: 300, clientY: 600 }] });
                card.dispatchEvent(two);
                for (const y of [590, 560, 520]) touchXY(card, 'touchmove', 100, y);
                touchAt(card, 'touchend', null);
                expect(uiState.chromeHidden).toBe(false);
            });
        });

        it('Android ៖ អូសឡើងដោយគ្មាន scroll ➜ របានៅដដែល', async () => {
            expect(chromeFollowsFinger()).toBe(false);
            await settle(list, 0);
            await fingerOnly(card, [600, 590, 570, 550, 520]);
            expect(uiState.chromeHidden).toBe(false);
        });
    });
});
