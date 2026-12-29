import { refreshCurrentHistoryView, refreshEntryPagePanels, refreshNotifyView, refreshOpenParcelWindows, warnUnfinishedRestores } from '../core/app-calls';
import { ztoState } from '../core/state';
import { CLEANUP_SWEEP_BATCH, runAutomaticCleanupRules } from '../domain/cleanup';
import { resumeInterruptedCleanups } from '../domain/cleanup-recovery';
import { resumePickupIntents } from '../domain/pickup';
import { updateRecentPhonesList } from '../services/db-listeners';
import { resumePriceOperations } from '../services/price-operation';
import { resumePendingScanOperations } from '../services/scan-operation';
import { warnPendingScans } from '../services/scan-pending';

export function afterHistorySync() {
    if (!(typeof ztoState.ztoListSyncInFlight === 'boolean' && ztoState.ztoListSyncInFlight)) {
        runAutomaticCleanupRules(CLEANUP_SWEEP_BATCH);
        resumeInterruptedCleanups();
        resumePickupIntents();
        resumePendingScanOperations();
        resumePriceOperations();
    } else warnPendingScans();
    warnUnfinishedRestores();
    refreshCurrentHistoryView();
    updateRecentPhonesList();
    refreshEntryPagePanels();
    refreshNotifyView();
    refreshOpenParcelWindows();
}
