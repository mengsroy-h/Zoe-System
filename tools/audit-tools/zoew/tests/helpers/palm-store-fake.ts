/**
 * ឃ្លាំង Palm ក្លែង ៖ PostgREST ក្លែងសម្រាប់ RPC `zto_palm_*` ដែលធ្វើតាមច្បាប់ SQL ក្នុង migration
 * `20261216150000_zoe_zto_palm_store.sql` (ពិនិត្យដោយ differential test ក្នុង `zto-palm-store.pg.test.ts`)
 * និង Function `zto-palm-store` ពិត (`_shared/zto-palm-store-fn.cjs`) ដែលបញ្ជូនទៅ PostgREST ក្លែងនោះ។
 * Edge ហៅ PostgREST ផ្ទាល់ដោយ secret key (service_role) · Netlify ហៅតាម Function (គ្មាន secret key Supabase)។
 */
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

type Row = { value: string; etag: string; metadata: Record<string, unknown> };
export type PalmStoreCall = { url: string; init: RequestInit; body: Record<string, any>; kind: 'rest' | 'function' | 'other' };
type Fault = ((call: PalmStoreCall) => Response | Promise<Response> | null) | null;

const req = createRequire(import.meta.url);
const storeFn = req('../../../../../ZoeW/netlify/functions/_shared/zto-palm-store-fn.cjs');

const KEY_RE = /^(palm-session\/[a-z0-9][a-z0-9-]{0,31}\/[A-Z0-9_-]{1,32}|palm-sites\/[a-z0-9][a-z0-9-]{0,31}|palm-sign-v1\/[0-9a-f]{64})$/;
const HEX64 = /^[0-9a-f]{64}$/;

function jsonbText(value: unknown): string {
    if (Array.isArray(value)) return '[' + value.map(jsonbText).join(', ') + ']';
    if (value && typeof value === 'object') {
        const keys = Object.keys(value).sort((x, y) => Buffer.byteLength(x) - Buffer.byteLength(y) || Buffer.compare(Buffer.from(x), Buffer.from(y)));
        return '{' + keys.map((k) => JSON.stringify(k) + ': ' + jsonbText((value as Record<string, unknown>)[k])).join(', ') + '}';
    }
    return JSON.stringify(value);
}

export const STORE_URL = 'https://palmstore.supabase.co';
export const SERVICE_KEY = 'zoe-service-key-' + 'k'.repeat(24);
export const STORE_SECRET = 'palm-store-secret-' + 's'.repeat(24);
export const REST_PREFIX = STORE_URL + '/rest/v1/rpc/';
export const FUNCTION_URL = STORE_URL + '/functions/v1/zto-palm-store';

export function palmStoreEnv(extra: Record<string, string> = {}) {
    return { ZTO_PALM_STORE_SECRET: STORE_SECRET, SUPABASE_URL: STORE_URL, ...extra };
}

export function edgeStoreEnv(extra: Record<string, string> = {}) {
    return { ZTO_PALM_STORE_SECRET: STORE_SECRET, SUPABASE_URL: STORE_URL, ZOE_SECRET_KEY: SERVICE_KEY, ...extra };
}

export function createFakePalmStore(secret = STORE_SECRET, serviceKey = SERVICE_KEY) {
    const rows = new Map<string, Row>();
    const probes = new Map<string, string>();
    const copied = new Map<string, boolean>();
    const calls: PalmStoreCall[] = [];
    const restCalls: PalmStoreCall[] = [];
    const state = { route: 'netlify' as 'netlify' | 'edge', pinned: null as string | null };
    let fault: Fault = null;
    let restFault: Fault = null;
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const pgError = (status: number, code: string, message = code) => json(status, { code, message });
    const pinOk = (side: unknown, fingerprint: unknown) => typeof side === 'string' && ['netlify', 'edge'].includes(side)
        && typeof fingerprint === 'string' && HEX64.test(fingerprint)
        && ((side === 'netlify' && state.route === 'netlify') || (state.pinned !== null && state.pinned === fingerprint));
    const gate = (body: Record<string, any>) => {
        if (body.p_secret !== secret) return pgError(403, '42501', 'forbidden');
        if (!pinOk(body.p_side, body.p_fingerprint)) return pgError(403, '42501', 'zto-palm-store:config-differs');
        return null;
    };
    async function rest(url: string, init: RequestInit, body: Record<string, any>) {
        const name = url.startsWith(REST_PREFIX) ? url.slice(REST_PREFIX.length) : '';
        const headers = new Headers(init.headers);
        if (init.method !== 'POST' || headers.get('apikey') !== serviceKey || headers.get('authorization') !== 'Bearer ' + serviceKey) {
            return pgError(401, 'PGRST301', 'Invalid API key');
        }
        if (name === 'zto_palm_route_v1') return json(200, { v: 1, route: state.route });
        if (name === 'zto_palm_blob_get_v1') {
            const refused = gate(body);
            if (refused) return refused;
            const hit = typeof body.p_key === 'string' ? rows.get(body.p_key) : undefined;
            return json(200, hit ? { v: 1, found: true, value: hit.value, etag: hit.etag, metadata: hit.metadata } : { v: 1, found: false });
        }
        if (name === 'zto_palm_blob_keys_v1') {
            const refused = gate(body);
            if (refused) return refused;
            if (!Array.isArray(body.p_keys) || body.p_keys.length > 200) return pgError(400, '22023', 'bad request');
            const found = [...new Set(body.p_keys.filter((key: unknown) => typeof key === 'string' && rows.has(key)))].sort() as string[];
            return json(200, { v: 1, keys: found });
        }
        if (name === 'zto_palm_blob_set_v1') {
            const refused = gate(body);
            if (refused) return refused;
            const mode = body.p_mode;
            if (!['new', 'match', 'any'].includes(mode) || typeof body.p_value !== 'string' || (mode === 'match' && !body.p_etag)) return pgError(400, '22023', 'bad request');
            const key = body.p_key;
            const metadata = body.p_metadata ?? {};
            const hit = typeof key === 'string' ? rows.get(key) : undefined;
            if (mode === 'new' && hit) return json(200, { v: 1, modified: false });
            if (mode === 'match' && (!hit || hit.etag !== body.p_etag)) return json(200, { v: 1, modified: false });
            if (typeof key !== 'string' || !KEY_RE.test(key) || Buffer.byteLength(body.p_value) > 65536
                || typeof metadata !== 'object' || metadata === null || Array.isArray(metadata) || Buffer.byteLength(jsonbText(metadata)) > 2048) return pgError(400, '23514');
            const etag = randomUUID();
            rows.set(key, { value: body.p_value, etag, metadata });
            return json(200, { v: 1, modified: true, etag });
        }
        if (name === 'zto_palm_probe_v1') {
            if (body.p_secret !== secret) return pgError(403, '42501', 'forbidden');
            if (!['netlify', 'edge'].includes(body.p_side) || typeof body.p_fingerprint !== 'string' || !HEX64.test(body.p_fingerprint)
                || typeof body.p_copied !== 'boolean') return pgError(400, '22023', 'bad request');
            probes.set(body.p_side, body.p_fingerprint);
            copied.set(body.p_side, body.p_copied);
            return json(200, { v: 1, ok: true });
        }
        return pgError(404, 'PGRST202');
    }
    async function restFetch(input: RequestInfo | URL, init: RequestInit = {}) {
        const url = String(input);
        const body = JSON.parse(String(init.body || '{}'));
        const call: PalmStoreCall = { url, init, body, kind: 'rest' };
        restCalls.push(call);
        if (restFault) {
            const out = await restFault(call);
            if (out) return out;
        }
        return rest(url, init, body);
    }
    const handler = storeFn.createStoreFunctionHandler({ env: { SUPABASE_URL: STORE_URL, ZOE_SECRET_KEY: serviceKey }, fetch: restFetch });
    async function fetch(input: RequestInfo | URL, init: RequestInit = {}) {
        const url = String(input);
        let body: Record<string, any>;
        try { body = JSON.parse(String(init.body || '{}')); } catch { body = {}; }
        const kind = url.startsWith(REST_PREFIX) ? 'rest' : url === FUNCTION_URL ? 'function' : 'other';
        const call: PalmStoreCall = { url, init, body, kind };
        calls.push(call);
        if (fault) {
            const out = await fault(call);
            if (out) return out;
        }
        if (kind === 'function') {
            return handler(new Request(url, { method: init.method, headers: init.headers, body: init.body as BodyInit, signal: init.signal ?? undefined }));
        }
        if (kind === 'rest') return restFetch(url, init);
        return json(404, { code: 'NOT_FOUND' });
    }
    function setRoute(route: 'netlify' | 'edge') {
        if (route === 'edge') {
            const pin = probes.get('netlify');
            if (!pin || probes.get('edge') !== pin) throw new Error('fake: probes differ');
            if (copied.get('netlify') !== true) throw new Error('fake: netlify not copied');
            state.pinned = pin;
        }
        state.route = route;
    }
    return {
        rows,
        probes,
        copied,
        calls,
        restCalls,
        state,
        fetch,
        setRoute,
        setFault(next: Fault) { fault = next; },
        setRestFault(next: Fault) { restFault = next; }
    };
}
