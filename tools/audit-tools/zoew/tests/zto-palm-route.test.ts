/**
 * ZTO Palm ផ្លាស់ទៅ Supabase Edge Function នៅ Singapore (សំណើម្ចាស់គម្រោង ១៦ ធ្នូ ៖ «ក ផ្លាស់ Palm ទាំងអស់» · «ក ZoeKeyGen»)។
 * App អានផ្លូវ (`GET ?zoe-route=1` ពី Function នៅ Singapore មុន រួច Netlify) ម្តងរាល់ ២ នាទី ដោយគ្មាន key ឬ credential ហើយផ្ញើតែសំណើ Palm (palm = 1 · status · login · refresh · sign)
 * ដែលទៅ Function ZoeW ពិត (`https://zoew.netlify.app`) ទៅ Edge · Cookie mode · Function ផ្សេង · origin ផ្សេង ➜ នៅ Netlify ជានិច្ច។
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NATIVE_QUERY_HEADER } from '../../../../ZoeW/src/platform/native';
import {
    ZTO_PALM_EDGE_ORIGIN,
    ZTO_PALM_EDGE_PATH,
    ZTO_PALM_NETLIFY_ORIGIN,
    ZTO_PALM_ROUTE_RETRY_MS,
    ZTO_PALM_ROUTE_STORE_KEY,
    ZTO_PALM_ROUTE_TIMEOUT_MS,
    ZTO_PALM_ROUTE_TTL_MS
} from '../../../../ZoeW/src/platform/zto-palm-route';

const FN = ZTO_PALM_NETLIFY_ORIGIN + '/.netlify/functions/zto-order-detail';
const EDGE = ZTO_PALM_EDGE_ORIGIN + ZTO_PALM_EDGE_PATH;
const EDGE_ROUTE = EDGE + '?zoe-route=1';
const NETLIFY_ROUTE = FN + '?zoe-route=1';

function setRoute(route: string, at = Date.now()) {
    window.localStorage.setItem(ZTO_PALM_ROUTE_STORE_KEY, JSON.stringify({ route, at }));
}

const reply = (route: string, origin: string = ZTO_PALM_EDGE_ORIGIN) => Response.json({ v: 1, route, reason: '', origin });

function routeFetch(reply: () => Promise<Response> | Response) {
    const calls: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
        calls.push({ url, init });
        return reply();
    }));
    return calls;
}

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

let routeMod: typeof import('../../../../ZoeW/src/platform/zto-palm-route');
let nativeMod: typeof import('../../../../ZoeW/src/platform/native');
async function freshRouteModules() {
    vi.resetModules();
    routeMod = await import('../../../../ZoeW/src/platform/zto-palm-route');
    nativeMod = await import('../../../../ZoeW/src/platform/native');
    routeMod.setZtoPalmRouteFetcher((await import('../../../../ZoeW/src/services/network')).fetchWithTimeout);
}
const currentZtoPalmRoute: typeof routeMod.currentZtoPalmRoute = (...args) => routeMod.currentZtoPalmRoute(...args);
const refreshZtoPalmRoute: typeof routeMod.refreshZtoPalmRoute = (...args) => routeMod.refreshZtoPalmRoute(...args);
const ztoPalmEdgeTarget: typeof routeMod.ztoPalmEdgeTarget = (...args) => routeMod.ztoPalmEdgeTarget(...args);
const nativeFunctionRequest: typeof nativeMod.nativeFunctionRequest = (...args) => nativeMod.nativeFunctionRequest(...args);

beforeEach(async () => {
    window.localStorage.clear();
    await freshRouteModules();
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    delete (window as any).Capacitor;
    window.localStorage.clear();
});

describe('តម្លៃថេរ', () => {
    it('Edge origin · path · TTL ២ នាទី · គ្មាន key Supabase ណាមួយក្នុង App សម្រាប់អានផ្លូវ', async () => {
        expect(ZTO_PALM_EDGE_ORIGIN).toBe('https://zoe-edge-test.supabase.co');
        expect(ZTO_PALM_EDGE_PATH).toBe('/functions/v1/zto-order-detail');
        const mod = await import('../../../../ZoeW/src/platform/zto-palm-route');
        expect(Object.keys(mod).filter((k) => /KEY|PUBLISHABLE|SECRET/.test(k) && k !== 'ZTO_PALM_ROUTE_STORE_KEY')).toEqual([]);
        expect(ZTO_PALM_NETLIFY_ORIGIN).toBe('https://zoew.netlify.app');
        expect([ZTO_PALM_ROUTE_TTL_MS, ZTO_PALM_ROUTE_TIMEOUT_MS, ZTO_PALM_ROUTE_RETRY_MS]).toEqual([120000, 5000, 15000]);
    });
});

describe('A707 ៖ platform/native មិនទាញ services/network ចូល (import វង់ ➜ ម៉ូឌុលផ្សេងខូច ដូចតេស្តបោះពុម្ព)', () => {
    it('zto-palm-route.ts import តែ core/* · fetchWithTimeout មកតាម nativeFunctionRequest (គ្មានកូដរត់ពេល import)', () => {
        const src = readFileSync(join(__dirname, '../../../../ZoeW/src/platform/zto-palm-route.ts'), 'utf8');
        const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
        expect(imports.every((p) => p.startsWith('../core/') || p === './zto-palm-edge-origin' || p === './document-io'), imports.join(',')).toBe(true);
        expect(src).not.toMatch(/import\(/);
        const edgeOrigin = readFileSync(join(__dirname, '../../../../ZoeW/src/platform/zto-palm-edge-origin.ts'), 'utf8');
        expect(edgeOrigin).not.toMatch(/\bimport\b/);
        const documentIo = readFileSync(join(__dirname, '../../../../ZoeW/src/platform/document-io.ts'), 'utf8');
        expect(documentIo).not.toMatch(/\bimport\b/);
        expect(src).not.toMatch(/\bdocument\./);
        const net = readFileSync(join(__dirname, '../../../../ZoeW/src/services/network.ts'), 'utf8');
        expect(net).toMatch(/nativeFunctionRequest\(url, opts, fetchWithTimeout\)/);
        expect(net).not.toMatch(/zto-palm-route/);
    });

    it('មិនទាន់មាន fetcher ➜ មិន fetch ឆៅ · រក្សាផ្លូវ Netlify', async () => {
        vi.resetModules();
        routeMod = await import('../../../../ZoeW/src/platform/zto-palm-route');
        const calls = routeFetch(() => reply('edge'));
        expect(await refreshZtoPalmRoute()).toBe('netlify');
        expect(calls).toHaveLength(0);
    });

    it('nativeFunctionRequest ទទួល fetcher ➜ ចុះឈ្មោះ ➜ អានផ្លូវតាម fetcher នោះ', async () => {
        vi.resetModules();
        routeMod = await import('../../../../ZoeW/src/platform/zto-palm-route');
        nativeMod = await import('../../../../ZoeW/src/platform/native');
        const seen: string[] = [];
        const fetcher = vi.fn(async (url: string) => { seen.push(url); return { body: { v: 1, route: 'edge', reason: '' } }; });
        expect(nativeFunctionRequest(FN + '?palm=1&barcode=KH1', { method: 'GET' }, fetcher as any).url).toBe(FN + '?palm=1&barcode=KH1');
        await flush();
        expect(seen).toEqual([EDGE_ROUTE]);
        expect(ztoPalmEdgeTarget(FN + '?palm=1&barcode=KH1')).toBe(EDGE + '?palm=1&barcode=KH1');
    });
});

describe('ztoPalmEdgeTarget ៖ តែ Palm ទៅ Function ZoeW ពិត ពេលផ្លូវ = edge', () => {
    beforeEach(() => { routeFetch(() => new Response('{}', { status: 500 })); });

    it('គ្មានផ្លូវក្នុងឃ្លាំង ➜ Netlify (លំនាំដើម) · ផ្លូវ netlify ➜ Netlify', () => {
        expect(ztoPalmEdgeTarget(FN + '?palm=1&barcode=KH1')).toBe('');
        setRoute('netlify');
        expect(ztoPalmEdgeTarget(FN + '?palm=1&barcode=KH1')).toBe('');
    });

    it.each([
        '?palm=1&barcode=KH1', '?palm=1&list=1&from=2026-12-01&to=2026-12-16&page=2', '?palm=status', '?palm=login', '?palm=refresh', '?palm=sign', '?palm=1'
    ])('ផ្លូវ edge ➜ %s ទៅ Edge ដោយ query ដដែល', (query) => {
        setRoute('edge');
        expect(ztoPalmEdgeTarget(FN + query)).toBe(EDGE + query);
        expect(ztoPalmEdgeTarget(FN + '/' + query)).toBe(EDGE + query);
        expect(ztoPalmEdgeTarget(FN + query + '#x')).toBe(EDGE + query);
    });

    it.each([
        FN + '?barcode=KH1', FN + '?list=1', FN + '?status=1', FN + '?palm=0', FN + '?palm=delete', FN + '?zoe-probe=1', FN, FN + '?barcode=KH1&palm=1x',
        ZTO_PALM_NETLIFY_ORIGIN + '/.netlify/functions/zto-restore-proof?palm=1', ZTO_PALM_NETLIFY_ORIGIN + '/.netlify/functions/zto-order-detailx?palm=1',
        'https://deploy-preview-480--zoew.netlify.app/.netlify/functions/zto-order-detail?palm=1', 'http://zoew.netlify.app/.netlify/functions/zto-order-detail?palm=1',
        'https://zoew.netlify.app.evil.example/.netlify/functions/zto-order-detail?palm=1', 'https://u:p@zoew.netlify.app/.netlify/functions/zto-order-detail?palm=1',
        '/.netlify/functions/zto-order-detail?palm=1', 'https://evil.example/.netlify/functions/zto-order-detail?palm=1', 'not a url', ''
    ])('ផ្លូវ edge តែ %s ➜ នៅ Netlify (Cookie mode · Function ផ្សេង · origin ផ្សេង)', (url) => {
        setRoute('edge');
        expect(ztoPalmEdgeTarget(url)).toBe('');
    });

    it('palm ជាន់គ្នា ➜ នៅ Netlify ជានិច្ច (App និង Function មិនអាចអាន palm ខុសគ្នា)', () => {
        setRoute('edge');
        for (const query of ['?palm=1&palm=delete', '?palm=delete&palm=1', '?palm=1&palm=1', '?palm=sign&palm=1', '?palm=1&barcode=KH1&palm=sign'])
            expect(ztoPalmEdgeTarget(FN + query), query).toBe('');
    });
});

describe('nativeFunctionRequest ៖ ច្រកតែមួយរបស់ fetchWithTimeout', () => {
    beforeEach(() => { routeFetch(() => new Response('{}', { status: 500 })); });

    it('web ៖ GET Palm ➜ Edge · query ទៅ X-Zoe-Query (មិននៅក្នុង log URL) · header ដើមនៅដដែល', () => {
        setRoute('edge');
        const headers = { 'X-Zoe-Proxy-Key': 'k', 'X-Zoe-Palm-Token': 's' };
        const out = nativeFunctionRequest(FN + '?palm=1&barcode=KH1', { method: 'GET', headers, credentials: 'same-origin' });
        expect(out.url).toBe(EDGE);
        expect(out.options.headers).toEqual({ ...headers, [NATIVE_QUERY_HEADER]: 'palm=1&barcode=KH1' });
        expect(out.options.credentials).toBe('same-origin');
        expect(headers).toEqual({ 'X-Zoe-Proxy-Key': 'k', 'X-Zoe-Palm-Token': 's' });
    });

    it('POST Sign · OPTIONS warmup ➜ Edge ដោយ query ក្នុង URL · body ដដែល', () => {
        setRoute('edge');
        const post = { method: 'POST', headers: { 'X-Zoe-Proxy-Key': 'k' }, body: '{"a":1}' };
        expect(nativeFunctionRequest(FN + '?palm=sign', post)).toEqual({ url: EDGE + '?palm=sign', options: post });
        const warm = { method: 'OPTIONS', cache: 'no-store' };
        expect(nativeFunctionRequest(FN + '?palm=1', warm as any)).toEqual({ url: EDGE + '?palm=1', options: warm });
    });

    it('ផ្លូវ netlify ➜ web មិនប្តូរអ្វីទាំងអស់', () => {
        setRoute('netlify');
        const opts = { method: 'GET', headers: { 'X-Zoe-Proxy-Key': 'k' } };
        expect(nativeFunctionRequest(FN + '?palm=1&barcode=KH1', opts)).toEqual({ url: FN + '?palm=1&barcode=KH1', options: opts });
    });

    it('APK ៖ ផ្លូវ relative ➜ origin Netlify ➜ Edge · Cookie mode នៅ Netlify ដោយ X-Zoe-Query ដូចមុន', () => {
        vi.stubEnv('VITE_NATIVE_WEB_ORIGIN', 'https://zoew.netlify.app');
        (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
        setRoute('edge');
        const opts = { method: 'GET', headers: { 'X-Zoe-Proxy-Key': 'k' } };
        const palm = nativeFunctionRequest('/.netlify/functions/zto-order-detail?palm=1&barcode=KH1', opts);
        expect(palm.url).toBe(EDGE);
        expect(palm.options.headers[NATIVE_QUERY_HEADER]).toBe('palm=1&barcode=KH1');
        const cookie = nativeFunctionRequest('/.netlify/functions/zto-order-detail?barcode=KH1', opts);
        expect(cookie.url).toBe(FN);
        expect(cookie.options.headers[NATIVE_QUERY_HEADER]).toBe('barcode=KH1');
        setRoute('netlify');
        expect(nativeFunctionRequest('/.netlify/functions/zto-order-detail?palm=1&barcode=KH1', opts).url).toBe(FN);
    });
});

describe('អានផ្លូវ ៖ Singapore មុន រួច Netlify', () => {
    it('គ្មានឃ្លាំង ➜ សំណើនេះ Netlify · អានផ្លូវក្រោយខ្នង (GET · គ្មាន header · គ្មាន credential) ➜ សំណើបន្ទាប់ Edge', async () => {
        const calls = routeFetch(() => reply('edge'));
        expect(currentZtoPalmRoute()).toBe('netlify');
        await flush();
        expect(calls).toHaveLength(1);
        expect(calls[0].url).toBe(EDGE_ROUTE);
        expect(calls[0].init).toMatchObject({ method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error' });
        expect(calls[0].init.headers).toBeUndefined();
        expect(calls[0].init.body).toBeUndefined();
        expect(JSON.stringify(calls[0].init)).not.toMatch(/sb_|service_role|x-zoe|apikey/i);
        expect(currentZtoPalmRoute()).toBe('edge');
        expect(calls).toHaveLength(1);
    });

    it.each([
        ['500', () => new Response('{}', { status: 500 })],
        ['ចម្លើយខុស', () => Response.json({ v: 1, route: 'cloudflare' })],
        ['បណ្តាញខូច', () => { throw new TypeError('Failed to fetch'); }]
    ])('Singapore %s ➜ អានពី Netlify ជំនួស (Netlify ក៏អានកុងតាក់ដដែលក្នុង Supabase)', async (_name, edgeReply) => {
        const calls = routeFetch(() => (calls.length === 1 ? (edgeReply as any)() : reply('netlify')));
        setRoute('edge', 1);
        expect(await refreshZtoPalmRoute()).toBe('netlify');
        expect(calls.map((c) => c.url)).toEqual([EDGE_ROUTE, NETLIFY_ROUTE]);
        expect(calls[1].init).toMatchObject({ method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error' });
        expect(calls[1].init.headers).toBeUndefined();
        expect(currentZtoPalmRoute()).toBe('netlify');
    });

    it('រក្សាទុកក្នុង localStorage មិនបាន (private mode · ពេញ) ➜ ចាំក្នុង memory · មិនត្រឡប់ទៅ Netlify រាល់សំណើ', async () => {
        const calls = routeFetch(() => reply('edge'));
        const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
        try {
            expect(await refreshZtoPalmRoute()).toBe('edge');
            expect(window.localStorage.getItem(ZTO_PALM_ROUTE_STORE_KEY)).toBeNull();
            expect(currentZtoPalmRoute()).toBe('edge');
            expect(ztoPalmEdgeTarget(FN + '?palm=1&barcode=KH1')).toBe(EDGE + '?palm=1&barcode=KH1');
            await flush();
            expect(calls).toHaveLength(1);
        } finally { spy.mockRestore(); }
    });

    it('ផ្លូវថ្មីក្នុង ២ នាទី ➜ មិនអានម្តងទៀត · ផុត ២ នាទី ➜ ប្រើផ្លូវចាស់សំណើនេះ ហើយអានថ្មី', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(10_000_000);
        const calls = routeFetch(() => reply('netlify'));
        setRoute('edge');
        vi.setSystemTime(10_000_000 + ZTO_PALM_ROUTE_TTL_MS - 1);
        expect(currentZtoPalmRoute()).toBe('edge');
        await flush();
        expect(calls).toHaveLength(0);
        vi.setSystemTime(10_000_000 + ZTO_PALM_ROUTE_TTL_MS);
        expect(currentZtoPalmRoute()).toBe('edge');
        await flush();
        expect(calls).toHaveLength(1);
        expect(currentZtoPalmRoute()).toBe('netlify');
    });

    it('នាឡិកាថយក្រោយ (at នៅអនាគត) ➜ ចាត់ថាចាស់ ហើយអានថ្មី', async () => {
        const calls = routeFetch(() => reply('edge'));
        setRoute('netlify', Date.now() + 60_000);
        expect(currentZtoPalmRoute()).toBe('netlify');
        await flush();
        expect(calls).toHaveLength(1);
        expect(currentZtoPalmRoute()).toBe('edge');
    });

    it('អានមិនបាន រួចនាឡិកាថយក្រោយ ➜ មិនជាប់ការសម្រាក ១៥ វិនាទីរហូត · អានម្តងទៀតភ្លាម', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(1_800_000_000_000);
        let fail = true;
        const calls = routeFetch(() => (fail ? new Response('{}', { status: 500 }) : reply('edge')));
        expect(await refreshZtoPalmRoute()).toBe('netlify');
        expect(calls.map((c) => c.url)).toEqual([EDGE_ROUTE, NETLIFY_ROUTE]);
        expect(await refreshZtoPalmRoute()).toBe('netlify');
        expect(calls).toHaveLength(2);
        fail = false;
        vi.setSystemTime(1_800_000_000_000 - 3_600_000);
        expect(await refreshZtoPalmRoute()).toBe('edge');
        expect(calls).toHaveLength(3);
        expect(currentZtoPalmRoute()).toBe('edge');
    });

    it.each([
        ['500', () => new Response('{}', { status: 500 })],
        ['302', () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } })],
        ['route ខុស', () => Response.json({ v: 1, route: 'cloudflare' })],
        ['គ្មាន v', () => Response.json({ route: 'edge' })],
        ['v ផ្សេង', () => Response.json({ v: 2, route: 'edge' })],
        ['មិនមែន JSON', () => new Response('<html>', { status: 200 })],
        ['បណ្តាញខូច', () => { throw new TypeError('Failed to fetch'); }]
    ])('ទាំងពីរកន្លែងឆ្លើយ %s ➜ រក្សាផ្លូវចុងក្រោយ (⛔ មិនប្តូរដោយខ្លួនឯង) · រង់ចាំ ១៥ វិនាទីមុនអានម្តងទៀត', async (_name, reply) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(20_000_000);
        setRoute('edge', 20_000_000 - ZTO_PALM_ROUTE_TTL_MS - 1);
        const calls = routeFetch(reply as any);
        expect(await refreshZtoPalmRoute()).toBe('edge');
        expect(currentZtoPalmRoute()).toBe('edge');
        await flush();
        expect(calls.map((c) => c.url)).toEqual([EDGE_ROUTE, NETLIFY_ROUTE]);
        vi.setSystemTime(20_000_000 + ZTO_PALM_ROUTE_RETRY_MS - 1);
        expect(await refreshZtoPalmRoute()).toBe('edge');
        expect(calls).toHaveLength(2);
        vi.setSystemTime(20_000_000 + ZTO_PALM_ROUTE_RETRY_MS);
        await refreshZtoPalmRoute();
        expect(calls).toHaveLength(4);
    });

    it('ការអានព្រមគ្នា ➜ សំណើតែមួយ', async () => {
        let release: (r: Response) => void = () => {};
        const calls = routeFetch(() => new Promise<Response>((resolve) => { release = resolve; }));
        const a = refreshZtoPalmRoute();
        const b = refreshZtoPalmRoute();
        currentZtoPalmRoute();
        currentZtoPalmRoute();
        await flush();
        expect(calls).toHaveLength(1);
        release(reply('edge'));
        expect(await a).toBe('edge');
        expect(await b).toBe('edge');
    });

    it('ទាំងពីរកន្លែងមិនឆ្លើយ ➜ បោះបង់កន្លែងនីមួយៗក្នុង ៥ វិនាទី · abort · រក្សាផ្លូវចាស់', async () => {
        vi.useFakeTimers();
        setRoute('edge', 1);
        const signals: AbortSignal[] = [];
        vi.stubGlobal('fetch', vi.fn((_url: string, init: any) => { signals.push(init.signal); return new Promise(() => {}); }));
        const pending = refreshZtoPalmRoute();
        await vi.advanceTimersByTimeAsync(ZTO_PALM_ROUTE_TIMEOUT_MS - 1);
        expect(signals.map((s) => s.aborted)).toEqual([false]);
        await vi.advanceTimersByTimeAsync(1);
        expect(signals.map((s) => s.aborted)).toEqual([true, false]);
        await vi.advanceTimersByTimeAsync(ZTO_PALM_ROUTE_TIMEOUT_MS);
        expect(await pending).toBe('edge');
        expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    });

    it('ឃ្លាំងខូច (JSON ខុស · route ខុស · at មិនមែនលេខ) ➜ Netlify ហើយអានថ្មី', async () => {
        const calls = routeFetch(() => reply('netlify'));
        for (const raw of ['{', JSON.stringify({ route: 'evil', at: Date.now() }), JSON.stringify({ route: 'edge', at: 'x' }), JSON.stringify(null)]) {
            window.localStorage.setItem(ZTO_PALM_ROUTE_STORE_KEY, raw);
            await freshRouteModules();
            expect(ztoPalmEdgeTarget(FN + '?palm=1&barcode=KH1')).toBe('');
            await flush();
        }
        expect(calls.length).toBe(4);
        expect(calls.every((c) => c.url === EDGE_ROUTE)).toBe(true);
    });
});

describe('A711 ៖ App ភ្ញាក់ពីគេង ឬអ៊ីនធឺណិតត្រឡប់មកវិញ ➜ អានផ្លូវភ្លាម (សំណើ Palm ដំបូងមិនទៅផ្លូវចាស់)', () => {
    it.each(['visibilitychange', 'online'])('ផ្លូវ edge ចាស់ជាង ២ នាទី ➜ %s ➜ អានផ្លូវ ➜ Palm ទៅ Netlify', async (event) => {
        routeFetch(() => reply('netlify'));
        setRoute('edge', Date.now() - ZTO_PALM_ROUTE_TTL_MS - 1);
        (event === 'online' ? window : document).dispatchEvent(new Event(event));
        await vi.waitFor(() => expect(JSON.parse(String(window.localStorage.getItem(ZTO_PALM_ROUTE_STORE_KEY))).route).toBe('netlify'));
        expect(ztoPalmEdgeTarget(FN + '?palm=1&barcode=KH1')).toBe('');
    });

    it('ផ្លូវថ្មី (ក្រោម ២ នាទី) ➜ ភ្ញាក់មិនអានផ្លូវ', async () => {
        const calls = routeFetch(() => reply('netlify'));
        setRoute('edge');
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('online'));
        await flush();
        expect(calls).toHaveLength(0);
        expect(ztoPalmEdgeTarget(FN + '?palm=1&barcode=KH1')).toBe(EDGE + '?palm=1&barcode=KH1');
    });

    it('មិនដែលប្រើ Palm (គ្មានផ្លូវចាំ) ➜ ភ្ញាក់ ឬ online ១០ ដងមិនហៅ Supabase (ហាង Cookie/Firebase មិនខាតកូតា Edge)', async () => {
        const calls = routeFetch(() => reply('edge'));
        window.localStorage.removeItem(ZTO_PALM_ROUTE_STORE_KEY);
        for (let i = 0; i < 10; i++) {
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('online'));
            await flush();
        }
        expect(calls).toHaveLength(0);
        expect(window.localStorage.getItem(ZTO_PALM_ROUTE_STORE_KEY)).toBeNull();
    });
});

describe('A712 ៖ URL Supabase មកពី env `SUPABASE_URL` ពេល build (សំណើម្ចាស់ ៖ «ដាក់ ក្នុង env ងាយស្រួលថ្ងៃក្រោយចង់ប្តូរ projec supabase ថ្មី») · គ្មាន project ចងក្នុងកូដ', () => {
    it.each([
        ['https://abcdefghijklmnopqrst.supabase.co', 'https://abcdefghijklmnopqrst.supabase.co'],
        ['  HTTPS://AbCdEfGhIjKlMnOpQrSt.supabase.co//  ', 'https://abcdefghijklmnopqrst.supabase.co'],
        ['https://api.example.com', ''],
        ['https://a.b.supabase.co', ''],
        ['https://evilsupabase.co', ''],
        ['https://abcdefghijklmnopqrst.supabase.co.evil.com', ''],
        ['https://-abc.supabase.co', ''],
        ['', ''],
        [undefined, ''],
        ['http://abcdefghijklmnopqrst.supabase.co', ''],
        ['https://abcdefghijklmnopqrst.supabase.co/rest/v1', ''],
        ['https://u:p@abcdefghijklmnopqrst.supabase.co', ''],
        ['https://abcdefghijklmnopqrst.supabase.co:8443', ''],
        ['https://abcdefghijklmnopqrst.supabase.co?x=1', ''],
        ['https://abcdefghijklmnopqrst.supabase.co#x', ''],
        ['https://localhost', ''],
        ['https://bad host.supabase.co', '']
    ])('env %j ➜ origin %j', async (raw, want) => {
        const { ztoPalmEdgeOriginFromEnv } = await import('../../../../ZoeW/src/platform/zto-palm-edge-origin');
        expect(ztoPalmEdgeOriginFromEnv(raw)).toBe(want);
    });

    it('build លើ Netlify ដែលខ្វះ ឬខុស SUPABASE_URL ➜ build ធ្លាក់ (មិនចេញ App ដែលបាត់ Singapore ស្ងាត់ៗ) · build ក្រៅ Netlify ➜ \'\' (Palm នៅ Netlify)', async () => {
        const edgeOrigin = readFileSync(join(__dirname, '../../../../ZoeW/src/platform/zto-palm-edge-origin.ts'), 'utf8');
        expect(edgeOrigin).not.toMatch(/ForBuild|NETLIFY|throw /);
        const { ztoPalmEdgeOriginForBuild } = await import('../../../../ZoeW/vite.config.mts');
        expect(() => ztoPalmEdgeOriginForBuild({ NETLIFY: 'true' })).toThrow(/SUPABASE_URL/);
        expect(() => ztoPalmEdgeOriginForBuild({ NETLIFY: 'true', SUPABASE_URL: 'http://x.supabase.co' })).toThrow(/SUPABASE_URL/);
        expect(() => ztoPalmEdgeOriginForBuild({ NETLIFY: 'true', SUPABASE_URL: 'https://api.example.com' })).toThrow(/SUPABASE_URL/);
        expect(ztoPalmEdgeOriginForBuild({ NETLIFY: 'true', SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co/' })).toBe('https://abcdefghijklmnopqrst.supabase.co');
        expect(ztoPalmEdgeOriginForBuild({})).toBe('');
        expect(ztoPalmEdgeOriginForBuild({ SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' })).toBe('https://abcdefghijklmnopqrst.supabase.co');
    });

    it('vite.config ចាក់ __ZTO_PALM_EDGE_ORIGIN__ ពី ztoPalmEdgeOriginForBuild(process.env) · App អានតែពី define (មិនមែន localStorage · Config · URL)', () => {
        const root = join(__dirname, '../../../../ZoeW');
        const vite = readFileSync(join(root, 'vite.config.mts'), 'utf8');
        expect(vite).toMatch(/__ZTO_PALM_EDGE_ORIGIN__: JSON\.stringify\(ztoPalmEdgeOriginForBuild\(process\.env\)\)/);
        const src = readFileSync(join(root, 'src/platform/zto-palm-route.ts'), 'utf8');
        expect(src).toMatch(/export const ZTO_PALM_EDGE_ORIGIN = ztoPalmEdgeOriginFromEnv\(typeof __ZTO_PALM_EDGE_ORIGIN__ === 'string' \? __ZTO_PALM_EDGE_ORIGIN__ : ''\);/);
    });

    it.each([
        ['project ផ្សេង (ប្តូរ SUPABASE_URL ក្នុង Netlify ហើយ App ចាស់)', 'https://bbbbbbbbbbbbbbbbbbbb.supabase.co'],
        ['Netlify ចាស់គ្មាន origin', undefined],
        ['origin ខុសទម្រង់', 'http://zoe-edge-test.supabase.co']
    ])('A713 ៖ Singapore អានមិនបាន ➜ Netlify ឆ្លើយ edge តែ %s ➜ មិនផ្ញើ Palm ទៅ edge ដែលចងក្នុង App · នៅ Netlify', async (_name, origin) => {
        const calls = routeFetch(() => (calls.length === 1 ? new Response('{}', { status: 503 }) : Response.json({ v: 1, route: 'edge', reason: '', origin })));
        expect(await refreshZtoPalmRoute()).toBe('netlify');
        expect(calls.map((c) => c.url)).toEqual([EDGE_ROUTE, NETLIFY_ROUTE]);
        expect(currentZtoPalmRoute()).toBe('netlify');
        expect(ztoPalmEdgeTarget(FN + '?palm=sign')).toBe('');
    });

    it('A713 ៖ Netlify ឆ្លើយ edge សម្រាប់ project ដូចគ្នា (origin ផ្ទៀងស្មើ) ➜ edge · Singapore ខ្លួនឯងឆ្លើយ edge ➜ edge', async () => {
        const calls = routeFetch(() => (calls.length === 1 ? new Response('{}', { status: 503 }) : reply('edge', ZTO_PALM_EDGE_ORIGIN.toUpperCase() + '/')));
        expect(await refreshZtoPalmRoute()).toBe('edge');
        expect(ztoPalmEdgeTarget(FN + '?palm=sign')).toBe(EDGE + '?palm=sign');
        await freshRouteModules();
        window.localStorage.clear();
        const again = routeFetch(() => Response.json({ v: 1, route: 'edge', reason: '' }));
        expect(await refreshZtoPalmRoute()).toBe('edge');
        expect(again.map((c) => c.url)).toEqual([EDGE_ROUTE]);
    });

    it('harness ឬ bundler ដែលគ្មាន define __ZTO_PALM_EDGE_ORIGIN__ ➜ module ផ្ទុកបាន (គ្មាន ReferenceError) · origin ទទេ ➜ Palm នៅ Netlify', async () => {
        const { build } = await import('esbuild');
        const entry = join(__dirname, '../../../../ZoeW/src/platform/zto-palm-route.ts');
        const out = await build({ entryPoints: [entry], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent' });
        const mod: { exports: Record<string, unknown> } = { exports: {} };
        const g = globalThis as Record<string, unknown>;
        const had = Object.prototype.hasOwnProperty.call(g, '__ZTO_PALM_EDGE_ORIGIN__');
        const saved = g.__ZTO_PALM_EDGE_ORIGIN__;
        delete g.__ZTO_PALM_EDGE_ORIGIN__;
        try {
            new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, () => ({}));
        } finally {
            if (had) g.__ZTO_PALM_EDGE_ORIGIN__ = saved;
        }
        expect(mod.exports.ZTO_PALM_EDGE_ORIGIN).toBe('');
        expect((mod.exports.ztoPalmEdgeTarget as (t: string) => string)('https://zoew.netlify.app/.netlify/functions/zto-order-detail?palm=1')).toBe('');
    });

    it('គ្មាន origin (build ក្រៅ Netlify ឬ APK គ្មាន SUPABASE_URL) ➜ មិនអានផ្លូវពី Singapore · ផ្លូវ edge ដែលចាំ ➜ Palm នៅ Netlify', async () => {
        const { ztoPalmRouteSourcesFor, ztoPalmEdgeTargetFor } = await import('../../../../ZoeW/src/platform/zto-palm-route');
        expect(ztoPalmRouteSourcesFor('')).toEqual([NETLIFY_ROUTE]);
        expect(ztoPalmRouteSourcesFor(ZTO_PALM_EDGE_ORIGIN)).toEqual([EDGE_ROUTE, NETLIFY_ROUTE]);
        setRoute('edge');
        expect(ztoPalmEdgeTargetFor('', FN + '?palm=1&barcode=KH1')).toBe('');
        expect(ztoPalmEdgeTargetFor(ZTO_PALM_EDGE_ORIGIN, FN + '?palm=1&barcode=KH1')).toBe(EDGE + '?palm=1&barcode=KH1');
    });

    it('⛔ គ្មាន URL project Supabase ពិតចងក្នុងកូដ ship ឬ Function (ZoeW · ZoeKeyGen · Netlify · Supabase Functions)', () => {
        const repo = join(__dirname, '../../../..');
        const files: string[] = [];
        const walk = (dir: string) => {
            for (const e of readdirSync(dir, { withFileTypes: true })) {
                if (e.name === 'node_modules' || e.name.startsWith('dist') || e.name === 'android' || e.name.startsWith('.')) continue;
                const full = join(dir, e.name);
                if (e.isDirectory()) walk(full);
                else if (/\.(m?[jt]sx?|cjs|html|json|toml)$/.test(e.name)) files.push(full);
            }
        };
        ['ZoeW/src', 'ZoeW/netlify', 'ZoeW/public', 'ZoeKeyGen', 'supabase/functions'].forEach((d) => walk(join(repo, d)));
        ['ZoeW/index.html', 'ZoeW/vite.config.mts', 'ZoeW/.env.android', 'ZoeW/netlify.toml'].forEach((f) => files.push(join(repo, f)));
        expect(files.length).toBeGreaterThan(200);
        const hits = files.filter((f) => /https?:\/\/[a-z0-9]{20}\.supabase\.co/i.test(readFileSync(f, 'utf8'))).map((f) => f.slice(repo.length + 1));
        expect(hits).toEqual([]);
    });
});
