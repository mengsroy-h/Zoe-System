import { barcodeMoneyEditBlockText, openEditBarcodePriceModal } from './barcode-ops';
import { dataState } from '../core/state';
import { showToast } from '../ui/toast';
import { openEditModal } from './entry-ops';
import { captureAuthDatabaseGuard, openExchangeRateModal } from './exchange-rate';
import { requestPinBeforeConfig } from './pin';

export function requestEditBarcodePrice(itemId?: string, code?: string) {
    const blocked = barcodeMoneyEditBlockText(dataState.scanHistory.find((item) => item.id === itemId), code);
    if (blocked) { showToast(blocked); return; }
    const isCurrent = captureAuthDatabaseGuard();
    requestPinBeforeConfig(() => {
        if (isCurrent()) openEditBarcodePriceModal(itemId, code);
    }, 'editBarcodePrice');
}

export function requestEditPhone(id?: string) {
    const isCurrent = captureAuthDatabaseGuard();
    requestPinBeforeConfig(() => {
        if (isCurrent()) openEditModal(id);
    }, 'editPhone');
}

export function requestEditExchangeRate() {
    const isCurrent = captureAuthDatabaseGuard();
    requestPinBeforeConfig(() => {
        if (isCurrent()) openExchangeRateModal();
    }, 'exchangeRate');
}
