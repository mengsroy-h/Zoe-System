/**
 * ⛔ ម៉ឺនុយ (…) ↔ `scroll` (របាយការណ៍ម្ចាស់គម្រោង ៖ PWA «ពេល list កំពុងរមូរ ចុច (…) របស់ប្រអប់ប្រវត្តិអត់បាន»)
 *    មុននេះ `scroll` ណាមួយបិទម៉ឺនុយ ➜ momentum ដែលបន្តពីការអូសមុនបើក (គ្មាន input ថ្មី) បិទម៉ឺនុយភ្លាមក្រោយវាបើក។ ឥឡូវ
 *    `moreMenuScrollDismisses()` ៖ រមូរក្នុងម៉ឺនុយ ➜ មិនបិទ · ធាតុដែលរមូរផ្ទុកប៊ូតុង (…) (ប៊ូតុងរំកិល) ឬប៊ូតុងបាត់ពី DOM ➜ បិទ ·
 *    ធាតុផ្សេង ➜ បិទតែពេលមាន input (pointerdown · wheel · keydown) **ក្រោយ** ម៉ឺនុយបើក · បិទម៉ឺនុយ ➜ លែងចងប៊ូតុង (គ្មានសំណល់ DOM)។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startGlobalDismissals } from '../../../../ZoeW/src/app/lifecycle/boot';
import { MORE_MENU_WHEEL_GAP_MS, moreMenuScrollDismisses, noteMoreMenuInput } from '../../../../ZoeW/src/app/lifecycle/layers';
import { createLifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { uiState } from '../../../../ZoeW/src/core/state';
import { closeGlobalMoreMenu, moreMenuAnchor, showGlobalMoreMenu } from '../../../../ZoeW/src/features/more-menu';

function setup() {
    const card = document.createElement('div');
    const header = document.createElement('button');
    const table = document.createElement('div');
    const rowBtn = document.createElement('button');
    table.appendChild(rowBtn);
    card.append(header, table);
    document.body.appendChild(card);
    return { card, header, table, rowBtn };
}

describe('ម៉ឺនុយ (…) ↔ scroll', () => {
    afterEach(() => { closeGlobalMoreMenu(); document.body.innerHTML = ''; });

    it('momentum តារាងក្រោយបើក (គ្មាន input ថ្មី) ➜ ម៉ឺនុយក្បាលប្រអប់នៅបើក · input ថ្មី ➜ បិទ', () => {
        const { header, table } = setup();
        noteMoreMenuInput();
        showGlobalMoreMenu(header, null, []);
        expect(moreMenuScrollDismisses(table)).toBe(false);
        noteMoreMenuInput();
        expect(moreMenuScrollDismisses(table)).toBe(true);
    });

    it('ធាតុដែលរមូរផ្ទុកប៊ូតុង (…) ➜ បិទ · document ក្រោយ input ថ្មី ➜ បិទ (គ្មាន input ៖ more-menu-keyboard-close) · ប៊ូតុងបាត់ពី DOM ➜ បិទ', () => {
        const { card, header, table, rowBtn } = setup();
        showGlobalMoreMenu(rowBtn, null, []);
        expect(moreMenuScrollDismisses(table)).toBe(true);
        showGlobalMoreMenu(header, null, []);
        expect(moreMenuScrollDismisses(card)).toBe(true);
        noteMoreMenuInput();
        expect(moreMenuScrollDismisses(document)).toBe(true);
        header.remove();
        expect(moreMenuScrollDismisses(table)).toBe(true);
    });

    it('ចុចក្នុងម៉ឺនុយ ឬលើប៊ូតុង (…) ពេល momentum នៅបន្ត ➜ មិនរាប់ជា input ថ្មី (ធាតុម៉ឺនុយដំណើរការ)', () => {
        const { header, table } = setup();
        const menu = document.createElement('div');
        const item = document.createElement('button');
        menu.appendChild(item);
        document.body.appendChild(menu);
        refTo('globalMoreMenu')(menu);
        showGlobalMoreMenu(header, null, []);
        noteMoreMenuInput({ type: 'pointerdown', target: item } as unknown as Event);
        noteMoreMenuInput({ type: 'pointerdown', target: header } as unknown as Event);
        expect(moreMenuScrollDismisses(table)).toBe(false);
        noteMoreMenuInput({ type: 'pointerdown', target: table } as unknown as Event);
        expect(moreMenuScrollDismisses(table)).toBe(true);
        refTo('globalMoreMenu')(null);
    });

    it('wheel inertia ដែលបន្តពីមុនបើក ➜ មិនរាប់ · wheel ថ្មី (ក្រោយគម្លាត) ➜ រាប់', async () => {
        const { header, table } = setup();
        const wheel = () => noteMoreMenuInput({ type: 'wheel', target: table } as unknown as Event);
        wheel();
        showGlobalMoreMenu(header, null, []);
        wheel();
        wheel();
        expect(moreMenuScrollDismisses(table)).toBe(false);
        await new Promise((r) => setTimeout(r, MORE_MENU_WHEEL_GAP_MS + 40));
        wheel();
        expect(moreMenuScrollDismisses(table)).toBe(true);
    });

    it('បិទម៉ឺនុយ ➜ លែងចងប៊ូតុង', () => {
        const { header } = setup();
        showGlobalMoreMenu(header, null, []);
        expect(moreMenuAnchor()).toBe(header);
        closeGlobalMoreMenu();
        expect(moreMenuAnchor()).toBe(null);
    });
});

describe('⛔ ខ្សែភ្ជាប់ពិត ៖ ព្រឹត្តិការណ៍ browser ➜ ម៉ឺនុយ (…)', () => {
    let scope: ReturnType<typeof createLifecycleScope>;
    beforeEach(() => { scope = createLifecycleScope(); startGlobalDismissals(scope); });
    afterEach(() => { scope.dispose(); closeGlobalMoreMenu(); document.body.innerHTML = ''; });
    const fire = (target: EventTarget, type: string) => { target.dispatchEvent(new Event(type, { bubbles: type !== 'scroll' })); return uiState.moreMenuOpen; };

    it('រមូរបន្តពីមុនបើក ➜ ម៉ឺនុយនៅបើក · រមូរក្រោយប៉ះថ្មី ➜ បិទ', () => {
        const { header, table } = setup();
        showGlobalMoreMenu(header, null, []);
        expect(fire(table, 'scroll')).toBe(true);
        noteMoreMenuInput();
        expect(fire(table, 'scroll')).toBe(false);
    });

    it('wheel ឬគ្រាប់ចុចថ្មី រាប់ជាការប៉ះថ្មី · ប៉ះក្រៅម៉ឺនុយ ➜ បិទភ្លាម', async () => {
        const { header, table } = setup();
        await new Promise((r) => setTimeout(r, MORE_MENU_WHEEL_GAP_MS + 40));
        for (const type of ['wheel', 'keydown']) {
            showGlobalMoreMenu(header, null, []);
            expect([type, fire(table, type)]).toEqual([type, true]);
            expect([type, fire(table, 'scroll')]).toEqual([type, false]);
        }
        showGlobalMoreMenu(header, null, []);
        expect(fire(table, 'pointerdown')).toBe(false);
    });

    it('⛔ ប៉ះលើធាតុក្នុងម៉ឺនុយ ➜ ម៉ឺនុយមិនបិទមុនការចុចទៅដល់ធាតុនោះ · ចុចប៊ូតុង (…) ដែលទើបបើក ➜ នៅបើក · ចុចកន្លែងផ្សេង ➜ បិទ', () => {
        const { header, rowBtn, table } = setup();
        header.className = 'header-more-btn';
        rowBtn.className = 'more-btn';
        const menu = document.createElement('div');
        const item = menu.appendChild(document.createElement('button'));
        document.body.append(menu);
        refTo('globalMoreMenu')(menu);
        try {
            for (const button of [header, rowBtn]) {
                showGlobalMoreMenu(button, null, []);
                expect([fire(button, 'click'), fire(item, 'pointerdown'), fire(item, 'click'), fire(table, 'click')]).toEqual([true, true, true, false]);
            }
        } finally { refTo('globalMoreMenu')(null); }
    });

    it('អេក្រង់ប្តូរទទឹង ➜ បិទ', () => {
        const { header } = setup();
        const width = window.innerWidth;
        showGlobalMoreMenu(header, null, []);
        try {
            expect(fire(window, 'resize')).toBe(true);
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: width + 200 });
            expect(fire(window, 'resize')).toBe(false);
        } finally { Object.defineProperty(window, 'innerWidth', { configurable: true, value: width }); }
    });
});
