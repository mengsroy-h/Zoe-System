import { rowOperationActive, admitPriceOperation, capturePriceOperation, priceOperationCurrent } from '../services/row-operation-lock';
import { modalIsOpen, setModalDisplay } from '../core/modals';
import { fieldHasBadInput, fieldValue, focusField, setFieldValue } from '../app/refs';
import { domText, viewState } from '../core/view-state';
import { dataState, firebaseState, uiState } from '../core/state';
import { getServerNow } from '../core/clock';
import { getFormattedDate } from '../core/timezone';
import { applyBarcodeCloseState, claimBarcodeCloser, barcodeEntriesOf, barcodeSignBasis, barcodeSignIdentity, barcodeZtoSigned, latestBarcodeCloseStamp, itemHasRestoreMarkers, stampBarcodeCloser } from '../domain/barcode';
import { healPickupKeysLeftRow, holdCollectedSettle, reapplyPickupMarks, reconcileCollectedHistory, revertPickupMarks } from '../domain/collected';
import { getPickupPhoneKey, pickupBarcodeKey } from '../domain/pickup-marks';
import { pickupIntentTracker, preparePickupClose, failPickupClose } from '../domain/pickup';
import { TRASH_WRITE_SLOW_NOTICE_MS } from '../domain/time-limits';
import { armLateCommit, dbOp, dbOpStalled, notifyIfSlow, viewListModalShowing } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { askInApp } from '../ui/ask';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { RESTORE_IN_PROGRESS_CLOSE_TEXT, TRASH_CLAIM_CLOSE_TEXT, ZTO_SIGNED_REOPEN_TEXT } from '../core/text';
import { finishPriceOperation, withPriceOperationLock } from '../services/price-operation';
import { parseParcelNumber, SCAN_MONEY_MAX } from '../domain/parcel-number';
import { deviceCloserKey } from './device-info';
import type { ParcelRow } from '../domain/parcel';
import { moneyEditBlockText, ztoLookupConnected, ZTO_MONEY_LOCK_TEXT } from './data-source';
import { readRestoreServerNode } from '../services/server-node';
import type { PickupApplied, PickupMark } from '../domain/statistics';
import type { BackendTransactionResult } from '../services/backend-types';
import { quietFailure } from '../core/quiet';
import { must } from '../core/check';
import { CLOSE_REVERTED_TEXT, CLOSE_UNPROVEN_TEXT } from './money-messages';
import { roundMoney } from '../core/money';
import { markPickupBarcodes } from '../domain/pickup-day';
import { openViewListModal } from './barcode-remove';
import type { RowFailure, RowResult } from './barcode-remove';

export { openViewListModal, removeSingleBarcode } from './barcode-remove';

export type BarcodeCloseOptions = {
    silent?: boolean;
    showModal?: boolean;
    closedAt?: number;
    closedBy?: string;
    expectedSignIdentity?: string | null;
    claimCloser?: boolean;
    settlementReport?: object | null | undefined;
};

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
                stampBarcodeCloser(b, previousBarcodes[0]?.isClosed === true, opts.closedBy);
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

export function barcodeMoneyEditBlockText(item: ParcelRow | null | undefined, code: string | null | undefined) {
    const matches = barcodeEntriesOf(item?.barcodes).filter(({ barcode }) => barcode?.code === code), [match] = matches;
    return moneyEditBlockText(match && matches.length === 1 ? match.barcode : null);
}

export function openEditBarcodePriceModal(itemId?: string, code?: string) {
    uiState.activeParentItemId = itemId as string;
    uiState.activeEditingBarcode = code as string;

    const item = dataState.scanHistory.find(i => i.id === itemId);
    if (!item) return;
    if (rowOperationActive(item)) { showToast('⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។'); return; }

    let barcodeList = item.barcodes || [{ code: item.barcode, cod: item.cod || 0, dod: item.dod || 0, isDeducted: false }];
    let targetB = barcodeList.find(b => b.code === code);
    const blocked = barcodeMoneyEditBlockText(item, code);
    if (blocked) { showToast(blocked); return; }
    if (itemHasRestoreMarkers(item)) { showToast('⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកកែម្តងទៀត។'); return; }
    let currentCod = targetB ? (parseParcelNumber(targetB.cod) || 0) : 0;
    let currentDod = targetB ? (parseParcelNumber(targetB.dod) || 0) : 0;

    viewState.editPriceBusy = null;
    uiState.editingPriceShown = currentCod + '|' + currentDod;
    viewState.editBcPcText = domText(code);
    setFieldValue('editBcCodInput', String(currentCod));
    setFieldValue('editBcDodInput', String(currentDod));

    setModalDisplay('viewListModal', 'none');
    openModalHelper('editBarcodePriceModal');
}

export function closeEditBarcodeModal() {
    closeModal('editBarcodePriceModal');
    if (uiState.activeParentItemId) {
        openViewListModal(uiState.activeParentItemId);
    }
}

export async function saveEditedBarcodePrice() {
    if (viewState.editPriceBusy) return;
    const badField = fieldHasBadInput('editBcCodInput') ? 'editBcCodInput' : (fieldHasBadInput('editBcDodInput') ? 'editBcDodInput' : null);
    if (badField) {
        const label = badField === 'editBcCodInput' ? 'COD' : 'DOD';
        showToast(`⚠️ ${label} មិនមែនជាលេខត្រឹមត្រូវទេ។ មិនបានរក្សាទុកទេ ៖ សូមកែ ${label} ហើយចុចរក្សាទុកម្ដងទៀត។`);
        focusField(badField);
        return;
    }
    let newCod = roundMoney(parseFloat(fieldValue('editBcCodInput')) || 0);
    let newDod = roundMoney(parseFloat(fieldValue('editBcDodInput')) || 0);
    const negative = newCod < 0 ? 'editBcCodInput' : (newDod < 0 ? 'editBcDodInput' : null);
    if (negative) {
        const label = negative === 'editBcCodInput' ? 'COD' : 'DOD';
        showToast(`⚠️ ${label} មិនអាចតិចជាង 0 ទេ។ មិនបានរក្សាទុកទេ ៖ សូមកែ ${label} ហើយចុចរក្សាទុកម្ដងទៀត។`);
        focusField(negative);
        return;
    }
    if (!Number.isFinite(newCod)) newCod = 0;
    if (!Number.isFinite(newDod)) newDod = 0;
    const oversized = newCod > SCAN_MONEY_MAX ? 'editBcCodInput' : (newDod > SCAN_MONEY_MAX ? 'editBcDodInput' : null);
    if (oversized) {
        const label = oversized === 'editBcCodInput' ? 'COD' : 'DOD';
        const amount = oversized === 'editBcCodInput' ? newCod : newDod;
        showToast(`⚠️ ${label} $${amount} ធំខុសធម្មតា (លើស $${SCAN_MONEY_MAX}) — ប្រហែលជាលេខ Barcode ឬលេខទូរស័ព្ទចូលខុសប្រអប់។ មិនបានរក្សាទុកទេ ៖ សូមកែ ${label} ហើយចុចរក្សាទុកម្ដងទៀត។`);
        focusField(oversized);
        return;
    }
    const item = dataState.scanHistory.find((entry) => entry.id === uiState.activeParentItemId);
    if (!item) {
        closeModal('editBarcodePriceModal');
        showToast("⚠️ កញ្ចប់នេះលែងមានក្នុងប្រព័ន្ធទៀតហើយ! តម្លៃថ្មីមិនបានរក្សាទុកទេ។");
        return;
    }
    if (ztoLookupConnected()) { showToast(ZTO_MONEY_LOCK_TEXT); closeModal('editBarcodePriceModal'); return; }
    const listed = barcodeEntriesOf(item.barcodes).find(({ barcode }) => barcode?.code === uiState.activeEditingBarcode)?.barcode;
    const listedCod = parseParcelNumber(listed?.cod) || 0;
    const listedDod = parseParcelNumber(listed?.dod) || 0;
    if (uiState.editingPriceShown && listed && uiState.editingPriceShown !== listedCod + '|' + listedDod && (listedCod !== newCod || listedDod !== newDod)) {
        uiState.editingPriceShown = listedCod + '|' + listedDod;
        showToast(`⚠️ តម្លៃកញ្ចប់នេះបានប្តូរទៅ COD $${listedCod.toFixed(2)} · DOD $${listedDod.toFixed(2)} ពេលផ្ទាំងនេះបើក — មិនទាន់រក្សាទុកទេ។ បើចង់ជំនួស សូមពិនិត្យប្រអប់ រួចចុចរក្សាទុកម្ដងទៀត។`);
        return;
    }
    const handle = capturePriceOperation(item, uiState.activeEditingBarcode, newCod, newDod);
    if (!handle) {
        const matches = barcodeEntriesOf(item.barcodes).filter(({ barcode }) => barcode?.code === uiState.activeEditingBarcode), [match] = matches;
        const legacyPrecision = !!match && matches.length === 1 && [match.barcode.cod, match.barcode.dod]
            .some((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && roundMoney(value) !== value);
        showToast(legacyPrecision
            ? "⚠️ តម្លៃដែលកំពុងបង្ហាញមានខ្ទង់លើសសេន។ មិនបានរក្សាទុកការកែនេះទេ។ សូម Refresh ហើយផ្ទៀងតម្លៃ និងកំណត់ត្រាប្រាក់ជាមុន។"
            : "⏳ កញ្ចប់នេះមិនអាចកែតម្លៃបានទេ — សូមរង់ចាំផ្ទៀងទិន្នន័យ និងសោប្រតិបត្តិការ។");
        return;
    }
    const saving = {};
    viewState.editPriceBusy = saving;
    const windowStays = () => viewState.editPriceBusy === saving && modalIsOpen('editBarcodePriceModal');
    const shownRow = () => dataState.scanHistory.find((entry) => entry.id === handle.itemId);
    const current = () => priceOperationCurrent(handle);
    const hold = (error?: unknown, phase = 'pending') => {
        if (!current()) return;
        if (window.ZoeErrors) ZoeErrors.capture(error || new Error('Price operation remains unresolved'), {
            zone: 'money', context: 'saveEditedBarcodePrice pending', itemId: handle.itemId, phase
        });
        showToast("⏳ ការកែទឹកប្រាក់មិនទាន់មានភស្តុតាងបញ្ចប់ — កំពុងរង់ចាំ Server · App នឹងបញ្ចប់ដោយស្វ័យប្រវត្តិពេលភ្ជាប់វិញ។ សូមកុំកែម្ដងទៀត។");
    };
    const showRow = (row: ParcelRow | null | undefined, shown: ParcelRow | undefined) => {
        if (!row || !current()) return;
        const index = dataState.scanHistory.indexOf(shown as ParcelRow);
        if (index !== -1) dataState.scanHistory[index] = { ...row, id: handle.itemId };
        refreshCurrentHistoryView();
        if (viewListModalShowing(handle.itemId)) openViewListModal(handle.itemId);
    };
    const showServerRow = async () => {
        try {
            const shown = shownRow();
            const row = await readRestoreServerNode<ParcelRow>(handle.sdk, handle.db, 'zoew_scan_history_cod_dod/' + handle.itemId);
            if (row) showRow(row, shown);
        } catch (readError) { quietFailure('barcode-ops', readError); }
    };
    try {
        await withPriceOperationLock(handle.marker.token, async () => {
            const admitted = await notifyIfSlow(admitPriceOperation(handle), TRASH_WRITE_SLOW_NOTICE_MS,
                "⏳ កំពុងផ្ទៀងសោមុនកែទឹកប្រាក់ — សូមកុំកែម្ដងទៀត។");
            if (!current()) return;
            if (!admitted) {
                const shown = shownRow();
                const row = await readRestoreServerNode<ParcelRow>(handle.sdk, handle.db, 'zoew_scan_history_cod_dod/' + handle.itemId);
                if (!current()) return;
                if (row?.pricePending?.token === handle.marker.token) { hold(null, 'admission'); return; }
                showRow(row, shown);
                if (windowStays()) {
                    closeModal('editBarcodePriceModal');
                    if (row) openViewListModal(handle.itemId);
                }
                showToast(row
                    ? "⚠️ មិនបានកែតម្លៃទេ ៖ កញ្ចប់នេះទើបប្រែនៅឧបករណ៍ផ្សេង ឬកំពុងមានប្រតិបត្តិការផ្សេង — សូមផ្ទៀងតម្លៃ ហើយកែម្ដងទៀត។"
                    : "⚠️ កញ្ចប់នេះលែងមានក្នុងប្រព័ន្ធទៀតហើយ! តម្លៃថ្មីមិនបានរក្សាទុកទេ។");
                return;
            }
            showRow(admitted, item);
            if (windowStays()) {
                closeModal('editBarcodePriceModal');
                openViewListModal(handle.itemId);
            }
            const verdict = await notifyIfSlow(finishPriceOperation(handle, current, 'admitted'), TRASH_WRITE_SLOW_NOTICE_MS,
                "⏳ កំពុងរក្សាទុកតម្លៃកញ្ចប់ — សោទឹកប្រាក់នៅរក្សាទុក។");
            if (!current()) return;
            await showServerRow();
            if (!current()) return;
            if (verdict === 'committed') showToast("✅ បានកែប្រែទឹកប្រាក់តាមកញ្ចប់ជោគជ័យ!");
            else if (verdict === 'underflow') showToast("⚠️ មិនបានរក្សាទុកការកែទឹកប្រាក់ទេ ៖ ចំណូលថ្ងៃ " + handle.marker.scanDate + " តិចជាងចំនួនដែលត្រូវដក — តម្លៃកញ្ចប់ និងស្ថិតិប្រាក់នៅដដែល។ សូមពិនិត្យ «កែទឹកប្រាក់/កញ្ចប់» ជាមុន។");
            else if (verdict === 'cancelled') showToast("⚠️ ការកែទឹកប្រាក់មិនបានរក្សាទុកទេ — តម្លៃកញ្ចប់ និងស្ថិតិប្រាក់នៅដដែល។");
            else hold(null, verdict);
        });
    } catch (error) {
        hold(error);
    } finally {
        if (viewState.editPriceBusy === saving) viewState.editPriceBusy = null;
    }
}
