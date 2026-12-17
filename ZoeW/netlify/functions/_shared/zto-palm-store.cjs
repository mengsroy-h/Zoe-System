'use strict';

const crypto = require('crypto');

const PALM_KEY_PREFIXES = ['palm-session/', 'palm-sites/', 'palm-sign-v1/'];
const STORE_SECRET_RE = /^[A-Za-z0-9_-]{32,256}$/;
const STORE_TIMEOUT_MS = 2200;
const STORE_FUNCTION_PATH = '/functions/v1/zto-palm-store';
const ROUTE_CACHE_MS = 30000;
const ROUTE_TIMEOUT_MS = 1500;
const ROUTE_UNKNOWN_CACHE_MS = 15000;
const ROUTE_REPLY_FAILED_MS = 5000;
const JOURNAL_PREFIX = 'palm-sign-v1/';
const JOURNAL_SETTLE_MS = 120000;
const JOURNAL_RETENTION_MS = 90 * 86400000;
const BACKFILL_KEYS_PER_CALL = 200;
const BACKFILL_BUDGET_MS = 4000;
const BACKFILL_DEADLINE_MS = BACKFILL_BUDGET_MS + STORE_TIMEOUT_MS;
const BACKFILL_PARALLEL = 6;
const BACKFILL_SEEN_MS = 600000;
const BACKFILL_SEEN_MAX = 100000;
const AUTH_STORE_NAME = 'zto-auth';
const STRONG_TEXT = Object.freeze({ type: 'text', consistency: 'strong' });
const PROBE_NAMES = ['ZTO_PALM_SESSION_SECRET', 'ZTO_PALM_SIGN_KEY', 'ZTO_PALM_PASSWORD_KEY', 'ZTO_PROXY_KEY', 'ZTO_PROXY_KEYS',
    'ZTO_DETAIL_IDENTITY', 'ZTO_DETAIL_BRANCH_PATHS', 'FIREBASE_PROJECT_IDS',
    'ZTO_FIELD_BARCODE', 'ZTO_FIELD_SIGNED', 'ZTO_FIELD_PHONE', 'ZTO_FIELD_COD', 'ZTO_FIELD_DOD', 'ZTO_SIGNED_VALUES',
    'ZTO_SITE_EMAIL_PREFIX', 'ZTO_LIST_URL', 'ZTO_LIST_MAX_PAGES', 'ZTO_LIST_PAGE_SIZE', 'ZTO_LIST_SCAN_TYPE', 'ZTO_LIST_SCAN_DESC',
    'ZTO_LIST_SIGNED_SCAN_TYPE', 'ZTO_LIST_SIGNED_SCAN_DESC', 'ZTO_LIST_SEND_SCAN_TYPE', 'ZTO_LIST_RETURN_SCAN_TYPE',
    'ZTO_LIST_PROBLEM_SCAN_TYPE', 'ZTO_LIST_MISPLACED_REASONS', 'ZTO_CACHE_TTL_MS', 'ZTO_NOT_FOUND_CACHE_TTL_MS'];
const PROBE_GAP_MS = 10000;
const PROBE_RETRY_MS = 2000;
const PROBE_SIDES = ['netlify', 'edge'];
const ROUTES = ['netlify', 'edge'];
const STORE_RPCS = ['zto_palm_blob_get_v1', 'zto_palm_blob_keys_v1', 'zto_palm_blob_set_v1', 'zto_palm_probe_v1', 'zto_palm_route_v1'];
const probeState = new Map();
const routeReplies = new Map();
const backfillSeen = new Map();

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

function readerOf(env) {
    if (typeof env === 'function') return (name) => env(name);
    return (name) => (env ? env[name] : undefined);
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

function palmConfigFingerprint(env) {
    const read = readerOf(env);
    const values = PROBE_NAMES.map((name) => {
        const raw = read(name);
        return raw === undefined || raw === null ? '' : String(raw);
    });
    const identity = storeUrl(String(read('SUPABASE_URL') || '').trim());
    return crypto.createHash('sha256').update(JSON.stringify(['zoe-zto-palm-probe-v3', identity].concat(values))).digest('hex');
}

function palmStoreConfig(env, side) {
    const read = readerOf(env);
    const get = (name) => String(read(name) || '').trim();
    const which = side === 'edge' ? 'edge' : 'netlify';
    const secret = get('ZTO_PALM_STORE_SECRET');
    const url = storeUrl(which === 'edge' ? get('SUPABASE_URL') : (get('ZTO_PALM_STORE_URL') || get('SUPABASE_URL')));
    const apiKey = which === 'edge' ? get('ZOE_SECRET_KEY') : '';
    const keyOk = which === 'netlify' || (apiKey.length >= 20 && !/\s/.test(apiKey));
    const transport = which === 'edge' ? 'rest' : 'function';
    const base = { side: which, transport, url: keyOk ? url : '', apiKey: keyOk ? apiKey : '' };
    if (!secret) return Object.assign({ enabled: false, ok: false, problem: '' }, base);
    if (!STORE_SECRET_RE.test(secret)) return Object.assign({ enabled: true, ok: false, problem: 'ZTO_PALM_STORE_SECRET' }, base);
    if (!url) return Object.assign({ enabled: true, ok: false, problem: 'SUPABASE_URL' }, base);
    if (!keyOk) return Object.assign({ enabled: true, ok: false, problem: 'ZOE_SECRET_KEY' }, base);
    return Object.assign({ enabled: true, ok: true, problem: '' }, base, { secret, fingerprint: palmConfigFingerprint(read) });
}

function storeError(code) {
    const error = new Error('palm-store:' + code);
    error.code = 'ZTO_PALM_STORE_' + code.toUpperCase();
    return error;
}

function rpcRequest(config, name, payload) {
    if (config.transport === 'rest') {
        return {
            url: config.url + '/rest/v1/rpc/' + name,
            headers: { apikey: config.apiKey, Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(payload)
        };
    }
    return {
        url: config.url + STORE_FUNCTION_PATH,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ rpc: name, args: payload })
    };
}

async function callRpc(config, name, payload, options) {
    const fetchImpl = options.fetch || ((input, init) => globalThis.fetch(input, init));
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : STORE_TIMEOUT_MS;
    const controller = new AbortController();
    let timer = null;
    const expired = new Promise((_, reject) => {
        timer = setTimeout(() => {
            try { controller.abort(); } catch (_) {}
            reject(storeError('timeout'));
        }, timeoutMs);
    });
    expired.catch(() => {});
    const request = rpcRequest(config, name, payload);
    try {
        let response;
        try {
            response = await Promise.race([fetchImpl(request.url, {
                method: 'POST',
                headers: request.headers,
                body: request.body,
                signal: controller.signal,
                redirect: 'error'
            }), expired]);
        } catch (error) {
            if (error && error.code === 'ZTO_PALM_STORE_TIMEOUT') throw error;
            throw storeError(controller.signal.aborted ? 'timeout' : 'network');
        }
        let body = null;
        try {
            body = await Promise.race([response.json(), expired]);
        } catch (error) {
            if (error && error.code === 'ZTO_PALM_STORE_TIMEOUT') throw error;
            body = null;
        }
        return { status: response.status, body };
    } finally {
        clearTimeout(timer);
    }
}

function createPalmStore(config, options = {}) {
    if (!config || config.ok !== true) throw storeError('unconfigured');
    async function rpc(name, args, gated) {
        const payload = Object.assign({ p_secret: config.secret }, args);
        if (gated) Object.assign(payload, { p_side: config.side, p_fingerprint: config.fingerprint });
        const { status, body } = await callRpc(config, name, payload, options);
        if (status !== 200) {
            if (status === 401 || status === 403) {
                throw storeError(body && body.message === 'zto-palm-store:config-differs' ? 'config' : 'refused');
            }
            throw storeError('http');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body) || body.v !== 1) throw storeError('shape');
        return body;
    }
    function checkKey(key) {
        if (!isPalmKey(key)) throw storeError('key');
    }
    async function getWithMetadata(key, opts) {
        checkKey(key);
        const type = opts && opts.type;
        if (type !== undefined && type !== 'text') throw storeError('type');
        const body = await rpc('zto_palm_blob_get_v1', { p_key: key }, true);
        if (body.found === false) return null;
        if (body.found !== true || typeof body.value !== 'string' || typeof body.etag !== 'string' || !body.etag
            || !body.metadata || typeof body.metadata !== 'object' || Array.isArray(body.metadata)) throw storeError('shape');
        return { data: body.value, etag: body.etag, metadata: body.metadata };
    }
    return Object.freeze({
        getWithMetadata,
        async get(key, opts) {
            const found = await getWithMetadata(key, opts);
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
            const body = await rpc('zto_palm_blob_set_v1', { p_key: key, p_value: value, p_metadata: metadata, p_mode: mode, p_etag: o.onlyIfMatch || null }, true);
            if (body.modified === false) return { modified: false };
            if (body.modified !== true || typeof body.etag !== 'string' || !body.etag) throw storeError('shape');
            return { modified: true, etag: body.etag };
        },
        async existing(keys) {
            if (!Array.isArray(keys) || keys.length > BACKFILL_KEYS_PER_CALL) throw storeError('keys');
            keys.forEach(checkKey);
            const body = await rpc('zto_palm_blob_keys_v1', { p_keys: keys }, true);
            if (!Array.isArray(body.keys) || !body.keys.every((key) => typeof key === 'string' && keys.indexOf(key) !== -1)) throw storeError('shape');
            return new Set(body.keys);
        },
        async probe(copied) {
            const body = await rpc('zto_palm_probe_v1', { p_side: config.side, p_fingerprint: config.fingerprint, p_copied: copied === true }, false);
            if (body.ok !== true) throw storeError('shape');
            return true;
        }
    });
}

async function readRoute(config, options = {}) {
    const { status, body } = await callRpc(config, 'zto_palm_route_v1', {}, Object.assign({}, options, { timeoutMs: options.routeTimeoutMs || ROUTE_TIMEOUT_MS }));
    if (status === 404 && config.transport === 'function') return 'absent';
    if (status !== 200 || !body || typeof body !== 'object' || Array.isArray(body) || body.v !== 1 || ROUTES.indexOf(body.route) === -1) throw storeError('route');
    return body.route;
}

function createRouteGate(config, options = {}) {
    let cached = null;
    let pending = null;
    let lastRead = '';
    const now = () => (options.now || Date.now)();
    return async function routeNow() {
        const at = now();
        const keep = cached && cached.route === 'unknown' ? ROUTE_UNKNOWN_CACHE_MS : ROUTE_CACHE_MS;
        if (cached && at - cached.at >= 0 && at - cached.at < keep) return cached.route === 'unknown' && lastRead === 'edge' ? 'edge' : cached.route;
        if (pending) return pending;
        const run = (async () => {
            let route;
            let known = true;
            try { route = await readRoute(config, options); } catch (_) { route = lastRead === 'edge' ? 'edge' : 'unknown'; known = false; }
            if (known && route === 'absent' && lastRead === 'edge') { route = 'edge'; known = false; }
            if (known) lastRead = route;
            cached = { route: known ? route : 'unknown', at: now() };
            return route;
        })();
        pending = run;
        try { return await run; } finally { if (pending === run) pending = null; }
    };
}

function refusePalmKey() {
    return Promise.reject(storeError('key'));
}

function routePalmBlobs(blobs, palmFor) {
    return Object.freeze({
        getStore(...args) {
            const inner = blobs.getStore(...args);
            const palm = palmFor(inner);
            const pass = (method) => (key, ...rest) => {
                if (isPalmKey(key)) {
                    if (method === 'getWithMetadata' || method === 'get' || method === 'set') return palm[method](key, ...rest);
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

function settling(key, metadata, now) {
    if (!key.startsWith(JOURNAL_PREFIX) || !Number.isFinite(metadata.at)) return false;
    const age = now - metadata.at;
    return age < JOURNAL_SETTLE_MS;
}

function expired(key, metadata, now) {
    if (!key.startsWith(JOURNAL_PREFIX) || !Number.isFinite(metadata.at)) return false;
    return now - metadata.at > JOURNAL_RETENTION_MS;
}

async function readOld(inner, key) {
    let old;
    try { old = await inner.getWithMetadata(key, STRONG_TEXT); } catch (_) { throw storeError('old'); }
    if (!old) return null;
    if (typeof old.data !== 'string') throw storeError('old');
    const metadata = old.metadata && typeof old.metadata === 'object' && !Array.isArray(old.metadata) ? old.metadata : {};
    return { data: old.data, metadata };
}

async function copyOld(store, inner, key, now) {
    const old = await readOld(inner, key);
    if (!old || expired(key, old.metadata, now)) return 'none';
    if (settling(key, old.metadata, now)) return 'settling';
    await store.set(key, old.data, { onlyIfNew: true, metadata: old.metadata });
    return 'copied';
}

function migratingStore(store, inner, options) {
    const now = () => (options.now || Date.now)();
    async function getWithMetadata(key, opts) {
        const hit = await store.getWithMetadata(key, opts);
        if (hit) return hit;
        const copied = await copyOld(store, inner, key, now());
        if (copied === 'none') return null;
        if (copied === 'settling') throw storeError('settling');
        return store.getWithMetadata(key, opts);
    }
    return Object.freeze({
        getWithMetadata,
        async get(key, opts) {
            const found = await getWithMetadata(key, opts);
            return found ? found.data : null;
        },
        set: (key, value, opts) => store.set(key, value, opts)
    });
}

function refusingStore(code) {
    const refuse = () => Promise.reject(storeError(code));
    return Object.freeze({ get: refuse, getWithMetadata: refuse, set: refuse });
}

function gatedBlobsStore(routeNow, inner) {
    const gated = (method) => async (key, ...rest) => {
        if ((await routeNow()) === 'edge') throw storeError('routed');
        return inner[method](key, ...rest);
    };
    return Object.freeze({ get: gated('get'), getWithMetadata: gated('getWithMetadata'), set: gated('set') });
}

function blobsForNetlify(blobs, env, options = {}) {
    const config = palmStoreConfig(env, 'netlify');
    if (!config.enabled) {
        if (!config.url) return blobs;
        const routeNow = options.routeGate || createRouteGate(config, options);
        return routePalmBlobs(blobs, (inner) => gatedBlobsStore(routeNow, inner));
    }
    if (!config.ok) {
        const refusing = refusingStore('unconfigured');
        return routePalmBlobs(blobs, () => refusing);
    }
    const store = createPalmStore(config, options);
    return routePalmBlobs(blobs, (inner) => migratingStore(store, inner, options));
}

function netlifyStoreKey(env) {
    const read = readerOf(env);
    return JSON.stringify([read('ZTO_PALM_STORE_SECRET') || '', read('ZTO_PALM_STORE_URL') || '', read('SUPABASE_URL') || '', palmConfigFingerprint(read)]);
}

function isOnlyQuery(query, name) {
    if (!query || typeof query !== 'object') return false;
    const keys = Object.keys(query);
    return keys.length === 1 && keys[0] === name && query[name] === '1';
}

function isProbeQuery(query) {
    return isOnlyQuery(query, 'zoe-probe');
}

function isRouteQuery(query) {
    return isOnlyQuery(query, 'zoe-route');
}

async function listedKeys(inner, prefix) {
    const listed = await inner.list({ prefix });
    const blobs = listed && Array.isArray(listed.blobs) ? listed.blobs : null;
    if (!blobs) throw storeError('old');
    return blobs.map((blob) => blob && blob.key).filter((key) => typeof key === 'string' && key.startsWith(prefix));
}

function seenFor(config) {
    const id = crypto.createHash('sha256').update(JSON.stringify([config.transport, config.url, config.secret])).digest('hex');
    if (!backfillSeen.has(id)) backfillSeen.set(id, new Map());
    return backfillSeen.get(id);
}

async function backfillFromBlobs(store, blobs, clock, seen, run) {
    if (!blobs || typeof blobs.getStore !== 'function') return false;
    const started = clock();
    const over = (at) => run.stopped || at - started < 0 || at - started >= BACKFILL_BUDGET_MS;
    const known = (key) => {
        const at = seen.get(key);
        if (at === undefined) return false;
        const age = clock() - at;
        return age >= 0 && age < BACKFILL_SEEN_MS;
    };
    const mark = (key) => {
        if (seen.size >= BACKFILL_SEEN_MAX) seen.clear();
        seen.set(key, clock());
    };
    let complete = true;
    const pool = async (items, work) => {
        let next = 0;
        const worker = async () => {
            while (next < items.length) {
                if (over(clock())) { run.stopped = true; return; }
                const item = items[next++];
                try { await work(item); } catch (error) { run.stopped = true; throw error; }
            }
        };
        await Promise.all(Array.from({ length: Math.min(BACKFILL_PARALLEL, items.length) }, worker));
        if (run.stopped) throw storeError('budget');
    };
    try {
        const inner = blobs.getStore({ name: AUTH_STORE_NAME, consistency: 'strong' });
        for (const prefix of PALM_KEY_PREFIXES) {
            if (over(clock())) return false;
            const keys = (await listedKeys(inner, prefix)).filter((key) => !known(key));
            const chunks = [];
            for (let i = 0; i < keys.length; i += BACKFILL_KEYS_PER_CALL) chunks.push(keys.slice(i, i + BACKFILL_KEYS_PER_CALL));
            const missing = [];
            await pool(chunks, async (chunk) => {
                const have = await store.existing(chunk);
                for (const key of chunk) {
                    if (have.has(key)) mark(key);
                    else missing.push(key);
                }
            });
            await pool(missing, async (key) => {
                const result = await copyOld(store, inner, key, clock());
                if (result === 'settling') complete = false;
                else mark(key);
            });
        }
    } catch (_) {
        return false;
    }
    return complete;
}

function withinDeadline(work, run, ms) {
    let timer = null;
    const late = new Promise((resolve) => {
        timer = setTimeout(() => { run.stopped = true; resolve(false); }, ms);
        if (timer && typeof timer.unref === 'function') timer.unref();
    });
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

function probePalmStore(config, side, options = {}) {
    if (PROBE_SIDES.indexOf(side) === -1) return Promise.resolve({ v: 1, side: '', probed: false, copied: false, reason: 'side' });
    if (!config || config.ok !== true || config.side !== side) {
        return Promise.resolve({ v: 1, side, probed: false, copied: false, reason: config && config.enabled ? 'unconfigured' : 'disabled' });
    }
    const now = (options.now || Date.now)();
    const last = probeState.get(side);
    if (last && last.pending) return last.pending;
    if (last && now - last.at >= 0 && now - last.at < (last.retry ? PROBE_RETRY_MS : PROBE_GAP_MS)) return Promise.resolve(last.result);
    const entry = { at: now, result: null, pending: null };
    probeState.set(side, entry);
    entry.pending = (async () => {
        let result;
        try {
            const store = createPalmStore(config, options);
            const run = { stopped: false };
            const deadline = Number.isFinite(options.backfillDeadlineMs) && options.backfillDeadlineMs > 0 ? options.backfillDeadlineMs : BACKFILL_DEADLINE_MS;
            const copied = side === 'edge' ? true : await withinDeadline(backfillFromBlobs(store, options.blobs, () => (options.now || Date.now)(), seenFor(config), run), run, deadline);
            await store.probe(copied);
            result = { v: 1, side, probed: true, copied, reason: copied ? '' : 'copying' };
        } catch (error) {
            const code = String(error && error.code || '');
            result = { v: 1, side, probed: false, copied: false, reason: /^ZTO_PALM_STORE_[A-Z]+$/.test(code) ? code.slice(15).toLowerCase() : 'failed' };
        }
        entry.result = result;
        entry.pending = null;
        if (!result.copied && probeState.get(side) === entry) probeState.set(side, { at: (options.now || Date.now)(), result, pending: null, retry: true });
        return result;
    })();
    return entry.pending;
}

async function routeReply(config, options = {}) {
    if (!config || !config.url) return { v: 1, route: '', reason: 'unconfigured' };
    const now = () => (options.now || Date.now)();
    const key = config.transport + ' ' + config.url;
    const at = now();
    const last = routeReplies.get(key);
    if (last && at - last.at >= 0 && at - last.at < (last.reply.reason === '' ? ROUTE_CACHE_MS : ROUTE_REPLY_FAILED_MS)) return last.reply;
    let reply;
    try {
        const route = await readRoute(config, options);
        reply = route === 'absent' ? { v: 1, route: '', reason: 'absent' } : { v: 1, route, reason: '', origin: config.url };
    } catch (_) {
        reply = { v: 1, route: '', reason: 'failed' };
    }
    routeReplies.set(key, { at: now(), reply });
    return reply;
}

function probeHeaders() {
    return { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
}

function resetProbesForTests() {
    probeState.clear();
    backfillSeen.clear();
}

function resetRouteRepliesForTests() {
    routeReplies.clear();
}

module.exports = {
    PALM_KEY_PREFIXES, PROBE_NAMES, STORE_RPCS, STORE_FUNCTION_PATH, STORE_TIMEOUT_MS, PROBE_RETRY_MS, ROUTE_CACHE_MS, ROUTE_UNKNOWN_CACHE_MS, JOURNAL_SETTLE_MS, JOURNAL_RETENTION_MS, BACKFILL_KEYS_PER_CALL, BACKFILL_BUDGET_MS, BACKFILL_DEADLINE_MS, BACKFILL_PARALLEL, BACKFILL_SEEN_MS,
    isPalmKey, edgePublishableKey, palmStoreConfig, palmConfigFingerprint, createPalmStore, refusingStore, routePalmBlobs, palmOnlyBlobs, blobsForNetlify, netlifyStoreKey,
    createRouteGate, isProbeQuery, isRouteQuery, probePalmStore, routeReply, probeHeaders, resetProbesForTests, resetRouteRepliesForTests
};
