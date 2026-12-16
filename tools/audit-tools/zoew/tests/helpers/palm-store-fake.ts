/**
 * PostgREST ក្លែងសម្រាប់ RPC `zto_palm_blob_get_v1` / `zto_palm_blob_set_v1` ៖ ធ្វើតាមច្បាប់ SQL ក្នុង migration
 * `20261216150000_zoe_zto_palm_store.sql` (ពិនិត្យដោយ differential test ក្នុង `zto-palm-store.pg.test.ts`)។
 */
import { randomUUID } from 'node:crypto';

type Row = { value: string; etag: string; metadata: Record<string, unknown> };
export type PalmStoreCall = { url: string; init: RequestInit; body: Record<string, unknown> };

const KEY_RE = /^(palm-session\/[a-z0-9][a-z0-9-]{0,31}\/[A-Z0-9_-]{1,32}|palm-sites\/[a-z0-9][a-z0-9-]{0,31}|palm-sign-v1\/[0-9a-f]{64})$/;

export const STORE_URL = 'https://palmstore.supabase.co';
export const STORE_KEY = 'sb_publishable_' + 'p'.repeat(24);
export const STORE_SECRET = 'palm-store-secret-' + 's'.repeat(24);

export function palmStoreEnv(extra: Record<string, string> = {}) {
    return { ZTO_PALM_STORE_SECRET: STORE_SECRET, SUPABASE_URL: STORE_URL, SUPABASE_PUBLISHABLE_KEY: STORE_KEY, ...extra };
}

export function createFakePalmStore(secret = STORE_SECRET) {
    const rows = new Map<string, Row>();
    const probes = new Map<string, string>();
    const calls: PalmStoreCall[] = [];
    let fault: ((call: PalmStoreCall) => Response | Promise<Response> | null) | null = null;
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const pgError = (status: number, code: string) => json(status, { code, message: code });
    async function fetch(input: RequestInfo | URL, init: RequestInit = {}) {
        const url = String(input);
        const body = JSON.parse(String(init.body || '{}'));
        const call = { url, init, body };
        calls.push(call);
        if (fault) {
            const out = await fault(call);
            if (out) return out;
        }
        const name = url.startsWith(STORE_URL + '/rest/v1/rpc/') ? url.slice((STORE_URL + '/rest/v1/rpc/').length) : '';
        const headers = new Headers(init.headers);
        if (init.method !== 'POST' || !headers.get('apikey')) return pgError(401, 'PGRST301');
        if (body.p_secret !== secret) return pgError(403, '42501');
        const key = body.p_key;
        if (name === 'zto_palm_blob_get_v1') {
            if (typeof key !== 'string' || !KEY_RE.test(key)) return pgError(400, '23514');
            const hit = rows.get(key);
            return json(200, hit ? { v: 1, found: true, value: hit.value, etag: hit.etag, metadata: hit.metadata } : { v: 1, found: false });
        }
        if (name === 'zto_palm_blob_set_v1') {
            const mode = body.p_mode;
            if (!['new', 'match', 'any'].includes(mode) || (mode === 'match' && !body.p_etag) || typeof body.p_value !== 'string') return pgError(400, '22023');
            if (typeof key !== 'string' || !KEY_RE.test(key)) return pgError(400, '23514');
            const metadata = body.p_metadata ?? {};
            if (Buffer.byteLength(body.p_value) > 65536 || typeof metadata !== 'object' || Array.isArray(metadata) || JSON.stringify(metadata).length > 2048) return pgError(400, '23514');
            const hit = rows.get(key);
            if (mode === 'new' && hit) return json(200, { v: 1, modified: false });
            if (mode === 'match' && (!hit || hit.etag !== body.p_etag)) return json(200, { v: 1, modified: false });
            const etag = randomUUID();
            rows.set(key, { value: body.p_value, etag, metadata });
            return json(200, { v: 1, modified: true, etag });
        }
        if (name === 'zto_palm_probe_v1') {
            if (!['netlify', 'edge'].includes(body.p_side) || typeof body.p_fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(body.p_fingerprint)) return pgError(400, '22023');
            probes.set(body.p_side, body.p_fingerprint);
            return json(200, { v: 1, ok: true });
        }
        return pgError(404, 'PGRST202');
    }
    return {
        rows,
        probes,
        calls,
        fetch,
        setFault(next: typeof fault) { fault = next; }
    };
}
