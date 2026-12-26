// Temporary QA lab: the real restore proof Function (zto-restore-proof) for both worlds. Google's sign-in service is simulated; the database, its rules and the Function are real. Fake data only, never merged.
import { createRequire } from 'node:module';
import path from 'node:path';
import { blobStore, fn, REPO, SITE, world } from './world.mjs';
import { fire } from './fire.mjs';
const require = createRequire(import.meta.url); const S = path.join(REPO, 'ZoeW/netlify/functions/_shared/');
export const fx = require('../../idtoken-fixture.js');
const SECRET = 'cd'.repeat(32), KID = 'lab-restore-v1', ACCESS = 'synthetic-lab-service-access';
export const proofCalls = [];
async function serve(handler, req, res, u, body, origin) {
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && !/^(host|connection|content-length)$/.test(k)) headers.set(k, v); if (world.injectKey) headers.set('x-zoe-proxy-key', process.env.ZTO_PROXY_KEY);
    const r = await handler(new Request(origin + u.pathname + u.search, { method: req.method, headers, body: req.method === 'POST' ? body : undefined })); const text = await r.text();
    proofCalls.push({ body: (() => { try { return JSON.parse(body); } catch { return body; } })(), status: r.status, answer: text.slice(0, 600), at: Date.now() }); res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(text);
}
const real = fn.createTrustedRestoreHandler({ connectLambda() {}, getStore: () => blobStore });
const asked = async (event, who) => { const r = await real(event, who); if (process.env.LAB_VERBOSE || r.statusCode !== 200) console.log('ask   ' + JSON.stringify([event.queryStringParameters, Object.keys(event.headers), who.branch, who.basis, r.statusCode, String(r.body).slice(0, 400)])); return r; };
export async function supabaseProof(mode) {
    const { createRestoreProofHandler } = require(S + 'zto-restore-proof.cjs'); const base = world.fake.url;
    await world.query("insert into private.zoe_restore_attestor_keys(kid,secret) values($1,decode($2,'hex'))", [KID, SECRET]);
    await world.query('select private.zoe_admin_restore_policy_write_v1($1, $2, $3, $4, 1)', [world.tenant, SITE, mode, base]);
    const handler = createRestoreProofHandler({ lookup: asked, resolveOrigin: (raw) => String(raw).replace(/\/$/, ''),
        env: { SUPABASE_URL: base, SUPABASE_PUBLISHABLE_KEY: world.config.supabaseKey, ZOE_ZTO_RESTORE_ATTESTOR_SECRET: SECRET, ZOE_ZTO_RESTORE_ATTESTOR_KEY_ID: KID } });
    world.restoreProof = (req, res, u, body) => serve(handler, req, res, u, body, world.origin);
}
export async function firebaseProof(mode, scope) {
    const { createRestoreProofHandler } = require(S + 'zto-restore-proof.cjs'); const { createFirebaseBackend } = require(S + 'zto-restore-firebase.cjs'); const mail = 'lab@' + fire.PROJECT + '.iam.gserviceaccount.com';
    const put = await fire.owner('zoew_restore_policy/shop.json', 'PUT', { v: 1, mode, scope, branch: SITE, epoch: 1 }); if (!put.ok) throw new Error('policy refused ' + put.status);
    const answer = (x) => new Response(JSON.stringify(x), { headers: { 'Content-Type': 'application/json' } });
    const go = async (raw, init) => { const url = new URL(raw);
        if (/\/x509\/securetoken@system/.test(raw)) return answer({ [fx.TEST_KID]: fx.TEST_CERT_PEM });
        if (url.href === 'https://oauth2.googleapis.com/token') return answer({ access_token: ACCESS, expires_in: 300 });
        if (/accounts:lookup$/.test(url.pathname)) { const id = JSON.parse(init.body).localId[0]; return answer({ users: [{ localId: id, email: id.replace(/^lab-/, '') + '@' + fire.domain, disabled: false, validSince: '0' }] }); }
        if (url.port !== String(fire.port)) throw new Error('the lab does not go to ' + url.host); const headers = new Headers(init.headers); headers.set('authorization', 'Bearer owner'); return fetch(raw, { ...init, headers }); };
    const handler = createRestoreProofHandler({ lookup: asked, fetchImpl: go, resolveOrigin: (raw) => raw,
        firebaseBackend: createFirebaseBackend({ verifyActor: fn.verifyRestoreFirebaseActor, resolveOrigin: (raw) => raw }),
        env: { FIREBASE_PROJECT_IDS: fire.PROJECT + ':' + SITE, ZOE_ZTO_RESTORE_FIREBASE_DATABASE_URL: fire.config.databaseURL, FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: fire.PROJECT, client_email: mail, private_key: fx.TEST_KEY_PEM }) } });
    fire.restoreProof = (req, res, u, body) => serve(handler, req, res, u, body, fire.origin);
}
