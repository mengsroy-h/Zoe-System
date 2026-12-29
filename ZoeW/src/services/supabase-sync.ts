import { SB_PULL_MAX_RESTARTS } from './supabase-limits';
import { SbNetworkError, SbRpcError } from './supabase-rtdb-nodes';
import { docsCacheRecordIsValid } from './supabase-docs-cache';
import { createPullApply } from './supabase-pull-apply';
import { createSyncTimers } from './supabase-sync-timers';
import type { ApplyPull, PullReply } from './supabase-pull-apply';
import type { CachedDocs } from './supabase-docs-cache';
import type { createDocsCacheLink } from './supabase-docs-cache-link';
import type { DocView } from './supabase-doc-view';
import type { LiveState } from './supabase-live';
import type { SupabaseHooks, SupabaseReplyDoc, SupabaseRpc, SupabaseTransport } from './supabase-types';

type SyncWaiter = { resolve: () => void; reject: (error: unknown) => void };
export type AppliedReply = { docs?: SupabaseReplyDoc[]; replayed?: unknown; seq?: unknown; startSeq?: unknown };

export type SyncTools = Pick<DocView, 'server' | 'answeredSeqs' | 'clearServerView' | 'putDocIn' | 'putDoc' | 'putAnsweredDoc' | 'notify' | 'setConnected' | 'cancelListenersWith'>
    & Pick<ReturnType<typeof createDocsCacheLink>, 'claimDocsCacheLoad' | 'retryDocsCache' | 'expectCacheTenant' | 'loadCacheWithin' | 'scheduleCacheSave' | 'cacheScope' | 'cacheTenant'>
    & { rpc: SupabaseRpc; recoverPendingWrites: () => Promise<unknown> | unknown; wakeWaiters: () => void; realtimeHealthy: () => boolean; flushDeferredSync: () => void };
export type SyncTimes = { rpcTimeoutMs: number; retrySteps: readonly number[]; pollFallbackMs: number; pullPage: number };

export function createSync(live: LiveState, transport: SupabaseTransport, hooks: SupabaseHooks, times: SyncTimes, tools: SyncTools) {
    const { rpcTimeoutMs, retrySteps, pollFallbackMs, pullPage } = times;
    const { server, answeredSeqs, clearServerView, putDocIn, putDoc, putAnsweredDoc, notify, setConnected, cancelListenersWith, claimDocsCacheLoad, retryDocsCache,
        expectCacheTenant, loadCacheWithin, scheduleCacheSave, cacheScope, cacheTenant, rpc, recoverPendingWrites, wakeWaiters, realtimeHealthy, flushDeferredSync } = tools;

    const { scheduleRetry, schedulePoll } = createSyncTimers(live, { retrySteps, pollFallbackMs, realtimeHealthy, requestSync });
    const pull = createPullApply(live, { server, answeredSeqs, clearServerView, putDocIn, putDoc, expectCacheTenant });
    const seedFromCache = pull.seedFromCache;
    const applyPull: ApplyPull = pull.applyPull;

    const syncWaiters: SyncWaiter[] = [];

    let activeSyncBatch: SyncWaiter[] = [];

    const settleSyncBatch = (batch: SyncWaiter[], error?: unknown) => {
        for (const waiter of batch) {
            if (error) waiter.reject(error);
            else waiter.resolve();
        }
    };

    const rejectAllSyncWaiters = (error: unknown) => {
        settleSyncBatch(activeSyncBatch.splice(0), error);
        settleSyncBatch(syncWaiters.splice(0), error);
    };

    const runSync = async () => {
        live.syncing = true;
        try {
            while (live.wantSync && !live.closed) {
                live.wantSync = false;
                activeSyncBatch = syncWaiters.splice(0);
                const epoch = live.sessionEpoch;
                const syncScope = live.authScope;
                const syncTopic = live.tenantTopic;
                const syncAuthed = live.authed;
                const syncIsCurrent = () => epoch === live.sessionEpoch && syncScope === live.authScope && syncTopic === live.tenantTopic && syncAuthed === live.authed;
                if (!live.online || (navigator.onLine as boolean) === false) { settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('offline', true)); setConnected(false); break; }
                if (!live.authed) {
                    settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('unauthenticated', true));
                    try {
                        await transport.ping(rpcTimeoutMs);
                        if (live.closed) return;
                        if (!syncIsCurrent()) { retryDocsCache(); live.wantSync = true; continue; }
                        live.retryAttempt = 0;
                        setConnected(true);
                    } catch (e) {
                        if (live.closed) return;
                        if (!syncIsCurrent()) { live.wantSync = true; continue; }
                        setConnected(false);
                        scheduleRetry();
                        break;
                    }
                    continue;
                }
                if (claimDocsCacheLoad()) {
                    if (live.cursor === 0 && server.size === 0) {
                        const scope = cacheScope();
                        const rec = await loadCacheWithin(scope as string);
                        if (live.closed) return;
                        if (!syncIsCurrent()) { retryDocsCache(); settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('stale-sync', true)); live.wantSync = true; continue; }
                        if (scope === cacheScope() && live.authed && live.cursor === 0 && server.size === 0 && docsCacheRecordIsValid(rec as Partial<CachedDocs> | null, scope)) seedFromCache(rec as CachedDocs);
                    }
                }
                try {
                    let restarts = 0;
                    let staleSession = false;
                    let pullComplete = false;
                    for (let page = 0; page < 1000; page++) {
                        const args: { p_since: number; p_limit: number; p_full_head?: number } = { p_since: live.cursor, p_limit: pullPage };
                        if (live.cursor > 0 && live.pullFullHead !== null) args.p_full_head = live.pullFullHead;
                        let res: PullReply | null | undefined;
                        try { res = await rpc(live.deltaPull ? 'zoe_pull_delta' : 'zoe_pull', args); }
                        catch (e) {
                            if (!live.deltaPull || !(e instanceof SbRpcError) || e.code !== 'PGRST202') throw e;
                            live.deltaPull = false;
                            res = await rpc('zoe_pull', args);
                        }
                        if (live.closed) return;
                        if (!syncIsCurrent()) { staleSession = true; break; }
                        if (cacheTenant() !== null) {
                            const sameShop = !!res && typeof res.tenant === 'string' && res.tenant === cacheTenant();
                            expectCacheTenant(null);
                            if (!sameShop || (res as PullReply).reset) clearServerView();
                            if (!sameShop) {
                                live.cursor = 0;
                                live.pullFullHead = null;
                                page = -1;
                                continue;
                            }
                        }
                        if (live.serverTenant !== null && res && typeof res.tenant === 'string' && res.tenant && res.tenant !== live.serverTenant) {
                            if (++restarts > SB_PULL_MAX_RESTARTS) throw new SbRpcError('pull keeps restarting', 'pull_restart', 0, '');
                            clearServerView();
                            live.pullStage = null;
                            live.pullStageAbove = 0;
                            live.pullStageFrom = 0;
                            live.serverTenant = null;
                            live.cursor = 0;
                            live.pullFullHead = null;
                            page = -1;
                            continue;
                        }
                        if (res && res.reset && page > 0 && ++restarts > SB_PULL_MAX_RESTARTS) {
                            throw new SbRpcError('pull keeps restarting', 'pull_restart', 0, '');
                        }
                        applyPull(res);
                        live.cursor = res.seq;
                        if (typeof res.tenant === 'string' && res.tenant) live.serverTenant = res.tenant;
                        if (res.reset) live.pullFullHead = res.more && typeof res.head === 'number' && Number.isFinite(res.head) ? res.head : null;
                        if (!res.more) {
                            live.pullFullHead = null;
                            pullComplete = true;
                            answeredSeqs.clear();
                            break;
                        }
                    }
                    if (staleSession) { settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('stale-sync', true)); live.wantSync = true; continue; }
                    if (!pullComplete) throw new SbRpcError('pull incomplete', 'pull_incomplete', 0, '');
                    settleSyncBatch(activeSyncBatch.splice(0));
                    await recoverPendingWrites();
                    if (!syncIsCurrent()) { live.wantSync = true; continue; }
                    live.forbidden = null;
                    live.retryAttempt = 0;
                    if (live.retryTimer) { clearTimeout(live.retryTimer); live.retryTimer = null; }
                    setConnected(true);
                    live.ready = true;
                    wakeWaiters();
                    notify();
                    hooks.onSynced();
                    schedulePoll();
                    scheduleCacheSave();
                } catch (e) {
                    if (live.closed) return;
                    if (!syncIsCurrent()) { settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError('stale-sync', true)); live.wantSync = true; continue; }
                    if (e instanceof SbRpcError && e.code === 'bad_delta') {
                        live.cursor = 0; live.pullFullHead = null; live.pullStage = null;
                    }
                    if (e instanceof SbRpcError && (e.code === '42501' || e.status === 401 || e.status === 403)) {
                        settleSyncBatch(activeSyncBatch.splice(0), e);
                        live.forbidden = e;
                        setConnected(true);
                        cancelListenersWith(e);
                        hooks.onForbidden(e);
                        break;
                    }
                    settleSyncBatch(activeSyncBatch.splice(0), new SbNetworkError((e as Error)?.message || 'sync-failed', true));
                    setConnected(false);
                    scheduleRetry();
                    break;
                }
            }
        } finally {
            live.syncing = false;
            rejectAllSyncWaiters(new SbNetworkError('sync-stopped', true));
        }
    };

    function requestSync() {
        if (live.closed) return;
        live.wantSync = true;
        if (!live.syncing) runSync();
    }

    const syncFresh = () => new Promise<void>((resolve, reject) => {
        if (live.closed) { reject(new SbNetworkError('closed', true)); return; }
        syncWaiters.push({ resolve, reject });
        requestSync();
    });

    const applyWriteResult = (res: AppliedReply | null | undefined, advanceCursor = true) => {
        const docs = res && Array.isArray(res.docs) ? res.docs : [];
        let complete = true;
        for (const d of docs) {
            if (!('v' in d)) { complete = false; continue; }
            if (typeof d.s === 'number' && d.s > 0) putAnsweredDoc(d);
        }
        if (advanceCursor && complete && !(res as AppliedReply).replayed && live.ready && !live.syncing && !live.pullStage
            && live.cursor > 0 && live.serverTenant !== null && live.tenantTopic === 'zoe:' + live.serverTenant
            && typeof (res as AppliedReply).seq === 'number' && Number.isSafeInteger((res as AppliedReply).seq)
            && Number.isSafeInteger((res as AppliedReply).startSeq) && (res as AppliedReply).startSeq === live.cursor && (res as { seq: number }).seq > live.cursor) {
            live.cursor = (res as { seq: number }).seq;
            scheduleCacheSave();
        }
        flushDeferredSync();
        if (!complete || (res as AppliedReply).replayed) requestSync();
    };

    return { rejectAllSyncWaiters, scheduleRetry, schedulePoll, requestSync, syncFresh, applyWriteResult };
}

export type SupabaseSync = ReturnType<typeof createSync>;
