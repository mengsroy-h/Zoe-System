'use strict';

const crypto = require('crypto');
const modernBlobsEvents = new WeakMap();
const trustedRestoreIdentities = new WeakMap();

const DEFAULT_API_URL = 'https://aargus-api.ztoglobal.com/scan/get/order/detail';
const DEFAULT_BROWSER_ORIGIN = 'https://argus.ztoglobal.com';
const DEFAULT_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36';
const DEFAULT_BODY_TEMPLATE = '{"billCode":"{barcode}","countryCode":"KH"}';
const DEFAULT_QUERY_PARAM = 'billCode';
const DEFAULT_ACCEPT_LANGUAGE = 'km';

const BARCODE_RE = /^[A-Za-z0-9_-]{6,64}$/;
const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,80}$/;
const FORBIDDEN_FORWARD_HEADER_RE = /^(?:authorization|connection|content-length|cookie|host|transfer-encoding)$/i;
const FIELD_PATH_RE = /^[A-Za-z0-9_$]+(?:\.[A-Za-z0-9_$]+)*$/;
const QUERY_PARAM_RE = /^[A-Za-z0-9_.-]{1,40}$/;
const SAFE_REASON_RE = /^[A-Za-z0-9_.:@-]{1,80}$/;
const SIGNED_VALUE_RE = /^[A-Za-z0-9_.:@-]{1,40}$/;
const SIGNED_PATH_MAX = 8;
const SIGNED_VALUE_MAX = 16;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]+/g;
const SUCCESS_CODE_RE = /^(?:0+|200|success|succeed|ok|true)$/;
const LOGIN_REDIRECT_RE = /https?:\/\/[^\s"']*(?:oauth|\/login\b|\/signin\b|sso[.\/]|iam[-.])/i;

const PHONE_PATHS = ['consigneePhone', 'consigneeMobile', 'consigneeTel', 'receiverPhone', 'receiverMobile', 'recipientPhone', 'recipientMobile', 'phone', 'mobile'];
const COD_PATHS = ['agentAmount', 'codAmount', 'collectionAmount', 'codFee', 'cod'];
const DOD_PATHS = ['fcAmount', 'arrivalServiceCharge', 'dodAmount', 'arrivalCharge', 'serviceCharge', 'dod'];
const BARCODE_PATHS = ['billCode', 'waybillNo', 'waybillCode', 'mailNo', 'barcode'];

const DEFAULT_LIST_URL = 'https://aargus-api.ztoglobal.com/scan/page/scan';
const DEFAULT_LIST_SCAN_TYPE = '03';
const DEFAULT_LIST_SCAN_DESC = 'អីវ៉ាន់មកដល់|到件|arrived';
const LIST_DESC_MAX = 8;
const LIST_DESC_INVISIBLE_RE = /\p{Cf}/gu;
const LIST_SCAN_DESC_PATHS = ['scanTypeDesc', 'scanTypeName', 'scanDesc'];
const LIST_SCAN_CODE_PATHS = ['scanTypeCode', 'scanType'];
const LIST_SITE_CODE_RE = /^[A-Za-z0-9_-]{1,32}$/;
const LIST_SCAN_TYPE_RE = /^[A-Za-z0-9_-]{1,8}$/;
const LIST_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LIST_TIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/;
const LIST_RANGE_MAX_DAYS = 31;
const LIST_ROW_MAX = 200;
const LIST_CACHE_TTL_MAX_MS = 60000;
const LIST_SIGNED_CACHE_TTL_MAX_MS = 15000;
const LIST_BARCODE_PATHS = ['scanBillCode'].concat(BARCODE_PATHS);
const LIST_TIME_PATHS = ['scanTime', 'scanDate', 'createTime', 'operateTime'];
const DEFAULT_LIST_SIGNED_SCAN_TYPE = '05';
const DEFAULT_LIST_SIGNED_SCAN_DESC = 'ចុះហត្ថលេខា|签收|Signed';
const DEFAULT_LIST_RETURN_SCAN_TYPE = '-710';
const DEFAULT_LIST_SEND_SCAN_TYPE = '02';
const DEFAULT_LIST_PROBLEM_SCAN_TYPE = '30';
const DEFAULT_LIST_MISPLACED_REASONS = 'ទីតាំងមិនត្រឹមត្រូវ|地址不详|Incorrect location';
const LIST_PROBLEM_REASON_PATHS = ['problemReason'];
const LIST_SITE_NAME_PATHS = ['scanSite', 'scanSiteName'];
const LIST_ORIGIN_PATHS = ['recSite', 'customerCodeDesc'];
const LIST_ZONE_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86400000;

const FIELD_SEPARATOR = '|';
const CACHE_MAX = 200;
const NOT_FOUND_CACHE_TTL_DEFAULT_MS = 15000;
const resultCache = new Map();
const inFlight = new Map();

const COOKIE_NAME_RE = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]{1,128}$/;
const COOKIE_VALUE_RE = /^[\u0021-\u003a\u003c-\u007e]*$/;
const CONTROL_CHAR_TEST_RE = /[\u0000-\u001f\u007f]/;
const COOKIE_MAX_LENGTH = 8192;
const COOKIE_MAX_PAIRS = 64;
const SESSION_COOKIE_NAME = 'BOS-MAN-SESSION';
const COOKIE_STORE_NAME = 'zto-auth';
const COOKIE_STORE_KEY = 'cookie';
const COOKIE_CACHE_TTL_MS = 60000;
const COOKIE_STORE_TIMEOUT_MS = 3000;
const COOKIE_REVALIDATE_RETRY_MS = 10000;
const COOKIE_RENEW_MIN_GAP_MS = 60000;
const COOKIE_RENEW_WRITE_TIMEOUT_MS = 900;
const COOKIE_BUDGET_RESERVE_MS = 1200;
const COOKIE_READ_MIN_TIMEOUT_MS = 300;
const COOKIE_WRITE_MIN_TIMEOUT_MS = 200;
const COOKIE_REFRESH_RETRY_RESERVE_MS = 2500;
const COOKIE_COLD_UPSTREAM_RESERVE_MS = 1500;
const COOKIE_LIFE_KEY = 'cookie-life';
const COOKIE_LIFE_MAX = 8;
const COOKIE_LIFE_ACCEPT_GAP_MS = 600000;
const COOKIE_LIFE_RETRY_MS = 60000;
const COOKIE_LIFE_TRIES = 3;

const upstreamCookieSignal = { seenAt: 0, setCookie: false, names: [] };
const upstreamRejectSignal = { at: 0, status: 0, code: '', count: 0 };
function upstreamTimingBucket() {
    return { count: 0, totalMs: 0, lastMs: 0, maxMs: 0, timeouts: 0, at: 0 };
}
const upstreamTimingSignal = {
    detail: upstreamTimingBucket(), arrival: upstreamTimingBucket(), signed: upstreamTimingBucket(),
    palmDetail: upstreamTimingBucket(), palmSigned: upstreamTimingBucket()
};
function upstreamConnectBucket() {
    return { count: 0, timed: 0, totalMs: 0, lastMs: 0, maxMs: 0, errors: 0, at: 0 };
}
let upstreamConnectSignal = { argus: upstreamConnectBucket(), palm: upstreamConnectBucket() };
const ARGUS_UPSTREAM_HOSTS_MAX = 4;
const argusUpstreamHosts = new Set();
const argusDetailPaths = new Set();
function upstreamScanBucket() {
    return { count: 0, totalMs: 0, lastMs: 0 };
}
function upstreamScanSide() {
    return { fresh: upstreamScanBucket(), reused: upstreamScanBucket(), keepAliveSec: 0, closes: 0, at: 0 };
}
let upstreamScanSignal = { argus: upstreamScanSide(), palm: upstreamScanSide() };
const upstreamScanRequests = new WeakMap();
const freshUpstreamSockets = new WeakSet();
const UPSTREAM_KEEP_ALIVE_SEC_MAX = 86400;
const RUNTIME_REGION_RE = /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/;
const UPSTREAM_CONNECT_PENDING_MAX = 8;
const upstreamConnectStarts = new Map();
const SIGNED_MISMATCH_KEYS_MAX = 1000;
const SIGNED_MISMATCH_TEXTS_MAX = 5;
const signedMismatchSignal = { at: 0, keys: new Set(), texts: new Set() };
const PROXY_KEY_LABEL_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const PROXY_KEY_MIN_LENGTH = 16;
const PROXY_KEY_MAX_LENGTH = 4096;
const PROXY_KEYS_MAX = 64;
const DETAIL_IDENTITY_MODES = ['off', 'optional', 'require'];
const DETAIL_IDENTITY_TRANSIENT_REASONS = ['idtoken:certs', 'idtoken:supabase-unreachable'];
const DETAIL_IDENTITY_SERVER_REASONS = ['idtoken:project-unset', 'idtoken:supabase-unset'];
const DETAIL_BRANCH_VALUES_MAX = 8;
const DETAIL_BRANCH_SEEN_MAX = 8;
function detailAccessBucket() {
    return { verified: 0, missing: 0, rejected: 0, unavailable: 0, matched: 0, other: 0, branchMissing: 0, seen: new Set() };
}
let detailAccessSignal = detailAccessBucket();
const cookieState = {
    value: '', source: '', at: 0, storeReason: '', renewAt: 0, renewals: 0, authRejectedAt: 0,
    authAcceptedAt: 0,
    authIdentity: '', version: 0, storeCookie: '', storeEtag: '', storeMissing: false,
    blobSyncedAt: 0, blobRenewedAt: 0,
    renewAttemptValue: '', renewAttemptEtag: '',
    pendingRenewal: null, obsolete: new Set(), mustRevalidate: false, revalidateRetryAt: 0
};
function cookieLifeBucket() {
    return { syncedAt: 0, acceptedAt: 0, acceptWrittenAt: 0, rejectWrittenAt: 0, failedAt: 0, inFlight: false };
}
let cookieLifeState = cookieLifeBucket();
const cookieReadsInFlight = new Map();
let cookieRefreshInFlight = false;
let cookieWriteInFlight = null;
let blobsModuleForTests = null;

function setCookieLines(response) {
    const headers = response && response.headers;
    if (!headers) return [];
    if (typeof headers.getSetCookie === 'function') return headers.getSetCookie() || [];
    if (typeof headers.get === 'function') {
        const single = headers.get('set-cookie');
        if (single) return [single];
    }
    return [];
}

function parseCookieHeader(raw) {
    const text = String(raw || '').trim();
    if (!text || text.length > COOKIE_MAX_LENGTH) return null;
    if (CONTROL_CHAR_TEST_RE.test(text)) return null;
    const parts = text.split(';');
    const pairs = [];
    for (let i = 0; i < parts.length; i++) {
        const pair = parts[i].trim();
        if (!pair) continue;
        if (pairs.length >= COOKIE_MAX_PAIRS) break;
        const at = pair.indexOf('=');
        if (at < 1) continue;
        const name = pair.slice(0, at).trim();
        const value = pair.slice(at + 1);
        if (!COOKIE_NAME_RE.test(name) || !COOKIE_VALUE_RE.test(value)) continue;
        pairs.push({ name: name, value: value });
    }
    return pairs.length ? pairs : null;
}

function serializeCookiePairs(pairs) {
    return pairs.map((pair) => pair.name + '=' + pair.value).join('; ');
}

function hasSessionCookie(pairs) {
    return pairs.some((pair) => pair.name === SESSION_COOKIE_NAME && pair.value.length >= 8);
}

function sanitizeStoredCookie(raw) {
    const pairs = parseCookieHeader(raw);
    if (!pairs || !hasSessionCookie(pairs)) return '';
    return serializeCookiePairs(pairs);
}

function sanitizeEnvCookie(raw) {
    const text = String(raw || '').trim();
    if (!text || text.length > COOKIE_MAX_LENGTH) return '';
    if (CONTROL_CHAR_TEST_RE.test(text)) return '';
    return text;
}

function mergeRenewedCookie(current, lines) {
    const base = parseCookieHeader(current);
    if (!base) return '';
    const order = [];
    const byName = new Map();
    base.forEach((pair) => {
        if (!byName.has(pair.name)) order.push(pair.name);
        byName.set(pair.name, pair.value);
    });
    let changed = false;
    for (let i = 0; i < lines.length; i++) {
        const head = String(lines[i]).split(';')[0];
        const at = head.indexOf('=');
        if (at < 1) continue;
        const name = head.slice(0, at).trim();
        const value = head.slice(at + 1).trim();
        if (!value || !COOKIE_NAME_RE.test(name) || !COOKIE_VALUE_RE.test(value)) continue;
        if (byName.get(name) === value) continue;
        if (!byName.has(name)) order.push(name);
        byName.set(name, value);
        changed = true;
    }
    if (!changed) return '';
    const merged = order.slice(0, COOKIE_MAX_PAIRS)
        .map((name) => ({ name: name, value: byName.get(name) }));
    if (!hasSessionCookie(merged)) return '';
    const text = serializeCookiePairs(merged);
    return text.length > COOKIE_MAX_LENGTH ? '' : text;
}

function cookieFingerprint(cookie) {
    if (!cookie) return '';
    return crypto.createHash('sha256').update(cookie).digest('hex').slice(0, 8);
}

function cookieCredentialIdentity(cookie) {
    const value = process.env.ZTO_AUTHORIZATION || process.env.ZTO_TOKEN || cookie || '';
    return value ? crypto.createHash('sha256').update(value).digest('hex') : '';
}

function sessionCookieValue(cookie) {
    const pairs = parseCookieHeader(cookie);
    const pair = pairs && pairs.find((entry) => entry.name === SESSION_COOKIE_NAME);
    return pair ? pair.value : '';
}

function currentCookieCredential(store) {
    return { cookie: cookieState.value, source: cookieState.source, store: store, renewal: '',
        version: cookieState.version, identity: cookieCredentialIdentity(cookieState.value) };
}

function cookieSessionIsCurrent(session) {
    if (!session || session.identity !== cookieCredentialIdentity(cookieState.value)) return false;
    if (process.env.ZTO_AUTHORIZATION || process.env.ZTO_TOKEN) return !session.cookie;
    return session.cookie === cookieState.value && session.version === cookieState.version;
}

function replaceCookieValue(value) {
    if (cookieState.value === value) return;
    if (cookieState.value) cookieState.obsolete.add(cookieState.value);
    while (cookieState.obsolete.size > 32) cookieState.obsolete.delete(cookieState.obsolete.values().next().value);
    cookieState.value = value;
    cookieState.version += 1;
    cookieState.revalidateRetryAt = 0;
    cookieState.authIdentity = '';
    cookieState.authRejectedAt = 0;
    cookieState.authAcceptedAt = 0;
}

const BLOB_STAMP_MIN_MS = Date.UTC(2020, 0, 1);

function blobStamp(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < BLOB_STAMP_MIN_MS || n > Date.now() + 86400000) return 0;
    return Math.floor(n);
}

function noteBlobStamps(metadata) {
    const meta = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};
    cookieState.blobSyncedAt = blobStamp(meta.syncedAt);
    cookieState.blobRenewedAt = blobStamp(meta.renewedAt);
}

function blobStampAgeMs(stamp) {
    if (!stamp) return null;
    return Math.max(0, Date.now() - stamp);
}

function adoptStoredCookie(stored, etag, version, metadata) {
    if (version !== cookieState.version) return false;
    const pending = cookieState.pendingRenewal;
    if (pending && (stored === pending.baseCookie || pending.ancestors.has(stored))) {
        if (etag) {
            pending.baseCookie = stored;
            pending.etag = etag;
            pending.missing = false;
            cookieState.storeCookie = stored;
            cookieState.storeEtag = etag;
            cookieState.storeMissing = false;
            noteBlobStamps(metadata);
        }
        return false;
    }
    if (stored !== cookieState.value && cookieState.obsolete.has(stored) && !cookieState.mustRevalidate) return false;
    replaceCookieValue(stored);
    cookieState.source = 'blob';
    cookieState.at = Date.now();
    cookieState.storeReason = '';
    cookieState.storeCookie = stored;
    cookieState.storeEtag = etag || '';
    cookieState.storeMissing = false;
    noteBlobStamps(metadata);
    cookieState.pendingRenewal = null;
    cookieState.mustRevalidate = false;
    return true;
}

function loadBlobsModule() {
    if (blobsModuleForTests) return blobsModuleForTests;
    return require('@netlify/blobs');
}

function openCookieStore(netlifyEvent) {
    const modernBlobs = netlifyEvent && modernBlobsEvents.get(netlifyEvent);
    if (!modernBlobs && (!netlifyEvent || typeof netlifyEvent.blobs !== 'string' || !netlifyEvent.blobs)) {
        return { store: null, reason: 'no-context' };
    }
    let blobs;
    try {
        blobs = modernBlobs || loadBlobsModule();
    } catch (_) {
        return { store: null, reason: 'import' };
    }
    if (!blobs || typeof blobs.getStore !== 'function' || (!modernBlobs && typeof blobs.connectLambda !== 'function')) {
        return { store: null, reason: 'export' };
    }
    if (!modernBlobs) {
        try {
            blobs.connectLambda(netlifyEvent);
        } catch (_) {
            return { store: null, reason: 'connect' };
        }
    }
    try {
        return { store: blobs.getStore(COOKIE_STORE_NAME), reason: '' };
    } catch (_) {
        return { store: null, reason: 'getstore' };
    }
}

function settleWithin(run, timeoutMs, label) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish({ ok: false, reason: label + ':timeout' }), timeoutMs);
        let pending;
        try {
            pending = run();
        } catch (_) {
            finish({ ok: false, reason: label + ':throw' });
            return;
        }
        Promise.resolve(pending).then(
            (value) => finish({ ok: true, value: value }),
            (error) => {
                const name = error && typeof error.name === 'string' && /^[A-Za-z]{1,40}$/.test(error.name)
                    ? error.name
                    : 'error';
                finish({ ok: false, reason: label + ':' + name });
            }
        );
    });
}

function refreshCookieInBackground(store) {
    if (cookieRefreshInFlight || !store) return;
    cookieRefreshInFlight = true;
    const seen = cookieState.version;
    settleWithin(
        () => store.getWithMetadata(COOKIE_STORE_KEY, { type: 'text' }),
        COOKIE_STORE_TIMEOUT_MS,
        'read'
    ).then((read) => {
        if (!read.ok) {
            cookieState.storeReason = read.reason;
            return;
        }
        const entry = read.value;
        const stored = sanitizeStoredCookie(entry && entry.data);
        if (!stored) {
            cookieState.storeReason = entry && entry.data ? 'invalid' : 'empty';
            return;
        }
        adoptStoredCookie(stored, entry.etag, seen, entry.metadata);
    }, () => {}).then(() => {
        cookieRefreshInFlight = false;
    }, () => {
        cookieRefreshInFlight = false;
    });
}

function sharedBoundedRead(flights, key, run, timeoutMs, ceilingMs, maxFlights, label) {
    let shared = flights.get(key);
    if (!shared) {
        if (flights.size >= maxFlights) return settleWithin(run, timeoutMs, label);
        shared = settleWithin(run, ceilingMs, label);
        flights.set(key, shared);
        shared.then(() => {
            if (flights.get(key) === shared) flights.delete(key);
        });
    }
    return settleWithin(() => shared, timeoutMs, label).then((out) => out.ok ? out.value : out);
}

async function resolveCookieCredential(netlifyEvent, env, options) {
    if (env.ZTO_AUTHORIZATION || env.ZTO_TOKEN) {
        return { cookie: '', source: '', store: null, renewal: '', identity: cookieCredentialIdentity('') };
    }
    const skipCache = !!(options && options.fresh);
    const readTimeoutMs = (options && options.timeoutMs !== undefined)
        ? options.timeoutMs
        : COOKIE_STORE_TIMEOUT_MS;
    let storeWitness = null;
    const opened = openCookieStore(netlifyEvent);
    if (opened.reason) cookieState.storeReason = opened.reason;
    if (!skipCache && cookieState.value && elapsedSince(cookieState.at) < COOKIE_CACHE_TTL_MS) {
        return currentCookieCredential(opened.store);
    }
    const blocking = !!(options && options.blocking);
    if (!skipCache && cookieState.mustRevalidate && cookieState.value && opened.store && !cookieState.authRejectedAt
        && elapsedSince(cookieState.revalidateRetryAt) < COOKIE_REVALIDATE_RETRY_MS) {
        refreshCookieInBackground(opened.store);
        return currentCookieCredential(opened.store);
    }
    if (!skipCache && !blocking && !cookieState.mustRevalidate && cookieState.value && opened.store) {
        refreshCookieInBackground(opened.store);
        return currentCookieCredential(opened.store);
    }
    if (opened.store && readTimeoutMs > 0) {
        const version = cookieState.version;
        const readKey = crypto.createHash('sha256').update(JSON.stringify([
            netlifyEvent.blobs, headerOf(netlifyEvent, 'x-nf-site-id'), headerOf(netlifyEvent, 'x-nf-deploy-id'), version
        ])).digest('hex');
        const read = skipCache
            ? await settleWithin(() => opened.store.getWithMetadata(COOKIE_STORE_KEY, { type: 'text' }), readTimeoutMs, 'read')
            : await sharedBoundedRead(cookieReadsInFlight, readKey,
                () => opened.store.getWithMetadata(COOKIE_STORE_KEY, { type: 'text' }),
                readTimeoutMs, COOKIE_STORE_TIMEOUT_MS, CACHE_MAX, 'read');
        if (version !== cookieState.version) return currentCookieCredential(opened.store);
        if (read.ok) {
            const entry = read.value;
            const stored = sanitizeStoredCookie(entry && entry.data);
            if (stored) {
                adoptStoredCookie(stored, entry.etag, version, entry.metadata);
                return currentCookieCredential(opened.store);
            }
            storeWitness = { cookie: entry && typeof entry.data === 'string' ? entry.data : '',
                etag: entry && typeof entry.etag === 'string' ? entry.etag : '', missing: entry === null };
            cookieState.storeReason = entry && entry.data ? 'invalid' : 'empty';
        } else {
            cookieState.storeReason = read.reason;
        }
    }
    if (opened.store && !(readTimeoutMs > 0)) cookieState.storeReason = 'budget';
    if (cookieState.value && (!cookieState.mustRevalidate || (opened.store && !storeWitness && !cookieState.authRejectedAt))) {
        if (cookieState.mustRevalidate) cookieState.revalidateRetryAt = Date.now();
        return currentCookieCredential(opened.store);
    }
    const envCookie = sanitizeEnvCookie(env.ZTO_COOKIE);
    replaceCookieValue(envCookie);
    cookieState.source = envCookie ? 'env' : '';
    cookieState.at = envCookie ? Date.now() : 0;
    cookieState.storeCookie = storeWitness ? storeWitness.cookie : '';
    cookieState.storeEtag = storeWitness ? storeWitness.etag : '';
    cookieState.storeMissing = !!(storeWitness && storeWitness.missing);
    noteBlobStamps(null);
    cookieState.pendingRenewal = null;
    cookieState.mustRevalidate = false;
    return currentCookieCredential(opened.store);
}

function cookieLifeEntries(raw) {
    let parsed = null;
    try {
        parsed = JSON.parse(String(raw || ''));
    } catch (_) {
        parsed = null;
    }
    const lives = parsed && Array.isArray(parsed.lives) ? parsed.lives : [];
    const bySync = new Map();
    for (let i = 0; i < lives.length && i < COOKIE_LIFE_MAX * 4; i++) {
        const entry = lives[i];
        if (!entry || typeof entry !== 'object') continue;
        const syncedAt = blobStamp(entry.s);
        if (!syncedAt) continue;
        const acceptedAt = blobStamp(entry.a);
        const rejectedAt = blobStamp(entry.r);
        const prior = bySync.get(syncedAt) || { s: syncedAt, a: 0, r: 0 };
        bySync.set(syncedAt, {
            s: syncedAt,
            a: Math.max(prior.a, acceptedAt >= syncedAt ? acceptedAt : 0),
            r: Math.max(prior.r, rejectedAt >= syncedAt ? rejectedAt : 0)
        });
    }
    return Array.from(bySync.values()).sort((x, y) => x.s - y.s).slice(-COOKIE_LIFE_MAX);
}

function cookieLifeText(raw, update) {
    const prior = cookieLifeEntries(raw);
    const merged = prior.filter((entry) => entry.s !== update.s);
    const same = prior.find((entry) => entry.s === update.s);
    merged.push({ s: update.s, a: Math.max(update.a, same ? same.a : 0), r: Math.max(update.r, same ? same.r : 0) });
    return JSON.stringify({ v: 1, lives: merged.sort((x, y) => x.s - y.s).slice(-COOKIE_LIFE_MAX) });
}

function cookieLifeUpdate(session, rejected) {
    if (!session || !session.store || !session.cookie || cookieState.source !== 'blob') return null;
    if (!cookieSessionIsCurrent(session)) return null;
    const syncedAt = cookieState.blobSyncedAt;
    if (!syncedAt) return null;
    const life = cookieLifeState;
    if (life.syncedAt !== syncedAt) {
        life.syncedAt = syncedAt;
        life.acceptedAt = 0;
        life.acceptWrittenAt = 0;
        life.rejectWrittenAt = 0;
    }
    const now = Date.now();
    if (!rejected) life.acceptedAt = now;
    if (life.inFlight || elapsedSince(life.failedAt) < COOKIE_LIFE_RETRY_MS) return null;
    if (rejected) {
        if (life.rejectWrittenAt && life.rejectWrittenAt >= life.acceptedAt) return null;
        return { store: session.store, rejected: true, at: now, entry: { s: syncedAt, a: life.acceptedAt, r: now } };
    }
    const due = !life.acceptWrittenAt || life.rejectWrittenAt > life.acceptWrittenAt
        || elapsedSince(life.acceptWrittenAt) >= COOKIE_LIFE_ACCEPT_GAP_MS;
    return due ? { store: session.store, rejected: false, at: now, entry: { s: syncedAt, a: now, r: 0 } } : null;
}

async function writeCookieLife(update, timeoutMs) {
    if (!update || !(timeoutMs > 0)) return;
    const life = cookieLifeState;
    life.inFlight = true;
    const run = async () => {
        for (let attempt = 0; attempt < COOKIE_LIFE_TRIES; attempt++) {
            const entry = await update.store.getWithMetadata(COOKIE_LIFE_KEY, { type: 'text' });
            const etag = entry && typeof entry.etag === 'string' ? entry.etag : '';
            if (entry && !etag) return false;
            const next = cookieLifeText(entry && entry.data, update.entry);
            const result = await update.store.set(COOKIE_LIFE_KEY, next, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
            if (result && result.modified === true) return true;
            if (!result || result.modified !== false) return false;
        }
        return false;
    };
    const write = await settleWithin(run, timeoutMs, 'life');
    life.inFlight = false;
    if (life.syncedAt !== update.entry.s) return;
    if (!write.ok || write.value !== true) {
        life.failedAt = Date.now();
        return;
    }
    life.failedAt = 0;
    if (update.rejected) life.rejectWrittenAt = update.at;
    else life.acceptWrittenAt = update.at;
}

function cookieLifeView(raw) {
    const now = Date.now();
    return cookieLifeEntries(raw).reverse().map((entry) => ({
        syncAgeMs: Math.max(0, now - entry.s),
        aliveMs: entry.a ? entry.a - entry.s : null,
        rejectedAfterMs: entry.r ? entry.r - entry.s : null,
        idleMs: entry.r && entry.a && entry.r > entry.a ? entry.r - entry.a : null,
        ended: entry.r > entry.a
    }));
}

function readCookieLife(netlifyEvent) {
    const opened = openCookieStore(netlifyEvent);
    if (!opened.store) return Promise.resolve(null);
    return settleWithin(() => opened.store.getWithMetadata(COOKIE_LIFE_KEY, { type: 'text' }), COOKIE_STORE_TIMEOUT_MS, 'life')
        .then((read) => (read.ok ? cookieLifeView(read.value && read.value.data) : null));
}

function invalidateCookieCache(session) {
    if (session && !cookieSessionIsCurrent(session)) return;
    cookieState.at = 0;
    cookieState.mustRevalidate = true;
    cookieState.revalidateRetryAt = 0;
}

function noteCookieRejected(session) {
    if (!cookieSessionIsCurrent(session)) return;
    cookieState.authIdentity = session.identity;
    cookieState.authRejectedAt = Date.now();
    if (cookieState.pendingRenewal && cookieState.pendingRenewal.value === session.cookie) cookieState.pendingRenewal = null;
}

function noteCookieAccepted(session) {
    if (!cookieSessionIsCurrent(session)) return;
    cookieState.authIdentity = session.identity;
    cookieState.authRejectedAt = 0;
    cookieState.authAcceptedAt = Date.now();
}

function noteCookieRenewal(session, response) {
    if (!session || !session.store || !session.cookie) return;
    const lines = setCookieLines(response);
    if (!lines.length) return;
    const merged = mergeRenewedCookie(session.renewal || session.cookie, lines);
    if (!merged) return;
    session.renewal = merged === session.cookie ? '' : merged;
}

function adoptRenewedCookie(session, merged) {
    if (!merged || !cookieSessionIsCurrent(session)) return;
    const pending = cookieState.pendingRenewal;
    const baseCookie = pending ? pending.baseCookie : cookieState.storeCookie;
    const etag = pending ? pending.etag : cookieState.storeEtag;
    const ancestors = new Set(pending ? pending.ancestors : []);
    ancestors.add(session.cookie);
    while (ancestors.size > 32) ancestors.delete(ancestors.values().next().value);
    replaceCookieValue(merged);
    session.cookie = merged;
    session.version = cookieState.version;
    session.identity = cookieCredentialIdentity(merged);
    cookieState.pendingRenewal = { value: merged, baseCookie: baseCookie, etag: etag,
        missing: cookieState.storeMissing, version: cookieState.version, ancestors: ancestors };
}

async function flushCookieRenewal(session, timeoutMs) {
    if (!session || !session.store) return;
    const budgetedMs = timeoutMs === undefined ? COOKIE_RENEW_WRITE_TIMEOUT_MS : timeoutMs;
    if (session.renewal) {
        const merged = session.renewal;
        session.renewal = '';
        adoptRenewedCookie(session, merged);
    }
    const pending = cookieState.pendingRenewal;
    if (!pending || !(budgetedMs > 0) || cookieWriteInFlight) return;
    const criticalRotation = sessionCookieValue(pending.value) !== sessionCookieValue(pending.baseCookie);
    const sameAttempt = pending.value === cookieState.renewAttemptValue && pending.etag === cookieState.renewAttemptEtag;
    if (elapsedSince(cookieState.renewAt) < COOKIE_RENEW_MIN_GAP_MS && (!criticalRotation || sameAttempt)) return;
    if (!pending.etag && !pending.missing) {
        cookieState.storeReason = 'write:no-etag';
        return;
    }
    cookieState.renewAt = Date.now();
    cookieState.renewAttemptValue = pending.value;
    cookieState.renewAttemptEtag = pending.etag;
    const baseCookie = pending.baseCookie;
    const baseEtag = pending.etag;
    const renewedAt = Date.now();
    const metadata = cookieState.blobSyncedAt ? { syncedAt: cookieState.blobSyncedAt, renewedAt: renewedAt } : { renewedAt: renewedAt };
    const options = baseEtag ? { onlyIfMatch: baseEtag, metadata: metadata } : { onlyIfNew: true, metadata: metadata };
    const run = Promise.resolve().then(() => session.store.set(COOKIE_STORE_KEY, pending.value, options)).then((result) => {
        if (cookieState.storeCookie !== baseCookie || cookieState.storeEtag !== baseEtag) return;
        if (!result || result.modified !== true || typeof result.etag !== 'string' || !result.etag) {
            cookieState.storeReason = result && result.modified === false ? 'write:conflict' : 'write:unconfirmed';
            cookieState.at = 0;
            cookieState.mustRevalidate = true;
            cookieState.revalidateRetryAt = 0;
            return;
        }
        cookieState.storeCookie = pending.value;
        cookieState.storeEtag = result.etag;
        cookieState.storeMissing = false;
        noteBlobStamps(metadata);
        const current = cookieState.pendingRenewal;
        if (current === pending) cookieState.pendingRenewal = null;
        else if (current && current.baseCookie === baseCookie && current.etag === baseEtag) {
            current.baseCookie = pending.value;
            current.etag = result.etag;
            current.missing = false;
        }
        cookieState.source = 'blob';
        if (cookieState.value === pending.value) cookieState.at = Date.now();
        cookieState.storeReason = '';
        cookieState.renewals += 1;
    });
    cookieWriteInFlight = run;
    const write = await settleWithin(() => run, budgetedMs, 'write');
    if (cookieWriteInFlight === run) cookieWriteInFlight = null;
    if (!write.ok) {
        if (cookieState.pendingRenewal && cookieState.pendingRenewal.baseCookie === baseCookie) cookieState.storeReason = write.reason;
    }
}

function noteUpstreamSetCookie(response) {
    try {
        const lines = setCookieLines(response);
        upstreamCookieSignal.seenAt = Date.now();
        upstreamCookieSignal.setCookie = lines.length > 0;
        upstreamCookieSignal.names = lines
            .map((line) => String(line).split('=')[0].trim())
            .filter((name) => COOKIE_NAME_RE.test(name))
            .slice(0, 12);
    } catch (_) {}
}

class ZtoConfigError extends Error {
    constructor(reason) {
        super('ZTO_CONFIG_INVALID');
        this.name = 'ZtoConfigError';
        this.reason = String(reason || '');
    }
}

function elapsedSince(mark) {
    if (!mark) return Infinity;
    const delta = Date.now() - mark;
    return delta < 0 ? Infinity : delta;
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function json(statusCode, body) {
    return {
        statusCode,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer'
        },
        body: JSON.stringify(body)
    };
}

function timingSafeEqualText(left, right) {
    const a = Buffer.from(String(left || ''));
    const b = Buffer.from(String(right || ''));
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

function readProxyKeys(env) {
    const out = { keys: [], invalid: 0 };
    const legacy = String((env && env.ZTO_PROXY_KEY) || '');
    if (legacy) out.keys.push({ label: 'default', key: legacy });
    const raw = String((env && env.ZTO_PROXY_KEYS) || '').trim();
    if (!raw) return out;
    const labels = new Set(out.keys.map((entry) => entry.label));
    const values = new Set(out.keys.map((entry) => entry.key));
    raw.split(/[\s,;]+/).filter(Boolean).forEach((part) => {
        const at = part.indexOf('=');
        const label = at > 0 ? part.slice(0, at).toLowerCase() : '';
        const key = at > 0 ? part.slice(at + 1) : '';
        if (!PROXY_KEY_LABEL_RE.test(label) || key.length < PROXY_KEY_MIN_LENGTH || key.length > PROXY_KEY_MAX_LENGTH
            || labels.has(label) || values.has(key) || out.keys.length >= PROXY_KEYS_MAX) {
            out.invalid++;
            return;
        }
        labels.add(label);
        values.add(key);
        out.keys.push({ label: label, key: key });
    });
    return out;
}

function matchProxyKey(keys, supplied) {
    let label = '';
    keys.forEach((entry) => {
        if (timingSafeEqualText(entry.key, supplied) && !label) label = entry.label;
    });
    return label;
}

function readDetailIdentity(env) {
    const raw = String((env && env.ZTO_DETAIL_IDENTITY) || '').trim().toLowerCase();
    if (!raw) return 'off';
    if (DETAIL_IDENTITY_MODES.indexOf(raw) === -1) throw new ZtoConfigError('detail-identity:invalid');
    return raw;
}

function readDetailBranchPaths(env) {
    const raw = String((env && env.ZTO_DETAIL_BRANCH_PATHS) || '').trim();
    if (!raw || /^off$/i.test(raw)) return [];
    return readFieldPaths(raw, [], 'branch');
}

function boundedInteger(value, fallback, min, max) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, Math.round(parsed)));
}

function boolEnv(value, fallback) {
    const text = String(value === undefined || value === null ? '' : value).trim();
    if (!text) return fallback;
    if (/^(?:1|true|yes|on)$/i.test(text)) return true;
    if (/^(?:0|false|no|off)$/i.test(text)) return false;
    return fallback;
}

function parseExtraHeaders(raw) {
    if (!raw) return {};
    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch (_) {
        throw new ZtoConfigError('headers:invalid-json');
    }
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
        throw new ZtoConfigError('headers:not-object');
    }
    const safe = {};
    Object.keys(parsed).forEach((name) => {
        if (HEADER_NAME_RE.test(name) && !FORBIDDEN_FORWARD_HEADER_RE.test(name) && typeof parsed[name] === 'string') {
            safe[name] = parsed[name];
        }
    });
    return safe;
}

function readFieldPaths(raw, defaults, label) {
    const text = String(raw || '').trim();
    if (!text) return defaults;
    const parts = text.split(',').map((part) => part.trim()).filter(Boolean);
    if (!parts.length) return defaults;
    parts.forEach((part) => {
        if (part.length > 120 || !FIELD_PATH_RE.test(part)) throw new ZtoConfigError('field:' + label);
    });
    const merged = parts.slice();
    defaults.forEach((part) => { if (merged.indexOf(part) === -1) merged.push(part); });
    return merged.slice(0, 24);
}

function readSignedConfig(env) {
    const out = { paths: [], values: [], reason: '' };
    const rawPaths = String(env.ZTO_FIELD_SIGNED || '').trim();
    const rawValues = String(env.ZTO_SIGNED_VALUES || '').trim();
    if (!rawPaths && !rawValues) return out;
    if (!rawPaths || !rawValues) {
        out.reason = rawPaths ? 'values:missing' : 'paths:missing';
        return out;
    }
    const paths = rawPaths.split(',').map((part) => part.trim()).filter(Boolean);
    if (!paths.length || paths.length > SIGNED_PATH_MAX
        || paths.some((part) => part.length > 120 || !FIELD_PATH_RE.test(part))) {
        out.reason = 'paths:invalid';
        return out;
    }
    const values = rawValues.split(',').map((part) => part.trim().toLowerCase()).filter(Boolean);
    if (!values.length || values.length > SIGNED_VALUE_MAX
        || values.some((part) => !SIGNED_VALUE_RE.test(part))) {
        out.reason = 'values:invalid';
        return out;
    }
    out.paths = paths;
    out.values = values;
    return out;
}

function readListConfig(env) {
    const out = {
        enabled: false, url: null, scanType: DEFAULT_LIST_SCAN_TYPE,
        pageSize: 100, maxPages: 3, reason: '', fingerprint: '', scanDesc: '', scanDescs: [],
        signedType: '', signedDesc: '', signedDescs: [], signedReason: '', returnType: '', returnReason: '', sendType: '', sendReason: '',
        problemType: '', problemConfigReason: '', misplacedReasons: []
    };
    let url;
    try {
        url = new URL(String(env.ZTO_LIST_URL || '').trim() || DEFAULT_LIST_URL);
    } catch (_) {
        out.reason = 'url:invalid';
        return out;
    }
    if (url.protocol !== 'https:') { out.reason = 'url:invalid'; return out; }
    const scanType = String(env.ZTO_LIST_SCAN_TYPE || '').trim() || DEFAULT_LIST_SCAN_TYPE;
    if (!LIST_SCAN_TYPE_RE.test(scanType)) { out.reason = 'scan-type:invalid'; return out; }
    out.enabled = true;
    out.url = url;
    out.scanType = scanType;
    out.scanDescs = readListDescs(env.ZTO_LIST_SCAN_DESC, DEFAULT_LIST_SCAN_DESC);
    out.scanDesc = out.scanDescs.join('|');
    out.pageSize = boundedInteger(env.ZTO_LIST_PAGE_SIZE, 100, 10, 100);
    out.maxPages = boundedInteger(env.ZTO_LIST_MAX_PAGES, 3, 1, 20);
    readListSignedConfig(env, out);
    readListReturnConfig(env, out);
    readListSendConfig(env, out);
    readListProblemConfig(env, out);
    out.fingerprint = crypto.createHash('sha256')
        .update(url.href).update(FIELD_SEPARATOR)
        .update(scanType).update(FIELD_SEPARATOR)
        .update(out.scanDesc).update(FIELD_SEPARATOR)
        .update(String(out.pageSize)).update(FIELD_SEPARATOR)
        .update(out.signedType).update(FIELD_SEPARATOR)
        .update(out.signedDesc).update(FIELD_SEPARATOR)
        .update(out.returnType).update(FIELD_SEPARATOR)
        .update(out.sendType).update(FIELD_SEPARATOR)
        .update(out.problemType).update(FIELD_SEPARATOR)
        .update(out.misplacedReasons.join('|'))
        .digest('base64url')
        .slice(0, 16);
    return out;
}

function readListDescs(raw, fallback) {
    const text = raw === undefined ? fallback : String(raw).trim();
    if (!text || /^off$/i.test(text)) return [];
    const out = [];
    for (const part of text.split('|')) {
        const desc = scanDescKey(part);
        if (desc && out.indexOf(desc) < 0) out.push(desc);
        if (out.length >= LIST_DESC_MAX) break;
    }
    return out;
}

function scanDescKey(text) {
    return String(text || '').replace(LIST_DESC_INVISIBLE_RE, '').trim();
}

function readListSignedConfig(env, out) {
    out.signedType = '';
    out.signedReason = '';
    out.signedDescs = readListDescs(env.ZTO_LIST_SIGNED_SCAN_DESC, DEFAULT_LIST_SIGNED_SCAN_DESC);
    out.signedDesc = out.signedDescs.join('|');
    const raw = String(env.ZTO_LIST_SIGNED_SCAN_TYPE || '').trim();
    if (/^off$/i.test(raw)) { out.signedReason = 'signed:off'; return; }
    const type = raw || DEFAULT_LIST_SIGNED_SCAN_TYPE;
    if (!LIST_SCAN_TYPE_RE.test(type)) { out.signedReason = 'signed-type:invalid'; return; }
    if (type === out.scanType) { out.signedReason = 'signed-type:same'; return; }
    out.signedType = type;
}

function readListReturnConfig(env, out) {
    out.returnType = '';
    out.returnReason = '';
    const raw = String(env.ZTO_LIST_RETURN_SCAN_TYPE || '').trim();
    if (/^off$/i.test(raw)) { out.returnReason = 'returned:off'; return; }
    const type = raw || DEFAULT_LIST_RETURN_SCAN_TYPE;
    if (!LIST_SCAN_TYPE_RE.test(type)) { out.returnReason = 'returned-type:invalid'; return; }
    if (type === out.scanType || type === out.signedType) { out.returnReason = 'returned-type:same'; return; }
    out.returnType = type;
}

function readListSendConfig(env, out) {
    out.sendType = '';
    out.sendReason = '';
    const raw = String(env.ZTO_LIST_SEND_SCAN_TYPE || '').trim();
    if (/^off$/i.test(raw)) { out.sendReason = 'sent:off'; return; }
    const type = raw || DEFAULT_LIST_SEND_SCAN_TYPE;
    if (!LIST_SCAN_TYPE_RE.test(type)) { out.sendReason = 'sent-type:invalid'; return; }
    if (type === out.scanType || type === out.signedType || type === out.returnType) { out.sendReason = 'sent-type:same'; return; }
    out.sendType = type;
}

function readListProblemConfig(env, out) {
    out.problemType = '';
    out.problemConfigReason = '';
    out.misplacedReasons = readListDescs(env.ZTO_LIST_MISPLACED_REASONS, DEFAULT_LIST_MISPLACED_REASONS);
    const raw = String(env.ZTO_LIST_PROBLEM_SCAN_TYPE || '').trim();
    if (/^off$/i.test(raw)) { out.problemConfigReason = 'problem:off'; return; }
    if (!out.misplacedReasons.length) { out.problemConfigReason = 'problem:reasons-off'; return; }
    const type = raw || DEFAULT_LIST_PROBLEM_SCAN_TYPE;
    if (!LIST_SCAN_TYPE_RE.test(type)) { out.problemConfigReason = 'problem-type:invalid'; return; }
    if (type === out.scanType || type === out.signedType || type === out.returnType || type === out.sendType) {
        out.problemConfigReason = 'problem-type:same';
        return;
    }
    out.problemType = type;
}

const ID_TOKEN_HEADER = 'x-zoe-id-token';
const FIREBASE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const FIREBASE_CERTS_TTL_MS = 60 * 60 * 1000;
const FIREBASE_CERTS_MIN_TIMEOUT_MS = 1200;
const FIREBASE_CERTS_MAX_TIMEOUT_MS = 3000;
const ID_TOKEN_SKEW_MS = 60 * 1000;
const PROJECT_ID_RE = /^[a-z0-9][a-z0-9-]{2,62}$/;
const PROJECT_ID_MAX = 1024;
const PROJECT_BRANCHES_MAX = 16;
const SITE_EMAIL_PREFIX_RE = /^[a-z0-9-]{1,32}$/;
const SITE_EMAIL_PREFIX_DEFAULT = 'zoew';

const certsState = { at: 0, keys: null, inFlight: null };

const SUPABASE_ACCOUNT_CACHE_MAX = 500;
const supabaseAccountInFlight = new Map();

function readSupabaseIdentity(env) {
    const rawUrl = String((env && env.SUPABASE_URL) || '').trim();
    const key = String((env && env.SUPABASE_PUBLISHABLE_KEY) || '').trim();
    if (!rawUrl || !key || /^sb_secret_/i.test(key)) return null;
    let url;
    try { url = new URL(rawUrl); } catch (_) { return null; }
    const local = url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
    if (url.protocol !== 'https:' && !local) return null;
    if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) return null;
    return { base: url.origin, issuer: url.origin + '/auth/v1', key: key };
}

function tokenIssuer(token) {
    const parsed = decodeIdToken(token);
    return parsed && typeof parsed.payload.iss === 'string' ? parsed.payload.iss : '';
}

const KEPT_SOCKET_CLOSED_CODES = new Set(['UND_ERR_SOCKET', 'ECONNRESET', 'EPIPE']);

function keptSocketClosed(error) {
    return !!error && error.name !== 'AbortError' && KEPT_SOCKET_CLOSED_CODES.has(String((error.cause && error.cause.code) || ''));
}

async function verifySupabaseToken(token, identity, timeoutMs) {
    const parsed = decodeIdToken(token);
    if (!parsed) return { ok: false, reason: 'idtoken:malformed' };
    if (parsed.payload.iss !== identity.issuer) return { ok: false, reason: 'idtoken:iss' };
    const now = Date.now();
    const exp = Number(parsed.payload.exp) * 1000;
    if (!Number.isFinite(exp) || exp + ID_TOKEN_SKEW_MS < now) return { ok: false, reason: 'idtoken:expired' };
    if (parsed.payload.role !== 'authenticated' || typeof parsed.payload.sub !== 'string' || !parsed.payload.sub) {
        return { ok: false, reason: 'idtoken:sub' };
    }
    const flightKey = crypto.createHash('sha256').update(JSON.stringify([identity.issuer, identity.key, token])).digest('hex');
    const out = await sharedBoundedRead(supabaseAccountInFlight, flightKey, async () => {
        const init = {
            method: 'POST',
            headers: { apikey: identity.key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: '{}'
        };
        const kept = require('./zto-palm').ztoDispatcher();
        let res;
        for (let attempt = 0; attempt < 2 && !res; attempt++) {
            try {
                res = await fetch(identity.base + '/rest/v1/rpc/my_account', kept ? Object.assign({}, init, { dispatcher: kept }) : init);
            } catch (error) {
                if (attempt > 0 || !keptSocketClosed(error)) throw error;
            }
        }
        if (!res) throw new Error('supabase:http');
        if (res.status === 401 || res.status === 403) return { denied: true };
        if (!res.ok) throw new Error('supabase:http');
        return { rows: await res.json() };
    }, timeoutMs, FIREBASE_CERTS_MAX_TIMEOUT_MS, SUPABASE_ACCOUNT_CACHE_MAX, 'supabase');
    if (!out.ok || !out.value) return { ok: false, reason: 'idtoken:supabase-unreachable' };
    let verdict;
    if (out.value.denied) {
        verdict = { ok: false, reason: 'idtoken:signature' };
    } else {
        const rows = Array.isArray(out.value.rows) ? out.value.rows : [];
        const row = rows.length === 1 && rows[0] && typeof rows[0] === 'object' ? rows[0] : null;
        if (!row) verdict = { ok: false, reason: 'site:no-account' };
        else if (row.status !== 'active') verdict = { ok: false, reason: 'site:tenant-' + (row.status === 'expired' ? 'expired' : 'revoked') };
        else verdict = { ok: true, siteCode: typeof row.branch_code === 'string' ? row.branch_code : '', reason: '' };
    }
    return verdict;
}

async function resolveListIdentity(idToken, config, startedAt, env) {
    const supabase = readSupabaseIdentity(env);
    const issuer = idToken ? tokenIssuer(idToken) : '';
    if (supabase && issuer === supabase.issuer) {
        const auth = await verifySupabaseToken(idToken, supabase, certsTimeoutMs(config, startedAt));
        return { auth: auth, site: auth.ok ? listSiteCodeOf(auth.siteCode) : { code: '', reason: auth.reason }, binding: 'server' };
    }
    if (!supabase && /\/auth\/v1$/.test(issuer)) {
        const auth = { ok: false, reason: 'idtoken:supabase-unset' };
        return { auth: auth, site: { code: '', reason: auth.reason }, binding: '' };
    }
    const projects = readProjectEntries(env);
    const auth = await verifyIdToken(idToken, projects.ids, certsTimeoutMs(config, startedAt));
    if (!auth.ok) return { auth: auth, site: { code: '', reason: auth.reason }, binding: '' };
    const site = listSiteCodeOf(siteCodeFromEmail(auth.email, siteEmailPrefix(env)));
    const bound = projects.branches[auth.aud];
    if (!bound) return { auth: auth, site: site, binding: 'unbound' };
    if (site.code && bound.indexOf(site.code.toLowerCase()) === -1) {
        return { auth: auth, site: { code: '', reason: 'site:project-branch' }, binding: 'mismatch' };
    }
    return { auth: auth, site: site, binding: 'bound', branches: bound.slice() };
}

function readProjectEntries(env) {
    const none = { ids: [], branches: {} };
    const raw = String((env && env.FIREBASE_PROJECT_IDS) || '').trim();
    if (!raw) return none;
    const parts = raw.split(',').map((part) => part.trim().toLowerCase()).filter(Boolean);
    const ids = [];
    const branches = Object.create(null);
    const denied = new Set();
    parts.forEach((part) => {
        const cut = part.indexOf(':');
        const id = cut === -1 ? part : part.slice(0, cut);
        if (!PROJECT_ID_RE.test(id) || denied.has(id)) return;
        const codes = cut === -1 ? [] : part.slice(cut + 1).split('|').map((code) => code.trim());
        const merged = Array.from(new Set((branches[id] || []).concat(codes)));
        if (codes.length > PROJECT_BRANCHES_MAX || codes.some((code) => !LIST_SITE_CODE_RE.test(code)) || merged.length > PROJECT_BRANCHES_MAX) {
            denied.add(id);
            const at = ids.indexOf(id);
            if (at !== -1) ids.splice(at, 1);
            delete branches[id];
            return;
        }
        if (ids.indexOf(id) === -1) {
            if (ids.length >= PROJECT_ID_MAX) return;
            ids.push(id);
        }
        if (cut === -1) return;
        const list = branches[id] || (branches[id] = []);
        codes.forEach((code) => { if (list.indexOf(code) === -1) list.push(code); });
    });
    return { ids: ids, branches: branches };
}

function siteEmailPrefix(env) {
    const raw = String((env && env.ZTO_SITE_EMAIL_PREFIX) || '').trim().toLowerCase();
    return SITE_EMAIL_PREFIX_RE.test(raw) ? raw : SITE_EMAIL_PREFIX_DEFAULT;
}

function siteCodeFromEmail(email, prefix) {
    const text = String(email || '').trim().toLowerCase();
    const re = new RegExp('@' + prefix + '([0-9]{1,32})\\.com$');
    const hit = re.exec(text);
    return hit ? hit[1] : '';
}

function b64urlBuf(text) {
    const raw = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*$/.test(raw)) return null;
    const pad = raw.length % 4;
    try { return Buffer.from(raw + (pad ? '===='.slice(pad) : ''), 'base64'); } catch (_) { return null; }
}

function decodeIdToken(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const headBuf = b64urlBuf(parts[0]);
    const bodyBuf = b64urlBuf(parts[1]);
    const sig = b64urlBuf(parts[2]);
    if (!headBuf || !bodyBuf || !sig || !sig.length) return null;
    let header, payload;
    try {
        header = JSON.parse(headBuf.toString('utf8'));
        payload = JSON.parse(bodyBuf.toString('utf8'));
    } catch (_) { return null; }
    if (!header || typeof header !== 'object' || Array.isArray(header)) return null;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return { header: header, payload: payload, signed: parts[0] + '.' + parts[1], signature: sig };
}

async function firebaseCerts(timeoutMs) {
    if (certsState.keys && elapsedSince(certsState.at) < FIREBASE_CERTS_TTL_MS) return certsState.keys;
    if (!certsState.inFlight) {
        certsState.inFlight = (async () => {
            const out = await settleWithin(async () => {
                const res = await fetch(FIREBASE_CERTS_URL, { method: 'GET' });
                if (!res || !res.ok) throw new Error('certs:http');
                return await res.json();
            }, FIREBASE_CERTS_MAX_TIMEOUT_MS, 'certs');
            certsState.inFlight = null;
            if (!out.ok || !out.value || typeof out.value !== 'object') return certsState.keys;
            const keys = {};
            Object.keys(out.value).forEach((kid) => {
                const pem = out.value[kid];
                if (typeof pem === 'string' && pem.indexOf('BEGIN CERTIFICATE') !== -1) keys[kid] = pem;
            });
            if (!Object.keys(keys).length) return certsState.keys;
            certsState.keys = keys;
            certsState.at = Date.now();
            return keys;
        })();
    }
    const flight = certsState.inFlight;
    const out = await settleWithin(() => flight, timeoutMs, 'certs');
    return out.ok ? out.value : certsState.keys;
}

async function verifyIdToken(token, projectIds, timeoutMs, readCerts) {
    if (!token) return { ok: false, reason: 'idtoken:missing' };
    if (!projectIds.length) return { ok: false, reason: 'idtoken:project-unset' };
    const parsed = decodeIdToken(token);
    if (!parsed) return { ok: false, reason: 'idtoken:malformed' };
    if (parsed.header.alg !== 'RS256') return { ok: false, reason: 'idtoken:alg' };
    const kid = typeof parsed.header.kid === 'string' ? parsed.header.kid : '';
    if (!kid) return { ok: false, reason: 'idtoken:kid' };

    const aud = typeof parsed.payload.aud === 'string' ? parsed.payload.aud.toLowerCase() : '';
    if (!aud || projectIds.indexOf(aud) === -1) return { ok: false, reason: 'idtoken:aud' };
    if (parsed.payload.iss !== 'https://securetoken.google.com/' + aud) return { ok: false, reason: 'idtoken:iss' };

    const now = Date.now();
    const exp = Number(parsed.payload.exp) * 1000;
    const iat = Number(parsed.payload.iat) * 1000;
    if (!Number.isFinite(exp) || exp + ID_TOKEN_SKEW_MS < now) return { ok: false, reason: 'idtoken:expired' };
    if (!Number.isFinite(iat) || iat - ID_TOKEN_SKEW_MS > now) return { ok: false, reason: 'idtoken:future' };
    if (typeof parsed.payload.sub !== 'string' || !parsed.payload.sub) return { ok: false, reason: 'idtoken:sub' };

    const keys = await (readCerts ? readCerts(timeoutMs) : firebaseCerts(timeoutMs));
    if (!keys) return { ok: false, reason: 'idtoken:certs' };
    const pem = keys[kid];
    if (!pem) return { ok: false, reason: 'idtoken:kid-unknown' };

    let good = false;
    try {
        good = crypto.verify('RSA-SHA256', Buffer.from(parsed.signed), crypto.createPublicKey(pem), parsed.signature);
    } catch (_) { good = false; }
    if (!good) return { ok: false, reason: 'idtoken:signature' };

    const email = typeof parsed.payload.email === 'string' ? parsed.payload.email : '';
    return { ok: true, email: email, aud: aud, uid: parsed.payload.sub,
        expiresAt: exp, authTime: Number(parsed.payload.auth_time) * 1000, reason: '' };
}

function listSiteCodeOf(raw) {
    const text = String(raw === undefined || raw === null ? '' : raw).trim();
    if (!text) return { code: '', reason: 'site:missing' };
    if (!LIST_SITE_CODE_RE.test(text)) return { code: '', reason: 'site:invalid' };
    return { code: text, reason: '' };
}

function listDateIsValid(text) {
    if (!LIST_DATE_RE.test(text)) return false;
    const at = Date.parse(text + 'T00:00:00Z');
    if (!Number.isFinite(at)) return false;
    return new Date(at).toISOString().slice(0, 10) === text;
}

function listRange(fromText, toText) {
    const from = String(fromText || '').trim();
    const to = String(toText || '').trim();
    if (!listDateIsValid(from) || !listDateIsValid(to)) return null;
    const a = Date.parse(from + 'T00:00:00Z');
    const b = Date.parse(to + 'T00:00:00Z');
    if (b < a) return null;
    if ((b - a) / 86400000 > LIST_RANGE_MAX_DAYS - 1) return null;
    return { from: from, to: to, start: from + ' 00:00:00', end: to + ' 23:59:59' };
}

function listTodayKey() {
    return new Date(Date.now() + LIST_ZONE_OFFSET_MS).toISOString().slice(0, 10);
}

function listSignedRange(range) {
    const today = listTodayKey();
    const to = range.to > today ? range.to : today;
    const earliest = new Date(Date.parse(to + 'T00:00:00Z') - (LIST_RANGE_MAX_DAYS - 1) * DAY_MS)
        .toISOString().slice(0, 10);
    const from = range.from > earliest ? range.from : earliest;
    return { from: from, to: to, start: from + ' 00:00:00', end: to + ' 23:59:59' };
}

function listRequestBody(listConfig, siteCode, range, page, scanType) {
    return {
        condition: {
            dispatchOrSendManCode: null,
            mailNos: [],
            preOrNextStationCode: null,
            scanEndTime: range.end,
            scanManCode: null,
            scanSiteCode: siteCode,
            scanStartTime: range.start,
            scanTypeCode: scanType || listConfig.scanType,
            signMan: null
        },
        pageNum: page,
        pageSize: listConfig.pageSize
    };
}

function listPlan(config, siteCode, range, page, kind) {
    const scanType = kind === 'signed' ? config.list.signedType : (kind === 'returned' ? config.list.returnType
        : (kind === 'sent' ? config.list.sendType : (kind === 'problem' ? config.list.problemType : config.list.scanType)));
    return {
        kind: kind,
        href: config.list.url.href,
        body: listRequestBody(config.list, siteCode, range, page, scanType),
        extract: (upstream) => {
            const container = listContainerOf(upstream) || emptyListContainerOf(upstream, page, config.list.pageSize);
            if (!container || container.rows.length > LIST_ROW_MAX || listEmptyPageContradictsCount(container, page, config.list.pageSize)) return null;
            return listResponseBody(config, container, page, siteCode, kind);
        },
        cacheKey: config.fingerprint + '|L|' + config.list.fingerprint + '|' + kind
            + '|' + siteCode + '|' + range.from + '|' + range.to + '|' + page,
        cacheTtlMs: kind === 'arrival' ? config.listCacheTtlMs : Math.min(config.listCacheTtlMs, LIST_SIGNED_CACHE_TTL_MAX_MS)
    };
}

function listContainerOf(upstream) {
    if (!upstream || typeof upstream !== 'object') return null;
    const roots = [upstream.data, upstream.result, upstream.data && upstream.data.data,
        upstream.body, upstream];
    const keys = ['result', 'rows', 'list', 'records', 'items'];
    for (let i = 0; i < roots.length; i++) {
        const node = roots[i];
        if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
        for (let j = 0; j < keys.length; j++) {
            if (Array.isArray(node[keys[j]])) return { rows: node[keys[j]], meta: node };
        }
    }
    for (let i = 0; i < roots.length; i++) {
        if (Array.isArray(roots[i])) return { rows: roots[i], meta: {} };
    }
    return null;
}

async function cookieRestoreTransitions(config, headers, barcode, session, startedAt) {
    if (config.trustedRestoreSignal?.aborted) return null;
    const basis = config.trustedRestoreBasis, site = config.trustedRestoreSite, now = Date.now();
    const kinds = ['arrival', 'signed', 'returned', 'sent', 'problem'];
    if (!Number.isSafeInteger(basis) || basis <= 0 || basis > now || !LIST_SITE_CODE_RE.test(site || '')
        || !config.list.enabled || !config.list.signedType || !config.list.returnType || !config.list.sendType || !config.list.problemType) return null;
    const dayOf = value => new Date(value + LIST_ZONE_OFFSET_MS).toISOString().slice(0, 10);
    const first = Date.parse(dayOf(basis) + 'T00:00:00Z'), last = Date.parse(dayOf(now) + 'T00:00:00Z');
    const windows = [];
    for (let start = first; start <= last; start += LIST_RANGE_MAX_DAYS * DAY_MS) {
        if (windows.length >= 4) return null;
        const from = new Date(start).toISOString().slice(0, 10), to = new Date(Math.min(last, start + (LIST_RANGE_MAX_DAYS - 1) * DAY_MS)).toISOString().slice(0, 10);
        windows.push({ from, to, start: from + ' 00:00:00', end: to + ' 23:59:59' });
    }
    const stamps = { arrival: 0, signed: 0, returned: 0, sent: 0, problem: 0 };
    const stamp = value => {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(value)) return 0;
        const parsed = Date.parse(value.replace(' ', 'T') + '+07:00');
        return Number.isFinite(parsed) && new Date(parsed + LIST_ZONE_OFFSET_MS).toISOString().slice(0, 19) === value.replace(' ', 'T') ? parsed : 0;
    };
    const scanHeaders = Object.assign({}, headers, { 'Content-Type': 'application/json;charset=UTF-8' });
    for (const range of windows) for (const kind of kinds) {
        let expectedTotal = null, expectedPages = null, seen = 0;
        for (let page = 1; page <= config.list.maxPages; page++) {
            if (config.trustedRestoreSignal?.aborted || budgetLeftMs(config, startedAt) < 1000) return null;
            const plan = listPlan(config, site, range, page, kind);
            plan.body.condition.mailNos = [barcode];
            plan.extract = upstream => listContainerOf(upstream);
            const outcome = await fetchOrder(config, scanHeaders, barcode, startedAt, session, plan);
            if (config.trustedRestoreSignal?.aborted) return null;
            if (outcome.kind !== 'ok') {
                if (outcome.kind === 'authRejected') { invalidateCookieCache(session); noteCookieRejected(session); }
                return null;
            }
            const container = outcome.body, meta = container?.meta, rows = container?.rows;
            const total = listCount(meta?.total), pages = listCount(meta?.pages), size = listServedSize(meta, config.list.pageSize);
            if (!Array.isArray(rows) || rows.length > size || total === null || pages === null
                || (total === 0 ? pages > 1 : pages !== Math.ceil(total / size)) || pages > config.list.maxPages
                || page > Math.max(1, pages) || meta.pageNum !== undefined && listCount(meta.pageNum) !== page
                || expectedTotal !== null && (expectedTotal !== total || expectedPages !== pages)) return null;
            expectedTotal = total; expectedPages = pages;
            for (const row of rows) {
                if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
                const code = pickText([row], LIST_BARCODE_PATHS), type = pickText([row], LIST_SCAN_CODE_PATHS);
                const branch = pickText([row], ['scanSiteCode', 'siteCode']), rawTime = pickText([row], LIST_TIME_PATHS), at = stamp(rawTime);
                if (code.toUpperCase() !== barcode.toUpperCase() || type !== plan.body.condition.scanTypeCode || branch !== site
                    || !at || at > now || rawTime.slice(0, 10) < range.from || rawTime.slice(0, 10) > range.to) return null;
                if (kind !== 'problem') stamps[kind] = Math.max(stamps[kind], at);
                else {
                    const reason = pickText([row], LIST_PROBLEM_REASON_PATHS);
                    if (!reason) return null;
                    if (config.list.misplacedReasons.includes(scanDescKey(reason))) stamps.problem = Math.max(stamps.problem, at);
                }
            }
            seen += rows.length;
            if (page === Math.max(1, pages)) {
                if (seen !== total) return null;
                break;
            }
            if (!rows.length || seen >= total) return null;
        }
    }
    const floor = Math.max(basis, stamps.arrival);
    const out = { restoreTransitionsVerified: true, ztoClosed: stamps.signed >= floor && stamps.signed > 0 };
    if (out.ztoClosed) return Object.assign(out, { ztoSignedAt: stamps.signed });
    if (stamps.returned >= floor && stamps.returned > 0) return Object.assign(out, { ztoReturnedAt: stamps.returned });
    if (stamps.sent >= floor && stamps.sent > 0) return Object.assign(out, { ztoReturnedAt: stamps.sent,
        ...(stamps.problem >= floor && stamps.problem <= stamps.sent ? { ztoMisplacedAt: stamps.sent } : { ztoSentOutAt: stamps.sent }) });
    return out;
}

function phoneIsPlaceholder(text) {
    const digits = String(text || '').replace(/[^0-9]/g, '');
    return !digits || /^0+$/.test(digits);
}

function listScanTypeSkip(listConfig, candidates) {
    const code = pickText(candidates, LIST_SCAN_CODE_PATHS);
    if (code && code !== listConfig.scanType) return 'scan-type';
    if (!listConfig.scanDescs.length) return '';
    const desc = scanDescKey(pickText(candidates, LIST_SCAN_DESC_PATHS));
    if (!desc) return '';
    return listConfig.scanDescs.indexOf(desc) >= 0 ? '' : 'scan-type';
}

function listRowSignedVerdict(listConfig, candidates) {
    if (!listConfig.signedType) return '';
    const code = pickText(candidates, LIST_SCAN_CODE_PATHS);
    const desc = scanDescKey(pickText(candidates, LIST_SCAN_DESC_PATHS));
    if (code && code !== listConfig.signedType) return '';
    const descs = listConfig.signedDescs;
    if (descs.length && desc && descs.indexOf(desc) < 0) return code ? 'mismatch' : '';
    if (code) return 'signed';
    return descs.length && desc ? 'signed' : '';
}

function noteSignedMismatch(code, desc) {
    if (!BARCODE_RE.test(code)) return;
    signedMismatchSignal.at = Date.now();
    if (signedMismatchSignal.keys.size < SIGNED_MISMATCH_KEYS_MAX) signedMismatchSignal.keys.add(code);
    if (!desc) return;
    signedMismatchSignal.texts.delete(desc);
    signedMismatchSignal.texts.add(desc);
    if (signedMismatchSignal.texts.size > SIGNED_MISMATCH_TEXTS_MAX) {
        signedMismatchSignal.texts.delete(signedMismatchSignal.texts.values().next().value);
    }
}

function listSiteNameOf(candidates) {
    return pickText(candidates, LIST_SITE_NAME_PATHS).replace(/\s+/g, ' ');
}

function projectListRow(config, row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
    const candidates = [row];
    const phone = pickText(candidates, config.phonePaths);
    const cod = pickNumber(candidates, config.codPaths);
    const dod = pickNumber(candidates, config.dodPaths);
    const at = pickText(candidates, LIST_TIME_PATHS);
    return {
        barcode: pickText(candidates, LIST_BARCODE_PATHS),
        phone: phoneIsPlaceholder(phone) ? '' : phone,
        cod: cod === null ? 0 : cod,
        dod: dod === null ? 0 : dod,
        at: LIST_TIME_RE.test(at) ? at.slice(0, 19) : '',
        ztoClosed: pickSignedVerdict(candidates, config.signed),
        skip: listScanTypeSkip(config.list, candidates),
        from: pickText(candidates, LIST_ORIGIN_PATHS).replace(/\s+/g, ' ')
    };
}

function projectSignedRow(config, raw) {
    const row = projectListRow(config, raw);
    return { barcode: row.barcode, phone: row.phone, cod: row.cod, dod: row.dod, at: row.at, from: row.from };
}

function keepLatestSignedRow(list, index, row) {
    if (!row || !BARCODE_RE.test(row.barcode)) return;
    const at = index.get(row.barcode);
    if (at === undefined) {
        index.set(row.barcode, list.length);
        list.push(row);
    } else if (row.at > list[at].at) {
        list[at] = row;
    }
}

function listCount(value) {
    if (typeof value === 'number') return Number.isInteger(value) && value >= 0 ? value : null;
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : null;
}

function listServedSize(meta, requested) {
    const served = listCount(meta && meta.pageSize);
    return served !== null && served > 0 && served < requested ? served : requested;
}

function listPageIsPastEnd(page, pages, total, size) {
    if (total !== null) return (page - 1) * size >= total;
    return pages !== null && page > pages;
}

function listEmptyPageContradictsCount(container, page, requested) {
    const meta = container.meta || {};
    const total = listCount(meta.total);
    return !container.rows.length && total !== null && !listPageIsPastEnd(page, listCount(meta.pages), total, listServedSize(meta, requested));
}

function emptyListContainerOf(upstream, page, requested) {
    if (!upstream || typeof upstream !== 'object') return null;
    const roots = [upstream.data, upstream.data && upstream.data.data, upstream.result, upstream.body];
    for (let i = 0; i < roots.length; i++) {
        const node = roots[i];
        if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
        if (listPageIsPastEnd(page, listCount(node.pages), listCount(node.total), listServedSize(node, requested))) return { rows: [], meta: node };
    }
    return null;
}

function listResponseBody(config, container, page, siteCode, kind) {
    const rows = [];
    const signed = [];
    const seenSigned = new Set();
    const signedRows = [];
    const signedRowIndex = new Map();
    let otherScans = 0;
    let signedScans = 0;
    let returnedScans = 0;
    const returned = [];
    const returnedIndex = new Map();
    let sentScans = 0;
    const sent = [];
    const sentIndex = new Map();
    let problemScans = 0;
    const problem = [];
    const problemIndex = new Map();
    let signedMismatch = 0;
    const mismatchTexts = [];
    let siteName = '';
    const raws = container.rows.slice(0, LIST_ROW_MAX);
    for (let i = 0; i < raws.length; i++) {
        const raw = raws[i];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            if (kind === 'signed') return null;
            continue;
        }
        const candidates = [raw];
        if (kind === 'signed' && !BARCODE_RE.test(pickText(candidates, LIST_BARCODE_PATHS))) return null;
        if (!siteName) siteName = listSiteNameOf(candidates);
        const verdict = listRowSignedVerdict(config.list, candidates);
        if (verdict === 'signed') {
            signedScans++;
            const code = pickText(candidates, LIST_BARCODE_PATHS);
            if (BARCODE_RE.test(code) && !seenSigned.has(code)) {
                seenSigned.add(code);
                signed.push(code);
            }
            keepLatestSignedRow(signedRows, signedRowIndex, projectSignedRow(config, raw));
            continue;
        }
        if (verdict === 'mismatch') {
            signedMismatch++;
            otherScans++;
            const desc = pickText(candidates, LIST_SCAN_DESC_PATHS);
            if (desc && mismatchTexts.length < SIGNED_MISMATCH_TEXTS_MAX && mismatchTexts.indexOf(desc) === -1) mismatchTexts.push(desc);
            noteSignedMismatch(pickText(candidates, LIST_BARCODE_PATHS), desc);
            continue;
        }
        if (kind === 'signed') { otherScans++; continue; }
        if (kind === 'returned') {
            const code = pickText(candidates, LIST_SCAN_CODE_PATHS);
            const back = projectListRow(config, raw);
            if (code !== config.list.returnType || !BARCODE_RE.test(back.barcode)) { otherScans++; continue; }
            returnedScans++;
            keepLatestSignedRow(returned, returnedIndex, { barcode: back.barcode, at: back.at });
            continue;
        }
        if (kind === 'sent') {
            const code = pickText(candidates, LIST_SCAN_CODE_PATHS);
            const send = projectListRow(config, raw);
            if (code !== config.list.sendType || !BARCODE_RE.test(send.barcode)) { otherScans++; continue; }
            sentScans++;
            keepLatestSignedRow(sent, sentIndex, { barcode: send.barcode, at: send.at });
            continue;
        }
        if (kind === 'problem') {
            const code = pickText(candidates, LIST_SCAN_CODE_PATHS);
            const scan = projectListRow(config, raw);
            if (code !== config.list.problemType || !BARCODE_RE.test(scan.barcode)) { otherScans++; continue; }
            problemScans++;
            if (config.list.misplacedReasons.indexOf(scanDescKey(pickText(candidates, LIST_PROBLEM_REASON_PATHS))) >= 0) {
                keepLatestSignedRow(problem, problemIndex, { barcode: scan.barcode, at: scan.at });
            }
            continue;
        }
        const row = projectListRow(config, raw);
        if (row.skip === 'scan-type') { otherScans++; continue; }
        rows.push(row);
    }
    const meta = container.meta || {};
    const pages = listCount(meta.pages);
    const total = listCount(meta.total);
    const counted = rows.length + otherScans + signedScans + returnedScans + sentScans + problemScans;
    const size = listServedSize(meta, config.list.pageSize);
    const pagesKnown = pages !== null && !(container.rows.length && page > pages) && !(total !== null && total > pages * size);
    const readOn = container.rows.length >= size || (total !== null && total > (page - 1) * size + container.rows.length);
    const body = {
        success: true,
        list: true,
        enabled: true,
        kind: kind,
        maxPages: config.list.maxPages,
        page: page,
        site: String(siteCode || ''),
        siteName: siteName,
        pages: pagesKnown ? pages : (readOn ? page + 1 : (counted ? page : page - 1)),
        total: total !== null ? total : counted,
        rows: rows,
        otherScans: otherScans,
        signedScans: signedScans,
        signedMismatch: signedMismatch,
        signed: config.list.signedType ? signed : null,
        signedOk: kind === 'signed' && !!config.list.signedType
    };
    if (!pagesKnown && readOn) body.pagesUnknown = true;
    if (config.list.signedType) body.signedRows = signedRows;
    if (kind === 'returned') {
        body.returned = returned;
        body.returnedScans = returnedScans;
        body.returnedOk = true;
    }
    if (kind === 'sent') {
        body.sent = sent;
        body.sentScans = sentScans;
        body.sentOk = true;
    }
    if (kind === 'problem') {
        body.problem = problem;
        body.problemScans = problemScans;
        body.problemOk = true;
    }
    if (mismatchTexts.length) {
        body.signedMismatchTexts = mismatchTexts;
        body.signedDescExpected = config.list.signedDescs.slice();
    }
    return body;
}

function listSignedBranchSites(identity) {
    const own = identity && identity.site ? identity.site.code : '';
    const bound = identity && Array.isArray(identity.branches) ? identity.branches : [];
    if (!own || bound.length < 2) return [];
    return bound.filter((code) => code !== String(own).toLowerCase());
}

function projectSiblingBranches(site, env) {
    const code = String(site || '').trim().toLowerCase();
    if (!code) return [];
    const projects = readProjectEntries(env);
    const out = [];
    Object.keys(projects.branches).forEach((id) => {
        const bound = projects.branches[id];
        if (bound.length < 2 || bound.indexOf(code) === -1) return;
        bound.forEach((other) => { if (other !== code && out.indexOf(other) === -1) out.push(other); });
    });
    return out;
}

function mergeSignedBranches(body, extras) {
    const out = Object.assign({}, body);
    const signed = Array.isArray(out.signed) ? out.signed.slice() : [];
    const seen = new Set(signed);
    const signedRows = [];
    const signedRowIndex = new Map();
    (Array.isArray(out.signedRows) ? out.signedRows : []).forEach((row) => keepLatestSignedRow(signedRows, signedRowIndex, row));
    const mismatchTexts = Array.isArray(out.signedMismatchTexts) ? out.signedMismatchTexts.slice() : [];
    extras.forEach((extra) => {
        (Array.isArray(extra.signed) ? extra.signed : []).forEach((code) => {
            if (!seen.has(code)) { seen.add(code); signed.push(code); }
        });
        (Array.isArray(extra.signedRows) ? extra.signedRows : []).forEach((row) => keepLatestSignedRow(signedRows, signedRowIndex, row));
        out.otherScans += Number(extra.otherScans) || 0;
        out.signedScans += Number(extra.signedScans) || 0;
        out.signedMismatch += Number(extra.signedMismatch) || 0;
        out.total += Number(extra.total) || 0;
        const pages = Number(extra.pages);
        if (Number.isFinite(pages) && pages > out.pages) out.pages = pages;
        if (extra.pagesUnknown === true) out.pagesUnknown = true;
        (Array.isArray(extra.signedMismatchTexts) ? extra.signedMismatchTexts : []).forEach((text) => {
            if (mismatchTexts.length < SIGNED_MISMATCH_TEXTS_MAX && mismatchTexts.indexOf(text) === -1) mismatchTexts.push(text);
        });
        if (!out.signedDescExpected && Array.isArray(extra.signedDescExpected)) out.signedDescExpected = extra.signedDescExpected;
    });
    out.signed = signed;
    out.signedRows = signedRows;
    if (mismatchTexts.length) out.signedMismatchTexts = mismatchTexts;
    out.signedBranches = 1 + extras.length;
    return out;
}

function mergeSignedCompanion(body, outcome) {
    const out = Object.assign({}, body);
    const companion = outcome && outcome.kind === 'ok' ? outcome.body : null;
    if (!companion || !Array.isArray(companion.signed)) {
        out.signedOk = false;
        return out;
    }
    const merged = Array.isArray(out.signed) ? out.signed.slice() : [];
    const seen = new Set(merged);
    companion.signed.forEach((code) => {
        if (!seen.has(code)) { seen.add(code); merged.push(code); }
    });
    out.signed = merged;
    const signedRows = [];
    const signedRowIndex = new Map();
    [out.signedRows, companion.signedRows].forEach((list) => {
        if (Array.isArray(list)) list.forEach((row) => keepLatestSignedRow(signedRows, signedRowIndex, row));
    });
    out.signedRows = signedRows;
    out.signedOk = true;
    out.signedPages = companion.pages;
    if (companion.pagesUnknown === true) out.signedPagesUnknown = true;
    out.signedTotal = companion.total;
    out.signedListMismatch = companion.signedMismatch;
    if (Array.isArray(companion.signedMismatchTexts)) {
        out.signedListMismatchTexts = companion.signedMismatchTexts;
        out.signedDescExpected = companion.signedDescExpected;
    }
    if (!out.siteName && companion.siteName) out.siteName = companion.siteName;
    return out;
}

function readHttpsUrl(raw, label) {
    let url;
    try {
        url = new URL(String(raw));
    } catch (_) {
        throw new ZtoConfigError(label + ':invalid');
    }
    if (url.protocol !== 'https:') throw new ZtoConfigError(label + ':not-https');
    return url;
}

function readBodyTemplate(raw) {
    const text = String(raw || '').trim() || DEFAULT_BODY_TEMPLATE;
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (_) {
        throw new ZtoConfigError('body:invalid-json');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new ZtoConfigError('body:not-object');
    }
    return parsed;
}

function fillTemplate(value, barcode, depth) {
    if (depth > 6) return value;
    if (typeof value === 'string') return value.split('{barcode}').join(barcode);
    if (Array.isArray(value)) return value.map((item) => fillTemplate(item, barcode, depth + 1));
    if (value && typeof value === 'object') {
        const out = {};
        Object.keys(value).forEach((key) => { out[key] = fillTemplate(value[key], barcode, depth + 1); });
        return out;
    }
    return value;
}

function readConfig(env) {
    const endpoint = readHttpsUrl(String(env.ZTO_API_URL || '').trim() || DEFAULT_API_URL, 'api-url');
    const method = String(env.ZTO_API_METHOD || 'POST').trim().toUpperCase();
    if (method !== 'GET' && method !== 'POST') throw new ZtoConfigError('method:unsupported');

    const queryParam = String(env.ZTO_REQUEST_QUERY_PARAM || DEFAULT_QUERY_PARAM).trim();
    if (!QUERY_PARAM_RE.test(queryParam)) throw new ZtoConfigError('query-param:invalid');

    const browserOrigin = readHttpsUrl(String(env.ZTO_BROWSER_ORIGIN || '').trim() || DEFAULT_BROWSER_ORIGIN, 'browser-origin');
    const acceptLanguage = String(env.ZTO_ACCEPT_LANGUAGE || DEFAULT_ACCEPT_LANGUAGE).trim().slice(0, 60) || DEFAULT_ACCEPT_LANGUAGE;
    if (!/^[A-Za-z0-9,;=*.\- ]+$/.test(acceptLanguage)) throw new ZtoConfigError('accept-language:invalid');

    const config = {
        endpoint,
        method,
        queryParam,
        bodyTemplate: method === 'POST' ? readBodyTemplate(env.ZTO_REQUEST_BODY_JSON) : null,
        extraHeaders: parseExtraHeaders(env.ZTO_REQUEST_HEADERS_JSON),
        userAgent: String(env.ZTO_USER_AGENT || DEFAULT_USER_AGENT).replace(CONTROL_CHAR_RE, ' ').slice(0, 300),
        acceptLanguage,
        browserOrigin: browserOrigin.origin,
        sendBrowserHeaders: boolEnv(env.ZTO_SEND_BROWSER_HEADERS, null),
        phonePaths: readFieldPaths(env.ZTO_FIELD_PHONE, PHONE_PATHS, 'phone'),
        codPaths: readFieldPaths(env.ZTO_FIELD_COD, COD_PATHS, 'cod'),
        dodPaths: readFieldPaths(env.ZTO_FIELD_DOD, DOD_PATHS, 'dod'),
        barcodePaths: readFieldPaths(env.ZTO_FIELD_BARCODE, BARCODE_PATHS, 'barcode'),
        signed: readSignedConfig(env),
        detailIdentity: readDetailIdentity(env),
        detailBranchPaths: readDetailBranchPaths(env),
        list: readListConfig(env),
        upstreamTimeoutMs: boundedInteger(env.ZTO_UPSTREAM_TIMEOUT_MS, 6000, 2000, 20000),
        budgetMs: boundedInteger(env.ZTO_REQUEST_BUDGET_MS, 9000, 4000, 24000),
        retries: boundedInteger(env.ZTO_UPSTREAM_RETRIES, 1, 0, 3),
        cacheTtlMs: boundedInteger(env.ZTO_CACHE_TTL_MS, 60000, 0, 600000)
    };

    config.notFoundCacheTtlMs = Math.min(
        boundedInteger(env.ZTO_NOT_FOUND_CACHE_TTL_MS, NOT_FOUND_CACHE_TTL_DEFAULT_MS, 0, 120000),
        config.cacheTtlMs);

    config.listCacheTtlMs = Math.min(config.cacheTtlMs, LIST_CACHE_TTL_MAX_MS);

    config.budgetMs = Math.min(24000, Math.max(config.budgetMs, config.upstreamTimeoutMs + 1500));
    config.upstreamTimeoutMs = Math.min(config.upstreamTimeoutMs, config.budgetMs - 1000);

    config.fingerprint = crypto.createHash('sha256')
        .update(config.endpoint.href).update(FIELD_SEPARATOR)
        .update(config.method).update(FIELD_SEPARATOR)
        .update(JSON.stringify(config.bodyTemplate || {})).update(FIELD_SEPARATOR)
        .update(String(env.ZTO_AUTHORIZATION || '')).update(FIELD_SEPARATOR)
        .update(String(env.ZTO_TOKEN || '')).update(FIELD_SEPARATOR)
        .update(String(env.ZTO_COOKIE || '')).update(FIELD_SEPARATOR)
        .update(config.phonePaths.join(',') + config.codPaths.join(',') + config.dodPaths.join(','))
        .update(FIELD_SEPARATOR)
        .update(config.signed.paths.join(',') + '|' + config.signed.values.join(','))
        .update(FIELD_SEPARATOR)
        .update(config.detailBranchPaths.join(','))
        .digest('base64url')
        .slice(0, 22);

    return config;
}

function applyAuthentication(headers, env, cookie) {
    if (env.ZTO_AUTHORIZATION) {
        headers.Authorization = env.ZTO_AUTHORIZATION;
        return 'authorization';
    }
    if (env.ZTO_TOKEN) {
        const tokenHeader = String(env.ZTO_TOKEN_HEADER || 'X-Access-Token').trim();
        if (!HEADER_NAME_RE.test(tokenHeader) || FORBIDDEN_FORWARD_HEADER_RE.test(tokenHeader)) {
            throw new ZtoConfigError('token-header:invalid');
        }
        headers[tokenHeader] = env.ZTO_TOKEN;
        return 'token';
    }
    const effectiveCookie = cookie || sanitizeEnvCookie(env.ZTO_COOKIE);
    if (effectiveCookie) {
        headers.Cookie = effectiveCookie;
        return 'cookie';
    }
    return '';
}

function buildHeaders(config, env, cookie, wantsPost) {
    const credential = {};
    const authKind = applyAuthentication(credential, env, cookie);
    const headers = {
        Accept: 'application/json',
        'Accept-Language': config.acceptLanguage,
        'User-Agent': config.userAgent
    };
    if (config.method === 'POST' || wantsPost) headers['Content-Type'] = 'application/json;charset=UTF-8';
    const wantsBrowserHeaders = config.sendBrowserHeaders === null
        ? authKind === 'cookie'
        : config.sendBrowserHeaders === true;
    if (wantsBrowserHeaders) {
        headers.Origin = config.browserOrigin;
        headers.Referer = config.browserOrigin + '/';
        headers['User-Language'] = config.acceptLanguage;
    }
    Object.assign(headers, config.extraHeaders);
    Object.assign(headers, credential);
    return { headers, authKind };
}

function upstreamMessage(upstream, fallback) {
    const raw = upstream && (upstream.error || upstream.message || upstream.msg || upstream.errorMsg);
    if (typeof raw !== 'string') return fallback;
    const safe = raw.replace(CONTROL_CHAR_RE, ' ').trim().slice(0, 180);
    return safe || fallback;
}

function ztoAuthRejected(response, upstream) {
    if (response && (response.status === 401 || response.status === 403)) return true;
    const codes = upstream ? [upstream.code, upstream.errorCode, upstream.statusCode] : [];
    const raw = upstreamMessage(upstream, '');
    const message = raw.toLowerCase();
    if (codes.some((code) => /^(?:401|403|unauthorized|forbidden|not[_-]?login|login[_-]?required)$/.test(String(code ?? '').trim().toLowerCase()))) return true;
    if (LOGIN_REDIRECT_RE.test(raw)) return true;
    return /(?:session|token|cookie|login|auth).{0,32}(?:expired|invalid|required|missing|failed)|(?:expired|invalid).{0,16}(?:session|token|cookie)|not\s+(?:logged|signed)\s+in|unauthori[sz]ed|未登录|登录失效|登录过期/.test(message);
}

function upstreamCodeText(upstream) {
    if (!upstream || typeof upstream !== 'object' || Array.isArray(upstream)) return '';
    let raw = '';
    if (upstream.code !== undefined && upstream.code !== null) raw = upstream.code;
    else if (upstream.errorCode !== undefined && upstream.errorCode !== null) raw = upstream.errorCode;
    else if (upstream.statusCode !== undefined && upstream.statusCode !== null) raw = upstream.statusCode;
    return String(raw).trim().toLowerCase();
}

function upstreamSucceeded(upstream) {
    if (!upstream || typeof upstream !== 'object' || Array.isArray(upstream)) return false;
    if (upstream.success === false || upstream.status === false || upstream.result === false) return false;
    if (upstream.success === true || upstream.status === true || upstream.result === true) return true;
    const code = upstreamCodeText(upstream);
    if (!code) return true;
    return SUCCESS_CODE_RE.test(code);
}

function noteUpstreamReject(status, upstream) {
    upstreamRejectSignal.at = Date.now();
    upstreamRejectSignal.count++;
    upstreamRejectSignal.status = Number(status) || 0;
    const code = upstreamCodeText(upstream);
    upstreamRejectSignal.code = SAFE_REASON_RE.test(code) ? code : (code ? 'unsafe' : '');
}

function noteUpstreamTiming(kind, startedAt, timedOut) {
    const bucket = upstreamTimingSignal[kind] || upstreamTimingSignal.detail;
    const ms = elapsedSince(startedAt);
    if (!Number.isFinite(ms)) return;
    bucket.count += 1;
    bucket.totalMs += ms;
    bucket.lastMs = ms;
    if (ms > bucket.maxMs) bucket.maxMs = ms;
    if (timedOut) bucket.timeouts += 1;
    bucket.at = Date.now();
}

function noteArgusUpstreamHost(hostname, detailPath) {
    const host = String(hostname || '').toLowerCase();
    if (host && !argusUpstreamHosts.has(host) && argusUpstreamHosts.size < ARGUS_UPSTREAM_HOSTS_MAX) argusUpstreamHosts.add(host);
    const path = String(detailPath || '');
    if (path && !argusDetailPaths.has(path) && argusDetailPaths.size < ARGUS_UPSTREAM_HOSTS_MAX) argusDetailPaths.add(path);
}

function upstreamScanKind(request) {
    if (!request || typeof request !== 'object') return '';
    let host = '';
    try { host = new URL(String(request.origin)).hostname.toLowerCase(); } catch (_) { return ''; }
    const path = String(request.path || '').split('?')[0];
    const palm = require('./zto-palm');
    if (host === palm.PALM_HOST) return path === palm.BILL_INFO_PATH ? 'palm' : '';
    return argusUpstreamHosts.has(host) && argusDetailPaths.has(path) ? 'argus' : '';
}

function noteUpstreamScanStart(message) {
    try {
        const request = message && message.request;
        const kind = upstreamScanKind(request);
        if (kind) upstreamScanRequests.set(request, { kind, at: Date.now(), fresh: null });
    } catch (_) {}
}

function noteUpstreamScanSocket(message) {
    try {
        const socket = message && message.socket;
        if (!socket || typeof socket !== 'object') return;
        const fresh = freshUpstreamSockets.has(socket);
        freshUpstreamSockets.delete(socket);
        const entry = message.request && typeof message.request === 'object' ? upstreamScanRequests.get(message.request) : null;
        if (entry && entry.fresh === null) entry.fresh = fresh;
    } catch (_) {}
}

function upstreamHeaderText(headers, name) {
    if (!Array.isArray(headers)) return '';
    for (let i = 0; i + 1 < headers.length; i += 2) {
        if (String(headers[i]).toLowerCase() === name) return String(headers[i + 1]);
    }
    return '';
}

function noteUpstreamScanAnswer(message) {
    try {
        const request = message && message.request;
        const entry = request && typeof request === 'object' ? upstreamScanRequests.get(request) : null;
        if (!entry) return;
        upstreamScanRequests.delete(request);
        if (entry.fresh === null) return;
        const ms = elapsedSince(entry.at);
        if (!Number.isFinite(ms)) return;
        const side = upstreamScanSignal[entry.kind];
        const bucket = entry.fresh ? side.fresh : side.reused;
        bucket.count += 1;
        bucket.totalMs += ms;
        bucket.lastMs = ms;
        const headers = message.response && message.response.headers;
        const hint = /timeout\s*=\s*(\d{1,6})/i.exec(upstreamHeaderText(headers, 'keep-alive'));
        side.keepAliveSec = hint ? Math.min(Number(hint[1]), UPSTREAM_KEEP_ALIVE_SEC_MAX) : 0;
        if (/\bclose\b/i.test(upstreamHeaderText(headers, 'connection'))) side.closes += 1;
        side.at = Date.now();
    } catch (_) {}
}

function forgetUpstreamScan(message) {
    try {
        const request = message && message.request;
        if (request && typeof request === 'object') upstreamScanRequests.delete(request);
    } catch (_) {}
}

function upstreamConnectKind(params) {
    const host = String((params && params.hostname) || '').toLowerCase();
    if (!host) return '';
    if (host === require('./zto-palm').PALM_HOST) return 'palm';
    return argusUpstreamHosts.has(host) ? 'argus' : '';
}

function upstreamConnectKey(params) {
    return String(params.hostname).toLowerCase() + ':' + String(params.port || '');
}

function noteUpstreamConnectStart(message) {
    try {
        const params = message && message.connectParams;
        if (!params || typeof params !== 'object' || !upstreamConnectKind(params)) return;
        const key = upstreamConnectKey(params);
        const pending = upstreamConnectStarts.get(key) || [];
        pending.push(Date.now());
        if (pending.length > UPSTREAM_CONNECT_PENDING_MAX) pending.shift();
        upstreamConnectStarts.set(key, pending);
    } catch (_) {}
}

function noteUpstreamConnect(message, failed) {
    try {
        const params = message && message.connectParams;
        if (!params || typeof params !== 'object') return;
        const kind = upstreamConnectKind(params);
        if (!kind) return;
        const key = upstreamConnectKey(params);
        const pending = upstreamConnectStarts.get(key);
        const startedAt = pending && pending.length ? pending.shift() : 0;
        if (pending && !pending.length) upstreamConnectStarts.delete(key);
        const bucket = upstreamConnectSignal[kind];
        bucket.at = Date.now();
        if (!failed && message.socket && typeof message.socket === 'object') freshUpstreamSockets.add(message.socket);
        if (failed) {
            bucket.errors += 1;
            return;
        }
        bucket.count += 1;
        const ms = startedAt ? elapsedSince(startedAt) : NaN;
        if (!Number.isFinite(ms)) return;
        bucket.timed += 1;
        bucket.totalMs += ms;
        bucket.lastMs = ms;
        if (ms > bucket.maxMs) bucket.maxMs = ms;
    } catch (_) {}
}

function meterUpstreamConnects() {
    try {
        const channels = require('node:diagnostics_channel');
        channels.channel('undici:client:beforeConnect').subscribe(noteUpstreamConnectStart);
        channels.channel('undici:client:connected').subscribe((message) => noteUpstreamConnect(message, false));
        channels.channel('undici:client:connectError').subscribe((message) => noteUpstreamConnect(message, true));
        channels.channel('undici:request:create').subscribe(noteUpstreamScanStart);
        channels.channel('undici:client:sendHeaders').subscribe(noteUpstreamScanSocket);
        channels.channel('undici:request:headers').subscribe(noteUpstreamScanAnswer);
        channels.channel('undici:request:error').subscribe(forgetUpstreamScan);
    } catch (_) {}
}
meterUpstreamConnects();

function upstreamConnectReport(bucket) {
    return {
        count: bucket.count,
        errors: bucket.errors,
        lastMs: bucket.timed ? bucket.lastMs : null,
        avgMs: bucket.timed ? Math.round(bucket.totalMs / bucket.timed) : null,
        maxMs: bucket.timed ? bucket.maxMs : null,
        ageMs: bucket.at ? elapsedSince(bucket.at) : null
    };
}

function upstreamScanReport(side) {
    const bucket = (b) => ({ count: b.count, avgMs: b.count ? Math.round(b.totalMs / b.count) : null, lastMs: b.count ? b.lastMs : null });
    return { fresh: bucket(side.fresh), reused: bucket(side.reused), keepAliveSec: side.at ? side.keepAliveSec : null, closes: side.closes };
}

function runtimeReport() {
    const region = String(process.env.AWS_REGION || '').trim();
    return { region: RUNTIME_REGION_RE.test(region) ? region : null };
}

function upstreamTimingBody() {
    return {
        detail: upstreamTimingReport(upstreamTimingSignal.detail),
        list: upstreamTimingReport(upstreamTimingSignal.arrival),
        signed: upstreamTimingReport(upstreamTimingSignal.signed),
        palm: {
            detail: upstreamTimingReport(upstreamTimingSignal.palmDetail),
            signed: upstreamTimingReport(upstreamTimingSignal.palmSigned)
        },
        connections: {
            argus: upstreamConnectReport(upstreamConnectSignal.argus),
            palm: upstreamConnectReport(upstreamConnectSignal.palm)
        },
        scans: {
            argus: upstreamScanReport(upstreamScanSignal.argus),
            palm: upstreamScanReport(upstreamScanSignal.palm)
        }
    };
}

function upstreamTimingReport(bucket) {
    return {
        count: bucket.count,
        timeouts: bucket.timeouts,
        lastMs: bucket.count ? bucket.lastMs : null,
        avgMs: bucket.count ? Math.round(bucket.totalMs / bucket.count) : null,
        maxMs: bucket.count ? bucket.maxMs : null,
        ageMs: bucket.at ? elapsedSince(bucket.at) : null
    };
}

function orderCandidates(upstream) {
    const found = [];
    function push(value) {
        if (!value || typeof value !== 'object' || found.length >= 8) return;
        if (Array.isArray(value)) {
            if (value.length) push(value[0]);
            return;
        }
        if (found.indexOf(value) === -1) found.push(value);
    }
    if (upstream && typeof upstream === 'object') {
        push(upstream.data);
        push(upstream.result);
        push(upstream.data && upstream.data.data);
        push(upstream.result && upstream.result.data);
        push(upstream.body);
        push(upstream.rows);
        push(upstream);
    }
    return found;
}

function getPath(root, pathText) {
    const parts = pathText.split('.');
    let node = root;
    for (let i = 0; i < parts.length; i++) {
        if (!node || typeof node !== 'object') return undefined;
        node = node[parts[i]];
    }
    return node;
}

function pickText(candidates, paths) {
    for (let i = 0; i < candidates.length; i++) {
        for (let j = 0; j < paths.length; j++) {
            const raw = getPath(candidates[i], paths[j]);
            if (raw === null || raw === undefined || typeof raw === 'object' || typeof raw === 'boolean') continue;
            const text = String(raw).replace(CONTROL_CHAR_RE, '').trim();
            if (text) return text.slice(0, 64);
        }
    }
    return '';
}

function pickDetailBarcode(candidates, paths) {
    for (let i = 0; i < candidates.length; i++) {
        for (let j = 0; j < paths.length; j++) {
            const raw = getPath(candidates[i], paths[j]);
            if (raw === null || raw === undefined || typeof raw === 'object' || typeof raw === 'boolean') continue;
            const text = String(raw);
            if (text.trim() || CONTROL_CHAR_TEST_RE.test(text)) return text;
        }
    }
    return '';
}

function detailBarcodeMismatch(value, barcode) {
    if (!value) return false;
    return typeof value !== 'string' || CONTROL_CHAR_TEST_RE.test(value) || !BARCODE_RE.test(value.trim())
        || value.trim().toUpperCase() !== barcode.toUpperCase();
}

function invalidDetailBarcodeResponse() {
    return json(502, { error: 'ZTO returned an invalid barcode', code: 'ZTO_INVALID_RESPONSE' });
}

function pickTexts(candidates, paths, max) {
    const out = [];
    for (let i = 0; i < candidates.length; i++) {
        for (let j = 0; j < paths.length; j++) {
            const raw = getPath(candidates[i], paths[j]);
            if (raw === null || raw === undefined || typeof raw === 'object' || typeof raw === 'boolean') continue;
            const text = String(raw).replace(CONTROL_CHAR_RE, '').trim().slice(0, 64);
            if (text && out.indexOf(text) === -1) out.push(text);
            if (out.length >= max) return out;
        }
    }
    return out;
}

function pickNumber(candidates, paths) {
    for (let i = 0; i < candidates.length; i++) {
        for (let j = 0; j < paths.length; j++) {
            const raw = getPath(candidates[i], paths[j]);
            if (raw === null || raw === undefined || raw === '' || typeof raw === 'object' || typeof raw === 'boolean') continue;
            const value = Number(raw);
            if (Number.isFinite(value)) return value < 0 ? 0 : value;
        }
    }
    return null;
}

function pickSignedVerdict(candidates, signed) {
    if (!signed || !signed.paths.length || !signed.values.length) return null;
    for (let i = 0; i < candidates.length; i++) {
        for (let j = 0; j < signed.paths.length; j++) {
            const raw = getPath(candidates[i], signed.paths[j]);
            if (raw === null || raw === undefined || typeof raw === 'object') continue;
            const text = String(raw).replace(CONTROL_CHAR_RE, '').trim().toLowerCase();
            if (!text) continue;
            return signed.values.indexOf(text) !== -1;
        }
    }
    return null;
}

function extractOrder(config, upstream) {
    const candidates = orderCandidates(upstream);
    if (!candidates.length) return null;
    const phone = pickText(candidates, config.phonePaths);
    const cod = pickNumber(candidates, config.codPaths);
    const dod = pickNumber(candidates, config.dodPaths);
    const shown = phoneIsPlaceholder(phone) ? '' : phone;
    if (!shown && cod === null && dod === null) return null;
    const order = {
        barcode: pickText(candidates, config.barcodePaths),
        phone: shown,
        cod: cod === null ? 0 : cod,
        dod: dod === null ? 0 : dod,
        signed: pickSignedVerdict(candidates, config.signed)
    };
    if (config.detailBranchPaths.length) order.branches = pickTexts(candidates, config.detailBranchPaths, DETAIL_BRANCH_VALUES_MAX);
    return order;
}

function abortError() {
    const error = new Error('ZTO_UPSTREAM_TIMEOUT');
    error.name = 'AbortError';
    return error;
}

async function requestOnce(config, headers, barcode, timeoutMs, session, plan) {
    const controller = new AbortController();
    let timer = null;
    const settleGuard = new Promise((_, reject) => {
        timer = setTimeout(() => {
            try { controller.abort(); } catch (_) {}
            reject(abortError());
        }, timeoutMs);
    });
    settleGuard.catch(() => {});

    async function attempt() {
        const target = new URL(plan ? plan.href : config.endpoint.href);
        const init = {
            method: plan ? 'POST' : config.method,
            headers,
            signal: controller.signal,
            redirect: 'manual'
        };
        if (plan) {
            init.body = JSON.stringify(plan.body);
        } else if (config.method === 'POST') {
            init.body = JSON.stringify(fillTemplate(config.bodyTemplate, barcode, 0));
        } else {
            target.searchParams.set(config.queryParam, barcode);
        }

        noteArgusUpstreamHost(target.hostname, plan ? '' : target.pathname);
        const response = await require('./zto-palm').ztoFetch(target.href, init, true);
        if (controller.signal.aborted) throw abortError();
        noteUpstreamSetCookie(response);
        const contentType = response.headers && response.headers.get
            ? (response.headers.get('content-type') || '')
            : '';

        if (response.status === 401 || response.status === 403
            || (response.status >= 300 && response.status < 400)
            || (response.ok && /^text\/html\b/i.test(contentType))) {
            return { kind: 'authRejected' };
        }
        if (response.status === 429) {
            return {
                kind: 'fatal',
                response: json(429, { error: 'ZTO rate limit reached', code: 'ZTO_RATE_LIMITED' })
            };
        }
        if (response.status >= 500) {
            return {
                kind: 'transient',
                response: json(502, { error: 'ZTO HTTP ' + response.status, code: 'ZTO_UPSTREAM_UNAVAILABLE' })
            };
        }

        let upstream;
        try {
            upstream = config.trustedRestore
                ? await require('./zto-restore-http.cjs').readBoundedJson(response, 4 * 1024 * 1024, controller)
                : await response.json();
        } catch (_) {
            return {
                kind: 'fatal',
                response: json(502, {
                    error: 'ZTO returned non-JSON (HTTP ' + response.status + ')',
                    code: 'ZTO_INVALID_RESPONSE'
                })
            };
        }

        if (ztoAuthRejected(response, upstream)) return { kind: 'authRejected' };
        noteCookieRenewal(session, response);
        if (!response.ok || !upstreamSucceeded(upstream)) {
            noteUpstreamReject(response.status, upstream);
            return {
                kind: 'fatal',
                response: json(502, {
                    error: 'ZTO rejected the request (HTTP ' + response.status + ')',
                    code: 'ZTO_UPSTREAM_REJECTED'
                })
            };
        }

        if (plan) {
            const built = plan.extract(upstream);
            if (!built) {
                return {
                    kind: 'fatal',
                    response: json(502, {
                        error: 'ZTO list response has no rows',
                        code: 'ZTO_UPSTREAM_REJECTED'
                    })
                };
            }
            return { kind: 'ok', body: built };
        }

        if (detailBarcodeMismatch(pickDetailBarcode(orderCandidates(upstream), config.barcodePaths), barcode)) {
            return { kind: 'fatal', response: invalidDetailBarcodeResponse() };
        }
        const order = extractOrder(config, upstream);
        if (!order) {
            const candidates = orderCandidates(upstream);
            const held = candidates.length ? pickText(candidates, config.barcodePaths) : '';
            return { kind: 'notFound', recordHeld: !!held && held.toUpperCase() === barcode.toUpperCase(),
                recordSigned: candidates.length ? pickSignedVerdict(candidates, config.signed) : null,
                recordBranches: config.detailBranchPaths.length ? pickTexts(candidates, config.detailBranchPaths, DETAIL_BRANCH_VALUES_MAX) : [] };
        }
        const body = {
            success: true,
            found: true,
            barcode: order.barcode || barcode,
            phone: order.phone,
            cod: order.cod,
            dod: order.dod,
            ztoClosed: order.signed
        };
        const from = pickText(orderCandidates(upstream), LIST_ORIGIN_PATHS).replace(/\s+/g, ' ').trim();
        if (from) body.from = from;
        if (order.branches) body.branches = order.branches;
        return { kind: 'ok', body: body, barcodeConfirmed: !!order.barcode && order.barcode.toUpperCase() === barcode.toUpperCase() };
    }

    const upstreamStartedAt = Date.now();
    const work = attempt();
    work.catch(() => {});
    try {
        return await Promise.race([work, settleGuard]);
    } catch (error) {
        if (error && error.name === 'AbortError') {
            return {
                kind: 'transient',
                response: json(504, { error: 'ZTO request timed out', code: 'ZTO_TIMEOUT' })
            };
        }
        return {
            kind: 'transient',
            response: json(502, { error: 'Unable to reach ZTO', code: 'ZTO_UNAVAILABLE' })
        };
    } finally {
        if (timer) clearTimeout(timer);
        noteUpstreamTiming(plan ? (upstreamTimingSignal[plan.kind] ? plan.kind : 'arrival') : 'detail', upstreamStartedAt, controller.signal.aborted);
    }
}

async function fetchOrder(config, headers, barcode, startedAt, session, plan) {
    let attempt = 0;
    let lastTransient = null;
    for (;;) {
        const remaining = config.budgetMs - elapsedSince(startedAt);
        if (remaining <= 1200) return lastTransient || budgetTimeoutOutcome();
        const timeoutMs = Math.max(1000, Math.min(config.upstreamTimeoutMs, remaining - 200));
        const outcome = await requestOnce(config, headers, barcode, timeoutMs, session, plan);
        if (outcome.kind !== 'transient') return outcome;
        lastTransient = { kind: 'fatal', response: outcome.response };
        attempt += 1;
        if (attempt > config.retries) return lastTransient;
        const backoffMs = 250 * attempt;
        if (config.budgetMs - elapsedSince(startedAt) <= backoffMs + 1500) return lastTransient;
        await delay(backoffMs);
    }
}

function budgetTimeoutOutcome() {
    return { kind: 'fatal', response: json(504, { error: 'ZTO request timed out', code: 'ZTO_TIMEOUT' }) };
}

function joinWithinBudget(run, config, startedAt) {
    const left = budgetLeftMs(config, startedAt) - 200;
    if (!(left > 0)) return Promise.resolve(budgetTimeoutOutcome());
    let timer = null;
    const guard = new Promise((resolve) => { timer = setTimeout(() => resolve(budgetTimeoutOutcome()), left); });
    return Promise.race([run, guard]).finally(() => clearTimeout(timer));
}

function budgetLeftMs(config, startedAt) {
    return config.budgetMs - elapsedSince(startedAt);
}

function certsTimeoutMs(config, startedAt) {
    const left = budgetLeftMs(config, startedAt) - config.upstreamTimeoutMs;
    if (left >= FIREBASE_CERTS_MAX_TIMEOUT_MS) return FIREBASE_CERTS_MAX_TIMEOUT_MS;
    return left > FIREBASE_CERTS_MIN_TIMEOUT_MS ? left : FIREBASE_CERTS_MIN_TIMEOUT_MS;
}

function cookieReadTimeoutMs(config, startedAt) {
    const left = budgetLeftMs(config, startedAt);
    if (!cookieState.value) {
        const cold = Math.min(COOKIE_STORE_TIMEOUT_MS,
            left - COOKIE_BUDGET_RESERVE_MS - COOKIE_COLD_UPSTREAM_RESERVE_MS);
        if (cold >= COOKIE_READ_MIN_TIMEOUT_MS) return cold;
        const floor = Math.min(COOKIE_READ_MIN_TIMEOUT_MS, left - COOKIE_BUDGET_RESERVE_MS);
        return floor > 0 ? floor : 0;
    }
    const room = left - COOKIE_BUDGET_RESERVE_MS - config.upstreamTimeoutMs;
    if (room >= COOKIE_READ_MIN_TIMEOUT_MS) return Math.min(COOKIE_STORE_TIMEOUT_MS, room);
    return 0;
}

function cookieRenewTimeoutMs(config, startedAt) {
    const room = budgetLeftMs(config, startedAt) - COOKIE_BUDGET_RESERVE_MS;
    if (room < COOKIE_WRITE_MIN_TIMEOUT_MS) return 0;
    return Math.min(COOKIE_RENEW_WRITE_TIMEOUT_MS, room);
}

async function retryAfterAuthRejected(netlifyEvent, config, barcode, startedAt, previousCookie, plan, companion, verifyRestore = false) {
    if (process.env.ZTO_AUTHORIZATION || process.env.ZTO_TOKEN) return null;
    if (budgetLeftMs(config, startedAt) < COOKIE_REFRESH_RETRY_RESERVE_MS) return null;
    const readMs = cookieReadTimeoutMs(config, startedAt);
    if (!(readMs > 0)) return null;
    let fresh;
    try {
        fresh = await resolveCookieCredential(netlifyEvent, process.env, { fresh: true, timeoutMs: readMs });
    } catch (_) {
        return null;
    }
    if (!fresh.cookie || fresh.cookie === previousCookie) {
        invalidateCookieCache(fresh);
        return null;
    }
    let built;
    try {
        built = buildHeaders(config, process.env, fresh.cookie, !!plan);
    } catch (_) {
        return null;
    }
    if (!built.authKind) return null;
    const flightKey = (plan ? plan.cacheKey : config.fingerprint + '|' + barcode.toUpperCase())
        + '|' + (cookieFingerprint(fresh.cookie) || '-');
    const rerun = companion
        ? companion.run.then((prior) => (prior && prior.kind === 'authRejected'
            ? runSharedLookup(companion.plan.cacheKey + '|' + (cookieFingerprint(fresh.cookie) || '-'),
                config, built.headers, barcode, fresh, startedAt, companion.plan).catch(() => null)
            : prior))
        : null;
    let outcome;
    try {
        outcome = await (verifyRestore ? fetchOrder(config, built.headers, barcode, startedAt, fresh, plan)
            : runSharedLookup(flightKey, config, built.headers, barcode, fresh, startedAt, plan));
    } catch (_) {
        return null;
    }
    const companionRun = companion ? (outcome.kind === 'ok' ? rerun : companion.run) : null;
    return { outcome: outcome, session: fresh, companionRun: companionRun, headers: built.headers };
}

function storeCachedBody(key, body, negative) {
    resultCache.delete(key);
    resultCache.set(key, { at: Date.now(), body, negative: !!negative });
    while (resultCache.size > CACHE_MAX) {
        resultCache.delete(resultCache.keys().next().value);
    }
}

function readCachedBody(key, ttlMs, negativeTtlMs) {
    const hit = resultCache.get(key);
    if (!hit) return null;
    const limit = hit.negative ? (negativeTtlMs || 0) : ttlMs;
    if (limit <= 0) {
        resultCache.delete(key);
        return null;
    }
    if (elapsedSince(hit.at) >= limit) {
        resultCache.delete(key);
        return null;
    }
    return hit.body;
}

function runSharedLookup(key, config, headers, barcode, session, startedAt, plan) {
    const existing = inFlight.get(key);
    if (existing) return joinWithinBudget(existing, config, startedAt);
    const run = fetchOrder(config, headers, barcode, startedAt, session, plan);
    inFlight.set(key, run);
    run.then(() => {}, () => {}).then(() => {
        if (inFlight.get(key) === run) inFlight.delete(key);
    });
    return run;
}

function detailIdentityOf(event) {
    return String((event.headers && (event.headers[ID_TOKEN_HEADER] || event.headers['X-Zoe-Id-Token'])) || '');
}

async function resolveDetailAccess(event, config, startedAt, readIdentity) {
    const trusted = trustedRestoreIdentities.get(event);
    if (trusted) return { verified: true, site: trusted.branch, binding: 'server' };
    const mode = config.detailIdentity;
    if (mode === 'off') return { verified: false, site: '' };
    const signal = detailAccessSignal;
    const idToken = detailIdentityOf(event);
    let reason = 'idtoken:missing';
    if (idToken) {
        const identity = await (readIdentity ? readIdentity(idToken) : resolveListIdentity(idToken, config, startedAt, process.env));
        if (identity.auth.ok) {
            signal.verified++;
            return { verified: true, site: identity.site.code || '', binding: identity.binding || '' };
        }
        reason = identity.auth.reason || 'idtoken:invalid';
    }
    const transient = DETAIL_IDENTITY_TRANSIENT_REASONS.indexOf(reason) !== -1;
    if (!idToken) signal.missing++;
    else if (transient) signal.unavailable++;
    else signal.rejected++;
    if (mode !== 'require') return { verified: false, site: '' };
    const safeReason = SAFE_REASON_RE.test(reason) ? reason : 'idtoken:invalid';
    if (transient) {
        return { response: json(503, { error: 'ZTO identity check is unavailable', code: 'ZTO_IDENTITY_UNAVAILABLE', reason: safeReason }) };
    }
    if (DETAIL_IDENTITY_SERVER_REASONS.indexOf(reason) !== -1) {
        return { response: json(503, { error: 'ZTO proxy configuration is invalid', code: 'ZTO_CONFIG_INVALID', reason: safeReason }) };
    }
    return { response: json(401, { error: 'ZTO identity required', code: 'ZTO_IDENTITY_REQUIRED', reason: safeReason }) };
}

function detailBranchActive(config) {
    return config.detailBranchPaths.length > 0 && config.detailIdentity !== 'off';
}

function detailAccessIsAwaited(config) {
    return config.detailIdentity === 'require' || detailBranchActive(config);
}

async function detailAccessFor(event, config, startedAt) {
    if (detailAccessIsAwaited(config)) return resolveDetailAccess(event, config, startedAt);
    resolveDetailAccess(event, config, startedAt).catch(() => {});
    return null;
}

function palmDeps(event, config, startedAt, keyLabel) {
    let idPromise = null;
    let accessPromise = null;
    const getIdentity = (token) => {
        const trusted = trustedRestoreIdentities.get(event);
        if (trusted) return Promise.resolve({ auth: { ok: true, uid: trusted.uid },
            site: { code: trusted.branch, reason: '' }, binding: 'server' });
        if (!idPromise) idPromise = resolveListIdentity(token, config, startedAt, process.env);
        return idPromise;
    };
    const getAccess = () => {
        if (!accessPromise) accessPromise = resolveDetailAccess(event, config, startedAt, getIdentity);
        return accessPromise;
    };
    return {
        headerOf,
        keyLabel,
        trustedRestore: config.trustedRestore === true,
        blobStore: () => openCookieStore(event),
        upstreamMs: () => Math.max(1000, Math.min(config.upstreamTimeoutMs, budgetLeftMs(config, startedAt) - 200)),
        loginAccess: () => (config.detailIdentity === 'require' ? getAccess() : null),
        identitySite: () => {
            const token = detailIdentityOf(event);
            return token ? getIdentity(token)
                .then((identity) => (identity.auth.ok && identity.site.code ? identity.site.code : ''), () => '') : '';
        },
        lookupAccess: () => {
            if (detailAccessIsAwaited(config)) return getAccess();
            getAccess().catch(() => {});
            return null;
        },
        project: (row) => ({
            cod: pickNumber([row], ['cod']),
            dod: pickNumber([row], ['dod']),
            branches: config.detailBranchPaths.length ? pickTexts([row], config.detailBranchPaths, DETAIL_BRANCH_VALUES_MAX) : null
        }),
        finish: (access, body, barcode) => detailResponseBody(config, access, body, barcode, false),
        listRange,
        listSignedRange,
        arrivalPlan: (site, range, page) => listPlan({ ...config,
            list: { ...config.list, scanType: '03', pageSize: 100, url: new URL(DEFAULT_LIST_URL) }
        }, site, range, page, 'arrival'),
        siblingBranches: (site) => projectSiblingBranches(site, process.env),
        remainingMs: () => Math.max(0, budgetLeftMs(config, startedAt) - 200),
        listPageSize: config.list.pageSize,
        listMaxPages: config.list.maxPages,
        noteTiming: noteUpstreamTiming,
        timingReport: upstreamTimingBody,
        runtimeReport
    };
}

function detailBranchRefusal(config, access, body) {
    if (!detailBranchActive(config) || !access || !access.verified || !body || body.found !== true) return '';
    const branches = Array.isArray(body.branches) ? body.branches : [];
    branches.forEach((value) => {
        if (detailAccessSignal.seen.size < DETAIL_BRANCH_SEEN_MAX) detailAccessSignal.seen.add(value);
    });
    if (!branches.length) {
        detailAccessSignal.branchMissing++;
        return 'branch:missing';
    }
    if (access.binding === 'unbound') {
        detailAccessSignal.other++;
        return 'branch:project-unbound';
    }
    const site = String(access.site || '').trim().toLowerCase();
    if (site && branches.some((value) => String(value).trim().toLowerCase() === site)) {
        detailAccessSignal.matched++;
        return '';
    }
    detailAccessSignal.other++;
    if (site) return 'branch:other';
    return access.binding === 'mismatch' ? 'branch:project-mismatch' : 'branch:no-account-site';
}

function detailResponseBody(config, access, body, barcode, cached) {
    const refusal = detailBranchRefusal(config, access, body);
    if (refusal) {
        return { success: false, found: false, barcode: barcode, code: 'ZTO_OTHER_BRANCH', reason: refusal, cached: cached };
    }
    const out = Object.assign({}, body, { cached: cached });
    delete out.branches;
    return out;
}

function detailAccessReport(config, keyLabel, proxyKeys) {
    return {
        keyLabel: keyLabel || null,
        keys: proxyKeys.keys.length,
        invalidKeys: proxyKeys.invalid,
        identity: config.detailIdentity,
        verified: detailAccessSignal.verified,
        missing: detailAccessSignal.missing,
        rejected: detailAccessSignal.rejected,
        unavailable: detailAccessSignal.unavailable,
        branch: {
            paths: config.detailBranchPaths.slice(0, 4),
            active: detailBranchActive(config),
            matched: detailAccessSignal.matched,
            other: detailAccessSignal.other,
            missing: detailAccessSignal.branchMissing,
            seen: Array.from(detailAccessSignal.seen),
            unboundProjects: unboundProjectCount(process.env)
        }
    };
}

function unboundProjectCount(env) {
    const projects = readProjectEntries(env);
    return projects.ids.filter((id) => !projects.branches[id]).length;
}

function configErrorResponse(error) {
    const body = { error: 'ZTO proxy configuration is invalid', code: 'ZTO_CONFIG_INVALID' };
    const reason = error instanceof ZtoConfigError ? error.reason : '';
    if (reason && SAFE_REASON_RE.test(reason)) body.reason = reason;
    return json(503, body);
}

async function prewarmCookieCredential(netlifyEvent) {
    if (cookieState.value && elapsedSince(cookieState.at) < COOKIE_CACHE_TTL_MS) return;
    try {
        await resolveCookieCredential(netlifyEvent, process.env, { blocking: true });
    } catch (_) {}
}

function diagnosticsBody(config, headers, authKind, credential) {
    const verdictMatches = credential && credential.identity === cookieState.authIdentity;
    return {
        ok: true,
        code: 'ZTO_DIAG',
        auth: authKind || 'none',
        cookie: {
            source: (credential && credential.source) || 'none',
            fingerprint: cookieFingerprint(credential && credential.cookie) || null,
            ageMs: cookieState.at ? elapsedSince(cookieState.at) : null,
            blobSyncAgeMs: credential && credential.source === 'blob' ? blobStampAgeMs(cookieState.blobSyncedAt) : null,
            blobRenewAgeMs: credential && credential.source === 'blob' ? blobStampAgeMs(cookieState.blobRenewedAt) : null,
            storeReason: cookieState.storeReason || null,
            renewals: cookieState.renewals,
            authRejectedAgeMs: verdictMatches && cookieState.authRejectedAt
                ? elapsedSince(cookieState.authRejectedAt)
                : null,
            authAcceptedAgeMs: verdictMatches && cookieState.authAcceptedAt
                ? elapsedSince(cookieState.authAcceptedAt)
                : null
        },
        endpoint: {
            host: config.endpoint.hostname,
            path: config.endpoint.pathname,
            method: config.method
        },
        requestHeaders: Object.keys(headers).sort(),
        browserHeaders: Object.prototype.hasOwnProperty.call(headers, 'Origin'),
        fields: {
            phone: config.phonePaths.slice(0, 4),
            cod: config.codPaths.slice(0, 4),
            dod: config.dodPaths.slice(0, 4),
            barcode: config.barcodePaths.slice(0, 4),
            signed: config.signed.paths.slice(0, 4),
            signedValues: config.signed.values.length,
            signedReason: config.signed.reason || null
        },
        list: {
            enabled: config.list.enabled,
            siteFromRequest: true,
            reason: config.list.reason || null,
            host: config.list.url ? config.list.url.hostname : null,
            path: config.list.url ? config.list.url.pathname : null,
            pageSize: config.list.pageSize,
            maxPages: config.list.maxPages,
            scanTypeIsDefault: config.list.scanType === DEFAULT_LIST_SCAN_TYPE,
            scanDescIsDefault: config.list.scanDesc === DEFAULT_LIST_SCAN_DESC,
            scanDescEnforced: config.list.scanDescs.length > 0,
            signedEnabled: !!config.list.signedType,
            signedReason: config.list.signedReason || null,
            signedTypeIsDefault: config.list.signedType === DEFAULT_LIST_SIGNED_SCAN_TYPE,
            signedDescIsDefault: config.list.signedDesc === DEFAULT_LIST_SIGNED_SCAN_DESC,
            returnedEnabled: !!config.list.returnType,
            returnedReason: config.list.returnReason || null,
            returnedTypeIsDefault: config.list.returnType === DEFAULT_LIST_RETURN_SCAN_TYPE,
            sentEnabled: !!config.list.sendType,
            sentReason: config.list.sendReason || null,
            sentTypeIsDefault: config.list.sendType === DEFAULT_LIST_SEND_SCAN_TYPE,
            problemEnabled: !!config.list.problemType,
            problemReason: config.list.problemConfigReason || null,
            problemTypeIsDefault: config.list.problemType === DEFAULT_LIST_PROBLEM_SCAN_TYPE,
            misplacedReasonsAreDefault: config.list.misplacedReasons.join('|') === DEFAULT_LIST_MISPLACED_REASONS,
            signedMismatch: {
                observed: signedMismatchSignal.keys.size > 0,
                count: signedMismatchSignal.keys.size,
                ageMs: signedMismatchSignal.at ? elapsedSince(signedMismatchSignal.at) : null,
                texts: Array.from(signedMismatchSignal.texts),
                expected: config.list.signedDescs.length ? config.list.signedDescs.slice() : null
            },
            cacheTtlMs: config.listCacheTtlMs,
            signedCacheTtlMs: Math.min(config.listCacheTtlMs, LIST_SIGNED_CACHE_TTL_MAX_MS)
        },
        timing: {
            upstreamTimeoutMs: config.upstreamTimeoutMs,
            budgetMs: config.budgetMs,
            retries: config.retries,
            cacheTtlMs: config.cacheTtlMs,
            notFoundCacheTtlMs: config.notFoundCacheTtlMs
        },
        cacheEntries: resultCache.size,
        upstreamReject: {
            observed: upstreamRejectSignal.count > 0,
            count: upstreamRejectSignal.count,
            status: upstreamRejectSignal.status || null,
            code: upstreamRejectSignal.code || null,
            ageMs: upstreamRejectSignal.at ? elapsedSince(upstreamRejectSignal.at) : null
        },
        upstreamTiming: upstreamTimingBody(),
        runtime: runtimeReport(),
        sessionRenewal: {
            observed: upstreamCookieSignal.seenAt > 0,
            setCookie: upstreamCookieSignal.setCookie,
            names: upstreamCookieSignal.names,
            ageMs: upstreamCookieSignal.seenAt ? elapsedSince(upstreamCookieSignal.seenAt) : null
        }
    };
}

const NATIVE_APP_ORIGINS = new Set(['https://localhost']);
const CORS_HEADER_NAME_RE = /^[A-Za-z0-9-]{1,64}$/;
const QUERY_HEADER = 'x-zoe-query';
const QUERY_HEADER_MAX = 2048;

function headerOf(event, name) {
    const headers = (event && event.headers) || {};
    const lower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === lower) return String(headers[key] || '');
    }
    return '';
}

function corsHeadersFor(event) {
    const origin = headerOf(event, 'origin');
    if (!NATIVE_APP_ORIGINS.has(origin)) return null;
    const out = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Max-Age': '7200',
        Vary: 'Origin'
    };
    const requested = headerOf(event, 'access-control-request-headers')
        .split(',').map((h) => h.trim()).filter(Boolean);
    if (requested.length && requested.length <= 12 && requested.every((h) => CORS_HEADER_NAME_RE.test(h))) {
        out['Access-Control-Allow-Headers'] = requested.join(', ');
    }
    return out;
}

function requestQuery(event) {
    const direct = event && event.queryStringParameters;
    if (direct && typeof direct === 'object' && Object.keys(direct).length) return direct;
    const raw = headerOf(event, QUERY_HEADER);
    if (!raw || raw.length > QUERY_HEADER_MAX) return direct || {};
    const out = Object.create(null);
    try {
        for (const [key, value] of new URLSearchParams(raw)) {
            if (!(key in out)) out[key] = value;
        }
    } catch (_) {
        return direct || {};
    }
    return out;
}

function withCors(event, response) {
    const cors = corsHeadersFor(event);
    if (!cors || !response || typeof response !== 'object') return response;
    response.headers = Object.assign({}, response.headers || {}, cors);
    return response;
}

async function handler(event) {
    return withCors(event, await handleRequest(event));
}

exports.handler = handler;

exports.createModernHandler = function createModernHandler(blobs) {
    const fixedSDK = Object.freeze({ getStore: blobs.getStore });
    return async function modernHandler(event) {
        modernBlobsEvents.set(event, fixedSDK);
        try {
            const response = await handler(event);
            if (response && [204, 205, 304].includes(response.statusCode)) {
                return Object.assign({}, response, { body: null });
            }
            return response;
        } finally {
            modernBlobsEvents.delete(event);
        }
    };
};

exports.createTrustedRestoreHandler = function createTrustedRestoreHandler(blobs) {
    const run = exports.createModernHandler(blobs);
    return async function trustedRestoreHandler(event, identity) {
        if (!identity || typeof identity.uid !== 'string' || !identity.uid
            || typeof identity.scope !== 'string' || !identity.scope
            || typeof identity.branch !== 'string' || !LIST_SITE_CODE_RE.test(identity.branch)
            || !Number.isFinite(identity.expiresAt) || identity.expiresAt <= Date.now()
            || !Number.isFinite(identity.basis) || identity.basis <= 0 || identity.basis > Date.now()) {
            return json(401, { code: 'ZTO_RESTORE_IDENTITY_REQUIRED' });
        }
        trustedRestoreIdentities.set(event, Object.freeze({ ...identity }));
        try { return await run(event); }
        finally { trustedRestoreIdentities.delete(event); }
    };
};

exports.verifyRestoreFirebaseActor = async function verifyRestoreFirebaseActor(token, env, readCerts, timeoutMs) {
    if (typeof readCerts !== 'function') return { ok: false, reason: 'idtoken:certs' };
    const projects = readProjectEntries(env);
    const actor = await verifyIdToken(token, projects.ids, timeoutMs, readCerts);
    if (!actor.ok) return actor;
    const branch = siteCodeFromEmail(actor.email, siteEmailPrefix(env));
    const branches = projects.branches[actor.aud];
    if (!branch || !branches || !branches.includes(branch.toLowerCase())) return { ok: false, reason: 'site:project-branch' };
    const now = Date.now();
    if (!Number.isFinite(actor.authTime) || actor.authTime <= 0 || actor.authTime > now
        || now - actor.authTime >= 4 * 60 * 60 * 1000 || actor.expiresAt <= now) return { ok: false, reason: 'idtoken:session-expired' };
    return { ...actor, branch, backend: 'firebase', scope: actor.aud,
        expiresAt: Math.min(actor.expiresAt, actor.authTime + 4 * 60 * 60 * 1000) };
};

async function handleRequest(event) {
    const startedAt = Date.now();
    if (event.httpMethod === 'OPTIONS') {
        if (!require('./zto-palm').isPalmPreflight(requestQuery(event), headerOf(event, 'access-control-request-headers'))) {
            await prewarmCookieCredential(event);
        }
        return { statusCode: 204, headers: { Allow: 'GET, POST, OPTIONS', 'Cache-Control': 'no-store' }, body: '' };
    }
    const palmQuery = requestQuery(event);
    if (event.httpMethod !== 'GET' && !(event.httpMethod === 'POST' && palmQuery.palm && require('./zto-palm').isPalmPost(palmQuery))) {
        return json(405, { error: 'Method not allowed' });
    }

    const proxyKeys = readProxyKeys(process.env);
    const suppliedKey = (event.headers && (event.headers['x-zoe-proxy-key'] || event.headers['X-Zoe-Proxy-Key'])) || '';
    if (!proxyKeys.keys.length) {
        const notConfigured = { error: 'ZTO proxy is not configured', code: 'ZTO_PROXY_NOT_CONFIGURED' };
        if (proxyKeys.invalid) notConfigured.reason = 'proxy-keys:invalid';
        return json(503, notConfigured);
    }
    const keyLabel = matchProxyKey(proxyKeys.keys, suppliedKey);
    if (!keyLabel) {
        return json(401, { error: 'Invalid proxy key' });
    }

    let config;
    try {
        config = readConfig(process.env);
    } catch (error) {
        return configErrorResponse(error);
    }

    const trustedRestore = trustedRestoreIdentities.get(event);
    if (trustedRestore) {
        config.detailIdentity = 'require';
        config.trustedRestore = true;
        config.trustedRestoreBasis = trustedRestore.basis;
        config.trustedRestoreSite = trustedRestore.branch;
        config.trustedRestoreSignal = trustedRestore.signal;
        if (!palmQuery.palm && !config.detailBranchPaths.length) return json(503, { code: 'ZTO_RESTORE_UNCONFIRMED' });
        config.budgetMs = Math.min(config.budgetMs, Math.max(0, trustedRestore.expiresAt - Date.now()));
        if (config.budgetMs < 500) return json(401, { code: 'ZTO_RESTORE_IDENTITY_REQUIRED' });
    }

    if (palmQuery.palm && require('./zto-palm').isPalmQuery(palmQuery)) {
        return require('./zto-palm').handlePalm(event, palmQuery, suppliedKey, palmDeps(event, config, startedAt, keyLabel));
    }

    const query = requestQuery(event);
    const wantsDiagnostics = String(query.diag || '') === '1';
    const wantsFreshCookie = wantsDiagnostics && String(query.fresh || '') === '1';
    const barcode = String(query.barcode || '').trim();

    const wantsList = !wantsDiagnostics && String(query.list || '') === '1';
    const verifyRestore = !wantsDiagnostics && !wantsList && String(query.restore || '') === '1';
    const wantsStatus = !wantsDiagnostics && !wantsList && !verifyRestore && String(query.status || '') === '1';
    let plan = null;
    let companion = null;
    let branchPlans = [];
    if (wantsList) {
        const idToken = (event.headers && (event.headers[ID_TOKEN_HEADER] || event.headers['X-Zoe-Id-Token'])) || '';
        const identity = await resolveListIdentity(idToken, config, startedAt, process.env);
        const auth = identity.auth;
        const site = identity.site;
        if (!auth.ok && site.reason === auth.reason) {
            return json(200, {
                success: false, list: true, enabled: false,
                code: 'ZTO_LIST_NOT_CONFIGURED', reason: auth.reason
            });
        }
        if (auth.ok && site.reason) {
            return json(200, {
                success: false, list: true, enabled: false,
                code: 'ZTO_LIST_NOT_CONFIGURED', reason: 'site:no-account'
            });
        }
        if (!config.list.enabled || site.reason) {
            return json(200, {
                success: false,
                list: true,
                enabled: false,
                code: 'ZTO_LIST_NOT_CONFIGURED',
                reason: config.list.reason || site.reason
            });
        }
        const range = listRange(query.from, query.to);
        if (!range) {
            return json(400, {
                error: 'Invalid list date range',
                code: 'ZTO_LIST_RANGE_INVALID'
            });
        }
        const page = Number(String(query.page || '1').trim());
        if (!Number.isInteger(page) || page < 1 || page > config.list.maxPages) {
            return json(400, { error: 'Invalid list page', code: 'ZTO_LIST_PAGE_INVALID' });
        }
        const signedOnly = String(query.signed || '') === '1';
        if (signedOnly && !config.list.signedType) {
            return json(200, {
                success: true, list: true, enabled: true, kind: 'signed', page: page,
                site: site.code, siteName: '', pages: 0, total: 0, rows: [],
                otherScans: 0, signedScans: 0, signed: null, signedOk: false,
                reason: config.list.signedReason || 'signed:off'
            });
        }
        const returnedOnly = !signedOnly && String(query.returned || '') === '1';
        if (returnedOnly && !config.list.returnType) {
            return json(200, {
                success: true, list: true, enabled: true, kind: 'returned', page: page,
                site: site.code, siteName: '', pages: 0, total: 0, rows: [],
                otherScans: 0, signedScans: 0, returnedScans: 0, returned: null, returnedOk: false,
                reason: config.list.returnReason || 'returned:off'
            });
        }
        const sentOnly = !signedOnly && !returnedOnly && String(query.sent || '') === '1';
        if (sentOnly && !config.list.sendType) {
            return json(200, {
                success: true, list: true, enabled: true, kind: 'sent', page: page,
                site: site.code, siteName: '', pages: 0, total: 0, rows: [],
                otherScans: 0, signedScans: 0, sentScans: 0, sent: null, sentOk: false,
                reason: config.list.sendReason || 'sent:off'
            });
        }
        const problemOnly = !signedOnly && !returnedOnly && !sentOnly && String(query.problem || '') === '1';
        if (problemOnly && !config.list.problemType) {
            return json(200, {
                success: true, list: true, enabled: true, kind: 'problem', page: page,
                site: site.code, siteName: '', pages: 0, total: 0, rows: [],
                otherScans: 0, signedScans: 0, problemScans: 0, problem: null, problemOk: false,
                reason: config.list.problemConfigReason || 'problem:off'
            });
        }
        const exact = signedOnly && String(query.exact || '') === '1';
        plan = signedOnly
            ? listPlan(config, site.code, exact ? range : listSignedRange(range), page, 'signed')
            : listPlan(config, site.code, returnedOnly || sentOnly || problemOnly ? listSignedRange(range) : range, page,
                returnedOnly ? 'returned' : (sentOnly ? 'sent' : (problemOnly ? 'problem' : 'arrival')));
        if (exact) {
            branchPlans = listSignedBranchSites(identity).map((code) => listPlan(config, code, range, page, 'signed'));
            if (branchPlans.length) plan.cacheKey += '|B' + branchPlans.map((extra) => extra.body.condition.scanSiteCode).join(',');
        }
        if (!signedOnly && config.list.signedType && String(query.withSigned || '') === '1') {
            companion = listPlan(config, site.code, listSignedRange(range), page, 'signed');
            plan.cacheKey += '|S';
        }
    }

    if (!wantsDiagnostics && !plan && !BARCODE_RE.test(barcode)) {
        return json(400, { error: 'Invalid barcode', code: 'ZTO_BARCODE_INVALID' });
    }

    let access = null;
    if (!wantsDiagnostics && !plan) {
        access = await detailAccessFor(event, config, startedAt);
        if (access && access.response) return access.response;
    }

    const cacheKey = plan ? plan.cacheKey : config.fingerprint + '|' + barcode.toUpperCase();
    if (!wantsDiagnostics && !verifyRestore) {
        const early = plan
            ? readCachedBody(cacheKey, plan.cacheTtlMs, 0)
            : readCachedBody(cacheKey, config.cacheTtlMs, wantsStatus ? 0 : config.notFoundCacheTtlMs);
        if (early) {
            if (!plan && early.found === true && detailBarcodeMismatch(early.barcode, barcode)) {
                resultCache.delete(cacheKey);
                return invalidDetailBarcodeResponse();
            }
            return json(200, plan ? Object.assign({}, early, { cached: true }) : detailResponseBody(config, access, early, barcode, true));
        }
    }

    const lifeRead = wantsDiagnostics ? readCookieLife(event) : null;
    let session;
    let headers;
    let authKind;
    try {
        session = await resolveCookieCredential(event, process.env, {
            fresh: wantsFreshCookie,
            timeoutMs: wantsDiagnostics ? COOKIE_STORE_TIMEOUT_MS : cookieReadTimeoutMs(config, startedAt)
        });
        const built = buildHeaders(config, process.env, session.cookie, !!plan);
        headers = built.headers;
        authKind = built.authKind;
    } catch (error) {
        return configErrorResponse(error);
    }

    if (wantsDiagnostics) {
        const body = diagnosticsBody(config, headers, authKind, session);
        body.cookie.life = await lifeRead;
        return json(200, Object.assign(body,
            { fresh: wantsFreshCookie, access: detailAccessReport(config, keyLabel, proxyKeys) }));
    }

    if (!authKind) {
        return json(503, {
            error: 'ZTO authentication is not configured',
            code: 'ZTO_AUTH_NOT_CONFIGURED'
        });
    }

    const flightKey = cacheKey + '|' + (cookieFingerprint(session.cookie) || '-');

    let outcome;
    let companionRun = null;
    let branchRuns = [];
    const branchRunFor = (extra, runHeaders, runSession) => runSharedLookup(extra.cacheKey + '|' + (cookieFingerprint(runSession.cookie) || '-'),
        config, runHeaders, barcode, runSession, startedAt, extra).catch(() => null);
    try {
        const primaryRun = verifyRestore ? fetchOrder(config, headers, barcode, startedAt, session, plan)
            : runSharedLookup(flightKey, config, headers, barcode, session, startedAt, plan);
        if (companion) {
            companionRun = runSharedLookup(companion.cacheKey + '|' + (cookieFingerprint(session.cookie) || '-'),
                config, headers, barcode, session, startedAt, companion).catch(() => null);
        }
        branchRuns = branchPlans.map((extra) => branchRunFor(extra, headers, session));
        outcome = await primaryRun;
    } catch (_) {
        return json(502, { error: 'Unable to reach ZTO', code: 'ZTO_UNAVAILABLE' });
    }

    if (outcome.kind === 'authRejected') {
        session.renewal = '';
        invalidateCookieCache(session);
        noteCookieRejected(session);
        const retried = await retryAfterAuthRejected(event, config, barcode, startedAt, session.cookie, plan,
            companionRun && { plan: companion, run: companionRun }, verifyRestore);
        if (!retried) {
            await writeCookieLife(cookieLifeUpdate(session, true), cookieRenewTimeoutMs(config, startedAt));
            return json(401, { error: 'ZTO authentication rejected', code: 'ZTO_AUTH_EXPIRED' });
        }
        session = retried.session;
        headers = retried.headers;
        outcome = retried.outcome;
        companionRun = retried.companionRun;
        if (branchPlans.length && outcome.kind === 'ok') {
            branchRuns = branchRuns.map((run, i) => run.then((prior) => (prior && prior.kind === 'authRejected'
                ? branchRunFor(branchPlans[i], retried.headers, retried.session)
                : prior)));
        }
        if (outcome.kind === 'authRejected') {
            session.renewal = '';
            invalidateCookieCache(session);
            noteCookieRejected(session);
            await writeCookieLife(cookieLifeUpdate(session, true), cookieRenewTimeoutMs(config, startedAt));
            return json(401, { error: 'ZTO authentication rejected', code: 'ZTO_AUTH_EXPIRED' });
        }
    }

    const lifeUpdate = outcome.kind === 'ok' || outcome.kind === 'notFound' ? cookieLifeUpdate(session, false) : null;
    if (outcome.kind === 'ok' || outcome.kind === 'notFound') noteCookieAccepted(session);

    const companionOutcome = companionRun ? await companionRun : null;
    const branchOutcomes = branchRuns.length ? await Promise.all(branchRuns) : [];

    const storeWindowMs = cookieRenewTimeoutMs(config, startedAt);
    await Promise.all([flushCookieRenewal(session, storeWindowMs), writeCookieLife(lifeUpdate, storeWindowMs)]);

    if (outcome.kind === 'ok' && branchOutcomes.some((extra) => !extra || extra.kind !== 'ok')) {
        const failed = branchOutcomes.find((extra) => extra && extra.kind !== 'ok' && extra.response);
        return failed ? failed.response : json(502, { error: 'Unable to reach ZTO', code: 'ZTO_UNAVAILABLE' });
    }
    if (outcome.kind === 'ok') {
        let body = outcome.body;
        if (companion) body = mergeSignedCompanion(body, companionOutcome);
        if (branchOutcomes.length) body = mergeSignedBranches(body, branchOutcomes.map((extra) => extra.body));
        if (verifyRestore && config.trustedRestore) {
            if (outcome.barcodeConfirmed !== true || typeof body.ztoClosed !== 'boolean') {
                return json(503, { success: false, code: 'ZTO_RESTORE_UNCONFIRMED' });
            }
            const transitions = body.ztoClosed ? { restoreTransitionsVerified: true } : await cookieRestoreTransitions(config, headers, barcode, session, startedAt);
            if (!transitions) return json(503, { success: false, code: 'ZTO_RESTORE_UNCONFIRMED' });
            body = Object.assign({}, body, transitions);
            await flushCookieRenewal(session, cookieRenewTimeoutMs(config, startedAt));
        }
        const ttlMs = plan ? plan.cacheTtlMs : config.cacheTtlMs;
        if (ttlMs > 0 && (!companion || body.signedOk)) storeCachedBody(cacheKey, body);
        const response = plan ? Object.assign({}, body, { cached: false }) : detailResponseBody(config, access, body, barcode, false);
        if (verifyRestore && outcome.barcodeConfirmed === true && response.success === true && response.found === true) response.verifiedForRestore = true;
        return json(200, response);
    }
    if (outcome.kind === 'notFound') {
        const notFoundBody = { success: false, found: false, barcode, code: 'ZTO_NOT_FOUND' };
        if (config.notFoundCacheTtlMs > 0) storeCachedBody(cacheKey, notFoundBody, true);
        if ((verifyRestore || wantsStatus) && outcome.recordHeld) {
            const refusal = detailBranchRefusal(config, access, { found: true, branches: outcome.recordBranches });
            if (refusal) return json(200, { success: false, found: false, barcode, code: 'ZTO_OTHER_BRANCH', reason: refusal, cached: false });
            if (verifyRestore && config.trustedRestore) {
                if (typeof outcome.recordSigned !== 'boolean') return json(503, { success: false, code: 'ZTO_RESTORE_UNCONFIRMED' });
                const transitions = outcome.recordSigned ? { restoreTransitionsVerified: true } : await cookieRestoreTransitions(config, headers, barcode, session, startedAt);
                if (!transitions) return json(503, { success: false, code: 'ZTO_RESTORE_UNCONFIRMED' });
                await flushCookieRenewal(session, cookieRenewTimeoutMs(config, startedAt));
                return json(200, Object.assign({ success: false, found: false, barcode, code: 'ZTO_NO_CUSTOMER_DATA',
                    ztoClosed: outcome.recordSigned, cached: false, verifiedForRestore: true }, transitions));
            }
            return json(200, { success: false, found: false, barcode, code: 'ZTO_NO_CUSTOMER_DATA', ztoClosed: outcome.recordSigned, cached: false });
        }
        return json(200, Object.assign({}, notFoundBody, { cached: false }));
    }
    return outcome.response;
}

exports.expireCookieCacheForTests = function expireCookieCacheForTests() {
    if (cookieState.at) cookieState.at = 1;
};

exports.resetCachesForTests = function resetCachesForTests() {
    require('./zto-palm').resetSharedForTests();
    resultCache.clear();
    inFlight.clear();
    certsState.at = 0;
    certsState.keys = null;
    certsState.inFlight = null;
    supabaseAccountInFlight.clear();
    cookieReadsInFlight.clear();
    signedMismatchSignal.at = 0;
    signedMismatchSignal.keys.clear();
    signedMismatchSignal.texts.clear();
    detailAccessSignal = detailAccessBucket();
    Object.keys(upstreamTimingSignal).forEach((kind) => { upstreamTimingSignal[kind] = upstreamTimingBucket(); });
    upstreamConnectSignal = { argus: upstreamConnectBucket(), palm: upstreamConnectBucket() };
    upstreamScanSignal = { argus: upstreamScanSide(), palm: upstreamScanSide() };
    argusUpstreamHosts.clear();
    argusDetailPaths.clear();
    upstreamConnectStarts.clear();
    cookieRefreshInFlight = false;
    cookieWriteInFlight = null;
    cookieLifeState = cookieLifeBucket();
    cookieState.mustRevalidate = false;
    cookieState.revalidateRetryAt = 0;
    cookieState.value = '';
    cookieState.source = '';
    cookieState.at = 0;
    cookieState.storeReason = '';
    cookieState.renewAt = 0;
    cookieState.renewals = 0;
    cookieState.authRejectedAt = 0;
    cookieState.authAcceptedAt = 0;
    cookieState.authIdentity = '';
    cookieState.version += 1;
    cookieState.storeCookie = '';
    cookieState.storeEtag = '';
    cookieState.storeMissing = false;
    cookieState.blobSyncedAt = 0;
    cookieState.blobRenewedAt = 0;
    cookieState.pendingRenewal = null;
    cookieState.obsolete.clear();
    cookieState.renewAttemptValue = '';
    cookieState.renewAttemptEtag = '';
};

exports.cookieReadWindowForTests = function cookieReadWindowForTests(config, startedAt, hasMemoryCookie) {
    const saved = cookieState.value;
    cookieState.value = hasMemoryCookie ? 'probe=1' : '';
    try {
        return cookieReadTimeoutMs(config, startedAt);
    } finally {
        cookieState.value = saved;
    }
};

exports.setBlobsModuleForTests = function setBlobsModuleForTests(blobsModule) {
    blobsModuleForTests = blobsModule || null;
};

exports.noteArgusUpstreamHostForTests = function noteArgusUpstreamHostForTests(hostname, detailPath) {
    noteArgusUpstreamHost(hostname, detailPath);
};
