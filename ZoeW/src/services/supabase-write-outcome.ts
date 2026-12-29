import { canonicalJson, firebaseLikeError } from './supabase-rtdb-nodes';
import type { DocView } from './supabase-doc-view';
import type { LiveState } from './supabase-live';
import type { RecoveryState } from './supabase-write-recovery';
import type { SupabaseSync } from './supabase-sync';
import type { PendingWrite, SupabaseHooks, SupabaseRules } from './supabase-types';
import type { WriteJournalRow } from './write-journal';
import { must } from '../core/check';

export type QueuedWrite = PendingWrite & { scope: string; topic: string; path: string[]; purge: boolean; opId: string; epoch: number; lostAttempts: number; journalRow?: WriteJournalRow; uncertain?: boolean; sentAfter?: number };

export type WriteOutcomeTools = Pick<DocView, 'notify'> & Pick<SupabaseSync, 'requestSync'> & {
    cancelJournalRow: (row: WriteJournalRow | null | undefined) => boolean;
    retireUnproven: (row: WriteJournalRow) => string;
    settleWrite: (w: PendingWrite) => void;
};

export function createWriteOutcome(live: LiveState, w: QueuedWrite, reject: (error: unknown) => void, hooks: SupabaseHooks, writeJournal: SupabaseRules['writeJournal'] | null, recovery: RecoveryState, tools: WriteOutcomeTools) {
    const { cancelJournalRow, retireUnproven, settleWrite, notify, requestSync } = tools;

    const refuseQueued = (error: unknown) => {
        if (!cancelJournalRow(w.journalRow) && live.authScope === w.scope && live.tenantTopic === w.topic) {
            recovery.block();
            Object.assign(error as object, { txOutcome: 'unknown', noRetry: true });
            recovery.report();
        }
        settleWrite(w);
        notify();
        reject(error);
    };
    const stopUnverifiedWrite = () => {
        const error = Object.assign(firebaseLikeError('write_recovery_pending', w.path), { txOutcome: 'unknown', noRetry: true });
        settleWrite(w); notify(); reject(error);
    };
    const holdUnknown = () => {
        let owned = '';
        if (writeJournal) {
            try {
                const row = writeJournal.list(w.scope, w.topic).find((x) => x.opId === w.opId);
                owned = row ? retireUnproven(row) : '';
                if (row && !owned) writeJournal.put(Object.assign({}, row, { stage: 'unresolved', uncertain: true }));
            } catch (e) { hooks.onListenerError(e); }
        }
        settleWrite(w);
        if (live.authScope === w.scope && live.tenantTopic === w.topic) {
            if (!owned) {
                recovery.block();
                recovery.forget();
                recovery.report();
            }
            if (typeof hooks.onTxOutcomeUnknown === 'function') hooks.onTxOutcomeUnknown(w.path, w.topic);
        }
        const error = firebaseLikeError('write_recovery_pending', w.path);
        error.txOutcome = 'unknown';
        reject(error);
        notify();
        requestSync();
    };
    const refreshRetainedWrite = () => {
        if (!writeJournal) return null;
        let retained: WriteJournalRow | undefined;
        try { retained = writeJournal.list(w.scope, w.topic).find((row) => row.opId === w.opId); }
        catch (e) { holdUnknown(); return false; }
        if (!retained || retained.discarded === true) { stopUnverifiedWrite(); return false; }
        if (retained.stage === 'unresolved' || retained.awaitingRecovery === true || w.purge && (retained.writeProtocol !== 3
            || retained.purgeHash !== must(w.journalRow, 'journalRow').purgeHash || canonicalJson(retained.ops) !== canonicalJson(w.ops))) { holdUnknown(); return false; }
        if (retained.uncertain === true || retained.stage === 'sent' || retained.stage === 'cancelled') {
            w.uncertain = true;
            w.sentAfter = retained.sentAfter;
        }
        return canonicalJson([retained.stage, retained.uncertain === true, retained.sentAfter]);
    };

    return { refuseQueued, stopUnverifiedWrite, holdUnknown, refreshRetainedWrite };
}
