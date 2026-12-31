import { sessionVerificationRequired } from '../core/session-verification';
import { captureConnectionOperation } from '../services/connection-flow';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { rowOperationActive } from '../services/row-operation-lock';
import { flushPendingHistoryPatches } from '../services/history-write';
import type { BackendTransactionResult } from '../services/backend-types';
import type { ParcelBarcode, ParcelRow } from './parcel';
import { dataState, firebaseState, ztoState } from '../core/state';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds, getServerNow } from '../core/clock';
import { settleRowCloseState, stripTrashClaim, barcodeAbandonIsRipe, barcodeCloseIsRipe, barcodeReturnCounts, itemAbandonRipeAt, barcodeEntriesOf, cloneRestoreItem, itemHasRestoreMarkers, normalizeBarcodesOf, parseTimestampFromId, stampTrashPolicy, stripHistoryOnlyMarkers, recalcItemMoneyFromBarcodes } from './barcode';
import { collectedDayOfStamp, collectedMarkValueOf, collectedRetentionCutoffKey, collectedSettleHeld, runAutomaticCollectedCleanup } from './collected';
import { pickupBarcodeKey } from './pickup-marks';
import { resumePickupIntents } from './pickup';
import { flushPendingRegistryReleases } from './registry';
import { ABANDON_AGE_MS, TRASH_WRITE_SLOW_NOTICE_MS } from './time-limits';
import { runEvidenceRetentionSweep } from '../services/evidence-retention';
import { LOCK_STALL_RELEASE_MS, armLateCommit, dbOp, dbOpStalled, notifyIfSlow, retryAsync, settleLockWithin } from '../services/network';
import { beginTrashClaim, claimTrashBarcodes, trashClaimHeldByOther, trashClaimOwned, trashMoveWitness } from './trash-claim';
import { shopScopePending } from '../core/shop-scope';
import { pickupCleanupBatch, runServerPickupCleanup, serverPickupCleanupReady } from './pickup-cleanup-batch';
import { sweepScanRowClaims } from '../services/scan-row-claim';
import { readRestoreServerNode } from '../services/server-node';
import { releaseStaleClearHistoryClaim } from './clear-claim';
import { getManualZtoTrashMode, getShopZtoTrashMode } from '../services/lookup-mode';
import { barcodeHoldMs, originProbeAvailable, originProbeHolds, ztoAbandonCleanupIsHeld, abandonZtoSignedHolds, tellMoneyOutcome } from '../core/app-calls';
import { clearStaleRestoreMarkers } from './restore-markers';
import type { CleanupRow, ClaimedParcel, ClaimedTrash, CleanupBarcode, CleanupHoldOf, CleanupFailure, CleanupUpdater, CleanupOptions, CleanupJournalEntry } from './cleanup-types';
import { cleanupInFlight, beginCleanupOperation, releaseCleanupOperation, CLEANUP_JOURNAL_MAX, CLEANUP_STAGE_FLIP, CLEANUP_STAGE_SLOT, readCleanupJournal, noteCleanupJournalEntry, markCleanupJournalStage, patchCleanupJournalEntry, clearCleanupJournalEntry, markCleanupJournalLive, cleanupClaimJournaled } from './cleanup-journal';
import { deductCleanupRevenue, settleCleanupDeduction, runCleanupLedgerKeySweep } from './cleanup-ledger';
import { restoreClaimedItemToScanHistory, awaitReturnedItem, prepareCleanupTrashGeneration, claimCleanupTrashSlot, trashPartner, showTrashCopy, trashSendTracker, prepareCleanupClaim } from './cleanup-trash-slot';
import { runAutomaticDeletedCleanup, settleLoneDeductions } from './trash-purge';
import { cleanupAdmissionMatches, cleanupPartialTrashId, cleanupScanDateOf, cleanupReadFailureTransient } from './cleanup-row';
import { quietFailure, quietly } from '../core/quiet';
import { roundMoney } from '../core/money';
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
        let itemTimestamp = item.createdAt || parseTimestampFromId(item.id) || currentTime;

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

type CleanupMove = { trashItem: ClaimedTrash; revenue: { scanDate: string; cod?: number | undefined; dod?: number | undefined; count: number } | null };

function cleanupMoveOf(id: string, reason: string, claimedWhole: ClaimedParcel | null, claimedPartial: ClaimedParcel | null, preparedEntry: CleanupJournalEntry | null, cleanupMode: string): CleanupMove {
    let trashItem: ClaimedTrash;
    let revenue: CleanupMove['revenue'] = null;
    if (claimedPartial) {
        const partialIsPickup = reason !== 'abandon';
        trashItem = { ...claimedPartial, id: cleanupPartialTrashId(id, reason, claimedPartial) };
        trashItem.barcodes = trashItem.barcodes.map(b => partialIsPickup ? ({ ...b, isFromDeletion: true }) : ({ ...b,
            cod: roundMoney(parseFloat(b.cod) || 0),
            dod: roundMoney(parseFloat(b.dod) || 0),
            isDeducted: false, isFromDeletion: false }));
        trashItem.count = trashItem.barcodes.length;
        recalcItemMoneyFromBarcodes(trashItem);
        trashItem.barcode = trashItem.barcodes[0]?.code;
        trashItem.deletedAt = getServerNow();
        if (partialIsPickup) {
            trashItem.isClosed = true;
            trashItem.closedAt = trashItem.barcodes.reduce((latest, b) => Math.max(latest, parseFloat(b.closedAt) || 0), 0) || getServerNow();
            trashItem.isFromDeletion = true;
            trashItem.trashReason = 'pickup';
        } else {
            trashItem.isClosed = false;
            delete trashItem.closedAt;
            trashItem.isFromDeletion = false;
            trashItem.trashReason = 'returned';
            revenue = { scanDate: cleanupScanDateOf(trashItem), cod: trashItem.cod, dod: trashItem.dod, count: trashItem.count };
        }
    } else {
        trashItem = { ...claimedWhole, id } as ClaimedTrash;
        trashItem.deletedAt = getServerNow();

        if (reason === 'abandon') {
            trashItem.isFromDeletion = false;
            trashItem.trashReason = 'returned';
            trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b,
                cod: roundMoney(parseFloat(b.cod) || 0),
                dod: roundMoney(parseFloat(b.dod) || 0),
                isDeducted: false, isFromDeletion: false }));
            recalcItemMoneyFromBarcodes(trashItem);
            revenue = { scanDate: cleanupScanDateOf(trashItem), cod: roundMoney(parseFloat(trashItem.cod) || 0),
                dod: roundMoney(parseFloat(trashItem.dod) || 0), count: trashItem.barcodes.length };
        } else {
            trashItem.isFromDeletion = true;
            trashItem.trashReason = 'pickup';
            trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b, isFromDeletion: true }));
        }
    }

    stripHistoryOnlyMarkers(trashItem);
    if (preparedEntry) { trashItem.id = preparedEntry.trashItem.id; trashItem.deletedAt = preparedEntry.trashItem.deletedAt; trashItem.trashGeneration = preparedEntry.trashItem.trashGeneration; }
    stampTrashPolicy(trashItem, preparedEntry?.trashItem.trashMode || cleanupMode);
    return { trashItem, revenue };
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
    const claimToken = trashClaim.token;
    const operation = beginCleanupOperation(id, claimToken);
    const generationOwner = captureTrashGenerationOwner();
    const cleanupDb = firebaseState.db;
    const cleanupGeneration = firebaseState.authGeneration;
    const cleanupIsCurrent = () => trashGenerationOwnerCurrent(generationOwner) && firebaseState.db === cleanupDb && firebaseState.authGeneration === cleanupGeneration;
    const noteCleanupSessionSwitch = (step: string, trashId: string | null | undefined) => {
        if (trashId && operation) { try { patchCleanupJournalEntry(trashId, { switchReported: true }, preparedEntry?.trashItem, operation.scope); } catch (journalErr) { quietFailure('cleanup', journalErr); } }
        if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Cleanup stopped after a database switch'), { zone: 'money', context: 'claimAndCleanupItem session switch ' + step, itemId: id, reason });
    };

    let claimedWhole: ClaimedParcel | null = null;
    let claimedPartial: ClaimedParcel | null = null;
    const forced = reason === 'abandon' && opts && Array.isArray(opts.codes) ? new Set(opts.codes) : null;
    const forcedAt = forced && opts?.returnedAt instanceof Map ? opts.returnedAt : null;
    const held = reason === 'abandon' && !forced && opts && Array.isArray(opts.hold) ? new Set(opts.hold) : null;
    let claimPhase = true;
    const collectedReady = new Map<string | undefined, string>();
    const collectedBasis = (item: CleanupRow, barcode: CleanupBarcode) => JSON.stringify([item?.scanDate, item?.createdAt ?? 0, barcode?.code, barcode?.createdAt ?? 0,
        barcode?.scanIntent ?? null, barcode?.restoredAt ?? null, barcode?.closedAt ?? null, barcode?.cod, barcode?.dod, barcode?.isClosed, barcode?.isDeducted ?? false]);
    const collectedAllows = (item: CleanupRow, barcode: CleanupBarcode) => reason !== 'close' || cleanupMode !== 'palm' || collectedReady.get(barcode?.code) === collectedBasis(item, barcode);
    const claimedNow = (): ClaimedParcel | null => claimedWhole || claimedPartial;
    const claimable = (b: CleanupBarcode) => (claimPhase ? !trashClaimHeldByOther(b, claimToken, getServerNow()) : trashClaimOwned(b, claimToken, getServerNow()));
    const cleanupUpdater = (currentItem: ParcelRow | null): ParcelRow | null | undefined => {
        claimedWhole = null;
        claimedPartial = null;
        if (!clock.current()) return;
        const bounds = getServerClockBounds();
        if (!bounds) return;
        const ageNow = bounds.lowerMs;
        if (!currentItem) return currentItem;
        if (rowOperationActive(currentItem)) return;
        if (currentItem.clearClaim) return currentItem;
        if (itemHasRestoreMarkers(currentItem)) return;
        normalizeBarcodesOf(currentItem);
        const ts = currentItem.createdAt || parseTimestampFromId(id) || getServerNow();

        if (reason === 'abandon') {
            if (currentItem.isClosed || (!forced && (ageNow - ts) <= ABANDON_AGE_MS)) return currentItem;

            if (currentItem.barcodes && Array.isArray(currentItem.barcodes) && currentItem.barcodes.length) {
                const staleOpen = currentItem.barcodes.filter(b => (forced
                    ? !!b && !b.isClosed && forced.has(b.code) && (!forcedAt || barcodeReturnCounts(b, currentItem.createdAt, forcedAt.get(b.code)))
                    : barcodeAbandonIsRipe(b, ts, ageNow, barcodeHoldMs(currentItem, b)) && !(held && held.has(b.code))) && claimable(b));
                const staleSet = new Set(staleOpen);
                const stillActive = currentItem.barcodes.filter(b => !staleSet.has(b));
                if (staleOpen.length === 0) return currentItem;

                if (stillActive.length === 0) {
                    claimedWhole = currentItem as ClaimedParcel;
                    return null;
                }

                claimedPartial = { ...currentItem, barcodes: staleOpen };
                const updated = { ...currentItem, barcodes: stillActive };
                updated.count = stillActive.length;
                recalcItemMoneyFromBarcodes(updated);
                updated.barcode = stillActive[0]?.code;
                return settleRowCloseState(updated, getServerNow);
            }

            return currentItem;
        } else {
            if (currentItem.barcodes && Array.isArray(currentItem.barcodes) && currentItem.barcodes.length) {
                const ripeClosed = currentItem.barcodes.filter(b => barcodeCloseIsRipe(b, ageNow, cleanupMode) && claimable(b) && collectedAllows(currentItem, b));
                if (ripeClosed.length === 0) return undefined;

                const keptBarcodes = currentItem.barcodes.filter(b => !ripeClosed.includes(b));
                if (keptBarcodes.length === 0) {
                    claimedWhole = currentItem as ClaimedParcel;
                    return null;
                }

                claimedPartial = { ...currentItem, barcodes: ripeClosed };
                const updated = { ...currentItem, barcodes: keptBarcodes };
                updated.count = keptBarcodes.length;
                recalcItemMoneyFromBarcodes(updated);
                updated.barcode = keptBarcodes[0]?.code;
                return settleRowCloseState(updated, getServerNow);
            }

            return currentItem;
        }
    };
    let plannedSource: ParcelRow | null = null;
    let plannedSelection: ParcelRow | null = null;
    let preparedEntry: CleanupJournalEntry | null = null;
    let pendingCleanup = false;
    let cleanupFinishing = false;
    let claimSent = false;
    const releasePreparedClaim = () => releaseCleanupOperation(null, operation);
    const settleClaim = trashClaim.settle;
    const durableCleanupUpdater: CleanupUpdater = (currentItem) => {
        claimedWhole = null;
        claimedPartial = null;
        if (!cleanupIsCurrent()) { noteCleanupSessionSwitch('claim', preparedEntry && preparedEntry.trashItem.id); return; }
        if (!clock.current()) return;
        if ((reason === 'close' ? getShopZtoTrashMode() : getManualZtoTrashMode()) !== cleanupMode) return;
        if (!cleanupAdmissionMatches(plannedSource, currentItem)) { claimedWhole = null; claimedPartial = null; return; }
        claimPhase = false;
        let next = cleanupUpdater(currentItem);
        const claimed = claimedNow();
        if (claimed) {
            if (!cleanupAdmissionMatches(plannedSelection, claimed)) { claimedWhole = null; claimedPartial = null; return; }
            barcodeEntriesOf(claimed.barcodes).forEach(({ barcode }) => stripTrashClaim(barcode));
        }
        const kept = next === undefined ? currentItem : next;
        const ours = kept ? barcodeEntriesOf(kept.barcodes).filter(({ barcode }) => barcode && barcode.trashClaim === claimToken) : [];
        if (ours.length) {
            ours.forEach(({ barcode }) => stripTrashClaim(barcode));
            if (next === undefined) next = currentItem;
        }
        return next;
    };
    durableCleanupUpdater.txOutcomeWitness = trashMoveWitness(claimToken, () => barcodeEntriesOf(claimedNow()?.barcodes).map(({ barcode }) => barcode));
    const moveOf = () => cleanupMoveOf(id, reason, claimedWhole, claimedPartial, preparedEntry, cleanupMode);
    let landedMove: CleanupMove | null = null;
    const finishCleanup = async (result: BackendTransactionResult<ParcelRow>) => {
        if (!result.committed || (!claimedWhole && !claimedPartial)) {
            if (!cleanupIsCurrent()) return;
            if (preparedEntry) clearCleanupJournalEntry(preparedEntry.trashItem.id, preparedEntry.trashItem);
            return;
        }
        if (!cleanupIsCurrent()) {
            noteCleanupSessionSwitch('claim', preparedEntry && preparedEntry.trashItem.id);
            return;
        }

        const landed = result.partner === true;
        const { trashItem, revenue } = landed && landedMove || moveOf();
        try { markCleanupJournalLive(trashItem.id, operation); } catch (liveErr) { quietFailure('cleanup', liveErr); }
        try {
            noteCleanupJournalEntry({
                id: id,
                reason: reason,
                ...(preparedEntry?.journalId ? { journalId: preparedEntry.journalId } : {}),
                ...(preparedEntry?.claim ? { claim: preparedEntry.claim } : {}),
                journalAt: getServerNow(),
                stage: CLEANUP_STAGE_SLOT,
                trashItem: trashItem,
                revenue,
                ...(preparedEntry && Number.isSafeInteger(preparedEntry.pickupResetEpoch) ? { pickupDate: preparedEntry.pickupDate, pickupResetEpoch: preparedEntry.pickupResetEpoch, pickupUid: preparedEntry.pickupUid } : {})
            });
        } catch (journalErr) {
            console.error('Cleanup journal write failed', journalErr);
        }

        try {
            showTrashCopy(trashItem, landed);
            let trashSaved = landed;
            let trashElsewhere = false;
            const trashSend = trashSendTracker();
            const writeTrash = () => (cleanupIsCurrent() ? trashSend.claim(claimCleanupTrashSlot(trashItem, false, operation, generationOwner)) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true })))
                .then((claimed) => { trashElsewhere = !claimed; });
            if (!landed) await notifyIfSlow(retryAsync(writeTrash, 4, 1500, captureConnectionOperation()),
                TRASH_WRITE_SLOW_NOTICE_MS,
                "⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងរក្សាទុកការសម្អាតស្វ័យប្រវត្តិ… សូមកុំបិទ App។", TRASH_WRITE_SLOW_NOTICE_MS * 4).then(() => {
                trashSaved = true;
            }).catch(async (trashErr: CleanupFailure) => {
                const staleIdx = dataState.deletedItems.findIndex(i => i.id === trashItem.id);
                if (staleIdx !== -1) dataState.deletedItems.splice(staleIdx, 1);
                console.error('Trash write permanently failed for automatic cleanup of', id, trashErr);
                if (!cleanupIsCurrent()) {
                    noteCleanupSessionSwitch('trash', trashItem.id);
                    return;
                }
                if (trashSend.holds(trashErr)) {
                    if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Cleanup trash held after the history row was deleted'), { zone: 'money', context: 'claimAndCleanupItem trash held', itemId: id, reason, cause: trashErr?.message });
                    tellMoneyOutcome({ kind: 'cleanup-waiting' });
                    return;
                }
                if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(trashErr, { zone: 'money', context: 'claimAndCleanupItem trash write failed after retries', itemId: id, reason });

                try {
                    await restoreClaimedItemToScanHistory(id, claimedWhole, claimedPartial);
                    try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) { quietFailure('cleanup', journalErr); }
                } catch (restoreErr) {
                    if (awaitReturnedItem(restoreErr as CleanupFailure, trashItem, cleanupIsCurrent, () => {}, 'claimAndCleanupItem')) return;
                    console.error('Failed to restore item to scan history after trash write failure for', id, restoreErr);
                    if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(restoreErr, { zone: 'money', context: 'claimAndCleanupItem restore-after-trash-failure also failed', itemId: id, reason });
                    tellMoneyOutcome({ kind: 'cleanup-at-risk', itemId: id });
                }
            });
            if (!trashSaved) return;
            if (!cleanupIsCurrent()) {
                noteCleanupSessionSwitch('trash', trashItem.id);
                return;
            }
            if (trashElsewhere) {
                const dupIdx = dataState.deletedItems.findIndex(i => i.id === trashItem.id);
                if (dupIdx !== -1) dataState.deletedItems.splice(dupIdx, 1);
                try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) { quietFailure('cleanup', journalErr); }
                return;
            }
            if (!revenue) {
                try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) { quietFailure('cleanup', journalErr); }
                return;
            }
            const deduction = await deductCleanupRevenue(id, trashItem, revenue);
            if (deduction === 'stale' || !cleanupIsCurrent()) {
                noteCleanupSessionSwitch('ledger', trashItem.id);
                return;
            }
            if (deduction === 'deducted') {
                try { markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_FLIP, trashItem); } catch (journalErr) { quietFailure('cleanup', journalErr); }
                const settled = await settleCleanupDeduction(trashItem);
                if (!settled) return;
            } else {
                if (deduction === 'unread') console.warn('Automatic cleanup ledger read deferred until the network returns', id);
                else if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Automatic cleanup revenue awaits confirmation'), { zone: 'money', context: 'claimAndCleanupItem ledger ' + deduction, itemId: id, reason });
                tellMoneyOutcome({ kind: 'cleanup-money-pending' });
                return;
            }
            try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) { quietFailure('cleanup', journalErr); }
        } finally {
            try { releaseCleanupOperation(null, operation); } catch (liveErr) { quietFailure('cleanup', liveErr); }
        }
    };
    const finishDurableCleanup = async (result: BackendTransactionResult<ParcelRow>) => {
        cleanupFinishing = true;
        const committed = !!(result && result.committed);
        if (committed) settleClaim(true);
        try { return await finishCleanup(result); } finally { if (!committed) settleClaim(false); releasePreparedClaim(); }
    };
    try {
        if (reason === 'close' && cleanupMode === 'palm') {
            if (!generationOwner || !cleanupClockIsTrustworthy()) return;
            const source = await readRestoreServerNode(generationOwner.sdk, cleanupDb, `zoew_scan_history_cod_dod/${id}`);
            if (!cleanupIsCurrent() || !source || rowOperationActive(source)) return;
            const bounds = getServerClockBounds();
            if (!bounds) return;
            const cutoff = collectedRetentionCutoffKey(bounds.lowerMs);
            await dbOp(Promise.all(barcodeEntriesOf(source.barcodes).map(async ({ barcode }) => {
                if (!barcodeCloseIsRipe(barcode, bounds.lowerMs, cleanupMode)) return;
                const day = collectedDayOfStamp(barcode.closedAt), key = pickupBarcodeKey(barcode.code);
                if (!day || !key) return;
                const basis = collectedBasis(source, barcode);
                if (day < cutoff) { collectedReady.set(barcode.code, basis); return; }
                const actual = await readRestoreServerNode(generationOwner.sdk, cleanupDb, `zoew_daily_collected_cod_dod/${day}/${key}`);
                const expected = collectedMarkValueOf(barcode);
                if (cleanupIsCurrent() && actual && typeof actual === 'object' && !Array.isArray(actual)
                    && Object.keys(actual).length === 2 && actual.c === expected.c && actual.d === expected.d) collectedReady.set(barcode.code, basis);
            })));
            if (!cleanupIsCurrent() || !collectedReady.size) return;
        }
        if (!clock.current()) return;
        await trashClaim.start();
        if (!clock.current()) return;
        claimSent = true;
        const claim = await claimTrashBarcodes(id, claimToken, (item) => {
            if ((reason === 'close' ? getShopZtoTrashMode() : getManualZtoTrashMode()) !== cleanupMode) return [];
            claimPhase = true;
            cleanupUpdater(JSON.parse(JSON.stringify(item)));
            const target = claimedNow();
            claimedWhole = null;
            claimedPartial = null;
            return target ? barcodeEntriesOf(target.barcodes).map(({ barcode }) => barcode.code) : [];
        });
        if (claim.state !== 'claimed' || !cleanupIsCurrent() || !clock.current()) {
            if (claim.state === 'none' || claim.state === 'idle' || claim.state === 'busy') await settleClaim(true);
            return;
        }
        if (!claim.source || !generationOwner) return;
        plannedSource = cloneRestoreItem(claim.source);
        claimPhase = false;
        cleanupUpdater(cloneRestoreItem(plannedSource));
        plannedSelection = cloneRestoreItem(claimedNow());
        if (!plannedSelection) return;
        const plannedId = claimedPartial ? cleanupPartialTrashId(id, reason, claimedPartial) : id;
        const plannedReason = reason === 'abandon' ? 'returned' : reason === 'remove' ? 'remove' : 'pickup';
        if (!await prepareCleanupTrashGeneration({ ...plannedSelection, id: plannedId, trashReason: plannedReason }, operation, generationOwner) || !cleanupIsCurrent() || !clock.current()) return;
        preparedEntry = prepareCleanupClaim(id, reason, claimedWhole, claimedPartial, cleanupMode, operation);
        const claimSdk = firebaseState.fb;
        if (!claimSdk || !cleanupDb) throw new TypeError('CLEANUP_CLAIM_BACKEND_MISSING');
        durableCleanupUpdater.txPartner = trashPartner(preparedEntry.trashItem.id, () => (landedMove = claimedNow() ? moveOf() : null) && landedMove.trashItem);
        const cleanupTx = claimSdk.runTransaction(claimSdk.ref<ParcelRow>(cleanupDb, `zoew_scan_history_cod_dod/${id}`), durableCleanupUpdater);
        let result;
        try {
            result = await dbOp(cleanupTx);
        } catch (txError) {
            if (dbOpStalled(txError)) {
                pendingCleanup = true;
                armLateCommit(cleanupTx, finishDurableCleanup, (lateErr: CleanupFailure, lateResult?: { committed?: boolean } | null) => {
                    if ((lateErr && lateErr.txOutcome === 'not-applied' || !lateErr && lateResult?.committed === false) && preparedEntry && cleanupIsCurrent()) clearCleanupJournalEntry(preparedEntry.trashItem.id, preparedEntry.trashItem);
                    settleClaim(false);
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
            if (preparedEntry && cleanupIsCurrent()) clearCleanupJournalEntry(preparedEntry.trashItem.id, preparedEntry.trashItem);
            console.warn('Automatic cleanup transaction was not applied (disconnect) for', id);
        } else if (!claimSent) {
            console.warn('Automatic cleanup stopped before any write for', id, e);
            if (window.ZoeErrors && ZoeErrors && !cleanupReadFailureTransient(failure)) ZoeErrors.capture(e, { zone: 'data', context: 'Automatic cleanup stopped before any write' });
        } else {
            console.error('Automatic cleanup transaction failed for', id, e);
            if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(e, { zone: 'money', context: 'Automatic cleanup transaction failed for' });
        }
    } finally {
        releaseCleanupOperation(id, operation, true);
        if (!pendingCleanup) await settleClaim(false);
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
