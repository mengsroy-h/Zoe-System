import { admitPriceOperation, capturePriceOperation, priceOperationCurrent, rowOperationActive } from '../services/row-operation-lock';
import { modalIsOpen, setModalDisplay } from '../core/modals';
import { fieldHasBadInput, fieldValue, focusField, setFieldValue } from '../app/refs';
import { domText, viewState } from '../core/view-state';
import { dataState, firebaseState, uiState } from '../core/state';
import { getServerNow } from '../core/clock';
import { getFormattedDate } from '../core/timezone';
import { applyBarcodeCloseState, barcodeEntriesOf, barcodeSignBasis, barcodeSignIdentity, barcodeZtoSigned, claimBarcodeCloser, itemHasRestoreMarkers, latestBarcodeCloseStamp, stampBarcodeCloser } from '../domain/barcode';
import { getPickupPhoneKey, pickupBarcodeKey } from '../domain/pickup-marks';
import { TRASH_WRITE_SLOW_NOTICE_MS } from '../domain/time-limits';
import { notifyIfSlow, viewListModalShowing } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { askInApp } from '../ui/ask';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { ZTO_SIGNED_REOPEN_TEXT } from '../core/text';
import { finishPriceOperation, withPriceOperationLock } from '../services/price-operation';
import { parseParcelNumber, SCAN_MONEY_MAX } from '../domain/parcel-number';
import { deviceCloserKey } from './device-info';
import { moneyEditBlockText, ZTO_MONEY_LOCK_TEXT, ztoLookupConnected } from './data-source';
import { readRestoreServerNode } from '../services/server-node';
import { quietFailure } from '../core/quiet';
import { must } from '../core/check';
import { roundMoney } from '../core/money';
import { openViewListModal } from './barcode-remove';
import { admitCloseMarks, beginCloseAttempt, closeRowOf, closeSession, keptFields, markCloseHere, openCloseRun, plannedClose, putFieldsBack, sendClose } from './close-flow';
import type { ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { RowResult } from './barcode-remove';
import type { CloseRun, CloseWords } from './close-flow';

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

    const targetB = item.barcodes.find(b => b.code === barcodeCode);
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

type BarcodeClose = {
    code: string;
    row: ParcelRow;
    barcode: ParcelBarcode;
    opts: BarcodeCloseOptions;
    unchanged: boolean;
};

function barcodeCloseWords(code: string, actionText: string): CloseWords {
    return {
        label: 'toggleIndividualBarcodeClose',
        failed: 'Error toggling barcode close: ',
        busy: `⏳ Barcode (${code}) កំពុងផ្ទៀងប្រាក់ — ស្ថានភាពថ្មីមិនត្រូវបានរក្សាទុក។ សូមរង់ចាំបន្តិច រួចសាកម្តងទៀត។`,
        moved: barcodeMovedOnText(code),
        stalled: `⏳ បណ្តាញឆ្លើយមិនចេញ — ស្ថានភាព (${code}) នឹងធ្វើបច្ចុប្បន្នភាពពេលបណ្តាញត្រឡប់មកវិញ។`,
        lateFailed: `⚠️ បរាជ័យក្នុងការ Save ស្ថានភាព (${code}) ទៅ Firebase! ស្ថានភាពត្រូវបានត្រឡប់ដើមវិញ។`,
        saved: (late) => (late
            ? `✅ បណ្តាញត្រឡប់មកវិញ — បាន${actionText}ស្ថានភាព Barcode (${code}) ក្នុង Firebase រួចរាល់!`
            : `✅ បាន${actionText}ស្ថានភាព Barcode (${code}) ក្នុង Firebase រួចរាល់!`)
    };
}

function pinnedCloseTime(barcode: ParcelBarcode, row: ParcelRow, closedAt: number | undefined) {
    const floor = Math.max(Number(barcode.createdAt ?? row.createdAt) || 0, barcodeSignBasis(barcode, row));
    return Number.isSafeInteger(closedAt) && floor > 0 && closedAt >= floor && closedAt <= getServerNow() ? closedAt : 0;
}

function settleRowClose(row: ParcelRow, desiredClosed: boolean, keepStamp: boolean, closeTime: () => number | undefined) {
    const allClosed = must(row.barcodes, 'barcodes').every((b) => b.isClosed);
    row.isClosed = allClosed;
    if (!allClosed) delete row.closedAt;
    else if (!keepStamp) row.closedAt = latestBarcodeCloseStamp(row, closeTime() as number);
    if (desiredClosed) {
        delete row.callMark;
        delete row.callMarkTime;
    }
}

function closeBarcodeHere(run: CloseRun, close: BarcodeClose) {
    const { code, row, barcode, opts, unchanged } = close;
    run.scanDate = row.scanDate || getFormattedDate();
    const itemWasClosedLocal = row.isClosed === true && typeof row.closedAt === 'number';
    if (!unchanged) {
        const localWasClosed = barcode.isClosed === true;
        applyBarcodeCloseState(barcode, run.desiredClosed, run.journal.closeTime());
        stampBarcodeCloser(barcode, localWasClosed, opts.closedBy);
    }
    settleRowClose(row, run.desiredClosed, unchanged && itemWasClosedLocal, run.journal.closeTime);
    const phoneKey = getPickupPhoneKey(row);
    const pickupKey = unchanged ? null : pickupBarcodeKey(code);
    if (pickupKey) run.journal.add(run.scanDate, [pickupKey]);
    markCloseHere(run, pickupKey ? [{ key: pickupKey, phoneKey, closed: run.desiredClosed }] : null);
}

function closeBarcodeOnServer(run: CloseRun, close: BarcodeClose, currentItem: ParcelRow | null) {
    if (!beginCloseAttempt(run, currentItem)) return;
    const { code, opts } = close, { desiredClosed, journal } = run;
    const serverWasClosed = Array.isArray(currentItem?.barcodes) && currentItem.barcodes.some((bc) => bc && bc.code === code && bc.isClosed === true);
    const planned = plannedClose(run, currentItem);
    if (planned) {
        if (planned.conflict) return;
        if (Array.isArray(planned.item?.barcodes)) planned.item.barcodes.forEach((bc) => {
            if (!bc || bc.code !== code) return;
            stampBarcodeCloser(bc, serverWasClosed, opts.closedBy);
            if (opts.claimCloser === true) claimBarcodeCloser(bc, opts.closedBy);
        });
        return planned.item;
    }
    const row = closeRowOf(run, currentItem);
    if (!row || !Array.isArray(row.barcodes)) return row;
    const b = row.barcodes.find((bc) => bc.code === code);
    if (!b) return row;
    if (opts.expectedSignIdentity !== undefined && barcodeSignIdentity(row, b) !== opts.expectedSignIdentity) return;
    if (!desiredClosed && barcodeZtoSigned(b)) {
        run.signedRefused = true;
        return;
    }
    const previousBarcodes = [{ ...b }];
    const stateUnchanged = !!b.isClosed === !!desiredClosed && (!desiredClosed || typeof b.closedAt === 'number');
    const itemWasClosed = row.isClosed === true && typeof row.closedAt === 'number';
    if (!stateUnchanged) {
        applyBarcodeCloseState(b, desiredClosed, journal.closeTime());
        stampBarcodeCloser(b, previousBarcodes[0]?.isClosed === true, opts.closedBy);
    }
    if (opts.claimCloser === true) claimBarcodeCloser(b, opts.closedBy);
    const serverPickupKey = pickupBarcodeKey(code);
    if (!admitCloseMarks(run, row, serverPickupKey && !stateUnchanged ? [{ key: serverPickupKey, phoneKey: getPickupPhoneKey(row), closed: desiredClosed }] : [])) return;
    settleRowClose(row, desiredClosed, stateUnchanged && itemWasClosed, journal.closeTime);
    journal.stampTransition(row, previousBarcodes);
    run.serverApplied = true;
    return row;
}

function barcodeCloseUndo(itemId: string, close: BarcodeClose) {
    const { code, row, barcode, opts } = close;
    const before = { closed: barcode.isClosed, rowClosed: row.isClosed };
    const barcodeStamps = keptFields(barcode, ['closedAt', 'closedBy']), rowStamps = keptFields(row, ['closedAt', 'callMark', 'callMarkTime']);
    return () => {
        const revertItem = dataState.scanHistory.find((i) => i === row);
        const revertB = revertItem && revertItem.barcodes ? revertItem.barcodes.find((b) => b.code === code) : null;
        if (!revertItem || !revertB || opts.expectedSignIdentity !== undefined && barcodeSignIdentity(revertItem, revertB) !== opts.expectedSignIdentity) return;
        revertB.isClosed = before.closed;
        putFieldsBack(revertB, barcodeStamps);
        revertItem.isClosed = before.rowClosed;
        putFieldsBack(revertItem, rowStamps);
        if (viewListModalShowing(itemId)) openViewListModal(itemId);
        refreshCurrentHistoryView();
    };
}

function reportBarcodeClose(report: object, code: string, result: RowResult, saved: object) {
    const settledItem = result?.snapshot?.val();
    const settledBarcode = barcodeEntriesOf(settledItem?.barcodes).find((entry) => entry.barcode?.code === code)?.barcode;
    Object.assign(report, { ...saved, itemId: settledItem?.id, scanDate: settledItem?.scanDate, barcode: settledBarcode ? { ...settledBarcode } : null });
}

export async function applyBarcodeCloseChange(itemId: string, barcodeCode: string, desiredClosed: boolean, options?: BarcodeCloseOptions | null) {
    const closeIsCurrent = closeSession();
    const opts: BarcodeCloseOptions = options || {};
    const silent = opts.silent === true;
    const refuse = (text: string) => { if (!silent) showToast(text); return false; };
    if (!firebaseState.db || !firebaseState.fb || !/^[a-zA-Z0-9_-]+$/.test(itemId)) return refuse(`⚠️ មិនទាន់ភ្ជាប់ Firebase ឬ ID មិនត្រឹមត្រូវ — ស្ថានភាព Barcode (${barcodeCode}) មិនត្រូវបានផ្លាស់ប្តូរ។`);

    const freshItem = dataState.scanHistory.find(i => i.id === itemId);
    if (rowOperationActive(freshItem)) return refuse("⏳ កញ្ចប់នេះកំពុងផ្ទៀងប្រាក់ — សូមរង់ចាំប្រតិបត្តិការបញ្ចប់។");
    const freshB = freshItem && freshItem.barcodes ? freshItem.barcodes.find(b => b.code === barcodeCode) : null;
    if (!freshItem || !freshB) return refuse(barcodeMovedOnText(barcodeCode));
    if (opts.expectedSignIdentity !== undefined && barcodeSignIdentity(freshItem, freshB) !== opts.expectedSignIdentity) return false;
    if (!desiredClosed && barcodeZtoSigned(freshB)) return refuse(ZTO_SIGNED_REOPEN_TEXT);

    const close: BarcodeClose = { code: barcodeCode, row: freshItem, barcode: freshB, opts, unchanged: !!(desiredClosed && freshB.isClosed && typeof freshB.closedAt === 'number') };
    const revertRow = barcodeCloseUndo(itemId, close);
    const key = pickupBarcodeKey(barcodeCode);
    const run = await openCloseRun(itemId, freshItem, desiredClosed, closeIsCurrent, {
        date: freshItem.scanDate || getFormattedDate(), keys: [key], adding: desiredClosed && !freshB.isClosed ? [key] : [], whole: false,
        closedAt: desiredClosed ? pinnedCloseTime(freshB, freshItem, opts.closedAt) : 0
    });
    if (!run) return false;
    closeBarcodeHere(run, close);
    if (opts.showModal !== false && viewListModalShowing(itemId)) openViewListModal(itemId);
    refreshCurrentHistoryView();

    const { settlementReport } = opts;
    return sendClose(run, {
        words: barcodeCloseWords(barcodeCode, desiredClosed ? "បិទ" : "បើក"), keys: [key].filter(Boolean), silent, revertRow,
        landed: (result) => { if (opts.claimCloser === true) settleClaimedCloser(itemId, barcodeCode, result?.snapshot?.val(), opts.expectedSignIdentity); },
        report: (result, saved) => { if (settlementReport && typeof settlementReport === 'object') reportBarcodeClose(settlementReport, barcodeCode, result, saved); }
    }, (currentItem) => closeBarcodeOnServer(run, close, currentItem));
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

    const barcodeList = item.barcodes || [{ code: item.barcode, cod: item.cod || 0, dod: item.dod || 0, isDeducted: false }];
    const targetB = barcodeList.find(b => b.code === code);
    const blocked = barcodeMoneyEditBlockText(item, code);
    if (blocked) { showToast(blocked); return; }
    if (itemHasRestoreMarkers(item)) { showToast('⏳ កញ្ចប់នេះកំពុងស្តារពីធុងសំរាម — សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️) រួចសាកកែម្តងទៀត។'); return; }
    const currentCod = targetB ? (parseParcelNumber(targetB.cod) || 0) : 0;
    const currentDod = targetB ? (parseParcelNumber(targetB.dod) || 0) : 0;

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
