// @vitest-environment node
/**
 * A868 · បញ្ជីក្នុងផ្ទាំង (`.table-responsive`) លើអេក្រង់ទាប ៖ ផ្ទាំងខ្លួនឯងក៏ត្រូវអូសដែរ។ មុនកែ `overscroll-behavior-y: contain` របស់បញ្ជី
 *        ចាប់ម្រាមជាប់ ➜ ជួរចុងក្រោយ និងប៊ូតុង «បិទ» មិនដែលឡើងមកដល់ (Chromium ពិត · ទូរស័ព្ទផ្តេក 800×360 · ទូរស័ព្ទតូច 360×640)។
 *        តេស្តអូសម្រាមពិតតាម CDP លើ component និង CSS ពិត។
 * A988 · «📷 ស្កេន QR (Setup Link)» ៖ រូបកាមេរ៉ាខ្ពស់ជាងផ្ទាំងលើកុំព្យូទ័រ laptop និងទូរស័ព្ទផ្តេក ➜ ប៊ូតុង «បោះបង់» នៅក្រោមគែម
 *        (មុនកាមេរ៉ាបើក ផ្ទាំងជាការ៉េខ្មៅពេញ)។ រូបត្រូវចុះក្នុងផ្ទាំងដោយមិនចាំបាច់អូស។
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
                import { ViewListModal } from './src/app/components/modals/ViewListModal';
                import { RecentlyDeletedModal } from './src/app/components/modals/RecentlyDeletedModal';
                import { ConfigQrScanModal } from './src/app/components/modals/ConfigQrScanModal';
                import { openModalHelper } from './src/ui/modal';
                import { dataState, uiState } from './src/core/state';
                import { openViewListModal } from './src/features/barcode-ops';
                import { openRecentlyDeletedModal } from './src/features/trash';
                import { connectAppCalls } from './src/app/lifecycle/app-calls'; connectAppCalls();
                const day = '2026-12-23';
                const code = (i, extra) => ({ code: 'SPXKH0277100' + (10000 + i), cod: 5, dod: 1, locker: 'A1', isClosed: false, isDeducted: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')', ...extra });
                export async function qr(width, height) {
                    flushSync(() => createRoot(document.getElementById('root')).render(createElement(ConfigQrScanModal)));
                    flushSync(() => openModalHelper('configQrScanModal'));
                    if (!width) return;
                    const canvas = Object.assign(document.createElement('canvas'), { width, height });
                    const paint = canvas.getContext('2d');
                    const video = document.getElementById('configQrVideo');
                    video.srcObject = canvas.captureStream(10);
                    setInterval(() => { paint.fillStyle = '#' + (Date.now() % 900 + 100); paint.fillRect(0, 0, width, height); }, 60);
                    await video.play();
                }
                export function open(id) {
                    dataState.scanHistory = [{ id: 'L1', phone: '012345678', cod: 150, dod: 30, price: 180, count: 30, isClosed: false, barcodes: Array.from({ length: 30 }, (_, i) => code(i, {})), scanDate: day, createdAt: Date.now() }];
                    dataState.deletedItems = Array.from({ length: 30 }, (_, i) => ({ id: 't' + i, phone: '01' + (5000000 + i), cod: 5, dod: 1, price: 6, count: 1, isClosed: false, trashReason: 'delete', isFromDeletion: true, deletedAt: Date.now() - i * 60000, barcodes: [code(100 + i, { isFromDeletion: true })], scanDate: day, time: '09:00:00 (' + day + ')', createdAt: Date.now() - i * 60000 }));
                    flushSync(() => createRoot(document.getElementById('root')).render(createElement('div', null, createElement(ViewListModal), createElement(RecentlyDeletedModal))));
                    if (id === 'viewListModal') openViewListModal('L1'); else openRecentlyDeletedModal();
                    uiState.touch();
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

for (const [id, width, height] of [['viewListModal', 800, 360], ['recentlyDeletedModal', 360, 640]] as const) {
    it(`⛔ #${id} ${width}×${height} ➜ អូសម្រាមក្នុងបញ្ជីដល់ជួរចុង និងប៊ូតុង «បិទ» · ទំព័រខាងក្រោយនៅស្ងៀម`, async () => {
        const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
        try {
            const page = await context.newPage();
            await page.route('http://127.0.0.1:38138/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><div style="height:3000px"></div>' }));
            await page.goto('http://127.0.0.1:38138/');
            await page.addStyleTag({ content: css });
            await page.addScriptTag({ content: bundle });
            await page.evaluate((name) => (window as any).lab.open(name), id);
            await page.waitForFunction((name) => { const m = document.getElementById(name); return !!m && getComputedStyle(m).display !== 'none' && m.querySelectorAll('.table-responsive button').length > 5; }, id, { timeout: 8000 });
            await page.waitForTimeout(350);
            const touch = await context.newCDPSession(page);
            const read = () => page.evaluate((name) => {
                const outer = document.querySelector(`#${name} .modal-content`)!;
                const list = outer.querySelector('.table-responsive')!;
                const o = outer.getBoundingClientRect();
                const l = list.getBoundingClientRect();
                const close = [...outer.querySelectorAll('.modal-btns .btn-cancel')].pop()!.getBoundingClientRect();
                return { x: (l.left + l.right) / 2, top: Math.max(l.top, o.top), bottom: Math.min(l.bottom, o.bottom), listLeft: list.scrollHeight - list.clientHeight - list.scrollTop, listMore: list.scrollHeight - list.clientHeight,
                    outerMore: outer.scrollHeight - outer.clientHeight, closeShown: close.bottom <= Math.min(o.bottom, innerHeight) + 1, pageY: scrollY };
            }, id);
            const start = await read();
            expect(start.listMore).toBeGreaterThan(200);
            expect(start.outerMore).toBeGreaterThan(20);
            expect(start.closeShown).toBe(false);
            await page.evaluate((name) => { const list = document.querySelector(`#${name} .table-responsive`)!; list.scrollTop = list.scrollHeight - list.clientHeight - 60; }, id);
            let now = await read();
            for (let i = 0; i < 9 && !(now.listLeft < 2 && now.closeShown); i++) {
                const at = (y: number) => [{ x: now.x, y, id: 1 }];
                const from = now.top + (now.bottom - now.top) * 0.85;
                const to = now.top + (now.bottom - now.top) * 0.1;
                await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from) });
                for (let k = 1; k <= 6; k++) { await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + (to - from) * k / 6) }); await page.waitForTimeout(12); }
                await page.waitForTimeout(50);
                await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                await page.waitForTimeout(60);
                now = await read();
            }
            expect({ listLeft: now.listLeft < 2, closeShown: now.closeShown, pageY: now.pageY }).toEqual({ listLeft: true, closeShown: true, pageY: 0 });
        } finally { await context.close(); }
    }, 30000);
}

for (const [device, width, height] of [['laptop', 1366, 657], ['ទូរស័ព្ទតូច', 360, 640], ['ទូរស័ព្ទផ្តេក', 740, 360], ['ទូរស័ព្ទ', 412, 915]] as const) {
    it(`⛔ «ស្កេន QR (Setup Link)» ${device} ${width}×${height} ➜ «បោះបង់» និងរូបកាមេរ៉ានៅលើអេក្រង់ដោយមិនអូស`, async () => {
        const context = await browser.newContext({ viewport: { width, height } });
        try {
            for (const [w, h] of [[0, 0], [640, 480], [480, 640]]) {
                const page = await context.newPage();
                await page.route('http://127.0.0.1:38138/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>' }));
                await page.goto('http://127.0.0.1:38138/');
                await page.addStyleTag({ content: css });
                await page.addScriptTag({ content: bundle });
                await page.evaluate(([a, b]) => (window as any).lab.qr(a, b), [w, h]);
                await page.waitForFunction((want) => { const v = document.getElementById('configQrVideo') as HTMLVideoElement; return !!v && v.clientHeight > 0 && v.videoWidth === want; }, w, { timeout: 8000 });
                await page.waitForTimeout(350);
                const seen = await page.evaluate(() => {
                    const outer = document.querySelector('#configQrScanModal .modal-content')!;
                    const o = outer.getBoundingClientRect();
                    const inside = (el: Element) => { const r = el.getBoundingClientRect(); return r.top >= o.top - 1 && r.bottom <= Math.min(o.bottom, innerHeight) + 1; };
                    return { cancel: inside(outer.querySelector('.btn-cancel')!), picture: inside(document.getElementById('configQrVideo')!), tall: document.getElementById('configQrVideo')!.clientHeight >= 116 };
                });
                expect([w, h, seen]).toEqual([w, h, { cancel: true, picture: true, tall: true }]);
                await page.close();
            }
        } finally { await context.close(); }
    }, 30000);
}
