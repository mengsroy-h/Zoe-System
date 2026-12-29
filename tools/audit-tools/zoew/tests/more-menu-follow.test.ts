/**
 * ⛔ ម៉ឺនុយ ⋮ · … តាមប៊ូតុង (របាយការណ៍ម្ចាស់គម្រោង ៖ «ពេលកំពុងស្វែងរកលេខទូរស័ព្ទ ពេលចុច ចុច3 ... … លោតខុសទីតាំង»)
 *    ប្រអប់ស្វែងរកទទេ ➜ ចុចប៊ូតុង ➜ blur ➜ ១៥០ms ក្រោយ (`phoneSearchBlurred()`) ប្រអប់ស្វែងរកទាញចុះ ➜ glide ➜ ប៊ូតុងរំកិល។ ទូរស័ព្ទយឺត ៖
 *    React គូរបញ្ជីឡើងវិញ (តម្រងលេខបាត់) ➜ glide រង់ចាំស៊ុមរលូន ≤ PANEL_GLIDE_HOLD_MAX_MS ➜ ចលនាចាប់ផ្តើមយឺត · iOS ៖ ការកែ resnap
 *    ម្តងទៀតក្រោយ IOS_SEARCH_PULLDOWN_SETTLE_MS ➜ ម៉ឺនុយត្រូវនៅតាមប៊ូតុងរហូតចលនាទាំងនេះចប់ (ការវាស់ក្នុង browser ៖ `history-menu-dismiss-test`)។
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { uiState } from '../../../../ZoeW/src/core/state';
import { IOS_SEARCH_PULLDOWN_SETTLE_MS } from '../../../../ZoeW/src/app/behaviors/ios-viewport';
import { PANEL_GLIDE_HOLD_MAX_MS, PANEL_SEARCH_GLIDE_MS } from '../../../../ZoeW/src/app/behaviors/panel-motion';
import { closeGlobalMoreMenu, moreMenuPlacement, showGlobalMoreMenu } from '../../../../ZoeW/src/features/more-menu';

const BLUR_PULLDOWN_MS = 150;
const SLOW_RENDER_MS = 300;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function glide(t: number, start: number, from: number, to: number) {
    if (t <= start) return from;
    const k = Math.min(1, (t - start) / PANEL_SEARCH_GLIDE_MS);
    return from + (to - from) * k;
}

function movingButton(yAt: (t: number) => number) {
    const btn = document.createElement('button');
    const t0 = performance.now();
    btn.getBoundingClientRect = () => {
        const top = yAt(performance.now() - t0);
        return { top, bottom: top + 32, left: 340, right: 372, width: 32, height: 32, x: 340, y: top, toJSON() { return this; } } as DOMRect;
    };
    document.body.appendChild(btn);
    return btn;
}

const menuSize = { width: 200, height: 160 };
const rectAt = (top: number) => ({ top, bottom: top + 32, left: 340, right: 372, width: 32, height: 32 });

describe('ម៉ឺនុយ ⋮ · … តាមប៊ូតុងពេល layout រំកិលវា', () => {
    beforeAll(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 760 });
        const menu = document.createElement('div');
        Object.defineProperty(menu, 'offsetWidth', { configurable: true, get: () => menuSize.width });
        Object.defineProperty(menu, 'offsetHeight', { configurable: true, get: () => menuSize.height });
        document.body.appendChild(menu);
        refTo('globalMoreMenu')(menu);
    });

    afterEach(() => { closeGlobalMoreMenu(); uiState.flush(); });

    it('⛔ ទូរស័ព្ទយឺត ៖ ប្រអប់ស្វែងរកទាញចុះក្រោយ React គូរ និង glide រង់ចាំ ➜ ម៉ឺនុយនៅជាប់ប៊ូតុង', async () => {
        const start = BLUR_PULLDOWN_MS + SLOW_RENDER_MS + PANEL_GLIDE_HOLD_MAX_MS;
        const btn = movingButton((t) => glide(t, start, 520, 228));
        showGlobalMoreMenu(btn, null, []);
        expect(uiState.moreMenuPosition).toEqual(moreMenuPlacement(rectAt(520), menuSize));
        await wait(start + PANEL_SEARCH_GLIDE_MS + 200);
        expect(uiState.moreMenuOpen).toBe(true);
        expect(uiState.moreMenuPosition).toEqual(moreMenuPlacement(rectAt(228), menuSize));
        btn.remove();
    }, 10000);

    it('⛔ iOS ៖ ការកែ resnap ម្តងទៀតក្រោយ IOS_SEARCH_PULLDOWN_SETTLE_MS ➜ ម៉ឺនុយនៅតាមប៊ូតុង', async () => {
        const correction = BLUR_PULLDOWN_MS + IOS_SEARCH_PULLDOWN_SETTLE_MS;
        const btn = movingButton((t) => glide(t, correction, glide(t, BLUR_PULLDOWN_MS, 520, 228), 180));
        showGlobalMoreMenu(btn, null, []);
        await wait(correction + PANEL_SEARCH_GLIDE_MS + 200);
        expect(uiState.moreMenuPosition).toEqual(moreMenuPlacement(rectAt(180), menuSize));
        btn.remove();
    }, 10000);

    it('បិទម៉ឺនុយ ➜ ឈប់តាមប៊ូតុង · ម៉ឺនុយថ្មីតាមប៊ូតុងថ្មីតែប៉ុណ្ណោះ', async () => {
        const first = movingButton((t) => glide(t, 100, 520, 300));
        showGlobalMoreMenu(first, null, []);
        closeGlobalMoreMenu();
        await wait(100 + PANEL_SEARCH_GLIDE_MS + 100);
        expect(uiState.moreMenuPosition).toEqual(moreMenuPlacement(rectAt(520), menuSize));
        const still = movingButton(() => 400);
        const moving = movingButton((t) => glide(t, 50, 600, 300));
        showGlobalMoreMenu(moving, null, []);
        showGlobalMoreMenu(still, null, []);
        await wait(50 + PANEL_SEARCH_GLIDE_MS + 100);
        expect(uiState.moreMenuPosition).toEqual(moreMenuPlacement(rectAt(400), menuSize));
        first.remove(); still.remove(); moving.remove();
    }, 10000);
});
