/**
 * ⛔ បណ្តាញបដិសេធ SDK Sentry ➜ `init()` ប្រាប់ភ្លាមថាមិនបាន (App មិនរង់ចាំ ១០ វិ.) · error ដែលកើតមុននោះនៅក្នុងជួរ · ការហៅបន្ទាប់ទាញ SDK
 *    ម្តងទៀត ហើយផ្ញើជួរនោះ។ `sentry-load-race-test.js` វាស់ SDK យឺត ⛔ មិនមែន SDK ដែលត្រូវបដិសេធ (`script.onerror`)។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

type Tag = { src: string; integrity: string; crossOrigin: string; onload: () => void; onerror: () => void };
let scripts: Tag[];
let ctx: any;

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    scripts = [];
    ctx = { setTimeout, clearTimeout, console, URL, document: { createElement: () => ({}), head: { appendChild: (tag: Tag) => { scripts.push(tag); } } } };
    ctx.window = ctx;
    vm.runInNewContext(readFileSync('public/error-reporting.js', 'utf8'), ctx);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('SDK ត្រូវបដិសេធ ➜ init false ភ្លាម · ការហៅទី ២ ទាញម្តងទៀត ➜ error ក្នុងជួរទៅដល់', async () => {
    ctx.ZoeErrors.capture(new Error('មុន SDK'), { context: 'boot' });
    const first = ctx.ZoeErrors.init('zoew', 'zoew@1');
    expect([scripts.length, scripts[0].crossOrigin, /^sha384-/.test(scripts[0].integrity)]).toEqual([1, 'anonymous', true]);
    scripts[0].onerror();
    await expect(first).resolves.toBe(false);
    expect(vi.getTimerCount(), 'នាឡិកា ១០ វិ. ត្រូវដោះ').toBe(0);

    const sent: string[] = [], second = ctx.ZoeErrors.init('zoew', 'zoew@1');
    expect(scripts.length).toBe(2);
    ctx.Sentry = { init: vi.fn(), setTag: vi.fn(), captureException: (error: Error) => { sent.push(error.message); } };
    scripts[1].onload();
    await expect(second).resolves.toBe(true);
    expect([ctx.Sentry.init.mock.calls.length, sent]).toEqual([1, ['មុន SDK']]);
});

it('SDK មិនឆ្លើយសោះ ➜ init ឈប់រង់ចាំក្រោយ ១០ វិ. · onerror យឺតក្រោយនោះមិនរំខានការព្យាយាមថ្មី', async () => {
    const first = ctx.ZoeErrors.init('zoew', 'zoew@1');
    await vi.advanceTimersByTimeAsync(9999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(first).resolves.toBe(false);
    const second = ctx.ZoeErrors.init('zoew', 'zoew@1');
    scripts[0].onerror();
    ctx.Sentry = { init: vi.fn(), setTag: vi.fn(), captureException: vi.fn() };
    scripts[1].onload();
    await expect(second).resolves.toBe(true);
    expect(scripts.length).toBe(2);
});
