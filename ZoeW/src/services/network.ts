import { modalIsOpen } from '../core/modals';
import { addPreconnectHint } from '../platform/document-io';
import { firebaseState, lookupState, uiState, ztoState } from '../core/state';
import { CLEANUP_SWEEP_BATCH, resumeInterruptedCleanups, runAutomaticCleanupRules } from '../domain/cleanup';
import { resumePickupIntents } from '../domain/pickup';
import { AUTO_LOOKUP_FAIL_COOLDOWN_MS, AUTO_LOOKUP_TRANSIENT_COOLDOWN_MS } from '../features/auto-lookup';
import { safeLookupReason } from '../features/customer-table-prefetch';
import { getLookupApiConfig } from '../features/lookup-config';
import { updateRecentPhonesList } from './db-listeners';
import { refreshEntryPagePanels } from '../ui/entry-list';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { showToast } from '../ui/toast';
import { elapsedSince } from '../core/elapsed';
import { nativeFunctionRequest } from '../platform/native';
import { refreshNotifyView } from '../features/notifications';
import { refreshOpenParcelWindows } from '../features/parcel-windows';
import { warnUnfinishedRestores } from '../features/restore';
import { probeDatabaseLiveness } from './connection';
import { captureConnectionOperation } from './connection-flow';
import { warnPendingScans } from './scan-pending';
import { resumePendingScanOperations } from './scan-operation';
import { resumePriceOperations } from './price-operation';
import type { BackendConfig, BackendSdk, CaughtFailure } from './backend-types';

type Timer = ReturnType<typeof setTimeout> | null;
type LookupBody = { code?: unknown; reason?: unknown; scriptVersion?: unknown } | null | undefined;
type LookupReply = { res?: { status?: unknown } | null; body?: unknown } | null | undefined;
export type LookupFailure = Error & { lookupCode?: string; lookupReason?: string; noRetry?: boolean };
export type FetchOptions = Omit<RequestInit, 'headers'> & { headers?: Record<string, string>; scope?: 'page' };

export function preconnectToOrigin(rawUrl: string | null | undefined) {
    try {
        if (!rawUrl) return;
        const parsed = new URL(rawUrl);
        if (!/^https?:$/.test(parsed.protocol)) return;
        addPreconnectHint(parsed.origin);
    } catch (e) {}
}

export function preconnectToLookupHost() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url) return;
    preconnectToOrigin(cfg.url);
}

export function preconnectToDatabaseHost(cfg: BackendConfig | null | undefined) {
    try {
        if (!cfg || !cfg.databaseURL) return;
        addPreconnectHint(new URL(cfg.databaseURL).origin);
    } catch (e) {}
}

export function waitForFirebaseSDK(timeoutMs = 15000): Promise<BackendSdk> {
    if (window.firebaseSDK) return Promise.resolve(window.firebaseSDK);
    if (typeof window.loadFirebaseSDK === 'function') {
        try { window.loadFirebaseSDK(); } catch (e) {}
    }
    return new Promise<BackendSdk>((resolve, reject) => {
        const notReadyErr: Error & { code?: string } = new Error('Firebase SDK failed to load (network/CDN issue)');
        notReadyErr.code = 'SDK_UNAVAILABLE';
        let timer: Timer = null;
        const onFailed = () => { firebaseState.firebaseSdkUnavailable = true; };
        const onReady = () => {
            clearTimeout(timer as NonNullable<Timer>);
            window.removeEventListener('firebasesdkfailed', onFailed);
            resolve(window.firebaseSDK as BackendSdk);
        };
        if (window.firebaseSDKFailed) onFailed();
        window.addEventListener('firebasesdkfailed', onFailed, { once: true });
        window.addEventListener('firebasesdkready', onReady, { once: true });
        timer = setTimeout(() => {
            window.removeEventListener('firebasesdkfailed', onFailed);
            window.removeEventListener('firebasesdkready', onReady);
            if (window.firebaseSDK) resolve(window.firebaseSDK);
            else reject(notReadyErr);
        }, timeoutMs);
    });
}

export function debounce<Args extends unknown[]>(fn: (...args: Args) => unknown, ms: number) {
    let timer: Timer = null;
    return function (this: unknown, ...args: Args) {
        clearTimeout(timer as NonNullable<Timer>);
        timer = setTimeout(() => fn.apply(this, args), ms);
    };
}

export const debouncedRenderAfterHistorySync = debounce(() => {
    if (!(typeof ztoState.ztoListSyncInFlight === 'boolean' && ztoState.ztoListSyncInFlight)) {
        runAutomaticCleanupRules(CLEANUP_SWEEP_BATCH);
        resumeInterruptedCleanups();
        resumePickupIntents();
        resumePendingScanOperations();
        resumePriceOperations();
    } else warnPendingScans();
    warnUnfinishedRestores();
    refreshCurrentHistoryView();
    updateRecentPhonesList();
    refreshEntryPagePanels();
    refreshNotifyView();
    refreshOpenParcelWindows();
}, 120);

export const RECONNECT_REMINDER_DELAY_MS = 1000;

export const remindUnfinishedRestoresSoon = debounce(() => warnUnfinishedRestores(), RECONNECT_REMINDER_DELAY_MS);

export function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMsg?: string): Promise<T> {
    const timeoutErr = new Error(timeoutMsg || 'Timed out');
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
        promise.finally(() => clearTimeout(timer)),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(timeoutErr), ms); })
    ]);
}

export const DB_OP_TIMEOUT_MS = 15000;

export function dbOp<T>(promise: Promise<T>, timeoutMsg?: string): Promise<T> {
    const message = timeoutMsg || 'Database operation stalled';
    const guarded = withTimeout(promise, DB_OP_TIMEOUT_MS, message);
    guarded.catch((error: CaughtFailure) => {
        if (error && error.message === message) probeDatabaseLiveness('stall');
    });
    return guarded;
}

export function dbOpStalled(error: unknown) {
    return !!(error && /stalled/i.test(String((error as { message?: unknown }).message || error)));
}

export function armLateCommit<R extends { committed: boolean }>(promise: Promise<R> | null | undefined, onCommitted: (result: R) => unknown,
    onFailed: ((error: CaughtFailure, result: R | null) => unknown) | null | undefined, label?: string) {
    if (!promise || typeof promise.then !== 'function') return false;
    promise.then((result) => {
        if (result && result.committed) return onCommitted(result);
        return onFailed ? onFailed(null, result) : undefined;
    }, (error) => (onFailed ? onFailed(error, null) : undefined)).catch((error) => {
        console.error('Late commit follow-up failed for', label, error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: 'armLateCommit ' + (label || '') });
    });
    return true;
}

export function armLateWrite(promise: Promise<unknown> | null | undefined, onDone: (() => unknown) | null | undefined,
    onFailed: ((error: CaughtFailure) => unknown) | null | undefined, label?: string) {
    if (!promise || typeof promise.then !== 'function') return false;
    promise.then(() => (onDone ? onDone() : undefined), (error) => (onFailed ? onFailed(error) : undefined))
        .catch((error) => {
            console.error('Late write follow-up failed for', label, error);
            if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: 'armLateWrite ' + (label || '') });
        });
    return true;
}

export const LOCK_STALL_RELEASE_MS = DB_OP_TIMEOUT_MS;

export function settleLockWithin<T>(promise: Promise<T> | null | undefined, ms: number, label?: string): Promise<T | undefined> {
    if (!promise || typeof promise.then !== 'function') return Promise.resolve(promise as T | undefined);
    let timer: Timer = null;
    return new Promise((resolve) => {
        timer = setTimeout(() => { timer = null; resolve(undefined); }, ms);
        promise.then((value) => {
            if (timer !== null) { clearTimeout(timer); timer = null; }
            resolve(value);
        }, (error) => {
            if (timer !== null) { clearTimeout(timer); timer = null; }
            if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: 'settleLockWithin ' + (label || '') });
            resolve(undefined);
        });
    });
}

export function notifyIfSlow<T>(promise: Promise<T>, ms: number, message: string, gapMs = 0): Promise<T> {
    if (!promise || typeof promise.then !== 'function') return promise;
    let timer: Timer = setTimeout(() => {
        timer = null;
        if (gapMs > 0) {
            const memo: { shownAt?: Map<string, number> } = notifyIfSlow as { shownAt?: Map<string, number> };
            if (!(memo.shownAt instanceof Map)) memo.shownAt = new Map();
            if (elapsedSince(memo.shownAt.get(message)) < gapMs) return;
            memo.shownAt.set(message, Date.now());
        }
        showToast(message, undefined, true);
    }, ms);
    const stop = () => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
    };
    promise.then(stop, stop);
    return promise;
}

export function viewListModalShowing(itemId: string | null | undefined) {
    return modalIsOpen('viewListModal') && uiState.activeParentItemId === itemId;
}

const PAGE_LEASE: Pick<ReturnType<typeof captureConnectionOperation>, 'current' | 'watch'> = { current: () => true, watch: () => () => {} };

export function fetchWithTimeout<Body = undefined>(url: string, options: FetchOptions | null | undefined, ms: number, timeoutMsg?: string,
    readBody?: (res: Response) => Body | PromiseLike<Body>): Promise<{ res: Response; body: Body }> {
    const opts: FetchOptions = Object.assign({}, options || {});
    const lease = opts.scope === 'page' ? PAGE_LEASE : captureConnectionOperation();
    delete opts.scope;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const sourceSignal = opts.signal || null;
    if (controller) opts.signal = controller.signal;
    const timeoutErr = new Error(timeoutMsg || 'Timed out');
    let settled = false;
    let timer: Timer = null;
    let stopWatching: (() => void) | null = null;
    return new Promise((resolve, reject) => {
        const cleanup = () => {
            if (stopWatching) { stopWatching(); stopWatching = null; }
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            if (sourceSignal && typeof sourceSignal.removeEventListener === 'function') {
                sourceSignal.removeEventListener('abort', abortFromSource);
            }
        };
        const abortFromSource = () => {
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            cleanup();
            const error = new Error('Aborted');
            error.name = 'AbortError';
            reject(error);
        };
        const abortFromScope = () => {
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            cleanup();
            reject(Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', noRetry: true }));
        };
        if (sourceSignal && typeof sourceSignal.addEventListener === 'function') {
            if (sourceSignal.aborted) {
                abortFromSource();
                return;
            }
            sourceSignal.addEventListener('abort', abortFromSource, { once: true });
        }
        stopWatching = lease.watch(abortFromScope);
        if (settled) return;
        timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            if (controller) { try { controller.abort(); } catch (e) {} }
            cleanup();
            reject(timeoutErr);
        }, ms);
        let pending;
        try {
            const request = nativeFunctionRequest(url, opts, fetchWithTimeout);
            pending = fetch(request.url, request.options);
        } catch (err) {
            settled = true;
            cleanup();
            reject(err);
            return;
        }
        pending.then((res) => {
            if (settled) return null;
            if (!lease.current()) { abortFromScope(); return null; }
            if (!readBody) return { res: res, body: undefined as Body };
            return Promise.resolve(readBody(res)).then((body) => ({ res: res, body: body }));
        }, (err) => {
            if (settled) return null;
            settled = true;
            cleanup();
            reject(err);
            return null;
        }).then((out) => {
            if (settled || !out) return;
            if (!lease.current()) { abortFromScope(); return; }
            settled = true;
            cleanup();
            resolve(out);
        }, (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
        });
    });
}

export function fetchFailureText(error: unknown) {
    if (error && (error as { name?: unknown }).name === 'TypeError') return 'ភ្ជាប់មិនបាន — សូមពិនិត្យអ៊ីនធឺណិត ហើយសាកម្តងទៀត (បើអ៊ីនធឺណិតល្អ សូមពិនិត្យ URL)';
    return String((error && (error as { message?: unknown }).message) || error || '');
}

export function retryAsync<T>(fn: () => Promise<T>, attempts: number, delayMs: number, lease: { current(): boolean } | null = null) {
    const run = (remaining: number, delay: number): Promise<T> => {
        if (lease && !lease.current()) return Promise.reject(Object.assign(new Error('Connection session changed'), { code: 'CONNECTION_SCOPE_CHANGED', noRetry: true }));
        return fn().catch((err: CaughtFailure) => {
            if (remaining <= 1 || (err && err.noRetry)) throw err;
            return new Promise((resolve) => setTimeout(resolve, delay)).then(() => run(remaining - 1, delay * 2));
        });
    };
    return run(attempts, delayMs);
}

export function lookupResponseError(status: number, body: LookupBody, retryable?: boolean) {
    const error: LookupFailure = new Error('HTTP ' + status);
    error.lookupCode = body && body.code ? String(body.code) : '';
    error.lookupReason = safeLookupReason(body && body.reason);
    if (!retryable) error.noRetry = true;
    return error;
}

export function markLookupTimeoutNoRetry(error: CaughtFailure): never {
    if (error && error.message === 'Auto lookup timed out') error.noRetry = true;
    throw error;
}

export function lookupFailureCooldownMs(kind: string) {
    return kind === 'transient' ? AUTO_LOOKUP_TRANSIENT_COOLDOWN_MS : AUTO_LOOKUP_FAIL_COOLDOWN_MS;
}

export function lookupFailureIsDefinitive(error: unknown) {
    const code = String(error && (error as LookupFailure).lookupCode || '');
    if (code === 'ZTO_AUTH_EXPIRED' || code === 'ZTO_AUTH_NOT_CONFIGURED'
        || code === 'ZTO_CONFIG_INVALID' || code === 'ZTO_PROXY_NOT_CONFIGURED' || code === 'ZTO_BARCODE_INVALID') return true;
    return /^HTTP (401|403)$/.test((error as LookupFailure | null | undefined) && (error as LookupFailure).message || '');
}

export function noteSheetScriptVersion(body: LookupBody) {
    const raw = body && body.scriptVersion;
    const seen = typeof raw === 'number' ? raw : parseInt(String(raw === undefined ? '' : raw), 10);
    if (!Number.isFinite(seen) || seen < 0) return;
    lookupState.sheetScriptVersionSeen = seen;
}

export function retryTransientLookupResponse<Reply extends LookupReply>(out: Reply): Reply {
    noteSheetScriptVersion(out && out.body as LookupBody);
    const status = Number(out && out.res && out.res.status);
    const code = String(out && out.body && (out.body as NonNullable<LookupBody>).code || '');
    if (code === 'ZTO_AUTH_NOT_CONFIGURED' || code === 'ZTO_CONFIG_INVALID'
        || code === 'ZTO_PROXY_NOT_CONFIGURED') return out;
    if (code === 'ZTO_TIMEOUT') {
        throw lookupResponseError(status, out && out.body as LookupBody, false);
    }
    if (status === 408 || status === 425 || status === 429 || (status >= 500 && status <= 599)) {
        throw lookupResponseError(status, out && out.body as LookupBody, true);
    }
    return out;
}

export function linkIsFrugal() {
    const link = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!link) return false;
    if (link.saveData === true) return true;
    const type = String(link.effectiveType || '');
    return type === 'slow-2g' || type === '2g';
}
