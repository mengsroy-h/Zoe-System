// @vitest-environment node
/**
 * Guard (failed before the fix): `@netlify/blobs` `getWithMetadata()` answers `etag: undefined` when the response carries no
 * ETag header (SDK 11.1.3: `res.headers.get("etag") ?? void 0`). `readShared()` caches that as `etag: ''`, and
 * `writeShared(…, { etag: '' })` then sends the write WITHOUT `onlyIfMatch`/`onlyIfNew` — an unconditional overwrite.
 * CLAUDE.md «ZTO Palm lookup»: "every Blob write is `onlyIfMatch` (a renewal never overwrites a manual login made meanwhile)";
 * the Sign journal rule: "a missing ETag fails closed". The probe replays the existing guard
 * «manual login while another container renews ➜ CAS never overwrites the new session» with an ETag-less read.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const fn = require('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const KEY_A = 'shop-a-proxy-key-0123456789abcdef';
const CODE = '77130500000012';
const SLOT = 'palm-session/shopa/KH001';
const BLOBS = Buffer.from(JSON.stringify({ url: 'https://blobs.netlify.test', token: 't' })).toString('base64');

let entries: Map<string, { value: string; etag: string }>;
let unconditionalSessionWrites: number;
let logins: Array<Record<string, unknown>>;
let dead: Set<string>;
let seen: string[];
let tokens = 0;
let loginAnswer: null | ((body: any) => Response | Promise<Response>);

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function useBlobs() {
    entries = new Map();
    const store = {
        // Read served without an ETag header (SDK returns etag undefined).
        async getWithMetadata(key: string) { const e = entries.get(key); return e ? { data: e.value, etag: undefined, metadata: {} } : null; },
        async set(key: string, value: string, options: any) {
            const e = entries.get(key);
            if (key === SLOT && !(options && (options.onlyIfMatch || options.onlyIfNew))) unconditionalSessionWrites++;
            if (options && options.onlyIfMatch && (!e || e.etag !== options.onlyIfMatch)) return { modified: false };
            if (options && options.onlyIfNew && e) return { modified: false };
            const etag = '"' + createHash('sha256').update(value + Math.random()).digest('hex') + '"';
            entries.set(key, { value, etag });
            return { modified: true, etag };
        },
        async delete(key: string) { entries.delete(key); }
    };
    fn.setBlobsModuleForTests({ connectLambda() {}, getStore() { return store; } });
}

function installZto() {
    vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => {
        const path = new URL(String(url)).pathname;
        const body = JSON.parse(String(init.body));
        const token = String(init.headers['x-token'] || '');
        if (path === '/zto/system/v1/doLogin') {
            logins.push(body);
            if (loginAnswer) return loginAnswer(body);
            tokens++;
            return respond({ status: true, result: { token: 'zto-token-' + tokens, countryCode: 'KH', siteCode: 'KH001', siteName: 'Test branch' } });
        }
        seen.push(token);
        if (dead.has(token)) return respond({ status: false, statusCode: 'token_expired' });
        if (path === '/zto/basic/v1/billInfoQuery') return respond({ status: true, result: { billCode: CODE, consigneeMobile: '012345678', cod: '6.55', dod: '1.25' } });
        return respond({}, 500);
    }));
}

function call(query: Record<string, string>, body?: unknown) {
    return fn.handler({ httpMethod: body === undefined ? 'GET' : 'POST', headers: { 'x-zoe-proxy-key': KEY_A }, queryStringParameters: query,
        body: body === undefined ? '' : JSON.stringify(body), blobs: BLOBS });
}
const login = (user: string) => call({ palm: 'login' }, { username: user, password: 'shared-palm-password', deviceSn: 'zoew-owner-device' });
const scan = () => call({ palm: '1', barcode: CODE });

beforeEach(() => {
    vi.stubEnv('ZTO_PROXY_KEY', '');
    vi.stubEnv('ZTO_PROXY_KEYS', 'shopa=' + KEY_A);
    vi.stubEnv('ZTO_PALM_SESSION_SECRET', 'synthetic-server-session-secret-at-least-32-characters');
    vi.stubEnv('ZTO_PALM_SIGN_KEY', 'synthetic-palm-sign-key');
    vi.stubEnv('ZTO_PALM_PASSWORD_KEY', 'zoew-test-aes-16');
    vi.stubEnv('ZTO_DETAIL_IDENTITY', '');
    vi.stubEnv('ZTO_DETAIL_BRANCH_PATHS', '');
    vi.stubEnv('FIREBASE_PROJECT_IDS', '');
    unconditionalSessionWrites = 0;
    logins = [];
    dead = new Set();
    seen = [];
    tokens = 0;
    loginAnswer = null;
    useBlobs();
    installZto();
    fn.resetCachesForTests();
});

afterEach(() => {
    fn.setBlobsModuleForTests(null);
    fn.resetCachesForTests();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

it('renewal after an ETag-less Blob read never overwrites a manual login made meanwhile', async () => {
    expect((await login('old-user')).statusCode).toBe(200);
    const manualWritesBefore = unconditionalSessionWrites; // the manual login itself is unconditional by design
    fn.resetCachesForTests();
    dead.add('zto-token-1');
    let release!: () => void;
    loginAnswer = (body) => {
        if (body.userName !== 'old-user') return respond({ status: true, result: { token: 'manual-token', countryCode: 'KH', siteCode: 'KH001', siteName: 'Test branch' } });
        return new Promise<Response>((resolve) => { release = () => resolve(respond({ status: true, result: { token: 'renewal-token', countryCode: 'KH', siteCode: 'KH001', siteName: 'Test branch' } })); });
    };
    const pending = scan(); // container 1: ZTO rejects the shared token ➜ re-reads the Blob (no ETag) ➜ logs in again (held)
    await vi.waitFor(() => expect(logins).toHaveLength(2));
    expect((await login('new-user')).statusCode).toBe(200); // another device's manual login lands meanwhile
    const renewalUnconditional = () => unconditionalSessionWrites - manualWritesBefore - 1;
    release();
    await pending;
    fn.resetCachesForTests();
    await scan();
    expect({ blobToken: seen[seen.length - 1], unconditionalRenewalWrites: renewalUnconditional() },
        'renewal must fail closed without an ETag: the manual login stays in the Blob')
        .toEqual({ blobToken: 'manual-token', unconditionalRenewalWrites: 0 });
});
