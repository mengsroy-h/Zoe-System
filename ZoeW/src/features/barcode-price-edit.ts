import { admitPriceOperation, capturePriceOperation, priceOperationCurrent, rowOperationActive } from '../services/row-operation-lock';
import { modalIsOpen, setModalDisplay } from '../core/modals';
import { fieldHasBadInput, fieldValue, focusField, setFieldValue } from '../app/refs';
import { domText, viewState } from '../core/view-state';
import { dataState, uiState } from '../core/state';
import { barcodeEntriesOf, itemHasRestoreMarkers } from '../domain/barcode';
import { TRASH_WRITE_SLOW_NOTICE_MS } from '../domain/time-limits';
import { notifyIfSlow, viewListModalShowing } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { finishPriceOperation, withPriceOperationLock } from '../services/price-operation';
import { SCAN_MONEY_MAX, parseParcelNumber } from '../domain/parcel-number';
import { ZTO_MONEY_LOCK_TEXT, moneyEditBlockText, ztoLookupConnected } from './data-source';
import { readRestoreServerNode } from '../services/server-node';
import { quietFailure } from '../core/quiet';
import { roundMoney } from '../core/money';
import { openViewListModal } from './barcode-list';
import type { ParcelRow } from '../domain/parcel';

export function barcodeMoneyEditBlockText(item: ParcelRow | null | undefined, code: string | null | undefined) {
    const matches = barcodeEntriesOf(item?.barcodes).filter(({ barcode }) => barcode?.code === code);
    return moneyEditBlockText(matches.length === 1 ? matches[0].barcode : null);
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
        const matches = barcodeEntriesOf(item.barcodes).filter(({ barcode }) => barcode?.code === uiState.activeEditingBarcode);
        const legacyPrecision = matches.length === 1 && [matches[0].barcode.cod, matches[0].barcode.dod]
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
