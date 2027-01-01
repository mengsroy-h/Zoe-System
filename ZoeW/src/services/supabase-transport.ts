import { createLifecycleScope } from '../platform/lifecycle-scope';
import { createWithWindowListenerOwner } from '../platform/sdk-listener-owner';
import { createClient } from '@supabase/supabase-js';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { BackendAccount, BackendConfig, BackendFunctionResponse } from './backend-types';
import type { SupabaseSession } from './supabase-types';
import { SbNetworkError, SbRpcError } from './supabase-rtdb-nodes';
import { quietFailure, quietly } from '../core/quiet';
import { failureOf, fieldsOf, must } from '../core/check';

type ModeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Timer = ReturnType<typeof setTimeout>;
type Failure = { message?: unknown };
type StoredSession = { access_token?: string; expires_at?: number; user?: { id: string; email?: string } | null };
type StoredAccount = { uid?: string; row?: BackendAccount | null };
type TextReply = { status: number; ok: boolean; text: string };
type RpcObservation = { observational?: boolean; current?: () => boolean; deadline?: number; signal?: AbortSignal | undefined };
type TransportDeps = {
    fetch?: FetchLike;
    fetchTimeoutMs?: number;
    localStorage?: ModeStore | null;
    sessionStorage?: ModeStore | null;
    eventTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
};

export const SB_AUTH_STORAGE_KEY = 'zoew-sb-auth';

export const SB_ACCOUNT_STORAGE_KEY = 'zoew-sb-account';

export const SB_AUTH_OWNER_KEY = 'zoew-sb-auth-owner';

export const SB_AUTH_KEY_SUFFIXES = ['', '-code-verifier', '-user'];

export const SB_FETCH_TIMEOUT_MS = 15000;

export const SB_RESTORE_CEILING_MS = 3000;

export const SB_SIGN_OUT_CEILING_MS = 3000;

export const SB_REFRESH_PASSING_STATUSES = [402, 408, 409, 425, 429];

export const SB_DATABASE_ERROR_CODE = /^(?:PGRST[0-9A-Z]+|[0-9A-Z]{5})$/;

export function claimSessionStorageFor(storage: ModeStore, url: string) {
    const owner = storage.getItem(SB_AUTH_OWNER_KEY);
    if (owner !== null && owner !== url) {
        SB_AUTH_KEY_SUFFIXES.forEach((suffix) => storage.removeItem(SB_AUTH_STORAGE_KEY + suffix));
        storage.removeItem(SB_ACCOUNT_STORAGE_KEY);
    }
    if (owner !== url) storage.setItem(SB_AUTH_OWNER_KEY, url);
    return owner === null || owner === url;
}

function storeOf(name: 'localStorage' | 'sessionStorage'): Storage | null {
    try {
        const s = window[name];
        return s && typeof s.getItem === 'function' ? s : null;
    } catch (e) {
        return null;
    }
}

export function createModeStorage(localStore: ModeStore | null, sessionStore: ModeStore | null) {
    let mode = 'local';
    let modeExplicit = false;
    let closed = false;
    const read = (store: ModeStore | null, key: string) => {
        try { return store ? store.getItem(key) : null; } catch (e) { return null; }
    };
    const write = (store: ModeStore | null, key: string, value: string) => {
        try { if (store) store.setItem(key, value); return !!store; } catch (e) { return false; }
    };
    const drop = (store: ModeStore | null, key: string) => {
        try { if (store) store.removeItem(key); } catch (e) { quietFailure('supabase-transport', e); }
    };
    return {
        setMode(next: string) { mode = next === 'session' ? 'session' : 'local'; modeExplicit = true; },
        getMode() { return mode; },
        getItem(key: string) {
            if (closed) return null;
            const local = read(localStore, key);
            return local !== null ? local : read(sessionStore, key);
        },
        setItem(key: string, value: string) {
            if (closed) return;
            const inSession = read(sessionStore, key) !== null;
            const inLocal = read(localStore, key) !== null;
            const target = modeExplicit ? mode : (inSession && !inLocal ? 'session' : (inLocal ? 'local' : mode));
            if (target === 'session') {
                if (write(sessionStore, key, value)) drop(localStore, key);
            } else if (write(localStore, key, value)) {
                drop(sessionStore, key);
            }
        },
        removeItem(key: string) {
            if (closed) return;
            drop(localStore, key);
            drop(sessionStore, key);
        },
        close() { closed = true; }
    };
}

export function sbFetchWithTimeout(fetchImpl: FetchLike, url: string, init: RequestInit | undefined, timeoutMs: number): Promise<TextReply> {
    const source = init?.signal as AbortSignal | undefined;
    if (source?.aborted) return Promise.reject(new SbNetworkError('aborted', true));
    let controller: AbortController | null = null;
    try { controller = new AbortController(); } catch (e) { controller = null; }
    let timer: Timer | null = null;
    const scope = source ? createLifecycleScope() : null;
    const abort = () => { try { controller?.abort(); } catch (e) { quietFailure('supabase-transport', e); } };
    const guard = new Promise<never>((_, reject) => {
        scope?.listen(source, 'abort', () => {
            reject(new SbNetworkError('aborted'));
            abort();
        }, { once: true });
        timer = setTimeout(() => {
            reject(new SbNetworkError('timeout'));
            abort();
        }, timeoutMs);
    });
    let started: Promise<Response>;
    try {
        started = Promise.resolve(fetchImpl(url, Object.assign({}, init, { redirect: 'error' }, controller ? { signal: controller.signal } : {})));
    } catch (e) {
        started = Promise.reject(e);
    }
    const run = started.then(async (res) => {
        if (source?.aborted || controller?.signal.aborted) throw new SbNetworkError('aborted');
        let text: string;
        try {
            text = await res.text();
        } catch (e) {
            throw new SbNetworkError(String((e && failureOf(e).message) || e || 'network'));
        }
        return { status: res.status, ok: res.ok, text };
    }, (e) => {
        throw new SbNetworkError(String((e && e.message) || e || 'network'));
    });
    return Promise.race([run, guard]).finally(() => {
        clearTimeout(timer);
        scope?.dispose();
    });
}

export function sbFetchWithCeiling(fetchImpl: FetchLike, input: RequestInfo | URL, init: RequestInit | undefined, timeoutMs: number) {
    let controller: AbortController | null = null;
    try { controller = new AbortController(); } catch (e) { controller = null; }
    const source = init && init.signal;
    const abort = () => { try { if (controller) controller.abort(); } catch (e) { quietFailure('supabase-transport', e); } };
    if (source && typeof source.addEventListener === 'function') {
        if (source.aborted) abort();
        else source.addEventListener('abort', abort, { once: true });
    }
    let timer: Timer | null = null;
    const guard = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            abort();
            reject(new SbNetworkError('timeout'));
        }, timeoutMs);
    });
    let started: Promise<Response>;
    try {
        started = Promise.resolve(fetchImpl(input, Object.assign({}, init, { redirect: 'error' }, controller ? { signal: controller.signal } : {})));
    } catch (e) {
        started = Promise.reject(e);
    }
    const run = started.then(async (res) => {
        const body = await res.text();
        const empty = res.status === 204 || res.status === 205 || res.status === 304;
        return new Response(empty ? null : body, { status: res.status, statusText: res.statusText, headers: res.headers });
    });
    return Promise.race([run, guard]).finally(() => {
        clearTimeout(timer);
        if (source && typeof source.removeEventListener === 'function') source.removeEventListener('abort', abort);
    });
}

export function sbRefreshRefusalIsFinal(status: number, text: string) {
    if (status === 401) return true;
    if (status < 400 || status >= 500 || SB_REFRESH_PASSING_STATUSES.indexOf(status) !== -1) return false;
    let body: Partial<Record<'error_code' | 'code' | 'error' | 'msg', unknown>> | null;
    try { body = JSON.parse(text); } catch (e) { body = null; }
    return !!body && [body.error_code, body.code, body.error, body.msg].some((mark) => typeof mark === 'string' && !!mark);
}

export function sbSoftenRefreshAnswer(input: RequestInfo | URL, res: Response) {
    const url = String(input && fieldsOf(input).url ? fieldsOf(input).url : input);
    if (!res || res.ok || url.indexOf('/auth/v1/token') === -1 || url.indexOf('grant_type=refresh_token') === -1) return res;
    return res.text().then((body) => new Response(body, sbRefreshRefusalIsFinal(res.status, body)
        ? { status: res.status, statusText: res.statusText, headers: res.headers }
        : { status: 503, statusText: 'Service Unavailable', headers: res.headers }));
}

export function sbWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: Timer | null = null;
    const guard = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SbNetworkError('timeout')), timeoutMs);
    });
    return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

export function sbStatusIsGateway(status: number) {
    return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
}

export function sbFrontDoorFailure(status: number, code: string) {
    if (sbStatusIsGateway(status)) return new SbNetworkError('HTTP ' + status);
    if (SB_DATABASE_ERROR_CODE.test(code)) return null;
    if (status === 402 || status === 429 || status === 540) return new SbNetworkError('HTTP ' + status, true);
    return status >= 500 || status === 403 || status === 408 ? new SbNetworkError('HTTP ' + status) : null;
}

export function rpcErrorFrom(status: number, text: string) {
    let body: Partial<Record<'code' | 'message' | 'details', unknown>> | null;
    try { body = JSON.parse(text); } catch (e) { body = null; }
    const code = body && typeof body.code === 'string' ? body.code : '';
    const message = body && typeof body.message === 'string' ? body.message : ('HTTP ' + status);
    const detail = body && typeof body.details === 'string' ? body.details : '';
    return new SbRpcError(message, code, status, detail);
}

export function sbSessionRevokedReply(res: Pick<TextReply, 'status' | 'text'> | null | undefined) {
    if (!res || res.status !== 401) return false;
    const err = rpcErrorFrom(res.status, res.text);
    return err.code === 'PT401' && err.message === 'session-revoked';
}

export function sbRefreshRefused(refreshed: { error?: { status?: number | undefined } | null } | null | undefined) {
    const err = refreshed && refreshed.error;
    const status = err && typeof err.status === 'number' ? err.status : 0;
    return status >= 400 && status < 500 && status !== 429;
}

type TransportLive = { readonly closed: boolean; readonly generation: number; readonly boundUid: string | null; readonly boundEnded: boolean };
type TransportParts = {
    live: TransportLive;
    advance: () => number;
    client: SupabaseClient;
    storage: ReturnType<typeof createModeStorage>;
    url: string;
    post: (path: string, body: unknown, token: string | null, timeoutMs: number, signal?: AbortSignal) => Promise<TextReply>;
    currentSession: () => Promise<StoredSession | null>;
    accessToken: () => Promise<string | null>;
    isForeign: (s: StoredSession | null | undefined) => boolean;
    noteForeignSession: (next: SupabaseSession | null) => void;
    bindTo: (uid: string | null, advance?: boolean) => void;
    toSession: (s: StoredSession | null | undefined) => SupabaseSession | null;
    readStoredSession: () => StoredSession | null;
    storedSession: () => SupabaseSession | null;
    sessionStored: () => boolean;
    clearStoredSession: () => void;
    unsentWithin: <T>(promise: Promise<T>, timeoutMs: number) => Promise<T>;
    sessionEndedElsewhere: () => SbRpcError;
};

async function sbTransportRpc(p: TransportParts, fn: string, args: Record<string, unknown>, timeoutMs: number, observation?: RpcObservation): Promise<unknown> {
    const epoch = p.live.generation;
    const remaining = () => observation ? Math.max(1, Math.min(timeoutMs, (observation.deadline as number) - performance.now())) : timeoutMs;
    const checkCurrent = () => {
        if (observation && (observation.signal?.aborted || !observation.current?.())) throw new SbNetworkError('session-ended', true);
        if (observation && performance.now() >= (observation.deadline as number)) throw new SbNetworkError('timeout', true);
        if (p.live.closed || epoch !== p.live.generation) throw new SbNetworkError('session-ended', true);
        if (p.live.boundEnded) throw p.sessionEndedElsewhere();
    };
    checkCurrent();
    const current = observation ? p.readStoredSession() : await p.unsentWithin(p.currentSession().catch(() => null), timeoutMs);
    if (observation) {
        checkCurrent();
        if (p.storage.getItem(SB_AUTH_OWNER_KEY) !== p.url || !p.live.boundUid || !current || typeof current.access_token !== 'string' || !current.access_token
            || !current.user || current.user.id !== p.live.boundUid
            || !Number.isFinite(current.expires_at) || current.expires_at * 1000 <= Date.now()) {
            throw new SbNetworkError('auth-unavailable', true);
        }
    }
    if (!current && p.sessionStored()) throw new SbNetworkError('auth-unavailable', true);
    if (p.isForeign(current)) {
        if (!observation) p.noteForeignSession(p.toSession(current));
        throw p.sessionEndedElsewhere();
    }
    checkCurrent();
    if (!current) throw new SbNetworkError('auth-unavailable', true);
    let token = current.access_token as string;
    let res = await p.post('/rest/v1/rpc/' + fn, args, token, remaining(), observation?.signal);
    if (observation) checkCurrent();
    if (res.status === 401 && !observation) {
        checkCurrent();
        const refreshed = await p.unsentWithin(p.client.auth.refreshSession().catch(() => null), timeoutMs);
        checkCurrent();
        const nextSession = refreshed && refreshed.data && refreshed.data.session;
        if (nextSession && (p.isForeign(nextSession) || !nextSession.user || nextSession.user.id !== must(current.user, 'user').id)) {
            p.noteForeignSession(p.toSession(nextSession));
            throw p.sessionEndedElsewhere();
        }
        const next = nextSession ? nextSession.access_token : null;
        if (next && next !== token) {
            token = next;
            res = await p.post('/rest/v1/rpc/' + fn, args, token, timeoutMs);
        } else if (!next && p.sessionStored()) {
            if (sbSessionRevokedReply(res) && sbRefreshRefused(refreshed)) {
                p.clearStoredSession();
                p.noteForeignSession(null);
                throw p.sessionEndedElsewhere();
            }
            throw new SbNetworkError('auth-unavailable', true);
        }
    }
    if (!res.ok) {
        const err = rpcErrorFrom(res.status, res.text);
        const frontDoor = sbFrontDoorFailure(res.status, err.code);
        if (frontDoor) throw frontDoor;
        if (res.status === 500 && err.code === '57014') throw new SbNetworkError('HTTP 500 57014');
        throw err;
    }
    if (!res.text) return null;
    try {
        return JSON.parse(res.text);
    } catch (e) {
        throw new SbRpcError('bad json', 'bad_response', res.status, '');
    }
}

async function sbTransportRestore(p: TransportParts, ceilingMs: number) {
    if (p.live.closed) return null;
    const epoch = p.live.generation;
    let timer: Timer | null = null;
    const ceiling = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ceilingMs); });
    const loaded = p.client.auth.getSession().then((out) => ({ out }), () => null);
    const settled = await Promise.race([loaded, ceiling]).finally(() => clearTimeout(timer));
    if (p.live.closed || epoch !== p.live.generation) return null;
    const out = settled && settled.out;
    let restored: SupabaseSession | null = null;
    if (out && out.data && out.data.session) restored = p.toSession(out.data.session);
    else if (!(out && !out.error)) restored = p.storedSession();
    p.bindTo(restored ? restored.user.id : null, false);
    return restored;
}

async function sbTransportSignIn(p: TransportParts, email: string, password: string) {
    if (p.live.closed) throw p.sessionEndedElsewhere();
    const epoch = p.advance();
    let out;
    try {
        out = await p.client.auth.signInWithPassword({ email, password });
    } catch (e) {
        throw new SbNetworkError(String((e && (e as Failure).message) || e));
    }
    if (p.live.closed || epoch !== p.live.generation) throw p.sessionEndedElsewhere();
    if (out.error) {
        const err = new Error(out.error.message || 'auth error') as Error & { code: string; status: number };
        err.code = out.error.code || '';
        err.status = out.error.status || 0;
        if (!err.status || /fetch|network/i.test(err.message)) throw new SbNetworkError(err.message);
        throw err;
    }
    const signedIn = p.toSession(out.data.session);
    p.bindTo(signedIn ? signedIn.user.id : null);
    return signedIn;
}

async function sbTransportSignOut(p: TransportParts) {
    if (p.live.closed) return;
    const stored = p.readStoredSession();
    const liveToken = stored && typeof stored.access_token === 'string' && stored.access_token
        && Number.isFinite(stored.expires_at) && stored.expires_at * 1000 > Date.now() + 60000
        ? stored.access_token : null;
    p.bindTo(null);
    const epoch = p.live.generation;
    if (liveToken) {
        p.clearStoredSession();
        if (p.sessionStored()) throw new SbNetworkError('sign-out-storage');
        if (!p.live.closed && epoch === p.live.generation) {
            await sbWithin(p.post('/auth/v1/logout?scope=local', {}, liveToken, SB_SIGN_OUT_CEILING_MS), SB_SIGN_OUT_CEILING_MS).catch(quietly('supabase-transport'));
        }
        return;
    }
    const revoke = async () => {
        const token = await p.accessToken().catch(() => null);
        if (token && !p.live.closed && epoch === p.live.generation) await p.post('/auth/v1/logout?scope=local', {}, token, SB_SIGN_OUT_CEILING_MS);
    };
    await sbWithin(revoke(), SB_SIGN_OUT_CEILING_MS).catch(quietly('supabase-transport'));
    if (p.live.closed || epoch !== p.live.generation) return;
    p.clearStoredSession();
    if (p.sessionStored()) throw new SbNetworkError('sign-out-storage');
}

function sbTransportSubscribe(p: TransportParts, topic: string, onEvent: (payload: { seq?: unknown } | null | undefined) => void, onStatus: (status: string) => void) {
    let channel: RealtimeChannel | null = null;
    let cancelled = false;
    const epoch = p.live.generation;
    const isCurrent = () => !cancelled && !p.live.closed && !p.live.boundEnded && epoch === p.live.generation;
    (async () => {
        try {
            if (!isCurrent()) return;
            const token = await p.accessToken();
            if (!isCurrent()) return;
            if (!token) { onStatus('CHANNEL_ERROR'); return; }
            await p.client.realtime.setAuth(token);
            if (!isCurrent()) return;
            channel = p.client.channel(topic, { config: { private: true, broadcast: { self: false } } });
            channel.on('broadcast', { event: 'seq' }, (msg) => { if (isCurrent()) onEvent(msg && msg.payload); });
            channel.subscribe((status) => { if (isCurrent()) onStatus(status); });
        } catch (e) {
            if (isCurrent()) onStatus('CHANNEL_ERROR');
        }
    })();
    return () => {
        cancelled = true;
        if (channel) { try { Promise.resolve(p.client.removeChannel(channel)).catch(quietly('supabase-transport')); } catch (e) { quietFailure('supabase-transport', e); } }
    };
}

function sbTransportStorageEvent(p: TransportParts, localArea: ModeStore | null, e: StorageEvent) {
    if (!e || !p.live.boundUid || p.live.boundEnded || (e.key !== SB_AUTH_STORAGE_KEY && e.key !== null)) return;
    if (e.storageArea && localArea && e.storageArea !== localArea) return;
    let next: StoredSession | null;
    try { next = e.key === null ? null : JSON.parse(e.newValue || 'null'); } catch (err) { next = null; }
    if (!p.isForeign(next)) return;
    p.noteForeignSession(p.toSession(next));
}

function sbTransportOnSession(p: TransportParts, cb: (event: string, session: SupabaseSession | null) => void) {
    const { data } = p.client.auth.onAuthStateChange((event, session) => {
        if (event === 'TOKEN_REFRESHED' && session && typeof session.access_token === 'string' && session.access_token && !p.live.closed && !p.live.boundEnded && !!p.live.boundUid && !p.isForeign(session)) {
            try { Promise.resolve(p.client.realtime.setAuth(session.access_token)).catch(quietly('supabase-transport')); } catch (e) { quietFailure('supabase-transport', e); }
        }
        cb(event, p.toSession(session));
    });
    return () => { try { data.subscription.unsubscribe(); } catch (e) { quietFailure('supabase-transport', e); } };
}

function sbReadAccount(storage: ReturnType<typeof createModeStorage>): StoredAccount | null {
    const raw = storage.getItem(SB_ACCOUNT_STORAGE_KEY);
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
        return null;
    }
}

function sbWriteAccount(storage: ReturnType<typeof createModeStorage>, entry: StoredAccount | null) {
    if (!entry || !entry.row) { storage.removeItem(SB_ACCOUNT_STORAGE_KEY); return; }
    const row = entry.row;
    storage.setItem(SB_ACCOUNT_STORAGE_KEY, JSON.stringify({ uid: entry.uid, row: { tenant_id: row.tenant_id, tenant_name: row.tenant_name, branch_code: row.branch_code, username: row.username, role: row.role, status: row.status, expires_at: row.expires_at } }));
}

export function createSupabaseTransport(config: BackendConfig, deps?: TransportDeps | null) {
    const url = String(config.supabaseUrl || '').replace(/\/+$/, '');
    const key = String(config.supabaseKey || '');
    const fetchImpl = (deps && deps.fetch) || ((...args: Parameters<FetchLike>) => globalThis.fetch(...args));
    const fetchTimeoutMs = (deps && deps.fetchTimeoutMs) || SB_FETCH_TIMEOUT_MS;
    const localArea = (deps && deps.localStorage) || storeOf('localStorage');
    const storage = createModeStorage(localArea, (deps && deps.sessionStorage) || storeOf('sessionStorage'));
    claimSessionStorageFor(storage, url);
    let closed = false;
    let generation = 0;
    const clientOwner = createWithWindowListenerOwner(() => createClient(url, key, {
        auth: {
            storage,
            storageKey: SB_AUTH_STORAGE_KEY,
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false
        },
        global: {
            fetch: (input, init) => {
                const epoch = generation;
                return sbFetchWithCeiling(fetchImpl, input, init, fetchTimeoutMs).then((res) => {
                    if (closed || epoch !== generation) throw new SbNetworkError('session-ended', true);
                    return sbSoftenRefreshAnswer(input, res);
                });
            }
        }
    }));
    const client = clientOwner.value;
    const toSession = (s: StoredSession | null | undefined): SupabaseSession | null => (s && s.access_token && s.user ? { accessToken: s.access_token, user: { id: s.user.id, email: s.user.email || '' } } : null);
    client.auth.initialize().then(() => { if (closed) return client.auth.dispose(); }).catch(quietly('supabase-transport'));
    let boundUid: string | null = null;
    let boundEnded = false;
    const bindTo = (uid: string | null, advance = true) => { if (advance) generation++; boundUid = uid; boundEnded = false; };
    const foreignListeners = new Set<(next: SupabaseSession | null) => void>();
    const noteForeignSession = (next: SupabaseSession | null) => {
        if (closed || boundEnded) return;
        boundEnded = true;
        foreignListeners.forEach((cb) => { try { cb(next); } catch (e) { quietFailure('supabase-transport', e); } });
    };
    const isForeign = (s: StoredSession | null | undefined) => boundEnded || (!!boundUid && (!s || !s.user || s.user.id !== boundUid));
    const eventTarget = (deps && deps.eventTarget) || (typeof window !== 'undefined' ? window : null);
    const onStorage = (e: StorageEvent) => sbTransportStorageEvent(parts, localArea, e);
    if (eventTarget && typeof eventTarget.addEventListener === 'function') eventTarget.addEventListener('storage', onStorage);
    const currentSession = async (): Promise<StoredSession | null> => {
        const { data } = await client.auth.getSession();
        return data && data.session ? data.session : null;
    };
    const accessToken = async () => {
        const s = await currentSession();
        if (isForeign(s) && (s || !sessionStored())) { noteForeignSession(toSession(s)); return null; }
        return s ? s.access_token as string : null;
    };
    const post = async (path: string, body: unknown, token: string | null, timeoutMs: number, signal?: AbortSignal) => {
        const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json', Accept: 'application/json' };
        if (token) headers.Authorization = 'Bearer ' + token;
        return sbFetchWithTimeout(fetchImpl, url + path, { method: 'POST', headers, body: JSON.stringify(body || {}), cache: 'no-store', credentials: 'omit', signal: signal ?? null }, timeoutMs);
    };
    const sessionStored = () => {
        try { return !!storage.getItem(SB_AUTH_STORAGE_KEY); } catch (e) { return false; }
    };
    const clearStoredSession = () => {
        SB_AUTH_KEY_SUFFIXES.forEach((suffix) => storage.removeItem(SB_AUTH_STORAGE_KEY + suffix));
    };
    const readStoredSession = (): StoredSession | null => {
        try { return JSON.parse(storage.getItem(SB_AUTH_STORAGE_KEY) || 'null'); } catch (e) { return null; }
    };
    const storedSession = () => toSession(readStoredSession());
    const unsentWithin = <T>(promise: Promise<T>, timeoutMs: number) => sbWithin(promise, timeoutMs).catch((e) => { throw new SbNetworkError(String((e && e.message) || 'timeout'), true); });
    const sessionEndedElsewhere = () => new SbRpcError('session ended in another tab', 'session-ended', 401, '');
    const rpc = (fn: string, args: Record<string, unknown>, timeoutMs: number, observation?: RpcObservation) => sbTransportRpc(parts, fn, args, timeoutMs, observation);
    const parts: TransportParts = {
        live: { get closed() { return closed; }, get generation() { return generation; }, get boundUid() { return boundUid; }, get boundEnded() { return boundEnded; } },
        advance: () => ++generation,
        client, storage, url, post, currentSession, accessToken, isForeign, noteForeignSession, bindTo, toSession,
        readStoredSession, storedSession, sessionStored, clearStoredSession, unsentWithin, sessionEndedElsewhere
    };
    return {
        url,
        loginDomain: config.loginDomain,
        restoreSession(ceilingMs = SB_RESTORE_CEILING_MS) { return sbTransportRestore(parts, ceilingMs); },
        signIn(email: string, password: string) { return sbTransportSignIn(parts, email, password); },
        signOut() { return sbTransportSignOut(parts); },
        onSession(cb: (event: string, session: SupabaseSession | null) => void) { return sbTransportOnSession(parts, cb); },
        onForeignSession(cb: (next: SupabaseSession | null) => void) {
            foreignListeners.add(cb);
            return () => { foreignListeners.delete(cb); };
        },
        setPersistence(mode: string) {
            storage.setMode(mode);
        },
        accessToken,
        rpc,
        readAccount(): StoredAccount | null { return sbReadAccount(storage); },
        writeAccount(entry: StoredAccount | null) { sbWriteAccount(storage, entry); },
        async ping(timeoutMs: number) {
            const res = await sbFetchWithTimeout(fetchImpl, url + '/auth/v1/health', { method: 'GET', headers: { apikey: key }, cache: 'no-store', credentials: 'omit' }, timeoutMs);
            if (res.status >= 500) throw new SbNetworkError('HTTP ' + res.status);
            return true;
        },
        subscribe(topic: string, onEvent: (payload: { seq?: unknown } | null | undefined) => void, onStatus: (status: string) => void) { return sbTransportSubscribe(parts, topic, onEvent, onStatus); },
        async callFunction(name: string, body: unknown): Promise<BackendFunctionResponse> {
            const payload = JSON.stringify(body || {});
            const res = await sbFetchWithTimeout(fetchImpl, url + '/functions/v1/' + name, {
                method: 'POST',
                headers: { apikey: key, 'Content-Type': 'application/json' },
                body: payload,
                cache: 'no-store',
                credentials: 'omit'
            }, 20000).catch(() => null);
            if (!res) return { status: 0, body: { ok: false, code: 'account-outcome-unknown' } };
            if (res.status === 429) return { status: res.status, body: { ok: false, code: 'rate-limited' } };
            let parsed: { ok?: unknown; code?: unknown } | null;
            try { parsed = JSON.parse(res.text); } catch (e) { parsed = null; }
            const matchesContract = parsed && parsed.ok === res.ok && typeof parsed.code === 'string' && parsed.code.length > 0;
            const unreadableCode = res.ok || res.status >= 500 ? 'account-outcome-unknown' : 'bad-response';
            return { status: res.status, body: matchesContract ? parsed as Record<string, unknown> : { ok: false, code: unreadableCode } };
        },
        close() {
            if (closed) return;
            closed = true;
            generation++;
            storage.close();
            clientOwner.release();
            foreignListeners.clear();
            if (eventTarget && typeof eventTarget.removeEventListener === 'function') eventTarget.removeEventListener('storage', onStorage);
            try { client.removeAllChannels().catch(quietly('supabase-transport')); } catch (e) { quietFailure('supabase-transport', e); }
            try { client.auth.dispose().catch(quietly('supabase-transport')); } catch (e) { quietFailure('supabase-transport', e); }
        }
    };
}
