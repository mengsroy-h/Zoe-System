// @vitest-environment node
/**
 * A871 · បញ្ជីលើទូរស័ព្ទតូច ឬអក្សរធំ (Android «ទំហំអក្សរ») ៖ Barcode វែងគ្មានដកឃ្លា (`SPXVN…` ១៧ តួ) មិនបំបែកជួរ
 *        ➜ វាហៀរចេញពីក្រឡា ហើយបាំងតម្លៃ · លេខទូរស័ព្ទវែងបាំង COD/DOD ក្នុងប្រវត្តិ។
 *        តេស្តវាស់អក្សរពិតក្នុង Chromium លើ component និង CSS ពិត ៖ អក្សរក្រឡាមួយមិនជាន់អក្សរក្រឡាបន្ទាប់។
 * A962 · ជួរទី ១ របស់បញ្ជីកញ្ចប់ ៖ ក្បាល «ល.រ» បាក់ជា ២ បន្ទាត់លើទូរស័ព្ទគ្រប់ទំហំ · លេខរៀង ៣ ខ្ទង់ដែលទូលាយ («900») និង ៤ ខ្ទង់
 *        បាក់ពាក់កណ្តាល («90» លើ «0») ➜ បុគ្គលិកអានលេខរៀងខុស ➜ លេខ និងក្បាលនៅលើបន្ទាត់តែមួយ ក្នុងក្រឡារបស់វា។
 * A963 · តួលេខទូលាយបំផុត («8000» · «9000» · «4444») លើទូរស័ព្ទតូច និងលេខ ៣–៤ ខ្ទង់លើថេប្លេត/កុំព្យូទ័រ (ជួរឈរ ៥% និង ៤%) ក៏បាក់ដែរ។
 *        ទទឹងតារាងក្នុង `WIDE` = App ពិតជាមួយរបារ scroll 15px របស់ Windows (ចង្អៀតបំផុត) · ក្រឡាទទឹងភីកសែលគត់ ៖ Safari កាត់កន្ទុយ
 *        (320px ➜ 16 មិនមែន 16.8) ហើយ Chromium ត្រឹមតេស្តនេះ ➜ ដាក់ទទឹង Safari ដោយផ្ទាល់។
 * A964 · ផ្ទាំងចូលប្រព័ន្ធ ៖ អក្សរក្រោយប្រអប់ធីកដែលចុះ ២ បន្ទាត់ នៅកណ្តាល ➜ បន្ទាត់ទី ២ មិនត្រង់នឹងបន្ទាត់ទី ១ និងនឹងជួរខាងលើ។
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright-core';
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
                import { PageEntry } from './src/app/components/PageEntry';
                import { LoginModal } from './src/app/components/modals/LoginModal';
                import { openModalHelper } from './src/ui/modal';
                import { dataState, uiState } from './src/core/state';
                import { renderHistory } from './src/ui/history-render';
                import { connectAppCalls } from './src/app/lifecycle/app-calls'; connectAppCalls();
                const day = '2026-12-23';
                const code = (name, cod) => ({ code: name, cod, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')' });
                const marks = ['no-answer', 'no-connect', 'wrong-number'];
                const many = (count) => Array.from({ length: count }, (_, i) => ({
                    id: 'r' + i, phone: '0961234567', cod: 5, dod: 1, count: 1, isClosed: false, isCalled: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')',
                    ...(i % 2 ? { callMark: marks[(i >> 1) % 3], callMarkTime: Date.now() } : {}), barcodes: [code('7710' + (100000 + i), 5)]
                }));
                export function signIn() {
                    flushSync(() => createRoot(document.getElementById('root')).render(createElement(LoginModal)));
                    flushSync(() => openModalHelper('loginModal'));
                }
                export function open(id, count = 0) {
                    dataState.exchangeRateRiel = 4100;
                    flushSync(() => createRoot(document.getElementById('root')).render(createElement('div', null, createElement(PageData), createElement(PageEntry))));
                    flushSync(() => {
                        uiState.currentAppPage = id === 'entry' ? 'entry' : 'data';
                        uiState.entryListView = [
                            { n: 1, phone: '0961234567', time: '09:10:00 (' + day + ')', codeText: 'SPXVN051234567890 +29', total: '12345.60' },
                            { n: 2, phone: '+855961234567', time: '09:10:00 (' + day + ')', codeText: '771000099001', total: '99999.99' }
                        ];
                        renderHistory(count ? many(count) : [
                            { id: 'a', phone: '+85596123456789', cod: 99999.99, dod: 9999.99, count: 1, isClosed: false, isCalled: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')', barcodes: [code('SPXVN051234567890', 99999.99)] },
                            { id: 'c', phone: 'គ្មានលេខ', cod: 99999.99, dod: 9999.99, count: 1, isClosed: false, isCalled: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')', barcodes: [code('771000099002', 99999.99)] },
                            { id: 'b', phone: '0961234567', cod: 5, dod: 1, count: 1, isClosed: false, isCalled: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')', barcodes: [code('771000099001', 5)] }
                        ]);
                    });
                }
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

const LISTS = {
    entry: { group: '#entryListTableBody tr', cell: 'td', least: 2 },
    data: { group: '#historyTableBody tr', cell: 'td', least: 3 }
} as const;

for (const [width, zoom] of [[280, 100], [280, 130], [320, 100], [344, 100], [360, 100], [360, 130], [412, 130]] as const) {
    it(`⛔ ទទឹង ${width}px · អក្សរ ${zoom}% ➜ អក្សរក្នុងបញ្ជីស្កេន និងប្រវត្តិ មិនជាន់គ្នា`, async () => {
        const context = await browser.newContext({ viewport: { width, height: 700 }, hasTouch: true, isMobile: true });
        try {
            for (const id of Object.keys(LISTS) as (keyof typeof LISTS)[]) {
                const page = await context.newPage();
                await page.route('http://127.0.0.1:38139/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="km"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>' }));
                await page.goto('http://127.0.0.1:38139/');
                await page.addStyleTag({ content: css + (zoom === 100 ? '' : `\n*{-webkit-text-size-adjust:${zoom}% !important;text-size-adjust:${zoom}% !important}`) });
                await page.addScriptTag({ content: bundle });
                await page.evaluate((name) => (window as any).lab.open(name), id);
                const { group, cell, least } = LISTS[id];
                await page.waitForFunction(([g, n]) => [...document.querySelectorAll(g as string)].filter((e) => e.getBoundingClientRect().height > 0).length >= (n as number), [group, least] as const, { timeout: 8000 });
                const over = await page.evaluate(([g, c]) => {
                    const lines = (e: Element) => {
                        const out: { l: number; r: number; m: number; h: number; s: string }[] = [];
                        const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
                        while (walk.nextNode()) {
                            const node = walk.currentNode;
                            if (!node.nodeValue!.trim()) continue;
                            const range = document.createRange();
                            range.selectNodeContents(node);
                            const size = parseFloat(getComputedStyle(node.parentElement!).fontSize);
                            for (const r of range.getClientRects()) if (r.width > 1) out.push({ l: r.left, r: r.right, m: (r.top + r.bottom) / 2, h: size * 0.4, s: node.nodeValue!.trim() });
                        }
                        return out;
                    };
                    const bad: string[] = [];
                    for (const row of document.querySelectorAll(g)) {
                        const cells = [...row.querySelectorAll(c)].map(lines);
                        cells.forEach((a, i) => cells.slice(i + 1).forEach((b) => a.forEach((x) => b.forEach((y) => {
                            if (Math.min(x.r, y.r) - Math.max(x.l, y.l) > 1 && Math.abs(x.m - y.m) < x.h + y.h - 1) bad.push(`${x.s} ⟷ ${y.s}`);
                        }))));
                    }
                    return [...new Set(bad)];
                }, [group, cell] as const);
                expect({ id, over }).toEqual({ id, over: [] });
                await page.close();
            }
        } finally { await context.close(); }
    }, 30000);
}

const PHONES = [[280, 909], [280, 8009], [320, 909], [320, 1900], [320, 8009], [344, 909], [344, 9009], [360, 909], [360, 4449], [360, 8009], [375, 9009], [393, 1900], [393, 8009], [402, 8009], [412, 909], [412, 8009], [430, 8009]].map(([width, count]) => [width, count, width - 40]);
const WIDE = [[700, 8009, 630], [768, 8009, 698], [820, 4449, 750], [992, 909, 559], [992, 8009, 559], [1024, 909, 591], [1024, 9009, 591], [1024, 4449, 591], [1180, 8009, 747], [1280, 8009, 841], [1366, 8009, 904], [1440, 4449, 958]];
for (const [width, count, table] of [...PHONES, ...WIDE]) {
    it(`⛔ A962 · A963 · ទទឹង ${width}px · ${count} ជួរ ➜ ក្បាល «ល.រ» និងលេខរៀង (មាន ឬគ្មានសម្គាល់ការខល) នៅលើបន្ទាត់តែមួយ ក្នុងក្រឡារបស់វា`, async () => {
        const cut = Math.floor(table * (width < 700 ? 0.06 : width < 992 ? 0.05 : 0.04));
        const context = await browser.newContext({ viewport: { width, height: 700 }, hasTouch: true, isMobile: true });
        try {
            const page = await context.newPage();
            await page.route('http://127.0.0.1:38139/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="km"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>' }));
            await page.goto('http://127.0.0.1:38139/');
            await page.addStyleTag({ content: css + `\nbody{box-sizing:border-box;padding:0 8px !important}${width < 700 ? '' : `#pageData .table-responsive{width:${table + 2}px !important}`}.history-table .col-num{width:${cut}px !important}.history-table .col-act{width:auto !important}` });
            await page.addScriptTag({ content: bundle });
            await page.evaluate((n) => (window as any).lab.open('data', n), count);
            await page.waitForFunction(() => document.querySelectorAll('#historyTableBody tr[data-id]').length >= 10, null, { timeout: 8000 });
            expect(await page.evaluate(() => Math.round(document.querySelector('.history-table')!.getBoundingClientRect().width)), 'ទទឹងតារាងដូច App ពិត').toBe(table);
            expect(await page.evaluate(() => document.querySelector('#historyTableBody tr[data-id] > td')!.getBoundingClientRect().width), 'ទទឹងក្រឡាដូច Safari').toBe(cut);
            const seen = await page.evaluate(() => {
                const look = (cell: Element) => {
                    const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
                    const range = document.createRange();
                    range.selectNodeContents(walk.nextNode()!);
                    const box = cell.getBoundingClientRect();
                    const tops: number[] = [];
                    let out = 0;
                    for (const r of range.getClientRects()) {
                        if (r.width <= 0) continue;
                        out = Math.max(out, box.left - r.left, r.right - box.right);
                        if (!tops.some((t) => Math.abs(t - r.top) < 5)) tops.push(r.top);
                    }
                    return { text: cell.textContent!.trim(), lines: tops.length, out: out > 0.6, marked: !!cell.querySelector('.row-num-mark') };
                };
                return { head: look(document.querySelector('.history-table th')!), cells: [...document.querySelectorAll('#historyTableBody tr[data-id] > td:first-child')].slice(0, 10).map(look) };
            });
            expect(seen.head).toEqual({ text: 'ល.រ', lines: 1, out: false, marked: false });
            expect(seen.cells.map((c) => c.text)).toEqual(Array.from({ length: 10 }, (_, i) => String(count - i)));
            expect(seen.cells.filter((c) => c.marked)).toHaveLength(5);
            expect(seen.cells.filter((c) => c.lines !== 1 || c.out)).toEqual([]);
        } finally { await context.close(); }
    }, 30000);
}

for (const width of [280, 320, 360, 412]) {
    it(`⛔ A964 · ទទឹង ${width}px ➜ អក្សរក្រោយប្រអប់ធីកក្នុងផ្ទាំងចូលប្រព័ន្ធ ៖ គ្រប់បន្ទាត់ចាប់ពីគែមតែមួយ`, async () => {
        const context = await browser.newContext({ viewport: { width, height: 760 }, hasTouch: true, isMobile: true });
        try {
            const page = await context.newPage();
            await page.route('http://127.0.0.1:38139/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="km"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="root"></div></body></html>' }));
            await page.goto('http://127.0.0.1:38139/');
            await page.addStyleTag({ content: css });
            await page.addScriptTag({ content: bundle });
            await page.evaluate(() => (window as any).lab.signIn());
            await page.waitForTimeout(400);
            const lines = await page.evaluate(() => [...document.querySelectorAll('#loginModal .remember-container span')].map((label) => {
                const text = document.createRange();
                text.selectNodeContents(label);
                return [...text.getClientRects()].map((line) => Math.round(line.left));
            }));
            expect(lines.length, 'ប្រអប់ធីក ២').toBe(2);
            expect(lines.some((starts) => starts.length > 1), 'អក្សរត្រូវចុះបន្ទាត់ ទើបការវាស់មានន័យ').toBe(true);
            expect(new Set(lines.flat()).size, JSON.stringify(lines)).toBe(1);
        } finally { await context.close(); }
    }, 60000);
}
