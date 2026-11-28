// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
const fn = require('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const sign = require('../../../../ZoeW/netlify/functions/_shared/zto-palm-sign.js');
const KEY = 'sign-latency-proxy-key-0123456789';
const CODE = '77130500000012';
const CODE2 = '77130500000029';
const SB = 'https://sblatency.supabase.co';
const OSS_BASE = 'https://zto-haiwai2025.oss-cn-hongkong.aliyuncs.com/track/shortterm/bill/1/202611/';
const JPEG = Buffer.concat([Buffer.from('ffd8ffc0000b080010001001011100ffda0008010100003f00', 'hex'), Buffer.alloc(64, 7), Buffer.from([255, 217])]);
const PHOTO = JPEG.toString('base64');
const SHA = createHash('sha256').update(JPEG).digest('hex');
const GLOBAL_DISPATCHER = Symbol.for('undici.globalDispatcher.1');
const b64u = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const ID_TOKEN = b64u({ alg: 'HS256', typ: 'JWT' }) + '.' + b64u({ iss: SB + '/auth/v1', exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated', sub: 'user-1' }) + '.' + Buffer.from('signature').toString('base64url');
const stale = () => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) });
const reply = (result: unknown, status = true) => new Response(JSON.stringify({ status, result }));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Span = { path: string; start: number; end: number; init?: any };
let spans: Span[];
let t0: number;
let session: string;
let parcels: Map<string, { signed: boolean; tracks: unknown[] }>;
let blobDelay: number;
let delays: Record<string, number>;
let blobReads: Span[];
let blobWrites: Span[];
let oss: (init: any) => Promise<Response>;
let account: (init: any) => Promise<Response>;

const now = () => performance.now() - t0;
async function timed<T>(path: string, init: any, run: () => Promise<T>) {
    const span: Span = { path, start: now(), end: Infinity, init };
    spans.push(span);
    try { return await run(); } finally { span.end = now(); }
}
const parcel = (code: string) => {
    if (!parcels.has(code)) parcels.set(code, { signed: false, tracks: [{ mailNo: code, action: '3', time: '2026-11-28 08:00:00', siteCode: 'KH001' }] });
    return parcels.get(code)!;
};
const codeOf = (init: any) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    return String((Array.isArray(body) ? body[0]?.billCode : body.billCode || body.billCodeList?.[0] || body.mailNos) || CODE);
};
async function upstream(url: unknown, init: any) {
    const target = new URL(String(url));
    if (target.origin === SB) return timed('my_account', init, () => account(init));
    if (String(url).startsWith(OSS_BASE)) return timed('photo', init, () => oss(init));
    const path = target.pathname;
    const code = codeOf(init);
    const state = parcel(code);
    return timed(path.split('/').pop()!, init, async () => {
        await sleep(delays[path.split('/').pop()!] ?? 30);
        if (path.endsWith('doLogin') || path.endsWith('login')) return reply({ token: 'palm-token', countryCode: 'KH', siteCode: 'KH001' });
        if (path.endsWith('queryTrackInfo')) return reply([{ mail: { mailNo: code, isSign: state.signed ? 1 : 0 }, tracks: state.tracks }]);
        if (path.endsWith('queryPreOrderByBillCode')) return reply({ billCode: code });
        if (path.endsWith('newBusinessCheck')) return reply(null);
        if (path.endsWith('/add')) return reply('log-id');
        if (path.endsWith('saveScanInfo')) {
            const row = JSON.parse(init.body)[0];
            state.tracks = state.tracks.concat({ mailNo: code, action: row.scanTypeCode === '04' ? '4' : '5', time: '2026-11-28 09:0' + state.tracks.length + ':00', siteCode: 'KH001' });
            if (row.scanTypeCode === '05') state.signed = true;
            return reply([]);
        }
        if (path.endsWith('querySignPic')) return reply(state.signed ? [{ billCode: code, picType: 1, savePos: OSS_BASE + code + '_1.jpg' }] : []);
        return reply(null);
    });
}
const call = (body: unknown, headers: Record<string, string> = {}) => {
    spans = [];
    blobReads = [];
    blobWrites = [];
    t0 = performance.now();
    return fn.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-palm-token': session, ...headers }, queryStringParameters: { palm: 'sign' }, blobs: 'synthetic-context', body: JSON.stringify(body) });
};
const writes = () => spans.filter((span) => ['add', 'saveBillPic', 'saveScanInfo', 'deleteByBillCode'].includes(span.path));
const span = (path: string) => spans.find((row) => row.path === path)!;

beforeEach(async () => {
    const rows = new Map<string, { data: string; etag: string }>();
    let revision = 0;
    blobDelay = 0;
    blobReads = [];
    blobWrites = [];
    const store = {
        getWithMetadata: async (key: string) => {
            const read: Span = { path: 'journal-read', start: now(), end: Infinity };
            blobReads.push(read);
            await sleep(blobDelay);
            read.end = now();
            return rows.get(key) || null;
        },
        set: async (key: string, data: string, options: any) => {
            const write: Span = { path: 'journal-write', start: now(), end: Infinity };
            blobWrites.push(write);
            await sleep(blobDelay);
            write.end = now();
            const previous = rows.get(key);
            if (options?.onlyIfNew && previous || options?.onlyIfMatch && previous?.etag !== options.onlyIfMatch) return { modified: false };
            const etag = String(++revision); rows.set(key, { data, etag }); return { modified: true, etag };
        }
    };
    fn.setBlobsModuleForTests({ connectLambda() {}, getStore: () => store });
    for (const [key, value] of Object.entries({ ZTO_PROXY_KEY: KEY, ZTO_PROXY_KEYS_JSON: '', ZTO_PALM_SESSION_SECRET: 'synthetic-session-secret-at-least-32-characters', ZTO_PALM_SIGN_KEY: 'synthetic-sign-key', ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16', ZTO_DETAIL_IDENTITY: 'off', ZTO_DETAIL_BRANCH_PATHS: '' })) vi.stubEnv(key, value);
    parcels = new Map();
    delays = {};
    sign.resetPairForTests();
    oss = async () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg', 'content-length': String(JPEG.length) } });
    account = async () => new Response(JSON.stringify([{ status: 'active', branch_code: 'KH001' }]));
    spans = [];
    t0 = performance.now();
    vi.stubGlobal('fetch', vi.fn(upstream));
    session = JSON.parse((await fn.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: { palm: 'login' }, body: JSON.stringify({ username: 'test-operator', password: 'test', deviceSn: 'zoew-latency-test' }) })).body).sessionToken;
    expect(session).toBeTruthy();
});
afterEach(() => { fn.setBlobsModuleForTests(null); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sign.resetPairForTests(); });

async function reserved(signMan = 'Sokha', code = CODE) {
    const requestId = randomUUID();
    const dispatched = JSON.parse((await call({ barcode: code, stage: 'dispatch', signMan: '', requestId })).body);
    expect(dispatched).toMatchObject({ success: true, stage: 'dispatch' });
    const base = { barcode: code, requestId, photoProtocol: 'original-sha256-v1', originalSHA256: SHA, reservationProtocol: 'original-reservation-v1',
        originalFingerprint: createHash('sha256').update(JSON.stringify([code, requestId, signMan, PHOTO])).digest('hex') };
    const ready = JSON.parse((await call({ ...base, stage: 'receipt-status' })).body);
    expect(ready.code).toBe('ZTO_PALM_SIGN_RESUME_READY');
    return { ...base, stage: 'receipt', signMan, photo: PHOTO, dispatchProof: dispatched.dispatchProof, reservationOwner: ready.reservationOwner, reservationToken: ready.reservationToken, background: true };
}

describe('ZTO Sign latency (owner request: faster Sign and status; measured 4.0–5.3 s from the 05 scan to the ZoeW close)', () => {
    it('a receipt with no second warm ZTO connection reads the pre-order, then the business check, after the claim; after 05 the photo check starts first, the cleanup beside it, and the reply waits for both', async () => {
        const body = await reserved();
        delays = { queryPreOrderByBillCode: 60, newBusinessCheck: 60, deleteByBillCode: 150 };
        let settledAt = Infinity;
        const out = JSON.parse((await call(body).then((res: any) => { settledAt = now(); return res; })).body);
        expect(out).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true, photoProof: { verified: true } });
        const order = span('queryPreOrderByBillCode');
        const check = span('newBusinessCheck');
        expect(span('queryTrackInfo').end).toBeLessThanOrEqual(blobWrites[0].start);
        expect(order.start).toBeGreaterThanOrEqual(blobWrites[0].end);
        expect(check.start).toBeGreaterThanOrEqual(order.end);
        expect(writes()).toHaveLength(4);
        expect(writes().every((row) => row.start >= check.end)).toBe(true);
        const cleanup = span('deleteByBillCode');
        const pic = span('querySignPic');
        expect(spans.indexOf(pic)).toBeLessThan(spans.indexOf(cleanup));
        expect(pic.start).toBeLessThan(cleanup.end);
        expect(span('photo').start).toBeLessThan(cleanup.end);
        expect(settledAt).toBeGreaterThanOrEqual(cleanup.end);
    });

    it('the next receipt within the keep-alive window sends its pre-order and business check together, still after the claim, and every write waits for both', async () => {
        await call(await reserved());
        const body = await reserved('Sokha', CODE2);
        delays = { queryPreOrderByBillCode: 60, newBusinessCheck: 60 };
        const out = JSON.parse((await call(body)).body);
        expect(out).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true });
        const order = span('queryPreOrderByBillCode');
        const check = span('newBusinessCheck');
        expect(span('queryTrackInfo').end).toBeLessThanOrEqual(blobWrites[0].start);
        expect(Math.min(order.start, check.start)).toBeGreaterThanOrEqual(blobWrites[0].end);
        expect(check.start).toBeLessThan(order.end);
        expect(order.start).toBeLessThan(check.end);
        expect(writes()).toHaveLength(4);
        expect(writes().every((row) => row.start >= Math.max(order.end, check.end))).toBe(true);
    });

    it('after the keep-alive window the reads go one after the other again', async () => {
        await call(await reserved());
        const real = Date.now.bind(Date);
        vi.spyOn(Date, 'now').mockImplementation(() => real() + 51000);
        const body = await reserved('Sokha', CODE2);
        const out = JSON.parse((await call(body)).body);
        expect(out).toMatchObject({ success: true, ztoClosed: true });
        expect(span('newBusinessCheck').start).toBeGreaterThanOrEqual(span('queryPreOrderByBillCode').end);
    });

    it('a dispatch proof that does not match never sends the pre-order or business check', async () => {
        const body = await reserved();
        const out = JSON.parse((await call({ ...body, dispatchProof: 'tampered' })).body);
        expect(out.code).toBe('ZTO_PALM_DISPATCH_REQUIRED');
        expect(spans.map((row) => row.path)).toEqual(['queryTrackInfo']);
    });

    it('a receipt without a name sends only the pre-order, never the business check, also within the keep-alive window', async () => {
        await call(await reserved('Sokha', CODE2));
        const body = await reserved('');
        const out = JSON.parse((await call(body)).body);
        expect(out.code).toBe('ZTO_PALM_SIGN_NAME_REQUIRED');
        expect(spans.map((row) => row.path)).toEqual(['queryTrackInfo', 'queryPreOrderByBillCode']);
    });

    it('a parcel ZTO already closed ➜ no write, the reply still waits for every read it sent', async () => {
        await call(await reserved('Sokha', CODE2));
        const body = await reserved();
        parcel(CODE).signed = true;
        parcel(CODE).tracks.push({ mailNo: CODE, action: '5', time: '2026-11-28 09:30:00', siteCode: 'KH001' });
        delays = { queryPreOrderByBillCode: 120, newBusinessCheck: 120 };
        let settledAt = Infinity;
        const res = await call(body).then((value: any) => { settledAt = now(); return value; });
        expect(JSON.parse(res.body)).toMatchObject({ success: true, ztoClosed: true });
        expect(writes()).toHaveLength(0);
        expect(spans.every((row) => row.end <= settledAt)).toBe(true);
    });
});

describe('the photo readback and the Supabase account check keep their connection like the ZTO calls', () => {
    let saved: unknown;
    let built: any[];
    beforeEach(() => {
        saved = (globalThis as any)[GLOBAL_DISPATCHER];
        built = [];
        class Agent { options: any; constructor(options: any) { this.options = options; built.push(this); } }
        (globalThis as any)[GLOBAL_DISPATCHER] = new Agent({});
        built.length = 0;
    });
    afterEach(() => { (globalThis as any)[GLOBAL_DISPATCHER] = saved; });

    it('photo readback goes through the ZTO keep-alive Agent and retries a kept connection the storage closed, once', async () => {
        const body = await reserved();
        let tries = 0;
        oss = async () => { tries++; if (tries === 1) throw stale(); return new Response(JPEG, { headers: { 'content-type': 'image/jpeg', 'content-length': String(JPEG.length) } }); };
        const out = JSON.parse((await call(body)).body);
        expect(out).toMatchObject({ success: true, photoProof: { verified: true } });
        const photos = spans.filter((row) => row.path === 'photo');
        expect(photos).toHaveLength(2);
        expect(built).toHaveLength(1);
        expect(photos.every((row) => row.init.dispatcher === built[0])).toBe(true);
        expect(photos.every((row) => row.init.redirect === 'error')).toBe(true);
    });

    it('reverse: the photo readback never retries another failure', async () => {
        const body = await reserved();
        oss = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }) }); };
        const out = JSON.parse((await call(body)).body);
        expect(out).toMatchObject({ success: true, ztoClosed: true, photoStatusReason: 'not_verified' });
        expect(spans.filter((row) => row.path === 'photo')).toHaveLength(1);
    });

    it('Supabase account check (ZTO_DETAIL_IDENTITY=require) goes through the same Agent and retries a closed kept connection once', async () => {
        vi.stubEnv('ZTO_DETAIL_IDENTITY', 'require');
        vi.stubEnv('SUPABASE_URL', SB);
        vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_latency');
        let tries = 0;
        account = async () => { tries++; if (tries === 1) throw stale(); return new Response(JSON.stringify([{ status: 'active', branch_code: 'KH001' }])); };
        const res = await call({ barcode: CODE, stage: 'status', requestId: randomUUID() }, { 'x-zoe-id-token': ID_TOKEN });
        expect(JSON.parse(res.body)).toMatchObject({ success: true, stage: 'status' });
        const checks = spans.filter((row) => row.path === 'my_account');
        expect(checks).toHaveLength(2);
        expect(built).toHaveLength(1);
        expect(checks.every((row) => row.init.dispatcher === built[0])).toBe(true);
        expect(span('queryTrackInfo').start).toBeGreaterThanOrEqual(checks[1].end);
    });

    it('reverse: another Supabase failure is not retried, refuses before ZTO, and a refused account never reaches ZTO', async () => {
        vi.stubEnv('ZTO_DETAIL_IDENTITY', 'require');
        vi.stubEnv('SUPABASE_URL', SB);
        vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_latency');
        account = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }) }); };
        const down = await call({ barcode: CODE, stage: 'status', requestId: randomUUID() }, { 'x-zoe-id-token': ID_TOKEN });
        expect(down.statusCode).toBe(503);
        expect(spans.map((row) => row.path)).toEqual(['my_account']);
        account = async () => new Response(JSON.stringify([]));
        const refused = await call({ barcode: CODE, stage: 'receipt-status', requestId: randomUUID(), photoProtocol: 'original-sha256-v1', originalSHA256: SHA,
            reservationProtocol: 'original-reservation-v1', originalFingerprint: SHA }, { 'x-zoe-id-token': ID_TOKEN });
        expect(refused.statusCode).toBeGreaterThanOrEqual(400);
        expect(spans.map((row) => row.path)).toEqual(['my_account']);
    });
});
