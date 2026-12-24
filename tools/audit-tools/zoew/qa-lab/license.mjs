// Temporary QA lab: Activation Key on the real app, real license-verify.js, real License rules (emulator), real seat and invitation server code. Fake keys and data only, never merged.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { scan, shot, toasts } from './kit.mjs';
import { fire, fireDevice, startFire, stopFire } from './fire.mjs';
import { PIN, call, drawer, pinIfAsked, rows, sleep, tap, until, visible } from './world.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const lib = (f) => import(pathToFileURL(path.join(REPO, 'ZoeW/netlify', f)).href);
const { createSeatStageService, handleSeatStageRequest, seatKeyFingerprint } = await lib('lib/license-seat-stage.mjs');
const { createInvitationService, handleInvitationRequest } = await lib('lib/license-invitations.mjs');
const serverTime = (await lib('functions/server-time.mjs')).default;
const ONLY = (process.env.LAB_DEVICES || 'pc-chrome;android').split(/[;,]/); const SHOTS = process.env.LAB_SHOTS || ''; const PARTS = (process.env.LAB_ONLY || '').split(/[;,]/).filter(Boolean);
let pass = 0, fail = 0;
const cut = (x) => (typeof x === 'string' ? x : JSON.stringify(x) || '').slice(0, 900);
const check = (ok, name, detail) => { if (ok) pass++; else fail++; if (!ok || process.env.LAB_VERBOSE) console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + cut(detail))); return ok; };

await startFire();
// ── the License Project: its own database with the real rules of ZoeKeyGen ──
const LNS = 'demo-zoe-lic-' + process.pid + '-' + crypto.randomBytes(3).toString('hex');
const low = (p, method = 'GET', body) => fetch(`http://127.0.0.1:${fire.port}/${p}?ns=${LNS}`, { method, headers: { Authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body) });
{ const r = await low('.settings/rules.json', 'PUT', JSON.parse(fs.readFileSync(path.join(REPO, 'ZoeKeyGen/firebase-database.rules.json'), 'utf8'))); if (!r.ok) throw new Error('license rules refused ' + r.status + ' ' + await r.text()); }
{ const r = await fetch(`http://127.0.0.1:${fire.port}/license_keys.json?ns=${LNS}`); if (r.status !== 401) throw new Error('license rules are not on ' + r.status); }
const pair = () => { const k = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }); return { priv: k.privateKey.export({ format: 'jwk' }), pub: k.publicKey.export({ format: 'jwk' }) }; };
const seller = pair(), stranger = pair(), receipt = pair();
const pubOf = (k) => ({ kty: 'EC', crv: 'P-256', x: k.pub.x, y: k.pub.y });
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const signWith = (k, text) => crypto.sign('sha256', Buffer.from(text), { key: crypto.createPrivateKey({ key: k.priv, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
const A32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; const rnd = (n) => [...crypto.randomBytes(n)].map((b) => A32[b & 31]).join('');
function makeKey({ days = 30, app = 'ZOE', by = seller, id = rnd(24) } = {}) { const iat = Math.floor(Date.now() / 1000); const p = b64({ a: app, id, iat, exp: iat + Math.round(days * 86400) }); return { id, exp: (iat + Math.round(days * 86400)) * 1000, text: 'ZOEKEY-' + p + '.' + signWith(by, p) }; }
async function issue(k, { maxDevices = 1, revoked = false, expiresAt = k.exp, seatProtocol } = {}) { const r = await low('license_keys/ZOE/' + k.id + '.json', 'PUT', { expiresAt, revoked, maxDevices, ...(seatProtocol ? { seatProtocol } : {}) }); if (!r.ok) throw new Error('issue ' + r.status); return k; }
const seats = async (k) => (await (await low('license_seats/ZOE/' + k.id + '.json')).json()) || {};
// ── seat and invitation functions: the real code over a small store ──
const blobs = new Map(); let etag = 0;
const store = { async getWithMetadata(k) { const e = blobs.get(k); return e ? { data: structuredClone(e.value), etag: e.etag, metadata: {} } : null; },
    async setJSON(k, value, o = {}) { const e = blobs.get(k); if (o.onlyIfMatch && (!e || e.etag !== o.onlyIfMatch)) return { modified: false }; if (o.onlyIfNew && e) return { modified: false }; const t = '"s' + (++etag) + '"'; blobs.set(k, { value: structuredClone(value), etag: t }); return { modified: true, etag: t }; } };
const seatService = createSeatStageService({ store, enabled: true, publicKeys: [pubOf(seller)], receiptPrivateJwk: receipt.priv });
const inviteService = createInvitationService({ store, enabled: true, encryptionKey: crypto.randomBytes(32).toString('base64url'), publicKeys: [pubOf(seller)], receiptPrivateJwk: receipt.priv });
const sellerSays = async (service, domain, fields) => { const payload = b64({ domain, audience: 'https://zoew.netlify.app', app: 'ZOE', expiresAt: Date.now() + 45000, ...fields }); return service.execute({ payload, signature: signWith(seller, payload) }); };
const seatCmd = (f) => sellerSays(seatService, 'zoe-license-seat-stage-v1', f), inviteCmd = (f) => sellerSays(inviteService, 'zoe-license-invitation-v1', f);

const pubDir = path.join(REPO, 'ZoeW/public');
const VERIFY = fs.readFileSync(path.join(pubDir, 'license-verify.js'), 'utf8').replace(/"x": "[^"]+"/, '"x": "' + seller.pub.x + '"').replace(/"y": "[^"]+"/, '"y": "' + seller.pub.y + '"');
if (!VERIFY.includes(seller.pub.x) || !VERIFY.includes(seller.pub.y)) throw new Error('the public key was not replaced');
const SEATCFG = fs.readFileSync(path.join(pubDir, 'license-seat-config.js'), 'utf8').replace(/"x":"[^"]+"/, '"x":"' + receipt.pub.x + '"').replace(/"y":"[^"]+"/, '"y":"' + receipt.pub.y + '"');
if (!SEATCFG.includes(receipt.pub.x)) throw new Error('the receipt key was not replaced');
// what the phone reaches: down = refused at once · hang = no answer · delay = slow · timeDown = only the clock endpoint is out
const lic = { stuck: false, dead: false, dbDown: false, down: false, hang: false, delay: 0, timeDown: false, inviteOff: false, target: 'pwa', calls: [] };
async function licenseRoutes(ctx) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS', 'Cache-Control': 'no-store' };
    await ctx.route('**/license-verify.js*', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: VERIFY }));
    await ctx.route('**/license-seat-config.js*', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: SEATCFG }));
    await ctx.routeWebSocket(/127\.0\.0\.1:\d+\/\.ws/, (ws) => { if (lic.dead) { ws.close({ code: 1011 }).catch(() => {}); return; } ws.connectToServer(); });
    await ctx.route(/127\.0\.0\.1:\d+\/\.lp/, (r) => (lic.dead ? r.abort('connectionfailed') : r.continue()).catch(() => {}));
    const gate = async (r) => { if (lic.down) { await r.abort('connectionfailed').catch(() => {}); return false; } if (lic.stuck) { await sleep(65000); await r.abort('timedout').catch(() => {}); return false; } if (lic.hang) { await until(() => !lic.hang, 70000, 100); await r.abort('timedout').catch(() => {}); return false; } if (lic.delay) await sleep(lic.delay); return true; };
    await ctx.route('https://zoew-z1-default-rtdb.firebaseio.com/**', async (r) => {
        const q = r.request(), u = new URL(q.url()); lic.calls.push(q.method() + ' ' + u.pathname); if (lic.dbDown) { await r.abort('connectionfailed').catch(() => {}); return; } if (!await gate(r)) return;
        if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors, body: '' });
        const answer = await fetch(`http://127.0.0.1:${fire.port}${u.pathname}?${u.search ? u.search.slice(1) + '&' : ''}ns=${LNS}`, { method: q.method(), headers: { 'Content-Type': 'application/json' }, body: q.method() === 'GET' ? undefined : q.postData() });
        await r.fulfill({ status: answer.status, contentType: 'application/json', headers: cors, body: await answer.text() }).catch(() => {});
    });
    await ctx.route('https://zoew.netlify.app/.netlify/functions/**', async (r) => {
        const q = r.request(), u = new URL(q.url()); const name = u.pathname.split('/').pop(); lic.calls.push(q.method() + ' ' + name); if (!await gate(r)) return;
        if (name === 'server-time' && lic.timeDown) return r.abort('connectionfailed').catch(() => {});
        if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors, body: '' });
        const origin = lic.target === 'apk' ? 'https://localhost' : 'https://zoew.netlify.app';
        const req = new Request(q.url(), { method: q.method(), headers: { Origin: origin, 'Content-Type': 'application/json' }, body: q.method() === 'POST' ? q.postData() : undefined });
        const a = name === 'server-time' ? serverTime(req) : name === 'license-seat-stage' ? await handleSeatStageRequest(req, seatService) : name === 'license-invitations' ? await handleInvitationRequest(req, lic.inviteOff ? createInvitationService() : inviteService) : new Response('{}', { status: 404 });
        await r.fulfill({ status: a.status, contentType: 'application/json', headers: cors, body: await a.text() }).catch(() => {});
    });
}

// Chrome on Android turns the phone's Back into a close request; the Escape key makes the same request when the page does not see the key
const BACK = "window.__labBack = false; window.__watchers = 0; addEventListener('keydown', (e) => { if (window.__labBack) e.stopImmediatePropagation(); }, true); const W = window.CloseWatcher; if (W) window.CloseWatcher = class extends W { constructor(o) { super(o); window.__watchers++; this.addEventListener('close', () => { window.__watchers--; this.gone = true; }); } destroy() { if (!this.gone) { this.gone = true; window.__watchers--; } super.destroy(); } };";
for (const d of ONLY) {
    const n = (t) => d + ' | ' + t; Object.assign(lic, { stuck: false, dead: false, dbDown: false, down: false, hang: false, delay: 0, timeDown: false, inviteOff: false, target: 'pwa', calls: [] }); const u = String(400 + ONLY.indexOf(d)); const C = (i) => '88' + u + '00000' + String(i).padStart(2, '0');
    const opened = [];
    const phone = async (opt = {}) => { const s = await fireDevice(d, { user: 'sokha', login: false, prepare: licenseRoutes, ...opt, init: BACK + (opt.init || '') }); opened.push(s); return s; };
    const caret = () => p().evaluate(() => (document.activeElement || {}).id || ''); const queue = () => p().evaluate(() => ((window.scanQueueState || {}).rows || []).map((r) => r.code));
    let s = await phone();
    const p = () => s.page;
    const pic = async (name) => { if (SHOTS) await shot(p(), { path: SHOTS + '/license-' + d + '-' + name + '.jpg' }).catch((e) => console.log('note  no picture ' + e.message)); };
    const step = async (id, name, f) => { if (PARTS.length && !PARTS.includes(id)) return; const t = Date.now(); try { await f(); } catch (e) { check(false, n(name + ' stopped'), String(e.message).split('\n').slice(0, 3).join(' | ')); } console.log('· ' + n(name) + ' ' + (Date.now() - t) + ' ms');
        const real = s.errors.filter((x) => !/reading 'update'|"update"|t\.update/.test(x)); check(!real.length, n(name + ': no script error'), real); s.errors.length = 0; };
    const signInOnly = async () => { if (!await until(() => visible(s, 'loginModal'), 20000)) throw new Error('no sign-in window'); await p().fill('#loginEmailInput', 'sokha@zoew1.com'); await p().fill('#loginPasswordInput', 'pass-1'); await sleep(500); await tap(s, '#loginBtn'); };
    const keyWindow = (ms = 20000) => until(() => visible(s, 'activationModal'), ms);
    const cover = (ms = 30000) => until(() => p().evaluate(() => document.body.classList.contains('app-locked') && /អ៊ីនធឺណិត/.test((document.querySelector('[data-session-verification]') || {}).innerText || '')), ms);
    const ready = (ms = 30000) => until(() => p().evaluate(() => window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized && !document.body.classList.contains('app-locked')), ms);
    const msg = () => p().evaluate(() => (document.getElementById('activationModalMsg') || {}).textContent || '');
    const box = () => p().evaluate(() => (document.getElementById('activationKeyInput') || {}).value);
    const idle = (ms = 40000) => until(() => p().evaluate(() => !document.getElementById('activationSubmitBtn').disabled), ms);
    const said = async (re, ms = 9000) => { let t; const ok = await until(async () => { t = await toasts(p()); return t.some((x) => re.test(x)); }, ms, 60); return [ok, t]; };
    const clean = () => p().evaluate(() => { if (window.uiState) window.uiState.toasts = []; });
    const tryKey = async (text, re, name, ms = 12000, kept = false) => { await clean(); await p().fill('#activationKeyInput', text); await sleep(450); await tap(s, '#activationSubmitBtn'); const r = await said(re, ms); check(r[0], n(name), r[1]); await idle(); check(await visible(s, 'activationModal'), n(name + ': the window stays')); check((await box() === text) === kept, n(name + (kept ? ': the key stays in the box' : ': the box is empty for another key')), await box()); check(/^⚠️/.test((r[1].find((x) => re.test(x)) || '').trim()), n(name + ': the message is a warning'), r[1]); return r; };
    const settle = async () => { await sleep(500); if (await visible(s, 'nextStepModal')) { await sleep(300); await call(s, 'closeModal', 'nextStepModal'); await sleep(300); } };
    const reload = async () => { await p().reload({ waitUntil: 'load' }); if (s.dev.b === 'webkit') await p().addStyleTag({ content: '.modal, .modal::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' }); };
    const save = async (c, tel) => { await call(s, 'switchAppPage', 'entry'); await sleep(300); await scan(p(), c); if (!await until(() => visible(s, 'phoneModal'), 8000)) throw new Error('no parcel window for ' + c + ' ' + JSON.stringify(await toasts(p()))); await p().fill('#modalPhoneInput', tel); await sleep(450); await tap(s, '#phoneModal .btn-confirm'); if (!await until(async () => (await rows(s)).some((r) => r.codes.includes(c)), 9000)) throw new Error('not saved ' + c + ' ' + JSON.stringify(await toasts(p()))); await sleep(300); };
    const good = await issue(makeKey(), { maxDevices: 1 });

    await step('first', 'a new device without a key', async () => {
        await signInOnly(); check(await keyWindow(), n('the key window opens after the sign-in'), await toasts(p())); await sleep(500);
        check(!(await visible(s, 'loginModal')), n('the sign-in window is gone')); check(/សូមបញ្ចូល Activation Key/.test(await msg()), n('it asks for the key'), await msg());
        check(await p().evaluate(() => !window.firebaseState.isDatabaseInitialized && (window.scanHistory || []).length === 0), n('no shop data before the key'));
        const f = await caret(); check((f === 'activationKeyInput') === !s.dev.touch, n(s.dev.touch ? 'a phone: no keyboard over the window' : 'a computer: the caret is in the key box'), f); await pic('1-key');
        const fits = await p().evaluate(() => { const b = document.getElementById('activationSubmitBtn').getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), innerHeight]; }); check(fits[1] <= fits[2], n('the green button is on the screen without scrolling'), fits);
    });
    await step('wrong', 'keys that must be refused', async () => {
        if (!await keyWindow(500)) { await signInOnly(); await keyWindow(); }
        await clean(); await p().fill('#activationKeyInput', ''); await sleep(450); await tap(s, '#activationSubmitBtn'); let r = await said(/សូមបញ្ចូល Activation Key!/, 3000); check(r[0], n('an empty box says to enter the key'), r[1]);
        await tryKey('abc', /Key មិនត្រឹមត្រូវទេ! សូមពិនិត្យម្តងទៀត/, 'not a key at all');
        await tryKey(good.text.slice(0, -4), /Key មិនត្រឹមត្រូវទេ/, 'a key copied without its end');
        await tryKey(makeKey({ by: stranger }).text, /Signature Invalid/, 'a key signed by someone else');
        await tryKey(makeKey({ app: 'OTHER' }).text, /មិនមែនសម្រាប់ ZoeW/, 'a key of another app');
        await tryKey(makeKey().text, /មិនមានក្នុងប្រព័ន្ធ/, 'a key the seller does not have');
        await tryKey((await issue(makeKey(), { revoked: true })).text, /ដកហូតសិទ្ធិ/, 'a revoked key');
        await tryKey((await issue(makeKey({ days: 2 }), { expiresAt: Date.now() - 60000 })).text, /ផុតកំណត់/, 'an expired key');
        const full = await issue(makeKey(), { maxDevices: 1 }); await low('license_seats/ZOE/' + full.id + '/d1.json', 'PUT', { device: 'ANOTHERDEVICE00000001', at: Date.now(), releaseEpoch: 0 });
        await tryKey(full.text, /គ្រប់ចំនួនឧបករណ៍/, 'a key whose seats are all used');
    });
    await step('net', 'the key while the internet is bad', async () => {
        if (!await keyWindow(500)) { await signInOnly(); await keyWindow(); }
        lic.down = true; const r = await tryKey(good.text, /ភ្ជាប់ Server មិនបាន/, 'no license server: it says to look at the internet', 14000, true); lic.down = false;
        check(await box() === good.text, n('after a network failure the key is still in the box'), await box());
        lic.hang = true; await clean(); await p().fill('#activationKeyInput', good.text); await sleep(450); const t = Date.now(); await tap(s, '#activationSubmitBtn'); await sleep(700);
        const busy = await p().evaluate(() => { const b = document.getElementById('activationSubmitBtn'); return [b.disabled, b.textContent]; }); check(busy[0], n('while it waits the button is off'), busy); await pic('2-wait'); const x = await said(/ភ្ជាប់ Server មិនបាន|កំហុសមិនរំពឹងទុក|timed out/, 45000); await idle(); console.log('note  ' + n('a server that never answers: ' + (Date.now() - t) + ' ms ➜ ' + JSON.stringify(x[1]) + ' box ' + (await box() ? 'keeps the key' : 'empty'))); check(x[0] && !/timed out/.test(JSON.stringify(x[1])), n('no answer: a message a person understands'), x[1]); check(await box() === good.text, n('after no answer the key is still in the box')); lic.hang = false; await sleep(400);
        lic.timeDown = true; await clean(); await p().fill('#activationKeyInput', good.text); await sleep(450); await tap(s, '#activationSubmitBtn'); const y = await said(/ភ្ជាប់ Server មិនបាន|✅/, 30000); check(y[0], n('the clock server is out: an answer a person understands'), y[1]); lic.timeDown = false; console.log('note  ' + n('clock server out: ') + JSON.stringify(y[1])); await settle();
    });
    await step('ok', 'the right key', async () => {
        if (await ready(300)) { await p().evaluate(() => localStorage.removeItem('zoe_license_activation_ZOE')); await low('license_seats/ZOE/' + good.id + '.json', 'DELETE'); await reload(); }
        if (!await keyWindow(6000)) { await signInOnly(); await keyWindow(); }
        await clean(); lic.delay = 250; lic.calls = []; await p().fill('#activationKeyInput', '  ' + good.text + '\n'); await sleep(450);
        await p().evaluate(() => { const b = document.getElementById('activationSubmitBtn'); b.click(); b.click(); }); const r = await said(/Active ជោគជ័យ/, 20000); check(r[0], n('it says active'), r[1]); lic.delay = 0;
        check(await until(async () => !(await visible(s, 'activationModal')), 5000), n('the key window closes')); check(await ready(), n('the shop data arrives'));
        const seat = await seats(good); const mine = await p().evaluate(() => localStorage.getItem('zoe_license_device_id')); check(Object.keys(seat).length === 1 && seat.d1 && seat.d1.device === mine, n('one seat, held by this device'), seat);
        check(lic.calls.filter((x) => x.startsWith('PUT') && x.endsWith('/d1.json')).length === 1, n('two quick presses take one seat'), lic.calls); await settle(); const f = await p().evaluate(() => (document.activeElement || {}).id); console.log('note  ' + n('focus after the key: ' + f));
        await save(C(1), '0961112233'); check((await rows(s)).some((x) => x.codes.includes(C(1))), n('the first parcel saves'));
    });
    await step('reload', 'opening the app again', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        let t = Date.now(); await reload(); check(await ready(), n('the data comes back')); console.log('note  ' + n('reload to data ' + (Date.now() - t) + ' ms')); check(!(await visible(s, 'activationModal')), n('no key window for an active device'));
        lic.delay = 3000; t = Date.now(); await reload(); check(await ready(40000), n('a slow license server: the data still comes')); console.log('note  ' + n('license answers after 3 s: data after ' + (Date.now() - t) + ' ms')); lic.delay = 0; check(!(await visible(s, 'activationModal')), n('slow license server: no key window'));
        lic.hang = true; t = Date.now(); await reload(); const seen = []; await until(async () => { if (await visible(s, 'activationModal')) { seen.push('key window at ' + (Date.now() - t)); return true; } return ready(50); }, 45000, 250); console.log('note  ' + n('license never answers: ' + JSON.stringify(seen) + ' ready ' + await ready(50) + ' after ' + (Date.now() - t) + ' ms · ' + (await msg()) + ' · ' + JSON.stringify(await toasts(p())))); await pic('3-hang');
        lic.hang = false; t = Date.now(); check(await ready(75000), n('the license server is back: the app opens by itself, without the key'), [await msg(), await toasts(p())]); console.log('note  ' + n('opened by itself after ' + (Date.now() - t) + ' ms')); check(await until(async () => !(await visible(s, 'activationModal')), 3000), n('the key window closed by itself'));
        lic.down = true; t = Date.now(); await reload(); check(await cover(), n('no clock and no license server at the start: a cover asks for the internet'), await toasts(p())); console.log('note  ' + n('no license server: ' + (Date.now() - t) + ' ms ➜ cover')); await pic('4-down');
        const saved = await p().evaluate(() => localStorage.getItem('zoe_license_activation_ZOE')); check(!!saved, n('the key stays on the device')); lic.down = false; t = Date.now(); check(await ready(75000), n('the internet is back: the app opens by itself'), [await msg(), await toasts(p())]); console.log('note  ' + n('opened by itself after ' + (Date.now() - t) + ' ms')); await settle();
    });
    await step('dbdown', 'only the license database is out', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        lic.dbDown = true; const t = Date.now(); await reload(); check(await ready(30000), n('a key checked today: the app opens without the license database'), [await msg(), await toasts(p())]); console.log('note  ' + n('license database out: data after ' + (Date.now() - t) + ' ms')); check(!(await visible(s, 'activationModal')), n('and no key window')); lic.dbDown = false; await settle();
    });
    await step('grace2', 'closed for 4 days, then the license database does not answer', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        await p().evaluate(() => { const k = 'zoe_license_activation_ZOE'; const r = JSON.parse(localStorage.getItem(k)); r.lastOnlineCheck -= 4 * 86400000; r.seenMax -= 4 * 86400000; localStorage.setItem(k, JSON.stringify(r)); });
        lic.dbDown = true; await reload(); check(await keyWindow(30000), n('the key window opens')); console.log('note  ' + n('4 days, no license database ➜ ' + await msg() + ' · box ' + JSON.stringify(await box()))); await pic('12-grace');
        check(await caret() !== 'activationKeyInput', n('no caret in the key box: the key is known')); await clean(); await sleep(450); await tap(s, '#activationSubmitBtn'); const again = await said(/សាកម្តងទៀតដោយស្វ័យប្រវត្តិ|បញ្ចូល Activation Key/, 40000); check(again[0] && !/បញ្ចូល Activation Key/.test(JSON.stringify(again[1])), n('the green button with an empty box asks the server again, not the person'), again[1]); await idle();
        lic.dbDown = false; const t = Date.now(); const back = await ready(100000); check(back, n('the license database is back: the app opens by itself, without typing the key'), await msg()); console.log('note  ' + n('after the license database came back: ' + (back ? 'opened after ' + (Date.now() - t) + ' ms' : 'still closed'))); if (!back) { await reload(); check(await ready(30000), n('a restart opens it')); } await settle();
    });
    await step('grace3', 'left open for 4 days, the network is late', async () => {
        if (!await ready(300)) throw new Error('needs step ok'); await call(s, 'switchAppPage', 'entry'); await sleep(300);
        const old = () => p().evaluate(() => { const k = 'zoe_license_activation_ZOE'; const r = JSON.parse(localStorage.getItem(k)); r.lastOnlineCheck -= 4 * 86400000; r.seenMax -= 4 * 86400000; localStorage.setItem(k, JSON.stringify(r)); });
        await old(); lic.dbDown = true; await call(s, 'runPeriodicLicenseCheck'); check(await keyWindow(20000), n('left open: the key window opens during work')); check(await caret() !== 'activationKeyInput', n('left open: the caret stays out of the key box'), await caret());
        await scan(p(), C(3)); await sleep(900); check(!(await box()) && (await toasts(p())).some((x) => x.includes(C(3)) && /មិនបានបញ្ចូល/.test(x)), n('left open: a scan does not land in the key box and the person is told'), [await box(), await toasts(p())]); await pic('13-open');
        lic.dbDown = false; let t = Date.now(); check(await until(async () => !(await visible(s, 'activationModal')), 100000), n('left open: the window closes by itself')); console.log('note  ' + n('left open: closed ' + (Date.now() - t) + ' ms after the license database came back')); check(await ready(300), n('left open: the shop is still connected'));
        await settle(); await old(); lic.dbDown = true; await call(s, 'runPeriodicLicenseCheck'); await keyWindow(20000); lic.dbDown = false; await sleep(700); t = Date.now(); await tap(s, '#activationSubmitBtn'); check(await until(async () => !(await visible(s, 'activationModal')), 15000), n('left open: the green button with an empty box opens it at once'), await toasts(p())); console.log('note  ' + n('left open: the button took ' + (Date.now() - t) + ' ms')); await settle();
    });
    await step('grace', 'a device that was offline for days', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        await p().evaluate(() => { const k = 'zoe_license_activation_ZOE'; const r = JSON.parse(localStorage.getItem(k)); r.lastOnlineCheck -= 4 * 86400000; r.seenMax -= 4 * 86400000; localStorage.setItem(k, JSON.stringify(r)); });
        lic.down = true; await reload(); check(await cover(), n('4 days without any server: the cover asks for the internet')); lic.down = false; const t = Date.now(); check(await ready(75000), n('then it opens by itself once it can ask'), await msg()); console.log('note  ' + n('4 days: opened by itself after ' + (Date.now() - t) + ' ms')); lic.down = true; await reload(); check(await cover(), n('without any server the cover comes back')); lic.down = false; await sleep(500); const t2 = Date.now(); await tap(s, '[data-session-verification] .app-lock-submit'); check(await ready(9000), n('the button of the cover opens the app at once'), await p().evaluate(() => [document.body.className, window.firebaseState.sessionExpiryCheck])); console.log('note  ' + n('the button took ' + (Date.now() - t2) + ' ms')); await settle();
    });
    await step('dead', 'opened where the internet does not work (the phone says it is online)', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        for (const [how, wait] of [['refused', 6000], ['refused', 15000], ['refused', 40000], ['silent', 7000], ['silent', 13000], ['silent', 27000]]) {
            const w = how + ' line back after ' + wait / 1000 + ' s'; const down = (v) => { lic.dead = v; if (how === 'refused') lic.down = v; else lic.stuck = v; }; const asked = lic.calls.length;
            down(true); await reload(); const t0 = Date.now(); check(await cover(), n(w + ': the cover asks for the internet')); await sleep(Math.max(0, wait - (Date.now() - t0))); down(false); const t = Date.now();
            const db = await until(() => p().evaluate(() => window.firebaseState.isDatabaseConnected), 90000, 100); const a = Date.now() - t; const open = await ready(90000); const b = Date.now() - t; check(open && b < 12500, n(w + ': the app opens by itself soon after'), [open, a, b, await p().evaluate(() => [document.body.className, window.firebaseState.sessionExpiryCheck])]);
            console.log('note  ' + n(w + ': database ' + (db ? 'connected after ' + a + ' ms' : 'not connected') + ' · the shop opens after ' + b + ' ms · requests ' + (lic.calls.length - asked))); await settle();
        }
    });
    await step('revoke', 'the seller revokes the key while the shop works', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        await low('license_keys/ZOE/' + good.id + '/revoked.json', 'PUT', true); await call(s, 'switchAppPage', 'entry'); await sleep(300); const st0 = await p().evaluate(() => ({ stack: window.uiState.modalStack, open: window.uiState.isModalOpen, busy: window.firebaseState.licenseRecheckInFlight, init: window.firebaseState.isDatabaseInitialized, cover: document.body.className, said: (window.uiState.toasts || []).map((t) => t.message || t.text) })); await call(s, 'runPeriodicLicenseCheck');
        check(await keyWindow(20000), n('the next check opens the window'), st0); check(/ដកហូតសិទ្ធិ/.test(await msg()), n('it says the key was revoked'), await msg()); check(await caret() !== 'activationKeyInput', n('the caret stays out of the key box'), await caret()); await pic('5-revoked');
        await clean(); await scan(p(), C(2)); await sleep(1500); const q = await p().evaluate(() => ((window.scanQueueState || {}).rows || []).map((r) => r.code)); const b = await box(); console.log('note  ' + n('a scan while the key window is open: box ' + JSON.stringify(b) + ' queue ' + JSON.stringify(q) + ' toasts ' + JSON.stringify(await toasts(p())))); check(b === '' || b === undefined, n('the scanned code is not left in the key box'), b);
        check(q.includes(C(2)) || (await toasts(p())).some((x) => x.includes(C(2)) || /បិទ|ជួរ/.test(x)), n('the scanned parcel is kept or the person is told'), [q, await toasts(p())]);
        await tryKey(good.text, /ដកហូតសិទ្ធិ/, 'the revoked key again'); await low('license_keys/ZOE/' + good.id + '/revoked.json', 'PUT', false);
        await clean(); await p().fill('#activationKeyInput', good.text); await sleep(450); await tap(s, '#activationSubmitBtn'); const r = await said(/Active ជោគជ័យ/, 20000); check(r[0], n('allowed again: the same key works'), r[1]); check(await ready(), n('the data is there')); await settle(); check((await rows(s)).some((x) => x.codes.includes(C(1))), n('the parcels are all still there'), await rows(s));
        const q2 = await p().evaluate(() => ((window.scanQueueState || {}).rows || []).map((r) => r.code)); console.log('note  ' + n('queue after the key: ' + JSON.stringify(q2)));
    });
    await step('release', 'the seller frees the device', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        await low('.json', 'PATCH', { ['license_seats/ZOE/' + good.id]: null, ['license_keys/ZOE/' + good.id + '/releasedAt']: Date.now() }); await reload();
        check(await keyWindow(20000), n('the freed device is asked for the key')); check(/ដោះចេញ/.test(await msg()), n('it says the seller freed it'), await msg());
        await clean(); await p().fill('#activationKeyInput', good.text); await sleep(450); await tap(s, '#activationSubmitBtn'); const r = await said(/Active ជោគជ័យ/, 20000); check(r[0], n('the same key takes a new seat'), r[1]); check(await ready(), n('the data is there')); await settle(); console.log('note  ' + JSON.stringify(await seats(good)));
    });
    await step('soon', 'the key ends in 2 days', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        await low('license_keys/ZOE/' + good.id + '/expiresAt.json', 'PUT', Date.now() + 2 * 86400000); await p().evaluate(() => localStorage.removeItem('zoew_shop_expiry_v1')); await reload(); await ready(); const r = await said(/នឹងផុតកំណត់ក្នុង ២ ថ្ងៃ|នឹងផុតកំណត់ក្នុង 2 ថ្ងៃ/, 15000); check(r[0], n('a reminder: 2 days left'), r[1]); await settle();
        await call(s, 'openNotifyDrawer'); await sleep(600); const bell = await p().evaluate(() => document.getElementById('notifyDrawer').innerText.replace(/\s+/g, ' ')); check(/ផុតកំណត់ក្នុង 2 ថ្ងៃ/.test(bell), n('🔔 shows it'), bell.slice(0, 300)); await pic('6-soon-bell'); await call(s, 'closeNotifyDrawer').catch(() => {}); await p().evaluate(() => { window.uiState.notifyDrawerOpen = false; }); await sleep(400);
        const list = () => p().evaluate(() => [...document.querySelectorAll('#healthCheckList > *')].map((x) => x.className.replace(/\s+/g, ' ') + ' | ' + x.innerText.replace(/\s+/g, ' ')));
        const row = async (test, ms = 25000) => { let l; const ok = await until(async () => { l = await list(); return l.some((x) => /អាជ្ញាប័ណ្ណ/.test(x) && test(x)); }, ms); return [ok, l]; };
        await call(s, 'openHealthCheck'); let h = await row((x) => /ជិតផុតកំណត់/.test(x)); check(h[0], n('🩺 says the key ends soon'), h[1]); await pic('7-soon-health');
        const adv = await p().evaluate(() => (document.querySelector('#healthCheckModal .health-advice, [id^=healthAdvice]') || {}).innerText || ''); check(/ជិតផុតកំណត់/.test(adv), n('🩺 tells what to do about it'), adv);
        await low('license_keys/ZOE/' + good.id + '/revoked.json', 'PUT', true); await sleep(300); await tap(s, '#healthRecheckBtn'); h = await row((x) => /ដកហូតសិទ្ធិ/.test(x)); check(h[0], n('🩺 says a revoked key'), h[1]); check(!(await visible(s, 'activationModal')), n('🩺 only looks: it does not throw the person out')); await low('license_keys/ZOE/' + good.id + '/revoked.json', 'PUT', false);
        lic.down = true; await sleep(300); await tap(s, '#healthRecheckBtn'); h = await row((x) => /មិនបាន|មិនទាន់/.test(x)); check(h[0], n('🩺 without the license server: not known, not wrong'), h[1]); lic.down = false; await low('license_keys/ZOE/' + good.id + '/expiresAt.json', 'PUT', good.exp); await sleep(300); await tap(s, '#healthRecheckBtn'); h = await row((x) => / ok|-ok/.test(x.split('|')[0])); check(h[0], n('🩺 the key is fine again'), h[1]); await pic('8-fine-health'); await call(s, 'closeModal', 'healthCheckModal');
    });
    await step('enroll', '☰ ➜ register this device', async () => {
        if (!await ready(300)) throw new Error('needs step ok');
        const start = async () => { await drawer(s, 'ចុះឈ្មោះឧបករណ៍'); await pinIfAsked(s); if (!await keyWindow(8000)) throw new Error('no registration window'); await sleep(700); };
        await start(); check(/ចុះឈ្មោះឧបករណ៍/.test(await p().evaluate(() => document.querySelector('#activationModal h3').textContent)), n('the title is about the device')); await pic('9-enroll');
        await tap(s, '#seatEnrollmentPrepareBtn'); const got = await until(() => p().evaluate(() => (document.getElementById('seatEnrollmentJson') || {}).value), 15000); check(!!got && JSON.parse(got).fingerprint, n('it makes the request for the seller'), got); await pic('10-enroll-json');
        const e = got ? JSON.parse(got) : null; if (e) { const body = JSON.parse(Buffer.from(e.payload, 'base64url').toString()); check(seatKeyFingerprint(body.publicKey) === e.fingerprint && !JSON.stringify(body).includes(good.text) && !('d' in body.publicKey), n('the request holds no secret'), Object.keys(body)); }
        await p().mouse.click(3, 3); await sleep(500); check(await visible(s, 'activationModal') && !!(await p().evaluate(() => (document.getElementById('seatEnrollmentJson') || {}).value)), n('a tap beside the window keeps the prepared request'));
        await p().keyboard.press('Escape'); await sleep(500); check(!(await visible(s, 'activationModal')), n('Escape closes the registration window')); await start();
        if (await visible(s, 'activationModal')) { await p().evaluate(() => { [...document.querySelectorAll('#activationModal .btn-cancel')].find((x) => x.textContent.trim() === 'បិទ').setAttribute('data-lab', 'close'); }); await tap(s, '[data-lab=close]'); } check(await until(async () => !(await visible(s, 'activationModal')), 3000), n('«បិទ» closes it')); check(await ready(300), n('the shop is still connected'));
        if (/Android|X11; Linux/.test(s.dev.ua || '') && s.dev.touch && (s.dev.b || 'chromium') === 'chromium') { await start(); check(await p().evaluate(() => window.__watchers) === 1, n('Back belongs to the registration window'), await p().evaluate(() => window.__watchers)); await p().evaluate(() => { window.__labBack = true; }); await p().keyboard.press('Escape'); await p().evaluate(() => { window.__labBack = false; }); await sleep(500); check(!(await visible(s, 'activationModal')) && await p().evaluate(() => window.__watchers) === 0, n('Back closes the registration window')); }
        check(await ready(20000), n('after the registration window the shop is connected'));
    });
    await step('invite', 'an invitation from the seller (installed app)', async () => {
        const inv = await issue(makeKey(), { maxDevices: 2, seatProtocol: 2 }); let r = await seatCmd({ keyId: inv.id, action: 'configure', revision: 0, maxDevices: 2, licenseExpiresAt: inv.exp, revoked: false }); if (r.status !== 200) throw new Error('configure ' + JSON.stringify(r));
        const inviteId = inv.id + '.' + rnd(16); r = await inviteCmd({ keyId: inv.id, action: 'create', inviteId, revision: 1, releaseEpoch: 0, keyString: inv.text, target: 'pwa', invitationExpiresAt: Date.now() + 3600000 }); if (r.status !== 200) throw new Error('invite ' + JSON.stringify(r));
        s = await phone({ user: 'dara', init: "Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });" }); await signInOnly(); check(await keyWindow(), n('a second device: the key window'));
        await sleep(500); await p().evaluate(() => { const x = document.querySelector('#activationModal details'); if (!x.open) x.querySelector('summary').click(); }); await sleep(300); await p().fill('#licenseInvitationCode', inviteId.toLowerCase()); await sleep(400);
        const press = async () => { await p().evaluate(() => { [...document.querySelectorAll('#activationModal .activation-options-body .btn-confirm')][0].setAttribute('data-lab', 'ask'); }); await p().locator('[data-lab=ask]').scrollIntoViewIfNeeded(); await sleep(450); await tap(s, '[data-lab=ask]'); };
        await press(); const code = await until(() => p().evaluate(() => (/លេខផ្ទៀងផ្ទាត់ជាមួយអ្នកលក់៖\s*(\d{8})/.exec(document.getElementById('activationModal').innerText) || [])[1]), 20000); check(!!code, n('it shows the 8 digits for the seller'), await p().evaluate(() => document.querySelector('.activation-options-body').innerText.slice(0, 500))); await pic('11-invite');
        const l = await inviteCmd({ keyId: inv.id, action: 'list' }); const req = l.body.invitations && l.body.invitations[0] && l.body.invitations[0].requests[0]; check(req && req.verificationCode === code, n('the seller sees the same digits'), [code, req && req.verificationCode]);
        r = await inviteCmd({ keyId: inv.id, action: 'approve', inviteId, requestId: req.requestId, fingerprint: req.fingerprint, enrollmentHash: req.enrollmentHash, receiptKeyFingerprint: l.body.receiptKeyFingerprint, revision: l.body.revision, releaseEpoch: l.body.releaseEpoch }); check(r.status === 200, n('the seller approves'), r);
        const t = Date.now(); check(await ready(60000), n('the device opens by itself after the approval'), [await toasts(p()), await p().evaluate(() => document.querySelector('.activation-options-body').innerText.slice(0, 500))]); console.log('note  ' + n('opened ' + (Date.now() - t) + ' ms after the approval')); check(await until(async () => !(await visible(s, 'activationModal')), 5000), n('the key window closes')); await settle();
        await reload(); check(await ready(40000), n('the secure device opens again'), [await msg(), await toasts(p())]); check(!(await visible(s, 'activationModal')), n('secure device: no key window')); await settle();
        const st = await seatCmd({ keyId: inv.id, action: 'inspect', revision: 0 }); r = await seatCmd({ keyId: inv.id, action: 'release', revision: st.body.state.revision }); check(r.status === 200, n('the seller frees the secure devices'), r); await reload(); check(await keyWindow(30000), n('the freed secure device is asked again')); check(/ដោះចេញ/.test(await msg()), n('it says why'), await msg());
    });
    for (const x of opened) await x.ctx.close();
}
console.log('TOTAL pass=' + pass + ' fail=' + fail); await stopFire(); process.exit(fail ? 1 : 0);
