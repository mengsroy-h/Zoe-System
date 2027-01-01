import { sessionVerificationRequired } from '../core/session-verification';
import { rowOperationActive } from '../services/row-operation-lock';
import { flushPendingHistoryPatches } from '../services/history-write';
import { dataState, firebaseState, ztoState } from '../core/state';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds } from '../core/clock';
import { barcodeAbandonIsRipe, barcodeCloseIsRipe, itemAbandonRipeAt, itemHasRestoreMarkers, parseTimestampFromId } from './barcode';
import { collectedSettleHeld, runAutomaticCollectedCleanup } from './collected';
import { resumePickupIntents } from './pickup';
import { flushPendingRegistryReleases } from './registry';
import { ABANDON_AGE_MS } from './time-limits';
import { runEvidenceRetentionSweep } from '../services/evidence-retention';
import { armLateCommit, dbOp, dbOpStalled, LOCK_STALL_RELEASE_MS, settleLockWithin } from '../services/network';
import { beginTrashClaim, claimTrashBarcodes } from './trash-claim';
import { shopScopePending } from '../core/shop-scope';
import { pickupCleanupBatch, runServerPickupCleanup, serverPickupCleanupReady } from './pickup-cleanup-batch';
import { sweepScanRowClaims } from '../services/scan-row-claim';
import { releaseStaleClearHistoryClaim } from './clear-claim';
import { getManualZtoTrashMode, getShopZtoTrashMode } from '../services/lookup-mode';
import { abandonZtoSignedHolds, barcodeHoldMs, originProbeAvailable, originProbeHolds, ztoAbandonCleanupIsHeld } from '../core/app-calls';
import { clearStaleRestoreMarkers } from './restore-markers';
import { CLEANUP_JOURNAL_MAX, cleanupClaimJournaled, cleanupInFlight, clearCleanupJournalEntry, readCleanupJournal, releaseCleanupOperation } from './cleanup-journal';
import { runCleanupLedgerKeySweep } from './cleanup-ledger';
import { runAutomaticDeletedCleanup, settleLoneDeductions } from './trash-purge';
import { cleanupReadFailureTransient } from './cleanup-row';
import { quietFailure, quietly } from '../core/quiet';
import { cleanupCodesToClaim, openCleanupRun, prepareCleanupMove, proveCleanupCollected } from './cleanup-claim';
import { finishCleanup } from './cleanup-finish';
import type { BackendTransactionResult } from '../services/backend-types';
import type { ParcelBarcode, ParcelRow } from './parcel';
import type { CleanupFailure, CleanupHoldOf, CleanupOptions } from './cleanup-types';

export { trashRetentionMs } from './trash-reason';
export * from './cleanup-types';
export * from './cleanup-row';
export * from './cleanup-journal';
export * from './cleanup-ledger';
export * from './cleanup-trash-slot';
export * from './cleanup-collected';
export * from './cleanup-recovery';
export * from './trash-purge';

export const CLEANUP_SWEEP_BATCH = 8;

export const CLEANUP_SWEEP_YIELD_MS = 50;

export function runAutomaticCleanupRules(sweepLimit?: number) {
    if (!cleanupClockIsTrustworthy() || shopScopePending()) return;
    const mode = getShopZtoTrashMode();
    if (!mode) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const currentTime = bounds.lowerMs;
    const effectiveLimit = sweepLimit && typeof firebaseState.fb === 'object' && !!firebaseState.fb && firebaseState.fb.__supabase === true
        ? Math.min(sweepLimit, 2)
        : sweepLimit;
    const visited = effectiveLimit ? dataState.cleanupSweepVisited : null;
    let started = 0;
    const batchSdk = firebaseState.fb;
    const pickupBatch: ParcelRow[] = [];
    const batchPickups = !!batchSdk && batchSdk.__supabase === true && typeof batchSdk.cleanupPickupBatch === 'function';
    const batchReady = batchPickups && !pickupCleanupBatch.inFlight && serverPickupCleanupReady();
    const dispatchPickups = () => (pickupBatch.length ? runServerPickupCleanup(pickupBatch)
        : batchPickups && pickupCleanupBatch.inFlight ? pickupCleanupBatch.running : undefined);
    const probeReady = originProbeAvailable();

    for (const item of dataState.scanHistory) {
        if (rowOperationActive(item)) continue;
        if (!item.id || !Array.isArray(item.barcodes)) continue;
        if (visited) {
            if (visited.has(item.id)) continue;
            if (effectiveLimit && started >= effectiveLimit) {
                scheduleCleanupSweepContinuation();
                return dispatchPickups();
            }
            visited.add(item.id);
        }
        if (item.clearClaim) {
            releaseStaleClearHistoryClaim(item);
            continue;
        }
        if (itemHasRestoreMarkers(item)) {
            clearStaleRestoreMarkers(item);
            continue;
        }
        if (cleanupInFlight.has(item.id)) continue;
        const inFlight = cleanupInFlight.size;
        const itemTimestamp = item.createdAt || parseTimestampFromId(item.id) || currentTime;

        const originHold = originProbeHolds(item, itemTimestamp, currentTime, probeReady);
        const aged = !item.isClosed && currentTime - itemTimestamp > ABANDON_AGE_MS;
        const holdOf = aged ? memoBarcodeHold(item) : null;
        const signedHold = aged ? abandonZtoSignedHolds(item, itemTimestamp, currentTime, holdOf) : null;
        const held = signedHold && originHold.size ? new Set([...signedHold, ...originHold]) : signedHold || originHold;
        if (holdOf && signedHold && item.barcodes.some(b => barcodeAbandonIsRipe(b, itemTimestamp, currentTime, holdOf(b)) && !signedHold.has(b.code)) && !ztoAbandonCleanupIsHeld(itemAbandonRipeAt(item, itemTimestamp, currentTime, holdOf)) && item.barcodes.some(b => barcodeAbandonIsRipe(b, itemTimestamp, currentTime, holdOf(b)) && !held.has(b.code))) {
            claimAndCleanupItem(item.id, 'abandon', held.size ? { hold: Array.from(held) } : undefined);
        } else if (item.barcodes.some(b => b && b.isClosed && barcodeCloseIsRipe(b, currentTime, mode))) {
            if (!batchPickups) claimAndCleanupItem(item.id, 'close');
            else if (batchReady) pickupBatch.push(item);
            else if (!pickupCleanupBatch.inFlight) claimAndCleanupItem(item.id, 'close');
        }
        if (cleanupInFlight.size > inFlight) started++;
    }
    if (visited) visited.clear();
    return dispatchPickups();
}

export function memoBarcodeHold(item: ParcelRow): CleanupHoldOf {
    const seen = new Map<ParcelBarcode, number>();
    return (b) => {
        if (!b || b.isClosed) return ABANDON_AGE_MS;
        let holdMs = seen.get(b);
        if (holdMs === undefined) {
            holdMs = barcodeHoldMs(item, b);
            seen.set(b, holdMs);
        }
        return holdMs;
    };
}

export function scheduleCleanupSweepContinuation() {
    if (dataState.cleanupSweepTimer) return;
    dataState.cleanupSweepTimer = setTimeout(() => {
        dataState.cleanupSweepTimer = null;
        if (!firebaseState.db || !firebaseState.isDatabaseInitialized || firebaseState.dbListenersFailed) {
            dataState.cleanupSweepVisited.clear();
            return;
        }
        if (typeof ztoState.ztoListSyncInFlight === 'boolean' && ztoState.ztoListSyncInFlight) return;
        runAutomaticCleanupRules(CLEANUP_SWEEP_BATCH);
    }, CLEANUP_SWEEP_YIELD_MS);
}

export async function claimAndCleanupItem(id: string, reason: string, opts?: CleanupOptions) {
    if (sessionVerificationRequired()) return;
    const clock = captureClockOperation();
    if (!clock.current()) return;
    if (!firebaseState.db || !id || !/^[a-zA-Z0-9_-]+$/.test(id) || cleanupInFlight.has(id)) return;
    if (rowOperationActive(dataState.scanHistory.find(item => item.id === id))) return;
    if (reason === 'close' && collectedSettleHeld(id)) return;
    let journalFull = false;
    try { journalFull = cleanupInFlight.size + readCleanupJournal().length >= CLEANUP_JOURNAL_MAX; } catch (journalErr) { quietFailure('cleanup', journalErr); }
    if (journalFull) return;
    const cleanupMode = reason === 'close' ? getShopZtoTrashMode() : getManualZtoTrashMode();
    if (!cleanupMode) return;
    const trashClaim = beginTrashClaim(id, cleanupClaimJournaled);
    const run = openCleanupRun(id, reason, opts, clock, trashClaim.token, cleanupMode);
    let pendingCleanup = false;
    let cleanupFinishing = false;
    let claimSent = false;
    const releasePreparedClaim = () => releaseCleanupOperation(null, run.operation);
    const forgetUnmovedEntry = () => { if (run.entry && run.current()) clearCleanupJournalEntry(run.entry.trashItem.id, run.entry.trashItem); };
    const finishDurableCleanup = async (result: BackendTransactionResult<ParcelRow>) => {
        cleanupFinishing = true;
        const committed = !!(result && result.committed);
        if (committed) trashClaim.settle(true);
        try { return await finishCleanup(run, result); } finally { if (!committed) trashClaim.settle(false); releasePreparedClaim(); }
    };
    try {
        if (reason === 'close' && cleanupMode === 'palm' && !await proveCleanupCollected(run)) return;
        if (!clock.current()) return;
        await trashClaim.start();
        if (!clock.current()) return;
        claimSent = true;
        const claim = await claimTrashBarcodes(id, run.token, (item) => cleanupCodesToClaim(run, item));
        if (claim.state !== 'claimed' || !run.current() || !clock.current()) {
            if (claim.state === 'none' || claim.state === 'idle' || claim.state === 'busy') await trashClaim.settle(true);
            return;
        }
        const updater = claim.source ? await prepareCleanupMove(run, claim.source) : null;
        if (!updater) return;
        const claimSdk = firebaseState.fb;
        if (!claimSdk || !run.db) throw new TypeError('CLEANUP_CLAIM_BACKEND_MISSING');
        const cleanupTx = claimSdk.runTransaction(claimSdk.ref<ParcelRow>(run.db, `zoew_scan_history_cod_dod/${id}`), updater);
        let result;
        try {
            result = await dbOp(cleanupTx);
        } catch (txError) {
            if (dbOpStalled(txError)) {
                pendingCleanup = true;
                armLateCommit(cleanupTx, finishDurableCleanup, (lateErr: CleanupFailure, lateResult?: { committed?: boolean } | null) => {
                    if (lateErr && lateErr.txOutcome === 'not-applied' || !lateErr && lateResult?.committed === false) forgetUnmovedEntry();
                    trashClaim.settle(false);
                    releasePreparedClaim();
                }, 'claimAndCleanupItem ' + reason);
                return;
            }
            throw txError;
        }
        await settleLockWithin(finishDurableCleanup(result), LOCK_STALL_RELEASE_MS, 'claimAndCleanupItem ' + reason);
    } catch (e) {
        const failure = e as CleanupFailure;
        if (failure && failure.txOutcome === 'not-applied') {
            forgetUnmovedEntry();
            console.warn('Automatic cleanup transaction was not applied (disconnect) for', id);
        } else if (!claimSent) {
            console.warn('Automatic cleanup stopped before any write for', id, e);
            if (window.ZoeErrors && ZoeErrors && !cleanupReadFailureTransient(failure)) ZoeErrors.capture(e, { zone: 'data', context: 'Automatic cleanup stopped before any write' });
        } else {
            console.error('Automatic cleanup transaction failed for', id, e);
            if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(e, { zone: 'money', context: 'Automatic cleanup transaction failed for' });
        }
    } finally {
        releaseCleanupOperation(id, run.operation, true);
        if (!pendingCleanup) await trashClaim.settle(false);
        if (!pendingCleanup && !cleanupFinishing) releasePreparedClaim();
    }
}

export function runScheduledCleanup() {
    if (!firebaseState.db || !firebaseState.isDatabaseInitialized || firebaseState.dbListenersFailed) return;
    if (typeof ztoState.ztoListSyncInFlight === 'boolean' && ztoState.ztoListSyncInFlight) return;
    flushPendingRegistryReleases();
    if (firebaseState.isDatabaseConnected) flushPendingHistoryPatches();
    runAutomaticCleanupRules(CLEANUP_SWEEP_BATCH);
    runAutomaticDeletedCleanup();
    runCleanupLedgerKeySweep();
    void settleLoneDeductions();
    runAutomaticCollectedCleanup();
    resumePickupIntents();
    void runEvidenceRetentionSweep();
    const claimsDb = firebaseState.db;
    void sweepScanRowClaims(firebaseState.fb, claimsDb, () => cleanupClockIsTrustworthy() && !shopScopePending() && firebaseState.db === claimsDb).catch(quietly('cleanup'));
}
