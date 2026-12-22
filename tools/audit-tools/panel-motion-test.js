// ថ្នាក់កំហុស៖ **លក្ខខណ្ឌនៃចលនាផ្ទាំងប្រវត្តិ (កំណែ 2.9.0)**។
//
// ចលនា ១:១ ដំណើរការបានលុះត្រាតែ៖
//   • កាតបញ្ជី និងតារាង **ខ្ពស់ដូចគ្នា** ទាំងរបៀបធម្មតា និងពេញអេក្រង់ —
//     បើខុសគ្នា ការរំកិលនឹងបន្សល់ចន្លោះ ហើយការប្តូរ class នឹងលោត។
//     វាក៏ជាអ្វីដែលធ្វើឲ្យ **កម្ពស់កន្សោមរមូរលែងប្តូរ** ➜ ថ្នាក់កំហុស
//     «ប្តូរកម្ពស់កណ្តាល momentum» មិនអាចកើតឡើងបាន។
//   • `scroll-snap` ត្រូវឈប់ត្រឹម **scrollTop 0** មិនមែន 71 — បើភ្លេច
//     `scroll-padding-top` នោះ **PTR លែងកេះបាន** (វាទាមទារ `scrollTop <= 1`)។
//   • ចលនា FLIP មិនត្រូវបន្សល់ `transform` សេសសល់លើកាតឡើយ។
//
// ព្រមទាំងចាក់សោថាប៊ូតុងក្នុងជួរដេកសរសេរ «បញ្ជី» ហើយការកែតម្លៃកញ្ចប់
// **នៅតែមាន** ក្នុងម៉ឺនុយ (...) ខណៈការដកត្រូវផ្ទៀងផ្ទាត់តាមរបៀបស្កេន។
// ដំណើរការពេល scanHistory ធំ (ថ្ងៃមមាញឹក) — ថ្នាក់ដែល runbook រាយថាមិនទាន់មានឧបករណ៍។
// វាស់ក្នុង Chromium ពិត៖ ការ render តារាង, ការវាយក្នុងប្រអប់ស្វែងរកលេខ, និងការ repaint ពី listener។
let chromium;
try { chromium = require('playwright-core').chromium; } catch (e) { console.log('SKIP — ត្រូវការ playwright-core'); process.exit(0); }
const CHROME = process.env.PANELMOTION_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const fs = require('fs'), http = require('http'), path = require('path');

// ⛔ ថ្ងៃដែល seed ត្រូវគណនាតាម **ប្រតិទិនកម្ពុជា** ដូច App (កំណែ 2.20.5)។
// មុននេះវាប្រើប្រតិទិន **ឧបករណ៍** ➜ ក្នុងបង្អួច ៧ ម៉ោងរៀងរាល់យប់
// (00:00–07:00 ម៉ោងកម្ពុជា = 17:00–23:59 UTC) runner ដែលកំណត់ជា UTC
// នៅថ្ងៃមុន ខណៈ App នៅថ្ងៃបន្ទាប់ ➜ ជួរដេកដែល seed មិនត្រូវនឹងតម្រង
// «ថ្ងៃនេះ» ➜ គ្មានជួរដេកបង្ហាញ ➜ waitForFunction timeout។
const APP_ZONE = 'Asia/Phnom_Penh';
// ថ្ងៃថេរម៉ោង១៣កម្ពុជា៖ seed និង clock ដើររួមគ្នា ដោយមិនឆ្លងអធ្រាត្រកណ្ដាលការវាស់។
const FIXTURE_NOW = Date.UTC(2026, 8, 22, 6);
function zoneDateKey(ms, dayOffset) {
    const p = new Intl.DateTimeFormat('en-CA', {
        timeZone: APP_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(ms).split('-');
    const base = Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    const s = new Date(base + (dayOffset || 0) * 86400000);
    return s.getUTCFullYear() + '-'
        + String(s.getUTCMonth() + 1).padStart(2, '0') + '-'
        + String(s.getUTCDate()).padStart(2, '0');
}

if (!fs.existsSync(CHROME)) { console.log('SKIP — រកមិនឃើញ Chromium'); process.exit(0); }
const ROOT = process.env.PANELMOTION_APP_DIR || path.join(__dirname, '../..');
const ORDERS = parseInt(process.env.PANELMOTION_ORDERS || '1200', 10);
// កម្រិតតាមបន្ទុក៖ ការវាស់ពិតគឺ ~120ms នៅ 1200 order ➜ ទុកចន្លោះ ~6x តែនៅតែចាប់ការថយចុះ 8x បាន
const COLD_LIMIT = Math.max(300, Math.round(ORDERS * 0.6));
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const REPORT = process.env.PERF_REPORT === '1';

let pass = 0, fail = 0;
function check(c, n, d) { if (c) { console.log('  ok    ' + n); pass++; } else { console.log('  FAIL  ' + n + (d ? '\n        ' + d : '')); fail++; } }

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

const LICENSE_STUB = `window.ZoeLicense = { getStatus: () => Promise.resolve({ state: 'active' }), setServerTimeOffset(){}, syncServerTime: () => Promise.resolve(), activate: () => Promise.resolve({ ok: true }), verifyKeyString: () => Promise.resolve({ ok: true }), clearActivation(){} };` + require('./browser-clock-fixture.cjs').CLOCK_FIXTURE;

const BOOT = function (seed) {
    const store = JSON.parse(JSON.stringify(seed));
    window.__fakeStore = store;
    const listeners = [];
    function getPath(p) {
        if (!p || p === '/') return store;
        let cur = store;
        for (const part of p.split('/').filter(Boolean)) { if (cur === null || typeof cur !== 'object') return null; cur = cur[part]; }
        return cur === undefined ? null : cur;
    }
    function setPath(p, val) {
        const parts = p.split('/').filter(Boolean); if (!parts.length) return;
        let cur = store;
        for (let i = 0; i < parts.length - 1; i++) { if (cur[parts[i]] === null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {}; cur = cur[parts[i]]; }
        const last = parts[parts.length - 1];
        if (val === null) delete cur[last]; else cur[last] = JSON.parse(JSON.stringify(val));
    }
    function snapOf(p) { const v = getPath(p); return { val: () => (v === undefined || v === null) ? null : (typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v), exists: () => v !== null && v !== undefined }; }
    function fire(p) { listeners.filter((l) => l.path === p).forEach((l) => { try { l.cb(snapOf(p)); } catch (e) { window.__listenerThrew = String(e && e.message); } }); }
    function fireAll() { [...new Set(listeners.map((l) => l.path))].forEach(fire); }
    window.__fireHistory = () => fire('zoew_scan_history_cod_dod');
    const user = { uid: 'admin-uid', email: 'a@b.c', getIdToken: () => Promise.resolve('tok'), metadata: { lastSignInTime: new Date().toISOString() } };
    window.firebaseSDK = {
        initializeApp: () => ({ name: 'fake' }), getApps: () => [], deleteApp: () => Promise.resolve(),
        getAuth: () => ({ currentUser: user }),
        onAuthStateChanged: (a, cb) => { setTimeout(() => cb(user), 0); return () => {}; },
        signInWithEmailAndPassword: () => Promise.resolve({ user }), signOut: () => Promise.resolve(),
        setPersistence: () => Promise.resolve(), browserLocalPersistence: {}, browserSessionPersistence: {},
        getIdTokenResult: () => Promise.resolve({ authTime: new Date().toISOString(), claims: {} }),
        getDatabase: () => ({ fake: true }), ref: (d, p) => ({ path: p === undefined ? '' : String(p) }),
        onValue: (r, cb) => { listeners.push({ path: r.path, cb }); setTimeout(() => { if (r.path === '.info/connected') cb({ val: () => true }); else cb(snapOf(r.path)); }, 0); return () => {}; },
        off: () => {}, goOnline: () => {},
        get: (r) => Promise.resolve(snapOf(r.path)),
        set: (r, v) => { setPath(r.path, v); fireAll(); return Promise.resolve(); },
        update: (r, o) => { Object.keys(o).forEach((k) => setPath((r.path ? r.path + '/' : '') + k, o[k])); fireAll(); return Promise.resolve(); },
        runTransaction: (r, fn) => { const c = getPath(r.path); const n = fn(c === null ? null : JSON.parse(JSON.stringify(c))); if (n === undefined) return Promise.resolve({ committed: false, snapshot: snapOf(r.path) }); setPath(r.path, n); fireAll(); return Promise.resolve({ committed: true, snapshot: snapOf(r.path) }); }
    };
    window.dispatchEvent(new Event('firebasesdkready'));
};

function pinPanelFixtureClock(now) {
    const NativeDate = globalThis.Date;
    const started = performance.now();
    const wallNow = () => now + Math.floor(performance.now() - started);
    globalThis.Date = new Proxy(NativeDate, {
        apply: () => new NativeDate(wallNow()).toString(),
        construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [wallNow()], newTarget),
        get: (target, key, receiver) => key === 'now' ? wallNow : Reflect.get(target, key, receiver)
    });
}

function seedBig(n) {
    const now = FIXTURE_NOW;
    const d = zoneDateKey(now, 0);
    const hist = {};
    let cod = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
        const id = 'id_' + (now - i * 1000) + '_' + i;
        const phone = '09' + String(60000000 + i).slice(0, 8);
        const bcs = [];
        const per = (i % 3) + 1;
        for (let k = 0; k < per; k++) {
            bcs.push({ code: 'PF' + i + '_' + k, time: '10:00', cod: 5, dod: 0, locker: 'A' + (i % 40), isClosed: (i % 4 === 0), isDeducted: false, isFromDeletion: false, createdAt: now - i * 1000 });
            cod += 5; cnt++;
        }
        hist[id] = { id, phone, scanDate: d, createdAt: now - i * 1000, cod: 5 * per, dod: 0, price: 5 * per, count: per, barcode: bcs[0].code, time: '10:00', isClosed: (i % 4 === 0), barcodes: bcs };
        if (hist[id].isClosed) hist[id].closedAt = now - i * 1000;
    }
    return {
        user_roles: { 'admin-uid': 'admin' },
        zoew_scan_history_cod_dod: hist, zoew_recently_deleted_cod_dod: {},
        zoew_daily_revenue_cod_dod: { [d]: { codDollar: cod, dodDollar: 0, totalCount: cnt } },
        zoew_monthly_revenue_cod_dod: {}, zoew_daily_pickup_cod_dod: {}, zoew_scanner_lookup: {},
        zoew_barcode_registry: {}, zoew_settings: { exchange_rate: 4100 }, _dateKey: d
    };
}

// ⛔ iOS ពិតមិនផ្គូផ្គង `@supports (not (-webkit-touch-callout: none))` ទេ ➜ ការក្លែង iOS ក្នុង Chromium
// ត្រូវ **ដកប្លុកទាំងនោះចេញ** បន្ថែមលើការចាក់ប្លុក iOS បើមិនដូច្នេះ ស៊ុមក្លែងរបស់ Android (clip-path + ::before/::after
// លើកាត) កាត់កាត iOS ក្លែង ➜ «ឯកសារយោង iOS» មិនមែន iOS ទៀតទេ។
const dropAndroidOnlyCss = () => {
    let n = 0;
    const walk = (list, owner) => {
        for (let i = list.length - 1; i >= 0; i--) {
            const r = list[i];
            if (r instanceof CSSSupportsRule && /not\s*\(\s*-webkit-touch-callout/.test(r.conditionText)) { owner.deleteRule(i); n++; }
            else if (r.cssRules) walk(r.cssRules, r);
        }
    };
    for (const sh of Array.from(document.styleSheets)) { let rules; try { rules = sh.cssRules; } catch (e) { continue; } walk(rules, sh); }
    return n;
};

// អ្នកស្រាយ PNG តូច (8-bit · non-interlaced · ទម្រង់ដែល Chromium ថត) ➜ ប្រៀប pixel ផ្ទាល់ មិនមែនប្រៀបលេខ geometry
// ដែលមើលមិនឃើញថាស៊ុមត្រូវ **គូរ** ឬអត់។
function decodePng(buf) {
    const zlib = require('zlib');
    let p = 8, w = 0, h = 0, ct = 0, bd = 0; const idat = [];
    while (p < buf.length) {
        const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), data = buf.slice(p + 8, p + 8 + len);
        if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
        else if (type === 'IDAT') idat.push(data);
        p += 12 + len;
    }
    const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0;
    if (bd !== 8 || !bpp) throw new Error('PNG មិនគាំទ្រ ៖ bitDepth ' + bd + ' colorType ' + ct);
    const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(h * stride);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1;
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? px[y * stride + x - bpp] : 0, b = y ? px[(y - 1) * stride + x] : 0;
            const c = (x >= bpp && y) ? px[(y - 1) * stride + x - bpp] : 0;
            let v = raw[src + x];
            if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
            else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
            px[y * stride + x] = v & 255;
        }
    }
    return { w, h, bpp, px };
}
function pngDiff(bufA, bufB, tol) {
    const A = decodePng(bufA), B = decodePng(bufB);
    if (A.w !== B.w || A.h !== B.h) return { n: Infinity, size: [A.w, A.h, B.w, B.h] };
    let n = 0, max = 0, dark = 0;
    for (let i = 0; i < A.w * A.h; i++) {
        let d = 0;
        for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(A.px[i * A.bpp + k] - B.px[i * B.bpp + k]));
        if (d > tol) n++;
        if (d > max) max = d;
        if (B.px[i * B.bpp] < 128) dark++;
    }
    return { n, max, dark, px: A.w * A.h };
}

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME });
    const server = await serve(path.join(ROOT, 'ZoeW'));
    const port = server.address().port;
    const results = [];
    const ok = (n, c, d) => results.push([n, !!c, d]);

    for (const vp of [{ w: 320, h: 640 }, { w: 412, h: 780 }, { w: 768, h: 1024 }]) {
        const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, hasTouch: true, isMobile: true });
        const page = await ctx.newPage();
        await page.addInitScript(pinPanelFixtureClock, FIXTURE_NOW);
        page.on('dialog', (d) => d.accept());
        page.on('pageerror', (e) => ok('vp' + vp.w + ': គ្មាន pageerror', false, e.message));
        await page.addInitScript(`window.addEventListener('unhandledrejection', function (ev) {
                    var m; try { m = String((ev.reason && (ev.reason.message || ev.reason)) || 'unknown'); } catch (x) { m = 'unknown'; }
                    setTimeout(function () { throw new Error('unhandledrejection: ' + m); }, 0);
                });`);
        await page.route('**', (r) => {
            const u = r.request().url();
            if (u.indexOf('/license-verify.js') !== -1) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
            if (u.startsWith('http://127.0.0.1:' + port)) return r.continue();
            return r.abort();
        });
        await page.addInitScript(`Object.defineProperty(window.navigator,'standalone',{value:true,configurable:true});`);
        await page.addInitScript(`window.localStorage.setItem('zoew_firebase_config', ${JSON.stringify(JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }))});`);
        await page.addInitScript('(' + BOOT.toString() + ')(' + JSON.stringify(seedBig(80)) + ');');
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(() => document.querySelectorAll('#historyTableBody tr').length > 5, null, { timeout: 30000 });
        await page.waitForTimeout(250);

        const r = await page.evaluate(async () => {
            const wait = (ms) => new Promise((x) => setTimeout(x, ms));
            const out = {};
            // ១ — ប៊ូតុងជួរដេក
            const btns = Array.from(document.querySelectorAll('#historyTableBody .btn-view-list'));
            out.rowBtnCount = btns.length;
            out.rowBtnTexts = Array.from(new Set(btns.map((b) => b.textContent.replace(/\d+/g, 'N').trim()))).slice(0, 4);
            out.anyOldLabel = btns.some((b) => b.textContent.indexOf('កែ/ដក') !== -1);
            out.anyInlineYellow = btns.some((b) => (b.getAttribute('style') || '').indexOf('fef08a') !== -1);
            // ២ — ម៉ឺនុយ (...) នៅតែមានការកែតម្លៃកញ្ចប់
            const firstId = document.querySelector('#historyTableBody tr') ? document.querySelector('#historyTableBody tr').dataset.id : null;
            if (firstId) {
                window.toggleMoreDropdown(document.querySelector('#historyTableBody .more-btn') || document.body,
                    { stopPropagation() {} }, firstId);
                out.menuHasEdit = document.getElementById('menuContentContainer').textContent.indexOf('កែតម្លៃកញ្ចប់') !== -1;
                document.getElementById('globalMoreMenu').classList.remove('show');
            }
            // ៣ — កម្ពស់កាតស្មើគ្នា + តារាងរមូរបាន
            const side = document.getElementById('dataSideSection');
            const main = document.getElementById('dataMainSection');
            const table = document.getElementById('tableResponsive');
            const pages = document.getElementById('appPages');
            const waitForPanelGlide = async () => {
                const deadline = performance.now() + 1500;
                while (pages.classList.contains('panel-gliding') && performance.now() < deadline) await wait(20);
            };
            const hN = Math.round(main.getBoundingClientRect().height), tN = table.clientHeight;
            side.classList.add('collapsed'); window.syncHistoryExpandedLock(); await wait(60);
            const hC = Math.round(main.getBoundingClientRect().height), tC = table.clientHeight;
            side.classList.remove('collapsed'); window.syncHistoryExpandedLock(); await wait(60);
            out.cardHeightDelta = Math.abs(hN - hC);
            out.tableHeightDelta = Math.abs(tN - tC);
            out.tableScrolls = table.scrollHeight > table.clientHeight + 1;
            // ៤ — snap ឈប់ត្រឹម 0 (PTR ត្រូវការ scrollTop<=1)
            pages.scrollTop = 30; await wait(350);
            out.snapRestNearTop = pages.scrollTop;
            pages.scrollTop = 0; await wait(120);
            // ៥ — គ្មាន transform សេសសល់ក្រោយចលនា
            const handle = document.getElementById('dragHandle');
            if (handle) { handle.click(); await waitForPanelGlide(); handle.click(); await waitForPanelGlide(); }
            out.residualTransform = getComputedStyle(main).transform;
            out.sideAfterToggles = side.classList.contains('collapsed');
            // ៥ខ — កន្លែងរបា Tab ត្រូវប្រគល់មកវិញ **ស្របគ្នានឹងរបា** មិនមែនពន្យារ
            // ១៨០ms ក្រោយរមូរស្ងប់ទេ។ មុនកំណែ 2.11.0 អ្នកប្រើឃើញចន្លោះទទេប្រផេះ
            // មួយភ្លែត ហើយជួរដេកចុងក្រោយត្រូវកាត់ពាក់កណ្តាល (វីដេអូពីអ្នកប្រើ)។
            // គែម **ដែលមើលឃើញ** = តូចបំផុតនៃគែមតារាង និង (គែមក្រោម − clip inset) របស់ **រាល់** ឪពុកដល់ `.page-main`
            // ⛔ មិនមែនតែ `.page-main` ទេ ៖ ស៊ុមរបស់ Android កាត់លើ **កាត** ➜ ការអានតែ `.page-main` វាស់ខុសកន្លែង ហើយបៃតងជានិច្ច។
            const visBottom = () => {
                const t = document.getElementById('tableResponsive');
                const mn = t.closest('.page-main');
                let vis = t.getBoundingClientRect().bottom;
                for (let el = t.parentElement; el; el = el.parentElement) {
                    const m = /inset\(([^)]*)\)/.exec(getComputedStyle(el).clipPath || '');
                    if (m) {
                        const tk = m[1].split('round')[0].trim().split(/\s+/);
                        vis = Math.min(vis, el.getBoundingClientRect().bottom - (parseFloat(tk.length >= 3 ? tk[2] : tk[0]) || 0));
                    }
                    if (el === mn) break;
                }
                return Math.round(vis);
            };
            side.classList.add('collapsed'); window.syncHistoryExpandedLock(); await wait(80);
            document.body.classList.remove('chrome-hidden'); await wait(80);
            const visShown = visBottom();
            out.gapVisibleToBar = Math.round(
                document.getElementById('pageTabBar').getBoundingClientRect().top - visShown);
            // ⛔ ស៊ុមក្លែងគ្របជួរដេកដែលលាក់ ➜ ការចុចលើវាមិនត្រូវទៅដល់ប៊ូតុង «ខល»/«បិទ» ដែលមើលមិនឃើញ
            {
                const cardEl = table.closest('.app-card');
                const cr = cardEl.getBoundingClientRect();
                const cx = Math.round((cr.left + cr.right) / 2);
                const inBand = document.elementFromPoint(cx, visShown - 4);
                const inRows = document.elementFromPoint(cx, visShown - 36);
                const inGap = document.elementFromPoint(cx, visShown + 3);
                out.bandHit = inBand === cardEl ? 'card' : (inBand && table.contains(inBand) ? 'row' : String(inBand && inBand.className));
                out.rowsHit = !!(inRows && table.contains(inRows));
                out.gapHit = inGap && cardEl.contains(inGap) ? 'card' : 'outside';
            }
            const hShown = table.clientHeight;
            document.body.classList.add('chrome-hidden');
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            out.visReleasedImmediately = visBottom() - visShown;
            out.heightStableOnHide = table.clientHeight === hShown;
            document.body.classList.remove('chrome-hidden');
            side.classList.remove('collapsed'); window.syncHistoryExpandedLock(); await wait(80);

            // ៦ — ទំព័រ ២ ដូចគ្នា
            window.switchAppPage('entry'); await wait(150);
            const em = document.getElementById('entryMainSection');
            out.entryCardH = Math.round(em.getBoundingClientRect().height);
            out.entryPagesOverflow = getComputedStyle(pages).overflowY;
            window.switchAppPage('data'); await wait(100);
            // ៧ — គ្មានការហូរផ្តេក
            out.hOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
            return out;
        });
        // ៨ — ⛔ ការហូតប្រអប់ប្រវត្តិមិនត្រូវ **relayout ទំព័រទាំងមូល**។ វាស់បាន (trace ពិត · ២៦០ ជួរ · CPU ពិត) ៖
        // `.app-pages.history-expanded` ប្តូរ `display` block ➜ flex ➜ browser បង្កើត layout tree ឡើងវិញ
        // (dirtyObjects ១៦,៧៩២ / ១៦,៨៧៨ ➜ Layout ៤៣៧–៦៤៦ms រាល់ការហូត · ទូរស័ព្ទយឺតជាងនេះ ២–៥ ដង) ខណៈ
        // ពេល `display` មិនប្រែ ➜ dirtyObjects ៦ · Layout ១–២ms។ ⛔ រង្វាស់ជា **សមាមាត្រ object ដែល dirty**
        // (កំណត់ដោយរចនាសម្ព័ន្ធ មិនអាស្រ័យលើល្បឿនម៉ាស៊ីន) មិនមែនមិល្លីវិនាទី។
        await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
        await page.evaluate(async () => {
            const wait = (ms) => new Promise((x) => setTimeout(x, ms));
            const handle = document.getElementById('dragHandle');
            if (!handle) return;
            handle.click(); await wait(500);
            handle.click(); await wait(500);
        });
        const traceEvents = JSON.parse((await browser.stopTracing()).toString()).traceEvents || [];
        const layouts = traceEvents.filter((e) => e.name === 'Layout' && e.args && e.args.beginData
            && typeof e.args.beginData.dirtyObjects === 'number' && e.args.beginData.totalObjects > 0);
        const worst = layouts.reduce((m, e) => Math.max(m, e.args.beginData.dirtyObjects / e.args.beginData.totalObjects), 0);
        const totalObjects = layouts.reduce((m, e) => Math.max(m, e.args.beginData.totalObjects), 0);
        r.toggleLayouts = layouts.length;
        r.toggleWorstDirty = worst;
        r.toggleTotalObjects = totalObjects;
        const tag = vp.w + 'px';
        ok(tag + ': ជាន់អប្បបរមា ៖ trace ឃើញ Layout ពេលហូត លើទំព័រ > ១០០០ object', layouts.length > 0 && totalObjects > 1000,
            'layouts=' + layouts.length + ' objects=' + totalObjects);
        ok(tag + ': ⛔ ហូតប្រអប់ប្រវត្តិមិន relayout ទំព័រទាំងមូល (object dirty < ៥០%)', layouts.length > 0 && worst < 0.5,
            'dirty=' + Math.round(worst * 1000) / 10 + '% នៃ ' + totalObjects);
        ok(tag + ': ប៊ូតុងជួរដេកលែងមាន «កែ/ដក»', r.anyOldLabel === false, JSON.stringify(r.rowBtnTexts));
        ok(tag + ': លែងមានពណ៌លឿង inline', r.anyInlineYellow === false, '');
        ok(tag + ': ម៉ឺនុយ (...) នៅមានការកែតម្លៃកញ្ចប់', r.menuHasEdit === true, String(r.menuHasEdit));
        ok(tag + ': កម្ពស់កាតស្មើគ្នា ២ របៀប (≤2px)', r.cardHeightDelta <= 2, 'delta=' + r.cardHeightDelta);
        ok(tag + ': កម្ពស់តារាងស្មើគ្នា ២ របៀប (≤2px)', r.tableHeightDelta <= 2, 'delta=' + r.tableHeightDelta);
        ok(tag + ': តារាងនៅតែរមូរបាន', r.tableScrolls === true, '');
        ok(tag + ': snap ឈប់ត្រឹម 0 (PTR កេះបាន)', r.snapRestNearTop <= 1, 'scrollTop=' + r.snapRestNearTop);
        ok(tag + ': គ្មាន transform សេសសល់ក្រោយចលនា', r.residualTransform === 'none' || r.residualTransform === 'matrix(1, 0, 0, 1, 0, 0)', r.residualTransform);
        ok(tag + ': ចុចដងអូស ២ ដង ➜ ត្រឡប់ដើម', r.sideAfterToggles === false, String(r.sideAfterToggles));
        // ⛔ ២ ខាង ៖ មិនលិចក្រោមរបា (≥ 6) · មិនមែនចន្លោះក្រាស់ (≤ 10) ➜ កាតឈប់ខាងលើរបា **៨px ដូច iOS** ហើយ
        // ស៊ុមក្រោមកាតត្រូវគូរ (ការប្រៀប pixel ជាមួយ iOS ខាងក្រោម)។ អ្នកប្រើរាយការណ៍ (រូបថត iPhone ធៀប Android) ៖ ការកាត់
        // ចំគែមរបា (gap ≈ 0) ធ្វើឲ្យជួរដេករត់ចូលក្រោមរបា ហើយគែមក្រោម/ជ្រុងមូលរបស់កាតមិនដែលលេច។
        ok(tag + ': កាតដែលមើលឃើញឈប់ខាងលើរបា Tab ៨px ដូច iOS (6–10px)',
            r.gapVisibleToBar >= 6 && r.gapVisibleToBar <= 10, 'gap=' + r.gapVisibleToBar + 'px');
        ok(tag + ': ចុចលើស៊ុមក្រោមកាត ➜ ទៅកាត មិនមែនជួរដេកដែលលាក់', r.bandHit === 'card', 'hit=' + r.bandHit);
        ok(tag + ': ជួរដេកខាងលើស៊ុមនៅតែចុចបាន', r.rowsHit === true, String(r.rowsHit));
        ok(tag + ': ចន្លោះរវាងកាត និងរបា មិនមែនកាត (clip កាត់ការចុចដែរ)', r.gapHit === 'outside', 'hit=' + r.gapHit);
        ok(tag + ': កន្លែងរបា Tab ប្រគល់មកវិញក្នុង ២ ស៊ុម (ស្របនឹងរបា មិនពន្យារ)',
            r.visReleasedImmediately >= 20, 'delta=' + r.visReleasedImmediately + 'px');
        ok(tag + ': ការលាក់របាមិនប្តូរកម្ពស់កន្សោមរមូរ', r.heightStableOnHide === true, String(r.heightStableOnHide));
        ok(tag + ': ទំព័រ ២ កាតមានកម្ពស់ត្រឹមត្រូវ', r.entryCardH > 100, 'h=' + r.entryCardH);
        ok(tag + ': គ្មានការហូរផ្តេក', r.hOverflow <= 0, 'overflow=' + r.hOverflow);

        // ៩ — ⛔ ស៊ុមក្រោមកាតលើ Android ត្រូវ **ដូច iOS pixel ទល់ pixel** (សំណើអ្នកប្រើ ៖ «iOS រក្សាកម្លាត ស៊ុមស្អាត តែ
        // Android …»)។ ផ្លូវ Android រក្សាកម្ពស់កន្សោមរមូរថេរ (clip-path) ➜ គែមតារាង · កម្លាតកាត · គែមកាត · ជ្រុងមូល ត្រូវ
        // **គូរក្លែង** ➜ ការវាស់ geometry មិនឃើញថាវាត្រូវគូរឬអត់ ➜ ប្រៀបរូបថតតំបន់ក្រោមកាតនៃផ្លូវទាំង ២ លើស្ថានភាពដដែល។
        // ⛔ សេណារីយ៉ូ ៥ ៖ តារាងប្រវត្តិរមូរកណ្តាល · បញ្ជីទំព័រស្កេន · បញ្ជីទំព័រស្កេន **ទទេ** (សារ «មិនទាន់មាន…» ជាកូនចុងក្រោយ
        // របស់កាត មិនមែនតារាង ➜ ផ្លូវ Android ធ្លាប់រុញវាលិចក្រោមរបា Tab ទាំងស្រុង) · និងទាំង ២ ពេល **ផ្ទាំងខាងលើបើក** (`-open` ៖ កាត
        // មានកម្ពស់តាមមាតិកា ➜ ស៊ុមត្រូវឈរចុងមាតិកា មិនមែនចំរបា)។ ⛔ ប្រអប់ថតជារបស់ **Android** ហើយប្រើដដែលលើ iOS ➜ ការឃ្លាតទីតាំង
        // ក៏ជា pixel ខុសដែរ។ ⛔ ពិដាន ២០ (មិនមែន ៤៨) ៖ គែម `--border-color` ខុសពីពណ៌ស **២៩** ➜ ពិដានធំជាងនេះមើលមិនឃើញគែមដែលបាត់
        // (វាស់បាន ៖ mutation «ដកគែមកាត» រស់រានលើពិដាន ៤៨)។ ប្រអប់ឈប់ **ត្រឹមគែមកាត** ៖ ស្រមោល `--shadow-sm` ក្រោមកាត iOS (ខុស ≤ ១៨)
        // ស្ថិតក្នុងចន្លោះ ៨px ដែល clip របស់ Android កាត់ចោល ➜ ចន្លោះនោះវាស់ដោយ gap (6–10px) និងទីតាំង `vis` ជំនួសវិញ។
        const SCENES = ['data', 'entry', 'entry-empty', 'entry-open', 'entry-empty-open'];
        const band = async (scene, fixedBox) => page.evaluate(async ({ scene, fixedBox }) => {
            const wait = (ms) => new Promise((x) => setTimeout(x, ms));
            const entry = scene !== 'data';
            const open = /-open$/.test(scene);
            window.switchAppPage(entry ? 'entry' : 'data'); await wait(80);
            document.getElementById(entry ? 'entrySideSection' : 'dataSideSection').classList.toggle('collapsed', !open);
            window.syncHistoryExpandedLock();
            document.body.classList.remove('chrome-hidden');
            if (entry) {
                const q = document.getElementById('entryListSearchInput');
                q.value = /empty/.test(scene) ? 'zz-no-such-row' : '';
                q.dispatchEvent(new Event('input', { bubbles: true }));
                await wait(150);
            }
            const pages = document.getElementById('appPages');
            pages.scrollTop = open ? pages.scrollHeight : 0;
            const t = document.getElementById(entry ? 'entryTableResponsive' : 'tableResponsive');
            t.scrollTop = entry ? 0 : 160;
            await wait(400);
            const cardEl = t.closest('.app-card');
            const card = cardEl.getBoundingClientRect();
            let vis = card.bottom;
            for (let el = cardEl; el; el = el.parentElement) {
                const m = /inset\(([^)]*)\)/.exec(getComputedStyle(el).clipPath || '');
                if (m) {
                    const tk = m[1].split('round')[0].trim().split(/\s+/);
                    vis = Math.min(vis, el.getBoundingClientRect().bottom - (parseFloat(tk.length >= 3 ? tk[2] : tk[0]) || 0));
                }
                if (el.classList.contains('page-main')) break;
            }
            vis = Math.min(vis, document.getElementById('pageTabBar').getBoundingClientRect().top);
            const empty = cardEl.querySelector(':scope > .empty-state');
            return { box: fixedBox || { x: Math.ceil(card.left), y: Math.round(vis) - 110, width: Math.floor(card.right) - Math.ceil(card.left), height: 110 },
                     vis: Math.round(vis), scrollTop: t.scrollTop, pagesTop: pages.scrollTop, cardClip: getComputedStyle(cardEl).clipPath,
                     after: getComputedStyle(cardEl, '::after').content,
                     emptyShown: !!(empty && empty.offsetParent) };
        }, { scene, fixedBox });
        await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; } .toast-container { display: none !important; }' });
        // ⛔ Android ពិតគ្មាន `ios-standalone` ហើយ App លើ Home Screen iOS មានកាតដល់បាតក្រោមគ្រាប់កញ្ចក់ (`layout-check` · ផ្នែកបង្វិល iOS
        // ខាងក្រោម) ➜ គំរូនៃការប្រៀបស៊ុមក្រោមកាត = ផ្លូវ iOS Safari tab (ប្លុក `@supports` របស់ app.css · កាតឈប់លើរបា ៨px) ➜ ដក class មុនថត
        // ហើយវាស់របាឡើងវិញ។
        const plain = await page.evaluate(async () => {
            document.documentElement.classList.remove('ios-standalone');
            if (typeof window.measureAppChromeSize === 'function') window.measureAppChromeSize();
            await new Promise((x) => setTimeout(x, 250));
            const bar = document.getElementById('pageTabBar');
            const pill = getComputedStyle(bar, '::before').content;
            return { cls: document.documentElement.classList.contains('ios-standalone'), pillOff: pill === 'none' || pill === 'normal',
                barH: bar.offsetHeight, tabbarVar: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabbar-height')) || 0 };
        });
        ok(tag + ': ជាន់អប្បបរមា ៖ ការប្រៀបស៊ុមក្រោមកាតគ្មាន `ios-standalone` (Android ពិត · iOS Safari tab) · គ្មានគ្រាប់កញ្ចក់ · `--tabbar-height` = កម្ពស់របាពិត',
            !plain.cls && plain.pillOff && plain.barH > 0 && Math.abs(plain.tabbarVar - plain.barH) <= 1, JSON.stringify(plain));
        const shots = { android: {}, ios: {} };
        for (const scene of SCENES) {
            const b = await band(scene, null);
            shots.android[scene] = { b, png: await page.screenshot({ clip: b.box }) };
        }
        const iosCss = fs.readFileSync(path.join(ROOT, 'ZoeW', 'style.css'), 'utf8');
        const iosAt = iosCss.indexOf('@supports (-webkit-touch-callout: none) {');
        let iosDepth = 0, iosStart = iosCss.indexOf('{', iosAt), iosEnd = iosStart;
        for (let k = iosStart; iosAt !== -1 && k < iosCss.length; k++) {
            if (iosCss[k] === '{') iosDepth++;
            else if (iosCss[k] === '}') { iosDepth--; if (!iosDepth) { iosEnd = k; break; } }
        }
        if (iosAt !== -1) await page.addStyleTag({ content: iosCss.slice(iosStart + 1, iosEnd) });
        await page.evaluate(dropAndroidOnlyCss);
        for (const scene of SCENES) {
            const b = await band(scene, shots.android[scene].b.box);
            shots.ios[scene] = { b, png: await page.screenshot({ clip: b.box }) };
        }
        for (const scene of SCENES) {
            const A = shots.android[scene], I = shots.ios[scene];
            const d = pngDiff(A.png, I.png, 20);
            if (process.env.PANELMOTION_SHOT_DIR) {
                fs.mkdirSync(process.env.PANELMOTION_SHOT_DIR, { recursive: true });
                fs.writeFileSync(path.join(process.env.PANELMOTION_SHOT_DIR, tag + '-' + scene + '-android.png'), A.png);
                fs.writeFileSync(path.join(process.env.PANELMOTION_SHOT_DIR, tag + '-' + scene + '-ios.png'), I.png);
            }
            console.log('    ' + tag + ' ' + scene + ' ៖ គែមមើលឃើញ Android ' + A.b.vis + ' · iOS ' + I.b.vis + ' · pixel ខុស ' + d.n + '/' + d.px + ' (max ' + d.max + ')');
            ok(tag + ' ' + scene + ': ការក្លែង iOS គ្មានស៊ុមក្លែងរបស់ Android (clip · ::after)',
                I.b.cardClip === 'none' && I.b.after === 'none', JSON.stringify(I.b));
            ok(tag + ' ' + scene + ': ជាន់អប្បបរមា ៖ តំបន់ប្រៀបមានមាតិកាពិត · ស្ថានភាពដដែលទាំង ២ ផ្លូវ',
                d.dark > 50 && A.b.scrollTop === I.b.scrollTop && A.b.pagesTop === I.b.pagesTop &&
                A.b.emptyShown === I.b.emptyShown && A.b.emptyShown === /empty/.test(scene),
                'dark=' + d.dark + ' scroll=' + A.b.scrollTop + '/' + I.b.scrollTop + ' pages=' + A.b.pagesTop + '/' + I.b.pagesTop +
                ' empty=' + A.b.emptyShown + '/' + I.b.emptyShown);
            ok(tag + ' ' + scene + ': ⛔ ស៊ុមក្រោមកាត Android ដូច iOS (ទីតាំង ±1 · pixel ខុស ≤ ១២)',
                Math.abs(A.b.vis - I.b.vis) <= 1 && d.n <= 12,
                'vis=' + A.b.vis + '/' + I.b.vis + ' n=' + d.n + ' max=' + d.max + ' box=' + JSON.stringify(A.b.box));
        }
        await ctx.close();
    }
    // ---- ផ្លូវ iOS ដាច់ដោយឡែក ----
    // Chromium មិនអាចផ្គូផ្គង `@supports (-webkit-touch-callout: none)` បានទេ
    // (វាត្រឡប់ false) ➜ ច្បាប់ក្នុងនោះ **មិនដែលត្រូវសាកសោះ** បើមិនចាក់វាដោយដៃ។
    // ផ្លូវ iOS មិនប្រើ `clip-path` ទេ — កាតមានកម្ពស់ពិត ហើយ **រីកចុះមកបំពេញ**
    // កន្លែងរបា។ បើផ្នែកនេះខូច អ្នកប្រើ iPhone ឃើញកាត «លែងធ្លាក់»។
    {
        const cssSrc = fs.readFileSync(path.join(ROOT, 'ZoeW', 'style.css'), 'utf8');
        const at = cssSrc.indexOf('@supports (-webkit-touch-callout: none) {');
        const ctx2 = await browser.newContext({ viewport: { width: 412, height: 780 } });
        const page2 = await ctx2.newPage();
        await page2.addInitScript(pinPanelFixtureClock, FIXTURE_NOW);
        page2.on('dialog', (d) => d.accept());
        await page2.route('**', (r) => {
            const u = r.request().url();
            if (u.indexOf('/license-verify.js') !== -1) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
            if (u.startsWith('http://127.0.0.1:' + port)) return r.continue();
            return r.abort();
        });
        await page2.addInitScript(`window.localStorage.setItem('zoew_firebase_config', ${JSON.stringify(JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }))});`);
        await page2.addInitScript('(' + BOOT.toString() + ')(' + JSON.stringify(seedBig(120)) + ');');
        await page2.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page2.waitForFunction(() => document.querySelectorAll('#historyTableBody tr').length > 5, null, { timeout: 30000 });
        await page2.waitForTimeout(250);

        ok('iOS: ZoeW/src/styles/*.css មានប្លុក @supports (-webkit-touch-callout: none)', at !== -1);
        if (at !== -1) {
            let depth = 0, start = cssSrc.indexOf('{', at), end = start;
            for (let k = start; k < cssSrc.length; k++) {
                if (cssSrc[k] === '{') depth++;
                else if (cssSrc[k] === '}') { depth--; if (!depth) { end = k; break; } }
            }
            await page2.addStyleTag({ content: cssSrc.slice(start + 1, end) });
            await page2.evaluate(dropAndroidOnlyCss);
            await page2.waitForTimeout(200);
            const r2 = await page2.evaluate(async () => {
                const wait = (ms) => new Promise((x) => setTimeout(x, ms));
                const main = document.getElementById('dataMainSection');
                const table = document.getElementById('tableResponsive');
                document.getElementById('dataSideSection').classList.add('collapsed');
                window.syncHistoryExpandedLock();
                await wait(150);
                document.body.classList.remove('chrome-hidden');
                await wait(120);
                const shown = { cardH: Math.round(main.getBoundingClientRect().height),
                                cardBottom: Math.round(main.getBoundingClientRect().bottom),
                                tableBottom: Math.round(table.getBoundingClientRect().bottom),
                                barTop: Math.round(document.getElementById('pageTabBar').getBoundingClientRect().top),
                                clip: getComputedStyle(main).clipPath };
                document.body.classList.add('chrome-hidden');
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const hidden = { cardH: Math.round(main.getBoundingClientRect().height),
                                 cardBottom: Math.round(main.getBoundingClientRect().bottom),
                                 tableBottom: Math.round(table.getBoundingClientRect().bottom) };
                document.body.classList.remove('chrome-hidden');
                return { shown, hidden, viewportH: window.innerHeight };
            });
            ok('iOS: មិនប្រើ clip-path (Safari មិនអាចពឹងលើវាបាន)',
                r2.shown.clip === 'none', r2.shown.clip);
            ok('iOS: គែមក្រោមកាតឈរខាងលើរបា Tab ពេលរបាឲ្យឃើញ',
                r2.shown.cardBottom <= r2.shown.barTop + 1, r2.shown);
            ok('iOS: លាក់របា ➜ កាត **រីកចុះពិត** មកបំពេញកន្លែងរបា (ក្នុង ២ ស៊ុម)',
                r2.hidden.cardH - r2.shown.cardH >= 20, 'delta=' + (r2.hidden.cardH - r2.shown.cardH) + 'px');
            ok('iOS: លាក់របា ➜ គែមក្រោមកាតចុះជិតបាតអេក្រង់ (គ្មានចន្លោះទទេ)',
                r2.viewportH - r2.hidden.cardBottom >= 0 && r2.viewportH - r2.hidden.cardBottom <= 16,
                { bottom: r2.hidden.cardBottom, viewportH: r2.viewportH });
            for (const safeArea of [0, 34]) {
                const padding = await page2.addStyleTag({ content: 'html, body { min-height: calc(100dvh + ' + safeArea + 'px); }' });
                await page2.evaluate(() => {
                    window.measureAppChromeSize();
                    window.setPhoneSearchPulledUp(true);
                    window.showAppChrome();
                    const field = document.getElementById('searchPhoneInput');
                    field.value = '09';
                    field.focus();
                });
                await page2.waitForTimeout(400);
                const afterModal = await page2.evaluate(async () => {
                    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
                    const main = document.getElementById('dataMainSection');
                    const pages = document.getElementById('appPages');
                    const shownBottom = main.getBoundingClientRect().bottom;
                    window.hideAppChrome();
                    window.openViewListModal(window.dataState.scanHistory[0].id);
                    document.getElementById('searchPhoneInput').blur();
                    await wait(200);
                    const modalOpened = window.uiState.isModalOpen;
                    window.dismissModal('viewListModal');
                    await wait(400);
                    return { modalOpened, search: window.uiState.dataPanelSearchFocus,
                        hidden: document.body.classList.contains('chrome-hidden'),
                        bottom: main.getBoundingClientRect().bottom, shownBottom,
                        gap: window.innerHeight - main.getBoundingClientRect().bottom,
                        padding: getComputedStyle(pages).paddingBottom };
                });
                ok('iOS: ស្វែងរក ➜ បើកកញ្ចប់ ➜ keyboard បិទ ➜ របាលាក់ · safe-area ' + safeArea,
                    afterModal.modalOpened && afterModal.search && afterModal.hidden, JSON.stringify(afterModal));
                ok('iOS: ស្វែងរកនៅបើក · របាលាក់ ➜ ប្រវត្តិដល់បាត · safe-area ' + safeArea,
                    afterModal.gap >= 0 && afterModal.gap <= 16 && afterModal.bottom > afterModal.shownBottom + 20,
                    JSON.stringify(afterModal));
                await padding.evaluate((el) => el.remove());
            }
        }
        await ctx2.close();
    }

    // ---- iOS standalone បង្វិលបញ្ឈរ ➜ ផ្តេក (ម្ចាស់គម្រោង ៖ iPhone 16 PWA ផ្តេក «មិនអាចមើលឃើញ list សោះ») ----
    // `--page-extension` = កម្ពស់ body (100dvh + safe-area បាត) − innerHeight ហើយ `--chrome-bottom` = របា Tab + វា។ WebKit អាចប្តូរ
    // innerHeight ពេល `resize` ខណៈ 100dvh នៅតម្លៃបញ្ឈរ ហើយប្តូរ dvh តែក្រោយ (គ្មាន `resize` ថ្មី) ➜ ការវាស់កណ្តាលបង្វិល
    // (body ៨៨៦ − innerHeight ៣៩៣ = ៤៩៣) នៅជាប់ ➜ `.page-main` = 100dvh − navbar − ៥៥៩ − ១៦ < ០ ➜ កាតនៅសល់តែ padding (~២២px) ·
    // ក្បាលកាតហៀរចេញ · ចន្លោះទទេ ៥៦៧px ក្រោម · គ្មានជួរ។ ក្លែង ៖ safe-area ពិតតាម CDP (env) + body ចាក់សោកម្ពស់បញ្ឈរពេលបង្វិល
    // ហើយដោះសោក្រោយ (dvh មកយឺត · គ្មាន `resize`)។ ច្បាប់ ៖ ការវាស់តាមទំហំ body ពិត ➜ កាតបញ្ជីដល់បាត (ក្រោមគ្រាប់កញ្ចក់ Tab ·
    // កម្ពស់ដូចគ្នាពេលរបាបង្ហាញ និងលាក់ ➜ លាក់/បង្ហាញរបាមិនប្តូរ layout) · ជួរឃើញ · រមូរតារាងដល់ចុង ➜ ជួរចុងក្រោយឈប់លើគ្រាប់ Tab ≥ ៤px ·
    // កាត = innerHeight − navbar − ៨ − max(៨, safe-area បាត) (ដូចពេលពន្លាដោយដងអូស) ➜ រមូរ `#appPages` ដល់កាតបាន snap ក្រោម navbar ៨px (ប្រអប់ស្វែងរកមិនលេចសល់) ·
    // បាតកាតនៅលើតំបន់ safe-area បាត (ជ្រុងកាតមិនលិចក្នុងជ្រុងមូលអេក្រង់ · scrollbar មិនត្រូវ iOS រុញឡើង) · padding តារាងស្មើគ្រាប់ Tab ពេលរបាបង្ហាញ · ០ ពេលលាក់ (ជួរចុងក្រោយដល់បាតកាត គ្មានចន្លោះទទេ)។
    // iPhone SE (គ្មាន safe-area បាត) ៖ safe-area លើមកក្រោយ `resize` ប្តូរតែ padding navbar ➜ body · content-box navbar មិនប្តូរ ➜
    // `--chrome-top` ត្រូវតាម border-box navbar។ ជួរ «បង្ហាញរបា» ផ្តេក ≥ ១ (ជួរទី ២ នៅឆ្ងាយពីបាតតារាងត្រឹម ~១.៥px · អាស្រ័យពុម្ពអក្សរ)។
    {
        const SAFE = { portrait: { top: 59, left: 0, right: 0, bottom: 34 }, landscape: { top: 0, left: 59, right: 59, bottom: 21 } };
        const cssIOS = fs.readFileSync(path.join(ROOT, 'ZoeW', 'style.css'), 'utf8');
        const atIOS = cssIOS.indexOf('@supports (-webkit-touch-callout: none) {');
        let iosBlock = '';
        if (atIOS !== -1) {
            let depth = 0, start = cssIOS.indexOf('{', atIOS), end = start;
            for (let k = start; k < cssIOS.length; k++) {
                if (cssIOS[k] === '{') depth++;
                else if (cssIOS[k] === '}') { depth--; if (!depth) { end = k; break; } }
            }
            iosBlock = cssIOS.slice(start + 1, end);
        }
        const listGeometry = (page) => page.evaluate(async () => {
            const wait = (ms) => new Promise((r) => setTimeout(r, ms));
            const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const px = (n) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)) || 0;
            const main = document.getElementById('dataMainSection');
            const table = document.getElementById('tableResponsive');
            const pages = document.getElementById('appPages');
            const bar = document.getElementById('pageTabBar');
            const rows = () => {
                const t = table.getBoundingClientRect(), head = table.querySelector('thead');
                const top = head ? head.getBoundingClientRect().bottom : t.top;
                const bottom = Math.min(t.bottom, window.uiState.chromeHidden ? innerHeight : bar.getBoundingClientRect().top);
                return [...document.querySelectorAll('#historyTableBody tr')].filter((tr) => {
                    const b = tr.getBoundingClientRect(), c = (b.top + b.bottom) / 2;
                    return b.height > 0 && c > top && c < bottom;
                }).length;
            };
            const geo = () => {
                const m = main.getBoundingClientRect(), b = bar.getBoundingClientRect();
                return { mainH: Math.round(m.height), mainTop: Math.round(m.top), mainBottom: Math.round(m.bottom), barTop: Math.round(b.top), rows: rows(),
                    chromeTop: px('--chrome-top'), chromeBottom: px('--chrome-bottom'), ext: px('--page-extension'),
                    tablePad: Math.round(parseFloat(getComputedStyle(table).paddingBottom) || 0), scrollMax: Math.round(table.scrollHeight - table.clientHeight) };
            };
            const probe = document.createElement('div');
            probe.style.cssText = 'position:fixed;bottom:0;width:1px;height:env(safe-area-inset-bottom, 0px);visibility:hidden;pointer-events:none';
            document.body.appendChild(probe);
            const safeBottom = probe.getBoundingClientRect().height;
            probe.remove();
            const base = { vh: innerHeight, body: Math.round(document.body.getBoundingClientRect().height),
                ios: document.documentElement.classList.contains('ios-standalone'), safeBottom, tabbarH: bar.offsetHeight,
                navH: document.querySelector('.app-navbar').offsetHeight, total: document.querySelectorAll('#historyTableBody tr').length };
            window.showAppChrome();
            pages.scrollTo({ top: main.offsetTop - parseFloat(getComputedStyle(pages).scrollPaddingTop), behavior: 'instant' });
            await frames(); await wait(250);
            const shown = geo();
            const lastRow = () => {
                const all = document.querySelectorAll('#historyTableBody tr');
                return all.length ? all[all.length - 1].getBoundingClientRect() : null;
            };
            const toEnd = async () => {
                let prev = '', still = 0;
                for (let k = 0; k < 30 && still < 2; k++) {
                    table.scrollTop = table.scrollHeight;
                    await frames(); await wait(120);
                    const sig = table.scrollHeight + ':' + document.querySelectorAll('#historyTableBody tr').length + ':' + Math.round(table.scrollTop);
                    still = sig === prev ? still + 1 : 0;
                    prev = sig;
                }
            };
            const scrollBefore = table.scrollTop;
            await toEnd();
            const last = lastRow();
            const pillTop = bar.getBoundingClientRect().top + (parseFloat(getComputedStyle(bar, '::before').top) || 0);
            shown.endGap = last ? Math.round(Math.min(pillTop, table.getBoundingClientRect().bottom) - last.bottom) : -999;
            table.scrollTop = scrollBefore;
            await frames(); await wait(100);
            shown.scrollMax = Math.round(table.scrollHeight - table.clientHeight);
            window.hideAppChrome();
            await frames(); await wait(350);
            const hidden = geo();
            await toEnd();
            const lastHidden = lastRow();
            hidden.endGap = lastHidden ? Math.round(table.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(table).borderBottomWidth) || 0) - lastHidden.bottom) : -999;
            table.scrollTop = scrollBefore;
            await frames(); await wait(100);
            window.showAppChrome();
            pages.scrollTop = 0;
            await frames(); await wait(300);
            return Object.assign(base, { shown, hidden });
        });
        const PORTRAIT = { width: 393, height: 852, safe: SAFE.portrait }, LANDSCAPE = { width: 852, height: 393, safe: SAFE.landscape };
        const rotate = async (ios, stale, from, to) => {
            const ctx = await browser.newContext({ viewport: { width: from.width, height: from.height }, hasTouch: true, isMobile: true });
            const page = await ctx.newPage();
            await page.addInitScript(pinPanelFixtureClock, FIXTURE_NOW);
            const errors = [];
            page.on('dialog', (d) => d.accept());
            page.on('pageerror', (e) => errors.push(e.message));
            await page.route('**', (r) => {
                const u = r.request().url();
                if (u.indexOf('/license-verify.js') !== -1) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
                if (u.startsWith('http://127.0.0.1:' + port)) return r.continue();
                return r.abort();
            });
            const cdp = await ctx.newCDPSession(page);
            const safe = async (insets) => (ios ? cdp.send('Emulation.setSafeAreaInsetsOverride', { insets }).then(() => true, () => false) : true);
            if (ios) {
                await page.addInitScript(() => {
                    Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
                    const supports = CSS.supports.bind(CSS);
                    CSS.supports = (a, b) => (a === '-webkit-touch-callout' && b === 'none') || (b === undefined ? supports(a) : supports(a, b));
                });
            }
            const safeSet = await safe(from.safe);
            await page.addInitScript(`window.localStorage.setItem('zoew_firebase_config', ${JSON.stringify(JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }))});`);
            await page.addInitScript('(' + BOOT.toString() + ')(' + JSON.stringify(seedBig(60)) + ');');
            await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
            await page.waitForFunction(() => document.querySelectorAll('#historyTableBody tr').length > 5, null, { timeout: 30000 });
            await page.waitForTimeout(250);
            if (ios) {
                await page.addStyleTag({ content: iosBlock });
                await page.evaluate(dropAndroidOnlyCss);
            }
            await page.addStyleTag({ content: '.toast-container { display: none !important; }' });
            await page.waitForTimeout(200);
            const portrait = await listGeometry(page);
            let pin = null;
            if (stale === true) {
                const old = await page.evaluate(() => Math.round(document.body.getBoundingClientRect().height));
                pin = await page.addStyleTag({ content: 'html, body { min-height: ' + old + 'px !important; }' });
            }
            const insetsLate = stale === 'insets';
            let safeLand = insetsLate ? true : await safe(to.safe);
            await page.setViewportSize({ width: to.width, height: to.height });
            await page.waitForTimeout(500);
            const mid = await page.evaluate(() => ['--page-extension', '--chrome-top'].map((n) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)) || 0));
            const midExt = mid[0], midTop = mid[1];
            if (pin) await pin.evaluate((el) => el.remove());
            if (insetsLate) safeLand = await safe(to.safe);
            await page.waitForTimeout(400);
            const land = await listGeometry(page);
            await ctx.close();
            return { safeSet: safeSet && safeLand, portrait, midExt, midTop, land, errors };
        };
        const staleIOS = await rotate(true, true, PORTRAIT, LANDSCAPE);
        const staleBack = await rotate(true, true, LANDSCAPE, PORTRAIT);
        const plainIOS = await rotate(true, false, PORTRAIT, LANDSCAPE);
        const android = await rotate(false, false, PORTRAIT, LANDSCAPE);
        const SE_PORTRAIT = { width: 375, height: 667, safe: { top: 20, left: 0, right: 0, bottom: 0 } };
        const SE_LANDSCAPE = { width: 667, height: 375, safe: { top: 0, left: 0, right: 0, bottom: 0 } };
        const insetsSE = await rotate(true, 'insets', SE_PORTRAIT, SE_LANDSCAPE);
        const fits = (g) => {
            const ext = g.body - g.vh;
            const foot = Math.max(8, g.safeBottom);
            const shownWant = g.vh - g.shown.chromeTop - 8 - foot;
            const hiddenWant = g.vh - g.hidden.chromeTop - 8 - foot;
            return Math.abs(g.shown.ext - ext) <= 1 && Math.abs(g.shown.chromeBottom - (g.tabbarH + ext)) <= 1 &&
                Math.abs(g.shown.mainH - shownWant) <= 1 && Math.abs(g.hidden.mainH - hiddenWant) <= 1 && g.shown.mainH >= 150 &&
                g.shown.mainBottom > g.shown.barTop + 8 && g.shown.mainBottom <= g.vh - foot + 1 && g.hidden.mainBottom <= g.vh - foot + 1 &&
                g.shown.tablePad > 0 && g.hidden.tablePad === 0 && Math.abs(g.shown.scrollMax - g.hidden.scrollMax - g.shown.tablePad) <= 1 &&
                g.hidden.endGap >= -1 && g.hidden.endGap <= 2 &&
                Math.abs(g.hidden.mainH - g.shown.mainH) <= 1 && g.shown.endGap >= 4 && Math.abs(g.shown.mainTop - (g.shown.chromeTop + 8)) <= 1 &&
                Math.abs(g.shown.chromeTop - g.navH) <= 1 && g.shown.rows >= 1 && g.hidden.rows >= 2;
        };
        const brief = (r) => JSON.stringify({ safe: r.safeSet, midExt: r.midExt, vh: r.land.vh, body: r.land.body, tabbarH: r.land.tabbarH, safeBottom: r.land.safeBottom,
            total: r.land.total, shown: r.land.shown, hidden: r.land.hidden, errors: r.errors });
        ok('iOS ផ្តេក (iPhone 16 PWA) ៖ ជាន់អប្បបរមា ៖ html.ios-standalone · safe-area env បាតពិត (វាស់ `env()` ផ្ទាល់ ៖ បញ្ឈរ ' + SAFE.portrait.bottom +
            ' · ផ្តេក ' + SAFE.landscape.bottom + ') · ជួរប្រវត្តិ ≥ ៤០ · គ្មាន pageerror',
            [staleIOS, plainIOS].every((r) => r.safeSet && r.land.ios && r.portrait.ios && r.land.safeBottom === SAFE.landscape.bottom &&
                r.portrait.safeBottom === SAFE.portrait.bottom && r.land.total >= 40 && r.land.vh === 393 && r.errors.length === 0) &&
                staleBack.safeSet && staleBack.land.ios && staleBack.land.safeBottom === SAFE.portrait.bottom && staleBack.land.vh === 852 &&
                staleBack.land.total >= 40 && staleBack.errors.length === 0,
            brief(staleIOS) + ' · ' + brief(plainIOS) + ' · ' + brief(staleBack));
        ok('iOS ផ្តេក ៖ ជាន់អប្បបរមា ៖ សេណារីយ៉ូចូលស្ថានភាពខូចពិត (dvh យឺតជាង `resize` ➜ ការវាស់កណ្តាលបង្វិល `--page-extension` ≥ ៣០០ · ត្រឡប់បញ្ឈរ ០ · បង្វិលធម្មតា ≤ ៤០)',
            staleIOS.midExt >= 300 && staleBack.midExt === 0 && plainIOS.midExt <= 40,
            'stale=' + staleIOS.midExt + ' back=' + staleBack.midExt + ' plain=' + plainIOS.midExt);
        ok('⛔ iOS ផ្តេក ៖ dvh ប្តូរក្រោយ `resize` ➜ `--page-extension` · `--chrome-bottom` វាស់ឡើងវិញតាម body ពិត · កាតបញ្ជីឈប់លើបន្ទាត់ Home ក្រោមគ្រាប់ Tab (កម្ពស់ដូចគ្នា · padding តារាង ០ ពេលរបាលាក់ ➜ ជួរចុងក្រោយដល់បាតកាត) · ជួរប្រវត្តិឃើញ',
            fits(staleIOS.land), brief(staleIOS));
        ok('⛔ iOS ផ្តេក ➜ បញ្ឈរ ៖ dvh ប្តូរក្រោយ `resize` ➜ extension ៣៤ វាស់ឡើងវិញ · កាតបញ្ជីឈប់លើបន្ទាត់ Home ក្រោមគ្រាប់ Tab · កម្ពស់ដូចបើកបញ្ឈរធម្មតា',
            fits(staleBack.land) && Math.abs(staleBack.land.shown.mainH - plainIOS.portrait.shown.mainH) <= 1, brief(staleBack));
        ok('ទិសផ្ទុយ ៖ iOS បង្វិលធម្មតា (dvh ទាន់ `resize`) ➜ កាតបញ្ជី · ជួរប្រវត្តិដូចគ្នា ៖ extension បញ្ឈរ ៣៤ · ផ្តេក ២១',
            fits(plainIOS.land) && fits(plainIOS.portrait) && plainIOS.land.body - plainIOS.land.vh === 21 && plainIOS.portrait.body - plainIOS.portrait.vh === 34, brief(plainIOS) + ' · បញ្ឈរ ' + JSON.stringify(plainIOS.portrait));
        ok('iOS ផ្តេក (iPhone SE PWA) ៖ ជាន់អប្បបរមា ៖ safe-area លើ (២០) មកក្រោយ `resize` ➜ ការវាស់កណ្តាលបង្វិល `--chrome-top` ធំជាង navbar ផ្តេក ≥ ១៥ · body មិនប្តូរ',
            insetsSE.safeSet && insetsSE.land.ios && insetsSE.land.vh === 375 && insetsSE.land.body === 375 && insetsSE.midTop >= insetsSE.land.navH + 15 &&
                insetsSE.land.total >= 40 && insetsSE.errors.length === 0, 'midTop=' + insetsSE.midTop + ' · ' + brief(insetsSE));
        ok('⛔ iOS ផ្តេក ៖ safe-area ប្តូរក្រោយ `resize` (padding navbar · របា Tab ប្តូរ ទំហំ content មិនប្តូរ) ➜ `--chrome-top` = កម្ពស់ navbar ពិត · កាតបញ្ជីពេញកន្លែង',
            fits(insetsSE.land), brief(insetsSE));
        ok('ទិសផ្ទុយ ៖ Android ផ្តេក (គ្មាន ios-standalone) ៖ extension ០ · `--chrome-bottom` = របា Tab · កាតបញ្ជី 100dvh − navbar − ១៦ · ជួរប្រវត្តិឃើញ',
            !android.land.ios && android.land.body === android.land.vh && android.land.shown.ext === 0 && android.land.shown.chromeBottom === android.land.tabbarH &&
                Math.abs(android.land.shown.mainH - (android.land.vh - android.land.shown.chromeTop - 16)) <= 1 &&
                android.land.shown.rows >= 2 && android.land.hidden.rows >= 2 && android.errors.length === 0, brief(android));
    }

    server.close(); await browser.close();
    let bad = 0;
    results.forEach(([n, c, d]) => { if (!c) bad++; console.log((c ? '  ok    ' : '  FAIL  ') + n + (c ? '' : '   [' + d + ']')); });
    console.log(bad ? '\n❌ ធ្លាក់ ' + bad : '\n✅ ជោគជ័យ ' + results.length + '/' + results.length);
    process.exit(bad ? 1 : 0);
})();
