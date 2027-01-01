#!/usr/bin/env node
// modal-keyboard-device-test.js — ប្រអប់ (modal) + keyboard ៖ គ្រប់ប្រភេទឧបករណ៍ · គ្រប់ទំហំ (Android APK · PWA Chrome Android · iPhone · iPad)
//
// វីដេអូម្ចាស់គម្រោងលើ 2.50.78 ៖
//   (ក) APK ៖ «កន្ត្រាក់ ២ ដង ពេល keyboard លោតឡើង គ្រប់ modal» — `KeyboardOpenHold` រក្សាកម្ពស់ WebView ពេល keyboard លោត ប៉ុន្តែ visualViewport បង្រួមភ្លាម ➜
//       ការតម្រូវផ្លាស់ទីប្រអប់ម្តង ➜ ចប់ចលនា WebView បង្រួម ➜ ប្រអប់ផ្លាស់ទីម្តងទៀត។ ច្បាប់ ៖ ទីតាំងពេល keyboard កំពុងលោត = ទីតាំងក្រោយ viewport បង្រួម (±1px) ·
//       បាតកាតនៅពីលើ keyboard · ប្រអប់វាយមើលឃើញ — គ្រប់ប្រអប់ដែលមានប្រអប់វាយ (ដេរីវេពី DOM) × ទូរស័ព្ទតូច/ធំ · ផ្តេក · tablet បញ្ឈរ/ផ្តេក · PWA Chrome (UA Android)
//   (ខ) iPhone ៖ «បើក modal បញ្ចូលច្រើន ហើយចុចឲ្យចេញ keyboard ទំព័រទាំងមូលធ្លាក់ចុះមួយភ្លែត» — ប្រអប់វាយដែល focus ដោយកូដ (iOS មិនបើក keyboard)
//       ចុចទៅផ្លូវ iOS ដើម ➜ WebKit រំកិលទំព័រ ➜ `restoreIOSDocumentScroll()` ទាញ ០ កណ្តាលចលនា។ ច្បាប់ ៖ ប្រអប់វាយ focus រួច + keyboard មិនទាន់បើក + មិនទាន់ចុច ➜
//       touchend preventDefault + focus({ preventScroll }) · keyboard បើករួច ➜ iOS ធ្វើខ្លួនឯង — គ្រប់ប្រអប់ × iPhone · iPad + «បញ្ចូលច្រើន» ពិត (`openBatchScanModal()`)
//   (ក) APK (វីដេអូលើ 2.50.79) ៖ «នៅតែញ៉ាក់ពេល keyboard លោតមក» — hold ចប់ ➜ WebView បង្រួម ប៉ុន្តែ Chromium នៅរាយការណ៍ inset keyboard ចាស់ ៣–៥ ស៊ុម
//       (visualViewport = WebView បង្រួម − keyboard) ➜ ការតម្រូវច្របាច់ប្រអប់ទៅលើ។ ច្បាប់ ៖ `uiState.keyboardOpen` (WebView បង្រួមសម្រាប់ keyboard) ➜ គ្មានការតម្រូវ ·
//       ជំហាន ៖ setViewportSize (បង្រួម) + visualViewport នៅ inset ចាស់ ➜ ប្រអប់នៅទីតាំងដដែល (±1px)
//   (គ) iPhone (វីដេអូលើ 2.50.79) ៖ «ចុចកន្លែងវាយបញ្ចូល Barcode ទំព័រធ្លាក់» — ប្រអប់វាយ Barcode (ទំព័រស្កេន · ក្រៅប្រអប់) ចុចទៅផ្លូវ iOS ដើម។ ច្បាប់ ៖
//       ប្រអប់នៅពីលើបន្ទាត់ keyboard (ធ្លាប់វាស់ ឬ PAGE_TAP_KEYBOARD_RATIO) ➜ preventDefault + focus({ preventScroll }) · keyboard នឹងបាំងប្រអប់ (iPad ផ្តេក · iPhone SE របៀបដក) ➜ iOS ·
//       iPhone SE · iPhone · Pro Max · ផ្តេក · iPad បញ្ឈរ/ផ្តេក (UA កុំព្យូទ័រ + ចុចច្រើនម្រាម ➜ App មិន focus ដោយកូដ)
//   (គ) Chrome Android (វីដេអូលើ 2.50.81) ៖ «ចុចកន្លែងវាយ Barcode (របៀបដក) ទំព័ររំកិលឡើង navbar បាត់» — keyboard Chrome មិនបង្រួមទំព័រ (resizes-visual) ➜
//       Chromium រំកិល visual viewport ដើម្បីបង្ហាញប្រអប់ (ScrollFocusedEditableElementIntoView)។ ច្បាប់ ៖ ដូច iPhone ➜ preventDefault + focus({ preventScroll }) ·
//       tablet ផ្តេក (keyboard បាំង) ➜ Android · ទូរស័ព្ទផ្តេក (A124 ៖ ផ្ទាំងស្កេន ២ ជួរឈរ ➜ កន្លែងវាយខាងលើស្តាំ ពីលើ keyboard ពិត) ➜ ចាប់
//       វីដេអូ IMG_957 (2.50.291) ៖ ចុចស្លាក · ⚡ ➜ ចាប់ដូច iPhone · keyboard បើក · ប្រអប់ focus (Android · iPhone) ➜ ចុចស្លាក · ⚡ ➜ mousedown · click លេប · #appPages មិនរំកិល
//   (ឃ) Chrome Android ៖ «ចុចស្វែងរកបញ្ជីកញ្ចប់ ➜ ឃើញតែសារទទេ ៣ វិ.» — visual viewport រំកិលរួច ➜ ការបង្រួម + focus({ preventScroll }) ទុកប្រអប់ពីលើផ្ទៃមើលឃើញ។
//       ច្បាប់ ៖ ចុចស្វែងរក ➜ offsetTop ០ (documentElement.scrollIntoView · window.scrollTo មិនប៉ះ visual viewport) — visual viewport ពិត (pinch លើ meta ពង្រីកបាន)
//   (ង) ឧបករណ៍ស្កេន Bluetooth/USB (សំណើម្ចាស់គម្រោង) ៖ គ្មានអ្វី focus (ទូរស័ព្ទ) ➜ ការស្កេនទៅប្រអប់ Barcode · keyboard ខ្មែរ ➜ លេខឡាតាំង · suffix Tab ➜ បញ្ជូន ·
//       ផ្ទាំងលេខទូរស័ព្ទបើក ➜ ការស្កេនមិនចូល COD (ចូលជួរ ➜ បើកក្រោយផ្ទាំងបិទ) · ការវាយល្បឿនមនុស្សចូលប្រអប់ (`execCommand` លើ type=number) ·
//       ការស្កេនគ្មាន Enter/Tab ➜ មិនចូល · COD លើស SCAN_MONEY_MAX ➜ មិនរក្សាទុក ·
//       «📋 បញ្ចូលច្រើន» ➜ ការស្កេនចូលប្រអប់បញ្ចូលច្រើន · Tab ➜ ជួរថ្មី ·
//       ទិសផ្ទុយ ៖ ប្រអប់ស្វែងរក focus ➜ មិនលួច — ព្រឹត្តិការណ៍ keyboard ពិត (CDP) · Android · iPhone · កុំព្យូទ័រ
//   ទិសផ្ទុយ ៖ ប្រអប់វាយក្នុងប្រអប់ (modal) លើ Chrome Android ➜ មិនប៉ះការចុច (APK ៖ ចាប់ ➜ (ឋ)) · iPhone (មិនមែន Android) ➜ ច្បាប់តម្រូវ iPhone ដដែល (មិនមែនកណ្តាល)
// វិធី ៖ App ពិត (audit build) · bridge Capacitor ក្លែង (APK) · visualViewport ក្លែង (Chromium គ្មាន keyboard) · setViewportSize = viewport បង្រួម។

let chromium;
try { chromium = require('playwright-core').chromium; } catch (e) {
    console.log('SKIP — ត្រូវការ playwright-core (npm i playwright-core)');
    process.exit(0);
}
process.exitCode = 1;
const CHROME = process.env.MODALKB_DEVICE_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const fs = require('fs');
const http = require('http');
const path = require('path');
if (!fs.existsSync(CHROME)) { console.log('SKIP — រកមិនឃើញ Chromium'); process.exit(0); }

const ROOT = process.env.MODALKB_DEVICE_APP_DIR || path.join(__dirname, '../..');
const APP = path.join(ROOT, 'ZoeW');
// ពិដានចន្លោះគ្រាប់ម៉ាស៊ីនស្កេន ស្រង់ពីកូដ App (មិនសរសេរលេខរឹង) ៖ ការស្កេនក្លែងដែលចន្លោះពិត (event.timeStamp) លើសវា មិនមែនជាការស្កេនទេ
const SCANNER_GAP_MS = (() => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(/\bSCANNER_KEY_GAP_MS = (\d+)/); return m ? Number(m[1]) : 0; } catch (e) { return 0; } })();
const KEYBOARD_SETTLE_FLOOR = (() => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(/\bKEYBOARD_SETTLE_MS = (\d+)/); return m ? Number(m[1]) : 0; } catch (e) { return 0; } })();
const GLIDE_MS = (() => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(/\bMODAL_GLIDE_MS = (\d+)/); return m ? Number(m[1]) : 0; } catch (e) { return 0; } })();
// ចលនាតាម keyboard Android (APK · Chrome) ៖ ពេលវេលា IME របស់ Android · ខ្សែកោងជា [x1, y1, x2, y2] ស្រង់ពីកូដ App (មិនសរសេរលេខរឹង)
const GLIDE_ANDROID_MS = (() => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(/\bMODAL_GLIDE_ANDROID_MS = (\d+)/); return m ? Number(m[1]) : 0; } catch (e) { return 0; } })();
const glideCurveConst = (name) => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(new RegExp('\\b' + name + ' = \\[([^\\]]+)\\]')); return m ? m[1].split(',').map(Number) : null; } catch (e) { return null; } };
const GLIDE_CURVE = glideCurveConst('MODAL_GLIDE_CURVE');
const GLIDE_ANDROID_CURVE = glideCurveConst('MODAL_GLIDE_ANDROID_CURVE');
const IOS_SETTLE_MS = (() => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(/\bIOS_KEYBOARD_SETTLE_MS = (\d+)/); return m ? Number(m[1]) : 0; } catch (e) { return 0; } })();
const IOS_FORECAST_MS = (() => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(/\bIOS_KEYBOARD_FORECAST_MS = (\d+)/); return m ? Number(m[1]) : 0; } catch (e) { return 0; } })();
const KEYBOARD_MIN_INSET_FLOOR = (() => { try { const m = fs.readFileSync(path.join(APP, 'app.js'), 'utf8').match(/\bKEYBOARD_MIN_INSET_PX = (\d+)/); return m ? Number(m[1]) : Infinity; } catch (e) { return Infinity; } })();
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36';

let pass = 0, fail = 0;
const ok = (n) => { console.log('  ok    ' + n); pass++; };
const bad = (n, d) => { console.log('  FAIL  ' + n + (d ? '\n        ' + d : '')); fail++; };
const check = (c, n, d) => (c ? ok(n) : bad(n, d));
// ⛔ `--part=k/2` (ដូច `zoew-suite-test` · `money-guardian-test`) ៖ ផ្នែកទាំងអស់រត់តាមលំដាប់ ➜ run-all ពេញ (lane ស្របគ្នា) ចំណាយ > ៣០០ វិ.
//    («ព្យួរ — លើសពិដាន 300s» ក្រោយ (ក២)) ⛔ មិនមែនបង្កើន CHECKER_TIMEOUT ទេ ➜ run-all រត់ផ្នែកទាំង ២ (lane ផ្សេងគ្នា) · គ្មាន `--part` ➜
//    ផ្នែកទាំងអស់ (baseline · checker-coverage) · ផ្នែកនីមួយៗត្រូវស្ថិតក្នុងក្រុមតែមួយគត់ (ពិនិត្យនៅចុងក្រោយ)។
const PART_GROUPS = [['ក', 'ខ'], ['ក២', 'គ', 'ឃ', 'ង', 'ច', 'ទិសផ្ទុយ'], ['ឆ', 'ក៣'], ['ឈ', 'ជ', 'ញ', 'ដ', 'ឋ']];
const PART = (() => {
    const arg = process.argv.slice(2).find((a) => a.startsWith('--part'));
    if (!arg) return { k: 1, n: 1 };
    const m = /^--part=(\d+)\/(\d+)$/.exec(arg);
    if (!m || +m[2] !== PART_GROUPS.length || +m[1] < 1 || +m[1] > +m[2]) return null;
    return { k: +m[1], n: +m[2] };
})();
const sectionsAsked = new Set();
const inPart = (name) => {
    sectionsAsked.add(name);
    return !!PART && (PART.n === 1 || PART_GROUPS[PART.k - 1].indexOf(name) !== -1);
};

function serve(dir) {
    return new Promise((res) => {
        const s = http.createServer((req, rsp) => {
            let p = decodeURIComponent(req.url.split('?')[0]);
            if (p === '/') p = '/index.html';
            const f = path.join(dir, p);
            if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
            rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' });
            rsp.end(fs.readFileSync(f));
        });
        s.listen(0, '127.0.0.1', () => res(s));
    });
}

// visualViewport ក្លែង ៖ `__kb.set(px)` (គ្មានព្រឹត្តិការណ៍) · `__kb.fire()` · `__kb.open(px)` = set + fire · `__kb.pan(px)` = visual viewport រំកិល (offsetTop) + fire
const FAKE_VIEWPORT = function () {
    const fake = new EventTarget();
    let inset = 0;
    let pan = 0;
    Object.defineProperty(fake, 'height', { get: () => window.innerHeight - inset });
    Object.defineProperty(fake, 'width', { get: () => window.innerWidth });
    Object.defineProperty(fake, 'offsetTop', { get: () => pan });
    Object.defineProperty(fake, 'offsetLeft', { get: () => 0 });
    Object.defineProperty(fake, 'pageTop', { get: () => window.scrollY || 0 });
    Object.defineProperty(fake, 'pageLeft', { get: () => 0 });
    Object.defineProperty(fake, 'scale', { get: () => 1 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: fake });
    const fire = () => { fake.dispatchEvent(new Event('resize')); fake.dispatchEvent(new Event('scroll')); };
    window.__kb = { set(px) { inset = px; }, fire, open(px) { inset = px; fire(); }, pan(px) { pan = px; fire(); } };
};

// bridge Capacitor ក្លែងតិចបំផុត ៖ App ដឹងថាជា APK (`isNativeAndroid()`) · plugin ឆ្លើយ {} (fail-open)
const APK_BRIDGE = function () {
    window.androidBridge = { postMessage() {} };
    window.Capacitor = { PluginHeaders: [], isNativePlatform: () => true, getPlatform: () => 'android',
        nativePromise() { return Promise.resolve({}); }, nativeCallback() { return '1'; } };
};

// meta viewport ពង្រីកបាន ៖ visual viewport ពិតរំកិលបាន (pinch) ដូច keyboard Chrome Android (resizes-visual) រំកិលវា
const ZOOMABLE = function () {
    document.addEventListener('DOMContentLoaded', () => {
        const meta = document.querySelector('meta[name="viewport"]');
        if (meta) meta.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
    });
};

const IOS_FLAGS = function () {
    try { Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: true }); } catch (e) {}
    try {
        const nativeSupports = window.CSS.supports.bind(window.CSS);
        Object.defineProperty(window.CSS, 'supports', {
            configurable: true,
            value: (property, value) => property === '-webkit-touch-callout' && value === 'none' ? true : nativeSupports(property, value)
        });
    } catch (e) {}
};

const TAP_LOG = function () {
    window.__touchEnds = [];
    window.__focusLog = [];
    window.addEventListener('touchend', (e) => { window.__touchEnds.push(e.defaultPrevented); }, false);
    const real = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (options) {
        window.__focusLog.push({ id: this.id || this.tagName, preventScroll: !!(options && options.preventScroll) });
        return real.call(this, options);
    };
};

// ច្បាប់ WebKit (WebPage::elementDidFocus) ៖ ព័ត៌មាន focus ដែលផ្ញើទៅ UI process យកពីការជូនដំណឹងដំបូងរបស់ធាតុ ៖ ព្រឹត្តិការណ៍ `focus` រត់មុនជូនដំណឹង ➜
//    `focus({ preventScroll })` ក្នុងព្រឹត្តិការណ៍នោះ (refocus) ឈ្នះ · preventScroll = false ➜ `_zoomToRevealFocusedElement` រំកិលទំព័រ (iPhone ៖ forceScroll)
const WEBKIT_FOCUS = function () {
    window.__wk = { focused: null, pending: null };
    const real = HTMLElement.prototype.focus;
    const note = (el, options) => {
        if (window.__wk.focused === el) return;
        window.__wk.focused = el;
        window.__wk.pending = { id: el.id || el.tagName, preventScroll: !!(options && options.preventScroll) };
    };
    HTMLElement.prototype.focus = function (options) {
        if (document.activeElement === this) {
            note(this, options);
            return real.call(this, options);
        }
        const r = real.call(this, options);
        if (document.activeElement === this) note(this, options);
        return r;
    };
    document.addEventListener('focusout', (e) => { if (window.__wk.focused === e.target) window.__wk.focused = null; }, true);
};

const FIELD_SELECTOR = 'textarea, input:not([type]), input[type="text"], input[type="number"], input[type="tel"], input[type="password"], ' +
    'input[type="email"], input[type="search"], input[type="url"]';

// ⛔ ប្រអប់រអិលតាម keyboard (MODAL_GLIDE_MS) ៖ វាស់ទីតាំងសម្រាក ➜ រង់ចាំចលនាលើកាតចប់ (ពិដាន ១ វិ. ៖ ចលនាមិនចប់ ➜ វាស់កណ្តាលផ្លូវ ➜ ក្រហម) ·
//    ចលនាខ្លួនវា (ចាប់ពីទីតាំងចាស់ · គ្មានលោត · ទិសដៅ) វាស់ក្នុងផ្នែក (ឆ)
const settle = (page, ms) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)).then(() => {
    const cards = document.getAnimations ? document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.matches && a.effect.target.matches('.modal-content')) : [];
    return Promise.race([Promise.all(cards.map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, 1000))]);
}), ms || 200);

// បិទ keyboard ➜ ផ្នែកទំព័រស្កេនរអិលចុះវិញ ~280 ms ➜ វាស់ទីតាំងខណៈរអិល = ចុចកន្លែងដែលស្លាកចាកចេញហើយ ➜ រង់ចាំការរអិលចប់មុនវាស់
const pageAtRest = (page) => page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#appPages'))
        .filter((a) => Number.isFinite(a.effect.getComputedTiming().endTime)).map((a) => a.finished.catch(() => null))).then(() => true),
    new Promise((r) => setTimeout(() => r(false), 2000))
]));

// ⛔ ផ្នែកបត់បាន (`<details>` ឧ. «🔐 Login ZTO Palm» ក្នុង lookupApiConfigModal) ៖ ប្រអប់វាយក្នុង `<details>` បិទ focus មិនបាន
//    (content-visibility) តែ rect នៅតែមាន ➜ វាស់ដូចអ្នកប្រើដែល **បើក** ផ្នែកនោះរួច ៖ គ្រប់ `<details>` ក្នុង `.modal` បើកពេលវាចូល DOM
//    ⛔ មិនដកប្រអប់វាយទាំងនោះចេញពីការវាស់ឡើយ (keyboard ត្រូវតែត្រឹមត្រូវពេលអ្នកប្រើបើកវា)
const OPEN_MODAL_DETAILS = function () {
    const openAll = () => document.querySelectorAll('.modal details:not([open])').forEach((d) => { d.open = true; });
    new MutationObserver(openAll).observe(document, { subtree: true, childList: true });
    document.addEventListener('DOMContentLoaded', openAll);
};

function observeAuditBridge(page, origin) {
    const started = Date.now(), events = [];
    const errorNames = new Set(['Error', 'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'AggregateError', 'AbortError', 'NetworkError', 'SecurityError']);
    let dropped = 0, stopped = false;
    const assetPath = (raw) => {
        if (typeof raw !== 'string' || raw.length > 4096) return null;
        const url = new URL(raw);
        if (url.origin !== origin || url.username || url.password || url.pathname.length > 200) return null;
        if (url.pathname === '/') return '/index.html';
        return /^\/(?:assets\/[A-Za-z0-9._-]+\.(?:js|css|wasm|svg|png|webp|woff2?)|vendor\/[A-Za-z0-9._/-]+\.(?:js|wasm)|(?:boot-flags|firebase-loader|license-verify|error-reporting)\.js|index\.html)$/.test(url.pathname) ? url.pathname : null;
    };
    const record = (event) => {
        if (stopped) return;
        if (events.length < 20) events.push({ ...event, atMs: Math.max(0, Date.now() - started) });
        else dropped = Math.min(dropped + 1, 1000000);
    };
    const listeners = {
        pageerror(error) {
            try { const name = error && error.name; record({ kind: 'pageerror', name: errorNames.has(name) ? name : 'Error' }); } catch (_) {}
        },
        requestfailed(request) {
            try { const local = assetPath(request.url()); if (local) record({ kind: 'requestfailed', path: local }); } catch (_) {}
        },
        response(response) {
            try {
                const local = assetPath(response.url()), status = response.status();
                if (local && Number.isInteger(status) && status >= 300 && status <= 599) record({ kind: 'response', path: local, status });
            } catch (_) {}
        }
    };
    for (const [event, listener] of Object.entries(listeners)) page.on(event, listener);
    return {
        snapshot: () => ({ events: events.slice(), dropped }),
        stop() {
            if (stopped) return;
            stopped = true;
            for (const [event, listener] of Object.entries(listeners)) page.off(event, listener);
        }
    };
}

async function openApp(browser, port, size, inits, extra) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: size.w, height: size.h }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }, extra || {}));
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const diagnostics = observeAuditBridge(page, 'http://127.0.0.1:' + port);
    try {
        await page.route('**', (r) => r.request().url().startsWith('http://127.0.0.1:' + port) ? r.continue() : r.abort());
        await page.addInitScript(OPEN_MODAL_DETAILS);
        for (const init of inits) await page.addInitScript(init);
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(900);
        const state = await page.evaluate(() => {
            const ready = typeof openModalHelper === 'function' && typeof closeModal === 'function' && typeof openModalIds === 'function';
            return { ready, helpers: ready ? null : { openModalHelper: typeof openModalHelper, closeModal: typeof closeModal, openModalIds: typeof openModalIds } };
        });
        if (!state.ready) console.log('        ភស្តុតាង audit bridge ៖ ' + JSON.stringify({ helpers: state.helpers, ...diagnostics.snapshot() }));
        return { ctx, page, ready: state.ready };
    } finally {
        diagnostics.stop();
    }
}

async function closeAll(page) {
    await page.evaluate(() => { openModalIds().slice().forEach((id) => closeModal(id)); });
    await settle(page, 100);
}

async function modalIdsWithFields(page) {
    return page.evaluate((sel) => Array.from(document.querySelectorAll('.modal'))
        .filter((m) => m.id && m.querySelector(sel)).map((m) => m.id), FIELD_SELECTOR);
}

async function firstVisibleField(page, id) {
    return page.evaluate(({ id, sel }) => {
        const modal = document.getElementById(id);
        const list = Array.from(modal.querySelectorAll(sel));
        const i = list.findIndex((f) => { const r = f.getBoundingClientRect(); const cs = getComputedStyle(f); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !f.disabled && !f.readOnly; });
        return i;
    }, { id, sel: FIELD_SELECTOR });
}

const RECT = function ({ id, index, sel }) {
    const modal = document.getElementById(id);
    const field = Array.from(modal.querySelectorAll(sel))[index];
    const content = modal.querySelector('.modal-content') || modal.firstElementChild;
    const c = content.getBoundingClientRect();
    const f = field.getBoundingClientRect();
    return { card: [Math.round(c.top), Math.round(c.bottom)], field: [Math.round(f.top), Math.round(f.bottom), Math.round(f.left + f.width / 2), Math.round(f.top + Math.min(20, f.height / 2))],
        focused: document.activeElement === field, fitted: modal.classList.contains('modal-kb') };
};

const ANDROID_DEVICES = [
    { label: 'APK ទូរស័ព្ទតូច 360×640 · keyboard 280', w: 360, h: 640, kb: 280, apk: true },
    { label: 'APK ទូរស័ព្ទ 412×915 · keyboard 330', w: 412, h: 915, kb: 330, apk: true },
    { label: 'APK ទូរស័ព្ទផ្តេក 915×412 · keyboard 190', w: 915, h: 412, kb: 190, apk: true },
    { label: 'APK tablet បញ្ឈរ 800×1280 · keyboard 420', w: 800, h: 1280, kb: 420, apk: true },
    { label: 'APK tablet ផ្តេក 1280×800 · keyboard 360', w: 1280, h: 800, kb: 360, apk: true },
    { label: 'PWA Chrome Android 412×915 · keyboard 330', w: 412, h: 915, kb: 330, apk: false },
    { label: 'PWA Chrome Android 360×740 · keyboard 300', w: 360, h: 740, kb: 300, apk: false }
];

const IOS_DEVICES = [
    { label: 'iPhone 393×852', w: 393, h: 852, kb: 336 },
    { label: 'iPad បញ្ឈរ 820×1180', w: 820, h: 1180, kb: 375 }
];

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

// ឧបករណ៍ស្កេន HID ៖ ទូរស័ព្ទ Android (Bluetooth) · iPhone standalone (Bluetooth) · កុំព្យូទ័រ (USB · គ្មាន touch)
const HID_DEVICES = [
    { label: 'Android 412×915 (Bluetooth)', w: 412, h: 915, ctx: { userAgent: ANDROID_UA } },
    { label: 'iPhone 393×852 standalone (Bluetooth)', w: 393, h: 852, ios: true, ctx: { userAgent: IPHONE_UA } },
    { label: 'កុំព្យូទ័រ 1280×800 (USB)', w: 1280, h: 800, ctx: { isMobile: false, hasTouch: false } }
];

// ប្រអប់វាយ Barcode (ទំព័រស្កេន · ក្រៅប្រអប់) ៖ catch = ប្រអប់នៅពីលើបន្ទាត់ keyboard ប៉ាន់ (PAGE_TAP_KEYBOARD_RATIO) ➜ ចាប់ · បើមិនដូច្នោះ ➜ iOS (keyboard បាំង ➜ iOS ត្រូវបង្ហាញ)
const SCANNER_DEVICES = [
    { label: 'iPhone SE 375×667', w: 375, h: 667, kb: 260, ua: IPHONE_UA, catch: true, byCode: false },
    { label: 'iPhone 393×852', w: 393, h: 852, kb: 336, ua: IPHONE_UA, catch: true, byCode: false },
    { label: 'iPhone Pro Max 430×932', w: 430, h: 932, kb: 346, ua: IPHONE_UA, catch: true, byCode: false },
    { label: 'iPhone ផ្តេក 852×393 (ផ្ទាំងស្កេន ២ ជួរឈរ ៖ កន្លែងវាយខាងលើស្តាំ)', w: 852, h: 393, kb: 209, ua: IPHONE_UA, catch: true, byCode: false },
    { label: 'iPad បញ្ឈរ 820×1180 (UA កុំព្យូទ័រ ➜ App ស្គាល់ជាឧបករណ៍ចុច)', w: 820, h: 1180, kb: 375, ua: IPAD_UA, touchPoints: 5, catch: true, byCode: false, safeTop: 24 },
    { label: 'iPad ផ្តេក 1180×820 (UA កុំព្យូទ័រ ➜ App ស្គាល់ជាឧបករណ៍ចុច)', w: 1180, h: 820, kb: 430, ua: IPAD_UA, touchPoints: 5, catch: false, byCode: false, safeTop: 24 },
    { label: 'iPhone 393×852 · status bar 59 · របៀបកញ្ចប់', w: 393, h: 852, kb: 365, ua: IPHONE_UA, catch: true, byCode: false, safeTop: 59, mode: 'parcel' },
    { label: 'iPhone 393×852 · status bar 59 · របៀបដក (វីដេអូ ៖ keyboard ខ្មែរ 365)', w: 393, h: 852, kb: 365, ua: IPHONE_UA, catch: true, byCode: false, safeTop: 59, mode: 'remove' },
    { label: 'iPhone Pro Max 430×932 · status bar 59 · របៀបដក', w: 430, h: 932, kb: 375, ua: IPHONE_UA, catch: true, byCode: false, safeTop: 59, mode: 'remove' },
    { label: 'iPhone SE 375×667 · status bar 20 · របៀបដក (keyboard នឹងបាំង ➜ លើក #appPages)', w: 375, h: 667, kb: 305, ua: IPHONE_UA, catch: true, raise: true, byCode: false, safeTop: 20, mode: 'remove' },
    { label: 'iPhone 393×852 · status bar 59 · របៀបដក · keyboard អង់គ្លេស + របារ ∧∨✓ 420 (វីដេអូ ៖ ធ្លាប់បើក ➜ ចាំ 420 ➜ keyboard នឹងបាំង ➜ លើក #appPages)', w: 393, h: 852, kb: 420, ua: IPHONE_UA, catch: true, raise: true, byCode: false, safeTop: 59, mode: 'remove', learn: [420] },
    { label: 'iPhone 393×852 · status bar 59 · របៀបដក ក្រោយ keyboard បើកម្តង (លោតហួស 420 ➜ ស្ងប់ 365 ៖ ចាំ 365)', w: 393, h: 852, kb: 365, ua: IPHONE_UA, catch: true, byCode: false, safeTop: 59, mode: 'remove', learn: [420, 365] },
    { label: 'Chrome Android 411×830 · របៀបដក (វីដេអូ ៖ keyboard ខ្មែរ + របារ URL 407)', w: 411, h: 830, kb: 407, ua: ANDROID_UA, android: true, catch: true, byCode: false, mode: 'remove' },
    { label: 'Chrome Android 360×740 · របៀបដក · keyboard 300', w: 360, h: 740, kb: 300, ua: ANDROID_UA, android: true, catch: true, byCode: false, mode: 'remove' },
    { label: 'Chrome Android 412×915 · របៀបកញ្ចប់ · keyboard 330', w: 412, h: 915, kb: 330, ua: ANDROID_UA, android: true, catch: true, byCode: false },
    { label: 'Android tablet បញ្ឈរ 800×1280 · របៀបដក · keyboard 420', w: 800, h: 1280, kb: 420, ua: ANDROID_UA, android: true, catch: true, byCode: false, mode: 'remove' },
    { label: 'Android ផ្តេក 915×412 · keyboard 190 (ផ្ទាំងស្កេន ២ ជួរឈរ)', w: 915, h: 412, kb: 190, ua: ANDROID_UA, android: true, catch: true, byCode: false },
    { label: 'Android ផ្តេក 780×360 · របៀបដក · keyboard 200 (A124)', w: 780, h: 360, kb: 200, ua: ANDROID_UA, android: true, catch: true, byCode: false, mode: 'remove' },
    { label: 'Android tablet ផ្តេក 1280×800 · របៀបដក · keyboard 360', w: 1280, h: 800, kb: 360, ua: ANDROID_UA, android: true, catch: false, byCode: false, mode: 'remove' }
];

// របារស្ថានភាព iPhone (safe-area-inset-top) ៖ Chromium មាន env(safe-area-*) = ០ ➜ រុញទំព័រចុះតាមកម្ពស់ពិត (វាស់ពីវីដេអូ ៖ កន្លែងវាយរបៀបដក បាត 442pt លើ 852)
const SAFE_TOP = function (px) {
    document.addEventListener('DOMContentLoaded', () => {
        const s = document.createElement('style');
        s.textContent = 'html.ios-standalone body { padding-top: ' + px + 'px !important; }';
        document.head.appendChild(s);
    });
};

(async () => {
    const server = await serve(APP);
    const port = server.address().port;
    const browser = await chromium.launch({ executablePath: CHROME });
    try {
        const exists = fs.existsSync(path.join(APP, 'index.html'));
        check(exists, 'App ZoeW (audit build) រកឃើញ ៖ ' + APP);
        if (!exists) return;
        check(!!PART, '⛔ --part ត្រូវជា k/' + PART_GROUPS.length, process.argv.slice(2).join(' '));
        if (!PART) return;
        if (PART.n > 1) {
            console.log('  ផ្នែក ' + PART.k + '/' + PART.n + ' ៖ ' + PART_GROUPS[PART.k - 1].join(' · '));
            let runall = '';
            try { runall = fs.readFileSync(path.join(__dirname, 'run-all.sh'), 'utf8').replace(/^\s*#.*$/gm, ''); } catch (e) {}
            const listed = [];
            for (let k = 1; k <= PART.n; k++) {
                if (new RegExp('node\\s+tools/audit-tools/modal-keyboard-device-test\\.js\\s+--part=' + k + '/' + PART.n + '(?=\\s|$)', 'm').test(runall)) listed.push(k);
            }
            check(listed.length === PART.n, '⛔ run-all.sh រត់ផ្នែកទាំង ' + PART.n + ' (ផ្នែកដែលបាត់ = ករណីដែលគ្មាននរណារត់)', 'ឃើញ ' + listed.join(','));
        }

        if (inPart('ក')) {
            console.log('\n=== (ក) Android ៖ keyboard ចាប់ផ្តើមលោត (visualViewport បង្រួម · viewport នៅកម្ពស់ដើម) ➜ ចប់ (viewport បង្រួម) ➜ ប្រអប់ផ្លាស់ទីតែម្តង ===');
            let androidMeasured = 0;
            for (const dev of ANDROID_DEVICES) {
                const { ctx, page, ready } = await openApp(browser, port, dev, dev.apk ? [APK_BRIDGE, FAKE_VIEWPORT] : [FAKE_VIEWPORT], dev.apk ? null : { userAgent: ANDROID_UA });
                const kind = ready && await page.evaluate((apk) => apk ? !!(window.Capacitor && window.Capacitor.isNativePlatform()) : !window.Capacitor && /Android/.test(navigator.userAgent), dev.apk);
                if (!ready || !kind) { bad(dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const ids = await modalIdsWithFields(page);
                const problems = [];
                let measured = 0, movedAtStart = 0, staleMeasured = 0;
                for (const id of ids) {
                    await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const index = await firstVisibleField(page, id);
                    if (index < 0) continue;
                    await page.evaluate(({ id, index, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel))[index].focus({ preventScroll: true }), { id, index, sel: FIELD_SELECTOR });
                    const base = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await settle(page, 160);
                    const hold = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    let stale = null;
                    if (dev.apk) {
                        await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                        await page.evaluate(() => window.__kb.fire());
                        await settle(page, 60);
                        stale = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    }
                    await page.evaluate(() => window.__kb.set(0));
                    await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                    await page.evaluate(() => window.__kb.fire());
                    await settle(page, 200);
                    const after = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    measured++;
                    if (stale) staleMeasured++;
                    if (Math.abs(hold.card[0] - base.card[0]) > 1) movedAtStart++;
                    const line = dev.h - dev.kb;
                    const issues = [];
                    if (Math.abs(hold.card[0] - after.card[0]) > 1 || Math.abs(hold.card[1] - after.card[1]) > 1) issues.push('ផ្លាស់ទីពីរដង ' + base.card[0] + ' ➜ ' + hold.card[0] + ' ➜ ' + after.card[0] + ' (បាត ' + hold.card[1] + ' ➜ ' + after.card[1] + ')');
                    if (stale && (Math.abs(stale.card[0] - hold.card[0]) > 1 || Math.abs(stale.card[1] - hold.card[1]) > 1)) issues.push('ស្ទុះពេល WebView បង្រួម (inset keyboard ចាស់) ' + hold.card[0] + ' ➜ ' + stale.card[0] + ' ➜ ' + after.card[0] + ' (បាត ' + hold.card[1] + ' ➜ ' + stale.card[1] + ')');
                    if (hold.card[1] > line + 1) issues.push('បាតកាត ' + hold.card[1] + ' នៅក្រោយ keyboard ' + line);
                    if (hold.card[0] < 0) issues.push('កំពូលកាតផុតអេក្រង់ ' + hold.card[0]);
                    if (hold.field[0] < 0 || hold.field[1] > line + 1) issues.push('ប្រអប់វាយមើលមិនឃើញ [' + hold.field[0] + ',' + hold.field[1] + ']');
                    if (!hold.focused || !hold.fitted) issues.push('focus/.modal-kb');
                    if (issues.length) problems.push(id + ' ៖ ' + issues.join(' · '));
                }
                androidMeasured += measured;
                check(measured >= 15 && movedAtStart >= Math.floor(measured * 0.6) && problems.length === 0 && (!dev.apk || staleMeasured === measured),
                    '⛔ ' + dev.label + ' ៖ ' + measured + ' ប្រអប់ ➜ ផ្លាស់ទីតែម្តងពេល keyboard ចាប់ផ្តើម (ទីតាំងពេលលោត = ក្រោយ viewport បង្រួម ±1px) · បាតនៅពីលើ keyboard · ប្រអប់វាយមើលឃើញ' +
                        (dev.apk ? ' · APK ៖ WebView បង្រួមពេល Chromium នៅរាយការណ៍ keyboard (inset ចាស់) ➜ ប្រអប់មិនស្ទុះ' : ''),
                    JSON.stringify({ measured, movedAtStart, staleMeasured, problems: problems.slice(0, 6) }));
                await ctx.close();
            }
            check(androidMeasured >= ANDROID_DEVICES.length * 15, 'ជាន់អប្បបរមា ៖ Android វាស់ ' + androidMeasured + ' ករណី (ឧបករណ៍ ' + ANDROID_DEVICES.length + ')');
        }

        if (inPart('ក៣')) {
            console.log('\n=== (ក៣) សំណើម្ចាស់ ៖ «Modal ផ្សេងៗ … សូមផ្ទៀងផ្ទាត់ម្តងទៀតក្រែងមានចន្លោះ» ➜ Android APK · PWA ៖ គ្រប់ប្រអប់វាយដែលមើលឃើញ (មិនមែនតែទីមួយ) ក្នុងគ្រប់ប្រអប់ ➜ keyboard មិនបាំង ===');
            let everyMeasured = 0;
            for (const dev of ANDROID_DEVICES.filter((d) => d.w === 360)) {
                const { ctx, page, ready } = await openApp(browser, port, dev, dev.apk ? [APK_BRIDGE, FAKE_VIEWPORT] : [FAKE_VIEWPORT], dev.apk ? null : { userAgent: ANDROID_UA });
                if (!ready) { bad('(ក៣) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const ids = await modalIdsWithFields(page);
                const problems = [];
                let measured = 0;
                for (const id of ids) {
                    await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const indexes = await page.evaluate(({ id, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel)).map((f, i) => {
                        const r = f.getBoundingClientRect();
                        const cs = getComputedStyle(f);
                        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !f.disabled && !f.readOnly ? i : -1;
                    }).filter((i) => i >= 0), { id, sel: FIELD_SELECTOR });
                    for (const index of indexes) {
                        await page.setViewportSize({ width: dev.w, height: dev.h });
                        await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                        await settle(page, 120);
                        await page.evaluate(({ id, index, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel))[index].focus({ preventScroll: true }), { id, index, sel: FIELD_SELECTOR });
                        await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                        await settle(page, 200);
                        const hold = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                        await page.evaluate(() => window.__kb.set(0));
                        await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                        await page.evaluate(() => window.__kb.fire());
                        await settle(page, 250);
                        const after = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                        measured++;
                        const line = dev.h - dev.kb;
                        const issues = [];
                        if (!hold.focused || !after.focused) issues.push('បាត់ focus');
                        if (hold.field[0] < 0 || hold.field[1] > line + 1) issues.push('ពេល keyboard លោត ប្រអប់វាយ [' + hold.field[0] + ',' + hold.field[1] + '] ក្រៅផ្ទៃ ០–' + line);
                        if (after.field[0] < 0 || after.field[1] > line + 1) issues.push('ក្រោយ viewport បង្រួម ប្រអប់វាយ [' + after.field[0] + ',' + after.field[1] + '] ក្រៅផ្ទៃ ០–' + line);
                        if (issues.length) problems.push(id + '#' + index + ' ៖ ' + issues.join(' · '));
                        await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
                    }
                }
                everyMeasured += measured;
                check(measured >= 30 && problems.length === 0,
                    '⛔ ' + dev.label + ' ៖ គ្រប់ប្រអប់វាយ ' + measured + ' ក្នុង ' + ids.length + ' ប្រអប់ ➜ keyboard លោត · viewport បង្រួម ➜ ប្រអប់វាយនៅក្នុងផ្ទៃមើលឃើញ (មិនបាំង)',
                    JSON.stringify({ measured, problems: problems.slice(0, 8), more: Math.max(0, problems.length - 8) }));
                await ctx.close();
            }
            check(everyMeasured >= 60, 'ជាន់អប្បបរមា ៖ (ក៣) វាស់ ' + everyMeasured + ' ប្រអប់វាយ');
        }

        if (inPart('ក២')) {
            console.log('\n=== (ក២) វីដេអូ Android (keyboard លេខ) ៖ keyboard ប្រាប់កម្ពស់ចាស់ (QWERTY +80) ពេលចាប់ផ្តើម ហើយស្ងប់ keyboard លេខ ➜ លើកដំបូង ៖ កាតមិនចុះ · ចាំកម្ពស់ពិត ➜ លើកក្រោយ ៖ កាតទៅទីតាំងពិតតែម្តង ===');
            for (const dev of ANDROID_DEVICES.filter((d) => d.h > d.w)) {
                const { ctx, page, ready } = await openApp(browser, port, dev, dev.apk ? [APK_BRIDGE, FAKE_VIEWPORT] : [FAKE_VIEWPORT], dev.apk ? null : { userAgent: ANDROID_UA });
                if (!ready) { bad('(ក២) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const ids = (await modalIdsWithFields(page)).filter((id) => ['manualAdjustModal', 'editPhoneModal', 'editBarcodePriceModal', 'exchangeRateModal', 'phoneModal'].includes(id));
                const problems = [];
                let measured = 0, wouldDrop = 0, learnedOnce = 0;
                for (const id of ids) {
                    const runs = [];
                    for (let round = 0; round < 2; round++) {
                        await page.setViewportSize({ width: dev.w, height: dev.h });
                        await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                        await closeAll(page);
                        await page.evaluate((m) => openModalHelper(m), id);
                        await settle(page, 320);
                        const index = await firstVisibleField(page, id);
                        if (index < 0) break;
                        await page.evaluate(({ id, index, sel }) => { const f = Array.from(document.getElementById(id).querySelectorAll(sel))[index]; f.dispatchEvent(new Event('pointerdown', { bubbles: true })); f.focus({ preventScroll: true }); }, { id, index, sel: FIELD_SELECTOR });
                        await page.evaluate((kb) => window.__kb.open(kb), dev.kb + 80);
                        await settle(page, 160);
                        const hold = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                        await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                        if (dev.apk) {
                            await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                            await settle(page, 60);
                        }
                        await page.evaluate(() => window.__kb.open(0));
                        await settle(page, Math.max(200, KEYBOARD_SETTLE_FLOOR + 150));
                        const after = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                        const mem = await page.evaluate(() => localStorage.getItem('zoew_keyboard_inset_v1') || '');
                        runs.push({ hold, after, natural: Math.round((dev.h - dev.kb - (hold.card[1] - hold.card[0])) / 2), learned: mem.includes(':' + dev.kb) });
                    }
                    if (runs.length < 2) continue;
                    measured++;
                    const [first, second] = runs;
                    const line = dev.h - dev.kb;
                    if (first.natural > first.hold.card[0] + 2) wouldDrop++;
                    if (first.learned) learnedOnce++; else problems.push(id + ' ៖ មិនចាំ ' + JSON.stringify(await page.evaluate(() => localStorage.getItem('zoew_keyboard_inset_v1'))));
                    if (Math.abs(first.after.card[0] - first.hold.card[0]) > 1) problems.push(id + ' ៖ លើកដំបូងចុះ ' + first.hold.card[0] + ' ➜ ' + first.after.card[0]);
                    if (Math.abs(second.after.card[0] - second.hold.card[0]) > 1) problems.push(id + ' ៖ លើកក្រោយផ្លាស់ទីពីរដង ' + second.hold.card[0] + ' ➜ ' + second.after.card[0]);
                    if (second.after.fitted || Math.abs(second.hold.card[0] - second.natural) > 2) problems.push(id + ' ៖ លើកក្រោយមិនទៅទីតាំងពិតតែម្តង ' + second.hold.card[0] + ' ➜ ' + second.after.card[0] + ' (ពិត ' + second.natural + ' · .modal-kb ' + second.after.fitted + ')');
                    for (const r of runs) if (r.after.card[1] > line + 1 || r.after.card[0] < 0 || r.after.field[1] > line + 1) problems.push(id + ' ៖ មើលមិនឃើញ ' + JSON.stringify(r.after));
                }
                check(measured >= 4 && wouldDrop >= 1 && learnedOnce === measured && problems.length === 0,
                    '⛔ ' + dev.label + ' ៖ ' + measured + ' ផ្ទាំងលេខ ➜ keyboard ប្រាប់ ' + (dev.kb + 80) + ' ហើយ' + (dev.apk ? ' WebView' : ' ទំព័រ') + ' បង្រួមតាម keyboard ពិត ' + dev.kb + ' ➜ លើកដំបូងកាតមិនចុះ · ចាំ ' + dev.kb + ' ➜ លើកក្រោយកាតទៅទីតាំងពិតតែម្តង (ទោះ keyboard ប្រាប់ចាស់) · មើលឃើញពេញ',
                    JSON.stringify({ measured, wouldDrop, learnedOnce, problems: problems.slice(0, 6) }));
                await ctx.close();
            }
        }

        if (inPart('ខ')) {
            console.log('\n=== (ខ) iPhone · iPad (standalone) ៖ ប្រអប់វាយដែល focus ដោយកូដ (គ្មាន keyboard) ➜ ចុច ➜ preventDefault + focus({ preventScroll }) · keyboard បើក ➜ iOS ===');
            for (const dev of IOS_DEVICES) {
                const { ctx, page, ready } = await openApp(browser, port, dev, [IOS_FLAGS, FAKE_VIEWPORT, TAP_LOG]);
                if (!ready) { bad(dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const ids = await modalIdsWithFields(page);
                const problems = [];
                let measured = 0;
                for (const id of ids) {
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const index = await firstVisibleField(page, id);
                    if (index < 0) continue;
                    await page.evaluate(({ id, index, sel }) => { Array.from(document.getElementById(id).querySelectorAll(sel))[index].focus({ preventScroll: true }); window.__touchEnds = []; window.__focusLog = []; }, { id, index, sel: FIELD_SELECTOR });
                    const at = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    const hit = await page.evaluate(({ x, y, id }) => { const el = document.elementFromPoint(x, y); return !!el && !!el.closest('#' + id) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'); }, { x: at.field[2], y: at.field[3], id });
                    if (!hit) continue;
                    await page.touchscreen.tap(at.field[2], at.field[3]);
                    await settle(page, 120);
                    const first = await page.evaluate(({ id, index, sel }) => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.slice(), focused: document.activeElement === Array.from(document.getElementById(id).querySelectorAll(sel))[index], scrollY: window.scrollY }), { id, index, sel: FIELD_SELECTOR });
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await settle(page, 160);
                    const again = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    await page.touchscreen.tap(again.field[2], Math.max(again.field[0] + 4, Math.min(again.field[3], again.field[1] - 4)));
                    await settle(page, 120);
                    const second = await page.evaluate(() => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.length }));
                    measured++;
                    const issues = [];
                    if (first.prevented[0] !== true) issues.push('ចុចលើកទី ១ មិនត្រូវចាប់');
                    if (first.focus.length !== 1 || !first.focus[0].preventScroll) issues.push('focus ' + JSON.stringify(first.focus));
                    if (!first.focused) issues.push('បាត់ focus');
                    if (first.scrollY !== 0) issues.push('document រំកិល ' + first.scrollY);
                    if (second.prevented[1] !== false || second.focus !== 1) issues.push('keyboard បើក ➜ មិនមែន ' + os + ' ' + JSON.stringify(second));
                    if (issues.length) problems.push(id + ' ៖ ' + issues.join(' · '));
                }
                check(measured >= 12 && problems.length === 0,
                    '⛔ ' + dev.label + ' ៖ ' + measured + ' ប្រអប់ ➜ ប្រអប់វាយ focus ដោយកូដ (keyboard បិទ) ➜ ចុច ➜ ចាប់ (preventScroll · នៅ focus · document ០) · keyboard បើក ➜ iOS ធ្វើខ្លួនឯង',
                    JSON.stringify({ measured, problems: problems.slice(0, 6) }));

                await closeAll(page);
                await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                const batchReady = await page.evaluate(() => typeof openBatchScanModal === 'function');
                if (!batchReady) { bad(dev.label + ' ៖ openBatchScanModal'); await ctx.close(); continue; }
                await page.evaluate(() => { uiState.entryScanMode = 'parcel'; openBatchScanModal(); });
                await settle(page, 450);
                const bat = await page.evaluate(() => {
                    const el = document.getElementById('batchBarcodeInput');
                    const r = el.getBoundingClientRect();
                    window.__touchEnds = [];
                    window.__focusLog = [];
                    return { focused: document.activeElement === el, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(20, r.height / 2)) };
                });
                await page.touchscreen.tap(bat.x, bat.y);
                await settle(page, 160);
                const res = await page.evaluate(() => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.slice(), focused: document.activeElement && document.activeElement.id, scrollY: window.scrollY }));
                check(bat.focused && res.prevented[0] === true && res.focus.length === 1 && res.focus[0].preventScroll && res.focused === 'batchBarcodeInput' && res.scrollY === 0,
                    '⛔ ' + dev.label + ' ៖ «📋 បញ្ចូលច្រើន» ពិត (focus ក្រោយ ១៥០ms · គ្មាន keyboard) ➜ ចុច ➜ ចាប់ · focus({ preventScroll }) ម្តង · ទំព័រមិនរំកិល',
                    JSON.stringify({ bat, res }));
                await ctx.close();
            }
        }

        if (inPart('គ')) {
            console.log('\n=== (គ) iPhone · iPad (standalone) · Chrome Android ៖ ចុចប្រអប់វាយ Barcode (hwScannerInput · ទំព័រស្កេន) ➜ ទំព័រមិនធ្លាក់/មិនរំកិល (preventDefault + focus({ preventScroll })) · keyboard នឹងបាំងប្រអប់ ➜ ប្រព័ន្ធធ្វើខ្លួនឯង ===');
            for (const dev of SCANNER_DEVICES) {
                const os = dev.android ? 'Android' : 'iOS';
                const inits = dev.android ? [FAKE_VIEWPORT, TAP_LOG] : [IOS_FLAGS, FAKE_VIEWPORT, TAP_LOG];
                if (dev.safeTop) inits.push('(' + SAFE_TOP.toString() + ')(' + dev.safeTop + ');');
                if (dev.touchPoints) inits.push("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => " + dev.touchPoints + ', configurable: true });');
                const { ctx, page, ready } = await openApp(browser, port, dev, inits, { userAgent: dev.ua });
                const pageReady = ready && await page.evaluate(() => typeof switchAppPage === 'function' && typeof setEntryScanMode === 'function');
                if (!pageReady) { bad(dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                await closeAll(page);
                if (dev.learn) {
                    await page.evaluate(() => { switchAppPage('entry'); setEntryScanMode('parcel'); document.getElementById('hwScannerInput').focus({ preventScroll: true }); });
                    for (const px of dev.learn) { await page.evaluate((v) => window.__kb.open(v), px); await settle(page, 60); }
                    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.__kb.open(0); });
                    await settle(page, 120);
                }
                await page.evaluate((m) => { switchAppPage('entry'); setEntryScanMode(m); openModalIds().slice().forEach((id) => closeModal(id)); }, dev.mode || 'parcel');
                await settle(page, 400);
                const at = await page.evaluate(() => {
                    const el = document.getElementById('hwScannerInput');
                    const r = el.getBoundingClientRect();
                    const x = Math.round(r.left + Math.min(40, r.width / 2));
                    const y = Math.round(r.top + r.height / 2);
                    const hit = document.elementFromPoint(x, y) === el;
                    window.__touchEnds = [];
                    window.__focusLog = [];
                    return { x, y, bottom: Math.round(r.bottom), hit, focused: document.activeElement === el, h: window.innerHeight };
                });
                if (!at.hit) { bad(dev.label + ' ៖ ប្រអប់វាយ Barcode មិននៅលើអេក្រង់', JSON.stringify(at)); await ctx.close(); continue; }
                await page.touchscreen.tap(at.x, at.y);
                await settle(page, 160);
                const first = await page.evaluate(() => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.slice(), focused: document.activeElement && document.activeElement.id, scrollY: window.scrollY }));
                const issues = [];
                if (at.focused !== dev.byCode) issues.push('focus មុនចុច ' + at.focused);
                if (dev.catch) {
                    if (first.prevented[0] !== true) issues.push('ចុចមិនត្រូវចាប់ (' + os + ' រំកិលទំព័រ)');
                    if (first.focus.length !== 1 || !first.focus[0].preventScroll || first.focus[0].id !== 'hwScannerInput') issues.push('focus ' + JSON.stringify(first.focus));
                    if (first.focused !== 'hwScannerInput') issues.push('បាត់ focus');
                    if (first.scrollY !== 0) issues.push('document រំកិល ' + first.scrollY);
                    const raised = await page.evaluate(() => document.getElementById('appPages').scrollTop);
                    if (dev.raise ? !(raised > 0) : raised !== 0) issues.push('#appPages ' + raised + (dev.raise ? ' ៖ keyboard នឹងបាំង ➜ ត្រូវលើក' : ' ៖ ប្រអប់នៅពីលើ keyboard ➜ មិនត្រូវរំកិល'));
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await settle(page, dev.raise ? 700 : 160);
                    const now = await page.evaluate(() => {
                        const r = document.getElementById('hwScannerInput').getBoundingClientRect();
                        const nav = document.querySelector('.app-navbar').getBoundingClientRect();
                        return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + r.height / 2), top: Math.round(r.top), bottom: Math.round(r.bottom), navTop: Math.round(nav.top), navBottom: Math.round(nav.bottom), scrollY: window.scrollY };
                    });
                    if (now.scrollY !== 0 || now.navTop < 0) issues.push('navbar/document រំកិល ' + JSON.stringify(now));
                    if (now.top < now.navBottom) issues.push('ប្រអប់ឡើងក្រោម navbar ' + JSON.stringify(now));
                    await page.touchscreen.tap(now.x, now.y);
                    await settle(page, 120);
                    const second = await page.evaluate(() => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.length }));
                    if (second.prevented[1] !== false || second.focus !== 1) issues.push('keyboard បើក ➜ មិនមែន iOS ' + JSON.stringify(second));
                    if (now.bottom + 8 > at.h - dev.kb) issues.push('keyboard ពិត (' + dev.kb + ') បាំងប្រអប់ ' + now.bottom);
                } else {
                    if (first.prevented[0] !== false) issues.push('keyboard នឹងបាំងប្រអប់ ➜ ត្រូវទុកឲ្យ ' + os + ' តែត្រូវចាប់');
                    if (first.focus.some((f) => f.preventScroll)) issues.push('focus ' + JSON.stringify(first.focus));
                    if (at.bottom + 8 <= at.h - dev.kb) issues.push('ប្រអប់នៅពីលើ keyboard ពិត (' + dev.kb + ') ➜ ករណីនេះមិនមែនទិសផ្ទុយ');
                }
                check(issues.length === 0,
                    (dev.catch ? '⛔ ' : 'ទិសផ្ទុយ ៖ ') + dev.label + ' ៖ ចុចប្រអប់វាយ Barcode (' + (dev.byCode ? 'focus ដោយកូដ · គ្មាន keyboard' : 'មិនទាន់ focus') + ') ➜ ' +
                        (dev.catch ? 'ចាប់ · focus({ preventScroll }) · document ០ · ' + (dev.raise ? 'keyboard នឹងបាំង ➜ #appPages ឡើង (navbar នៅនឹង) ➜ ប្រអប់នៅពីលើ keyboard ពិត · ' : '') + 'keyboard បើក ➜ ' + os : 'keyboard នឹងបាំងប្រអប់ ➜ ' + os + ' ធ្វើខ្លួនឯង'),
                    JSON.stringify({ at, first, issues }));
                if (dev.catch && !dev.byCode) {
                    const near = [];
                    for (const sel of ['#hardwareScannerLabel', '#hardwareScannerBox .scanner-input-wrapper .icon']) {
                        await page.evaluate(() => { window.__kb.open(0); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
                        await settle(page, 120);
                        await pageAtRest(page);
                        const spot = await page.evaluate((sel) => {
                            const el = document.querySelector(sel);
                            if (!el) return null;
                            const r = el.getBoundingClientRect();
                            const x = Math.round(r.left + Math.min(20, r.width / 2));
                            const y = Math.round(r.top + r.height / 2);
                            const hit = document.elementFromPoint(x, y);
                            window.__touchEnds = [];
                            window.__focusLog = [];
                            return { x, y, hit: !!hit && el.contains(hit) };
                        }, sel);
                        if (!spot || !spot.hit) { near.push({ sel, spot, miss: true }); continue; }
                        await page.touchscreen.tap(spot.x, spot.y);
                        await settle(page, 160);
                        near.push(Object.assign({ sel }, await page.evaluate(() => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.slice(),
                            focused: document.activeElement && document.activeElement.id, scrollY: window.scrollY }))));
                    }
                    const nearOk = near.length === 2 && near.every((n) => !n.miss &&
                        n.prevented[0] === true && n.focus.length === 1 && n.focus[0].preventScroll && n.focus[0].id === 'hwScannerInput' && n.focused === 'hwScannerInput' && n.scrollY === 0);
                    check(nearOk, '⛔ ' + dev.label + ' ៖ ចុចស្លាក «ស្កេន Barcode…» · រូប ⚡ ➜ ចាប់ដូចចុចប្រអប់ (' +
                        (dev.android ? 'វីដេអូ IMG_957 ៖ Android blur រួច focus វិញ ទំព័រលោត' : 'label មិនឲ្យ iOS focus រំកិលទំព័រ') + ') · focus({ preventScroll }) · document ០', JSON.stringify(near));
                    {
                        await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                        await settle(page, 700);
                        const held = [];
                        const start = await page.evaluate(() => ({ focused: document.activeElement && document.activeElement.id, raised: document.getElementById('appPages').scrollTop }));
                        for (const sel of ['#hardwareScannerLabel', '#hardwareScannerBox .scanner-input-wrapper .icon']) {
                            const spot = await page.evaluate((sel) => {
                                const el = document.querySelector(sel);
                                if (!el) return null;
                                const r = el.getBoundingClientRect();
                                const x = Math.round(r.left + Math.min(20, r.width / 2));
                                const y = Math.round(r.top + r.height / 2);
                                const hit = document.elementFromPoint(x, y);
                                window.__touchEnds = [];
                                window.__focusLog = [];
                                return { x, y, hit: !!hit && el.contains(hit) };
                            }, sel);
                            if (!spot || !spot.hit) { held.push({ sel, spot, miss: true }); continue; }
                            await page.touchscreen.tap(spot.x, spot.y);
                            await settle(page, 300);
                            held.push(Object.assign({ sel }, await page.evaluate(() => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.length,
                                focused: document.activeElement && document.activeElement.id, raised: document.getElementById('appPages').scrollTop, scrollY: window.scrollY }))));
                        }
                        const heldOk = start.focused === 'hwScannerInput' && held.length === 2 && held.every((n) => !n.miss && n.focus === 0 &&
                            n.focused === 'hwScannerInput' && n.raised === start.raised && n.scrollY === 0);
                        check(heldOk, '⛔ ' + dev.label + ' ៖ keyboard បើក · ប្រអប់ Barcode focus ➜ ចុចស្លាក · ⚡ ➜ mousedown · click លើផ្នែកកាតលេប (មិន blur · គ្មាន focus ម្ដងទៀត) · #appPages មិនរំកិល · document ០ (វីដេអូ IMG_957)',
                            JSON.stringify({ start, held }));
                    }
                }
                await ctx.close();
            }
        }

        if (inPart('ឃ')) {
            console.log('\n=== (ឃ) Chrome Android ៖ visual viewport រំកិលរួច (keyboard បើកពីប្រអប់មុន) ➜ ចុចស្វែងរក tab ស្កេន ➜ ទំព័រត្រឡប់កំពូល · ប្រអប់ស្វែងរកនៅក្នុងផ្ទៃមើលឃើញ (visual viewport ពិត ៖ pinch) ===');
            for (const mode of ['parcel', 'locker']) {
                const field = mode === 'locker' ? 'lockerListSearchInput' : 'entryListSearchInput';
                const { ctx, page, ready } = await openApp(browser, port, { w: 411, h: 830 }, [ZOOMABLE, TAP_LOG], { userAgent: ANDROID_UA, deviceScaleFactor: 2.625 });
                const pageReady = ready && await page.evaluate(() => typeof switchAppPage === 'function' && typeof setEntryScanMode === 'function');
                if (!pageReady) { bad('(ឃ) ' + mode + ' ៖ audit bridge'); await ctx.close(); continue; }
                await page.evaluate((m) => { openModalIds().slice().forEach((id) => closeModal(id)); switchAppPage('entry'); setEntryScanMode(m); }, mode);
                await settle(page, 400);
                await page.evaluate(() => { if (openModalIds().length && typeof chooseLocker === 'function') chooseLocker('A5'); openModalIds().slice().forEach((id) => closeModal(id)); });
                await settle(page, 400);
                const cdp = await ctx.newCDPSession(page);
                await cdp.send('Input.synthesizePinchGesture', { x: 205, y: 800, scaleFactor: 1.12, relativeSpeed: 600 });
                await settle(page, 500);
                const before = await page.evaluate((id) => {
                    const r = document.getElementById(id).getBoundingClientRect();
                    window.__touchEnds = [];
                    window.__focusLog = [];
                    return { off: Math.round(visualViewport.offsetTop), offL: visualViewport.offsetLeft, scale: visualViewport.scale, top: Math.round(r.top), bottom: Math.round(r.bottom), left: r.left, width: r.width };
                }, field);
                if (!(before.off > 0)) { bad('(ឃ) ' + mode + ' ៖ visual viewport មិនរំកិល (pinch)', JSON.stringify(before)); await ctx.close(); continue; }
                await page.touchscreen.tap(Math.round(before.left + Math.min(40, before.width / 2) - before.offL), Math.round((before.top + before.bottom) / 2 - before.off));
                await settle(page, 900);
                const after = await page.evaluate((id) => {
                    const el = document.getElementById(id);
                    const r = el.getBoundingClientRect();
                    return { off: Math.round(visualViewport.offsetTop), height: Math.round(visualViewport.height), focused: document.activeElement === el, collapsed: uiState.entryPanelCollapsed,
                        top: Math.round(r.top), bottom: Math.round(r.bottom), prevented: window.__touchEnds.slice(), focus: window.__focusLog.slice() };
                }, field);
                check(after.prevented[0] === true && after.focused && after.collapsed && after.off === 0 && after.top >= after.off && after.bottom <= after.off + after.height &&
                    after.focus.length === 1 && after.focus[0].preventScroll,
                    '⛔ Chrome Android 411×830 · ' + field + ' ៖ visual viewport រំកិល ' + before.off + 'px ➜ ចុចស្វែងរក ➜ offsetTop ០ (navbar ឃើញ) · ផ្ទាំងបង្រួម · ប្រអប់ស្វែងរកនៅក្នុងផ្ទៃមើលឃើញ · focus({ preventScroll }) ម្តង',
                    JSON.stringify({ before, after }));
                await ctx.close();
            }
        }

        if (inPart('ង')) {
            console.log('\n=== (ង) ឧបករណ៍ស្កេន Bluetooth/USB (keyboard HID ៖ ព្រឹត្តិការណ៍ keyboard ពិតរបស់ Chromium) ➜ ស្កេនមិនបាត់ · keyboard ខ្មែរ ➜ លេខឡាតាំង · suffix Tab ===');
            for (const dev of HID_DEVICES) {
                const { ctx, page, ready } = await openApp(browser, port, dev, dev.ios ? [IOS_FLAGS] : [], dev.ctx);
                const pageReady = ready && await page.evaluate(() => typeof switchAppPage === 'function' && typeof setEntryScanMode === 'function' && typeof scanState === 'object');
                if (!pageReady) { bad('(ង) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const reset = async () => {
                    await page.evaluate(() => {
                        openModalIds().slice().forEach((id) => closeModal(id));
                        switchAppPage('entry');
                        setEntryScanMode('parcel');
                        scanState.pendingBarcode = '';
                        document.getElementById('hwScannerInput').value = '';
                        if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
                    });
                    await settle(page, 250);
                };
                const result = () => page.evaluate(() => ({ pending: scanState.pendingBarcode, phoneModal: openModalIds().includes('phoneModal'), scrollY: window.scrollY,
                    active: document.activeElement && document.activeElement.id, field: document.getElementById('hwScannerInput').value }));
                const code = '77100000308751';
                await reset();
                const before = await page.evaluate(() => document.activeElement === document.body);
                await page.keyboard.type(code, { delay: 8 });
                await page.keyboard.press('Enter');
                await settle(page, 300);
                const plain = await result();
                check(before && plain.pending === code && plain.phoneModal && plain.scrollY === 0,
                    '⛔ ' + dev.label + ' ៖ គ្មានអ្វី focus ➜ ស្កេន ' + code + ' + Enter ➜ ផ្ទាំងបញ្ជាក់បើកជាមួយ Barcode នេះ · ទំព័រមិនរំកិល', JSON.stringify({ before, plain }));
                await reset();
                const cdp = await ctx.newCDPSession(page);
                for (const c of code) {
                    const khmer = String.fromCharCode(0x17E0 + Number(c));
                    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: khmer, code: 'Digit' + c, text: khmer, unmodifiedText: khmer, windowsVirtualKeyCode: 48 + Number(c) });
                    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: khmer, code: 'Digit' + c, windowsVirtualKeyCode: 48 + Number(c) });
                }
                await page.keyboard.press('Enter');
                await settle(page, 300);
                const khmer = await result();
                check(khmer.pending === code && khmer.phoneModal,
                    '⛔ ' + dev.label + ' ៖ keyboard ខ្មែរ (key «៧៧១…» · code Digit*) ➜ Barcode ' + code + ' (មិនមែនលេខខ្មែរ)', JSON.stringify(khmer));
                await reset();
                await page.keyboard.type(code, { delay: 8 });
                await page.keyboard.press('Tab');
                await settle(page, 300);
                const tab = await result();
                check(tab.pending === code && tab.phoneModal,
                    '⛔ ' + dev.label + ' ៖ ឧបករណ៍ស្កេនបញ្ចប់ដោយ Tab ➜ បញ្ជូនដូច Enter', JSON.stringify(tab));
                await reset();
                await page.evaluate(() => document.getElementById('entryListSearchInput').focus({ preventScroll: true }));
                await page.keyboard.type('0961', { delay: 8 });
                await settle(page, 200);
                const search = await page.evaluate(() => ({ value: document.getElementById('entryListSearchInput').value, active: document.activeElement && document.activeElement.id, pending: scanState.pendingBarcode,
                    field: document.getElementById('hwScannerInput').value }));
                check(search.value === '0961' && search.active === 'entryListSearchInput' && !search.pending && search.field === '',
                    'ទិសផ្ទុយ ៖ ' + dev.label + ' ៖ វាយក្នុងប្រអប់ស្វែងរក ➜ នៅប្រអប់ស្វែងរក (ឧបករណ៍ស្កេនមិនលួច)', JSON.stringify(search));
                await reset();
                await page.evaluate(() => openBatchScanModal());
                await settle(page, 400);
                await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
                for (const c of code + '\t' + '7710\t') {
                    if (c === '\t') { await page.keyboard.press('Tab'); continue; }
                    const khmer = String.fromCharCode(0x17E0 + Number(c));
                    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: khmer, code: 'Digit' + c, text: khmer, unmodifiedText: khmer, windowsVirtualKeyCode: 48 + Number(c) });
                    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: khmer, code: 'Digit' + c, windowsVirtualKeyCode: 48 + Number(c) });
                }
                await settle(page, 200);
                const batch = await page.evaluate(() => ({ value: document.getElementById('batchBarcodeInput').value, active: document.activeElement && document.activeElement.id,
                    count: document.getElementById('batchScanCount').textContent, phoneModal: openModalIds().includes('phoneModal') }));
                check(batch.value === code + '\n7710\n' && batch.active === 'batchBarcodeInput' && batch.count === '2 Barcode' && !batch.phoneModal,
                    '⛔ ' + dev.label + ' ៖ «📋 បញ្ចូលច្រើន» (គ្មានអ្វី focus) ➜ ស្កេន ២ (keyboard ខ្មែរ · suffix Tab) ➜ ២ ជួរឡាតាំង · focus នៅប្រអប់ · ចំនួន «2 Barcode»', JSON.stringify(batch));
                // ⛔ ម៉ាស៊ីនតេស្តអាចផ្អាក > SCANNER_KEY_GAP_MS រវាងគ្រាប់ពីរ (CDP · GC) ➜ ការស្កេនក្លែងក្លាយជាការវាយរបស់មនុស្សតាមច្បាប់ App (មិនមែនកំហុស App) ➜ វាស់ចន្លោះពិត
                //    (event.timeStamp ក្នុងទំព័រ) ហើយធ្វើ scenario ម្តងទៀតតែពេលនោះ (≤ ៣ ដង) · App ខុសពេលល្បឿនស្កេនត្រឹមត្រូវ ➜ នៅធ្លាក់ដដែល
                await page.evaluate(() => { if (!window.__kdOn) { window.__kdOn = true; window.__kd = []; window.addEventListener('keydown', (e) => window.__kd.push(e.timeStamp), true); } });
                const markBurst = () => page.evaluate(() => { window.__kd = []; });
                const burstGap = () => page.evaluate(() => { const t = window.__kd; let m = 0; for (let i = 1; i < t.length; i++) m = Math.max(m, t[i] - t[i - 1]); return Math.round(m); });
                const first = 'ZTQUEUEA0001';
                const next = '77100000308752';
                let human = '', held = null, bare = null, capped = null, gaps = [];
                for (let attempt = 1; attempt <= 3; attempt++) {
                    await page.evaluate(() => { try { stopBatchScan(); } catch (e) {} });
                    await reset();
                    await page.evaluate((a) => triggerScanAction(a), first);
                    await settle(page, 450);
                    await page.evaluate(() => document.getElementById('modalCodInput').focus({ preventScroll: true }));
                    await page.keyboard.type('2.5', { delay: 110 });
                    await settle(page, 250);
                    human = await page.evaluate(() => document.getElementById('modalCodInput').value);
                    await markBurst();
                    await page.keyboard.type(next, { delay: 8 });
                    const nextGap = await burstGap();
                    await page.keyboard.press('Enter');
                    await settle(page, 300);
                    held = await page.evaluate(() => ({ cod: document.getElementById('modalCodInput').value, phone: document.getElementById('modalPhoneInput').value,
                        active: document.activeElement && document.activeElement.id, pending: scanState.pendingBarcode,
                        status: (document.getElementById('batchScanStatus') || {}).textContent || '' }));
                    await markBurst();
                    await page.keyboard.type('77100000308753', { delay: 8 });
                    const bareGap = await burstGap();
                    await settle(page, 450);
                    bare = await page.evaluate(() => ({ cod: document.getElementById('modalCodInput').value,
                        status: (document.getElementById('batchScanStatus') || {}).textContent || '' }));
                    capped = await page.evaluate(async () => {
                        document.getElementById('modalCodInput').value = '7810122334455';
                        await confirmPhone(false);
                        return { open: openModalIds().includes('phoneModal'), pending: scanState.pendingBarcode, active: document.activeElement && document.activeElement.id };
                    });
                    gaps = [nextGap, bareGap];
                    if (SCANNER_GAP_MS > 0 && nextGap < SCANNER_GAP_MS && bareGap < SCANNER_GAP_MS) break;
                }
                check(SCANNER_GAP_MS > 0 && gaps.length === 2 && gaps.every((g) => g < SCANNER_GAP_MS),
                    dev.label + ' ៖ ជាន់អប្បបរមា ៖ ការស្កេនក្លែងចេញក្នុងល្បឿនម៉ាស៊ីនស្កេន (ចន្លោះពិត < SCANNER_KEY_GAP_MS ' + SCANNER_GAP_MS + 'ms)', JSON.stringify(gaps));
                check(bare.cod === '2.5' && bare.status.indexOf('77100000308753') === -1 && capped.open && capped.pending === first && capped.active === 'modalCodInput',
                    '⛔ ' + dev.label + ' ៖ ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ➜ COD មិនប្រែ · មិនចូលជួរ · COD 7810122334455 (បិទភ្ជាប់) ➜ «យល់ព្រម» មិនរក្សាទុក · ផ្ទាំងនៅ · focus COD',
                    JSON.stringify({ bare, capped }));
                await page.evaluate(() => closeModal('phoneModal'));
                await settle(page, 400);
                const after = await result();
                check(human === '2.5' && held.cod === '2.5' && held.phone === '' && held.active === 'modalCodInput' && held.pending === first && held.status.indexOf(next) === -1 && held.status.indexOf('0/1') !== -1 &&
                    after.pending === next && after.phoneModal && after.field === '',
                    '⛔ ' + dev.label + ' ៖ ផ្ទាំងលេខទូរស័ព្ទបើក · វាយ COD «2.5» ល្បឿនមនុស្ស ➜ ចូលប្រអប់ · ស្កេន ' + next + ' + Enter ➜ COD · លេខទូរស័ព្ទមិនប្រែ · focus នៅ COD · ចូលជួរ ➜ បិទផ្ទាំង ➜ ' + next + ' បើកបន្ទាប់',
                    JSON.stringify({ human, held, after }));
                await ctx.close();
            }
        }

        if (inPart('ច')) {
            console.log('\n=== (ច) zoom (pinch) មិនមែន keyboard ៖ កុំព្យូទ័រ (visual viewport ពិត ៖ Emulation.setPageScaleFactor) ➜ ម៉ាស៊ីនស្កេនពេលផ្ទាំងបើកចូលជួរ ===');
            {
                const { ctx, page, ready } = await openApp(browser, port, { w: 1280, h: 800 }, [], { hasTouch: false, isMobile: false });
                const pageReady = ready && await page.evaluate(() => typeof switchAppPage === 'function' && typeof triggerScanAction === 'function' && typeof softKeyboardShown === 'function');
                if (pageReady) {
                    const cdp = await ctx.newCDPSession(page);
                    const next = '77100000308761';
                    let zoomed = null, out = null, gap = Infinity;
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
                        await page.evaluate(() => {
                            try { stopBatchScan(); } catch (e) {}
                            openModalIds().slice().forEach((id) => closeModal(id));
                            switchAppPage('entry');
                            setEntryScanMode('parcel');
                            scanState.pendingBarcode = '';
                        });
                        await settle(page, 250);
                        await page.evaluate((a) => triggerScanAction(a), 'ZTZOOMA0001');
                        await settle(page, 450);
                        await page.evaluate(() => document.getElementById('modalCodInput').focus({ preventScroll: true }));
                        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.6 });
                        await settle(page, 350);
                        zoomed = await page.evaluate(() => ({ scale: Math.round(visualViewport.scale * 100) / 100, vvH: Math.round(visualViewport.height), innerH: innerHeight,
                            kb: softKeyboardShown(), cover: uiState.keyboardCover, fit: !!uiState.modalKeyboardFit, mem: localStorage.getItem('zoew_keyboard_inset_v1') }));
                        await page.evaluate(() => { window.__kd = []; window.addEventListener('keydown', (e) => window.__kd.push(e.timeStamp), true); });
                        await page.keyboard.type(next, { delay: 8 });
                        gap = await page.evaluate(() => { const t = window.__kd; let m = 0; for (let i = 1; i < t.length; i++) m = Math.max(m, t[i] - t[i - 1]); return Math.round(m); });
                        await page.keyboard.press('Enter');
                        await settle(page, 400);
                        out = await page.evaluate(() => ({ cod: document.getElementById('modalCodInput').value, pending: scanState.pendingBarcode,
                            status: (document.getElementById('batchScanStatus') || {}).textContent || '' }));
                        if (SCANNER_GAP_MS > 0 && gap < SCANNER_GAP_MS) break;
                    }
                    check(zoomed && zoomed.scale > 1.5 && zoomed.vvH < zoomed.innerH - KEYBOARD_MIN_INSET_FLOOR && !zoomed.kb && zoomed.cover === 0 && !zoomed.fit && !zoomed.mem,
                        '⛔ កុំព្យូទ័រ 1280×800 ៖ zoom ១.៦ (visual viewport ' + (zoomed && zoomed.vvH) + ' < innerHeight) ➜ មិនមែន keyboard (softKeyboardShown false · toast ០ · ប្រអប់មិនតម្រូវ · មិនចាំ)', JSON.stringify(zoomed));
                    check(SCANNER_GAP_MS > 0 && gap < SCANNER_GAP_MS && out && out.cod === '' && out.pending === 'ZTZOOMA0001' && out.status.indexOf(next) === -1 && out.status.indexOf('0/1') !== -1,
                        '⛔ កុំព្យូទ័រ zoom ១.៦ · ផ្ទាំងលេខទូរស័ព្ទបើក · focus COD ➜ ម៉ាស៊ីនស្កេន ' + next + ' + Enter ➜ ចូលជួរ «📥» · COD មិនប្រែ', JSON.stringify({ gap, out }));
                } else bad('(ច) zoom ៖ audit bridge');
                await ctx.close();
            }
        }

        // ថតទីតាំងកាតលើអេក្រង់ (កំពូលកាត − visualViewport.offsetTop) រាល់ស៊ុម ចាប់ពីមុនព្រឹត្តិការណ៍ ➜ ព្រឹត្តិការណ៍ (ក្នុង browser ឬពី Node) ➜ ចប់
        //    ចលនារបស់កាតនៅរត់ពេលដល់ `ms` (runner CI យឺត ៖ keyboard បើកយឺតក្រោយចាប់ផ្តើមថត) ➜ ថតបន្តរហូតចលនាចប់ ≤ ២ វិ. ➜ `running` > 0 = ចលនាមិនចប់ពិត
        const RECORD = ({ id, ms, effects = false }) => {
            const card = document.getElementById(id).querySelector('.modal-content');
            const frames = [];
            const captured = [];
            const ownAnimate = Object.getOwnPropertyDescriptor(card, 'animate');
            const animate = card.animate;
            if (effects) {
                window.__glideAnimations = { id, captured };
                card.animate = function (...args) {
                    const animation = animate.apply(this, args);
                    const entry = { animation, finished: false, cancelled: false };
                    entry.finish = () => { entry.finished = true; };
                    entry.cancel = () => { entry.cancelled = true; };
                    animation.addEventListener('finish', entry.finish);
                    animation.addEventListener('cancel', entry.cancel);
                    captured.push(entry);
                    return animation;
                };
            }
            const t0 = performance.now();
            window.__glide = new Promise((done) => {
                let stopped = false;
                window.__stopGlide = () => { stopped = true; };
                const runningGlides = () => card.getAnimations().filter((a) => a.playState === 'running' && !(a instanceof CSSAnimation)).length;
                const tick = (t) => {
                    frames.push({ t: Math.round(t - t0), top: Math.round((card.getBoundingClientRect().top - visualViewport.offsetTop) * 10) / 10, pan: visualViewport.offsetTop, scroll: card.scrollTop });
                    const elapsed = performance.now() - t0;
                    if (!stopped && (!ms || elapsed < ms || (elapsed < ms + 2000 && runningGlides() > 0))) requestAnimationFrame(tick);
                    else {
                        if (effects) {
                            if (ownAnimate) Object.defineProperty(card, 'animate', ownAnimate);
                            else delete card.animate;
                        }
                        done({ frames, running: runningGlides() });
                    }
                };
                requestAnimationFrame(tick);
            });
        };
        const waitFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        // ចលនាមួយ ៖ ចាប់ពី frames[0] ➜ ចុង · ជំហាននីមួយៗ ≤ វឌ្ឍនភាពខ្សែកោង (easeOutCubic) ក្នុងរយៈស៊ុមនោះ + ១០% (ស៊ុមធ្លាក់លើ CI ធ្វើឲ្យជំហានធំ ·
        //    លោតមួយជំហាន = ១០០% ក្នុង ១ ស៊ុម) · ស៊ុមកណ្តាលផ្លូវ · មិនត្រឡប់ក្រោយ · មិនហួស · ដល់ចុងក្រោយ ≈ MODAL_GLIDE_MS
        const curve = (dt) => 1 - Math.pow(1 - Math.min(1, (dt + 20) / GLIDE_MS), 3);
        const glideOf = (rec) => {
            const f = rec.frames;
            const start = f[0].top, end = f[f.length - 1].top, dist = Math.abs(end - start), dir = Math.sign(end - start);
            let maxStep = 0, ahead = 0, back = 0, over = 0, mid = 0, gap = 0, moveAt = -1, arriveAt = -1;
            for (let i = 1; i < f.length; i++) {
                const step = f[i].top - f[i - 1].top;
                maxStep = Math.max(maxStep, Math.abs(step));
                if (Math.abs(step) >= 1) gap = Math.max(gap, f[i].t - f[i - 1].t);
                if (dist > 0) ahead = Math.max(ahead, Math.abs(step) / dist - curve(f[i].t - f[i - 1].t));
                if (dir && step * dir < -1) back++;
                if (dir && (f[i].top - end) * dir > 1) over++;
                if (Math.abs(f[i].top - start) > 1 && Math.abs(f[i].top - end) > 1) mid++;
                if (moveAt < 0 && Math.abs(f[i].top - start) > 1) moveAt = f[i - 1].t;
                if (arriveAt < 0 && Math.abs(f[i].top - end) <= 1) arriveAt = f[i].t;
            }
            return { start, end, dist: Math.round(dist), maxStep: Math.round(maxStep), ahead: Math.round(ahead * 100) / 100, mid, back, over, gap, span: moveAt < 0 || arriveAt < 0 ? 0 : arriveAt - moveAt, running: rec.running, frames: f.length };
        };
        // ចម្ងាយខ្លី (< ៤០px) ៖ ខ្សែកោងបន្ថយល្បឿនដល់ ±១px មុន ➜ ពេលជាន់ទាបជាង · ស៊ុមកណ្តាល ≥ ២ ៖ runner CI (CPU ២ · tablet 1280×800) គូរ ~៣០–៥០ms/ស៊ុម
        //    ➜ ៣ ស៊ុមកណ្តាលក្នុង MODAL_GLIDE_MS (CI 780) · លោតមួយស៊ុម = ០ ស៊ុមកណ្តាល · ពេល ≈ ១ ស៊ុម ➜ នៅធ្លាក់ជានិច្ច
        // iOS ៖ keyboard ប្រាប់កម្ពស់ច្រើនដងពេលលោត (លោតហួស ហើយស្ងប់) ➜ ចលនាតាមកម្ពស់នីមួយៗ = កន្ត្រាក់ (ឡើងហួស ហើយចុះ) ➜ រង្វាស់ «រអិលតែម្តង» ៖ ផ្លូវតែមួយ
        //    គ្មានការត្រឡប់ក្រោយ (back) · គ្មានហួស (over) · ចលនាថ្មីមិនចាប់ផ្តើមក្រោយមកដល់ (moves = ១)
        const smooth = (g) => g.dist >= 8 && g.ahead <= 0.1 && g.mid >= 2 && g.back === 0 && g.over === 0 &&
            g.span >= GLIDE_MS * (g.dist >= 40 ? 0.6 : 0.3) && g.span <= GLIDE_MS + 200 && g.running === 0;
        // runner គាំងកណ្តាលចលនា (CI ៖ ១ ចន្លោះស៊ុម 467ms = ចលនាទាំងមូល) ➜ កំណត់ត្រាគ្មានស៊ុមកណ្តាល ៖ មិនប្រាប់ថារអិល ឬលោត ➜ វាស់ផ្ទាំងដដែលម្តងទៀត
        //    ⛔ លោតពិត = ផ្លាស់ទីក្នុងស៊ុមខ្លី ➜ វិនិច្ឆ័យភ្លាម · គាំងគ្រប់ GLIDE_TRIES ដង (រួមទាំង App គាំងខ្លួនឯង) ➜ ធ្លាក់
        const GLIDE_TRIES = 3;
        //    ពិដានចន្លោះស៊ុម = ពាក់កណ្តាលពេលដែលភ្នែកឃើញការផ្លាស់ទី (ចាកឆ្ងាយពីទីតាំងចាប់ផ្តើម និងចុងក្រោយលើស 1px) ៖ ផ្លូវកាន់តែខ្លី ពេលនោះកាន់តែខ្លី
        //    (27px ➜ 164ms) ➜ ស៊ុមរាល់ 100ms ថតបានកណ្តាលផ្លូវតែ 1 ទោះ App រអិលត្រឹមត្រូវ (A1112)
        const visibleMs = (dist) => { const px = Math.max(8, dist); return GLIDE_MS * (Math.cbrt((px - 1) / px) - Math.cbrt(1 / px)); };
        const frozen = (g) => g.gap >= visibleMs(g.dist) / 2;
        // ចាប់ Animation ពិតក្នុង RECORD ដោយមិន pause/seek។ វាស់ geometry នៅពេលកំណត់តែក្រោយ live record ចប់;
        // លទ្ធផលនេះមិនអាចជំនួសស៊ុម live ដែលខ្វះបានទេ។ មិនបង្កើត Animation ឬចម្លង keyframes ថ្មី។
        const PROBE_CREATED_GLIDE = ({ id }) => {
            const card = document.getElementById(id).querySelector('.modal-content');
            const saved = window.__glideAnimations;
            window.__glideAnimations = null;
            const captured = saved && saved.id === id ? saved.captured : [];
            const before = { top: card.getBoundingClientRect().top, scroll: card.scrollTop, pan: visualViewport.offsetTop };
            const animations = captured.map(({ animation: a, finished, cancelled }) => ({
                target: !!a.effect && a.effect.target === card, pseudo: a.effect && a.effect.pseudoElement || '',
                state: a.playState, replacement: a.replaceState, finished, cancelled, rate: a.playbackRate,
                composite: a.effect && a.effect.composite, timing: a.effect && a.effect.getTiming(), keys: a.effect && a.effect.getKeyframes()
            }));
            captured.forEach(({ animation, finish, cancel }) => {
                animation.removeEventListener('finish', finish);
                animation.removeEventListener('cancel', cancel);
            });
            const samples = [];
            let error = '';
            // មិន seek ចលនាដែលមិនទាន់ចប់ ឬ cancel; lifecycle ខូចនៅតែជាកំហុស។
            if (captured.length === 1 && animations[0].target && animations[0].state === 'finished' && animations[0].replacement === 'active' && animations[0].finished && !animations[0].cancelled) {
                const a = captured[0].animation;
                try {
                    a.pause();
                    for (const f of [0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.99, 1]) {
                        a.currentTime = f * Number(a.effect.getTiming().duration);
                        samples.push({ f, top: card.getBoundingClientRect().top - visualViewport.offsetTop, progress: a.effect.getComputedTiming().progress });
                    }
                } catch (e) { error = String(e); }
                finally { try { a.cancel(); } catch (e) { error = String(e); } }
            }
            return { animations, samples, error, released: captured.length === 1 && captured[0].animation.playState === 'idle' && !card.getAnimations().includes(captured[0].animation), restored: Math.abs(card.getBoundingClientRect().top - before.top) <= 1 && card.scrollTop === before.scroll && visualViewport.offsetTop === before.pan };
        };
        const createdGlideOk = (probe, start, end, ms, easing) => {
            if (!probe || probe.error || !probe.released || !probe.restored || probe.animations.length !== 1) return false;
            const a = probe.animations[0], t = a.timing, k = a.keys;
            if (!a.target || a.pseudo || a.state !== 'finished' || a.replacement !== 'active' || !a.finished || a.cancelled || a.rate !== 1 || a.composite !== 'replace' || !t || !k ||
                t.duration !== ms || t.easing !== easing || t.delay !== 0 || t.endDelay !== 0 || t.iterations !== 1 || t.iterationStart !== 0 || t.direction !== 'normal' ||
                !['none', 'auto'].includes(t.fill) || k.length !== 2 || k[0].computedOffset !== 0 || k[1].computedOffset !== 1 ||
                k.some((key) => key.easing !== 'linear' || !['auto', undefined].includes(key.composite) || typeof key.transform !== 'string' ||
                    Object.keys(key).some((name) => !['offset', 'computedOffset', 'easing', 'composite', 'transform'].includes(name)))) return false;
            const shift = (key) => { const m = /translate3d\(\s*0(?:px)?,\s*(-?[\d.]+)(?:px)?\s*,/.exec(key.transform); return m ? Number(m[1]) : NaN; };
            if (!(Math.abs(shift(k[0]) - (start - end)) <= 1) || shift(k[1]) !== 0) return false;
            const fractions = [0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.99, 1];
            if (probe.samples.length !== fractions.length) return false;
            const dir = Math.sign(end - start);
            return probe.samples.every((sample, i) => {
                const progress = sample.f === 1 && sample.progress === null ? 1 : sample.progress;
                return sample.f === fractions[i] && Number.isFinite(progress) && progress >= 0 && progress <= 1 && Number.isFinite(sample.top) &&
                    Math.abs(sample.top - (start + (end - start) * progress)) <= 1 &&
                    sample.top >= Math.min(start, end) - 1 && sample.top <= Math.max(start, end) + 1 &&
                    (!i || (sample.top - probe.samples[i - 1].top) * dir >= -1) &&
                    (i !== 0 || Math.abs(sample.top - start) <= 1) && (i !== fractions.length - 1 || Math.abs(sample.top - end) <= 1);
            });
        };
        // Failure-only output: reuse the existing rAF samples, without extra browser work
        // during the measured glide. Raw gaps help distinguish missing samples from bad motion.
        const reportGlideFailure = (device, id, phase, record) => {
            const frameGapsMs = record.frames.slice(1).map((frame, i) => frame.t - record.frames[i].t);
            console.log('  GLIDE_DIAGNOSTIC ' + JSON.stringify({
                device, id, phase, frames: record.frames, frameGapsMs, running: record.running, effectProbe: record.effectProbe
            }));
        };
        if (inPart('ឋ')) {
            console.log('\n=== (ឋ) APK · Sign ZTO ៖ keyboard បើករួច · visual viewport រំកិលខណៈ inset ចាស់ ➜ កាតនៅនឹងលើអេក្រង់ ===');
            let revealedSign = 0;
            for (const dev of [
                { label: 'APK ទូរស័ព្ទ 393×851', w: 393, h: 851, kb: 330 },
                { label: 'APK tablet 800×1280', w: 800, h: 1280, kb: 420 },
                { label: 'APK កាត់បន្ថយចលនា 393×851', w: 393, h: 851, kb: 330, reduce: true },
                { label: 'APK hold 410→keyboard 330', w: 393, h: 851, kb: 330, announced: 410 }
            ]) {
                const { ctx, page, ready } = await openApp(browser, port, dev, [APK_BRIDGE, FAKE_VIEWPORT, TAP_LOG], { userAgent: ANDROID_UA, reducedMotion: dev.reduce ? 'reduce' : 'no-preference' });
                if (!ready) { bad('(ឋ) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                await closeAll(page);
                await page.evaluate(() => {
                    const code = '78667482071';
                    palmSignState.codes = [code];
                    palmSignState.checked = { [code]: true };
                    const photo = document.createElement('canvas');
                    photo.width = 64;
                    photo.height = 48;
                    const brush = photo.getContext('2d');
                    brush.fillStyle = '#d8b38a';
                    brush.fillRect(0, 0, 64, 48);
                    palmSignState.photos = { [code]: photo.toDataURL('image/jpeg').split(',')[1] };
                    palmSignState.dispatchResults = [{ code, state: 'dispatched', message: '', proof: 'audit-proof' }];
                    palmSignState.mode = true;
                    openModalHelper('ztoPalmSignModal');
                    commitNow();
                });
                await settle(page, 350);
                const measure = () => page.evaluate(() => {
                    const modal = document.getElementById(topmostModal());
                    const card = modal.querySelector('.modal-content');
                    const r = card.getBoundingClientRect();
                    const f = document.activeElement.getBoundingClientRect();
                    return { id: modal.id, top: r.top - visualViewport.offsetTop, bottom: r.bottom - visualViewport.offsetTop, restTop: modal.getBoundingClientRect().top + card.offsetTop - visualViewport.offsetTop,
                        height: r.height, scroll: card.scrollTop, field: document.activeElement.id, ft: f.top - visualViewport.offsetTop,
                        fb: f.bottom - visualViewport.offsetTop, keyboard: uiState.keyboardOpen, cover: uiState.keyboardCover,
                        pan: visualViewport.offsetTop, layout: innerHeight, running: card.getAnimations().filter((a) => a.playState === 'running' && !(a instanceof CSSAnimation)).length };
                });
                // រាយការណ៍ម្ចាស់គម្រោង (APK) ៖ «modal Sign ពេលចុចកន្លែងវាយបញ្ចូល barcode ដោយដៃ វាកន្ត្រាក់រុញឡើងទាំងទំព័រមួយភ្លែត» ➜ WebView រត់
                //    ScrollFocusedEditableElementIntoView រាល់ resize (`scroll_focused_node_into_view`) ហើយដាក់ប្រអប់វាយ (rect ដែលមាន transform ចលនា ·
                //    inset ចាស់) នៅកណ្តាល ➜ visual viewport រំកិលទាំងទំព័រ · Chromium រំលងវាពេល focus មាន preventScroll ➜ APK ចាប់ការចុចប្រអប់វាយក្នុងប្រអប់
                //    (preventDefault + focus({ preventScroll })) ⛔ មិនមែន native tap ទៀតទេ (pan ក្លែងខាងក្រោមនៅវាស់ថាកាតនៅនឹង បើ pan កើតពីផ្លូវផ្សេង)
                for (const field of ['palmSignName', 'palmSignBarcode']) {
                    await page.evaluate(() => { window.__touchEnds = []; window.__focusLog = []; });
                    await page.locator('#' + field).tap();
                    const tapFocus = await page.evaluate(() => window.__focusLog.slice());
                    const initial = await measure();
                    await page.evaluate(RECORD, { id: 'ztoPalmSignModal', ms: GLIDE_MS + 500 });
                    await waitFrame(page);
                    await page.evaluate((kb) => window.__kb.open(kb), dev.announced || dev.kb);
                    await page.waitForTimeout(60);
                    const held = await measure();
                    await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                    await page.evaluate((kb) => { window.__kb.set(kb); window.__kb.pan(100); }, dev.kb);
                    await page.waitForTimeout(80);
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); });
                    const opening = await page.evaluate(() => window.__glide);
                    const up = await measure();
                    check(up.keyboard && up.field === field && up.top >= 0 && up.bottom <= up.layout + 1 && Math.abs(up.top - held.restTop) <= 1.5 && Math.abs(up.height - held.height) <= 1.5 &&
                        opening.frames.every((f) => f.top >= Math.min(initial.top, up.top) - 2 && f.top <= Math.max(initial.top, up.top) + 2),
                        '⛔ ' + dev.label + ' · ' + field + ' ៖ native tap · WebView បង្រួមកណ្តាលចលនា + pan 100 ➜ កាតមិនផុតកំពូល ឬលោតហួស',
                        JSON.stringify({ initial, held, up, min: Math.min(...opening.frames.map((f) => f.top)), max: Math.max(...opening.frames.map((f) => f.top)) }));
                    await page.evaluate(RECORD, { id: 'ztoPalmSignModal', ms: 0 });
                    await waitFrame(page);
                    const states = [];
                    for (const pan of [12, 28, 90, 110, 70, 0]) {
                        await page.evaluate(({ kb, pan }) => { window.__kb.set(kb - pan); window.__kb.pan(pan); }, { kb: dev.kb, pan });
                        await page.waitForTimeout(65);
                        states.push(await measure());
                    }
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                    await waitFrame(page);
                    await page.evaluate(() => window.__stopGlide());
                    const panning = await page.evaluate(() => window.__glide);
                    const ends = await page.evaluate(() => window.__touchEnds.slice());
                    const caught = ends.length === 1 && ends[0] === true && tapFocus.some((f) => f.id === field && f.preventScroll) && !tapFocus.some((f) => f.id === field && !f.preventScroll);
                    check(states.every((s) => s.keyboard && s.cover === 0 && Math.abs(s.top - up.top) <= 1.5 && Math.abs(s.height - up.height) <= 1.5 && s.running === 0) &&
                        panning.frames.every((f) => Math.abs(f.top - up.top) <= 1.5) && [12, 28, 90, 110, 70, 0].every((pan) => panning.frames.some((f) => f.pan === pan)) && caught,
                        '⛔ ' + dev.label + ' · ' + field + ' ៖ pan 12→28→90→110→70→0 · inset ចាស់ ➜ កាតនៅនឹង · កម្ពស់មិនច្របាច់ · គ្មានចលនាបន្ថែម · ចុចត្រូវចាប់ ➜ focus({ preventScroll }) (WebView មិនរំកិលទំព័រ)',
                        JSON.stringify({ up, states, ends, tapFocus, min: Math.min(...panning.frames.map((f) => f.top)), max: Math.max(...panning.frames.map((f) => f.top)) }));
                    const visible = await measure();
                    check(visible.ft >= visible.top && visible.fb <= visible.bottom && visible.fb <= visible.layout,
                        '⛔ ' + dev.label + ' · ' + field + ' ៖ ប្រអប់កំពុងវាយនៅក្នុងកាត និងពីលើ keyboard', JSON.stringify(visible));
                    await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); });
                    await settle(page, 350);
                    const down = await measure();
                    check(!down.keyboard && Math.abs(down.top - initial.top) <= 1.5 && down.running === 0,
                        '⛔ ' + dev.label + ' · ' + field + ' ៖ បិទ keyboard ➜ កាតត្រឡប់ទីតាំងដើម', JSON.stringify({ initial, down }));
                }
                // keyboard បើករួច (WebView បង្រួម) ➜ ចុចប្រអប់វាយ Barcode ដែលលេចតែគែមលើនៅបាតផ្ទៃមើលឃើញនៃកាត (ពីលើរបាខាងក្រោម sticky `.palm-sign-foot`)
                //    ➜ ចាប់ (focus preventScroll) ហើយ App រមូរវាចូលក្នុងកាត ពីលើរបា (`revealFocusedModalField()`) ⛔ WebView មិនរមូរឲ្យទៀតទេពេល preventScroll ➜
                //    បើ App មិនរមូរ ឬរមូរទៅក្រោយរបា អ្នកប្រើវាយមើលមិនឃើញ
                {
                    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
                    await page.locator('#palmSignName').tap();
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                    await settle(page, 350);
                    const spot = await page.evaluate(() => {
                        const card = document.querySelector('#ztoPalmSignModal .modal-content');
                        const f = document.getElementById('palmSignBarcode');
                        const c = card.getBoundingClientRect();
                        const foot = card.querySelector('.palm-sign-foot');
                        const edge = () => Math.min(c.bottom, foot ? foot.getBoundingClientRect().top : c.bottom);
                        card.scrollTop += f.getBoundingClientRect().top - (edge() - 8);
                        const r = f.getBoundingClientRect();
                        window.__touchEnds = [];
                        window.__focusLog = [];
                        return { x: Math.round(r.left + r.width / 2), y: Math.round(Math.min(r.top + 3, edge() - 4)), hidden: r.bottom > edge() + 1, keyboard: uiState.keyboardOpen, foot: !!foot };
                    });
                    if (spot.hidden) revealedSign++;
                    await page.touchscreen.tap(spot.x, spot.y);
                    await settle(page, 120);
                    const switched = await page.evaluate(() => {
                        const card = document.querySelector('#ztoPalmSignModal .modal-content');
                        const c = card.getBoundingClientRect();
                        const r = document.getElementById('palmSignBarcode').getBoundingClientRect();
                        const foot = card.querySelector('.palm-sign-foot');
                        const edge = Math.min(c.bottom, foot ? foot.getBoundingClientRect().top : c.bottom);
                        return { active: document.activeElement.id, ends: window.__touchEnds.slice(), focus: window.__focusLog.slice(), ft: Math.round(r.top), fb: Math.round(r.bottom),
                            ct: Math.round(c.top), cb: Math.round(edge), pan: visualViewport.offsetTop };
                    });
                    check(spot.keyboard && spot.foot && switched.active === 'palmSignBarcode' && switched.ends.length === 1 && switched.ends[0] === true &&
                        switched.focus.length === 1 && switched.focus[0].id === 'palmSignBarcode' && switched.focus[0].preventScroll &&
                        switched.ft >= switched.ct - 1 && switched.fb <= switched.cb + 1 && switched.pan === 0,
                        '⛔ ' + dev.label + ' ៖ keyboard បើក · ចុច Barcode ដែលលេចតែគែមលើពីលើរបាខាងក្រោម ➜ ចាប់ (focus preventScroll) ➜ App រមូរវាចូលក្នុងកាត ពីលើរបា · ទំព័រមិនរំកិល',
                        JSON.stringify({ spot, switched }));
                    await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
                    await settle(page, 350);
                }
                await page.locator('#palmSignBarcode').tap();
                await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                await page.evaluate(() => { window.__kb.open(0); openModalHelper('pinModal'); });
                await settle(page, 350);
                await page.locator('#securityPinInput').tap();
                const nested = await measure();
                await page.evaluate((kb) => { window.__kb.set(kb); window.__kb.pan(100); }, dev.kb);
                await settle(page, 80);
                const nestedPan = await measure();
                check(nested.id === 'pinModal' && nested.height < nested.layout && Math.abs(nestedPan.top - nested.top) <= 1.5 &&
                    Math.abs(nestedPan.height - nested.height) <= 1.5 && nestedPan.running === 0,
                    '⛔ ' + dev.label + ' ៖ PIN ខ្លីជាន់លើ Sign ZTO · pan 100 ➜ កាតខាងលើនៅនឹង', JSON.stringify({ nested, nestedPan }));
                await page.evaluate(RECORD, { id: 'pinModal', ms: GLIDE_MS + 400 });
                await page.setViewportSize({ width: dev.w, height: dev.h });
                await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                await page.waitForTimeout(80);
                await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); });
                const closing = await page.evaluate(() => window.__glide);
                const closed = await measure();
                check(!closed.keyboard && closing.frames.every((f) => f.top >= Math.min(nested.top, closed.top) - 2 && f.top <= Math.max(nested.top, closed.top) + 2),
                    '⛔ ' + dev.label + ' ៖ keyboard បិទមុន pan ត្រឡប់ 0 ➜ កាតមិនលោតហួស',
                    JSON.stringify({ nested, closed, min: Math.min(...closing.frames.map((f) => f.top)), max: Math.max(...closing.frames.map((f) => f.top)) }));
                await ctx.close();
            }
            check(revealedSign >= 2, '⛔ (ឋ) ការរមូរ Barcode ចូលក្នុងកាតដោយ App ត្រូវបានសាកពិតលើឧបករណ៍យ៉ាងតិច ២ (កាតរមូរបាន) ៖ ' + revealedSign);
        }
        if (inPart('ឆ')) {
            console.log('\n=== (ឆ) សំណើម្ចាស់គម្រោង ៖ «ថែម animation សម្រាប់ modal ពេលលោតតាម keyboard» · «ios មិនអាចដាក់ចលនា រអិលដូច android បានទេឬ?» ➜ ' +
                'កាតរអិលពីទីតាំងចាស់ទៅទីតាំងថ្មី (បើក · បិទ keyboard) · គ្មានលោតមួយជំហាន · ឈប់ត្រឹមទីតាំងត្រូវ · iPhone ៖ keyboard ប្រាប់កម្ពស់ច្រើនដង (លោតហួស ➜ ស្ងប់) ➜ រអិលតែម្តង ===');
            check(IOS_SETTLE_MS >= 200 && IOS_SETTLE_MS <= 800, 'IOS_KEYBOARD_SETTLE_MS ស្រង់ពីកូដ App (' + IOS_SETTLE_MS + ') ក្នុង ២០០–៨០០ ms');
            check(GLIDE_MS >= 150 && GLIDE_MS <= 400, 'MODAL_GLIDE_MS ស្រង់ពីកូដ App (' + GLIDE_MS + ') ក្នុង ១៥០–៤០០ ms (ប្រហែលល្បឿន keyboard)');
            // សំណើម្ចាស់គម្រោង ៖ «គ្រប់ modal ពេលបើក keyboard អោយមានចលនារអិល smooth ស្របជាមួយ keyboard កុំអោយអាក់អាក់ ទាំង PWA ios android, apk» ➜
            //    ⑴ trace Chromium ពិត ៖ ចលនា `composite: 'add'` មិនដែលទៅ compositor (`compositeFailed` 80) ➜ main thread ប្រជែង React/layout ពេល keyboard លោត ·
            //    ⑵ keyboard ប្តូរកម្ពស់កណ្តាលចលនា ➜ ទីតាំង **និងល្បឿន** បន្ត · ⑶ Android ៖ ពេលវេលា IME (InsetsController ៖ 285ms · PathInterpolator(0.2, 0, 0, 1)) ·
            //    ⑷ ស្រទាប់ក្រោយ keyboard ៖ រអិលឡើងពីបាតអេក្រង់ជាមួយ keyboard ដោយពេលវេលាកាត ➜ មិនដែលកាត់បាតកាត ⛔ មិនដាក់ក្រោមកាត (z-index -1 ៖
            //       ស្រមោលកាតលេចលើស្រទាប់ ➜ modal-keyboard-test «ពណ៌តែមួយ» គម្លាត 14)
            const glideCurveOk = (c) => Array.isArray(c) && c.length === 4 && c.every(Number.isFinite) && c[0] >= 0 && c[0] <= 1 && c[2] >= 0 && c[2] <= 1;
            check(GLIDE_ANDROID_MS >= 150 && GLIDE_ANDROID_MS <= 400 && glideCurveOk(GLIDE_CURVE) && glideCurveOk(GLIDE_ANDROID_CURVE),
                'MODAL_GLIDE_ANDROID_MS (' + GLIDE_ANDROID_MS + ') · MODAL_GLIDE_CURVE (' + GLIDE_CURVE + ') · MODAL_GLIDE_ANDROID_CURVE (' + GLIDE_ANDROID_CURVE + ') ស្រង់ពីកូដ App');
            const curveText = (c) => 'cubic-bezier(' + (c || []).join(', ') + ')';
            const shiftOf = (s) => { const m = /translate3d\(\s*0(?:px)?,\s*(-?[\d.]+)px/.exec(String(s)); return m ? Number(m[1]) : NaN; };
            const GLIDE_DEVICES = [
                { label: 'APK ទូរស័ព្ទ 412×915 · keyboard 330', w: 412, h: 915, kb: 330, apk: true },
                { label: 'APK tablet ផ្តេក 1280×800 · keyboard 360', w: 1280, h: 800, kb: 360, apk: true },
                { label: 'PWA Chrome Android 360×740 · keyboard 300', w: 360, h: 740, kb: 300, android: true },
                { label: 'iPhone 393×852 · keyboard 336', w: 393, h: 852, kb: 336, ios: true },
                { label: 'iPad បញ្ឈរ 820×1180 · keyboard 375', w: 820, h: 1180, kb: 375, ios: true }
            ];
            for (const dev of GLIDE_DEVICES) {
                const inits = dev.apk ? [APK_BRIDGE, FAKE_VIEWPORT] : dev.ios ? [IOS_FLAGS, FAKE_VIEWPORT] : [FAKE_VIEWPORT];
                const { ctx, page, ready } = await openApp(browser, port, dev, inits, dev.android ? { userAgent: ANDROID_UA } : null);
                if (!ready) { bad('(ឆ) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const ids = await modalIdsWithFields(page);
                const problems = [];
                const wantMs = dev.ios ? GLIDE_MS : GLIDE_ANDROID_MS;
                const wantEasing = curveText(dev.ios ? GLIDE_CURVE : GLIDE_ANDROID_CURVE);
                let measured = 0, moved = 0, glidedUp = 0, glidedBack = 0, still = 0, panned = 0, firstMoved = null;
                for (const id of ids) for (let tries = 1; tries <= GLIDE_TRIES; tries++) {
                    const held = { measured, moved, glidedUp, glidedBack, still, panned, problems: problems.length };
                    await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); });
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const index = await firstVisibleField(page, id);
                    if (index < 0) break;
                    await page.evaluate(({ id, index, sel }) => { const f = Array.from(document.getElementById(id).querySelectorAll(sel))[index]; f.dispatchEvent(new Event('pointerdown', { bubbles: true })); f.focus({ preventScroll: true }); }, { id, index, sel: FIELD_SELECTOR });
                    await settle(page, 60);
                    measured++;
                    await page.evaluate(RECORD, { id, ms: GLIDE_MS + 300, effects: true });
                    await waitFrame(page);
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    const upRecord = await page.evaluate(() => window.__glide);
                    upRecord.effectProbe = await page.evaluate(PROBE_CREATED_GLIDE, { id });
                    const up = glideOf(upRecord);
                    const fitted = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    if (up.dist < 8) { if (fitted.card[1] > dev.h - dev.kb + 1) problems.push(id + ' ៖ មិនផ្លាស់ទី ហើយបាំងដោយ keyboard ' + JSON.stringify(fitted.card)); break; }
                    moved++;
                    if (!firstMoved) firstMoved = { id, index };
                    const again = tries < GLIDE_TRIES;
                    if (again && frozen(up)) { ({ measured, moved } = held); continue; }
                    if (smooth(up) && createdGlideOk(upRecord.effectProbe, up.start, up.end, wantMs, wantEasing)) glidedUp++; else {
                        problems.push(id + ' ៖ keyboard បើក ' + JSON.stringify(up));
                        reportGlideFailure(dev.label, id, 'open', upRecord);
                    }
                    if (Math.abs(up.end - fitted.card[0]) > 1 || fitted.card[1] > dev.h - dev.kb + 1 || fitted.card[0] < 0) problems.push(id + ' ៖ ចុងចលនា ' + up.end + ' ≠ ទីតាំងត្រូវ ' + JSON.stringify(fitted.card));
                    if (dev.apk) {
                        await page.evaluate(RECORD, { id, ms: 260 });
                        await page.setViewportSize({ width: dev.w, height: dev.h - dev.kb });
                        await page.evaluate(() => { window.__kb.set(0); window.__kb.fire(); });
                        const shrink = glideOf(await page.evaluate(() => window.__glide));
                        if (shrink.dist <= 1 && shrink.maxStep <= 1 && shrink.running === 0) still++; else problems.push(id + ' ៖ WebView បង្រួម ➜ ផ្លាស់ទីម្តងទៀត ' + JSON.stringify(shrink));
                    }
                    if (dev.ios && panned < 4) {
                        await page.evaluate(RECORD, { id, ms: 200 });
                        await waitFrame(page);
                        await page.evaluate(() => window.__kb.pan(48));
                        const pan = glideOf(await page.evaluate(() => window.__glide));
                        if (pan.dist <= 1 && pan.maxStep <= 1 && pan.running === 0) panned++; else problems.push(id + ' ៖ visual viewport រំកិល ➜ កាតផ្លាស់ទីលើអេក្រង់ (ត្រូវនៅនឹង) ' + JSON.stringify(pan));
                        await page.evaluate(() => window.__kb.pan(0));
                        await settle(page, 60);
                    }
                    await page.evaluate(RECORD, { id, ms: GLIDE_MS + 300, effects: true });
                    await waitFrame(page);
                    if (dev.apk) await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => window.__kb.open(0));
                    const downRecord = await page.evaluate(() => window.__glide);
                    downRecord.effectProbe = await page.evaluate(PROBE_CREATED_GLIDE, { id });
                    const down = glideOf(downRecord);
                    if (again && frozen(down)) {
                        ({ measured, moved, glidedUp, glidedBack, still, panned } = held);
                        problems.length = held.problems;
                        continue;
                    }
                    if (smooth(down) && createdGlideOk(downRecord.effectProbe, down.start, down.end, wantMs, wantEasing) && Math.abs(down.start - up.end) <= 1 && Math.abs(down.end - up.start) <= 1) glidedBack++; else {
                        problems.push(id + ' ៖ keyboard បិទ ' + JSON.stringify(down) + ' (ពី ' + up.end + ' ទៅ ' + up.start + ')');
                        reportGlideFailure(dev.label, id, 'close', downRecord);
                    }
                    break;
                }
                // ប្រអប់ដែលនៅពីលើ keyboard រួចហើយ មិនផ្លាស់ទី (ច្បាប់ ៖ «untouched») ➜ ពិនិត្យតែកុំឲ្យ keyboard បាំង · ប្រអប់ដែលផ្លាស់ទីទាំងអស់ត្រូវរអិល
                check(measured >= 12 && moved >= 4 && glidedUp === moved && glidedBack === moved && problems.length === 0 && (!dev.apk || still === moved) && (!dev.ios || panned >= 3),
                    '⛔ ' + dev.label + ' ៖ ' + measured + ' ប្រអប់ (' + moved + ' ផ្លាស់ទី) ➜ keyboard បើក ➜ កាតរអិល (ជំហានតាមខ្សែកោង · ស៊ុមកណ្តាលផ្លូវ · ≈ MODAL_GLIDE_MS · ឈប់ត្រឹមទីតាំងត្រូវ) ' + glidedUp + ' · keyboard បិទ ➜ រអិលត្រឡប់ ' + glidedBack +
                        (dev.apk ? ' · WebView បង្រួម ➜ មិនផ្លាស់ទីម្តងទៀត ' + still : '') + (dev.ios ? ' · visual viewport រំកិល ➜ កាតនៅនឹងលើអេក្រង់ ' + panned : ''),
                    JSON.stringify({ measured, moved, glidedUp, glidedBack, still, panned, problems: problems.slice(0, 5) }));

                if (firstMoved) {
                    const { id, index } = firstMoved;
                    const wantMs = dev.ios ? GLIDE_MS : GLIDE_ANDROID_MS;
                    const wantCurve = dev.ios ? GLIDE_CURVE : GLIDE_ANDROID_CURVE;
                    await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); });
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    await page.evaluate(({ id, index, sel }) => { const f = Array.from(document.getElementById(id).querySelectorAll(sel))[index]; f.dispatchEvent(new Event('pointerdown', { bubbles: true })); f.focus({ preventScroll: true }); }, { id, index, sel: FIELD_SELECTOR });
                    await settle(page, 60);
                    await browser.startTracing(page, { categories: ['blink.animations', 'devtools.timeline'] });
                    // ស្រទាប់នៅពីលើកាត (គ្របស្រមោលកាត ➜ keyboard ថ្លាឃើញពណ៌តែមួយ) ➜ វាស់ថាកំពូលស្រទាប់មិនដែលកាត់បាតកាតពេលរអិល ៖ កំណត់ currentTime
                    //    ចលនាទាំងពីរនៅវឌ្ឍនភាពដូចគ្នា (០ · ១០ · ២៥ · ៥០ · ៧៥ · ៩០%) ក្នុង task តែមួយ ហើយអាន rect កាត + top/transform របស់ ::after
                    const started = await page.evaluate(({ id, kb }) => {
                        window.__kb.open(kb);
                        const modal = document.getElementById(id);
                        const card = modal.querySelector('.modal-content');
                        const running = document.getAnimations().filter((a) => a.playState === 'running' && !(a instanceof CSSAnimation) && a.effect && (a.effect.target === card || a.effect.target === modal));
                        const anims = running.map((a) => {
                            const kf = a.effect.getKeyframes();
                            const t = a.effect.getTiming();
                            return { card: a.effect.target === card, pseudo: a.effect.pseudoElement || '', composite: a.effect.composite, duration: t.duration, easing: t.easing,
                                props: Array.from(new Set([].concat(...kf.map((k) => Object.keys(k).filter((p) => ['offset', 'computedOffset', 'easing', 'composite'].indexOf(p) < 0))))),
                                keyComposite: kf.map((k) => k.composite), from: String(kf[0].transform), to: String(kf[kf.length - 1].transform) };
                        });
                        const cross = [];
                        for (const f of [0, 0.1, 0.25, 0.5, 0.75, 0.9]) {
                            running.forEach((a) => { a.currentTime = f * Number(a.effect.getTiming().duration); });
                            const after = getComputedStyle(modal, '::after');
                            const shift = after.transform && after.transform !== 'none' ? new DOMMatrixReadOnly(after.transform).m42 : 0;
                            cross.push({ f, cardBottom: Math.round(card.getBoundingClientRect().bottom * 10) / 10, layerTop: Math.round((modal.getBoundingClientRect().top + parseFloat(after.top) + shift) * 10) / 10 });
                        }
                        running.forEach((a) => { a.currentTime = 0; });
                        return { anims, cross };
                    }, { id, kb: dev.kb });
                    await settle(page, Math.max(GLIDE_MS, GLIDE_ANDROID_MS) + 150);
                    const trace = JSON.parse((await browser.stopTracing()).toString());
                    const events = (trace.traceEvents || []).filter((e) => e.name === 'Animation');
                    const keyOf = (e) => JSON.stringify(e.id2 || e.id || '');
                    const nodeOf = {};
                    events.forEach((e) => { if (e.ph === 'b' && e.args && e.args.data && e.args.data.nodeName) nodeOf[keyOf(e)] = String(e.args.data.nodeName); });
                    const ours = Object.keys(nodeOf).filter((k) => /modal-content|::after/.test(nodeOf[k]));
                    const failed = events.filter((e) => e.ph === 'n' && e.args && e.args.data && e.args.data.compositeFailed && ours.indexOf(keyOf(e)) >= 0)
                        .map((e) => nodeOf[keyOf(e)] + ' compositeFailed ' + e.args.data.compositeFailed);
                    const card = started.anims.filter((a) => a.card);
                    const layer = started.anims.filter((a) => !a.card && a.pseudo === '::after');
                    const replaceOnly = (a) => a.composite === 'replace' && a.keyComposite.every((c) => c === 'auto' || c == null) && a.props.join() === 'transform';
                    check(card.length === 1 && replaceOnly(card[0]) && card[0].duration === wantMs && card[0].easing === curveText(wantCurve) &&
                        layer.length === 1 && replaceOnly(layer[0]) && layer[0].duration === wantMs && layer[0].easing === card[0].easing &&
                        Math.abs(shiftOf(layer[0].from) - dev.kb) <= 1 && shiftOf(layer[0].to) === 0 &&
                        started.cross.length === 6 && started.cross.every((c) => c.layerTop >= c.cardBottom - 1) && ours.length >= 2 && failed.length === 0,
                        '⛔ ' + dev.label + ' · ' + id + ' ៖ keyboard បើក ➜ កាត និងស្រទាប់ក្រោយ keyboard រត់លើ compositor (trace ៖ ' + ours.length + ' animation · compositeFailed ' + failed.length + ') · replace · transform តែមួយ · ' +
                        wantMs + 'ms ' + curveText(wantCurve) + ' · ស្រទាប់ចាប់ពីបាតអេក្រង់ (' + dev.kb + 'px) ជាមួយកាត ➜ មិនដែលកាត់បាតកាតពេលរអិល',
                        JSON.stringify({ started, ours: ours.map((k) => nodeOf[k]), failed }));
                    await page.evaluate(() => window.__kb.open(0));
                    await settle(page, 400);
                }

                if (dev.apk || dev.android) {
                    const retarget = await openApp(browser, port, dev, inits, dev.android ? { userAgent: ANDROID_UA } : null);
                    const page = retarget.page;
                    if (!retarget.ready) throw new Error('(ឆ) ' + dev.label + ' ៖ retarget audit bridge');
                    const id = 'phoneModal';
                    await page.setViewportSize({ width: dev.w, height: dev.h });
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); });
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const index = await firstVisibleField(page, id);
                    await page.evaluate(({ id, index, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel))[index].focus({ preventScroll: true }), { id, index, sel: FIELD_SELECTOR });
                    await settle(page, 60);
                    // keyboard ប្តូរកម្ពស់ ៤០% ចូលចលនា ➜ វាស់លើ Web Animations ពិតក្នុង task តែមួយ (មិនពឹងស៊ុម CI) ៖ ទីតាំង និងល្បឿនរបស់ចលនាចាស់នៅខណៈប្តូរ
                    //    = ចលនាថ្មីនៅ 0 ms ៖ ល្បឿនដោយផលដកលំដាប់ ២ (កណ្តាល t0 ± 4 ms · ទៅមុខ 3 ចំណុច 0 · 4 · 8 ms) ⛔ មិនមែនផលដកទៅមុខ ៤ ms ៖ ខ្សែកោងថ្មី
                    //    បង្កើនល្បឿនភ្លាមក្រោយចាប់ផ្តើម ➜ អានលើស ~14% (វាស់ APK 412×915 ៖ ទីតាំងត្រូវ 0.01px · ល្បឿនអាន 0.284 ➜ 0.333)
                    const cont = await page.evaluate(({ id, kb1, kb2 }) => {
                        const card = document.getElementById(id).querySelector('.modal-content');
                        const own = () => card.getAnimations().filter((a) => a.playState === 'running' && !(a instanceof CSSAnimation));
                        const at = (a, t) => { a.currentTime = t; return card.getBoundingClientRect().top; };
                        window.__kb.open(kb1);
                        const first = own()[0];
                        if (!first) return { why: 'គ្មានចលនា' };
                        const t0 = Math.round(Number(first.effect.getTiming().duration) * 0.4);
                        const before = at(first, t0 - 4);
                        const after = at(first, t0 + 4);
                        const a0 = at(first, t0);
                        window.__kb.open(kb2);
                        const next = own().filter((a) => a !== first)[0];
                        if (!next) return { why: 'គ្មានចលនាថ្មី', first: first.playState };
                        const b2 = at(next, 8);
                        const b1 = at(next, 4);
                        const b0 = at(next, 0);
                        return { a0, b0, v0: (after - before) / 8, v1: (4 * b1 - 3 * b0 - b2) / 8, first: first.playState };
                    }, { id, kb1: Math.round(dev.kb * 0.55), kb2: dev.kb });
                    check(index >= 0 && cont.first === 'idle' && Math.abs(cont.b0 - cont.a0) <= 1 && cont.v0 < 0 && cont.v1 < 0 && Math.abs(cont.v1 - cont.v0) <= Math.abs(cont.v0) * 0.15,
                        '⛔ ' + dev.label + ' ៖ keyboard ប្តូរកម្ពស់កណ្តាលចលនា (' + Math.round(dev.kb * 0.55) + ' ➜ ' + dev.kb + ') ➜ ចលនាថ្មីចាប់ពីទីតាំង (±1px) និងល្បឿន (±15%) របស់ចលនាចាស់ ៖ គ្មានការឈប់ហើយស្ទុះ' +
                        ' (' + [cont.v0, cont.v1].map((v) => (Number.isFinite(v) ? v.toFixed(3) : String(v))).join(' ➜ ') + ' px/ms)',
                        JSON.stringify(cont));
                    await page.evaluate(() => window.__kb.open(0));
                    await settle(page, 400);
                    await retarget.ctx.close();
                }

                if (dev.android) {
                    const id = 'phoneModal';
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); });
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const index = await firstVisibleField(page, id);
                    await page.evaluate(({ id, index, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel))[index].focus({ preventScroll: true }), { id, index, sel: FIELD_SELECTOR });
                    await settle(page, 60);
                    await page.evaluate(RECORD, { id, ms: GLIDE_MS + 400 });
                    await waitFrame(page);
                    await page.evaluate((kb) => window.__kb.open(kb), Math.round(dev.kb * 0.55));
                    await page.evaluate((ms) => new Promise((r) => setTimeout(r, ms)), Math.round(GLIDE_MS * 0.4));
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    const re = glideOf(await page.evaluate(() => window.__glide));
                    const at = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    check(index >= 0 && re.dist >= 8 && re.ahead <= 0.1 && re.mid >= 2 && re.back === 0 && re.over === 0 && re.running === 0 && Math.abs(re.end - at.card[0]) <= 1 && at.card[1] <= dev.h - dev.kb + 1,
                        '⛔ ' + dev.label + ' ៖ keyboard ប្តូរកម្ពស់កណ្តាលចលនា (' + Math.round(dev.kb * 0.55) + ' ➜ ' + dev.kb + ') ➜ កាតបន្តពីទីតាំងបច្ចុប្បន្ន (គ្មានលោត · មិនត្រឡប់ក្រោយ) ➜ ឈប់ត្រឹមទីតាំងថ្មី',
                        JSON.stringify({ re, at: at.card }));
                }
                await ctx.close();
            }
            // ទិសផ្ទុយ ៖ ចលនាតែតាម keyboard ➜ មាតិកាប្រអប់ប្តូរទំហំ (គ្មាន keyboard) · បង្វិល · iPhone/កុំព្យូទ័រ viewport ប្តូរ ➜ ភ្លាមដូចមុន ·
            //    keyboard បើកក្រោយមាតិកាប្តូរ ➜ រអិលពីទីតាំងថ្មី (មិនមែនទីតាំងចាស់ ៖ លោតត្រឡប់)
            for (const dev of [
                { label: 'APK tablet 800×1280 · keyboard 420', w: 800, h: 1280, kb: 420, apk: true, rotate: true },
                { label: 'PWA Chrome Android 360×740 · keyboard 300', w: 360, h: 740, kb: 300, android: true },
                { label: 'iPhone 393×852 · keyboard 336', w: 393, h: 852, kb: 336, ios: true, resize: 700 }
            ]) {
                const inits = dev.apk ? [APK_BRIDGE, FAKE_VIEWPORT] : dev.ios ? [IOS_FLAGS, FAKE_VIEWPORT] : [FAKE_VIEWPORT];
                const { ctx, page, ready } = await openApp(browser, port, dev, inits, dev.android ? { userAgent: ANDROID_UA } : null);
                if (!ready) { bad('(ឆ) ទិសផ្ទុយ ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const id = 'phoneModal';
                await page.evaluate((m) => openModalHelper(m), id);
                await settle(page, 320);
                const index = await firstVisibleField(page, id);
                await page.evaluate(RECORD, { id, ms: 220 });
                await waitFrame(page);
                await page.evaluate((m) => { const d = document.createElement('div'); d.id = '__grow'; d.style.height = '140px'; document.getElementById(m).querySelector('.modal-content').appendChild(d); }, id);
                const grow = glideOf(await page.evaluate(() => window.__glide));
                await page.evaluate(({ id, index, sel }) => { const f = Array.from(document.getElementById(id).querySelectorAll(sel))[index]; f.dispatchEvent(new Event('pointerdown', { bubbles: true })); f.focus({ preventScroll: true }); }, { id, index, sel: FIELD_SELECTOR });
                await settle(page, 60);
                await page.evaluate(RECORD, { id, ms: GLIDE_MS + 300 });
                await waitFrame(page);
                await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                const up = glideOf(await page.evaluate(() => window.__glide));
                check(index >= 0 && grow.dist >= 20 && grow.mid === 0 && grow.running === 0 && smooth(up),
                    'ទិសផ្ទុយ ' + dev.label + ' ៖ មាតិកាប្រអប់ធំឡើង (គ្មាន keyboard) ➜ ផ្លាស់ទីភ្លាមដូចមុន (គ្មានចលនា) · keyboard បើកក្រោយ ➜ រអិលពីទីតាំងថ្មី (គ្មានលោតត្រឡប់)',
                    JSON.stringify({ grow, up }));
                if (dev.rotate || dev.resize) {
                    await page.evaluate(() => { document.getElementById('__grow').remove(); window.__kb.set(0); window.__kb.fire(); document.activeElement && document.activeElement.blur(); });
                    await settle(page, 200);
                    await page.evaluate(RECORD, { id, ms: 220 });
                    await waitFrame(page);
                    await page.setViewportSize(dev.rotate ? { width: dev.h, height: dev.w } : { width: dev.w, height: dev.resize });
                    const turn = glideOf(await page.evaluate(() => window.__glide));
                    check(turn.dist >= 20 && turn.mid === 0 && turn.running === 0,
                        'ទិសផ្ទុយ ' + dev.label + ' ៖ ' + (dev.rotate ? 'បង្វិល (' + dev.h + '×' + dev.w + ')' : 'viewport ប្តូរកម្ពស់ (' + dev.h + ' ➜ ' + dev.resize + ' ៖ មិនមែន keyboard iOS)') + ' គ្មាន keyboard ➜ ប្រអប់ទៅកណ្តាលថ្មីភ្លាម (គ្មានចលនា)',
                        JSON.stringify(turn));
                }
                await ctx.close();
            }
            {
                const dev = { w: 360, h: 740, kb: 300 };
                const { ctx, page, ready } = await openApp(browser, port, dev, [FAKE_VIEWPORT], { reducedMotion: 'reduce', userAgent: ANDROID_UA });
                if (ready) {
                    const ids = (await modalIdsWithFields(page)).slice(0, 8);
                    const jumps = [];
                    for (const id of ids) {
                        await page.evaluate(() => window.__kb.open(0));
                        await closeAll(page);
                        await page.evaluate((m) => openModalHelper(m), id);
                        await settle(page, 320);
                        const index = await firstVisibleField(page, id);
                        if (index < 0) continue;
                        await page.evaluate(({ id, index, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel))[index].focus({ preventScroll: true }), { id, index, sel: FIELD_SELECTOR });
                        await settle(page, 60);
                        await page.evaluate(RECORD, { id, ms: 200 });
                        await waitFrame(page);
                        await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                        const g = glideOf(await page.evaluate(() => window.__glide));
                        if (g.dist >= 8) jumps.push(g.maxStep >= g.dist - 1 && g.mid === 0 && g.running === 0);
                    }
                    check(jumps.length >= 4 && jumps.every(Boolean), 'ទិសផ្ទុយ ៖ Chrome Android «បន្ថយចលនា» (prefers-reduced-motion) ➜ ' + jumps.length + ' ប្រអប់ ➜ កាតទៅទីតាំងថ្មីភ្លាម (គ្មានចលនា)', JSON.stringify(jumps));
                } else bad('(ឆ) បន្ថយចលនា ៖ audit bridge');
                await ctx.close();
            }
        }

        if (inPart('ឈ')) {
            console.log('\n=== (ឈ) iPhone ពិត ៖ ចុចប្រអប់វាយ ➜ keyboard ប្រាប់កម្ពស់ច្រើនដង (លោតហួស ➜ ស្ងប់) ➜ កាតរអិលតែម្តង · Done ➜ រអិលចុះតែម្តង · ∨ ទៅ keyboard ប្រភេទផ្សេង ➜ រអិលតែម្តង ===');
            // iPhone ពិត ៖ ចុចប្រអប់វាយ ➜ App focus (preventScroll) ➜ keyboard លោតឡើង ហើយ visualViewport ប្រាប់កម្ពស់ច្រើនដង (លោតហួស +64 ➜ ស្ងប់) ·
            //    ចាំកម្ពស់ពីលើកមុន (zoew_keyboard_inset_v1) ➜ កាតរអិលតែម្តងទៅទីតាំងចុងក្រោយ ពេលចុច (ស្របពេល keyboard លោត) · កម្ពស់ចន្លោះត្រូវរំលង ·
            //    keyboard ស្ងប់ (IOS_KEYBOARD_SETTLE_MS) ➜ មិនផ្លាស់ទីទៀត · Done (blur) ➜ រអិលចុះតែម្តង ទោះ keyboard ប្រាប់កម្ពស់ចន្លោះពេលចុះ ·
            //    ∨ ទៅប្រអប់ keyboard ប្រភេទផ្សេង (លេខ ➜ អក្សរ) ➜ រអិលតែម្តងទៅកម្ពស់ដែលចាំ
            for (const dev of [{ label: 'iPhone 393×852 · keyboard 336', w: 393, h: 852, kb: 336 }, { label: 'iPhone SE 375×667 · keyboard 260', w: 375, h: 667, kb: 260 }]) {
                const { ctx, page, ready } = await openApp(browser, port, dev, [IOS_FLAGS, FAKE_VIEWPORT], { userAgent: IPHONE_UA });
                if (!ready) { bad('(ឆ) iPhone ចុច ៖ audit bridge'); await ctx.close(); continue; }
                const once = (g) => smooth(g) && g.back === 0 && g.over === 0;
                const wait = (ms) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
                const ids = await modalIdsWithFields(page);
                const problems = [];
                let tapped = 0, moved = 0, glided = 0, quiet = 0, closed = 0;
                for (const id of ids) for (let tries = 1; tries <= GLIDE_TRIES; tries++) {
                    const held = { tapped, moved, glided, quiet, closed, problems: problems.length };
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
                    await closeAll(page);
                    await wait(IOS_SETTLE_MS + 100);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const index = await firstVisibleField(page, id);
                    if (index < 0) break;
                    if (!tapped && !moved) {
                        await page.evaluate(({ id, index, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel))[index].focus({ preventScroll: true }), { id, index, sel: FIELD_SELECTOR });
                        await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                        await settle(page, IOS_SETTLE_MS + 100);
                        await page.evaluate(() => { document.activeElement.blur(); window.__kb.open(0); });
                        await settle(page, IOS_SETTLE_MS + 100);
                    }
                    const at = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    const hit = await page.evaluate(({ x, y, id }) => { const el = document.elementFromPoint(x, y); return !!el && !!el.closest('#' + id) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'); }, { x: at.field[2], y: at.field[3], id });
                    if (!hit) break;
                    tapped++;
                    await page.evaluate(RECORD, { id, ms: GLIDE_MS + IOS_SETTLE_MS + 500 });
                    await waitFrame(page);
                    const steps = tapped % 2 ? [dev.kb + 64, dev.kb] : [Math.round(dev.kb * 0.4), Math.round(dev.kb * 0.8), dev.kb];
                    await page.touchscreen.tap(at.field[2], at.field[3]);
                    for (const kb of steps) {
                        await wait(45);
                        await page.evaluate((px) => window.__kb.open(px), kb);
                    }
                    const up = glideOf(await page.evaluate(() => window.__glide));
                    const fitted = await page.evaluate(RECT, { id, index, sel: FIELD_SELECTOR });
                    if (!fitted.focused) { problems.push(id + ' ៖ ចុចហើយមិន focus'); break; }
                    if (up.dist < 8) { if (fitted.card[1] > dev.h - dev.kb + 1) problems.push(id + ' ៖ មិនផ្លាស់ទី ហើយបាំងដោយ keyboard ' + JSON.stringify(fitted.card)); break; }
                    moved++;
                    if (once(up) && Math.abs(up.end - fitted.card[0]) <= 1 && fitted.card[1] <= dev.h - dev.kb + 1 && fitted.card[0] >= 0) glided++;
                    else problems.push(id + ' ៖ ចុច + keyboard (លោតហួស ➜ ស្ងប់) ' + JSON.stringify({ up, card: fitted.card }));
                    await page.evaluate(RECORD, { id, ms: 400 });
                    await waitFrame(page);
                    const after = glideOf(await page.evaluate(() => window.__glide));
                    if (after.dist <= 1 && after.maxStep <= 1 && after.running === 0) quiet++; else problems.push(id + ' ៖ keyboard ស្ងប់ហើយ កាតផ្លាស់ទីម្តងទៀត ' + JSON.stringify(after));
                    await page.evaluate(RECORD, { id, ms: GLIDE_MS + 400 });
                    await waitFrame(page);
                    await page.evaluate(() => document.activeElement.blur());
                    await wait(30);
                    await page.evaluate((kb) => window.__kb.open(kb), Math.round(dev.kb / 2));
                    await wait(60);
                    await page.evaluate(() => window.__kb.open(0));
                    const down = glideOf(await page.evaluate(() => window.__glide));
                    if (tries < GLIDE_TRIES && (frozen(up) || frozen(down))) {
                        ({ tapped, moved, glided, quiet, closed } = held);
                        problems.length = held.problems;
                        continue;
                    }
                    if (once(down) && Math.abs(down.start - up.end) <= 1 && Math.abs(down.end - up.start) <= 1) closed++;
                    else problems.push(id + ' ៖ Done (blur) + keyboard ចុះ (កម្ពស់ចន្លោះ) ' + JSON.stringify(down) + ' (ពី ' + up.end + ' ទៅ ' + up.start + ')');
                    break;
                }
                check(tapped >= 8 && moved >= 4 && glided === moved && quiet === moved && closed === moved && problems.length === 0,
                    '⛔ ' + dev.label + ' ៖ ' + tapped + ' ប្រអប់ (' + moved + ' ផ្លាស់ទី) ➜ ចុច ➜ keyboard ប្រាប់កម្ពស់ច្រើនដង (លោតហួស ' + (dev.kb + 64) + ' ➜ ' + dev.kb + ' · កើនបន្តិចម្តងៗ ' + Math.round(dev.kb * 0.4) + ' ➜ ' + dev.kb + ') ➜ កាតរអិលតែម្តង (គ្មានឡើងហួស/ចុះវិញ) ' + glided +
                        ' · ស្ងប់ ➜ មិនផ្លាស់ទីទៀត ' + quiet + ' · Done ➜ រអិលចុះតែម្តង ' + closed,
                    JSON.stringify({ tapped, moved, glided, quiet, closed, problems: problems.slice(0, 5) }));

                const id = 'phoneModal';
                await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
                await closeAll(page);
                await wait(IOS_SETTLE_MS + 100);
                await page.evaluate((m) => openModalHelper(m), id);
                await settle(page, 320);
                const kinds = await page.evaluate(() => {
                    const tel = document.getElementById('modalPhoneInput');
                    const text = document.getElementById('modalLockerInput');
                    return { ok: !!tel && !!text, tel: tel && (tel.getAttribute('inputmode') || tel.type), text: text && (text.getAttribute('inputmode') || text.type) };
                });
                const numeric = Math.round(dev.kb * 0.8);
                let sw = null, swAfter = null, swFit = null;
                if (kinds.ok && kinds.tel !== kinds.text) {
                    await page.evaluate(() => document.getElementById('modalLockerInput').focus({ preventScroll: true }));
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await settle(page, IOS_SETTLE_MS + 100);
                    await page.evaluate(() => document.getElementById('modalPhoneInput').focus({ preventScroll: true }));
                    await page.evaluate((kb) => window.__kb.open(kb), numeric);
                    await settle(page, IOS_SETTLE_MS + 100);
                    await page.evaluate(RECORD, { id, ms: GLIDE_MS + IOS_SETTLE_MS + 300 });
                    await waitFrame(page);
                    await page.evaluate(() => document.getElementById('modalLockerInput').focus());
                    await wait(50);
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb + 40);
                    await wait(60);
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    sw = glideOf(await page.evaluate(() => window.__glide));
                    swFit = await page.evaluate(() => { const c = document.querySelector('#phoneModal .modal-content').getBoundingClientRect(); return [Math.round(c.top), Math.round(c.bottom)]; });
                    await page.evaluate(RECORD, { id, ms: 300 });
                    await waitFrame(page);
                    swAfter = glideOf(await page.evaluate(() => window.__glide));
                }
                check(kinds.ok && kinds.tel !== kinds.text && sw && (sw.dist < 8 || (once(sw) && Math.abs(sw.end - swFit[0]) <= 1)) && swFit[1] <= dev.h - dev.kb + 1 && swAfter.dist <= 1,
                    '⛔ ' + dev.label + ' ៖ ផ្ទាំងលេខទូរស័ព្ទ ៖ keyboard លេខ (' + numeric + ') ➜ ∨ ទៅ Locker (keyboard អក្សរ ៖ ប្រាប់ ' + (dev.kb + 40) + ' ➜ ' + dev.kb + ') ➜ កាតរអិលតែម្តង · បាតពីលើ keyboard · ក្រោយនោះមិនផ្លាស់ទី',
                    JSON.stringify({ kinds, sw, swFit, swAfter }));
                {
                    // ទិសផ្ទុយ ៖ ចុច ហើយ keyboard មិនលោត (iPad + keyboard ពិត) ➜ កាតរង់ចាំ IOS_KEYBOARD_FORECAST_MS ហើយត្រឡប់តែម្តង ➜ ចុចលើកក្រោយ ➜ មិនរំពឹងទៀត (កាតនៅនឹង)
                    const fid = 'pinModal';
                    await page.evaluate(() => { window.__kb.set(0); window.__kb.pan(0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.__kb.fire(); });
                    await closeAll(page);
                    await wait(IOS_SETTLE_MS + 100);
                    await page.evaluate((m) => openModalHelper(m), fid);
                    await settle(page, 320);
                    const findex = await firstVisibleField(page, fid);
                    const fat = await page.evaluate(RECT, { id: fid, index: findex, sel: FIELD_SELECTOR });
                    await page.evaluate(RECORD, { id: fid, ms: IOS_FORECAST_MS + GLIDE_MS + 300 });
                    await waitFrame(page);
                    await page.touchscreen.tap(fat.field[2], fat.field[3]);
                    const missed = (await page.evaluate(() => window.__glide)).frames;
                    const peak = Math.min.apply(null, missed.map((f) => f.top));
                    const last = missed[missed.length - 1].top;
                    await page.evaluate(() => document.activeElement.blur());
                    await settle(page, 200);
                    await page.evaluate(RECORD, { id: fid, ms: GLIDE_MS + 200 });
                    await waitFrame(page);
                    await page.touchscreen.tap(fat.field[2], fat.field[3]);
                    const again = glideOf(await page.evaluate(() => window.__glide));
                    check(IOS_FORECAST_MS > IOS_SETTLE_MS && findex >= 0 && fat.card[0] - peak >= 8 && Math.abs(last - fat.card[0]) <= 1 && again.dist <= 1,
                        '⛔ ' + dev.label + ' ៖ ចុចប្រអប់ PIN ហើយ keyboard មិនលោត (keyboard ពិត) ➜ កាតឡើង ' + Math.round(fat.card[0] - peak) + 'px ហើយត្រឡប់ក្រោយ IOS_KEYBOARD_FORECAST_MS (' + IOS_FORECAST_MS + ') · ចុចលើកក្រោយ ➜ មិនរំពឹងទៀត',
                        JSON.stringify({ start: fat.card[0], peak, last, again }));
                }
                await ctx.close();
            }
        }

        if (inPart('ជ')) {
            console.log('\n=== (ជ) iPhone ៖ ∨/∧ លើ keyboard (WebKit focus() គ្មាន preventScroll) ➜ App focus ឡើងវិញក្នុងព្រឹត្តិការណ៍ focus ➜ preventScroll ទៅដល់ WebKit ➜ ទំព័រមិនរំកិល ===');
            const accessory = (page, sel) => page.evaluate((s) => {
                const el = document.querySelector(s);
                window.__wk.pending = null;
                el.focus();
                return { active: document.activeElement === el, pending: window.__wk.pending, scrollY: window.scrollY };
            }, sel);
            const visibleFields = (page, id) => page.evaluate(({ id, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel)).map((f, i) => {
                const r = f.getBoundingClientRect();
                const cs = getComputedStyle(f);
                return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !f.disabled && !f.readOnly ? i : -1;
            }).filter((i) => i >= 0), { id, sel: FIELD_SELECTOR });
            const accessoryAt = (page, f) => page.evaluate(({ f, sel }) => {
                const el = Array.from(document.getElementById(f.id).querySelectorAll(sel))[f.i];
                window.__wk.pending = null;
                el.focus();
                return { active: document.activeElement === el, pending: window.__wk.pending };
            }, { f, sel: FIELD_SELECTOR });
            for (const dev of [{ label: 'iPhone 393×852 · keyboard 336', w: 393, h: 852, kb: 336, ios: true }, { label: 'ទិសផ្ទុយ ៖ Chrome Android 412×915 · keyboard 330', w: 412, h: 915, kb: 330, ios: false }]) {
                const { ctx, page, ready } = await openApp(browser, port, dev, dev.ios ? [IOS_FLAGS, FAKE_VIEWPORT, WEBKIT_FOCUS] : [FAKE_VIEWPORT, WEBKIT_FOCUS], { userAgent: dev.ios ? IPHONE_UA : ANDROID_UA });
                if (!ready) { bad('(ជ) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                const ids = await modalIdsWithFields(page);
                const results = [];
                for (const id of ids) {
                    await page.evaluate(() => window.__kb.open(0));
                    await closeAll(page);
                    await page.evaluate((m) => openModalHelper(m), id);
                    await settle(page, 320);
                    const fields = await visibleFields(page, id);
                    if (fields.length < 2) continue;
                    await page.evaluate(({ id, i, sel }) => Array.from(document.getElementById(id).querySelectorAll(sel))[i].focus({ preventScroll: true }), { id, i: fields[0], sel: FIELD_SELECTOR });
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await settle(page, 200);
                    const order = fields.slice(1).concat(fields.slice(0, -1).reverse());
                    for (const i of order) {
                        const r = await accessoryAt(page, { id, i });
                        if (r.active) results.push({ id, i, ps: !!(r.pending && r.pending.preventScroll), seen: !!r.pending });
                    }
                }
                await page.evaluate(() => window.__kb.open(0));
                await closeAll(page);
                const pageReady = await page.evaluate(() => typeof switchAppPage === 'function' && typeof setEntryScanMode === 'function');
                const scan = [];
                if (pageReady) {
                    await page.evaluate(() => { switchAppPage('entry'); setEntryScanMode('parcel'); document.getElementById('hwScannerInput').focus({ preventScroll: true }); });
                    await settle(page, 300);
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await settle(page, 200);
                    scan.push(Object.assign({ to: 'entryListSearchInput' }, await accessory(page, '#entryListSearchInput')));
                }
                const modals = new Set(results.map((r) => r.id));
                const bad1 = results.filter((r) => !r.seen || r.ps !== dev.ios);
                if (dev.ios) {
                    check(modals.size >= 6 && results.length >= 20 && bad1.length === 0,
                        '⛔ ' + dev.label + ' ៖ ' + modals.size + ' ផ្ទាំង · ' + results.length + ' ដង ∨/∧ ➜ WebKit ទទួល preventScroll គ្រប់ដង (ទំព័រមិនរំកិល)',
                        JSON.stringify({ modals: Array.from(modals), bad: bad1.slice(0, 8) }));
                    check(pageReady && scan.length === 1 && scan[0].active && scan[0].pending && scan[0].pending.preventScroll,
                        '⛔ ' + dev.label + ' ៖ ទំព័រស្កេន ៖ កន្លែងវាយ Barcode ➜ ∨ ➜ ស្វែងរកក្នុងបញ្ជី (ផ្ទាំងស្កេនបង្រួម ➜ ឡើងលើ) ➜ preventScroll', JSON.stringify(scan));
                } else {
                    check(modals.size >= 6 && results.length >= 20 && bad1.length === 0,
                        dev.label + ' ៖ ' + modals.size + ' ផ្ទាំង · ' + results.length + ' ដង ប្តូរប្រអប់ ➜ App មិនប៉ះ (preventScroll មិនបន្ថែម · Android មិនប្រែ)',
                        JSON.stringify({ bad: bad1.slice(0, 8) }));
                }
                await ctx.close();
            }
        }

        if (inPart('ទិសផ្ទុយ')) {
            console.log('\n=== ទិសផ្ទុយ ៖ Android (មិនមែន iOS standalone) ➜ មិនប៉ះការចុចក្នុងប្រអប់ · iPhone ➜ ច្បាប់តម្រូវ iPhone (បាតត្រឹម keyboard មិនមែនកណ្តាល) ===');
            {
                const dev = { w: 412, h: 915, kb: 330 };
                const { ctx, page, ready } = await openApp(browser, port, dev, [FAKE_VIEWPORT, TAP_LOG], { userAgent: ANDROID_UA });
                if (ready) {
                    await page.evaluate(() => { uiState.entryScanMode = 'parcel'; openBatchScanModal(); });
                    await settle(page, 450);
                    const at = await page.evaluate(() => { const r = document.getElementById('batchBarcodeInput').getBoundingClientRect(); window.__touchEnds = []; window.__focusLog = []; return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 20) }; });
                    await page.touchscreen.tap(at.x, at.y);
                    await settle(page, 160);
                    const res = await page.evaluate(() => ({ prevented: window.__touchEnds.slice(), focus: window.__focusLog.length }));
                    check(res.prevented[0] === false && res.focus === 0, 'ទិសផ្ទុយ ៖ PWA Chrome Android ➜ ចុចប្រអប់វាយ ➜ មិនប៉ះ (preventDefault គ្មាន)', JSON.stringify(res));
                } else bad('ទិសផ្ទុយ Android ៖ audit bridge');
                await ctx.close();
            }
            {
                const dev = { w: 393, h: 852, kb: 400 };
                const { ctx, page, ready } = await openApp(browser, port, dev, [IOS_FLAGS, FAKE_VIEWPORT]);
                if (ready) {
                    await page.evaluate(() => openModalHelper('pinModal'));
                    await settle(page, 320);
                    const index = await firstVisibleField(page, 'pinModal');
                    await page.evaluate(({ index, sel }) => Array.from(document.getElementById('pinModal').querySelectorAll(sel))[index].focus({ preventScroll: true }), { index, sel: FIELD_SELECTOR });
                    await page.evaluate((kb) => window.__kb.open(kb), dev.kb);
                    await settle(page, 200);
                    const r = await page.evaluate(RECT, { id: 'pinModal', index, sel: FIELD_SELECTOR });
                    const line = dev.h - dev.kb - 8;
                    check(index >= 0 && r.fitted && Math.abs(r.card[1] - line) <= 1,
                        'ទិសផ្ទុយ ៖ iPhone (keyboard ៤០០) ➜ ប្រអប់ PIN ឡើងតែល្មមឲ្យបាតត្រឹម keyboard − ៨ (ច្បាប់ iPhone · មិនមែនកណ្តាល Android)', JSON.stringify({ r, line }));
                } else bad('ទិសផ្ទុយ iPhone ៖ audit bridge');
                await ctx.close();
            }
        }
        if (inPart('ញ')) {
            console.log('\n=== (ញ) iPhone ៖ ចុចកន្លែងវាយ Barcode ➜ keyboard លោត (កម្ពស់ចន្លោះ) ➜ App មិនសរសេរ scroll document (UIKit រំកិលបន្ថែម ៖ scrollTo កណ្តាលចលនា = ទំព័រលោតចុះ) · keyboard បាត់ ➜ ទាញ ០ ===');
            // ⛔ វីដេអូម្ចាស់គម្រោង ៖ ទំព័រលោតចុះ ១៣៨–២១៤pt ហើយរអិលត្រឡប់ = App ទាញ document ទៅ ០ កណ្តាលចលនា keyboard ➜ ពេល keyboard លោត (គ្រប់កម្ពស់ ·
            //    រួមទាំងកម្ពស់ដំបូងក្រោម KEYBOARD_MIN_INSET_PX លើ iPhone SE) ខណៈប្រអប់វាយ focus ➜ គ្មាន window.scrollTo · keyboard បាត់ + blur ➜ ទាញ ០ ម្តង ·
            //    ទិសផ្ទុយ ៖ Chrome Android ➜ ការទាញលើ visualViewport resize ដូចមុន
            const SPY_SCROLL = function () {
                window.__scrollCalls = [];
                const orig = window.scrollTo.bind(window);
                window.scrollTo = function () { window.__scrollCalls.push(Array.from(arguments)); return orig.apply(window, arguments); };
            };
            for (const dev of [
                { label: 'iPhone 393×852 · របៀបបញ្ចូល · keyboard 336', w: 393, h: 852, kb: [134, 269, 400, 336], ios: true, mode: 'parcel' },
                { label: 'iPhone SE 375×667 · របៀបដក · keyboard 260 (កម្ពស់ដំបូង 104)', w: 375, h: 667, kb: [104, 208, 260], ios: true, mode: 'remove' },
                { label: 'iPhone 393×852 · Locker · keyboard 336', w: 393, h: 852, kb: [336], ios: true, mode: 'locker' },
                { label: 'ទិសផ្ទុយ ៖ Chrome Android 412×915 · keyboard 330', w: 412, h: 915, kb: [330], ios: false, mode: 'parcel' }
            ]) {
                const { ctx, page, ready } = await openApp(browser, port, dev, dev.ios ? [IOS_FLAGS, FAKE_VIEWPORT, SPY_SCROLL] : [FAKE_VIEWPORT, SPY_SCROLL], { userAgent: dev.ios ? IPHONE_UA : ANDROID_UA });
                const pageReady = ready && await page.evaluate(() => typeof switchAppPage === 'function' && typeof setEntryScanMode === 'function');
                if (!pageReady) { bad('(ញ) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                await page.evaluate((m) => { switchAppPage('entry'); setEntryScanMode(m); openModalIds().slice().forEach((id) => closeModal(id)); }, dev.mode);
                await settle(page, 400);
                const at = await page.evaluate(() => { const e = document.getElementById('hwScannerInput').getBoundingClientRect(); return [e.left + e.width / 2, e.top + e.height / 2]; });
                await page.evaluate(() => { window.__scrollCalls = []; });
                await page.touchscreen.tap(at[0], at[1]);
                await settle(page, 60);
                const focused = await page.evaluate(() => document.activeElement && document.activeElement.id);
                for (const px of dev.kb) {
                    await page.evaluate((p) => { Object.defineProperty(window, 'scrollY', { configurable: true, get: () => 200 }); window.__kb.open(p); }, px);
                    await settle(page, 40);
                }
                const during = await page.evaluate(() => window.__scrollCalls.length);
                await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); window.__kb.open(0); });
                await settle(page, 60);
                const after = await page.evaluate(() => window.__scrollCalls.length);
                check(dev.ios ? focused === 'hwScannerInput' && during === 0 && after >= 1 : during >= 1,
                    (dev.ios ? '⛔ ' : '') + dev.label + ' ៖ ' + (dev.ios ? 'keyboard លោត (' + dev.kb.join(' ➜ ') + ') ➜ scrollTo ' + during + ' ដង · keyboard បាត់ ➜ ' + (after - during) : 'visualViewport resize ➜ scrollTo ' + during + ' ដង (ដូចមុន)'),
                    JSON.stringify({ focused, during, after }));
                await ctx.close();
            }
        }
        if (inPart('ដ')) {
            console.log('\n=== (ដ) iPhone · Chrome Android ៖ របៀបដក ៖ ប្រអប់វាយ Barcode ដែល keyboard នឹងបាំង ➜ #appPages ឡើង (navbar នៅនឹង · document ០) ➜ ចុចស្វែងរក ➜ ប្រអប់ស្វែងរកនៅក្រោម navbar · ✓ ➜ ចុះវិញ ===');
            // ⛔ វីដេអូម្ចាស់គម្រោង ៖ «ពេលកំពុង focus នៅកន្លែងវាយបញ្ចូល តែខ្ញុំសាកចុចក្នុងប្រអប់ស្វែងរក វាកាន់តែរុញទំព័រទៅលើ បាត់ navbar» ➜
            //    iOS រំកិល document ១៤៦pt (navbar ចេញ) ➜ ផ្ទាំងបង្រួមលើ document ដែលនៅរំកិល ➜ ប្រអប់ស្វែងរកក្រោមរបាស្ថានភាព។
            //    Chrome Android ដូចគ្នា (វីដេអូ APK · PWA ៖ Chromium រំកិល visual viewport ➜ navbar ចេញ ➜ WebView ≥ 139 ផងដែរ) ➜ App លើក #appPages
            const SPY_SCROLL = function () {
                window.__scrollCalls = [];
                const orig = window.scrollTo.bind(window);
                window.scrollTo = function () { window.__scrollCalls.push(Array.from(arguments)); return orig.apply(window, arguments); };
            };
            for (const dev of [
                { label: 'iPhone 393×852 · status bar 59 · របៀបដក · keyboard 420 (ធ្លាប់វាស់)', w: 393, h: 852, kb: 420, safeTop: 59, ios: true },
                { label: 'iPhone SE 375×667 · status bar 20 · របៀបដក · keyboard 305 (មិនទាន់វាស់ ➜ ប៉ាន់ ➜ ស្ងប់ ➜ លើកបន្ថែម)', w: 375, h: 667, kb: 305, safeTop: 20, ios: true, fresh: true },
                { label: 'Chrome Android 411×830 · របៀបដក · keyboard 460 (keyboard ពិតបាំង ៖ ប៉ាន់ ➜ ស្ងប់ ➜ លើកបន្ថែម)', w: 411, h: 830, kb: 460, ios: false }
            ]) {
                const inits = dev.ios ? [IOS_FLAGS, FAKE_VIEWPORT, TAP_LOG, SPY_SCROLL] : [FAKE_VIEWPORT, TAP_LOG, SPY_SCROLL];
                if (dev.safeTop) inits.push('(' + SAFE_TOP.toString() + ')(' + dev.safeTop + ');');
                const { ctx, page, ready } = await openApp(browser, port, dev, inits, { userAgent: dev.ios ? IPHONE_UA : ANDROID_UA });
                const pageReady = ready && await page.evaluate(() => typeof switchAppPage === 'function' && typeof setEntryScanMode === 'function');
                if (!pageReady) { bad('(ដ) ' + dev.label + ' ៖ audit bridge'); await ctx.close(); continue; }
                await closeAll(page);
                if (!dev.fresh) {
                    await page.evaluate(() => { switchAppPage('entry'); setEntryScanMode('parcel'); document.getElementById('hwScannerInput').focus({ preventScroll: true }); });
                    await page.evaluate((v) => window.__kb.open(v), dev.kb);
                    await settle(page, 120);
                    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.__kb.open(0); });
                    await settle(page, 200);
                }
                await page.evaluate(() => { switchAppPage('entry'); setEntryScanMode('remove'); openModalIds().slice().forEach((id) => closeModal(id)); });
                await settle(page, 400);
                const look = () => page.evaluate(() => {
                    const f = document.getElementById('hwScannerInput').getBoundingClientRect();
                    const q = document.getElementById('entryListSearchInput').getBoundingClientRect();
                    const nav = document.querySelector('.app-navbar').getBoundingClientRect();
                    return { field: [Math.round(f.top), Math.round(f.bottom), Math.round(f.left + Math.min(40, f.width / 2))], search: [Math.round(q.top), Math.round(q.bottom), Math.round(q.left + q.width / 2)],
                        nav: [Math.round(nav.top), Math.round(nav.bottom)], pages: document.getElementById('appPages').scrollTop, scrollY: window.scrollY,
                        focused: document.activeElement && document.activeElement.id, collapsed: uiState.entryPanelCollapsed, scrollCalls: window.__scrollCalls.length };
                });
                const rest = await look();
                const cover = rest.field[1] + 8 > dev.h - dev.kb;
                await page.evaluate(() => { window.__touchEnds = []; window.__focusLog = []; window.__scrollCalls = []; });
                await page.touchscreen.tap(rest.field[2], Math.round((rest.field[0] + rest.field[1]) / 2));
                await settle(page, 60);
                await page.evaluate((v) => window.__kb.open(v), dev.kb);
                await settle(page, 700);
                const up = await look();
                const prevented = await page.evaluate(() => window.__touchEnds.slice());
                const issues = [];
                if (!cover) issues.push('ករណីនេះ keyboard មិនបាំងប្រអប់ (មិនមែនករណីវីដេអូ)');
                if (prevented[0] !== true || up.focused !== 'hwScannerInput') issues.push('ចុចមិនត្រូវចាប់ ' + JSON.stringify(prevented));
                if (!(up.pages > 0) || up.field[1] + 8 > dev.h - dev.kb) issues.push('#appPages មិនលើកប្រអប់ឲ្យផុត keyboard');
                if (up.scrollY !== 0 || up.nav[0] !== rest.nav[0] || dev.ios && up.scrollCalls !== 0) issues.push('navbar/document រំកិល');
                if (up.field[0] < up.nav[1]) issues.push('ប្រអប់ឡើងក្រោម navbar');
                check(issues.length === 0, '⛔ ' + dev.label + ' ៖ ចុចប្រអប់វាយ Barcode ➜ #appPages ឡើង ' + up.pages + ' · navbar នៅនឹង · document ០ · ប្រអប់នៅពីលើ keyboard',
                    JSON.stringify({ rest, up, prevented, issues }));
                if (dev.ios) {
                    await page.touchscreen.tap(up.search[2], Math.round((up.search[0] + up.search[1]) / 2));
                    await settle(page, 900);
                    const s1 = await look();
                    check(s1.focused === 'entryListSearchInput' && s1.collapsed && s1.scrollY === 0 && s1.nav[0] === rest.nav[0] && s1.search[0] >= s1.nav[1] && s1.pages === 0 && s1.scrollCalls === 0,
                        '⛔ ' + dev.label + ' ៖ (វីដេអូ) ប្រអប់វាយ focus ➜ ចុចប្រអប់ស្វែងរក ➜ ផ្ទាំងបង្រួម · ប្រអប់ស្វែងរកនៅក្រោម navbar (' + s1.search[0] + ' ≥ ' + s1.nav[1] + ') · document ០', JSON.stringify(s1));
                    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.__kb.open(0); });
                    await settle(page, 900);
                    await page.evaluate(() => { setEntryScanMode('remove'); });
                    await settle(page, 400);
                    const back = await look();
                    await page.touchscreen.tap(back.field[2], Math.round((back.field[0] + back.field[1]) / 2));
                    await settle(page, 60);
                    await page.evaluate((v) => window.__kb.open(v), dev.kb);
                    await settle(page, 700);
                    const up2 = await look();
                    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.__kb.open(0); });
                    await settle(page, 900);
                    const down = await look();
                    check(!back.collapsed && up2.pages > 0 && down.pages === 0 && down.field[0] === back.field[0] && down.scrollY === 0 && down.nav[0] === rest.nav[0],
                        '⛔ ' + dev.label + ' ៖ ✓ (blur · keyboard បិទ) ➜ #appPages ចុះវិញ ' + up2.pages + ' ➜ ' + down.pages + ' · ប្រអប់ត្រឡប់ទីតាំងដើម · navbar នៅនឹង', JSON.stringify({ back, up2, down }));
                }
                await ctx.close();
            }
        }
        {
            const flat = [].concat(...PART_GROUPS);
            const once = flat.length === new Set(flat).size;
            const same = flat.length === sectionsAsked.size && flat.every((n) => sectionsAsked.has(n));
            check(once && same, '⛔ ក្រុម --part គ្របផ្នែកទាំងអស់នៃ checker ម្តងគត់ (' + PART_GROUPS.map((g) => g.length).join(' + ') + ' = ' + sectionsAsked.size + ')',
                JSON.stringify({ groups: PART_GROUPS, asked: Array.from(sectionsAsked) }));
        }
    } catch (e) {
        bad('កំហុសមិនរំពឹង ៖ ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    } finally {
        await browser.close();
        server.close();
        console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')' : '✅ ជោគជ័យ ' + pass));
        if (!fail && pass > 0) process.exitCode = 0;
    }
})();
