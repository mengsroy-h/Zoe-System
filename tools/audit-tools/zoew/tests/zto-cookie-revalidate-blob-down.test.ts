/**
 * Guard (failed before the fix): after a Cookie renewal write that Blobs did not confirm
 * (`modified:false` conflict, or `modified:true` without an ETag — the @netlify/blobs 11.1.3 shape on 5xx, A643)
 * the core sets `mustRevalidate`. If the very next Blob read then times out (the same Blobs outage),
 * `resolveCookieCredential()` falls through to the env branch and replaces the working in-memory Cookie
 * (and the pending renewal) with `ZTO_COOKIE` — empty here — so every scan answers 503
 * ZTO_AUTH_NOT_CONFIGURED although ZTO still accepts the Cookie in memory.
 * CLAUDE.md «ZTO Lookup»: "Blobs is never a single point of failure" · "pending survives budgets/timeouts/stale reads"
 * · "a failed fresh read never deletes a working Cookie".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const req = createRequire(import.meta.url);
const fn = req('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const KEY = 'probe-revalidate-proxy-0123456789';
const GOOD = 'BOS-MAN-SESSION=good-session-value-1234';
const ROTATED_VALUE = 'rotated-session-value-5678';
const envNames = ['ZTO_PROXY_KEY', 'ZTO_COOKIE', 'ZTO_TOKEN', 'ZTO_AUTHORIZATION', 'ZTO_CACHE_TTL_MS', 'ZTO_UPSTREAM_RETRIES',
    'ZTO_UPSTREAM_TIMEOUT_MS', 'ZTO_REQUEST_BUDGET_MS', 'ZTO_DETAIL_IDENTITY', 'ZTO_DETAIL_BRANCH_PATHS'];
const saved: Record<string, string | undefined> = {};
const etag = (v: string) => '"' + crypto.createHash('sha256').update(v).digest('hex') + '"';
function order(code: string, setCookie = '') {
    const out = new Response(JSON.stringify({ code: '0', data: { billCode: code, consigneePhone: '012345678', agentAmount: 5 } }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(out.headers, 'getSetCookie', { value: () => setCookie ? [setCookie + '; Path=/'] : [] });
    return out;
}
const call = (barcode: string) => fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY },
    queryStringParameters: { barcode }, blobs: 'ctx' });

beforeEach(() => {
    envNames.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
    Object.assign(process.env, { ZTO_PROXY_KEY: KEY, ZTO_CACHE_TTL_MS: '0', ZTO_UPSTREAM_RETRIES: '0',
        ZTO_REQUEST_BUDGET_MS: '4000', ZTO_UPSTREAM_TIMEOUT_MS: '2000' });
    fn.resetCachesForTests();
});
afterEach(() => {
    fn.resetCachesForTests(); fn.setBlobsModuleForTests(null); vi.unstubAllGlobals();
    envNames.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
});

describe('an unconfirmed renewal write followed by a Blob read timeout keeps the working Cookie', () => {
    for (const writeResult of [{ modified: true, etag: '' }, { modified: false }]) {
        it('write answers ' + JSON.stringify(writeResult), async () => {
            let blobDown = false;
            const get = vi.fn(() => blobDown ? new Promise(() => {}) : Promise.resolve({ data: GOOD, etag: etag(GOOD), metadata: {} }));
            const set = vi.fn(async () => writeResult);
            fn.setBlobsModuleForTests({ connectLambda() {}, getStore() { return { getWithMetadata: get, set }; } });
            const sent: string[] = [];
            vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
                sent.push(init.headers.Cookie);
                const code = JSON.parse(init.body).billCode;
                return order(code, sent.length === 1 ? 'BOS-MAN-SESSION=' + ROTATED_VALUE : '');
            }));
            const first = await call('PROBE000001');
            expect(first.statusCode).toBe(200);
            expect(set).toHaveBeenCalledTimes(1); // the rotation was written at once and Blobs did not confirm it
            blobDown = true; // the same Blobs outage: the next read hangs
            const second = await call('PROBE000002');
            // Correct behaviour: the in-memory (rotated) Cookie still works; Blobs down must not stop scans.
            expect.soft(second.statusCode).toBe(200);
            expect.soft(JSON.parse(second.body).code).not.toBe('ZTO_AUTH_NOT_CONFIGURED');
            const third = await call('PROBE000003'); // still during the outage: not a one-off
            expect.soft(third.statusCode).toBe(200);
            expect(sent[1]).toBe('BOS-MAN-SESSION=' + ROTATED_VALUE);
        });
    }
});

describe('a Cookie ZTO rejected is not kept alive by a Blob read that fails', () => {
    it('after a real 401 and a hung Blob read the env Cookie is used, never the rejected one', async () => {
        const ENV = 'BOS-MAN-SESSION=env-session-value-9999';
        process.env.ZTO_COOKIE = ENV;
        let blobDown = false;
        const get = vi.fn(() => blobDown ? new Promise(() => {}) : Promise.resolve({ data: GOOD, etag: etag(GOOD), metadata: {} }));
        fn.setBlobsModuleForTests({ connectLambda() {}, getStore() { return { getWithMetadata: get, set: vi.fn(async () => ({ modified: true, etag: '"x"' })) }; } });
        const sent: string[] = [];
        let reject = false;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
            sent.push(init.headers.Cookie);
            if (reject && init.headers.Cookie === GOOD) return new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } });
            return order(JSON.parse(init.body).billCode);
        }));
        expect((await call('PROBE000011')).statusCode).toBe(200);
        reject = true;
        await call('PROBE000012');
        expect(sent).toContain(GOOD);
        blobDown = true;
        const before = sent.length;
        await call('PROBE000013');
        expect(sent.slice(before)).not.toContain(GOOD);
        expect(sent.slice(before)).toContain(ENV);
    });
});

describe('a Blobs outage after an unconfirmed renewal write costs one blocking read, not one per request', () => {
    it('later requests inside the retry window answer from memory without waiting on Blobs, and revalidate after it', async () => {
        const realNow = Date.now.bind(Date);
        let offset = 0;
        vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
        const SYNCED = 'BOS-MAN-SESSION=synced-session-value-4321';
        let blobDown = false;
        let blobValue = GOOD;
        let hungReads = 0;
        const hung: Array<() => void> = [];
        const get = vi.fn(() => {
            if (blobDown) {
                hungReads += 1;
                return new Promise((resolve) => { hung.push(() => resolve({ data: blobValue, etag: etag(blobValue), metadata: {} })); });
            }
            return Promise.resolve({ data: blobValue, etag: etag(blobValue), metadata: {} });
        });
        const set = vi.fn(async () => ({ modified: false }));
        fn.setBlobsModuleForTests({ connectLambda() {}, getStore() { return { getWithMetadata: get, set }; } });
        const sent: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
            sent.push(init.headers.Cookie);
            return order(JSON.parse(init.body).billCode, sent.length === 1 ? 'BOS-MAN-SESSION=' + ROTATED_VALUE : '');
        }));
        expect((await call('PROBE000021')).statusCode).toBe(200);
        expect(set).toHaveBeenCalledTimes(1);
        blobDown = true;
        const t0 = realNow();
        expect((await call('PROBE000022')).statusCode).toBe(200);
        expect(realNow() - t0).toBeGreaterThanOrEqual(500);
        expect(hungReads).toBe(1);
        const durations: number[] = [];
        for (let i = 0; i < 4; i++) {
            const t = realNow();
            const out = await call('PROBE00003' + i);
            durations.push(realNow() - t);
            expect(out.statusCode).toBe(200);
        }
        expect(Math.max(...durations)).toBeLessThan(300);
        expect(sent.slice(1).every((c) => c === 'BOS-MAN-SESSION=' + ROTATED_VALUE)).toBe(true);
        blobDown = false;
        blobValue = SYNCED;
        hung.splice(0).forEach((resume) => resume());
        await new Promise((resolve) => setTimeout(resolve, 0));
        offset += 120000;
        const before = sent.length;
        expect((await call('PROBE000041')).statusCode).toBe(200);
        expect(sent[before]).toBe(SYNCED);
    });

    it('a ZTO 401 inside the retry window still falls back to the env Cookie at once', async () => {
        const ENV = 'BOS-MAN-SESSION=env-session-value-7777';
        process.env.ZTO_COOKIE = ENV;
        let blobDown = false;
        const get = vi.fn(() => blobDown ? new Promise(() => {}) : Promise.resolve({ data: GOOD, etag: etag(GOOD), metadata: {} }));
        fn.setBlobsModuleForTests({ connectLambda() {}, getStore() { return { getWithMetadata: get, set: vi.fn(async () => ({ modified: false })) }; } });
        const ROTATED = 'BOS-MAN-SESSION=' + ROTATED_VALUE;
        const sent: string[] = [];
        let reject = false;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
            sent.push(init.headers.Cookie);
            if (reject && init.headers.Cookie === ROTATED) return new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } });
            return order(JSON.parse(init.body).billCode, sent.length === 1 ? ROTATED : '');
        }));
        expect((await call('PROBE000051')).statusCode).toBe(200);
        blobDown = true;
        expect((await call('PROBE000052')).statusCode).toBe(200);
        expect((await call('PROBE000053')).statusCode).toBe(200);
        reject = true;
        const before = sent.length;
        await call('PROBE000054');
        await call('PROBE000055');
        expect(sent.slice(before)).toContain(ENV);
        expect(sent[sent.length - 1]).toBe(ENV);
    });
});

describe('an unconfirmed renewal write followed by a Blob read that answers with no entry', () => {
    it('falls back to the env Cookie: an empty store is a witness, not an outage', async () => {
        const ENV = 'BOS-MAN-SESSION=env-session-value-5555';
        process.env.ZTO_COOKIE = ENV;
        let gone = false;
        const get = vi.fn(() => Promise.resolve(gone ? null : { data: GOOD, etag: etag(GOOD), metadata: {} }));
        fn.setBlobsModuleForTests({ connectLambda() {}, getStore() { return { getWithMetadata: get, set: vi.fn(async () => ({ modified: false })) }; } });
        const sent: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
            sent.push(init.headers.Cookie);
            return order(JSON.parse(init.body).billCode, sent.length === 1 ? 'BOS-MAN-SESSION=' + ROTATED_VALUE : '');
        }));
        expect((await call('PROBE000061')).statusCode).toBe(200);
        gone = true;
        const before = sent.length;
        expect((await call('PROBE000062')).statusCode).toBe(200);
        expect(sent[before]).toBe(ENV);
    });
});

describe('a ZTO 401 inside the retry window without time left to re-read ends the window', () => {
    it('the next request within the window sends the env Cookie, never the Cookie ZTO just rejected', async () => {
        const ENV = 'BOS-MAN-SESSION=env-session-value-3333';
        process.env.ZTO_COOKIE = ENV;
        process.env.ZTO_UPSTREAM_TIMEOUT_MS = '3000';
        let blobDown = false;
        const get = vi.fn(() => blobDown ? new Promise(() => {}) : Promise.resolve({ data: GOOD, etag: etag(GOOD), metadata: {} }));
        fn.setBlobsModuleForTests({ connectLambda() {}, getStore() { return { getWithMetadata: get, set: vi.fn(async () => ({ modified: false })) }; } });
        const ROTATED = 'BOS-MAN-SESSION=' + ROTATED_VALUE;
        const sent: string[] = [];
        let reject = false;
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
            sent.push(init.headers.Cookie);
            if (reject && init.headers.Cookie === ROTATED) {
                await new Promise((resolve) => setTimeout(resolve, 2000));
                return new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } });
            }
            return order(JSON.parse(init.body).billCode, sent.length === 1 ? ROTATED : '');
        }));
        expect((await call('PROBE000071')).statusCode).toBe(200);
        blobDown = true;
        expect((await call('PROBE000072')).statusCode).toBe(200);
        expect(sent[sent.length - 1]).toBe(ROTATED);
        reject = true;
        const rejected = await call('PROBE000073');
        expect(rejected.statusCode).toBe(401);
        expect(JSON.parse(rejected.body).code).toBe('ZTO_AUTH_EXPIRED');
        expect(sent[sent.length - 1]).toBe(ROTATED);
        const before = sent.length;
        const next = await call('PROBE000074');
        expect(sent.slice(before)).not.toContain(ROTATED);
        expect(sent.slice(before)).toContain(ENV);
        expect(next.statusCode).toBe(200);
    }, 15000);
});
