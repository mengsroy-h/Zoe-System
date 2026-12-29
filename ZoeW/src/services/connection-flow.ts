import { firebaseState } from '../core/state';
import { dbListenerPendingPaths } from '../core/text';
import { createNativeWriteRecovery, nativeWriteRecoveryState } from './native-write-recovery';
import { appLocalStore, safeStoreGet } from '../core/storage';
import { localAuthSessionCurrent, localLogoutIntent } from '../core/local-logout-intent';
import { loginBackendScope } from '../core/backend-scope';
import type { BackendApp, BackendAuth, BackendDatabase, BackendPickupResetRequest, BackendQuery, BackendPickupCleanupItem, BackendQueryConstraint, BackendRecoveryNote, BackendRecoveryState, BackendScanCommitItem, BackendReference, BackendSdk, BackendSnapshot, BackendUpdateProof, BackendUpdater, BackendUser } from './backend-types';
import type { NativeWriteRecovery } from './native-write-recovery';
import { quietFailure } from '../core/quiet';

type ConnectionLease = { current: () => boolean; onEnd: () => void };
type OwnerScope = { app: BackendApp; auth: BackendAuth | null; epoch: number; closed: boolean; db?: BackendDatabase; recovery?: NativeWriteRecovery;
    transportConnected?: boolean; transportEpoch?: number };
type AnyReference = BackendReference | BackendQuery;
type RefMeta = { ownerScope: OwnerScope | null | undefined; db?: BackendDatabase; path: string; query?: boolean };
type StreamRow = { ownerScope: OwnerScope | null | undefined; path: string; callback: unknown; target: AnyReference | null; active: boolean; off: (() => void) | null };
type OwnedMethod = 'executePickupReset' | 'pickupResetStatus';

const connectionLeases = new Set<ConnectionLease>();
let stopConnectionLeaseObserver: (() => void) | null = null;

export function captureConnectionOperation() {
    const leaseAuth = firebaseState.auth; const leaseDb = firebaseState.db; const sdk = firebaseState.fb;
    const epoch = firebaseState.authGeneration; const uid = leaseAuth && leaseAuth.currentUser && leaseAuth.currentUser.uid;
    const tenant = (leaseAuth && leaseAuth._account && leaseAuth._account.tenant_id) || '';
    const scope = loginBackendScope();
    const logoutCurrent = uid ? localLogoutIntent.witness(scope, uid) : () => true;
    const config = safeStoreGet(appLocalStore, 'zoew_firebase_config');
    const current = () => leaseAuth === firebaseState.auth && leaseDb === firebaseState.db && sdk === firebaseState.fb
        && epoch === firebaseState.authGeneration && uid === (leaseAuth && leaseAuth.currentUser && leaseAuth.currentUser.uid)
        && (tenant === '' || tenant === ((leaseAuth && leaseAuth._account && leaseAuth._account.tenant_id) || ''))
        && (!uid || localAuthSessionCurrent(leaseAuth, scope, (leaseAuth as BackendAuth).currentUser)) && logoutCurrent()
        && config === safeStoreGet(appLocalStore, 'zoew_firebase_config');
    return {
        current,
        watch(onEnd: () => void) {
            if (!current()) { onEnd(); return () => {}; }
            const row = { current, onEnd }; connectionLeases.add(row);
            if (!stopConnectionLeaseObserver) {
                const changed = () => { for (const lease of [...connectionLeases]) if (!lease.current()) lease.onEnd(); };
                const unsubscribe = typeof firebaseState.subscribe === 'function' ? firebaseState.subscribe(changed) : () => {};
                if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('storage', changed);
                stopConnectionLeaseObserver = () => {
                    unsubscribe();
                    if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('storage', changed);
                };
            }
            return () => {
                connectionLeases.delete(row);
                if (!connectionLeases.size && stopConnectionLeaseObserver) { stopConnectionLeaseObserver(); stopConnectionLeaseObserver = null; }
            };
        }
    };
}

export type ConnectionPhase = 'unconfigured' | 'initializing' | 'signed-out' | 'authenticating' | 'syncing' | 'ready' | 'offline' | 'recovering' | 'expired' | 'unavailable' | 'blocked';

export function connectionFlowSnapshot() {
    let phase: ConnectionPhase;
    if (firebaseState.firebaseSdkUnavailable) phase = 'unavailable';
    else if (firebaseState.isInitializingFirebase) phase = 'initializing';
    else if (!firebaseState.fb || !firebaseState.db) phase = 'unconfigured';
    else if (firebaseState.sessionExpiryCheck === 'expired') phase = 'expired';
    else if (firebaseState.authLoginOperation) phase = 'authenticating';
    else if (firebaseState.sessionExpiryCheck === 'signed-out' || !firebaseState.auth || !firebaseState.auth.currentUser
        || !localAuthSessionCurrent(firebaseState.auth, loginBackendScope(), firebaseState.auth.currentUser)) phase = 'signed-out';
    else if (nativeWriteRecoveryState(firebaseState.db).blocked) phase = 'blocked';
    else if (nativeWriteRecoveryState(firebaseState.db).recovering || nativeWriteRecoveryState(firebaseState.db).deferred || nativeWriteRecoveryState(firebaseState.db).external) phase = 'recovering';
    else if (firebaseState.db && typeof firebaseState.db.recoveryState === 'function' && firebaseState.db.recoveryState().blocked) phase = 'blocked';
    else if (firebaseState.db && typeof firebaseState.db.recoveryState === 'function' && firebaseState.db.recoveryState().recovering) phase = 'recovering';
    else if (typeof navigator !== 'undefined' && navigator.onLine === false) phase = 'offline';
    else if (!firebaseState.isDatabaseConnected || firebaseState.dbListenersFailed) phase = 'recovering';
    else if (!firebaseState.isDatabaseInitialized || dbListenerPendingPaths.size) phase = 'syncing';
    else phase = 'ready';
    const writers = [nativeWriteRecoveryState(firebaseState.db), firebaseState.db && typeof firebaseState.db.recoveryState === 'function' ? firebaseState.db.recoveryState() : null]
        .filter((state) => state && state.pending) as BackendRecoveryState[];
    return { phase, epoch: firebaseState.authGeneration, pendingViews: dbListenerPendingPaths.size,
        pendingWrites: writers.reduce((total, state) => total + state.pending, 0),
        pendingSince: writers.length ? Math.min(...writers.map((state) => typeof state.pendingSince === 'number' ? state.pendingSince : -Infinity)) : null,
        canWrite: phase === 'ready' || phase === 'syncing' || phase === 'recovering' || phase === 'offline' };
}

export function withConnectionOwnership<Sdk extends BackendSdk | null | undefined>(sdk: Sdk): Sdk {
    if (!sdk || sdk.__connectionOwned || typeof Proxy !== 'function') return sdk;
    const apps = new WeakMap<object, OwnerScope>();
    const refs = new WeakMap<object, RefMeta>();
    const databases = new WeakMap<object, OwnerScope | null>();
    const streams = new Set<StreamRow>();
    let report = (_note?: BackendRecoveryNote) => {};
    const entryFor = (app: BackendApp | null | undefined) => {
        if (!app || typeof app !== 'object') return null;
        let ownerScope = apps.get(app);
        if (!ownerScope) { ownerScope = { app, auth: null, epoch: 0, closed: false }; apps.set(app, ownerScope); }
        return ownerScope;
    };
    const ended = () => Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', noRetry: true, txOutcome: 'not-applied' });
    const refused = () => (connectionFlowSnapshot().phase === 'blocked'
        ? Object.assign(new Error('Write outcome needs verification'), { code: 'write_recovery_pending', noRetry: true, txOutcome: 'not-applied' })
        : ended());
    const scopeOf = (ownerScope: OwnerScope | null | undefined) => {
        const ownerAuth = ownerScope && ownerScope.auth;
        return ownerAuth && ownerAuth._account && ownerAuth._account.tenant_id || '';
    };
    const capture = (ownerScope: OwnerScope | null | undefined, bound = true) => {
        const ownerAuth = ownerScope && ownerScope.auth;
        const uid = ownerAuth && ownerAuth.currentUser && ownerAuth.currentUser.uid;
        const epoch = ownerScope && ownerScope.epoch;
        const tenant = scopeOf(ownerScope);
        const appEpoch = ownerAuth && ownerAuth === firebaseState.auth ? firebaseState.authGeneration : null;
        const scope = appEpoch !== null ? loginBackendScope() : '';
        const logoutCurrent = appEpoch !== null && uid ? localLogoutIntent.witness(scope, uid) : () => true;
        const config = appEpoch !== null ? safeStoreGet(appLocalStore, 'zoew_firebase_config') : null;
        return () => !ownerScope || (!ownerScope.closed && (!bound || (ownerScope.epoch === epoch && (tenant === '' || scopeOf(ownerScope) === tenant)
            && (ownerScope.auth && ownerScope.auth.currentUser && ownerScope.auth.currentUser.uid) === uid
            && (appEpoch === null || firebaseState.auth === ownerAuth && firebaseState.authGeneration === appEpoch
                && config === safeStoreGet(appLocalStore, 'zoew_firebase_config')
                && (!uid || localAuthSessionCurrent(ownerAuth, scope, (ownerAuth as BackendAuth).currentUser)) && logoutCurrent()))));
    };
    const stop = (row: StreamRow) => {
        if (!row.active) return;
        row.active = false;
        streams.delete(row);
        if (typeof row.off === 'function') { try { row.off(); } catch (e) { quietFailure('connection-flow', e); } }
    };
    const nativeRecovery = (ownerScope: OwnerScope | null | undefined, ownedDb: BackendDatabase | null | undefined) => {
        if (sdk.__supabase || !ownerScope || !ownerScope.auth || ownerScope.auth !== firebaseState.auth || ownedDb !== firebaseState.db || !ownerScope.auth.currentUser) return null;
        const uid = ownerScope.auth.currentUser.uid;
        if (!ownerScope.recovery || ownerScope.recovery.uid !== uid || !ownerScope.recovery.current()) ownerScope.recovery = createNativeWriteRecovery(sdk, ownerScope.auth, ownedDb as BackendDatabase, capture(ownerScope), (note) => report(note), captureConnectionOperation);
        return ownerScope.recovery;
    };
    const listen = <Value>(ownerScope: OwnerScope | null | undefined, path: string, callback: (value: Value) => void,
        start: (deliver: (value: Value) => void, current: () => boolean, cancel: () => void) => () => void, bound = true, target: AnyReference | null = null) => {
        for (const row of [...streams]) if (row.ownerScope === ownerScope && row.path === path && row.callback === callback) stop(row);
        const row: StreamRow = { ownerScope, path, callback, target, active: true, off: null };
        const current = capture(ownerScope, bound);
        streams.add(row);
        try { row.off = start((...args: [Value]) => { if (row.active && current()) callback(...args); }, () => row.active && current(), () => stop(row)); }
        catch (e) { stop(row); throw e; }
        if (!row.active && typeof row.off === 'function') { try { row.off(); } catch (e) { quietFailure('connection-flow', e); } }
        return () => stop(row);
    };
    return new Proxy(sdk as BackendSdk, {
        get(target, prop) {
            if (prop === '__connectionOwned') return true;
            if (prop === 'setConnectionFlowReporter') return (callback: typeof report) => { report = typeof callback === 'function' ? callback : () => {}; };
            if (prop === 'connectionEpoch') return (ref: BackendReference) => {
                const ownerScope = refs.get(ref)?.ownerScope;
                return ownerScope && typeof ownerScope.transportConnected === 'boolean' ? ownerScope.transportEpoch || 0 : null;
            };
            if (prop === 'recoveryState') return (db: BackendDatabase) => (target.__supabase && typeof db.recoveryState === 'function' ? db.recoveryState() : nativeWriteRecoveryState(db));
            if (prop === 'retryWriteRecovery') return (db: BackendDatabase) => {
                if (target.__supabase) return typeof db.retryWriteRecovery === 'function' ? db.retryWriteRecovery() : Promise.resolve();
                const recovery = nativeRecovery(databases.get(db), db);
                return recovery ? recovery.retry() : Promise.resolve();
            };
            if (prop === 'discardPendingWrites') return (db: BackendDatabase) => {
                if (target.__supabase) return typeof db.discardPendingWrites === 'function' ? db.discardPendingWrites() : { count: 0, paths: [] };
                const recovery = nativeRecovery(databases.get(db), db);
                return recovery ? recovery.discard() : { count: 0, paths: [] };
            };
            if (prop === 'getAuth') return (app: BackendApp) => { const auth = target.getAuth(app); const ownerScope = entryFor(app); if (ownerScope) ownerScope.auth = auth; return auth; };
            if (prop === 'getDatabase') return (app: BackendApp) => { const db = target.getDatabase(app); const ownerScope = entryFor(app); databases.set(db, ownerScope); if (ownerScope) ownerScope.db = db; return db; };
            if (prop === 'ref') return (db: BackendDatabase, path?: string) => {
                const ref = target.ref(db, path);
                refs.set(ref, { ownerScope: databases.get(db) || entryFor(db && db.app), db, path: String(path || '').replace(/^\/+/, '') });
                return ref;
            };
            if (prop === 'query') return typeof target.query !== 'function' ? target.query : (ref: BackendReference, ...constraints: BackendQueryConstraint[]) => {
                const query = (target as Required<BackendSdk>).query(ref, ...constraints);
                const meta = refs.get(ref);
                if (meta && query && typeof query === 'object') refs.set(query, { ...meta, query: true });
                return query;
            };
            if (prop === 'onValue') return (ref: AnyReference, cb: (snapshot: BackendSnapshot) => void, errCb?: (error: Error) => void) => {
                const meta = refs.get(ref) || { ownerScope: null, path: String(ref) };
                return listen(meta.ownerScope, meta.path, cb, (deliver, current, cancel) => target.onValue(ref, (snapshot) => {
                    if (meta.ownerScope && meta.path === '.info/connected' && current()) {
                        const connected = snapshot.val() === true;
                        if (meta.ownerScope.transportConnected !== connected) meta.ownerScope.transportEpoch = (meta.ownerScope.transportEpoch || 0) + 1;
                        meta.ownerScope.transportConnected = connected;
                    }
                    deliver(snapshot);
                },
                    (e) => { if (!current()) return; cancel(); if (errCb) errCb(e); else console.error(e); }), !meta.path.startsWith('.info/'), ref);
            };
            if (prop === 'off') return (ref: AnyReference) => {
                const meta = refs.get(ref);
                if (meta) for (const row of [...streams]) if (row.ownerScope === meta.ownerScope && row.path === meta.path && (!meta.query || row.target === ref)) stop(row);
                return target.off(ref);
            };
            if (prop === 'onAuthStateChanged') return (auth: BackendAuth, cb: (user: BackendUser | null) => void) => listen(entryFor(auth.app), '@auth', cb,
                (deliver) => target.onAuthStateChanged(auth, (user) => {
                    if (user !== auth.currentUser) return;
                    const ownerScope = entryFor(auth.app);
                    deliver(user);
                    if (user && ownerScope && ownerScope.db) nativeRecovery(ownerScope, ownerScope.db);
                }), false);
            if (prop === 'get') return async (ref: BackendReference) => {
                const current = capture(refs.get(ref)?.ownerScope);
                if (!current()) throw ended();
                const result = await target.get(ref);
                if (!current()) throw ended();
                return result;
            };
            if (prop === 'executePickupReset' || prop === 'pickupResetStatus') return async (ref: BackendReference, request: BackendPickupResetRequest, keep?: () => boolean) => {
                const status = prop === 'pickupResetStatus';
                try {
                    const meta = refs.get(ref), auth = meta?.ownerScope?.auth, user = auth?.currentUser;
                    const owns = capture(meta?.ownerScope), native = !target.__supabase;
                    if (!meta || !owns() || !user) throw ended();
                    const options = meta?.db?.app?.options, project = options?.projectId, databaseURL = options?.databaseURL;
                    const activeAuth = auth === firebaseState.auth, activeDb = firebaseState.db, activeSdk = firebaseState.fb;
                    const sessionCurrent = () => owns() && meta?.ownerScope?.auth === auth && auth?.currentUser === user
                        && meta?.ownerScope?.db === meta?.db && (!activeAuth || firebaseState.db === activeDb && firebaseState.fb === activeSdk)
                        && (!native || meta?.db?.app?.options === options && options?.projectId === project && options?.databaseURL === databaseURL);
                    const current = () => sessionCurrent() && (typeof keep !== 'function' || keep())
                        && (status || auth !== firebaseState.auth || connectionFlowSnapshot().canWrite);
                    const original = JSON.parse(JSON.stringify(request));
                    if (!meta || !sessionCurrent() || !user || user.uid !== original?.actorUid) throw ended();
                    if (!status && auth === firebaseState.auth && !connectionFlowSnapshot().canWrite) throw refused();
                    if (!current() || typeof target[prop] !== 'function' || native && !options) throw ended();
                    const tokenRealm = async () => {
                        if (!current() || typeof user.getIdTokenResult !== 'function') return null;
                        const result = await user.getIdTokenResult();
                        const realm = result?.claims?.aud;
                        return current() && typeof realm === 'string' && realm.length > 0
                            && !/[\s\u0000-\u001F\u007F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(realm) ? realm : null;
                    };
                    let tenant: string | null | undefined = native ? project : scopeOf(meta.ownerScope);
                    if (native && project === undefined) {
                        tenant = await tokenRealm();
                        if (!tenant || !current()) throw ended();
                    }
                    return await (target as Required<BackendSdk>)[prop as OwnedMethod](ref, original, current, { tenant, actorUid: user.uid, sessionCurrent, tokenRealm });
                } catch (error) {
                    if (status) return { outcome: 'unknown', pickupReset: null };
                    throw error;
                }
            };
            if (prop === 'commitScanOperations' || prop === 'cleanupPickupBatch') return typeof target[prop] !== 'function' ? undefined : (db: BackendDatabase, items: BackendScanCommitItem[] & BackendPickupCleanupItem[], ownerCurrent?: () => boolean) => {
                const ownerScope = databases.get(db) || entryFor(db && db.app);
                const owns = capture(ownerScope);
                if (!ownerScope || !owns() || ownerScope.auth && !ownerScope.auth.currentUser) return Promise.reject(ended());
                if (ownerScope.auth === firebaseState.auth && !connectionFlowSnapshot().canWrite) return Promise.reject(refused());
                const current = () => owns() && (typeof ownerCurrent !== 'function' || ownerCurrent());
                return (target as Required<BackendSdk>)[prop](db, items, current);
            };
            if (prop === 'runTransaction') return (ref: BackendReference, updater: BackendUpdater, options?: { applyLocally?: boolean }) => {
                const meta = refs.get(ref);
                const current = capture(refs.get(ref)?.ownerScope);
                if (!current() || meta?.ownerScope?.auth && !meta.ownerScope.auth.currentUser) return Promise.reject(ended());
                if (meta?.ownerScope?.auth === firebaseState.auth && !connectionFlowSnapshot().canWrite) return Promise.reject(refused());
                const guarded = Object.assign((value: unknown) => { if (!current()) throw ended(); return updater(value); }, updater);
                const recovery = nativeRecovery(meta?.ownerScope, meta?.db);
                if (recovery) return recovery.mutate('runTransaction', ref, guarded, options, (meta as RefMeta).path);
                return target.runTransaction(ref, guarded, options);
            };
            if (prop === 'set' || prop === 'update') return (ref: BackendReference, value: Record<string, unknown>, proof?: BackendUpdateProof) => {
                const meta = refs.get(ref);
                const current = capture(meta?.ownerScope);
                if (!current() || meta?.ownerScope?.auth && !meta.ownerScope.auth.currentUser) return Promise.reject(ended());
                if (meta?.ownerScope?.auth === firebaseState.auth && !connectionFlowSnapshot().canWrite) return Promise.reject(refused());
                const recovery = nativeRecovery(meta?.ownerScope, meta?.db);
                if (recovery) return recovery.mutate(prop, ref, value, prop === 'update' ? proof : undefined, (meta as RefMeta).path);
                return target[prop](ref, value);
            };
            if (prop === 'signOut' || prop === 'signInWithEmailAndPassword') return (auth: BackendAuth, ...args: [string, string]) => {
                const ownerScope = entryFor(auth.app); if (ownerScope) ownerScope.epoch++;
                return target[prop](auth, ...args);
            };
            if (prop === 'deleteApp') return (app: BackendApp) => {
                const ownerScope = entryFor(app); if (ownerScope) { ownerScope.closed = true; ownerScope.epoch++; }
                for (const row of [...streams]) if (row.ownerScope === ownerScope) stop(row);
                return target.deleteApp(app);
            };
            return target[prop as keyof BackendSdk];
        }
    }) as Sdk;
}
