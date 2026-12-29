export { INVALID_KEY_RE, isValidKey, nameCompare, tryParseInt, utf8Length } from '../core/rtdb-key';
import { SB_POLL_FALLBACK_MS, SB_PULL_PAGE, SB_RETRY_STEPS_MS, SB_RPC_TIMEOUT_MS, SB_SERVER_SAMPLE_MAX_RTT_MS } from './supabase-limits';
export * from './supabase-limits';
import { SbNetworkError, SbRef, assertWritable, canonicalJson, parsePath } from './supabase-rtdb-nodes';
export * from './supabase-rtdb-nodes';
export { SB_PURGE_REFUSAL_PROOFS, SB_REPLAY_REFUSAL_PROOFS, sbPlainCasRow, sbPurgeRefusalProvesUnsent, sbReplayRefusalProvesUnsent } from './supabase-refusals';
import { rpcFailureToError } from './supabase-refusals';
import { createWriteSlot } from './supabase-write-slot';
export { SB_WRITE_SLOT_AGING_MS } from './supabase-write-slot';
import { createServerClock } from './supabase-server-clock';
export { SB_CLOCK_SKEW_WARN_MS, SB_SERVER_NOW_FRESH_MS } from './supabase-server-clock';
import { createDocsCacheLink } from './supabase-docs-cache-link';
export { SB_DOCS_CACHE_FIRST_SAVE_MS, SB_DOCS_CACHE_LOAD_MAX_MS, SB_DOCS_CACHE_MIN_INTERVAL_MS } from './supabase-docs-cache-link';
import { createRealtimeLink } from './supabase-realtime-link';
export { SB_REALTIME_RETRY_STEPS_MS, SB_SELF_ECHO_GRACE_MS } from './supabase-realtime-link';
import { createBatchRpc } from './supabase-batch-rpc';
import { createCompanionRows } from './supabase-companion';
import { attachDbReads } from './supabase-db-reads';
import { attachDbRecovery, attachDbSession } from './supabase-db-session';
import { attachDbWrites } from './supabase-db-writes';
import { createDocView } from './supabase-doc-view';
import { createJournalRpc } from './supabase-journal-rpc';
import { createLiveState } from './supabase-live';
import { createPickupResetRpc } from './supabase-pickup-reset-rpc';
import { createPurgeRpc } from './supabase-purge-rpc';
import { createSessionWait } from './supabase-session-wait';
import { createSync } from './supabase-sync';
import { runTransaction } from './supabase-transaction';
import { createWriteLocks } from './supabase-write-locks';
import { createWriteQueue } from './supabase-write-queue';
import { createRecoveryState, recoverWrites } from './supabase-write-recovery';
import type { BackendTransactionResult } from './backend-types';
import type { TransactionUpdater } from './supabase-transaction';
import type { PendingWrite, SbNode, SupabaseDatabase, SupabaseDatabaseOptions, SupabaseHooks, SupabaseReference, SupabaseRules, SupabaseTransport } from './supabase-types';

function checkedRules(opt: SupabaseDatabaseOptions) {
    const ledgerRules = opt.ledgerCompanion && typeof opt.ledgerCompanion.state === 'function' && typeof opt.ledgerCompanion.witness === 'function'
        && typeof opt.ledgerCompanion.update === 'function' ? opt.ledgerCompanion : null;
    const purgeRules = opt.registryPurge && typeof opt.registryPurge.intent === 'function' && typeof opt.registryPurge.hash === 'function'
        ? opt.registryPurge : null;
    const pickupResetRules = opt.pickupReset && typeof opt.pickupReset.boundReceipt === 'function'
        && typeof opt.pickupReset.receiptMatches === 'function' && typeof opt.pickupReset.cas === 'function' ? opt.pickupReset : null;
    const unprovenOwner: NonNullable<SupabaseRules['unprovenWrite']> = typeof opt.unprovenWrite === 'function' ? opt.unprovenWrite : () => '';
    return { ledgerRules, purgeRules, pickupResetRules, unprovenOwner };
}

export function createSupabaseDatabase(transport: SupabaseTransport, hooks: SupabaseHooks, options?: SupabaseDatabaseOptions | null): SupabaseDatabase {
    const opt: SupabaseDatabaseOptions = options || {};
    const rpcTimeoutMs = opt.rpcTimeoutMs || SB_RPC_TIMEOUT_MS;
    const retrySteps = opt.retryStepsMs || SB_RETRY_STEPS_MS;
    const pollFallbackMs = opt.pollFallbackMs || SB_POLL_FALLBACK_MS;
    const pullPage = opt.pullPage || SB_PULL_PAGE;
    const writeJournal = opt.writeJournal || null;
    const { ledgerRules, purgeRules, pickupResetRules, unprovenOwner } = checkedRules(opt);
    const live = createLiveState(opt.deltaPull === true);
    const db = { _sb: true } as SupabaseDatabase;
    const pending: PendingWrite[] = [];
    const recovery = createRecoveryState(hooks);
    const requestSync = () => sync.requestSync();
    const clock = createServerClock(SB_SERVER_SAMPLE_MAX_RTT_MS, hooks, () => docs.fireInfo());
    const docs = createDocView(live, pending, hooks, clock, requestSync);
    const wait = createSessionWait(live, hooks, writeJournal, recovery);
    const locks = createWriteLocks(live);
    const slot = createWriteSlot((epoch) => !live.closed && epoch === live.sessionEpoch, () => new SbNetworkError('local session closed', true));
    const realtime = createRealtimeLink(transport, live, requestSync, () => sync.schedulePoll());
    const cache = createDocsCacheLink(opt, Object.assign(live, { server: docs.server }));
    const rows = createCompanionRows(db, hooks, writeJournal, ledgerRules, docs.serverValueAt);
    const rpc = createJournalRpc(live, transport, hooks, writeJournal, rpcTimeoutMs, { ...rows, ...clock, ...slot, ...wait, ...realtime });
    const purge = createPurgeRpc(live, writeJournal, purgeRules, { ...clock, ...wait, rpc });
    const sync = createSync(live, transport, hooks, { rpcTimeoutMs, retrySteps, pollFallbackMs, pullPage },
        { ...docs, ...cache, ...wait, ...realtime, rpc, recoverPendingWrites: () => recoverWrites(live, recovery, recoveryTools) });
    const queue = createWriteQueue(live, pending, hooks, writeJournal, recovery, { purgeRules, unprovenOwner, retrySteps },
        { ...sync, ...docs, ...wait, ...locks, ...clock, ...purge, rpc });

    db.ref = <T>(path?: string): SupabaseReference<T> => {
        if (path === undefined) return new SbRef(db, []);
        if (typeof path !== 'string' || !path.length) throw new Error('Invalid path "' + path + '": paths must be non-empty strings');
        const info = path.match(/^\/*\.info(\/|$)/);
        if (info) return new SbRef(db, ['.info'].concat(parsePath(path.slice(info[0].length))));
        return new SbRef(db, parsePath(path));
    };

    db.onValue = docs.onValue;
    db.off = docs.off;
    attachDbReads(db, live, transport, { ...docs, ...sync, ...clock, rpc });

    const { findBarcodeHolders, commitScanOperations, cleanupPickupBatch } = createBatchRpc(live, { ...wait, ...sync, ...docs, rpc, rpcFailureToError });
    db.findBarcodeHolders = findBarcodeHolders as SupabaseDatabase['findBarcodeHolders'];
    db.commitScanOperations = commitScanOperations as SupabaseDatabase['commitScanOperations'];
    db.cleanupPickupBatch = cleanupPickupBatch as SupabaseDatabase['cleanupPickupBatch'];

    attachDbWrites(db, purgeRules, { ...queue, ...purge });

    const { executePickupReset, pickupResetStatus } = createPickupResetRpc(db, live, { ...wait, ...queue, ...clock, ...sync, ...docs, rpc, pending }, pickupResetRules, hooks);
    db.executePickupReset = executePickupReset as unknown as SupabaseDatabase['executePickupReset'];
    db.pickupResetStatus = pickupResetStatus as unknown as SupabaseDatabase['pickupResetStatus'];

    const recoveryTools = { ...wait, ...queue, ...locks, ...purge, ...clock, ...rows, ...sync, hooks, writeJournal, purgeRules, rpc };
    const transactionTools = {
        ...queue, ...wait, ...rows, ...locks, ...sync, ...docs, ...clock, db, hooks, writeJournal, ledgerRules, retrySteps, pending, rpc, assertWritable, rpcFailureToError,
        requireCompanionRetry: recovery.requireRetry,
        putDocFromConflict: (path: string[], value: SbNode) => {
            if (path.length !== 2) return;
            const entry = docs.server.get(path[0])?.get(path[1]);
            if (entry && canonicalJson(entry.v) !== canonicalJson(value)) requestSync();
        }
    };
    db.runTransaction = <T>(ref: SupabaseReference<T>, updateFn: (value: NoInfer<T> | null) => NoInfer<T> | null | undefined) =>
        runTransaction(live, transactionTools, ref, updateFn as TransactionUpdater) as Promise<BackendTransactionResult<T>>;

    const sessionTools = { ...docs, ...sync, ...wait, ...cache, ...realtime, ...clock, ...locks, ...queue, ...slot };
    attachDbSession(db, live, pending, hooks, writeJournal, recovery, sessionTools);
    attachDbRecovery(db, live, pending, writeJournal, recovery, sessionTools);
    return db;
}
