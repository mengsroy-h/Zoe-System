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
