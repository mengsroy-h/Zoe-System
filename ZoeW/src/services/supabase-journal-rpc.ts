import { SB_OP_REPLAY_SAFE_MS } from './supabase-limits';
import { SbNetworkError, SbRpcError } from './supabase-rtdb-nodes';
import { sbLedgerIntent, sbPlainCasRow, sbReplayRefusalProvesUnsent } from './supabase-refusals';
import { writeSlotPriority } from './supabase-write-slot';
import type { createWriteSlot } from './supabase-write-slot';
import type { createServerClock } from './supabase-server-clock';
import type { CompanionRows } from './supabase-companion';
import type { LiveState } from './supabase-live';
import type { SupabaseHooks, SupabaseRules, SupabaseTransport, SupabaseWriteReply } from './supabase-types';
import type { WriteJournalIntent, WriteJournalRow } from './write-journal';

export type WriteReply = NonNullable<SupabaseWriteReply> & { replayed?: boolean };
type Journal = NonNullable<SupabaseRules['writeJournal']>;

export type JournalRpcTools = Pick<CompanionRows, 'soleDeltaRow' | 'unsentRow'>
    & Pick<ReturnType<typeof createServerClock>, 'noteServerTime' | 'serverNowSeen'>
    & Pick<ReturnType<typeof createWriteSlot>, 'acquireWriteSlot'>
    & { writeSessionWitness: () => () => boolean; flushDeferredSync: () => void };

export function createJournalRpc(live: LiveState, transport: SupabaseTransport, hooks: SupabaseHooks, writeJournal: SupabaseRules['writeJournal'] | null, rpcTimeoutMs: number, tools: JournalRpcTools) {
    const { soleDeltaRow, unsentRow, noteServerTime, serverNowSeen, acquireWriteSlot, writeSessionWitness, flushDeferredSync } = tools;

    return async <R = unknown>(fn: string, args: Record<string, unknown>, intent?: unknown, unjournaled?: boolean, writeTopic?: string | null, ownerCurrent?: () => boolean): Promise<R> => {
        const mutation = fn === 'zoe_write' || fn === 'zoe_purge_execute_v1' || fn === 'zoe_pickup_reset_execute_v1'
            || fn === 'zoe_scan_commit_v3' || fn === 'zoe_pickup_cleanup_v1';
        const sessionCurrent = mutation ? writeSessionWitness() : () => true;
        const admitted = () => sessionCurrent() && (typeof ownerCurrent !== 'function' || ownerCurrent());
        if (!admitted()) throw new SbNetworkError('local session closed', true);
        const epoch = live.sessionEpoch;
        const topic = fn === 'zoe_write' ? writeTopic : live.tenantTopic;
        const releaseWriteSlot = mutation ? await acquireWriteSlot(epoch, admitted, writeSlotPriority(fn, args)) : null;
        if (mutation) live.writeRpcInFlight++;
        try {
            const t0 = performance.now();
            const wallStarted = Date.now();
            let journalRow: WriteJournalRow | null = null;
            if (fn === 'zoe_write' && (typeof topic !== 'string' || !topic.startsWith('zoe:') || topic.length <= 4)) {
                throw new SbRpcError('write context unavailable', 'write_context', 0, '');
            }
            if (fn === 'zoe_write' && writeJournal && !unjournaled) {
                if (!live.authScope || !topic) throw new SbRpcError('write context unavailable', 'write_context', 0, '');
                const prior = writeJournal.list(live.authScope, topic).find((row) => row.opId === args.p_op_id);
                if (prior && prior.writeProtocol !== 2 && !(prior.stage === 'queued' && prior.sentAfter === 0 && !prior.uncertain)) {
                    throw new SbRpcError('write protocol unverified', 'write_protocol', 0, '');
                }
                const priorMaySent = !!prior && (prior.stage !== 'queued' || prior.uncertain === true);
                journalRow = Object.assign({}, prior || { v: 1, scope: live.authScope, topic, opId: args.p_op_id,
                    ops: args.p_ops, queuedAt: Date.now() }, { writeProtocol: 2, stage: 'sent', sentAfter: priorMaySent && prior.sentAfter > 0 ? prior.sentAfter : serverNowSeen() },
                    priorMaySent ? { uncertain: true } : {}) as WriteJournalRow;
                if (sbLedgerIntent(intent as WriteJournalIntent | undefined) && !journalRow.intent) journalRow.intent = intent as WriteJournalIntent;
                if (!writeJournal.put(journalRow)) {
                    if (prior && !priorMaySent && typeof ownerCurrent === 'function') writeJournal.remove(prior.scope, prior.topic, prior.opId);
                    throw new SbRpcError('write journal unavailable', 'write_journal', 0, '');
                }
            }
            let data: WriteReply | null;
            try {
                if (!admitted()) throw new SbNetworkError('local session closed', true);
                data = await transport.rpc(fn === 'zoe_write' ? 'zoe_write_v2' : fn,
                    fn === 'zoe_write' ? Object.assign({}, args, { p_expected_tenant: (topic as string).slice(4) }) : args, rpcTimeoutMs);
                if (!admitted()) throw new SbNetworkError('local session closed');
                if (fn === 'zoe_write' && (!data || typeof data !== 'object' || Array.isArray(data)
                    || data.ok !== true && data.conflict !== true)) throw new SbRpcError('write reply unreadable', 'bad_response', 0, '');
            } catch (e) {
                if (journalRow) {
                    let retained: WriteJournalRow | null | undefined = null;
                    try { retained = (writeJournal as Journal).list(journalRow.scope, journalRow.topic).find((row) => row.opId === (journalRow as WriteJournalRow).opId); }
                    catch (error) { hooks.onListenerError(error); }
                    if (retained && retained.discarded !== true) {
                        if (e instanceof SbNetworkError && e.unsent) {
                            if (retained.stage !== 'unresolved') retained.stage = retained.uncertain
                                ? !live.authed || live.authScope !== retained.scope || live.tenantTopic !== retained.topic ? 'cancelled' : 'sent' : 'queued';
                            (writeJournal as Journal).put(retained);
                        } else if (e instanceof SbNetworkError || e instanceof SbRpcError && e.code === 'bad_response') {
                            retained.uncertain = true;
                            if (retained.stage !== 'unresolved') retained.stage = !live.authed || live.authScope !== retained.scope || live.tenantTopic !== retained.topic ? 'cancelled' : 'sent';
                            (writeJournal as Journal).put(retained);
                        } else if (soleDeltaRow(retained) && (!retained.uncertain || sbReplayRefusalProvesUnsent(e))) (writeJournal as Journal).put(unsentRow(retained));
                        else if (retained.uncertain && !sbPlainCasRow(retained)) { retained.stage = 'unresolved'; (writeJournal as Journal).put(retained); }
                        else (writeJournal as Journal).remove(retained.scope, retained.topic, retained.opId);
                    }
                }
                if (fn === 'zoe_write' && e instanceof SbRpcError && e.code === 'bad_response') throw new SbNetworkError('write reply unreadable');
                throw e;
            }
            if (journalRow && admitted() && ((data as WriteReply).ok || (data as WriteReply).conflict && (!journalRow.uncertain || journalRow.sentAfter > 0 && Number.isFinite((data as WriteReply).now)
                && ((data as WriteReply).now as number) - journalRow.sentAfter >= 0 && ((data as WriteReply).now as number) - journalRow.sentAfter <= SB_OP_REPLAY_SAFE_MS))) {
                if ((data as WriteReply).ok && journalRow.intent && journalRow.intent.follows) (writeJournal as Journal).remove(journalRow.scope, journalRow.topic, journalRow.intent.follows);
                if ((data as WriteReply).ok || !soleDeltaRow(journalRow)) (writeJournal as Journal).remove(journalRow.scope, journalRow.topic, journalRow.opId);
                else (writeJournal as Journal).put(unsentRow(journalRow));
            }
            if (!live.closed && epoch === live.sessionEpoch && topic === live.tenantTopic) {
                if (fn === 'zoe_now') noteServerTime(data, t0, wallStarted);
                else if (fn !== 'zoe_purge_execute_v1' && fn !== 'zoe_purge_status_v1'
                    && fn !== 'zoe_pickup_reset_execute_v1' && fn !== 'zoe_pickup_reset_status_v1'
                    && data && typeof data === 'object' && typeof data.now === 'number') noteServerTime(data.now, t0, wallStarted);
            }
            return data as R;
        } finally {
            if (mutation) {
                live.writeRpcInFlight--;
                if (releaseWriteSlot) releaseWriteSlot();
                Promise.resolve().then(() => Promise.resolve().then(flushDeferredSync));
            }
        }
    };
}
