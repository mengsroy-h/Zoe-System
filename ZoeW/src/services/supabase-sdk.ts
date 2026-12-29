import { createSupabaseDatabase } from './supabase-rtdb';
import { createIdbDocsCache } from './supabase-docs-cache';
import { createLocalWriteJournal } from './write-journal';
import { SB_LOGIN_DOMAIN_DEFAULT, isSupabaseConfig } from './supabase-config';
import { documentIsHidden, onDocumentVisibilityChange } from '../platform/document-io';
import { SESSION_ENDED_TEXT as SB_SESSION_ENDED_TEXT, localAuthSessionCurrent, localLogoutIntent } from '../core/local-logout-intent';
import type { BackendAccount, BackendApp, BackendAuth, BackendConfig, BackendPersistence, BackendPickupCleanupItem, BackendPickupResetRequest, BackendQueryConstraint, BackendReference, BackendScanCommitItem, BackendSnapshot, BackendUser } from './backend-types';
import type { SupabaseApp, SupabaseAuth, SupabaseDatabase, SupabaseEnv, SupabaseReference, SupabaseSdk, SupabaseSession, SupabaseTransport, SupabaseUser } from './supabase-types';
import { SbNetworkError, SbRpcError, SbIncrement, sbOrderByKey, sbStartAt, sbEndBefore, sbQuery } from './supabase-rtdb-nodes';
import { quietFailure, quietly } from '../core/quiet';

type BlockedReason = keyof typeof SB_ACCOUNT_BLOCKED_TEXT;
type AuthFailure = { code?: unknown; error_code?: unknown; status?: unknown; message?: unknown } | null | undefined;
type TokenClaims = Record<string, unknown>;
type WiredAuth = SupabaseAuth & Required<Pick<SupabaseAuth, '_verifyAccount' | '_onChange' | '_signIn' | '_signOut' | '_setPersistence' | '_close'>>;

export { SB_LOGIN_DOMAIN_DEFAULT, SB_SESSION_ENDED_TEXT, isSupabaseConfig };

export const SB_ACCOUNT_BLOCKED_TEXT = {
    none: 'គណនីនេះមិនទាន់ចងនឹងហាងណាមួយទេ — សូមចុះឈ្មោះដោយកូដអញ្ជើញពីអ្នកលក់',
    expired: 'ហាងនេះផុតកំណត់ហើយ — សូមទាក់ទងអ្នកលក់ដើម្បីពន្យារ',
    revoked: 'ហាងនេះត្រូវបានបិទ — សូមទាក់ទងអ្នកលក់'
};

export function sbClockSkewText(offsetMs: number) {
    const minutes = Math.max(1, Math.round(Math.abs(Number(offsetMs) || 0) / 60000));
    return 'ម៉ោងលើឧបករណ៍នេះ' + (offsetMs < 0 ? 'លឿន' : 'យឺត') + 'ជាងម៉ោង Server ប្រហែល ' + minutes
        + ' នាទី — សូមបើក «កំណត់ម៉ោងស្វ័យប្រវត្តិ» ក្នុង Settings (ម៉ោងខុសធ្វើឲ្យការចូលប្រព័ន្ធ និងការភ្ជាប់ Server ដាច់ញឹក)';
}

export function loginEmailFor(input: unknown, domain?: string | null) {
    const text = String(input === null || input === undefined ? '' : input).trim().toLowerCase();
    if (!text) return '';
    return text.indexOf('@') !== -1 ? text : text + '@' + (domain || SB_LOGIN_DOMAIN_DEFAULT);
}

export function decodeJwtPayload(token: unknown): TokenClaims {
    try {
        const part = String(token || '').split('.')[1] || '';
        const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4);
        const json = decodeURIComponent(Array.prototype.map.call(atob(b64), (c: string) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
        const out = JSON.parse(json);
        return out && typeof out === 'object' ? out : {};
    } catch (e) {
        return {};
    }
}

export function authTimeMsOf(claims: TokenClaims | null | undefined) {
    const amr: unknown[] = Array.isArray(claims && claims.amr) ? (claims as TokenClaims).amr as unknown[] : [];
    const stamps = amr.map((x) => Number(x && (x as { timestamp?: unknown }).timestamp)).filter((n) => Number.isFinite(n) && n > 0);
    if (stamps.length) return Math.max.apply(null, stamps) * 1000;
    const iat = Number(claims && claims.iat);
    return Number.isFinite(iat) && iat > 0 ? iat * 1000 : NaN;
}

export function authErrorMessage(error: unknown) {
    const code = String((error && ((error as NonNullable<AuthFailure>).code || (error as NonNullable<AuthFailure>).error_code)) || '');
    const status = Number(error && (error as NonNullable<AuthFailure>).status) || 0;
    if (error instanceof SbNetworkError || /fetch|network|timeout/i.test(String(error && (error as NonNullable<AuthFailure>).message))) {
        return 'ភ្ជាប់ Server មិនបានទេ — សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកម្តងទៀត';
    }
    if (code === 'email_not_confirmed') return 'គណនីនេះមិនទាន់បានបញ្ជាក់ — សូមទាក់ទងអ្នកលក់';
    if (code === 'invalid_credentials' || status === 400) return 'ឈ្មោះគណនី ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ';
    if (code === 'over_request_rate_limit' || status === 429) return 'ព្យាយាមញឹកពេក — សូមរង់ចាំបន្តិច ហើយសាកម្តងទៀត';
    return 'ចូលប្រព័ន្ធមិនបានទេ (' + (code || status || 'unknown') + ')';
}

export function docsCacheScope(app: BackendApp | null | undefined, uid: string | null | undefined) {
    const url = app && app.options && typeof app.options.supabaseUrl === 'string' ? app.options.supabaseUrl.replace(/\/+$/, '') : '';
    return url && uid ? url + '|' + uid : null;
}

function makeUser(auth: SupabaseAuth, session: SupabaseSession) {
    const user: SupabaseUser = {
        uid: session.user.id,
        email: session.user.email || '',
        emailVerified: true,
        isAnonymous: false,
        providerData: [],
        providerId: 'supabase',
        _session: session,
        getIdToken: async () => {
            if (auth.currentUser !== user) throw new Error(SB_SESSION_ENDED_TEXT);
            const token = await auth._transport.accessToken();
            if (!token || auth.currentUser !== user) throw new Error(SB_SESSION_ENDED_TEXT);
            return token;
        }
    };
    return user;
}

function createAuth(app: SupabaseApp, env: SupabaseEnv): WiredAuth {
    const transport = app._transport;
    const auth = { app, currentUser: null, _transport: transport, _listeners: new Set(), _ready: false, _account: null, _accountUnverified: false } as SupabaseAuth as WiredAuth;
    let closed = false;
    let generation = 0;
    const cleanups: Array<() => void> = [];
    const ended = () => new Error(SB_SESSION_ENDED_TEXT);
    let restoring = true;
    let lostWhileRestoring = false;
    let ownSignOuts = 0;
    let verifying: Promise<string | null> | null = null;
    const ownSignOut = async () => {
        ownSignOuts++;
        try {
            await transport.signOut();
        } finally {
            ownSignOuts--;
        }
    };
    const tenantOf = (row: BackendAccount | null | undefined) => (row && row.tenant_id ? String(row.tenant_id) : '');
    const noteTenant = (before: string) => {
        const after = tenantOf(auth._account);
        if (after === before || typeof env.onTenantChanged !== 'function') return;
        try { env.onTenantChanged(before, after); } catch (e) { env.onListenerError(e); }
    };
    const fire = () => {
        const current = auth.currentUser;
        auth._listeners.forEach((cb) => { try { cb(current); } catch (e) { env.onListenerError(e); } });
    };
    const setUser = (session: SupabaseSession | null) => {
        if (closed) return;
        if (!session) {
            const before = tenantOf(auth._account);
            auth.currentUser = null;
            auth._account = null;
            auth._accountUnverified = false;
            try { transport.writeAccount(null); } catch (e) { quietFailure('supabase-sdk', e); }
            if (app._db) app._db.setAuthed(false);
            noteTenant(before);
            return;
        }
        if (auth.currentUser && auth.currentUser.uid === session.user.id) {
            auth.currentUser._session = session;
        } else {
            auth.currentUser = makeUser(auth, session);
            auth._accountUnverified = false;
        }
        if (app._db) app._db.setAuthed(true, docsCacheScope(app, auth.currentUser.uid));
    };
    const accountOf = async (): Promise<BackendAccount | null> => {
        const rows = await transport.rpc('my_account', {}, 20000);
        const row = Array.isArray(rows) ? rows[0] : null;
        return row || null;
    };
    const blockedReason = (row: BackendAccount | null): BlockedReason | null => (!row ? 'none' : row.status === 'active' ? null : (row.status === 'expired' ? 'expired' : 'revoked'));
    const applyAccount = (row: BackendAccount | null, persist = true) => {
        if (closed) return;
        const before = tenantOf(auth._account);
        auth._account = row;
        app._tenantTopic = row && row.tenant_id ? 'zoe:' + row.tenant_id : null;
        if (persist && auth.currentUser) {
            try { transport.writeAccount({ uid: auth.currentUser.uid, row }); } catch (e) { quietFailure('supabase-sdk', e); }
        }
        if (app._db) app._db.setTenantTopic(app._tenantTopic);
        noteTenant(before);
    };
    const verifyAccountNow = async () => {
        if (closed || !auth.currentUser) return null;
        const epoch = generation;
        const uid = auth.currentUser.uid;
        let row: BackendAccount | null;
        try {
            row = await accountOf();
        } catch (e) {
            if (!closed && epoch === generation && auth.currentUser && auth.currentUser.uid === uid) auth._accountUnverified = true;
            return null;
        }
        if (closed || epoch !== generation || !auth.currentUser || auth.currentUser.uid !== uid) return null;
        auth._accountUnverified = false;
        const reason = blockedReason(row);
        if (reason) {
            env.onAccountBlocked(SB_ACCOUNT_BLOCKED_TEXT[reason]);
            await auth._signOut();
            return reason;
        }
        applyAccount(row);
        return null;
    };
    auth._verifyAccount = () => {
        if (closed) return Promise.resolve(null);
        if (!verifying) verifying = verifyAccountNow().finally(() => { verifying = null; });
        return verifying;
    };
    auth._onChange = (cb) => {
        if (closed) return () => {};
        auth._listeners.add(cb);
        if (auth._ready) Promise.resolve().then(() => { if (!closed && auth._listeners.has(cb)) cb(auth.currentUser); });
        return () => auth._listeners.delete(cb);
    };
    auth._signIn = async (email, password) => {
        if (closed) throw ended();
        const epoch = ++generation;
        restoring = false;
        const current = () => !closed && epoch === generation;
        let session: SupabaseSession | null;
        try {
            session = await transport.signIn(loginEmailFor(email, app.options.loginDomain), password);
        } catch (e) {
            throw new Error(authErrorMessage(e));
        }
        if (!current()) throw ended();
        let row: BackendAccount | null;
        try {
            row = await accountOf();
        } catch (e) {
            if (!current()) throw ended();
            await ownSignOut().catch(quietly('supabase-sdk'));
            throw new Error(authErrorMessage(e));
        }
        if (!current()) throw ended();
        const reason = blockedReason(row);
        if (reason) {
            await ownSignOut().catch(quietly('supabase-sdk'));
            throw new Error(SB_ACCOUNT_BLOCKED_TEXT[reason]);
        }
        setUser(session);
        applyAccount(row);
        auth._ready = true;
        fire();
        return { user: auth.currentUser as unknown as SupabaseUser, providerId: 'supabase', operationType: 'signIn' };
    };
    auth._signOut = async () => {
        if (closed) throw ended();
        const epoch = ++generation;
        if (restoring) lostWhileRestoring = true;
        restoring = false;
        const had = !!auth.currentUser;
        let failed: unknown = null;
        try {
            await ownSignOut();
        } catch (e) {
            failed = e;
        }
        if (closed || epoch !== generation) return;
        if (app._db) app._db.resetForSignOut();
        setUser(null);
        const becameReady = !auth._ready;
        auth._ready = true;
        if (had || becameReady) fire();
        if (failed) throw failed;
    };
    auth._setPersistence = async (persistence) => {
        transport.setPersistence(persistence && persistence.type === 'SESSION' ? 'session' : 'local');
    };
    cleanups.push(transport.onSession((event, session) => {
        if (closed) return;
        if (event === 'SIGNED_OUT') {
            if (!ownSignOuts && !restoring) generation++;
            const ended = !ownSignOuts && (!!auth.currentUser || restoring);
            if (restoring) lostWhileRestoring = true;
            if (auth.currentUser) {
                if (app._db) app._db.resetForSignOut();
                setUser(null);
                fire();
            }
            if (ended && env.onSessionEnded) env.onSessionEnded(SB_SESSION_ENDED_TEXT);
            return;
        }
        if ((event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') && session && auth.currentUser && auth.currentUser.uid === session.user.id) {
            auth.currentUser._session = session;
            if (event === 'TOKEN_REFRESHED' && auth._accountUnverified) auth._verifyAccount();
        }
    }));
    if (typeof transport.onForeignSession === 'function') {
        cleanups.push(transport.onForeignSession(() => {
            if (closed) return;
            if (!auth.currentUser) return;
            generation++;
            if (app._db) app._db.resetForSignOut();
            setUser(null);
            fire();
            if (env.onSessionEnded) env.onSessionEnded(SB_SESSION_ENDED_TEXT);
        }));
    }
    const restoringGeneration = generation;
    transport.restoreSession().then((restored) => {
        if (closed || restoringGeneration !== generation) return;
        restoring = false;
        const session = lostWhileRestoring ? null : restored;
        setUser(session);
        if (session) {
            let cached: ReturnType<typeof transport.readAccount> = null;
            try { cached = transport.readAccount(); } catch (e) { cached = null; }
            if (cached && cached.uid === session.user.id && cached.row && cached.row.tenant_id) applyAccount(cached.row, false);
        }
    }, () => {
        if (closed || restoringGeneration !== generation) return;
        restoring = false;
        setUser(null);
    }).then(() => {
        if (closed || restoringGeneration !== generation) return;
        auth._ready = true;
        fire();
        if (auth.currentUser) auth._verifyAccount();
    });
    auth._close = () => {
        if (closed) return;
        closed = true;
        generation++;
        auth.currentUser = null;
        auth._account = null;
        auth._listeners.clear();
        cleanups.forEach((off) => { if (typeof off === 'function') { try { off(); } catch (e) { quietFailure('supabase-sdk', e); } } });
        cleanups.length = 0;
    };
    return auth;
}

function availableWriteJournal() {
    if (typeof window === 'undefined') return null;
    const journal = createLocalWriteJournal();
    return journal.available() ? journal : null;
}

export function createSupabaseSdk(makeTransport: (config: BackendConfig) => SupabaseTransport, env: SupabaseEnv): SupabaseSdk {
    const apps: SupabaseApp[] = [];
    const writeSessionWitness = (app: SupabaseApp | null | undefined) => {
        const auth = app?._auth, user = auth?.currentUser;
        const scope = 'sb:' + String(app?.options?.supabaseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
        const logoutCurrent = localLogoutIntent.witness(scope, user?.uid as string);
        return () => apps.includes(app as SupabaseApp) && (app as SupabaseApp)._auth === auth && auth?.currentUser === user
            && localAuthSessionCurrent(auth, scope, user) && logoutCurrent();
    };
    const sdk = {
        __supabase: true,
        browserLocalPersistence: { type: 'LOCAL' },
        browserSessionPersistence: { type: 'SESSION' },
        initializeApp(config: BackendConfig) {
            const app: SupabaseApp = { name: '[DEFAULT]', options: Object.assign({}, config), _transport: makeTransport(config), _db: null, _auth: null, _tenantTopic: null };
            apps.push(app);
            return app;
        },
        getApps() {
            return apps.slice();
        },
        async deleteApp(app: SupabaseApp) {
            const i = apps.indexOf(app);
            if (i !== -1) apps.splice(i, 1);
            if (app._auth) (app._auth as WiredAuth)._close();
            if (app._unlisten) { try { app._unlisten(); } catch (e) { quietFailure('supabase-sdk', e); } app._unlisten = null; }
            if (app._db) app._db.close('deleted');
            try { app._transport.close(); } catch (e) { quietFailure('supabase-sdk', e); }
        },
        getAuth(app: SupabaseApp) {
            if (!app._auth) app._auth = createAuth(app, env);
            return app._auth;
        },
        onAuthStateChanged(auth: WiredAuth, cb: (user: BackendUser | null) => void) {
            return auth._onChange(cb);
        },
        signInWithEmailAndPassword(auth: WiredAuth, email: string, password: string) {
            return auth._signIn(email, password);
        },
        signOut(auth: WiredAuth) {
            return auth._signOut();
        },
        setPersistence(auth: WiredAuth, persistence: BackendPersistence) {
            return auth._setPersistence(persistence);
        },
        resumeAcceptedSession(auth: SupabaseAuth) {
            const app = auth?.app;
            if (!app || app._auth !== auth || !writeSessionWitness(app)()) return false;
            return app._db ? app._db.resumeAcceptedSession() : true;
        },
        tenantScope(auth: BackendAuth) {
            return auth && auth._account && auth._account.tenant_id ? String(auth._account.tenant_id) : '';
        },
        accountOf(auth: BackendAuth) {
            return auth && auth._account ? Object.assign({}, auth._account) : null;
        },
        async evidenceCandidates(auth: SupabaseAuth | null, root: string, before: number, limit: number, after: string | null = null) {
            if (!auth || !auth.currentUser || !auth._account) return null;
            const out = await auth._transport.rpc<{ docs?: unknown } | null>('zoe_evidence_candidates_page', { p_root: String(root), p_before: Math.floor(Number(before)), p_limit: Math.floor(Number(limit)), p_after: after === null ? null : String(after) }, 20000);
            return out && Array.isArray(out.docs) ? out.docs : null;
        },
        async noteDevice(auth: SupabaseAuth, meta: { serial: string; model?: string; platform?: string }) {
            const admitted = writeSessionWitness(auth?.app);
            if (!auth || !auth.currentUser || !auth._account || !meta || !meta.serial || !admitted()) return false;
            await auth._transport.rpc('note_my_device', { p_serial: String(meta.serial), p_model: String(meta.model || ''), p_platform: String(meta.platform || '') }, 20000);
            return admitted();
        },
        async listShopDevices(auth: SupabaseAuth) {
            if (!auth || !auth.currentUser || !auth._account) return null;
            const out = await auth._transport.rpc('list_my_shop_devices', {}, 20000);
            return Array.isArray(out) ? out : null;
        },
        async setShopDeviceLabel(auth: SupabaseAuth, closer: string, label: string) {
            const admitted = writeSessionWitness(auth?.app);
            if (!auth || !auth.currentUser || !auth._account || !admitted()) return false;
            const out = await auth._transport.rpc('set_my_shop_device_label', { p_closer: String(closer), p_label: String(label) }, 20000);
            return out === true && admitted();
        },
        async getIdTokenResult(user: SupabaseUser) {
            const app = user && apps.find((candidate) => candidate._auth?.currentUser === user);
            const auth = app?._auth;
            const current = () => !!app && !!auth && apps.includes(app) && app._auth === auth && auth.currentUser === user;
            if (!current()) throw new Error(SB_SESSION_ENDED_TEXT);
            let token = '';
            let claimsToken = '';
            try {
                token = await user.getIdToken();
                claimsToken = token;
            } catch (error) {
                const unavailable = error instanceof SbNetworkError || (error as AuthFailure)?.message === SB_SESSION_ENDED_TEXT
                    || /fetch|network|timeout|offline/i.test(String((error as AuthFailure)?.message || ''));
                if (!current() || !unavailable) throw error;
                claimsToken = user._session?.accessToken || '';
                if (!Number.isFinite(authTimeMsOf(decodeJwtPayload(claimsToken)))) throw error;
            }
            if (!current()) throw new Error(SB_SESSION_ENDED_TEXT);
            const claims = decodeJwtPayload(claimsToken);
            const authMs = authTimeMsOf(claims);
            const iso = (sec: unknown) => (Number.isFinite(Number(sec)) ? new Date(Number(sec) * 1000).toISOString() : '');
            return {
                token,
                claims,
                authTime: Number.isFinite(authMs) ? new Date(authMs).toISOString() : '',
                issuedAtTime: iso(claims.iat),
                expirationTime: iso(claims.exp),
                signInProvider: 'password',
                signInSecondFactor: null
            };
        },
        getDatabase(app: SupabaseApp) {
            if (!app._db) {
                app._db = createSupabaseDatabase(app._transport, {
                    writeSessionWitness: () => writeSessionWitness(app),
                    onListenerError: env.onListenerError,
                    onSynced: () => { if (app._auth && app._auth.currentUser && (!app._tenantTopic || app._auth._accountUnverified)) (app._auth as WiredAuth)._verifyAccount(); },
                    onForbidden: () => { if (app._auth && app._auth.currentUser) (app._auth as WiredAuth)._verifyAccount(); },
                    onTxOutcomeUnknown: (path: string[], topic: string | null) => {
                        if (typeof env.onTxOutcomeUnknown !== 'function') return;
                        const url = app.options && typeof app.options.supabaseUrl === 'string' ? app.options.supabaseUrl.replace(/\/+$/, '') : '';
                        const tenant = typeof topic === 'string' && topic.indexOf('zoe:') === 0 ? topic.slice(4) : '';
                        env.onTxOutcomeUnknown(path, url + '#' + tenant);
                    },
                    onWriteRecovery: env.onWriteRecovery,
                    onClockSkew: (offsetMs: number) => { if (env.onClockSkew) env.onClockSkew(sbClockSkewText(offsetMs)); }
                }, Object.assign({ docsCache: env.docsCache === undefined ? createIdbDocsCache() : env.docsCache,
                    writeJournal: env.writeJournal === undefined ? availableWriteJournal() : env.writeJournal,
                    ledgerCompanion: env.ledgerCompanion, unprovenWrite: env.unprovenWrite, registryPurge: env.registryPurge, pickupReset: env.pickupReset }, env.dbOptions));
                const user = app._auth && app._auth.currentUser;
                app._db.setAuthed(!!user, user ? docsCacheScope(app, user.uid) : null);
                if (app._tenantTopic) app._db.setTenantTopic(app._tenantTopic);
                if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
                    const onOnline = () => { if (app._db) app._db.onBrowserOnline(); };
                    const onOffline = () => { if (app._db) app._db.onBrowserOffline(); };
                    const onVisible = () => { if (app._db && !documentIsHidden()) app._db.onBrowserOnline(); };
                    window.addEventListener('online', onOnline);
                    window.addEventListener('offline', onOffline);
                    const offVisible = typeof document !== 'undefined' ? onDocumentVisibilityChange(onVisible) : null;
                    app._unlisten = () => {
                        window.removeEventListener('online', onOnline);
                        window.removeEventListener('offline', onOffline);
                        if (offVisible) offVisible();
                    };
                }
            }
            return app._db;
        },
        ref<T = unknown>(db: SupabaseDatabase, path?: string) {
            return db.ref<T>(path);
        },
        onValue<T>(ref: SupabaseReference<T>, cb: (snapshot: BackendSnapshot<T>) => void, errCb?: (error: Error) => void) {
            return ref._db.onValue(ref, cb, errCb);
        },
        off(ref: SupabaseReference) {
            return ref._db.off(ref);
        },
        query<T>(ref: BackendReference<T>, ...constraints: BackendQueryConstraint[]) {
            return sbQuery(ref, ...constraints);
        },
        orderByKey() {
            return sbOrderByKey();
        },
        startAt(value: string) {
            return sbStartAt(value);
        },
        endBefore(value: string) {
            return sbEndBefore(value);
        },
        getForHealth<T>(ref: SupabaseReference<T>, timeoutMs: number, current: () => boolean, signal?: AbortSignal) {
            return ref._db.getForHealth(ref, timeoutMs, current, signal);
        },
        findBarcodeHolders(db: SupabaseDatabase, code: string) {
            return db.findBarcodeHolders(code);
        },
        get<T>(ref: SupabaseReference<T>) {
            return ref._db.get(ref);
        },
        set<T>(ref: SupabaseReference<T>, value: NoInfer<T> | null) {
            return ref._db.set(ref, value);
        },
        update(ref: SupabaseReference, values: Record<string, unknown>) {
            return ref._db.update(ref, values);
        },
        runTransaction<T>(ref: SupabaseReference<T>, updateFn: (value: NoInfer<T> | null) => NoInfer<T> | null | undefined) {
            return ref._db.runTransaction(ref, updateFn);
        },
        executePickupReset(ref: SupabaseReference, request: BackendPickupResetRequest, current?: () => boolean) {
            return ref._db.executePickupReset(ref, request, current);
        },
        pickupResetStatus(ref: SupabaseReference, request: BackendPickupResetRequest, current?: () => boolean) {
            return ref._db.pickupResetStatus(ref, request, current);
        },
        commitScanOperations(db: SupabaseDatabase, items: BackendScanCommitItem[], current?: () => boolean) {
            return db.commitScanOperations(items, current);
        },
        cleanupPickupBatch(db: SupabaseDatabase, items: BackendPickupCleanupItem[], current?: () => boolean) {
            return db.cleanupPickupBatch(items, current);
        },
        increment(delta: number) {
            return new SbIncrement(delta);
        },
        goOnline(db: SupabaseDatabase) {
            db.goOnline();
        },
        goOffline(db: SupabaseDatabase) {
            db.goOffline();
        },
        async registerAccount(app: SupabaseApp, body: unknown) {
            return app._transport.callFunction('register', body);
        },
        async resetPassword(app: SupabaseApp, body: unknown) {
            return app._transport.callFunction('reset-password', body);
        }
    };
    return sdk;
}

export { SbNetworkError, SbRpcError };
