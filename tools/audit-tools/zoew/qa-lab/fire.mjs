// Temporary QA lab: the Firebase side of the world. Real app, real Firebase SDK, real database emulator with the real rules. Fake data only, never merged.
import { serveFont } from './fonts.mjs';
import { saveAllFunctions, watchFunctions } from './cov.mjs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEV, slowCpu } from './kit.mjs';
import { PLAIN_CAMERA, browserOf, signIn, sleep } from './world.mjs';
import { LICENSE_STUB } from '../scripts/fake-firebase.mjs';
import { termsSeed } from '../scripts/terms-seed.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const APP = path.join(REPO, 'ZoeW'); const DIST = path.join(APP, process.env.LAB_DIST || 'lab-dist');
const require = createRequire(path.join(APP, 'package.json'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
export const fire = {};
const freePort = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

export async function startFire() {
    const dir = path.join(os.homedir(), '.cache/firebase/emulators'); const jar = fs.readdirSync(dir).filter((f) => /^firebase-database-emulator-.*\.jar$/.test(f)).sort().pop();
    const port = await freePort();
    const child = spawn('java', ['-jar', path.join(dir, jar), '--port', String(port), '--host', '127.0.0.1'], { stdio: 'ignore', env: { ...process.env, JAVA_TOOL_OPTIONS: '' } });
    process.once('exit', () => { try { child.kill(); } catch {} }); for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => process.exit(1));
    const PROJECT = 'demo-zoe-books', NS = PROJECT + '-' + process.pid + '-' + crypto.randomBytes(3).toString('hex');
    const owner = (p, method = 'GET', body) => fetch(`http://127.0.0.1:${port}/${p}?ns=${NS}`, { method, headers: { Authorization: 'Bearer owner' }, body: body === undefined ? undefined : JSON.stringify(body) });
    let up = false; for (let i = 0; i < 120 && !up; i++) { up = await owner('.json').then((r) => r.ok, () => false); if (!up) await sleep(500); }
    if (!up) throw new Error('emulator did not start');
    const put = await owner('.settings/rules.json', 'PUT', JSON.parse(fs.readFileSync(path.join(REPO, 'firebase-database.rules.json'), 'utf8')));
    if (!put.ok) throw new Error('rules refused ' + put.status);
    const denied = await fetch(`http://127.0.0.1:${port}/zoew_scan_history_cod_dod.json?ns=${NS}`); if (denied.status !== 401) throw new Error('rules are not on: ' + denied.status);
    await owner('zoew_settings.json', 'PUT', { exchange_rate: 4100 });
    const server = http.createServer((req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/license-verify.js') { res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache' }); res.end(LICENSE_STUB); return; }
        const special = u.pathname === '/.netlify/functions/zto-order-detail' ? fire.netlify : u.pathname === '/.netlify/functions/zto-restore-proof' ? fire.restoreProof : null; if (special) { const chunks = []; req.on('data', (x) => chunks.push(x)); req.on('end', () => special(req, res, u, Buffer.concat(chunks).toString('utf8'))); return; }
        if (u.pathname.startsWith('/.netlify/')) { res.writeHead(404); res.end('{}'); return; }
        let f = path.join(DIST, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
        if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain', 'Cache-Control': 'no-cache' }); res.end(fs.readFileSync(f));
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    Object.assign(fire, { child, port, PROJECT, NS, owner, server, origin: 'http://127.0.0.1:' + server.address().port, sdkDir: path.dirname(require.resolve('firebase/package.json')),
        config: { apiKey: 'fake-api-key', authDomain: PROJECT + '.firebaseapp.com', projectId: PROJECT, appId: '1:1:web:1', databaseURL: `http://127.0.0.1:${port}?ns=${NS}` },
        root: async (r) => (await (await owner(r + '.json')).json()) || {} });
    return fire;
}
export async function stopFire() { await saveAllFunctions(); fire.server.close(); fire.child.kill(); await sleep(300); }

function token(uid, email) {
    const b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'); const now = Math.floor(Date.now() / 1000);
    const text = b(fire.key ? { alg: 'RS256', typ: 'JWT', kid: fire.kid || 'lab-kid' } : { alg: 'none', typ: 'JWT' }) + '.' + b({ iss: 'https://securetoken.google.com/' + fire.PROJECT, aud: fire.PROJECT, auth_time: now, user_id: uid, sub: uid, iat: now, exp: now + 3600, email, email_verified: false, firebase: { identities: { email: [email] }, sign_in_provider: 'password' } });
    return text + '.' + (fire.key ? crypto.sign('RSA-SHA256', Buffer.from(text), fire.key).toString('base64url') : '');
}
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS' };
// what Google answers: the SDK files and the sign-in service (null: not a Google address of ours · 404: a file that the SDK does not have)
export function googleAnswer(u, method, uid, email) {
    if (u === 'https://www.gstatic.com/generate_204') return { status: 204, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' };   // the app asks this address before it loads the page again for the SDK
    if (u.startsWith('https://www.gstatic.com/firebasejs/')) { const f = u.split('/').pop().split('?')[0]; const src = path.join(fire.sdkDir, f); return /^firebase-[a-z-]+\.js$/.test(f) && fs.existsSync(src) ? { status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(src) } : { status: 404, headers: {}, body: '' }; }
    if (!/^https:\/\/(identitytoolkit|securetoken)\.googleapis\.com\//.test(u)) return null;
    if (method === 'OPTIONS') return { status: 204, headers: CORS, body: '' };
    const t = String(Date.now()), id = token(uid, email);
    const body = /signInWithPassword/.test(u) ? { kind: 'x', localId: uid, email, displayName: '', idToken: id, registered: true, refreshToken: 'refresh-' + uid, expiresIn: '3600' }
        : /accounts:lookup/.test(u) ? { kind: 'x', users: [{ localId: uid, email, emailVerified: false, passwordHash: 'x', passwordUpdatedAt: Number(t), providerUserInfo: [{ providerId: 'password', federatedId: email, email, rawId: email }], validSince: String(Math.floor(Number(t) / 1000)), lastLoginAt: t, createdAt: t, lastRefreshAt: new Date().toISOString() }] }
        : /securetoken/.test(u) ? { access_token: id, expires_in: '3600', token_type: 'Bearer', refresh_token: 'refresh-' + uid, id_token: id, user_id: uid, project_id: fire.PROJECT } : {};
    return { status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) };
}
export async function fireDevice(devName, { user = 'sokha', dark = false, storage = {}, init, login = true, routes, prepare, sw = 'block' } = {}) {
    const d = DEV[devName]; const br = await browserOf(d.b);
    const o = { viewport: { width: d.w, height: d.h }, deviceScaleFactor: 1, colorScheme: dark ? 'dark' : 'light', locale: 'km-KH', timezoneId: 'Asia/Phnom_Penh', serviceWorkers: sw, acceptDownloads: true };
    if (d.ua) o.userAgent = d.ua; if (d.touch) { o.hasTouch = true; if (d.b !== 'firefox') o.isMobile = true; }
    const ctx = await br.newContext(o); const page = await ctx.newPage(); await slowCpu(ctx, page, d.b);
    const s = { ctx, page, dev: d, name: devName, user, errors: [], dialogs: [], logs: [], failed: [], accept: false };
    page.on('pageerror', (e) => s.errors.push(String(e.message)));
    page.on('console', (m) => { if (m.type() === 'error') s.logs.push(m.text().slice(0, 300)); });
    page.on('dialog', async (x) => { s.dialogs.push(x.type() + ':' + x.message()); try { if (s.accept) await x.accept(); else await x.dismiss(); } catch {} });
    const uid = 'lab-' + user, email = user + '@' + (fire.domain || 'zoew1.com');
    await ctx.route('**', async (r) => {
        const u = r.request().url();
        if (await serveFont(r, u)) return;
        const google = googleAnswer(u, r.request().method(), uid, email); if (google) return google.status === 404 ? r.abort() : r.fulfill(google);
        if (u.includes('/license-verify.js')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
        if (routes) { const done = await routes(r, u); if (done) return; }
        return u.includes('127.0.0.1') || u.startsWith('blob:') || u.startsWith('data:') ? r.continue() : r.abort();
    });
    const TERMS = termsSeed(APP);
    const seed = Object.assign({ zoew_firebase_config: JSON.stringify(fire.config), [TERMS.key]: TERMS.version, zoe_active_locker: 'A5' }, storage);
    await ctx.addInitScript(`(() => { const s = ${JSON.stringify(seed)}; for (const k in s) if (window.localStorage.getItem(k) === null) window.localStorage.setItem(k, s[k]); })();`);
    if (d.standalone !== undefined) await ctx.addInitScript(`Object.defineProperty(navigator, 'standalone', { value: ${d.standalone}, configurable: true });`);
    if (d.touch) await ctx.addInitScript(`Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });` + (d.mac ? `Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });` : ''));
    if (init) await ctx.addInitScript(init); if (d.b === 'webkit' && !String(init || '').includes('__cam')) await ctx.addInitScript(PLAIN_CAMERA);
    if (prepare) await prepare(ctx, s);
    await watchFunctions(page, d.b); await page.goto(fire.origin + '/', { waitUntil: 'load' });
    if (d.b === 'webkit') await page.addStyleTag({ content: '.modal, .modal::after { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }' });
    s.user = email; if (login) await signIn(s, 'pass-1');
    return s;
}
