/**
 * ឃ្លាំង Login និងកំណត់ត្រា Sign ZTO Palm នៅ Supabase (`_shared/zto-palm-store.cjs`) ៖ ការកំណត់ · RPC · CAS · កំហុស · ការបែងចែក key។
 */
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { createFakePalmStore, palmStoreEnv, STORE_KEY, STORE_SECRET, STORE_URL } from './helpers/palm-store-fake';

const req = createRequire(import.meta.url);
const ps = req('../../../../ZoeW/netlify/functions/_shared/zto-palm-store.cjs');

const SESSION = 'palm-session/shop-a/881859';
const SITES = 'palm-sites/shop-a';
const SIGN = 'palm-sign-v1/' + 'a'.repeat(64);

function memoryBlobs() {
    const data = new Map<string, string>();
    const store = {
        get: vi.fn(async (key: string) => data.get(key) ?? null),
        getWithMetadata: vi.fn(async (key: string) => data.has(key) ? { data: data.get(key), etag: 'inner', metadata: {} } : null),
        getMetadata: vi.fn(async () => null),
        set: vi.fn(async (key: string, value: string) => { data.set(key, value); return { modified: true, etag: 'inner' }; }),
        setJSON: vi.fn(async (key: string, value: unknown) => { data.set(key, JSON.stringify(value)); return { modified: true, etag: 'inner' }; }),
        delete: vi.fn(async (key: string) => { data.delete(key); }),
        list: vi.fn(async () => ({ blobs: [] }))
    };
    return { data, store, blobs: { getStore: vi.fn(() => store) } };
}

describe('palmStoreConfig', () => {
    it('បិទ (មិនផ្លាស់) ពេលគ្មាន secret', () => {
        expect(ps.palmStoreConfig({})).toEqual({ enabled: false, ok: false, problem: '' });
        expect(ps.palmStoreConfig({ SUPABASE_URL: STORE_URL, SUPABASE_PUBLISHABLE_KEY: STORE_KEY })).toMatchObject({ enabled: false });
        expect(ps.palmStoreConfig(undefined)).toMatchObject({ enabled: false });
    });
    it('ទទួល secret + URL https origin + key', () => {
        expect(ps.palmStoreConfig(palmStoreEnv())).toEqual({ enabled: true, ok: true, problem: '', url: STORE_URL, apiKey: STORE_KEY, secret: STORE_SECRET });
        expect(ps.palmStoreConfig(palmStoreEnv({ SUPABASE_URL: STORE_URL + '/' })).url).toBe(STORE_URL);
        expect(ps.palmStoreConfig({ ZTO_PALM_STORE_SECRET: STORE_SECRET, ZTO_PALM_STORE_URL: 'https://other.supabase.co', SUPABASE_URL: STORE_URL, SUPABASE_ANON_KEY: STORE_KEY }))
            .toMatchObject({ ok: true, url: 'https://other.supabase.co', apiKey: STORE_KEY });
        expect(ps.palmStoreConfig(palmStoreEnv({ ZTO_PALM_STORE_KEY: 'sb_publishable_' + 'z'.repeat(24) })).apiKey).toBe('sb_publishable_' + 'z'.repeat(24));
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
        [{ SUPABASE_PUBLISHABLE_KEY: 'short' }, 'SUPABASE_PUBLISHABLE_KEY'],
        [{ SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ ' + 'p'.repeat(24) }, 'SUPABASE_PUBLISHABLE_KEY'],
        [{ SUPABASE_PUBLISHABLE_KEY: '' }, 'SUPABASE_PUBLISHABLE_KEY']
    ])('ការកំណត់ខុស %j ➜ បិទទ្វារ (%s)', (patch, problem) => {
        expect(ps.palmStoreConfig(palmStoreEnv(patch))).toEqual({ enabled: true, ok: false, problem });
    });
});

describe('createPalmStore', () => {
    const make = (fake = createFakePalmStore(), timeoutMs?: number) => ({ fake, store: ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv()), { fetch: fake.fetch, timeoutMs }) });

    it('ហៅ RPC តាម POST · apikey ក្នុង header · secret ក្នុង body · មិនតាម redirect · គ្មាន Authorization', async () => {
        const { fake, store } = make();
        await store.getWithMetadata(SESSION, { type: 'text', consistency: 'strong' });
        const call = fake.calls[0];
        expect(call.url).toBe(STORE_URL + '/rest/v1/rpc/zto_palm_blob_get_v1');
        expect(call.init.method).toBe('POST');
        expect(call.init.redirect).toBe('error');
        const headers = new Headers(call.init.headers);
        expect(headers.get('apikey')).toBe(STORE_KEY);
        expect(headers.get('authorization')).toBeNull();
        expect(headers.get('content-type')).toBe('application/json');
        expect(call.body).toEqual({ p_secret: STORE_SECRET, p_key: SESSION });
        expect(call.url).not.toContain(STORE_SECRET);
        expect(call.init.signal).toBeInstanceOf(AbortSignal);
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
        expect(fake.calls.at(-1)!.body).toEqual({ p_secret: STORE_SECRET, p_key: SESSION, p_value: 'v1', p_metadata: { at: 1 }, p_mode: 'new', p_etag: null });
        expect(await store.set(SESSION, 'v2', { onlyIfNew: true })).toEqual({ modified: false });
        expect(await store.getWithMetadata(SESSION, { type: 'text' })).toEqual({ data: 'v1', etag: first.etag, metadata: { at: 1 } });
        expect(await store.set(SESSION, 'v2', { onlyIfMatch: 'wrong-etag' })).toEqual({ modified: false });
        const second = await store.set(SESSION, 'v2', { onlyIfMatch: first.etag, metadata: { at: 2 } });
        expect(second.modified).toBe(true);
        expect(second.etag).not.toBe(first.etag);
        expect(fake.calls.at(-1)!.body).toMatchObject({ p_mode: 'match', p_etag: first.etag });
        expect(await store.set(SESSION, 'v3', { onlyIfMatch: first.etag })).toEqual({ modified: false });
        const third = await store.set(SITES, '{"v":1,"sites":["881859"]}', {});
        expect(third.modified).toBe(true);
        expect(fake.calls.at(-1)!.body).toMatchObject({ p_mode: 'any', p_etag: null, p_metadata: {} });
        expect(await store.get(SESSION)).toBe('v2');
        expect(await store.set(SIGN, 'journal', { onlyIfMatch: 'x' })).toEqual({ modified: false });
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
        ['403 secret ខុស', () => new Response('{"code":"42501"}', { status: 403 }), 'ZTO_PALM_STORE_REFUSED'],
        ['401 key ខុស', () => new Response('{}', { status: 401 }), 'ZTO_PALM_STORE_REFUSED'],
        ['500', () => new Response('{}', { status: 500 }), 'ZTO_PALM_STORE_HTTP'],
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

    it('secret ខុស (ម៉ាស៊ីនមេបដិសេធ) ➜ REFUSED', async () => {
        const fake = createFakePalmStore('another-secret-' + 'x'.repeat(24));
        await expect(make(fake).store.get(SESSION)).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_REFUSED' });
    });

    it('មិនអាចបង្កើតពីការកំណត់ខុស', () => {
        expect(() => ps.createPalmStore(ps.palmStoreConfig({}))).toThrow(expect.objectContaining({ code: 'ZTO_PALM_STORE_UNCONFIGURED' }));
        expect(() => ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv({ SUPABASE_URL: 'http://x.co' })))).toThrow(expect.objectContaining({ code: 'ZTO_PALM_STORE_UNCONFIGURED' }));
        expect(() => ps.createPalmStore(null)).toThrow(expect.objectContaining({ code: 'ZTO_PALM_STORE_UNCONFIGURED' }));
    });
});

describe('ការបែងចែក key', () => {
    it('isPalmKey', () => {
        expect(ps.PALM_KEY_PREFIXES).toEqual(['palm-session/', 'palm-sites/', 'palm-sign-v1/']);
        for (const key of [SESSION, SITES, SIGN]) expect(ps.isPalmKey(key)).toBe(true);
        for (const key of ['zto-cookie', 'palm-sessionx/a', 'xpalm-session/a', '', null, undefined, 7]) expect(ps.isPalmKey(key)).toBe(false);
    });

    it('blobsForNetlify ៖ គ្មាន secret ➜ ប្រើ Netlify Blobs ដដែល (វត្ថុដដែល)', () => {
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
        expect(fake.calls.every((c) => c.body.p_key === SESSION)).toBe(true);
        expect(mem.store.set.mock.calls.some(([key]) => ps.isPalmKey(key))).toBe(false);
        expect(mem.store.getWithMetadata.mock.calls.some(([key]) => ps.isPalmKey(key))).toBe(false);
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
        const palm = ps.createPalmStore(ps.palmStoreConfig(palmStoreEnv()), { fetch: fake.fetch });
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

describe('probe សោការពារ (ប្តូរទៅ Singapore បានតែពេល Netlify និង Edge ប្រើ secret ដូចគ្នា)', () => {
    const SECRETS = { ZTO_PALM_SESSION_SECRET: 's'.repeat(40), ZTO_PALM_SIGN_KEY: 'k'.repeat(40), ZTO_PALM_PASSWORD_KEY: 'zoew-test-aes-16',
        ZTO_PROXY_KEY: 'legacy-' + 'l'.repeat(30), ZTO_PROXY_KEYS: 'shop=' + 'x'.repeat(32) + ',other=' + 'y'.repeat(32),
        ZTO_DETAIL_IDENTITY: 'require', ZTO_DETAIL_BRANCH_PATHS: 'off', FIREBASE_PROJECT_IDS: 'zoe-a,zoe-b' };
    const read = (env: Record<string, string>) => (name: string) => env[name];
    const fp = (env: Record<string, string>) => ps.palmConfigFingerprint(read(env));

    it('isProbeQuery ៖ តែ zoe-probe=1 តែមួយ', () => {
        expect(ps.isProbeQuery({ 'zoe-probe': '1' })).toBe(true);
        for (const q of [null, undefined, {}, { 'zoe-probe': '0' }, { 'zoe-probe': 1 }, { 'zoe-probe': '1', palm: '1' }, { palm: '1' }, { 'ZOE-PROBE': '1' }, 'zoe-probe=1']) {
            expect(ps.isProbeQuery(q as any)).toBe(false);
        }
    });

    it('fingerprint ៖ ប្រែតាម secret នីមួយៗ · តម្លៃដើមដដែល (ដកឃ្លា · អក្សរធំ · លំដាប់ក៏ខុស) · មិនមាន secret ក្នុងលទ្ធផល', () => {
        const base = fp(SECRETS);
        expect(base).toMatch(/^[0-9a-f]{64}$/);
        for (const name of Object.keys(SECRETS)) {
            expect(fp({ ...SECRETS, [name]: (SECRETS as any)[name] + 'z' }), name).not.toBe(base);
            expect(fp({ ...SECRETS, [name]: '' }), name).not.toBe(base);
        }
        for (const changed of [{ ZTO_PROXY_KEYS: 'other=' + 'y'.repeat(32) + ',shop=' + 'x'.repeat(32) }, { FIREBASE_PROJECT_IDS: 'zoe-b,zoe-a' },
            { FIREBASE_PROJECT_IDS: 'ZOE-A,zoe-b' }, { ZTO_DETAIL_IDENTITY: 'REQUIRE' }, { ZTO_PALM_SIGN_KEY: SECRETS.ZTO_PALM_SIGN_KEY + ' ' },
            { ZTO_PROXY_KEY: ' ' + SECRETS.ZTO_PROXY_KEY }, { ZTO_PALM_SESSION_SECRET: SECRETS.ZTO_PALM_SESSION_SECRET + '\n' }]) {
            expect(fp({ ...SECRETS, ...changed }), JSON.stringify(Object.keys(changed))).not.toBe(base);
        }
        expect(fp({ ...SECRETS })).toBe(base);
        const missing = { ...SECRETS } as Record<string, any>;
        delete missing.ZTO_DETAIL_BRANCH_PATHS;
        expect(fp({ ...missing, ZTO_DETAIL_BRANCH_PATHS: '' })).toBe(fp(missing));
        expect(fp({ ...SECRETS, SUPABASE_URL: 'https://other.supabase.co', ZTO_PALM_STORE_SECRET: 'q'.repeat(40), ZTO_LIST_URL: 'x' })).toBe(base);
        expect(fp({ ...SECRETS, ZTO_PROXY_KEYS: 'shop=' + 'X'.repeat(32) + ',other=' + 'y'.repeat(32) })).not.toBe(base);
        expect(fp({ ...SECRETS, ZTO_PROXY_KEY: '', ZTO_PROXY_KEYS: 'default=' + SECRETS.ZTO_PROXY_KEY + ',shop=' + 'x'.repeat(32) + ',other=' + 'y'.repeat(32) })).not.toBe(base);
    });

    it('probePalmStore ៖ ផ្ញើ fingerprint ទៅ RPC · ១០ វិនាទីម្តង · ការហៅព្រមគ្នាចែករួម', async () => {
        ps.resetProbesForTests();
        const fake = createFakePalmStore();
        const env = palmStoreEnv(SECRETS);
        let now = 1_000_000;
        const opts = { fetch: fake.fetch, now: () => now };
        const config = ps.palmStoreConfig(env);
        const [a, b] = await Promise.all([ps.probePalmStore(config, read(env), 'netlify', opts), ps.probePalmStore(config, read(env), 'netlify', opts)]);
        expect(a).toEqual({ v: 1, side: 'netlify', probed: true, reason: '' });
        expect(b).toEqual(a);
        expect(fake.calls.length).toBe(1);
        expect(fake.calls[0].url).toBe(STORE_URL + '/rest/v1/rpc/zto_palm_probe_v1');
        expect(fake.calls[0].body).toEqual({ p_secret: STORE_SECRET, p_side: 'netlify', p_fingerprint: fp(SECRETS) });
        expect(new Headers(fake.calls[0].init.headers).get('apikey')).toBe(STORE_KEY);
        expect(JSON.stringify(fake.calls[0].body)).not.toContain('k'.repeat(40));
        now += 9_999;
        await ps.probePalmStore(config, read(env), 'netlify', opts);
        expect(fake.calls.length).toBe(1);
        await ps.probePalmStore(config, read(env), 'edge', opts);
        expect(fake.calls.length).toBe(2);
        now += 1;
        await ps.probePalmStore(config, read(env), 'netlify', opts);
        expect(fake.calls.length).toBe(3);
        expect([...fake.probes.keys()].sort()).toEqual(['edge', 'netlify']);
        ps.resetProbesForTests();
    });

    it('probePalmStore ៖ បិទ · ការកំណត់ខុស · ចំហៀងខុស · store បដិសេធ ➜ probed false មិនបោះ', async () => {
        ps.resetProbesForTests();
        const fake = createFakePalmStore();
        const opts = { fetch: fake.fetch };
        expect(await ps.probePalmStore(ps.palmStoreConfig({}), read({}), 'netlify', opts)).toEqual({ v: 1, side: 'netlify', probed: false, reason: 'disabled' });
        expect(await ps.probePalmStore(ps.palmStoreConfig({ ZTO_PALM_STORE_SECRET: 'short' }), read({}), 'netlify', opts))
            .toEqual({ v: 1, side: 'netlify', probed: false, reason: 'unconfigured' });
        const env = palmStoreEnv(SECRETS);
        expect(await ps.probePalmStore(ps.palmStoreConfig(env), read(env), 'ohio', opts)).toEqual({ v: 1, side: '', probed: false, reason: 'side' });
        expect(fake.calls.length).toBe(0);
        const wrong = palmStoreEnv({ ...SECRETS, ZTO_PALM_STORE_SECRET: STORE_SECRET + 'x' });
        expect(await ps.probePalmStore(ps.palmStoreConfig(wrong), read(wrong), 'edge', opts)).toEqual({ v: 1, side: 'edge', probed: false, reason: 'refused' });
        ps.resetProbesForTests();
        fake.setFault(() => new Response('{"v":1,"ok":false}', { status: 200 }));
        expect(await ps.probePalmStore(ps.palmStoreConfig(env), read(env), 'edge', opts)).toEqual({ v: 1, side: 'edge', probed: false, reason: 'shape' });
        ps.resetProbesForTests();
        fake.setFault(() => { throw new Error('down'); });
        expect(await ps.probePalmStore(ps.palmStoreConfig(env), read(env), 'edge', opts)).toEqual({ v: 1, side: 'edge', probed: false, reason: 'network' });
        ps.resetProbesForTests();
        await expect(ps.createPalmStore(ps.palmStoreConfig(env), opts).probe('edge', 'A'.repeat(64))).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_PROBE' });
        await expect(ps.createPalmStore(ps.palmStoreConfig(env), opts).probe('ohio', 'a'.repeat(64))).rejects.toMatchObject({ code: 'ZTO_PALM_STORE_PROBE' });
    });

    it('probeHeaders ៖ JSON · no-store · CORS * (គ្មានទិន្នន័យសម្ងាត់)', () => {
        expect(ps.probeHeaders()).toEqual({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    });
});
