// Temporary QA lab: the real push server code of ZoeW with a store in memory and a fake Google. Fake data only, never merged.
import crypto from 'node:crypto';
import path from 'node:path';
import { REPO, world } from './world.mjs';
const { createPushService, handlePushRequest, runPushCron } = await import(path.join(REPO, 'ZoeW/netlify/lib/push-core.mjs'));
export const data = new Map(); const tag = (v) => '"' + crypto.createHash('sha256').update(v).digest('hex') + '"';
const store = { async getWithMetadata(k) { const h = data.get(k); return h ? { data: JSON.parse(h.value), etag: h.etag, metadata: {} } : null; },
    async setJSON(k, value, o = {}) { const h = data.get(k); if (o.onlyIfNew && h) return { modified: false }; if (o.onlyIfMatch && (!h || h.etag !== o.onlyIfMatch)) return { modified: false }; const v = JSON.stringify(value); data.set(k, { value: v, etag: tag(v) }); return { modified: true, etag: tag(v) }; },
    async delete(k) { data.delete(k); }, async list(o = {}) { return { blobs: [...data.keys()].filter((k) => k.startsWith(o.prefix || '')).map((k) => ({ key: k, etag: data.get(k).etag })), directories: [] }; } };
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
export const push = { calls: [], sent: [], down: false, off: false, delay: 0, clock: 0, gone: new Set(), reply: null };
const env = () => ({ ...(push.off ? {} : { FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'zoe-lab-push', client_email: 'push@zoe-lab-push.iam.gserviceaccount.com', private_key: privateKey }) }), SUPABASE_URL: world.fake?.url, SUPABASE_PUBLISHABLE_KEY: world.config?.supabaseKey });
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
// a Firebase shop is known by its licence key: made here with a key pair of the lab, its state (revoked, expired) lies in `licences`
const signer = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }); const b64 = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const licences = new Map();
export const licence = (id, days = 300) => { const now = Math.floor(Date.now() / 1000); const text = b64(JSON.stringify({ a: 'ZOE', id, iat: now - 60, exp: now + days * 86400 })); licences.set(id, { expiresAt: (now + days * 86400) * 1000 }); return 'ZOEKEY-' + text + '.' + b64(crypto.sign('sha256', Buffer.from(text), { key: signer.privateKey, dsaEncoding: 'ieee-p1363' })); };
export const service = () => createPushService({ env: env(), store, seatStore: store, publicKeys: [signer.publicKey.export({ format: 'jwk' })], now: () => Date.now() + push.clock, fetch: async (u, init) => { u = String(u);
    if (u === 'https://oauth2.googleapis.com/token') return json(200, { access_token: 'lab-token', expires_in: 3600 });
    if (u.startsWith('https://fcm.googleapis.com/')) { const m = JSON.parse(init.body).message; if (push.gone.has(m.token)) return json(404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }); push.sent.push(m); return json(200, { name: 'projects/zoe-lab-push/messages/' + push.sent.length }); }
    const key = /\/license_keys\/ZOE\/([A-Z0-9]+)\.json$/.exec(u); if (key) return json(200, licences.get(key[1]) || null);
    if (/^http:\/\/127\.0\.0\.1/.test(u)) return fetch(u, init); throw new Error('no route ' + u); } });
export const handler = async (req) => { push.calls.push([req.method, new URL(req.url).searchParams.get('op')]); if (push.delay) await new Promise((r) => setTimeout(r, push.delay)); if (push.reply) return json(push.reply[0], push.reply[1]); return handlePushRequest(req, service()); };
export const cron = (at) => runPushCron(service(), () => (at || Date.now() + push.clock));
export const subs = () => [...data.keys()].filter((k) => k.startsWith('sub/')).map((k) => JSON.parse(data.get(k).value)).filter((x) => x && x.kind === 'fcm');
export const all = () => [...data.entries()].map(([k, v]) => [k, v.value.slice(0, 200)]);
