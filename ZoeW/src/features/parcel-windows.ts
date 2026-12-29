import { dataState, uiState } from '../core/state';
import { DB_LISTENER_KEY_HISTORY } from '../core/text';
import { viewListModalShowing } from '../services/network';
import { closeModal } from '../ui/modal';
import { showToast } from '../ui/toast';
import { openViewListModal } from './barcode-ops';
import { refreshScannedRemovalPreview } from './scan-remove';
import { cleanupInFlight } from '../domain/cleanup-journal';
import { dbListenerViewIsStale } from '../services/listener-health';

export function refreshOpenParcelWindows() {
    refreshScannedRemovalPreview();
    const itemId = uiState.activeParentItemId;
    if (!viewListModalShowing(itemId as string)) return;
    if (dataState.scanHistory.some(i => i.id === itemId)) { openViewListModal(itemId as string); return; }
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY)) return;
    closeModal('viewListModal');
    if (!cleanupInFlight.has(itemId as string)) showToast('⚠️ កញ្ចប់នេះលែងមានក្នុងបញ្ជីទៀតហើយ (ប្រហែលត្រូវបានលុប ឬដកពីឧបករណ៍ផ្សេង)។');
}
