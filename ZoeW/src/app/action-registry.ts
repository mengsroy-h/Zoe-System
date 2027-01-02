import { openZtoPalmSign } from '../features/zto-palm-sign';
import { explainZtoReopenLock, explainZtoRestoreBlock } from '../features/zto-final-marks';
import { toggleDrawerGroup } from '../core/actions';
import { askForgetAppLockPin, drawerAppLockFlow, forgetAppLockPin, runAppLockBiometric, submitAppLockForm } from '../features/app-lock';
import { logoutApp } from '../features/auth';
import { retrySessionVerification } from '../features/session';
import { backToLoginForm, openResetPasswordForm, submitRegisterForm, submitResetPasswordForm } from '../features/account';
import { openRegisterForm } from '../features/pending-invite';
import { closeEditBarcodeModal, saveEditedBarcodePrice, toggleIndividualBarcodeClose } from '../features/barcode-ops';
import { openViewListModal } from '../features/barcode-remove';
import { runBiometricUnlock } from '../features/biometric';
import { connectLabelPrinter, disconnectLabelPrinter, printLatestPhoneLabel, toggleLabelAutoPrint, toggleLabelFastSend } from '../features/label-printer';
import { applySetupLinkFromInput, cancelPinEntryFlow, cancelPinSetupFlow, connectPendingSetupLink, saveFirebaseConfig, selectConfigBackend, toggleConfigManual } from '../features/config';
import { closeConfigQrScanner, decodeConfigQrImage, openConfigQrScanner } from '../features/config-qr';
import { filterCustomerDataTable, reloadCustomerDataTable } from '../features/customer-table';
import { pullSheetListToScanQueue } from '../features/sheet-list-pull';
import { closeCameraManually, submitManualBarcode } from '../features/daily-stats';
import { handleCallAction, openCallMarkModal, saveEditedPhone, setCallMark, toggleCloseStatus } from '../features/entry-ops';
import { requestEditBarcodePrice, requestEditPhone } from '../features/protected-edits';
import { saveExchangeRate } from '../features/exchange-rate';
import { exportDataAsCsvForSheets, exportDataAsExcel, exportDataAsPDF } from '../features/export';
import { openBatchScanModal, startBatchScan, stopBatchScan, updateBatchScanCount } from '../features/batch-scan';
import { toggleRememberPassword } from '../features/password-memory';
import { submitLicenseInvitation, cancelLicenseInvitation, editLicenseInvitation } from '../features/license-invitations';
import { submitActivationKey, repairSeatEnrollmentIdentity, prepareSeatEnrollment, clearSeatEnrollment, openSeatEnrollment, closeSeatEnrollment } from '../features/license';
import { openLockerPicker, saveLockerSettings, selectCustomLocker } from '../features/locker';
import { cancelLocationChange, confirmLocationChange } from '../features/locker-assign';
import { saveLookupApiConfig, selectLookupMode, testLookupApiConfig } from '../features/lookup-config';
import { connectSharedZtoPalm, disconnectZtoPalm, submitZtoPalmLogin } from '../features/zto-palm-login';
import { exportMonthlyReportAsExcel, exportMonthlyReportAsPDF, renderMonthlyReport } from '../features/monthly-report';
import { decodeImageFile, searchByPhone } from '../features/phone-suggest';
import { saveNewSecurityPin, submitSecurityPinForm, verifySecurityPin } from '../features/pin';
import { cancelChangePinFlow, drawerChangePinFlow, saveChangedSecurityPin } from '../features/pin-change';
import { cancelPermanentDelete, executePermanentDelete, executeRestoreItem, promptPermanentDelete } from '../features/restore';
import { confirmPhone } from '../features/scan-action';
import { cancelScannedRemoval, confirmScannedRemoval, setEntryScanMode } from '../features/scan-remove';
import { drawerDiscardPendingWritesFlow, drawerResolvePriceOperationsFlow, drawerResolveScanEvidenceFlow } from '../features/pending-writes';
import { openCollectedStatsModal, openDailyStatsModal, renameShopDevice, submitManualAdjustment } from '../features/stats-modals';
import { cancelRestoreItem, closeRecentlyDeletedModal, filterRecentlyDeleted, promptRestoreDeletedItem, showMoreTrashRows, toggleTrashGroup, toggleTrashReasonFilter } from '../features/trash';
import { closeZtoListSyncModal, drawerZtoListSyncFlow, openZtoListSyncModal, runZtoListSyncPreview } from '../features/zto-list-sync';
import { importZtoListRows } from '../features/zto-list-import';
import { drawerZtoAutoCloseFlow, recheckZtoPickupStatus } from '../features/zto-status';
import { closeZtoSyncModal, openZtoSyncModal } from '../features/zto-sync-bar';
import { requestCameraPermission, toggleTorch } from '../services/camera';
import { setThemePreference } from '../ui/theme';
import { debouncedSearchByPhone } from '../services/scan-engine';
import { renderEntryList, renderLockerList } from '../ui/entry-list';
import { acceptAsk } from '../ui/ask';
import { closeModal, dismissPhoneModal } from '../ui/modal';
import { filterDataByCustomDate, filterDataByDate, moreMenuClearHistory, moreMenuDelete, moreMenuEditPhone, moreMenuExchangeRate, moreMenuExport, moreMenuManualAdjust, moreMenuMonthlyReport, moreMenuRecentlyDeleted, moreMenuResetPickup, moreMenuViewList, toggleHeaderMoreDropdown, toggleMoreDropdown } from '../features/more-menu';
import { openSideDrawer, switchAppPage } from '../ui/page-nav';
import { closeSideDrawer } from '../ui/drawer-state';
import { checkForAppUpdate, openNotifyDrawer, toggleNotifyGroup } from '../features/notifications';
import { cancelApkUpdate, startApkUpdate } from '../features/apk-update';
import { showMoreHistoryRows } from '../ui/history-render';
import { clearNotifications, togglePush } from '../features/push';
import { submitLoginForm, drawerConfigFlow, drawerLockerSettingsFlow, drawerCustomerTableFlow, drawerBiometricFlow, drawerAuthFlow, promptLogout, cancelLogout, confirmLogout } from '../features/drawer-flows';
import { healthScreen, lookupScreen, sheetScreen } from './later-screens';

type RegisteredAction = (...args: never[]) => unknown;
type CallableAction = (...args: unknown[]) => unknown;

type SheetParts = NonNullable<ReturnType<typeof sheetScreen.ready>>;
type LookupParts = NonNullable<ReturnType<typeof lookupScreen.ready>>;
type HealthParts = NonNullable<ReturnType<typeof healthScreen.ready>>;

function onSheet(name: Exclude<keyof SheetParts, 'SheetImportModal'>): RegisteredAction {
    return (...args) => sheetScreen.run((parts) => { parts[name](...args); });
}

function onLookup(name: Exclude<keyof LookupParts, 'LookupApiConfigModal'>): RegisteredAction {
    return () => lookupScreen.run((parts) => { parts[name](); });
}

function onHealth(name: Exclude<keyof HealthParts, 'HealthCheckModal'>): RegisteredAction {
    return (...args) => healthScreen.run((parts) => { parts[name](...args); });
}

export const ACTION_REGISTRY: Record<string, RegisteredAction> = Object.freeze({
    acceptAsk,
    retrySessionVerification,
    openZtoPalmSign,
    connectSharedZtoPalm,
    disconnectZtoPalm,
    submitZtoPalmLogin,
    applySetupLinkFromInput,
    applySheetImportHeaderRow: onSheet('applySheetImportHeaderRow'),
    askForgetAppLockPin,
    backToLoginForm,
    cancelApkUpdate,
    cancelLocationChange,
    cancelLogout,
    cancelPermanentDelete,
    cancelPinEntryFlow,
    cancelPinSetupFlow,
    cancelChangePinFlow,
    drawerChangePinFlow,
    saveChangedSecurityPin,
    cancelRestoreItem,
    cancelScannedRemoval,
    checkForAppUpdate,
    clearNotifications,
    closeCameraManually,
    closeConfigQrScanner,
    closeEditBarcodeModal,
    closeModal,
    closeRecentlyDeletedModal,
    closeSheetImportModal: onSheet('closeSheetImportModal'),
    closeSideDrawer,
    closeZtoListSyncModal,
    closeZtoSyncModal,
    confirmLocationChange,
    confirmLogout,
    promptLogout,
    confirmPhone,
    confirmScannedRemoval,
    connectPendingSetupLink,
    debouncedSearchByPhone,
    decodeConfigQrImage,
    decodeImageFile,
    dismissPhoneModal,
    drawerAppLockFlow,
    drawerAuthFlow,
    drawerBiometricFlow,
    drawerConfigFlow,
    drawerCustomerTableFlow,
    drawerDiscardPendingWritesFlow,
    drawerLockerSettingsFlow,
    drawerLookupApiFlow: onLookup('drawerLookupApiFlow'),
    drawerResolveScanEvidenceFlow,
    drawerResolvePriceOperationsFlow,
    drawerSheetImportFlow: onSheet('drawerSheetImportFlow'),
    drawerZtoAutoCloseFlow,
    drawerZtoListSyncFlow,
    editSheetImportConfig: onSheet('editSheetImportConfig'),
    executePermanentDelete,
    executeRestoreItem,
    explainZtoReopenLock,
    explainZtoRestoreBlock,
    exportDataAsCsvForSheets,
    exportDataAsExcel,
    exportDataAsPDF,
    exportMonthlyReportAsExcel,
    exportMonthlyReportAsPDF,
    filterCustomerDataTable,
    filterDataByCustomDate,
    filterDataByDate,
    filterRecentlyDeleted,
    forgetAppLockPin,
    handleCallAction,
    handleSheetImportFileInput: onSheet('handleSheetImportFileInput'),
    importZtoListRows,
    loadSheetImportSelectedSheet: onSheet('loadSheetImportSelectedSheet'),
    logoutApp,
    moreMenuClearHistory,
    moreMenuDelete,
    moreMenuEditPhone,
    moreMenuExchangeRate,
    moreMenuExport,
    moreMenuManualAdjust,
    moreMenuMonthlyReport,
    moreMenuRecentlyDeleted,
    moreMenuResetPickup,
    moreMenuViewList,
    openBatchScanModal,
    openCallMarkModal,
    pullSheetListToScanQueue,
    reloadCustomerDataTable,
    openCollectedStatsModal,
    renameShopDevice,
    openConfigQrScanner,
    openDailyStatsModal,
    requestEditBarcodePrice,
    requestEditPhone,
    openHealthCheck: onHealth('openHealthCheck'),
    openLockerPicker,
    openNotifyDrawer,
    openRegisterForm,
    openResetPasswordForm,
    openSideDrawer,
    openViewListModal,
    openZtoListSyncModal,
    openZtoSyncModal,
    pickSheetImportFile: onSheet('pickSheetImportFile'),
    promptPermanentDelete,
    promptRestoreDeletedItem,
    recheckZtoPickupStatus,
    renderEntryList,
    renderLockerList,
    renderMonthlyReport,
    renderSheetImportPreview: onSheet('renderSheetImportPreview'),
    requestCameraPermission,
    resetSheetImportFileSelection: onSheet('resetSheetImportFileSelection'),
    runAppLockBiometric,
    runBiometricUnlock,
    runHealthCheck: onHealth('runHealthCheck'),
    runSheetImport: onSheet('runSheetImport'),
    runSheetImportClear: onSheet('runSheetImportClear'),
    runZtoListSyncPreview,
    saveEditedBarcodePrice,
    saveEditedPhone,
    saveExchangeRate,
    saveFirebaseConfig,
    saveLockerSettings,
    saveLookupApiConfig,
    selectLookupMode,
    saveNewSecurityPin,
    saveSheetImportConfig: onSheet('saveSheetImportConfig'),
    searchByPhone,
    selectConfigBackend,
    selectCustomLocker,
    setCallMark,
    setEntryScanMode,
    setThemePreference,
    startNextStepZto: onLookup('startNextStepZto'),
    showMoreHistoryRows,
    showMoreTrashRows,
    startApkUpdate,
    startBatchScan,
    stopBatchScan,
    submitLicenseInvitation,
    cancelLicenseInvitation,
    editLicenseInvitation,
    submitActivationKey,
    repairSeatEnrollmentIdentity,
    prepareSeatEnrollment,
    clearSeatEnrollment,
    openSeatEnrollment,
    closeSeatEnrollment,
    submitAppLockForm,
    submitLoginForm,
    submitManualAdjustment,
    submitManualBarcode,
    submitRegisterForm,
    submitResetPasswordForm,
    submitSecurityPinForm,
    switchAppPage,
    testLookupApiConfig,
    toggleCloseStatus,
    toggleConfigManual,
    toggleDrawerGroup,
    toggleHeaderMoreDropdown,
    toggleIndividualBarcodeClose,
    toggleMoreDropdown,
    toggleNotifyGroup,
    togglePush,
    toggleRememberPassword,
    toggleTorch,
    toggleTrashGroup,
    toggleTrashReasonFilter,
    updateBatchScanCount,
    verifySecurityPin,
    connectLabelPrinter,
    disconnectLabelPrinter,
    printLatestPhoneLabel,
    toggleLabelAutoPrint,
    toggleLabelFastSend,
});

export const ACTION_NAMES: readonly string[] = Object.freeze(Object.keys(ACTION_REGISTRY));

export function lookupAction(name: string): CallableAction | null {
    if (!name || !Object.prototype.hasOwnProperty.call(ACTION_REGISTRY, name)) return null;
    const fn = ACTION_REGISTRY[name];
    return typeof fn === 'function' ? fn as CallableAction : null;
}
