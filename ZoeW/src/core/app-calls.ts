import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { RefName } from '../app/refs';
import type { ScanImportBinding, ScanImportProof } from '../services/scan-import-proof';
import type { BackendUser } from '../services/backend-types';
import type { ManualScanFill, ScanReport } from './scan-report';
import type { ToastKind } from '../ui/view-types';
import type { MoneyOutcome } from './money-outcome';

export interface AppCalls {
    showToast: (msg: string, kind?: ToastKind | null, momentary?: boolean) => number;
    reannounceOrShowToast: (msg: string) => number;
    refreshCurrentHistoryView: () => void;
    scheduleHistoryViewRefresh: () => void;
    refreshLiveToasts: () => void;
    liveSuccessCount: () => number;
    noteConnectionTransition: (prev: string | null, next: string | null) => void;
    refreshEntryPagePanels: () => void;
    commitNow: () => void;
    elementOf: (name: RefName) => HTMLElement | null;
    videoElement: (name: 'video' | 'configQrVideo' | 'palmSignVideo') => HTMLVideoElement | null;
    setFieldValue: (name: RefName, value: string) => void;
    attachPalmSignStream: (stream: MediaStream | null) => Promise<void>;
    setupAuthListener: () => void;
    endSessionUi: () => void;
    explainSessionEnd: (reason: string) => void;
    runSessionExpiryCheck: () => Promise<boolean>;
    retryPendingActivation: () => Promise<boolean>;
    checkPinAndOpenConfig: (isFirstTime?: boolean) => void;
    refreshShopBoundUi: () => void;
    noteShopDevice: () => Promise<boolean>;
    clearCustomerDataTableCache: () => void;
    applyCurrentFilter: () => void;
    afterHistorySync: () => void;
    resumeCleanups: () => Promise<void>;
    tellMoneyOutcome: (outcome: MoneyOutcome) => void;
    probeDatabaseLiveness: (reason?: string) => Promise<boolean | null>;
    renderConnectionStatus: () => void;
    renderRecentlyDeleted: () => void;
    refreshNotifyView: () => void;
    refreshNotifyRemovedView: () => void;
    invalidateStaleNotifyViews: () => void;
    refreshOpenParcelWindows: () => void;
    warnUnfinishedRestores: () => void;
    reportUnsavedRate: (value: unknown) => Promise<void>;
    triggerScanAction: (barcode: unknown, report?: ScanReport, manual?: ManualScanFill) => void;
    searchByPhone: () => void;
    returnCancelledScan: (record: { id: string; barcode?: string; mode?: string }) => void;
    warmZtoLookupProxyNow: () => void;
    lookupFailureCooldownMs: (kind: string) => number;
    resumeZtoStatusSweep: () => void;
    clearZtoPickupStatusStore: () => void;
    resetZtoFinalMarks: () => void;
    persistZtoImportVerdict: (binding: Omit<ScanImportBinding, 'v'> & { v: number }, proof: ScanImportProof) => string;
    restoreAwaitsCancellation: (item: DeletedParcelRow | null | undefined) => boolean;
    resumeBlockedRestoreCancellations: () => Promise<void>;
    releaseStaleRestoreClaimForPurge: (id: string | null | undefined, isCurrent?: () => boolean) => Promise<boolean>;
    barcodeHoldMs: (item: Pick<ParcelRow, 'origins'> | null | undefined, barcode: { code?: unknown } | null | undefined) => number;
    originProbeAvailable: () => boolean;
    originProbeHolds: (item: ParcelRow | null | undefined, parentCreatedAt: number, now: number, available: boolean) => Set<string | undefined>;
    ztoAbandonCleanupIsHeld: (ripeAt?: number) => boolean;
    abandonZtoSignedHolds: (item: ParcelRow | null | undefined, itemTimestamp: number, currentTime: number, holdOf?: ((barcode: ParcelBarcode | null | undefined) => number) | null) => Set<unknown>;
    lookupAction: (name: string) => ((...args: unknown[]) => unknown) | null;
    activeElementIsInModal: () => boolean;
    activeElementIsTextField: () => boolean;
    focusFieldAsIs: (name: RefName) => void;
    hidePhoneSuggestions: () => void;
    clearLookupStatus: () => void;
    cancelZtoPalmSign: () => void;
    cancelZtoPalmLogin: () => void;
    cancelLicenseInvitation: () => void;
    renderZtoSyncViews: (dataToScan?: ParcelRow[], trashToScan?: DeletedParcelRow[]) => void;
    scheduleZtoStatusSweep: (delayMs?: number) => void;
    scheduleZtoFinalMarks: () => void;
    refreshPalmSignMode: () => void;
    resetHealthCheck: () => void;
    clearSheetImportSession: () => void;
    resetChangePin: () => void;
    resetPushScheduleSession: () => void;
    proceedAfterLogin: (user: BackendUser | null, myAuthGeneration: number) => Promise<boolean>;
}

let registered: AppCalls | null = null;

export function registerAppCalls(calls: AppCalls) {
    registered = calls;
}

function noteMissingAppCall(name: string) {
    const error = new Error('APP_CALL_NOT_REGISTERED: ' + name);
    console.error(error);
    if (window.ZoeErrors) window.ZoeErrors.capture(error, { zone: 'data', context: 'appCalls', call: name });
    return error;
}

export function appCallsRegistered(where: string) {
    if (registered) return true;
    noteMissingAppCall(where);
    return false;
}

function appCall<Name extends keyof AppCalls>(name: Name): AppCalls[Name] {
    if (!registered) throw noteMissingAppCall(name);
    return registered[name];
}

export const showToast: AppCalls['showToast'] = (...args) => appCall('showToast')(...args);
export const reannounceOrShowToast: AppCalls['reannounceOrShowToast'] = (...args) => appCall('reannounceOrShowToast')(...args);
export const refreshCurrentHistoryView: AppCalls['refreshCurrentHistoryView'] = (...args) => appCall('refreshCurrentHistoryView')(...args);
export const restoreAwaitsCancellation: AppCalls['restoreAwaitsCancellation'] = (...args) => appCall('restoreAwaitsCancellation')(...args);
export const resumeBlockedRestoreCancellations: AppCalls['resumeBlockedRestoreCancellations'] = (...args) => appCall('resumeBlockedRestoreCancellations')(...args);
export const releaseStaleRestoreClaimForPurge: AppCalls['releaseStaleRestoreClaimForPurge'] = (...args) => appCall('releaseStaleRestoreClaimForPurge')(...args);
export const barcodeHoldMs: AppCalls['barcodeHoldMs'] = (...args) => appCall('barcodeHoldMs')(...args);
export const originProbeAvailable: AppCalls['originProbeAvailable'] = (...args) => appCall('originProbeAvailable')(...args);
export const originProbeHolds: AppCalls['originProbeHolds'] = (...args) => appCall('originProbeHolds')(...args);
export const ztoAbandonCleanupIsHeld: AppCalls['ztoAbandonCleanupIsHeld'] = (...args) => appCall('ztoAbandonCleanupIsHeld')(...args);
export const abandonZtoSignedHolds: AppCalls['abandonZtoSignedHolds'] = (...args) => appCall('abandonZtoSignedHolds')(...args);
export const scheduleHistoryViewRefresh: AppCalls['scheduleHistoryViewRefresh'] = (...args) => appCall('scheduleHistoryViewRefresh')(...args);
export const refreshLiveToasts: AppCalls['refreshLiveToasts'] = (...args) => appCall('refreshLiveToasts')(...args);
export const liveSuccessCount: AppCalls['liveSuccessCount'] = (...args) => appCall('liveSuccessCount')(...args);
export const noteConnectionTransition: AppCalls['noteConnectionTransition'] = (...args) => appCall('noteConnectionTransition')(...args);
export const refreshEntryPagePanels: AppCalls['refreshEntryPagePanels'] = (...args) => appCall('refreshEntryPagePanels')(...args);
export const commitNow: AppCalls['commitNow'] = (...args) => appCall('commitNow')(...args);
export const elementOf: AppCalls['elementOf'] = (...args) => appCall('elementOf')(...args);
export const videoElement: AppCalls['videoElement'] = (...args) => appCall('videoElement')(...args);
export const setFieldValue: AppCalls['setFieldValue'] = (...args) => appCall('setFieldValue')(...args);
export const attachPalmSignStream: AppCalls['attachPalmSignStream'] = (...args) => appCall('attachPalmSignStream')(...args);
export const setupAuthListener: AppCalls['setupAuthListener'] = (...args) => appCall('setupAuthListener')(...args);
export const endSessionUi: AppCalls['endSessionUi'] = (...args) => appCall('endSessionUi')(...args);
export const explainSessionEnd: AppCalls['explainSessionEnd'] = (...args) => appCall('explainSessionEnd')(...args);
export const runSessionExpiryCheck: AppCalls['runSessionExpiryCheck'] = (...args) => appCall('runSessionExpiryCheck')(...args);
export const retryPendingActivation: AppCalls['retryPendingActivation'] = (...args) => appCall('retryPendingActivation')(...args);
export const checkPinAndOpenConfig: AppCalls['checkPinAndOpenConfig'] = (...args) => appCall('checkPinAndOpenConfig')(...args);
export const refreshShopBoundUi: AppCalls['refreshShopBoundUi'] = (...args) => appCall('refreshShopBoundUi')(...args);
export const noteShopDevice: AppCalls['noteShopDevice'] = (...args) => appCall('noteShopDevice')(...args);
export const clearCustomerDataTableCache: AppCalls['clearCustomerDataTableCache'] = (...args) => appCall('clearCustomerDataTableCache')(...args);
export const afterHistorySync: AppCalls['afterHistorySync'] = (...args) => appCall('afterHistorySync')(...args);
export const probeDatabaseLiveness: AppCalls['probeDatabaseLiveness'] = (...args) => appCall('probeDatabaseLiveness')(...args);
export const renderConnectionStatus: AppCalls['renderConnectionStatus'] = (...args) => appCall('renderConnectionStatus')(...args);
export const resumeCleanups: AppCalls['resumeCleanups'] = (...args) => appCall('resumeCleanups')(...args);
export const tellMoneyOutcome: AppCalls['tellMoneyOutcome'] = (...args) => appCall('tellMoneyOutcome')(...args);
export const applyCurrentFilter: AppCalls['applyCurrentFilter'] = (...args) => appCall('applyCurrentFilter')(...args);
export const renderRecentlyDeleted: AppCalls['renderRecentlyDeleted'] = (...args) => appCall('renderRecentlyDeleted')(...args);
export const refreshNotifyView: AppCalls['refreshNotifyView'] = (...args) => appCall('refreshNotifyView')(...args);
export const refreshNotifyRemovedView: AppCalls['refreshNotifyRemovedView'] = (...args) => appCall('refreshNotifyRemovedView')(...args);
export const invalidateStaleNotifyViews: AppCalls['invalidateStaleNotifyViews'] = (...args) => appCall('invalidateStaleNotifyViews')(...args);
export const refreshOpenParcelWindows: AppCalls['refreshOpenParcelWindows'] = (...args) => appCall('refreshOpenParcelWindows')(...args);
export const warnUnfinishedRestores: AppCalls['warnUnfinishedRestores'] = (...args) => appCall('warnUnfinishedRestores')(...args);
export const reportUnsavedRate: AppCalls['reportUnsavedRate'] = (...args) => appCall('reportUnsavedRate')(...args);
export const triggerScanAction: AppCalls['triggerScanAction'] = (...args) => appCall('triggerScanAction')(...args);
export const searchByPhone: AppCalls['searchByPhone'] = (...args) => appCall('searchByPhone')(...args);
export const returnCancelledScan: AppCalls['returnCancelledScan'] = (...args) => appCall('returnCancelledScan')(...args);
export const warmZtoLookupProxyNow: AppCalls['warmZtoLookupProxyNow'] = (...args) => appCall('warmZtoLookupProxyNow')(...args);
export const lookupFailureCooldownMs: AppCalls['lookupFailureCooldownMs'] = (...args) => appCall('lookupFailureCooldownMs')(...args);
export const resumeZtoStatusSweep: AppCalls['resumeZtoStatusSweep'] = (...args) => appCall('resumeZtoStatusSweep')(...args);
export const clearZtoPickupStatusStore: AppCalls['clearZtoPickupStatusStore'] = (...args) => appCall('clearZtoPickupStatusStore')(...args);
export const resetZtoFinalMarks: AppCalls['resetZtoFinalMarks'] = (...args) => appCall('resetZtoFinalMarks')(...args);
export const persistZtoImportVerdict: AppCalls['persistZtoImportVerdict'] = (...args) => appCall('persistZtoImportVerdict')(...args);
export const lookupAction: AppCalls['lookupAction'] = (...args) => appCall('lookupAction')(...args);
export const activeElementIsInModal: AppCalls['activeElementIsInModal'] = (...args) => appCall('activeElementIsInModal')(...args);
export const activeElementIsTextField: AppCalls['activeElementIsTextField'] = (...args) => appCall('activeElementIsTextField')(...args);
export const focusFieldAsIs: AppCalls['focusFieldAsIs'] = (...args) => appCall('focusFieldAsIs')(...args);
export const hidePhoneSuggestions: AppCalls['hidePhoneSuggestions'] = (...args) => appCall('hidePhoneSuggestions')(...args);
export const clearLookupStatus: AppCalls['clearLookupStatus'] = (...args) => appCall('clearLookupStatus')(...args);
export const cancelZtoPalmSign: AppCalls['cancelZtoPalmSign'] = (...args) => appCall('cancelZtoPalmSign')(...args);
export const cancelZtoPalmLogin: AppCalls['cancelZtoPalmLogin'] = (...args) => appCall('cancelZtoPalmLogin')(...args);
export const cancelLicenseInvitation: AppCalls['cancelLicenseInvitation'] = (...args) => appCall('cancelLicenseInvitation')(...args);
export const renderZtoSyncViews: AppCalls['renderZtoSyncViews'] = (...args) => appCall('renderZtoSyncViews')(...args);
export const scheduleZtoStatusSweep: AppCalls['scheduleZtoStatusSweep'] = (...args) => appCall('scheduleZtoStatusSweep')(...args);
export const scheduleZtoFinalMarks: AppCalls['scheduleZtoFinalMarks'] = (...args) => appCall('scheduleZtoFinalMarks')(...args);
export const refreshPalmSignMode: AppCalls['refreshPalmSignMode'] = (...args) => appCall('refreshPalmSignMode')(...args);
export const clearSheetImportSession: AppCalls['clearSheetImportSession'] = (...args) => appCall('clearSheetImportSession')(...args);
export const resetHealthCheck: AppCalls['resetHealthCheck'] = (...args) => appCall('resetHealthCheck')(...args);
export const resetChangePin: AppCalls['resetChangePin'] = (...args) => appCall('resetChangePin')(...args);
export const resetPushScheduleSession: AppCalls['resetPushScheduleSession'] = (...args) => appCall('resetPushScheduleSession')(...args);
export const proceedAfterLogin: AppCalls['proceedAfterLogin'] = (...args) => appCall('proceedAfterLogin')(...args);
