import { captureConnectionOperation } from '../services/connection-flow';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { rowOperationActive } from '../services/row-operation-lock';
import { dataState, firebaseState, uiState } from '../core/state';
import { captureClockOperation, getServerNow } from '../core/clock';
import { getFormattedDate } from '../core/timezone';
import { applyBarcodeCloseState, claimBarcodeCloser, barcodeEntriesOf, barcodeSignBasis, barcodeSignIdentity, barcodeZtoSigned, ensureBarcodeArrayForItem, latestBarcodeCloseStamp, itemHasRestoreMarkers, settleRemovedRow, settleRowCloseState, stampBarcodeCloser, stampTrashPolicy, stripHistoryOnlyMarkers, recalcItemMoneyFromBarcodes } from '../domain/barcode';
import { collectedMarksFor, healPickupKeysLeftRow, holdCollectedSettle, markCollectedRevenue, reapplyPickupMarks, reconcileCollectedHistory, revertPickupMarks } from '../domain/collected';
import { capturePickupContext, getPickupPhoneKey, markPickupBarcodes, pickupBarcodeKey, pickupIntentTracker, preparePickupClose, failPickupClose } from '../domain/pickup';
import { beginTrashClaim, claimTrashBarcodes, trashClaimOwned, trashMoveWitness } from '../domain/trash-claim';
import { clearScannedRemovalInFlight } from './scan-remove';
import { TRASH_WRITE_SLOW_NOTICE_MS } from '../domain/time-limits';
import { armLateCommit, dbOp, dbOpStalled, notifyIfSlow, retryAsync, viewListModalShowing } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { askInApp } from '../ui/ask';
import { closeModal } from '../ui/modal';
import { showToast } from '../ui/toast';
import { RESTORE_IN_PROGRESS_CLOSE_TEXT, TRASH_CLAIM_CLOSE_TEXT, ZTO_SIGNED_REOPEN_TEXT } from '../core/text';
import { deviceCloserKey } from './device-info';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import { getManualZtoTrashMode } from '../services/lookup-mode';
import type { PickupApplied, PickupContext, PickupMark } from '../domain/statistics';
import type { BackendDatabase, BackendSdk, BackendTransactionPartner, BackendTransactionResult } from '../services/backend-types';
import type { TrashGenerationOwner } from '../services/trash-generation';
import type { CleanupOperation, CleanupJournalEntry } from '../domain/cleanup-types';
import { cleanupInFlight, beginCleanupOperation, releaseCleanupOperation, CLEANUP_STAGE_MOVED, CLEANUP_STAGE_FLIP, CLEANUP_STAGE_COLLECTED, markCleanupJournalStage, patchCleanupJournalEntry, clearCleanupJournalEntry, holdCleanupJournalLive, cleanupClaimJournaled } from '../domain/cleanup-journal';
import { deductCleanupRevenue, settleCleanupDeduction } from '../domain/cleanup-ledger';
import { restoreClaimedItemToScanHistory, awaitReturnedItem, prepareCleanupTrashGeneration, claimCleanupTrashSlot, trashPartner, showTrashCopy, trashSendTracker, prepareCleanupClaim } from '../domain/cleanup-trash-slot';
import { remarkCleanupCollectedKept } from '../domain/cleanup-collected';
import { cleanupAdmissionMatches, cleanupPartialTrashId } from '../domain/cleanup-row';
import { quietFailure, quietly } from '../core/quiet';
import { failureOf, must } from '../core/check';
import { CLOSE_REVERTED_TEXT, CLOSE_UNPROVEN_TEXT } from './money-messages';
import { roundMoney } from '../core/money';
import { openViewListModal } from './barcode-list';

export { barcodeMoneyEditBlockText, closeEditBarcodeModal, openEditBarcodePriceModal, saveEditedBarcodePrice } from './barcode-price-edit';

export { openViewListModal } from './barcode-list';

type RowFailure = { message?: string; txOutcome?: unknown; trashNotSent?: unknown } | null | undefined;
type RowResult = BackendTransactionResult<ParcelRow> | null | undefined;
type RowUpdater = { (current: ParcelRow | null): ParcelRow | null | undefined; txPartner?: BackendTransactionPartner; txOutcomeWitness?: (server: ParcelRow | null) => 'applied' | 'not-applied' | 'unknown' };
type RemovalTrash = DeletedParcelRow & { id: string };
type RemovalClaim = ReturnType<typeof beginTrashClaim>;
type RemovalClock = ReturnType<typeof captureClockOperation>;
type Removal = {
    itemId: string;
    barcodeCode: string;
    removeClock: RemovalClock;
    confirmedScanToken: object | null;
    generationOwner: TrashGenerationOwner | null;
    removeDb: BackendDatabase | null;
    removeMode: string;
    removeIsCurrent: () => boolean;
    trashClaim: RemovalClaim;
    claimToken: string;
    settleClaim: RemovalClaim['settle'];
    claimedParent: ParcelRow | null;
    claimedBarcode: ParcelBarcode | null;
    claimedWhole: ParcelRow | null;
    restoreClaimBlocked: boolean;
    plannedSource: ParcelRow | null;
    shownRow: ParcelRow | null | undefined;
    preparedEntry: CleanupJournalEntry | null;
    removalTrash: RemovalTrash | null;
    removalPickupContext: PickupContext | null;
    operation: CleanupOperation | null;
    collectedHold: Promise<void> | null;
};
export type BarcodeCloseOptions = {
    silent?: boolean;
    showModal?: boolean;
    closedAt?: number;
    closedBy?: string;
    expectedSignIdentity?: string | null;
    claimCloser?: boolean;
    settlementReport?: object | null;
};

function admitRemoval(itemId: string, barcodeCode: string, confirmedByScan: unknown) {
    if (cleanupInFlight.has(itemId)) {
        showToast(`⏳ កញ្ចប់នេះកំពុងសម្អាត — សូមដក (${barcodeCode}) ម្តងទៀតបន្តិចទៀត។`);
        return { refused: 'failed' };
    }
    if (!itemId || !/^[a-zA-Z0-9_-]+$/.test(itemId)) {
        const idErr = new Error('Unsafe id during removeSingleBarcode');
        console.error(idErr.message, itemId);
        if (window.ZoeErrors) ZoeErrors.capture(idErr, { zone: 'money', context: 'removeSingleBarcode' });
        showToast("⚠️ ដកកញ្ចប់មិនបានជោគជ័យ! (ID មិនត្រឹមត្រូវ)");
        return { refused: 'failed' };
    }
    const item = dataState.scanHistory.find(i => i.id === itemId);
    if (!item) {
        if (confirmedByScan) showToast(`⚠️ Barcode (${barcodeCode}) លែងមានក្នុងបញ្ជីទៀតហើយ — គ្មានអ្វីត្រូវបានដក។`);
        return { refused: 'missing' };
    }
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return { refused: 'failed' }; }
    ensureBarcodeArrayForItem(item);
    if (!item.barcodes) return { refused: 'missing' };

    const bcIndex = item.barcodes.findIndex(b => b.code === barcodeCode);
    if (bcIndex === -1) {
        if (confirmedByScan) showToast(`⚠️ Barcode (${barcodeCode}) លែងមានក្នុងបញ្ជីទៀតហើយ — គ្មានអ្វីត្រូវបានដក។`);
        return { refused: 'missing' };
    }
    return { item };
}

function openRemoval(itemId: string, barcodeCode: string, removeClock: RemovalClock, confirmedScanToken: object | null): Removal {
    const generationOwner = captureTrashGenerationOwner();
    const removeDb = firebaseState.db;
    const removeGeneration = firebaseState.authGeneration;
    const removeMode = getManualZtoTrashMode();
    const removeIsCurrent = () => trashGenerationOwnerCurrent(generationOwner) && firebaseState.db === removeDb && firebaseState.authGeneration === removeGeneration;
    const trashClaim = beginTrashClaim(itemId, cleanupClaimJournaled);
    return {
        itemId, barcodeCode, removeClock, confirmedScanToken, generationOwner, removeDb, removeMode, removeIsCurrent,
        trashClaim, claimToken: trashClaim.token, settleClaim: trashClaim.settle,
        claimedParent: null, claimedBarcode: null, claimedWhole: null, restoreClaimBlocked: false,
        plannedSource: null, shownRow: null, preparedEntry: null, removalTrash: null, removalPickupContext: null, operation: null, collectedHold: null
    };
}

function noteRemoveSessionSwitch(removal: Removal, trashId: string | null | undefined) {
    if (trashId) { try { patchCleanupJournalEntry(trashId, { switchReported: true }, removal.preparedEntry?.trashItem, removal.operation?.scope); } catch (journalErr) { quietFailure('barcode-ops', journalErr); } }
    if (window.ZoeErrors) ZoeErrors.capture(new Error('Remove stopped after a database switch'), { zone: 'money', context: 'removeSingleBarcode session switch', itemId: removal.itemId });
}

function takeBarcodeFromRow(removal: Removal, currentItem: ParcelRow | null | undefined): ParcelRow | null | undefined {
    removal.claimedParent = null;
    removal.claimedBarcode = null;
    removal.claimedWhole = null;
    removal.restoreClaimBlocked = false;
    if (!currentItem) return currentItem;
    if (rowOperationActive(currentItem)) return;
    if (currentItem.clearClaim) return currentItem;
    if (itemHasRestoreMarkers(currentItem)) {
        removal.restoreClaimBlocked = true;
        return;
    }
    ensureBarcodeArrayForItem(currentItem);
    if (!Array.isArray(currentItem.barcodes)) return currentItem;
    const idx = currentItem.barcodes.findIndex(b => b && b.code === removal.barcodeCode && trashClaimOwned(b, removal.claimToken, getServerNow()));
    if (idx === -1) return currentItem;
    removal.claimedParent = currentItem;
    removal.claimedBarcode = currentItem.barcodes[idx];
    const kept = currentItem.barcodes.filter((_b, i) => i !== idx);
    if (kept.length === 0) {
        removal.claimedWhole = currentItem;
        return null;
    }
    const updated = { ...currentItem, barcodes: kept };
    updated.count = kept.length;
    recalcItemMoneyFromBarcodes(updated);
    updated.barcode = kept[0].code;
    return settleRowCloseState(updated, getServerNow);
}

function removalUpdaterOf(removal: Removal) {
    const durableRemoveUpdater: RowUpdater = (currentItem) => {
        if (!removal.removeIsCurrent()) return;
        if (!removal.removeClock.current()) { removal.claimedBarcode = null; removal.claimedWhole = null; return; }
        if (!cleanupAdmissionMatches(removal.plannedSource, currentItem)) { removal.claimedBarcode = null; removal.claimedWhole = null; return; }
        const next = takeBarcodeFromRow(removal, currentItem);
        return next;
    };
    durableRemoveUpdater.txOutcomeWitness = trashMoveWitness(removal.claimToken, () => [removal.claimedBarcode]);
    durableRemoveUpdater.txPartner = trashPartner(must(removal.preparedEntry, 'preparedEntry').trashItem.id, () => (removal.removalTrash = removal.claimedBarcode ? removalTrashOf(removal) : null));
    return durableRemoveUpdater;
}

function releaseRemoval(removal: Removal) {
    const { itemId, operation, collectedHold, preparedEntry, removalTrash, removeIsCurrent } = removal;
    releaseCleanupOperation(itemId, operation, true);
    if (collectedHold && removeIsCurrent()) {
        holdCleanupJournalLive([preparedEntry && preparedEntry.trashItem.id, removalTrash && removalTrash.id], collectedHold, removeIsCurrent, operation);
        return;
    }
    releaseCleanupOperation(null, operation);
}

function dropRemovedFromView(removal: Removal, result: BackendTransactionResult<ParcelRow>) {
    const { itemId, shownRow, claimedWhole } = removal;
    const committedItem = result.snapshot ? result.snapshot.val() : null;
    const localIdx = dataState.scanHistory.indexOf(shownRow as ParcelRow);
    if (claimedWhole) {
        if (localIdx !== -1) dataState.scanHistory.splice(localIdx, 1);
        if (viewListModalShowing(itemId)) closeModal('viewListModal');
    } else if (localIdx !== -1 && committedItem) {
        dataState.scanHistory[localIdx] = { ...committedItem, id: itemId };
    }
}

function removalTrashOf(removal: Removal) {
    const { claimedParent, claimedBarcode, preparedEntry } = removal as Removal & { claimedBarcode: ParcelBarcode; preparedEntry: CleanupJournalEntry };
    const removedBc = { ...claimedBarcode,
        cod: roundMoney(parseFloat(claimedBarcode.cod) || 0),
        dod: roundMoney(parseFloat(claimedBarcode.dod) || 0),
        isDeducted: claimedBarcode.isDeducted === true, isFromDeletion: false };

    const itemToTrash = stripHistoryOnlyMarkers({ ...claimedParent, barcodes: [removedBc], count: 1 } as RemovalTrash);
    itemToTrash.id = preparedEntry.trashItem.id;
    itemToTrash.deletedAt = preparedEntry.trashItem.deletedAt;
    itemToTrash.trashGeneration = preparedEntry.trashItem.trashGeneration;
    itemToTrash.isFromDeletion = false;
    itemToTrash.trashReason = 'remove';
    stampTrashPolicy(itemToTrash, preparedEntry.trashItem.trashMode);
    itemToTrash.cod = parseFloat(removedBc.cod) || 0;
    itemToTrash.dod = parseFloat(removedBc.dod) || 0;
    itemToTrash.price = roundMoney(itemToTrash.cod + itemToTrash.dod);
    itemToTrash.barcode = removedBc.code;
    settleRemovedRow(itemToTrash);
    return itemToTrash;
}

async function returnUnsavedRemoval(removal: Removal, itemToTrash: RemovalTrash, trashSend: ReturnType<typeof trashSendTracker>, trashErr: RowFailure) {
    const { itemId, barcodeCode, claimedParent, claimedBarcode, claimedWhole, removeIsCurrent } = removal;
    if (!removeIsCurrent()) {
        noteRemoveSessionSwitch(removal, itemToTrash.id);
        return;
    }
    const staleIdx = dataState.deletedItems.findIndex(i => i.id === itemToTrash.id);
    if (staleIdx !== -1) dataState.deletedItems.splice(staleIdx, 1);
    console.error('Trash write permanently failed for removeSingleBarcode of', itemId, trashErr);
    if (trashSend.holds(trashErr)) {
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Remove trash held after the history row changed'), { zone: 'money', context: 'removeSingleBarcode trash held', itemId, cause: trashErr?.message });
        showToast('⏳ ការដកកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម។');
        return;
    }
    if (window.ZoeErrors) ZoeErrors.capture(trashErr, { zone: 'money', context: 'removeSingleBarcode trash write failed after retries', itemId });
    const returned = () => {
        refreshCurrentHistoryView();
        showToast("⚠️ ការដកត្រូវបានបោះបង់ ហើយកញ្ចប់បានស្ដារមកក្នុងបញ្ជីវិញ។ ស្ថិតិកំពុងកែសម្រួលដោយស្វ័យប្រវត្តិ។");
    };
    let restoreOk = false;
    try {
        await restoreClaimedItemToScanHistory(itemId, claimedWhole, claimedWhole ? null : { ...claimedParent, barcodes: [claimedBarcode as ParcelBarcode] });
        restoreOk = true;
        clearCleanupJournalEntry(itemToTrash.id, itemToTrash);
    } catch (restoreErr) {
        if (awaitReturnedItem(restoreErr as RowFailure, itemToTrash, removeIsCurrent, returned, 'removeSingleBarcode')) {
            showToast(`⏳ បណ្តាញឆ្លើយមិនចេញ — App នឹងដកកញ្ចប់ (${barcodeCode}) ឲ្យចប់ ឬដាក់វាត្រឡប់ចូលបញ្ជីដោយស្វ័យប្រវត្តិ ពេលបណ្តាញមកវិញ។ សូម Sync មុនដកម្តងទៀត។`);
            return;
        }
        console.error('Failed to restore barcode to scan history after trash write failure for', itemId, restoreErr);
        if (window.ZoeErrors) ZoeErrors.capture(restoreErr, { zone: 'money', context: 'removeSingleBarcode restore-after-trash-failure also failed', itemId });
        showToast('⚠️ បញ្ហាធ្ងន់ធ្ងរ៖ ទិន្នន័យកញ្ចប់ ' + barcodeCode + ' អាចនឹងបាត់! សូមប្រាប់ Admin ត្រួតពិនិត្យភ្លាមៗ');
    }
    if (restoreOk) returned();
}

function saveRemovalTrash(removal: Removal, itemToTrash: RemovalTrash, trashWrite: { saved: boolean; elsewhere: boolean }) {
    const { barcodeCode, removeIsCurrent } = removal;
    const trashSend = trashSendTracker();
    return notifyIfSlow(retryAsync(() => (removeIsCurrent() ? trashSend.claim(claimCleanupTrashSlot(itemToTrash, false, removal.operation, removal.generationOwner)).then((owned) => { trashWrite.elsewhere = !owned; }) : Promise.reject(Object.assign(new Error('Remove session changed'), { noRetry: true }))), 4, 1500, captureConnectionOperation()),
        TRASH_WRITE_SLOW_NOTICE_MS,
        `⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងរក្សាទុកការដក (${barcodeCode})… សូមកុំបិទ App។`).then(() => {
        trashWrite.saved = true;
    }).catch((trashErr) => returnUnsavedRemoval(removal, itemToTrash, trashSend, trashErr));
}

async function finishRemoval(removal: Removal, result: RowResult, late: boolean) {
    const { itemId, barcodeCode, removeIsCurrent, removeDb, settleClaim } = removal;
    if (result && result.committed && removal.claimedBarcode) settleClaim(true);
    if (!removeIsCurrent()) {
        if (removal.claimedBarcode) noteRemoveSessionSwitch(removal, removal.preparedEntry && removal.preparedEntry.trashItem.id);
        return 'stale';
    }
    if (!removal.claimedBarcode) {
        if (removal.preparedEntry) clearCleanupJournalEntry(removal.preparedEntry.trashItem.id, removal.preparedEntry.trashItem);
        refreshCurrentHistoryView();
        showToast("⚠️ កញ្ចប់នេះលែងមានក្នុងប្រព័ន្ធទៀតហើយ! គ្មានអ្វីត្រូវដកទេ។");
        return 'missing';
    }
    dropRemovedFromView(removal, result as BackendTransactionResult<ParcelRow>);

    const revenueScanDate = must(removal.claimedParent, 'claimedParent').scanDate || getFormattedDate();
    const landed = result?.partner === true;
    const itemToTrash = landed && removal.removalTrash || removalTrashOf(removal);
    removal.removalTrash = itemToTrash;
    showTrashCopy(itemToTrash, landed);
    if (!removal.claimedWhole && viewListModalShowing(itemId)) openViewListModal(itemId);
    refreshCurrentHistoryView();

    const trashWrite = { saved: landed, elsewhere: false };
    if (!landed) await saveRemovalTrash(removal, itemToTrash, trashWrite);
    if (trashWrite.saved) {
        if (!removeIsCurrent()) return 'stale';
        const collectedDrop = markCollectedRevenue(collectedMarksFor(removal.claimedBarcode, false, removal.claimedBarcode.closedAt));
        const collectedServer = collectedDrop && collectedDrop.server && typeof collectedDrop.server.then === 'function' ? collectedDrop.server : null;
        let collectedSaved: boolean | null | undefined = collectedServer ? undefined : true;
        if (collectedServer) collectedServer.then((saved) => { collectedSaved = saved; }, () => { collectedSaved = null; });
        const pickupDrop = removal.claimedBarcode.isClosed ? markPickupBarcodes(revenueScanDate,
            [{ key: pickupBarcodeKey(removal.claimedBarcode.code), phoneKey: getPickupPhoneKey(removal.claimedParent), closed: false }], false, removal.removalPickupContext, true) : null;
        const pickupServer = pickupDrop && pickupDrop.commit && typeof pickupDrop.commit.then === 'function' ? pickupDrop.commit : null;
        let pickupSaved: unknown = pickupServer ? undefined : true;
        if (pickupServer) pickupServer.then((saved) => { pickupSaved = saved; }, () => { pickupSaved = null; });
        if (trashWrite.elsewhere) { clearCleanupJournalEntry(itemToTrash.id, itemToTrash); return 'missing'; }
        markCleanupJournalStage(itemToTrash.id, CLEANUP_STAGE_MOVED, itemToTrash);
        if (!removal.claimedBarcode.isDeducted) {
            const revenue = { scanDate: revenueScanDate, cod: itemToTrash.cod, dod: itemToTrash.dod, count: 1 };
            if (!late) showToast(`⏳ បានដកកញ្ចប់ (${barcodeCode}) — កំពុងផ្ទៀងផ្ទាត់ស្ថិតិប្រាក់…`);
            const deduction = await deductCleanupRevenue(itemId, itemToTrash, revenue);
            if (deduction !== 'deducted' || !removeIsCurrent()) return 'pending';
            markCleanupJournalStage(itemToTrash.id, CLEANUP_STAGE_FLIP, itemToTrash);
            if (!(await settleCleanupDeduction(itemToTrash))) return 'pending';
        }
        const needsCollectedCheck = !!removal.claimedBarcode.isClosed;
        if (collectedSaved === true && pickupSaved === true) {
            const keptOk = !needsCollectedCheck || await remarkCleanupCollectedKept(removal.preparedEntry as CleanupJournalEntry, removeIsCurrent, removeDb) === true;
            if (!removeIsCurrent()) return 'stale';
            if (keptOk) clearCleanupJournalEntry(itemToTrash.id, itemToTrash);
            else markCleanupJournalStage(itemToTrash.id, CLEANUP_STAGE_COLLECTED, itemToTrash);
        } else {
            markCleanupJournalStage(itemToTrash.id, CLEANUP_STAGE_COLLECTED, itemToTrash);
            const awaiting = (saved: unknown) => saved === true || saved === undefined;
            if (awaiting(collectedSaved) && awaiting(pickupSaved)) removal.collectedHold = Promise.all([collectedServer || true, pickupServer || true]).then(async ([saved, picked]) => {
                if (saved !== true || picked !== true) return;
                if ((!needsCollectedCheck || await remarkCleanupCollectedKept(removal.preparedEntry as CleanupJournalEntry, removeIsCurrent, removeDb) === true) && removeIsCurrent()) clearCleanupJournalEntry(itemToTrash.id, itemToTrash);
            }, quietly('barcode-ops'));
        }
        showToast(late ? `✅ បណ្តាញត្រឡប់មកវិញ — បានដកកញ្ចប់ (${barcodeCode}) រួចរាល់!`
            : removal.claimedBarcode.isDeducted ? '✅ បានដកកញ្ចប់អីវ៉ាន់រួចរាល់!' : '✅ បានដកកញ្ចប់អីវ៉ាន់ និងកាត់ប្រាក់ចេញពីស្ថិតិរួចរាល់!');
    }
    return trashWrite.saved ? 'done' : 'failed';
}

function armLateRemoval(removal: Removal, removeTx: Promise<BackendTransactionResult<ParcelRow>>) {
    const { itemId, barcodeCode, confirmedScanToken, removeIsCurrent, settleClaim } = removal;
    armLateCommit(removeTx, async (late) => {
        try {
            await finishRemoval(removal, late, true);
        } finally {
            settleClaim(false);
            releaseRemoval(removal);
            if (confirmedScanToken) clearScannedRemovalInFlight(itemId, barcodeCode, confirmedScanToken);
        }
    }, (lateErr, lateResult) => {
        try {
            if (!removeIsCurrent()) return;
            if ((lateErr && lateErr.txOutcome === 'not-applied' || !lateErr && lateResult?.committed === false) && removal.preparedEntry) clearCleanupJournalEntry(removal.preparedEntry.trashItem.id, removal.preparedEntry.trashItem);
            refreshCurrentHistoryView();
            showToast(removal.restoreClaimBlocked
                ? "⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកដកម្តងទៀត។"
                : `⚠️ ដកកញ្ចប់ (${barcodeCode}) មិនបានជោគជ័យ! គ្មានការដកដែលបានបញ្ជាក់ទេ — សូម Sync រួចសាកល្បងម្តងទៀត។`);
            if (lateErr && window.ZoeErrors) ZoeErrors.capture(lateErr, { zone: 'money', context: 'removeSingleBarcode late transaction failed', itemId });
        } finally {
            settleClaim(false);
            releaseRemoval(removal);
            if (confirmedScanToken) clearScannedRemovalInFlight(itemId, barcodeCode, confirmedScanToken);
        }
    }, 'removeSingleBarcode');
}

function showRemovalRefused(removal: Removal, claim: Awaited<ReturnType<typeof claimTrashBarcodes>>) {
    const { barcodeCode, settleClaim } = removal;
    if (claim.state === 'none' || claim.state === 'idle' || claim.state === 'busy') settleClaim(true);
    refreshCurrentHistoryView();
    if (claim.state === 'none' || claim.state === 'idle') {
        showToast("⚠️ កញ្ចប់នេះលែងមានក្នុងប្រព័ន្ធទៀតហើយ! គ្មានអ្វីត្រូវដកទេ។");
        return 'missing';
    }
    showToast(claim.state === 'busy'
        ? (claim.reason === 'restore'
            ? "⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកដកម្តងទៀត។"
            : "⏳ កញ្ចប់នេះកំពុងដំណើរការ (ស្តារ · ដក · សម្អាត) — សូមរង់ចាំបន្តិច រួចសាកដកម្តងទៀត។")
        : `⚠️ ដកកញ្ចប់ (${barcodeCode}) មិនបានជោគជ័យ! គ្មានការដកដែលបានបញ្ជាក់ទេ — សូម Sync រួចសាកល្បងម្តងទៀត។`);
    return 'failed';
}

export async function removeSingleBarcode(itemId: string, barcodeCode: string, _callSiteTag?: string) {
    const confirmedByScan = arguments[2] === 'scan-confirmed' && uiState.scanRemoveInFlight &&
        uiState.scanRemoveInFlight.itemId === itemId && uiState.scanRemoveInFlight.barcodeCode === barcodeCode;
    const confirmedScanToken = confirmedByScan ? must(uiState.scanRemoveInFlight, 'scanRemoveInFlight').operationToken : null;
    const { item, refused } = admitRemoval(itemId, barcodeCode, confirmedByScan);
    if (refused) return refused;

    if (!confirmedByScan && !confirm(`តើអ្នកពិតជាចង់ដកកញ្ចប់អីវ៉ាន់ (${barcodeCode}) នេះចេញពីការគ្រប់គ្រងមែនទេ? (កញ្ចប់ Sign រួច៖ មិនអាចស្តារបាន។ កញ្ចប់ផ្សេងស្តារតាមគោលការណ៍ធុងសំរាម។)`)) return 'cancelled';

    const removeClock = captureClockOperation();
    if (!removeClock.current()) {
        showToast('⏳ នាឡិកាមិនទាន់បានផ្ទៀងផ្ទាត់។ សូមរង់ចាំ Sync ហើយសាកម្ដងទៀត។');
        return 'failed';
    }
    const removal = openRemoval(itemId, barcodeCode, removeClock, confirmedScanToken);
    const { trashClaim, claimToken, settleClaim, removeIsCurrent, generationOwner, removeMode } = removal;
    let pendingRemoval = false;
    try {
        removal.operation = beginCleanupOperation(itemId, claimToken);
        await trashClaim.start();
        removal.removalPickupContext = await capturePickupContext(must(item, 'item').scanDate || getFormattedDate());
        if (!removeIsCurrent()) return 'stale';
        if (!removeClock.current()) return 'failed';
        const claim = await claimTrashBarcodes(itemId, claimToken, (current) => (barcodeEntriesOf(current.barcodes).some(({ barcode }) => barcode && barcode.code === barcodeCode) ? [barcodeCode] : []));
        if (!removeIsCurrent()) return 'stale';
        if (claim.state !== 'claimed') return showRemovalRefused(removal, claim);
        if (!claim.source || !generationOwner || !removeClock.current()) return 'failed';
        removal.plannedSource = JSON.parse(JSON.stringify(claim.source));
        takeBarcodeFromRow(removal, JSON.parse(JSON.stringify(removal.plannedSource)));
        if (!removal.claimedBarcode) return 'missing';
        const plannedPartial: DeletedParcelRow = { ...removal.claimedParent, barcodes: [removal.claimedBarcode] };
        if (!await prepareCleanupTrashGeneration({ ...plannedPartial, id: cleanupPartialTrashId(itemId, 'remove', plannedPartial), trashReason: 'remove' }, removal.operation, generationOwner) || !removeIsCurrent()) {
            if (removeIsCurrent()) showToast('⏳ ការដកកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម។ សូម Sync រួចសាកម្ដងទៀត។');
            return removeIsCurrent() ? 'failed' : 'stale';
        }
        if (!removeClock.current()) return 'failed';
        removal.preparedEntry = prepareCleanupClaim(itemId, 'remove', null, plannedPartial, removeMode, removal.operation, removal.removalPickupContext);
        removal.shownRow = dataState.scanHistory.find(i => i.id === itemId);
        const removeTx = must(firebaseState.fb, 'fb').runTransaction((firebaseState.fb as BackendSdk).ref<ParcelRow>(must(firebaseState.db, 'db'), `zoew_scan_history_cod_dod/${itemId}`), removalUpdaterOf(removal));
        let result;
        try {
            result = await dbOp(removeTx);
        } catch (txError) {
            if (dbOpStalled(txError)) {
                pendingRemoval = true;
                armLateRemoval(removal, removeTx);
                showToast(`⏳ បណ្តាញឆ្លើយមិនចេញ — ការដក (${barcodeCode}) នឹងបញ្ចប់ដោយស្វ័យប្រវត្តិពេលបណ្តាញត្រឡប់មកវិញ។ សូមកុំដកម្ដងទៀត។`);
                return 'late';
            }
            throw txError;
        }
        if (!result || !result.committed) {
            if (!removeIsCurrent()) { if (removal.preparedEntry) noteRemoveSessionSwitch(removal, removal.preparedEntry.trashItem.id); return 'stale'; }
            if (result && result.committed === false && removal.preparedEntry) clearCleanupJournalEntry(removal.preparedEntry.trashItem.id, removal.preparedEntry.trashItem);
            if (removal.restoreClaimBlocked) {
                showToast("⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកដកម្តងទៀត។");
                return 'failed';
            }
            throw new Error('Remove barcode transaction was not committed');
        }
        return await finishRemoval(removal, result, false);
    } catch (e) {
        console.error("Error removing single barcode: ", e);
        if (e && failureOf(e).txOutcome === 'not-applied' && removal.preparedEntry && removeIsCurrent()) clearCleanupJournalEntry(removal.preparedEntry.trashItem.id, removal.preparedEntry.trashItem);
        if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'money', context: "Error removing single barcode: " });
        refreshCurrentHistoryView();
        showToast(`⚠️ ដកកញ្ចប់ (${barcodeCode}) មិនបានជោគជ័យ! គ្មានការដកដែលបានបញ្ជាក់ទេ — សូម Sync រួចសាកល្បងម្តងទៀត។`);
        return 'failed';
    } finally {
        if (!pendingRemoval) await settleClaim(false);
        if (!pendingRemoval) releaseRemoval(removal);
    }
}

export async function toggleIndividualBarcodeClose(itemId?: string, barcodeCode?: string) {
    const item = dataState.scanHistory.find(i => i.id === itemId);
    if (!item || !item.barcodes) return;
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return; }

    let targetB = item.barcodes.find(b => b.code === barcodeCode);
    if (!targetB) return;
    const actionText = targetB.isClosed ? "បើក" : "បិទ";
    const desiredClosed = !targetB.isClosed;
    const askedBarcodeHolds = () => {
        const row = dataState.scanHistory.find(i => i.id === itemId);
        const barcode = row && !rowOperationActive(row) && row.barcodes ? row.barcodes.find(b => b.code === barcodeCode) : null;
        return !!barcode && !barcode.isClosed === desiredClosed;
    };
    if (!await askInApp(`តើអ្នកប្រាកដជាចង់${actionText}ស្ថានភាពកញ្ចប់អីវ៉ាន់ (${targetB.code}) នេះមែនទេ?`, targetB.isClosed ? '❌ បើក' : '✅ បិទ', askedBarcodeHolds)) return;
    const closedBy = deviceCloserKey();
    return applyBarcodeCloseChange(itemId as string, barcodeCode as string, desiredClosed, closedBy ? { closedBy } : {});
}

function settleClaimedCloser(itemId: string, barcodeCode: string, committedItem: ParcelRow | null | undefined, expectedSignIdentity: string | null | undefined) {
    const committed = barcodeEntriesOf(committedItem?.barcodes).find((entry) => entry.barcode?.code === barcodeCode)?.barcode;
    const localItem = dataState.scanHistory.find((row) => row.id === itemId);
    const local = localItem && Array.isArray(localItem.barcodes) ? localItem.barcodes.find((b) => b && b.code === barcodeCode) : null;
    if (!committed || !local || committed.isClosed !== true || local.isClosed !== true) return;
    if (expectedSignIdentity !== undefined && barcodeSignIdentity(localItem, local) !== expectedSignIdentity) return;
    if (typeof committed.closedBy === 'string') local.closedBy = committed.closedBy;
    else delete local.closedBy;
}

const barcodeMovedOnText = (code: string) => `⚠️ Barcode (${code}) ត្រូវបានផ្លាស់ប្តូរ ឬលុបពីឧបករណ៍ផ្សេង — ស្ថានភាពថ្មីមិនត្រូវបានរក្សាទុក។`;

export async function applyBarcodeCloseChange(itemId: string, barcodeCode: string, desiredClosed: boolean, options?: BarcodeCloseOptions | null) {
    const closeAuthGeneration = firebaseState.authGeneration;
    const closeDatabase = firebaseState.db;
    const closeIsCurrent = () => closeAuthGeneration === firebaseState.authGeneration && closeDatabase === firebaseState.db;
    const opts: BarcodeCloseOptions = options || {};
    const silent = opts.silent === true;
    const showModalAfterApply = opts.showModal !== false;
    const actionText = desiredClosed ? "បិទ" : "បើក";
    if (!firebaseState.db || !firebaseState.fb || !/^[a-zA-Z0-9_-]+$/.test(itemId)) {
        if (!silent) showToast(`⚠️ មិនទាន់ភ្ជាប់ Firebase ឬ ID មិនត្រឹមត្រូវ — ស្ថានភាព Barcode (${barcodeCode}) មិនត្រូវបានផ្លាស់ប្តូរ។`);
        return false;
    }

    const freshItem = dataState.scanHistory.find(i => i.id === itemId);
    if (rowOperationActive(freshItem)) { if (!silent) showToast("⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។"); return false; }
    const freshB = freshItem && freshItem.barcodes ? freshItem.barcodes.find(b => b.code === barcodeCode) : null;
    if (!freshItem || !freshB) {
        if (!silent) showToast(barcodeMovedOnText(barcodeCode));
        return false;
    }
    if (opts.expectedSignIdentity !== undefined && barcodeSignIdentity(freshItem, freshB) !== opts.expectedSignIdentity) return false;
    if (!desiredClosed && barcodeZtoSigned(freshB)) {
        if (!silent) showToast(ZTO_SIGNED_REOPEN_TEXT);
        return false;
    }
    const previousState = { isClosed: freshB.isClosed, barcodeClosedAt: freshB.closedAt, barcodeClosedBy: freshB.closedBy, itemIsClosed: freshItem.isClosed,
        itemClosedAt: freshItem.closedAt, itemCallMark: freshItem.callMark, itemCallMarkTime: freshItem.callMarkTime };
    const localUnchanged = !!(desiredClosed && previousState.isClosed && typeof previousState.barcodeClosedAt === 'number');
    const closeStampFloor = Math.max(Number(freshB.createdAt ?? freshItem.createdAt) || 0, barcodeSignBasis(freshB, freshItem));
    const pinnedCloseAt = desiredClosed && Number.isSafeInteger(opts.closedAt) && closeStampFloor > 0
        && opts.closedAt >= closeStampFloor && opts.closedAt <= getServerNow() ? opts.closedAt : 0;
    let pickupPhoneKey: string | null = null;
    let pickupScanDate: string | null | undefined = null;
    let pickupApplied: PickupApplied | null | undefined = null;
    let serverApplied = false;
    let serverPickupMarks: PickupMark[] | null | undefined = null;
    let serverCollectedKeys: string[] | null = null;
    let signedRefused = false;
    let restoreHeld = false;
    let claimHeld = false;
    let basisHeld = false;
    let rowBusy = false;
    const pickupJournal = pickupIntentTracker(closeIsCurrent, itemId);
    const pickupContext = await pickupJournal.prepare(freshItem.scanDate || getFormattedDate(), [pickupBarcodeKey(barcodeCode)], false, desiredClosed && !freshB.isClosed ? [pickupBarcodeKey(barcodeCode)] : []);
    if (!pickupContext || !closeIsCurrent() || !pickupJournal.startClose(freshItem, desiredClosed, false, pinnedCloseAt)) { pickupJournal.release(); return false; }
    const reconcilePickupDeltaWithServer = () => {
        if (!serverPickupMarks) return;
        if (!pickupJournal.add(pickupScanDate as string, serverPickupMarks.map((mark) => mark.key)) || !pickupJournal.confirm(serverPickupMarks.filter((mark) => mark.closed).map((mark) => mark.key))) return;
        pickupApplied = healPickupKeysLeftRow(itemId, reapplyPickupMarks(pickupApplied || { context: pickupContext }, serverPickupMarks, pickupScanDate, false, true));
        pickupJournal.note(pickupApplied);
        refreshCurrentHistoryView();
    };
    pickupScanDate = freshItem.scanDate || getFormattedDate();
    const itemWasClosedLocal = freshItem.isClosed === true && typeof freshItem.closedAt === 'number';
    if (!localUnchanged) {
        const localWasClosed = freshB.isClosed === true;
        applyBarcodeCloseState(freshB, desiredClosed, pickupJournal.closeTime());
        stampBarcodeCloser(freshB, localWasClosed, opts.closedBy);
    }
    const allClosedLocal = must(freshItem.barcodes, 'barcodes').every(b => b.isClosed);
    freshItem.isClosed = allClosedLocal;
    if (!allClosedLocal) delete freshItem.closedAt;
    else if (!(localUnchanged && itemWasClosedLocal)) freshItem.closedAt = latestBarcodeCloseStamp(freshItem, pickupJournal.closeTime() as number);
    if (desiredClosed) {
        delete freshItem.callMark;
        delete freshItem.callMarkTime;
    }

    pickupPhoneKey = getPickupPhoneKey(freshItem);
    const pickupKey = localUnchanged ? null : pickupBarcodeKey(barcodeCode);
    if (pickupKey) pickupJournal.add(pickupScanDate, [pickupKey]);
    pickupApplied = pickupKey ? markPickupBarcodes(pickupScanDate, [{ key: pickupKey, phoneKey: pickupPhoneKey, closed: desiredClosed }], false, pickupContext) : null;
    pickupJournal.note(pickupApplied);

    if (showModalAfterApply && viewListModalShowing(itemId)) openViewListModal(itemId);
    refreshCurrentHistoryView();

    const revertBarcodeCloseLocally = () => {
        if (!closeIsCurrent()) return;
        const revertItem = dataState.scanHistory.find(i => i === freshItem);
        const revertB = revertItem && revertItem.barcodes ? revertItem.barcodes.find(b => b.code === barcodeCode) : null;
        if (revertItem && revertB && (opts.expectedSignIdentity === undefined || barcodeSignIdentity(revertItem, revertB) === opts.expectedSignIdentity)) {
            revertB.isClosed = previousState.isClosed;
            if (previousState.barcodeClosedAt !== undefined) revertB.closedAt = previousState.barcodeClosedAt;
            else delete revertB.closedAt;
            if (previousState.barcodeClosedBy !== undefined) revertB.closedBy = previousState.barcodeClosedBy;
            else delete revertB.closedBy;
            revertItem.isClosed = previousState.itemIsClosed;
            if (previousState.itemClosedAt !== undefined) revertItem.closedAt = previousState.itemClosedAt;
            else delete revertItem.closedAt;
            if (previousState.itemCallMark !== undefined) revertItem.callMark = previousState.itemCallMark;
            else delete revertItem.callMark;
            if (previousState.itemCallMarkTime !== undefined) revertItem.callMarkTime = previousState.itemCallMarkTime;
            else delete revertItem.callMarkTime;
            if (viewListModalShowing(itemId)) openViewListModal(itemId);
            refreshCurrentHistoryView();
        }
        if (pickupApplied) {
            const reverted = revertPickupMarks(pickupApplied);
            pickupJournal.note(reverted);
            pickupApplied = null;
        }
    };
    const settleBarcodeCloseOnce = async (barcodeCloseResult: RowResult, late: boolean) => {
        if (!closeIsCurrent()) { pickupJournal.finish(); return false; }
        const acknowledged = barcodeCloseResult?.committed ? pickupJournal.acknowledgedClose(barcodeCloseResult.snapshot?.val()) : undefined;
        if (!serverApplied || !(barcodeCloseResult && barcodeCloseResult.committed) || acknowledged === null) {
            if (acknowledged !== null && (!basisHeld || pickupJournal.originalCloseAborted(barcodeCloseResult))) pickupJournal.cancel();
            revertBarcodeCloseLocally();
            pickupJournal.finish();
            showToast(signedRefused ? ZTO_SIGNED_REOPEN_TEXT : restoreHeld ? RESTORE_IN_PROGRESS_CLOSE_TEXT : claimHeld ? TRASH_CLAIM_CLOSE_TEXT : rowBusy ? `⏳ Barcode (${barcodeCode}) កំពុងផ្ទៀងប្រាក់ — ស្ថានភាពថ្មីមិនត្រូវបានរក្សាទុក។ សូមរង់ចាំបន្តិច រួចសាកម្តងទៀត។` : barcodeMovedOnText(barcodeCode));
            return false;
        }
        if (acknowledged !== undefined) serverPickupMarks = acknowledged;
        if (opts.claimCloser === true) settleClaimedCloser(itemId, barcodeCode, barcodeCloseResult.snapshot?.val(), opts.expectedSignIdentity);
        reconcilePickupDeltaWithServer();
        const collectedSync = reconcileCollectedHistory(itemId, serverCollectedKeys || []);
        const pickupSettled = pickupJournal.finish(collectedSync);
        const [collectedSaved, pickupSaved] = await Promise.all([collectedSync, pickupSettled]);
        if (!closeIsCurrent()) return false;
        if (opts.settlementReport && typeof opts.settlementReport === 'object') {
            const settledItem = barcodeCloseResult.snapshot?.val();
            const settledBarcode = barcodeEntriesOf(settledItem?.barcodes).find(entry => entry.barcode?.code === barcodeCode)?.barcode;
            Object.assign(opts.settlementReport, { collectedSaved: collectedSaved === true, pickupSaved: pickupSaved === true,
                itemId: settledItem?.id, scanDate: settledItem?.scanDate, barcode: settledBarcode ? { ...settledBarcode } : null });
        }
        if (!silent && collectedSaved === true && pickupSaved === true) showToast(late
            ? `✅ បណ្តាញត្រឡប់មកវិញ — បាន${actionText}ស្ថានភាព Barcode (${barcodeCode}) ក្នុង Firebase រួចរាល់!`
            : `✅ បាន${actionText}ស្ថានភាព Barcode (${barcodeCode}) ក្នុង Firebase រួចរាល់!`);
        if (pickupSaved !== true) showToast('⏳ ស្ថានភាពបានរក្សាទុក — ស្ថិតិយកនៅរង់ចាំផ្ទៀងផ្ទាត់។');
        return true;
    };
    const releaseSettle = desiredClosed ? holdCollectedSettle(itemId) : () => {};
    const healCollectedAfterFailure = (error: { txOutcome?: unknown } | null | undefined) => {
        if (!error || error.txOutcome === 'not-applied' || !closeIsCurrent()) { releaseSettle(); return undefined; }
        const healed = reconcileCollectedHistory(itemId, [pickupBarcodeKey(barcodeCode)].filter(Boolean), undefined, undefined, true);
        void healed.finally(releaseSettle);
        return healed;
    };
    const settleBarcodeClose = (result: RowResult, late: boolean) => settleBarcodeCloseOnce(result, late).finally(releaseSettle);
    let closeTx: Promise<BackendTransactionResult<ParcelRow>> | null = null;
    try {
        closeTx = firebaseState.fb.runTransaction(firebaseState.fb.ref<ParcelRow>(firebaseState.db, `zoew_scan_history_cod_dod/${itemId}`), (currentItem) => {
            if (!closeIsCurrent()) return;
            serverApplied = false;
            serverPickupMarks = null;
            serverCollectedKeys = null;
            signedRefused = false;
            claimHeld = false;
            basisHeld = false;
            rowBusy = rowOperationActive(currentItem);
            if (rowBusy) { basisHeld = true; return; }
            const serverWasClosed = Array.isArray(currentItem?.barcodes) && currentItem.barcodes.some((bc) => bc && bc.code === barcodeCode && bc.isClosed === true);
            const planned = pickupJournal.applyClose(currentItem);
            if (planned) {
                restoreHeld = !!planned.restoreHeld;
                signedRefused = !!planned.signed;
                claimHeld = !!planned.claimed;
                if (planned.kind === 'conflict') { basisHeld = true; return; }
                serverPickupMarks = planned.marks;
                serverCollectedKeys = [pickupBarcodeKey(barcodeCode)].filter(Boolean);
                pickupScanDate = must(currentItem, 'currentItem').scanDate;
                serverApplied = true;
                if (Array.isArray(planned.item?.barcodes)) planned.item.barcodes.forEach((bc) => {
                    if (!bc || bc.code !== barcodeCode) return;
                    stampBarcodeCloser(bc, serverWasClosed, opts.closedBy);
                    if (opts.claimCloser === true) claimBarcodeCloser(bc, opts.closedBy);
                });
                return planned.item;
            }
            ({ item: currentItem, restoreHeld } = preparePickupClose(currentItem, pickupContext.date) as { item: ParcelRow | null; restoreHeld: boolean });
            if (!currentItem) return currentItem;
            if (!Array.isArray(currentItem.barcodes)) return currentItem;
            const b = currentItem.barcodes.find(bc => bc.code === barcodeCode);
            if (!b) return currentItem;
            if (opts.expectedSignIdentity !== undefined && barcodeSignIdentity(currentItem, b) !== opts.expectedSignIdentity) return;
            if (!desiredClosed && barcodeZtoSigned(b)) {
                signedRefused = true;
                return;
            }
            const previousBarcodes = [{ ...b }];
            const stateUnchanged = !!b.isClosed === !!desiredClosed && (!desiredClosed || typeof b.closedAt === 'number');
            const itemWasClosed = currentItem.isClosed === true && typeof currentItem.closedAt === 'number';
            if (!stateUnchanged) {
                applyBarcodeCloseState(b, desiredClosed, pickupJournal.closeTime());
                stampBarcodeCloser(b, previousBarcodes[0].isClosed === true, opts.closedBy);
            }
            if (opts.claimCloser === true) claimBarcodeCloser(b, opts.closedBy);
            const serverPickupKey = pickupBarcodeKey(barcodeCode);
            serverCollectedKeys = serverPickupKey ? [serverPickupKey] : [];
            serverPickupMarks = serverPickupKey && !stateUnchanged ? [{ key: serverPickupKey, phoneKey: getPickupPhoneKey(currentItem), closed: desiredClosed }] : [];
            if (!pickupJournal.add(pickupContext.date, serverPickupMarks.map((mark) => mark.key))) return;
            if (currentItem.scanDate) pickupScanDate = currentItem.scanDate;
            const allClosed = currentItem.barcodes.every(bc => bc.isClosed);
            currentItem.isClosed = allClosed;
            if (allClosed) {
                if (!(stateUnchanged && itemWasClosed)) currentItem.closedAt = latestBarcodeCloseStamp(currentItem, pickupJournal.closeTime() as number);
            } else delete currentItem.closedAt;
            if (desiredClosed) {
                delete currentItem.callMark;
                delete currentItem.callMarkTime;
            }
            pickupJournal.stampTransition(currentItem, previousBarcodes);
            serverApplied = true;
            return currentItem;
        });
        return settleBarcodeClose(await dbOp(closeTx), false);
    } catch (error) {
        if (!closeIsCurrent()) { releaseSettle(); pickupJournal.finish(); return false; }
        if (dbOpStalled(error) && armLateCommit(closeTx, (lateResult) => settleBarcodeClose(lateResult, true), (lateErr, lateResult) => {
            if (lateResult) return settleBarcodeClose(lateResult, true);
            if (!closeIsCurrent()) { releaseSettle(); pickupJournal.finish(); return; }
            revertBarcodeCloseLocally();
            showToast(failPickupClose(pickupJournal, lateErr, healCollectedAfterFailure)
                ? `⚠️ បរាជ័យក្នុងការ Save ស្ថានភាព (${barcodeCode}) ទៅ Firebase! ស្ថានភាពត្រូវបានត្រឡប់ដើមវិញ។` : CLOSE_UNPROVEN_TEXT);
            if (lateErr && window.ZoeErrors) ZoeErrors.capture(lateErr, { zone: 'money', context: 'toggleIndividualBarcodeClose late transaction failed' });
        }, 'toggleIndividualBarcodeClose')) {
            showToast(`⏳ បណ្តាញឆ្លើយមិនចេញ — ស្ថានភាព (${barcodeCode}) នឹងធ្វើបច្ចុប្បន្នភាពពេលបណ្តាញត្រឡប់មកវិញ។`);
            return;
        }
        console.error("Error toggling barcode close: ", error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: "Error toggling barcode close: " });
        revertBarcodeCloseLocally();
        showToast(failPickupClose(pickupJournal, error as RowFailure, healCollectedAfterFailure) ? CLOSE_REVERTED_TEXT : CLOSE_UNPROVEN_TEXT);
        return false;
    }
}

