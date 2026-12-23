/**
 * ឃ្លាំង Login និងកំណត់ត្រា Sign ZTO Palm នៅ Supabase (`_shared/zto-palm-store.cjs` · `_shared/zto-palm-store-fn.cjs`) ៖
 * ការកំណត់ · ផ្លូវ REST (Edge) និង Function (Netlify) · CAS · pin · កំហុស · ការបែងចែក key · ការផ្លាស់ពី Netlify Blobs · ផ្លូវ route។
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakePalmStore, edgeStoreEnv, FUNCTION_URL, palmStoreEnv, REST_PREFIX, SERVICE_KEY, STORE_SECRET, STORE_URL } from './helpers/palm-store-fake';

const req = createRequire(import.meta.url);
const ps = req('../../../../ZoeW/netlify/functions/_shared/zto-palm-store.cjs');
const fnMod = req('../../../../ZoeW/netlify/functions/_shared/zto-palm-store-fn.cjs');

const SESSION = 'palm-session/shop-a/881859';
const SITES = 'palm-sites/shop-a';
const SIGN = 'palm-sign-v1/' + 'a'.repeat(64);
const HEX64 = /^[0-9a-f]{64}$/;

function memoryBlobs() {
    const data = new Map<string, string>();
    const meta = new Map<string, Record<string, unknown>>();
    const store = {
        get: vi.fn(async (key: string) => data.get(key) ?? null),
        getWithMetadata: vi.fn(async (key: string) => data.has(key) ? { data: data.get(key), etag: 'inner', metadata: meta.get(key) ?? {} } : null),
        getMetadata: vi.fn(async () => null),
        set: vi.fn(async (key: string, value: string) => { data.set(key, value); return { modified: true, etag: 'inner' }; }),
        setJSON: vi.fn(async (key: string, value: unknown) => { data.set(key, JSON.stringify(value)); return { modified: true, etag: 'inner' }; }),
        delete: vi.fn(async (key: string) => { data.delete(key); }),
        list: vi.fn(async (o?: { prefix?: string }) => ({ blobs: [...data.keys()].filter((k) => !o?.prefix || k.startsWith(o.prefix)).map((key) => ({ key, etag: 'inner' })), directories: [] }))
    };
    return { data, meta, store, blobs: { getStore: vi.fn(() => store) } };
}

function edgeReady(fake: ReturnType<typeof createFakePalmStore>, env = edgeStoreEnv()) {
    const fp = ps.palmConfigFingerprint(env);
    fake.probes.set('netlify', fp);
    fake.probes.set('edge', fp);
    fake.copied.set('netlify', true);
    fake.setRoute('edge');
    return fp;
}

describe('palmStoreConfig', () => {
    it('Netlify ៖ បិទ (មិនផ្លាស់) ពេលគ្មាន secret · URL នៅសម្រាប់អាន route', () => {
        expect(ps.palmStoreConfig({}, 'netlify')).toEqual({ enabled: false, ok: false, problem: '', side: 'netlify', transport: 'function', url: '', apiKey: '' });
        expect(ps.palmStoreConfig({ SUPABASE_URL: STORE_URL }, 'netlify')).toEqual({ enabled: false, ok: false, problem: '', side: 'netlify', transport: 'function', url: STORE_URL, apiKey: '' });
        expect(ps.palmStoreConfig(undefined, 'netlify')).toMatchObject({ enabled: false, side: 'netlify' });
        expect(ps.palmStoreConfig({})).toMatchObject({ side: 'netlify', transport: 'function' });
    });
    it('Netlify ៖ secret + URL ➜ ផ្លូវ Function គ្មាន secret key Supabase', () => {
        const config = ps.palmStoreConfig(palmStoreEnv({ ZOE_SECRET_KEY: SERVICE_KEY }), 'netlify');
        expect(config).toEqual({ enabled: true, ok: true, problem: '', side: 'netlify', transport: 'function', url: STORE_URL, apiKey: '', secret: STORE_SECRET, fingerprint: expect.stringMatching(HEX64) });
        expect(ps.palmStoreConfig(palmStoreEnv({ SUPABASE_URL: STORE_URL + '/' }), 'netlify').url).toBe(STORE_URL);
        expect(ps.palmStoreConfig(palmStoreEnv({ ZTO_PALM_STORE_URL: 'https://other.supabase.co' }), 'netlify').url).toBe('https://other.supabase.co');
    });
    it('Edge ៖ secret + URL + ZOE_SECRET_KEY ➜ ផ្លូវ REST · មិនអាន ZTO_PALM_STORE_URL · មិនប្រើ SUPABASE_SERVICE_ROLE_KEY', () => {
        expect(ps.palmStoreConfig(edgeStoreEnv(), 'edge')).toEqual({ enabled: true, ok: true, problem: '', side: 'edge', transport: 'rest', url: STORE_URL, apiKey: SERVICE_KEY, secret: STORE_SECRET, fingerprint: expect.stringMatching(HEX64) });
        expect(ps.palmStoreConfig(edgeStoreEnv({ ZTO_PALM_STORE_URL: 'https://other.supabase.co' }), 'edge').url).toBe(STORE_URL);
        const legacy = { ZTO_PALM_STORE_SECRET: STORE_SECRET, SUPABASE_URL: STORE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
        expect(ps.palmStoreConfig(legacy, 'edge')).toEqual({ enabled: true, ok: false, problem: 'ZOE_SECRET_KEY', side: 'edge', transport: 'rest', url: '', apiKey: '' });
    });
    it.each([
        [{ ZTO_PALM_STORE_SECRET: 'short' }, 'ZTO_PALM_STORE_SECRET'],
        [{ ZTO_PALM_STORE_SECRET: 'a'.repeat(31) }, 'ZTO_PALM_STORE_SECRET'],
        [{ ZTO_PALM_STORE_SECRET: 'a'.repeat(257) }, 'ZTO_PALM_STORE_SECRET'],
        [{ ZTO_PALM_STORE_SECRET: 'a'.repeat(31) + '!' }, 'ZTO_PALM_STORE_SECRET'],
        [{ SUPABASE_URL: 'http://palmstore.supabase.co' }, 'SUPABASE_URL'],
        [{ SUPABASE_URL: 'https://palmstore.supabase.co/rest' }, 'SUPABASE_URL'],
        [{ SUPABASE_URL: 'https://u:p@palmstore.supabase.co' }, 'SUPABASE_URL'],
        [{ SUPABASE_URL: 'https://palmstore.supabase.co?x=1' }, 'SUPABASE_URL'],
        [{ SUPABASE_URL: 'not a url' }, 'SUPABASE_URL'],
        [{ SUPABASE_URL: '' }, 'SUPABASE_URL'],
        [{ ZOE_SECRET_KEY: 'short' }, 'ZOE_SECRET_KEY'],
        [{ ZOE_SECRET_KEY: 'zoe service key with spaces 123' }, 'ZOE_SECRET_KEY'],
        [{ ZOE_SECRET_KEY: '' }, 'ZOE_SECRET_KEY']
    ])('Edge ៖ ការកំណត់ខុស %j ➜ បិទទ្វារ (%s)', (patch, problem) => {
        expect(ps.palmStoreConfig(edgeStoreEnv(patch), 'edge')).toMatchObject({ enabled: true, ok: false, problem, side: 'edge' });
        expect(ps.palmStoreConfig(edgeStoreEnv(patch), 'edge').secret).toBeUndefined();
    });
    it('Netlify ៖ secret ខុស ឬ URL ខុស ➜ បិទទ្វារ · ZOE_SECRET_KEY មិនចាំបាច់', () => {
        expect(ps.palmStoreConfig(palmStoreEnv({ ZTO_PALM_STORE_SECRET: 'short' }), 'netlify')).toMatchObject({ enabled: true, ok: false, problem: 'ZTO_PALM_STORE_SECRET' });
        expect(ps.palmStoreConfig(palmStoreEnv({ SUPABASE_URL: 'http://x.co' }), 'netlify')).toMatchObject({ enabled: true, ok: false, problem: 'SUPABASE_URL' });
        expect(ps.palmStoreConfig(palmStoreEnv(), 'netlify').ok).toBe(true);
    });
});

describe('createPalmStore ៖ ផ្លូវ REST (Edge)', () => {
    const make = (fake = createFakePalmStore(), timeoutMs?: number) => ({ fake, store: ps.createPalmStore(ps.palmStoreConfig(edgeStoreEnv(), 'edge'), { fetch: fake.fetch, timeoutMs }) });

    it('POST · apikey និង Bearer ជា secret key · secret ឃ្លាំងក្នុង body · side និង fingerprint · មិនតាម redirect', async () => {
        const { fake, store } = make();
        const fp = edgeReady(fake);
        await store.getWithMetadata(SESSION, { type: 'text', consistency: 'strong' });
        const call = fake.calls[0];
        expect(call.url).toBe(REST_PREFIX + 'zto_palm_blob_get_v1');
        expect(call.init.method).toBe('POST');
        expect(call.init.redirect).toBe('error');
        const headers = new Headers(call.init.headers);
        expect(headers.get('apikey')).toBe(SERVICE_KEY);
        expect(headers.get('authorization')).toBe('Bearer ' + SERVICE_KEY);
        expect(call.body).toEqual({ p_secret: STORE_SECRET, p_key: SESSION, p_side: 'edge', p_fingerprint: fp });
        expect(call.url).not.toContain(STORE_SECRET);
        expect(call.init.signal).toBeInstanceOf(AbortSignal);
    });

    it('pin ៖ route netlify គ្មាន pin ➜ Edge ប្រើឃ្លាំងមិនបាន (CONFIG) · ក្រោយប្តូរ ➜ បាន · fingerprint ខុស pin ➜ CONFIG', async () => {
        const { fake, store } = make();
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
        edgeReady(fake);
        expect(await store.get(SESSION)).toBeNull();
        const other = ps.createPalmStore(ps.palmStoreConfig(edgeStoreEnv({ ZTO_PALM_SIGN_KEY: 'k'.repeat(40) }), 'edge'), { fetch: fake.fetch });
        await expect(other.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
        await expect(other.set(SESSION, 'x', {})).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
        expect(fake.rows.size).toBe(0);
        fake.setRoute('netlify');
        expect(await store.get(SESSION)).toBeNull();
        await expect(other.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
    });

    it('secret key ខុស (PostgREST 401) ➜ REFUSED · secret ឃ្លាំងខុស (403 forbidden) ➜ REFUSED', async () => {
        const fake = createFakePalmStore(STORE_SECRET, 'another-service-key-' + 'z'.repeat(20));
        await expect(make(fake).store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
        const wrongSecret = createFakePalmStore('another-secret-' + 'x'.repeat(24));
        edgeReady(wrongSecret);
        await expect(make(wrongSecret).store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
    });
});

describe('createPalmStore ៖ ផ្លូវ Function (Netlify)', () => {
    const make = (fake = createFakePalmStore(), timeoutMs?: number) => ({ fake, store: ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv(), 'netlify'), { fetch: fake.fetch, timeoutMs }) });

    it('POST ទៅ Function · body {rpc,args} · គ្មាន apikey/Authorization · Function បញ្ជូនទៅ PostgREST ដោយ secret key', async () => {
        const { fake, store } = make();
        await store.getWithMetadata(SESSION, { type: 'text' });
        const call = fake.calls[0];
        expect(call.url).toBe(FUNCTION_URL);
        expect(call.init.method).toBe('POST');
        expect(call.init.redirect).toBe('error');
        const headers = new Headers(call.init.headers);
        expect(headers.get('apikey')).toBeNull();
        expect(headers.get('authorization')).toBeNull();
        const fp = ps.palmConfigFingerprint(palmStoreEnv());
        expect(call.body).toEqual({ rpc: 'zto_palm_blob_get_v1', args: { p_secret: STORE_SECRET, p_key: SESSION, p_side: 'netlify', p_fingerprint: fp } });
        expect(JSON.stringify(call)).not.toContain(SERVICE_KEY);
        expect(fake.restCalls).toHaveLength(1);
        expect(new Headers(fake.restCalls[0].init.headers).get('authorization')).toBe('Bearer ' + SERVICE_KEY);
    });

    it('រកមិនឃើញ ➜ null · get ➜ null', async () => {
        const { store } = make();
        expect(await store.getWithMetadata(SESSION, { type: 'text' })).toBeNull();
        expect(await store.get(SESSION)).toBeNull();
    });

    it('CAS ៖ new មួយដង · match តែ etag ចុងក្រោយ · any ជំនួស', async () => {
        const { fake, store } = make();
        const first = await store.set(SESSION, 'v1', { onlyIfNew: true, metadata: { at: 1 } });
        expect(first).toEqual({ modified: true, etag: expect.stringMatching(/^[0-9a-f-]{36}$/) });
        expect(fake.calls.at(-1)!.body.args).toMatchObject({ p_secret: STORE_SECRET, p_key: SESSION, p_value: 'v1', p_metadata: { at: 1 }, p_mode: 'new', p_etag: null, p_side: 'netlify' });
        expect(await store.set(SESSION, 'v2', { onlyIfNew: true })).toEqual({ modified: false });
        expect(await store.getWithMetadata(SESSION, { type: 'text' })).toEqual({ data: 'v1', etag: first.etag, metadata: { at: 1 } });
        expect(await store.set(SESSION, 'v2', { onlyIfMatch: 'wrong-etag' })).toEqual({ modified: false });
        const second = await store.set(SESSION, 'v2', { onlyIfMatch: first.etag, metadata: { at: 2 } });
        expect(second.modified).toBe(true);
        expect(second.etag).not.toBe(first.etag);
        expect(fake.calls.at(-1)!.body.args).toMatchObject({ p_mode: 'match', p_etag: first.etag });
        expect(await store.set(SESSION, 'v3', { onlyIfMatch: first.etag })).toEqual({ modified: false });
        const third = await store.set(SITES, '{"v":1,"sites":["881859"]}', {});
        expect(third.modified).toBe(true);
        expect(fake.calls.at(-1)!.body.args).toMatchObject({ p_mode: 'any', p_etag: null, p_metadata: {} });
        expect(await store.get(SESSION)).toBe('v2');
        expect(await store.set(SIGN, 'journal', { onlyIfMatch: 'x' })).toEqual({ modified: false });
    });

    it('pin ៖ route edge ➜ Netlify ដែល fingerprint ស្មើ pin ប្រើបាន · fingerprint ខុស ➜ CONFIG មិនអាន មិនសរសេរ', async () => {
        const fake = createFakePalmStore();
        const same = ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv(), 'netlify'), { fetch: fake.fetch });
        const fp = ps.palmConfigFingerprint(palmStoreEnv());
        fake.probes.set('netlify', fp);
        fake.probes.set('edge', fp);
        fake.copied.set('netlify', true);
        fake.setRoute('edge');
        expect((await same.set(SESSION, 'v1', { onlyIfNew: true })).modified).toBe(true);
        const drift = ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv({ ZTO_PROXY_KEYS: 'shop=' + 'x'.repeat(32) }), 'netlify'), { fetch: fake.fetch });
        await expect(drift.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
        await expect(drift.set(SESSION, 'v2', {})).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_CONFIG' });
        expect(fake.rows.get(SESSION)?.value).toBe('v1');
        fake.setRoute('netlify');
        expect(await drift.get(SESSION)).toBe('v1');
    });

    it.each([
        ['key ក្រៅ Palm', () => ['zto-cookie/state', 'v', {}], 'ZTO_PALM_STORE_KEY'],
        ['key មិនមែន string', () => [42, 'v', {}], 'ZTO_PALM_STORE_KEY'],
        ['value មិនមែន string', () => [SESSION, { a: 1 }, {}], 'ZTO_PALM_STORE_VALUE'],
        ['លក្ខខណ្ឌពីរ', () => [SESSION, 'v', { onlyIfNew: true, onlyIfMatch: 'e' }], 'ZTO_PALM_STORE_CONDITIONS'],
        ['onlyIfNew false', () => [SESSION, 'v', { onlyIfNew: false }], 'ZTO_PALM_STORE_CONDITIONS'],
        ['etag ទទេ', () => [SESSION, 'v', { onlyIfMatch: '' }], 'ZTO_PALM_STORE_ETAG'],
        ['etag មិនមែន string', () => [SESSION, 'v', { onlyIfMatch: 7 }], 'ZTO_PALM_STORE_ETAG'],
        ['metadata ជា array', () => [SESSION, 'v', { metadata: [1] }], 'ZTO_PALM_STORE_METADATA'],
        ['metadata null', () => [SESSION, 'v', { metadata: null }], 'ZTO_PALM_STORE_METADATA']
    ])('set បដិសេធមុនហៅបណ្តាញ ៖ %s', async (_name, args, code) => {
        const { fake, store } = make();
        await expect(store.set(...(args() as [string, string, object]))).rejects.toMatchObject({ code });
        expect(fake.calls).toHaveLength(0);
    });

    it('get បដិសេធ key ក្រៅ Palm និង type ក្រៅ text មុនហៅបណ្តាញ', async () => {
        const { fake, store } = make();
        await expect(store.getWithMetadata('zto-cookie/x', { type: 'text' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_KEY' });
        await expect(store.getWithMetadata(SESSION, { type: 'json' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_TYPE' });
        await expect(store.get(SESSION, { type: 'arrayBuffer' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_TYPE' });
        expect(fake.calls).toHaveLength(0);
    });

    it.each([
        ['403 forbidden', () => Response.json({ code: '42501', message: 'forbidden' }, { status: 403 }), 'ZTO_PALM_STORE_REFUSED'],
        ['403 config-differs', () => Response.json({ code: '42501', message: 'zto-palm-store:config-differs' }, { status: 403 }), 'ZTO_PALM_STORE_CONFIG'],
        ['401 config-differs', () => Response.json({ code: '42501', message: 'zto-palm-store:config-differs' }, { status: 401 }), 'ZTO_PALM_STORE_CONFIG'],
        ['403 message ផ្សេងដែលមាន config-differs', () => Response.json({ message: 'x zto-palm-store:config-differs' }, { status: 403 }), 'ZTO_PALM_STORE_REFUSED'],
        ['401 key ខុស', () => new Response('{}', { status: 401 }), 'ZTO_PALM_STORE_REFUSED'],
        ['500', () => new Response('{}', { status: 500 }), 'ZTO_PALM_STORE_HTTP'],
        ['503 Function គ្មានការកំណត់', () => Response.json({ code: 'ZTO_PALM_STORE_FN_UNCONFIGURED' }, { status: 503 }), 'ZTO_PALM_STORE_HTTP'],
        ['404 Function មិនទាន់ deploy', () => new Response('{}', { status: 404 }), 'ZTO_PALM_STORE_HTTP'],
        ['400 key ខុស', () => new Response('{"code":"23514"}', { status: 400 }), 'ZTO_PALM_STORE_HTTP'],
        ['204', () => new Response(null, { status: 204 }), 'ZTO_PALM_STORE_HTTP'],
        ['200 មិនមែន JSON', () => new Response('<html>', { status: 200 }), 'ZTO_PALM_STORE_SHAPE'],
        ['200 v ខុស', () => Response.json({ v: 2, found: false }), 'ZTO_PALM_STORE_SHAPE'],
        ['200 array', () => Response.json([{ v: 1, found: false }]), 'ZTO_PALM_STORE_SHAPE'],
        ['200 null', () => Response.json(null), 'ZTO_PALM_STORE_SHAPE'],
        ['found ខ្វះ', () => Response.json({ v: 1 }), 'ZTO_PALM_STORE_SHAPE'],
        ['found តែគ្មាន etag', () => Response.json({ v: 1, found: true, value: 'x', etag: '', metadata: {} }), 'ZTO_PALM_STORE_SHAPE'],
        ['found value មិនមែន string', () => Response.json({ v: 1, found: true, value: 1, etag: 'e', metadata: {} }), 'ZTO_PALM_STORE_SHAPE'],
        ['found metadata array', () => Response.json({ v: 1, found: true, value: 'x', etag: 'e', metadata: [] }), 'ZTO_PALM_STORE_SHAPE'],
        ['found metadata null', () => Response.json({ v: 1, found: true, value: 'x', etag: 'e', metadata: null }), 'ZTO_PALM_STORE_SHAPE']
    ])('get ៖ ចម្លើយខុស %s ➜ បោះកំហុស មិនដែលប្រែជា «គ្មាន»', async (_name, response, code) => {
        const fake = createFakePalmStore();
        fake.setFault(() => response());
        const { store } = make(fake);
        await expect(store.getWithMetadata(SESSION, { type: 'text' })).rejects.toMatchObject({ code });
    });

    it.each([
        ['modified ខ្វះ', { v: 1 }],
        ['modified true គ្មាន etag', { v: 1, modified: true }],
        ['modified true etag ទទេ', { v: 1, modified: true, etag: '' }],
        ['modified ជា string', { v: 1, modified: 'true', etag: 'e' }]
    ])('set ៖ ចម្លើយខុស %s ➜ SHAPE មិនដែលអះអាងថាសរសេរបាន', async (_name, body) => {
        const fake = createFakePalmStore();
        fake.setFault(() => Response.json(body));
        const { store } = make(fake);
        await expect(store.set(SESSION, 'v', { onlyIfNew: true })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_SHAPE' });
    });

    it('បណ្តាញដាច់ ➜ NETWORK · យឺតពេក ➜ TIMEOUT ហើយបោះបង់សំណើ', async () => {
        const fake = createFakePalmStore();
        fake.setFault(() => { throw new TypeError('fetch failed'); });
        await expect(make(fake).store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_NETWORK' });
        const slow = createFakePalmStore();
        let aborted = false;
        slow.setFault((call) => new Promise((_resolve, reject) => {
            call.init.signal!.addEventListener('abort', () => { aborted = true; reject(new DOMException('aborted', 'AbortError')); });
        }));
        await expect(make(slow, 30).store.set(SESSION, 'v', {})).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_TIMEOUT' });
        expect(aborted).toBe(true);
    });

    it('header មកទាន់ តែ body យឺតពេក ➜ TIMEOUT (មិនរង់ចាំគ្មានកំណត់) · body ខូច ➜ SHAPE', async () => {
        const fake = createFakePalmStore();
        let aborted = false;
        fake.setFault((call) => {
            const response = new Response(new ReadableStream({ start() {} }), { status: 200 });
            call.init.signal!.addEventListener('abort', () => { aborted = true; });
            return response;
        });
        const started = Date.now();
        await expect(make(fake, 40).store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_TIMEOUT' });
        expect(Date.now() - started).toBeLessThan(2000);
        expect(aborted).toBe(true);
        fake.setFault(() => new Response('{"v":1,', { status: 200 }));
        await expect(make(fake).store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_SHAPE' });
    });

    it('មិនអាចបង្កើតពីការកំណត់ខុស', () => {
        expect(() => ps.createPalmStore(ps.palmStoreConfig({}, 'netlify'))).toThrow(expect.objectContaining({ code: 'ZTO_PALM_STORE_UNCONFIGURED' }));
        expect(() => ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv({ SUPABASE_URL: 'http://x.co' }), 'netlify'))).toThrow(expect.objectContaining({ code: 'ZTO_PALM_STORE_UNCONFIGURED' }));
        expect(() => ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv(), 'edge'))).toThrow(expect.objectContaining({ code: 'ZTO_PALM_STORE_UNCONFIGURED' }));
        expect(() => ps.createPalmStore(null)).toThrow(expect.objectContaining({ code: 'ZTO_PALM_STORE_UNCONFIGURED' }));
    });
});

describe('Function zto-palm-store (ផ្លូវ server ទៅ server)', () => {
    const env = { SUPABASE_URL: STORE_URL, ZOE_SECRET_KEY: SERVICE_KEY };
    const okArgs = { p_secret: STORE_SECRET, p_key: SESSION, p_side: 'netlify', p_fingerprint: 'a'.repeat(64) };
    const post = (body: unknown, init: RequestInit = {}) => new Request(FUNCTION_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body), ...init });
    const upstream = () => {
        const seen: { url: string; init: RequestInit }[] = [];
        const fetch = vi.fn(async (url: string, init: RequestInit) => { seen.push({ url, init }); return Response.json({ v: 1, found: false }); });
        return { seen, fetch };
    };

    it('បញ្ជូនទៅ /rest/v1/rpc/<rpc> ដោយ apikey និង Bearer · ឆ្លង status និង body · គ្មាន CORS', async () => {
        const up = upstream();
        const handler = fnMod.createStoreFunctionHandler({ env, fetch: up.fetch });
        const res = await handler(post({ rpc: 'zto_palm_blob_get_v1', args: okArgs }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ v: 1, found: false });
        expect(res.headers.get('access-control-allow-origin')).toBeNull();
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(up.seen[0].url).toBe(REST_PREFIX + 'zto_palm_blob_get_v1');
        expect(up.seen[0].init.redirect).toBe('error');
        const headers = new Headers(up.seen[0].init.headers);
        expect(headers.get('apikey')).toBe(SERVICE_KEY);
        expect(headers.get('authorization')).toBe('Bearer ' + SERVICE_KEY);
        expect(JSON.parse(String(up.seen[0].init.body))).toEqual(okArgs);
        const pass = fnMod.createStoreFunctionHandler({ env, fetch: async () => Response.json({ code: '42501', message: 'forbidden' }, { status: 403 }) });
        const refused = await pass(post({ rpc: 'zto_palm_blob_get_v1', args: okArgs }));
        expect(refused.status).toBe(403);
        expect(await refused.json()).toEqual({ code: '42501', message: 'forbidden' });
    });

    it('⛔ ដូច Edge Function ពិត (`index.ts` ផ្តល់តែ env ជាមុខងារ) ➜ ប្រើ fetch របស់ runtime', async () => {
        const up = upstream();
        vi.stubGlobal('fetch', up.fetch);
        try {
            const res = await fnMod.createStoreFunctionHandler({ env: (name: string) => (env as Record<string, string>)[name] })(post({ rpc: 'zto_palm_blob_get_v1', args: okArgs }));
            expect([res.status, await res.json(), up.seen.map((call) => call.url)]).toEqual([200, { v: 1, found: false }, [REST_PREFIX + 'zto_palm_blob_get_v1']]);
        } finally { vi.unstubAllGlobals(); }
    });

    it('RPC តាមបញ្ជីតែ ៤ · argument ស្មើឈ្មោះ SQL', () => {
        expect(Object.keys(fnMod.RPC_ARGS).sort()).toEqual([...ps.STORE_RPCS].sort());
        expect(fnMod.RPC_ARGS.zto_palm_route_v1).toEqual([]);
    });

    it.each([
        ['method GET', () => new Request(FUNCTION_URL, { method: 'GET' }), 405],
        ['method OPTIONS', () => new Request(FUNCTION_URL, { method: 'OPTIONS' }), 405],
        ['មិនមែន JSON', () => post('nope'), 400],
        ['array', () => post([]), 400],
        ['key បន្ថែម', () => post({ rpc: 'zto_palm_blob_get_v1', args: okArgs, x: 1 }), 400],
        ['rpc មិនស្គាល់', () => post({ rpc: 'admin_set_zto_palm_route', args: { p_route: 'edge', p_expected: 'netlify' } }), 400],
        ['rpc តាម prototype', () => post({ rpc: 'constructor', args: {} }), 400],
        ['argument ខ្វះ', () => post({ rpc: 'zto_palm_blob_get_v1', args: { p_secret: STORE_SECRET, p_key: SESSION } }), 400],
        ['argument បន្ថែម', () => post({ rpc: 'zto_palm_route_v1', args: { p_x: '1' } }), 400],
        ['argument មិនមែន string', () => post({ rpc: 'zto_palm_blob_get_v1', args: { ...okArgs, p_key: 7 } }), 400],
        ['p_etag ជា number', () => post({ rpc: 'zto_palm_blob_set_v1', args: { ...okArgs, p_value: 'v', p_metadata: {}, p_mode: 'any', p_etag: 1 } }), 400],
        ['p_metadata ជា array', () => post({ rpc: 'zto_palm_blob_set_v1', args: { ...okArgs, p_value: 'v', p_metadata: [], p_mode: 'any', p_etag: null } }), 400],
        ['p_key ជា null', () => post({ rpc: 'zto_palm_blob_get_v1', args: { ...okArgs, p_key: null } }), 400],
        ['p_keys មិនមែន array (A707)', () => post({ rpc: 'zto_palm_blob_keys_v1', args: { p_secret: STORE_SECRET, p_side: 'netlify', p_fingerprint: 'f', p_keys: 'palm-sites/a' } }), 400],
        ['p_keys លើស ២០០ (A707)', () => post({ rpc: 'zto_palm_blob_keys_v1', args: { p_secret: STORE_SECRET, p_side: 'netlify', p_fingerprint: 'f', p_keys: Array.from({ length: 201 }, (_, i) => 'palm-sites/k' + i) } }), 400],
        ['p_keys មានធាតុមិនមែន string (A707)', () => post({ rpc: 'zto_palm_blob_keys_v1', args: { p_secret: STORE_SECRET, p_side: 'netlify', p_fingerprint: 'f', p_keys: ['palm-sites/a', 7] } }), 400],
        ['body ធំពេក', () => post({ rpc: 'zto_palm_route_v1', args: {}, pad: 'x'.repeat(300000) }), 413],
        ['UTF-8 ខូច', () => new Request(FUNCTION_URL, { method: 'POST', body: new Uint8Array([0x7b, 0xff, 0x7d]) }), 413]
    ])('បដិសេធ %s មុនបញ្ជូន', async (_name, make, status) => {
        const up = upstream();
        const handler = fnMod.createStoreFunctionHandler({ env, fetch: up.fetch });
        const res = await handler(make());
        expect(res.status).toBe(status);
        expect(up.fetch).not.toHaveBeenCalled();
    });

    it('គ្មាន ZOE_SECRET_KEY ឬ URL ខុស ➜ 503 មិនបញ្ជូន · មិនអាន SUPABASE_SERVICE_ROLE_KEY', async () => {
        for (const bad of [{}, { SUPABASE_URL: STORE_URL }, { SUPABASE_URL: STORE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY }, { SUPABASE_URL: 'http://x.co', ZOE_SECRET_KEY: SERVICE_KEY }, { SUPABASE_URL: STORE_URL, ZOE_SECRET_KEY: 'short' }]) {
            const up = upstream();
            const res = await fnMod.createStoreFunctionHandler({ env: bad, fetch: up.fetch })(post({ rpc: 'zto_palm_route_v1', args: {} }));
            expect(res.status, JSON.stringify(bad)).toBe(503);
            expect(up.fetch).not.toHaveBeenCalled();
        }
    });

    it('ចម្លើយ upstream មិនមែន JSON ➜ 502 · បណ្តាញដាច់ ➜ 502 · យឺត ➜ 504', async () => {
        const call = () => post({ rpc: 'zto_palm_route_v1', args: {} });
        expect((await fnMod.createStoreFunctionHandler({ env, fetch: async () => new Response('<html>', { status: 200 }) })(call())).status).toBe(502);
        expect((await fnMod.createStoreFunctionHandler({ env, fetch: async () => { throw new TypeError('down'); } })(call())).status).toBe(502);
        const slow = fnMod.createStoreFunctionHandler({ env, timeoutMs: 30, fetch: (_url: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))) });
        expect((await slow(call())).status).toBe(504);
    });
});

describe('ការបែងចែក key', () => {
    it('isPalmKey', () => {
        expect(ps.PALM_KEY_PREFIXES).toEqual(['palm-session/', 'palm-sites/', 'palm-sign-v1/']);
        for (const key of [SESSION, SITES, SIGN]) expect(ps.isPalmKey(key)).toBe(true);
        for (const key of ['zto-cookie', 'palm-sessionx/a', 'xpalm-session/a', '', null, undefined, 7]) expect(ps.isPalmKey(key)).toBe(false);
    });

    it('blobsForNetlify ៖ គ្មាន secret និងគ្មាន SUPABASE_URL ➜ ប្រើ Netlify Blobs ដដែល (វត្ថុដដែល)', () => {
        const mem = memoryBlobs();
        expect(ps.blobsForNetlify(mem.blobs, {})).toBe(mem.blobs);
    });

    it('blobsForNetlify ៖ key Palm ទៅ Supabase · key ផ្សេងនៅ Netlify Blobs', async () => {
        const mem = memoryBlobs();
        const fake = createFakePalmStore();
        const routed = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch });
        expect(routed).not.toBe(mem.blobs);
        const store = routed.getStore({ name: 'zto-auth', consistency: 'strong' });
        expect(mem.blobs.getStore).toHaveBeenCalledWith({ name: 'zto-auth', consistency: 'strong' });
        const out = await store.set(SESSION, 'sealed', { onlyIfNew: true, metadata: { at: 5 } });
        expect(out.modified).toBe(true);
        expect(fake.rows.get(SESSION)?.value).toBe('sealed');
        expect(mem.data.has(SESSION)).toBe(false);
        expect(await store.getWithMetadata(SESSION, { type: 'text' })).toEqual({ data: 'sealed', etag: out.etag, metadata: { at: 5 } });
        expect(await store.get(SESSION, { type: 'text' })).toBe('sealed');
        await store.set('cookie-state', 'c');
        expect(mem.data.get('cookie-state')).toBe('c');
        expect(await store.get('cookie-state')).toBe('c');
        expect(await store.getWithMetadata('cookie-state')).toMatchObject({ data: 'c' });
        await store.setJSON('cookie-json', { a: 1 });
        expect(mem.data.get('cookie-json')).toBe('{"a":1}');
        await store.delete('cookie-state');
        expect(mem.data.has('cookie-state')).toBe(false);
        await store.list({ prefix: 'x' });
        expect(mem.store.list).toHaveBeenCalledWith({ prefix: 'x' });
        expect(fake.calls.every((c) => c.kind === 'function' && c.body.args.p_key === SESSION)).toBe(true);
        expect(mem.store.set.mock.calls.some(([key]) => ps.isPalmKey(key))).toBe(false);
    });

    it('blobsForNetlify ៖ វិធីផ្សេងលើ key Palm បដិសេធ មិនធ្លាក់ទៅ Netlify Blobs', async () => {
        const mem = memoryBlobs();
        const fake = createFakePalmStore();
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch }).getStore('zto-auth');
        for (const method of ['delete', 'setJSON', 'getMetadata'] as const) {
            await expect((store[method] as (key: string, v?: unknown) => Promise<unknown>)(SESSION, {})).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_KEY' });
        }
        expect(mem.store.delete).not.toHaveBeenCalled();
        expect(mem.store.setJSON).not.toHaveBeenCalled();
        expect(mem.store.getMetadata).not.toHaveBeenCalled();
        expect(fake.calls).toHaveLength(0);
    });

    it('blobsForNetlify ៖ ការកំណត់ខុស ➜ key Palm បរាជ័យបិទទ្វារ មិនធ្លាក់ទៅ Netlify Blobs · key ផ្សេងនៅដំណើរការ', async () => {
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'old-netlify-session');
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv({ SUPABASE_URL: 'http://insecure.example' })).getStore('zto-auth');
        await expect(store.getWithMetadata(SESSION, { type: 'text' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_UNCONFIGURED' });
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_UNCONFIGURED' });
        await expect(store.set(SESSION, 'x', {})).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_UNCONFIGURED' });
        expect(mem.data.get(SESSION)).toBe('old-netlify-session');
        expect(mem.store.getWithMetadata).not.toHaveBeenCalled();
        await store.set('cookie', 'ok');
        expect(mem.data.get('cookie')).toBe('ok');
    });

    it('palmOnlyBlobs ៖ តែ key Palm · គ្មានការចូល Netlify Blobs', async () => {
        const fake = createFakePalmStore();
        const palm = ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv(), 'netlify'), { fetch: fake.fetch });
        const blobs = ps.palmOnlyBlobs(palm);
        const store = blobs.getStore('zto-auth');
        expect(blobs.getStore({ name: 'other' })).toBe(store);
        expect((await store.set(SITES, 's', {})).modified).toBe(true);
        expect(await store.get(SITES)).toBe('s');
        expect((await store.getWithMetadata(SITES, { type: 'text' }))?.data).toBe('s');
        for (const call of [() => store.get('cookie'), () => store.getWithMetadata('cookie'), () => store.set('cookie', 'x'), () => store.setJSON(SITES, {}),
            () => store.delete(SITES), () => store.getMetadata(SITES), () => store.list()]) {
            await expect(call()).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_KEY' });
        }
        expect(Object.isFrozen(store)).toBe(true);
    });
});

describe('ការផ្លាស់ Login ពី Netlify Blobs ទៅ Supabase (ពេល Netlify ទទួល secret)', () => {
    it('Supabase គ្មាន ➜ អាន Netlify Blobs ➜ ចម្លងដោយ onlyIfNew ➜ ប្រើ row Supabase · Blobs មិនប្រែ', async () => {
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'old-sealed');
        mem.meta.set(SESSION, { at: 7 });
        const fake = createFakePalmStore();
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch }).getStore('zto-auth');
        const got = await store.getWithMetadata(SESSION, { type: 'text', consistency: 'strong' });
        expect(got).toEqual({ data: 'old-sealed', etag: fake.rows.get(SESSION)!.etag, metadata: { at: 7 } });
        expect(got.etag).not.toBe('inner');
        expect(fake.calls.map((c) => c.body.args.p_mode ?? 'get')).toEqual(['get', 'new', 'get']);
        expect(mem.data.get(SESSION)).toBe('old-sealed');
        expect(mem.store.set).not.toHaveBeenCalled();
        expect(await store.get(SESSION)).toBe('old-sealed');
        expect(mem.store.getWithMetadata).toHaveBeenCalledTimes(1);
    });

    it('race ៖ ឧបករណ៍ផ្សេងសរសេរ Supabase ចន្លោះពេលអាន ➜ onlyIfNew មិនជាន់ ➜ ឃើញតម្លៃថ្មីរបស់ Supabase មិនមែនតម្លៃចាស់ពី Blobs', async () => {
        const mem = memoryBlobs();
        mem.data.set(SIGN, 'old-journal');
        const fake = createFakePalmStore();
        const other = ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv(), 'netlify'), { fetch: fake.fetch });
        let raced = false;
        mem.store.getWithMetadata.mockImplementation(async (key: string) => {
            if (!raced) { raced = true; await other.set(SIGN, 'new-journal', { onlyIfNew: true }); }
            return { data: mem.data.get(key), etag: 'inner', metadata: {} };
        });
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch }).getStore('zto-auth');
        const got = await store.getWithMetadata(SIGN, { type: 'text' });
        expect(got.data).toBe('new-journal');
        expect(fake.rows.get(SIGN)?.value).toBe('new-journal');
    });

    it('Blobs គ្មាន ➜ null · Blobs បរាជ័យ ➜ បោះ OLD · Supabase បរាជ័យ ➜ បោះ (មិនធ្លាក់ទៅ Blobs)', async () => {
        const mem = memoryBlobs();
        const fake = createFakePalmStore();
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch }).getStore('zto-auth');
        expect(await store.getWithMetadata(SESSION, { type: 'text' })).toBeNull();
        mem.store.getWithMetadata.mockRejectedValueOnce(new Error('blobs down'));
        await expect(store.getWithMetadata(SESSION, { type: 'text' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_OLD' });
        mem.data.set(SESSION, 'old');
        fake.setFault(() => new Response('{}', { status: 500 }));
        const before = mem.store.getWithMetadata.mock.calls.length;
        await expect(store.getWithMetadata(SESSION, { type: 'text' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_HTTP' });
        expect(mem.store.getWithMetadata.mock.calls.length).toBe(before);
    });

    it('ការសរសេរទៅតែ Supabase · មិនដែលសរសេរ Netlify Blobs', async () => {
        const mem = memoryBlobs();
        const fake = createFakePalmStore();
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch }).getStore('zto-auth');
        await store.set(SESSION, 'fresh', { onlyIfNew: true });
        expect(fake.rows.get(SESSION)?.value).toBe('fresh');
        expect(mem.store.set).not.toHaveBeenCalled();
    });
});

describe('Netlify គ្មាន secret តែមាន SUPABASE_URL ៖ គោរព route', () => {
    const gated = (fake: ReturnType<typeof createFakePalmStore>, now = () => 1_000_000) => {
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'blob-session');
        const store = ps.blobsForNetlify(mem.blobs, { SUPABASE_URL: STORE_URL }, { fetch: fake.fetch, now }).getStore('zto-auth');
        return { mem, store };
    };

    it('route netlify ➜ ប្រើ Netlify Blobs ដូចមុន', async () => {
        const fake = createFakePalmStore();
        const { mem, store } = gated(fake);
        expect(await store.get(SESSION)).toBe('blob-session');
        await store.set(SITES, 's', {});
        expect(mem.data.get(SITES)).toBe('s');
        expect(fake.calls.every((c) => c.kind === 'function' && c.body.rpc === 'zto_palm_route_v1')).toBe(true);
    });

    it('route edge ➜ key Palm បរាជ័យ ROUTED (មិនសរសេរ Blobs ចាស់) · key ផ្សេងដំណើរការ', async () => {
        const fake = createFakePalmStore();
        fake.state.route = 'edge';
        const { mem, store } = gated(fake);
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        await expect(store.set(SESSION, 'x', {})).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        expect(mem.data.get(SESSION)).toBe('blob-session');
        await store.set('cookie', 'ok');
        expect(mem.data.get('cookie')).toBe('ok');
    });

    it('Function មិនទាន់ deploy (404) ឬអាន route មិនបាន ➜ ប្រើ Blobs (ដូចមុនការផ្លាស់)', async () => {
        const absent = createFakePalmStore();
        absent.setFault(() => new Response('{"code":"NOT_FOUND"}', { status: 404 }));
        expect(await gated(absent).store.get(SESSION)).toBe('blob-session');
        const down = createFakePalmStore();
        down.setFault(() => { throw new TypeError('down'); });
        expect(await gated(down).store.get(SESSION)).toBe('blob-session');
    });

    it('route ទុក ៣០ វិនាទី · ការហៅព្រមគ្នាចែករួម · route មិនស្គាល់ទុក ១៥ វិនាទី', async () => {
        const fake = createFakePalmStore();
        let now = 1_000_000;
        const { store } = gated(fake, () => now);
        await Promise.all([store.get(SESSION), store.get(SESSION), store.get(SESSION)]);
        expect(fake.calls).toHaveLength(1);
        fake.state.route = 'edge';
        now += 29_999;
        expect(await store.get(SESSION)).toBe('blob-session');
        expect(fake.calls).toHaveLength(1);
        now += 1;
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        expect(fake.calls).toHaveLength(2);
        const flaky = createFakePalmStore();
        flaky.setFault(() => { throw new TypeError('down'); });
        const second = gated(flaky, () => now).store;
        await second.get(SESSION);
        await second.get(SESSION);
        expect(flaky.calls).toHaveLength(1);
    });
});

describe('probe សោការពារ (ប្តូរទៅ Singapore បានតែពេល Netlify និង Edge ប្រើការកំណត់ដូចគ្នា)', () => {
    const SECRETS = { ZTO_PALM_SESSION_SECRET: 's'.repeat(40), ZTO_PALM_SIGN_KEY: 'k'.repeat(40), ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16',
        ZTO_PROXY_KEY: 'legacy-' + 'l'.repeat(30), ZTO_PROXY_KEYS: 'shop=' + 'x'.repeat(32) + ',other=' + 'y'.repeat(32),
        ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'off', FIREBASE_PROJECT_IDS: 'zoe-a,zoe-b' };
    const fp = (env: Record<string, string> | ((name: string) => string | undefined)) => ps.palmConfigFingerprint(env);

    it('isProbeQuery · isRouteQuery ៖ តែ query តែមួយ =1', () => {
        expect(ps.isProbeQuery({ 'zoe-probe': '1' })).toBe(true);
        expect(ps.isRouteQuery({ 'zoe-route': '1' })).toBe(true);
        for (const q of [null, undefined, {}, { 'zoe-probe': '0' }, { 'zoe-probe': 1 }, { 'zoe-probe': '1', palm: '1' }, { palm: '1' }, { 'ZOE-PROBE': '1' }, 'zoe-probe=1', { 'zoe-route': '1' }]) {
            expect(ps.isProbeQuery(q as any)).toBe(false);
        }
        for (const q of [{ 'zoe-probe': '1' }, { 'zoe-route': '1', palm: '1' }, { 'zoe-route': 'yes' }]) expect(ps.isRouteQuery(q as any)).toBe(false);
    });

    it('fingerprint ៖ បញ្ជី PROBE_NAMES និង tag ចាក់ ➜ ប្តូរ = ជំហាន rollout របស់ម្ចាស់ (ផ្លូវ Singapore ➜ ↩️ មុន merge · ⚡ ក្រោយ deploy · ZTO-PALM.md «ត្រឡប់ក្រោយ»)', () => {
        expect(ps.PROBE_NAMES).toEqual(['ZTO_PALM_SESSION_SECRET', 'ZTO_PALM_SIGN_KEY', 'ZTO_PALM_PASSWORD_KEY', 'ZTO_PROXY_KEY', 'ZTO_PROXY_KEYS',
            'ZTO_DETAIL_IDENTITY', 'ZTO_DETAIL_BRANCH_PATHS', 'FIREBASE_PROJECT_IDS',
            'ZTO_FIELD_BARCODE', 'ZTO_FIELD_SIGNED', 'ZTO_FIELD_PHONE', 'ZTO_FIELD_COD', 'ZTO_FIELD_DOD', 'ZTO_SIGNED_VALUES',
            'ZTO_SITE_EMAIL_PREFIX', 'ZTO_LIST_URL', 'ZTO_LIST_MAX_PAGES', 'ZTO_LIST_PAGE_SIZE', 'ZTO_LIST_SCAN_TYPE', 'ZTO_LIST_SCAN_DESC',
            'ZTO_LIST_SIGNED_SCAN_TYPE', 'ZTO_LIST_SIGNED_SCAN_DESC', 'ZTO_LIST_SEND_SCAN_TYPE', 'ZTO_LIST_RETURN_SCAN_TYPE',
            'ZTO_LIST_PROBLEM_SCAN_TYPE', 'ZTO_LIST_MISPLACED_REASONS', 'ZTO_CACHE_TTL_MS', 'ZTO_NOT_FOUND_CACHE_TTL_MS']);
        const src = readFileSync(join(__dirname, '../../../../ZoeW/netlify/functions/_shared/zto-palm-store.cjs'), 'utf8');
        expect(src.match(/'zoe-zto-palm-probe-v\d+'/g)).toEqual(["'zoe-zto-palm-probe-v3'"]);
        expect(fp(SECRETS)).toBe('1ce47adacbe7a731ea584d98aadae71ca905a4072786f8b8429ab5b83ab4e922');
        expect(fp({ ...SECRETS, SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' })).toBe('bf307adcbfc3d10a609b83b327bb7282d204f31e4583b78c787b3b251d99daad');
        const doc = readFileSync(join(__dirname, '../../../../docs/zoew/ZTO-PALM.md'), 'utf8');
        expect(doc).toMatch(/PR ក្រោយៗដែលប្តូរ `PROBE_NAMES`[^\n]*↩️ មុន merge · ⚡ ក្រោយ deploy/);
    });

    it('fingerprint ៖ ប្រែតាមការកំណត់ Palm នីមួយៗ (២៨) · តម្លៃដើមដដែល · មិនមាន secret ក្នុងលទ្ធផល · មិនរាប់ការកំណត់ឃ្លាំង', () => {
        expect(ps.PROBE_NAMES).toHaveLength(28);
        const base = fp(SECRETS);
        expect(base).toMatch(HEX64);
        for (const name of ps.PROBE_NAMES) {
            expect(fp({ ...SECRETS, [name]: ((SECRETS as any)[name] ?? '') + 'z' }), name).not.toBe(base);
        }
        for (const name of Object.keys(SECRETS)) expect(fp({ ...SECRETS, [name]: '' }), name).not.toBe(base);
        for (const changed of [{ ZTO_PROXY_KEYS: 'other=' + 'y'.repeat(32) + ',shop=' + 'x'.repeat(32) }, { FIREBASE_PROJECT_IDS: 'zoe-b,zoe-a' },
            { ZTO_PALM_SIGN_KEY: SECRETS.ZTO_PALM_SIGN_KEY + ' ' }, { ZTO_PROXY_KEY: ' ' + SECRETS.ZTO_PROXY_KEY }, { ZTO_LIST_PAGE_SIZE: '50' }, { ZTO_FIELD_COD: 'cod2' }]) {
            expect(fp({ ...SECRETS, ...changed }), JSON.stringify(Object.keys(changed))).not.toBe(base);
        }
        expect(fp({ ...SECRETS })).toBe(base);
        const missing = { ...SECRETS } as Record<string, any>;
        delete missing.ZTO_DETAIL_BRANCH_PATHS;
        expect(fp({ ...missing, ZTO_DETAIL_BRANCH_PATHS: '' })).toBe(fp(missing));
        expect(fp({ ...SECRETS, ZTO_PALM_STORE_SECRET: 'q'.repeat(40), ZOE_SECRET_KEY: SERVICE_KEY, ZTO_PALM_STORE_URL: 'https://x.co' })).toBe(base);
        expect(fp((name: string) => (SECRETS as any)[name])).toBe(base);
    });

    it('probePalmStore ៖ Netlify តាម Function · Edge តាម REST · ១០ វិនាទីម្តង · ការហៅព្រមគ្នាចែករួម', async () => {
        ps.resetProbesForTests();
        const fake = createFakePalmStore();
        let now = 1_000_000;
        const opts = { fetch: fake.fetch, now: () => now, blobs: memoryBlobs().blobs };
        const net = ps.palmStoreConfig(palmStoreEnv(SECRETS), 'netlify');
        const edge = ps.palmStoreConfig(edgeStoreEnv(SECRETS), 'edge');
        const [a, b] = await Promise.all([ps.probePalmStore(net, 'netlify', opts), ps.probePalmStore(net, 'netlify', opts)]);
        expect(a).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(b).toEqual(a);
        expect(fake.calls.length).toBe(1);
        expect(fake.calls[0].url).toBe(FUNCTION_URL);
        expect(fake.calls[0].body).toEqual({ rpc: 'zto_palm_probe_v1', args: { p_secret: STORE_SECRET, p_side: 'netlify', p_fingerprint: fp(palmStoreEnv(SECRETS)), p_copied: true } });
        expect(JSON.stringify(fake.calls[0].body)).not.toContain('k'.repeat(40));
        now += 9_999;
        await ps.probePalmStore(net, 'netlify', opts);
        expect(fake.calls.length).toBe(1);
        expect(await ps.probePalmStore(edge, 'edge', opts)).toEqual({ v: 1, side: 'edge', probed: true, copied: true, reason: '' });
        expect(fake.calls.length).toBe(2);
        expect(fake.calls[1].url).toBe(REST_PREFIX + 'zto_palm_probe_v1');
        now += 1;
        await ps.probePalmStore(net, 'netlify', opts);
        expect(fake.calls.length).toBe(3);
        expect(fake.probes.get('netlify')).toBe(fp(palmStoreEnv(SECRETS)));
        expect(fake.probes.get('edge')).toBe(fp(edgeStoreEnv(SECRETS)));
        ps.resetProbesForTests();
    });

    it('probePalmStore ៖ បិទ · ការកំណត់ខុស · ចំហៀងខុស · store បដិសេធ ➜ probed false មិនបោះ', async () => {
        ps.resetProbesForTests();
        const fake = createFakePalmStore();
        const opts = { fetch: fake.fetch };
        expect(await ps.probePalmStore(ps.palmStoreConfig({}, 'netlify'), 'netlify', opts)).toEqual({ v: 1, side: 'netlify', copied: false, probed: false, reason: 'disabled' });
        expect(await ps.probePalmStore(ps.palmStoreConfig({ ZTO_PALM_STORE_SECRET: 'short' }, 'netlify'), 'netlify', opts)).toEqual({ v: 1, side: 'netlify', copied: false, probed: false, reason: 'unconfigured' });
        expect(await ps.probePalmStore(ps.palmStoreConfig(palmStoreEnv(), 'edge'), 'edge', opts)).toEqual({ v: 1, side: 'edge', copied: false, probed: false, reason: 'unconfigured' });
        expect(await ps.probePalmStore(ps.palmStoreConfig(edgeStoreEnv(), 'edge'), 'netlify', opts)).toEqual({ v: 1, side: 'netlify', copied: false, probed: false, reason: 'unconfigured' });
        expect(await ps.probePalmStore(ps.palmStoreConfig(edgeStoreEnv(), 'edge'), 'ohio', opts)).toEqual({ v: 1, side: '', copied: false, probed: false, reason: 'side' });
        expect(fake.calls.length).toBe(0);
        const wrong = edgeStoreEnv({ ZTO_PALM_STORE_SECRET: STORE_SECRET + 'x' });
        expect(await ps.probePalmStore(ps.palmStoreConfig(wrong, 'edge'), 'edge', opts)).toEqual({ v: 1, side: 'edge', copied: false, probed: false, reason: 'refused' });
        ps.resetProbesForTests();
        fake.setFault(() => new Response('{"v":1,"ok":false}', { status: 200 }));
        expect(await ps.probePalmStore(ps.palmStoreConfig(edgeStoreEnv(), 'edge'), 'edge', opts)).toEqual({ v: 1, side: 'edge', copied: false, probed: false, reason: 'shape' });
        ps.resetProbesForTests();
        fake.setFault(() => { throw new Error('down'); });
        expect(await ps.probePalmStore(ps.palmStoreConfig(edgeStoreEnv(), 'edge'), 'edge', opts)).toEqual({ v: 1, side: 'edge', copied: false, probed: false, reason: 'network' });
        ps.resetProbesForTests();
    });

    it('probeHeaders ៖ JSON · no-store · CORS * (គ្មានទិន្នន័យសម្ងាត់)', () => {
        expect(ps.probeHeaders()).toEqual({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    });
});

describe('routeReply (GET ?zoe-route=1)', () => {
    beforeEach(() => ps.resetRouteRepliesForTests());
    it('Edge អាន REST · Netlify អានតាម Function (គ្មាន secret ក៏បាន) · គ្មាន URL ➜ unconfigured', async () => {
        const fake = createFakePalmStore();
        expect(await ps.routeReply(ps.palmStoreConfig(edgeStoreEnv(), 'edge'), { fetch: fake.fetch })).toEqual({ v: 1, route: 'netlify', reason: '', origin: ps.palmStoreConfig(edgeStoreEnv(), 'edge').url });
        expect(fake.calls[0].url).toBe(REST_PREFIX + 'zto_palm_route_v1');
        fake.state.route = 'edge';
        expect(await ps.routeReply(ps.palmStoreConfig({ SUPABASE_URL: STORE_URL }, 'netlify'), { fetch: fake.fetch })).toEqual({ v: 1, route: 'edge', reason: '', origin: new URL(STORE_URL).origin });
        expect(fake.calls[1].body).toEqual({ rpc: 'zto_palm_route_v1', args: {} });
        expect(await ps.routeReply(ps.palmStoreConfig({}, 'netlify'), { fetch: fake.fetch })).toEqual({ v: 1, route: '', reason: 'unconfigured' });
        expect(await ps.routeReply(ps.palmStoreConfig(palmStoreEnv(), 'edge'), { fetch: fake.fetch })).toEqual({ v: 1, route: '', reason: 'unconfigured' });
        expect(fake.calls).toHaveLength(2);
    });

    it('Function មិនទាន់ deploy (404) ➜ absent · ចម្លើយខុស ឬបណ្តាញដាច់ ➜ failed', async () => {
        const net = ps.palmStoreConfig({ SUPABASE_URL: STORE_URL }, 'netlify');
        const edge = ps.palmStoreConfig(edgeStoreEnv(), 'edge');
        const fake = createFakePalmStore();
        fake.setFault(() => new Response('{}', { status: 404 }));
        expect(await ps.routeReply(net, { fetch: fake.fetch })).toEqual({ v: 1, route: '', reason: 'absent' });
        expect(await ps.routeReply(edge, { fetch: fake.fetch })).toEqual({ v: 1, route: '', reason: 'failed' });
        for (const body of [{ v: 1, route: 'ohio' }, { v: 2, route: 'edge' }, null, [{ v: 1, route: 'edge' }]]) {
            ps.resetRouteRepliesForTests();
            fake.setFault(() => Response.json(body));
            expect(await ps.routeReply(net, { fetch: fake.fetch }), JSON.stringify(body)).toEqual({ v: 1, route: '', reason: 'failed' });
        }
        fake.setFault(() => { throw new TypeError('down'); });
        ps.resetRouteRepliesForTests();
        expect(await ps.routeReply(edge, { fetch: fake.fetch })).toEqual({ v: 1, route: '', reason: 'failed' });
    });
});

describe('ការពិនិត្យលើកទី ២ (A706)', () => {
    const OLD_AT = 1_000_000 - 120_001;
    const now = () => 1_000_000;

    it('ចម្លងពី Blobs អានដោយ consistency strong · Blobs បរាជ័យ ➜ បោះ មិនចាត់ទុកថា «គ្មាន» ហើយមិនសរសេរ Supabase', async () => {
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'old');
        const fake = createFakePalmStore();
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch, now }).getStore('zto-auth');
        await store.getWithMetadata(SESSION, { type: 'text' });
        expect(mem.store.getWithMetadata).toHaveBeenCalledWith(SESSION, { type: 'text', consistency: 'strong' });
        const fresh = createFakePalmStore();
        const other = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fresh.fetch, now }).getStore('zto-auth');
        mem.store.getWithMetadata.mockRejectedValueOnce(new Error('blobs down'));
        await expect(other.getWithMetadata(SIGN, { type: 'text' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_OLD' });
        expect(fresh.rows.has(SIGN)).toBe(false);
        expect(fresh.calls.filter((c) => c.body.args?.p_mode)).toHaveLength(0);
    });

    it('កំណត់ត្រា Sign ក្នុង Blobs ដែលសរសេរក្នុង ២ នាទីចុងក្រោយ ➜ មិនចម្លង (SETTLING) · ចាស់ជាង ឬគ្មាន at ➜ ចម្លង · Login ចម្លងភ្លាម', async () => {
        expect(ps.JOURNAL_SETTLE_MS).toBe(120_000);
        const mem = memoryBlobs();
        mem.data.set(SIGN, 'journal');
        mem.meta.set(SIGN, { at: 1_000_000 - 119_999 });
        mem.data.set(SESSION, 'session');
        mem.meta.set(SESSION, { at: 1_000_000 - 1 });
        const fake = createFakePalmStore();
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch, now }).getStore('zto-auth');
        await expect(store.getWithMetadata(SIGN, { type: 'text' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_SETTLING' });
        expect(fake.rows.has(SIGN)).toBe(false);
        expect((await store.getWithMetadata(SESSION, { type: 'text' })).data).toBe('session');
        mem.meta.set(SIGN, { at: OLD_AT });
        expect((await store.getWithMetadata(SIGN, { type: 'text' })).data).toBe('journal');
        const SIGN2 = 'palm-sign-v1/' + 'b'.repeat(64);
        mem.data.set(SIGN2, 'no-at');
        expect((await store.getWithMetadata(SIGN2, { type: 'text' })).data).toBe('no-at');
    });

    it('probe Netlify ចម្លង key Palm ទាំងអស់ពី Blobs មុន (onlyIfNew · strong) ➜ copied · មិនចម្លង key ក្រៅ Palm · មិនជាន់ Supabase', async () => {
        ps.resetProbesForTests();
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'old-session');
        mem.data.set(SITES, 'old-sites');
        mem.data.set(SIGN, 'old-journal');
        mem.meta.set(SIGN, { at: OLD_AT });
        mem.data.set('cookie-token', 'cookie');
        const fake = createFakePalmStore();
        await ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv(), 'netlify'), { fetch: fake.fetch }).set(SITES, 'newer-sites', { onlyIfNew: true });
        const out = await ps.probePalmStore(ps.palmStoreConfig(palmStoreEnv(), 'netlify'), 'netlify', { fetch: fake.fetch, now, blobs: mem.blobs });
        expect(out).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(mem.blobs.getStore.mock.calls).toEqual([[{ name: 'zto-auth', consistency: 'strong' }]]);
        expect(fake.rows.get(SESSION)?.value).toBe('old-session');
        expect(fake.rows.get(SIGN)?.value).toBe('old-journal');
        expect(fake.rows.get(SITES)?.value).toBe('newer-sites');
        expect(fake.rows.has('cookie-token')).toBe(false);
        for (const call of mem.store.getWithMetadata.mock.calls as unknown[][]) expect(call[1]).toEqual({ type: 'text', consistency: 'strong' });
        expect(fake.calls.filter((c) => c.body.args?.p_mode).every((c) => c.body.args.p_mode === 'new')).toBe(true);
        const probe = fake.calls.find((c) => c.body.rpc === 'zto_palm_probe_v1');
        expect(probe?.body.args.p_copied).toBe(true);
        expect(fake.copied.get('netlify')).toBe(true);
        expect(mem.store.set).not.toHaveBeenCalled();
        ps.resetProbesForTests();
    });

    it('probe Netlify ៖ កំណត់ត្រា Sign ថ្មីពេក ឬ list/អាន Blobs បរាជ័យ ➜ copied false (reason copying) · ទុកតែ ២ វិនាទី (មិនទុក ១០ វិនាទី) · Edge copied true ជានិច្ច', async () => {
        ps.resetProbesForTests();
        const mem = memoryBlobs();
        mem.data.set(SIGN, 'young');
        mem.meta.set(SIGN, { at: 1_000_000 - 5 });
        const fake = createFakePalmStore();
        const opts = { fetch: fake.fetch, now, blobs: mem.blobs };
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
        expect(fake.copied.get('netlify')).toBe(false);
        mem.meta.set(SIGN, { at: OLD_AT });
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
        ps.resetProbesForTests();
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        ps.resetProbesForTests();
        mem.store.list.mockRejectedValueOnce(new Error('list down'));
        expect((await ps.probePalmStore(net, 'netlify', opts)).copied).toBe(false);
        ps.resetProbesForTests();
        expect((await ps.probePalmStore(net, 'netlify', { fetch: fake.fetch, now })).copied).toBe(false);
        ps.resetProbesForTests();
        expect(await ps.probePalmStore(ps.palmStoreConfig(edgeStoreEnv(), 'edge'), 'edge', { fetch: fake.fetch, now }))
            .toEqual({ v: 1, side: 'edge', probed: true, copied: true, reason: '' });
        expect(fake.copied.get('edge')).toBe(true);
        ps.resetProbesForTests();
    });

    it('កំណត់ត្រា Sign ក្នុង Blobs ចាស់ជាង ៩០ ថ្ងៃ ➜ មិនចម្លងត្រឡប់ (អាន ឬ probe) ដូចជួរដែល SQL លុប · ៩០ ថ្ងៃ ឬតិចជាង ➜ ចម្លង · at នាពេលអនាគត ➜ SETTLING ដូចមុន · Login និងបញ្ជីសាខាចាស់ ➜ ចម្លងជានិច្ច (A734)', async () => {
        const DAY = 86_400_000;
        const sql = readFileSync(join(__dirname, '../../../../supabase/migrations/20261217090000_zoe_zto_palm_journal_retention.sql'), 'utf8');
        const days = sql.match(/updated_at < now\(\) - interval '(\d+) days'/);
        expect(days).not.toBeNull();
        expect(ps.JOURNAL_RETENTION_MS).toBe(Number(days![1]) * DAY);
        const T = 400 * DAY;
        const at = () => T;
        const SIGN_OLD = 'palm-sign-v1/' + 'c'.repeat(64);
        const SIGN_EDGE = 'palm-sign-v1/' + 'd'.repeat(64);
        const SIGN_FUTURE = 'palm-sign-v1/' + 'e'.repeat(64);
        const mem = memoryBlobs();
        mem.data.set(SIGN_OLD, 'expired');
        mem.meta.set(SIGN_OLD, { at: T - ps.JOURNAL_RETENTION_MS - 1 });
        mem.data.set(SIGN_EDGE, 'edge');
        mem.meta.set(SIGN_EDGE, { at: T - ps.JOURNAL_RETENTION_MS });
        mem.data.set(SIGN_FUTURE, 'future');
        mem.meta.set(SIGN_FUTURE, { at: T + DAY });
        mem.data.set(SESSION, 'old-session');
        mem.meta.set(SESSION, { at: 1 });
        mem.data.set(SITES, 'old-sites');
        mem.meta.set(SITES, { at: 1 });
        const fake = createFakePalmStore();
        const store = ps.blobsForNetlify(mem.blobs, palmStoreEnv(), { fetch: fake.fetch, now: at }).getStore('zto-auth');
        expect(await store.getWithMetadata(SIGN_OLD, { type: 'text' })).toBeNull();
        expect(await store.get(SIGN_OLD)).toBeNull();
        expect(fake.rows.has(SIGN_OLD)).toBe(false);
        expect(fake.calls.filter((c) => c.body.args?.p_mode)).toHaveLength(0);
        expect((await store.getWithMetadata(SIGN_EDGE, { type: 'text' })).data).toBe('edge');
        await expect(store.getWithMetadata(SIGN_FUTURE, { type: 'text' })).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_SETTLING' });
        expect(fake.rows.has(SIGN_FUTURE)).toBe(false);
        expect((await store.getWithMetadata(SESSION, { type: 'text' })).data).toBe('old-session');
        mem.data.delete(SIGN_FUTURE);

        ps.resetProbesForTests();
        const probeFake = createFakePalmStore();
        const out = await ps.probePalmStore(ps.palmStoreConfig(palmStoreEnv(), 'netlify'), 'netlify', { fetch: probeFake.fetch, now: at, blobs: mem.blobs });
        expect(out).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(probeFake.rows.has(SIGN_OLD)).toBe(false);
        expect(probeFake.rows.get(SIGN_EDGE)?.value).toBe('edge');
        expect(probeFake.rows.get(SESSION)?.value).toBe('old-session');
        expect(probeFake.rows.get(SITES)?.value).toBe('old-sites');
        expect(mem.data.get(SIGN_OLD)).toBe('expired');
        expect(mem.store.set).not.toHaveBeenCalled();
        expect(mem.store.delete).not.toHaveBeenCalled();
        ps.resetProbesForTests();
    });

    it('probe ដែលមិនទាន់ copied ឬបរាជ័យ ➜ ចាំ ២ វិនាទី (អ្នកណាក៏ហៅ ?zoe-probe=1 ជាប់ៗមិនបាន) · ក្រោយ ២ វិនាទី probe ម្តងទៀត (A709)', async () => {
        ps.resetProbesForTests();
        expect(ps.PROBE_RETRY_MS).toBe(2000);
        let t = 1_000_000;
        const mem = memoryBlobs();
        mem.data.set(SIGN, 'young');
        mem.meta.set(SIGN, { at: t - 5 });
        const fake = createFakePalmStore();
        const opts = { fetch: fake.fetch, now: () => t, blobs: mem.blobs };
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
        const calls = fake.calls.length;
        const lists = mem.store.list.mock.calls.length;
        t += ps.PROBE_RETRY_MS - 1;
        mem.meta.set(SIGN, { at: OLD_AT });
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
        expect(fake.calls.length).toBe(calls);
        expect(mem.store.list.mock.calls.length).toBe(lists);
        t += 1;
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(fake.calls.length).toBeGreaterThan(calls);
        const edge = ps.palmStoreConfig(edgeStoreEnv(), 'edge');
        fake.setFault(() => { throw new Error('down'); });
        expect((await ps.probePalmStore(edge, 'edge', opts)).reason).toBe('network');
        const failed = fake.calls.length;
        fake.setFault(null);
        t += ps.PROBE_RETRY_MS - 1;
        expect((await ps.probePalmStore(edge, 'edge', opts)).reason).toBe('network');
        expect(fake.calls.length).toBe(failed);
        t += 1;
        expect(await ps.probePalmStore(edge, 'edge', opts)).toEqual({ v: 1, side: 'edge', probed: true, copied: true, reason: '' });
        ps.resetProbesForTests();
    });

    it('probe Netlify ៖ key ដែលមានក្នុង Supabase រួច ➜ មិនអាន Blobs មិនសរសេរម្តងទៀត · សួរ Supabase ម្តង ២០០ key (A707)', async () => {
        ps.resetProbesForTests();
        expect(ps.BACKFILL_KEYS_PER_CALL).toBe(200);
        const mem = memoryBlobs();
        for (let i = 0; i < 300; i++) {
            const key = 'palm-sign-v1/' + i.toString(16).padStart(64, '0');
            mem.data.set(key, 'j' + i);
            mem.meta.set(key, { at: OLD_AT });
        }
        const fake = createFakePalmStore();
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        const opts = { fetch: fake.fetch, now, blobs: mem.blobs };
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(fake.rows.size).toBe(300);
        const keyCalls = fake.calls.filter((c) => c.body.rpc === 'zto_palm_blob_keys_v1');
        expect(keyCalls).toHaveLength(2);
        expect(keyCalls.map((c) => c.body.args.p_keys.length)).toEqual([200, 100]);
        ps.resetProbesForTests();
        fake.calls.length = 0;
        mem.store.getWithMetadata.mockClear();
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(mem.store.getWithMetadata).not.toHaveBeenCalled();
        expect(fake.calls.map((c) => c.body.rpc)).toEqual(['zto_palm_blob_keys_v1', 'zto_palm_blob_keys_v1', 'zto_palm_probe_v1']);
        ps.resetProbesForTests();
    });

    it('probe Netlify ៖ ចម្លងក្នុងពេលកំណត់ ៤ វិនាទី ➜ ហួស ➜ copying · probe បន្ទាប់ចម្លងបន្ត មិនចាប់ផ្តើមពីដើម (A707 · A710 · A711)', async () => {
        ps.resetProbesForTests();
        expect(ps.BACKFILL_BUDGET_MS).toBe(4000);
        expect(ps.BACKFILL_BUDGET_MS + 2 * ps.STORE_TIMEOUT_MS, 'ការចម្លងចុងក្រោយ + probe នៅក្នុង ១០ វិ. របស់ Netlify').toBeLessThanOrEqual(9000);
        const mem = memoryBlobs();
        for (let i = 0; i < 250; i++) {
            const key = 'palm-sign-v1/' + i.toString(16).padStart(64, '0');
            mem.data.set(key, 'j' + i);
            mem.meta.set(key, { at: OLD_AT });
        }
        const fake = createFakePalmStore();
        let clock = 1_000_000;
        fake.setFault((call) => { if (call.body.args?.p_mode) clock += 100; return null; });
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        const opts = { fetch: fake.fetch, now: () => clock, blobs: mem.blobs };
        const first = await ps.probePalmStore(net, 'netlify', opts);
        expect(first).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
        expect(fake.copied.get('netlify')).toBe(false);
        const afterFirst = fake.rows.size;
        expect(afterFirst).toBeGreaterThan(30);
        expect(afterFirst, 'ចម្លងដែលកំពុងរត់ពេលហួសពេលកំណត់ (A711 ៖ ព្រមគ្នា ៦)').toBeLessThanOrEqual(40 + ps.BACKFILL_PARALLEL);
        let runs = 1;
        let out = first;
        while (!out.copied && runs < 10) {
            clock += ps.PROBE_RETRY_MS;
            out = await ps.probePalmStore(net, 'netlify', opts);
            runs++;
        }
        expect(out).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(runs).toBe(6);
        expect(fake.rows.size).toBe(250);
        expect(fake.calls.filter((c) => c.body.args?.p_mode)).toHaveLength(250);
        ps.resetProbesForTests();
    });

    it('probe Netlify ៖ ពិនិត្យពេលកំណត់មុនសួរ key ម្តងៗ ផង (Supabase យឺត ➜ មិនហួសពេល Function · A710)', async () => {
        ps.resetProbesForTests();
        const mem = memoryBlobs();
        for (let i = 0; i < 600; i++) {
            const key = 'palm-sign-v1/' + i.toString(16).padStart(64, '0');
            mem.data.set(key, 'j' + i);
            mem.meta.set(key, { at: OLD_AT });
        }
        const fake = createFakePalmStore();
        let clock = 1_000_000;
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        const opts = { fetch: fake.fetch, now: () => clock, blobs: mem.blobs };
        clock += 60 * 60 * 1000;
        expect((await ps.probePalmStore(net, 'netlify', opts)).copied).toBe(true);
        ps.resetProbesForTests();
        fake.calls.length = 0;
        fake.setFault((call) => { if (call.body.rpc === 'zto_palm_blob_keys_v1') clock += 2500; return null; });
        expect(await ps.probePalmStore(net, 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
        expect(fake.calls.filter((c) => c.body.rpc === 'zto_palm_blob_keys_v1')).toHaveLength(2);
        ps.resetProbesForTests();
    });

    it('ហាងធំ ៥០០០ key ៖ សួរ key យឺត ➜ probe ចាំ key ដែលឃើញរួច មិនចាប់ផ្តើមពីដើម ➜ ចប់ (A711)', async () => {
        ps.resetProbesForTests();
        const mem = memoryBlobs();
        for (let i = 0; i < 5000; i++) {
            const key = 'palm-sign-v1/' + i.toString(16).padStart(64, '0');
            mem.data.set(key, 'j' + i);
            mem.meta.set(key, { at: OLD_AT });
        }
        const fake = createFakePalmStore();
        let clock = 1_000_000;
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        const opts = { fetch: fake.fetch, now: () => clock, blobs: mem.blobs };
        let out = await ps.probePalmStore(net, 'netlify', opts);
        for (let runs = 1; !out.copied && runs < 50; runs++) { clock += ps.PROBE_RETRY_MS; out = await ps.probePalmStore(net, 'netlify', opts); }
        expect(out.copied).toBe(true);
        expect(fake.rows.size).toBe(5000);
        ps.resetProbesForTests();
        fake.calls.length = 0;
        fake.setFault((call) => { if (call.body.rpc === 'zto_palm_blob_keys_v1') clock += 400; return null; });
        out = await ps.probePalmStore(net, 'netlify', opts);
        let runs = 1;
        while (!out.copied && runs < 50) { clock += ps.PROBE_RETRY_MS; out = await ps.probePalmStore(net, 'netlify', opts); runs++; }
        expect(out).toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(runs).toBeLessThanOrEqual(4);
        expect(fake.calls.filter((c) => c.body.rpc === 'zto_palm_blob_keys_v1')).toHaveLength(25);
        expect(fake.calls.filter((c) => c.body.args?.p_mode)).toHaveLength(0);
        ps.resetProbesForTests();
    });

    it('key ដែលឃើញរួចចាំតែ ១០ នាទី ➜ ក្រោយនោះសួរ Supabase ម្តងទៀត ហើយចម្លងអ្វីដែលបាត់ (A711)', async () => {
        ps.resetProbesForTests();
        expect(ps.BACKFILL_SEEN_MS).toBe(10 * 60 * 1000);
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'old-session');
        const fake = createFakePalmStore();
        let clock = 1_000_000;
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        const opts = { fetch: fake.fetch, now: () => clock, blobs: mem.blobs };
        expect((await ps.probePalmStore(net, 'netlify', opts)).copied).toBe(true);
        expect(fake.rows.has(SESSION)).toBe(true);
        fake.rows.delete(SESSION);
        fake.calls.length = 0;
        clock += ps.BACKFILL_SEEN_MS - 1;
        expect((await ps.probePalmStore(net, 'netlify', opts)).copied).toBe(true);
        expect(fake.calls.filter((c) => c.body.rpc === 'zto_palm_blob_keys_v1')).toHaveLength(0);
        clock += ps.PROBE_GAP_MS;
        expect((await ps.probePalmStore(net, 'netlify', opts)).copied).toBe(true);
        expect(fake.calls.filter((c) => c.body.rpc === 'zto_palm_blob_keys_v1')).toHaveLength(1);
        expect(fake.rows.has(SESSION)).toBe(true);
        ps.resetProbesForTests();
    });

    it('Instance ថ្មី ៖ សួរ key និងចម្លងព្រមគ្នា ៦ (មិនមួយៗ) (A711)', async () => {
        ps.resetProbesForTests();
        expect(ps.BACKFILL_PARALLEL).toBe(6);
        const mem = memoryBlobs();
        for (let i = 0; i < 2000; i++) {
            const key = 'palm-sign-v1/' + i.toString(16).padStart(64, '0');
            mem.data.set(key, 'j' + i);
            mem.meta.set(key, { at: OLD_AT });
        }
        const fake = createFakePalmStore();
        const peak = { keys: 0, sets: 0 };
        const live = { keys: 0, sets: 0 };
        const slow = async (input: any, init: any) => {
            const rpc = JSON.parse(String(init?.body || '{}')).rpc;
            const kind = rpc === 'zto_palm_blob_keys_v1' ? 'keys' : rpc === 'zto_palm_blob_set_v1' ? 'sets' : '';
            if (kind) { live[kind]++; peak[kind] = Math.max(peak[kind], live[kind]); }
            try { await new Promise((r) => setTimeout(r, 2)); return await fake.fetch(input, init); } finally { if (kind) live[kind]--; }
        };
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        const out = await ps.probePalmStore(net, 'netlify', { fetch: slow, now, blobs: mem.blobs });
        expect(out.copied).toBe(true);
        expect(fake.rows.size).toBe(2000);
        expect(peak).toEqual({ keys: 6, sets: 6 });
        ps.resetProbesForTests();
    });

    it('Netlify Blobs គាំង (list/អាន មិនឆ្លើយ) ➜ probe ឆ្លើយ copying ក្នុងពេលកំណត់ មិនហួស ១០ វិ. របស់ Netlify (A711)', async () => {
        ps.resetProbesForTests();
        expect(ps.BACKFILL_DEADLINE_MS).toBe(ps.BACKFILL_BUDGET_MS + ps.STORE_TIMEOUT_MS);
        expect(ps.BACKFILL_DEADLINE_MS + ps.STORE_TIMEOUT_MS, 'ការចម្លង + probe នៅក្នុង ១០ វិ. របស់ Netlify').toBeLessThanOrEqual(9000);
        const fake = createFakePalmStore();
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        for (const stuck of ['list', 'read']) {
            const mem = memoryBlobs();
            mem.data.set(SESSION, 'old-session');
            if (stuck === 'list') mem.store.list.mockImplementation(() => new Promise(() => {}));
            else mem.store.getWithMetadata.mockImplementation(() => new Promise(() => {}));
            fake.calls.length = 0;
            const started = Date.now();
            const out = await ps.probePalmStore(net, 'netlify', { fetch: fake.fetch, now, blobs: mem.blobs, backfillDeadlineMs: 40 });
            expect(out, stuck).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
            expect(Date.now() - started, stuck).toBeLessThan(1000);
            expect(fake.calls.map((c) => c.body.rpc).at(-1), stuck).toBe('zto_palm_probe_v1');
            ps.resetProbesForTests();
        }
    }, 5000);

    it('probe Netlify ៖ Supabase ឆ្លើយ key ខុសរូប ➜ copied false (copying) មិនរំលង key (A707)', async () => {
        ps.resetProbesForTests();
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'old-session');
        const fake = createFakePalmStore();
        const net = ps.palmStoreConfig(palmStoreEnv(), 'netlify');
        for (const bad of [{ v: 1 }, { v: 1, keys: 'x' }, { v: 1, keys: [SITES] }, { v: 1, keys: [7] }]) {
            fake.setRestFault((call) => call.url.endsWith('zto_palm_blob_keys_v1') ? new Response(JSON.stringify(bad), { status: 200, headers: { 'Content-Type': 'application/json' } }) : null);
            expect(await ps.probePalmStore(net, 'netlify', { fetch: fake.fetch, now, blobs: mem.blobs })).toEqual({ v: 1, side: 'netlify', probed: true, copied: false, reason: 'copying' });
            expect(fake.rows.has(SESSION)).toBe(false);
            ps.resetProbesForTests();
        }
    });

    it('Netlify គ្មាន secret ៖ ធ្លាប់អាន route = Singapore ហើយក្រោយមក Function ឆ្លើយ 404 ➜ នៅបដិសេធ key Palm (A716)', async () => {
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'blob-session');
        const fake = createFakePalmStore();
        edgeReady(fake);
        let at = 1_000_000;
        const store = ps.blobsForNetlify(mem.blobs, { SUPABASE_URL: STORE_URL }, { fetch: fake.fetch, now: () => at }).getStore('zto-auth');
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        fake.setFault(() => new Response('{"code":"NOT_FOUND"}', { status: 404 }));
        at += 31_000;
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        await expect(store.set(SESSION, 'stale', {})).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        at += 31_000;
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        expect(mem.data.get(SESSION)).toBe('blob-session');
        fake.setFault(null);
        fake.setRoute('netlify');
        at += 31_000;
        expect(await store.get(SESSION)).toBe('blob-session');
        fake.setFault(() => new Response('{"code":"NOT_FOUND"}', { status: 404 }));
        at += 31_000;
        expect(await store.get(SESSION)).toBe('blob-session');
    });

    it('Netlify គ្មាន secret ៖ ធ្លាប់អាន route = Singapore ហើយក្រោយមកអានមិនបាន ➜ នៅបដិសេធ key Palm (A707)', async () => {
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'blob-session');
        const fake = createFakePalmStore();
        edgeReady(fake);
        let at = 1_000_000;
        const store = ps.blobsForNetlify(mem.blobs, { SUPABASE_URL: STORE_URL }, { fetch: fake.fetch, now: () => at }).getStore('zto-auth');
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        fake.setFault(() => new Response('{}', { status: 503 }));
        at += 31_000;
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        at += 5_000;
        await expect(store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_ROUTED' });
        fake.setFault(null);
        fake.setRoute('netlify');
        at += 16_000;
        expect(await store.get(SESSION)).toBe('blob-session');
        fake.setFault(() => new Response('{}', { status: 503 }));
        at += 31_000;
        expect(await store.get(SESSION)).toBe('blob-session');
    });

    it('Netlify គ្មាន secret ៖ អាន route មិនបាន ➜ ទុក «មិនស្គាល់» ១៥ វិនាទី (មិនហៅ Singapore រាល់ការអាន)', async () => {
        expect(ps.ROUTE_UNKNOWN_CACHE_MS).toBe(15_000);
        const mem = memoryBlobs();
        mem.data.set(SESSION, 'blob-session');
        const flaky = createFakePalmStore();
        flaky.setFault(() => new Response('{"code":"ZTO_PALM_STORE_FN_UNCONFIGURED"}', { status: 503 }));
        let at = 1_000_000;
        const store = ps.blobsForNetlify(mem.blobs, { SUPABASE_URL: STORE_URL }, { fetch: flaky.fetch, now: () => at }).getStore('zto-auth');
        expect(await store.get(SESSION)).toBe('blob-session');
        at += 14_999;
        expect(await store.get(SESSION)).toBe('blob-session');
        expect(flaky.calls).toHaveLength(1);
        at += 1;
        await store.get(SESSION);
        expect(flaky.calls).toHaveLength(2);
    });

    it('routeReply ទុកចម្លើយ ៣០ វិនាទី · បរាជ័យទុក ៥ វិនាទី (GET ?zoe-route=1 មិនហៅ Supabase រាល់សំណើ)', async () => {
        ps.resetRouteRepliesForTests();
        const fake = createFakePalmStore();
        let at = 2_000_000;
        const opts = { fetch: fake.fetch, now: () => at };
        const edge = ps.palmStoreConfig(edgeStoreEnv(), 'edge');
        expect(await ps.routeReply(edge, opts)).toEqual({ v: 1, route: 'netlify', reason: '', origin: edge.url });
        fake.state.route = 'edge';
        at += 29_999;
        expect(await ps.routeReply(edge, opts)).toEqual({ v: 1, route: 'netlify', reason: '', origin: edge.url });
        expect(fake.calls).toHaveLength(1);
        at += 1;
        expect(await ps.routeReply(edge, opts)).toEqual({ v: 1, route: 'edge', reason: '', origin: edge.url });
        fake.setFault(() => { throw new TypeError('down'); });
        at += 30_000;
        expect(await ps.routeReply(edge, opts)).toEqual({ v: 1, route: '', reason: 'failed' });
        at += 4_999;
        expect(await ps.routeReply(edge, opts)).toEqual({ v: 1, route: '', reason: 'failed' });
        expect(fake.calls).toHaveLength(3);
        at += 1;
        await ps.routeReply(edge, opts);
        expect(fake.calls).toHaveLength(4);
        ps.resetRouteRepliesForTests();
    });

    it('ពេលវេលា ៖ Function ឈប់បញ្ជូនមុន Netlify ឈប់រង់ចាំ · Netlify ឈប់រង់ចាំមុនកំណត់ត្រា Sign (2500 ms)', () => {
        expect(fnMod.FORWARD_TIMEOUT_MS + 500).toBeLessThanOrEqual(ps.STORE_TIMEOUT_MS);
        expect(ps.STORE_TIMEOUT_MS).toBeLessThan(2500);
    });

    it('fingerprint រាប់ origin SUPABASE_URL (Supabase ផ្ទៀង identity) · / ចុងក្រោយមិនប្រែ · ZTO_PALM_STORE_URL មិនរាប់', () => {
        const base = ps.palmConfigFingerprint({ SUPABASE_URL: 'https://hxcv.supabase.co' });
        expect(ps.palmConfigFingerprint({ SUPABASE_URL: 'https://hxcv.supabase.co/' })).toBe(base);
        expect(ps.palmConfigFingerprint({ SUPABASE_URL: 'https://other.supabase.co' })).not.toBe(base);
        expect(ps.palmConfigFingerprint({})).not.toBe(base);
        expect(ps.palmConfigFingerprint({ SUPABASE_URL: 'https://hxcv.supabase.co', ZTO_PALM_STORE_URL: 'https://x.supabase.co' })).toBe(base);
    });
});
