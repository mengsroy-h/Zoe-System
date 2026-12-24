// @vitest-environment node
/**
 * A871 · បញ្ជីលើទូរស័ព្ទតូច ឬអក្សរធំ (Android «ទំហំអក្សរ») ៖ Barcode វែងគ្មានដកឃ្លា (`SPXVN…` ១៧ តួ) មិនបំបែកជួរ
 *        ➜ វាហៀរចេញពីក្រឡា ហើយបាំងតម្លៃ · លេខទូរស័ព្ទវែងបាំង COD/DOD ក្នុងប្រវត្តិ។
 *        តេស្តវាស់អក្សរពិតក្នុង Chromium លើ component និង CSS ពិត ៖ អក្សរក្រឡាមួយមិនជាន់អក្សរក្រឡាបន្ទាប់។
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
                import { dataState, uiState } from './src/core/state';
                import { renderHistory } from './src/ui/history-render';
                const day = '2026-12-23';
                const code = (name, cod) => ({ code: name, cod, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')' });
                export function open(id) {
                    dataState.exchangeRateRiel = 4100;
                    flushSync(() => createRoot(document.getElementById('root')).render(createElement('div', null, createElement(PageData), createElement(PageEntry))));
                    flushSync(() => {
                        uiState.currentAppPage = id === 'entry' ? 'entry' : 'data';
                        uiState.entryListView = [
                            { n: 1, phone: '0961234567', time: '09:10:00 (' + day + ')', codeText: 'SPXVN051234567890 +29', total: '12345.60' },
                            { n: 2, phone: '+855961234567', time: '09:10:00 (' + day + ')', codeText: '771000099001', total: '99999.99' }
                        ];
                        renderHistory([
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
