// Temporary QA lab: fake data only, never merged.
import { serveFont } from './fonts.mjs';
import { saveAllFunctions, watchFunctions } from './cov.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDir } from '../scripts/serve.mjs';
import { FAKE_SDK, LICENSE_STUB, seedData } from '../scripts/fake-firebase.mjs';
import { termsSeed } from '../scripts/terms-seed.mjs';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../ZoeW');
const require = createRequire(path.join(ROOT, 'package.json'));
export const pw = (() => { try { return require(process.env.LAB_PW || '/opt/node-tools/node_modules/playwright'); } catch { return require('playwright-core'); } })();
const TERMS = termsSeed(ROOT);
const srv = await serveDir(path.join(ROOT, process.env.LAB_DIST || 'dist'));
export const HOST = process.env.LAB_HOST || '127.0.0.1';
export const url = `http://${HOST}:${srv.port}/index.html`;
const CONFIG = JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' });
const UA = {
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
    android: 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
    atab: 'Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    adesk: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
};
export const DEV = {
    'pc-chrome': { b: 'chromium', w: 1366, h: 768 },
    'pc-firefox': { b: 'firefox', w: 1366, h: 768 },
    'pc-safari': { b: 'webkit', w: 1440, h: 900 },
    'pc-1920': { b: 'chromium', w: 1920, h: 1080 },
    'iphone': { b: 'webkit', w: 393, h: 852, ua: UA.iphone, touch: true, standalone: true },
    'iphone-tab': { b: 'webkit', w: 393, h: 659, ua: UA.iphone, touch: true, standalone: false },
    'iphone-se': { b: 'webkit', w: 375, h: 667, ua: UA.iphone, touch: true, standalone: true },
    'iphone-land': { b: 'webkit', w: 852, h: 393, ua: UA.iphone, touch: true, standalone: true },
    'ipad': { b: 'webkit', w: 820, h: 1180, ua: UA.ipad, touch: true, standalone: true, mac: true },
    'ipad-land': { b: 'webkit', w: 1180, h: 820, ua: UA.ipad, touch: true, standalone: true, mac: true },
    'android': { b: 'chromium', w: 412, h: 915, ua: UA.android, touch: true },
    'android-sm': { b: 'chromium', w: 360, h: 640, ua: UA.android, touch: true },
    'android-land': { b: 'chromium', w: 800, h: 360, ua: UA.android, touch: true },
    'atab': { b: 'chromium', w: 800, h: 1280, ua: UA.atab, touch: true },
    'atab-land': { b: 'chromium', w: 1280, h: 800, ua: UA.atab, touch: true },
    'atab-desk': { b: 'chromium', w: 1280, h: 800, ua: UA.adesk, touch: true }
};
export function dayKey(ms) {
    const d = new Date(ms + 7 * 3600000);
    return d.toISOString().slice(0, 10);
}
export function bigSeed(rows = 60) {
    const now = Date.now();
    const s = JSON.parse(JSON.stringify(seedData(now)).replaceAll('2026-09-22', dayKey(now)).replaceAll('2026-09', dayKey(now).slice(0, 7)));
    for (let n = 0; n < rows; n++) {
        const id = 'g' + String(n).padStart(3, '0');
        const code = '7710000' + String(1000 + n);
        const at = now - 7200000 - n * 60000;
        s.zoew_scan_history_cod_dod[id] = { id, phone: '01' + String(2000000 + n * 137), cod: n % 3 ? 5.5 : 0, dod: n % 4 ? 0 : 1.25, price: 0, count: 1, isClosed: false, isCalled: false,
            barcodes: [{ code, cod: n % 3 ? 5.5 : 0, dod: n % 4 ? 0 : 1.25, locker: 'A' + (n % 9 + 1), isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: at, time: `09:00:00 (${dayKey(now)})` }],
            time: `09:00:00 (${dayKey(now)})`, scanDate: dayKey(now), createdAt: at };
        s.zoew_scan_history_cod_dod[id].price = s.zoew_scan_history_cod_dod[id].cod + s.zoew_scan_history_cod_dod[id].dod;
        s.zoew_barcode_registry[code] = id;
    }
    return s;
}
const live = new Map();
export async function browserOf(name) {
    if (!live.has(name)) live.set(name, await pw[name].launch(Object.assign({ headless: process.env.LAB_HEADED !== '1' }, name === 'chromium' ? { args: ['--no-sandbox', '--font-render-hinting=none'], ...(process.env.LAB_BARS === '1' ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}) } : {})));
    return live.get(name);
}
export async function closeAll() { await saveAllFunctions(); for (const b of live.values()) await b.close(); srv.server.close(); }
export async function open(devName, { storage = {}, dark = false, rows = 60, seed, w, h, init, dpr = Number(process.env.LAB_DPR || 1) } = {}) {
    const d = DEV[devName];
    const br = await browserOf(d.b);
    const o = { viewport: { width: w || d.w, height: h || d.h }, deviceScaleFactor: dpr, colorScheme: dark ? 'dark' : 'light', locale: 'km-KH', timezoneId: 'Asia/Phnom_Penh', serviceWorkers: 'block' };
    if (d.ua) o.userAgent = d.ua;
    if (d.touch) o.hasTouch = true;
    if (d.touch && d.b !== 'firefox') o.isMobile = true;
    const ctx = await br.newContext(o);
    const page = await ctx.newPage(); await slowCpu(ctx, page, d.b);
    const errors = [];
    const dialogs = [];
    page.on('pageerror', (e) => errors.push(String(e.message)));
    page.on('dialog', async (x) => { dialogs.push(x.type() + ':' + x.message().slice(0, 60)); if (process.env.LAB_HEADED === '1') return; if (page.__acceptDialogs) await x.accept(); else await x.dismiss(); });
    await page.route('**', async (r) => {
        const u = r.request().url();
        if (await serveFont(r, u)) return;
        if (u.includes('/license-verify.js')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
        return u.includes('127.0.0.1') || u.startsWith(`http://${HOST}:`) ? r.continue() : r.abort();
    });
    const store = Object.assign({ zoew_firebase_config: CONFIG, zoe_active_locker: 'A5', [TERMS.key]: TERMS.version }, storage);
    await page.addInitScript(`(() => { if (location.protocol === 'about:') return; const s = ${JSON.stringify(store)}; for (const k in s) if (window.localStorage.getItem(k) === null) window.localStorage.setItem(k, s[k]); })();`);
    if (d.standalone !== undefined) await page.addInitScript(`Object.defineProperty(navigator, 'standalone', { value: ${d.standalone}, configurable: true });`);
    if (d.mac) await page.addInitScript(`Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true }); Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });`);
    if (d.touch && !d.mac) await page.addInitScript(`Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });`);
    if (init) await page.addInitScript(init);
    await page.addInitScript('(' + FAKE_SDK.toString() + ')(' + JSON.stringify(seed || bigSeed(rows)) + ');');
    await watchFunctions(page, d.b); await page.goto(url, { waitUntil: 'load' });
    // no graphics card on the test machine: the blur behind a dialog takes a second per frame in desktop WebKit
    if (d.b === 'webkit' && (w || d.w) >= 992) await page.addStyleTag({ content: '.modal, .modal::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' });
    await page.waitForTimeout(2200);
    return { ctx, page, errors, dialogs, dev: d, name: devName };
}
export async function press(s, sel) {
    if (s.dev.touch) await s.page.locator(sel).first().tap({ timeout: 15000 });
    else await s.page.locator(sel).first().click({ timeout: 15000 });
}
export async function scan(page, code, { gap = 6, suffix = 'Enter' } = {}) {
    for (const c of code) { await page.keyboard.press(/[a-z]/.test(c) ? c : (/[A-Z]/.test(c) ? 'Shift+Key' + c : (/[0-9]/.test(c) ? 'Digit' + c : c))); if (gap) await page.waitForTimeout(gap); }
    if (suffix) await page.keyboard.press(suffix);
}
// LAB_CPU=4: a phone four times slower than this machine (Chromium only)
export async function slowCpu(ctx, page, engine) { const rate = Number(process.env.LAB_CPU || 1); if (rate <= 1 || engine !== 'chromium') return; const c = await ctx.newCDPSession(page); await c.send('Emulation.setCPUThrottlingRate', { rate }); }
export const active = (page) => page.evaluate(() => { const e = document.activeElement; return e ? (e.id ? '#' + e.id : e.tagName + '.' + String(e.className || '').split(' ').join('.')) : null; });
export const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('.toast-container > *')].map((t) => t.textContent.trim().slice(0, 140)));
export const modals = (page) => page.evaluate(() => [...document.querySelectorAll('.modal')].filter((m) => getComputedStyle(m).display !== 'none').map((m) => m.id));
export async function sheet(title, shots, cols = 4, cell = 340) {
    const br = await browserOf(process.env.LAB_ENGINE || 'chromium');
    const p = await (await br.newContext({ viewport: { width: cols * (cell + 10) + 10, height: 600 }, deviceScaleFactor: 1 })).newPage();
    const html = `<body style="margin:0;background:#888;font:14px sans-serif"><div style="display:flex;flex-wrap:wrap;gap:10px;padding:10px">` + shots.map(([n, buf]) => `<div style="width:${cell}px;background:#fff"><b>${n}</b><br><img style="width:100%" src="data:image/jpeg;base64,${buf.toString('base64')}"></div>`).join('') + '</div></body>';
    await p.setContent(html); await p.waitForTimeout(200);
    const out = await p.screenshot({ fullPage: true, type: 'jpeg', quality: 62 });
    await p.context().close();
    emit(title, out);
}
export function emit(title, buf) {
    const b = buf.toString('base64');
    console.log(`@@IMG ${title} ${buf.length}`);
    for (let i = 0; i < b.length; i += 6000) console.log('@@D ' + b.slice(i, i + 6000));
    console.log('@@END ' + title);
}
export const shot = (page, opt = {}) => page.screenshot(Object.assign({ type: 'jpeg', quality: 70 }, opt));
export async function step(title, fn) {
    console.log('\n## ' + title);
    try { await fn(); } catch (e) { process.exitCode = 1; console.log('FAIL  threw in ' + title + ' :: ' + String((e && e.message) || e).split('\n').slice(0, 3).join(' | ')); }
}
