let chromium;
try { chromium = require('playwright-core').chromium; } catch (e) {
    console.log('SKIP — ត្រូវការ playwright-core (npm i playwright-core)');
    process.exit(0);
}
const CHROME = process.env.PAGENAV_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const fs = require('fs');
const { acceptAsks } = require('./answer-asks.js');
const http = require('http');
const path = require('path');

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

if (!fs.existsSync(CHROME)) {
    console.log('SKIP — រកមិនឃើញ Chromium នៅ ' + CHROME);
    process.exit(0);
}
const ROOT = process.env.PAGENAV_APP_DIR || path.join(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };

let pass = 0, fail = 0;
function ok(name) { console.log('  ok    ' + name); pass++; }
function bad(name, detail) { console.log('  FAIL  ' + name + (detail ? '\n        ' + detail : '')); fail++; }
function check(cond, name, detail) { cond ? ok(name) : bad(name, detail); }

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

const LICENSE_STUB = `window.ZoeLicense = {
    getStatus: function () { return Promise.resolve({ state: 'active' }); },
    setServerTimeOffset: function () {},
    syncServerTime: function () { return Promise.resolve(); },
    activate: function () { return Promise.resolve({ ok: true }); },
    verifyKeyString: function () { return Promise.resolve({ ok: true }); },
    clearActivation: function () {}
};` + require('./browser-clock-fixture.cjs').CLOCK_FIXTURE;

const FAKE_SDK = function (seed) {
    const store = JSON.parse(JSON.stringify(seed));
    window.__fakeStore = store;
    window.__writeLog = [];
    const listeners = [];

    function getPath(p) {
        if (!p || p === '/') return store;
        const parts = p.split('/').filter(Boolean);
        let cur = store;
        for (const part of parts) {
            if (cur === null || cur === undefined || typeof cur !== 'object') return null;
            cur = cur[part];
        }
        return cur === undefined ? null : cur;
    }
    function setPath(p, val) {
        const parts = p.split('/').filter(Boolean);
        if (!parts.length) { return; }
        let cur = store;
        for (let i = 0; i < parts.length - 1; i++) {
            if (cur[parts[i]] === null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
            cur = cur[parts[i]];
        }
        const last = parts[parts.length - 1];
        if (val === null) {
            delete cur[last];
        } else if (val && typeof val === 'object' && Object.prototype.hasOwnProperty.call(val, '__fakeIncrement')) {
            const current = Number(cur[last]);
            cur[last] = (Number.isFinite(current) ? current : 0) + Number(val.__fakeIncrement);
        } else {
            cur[last] = JSON.parse(JSON.stringify(val));
        }
    }
    function snapOf(p) {
        const v = getPath(p);
        const copy = () => (v === undefined || v === null) ? null : (typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
        return { val: copy, exists: () => v !== null && v !== undefined };
    }
    function fire(p) {
        listeners.filter((l) => l.path === p).forEach((l) => { try { l.cb(snapOf(p)); } catch (e) { window.__listenerThrew = String(e && e.message); } });
    }
    function fireAll() { [...new Set(listeners.map((l) => l.path))].forEach(fire); }
    window.__fireAll = fireAll;
    window.__getPath = getPath;
    window.__setPath = (p, v) => { setPath(p, v); fire(p); };

    const user = { uid: 'admin-uid', email: 'a@b.c', getIdToken: () => Promise.resolve('tok'), metadata: { lastSignInTime: new Date().toISOString() } };
    const app = { name: 'fake', options: {} };
    const auth = { currentUser: user, app };
    const authListeners = new Set();
    window.firebaseSDK = {
        initializeApp: (options) => { app.options = options; return app; },
        getApps: () => [],
        deleteApp: () => Promise.resolve(),
        getAuth: () => auth,
        onAuthStateChanged: (owner, cb) => { authListeners.add(cb); setTimeout(() => cb(owner.currentUser), 0); return () => authListeners.delete(cb); },
        signInWithEmailAndPassword: (owner) => { owner.currentUser = user; user.metadata.lastSignInTime = new Date().toISOString(); authListeners.forEach(cb => setTimeout(() => cb(user), 0)); return Promise.resolve({ user }); },
        signOut: (owner) => { owner.currentUser = null; authListeners.forEach(cb => setTimeout(() => cb(null), 0)); return Promise.resolve(); },
        setPersistence: () => Promise.resolve(),
        browserLocalPersistence: {}, browserSessionPersistence: {},
        getIdTokenResult: () => Promise.resolve({ authTime: new Date().toISOString(), claims: {} }),
        getDatabase: () => ({ fake: true, app }),
        ref: (d, p) => ({ path: p === undefined ? '' : String(p), toString: () => d.app.options.databaseURL + '/' + (p === undefined ? '' : String(p)) }),
        onValue: (r, cb) => {
            listeners.push({ path: r.path, cb });
            setTimeout(() => { if (r.path === '.info/connected') cb({ val: () => true }); else cb(snapOf(r.path)); }, 0);
            return () => {};
        },
        off: () => {},
        get: (r) => Promise.resolve(snapOf(r.path)),
        set: (r, v) => { window.__writeLog.push({ op: 'set', path: r.path }); setPath(r.path, v); fireAll(); return Promise.resolve(); },
        update: (r, obj) => {
            window.__writeLog.push({ op: 'update', path: r.path, keys: Object.keys(obj) });
            Object.keys(obj).forEach((k) => setPath((r.path ? r.path + '/' : '') + k, obj[k]));
            fireAll(); return Promise.resolve();
        },
        goOnline: () => {},
        increment: (amount) => ({ __fakeIncrement: Number(amount) }),
        runTransaction: (r, fn) => {
            window.__writeLog.push({ op: 'txn', path: r.path });
            let cur = getPath(r.path);
            let next = fn(cur === null ? null : JSON.parse(JSON.stringify(cur)));
            if (next === undefined) return Promise.resolve({ committed: false, snapshot: snapOf(r.path) });
            const conflict = window.__txnConflict;
            if (conflict && String(r.path).indexOf(conflict.path) === 0) {
                window.__txnConflict = null;
                conflict.mutate(getPath(r.path));
                cur = getPath(r.path);
                next = fn(cur === null ? null : JSON.parse(JSON.stringify(cur)));
                if (next === undefined) return Promise.resolve({ committed: false, snapshot: snapOf(r.path) });
            }
            setPath(r.path, next); fireAll();
            return Promise.resolve({ committed: true, snapshot: snapOf(r.path) });
        }
    };
    window.dispatchEvent(new Event('firebasesdkready'));
};

function dateKey(offsetDays) {
    return zoneDateKey(Date.now(), -(offsetDays || 0));
}

function seedData() {
    const today = dateKey(0);
    const older = dateKey(3);
    return {
        user_roles: { 'admin-uid': 'admin' },
        zoew_scan_history_cod_dod: {
            id_1000_aaa: {
                id: 'id_1000_aaa', phone: '0960000421', scanDate: today, createdAt: Date.now() - 1000,
                cod: 30, dod: 0, price: 30, count: 2, barcode: 'BB2', time: '10:00', isClosed: false,
                barcodes: [
                    { code: 'BB1', time: '09:00', cod: 10, dod: 0, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: Date.now() - 2000 },
                    { code: 'BB2', time: '10:00', cod: 20, dod: 0, locker: '', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: Date.now() - 1000 }
                ]
            },
            id_1001_bbb: {
                id: 'id_1001_bbb', phone: '0777123456', scanDate: older, createdAt: Date.now() - 500,
                cod: 5, dod: 2, price: 7, count: 1, barcode: 'CC1', time: '11:00', isClosed: false,
                barcodes: [{ code: 'CC1', time: '11:00', cod: 5, dod: 2, locker: '', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: Date.now() - 500 }]
            }
        },
        zoew_recently_deleted_cod_dod: {},
        zoew_daily_revenue_cod_dod: { [today]: { codDollar: 30, dodDollar: 0, totalCount: 2 }, [older]: { codDollar: 5, dodDollar: 2, totalCount: 1 } },
        zoew_monthly_revenue_cod_dod: {},
        zoew_daily_pickup_cod_dod: {},
        zoew_barcode_registry: {},
        zoew_settings: { exchange_rate: 4100 },
        _today: today,
        _older: older
    };
}

(async () => {
    const browser = await chromium.launch({ executablePath: CHROME });
    const dir = path.join(ROOT, 'ZoeW');
    const server = await serve(dir);
    const port = server.address().port;
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.addInitScript(`window.addEventListener('unhandledrejection', function (ev) {
            var m; try { m = String((ev.reason && (ev.reason.message || ev.reason)) || 'unknown'); } catch (x) { m = 'unknown'; }
            setTimeout(function () { throw new Error('unhandledrejection: ' + m); }, 0);
        });`);
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text().slice(0, 300)); });
    page.on('dialog', (d) => d.accept());
    await acceptAsks(page);
    await page.route('**', (route) => {
        const u = route.request().url();
        const database = new URL('https://fake-default-rtdb.firebaseio.com');
        const requested = new URL(u);
        if (requested.origin === database.origin && requested.pathname.endsWith('.json') && route.request().method() === 'GET') {
            const key = decodeURIComponent(requested.pathname.slice(1, -5));
            return page.evaluate(key => window.__getPath(key), key).then(value => route.fulfill({
                status: 200, contentType: 'application/json', body: JSON.stringify(value),
                headers: { 'access-control-allow-origin': '*' }
            }));
        }
        if (u.indexOf('/license-verify.js') !== -1) {
            return route.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
        }
        if (u.startsWith('http://127.0.0.1:' + port)) return route.continue();
        return route.abort();
    });
    const seed = seedData();
    await page.addInitScript(`window.localStorage.setItem('zoew_firebase_config', ${JSON.stringify(JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }))});`);
    await page.addInitScript("window.localStorage.setItem('zoe_active_locker', 'A5');");
    await page.addInitScript('(' + FAKE_SDK.toString() + ')(' + JSON.stringify(seed) + ');');
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(2500);

    console.log('\n=== ទំព័រ និងរបា Slide ===');

    const layout = await page.evaluate(() => {
        const vis = (id) => { const el = document.getElementById(id); return !!el && getComputedStyle(el).display !== 'none'; };
        return {
            hasDataPage: !!document.getElementById('pageData'),
            hasEntryPage: !!document.getElementById('pageEntry'),
            hasTabBar: !!document.getElementById('pageTabBar'),
            hasDrawer: !!document.getElementById('sideDrawer'),
            dataVisible: vis('pageData'),
            entryVisible: vis('pageEntry'),
            historyOnData: !!document.querySelector('#pageData #historyTableBody'),
            statsOnData: !!document.querySelector('#pageData #grandTotalCount'),
            searchOnData: !!document.querySelector('#pageData #searchPhoneInput'),
            scannerOnEntry: !!document.querySelector('#pageEntry #video-container'),
            photoOnEntry: !!document.querySelector('#pageEntry #fileInput'),
            photoOnData: !!document.querySelector('#pageData #fileInput'),
            lockerPanelOnEntry: !!document.querySelector('#pageEntry #lockerPanel')
        };
    });
    check(layout.hasDataPage && layout.hasEntryPage && layout.hasTabBar, 'មានទំព័រ ២ និងរបា Tab', JSON.stringify(layout));
    check(layout.hasDrawer, 'មានរបា Slide (Menu/Setting)');
    check(layout.dataVisible && !layout.entryVisible, 'ចាប់ផ្ដើមនៅទំព័រទិន្នន័យ', JSON.stringify(layout));
    check(layout.historyOnData && layout.statsOnData && layout.searchOnData, 'ទំព័រ ១ មាន ប្រវត្តិ + គ្រប់គ្រងប្រចាំថ្ងៃ + ស្វែងរកលេខ', JSON.stringify(layout));
    check(layout.scannerOnEntry && layout.lockerPanelOnEntry, 'ទំព័រ ២ មានស្កេន និងផ្ទាំង Locker', JSON.stringify(layout));
    check(layout.photoOnEntry && !layout.photoOnData, 'ប៊ូតុងយក Barcode ពីរូបភាព ផ្លាស់ទៅទំព័រ ២', JSON.stringify(layout));

    const rows = await page.evaluate(() => document.querySelectorAll('#historyTableBody tr').length);
    check(rows >= 1, 'តារាងប្រវត្តិបង្ហាញជួរពីទិន្នន័យ Firebase', 'rows=' + rows);

    // ═══ ⛔ COD និង DOD ត្រូវ **មើលឃើញខុសគ្នា** ក្នុងជួរដេកតែមួយ ══════════
    //
    // ច្បាប់ចាស់បំបែកតែ **ស្ថានភាព** (យករួច ធៀបនឹង មិនទាន់យក) ➜ ក្នុងជួរដេក
    // ដដែល COD និង DOD ចេញ **ពណ៌ដូចគ្នាបេះបិទ** ➜ អ្នកប្រើអានច្រឡំ។
    // ⛔ ការវាស់ត្រូវជា `getComputedStyle().color` **ពិត** មិនមែនវត្តមាន class ៖
    // class ដែលគ្មានច្បាប់ CSS ធ្វើឲ្យអ្នកយាមបៃតងលើអេក្រង់ដែលនៅដដែល។
    const moneyHue = await page.evaluate(() => {
        if (typeof filterDataByDate === 'function') filterDataByDate('all');
        // App React ៖ ជួរដេកគូរក្នុង microtask ➜ `commitNow()` ពិត (App ដើមសរសេរ DOM ភ្លាម)
        if (typeof commitNow === 'function') commitNow();
        const out = { rowsScanned: 0, cod: '', dod: '', sameRow: false };
        const trs = [...document.querySelectorAll('#historyTableBody tr')];
        for (const tr of trs) {
            const lines = [...tr.querySelectorAll('.money-pending, .money-collected')];
            const cod = lines.find((el) => /(^|\s)COD:/.test(el.textContent));
            const dod = lines.find((el) => /(^|\s)DOD:/.test(el.textContent));
            out.rowsScanned++;
            if (cod && dod) {
                out.cod = getComputedStyle(cod).color;
                out.dod = getComputedStyle(dod).color;
                out.sameRow = true;
                break;
            }
        }
        return out;
    });
    check(moneyHue.sameRow, 'លក្ខខណ្ឌចាំបាច់ ៖ រកឃើញជួរដេកដែលមាន COD និង DOD ជាមួយគ្នា',
        JSON.stringify(moneyHue));
    check(moneyHue.sameRow && !!moneyHue.cod && !!moneyHue.dod && moneyHue.cod !== moneyHue.dod,
        '⛔ COD និង DOD ក្នុងជួរដេកតែមួយ ចេញពណ៌ **ខុសគ្នា**', JSON.stringify(moneyHue));

    const entryList = await page.evaluate(() => {
        if (window.switchAppPage) window.switchAppPage('entry');
        if (window.setEntryScanMode) window.setEntryScanMode('parcel');
        if (typeof window.commitNow === 'function') window.commitNow();
        const panel = document.getElementById('parcelPanel');
        const countEl = document.getElementById('entryListCount');
        return {
            visible: !!panel && getComputedStyle(panel).display !== 'none',
            rows: document.querySelectorAll('#entryListTableBody tr').length,
            count: countEl ? countEl.innerText : '',
            text: (document.getElementById('entryListTableBody') || {}).textContent || ''
        };
    });
    check(entryList.visible, 'របៀបបញ្ចូលកញ្ចប់បង្ហាញផ្ទាំងបញ្ជី', JSON.stringify(entryList));
    check(entryList.rows === 1 && entryList.count === '2',
        'បញ្ជីបញ្ចូលថ្ងៃនេះ៖ អតិថិជន ១ ជួរ មានកញ្ចប់ ២', JSON.stringify(entryList));
    check(entryList.text.indexOf('0960000421') !== -1,
        'បញ្ជីបញ្ចូលកញ្ចប់បង្ហាញលេខទូរស័ព្ទ', entryList.text.slice(0, 120));

    await page.evaluate(() => { if (window.switchAppPage) window.switchAppPage('entry'); });
    await page.waitForTimeout(300);
    const afterSwitch = await page.evaluate(() => {
        const vis = (id) => { const el = document.getElementById(id); return !!el && getComputedStyle(el).display !== 'none'; };
        const tab = document.getElementById('pageTabEntry');
        return { data: vis('pageData'), entry: vis('pageEntry'), tabEntryActive: !!tab && tab.classList.contains('active') };
    });
    check(!afterSwitch.data && afterSwitch.entry && afterSwitch.tabEntryActive, 'ប្តូរទៅទំព័រ ២ ដំណើរការ', JSON.stringify(afterSwitch));

    await page.evaluate(() => { if (window.switchAppPage) window.switchAppPage('data'); });
    await page.waitForTimeout(200);
    const backToData = await page.evaluate(() => { const el = document.getElementById('pageData'); return !!el && getComputedStyle(el).display !== 'none'; });
    check(backToData, 'ត្រឡប់មកទំព័រ ១ វិញដំណើរការ');

    // របៀបប្រវត្តិពេញអេក្រង់ចាក់សោការរមូររបស់ #appPages (overflow-y: hidden)
    // ព្រោះការរមូរផ្ទេរទៅតារាងខាងក្នុងវិញ។ បើសោនោះនៅជាប់ពេលប្តូរទៅទំព័រ
    // «បញ្ចូលទិន្នន័យ» ➜ ទំព័រនោះ **រមូរមិនកើតទាល់តែសោះ** (អ្នកប្រើរាយការណ៍៖
    // «ចុចប្តូរទៅ tap បញ្ចូលទិន្នន័យ គាំង scroll»)។ សោត្រូវជាប់តែទំព័រទិន្នន័យ។
    const lockAcrossPages = await page.evaluate(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const pages = document.getElementById('appPages');
        const handle = document.getElementById('dragHandle');
        if (!pages || !handle || !window.switchAppPage) return null;
        if (!document.getElementById('dataSideSection').classList.contains('collapsed')) handle.click();
        await wait(120);
        const onData = {
            expanded: pages.classList.contains('history-expanded'),
            overflow: getComputedStyle(pages).overflowY
        };
        window.switchAppPage('entry');
        await wait(160);
        // បន្ថែមកម្ពស់ក្លែងក្លាយ ដើម្បីវាស់ថា **កន្សោមរមូរ** ដើរឬអត់
        // (មិនមែនវាស់ថាទិន្នន័យសាកល្បងវែងល្មមឬអត់ទេ)
        const probe = document.createElement('div');
        probe.style.height = '2000px';
        document.getElementById('pageEntry').appendChild(probe);
        pages.scrollTop = 400;
        const onEntry = {
            expanded: pages.classList.contains('history-expanded'),
            overflow: getComputedStyle(pages).overflowY,
            scrollable: pages.scrollHeight - pages.clientHeight > 8,
            scrolled: pages.scrollTop
        };
        pages.scrollTop = 0;
        probe.remove();
        window.switchAppPage('data');
        await wait(160);
        const backOnData = {
            expanded: pages.classList.contains('history-expanded'),
            overflow: getComputedStyle(pages).overflowY
        };
        handle.click();
        await wait(120);
        return { onData, onEntry, backOnData };
    });
    check(!!lockAcrossPages && lockAcrossPages.onData.expanded && lockAcrossPages.onData.overflow === 'hidden',
        'ទាញផ្ទាំងប្រវត្តិឡើង ➜ #appPages ចាក់សោការរមូរ (លក្ខខណ្ឌចាំបាច់)', JSON.stringify(lockAcrossPages));
    check(!!lockAcrossPages && !lockAcrossPages.onEntry.expanded,
        'ប្តូរទៅទំព័រ «បញ្ចូលទិន្នន័យ» ➜ សោ history-expanded ត្រូវដោះ', JSON.stringify(lockAcrossPages));
    check(!!lockAcrossPages && lockAcrossPages.onEntry.overflow !== 'hidden',
        'ទំព័រ «បញ្ចូលទិន្នន័យ» រមូរបាន (overflow មិនមែន hidden)', JSON.stringify(lockAcrossPages));
    check(!!lockAcrossPages && lockAcrossPages.onEntry.scrollable && lockAcrossPages.onEntry.scrolled > 0,
        'ទំព័រ «បញ្ចូលទិន្នន័យ» រមូរបានពិតប្រាកដ (scrollTop ផ្លាស់)', JSON.stringify(lockAcrossPages));
    check(!!lockAcrossPages && lockAcrossPages.backOnData.expanded,
        'ត្រឡប់មកទំព័រទិន្នន័យ ➜ របៀបប្រវត្តិពេញអេក្រង់ត្រឡប់មកវិញ', JSON.stringify(lockAcrossPages));

    const drawer = await page.evaluate(() => {
        if (!window.openSideDrawer || !document.getElementById('sideDrawer')) return { opened: false, closed: false, items: [] };
        window.openSideDrawer();
        const opened = document.getElementById('sideDrawer').classList.contains('open');
        const items = [...document.querySelectorAll('#sideDrawer .drawer-item')].map((b) => b.textContent.trim());
        window.closeSideDrawer();
        const closed = !document.getElementById('sideDrawer').classList.contains('open');
        return { opened, closed, items };
    });
    check(drawer.opened && drawer.closed, 'របា Slide បើក/បិទបាន', JSON.stringify(drawer));
    const joined = drawer.items.join(' | ');
    check(/Config \/ Reconfig/.test(joined), 'របា Slide មាន Config / Reconfig', joined);
    check(/API ស្វែងរកអតិថិជន/.test(joined), 'របា Slide មាន API ស្វែងរកអតិថិជន', joined);
    check(/តារាងអតិថិជន/.test(joined), 'របា Slide មាន តារាងអតិថិជន', joined);
    const authPlace = await page.evaluate(() => ({
        inDrawer: !!document.querySelector('#sideDrawer #navAuthBtn'),
        inNavbar: !!document.querySelector('.app-navbar #navAuthBtn')
    }));
    check(authPlace.inDrawer && !authPlace.inNavbar, 'ប៊ូតុង ចូល/ចាកចេញ ស្ថិតក្នុងរបា Slide', JSON.stringify(authPlace));

    // ═══ របា Slide ៖ Category បត់បាន · ប៊ូតុងចាកចេញនៅជើងទំព័រ ═══════════
    //
    // ⛔ **ច្រកទ្វារពីរជាន់ ៖ ការបត់ និងការលាក់ ត្រូវវាស់ដាច់ពីគ្នា។**
    // ការវាស់ជា `getComputedStyle().display` ក្រោយ `openSideDrawer()` **ពិត**
    // — មិនមែនវត្តមាន class ៖ class ដែលគ្មានច្បាប់ CSS លាក់ ធ្វើឲ្យអ្នកយាម
    // បៃតងលើ UI ដែលនៅតែលេច (មេរៀនដដែលនឹង `zto-sync-banner-test` ផ្នែក ២២)។
    // ⛔ រាល់ការស្វែងរកធាតុត្រូវ **fail-safe** ៖ ធាតុបាត់ ➜ ការអះអាង *ដែលមាន
    // ឈ្មោះ* ធ្លាក់ មិនមែន checker គាំងដោយ `TypeError` ➜ បិទបាំងការអះអាង
    // ទាំងអស់ខាងក្រោមវា (ច្បាប់ «stub មិនមែន exit» របស់ `CLAUDE.md`)។
    const groups = await page.evaluate(() => {
        // ⛔ `getComputedStyle(child).display` នៅតែ resolve ទោះ **ឪពុក** ជា
        // `display:none` ➜ វាមិនឆ្លើយថា «អ្នកប្រើឃើញឬអត់» ទេ។ ការវាស់ត្រូវជា
        // ការគូរ **ពិត** ៖ ប្រអប់ព្រំដែនមានទំហំឬអត់។
        const shown = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.height > 0 && r.width > 0;
        };
        const aria = (id) => {
            const el = document.getElementById(id);
            return el ? el.getAttribute('aria-expanded') : null;
        };
        const tap = (id) => { const el = document.getElementById(id); if (el) el.click(); };
        try { localStorage.removeItem('zoew_drawer_groups_v1'); } catch (e) {}
        openSideDrawer();
        const collapsed = {
            heads: document.querySelectorAll('#sideDrawer .drawer-group-head').length,
            item: shown('#drawerGroupBodyConnect .drawer-item'),
            aria: aria('drawerGroupHeadConnect')
        };
        tap('drawerGroupHeadConnect');
        const opened = {
            item: shown('#drawerGroupBodyConnect .drawer-item'),
            aria: aria('drawerGroupHeadConnect'),
            other: shown('#drawerGroupBodyLock .drawer-item')
        };
        closeSideDrawer();
        openSideDrawer();
        const remembered = shown('#drawerGroupBodyConnect .drawer-item');
        tap('drawerGroupHeadConnect');
        closeSideDrawer();
        openSideDrawer();
        const reclosed = shown('#drawerGroupBodyConnect .drawer-item');
        closeSideDrawer();
        return { collapsed, opened, remembered, reclosed };
    });
    check(groups.collapsed.heads >= 4, 'របា Slide បែងចែកជា Category យ៉ាងតិច ៤', JSON.stringify(groups.collapsed));
    check(groups.collapsed.item === false && groups.collapsed.aria === 'false',
        'Category បត់ជាលំនាំដើម ➜ ធាតុខាងក្នុងមិនលេច', JSON.stringify(groups.collapsed));
    check(groups.opened.item === true && groups.opened.aria === 'true',
        'ចុចក្បាល Category ➜ ធាតុខាងក្នុងលេច', JSON.stringify(groups.opened));
    check(groups.opened.other === false,
        '⛔ ការពន្លា Category មួយ មិនពន្លា Category ដទៃ', JSON.stringify(groups.opened));
    check(groups.remembered === true, 'ស្ថានភាពពន្លា រស់រានការបិទ/បើករបា Slide', String(groups.remembered));
    check(groups.reclosed === false, '⛔ ទិសផ្ទុយ ៖ ការបត់វិញក៏ត្រូវចងចាំដែរ', String(groups.reclosed));

    const footPlace = await page.evaluate(() => ({
        inFoot: !!document.querySelector('#sideDrawer .drawer-foot #navAuthBtn'),
        inBody: !!document.querySelector('#sideDrawer .drawer-body #navAuthBtn'),
        versionInFoot: !!document.querySelector('#sideDrawer .drawer-foot [data-app-version]')
    }));
    check(footPlace.inFoot && !footPlace.inBody && footPlace.versionInFoot,
        'ប៊ូតុង ចូល/ចាកចេញ នៅជើងរបា Slide ជាមួយលេខកំណែ', JSON.stringify(footPlace));

    // ⛔ **ច្បាប់ CSP ៤ ៖ កុំបន្ថែម listener ទី ២ លើធាតុដែលមាន `data-act` រួច។**
    // `onclick` លើធាតុ + delegation លើ `document` បាញ់ **ទាំងពីរ** ➜ សកម្មភាព
    // រត់ពីរដង។ ការវាស់ត្រូវរាប់ **ការហៅពិត** មិនមែនអានកូដ។
    const authFire = await page.evaluate(async () => {
        const btn = document.getElementById('navAuthBtn');
        if (!btn) return { err: 'no button' };
        const realLogin = window.showLoginModalWithPrefill;
        const realLogout = window.logoutApp;
        let logins = 0, logouts = 0;
        // App React ៖ ការហៅខាងក្នុង module មិនឆ្លង `window` ➜ រាប់ **ផលពិត** ៖ ការចាកចេញ = `fb.signOut()` ពិតរបស់ SDK
        //    (រាប់តាម wrapper លើវត្ថុ SDK ដដែលដែល App កាន់) · ការចូល = ប្រអប់ login បើកពិត (commitNow ក្រោយការចុច)
        const isReact = typeof window.setupActionDelegation !== 'function' && typeof window.commitNow === 'function';
        const sdk = window.firebaseSDK;
        const realSignOut = sdk && sdk.signOut;
        const loginShown = () => {
            const m = document.getElementById('loginModal');
            return !!m && getComputedStyle(m).display !== 'none';
        };
        if (isReact) {
            sdk.signOut = function () { logouts++; return realSignOut.apply(this, arguments); };
        } else {
            window.showLoginModalWithPrefill = function () { logins++; };
            window.logoutApp = function () { logouts++; };
        }
        const settle = () => {
            if (!isReact) return;
            window.commitNow();
            if (loginShown()) { logins++; if (typeof closeModal === 'function') closeModal('loginModal'); window.commitNow(); }
        };
        const modalShown = () => {
            const m = document.getElementById('logoutConfirmModal');
            return !!m && getComputedStyle(m).display !== 'none';
        };
        const tap = (sel) => { const el = document.querySelector(sel); if (el) el.click(); settle(); };

        // ១ ៖ មិនទាន់ចូលប្រព័ន្ធ ➜ ផ្លូវចូល រត់ **តែម្តង** គ្មានប្រអប់បញ្ជាក់
        updateAuthButton(false);
        openSideDrawer();
        if (isReact) window.commitNow();
        btn.click();
        settle();
        const loggedOut = { logins: logins, logouts: logouts, modal: modalShown() };

        // ២ ៖ ចូលរួច ➜ ចុច «ចាកចេញ» ត្រូវ **សួរមុន** មិនចាកចេញភ្លាម
        logins = 0; logouts = 0;
        updateAuthButton(true);
        openSideDrawer();
        if (isReact) window.commitNow();
        btn.click();
        settle();
        const asked = { logouts: logouts, modal: modalShown() };

        // ៣ ៖ «បោះបង់» ➜ បិទប្រអប់ ហើយ **មិនចាកចេញ**
        tap('[data-act="cancelLogout"]');
        const cancelled = { logouts: logouts, modal: modalShown() };

        // ៤ ៖ «យល់ព្រម» ➜ ចាកចេញ **តែម្តង**
        updateAuthButton(true);
        openSideDrawer();
        if (isReact) window.commitNow();
        btn.click();
        settle();
        tap('[data-act="confirmLogout"]');
        await new Promise((resolve) => setTimeout(resolve, 0));
        const confirmed = { logouts: logouts, modal: modalShown() };

        if (isReact) sdk.signOut = realSignOut;
        window.showLoginModalWithPrefill = realLogin;
        window.logoutApp = realLogout;
        updateAuthButton(false);
        closeSideDrawer();
        return { loggedOut, asked, cancelled, confirmed };
    });
    check(!authFire.err && authFire.loggedOut.logins === 1 && authFire.loggedOut.logouts === 0
        && authFire.loggedOut.modal === false,
        '⛔ មិនទាន់ចូល ➜ ចុច «ចូល» រត់ **តែម្តង** (គ្មាន listener ស្ទួន) និងគ្មានប្រអប់បញ្ជាក់',
        JSON.stringify(authFire));
    check(!authFire.err && authFire.asked.modal === true && authFire.asked.logouts === 0,
        '⛔ ចុច «ចាកចេញ» ➜ **សួរបញ្ជាក់មុន** មិនចាកចេញភ្លាម', JSON.stringify(authFire));
    check(!authFire.err && authFire.cancelled.logouts === 0 && authFire.cancelled.modal === false,
        '⛔ «បោះបង់» ➜ បិទប្រអប់ ហើយ **មិនចាកចេញ**', JSON.stringify(authFire));
    check(!authFire.err && authFire.confirmed.logouts === 1 && authFire.confirmed.modal === false,
        '⛔ «យល់ព្រម» ➜ ចាកចេញ **តែម្តង** (គ្មាន listener ស្ទួន)', JSON.stringify(authFire));

    // App React ៖ `logoutApp()` ពិតបើកប្រអប់ login **ក្រោយ** `signOut()` ដោះ (async) — App ដើមត្រូវជំនួសដោយ counter ➜
    //    បិទវាវិញ បើមិនដូច្នេះ `triggerScanAction()` ខាងក្រោមឈប់ភ្លាម (`isModalOpen`) ហើយការវាស់ Locker ទទេ
    await page.evaluate(async () => {
        if (typeof window.setupActionDelegation === 'function' || typeof window.commitNow !== 'function') return;
        await new Promise((r) => setTimeout(r, 80));
        await window.performLogin('a@b.c', 'synthetic-page-nav-password', true, false);
        window.commitNow();
    });
    await page.waitForFunction(() => window.sessionExpiryCheck === 'live' && window.isDatabaseInitialized && window.auth?.currentUser, null, { timeout: 15000 });
    const moreMenu = await page.evaluate(() => {
        const btn = document.querySelector('.header-more-btn');
        if (!btn) return '';
        btn.click();
        const txt = document.getElementById('menuContentContainer').textContent;
        document.getElementById('globalMoreMenu').classList.remove('show');
        return txt;
    });
    check(!/Config \/ Reconfig/.test(moreMenu) && !/តារាងអតិថិជន/.test(moreMenu),
        'ប៊ូតុង (...) លែងមានធាតុដែលផ្លាស់ទៅរបា Slide', moreMenu.replace(/\s+/g, ' ').slice(0, 200));
    check(/កែទឹកប្រាក់\/កញ្ចប់/.test(moreMenu), 'ប៊ូតុង (...) មាន កែទឹកប្រាក់/កញ្ចប់', moreMenu.replace(/\s+/g, ' ').slice(0, 200));
    const adjustInHeader = await page.evaluate(() => !!document.querySelector('.history-section .header-actions .manual-adjust-btn'));
    check(!adjustInHeader, 'ប៊ូតុង កែទឹកប្រាក់/កញ្ចប់ ចេញពីក្បាលតារាងហើយ');

    console.log('\n=== កំណត់ទីតាំង Locker ===');

    await page.evaluate(() => {
        if (window.switchAppPage) window.switchAppPage('entry');
        if (window.setEntryScanMode) window.setEntryScanMode('locker');
    });
    await page.waitForTimeout(400);
    const lockerMode = await page.evaluate(() => {
        const panel = document.getElementById('lockerPanel');
        const parcel = document.getElementById('parcelPanel');
        const label = document.getElementById('activeLockerLabel');
        return {
            parcelVisible: !!parcel && getComputedStyle(parcel).display !== 'none',
            panelVisible: !!panel && getComputedStyle(panel).display !== 'none',
            label: label ? label.innerText : '',
            indexed: Object.keys(typeof lockerBarcodeIndex !== 'undefined' ? lockerBarcodeIndex : {}).sort().join(',')
        };
    });
    check(lockerMode.panelVisible, 'របៀប Locker បង្ហាញផ្ទាំង Locker', JSON.stringify(lockerMode));
    check(!lockerMode.parcelVisible, 'របៀប Locker លាក់ផ្ទាំងបញ្ចូលកញ្ចប់', JSON.stringify(lockerMode));
    check(lockerMode.indexed === 'BB1,BB2,CC1', 'index barcode សង់ចេញពីប្រវត្តិដោយផ្ទាល់', lockerMode.indexed);
    check(lockerMode.label === 'A5', 'ទីតាំងបច្ចុប្បន្នបង្ហាញត្រឹមត្រូវ', lockerMode.label);

    // BB2 មិនទាន់មានទីតាំង ➜ ត្រូវចុះភ្លាម គ្មានប្រអប់សួរ
    await page.evaluate(() => { if (window.triggerScanAction) window.triggerScanAction('BB2'); });
    await page.waitForTimeout(900);
    const noConfirm = await page.evaluate(() => {
        const s = window.__fakeStore;
        const it = s.zoew_scan_history_cod_dod.id_1000_aaa;
        const bc = it && it.barcodes ? it.barcodes.find((b) => b.code === 'BB2') : null;
        const warn = document.getElementById('locationWarningModal');
        return {
            warnOpen: !!warn && getComputedStyle(warn).display !== 'none',
            locker: bc ? bc.locker : null,
            lookupNode: !!s.zoew_scanner_lookup
        };
    });
    check(!noConfirm.warnOpen, 'កញ្ចប់គ្មានទីតាំង ➜ គ្មានប្រអប់សួរបញ្ជាក់', JSON.stringify(noConfirm));
    check(noConfirm.locker === 'A5', 'កញ្ចប់គ្មានទីតាំង ➜ ចុះទីតាំងភ្លាម', JSON.stringify(noConfirm));
    check(!noConfirm.lookupNode, 'សរសេរចូលប្រវត្តិដោយផ្ទាល់ គ្មាន zoew_scanner_lookup', JSON.stringify(noConfirm));

    // BB1 មានទីតាំង A1 រួច ➜ ត្រូវសួរបញ្ជាក់ការផ្លាស់ទី
    await page.evaluate(() => { if (window.triggerScanAction) window.triggerScanAction('BB1'); });
    await page.waitForTimeout(700);
    const withConfirm = await page.evaluate(() => {
        const warn = document.getElementById('locationWarningModal');
        const txt = document.getElementById('locationWarningText');
        const it = window.__fakeStore.zoew_scan_history_cod_dod.id_1000_aaa;
        const bc = it && it.barcodes ? it.barcodes.find((b) => b.code === 'BB1') : null;
        return {
            warnOpen: !!warn && getComputedStyle(warn).display !== 'none',
            text: txt ? txt.innerText : '',
            stillA1: bc ? bc.locker : null
        };
    });
    check(withConfirm.warnOpen, 'កញ្ចប់មានទីតាំងរួច ➜ បើកប្រអប់សួរបញ្ជាក់', JSON.stringify(withConfirm));
    check(/ផ្លាស់ទី/.test(withConfirm.text) && /A5/.test(withConfirm.text), 'សារសួរបញ្ជាក់និយាយពីការផ្លាស់ទី', withConfirm.text);
    check(withConfirm.stillA1 === 'A1', 'មុនបញ្ជាក់ ➜ ទីតាំងមិនទាន់ប្តូរ', withConfirm.stillA1);

    await page.evaluate(() => { if (window.confirmLocationChange) window.confirmLocationChange(); });
    await page.waitForTimeout(900);
    const moved = await page.evaluate(() => {
        const warn = document.getElementById('locationWarningModal');
        const it = window.__fakeStore.zoew_scan_history_cod_dod.id_1000_aaa;
        const bc = it && it.barcodes ? it.barcodes.find((b) => b.code === 'BB1') : null;
        return { locker: bc ? bc.locker : null, warnOpen: !!warn && getComputedStyle(warn).display !== 'none' };
    });
    check(moved.locker === 'A5' && !moved.warnOpen, 'បញ្ជាក់ ➜ ផ្លាស់ទីទីតាំងជោគជ័យ', JSON.stringify(moved));

    const listRendered = await page.evaluate(() => document.querySelectorAll('#lockerListTableBody tr').length);
    check(listRendered >= 1, 'បញ្ជីទីតាំង Locker បង្ហាញជួរ', 'rows=' + listRendered);

    console.log('\n=== លុបទាំងអស់ តាមតម្រងថ្ងៃ ===');

    await page.evaluate(() => {
        if (window.switchAppPage) window.switchAppPage('data');
        window.filterDataByDate('today');
    });
    await page.waitForTimeout(300);

    const pinGate = await page.evaluate(() => {
        if (window.requestPinBeforeClearHistory) window.requestPinBeforeClearHistory();
        const open = [...document.querySelectorAll('.modal')].filter((m) => getComputedStyle(m).display !== 'none').map((m) => m.id);
        open.forEach((id) => window.closeModal(id));
        return {
            open,
            live: Object.keys(window.__fakeStore.zoew_scan_history_cod_dod || {}).length
        };
    });
    check(pinGate.open.some((id) => id === 'pinModal' || id === 'pinSetupModal'),
        'លុបទាំងអស់ ➜ ទាមទារ PIN មុនដំណើរការ', JSON.stringify(pinGate));
    check(pinGate.live === 2, 'មុនបញ្ចូល PIN ➜ មិនទាន់លុបអ្វីទេ', JSON.stringify(pinGate));

    await page.evaluate(() => window.clearHistory());
    await page.waitForTimeout(2500);
    const afterClear = await page.evaluate(() => {
        const s = window.__fakeStore;
        return {
            live: Object.keys(s.zoew_scan_history_cod_dod || {}).sort(),
            trash: Object.keys(s.zoew_recently_deleted_cod_dod || {}).sort()
        };
    });
    check(afterClear.live.join(',') === 'id_1001_bbb', 'លុបទាំងអស់ ➜ លុបតែធាតុក្នុងតម្រង «ថ្ងៃនេះ»', JSON.stringify(afterClear));
    check(afterClear.trash.join(',') === 'id_1000_aaa', 'លុបទាំងអស់ ➜ ធាតុថ្ងៃផ្សេងមិនចូលធុងសំរាម', JSON.stringify(afterClear));

    const real = errors.filter((e) => !/net::ERR_FAILED|Failed to load resource|ERR_BLOCKED|ERR_ABORTED/i.test(e));
    check(real.length === 0, 'គ្មានកំហុស runtime ពេលធ្វើអន្តរកម្ម', real.slice(0, 3).join(' | '));

    await ctx.close();
    server.close();
    await browser.close();

    console.log('\n' + (fail === 0 ? 'PASS ' + pass + '/' + pass : 'FAIL ' + fail + ' — page-nav test'));
    process.exit(fail === 0 ? 0 : 1);
})();
