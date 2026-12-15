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
