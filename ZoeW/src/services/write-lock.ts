import { showToast } from '../ui/toast';
import { connectionFlowSnapshot } from './connection-flow';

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
    if (connectionFlowSnapshot().phase !== 'blocked') return false;
    showToast('⚠️ ' + what + 'មិនបានធ្វើទេ — ការសរសេរចាស់ក្នុងឧបករណ៍នេះមិនទាន់ផ្ទៀងផ្ទាត់។ សូមពិនិត្យកញ្ចប់ និងចំណូល រួចបើក ☰ ➜ «ឧបករណ៍» ➜ «លុបការសរសេររង់ចាំ» (PIN)។');
    return true;
}
