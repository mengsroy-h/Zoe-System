import crypto from 'node:crypto';

export const PUSH_STORE_NAME = 'zoew-push';
export const LICENSE_APP_CODE = 'ZOE';
export const LICENSE_KEY_PREFIX = 'ZOEKEY-';
export const LICENSE_DB_URL_DEFAULT = 'https://zoew-z1-default-rtdb.firebaseio.com';
export const LICENSE_PUBLIC_KEYS_JWK = [
    { kty: 'EC', crv: 'P-256', x: 'jxAByrOhnR-oWCdhyWt7hsJMpz2gzLjIYYVDhwg3ZLs', y: 'uZohHyeHFD3gAWST4Tc1vCKCkndzmwGPCUdhLAN1MM0' }
];

export const PUSH_NOTICE_KINDS = ['notice', 'maintenance'];
export const PUSH_NOTICE_READ_LIMIT = 5;
export const PUSH_NOTICE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const PUSH_NOTICE_PER_RUN_MAX = 3;
export const PUSH_EXPIRY_HOUR = 8;
export const PUSH_EXPIRY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const PUSH_SHOP_EXPIRY_HOUR = 9;
export const PUSH_SHOP_EXPIRY_DAYS = 3;
export const PUSH_SHOP_RECORD_MAX_AGE_MS = 48 * 60 * 60 * 1000;
export const PUSH_SHOP_NOTE_GAP_MS = 60 * 60 * 1000;
export const PUSH_SHOP_PAY_TEXT = 'សូមទាក់ទងអ្នកលក់ ដើម្បីបង់ប្រាក់បន្តសុពលភាព';
export const PUSH_DAY_MS = 24 * 60 * 60 * 1000;
export const PUSH_SCHEDULE_MAX_AGE_MS = 48 * 60 * 60 * 1000;
export const PUSH_SCHEDULE_MAX_TIMES = 2000;
export const PUSH_SCHEDULE_HORIZON_MS = 12 * 24 * 60 * 60 * 1000;
export const PUSH_SUBS_PER_KEY_MAX = 10;
export const PUSH_SUBS_TOTAL_MAX = 5000;
export const PUSH_SUBS_TOTAL_CEILING = 100000;
export const PUSH_SEND_CONCURRENCY = 16;
export const PUSH_EXPIRY_CONCURRENCY = 16;
export const PUSH_NOTICE_CHUNK = PUSH_SEND_CONCURRENCY;
export const PUSH_SEND_TIMEOUT_MS = 6000;
export const PUSH_READ_TIMEOUT_MS = 4000;
export const PUSH_CLAIM_RESERVE_MS = PUSH_READ_TIMEOUT_MS + 2 * PUSH_SEND_TIMEOUT_MS;
export const PUSH_RUN_BUDGET_MS = 20000;
export const PUSH_LICENSE_CACHE_MS = 10 * 60 * 1000;
export const PUSH_IDENTITY_CACHE_MAX = 500;
export const PUSH_TTL_SECONDS = 24 * 60 * 60;
export const PUSH_CLOCK_SKEW_MS = 5 * 60 * 1000;
export const PUSH_TITLE_MAX = 120;
export const PUSH_BODY_MAX = 240;
export const APP_ZONE_OFFSET_MS = 7 * 60 * 60 * 1000;
export const FCM_CHANNEL_ID = 'zoew_notify';
export const PUSH_OPEN_URL = './?notify=1';

const WEB_PUSH_HOSTS = [/(^|\.)fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const FCM_TOKEN_RE = /^[A-Za-z0-9_:\-]{20,4096}$/;
const KEY_ID_RE = /^[0-9A-Z]{16,40}$/;
const NOTICE_ID_RE = /^n[0-9]{13}[a-z0-9]{6}$/;

export function b64urlEncode(buf) {
    return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(text) {
    const raw = String(text == null ? '' : text).replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*$/.test(raw)) return null;
    const pad = raw.length % 4;
    if (pad === 1) return null;
    return Buffer.from(raw + (pad ? '===='.slice(pad) : ''), 'base64');
}

export function elapsedSince(mark, now) {
    if (!mark) return Infinity;
    const delta = now - mark;
    return delta < 0 ? Infinity : delta;
}

export function ageWithin(mark, current, maxMs) {
    if (!Number.isFinite(mark) || mark <= 0 || !Number.isFinite(current)) return false;
    const delta = current - mark;
    return delta >= -PUSH_CLOCK_SKEW_MS && delta <= maxMs;
}

export function settleWithin(run, timeoutMs) {
    return new Promise((resolve) => {
        let done = false;
        const timer = setTimeout(() => { if (!done) { done = true; resolve({ ok: false, reason: 'timeout' }); } }, timeoutMs);
        Promise.resolve().then(run).then((value) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve({ ok: true, value: value });
        }, (err) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            resolve({ ok: false, reason: 'error', error: err });
        });
    });
}

export function readPushConfig(env) {
    const e = env || {};
    const cfg = { vapid: null, fcm: null, supabase: null, licenseDbUrl: LICENSE_DB_URL_DEFAULT, reasons: [] };
    const pub = b64urlDecode(String(e.VAPID_PUBLIC_KEY || '').trim());
    const priv = b64urlDecode(String(e.VAPID_PRIVATE_KEY || '').trim());
    if (pub && priv && pub.length === 65 && pub[0] === 4 && priv.length === 32) {
        const subjectRaw = String(e.VAPID_SUBJECT || e.URL || '').trim();
        const subject = /^mailto:[^\s@]+@[^\s@]+$/.test(subjectRaw) || /^https:\/\/[^\s/]+/.test(subjectRaw) ? subjectRaw : '';
        if (subject) {
            cfg.vapid = { publicKey: b64urlEncode(pub), privateKey: b64urlEncode(priv), subject: subject };
        } else {
            cfg.reasons.push('vapid:subject');
        }
    } else if (e.VAPID_PUBLIC_KEY || e.VAPID_PRIVATE_KEY) {
        cfg.reasons.push('vapid:invalid');
    } else {
        cfg.reasons.push('vapid:unset');
    }
    const saRaw = String(e.FCM_SERVICE_ACCOUNT || '').trim();
    if (saRaw) {
        let sa = null;
        try {
            sa = JSON.parse(saRaw.charAt(0) === '{' ? saRaw : Buffer.from(saRaw, 'base64').toString('utf8'));
        } catch (_) { sa = null; }
        if (sa && typeof sa.project_id === 'string' && /^[a-z0-9][a-z0-9-]{2,62}$/.test(sa.project_id)
            && typeof sa.client_email === 'string' && typeof sa.private_key === 'string' && sa.private_key.indexOf('PRIVATE KEY') !== -1) {
            cfg.fcm = { projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key };
        } else {
            cfg.reasons.push('fcm:invalid');
        }
    } else {
        cfg.reasons.push('fcm:unset');
    }
    const dbRaw = String(e.LICENSE_DB_URL || '').trim().replace(/\/+$/, '');
    if (dbRaw && /^https:\/\/[a-z0-9-]+\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)$/.test(dbRaw)) cfg.licenseDbUrl = dbRaw;
    cfg.supabase = readSupabaseIdentity(e);
    if (!cfg.supabase) cfg.reasons.push('supabase:unset');
    cfg.subsTotalMax = PUSH_SUBS_TOTAL_MAX;
    const subsRaw = String(e.PUSH_SUBS_TOTAL_MAX || '').trim();
    if (subsRaw) {
        const subsMax = /^[0-9]{1,9}$/.test(subsRaw) ? Number(subsRaw) : NaN;
        if (subsMax >= PUSH_SUBS_TOTAL_MAX && subsMax <= PUSH_SUBS_TOTAL_CEILING) cfg.subsTotalMax = subsMax;
        else cfg.reasons.push('subs:max-invalid');
    }
    return cfg;
}

export function readSupabaseIdentity(env) {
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

export function jwtPayload(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) return null;
    try {
        const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
    } catch (_) {
        return null;
    }
}

export function zoneDayIndex(ms) {
    return Math.floor((ms + APP_ZONE_OFFSET_MS) / PUSH_DAY_MS);
}

export function shopExpiryDaysLeft(expiresAt, at) {
    if (typeof expiresAt !== 'number' || !isFinite(expiresAt) || typeof at !== 'number' || !isFinite(at) || expiresAt <= at) return -1;
    return zoneDayIndex(expiresAt) - zoneDayIndex(at);
}

export function shopExpiryTitle(daysLeft) {
    return daysLeft > 0 ? '⏳ គណនីហាងនឹងផុតកំណត់ក្នុង ' + daysLeft + ' ថ្ងៃ' : '⏳ គណនីហាងផុតកំណត់ថ្ងៃនេះ';
}

export function supabaseTenantKeyId(tenantId) {
    return 'SB' + crypto.createHash('sha256').update('zoew-push-tenant|' + String(tenantId)).digest('hex').slice(0, 32).toUpperCase();
}

export function encryptWebPushPayload(payload, uaPublicB64, authSecretB64, options) {
    const opts = options || {};
    const uaPublic = b64urlDecode(uaPublicB64);
    const authSecret = b64urlDecode(authSecretB64);
    if (!uaPublic || uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('webpush:p256dh');
    if (!authSecret || authSecret.length !== 16) throw new Error('webpush:auth');
    const ecdh = crypto.createECDH('prime256v1');
    if (opts.asPrivateKey) ecdh.setPrivateKey(b64urlDecode(opts.asPrivateKey));
    else ecdh.generateKeys();
    const asPublic = ecdh.getPublicKey();
    const shared = ecdh.computeSecret(uaPublic);
    const salt = opts.salt ? b64urlDecode(opts.salt) : crypto.randomBytes(16);
    const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
    const prkKey = hmac(authSecret, shared);
    const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic, Buffer.from([1])]);
    const ikm = hmac(prkKey, keyInfo);
    const prk = hmac(salt, ikm);
    const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), Buffer.from([1])])).subarray(0, 16);
    const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0', 'utf8'), Buffer.from([1])])).subarray(0, 12);
    const plain = Buffer.concat([Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8'), Buffer.from([2])]);
    const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    const rs = Buffer.alloc(4);
    rs.writeUInt32BE(4096, 0);
    return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, encrypted]);
}

export function vapidPrivateKeyObject(vapid) {
    const pub = b64urlDecode(vapid.publicKey);
    return crypto.createPrivateKey({
        key: { kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: b64urlEncode(pub.subarray(1, 33)), y: b64urlEncode(pub.subarray(33, 65)) },
        format: 'jwk'
    });
}

export function vapidAuthorization(endpoint, vapid, nowMs) {
    const aud = new URL(endpoint).origin;
    const header = b64urlEncode(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const body = b64urlEncode(Buffer.from(JSON.stringify({ aud: aud, exp: Math.floor(nowMs / 1000) + 12 * 60 * 60, sub: vapid.subject })));
    const signed = header + '.' + body;
    const sig = crypto.sign('sha256', Buffer.from(signed), { key: vapidPrivateKeyObject(vapid), dsaEncoding: 'ieee-p1363' });
    return 'vapid t=' + signed + '.' + b64urlEncode(sig) + ', k=' + vapid.publicKey;
}

export function webPushEndpointAllowed(endpoint) {
    let url;
    try { url = new URL(String(endpoint || '')); } catch (_) { return false; }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    return WEB_PUSH_HOSTS.some((re) => re.test(url.hostname));
}

export function normalizeSubscription(raw) {
    if (!raw || typeof raw !== 'object') return { ok: false, reason: 'sub:shape' };
    if (raw.kind === 'web') {
        const endpoint = String(raw.endpoint || '');
        if (endpoint.length > 1024 || !webPushEndpointAllowed(endpoint)) return { ok: false, reason: 'sub:endpoint' };
        const keys = raw.keys && typeof raw.keys === 'object' ? raw.keys : {};
        const p256 = b64urlDecode(keys.p256dh);
        const auth = b64urlDecode(keys.auth);
        if (!p256 || p256.length !== 65 || p256[0] !== 4 || !auth || auth.length !== 16) return { ok: false, reason: 'sub:keys' };
        return { ok: true, sub: { kind: 'web', endpoint: endpoint, p256dh: b64urlEncode(p256), auth: b64urlEncode(auth) } };
    }
    if (raw.kind === 'fcm') {
        const token = String(raw.token || '');
        if (!FCM_TOKEN_RE.test(token)) return { ok: false, reason: 'sub:token' };
        return { ok: true, sub: { kind: 'fcm', token: token } };
    }
    return { ok: false, reason: 'sub:kind' };
}

export function subscriptionKey(sub) {
    const id = sub.kind === 'web' ? sub.endpoint : sub.token;
    return 'sub/' + crypto.createHash('sha256').update(sub.kind + '|' + id).digest('hex').slice(0, 40);
}

export function parseLicenseKey(keyString) {
    if (typeof keyString !== 'string') return null;
    const trimmed = keyString.trim();
    if (!trimmed.startsWith(LICENSE_KEY_PREFIX) || trimmed.length > 2048) return null;
    const parts = trimmed.slice(LICENSE_KEY_PREFIX.length).split('.');
    if (parts.length !== 2) return null;
    const payloadBuf = b64urlDecode(parts[0]);
    const sig = b64urlDecode(parts[1]);
    if (!payloadBuf || !sig || sig.length !== 64) return null;
    let payload;
    try { payload = JSON.parse(payloadBuf.toString('utf8')); } catch (_) { return null; }
    if (!payload || typeof payload !== 'object' || typeof payload.a !== 'string' || typeof payload.id !== 'string'
        || typeof payload.iat !== 'number' || typeof payload.exp !== 'number') return null;
    if (!KEY_ID_RE.test(payload.id)) return null;
    return { payload: payload, signed: parts[0], sig: sig };
}

export function licenseSignatureValid(parsed, publicKeys) {
    const keys = publicKeys || LICENSE_PUBLIC_KEYS_JWK;
    for (const jwk of keys) {
        try {
            const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
            if (crypto.verify('sha256', Buffer.from(parsed.signed), { key: key, dsaEncoding: 'ieee-p1363' }, parsed.sig)) return true;
        } catch (_) {}
    }
    return false;
}

export function createPushService(deps) {
    const d = deps || {};
    const env = d.env || {};
    const cfg = d.config || readPushConfig(env);
    const store = d.store;
    const fetchImpl = d.fetch || globalThis.fetch;
    const now = d.now || (() => Date.now());
    const publicKeys = d.publicKeys || LICENSE_PUBLIC_KEYS_JWK;
    const fcmToken = d.fcmTokenState || { token: '', exp: 0, inFlight: null };

    async function requestWithin(url, init, timeoutMs, read) {
        const controller = new AbortController();
        const out = await settleWithin(async () => {
            const res = await fetchImpl(url, Object.assign({}, init || {}, { signal: controller.signal, redirect: 'error' }));
            return read(res);
        }, timeoutMs);
        if (!out.ok) controller.abort();
        return out;
    }

    async function fetchJson(url, init, timeoutMs) {
        const out = await requestWithin(url, init, timeoutMs || PUSH_READ_TIMEOUT_MS, async (res) => {
            const text = await res.text();
            let body = null;
            try { body = text ? JSON.parse(text) : null; } catch (_) { body = undefined; }
            return { status: res.status, ok: res.ok, body: body };
        });
        return out.ok ? out.value : { status: 0, ok: false, body: undefined, reason: out.reason };
    }

    async function readLicenseLifecycle(keyId, fallbackExpiresAt) {
        const res = await fetchJson(cfg.licenseDbUrl + '/license_keys/' + LICENSE_APP_CODE + '/' + keyId + '.json', { method: 'GET' });
        if (!res.ok || res.body === undefined) return { ok: false, status: 503, reason: 'license:unverified' };
        const rec = res.body;
        let verdict;
        if (!rec || typeof rec !== 'object') verdict = { ok: false, status: 403, reason: 'license:unknown' };
        else if (rec.seatProtocol === 2) {
            const read = await settleWithin(async () => {
                const seatStore = d.seatStore || (await import('@netlify/blobs')).getStore({ name: 'zoew-license-seat-stage-v1', consistency: 'strong' });
                return seatStore.getWithMetadata(LICENSE_APP_CODE + '/' + keyId, { type: 'json', consistency: 'strong' });
            }, PUSH_READ_TIMEOUT_MS);
            const state = read.ok && read.value ? read.value.data : null;
            if (!state || typeof state !== 'object' || Array.isArray(state) || state.schema !== 1 || state.mode !== 'active'
                || !Number.isSafeInteger(state.revision) || state.revision < 1
                || !Number.isSafeInteger(state.releaseEpoch) || state.releaseEpoch < 0
                || !Number.isSafeInteger(state.maxDevices) || state.maxDevices < 1 || state.maxDevices > 5
                || !state.seats || typeof state.seats !== 'object' || Array.isArray(state.seats)
                || typeof state.revoked !== 'boolean' || !Number.isSafeInteger(state.licenseExpiresAt) || state.licenseExpiresAt <= 0) {
                return { ok: false, status: 503, reason: 'license:unverified' };
            }
            if (state.revoked) return { ok: false, status: 403, reason: 'license:revoked' };
            return state.licenseExpiresAt > now() ? { ok: true, expiresAt: state.licenseExpiresAt } : { ok: false, status: 403, reason: 'license:expired' };
        }
        else if (rec.revoked === true) verdict = { ok: false, status: 403, reason: 'license:revoked' };
        else {
            const expiresAt = typeof rec.expiresAt === 'number' && rec.expiresAt > 0 ? rec.expiresAt : fallbackExpiresAt;
            verdict = expiresAt > now() ? { ok: true, expiresAt: expiresAt } : { ok: false, status: 403, reason: 'license:expired' };
        }
        return verdict;
    }

    async function verifyLicense(keyString) {
        const parsed = parseLicenseKey(keyString);
        if (!parsed) return { ok: false, status: 403, reason: 'license:format' };
        if (!licenseSignatureValid(parsed, publicKeys)) return { ok: false, status: 403, reason: 'license:signature' };
        if (parsed.payload.a !== LICENSE_APP_CODE && parsed.payload.a !== 'ALL') return { ok: false, status: 403, reason: 'license:app' };
        const keyId = parsed.payload.id;
        const life = await readLicenseLifecycle(keyId, parsed.payload.exp * 1000);
        return life.ok ? { ok: true, keyId: keyId, expiresAt: life.expiresAt, source: 'license' } : life;
    }

    async function verifySupabase(token) {
        const sb = cfg.supabase;
        if (!sb) return { ok: false, status: 503, reason: 'supabase:unset' };
        const payload = jwtPayload(token);
        if (!payload || payload.iss !== sb.issuer || payload.role !== 'authenticated' || typeof payload.sub !== 'string' || !payload.sub) {
            return { ok: false, status: 403, reason: 'supabase:session' };
        }
        const exp = Number(payload.exp) * 1000;
        if (!isFinite(exp) || exp <= now()) return { ok: false, status: 403, reason: 'supabase:session' };
        const res = await fetchJson(sb.base + '/rest/v1/rpc/my_account', {
            method: 'POST',
            headers: { apikey: sb.key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: '{}'
        });
        if (res.status === 401 || res.status === 403) return { ok: false, status: 403, reason: 'supabase:session' };
        if (!res.ok || res.body === undefined) return { ok: false, status: 503, reason: 'supabase:unverified' };
        const rows = Array.isArray(res.body) ? res.body : [];
        const row = rows.length === 1 && rows[0] && typeof rows[0] === 'object' ? rows[0] : null;
        let verdict;
        if (!row || typeof row.tenant_id !== 'string' || !row.tenant_id) verdict = { ok: false, status: 403, reason: 'supabase:account' };
        else if (row.status !== 'active') verdict = { ok: false, status: 403, reason: 'supabase:inactive' };
        else verdict = { ok: true, keyId: supabaseTenantKeyId(row.tenant_id), expiresAt: Date.parse(String(row.expires_at || '')), source: 'supabase' };
        return verdict;
    }

    function verifyIdentity(credential) {
        if (credential && typeof credential === 'object' && typeof credential.supabase === 'string') return verifySupabase(credential.supabase);
        const license = credential && typeof credential === 'object' ? credential.license : credential;
        return verifyLicense(license);
    }

    async function readJson(key) {
        const out = await store.getWithMetadata(key, { type: 'json' });
        return out ? { data: out.data, etag: out.etag } : null;
    }

    async function noteShopExpiry(lic) {
        if (!lic || !lic.ok || !KEY_ID_RE.test(String(lic.keyId || '')) || (lic.source !== 'license' && lic.source !== 'supabase')) return;
        if (typeof lic.expiresAt !== 'number' || !isFinite(lic.expiresAt) || lic.expiresAt <= 0) return;
        const key = 'shop/' + lic.keyId;
        const at = now();
        await settleWithin(async () => {
            const cur = await readJson(key);
            const seen = cur && cur.data;
            if (seen && seen.expiresAt === lic.expiresAt && seen.source === lic.source && ageWithin(seen.at, at, PUSH_SHOP_NOTE_GAP_MS)) return;
            await store.setJSON(key, { expiresAt: lic.expiresAt, source: lic.source, at: at });
        }, PUSH_READ_TIMEOUT_MS);
    }

    function writeConfirmed(res) {
        return !!(res && res.modified === true && typeof res.etag === 'string' && res.etag);
    }

    async function updateIndex(keyId, mutate) {
        for (let attempt = 0; attempt < 4; attempt++) {
            const cur = await readJson('bykey/' + keyId);
            const list = cur && cur.data && Array.isArray(cur.data.subs) ? cur.data.subs.filter((s) => typeof s === 'string') : [];
            const next = await mutate(list.slice());
            const opts = cur ? { onlyIfMatch: cur.etag } : { onlyIfNew: true };
            const res = await store.setJSON('bykey/' + keyId, { subs: next, revision: crypto.randomUUID() }, opts);
            if (writeConfirmed(res)) return next;
            if (res && res.modified !== false) return null;
        }
        return null;
    }

    function activeSubscription(rec) {
        return !!(rec && rec.data && (rec.data.kind === 'web' || rec.data.kind === 'fcm'));
    }

    function retireSubscription(key, rec) {
        if (!rec || !rec.etag) return Promise.resolve({ modified: false });
        return store.setJSON(key, { retired: true }, { onlyIfMatch: rec.etag });
    }

    async function removeIndexedSnapshot(key, keyId, rec) {
        if (!rec || !rec.etag || !KEY_ID_RE.test(String(keyId || ''))) return;
        await updateIndex(keyId, async (list) => {
            const current = await readJson(key);
            return current && current.etag === rec.etag ? list.filter((k) => k !== key) : list;
        });
    }

    function subsTotalMax() {
        const max = cfg.subsTotalMax;
        return Number.isSafeInteger(max) && max >= PUSH_SUBS_TOTAL_MAX && max <= PUSH_SUBS_TOTAL_CEILING ? max : PUSH_SUBS_TOTAL_MAX;
    }

    async function subscriptionCapacity() {
        let scanning = true;
        const max = subsTotalMax();
        const result = await settleWithin(async () => {
            const listed = await store.list({ prefix: 'sub/' });
            if (!listed || !Array.isArray(listed.blobs) || listed.blobs.some((b) => !b || typeof b.key !== 'string')) throw new Error('subs:list');
            const keys = listed.blobs.map((b) => b.key);
            if (keys.length < max) return true;
            const indexes = await store.list({ prefix: 'bykey/' });
            if (!indexes || !Array.isArray(indexes.blobs) || indexes.blobs.some((b) => !b || typeof b.key !== 'string')) throw new Error('subs:index-list');
            const present = new Set(keys);
            const indexKeys = indexes.blobs.map((b) => b.key);
            const indexed = new Set();
            let j = 0;
            async function indexWorker() {
                while (scanning && j < indexKeys.length) {
                    const cur = await readJson(indexKeys[j++]);
                    if (!cur) continue;
                    if (!cur.data || !Array.isArray(cur.data.subs)) throw new Error('subs:index-shape');
                    for (const k of cur.data.subs) if (typeof k === 'string' && present.has(k)) indexed.add(k);
                }
            }
            await Promise.all(Array.from({ length: PUSH_SEND_CONCURRENCY }, indexWorker));
            const candidates = Array.from(indexed);
            if (candidates.length < max) return true;
            let i = 0;
            let active = 0;
            async function worker() {
                while (scanning && i < candidates.length && active < max) {
                    const rec = await readJson(candidates[i++]);
                    if (activeSubscription(rec)) active++;
                }
            }
            await Promise.all(Array.from({ length: PUSH_SEND_CONCURRENCY }, worker));
            return active < max;
        }, PUSH_READ_TIMEOUT_MS);
        scanning = false;
        return result.ok ? result.value : null;
    }

    async function alongsideShopNote(lic, run) {
        const noted = noteShopExpiry(lic);
        try {
            return await run();
        } finally {
            await noted;
        }
    }

    async function subscribe(credential, rawSub, platform) {
        const lic = await verifyIdentity(credential);
        if (!lic.ok) return lic;
        return alongsideShopNote(lic, () => subscribeVerified(lic, rawSub, platform));
    }

    async function subscribeVerified(lic, rawSub, platform) {
        const norm = normalizeSubscription(rawSub);
        if (!norm.ok) return { ok: false, status: 400, reason: norm.reason };
        if (norm.sub.kind === 'web' && !cfg.vapid) return { ok: false, status: 503, reason: 'vapid:unset' };
        if (norm.sub.kind === 'fcm' && !cfg.fcm) return { ok: false, status: 503, reason: 'fcm:unset' };
        const key = subscriptionKey(norm.sub);
        const existing = await readJson(key);
        if (!activeSubscription(existing)) {
            const available = await subscriptionCapacity();
            if (available === null) return { ok: false, status: 503, reason: 'subs:unverified' };
            if (!available) return { ok: false, status: 507, reason: 'subs:full' };
        }
        const at = now();
        const record = Object.assign({}, norm.sub, {
            keyId: lic.keyId,
            platform: /^(android|ios|web|native)$/.test(String(platform || '')) ? String(platform) : 'web',
            createdAt: existing && existing.data && existing.data.createdAt ? existing.data.createdAt : at,
            seenAt: at,
            revision: crypto.randomUUID()
        });
        const write = await store.setJSON(key, record);
        const written = { data: record, etag: write && write.etag };
        if (!written.etag) {
            const current = await readJson(key);
            if (current && current.data && current.data.revision === record.revision) written.etag = current.etag;
        }
        let dropped = [];
        const index = await updateIndex(lic.keyId, async (list) => {
            dropped = [];
            const next = list.filter((k) => k !== key).concat(key);
            while (next.length > PUSH_SUBS_PER_KEY_MAX) {
                const victim = next.shift();
                const rec = await readJson(victim);
                if (activeSubscription(rec) && rec.data.keyId === lic.keyId) dropped.push({ key: victim, rec });
            }
            return next;
        });
        if (!index) {
            let listed = false;
            try {
                const cur = await readJson('bykey/' + lic.keyId);
                listed = !!(cur && cur.data && Array.isArray(cur.data.subs) && cur.data.subs.indexOf(key) !== -1);
            } catch (e) {}
            if (!listed) {
                try {
                    if (activeSubscription(existing) && written.etag) {
                        await store.setJSON(key, Object.assign({}, existing.data, { revision: crypto.randomUUID() }), { onlyIfMatch: written.etag });
                    } else await retireSubscription(key, written);
                } catch (e) {}
            }
            return { ok: false, status: 503, reason: 'index:busy' };
        }
        await Promise.all(dropped.map(({ key: victim, rec }) => retireSubscription(victim, rec).catch(() => {})));
        if (existing && existing.data && existing.data.keyId && existing.data.keyId !== lic.keyId) {
            await removeIndexedSnapshot(key, existing.data.keyId, written);
        }
        return { ok: true, status: 200 };
    }

    async function unsubscribe(rawSub) {
        const norm = normalizeSubscription(rawSub);
        if (!norm.ok) return { ok: false, status: 400, reason: norm.reason };
        const key = subscriptionKey(norm.sub);
        const existing = await readJson(key);
        if (activeSubscription(existing)) {
            await removeIndexedSnapshot(key, existing.data.keyId, existing);
            await retireSubscription(key, existing);
        }
        return { ok: true, status: 200 };
    }

    async function saveSchedule(credential, times) {
        const lic = await verifyIdentity(credential);
        if (!lic.ok) return lic;
        return alongsideShopNote(lic, () => saveScheduleVerified(lic, times));
    }

    async function saveScheduleVerified(lic, times) {
        if (!Array.isArray(times) || times.length > PUSH_SCHEDULE_MAX_TIMES) return { ok: false, status: 400, reason: 'schedule:shape' };
        const at = now();
        const clean = [];
        for (const t of times) {
            if (typeof t !== 'number' || !isFinite(t)) return { ok: false, status: 400, reason: 'schedule:time' };
            if (t > at && t <= at + PUSH_SCHEDULE_HORIZON_MS) clean.push(Math.floor(t));
        }
        clean.sort((a, b) => a - b);
        await store.setJSON('sched/' + lic.keyId, { times: clean, at: at });
        return { ok: true, status: 200, count: clean.length };
    }

    function fcmAccessToken() {
        if (fcmToken.token && fcmToken.exp - 5 * 60 * 1000 > now()) return Promise.resolve(fcmToken.token);
        if (fcmToken.inFlight) return fcmToken.inFlight;
        fcmToken.inFlight = fetchFcmAccessToken().finally(() => { fcmToken.inFlight = null; });
        return fcmToken.inFlight;
    }

    async function fetchFcmAccessToken() {
        const iat = Math.floor(now() / 1000);
        const header = b64urlEncode(Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
        const claims = b64urlEncode(Buffer.from(JSON.stringify({
            iss: cfg.fcm.clientEmail,
            scope: 'https://www.googleapis.com/auth/firebase.messaging',
            aud: 'https://oauth2.googleapis.com/token',
            iat: iat,
            exp: iat + 3600
        })));
        const signed = header + '.' + claims;
        const sig = crypto.sign('RSA-SHA256', Buffer.from(signed), cfg.fcm.privateKey);
        const body = 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + signed + '.' + b64urlEncode(sig);
        const res = await fetchJson('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body
        }, PUSH_SEND_TIMEOUT_MS);
        if (!res.ok || !res.body || typeof res.body.access_token !== 'string') return '';
        fcmToken.token = res.body.access_token;
        fcmToken.exp = now() + (Number(res.body.expires_in) || 3600) * 1000;
        return fcmToken.token;
    }

    async function sendWeb(record, message) {
        if (!cfg.vapid) return 'skip';
        let body;
        try {
            body = encryptWebPushPayload(Buffer.from(JSON.stringify(message), 'utf8'), record.p256dh, record.auth);
        } catch (_) {
            return 'gone';
        }
        const out = await requestWithin(record.endpoint, {
            method: 'POST',
            headers: {
                Authorization: vapidAuthorization(record.endpoint, cfg.vapid, now()),
                TTL: String(PUSH_TTL_SECONDS),
                Urgency: message.urgency || 'normal',
                Topic: String(message.tag || 'zoew').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'zoew',
                'Content-Encoding': 'aes128gcm',
                'Content-Type': 'application/octet-stream'
            },
            body: body
        }, PUSH_SEND_TIMEOUT_MS, async (res) => {
            try { await res.text(); } catch (_) {}
            return res.status;
        });
        if (!out.ok) return 'fail';
        if (out.value === 404 || out.value === 410) return 'gone';
        return out.value >= 200 && out.value < 300 ? 'sent' : 'fail';
    }

    async function sendFcm(record, message) {
        if (!cfg.fcm) return 'skip';
        const token = await fcmAccessToken();
        if (!token) return 'fail';
        const res = await fetchJson('https://fcm.googleapis.com/v1/projects/' + cfg.fcm.projectId + '/messages:send', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: {
                    token: record.token,
                    notification: { title: message.title, body: message.body },
                    data: { kind: String(message.kind || ''), url: String(message.url || PUSH_OPEN_URL), tag: String(message.tag || '') },
                    android: {
                        priority: 'HIGH',
                        ttl: PUSH_TTL_SECONDS + 's',
                        notification: {
                            channel_id: FCM_CHANNEL_ID,
                            tag: String(message.tag || 'zoew'),
                            sound: 'default',
                            default_vibrate_timings: true,
                            notification_priority: 'PRIORITY_HIGH'
                        }
                    }
                }
            })
        }, PUSH_SEND_TIMEOUT_MS);
        if (res.ok) return 'sent';
        const status = res.body && res.body.error && res.body.error.status;
        const details = JSON.stringify((res.body && res.body.error && res.body.error.details) || []);
        if (res.status === 404 || status === 'NOT_FOUND' || details.indexOf('UNREGISTERED') !== -1) return 'gone';
        if (res.status === 400 && details.indexOf('INVALID_ARGUMENT') !== -1 && /token/i.test(JSON.stringify(res.body))) return 'gone';
        if (res.status === 401) fcmToken.token = '';
        return 'fail';
    }

    async function sendToKeys(keys, message, startedAt, expectedKeyId, reserved = false) {
        const tally = { sent: 0, gone: 0, fail: 0, skip: 0, cut: 0 };
        let i = 0;
        async function worker() {
            while (i < keys.length) {
                if (!reserved && elapsedSince(startedAt, now()) > PUSH_RUN_BUDGET_MS) { tally.cut += keys.length - i; i = keys.length; return; }
                const key = keys[i++];
                let rec = null;
                const read = await settleWithin(() => readJson(key), PUSH_READ_TIMEOUT_MS);
                if (!read.ok) { tally.fail++; continue; }
                rec = read.value;
                if (!activeSubscription(rec) || (expectedKeyId && rec.data.keyId !== expectedKeyId)) { tally.skip++; continue; }
                let verdict = 'fail';
                try {
                    verdict = rec.data.kind === 'fcm' ? await sendFcm(rec.data, message) : await sendWeb(rec.data, message);
                } catch (_) { verdict = 'fail'; }
                tally[verdict] = (tally[verdict] || 0) + 1;
                if (verdict === 'gone') {
                    await removeIndexedSnapshot(key, rec.data.keyId, rec).catch(() => null);
                    await retireSubscription(key, rec).catch(() => {});
                }
            }
        }
        const workers = [];
        for (let w = 0; w < Math.min(PUSH_SEND_CONCURRENCY, keys.length); w++) workers.push(worker());
        await Promise.all(workers);
        return tally;
    }

    async function allSubscriptionKeys() {
        const listed = await store.list({ prefix: 'sub/' });
        return listed && Array.isArray(listed.blobs) ? listed.blobs.map((b) => b.key).filter((k) => typeof k === 'string') : [];
    }

    async function readNotices() {
        const url = cfg.licenseDbUrl + '/license_announcements/' + LICENSE_APP_CODE + '.json?orderBy=%22%24key%22&limitToLast=' + PUSH_NOTICE_READ_LIMIT;
        const res = await fetchJson(url, { method: 'GET' });
        if (!res.ok || res.body === undefined) return null;
        if (res.body === null) return [];
        if (typeof res.body !== 'object' || Array.isArray(res.body)) return null;
        return Object.keys(res.body).filter((id) => NOTICE_ID_RE.test(id)).sort().map((id) => ({ id: id, value: res.body[id] }));
    }

    function noticeMessage(notice) {
        const v = notice.value && typeof notice.value === 'object' ? notice.value : {};
        const kind = PUSH_NOTICE_KINDS.indexOf(v.kind) === -1 ? 'notice' : v.kind;
        const title = String(v.title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, PUSH_TITLE_MAX);
        const body = String(v.body || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, PUSH_BODY_MAX);
        return {
            kind: kind,
            title: (kind === 'maintenance' ? '🛠️ ' : '📢 ') + (title || 'ZoeW'),
            body: body || (kind === 'maintenance' ? 'ការថែទាំប្រព័ន្ធ' : 'សេចក្តីប្រកាសថ្មី'),
            tag: 'notice-' + notice.id,
            url: PUSH_OPEN_URL,
            urgency: 'high'
        };
    }

    function runStart(runStartedAt) {
        return typeof runStartedAt === 'number' && isFinite(runStartedAt) ? runStartedAt : now();
    }

    function noticeAt(notice) {
        return notice.value && typeof notice.value.at === 'number' ? notice.value.at : Number(notice.id.slice(1, 14));
    }

    async function dispatchNotices(runStartedAt) {
        const startedAt = runStart(runStartedAt);
        const notices = await readNotices();
        if (!notices) return { ok: false, reason: 'notices:read' };
        const latest = notices.length ? notices[notices.length - 1].id : '';
        const ledger = await readJson('state/notices');
        if (!ledger) {
            await store.setJSON('state/notices', { lastId: latest, at: startedAt }, { onlyIfNew: true });
            return { ok: true, reason: 'baseline', sent: 0 };
        }
        const lastId = ledger.data && typeof ledger.data.lastId === 'string' ? ledger.data.lastId : '';
        const byId = new Map(notices.map((n) => [n.id, n]));
        const live = (n) => ageWithin(noticeAt(n), startedAt, PUSH_NOTICE_MAX_AGE_MS);
        const carried = (ledger.data && Array.isArray(ledger.data.carry) ? ledger.data.carry : [])
            .filter((c) => c && typeof c.id === 'string' && c.id <= lastId && byId.has(c.id) && live(byId.get(c.id)))
            .map((c) => ({ id: c.id, after: typeof c.after === 'string' ? c.after : '' }));
        const fresh = notices.filter((n) => n.id > lastId);
        if (!fresh.length && !carried.length) return { ok: true, reason: 'none', sent: 0 };
        const nextLast = fresh.length ? fresh[fresh.length - 1].id : lastId;
        const due = fresh.filter(live).slice(-PUSH_NOTICE_PER_RUN_MAX).map((n) => ({ id: n.id, after: '' }));
        let pending = carried.concat(due);
        if (!pending.length) {
            const claim = await store.setJSON('state/notices', { lastId: nextLast, at: startedAt }, { onlyIfMatch: ledger.etag });
            return { ok: true, reason: writeConfirmed(claim) ? 'stale' : 'race', sent: 0 };
        }
        const keys = (await allSubscriptionKeys()).sort();
        const total = { sent: 0, gone: 0, fail: 0, skip: 0, cut: 0, notices: pending.length };
        let etag = ledger.etag;
        while (pending.length) {
            if (elapsedSince(startedAt, now()) > PUSH_RUN_BUDGET_MS - PUSH_CLAIM_RESERVE_MS) break;
            const head = pending[0];
            const chunk = keys.filter((k) => k > head.after).slice(0, PUSH_NOTICE_CHUNK);
            const after = chunk.length === PUSH_NOTICE_CHUNK ? [{ id: head.id, after: chunk[chunk.length - 1] }].concat(pending.slice(1)) : pending.slice(1);
            const claim = await store.setJSON('state/notices', { lastId: nextLast, at: startedAt, carry: after }, { onlyIfMatch: etag });
            if (!writeConfirmed(claim)) return Object.assign({ ok: true, reason: total.sent ? 'partial' : 'race' }, total);
            etag = claim.etag;
            pending = after;
            if (!chunk.length) continue;
            const tally = await sendToKeys(chunk, noticeMessage(byId.get(head.id)), startedAt, undefined, true);
            Object.keys(tally).forEach((k) => { total[k] = (total[k] || 0) + tally[k]; });
            if (!etag) break;
        }
        return Object.assign({ ok: true, reason: pending.length ? 'partial' : 'sent' }, total);
    }

    function zoneParts(ms) {
        const d = new Date(ms + APP_ZONE_OFFSET_MS);
        const pad = (n) => String(n).padStart(2, '0');
        return {
            day: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
            hour: d.getUTCHours(),
            clock: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()),
            short: pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1),
            date: pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear()
        };
    }

    function expiryMessage(count, scheduleAt) {
        const when = zoneParts(scheduleAt);
        return {
            kind: 'expiry',
            title: '📦 ' + count + ' កញ្ចប់ជិតដល់ពេលត្រឡប់ទៅសាខាកណ្តាលវិញ',
            body: 'សូមធ្វើការស្កេនត្រឡប់ក្នុង ២៤ ម៉ោង ៖ យកចេញពីទូ ហើយស្កេន «ត្រឡប់» ក្នុង ZTO · គោលការណ៍ក្រុមហ៊ុន ៖ ចិន ១០ ថ្ងៃ · វៀតណាម ៧ ថ្ងៃ · ក្នុងស្រុកមិនកំណត់ · មិនស្គាល់ប្រភព ៧ ថ្ងៃ ហួសពេលត្រឡប់ទៅសាខាកណ្តាល · តាមទិន្នន័យម៉ោង ' + when.clock + ' ' + when.short,
            tag: 'expiry',
            url: PUSH_OPEN_URL,
            urgency: 'normal'
        };
    }

    function shopExpiryMessage(daysLeft, expiresAt) {
        const when = zoneParts(expiresAt);
        return {
            kind: 'shop-expiry',
            title: shopExpiryTitle(daysLeft),
            body: 'ផុតថ្ងៃទី ' + when.date + ' ម៉ោង ' + when.clock + ' · ' + PUSH_SHOP_PAY_TEXT,
            tag: 'shop-expiry',
            url: PUSH_OPEN_URL,
            urgency: 'high'
        };
    }

    async function dispatchDaily(runStartedAt, plan) {
        const startedAt = runStart(runStartedAt);
        const zone = zoneParts(startedAt);
        if (zone.hour !== plan.hour) return { ok: true, reason: 'not-hour', sent: 0 };
        const listed = await store.list({ prefix: plan.prefix });
        const ordered = listed && Array.isArray(listed.blobs) ? listed.blobs.map((b) => b.key).sort() : [];
        const cursorKey = plan.cursorKey;
        const savedCursor = await readJson(cursorKey);
        const after = savedCursor?.data?.day === zone.day && typeof savedCursor.data.after === 'string' ? savedCursor.data.after : '';
        const start = after ? ordered.findIndex((key) => key > after) : 0;
        const split = start < 0 ? 0 : start;
        const sources = ordered.slice(split).concat(ordered.slice(0, split));
        const total = { ok: true, reason: 'done', sent: 0, gone: 0, fail: 0, skip: 0, cut: 0, keys: 0 };
        const claimOpen = () => elapsedSince(startedAt, now()) <= PUSH_RUN_BUDGET_MS - PUSH_CLAIM_RESERVE_MS;
        async function remind(sourceKey) {
            const keyId = sourceKey.slice(plan.prefix.length);
            if (!KEY_ID_RE.test(keyId)) return;
            const ledgerKey = plan.ledgerPrefix + keyId;
            const ledger = await readJson(ledgerKey);
            if (ledger && ledger.data && ledger.data.day === zone.day) return;
            const index = await readJson('bykey/' + keyId);
            const keys = index && index.data && Array.isArray(index.data.subs) ? index.data.subs.filter((k) => typeof k === 'string').slice(-PUSH_SUBS_PER_KEY_MAX) : [];
            if (!keys.length) return;
            const message = await plan.message(keyId, sourceKey, startedAt);
            if (!message) return;
            if (!claimOpen()) { total.cut++; return 'cut'; }
            const claim = await store.setJSON(ledgerKey, { day: zone.day, at: startedAt }, ledger ? { onlyIfMatch: ledger.etag } : { onlyIfNew: true });
            if (!writeConfirmed(claim)) return;
            total.keys++;
            const tally = await sendToKeys(keys, message, startedAt, keyId, true);
            Object.keys(tally).forEach((k) => { total[k] = (total[k] || 0) + tally[k]; });
        }
        let next = 0;
        const settled = new Array(sources.length).fill(false);
        async function worker() {
            while (next < sources.length) {
                if (!claimOpen()) { total.cut += sources.length - next; next = sources.length; return; }
                const idx = next++;
                const sourceKey = sources[idx];
                try {
                    if (await remind(sourceKey) !== 'cut') settled[idx] = true;
                } catch (_) { total.fail++; settled[idx] = true; }
            }
        }
        const workers = [];
        for (let w = 0; w < Math.min(PUSH_EXPIRY_CONCURRENCY, sources.length); w++) workers.push(worker());
        await Promise.all(workers);
        let lastDone = '';
        for (let i = 0; i < sources.length; i++) {
            if (!settled[i]) break;
            lastDone = sources[i];
        }
        if (lastDone) await store.setJSON(cursorKey, { day: zone.day, after: lastDone }, savedCursor ? { onlyIfMatch: savedCursor.etag } : { onlyIfNew: true });
        return total;
    }

    function dispatchExpiry(runStartedAt) {
        return dispatchDaily(runStartedAt, {
            hour: PUSH_EXPIRY_HOUR,
            prefix: 'sched/',
            cursorKey: 'state/expiry-cursor',
            ledgerPrefix: 'state/expiry/',
            message: async (keyId, schedKey, startedAt) => {
                const sched = await readJson(schedKey);
                if (!sched || !sched.data || !Array.isArray(sched.data.times)) return null;
                if (!ageWithin(sched.data.at, startedAt, PUSH_SCHEDULE_MAX_AGE_MS)) return null;
                const count = sched.data.times.filter((t) => typeof t === 'number' && t > startedAt && t <= startedAt + PUSH_EXPIRY_WINDOW_MS).length;
                return count ? expiryMessage(count, sched.data.at) : null;
            }
        });
    }

    async function shopExpiresAt(keyId, startedAt) {
        const rec = await readJson('shop/' + keyId);
        const seen = rec && rec.data;
        if (!seen || typeof seen.expiresAt !== 'number' || !isFinite(seen.expiresAt) || seen.expiresAt <= 0) return 0;
        const storedLeft = shopExpiryDaysLeft(seen.expiresAt, startedAt);
        if (storedLeft < 0 || storedLeft > PUSH_SHOP_EXPIRY_DAYS) return 0;
        if (seen.source === 'license') {
            const life = await readLicenseLifecycle(keyId, seen.expiresAt);
            return life.ok ? life.expiresAt : 0;
        }
        if (seen.source === 'supabase') return ageWithin(seen.at, startedAt, PUSH_SHOP_RECORD_MAX_AGE_MS) ? seen.expiresAt : 0;
        return 0;
    }

    function dispatchShopExpiry(runStartedAt) {
        return dispatchDaily(runStartedAt, {
            hour: PUSH_SHOP_EXPIRY_HOUR,
            prefix: 'shop/',
            cursorKey: 'state/shop-expiry-cursor',
            ledgerPrefix: 'state/shop-expiry/',
            message: async (keyId, _shopKey, startedAt) => {
                const expiresAt = await shopExpiresAt(keyId, startedAt);
                const daysLeft = shopExpiryDaysLeft(expiresAt, startedAt);
                return daysLeft >= 0 && daysLeft <= PUSH_SHOP_EXPIRY_DAYS ? shopExpiryMessage(daysLeft, expiresAt) : null;
            }
        });
    }

    return {
        config: cfg,
        verifyLicense: verifyLicense,
        verifySupabase: verifySupabase,
        subscribe: subscribe,
        unsubscribe: unsubscribe,
        saveSchedule: saveSchedule,
        dispatchNotices: dispatchNotices,
        dispatchExpiry: dispatchExpiry,
        dispatchShopExpiry: dispatchShopExpiry,
        noticeMessage: noticeMessage,
        expiryMessage: expiryMessage,
        shopExpiryMessage: shopExpiryMessage,
        sendToKeys: sendToKeys,
        subsTotalMax: subsTotalMax
    };
}

export const PUSH_CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '7200'
};

export function jsonResponse(status, body) {
    return new Response(JSON.stringify(body), {
        status: status,
        headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, PUSH_CORS_HEADERS)
    });
}

export async function runPushCron(service, nowFn) {
    const now = nowFn || (() => Date.now());
    const startedAt = now();
    const expiry = await service.dispatchExpiry(startedAt).catch(() => ({ ok: false, reason: 'error' }));
    const shopExpiry = await service.dispatchShopExpiry(startedAt).catch(() => ({ ok: false, reason: 'error' }));
    const notices = await service.dispatchNotices(startedAt).catch(() => ({ ok: false, reason: 'error' }));
    return { notices: notices, expiry: expiry, shopExpiry: shopExpiry };
}

const kickState = { at: 0, inFlight: null };
export const PUSH_KICK_MIN_GAP_MS = 5000;

export async function handlePushRequest(req, service, nowFn) {
    const now = nowFn || (() => Date.now());
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: PUSH_CORS_HEADERS });
    const url = new URL(req.url);
    const op = url.searchParams.get('op') || '';
    if (req.method === 'GET' && op === 'config') {
        return jsonResponse(200, {
            vapidPublicKey: service.config.vapid ? service.config.vapid.publicKey : '',
            web: !!service.config.vapid,
            fcm: !!service.config.fcm,
            subsMax: service.subsTotalMax(),
            reasons: Array.isArray(service.config.reasons) ? service.config.reasons.slice() : []
        });
    }
    if (req.method !== 'POST') return jsonResponse(405, { ok: false, reason: 'method' });
    if (op === 'kick') {
        if (kickState.inFlight) return jsonResponse(202, { ok: true, reason: 'busy' });
        if (elapsedSince(kickState.at, now()) < PUSH_KICK_MIN_GAP_MS) return jsonResponse(202, { ok: true, reason: 'throttled' });
        kickState.at = now();
        kickState.inFlight = service.dispatchNotices().catch(() => ({ ok: false, reason: 'error' }));
        try {
            const out = await kickState.inFlight;
            return jsonResponse(200, { ok: !!out.ok, reason: out.reason, sent: out.sent || 0 });
        } finally {
            kickState.inFlight = null;
        }
    }
    let body = null;
    try {
        const text = await req.text();
        if (text.length > 64 * 1024) return jsonResponse(413, { ok: false, reason: 'body:size' });
        body = text ? JSON.parse(text) : null;
    } catch (_) { body = null; }
    if (!body || typeof body !== 'object') return jsonResponse(400, { ok: false, reason: 'body:json' });
    let out;
    const credential = typeof body.supabase === 'string' ? { supabase: body.supabase } : { license: body.license };
    if (op === 'subscribe') out = await service.subscribe(credential, body.sub, body.platform);
    else if (op === 'unsubscribe') out = await service.unsubscribe(body.sub);
    else if (op === 'schedule') out = await service.saveSchedule(credential, body.times);
    else return jsonResponse(404, { ok: false, reason: 'op' });
    return jsonResponse(out.status || (out.ok ? 200 : 400), { ok: !!out.ok, reason: out.reason || '' });
}

export function resetPushStateForTests() {
    kickState.at = 0;
    kickState.inFlight = null;
}
