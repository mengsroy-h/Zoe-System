/**
 * ពិភពសាកល្បង ZTO Palm ផ្លូវពីរ ៖ Netlify (core ក្នុង Node · ឃ្លាំងតាម Function `zto-palm-store`) និង Singapore (bundle Edge ពិត · PostgREST ផ្ទាល់)
 * ចែកឃ្លាំង Supabase តែមួយ តាម fetch ដែលអ្នកហៅផ្តល់ (ក្លែង ឬ SQL ពិត) ជាមួយ ZTO ក្លែងដែលកត់ការហៅ និងអាចទប់/បំបែកជំហាន។
 * `probeBoth()` ផ្ញើ probe ពីផ្លូវទាំងពីរ (ត្រូវការមុនប្តូរទៅ Singapore ដើម្បីចាក់ pin)។
 */
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, vi } from 'vitest';
import { edgeStoreEnv } from './palm-store-fake';

const require = createRequire(import.meta.url);
export const core = require('../../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
export const ps = require('../../../../../ZoeW/netlify/functions/_shared/zto-palm-store.cjs');
export const BUNDLE = require.resolve('../../../../../supabase/functions/zto-order-detail/zto-palm-edge.js');
export const KEY = 'cross-route-proxy-key-0123456789';
export const CODE = '77130500000012';
export const PHOTO = '/9j/AAECAwQF/9k=';
export const SHA = createHash('sha256').update(Buffer.from(PHOTO, 'base64')).digest('hex');
export const EDGE_URL = 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/zto-order-detail';
export const WEB = 'https://zoew.netlify.app';

type StoreFetch = (input: any, init?: any) => Promise<Response>;
export type Route = 'netlify' | 'edge';
export type Reply = { status: number; body: any; headers: Headers };
export const zto = { dead: new Set<string>(), issued: [] as string[], used: [] as string[], calls: [] as string[], signed: false, dispatched: false, arrived: false, gate: null as null | ((path: string) => Promise<void>), fail: null as null | ((path: string) => Error | null), logins: 0 };
let bundle: any;
let storeFetch: StoreFetch;
let netlifyBlobs = new Map<string, string>();
let netlifyMeta = new Map<string, Record<string, unknown>>();
export const servers: { netlify: any; edge: any } = { netlify: null, edge: null };
export const accounts = new Map<string, string>();
export const fixture = require('../../../idtoken-fixture.js');
export const supabaseToken = (sub: string, iss = 'https://palmstore.supabase.co/auth/v1') => [{ alg: 'HS256', typ: 'JWT' },
    { iss, role: 'authenticated', sub, exp: Math.floor(Date.now() / 1000) + 3600 }].map((v) => Buffer.from(JSON.stringify(v)).toString('base64url')).join('.') + '.signature';
export const netlifyBlobKeys = () => [...netlifyBlobs.keys()];
export const ageNetlifyBlobs = (ms: number) => { for (const [k, m] of netlifyMeta) if (typeof m.at === 'number') netlifyMeta.set(k, { ...m, at: m.at - ms }); };

let bundleInstance = 0;
export async function loadBundle(fresh = false) {
    bundle = await import(pathToFileURL(BUNDLE).href + (fresh ? '?instance=' + (++bundleInstance) : ''));
    return bundle;
}

const reply = (result: unknown, status = true) => new Response(JSON.stringify({ status, result }), { headers: { 'Content-Type': 'application/json' } });

function tokenFor(user: string, n: number) {
    return ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify({ sub: JSON.stringify({ accessToken: user + '-' + n }) })).toString('base64url'), 'signature'].join('.');
}

async function upstream(href: string, init: any) {
    const path = new URL(href).pathname;
    zto.calls.push(path);
    if (zto.gate) await zto.gate(path);
    const used = String(new Headers(init?.headers).get('x-token') || '');
    if (!path.endsWith('/doLogin')) {
        zto.used.push(used);
        if (zto.dead.has(used)) return reply([], false).json().then((b: any) => Response.json({ ...b, statusCode: 'token_expired' }));
    }
    const failure = zto.fail && zto.fail(path);
    if (failure) throw failure;
    const body = init && init.body ? JSON.parse(String(init.body)) : {};
    if (path.endsWith('/doLogin')) {
        zto.logins++;
        const digits = /-(\d{3,8})$/.exec(String(body.userName));
        const site = digits ? digits[1] : String(body.userName).startsWith('second') ? 'KH002' : 'KH001';
        const token = tokenFor(String(body.userName), zto.logins);
        zto.issued.push(token);
        return reply({ token, countryCode: 'KH', siteCode: site, siteName: 'Branch ' + site });
    }
    if (path.endsWith('queryTrackInfo')) {
        const action = zto.signed ? '5' : zto.dispatched ? '4' : '3';
        const arrival = zto.arrived ? [{ mailNo: CODE, action: '3', time: '2026-10-17 08:00:00', siteCode: 'KH001' }] : [];
        return reply([{ mail: { mailNo: CODE, isSign: zto.signed ? 1 : 0 }, tracks: [...arrival, { mailNo: CODE, action, time: '2026-10-17 09:00:00', siteCode: 'KH001' }] }]);
    }
    if (path.endsWith('queryPreOrderByBillCode')) return reply({ billCode: CODE, consigneeName: 'សុខា', agentAmount: 10, fcAmount: 2 });
    if (path.endsWith('saveScanInfo')) {
        const rows = Array.isArray(body) ? body : [];
        if (rows[0]?.scanTypeCode === '05') zto.signed = true;
        if (rows[0]?.scanTypeCode === '04') zto.dispatched = true;
        return reply([]);
    }
    if (path.endsWith('/add')) return reply('log-id');
    return reply(null);
}

function installFetch() {
    vi.stubGlobal('fetch', vi.fn(async (input: any, init: any) => {
        const href = input instanceof Request ? input.url : String(input);
        if (href === 'https://palmstore.supabase.co/rest/v1/rpc/my_account') {
            const bearer = String(new Headers(init?.headers).get('authorization') || '').replace(/^Bearer /, '');
            const sub = JSON.parse(Buffer.from(bearer.split('.')[1] || '', 'base64url').toString() || '{}').sub;
            const branch = accounts.get(sub);
            return Response.json(branch === undefined ? [] : [{ status: 'active', branch_code: branch }]);
        }
        if (href.startsWith('https://palmstore.supabase.co/')) return storeFetch(href, init);
        if (href.includes(fixture.CERTS_HOST)) return Response.json({ [fixture.TEST_KID]: fixture.TEST_CERT_PEM });
        if (href.startsWith('https://aargus-api.ztoglobal.')) return upstream(href, init);
        throw new Error('unexpected fetch ' + href);
    }));
}

export function memoryBlobs() {
    const s = {
        get: async (key: string) => netlifyBlobs.get(key) ?? null,
        getWithMetadata: async (key: string) => netlifyBlobs.has(key) ? { data: netlifyBlobs.get(key), etag: 'n', metadata: netlifyMeta.get(key) ?? {} } : null,
        set: async (key: string, value: string, opts?: { metadata?: Record<string, unknown> }) => {
            netlifyBlobs.set(key, value);
            netlifyMeta.set(key, opts?.metadata ?? {});
            return { modified: true, etag: 'n' };
        },
        delete: async (key: string) => { netlifyBlobs.delete(key); },
        list: async (o?: { prefix?: string }) => ({ blobs: [...netlifyBlobs.keys()].filter((k) => !o?.prefix || k.startsWith(o.prefix)).map((key) => ({ key, etag: 'n' })), directories: [] })
    };
    return { getStore: () => s };
}


export function netlifyServer() {
    return core.createModernHandler(ps.blobsForNetlify(memoryBlobs(), process.env));
}

export function edgeServer(own?: StoreFetch) {
    return bundle.createEdgeHandler({ env: (name: string) => process.env[name], ...(own ? { storeFetch: own } : {}) });
}


export async function send(route: Route, palm: string, body?: unknown, session = '', extra: Record<string, string> = {}): Promise<Reply> {
    const headers: Record<string, string> = { 'x-zoe-proxy-key': KEY, 'content-type': 'application/json', ...extra };
    if (session) headers['x-zoe-palm-token'] = session;
    const method = body === undefined ? 'GET' : 'POST';
    const text = body === undefined ? undefined : JSON.stringify(body);
    if (route === 'netlify') {
        const r = await servers.netlify({ httpMethod: method, headers, queryStringParameters: Object.fromEntries(new URLSearchParams(palm)), body: text ?? null });
        return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null, headers: new Headers(r.headers || {}) };
    }
    const res = await servers.edge(new Request(EDGE_URL + '?' + palm, { method, headers, body: text }));
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : null, headers: res.headers };
}

export async function login(route: Route, user = 'first-operator') {
    const out = await send(route, 'palm=login', { username: user, password: 'test', deviceSn: 'zoew-cross-route' });
    expect(out.status).toBe(200);
    return out.body;
}

export function signInput(requestId = randomUUID()) {
    return { photoProtocol: 'original-sha256-v1', originalSHA256: SHA, barcode: CODE, signMan: 'សុខា', photo: PHOTO, requestId, stage: 'dispatch' };
}

export async function dispatch(route: Route, session: string, input = signInput()) {
    const out = await send(route, 'palm=sign', input, session);
    expect(out.body).toMatchObject({ success: true, stage: 'dispatch' });
    return { ...input, dispatchProof: out.body.dispatchProof };
}

export async function reserve(route: Route, session: string, input: any) {
    const body = { ...input, stage: 'receipt', reservationProtocol: 'original-reservation-v1', refreshRequestId: randomUUID(),
        originalFingerprint: createHash('sha256').update(JSON.stringify([input.barcode, input.requestId, input.signMan, input.photo])).digest('hex') };
    const ready = await send(route, 'palm=sign', { ...body, stage: 'receipt-status', photo: undefined, signMan: undefined }, session);
    return { ready: ready.body, body: { ...body, reservationOwner: ready.body.reservationOwner, reservationToken: ready.body.reservationToken } };
}

export const count = (suffix: string) => zto.calls.filter((p) => p.endsWith(suffix)).length;
export const scans = () => zto.calls.filter((p) => p.endsWith('saveScanInfo')).length;


export function setupWorld(fetchStore: StoreFetch, extraEnv: Record<string, string> = {}) {
    storeFetch = fetchStore;
    netlifyBlobs = new Map();
    netlifyMeta = new Map();
    Object.assign(zto, { dead: new Set(), issued: [], used: [], calls: [], signed: false, dispatched: false, arrived: false, gate: null, fail: null, logins: 0 });
    accounts.clear();
    core.resetCachesForTests();
    ps.resetRouteRepliesForTests();
    core.setBlobsModuleForTests(null);
    for (const [key, value] of Object.entries({ ZTO_PROXY_KEY: KEY, ZTO_PROXY_KEYS_JSON: '', ZTO_TOKEN: '', ZTO_AUTHORIZATION: '', ZTO_COOKIE: '',
        ZTO_PALM_SESSION_SECRET: 'cross-route-session-secret-at-least-32-chars', ZTO_PALM_SIGN_KEY: 'cross-route-sign-key',
        ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16', ZTO_DETAIL_IDENTITY: 'off', ZTO_DETAIL_BRANCH_PATHS: '', ZOE_ALLOWED_ORIGINS: WEB, ...edgeStoreEnv(), ...extraEnv })) vi.stubEnv(key, value);
    installFetch();
    servers.netlify = netlifyServer();
    servers.edge = edgeServer();
}

export async function probeBoth() {
    ps.resetProbesForTests();
    const netlify = await ps.probePalmStore(ps.palmStoreConfig(process.env, 'netlify'), 'netlify', { blobs: memoryBlobs() });
    const edge = await ps.probePalmStore(ps.palmStoreConfig(process.env, 'edge'), 'edge');
    ps.resetProbesForTests();
    return { netlify, edge };
}

export function teardownWorld() {
    core.setBlobsModuleForTests(null);
    core.resetCachesForTests();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
}
