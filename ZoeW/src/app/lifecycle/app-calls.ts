import { registerAppCalls } from '../../core/app-calls';
import { commitNow } from '../flush';
import { elementOf, videoElement, setFieldValue, attachPalmSignStream, activeElementIsInModal, activeElementIsTextField, focusFieldAsIs } from '../refs';
import { setupAuthListener } from '../../features/auth';
import { checkPinAndOpenConfig } from '../../features/config';
import { clearCustomerDataTableCache } from '../../features/customer-table-rows';
import { reportUnsavedRate } from '../../features/exchange-rate';
import { retryPendingActivation, proceedAfterLogin } from '../../features/license';
import { warmZtoLookupProxyNow } from '../../features/lookup-api';
import { refreshShopBoundUi } from '../../features/shop-bound-ui';
import { lookupFailureCooldownMs } from '../../features/lookup-cooldown';
import { afterHistorySync } from '../../features/after-history-sync';
import { probeDatabaseLiveness, renderConnectionStatus } from '../../services/connection';
import { resumeCleanups } from '../../features/cleanup-resume';
import { tellMoneyOutcome } from '../../features/money-messages';
import { applyCurrentFilter } from '../../features/monthly-report';
import { refreshNotifyView, refreshNotifyRemovedView, invalidateStaleNotifyViews } from '../../features/notifications';
import { originProbeAvailable, originProbeHolds } from '../../features/origin-probe';
import { barcodeHoldMs } from '../../features/known-origin';
import { refreshOpenParcelWindows } from '../../features/parcel-windows';
import { searchByPhone, hidePhoneSuggestions } from '../../features/phone-suggest';
import { warnUnfinishedRestores } from '../../features/restore';
import { restoreAwaitsCancellation, resumeBlockedRestoreCancellations, releaseStaleRestoreClaimForPurge } from '../../features/restore-claims';
import { triggerScanAction } from '../../features/scan-action';
import { returnCancelledScan } from '../../features/scan-queue';
import { endSessionUi, explainSessionEnd, runSessionExpiryCheck } from '../../features/session';
import { noteShopDevice } from '../../features/shop-device';
import { renderRecentlyDeleted } from '../../features/trash';
import { resetZtoFinalMarks, scheduleZtoFinalMarks } from '../../features/zto-final-marks';
import { abandonZtoSignedHolds } from '../../features/zto-signed-hold';
import { resumeZtoStatusSweep, scheduleZtoStatusSweep } from '../../features/zto-status';
import { clearZtoPickupStatusStore } from '../../features/zto-status-reset';
import { ztoAbandonCleanupIsHeld } from '../../features/zto-signed-sweep';
import { renderZtoSyncViews } from '../../features/zto-sync-bar';
import { persistZtoImportVerdict } from '../../services/zto-verdicts';
import { lookupAction } from '../action-registry';
import { clearLookupStatus } from '../../features/auto-lookup-state';
import { cancelZtoPalmSign, refreshPalmSignMode } from '../../features/zto-palm-sign';
import { cancelZtoPalmLogin } from '../../features/zto-palm-login';
import { cancelLicenseInvitation } from '../../features/license-invitations';
import { clearSheetImportSession, resetHealthCheck } from '../later-screens';
import { resetChangePin } from '../../features/pin-change';
import { resetPushScheduleSession } from '../../features/push';
import { refreshEntryPagePanels } from '../../ui/entry-list';
import { refreshCurrentHistoryView, scheduleHistoryViewRefresh } from '../../ui/history-refresh';
import { showToast, refreshLiveToasts, liveSuccessCount, noteConnectionTransition } from '../../ui/toast';

export function connectAppCalls() {
    registerAppCalls({
        showToast: (...args) => showToast(...args),
        refreshCurrentHistoryView: (...args) => refreshCurrentHistoryView(...args),
        scheduleHistoryViewRefresh: (...args) => scheduleHistoryViewRefresh(...args),
        refreshLiveToasts: (...args) => refreshLiveToasts(...args),
        liveSuccessCount: (...args) => liveSuccessCount(...args),
        noteConnectionTransition: (...args) => noteConnectionTransition(...args),
        refreshEntryPagePanels: (...args) => refreshEntryPagePanels(...args),
        commitNow: (...args) => commitNow(...args),
        elementOf: (...args) => elementOf(...args),
        videoElement: (...args) => videoElement(...args),
        setFieldValue: (...args) => setFieldValue(...args),
        attachPalmSignStream: (...args) => attachPalmSignStream(...args),
        setupAuthListener: (...args) => setupAuthListener(...args),
        endSessionUi: (...args) => endSessionUi(...args),
        explainSessionEnd: (...args) => explainSessionEnd(...args),
        runSessionExpiryCheck: (...args) => runSessionExpiryCheck(...args),
        retryPendingActivation: (...args) => retryPendingActivation(...args),
        checkPinAndOpenConfig: (...args) => checkPinAndOpenConfig(...args),
        refreshShopBoundUi: (...args) => refreshShopBoundUi(...args),
        noteShopDevice: (...args) => noteShopDevice(...args),
        clearCustomerDataTableCache: (...args) => clearCustomerDataTableCache(...args),
        afterHistorySync: (...args) => afterHistorySync(...args),
        probeDatabaseLiveness: (...args) => probeDatabaseLiveness(...args),
        renderConnectionStatus: (...args) => renderConnectionStatus(...args),
        resumeCleanups: (...args) => resumeCleanups(...args),
        tellMoneyOutcome: (...args) => tellMoneyOutcome(...args),
        applyCurrentFilter: (...args) => applyCurrentFilter(...args),
        renderRecentlyDeleted: (...args) => renderRecentlyDeleted(...args),
        refreshNotifyView: (...args) => refreshNotifyView(...args),
        refreshNotifyRemovedView: (...args) => refreshNotifyRemovedView(...args),
        invalidateStaleNotifyViews: (...args) => invalidateStaleNotifyViews(...args),
        refreshOpenParcelWindows: (...args) => refreshOpenParcelWindows(...args),
        warnUnfinishedRestores: (...args) => warnUnfinishedRestores(...args),
        reportUnsavedRate: (...args) => reportUnsavedRate(...args),
        triggerScanAction: (...args) => triggerScanAction(...args),
        searchByPhone: (...args) => searchByPhone(...args),
        returnCancelledScan: (...args) => returnCancelledScan(...args),
        warmZtoLookupProxyNow: (...args) => warmZtoLookupProxyNow(...args),
        lookupFailureCooldownMs: (...args) => lookupFailureCooldownMs(...args),
        resumeZtoStatusSweep: (...args) => resumeZtoStatusSweep(...args),
        clearZtoPickupStatusStore: (...args) => clearZtoPickupStatusStore(...args),
        resetZtoFinalMarks: (...args) => resetZtoFinalMarks(...args),
        persistZtoImportVerdict: (...args) => persistZtoImportVerdict(...args),
        restoreAwaitsCancellation: (...args) => restoreAwaitsCancellation(...args),
        resumeBlockedRestoreCancellations: (...args) => resumeBlockedRestoreCancellations(...args),
        releaseStaleRestoreClaimForPurge: (...args) => releaseStaleRestoreClaimForPurge(...args),
        barcodeHoldMs: (...args) => barcodeHoldMs(...args),
        originProbeAvailable: (...args) => originProbeAvailable(...args),
        originProbeHolds: (...args) => originProbeHolds(...args),
        ztoAbandonCleanupIsHeld: (...args) => ztoAbandonCleanupIsHeld(...args),
        abandonZtoSignedHolds: (...args) => abandonZtoSignedHolds(...args),
        lookupAction: (...args) => lookupAction(...args),
        activeElementIsInModal: (...args) => activeElementIsInModal(...args),
        activeElementIsTextField: (...args) => activeElementIsTextField(...args),
        focusFieldAsIs: (...args) => focusFieldAsIs(...args),
        hidePhoneSuggestions: (...args) => hidePhoneSuggestions(...args),
        clearLookupStatus: (...args) => clearLookupStatus(...args),
        cancelZtoPalmSign: (...args) => cancelZtoPalmSign(...args),
        cancelZtoPalmLogin: (...args) => cancelZtoPalmLogin(...args),
        cancelLicenseInvitation: (...args) => cancelLicenseInvitation(...args),
        renderZtoSyncViews: (...args) => renderZtoSyncViews(...args),
        scheduleZtoStatusSweep: (...args) => scheduleZtoStatusSweep(...args),
        scheduleZtoFinalMarks: (...args) => scheduleZtoFinalMarks(...args),
        refreshPalmSignMode: (...args) => refreshPalmSignMode(...args),
        resetHealthCheck: (...args) => resetHealthCheck(...args),
        clearSheetImportSession: (...args) => clearSheetImportSession(...args),
        resetChangePin: (...args) => resetChangePin(...args),
        resetPushScheduleSession: (...args) => resetPushScheduleSession(...args),
        proceedAfterLogin: (...args) => proceedAfterLogin(...args)
    });
}
