const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` និង
// `checker-coverage.js` បញ្ជាក់បានថា checker នេះពិតជាអានកូដមែន។
const root = process.env.KEYLIST_APP_DIR ? path.resolve(process.env.KEYLIST_APP_DIR) : path.resolve(__dirname, '../..');
const APP_FILE = process.env.KEYLIST_APP_JS || path.join(root, 'ZoeKeyGen/app.js');

function realLicenseAppCodeDecl(source) {
    const m = source.match(/^const LICENSE_APP_CODE = '[A-Z]+';$/m);
    if (!m) throw new Error('not found: const LICENSE_APP_CODE ក្នុង ZoeKeyGen/app.js');
    return m[0];
}

// ⛔ ស្លាក និងថេរកៅអីត្រូវ **ស្រង់ចេញពីកូដ ship ពិត** មិនមែនចម្លងមកទីនេះ ៖
//    ច្បាប់ចម្លងក្នុង sandbox ធ្វើឲ្យតេស្តវាស់អ្វីដែលវាសរសេរខ្លួនឯង។
function realDecl(source, name) {
    const m = source.match(new RegExp('^(?:const|let) ' + name + ' = .*;$', 'm'));
    if (!m) throw new Error('not found: const ' + name + ' ក្នុង ZoeKeyGen/app.js');
    return m[0];
}

function sliceFns(src, names) {
    return names.map((name) => {
        let start = src.indexOf('function ' + name + '(');
        if (start === -1) throw new Error('not found: ' + name);
        if (src.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
        let depth = 0, i = src.indexOf('{', start), started = false;
        for (; i < src.length; i++) {
            if (src[i] === '{') { depth++; started = true; }
            else if (src[i] === '}') { depth--; if (started && depth === 0) { i++; break; } }
        }
        return src.slice(start, i);
    }).join('\n\n');
}

const APP = (fs.readFileSync(APP_FILE, 'utf8')
    .match(/^const LICENSE_APP_CODE = '([A-Z]+)';$/m) || [])[1];

let pass = 0, fail = 0;
function ok(label, cond, detail) {
    if (cond) { console.log('   ok    ' + label); pass++; }
    else { console.log('  FAIL   ' + label + (detail !== undefined ? '  got: ' + JSON.stringify(detail) : '')); fail++; }
}

// model · serial ក្នុងកៅអី (`meta`) ៖ function ថ្មី ➜ ស្រង់តែពេលមាន ហើយការអះអាងខាងក្រោមធ្លាក់ពេលអវត្តមាន (មិនគាំង checker)
const SEAT_META_FNS = ['seatMetaText', 'seatMetaOf', 'seatDeviceLabel'];

async function build(publicData, metaData, seatData) {
    const src = fs.readFileSync(APP_FILE, 'utf8');
    const log = { rendered: null, html: '' };
    const tbody = { innerHTML: '' };
    const snap = (val) => ({ exists: () => val !== null && val !== undefined, val: () => val });

    const sandbox = {
        console, Promise, Error, JSON, Object, Array, Date, Number, String, Boolean, isNaN,
        setTimeout, clearTimeout,
        document: { getElementById: (id) => (id === 'keyListBody' ? tbody : null) },
        window: {},
        db: {},
        fb: {
            ref: (d, p) => ({ path: p }),
            // ⛔ ត្រូវបំបែកតាម path ពិត ៖ `license_seats` ជា node ទី ៣ ➜ ការ
            //    ត្រឡប់ meta ជំនួសវា ធ្វើឲ្យស្លាកឧបករណ៍វាស់អ្វីផ្សេង។
            get: (ref) => {
                if (ref.path === 'license_keys') return Promise.resolve(snap(publicData));
                if (ref.path === 'license_keys_meta') return Promise.resolve(snap(metaData));
                if (seatData === 'fail') return Promise.reject(new Error('permission denied'));
                return Promise.resolve(snap(seatData === undefined ? null : seatData));
            }
        },
        __log: log
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(realLicenseAppCodeDecl(src), ctx);
    vm.runInContext([realDecl(src, 'APP_LABELS'), realDecl(src, 'LICENSE_SEAT_SLOT_NAMES'),
        realDecl(src, 'LICENSE_SEAT_MAX')].join('\n'), ctx);
    // បញ្ជីជាកាត ៖ ថេរ · តម្រង · កាតបើក ស្រង់ពីកូដ ship ពិត (មិនចម្លង)
    vm.runInContext(['KG_SOON_MS', 'kgOpenItems', 'keyListFilter', 'keyListBodyReady', 'secureKeyStore', 'SECURE_KEY_LOCKED_TEXT', 'SECURE_KEY_WHY'].filter((n) => new RegExp('^(?:const|let) ' + n + ' = ', 'm').test(src)).map((n) => realDecl(src, n)).join('\n'), ctx);
    vm.runInContext(`
        var keyListCache = [];
        var keyListSessionGeneration = 0;
        var seatReadFailed = false;
        function withTimeout(p) { return p; }
        function getServerNow() { return 0; }
        function renderKeyListStub() { __log.rendered = keyListCache; }
        function refreshKgStatus() {}
        function startSecureKeyReads() {}
    `, ctx);
    vm.runInContext(sliceFns(src, ['seatLimitOf', 'seatDevicesOf', 'refreshKeyList', 'renderKeyList', 'escapeHtml']
        .concat(['secureKeyStoreNow', 'isSecureKeyRow', 'keyRowTruth', 'keyRowCategory', 'kgSearchText', 'kgSetFilterChips', 'kgDateText', 'kgDaysLeftText', 'khmerNumber'].filter((n) => src.includes('function ' + n + '(')))
        .concat(SEAT_META_FNS.filter((n) => src.includes('function ' + n + '(')))), ctx);
    vm.runInContext('const __origRender = renderKeyList;', ctx);
    await vm.runInContext('refreshKeyList()', ctx);
    log.rendered = ctx.keyListCache;
    log.html = tbody.innerHTML;
    log.seatReadFailed = ctx.seatReadFailed;
    return log;
}

const consistent = {
    [APP]: { KKKKKKKKKKKKKKKK: { expiresAt: 2000, revoked: true } }
};
const activeKey = {
    [APP]: { KKKKKKKKKKKKKKKK: { expiresAt: 2000, revoked: false } }
};
const singleApp = { [APP]: { K2: { expiresAt: 3000, revoked: false } } };
const meta = { [APP]: { KKKKKKKKKKKKKKKK: { issuedAt: 5, scope: 'ALL', note: 'ហាង A' }, K2: { issuedAt: 4, scope: APP, note: 'ហាង B' } } };

(async () => {
    console.log('===== ZoeKeyGen key list: buckets must not be collapsed =====');

    let r = await build(consistent, meta);
    let row = r.rendered[0];
    ok('ស្ថានភាពដូចគ្នា ➜ មិនរាយការណ៍ថាមិនត្រូវគ្នា', row.inconsistent === false, row.inconsistent);
    ok('revoked ត្រឹមត្រូវ', row.revoked === true, row.revoked);
    ok('expiresAt ត្រឹមត្រូវ', row.expiresAt === 2000, row.expiresAt);
    ok('meta នៅតែ merge (note/scope/issuedAt)',
        row.note === 'ហាង A' && row.scope === 'ALL' && row.issuedAt === 5, { n: row.note, s: row.scope, i: row.issuedAt });
    ok('paths មាន App តែមួយ', JSON.stringify(row.paths) === JSON.stringify([APP]), row.paths);
    ok('រក្សាតម្លៃដើមតាម App', !!row.perApp && row.perApp[APP].revoked === true,
        row.perApp ? { app: row.perApp[APP].revoked } : 'perApp បាត់');

    r = await build(activeKey, meta);
    row = r.rendered[0];
    ok('Key មិនទាន់ Revoke ➜ revoked = false', row.revoked === false, row.revoked);
    ok('Key មិនទាន់ Revoke ➜ គ្មានផ្លាកព្រមាន', r.html.indexOf('មិនត្រូវគ្នា') === -1);

    // ⛔ no compat before launch: fields left on a public `license_keys` node (vanilla-era shape) are never read as metadata;
    // only `license_keys_meta` is (the public node carries expiresAt · revoked · maxDevices).
    const legacyOnly = {
        [APP]: { K3: { expiresAt: 4000, revoked: false, note: 'ហាង ចាស់', issuedAt: 9, scope: APP, createdBy: 'a@x.com' } }
    };
    r = await build(legacyOnly, {});
    row = r.rendered[0];
    ok('⛔ វាលក្នុង Key សាធារណៈមិនត្រូវអានជា metadata (note · issuedAt · createdBy)', row.note === undefined && row.issuedAt === undefined && row.createdBy === undefined,
        { n: row.note, i: row.issuedAt, c: row.createdBy });
    ok('scope ពីផ្លូវ App (មិនមែនពីវាលសាធារណៈ)', row.scope === APP, row.scope);
    ok('ហើយ note សាធារណៈមិនបង្ហាញក្នុងតារាង', r.html.indexOf('ហាង ចាស់') === -1);

    r = await build(singleApp, meta);
    row = r.rendered[0];
    ok('Key មួយ App ➜ មិនរាយការណ៍ថាមិនត្រូវគ្នា', row.inconsistent === false, row.inconsistent);
    ok('Key មួយ App ➜ paths មួយ', JSON.stringify(row.paths) === JSON.stringify([APP]), row.paths);
    ok('Key មួយ App ➜ គ្មានផ្លាកព្រមាន', r.html.indexOf('មិនត្រូវគ្នា') === -1);

    const specialIds = JSON.parse('{"' + APP + '":{"__proto__":{"expiresAt":4000,"revoked":false},"constructor":{"expiresAt":5000,"revoked":true},"toString":{"expiresAt":6000,"revoked":false}}}');
    r = await build(specialIds, {});
    ok('Firebase key ដែលដូចឈ្មោះ prototype មិនធ្វើឲ្យបញ្ជីគាំង', r.rendered.length === 3, r.rendered);
    ok('ID ពិសេសទាំងអស់នៅជាធាតុឯករាជ្យក្នុងបញ្ជី',
        ['__proto__', 'constructor', 'toString'].every((id) => r.rendered.some((entry) => entry.id === id)), r.rendered);
    ok('ID ពិសេសនៅអាចបង្ហាញ និងបញ្ជូនទៅប៊ូតុងបាន',
        ['__proto__', 'constructor', 'toString'].every((id) => r.html.includes('data-key-id="' + id + '"')), r.html);

    // ── ស្លាកឧបករណ៍ ៖ សាលក្រម ៣ ដែលមិនត្រូវលាយគ្នា ──────────────────
    // ⛔ «អានមិនបាន» មិនត្រូវបង្ហាញជា «ទំនេរ» ទេ — នោះនឹងធ្វើឲ្យអ្នកលក់
    //    ជឿថា Key ទំនេរ ហើយចេញវាឲ្យអតិថិជនទី ២ (ច្បាប់ «មិនអាច
    //    ផ្ទៀងផ្ទាត់ ≠ ខុស» លើផ្ទៃថ្មី)។
    r = await build(activeKey, meta, null);
    ok('គ្មានកៅអី ➜ ស្លាក «ទំនេរ»', r.html.includes('📱 ទំនេរ (0/1)') && !r.html.includes('📱 1/1'), r.html.slice(0, 200));

    r = await build(activeKey, meta, { [APP]: { KKKKKKKKKKKKKKKK: { d1: { device: 'DEVICEAAAAAAAAAAAAAA', at: 1700000000000 } } } });
    ok('មានកៅអី ➜ ស្លាករាយ ១/១', r.html.includes('📱 1/1') && r.html.indexOf('ទំនេរ') === -1, r.html.slice(0, 200));
    ok('ហើយ row ផ្ទុកឧបករណ៍', !!(r.rendered[0] && r.rendered[0].seatDevices
        && r.rendered[0].seatDevices.length === 1
        && r.rendered[0].seatDevices[0].device === 'DEVICEAAAAAAAAAAAAAA'), r.rendered[0] && r.rendered[0].seatDevices);
    ok('⛔ លេខសម្គាល់ឧបករណ៍ពេញ មិនឡើងដល់ DOM', r.html.indexOf('DEVICEAAAAAAAAAAAAAA') === -1);

    // ── ⛔ model · serial (`meta`) ៖ អ្នកលក់ឃើញថាកៅអីណាជាទូរស័ព្ទណា (សំណើម្ចាស់គម្រោង) ─────────────
    //    meta មកពី client គ្មាន auth ➜ ជាអត្ថបទមិនទុកចិត្ត ➜ escape · «-» = គ្មាន · ⛔ លេខសម្គាល់កៅអីពេញនៅតែមិនដល់ DOM
    {
        const appSrc = fs.readFileSync(APP_FILE, 'utf8');
        ok('មាន ' + SEAT_META_FNS.join(' · ') + ' ក្នុង ZoeKeyGen', SEAT_META_FNS.every((n) => appSrc.includes('function ' + n + '(')),
            SEAT_META_FNS.filter((n) => !appSrc.includes('function ' + n + '(')));
        const metaSeats = { [APP]: { KKKKKKKKKKKKKKKK: {
            d1: { device: 'DEVICEAAAAAAAAAAAAAA', at: 1700000000000, meta: { model: 'Samsung SM-A546E', platform: 'Android 14', serial: '1a2b3c4d5e6f7890', at: 1 } },
            d2: { device: 'DEVICEBBBBBBBBBBBBBB', at: 1700000000000, meta: { model: '<img src=x onerror=alert(1)>', platform: '-', serial: 'abcd', at: 1 } },
            d3: { device: 'DEVICECCCCCCCCCCCCCC', at: 1700000000000 }
        } } };
        const rm = await build({ [APP]: { KKKKKKKKKKKKKKKK: { expiresAt: 2000, revoked: false, maxDevices: 3 } } }, meta, metaSeats);
        const lines = rm.html.match(/class="seat-device-line"/g) || [];
        ok('កៅអីនីមួយៗមានបន្ទាត់មើលឃើញ (មិនមែនតែ title ដែលទូរស័ព្ទមើលមិនឃើញ) ៖ ៣', lines.length === 3, lines.length);
        ok('⛔ បន្ទាត់ d1 ៖ model · platform · serial', ['Samsung SM-A546E', 'Android 14', '1a2b3c4d5e6f7890'].every((t) => rm.html.includes(t)), rm.html.slice(0, 400));
        const seatLines = (rm.html.match(/<div class="seat-device-line">[^<]*<\/div>/g) || []);
        ok('⛔ សំណើម្ចាស់គម្រោង ៖ បន្ទាត់កៅអី (model · serial) គ្មាន emoji', seatLines.length === 3 && seatLines.every((l) => !/\p{Extended_Pictographic}/u.test(l)), seatLines.join(' | '));
        ok('serial មានស្លាក «Serial» (មិនមែនលេខទទេ)', seatLines.some((l) => l.includes('Serial 1a2b3c4d5e6f7890')), seatLines.join(' | '));
        ok('⛔ meta ជា HTML ➜ escape (គ្មាន <img ក្នុង DOM)', rm.html.includes('&lt;img') && !rm.html.includes('<img'), rm.html.slice(0, 400));
        ok('platform «-» ➜ មិនបង្ហាញ', !/· - ·/.test(rm.html));
        ok('កៅអីគ្មាន meta ➜ ID ៦ តួ + «…»', rm.html.includes('ID DEVICE…'));
        ok('⛔ លេខសម្គាល់ឧបករណ៍ពេញ (៣ កៅអី) មិនឡើងដល់ DOM', ['DEVICEAAAAAAAAAAAAAA', 'DEVICEBBBBBBBBBBBBBB', 'DEVICECCCCCCCCCCCCCC'].every((d) => rm.html.indexOf(d) === -1));
    }

    // ── ពិដានច្រើនឧបករណ៍ ៖ ស្លាកត្រូវរាយ n/max ពិត ────────────────────
    // ⛔ ការរាប់ត្រូវឈរក្នុងពិដាន ៖ slot ក្រៅពិដាន **មិនត្រូវរាប់** បើអត់
    //    អ្នកលក់ដែលបន្ថយពិដាន នឹងឃើញលេខធំជាងអ្វីដែល server ទទួល។
    const multiKey = { [APP]: { KKKKKKKKKKKKKKKK: { expiresAt: 2000, revoked: false, maxDevices: 3 } } };
    r = await build(multiKey, meta, { [APP]: { KKKKKKKKKKKKKKKK: {
        d1: { device: 'DEVICEAAAAAAAAAAAAAA', at: 1700000000000 },
        d2: { device: 'DEVICEBBBBBBBBBBBBBB', at: 1700000000000 }
    } } });
    ok('ពិដាន ៣ ជាមួយឧបករណ៍ ២ ➜ ស្លាករាយ 2/3', r.html.indexOf('2/3') !== -1, r.html.slice(0, 300));
    ok('ហើយ row ផ្ទុកឧបករណ៍ទាំង ២', r.rendered[0] && r.rendered[0].seatDevices.length === 2, r.rendered[0] && r.rendered[0].seatDevices);
    ok('⛔ លេខសម្គាល់ឧបករណ៍ទី ២ ក៏មិនឡើងដល់ DOM ដែរ', r.html.indexOf('DEVICEBBBBBBBBBBBBBB') === -1);

    r = await build({ [APP]: { KKKKKKKKKKKKKKKK: { expiresAt: 2000, revoked: false, maxDevices: 1 } } }, meta, { [APP]: { KKKKKKKKKKKKKKKK: {
        d1: { device: 'DEVICEAAAAAAAAAAAAAA', at: 1700000000000 },
        d2: { device: 'DEVICEBBBBBBBBBBBBBB', at: 1700000000000 }
    } } });
    ok('⛔ slot ក្រៅពិដាន មិនត្រូវរាប់ (បន្ថយពិដាន ➜ 1/1)', r.html.indexOf('1/1') !== -1, r.html.slice(0, 300));

    // ⛔ ទិសផ្ទុយ ៖ ពិដានមិនត្រឹមត្រូវ ➜ ធ្លាក់ចុះទៅ ១ មិនមែនបើកចំហ
    r = await build({ [APP]: { KKKKKKKKKKKKKKKK: { expiresAt: 2000, revoked: false, maxDevices: 99 } } }, meta, { [APP]: { KKKKKKKKKKKKKKKK: {
        d1: { device: 'DEVICEAAAAAAAAAAAAAA', at: 1700000000000 }
    } } });
    ok('⛔ ពិដានលើសជួរ ➜ clamp ត្រឹមចំនួន slot ពិត',
        r.rendered[0] && r.rendered[0].maxDevices <= 5, r.rendered[0] && r.rendered[0].maxDevices);

    r = await build(activeKey, meta, 'fail');
    ok('⛔ អាន license_seats មិនបាន ➜ «ពិនិត្យមិនបាន» មិនមែន «ទំនេរ»',
        r.html.indexOf('ពិនិត្យមិនបាន') !== -1 && r.html.indexOf('ទំនេរ') === -1, r.html.slice(0, 300));
    ok('ហើយទង់ត្រូវលើកឡើង', r.seatReadFailed === true, r.seatReadFailed);
    ok('⛔ ការធ្លាក់នោះមិនបំផ្លាញបញ្ជី Key', Array.isArray(r.rendered) && r.rendered.length === 1, r.rendered && r.rendered.length);

    // ── អ្នកសរសេរខាង ZoeKeyGen ៖ ពិដានឧបករណ៍ និងការដោះ ────────────────
    // ⛔ ផ្ទៃថ្មីដែល **គ្មាន checker ណាមួយសូម្បីតែរៀបរាប់ឈ្មោះ** ➜ ការប្តូរ
    //    ផ្លូវសរសេរ · ការបាត់ clamp · ឬការដោះដែលប៉ះពិដាន នឹងរអិតកាត់ស្ងាត់ៗ។
    const writes = await (async () => {
        const src2 = fs.readFileSync(APP_FILE, 'utf8');
        const results = [];
        function run(fnName, row, answer, confirmYes, seatFail) {
            const calls = [];
            const box = { alerted: 0, toasts: 0, refreshed: 0 };
            const sb = {
                console, Promise, Error, JSON, Object, Array, Date, Number, String, Boolean,
                isNaN, isFinite, Math, setTimeout, clearTimeout,
                signingPrivateKeyJwk: null, db: {}, window: {ZoeLicense: {getTrustedServerNow: () => 1700000000000, getServerTimeGeneration: () => 1}},
                keyListCache: [row],
                seatReadFailed: !!seatFail,
                prompt: () => answer,
                confirm: () => !!confirmYes,
                alert: () => { box.alerted++; },
                showToast: () => { box.toasts++; },
                refreshKeyList: () => { box.refreshed++; },
                captureSensitiveSession: () => ({ user: { email: 'a@x.com', getIdToken: () => Promise.resolve('admin-id-token') } }),
                isSensitiveSessionCurrent: () => true,
                adminOperationIsCurrent: () => true,
                withTimeout: (pr) => pr,
                retryAsync: (fn) => fn(),
                serverTimeSynced: true,
                getServerNow: () => 1700000000000,
                URL,
                fb: {
                    ref: (d, path) => ({ path: path }),
                    update: (ref, payload) => { calls.push(['update', ref.path, payload]); return Promise.resolve(); },
                    set: (ref, value) => { calls.push(['set', ref.path, value]); return Promise.resolve(); }
                },
                // ⛔ A505 ៖ «🔓 ដោះឧបករណ៍» ផ្ញើតាម REST PATCH ទៅ root របស់ Database ប្រតិបត្តិការ ➜ កត់ត្រាជា ['patch', '', body] (root)
                fetch: (url, init) => {
                    if (/\/license_keys\/ZOE\/[A-Z0-9]{16,40}\.json$/.test(String(url))) return Promise.resolve({ ok: true, json: async () => ({ maxDevices: row.maxDevices, revoked: false, expiresAt: 1800000000000 }) });
                    if (init && init.method === 'PATCH') calls.push(['patch', new URL(String(url)).pathname === '/.json' ? '' : String(url), JSON.parse(init.body)]);
                    else calls.push(['get', String(url)]);
                    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(init && init.body ? init.body : 'null'), json: () => Promise.resolve(null) });
                }
            };
            sb.db = { app: { options: { databaseURL: 'https://keylist-probe.firebaseio.com' } } };
            const c = vm.createContext(sb);
            if (src2.includes('function seatSellerContext()')) vm.runInContext(src2.slice(src2.indexOf('function seatSellerContext()'), src2.indexOf('async function toggleRevokeKey(')), c);
            vm.runInContext([realDecl(src2, 'LICENSE_SEAT_SLOT_NAMES'), realDecl(src2, 'LICENSE_SEAT_MAX'), realDecl(src2, 'ADMIN_WRITE_PENDING_TEXT'), realDecl(src2, 'RELEASE_PENDING_TEXT')].join('\n'), c);
            const restHelpers = ['getTrustedServerNow', 'captureKeygenClock', 'keygenClockIsCurrent', 'databaseUrlOf', 'isFirebaseDatabaseHost', 'fetchWithTimeout', 'patchLicenseViaRest', 'readKeyReleaseViaRest']
                .filter((name) => src2.indexOf('function ' + name + '(') !== -1);
            vm.runInContext(sliceFns(src2, ['seatLimitOf', 'setKeySeatLimit', 'releaseKeySeat'].concat(restHelpers)), c);
            return vm.runInContext(fnName + "('" + row.id + "')", c).then(() => ({ calls, box }));
        }
        const baseRow = (over) => Object.assign({
            id: 'KKKKKKKKKKKKKKKK', paths: [APP], maxDevices: 1, seatDevices: [], perApp: {}
        }, over);
        results.push(await run('setKeySeatLimit', baseRow(), '3', true));
        results.push(await run('setKeySeatLimit', baseRow(), '0', true));
        results.push(await run('setKeySeatLimit', baseRow(), '99', true));
        results.push(await run('setKeySeatLimit', baseRow(), 'abc', true));
        results.push(await run('setKeySeatLimit', baseRow(), null, true));
        results.push(await run('setKeySeatLimit', baseRow({ maxDevices: 2 }), '2', true));
        results.push(await run('setKeySeatLimit', baseRow({
            maxDevices: 3, seatDevices: [{ slot: 'd1' }, { slot: 'd2' }, { slot: 'd3' }]
        }), '1', false));
        results.push(await run('releaseKeySeat', baseRow({ seatDevices: [{ slot: 'd1' }] }), null, true));
        results.push(await run('releaseKeySeat', baseRow(), null, true));
        results.push(await run('releaseKeySeat', baseRow({ seatDevices: [{ slot: 'd1' }] }), null, true, true));
        results.push(await run('releaseKeySeat', baseRow({ perApp: { [APP]: { releasedAt: 1700000000000 } } }), null, true));
        results.push(await run('releaseKeySeat', baseRow(), null, false));
        return results;
    })();

    const [wOk, wZero, wBig, wText, wCancel, wSame, wLower, wRel, wRelEmpty, wRelFail, wRelStamped, wRelEmptyNo] = writes;
    ok('ពិដានថ្មីត្រឹមត្រូវ ➜ សរសេរ `maxDevices` ទៅ `license_keys`',
        wOk.calls.length === 1 && wOk.calls[0][0] === 'update'
        && wOk.calls[0][1] === 'license_keys/' + APP + '/KKKKKKKKKKKKKKKK'
        && wOk.calls[0][2].maxDevices === 3, wOk.calls);
    ok('⛔ លេខក្រៅជួរ (0) ➜ **មិនសរសេរ** ហើយប្រាប់អ្នកប្រើ',
        wZero.calls.length === 0 && wZero.box.alerted === 1, wZero.calls);
    ok('⛔ លេខធំជាងចំនួន slot ➜ **មិនសរសេរ**',
        wBig.calls.length === 0 && wBig.box.alerted === 1, wBig.calls);
    ok('⛔ អត្ថបទមិនមែនលេខ ➜ **មិនសរសេរ**',
        wText.calls.length === 0 && wText.box.alerted === 1, wText.calls);
    ok('⛔ បោះបង់ប្រអប់ ➜ មិនសរសេរ ហើយ**មិនរំខានអ្នកប្រើ**',
        wCancel.calls.length === 0 && wCancel.box.alerted === 0, wCancel.calls);
    ok('⛔ តម្លៃដដែល ➜ គ្មានការសរសេរឥតប្រយោជន៍', wSame.calls.length === 0, wSame.calls);
    ok('⛔ បន្ថយក្រោមចំនួនឧបករណ៍ដែលចងរួច ➜ សួរជាមុន; បដិសេធ ➜ មិនសរសេរ',
        wLower.calls.length === 0, wLower.calls);
    // ⛔ ដោះ = update root តែមួយ ៖ លុបកៅអី + ត្រា `releasedAt` (ម៉ោង server) ➜ ឧបករណ៍ដែលដោះមិន claim កៅអីទទេវិញ (CLAUDE.md «Key ➜ device ceiling»)
    //    ⛔ A505 (សេចក្តីសម្រេចម្ចាស់) ៖ update នោះផ្ញើតាម REST PATCH (មិនមែន SDK ដែលផ្ញើម្តងទៀតក្រោយចម្លើយបាត់)
    const writtenPaths = (c) => (c[0] === 'update' || c[0] === 'patch'
        ? Object.keys(c[2] || {}).map((k) => (c[1] ? c[1] + '/' : '') + k)
        : [String(c[1] || '')]);
    const relPayload = wRel.calls.length === 1 && wRel.calls[0][0] === 'patch' && !wRel.calls[0][1] ? wRel.calls[0][2] : null;
    ok('ដោះឧបករណ៍ ➜ update root តែមួយ (REST PATCH · ⛔ គ្មាន SDK) ៖ លុប node `license_seats` ទាំងមូល + `releasedAt` ម៉ោង server',
        !!relPayload && relPayload['license_seats/' + APP + '/KKKKKKKKKKKKKKKK'] === null
        && JSON.stringify(relPayload['license_keys/' + APP + '/KKKKKKKKKKKKKKKK/releasedAt']) === JSON.stringify({ '.sv': 'timestamp' }), wRel.calls);
    ok('⛔ ទិសផ្ទុយ ៖ ការដោះ **មិនប៉ះ** ពិដាន ឬវាលផ្សេងរបស់ `license_keys` (តែ `releasedAt`)',
        wRel.calls.every((c) => writtenPaths(c).every((p) => p.indexOf('license_keys') !== 0
            || p === 'license_keys/' + APP + '/KKKKKKKKKKKKKKKK/releasedAt')), wRel.calls);
    // ⛔ re-audit (K2) ៖ Key គ្មានឧបករណ៍ក្នុងបញ្ជី តែគ្មាន `releasedAt` (ការដោះតាម rules ចាស់លុបកៅអី) ➜ សួរ ហើយចុះត្រាដោះ ·
    //    មានត្រារួចគ្រប់ App ➜ មិនសរសេរ ហើយប្រាប់អ្នកប្រើ · បដិសេធប្រអប់ ➜ មិនសរសេរ
    const emptyPayload = wRelEmpty.calls.length === 1 && wRelEmpty.calls[0][0] === 'patch' && !wRelEmpty.calls[0][1] ? wRelEmpty.calls[0][2] : null;
    ok('⛔ គ្មានឧបករណ៍ · គ្មាន `releasedAt` ➜ ចុះត្រាដោះ (update root តែមួយ · ម៉ោង server) មិនមែន «គ្មានអ្វីត្រូវដោះ»',
        !!emptyPayload && JSON.stringify(emptyPayload['license_keys/' + APP + '/KKKKKKKKKKKKKKKK/releasedAt']) === JSON.stringify({ '.sv': 'timestamp' })
        && wRelEmpty.box.alerted === 0, wRelEmpty.calls);
    ok('⛔ គ្មានឧបករណ៍ · មាន `releasedAt` រួច ➜ មិនសរសេរ ហើយប្រាប់អ្នកប្រើ',
        wRelStamped.calls.length === 0 && wRelStamped.box.alerted === 1, wRelStamped.calls);
    ok('⛔ គ្មានឧបករណ៍ · បដិសេធប្រអប់ ➜ មិនសរសេរ', wRelEmptyNo.calls.length === 0, wRelEmptyNo.calls);
    ok('⛔ អានកៅអីមិនបាន ➜ **មិនដោះ** (មិនអាចផ្ទៀងផ្ទាត់ ≠ ទំនេរ)',
        wRelFail.calls.length === 0 && wRelFail.box.alerted === 1, wRelFail.calls);

    console.log('\n' + (fail === 0 ? '✅ ការធ្វើតេស្តទាំងអស់ជោគជ័យ (' + pass + ')' : '❌ FAILURES  pass=' + pass + ' fail=' + fail));
    process.exit(fail === 0 ? 0 : 1);
})();
