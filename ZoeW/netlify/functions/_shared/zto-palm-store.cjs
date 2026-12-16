'use strict';

const PALM_KEY_PREFIXES = ['palm-session/', 'palm-sites/', 'palm-sign-v1/'];
const STORE_SECRET_RE = /^[A-Za-z0-9_-]{32,256}$/;
const STORE_TIMEOUT_MS = 4000;
const PROBE_NAMES = ['ZTO_PALM_SESSION_SECRET', 'ZTO_PALM_SIGN_KEY', 'ZTO_PALM_PASSWORD_KEY', 'ZTO_PROXY_KEY', 'ZTO_PROXY_KEYS',
    'ZTO_DETAIL_IDENTITY', 'ZTO_DETAIL_BRANCH_PATHS', 'FIREBASE_PROJECT_IDS'];
const PROBE_GAP_MS = 10000;
const PROBE_SIDES = ['netlify', 'edge'];
const probeState = new Map();

function isPalmKey(key) {
    return typeof key === 'string' && PALM_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function storeUrl(raw) {
    try {
        const url = new URL(String(raw || '').trim());
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return '';
        if (url.pathname !== '/' && url.pathname !== '') return '';
        return url.origin;
    } catch (_) {
        return '';
    }
}

function publishableFromKeys(raw) {
    let parsed;
    try { parsed = JSON.parse(String(raw || '')); } catch (_) { return ''; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '';
    const values = [parsed.default].concat(Object.keys(parsed).sort().map((name) => parsed[name]));
    for (const value of values) if (typeof value === 'string' && /^sb_publishable_[A-Za-z0-9_-]{8,200}$/.test(value)) return value;
    return '';
}

function edgePublishableKey(read) {
    const own = String(read('SUPABASE_PUBLISHABLE_KEY') || '').trim();
    if (own) return own;
    return publishableFromKeys(read('SUPABASE_PUBLISHABLE_KEYS')) || String(read('SUPABASE_ANON_KEY') || '').trim();
}

function palmStoreConfig(env) {
    const get = (name) => String((env && env[name]) || '').trim();
    const secret = get('ZTO_PALM_STORE_SECRET');
    const url = storeUrl(get('ZTO_PALM_STORE_URL') || get('SUPABASE_URL'));
    const apiKey = get('ZTO_PALM_STORE_KEY') || get('SUPABASE_PUBLISHABLE_KEY') || get('SUPABASE_ANON_KEY');
    if (!secret) return { enabled: false, ok: false, problem: '' };
    if (!STORE_SECRET_RE.test(secret)) return { enabled: true, ok: false, problem: 'ZTO_PALM_STORE_SECRET' };
    if (!url) return { enabled: true, ok: false, problem: 'SUPABASE_URL' };
    if (apiKey.length < 20 || /\s/.test(apiKey)) return { enabled: true, ok: false, problem: 'SUPABASE_PUBLISHABLE_KEY' };
    return { enabled: true, ok: true, problem: '', url, apiKey, secret };
}

function storeError(code) {
    const error = new Error('palm-store:' + code);
    error.code = 'ZTO_PALM_STORE_' + code.toUpperCase();
    return error;
}

function createPalmStore(config, options = {}) {
    const fetchImpl = options.fetch || ((input, init) => globalThis.fetch(input, init));
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : STORE_TIMEOUT_MS;
    if (!config || config.ok !== true) throw storeError('unconfigured');
    async function rpc(name, args) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let response;
        try {
            response = await fetchImpl(config.url + '/rest/v1/rpc/' + name, {
                method: 'POST',
                headers: { apikey: config.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify(Object.assign({ p_secret: config.secret }, args)),
                signal: controller.signal,
                redirect: 'error'
            });
        } catch (_) {
            throw storeError(controller.signal.aborted ? 'timeout' : 'network');
        } finally {
            clearTimeout(timer);
        }
        let body = null;
        try { body = await response.json(); } catch (_) { body = null; }
        if (response.status !== 200) throw storeError(response.status === 401 || response.status === 403 ? 'refused' : 'http');
        if (!body || typeof body !== 'object' || Array.isArray(body) || body.v !== 1) throw storeError('shape');
        return body;
    }
    function checkKey(key) {
        if (!isPalmKey(key)) throw storeError('key');
    }
    return Object.freeze({
        async getWithMetadata(key, opts) {
            checkKey(key);
            const type = opts && opts.type;
            if (type !== undefined && type !== 'text') throw storeError('type');
            const body = await rpc('zto_palm_blob_get_v1', { p_key: key });
            if (body.found === false) return null;
            if (body.found !== true || typeof body.value !== 'string' || typeof body.etag !== 'string' || !body.etag
                || !body.metadata || typeof body.metadata !== 'object' || Array.isArray(body.metadata)) throw storeError('shape');
            return { data: body.value, etag: body.etag, metadata: body.metadata };
        },
        async get(key, opts) {
            const found = await this.getWithMetadata(key, opts);
            return found ? found.data : null;
        },
        async set(key, value, opts) {
            checkKey(key);
            if (typeof value !== 'string') throw storeError('value');
            const o = opts || {};
            if (o.onlyIfMatch !== undefined && o.onlyIfNew !== undefined) throw storeError('conditions');
            if (o.onlyIfMatch !== undefined && (typeof o.onlyIfMatch !== 'string' || !o.onlyIfMatch)) throw storeError('etag');
            if (o.onlyIfNew !== undefined && o.onlyIfNew !== true) throw storeError('conditions');
            const metadata = o.metadata === undefined ? {} : o.metadata;
            if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw storeError('metadata');
            const mode = o.onlyIfMatch ? 'match' : o.onlyIfNew ? 'new' : 'any';
            const body = await rpc('zto_palm_blob_set_v1', { p_key: key, p_value: value, p_metadata: metadata, p_mode: mode, p_etag: o.onlyIfMatch || null });
            if (body.modified === false) return { modified: false };
            if (body.modified !== true || typeof body.etag !== 'string' || !body.etag) throw storeError('shape');
            return { modified: true, etag: body.etag };
        },
        async probe(side, fingerprint) {
            if (PROBE_SIDES.indexOf(side) === -1 || !/^[0-9a-f]{64}$/.test(String(fingerprint || ''))) throw storeError('probe');
            const body = await rpc('zto_palm_probe_v1', { p_side: side, p_fingerprint: fingerprint });
            if (body.ok !== true) throw storeError('shape');
            return true;
        }
    });
}

function refusePalmKey() {
    return Promise.reject(storeError('key'));
}

function routePalmBlobs(blobs, palmStore) {
    if (!palmStore) return blobs;
    return Object.freeze({
        getStore(...args) {
            const inner = blobs.getStore(...args);
            const pass = (method) => (key, ...rest) => {
                if (isPalmKey(key)) {
                    if (method === 'getWithMetadata' || method === 'get' || method === 'set') return palmStore[method](key, ...rest);
                    return refusePalmKey();
                }
                return inner[method](key, ...rest);
            };
            return Object.freeze({
                get: pass('get'),
                getWithMetadata: pass('getWithMetadata'),
                getMetadata: pass('getMetadata'),
                set: pass('set'),
                setJSON: pass('setJSON'),
                delete: pass('delete'),
                list: (...rest) => inner.list(...rest)
            });
        }
    });
}

function palmOnlyBlobs(palmStore) {
    const refuse = () => Promise.reject(storeError('key'));
    const store = Object.freeze({
        get: (key, ...rest) => isPalmKey(key) ? palmStore.get(key, ...rest) : refuse(),
        getWithMetadata: (key, ...rest) => isPalmKey(key) ? palmStore.getWithMetadata(key, ...rest) : refuse(),
        getMetadata: refuse,
        set: (key, ...rest) => isPalmKey(key) ? palmStore.set(key, ...rest) : refuse(),
        setJSON: refuse,
        delete: refuse,
        list: refuse
    });
    return Object.freeze({ getStore: () => store });
}

function blobsForNetlify(blobs, env, options) {
    const config = palmStoreConfig(env);
    if (!config.enabled) return blobs;
    if (!config.ok) return routePalmBlobs(blobs, Object.freeze({ get: () => Promise.reject(storeError('unconfigured')), getWithMetadata: () => Promise.reject(storeError('unconfigured')), set: () => Promise.reject(storeError('unconfigured')) }));
    return routePalmBlobs(blobs, createPalmStore(config, options));
}

function palmConfigFingerprint(read) {
    const crypto = require('crypto');
    const values = PROBE_NAMES.map((name) => {
        const raw = read(name);
        return raw === undefined || raw === null ? '' : String(raw);
    });
    return crypto.createHash('sha256').update(JSON.stringify(['zoe-zto-palm-probe-v1'].concat(values))).digest('hex');
}

function isProbeQuery(query) {
    if (!query || typeof query !== 'object') return false;
    const keys = Object.keys(query);
    return keys.length === 1 && keys[0] === 'zoe-probe' && query['zoe-probe'] === '1';
}

function probePalmStore(config, read, side, options = {}) {
    if (PROBE_SIDES.indexOf(side) === -1) return Promise.resolve({ v: 1, side: '', probed: false, reason: 'side' });
    if (!config || config.ok !== true) return Promise.resolve({ v: 1, side, probed: false, reason: config && config.enabled ? 'unconfigured' : 'disabled' });
    const now = (options.now || Date.now)();
    const last = probeState.get(side);
    if (last && last.pending) return last.pending;
    if (last && now - last.at < PROBE_GAP_MS) return Promise.resolve(last.result);
    const entry = { at: now, result: null, pending: null };
    probeState.set(side, entry);
    entry.pending = (async () => {
        let result;
        try {
            await createPalmStore(config, options).probe(side, palmConfigFingerprint(read));
            result = { v: 1, side, probed: true, reason: '' };
        } catch (error) {
            const code = String(error && error.code || '');
            result = { v: 1, side, probed: false, reason: /^ZTO_PALM_STORE_[A-Z]+$/.test(code) ? code.slice(15).toLowerCase() : 'failed' };
        }
        entry.result = result;
        entry.pending = null;
        return result;
    })();
    return entry.pending;
}

function probeHeaders() {
    return { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
}

function resetProbesForTests() {
    probeState.clear();
}

module.exports = { palmConfigFingerprint, isProbeQuery, probePalmStore, probeHeaders, resetProbesForTests, edgePublishableKey, PALM_KEY_PREFIXES, isPalmKey, palmStoreConfig, createPalmStore, routePalmBlobs, palmOnlyBlobs, blobsForNetlify };
