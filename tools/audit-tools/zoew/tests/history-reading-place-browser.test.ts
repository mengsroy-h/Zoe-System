// @vitest-environment node
/**
 * A927 · បញ្ជីប្រវត្តិលើ Android (គូរតែជួរជិតអេក្រង់) ៖ ទូរស័ព្ទផ្សេងស្កេនកញ្ចប់ថ្មី ខណៈបញ្ជីអូសចុះតិចតួច ➜ ជួរក្រោមម្រាមដៃ
 *        រំកិលចុះ 160px (កម្ពស់ប៉ាន់ស្មាននៃមួយជួរ) ➜ «✅ បិទ» · «🗑️ លុប» ធ្លាក់លើកញ្ចប់ផ្សេង។ PC មិនរំកិល។
 *        វាស់ទីតាំងជួរពិតក្នុង Chromium លើ component · CSS · បណ្ណាល័យពិត ⛔ jsdom គ្មាន layout ➜ មើលមិនឃើញថ្នាក់នេះ។
 * A928 · Tab · Shift+Tab ក្នុងបញ្ជីដដែល ៖ ប៊ូតុងដែល focus ត្រូវឃើញ ⛔ មិននៅក្រោមក្បាលតារាង (sticky) ឬរបាក្រោមរបស់ទូរស័ព្ទ
 *        (`scroll-margin` លើប៊ូតុង ៖ មិនប៉ះការរមូរដោយម្រាមដៃ)។
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

let browser: Browser;
let bundle: string;
const css = ['app.css', 'react-root.css', 'native.css', 'theme-dark.css'].map((name) => fs.readFileSync(path.resolve('src/styles', name), 'utf8')).join('\n');

beforeAll(async () => {
    const built = await build({
        stdin: {
            contents: `
                import { createElement } from 'react';
                import { createRoot } from 'react-dom/client';
                import { flushSync } from 'react-dom';
                import { PageData } from './src/app/components/PageData';
                import { dataState, uiState } from './src/core/state';
                import { renderHistory } from './src/ui/history-render';
                const day = '2026-12-23';
                const item = (id, codes) => ({ id, phone: '09' + String(10000000 + id.length * 7), cod: 5, dod: 1, count: codes, isClosed: false, isCalled: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')',
                    barcodes: Array.from({ length: codes }, (_, i) => ({ code: '77' + id + i, cod: 5, dod: 1, locker: 'A1', isClosed: false, isDeducted: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')' })) });
                let rows = [];
                export function open(count) {
                    rows = Array.from({ length: count }, (_, i) => item('g' + String(i).padStart(3, '0'), i % 7 === 3 ? 3 : 1));
                    dataState.exchangeRateRiel = 4100;
                    flushSync(() => createRoot(document.getElementById('root')).render(createElement(PageData)));
                    flushSync(() => { uiState.currentAppPage = 'data'; renderHistory(rows, 'filter|all|'); });
                }
                export function arrive(n) { rows = rows.concat(Array.from({ length: n }, (_, i) => item('new' + rows.length + '-' + i, 1))); renderHistory(rows, 'filter|all|'); }
                export function remove(id) { rows = rows.filter((row) => row.id !== id); renderHistory(rows, 'filter|all|'); }
                export function filter(key) { renderHistory(rows.slice(), key); }
                export function close(id) { rows = rows.map((row) => row.id === id ? { ...row, isClosed: true, barcodes: row.barcodes.map((one) => ({ ...one, isClosed: true })) } : row); renderHistory(rows, 'filter|all|'); }
                export function turnTo(page) { flushSync(() => { uiState.currentAppPage = page; }); }
                export { historyRenderCap as loaded } from './src/ui/history-render';
            `,
            resolveDir: path.resolve('.'),
            loader: 'ts'
        },
        bundle: true, write: false, format: 'iife', globalName: 'lab', jsx: 'automatic',
        define: { __APP_VERSION__: '"test"', __CACHE_VERSION__: '"test"', __FCM_CONFIGURED__: 'false', 'import.meta.env': '{}' }
    });
    bundle = built.outputFiles[0].text;
    browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
}, 30000);

afterAll(async () => { await browser?.close(); });

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
const PC = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

async function withList(userAgent: string, run: (page: Page) => Promise<void>, parcels = 60) {
    const phone = userAgent === ANDROID;
    const context = await browser.newContext({ userAgent, viewport: { width: phone ? 412 : 1100, height: 760 }, hasTouch: phone, isMobile: phone });
    try {
        const page = await context.newPage();
        const complaints: string[] = [];
        page.on('pageerror', (error) => complaints.push(error.message));
        page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') complaints.push(message.text()); });
        await page.route('http://127.0.0.1:38141/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="km"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>' }));
        await page.goto('http://127.0.0.1:38141/');
        await page.addStyleTag({ content: css + '\n#tableResponsive{height:560px !important;max-height:560px !important;overflow-y:auto !important}' });
        await page.addScriptTag({ content: bundle });
        await page.evaluate((count) => (window as any).lab.open(count), parcels);
        await page.waitForFunction(() => document.querySelectorAll('#historyTableBody tr[data-id]').length > 5);
        await run(page);
        expect(complaints).toEqual([]);
    } finally { await context.close(); }
}

/** បណ្ណាល័យបង្គត់កម្ពស់ជួរនីមួយៗជា px គត់ ➜ ជួរថ្មី ៥ ខុសបានបន្តិច ⛔ មិនមែនពាក់កណ្តាលជួរ */
const ROUNDING_PX = 3;
const waitFrames = (page: Page, count: number) => page.evaluate((left) => new Promise<void>((done) => { let n = 0; const tick = () => (++n < left ? requestAnimationFrame(tick) : done()); requestAnimationFrame(tick); }), count);
const settle = (page: Page) => waitFrames(page, 12);
/** ជួរដែលឃើញពេញលើអេក្រង់ និងទីតាំងវា */
const seen = (page: Page) => page.evaluate(() => {
    const list = document.getElementById('tableResponsive')!;
    const box = list.getBoundingClientRect();
    return [...list.querySelectorAll<HTMLElement>('tr[data-id]')].map((row) => ({ id: row.dataset.id!, rect: row.getBoundingClientRect() }))
        .filter((row) => row.rect.top >= box.top && row.rect.bottom <= box.bottom).map((row) => ({ id: row.id, top: Math.round(row.rect.top) }));
});
const topOf = (page: Page, id: string) => page.evaluate((key) => { const row = document.querySelector<HTMLElement>(`#historyTableBody tr[data-id="${key}"]`); return row ? Math.round(row.getBoundingClientRect().top) : null; }, id);
const listTop = (page: Page) => page.evaluate(() => Math.round(document.getElementById('tableResponsive')!.scrollTop));
/** ប្តូរទៅទំព័រស្កេន រួចត្រឡប់មកវិញ (`.app-page` ដែលមិនសកម្ម = `display: none`) ៖ វាស់ភ្លាមៗពេលទំព័របង្ហាញវិញ មុនការគូរ */
const leaveAndReturn = (page: Page, meanwhile = 0) => page.evaluate(async (parcels) => {
    const lab = (window as any).lab;
    const frames = (n: number) => new Promise<void>((done) => { const tick = () => (--n > 0 ? requestAnimationFrame(tick) : done()); requestAnimationFrame(tick); });
    const list = document.getElementById('tableResponsive')!;
    let moves = 0;
    lab.turnTo('entry');
    await frames(8);
    if (parcels) { lab.arrive(parcels); await frames(8); }
    list.addEventListener('scroll', () => { moves++; });
    lab.turnTo('data');
    const top = Math.round(list.scrollTop);
    const drawn = document.querySelectorAll('#historyTableBody tr[data-id]').length;
    await frames(20);
    return { top, drawn, moves };
}, meanwhile);
const loaded = (page: Page): Promise<number> => page.evaluate(() => (window as any).lab.loaded());
/** បញ្ជីដែលគ្មាននរណាប៉ះ មិនត្រូវបញ្ចេញ `scroll` ទេ (ញ័រ 1px រាល់ frame = ស៊ីថ្មមិនឈប់) */
const scrollEvents = (page: Page) => page.evaluate(() => new Promise<number>((done) => {
    const list = document.getElementById('tableResponsive')!;
    let events = 0, frames = 0;
    list.addEventListener('scroll', () => { events++; });
    const tick = () => (++frames < 20 ? requestAnimationFrame(tick) : done(events));
    requestAnimationFrame(tick);
}));
const scrollTo = async (page: Page, top: number) => { await page.evaluate((y) => { document.getElementById('tableResponsive')!.scrollTop = y; }, top); await settle(page); };

for (const [name, agent] of [['Android', ANDROID], ['PC', PC]] as const) {
    describe(name + ' ៖ បញ្ជីប្តូរពីទូរស័ព្ទផ្សេង ខណៈបុគ្គលិកកំពុងមើលជួរមួយ', { timeout: 30000 }, () => {
        for (const [what, tops, change] of [
            ['កញ្ចប់ថ្មី ១', [40, 400, 900, 1500, 2600], (page: Page) => page.evaluate(() => (window as any).lab.arrive(1))],
            ['កញ្ចប់ថ្មី ៥ ម្តង', [40, 900, 2600], (page: Page) => page.evaluate(() => (window as any).lab.arrive(5))],
            ['កញ្ចប់ថ្មី ៣០ ម្តង', [400, 1500], (page: Page) => page.evaluate(() => (window as any).lab.arrive(30))],
            ['កញ្ចប់ថ្មីបំផុតត្រូវលុប', [400, 900, 2600], (page: Page) => page.evaluate(() => (window as any).lab.remove('g059'))]
        ] as const) {
            for (const top of tops) {
                it(`⛔ អូសចុះ ${top}px · ${what} ➜ ជួរក្រោមភ្នែកនៅកន្លែងដដែល`, async () => {
                    await withList(agent, async (page) => {
                        await scrollTo(page, top);
                        const before = await seen(page);
                        expect(before.length).toBeGreaterThan(1);
                        await change(page);
                        await settle(page);
                        const after = await Promise.all(before.map(async (row) => ({ id: row.id, top: await topOf(page, row.id) })));
                        for (let i = 0; i < before.length; i++) expect(Math.abs((after[i].top ?? 99999) - before[i].top), JSON.stringify({ before, after })).toBeLessThanOrEqual(ROUNDING_PX);
                    });
                });
            }
        }

        it('នៅកំពូលបញ្ជី ➜ កញ្ចប់ថ្មីលេចនៅជួរទី ១', async () => {
            await withList(agent, async (page) => {
                await scrollTo(page, 0);
                const [first] = await seen(page);
                expect(first.id).toBe('g059');
                await page.evaluate(() => (window as any).lab.arrive(1));
                await settle(page);
                const [now] = await seen(page);
                expect(now.id).toBe('new60-0');
                expect(Math.abs(now.top - first.top)).toBeLessThanOrEqual(1);
            });
        });

        for (const top of [0, 700, 2500]) it(`⛔ ប្តូរទៅទំព័រស្កេន រួចត្រឡប់មកវិញ (${top}px) ➜ បញ្ជីនៅកន្លែងដដែល ហើយមិនញ័រ`, async () => {
            await withList(agent, async (page) => {
                await scrollTo(page, top);
                for (let round = 0; round < 2; round++) {
                    const before = await seen(page), at = await listTop(page);
                    const back = await leaveAndReturn(page);
                    expect(back.top).toBe(at);
                    expect(back.drawn).toBeGreaterThan(5);
                    expect(back.moves).toBe(0);
                    expect(await loaded(page)).toBe(50);
                    const after = await seen(page);
                    expect(after.map((row) => row.id)).toEqual(before.map((row) => row.id));
                    expect(Math.abs(after[0].top - before[0].top)).toBeLessThanOrEqual(1);
                    expect(Math.abs(await listTop(page) - at)).toBeLessThanOrEqual(1);
                    expect(await scrollEvents(page)).toBe(0);
                }
            });
        });

        it('កញ្ចប់ថ្មីមកខណៈទំព័រលាក់ ➜ នៅកំពូល ៖ ឃើញកញ្ចប់ថ្មី · អូសចុះ ៖ មិនបាត់កន្លែង', async () => {
            await withList(agent, async (page) => {
                await leaveAndReturn(page, 1);
                expect((await seen(page))[0].id).toBe('new60-0');
                expect(await listTop(page)).toBe(0);
                await scrollTo(page, 1500);
                const at = await listTop(page);
                expect((await leaveAndReturn(page, 1)).top).toBe(at);
                expect(Math.abs(await listTop(page) - at)).toBeLessThan(100);
                expect(await scrollEvents(page)).toBe(0);
            });
        });

        it('ទើបអូសដល់កំពូល ហើយប្តូរទំព័រភ្លាម · កញ្ចប់ថ្មីមកខណៈលាក់ ➜ ត្រឡប់មកវិញ ៖ កញ្ចប់ថ្មីនៅជួរទី ១', async () => {
            await withList(agent, async (page) => {
                await scrollTo(page, 60);
                await page.evaluate(async () => {
                    const frame = () => new Promise((done) => requestAnimationFrame(done));
                    const lab = (window as any).lab;
                    document.getElementById('tableResponsive')!.scrollTop = 0;
                    await frame();
                    await frame();
                    lab.turnTo('entry');
                    lab.arrive(1);
                    await frame();
                });
                await settle(page);
                await page.evaluate(() => (window as any).lab.turnTo('data'));
                await settle(page);
                expect(await listTop(page)).toBe(0);
                expect((await seen(page))[0].id).toBe('new60-0');
            });
        });

        it('⛔ លោតដល់បាតមុនជួរគូរទាន់ ➜ ផ្ទុកតែ ៥០ ជួរបន្ទាប់ ហើយបញ្ជីមិនលោតរំលង', async () => {
            await withList(agent, async (page) => {
                const bottom = await page.evaluate(() => { const list = document.getElementById('tableResponsive')!; list.scrollTop = list.scrollHeight; return Math.round(list.scrollTop); });
                await settle(page);
                await settle(page);
                expect(await loaded(page)).toBe(100);
                expect(Math.abs(await listTop(page) - bottom)).toBeLessThan(560);
                expect((await seen(page)).length).toBeGreaterThan(1);
            }, 260);
        });

        it('⛔ នៅចុងបញ្ជី · កញ្ចប់ខាងក្រោមត្រូវបិទ (ជួរទាបជាងមុន) ➜ ជួរខាងលើវានៅកន្លែងដដែល', async () => {
            await withList(agent, async (page) => {
                for (let i = 0; i < 3; i++) await scrollTo(page, 99999);
                const end = await listTop(page);
                await scrollTo(page, end - 90);
                const before = await seen(page), last = before.at(-1)!;
                const tall = () => page.evaluate((id) => document.querySelector(`#historyTableBody tr[data-id="${id}"]`)!.getBoundingClientRect().height, last.id);
                const height = await tall();
                await page.evaluate((id) => (window as any).lab.close(id), last.id);
                await settle(page);
                expect(await tall()).toBeLessThan(height - 15);
                for (const row of before.slice(0, -1)) expect(Math.abs((await topOf(page, row.id) ?? 99999) - row.top), row.id).toBeLessThanOrEqual(1);
            });
        });

        if (agent === ANDROID) for (const start of [300, 900]) it(`⛔ ម្រាមដៃកំពុងអូស (ពី ${start}px) ពេលកញ្ចប់ថ្មីមក ➜ ជួរនៅជាប់ម្រាមដៃគ្រប់ frame ដែលគូរ`, async () => {
            await withList(agent, async (page) => {
                await scrollTo(page, start);
                const cdp = await page.context().newCDPSession(page);
                const followed = (await seen(page))[1];
                await page.evaluate((id) => {
                    const frames: (number | null)[] = [];
                    (window as any).frames_ = frames;
                    (window as any).following = true;
                    const tick = () => {
                        const painted = new MessageChannel();
                        painted.port1.onmessage = () => { frames.push(document.querySelector(`#historyTableBody tr[data-id="${id}"]`)?.getBoundingClientRect().top ?? null); };
                        painted.port2.postMessage(0);
                        if ((window as any).following) requestAnimationFrame(tick);
                    };
                    requestAnimationFrame(tick);
                }, followed.id);
                let y = 600;
                const touch = (type: string) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y }] });
                await touch('touchStart');
                for (let i = 0; i < 40; i++) {
                    y -= 3;
                    await touch('touchMove');
                    if (i === 12) await page.evaluate(() => (window as any).lab.arrive(1));
                    await page.waitForTimeout(12);
                }
                await settle(page);
                const frames: (number | null)[] = await page.evaluate(() => { (window as any).following = false; return (window as any).frames_; });
                await touch('touchEnd');
                expect(frames.length).toBeGreaterThan(20);
                expect(frames).not.toContain(null);
                expect(await topOf(page, 'new60-0')).not.toBeNull();
                const steps = frames.slice(1).map((top, i) => (top as number) - (frames[i] as number));
                expect(Math.min(...steps.map((step) => -Math.abs(step))), JSON.stringify(steps.map(Math.round))).toBeGreaterThan(-30);
                expect(Math.max(...steps), JSON.stringify(steps.map(Math.round))).toBeLessThanOrEqual(ROUNDING_PX);
                expect(frames.at(-1)! - frames[0]!).toBeLessThan(-60);
            });
        });

        for (const key of ['Shift+Tab', 'Tab'] as const) it(`⛔ ${key} ឆ្លងគែមបញ្ជី ➜ ប៊ូតុងដែល focus មិននៅក្រោមក្បាលតារាង ឬរបាក្រោម (A928)`, async () => {
            await withList(agent, async (page) => {
                for (const gap of [0, 15, 30, 84, 96]) {
                    await scrollTo(page, 1600);
                    const start = await page.evaluate(({ up, by, bar }) => {
                        const list = document.getElementById('tableResponsive')!, box = list.getBoundingClientRect();
                        const head = list.querySelector('thead th')!.getBoundingClientRect().bottom, foot = box.bottom - bar;
                        const rows = [...list.querySelectorAll<HTMLElement>('tr[data-id]')];
                        const row = (up ? rows.find((one) => one.getBoundingClientRect().top >= head) : rows.filter((one) => one.getBoundingClientRect().bottom <= foot).at(-1))!;
                        const at = row.getBoundingClientRect();
                        list.scrollTop += Math.round(up ? at.top - head - by : at.bottom - foot + by);
                        const controls = row.querySelectorAll<HTMLElement>('button, a[href]');
                        controls[up ? 0 : controls.length - 1].focus({ preventScroll: true });
                        return row.dataset.id;
                    }, { up: key === 'Shift+Tab', by: gap, bar: agent === ANDROID ? 62 : 0 });
                    await waitFrames(page, 3);
                    for (let press = 0; press < 4; press++) {
                        await page.keyboard.press(key);
                        await waitFrames(page, 3);
                        const now = await page.evaluate(() => {
                            const list = document.getElementById('tableResponsive')!, one = document.activeElement as HTMLElement;
                            const box = one.getBoundingClientRect();
                            return { row: one.closest('tr')?.dataset.id, top: Math.round(box.top - list.querySelector('thead th')!.getBoundingClientRect().bottom), low: Math.round(list.getBoundingClientRect().bottom - box.bottom) };
                        });
                        expect(now.row, `${gap}px`).not.toBe(start);
                        expect(now.top, `${gap}px · ${JSON.stringify(now)}`).toBeGreaterThanOrEqual(0);
                        expect(now.low, `${gap}px · ${JSON.stringify(now)}`).toBeGreaterThanOrEqual(agent === ANDROID ? 62 : 0);
                    }
                }
            });
        });

        it('ប្តូរ filter ខណៈអូសចុះ ➜ ត្រឡប់ទៅកំពូល', async () => {
            await withList(agent, async (page) => {
                await scrollTo(page, 900);
                await page.evaluate(() => (window as any).lab.filter('filter|today|'));
                await settle(page);
                expect(await page.evaluate(() => document.getElementById('tableResponsive')!.scrollTop)).toBe(0);
                expect((await seen(page))[0].id).toBe('g059');
            });
        });
    });
}
