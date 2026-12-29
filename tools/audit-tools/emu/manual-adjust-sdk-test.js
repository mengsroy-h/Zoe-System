'use strict';
// A1017 ៖ «កែប្រែ COD, DOD & កញ្ចប់ដោយដៃ» លើ Firebase SDK ពិត + rules ពិត + បណ្តាញដែលដាច់ពិត (proxy TCP)។
// ថ្ងៃ និងខែចុះក្នុង update តែមួយ ៖ ចម្លើយបាត់ ➜ SDK ផ្ញើ increment ម្តងទៀត ➜ rules បង្កាន់ដៃបដិសេធលើកទី ២ ➜ បូកម្តងគត់។
//   java -jar firebase-database-emulator-*.jar --port 9000 --host 127.0.0.1 ; node tools/audit-tools/emu/manual-adjust-sdk-test.js
process.exitCode = 1;
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), net = require('net'), assert = require('assert/strict');
const { pathToFileURL } = require('url');
const { initializeSdkClock } = require('./sdk-clock-fixture.cjs');
const { initializeSdkSession } = require('./sdk-session-fixture.cjs');
const ROOT = path.resolve(process.env.SCANSDK_APP_DIR || process.env.ZOE_REPO_ROOT || path.join(__dirname, '../../..'));
const deps = path.join(ROOT, 'ZoeW/node_modules');
const PORT = Number(process.env.SCANRULES_EMU_PORT || 9000);
const D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod', RECEIPTS = 'zoew_write_receipts', JOURNAL = 'zoew_connection_writes_v1:';
const DAY = '2026-10-14', MONTH = '2026-10', UID = 'adjust-owner', DAYS_3 = 3 * 86400000;
const copy = (value) => JSON.parse(JSON.stringify(value));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bounded = (promise, label, ms = 20000) => { let timer; return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('ហួសពេល ៖ ' + label)), ms); })]).finally(() => clearTimeout(timer)); };
const until = async (test, label) => { for (const end = Date.now() + 15000; Date.now() < end;) { if (await test()) return; await pause(10); } throw new Error('ហួសពេល ៖ ' + label); };
let pass = 0, fail = 0;
const same = (label, got, want) => { try { assert.deepEqual(got, want); pass++; console.log('  ok    ' + label); } catch (error) { fail++; console.error('  FAIL  ' + label + '\n        បាន ' + JSON.stringify(got) + '\n        ត្រូវ ' + JSON.stringify(want)); } };
setTimeout(() => { console.error('fixture global timeout'); process.exit(124); }, 120000).unref();

function proxyServer() {
    const live = new Set(), state = { mute: false, sent: 0 };
    const server = net.createServer((client) => {
        const upstream = net.connect(PORT, '127.0.0.1'); let socket = false;
        const pair = { cut: () => { client.destroy(); upstream.destroy(); }, isSocket: () => socket };
        live.add(pair);
        client.on('data', (data) => { if (/upgrade: websocket/i.test(data.toString('latin1').slice(0, 2000))) socket = true; else if (socket) state.sent++; upstream.write(data); });
        upstream.on('data', (data) => { if (!(state.mute && socket)) client.write(data); });
        for (const end of [client, upstream]) { end.on('error', () => pair.cut()); end.on('close', () => { live.delete(pair); pair.cut(); }); }
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, state, cut: () => { for (const pair of [...live]) if (pair.isSocket()) pair.cut(); }, close: () => { for (const pair of [...live]) pair.cut(); server.close(); } })));
}
function request(port, url, init = {}) {
    return new Promise((resolve, reject) => {
        const target = new URL(url);
        if (target.hostname !== '127.0.0.1' || Number(target.port) !== port) { reject(new Error('Fixture blocked off-origin request')); return; }
        const call = http.request(target, { method: init.method || 'GET', headers: init.headers || {}, agent: false, timeout: 15000 }, (response) => {
            let body = ''; response.on('data', (part) => { body += part; }); response.on('end', () => resolve(new Response(body, { status: response.statusCode })));
        });
        call.on('timeout', () => call.destroy(new Error('timeout'))); call.on('error', reject); if (init.body) call.write(init.body); call.end();
    });
}

(async () => {
    const proxy = await proxyServer();
    const websocket = require(require.resolve('faye-websocket', { paths: [deps] })), Client = websocket.Client;
    websocket.Client = function (url, protocols, options) {
        const target = new URL(url);
        if (target.protocol !== 'ws:' || target.hostname !== '127.0.0.1' || Number(target.port) !== proxy.port) throw new Error('Fixture blocked off-origin websocket');
        const local = { ...options }; delete local.proxy; return new Client(url, protocols, local);
    };
    const { buildSync } = require(path.join(deps, 'esbuild'));
    const { initializeApp, deleteApp } = require(path.join(deps, 'firebase/app'));
    const database = require(path.join(deps, 'firebase/database'));
    const { createMockUserToken } = require(path.join(deps, '@firebase/util'));
    const { Window } = await import(pathToFileURL(path.join(deps, 'happy-dom/lib/index.js')).href);
    const window = new Window({ url: 'https://adjust-probe.invalid' });
    for (const key of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'HTMLInputElement', 'HTMLVideoElement', 'HTMLCanvasElement', 'HTMLImageElement',
        'HTMLTextAreaElement', 'MutationObserver', 'CustomEvent', 'FileReader', 'Image', 'Node', 'Element', 'Event']) Object.defineProperty(globalThis, key, { value: key === 'window' ? window : window[key], configurable: true, writable: true });
    globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window); globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
    Object.defineProperty(globalThis, 'crypto', { value: require('crypto').webcrypto, configurable: true });
    const chains = new Map();
    Object.defineProperty(window.navigator, 'locks', { configurable: true, value: { request: (name, options, callback) => {
        const run = typeof options === 'function' ? options : callback, next = (chains.get(name) || Promise.resolve()).then(() => run({ name }));
        chains.set(name, next.catch(() => {})); return next;
    } } });
    const built = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-adjust-sdk-')), 'source.cjs');
    buildSync({ absWorkingDir: ROOT, stdin: { contents: `import { connectAppCalls } from './ZoeW/src/app/lifecycle/app-calls'; connectAppCalls();
export { commitManualAdjustment } from './ZoeW/src/services/manual-adjust';
export { ledgerDeltaIntent, ledgerJournalUpdate } from './ZoeW/src/domain/ledger';
export { nativeWriteRecoveryState } from './ZoeW/src/services/native-write-recovery';
export { acceptServerClockOffset, resetServerClock } from './ZoeW/src/core/clock';
export { acceptLocalAuthSession } from './ZoeW/src/services/local-logout-intent';
export { loginBackendScope } from './ZoeW/src/services/backend-scope';
export { appLocalStore } from './ZoeW/src/core/storage';
export { withTransactionOutcomeResolution } from './ZoeW/src/services/tx-outcome';
export { firebaseState } from './ZoeW/src/core/state';`, resolveDir: ROOT },
        bundle: true, platform: 'node', format: 'cjs', outfile: built, logLevel: 'error', define: { 'import.meta.env': '{}' } });
    const api = require(built);
    globalThis.ZoeErrors = window.ZoeErrors = { capture: () => {} };
    globalThis.fetch = (url, init) => request(proxy.port, String(url), init);
    const ns = 'demo-adjust-' + process.pid, endpoint = 'http://127.0.0.1:' + proxy.port + '/?ns=' + ns;
    const owner = async (location = '', method = 'GET', body) => {
        const answer = await request(PORT, 'http://127.0.0.1:' + PORT + '/' + location + '.json?ns=' + ns, { method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
        const text = await answer.text(); if (!answer.ok) throw new Error(method + ' ' + location + ' ➜ ' + answer.status + ' ' + text); return JSON.parse(text);
    };
    await owner('.settings/rules', 'PUT', JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-database.rules.json'), 'utf8')));
    const books = () => ({ [D]: { [DAY]: { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } } },
        [M]: { '2026-08': { codDollar: 1, dodDollar: 0, totalCount: 1 }, '2026-09': { codDollar: 1, dodDollar: 0, totalCount: 1 }, [MONTH]: { codDollar: 90, dodDollar: 1, totalCount: 5, op: 'op_prior_mon', ops: { op_prior_mon: 3 } } } });
    const totals = async (day = DAY) => { const all = (await owner()) || {}; return [(all[D] || {})[day], (all[M] || {})[day.slice(0, 7)]].flatMap((r) => (r ? [r.codDollar, r.dodDollar, r.totalCount] : [null])); };
    const BEFORE = [40, 0, 2, 90, 1, 5], AFTER = [43.5, 1.25, 3, 93.5, 2.25, 6];
    const rows = () => Object.keys(localStorage).filter((key) => key.startsWith(JOURNAL)).map((key) => [key, localStorage.getItem(key)]);
    let serial = 0;
    async function phone(beforeSend) {
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: endpoint }));
        const app = initializeApp({ projectId: 'demo-adjust-sdk', databaseURL: endpoint }, ns + '-' + ++serial), db = database.getDatabase(app);
        database.connectDatabaseEmulator(db, '127.0.0.1', proxy.port, { mockUserToken: { sub: UID, user_id: UID } });
        const token = createMockUserToken({ sub: UID, user_id: UID }, 'demo-adjust-sdk'), auth = { app, currentUser: { uid: UID, getIdToken: async () => token } };
        const sent = [], raw = { ...database, getAuth: () => auth, getDatabase: () => db, deleteApp, update: async (ref, patch) => { await beforeSend?.(sent.length, db); sent.push(patch); return database.update(ref, patch); } };
        const sdk = api.withTransactionOutcomeResolution(raw); sdk.getAuth(app); sdk.getDatabase(app); api.firebaseState.authGeneration++;
        Object.assign(api.firebaseState, { fb: sdk, db, auth, firebaseConfig: app.options, isDatabaseInitialized: true, isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, authLoginOperation: null, dbLivenessProbe: Promise.resolve(null) });
        initializeSdkSession(api); initializeSdkClock(api);
        await bounded(new Promise((resolve, reject) => { let left = 2; const got = () => { if (!--left) resolve(); }; database.onValue(database.ref(db, M), got, reject); database.onValue(database.query(database.ref(db, D), database.orderByKey(), database.startAt('2026-08-01')), got, reject); }), 'listener');
        return { sdk, db, sent, off: () => deleteApp(app) };
    }
    const fresh = async () => { localStorage.clear(); await owner('', 'PUT', books()); };
    const adjust = (cod = 3.5, dod = 1.25, count = 1, day = DAY) => bounded(api.commitManualAdjustment(day, cod, dod, count, true), 'ការកែ');
    const goOn = async (lab) => bounded(lab.sdk.set(lab.sdk.ref(lab.db, 'zoew_settings/exchange_rate'), 4100).then(() => 'sent', (error) => error.code), 'សរសេរបន្ត');

    await fresh(); let lab = await phone();
    same('ថ្ងៃ និងខែចុះក្នុងការសរសេរតែមួយ', [await adjust(), await totals(), lab.sent.length, rows().length], [{ ok: true }, AFTER, 1, 0]);
    same('លើកទី ២ (ឈ្មោះ ២ ក្នុង ring) ក៏ចុះ', [await adjust(-3.5, -1.25, -1), await totals(), Object.keys((await owner(D + '/' + DAY)).ops).length], [{ ok: true }, BEFORE, 3]);
    database.goOffline(lab.db);
    same('លេខចាស់បានពី listener ភ្លាម (គ្មានការទៅមកបន្ថែម) ៖ អានបានទោះដាច់បណ្តាញ', [(await bounded(lab.sdk.get(lab.sdk.ref(lab.db, D + '/' + DAY)), 'cache ថ្ងៃ', 2000)).val().codDollar, (await bounded(lab.sdk.get(lab.sdk.ref(lab.db, M)), 'cache ខែ', 2000)).val()[MONTH].codDollar], [40, 90]);
    database.goOnline(lab.db);
    same('ថ្ងៃ និងខែថ្មី ➜ បង្កើតពេញ · ខែទី ៤ ចាស់ចេញ', [await adjust(5, 0, 0, '2026-11-02'), await totals('2026-11-02'), Object.keys(await owner(M))], [{ ok: true }, [5, 0, 0, 5, 0, 0], ['2026-09', '2026-10', '2026-11']]);
    await lab.off();

    await fresh(); lab = await phone();
    const base = proxy.state.sent; proxy.state.mute = true;
    const lost = adjust();
    await until(async () => (await totals())[0] !== 40, 'ការសរសេរដល់ Server'); await pause(50);
    same('ចម្លើយបាត់ ៖ ចុះរួចលើ Server · App មិនទាន់ដឹង · ជួរនៅ', [await totals(), rows().length, proxy.state.sent > base], [AFTER, 1, true]);
    proxy.state.mute = false; proxy.cut();
    same('⛔ SDK ពិតផ្ញើ increment ដដែលម្តងទៀត ➜ បង្កាន់ដៃបដិសេធ ➜ បូកម្តងគត់ · App ដឹងថាជោគជ័យ', [await lost, await totals(), lab.sent.length, rows().length, await goOn(lab)], [{ ok: true }, AFTER, 1, 0, 'sent']);
    await lab.off();

    for (const landed of [false, true]) for (const old of [false, true]) {
        await fresh(); lab = await phone(landed ? undefined : (_n, db) => database.goOffline(db));
        if (landed) proxy.state.mute = true;
        adjust().catch(() => {});
        await until(async () => rows().length === 1 && lab.sent.length === 1 && (!landed || (await totals())[0] !== 40), 'ជួរ'); await pause(50);
        const kept = rows(); proxy.cut(); await lab.off(); proxy.state.mute = false;
        localStorage.clear();
        for (const [key, value] of kept) { const row = JSON.parse(value); if (old) row.queuedAt -= DAYS_3; localStorage.setItem(key, JSON.stringify(row)); }
        const all = await owner(); if (old) delete all[RECEIPTS];
        for (let i = 0; i < 13; i++) all[M] = api.ledgerJournalUpdate(copy(all[M]), { ...api.ledgerDeltaIntent('monthly', MONTH, 0, 0, 0), token: 'op_other_m' + i });
        for (let i = 0; i < (old ? 3 : 13); i++) all[D][DAY] = api.ledgerJournalUpdate(copy(all[D][DAY]), { ...api.ledgerDeltaIntent('daily', DAY, 0, 0, 0), token: 'op_other_d' + i });
        await owner('', 'PUT', all);
        lab = await phone();
        same('ទូរស័ព្ទបិទ' + (landed ? 'ក្រោយចុះ មុនចម្លើយ' : 'មុនផ្ញើ') + ' · អ្នកដទៃសរសេរ ១៣ · បើកវិញ' + (old ? 'ក្រោយ ៣ ថ្ងៃ (បង្កាន់ដៃលុប)' : 'ភ្លាម') + ' ➜ ម្តងគត់ · មិនជាប់',
            [await goOn(lab), await totals(), rows().length, api.nativeWriteRecoveryState(lab.db).blocked], ['sent', AFTER, 0, 0]);
        await lab.off();
    }

    await fresh(); lab = await phone(async (n) => { if (!n) await owner('', 'PATCH', { [D + '/' + DAY + '/codDollar']: 10, [M + '/' + MONTH + '/codDollar']: 60 }); });
    same('⛔ rules ពិត ៖ ផលបូកក្រោម 0 ➜ បដិសេធទាំងមូល (ខែមិនចុះតែម្នាក់ឯង) ➜ អានលេខថ្មី ➜ ដកត្រឹមអ្វីដែលមាន', [await adjust(-30, 0, 0), await totals(), lab.sent.length], [{ ok: false }, [0, 0, 2, 50, 1, 5], 2]);
    await lab.off();
    proxy.close(); await window.happyDOM.close();
})().catch((error) => { fail++; console.error(error.stack || error); }).finally(() => { console.log('manual-adjust-sdk ៖ ' + pass + ' ឆ្លង · ' + fail + ' ធ្លាក់'); process.exit(fail || !pass ? 1 : 0); });
