// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const require = createRequire(import.meta.url);
const fn = require('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const palm = require('../../../../ZoeW/netlify/functions/_shared/zto-palm.js');
const realFetch = globalThis.fetch;
const KEY = 'sign-latency-proxy-key-0123456789';
const CODE = '77130500000012';
const CODE2 = '77130500000029';
const SB = 'https://sblatency.supabase.co';
const PALM_ORIGIN = 'https://aargus-api.ztoglobal.net';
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
let failAfterScan: boolean;
let delays: Record<string, number>;
let blobReads: Span[];
let blobWrites: Span[];
let oss: (init: any) => Promise<Response>;
let account: (init: any) => Promise<Response>;
let staleOnce: Set<string>;
let openConnections: number;
const savedConnections = palm.ztoConnections;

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
function zto(path: string, init: any) {
    const name = path.split('/').pop()!;
    const code = codeOf(init);
    const state = parcel(code);
    return timed(name, init, async () => {
        if (staleOnce.delete(name)) throw stale();
        await sleep(delays[name] ?? 30);
        if (name === 'doLogin' || name === 'login') return reply({ token: 'palm-token', countryCode: 'KH', siteCode: 'KH001' });
        if (name === 'queryTrackInfo') return reply([{ mail: { mailNo: code, isSign: state.signed ? 1 : 0 }, tracks: state.tracks }]);
        if (name === 'queryPreOrderByBillCode') return reply({ billCode: code });
        if (name === 'newBusinessCheck') return reply(null);
        if (name === 'add') return reply('log-id');
        if (name === 'saveScanInfo') {
            const row = JSON.parse(init.body)[0];
            state.tracks = state.tracks.concat({ mailNo: code, action: row.scanTypeCode === '04' ? '4' : '5', time: '2026-11-28 09:0' + state.tracks.length + ':00', siteCode: 'KH001' });
            if (row.scanTypeCode === '05') state.signed = true;
            return reply([]);
        }
        if (name === 'querySignPic') return reply(state.signed ? [{ billCode: code, picType: 1, savePos: OSS_BASE + code + '_1.jpg' }] : []);
        return reply(null);
    });
}
async function upstream(url: unknown, init: any) {
    const target = new URL(String(url));
    if (target.origin === SB) return timed('my_account', init, () => account(init));
    if (String(url).startsWith(OSS_BASE)) return timed('photo', init, () => oss(init));
    return zto(target.pathname, init);
}
const call = (body: unknown, headers: Record<string, string> = {}) => {
    spans = [];
    blobReads = [];
    blobWrites = [];
    t0 = performance.now();
    return fn.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-palm-token': session, ...headers }, queryStringParameters: { palm: 'sign' }, blobs: 'synthetic-context', body: JSON.stringify(body) });
};
const WRITES = ['add', 'saveBillPic', 'saveScanInfo', 'deleteByBillCode'];
const writes = () => spans.filter((span) => WRITES.includes(span.path));
const ZTO_PATHS = new Set(['queryTrackInfo', 'queryPreOrderByBillCode', 'newBusinessCheck', 'add', 'saveBillPic', 'saveScanInfo', 'deleteByBillCode', 'querySignPic']);
const ztoSpans = () => spans.filter((row) => ZTO_PATHS.has(row.path));
const overlaps = (a: Span, b: Span) => a !== b && a.start < b.end && b.start < a.end;
const alone = (row: Span) => ztoSpans().every((other) => !overlaps(row, other));
const RECEIPT_ORDER = ['queryTrackInfo', 'queryPreOrderByBillCode', 'newBusinessCheck', 'add', 'saveBillPic', 'saveScanInfo', 'querySignPic', 'deleteByBillCode'];
const span = (path: string) => spans.find((row) => row.path === path)!;
const sent = (path: string) => spans.filter((row) => row.path === path).length;
const signedWrite = () => blobWrites.find((row) => row.start >= span('saveScanInfo').end)!;

beforeEach(async () => {
    const rows = new Map<string, { data: string; etag: string }>();
    let revision = 0;
    blobDelay = 0;
    failAfterScan = false;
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
            if (failAfterScan && spans.some((row) => row.path === 'saveScanInfo' && row.end !== Infinity)) return { modified: false };
            const previous = rows.get(key);
            if (options?.onlyIfNew && previous || options?.onlyIfMatch && previous?.etag !== options.onlyIfMatch) return { modified: false };
            const etag = String(++revision); rows.set(key, { data, etag }); return { modified: true, etag };
        }
    };
    fn.setBlobsModuleForTests({ connectLambda() {}, getStore: () => store });
    for (const [key, value] of Object.entries({ ZTO_PROXY_KEY: KEY, ZTO_PROXY_KEYS_JSON: '', ZTO_PALM_SESSION_SECRET: 'synthetic-session-secret-at-least-32-characters', ZTO_PALM_SIGN_KEY: 'synthetic-sign-key', ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16', ZTO_DETAIL_IDENTITY: 'off', ZTO_DETAIL_BRANCH_PATHS: '' })) vi.stubEnv(key, value);
    parcels = new Map();
    delays = {};
    staleOnce = new Set();
    openConnections = 1;
    palm.ztoConnections = (origin?: string) => (origin === undefined || origin === PALM_ORIGIN ? openConnections : savedConnections(origin));
    oss = async () => new Response(JPEG, { headers: { 'content-type': 'image/jpeg', 'content-length': String(JPEG.length) } });
    account = async () => new Response(JSON.stringify([{ status: 'active', branch_code: 'KH001' }]));
    spans = [];
    t0 = performance.now();
    vi.stubGlobal('fetch', vi.fn(upstream));
    session = JSON.parse((await fn.handler({ httpMethod: 'POST', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: { palm: 'login' }, body: JSON.stringify({ username: 'test-operator', password: 'test', deviceSn: 'zoew-latency-test' }) })).body).sessionToken;
    expect(session).toBeTruthy();
});
afterEach(() => { palm.ztoConnections = savedConnections; fn.setBlobsModuleForTests(null); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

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
    it('one open Palm connection: every call before the photo goes one at a time; the photo list read starts when the signed journal write ends, the sign-log cleanup follows at once on a second connection beside the image download, and the reply waits for every call', async () => {
        const body = await reserved();
        delays = { deleteByBillCode: 120 };
        let settledAt = Infinity;
        const out = JSON.parse((await call(body).then((res: any) => { settledAt = now(); return res; })).body);
        expect(out).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true, photoProof: { verified: true } });
        expect(ztoSpans().map((row) => row.path)).toEqual(RECEIPT_ORDER);
        for (const path of RECEIPT_ORDER.slice(0, 6)) expect(alone(span(path))).toBe(true);
        expect(span('queryPreOrderByBillCode').start).toBeGreaterThanOrEqual(blobWrites[0].end);
        expect(span('querySignPic').start).toBeGreaterThanOrEqual(signedWrite().end);
        expect(span('deleteByBillCode').start).toBeLessThan(span('querySignPic').end);
        expect(spans.every((row) => row.end <= settledAt)).toBe(true);
    });

    it('two open Palm connections: the pre-order and business check read together, every write stays alone on the line, and the cleanup follows the photo list read', async () => {
        await call(await reserved());
        openConnections = 2;
        const body = await reserved('Sokha', CODE2);
        let settledAt = Infinity;
        const out = JSON.parse((await call(body).then((res: any) => { settledAt = now(); return res; })).body);
        expect(out).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true, photoProof: { verified: true } });
        expect(ztoSpans().map((row) => row.path)).toEqual(RECEIPT_ORDER);
        expect(span('newBusinessCheck').start).toBeLessThan(span('queryPreOrderByBillCode').end);
        expect(writes().every(alone)).toBe(true);
        expect(span('querySignPic').start).toBeGreaterThanOrEqual(signedWrite().end);
        expect(span('deleteByBillCode').start).toBeGreaterThanOrEqual(span('querySignPic').end);
        expect(spans.every((row) => row.end <= settledAt)).toBe(true);
    });

    it('a journal write that fails after 05 reads no photo (as before) and the reply still waits for the cleanup', async () => {
        for (const open of [1, 2]) {
            openConnections = open;
            const body = await reserved('Sokha', open === 1 ? CODE : CODE2);
            delays = { deleteByBillCode: 120 };
            failAfterScan = true;
            let settledAt = Infinity;
            const res = await call(body).then((value: any) => { settledAt = now(); return value; });
            failAfterScan = false;
            delays = {};
            expect(res.statusCode).not.toBe(200);
            expect(sent('querySignPic')).toBe(0);
            expect(sent('deleteByBillCode')).toBe(1);
            expect(settledAt).toBeGreaterThanOrEqual(span('deleteByBillCode').end);
        }
    });

    it('a dispatch proof that does not match never sends the pre-order or business check', async () => {
        openConnections = 2;
        const body = await reserved();
        const out = JSON.parse((await call({ ...body, dispatchProof: 'tampered' })).body);
        expect(out.code).toBe('ZTO_PALM_DISPATCH_REQUIRED');
        expect(spans.map((row) => row.path)).toEqual(['queryTrackInfo']);
    });

    it('a receipt without a name sends only the pre-order, never the business check, with one or two open connections', async () => {
        for (const [open, code] of [[1, CODE], [2, CODE2]] as const) {
            openConnections = open;
            const body = await reserved('', code);
            const out = JSON.parse((await call(body)).body);
            expect(out.code).toBe('ZTO_PALM_SIGN_NAME_REQUIRED');
            expect(spans.map((row) => row.path)).toEqual(['queryTrackInfo', 'queryPreOrderByBillCode']);
        }
    });

    it('a parcel ZTO already closed ➜ no write, the reply still waits for every read it sent', async () => {
        openConnections = 2;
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

    it('the pre-order, business check and photo list read retry once on a kept connection ZTO closed; tracking keeps its retry', async () => {
        openConnections = 2;
        const body = await reserved();
        staleOnce = new Set(['queryTrackInfo', 'queryPreOrderByBillCode', 'newBusinessCheck', 'querySignPic']);
        const out = JSON.parse((await call(body)).body);
        expect(out).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true, photoProof: { verified: true } });
        for (const path of ['queryTrackInfo', 'queryPreOrderByBillCode', 'newBusinessCheck', 'querySignPic']) expect(sent(path)).toBe(2);
        for (const path of WRITES) expect(sent(path)).toBe(1);
    });

    it('reverse: a write that meets a closed connection is never sent again (sign log · photo · 05 · dispatch 04)', async () => {
        for (const [path, code] of [['add', '77130500000036'], ['saveBillPic', '77130500000043'], ['saveScanInfo', '77130500000050']] as const) {
            const body = await reserved('Sokha', code);
            staleOnce = new Set([path]);
            const res = await call(body);
            expect(JSON.parse(res.body).success).not.toBe(true);
            expect(sent(path)).toBe(1);
            if (path === 'saveScanInfo') expect(JSON.parse(res.body).uncertain).toBe(true);
        }
        staleOnce = new Set(['saveScanInfo']);
        const dispatched = await call({ barcode: '77130500000067', stage: 'dispatch', signMan: '', requestId: randomUUID() });
        expect(JSON.parse(dispatched.body).success).not.toBe(true);
        expect(sent('saveScanInfo')).toBe(1);
    });
});

describe('every Sign call waits one event-loop turn, so undici reuses the connection the previous call just released (real Agent · local server)', () => {
    it('dispatch 04 follows the business check on its connection; a receipt adds only the cleanup connection; the count follows the live sockets', async () => {
        await realFetch('http://127.0.0.1:9').catch(() => {});
        expect((globalThis as any)[GLOBAL_DISPATCHER]?.constructor?.name).toBe('Agent');
        let seq = 0;
        const used: Array<{ path: string; socket: number }> = [];
        const server = createServer(async (req, res) => {
            let text = '';
            for await (const chunk of req) text += chunk;
            const socket = req.socket as any;
            if (!socket.zoeId) socket.zoeId = ++seq;
            const path = new URL(String(req.url), 'http://local').pathname;
            used.push({ path: path.split('/').pop()!, socket: socket.zoeId });
            const answer = await zto(path, { body: text });
            res.setHeader('content-type', 'application/json');
            res.end(await answer.text());
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const local = 'http://127.0.0.1:' + (server.address() as any).port;
        try {
            vi.stubGlobal('fetch', vi.fn((url: unknown, init: any) => String(url).startsWith(PALM_ORIGIN)
                ? realFetch(local + String(url).slice(PALM_ORIGIN.length), init) : upstream(url, init)));
            palm.ztoConnections = () => savedConnections(local);
            const body = await reserved();
            const dispatch = used.filter((row) => ['newBusinessCheck', 'saveScanInfo'].includes(row.path)).slice(0, 2);
            expect(dispatch.map((row) => row.path)).toEqual(['newBusinessCheck', 'saveScanInfo']);
            expect(new Set(dispatch.map((row) => row.socket)).size).toBe(1);
            used.length = 0;
            const out = JSON.parse((await call(body)).body);
            expect(out).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true, photoProof: { verified: true } });
            expect(used.map((row) => row.path).slice(0, 6)).toEqual(RECEIPT_ORDER.slice(0, 6));
            expect(used.map((row) => row.path).slice(6).sort()).toEqual(['deleteByBillCode', 'querySignPic']);
            const first = used[0].socket;
            expect(used.filter((row) => row.socket !== first).map((row) => row.path)).toEqual(['deleteByBillCode']);
            expect(savedConnections(local)).toBe(2);
            expect(savedConnections()).toBe(0);
            const next = await reserved('Sokha', CODE2);
            used.length = 0;
            const again = JSON.parse((await call(next)).body);
            expect(again).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true, photoProof: { verified: true } });
            expect(used.map((row) => row.path)).toEqual(RECEIPT_ORDER);
            expect(savedConnections(local)).toBe(2);
            const lead = used[0].socket;
            expect(used.filter((row) => row.socket !== lead).map((row) => row.path)).toEqual(['newBusinessCheck']);
            expect(span('newBusinessCheck').start).toBeLessThan(span('queryPreOrderByBillCode').end);
            expect(writes().every(alone)).toBe(true);
            server.closeAllConnections();
            await vi.waitFor(() => expect(savedConnections(local)).toBe(0), { timeout: 3000 });
        } finally {
            server.closeAllConnections();
            await new Promise((resolve) => server.close(resolve));
        }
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
