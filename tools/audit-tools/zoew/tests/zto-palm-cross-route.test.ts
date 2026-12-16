// @vitest-environment node
/**
 * ZTO Palm ផ្លូវពីរ ៖ Netlify (core ក្នុង Node) និង Singapore (bundle ពិត `supabase/functions/zto-order-detail/zto-palm-edge.js`)
 * ជា server ពីរដាច់ពីគ្នា (memory ដាច់) ដែលចែកឃ្លាំង Supabase តែមួយ (PostgREST ក្លែង ដែល differential test ផ្ទៀងនឹង SQL ពិត)។
 * ផ្ទៀង ៖ bundle ស្មើកូដ Netlify · ច្រក HTTP របស់ Edge · Login/ស្កេន/Sign ឆ្លងផ្លូវ · race ពេលប្តូរកុងតាក់ · ឧបករណ៍ពីរ · ចម្លើយ 05 បាត់ · ឃ្លាំងដាច់។
 * ឃ្លាំង SQL ពិតក្រោម race ៖ zto-palm-store.pg.test.ts។
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakePalmStore, palmStoreEnv } from './helpers/palm-store-fake';
import { BUNDLE, CODE, EDGE_URL, KEY, WEB, count, dispatch, edgeServer, loadBundle, login, netlifyBlobKeys, ps, reserve, scans, send, servers,
    setupWorld, signInput, teardownWorld, zto, accounts, fixture, supabaseToken, netlifyServer, core } from './helpers/palm-cross-route';

const require = createRequire(import.meta.url);
let bundle: any;
let store: ReturnType<typeof createFakePalmStore>;

beforeAll(async () => { bundle = await loadBundle(); });

beforeEach(async () => {
    bundle = await loadBundle(true);
    store = createFakePalmStore();
    setupWorld(store.fetch);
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

    it('ឃ្លាំងមិនទាន់កំណត់ ៖ 503 ZTO_PALM_STORE_UNCONFIGURED មិនហៅ ZTO', async () => {
        vi.stubEnv('ZTO_PALM_STORE_SECRET', '');
        const res = await edgeServer()(new Request(EDGE_URL + '?palm=login', { method: 'POST', headers: { 'X-Zoe-Proxy-Key': KEY }, body: '{}' }));
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ code: 'ZTO_PALM_STORE_UNCONFIGURED' });
        vi.stubEnv('ZTO_PALM_STORE_SECRET', 'bad');
        expect((await edgeServer()(new Request(EDGE_URL + '?palm=1', { headers: { 'X-Zoe-Proxy-Key': KEY } }))).status).toBe(503);
        expect(fetch).not.toHaveBeenCalled();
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

    it('Supabase មិនឲ្យដាក់ secret SUPABASE_* ៖ key សម្រាប់ឃ្លាំង និងអត្តសញ្ញាណយកពី SUPABASE_PUBLISHABLE_KEYS', async () => {
        vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', '');
        vi.stubEnv('SUPABASE_PUBLISHABLE_KEYS', JSON.stringify({ default: 'sb_publishable_' + 'p'.repeat(24) }));
        const out = await edgeServer()(new Request(EDGE_URL + '?palm=login', { method: 'POST', headers: { 'X-Zoe-Proxy-Key': KEY, 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'first-operator', password: 'test', deviceSn: 'zoew-cross-route' }) }));
        expect(await out.json()).toMatchObject({ success: true, shared: true });
        const storeCall = store.calls.at(-1)!;
        expect(new Headers(storeCall.init.headers).get('apikey')).toBe('sb_publishable_' + 'p'.repeat(24));
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEYS: '{"x":"sb_publishable_abcdefghij"}' } as any)[n])).toBe('sb_publishable_abcdefghij');
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEYS: 'not json', SUPABASE_ANON_KEY: 'legacy-anon-jwt' } as any)[n])).toBe('legacy-anon-jwt');
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_secret_abcdefghijkl"}' } as any)[n])).toBe('');
        expect(ps.edgePublishableKey((n: string) => ({ SUPABASE_PUBLISHABLE_KEY: 'own', SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_abcdefghij"}' } as any)[n])).toBe('own');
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
        expect(await probeEdge(edgeServer())).toEqual({ v: 1, side: 'edge', probed: true, reason: '' });
        expect(await ps.probePalmStore(ps.palmStoreConfig(process.env), (n: string) => process.env[n], 'netlify', { fetch: store.fetch }))
            .toEqual({ v: 1, side: 'netlify', probed: true, reason: '' });
        expect(store.probes.get('edge')).toMatch(/^[0-9a-f]{64}$/);
        expect(store.probes.get('edge')).toBe(store.probes.get('netlify'));
        expect(zto.calls).toEqual([]);
        vi.setSystemTime(new Date('2026-12-16T10:00:11Z'));
        const drifted = bundle.createEdgeHandler({ env: (n: string) => n === 'ZTO_PALM_SIGN_KEY' ? 'another-sign-key' : process.env[n], storeFetch: store.fetch });
        expect(await probeEdge(drifted)).toEqual({ v: 1, side: 'edge', probed: true, reason: '' });
        expect(store.probes.get('edge')).not.toBe(store.probes.get('netlify'));
        vi.setSystemTime(new Date('2026-12-16T10:00:22Z'));
        vi.stubEnv('ZTO_PALM_STORE_SECRET', '');
        expect(await probeEdge(edgeServer())).toEqual({ v: 1, side: 'edge', probed: false, reason: 'disabled' });
        for (const q of ['zoe-probe=1&palm=1', 'zoe-probe=2']) {
            const res = await edgeServer()(new Request(EDGE_URL + '?' + q, { method: 'GET' }));
            expect(res.headers.get('access-control-allow-origin')).not.toBe('*');
        }
        const post = await edgeServer()(new Request(EDGE_URL + '?zoe-probe=1', { method: 'POST', body: '{}' }));
        expect(post.status).toBe(404);
        vi.useRealTimers();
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
    it('Sign កំពុងរត់លើ Netlify (05 កំពុងផ្ញើ) ហើយ App ប្តូរទៅ Singapore ផ្ញើម្តងទៀត ៖ គ្មាន 05 ស្ទួន', async () => {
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
        const retry = await send('edge', 'palm=sign', body, sessionToken);
        expect(retry.body.success).not.toBe(true);
        expect(retry.body.uncertain === true || retry.status === 409 || retry.status === 503).toBe(true);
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
        expect(out.body.success).not.toBe(true);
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

describe('race ពេលដាក់ ZTO_PALM_STORE_SECRET លើ Netlify ជាលើកដំបូង (Netlify Blobs ➜ ឃ្លាំង Supabase ទទេ)', () => {
    async function signOnPlainNetlify(lostAck: boolean) {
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
        return { input, body };
    }

    it.each(['netlify', 'edge'] as const)('05 ផ្ញើរួចតែចម្លើយបាត់ ➜ ប្តូរឃ្លាំង ➜ សាកម្តងទៀតលើ %s ដោយ reservation ចាស់ ៖ មិនផ្ញើ 05 ម្តងទៀត', async (route) => {
        const { input, body } = await signOnPlainNetlify(true);
        const stale = await send(route, 'palm=sign', body, '');
        expect(stale.body).toMatchObject({ code: 'ZTO_AUTH_EXPIRED', reason: 'palm:no-session' });
        const { sessionToken } = await login(route);
        const before = scans();
        const pics = count('saveBillPic');
        const retry = await send(route, 'palm=sign', body, sessionToken);
        expect(retry.body).toMatchObject({ code: 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED', manualReview: true, reason: 'missing_journal' });
        const fresh = await reserve(route, sessionToken, input);
        expect(fresh.ready.code).toBe('ZTO_PALM_SIGN_PHOTO_BIND_REQUIRED');
        expect(fresh.ready.reservationToken).toBeUndefined();
        const forced = await send(route, 'palm=sign', { ...fresh.body, reservationToken: body.reservationToken, reservationOwner: body.reservationOwner }, sessionToken);
        expect(forced.body.success === true ? forced.body.ztoClosed : true).toBe(true);
        expect(scans()).toBe(before);
        expect(count('saveBillPic')).toBe(pics);
    });

    it.each(['netlify', 'edge'] as const)('កក់រួចតែមិនទាន់ផ្ញើ ➜ ប្តូរឃ្លាំង ➜ %s ៖ reservation ចាស់មិនផ្ញើ · កក់ថ្មី ➜ 05 តែម្តង', async (route) => {
        const { input, body } = await signOnPlainNetlify(false);
        const pics0 = count('saveBillPic');
        const { sessionToken } = await login(route);
        const before = scans();
        const stale = await send(route, 'palm=sign', body, sessionToken);
        expect(stale.body).toMatchObject({ code: 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED', reason: 'missing_journal' });
        expect(scans()).toBe(before);
        const fresh = await reserve(route, sessionToken, input);
        expect(fresh.ready.code).toBe('ZTO_PALM_SIGN_RESUME_READY');
        const needsDispatch = await send(route, 'palm=sign', fresh.body, sessionToken);
        expect(needsDispatch.body).toEqual({ code: 'ZTO_PALM_DISPATCH_REQUIRED', barcode: CODE });
        expect(scans()).toBe(before);
        const redispatched = await dispatch(route, sessionToken, signInput(input.requestId));
        const again = await reserve(route, sessionToken, redispatched);
        const out = await send(route, 'palm=sign', again.body, sessionToken);
        expect(out.body).toMatchObject({ success: true, ztoClosed: true });
        expect(scans() - before).toBe(2);
        expect(count('saveBillPic') - pics0).toBe(1);
    });
});
