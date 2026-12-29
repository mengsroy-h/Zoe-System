// @vitest-environment node
/**
 * A869 · ចុច ២ ដងជាប់គ្នា ៖ ការចុចទី ១ បិទ ឬបើកផ្ទាំង (ឬដកជួរ) ➜ ការចុចទី ២ ធ្លាក់លើអ្វីដែលមកជំនួសនៅក្រោមម្រាម។ វាស់មុនកែ (Chromium ពិត) ៖
 *        «បិទ» របស់ផ្ទាំង ➜ «📞 ខល» របស់អតិថិជនផ្សេង · «✅ បិទ» ក្នុងបញ្ជី Barcode ➜ ផ្ទាំងសួរបើកហើយបិទភ្លាម (ចុច ២ ដងមិនដែលបានការ) ·
 *        «✕» ក្នុងជួរស្កេន ➜ Barcode ២ បាត់ស្ងាត់ៗ។
 * តេស្តប្រើម្រាម (CDP) និង mouse ពិត លើ component · CSS · `startGlobalDismissals()` ពិត។ ខ្សែបញ្ច្រាស ៖ ចុចប៊ូតុងដដែល ២ ដង · ចុចកន្លែងផ្សេង ·
 *        ចុចក្រោយឃើញផ្ទាំងថ្មី · អូស · ក្តារចុច ត្រូវដើរដដែល។
 * ម៉ាស៊ីនយឺត ៖ `twice()` អានម៉ោងពិតនៃការចុចទាំង ២ ក្នុងទំព័រ ➜ យឺតជាង `FAST_GAP_MS` = មិនមែនការចុច ២ ដងទៀតទេ ➜ `withLab()` ធ្វើករណីនោះឡើងវិញពីដើម។
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

let browser: Browser;
let bundle: string;
const css = ['app.css', 'react-root.css', 'native.css', 'theme-dark.css'].map((name) => fs.readFileSync(path.resolve('src/styles', name), 'utf8')).join('\n');
const CODES = Array.from({ length: 30 }, (_, i) => 'QUEUE00' + (10 + i));
const FAST_GAP_MS = 330;
const SLOW_MACHINE_TRIES = 6;
class TooSlow extends Error {}

beforeAll(async () => {
    const built = await build({
        stdin: {
            contents: `
                import { createElement } from 'react';
                import { createRoot } from 'react-dom/client';
                import { flushSync } from 'react-dom';
                import { startGlobalDismissals } from './src/app/lifecycle/boot';
                import { createLifecycleScope } from './src/platform/lifecycle-scope';
                import { AskModal } from './src/app/components/modals/AskModal';
                import { CallMarkModal } from './src/app/components/modals/CallMarkModal';
                import { ScanQueueModal } from './src/app/components/modals/ScanQueueModal';
                import { ViewListModal } from './src/app/components/modals/ViewListModal';
                import { dataState, uiState } from './src/core/state';
                import { modalIsOpen, openModalIds } from './src/core/modals';
                import { openViewListModal } from './src/features/barcode-ops';
                import { enqueueScannedBarcodes, openScanQueueModal, scanQueueState } from './src/features/scan-queue';
                import { closeModal, openModalHelper } from './src/ui/modal';
                import { connectAppCalls } from './src/app/lifecycle/app-calls'; connectAppCalls();
                const day = '2026-12-23';
                window.under = [];
                window.downs = [];
                window.addEventListener('pointerdown', (e) => window.downs.push(e.timeStamp), true);
                export function start(count) {
                    dataState.scanHistory = [{ id: 'L1', phone: '012345678', cod: 5, dod: 1, price: 6, count, isClosed: false, scanDate: day, createdAt: Date.now(),
                        barcodes: Array.from({ length: count }, (_, i) => ({ code: 'SPXKH0277100' + (10000 + i), cod: 5, dod: 1, locker: 'A1', isClosed: false, isDeducted: false, createdAt: Date.now(), time: '09:00:00 (' + day + ')' })) }];
                    const page = createElement('button', { id: 'under', style: { position: 'fixed', inset: 0, width: '100%', height: '100%' }, onClick: () => window.under.push('row') }, '');
                    const near = ['near1', 'near2'].map((id, i) => createElement('button', { id, key: id, style: { position: 'fixed', left: 20 + 32 * i, top: 20, width: 30, height: 30 }, onClick: () => window.under.push(id) }));
                    const field = createElement('input', { id: 'field', style: { position: 'fixed', left: -500, top: 0, width: 80, height: 40 } });
                    flushSync(() => createRoot(document.getElementById('root')).render(createElement('div', null, page, near, field, createElement(ViewListModal), createElement(AskModal), createElement(CallMarkModal), createElement(ScanQueueModal))));
                    startGlobalDismissals(createLifecycleScope());
                }
                export const openList = () => openViewListModal('L1');
                export const openQueue = (codes) => { enqueueScannedBarcodes(codes); openScanQueueModal(); };
                export const queued = () => scanQueueState.rows.map((row) => row.code);
                export const openMark = () => openModalHelper('callMarkModal');
                export const close = (id) => closeModal(id);
                export const shown = () => openModalIds().filter((id) => modalIsOpen(id));
                export const slowRow = (ms) => {
                    const row = document.createElement('button');
                    row.id = 'slow';
                    row.style.cssText = 'position:fixed;left:60px;top:300px;width:200px;height:60px;z-index:5';
                    row.addEventListener('click', () => { const until = performance.now() + ms; while (performance.now() < until); row.remove(); window.slowDone = performance.now(); });
                    document.body.appendChild(row);
                };
                export const otherChange = (value) => { uiState.customFilterDate = value; };
            `,
            resolveDir: path.resolve('.'),
            loader: 'ts'
        },
        bundle: true, write: false, format: 'iife', globalName: 'lab', jsx: 'automatic',
        loader: { '.css': 'empty', '.png': 'dataurl', '.svg': 'dataurl' },
        define: { __APP_VERSION__: '"test"', __CACHE_VERSION__: '"test"', __FCM_CONFIGURED__: 'false', 'import.meta.env': '{}' }
    });
    bundle = built.outputFiles[0].text;
    browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
}, 30000);

afterAll(async () => { await browser?.close(); });

interface Point { x: number; y: number }
interface Lab { page: Page; press: (x: number, y: number) => Promise<void>; twice: (first: Point, second?: Point, between?: () => Promise<void>) => Promise<void>; shown: () => Promise<string[]>; under: () => Promise<number>; centre: (selector: string) => Promise<{ x: number; y: number }>; call: (name: string, ...args: unknown[]) => Promise<any> }

async function withLab(kind: 'finger' | 'mouse', run: (lab: Lab) => Promise<void>, barcodes = 1): Promise<void> {
    for (let tries = 1; ; tries++) {
        try { await runLab(kind, run, barcodes); return; } catch (error) { if (!(error instanceof TooSlow) || tries >= SLOW_MACHINE_TRIES) throw error; }
    }
}

async function runLab(kind: 'finger' | 'mouse', run: (lab: Lab) => Promise<void>, barcodes: number): Promise<void> {
    const context = await browser.newContext(kind === 'finger' ? { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } });
    try {
        const page = await context.newPage();
        await page.route('http://127.0.0.1:38139/', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>' }));
        await page.goto('http://127.0.0.1:38139/');
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: bundle });
        const call = (name: string, ...args: unknown[]) => page.evaluate(([fn, list]) => (window as any).lab[fn as string](...(list as unknown[])), [name, args] as const);
        await call('start', barcodes);
        const touch = await context.newCDPSession(page);
        const press = async (x: number, y: number) => {
            if (kind === 'mouse') { await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(25); await page.mouse.up(); return; }
            await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
            await page.waitForTimeout(25);
            await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const twice = async (first: Point, second: Point = first, between?: () => Promise<void>) => {
            await press(first.x, first.y);
            await page.waitForTimeout(90);
            if (between) await between();
            await press(second.x, second.y);
            const gap = await page.evaluate(() => { const downs = (window as any).downs as number[]; return downs[downs.length - 1] - downs[downs.length - 2]; });
            if (gap > FAST_GAP_MS) throw new TooSlow('ការចុច ២ ដងឃ្លាតគ្នា ' + Math.round(gap) + 'ms');
        };
        const centre = (selector: string) => page.evaluate((q) => { const r = document.querySelector(q)!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector);
        await run({ page, press, twice, call, centre, shown: () => call('shown'), under: () => page.evaluate(() => (window as any).under.length) });
    } finally { await context.close(); }
}

/** រង់ចាំដោយនាឡិការបស់ទំព័រ រាប់ពីពេលដែលការងារនៃការចុចមុនចប់ ➜ ម៉ាស៊ីនដែលផ្អាកមិនធ្វើឱ្យ «ចុចក្រោយឃើញ» ក្លាយជា «ចុចភ្លាម» */
async function rest(lab: Lab, ms: number): Promise<void> { await lab.page.evaluate((wait) => new Promise<void>((done) => { setTimeout(() => setTimeout(done, wait), 0); }), ms); }
async function settle(lab: Lab): Promise<void> { await rest(lab, 320); }

for (const kind of ['finger', 'mouse'] as const) {
    describe(`A869 · ចុច ២ ដងដោយ ${kind === 'finger' ? 'ម្រាម' : 'mouse'}`, () => {
        it('⛔ «បិទ» របស់ផ្ទាំង ២ ដង ➜ ផ្ទាំងបិទ ហើយប៊ូតុងខាងក្រោយមិនត្រូវចុចទេ', () => withLab(kind, async (lab) => {
            await lab.call('openMark');
            await settle(lab);
            const at = await lab.centre('#callMarkModal .btn-cancel');
            await lab.twice(at, { x: at.x + 3, y: at.y - 4 });
            await settle(lab);
            expect({ shown: await lab.shown(), under: await lab.under() }).toEqual({ shown: [], under: 0 });
        }), 60000);

        it('⛔ «✅ បិទ» ក្នុងបញ្ជី Barcode ២ ដង ➜ ផ្ទាំងសួរនៅបើក (ការចុចទី ២ មិនឆ្លើយជំនួសទេ)', () => withLab(kind, async (lab) => {
            await lab.call('openList');
            await settle(lab);
            const seen = await lab.centre('#viewListModal .btn-toggle-bc-close');
            await lab.press(seen.x, seen.y);
            await settle(lab);
            const answer = await lab.page.evaluate(() => { const r = document.querySelector('#askCancelBtn')!.getBoundingClientRect(); return { left: r.left, right: r.right, y: r.top + r.height / 2 }; });
            await lab.call('close', 'askModal');
            await settle(lab);
            const spot = await lab.page.evaluate(({ left, right, y }) => {
                const list = document.querySelector('#viewListModal .table-responsive')!;
                for (let top = 0; top <= list.scrollHeight - list.clientHeight; top += 8) {
                    list.scrollTop = top;
                    for (let x = left + 6; x <= right - 6; x += 6) {
                        const hit = document.elementFromPoint(x, y);
                        if (hit && hit.closest('.btn-toggle-bc-close')) return { x, y };
                    }
                }
                return null;
            }, answer);
            expect(spot, 'ប៊ូតុងក្នុងបញ្ជីត្រូវត្រួតលើ «ត្រឡប់ក្រោយ» ទើបការវាស់មានន័យ').not.toBeNull();
            await settle(lab);
            await lab.twice(spot!);
            await settle(lab);
            expect(await lab.shown()).toEqual(['viewListModal', 'askModal']);
            await lab.press((answer.left + answer.right) / 2, answer.y);
            await settle(lab);
            expect(await lab.shown()).toEqual(['viewListModal']);
        }, 24), 60000);

        it('⛔ «✕» ក្នុងជួរស្កេន ២ ដង ➜ ដកតែ Barcode មួយ', () => withLab(kind, async (lab) => {
            await lab.call('openQueue', CODES);
            await settle(lab);
            expect(await lab.call('queued')).toEqual(CODES);
            const at = await lab.centre('#scanQueueModal .scan-queue-row .scan-queue-actions button:last-child');
            await lab.twice(at, at, async () => {
                const replaced = await lab.page.waitForFunction(([x, y, next]) => { const button = document.elementFromPoint(Number(x), Number(y))?.closest('.scan-queue-btn'); return !!button && String(button.getAttribute('aria-label')).includes(String(next)); }, [at.x, at.y, CODES[1]] as const, { timeout: 5000 }).then(() => true, () => false);
                expect(replaced, 'ជួរបន្ទាប់ត្រូវរំកិលមកក្រោមម្រាម ទើបការវាស់មានន័យ').toBe(true);
            });
            await settle(lab);
            expect(await lab.call('queued')).toEqual(CODES.slice(1));
        }), 60000);

        it('ខ្សែបញ្ច្រាស ៖ ប៊ូតុងដដែលនៅដដែល ➜ ចុចលឿន ៣ ដងបានទាំង ៣', () => withLab(kind, async (lab) => {
            for (let i = 0; i < 3; i++) { await lab.press(200, 400); await lab.page.waitForTimeout(60); }
            await settle(lab);
            expect(await lab.under()).toBe(3);
        }), 60000);

        it('ខ្សែបញ្ច្រាស ៖ បិទផ្ទាំង រួចចុចកន្លែងផ្សេងភ្លាម ឬកន្លែងដដែលក្រោយឃើញ ➜ បានការ', () => withLab(kind, async (lab) => {
            await lab.call('openMark');
            await settle(lab);
            const at = await lab.centre('#callMarkModal .btn-cancel');
            await lab.press(at.x, at.y);
            await lab.page.waitForTimeout(60);
            await lab.press(at.x, at.y > 300 ? at.y - 200 : at.y + 200);
            await settle(lab);
            expect(await lab.under()).toBe(1);
            await lab.call('openMark');
            await settle(lab);
            await lab.press(at.x, at.y);
            await rest(lab, 520);
            await lab.press(at.x, at.y);
            await settle(lab);
            expect({ shown: await lab.shown(), under: await lab.under() }).toEqual({ shown: [], under: 2 });
        }), 60000);

        it('⛔ ផ្ទាំងបើកយឺត (300ms ក្រោយការចុច) ➜ ការចុចទី ២ ដែលមកភ្លាមក្រោយផ្ទាំងបើក មិនបិទវាទេ', () => withLab(kind, async (lab) => {
            await lab.call('openMark');
            await settle(lab);
            const at = await lab.centre('#callMarkModal .btn-cancel');
            await lab.call('close', 'callMarkModal');
            await rest(lab, 520);
            await lab.press(at.x, at.y);
            await lab.page.waitForTimeout(300);
            const opened = await lab.page.evaluate(() => { (window as any).lab.openMark(); return performance.now(); });
            await lab.page.waitForTimeout(120);
            await lab.press(at.x, at.y);
            const downs: number[] = await lab.page.evaluate(() => (window as any).downs.slice(-2));
            expect(downs[1] - downs[0], 'ការចុចទី ២ ត្រូវហួសពេលរបស់ការចុចទី ១ ទើបការវាស់មានន័យ').toBeGreaterThan(400);
            if (downs[1] - opened > FAST_GAP_MS) throw new TooSlow('ការចុចទី ២ មកក្រោយផ្ទាំងបើក ' + Math.round(downs[1] - opened) + 'ms');
            await settle(lab);
            expect({ shown: await lab.shown(), under: await lab.under() }).toEqual({ shown: ['callMarkModal'], under: 1 });
        }), 60000);

        it('⛔ ការចុចទី ២ ធ្លាក់លើប្រអប់វាយខាងក្រោយ ➜ មិន focus (ក្តារចុចមិនលោតឡើង) · ចុចក្រោយឃើញ ➜ focus', () => withLab(kind, async (lab) => {
            const focused = () => lab.page.evaluate(() => (document.activeElement as HTMLElement | null)?.id || '');
            await lab.call('openMark');
            await settle(lab);
            const at = await lab.centre('#callMarkModal .btn-cancel');
            await lab.page.evaluate(({ x, y }) => { Object.assign(document.getElementById('field')!.style, { left: x - 40 + 'px', top: y - 20 + 'px' }); }, at);
            await lab.twice(at);
            await settle(lab);
            expect({ shown: await lab.shown(), focused: await focused() === 'field' }).toEqual({ shown: [], focused: false });
            await rest(lab, 200);
            await lab.press(at.x, at.y);
            await settle(lab);
            expect(await focused()).toBe('field');
        }), 60000);

        it('⛔ ឧបករណ៍យឺត ៖ ការចុចទី ១ ធ្វើការ 420ms រួចជួរបាត់ ➜ ការចុចទី ២ ដែលមកភ្លាមក្រោយជួរបាត់ មិនចុចអ្វីខាងក្រោយ', () => withLab(kind, async (lab) => {
            await lab.call('slowRow', 420);
            await lab.press(160, 330);
            await lab.page.waitForFunction(() => (window as any).slowDone);
            await lab.page.waitForTimeout(40);
            await lab.press(160, 330);
            const [first, second, done]: number[] = await lab.page.evaluate(() => [...(window as any).downs.slice(-2), (window as any).slowDone]);
            expect(second - first, 'ការចុចទី ២ ត្រូវហួសពេលរបស់ការចុចទី ១ ទើបការវាស់មានន័យ').toBeGreaterThan(400);
            if (second - done > FAST_GAP_MS) throw new TooSlow('ការចុចទី ២ មកក្រោយជួរបាត់ ' + Math.round(second - done) + 'ms');
            await settle(lab);
            expect(await lab.under()).toBe(0);
        }), 60000);

        it('ខ្សែបញ្ច្រាស ៖ ទិន្នន័យផ្សេងប្រែក្រោយផ្ទាំងបិទ ➜ ចុចលើអ្វីដែលឃើញយូរហើយ នៅតែបានការ', () => withLab(kind, async (lab) => {
            await lab.call('openMark');
            await settle(lab);
            const at = await lab.centre('#callMarkModal .btn-cancel');
            await lab.press(at.x, at.y);
            await rest(lab, 420);
            await lab.call('otherChange', '2026-12-21');
            await lab.page.waitForTimeout(60);
            await lab.press(at.x, at.y);
            await settle(lab);
            expect({ shown: await lab.shown(), under: await lab.under() }).toEqual({ shown: [], under: 1 });
        }), 60000);

        it('ខ្សែបញ្ច្រាស ៖ ប៊ូតុងតូច ២ ជាប់គ្នា ចុចលឿនមួយម្តង ➜ បានទាំង ២ (គ្មានអ្វីរំកិលក្រោមម្រាម)', () => withLab(kind, async (lab) => {
            await lab.twice({ x: 35, y: 35 }, { x: 67, y: 35 });
            await settle(lab);
            expect(await lab.page.evaluate(() => (window as any).under)).toEqual(['near1', 'near2']);
        }), 60000);

        it('ខ្សែបញ្ច្រាស ៖ ក្រោយការចុចទី ២ ត្រូវរំលង ➜ ក្តារចុច និងការចុចបន្ទាប់ដើរធម្មតា', () => withLab(kind, async (lab) => {
            await lab.call('openMark');
            await settle(lab);
            const at = await lab.centre('#callMarkModal .btn-cancel');
            await lab.twice(at);
            await lab.page.focus('#under');
            await lab.page.keyboard.press('Enter');
            expect(await lab.under()).toBe(1);
            await settle(lab);
            await lab.press(at.x, at.y);
            await settle(lab);
            expect(await lab.under()).toBe(2);
        }), 60000);
    });
}
