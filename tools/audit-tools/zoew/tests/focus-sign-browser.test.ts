// @vitest-environment node
/**
 * A970 · រូបរាងងងឹត ៖ ប្រអប់វាយអក្សរដែលកំពុង focus មើលមិនដឹងពីប្រអប់ផ្សេង (កម្រិតពណ៌ខុសគ្នាតែ 1.3)។
 *        ច្បាប់ `:root[data-theme="dark"] .modal-content input { border-color }` ឈ្នះ `.modal-content input:focus`
 *        ➜ ស៊ុមខៀវបាត់ នៅតែស្រមោលស្តើង ➜ អ្នកប្រើ keyboard ឬម៉ាស៊ីនស្កេនមិនដឹងថាអក្សរនឹងចូលប្រអប់ណា។
 *
 * តេស្តដេរីវេពី CSS ផ្ទាល់ ៖ រាល់ selector ដែលមាន `:focus` ក្នុង `app.css` · `react-root.css` ត្រូវបានសង់ជា element ពិត
 * រួច focus ក្នុង Chromium ➜ អ្វីដែលប្តូរ (outline · ស៊ុម · ស្រមោល · ផ្ទៃ) ត្រូវខុសពីផ្ទៃក្រោយ ≥ 3 (WCAG 1.4.11)
 * លើរូបរាងទាំងពីរ និងលើផ្ទៃគ្រប់ប្រភេទរបស់ App។ ច្បាប់ focus ថ្មីចូលតេស្តដោយខ្លួនឯង។
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const LEAST = 3;
const read = (name: string) => fs.readFileSync(path.resolve('src/styles', name), 'utf8');
const css = ['app.css', 'react-root.css', 'native.css', 'theme-dark.css'].map(read).join('\n');
const selectors = [...new Set(['app.css', 'react-root.css'].flatMap((name) => [...read(name).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{/g)]
    .flatMap((rule) => rule[1].split(',')).map((selector) => selector.replace(/\s+/g, ' ').trim()).filter((selector) => /:focus/.test(selector) && !selector.startsWith('@'))))];

/** ផ្នែកដែលរស់ក្នុងប្រអប់មួយទៀតជានិច្ច */
const INSIDE: Record<string, string> = { '.zoom-slider-wrap': '#video-container' };
/** ច្បាប់ដែលបង្ហាញសញ្ញា focus លើ element ក្បែរ ឬបិទសញ្ញាមួយ ព្រោះមានសញ្ញាផ្សេងជំនួស */
const BY_HAND: Record<string, string> = {
    '#configModal .cfg-manual-toggle:has(input:focus-visible) .cfg-switch': '<div id="configModal"><label class="cfg-manual-toggle"><input data-focus type="checkbox"><span class="cfg-switch" data-sign></span></label></div>',
    '#configModal .cfg-choice-item:has(input:focus-visible)': '<div id="configModal"><label class="cfg-choice-item" data-sign><input data-focus type="radio"><span class="cfg-mark"></span></label></div>',
    '#configModal .cfg-manual-toggle input:focus-visible + .cfg-switch': '<div id="configModal"><label class="cfg-manual-toggle"><input data-focus type="checkbox"><span class="cfg-switch" data-sign></span></label></div>',
    '#configModal .cfg-choice-item input:focus-visible + .cfg-mark': '<div id="configModal"><label class="cfg-choice-item" data-sign><input data-focus type="radio"><span class="cfg-mark"></span></label></div>'
};

function markup(selector: string): string {
    if (BY_HAND[selector]) return BY_HAND[selector];
    const parts = selector.match(/(?:\[[^\]]*\]|\([^)]*\)|[^\s])+/g)!;
    if (INSIDE[parts[0]]) parts.unshift(INSIDE[parts[0]]);
    let html = '';
    for (const part of parts.reverse()) {
        const last = !html, plain = part.replace(/::?[a-z-]+(?:\([^)]*\))?/g, '');
        const holds = /:focus-within/.test(part), tag = /^[a-z]+/.exec(plain)?.[0] || (last && !holds && !/^[.#]/.test(plain) ? 'button' : 'div');
        const classes = [...plain.matchAll(/\.([\w-]+)/g)].map((m) => m[1]).join(' '), id = /#([\w-]+)/.exec(plain)?.[1];
        const attributes = (tag === 'a' && !/\[href/.test(plain) ? ' href="#"' : '') + [...plain.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map((m) => ` ${m[1]}="${m[2] ?? (m[1] === 'href' ? '#' : '0')}"`).join('');
        const own = last && !holds ? ' data-focus' + (tag === 'div' && !/tabindex/.test(attributes) ? ' tabindex="0"' : '') : '';
        const open = `<${tag}${id ? ` id="${id}"` : ''}${classes ? ` class="${classes}"` : ''}${attributes}${own}${last ? ' data-sign' : ''}>`;
        const inner = holds ? '<input data-focus>' : last ? { select: '<option>1</option>', button: '1', a: '1', summary: '1' }[tag] || '' : html;
        html = tag === 'input' ? open : tag === 'summary' ? `<details>${open}${inner}</summary></details>` : `${open}${inner}</${tag}>`;
    }
    return html;
}

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] }); }, 30000);
afterAll(async () => { await browser?.close(); });

const measure = (page: Page, samples: [string, string][]) => page.evaluate((list) => {
    type Colour = number[];
    const colours = (text: string): Colour[] => [...text.matchAll(/rgba?\(([^)]+)\)/g)].map((m) => { const v = m[1].split(/[ ,/]+/).map(Number); return [v[0], v[1], v[2], v[3] === undefined ? 1 : v[3]]; });
    const over = (top: Colour, below: Colour) => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3])).concat(1);
    const light = (c: Colour) => { const f = c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
    const ratio = (a: Colour, b: Colour) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const behind = (start: Element | null): Colour[] => {
        const stack: Colour[][] = [];
        for (let e = start; e; e = e.parentElement) {
            const style = getComputedStyle(e), image = style.backgroundImage === 'none' ? [] : colours(style.backgroundImage), flat = colours(style.backgroundColor).filter((c) => c[3] > 0);
            const layer = image.length ? image : flat;
            if (layer.length) stack.push(layer);
            if (layer.length && layer.every((c) => c[3] === 1)) break;
        }
        return stack.reverse().reduce<Colour[]>((below, layer) => layer.flatMap((c) => below.map((b) => over(c, b))), [[255, 255, 255, 1]]);
    };
    const look = (e: Element) => { const s = getComputedStyle(e); return { outline: s.outlineStyle === 'none' || !parseFloat(s.outlineWidth) ? '' : s.outlineColor, inset: parseFloat(s.outlineOffset) < 0, border: s.borderTopStyle === 'none' || !parseFloat(s.borderTopWidth) ? '' : s.borderTopColor, shadow: s.boxShadow === 'none' ? '' : s.boxShadow, back: s.backgroundColor }; };
    const out: { theme: string; surface: string; name: string; best: number }[] = [];
    const host = document.getElementById('host')!;
    for (const theme of ['light', 'dark']) {
        document.documentElement.dataset.theme = theme;
        for (const surface of ['--card-bg', '--body-bg', '--surface-2', '--surface-3']) {
            if (!getComputedStyle(document.documentElement).getPropertyValue(surface)) continue;
            host.style.background = `var(${surface})`;
            for (const [name, html] of list) {
                host.innerHTML = html;
                for (const e of host.querySelectorAll('details')) e.open = true;
                for (const e of host.querySelectorAll<HTMLElement>('*')) if (getComputedStyle(e).display === 'none') e.style.setProperty('display', 'block', 'important');
                const field = host.querySelector<HTMLElement>('[data-focus]')!, sign = host.querySelector('[data-sign]')!;
                (document.activeElement as HTMLElement | null)?.blur();
                const before = look(sign);
                field.focus({ focusVisible: true } as FocusOptions);
                if (document.activeElement !== field) { out.push({ theme, surface, name, best: -1 }); continue; }
                const after = look(sign), outside = behind(sign.parentElement), inside = behind(sign);
                const least = (c: string, against: Colour[]) => Math.min(...against.flatMap((b) => colours(c).slice(0, 1).map((v) => ratio(over(v, b), b))));
                let best = 0;
                if (after.outline && after.outline !== before.outline) best = Math.max(best, least(after.outline, after.inset ? inside : outside));
                if (after.border && after.border !== before.border) best = Math.max(best, least(after.border, outside));
                if (after.shadow && after.shadow !== before.shadow) best = Math.max(best, least(after.shadow, outside));
                if (after.back !== before.back) best = Math.max(best, Math.min(...outside.map((b) => ratio(over(colours(after.back)[0], b), over(colours(before.back)[0], b)))));
                out.push({ theme, surface, name, best: Math.round(best * 100) / 100 });
            }
        }
    }
    return out;
}, samples);

describe('សញ្ញា focus មើលឃើញ', () => {
    it('ដេរីវេពី CSS ៖ ច្បាប់ focus គ្រប់ប្រភេទនៅក្នុងតេស្ត', () => {
        expect(selectors.length).toBeGreaterThanOrEqual(30);
        for (const kind of ['.search-box input', '.modal-content input', '.modal-content select', '.modal-content textarea', '.custom-date-row input', '.trash-search-box', '.hardware-scanner-box input', '.app-lock input', 'button'])
            expect(selectors.some((selector) => selector.startsWith(kind)), kind).toBe(true);
        expect(Object.keys(BY_HAND).filter((selector) => !selectors.includes(selector)), 'គំរូដោយដៃដែលគ្មានច្បាប់ទៀត').toEqual([]);
    });

    it('⛔ ភ្លឺ និងងងឹត · លើផ្ទៃគ្រប់ប្រភេទ ➜ សញ្ញា focus ខុសពីផ្ទៃក្រោយ ≥ 3', async () => {
        const page = await browser.newPage();
        try {
            await page.setContent('<!doctype html><html lang="km"><body><div id="host" style="padding:20px"></div></body></html>');
            await page.addStyleTag({ content: css + '\n*{transition:none !important;animation:none !important}' });
            const found = await measure(page, selectors.map((selector) => [selector, markup(selector)]));
            expect(found.length).toBe(selectors.length * 6);
            expect([...new Set(found.map((row) => row.theme))]).toEqual(['light', 'dark']);
            expect(found.filter((row) => row.best < LEAST).map((row) => `${row.theme} ${row.surface} ${row.name} ${row.best}`)).toEqual([]);
        } finally { await page.close(); }
    });
});
