// Temporary QA lab: a whole simulated shop. Real app, real Postgres rules, real ZTO function; ZTO itself is simulated. Never merged.
import { saveAllFunctions, watchFunctions } from './cov.mjs';
import { serveFont } from './fonts.mjs';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEV, pw, slowCpu } from './kit.mjs';
import { LICENSE_STUB } from '../scripts/fake-firebase.mjs';
import { termsSeed } from '../scripts/terms-seed.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '../../../..');
const APP = path.join(REPO, 'ZoeW');
const DIST = path.join(APP, process.env.LAB_DIST || 'lab-dist');
const require = createRequire(import.meta.url);
const { createPgHarness } = require('../../supabase-pg.js');
const { startFakeSupabase } = require('../../supabase-fake-server.js');
export const fn = require(path.join(APP, 'netlify/functions/_shared/zto-order-detail-core.cjs'));

export const SITE = '200001';
export const PROXY_KEY = 'qa-lab-proxy-key-0123456789';
export const PIN = '482951';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realFetch = globalThis.fetch;

export const stamp = (ms) => new Date(ms + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
export const dayOf = (ms) => stamp(ms).slice(0, 10);

// ── simulated ZTO ──
export const zto = {
    parcels: new Map(), calls: [], photos: new Map(), warnings: {}, delay: 0, down: false, tokens: new Map(), seq: 0,
    add(code, { phone = '0960007345', cod = 0, dod = 0, tab = '4', arrivedAt = Date.now() - 3600000, from = 'VN' } = {}) {
        const loc = from === 'VN' ? 'Shopee SHPE' : 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ';
        const scans = [{ action: '1', siteCode: 'ORIGIN', time: stamp(arrivedAt - 3 * 86400000), msgLoc: '【' + loc + '】បានស្កែនទទួល' }];
        if (arrivedAt) scans.push({ action: '3', siteCode: SITE, time: stamp(arrivedAt) });
        this.parcels.set(code, { phone, cod, dod, tab, isSign: 0, scans });
    },
    sign(code, at = Date.now()) { const p = this.parcels.get(code); p.isSign = 1; p.tab = '5'; p.scans.push({ action: '5', siteCode: SITE, time: stamp(at) }); },
    scan(code, action, at = Date.now(), more = {}) { this.parcels.get(code).scans.push({ action, siteCode: SITE, time: stamp(at), ...more }); }   /* '-710' return · '2' sent out · '-582' problem with problemReason */
};
const SCAN_ACTION = { '03': '3', '05': '5', '02': '2', '-710': '-710', '30': '-582' };
const ok = (result) => new Response(JSON.stringify({ status: true, statusCode: 'SYS000', result }), { headers: { 'Content-Type': 'application/json' } });
async function fakeZto(href, init, again = false) {
    const url = new URL(href); const p = url.pathname;
    let body = {}; try { body = init && init.body ? JSON.parse(String(init.body)) : {}; } catch { body = {}; }
    const how = !again && zto.fault ? zto.fault(p, body) : null;   /* 'before': ZTO answers 502 and did nothing · 'after': ZTO did the work, the answer is 502 · 'cut': the line is cut · 'cutafter': did the work, then the line is cut · a Response: that answer, nothing done */
    if (!again) zto.calls.push({ path: p, body: p.endsWith('saveBillPic') ? { ...body, fileName: String(body.fileName || '').length } : body, at: Date.now(), how: how && typeof how !== 'string' ? 'answer' : how });
    if (how === 'after' || how === 'cutafter') await fakeZto(href, init, true); if (how === 'before' || how === 'after') return new Response('<html>502</html>', { status: 502 }); if (how === 'cut' || how === 'cutafter') throw new TypeError('fetch failed'); if (how) return how;
    const slow = typeof zto.delay === 'function' ? zto.delay(JSON.stringify(body || {})) : zto.delay; if (slow) await sleep(slow);
    if (zto.down) throw new TypeError('fetch failed');
    if (url.hostname.endsWith('aliyuncs.com')) {
        const code = decodeURIComponent(p).split('/').pop().replace(/_.*$/, '');
        const pic = zto.photos.get(code);
        return pic ? new Response(Buffer.from(pic, 'base64'), { headers: { 'Content-Type': 'image/jpeg' } }) : new Response('', { status: 404 });
    }
    if (p === '/zto/system/v1/doLogin') {
        if (body.userName === 'wrong') return new Response(JSON.stringify({ status: false, statusCode: 'user_password_err', message: 'x' }));
        const token = ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify({ sub: JSON.stringify({ accessToken: 'lab-sso-' + (++zto.seq) }) })).toString('base64url'), 'sig'].join('.');
        zto.tokens.set(token, SITE);
        return ok({ token, countryCode: 'KH', siteCode: SITE, siteName: 'សាខាសាក' });
    }
    if (p === '/scan/get/order/detail') { const r = zto.parcels.get(String(body.billCode || '')); return new Response(JSON.stringify({ success: true, data: r ? { billCode: body.billCode, consigneePhone: r.phone, agentAmount: r.cod, fcAmount: r.dod, billStatus: r.tab, dispatchSiteCode: SITE } : null }), { headers: { 'Content-Type': 'application/json;charset=UTF-8' } }); }
    if (p === '/getUserInfo') return new Response(JSON.stringify({ success: true, data: { siteCode: SITE } }));
    if (p === '/zto/basic/v1/billInfoQuery') {
        const code = String(body.billCode || body.barcode || Object.values(body)[0] || '');
        const row = zto.parcels.get(code);
        return ok(row ? { billCode: code, consigneeMobile: row.phone, cod: String(row.cod), dod: String(row.dod) } : null);
    }
    if (p === '/scan/page/scan') {
        const c = body.condition || {}; const type = String(c.scanTypeCode || '03'); const only = Array.isArray(c.mailNos) && c.mailNos.length ? new Set(c.mailNos) : null; const found = [];
        if (zto.listDown && zto.listDown.includes(type)) return new Response('<html>502</html>', { status: 502 });
        for (const [k, r] of zto.parcels) { if (only && !only.has(k)) continue; for (const s of r.scans) if (s.action === SCAN_ACTION[type] && s.siteCode === c.scanSiteCode && s.time >= c.scanStartTime && s.time <= c.scanEndTime) { found.push([k, r, s]); if (type === '03') break; } }
        const size = Number(body.pageSize) || 20;
        const result = found.slice((body.pageNum - 1) * size, body.pageNum * size).map(([k, r, s]) => ({ scanBillCode: k, consigneeMobile: r.phone, agentAmount: r.cod, fcAmount: r.dod, scanTypeCode: type, scanSiteCode: c.scanSiteCode, scanTime: s.time, ...(s.problemReason ? { problemReason: s.problemReason } : {}) }));
        return new Response(JSON.stringify({ success: true, data: { result, pageNum: body.pageNum, pageSize: size, pages: Math.ceil(found.length / size), total: found.length } }), { headers: { 'Content-Type': 'application/json;charset=UTF-8' } });
    }
    if (p === '/zto/dispatch/v1/queryDispatchList') {
        const tab = String(body.billStatus); if (zto.listDown && zto.listDown.includes('tab' + tab)) return new Response('<html>502</html>', { status: 502 });
        let codes = [...zto.parcels.keys()].filter((k) => zto.parcels.get(k).tab === tab);
        if (tab === '5') codes = codes.filter((k) => zto.parcels.get(k).scans.some((s) => s.action === '5' && s.time >= body.signSiteDateFrom && s.time <= body.signSiteDateTo));
        const size = Number(body.pageSize) || 20;
        const list = codes.slice((body.pageNum - 1) * size, body.pageNum * size).map((k) => { const r = zto.parcels.get(k); return { billCode: k, billStatus: r.tab, consigneeMobile: r.phone, cod: String(r.cod), dod: String(r.dod), dispEmpDate: r.scans[0].time }; });
        return ok({ list, pageNum: body.pageNum, pageSize: size, pages: Math.ceil(codes.length / size), total: codes.length });
    }
    if (p === '/zto/locus/v1/queryTrackInfo') {
        const code = String(body.mailNos); const r = zto.parcels.get(code); if (zto.listDown && zto.listDown.includes('tracks') && (!zto.trackDown || zto.trackDown.includes(code))) return new Response('<html>502</html>', { status: 502 });
        return ok(r ? [{ mail: { mailNo: code, isSign: r.isSign }, tracks: r.scans.map((s) => ({ mailNo: code, actionName: 'scan', ...s })).sort((a, b) => b.time.localeCompare(a.time)) }] : []);
    }
    if (p === '/zto/basic/v2/newBusinessCheck') { const m = zto.warnings[String(body.scanType)]; return ok(m ? { message: m, whetherForce: false } : null); }
    if (p === '/zto/collect/v1/queryPreOrderByBillCode') return ok({ billCode: body.billCode });
    if (p === '/zto/sign/log/v1/add') return ok('log');
    if (p === '/zto/sign/log/v1/deleteByBillCode') return ok(null);
    if (p === '/zto/basic/v1/saveBillPic') { zto.photos.set(body.billCode, body.fileName); return ok(null); }
    if (p === '/zto/picture/v1/querySignPic') return ok(zto.photos.has(body.billCode) ? [{ billCode: body.billCode, savePos: 'https://zto-haiwai2025.oss-cn-hongkong.aliyuncs.com/track/shortterm/bill/1/' + stamp(Date.now()).slice(0, 7).replace('-', '') + '/' + body.billCode + '_123.jpg' }] : []);
    if (p === '/zto/basic/v1/saveScanInfo') {
        for (const s of body) {
            const r = zto.parcels.get(s.billCode);
            if (!r) continue;
            if (s.scanTypeCode === '04') r.scans.push({ action: '4', siteCode: SITE, time: s.scanDate, preOrNextID: '04' });
            if (s.scanTypeCode === '05') { r.scans.push({ action: '5', siteCode: SITE, time: s.scanDate }); r.isSign = 1; r.tab = '5'; r.signMan = s.signMan; }
        }
        return ok([]);
    }
    return new Response('{}', { status: 500 });
}

// ── server store for the shared ZTO sign-in ──
const blobs = new Map(); let etag = 0;
export const blobStore = {
    async getWithMetadata(k) { const e = blobs.get(k); return e ? { data: e.value, etag: e.etag, metadata: e.metadata || {} } : null; },
    async get(k) { const e = blobs.get(k); return e ? e.value : null; },
    async set(k, value, o) { const e = blobs.get(k); if (o && o.onlyIfMatch && (!e || e.etag !== o.onlyIfMatch)) return { modified: false }; if (o && o.onlyIfNew && e) return { modified: false }; const t = '"e' + (++etag) + '"'; blobs.set(k, { value, etag: t, metadata: { ...((o && o.metadata) || {}) } }); return { modified: true, etag: t }; },
    async delete(k) { blobs.delete(k); },
    /* time goes by for what lies in the store (the Sign journal waits 15 minutes before a new start). The 90 s lease lies inside the sealed value and is NOT moved: a lab waits ≥ 95 s after the last request */
    age(ms, prefix = 'palm-sign-v1/') { let n = 0; for (const [k, e] of blobs) if (k.startsWith(prefix) && e.metadata && Number.isFinite(e.metadata.at)) { e.metadata.at -= ms; n++; } return n; }
};
const BLOB_CONTEXT = Buffer.from(JSON.stringify({ url: 'https://blobs.netlify.test', token: 't' })).toString('base64');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
export const world = { functionCalls: [], extra: new Map() };
// the real ZTO Function on the simulated ZTO: the same for a Supabase shop and a Firebase shop. cookie: the shop's Argus Cookie lies in the server store; certs: what Google answers for the keys of the Firebase sign-in
export function useZto(env = {}, { cookie = false, certs = null } = {}) {
    Object.assign(process.env, { ZTO_PROXY_KEY: PROXY_KEY, ZTO_PALM_SESSION_SECRET: 'synthetic-lab-session-secret-at-least-32-characters', ZTO_PALM_SIGN_KEY: 'synthetic-palm-sign-key', ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16' }, env);
    if (cookie) Object.assign(process.env, { ZTO_FIELD_SIGNED: 'billStatus', ZTO_SIGNED_VALUES: '5', ZTO_DETAIL_BRANCH_PATHS: 'dispatchSiteCode' });   /* as docs/zoew/ZTO-SETUP-KH.md says */
    if (cookie) blobs.set('cookie', { value: 'BOS-MAN-SESSION=labsessionlabsession; lang=km', etag: '"c1"' });
    globalThis.fetch = (u, init) => { const href = String(u && u.url ? u.url : u); if (certs && /\/x509\/securetoken@system/.test(href)) return Promise.resolve(new Response(JSON.stringify(certs), { headers: { 'Content-Type': 'application/json' } })); return /ztoglobal\.(com|net)|aliyuncs\.com/.test(href) ? fakeZto(href, init) : realFetch(u, init); };
    fn.setBlobsModuleForTests({ connectLambda() {}, getStore: () => blobStore });
    if (fn.resetCachesForTests) fn.resetCachesForTests();
}
export async function ztoHandle(req, res, u, body) {
    const q = Object.fromEntries(u.searchParams); const headers = world.injectKey ? { ...req.headers, 'x-zoe-proxy-key': PROXY_KEY } : req.headers;
    world.functionCalls.push({ q, method: req.method, at: Date.now() });
    try {
        const r = await fn.handler({ httpMethod: req.method, headers, queryStringParameters: q, body: body || null, blobs: BLOB_CONTEXT });
        res.writeHead(r.statusCode, r.headers); res.end(r.body); world.functionCalls[world.functionCalls.length - 1].status = r.statusCode; if (world.keepAnswers) world.keepAnswers.push([q, r.statusCode, String(r.body).slice(0, 1500)]);
    } catch (e) { console.log('!! function threw ' + e.stack); res.writeHead(500); res.end('{}'); }
}

async function liveUpdates(rest, fake, listener) {
    const { WebSocketServer } = createRequire(path.join(APP, 'package.json'))('ws'); const wss = new WebSocketServer({ noServer: true }); const open = new Set(); let down = false;
    rest.removeAllListeners('upgrade');
    rest.on('upgrade', (req, socket, head) => { if (down || world.offline || !req.url.startsWith('/realtime/v1/websocket')) { socket.destroy(); return; } wss.handleUpgrade(req, socket, head, (ws) => { ws.topics = new Map(); open.add(ws); ws.on('close', () => open.delete(ws)); ws.on('error', () => {}); ws.on('message', (raw) => {
        const m = JSON.parse(String(raw)); const list = Array.isArray(m); const [join, ref, topic, event] = list ? m : [m.join_ref, m.ref, m.topic, m.event]; const say = (e, payload) => ws.send(JSON.stringify(list ? [join, ref, topic, e, payload] : { join_ref: join, ref, topic, event: e, payload }));
        if (event === 'phx_join' || event === 'phx_leave') (world.liveLog = world.liveLog || []).push([Date.now(), event, join, ref, ws.topics.has(topic) ? ws.topics.get(topic).join : null]); if (event === 'phx_join') { ws.topics.set(topic, { list, join }); world.joins = (world.joins || 0) + 1; say('phx_reply', { status: 'ok', response: { postgres_changes: [] } }); } else if (event === 'phx_leave') { const now = ws.topics.get(topic); /* as Phoenix does it: a leave of an older join does not end the newer one */ if (now && (now.join === join || join == null)) ws.topics.delete(topic); else if (now) world.staleLeaves = (world.staleLeaves || 0) + 1; say('phx_reply', { status: 'ok', response: {} }); } else if (event === 'heartbeat') say('phx_reply', { status: 'ok', response: {} }); }); }); });
    await listener.connect(); listener.on('error', () => {}); await listener.query('listen lab_realtime');
    listener.on('notification', (n) => { const m = JSON.parse(n.payload); const topic = 'realtime:' + m.topic; const payload = { type: 'broadcast', event: m.event, payload: m.payload }; world.sent = (world.sent || 0) + 1; for (const ws of open) if (ws.topics.has(topic)) ws.send(JSON.stringify(ws.topics.get(topic).list ? [null, null, topic, 'broadcast', payload] : { topic, ref: null, event: 'broadcast', payload })); });
    const setMode = fake.setMode; fake.setMode = (m) => { setMode(m); down = m === 'down'; if (down) for (const ws of open) ws.terminate(); }; world.cutLive = () => { for (const ws of open) ws.terminate(); }; world.stopLive = async () => { for (const ws of open) ws.terminate(); await listener.end().catch(() => {}); };
}
export async function startWorld({ identity = 'optional' } = {}) {
    const H = createPgHarness({ depsDirs: [path.join(REPO, 'supabase/node_modules')], shimDir: path.join(REPO, 'tools/audit-tools/supabase-shim'),
        wantMajor: parseInt((fs.readFileSync(path.join(REPO, 'supabase/config.toml'), 'utf8').match(/^major_version\s*=\s*(\d+)\s*$/m) || [])[1] || '0', 10) });
    const why = H.unavailableReason(); if (why) throw new Error('postgres: ' + why);
    // initdb runs on the real clock: under the moved clock it never ends on some machines; the server itself keeps the moved one
    const cp = require('node:child_process'); const spawnSync = cp.spawnSync;
    if (process.env.LAB_CLOCK) cp.spawnSync = (cmd, args, o) => { const env = { ...process.env }; delete env.LD_PRELOAD; return spawnSync(cmd, args, { ...o, env }); };
    try { await H.start(); } finally { cp.spawnSync = spawnSync; }
    const { c, name } = await H.freshDb('default-grants'); c.on('error', () => {});
    // live updates: what the triggers send with realtime.send() reaches the open phones, as on Supabase (LAB_REALTIME=0 leaves only the polling)
    if (process.env.LAB_REALTIME !== '0') await c.query(`create schema lab; create function lab.tell() returns trigger language plpgsql security definer set search_path = '' as $f$ begin perform pg_notify('lab_realtime', jsonb_build_object('topic', new.topic, 'event', new.event, 'payload', new.payload)::text); return null; end $f$; create trigger lab_tell after insert on realtime.messages for each row execute function lab.tell();`);
    const mig = path.join(REPO, 'supabase/migrations');
    await c.query(fs.readdirSync(mig).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort().map((f) => fs.readFileSync(path.join(mig, f), 'utf8')).join('\n;\n'));
    const tenant = (await c.query("insert into public.tenants (name, branch_code, expires_at) values ('ហាងសាក', $1, now() + interval '400 days') returning id", [SITE])).rows[0].id;
    const pool = new H.PG.Pool({ host: '127.0.0.1', port: c.connectionParameters.port, user: 'postgres', database: name, max: 24 }); pool.on('error', () => {});
    const makeServer = http.createServer; let rest; http.createServer = (...a) => (rest = makeServer(...a)); const fake = await startFakeSupabase({ pool, jwtIssuer: true, secretKey: world.secretKey, functions: (world.functions = world.functions || {}) }); http.createServer = makeServer;
    // Safari and Firefox check every header that the real server allows
    rest.prependListener('request', (req, res) => { res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'); res.setHeader('Access-Control-Expose-Headers', '*'); });
    if (process.env.LAB_REALTIME !== '0') await liveUpdates(rest, fake, new H.PG.Client({ host: '127.0.0.1', port: c.connectionParameters.port, user: 'postgres', database: name }));
    for (const [u, role] of [['sokha', 'owner'], ['dara', 'staff']]) {
        const uid = await H.makeAuthUser(c, u + '@users.zoew.invalid');
        try { await c.query('insert into public.tenant_members (user_id, tenant_id, username, role) values ($1, $2, $3, $4)', [uid, tenant, u, role]); }
        catch { await c.query('insert into public.tenant_members (user_id, tenant_id, username, role) values ($1, $2, $3, $4)', [uid, tenant, u, 'owner']); }
        fake.addUser(u + '@users.zoew.invalid', 'pass-' + u + '-1', uid);
    }
    const SB_KEY = 'sb_publishable_' + 'lab'.repeat(10);
    useZto({ SUPABASE_URL: fake.url, SUPABASE_PUBLISHABLE_KEY: SB_KEY }, { cookie: world.cookie === true });
    if (identity === 'off') delete process.env.ZTO_DETAIL_IDENTITY; else process.env.ZTO_DETAIL_IDENTITY = identity;
    const server = http.createServer(async (req, res) => {
        if (world.offline) { req.socket.destroy(); return; }
        const u = new URL(req.url, 'http://127.0.0.1');
        const chunks = []; for await (const x of req) chunks.push(x);
        const body = Buffer.concat(chunks).toString('utf8');
        if (u.search.includes('zoe-route=1')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ v: 1, route: 'netlify' })); return; }
        if (u.pathname === '/.netlify/functions/zto-order-detail') {
            await ztoHandle(req, res, u, body);
            return;
        }
        if (world.restoreProof && u.pathname === '/.netlify/functions/zto-restore-proof') { await world.restoreProof(req, res, u, body); return; }
        if (u.pathname.startsWith('/.netlify/')) { res.writeHead(404); res.end('{}'); return; }
        if (u.pathname === '/license-verify.js') { res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache' }); res.end(LICENSE_STUB); return; }
        const base = world.dist || DIST;
        let f = path.join(base, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
        if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(base, 'index.html');
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain', 'Cache-Control': 'no-cache' }); res.end(fs.readFileSync(f));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const config = { supabaseUrl: fake.url, supabaseKey: SB_KEY, loginDomain: 'users.zoew.invalid' };
    const root = async (r) => { const rows = (await pool.query('select key, value from public.zoe_docs where tenant_id = $1 and root = $2 and value is not null', [tenant, r])).rows; const out = {}; for (const x of rows) out[x.key] = x.value; return out; };
    const query = (q, a) => pool.query(q, a).then((r) => r.rows);
    Object.assign(world, { H, pool, tenant, fake, origin, config, server, root, query });
    return world;
}
export async function stopWorld() {
    await saveAllFunctions();
    for (const b of launched.values()) await b.close().catch(() => {});
    if (world.stopLive) await world.stopLive();
    world.server.close(); await world.fake.close?.().catch?.(() => {}); await world.fake.stop?.(); await world.pool.end().catch(() => {}); await world.H.stop();
}

const launched = new Map();
export async function browserOf(name) {
    if (name === 'chromium-full') { if (!launched.has(name)) launched.set(name, await pw.chromium.launch({ channel: 'chromium', args: ['--no-sandbox', '--font-render-hinting=none', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })); return launched.get(name); }
    if (!launched.has(name)) launched.set(name, await pw[name].launch(name === 'chromium' ? { args: ['--no-sandbox', '--font-render-hinting=none', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }
        : name === 'firefox' ? { firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true } } : {}));
    return launched.get(name);
}

// WebKit has no pretend camera of its own: a moving picture without a barcode on it
export const PLAIN_CAMERA = `(() => { if (location.protocol === 'about:') return; const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720; const x = cv.getContext('2d'); let n = 0; const paint = () => { n++; x.fillStyle = '#9b7448'; x.fillRect(0, 0, 1280, 720); for (let i = 0; i < 60; i++) { x.fillStyle = 'rgba(' + ((i * 37 + n * 13) % 255) + ',90,60,.35)'; x.fillRect((i * 97 + n * 7) % 1280, (i * 53 + n * 3) % 720, 60, 14); } }; setInterval(paint, 40); paint();
    const ask = async () => { const st = cv.captureStream(25); for (const t of st.getVideoTracks()) { t.getCapabilities = () => ({}); t.getSettings = () => ({ width: 1280, height: 720 }); t.applyConstraints = async () => {}; } return st; }; for (const o of [navigator.mediaDevices, window.MediaDevices && window.MediaDevices.prototype]) if (o) Object.defineProperty(o, 'getUserMedia', { value: ask, configurable: true, writable: true }); })();`;
export async function device(devName, { user = 'sokha', dark = false, storage = {}, init, login = true, sw = 'block', routes, full = false, prepare, path: at = '/' } = {}) {
    const d = DEV[devName]; const br = await browserOf(full ? 'chromium-full' : d.b);
    const o = { viewport: { width: d.w, height: d.h }, deviceScaleFactor: 1, colorScheme: dark ? 'dark' : 'light', locale: 'km-KH', timezoneId: 'Asia/Phnom_Penh', serviceWorkers: sw, acceptDownloads: true };
    if (d.ua) o.userAgent = d.ua;
    if (d.touch) { o.hasTouch = true; if (d.b !== 'firefox') o.isMobile = true; }
    if (d.b !== 'webkit') o.geolocation = { latitude: 11.5564, longitude: 104.9282 };
    if (d.b === 'chromium') o.permissions = ['camera', 'geolocation', 'notifications'];
    const ctx = await br.newContext(o); const page = await ctx.newPage(); await slowCpu(ctx, page, d.b);
    const s = { ctx, page, dev: d, name: devName, user, errors: [], dialogs: [], logs: [], accept: false };
    s.stacks = []; page.on('pageerror', (e) => { s.errors.push(String(e.message)); s.stacks.push(String(e.stack || '').slice(0, 1200)); });
    s.failed = []; page.on('requestfailed', (r) => { if (r.url().includes('127.0.0.1')) s.failed.push(r.method() + ' ' + r.url().slice(0, 140) + ' ' + (r.failure() || {}).errorText); });
    page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('127.0.0.1')) s.failed.push(r.status() + ' ' + r.url().slice(0, 140)); });
    page.on('console', (m) => { if (m.type() === 'error') s.logs.push(m.text().slice(0, 300)); });
    page.on('dialog', async (x) => { s.dialogs.push(x.type() + ':' + x.message()); try { if (s.accept) await x.accept(typeof s.accept === 'string' ? s.accept : undefined); else await x.dismiss(); } catch {} });
    await ctx.route('**', async (r) => {
        const u = r.request().url();
        if (await serveFont(r, u)) return;
        if (u.includes('/license-verify.js')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
        if (routes) { const done = await routes(r, u); if (done) return; }
        if (u.includes('zoe-route=1')) return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ v: 1, route: 'netlify' }) });
        return u.includes('127.0.0.1') || u.startsWith('blob:') || u.startsWith('data:') ? r.continue() : r.abort();
    });
    const TERMS = termsSeed(APP);
    const seed = Object.assign({ zoew_firebase_config: JSON.stringify(world.config), [TERMS.key]: TERMS.version, zoe_active_locker: 'A5' }, storage);
    await ctx.addInitScript(`(() => { if (location.protocol === 'about:') return; const s = ${JSON.stringify(seed)}; for (const k in s) if (window.localStorage.getItem(k) === null) window.localStorage.setItem(k, s[k]); })();`);
    if (d.standalone !== undefined) await ctx.addInitScript(`Object.defineProperty(navigator, 'standalone', { value: ${d.standalone}, configurable: true });`);
    if (d.mac) await ctx.addInitScript(`Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true }); Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });`);
    if (d.touch && !d.mac) await ctx.addInitScript(`Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });`);
    if (d.b === 'webkit' && !String(init || '').includes('__cam')) await ctx.addInitScript(PLAIN_CAMERA);
    if (init) await ctx.addInitScript(init);
    if (prepare) await prepare(ctx, s);
    await watchFunctions(page, d.b); await page.goto(world.origin + at, { waitUntil: 'load' });
    if (d.b === 'webkit') await page.addStyleTag({ content: '.modal, .modal::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' });
    if (login) await signIn(s);
    return s;
}
// a second window (tab) of the same app in the same browser: same sign-in, same storage, same internet
export async function tabOf(s, origin) {
    const page = await s.ctx.newPage(); await slowCpu(s.ctx, page, s.dev.b); const t = { ctx: s.ctx, page, dev: s.dev, name: s.name + ' tab2', user: s.user, errors: [], dialogs: [], logs: [], failed: [], accept: false };
    page.on('pageerror', (e) => t.errors.push(String(e.message))); page.on('console', (m) => { if (m.type() === 'error') t.logs.push(m.text().slice(0, 300)); });
    page.on('dialog', async (x) => { t.dialogs.push(x.type() + ':' + x.message()); try { if (t.accept) await x.accept(); else await x.dismiss(); } catch {} });
    await watchFunctions(page, s.dev.b); await page.goto(origin + '/', { waitUntil: 'load' });
    if (s.dev.b === 'webkit') await page.addStyleTag({ content: '.modal, .modal::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' });
    if (!await until(() => page.evaluate(() => window.firebaseState && window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized), 30000)) throw new Error('the second tab did not connect: ' + JSON.stringify([t.errors.slice(0, 3), await page.evaluate(() => [...document.querySelectorAll('.modal')].filter((m) => getComputedStyle(m).display !== 'none').map((m) => m.id))]));
    return t;
}
export const visible = (s, id) => s.page.evaluate((i) => { const m = document.getElementById(i); return !!m && getComputedStyle(m).display !== 'none' && getComputedStyle(m).visibility !== 'hidden'; }, id).catch(() => false);
export async function until(test, ms = 15000, step = 120) { const t = Date.now(); for (;;) { let v; try { v = await test(); } catch { v = false; } if (v) return v === true ? (Date.now() - t) || 1 : v; if (Date.now() - t > ms) return false; await sleep(step); } }
export async function signIn(s, password = 'pass-' + s.user + '-1') {
    if (!await until(() => visible(s, 'loginModal'), 20000)) throw new Error('no sign-in box');
    await s.page.fill('#loginEmailInput', s.user); await s.page.fill('#loginPasswordInput', password); await tap(s, '#loginBtn');
    if (!await until(() => s.page.evaluate(() => window.firebaseState && window.firebaseState.isDatabaseConnected && window.firebaseState.isDatabaseInitialized), 30000)) {
        console.log('diag ' + s.name + ' errors=' + JSON.stringify(s.errors.slice(0, 5)) + ' failed=' + JSON.stringify(s.failed.slice(0, 12)) + ' logs=' + JSON.stringify(s.logs.slice(0, 10)));
        console.log('diag requests ' + JSON.stringify(world.fake.requests.slice(-12).map((r) => typeof r === 'string' ? r : [r.method, r.path || r.url, r.status])));
        console.log('diag state ' + JSON.stringify(await s.page.evaluate(() => { const f = window.firebaseState || {}; return { c: f.isDatabaseConnected, i: f.isDatabaseInitialized, u: !!(f.auth && f.auth.currentUser), t: (document.getElementById('firebaseStatusText') || {}).textContent, toasts: [...document.querySelectorAll('.toast-container > *')].map((x) => x.textContent) }; })));
        throw new Error('not connected');
    }
    await until(async () => !(await visible(s, 'loginModal')), 8000);
}
export async function whyNot(s, l, e) {
    const log = String(e.message).split('\n').map((x) => x.replace(/\u001b\[[0-9;]*m/g, '').trim()).filter((x) => /intercepts|outside of the viewport|not stable|not visible|not enabled|detached|resolved to/.test(x));
    const look = await l.evaluate((el) => { const b = el.getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2; const nm = (n) => !n ? 'nothing' : (n.id ? '#' + n.id : n.tagName.toLowerCase() + '.' + String(n.className).slice(0, 60)); const top = document.elementFromPoint(x, y); const chain = []; for (let n = top; n && chain.length < 5; n = n.parentElement) chain.push(nm(n)); const u = window.uiState || {};
        return { box: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)], win: [innerWidth, innerHeight, visualViewport && Math.round(visualViewport.height)], top: chain, bars: u.chromeHidden ? 'hidden' : 'shown', page: u.currentAppPage, stack: (u.modalStack || []).slice(), menu: !!u.moreMenuOpen, drawer: [u.drawerOpen, u.notifyDrawerOpen], pulled: u.dataPanelSearchFocus, collapsed: [u.dataPanelCollapsed, u.entryPanelCollapsed], locked: !!(window.securityState && window.securityState.appIsLocked), body: document.body.className.slice(0, 120), scroll: [...document.querySelectorAll('*')].filter((n) => n.scrollTop > 0).map((n) => nm(n) + '=' + Math.round(n.scrollTop)) }; }, null, { timeout: 3000 }).catch((x) => 'no look: ' + String(x.message).split('\n')[0]);
    return new Error(String(e.message).split('\n')[0] + ' | ' + [...new Set(log)].slice(0, 4).join(' ; ').slice(0, 420) + ' | ' + JSON.stringify(look).slice(0, 900));
}
// scrolling the list down hides the bottom bar: a person scrolls up again before pressing a page button
export async function showBars(s) {
    const hidden = () => s.page.evaluate(() => !!(window.uiState && window.uiState.chromeHidden)); if (!await hidden()) return;
    await s.page.evaluate(() => { for (const n of document.querySelectorAll('#appPages, #appPages *')) if (n.scrollTop > 0) n.scrollTop = 0; });
    if (!await until(async () => !(await hidden()), 3000)) console.log('note  the bottom bar stayed hidden after a scroll to the top on ' + s.name); await sleep(350);
}
export async function tap(s, sel, opt = {}) {
    if (/^#pageTab(Entry|Data)$/.test(sel)) await showBars(s);
    // nobody types a name, a password and a key within 350 ms of the PIN: on 360 × 640 «Login ZTO» lies where the PIN button was, and the app drops such a second press on purpose
    if (/lkp-login-form button\[type=submit\]/.test(sel)) await sleep(500);
    const l = s.page.locator(sel).first();
    try { if (s.dev.touch) await l.tap({ timeout: 12000, ...opt }); else await l.click({ timeout: 12000, ...opt }); } catch (e) { throw await whyNot(s, l, e); }
}
export async function pinIfAsked(s) {
    for (let i = 0; i < 30; i++) {
        if (await visible(s, 'pinSetupModal')) { await s.page.fill('#newSecurityPinInput', PIN); await s.page.fill('#confirmSecurityPinInput', PIN); await sleep(600); await tap(s, '#pinSetupSaveBtn'); await until(async () => !(await visible(s, 'pinSetupModal')), 15000); return 'setup'; }
        if (await visible(s, 'pinModal')) { await s.page.fill('#securityPinInput', PIN); await sleep(600); await tap(s, '#pinConfirmBtn'); await until(async () => !(await visible(s, 'pinModal')), 15000); return 'verify'; }
        await sleep(100);
    }
    return '';
}
export const call = (s, name, ...args) => s.page.evaluate(([n, a]) => { const f = window[n]; if (typeof f !== 'function') throw new Error('no global ' + n); f(...a); }, [name, args]);
export const rows = (s) => s.page.evaluate(() => (window.scanHistory || []).map((r) => ({ id: r.id, phone: r.phone, cod: r.cod, dod: r.dod, closed: !!r.isClosed, codes: (r.barcodes || []).map((b) => b.code + (b.isClosed ? '*' : '')) })));

export async function drawer(s, text) {
    const item = s.page.locator('#sideDrawer button', { hasText: text }).first();
    await call(s, 'openSideDrawer'); await sleep(450);
    if (!await item.isVisible()) { const head = await item.evaluate((el) => { const g = el.closest('[id^=drawerGroupBody]'); return g ? g.id.replace('Body', 'Head') : ''; }); if (head) { await tap(s, '#' + head); await sleep(400); } }
    await item.scrollIntoViewIfNeeded(); if (s.dev.touch) await item.tap(); else await item.click(); await sleep(250);
}
