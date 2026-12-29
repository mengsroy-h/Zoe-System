/**
 * ⛔ ម៉ឺនុយ … ⋮ ពេល keyboard បិទ (របាយការណ៍ម្ចាស់គម្រោង APK ៖ «ពេលកំពុងឈលើស្វែងរកលេខ ចុច ... ទៅវាគ្រាន់តែ glitch menu មកបន្តិច
 *    ហើយតារាងធ្លាក់មកធម្មតា មិនបើក menu ទេ»)
 *    ប្រអប់ស្វែងរកមាន focus ➜ ចុច … ➜ blur ➜ keyboard បិទ ➜ WebView Android ពង្រីក `innerHeight` ➜ `window` `resize` · `visualViewport`
 *    `resize` ➜ `settleDocumentScroll()` រមូរ document ទៅ ០ ➜ មុននេះ resize ណាមួយ និង scroll document ណាមួយបិទម៉ឺនុយភ្លាម ក្រោយវាបើក។
 *    ឥឡូវ ៖ resize ដែលទទឹងដដែល ឬ scroll document ក្នុង MORE_MENU_FOLLOW_MAX_MS ក្រោយបើក ហើយគ្មាន input ថ្មី ➜ ម៉ឺនុយនៅបើក
 *    (`followMoreMenuAnchor()` រក្សាវានៅជាប់ប៊ូតុង) · ទទឹងប្តូរ (បង្វិលអេក្រង់) · input ថ្មី · ហួសពេល ➜ បិទដូចមុន។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { uiState } from '../../../../ZoeW/src/core/state';
import * as layers from '../../../../ZoeW/src/app/lifecycle/layers';
import { MORE_MENU_FOLLOW_MAX_MS, closeGlobalMoreMenu, showGlobalMoreMenu } from '../../../../ZoeW/src/features/more-menu';

const setWidth = (w: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
const setHeight = (h: number) => Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });

function openOnRowButton() {
    const table = document.createElement('div');
    const rowBtn = document.createElement('button');
    table.appendChild(rowBtn);
    document.body.appendChild(table);
    layers.noteMoreMenuInput({ type: 'pointerdown', target: rowBtn } as unknown as Event);
    showGlobalMoreMenu(rowBtn, null, []);
    return { table, rowBtn };
}

describe('ម៉ឺនុយ … ⋮ ↔ keyboard បិទ (APK)', () => {
    beforeEach(() => { setWidth(393); setHeight(420); });
    afterEach(() => { closeGlobalMoreMenu(); uiState.dataPanelSearchFocus = false; uiState.flush(); document.body.innerHTML = ''; });

    it('⛔ resize ទទឹងដដែល (keyboard បិទ) ក្រោយបើក ➜ ម៉ឺនុយនៅបើក', () => {
        openOnRowButton();
        expect(typeof layers.dismissGlobalMoreMenuOnResize).toBe('function');
        layers.dismissGlobalMoreMenuOnResize();
        expect(uiState.moreMenuOpen).toBe(true);
    });

    it('⛔ document រមូរទៅ ០ (settleDocumentScroll ក្រោយ keyboard បិទ) ➜ ម៉ឺនុយនៅបើក', () => {
        openOnRowButton();
        expect(layers.moreMenuScrollDismisses(document)).toBe(false);
    });

    it('ទិសផ្ទុយ ៖ ទទឹងប្តូរ (បង្វិលអេក្រង់) ➜ បិទ', () => {
        openOnRowButton();
        setWidth(852);
        expect(layers.moreMenuResizeDismisses()).toBe(true);
        layers.dismissGlobalMoreMenuOnResize();
        expect(uiState.moreMenuOpen).toBe(false);
    });

    it('ទិសផ្ទុយ ៖ input ថ្មីក្រោយបើក ➜ resize និង scroll document បិទ', () => {
        const { table } = openOnRowButton();
        layers.noteMoreMenuInput({ type: 'pointerdown', target: table } as unknown as Event);
        expect(layers.moreMenuResizeDismisses()).toBe(true);
        expect(layers.moreMenuScrollDismisses(document)).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ ហួស MORE_MENU_FOLLOW_MAX_MS ➜ resize និង scroll document បិទ', async () => {
        const now = performance.now();
        openOnRowButton();
        const real = performance.now.bind(performance);
        performance.now = () => now + MORE_MENU_FOLLOW_MAX_MS + 50;
        try {
            expect(layers.moreMenuResizeDismisses()).toBe(true);
            expect(layers.moreMenuScrollDismisses(document)).toBe(true);
        } finally {
            performance.now = real;
        }
    });

    it('ទិសផ្ទុយ ៖ ធាតុដែលផ្ទុកប៊ូតុងរមូរ ហើយអេក្រង់មិនប្តូរកម្ពស់ (momentum · ប៊ូតុងរំកិល) ➜ បិទដដែល', () => {
        const { table } = openOnRowButton();
        expect(layers.moreMenuScrollDismisses(table)).toBe(true);
    });

    it('⛔ keyboard បិទ ➜ កម្ពស់អេក្រង់កើន ➜ ធាតុដែលផ្ទុកប៊ូតុង (តារាង · ទំព័រ) ត្រូវ browser ទាញ scrollTop មកវិញ ➜ ម៉ឺនុយនៅបើក', () => {
        const { table } = openOnRowButton();
        setHeight(760);
        expect(layers.moreMenuScrollDismisses(table)).toBe(false);
        layers.noteMoreMenuInput({ type: 'pointerdown', target: table } as unknown as Event);
        expect(layers.moreMenuScrollDismisses(table)).toBe(true);
    });

    it('⛔ iPhone ៖ keyboard បិទ ➜ កម្ពស់ទំព័រដដែល តែផ្នែកមើលឃើញ (visualViewport) កើន ➜ ម៉ឺនុយនៅបើក', () => {
        const visual = Object.getOwnPropertyDescriptor(window, 'visualViewport');
        const see = (height: number) => Object.defineProperty(window, 'visualViewport', { configurable: true, value: { height } });
        try {
            see(420);
            const { table } = openOnRowButton();
            expect(layers.moreMenuScrollDismisses(table), 'អេក្រង់ដដែល').toBe(true);
            see(760);
            expect(layers.moreMenuScrollDismisses(table)).toBe(false);
        } finally {
            if (visual) Object.defineProperty(window, 'visualViewport', visual); else delete (window as any).visualViewport;
        }
    });

    it('⛔ ប្រអប់ស្វែងរកទទេទាញចុះក្រោយចុច ខណៈកម្ពស់អេក្រង់ដដែល (iPhone · iPad ភ្ជាប់ម៉ាស៊ីនស្កេន ➜ គ្មាន keyboard លើអេក្រង់) ➜ ទំព័រដែលផ្ទុកប៊ូតុងរមូរ ➜ ម៉ឺនុយនៅបើក · input ថ្មី ➜ បិទ', () => {
        uiState.dataPanelSearchFocus = true;
        const { table } = openOnRowButton();
        expect(layers.moreMenuScrollDismisses(table)).toBe(true);
        uiState.dataPanelSearchFocus = false;
        expect(layers.moreMenuScrollDismisses(table)).toBe(false);
        layers.noteMoreMenuInput({ type: 'pointerdown', target: table } as unknown as Event);
        expect(layers.moreMenuScrollDismisses(table)).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ កម្ពស់ប្តូរ តែហួស MORE_MENU_FOLLOW_MAX_MS ➜ ធាតុដែលផ្ទុកប៊ូតុងរមូរ ➜ បិទ', () => {
        const now = performance.now();
        const { table } = openOnRowButton();
        setHeight(760);
        const real = performance.now.bind(performance);
        performance.now = () => now + MORE_MENU_FOLLOW_MAX_MS + 50;
        try {
            expect(layers.moreMenuScrollDismisses(table)).toBe(true);
        } finally {
            performance.now = real;
        }
    });

    it('⛔ ខ្សែភ្ជាប់ ៖ boot ចង dismissGlobalMoreMenuOnResize លើ window resize (មិនមែន closeGlobalMoreMenu ផ្ទាល់)', () => {
        const boot = readFileSync(path.join(__dirname, '../../../../ZoeW', 'src', 'app', 'lifecycle', 'boot.ts'), 'utf8');
        expect(boot).toMatch(/listen\(window, 'resize', dismissGlobalMoreMenuOnResize\)/);
        expect(boot).not.toMatch(/'resize', closeGlobalMoreMenu\)/);
    });
});
