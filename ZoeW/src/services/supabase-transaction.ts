import { elapsedSince } from '../core/elapsed';
import type { SupabaseRpc, SupabaseSessionView } from './supabase-types';
import { txDisconnectResolving } from './tx-disconnect';
import {
    SB_OP_REPLAY_SAFE_MS, SB_TX_MAX_RETRIES, SbNetworkError, SbSnapshot, cloneCanonical, delay, describe, disconnectError, exportVal,
    firebaseLikeError, newOpId, opDocKeys, sbReplayRefusalProvesUnsent, toCanonical
} from './supabase-rtdb';

type JournalRow = { opId: string; stage?: string; uncertain?: boolean };
type LedgerIntent = { token?: unknown; follows?: string };
type TransactionReference = { _path: string[] };
type CasOp = { k: string; p: string[]; x: unknown; v: unknown };

export type TransactionUpdater = {
    (value: unknown): unknown;
    txAdvisory?: boolean;
    connectionIntent?: LedgerIntent;
    txOutcomeWitness?: (server: unknown, prior: unknown) => unknown;
};

export interface TransactionView extends SupabaseSessionView {
    readonly ready: boolean;
    readonly forbidden: unknown;
}

export type TransactionTools = {
    db: { get: (ref: TransactionReference) => Promise<{ _node: unknown }> };
    hooks: { onListenerError: (error: unknown) => void; onTxOutcomeUnknown: (path: string[], topic: string | null) => void };
    writeJournal: { list: (scope: string, topic: string) => JournalRow[]; remove: (scope: string, topic: string, opId: string) => boolean } | null;
    ledgerRules: { update: (value: unknown, intent: LedgerIntent) => unknown } | null;
    retrySteps: number[];
    pending: unknown[];
    rpc: SupabaseRpc;
    assertWritable: (name: string, path: string[]) => void;
    writeSessionWitness: () => () => boolean;
    standaloneDelta: (intent: LedgerIntent | undefined) => boolean;
    deltaRows: (scope: string, topic: string, intent: LedgerIntent) => JournalRow[];
    queueDelta: (scope: string, topic: string, opId: string, op: CasOp, intent: LedgerIntent) => void;
    neverSentRow: (row: JournalRow) => boolean;
    nextWriteSeq: () => number;
    requireCompanionRetry: () => void;
    holdWrite: (opId: string) => Promise<void> | undefined;
    dropWrite: (opId: string) => void | Promise<void>;
    waitDeps: (write: unknown) => Promise<void>;
    waitForWriteRecovery: () => Promise<void>;
    waitForLink: () => Promise<void>;
    syncFresh: () => Promise<unknown>;
    requestSync: () => void;
    scheduleRetry: () => void;
    setConnected: (value: boolean) => void;
    serverValueAt: (path: string[]) => unknown;
    serverNowSeen: () => number;
    serverNowIsOld: () => boolean;
    applyWriteResult: (res: unknown) => void;
    putDocFromConflict: (path: string[], value: unknown) => void;
    notify: () => void;
    rpcFailureToError: (error: unknown, path: string[]) => Error;
};

export function runTransaction(view: TransactionView, tools: TransactionTools, ref: TransactionReference, updateFn: TransactionUpdater) {
    const { db, hooks, writeJournal, ledgerRules, retrySteps, pending, rpc, assertWritable, writeSessionWitness, standaloneDelta, deltaRows,
        queueDelta, neverSentRow, nextWriteSeq, requireCompanionRetry, holdWrite, dropWrite, waitDeps, waitForWriteRecovery, waitForLink,
        syncFresh, requestSync, scheduleRetry, setConnected, serverValueAt, serverNowSeen, serverNowIsOld, applyWriteResult,
        putDocFromConflict, notify, rpcFailureToError } = tools;
    const path = ref._path;
    assertWritable('runTransaction', path);
    let outer;
    const advisory = updateFn.txAdvisory === true;
    const queued = !!writeJournal && !advisory && standaloneDelta(updateFn.connectionIntent);
    const run = async () => {
        const txScope = view.authScope;
        const txTopic = view.tenantTopic;
        const txEpoch = view.sessionEpoch;
        const admitted = writeSessionWitness();
        const endedWrite = () => Object.assign(firebaseLikeError('permission_denied', path), { txOutcome: 'not-applied', noRetry: true });
        const ownRows = () => {
            try { return deltaRows(txScope, txTopic, updateFn.connectionIntent); } catch (e) { hooks.onListenerError(e); return []; }
        };
        const decidesHere = () => admitted() && !view.closed && view.authScope === txScope && view.tenantTopic === txTopic;
        const gate: any = { seq: nextWriteSeq(), since: performance.now(), keys: opDocKeys({ p: path }), ops: [], overlay: false, scope: txScope, topic: txTopic };
        let release;
        gate.done = new Promise<void>((res) => { release = res; });
        pending.push(gate);
        try {
            let early = null;
            if (queued && !updateFn.connectionIntent.follows && txScope && txTopic && admitted()) {
                const held = cloneCanonical(serverValueAt(path));
                const planned = toCanonical(ledgerRules.update(exportVal(cloneCanonical(held)), updateFn.connectionIntent), describe(path));
                gate.opId = newOpId();
                early = Promise.resolve(holdWrite(gate.opId));
                early.catch(() => {});
                queueDelta(txScope, txTopic, gate.opId, { k: 'cas', p: path, x: held, v: planned }, updateFn.connectionIntent);
            }
            await waitDeps(gate);
            await waitForWriteRecovery();
            let base;
            if (view.ready && !view.forbidden) {
                base = cloneCanonical(serverValueAt(path));
            } else {
                await waitForLink();
                const snap = await db.get(ref);
                base = cloneCanonical(snap._node);
            }
            for (let attempt = 0; attempt < SB_TX_MAX_RETRIES; attempt++) {
                const proposed = updateFn(exportVal(cloneCanonical(base)));
                if (proposed === undefined) return { committed: false, snapshot: new SbSnapshot(ref, cloneCanonical(base)) };
                const next = toCanonical(proposed, describe(path));
                const op = { k: 'cas', p: path, x: base, v: next };
                const opId = early ? gate.opId : newOpId();
                gate.opId = opId;
                await (early || holdWrite(opId));
                early = null;
                if (view.closed || view.authScope !== txScope || view.tenantTopic !== txTopic || view.sessionEpoch !== txEpoch) {
                    throw Object.assign(firebaseLikeError(view.closed ? 'disconnect' : 'permission_denied', path), { txOutcome: 'not-applied', noRetry: true });
                }
                if (queued && admitted()) queueDelta(txScope, txTopic, opId, op, updateFn.connectionIntent);
                await waitForLink();
                let res;
                let lost = null;
                let sentAfter = serverNowSeen();
                let sentAt = Date.now();
                let lostAttempts = 0;
                const giveUp = () => {
                    lost.txOutcome = 'unknown';
                    lost.txServerUnread = true;
                    if (!advisory) hooks.onTxOutcomeUnknown(path, txTopic);
                    return lost;
                };
                let sendEpoch = view.sessionEpoch;
                let replayExpired = false;
                for (;;) {
                    if (!admitted()) throw lost ? giveUp() : endedWrite();
                    if (view.closed) throw lost ? giveUp() : firebaseLikeError('disconnect', path);
                    if (view.authScope !== txScope || view.tenantTopic !== txTopic) {
                        if (view.authed && !lost && writeJournal && !advisory) {
                            try {
                                const unsentRow = writeJournal.list(txScope, txTopic).find((row) => row.opId === opId);
                                if (unsentRow && unsentRow.uncertain !== true) writeJournal.remove(txScope, txTopic, opId);
                            } catch (e) { hooks.onListenerError(e); }
                        }
                        if (view.authed) throw lost ? giveUp() : firebaseLikeError('permission_denied', path);
                        await delay(retrySteps[Math.min(lostAttempts, retrySteps.length - 1)]);
                        continue;
                    }
                    sendEpoch = view.sessionEpoch;
                    let wrote = false;
                    try {
                        if (lost) {
                            const maybeExpired = !(sentAfter > 0) || elapsedSince(sentAt) >= SB_OP_REPLAY_SAFE_MS / 2;
                            if (maybeExpired) {
                                let now;
                                try { now = await rpc('zoe_now', {}); }
                                catch (e) { throw e instanceof SbNetworkError ? new SbNetworkError(e.message, true) : e; }
                                if (view.closed || sendEpoch !== view.sessionEpoch || view.authScope !== txScope || view.tenantTopic !== txTopic) continue;
                                const age = sentAfter > 0 && typeof now === 'number' && Number.isFinite(now) ? now - sentAfter : NaN;
                                if (!(age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                                    await syncFresh();
                                    if (view.closed || sendEpoch !== view.sessionEpoch || view.authScope !== txScope || view.tenantTopic !== txTopic) continue;
                                    replayExpired = true;
                                    res = { ok: false, conflict: true, now: typeof now === 'number' && Number.isFinite(now) ? now : serverNowSeen(), value: serverValueAt(path) };
                                    break;
                                }
                            }
                        } else if (serverNowIsOld()) {
                            let now;
                            try { now = await rpc('zoe_now', {}); }
                            catch (e) { throw e instanceof SbNetworkError ? new SbNetworkError(e.message, true) : e; }
                            if (view.closed || sendEpoch !== view.sessionEpoch || view.authScope !== txScope || view.tenantTopic !== txTopic) continue;
                            if (typeof now !== 'number' || !Number.isFinite(now) || !(now > 0)) throw new SbNetworkError('server time unavailable', true);
                            sentAfter = now;
                            sentAt = Date.now();
                        }
                        wrote = true;
                        res = await rpc('zoe_write', { p_op_id: opId, p_ops: [op] }, updateFn.connectionIntent, advisory, txTopic, admitted);
                        break;
                    } catch (e) {
                        if (!(e instanceof SbNetworkError)) {
                            if (wrote && lost && !advisory && sbReplayRefusalProvesUnsent(e)) {
                                if (writeJournal && !queued) {
                                    try { writeJournal.remove(txScope, txTopic, opId); } catch (error) { hooks.onListenerError(error); }
                                }
                                dropWrite(opId);
                                throw Object.assign(rpcFailureToError(e, path), { txOutcome: 'not-applied', noRetry: true });
                            }
                            if (lost && !advisory) throw giveUp();
                            throw rpcFailureToError(e, path);
                        }
                        if (sendEpoch === view.sessionEpoch && view.authScope === txScope && view.tenantTopic === txTopic) { setConnected(false); scheduleRetry(); }
                        if (!lost && !e.unsent) {
                            lost = disconnectError();
                            txDisconnectResolving.set(outer, lost);
                        }
                        if (!view.closed) {
                            await delay(retrySteps[Math.min(lostAttempts++, retrySteps.length - 1)]);
                            await waitForLink();
                        }
                        if (view.closed) throw lost ? giveUp() : firebaseLikeError('disconnect', path);
                    }
                }
                dropWrite(opId);
                if (sendEpoch === view.sessionEpoch && view.authScope === txScope && view.tenantTopic === txTopic) setConnected(true);
                if (res && res.ok) {
                    const current = sendEpoch === view.sessionEpoch && view.authScope === txScope && view.tenantTopic === txTopic;
                    if (current) applyWriteResult(res);
                    notify();
                    const committed = { committed: true, snapshot: new SbSnapshot(ref, cloneCanonical(next)) };
                    if (lost) {
                        (committed as any).txOutcome = 'applied';
                        (committed as any).txProven = true;
                    }
                    return committed;
                }
                if (res && res.conflict) {
                    if (sendEpoch !== view.sessionEpoch || view.authScope !== txScope || view.tenantTopic !== txTopic) throw lost ? giveUp() : firebaseLikeError('permission_denied', path);
                    if (lost) {
                        const age = sentAfter > 0 && typeof res.now === 'number' && Number.isFinite(res.now) ? res.now - sentAfter : NaN;
                        if (!replayExpired && age >= 0 && age <= SB_OP_REPLAY_SAFE_MS) {
                            lost.txOutcome = 'not-applied';
                            throw lost;
                        }
                        let witnessed = null;
                        try {
                            witnessed = typeof updateFn.txOutcomeWitness === 'function'
                                ? updateFn.txOutcomeWitness(exportVal(cloneCanonical(res.value === undefined ? null : res.value)), exportVal(cloneCanonical(base)))
                                : null;
                        } catch (e) {
                            witnessed = null;
                        }
                        if ((witnessed === 'applied' || witnessed === 'not-applied') && writeJournal && !advisory) {
                            try { writeJournal.remove(txScope, txTopic, opId); } catch (e) { hooks.onListenerError(e); }
                        }
                        if (witnessed === 'applied') {
                            notify();
                            return { committed: true, snapshot: new SbSnapshot(ref, cloneCanonical(next)), txOutcome: 'applied' };
                        }
                        lost.txOutcome = witnessed === 'not-applied' ? 'not-applied' : 'unknown';
                        if (lost.txOutcome === 'unknown' && !advisory) hooks.onTxOutcomeUnknown(path, txTopic);
                        throw lost;
                    }
                    base = res.value === undefined ? null : res.value;
                    if (path.length >= 2) putDocFromConflict(path, base);
                    continue;
                }
                throw firebaseLikeError('unknown', path, 'bad transaction response');
            }
            throw firebaseLikeError('maxretry', path, 'Transaction had too many retries');
        } catch (error) {
            if (queued && !decidesHere() && ownRows().length) Object.assign(error, { txOutcome: 'unknown', txServerUnread: true, noRetry: true });
            throw error;
        } finally {
            if (queued && decidesHere()) {
                for (const row of ownRows()) if (neverSentRow(row)) writeJournal.remove(txScope, txTopic, row.opId);
            }
            if (gate.opId) dropWrite(gate.opId);
            const i = pending.indexOf(gate);
            if (i !== -1) pending.splice(i, 1);
            release();
            if (outer) txDisconnectResolving.delete(outer);
            if (queued && !view.closed && view.authed && view.authScope === txScope && view.tenantTopic === txTopic && (view.sessionEpoch !== txEpoch || !admitted())) {
                requireCompanionRetry();
                requestSync();
            }
        }
    };
    outer = run();
    return outer;
}
