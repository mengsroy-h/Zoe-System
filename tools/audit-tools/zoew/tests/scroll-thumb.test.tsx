/**
 * ⛔ Scrollbar លើ APK Android ៖ ខ្សែស្តើង ៣px លេចពេលរមូរបញ្ឈរ · បាត់ក្រោយស្ងៀម ·
 *    `pointer-events: none` · មិនប្តូរ layout · មិនជាន់របា Tab/navbar (លើកលែងក្នុង modal/drawer) ·
 *    ⛔ web/PWA រួម iPhone ប្រើខ្សែប្រព័ន្ធ (គ្មាន listener · គ្មានធាតុរបស់ App)។
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { scrollThumbState, uiState } from '../../../../ZoeW/src/core/state';
import {
    SCROLL_THUMB_IDLE_MS, SCROLL_THUMB_MIN_PX, scrollThumbBand, scrollThumbGeometry, setupScrollThumb
} from '../../../../ZoeW/src/app/behaviors/scroll-thumb';
import { ScrollThumb } from '../../../../ZoeW/src/app/components/shell/ScrollThumb';
import { mount, step, unmount } from './native/react-harness';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeScroller(opts: { scrollHeight: number; clientHeight: number; top: number; rect: { top: number; bottom: number; right: number } }, parent?: HTMLElement) {
    const el = document.createElement('div');
    el.style.overflowY = 'auto';
    let top = opts.top;
    Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => opts.scrollHeight });
    Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => opts.clientHeight });
    Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = v; } });
    el.getBoundingClientRect = () => ({ top: opts.rect.top, bottom: opts.rect.bottom, right: opts.rect.right, left: 0, width: opts.rect.right, height: opts.rect.bottom - opts.rect.top, x: 0, y: opts.rect.top, toJSON() {} }) as DOMRect;
    (parent || document.body).appendChild(el);
    return el;
}

async function scrollTo(el: HTMLElement, top: number) {
    el.scrollTop = top;
    el.dispatchEvent(new Event('scroll'));
    await wait(40);
    step(() => {});
}

describe('ខ្សែ scrollbar ស្តើង (APK Android)', () => {
    it('ធរណីមាត្រ ៖ កម្ពស់សមាមាត្រ · អប្បបរមា ២៤px · ចុង/ដើម · មិនរមូរ ➜ គ្មាន', () => {
        const rect = { top: 100, bottom: 300, right: 380 };
        const band = scrollThumbBand(rect, 800, false, 60, 50)!;
        expect(band).toEqual({ top: 102, bottom: 298 });
        expect(scrollThumbGeometry(rect, band, 400, 1000, 200)).toEqual({ x: 375, y: 181, h: 39 });
        expect(scrollThumbGeometry(rect, band, 0, 1000, 200)!.y).toBe(102);
        expect(scrollThumbGeometry(rect, band, 800, 1000, 200)!.y).toBe(298 - 39);
        expect(scrollThumbGeometry(rect, band, 0, 100000, 200)!.h).toBe(SCROLL_THUMB_MIN_PX);
        expect(scrollThumbGeometry(rect, band, 0, 200, 200)).toBe(null);
        expect(scrollThumbGeometry(rect, null, 0, 1000, 200)).toBe(null);
    });

    // ⛔ របាយការណ៍ម្ចាស់ ៖ «scroll bar ក្នុង modal ដូចអត់ smooth»។ ផ្លូវខ្សែក្នុងផ្ទាំង Sign ខ្លី (ឈប់ខាងលើរបា) ➜ ១ ជំហានរមូរ ៣px
    //    ផ្លាស់ខ្សែ ~០.៥៦ CSS px ➜ បង្គត់ជា px គត់ ➜ ខ្សែលោតម្តង ១px រៀងរាល់ ២ frame (វាស់ ៖ ផ្លាស់ ៧៩ ដងក្នុង ១៣០ ជំហាន)។
    //    pixelRatio ➜ ទីតាំងតាមភីកសែលអេក្រង់ ➜ ផ្លាស់រាល់ជំហាន · pixelRatio ១ (លំនាំដើម) ➜ px គត់ដូចមុន។
    it('⛔ ទីតាំងខ្សែតាមភីកសែលអេក្រង់ (pixelRatio) ➜ ផ្លាស់រាល់ជំហានរមូរ · លំនាំដើម ១ ➜ px គត់ដូចមុន', () => {
        const rect = { top: 360, bottom: 648, right: 360 };
        const band = { top: 362, bottom: 558 };
        const ratio = 2.75;
        const ys: number[] = [];
        for (let top = 0; top <= 60; top += 3) {
            const geo = scrollThumbGeometry(rect, band, top, 1044, 288, ratio)!;
            const ideal = band.top + (band.bottom - band.top - geo.h) * top / (1044 - 288);
            expect(Math.abs(geo.y - ideal)).toBeLessThanOrEqual(0.5 / ratio + 1e-9);
            expect(Math.abs(geo.y * ratio - Math.round(geo.y * ratio))).toBeLessThan(1e-9);
            ys.push(geo.y);
        }
        expect(ys.slice(1).every((y, i) => y > ys[i]), 'ផ្លាស់រាល់ជំហាន ' + JSON.stringify(ys)).toBe(true);
        for (let top = 0; top <= 60; top += 3) {
            const plain = scrollThumbGeometry(rect, band, top, 1044, 288)!;
            expect(plain).toEqual(scrollThumbGeometry(rect, band, top, 1044, 288, 1));
            expect(Number.isInteger(plain.y)).toBe(true);
        }
        for (const bad of [0, -1, NaN, Infinity]) expect(scrollThumbGeometry(rect, band, 30, 1044, 288, bad)).toEqual(scrollThumbGeometry(rect, band, 30, 1044, 288));
    });

    it('មិនជាន់ navbar/របា Tab ៖ ផ្ទាំងរមូរពេញអេក្រង់ ➜ ខ្សែនៅចន្លោះ chrome · ក្នុង modal ➜ ពេញអេក្រង់', () => {
        const full = { top: 0, bottom: 800, right: 390 };
        expect(scrollThumbBand(full, 800, false, 60, 50)).toEqual({ top: 62, bottom: 748 });
        expect(scrollThumbBand(full, 800, true, 60, 50)).toEqual({ top: 2, bottom: 798 });
        expect(scrollThumbBand({ top: 790, bottom: 900, right: 390 }, 800, false, 60, 50)).toBe(null);
    });

    it('CSS ពិត ៖ មិនចាប់ការចុច · ទទឹង ៣px · លាក់លំនាំដើម · មិនមាន animation infinite', () => {
        const css = fs.readFileSync(path.join(__dirname, '../../../../ZoeW', 'src', 'styles', 'react-root.css'), 'utf8');
        const block = (css.match(/\n\.scroll-thumb \{([^}]*)\}/) || [])[1] || '';
        expect(block).toMatch(/pointer-events: none;/);
        expect(block).toMatch(/width: 3px;/);
        expect(block).toMatch(/position: fixed;/);
        expect(block).toMatch(/opacity: 0;/);
        expect(css).not.toMatch(/scroll-thumb[^{]*\{[^}]*infinite/);
    });

    it('⛔ web/PWA Android ៖ មិនដំឡើង · គ្មានធាតុ · ការរមូរមិនប្តូរ state', async () => {
        expect(setupScrollThumb()).toBe(false);
        mount(<ScrollThumb />);
        const el = fakeScroller({ scrollHeight: 1000, clientHeight: 200, top: 0, rect: { top: 100, bottom: 300, right: 380 } });
        await scrollTo(el, 300);
        expect(scrollThumbState.view).toBe(null);
        expect(document.querySelector('.scroll-thumb')).toBe(null);
        unmount();
        el.remove();
    });

    it('iPhone PWA ៖ គ្មានខ្សែជាន់ scrollbar ប្រព័ន្ធ · គ្មាន listener បន្ថែម', async () => {
        Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: true });
        expect(setupScrollThumb()).toBe(false);
        mount(<ScrollThumb />);
        const el = fakeScroller({ scrollHeight: 1000, clientHeight: 200, top: 0, rect: { top: 100, bottom: 300, right: 380 } });
        await scrollTo(el, 300);
        expect(scrollThumbState.view).toBe(null);
        expect(document.querySelector('.scroll-thumb')).toBe(null);
        unmount();
        el.remove();
        delete (window.navigator as any).standalone;
    });

    describe('APK Android (Capacitor)', () => {
        beforeAll(() => {
            (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
            uiState.chromeTopVar = '60px';
            uiState.tabbarHeightVar = '50px';
            uiState.chromeHidden = false;
            uiState.isModalOpen = false;
            expect(setupScrollThumb()).toBe(true);
            mount(<ScrollThumb />);
        });
        afterAll(() => {
            unmount();
            delete (window as any).Capacitor;
        });

        it('រមូរបញ្ឈរ ➜ ខ្សែលេចត្រង់គែមស្តាំ · ស្តើង · មិនចាប់ការចុច', async () => {
            const el = fakeScroller({ scrollHeight: 1000, clientHeight: 200, top: 0, rect: { top: 100, bottom: 300, right: 380 } });
            await scrollTo(el, 400);
            expect(scrollThumbState.view).toEqual({ x: 375, y: 181, h: 39, shown: true, cut: false });
            const thumb = document.querySelector('.scroll-thumb') as HTMLElement;
            expect(thumb).toBeTruthy();
            expect(thumb.className).toBe('scroll-thumb shown');
            expect(thumb.getAttribute('aria-hidden')).toBe('true');
            expect(thumb.style.transform).toBe('translate3d(375px, 181px, 0)');
            expect(thumb.style.height).toBe('39px');
            el.remove();
        });

        it('ស្ងៀម ➜ បាត់វិញ (ធាតុនៅ តែ opacity 0) · រមូរផ្តេកតែប៉ុណ្ណោះ ➜ មិនលេចឡើងវិញ', async () => {
            const el = fakeScroller({ scrollHeight: 1000, clientHeight: 200, top: 0, rect: { top: 100, bottom: 300, right: 380 } });
            await scrollTo(el, 100);
            expect(scrollThumbState.view!.shown).toBe(true);
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            step(() => {});
            expect(scrollThumbState.view!.shown).toBe(false);
            expect((document.querySelector('.scroll-thumb') as HTMLElement).className).toBe('scroll-thumb');
            el.dispatchEvent(new Event('scroll'));
            await wait(40);
            expect(scrollThumbState.view!.shown).toBe(false);
            el.remove();
        });

        it('⛔ ផ្ទាំងរមូរផ្លាស់ទីដោយគ្មានការរមូរ (ប្រអប់ប្រវត្តិធ្លាក់ចុះ) ➜ ខ្សែលាក់ភ្លាម មិននៅទីតាំងចាស់ក្រៅប្រអប់', async () => {
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const rect = { top: 100, bottom: 500, right: 380 };
            const el = fakeScroller({ scrollHeight: 4000, clientHeight: 400, top: 600, rect });
            await scrollTo(el, 0);
            const before = scrollThumbState.view!;
            expect(before.shown).toBe(true);
            expect(before.y).toBe(102);
            expect(window.innerHeight).toBeGreaterThan(760);
            rect.top = 400;
            rect.bottom = 700;
            await wait(60);
            step(() => {});
            expect(scrollThumbState.view!.shown).toBe(false);
            expect((document.querySelector('.scroll-thumb') as HTMLElement).className).toBe('scroll-thumb cut');
            const css = fs.readFileSync(path.join(__dirname, '../../../../ZoeW', 'src', 'styles', 'react-root.css'), 'utf8');
            expect((css.match(/\n\.scroll-thumb\.cut \{([^}]*)\}/) || [])[1] || '').toMatch(/transition: none;/);
            await scrollTo(el, 400);
            expect(scrollThumbState.view!.shown).toBe(true);
            expect((document.querySelector('.scroll-thumb') as HTMLElement).className).toBe('scroll-thumb shown');
            el.remove();
        });

        it('ផ្ទាំងរមូរនៅនឹងកន្លែង ➜ ខ្សែនៅលេចរហូតដល់ស្ងៀម (មិនលាក់មុនពេល)', async () => {
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const el = fakeScroller({ scrollHeight: 4000, clientHeight: 800, top: 600, rect: { top: 300, bottom: 1100, right: 380 } });
            await scrollTo(el, 900);
            await wait(SCROLL_THUMB_IDLE_MS / 2);
            step(() => {});
            expect(scrollThumbState.view!.shown).toBe(true);
            el.remove();
        });

        it('ធាតុមិនរមូរ (មាតិកាខ្លី) ➜ មិនលេច', async () => {
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const before = scrollThumbState.view;
            const el = fakeScroller({ scrollHeight: 200, clientHeight: 200, top: 0, rect: { top: 100, bottom: 300, right: 380 } });
            await scrollTo(el, 0);
            expect(scrollThumbState.view).toBe(before);
            el.remove();
        });

        it('⛔ បញ្ជីក្នុង .page-main រមូរក្រោមរបា Tab (padding-bottom) ➜ ខ្សែឈប់ត្រឹមគែមតារាងដែលមើលឃើញ', async () => {
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const main = document.createElement('div');
            main.className = 'page-main';
            document.body.appendChild(main);
            const rect = { top: 100, bottom: 760, right: 380 };
            const el = fakeScroller({ scrollHeight: 3000, clientHeight: 660, top: 0, rect }, main);
            el.style.paddingBottom = '62px';
            await scrollTo(el, 2340);
            const v = scrollThumbState.view!;
            expect(v.shown).toBe(true);
            expect(window.innerHeight - 50 - 2).toBeGreaterThan(rect.bottom - 62 - 2);
            expect(v.y + v.h).toBe(rect.bottom - 62 - 2);
            await scrollTo(el, 0);
            expect(scrollThumbState.view!.y).toBe(rect.top + 2);
            main.remove();
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const plain = fakeScroller({ scrollHeight: 3000, clientHeight: 660, top: 0, rect });
            plain.style.paddingBottom = '62px';
            await scrollTo(plain, 2340);
            const p = scrollThumbState.view!;
            expect(p.y + p.h).toBe(Math.min(rect.bottom, window.innerHeight - 50) - 2);
            plain.remove();
        });

        it('បញ្ជីក្នុង modal ➜ ខ្សែប្រើកម្ពស់ modal ពេញ (មិនកាត់ដោយ chrome)', async () => {
            const modal = document.createElement('div');
            modal.className = 'modal';
            document.body.appendChild(modal);
            const el = fakeScroller({ scrollHeight: 2000, clientHeight: 760, top: 0, rect: { top: 20, bottom: 780, right: 360 } }, modal);
            await scrollTo(el, 1240);
            const v = scrollThumbState.view!;
            expect(v.shown).toBe(true);
            expect(v.y + v.h).toBe(Math.min(780, window.innerHeight) - 2);
            expect(window.innerHeight - 50).toBeLessThan(Math.min(780, window.innerHeight) - 2);
            modal.remove();
        });

        const modalCard = (rect: { top: number; bottom: number }, modal: HTMLElement) => {
            const card = document.createElement('div');
            card.className = 'modal-content';
            card.style.overflowY = 'auto';
            Object.defineProperty(card, 'clientTop', { configurable: true, get: () => 0 });
            Object.defineProperty(card, 'clientHeight', { configurable: true, get: () => rect.bottom - rect.top });
            card.getBoundingClientRect = () => ({ top: rect.top, bottom: rect.bottom, right: 380, left: 20, width: 360, height: rect.bottom - rect.top, x: 20, y: rect.top, toJSON() {} }) as DOMRect;
            modal.appendChild(card);
            return card;
        };
        const stickyChild = (card: HTMLElement, rect: { top: number; bottom: number }) => {
            const el = document.createElement('div');
            el.style.position = 'sticky';
            el.getBoundingClientRect = () => ({ top: rect.top, bottom: rect.bottom, right: 380, left: 20, width: 360, height: rect.bottom - rect.top, x: 20, y: rect.top, toJSON() {} }) as DOMRect;
            card.appendChild(el);
            return el;
        };

        it('⛔ បញ្ជីក្នុងផ្ទាំង modal ដែលរបាខាងក្រោម sticky គ្រប (ផ្ទាំង Sign) ➜ ខ្សែឈប់ត្រឹមរបា មិនធ្លាក់ចូលរបា ឬផុតប្រអប់', async () => {
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const modal = document.createElement('div');
            modal.className = 'modal';
            document.body.appendChild(modal);
            const card = modalCard({ top: 100, bottom: 700 }, modal);
            stickyChild(card, { top: 100, bottom: 130 });
            const rect = { top: 380, bottom: 740, right: 360 };
            const list = fakeScroller({ scrollHeight: 2000, clientHeight: 360, top: 0, rect }, card);
            stickyChild(card, { top: 560, bottom: 700 });
            expect(window.innerHeight).toBeGreaterThan(rect.bottom);
            await scrollTo(list, 1640);
            const end = scrollThumbState.view!;
            expect(end.shown).toBe(true);
            expect(end.y + end.h).toBe(560 - 2);
            expect(end.x).toBe(360 - 2 - 3);
            await scrollTo(list, 0);
            expect(scrollThumbState.view!.y).toBe(380 + 2);
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            rect.top = 60;
            rect.bottom = 420;
            await scrollTo(list, 10);
            const up = scrollThumbState.view!;
            expect(up.shown).toBe(true);
            expect(up.y).toBeGreaterThanOrEqual(100 + 2);
            await scrollTo(list, 1640);
            expect(scrollThumbState.view!.y + scrollThumbState.view!.h).toBe(420 - 2);
            modal.remove();
        });

        it('⛔ រមូរពេលផ្ទាំងកំពុងលេច (scale របស់ modalPopIn) ➜ របា sticky នៅត្រូវស្គាល់ ហើយខ្សែឈប់ត្រឹមរបា', async () => {
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const modal = document.createElement('div');
            modal.className = 'modal';
            document.body.appendChild(modal);
            const card = modalCard({ top: 106, bottom: 694 }, modal);
            Object.defineProperty(card, 'clientHeight', { configurable: true, get: () => 600 });
            Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => 600 });
            const list = fakeScroller({ scrollHeight: 2000, clientHeight: 360, top: 0, rect: { top: 380, bottom: 740, right: 360 } }, card);
            stickyChild(card, { top: 557, bottom: 694 });
            await scrollTo(list, 1640);
            const end = scrollThumbState.view!;
            expect(end.shown).toBe(true);
            expect(end.y + end.h).toBe(557 - 2);
            modal.remove();
        });

        it('⛔ ក្នុង modal ៖ ខ្សែផ្លាស់រាល់ជំហានរមូរ តាមភីកសែលអេក្រង់ · បញ្ជីក្នុងទំព័រ និង drawer ៖ px គត់ដូចមុន (មិនប៉ះពាល់)', async () => {
            const own = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
            Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 2.75 });
            try {
                const sweep = async (list: HTMLElement) => {
                    const ys: number[] = [];
                    await wait(SCROLL_THUMB_IDLE_MS + 60);
                    for (let top = 3; top <= 60; top += 3) {
                        await scrollTo(list, top);
                        expect(scrollThumbState.view!.shown).toBe(true);
                        ys.push(scrollThumbState.view!.y);
                    }
                    return ys;
                };
                const modal = document.createElement('div');
                modal.className = 'modal';
                document.body.appendChild(modal);
                const card = modalCard({ top: 100, bottom: 700 }, modal);
                const inModal = fakeScroller({ scrollHeight: 1044, clientHeight: 288, top: 0, rect: { top: 360, bottom: 648, right: 360 } }, card);
                stickyChild(card, { top: 560, bottom: 700 });
                const ys = await sweep(inModal);
                expect(ys.slice(1).every((y, i) => y > ys[i]), 'modal ៖ ផ្លាស់រាល់ជំហាន ' + JSON.stringify(ys)).toBe(true);
                expect(ys.some((y) => !Number.isInteger(y))).toBe(true);
                expect(ys.every((y) => Math.abs(y * 2.75 - Math.round(y * 2.75)) < 1e-9)).toBe(true);
                expect((document.querySelector('.scroll-thumb') as HTMLElement).style.transform).toBe('translate3d(355px, ' + ys[ys.length - 1] + 'px, 0)');
                modal.remove();
                const onPage = fakeScroller({ scrollHeight: 1044, clientHeight: 288, top: 0, rect: { top: 360, bottom: 648, right: 360 } });
                const page = await sweep(onPage);
                const band = scrollThumbBand({ top: 360, bottom: 648, right: 360 }, window.innerHeight, false, 60, 50);
                expect(page).toEqual(Array.from({ length: 20 }, (_, i) => scrollThumbGeometry({ top: 360, bottom: 648, right: 360 }, band, 3 * (i + 1), 1044, 288)!.y));
                expect(page.every((y) => Number.isInteger(y)), 'ទំព័រ ៖ px គត់ដូចមុន').toBe(true);
                onPage.remove();
                const drawer = document.createElement('div');
                drawer.className = 'side-drawer';
                document.body.appendChild(drawer);
                const inDrawer = fakeScroller({ scrollHeight: 1044, clientHeight: 288, top: 0, rect: { top: 360, bottom: 648, right: 360 } }, drawer);
                const side = await sweep(inDrawer);
                const sideBand = scrollThumbBand({ top: 360, bottom: 648, right: 360 }, window.innerHeight, true, 60, 50);
                expect(side).toEqual(Array.from({ length: 20 }, (_, i) => scrollThumbGeometry({ top: 360, bottom: 648, right: 360 }, sideBand, 3 * (i + 1), 1044, 288)!.y));
                expect(side.every((y) => Number.isInteger(y)), 'drawer ៖ px គត់ដូចមុន').toBe(true);
                drawer.remove();
            } finally {
                if (own) Object.defineProperty(window, 'devicePixelRatio', own);
                else delete (window as any).devicePixelRatio;
            }
        }, 20000);

        it('⛔ បញ្ជីក្នុង modal ដែលនៅសល់តិចជាង ២៤px មុនរបា sticky ➜ គ្មានខ្សែ (មិនគូរលើរបា)', async () => {
            await wait(SCROLL_THUMB_IDLE_MS + 60);
            const modal = document.createElement('div');
            modal.className = 'modal';
            document.body.appendChild(modal);
            const card = modalCard({ top: 100, bottom: 700 }, modal);
            const before = scrollThumbState.view;
            const list = fakeScroller({ scrollHeight: 2000, clientHeight: 300, top: 0, rect: { top: 540, bottom: 840, right: 360 } }, card);
            stickyChild(card, { top: 560, bottom: 700 });
            await scrollTo(list, 500);
            expect(scrollThumbState.view).toBe(before);
            modal.remove();
        });
    });
});
