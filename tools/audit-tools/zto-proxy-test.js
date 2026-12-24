// ⛔ ថ្នាក់កំហុស ៖ **ZTO lookup ដែលយឺត មិនស្ថិតស្ថេរ និង auto-login ដែលមិនដែលដើរ។**
//
// 🔴 វាស់ពីផលិតកម្មពិត (របាយការណ៍អ្នកប្រើ 2026-09-01, រូបភាព ៥)៖
//   `ZTO_SESSION_STORE_UNAVAILABLE` · `login:TimeoutError` ·
//   **`login:wait-password@argus.ztoglobal.com:TimeoutError`** · `Failed to fetch`។
//   ជួរទី ៣ ជាភស្តុតាងសម្រេច ៖ `@argus.ztoglobal.com` មានន័យថា browser
//   **មិនត្រូវបានបញ្ជូនទៅ `iam-web.zto.com` ផង** ➜ IDaaS OAuth2 មិនបើកឲ្យ IP
//   របស់ Netlify ➜ auto-login **មិនអាចដំណើរការបានទេ** មិនមែនត្រឹមមានកំហុសទេ។
//
// ដូច្នេះកំណែ 2.25.0 **ដក auto-login ចេញទាំងស្រុង** ហើយឯកសារនេះ **ចាក់សោការដក
// នោះ** (ច្បាប់ទី ១៣ ៖ រកឃើញកំហុស ➜ សាងឧបករណ៍ ➜ ទើបកែ)។ បើជុំក្រោយនាំ
// Chromium/Blobs ត្រឡប់មកវិញ ឯកសារនេះធ្លាក់ភ្លាម។
//
// វាក៏ចាក់សោ **ការត្រៀមសម្រាប់ API ផ្លូវការ** ដែរ ៖ endpoint · method · body ·
// header · ឈ្មោះ field ត្រូវកំណត់បានតាម env **ដោយមិនកែកូដ**, ហើយ
// ⛔ **header ក្លែងរបស់ browser (`Origin`/`Referer`) មិនត្រូវផ្ញើទៅ API ផ្លូវការ**
// ព្រោះ WAF/CORS អាចបដិសេធសំណើ។ ការអះអាងធ្វើ **២ ខាង** គ្រប់កន្លែង។
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { tokenFor, tokenForSite, withCerts, TEST_PROJECT } = require('./idtoken-fixture.js');

const ROOT = process.env.ZTOPROXY_APP_DIR ? path.resolve(process.env.ZTOPROXY_APP_DIR) : path.resolve(__dirname, '../..');
const FUNCTION_JS = path.join(ROOT, 'ZoeW', 'netlify', 'functions', '_shared', 'zto-order-detail-core.cjs');
const APP_JS = path.join(ROOT, 'ZoeW', 'app.js');
const PACKAGE_JSON = path.join(ROOT, 'ZoeW', 'package.json');
const NETLIFY_TOML = path.join(ROOT, 'ZoeW', 'netlify.toml');
const LEGACY_SESSION_JS = path.join(ROOT, 'ZoeW', 'netlify', 'lib', 'zto-session.js');

let pass = 0, fail = 0;
function ok(label, cond, detail) {
    if (cond) { console.log('   ok    ' + label); pass++; }
    else { console.log('   FAIL  ' + label + (detail !== undefined ? '  ➜ ' + JSON.stringify(detail) : '')); fail++; }
}

function readOr(file, fallback) {
    try { return fs.readFileSync(file, 'utf8'); } catch (_) { return fallback; }
}

const FUNCTION_SRC = readOr(FUNCTION_JS, '');
const APP_SRC = readOr(APP_JS, '');
const PACKAGE_SRC = readOr(PACKAGE_JSON, '');
const TOML_SRC = readOr(NETLIFY_TOML, '');

// ជាន់អប្បបរមា ៖ ថតទទេ ➜ គ្មានការអះអាងណាបៃតងបានឡើយ។
ok('អាន Function បាន (ជាន់អប្បបរមា)', FUNCTION_SRC.length > 8000, FUNCTION_SRC.length);
ok('អាន ZoeW/src/** បាន (ជាន់អប្បបរមា)', APP_SRC.length > 100000, APP_SRC.length);
ok('អាន package.json បាន', PACKAGE_SRC.length > 20, PACKAGE_SRC.length);
ok('អាន netlify.toml បាន', TOML_SRC.length > 200, TOML_SRC.length);

let proxy = null;
let loadError = '';
try { proxy = require(FUNCTION_JS); } catch (e) { loadError = String(e && e.message); }
ok('Function ផ្ទុកបាន', proxy && typeof proxy.handler === 'function', loadError);

// ────────────────────────────────────────────────────────────────────────────
// ១. Auto-login ត្រូវបាត់ទាំងស្រុង (រចនាសម្ព័ន្ធ)
// ────────────────────────────────────────────────────────────────────────────
console.log('\n== ១. auto-login ត្រូវបាត់ទាំងស្រុង ==');

ok('⛔ `netlify/lib/zto-session.js` លែងមាន', !fs.existsSync(LEGACY_SESSION_JS));
ok('⛔ Function មិន require ម៉ូឌុល session', FUNCTION_SRC.indexOf('zto-session') === -1);

const FORBIDDEN_IN_FUNCTION = [
    'puppeteer', 'chromium',
    'ZTO_AUTO_LOGIN', 'ZTO_USERNAME', 'ZTO_PASSWORD', 'ZTO_SESSION_ENCRYPTION_KEY',
    'ZTO_LOGIN_PROXY', 'lambdaEvent'
];
FORBIDDEN_IN_FUNCTION.forEach((needle) => {
    ok('⛔ Function គ្មាន `' + needle + '`', FUNCTION_SRC.indexOf(needle) === -1);
});

let packageJson = null;
try { packageJson = JSON.parse(PACKAGE_SRC); } catch (_) { packageJson = null; }
ok('package.json ជា JSON ត្រឹមត្រូវ', !!packageJson);
// ⛔ dependency តែ SDK Blobs និង adapter Lambda ផ្លូវការសម្រាប់ modern entry។
// បញ្ជីនេះជាការចាក់សោ ៖ `puppeteer-core`/`@sparticuz/chromium` (2GB cold
// start) មិនអាចវិលមកតាមទ្វារ package.json បានទេ។
const ALLOWED_DEPENDENCIES = ['@netlify/aws-lambda-compat', '@netlify/blobs'];
const declaredDependencies = Object.keys((packageJson && packageJson.dependencies) || {}).sort();
ok('⛔ Function មាន dependency តែ Blobs SDK និង Lambda adapter ផ្លូវការ',
    JSON.stringify(declaredDependencies) === JSON.stringify(ALLOWED_DEPENDENCIES),
    declaredDependencies);
ok('⛔ ម៉ូឌុល Blobs ត្រូវចាក់សោកំណែច្បាស់លាស់',
    !!(packageJson && packageJson.dependencies
        && /^\d+\.\d+\.\d+$/.test(String(packageJson.dependencies['@netlify/blobs']))),
    packageJson && packageJson.dependencies);
ok('⛔ adapter Lambda ផ្លូវការត្រូវចាក់សោកំណែ',
    packageJson && packageJson.dependencies && packageJson.dependencies['@netlify/aws-lambda-compat'] === '3.0.1');
ok('⛔ netlify.toml គ្មាន `external_node_modules`', TOML_SRC.indexOf('external_node_modules') === -1);
ok('⛔ netlify.toml គ្មាន memory 2gb សម្រាប់ Chromium', TOML_SRC.indexOf('2gb') === -1);

const LEGACY_CLIENT_CODES = ['ZTO_LOGIN_', 'ZTO_SESSION_', 'ZTO_AUTO_LOGIN'];
LEGACY_CLIENT_CODES.forEach((needle) => {
    ok('⛔ ZoeW/src/** គ្មានផ្លូវ `' + needle + '` ទៀត', APP_SRC.indexOf(needle) === -1);
});
ok('⛔ ZoeW/src/** លែងនិយាយអំពី Chromium', APP_SRC.indexOf('Chromium') === -1);

// ────────────────────────────────────────────────────────────────────────────
// ២. ឥរិយាបថពិតរបស់ Function
// ────────────────────────────────────────────────────────────────────────────
const KEY = 'proxy-key-for-tests-0123456789ab';
const ENV_NAMES = [
    'ZTO_PROXY_KEY', 'ZTO_COOKIE', 'ZTO_TOKEN', 'ZTO_TOKEN_HEADER', 'ZTO_AUTHORIZATION',
    'ZTO_API_URL', 'ZTO_API_METHOD', 'ZTO_REQUEST_BODY_JSON', 'ZTO_REQUEST_QUERY_PARAM',
    'ZTO_REQUEST_HEADERS_JSON', 'ZTO_FIELD_PHONE', 'ZTO_FIELD_COD', 'ZTO_FIELD_DOD',
    'ZTO_FIELD_BARCODE', 'ZTO_SEND_BROWSER_HEADERS', 'ZTO_UPSTREAM_TIMEOUT_MS',
    'ZTO_REQUEST_BUDGET_MS', 'ZTO_UPSTREAM_RETRIES', 'ZTO_CACHE_TTL_MS',
    'ZTO_USER_AGENT', 'ZTO_ACCEPT_LANGUAGE', 'ZTO_BROWSER_ORIGIN', 'ZTO_LIST_SITE_CODE',
    'ZTO_PROXY_KEYS', 'ZTO_DETAIL_IDENTITY', 'ZTO_DETAIL_BRANCH_PATHS', 'FIREBASE_PROJECT_IDS',
    'ZTO_SITE_EMAIL_PREFIX', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'ZTO_NOT_FOUND_CACHE_TTL_MS'
];
const SAVED_ENV = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
const SAVED_FETCH = global.fetch;

function resetEnv(extra) {
    ENV_NAMES.forEach((name) => { delete process.env[name]; });
    process.env.ZTO_PROXY_KEY = KEY;
    Object.keys(extra || {}).forEach((name) => { process.env[name] = extra[name]; });
    if (proxy && typeof proxy.resetCachesForTests === 'function') proxy.resetCachesForTests();
}

function call(query, headers) {
    return proxy.handler({
        httpMethod: 'GET',
        headers: Object.assign({ 'x-zoe-proxy-key': KEY }, headers || {}),
        queryStringParameters: query
    });
}

function jsonResponder(payload, status, contentType) {
    return async (url, options) => {
        jsonResponder.last = { url, options };
        jsonResponder.calls = (jsonResponder.calls || 0) + 1;
        return {
            ok: (status || 200) < 400,
            status: status || 200,
            headers: { get: () => contentType || 'application/json' },
            json: async () => payload
        };
    };
}

// ⛔ ក្រុមត្រូវរត់ **តាមលំដាប់** — ពួកវាចែក `process.env` និង `global.fetch`
//    ដូច្នេះការរត់ស្របគ្នាបង្កើត **ការធ្លាក់ក្លែងក្លាយ** (មេរៀន 2026-08-29)។
let queue = Promise.resolve();
function group(label, fn) {
    queue = queue.then(() => Promise.resolve().then(fn).catch((e) => {
        ok(label + ' — ក្រុមនេះបោះកំហុស', false, String(e && e.message));
    }));
}

const ORDER = {
    success: true,
    data: {
        billCode: '77130500000012',
        consigneePhone: '0970008508',
        consigneeName: 'Test Customer',
        agentAmount: 6.55,
        arrivalServiceCharge: 1.25
    }
};

group('ច្រកទ្វារសោ', async () => {
    console.log('\n== ២. ច្រកទ្វារសោ និងការផ្ទៀងផ្ទាត់ចូល ==');
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    global.fetch = jsonResponder(ORDER);

    const noKey = await proxy.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { barcode: '77130500000012' } });
    ok('គ្មានសោ ➜ 401', noKey.statusCode === 401, noKey.statusCode);

    delete process.env.ZTO_PROXY_KEY;
    const unconfigured = await call({ barcode: '77130500000012' });
    ok('គ្មាន ZTO_PROXY_KEY ➜ 503 ZTO_PROXY_NOT_CONFIGURED',
        unconfigured.statusCode === 503 && JSON.parse(unconfigured.body).code === 'ZTO_PROXY_NOT_CONFIGURED',
        unconfigured.body);
    process.env.ZTO_PROXY_KEY = KEY;

    delete process.env.ZTO_COOKIE;
    const noAuth = await call({ barcode: '77130500000012' });
    ok('គ្មាន Cookie/Token ➜ 503 ZTO_AUTH_NOT_CONFIGURED',
        noAuth.statusCode === 503 && JSON.parse(noAuth.body).code === 'ZTO_AUTH_NOT_CONFIGURED',
        noAuth.body);

    process.env.ZTO_COOKIE = 'BOS-MAN-SESSION=t';
    const badBarcode = await call({ barcode: '<bad>' });
    ok('Barcode មិនត្រឹមត្រូវ ➜ 400', badBarcode.statusCode === 400, badBarcode.statusCode);

    const post = await proxy.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: {} });
    ok('Method ក្រៅ GET ➜ 405', post.statusCode === 405, post.statusCode);

    const options = await proxy.handler({ httpMethod: 'OPTIONS', headers: {}, queryStringParameters: {} });
    ok('OPTIONS (warmup) ➜ 204 ថោក', options.statusCode === 204, options.statusCode);
});

group('Cookie ធៀបនឹង API ផ្លូវការ', async () => {
    console.log('\n== ៣. Cookie ធៀបនឹង API ផ្លូវការ (២ ខាង) ==');
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    global.fetch = jsonResponder(ORDER);

    const cookieRun = await call({ barcode: '77130500000012' });
    const cookieBody = JSON.parse(cookieRun.body);
    ok('Cookie ➜ 200', cookieRun.statusCode === 200, cookieRun.body);
    ok('Cookie ➜ បំពេញ phone/cod/dod ត្រឹមត្រូវ',
        cookieBody.phone === '0970008508' && cookieBody.cod === 6.55 && cookieBody.dod === 1.25, cookieBody);
    ok('រូបរាងចម្លើយថេរ',
        JSON.stringify(Object.keys(cookieBody).sort()) === JSON.stringify(['barcode', 'cached', 'cod', 'dod', 'found', 'phone', 'success', 'ztoClosed']),
        Object.keys(cookieBody).sort());
    ok('⛔ ឈ្មោះអតិថិជនមិនហូរទៅ browser', cookieRun.body.indexOf('Test Customer') === -1);

    const cookieHeaders = jsonResponder.last.options.headers;
    ok('Cookie ➜ ផ្ញើ Cookie ពិត', cookieHeaders.Cookie === 'BOS-MAN-SESSION=t', cookieHeaders.Cookie);
    ok('Cookie ➜ ផ្ញើ Origin របស់ Argus (ត្រាប់ browser)',
        cookieHeaders.Origin === 'https://argus.ztoglobal.com', cookieHeaders.Origin);
    ok('Cookie ➜ ផ្ញើ Referer របស់ Argus', cookieHeaders.Referer === 'https://argus.ztoglobal.com/', cookieHeaders.Referer);
    ok('POST ➜ តួសំណើលំនាំដើម',
        JSON.stringify(JSON.parse(jsonResponder.last.options.body)) === JSON.stringify({ billCode: '77130500000012', countryCode: 'KH' }),
        jsonResponder.last.options.body);
    ok('URL លំនាំដើមនៅដដែល',
        jsonResponder.last.url === 'https://aargus-api.ztoglobal.com/scan/get/order/detail', jsonResponder.last.url);
    // ⛔ វាស់ពី DevTools លើ Argus ពិត (2026-09-02) ៖ Request Method **POST** ·
    // Content-Type `application/json` · Content-Length **៤៨** សម្រាប់ barcode
    // ១៤ តួ។ ការប្តូរ method ឬ template ដោយស្ងាត់ ធ្វើឲ្យ lookup ស្លាប់លើ
    // ផលិតកម្ម ខណៈ stub ក្នុងតេស្តជោគជ័យទាំងអស់។
    ok('POST ➜ method ពិតជា POST (វាស់ពី Argus)',
        jsonResponder.last.options.method === 'POST', jsonResponder.last.options.method);
    ok('POST ➜ Content-Type ជា application/json (វាស់ពី Argus)',
        /^application\/json/.test(String(jsonResponder.last.options.headers['Content-Type'] || '')),
        jsonResponder.last.options.headers['Content-Type']);
    ok('POST ➜ តួសំណើ ៤៨ byte សម្រាប់ barcode ១៤ តួ (ត្រូវនឹង Content-Length ពិត)',
        Buffer.byteLength(String(jsonResponder.last.options.body)) === 48,
        Buffer.byteLength(String(jsonResponder.last.options.body)));
    ok('redirect: manual (login redirect ជាការបដិសេធ auth)', jsonResponder.last.options.redirect === 'manual');

    resetEnv({ ZTO_AUTHORIZATION: 'Bearer official-token' });
    global.fetch = jsonResponder(ORDER);
    const officialRun = await call({ barcode: '77130500000012' });
    const officialHeaders = jsonResponder.last.options.headers;
    ok('Authorization ➜ 200', officialRun.statusCode === 200, officialRun.body);
    ok('Authorization ➜ ផ្ញើ header ពិត', officialHeaders.Authorization === 'Bearer official-token');
    ok('⛔ API ផ្លូវការ ➜ **គ្មាន** Cookie', officialHeaders.Cookie === undefined);
    ok('⛔ API ផ្លូវការ ➜ **គ្មាន** Origin ក្លែងរបស់ Argus', officialHeaders.Origin === undefined, officialHeaders.Origin);
    ok('⛔ API ផ្លូវការ ➜ **គ្មាន** Referer ក្លែង', officialHeaders.Referer === undefined, officialHeaders.Referer);
    ok('⛔ API ផ្លូវការ ➜ **គ្មាន** User-Language ក្លែង', officialHeaders['User-Language'] === undefined);

    resetEnv({ ZTO_AUTHORIZATION: 'Bearer official-token', ZTO_SEND_BROWSER_HEADERS: 'true' });
    global.fetch = jsonResponder(ORDER);
    await call({ barcode: '77130500000012' });
    ok('ទិសផ្ទុយ ៖ បង្ខំបាន ដោយ ZTO_SEND_BROWSER_HEADERS=true',
        jsonResponder.last.options.headers.Origin === 'https://argus.ztoglobal.com');

    resetEnv({ ZTO_TOKEN: 'tok-123', ZTO_TOKEN_HEADER: 'X-Zto-Token' });
    global.fetch = jsonResponder(ORDER);
    await call({ barcode: '77130500000012' });
    ok('Token ➜ ផ្ញើតាម header ដែលកំណត់', jsonResponder.last.options.headers['X-Zto-Token'] === 'tok-123',
        jsonResponder.last.options.headers);

    resetEnv({ ZTO_AUTHORIZATION: 'Bearer a', ZTO_TOKEN: 'b', ZTO_COOKIE: 'c=d' });
    global.fetch = jsonResponder(ORDER);
    await call({ barcode: '77130500000012' });
    ok('លំដាប់អាទិភាព ៖ Authorization ឈ្នះ',
        jsonResponder.last.options.headers.Authorization === 'Bearer a'
        && jsonResponder.last.options.headers.Cookie === undefined);
});

group('ទម្រង់ API ណាក៏បាន', async () => {
    console.log('\n== ៤. ការត្រៀមសម្រាប់ API ផ្លូវការ (ទម្រង់ណាក៏បាន) ==');

    const shapes = [
        ['data ធម្មតា', { success: true, data: { billCode: 'A1B2C3D4', consigneePhone: '011', agentAmount: 2, arrivalServiceCharge: 1 } }],
        ['code:"0" + ឈ្មោះ field ផ្សេង', { code: '0', data: { waybillNo: 'A1B2C3D4', receiverMobile: '011', codAmount: '2', dodAmount: 1 } }],
        ['result:true + data.data', { result: true, data: { data: { mailNo: 'A1B2C3D4', recipientPhone: '011', collectionAmount: 2 } } }],
        ['data ជា array', { success: true, data: [{ billCode: 'A1B2C3D4', consigneeMobile: '011', cod: 2 }] }],
        ['root ផ្ទាល់ (គ្មាន wrapper)', { billCode: 'A1B2C3D4', phone: '011', cod: 2, dod: 1 }],
        ['code:"000000"', { code: '000000', data: { billCode: 'A1B2C3D4', consigneeTel: '011', codFee: 2 } }]
    ];
    for (const entry of shapes) {
        resetEnv({ ZTO_AUTHORIZATION: 'Bearer x' });
        global.fetch = jsonResponder(entry[1]);
        const res = await call({ barcode: 'A1B2C3D4' });
        const body = JSON.parse(res.body);
        ok('ស្គាល់ទម្រង់ ៖ ' + entry[0], res.statusCode === 200 && body.found === true && body.phone === '011', res.body);
    }

    resetEnv({ ZTO_AUTHORIZATION: 'Bearer x', ZTO_FIELD_PHONE: 'contact.tel' });
    global.fetch = jsonResponder({ success: true, data: { billCode: 'A1B2C3D4', contact: { tel: '077' }, agentAmount: 1 } });
    const nested = await call({ barcode: 'A1B2C3D4' });
    ok('ZTO_FIELD_PHONE ➜ ផ្លូវ dotted ដើរ', JSON.parse(nested.body).phone === '077', nested.body);

    resetEnv({ ZTO_AUTHORIZATION: 'Bearer x', ZTO_FIELD_PHONE: 'nothing.here' });
    global.fetch = jsonResponder(ORDER);
    const fallbackField = await call({ barcode: '77130500000012' });
    ok('⛔ ZTO_FIELD_* ខុស ➜ ធ្លាក់ទៅបញ្ជីលំនាំដើម (មិនស្លាប់)',
        JSON.parse(fallbackField.body).phone === '0970008508', fallbackField.body);

    resetEnv({
        ZTO_AUTHORIZATION: 'Bearer x',
        ZTO_API_URL: 'https://openapi.zto.com/v1/order/detail',
        ZTO_API_METHOD: 'GET',
        ZTO_REQUEST_QUERY_PARAM: 'waybillNo',
        ZTO_REQUEST_HEADERS_JSON: '{"X-App-Key":"app-1"}'
    });
    global.fetch = jsonResponder({ success: true, data: { waybillNo: 'A1B2C3D4', receiverPhone: '011', codAmount: 3 } });
    const getMode = await call({ barcode: 'A1B2C3D4' });
    ok('GET mode ➜ 200', getMode.statusCode === 200, getMode.body);
    ok('GET mode ➜ URL និង query param ត្រឹមត្រូវ',
        jsonResponder.last.url === 'https://openapi.zto.com/v1/order/detail?waybillNo=A1B2C3D4', jsonResponder.last.url);
    ok('GET mode ➜ គ្មានតួសំណើ', jsonResponder.last.options.body === undefined);
    ok('GET mode ➜ គ្មាន Content-Type ឥតប្រយោជន៍', jsonResponder.last.options.headers['Content-Type'] === undefined);
    ok('ZTO_REQUEST_HEADERS_JSON ➜ header បន្ថែមឆ្លងកាត់',
        jsonResponder.last.options.headers['X-App-Key'] === 'app-1');

    resetEnv({ ZTO_AUTHORIZATION: 'Bearer x', ZTO_REQUEST_BODY_JSON: '{"no":"{barcode}","src":"zoew"}' });
    global.fetch = jsonResponder(ORDER);
    await call({ barcode: '77130500000012' });
    ok('ZTO_REQUEST_BODY_JSON ➜ template ជំនួស {barcode}',
        JSON.stringify(JSON.parse(jsonResponder.last.options.body)) === JSON.stringify({ no: '77130500000012', src: 'zoew' }),
        jsonResponder.last.options.body);

    resetEnv({ ZTO_AUTHORIZATION: 'Bearer x', ZTO_REQUEST_HEADERS_JSON: '{"Cookie":"stolen=1","Authorization":"Bearer evil"}' });
    global.fetch = jsonResponder(ORDER);
    await call({ barcode: '77130500000012' });
    ok('⛔ header បន្ថែមមិនអាចសរសេរជាន់ Cookie/Authorization',
        jsonResponder.last.options.headers.Cookie === undefined
        && jsonResponder.last.options.headers.Authorization === 'Bearer x',
        jsonResponder.last.options.headers);
});

group('Cookie barcode ផ្សេងត្រូវបដិសេធ', async () => {
    for (const flags of [{}, { status: '1' }, { restore: '1' }]) {
        resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=synthetic-binding-only', ZTO_UPSTREAM_RETRIES: '2' });
        const before = jsonResponder.calls || 0;
        global.fetch = jsonResponder({ success: true, data: {
            billCode: 'FOREIGN0001', waybillNo: 'A1B2C3D4', phone: '012000111', cod: 9, dod: 1
        } });
        const response = await call(Object.assign({ barcode: 'A1B2C3D4' }, flags));
        const body = JSON.parse(response.body);
        ok('⛔ explicit selected barcode ខុស ➜ 502 មិនមែន not-found ' + JSON.stringify(flags),
            response.statusCode === 502 && body.code === 'ZTO_INVALID_RESPONSE', response.body);
        ok('⛔ refusal គ្មាន customer/status/restore/raw fields ' + JSON.stringify(flags),
            Object.keys(body).sort().join(',') === 'code,error'
            && !response.body.includes('012000111') && !response.body.includes('FOREIGN0001'), response.body);
        ok('⛔ mismatch fatal មិន retry upstream ' + JSON.stringify(flags), (jsonResponder.calls || 0) - before === 1);
    }
});

group('Config ខុស ➜ ធ្លាក់ដែលមានឈ្មោះ', async () => {
    console.log('\n== ៥. Config ខុស ➜ ការធ្លាក់ដែលមានឈ្មោះ ==');
    const cases = [
        ['api-url:not-https', { ZTO_API_URL: 'http://openapi.zto.com/x' }],
        ['api-url:invalid', { ZTO_API_URL: 'not a url' }],
        ['method:unsupported', { ZTO_API_METHOD: 'DELETE' }],
        ['body:invalid-json', { ZTO_REQUEST_BODY_JSON: '{oops' }],
        ['headers:invalid-json', { ZTO_REQUEST_HEADERS_JSON: '{oops' }],
        ['query-param:invalid', { ZTO_API_METHOD: 'GET', ZTO_REQUEST_QUERY_PARAM: 'bad param!' }],
        ['field:phone', { ZTO_FIELD_PHONE: 'a b c' }]
    ];
    for (const entry of cases) {
        resetEnv(Object.assign({ ZTO_AUTHORIZATION: 'Bearer x' }, entry[1]));
        global.fetch = jsonResponder(ORDER);
        const res = await call({ barcode: '77130500000012' });
        const body = JSON.parse(res.body);
        ok('Config ខុស ➜ 503 `' + entry[0] + '`',
            res.statusCode === 503 && body.code === 'ZTO_CONFIG_INVALID' && body.reason === entry[0], res.body);
    }
});

group('ការបដិសេធ auth', async () => {
    console.log('\n== ៦. ការបដិសេធ auth (២ ខាង) ==');
    const rejections = [
        ['HTTP 401', jsonResponder({ error: 'expired' }, 401)],
        ['HTTP 302 ទៅ login', jsonResponder({}, 302)],
        ['HTML ជំនួស JSON', jsonResponder({}, 200, 'text/html; charset=utf-8')],
        ['សារ session expired', jsonResponder({ success: false, error: 'session expired' })],
        ['URL របស់ IdP ក្នុងវាល error', jsonResponder({
            error: 'https://iam-web.zto.com/oauth2?app_id=zt_Fh4PydiUoqS9a3ipJshcQ&redirect_url=x'
        })]
    ];
    for (const entry of rejections) {
        resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
        global.fetch = entry[1];
        const res = await call({ barcode: '77130500000012' });
        ok('ការបដិសេធ ៖ ' + entry[0] + ' ➜ 401 ZTO_AUTH_EXPIRED',
            res.statusCode === 401 && JSON.parse(res.body).code === 'ZTO_AUTH_EXPIRED', res.body);
        ok('⛔ URL របស់ IdP មិនហូរទៅ browser', res.body.indexOf('iam-web.zto.com') === -1);
    }

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    global.fetch = jsonResponder(ORDER);
    const normal = await call({ barcode: '77130500000012' });
    ok('⛔ ទិសផ្ទុយ ៖ ចម្លើយធម្មតាមិនត្រូវច្រឡំជាការបដិសេធ auth', normal.statusCode === 200, normal.body);
});

group('រកមិនឃើញ ធៀបនឹងកំហុស', async () => {
    console.log('\n== ៧. «រកមិនឃើញ» មិនមែនកំហុសទេ ==');
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    global.fetch = jsonResponder({ success: true, data: null });
    const notFound = await call({ barcode: 'ZZ99999999' });
    const nfBody = JSON.parse(notFound.body);
    ok('Barcode ដែល ZTO មិនស្គាល់ ➜ HTTP 200 (មិនកេះ cooldown ៣០ វិ.)', notFound.statusCode === 200, notFound.statusCode);
    ok('➜ found:false', nfBody.found === false && nfBody.code === 'ZTO_NOT_FOUND', nfBody);
    ok('⛔ ➜ **គ្មានវាល `error`** (បើមាន client បោះ «Lookup rejected»)',
        !Object.prototype.hasOwnProperty.call(nfBody, 'error'), nfBody);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    global.fetch = jsonResponder({ success: false, code: 'E42', msg: 'system busy' });
    const rejected = await call({ barcode: 'ZZ99999999' });
    ok('ZTO បដិសេធពិត ➜ 502 ZTO_UPSTREAM_REJECTED',
        rejected.statusCode === 502 && JSON.parse(rejected.body).code === 'ZTO_UPSTREAM_REJECTED', rejected.body);
    ok('ការបដិសេធរក្សា HTTP status ដោយគ្មានសារឆៅពី upstream',
        /HTTP 200/.test(JSON.parse(rejected.body).error) && !rejected.body.includes('system busy'), rejected.body);
    // ⛔ `ZTO_UPSTREAM_REJECTED` ជា **កន្តុំរួម** (លេខមិនស្គាល់ ធៀបនឹង ZTO ដាច់ពិត)។
    // ការបំបែកពួកវាត្រូវការ payload ពិត ➜ ជំហានទី ១ គឺ **ធ្វើឲ្យវាមើលឃើញ**
    // ក្នុង `?diag=1` ⛔ ដោយមិនប្តូរសាលក្រម។ អ្នកយាមនេះចាក់សោទាំង ២ ទិស ៖
    // សញ្ញាត្រូវឡើង **និង** តម្លៃឆៅមិនត្រូវលេច។
    const diagAfterReject = JSON.parse((await call({ diag: '1' })).body);
    ok('⛔ ការបដិសេធរបស់ upstream ត្រូវលេចក្នុង `?diag=1` (កូដ + ចំនួន)',
        !!diagAfterReject.upstreamReject && diagAfterReject.upstreamReject.observed === true
        && diagAfterReject.upstreamReject.count >= 1 && diagAfterReject.upstreamReject.code === 'e42'
        && diagAfterReject.upstreamReject.status === 200,
        JSON.stringify(diagAfterReject.upstreamReject));
    ok('⛔ ទិសផ្ទុយ ៖ សារឆៅរបស់ upstream មិនលេចក្នុង `?diag=1`',
        JSON.stringify(diagAfterReject).indexOf('system busy') === -1, JSON.stringify(diagAfterReject.upstreamReject));

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    global.fetch = jsonResponder({}, 429);
    const throttled = await call({ barcode: 'ZZ99999999' });
    ok('HTTP 429 ➜ ZTO_RATE_LIMITED',
        throttled.statusCode === 429 && JSON.parse(throttled.body).code === 'ZTO_RATE_LIMITED', throttled.body);
});

group('ព្រំដែន secret ក្នុងចម្លើយ upstream', async () => {
    const secret = 'synthetic-server-only-credential-987654321';
    for (const mode of ['cookie', 'token', 'authorization']) {
        resetEnv(Object.assign({ ZTO_CACHE_TTL_MS: '0' }, mode === 'cookie' ? { ZTO_COOKIE: 'BOS-MAN-SESSION=' + secret }
            : mode === 'token' ? { ZTO_TOKEN: secret } : { ZTO_AUTHORIZATION: 'Bearer ' + secret }));
        global.fetch = jsonResponder({ success: false, code: 'E42', message: 'Unexpected input: ' + secret });
        const rejected = await call({ barcode: 'SYNTHETIC001' });
        ok('Upstream error ' + mode + '៖ credential របស់ server មិនចេញទៅ browser',
            rejected.statusCode === 502 && JSON.parse(rejected.body).code === 'ZTO_UPSTREAM_REJECTED'
            && !rejected.body.includes(secret), JSON.parse(rejected.body).code);
    }
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=' + secret, ZTO_CACHE_TTL_MS: '0' });
    global.fetch = async () => ({ ok: true, status: 200,
        headers: { get: () => 'application/x-' + secret },
        json: async () => { throw new SyntaxError('synthetic invalid JSON'); }
    });
    const invalid = await call({ barcode: 'SYNTHETIC001' });
    ok('Upstream Content-Type ខូច៖ header ឆៅមិនចេញទៅ browser',
        invalid.statusCode === 502 && JSON.parse(invalid.body).code === 'ZTO_INVALID_RESPONSE'
        && !invalid.body.includes(secret), JSON.parse(invalid.body).code);
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=' + secret, ZTO_CACHE_TTL_MS: '0' });
    process.env.FIREBASE_PROJECT_IDS = 'zoew-v1';
    global.fetch = withCerts(jsonResponder({ success: true, message: 'Unexpected input: ' + secret, data: {} }));
    // ⛔ ផ្លូវបញ្ជីទាមទារ ID token ➜ សំណើគ្មាន token នឹងឈប់ត្រឹម
    // `ZTO_LIST_NOT_CONFIGURED` ➜ ការអះអាងអំពី **ការលេចសារឆៅ** វាស់អ្វីផ្សេង។
    const invalidList = await call({ list: '1', from: '2026-09-08', to: '2026-09-11' },
        { 'x-zoe-id-token': tokenForSite('100200') });
    ok('Upstream បញ្ជីគ្មាន rows៖ សារឆៅមិនចេញទៅ browser',
        invalidList.statusCode === 502 && JSON.parse(invalidList.body).code === 'ZTO_UPSTREAM_REJECTED'
        && !invalidList.body.includes(secret), JSON.parse(invalidList.body).code);
});

group('ល្បឿន ៖ cache និង single-flight', async () => {
    console.log('\n== ៨. ល្បឿន ៖ cache · single-flight · retry (២ ខាង) ==');
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    let calls = 0;
    global.fetch = async () => {
        calls++;
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ORDER };
    };
    const first = await call({ barcode: '77130500000012' });
    const second = await call({ barcode: '77130500000012' });
    ok('ស្កេនដដែលលើកទី ២ ➜ 200', second.statusCode === 200, second.body);
    ok('⛔ Cache ➜ upstream call តែ **១**', calls === 1, calls);
    ok('cached:false លើកទី ១', JSON.parse(first.body).cached === false);
    ok('cached:true លើកទី ២', JSON.parse(second.body).cached === true);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_CACHE_TTL_MS: '0' });
    calls = 0;
    await call({ barcode: '77130500000012' });
    await call({ barcode: '77130500000012' });
    ok('⛔ ទិសផ្ទុយ ៖ ZTO_CACHE_TTL_MS=0 ➜ បិទ cache (២ call)', calls === 2, calls);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    calls = 0;
    global.fetch = async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 40));
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ORDER };
    };
    const parallel = await Promise.all([
        call({ barcode: '77130500000012' }),
        call({ barcode: '77130500000012' }),
        call({ barcode: '77130500000012' })
    ]);
    ok('⛔ Single-flight ➜ សំណើស្របគ្នា ៣ ➜ upstream call តែ **១**', calls === 1, calls);
    ok('ទាំង ៣ ទទួលចម្លើយ 200', parallel.every((r) => r.statusCode === 200));

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_CACHE_TTL_MS: '0' });
    calls = 0;
    global.fetch = async () => {
        calls++;
        if (calls === 1) throw new TypeError('fetch failed');
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ORDER };
    };
    const retried = await call({ barcode: '77130500000012' });
    ok('បណ្តាញដាច់មួយភ្លែត ➜ ព្យាយាមឡើងវិញ ➜ 200', retried.statusCode === 200, retried.body);
    ok('ព្យាយាមឡើងវិញពិត (២ call)', calls === 2, calls);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_CACHE_TTL_MS: '0', ZTO_UPSTREAM_RETRIES: '0' });
    calls = 0;
    global.fetch = async () => { calls++; throw new TypeError('fetch failed'); };
    const noRetry = await call({ barcode: '77130500000012' });
    ok('⛔ ទិសផ្ទុយ ៖ ZTO_UPSTREAM_RETRIES=0 ➜ call តែ ១', calls === 1, calls);
    ok('➜ ឆ្លើយជា JSON មិនមែនព្យួរ',
        noRetry.statusCode === 502 && JSON.parse(noRetry.body).code === 'ZTO_UNAVAILABLE', noRetry.body);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_CACHE_TTL_MS: '0' });
    calls = 0;
    global.fetch = async () => { calls++; return { ok: false, status: 503, headers: { get: () => 'application/json' }, json: async () => ({}) }; };
    const upstream5xx = await call({ barcode: '77130500000012' });
    ok('HTTP 5xx ➜ ព្យាយាមឡើងវិញ រួចឆ្លើយជា JSON', calls === 2 && upstream5xx.statusCode === 502, { calls, status: upstream5xx.statusCode });
});

group('ស្ថេរភាព ៖ បណ្តាញព្យួរ', async () => {
    console.log('\n== ៩. ស្ថេរភាព ៖ បណ្តាញ «ភ្ជាប់តែស្លាប់» ==');
    resetEnv({
        ZTO_COOKIE: 'BOS-MAN-SESSION=t',
        ZTO_CACHE_TTL_MS: '0',
        ZTO_UPSTREAM_TIMEOUT_MS: '2000',
        ZTO_REQUEST_BUDGET_MS: '4000',
        ZTO_UPSTREAM_RETRIES: '0'
    });
    // ⛔ `fetch` ដែល **ព្យួរ ហើយមិនគោរព signal សោះ** — នេះជាថ្នាក់ដែល checker
    //    ទាំងអស់ខកខាន (មេរៀន 2.22.4)។ ការ settle ត្រូវធានាដោយ **រចនាសម្ព័ន្ធ**។
    global.fetch = () => new Promise(() => {});
    const startedAt = Date.now();
    const stalled = await Promise.race([
        call({ barcode: '77130500000012' }),
        new Promise((resolve) => setTimeout(() => resolve({ statusCode: 0, body: '{"code":"HUNG"}' }), 9000))
    ]);
    const elapsed = Date.now() - startedAt;
    ok('⛔ fetch ដែលព្យួរ ➜ Function **នៅតែឆ្លើយជា JSON**', stalled.statusCode === 504, stalled.body);
    ok('➜ ក្នុងថវិកាពេល (មិនរង់ចាំគ្មានទីបញ្ចប់)', elapsed < 6000, elapsed);
    ok('➜ code ZTO_TIMEOUT', JSON.parse(stalled.body).code === 'ZTO_TIMEOUT', stalled.body);
    const hungTiming = JSON.parse((await call({ diag: '1' })).body).upstreamTiming;
    ok('⛔ `?diag=1` រាប់ timeout ក្នុង `upstreamTiming.detail` (ពិដាន 2000 ms ➜ lastMs ≥ 1900 · timeouts ≥ 1)',
        !!hungTiming && hungTiming.detail.timeouts >= 1 && hungTiming.detail.lastMs >= 1900,
        JSON.stringify(hungTiming && hungTiming.detail));

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_CACHE_TTL_MS: '0' });
    global.fetch = jsonResponder('not json at all');
    global.fetch = async () => ({
        ok: true, status: 200,
        headers: { get: () => 'application/json' },
        json: async () => { throw new SyntaxError('Unexpected token'); }
    });
    const badJson = await call({ barcode: '77130500000012' });
    ok('ចម្លើយមិនមែន JSON ➜ 502 ZTO_INVALID_RESPONSE',
        badJson.statusCode === 502 && JSON.parse(badJson.body).code === 'ZTO_INVALID_RESPONSE', badJson.body);
});

// ⛔ **ថវិកាពេលត្រូវរស់រានពីនាឡិកាដែលថយក្រោយ។** ច្បាប់ `monotonic-gate-test`
//   (2.20.7) អនុវត្តខាង server ដែរ ៖ `deadlineAt - Date.now()` ក្លាយជា **ធំជាង**
//   ពេលនាឡិកាថយក្រោយ (NTP កែធំ · ការផ្លាស់ host) ➔ ច្រកទ្វារថវិកា **បើកចំហ**
//   ➔ ការព្យាយាមឡើងវិញបន្តរហូតលើសពិដាន ➔ **Netlify សម្លាប់ Function មុនវាឆ្លើយ**
//   ➔ អ្នកប្រើឃើញ `Failed to fetch` ជំនួស JSON ដែលមានឈ្មោះ។
//   ការវាស់ត្រូវជា **ឥរិយាបថ** (រាប់ការហៅ upstream ពិត) មិនមែនការអានកូដ។
group('ថវិកាពេល ៖ នាឡិកាថយក្រោយ', async () => {
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=abcdefgh12345678', ZTO_UPSTREAM_RETRIES: '3' });
    const realNow = Date.now;
    let calls = 0;
    global.fetch = async () => {
        calls++;
        // រាល់ការហៅបន្ទាប់ ➔ នាឡិកាលោតថយក្រោយ ១ ម៉ោង
        if (calls === 1) Date.now = () => realNow.call(Date) - 3600000;
        return {
            ok: false, status: 503,
            headers: { get: () => 'application/json' },
            json: async () => ({ message: 'upstream down' })
        };
    };
    let res;
    try {
        res = await call({ barcode: 'ZTOCLK0001' });
    } finally {
        Date.now = realNow;
    }
    // ⛔ នាឡិកាថយក្រោយ ➔ `elapsedSince()` ត្រឡប់ Infinity ➔ ថវិកាអស់ភ្លាម
    //   ➔ បោះបង់ឆាប់ (fail-open ក្នុងទិសសុវត្ថិភាព ៖ ឆ្លើយមុនត្រូវសម្លាប់)។
    ok('⛔ នាឡិកាថយក្រោយ មិនត្រូវពន្លាថវិកា (ការហៅ upstream ត្រូវទប់)',
        calls <= 2, { upstreamCalls: calls, retriesConfigured: 3 });
    ok('⛔ នៅតែឆ្លើយជា JSON ដែលមានឈ្មោះ មិនមែនព្យួរ',
        !!res && res.statusCode >= 500 && /ZTO_/.test(String(res.body)),
        res && { status: res.statusCode, body: String(res.body).slice(0, 120) });

    // ទិសផ្ទុយ ៖ នាឡិកាធម្មតា ➔ ការព្យាយាមឡើងវិញនៅតែដើរដដែល
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=abcdefgh12345678', ZTO_UPSTREAM_RETRIES: '3' });
    let normalCalls = 0;
    global.fetch = async () => {
        normalCalls++;
        return {
            ok: false, status: 503,
            headers: { get: () => 'application/json' },
            json: async () => ({ message: 'upstream down' })
        };
    };
    await call({ barcode: 'ZTOCLK0002' });
    ok('⛔ ទិសផ្ទុយ ៖ នាឡិកាធម្មតា ➔ នៅតែព្យាយាមឡើងវិញដដែល',
        normalCalls >= 3, { upstreamCalls: normalCalls });
});

// ⛔ App Android (origin `https://localhost`) ហៅ Function ជា cross-origin ជាមួយ header ផ្ទាល់ខ្លួន ➜ browser ផ្ញើ
//    preflight OPTIONS ហើយ cache របស់ preflight ចងនឹង **URL ពេញ** ➜ barcode ក្នុង query = preflight **រាល់ការស្កេន**
//    (វាស់បានក្នុង Chromium ៖ ៥ សំណើ ➜ OPTIONS ៥; URL ថេរ + query ក្នុង header ➜ OPTIONS ១) ➜ APK ១.២–១.៧ វិ. ធៀប PWA ០.៦–០.៧ វិ.។
//    ដូច្នេះ App ផ្ញើ query ក្នុង header `X-Zoe-Query` ទៅ URL ថេរ ➜ Function ត្រូវអានវា **ដូច query string បេះបិទ**។
group('query ក្នុង header (APK)', async () => {
    console.log('\n== ២ខ. APK ៖ query ក្នុង header `X-Zoe-Query` (URL ថេរ ➜ cache preflight) ==');
    const lookup = async (query, headers) => {
        resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
        jsonResponder.last = null;
        global.fetch = jsonResponder(ORDER);
        const res = await call(query, headers);
        return { res, upstream: jsonResponder.last ? JSON.stringify([jsonResponder.last.url, jsonResponder.last.options.body]) : null };
    };
    const viaQuery = await lookup({ barcode: '77130500000012' });
    const viaHeader = await lookup({}, { 'x-zoe-query': 'barcode=77130500000012' });
    ok('ជាន់អប្បបរមា ៖ query string ➜ 200 + ហៅ upstream', viaQuery.res.statusCode === 200 && !!viaQuery.upstream, viaQuery.res.body);
    ok('⛔ header `x-zoe-query` ➜ ចម្លើយដូច query string បេះបិទ',
        viaHeader.res.statusCode === viaQuery.res.statusCode && viaHeader.res.body === viaQuery.res.body, viaHeader.res.body);
    ok('⛔ header `x-zoe-query` ➜ សំណើ upstream ដូចគ្នា', viaHeader.upstream === viaQuery.upstream, viaHeader.upstream);
    const nullQuery = await (async () => {
        resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
        global.fetch = jsonResponder(ORDER);
        return proxy.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'X-Zoe-Query': 'barcode=77130500000012' }, queryStringParameters: null });
    })();
    ok('queryStringParameters = null + header (ឈ្មោះអក្សរធំ) ➜ 200', nullQuery.statusCode === 200 && nullQuery.body === viaQuery.res.body, nullQuery.body);
    const both = await lookup({ barcode: '77130500000012' }, { 'x-zoe-query': 'barcode=<bad>' });
    ok('ទិសផ្ទុយ ៖ query string ឈ្នះ header (header មិនអាចសរសេរជាន់)', both.res.body === viaQuery.res.body, both.res.body);
    const proto = await lookup({}, { 'x-zoe-query': '__proto__=x&constructor=y&barcode=77130500000012' });
    ok('⛔ `__proto__` ក្នុង header មិនពុល prototype', proto.res.statusCode === 200 && ({}).x === undefined && typeof ({}).constructor === 'function', proto.res.body);
    const tooLong = await lookup({}, { 'x-zoe-query': 'barcode=77130500000012&pad=' + 'a'.repeat(4096) });
    ok('header វែងពេក ➜ មិនអាន (400 គ្មាន barcode · មិនហៅ upstream)', tooLong.res.statusCode === 400 && !tooLong.upstream, tooLong.res.statusCode);
    const preflight = await proxy.handler({ httpMethod: 'OPTIONS', headers: { origin: 'https://localhost', 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-zoe-proxy-key, x-zoe-query' }, queryStringParameters: {} });
    ok('preflight ពី https://localhost ➜ អនុញ្ញាត `x-zoe-query`', /x-zoe-query/.test(String(preflight.headers['Access-Control-Allow-Headers'] || '')), preflight.headers);
    ok('⛔ preflight Max-Age = 7200 (ពិដានរបស់ Chromium/WebView)', preflight.headers['Access-Control-Max-Age'] === '7200', preflight.headers['Access-Control-Max-Age']);
});

group('ការវិនិច្ឆ័យ ?diag=1', async () => {
    console.log('\n== ១០. ការវិនិច្ឆ័យ ?diag=1 (បញ្ជាក់ថា API ផ្លូវការភ្ជាប់រួច) ==');
    resetEnv({ ZTO_AUTHORIZATION: 'Bearer super-secret-official-token', ZTO_API_URL: 'https://openapi.zto.com/v1/x' });
    global.fetch = jsonResponder(ORDER);
    const diag = await call({ diag: '1' });
    const diagBody = JSON.parse(diag.body);
    ok('?diag=1 ➜ 200', diag.statusCode === 200, diag.statusCode);
    ok('ប្រាប់ថាកំពុងប្រើ auth ណា', diagBody.auth === 'authorization', diagBody.auth);
    ok('ប្រាប់ host និង method ពិត',
        diagBody.endpoint && diagBody.endpoint.host === 'openapi.zto.com' && diagBody.endpoint.method === 'POST', diagBody.endpoint);
    ok('ប្រាប់ **ឈ្មោះ** header ដែលផ្ញើ',
        Array.isArray(diagBody.requestHeaders) && diagBody.requestHeaders.indexOf('Authorization') !== -1, diagBody.requestHeaders);
    ok('⛔ **តម្លៃសម្ងាត់មិនចេញសោះ**', diag.body.indexOf('super-secret-official-token') === -1, diag.body);
    ok('ប្រាប់ថាមិនផ្ញើ header ក្លែងរបស់ browser', diagBody.browserHeaders === false, diagBody.browserHeaders);
    ok('ប្រាប់ថវិកាពេលពិត',
        diagBody.timing && diagBody.timing.budgetMs > 0 && diagBody.timing.upstreamTimeoutMs > 0, diagBody.timing);

    // ⛔ «ទាញយឺត» វាស់មិនបាន បើ Function មិនកត់ពេល ZTO ឆ្លើយ (សំណើម្ចាស់គម្រោង) ➜ `upstreamTiming` ក្នុង `?diag=1` ៖
    //    `/detail` · បញ្ជី · ចុះហត្ថលេខា ដាច់ពីគ្នា · count · lastMs · avgMs · maxMs · timeouts · ageMs (តែលេខ · តាម container)។
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_CACHE_TTL_MS: '0' });
    const slowResponder = jsonResponder(ORDER);
    global.fetch = async (url, options) => {
        await new Promise((resolve) => setTimeout(resolve, 40));
        return slowResponder(url, options);
    };
    await call({ barcode: '77130500000012' });
    const timing = JSON.parse((await call({ diag: '1' })).body).upstreamTiming;
    ok('⛔ `?diag=1` កត់ពេល ZTO ឆ្លើយ `/detail` (count · lastMs · avgMs · maxMs ≥ ពេលពិត · timeouts 0)',
        !!timing && timing.detail.count === 1 && timing.detail.lastMs >= 35 && timing.detail.avgMs >= 35
        && timing.detail.maxMs >= 35 && timing.detail.timeouts === 0 && timing.detail.ageMs >= 0, JSON.stringify(timing));
    ok('⛔ ទិសផ្ទុយ ៖ បញ្ជី/ចុះហត្ថលេខាមិនបានហៅ ➜ count 0 · null',
        !!timing && timing.list.count === 0 && timing.list.lastMs === null && timing.signed.count === 0
        && timing.signed.avgMs === null, JSON.stringify(timing));
    ok('⛔ `upstreamTiming` មានតែលេខ ឬ null (គ្មានអត្ថបទ · URL · Cookie)',
        !!timing && ['detail', 'list', 'signed'].every((kind) => Object.values(timing[kind])
            .every((v) => v === null || typeof v === 'number')), JSON.stringify(timing));

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=super-secret-cookie' });
    const diagCookie = await call({ diag: '1' });
    ok('ទិសផ្ទុយ ៖ Cookie mode ➜ auth:"cookie" និង browserHeaders:true',
        JSON.parse(diagCookie.body).auth === 'cookie' && JSON.parse(diagCookie.body).browserHeaders === true, diagCookie.body);
    ok('⛔ តម្លៃ Cookie មិនចេញសោះ', diagCookie.body.indexOf('super-secret-cookie') === -1);

    resetEnv({});
    const diagNone = await call({ diag: '1' });
    ok('គ្មាន auth ➜ ?diag=1 នៅតែឆ្លើយ (ជួយរកមូលហេតុ)',
        diagNone.statusCode === 200 && JSON.parse(diagNone.body).auth === 'none', diagNone.body);
    const diagNoKey = await proxy.handler({ httpMethod: 'GET', headers: {}, queryStringParameters: { diag: '1' } });
    ok('⛔ ?diag=1 នៅតែត្រូវការសោ', diagNoKey.statusCode === 401, diagNoKey.statusCode);
});

// ────────────────────────────────────────────────────────────────────────────
// ១២. សោតាមហាង · អត្តសញ្ញាណលើ `/detail` · កំណត់សាខា (សំណើម្ចាស់គម្រោង ៖ ជម្រើស ២ · ៣ · ៤)
// ────────────────────────────────────────────────────────────────────────────
// ⛔ ថ្នាក់ ៖ `/detail` (លេខទូរស័ព្ទ · COD) ចងតែ `ZTO_PROXY_KEY` តែមួយគ្រប់ហាង ➜ សោលេចពីទូរស័ព្ទហាងមួយ = អានកញ្ចប់ ZTO គ្រប់សាខា
//    ដោយគ្មានគណនី ខណៈ `?list=1` ចងអត្តសញ្ញាណ និងសាខារួចហើយ។ ច្បាប់ ៖ (២) `ZTO_PROXY_KEYS` (`label=key` ក្នុងមួយហាង · បិទហាងមួយបាន ·
//    `?diag=1` ប្រាប់ label) · (៣) `ZTO_DETAIL_IDENTITY` = `off` (លំនាំដើម) | `optional` | `require` ៖ `require` ➜ គ្មាន/មិនត្រឹមត្រូវ ID token ➜
//    401 `ZTO_IDENTITY_REQUIRED` មុន cache និង ZTO · ផ្ទៀងមិនបាន (certs) ➜ 503 `ZTO_IDENTITY_UNAVAILABLE` · (៤) `ZTO_DETAIL_BRANCH_PATHS` ៖
//    ឆ្លើយតែកញ្ចប់ដែលសាខា (វាលក្នុងកំណត់ត្រា ZTO) = សាខារបស់គណនី ➜ ផ្សេង/គ្មាន ➜ 200 `found:false` `ZTO_OTHER_BRANCH` (គ្មានលេខទូរស័ព្ទ · COD) ·
//    cache មិនរំលងការពិនិត្យណាមួយ។
// ⛔ ការពិនិត្យប្រឆាំង (workflow) ៖ សាខា Firebase មកពី `email` ដែលអ្នកប្រើប្តូរខ្លួនឯងបាន (`accounts:update`) ➜ បុគ្គលិកហាង A ប្តូរ email ទៅ
//    `@zoew<សាខា B>.com` ➜ អានលេខទូរស័ព្ទ · COD ហាង B ➜ គម្រោង Firebase នីមួយៗត្រូវចងសាខាលើ server (`FIREBASE_PROJECT_IDS` `projectId:សាខា|សាខា`) ៖
//    email ក្រៅសាខាដែលចង ➜ មិនមានសាខា (`/detail` `branch:project-mismatch` · `?list=1` `site:no-account`) · គម្រោងមិនចង + កំណត់សាខា `/detail` ➜
//    `branch:project-unbound` (fail-closed) · Supabase ៖ គណនីគ្មានហាង (`my_account()` ០ ជួរ) ➜ មិនមែនគណនីដែលផ្ទៀងរួច · `optional` គ្មានការកំណត់សាខា
//    មិនរង់ចាំការផ្ទៀង (Supabase/certs ព្យួរ ➜ មិនបន្ថែម ៣ វិ. លើរាល់ការស្កេន) · `?diag=1` រាប់ verified/missing/rejected/unavailable (ច្រកសម្រេចប្តូរ
//    `require`) · ផ្ទៀងមិនបាន/កំណត់ខុសលើ server ➜ 503 មិនមែន 401 · ផ្លូវវាលសាខាច្រើន ➜ ត្រូវតែមួយក៏គ្រប់។
const KEY_A = 'shop-a-key-0123456789abcdef';
const KEY_B = 'shop-b-key-0123456789abcdef';
const KEY_PADDED = 'c2hvcC1jLWtleS0wMTIzNDU2Nzg5==';
const ORDER_SITE = { success: true, data: Object.assign({}, ORDER.data, { dispSiteCode: '12345' }) };

function bodyOf(res) {
    try { return JSON.parse(res.body); } catch (_) { return null; }
}

function callAs(query, key, token) {
    const headers = { 'x-zoe-proxy-key': key };
    if (token) headers['x-zoe-id-token'] = token;
    return proxy.handler({ httpMethod: 'GET', headers, queryStringParameters: query });
}

function ztoCalls() {
    return jsonResponder.calls || 0;
}

function serveOrder(order) {
    jsonResponder.calls = 0;
    global.fetch = withCerts(jsonResponder(order));
}

const SB_URL = 'https://x.supabase.co';
function sbToken(sub) {
    return tokenFor('u@x.com', { claims: { iss: SB_URL + '/auth/v1', role: 'authenticated', sub: sub || 'sb-user' } });
}

function serveWithSupabase(order, account) {
    jsonResponder.calls = 0;
    const zto = withCerts(jsonResponder(order));
    global.fetch = async (href, init) => {
        if (String(href).indexOf('supabase.co') !== -1) {
            if (account === 'hang') return new Promise(() => {});
            if (account === 'throw') throw new TypeError('fetch failed');
            return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => account };
        }
        return zto(href, init);
    };
}

const settleBackground = () => new Promise((resolve) => setTimeout(resolve, 50));

group('សោតាមហាង · អត្តសញ្ញាណ /detail · សាខា', async () => {
    console.log('\n== ១២. សោតាមហាង · អត្តសញ្ញាណ /detail · សាខា ==');
    const B = { barcode: '77130500000012' };

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_PROXY_KEYS: 'shopa=' + KEY_A + ', shopb=' + KEY_B + '\nshopc=' + KEY_PADDED });
    delete process.env.ZTO_PROXY_KEY;
    serveOrder(ORDER);
    const a = await callAs(B, KEY_A);
    const b = await callAs(B, KEY_B);
    const c = await callAs(B, KEY_PADDED);
    ok('⛔ (២) `ZTO_PROXY_KEYS` ៖ សោហាង A · B · សោមាន `=` ខាងចុង ➜ 200',
        a.statusCode === 200 && b.statusCode === 200 && c.statusCode === 200, [a.statusCode, b.statusCode, c.statusCode]);
    const legacyGone = await callAs(B, KEY);
    const stranger = await callAs(B, 'stranger-key-0123456789abcdef');
    const prefix = await callAs(B, KEY_A.slice(0, -1));
    ok('⛔ (២) សោដែលមិនមានក្នុងបញ្ជី · សោកាត់មួយតួ ➜ 401 (គ្មាន ZTO_PROXY_KEY ចាស់)',
        legacyGone.statusCode === 401 && stranger.statusCode === 401 && prefix.statusCode === 401,
        [legacyGone.statusCode, stranger.statusCode, prefix.statusCode]);
    const diagA = await callAs({ diag: '1' }, KEY_A);
    const diagABody = bodyOf(diagA) || {};
    ok('⛔ (២) `?diag=1` ប្រាប់ label នៃសោដែលប្រើ (`shopa`) · ចំនួនសោ ៣',
        !!diagABody.access && diagABody.access.keyLabel === 'shopa' && diagABody.access.keys === 3, diagABody.access);
    ok('⛔ (២) តម្លៃសោមិនចេញក្នុង `?diag=1`',
        diagA.body.indexOf(KEY_A) === -1 && diagA.body.indexOf(KEY_B) === -1 && diagA.body.indexOf(KEY_PADDED) === -1, diagA.body.slice(0, 200));

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_PROXY_KEYS: 'shopa=' + KEY_A });
    serveOrder(ORDER);
    const legacyKept = await callAs(B, KEY);
    const legacyDiag = bodyOf(await callAs({ diag: '1' }, KEY)) || {};
    ok('(២) `ZTO_PROXY_KEY` ចាស់នៅដំណើរការជាមួយ `ZTO_PROXY_KEYS` (ការផ្លាស់ម្តងមួយហាង) · label `default`',
        legacyKept.statusCode === 200 && !!legacyDiag.access && legacyDiag.access.keyLabel === 'default', [legacyKept.statusCode, legacyDiag.access]);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_PROXY_KEYS: 'nolabel,Bad!=' + KEY_B + ',short=abc,shopa=' + KEY_A + ',shopa=' + KEY_B });
    delete process.env.ZTO_PROXY_KEY;
    serveOrder(ORDER);
    const goodLeft = await callAs(B, KEY_A);
    const badKey = await callAs(B, KEY_B);
    const badDiag = bodyOf(await callAs({ diag: '1' }, KEY_A)) || {};
    ok('⛔ (២) ធាតុខុស (គ្មាន label · label ខុស · សោខ្លី · label ស្ទួន) ➜ មិនផ្តល់សិទ្ធិ · ធាតុត្រឹមត្រូវនៅដំណើរការ · `?diag=1` រាប់ធាតុខុស',
        goodLeft.statusCode === 200 && badKey.statusCode === 401 && !!badDiag.access && badDiag.access.invalidKeys === 4,
        [goodLeft.statusCode, badKey.statusCode, badDiag.access]);
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_PROXY_KEYS: 'default=' + KEY_A + ',shopa=' + KEY + ',shopb=' + KEY_B + ',shopc=' + KEY_B });
    serveOrder(ORDER);
    const twinDiag = bodyOf(await callAs({ diag: '1' }, KEY)) || {};
    const stolenLabel = await callAs(B, KEY_A);
    ok('⛔ (២) label ឬសោដែលស្ទួននឹង `ZTO_PROXY_KEY` ចាស់ ឬនឹងហាងមុន ➜ បដិសេធ ៣ ធាតុ (សោមួយមិនតំណាងហាង ២)',
        !!twinDiag.access && twinDiag.access.keyLabel === 'default' && twinDiag.access.keys === 2 && twinDiag.access.invalidKeys === 3 && stolenLabel.statusCode === 401,
        [twinDiag.access, stolenLabel.statusCode]);
    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_PROXY_KEYS: 'short=abc' });
    delete process.env.ZTO_PROXY_KEY;
    const noneValid = await callAs(B, 'abc');
    ok('(២) គ្មានសោត្រឹមត្រូវណាមួយ ➜ 503 `ZTO_PROXY_NOT_CONFIGURED`',
        noneValid.statusCode === 503 && (bodyOf(noneValid) || {}).code === 'ZTO_PROXY_NOT_CONFIGURED', noneValid.body);

    const site = tokenForSite('12345');
    const otherSite = tokenForSite('99999');
    const forged = tokenFor('u@zoew12345.com', { forge: true });
    const idEnv = (extra) => resetEnv(Object.assign({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', FIREBASE_PROJECT_IDS: TEST_PROJECT }, extra || {}));
    const BOUND = TEST_PROJECT + ':12345|99999';
    const sbEnv = (extra) => resetEnv(Object.assign({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', SUPABASE_URL: SB_URL, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' }, extra || {}));

    idEnv({});
    serveOrder(ORDER);
    const defaultNoToken = await callAs(B, KEY);
    ok('(៣) លំនាំដើម (`ZTO_DETAIL_IDENTITY` មិនកំណត់) ➜ គ្មាន token នៅ 200 (ឧបករណ៍ចាស់មិនដាច់)',
        defaultNoToken.statusCode === 200 && !!(bodyOf(defaultNoToken) || {}).phone, defaultNoToken.body);

    idEnv({ ZTO_DETAIL_IDENTITY: 'require' });
    serveOrder(ORDER);
    const missing = await callAs(B, KEY);
    const missingBody = bodyOf(missing) || {};
    ok('⛔ (៣) `require` + គ្មាន ID token ➜ 401 `ZTO_IDENTITY_REQUIRED` `idtoken:missing` · មិនហៅ ZTO',
        missing.statusCode === 401 && missingBody.code === 'ZTO_IDENTITY_REQUIRED' && missingBody.reason === 'idtoken:missing'
        && ztoCalls() === 0, [missing.statusCode, missing.body, ztoCalls()]);
    const forgedRes = await callAs(B, KEY, forged);
    ok('⛔ (៣) `require` + token ក្លែង ➜ 401 `idtoken:signature` · មិនហៅ ZTO',
        forgedRes.statusCode === 401 && (bodyOf(forgedRes) || {}).reason === 'idtoken:signature' && ztoCalls() === 0, forgedRes.body);
    const good = await callAs(B, KEY, site);
    ok('(៣) `require` + token ត្រឹមត្រូវ ➜ 200 + លេខទូរស័ព្ទ',
        good.statusCode === 200 && (bodyOf(good) || {}).phone === '0970008508' && ztoCalls() === 1, good.body);
    const cachedNoToken = await callAs(B, KEY);
    ok('⛔ (៣) cache មិនរំលងអត្តសញ្ញាណ ៖ ក្រោយលទ្ធផលចូល cache · គ្មាន token ➜ 401',
        cachedNoToken.statusCode === 401 && cachedNoToken.body.indexOf('0970008508') === -1, cachedNoToken.body);
    const cachedWithToken = await callAs(B, KEY, site);
    ok('ទិសផ្ទុយ ៖ token ត្រឹមត្រូវ ➜ cache នៅឆ្លើយ (មិនហៅ ZTO ម្តងទៀត)',
        cachedWithToken.statusCode === 200 && (bodyOf(cachedWithToken) || {}).cached === true && ztoCalls() === 1, cachedWithToken.body);
    const diagRequire = await callAs({ diag: '1' }, KEY);
    ok('(៣) `?diag=1` នៅត្រូវការតែសោ (🩺 · ឧបករណ៍ Sync) · ប្រាប់របៀប `require`',
        diagRequire.statusCode === 200 && ((bodyOf(diagRequire) || {}).access || {}).identity === 'require', diagRequire.body.slice(0, 200));

    idEnv({ ZTO_DETAIL_IDENTITY: 'require' });
    jsonResponder.calls = 0;
    const plain = jsonResponder(ORDER);
    global.fetch = async (href, init) => {
        if (String(href).indexOf('googleapis.com') !== -1) throw new TypeError('fetch failed');
        return plain(href, init);
    };
    const certsDown = await callAs(B, KEY, site);
    const certsBody = bodyOf(certsDown) || {};
    ok('⛔ (៣) ផ្ទៀងមិនបាន (certs Google មិនឆ្លើយ) ➜ 503 `ZTO_IDENTITY_UNAVAILABLE` (សាកម្តងទៀតបាន ≠ បដិសេធ) · មិនហៅ ZTO',
        certsDown.statusCode === 503 && certsBody.code === 'ZTO_IDENTITY_UNAVAILABLE' && certsBody.reason === 'idtoken:certs'
        && ztoCalls() === 0, [certsDown.statusCode, certsDown.body, ztoCalls()]);

    idEnv({ ZTO_DETAIL_IDENTITY: 'optional' });
    serveOrder(ORDER);
    const optNone = await callAs(B, KEY);
    const optForged = await callAs(B, KEY, forged);
    ok('(៣) `optional` ៖ គ្មាន token · token ក្លែង ➜ 200 (ដំណាក់កាលផ្លាស់ · មិនបដិសេធ)',
        optNone.statusCode === 200 && optForged.statusCode === 200, [optNone.statusCode, optForged.statusCode]);

    idEnv({ ZTO_DETAIL_IDENTITY: 'requre' });
    serveOrder(ORDER);
    const typo = await callAs(B, KEY, site);
    const typoBody = bodyOf(typo) || {};
    ok('⛔ (៣) តម្លៃខុស (`requre`) ➜ 503 `ZTO_CONFIG_INVALID` `detail-identity:invalid` (មិនបើកចំហស្ងាត់ៗ)',
        typo.statusCode === 503 && typoBody.code === 'ZTO_CONFIG_INVALID' && typoBody.reason === 'detail-identity:invalid' && ztoCalls() === 0, typo.body);

    idEnv({ FIREBASE_PROJECT_IDS: BOUND, ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    serveOrder(ORDER_SITE);
    const same = await callAs(B, KEY, site);
    const sameBody = bodyOf(same) || {};
    ok('(៤) សាខាត្រូវគ្នា (`dispSiteCode` = 12345 = សាខាគណនី) ➜ 200 + លេខទូរស័ព្ទ',
        same.statusCode === 200 && sameBody.phone === '0970008508', same.body);
    ok('(៤) ចម្លើយមិនបញ្ចេញវាលសាខាខាងក្នុង (`branches`)', !('branches' in sameBody), Object.keys(sameBody));
    const other = await callAs(B, KEY, otherSite);
    const otherBody = bodyOf(other) || {};
    ok('⛔ (៤) សាខាផ្សេង (99999) ➜ 200 `found:false` `ZTO_OTHER_BRANCH` · គ្មានលេខទូរស័ព្ទ · COD (cache មិនរំលង)',
        other.statusCode === 200 && otherBody.found === false && otherBody.code === 'ZTO_OTHER_BRANCH'
        && other.body.indexOf('0970008508') === -1 && !('cod' in otherBody) && ztoCalls() === 1, other.body);
    const noSiteAccount = await callAs(B, KEY, tokenFor('u@zoew.com'));
    ok('⛔ (៤) គណនីគ្មានលេខសាខា ➜ `ZTO_OTHER_BRANCH` (មិនបើកចំហ)',
        (bodyOf(noSiteAccount) || {}).code === 'ZTO_OTHER_BRANCH' && noSiteAccount.body.indexOf('0970008508') === -1, noSiteAccount.body);

    idEnv({ FIREBASE_PROJECT_IDS: BOUND, ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    serveOrder(ORDER);
    const noField = await callAs(B, KEY, site);
    const noFieldBody = bodyOf(noField) || {};
    ok('⛔ (៤) កំណត់ត្រា ZTO គ្មានវាលសាខា ➜ `ZTO_OTHER_BRANCH` `branch:missing` (fail-closed)',
        noFieldBody.code === 'ZTO_OTHER_BRANCH' && noFieldBody.reason === 'branch:missing' && noField.body.indexOf('0970008508') === -1, noField.body);

    idEnv({ FIREBASE_PROJECT_IDS: BOUND, ZTO_DETAIL_IDENTITY: 'optional', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    serveOrder(ORDER_SITE);
    const optAnon = await callAs(B, KEY);
    const optOther = await callAs(B, KEY, otherSite);
    ok('(៤) `optional` ៖ គ្មាន token ➜ 200 (មិនកំណត់) · token សាខាផ្សេង ➜ `ZTO_OTHER_BRANCH` (`optional` កំណត់សាខារួចលើគណនីដែលផ្ទៀងបាន ➜ មិនមែនដំណាក់កាលសាកល្បង)',
        optAnon.statusCode === 200 && !!(bodyOf(optAnon) || {}).phone && (bodyOf(optOther) || {}).code === 'ZTO_OTHER_BRANCH',
        [optAnon.body, optOther.body]);
    const optDiag = (bodyOf(await callAs({ diag: '1' }, KEY)) || {}).access || {};
    ok('(៤) `?diag=1` រាប់ការពិនិត្យសាខា (ត្រូវ ១ · ផ្សេង ០ · ផ្សេង ១) និងសាខាដែលឃើញ (គ្មានលេខទូរស័ព្ទ)',
        !!optDiag.branch && optDiag.branch.active === true && optDiag.branch.other === 1 && Array.isArray(optDiag.branch.seen)
        && optDiag.branch.seen.indexOf('12345') !== -1 && JSON.stringify(optDiag).indexOf('0970008508') === -1, optDiag);

    idEnv({ ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    serveOrder(ORDER_SITE);
    const offOther = await callAs(B, KEY, otherSite);
    const offDiag = (bodyOf(await callAs({ diag: '1' }, KEY)) || {}).access || {};
    ok('ទិសផ្ទុយ ៖ អត្តសញ្ញាណ `off` ➜ មិនកំណត់សាខា (200) · `?diag=1` ប្រាប់ថាមិនសកម្ម',
        offOther.statusCode === 200 && !!offDiag.branch && offDiag.branch.active === false, [offOther.statusCode, offDiag]);

    idEnv({ ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'bad path!' });
    serveOrder(ORDER_SITE);
    const badPath = await callAs(B, KEY, site);
    ok('(៤) ផ្លូវវាលខុស ➜ 503 `ZTO_CONFIG_INVALID` `field:branch`',
        badPath.statusCode === 503 && (bodyOf(badPath) || {}).reason === 'field:branch', badPath.body);

    idEnv({ ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    serveOrder(ORDER_SITE);
    const unbound = await callAs(B, KEY, site);
    const unboundBody = bodyOf(unbound) || {};
    ok('⛔ (៤) គម្រោង Firebase មិនចងសាខា (`FIREBASE_PROJECT_IDS` គ្មាន `:សាខា`) + កំណត់សាខា ➜ `ZTO_OTHER_BRANCH` `branch:project-unbound` (email ជាសញ្ញាដែលអ្នកប្រើប្តូរបាន)',
        unboundBody.code === 'ZTO_OTHER_BRANCH' && unboundBody.reason === 'branch:project-unbound' && unbound.body.indexOf('0970008508') === -1, unbound.body);

    idEnv({ FIREBASE_PROJECT_IDS: TEST_PROJECT + ':100', ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    serveOrder(ORDER_SITE);
    const spoof = await callAs(B, KEY, site);
    const spoofBody = bodyOf(spoof) || {};
    ok('⛔ (៤) បុគ្គលិកហាង A (គម្រោងចងសាខា 100) ប្តូរ email ទៅ `@zoew12345.com` (សាខា B) ➜ `ZTO_OTHER_BRANCH` `branch:project-mismatch` · គ្មានលេខទូរស័ព្ទ · COD',
        spoofBody.code === 'ZTO_OTHER_BRANCH' && spoofBody.reason === 'branch:project-mismatch' && spoof.body.indexOf('0970008508') === -1 && !('cod' in spoofBody), spoof.body);
    const spoofList = bodyOf(await callAs({ list: '1' }, KEY, site)) || {};
    ok('⛔ (៤) token ដដែលលើ `?list=1` ➜ `ZTO_LIST_NOT_CONFIGURED` `site:no-account` (គ្មានសាខាពី email ក្រៅការចង)',
        spoofList.code === 'ZTO_LIST_NOT_CONFIGURED' && spoofList.reason === 'site:no-account', spoofList);
    idEnv({ FIREBASE_PROJECT_IDS: TEST_PROJECT + ':12345', ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    serveOrder(ORDER_SITE);
    const boundSame = await callAs(B, KEY, site);
    const boundList = bodyOf(await callAs({ list: '1' }, KEY, site)) || {};
    ok('ទិសផ្ទុយ ៖ email ក្នុងសាខាដែលចង (12345) ➜ `/detail` 200 + លេខទូរស័ព្ទ · `?list=1` ឆ្លងច្រកអត្តសញ្ញាណ',
        boundSame.statusCode === 200 && (bodyOf(boundSame) || {}).phone === '0970008508'
        && boundList.reason !== 'site:no-account' && String(boundList.reason || '').indexOf('idtoken:') !== 0, [boundSame.body, boundList]);
    idEnv({ FIREBASE_PROJECT_IDS: TEST_PROJECT + ',other-proj:200', ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'dispSiteCode' });
    const bindDiag = ((bodyOf(await callAs({ diag: '1' }, KEY)) || {}).access || {}).branch || {};
    ok('(៤) `?diag=1` ប្រាប់ចំនួនគម្រោង Firebase ដែលមិនទាន់ចងសាខា (`unboundProjects`)', bindDiag.unboundProjects === 1, bindDiag);
    idEnv({ FIREBASE_PROJECT_IDS: TEST_PROJECT + ':bad code!', ZTO_DETAIL_IDENTITY: 'require' });
    serveOrder(ORDER_SITE);
    const badBind = await callAs(B, KEY, site);
    ok('⛔ (៤) ការចងសាខាខុសទម្រង់ ➜ 503 `ZTO_CONFIG_INVALID` `idtoken:project-unset` (fail-closed · មិនហៅ ZTO)',
        badBind.statusCode === 503 && (bodyOf(badBind) || {}).reason === 'idtoken:project-unset' && ztoCalls() === 0, badBind.body);

    const ORDER_TWO = { success: true, data: Object.assign({}, ORDER.data, { recSiteCode: '55555', dispSiteCode: '12345' }) };
    idEnv({ FIREBASE_PROJECT_IDS: TEST_PROJECT + ':12345|55555|99999', ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'recSiteCode,dispSiteCode' });
    serveOrder(ORDER_TWO);
    const viaSecond = bodyOf(await callAs(B, KEY, site)) || {};
    const viaFirst = bodyOf(await callAs(B, KEY, tokenForSite('55555'))) || {};
    const viaNone = bodyOf(await callAs(B, KEY, otherSite)) || {};
    ok('⛔ (៤) ផ្លូវវាលសាខា ២ ៖ ត្រូវវាលទី ២ (12345) · ត្រូវវាលទី ១ (55555) ➜ 200 + លេខទូរស័ព្ទ · មិនត្រូវទាំងពីរ (99999) ➜ `branch:other`',
        viaSecond.phone === '0970008508' && !('branches' in viaSecond) && viaFirst.phone === '0970008508'
        && viaNone.code === 'ZTO_OTHER_BRANCH' && viaNone.reason === 'branch:other', [viaSecond, viaFirst, viaNone]);

    sbEnv({ ZTO_DETAIL_IDENTITY: 'require' });
    serveWithSupabase(ORDER, []);
    const orphan = await callAs(B, KEY, sbToken('orphan'));
    const orphanBody = bodyOf(orphan) || {};
    ok('⛔ (៣) Supabase ៖ គណនីគ្មានហាង (`my_account()` ០ ជួរ) + `require` ➜ 401 `ZTO_IDENTITY_REQUIRED` `site:no-account` · មិនហៅ ZTO',
        orphan.statusCode === 401 && orphanBody.code === 'ZTO_IDENTITY_REQUIRED' && orphanBody.reason === 'site:no-account' && ztoCalls() === 0, orphan.body);
    const orphanList = bodyOf(await callAs({ list: '1' }, KEY, sbToken('orphan-list'))) || {};
    ok('ទិសផ្ទុយ ៖ គណនីដដែលលើ `?list=1` ➜ `site:no-account` ដដែល',
        orphanList.code === 'ZTO_LIST_NOT_CONFIGURED' && orphanList.reason === 'site:no-account', orphanList);
    sbEnv({ ZTO_DETAIL_IDENTITY: 'require' });
    serveWithSupabase(ORDER, [{ status: 'active', branch_code: '12345' }]);
    const member = await callAs(B, KEY, sbToken('member'));
    ok('ទិសផ្ទុយ ៖ Supabase សមាជិកហាងសកម្ម ➜ 200 + លេខទូរស័ព្ទ', member.statusCode === 200 && (bodyOf(member) || {}).phone === '0970008508', member.body);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t', ZTO_DETAIL_IDENTITY: 'require' });
    serveOrder(ORDER);
    const noProjects = await callAs(B, KEY, site);
    ok('⛔ (៣) `require` គ្មាន `FIREBASE_PROJECT_IDS` ➜ 503 `ZTO_CONFIG_INVALID` `idtoken:project-unset` (មិនមែន 401 «ចូលម្តងទៀត») · មិនហៅ ZTO',
        noProjects.statusCode === 503 && (bodyOf(noProjects) || {}).code === 'ZTO_CONFIG_INVALID' && (bodyOf(noProjects) || {}).reason === 'idtoken:project-unset'
        && ztoCalls() === 0, noProjects.body);
    sbEnv({ ZTO_DETAIL_IDENTITY: 'require' });
    serveWithSupabase(ORDER, 'throw');
    const sbDown = await callAs(B, KEY, sbToken('down'));
    ok('⛔ (៣) Supabase `my_account()` មិនឆ្លើយ ➜ 503 `ZTO_IDENTITY_UNAVAILABLE` `idtoken:supabase-unreachable` · មិនហៅ ZTO',
        sbDown.statusCode === 503 && (bodyOf(sbDown) || {}).code === 'ZTO_IDENTITY_UNAVAILABLE' && (bodyOf(sbDown) || {}).reason === 'idtoken:supabase-unreachable'
        && ztoCalls() === 0, sbDown.body);
    idEnv({ ZTO_DETAIL_IDENTITY: 'require' });
    serveOrder(ORDER);
    const sbUnset = await callAs(B, KEY, sbToken('unset'));
    ok('⛔ (៣) token Supabase តែ Function គ្មាន `SUPABASE_URL` ➜ 503 `ZTO_CONFIG_INVALID` `idtoken:supabase-unset`',
        sbUnset.statusCode === 503 && (bodyOf(sbUnset) || {}).code === 'ZTO_CONFIG_INVALID' && (bodyOf(sbUnset) || {}).reason === 'idtoken:supabase-unset', sbUnset.body);

    sbEnv({ ZTO_DETAIL_IDENTITY: 'optional' });
    serveWithSupabase(ORDER, 'hang');
    const hangStart = Date.now();
    const hung1 = await callAs(B, KEY, sbToken('hang'));
    const hungFirstMs = Date.now() - hangStart;
    const hangCached = Date.now();
    const hung2 = await callAs(B, KEY, sbToken('hang'));
    const hungCachedMs = Date.now() - hangCached;
    ok('⛔ (៣) `optional` គ្មានការកំណត់សាខា + Supabase ព្យួរ ➜ មិនរង់ចាំការផ្ទៀង (ការស្កេនដំបូង < ១ វិ. · cache < ០.៥ វិ.)',
        hung1.statusCode === 200 && hung2.statusCode === 200 && hungFirstMs < 1000 && hungCachedMs < 500, [hungFirstMs, hungCachedMs]);

    idEnv({ ZTO_DETAIL_IDENTITY: 'optional' });
    jsonResponder.calls = 0;
    const certsDownOrder = jsonResponder(ORDER);
    global.fetch = async (href, init) => {
        if (String(href).indexOf('googleapis.com') !== -1) throw new TypeError('fetch failed');
        return certsDownOrder(href, init);
    };
    await callAs(B, KEY, site);
    await settleBackground();
    serveOrder(ORDER);
    await callAs(B, KEY);
    await callAs(B, KEY, forged);
    await callAs(B, KEY, site);
    await settleBackground();
    const counted = (bodyOf(await callAs({ diag: '1' }, KEY)) || {}).access || {};
    const countedAgain = (bodyOf(await callAs({ diag: '1' }, KEY)) || {}).access || {};
    ok('⛔ (៣) `?diag=1` រាប់ (`optional`) ៖ verified ១ · missing ១ · rejected ១ · unavailable ១ · `?diag=1` ខ្លួនឯងមិនរាប់ (ច្រកសម្រេចប្តូរ `require`)',
        counted.verified === 1 && counted.missing === 1 && counted.rejected === 1 && counted.unavailable === 1
        && countedAgain.verified === 1 && countedAgain.missing === 1 && countedAgain.rejected === 1 && countedAgain.unavailable === 1, [counted, countedAgain]);

    resetEnv({ ZTO_COOKIE: 'BOS-MAN-SESSION=t' });
    serveOrder(ORDER);
    const preflight = await proxy.handler({ httpMethod: 'OPTIONS', headers: { origin: 'https://localhost', 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-zoe-proxy-key, x-zoe-id-token' }, queryStringParameters: {} });
    ok('APK ៖ preflight អនុញ្ញាត `x-zoe-id-token`', /x-zoe-id-token/.test(String(preflight.headers['Access-Control-Allow-Headers'] || '')), preflight.headers);
});

// ────────────────────────────────────────────────────────────────────────────
// ១១. ពិដានពេលខាង client ត្រូវស៊ីនឹងថវិកាខាង server
// ────────────────────────────────────────────────────────────────────────────
queue.then(() => {
    console.log('\n== ១១. ពិដានពេលខាង client ==');
    const budget = /const budgetMs = |ZTO_REQUEST_BUDGET_MS, (\d+),/.exec(FUNCTION_SRC);
    const serverBudget = budget ? Number(budget[1]) : 0;
    const clientZto = /const ZTO_AUTO_LOOKUP_TIMEOUT_MS = (\d+);/.exec(APP_SRC);
    const clientTest = /const ZTO_TEST_TIMEOUT_MS = (\d+);/.exec(APP_SRC);
    const clientApi = /const AUTO_LOOKUP_TIMEOUT_MS = (\d+);/.exec(APP_SRC);
    ok('រកឃើញថវិកា server លំនាំដើម', serverBudget > 0, serverBudget);
    ok('រកឃើញពិដានខាង client', !!(clientZto && clientTest && clientApi));
    if (clientZto && clientTest && clientApi && serverBudget) {
        ok('ពិដានស្កេន ZTO >= ថវិកា server + ៣ វិ.',
            Number(clientZto[1]) >= serverBudget + 3000, { client: Number(clientZto[1]), server: serverBudget });
        ok('⛔ ពិដានស្កេន ZTO លែងរង់ចាំ Chromium (<= ៣០ វិ.)',
            Number(clientZto[1]) <= 30000, Number(clientZto[1]));
        ok('⛔ ប៊ូតុងសាកល្បងលឿនជាងផ្លូវស្កេន',
            Number(clientTest[1]) < Number(clientZto[1]), { test: Number(clientTest[1]), scan: Number(clientZto[1]) });
        ok('ផ្លូវ Apps Script នៅដដែល (១៦ វិ.)', Number(clientApi[1]) === 16000, Number(clientApi[1]));
    }

    const lookupStart = APP_SRC.indexOf('async function attemptAutoLookup(');
    const lookupEnd = APP_SRC.indexOf('\n    function openExchangeRateModal(', lookupStart);
    const lookupSource = lookupStart === -1 ? '' : APP_SRC.slice(lookupStart, lookupEnd);
    // ⛔ `lookupResponseError()` ជាអ្នកសាងកំហុស lookup **តែមួយ** — វាភ្ជាប់
    //    `lookupCode`/`lookupReason` ទាំងផ្លូវដែលឆ្លងកាត់ `retryAsync()` និង
    //    ផ្លូវឆ្លើយតបមិន ok។ ⚠️ ការអះអាងខាងក្រោមជា **ការវាស់ឈ្មោះ** ប៉ុណ្ណោះ;
    //    ការវាស់ថាសាខាសារ **ឈានដល់បានពិត** នៅក្នុង
    //    `lookup-failure-identity-test.js` (រត់កូដពិត)។
    const errorBuilder = APP_SRC.indexOf('function lookupResponseError(') === -1 ? ''
        : APP_SRC.slice(APP_SRC.indexOf('function lookupResponseError('), APP_SRC.indexOf('function lookupResponseError(') + 400);
    ok('ផ្លូវស្កេនយក `code` ពី proxy', errorBuilder.indexOf('error.lookupCode = body && body.code') !== -1);
    ok('ផ្លូវស្កេនយក `reason` ពី proxy', errorBuilder.indexOf('error.lookupReason = safeLookupReason(body && body.reason)') !== -1);
    ok('⛔ ការឆ្លើយតបមិន ok ប្រើអ្នកសាងកំហុសដដែល (អត្តសញ្ញាណមិនបាត់)',
        lookupSource.indexOf('throw lookupResponseError(out.res.status, data, false)') !== -1);
    ok('សារ ZTO_AUTH_EXPIRED ប្រាប់ថា ZTO បដិសេធ Cookie ដោយមិនអះអាងថាផុតកំណត់តាមពេល',
        lookupSource.indexOf("e.lookupCode === 'ZTO_AUTH_EXPIRED'") !== -1
        && /ZTO បដិសេធ Cookie/.test(lookupSource) && !/Cookie[^'"`\n]{0,40}ផុតកំណត់/.test(lookupSource));
    ok('សារ ZTO_CONFIG_INVALID មាន', lookupSource.indexOf("e.lookupCode === 'ZTO_CONFIG_INVALID'") !== -1);
    ok('សារ ZTO_RATE_LIMITED មាន', lookupSource.indexOf("e.lookupCode === 'ZTO_RATE_LIMITED'") !== -1);

    const retryStart = APP_SRC.indexOf('function retryTransientLookupResponse(');
    const retrySource = retryStart === -1 ? '' : APP_SRC.slice(retryStart, retryStart + 600);
    ok('⛔ Config ខុសមិនត្រូវព្យាយាមឡើងវិញ (503 ជាសាលក្រមស្ថាពរ)',
        retrySource.indexOf('ZTO_CONFIG_INVALID') !== -1 && retrySource.indexOf('ZTO_PROXY_NOT_CONFIGURED') !== -1,
        retrySource.slice(0, 300));

    // ការច្រោះ `reason` មុនចូល DOM នៅដដែល
    const ctx = { console };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    const safeStart = APP_SRC.indexOf('    function safeLookupReason(');
    if (safeStart !== -1) {
        let depth = 0, end = APP_SRC.indexOf('{', safeStart);
        for (let i = end; i < APP_SRC.length; i++) {
            if (APP_SRC[i] === '{') depth++;
            else if (APP_SRC[i] === '}') { depth--; if (!depth) { end = i + 1; break; } }
        }
        vm.runInContext(APP_SRC.slice(safeStart, end).replace(/^\s{4}/gm, ''), ctx);
        const probe = vm.runInContext('[' + [
            "safeLookupReason('api-url:not-https')",
            "safeLookupReason('body:invalid-json')",
            "safeLookupReason('<img src=x onerror=alert(1)>')",
            "safeLookupReason(null)"
        ].join(',') + ']', ctx);
        ok('⛔ `reason` ត្រូវច្រោះមុនចូល DOM (២ ខាង)',
            JSON.stringify(Array.from(probe)) === JSON.stringify(['api-url:not-https', 'body:invalid-json', '', '']),
            Array.from(probe));
    } else {
        ok('រកឃើញ safeLookupReason()', false);
    }

    global.fetch = SAVED_FETCH;
    ENV_NAMES.forEach((name) => {
        if (SAVED_ENV[name] === undefined) delete process.env[name];
        else process.env[name] = SAVED_ENV[name];
    });

    console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
    process.exit(fail ? 1 : 0);
});
