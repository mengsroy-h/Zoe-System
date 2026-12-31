import { firebaseState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { fetchWithTimeout, withTimeout } from './network';
import { txDisconnectResolving, txMutationSources } from './tx-disconnect';
import { withFirebaseAuthOwnership } from './firebase-auth-owner';
import { captureConnectionOperation, withConnectionOwnership } from './connection-flow';
import { dailyScopeLoaded } from './daily-window';
import { assertPickupResetApplied, pickupResetBoundReceipt, pickupResetCasOf, pickupResetReceiptMatches } from '../domain/pickup-reset-proof';
import type { PickupDayView, PickupResetAppliedReceipt } from '../domain/statistics';
import type { BackendPickupResetRequest, BackendPickupResetResult, BackendReference, BackendResetOwner, BackendSdk, BackendSnapshot, BackendTransactionResult, BackendUpdater, CaughtFailure } from './backend-types';
import { quietFailure } from '../core/quiet';
import { failureOf, fieldsOf, must } from '../core/check';

type TxOutcome = 'applied' | 'not-applied' | 'unknown';
type TxResolution = { outcome: TxOutcome; server: unknown; committed?: unknown };
type TxResolving = { error: CaughtFailure; released: Promise<void> };
type PickupResetRead = { outcome: TxOutcome; pickupReset: PickupResetAppliedReceipt | null; atBasis: boolean };
type TxOptions = { applyLocally?: boolean };
type TxReference = { readonly key?: string | null; readonly parent?: unknown; toString(): string };

export { txDisconnectResolving };

export const TX_OUTCOME_READ_TIMEOUT_MS = 8000;

export const TX_ROOT_READ_TIMEOUT_MS = 60000;

export const TX_OUTCOME_RETRY_GAP_MS = 2000;

export const TX_OUTCOME_MAX_GAP_MS = 30000;

export const TX_OUTCOME_MAX_REFUSALS = 30;

export const TX_OUTCOME_GATE_RELEASE_FAILS = 3;

export const txResolvingPaths = new Map<string, Set<TxResolving>>();

export const txOutcomeUnknownReported = new Set<string>();

export function transactionDisconnectPending(promise: object | null | undefined): CaughtFailure {
    if (!promise || typeof promise !== 'object') return null;
    const direct = txDisconnectResolving.get(promise);
    if (direct) return direct;
    const source = txMutationSources.get(promise);
    return source && source.promise && source.promise !== promise ? transactionDisconnectPending(source.promise) : null;
}

export function transactionOutcomeUnknown(error: CaughtFailure) {
    if (!error) return false;
    return /^(?:Error:\s*)?disconnect$/i.test(String(error.message || error).trim());
}

export function txCloneJson<T>(value: T): T | undefined {
    if (value === undefined) return undefined;
    try {
        return JSON.parse(JSON.stringify(value));
    } catch (e) {
        return undefined;
    }
}

export function txCanonical(value: unknown, depth?: number): unknown {
    const level = depth || 0;
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'object') return value;
    if (level > 64) return null;
    const keys = Array.isArray(value) ? value.map((_, i) => String(i)) : Object.keys(value);
    const fields = fieldsOf(value), out: Record<string, unknown> = {};
    keys.sort().forEach((key) => {
        const next = txCanonical(fields[key], level + 1);
        if (next !== null) out[key] = next;
    });
    return Object.keys(out).length ? out : null;
}

export function txSameValue(a: unknown, b: unknown) {
    return JSON.stringify(txCanonical(a)) === JSON.stringify(txCanonical(b));
}

export function txRestUrl(ref: { toString(): string } | null | undefined) {
    let raw = '';
    try {
        raw = ref && typeof ref.toString === 'function' ? String(ref.toString()) : '';
    } catch (e) {
        return '';
    }
    if (!/^https?:\/\//i.test(raw)) return '';
    const cfg = firebaseState.firebaseConfig;
    let loc;
    let base;
    let namespace;
    try {
        loc = new URL(raw);
        const configured = String((cfg && cfg.databaseURL) || '');
        base = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(configured) ? configured : 'https://' + configured);
        const queryAt = configured.indexOf('?');
        if (queryAt >= 0) for (const segment of configured.slice(queryAt + 1).split('&')) {
            const pair = segment.split('='), [name = '', value = ''] = pair;
            if (pair.length === 2 && decodeURIComponent(name) === 'ns') namespace = decodeURIComponent(value);
        }
    } catch (e) {
        return '';
    }
    if (loc.host !== base.host) return '';
    const local = /^(?:127\.0\.0\.1|localhost)$/i.test(loc.hostname);
    if (loc.protocol !== 'https:' && !(local && loc.protocol === 'http:')) return '';
    if (!local && !/\.(?:firebaseio\.com|firebasedatabase\.app)$/i.test(loc.hostname)) return '';
    const url = new URL(loc.origin + loc.pathname.replace(/\/+$/, '') + '.json');
    if (namespace !== undefined) url.searchParams.set('ns', namespace);
    return url.toString();
}

export async function txReadServerValue(restUrl: string, budgetMs = TX_OUTCOME_READ_TIMEOUT_MS, isCurrent = () => true, signal?: AbortSignal) {
    const startedAt = Date.now();
    const user = firebaseState.auth && firebaseState.auth.currentUser;
    if (!restUrl || !user || typeof user.getIdToken !== 'function' || !isCurrent()) throw new Error('Transaction outcome read unavailable');
    const token = await withTimeout(user.getIdToken(), budgetMs, 'Transaction outcome token timed out');
    const remaining = budgetMs - elapsedSince(startedAt);
    if (!token || !firebaseState.auth || firebaseState.auth.currentUser !== user || !isCurrent()) throw new Error('Transaction outcome read unavailable');
    if (remaining <= 0) throw new Error('Transaction outcome read timed out');
    const url = new URL(restUrl);
    url.searchParams.set('auth', String(token));
    const out = await fetchWithTimeout(url.toString(), { cache: 'no-store', credentials: 'omit', signal: signal ?? null },
        remaining, 'Transaction outcome read timed out',
        (res) => (res && res.ok ? res.json() : Promise.reject(new Error('HTTP ' + (res ? res.status : 0)))));
    return out.body === undefined ? null : out.body;
}

export function txDelay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export function txReadWasRefused(error: unknown) {
    const text = String((error && failureOf(error).message) || error || '');
    if (/^Transaction outcome read unavailable$/.test(text)) return true;
    const m = /^HTTP (\d{3})$/.exec(text);
    return !!m && Number(m[1]) < 500;
}

export async function txResolveOutcome(restUrl: string, sentValue: unknown, priorValue: unknown, onStuck?: () => void,
    witness?: BackendUpdater['txOutcomeWitness'] | null): Promise<TxResolution> {
    const capturedAuthGeneration = firebaseState.authGeneration;
    const capturedDb = firebaseState.db;
    const current = () => firebaseState.authGeneration === capturedAuthGeneration && firebaseState.db === capturedDb;
    let refusals = 0;
    let onlineFailures = 0;
    let gap = TX_OUTCOME_RETRY_GAP_MS;
    for (let attempt = 0; current(); attempt++) {
        if (attempt) {
            await txDelay(gap);
            if (!current()) break;
        }
        if (navigator.onLine === false) {
            gap = TX_OUTCOME_RETRY_GAP_MS;
            continue;
        }
        let server: unknown;
        try {
            server = await txReadServerValue(restUrl, TX_OUTCOME_READ_TIMEOUT_MS);
        } catch (e) {
            gap = Math.min(gap * 2, TX_OUTCOME_MAX_GAP_MS);
            if (++onlineFailures === TX_OUTCOME_GATE_RELEASE_FAILS && typeof onStuck === 'function') onStuck();
            if (txReadWasRefused(e) && ++refusals >= TX_OUTCOME_MAX_REFUSALS) break;
            continue;
        }
        if (!current()) break;
        let witnessed = null;
        try {
            witnessed = typeof witness === 'function' ? witness(server, priorValue) : null;
        } catch (e) {
            witnessed = null;
        }
        if (witnessed === 'unknown') return { outcome: 'unknown', server };
        if (txSameValue(server, sentValue)) return { outcome: 'applied', server };
        if (txSameValue(server, priorValue)) return { outcome: 'not-applied', server };
        if (witnessed === 'applied') return { outcome: 'applied', server, committed: sentValue };
        if (witnessed === 'not-applied') return { outcome: 'not-applied', server };
        return { outcome: 'unknown', server };
    }
    return { outcome: 'unknown', server: undefined };
}

export function txPathKey(restUrl: string) {
    if (!restUrl) return '';
    try {
        const url = new URL(restUrl);
        return url.origin + url.pathname.replace(/\.json$/, '') + '|' + (url.searchParams.get('ns') || '');
    } catch (e) {
        return '';
    }
}

export function txResolvingBlockers(key: string): TxResolving[] {
    if (!key) return [];
    const [path = '', ns] = key.split('|');
    const out: TxResolving[] = [];
    txResolvingPaths.forEach((entry, other) => {
        const [otherPath = '', otherNs] = other.split('|');
        if (ns !== otherNs) return;
        if (otherPath === path || otherPath.startsWith(path + '/') || path.startsWith(otherPath + '/')) entry.forEach((e) => out.push(e));
    });
    return out;
}

export function txSnapshotOf<T>(ref: TxReference | null | undefined, value: T) {
    const frozen = txCloneJson(value === undefined ? null : value);
    return {
        key: ref && typeof ref.key === 'string' ? ref.key : null,
        ref,
        val: () => txCloneJson(frozen === undefined ? null : frozen),
        exists: () => frozen !== null && frozen !== undefined
    };
}

export function reportTxOutcomeUnknown(restUrl: string, context = 'runTransactionResolved') {
    let path = String(restUrl || '');
    let origin = '';
    try {
        const url = new URL(restUrl);
        path = url.pathname;
        origin = url.origin;
    } catch (e) { quietFailure('tx-outcome', e); }
    noteTxOutcomeUnknown(origin, path, context);
}

export function noteTxOutcomeUnknown(scope: string | null | undefined, path: string, context: string) {
    const key = String(scope || '') + '|' + path + '#' + Math.floor(Date.now() / 600000);
    if (txOutcomeUnknownReported.has(key)) return;
    if (txOutcomeUnknownReported.size >= 200) txOutcomeUnknownReported.clear();
    txOutcomeUnknownReported.add(key);
    if (window.ZoeErrors) ZoeErrors.capture(new Error('Transaction outcome unknown after disconnect'), { zone: 'money', context, path });
}

export function txTrackResolving(key: string, error: CaughtFailure) {
    if (!key) return () => {};
    let open: (() => void) | undefined;
    const entry: TxResolving = { error, released: new Promise<void>((resolve) => { open = resolve; }) };
    let entries = txResolvingPaths.get(key);
    if (!entries) {
        entries = new Set();
        txResolvingPaths.set(key, entries);
    }
    entries.add(entry);
    return () => {
        must(open, 'open')();
        const live = txResolvingPaths.get(key);
        if (!live) return;
        live.delete(entry);
        if (!live.size) txResolvingPaths.delete(key);
    };
}

const TX_DAILY_WINDOW_ROOTS = new Set(['zoew_daily_revenue_cod_dod', 'zoew_daily_pickup_cod_dod']);

export function txDailyDayOf(ref: unknown) {
    const keys: string[] = [];
    let node = ref as { key?: unknown; parent?: unknown } | null | undefined;
    for (let i = 0; node && typeof node === 'object' && i < 64; i++) {
        const key = node.key;
        if (key === null || key === undefined) break;
        keys.unshift(String(key));
        node = node.parent as typeof node;
    }
    const [root = '', day = ''] = keys;
    if (keys.length < 2 || !TX_DAILY_WINDOW_ROOTS.has(root)) return '';
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}

function txHoldDailyDay(sdk: BackendSdk, ref: BackendReference, day = txDailyDayOf(ref)) {
    return !day || dailyScopeLoaded(day) ? null : txHoldServerValue(sdk, ref);
}

export function txHoldServerValue(sdk: BackendSdk, ref: BackendReference): Promise<() => void> | null {
    if (!sdk || typeof sdk.onValue !== 'function') return null;
    const owner = captureConnectionOperation();
    return new Promise<() => void>((resolve, reject) => {
        let off: (() => void) | null = null;
        let released = false;
        let settled = false;
        let unwatch = () => {};
        const release = () => {
            released = true;
            if (typeof off !== 'function') return;
            const stop = off;
            off = null;
            try { stop(); } catch (e) { quietFailure('tx-outcome', e); }
        };
        const finish = (error?: unknown) => {
            if (settled) return;
            settled = true;
            unwatch();
            if (error) {
                release();
                reject(error);
            } else resolve(release);
        };
        try {
            off = sdk.onValue(ref, () => finish(), (error) => finish(error || new Error('Server value read failed')));
        } catch (e) {
            finish(e || new Error('Server value read failed'));
        }
        if (released) release();
        if (!settled) {
            const stop = owner.watch(() => finish(Object.assign(new Error('Connection session changed'),
                { code: 'CONNECTION_SCOPE_CHANGED', noRetry: true, txOutcome: 'not-applied' })));
            if (settled) stop(); else unwatch = stop;
        }
    });
}

export function runTransactionResolved(sdk: BackendSdk, ref: BackendReference, updater: BackendUpdater, options?: TxOptions): Promise<BackendTransactionResult> {
    const hold = txHoldDailyDay(sdk, ref);
    if (!hold) return runTransactionLoaded(sdk, ref, updater, options);
    const source: { promise: Promise<unknown> | null } = { promise: null };
    const held = hold.then((release) => {
        let run: Promise<BackendTransactionResult>;
        try {
            run = runTransactionLoaded(sdk, ref, updater, options);
        } catch (e) {
            release();
            throw e;
        }
        source.promise = run;
        Promise.resolve(run).then(release, release);
        return run;
    });
    txMutationSources.set(held, source);
    return held;
}

function runTransactionLoaded(sdk: BackendSdk, ref: BackendReference, updater: BackendUpdater, options?: TxOptions): Promise<BackendTransactionResult> {
    const pathKey = txPathKey(txRestUrl(ref));
    const blockers = txResolvingBlockers(pathKey);
    const [blocker] = blockers;
    if (blocker) {
        const waited: Promise<BackendTransactionResult> = Promise.all(blockers.map((b) => b.released)).then(() => runTransactionResolved(sdk, ref, updater, options));
        txDisconnectResolving.set(waited, blocker.error);
        waited.then(() => txDisconnectResolving.delete(waited), () => txDisconnectResolving.delete(waited));
        return waited;
    }
    let ran = false;
    let sent: unknown;
    let prior: unknown;
    const witness = updater && typeof updater.txOutcomeWitness === 'function' ? updater.txOutcomeWitness : null;
    let thrown: unknown = null;
    const tracked: BackendUpdater = (current) => {
        thrown = null;
        const before = txCloneJson(current);
        let result: unknown;
        try {
            result = updater(current);
        } catch (error) {
            thrown = error || new Error('Transaction updater failed');
            result = undefined;
        }
        ran = true;
        prior = before === undefined ? null : before;
        sent = result === undefined ? undefined : txCloneJson(result);
        return result;
    };
    if (updater && updater.connectionIntent) tracked.connectionIntent = updater.connectionIntent;
    let started: Promise<BackendTransactionResult>;
    try {
        started = options === undefined ? sdk.runTransaction(ref, tracked) : sdk.runTransaction(ref, tracked, options);
    } catch (e) {
        return Promise.reject(e);
    }
    const settled = Promise.resolve(started).then((result) => {
        if (thrown) throw thrown;
        return result;
    });
    if (updater && updater.txAdvisory === true) {
        return settled.catch((error: CaughtFailure) => {
            if (error && typeof error === 'object' && !/permission[_ ]denied/i.test(String(error.code || error.message))) {
                try { error.txOutcome = 'not-applied'; } catch (e) { quietFailure('tx-outcome', e); }
            }
            throw error;
        });
    }
    const outcome: Promise<BackendTransactionResult> = settled.catch((error: CaughtFailure): Promise<BackendTransactionResult> => {
        if (!transactionOutcomeUnknown(error) || !ran || sent === undefined) throw error;
        const restUrl = txRestUrl(ref);
        if (!restUrl) throw error;
        const sentValue = sent;
        const priorValue = prior;
        txDisconnectResolving.set(outcome, error);
        const releaseGate = txTrackResolving(pathKey, error);
        const resolving = txResolveOutcome(restUrl, sentValue, priorValue, releaseGate, witness);
        resolving.then(releaseGate, releaseGate);
        return resolving.then((resolved) => {
            txDisconnectResolving.delete(outcome);
            if (resolved.outcome === 'applied') {
                const committed = 'committed' in resolved ? resolved.committed : resolved.server;
                return { committed: true, snapshot: txSnapshotOf(ref, committed) as BackendSnapshot, txOutcome: 'applied' };
            }
            try { (error as NonNullable<CaughtFailure>).txOutcome = resolved.outcome; } catch (e) { quietFailure('tx-outcome', e); }
            if (resolved.outcome === 'unknown' && resolved.server === undefined) {
                try { (error as NonNullable<CaughtFailure>).txServerUnread = true; } catch (e) { quietFailure('tx-outcome', e); }
            }
            if (resolved.outcome === 'unknown') reportTxOutcomeUnknown(restUrl);
            throw error;
        }, (resolveErr) => {
            txDisconnectResolving.delete(outcome);
            throw resolveErr;
        });
    });
    return outcome;
}

export function withTransactionOutcomeResolution<Sdk extends BackendSdk | null | undefined>(sdk: Sdk): Sdk {
    if (!sdk || typeof sdk !== 'object' || typeof Proxy !== 'function') return sdk;
    if (typeof sdk.beforeAuthStateChanged === 'function') sdk = withFirebaseAuthOwnership(sdk);
    if (sdk.__txOutcomeResolved) return sdk;
    const resolved = new Proxy(sdk as BackendSdk, {
        get(target, prop) {
            if (prop === '__txOutcomeResolved') return true;
            if (prop === 'executePickupReset') return (ref: BackendReference, request: BackendPickupResetRequest, current: () => boolean, owner: BackendResetOwner) => executeNativePickupReset(target, ref, request, current, owner);
            if (prop === 'pickupResetStatus') return (ref: BackendReference, request: BackendPickupResetRequest, current: () => boolean, owner: BackendResetOwner) => nativePickupResetStatus(ref, request, current, owner);
            if (prop === 'runTransaction') {
                if (typeof target.runTransaction !== 'function') return target.runTransaction;
                return (ref: BackendReference, updater: BackendUpdater, options?: TxOptions) => runTransactionResolved(target, ref, updater, options);
            }
            return target[prop as keyof BackendSdk];
        }
    });
    return withConnectionOwnership(resolved) as Sdk;
}

const resetUnsent = () => Object.assign(new Error('Pickup reset request is unavailable'), { code: 'pickup_reset_invalid', txOutcome: 'not-applied', noRetry: true });
const resetUnknown = (cause?: unknown) => Object.assign(new Error('Pickup reset outcome needs verification'), { code: 'pickup_reset_pending', txOutcome: 'unknown', noRetry: true, cause });
const resetRefused = (cause?: unknown) => Object.assign(new Error('Pickup reset was refused'), { code: 'pickup_reset_refused', txOutcome: 'not-applied', noRetry: true, cause });

async function nativePickupResetBinding(request: BackendPickupResetRequest, current: () => boolean, owner: BackendResetOwner | null | undefined) {
    let original: BackendPickupResetRequest;
    try { original = JSON.parse(JSON.stringify(request)); } catch (error) { throw resetUnsent(); }
    if (typeof current !== 'function' || !current() || !owner?.tenant || !owner?.actorUid
        || original?.tenant !== owner.tenant || original?.actorUid !== owner.actorUid) throw resetUnsent();
    if (typeof owner.tokenRealm !== 'function' || await owner.tokenRealm() !== owner.tenant || !current()) throw resetUnsent();
    const receipt = await pickupResetBoundReceipt(original.tenant, original.actorUid, original.context, original.attemptId, original.casText, 'native-day');
    const cas = pickupResetCasOf(original.casText);
    if (!receipt || !cas || !current()) throw resetUnsent();
    return { original, receipt, cas };
}

async function nativePickupResetRead(ref: BackendReference, request: BackendPickupResetRequest, current: () => boolean, owner: BackendResetOwner | null | undefined): Promise<PickupResetRead> {
    try {
        const bound = await nativePickupResetBinding(request, current, owner);
        const url = txRestUrl(ref);
        if (!url || new URL(url).pathname !== '/zoew_daily_pickup_cod_dod/' + bound.cas.day + '.json') return { outcome: 'unknown', pickupReset: null, atBasis: false };
        const value = await txReadServerValue(url, TX_OUTCOME_READ_TIMEOUT_MS, current) as PickupDayView | null | undefined;
        if (!current()) return { outcome: 'unknown', pickupReset: null, atBasis: false };
        const receipt = assertPickupResetApplied(value);
        if (receipt && pickupResetReceiptMatches(receipt, bound.receipt)) return { outcome: 'applied', pickupReset: receipt, atBasis: false };
        const legacy = value === null || value === undefined || value.pickupRevision === undefined && value.pickupResetEpoch === undefined;
        const epoch = legacy ? 0 : value.pickupResetEpoch;
        return { outcome: 'unknown', pickupReset: null, atBasis: Number.isSafeInteger(epoch) && epoch === bound.cas.beforeEpoch };
    } catch (error) { return { outcome: 'unknown', pickupReset: null, atBasis: false }; }
}

export async function nativePickupResetStatus(ref: BackendReference, request: BackendPickupResetRequest, current: () => boolean, owner: BackendResetOwner | null | undefined) {
    const status = await nativePickupResetRead(ref, request, current, owner);
    return { outcome: status.outcome, pickupReset: status.pickupReset };
}

export async function executeNativePickupReset(sdk: BackendSdk, ref: BackendReference, request: BackendPickupResetRequest, current: () => boolean,
    owner: BackendResetOwner | null | undefined): Promise<BackendPickupResetResult> {
    const bound = await nativePickupResetBinding(request, current, owner);
    const url = txRestUrl(ref);
    if (!url || new URL(url).pathname !== '/zoew_daily_pickup_cod_dod/' + bound.cas.day + '.json') throw resetUnsent();
    const hold = txHoldDailyDay(sdk, ref, bound.cas.day);
    const release = hold ? await hold.catch((error) => { throw resetRefused(error); }) : null;
    let result: BackendTransactionResult;
    let proposed = false;
    try {
        result = await sdk.runTransaction(ref, (value) => {
            if (!current() || !txSameValue(value, bound.cas.operation.x)) return;
            proposed = true;
            return { ...bound.cas.operation.v, pickupResetApplied: bound.receipt };
        }, { applyLocally: false });
    } catch (error) {
        if (release) release();
        const status = await nativePickupResetRead(ref, bound.original, current, owner);
        if (status.outcome === 'applied') return { committed: true, pickupReset: status.pickupReset, txOutcome: 'applied' };
        const lostReply = failureOf(error).txOutcome === 'unknown' || /^(?:disconnect|DISCONNECT)$/.test(String(failureOf(error).code || failureOf(error).message || ''));
        throw status.atBasis && !lostReply ? resetRefused(error) : resetUnknown(error);
    }
    if (release) release();
    if (result?.committed === false) {
        if (!proposed) return current() ? result : { committed: false };
        const status = await nativePickupResetRead(ref, bound.original, current, owner);
        if (status.outcome === 'applied') return { committed: true, pickupReset: status.pickupReset, txOutcome: 'applied' };
        if (!status.atBasis) throw resetUnknown();
        return current() ? { committed: false, snapshot: result.snapshot } : { committed: false };
    }
    const value = result?.snapshot?.val() as PickupDayView | null | undefined;
    if (result?.committed !== true || !value || !pickupResetReceiptMatches(assertPickupResetApplied(value), bound.receipt)
        || value.pickupRevision !== bound.cas.afterRevision || value.pickupResetEpoch !== bound.cas.afterEpoch
        || value.packagesPickedUp !== 0) throw resetUnknown();
    if (!current() && typeof owner?.sessionCurrent === 'function' && owner.sessionCurrent()) throw resetUnknown();
    return current() ? { ...result, pickupReset: bound.receipt, txOutcome: 'applied' }
        : { committed: true, pickupReset: bound.receipt, txOutcome: 'applied' };
}
