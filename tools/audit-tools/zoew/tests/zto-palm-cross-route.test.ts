// @vitest-environment node
/**
 * ZTO Palm ផ្លូវពីរ ៖ Netlify (core ក្នុង Node) និង Singapore (bundle ពិត `supabase/functions/zto-order-detail/zto-palm-edge.js`)
 * ជា server ពីរដាច់ពីគ្នា (memory ដាច់) ដែលចែកឃ្លាំង Supabase តែមួយ (PostgREST ក្លែង ដែល differential test ផ្ទៀងនឹង SQL ពិត)។
 * លំនាំដើមនៃ test នីមួយៗ ៖ probe ពីផ្លូវទាំងពីរ ហើយប្តូរទៅ Singapore (pin = fingerprint Netlify) ដូចក្រោយ rollout។
 * ផ្ទៀង ៖ bundle ស្មើកូដ Netlify · ច្រក HTTP របស់ Edge · Login/ស្កេន/Sign ឆ្លងផ្លូវ · race ពេលប្តូរកុងតាក់ · ឧបករណ៍ពីរ · ចម្លើយ 05 បាត់ · ឃ្លាំងដាច់
 * · pin (config ខុស ➜ 503 មុន ZTO) · Netlify គ្មានសោឃ្លាំងពេលផ្លូវ = edge ➜ 503 · ផ្លាស់ Netlify Blobs ➜ Supabase។
 * ឃ្លាំង SQL ពិតក្រោម race ៖ zto-palm-store.pg.test.ts។
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SERVICE_KEY, STORE_URL, createFakePalmStore, palmStoreEnv } from './helpers/palm-store-fake';
import { memoryBlobs, BUNDLE, CODE, EDGE_URL, KEY, WEB, count, dispatch, edgeServer, loadBundle, login, netlifyBlobKeys, ps, reserve, scans, send, servers,
    setupWorld, signInput, teardownWorld, zto, accounts, fixture, supabaseToken, netlifyServer, core, probeBoth, ageNetlifyBlobs } from './helpers/palm-cross-route';

const require = createRequire(import.meta.url);
let bundle: any;
let store: ReturnType<typeof createFakePalmStore>;

beforeAll(async () => { bundle = await loadBundle(); });

beforeEach(async () => {
    bundle = await loadBundle(true);
    store = createFakePalmStore();
    setupWorld(store.fetch);
    await probeBoth();
    store.setRoute('edge');
    vi.mocked(fetch).mockClear();
    store.calls.length = 0;
    store.restCalls.length = 0;
});

afterEach(() => teardownWorld());

describe('bundle', () => {
    it('bundle ក្នុង repo ស្មើកូដ Netlify (npm --prefix ZoeW run zto:edge)', async () => {
        const { buildZtoEdgeBundle } = await import('../scripts/zto-edge-bundle.mjs');
        expect(await buildZtoEdgeBundle()).toBe(readFileSync(BUNDLE, 'utf8'));
    }, 60000);

    it('bundle គ្មាន comment គ្មាន secret ហើយ require តែ module របស់ Node ដែល Deno មាន', () => {
        const text = readFileSync(BUNDLE, 'utf8');
        expect(text).not.toMatch(/\/\*|^\s*\/\//m);
        expect(text).not.toMatch(/sb_secret_[A-Za-z0-9_-]{6}|service_role|eyJhbGciOi/i);
        const required = [...new Set([...text.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]))].sort();
        expect(required).toEqual(['@netlify/blobs', 'crypto', 'node:crypto', 'node:diagnostics_channel', 'node:perf_hooks']);
    });

    it('index.ts ផ្ទុកតែ Deno.serve ជាមួយ env ពិត', () => {
        const index = readFileSync(require.resolve('../../../../supabase/functions/zto-order-detail/index.ts'), 'utf8');
        expect(index).toBe("import { createEdgeHandler } from './zto-palm-edge.js';\n\nDeno.serve(createEdgeHandler({ env: (name: string) => Deno.env.get(name) }));\n");
    });
});

describe('ច្រក HTTP របស់ Singapore', () => {
    const edge = (init: RequestInit & { query?: string } = {}) => servers.edge(new Request(EDGE_URL + (init.query ?? ''), init));

    it('OPTIONS Palm ៖ 204 · CORS តែ origin ក្នុងបញ្ជី (APK + web) · គ្មាន ZTO ឬឃ្លាំង', async () => {
        for (const origin of ['https://localhost', WEB]) {
            const res = await edge({ method: 'OPTIONS', query: '?palm=1', headers: { Origin: origin, 'Access-Control-Request-Headers': 'x-zoe-proxy-key, x-zoe-palm-token, x-zoe-id-token, x-zoe-query' } });
            expect(res.status).toBe(204);
            expect(res.body).toBeNull();
            expect(res.headers.get('access-control-allow-origin')).toBe(origin);
            expect(res.headers.get('access-control-allow-headers')).toBe('x-zoe-proxy-key, x-zoe-palm-token, x-zoe-id-token, x-zoe-query');
            expect(res.headers.get('access-control-allow-methods')).toBe('GET, POST, OPTIONS');
            expect(res.headers.get('vary')).toBe('Origin');
        }
        for (const origin of ['https://evil.example', 'http://zoew.netlify.app', 'null', '']) {
            const res = await edge({ method: 'OPTIONS', query: '?palm=1', headers: origin ? { Origin: origin } : {} });
            expect(res.headers.has('access-control-allow-origin')).toBe(false);
        }
        const preflight = await edge({ method: 'OPTIONS', query: '?palm=sign', headers: { Origin: WEB, 'Access-Control-Request-Headers': 'x-zoe-proxy-key' } });
        expect(preflight.status).toBe(204);
        const junk = await edge({ method: 'OPTIONS', query: '?palm=1', headers: { Origin: WEB, 'Access-Control-Request-Headers': 'x-a, bad header' } });
        expect(junk.headers.has('access-control-allow-headers')).toBe(false);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('preflight របស់ GET ដែល App ផ្លាស់ query ទៅ X-Zoe-Query (URL គ្មាន query · គ្មាន palm token) ➜ 204 ជាមួយ CORS · សំណើពិតនៅតែត្រូវ Palm', async () => {
        for (const origin of [WEB, 'https://localhost']) {
            const res = await edge({ method: 'OPTIONS', query: '', headers: { Origin: origin, 'Access-Control-Request-Headers': 'x-zoe-proxy-key, X-Zoe-Query' } });
            expect(res.status).toBe(204);
            expect(res.headers.get('access-control-allow-origin')).toBe(origin);
            expect(res.headers.get('access-control-allow-headers')).toBe('x-zoe-proxy-key, X-Zoe-Query');
        }
        const cookie = await edge({ method: 'GET', query: '', headers: { 'X-Zoe-Proxy-Key': KEY, Origin: WEB, 'X-Zoe-Query': 'barcode=KH1' } });
        expect(cookie.status).toBe(404);
        expect(await cookie.json()).toEqual({ code: 'ZTO_EDGE_PALM_ONLY' });
        expect(fetch).not.toHaveBeenCalled();
    });

    it.each(['', '?barcode=KH1', '?list=1', '?status=1', '?restore=1', '?palm=delete', '?diag=1'])('សំណើក្រៅ Palm %j ➜ 404 មិនដល់ Cookie mode ឬ ZTO', async (query) => {
        for (const method of ['GET', 'POST', 'OPTIONS']) {
            const res = await edge({ method, query, headers: { 'X-Zoe-Proxy-Key': KEY, Origin: WEB }, body: method === 'POST' ? '{}' : undefined });
            expect(res.status).toBe(404);
            expect(await res.json()).toEqual({ code: 'ZTO_EDGE_PALM_ONLY' });
        }
        expect(fetch).not.toHaveBeenCalled();
    });

    it('សោ proxy ខុស ៖ 401 មុន ZTO និងមុនឃ្លាំង', async () => {
        const res = await edge({ method: 'POST', query: '?palm=login', headers: { 'X-Zoe-Proxy-Key': 'wrong', Origin: WEB, 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'u', password: 'p', deviceSn: 'zoew-x' }) });
        expect(res.status).toBe(401);
        expect(res.headers.get('access-control-allow-origin')).toBe(WEB);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('ឃ្លាំងមិនទាន់កំណត់ ៖ Sign 503 ZTO_PALM_SIGN_STORE_UNAVAILABLE មិនហៅ ZTO', async () => {
        const { sessionToken } = await login('edge');
        const input = await dispatch('edge', sessionToken);
        const { body } = await reserve('edge', sessionToken, input);
        store.calls.length = 0;
        const before = zto.calls.length;
        const broken: [string, string][] = [['ZTO_PALM_STORE_SECRET', ''], ['ZTO_PALM_STORE_SECRET', 'bad'], ['ZOE_SECRET_KEY', ''], ['ZOE_SECRET_KEY', 'short-key'],
            ['ZOE_SECRET_KEY', 'has space ' + 'k'.repeat(20)], ['SUPABASE_URL', 'http://palmstore.supabase.co'], ['SUPABASE_URL', '']];
        for (const [name, value] of broken) {
            const good = process.env[name]!;
            vi.stubEnv(name, value);
            vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
            const handler = edgeServer();
            const signed = await handler(new Request(EDGE_URL + '?palm=sign', { method: 'POST', headers: { 'X-Zoe-Proxy-Key': KEY, 'X-Zoe-Palm-Token': sessionToken, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
            expect(signed.status, name + '=' + value).toBe(503);
            const signedBody = await signed.json();
            expect(signedBody.success).not.toBe(true);
            expect(signedBody.code, name + '=' + value).toBe('ZTO_PALM_SIGN_STORE_UNAVAILABLE');
            const wrongKey = await handler(new Request(EDGE_URL + '?palm=status', { headers: { 'X-Zoe-Proxy-Key': 'wrong' } }));
            expect(wrongKey.status, 'សោ proxy ពិនិត្យមុនឃ្លាំង ' + name).toBe(401);
            vi.stubEnv(name, good);
        }
        expect(store.calls).toEqual([]);
        expect(zto.calls.slice(before).filter((p) => /saveScanInfo|saveBillPic/.test(p))).toEqual([]);
    });

    it('body ធំជាង 2 MB ឬ UTF-8 ខូច ៖ 413 មិនអាន ZTO', async () => {
        const big = await edge({ method: 'POST', query: '?palm=sign', headers: { 'X-Zoe-Proxy-Key': KEY }, body: 'x'.repeat(2 * 1024 * 1024 + 1) });
        expect(big.status).toBe(413);
        const declared = await edge({ method: 'POST', query: '?palm=sign', headers: { 'X-Zoe-Proxy-Key': KEY, 'Content-Length': String(3 * 1024 * 1024) }, body: '{}' });
        expect(declared.status).toBe(413);
        const broken = await edge({ method: 'POST', query: '?palm=sign', headers: { 'X-Zoe-Proxy-Key': KEY }, body: new Uint8Array([0x7b, 0xff, 0x7d]) });
        expect(broken.status).toBe(413);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('method ក្រៅ GET/POST ៖ 405', async () => {
        for (const method of ['PUT', 'DELETE', 'PATCH']) expect((await edge({ method, query: '?palm=1', headers: { 'X-Zoe-Proxy-Key': KEY } })).status).toBe(405);
    });

    it('X-Zoe-Query ដឹក query ស្កេន (barcode មិននៅក្នុង URL) ដូច APK ទៅ Netlify', async () => {
        const { sessionToken } = await login('edge');
        zto.calls.length = 0;
        const res = await servers.edge(new Request(EDGE_URL, { headers: { 'X-Zoe-Proxy-Key': KEY, 'X-Zoe-Palm-Token': sessionToken, 'X-Zoe-Query': 'palm=1&barcode=' + CODE, Origin: 'https://localhost' } }));
        expect(res.status).toBe(200);
        expect(zto.calls).toEqual(['/zto/basic/v1/billInfoQuery']);
        const tooLong = await servers.edge(new Request(EDGE_URL, { headers: { 'X-Zoe-Proxy-Key': KEY, 'X-Zoe-Query': 'palm=1&barcode=' + 'K'.repeat(2100) } }));
        expect(tooLong.status).toBe(404);
    });

    it('ចម្លើយ Edge ៖ no-store · CORS របស់ Edge ជំនួស CORS របស់ core · header x-nf-* មិនឆ្លងទៅ core', async () => {
        const { sessionToken } = await login('edge');
        const res = await servers.edge(new Request(EDGE_URL + '?palm=status', { headers: { 'X-Zoe-Proxy-Key': KEY, 'X-Zoe-Palm-Token': sessionToken, Origin: WEB, 'x-nf-site-id': 'spoof' } }));
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('access-control-allow-origin')).toBe(WEB);
    });

    it('🩺 Palm លើ Singapore ៖ តំបន់ Function មកពី SB_REGION របស់ Supabase (គ្មាន AWS_REGION) ➜ «Function នៅ ap-southeast-1» (A710)', async () => {
        vi.stubEnv('AWS_REGION', '');
        vi.stubEnv('SB_REGION', 'ap-southeast-1');
        const res = await servers.edge(new Request(EDGE_URL + '?palm=1&diag=1', { headers: { 'X-Zoe-Proxy-Key': KEY, Origin: WEB } }));
        const body = await res.json();
        expect(body).toMatchObject({ provider: 'zto-palm', runtime: { region: 'ap-southeast-1' } });
        vi.stubEnv('SB_REGION', 'bad region');
        const bad = await (await servers.edge(new Request(EDGE_URL + '?palm=1&diag=1', { headers: { 'X-Zoe-Proxy-Key': KEY, Origin: WEB } }))).json();
        expect(bad.runtime).toEqual({ region: null });
        vi.stubEnv('AWS_REGION', 'us-east-2');
        const aws = await (await servers.edge(new Request(EDGE_URL + '?palm=1&diag=1', { headers: { 'X-Zoe-Proxy-Key': KEY, Origin: WEB } }))).json();
        expect(aws.runtime).toEqual({ region: 'us-east-2' });
    });

    it('ឃ្លាំងលើ Singapore ៖ PostgREST ផ្ទាល់ដោយ ZOE_SECRET_KEY តែមួយ (គ្មាន SUPABASE_SERVICE_ROLE_KEY ជំនួស) · key សាធារណៈនៅសម្រាប់អត្តសញ្ញាណតែប៉ុណ្ណោះ', async () => {
        vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
        vi.stubEnv('SUPABASE_PUBLISHABLE_KEYS', JSON.stringify({ default: 'sb_publishable_' + 'p'.repeat(24) }));
        const out = await edgeServer()(new Request(EDGE_URL + '?palm=login', { method: 'POST', headers: { 'X-Zoe-Proxy-Key': KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'first-operator', password: 'test', deviceSn: 'zoew-cross-route' }) }));
        expect(await out.json()).toMatchObject({ success: true, shared: true });
        expect(store.calls.length).toBeGreaterThan(0);
        for (const call of store.calls) {
            expect(call.kind).toBe('rest');
            const headers = new Headers(call.init.headers);
            expect(headers.get('apikey')).toBe(SERVICE_KEY);
            expect(headers.get('authorization')).toBe('Bearer ' + SERVICE_KEY);
            expect(call.body.p_side).toBe('edge');
            expect(call.body.p_fingerprint).toMatch(/^[0-9a-f]{64}$/);
        }
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEYS: '{"x":"sb_publishable_abcdefghij"}' } as any)[n])).toBe('sb_publishable_abcdefghij');
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEYS: 'not json', SUPABASE_ANON_KEY: 'legacy-anon-jwt' } as any)[n])).toBe('legacy-anon-jwt');
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_secret_abcdefghijkl"}' } as any)[n])).toBe('');
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEY: 'own', SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_abcdefghij"}' } as any)[n])).toBe('own');
        vi.stubEnv('ZOE_SECRET_KEY', '');
        vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
        store.calls.length = 0;
        const without = await edgeServer()(new Request(EDGE_URL + '?palm=status', { headers: { 'X-Zoe-Proxy-Key': KEY } }));
        expect(without.status).toBe(503);
        expect(store.calls).toEqual([]);
    });
});

describe('សោការពារ probe ៖ Singapore និង Netlify រាយការណ៍ fingerprint ដូចគ្នាពេល secret ដូចគ្នា', () => {
    it('GET ?zoe-probe=1 លើ Edge ៖ 200 CORS * · fingerprint ស្មើ Netlify · secret ខុសមួយ ➜ ខុស · មិនប៉ះ ZTO', async () => {
        const probeEdge = async (handler: any) => {
            const res = await handler(new Request(EDGE_URL + '?zoe-probe=1', { method: 'GET', headers: { origin: 'https://keygen.example' } }));
            expect(res.status).toBe(200);
            expect(res.headers.get('access-control-allow-origin')).toBe('*');
            expect(res.headers.get('cache-control')).toBe('no-store');
            return res.json();
        };
        ps.resetProbesForTests();
        vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
        expect(await probeEdge(edgeServer())).toEqual({ v: 1, side: 'edge', probed: true, copied: true, reason: '' });
        expect(await ps.probePalmStore(ps.palmStoreConfig(process.env, 'netlify'), 'netlify', { fetch: store.fetch, blobs: memoryBlobs() }))
            .toEqual({ v: 1, side: 'netlify', probed: true, copied: true, reason: '' });
        expect(store.calls.filter((c) => c.body.rpc === 'zto_palm_probe_v1' || c.url.endsWith('zto_palm_probe_v1')).map((c) => c.kind)).toEqual(['rest', 'function']);
        expect(store.probes.get('edge')).toMatch(/^[0-9a-f]{64}$/);
        expect(store.probes.get('edge')).toBe(store.probes.get('netlify'));
        expect(zto.calls).toEqual([]);
        vi.setSystemTime(new Date('2026-12-16T10:00:11Z'));
        const drifted = bundle.createEdgeHandler({ env: (n: string) => n === 'ZTO_PALM_SIGN_KEY' ? 'another-sign-key' : process.env[n], storeFetch: store.fetch });
        expect(await probeEdge(drifted)).toEqual({ v: 1, side: 'edge', probed: true, copied: true, reason: '' });
        expect(store.probes.get('edge')).not.toBe(store.probes.get('netlify'));
        vi.setSystemTime(new Date('2026-12-16T10:00:22Z'));
        vi.stubEnv('ZTO_PALM_STORE_SECRET', '');
        expect(await probeEdge(edgeServer())).toEqual({ v: 1, side: 'edge', probed: false, copied: false, reason: 'disabled' });
        vi.stubEnv('ZTO_PALM_STORE_SECRET', palmStoreEnv().ZTO_PALM_STORE_SECRET);
        vi.stubEnv('ZOE_SECRET_KEY', '');
        expect(await probeEdge(edgeServer())).toEqual({ v: 1, side: 'edge', probed: false, copied: false, reason: 'unconfigured' });
        for (const q of ['zoe-probe=1&palm=1', 'zoe-probe=2']) {
            const res = await edgeServer()(new Request(EDGE_URL + '?' + q, { method: 'GET' }));
            expect(res.headers.get('access-control-allow-origin')).not.toBe('*');
        }
        const post = await edgeServer()(new Request(EDGE_URL + '?zoe-probe=1', { method: 'POST', body: '{}' }));
        expect(post.status).toBe(404);
        vi.useRealTimers();
        ps.resetProbesForTests();
    });

    it('ZOE_ALLOWED_ORIGINS គ្មាន origin App web ➜ probe Singapore មិនត្រៀម (origin) · មិនកត់ probe ➜ ប្តូរទៅ Singapore មិនបាន (A708)', async () => {
        ps.resetProbesForTests();
        const before = store.calls.length;
        const edgeProbe = store.probes.get('edge');
        for (const raw of ['https://localhost', 'https://keygen.example', 'https://zoew.netlify.app/', 'http://zoew.netlify.app', '']) {
            const handler = bundle.createEdgeHandler({ env: (n: string) => n === 'ZOE_ALLOWED_ORIGINS' ? raw : process.env[n], storeFetch: store.fetch });
            const res = await handler(new Request(EDGE_URL + '?zoe-probe=1', { method: 'GET' }));
            expect(res.status, raw).toBe(200);
            expect(await res.json(), raw).toEqual({ v: 1, side: 'edge', probed: false, copied: false, reason: 'origin' });
        }
        expect(store.calls.length).toBe(before);
        expect(store.probes.get('edge')).toBe(edgeProbe);
        const ok = bundle.createEdgeHandler({ env: (n: string) => n === 'ZOE_ALLOWED_ORIGINS' ? 'https://keygen.example, ' + WEB : process.env[n], storeFetch: store.fetch });
        const res = await ok(new Request(EDGE_URL + '?zoe-probe=1', { method: 'GET' }));
        expect(await res.json()).toEqual({ v: 1, side: 'edge', probed: true, copied: true, reason: '' });
        ps.resetProbesForTests();
    });
});

describe('ឆ្លងផ្លូវ ៖ Login ស្កេន និង Sign ចែកឃ្លាំងតែមួយ', () => {
    it.each([['netlify', 'edge'], ['edge', 'netlify']] as const)('Login លើ %s ➜ ស្កេន និង status លើ %s ដោយមិន Login ម្តងទៀត', async (from, to) => {
        const { sessionToken, shared } = await login(from);
        expect(shared).toBe(true);
        expect(netlifyBlobKeys()).toEqual([]);
        expect([...store.rows.keys()].filter((k) => k.startsWith('palm-session/'))).toHaveLength(1);
        const loginsBefore = zto.logins;
        const scan = await send(to, 'palm=1&barcode=' + CODE, undefined, sessionToken);
        expect(scan.status).toBe(200);
        const status = await send(to, 'palm=status', undefined, sessionToken);
        expect(status.body).toMatchObject({ success: true });
        expect(zto.logins).toBe(loginsBefore);
    });

    it('ឧបករណ៍គ្មាន session ផ្ទាល់ខ្លួន ៖ Login ចែករំលែកពីផ្លូវមួយ ប្រើបានលើផ្លូវមួយទៀត (shared)', async () => {
        await login('netlify');
        const status = await send('edge', 'palm=status', undefined, '');
        expect(status.body).toMatchObject({ success: true, shared: true });
    });

    it.each([['netlify', 'edge'], ['edge', 'netlify']] as const)('Sign ចែកចាយលើ %s ហើយទទួល (05) លើ %s ៖ ជោគជ័យ 05 តែម្តង', async (first, second) => {
        const { sessionToken } = await login(first);
        const input = await dispatch(first, sessionToken);
        const { ready, body } = await reserve(second, sessionToken, input);
        expect(ready.code).toBe('ZTO_PALM_SIGN_RESUME_READY');
        const out = await send(second, 'palm=sign', body, sessionToken);
        expect(out.body).toMatchObject({ success: true, stage: 'receipt', ztoClosed: true });
        expect(count('saveBillPic')).toBe(1);
        expect(zto.calls.filter((p) => p.endsWith('saveScanInfo'))).toHaveLength(2);
        const again = await send(first, 'palm=sign', body, sessionToken);
        expect(again.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(2);
    });
});

describe('race ពេលប្តូរកុងតាក់ Singapore ↔ Netlify', () => {
    it('Sign កំពុងរត់លើ Netlify (05 កំពុងផ្ញើ) ហើយ Admin ប្តូរកុងតាក់ទៅ Singapore · App ផ្ញើម្តងទៀតលើ Singapore ៖ គ្មាន 05 ស្ទួន · Netlify សរសេរ journal បានក្រោយប្តូរ (pin ដូចគ្នា)', async () => {
        store.setRoute('netlify');
        const { sessionToken } = await login('netlify');
        const input = await dispatch('netlify', sessionToken);
        const { body } = await reserve('netlify', sessionToken, input);
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let reached!: () => void;
        const atScan = new Promise<void>((resolve) => { reached = resolve; });
        zto.gate = async (path) => { if (path.endsWith('saveScanInfo') && zto.dispatched && !zto.signed) { reached(); await held; } };
        const running = send('netlify', 'palm=sign', body, sessionToken);
        await atScan;
        zto.gate = null;
        store.setRoute('edge');
        expect(store.state).toMatchObject({ route: 'edge' });
        const retry = await send('edge', 'palm=sign', body, sessionToken);
        expect(retry.status).toBe(409);
        expect(retry.body).toMatchObject({ code: 'ZTO_PALM_SIGN_UNCONFIRMED', uncertain: true });
        expect(retry.body.success).toBeUndefined();
        release();
        expect((await running).body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(2);
        const status = await send('edge', 'palm=sign', { ...body, stage: 'receipt-status', photo: undefined, signMan: undefined }, sessionToken);
        expect(status.body).toMatchObject({ success: true, ztoClosed: true, requestId: input.requestId });
        const again = await send('netlify', 'palm=sign', body, sessionToken);
        expect(again.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(2);
        expect(count('saveBillPic')).toBe(1);
    });

    it('ចម្លើយ 05 បាត់លើ Netlify (លទ្ធផលមិនច្បាស់) ➜ ផ្ញើម្តងទៀតលើ Singapore ៖ ផ្ទៀង track មិនផ្ញើ 05 ម្តងទៀត', async () => {
        const { sessionToken } = await login('netlify');
        const input = await dispatch('netlify', sessionToken);
        const { body } = await reserve('netlify', sessionToken, input);
        zto.fail = (path) => path.endsWith('saveScanInfo') && zto.signed ? new Error('lost-ack') : null;
        zto.gate = async (path) => { if (path.endsWith('saveScanInfo') && zto.dispatched) zto.signed = true; };
        const first = await send('netlify', 'palm=sign', body, sessionToken);
        expect(first.body.uncertain).toBe(true);
        zto.fail = null;
        zto.gate = null;
        const recovered = await send('edge', 'palm=sign', body, sessionToken);
        expect(recovered.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(2);
        expect(count('saveBillPic')).toBe(1);
    });

    it('ឧបករណ៍ពីរ Sign កញ្ចប់ដដែលក្នុងពេលតែមួយ ម្នាក់តាម Netlify ម្នាក់តាម Singapore ៖ 05 តែម្តង', async () => {
        const a = (await login('netlify')).sessionToken;
        const b = (await login('edge')).sessionToken;
        const inputA = await dispatch('netlify', a);
        const inputB = { ...signInput(), dispatchProof: undefined as any };
        const dispatchedB = await send('edge', 'palm=sign', inputB, b);
        inputB.dispatchProof = dispatchedB.body.dispatchProof;
        const scansBefore = scans();
        const [ra, rb] = await Promise.all([reserve('netlify', a, inputA), reserve('edge', b, inputB)]);
        const outs = await Promise.all([send('netlify', 'palm=sign', ra.body, a), send('edge', 'palm=sign', rb.body, b)]);
        expect(scans() - scansBefore).toBe(1);
        expect(count('saveBillPic')).toBe(1);
        expect(outs.filter((o) => o.body.success === true && o.body.requestId !== undefined && o.body.ztoClosed === true).length).toBeGreaterThanOrEqual(1);
        const keys = [...store.rows.keys()].filter((k) => k.startsWith('palm-sign-v1/'));
        expect(keys).toHaveLength(1);
    });

    it('ចុចពីរដងលើផ្លូវពីរព្រមគ្នា (requestId ដដែល) ៖ 05 តែម្តង', async () => {
        const { sessionToken } = await login('edge');
        const input = await dispatch('edge', sessionToken);
        const { body } = await reserve('netlify', sessionToken, input);
        const scansBefore = scans();
        const outs = await Promise.all([send('netlify', 'palm=sign', body, sessionToken), send('edge', 'palm=sign', body, sessionToken)]);
        expect(scans() - scansBefore).toBe(1);
        expect(outs.some((o) => o.body.success === true)).toBe(true);
        const settled = await send('edge', 'palm=sign', body, sessionToken);
        expect(settled.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans() - scansBefore).toBe(1);
    });

    it('Login ពីផ្លូវទាំងពីរព្រមគ្នា (ឧបករណ៍ច្រើន សាខាពីរ) ៖ បញ្ជីសាខាមិនបាត់ការសរសេរ ហើយ session ចុងក្រោយអានបានលើផ្លូវទាំងពីរ', async () => {
        const users = ['first-a', 'second-a', 'first-b', 'second-b', 'first-c', 'second-c'];
        const outs = await Promise.all(users.map((user, i) => send(i % 2 ? 'edge' : 'netlify', 'palm=login', { username: user, password: 'test', deviceSn: 'zoew-cross-route' })));
        expect(outs.every((o) => o.status === 200)).toBe(true);
        const sites = store.rows.get('palm-sites/' + [...store.rows.keys()].find((k) => k.startsWith('palm-sites/'))!.slice('palm-sites/'.length));
        expect(JSON.parse(sites!.value).sites.sort()).toEqual(['KH001', 'KH002']);
        expect([...store.rows.keys()].filter((k) => k.startsWith('palm-session/')).sort().map((k) => k.split('/')[2])).toEqual(['KH001', 'KH002']);
        for (const route of ['netlify', 'edge'] as const) {
            for (const o of outs) expect((await send(route, 'palm=status', undefined, o.body.sessionToken)).body).toMatchObject({ success: true });
        }
    });

    it('Refresh token ពីផ្លូវទាំងពីរព្រមគ្នា ៖ ទាំងពីរបាន session ដែលប្រើបាន', async () => {
        const first = await login('netlify');
        const outs = await Promise.all([send('netlify', 'palm=refresh', { refreshToken: first.refreshToken }), send('edge', 'palm=refresh', { refreshToken: first.refreshToken })]);
        for (const out of outs) {
            expect(out.status).toBe(200);
            for (const route of ['netlify', 'edge'] as const) expect((await send(route, 'palm=status', undefined, out.body.sessionToken)).body).toMatchObject({ success: true });
        }
    });

    it('ឃ្លាំង Supabase ដាច់ពេល Sign លើ Singapore ៖ 503 អាចសាកម្តងទៀត ហើយគ្មានរូប/05 ទៅ ZTO', async () => {
        const { sessionToken } = await login('edge');
        const input = await dispatch('edge', sessionToken);
        const { body } = await reserve('edge', sessionToken, input);
        const before = scans();
        store.setFault(() => { throw new TypeError('fetch failed'); });
        const out = await send('edge', 'palm=sign', body, sessionToken);
        expect(out.status).toBe(503);
        expect(out.body).toMatchObject({ code: 'ZTO_PALM_SIGN_STORE_UNAVAILABLE', retryable: true });
        expect(out.body.success).toBeUndefined();
        expect(scans()).toBe(before);
        expect(count('saveBillPic')).toBe(0);
        store.setFault(null);
        const later = await send('edge', 'palm=sign', body, sessionToken);
        expect(later.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(before + 1);
    });
});

describe('អត្តសញ្ញាណហាង Firebase និង Supabase លើផ្លូវទាំងពីរ (ZTO_DETAIL_IDENTITY=require)', () => {
    beforeEach(() => {
        setupWorld(store.fetch, { ZTO_DETAIL_IDENTITY: 'require', FIREBASE_PROJECT_IDS: fixture.TEST_PROJECT, SUPABASE_URL: 'https://palmstore.supabase.co',
            SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_' + 'p'.repeat(24) });
        accounts.set('shop-owner', '12345');
        accounts.set('other-shop', '67890');
    });
    beforeEach(async () => {
        await probeBoth();
        store.setRoute('edge');
    });

    const shops = [
        ['Firebase', () => fixture.tokenForSite('12345'), () => fixture.tokenForSite('67890')],
        ['Supabase', () => supabaseToken('shop-owner'), () => supabaseToken('other-shop')]
    ] as const;

    for (const route of ['netlify', 'edge'] as const) {
        for (const [backend, own, other] of shops) {
            it(backend + ' លើ ' + route + ' ៖ Login · ស្កេន · Sign ជាប់ ហើយសាខាផ្សេង ឬគ្មាន token ត្រូវបដិសេធ មុន ZTO សរសេរ', async () => {
                const id = own();
                const loggedIn = await send(route, 'palm=login', { username: 'first-12345', password: 'test', deviceSn: 'zoew-cross-route' }, '', { 'x-zoe-id-token': id });
                expect(loggedIn.body).toMatchObject({ success: true, shared: true });
                const session = loggedIn.body.sessionToken;
                expect((await send(route, 'palm=1&barcode=' + CODE, undefined, session, { 'x-zoe-id-token': id })).status).toBe(200);
                const before = zto.calls.length;
                const foreign = await send(route, 'palm=sign', signInput(), session, { 'x-zoe-id-token': other() });
                expect(foreign.status).toBe(403);
                expect(foreign.body.code).toBe('ZTO_OTHER_BRANCH');
                const missing = await send(route, 'palm=sign', signInput(), session);
                expect(missing.status).toBeGreaterThanOrEqual(400);
                expect(zto.calls.slice(before).filter((p) => /saveScanInfo|saveBillPic|\/add$/.test(p))).toEqual([]);
                const dispatched = await send(route, 'palm=sign', signInput(), session, { 'x-zoe-id-token': id });
                expect(dispatched.body).toMatchObject({ success: true, stage: 'dispatch' });
            });
        }
    }

    it('token Supabase ពី project ផ្សេង (issuer ខុស) ត្រូវបដិសេធលើ Singapore ដូច Netlify', async () => {
        const { sessionToken } = await login('netlify', 'first-12345').catch(() => ({ sessionToken: '' }));
        for (const route of ['netlify', 'edge'] as const) {
            const out = await send(route, 'palm=sign', signInput(), sessionToken, { 'x-zoe-id-token': supabaseToken('shop-owner', 'https://evil.supabase.co/auth/v1') });
            expect(out.status).toBeGreaterThanOrEqual(400);
        }
        expect(zto.calls.filter((p) => /saveScanInfo|saveBillPic/.test(p))).toEqual([]);
    });
});

describe('session ZTO ផុតកំណត់ពេលផ្លូវទាំងពីររត់ព្រមគ្នា (ស្កេន/Sweep និង Sign)', () => {
    it('token ផុត ➜ ស្កេន 8 ព្រមគ្នាលើផ្លូវទាំងពីរ ៖ Login ZTO ឡើងវិញមិនលើសម្តងក្នុងមួយ server ហើយបន្ទាប់មកប្រើ token ថ្មីតែមួយ', async () => {
        await login('netlify');
        for (const route of ['netlify', 'edge'] as const) expect((await send(route, 'palm=1&barcode=' + CODE)).status).toBe(200);
        zto.issued.forEach((t) => zto.dead.add(t));
        const loginsBefore = zto.logins;
        const outs = await Promise.all(Array.from({ length: 8 }, (_, i) => send(i % 2 ? 'edge' : 'netlify', 'palm=1&barcode=' + CODE)));
        expect(outs.map((o) => o.status)).toEqual(Array(8).fill(200));
        expect(zto.logins - loginsBefore).toBeGreaterThanOrEqual(1);
        expect(zto.logins - loginsBefore).toBeLessThanOrEqual(2);
        const stored = [...store.rows.keys()].filter((k) => k.startsWith('palm-session/'));
        expect(stored).toHaveLength(1);
        zto.used.length = 0;
        const later = await Promise.all(Array.from({ length: 4 }, (_, i) => send(i % 2 ? 'edge' : 'netlify', 'palm=1&barcode=' + CODE)));
        expect(later.every((o) => o.status === 200)).toBe(true);
        expect(zto.used.filter((t) => zto.dead.has(t))).toEqual([]);
    });

    it('Sign លើ Singapore ខណៈស្កេន/Sweep 12 រត់លើ Netlify និង Singapore ៖ 05 តែម្តង ហើយ Sign ជោគជ័យ', async () => {
        const { sessionToken } = await login('edge');
        const input = await dispatch('edge', sessionToken);
        const { body } = await reserve('edge', sessionToken, input);
        const before = scans();
        const [signed, ...reads] = await Promise.all([
            send('edge', 'palm=sign', body, sessionToken),
            ...Array.from({ length: 12 }, (_, i) => send(i % 3 ? 'netlify' : 'edge', 'palm=1&barcode=' + CODE, undefined, i % 2 ? sessionToken : ''))
        ]);
        expect(signed.body).toMatchObject({ success: true, ztoClosed: true });
        expect(reads.every((o) => o.status === 200)).toBe(true);
        expect(scans() - before).toBe(1);
        expect(count('saveBillPic')).toBe(1);
    });
});

describe('សោភ្ជាប់ហាង ឬ secret របស់ server ប្តូរ ខណៈ Sign មួយមិនទាន់ចប់ (A982)', () => {
    const NEXT = 'cross-route-next-key-9876543210';
    const headers = (kind: string): Record<string, string> => ({ 'x-zoe-proxy-key': kind === 'key' ? NEXT : KEY });
    const journal = () => [...store.rows].filter(([key]) => key.startsWith('palm-sign-v1/'));

    async function unfinishedThenRotated(route: 'netlify' | 'edge', kind: string, phase: string) {
        zto.arrived = true;
        const { sessionToken } = await login(route);
        const input = await dispatch(route, sessionToken);
        const { body } = await reserve(route, sessionToken, input);
        if (phase === 'sending') {
            zto.fail = (path) => path.endsWith('saveScanInfo') && zto.dispatched ? new Error('lost') : null;
            expect((await send(route, 'palm=sign', body, sessionToken)).body.uncertain).toBe(true);
            zto.fail = null;
        }
        expect(journal()).toHaveLength(1);
        if (kind === 'key') vi.stubEnv('ZTO_PROXY_KEY', NEXT);
        else vi.stubEnv('ZTO_PALM_SESSION_SECRET', 'cross-route-next-session-secret-at-least-32-chars');
        core.resetCachesForTests();
        ps.resetRouteRepliesForTests();
        servers.netlify = netlifyServer();
        servers.edge = edgeServer();
        await probeBoth();
        store.setRoute('edge');
        const again = await send(route, 'palm=login', { username: 'first-operator', password: 'test', deviceSn: 'zoew-cross-route' }, '', headers(kind));
        expect(again.body.success).toBe(true);
        const next = signInput();
        const binding = { barcode: next.barcode, requestId: next.requestId, photoProtocol: next.photoProtocol, originalSHA256: next.originalSHA256, reservationProtocol: 'original-reservation-v1',
            originalFingerprint: createHash('sha256').update(JSON.stringify([next.barcode, next.requestId, next.signMan, next.photo])).digest('hex') };
        const ask = (stage: string, patch: Record<string, unknown> = {}) => send(route, 'palm=sign', { ...binding, stage, ...patch }, again.body.sessionToken, headers(kind));
        return { ask, input, next };
    }
    const age = (ms: number) => { for (const [, row] of journal()) row.metadata = { ...row.metadata, at: Number(row.metadata.at) - ms }; };

    it.each([['netlify', 'key', 'reserved'], ['netlify', 'secret', 'sending'], ['edge', 'key', 'sending'], ['edge', 'secret', 'reserved']] as const)(
        '%s · ប្តូរ %s · កំណត់ត្រាចាស់ %s ៖ សំណើថ្មីដឹងថាមានសំណើផ្សេង ➜ ចាប់ផ្តើមថ្មីបានតាមផ្លូវការពារដដែល', async (route, kind, phase) => {
            const { ask, input, next } = await unfinishedThenRotated(route, kind, phase);
            const writes = scans() + count('saveBillPic');
            const sealed = journal()[0][1].value;
            const first = await ask('receipt-status');
            expect([first.status, first.body.code, first.body.reason, first.body.requestId]).toEqual([409, 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED', 'different_request', next.requestId]);
            expect(first.body.reservationToken).toBeUndefined();
            const early = await ask('receipt-restart-check', { restartFromRequestId: input.requestId });
            expect(early.body.code).toBe('ZTO_PALM_SIGN_RESTART_WAIT');
            expect(early.body.retryAfterMs).toBeGreaterThan(14 * 60000);
            age(16 * 60000);
            const check = await ask('receipt-restart-check', { restartFromRequestId: input.requestId });
            expect(check.body.code).toBe('ZTO_PALM_SIGN_RESTART_CONFIRM_REQUIRED');
            const refused = await ask('receipt-restart-confirm', { restartFromRequestId: input.requestId, restartToken: check.body.restartToken });
            expect(refused.body.restarted).not.toBe(true);
            expect(journal()[0][1].value).toBe(sealed);
            const started = await ask('receipt-restart-confirm', { restartFromRequestId: input.requestId, restartToken: check.body.restartToken, restartConsent: true });
            expect(started.body).toMatchObject({ code: 'ZTO_PALM_SIGN_RESUME_READY', restarted: true, requestId: next.requestId });
            expect((await ask('receipt-status')).body).toMatchObject({ code: 'ZTO_PALM_SIGN_RESUME_READY', requestId: next.requestId });
            expect(journal()).toHaveLength(1);
            expect(scans() + count('saveBillPic')).toBe(writes);
        });

    it('ZTO បង្ហាញថា Sign រួចហើយ ៖ មិនចាប់ផ្តើមថ្មី ហើយកំណត់ត្រាចាស់មិនប៉ះ', async () => {
        const { ask, input } = await unfinishedThenRotated('edge', 'key', 'sending');
        zto.signed = true;
        age(16 * 60000);
        const sealed = journal()[0][1].value;
        const out = await ask('receipt-restart-check', { restartFromRequestId: input.requestId });
        expect(out.body).toMatchObject({ code: 'ZTO_PALM_SIGN_RESTART_BLOCKED', reason: 'signed' });
        expect(out.body.restartToken).toBeUndefined();
        expect(journal()[0][1].value).toBe(sealed);
    });
});

describe('race ពេលដាក់ ZTO_PALM_STORE_SECRET លើ Netlify ជាលើកដំបូង (Netlify Blobs ➜ ឃ្លាំង Supabase ទទេ · កុងតាក់នៅ Netlify)', () => {
    async function signOnPlainNetlify(lostAck: boolean) {
        store.setRoute('netlify');
        vi.stubEnv('ZTO_PALM_STORE_SECRET', '');
        servers.netlify = netlifyServer();
        const { sessionToken } = await login('netlify');
        const input = await dispatch('netlify', sessionToken);
        const { body } = await reserve('netlify', sessionToken, input);
        expect(netlifyBlobKeys().some((k) => k.startsWith('palm-sign-v1/'))).toBe(true);
        expect([...store.rows.keys()]).toEqual([]);
        if (lostAck) {
            zto.fail = (path) => path.endsWith('saveScanInfo') && zto.signed ? new Error('lost-ack') : null;
            zto.gate = async (path) => { if (path.endsWith('saveScanInfo') && zto.dispatched) zto.signed = true; };
            const first = await send('netlify', 'palm=sign', body, sessionToken);
            expect(first.body.uncertain).toBe(true);
            expect(zto.signed).toBe(true);
            zto.fail = null;
            zto.gate = null;
        }
        vi.stubEnv('ZTO_PALM_STORE_SECRET', palmStoreEnv().ZTO_PALM_STORE_SECRET);
        core.resetCachesForTests();
        servers.netlify = netlifyServer();
        servers.edge = edgeServer();
        return { input, body, sessionToken };
    }

    it('05 ផ្ញើរួចតែចម្លើយបាត់ ➜ ដាក់សោឃ្លាំងលើ Netlify ➜ ក្នុង ២ នាទីដំបូង journal ក្នុង Blobs មិនចម្លង (503 គ្មាន 05) ➜ ក្រោយ ២ នាទី Netlify ចម្លង session/journal (onlyIfNew) ➜ សាកម្តងទៀតដោយ reservation ចាស់ ៖ ផ្ទៀង track មិនផ្ញើ 05/រូបម្តងទៀត · Singapore ឃើញ journal ដដែល', async () => {
        const { body, sessionToken } = await signOnPlainNetlify(true);
        const before = scans();
        const pics = count('saveBillPic');
        const status = { ...body, stage: 'receipt-status', photo: undefined, signMan: undefined };
        const early = await send('netlify', 'palm=sign', status, sessionToken);
        expect(early.status).toBe(503);
        expect(early.body.code).toBe('ZTO_PALM_SIGN_STORE_UNAVAILABLE');
        expect([...store.rows.keys()].some((k) => k.startsWith('palm-sign-v1/'))).toBe(false);
        expect(scans()).toBe(before);
        ageNetlifyBlobs(120_001);
        const retry = await send('netlify', 'palm=sign', status, sessionToken);
        expect(retry.body).toMatchObject({ success: true, ztoClosed: true });
        expect([...store.rows.keys()].some((k) => k.startsWith('palm-sign-v1/'))).toBe(true);
        expect([...store.rows.keys()].some((k) => k.startsWith('palm-session/'))).toBe(true);
        const onEdge = await send('edge', 'palm=sign', body, sessionToken);
        expect(onEdge.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(before);
        expect(count('saveBillPic')).toBe(pics);
        expect(netlifyBlobKeys().filter((k) => k.startsWith('palm-')).length).toBeGreaterThan(0);
    });

    it('កក់រួចតែមិនទាន់ផ្ញើ ➜ ដាក់សោឃ្លាំងលើ Netlify ➜ Netlify ចម្លង journal ហើយ reservation ចាស់ផ្ញើ 05 តែម្តង · ឧបករណ៍ទីពីរលើ Singapore ឃើញថាបិទហើយ', async () => {
        const { body, sessionToken } = await signOnPlainNetlify(false);
        ageNetlifyBlobs(120_001);
        const before = scans();
        const pics = count('saveBillPic');
        const out = await send('netlify', 'palm=sign', body, sessionToken);
        expect(out.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans() - before).toBe(1);
        expect(count('saveBillPic') - pics).toBe(1);
        const again = await send('edge', 'palm=sign', body, sessionToken);
        expect(again.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans() - before).toBe(1);
    });

    it.each([true, false])('Singapore មិនចម្លងពី Netlify Blobs (lost ack = %s) ៖ journal ដែល Netlify មិនទាន់ប៉ះ ➜ MANUAL_REVIEW · គ្មាន 05/រូប (ហេតុនេះ rollout រង់ចាំ lease មុនប្តូរ)', async (lostAck) => {
        const { input, body } = await signOnPlainNetlify(lostAck);
        const stale = await send('edge', 'palm=sign', body, '');
        expect(stale.body).toMatchObject({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' });
        const { sessionToken } = await login('edge');
        const before = scans();
        const pics = count('saveBillPic');
        const retry = await send('edge', 'palm=sign', body, sessionToken);
        expect(retry.body).toMatchObject({ code: 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED', manualReview: true, reason: 'missing_journal' });
        const fresh = await reserve('edge', sessionToken, input);
        if (lostAck) {
            expect(fresh.ready.code).toBe('ZTO_PALM_SIGN_PHOTO_BIND_REQUIRED');
            expect(fresh.ready.reservationToken).toBeUndefined();
        } else {
            expect(fresh.ready.code).toBe('ZTO_PALM_SIGN_RESUME_READY');
            const needsDispatch = await send('edge', 'palm=sign', fresh.body, sessionToken);
            expect(needsDispatch.body).toEqual({ code: 'ZTO_PALM_DISPATCH_REQUIRED', barcode: CODE });
        }
        expect(scans()).toBe(before);
        expect(count('saveBillPic')).toBe(pics);
    });

    it('probe Netlify ចម្លង Login · សាខា · journal ទាំងអស់ពី Blobs មុនប្តូរ ➜ ផ្លូវ Singapore មិនបាច់ Login ឡើងវិញ (ទូរស័ព្ទមិនបានបើកក្នុងចន្លោះ) · journal ដដែល (05 តែម្តង)', async () => {
        const { body, sessionToken } = await signOnPlainNetlify(true);
        const early = await probeBoth();
        expect(early.netlify).toMatchObject({ probed: true, copied: false, reason: 'copying' });
        expect(() => store.setRoute('edge')).toThrow('fake: netlify not copied');
        ageNetlifyBlobs(120_001);
        const probes = await probeBoth();
        expect(probes.netlify).toMatchObject({ probed: true, copied: true });
        for (const prefix of ['palm-session/', 'palm-sites/', 'palm-sign-v1/']) expect([...store.rows.keys()].some((k) => k.startsWith(prefix)), prefix).toBe(true);
        store.setRoute('edge');
        const before = scans();
        expect((await send('edge', 'palm=status', undefined, '')).body).toMatchObject({ success: true });
        const status = { ...body, stage: 'receipt-status', photo: undefined, signMan: undefined };
        expect((await send('edge', 'palm=sign', status, sessionToken)).body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(before);
        expect(zto.logins).toBe(1);
    });

    it('ឧបករណ៍ពីរអាន key ដដែលព្រមគ្នាពេលចម្លង ៖ onlyIfNew មិនសរសេរជាន់ · ទាំងពីរបានតម្លៃដូចគ្នា', async () => {
        const { sessionToken } = await signOnPlainNetlify(false);
        const reads = await Promise.all(Array.from({ length: 6 }, () => send('netlify', 'palm=status', undefined, sessionToken)));
        expect(reads.every((o) => o.body.success === true)).toBe(true);
        const writes = store.restCalls.filter((c) => c.url.endsWith('zto_palm_blob_set_v1'));
        expect(writes.length).toBeGreaterThan(0);
        expect(writes.every((c) => c.body.p_mode === 'new')).toBe(true);
        expect([...store.rows.keys()].filter((k) => k.startsWith('palm-session/'))).toHaveLength(1);
    });
});

describe('pin និងកុងតាក់ ៖ ឃ្លាំងបដិសេធមុន ZTO សរសេរ', () => {
    it('ផ្លូវ = edge ហើយ Netlify គ្មានសោឃ្លាំង ៖ Sign 503 (មិនប្រើ Netlify Blobs ចាស់) · គ្មាន 05/រូប', async () => {
        const { sessionToken } = await login('edge');
        const input = await dispatch('edge', sessionToken);
        const { body } = await reserve('edge', sessionToken, input);
        vi.stubEnv('ZTO_PALM_STORE_SECRET', '');
        core.resetCachesForTests();
        servers.netlify = netlifyServer();
        const before = zto.calls.length;
        const out = await send('netlify', 'palm=sign', body, sessionToken);
        expect(out.status).toBe(503);
        expect(out.body.code).toBe('ZTO_PALM_SIGN_STORE_UNAVAILABLE');
        expect(store.calls.some((c) => c.kind === 'function' && c.body.rpc === 'zto_palm_route_v1')).toBe(true);
        expect(store.calls.some((c) => c.kind === 'function' && c.body.rpc !== 'zto_palm_route_v1' && c.body.rpc !== 'zto_palm_probe_v1')).toBe(false);
        expect(zto.calls.slice(before).filter((p) => /saveScanInfo|saveBillPic/.test(p))).toEqual([]);
        expect(netlifyBlobKeys().filter((k) => k.startsWith('palm-'))).toEqual([]);
        store.setRoute('netlify');
        core.resetCachesForTests();
        servers.netlify = netlifyServer();
        expect((await send('netlify', 'palm=status', undefined, '')).status).toBeLessThan(500);
    });

    it.each(['netlify', 'edge'] as const)('ផ្លូវ = edge ហើយ config របស់ %s ខុសពី pin (secret ZTO ផ្សេង) ៖ 503 config · គ្មាន 05/រូប · ផ្លូវមួយទៀតនៅដំណើរការ', async (side) => {
        const { sessionToken } = await login('edge');
        const input = await dispatch('edge', sessionToken);
        const { body } = await reserve('edge', sessionToken, input);
        if (side === 'netlify') {
            vi.stubEnv('ZTO_LIST_PAGE_SIZE', '77');
            core.resetCachesForTests();
            servers.netlify = netlifyServer();
        } else {
            servers.edge = bundle.createEdgeHandler({ env: (n: string) => n === 'ZTO_LIST_PAGE_SIZE' ? '77' : process.env[n] });
        }
        const before = zto.calls.length;
        const out = await send(side, 'palm=sign', body, sessionToken);
        expect(out.status).toBe(503);
        expect(out.body.code).toBe('ZTO_PALM_SIGN_STORE_UNAVAILABLE');
        expect(zto.calls.slice(before).filter((p) => /saveScanInfo|saveBillPic/.test(p))).toEqual([]);
        const other = side === 'netlify' ? 'edge' : 'netlify';
        if (side === 'netlify') vi.stubEnv('ZTO_LIST_PAGE_SIZE', '');
        const ok = await send(other, 'palm=sign', body, sessionToken);
        expect(ok.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(2);
    });

    it('ឃ្លាំងថ្មីមិនទាន់ធ្លាប់ប្តូរ (គ្មាន pin) ៖ Singapore មិនប្រើឃ្លាំង (Login shared false · Sign មិនជោគជ័យ) តែ probe ដំណើរការ · Netlify ធ្វើការធម្មតា', async () => {
        const fresh = createFakePalmStore();
        setupWorld(fresh.fetch);
        await loadBundle(true).then((b) => { bundle = b; servers.edge = edgeServer(); });
        const edgeLogin = await send('edge', 'palm=login', { username: 'first-operator', password: 'test', deviceSn: 'zoew-cross-route' });
        expect(edgeLogin.body).toMatchObject({ success: true, shared: false });
        expect(fresh.rows.size).toBe(0);
        expect((await send('edge', 'palm=status', undefined, '')).body.success).not.toBe(true);
        const { sessionToken } = await login('netlify');
        expect(sessionToken).toBeTruthy();
        const probes = await probeBoth();
        expect(probes).toMatchObject({ netlify: { probed: true }, edge: { probed: true } });
        expect(fresh.probes.get('edge')).toBe(fresh.probes.get('netlify'));
        fresh.setRoute('edge');
        expect((await send('edge', 'palm=status', undefined, sessionToken)).body).toMatchObject({ success: true });
    });

    it('ប្តូរត្រឡប់ទៅ Netlify ៖ pin នៅដដែល · Sign ដែលកំពុងរត់លើ Singapore បញ្ចប់បាន ហើយ Netlify ផ្ទៀង journal ដដែល (05 តែម្តង)', async () => {
        const { sessionToken } = await login('edge');
        const input = await dispatch('edge', sessionToken);
        const { body } = await reserve('edge', sessionToken, input);
        let release!: () => void;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let reached!: () => void;
        const atScan = new Promise<void>((resolve) => { reached = resolve; });
        zto.gate = async (path) => { if (path.endsWith('saveScanInfo') && zto.dispatched && !zto.signed) { reached(); await held; } };
        const running = send('edge', 'palm=sign', body, sessionToken);
        await atScan;
        zto.gate = null;
        store.setRoute('netlify');
        expect(store.state.pinned).toMatch(/^[0-9a-f]{64}$/);
        const retry = await send('netlify', 'palm=sign', body, sessionToken);
        expect(retry.status).toBe(409);
        expect(retry.body).toMatchObject({ code: 'ZTO_PALM_SIGN_UNCONFIRMED', uncertain: true });
        expect(retry.body.success).toBeUndefined();
        release();
        expect((await running).body).toMatchObject({ success: true, ztoClosed: true });
        const settled = await send('netlify', 'palm=sign', { ...body, stage: 'receipt-status', photo: undefined, signMan: undefined }, sessionToken);
        expect(settled.body).toMatchObject({ success: true, ztoClosed: true, requestId: input.requestId });
        const onEdge = await send('edge', 'palm=sign', body, sessionToken);
        expect(onEdge.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans()).toBe(2);
        expect(count('saveBillPic')).toBe(1);
    });
});

describe('ឃ្លាំងអានមិនបាន ៖ មិនប្រាប់ថា Login ZTO បាត់ (A706)', () => {
    it.each(['netlify', 'edge'] as const)('%s ៖ អាន Login រួម ឬបញ្ជីសាខាមិនបាន (memory ទទេ) ➜ 503 ZTO_PALM_STORE_UNAVAILABLE retryable មិនមែន 401 palm:no-session · Login ពិតបាត់ ➜ 401 ដដែល', async (route) => {
        await login('edge');
        for (const prefix of ['palm-session/', 'palm-sites/']) {
            core.resetCachesForTests();
            await loadBundle(true);
            servers.netlify = netlifyServer();
            servers.edge = edgeServer();
            store.setFault((c) => (c.body?.args?.p_key ?? c.body?.p_key ?? '').startsWith(prefix) ? new Response('{}', { status: 500 }) : null);
            store.setRestFault((c) => String(c.body?.p_key ?? '').startsWith(prefix) ? new Response('{}', { status: 500 }) : null);
            const before = zto.calls.length;
            const out = await send(route, 'palm=1&barcode=' + CODE, undefined, '');
            expect(out.status, prefix).toBe(503);
            expect(out.body, prefix).toMatchObject({ code: 'ZTO_PALM_STORE_UNAVAILABLE', provider: 'zto-palm', reason: 'palm:store', retryable: true });
            const sign = await send(route, 'palm=sign', { ...signInput(), stage: 'receipt-status', reservationProtocol: 'original-reservation-v1' }, '');
            expect(sign.status, prefix).toBe(503);
            expect(zto.calls.length).toBe(before);
            store.setFault(null);
            store.setRestFault(null);
        }
        for (const key of [...store.rows.keys()].filter((k) => k.startsWith('palm-session/'))) store.rows.delete(key);
        core.resetCachesForTests();
        await loadBundle(true);
        servers.netlify = netlifyServer();
        servers.edge = edgeServer();
        expect((await send(route, 'palm=1&barcode=' + CODE, undefined, '')).body).toMatchObject({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' });
    });
});

describe('បញ្ជីសាខាទទេក្នុង memory ហើយអានឃ្លាំងមិនបាន ៖ មិនប្រាប់ថា Login ZTO បាត់ (A708)', () => {
    it.each([['netlify', 'edge'], ['edge', 'netlify']] as const)('%s ចាំបញ្ជីទទេ · Login លើ %s · ក្រោយ ៦០ វិ. អានបញ្ជីមិនបាន ➜ 503 ZTO_PALM_STORE_UNAVAILABLE មិនមែន 401 palm:no-session', async (route, other) => {
        core.resetCachesForTests();
        await loadBundle(true);
        servers.netlify = netlifyServer();
        servers.edge = edgeServer();
        vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
        try {
            const empty = await send(route, 'palm=1&barcode=' + CODE, undefined, '');
            expect(empty.body).toMatchObject({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' });
            await login(other);
            vi.setSystemTime(new Date('2026-12-16T10:01:01Z'));
            store.setFault((c) => String(c.body?.args?.p_key ?? c.body?.p_key ?? '').startsWith('palm-sites/') ? new Response('{}', { status: 500 }) : null);
            store.setRestFault((c) => String(c.body?.p_key ?? '').startsWith('palm-sites/') ? new Response('{}', { status: 500 }) : null);
            const before = zto.calls.length;
            const out = await send(route, 'palm=1&barcode=' + CODE, undefined, '');
            expect(out.status).toBe(503);
            expect(out.body).toMatchObject({ code: 'ZTO_PALM_STORE_UNAVAILABLE', provider: 'zto-palm', reason: 'palm:store', retryable: true });
            expect(zto.calls.length).toBe(before);
            store.setFault(null);
            store.setRestFault(null);
            expect((await send(route, 'palm=1&barcode=' + CODE, undefined, '')).body.code).not.toBe('ZTO_AUTH_EXPIRED');
        } finally {
            store.setFault(null);
            store.setRestFault(null);
            vi.useRealTimers();
        }
    });
});

describe('សំណួរពិសេស និង query ជាន់គ្នា ៖ Netlify និង Singapore ឆ្លើយដូចគ្នា', () => {
    it('GET ?zoe-route=1 លើ Singapore ៖ ប្រាប់កុងតាក់ពី Supabase · CORS * · no-store · មិនត្រូវការ key · មិនប៉ះ ZTO · លាយ palm ➜ មិនមែនសំណួរផ្លូវ', async () => {
        for (const want of ['edge', 'netlify', 'edge'] as const) {
            store.setRoute(want);
            await loadBundle(true);
            servers.edge = edgeServer();
            const out = await send('edge', 'zoe-route=1', undefined, '', { 'x-zoe-proxy-key': '' });
            expect(out.status, want).toBe(200);
            expect(out.body).toEqual({ v: 1, route: want, reason: '', origin: STORE_URL });
            expect(out.headers.get('access-control-allow-origin')).toBe('*');
            expect(out.headers.get('cache-control')).toBe('no-store');
        }
        expect(store.calls.every((call) => call.body?.rpc === undefined && /zto_palm_route_v1$/.test(call.url))).toBe(true);
        expect(zto.calls).toEqual([]);
        for (const query of ['zoe-route=1&palm=1', 'zoe-route=yes', 'ZOE-ROUTE=1']) {
            const out = await send('edge', query, undefined, '', { 'x-zoe-proxy-key': '' });
            expect(out.body?.route, query).toBeUndefined();
        }
        expect(zto.calls).toEqual([]);
    });

    it.each(['palm=delete&palm=status', 'palm=status&palm=status', 'palm=status&palm=delete', 'palm=sign&palm=delete', 'palm=status&barcode=KH1&barcode=KH2'])(
        'Singapore បដិសេធ query ដែលមាន key ជាន់ %s (App ផ្ញើ palm ជាន់ទៅ Netlify) ➜ 404 · គ្មាន ZTO · គ្មានឃ្លាំង', async (query) => {
        const session = (await login('netlify')).sessionToken;
        const before = zto.calls.length;
        store.calls.length = 0;
        store.restCalls.length = 0;
        for (const method of ['GET', 'OPTIONS']) {
            const res = await servers.edge(new Request(EDGE_URL + '?' + query, { method, headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-palm-token': session, origin: WEB } }));
            expect(res.status, method).toBe(404);
            expect(await res.json()).toEqual({ code: 'ZTO_EDGE_PALM_ONLY' });
        }
        const preflight = await servers.edge(new Request(EDGE_URL + '?' + query, { method: 'OPTIONS', headers: { origin: WEB, 'access-control-request-method': 'GET', 'access-control-request-headers': 'x-zoe-query, x-zoe-proxy-key' } }));
        expect(preflight.status, 'preflight X-Zoe-Query').toBe(404);
        expect(zto.calls.length).toBe(before);
        expect(store.restCalls).toHaveLength(0);
    });

    it.each(['palm=diag&palm=1&diag=1', 'palm=x&palm=1&barcode=KH1', 'palm=1&barcode=KH1&barcode=KH2', 'palm=1&palm=1'])(
        'X-Zoe-Query មាន key ជាន់ %s ➜ Singapore 404 មិនដល់ Cookie mode ឬ diag (Edge និង core មិនអាន key ជាន់ខុសគ្នា)', async (header) => {
        vi.stubEnv('ZTO_COOKIE', 'cookie=1');
        servers.edge = edgeServer();
        vi.mocked(fetch).mockClear();
        const res = await servers.edge(new Request(EDGE_URL, { method: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-query': header, origin: WEB } }));
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({ code: 'ZTO_EDGE_PALM_ONLY' });
        expect(fetch).not.toHaveBeenCalled();
    });

    it('X-Zoe-Query តែមួយ ៖ Edge ផ្តល់ query ដែលខ្លួនអានទៅ core ហើយដក header ចេញ (core មិនអានម្តងទៀត)', async () => {
        const session = (await login('edge')).sessionToken;
        const res = await servers.edge(new Request(EDGE_URL, { method: 'GET', headers: { 'x-zoe-proxy-key': KEY, 'x-zoe-query': 'palm=status', 'x-zoe-palm-token': session, origin: WEB } }));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ success: true });
    });
});
