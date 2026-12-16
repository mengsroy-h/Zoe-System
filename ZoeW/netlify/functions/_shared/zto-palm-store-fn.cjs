'use strict';

const MAX_BODY_BYTES = 262144;
const FORWARD_TIMEOUT_MS = 1500;
const RPC_ARGS = Object.freeze({
    zto_palm_blob_get_v1: ['p_fingerprint', 'p_key', 'p_secret', 'p_side'],
    zto_palm_blob_keys_v1: ['p_fingerprint', 'p_keys', 'p_secret', 'p_side'],
    zto_palm_blob_set_v1: ['p_etag', 'p_fingerprint', 'p_key', 'p_metadata', 'p_mode', 'p_secret', 'p_side', 'p_value'],
    zto_palm_probe_v1: ['p_copied', 'p_fingerprint', 'p_secret', 'p_side'],
    zto_palm_route_v1: []
});
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

function reply(status, value, extra) {
    return new Response(typeof value === 'string' ? value : JSON.stringify(value), { status, headers: Object.assign({}, HEADERS, extra || {}) });
}

function originOf(raw) {
    try {
        const url = new URL(String(raw || '').trim());
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
        if (url.pathname !== '/' && url.pathname !== '') return '';
        return url.origin;
    } catch (_) {
        return '';
    }
}

async function readLimited(request) {
    const declared = Number(request.headers.get('content-length') || '0');
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
    if (!request.body) return '';
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
            try { await reader.cancel(); } catch (_) {}
            return null;
        }
        chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) { all.set(chunk, at); at += chunk.byteLength; }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(all); } catch (_) { return null; }
}

function validCall(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const keys = Object.keys(parsed).sort();
    if (keys.length !== 2 || keys[0] !== 'args' || keys[1] !== 'rpc') return null;
    const want = Object.prototype.hasOwnProperty.call(RPC_ARGS, parsed.rpc) ? RPC_ARGS[parsed.rpc] : null;
    const args = parsed.args;
    if (!want || !args || typeof args !== 'object' || Array.isArray(args)) return null;
    const have = Object.keys(args).sort();
    if (have.length !== want.length || have.some((name, i) => name !== want[i])) return null;
    for (const name of have) {
        const value = args[name];
        if (name === 'p_metadata') {
            if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        } else if (name === 'p_copied') {
            if (typeof value !== 'boolean') return null;
        } else if (name === 'p_keys') {
            if (!Array.isArray(value) || value.length > 200 || !value.every((key) => typeof key === 'string')) return null;
        } else if (!(typeof value === 'string' || (name === 'p_etag' && value === null))) {
            return null;
        }
    }
    return { rpc: parsed.rpc, args };
}

function createStoreFunctionHandler(options) {
    const rawEnv = options && options.env;
    const read = (name) => {
        const value = typeof rawEnv === 'function' ? rawEnv(name) : rawEnv && rawEnv[name];
        return typeof value === 'string' ? value.trim() : '';
    };
    const fetchImpl = (options && options.fetch) || ((input, init) => globalThis.fetch(input, init));
    const timeoutMs = options && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : FORWARD_TIMEOUT_MS;
    const url = originOf(read('SUPABASE_URL'));
    const key = read('ZOE_SECRET_KEY');
    const ready = !!url && key.length >= 20 && !/\s/.test(key);
    return async function storeFunctionHandler(request) {
        if (request.method.toUpperCase() !== 'POST') return reply(405, { code: 'ZTO_PALM_STORE_FN_METHOD' }, { Allow: 'POST' });
        if (!ready) return reply(503, { code: 'ZTO_PALM_STORE_FN_UNCONFIGURED' });
        const text = await readLimited(request);
        if (text === null) return reply(413, { code: 'ZTO_PALM_STORE_FN_TOO_LARGE' });
        let parsed = null;
        try { parsed = JSON.parse(text); } catch (_) { parsed = null; }
        const call = validCall(parsed);
        if (!call) return reply(400, { code: 'ZTO_PALM_STORE_FN_BAD_CALL' });
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const upstream = await fetchImpl(url + '/rest/v1/rpc/' + call.rpc, {
                method: 'POST',
                headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify(call.args),
                signal: controller.signal,
                redirect: 'error'
            });
            const body = await upstream.text();
            let shaped;
            try { shaped = JSON.parse(body); } catch (_) { shaped = undefined; }
            if (shaped === undefined || body.length > MAX_BODY_BYTES) return reply(502, { code: 'ZTO_PALM_STORE_FN_UPSTREAM' });
            return reply(upstream.status, body);
        } catch (_) {
            return reply(controller.signal.aborted ? 504 : 502, { code: controller.signal.aborted ? 'ZTO_PALM_STORE_FN_TIMEOUT' : 'ZTO_PALM_STORE_FN_UPSTREAM' });
        } finally {
            clearTimeout(timer);
        }
    };
}

module.exports = { createStoreFunctionHandler, RPC_ARGS, MAX_BODY_BYTES, FORWARD_TIMEOUT_MS };
