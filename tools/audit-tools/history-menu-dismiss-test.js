// សាកកូដ App ពិតក្នុង Chromium៖ ម៉ឺនុយប្រវត្តិត្រូវបិទពេលចាប់ផ្តើមអូសខាងក្រៅ។
const fs = require('fs'), http = require('http'), path = require('path');
const ROOT = process.env.HISTORYMENU_APP_DIR || path.join(__dirname, '../..');
for (const file of ['index.html', 'app.js', 'style.css']) {
    if (!fs.existsSync(path.join(ROOT, 'ZoeW', file))) {
        console.error('FAIL — បាត់ឯកសារ App: ' + file);
        process.exit(1);
    }
}
let chromium;
try { chromium = require('playwright-core').chromium; } catch (e) { console.log('SKIP — ត្រូវការ playwright-core'); process.exit(0); }
const CHROME = process.env.HISTORYMENU_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

// ⛔ ថ្ងៃដែល seed ត្រូវគណនាតាម **ប្រតិទិនកម្ពុជា** ដូច App (កំណែ 2.20.5)។
// មុននេះវាប្រើប្រតិទិន **ឧបករណ៍** ➜ ក្នុងបង្អួច ៧ ម៉ោងរៀងរាល់យប់
// (00:00–07:00 ម៉ោងកម្ពុជា = 17:00–23:59 UTC) runner ដែលកំណត់ជា UTC
// នៅថ្ងៃមុន ខណៈ App នៅថ្ងៃបន្ទាប់ ➜ ជួរដេកដែល seed មិនត្រូវនឹងតម្រង
// «ថ្ងៃនេះ» ➜ គ្មានជួរដេកបង្ហាញ ➜ waitForFunction timeout។
const APP_ZONE = 'Asia/Phnom_Penh';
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
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };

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

const BOOT = function (seed, iosGate) {
    if (iosGate) {
        try { Object.defineProperty(window.navigator, 'standalone', { configurable: true, value: true }); } catch (e) {}
        try {
            const nativeSupports = window.CSS.supports.bind(window.CSS);
            Object.defineProperty(window.CSS, 'supports', {
                configurable: true,
                value: (property, value) => (property === '-webkit-touch-callout' && value === 'none') ? true : nativeSupports(property, value)
            });
        } catch (e) {}
    }
    const store = JSON.parse(JSON.stringify(seed));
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
    function fire(p) { listeners.filter((l) => l.path === p).forEach((l) => { try { l.cb(snapOf(p)); } catch (e) {} }); }
    function fireAll() { [...new Set(listeners.map((l) => l.path))].forEach(fire); }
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
        increment: (n) => ({ __inc: n }),
        runTransaction: (r, fn) => { const c = getPath(r.path); const n = fn(c === null ? null : JSON.parse(JSON.stringify(c))); if (n === undefined) return Promise.resolve({ committed: false, snapshot: snapOf(r.path) }); setPath(r.path, n); fireAll(); return Promise.resolve({ committed: true, snapshot: snapOf(r.path) }); }
    };
    window.dispatchEvent(new Event('firebasesdkready'));
};

function seedBig(n) {
    const t = new Date();
    const d = zoneDateKey(Date.now(), 0);
    const now = Date.now();
    const hist = {};
    let cod = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
        const id = 'id_' + (now - i * 1000) + '_' + i;
        const bcs = [];
        const per = (i % 3) + 1;
        for (let k = 0; k < per; k++) {
            bcs.push({ code: 'PF' + i + '_' + k, time: '10:00', cod: 5, dod: 0, locker: 'A' + (i % 40), isClosed: (i % 4 === 0), isDeducted: false, isFromDeletion: false, createdAt: now - i * 1000 });
            cod += 5; cnt++;
        }
        hist[id] = { id, phone: '09' + String(60000000 + i).slice(0, 8), scanDate: d, createdAt: now - i * 1000, cod: 5 * per, dod: 0, price: 5 * per, count: per, barcode: bcs[0].code, time: '10:00', isClosed: (i % 4 === 0), barcodes: bcs };
        if (hist[id].isClosed) hist[id].closedAt = now - i * 1000;
    }
    return {
        user_roles: { 'admin-uid': 'admin' },
        zoew_scan_history_cod_dod: hist, zoew_recently_deleted_cod_dod: {},
        zoew_daily_revenue_cod_dod: { [d]: { codDollar: cod, dodDollar: 0, totalCount: cnt } },
        zoew_monthly_revenue_cod_dod: {}, zoew_daily_pickup_cod_dod: {}, zoew_scanner_lookup: {},
        zoew_barcode_registry: {}, zoew_settings: { exchange_rate: 4100 }
    };
}

async function settle(page) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function checkMenuAnimation(page) {
    for (const [kind, selector] of [['header', '.header-more-btn'], ['row', '#historyTableBody .more-btn']]) {
        const close = async () => {
            await page.evaluate(() => closeGlobalMoreMenu());
            await settle(page);
        };
        await close();
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        const entry = await page.evaluate(async selector => {
            const menu = document.getElementById('globalMoreMenu');
            document.querySelector(selector).click();
            const animations = menu.getAnimations();
            const style = getComputedStyle(menu);
            const start = {
                opacity: Number(style.opacity), transform: style.transform,
                animations: animations.map(animation => ({
                    duration: animation.effect.getTiming().duration,
                    ownTarget: animation.effect.target === menu,
                    keyframes: animation.effect.getKeyframes()
                }))
            };
            await Promise.allSettled(animations.map(animation => animation.finished));
            const finalStyle = getComputedStyle(menu);
            const rect = menu.getBoundingClientRect();
            return {
                start, end: {
                    opacity: Number(finalStyle.opacity), transform: finalStyle.transform,
                    open: menu.classList.contains('show'), animations: menu.getAnimations().length,
                    inViewport: rect.left >= 9 && rect.right <= innerWidth - 9
                        && rect.top >= 9 && rect.bottom <= innerHeight - 9,
                    unscaled: Math.abs(rect.width - menu.offsetWidth) < 1
                        && Math.abs(rect.height - menu.offsetHeight) < 1
                }
            };
        }, selector);
        const own = entry.start.animations.filter(animation => animation.ownTarget);
        check(own.length === 1 && own[0].duration >= 100 && own[0].duration <= 220,
            kind + ': ម៉ឺនុយមានចលនាបើកខ្លីតាម browser ពិត', JSON.stringify(entry.start));
        check(own.length === 1 && own[0].keyframes.some(frame => Number(frame.opacity) < 1 && frame.transform && frame.transform !== 'none')
            && entry.start.opacity < 1 && entry.start.transform !== 'none',
            kind + ': ចលនាបើកប្តូរភាពច្បាស់ និង transform ពិត', JSON.stringify(entry.start));
        check(entry.end.open && entry.end.opacity === 1 && entry.end.transform === 'none' && entry.end.animations === 0,
            kind + ': ចលនាចប់ដោយស្វ័យប្រវត្តិ ហើយម៉ឺនុយច្បាស់ពេញ', JSON.stringify(entry.end));
        check(entry.end.inViewport && entry.end.unscaled,
            kind + ': ចលនាមិនប្តូរទំហំ ឬធ្វើឲ្យម៉ឺនុយចេញក្រៅអេក្រង់', JSON.stringify(entry.end));

        await close();
        const interrupted = await page.evaluate(selector => {
            const menu = document.getElementById('globalMoreMenu');
            document.querySelector(selector).click();
            const reopening = menu.getAnimations().some(animation => animation.effect.target === menu);
            document.getElementById('dataMainSection').dispatchEvent(new PointerEvent('pointerdown', {
                bubbles: true, pointerType: 'touch', pointerId: 81
            }));
            return {
                reopening, open: menu.classList.contains('show'),
                display: getComputedStyle(menu).display, animations: menu.getAnimations().length
            };
        }, selector);
        check(interrupted.reopening, kind + ': បិទហើយបើកម្ដងទៀត ➜ ចលនាចាប់ផ្តើមឡើងវិញ');
        check(!interrupted.open && interrupted.display === 'none' && interrupted.animations === 0,
            kind + ': ចាប់អូសក្រៅពេលចលនាកំពុងរត់ ➜ បិទភ្លាមគ្មានចាំ animation', JSON.stringify(interrupted));

        await close();
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const reduced = await page.evaluate(selector => {
            const menu = document.getElementById('globalMoreMenu');
            document.querySelector(selector).click();
            const style = getComputedStyle(menu);
            return {
                open: menu.classList.contains('show'), animation: style.animationName,
                animations: menu.getAnimations().length, opacity: Number(style.opacity), transform: style.transform
            };
        }, selector);
        check(reduced.open && reduced.animation === 'none' && reduced.animations === 0
            && reduced.opacity === 1 && reduced.transform === 'none',
            kind + ': Reduce Motion ➜ បើកភ្លាមដោយគ្មានចលនា', JSON.stringify(reduced));
        await close();
        await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
}

// ⛔ របាយការណ៍ម្ចាស់គម្រោង (iPhone · រូប ៖ ម៉ឺនុយ ⋮ ជួរ និង … ក្បាលប្រអប់ «លោតខុសទីតាំង» ពេលកំពុងស្វែងរកលេខទូរស័ព្ទ) ៖
//    ប្រអប់ស្វែងរកទាញឡើង ➜ ចុច ⋮ ➜ ប្រអប់បាត់ focus ➜ ម៉ឺនុយបើកនៅប៊ូតុង ➜ 150ms ក្រោយ កាតរអិលចុះ (glide · គ្មាន scroll) ➜
//    ប៊ូតុងចុះ ~290px តែម៉ឺនុយ (position: fixed) នៅទីតាំងចាស់ ➜ ម៉ឺនុយត្រូវរំកិលតាមប៊ូតុងរាល់ស៊ុម ហើយចប់នៅជាប់ប៊ូតុង
async function checkMenuFollowsSearchPullDown(browser, origin, iosGate) {
    const mode = iosGate ? 'iOS Home Screen' : 'ទូរស័ព្ទ (មិនមែន iOS)';
    console.log('\n=== ' + mode + ' — ម៉ឺនុយតាមប៊ូតុងពេលប្រអប់ស្វែងរកទាញចុះ ===');
    const buttons = [['row', '#historyTableBody .more-btn', false], ['header', '.header-more-btn', false]];
    if (iosGate) buttons.push(['row · WebKit re-snap', '#historyTableBody .more-btn', true], ['header · WebKit re-snap', '.header-more-btn', true]);
    for (const [kind, selector, resnap] of buttons) {
        const context = await browser.newContext({ viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**', route => {
            const url = route.request().url();
            if (url.includes('/license-verify.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
            return url.startsWith(origin) ? route.continue() : route.abort();
        });
        await page.addInitScript(() => localStorage.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' })));
        await page.addInitScript('(' + BOOT.toString() + ')(' + JSON.stringify(seedBig(20)) + ',' + iosGate + ');');
        await page.goto(origin, { waitUntil: 'load' });
        await page.waitForFunction(() => document.querySelectorAll('#historyTableBody tr').length > 5);
        await page.waitForFunction(() => !document.body.classList.contains('app-locked'));
        await settle(page);
        const gate = await page.evaluate(() => document.documentElement.classList.contains('ios-standalone'));
        check(gate === iosGate, kind + ': លក្ខខណ្ឌ ៖ ' + mode, 'ios-standalone=' + gate);
        await page.locator('#searchPhoneInput').tap();
        await page.waitForFunction(() => window.uiState.dataPanelSearchFocus === true);
        await page.waitForTimeout(800);
        // WebKit re-snap ក្រោយ layout ៖ ទំព័រត្រូវរុញ ហើយ App ទាញវាមកវិញ (`setElementScrollTop(pages, 0)`) ➜ `scroll` លើ #appPages គ្មាន input
        //    អេក្រង់មិនប្តូរកម្ពស់ (ម៉ាស៊ីនស្កេន Bluetooth ➜ គ្មាន keyboard លើអេក្រង់) ➜ មុនការកែ ម៉ឺនុយបិទ ~170ms ក្រោយបើក។
        if (resnap) await page.evaluate(() => {
            const pages = document.getElementById('appPages');
            const side = document.getElementById('dataSideSection');
            window.__resnaps = 0;
            pages.addEventListener('scroll', () => { window.__resnaps++; });
            new MutationObserver(() => {
                if (side.classList.contains('search-focus') || window.__resnapped) return;
                window.__resnapped = true;
                pages.scrollTop = 300;
                requestAnimationFrame(() => { pages.scrollTop = 0; window.__resnapEnd = performance.now(); });
            }).observe(side, { attributes: true, attributeFilter: ['class'] });
        });
        const before = await page.locator(selector).first().boundingBox();
        await page.evaluate(selector => {
            const btn = document.querySelector(selector);
            const menu = document.getElementById('globalMoreMenu');
            const samples = [];
            const pages = document.getElementById('appPages');
            window.__menuFollow = samples;
            const t0 = performance.now();
            const sample = () => {
                const b = btn.getBoundingClientRect();
                const r = menu.getBoundingClientRect();
                const open = menu.classList.contains('show');
                const below = Math.abs(r.top - (b.bottom + 4));
                const above = Math.abs(r.bottom - (b.top - 4));
                samples.push({ t: Math.round(performance.now() - t0), open, btnTop: Math.round(b.top), menuTop: Math.round(r.top), off: Math.round(Math.min(below, above)),
                    pushed: pages.scrollTop !== 0 || performance.now() - window.__resnapEnd < 60 });
                if (performance.now() - t0 < 1400) requestAnimationFrame(() => setTimeout(sample, 0));
            };
            requestAnimationFrame(() => setTimeout(sample, 0));
        }, selector);
        await page.touchscreen.tap(before.x + before.width / 2, before.y + before.height / 2);
        await page.waitForTimeout(1500);
        const samples = await page.evaluate(() => window.__menuFollow);
        const open = samples.filter(s => s.open);
        const end = samples[samples.length - 1];
        const moved = end.btnTop - Math.round(before.y);
        if (resnap) check(await page.evaluate(() => window.__resnaps) > 0, kind + ': លក្ខខណ្ឌ ៖ ទំព័ររមូរដោយ layout ក្រោយចុច (គ្មាន input)');
        check(!await page.evaluate(() => window.uiState.dataPanelSearchFocus) && moved > 150,
            kind + ': លក្ខខណ្ឌ ៖ ចុចប៊ូតុង ➜ ប្រអប់ស្វែងរកទាញចុះ ហើយប៊ូតុងរំកិលចុះ > 150px', 'moved=' + moved);
        check(end.open && end.off <= 1,
            kind + ': ⛔ កាតរអិលចុះចប់ ➜ ម៉ឺនុយនៅជាប់ប៊ូតុង (ក្រោម ឬលើ 4px) មិននៅទីតាំងចាស់', JSON.stringify(end));
        // ស៊ុមដែលតេស្តនេះខ្លួនឯងរុញទំព័រ 300px (និងស៊ុមបន្ទាប់) មិនមែនជាចលនារបស់កាត ➜ វាស់តែស៊ុមផ្សេង
        const worst = open.filter(s => s.t > 200 && !(resnap && s.pushed)).reduce((m, s) => Math.max(m, s.off), 0);
        if (resnap) check(samples.filter(s => s.pushed).length <= samples.length / 3, kind + ': លក្ខខណ្ឌ ៖ ស៊ុមដែលរុញជាភាគតិច', samples.filter(s => s.pushed).length + '/' + samples.length);
        check(open.length > 10 && worst <= 6,
            kind + ': ម៉ឺនុយរំកិលជាមួយប៊ូតុងរាល់ស៊ុមពេលកាតកំពុងរអិល (គម្លាត ≤ 6px រួមទាំងចលនាបើក 4px)', 'worst=' + worst + ' frames=' + open.length);
        check(errors.length === 0, kind + ': គ្មានកំហុស runtime', JSON.stringify(errors));
        await context.close();
    }
}

// ⛔ A636 · Android WebView ៖ ប្រអប់ស្វែងរកមាន focus (keyboard បើក ➜ innerHeight តូច) ➜ ចុច ⋮ ឬ … ➜ blur ➜ keyboard បិទ ➜ innerHeight កើន
// ➜ `resize` · `settleDocumentScroll()` · browser ទាញ scrollTop របស់ធាតុដែលផ្ទុកប៊ូតុងមកវិញ ➜ មុននេះម៉ឺនុយបិទភ្លាមក្រោយបើក
// (ម្ចាស់គម្រោង ៖ «glitch menu មកបន្តិច … មិនបើក menu ទេ»)។ setViewportSize ជំនួស keyboard (WebView adjustResize ប្តូរ innerHeight)។
async function checkMenuSurvivesKeyboardClose(browser, origin) {
    console.log('\n=== Android WebView — keyboard បិទក្រោយចុចប៊ូតុង ➜ ម៉ឺនុយនៅបើកជាប់ប៊ូតុង ===');
    const cases = [['row', '#historyTableBody .more-btn', false], ['row · បញ្ជីរមូរដល់ចុង', '#historyTableBody .more-btn', true], ['header', '.header-more-btn', false]];
    for (const [kind, selector, scrolled] of cases) {
        const context = await browser.newContext({ viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**', route => {
            const url = route.request().url();
            if (url.includes('/license-verify.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
            return url.startsWith(origin) ? route.continue() : route.abort();
        });
        await page.addInitScript(() => localStorage.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' })));
        await page.addInitScript('(' + BOOT.toString() + ')(' + JSON.stringify(seedBig(40)) + ',false);');
        await page.goto(origin, { waitUntil: 'load' });
        await page.waitForFunction(() => document.querySelectorAll('#historyTableBody tr').length > 5);
        await page.waitForFunction(() => !document.body.classList.contains('app-locked'));
        await settle(page);
        await page.locator('#searchPhoneInput').tap();
        await page.waitForFunction(() => window.uiState.dataPanelSearchFocus === true);
        await page.setViewportSize({ width: 393, height: 420 });
        await page.waitForTimeout(800);
        const scrolledTo = !scrolled ? null : await page.evaluate((selector) => {
            const first = document.querySelector(selector);
            for (let el = first && first.parentElement; el && el !== document.body; el = el.parentElement) {
                if (el.scrollHeight > el.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) {
                    el.scrollTop = el.scrollHeight;
                    el.setAttribute('data-kb-scroller', '1');
                    return true;
                }
            }
            return false;
        }, selector);
        // ការរមូរដាក់ (chrome-autohide លាក់របា ➜ padding តារាងប្តូរ) ត្រូវស្ងប់មុនចុច ➜ មិនមែន momentum ដែលរំកិលប៊ូតុង
        if (scrolled) await page.waitForTimeout(900);
        // នៅចុងបញ្ជី ជួរចុងក្រោយអាចនៅក្រោមក្បាលតារាង (sticky) ➜ រមូរឡើងបន្តិច (មិនលើស 200px ពីចុង) រហូតប៊ូតុងមួយចុចបាន
        //    keyboard បិទ ➜ ប្រអប់ខ្ពស់ឡើង ~340px ➜ scrollTop នៅតែលើសចុងថ្មី ➜ browser នៅតែកាត់ scrollTop (scroll គ្មាន input)
        const nudged = !scrolled ? 0 : await page.evaluate((selector) => {
            const scroller = document.querySelector('[data-kb-scroller]');
            if (!scroller) return -1;
            const hittable = () => Array.from(document.querySelectorAll(selector)).some(b => {
                const r = b.getBoundingClientRect();
                if (!(r.width > 0 && r.top > 60 && r.bottom < window.innerHeight - 20)) return false;
                const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return !!top && b.contains(top);
            });
            const end = scroller.scrollHeight - scroller.clientHeight;
            for (let up = 0; up <= 200; up += 10) {
                scroller.scrollTop = end - up;
                if (hittable()) return up;
            }
            return -1;
        }, selector);
        if (scrolled && nudged > 0) await page.waitForTimeout(900);
        const setup = await page.evaluate(({ selector, scrolled }) => {
            const all = Array.from(document.querySelectorAll(selector));
            const scroller = scrolled ? document.querySelector('[data-kb-scroller]') : null;
            const vh = window.innerHeight;
            // ប៊ូតុងត្រូវមើលឃើញ ហើយគ្មានអ្វីគ្របពីលើ (ឧ. របាខាងក្រោម) ➜ ម្រាមដៃចុចត្រូវប៊ូតុងពិត
            const shown = all.filter(b => {
                const r = b.getBoundingClientRect();
                if (!(r.width > 0 && r.top > 60 && r.bottom < vh - 20)) return false;
                const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return !!top && b.contains(top);
            });
            const btn = scrolled ? shown[shown.length - 1] : shown[0];
            if (!btn) {
                // ព័ត៌មានរកមូលហេតុ ៖ អ្វីនៅពីលើប៊ូតុងនីមួយៗ និងទំហំធាតុរមូរ
                const name = el => el ? String(el.id || (typeof el.className === 'string' ? el.className : '') || el.tagName).slice(0, 40) : null;
                const rect = el => { const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
                const covers = all.map(b => { const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    return [Math.round(r.top), name(top), name(top && top.closest('[id]'))]; }).filter(c => c[0] > -50 && c[0] < vh + 50).slice(-6);
                return { missing: true, vh, scroller: scroller ? { name: name(scroller), rect: rect(scroller), client: scroller.clientHeight, height: scroller.scrollHeight, top: Math.round(scroller.scrollTop) } : null, covers };
            }
            btn.setAttribute('data-kb-target', '1');
            return { scroller: scroller ? (scroller.className || scroller.id || scroller.tagName) : null, scrollTop: scroller ? Math.round(scroller.scrollTop) : 0,
                gap: scroller ? Math.round(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop) : 0 };
        }, { selector, scrolled });
        check(!!setup && !setup.missing, kind + ': លក្ខខណ្ឌ ៖ ប៊ូតុងនៅក្នុងអេក្រង់ពេល keyboard បើក', JSON.stringify(setup));
        if (!setup || setup.missing) { await context.close(); continue; }
        if (scrolled) check(scrolledTo === true && !!setup.scroller && setup.scrollTop > 0 && setup.gap <= 200, kind + ': លក្ខខណ្ឌ ៖ ធាតុដែលផ្ទុកប៊ូតុងរមូរជិតចុង (មិនលើស 200px)', JSON.stringify(Object.assign({ nudged }, setup)));
        await settle(page);
        await page.evaluate(() => {
            const btn = document.querySelector('[data-kb-target]');
            window.__kbClamp = [];
            window.addEventListener('scroll', (e) => {
                const t = e.target;
                if (t && t.nodeType === 1 && t.contains(btn)) window.__kbClamp.push(String(t.className || t.id || t.tagName));
            }, { capture: true, passive: true });
            document.addEventListener('pointerdown', (e) => { window.__kbTapHit = btn.contains(e.target); }, { capture: true, passive: true });
        });
        await page.waitForTimeout(300);
        const still = await page.evaluate(() => { const n = window.__kbClamp.length; window.__kbClamp = []; return n; });
        check(still === 0, kind + ': លក្ខខណ្ឌ ៖ គ្មាន scroll ពេលចុច (ប៊ូតុងនៅស្ងៀម)', 'scroll=' + still);
        const box = await page.locator('[data-kb-target]').boundingBox();
        const cover = await page.evaluate(({ x, y }) => {
            const top = document.elementFromPoint(x, y);
            return top && !document.querySelector('[data-kb-target]').contains(top) ? String(top.id || top.className || top.tagName) : null;
        }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(60);
        const opened = await page.evaluate(() => ({ open: window.uiState.moreMenuOpen, hit: window.__kbTapHit, scroll: window.__kbClamp.slice() }));
        opened.cover = cover;
        await page.setViewportSize({ width: 393, height: 760 });
        await page.waitForTimeout(1600);
        const end = await page.evaluate(() => {
            const btn = document.querySelector('[data-kb-target]');
            const menu = document.getElementById('globalMoreMenu');
            if (!btn || !menu) return { missing: !btn ? 'button' : 'menu' };
            const b = btn.getBoundingClientRect();
            const r = menu.getBoundingClientRect();
            const below = Math.abs(r.top - (b.bottom + 4));
            const above = Math.abs(r.bottom - (b.top - 4));
            return { open: !!window.uiState.moreMenuOpen && menu.classList.contains('show'), off: Math.round(Math.min(below, above)),
                innerHeight: window.innerHeight, search: window.uiState.dataPanelSearchFocus, clamp: window.__kbClamp };
        });
        check(opened.open && opened.hit, kind + ': លក្ខខណ្ឌ ៖ ចុចប៊ូតុង ➜ ម៉ឺនុយបើក', JSON.stringify(opened));
        check(end.innerHeight === 760 && end.search === false, kind + ': លក្ខខណ្ឌ ៖ keyboard បិទ (innerHeight 420 ➜ 760) ហើយប្រអប់ស្វែងរកទាញចុះ', JSON.stringify(end));
        if (scrolled) check(Array.isArray(end.clamp) && end.clamp.length > 0, kind + ': លក្ខខណ្ឌ ៖ keyboard បិទ ➜ browser កាត់ scrollTop (scroll គ្មាន input លើធាតុដែលផ្ទុកប៊ូតុង)', JSON.stringify(end.clamp));
        check(end.open && end.off <= 1, kind + ': ⛔ keyboard បិទ ➜ ម៉ឺនុយនៅបើក ហើយជាប់ប៊ូតុង (ក្រោម ឬលើ 4px)', JSON.stringify(end));
        check(errors.length === 0, kind + ': គ្មានកំហុស runtime', JSON.stringify(errors));
        await context.close();
    }
}

(async () => {
    let browser;
    let server;
    try {
        server = await serve(path.join(ROOT, 'ZoeW'));
        const origin = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch({ executablePath: CHROME });
        for (const mobile of [true, false]) {
            const mode = mobile ? 'Mobile touch' : 'Desktop';
            console.log('\n=== ' + mode + ' — ម៉ឺនុយប្រវត្តិ ===');
            const context = await browser.newContext({ viewport: { width: mobile ? 412 : 1280, height: mobile ? 780 : 900 }, hasTouch: mobile, isMobile: mobile });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.addInitScript(() => window.addEventListener('unhandledrejection', event => {
                const message = String(event.reason && (event.reason.message || event.reason) || 'unknown');
                setTimeout(() => { throw new Error('unhandledrejection: ' + message); }, 0);
            }));
            await page.route('**', route => {
                const url = route.request().url();
                if (url.includes('/license-verify.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
                return url.startsWith(origin) ? route.continue() : route.abort();
            });
            await page.addInitScript(() => localStorage.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' })));
            await page.addInitScript('(' + BOOT.toString() + ')(' + JSON.stringify(seedBig(20)) + ',false);');
            await page.goto(origin, { waitUntil: 'load' });
            await page.waitForFunction(() => document.querySelectorAll('#historyTableBody tr').length > 5);
            await page.waitForFunction(() => !document.body.classList.contains('app-locked'));
            await settle(page);
            const menu = page.locator('#globalMoreMenu');
            const visible = () => menu.evaluate(el => el.classList.contains('show'));
            const cdp = mobile ? await context.newCDPSession(page) : null;
            for (const [kind, selector] of [['header', '.header-more-btn'], ['row', '#historyTableBody .more-btn']]) {
                const trigger = page.locator(selector).first();
                if (mobile) await trigger.tap(); else await trigger.click();
                check(await visible(), kind + ': ចុច (…) ➜ ម៉ឺនុយបើក');
                if (mobile) {
                    const triggerBox = await trigger.boundingBox();
                    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: triggerBox.x + triggerBox.width / 2, y: triggerBox.y + triggerBox.height / 2 }] });
                    check(!await visible(), kind + ': ចាប់អូសលើប៊ូតុង (…) ផ្ទាល់ ➜ បិទម៉ឺនុយចាស់');
                    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
                    await trigger.tap();
                    check(await visible(), kind + ': ចុចប៊ូតុងម្ដងទៀត ➜ ម៉ឺនុយបើកបាន');
                    const rect = await page.locator('#dragHandle').boundingBox();
                    const mainRect = await page.locator('#dataMainSection').boundingBox();
                    const x = mainRect.x + 16;
                    const y = rect.y + rect.height / 2;
                    check(await page.evaluate(({ x, y }) => {
                        const target = document.elementFromPoint(x, y);
                        return document.getElementById('dataMainSection').contains(target) && !target.closest('#globalMoreMenu');
                    }, { x, y }), kind + ': ម្រាមដៃចាប់លើផ្ទាំងប្រវត្តិខាងក្រៅម៉ឺនុយពិត');
                    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
                    check(!await visible(), kind + ': ចាប់ផ្តើមអូសក្រៅម៉ឺនុយ ➜ បិទភ្លាម');
                    for (const dy of [10, 25, 45, 65]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - dy }] });
                    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    await settle(page);
                    check(!await visible(), kind + ': ក្រោយអូសប្រវត្តិឡើង ➜ គ្មានម៉ឺនុយអណ្តែត');
                } else {
                    const table = page.locator('#tableResponsive');
                    const before = await table.evaluate(el => el.scrollTop);
                    const bounds = await table.boundingBox();
                    await page.mouse.move(bounds.x + 20, bounds.y + 80);
                    await page.mouse.wheel(0, 200);
                    await page.waitForFunction(top => document.getElementById('tableResponsive').scrollTop !== top, before);
                    await settle(page);
                    check(!await visible(), kind + ': រមូរតារាងខាងក្នុង ➜ បិទម៉ឺនុយ');
                }
                await page.evaluate(() => {
                    closeGlobalMoreMenu();
                    document.getElementById('dataSideSection').classList.remove('collapsed');
                    syncHistoryExpandedLock();
                    document.getElementById('appPages').scrollTop = 0;
                    document.getElementById('tableResponsive').scrollTop = 0;
                });
                await settle(page);
            }

            if (mobile) {
                // ⛔ ចុច (…) ពេលបញ្ជីកំពុងរមូរ (របាយការណ៍ម្ចាស់គម្រោង ៖ PWA «ពេល list កំពុងរមូរ ចុច (…) អត់បាន») ៖ momentum ដែលបន្តពីការអូស
                //    **មុន** បើកម៉ឺនុយ (គ្មាន input ថ្មី) ផ្ញើ `scroll` បន្ត ➜ ម៉ឺនុយ (…) ក្បាលប្រអប់ (ប៊ូតុងនៅក្រៅតារាង) ត្រូវនៅបើក ·
                //    ម៉ឺនុយ ⋮ ជួរ (ប៊ូតុងរំកិលជាមួយតារាង) បិទ (ទីតាំងរបស់វាលែងត្រូវ) · ការរមូរដោយ input ថ្មី (wheel) បិទទាំងពីរ
                const momentum = async () => page.evaluate(async () => {
                    const table = document.getElementById('tableResponsive');
                    const frame = () => new Promise((res) => requestAnimationFrame(() => res()));
                    for (let i = 0; i < 6; i++) { table.scrollTop += 40; await frame(); }
                    await frame();
                    return document.getElementById('globalMoreMenu').classList.contains('show');
                });
                for (const [kind, selector, keep] of [['header', '.header-more-btn', true], ['row', '#historyTableBody .more-btn', false]]) {
                    await page.evaluate(() => { closeGlobalMoreMenu(); document.getElementById('tableResponsive').scrollTop = 0; });
                    await settle(page);
                    await page.locator(selector).first().tap();
                    check(await visible(), kind + ': ចុច (…) ➜ ម៉ឺនុយបើក (មុន momentum)');
                    const stays = await momentum();
                    check(stays === keep, kind + (keep ? ': momentum តារាងបន្តក្រោយបើក ➜ ម៉ឺនុយក្បាលប្រអប់នៅបើក' : ': momentum រំកិលប៊ូតុង ⋮ ➜ ម៉ឺនុយជួរបិទ'),
                        'open=' + stays);
                }
                // ⛔ ចុចធាតុម៉ឺនុយខណៈ momentum នៅបន្ត ➜ pointerdown ក្នុងម៉ឺនុយមិនមែន «input ថ្មី» ➜ ម៉ឺនុយនៅ ហើយធាតុដំណើរការ
                await page.evaluate(() => { closeGlobalMoreMenu(); document.getElementById('tableResponsive').scrollTop = 0; });
                await settle(page);
                await page.locator('.header-more-btn').first().tap();
                await page.evaluate(() => {
                    const table = document.getElementById('tableResponsive');
                    const until = performance.now() + 900;
                    const step = () => { if (performance.now() > until) return; table.scrollTop += 8; requestAnimationFrame(step); };
                    requestAnimationFrame(step);
                });
                await page.waitForTimeout(120);
                const item = await page.locator('#globalMoreMenu button', { hasText: '💱' }).first().boundingBox();
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: item.x + item.width / 2, y: item.y + item.height / 2 }] });
                await page.waitForTimeout(120);
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                await page.waitForTimeout(900);
                const pinOpen = await page.evaluate(() => getComputedStyle(document.getElementById('pinSetupModal')).display === 'flex');
                check(pinOpen, 'header: ចុចធាតុម៉ឺនុយ (💱) ខណៈ momentum តារាងនៅបន្ត ➜ សុំ PIN');
                await page.click('#pinSetupModal .btn-cancel');
                await page.evaluate(() => { closeGlobalMoreMenu(); document.getElementById('tableResponsive').scrollTop = 0; });
                await settle(page);
                await page.locator('.header-more-btn').first().tap();
                check(await visible(), 'header: បើកម្តងទៀតមុនរមូរដោយ input ថ្មី');
                await page.evaluate(() => document.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 })));
                await page.evaluate(() => { document.getElementById('tableResponsive').scrollTop += 120; });
                await settle(page);
                check(!await visible(), 'header: រមូរដោយ input ថ្មីក្រោយបើក ➜ ម៉ឺនុយបិទ');
                await page.evaluate(() => { closeGlobalMoreMenu(); document.getElementById('tableResponsive').scrollTop = 0; });
                await settle(page);
                await page.locator('.header-more-btn').first().tap();
                const moved = await page.evaluate(() => {
                    const target = document.getElementById('dataMainSection');
                    const pointer = new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 71, clientX: 24, clientY: 400 });
                    target.dispatchEvent(pointer);
                    const touch = y => new Touch({ identifier: 71, target, clientX: 24, clientY: y });
                    const dispatch = (type, y, ended) => {
                        const point = touch(y);
                        target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: ended ? [] : [point], changedTouches: [point], targetTouches: ended ? [] : [point] }));
                    };
                    dispatch('touchstart', 400, false);
                    dispatch('touchmove', 330, false);
                    dispatch('touchend', 330, true);
                    return {
                        collapsed: document.getElementById('dataSideSection').classList.contains('collapsed'),
                        menuOpen: document.getElementById('globalMoreMenu').classList.contains('show')
                    };
                });
                check(moved.collapsed, 'ផ្លូវ touch handler ពិត ➜ ផ្ទាំងប្រវត្តិបង្រួមដោយ transform');
                check(!moved.menuOpen, 'ចលនា transform ដែលមិនទាន់មាន native scroll ➜ ម៉ឺនុយបិទ');
                await page.evaluate(() => {
                    closeGlobalMoreMenu();
                    document.getElementById('dataSideSection').classList.remove('collapsed');
                    syncHistoryExpandedLock();
                });
                await settle(page);
            }

            const header = page.locator('.header-more-btn').first();
            if (mobile) await header.tap(); else await header.click();
            const action = page.locator('#globalMoreMenu [data-act="moreMenuExchangeRate"]');
            const actionBox = await action.boundingBox();
            if (mobile) {
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: actionBox.x + 20, y: actionBox.y + actionBox.height / 2 }] });
                check(await visible(), 'ចាប់ផ្តើមចុចក្នុងម៉ឺនុយ ➜ រក្សាម៉ឺនុយដើម្បីប្រើប៊ូតុង');
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            } else await action.click();
            await page.waitForFunction(() => document.getElementById('pinSetupModal').style.display === 'flex');
            check(!await visible(), 'ប៊ូតុងម៉ឺនុយដំណើរការពិត ហើយបិទម៉ឺនុយ');
            await page.click('#pinSetupModal .btn-cancel');

            if (mobile) await header.tap(); else await header.click();
            const menuScrollTop = await page.evaluate(() => {
                const menu = document.getElementById('globalMoreMenu');
                menu.style.maxHeight = '100px';
                menu.style.overflowY = 'auto';
                menu.scrollTop = 50;
                return menu.scrollTop;
            });
            await settle(page);
            check(menuScrollTop > 0, 'តេស្តបានរមូរខាងក្នុងម៉ឺនុយពិត', menuScrollTop);
            check(await visible(), 'រមូរខាងក្នុងម៉ឺនុយ ➜ ម៉ឺនុយនៅបើក');
            await page.evaluate(() => {
                const menu = document.getElementById('globalMoreMenu');
                menu.style.maxHeight = '';
                menu.style.overflowY = '';
                closeGlobalMoreMenu();
            });
            if (mobile) await header.tap(); else await header.click();
            await page.setViewportSize({ width: mobile ? 430 : 1300, height: mobile ? 790 : 910 });
            await page.waitForFunction(() => !document.getElementById('globalMoreMenu').classList.contains('show'));
            check(!await visible(), 'ប្តូរទំហំអេក្រង់ ➜ បិទម៉ឺនុយ');
            await checkMenuAnimation(page);
            check(errors.length === 0, 'គ្មានកំហុស runtime', JSON.stringify(errors));
            await context.close();
        }
        for (const iosGate of [true, false]) await checkMenuFollowsSearchPullDown(browser, origin, iosGate);
        await checkMenuSurvivesKeyboardClose(browser, origin);
    } catch (error) {
        check(false, 'តេស្តដំណើរការដល់ចប់', error.stack);
    } finally {
        if (browser) await browser.close();
        if (server) await new Promise(resolve => server.close(resolve));
    }
    console.log('\n' + (fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail));
    process.exitCode = fail ? 1 : 0;
})();
