'use strict';

const core = require('./zto-order-detail-core.cjs');
const palm = require('./zto-palm');
const palmStore = require('./zto-palm-store.cjs');

const NATIVE_APP_ORIGIN = 'https://localhost';
const WEB_APP_ORIGIN = 'https://zoew.netlify.app';
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const QUERY_HEADER = 'x-zoe-query';
const QUERY_HEADER_MAX = 2048;
const CORS_HEADER_NAME_RE = /^[A-Za-z0-9-]{1,64}$/;
const BASE_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

function exactOrigin(raw) {
    try {
        const url = new URL(raw);
        return url.protocol === 'https:' && url.origin === raw;
    } catch (_) {
        return false;
    }
}

function allowedOrigins(raw) {
    const out = new Set([NATIVE_APP_ORIGIN]);
    for (const part of String(raw || '').split(',')) {
        const origin = part.trim();
        if (origin && exactOrigin(origin)) out.add(origin);
    }
    return out;
}

function collect(params) {
    const out = Object.create(null);
    for (const [key, value] of params) {
        if (Object.prototype.hasOwnProperty.call(out, key)) return null;
        out[key] = value;
    }
    return out;
}

function queryOf(url, headers) {
    if (url.search) {
        const direct = collect(url.searchParams);
        return direct ? { query: direct, direct: true, repeated: false } : { query: Object.create(null), direct: true, repeated: true };
    }
    const raw = headers.get(QUERY_HEADER) || '';
    if (!raw || raw.length > QUERY_HEADER_MAX) return { query: Object.create(null), direct: false, repeated: false };
    let moved = null;
    try { moved = collect(new URLSearchParams(raw)); } catch (_) { return { query: Object.create(null), direct: false, repeated: false }; }
    return moved ? { query: moved, direct: false, repeated: false } : { query: Object.create(null), direct: false, repeated: true };
}

function corsFor(request, origins) {
    const origin = request.headers.get('origin') || '';
    if (!origins.has(origin)) return null;
    const out = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Max-Age': '7200',
        Vary: 'Origin'
    };
    const requested = (request.headers.get('access-control-request-headers') || '')
        .split(',').map((h) => h.trim()).filter(Boolean);
    if (requested.length && requested.length <= 12 && requested.every((h) => CORS_HEADER_NAME_RE.test(h))) {
        out['Access-Control-Allow-Headers'] = requested.join(', ');
    }
    return out;
}

function respond(status, body, cors, extra) {
    const headers = new Headers(Object.assign({}, BASE_HEADERS, extra || {}));
    if (cors) for (const [name, value] of Object.entries(cors)) headers.set(name, value);
    return new Response(body === null || body === undefined ? null : body, { status, headers });
}

function json(status, value, cors) {
    return respond(status, JSON.stringify(value), cors);
}

async function readBody(request) {
    const declared = Number(request.headers.get('content-length') || '0');
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false };
    if (!request.body) return { ok: true, text: '' };
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
            try { await reader.cancel(); } catch (_) {}
            return { ok: false };
        }
        chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) { all.set(chunk, at); at += chunk.byteLength; }
    try {
        return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(all) };
    } catch (_) {
        return { ok: false };
    }
}

function createEdgeHandler(options) {
    const rawEnv = options && options.env;
    const read = (name) => {
        const value = typeof rawEnv === 'function' ? rawEnv(name) : rawEnv && rawEnv[name];
        return typeof value === 'string' ? value : undefined;
    };
    const storeOptions = { fetch: options && options.storeFetch };
    const origins = allowedOrigins(read('ZOE_ALLOWED_ORIGINS'));
    const config = palmStore.palmStoreConfig(read, 'edge');
    const store = config.ok ? palmStore.createPalmStore(config, storeOptions) : palmStore.refusingStore('unconfigured');
    const run = core.createModernHandler(palmStore.palmOnlyBlobs(store));
    return async function edgeHandler(request) {
        const cors = corsFor(request, origins);
        let url;
        try { url = new URL(request.url); } catch (_) { return json(400, { code: 'ZTO_EDGE_BAD_URL' }, cors); }
        const { query, direct, repeated } = queryOf(url, request.headers);
        if (repeated) return json(404, { code: 'ZTO_EDGE_PALM_ONLY' }, cors);
        const method = request.method.toUpperCase();
        if (method === 'OPTIONS') {
            const requested = request.headers.get('access-control-request-headers') || '';
            const movedQuery = requested.toLowerCase().split(',').some((name) => name.trim() === QUERY_HEADER);
            if (!palm.isPalmQuery(query) && !movedQuery && !palm.isPalmPreflight(query, requested)) {
                return json(404, { code: 'ZTO_EDGE_PALM_ONLY' }, cors);
            }
            return respond(204, null, cors, { Allow: 'GET, POST, OPTIONS' });
        }
        if (method === 'GET' && direct && palmStore.isProbeQuery(query)) {
            const result = origins.has(WEB_APP_ORIGIN) ? await palmStore.probePalmStore(config, 'edge', storeOptions)
                : { v: 1, side: 'edge', probed: false, copied: false, reason: 'origin' };
            return respond(200, JSON.stringify(result), null, palmStore.probeHeaders());
        }
        if (method === 'GET' && direct && palmStore.isRouteQuery(query)) {
            const result = await palmStore.routeReply(config, storeOptions);
            return respond(200, JSON.stringify(result), null, palmStore.probeHeaders());
        }
        if (!palm.isPalmQuery(query)) return json(404, { code: 'ZTO_EDGE_PALM_ONLY' }, cors);
        if (method !== 'GET' && method !== 'POST') return json(405, { error: 'Method not allowed' }, cors);
        let body = null;
        if (method === 'POST') {
            const posted = await readBody(request);
            if (!posted.ok) return json(413, { code: 'ZTO_EDGE_BODY_TOO_LARGE' }, cors);
            body = posted.text;
        }
        const headers = {};
        request.headers.forEach((value, name) => { headers[name.toLowerCase()] = value; });
        delete headers['x-nf-site-id'];
        delete headers['x-nf-deploy-id'];
        delete headers[QUERY_HEADER];
        const event = {
            httpMethod: method,
            headers,
            queryStringParameters: Object.assign({}, query),
            body,
            isBase64Encoded: false,
            path: url.pathname,
            rawUrl: request.url
        };
        let result;
        try {
            result = await run(event);
        } catch (_) {
            return json(502, { code: 'ZTO_EDGE_FAILED' }, cors);
        }
        if (!result || typeof result !== 'object' || !Number.isInteger(result.statusCode)) return json(502, { code: 'ZTO_EDGE_FAILED' }, cors);
        const out = {};
        for (const [name, value] of Object.entries(result.headers || {})) {
            if (/^access-control-|^vary$/i.test(name)) continue;
            if (value !== undefined && value !== null) out[name] = String(value);
        }
        let payload = result.body === undefined ? null : result.body;
        if (payload !== null && result.isBase64Encoded) payload = Uint8Array.from(atob(String(payload)), (c) => c.charCodeAt(0));
        const headersOut = new Headers(out);
        if (cors) for (const [name, value] of Object.entries(cors)) headersOut.set(name, value);
        if (!headersOut.has('cache-control')) headersOut.set('Cache-Control', 'no-store');
        return new Response([204, 205, 304].includes(result.statusCode) ? null : payload, { status: result.statusCode, headers: headersOut });
    };
}

module.exports = { createEdgeHandler, MAX_BODY_BYTES };
