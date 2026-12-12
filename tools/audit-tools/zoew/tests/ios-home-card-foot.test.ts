/**
 * ⛔ សំណើម្ចាស់គម្រោង (iPhone App លើ Home Screen) ៖ «Scrollbar អត់ដល់ក្រោម ជ្រុងនៃស៊ុម ប្រវត្តិ ជ្រុលចូលបាត់ក្នុងគែមអេក្រង់ ·
 *    Auto hide អត់ smooth · tab scan បាំង content ខាងក្រោម»។
 * ⛔ ច្បាប់ (react-root.css ក្រោម 992px · `.ios-standalone`) ៖ កាតឈប់ `--page-foot` = max(8px, safe-area បាត) លើបាតអេក្រង់ ·
 *    padding តារាង = `--tabbar-height` + ៨ − `--page-foot` ពេល Tab បង្ហាញ · ០ ពេល Tab លាក់ (សំណើម្ចាស់គម្រោង ៖ «លេខរៀងលេខ1ក្រោមគេហើយ
 *    តែក្នុងប្រអប់ ប្រវត្តិនៅសល់ចន្លោះទៀត» ➜ ជួរចុងក្រោយដល់បាតកាតដូច Android) · clamp ពេល padding បង្រួមជិតចុងមិនបង្ហាញរបាវិញ ព្រោះ
 *    `setupChromeAutoHide()` មិនរាប់ scroll ផ្ទុយទិសម្រាមដៃ (chrome-autohide-intent) · សារ 📭 ទំព័រទទេ margin ក្រោមដូចគ្នា។
 *    ទិសផ្ទុយ ៖ app.css មិនប៉ះ (ច្បាប់ chrome-hidden padding ០ នៅដដែល ➜ Android · Safari tab មិនប្រែ)។
 *    ទីតាំងពិតលើ browser ៖ `panel-motion-test` (CI)។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../../../ZoeW/src/styles');
const css = readFileSync(path.join(root, 'react-root.css'), 'utf8');
const appCss = readFileSync(path.join(root, 'app.css'), 'utf8');
const flat = css.replace(/\s+/g, ' ');

function rulesFor(selector: string): string[] {
    const out: string[] = [];
    for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (m[1].split(',').map((x) => x.trim()).includes(selector)) out.push(m[2].trim());
    }
    return out;
}

const has = (selector: string, decl: string) => rulesFor(selector).some((body) => body.includes(decl));

const TABLE_PAD = 'padding-bottom: calc(var(--tabbar-height, 62px) + 8px - var(--page-foot, 8px));';

describe('iOS App លើ Home Screen ៖ កាតប្រវត្តិឈប់លើបន្ទាត់ Home · padding តារាង ០ ពេល Tab លាក់ · សារ 📭 លើគ្រាប់ Tab', () => {
    it('⛔ `--page-foot` = max(8px, safe-area បាត) ➜ កាត · `.app-pages` ប្រើវា (មិនមែន ៨px ថេរក្នុងតំបន់បន្ទាត់ Home)', () => {
        expect(has('.ios-standalone .app-pages', '--page-foot: max(8px, env(safe-area-inset-bottom, 0px));')).toBe(true);
        for (const sel of ['.ios-standalone .app-page.active > .page-main', '.ios-standalone body.chrome-hidden .app-page.active > .page-main']) {
            expect(has(sel, '100dvh + env(safe-area-inset-bottom, 0px) - var(--chrome-top, 63px) - var(--page-extension, 0px) - 8px - var(--page-foot, 8px)')).toBe(true);
        }
        for (const sel of ['.ios-standalone .app-pages', '.ios-standalone body.chrome-hidden .app-pages']) {
            expect(has(sel, 'padding-bottom: calc(var(--page-extension, 0px) + var(--page-foot, 8px));')).toBe(true);
        }
    });

    it('⛔ padding តារាង = គ្រាប់ Tab ពេលបង្ហាញ · ០ ពេលលាក់ ➜ ជួរចុងក្រោយដល់បាតកាត គ្មានចន្លោះទទេ', () => {
        expect(appCss).toMatch(/body\.chrome-hidden \.app-page\.active > \.page-main \.table-responsive\s*\{\s*padding-bottom: 0;/);
        expect(has('.ios-standalone .app-page.active > .page-main .table-responsive', TABLE_PAD)).toBe(true);
        expect(has('.ios-standalone body.chrome-hidden .app-page.active > .page-main .table-responsive', TABLE_PAD)).toBe(false);
        expect(has('.ios-standalone body.chrome-hidden .app-page.active > .page-main .table-responsive', 'padding-bottom: 0;')).toBe(true);
    });

    it('⛔ ទំព័រទទេ (📭) ៖ margin ក្រោមសារ = padding តារាង (សារនៅលើគ្រាប់ Tab) · តារាងទទេ padding ០ ទាំងពីរស្ថានភាព', () => {
        expect(has('.ios-standalone .app-page.active > .page-main .app-card > .empty-state', 'margin-bottom: calc(var(--tabbar-height, 62px) + 8px - var(--page-foot, 8px));')).toBe(true);
        for (const sel of ['.ios-standalone .app-page.active > .page-main .app-card:has(> .empty-state:not(.hidden)) > .table-responsive',
            '.ios-standalone body.chrome-hidden .app-page.active > .page-main .app-card:has(> .empty-state:not(.hidden)) > .table-responsive']) {
            expect(has(sel, 'padding-bottom: 0;')).toBe(true);
        }
    });
});
