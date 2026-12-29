import { SB_OP_REPLAY_SAFE_MS } from './supabase-limits';
import { SbNetworkError, SbRpcError, canonicalJson, delay, firebaseLikeError, keysOverlap, newOpId, opDocKeys } from './supabase-rtdb-nodes';
import { journalUnavailable, rpcFailureToError, sbPurgeRefusalProvesUnsent, sbReplayRefusalProvesUnsent } from './supabase-refusals';
import { WRITE_JOURNAL_MAX_BYTES } from './write-journal';
import { createWriteOutcome } from './supabase-write-outcome';
import type { QueuedWrite } from './supabase-write-outcome';
import type { createPurgeRpc, PurgeReply } from './supabase-purge-rpc';
import type { createServerClock } from './supabase-server-clock';
import type { createWriteLocks } from './supabase-write-locks';
import type { DocView } from './supabase-doc-view';
import type { LiveState } from './supabase-live';
import type { RecoveryState } from './supabase-write-recovery';
import type { SessionWait } from './supabase-session-wait';
import type { SupabaseSync } from './supabase-sync';
import type { WriteReply } from './supabase-journal-rpc';
import type { PendingWrite, SbOp, SupabaseHooks, SupabaseRpc, SupabaseRules } from './supabase-types';
import type { WriteJournalRow } from './write-journal';
import { quietly } from '../core/quiet';

type Settle = (value: unknown) => void;
type PurgeRules = NonNullable<SupabaseRules['registryPurge']>;
type Journal = NonNullable<SupabaseRules['writeJournal']>;

export type WriteQueueTools = Pick<SupabaseSync, 'applyWriteResult' | 'requestSync' | 'scheduleRetry'>
    & Pick<DocView, 'markOpsDirty' | 'notify' | 'setConnected'>
    & Pick<SessionWait, 'waitForLink' | 'waitForSessionView' | 'waitForWriteRecovery' | 'waitForWriteSession'>
    & Pick<ReturnType<typeof createWriteLocks>, 'holdWrite' | 'dropWrite'>
    & Pick<ReturnType<typeof createServerClock>, 'markServerTimeStale' | 'serverNowIsOld' | 'serverNowSeen'>
    & Pick<ReturnType<typeof createPurgeRpc>, 'purgeRpc' | 'purgeScopedIntent'>
    & { rpc: SupabaseRpc };
export type WriteQueueRules = { purgeRules: PurgeRules | null; unprovenOwner: NonNullable<SupabaseRules['unprovenWrite']>; retrySteps: readonly number[] };

export function createWriteQueue(live: LiveState, pending: PendingWrite[], hooks: SupabaseHooks, writeJournal: SupabaseRules['writeJournal'] | null, recovery: RecoveryState, rules: WriteQueueRules, tools: WriteQueueTools) {
    const { purgeRules, unprovenOwner, retrySteps } = rules;
    const { applyWriteResult, requestSync, scheduleRetry, markOpsDirty, notify, setConnected, waitForLink, waitForSessionView, waitForWriteRecovery, waitForWriteSession,
        holdWrite, dropWrite, markServerTimeStale, serverNowIsOld, serverNowSeen, purgeRpc, purgeScopedIntent, rpc } = tools;

    const cancelJournalRow = (row: WriteJournalRow | null | undefined) => {
        if (!writeJournal || !row || row.discarded === true) return true;
        try { if (writeJournal.remove(row.scope, row.topic, row.opId)) return true; }
        catch (e) { hooks.onListenerError(e); }
        try { return writeJournal.put(Object.assign({}, row, { stage: 'unresolved', discarded: true })) === true; }
        catch (e) { hooks.onListenerError(e); return false; }
    };

    const retireUnproven = (row: WriteJournalRow) => {
        const owner = row.topic === 'zoe:' + live.serverTenant ? unprovenOwner(row.ops, row.intent) : '';
        return owner && (writeJournal as Journal).remove(row.scope, row.topic, row.opId) === true ? owner : '';
    };

    const settleWrite = (w: PendingWrite) => {
        if (w.opId) dropWrite(w.opId);
        const i = pending.indexOf(w);
        if (i === -1) return;
        pending.splice(i, 1);
        if (w.overlay) markOpsDirty(w.ops);
    };

    const waitDeps = async (w: PendingWrite) => {
        const deps = pending.filter((x) => x !== w && x.seq < w.seq && keysOverlap(x.keys, w.keys));
        await Promise.all(deps.map((d) => (d.done as Promise<unknown>).catch(quietly('supabase-write-queue'))));
    };

    let writeSeq = 0;

    const nextWriteSeq = () => ++writeSeq;

    const enqueueWrite = (ops: SbOp[], path: string[], overlay: boolean, purge = false): Promise<unknown> => {
        const w: QueuedWrite = { seq: ++writeSeq, since: performance.now(), ops, path, overlay, purge, keys: ops.flatMap(opDocKeys), opId: newOpId(), scope: live.authScope as string, topic: live.tenantTopic as string, epoch: live.sessionEpoch, lostAttempts: 0 };
        if (purge && !writeJournal) return Promise.reject(journalUnavailable(path));
        let resolveDone: Settle | undefined;
        let rejectDone: Settle | undefined;
        w.done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });
        const { refuseQueued, stopUnverifiedWrite, holdUnknown, refreshRetainedWrite } = createWriteOutcome(live, w, (error) => (rejectDone as unknown as Settle)(error),
            hooks, writeJournal, recovery, { cancelJournalRow, retireUnproven, settleWrite, notify, requestSync });
        pending.push(w);
        if (overlay) {
            markOpsDirty(ops);
            notify();
        }
        (async () => {
            try {
                const lockReady = holdWrite(w.opId);
                if (lockReady) await lockReady;
                if (live.closed || live.authScope !== w.scope || live.tenantTopic !== w.topic || live.sessionEpoch !== w.epoch) {
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(Object.assign(firebaseLikeError(live.closed ? 'disconnect' : 'permission_denied', path), { txOutcome: 'not-applied', noRetry: true }));
                    return;
                }
                if (writeJournal) {
                    w.journalRow = { v: 1, scope: w.scope, topic: w.topic, opId: w.opId,
                        ops, writeProtocol: purge ? 3 : 2, stage: purge ? 'purge-queued' : 'unresolved', awaitingRecovery: true, sentAfter: 0, queuedAt: Date.now() };
                    if (!w.scope || !w.topic || purge && JSON.stringify(w.journalRow).length > WRITE_JOURNAL_MAX_BYTES || !writeJournal.put(w.journalRow)) {
                        throw journalUnavailable(path);
                    }
                }
                await waitDeps(w);
                await waitForWriteRecovery();
                if (live.closed || live.authScope !== w.scope || live.tenantTopic !== w.topic || live.sessionEpoch !== w.epoch) {
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(firebaseLikeError(live.closed ? 'disconnect' : 'permission_denied', path));
                    return;
                }
                if (writeJournal) {
                    const retained = writeJournal.list(w.scope, w.topic).find((row) => row.opId === w.opId);
                    if (!retained || retained.discarded === true || retained.awaitingRecovery !== true) { stopUnverifiedWrite(); return; }
                    let purgeHash: string | null | undefined;
                    if (purge) {
                        if (!purgeScopedIntent(retained)) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
                        purgeHash = await (purgeRules as PurgeRules).hash(ops);
                        if (live.closed || live.authScope !== w.scope || live.tenantTopic !== w.topic || live.sessionEpoch !== w.epoch) throw new SbRpcError('purge context changed', 'purge_context', 0, '');
                        if (typeof purgeHash !== 'string' || !/^[a-f0-9]{64}$/.test(purgeHash)) throw new SbRpcError('purge hash unavailable', 'purge_context', 0, '');
                        const latest = writeJournal.list(w.scope, w.topic).find(row => row.opId === w.opId);
                        if (!latest || latest.discarded === true || latest.awaitingRecovery !== true || canonicalJson(latest) !== canonicalJson(retained)) { stopUnverifiedWrite(); return; }
                    }
                    const admitted = Object.assign({}, retained, { stage: purge ? 'purge-queued' : 'queued', awaitingRecovery: false }, purge ? { purgeHash } : {});
                    if (purge && JSON.stringify(admitted).length > WRITE_JOURNAL_MAX_BYTES) throw journalUnavailable(path);
                    if (!writeJournal.put(admitted)) throw journalUnavailable(path);
                    w.journalRow = admitted;
                }
            }
            catch (e) {
                if (live.closed || live.authScope !== w.scope || live.tenantTopic !== w.topic || live.sessionEpoch !== w.epoch) {
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(firebaseLikeError(live.closed ? 'disconnect' : 'permission_denied', path));
                    return;
                }
                refuseQueued(e); return;
            }
            for (;;) {
                if (live.closed) { settleWrite(w); (rejectDone as unknown as Settle)(firebaseLikeError('disconnect', path)); return; }
                await waitForLink();
                await waitForWriteSession();
                if (live.closed) continue;
                if (live.authScope !== w.scope || live.tenantTopic !== w.topic) {
                    if (live.authed) {
                        if (writeJournal) {
                            const row = writeJournal.list(w.scope, w.topic).find((x) => x.opId === w.opId);
                            if (row && (row.stage === 'queued' || row.stage === 'purge-queued')) cancelJournalRow(row);
                        }
                        settleWrite(w); notify(); (rejectDone as unknown as Settle)(firebaseLikeError('permission_denied', path)); return;
                    }
                    await delay(retrySteps[Math.min(live.retryAttempt, retrySteps.length - 1)]);
                    continue;
                }
                if (!live.ready) { await waitForSessionView(); continue; }
                const sendEpoch = live.sessionEpoch;
                let sendingWrite = false;
                try {
                    const journalBasis = refreshRetainedWrite();
                    if (journalBasis === false) return;
                    if (w.uncertain || serverNowIsOld()) {
                        const now = await rpc<number>('zoe_now', {});
                        if (live.closed || sendEpoch !== live.sessionEpoch || live.authScope !== w.scope || live.tenantTopic !== w.topic) continue;
                        if (w.uncertain) {
                            const age = now - (w.sentAfter as number);
                            if (!((w.sentAfter as number) > 0) || !Number.isFinite(now) || !(age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                                holdUnknown(); return;
                            }
                        } else if (!Number.isFinite(now) || !(now > 0)) throw new SbNetworkError('server time unavailable', true);
                    }
                    const currentBasis = refreshRetainedWrite();
                    if (currentBasis === false) return;
                    if (currentBasis !== journalBasis) continue;
                    if (!w.uncertain) w.sentAfter = serverNowSeen();
                    sendingWrite = true;
                    let res: PurgeReply | WriteReply | null | undefined;
                    if (purge) {
                        if (w.uncertain) {
                            res = await purgeRpc(w.journalRow as WriteJournalRow, true);
                            if ((res as PurgeReply).purge.outcome !== 'applied') res = null;
                        }
                        if (!res) res = await purgeRpc(w.journalRow as WriteJournalRow, false);
                        if ((res as PurgeReply).purge.outcome !== 'applied' || sendEpoch !== live.sessionEpoch || live.authScope !== w.scope || live.tenantTopic !== w.topic) { holdUnknown(); return; }
                        if (!(writeJournal as Journal).remove(w.scope, w.topic, w.opId)) { holdUnknown(); return; }
                    } else res = await rpc('zoe_write', { p_op_id: w.opId, p_ops: ops.map((o) => Object.assign({}, o)) }, undefined, false, w.topic) as WriteReply;
                    if (sendEpoch === live.sessionEpoch && live.authScope === w.scope && live.tenantTopic === w.topic) {
                        live.retryAttempt = 0;
                        setConnected(true);
                        if (!purge || (res as PurgeReply).purge.proof === 'operation') applyWriteResult(res, !purge);
                    }
                    settleWrite(w);
                    notify();
                    if (purge) requestSync();
                    (resolveDone as unknown as Settle)(res);
                    return;
                } catch (e) {
                    if (e instanceof SbNetworkError) {
                        if (sendingWrite && !e.unsent) w.uncertain = true;
                        else markServerTimeStale();
                        if (sendEpoch === live.sessionEpoch && live.authScope === w.scope && live.tenantTopic === w.topic) { setConnected(false); scheduleRetry(); }
                        await delay(retrySteps[Math.min(Math.max(live.retryAttempt, w.lostAttempts++), retrySteps.length - 1)]);
                        continue;
                    }
                    if (w.uncertain && !purge && sbReplayRefusalProvesUnsent(e) || purge && sendingWrite && sbPurgeRefusalProvesUnsent(e)) {
                        if (writeJournal) {
                            try { writeJournal.remove(w.scope, w.topic, w.opId); } catch (error) { hooks.onListenerError(error); }
                        }
                        settleWrite(w);
                        notify();
                        (rejectDone as unknown as Settle)(Object.assign(rpcFailureToError(e, path), { txOutcome: 'not-applied', noRetry: true }));
                        return;
                    }
                    if (w.uncertain || purge) { holdUnknown(); return; }
                    if (e instanceof SbRpcError) {
                        refuseQueued(rpcFailureToError(e, path));
                        notify();
                        return;
                    }
                    settleWrite(w);
                    notify();
                    (rejectDone as unknown as Settle)(rpcFailureToError(e, path));
                    return;
                }
            }
        })();
        return w.done as Promise<unknown>;
    };

    return { cancelJournalRow, retireUnproven, waitDeps, nextWriteSeq, enqueueWrite };
}
