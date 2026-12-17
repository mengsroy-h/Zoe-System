// @vitest-environment node
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const CORE = fileURLToPath(new URL('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs', import.meta.url));
const ENTRY = fileURLToPath(new URL('../../../../ZoeW/netlify/functions/zto-order-detail.mjs', import.meta.url));
const require = createRequire(CORE);
const core = require(CORE);
const sdk = require('@netlify/blobs');
const { withLambda } = await import(pathToFileURL(require.resolve('@netlify/aws-lambda-compat')).href);
const entry = await import(pathToFileURL(ENTRY).href);
const KEY = 'modern-entry-test-proxy-key-0123456789';
const context = { requestId: 'local-modern-test' };

function isolatedCore() {
    const sandbox = { exports: {} as any, require, process, Buffer, URL, URLSearchParams, setTimeout, clearTimeout, fetch: globalThis.fetch };
    vm.runInNewContext(readFileSync(CORE, 'utf8')
        + '\nexports.inspectStore = openCookieStore; exports.replaceRequest = fn => { handleRequest = fn; };', sandbox, { filename: CORE });
    return sandbox.exports;
}

function call(method = 'GET', query = '', headers: Record<string, string> = {}, body?: string) {
    return entry.default(new Request('https://zoew.invalid/.netlify/functions/zto-order-detail' + query,
        { method, headers, body }), context);
}

beforeEach(() => {
    core.resetCachesForTests();
    core.setBlobsModuleForTests(null);
    for (const [key, value] of Object.entries({ ZTO_PROXY_KEY: KEY, ZTO_PROXY_KEYS_JSON: '', ZTO_TOKEN: '', ZTO_AUTHORIZATION: '',
        ZTO_COOKIE: '', ZTO_DETAIL_IDENTITY: 'off', ZTO_DETAIL_BRANCH_PATHS: '', NETLIFY_BLOBS_CONTEXT: '',
        ZTO_PALM_SESSION_SECRET: 'synthetic-modern-session-secret-32-characters', ZTO_PALM_SIGN_KEY: 'synthetic-sign-key',
        ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16' })) vi.stubEnv(key, value);
    vi.stubGlobal('netlifyBlobsContext', undefined);
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('ការសាកល្បងហាមបណ្ដាញពិត'); }));
});

afterEach(() => {
    core.setBlobsModuleForTests(null);
    core.resetCachesForTests();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

it('ច្រកដាក់ប្រើមាន default តែមួយ ហើយគ្មានឯកសារ js ឈ្មោះដូចគ្នា', () => {
    expect(Object.keys(entry)).toEqual(['default']);
    expect(existsSync(ENTRY.replace(/\.mjs$/, '.js'))).toBe(false);
    expect(readFileSync(ENTRY, 'utf8')).toContain("import * as blobs from '@netlify/blobs'");
});

it('សោមិនត្រឹមត្រូវត្រូវបដិសេធមុនបណ្ដាញ និងរក្សា CORS សម្រាប់ APK', async () => {
    const response = await call('GET', '?barcode=KH1000000001', { Origin: 'https://localhost', 'X-Zoe-Proxy-Key': 'wrong' });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Invalid proxy key' });
    expect(response.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(fetch).not.toHaveBeenCalled();
});

it('OPTIONS Palm ឆ្លង official Response ជា 204 គ្មាន body និងរក្សា CORS', async () => {
    const response = await call('OPTIONS', '?palm=1', { Origin: 'https://localhost',
        'Access-Control-Request-Headers': 'x-zoe-proxy-key, x-zoe-palm-token' });
    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(await response.text()).toBe('');
    expect(response.headers.get('access-control-allow-headers')).toBe('x-zoe-proxy-key, x-zoe-palm-token');
    expect(response.headers.get('allow')).toBe('GET, POST, OPTIONS');
    expect(fetch).not.toHaveBeenCalled();
});

it('origin មិនអនុញ្ញាតគ្មាន CORS ហើយ method ខុសរក្សា 405', async () => {
    const response = await call('DELETE', '', { Origin: 'https://untrusted.invalid', 'X-Zoe-Proxy-Key': KEY });
    expect(response.status).toBe(405);
    expect(response.headers.has('access-control-allow-origin')).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
});

it.each([
    ['application/json', JSON.stringify({ username: 'ក'.repeat(1500), password: 'test', deviceSn: 'zoew-modern-test' })],
    ['application/octet-stream', JSON.stringify({ username: 'operator', password: 'test', deviceSn: 'zoew-modern-test' })],
    ['application/json', '{broken']
])('Login body ត្រូវពិនិត្យក្រោយ adapter (%s)', async (contentType, body) => {
    const response = await call('POST', '?palm=login', { 'X-Zoe-Proxy-Key': KEY, 'Content-Type': contentType }, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'ZTO_PALM_LOGIN_INVALID' });
    expect(fetch).not.toHaveBeenCalled();
});

it('x-zoe-query ឆ្លង adapter ដល់ទ្វារ Login ដូច query string', async () => {
    const response = await call('POST', '', { 'X-Zoe-Proxy-Key': KEY, 'X-Zoe-Query': 'palm=login', 'Content-Type': 'application/json' }, '{}');
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'ZTO_PALM_LOGIN_INVALID' });
    expect(fetch).not.toHaveBeenCalled();
});

it.each([204, 205, 304])('bodyless %s ត្រូវបម្លែងតែក្នុង modern handler', async (statusCode) => {
    const isolated = isolatedCore();
    const result = { statusCode, body: '', headers: { 'Cache-Control': 'no-store' }, isBase64Encoded: true };
    isolated.replaceRequest(async () => result);
    const event = { httpMethod: 'OPTIONS' };
    expect((await isolated.handler(event)).body).toBe('');
    const response = await withLambda(isolated.createModernHandler(sdk))(new Request('https://zoew.invalid/'), context);
    expect(response.status).toBe(statusCode);
    expect(response.body).toBeNull();
    expect(result.body).toBe('');
});

it('official adapter រក្សា binary body ទាំងសំណើ និងចម្លើយ', async () => {
    const isolated = isolatedCore();
    const bytes = Buffer.from([0, 255, 1, 128, 13, 10]);
    isolated.replaceRequest(async (event: any) => {
        expect(event.isBase64Encoded).toBe(true);
        expect(event.body).toBe(bytes.toString('base64'));
        return { statusCode: 200, body: event.body, isBase64Encoded: true, headers: { 'Content-Type': 'application/octet-stream' } };
    });
    const response = await withLambda(isolated.createModernHandler(sdk))(new Request('https://zoew.invalid/',
        { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes }), context);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
});

it('សញ្ញាឯកជនកាន់ SDK ថេរ មិនទទួល event fields ឬ test-module override ហើយដកចេញក្រោយចប់', async () => {
    const isolated = isolatedCore();
    const store = {};
    const getStore = vi.fn(() => store);
    const sourceSDK = { getStore, connectLambda: vi.fn(() => { throw new Error('មិនត្រូវ connect'); }) };
    const modern = isolated.createModernHandler(sourceSDK);
    const malicious = vi.fn(() => { throw new Error('មិនត្រូវប្ដូរ SDK'); });
    sourceSDK.getStore = malicious;
    isolated.setBlobsModuleForTests({ getStore: malicious, connectLambda: malicious });
    const event = { httpMethod: 'GET', modern: true, modernBlobs: sourceSDK, blobsModule: sourceSDK,
        netlifyBlobsContext: 'request-context', context: { blobs: sourceSDK } };
    expect(isolated.inspectStore(event)).toMatchObject({ store: null, reason: 'no-context' });
    isolated.replaceRequest(async (incoming: unknown) => {
        expect(incoming).toBe(event);
        expect(isolated.inspectStore(incoming).store).toBe(store);
        expect(isolated.inspectStore({ ...event })).toMatchObject({ store: null, reason: 'no-context' });
        return { statusCode: 200, body: 'ok' };
    });
    expect((await modern(event)).body).toBe('ok');
    expect(getStore).toHaveBeenCalledExactlyOnceWith('zto-auth');
    expect(malicious).not.toHaveBeenCalled();
    expect(sourceSDK.connectLambda).not.toHaveBeenCalled();
    expect(isolated.inspectStore(event)).toMatchObject({ store: null, reason: 'no-context' });
    isolated.replaceRequest(async (incoming: unknown) => {
        expect(isolated.inspectStore(incoming)).toMatchObject({ store: null, reason: 'no-context' });
        return { statusCode: 503, body: 'unavailable' };
    });
    expect((await isolated.handler(event)).statusCode).toBe(503);
    expect(globalThis).not.toHaveProperty('netlifyBlobsContext', 'request-context');
});

it('សញ្ញាឯកជនត្រូវដកចេញ ទោះ handler បោះកំហុស', async () => {
    const isolated = isolatedCore();
    const event = {};
    isolated.replaceRequest(async () => { throw new Error('synthetic-handler-failure'); });
    await expect(isolated.createModernHandler(sdk)(event)).rejects.toThrow('synthetic-handler-failure');
    expect(isolated.inspectStore(event)).toMatchObject({ store: null, reason: 'no-context' });
    isolated.replaceRequest(async (incoming: unknown) => {
        expect(isolated.inspectStore(incoming)).toMatchObject({ store: null, reason: 'no-context' });
        return { statusCode: 503, body: 'unavailable' };
    });
    expect((await isolated.handler(event)).statusCode).toBe(503);
});

it.each([undefined, null, NaN, {}, []])('modern helper input %j មិនបើកផ្លូវ request context', async (event) => {
    const isolated = isolatedCore();
    const modern = isolated.createModernHandler(sdk);
    if (event && typeof event === 'object') {
        expect((await modern(event)).statusCode).toBe(405);
        expect(isolated.inspectStore(event)).toMatchObject({ store: null, reason: 'no-context' });
    } else {
        await expect(modern(event)).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
});

it.each(['global', 'env'])('SDK ពិត strong read ប្រើ uncached context (%s) ដោយមិន connectLambda ឬចម្លង global context', async (source) => {
    const isolated = isolatedCore();
    const encoded = Buffer.from(JSON.stringify({ edgeURL: 'https://cached.blobs.invalid', uncachedEdgeURL: 'https://strong.blobs.invalid',
        token: 'synthetic-blob-token', siteID: 'test-site', deployID: 'test-deploy' })).toString('base64');
    if (source === 'global') vi.stubGlobal('netlifyBlobsContext', encoded);
    else vi.stubEnv('NETLIFY_BLOBS_CONTEXT', encoded);
    vi.stubGlobal('fetch', vi.fn(async (input: any) => {
        expect(new URL(input instanceof Request ? input.url : String(input)).origin).toBe('https://strong.blobs.invalid');
        return new Response(JSON.stringify({ state: 'authoritative' }), { headers: { etag: '"test-etag"' } });
    }));
    isolated.replaceRequest(async (event: unknown) => {
        const opened = isolated.inspectStore(event);
        const value = await opened.store.getWithMetadata('journal-test', { type: 'json', consistency: 'strong' });
        return { statusCode: 200, body: JSON.stringify(value) };
    });
    const response = await withLambda(isolated.createModernHandler(sdk))(new Request('https://zoew.invalid/'), context);
    expect(await response.json()).toMatchObject({ data: { state: 'authoritative' }, etag: '"test-etag"' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((globalThis as any).netlifyBlobsContext).toBe(source === 'global' ? encoded : undefined);
    expect(process.env.NETLIFY_BLOBS_CONTEXT).toBe(source === 'env' ? encoded : '');
});

it('SDK ពិតបាត់ context បដិសេធដោយគ្មានបណ្ដាញ ទោះ event ដាក់ endpoints', async () => {
    const isolated = isolatedCore();
    const event = { blobs: Buffer.from(JSON.stringify({ url: 'https://injected.invalid', token: 'injected' })).toString('base64'),
        headers: { 'x-nf-site-id': 'injected', 'x-nf-deploy-id': 'injected' }, uncachedEdgeURL: 'https://injected.invalid' };
    isolated.replaceRequest(async (incoming: unknown) => {
        expect(isolated.inspectStore(incoming)).toMatchObject({ store: null, reason: 'getstore' });
        return { statusCode: 503, body: 'unavailable' };
    });
    expect((await isolated.createModernHandler(sdk)(event)).statusCode).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
});

it('មាន ZTO_PALM_STORE_SECRET ៖ Login Palm តាម Netlify សរសេរ Login ទៅ Supabase (ឃ្លាំងរួមជាមួយ Singapore តាម Function zto-palm-store) · Netlify Blobs អានបានតែសម្រាប់ផ្លាស់ទិន្នន័យចាស់ ⛔ មិនសរសេរ', async () => {
    const { createFakePalmStore, palmStoreEnv } = await import('./helpers/palm-store-fake');
    const store = createFakePalmStore();
    for (const [key, value] of Object.entries(palmStoreEnv())) vi.stubEnv(key, value);
    const netlifyBlobs: string[] = [];
    const storeUrls: string[] = [];
    vi.stubEnv('NETLIFY_BLOBS_CONTEXT', Buffer.from(JSON.stringify({ edgeURL: 'https://cached.blobs.invalid', uncachedEdgeURL: 'https://strong.blobs.invalid',
        token: 'synthetic-blob-token', siteID: 'test-site', deployID: 'test-deploy' })).toString('base64'));
    const token = ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify({ sub: JSON.stringify({ accessToken: 'entry-sso' }) })).toString('base64url'), 'signature'].join('.');
    vi.stubGlobal('fetch', vi.fn(async (input: any, init: any) => {
        const href = input instanceof Request ? input.url : String(input);
        if (href.startsWith('https://palmstore.supabase.co/')) { storeUrls.push(href); return store.fetch(href, init); }
        if (href.includes('.blobs.invalid')) { netlifyBlobs.push(String((input instanceof Request ? input.method : init?.method) || 'GET').toUpperCase() + ' ' + href); return new Response(null, { status: 404 }); }
        if (href.endsWith('/zto/system/v1/doLogin')) return Response.json({ status: true, result: { token, countryCode: 'KH', siteCode: '881859', siteName: 'Test branch' } });
        throw new Error('unexpected fetch ' + href);
    }));
    const response = await call('POST', '?palm=login', { 'X-Zoe-Proxy-Key': KEY, 'Content-Type': 'application/json' },
        JSON.stringify({ username: 'entry-user', password: 'test', deviceSn: 'zoew-modern-test' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, shared: true });
    expect([...store.rows.keys()].some((key) => key.startsWith('palm-session/'))).toBe(true);
    expect(netlifyBlobs.filter((line) => !line.startsWith('GET ') && !line.startsWith('HEAD '))).toEqual([]);
    expect(storeUrls.length).toBeGreaterThan(0);
    expect(storeUrls.every((href) => href === 'https://palmstore.supabase.co/functions/v1/zto-palm-store')).toBe(true);
    const gated = store.restCalls.filter((call: any) => /zto_palm_blob_(get|set)_v1$/.test(call.url));
    expect(gated.length).toBeGreaterThan(0);
    expect(gated.every((call: any) => call.body.p_side === 'netlify' && /^[0-9a-f]{64}$/.test(call.body.p_fingerprint))).toBe(true);
    expect(store.restCalls.some((call: any) => /zto_palm_blob_set_v1$/.test(call.url) && call.body.p_key.startsWith('palm-session/'))).toBe(true);
});

it('ZTO_PALM_STORE_SECRET កំណត់ខុស ៖ មិនធ្លាក់ទៅ Netlify Blobs ហើយ Login នៅលើឧបករណ៍នេះតែប៉ុណ្ណោះ (shared false)', async () => {
    vi.stubEnv('ZTO_PALM_STORE_SECRET', 'too-short');
    const touched: string[] = [];
    vi.stubEnv('NETLIFY_BLOBS_CONTEXT', Buffer.from(JSON.stringify({ edgeURL: 'https://cached.blobs.invalid', uncachedEdgeURL: 'https://strong.blobs.invalid',
        token: 'synthetic-blob-token', siteID: 'test-site', deployID: 'test-deploy' })).toString('base64'));
    const token = ['eyJhbGciOiJSUzI1NiJ9', Buffer.from(JSON.stringify({ sub: JSON.stringify({ accessToken: 'entry-sso' }) })).toString('base64url'), 'signature'].join('.');
    vi.stubGlobal('fetch', vi.fn(async (input: any) => {
        const href = input instanceof Request ? input.url : String(input);
        touched.push(href);
        if (href.endsWith('/zto/system/v1/doLogin')) return Response.json({ status: true, result: { token, countryCode: 'KH', siteCode: '881859', siteName: 'Test branch' } });
        return new Response(null, { status: 404 });
    }));
    const response = await call('POST', '?palm=login', { 'X-Zoe-Proxy-Key': KEY, 'Content-Type': 'application/json' },
        JSON.stringify({ username: 'entry-user', password: 'test', deviceSn: 'zoew-modern-test' }));
    expect(touched.filter((href) => href.includes('blobs.invalid'))).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, shared: false });
});

it('GET ?zoe-route=1 ៖ Netlify ប្រាប់កុងតាក់ពី Supabase តាម Function zto-palm-store (គ្មាន secret ក៏បាន) · ទុក ៣០ វិនាទី · CORS * · no-store · មិនប៉ះ ZTO ឬ Netlify Blobs', async () => {
    const { createFakePalmStore } = await import('./helpers/palm-store-fake');
    const store = createFakePalmStore();
    vi.stubEnv('SUPABASE_URL', 'https://palmstore.supabase.co');
    vi.stubEnv('ZTO_PALM_STORE_SECRET', '');
    const touched: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: any, init: any) => {
        const href = input instanceof Request ? input.url : String(input);
        touched.push(href);
        if (href.startsWith('https://palmstore.supabase.co/')) return store.fetch(href, init);
        throw new Error('unexpected fetch ' + href);
    }));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
    for (const want of ['netlify', 'edge'] as const) {
        store.state.route = want;
        vi.setSystemTime(Date.now() + 30_000);
        const response = await call('GET', '?zoe-route=1', {});
        expect(response.status).toBe(200);
        expect(response.headers.get('access-control-allow-origin')).toBe('*');
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({ v: 1, route: want, reason: '', origin: 'https://palmstore.supabase.co' });
    }
    expect(touched).toEqual(['https://palmstore.supabase.co/functions/v1/zto-palm-store', 'https://palmstore.supabase.co/functions/v1/zto-palm-store']);
    store.state.route = 'netlify';
    expect(await (await call('GET', '?zoe-route=1', {})).json(), 'ទុក ៣០ វិនាទី').toEqual({ v: 1, route: 'edge', reason: '', origin: 'https://palmstore.supabase.co' });
    expect(touched.length).toBe(2);
    vi.useRealTimers();
    const mixed = await call('GET', '?zoe-route=1&palm=1', {});
    expect(mixed.headers.get('access-control-allow-origin')).not.toBe('*');
    const post = await call('POST', '?zoe-route=1', { 'Content-Type': 'application/json' }, '{}');
    expect(post.headers.get('access-control-allow-origin')).not.toBe('*');
    expect(touched.length).toBe(2);
});

it('GET ?zoe-probe=1 ៖ Netlify ផ្តល់ Netlify Blobs ដើម្បីចម្លង Login រួចរាយការណ៍ fingerprint secret ទៅឃ្លាំងរួម (ZoeKeyGen ប្រើមុនប្តូរទៅ Singapore) · មិនប៉ះ ZTO · ចម្លងមិនបាន ➜ copied false', async () => {
    const { createFakePalmStore, palmStoreEnv } = await import('./helpers/palm-store-fake');
    const req = createRequire(import.meta.url);
    const ps = req('../../../../ZoeW/netlify/functions/_shared/zto-palm-store.cjs');
    ps.resetProbesForTests();
    const store = createFakePalmStore();
    for (const [key, value] of Object.entries(palmStoreEnv({ ZTO_PALM_SIGN_KEY: 'k'.repeat(40) }))) vi.stubEnv(key, value);
    const touched: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: any, init: any) => {
        const href = input instanceof Request ? input.url : String(input);
        touched.push(href);
        if (href.startsWith('https://palmstore.supabase.co/')) return store.fetch(href, init);
        throw new Error('unexpected fetch ' + href);
    }));
    expect(readFileSync(ENTRY, 'utf8')).toContain("palmStore.probePalmStore(palmStore.palmStoreConfig(env, 'netlify'), 'netlify', { blobs })");
    const response = await call('GET', '?zoe-probe=1', {});
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json(), 'គ្មាន Netlify Blobs ក្នុងតេស្ត ➜ មិនទាន់ចម្លង ➜ ZoeKeyGen មិនឲ្យប្តូរ').toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
    expect(store.copied.get('netlify')).toBe(false);
    expect(touched).toEqual(['https://palmstore.supabase.co/functions/v1/zto-palm-store']);
    expect(store.probes.get('netlify')).toBe(ps.palmStoreConfig(process.env, 'netlify').fingerprint);
    expect(store.probes.get('netlify')).toMatch(/^[0-9a-f]{64}$/);
    const mixed = await call('GET', '?zoe-probe=1&palm=1', {});
    expect(mixed.headers.get('access-control-allow-origin')).not.toBe('*');
    const post = await call('POST', '?zoe-probe=1', { 'Content-Type': 'application/json' }, '{}');
    expect(post.headers.get('access-control-allow-origin')).not.toBe('*');
    expect(touched.length).toBe(1);
    ps.resetProbesForTests();
});
