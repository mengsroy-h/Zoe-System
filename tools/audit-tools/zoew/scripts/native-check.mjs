/**
 * សាក App Android (Capacitor) **ក្នុង Chromium** ជាមួយ bridge native ក្លែង ៖
 * គ្មាន Android SDK/emulator នៅទីនេះ ➜ តេស្តនេះចាក់ `window.Capacitor` +
 * `window.androidBridge` ដូច `native-bridge.js` ពិតរបស់ Capacitor (ទម្រង់
 * `PluginHeaders` · `nativePromise` · `nativeCallback`) ➜ `@capacitor/core` និង
 * plugin ពិតដើរផ្លូវ native ដដែល ហើយតេស្តអាន **ការហៅ native** ដែល App ផ្ញើ។
 *
 * ⛔ អ្វីដែលវាវាស់ ៖ ផ្លូវ JS ទាំងអស់ដល់ព្រំដែន bridge (ការហៅ · អាគុយម៉ង់ ·
 *    ការឆ្លើយតបនៃ App)។ ⛔ អ្វីដែលវា **មិនវាស់** ៖ កូដ Java របស់ plugin ·
 *    WebView ពិតរបស់ Android · Keystore ➜ ត្រូវសាកលើទូរស័ព្ទពិត (`docs/zoew/ANDROID.md`)។
 *
 *   node scripts/native-check.mjs
 */
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDir } from './serve.mjs';
import { FAKE_SDK, HARNESS_CLOCK_START, LICENSE_STUB, seedData } from './fake-firebase.mjs';
import { FAKE_BRIDGE, RESPOND_DEFAULT } from './fake-capacitor.mjs';
import { termsSeed } from './terms-seed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../ZoeW');
const OUT = path.join(ROOT, '.native-check-dist');
const CONFIG = JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' });
const PIN = '2468';
const PIN_HASH = 'pbkdf2:' + pbkdf2Sync(PIN, 'zoeadmin_pin_verify_v2', 150000, 32, 'sha256').toString('hex');
const TERMS = termsSeed(ROOT);
const NATIVE_RECORD = JSON.stringify({ mode: 'native', credentialId: 'zoew.biometric.pin.v1', wrapped: { iv: '', data: '' } });

execFileSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'android', '--outDir', OUT, '--logLevel', 'error'], { cwd: ROOT, stdio: 'inherit' });

const fails = [];
let passes = 0;
const ok = (label, cond, got) => {
    if (cond) { passes++; console.log('   ✅ ' + label); }
    else { fails.push(label); console.log('   ❌ ' + label + (got !== undefined ? '  ➜ ' + JSON.stringify(got) : '')); }
};

const browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const srv = await serveDir(OUT);
const seed = seedData();

async function session({ native = true, storage = {}, session: sess = {}, respond = RESPOND_DEFAULT, safeAreaTop = 0, safeAreaBottom = 0, data = seed } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 414, height: 896 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const errors = [];
    const requests = [];
    page.on('pageerror', (e) => errors.push(String(e.message)));
    page.on('request', (r) => requests.push(r.url()));
    await page.route('**', (r) => {
        const u = r.request().url();
        if (u.includes('/license-verify.js')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
        return u.includes('127.0.0.1') ? r.continue() : r.abort();
    });
    await page.addInitScript(`window.addEventListener('unhandledrejection', (e) => { (window.__rejections ||= []).push(String((e.reason && e.reason.message) || e.reason)); });`);
    if (native) {
        await page.addInitScript('(' + FAKE_BRIDGE.toString() + ')();');
        await page.addInitScript('(' + respond.toString() + ')();');
    }
    const store = Object.assign({ zoew_firebase_config: CONFIG, zoe_active_locker: 'A5', [TERMS.key]: TERMS.version }, storage);
    await page.addInitScript(`(() => { const s = ${JSON.stringify(store)}; for (const k in s) window.localStorage.setItem(k, s[k]);
        const t = ${JSON.stringify(sess)}; for (const k in t) window.sessionStorage.setItem(k, t[k]); })();`);
    await page.addInitScript('(' + FAKE_SDK.toString() + ')(' + JSON.stringify(data) + ');');
    await page.clock.install({ time: HARNESS_CLOCK_START });
    /* ⛔ WebView ពេញអេក្រង់ ៖ `env(safe-area-inset-top)` ពិតតាម CDP (មិនមែន CSS ក្លែង) ➜ navbar ·
       ធាតុវាស់ ទទួល padding ដូចលើទូរស័ព្ទ។ session CDP ត្រូវរស់ពេញសេណារីយ៉ូ (ការ override ជារបស់វា)។ */
    if (safeAreaTop || safeAreaBottom) {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: safeAreaTop, bottom: safeAreaBottom } });
    }
    await page.goto(`http://127.0.0.1:${srv.port}/index.html`, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    return { ctx, page, errors, requests };
}

async function scenario(title, fn) {
    console.log('\n' + title);
    try {
        await fn();
    } catch (e) {
        ok(`${title} ៖ សេណារីយ៉ូរត់ចប់ (គ្មានការគាំង)`, false, String(e && e.message || e).split('\n')[0]);
    }
}

const calls = (page, plugin, method) => page.evaluate(([p, m]) => (window.__nativeCalls || []).filter((c) => c.plugin === p && (!m || c.method === m)), [plugin, method]);
const fire = (page, plugin, event, data) => page.evaluate(([p, e, d]) => window.__fireNative(p, e, d), [plugin, event, data || {}]);

async function pull(page, distance, fromY) {
    const point = await page.evaluate((fromY) => {
        const pages = document.getElementById('appPages');
        const r = pages.getBoundingClientRect();
        const y0 = typeof fromY === 'number' ? fromY : r.top + 40;
        for (let y = y0; y < y0 + 220; y += 12) {
            for (let x = 40; x < r.right - 40; x += 30) {
                const el = document.elementFromPoint(x, y);
                if (el && pages.contains(el) && !el.closest('input, textarea, select, button, a, .app-navbar, .page-tabbar')) return { x, y };
            }
        }
        return null;
    }, fromY);
    if (!point) return false;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y }] });
    for (let d = 6; d <= distance; d += 6) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y + d }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    return true;
}

/**
 * ⛔ គំរូនៃច្បាប់ latch របស់ Chromium (WebView របស់ Android) ៖ `touchmove`
 *    ដំបូងដែល **មិនត្រូវ preventDefault** ចាប់ផ្តើមការរមូរ (overscroll នៅកំពូល)
 *    ➜ `touchmove` បន្ទាប់ទាំងអស់ `cancelable: false`។ touch ក្លែងរបស់ CDP ក្នុង
 *    Chromium desktop មិនអនុវត្តច្បាប់នេះនៅកំពូលទេ (វាស់រួច ៖ mutation «ដកការ
 *    ចាប់មុន slop» រស់រាន `pull()`) ➜ សេណារីយ៉ូនេះបញ្ជូន TouchEvent ដោយផ្ទាល់
 *    តាមច្បាប់នោះ។ move ដំបូងឈរត្រឹម 12px (ក្រោយ slop របស់ Chromium)។
 */
async function pullWithChromiumLatch(page, distance) {
    return page.evaluate((distance) => {
        const pages = document.getElementById('appPages');
        const r = pages.getBoundingClientRect();
        let point = null;
        for (let y = r.top + 40; y < r.top + 260 && !point; y += 12) {
            for (let x = 40; x < r.right - 40; x += 30) {
                const el = document.elementFromPoint(x, y);
                if (el && pages.contains(el) && !el.closest('input, textarea, select, button, a, .app-navbar, .page-tabbar')) { point = { x, y, el }; break; }
            }
        }
        if (!point) return { found: false };
        const make = (type, y, cancelable) => {
            const t = new Touch({ identifier: 7, target: point.el, clientX: point.x, clientY: y, pageX: point.x, pageY: y });
            const live = type === 'touchend' ? [] : [t];
            return new TouchEvent(type, { bubbles: true, cancelable, composed: true, touches: live, targetTouches: live, changedTouches: [t] });
        };
        point.el.dispatchEvent(make('touchstart', point.y, true));
        let latched = false;
        let latchedAt = null;
        for (let d = 12; d <= distance; d += 6) {
            const ev = make('touchmove', point.y + d, !latched);
            point.el.dispatchEvent(ev);
            if (!latched && !ev.defaultPrevented) { latched = true; latchedAt = d; }
        }
        point.el.dispatchEvent(make('touchend', point.y + distance, !latched));
        return { found: true, latchedAt };
    }, distance);
}

async function closeSession(s, label) {
    const rejections = await s.page.evaluate(() => window.__rejections || []).catch(() => []);
    ok(`${label} ៖ គ្មានកំហុស runtime`, s.errors.length === 0 && rejections.length === 0, [...s.errors, ...rejections]);
    await s.ctx.close();
}

/* ── ១. boot លើ native ─────────────────────────────────────────────── */
await scenario('១. boot លើ Android native', async () => {
    const s = await session();
    const { page } = s;
    const info = await page.evaluate(async () => ({
        nativeClass: document.documentElement.classList.contains('native-android'),
        ptr: !!document.querySelector('.ptr-indicator'),
        swRegs: navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : -1,
        overscroll: getComputedStyle(document.body).overscrollBehaviorY,
        bioUnsupported: (document.getElementById('biometricToggleBtn') || { classList: { contains: () => null } }).classList.contains('is-unsupported'),
        rows: document.querySelectorAll('#historyTableBody tr').length
    }));
    ok('html.native-android (boot-flags មុន stylesheet)', info.nativeClass);
    ok('overscroll របស់ WebView បិទ (native.css)', info.overscroll === 'none', info.overscroll);
    ok('សញ្ញា PTR មានលើ native', info.ptr);
    ok('Service Worker មិនចុះឈ្មោះលើ native', info.swRegs === 0, info.swRegs);
    ok('ទិន្នន័យគូរ (Firebase ក្លែង)', info.rows > 0, info.rows);
    ok('chunk native ត្រូវផ្ទុក', s.requests.some((u) => /native-plugins-.*\.js/.test(u)));
    const app = await calls(page, 'App', 'addListener');
    const events = app.map((c) => c.options.eventName).sort();
    ok('App ៖ ចុះឈ្មោះ backButton · pause · resume', ['backButton', 'pause', 'resume'].every((e) => events.includes(e)), events);
    const bars = await calls(page, 'SystemBars', 'setStyle');
    ok('SystemBars ៖ របាខាងក្រោម LIGHT', bars.some((c) => c.options.bar === 'NavigationBar' && c.options.style === 'LIGHT'), bars);
    ok('SystemBars ៖ របាខាងលើ មិនពេញអេក្រង់ (inset 0) ➜ LIGHT', bars.some((c) => c.options.bar === 'StatusBar' && c.options.style === 'LIGHT'), bars);
    ok('ជីវមាត្រ native ៖ isAvailable ➜ កុងតាក់មិន «មិនគាំទ្រ»', info.bioUnsupported === false && (await calls(page, 'NativeBiometric', 'isAvailable')).length > 0);

    /* ប៊ូតុង Back — ⛔ ម៉ឺនុយ (...) សាកមុនការប្តូរទំព័រ ៖ ក្នុង harness ក្រោយ
       ការប្តូរទំព័រ ការចុច (...) មិនបើកម៉ឺនុយ **ទាំង ZoeW ដើម ទាំង React** (វាស់រួច)
       ➜ វាជាលំដាប់របស់តេស្ត មិនមែនឥរិយាបថ native។ */
    await page.click('.header-more-btn');
    await page.waitForTimeout(150);
    ok('(Back) ម៉ឺនុយ (...) បើក', await page.evaluate(() => document.getElementById('globalMoreMenu').classList.contains('show')));
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(150);
    ok('(Back) ➜ ម៉ឺនុយ (...) បិទ', !(await page.evaluate(() => document.getElementById('globalMoreMenu').classList.contains('show'))));
    await page.click('#navMenuBtn');
    await page.waitForTimeout(200);
    ok('(Back) របា Slide បើក', await page.evaluate(() => document.getElementById('sideDrawer').classList.contains('open')));
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(150);
    ok('(Back) ➜ របា Slide បិទ', !(await page.evaluate(() => document.getElementById('sideDrawer').classList.contains('open'))));
    await page.click('#pageTabEntry');
    await page.waitForTimeout(150);
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(150);
    ok('(Back) ទំព័រស្កេន ➜ ទំព័រទិន្នន័យ', await page.evaluate(() => document.getElementById('pageData').classList.contains('active')));
    ok('(Back) មិនទាន់បង្រួម App ដរាបណាមានអ្វីត្រូវបិទ', (await calls(page, 'App', 'minimizeApp')).length === 0);
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(150);
    ok('(Back) ទំព័រទិន្នន័យ គ្មានស្រទាប់ ➜ បង្រួម App', (await calls(page, 'App', 'minimizeApp')).length === 1);
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(2500);

    /* Export Excel ➜ Filesystem + Share */
    await page.click('#btnFilterAll');
    await page.click('.header-more-btn');
    await page.click('[data-act="moreMenuExport"]');
    await page.waitForTimeout(200);
    await page.click('#exportDataModal button:has-text("Excel")');
    await page.waitForTimeout(2500);
    const writes = await calls(page, 'Filesystem', 'writeFile');
    const xlsx = writes.find((c) => /^exports\/.*\.xlsx$/.test(c.options.path));
    ok('Export Excel ៖ សរសេរចូល cache (exports/*.xlsx)', !!xlsx, writes.map((c) => c.options.path));
    ok('Export Excel ៖ ទិន្នន័យ base64 មិនទទេ · directory CACHE', !!xlsx && xlsx.options.data.length > 1000 && xlsx.options.directory === 'CACHE', xlsx && [xlsx.options.data.length, xlsx.options.directory]);
    ok('Export Excel ៖ ឯកសារជា ZIP ពិត (xlsx)', !!xlsx && Buffer.from(xlsx.options.data, 'base64').subarray(0, 2).toString() === 'PK');
    const shares = await calls(page, 'Share', 'share');
    ok('Export Excel ៖ បើកផ្ទាំង Share ជាមួយឯកសារ', shares.length === 1 && Array.isArray(shares[0].options.files) && shares[0].options.files[0].startsWith('file://'), shares);

    /* Export CSV */
    await page.click('.header-more-btn');
    await page.click('[data-act="moreMenuExport"]');
    await page.waitForTimeout(200);
    await page.click('#exportDataModal button:has-text("Google Sheet")');
    await page.waitForTimeout(800);
    const csv = (await calls(page, 'Filesystem', 'writeFile')).find((c) => /\.csv$/.test(c.options.path));
    const csvText = csv ? Buffer.from(csv.options.data, 'base64').toString('utf8') : '';
    ok('Export CSV ៖ សរសេរ .csv (UTF-8 អក្សរខ្មែររក្សាដដែល)', !!csv && /[ក-៿]/.test(csvText), csvText.slice(0, 80));

    /* Export PDF ➜ Printer ➜ resume (ត្រឡប់ពីផ្ទាំងបោះពុម្ព) ➜ សម្អាត */
    const titleBefore = await page.title();
    await page.click('.header-more-btn');
    await page.click('[data-act="moreMenuExport"]');
    await page.waitForTimeout(200);
    await page.click('#exportDataModal button:has-text("PDF")');
    await page.waitForTimeout(800);
    const prints = await calls(page, 'Printer', 'printWebView');
    ok('Export PDF ៖ ហៅ PrintManager (printWebView)', prints.length === 1, prints);
    ok('Export PDF ៖ ចំណងជើងឯកសារ = ឈ្មោះ Export ខណៈបោះពុម្ព', (await page.title()) !== titleBefore, await page.title());
    const locked0 = await page.evaluate(() => document.body.classList.contains('app-locked'));
    await fire(page, 'App', 'resume');
    await page.waitForTimeout(300);
    ok('Export PDF ៖ ត្រឡប់ពីផ្ទាំងបោះពុម្ព (resume) ➜ ចំណងជើងវិញ', (await page.title()) === titleBefore, await page.title());
    ok('Export PDF ៖ គ្មានសោ App ក្លែង (គ្មាន PIN)', locked0 === false);

    /* PTR ៖ តំបន់កេះ · ស្រទាប់បើក · ញ័រ (សំណើម្ចាស់គម្រោង) */
    const noReload = () => page.waitForEvent('framenavigated', { timeout: 3000 }).then(() => false, () => true);
    await page.evaluate(() => { document.getElementById('appPages').scrollTop = 0; });
    // ⛔ ចំណុចចាប់ផ្តើមត្រូវជាកន្លែងដែល PTR **នឹងកេះពិត** បើគ្មានច្បាប់តំបន់ ៖ តារាងប្រវត្តិ
    //    (នៅកំពូល) ក្រោមតំបន់ ៤០% — មិនមែនប្រអប់ស្វែងរក (ដែល PTR មិនចាប់ទោះយ៉ាងណា)
    const zone = await page.evaluate(() => {
        const tr = document.getElementById('tableResponsive').getBoundingClientRect();
        const bottom = Math.round(window.innerHeight * 0.4);
        return { h: window.innerHeight, bottom, fromY: Math.max(bottom + 20, Math.round(tr.top) + 12) };
    });
    let stayed = noReload();
    ok('PTR ៖ ចាប់ផ្តើមលើតារាងក្រោមតំបន់ខាងលើ (' + zone.fromY + 'px / ' + zone.h + ') ➜ រកចំណុចទាញបាន', await pull(page, 300, zone.fromY));
    ok('PTR ៖ ចាប់ផ្តើមក្រោមតំបន់ខាងលើ ➜ មិនផ្ទុកឡើងវិញ', await stayed);
    ok('PTR ៖ ចាប់ផ្តើមក្រោមតំបន់ខាងលើ ➜ មិនញ័រ', (await calls(page, 'Haptics', 'impact')).length === 0);
    // ⛔ ស្រទាប់បើកដោយ **ការចុចពិត** (build ផលិតកម្មគ្មាន `window.*`)
    await page.click('.header-more-btn');
    await page.click('[data-act="moreMenuExchangeRate"]');
    ok('អត្រាប្រាក់ ៖ សុំកំណត់ PIN មុនបើកប្រអប់កែ', await page.locator('#pinSetupModal').isVisible());
    await page.fill('#newSecurityPinInput', PIN + '15');
    await page.fill('#confirmSecurityPinInput', PIN + '15');
    await page.click('#pinSetupSaveBtn');
    await page.waitForSelector('#exchangeRateModal', { state: 'visible' });
    ok('PTR ៖ ប្រអប់បើកពិត (លក្ខខណ្ឌចាំបាច់)', await page.evaluate(() => document.getElementById('exchangeRateModal').style.display === 'flex'));
    stayed = noReload();
    await pull(page, 300);
    ok('PTR ៖ ប្រអប់បើក ➜ មិនផ្ទុកឡើងវិញ', await stayed);
    await page.keyboard.press('Escape');
    await page.click('.header-more-btn');
    ok('PTR ៖ ម៉ឺនុយ (...) បើកពិត (លក្ខខណ្ឌចាំបាច់)', await page.evaluate(() => document.getElementById('globalMoreMenu').classList.contains('show')));
    stayed = noReload();
    await pull(page, 300);
    ok('PTR ៖ ការប៉ះដែលបិទម៉ឺនុយ (...) ➜ មិនផ្ទុកឡើងវិញ', await stayed);
    ok('PTR ៖ ការប៉ះនោះបិទម៉ឺនុយពិត', await page.evaluate(() => !document.getElementById('globalMoreMenu').classList.contains('show')));
    ok('PTR ៖ ស្រទាប់បើក ➜ មិនញ័រ', (await calls(page, 'Haptics', 'impact')).length === 0);

    /* PTR លើ native ➜ reload */
    await page.evaluate(() => { document.getElementById('appPages').scrollTop = 0; });
    // ⛔ សញ្ញា PTR គូរដោយ React ពី `ptrState` ➜ វាស់ថាវា **ផ្លាស់ទីពិត** និង **ចុះ DOM ក្នុងការ dispatch
    //    ដដែល** ៖ touch ដែល script បញ្ជូន **គ្មាន microtask checkpoint** រវាង listener ➜ ការអាន
    //    `style.transform` ភ្លាមក្រោយ `dispatchEvent()` ឃើញតម្លៃចាស់ បើ React គូរពន្យារ (វាស់រួច ៖
    //    touch របស់ CDP រត់ microtask រវាង listener ➜ mutation «ដក `renderNow`» រស់រាន)។
    //    ចប់ដោយ `touchcancel` ➜ មិនផ្ទុកឡើងវិញ។
    const ptrSync = await page.evaluate(async () => {
        const pages = document.getElementById('appPages');
        const ind = document.querySelector('.ptr-indicator');
        const r = pages.getBoundingClientRect();
        let point = null;
        for (let y = r.top + 40; y < r.top + 260 && !point; y += 12) {
            for (let x = 40; x < r.right - 40; x += 30) {
                const el = document.elementFromPoint(x, y);
                if (el && pages.contains(el) && !el.closest('input, textarea, select, button, a, .app-navbar, .page-tabbar')) { point = { x, y, el }; break; }
            }
        }
        if (!point || !ind) return { found: false };
        const make = (type, y) => {
            const t = new Touch({ identifier: 9, target: point.el, clientX: point.x, clientY: y, pageX: point.x, pageY: y });
            const live = type === 'touchmove' || type === 'touchstart' ? [t] : [];
            return new TouchEvent(type, { bubbles: true, cancelable: true, composed: true, touches: live, targetTouches: live, changedTouches: [t] });
        };
        const frames = [];
        let deferred = 0;
        let ready = false;
        point.el.dispatchEvent(make('touchstart', point.y));
        for (let d = 6; d <= 300; d += 6) {
            point.el.dispatchEvent(make('touchmove', point.y + d));
            const now = ind.style.transform;
            frames.push(now);
            if (/\bready\b/.test(ind.className)) ready = true;
            await new Promise((res) => setTimeout(res, 0));
            if (ind.style.transform !== now) deferred++;
        }
        point.el.dispatchEvent(make('touchcancel', point.y + 300));
        return { found: true, distinct: new Set(frames.filter(Boolean)).size, deferred, ready,
            parkedClass: ind.className, parkedOpacity: ind.style.opacity };
    });
    ok('PTR ៖ សញ្ញា (React · `ptrState`) ផ្លាស់ទីតាមម្រាមដៃ (transform ≥ 10 ស៊ុមខុសគ្នា)', ptrSync.found && ptrSync.distinct >= 10, ptrSync);
    ok('PTR ៖ សញ្ញាចុះ DOM **ក្នុងការ dispatch ដដែល** នៃ `touchmove` (គ្មានការគូរពន្យារ)', ptrSync.found && ptrSync.deferred === 0, ptrSync);
    ok('PTR ៖ ឆ្លងព្រំដែន ➜ class `ready` (ភ្លាម)', ptrSync.ready === true, ptrSync);
    ok('PTR ៖ `touchcancel` ➜ ត្រឡប់ទីតាំងដើម (`snapping` · opacity 0) ភ្លាម', /\bsnapping\b/.test(ptrSync.parkedClass || '') && ptrSync.parkedOpacity === '0', ptrSync);
    const ticksBefore = (await calls(page, 'Haptics', 'impact').catch(() => [])).length;
    await page.evaluate(() => {
        const ind = document.querySelector('.ptr-indicator');
        const log = window.__ptrLog = { classes: [] };
        new MutationObserver(() => { log.classes.push(ind.className); }).observe(ind, { attributes: true, attributeFilter: ['class'] });
    });
    const pullStartedAt = Date.now();
    let reloadedAt = 0;
    const noteReload = () => { if (!reloadedAt) reloadedAt = Date.now(); };
    page.on('framenavigated', noteReload);
    const pulled = await pull(page, 300);
    const releasedAt = Date.now();
    ok('PTR ៖ រកចំណុចទាញបាន', pulled);
    const ptrEnd = await page.evaluate(() => {
        const ind = document.querySelector('.ptr-indicator');
        return { finalClass: ind.className, finalOpacity: ind.style.opacity, finalTransform: ind.style.transform };
    }).catch((e) => ({ error: String(e) }));
    ok('PTR ៖ លែងដៃ ➜ `spinning` · opacity 1 · ឈរនៅ translateY(50px)', /\bspinning\b/.test(ptrEnd.finalClass || '') &&
        ptrEnd.finalOpacity === '1' && ptrEnd.finalTransform === 'translateY(50px)', ptrEnd);
    const ticks = (await calls(page, 'Haptics', 'impact').catch(() => [])).slice(ticksBefore);
    ok('PTR ៖ ឆ្លងព្រំដែន ➜ ញ័រ **ម្តង** (Haptics.impact · LIGHT)', ticks.length === 1 && ticks[0].options.style === 'LIGHT', ticks);
    while (!reloadedAt && Date.now() - releasedAt < 6000) await new Promise((res) => setTimeout(res, 50));
    page.off('framenavigated', noteReload);
    ok('PTR លើ native ៖ ទាញចុះ ➜ ផ្ទុកឡើងវិញ (≤ 6 វិ. ក្រោយលែងដៃ)', reloadedAt !== 0,
        { pullMs: releasedAt - pullStartedAt, reloadAfterReleaseMs: reloadedAt ? reloadedAt - releasedAt : null });
    await page.waitForTimeout(2500);
    ok('PTR ៖ ក្រោយផ្ទុកឡើងវិញ App ចាប់ផ្តើមម្តងទៀត', await page.evaluate(() => document.querySelectorAll('#historyTableBody tr').length > 0));
    await closeSession(s, 'native boot');
});

/* ── ២. ជីវមាត្រ native ៖ ដោះសោ ───────────────────────────────────────── */
await scenario('២. ជីវមាត្រ native ៖ ដោះសោ App', async () => {
    const respond = function () {
        window.__nativeRespond = (plugin, method) => {
            if (plugin === 'NativeBiometric' && method === 'isAvailable') return { isAvailable: true };
            if (plugin === 'NativeBiometric' && method === 'getSecureCredentials') return { username: 'zoew', password: '2468' };
            return undefined;
        };
    };
    const s = await session({ storage: { zoew_security_pin_hash: PIN_HASH, zoew_app_lock_v1: '1', zoew_biometric_unlock_v1: NATIVE_RECORD }, respond });
    const got = await calls(s.page, 'NativeBiometric', 'getSecureCredentials');
    ok('សោពេលបើក ➜ ហៅ BiometricPrompt (server ត្រឹមត្រូវ · ចំណងជើងខ្មែរ)', got.length === 1 && got[0].options.server === 'zoew.biometric.pin.v1' && /ក្រយៅដៃ/.test(got[0].options.reason), got);
    ok('PIN ពី Keystore ត្រឹមត្រូវ ➜ សោដោះ', await s.page.evaluate(() => !document.body.classList.contains('app-locked')));
    await closeSession(s, 'ជីវមាត្រ ok');
});

/* ── ៣. ជីវមាត្រ native ៖ ក្រយៅដៃត្រូវប្តូរ ─────────────────────────────── */
await scenario('៣. ជីវមាត្រ native ៖ ក្រយៅដៃក្នុងទូរស័ព្ទត្រូវប្តូរ', async () => {
    const respond = function () {
        window.__nativeRespond = (plugin, method) => {
            if (plugin === 'NativeBiometric' && method === 'isAvailable') return { isAvailable: true };
            if (plugin === 'NativeBiometric' && method === 'getSecureCredentials') return { __reject: true, code: '0', message: 'Biometric crypto object unavailable' };
            return undefined;
        };
    };
    const s = await session({ storage: { zoew_security_pin_hash: PIN_HASH, zoew_app_lock_v1: '1', zoew_biometric_unlock_v1: NATIVE_RECORD }, respond });
    const state = await s.page.evaluate(() => ({
        locked: document.body.classList.contains('app-locked'),
        record: window.localStorage.getItem('zoew_biometric_unlock_v1'),
        toast: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent).join(' | ')
    }));
    ok('App នៅជាប់សោ (មិនដោះដោយគ្មាន PIN)', state.locked);
    ok('ការចងចាស់ត្រូវលុប', state.record === null, state.record);
    ok('ប្រាប់អ្នកប្រើថាត្រូវបើកវាឡើងវិញ', /ត្រូវបានប្តូរ/.test(state.toast), state.toast);
    ok('លុប credential ក្នុង Keystore ដែរ', (await calls(s.page, 'NativeBiometric', 'deleteCredentials')).length >= 1);
    await closeSession(s, 'ជីវមាត្រ invalidated');
});

/* ── ៤. pause/resume ➜ សោ App ───────────────────────────────────────── */
await scenario('៤. សោ App ពេលចាកចេញ (pause) និងត្រឡប់មក (resume)', async () => {
    const s = await session({ storage: { zoew_security_pin_hash: PIN_HASH, zoew_app_lock_v1: '1' }, session: { zoew_app_unlocked: '1' } });
    const { page } = s;
    ok('ចាប់ផ្តើមដោយមិនជាប់សោ (វគ្គដោះរួច)', await page.evaluate(() => !document.body.classList.contains('app-locked')));
    await fire(page, 'App', 'pause');
    await page.waitForTimeout(100);
    ok('pause ➜ គ្រប (task switcher មិនឃើញទិន្នន័យ)', await page.evaluate(() => document.body.classList.contains('app-locked')));
    await fire(page, 'App', 'resume');
    await page.waitForTimeout(150);
    ok('resume ➜ សោពិត (អេក្រង់ PIN បើក)', await page.evaluate(() => document.getElementById('appLockScreen').classList.contains('is-open')));
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(150);
    ok('(Back) ពេលជាប់សោ ➜ បង្រួម App', (await calls(page, 'App', 'minimizeApp')).length === 1);
    await closeSession(s, 'pause/resume');
});

/* ── ៤ឃ. របាស្ថានភាពលើ WebView ពេញអេក្រង់ ─────────────────────────── */
/*
 * ⛔ របាស្ថានភាពជាស្រទាប់ថ្លាលើទំព័រ ➜ ពណ៌រូបតំណាងត្រូវផ្ទុយពន្លឺនឹង **ផ្ទៃពិត** នៅក្រោមវា។
 *    ការសន្មត «inset > 0 ➜ navbar ក្រហម ➜ DARK» ធ្វើឲ្យរូបតំណាង **ស លើ navbar ស** (មើលមិនឃើញ ៖
 *    របាយការណ៍អ្នកប្រើលើទូរស័ព្ទពិត)។ សេណារីយ៉ូនេះបើក safe-area ពិតតាម CDP រួចវាស់ **ការហៅ
 *    plugin** ក្រោយការប្តូរ state (ប្រអប់បើក/បិទ) — ⛔ មិនមែនការហៅ function ដោយផ្ទាល់។
 */
await scenario('៤ឃ. ពណ៌រូបតំណាងរបាស្ថានភាព (WebView ពេញអេក្រង់ · safe-area 24px)', async () => {
    const s = await session({ safeAreaTop: 24 });
    const { page } = s;
    const lastStatus = async () => {
        const c = (await calls(page, 'SystemBars', 'setStyle')).filter((x) => x.options.bar === 'StatusBar');
        return c.length ? c[c.length - 1].options.style : null;
    };
    const nav = await page.evaluate(() => {
        const cs = getComputedStyle(document.querySelector('.app-navbar'));
        const top = document.elementsFromPoint(200, 12)[0];
        return { padTop: parseFloat(cs.paddingTop), bg: cs.backgroundColor, topIsNavbar: !!(top && top.closest('.app-navbar')) };
    });
    ok('(លក្ខខណ្ឌចាំបាច់) safe-area ពិត ៖ navbar ទទួល padding ពី env() ហើយឈរក្រោមរបា', nav.padTop >= 24 + 8 && nav.topIsNavbar, nav);
    ok('navbar ស ក្រោមរបា ➜ រូបតំណាងខ្មៅ (LIGHT)', (await lastStatus()) === 'LIGHT', { style: await lastStatus(), bg: nav.bg });
    /* ⛔ ការវាស់ពណ៌ = `elementsFromPoint` ×៥ + `getComputedStyle` ➜ បង្ខំ layout + hit-test ទំព័រទាំងមូល ➜ វាត្រូវរត់តែពេល
       **ស្រទាប់ក្រោមរបា** ប្រែ (ប្រអប់ · របា Slide · ផ្ទាំង 🔔 · សោ App) ⛔ មិនមែនរាល់ការប្រែ uiState (ហូតប្រអប់ · លាក់របា ·
       toast) ៖ វាស់បានលើ ៥០០ ជួរ ≈ ៦០ ms/ការហូត ក្រោម CPU ×4 កណ្តាលចលនា ហើយវាមានតែក្នុង APK (PWA គ្មាន)។ */
    /* ⛔ ការវាស់ពេលស្រទាប់ប្រែ ត្រូវរត់ **ក្រោយ** ស៊ុមគូររួច (rAF ➜ task) ⛔ មិនមែនក្នុង rAF ៖ ក្នុង rAF layout របស់ប្រអប់/ម៉ឺនុយ
       ដែលទើបបើកមិនទាន់គណនា ➜ elementsFromPoint បង្ខំ layout ពេញទំព័រកណ្តាលចលនា (សំណើម្ចាស់គម្រោង ៖ «APK បើកធុងសំរាម/បញ្ជី ZTO/ម៉ឺនុយ
       អាក់ក្រោយរមូរដល់ចុង · PWA រលូន» ៖ Chromium CPU ÷6 ៩២ ជួរ rAF ៥៤ms (បង្ខំ layout ៤០) ➜ ១ms)។ */
    await page.evaluate(() => {
        const orig = Document.prototype.elementsFromPoint;
        const raf = window.requestAnimationFrame.bind(window);
        window.__efpCalls = 0;
        window.__efpInRaf = 0;
        let inRaf = 0;
        window.requestAnimationFrame = (fn) => raf((t) => { inRaf++; try { fn(t); } finally { inRaf--; } });
        Document.prototype.elementsFromPoint = function (x, y) { window.__efpCalls++; if (inRaf) window.__efpInRaf++; return orig.call(this, x, y); };
    });
    await page.click('#dragHandle');
    await page.waitForTimeout(900);
    await page.click('#dragHandle');
    await page.waitForTimeout(900);
    ok('(លក្ខខណ្ឌចាំបាច់) ការហូតប្រអប់ប្រវត្តិបានរត់ (uiState ប្រែ)', await page.evaluate(() => typeof window.__efpCalls === 'number'));
    ok('ហូតប្រអប់ ២ ដង (គ្មានស្រទាប់ក្រោមរបាប្រែ) ➜ មិនវាស់ពណ៌ (គ្មាន elementsFromPoint)', (await page.evaluate(() => window.__efpCalls)) === 0,
        await page.evaluate(() => window.__efpCalls));
    await page.click('.daily-stats-btn');
    await page.waitForTimeout(700);
    ok('(លក្ខខណ្ឌចាំបាច់) ប្រអប់បើក', await page.evaluate(() => getComputedStyle(document.getElementById('dailyStatsModal')).display !== 'none'));
    ok('ប្រអប់បើក (ផ្ទៃងងឹតថ្លាៗ) ➜ រូបតំណាងស (DARK)', (await lastStatus()) === 'DARK', await lastStatus());
    ok('ទិសផ្ទុយ ៖ ប្រអប់បើក (ស្រទាប់ប្រែ) ➜ វាស់ពណ៌ពិត', (await page.evaluate(() => window.__efpCalls)) > 0, await page.evaluate(() => window.__efpCalls));
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(700);
    ok('(លក្ខខណ្ឌចាំបាច់) Back ➜ ប្រអប់បិទ', await page.evaluate(() => getComputedStyle(document.getElementById('dailyStatsModal')).display === 'none'));
    ok('បិទប្រអប់ ➜ រូបតំណាងខ្មៅវិញ (LIGHT)', (await lastStatus()) === 'LIGHT', await lastStatus());
    await page.click('#navMenuBtn');
    await page.waitForTimeout(700);
    ok('(លក្ខខណ្ឌចាំបាច់) ម៉ឺនុយ ☰ បើកពិត', await page.evaluate(() => document.getElementById('sideDrawer').classList.contains('open')));
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(700);
    ok('(លក្ខខណ្ឌចាំបាច់) Back ➜ ម៉ឺនុយបិទ', await page.evaluate(() => !document.getElementById('sideDrawer').classList.contains('open')));
    const efp = await page.evaluate(() => ({ calls: window.__efpCalls, inRaf: window.__efpInRaf }));
    ok('⛔ ការវាស់ពណ៌ពេលប្រអប់/ម៉ឺនុយបើក-បិទ រត់ក្រោយស៊ុមគូរ ⛔ មិនដែលក្នុង rAF (layout កណ្តាលចលនា)', efp.calls >= 4 && efp.inRaf === 0, efp);
    await closeSession(s, 'របាស្ថានភាព');
});

/* ── ៤ឃ២. របា navigation (ខាងក្រោម) លើ WebView ពេញអេក្រង់ ───────────── */
/*
 * ⛔ NATIVE-8 ៖ របា navigation ក៏ជាស្រទាប់ថ្លាលើទំព័រដែរ (inset ខាងក្រោម) ➜ រូបតំណាងត្រូវផ្ទុយពន្លឺនឹងផ្ទៃពិតនៅក្រោមវា ៖ ប្រអប់បើក
 *    (ផ្ទៃងងឹតថ្លាៗ) ➜ DARK (រូបតំណាងស) · បិទ ➜ LIGHT។ ការកំណត់ LIGHT ម្តងពេលចាប់ផ្តើម ➜ រូបតំណាងខ្មៅលើផ្ទៃងងឹត (មើលមិនឃើញ)។
 */
await scenario('៤ឃ២. ពណ៌រូបតំណាងរបា navigation (WebView ពេញអេក្រង់ · safe-area ខាងក្រោម 48px)', async () => {
    const s = await session({ safeAreaBottom: 48 });
    const { page } = s;
    const lastNav = async () => {
        const c = (await calls(page, 'SystemBars', 'setStyle')).filter((x) => x.options.bar === 'NavigationBar');
        return c.length ? c[c.length - 1].options.style : null;
    };
    const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('pageTabBar')).paddingBottom));
    ok('(លក្ខខណ្ឌចាំបាច់) safe-area ខាងក្រោមពិត ៖ របា Tab ទទួល padding ពី env()', pad >= 48, pad);
    ok('របា Tab ស ក្រោមរបា navigation ➜ រូបតំណាងខ្មៅ (LIGHT)', (await lastNav()) === 'LIGHT', await lastNav());
    await page.click('.daily-stats-btn');
    await page.waitForTimeout(700);
    ok('(លក្ខខណ្ឌចាំបាច់) ប្រអប់បើក', await page.evaluate(() => getComputedStyle(document.getElementById('dailyStatsModal')).display !== 'none'));
    ok('⛔ ប្រអប់បើក (ផ្ទៃងងឹតថ្លាៗ) ➜ រូបតំណាងរបា navigation ស (DARK)', (await lastNav()) === 'DARK', await lastNav());
    await fire(page, 'App', 'backButton', { canGoBack: false });
    await page.waitForTimeout(700);
    ok('បិទប្រអប់ ➜ រូបតំណាងរបា navigation ខ្មៅវិញ (LIGHT)', (await lastNav()) === 'LIGHT', await lastNav());
    await closeSession(s, 'របា navigation');
});

/* ⛔ ចលនា (ផ្ទាំងរំកិល 220 ms · ប្រអប់លេច) រត់តាមម៉ោងពិតរបស់ browser មិនមែន `page.clock` ➜ ម៉ាស៊ីនលឿនវាស់មុនចលនាចប់
   ហើយធៀបខ្សែនឹងគែមដែលផ្លាស់រួច ➜ រង់ចាំចលនាចប់ពិត (`finished`) មុនរមូរ។ */
const motionEnds = (page, id) => page.evaluate(async (id) => {
    for (let round = 0; round < 20; round++) {
        const running = document.getElementById(id).getAnimations({ subtree: true })
            .filter((a) => a.playState === 'running' && Number.isFinite(a.effect.getComputedTiming().endTime));
        if (!running.length) return true;
        await Promise.all(running.map((a) => a.finished.catch(() => {})));
    }
    return false;
}, id);

/**
 * ⛔ ខ្សែ scrollbar របស់ APK នៅក្នុងស៊ុមតារាងដែលមើលឃើញ (សំណើម្ចាស់គម្រោង ៖ «Scrollbar ធ្លាក់ផុតស៊ុម
 *    ក្នុង tab ស្កេន»)។ បញ្ជីក្នុង `.page-main` រមូរក្រោមរបា Tab (padding-bottom = កន្លែងរបា) ហើយកាត
 *    កាត់ដោយ clip-path ➜ គែមតារាងពិតគឺ `.app-card::before`។ វាស់ពីគែមដែលគូរ មិនមែនពីរូបមន្ត។
 */
const longList = (() => {
    const data = JSON.parse(JSON.stringify(seed));
    const day = '2026-09-22';
    for (let i = 0; i < 30; i++) {
        const id = 'sb' + i;
        const code = 'SB' + String(1000 + i);
        const createdAt = HARNESS_CLOCK_START - 3600000 - i * 1000;
        const time = '10:' + String(10 + Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0') + ' (' + day + ')';
        data.zoew_scan_history_cod_dod[id] = { id, phone: '0880000' + String(200 + i), cod: 2, dod: 0, price: 2, count: 1, isClosed: false, isCalled: false,
            barcodes: [{ code, cod: 2, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt, time }],
            time, scanDate: day, createdAt };
        data.zoew_barcode_registry[code] = id;
    }
    return data;
})();
await scenario('៤ឆ. ខ្សែ scrollbar នៅក្នុងស៊ុមតារាង (tab ទិន្នន័យ · tab ស្កេន · safe-area ខាងក្រោម 24px)', async () => {
    const s = await session({ data: longList, safeAreaBottom: 24 });
    const { page } = s;
    const settle = async (ms) => { await page.clock.runFor(ms); await page.waitForTimeout(80); };
    for (const [index, tab, label] of [[0, 'data', 'tab ទិន្នន័យ'], [1, 'entry', 'tab ស្កេន']]) {
        await page.evaluate((i) => document.querySelectorAll('#pageTabBar button')[i].click(), index);
        await settle(600);
        await page.evaluate((tab) => {
            const side = document.getElementById(tab === 'data' ? 'dataSideSection' : 'entrySideSection');
            if (!side.classList.contains('collapsed')) document.getElementById(tab === 'data' ? 'dragHandle' : 'entryDragHandle').click();
        }, tab);
        await settle(1500);
        await settle(1500);
        ok(`(លក្ខខណ្ឌចាំបាច់) ${label} ៖ ផ្ទាំងឈប់រំកិលពិត មុនរមូរ`, await motionEnds(page, 'appPages'));
        for (const pos of ['end', 'top']) {
            await page.evaluate(([tab, pos]) => {
                const w = window;
                w.__thumbShows = [];
                if (!w.__thumbObserver) {
                    const note = (el) => {
                        if (!el || !el.classList || !el.classList.contains('scroll-thumb') || !el.classList.contains('shown')) return;
                        const hit = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(el.style.transform);
                        if (!hit) return;
                        const top = Number(hit[2]);
                        w.__thumbShows.push({ x: Number(hit[1]), top, bottom: top + parseFloat(el.style.height) });
                    };
                    w.__thumbObserver = new MutationObserver((records) => {
                        for (const r of records) {
                            note(r.target);
                            r.addedNodes.forEach((n) => { note(n); if (n.querySelectorAll) n.querySelectorAll('.scroll-thumb').forEach(note); });
                        }
                    });
                    w.__thumbObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
                }
                const sc = document.getElementById(tab === 'data' ? 'tableResponsive' : 'entryTableResponsive');
                sc.scrollTop = pos === 'end' ? sc.scrollHeight : 0;
            }, [tab, pos]);
            await settle(50);
            const m = await page.evaluate((tab) => {
                const sc = document.getElementById(tab === 'data' ? 'tableResponsive' : 'entryTableResponsive');
                const side = document.getElementById(tab === 'data' ? 'dataSideSection' : 'entrySideSection');
                const card = sc.closest('.app-card');
                const cr = card.getBoundingClientRect();
                const sr = sc.getBoundingClientRect();
                const shows = window.__thumbShows.slice();
                return {
                    collapsed: side.classList.contains('collapsed'), gliding: document.getElementById('appPages').classList.contains('panel-gliding'),
                    scrollable: sc.scrollHeight - sc.clientHeight, shows: shows.length,
                    maxX: Math.max(...shows.map((v) => v.x)), minTop: Math.min(...shows.map((v) => v.top)), maxBottom: Math.max(...shows.map((v) => v.bottom)),
                    scrollerTop: sr.top, scrollerBottom: sr.bottom, scrollerRight: sr.right,
                    frameBottom: cr.bottom - parseFloat(getComputedStyle(card, '::before').bottom),
                    tabbarTop: document.getElementById('pageTabBar').getBoundingClientRect().top
                };
            }, tab);
            ok(`(លក្ខខណ្ឌចាំបាច់) ${label} ${pos} ៖ ផ្ទាំងបង្រួម · ឈប់ glide · បញ្ជីរមូរបាន · ខ្សែលេចក្រោយការរមូរនេះ`, m.collapsed && !m.gliding && m.scrollable > 100 && m.shows > 0, m);
            ok(`(លក្ខខណ្ឌចាំបាច់) ${label} ${pos} ៖ ផ្ទាំងរមូររត់ក្រោមគែមតារាង (កន្លែងរបា Tab)`, m.scrollerBottom > m.frameBottom + 20, m);
            ok(`⛔ ${label} ${pos} ៖ ខ្សែមិនធ្លាក់ផុតគែមក្រោមតារាង (គ្រប់ពេលដែលវាលេច)`, m.maxBottom <= m.frameBottom - 1, m);
            ok(`${label} ${pos} ៖ ខ្សែមិនជាន់របា Tab · មិនលើសគែមលើតារាង · នៅក្នុងគែមស្តាំ`, m.maxBottom <= m.tabbarTop && m.minTop >= m.scrollerTop && m.maxX < m.scrollerRight - 1, m);
        }
    }
    await closeSession(s, 'scrollbar ក្នុងស៊ុម');
});

/**
 * ⛔ ខ្សែ scrollbar របស់ APK ក្នុង modal (របាយការណ៍ម្ចាស់ ៖ «scrollbar ខាងក្នុង list លេចចេញផុត» ក្នុងផ្ទាំង Sign) ៖
 *    បញ្ជីកញ្ចប់ `.palm-sign-codes` ជាប្រអប់រមូរក្នុងប្រអប់ `.modal-content` ដែលរមូរ ហើយរបា `.palm-sign-foot` (sticky)
 *    គ្របចុងក្រោមបញ្ជី ➜ ខ្សែត្រូវឈប់ត្រឹមគែមលើរបា (មិនគូរលើរបា ឬក្រោមបាតប្រអប់)។ ធាតុនៅក្នុង
 *    `#ztoPalmSignModal` ពិត ➜ CSS ពិតនៃផ្ទាំង Sign (`max-height` បញ្ជី · sticky `bottom: -18px`) · layout Chromium ពិត។
 */
await scenario('៤ឆ២. ខ្សែ scrollbar បញ្ជីក្នុងផ្ទាំង Sign មិនធ្លាក់ចូលរបា sticky ខាងក្រោម', async () => {
    const s = await session();
    const { page } = s;
    const settle = async (ms) => { await page.clock.runFor(ms); await page.waitForTimeout(80); };
    const built = await page.evaluate(() => {
        const modal = document.getElementById('ztoPalmSignModal');
        if (!modal) return false;
        modal.style.display = 'flex';
        const card = document.createElement('div');
        card.className = 'modal-content palm-sign-content';
        card.id = 'thumbProbeCard';
        const rows = Array.from({ length: 12 }, (_, i) => '<div class="palm-sign-code"><span class="palm-sign-thumb-empty">📷</span><span class="palm-sign-code-body"><span class="palm-sign-code-no">7713050000' + String(1000 + i) + '</span><small class="palm-sign-state is-wait">⏳</small></span></div>').join('');
        card.innerHTML = '<h3>Sign</h3><div class="palm-sign-camera" style="height: 280px"></div><div class="palm-sign-name"><label>👤</label><input></div>'
            + '<div class="palm-sign-list-head"><span>📦</span></div><div class="palm-sign-codes" id="thumbProbeList">' + rows + '</div>'
            + '<div class="palm-sign-tools"><button class="palm-sign-soft palm-sign-icon">📷</button></div>'
            + '<div class="palm-sign-foot" id="thumbProbeFoot"><div class="palm-sign-total"><b>💵</b></div><div class="modal-btns palm-sign-actions"><button class="btn-cancel">បិទ</button><button class="btn-confirm">Sign</button></div></div>';
        modal.appendChild(card);
        return true;
    });
    ok('(លក្ខខណ្ឌចាំបាច់) មាន #ztoPalmSignModal ពិតក្នុង DOM', built);
    await settle(400);
    ok('(លក្ខខណ្ឌចាំបាច់) ផ្ទាំង Sign លេចចប់ពិត មុនរមូរ', await motionEnds(page, 'ztoPalmSignModal'));
    for (const pos of ['end', 'top']) {
        await page.evaluate((pos) => {
            const w = window;
            w.__thumbShows = [];
            if (!w.__thumbObserver) {
                const note = (el) => {
                    if (!el || !el.classList || !el.classList.contains('scroll-thumb') || !el.classList.contains('shown')) return;
                    const hit = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(el.style.transform);
                    if (!hit) return;
                    const top = Number(hit[2]);
                    w.__thumbShows.push({ x: Number(hit[1]), top, bottom: top + parseFloat(el.style.height) });
                };
                w.__thumbObserver = new MutationObserver((records) => {
                    for (const r of records) {
                        note(r.target);
                        r.addedNodes.forEach((n) => { note(n); if (n.querySelectorAll) n.querySelectorAll('.scroll-thumb').forEach(note); });
                    }
                });
                w.__thumbObserver.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
            }
            const list = document.getElementById('thumbProbeList');
            list.scrollTop = pos === 'end' ? list.scrollHeight : 0;
        }, pos);
        await settle(50);
        const m = await page.evaluate(() => {
            const card = document.getElementById('thumbProbeCard').getBoundingClientRect();
            const list = document.getElementById('thumbProbeList');
            const lr = list.getBoundingClientRect();
            const fr = document.getElementById('thumbProbeFoot').getBoundingClientRect();
            const shows = window.__thumbShows.slice();
            return {
                scrollable: list.scrollHeight - list.clientHeight, shows: shows.length,
                maxX: Math.max(...shows.map((v) => v.x)), minTop: Math.min(...shows.map((v) => v.top)), maxBottom: Math.max(...shows.map((v) => v.bottom)),
                listTop: lr.top, listBottom: lr.bottom, listRight: lr.right, footTop: fr.top, cardTop: card.top, cardBottom: card.bottom
            };
        });
        ok(`(លក្ខខណ្ឌចាំបាច់) ${pos} ៖ បញ្ជីរមូរបាន · ខ្សែលេច · របា sticky គ្របចុងក្រោមបញ្ជី (ដូចរូបម្ចាស់)`, m.scrollable > 100 && m.shows > 0 && m.listBottom > m.footTop + 20 && m.footTop < m.cardBottom, m);
        ok(`⛔ ${pos} ៖ ខ្សែមិនធ្លាក់ចូលរបា sticky ខាងក្រោម (គ្រប់ពេលដែលវាលេច)`, m.maxBottom <= m.footTop, m);
        ok(`${pos} ៖ ខ្សែនៅក្នុងបញ្ជី ៖ មិនលើសគែមលើបញ្ជី ឬប្រអប់ · នៅក្នុងគែមស្តាំបញ្ជី`, m.minTop >= Math.max(m.listTop, m.cardTop) && m.maxX < m.listRight - 1, m);
    }
    await closeSession(s, 'scrollbar ក្នុងផ្ទាំង Sign');
});

/* ── ៥. web (គ្មាន bridge) ───────────────────────────────────────────── */
await scenario('៤គ. ប្រវត្តិថយក្រោយ (Back ម្តងមួយជំហាន)', async () => {
    const s = await session();
    const { page } = s;
    const screen = () => page.evaluate(() => ({
        page: document.getElementById('pageEntry').classList.contains('active') ? 'entry' : 'data',
        mode: ['parcel', 'locker', 'phone', 'remove'].find((m) => {
            const id = { parcel: 'modeParcelBtn', locker: 'modeLockerBtn', phone: 'modePhoneBtn', remove: 'modeRemoveBtn' }[m];
            const el = document.getElementById(id);
            return el && el.classList.contains('active');
        })
    }));
    const back = async () => { await fire(page, 'App', 'backButton', { canGoBack: false }); await page.waitForTimeout(200); return screen(); };
    await page.click('#pageTabEntry'); await page.waitForTimeout(150);
    await page.click('#modeLockerBtn'); await page.waitForTimeout(150);
    await page.click('#modeRemoveBtn'); await page.waitForTimeout(150);
    await page.click('#pageTabData'); await page.waitForTimeout(150);
    let now = await back();
    ok('Back ១ ៖ ទិន្នន័យ ➜ ស្កេន (⛔ របៀប «ដក» ត្រឡប់ជា «កញ្ចប់»)', now.page === 'entry' && now.mode === 'parcel', now);
    now = await back();
    ok('Back ២ ៖ ➜ ស្កេន/Locker', now.page === 'entry' && now.mode === 'locker', now);
    now = await back();
    ok('Back ៣ ៖ ➜ ស្កេន/កញ្ចប់', now.page === 'entry' && now.mode === 'parcel', now);
    now = await back();
    ok('Back ៤ ៖ ➜ ទំព័រទិន្នន័យ', now.page === 'data', now);
    ok('មិនទាន់បង្រួម App ដរាបណាប្រវត្តិនៅសល់', (await calls(page, 'App', 'minimizeApp')).length === 0);
    await back();
    ok('Back ៥ ៖ ប្រវត្តិអស់ ➜ បង្រួម App', (await calls(page, 'App', 'minimizeApp')).length === 1);
    await closeSession(s, 'ប្រវត្តិថយក្រោយ');
});

await scenario('៤ខ. PTR លើ WebView របស់ Android (ច្បាប់ latch របស់ Chromium)', async () => {
    const s = await session();
    const { page } = s;
    await page.evaluate(() => { document.getElementById('appPages').scrollTop = 0; });
    const reloaded = page.waitForEvent('framenavigated', { timeout: 6000 }).then(() => true, () => false);
    const res = await pullWithChromiumLatch(page, 300);
    ok('រកចំណុចទាញបាន', res.found);
    ok('App ចាប់ gesture មុន Chromium ចាប់ផ្តើមរមូរ (គ្មាន latch)', res.latchedAt === null, res.latchedAt);
    ok('ទាញចុះ ➜ ផ្ទុកឡើងវិញ', await reloaded);
    await closeSession(s, 'PTR latch');
});

/* ⛔ ទាញ APK ក្នុង App ៖ `@capacitor/core` ពិត + bridge ក្លែង ➜ header របស់ `ZoeApkUpdate` ដេរីវេពី `@PluginMethod` ក្នុង Java ពិត
 *    (Bridge របស់ Android នាំចេញ header ពី annotation) ➜ JS ហៅ method ដែល Java គ្មាន ➜ core បដិសេធ «not implemented» ដូចលើទូរស័ព្ទ។
 *    Release គ្មាន ➜ គ្មានប៊ូតុង · Release មាន ➜ probe ➜ ស្តាប់ progress ➜ download ➜ install ➜ «ដំឡើង» · ឈប់ស្តាប់ក្រោយចប់។ */
const APK_JAVA = fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/com/zoesystem/zoew/ApkUpdatePlugin.java'), 'utf8');
const APK_JAVA_METHODS = [...APK_JAVA.matchAll(/@PluginMethod\s+public void (\w+)\(PluginCall call\)/g)].map((m) => m[1]);
const APK_FEED_VERSION = (() => { const v = (fs.readFileSync(path.join(ROOT, 'src/core/version.ts'), 'utf8').match(/APP_VERSION = '(\d+)\.(\d+)\.(\d+)'/) || []).slice(1).map(Number); return v[0] + '.' + v[1] + '.' + (v[2] + 1); })();
function apkUpdateRespond(available) {
    return `(() => {
        window.Capacitor.PluginHeaders.push({ name: 'ZoeApkUpdate', methods: ${JSON.stringify(APK_JAVA_METHODS)}.map((m) => ({ name: m, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }]) });
        const base = window.__nativeRespond;
        window.__nativeRespond = (plugin, method, options) => {
            if (plugin !== 'ZoeApkUpdate') return base ? base(plugin, method, options) : undefined;
            if (method === 'probe') return { status: ${available ? 302 : 404}, available: ${available} };
            if (method === 'download') return { size: 8589747 };
            if (method === 'install') return { status: 'opened' };
            return {};
        };
    })();`;
}
for (const available of [false, true]) {
    await scenario(`៤ង. ទាញ APK ក្នុង App ៖ Release ${available ? 'មាន' : 'គ្មាន (កំពុង build · លុបចោល)'}`, async () => {
        const s = await session({ storage: { zoew_notify_feed_v1: JSON.stringify({ items: [{ id: APK_FEED_VERSION, kind: 'update', version: APK_FEED_VERSION, title: 'កំណែ ' + APK_FEED_VERSION, body: 'សាក', date: '2026-10-08', points: [] }] }) } });
        const { page } = s;
        await page.evaluate(apkUpdateRespond(available));
        ok('(លក្ខខណ្ឌចាំបាច់) Java មាន @PluginMethod probe · download · install · cancel', ['probe', 'download', 'install', 'cancel'].every((m) => APK_JAVA_METHODS.includes(m)), APK_JAVA_METHODS);
        await page.click('#navNotifyBtn');
        await page.waitForTimeout(400);
        const probes = await calls(page, 'ZoeApkUpdate', 'probe');
        ok('បើក 🔔 ➜ probe កំណែពី feed (' + APK_FEED_VERSION + ')', probes.length >= 1 && probes.every((c) => c.options.version === APK_FEED_VERSION), probes);
        const hasBtn = await page.evaluate(() => !!document.getElementById('notifyApkBtn'));
        const hasLink = await page.evaluate(() => !!document.querySelector('#notifyVersionSection a[href*="github.com"]'));
        ok('គ្មាន link បើក browser ក្រៅ App', !hasLink);
        if (!available) {
            ok('Release គ្មាន ➜ គ្មានប៊ូតុងទាញយក', !hasBtn);
            ok('Release គ្មាន ➜ ប្រាប់ «មិនទាន់មានលើ GitHub Release»', (await page.textContent('#notifyVersionSection')).includes('មិនទាន់មានលើ GitHub Release'));
            await closeSession(s, 'apk-absent');
            return;
        }
        ok('Release មាន ➜ ប៊ូតុងទាញយក', hasBtn);
        await page.click('#notifyApkBtn');
        await page.waitForTimeout(600);
        const seq = (await calls(page, 'ZoeApkUpdate')).map((c) => c.method + (c.method === 'addListener' || c.method === 'removeListener' ? ':' + (c.options.eventName || '') : ''));
        const want = ['addListener:progress', 'download', 'install'];
        ok('លំដាប់ ៖ ស្តាប់ progress ➜ download ➜ install', want.every((m, i) => seq.indexOf(m) !== -1 && (i === 0 || seq.indexOf(m) > seq.indexOf(want[i - 1]))), seq);
        const dl = (await calls(page, 'ZoeApkUpdate', 'download'))[0];
        ok('download ៖ កំណែពី feed (Java សាង URL ខ្លួនឯង)', !!dl && dl.options.version === APK_FEED_VERSION && Object.keys(dl.options).length === 1, dl);
        ok('ឈប់ស្តាប់ progress ក្រោយចប់', seq.includes('removeListener:progress'), seq);
        ok('បើកផ្ទាំងដំឡើង ➜ «សូមចុច ដំឡើង»', (await page.textContent('#notifyVersionSection')).includes('ដំឡើង'));
        ok('គ្មាន «not implemented» (JS ហៅតែ method ដែល Java មាន)', !(await page.evaluate(() => (window.__rejections || []).some((r) => /not implemented/.test(r)))));
        await closeSession(s, 'apk-present');
    });
}

/* ⛔ model · serial ឧបករណ៍ ៖ `@capacitor/core` ពិត + header `ZoeDevice` ដេរីវេពី `@PluginMethod` ក្នុង Java ពិត (bridge ផ្ទុកមុន App) ➜
 *    boot ហៅ `info` ➜ ☰ footer បង្ហាញ «Samsung SM-A546E · Android 14» និង Android ID · គ្មាន «not implemented»។ */
const DEVICE_JAVA = fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/com/zoesystem/zoew/DeviceInfoPlugin.java'), 'utf8');
const DEVICE_JAVA_METHODS = [...DEVICE_JAVA.matchAll(/@PluginMethod\s+public void (\w+)\(PluginCall call\)/g)].map((m) => m[1]);
const deviceRespond = new Function(`(${RESPOND_DEFAULT.toString()})();
    window.Capacitor.PluginHeaders.push({ name: 'ZoeDevice', methods: ${JSON.stringify(DEVICE_JAVA_METHODS)}.map((m) => ({ name: m, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }]) });
    const base = window.__nativeRespond;
    window.__nativeRespond = (plugin, method, options) => {
        if (plugin === 'ZoeDevice' && method === 'info') return { manufacturer: 'samsung', brand: 'samsung', model: 'SM-A546E', release: '14', sdk: 34, androidId: '1A2B3C4D5E6F7890' };
        return base ? base(plugin, method, options) : undefined;
    };`);
await scenario('៤ច. model · serial ឧបករណ៍ (APK ៖ ZoeDevice)', async () => {
    const s = await session({ respond: deviceRespond });
    const { page } = s;
    ok('(លក្ខខណ្ឌចាំបាច់) Java មាន @PluginMethod info', DEVICE_JAVA_METHODS.includes('info'), DEVICE_JAVA_METHODS);
    const infoCalls = await calls(page, 'ZoeDevice', 'info');
    ok('boot ➜ ZoeDevice.info (មិនសួរម្តងហើយម្តងទៀត)', infoCalls.length === 1, infoCalls.length);
    const line = await page.evaluate(() => { const el = document.getElementById('drawerDeviceInfo'); return el ? el.textContent : ''; });
    ok('☰ footer ៖ «Samsung SM-A546E · Android 14»', line.includes('Samsung SM-A546E') && line.includes('Android 14'), line);
    ok('☰ footer ៖ serial = Android ID (អក្សរតូច)', line.includes('Android ID') && line.includes('1a2b3c4d5e6f7890'), line);
    ok('គ្មាន «not implemented» (JS ហៅតែ method ដែល Java មាន)', !(await page.evaluate(() => (window.__rejections || []).some((r) => /not implemented/.test(r)))));
    await closeSession(s, 'device-info');
});

const BLE_KT = fs.readFileSync(path.join(ROOT, 'node_modules/@capacitor-community/bluetooth-le/android/src/main/java/com/capacitorjs/community/plugins/bluetoothle/BluetoothLe.kt'), 'utf8');
const BLE_METHODS = [...BLE_KT.matchAll(/@PluginMethod\s+fun (\w+)\(call: PluginCall\)/g)].map((m) => m[1]);
const bleRespond = new Function(`(${RESPOND_DEFAULT.toString()})();
    window.Capacitor.PluginHeaders.push({ name: 'BluetoothLe', methods: ${JSON.stringify(BLE_METHODS)}.map((m) => ({ name: m, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }]) });
    const base = window.__nativeRespond;
    window.__nativeRespond = (plugin, method, options) => {
        if (plugin === 'BluetoothLe' && method === 'requestDevice') return { __reject: true, message: 'requestDevice cancelled.' };
        return base ? base(plugin, method, options) : undefined;
    };`);
await scenario('៤ជ. ម៉ាស៊ីនព្រីនស្លាក Niimbot (APK ៖ BluetoothLe)', async () => {
    const s = await session({ respond: bleRespond });
    const { page } = s;
    ok('(លក្ខខណ្ឌចាំបាច់) Kotlin មាន @PluginMethod initialize · requestDevice · connect · getServices · getMtu · requestConnectionPriority · startNotifications · writeWithoutResponse · disconnect',
        ['initialize', 'requestDevice', 'connect', 'getServices', 'getMtu', 'requestConnectionPriority', 'startNotifications', 'writeWithoutResponse', 'disconnect'].every((m) => BLE_METHODS.includes(m)), BLE_METHODS);
    await page.click('#pageTabEntry'); await page.waitForTimeout(150);
    await page.click('#modePhoneBtn'); await page.waitForTimeout(200);
    ok('របៀប «🔎 មើលលេខ» មានប៊ូតុង «ភ្ជាប់ម៉ាស៊ីន»', await page.isVisible('#labelPrinterConnectBtn'));
    ok('មុនចុច ៖ មិនទាន់ហៅ Bluetooth', (await calls(page, 'BluetoothLe')).length === 0);
    await page.click('#labelPrinterConnectBtn');
    await page.waitForTimeout(600);
    const init = await calls(page, 'BluetoothLe', 'initialize');
    ok('ចុច ➜ BluetoothLe.initialize (androidNeverForLocation)', init.length === 1 && init[0].options.androidNeverForLocation === true, init);
    const req = await calls(page, 'BluetoothLe', 'requestDevice');
    ok('➜ requestDevice សុំសេវា Niimbot', req.length === 1 && (req[0].options.optionalServices || []).includes('e7810a71-73ae-499d-8c15-faa9aef0c3f2'), req);
    const note = await page.textContent('#labelPrinterBar');
    ok('បោះបង់ការជ្រើសម៉ាស៊ីន ➜ ប្រាប់ ហើយប៊ូតុងភ្ជាប់នៅដដែល', note.includes('បោះបង់') && await page.isVisible('#labelPrinterConnectBtn'), note);
    ok('គ្មាន «not implemented» (JS ហៅតែ method ដែល Kotlin មាន)', !(await page.evaluate(() => (window.__rejections || []).some((r) => /not implemented/.test(r)))));
    await closeSession(s, 'label-printer');
});

await scenario('៥. web ធម្មតា (គ្មាន bridge) ៖ មិនប៉ះ', async () => {
    const s = await session({ native: false });
    const { page } = s;
    const info = await page.evaluate(() => ({
        nativeClass: document.documentElement.classList.contains('native-android'),
        ptr: !!document.querySelector('.ptr-indicator'),
        overscroll: getComputedStyle(document.body).overscrollBehaviorY
    }));
    ok('គ្មាន class native-android', !info.nativeClass);
    ok('គ្មានសញ្ញា PTR (Chrome មាន PTR ផ្ទាល់)', !info.ptr);
    ok('overscroll ដូច ZoeW ដើម (auto)', info.overscroll === 'auto', info.overscroll);
    ok('chunk native មិនត្រូវផ្ទុកលើ web', !s.requests.some((u) => /native-plugins-.*\.js/.test(u)));
    await page.evaluate(() => { document.getElementById('appPages').scrollTop = 0; });
    const reloaded = page.waitForEvent('framenavigated', { timeout: 1500 }).then(() => true, () => false);
    await pull(page, 300);
    ok('PTR របស់ App មិនដើរលើ web', !(await reloaded));
    await closeSession(s, 'web');
});

await browser.close();
srv.server.close();
fs.rmSync(OUT, { recursive: true, force: true });
console.log(`\n${fails.length ? '❌' : '✅'} native-check — ${passes} ok, ${fails.length} FAIL`);
process.exitCode = fails.length ? 1 : 0;
