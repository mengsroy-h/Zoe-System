import { SbNetworkError } from './supabase-rtdb-nodes';
import type { DocView } from './supabase-doc-view';
import type { LiveState } from './supabase-live';
import type { SessionWait } from './supabase-session-wait';
import type { SupabaseSync } from './supabase-sync';
import type { RecoveryState } from './supabase-write-recovery';
import type { createDocsCacheLink } from './supabase-docs-cache-link';
import type { createRealtimeLink } from './supabase-realtime-link';
import type { createServerClock } from './supabase-server-clock';
import type { createWriteLocks } from './supabase-write-locks';
import type { createWriteQueue } from './supabase-write-queue';
import type { createWriteSlot } from './supabase-write-slot';
import type { PendingWrite, SupabaseDatabase, SupabaseHooks, SupabaseRules } from './supabase-types';
import type { WriteJournalRow } from './write-journal';

export type DbSessionTools = Pick<DocView, 'answeredSeqs' | 'clearListeners' | 'clearServerView' | 'forgetFired' | 'markAllDirty' | 'setConnected' | 'snapshotDocs'>
    & Pick<SupabaseSync, 'rejectAllSyncWaiters' | 'requestSync'>
    & Pick<SessionWait, 'waitForWriteRecovery' | 'wakeWaiters' | 'writeSessionCurrent' | 'writeSessionWitness'>
    & Pick<ReturnType<typeof createDocsCacheLink>, 'cancelCacheSave' | 'resetDocsCache' | 'setCacheScope'>
    & Pick<ReturnType<typeof createRealtimeLink>, 'clearDeferredSync' | 'startRealtime' | 'stopRealtime'>
    & Pick<ReturnType<typeof createServerClock>, 'markServerTimeStale'>
    & Pick<ReturnType<typeof createWriteLocks>, 'claimRow' | 'dropAllWrites' | 'dropWrite'>
    & Pick<ReturnType<typeof createWriteQueue>, 'cancelJournalRow'>
    & Pick<ReturnType<typeof createWriteSlot>, 'wakeAllWriteSlotWaiters'>;

export function attachDbSession(db: SupabaseDatabase, live: LiveState, _pending: PendingWrite[], hooks: SupabaseHooks, writeJournal: SupabaseRules['writeJournal'] | null, recovery: RecoveryState, tools: DbSessionTools) {
    const { answeredSeqs, clearListeners, clearServerView, forgetFired, markAllDirty, setConnected, rejectAllSyncWaiters, requestSync, wakeWaiters,
        cancelCacheSave, resetDocsCache, setCacheScope, clearDeferredSync, startRealtime, stopRealtime, markServerTimeStale, dropAllWrites, cancelJournalRow,
        wakeAllWriteSlotWaiters } = tools;

    db.goOnline = () => {
        if (live.closed) return;
        live.online = true;
        wakeWaiters();
        startRealtime();
        requestSync();
    };

    db.goOffline = () => {
        live.online = false;
        markServerTimeStale();
        stopRealtime();
        setConnected(false);
    };

    db.setTenantTopic = (topic: string | null) => {
        if (live.tenantTopic === topic) return;
        const changedShop = live.tenantTopic !== null && topic !== null;
        stopRealtime();
        live.tenantTopic = topic;
        if (changedShop) resetSyncView();
        startRealtime();
        if (live.authed && live.tenantTopic !== null) requestSync();
    };

    db.setAuthed = (value: boolean, scope?: string | null) => {
        const next = !!value;
        const nextScope = next && typeof scope === 'string' && scope ? scope : null;
        const changedScope = nextScope !== live.authScope;
        if (changedScope) {
            if (live.authScope !== null && nextScope !== null) resetSyncView();
            markAllDirty();
        }
        live.authScope = nextScope;
        setCacheScope(nextScope);
        if (live.authed === next) { if (live.authed && changedScope) requestSync(); return; }
        live.authed = next;
        if (live.authed) {
            startRealtime();
            requestSync();
        } else {
            stopRealtime();
        }
    };

    const resetSyncView = () => {
        recovery.reset();
        live.sessionEpoch++;
        wakeAllWriteSlotWaiters();
        clearDeferredSync();
        clearServerView();
        live.cursor = 0;
        live.pullFullHead = null;
        live.pullStage = null;
        live.pullStageAbove = 0;
        live.pullStageFrom = 0;
        answeredSeqs.clear();
        live.serverTenant = null;
        resetDocsCache();
        live.ready = false;
        live.forbidden = null;
        forgetFired();
        markAllDirty();
        setConnected(false);
        rejectAllSyncWaiters(new SbNetworkError('stale-sync', true));
    };

    db.resetForSignOut = () => {
        if (writeJournal && live.authScope && live.tenantTopic) {
            try {
                for (const row of writeJournal.list(live.authScope, live.tenantTopic)) {
                    if (row.discarded === true) writeJournal.remove(live.authScope, live.tenantTopic, row.opId);
                    else if (row.awaitingRecovery === true) cancelJournalRow(row);
                    else if (row.stage !== 'queued' && !(row.stage === 'purge-queued' && row.sentAfter === 0 && !row.uncertain)) { row.stage = 'cancelled'; writeJournal.put(row); }
                }
            } catch (e) { hooks.onListenerError(e); }
        }
        stopRealtime();
        live.authScope = null;
        live.authed = false;
        setCacheScope(null);
        live.tenantTopic = null;
        resetSyncView();
    };

    db.onBrowserOnline = () => {
        wakeWaiters();
        if (live.online) { startRealtime(); requestSync(); }
    };

    db.onBrowserOffline = () => {
        markServerTimeStale();
        setConnected(false);
    };

    db.start = () => {
        startRealtime();
        requestSync();
    };

    db.close = (reason?: string) => {
        live.closed = true;
        wakeAllWriteSlotWaiters();
        clearDeferredSync();
        dropAllWrites();
        stopRealtime();
        if (live.retryTimer) clearTimeout(live.retryTimer);
        if (live.pollTimer) clearTimeout(live.pollTimer);
        cancelCacheSave();
        live.retryTimer = null;
        live.pollTimer = null;
        rejectAllSyncWaiters(new SbNetworkError('closed', true));
        wakeWaiters();
        clearListeners();
        void reason;
    };
}

export function attachDbRecovery(db: SupabaseDatabase, live: LiveState, pending: PendingWrite[], writeJournal: SupabaseRules['writeJournal'] | null, recovery: RecoveryState, tools: DbSessionTools) {
    const { snapshotDocs, requestSync, waitForWriteRecovery, wakeWaiters, writeSessionCurrent, writeSessionWitness, claimRow, dropWrite, cancelJournalRow } = tools;

    db.isReady = () => live.ready;
    db.recoveryState = () => {
        const own = pending.filter(w => w.scope === live.authScope && w.topic === live.tenantTopic);
        return { blocked: recovery.blocked(), recovering: recovery.active(),
            pending: own.length, pendingSince: own.length ? own[0].since : null };
    };
    db.resumeAcceptedSession = () => {
        if (live.closed || !writeSessionCurrent()) return false;
        recovery.forget();
        wakeWaiters();
        if (live.authed && live.tenantTopic) requestSync();
        return true;
    };
    db.retryWriteRecovery = () => {
        recovery.forget();
        requestSync();
        return waitForWriteRecovery();
    };
    db.discardPendingWrites = async () => {
        const out: { count: number; paths: string[]; failed?: number } = { count: 0, paths: [] };
        if (!writeJournal || !live.authScope || !live.tenantTopic) return out;
        const scope = live.authScope;
        const topic = live.tenantTopic;
        const epoch = live.sessionEpoch;
        const admitted = writeSessionWitness();
        const current = () => !live.closed && scope === live.authScope && topic === live.tenantTopic && epoch === live.sessionEpoch && admitted();
        if (!current()) { out.failed = 1; return out; }
        let rows: WriteJournalRow[] = [];
        try { rows = writeJournal.list(scope, topic); }
        catch (e) { out.failed = 1; recovery.blockAtLeast(1); return out; }
        for (const listed of rows) {
            if (!(await claimRow(listed.opId))) continue;
            try {
                if (!current()) { out.failed = (out.failed || 0) + 1; return out; }
                const row = writeJournal.list(scope, topic).find((x) => x.opId === listed.opId);
                if (!row) continue;
                if (row.discarded === true) {
                    writeJournal.remove(scope, topic, row.opId);
                    continue;
                }
                if (!cancelJournalRow(row)) { out.failed = (out.failed || 0) + 1; continue; }
                for (const op of row.ops) out.paths.push(op.p.join('/'));
                out.count++;
            } finally { dropWrite(listed.opId); }
        }
        if (!current()) { out.failed = (out.failed || 0) + 1; return out; }
        if (out.failed) {
            recovery.blockAtLeast(out.failed);
            recovery.report();
            return out;
        }
        recovery.reset();
        requestSync();
        return out;
    };
    db.cursor = () => live.cursor;
    db.snapshotState = () => {
        return { cursor: live.cursor, docs: snapshotDocs() };
    };
}
