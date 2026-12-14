/**
 * Guard (failed before the fix): a Set-Cookie carried by a REJECTED upstream answer
 * (302 to the login page) of a withSigned companion or a sibling-branch signed read is adopted
 * as a Cookie "renewal" and written over the good Blob Cookie, because only the primary
 * outcome clears `session.renewal` on authRejected.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const req = createRequire(import.meta.url);
const fn = req('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const KEY = 'probe-renewal-proxy-0123456789';
const GOOD = 'BOS-MAN-SESSION=good-session-value-1234';
const ANON = 'anonymous-login-page-session-9999';
const envNames = ['ZTO_PROXY_KEY', 'ZTO_COOKIE', 'ZTO_TOKEN', 'ZTO_AUTHORIZATION', 'ZTO_CACHE_TTL_MS', 'ZTO_UPSTREAM_RETRIES',
    'ZTO_UPSTREAM_TIMEOUT_MS', 'ZTO_REQUEST_BUDGET_MS', 'ZTO_DETAIL_IDENTITY', 'ZTO_DETAIL_BRANCH_PATHS', 'SUPABASE_URL',
    'SUPABASE_PUBLISHABLE_KEY', 'FIREBASE_PROJECT_IDS'];
const saved: Record<string, string | undefined> = {};
const etag = (v: string) => '"' + crypto.createHash('sha256').update(v).digest('hex') + '"';
const token = () => [{ alg: 'HS256', typ: 'JWT' }, { iss: 'https://audit.invalid/auth/v1', role: 'authenticated', sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 }]
    .map((v) => Buffer.from(JSON.stringify(v)).toString('base64url')).join('.') + '.signature';
function jsonResponse(data: any, status = 200) {
    const out = new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(out.headers, 'getSetCookie', { value: () => [] });
    return out;
}
function jsonRejection(data: any) {
    const out = new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(out.headers, 'getSetCookie', { value: () => ['BOS-MAN-SESSION=' + ANON + '; Path=/'] });
    return out;
}
function loginRedirect() {
    const out = new Response(null, { status: 302, headers: { location: 'https://sso.example.invalid/login' } });
    Object.defineProperty(out.headers, 'getSetCookie', { value: () => ['BOS-MAN-SESSION=' + ANON + '; Path=/'] });
    return out;
}

beforeEach(() => {
    envNames.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
    Object.assign(process.env, { ZTO_PROXY_KEY: KEY, ZTO_CACHE_TTL_MS: '0', ZTO_UPSTREAM_RETRIES: '0',
        SUPABASE_URL: 'https://audit.invalid', SUPABASE_PUBLISHABLE_KEY: 'synthetic-publishable-key' });
    fn.resetCachesForTests();
});
afterEach(() => {
    fn.resetCachesForTests(); fn.setBlobsModuleForTests(null); vi.unstubAllGlobals();
    envNames.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
});

describe('a rejected companion answer never renews the Cookie', () => {
    it('arrival ok + withSigned companion 302-to-login with Set-Cookie: Blob keeps the good Cookie', async () => {
        const set = vi.fn(async () => ({ modified: true, etag: 'next' }));
        fn.setBlobsModuleForTests({ connectLambda() {}, getStore() {
            return { getWithMetadata: async () => ({ data: GOOD, etag: etag(GOOD), metadata: {} }), set };
        } });
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
            if (url.startsWith('https://audit.invalid/')) return jsonResponse([{ status: 'active', branch_code: '700001' }]);
            const body = JSON.parse(init.body);
            if (body.condition.scanTypeCode === '05') return loginRedirect();
            return jsonResponse({ code: '0', data: { records: [], pages: 1, total: 0 } });
        }));
        const res = await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-id-token': token() },
            queryStringParameters: { list: '1', from: '2026-10-24', to: '2026-10-24', page: '1', withSigned: '1' }, blobs: 'ctx' });
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body).signedOk).toBe(false);
        const written = set.mock.calls.filter(([key]: any) => key === 'cookie').map(([, value]: any) => String(value));
        // Correct behaviour: a login-redirect answer is a rejection, its Set-Cookie must not overwrite the shared Cookie.
        expect.soft(written.filter((v) => v.includes(ANON))).toEqual([]);
        // and the next lookup must still send the good Cookie
        const sent: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
            sent.push(init.headers.Cookie);
            return jsonResponse({ code: '0', data: { billCode: 'PROBE000001', consigneePhone: '012345678', agentAmount: 5 } });
        }));
        await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: { barcode: 'PROBE000001' }, blobs: 'ctx' });
        expect(sent).toEqual([GOOD]);
    });

    for (const rejection of [{ code: '401', msg: 'unauthorized' }, { code: 'not_login' }, { errorCode: 403 }]) {
        it('arrival ok + withSigned companion HTTP 200 JSON rejection ' + JSON.stringify(rejection) + ' with Set-Cookie: Blob keeps the good Cookie', async () => {
            const set = vi.fn(async () => ({ modified: true, etag: 'next' }));
            fn.setBlobsModuleForTests({ connectLambda() {}, getStore() {
                return { getWithMetadata: async () => ({ data: GOOD, etag: etag(GOOD), metadata: {} }), set };
            } });
            vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
                if (url.startsWith('https://audit.invalid/')) return jsonResponse([{ status: 'active', branch_code: '700001' }]);
                const body = JSON.parse(init.body);
                if (body.condition.scanTypeCode === '05') return jsonRejection(rejection);
                return jsonResponse({ code: '0', data: { records: [], pages: 1, total: 0 } });
            }));
            const res = await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-id-token': token() },
                queryStringParameters: { list: '1', from: '2026-10-24', to: '2026-10-24', page: '1', withSigned: '1' }, blobs: 'ctx' });
            expect(res.statusCode).toBe(200);
            expect(JSON.parse(res.body).signedOk).toBe(false);
            const written = set.mock.calls.filter(([key]: any) => key === 'cookie').map(([, value]: any) => String(value));
            expect(written.filter((v) => v.includes(ANON))).toEqual([]);
            const sent: string[] = [];
            vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
                sent.push(init.headers.Cookie);
                return jsonResponse({ code: '0', data: { billCode: 'PROBE000001', consigneePhone: '012345678', agentAmount: 5 } });
            }));
            await fn.handler({ httpMethod: 'GET', headers: { 'x-zoe-proxy-key': KEY }, queryStringParameters: { barcode: 'PROBE000001' }, blobs: 'ctx' });
            expect(sent).toEqual([GOOD]);
        });
    }
});
