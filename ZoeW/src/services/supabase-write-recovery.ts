import { REGISTRY_RELEASES_ROOT, registryPurgeIntent, registryPurgeReceiptMatches } from '../domain/registry-purge-proof';
import { SCAN_OPERATIONS_ROOT } from '../domain/scan-protocol';
import { scanTransportIntent, scanTransportReceipt } from '../domain/scan-transport-proof';
import { readDocValue, readServerTime, readWriteReply } from './supabase-wire';
import type { AppliedReply } from './supabase-sync';
import type { PurgeReply } from './supabase-purge-rpc';
import type { WriteReply } from './supabase-wire';
import type { SbOp, SupabaseRpc, SupabaseSessionView } from './supabase-types';
import type { LedgerJournalIntent } from '../domain/ledger';
import type { WriteJournalIntent, WriteJournalRow } from './write-journal';
import { SbNetworkError, SbRpcError } from './supabase-rtdb-nodes';
import { sbRefusalProvesUnsent, sbPurgeRefusalProvesUnsent, sbPlainCasRow } from './supabase-refusals';
import { SB_OPS_PER_WRITE, SB_OP_REPLAY_SAFE_MS } from './supabase-limits';
import { quietly } from '../core/quiet';
import { failureOf } from '../core/check';

type RecoveryIntent = WriteJournalIntent;
type RecoveryRow = WriteJournalRow;
type RetiredWrite = { owner: string; ops: SbOp[]; context: string };
type RecoveryHooks = { onWriteRecovery?: ((report: { blocked: number; retired?: RetiredWrite[] | undefined }) => void) | undefined; onListenerError: (error: unknown) => void };

export function createRecoveryState(hooks: RecoveryHooks) {
    const followUpOwners = new Map<string, () => boolean>();
    let ledgerRetryRequired = false;
    let storageRetryRequired = false;
    let recoveryBlocked = 0;
    let recoveredContext: string | null = null;
    let recoveringWrites: Promise<void> | null = null;
    let retiredWrites: RetiredWrite[] = [];
    return {
        blocked: () => recoveryBlocked,
        block: (count = 1) => { recoveryBlocked += count; },
        blockAtLeast: (count: number) => { recoveryBlocked = Math.max(count, recoveryBlocked); },
        recoveredFor: (context: string) => recoveredContext === context,
        finish: (context: string) => { recoveredContext = context; },
        forget: () => { recoveredContext = null; },
        reset: () => { recoveredContext = null; recoveryBlocked = 0; },
        begin: () => {
            if (storageRetryRequired) recoveredContext = null;
            recoveryBlocked = 0; ledgerRetryRequired = false; storageRetryRequired = false;
        },
        retryRequired: () => ledgerRetryRequired || storageRetryRequired,
        requireRetry: () => { ledgerRetryRequired = true; },
        blockForStorage: () => { recoveryBlocked++; storageRetryRequired = true; },
        running: () => recoveringWrites,
        track: (running: Promise<void>) => { recoveringWrites = running; },
        untrack: (running: Promise<void>) => { if (recoveringWrites === running) recoveringWrites = null; },
        active: () => !!recoveringWrites || Array.from(followUpOwners.values()).some(current => current()),
        followUpOwner: (opId: string) => followUpOwners.get(opId),
        startFollowUp: (opId: string, current: () => boolean) => { followUpOwners.set(opId, current); },
        endFollowUp: (opId: string) => { followUpOwners.delete(opId); },
        retire: (write: RetiredWrite) => { retiredWrites.push(write); },
        takeRetired: (context: string) => {
            const retired = retiredWrites.filter((row) => row.context === context);
            retiredWrites = [];
            return retired;
        },
        report: (retired?: RetiredWrite[]) => {
            if (typeof hooks.onWriteRecovery === 'function') hooks.onWriteRecovery(retired ? { blocked: recoveryBlocked, retired } : { blocked: recoveryBlocked });
        }
    };
}

export type RecoveryState = ReturnType<typeof createRecoveryState>;

export interface WriteRecoveryView extends SupabaseSessionView {
    readonly serverTenant: string | null;
}

export type WriteRecoveryTools = {
    hooks: RecoveryHooks;
    writeJournal: { list: (scope: string, topic: string) => RecoveryRow[]; remove: (scope: string, topic: string, opId: string) => boolean } | null;
    purgeRules: { intent: (ops: SbOp[]) => ReturnType<typeof registryPurgeIntent> } | null;
    writeSessionWitness: () => () => boolean;
    retireUnproven: (row: RecoveryRow) => string;
    claimRow: (opId: string) => Promise<boolean>;
    dropWrite: (opId: string) => void | Promise<void>;
    purgeRpc: (row: RecoveryRow, readOnly: boolean) => Promise<PurgeReply>;
    purgeLikeOps: (ops: SbOp[]) => boolean;
    rpc: SupabaseRpc;
    requestSync: () => void;
    serverNowSeen: () => number;
    ledgerDecision: (row: RecoveryRow) => LedgerJournalIntent | 'hold' | null;
    ledgerFollowUp: (followUp: { intent: LedgerJournalIntent; opId: string }, current: () => boolean) => Promise<boolean>;
    standaloneDeltaRow: (row: RecoveryRow) => boolean;
    neverSentRow: (row: RecoveryRow) => boolean;
    unsentRow: (row: RecoveryRow) => RecoveryRow;
    deltaRows: (scope: string, topic: string, intent: RecoveryIntent | undefined) => RecoveryRow[];
    applyWriteResult: (res: AppliedReply) => void;
};

export function recoverWrites(view: WriteRecoveryView, state: RecoveryState, tools: WriteRecoveryTools) {
    const { hooks, writeJournal, purgeRules, writeSessionWitness, retireUnproven, claimRow, dropWrite, purgeRpc, purgeLikeOps, rpc, requestSync,
        serverNowSeen, ledgerDecision, ledgerFollowUp, standaloneDeltaRow, neverSentRow, unsentRow, deltaRows, applyWriteResult } = tools;
    const admitted = writeSessionWitness();
    if (!writeJournal || !view.authed || !view.authScope || !view.tenantTopic || !admitted()) return Promise.resolve();
    const context = view.authScope + '\n' + view.tenantTopic;
    if (state.recoveredFor(context) && !state.retryRequired()) return Promise.resolve();
    const active = state.running();
    if (active) return active;
    const scope = view.authScope; const topic = view.tenantTopic; const epoch = view.sessionEpoch;
    const current = () => !view.closed && view.authed && scope === view.authScope && topic === view.tenantTopic && epoch === view.sessionEpoch && admitted();
    const followUps: Array<{ intent: LedgerJournalIntent; opId: string }> = [];
    const holdRow = (row: RecoveryRow, error?: unknown) => {
        const owner = retireUnproven(row);
        if (owner) state.retire({ owner, ops: row.ops, context });
        else if (failureOf(error).code === 'write_journal') state.blockForStorage();
        else state.block();
    };
    const running = (async () => {
        state.begin();
        let rows;
        try {
            const kept = writeJournal.list(scope, topic);
            const waits = (row: RecoveryRow) => standaloneDeltaRow(row) && neverSentRow(row);
            rows = [...kept.filter((row) => !waits(row)), ...kept.filter(waits)];
        } catch (e) {
            if (current()) {
                state.block();
                state.finish(context);
                state.report();
            }
            return;
        }
        const undecidedRows = [];
        try {
            for (const listed of rows) {
                if (!current()) return;
                const owner = state.followUpOwner(listed.opId);
                if (owner && !owner()) {
                    state.endFollowUp(listed.opId);
                    await dropWrite(listed.opId);
                    if (!current()) return;
                }
                if (!(await claimRow(listed.opId))) continue;
                const kept = current() ? writeJournal.list(scope, topic) : [];
                const row = kept.find((x) => x.opId === listed.opId);
                if (!row || kept.some((x) => x.intent && x.intent.follows === row.opId)) {
                    dropWrite(listed.opId);
                    if (!current()) return;
                    continue;
                }
                if (row.intent && row.intent.follows) writeJournal.remove(scope, topic, row.intent.follows);
                if (row.discarded === true || standaloneDeltaRow(row) && neverSentRow(row) && deltaRows(scope, topic, row.intent).length > 1) {
                    writeJournal.remove(scope, topic, row.opId);
                    dropWrite(row.opId);
                    continue;
                }
                if (row.awaitingRecovery === true) {
                    holdRow(row);
                    dropWrite(row.opId);
                    continue;
                }
                if (row.writeProtocol === 3) {
                    try {
                        const answer = await purgeRpc(row, true);
                        if (!current()) return;
                        if (answer.purge.outcome === 'applied') {
                            if (!writeJournal.remove(scope, topic, row.opId)) state.block();
                            requestSync();
                        } else {
                            const age = serverNowSeen() - row.sentAfter;
                            const unsent = row.stage === 'purge-queued' && row.sentAfter === 0 && !row.uncertain;
                            if (unsent || (row.stage === 'sent' || row.stage === 'cancelled') && row.sentAfter > 0 && age >= 0 && age <= SB_OP_REPLAY_SAFE_MS) {
                                const applied = await purgeRpc(row, false);
                                if (!current()) return;
                                if (applied.purge.outcome === 'applied') {
                                    if (!writeJournal.remove(scope, topic, row.opId)) state.block();
                                    requestSync();
                                } else holdRow(row);
                            } else holdRow(row);
                        }
                    } catch (error) {
                        if (error instanceof SbNetworkError) throw error;
                        if (sbPurgeRefusalProvesUnsent(error)) {
                            if (!writeJournal.remove(scope, topic, row.opId) && current()) state.block();
                            requestSync();
                        } else if (current()) {
                            if (failureOf(error).code === 'purge_context') state.block();
                            else holdRow(row, error);
                            hooks.onListenerError(error);
                        }
                    }
                    finally { dropWrite(row.opId); }
                    continue;
                }
                if (row.writeProtocol !== 2 && !(row.stage === 'queued' && row.sentAfter === 0 && !row.uncertain)) {
                    if (topic === 'zoe:' + view.serverTenant && sbPlainCasRow(row)) writeJournal.remove(scope, topic, row.opId);
                    else state.block();
                    dropWrite(row.opId);
                    continue;
                }
                if (row.intent && row.intent.companion) {
                    holdRow(row);
                    dropWrite(row.opId);
                    continue;
                }
                let undecided = null;
                try {
                    const scan = scanTransportIntent(row.ops);
                    if (scan && topic === 'zoe:' + view.serverTenant) {
                        const answer = await rpc('zoe_read', { p_root: SCAN_OPERATIONS_ROOT, p_key: scan.operation.id });
                        if (!current()) return;
                        const receipt = readDocValue(answer, scan.operation.id);
                        const uid = scope.slice(scope.lastIndexOf('|') + 1);
                        if (scanTransportReceipt(scan, receipt, uid)) {
                            writeJournal.remove(scope, topic, row.opId);
                            continue;
                        }
                    }
                    const purge = registryPurgeIntent(row.ops) || purgeRules?.intent(row.ops);
                    const releasingUid = scope.slice(scope.lastIndexOf('|') + 1);
                    if (purge && topic === 'zoe:' + view.serverTenant && purge.receipts.every(receipt => receipt.releasedBy === releasingUid)) {
                        const receipts = await Promise.all(purge.receipts.map(async receipt => {
                            const answer = await rpc('zoe_read', { p_root: REGISTRY_RELEASES_ROOT, p_key: receipt.id });
                            return readDocValue(answer, receipt.id);
                        }));
                        if (!current()) return;
                        if (receipts.every((receipt, index) => registryPurgeReceiptMatches(purge.receipts[index], receipt))) {
                            writeJournal.remove(scope, topic, row.opId);
                            continue;
                        }
                    }
                    if (purgeLikeOps(row.ops) && (!purge || row.ops.length > SB_OPS_PER_WRITE)) { state.block(); continue; }
                    const age = serverNowSeen() - row.sentAfter;
                    if (topic !== 'zoe:' + view.serverTenant || row.stage === 'unresolved' || (row.stage !== 'queued' || row.uncertain === true)
                        && (!(row.sentAfter > 0) || !(age >= 0 && age <= SB_OP_REPLAY_SAFE_MS))) {
                        if (topic === 'zoe:' + view.serverTenant && sbPlainCasRow(row)) writeJournal.remove(scope, topic, row.opId);
                        else if (topic === 'zoe:' + view.serverTenant && standaloneDeltaRow(row)) undecided = row;
                        else holdRow(row);
                        continue;
                    }
                    let res: WriteReply;
                    try { res = readWriteReply(await rpc('zoe_write', { p_op_id: row.opId, p_ops: row.ops }, undefined, false, row.topic)); }
                    catch (error) {
                        if (!(error instanceof SbRpcError) || error.status === 401 || error.message === 'forbidden') throw error;
                        if (!current()) return;
                        if (writeJournal.list(scope, topic).some((x) => x.opId === row.opId)) {
                            const unsent = sbRefusalProvesUnsent(error, row.ops);
                            if (standaloneDeltaRow(row) && (unsent || neverSentRow(row))) undecided = unsentRow(row);
                            else if (unsent) writeJournal.remove(scope, topic, row.opId);
                            else holdRow(row, error);
                        }
                        hooks.onListenerError(error);
                        continue;
                    }
                    if (!current()) return;
                    const answeredAge = readServerTime(res.now) - row.sentAfter;
                    if (res.ok) applyWriteResult(res);
                    else if (res.conflict && (sbPlainCasRow(row) || row.sentAfter > 0 && answeredAge >= 0 && answeredAge <= SB_OP_REPLAY_SAFE_MS)) {
                        if (standaloneDeltaRow(row)) undecided = unsentRow(row);
                        else writeJournal.remove(scope, topic, row.opId);
                    } else if (standaloneDeltaRow(row)) undecided = row;
                    else holdRow(row);
                } finally { if (undecided) undecidedRows.push(undecided); else dropWrite(row.opId); }
            }
            for (const row of undecidedRows) {
                if (!current()) return;
                if (topic !== 'zoe:' + view.serverTenant) { state.block(); continue; }
                const decided = ledgerDecision(row);
                if (decided === 'hold') state.block();
                else if (decided) {
                    followUps.push({ intent: decided, opId: row.opId });
                    state.startFollowUp(row.opId, current);
                } else writeJournal.remove(scope, topic, row.opId);
            }
        } finally {
            for (const row of undecidedRows) if (state.followUpOwner(row.opId) !== current) dropWrite(row.opId);
        }
        if (current()) {
            state.finish(context);
            state.report(state.takeRetired(context));
        }
    })();
    state.track(running);
    running.finally(() => { state.untrack(running); }).then(async () => {
        let failed = 0;
        try {
            for (const followUp of followUps) {
                if (!current()) return;
                const settled = await ledgerFollowUp(followUp, current);
                if (settled) writeJournal.remove(scope, topic, followUp.opId);
                if (!current()) return;
                if (!settled) failed++;
            }
        } finally {
            for (const followUp of followUps) {
                if (state.followUpOwner(followUp.opId) === current) {
                    dropWrite(followUp.opId);
                    state.endFollowUp(followUp.opId);
                }
            }
            if (current() && followUps.length) {
                state.block(failed);
                if (failed) state.requireRetry();
                state.report();
            }
        }
    }).catch(quietly('supabase-write-recovery'));
    return running;
}
