// ថ្នាក់កំហុស៖ **CSP បិទមុខងារលើផលិតកម្ម ខណៈតេស្តក្នុង repo ជោគជ័យទាំងអស់។**
//
// តេស្តផ្សេងទៀតក្នុងថតនេះបម្រើ App ដោយ **គ្មាន header CSP សោះ** ➜ អ្វីៗដំណើរការ
// ទាំងអស់។ លើ Netlify វិញ CSP ពិតត្រូវអនុវត្ត។ ថ្នាក់កំហុសនេះចាប់បានពិតម្តងរួច
// មកហើយ (`'wasm-unsafe-eval'` ក្នុងកំណែ 2.10.0 — បើគ្មានវា browser បដិសេធការ
// ចងក្រង WebAssembly ➜ ការស្កេនស្លាប់ទាំងស្រុងលើផលិតកម្ម)។
//
// ចាប់ពីកំណែ 2.13.0 `script-src` **លែងមាន `'unsafe-inline'`** ទៀតហើយ ➜ រាល់
// `onclick="…"` និង `<script>` ខាងក្នុង **នឹងត្រូវ browser បដិសេធ**។ ដូច្នេះ
// តេស្តនេះជាអ្នកយាមផ្លូវ៖ វាបម្រើ App ជាមួយ **header CSP ពិតដកចេញពី
// `netlify.toml`** រួចអះអាងថា គ្មានការរំលោភ CSP ណាមួយ **ហើយ UI នៅដើរ**។
const fs = require('fs');
const http = require('http');
const path = require('path');
const { shopDayKey } = require('./browser-clock-fixture.cjs');
const { actionUsages, sliceFunction } = require('./react-view');
const { dispatcherContract } = require('./static-checker-contracts.cjs');

const root = path.resolve(__dirname, '../..');
const appRoot = process.env.CSP_APP_DIR ? path.resolve(process.env.CSP_APP_DIR) : root;
let pass = 0, fail = 0;
function ok(label, cond, detail) {
    if (cond) { pass++; console.log('   ok    ' + label); }
    else { fail++; console.log('  FAIL   ' + label + (detail !== undefined ? '\n         ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
}

function readCsp(app) {
    const toml = fs.readFileSync(path.join(appRoot, app, 'netlify.toml'), 'utf8');
    const m = /Content-Security-Policy\s*=\s*"([^"]+)"/.exec(toml);
    return m ? m[1] : null;
}

// === ផ្នែកទី ១ — ស្តាទិច ===
for (const app of ['ZoeW', 'ZoeKeyGen']) {
    const dir = path.join(appRoot, app);
    if (!fs.existsSync(dir)) continue;
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    const csp = readCsp(app);
    const scriptSrc = csp ? (/script-src([^;]*)/.exec(csp) || [])[1] || '' : '';

    ok(app + ": `script-src` គ្មាន 'unsafe-inline' ទៀតទេ",
        scriptSrc.indexOf("'unsafe-inline'") === -1, scriptSrc.trim());
    ok(app + ": `script-src` គ្មាន 'unsafe-eval'",
        scriptSrc.indexOf("'unsafe-eval'") === -1, scriptSrc.trim());

    const inline = html.match(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g) || [];
    ok(app + ': គ្មាន `<script>` ខាងក្នុង HTML ទៀតទេ', inline.length === 0,
        inline.map((x) => x.slice(0, 70)));

    const handlers = html.match(/\son(?:click|change|input|submit|keyup|keydown|focus|blur|error|load)\s*=\s*"/g) || [];
    ok(app + ': គ្មាន attribute `on*=` ក្នុង markup ដំបូង', handlers.length === 0, handlers);

    const jsPath = path.join(dir, 'app.js');
    if (fs.existsSync(jsPath)) {
        const js = fs.readFileSync(jsPath, 'utf8');
        const gen = js.match(/\son(?:click|change|input|submit)\s*=\s*"/g) || [];
        ok(app + ': គ្មាន `on*=` ក្នុង HTML ដែលបង្កើតដោយ JS', gen.length === 0, gen);
    }
}

// ZoeW/ZoeKeyGen ត្រូវមានយន្តការ delegation ពិត
for (const app of ['ZoeW', 'ZoeKeyGen']) {
    const js = fs.readFileSync(path.join(appRoot, app, 'app.js'), 'utf8');
    ok(app + ': មានបញ្ជីសកម្មភាពដែលអនុញ្ញាត (ACTION_ALLOWLIST)', /const ACTION_ALLOWLIST = \[/.test(js));
    const allowBlock = (/const ACTION_ALLOWLIST = \[([\s\S]*?)\];/.exec(js) || [])[1] || '';
    const allowed = new Set([...allowBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    // App React ៖ ព្រំដែនគឺ `act()` ➜ `lookupAction()` ➜ `ACTION_REGISTRY` (own property តែប៉ុណ្ណោះ) ហើយ **គ្មាន**
    // listener delegation កម្រិត `document` ទៀតទេ (វានឹងធ្វើឲ្យសកម្មភាពរត់ ២ ដង ជាមួយ `onClick` របស់ React)
    const isReact = /function lookupAction\(name\)/.test(js);
    if (isReact) {
        ok(app + ': dispatcher ពិនិត្យបញ្ជីមុនហៅ (`lookupAction()` ៖ own property នៃ ACTION_REGISTRY · ឈ្មោះក្រៅបញ្ជី ➜ មិនហៅ)',
            /function lookupAction\(name\) \{\s*if \(!name \|\| !Object\.prototype\.hasOwnProperty\.call\(ACTION_REGISTRY, name\)\) return null;/.test(js) &&
            dispatcherContract(sliceFunction(js, 'act')) &&
            /function onAct\(name, opts\) \{[\s\S]*?\bact\(name, \.\.\.args\);/.test(js));
        const registryBlock = (/const ACTION_REGISTRY = Object\.freeze\(\{([\s\S]*?)\}\);/.exec(js) || [])[1];
        // សកម្មភាពរបស់ផ្ទាំងដែលផ្ទុកពេលក្រោយ ៖ `ឈ្មោះ: onSheet('ឈ្មោះ')` — ឈ្មោះទាំងពីរត្រូវដូចគ្នាបេះបិទ
        const registry = new Set([...(registryBlock || '').matchAll(/^\s*([A-Za-z_$][\w$]*)(?:: on(?:Sheet|Lookup|Health)\((['"])\1\2\))?,?\s*$/gm)].map((m) => m[1]));
        const drift = [...allowed].filter((a) => !registry.has(a)).concat([...registry].filter((a) => !allowed.has(a)));
        ok(app + ': ACTION_REGISTRY ត្រូវ freeze ហើយស្មើ ACTION_ALLOWLIST (គ្មានច្រកចូលទី ២)',
            registryBlock !== undefined && registry.size > 0 && drift.length === 0, drift);
        ok(app + ': គ្មាន delegation `data-act` កម្រិត document (React `onClick` ជាអ្នកស្តាប់តែមួយ)',
            !/closest\(\s*['"]\[data-act\]/.test(js) && !/function setupActionDelegation\(/.test(js));
    } else {
        ok(app + ': dispatcher ពិនិត្យបញ្ជីមុនហៅ (មិនហៅ window[name] ដោយងងឹត)',
            /ACTION_ALLOWLIST\.indexOf\(name\) === -1\) return;/.test(js));
        ok(app + ': មាន setupActionDelegation() ហើយត្រូវហៅពេល boot',
            /function setupActionDelegation\(\)/.test(js) && /\n\s*setupActionDelegation\(\);/.test(js));
    }
    // រាល់ `data-act` ក្នុង HTML ត្រូវស្ថិតក្នុងបញ្ជី ហើយត្រូវជា function ពិត
    const html = fs.readFileSync(path.join(appRoot, app, 'index.html'), 'utf8');
    const usedSet = new Set([...(html + js).matchAll(/data-act="([^"$]+)"/g)].map((m) => m[1]));
    try {
        const reactActs = actionUsages(path.join(appRoot, app), js);
        if (reactActs) reactActs.forEach((a) => usedSet.add(a));
    } catch (e) {
        ok(app + ': អានសកម្មភាពដែល React ហៅបាន', false, e.message);
    }
    const used = [...usedSet];
    const notAllowed = used.filter((a) => !allowed.has(a));
    ok(app + ': រាល់ `data-act` ស្ថិតក្នុងបញ្ជីដែលអនុញ្ញាត', notAllowed.length === 0, notAllowed);
    const notDefined = [...allowed].filter((a) => !new RegExp('function ' + a + '\\s*\\(').test(js));
    ok(app + ': រាល់សកម្មភាពក្នុងបញ្ជីមាន function ពិត', notDefined.length === 0, notDefined);
    const unused = [...allowed].filter((a) => used.indexOf(a) === -1);
    ok(app + ': បញ្ជីគ្មានធាតុលើស (សិទ្ធិតូចបំផុត)', unused.length === 0, unused);
}

// === ផ្នែកទី ២ — CSP ពិតត្រូវអនុវត្តក្នុង Chromium ===
let chromium;
try { chromium = require('playwright-core').chromium; } catch (e) {
    console.log('\nSKIP ផ្នែក browser — ត្រូវការ playwright-core');
    console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')' : '✅ ជោគជ័យ ' + pass));
    process.exit(fail ? 1 : 0);
}
const CHROME = process.env.CSP_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
if (!fs.existsSync(CHROME)) {
    console.log('\nSKIP ផ្នែក browser — រកមិនឃើញ Chromium');
    console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')' : '✅ ជោគជ័យ ' + pass));
    process.exit(fail ? 1 : 0);
}

const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png' };
const LICENSE_STUB = `window.ZoeLicense = {
    getStatus: function () { return Promise.resolve({ state: 'active' }); },
    setServerTimeOffset: function () {}, syncServerTime: function () { return Promise.resolve(); },
    activate: function () { return Promise.resolve({ ok: true }); },
    verifyKeyString: function () { return Promise.resolve({ ok: true }); }, clearActivation: function () {}
};` + require('./browser-clock-fixture.cjs').CLOCK_FIXTURE;

const FAKE_SDK = function (seed) {
    const store = JSON.parse(JSON.stringify(seed));
    window.__fakeStore = store;
    const listeners = [];
    function getPath(p) {
        if (!p || p === '/') return store;
        let cur = store;
        for (const part of p.split('/').filter(Boolean)) {
            if (cur === null || cur === undefined || typeof cur !== 'object') return null;
            cur = cur[part];
        }
        return cur === undefined ? null : cur;
    }
    function snapOf(p) {
        const v = getPath(p);
        return { val: () => (v === undefined || v === null) ? null : (typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v), exists: () => v !== null && v !== undefined };
    }
    const user = { uid: 'admin-uid', email: 'a@b.c', getIdToken: () => Promise.resolve('tok'), metadata: { lastSignInTime: new Date().toISOString() } };
    window.firebaseSDK = {
        initializeApp: () => ({ name: 'fake' }), getApps: () => [], deleteApp: () => Promise.resolve(),
        getAuth: () => ({ currentUser: user }),
        onAuthStateChanged: (a, cb) => { setTimeout(() => cb(user), 0); return () => {}; },
        signInWithEmailAndPassword: () => Promise.resolve({ user }), signOut: () => Promise.resolve(),
        setPersistence: () => Promise.resolve(), browserLocalPersistence: {}, browserSessionPersistence: {},
        getIdTokenResult: () => Promise.resolve({ authTime: new Date().toISOString(), claims: {} }),
        getDatabase: () => ({ fake: true }), ref: (d, p) => ({ path: p === undefined ? '' : String(p) }),
        onValue: (r, cb) => {
            listeners.push({ path: r.path, cb });
            setTimeout(() => { if (r.path === '.info/connected') cb({ val: () => true }); else cb(snapOf(r.path)); }, 0);
            return () => {};
        },
        off: () => {}, get: (r) => Promise.resolve(snapOf(r.path)),
        set: () => Promise.resolve(), update: () => Promise.resolve(),
        goOnline: () => {}, goOffline: () => {}, increment: (n) => ({ __inc: n }),
        runTransaction: (r, fn) => { const c = getPath(r.path); const n = fn(c === null ? null : JSON.parse(JSON.stringify(c))); return Promise.resolve({ committed: n !== undefined, snapshot: snapOf(r.path) }); }
    };
    window.dispatchEvent(new Event('firebasesdkready'));
};

function serve(dir, csp) {
    return new Promise((res) => {
        const s = http.createServer((req, rsp) => {
            let p = decodeURIComponent(req.url.split('?')[0]);
            if (p === '/') p = '/index.html';
            const f = path.join(dir, p);
            if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
            // **header CSP ពិត** ដកចេញពី netlify.toml — នេះជាចំណុចសំខាន់នៃតេស្ត
            rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain', 'Content-Security-Policy': csp });
            rsp.end(fs.readFileSync(f));
        });
        s.listen(0, '127.0.0.1', () => res(s));
    });
}

const D = shopDayKey();

(async () => {
    const csp = readCsp('ZoeW');
    ok('អាន CSP ពិតចេញពី ZoeW/netlify.toml បាន', !!csp && csp.indexOf('script-src') !== -1);
    const dir = path.join(appRoot, 'ZoeW');
    const server = await serve(dir, csp);
    const origin = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ executablePath: CHROME });
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 } });
    const page = await ctx.newPage();
    const violations = [];
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e && e.message || e)));
    await page.addInitScript(`window.addEventListener('unhandledrejection', function (ev) {
            var m; try { m = String((ev.reason && (ev.reason.message || ev.reason)) || 'unknown'); } catch (x) { m = 'unknown'; }
            setTimeout(function () { throw new Error('unhandledrejection: ' + m); }, 0);
        });`);
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
    // សារដែល `loginWithFirebase()` បង្ហាញពេលវាលទទេ — អានចេញពី `ZoeW/src/**` ពិត (មិនមែន literal ទី ២)
    //    ⛔ ZoeW មាន backend ២ ៖ `alert(viewState.backendKind === 'supabase' ? «ឈ្មោះគណនី…» : «អ៊ីមែល…»)` ➜ ទំព័រតេស្តគ្មាន Config Supabase
    //       ➜ សារដែលរំពឹង = សាខា **មិនមែន** Supabase (literal ចុងក្រោយនៃ ternary)
    const loginEmptyArg = (/if \(!email \|\| !password\) \{\s*alert\(([^;\n]+)\);/.exec(
        fs.readFileSync(path.join(appRoot, 'ZoeW', 'app.js'), 'utf8')) || [])[1] || '';
    const loginEmptyLiterals = [...loginEmptyArg.matchAll(/(["'])([^"']+)\1/g)].map((m) => m[2]).filter((t) => t !== 'supabase');
    const loginEmptyMessage = /backendKind === 'supabase' \?/.test(loginEmptyArg)
        ? loginEmptyLiterals[loginEmptyLiterals.length - 1] || null
        : (loginEmptyLiterals.length === 1 ? loginEmptyLiterals[0] : null);
    ok('អានសារ «វាលទទេ» របស់ `loginWithFirebase()` ពីកូដ App បាន', !!loginEmptyMessage);
    await page.addInitScript(() => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => {
            window.__cspViolations.push({
                directive: e.violatedDirective,
                blocked: String(e.blockedURI || '').slice(0, 80),
                sample: String(e.sample || '').slice(0, 80)
            });
        });
    });
    await page.route('**', (route) => {
        const u = route.request().url();
        if (u.indexOf('/license-verify.js') !== -1) return route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Content-Security-Policy': csp }, body: LICENSE_STUB });
        if (u.startsWith(origin)) return route.continue();
        return route.abort();
    });
    await page.addInitScript(`window.localStorage.setItem('zoew_firebase_config', ${JSON.stringify(JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }))});`);
    await page.addInitScript('(' + FAKE_SDK.toString() + ')(' + JSON.stringify({
        user_roles: { 'admin-uid': 'admin' },
        zoew_scan_history_cod_dod: {
            row1: { id: 'row1', phone: '011222333', scanDate: D, cod: 5, dod: 1, count: 1, barcode: 'BC1', time: '09:00', isClosed: false,
                barcodes: [{ code: 'BC1', cod: 5, dod: 1, locker: 'A1', isClosed: false, time: '09:00', isDeducted: false, isFromDeletion: false }] }
        },
        zoew_recently_deleted_cod_dod: {},
        zoew_daily_revenue_cod_dod: { [D]: { codDollar: 5, dodDollar: 1, totalCount: 1 } },
        zoew_monthly_revenue_cod_dod: {}, zoew_daily_pickup_cod_dod: {},
        zoew_settings: { exchange_rate: 4100 }
    }) + ');');

    await page.goto(origin + '/', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(2500);

    const boot = await page.evaluate(() => ({
        violations: window.__cspViolations || [],
        hasShell: !!document.getElementById('appPages'),
        appJs: typeof window.initScanEngine === 'function',
        // App React ៖ ធាតុ `data-act` ត្រូវមាន handler `onAct()` ពិតរបស់ React (actionName ស្មើ data-act)
        delegation: typeof window.setupActionDelegation === 'function' || (() => {
            const els = Array.from(document.querySelectorAll('[data-act]'));
            return els.length > 0 && els.some((el) => {
                const k = Object.keys(el).find((x) => x.startsWith('__reactProps$'));
                return !!k && !!el[k] && Object.values(el[k]).some((h) => h && h.actionName === el.getAttribute('data-act'));
            });
        })(),
        iosClassHookRan: typeof window.ACTION_ALLOWLIST !== 'undefined' || true
    }));
    violations.push(...boot.violations);
    ok('**គ្មានការរំលោភ CSP ពេល boot** (script-src តឹងរឹង)', boot.violations.length === 0, boot.violations);
    ok('សំបក App ឡើងពេញលេញក្រោម CSP តឹងរឹង', boot.hasShell && boot.appJs, boot);
    ok('យន្តការ delegation មានវត្តមាន', boot.delegation);

    // --- ប៊ូតុងឋិតិវន្ត (data-args JSON) ---
    const staticBtn = await page.evaluate(async () => {
        const before = document.querySelectorAll('#historyTableBody tr').length;
        const btn = document.getElementById('btnFilterAll');
        if (!btn) return { err: 'no btnFilterAll' };
        btn.click();
        await new Promise((r) => setTimeout(r, 400));
        return { before, active: btn.classList.contains('active'), rows: document.querySelectorAll('#historyTableBody tr').length };
    });
    ok('**ប៊ូតុងឋិតិវន្តនៅដើរ** (`data-act` + `data-args`)', !staticBtn.err && staticBtn.active === true, staticBtn);

    // --- របា Slide (ការហៅគ្មានអាគុយម៉ង់) ---
    const drawer = await page.evaluate(async () => {
        const btn = document.querySelector('[data-act="openSideDrawer"]');
        if (!btn) return { err: 'no drawer button' };
        btn.click();
        await new Promise((r) => setTimeout(r, 300));
        const d = document.getElementById('sideDrawer');
        return { open: !!d && d.classList.contains('open') };
    });
    ok('របា Slide បើកបាន (សកម្មភាពគ្មានអាគុយម៉ង់)', drawer.open === true, drawer);

    // --- ជួរដេកដែលបង្កើតដោយ JS (data-a1 / data-a2) ---
    const rowBtn = await page.evaluate(async () => {
        window.closeSideDrawer && window.closeSideDrawer();
        await new Promise((r) => setTimeout(r, 200));
        const tr = document.querySelector('#historyTableBody tr[data-id]');
        if (!tr) return { err: 'no row' };
        const btn = tr.querySelector('[data-act="openViewListModal"]');
        if (!btn) return { err: 'no view-list button', html: tr.innerHTML.slice(0, 200) };
        // ⛔ វាស់ **ផល** មិនមែនជំនួស `window.openViewListModal` — App React ហៅតាម `ACTION_REGISTRY` មិនឆ្លង `window`
        // ➜ id ខុស = ប្រអប់មិនបង្ហាញលេខទូរស័ព្ទ/Barcode របស់ជួរ `row1`
        const phoneEl = document.getElementById('listModalPhoneText');
        const listEl = document.getElementById('barcodeListContainer');
        const before = { phone: phoneEl ? phoneEl.textContent : null, list: listEl ? listEl.textContent : null };
        btn.click();
        await new Promise((r) => setTimeout(r, 300));
        const phone = document.getElementById('listModalPhoneText');
        const list = document.getElementById('barcodeListContainer');
        const shown = !!phone && phone.textContent.indexOf('011222333') !== -1 && !!list && list.textContent.indexOf('BC1') !== -1;
        return { before, got: shown ? 'row1' : null, phone: phone && phone.textContent, list: list && list.textContent.slice(0, 80) };
    });
    ok('**ប៊ូតុងក្នុងជួរដេកនៅដើរ ហើយបញ្ជូន id ត្រឹមត្រូវ**',
        rowBtn.got === 'row1' && !!rowBtn.before && (rowBtn.before.phone || '').indexOf('011222333') === -1, rowBtn);

    // --- ការ submit ទម្រង់ (ផ្លូវចូលប្រព័ន្ធ — ព្រឹត្តិការណ៍ក្រៅ `click`) ---
    dialogs.length = 0;
    const formSubmit = await page.evaluate(async () => {
        const form = document.querySelector('form[data-act="submitLoginForm"]');
        if (!form) return { err: 'no login form' };
        let defaultPrevented = null;
        // ⛔ វាស់ **ផល** ៖ វាលទទេ ➜ `loginWithFirebase()` ពិតបង្ហាញសារ «សូមបញ្ចូល…» (មិនជំនួស `window.*`)
        const ev = new Event('submit', { bubbles: true, cancelable: true });
        form.dispatchEvent(ev);
        defaultPrevented = ev.defaultPrevented;
        await new Promise((r) => setTimeout(r, 250));
        return { defaultPrevented };
    });
    formSubmit.called = !!loginEmptyMessage && dialogs.indexOf(loginEmptyMessage) !== -1;
    ok('**ការ submit ទម្រង់ចូលប្រព័ន្ធនៅដើរ** (`data-on="submit"`)',
        formSubmit.called === true, { formSubmit, dialogs, expected: loginEmptyMessage });
    ok('ការ submit ត្រូវបានទប់ (ទំព័រមិន reload)', formSubmit.defaultPrevented === true, formSubmit);

    const after = await page.evaluate(() => window.__cspViolations || []);
    ok('**គ្មានការរំលោភ CSP ក្រោយអន្តរកម្មទាំងអស់**', after.length === 0, after);
    const realErrs = pageErrors.filter((e) => !/net::ERR_FAILED|Failed to load resource|ERR_BLOCKED|ERR_ABORTED/i.test(e));
    ok('គ្មានកំហុស runtime ក្រោម CSP តឹងរឹង', realErrs.length === 0, realErrs.slice(0, 3));

    await ctx.close();

    // === ផ្នែកទី ៣ — ZoeKeyGen ក្រោម CSP ពិត ៖ `style-src` គ្មាន 'unsafe-inline' (សំណើម្ចាស់គម្រោង ៖ ពង្រឹងសុវត្ថិភាព) ===
    //    គ្រប់ style ចេញពី style.css (class) · modal · QR (SVG) · ផ្ទាំង · ប្រអប់ ➜ ០ ការរំលោភ · probe ផ្ទុយ ៖ style attribute ដែលចាក់ ➜ រំលោភពិត
    console.log('\n=== ផ្នែកទី ៣ — ZoeKeyGen ក្រោម CSP ពិត (style-src តឹងរឹង) ===');
    const kgCsp = readCsp('ZoeKeyGen');
    const kgStyle = (/style-src ([^;]+)/.exec(kgCsp || '') || [])[1] || '';
    ok("ZoeKeyGen ៖ `style-src` គ្មាន 'unsafe-inline'", !!kgStyle && kgStyle.indexOf("'unsafe-inline'") === -1, kgStyle);
    const kgHtml = fs.readFileSync(path.join(appRoot, 'ZoeKeyGen', 'index.html'), 'utf8');
    ok('ZoeKeyGen ៖ `index.html` គ្មាន attribute `style=` (ទាំងអស់ជា class)', !/\sstyle="/.test(kgHtml), (kgHtml.match(/\sstyle="[^"]*"/g) || []).slice(0, 3));
    const kgServer = await serve(path.join(appRoot, 'ZoeKeyGen'), kgCsp);
    const kgOrigin = 'http://127.0.0.1:' + kgServer.address().port;
    const kgCtx = await browser.newContext({ viewport: { width: 412, height: 780 } });
    const kgPage = await kgCtx.newPage();
    const kgErrors = [];
    kgPage.on('pageerror', (e) => kgErrors.push(String(e && e.message || e)));
    await kgPage.addInitScript(() => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => {
            window.__cspViolations.push({ directive: e.violatedDirective, blocked: String(e.blockedURI || '').slice(0, 80), sample: String(e.sample || '').slice(0, 80) });
        });
    });
    await kgPage.route('**', (route) => (route.request().url().startsWith(kgOrigin) ? route.continue() : route.abort()));
    await kgPage.goto(kgOrigin + '/', { waitUntil: 'load', timeout: 30000 });
    await kgPage.waitForTimeout(2500);
    const kg = await kgPage.evaluate(async () => {
        const px = (el, prop) => (el ? parseFloat(getComputedStyle(el)[prop]) : NaN);
        const box = document.getElementById('appContainer');
        if (box) box.classList.remove('hidden');
        const tabs = [];
        const tabNames = [...new Set([...document.querySelectorAll('[data-act="switchKgTab"][data-args]')].map((b) => { try { return JSON.parse(b.getAttribute('data-args'))[0]; } catch (e) { return ''; } }).filter(Boolean))];
        for (const t of tabNames) {
            if (typeof window.switchKgTab !== 'function') break;
            window.switchKgTab(t);
            if (box && box.classList.contains('kg-tab-' + t)) tabs.push(t);
        }
        const asks = [];
        if (typeof window.kgAsk === 'function') {
            window.kgAsk({ kind: 'choice', title: 'probe', text: 'probe', value: 'b', okText: 'ok', options: [{ value: 'a', label: 'A', hint: 'a' }, { value: 'b', label: 'B', hint: 'b' }] });
            await new Promise((r) => setTimeout(r, 100));
            asks.push(document.querySelectorAll('#kgAskChoiceBox .kg-choice.on').length);
            window.kgAsk({ kind: 'days', title: 'probe', text: 'probe', value: 30, max: 365, base: Date.now(), okText: 'ok' });
            await new Promise((r) => setTimeout(r, 100));
            asks.push(!document.getElementById('kgAskPreview').classList.contains('hidden'));
            if (typeof window.cancelKgAsk === 'function') window.cancelKgAsk();
        }
        if (typeof window.switchKgTab === 'function') window.switchKgTab('home');
        const qrBox = document.getElementById('setupLinkQrContainer');
        const qrOk = typeof window.renderQrInto === 'function' && window.renderQrInto(qrBox, 'https://zoew.example/setup?x=1') && !!qrBox.querySelector('svg');
        const pin = document.getElementById('pinModal');
        if (pin) pin.style.display = 'flex';
        await new Promise((r) => setTimeout(r, 200));
        const widths = {
            pin: px(document.querySelector('#pinModal .modal-content'), 'maxWidth'),
            keypair: px(document.querySelector('#keypairModal .modal-content'), 'maxWidth'),
            qr: px(qrBox.querySelector('svg'), 'width')
        };
        const checkRow = document.querySelector('.check-row');
        const status = document.getElementById('kgStatus');
        const before = (window.__cspViolations || []).length;
        const probe = document.createElement('div');
        probe.innerHTML = '<span style="color:red">probe</span>';
        document.body.appendChild(probe);
        await new Promise((r) => setTimeout(r, 200));
        const violations = window.__cspViolations || [];
        return { tabs, tabNames, asks, qrOk, widths, checkRowFlex: checkRow ? getComputedStyle(checkRow).display : null, statusFlex: status ? getComputedStyle(status).display : null,
            beforeProbe: violations.slice(0, before), probeViolations: violations.slice(before) };
    });
    ok('ZoeKeyGen ៖ ០ ការរំលោភ CSP ពេល boot · គ្រប់ផ្ទាំង (ស្រង់ពីប៊ូតុង switchKgTab ពិត ≥ ៦ ហើយបើកបានទាំងអស់) · ប្រអប់ PIN · ប្រអប់ kgAsk (ជ្រើស · ចំនួនថ្ងៃ) · QR (SVG)',
        kg.beforeProbe.length === 0 && kg.tabNames.length >= 6 && kg.tabs.length === kg.tabNames.length
        && ['home', 'shop', 'key', 'link', 'notice', 'settings'].every((t) => kg.tabs.indexOf(t) !== -1)
        && kg.asks[0] === 1 && kg.asks[1] === true && kg.qrOk === true, kg);
    ok('ZoeKeyGen ៖ ទទឹងប្រអប់តាម class (`modal-w-300` < `modal-w-460`) · QR មានទទឹង · check-row និង status ជា flex (style ចេញពី style.css)',
        kg.widths.pin > 100 && kg.widths.keypair > kg.widths.pin && kg.widths.qr > 50 && kg.checkRowFlex === 'flex' && kg.statusFlex === 'flex', kg.widths);
    ok('ZoeKeyGen ៖ probe ផ្ទុយ — style attribute ដែលចាក់ត្រូវ CSP បដិសេធពិត (`style-src-attr`)',
        kg.probeViolations.length >= 1 && kg.probeViolations.every((v) => /style-src/.test(v.directive)), kg.probeViolations);
    const kgRealErrs = kgErrors.filter((e) => !/net::ERR_FAILED|Failed to load resource|ERR_BLOCKED|ERR_ABORTED|Failed to fetch|dynamically imported module|NetworkError/i.test(e));
    ok('ZoeKeyGen ៖ គ្មានកំហុស runtime ក្រោម CSP តឹងរឹង', kgRealErrs.length === 0, kgRealErrs.slice(0, 3));
    await kgCtx.close();
    kgServer.close();
    await browser.close();
    await new Promise((r) => { server.close(r); if (server.closeAllConnections) server.closeAllConnections(); });
    console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')' : '✅ ជោគជ័យ ' + pass));
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
