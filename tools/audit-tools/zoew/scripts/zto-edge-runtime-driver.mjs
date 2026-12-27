// រត់ bundle Edge ពិត (`supabase/functions/zto-order-detail/zto-palm-edge.js`) លើ runtime ដែលហៅវា (Node ឬ Deno) ជាមួយ ZTO ក្លែង និងឃ្លាំង Palm ក្លែង
// ហើយបោះពុម្ព JSON មួយបន្ទាត់នៃលទ្ធផលគ្រប់ផ្លូវ Palm ➜ `tests/zto-palm-edge-runtime.test.ts` ប្រៀប Node ជាមួយ Deno ដែល Supabase ប្រើ។
// ⛔ គ្មានបណ្តាញ ៖ `fetch` ត្រូវជំនួសទាំងស្រុង · URL មិនស្គាល់ ➜ throw។ តម្លៃសម្ងាត់ខាងក្រោមជាតម្លៃសាកល្បង។
//   node …/zto-edge-runtime-driver.mjs <file:// URL នៃ bundle> <លេខទូរស័ព្ទ AES> <លេខទូរស័ព្ទ ១៦ តួ AES>
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import process from 'node:process';
import { STORE_URL, createFakePalmStore, edgeStoreEnv } from '../tests/helpers/palm-store-fake.ts';

const KEY = 'edge-runtime-proxy-key-0123456789';
const CODE = '77130500000012';
const SITE = 'KH001';
const EDGE_URL = 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/zto-order-detail';
const PHOTO = '/9j/AAECAwQF/9k=';
const env = {
    ZTO_PROXY_KEY: KEY, ZTO_PROXY_KEYS: '', ZTO_PALM_SESSION_SECRET: 'edge-runtime-session-secret-at-least-32-chars',
    ZTO_PALM_SIGN_KEY: 'edge-runtime-sign-key', ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16', ZTO_DETAIL_IDENTITY: 'off', ZTO_DETAIL_BRANCH_PATHS: '',
    ZOE_ALLOWED_ORIGINS: 'https://zoew.netlify.app', ...edgeStoreEnv()
};
for (const [name, value] of Object.entries(env)) process.env[name] = value;

const store = createFakePalmStore();
const zto = { calls: [], passwords: [], login: null, phone: '012345678', signed: false, dispatched: false };
const token = ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify({ sub: JSON.stringify({ accessToken: 'synthetic-sso' }) })).toString('base64url'), 'signature'].join('.');
const reply = (result) => Response.json({ status: true, result });

globalThis.fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : String(input);
    if (href.startsWith(STORE_URL + '/')) return store.fetch(href, init);
    const url = new URL(href);
    const path = url.pathname;
    if (url.hostname === 'aargus-api.ztoglobal.com') {
        zto.calls.push(path);
        if (path === '/getUserInfo') return Response.json({ success: true, data: { siteCode: SITE } });
        if (path === '/scan/page/scan') {
            return Response.json({ success: true, data: { total: 1, result: [{ scanBillCode: CODE, scanTime: '2026-10-17 09:00:00', scanTypeCode: '03', consigneeMobile: zto.phone,
                agentAmount: 5.3, fcAmount: 0 }] } });
        }
    }
    if (url.hostname !== 'aargus-api.ztoglobal.net') throw new Error('unexpected fetch ' + url.hostname + path);
    const body = JSON.parse(String(init.body));
    const signature = createHash('md5').update(String(init.body) + env.ZTO_PALM_SIGN_KEY, 'utf8').digest('base64');
    if (init.headers['x-sign'] !== signature) throw new Error('x-sign');
    zto.calls.push(path);
    if (path === '/zto/system/v1/doLogin') {
        zto.passwords.push(body.password);
        return zto.login ? zto.login() : reply({ token, countryCode: 'KH', siteCode: SITE, siteName: 'Test branch' });
    }
    if (path === '/zto/basic/v1/billInfoQuery') return reply({ billCode: CODE, consigneeMobile: zto.phone, cod: '6.55', dod: '1.25' });
    if (path === '/zto/dispatch/v1/queryDispatchList') {
        return reply({ list: [{ billCode: CODE, billStatus: '5', consigneeMobile: zto.phone, cod: 2.5, dod: 0 }], pageNum: 1, pages: 1, total: 1 });
    }
    if (path === '/zto/locus/v1/queryTrackInfo') {
        const action = zto.signed ? '5' : zto.dispatched ? '4' : '3';
        return reply([{ mail: { mailNo: CODE, isSign: zto.signed ? 1 : 0 }, tracks: [{ mailNo: CODE, action, time: '2026-10-17 09:00:00', siteCode: SITE }] }]);
    }
    if (path === '/zto/collect/v1/queryPreOrderByBillCode') return reply({ billCode: CODE, consigneeName: 'សុខា', agentAmount: 10, fcAmount: 2 });
    if (path === '/zto/basic/v1/saveScanInfo') {
        if (body[0]?.scanTypeCode === '04') zto.dispatched = true;
        if (body[0]?.scanTypeCode === '05') zto.signed = true;
        return reply([]);
    }
    if (path.endsWith('/add')) return reply('log-id');
    return reply(null);
};

const bundle = await import(process.argv[2]);
const edge = bundle.createEdgeHandler({ env: (name) => env[name] });

async function send(query, body, headers = {}) {
    const res = await edge(new Request(EDGE_URL + '?' + query, {
        method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-zoe-proxy-key': KEY, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
    }));
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (_) {}
    return { status: res.status, body: parsed };
}

const PICK = ['success', 'code', 'reason', 'error', 'shared', 'rejected', 'account', 'found', 'phone', 'cod', 'dod', 'ztoClosed', 'ztoArrivalAt', 'ztoSignedAt', 'signed', 'signedRows', 'candidates',
    'stage', 'complete', 'phase', 'verified', 'configured', 'route', 'probed'];
const view = (answer) => ({ status: answer.status, body: Object.fromEntries(PICK.filter((k) => answer.body && k in answer.body).map((k) => [k, answer.body[k]])) });
const out = {};
async function step(name, run) {
    const before = zto.calls.length;
    const answer = await run();
    out[name] = { ...view(answer), zto: zto.calls.slice(before) };
    return answer.body || {};
}
const account = (password) => ({ username: 'edge-operator', password, deviceSn: 'zoew-edge-runtime' });

await send('zoe-probe=1');
store.probes.set('netlify', store.probes.get('edge'));
store.copied.set('netlify', true);
store.setRoute('edge');
let session = {};
for (const [name, password] of [['8', 'abc12345'], ['16', 'exactly16bytes!!'], ['20', 'twenty-byte-password'], ['32', 'thirty-two-bytes-of-password-0123'.slice(0, 32)], ['khmer', 'សោ១២៣']]) {
    session = await step('login:' + name, () => send('palm=login', account(password)));
}
out.passwords = zto.passwords.slice();
for (const [name, answer] of [['html', () => new Response('<html>login</html>')], ['redirect', () => new Response(null, { status: 302, headers: { location: 'https://example.invalid/' } })],
    ['no-token', () => reply({ countryCode: 'KH' })], ['refused', () => Response.json({ status: false, statusCode: 'password_error' })],
    ['captcha', () => Response.json({ status: false, statusCode: 'risk_control_account_captcha_err' })], ['down', () => new Response('', { status: 503 })]]) {
    zto.login = answer;
    await step('login-answer:' + name, () => send('palm=login', account('abc12345')));
}
zto.login = null;
await step('status', () => send('palm=status'));
await step('refresh', () => send('palm=refresh', { refreshToken: session.refreshToken }));
await step('diag', () => send('palm=1&diag=1&verify=1'));
for (const [name, phone] of Object.entries({ plain: '012345678', sealed: process.argv[3], sealed16: process.argv[4], broken: 'AAAAAAAAAAAAAAAAAAAAAA==' })) {
    zto.phone = phone;
    await step('lookup:' + name, () => send('palm=1&barcode=' + CODE));
}
zto.phone = process.argv[3];
await step('track', () => send('palm=1&track=1&barcode=' + CODE));
const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
await step('list', () => send('palm=1&list=1&signed=1&exact=1&page=1&from=' + day + '&to=' + day));
await step('candidates', () => send('palm=1&list=1&candidates=1&page=1&from=' + day + '&to=' + day));
await step('own-session', () => send('palm=1&barcode=' + CODE, undefined, { 'x-zoe-palm-token': session.sessionToken }));

const sha = createHash('sha256').update(Buffer.from(PHOTO, 'base64')).digest('hex');
const input = { photoProtocol: 'original-sha256-v1', originalSHA256: sha, barcode: CODE, signMan: 'សុខា', photo: PHOTO, requestId: randomUUID(), stage: 'dispatch' };
const dispatched = await step('sign:dispatch', () => send('palm=sign', input));
const receipt = { ...input, dispatchProof: dispatched.dispatchProof, stage: 'receipt', reservationProtocol: 'original-reservation-v1', refreshRequestId: randomUUID(),
    originalFingerprint: createHash('sha256').update(JSON.stringify([CODE, input.requestId, input.signMan, PHOTO])).digest('hex') };
const ready = await step('sign:reserve', () => send('palm=sign', { ...receipt, stage: 'receipt-status', photo: undefined, signMan: undefined }));
await step('sign:receipt', () => send('palm=sign', { ...receipt, reservationOwner: ready.reservationOwner, reservationToken: ready.reservationToken }));
out.signed = zto.signed;
out.stored = [...store.rows.keys()].map((key) => key.replace(/[0-9a-f]{64}$/, '<sha256>')).sort();
console.log(JSON.stringify(out));
