import { STORAGE_FULL_TEXT, appLocalStore, storeHasRoom } from '../core/storage';
import { connectionFlowSnapshot } from './connection-flow';
import { showToast } from '../core/app-calls';

export const WRITE_ACTIONS: ReadonlySet<string> = new Set([
    'confirmLocationChange',
    'confirmPhone',
    'confirmScannedRemoval',
    'drawerResolvePriceOperationsFlow',
    'drawerResolveScanEvidenceFlow',
    'executePermanentDelete',
    'executeRestoreItem',
    'importZtoListRows',
    'moreMenuClearHistory',
    'moreMenuDelete',
    'moreMenuEditPhone',
    'moreMenuExchangeRate',
    'moreMenuManualAdjust',
    'moreMenuResetPickup',
    'promptPermanentDelete',
    'promptRestoreDeletedItem',
    'requestEditBarcodePrice',
    'requestEditPhone',
    'saveEditedBarcodePrice',
    'saveEditedPhone',
    'saveExchangeRate',
    'setCallMark',
    'submitManualAdjustment',
    'toggleCloseStatus',
    'toggleIndividualBarcodeClose'
]);

export function writeLocked(what = '') {
    const blocked = connectionFlowSnapshot().phase === 'blocked';
    if (!blocked && storeHasRoom(appLocalStore)) return false;
    showToast('⚠️ ' + what + 'មិនបានធ្វើទេ — ' + (!blocked ? STORAGE_FULL_TEXT : 'ការសរសេរចាស់ក្នុងឧបករណ៍នេះមិនទាន់ផ្ទៀងផ្ទាត់។ សូមពិនិត្យកញ្ចប់ និងចំណូល រួចបើក ☰ ➜ «ឧបករណ៍» ➜ «លុបការសរសេររង់ចាំ» (PIN)។'));
    return true;
}
