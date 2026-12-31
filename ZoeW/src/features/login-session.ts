import { endPanelGlideSnapPause } from '../app/behaviors/panel-motion';
import { setPhoneSearchPulledUp } from '../app/behaviors/phone-search';
import { blankElementById } from '../app/slot-resets';
import { clearSheetImportSession, clearZtoPickupStatusStore, hidePhoneSuggestions, resetChangePin, resetHealthCheck, resetPushScheduleSession, resetZtoFinalMarks } from '../core/app-calls';
import { loginBackendScope } from '../core/backend-scope';
import { must } from '../core/check';
import { getServerClockBounds, pendingHistoryPatches, pendingRegistryReleases, serverClockIsTrustworthy, serverClockSettled } from '../core/clock';
import { localAuthSessionCurrent, localLogoutIntent } from '../core/local-logout-intent';
import { dataState, firebaseState, lookupState, scanState, securityState, uiState, ztoState } from '../core/state';
import { appLocalStore, safeStoreRemove, safeStoreSet } from '../core/storage';
import { ENTRY_SCAN_MODE_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { FOUR_HOURS_MS } from '../domain/time-limits';
import { invalidateLookupKeyRestore } from '../services/crypto';
import { DB_OP_TIMEOUT_MS, withTimeout } from '../services/network';
import { resetScanConfirm } from '../services/scan-engine';
import { forgetSupabaseDocsCache } from '../services/supabase-docs-cache';
import { showAppChrome } from '../ui/chrome-autohide';
import { closeModal } from '../ui/modal';
import { forgetAppLockAbsence } from './app-lock-screen';
import { cancelPendingLookupUnlock, clearLookupStatus } from './auto-lookup-state';
import { SCAN_FLOW_MODALS, resetBatchScan } from './batch-scan';
import { restoreAfterPdfExport } from './export';
import { cancelLicenseInvitation, clearLicenseInvitationIntent } from './license-invitations';
import { expandedTrashGroups } from './locker';
import { forgetRememberedLogin } from './login-memory';
import { forgetLoginPassword } from './password-memory';
import { resetPhoneView } from './phone-view';
import { isPinFlowPending } from './pin-flow';
import { resetScanQueue } from './scan-queue';
import { resetShopExpiry } from './shop-expiry';
import { ztoListSignedProbe } from './zto-list-model';
import { resetZtoPalmRefresh } from './zto-palm-session';
import type { BackendUser } from '../services/backend-types';

export type SessionVerdict = 'unverified' | 'expired' | 'live';
export type SessionOwner = ReturnType<typeof sessionExpiryOwner>;

export function clearRememberedSession(keepEmail: boolean) {
    sessionAuthTime = null;
    safeStoreRemove(appLocalStore, 'zoew_login_time');
    if (!keepEmail) {
        forgetRememberedLogin();
        forgetLoginPassword();
    }
    clearZtoPickupStatusStore();
}

export let sessionAuthTime: { owner: SessionOwner; authTimeMs: number } | null = null;

export function sessionExpiryOwner(user: BackendUser) {
    const sessionAuth = firebaseState.auth;
    const sdk = firebaseState.fb;
    const sessionDb = firebaseState.db;
    const generation = firebaseState.authGeneration;
    const scope = loginBackendScope();
    const logoutCurrent = user?.uid ? localLogoutIntent.witness(scope, user.uid) : () => true;
    return { auth: sessionAuth, sdk, db: sessionDb, generation, scope, user,
        current: () => sessionAuth === firebaseState.auth && sdk === firebaseState.fb && sessionDb === firebaseState.db
            && generation === firebaseState.authGeneration && scope === loginBackendScope() && sessionAuth?.currentUser === user
            && localAuthSessionCurrent(sessionAuth, scope, user) && logoutCurrent() };
}

export function sessionVerdictAt(authTimeMs: unknown): SessionVerdict {
    if (!Number.isFinite(authTimeMs) || !serverClockIsTrustworthy() || !Number.isFinite(firebaseState.serverTimeOffsetMs)) return 'unverified';
    const bounds = getServerClockBounds();
    if (!bounds || !Number.isFinite(bounds.lowerMs) || !Number.isFinite(bounds.upperMs) || !serverClockIsTrustworthy()) return 'unverified';
    if (bounds.lowerMs - authTimeMs > FOUR_HOURS_MS) return 'expired';
    return bounds.upperMs - authTimeMs <= FOUR_HOURS_MS ? 'live' : 'unverified';
}

export async function getFirebaseSessionVerdict(user: BackendUser): Promise<SessionVerdict> {
    const owner = sessionExpiryOwner(user);
    try {
        const sessionSdk = must(owner.sdk, 'sdk');
        const tokenResult = await withTimeout(sessionSdk.getIdTokenResult(user), DB_OP_TIMEOUT_MS, 'Session check stalled');
        if (!owner.current()) return 'unverified';
        const settling = serverClockSettled();
        if (settling) await settling;
        if (!owner.current()) return 'unverified';
        const authTimeMs = new Date(tokenResult.authTime).getTime();
        if (!Number.isFinite(authTimeMs)) return 'unverified';
        sessionAuthTime = { owner, authTimeMs };
        return sessionVerdictAt(authTimeMs);
    } catch (e) {
        return owner.current() && sessionAuthTime?.owner.current() && sessionAuthTime.owner.user === user
            ? sessionVerdictAt(sessionAuthTime.authTimeMs) : 'unverified';
    }
}

export function endScanFlow() {
    scanState.pendingBarcode = '';
    scanState.pendingScanSession = null;
    viewState.phoneModalBusy = false;
    SCAN_FLOW_MODALS.forEach((id) => closeModal(id));
}

export function clearSensitiveModalFields(preserveInvitationLink = false) {
    cancelLicenseInvitation();
    if (!preserveInvitationLink && firebaseState.auth?.currentUser) clearLicenseInvitationIntent();
    viewState.invitationCode = '';
    sessionAuthTime = null;
    resetHealthCheck();
    closeModal('ztoPalmSignModal');
    endScanFlow();
    viewState.manualAdjustBusy = false;
    viewState.editPriceBusy = null;
    viewState.editPhoneBusy = null;
    viewState.scanEvidenceRetained = 0;
    viewState.priceOperationsStuck = 0;
    viewState.configPendingLink = null;
    viewState.configManual = false;
    hidePhoneSuggestions();
    setPhoneSearchPulledUp(false);
    viewState.palmLoginBusy = false;
    viewState.palmLoginConnected = false;
    viewState.palmLoginStatus = '';
    viewState.lookupTestResult = '';
    clearZtoPickupStatusStore();
    resetZtoFinalMarks();
    resetPushScheduleSession();
    resetShopExpiry();
    ztoState.ztoBannerView = null;
    ztoState.ztoSyncListView = null;
    ztoState.ztoStatusModalSig = '';
    viewState.ztoSyncModalNote = '';
    closeModal('ztoSyncModal');
    ztoState.ztoListPreview = null;
    ztoState.ztoListSyncResult = null;
    ztoListSignedProbe.clear();
    ztoState.ztoListSyncInFlight = false;
    closeModal('ztoListSyncModal');
    restoreAfterPdfExport();
    resetBatchScan();
    resetScanQueue();
    closeModal('scanQueueModal');
    resetZtoPalmRefresh();
    closeModal('batchScanModal');
    resetPhoneView();
    if (!isPinFlowPending()) securityState.pinTargetAction = null;
    uiState.pendingRestoreId = null;
    uiState.pendingPermanentDeleteId = null;
    uiState.askQuestion = null;
    pendingHistoryPatches.clear();
    dataState.historyPatchFlushInFlight = false;
    pendingRegistryReleases.clear();
    dataState.registryReleaseFlushInFlight = false;
    uiState.pendingScannedRemoval = null;
    uiState.scanRemoveInFlight = null;
    uiState.entryScanMode = 'parcel';
    safeStoreSet(appLocalStore, ENTRY_SCAN_MODE_KEY, 'parcel');
    securityState.appLockExcuseAt = 0;
    forgetAppLockAbsence();
    uiState.deletedSearchQuery = '';
    uiState.trashReasonFilter = '';
    expandedTrashGroups.clear();
    uiState.activeParentItemId = null;
    uiState.editingPhoneShown = null;
    uiState.editingPriceShown = null;
    invalidateLookupKeyRestore();
    securityState.lookupSecretKey = null;
    resetChangePin();
    lookupState.sheetScriptVersionSeen = null;
    cancelPendingLookupUnlock();
    clearLookupStatus();
    clearSheetImportSession();
    void forgetSupabaseDocsCache();
    uiState.pendingLockerCode = null;
    uiState.lockerBarcodeIndex = {};
    dataState.recentPhonesSignature = null;
    resetScanConfirm();
    endPanelGlideSnapPause();
    showAppChrome();
    const fieldsToBlank = [
        'securityPinInput', 'newSecurityPinInput', 'loginPasswordInput', 'activationKeyInput',
        'listModalPhoneText', 'barcodeListContainer', 'callMarkPhoneText',
        'editBcPcText', 'editBcCodInput', 'editBcDodInput', 'editPhoneInput',
        'searchPhoneInput', 'hwScannerInput', 'customerDataTableSearchInput',
        'modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput',
        'manualDateInput', 'manualCodChangeInput', 'manualDodChangeInput', 'manualCountChangeInput',
        'editModalBarcodeText', 'lookupApiHeaderValueInput', 'ztoPalmUsernameInput', 'ztoPalmPasswordInput',
        'confirmSecurityPinInput', 'changePinNewInput', 'changePinConfirmInput', 'ztoPalmProxyKeyInput', 'sheetApiKeyInput', 'setupLookupCodeInput',
        'modalBarcodeText', 'pdfExportPrintArea', 'phoneSuggestBox',
        'deletedTableBody', 'deletedSearchInput', 'trashSummaryBox',
        'dailyStatsContainer', 'collectedStatsContainer',
        'menuContentContainer', 'lockerListTableBody', 'lockerListSearchInput',
        'healthCheckList', 'monthlyReportBody',
        'locationWarningText', 'customLockerInput',
        'entryListTableBody', 'entryListSearchInput', 'entryListCount',
        'scanRemoveBarcodeText', 'scanRemovePhoneText', 'scanRemoveLockerText',
        'scanRemoveStateText', 'scanRemoveCodText', 'scanRemoveDodText',
        'removeScanBannerDetail', 'hardwareScannerLabel',
        'siApiUrlInput', 'siApiPasswordInput', 'siFileInput', 'siHeaderRowInput', 'siModeSel',
        'siConfigSummary', 'siConfigMsg', 'siFileMsg', 'siMapMsg', 'siActionMsg', 'siClearMsg',
        'siStatusFoot', 'siChips', 'siPreviewBody', 'siSheetSel',
        'siMapBarcode', 'siMapDod', 'siMapCod', 'siMapPhone',
        'appLockPinInput', 'appLockMsg',
        'registerInviteInput', 'registerPasswordInput', 'registerPasswordConfirmInput', 'setupLinkInput',
        'resetCodeInput', 'resetPasswordInput', 'resetPasswordConfirmInput',
        'ztoListSyncBody', 'ztoListSyncNote', 'ztoListSyncFrom', 'ztoListSyncTo'
    ];
    fieldsToBlank.forEach((id) => {
        blankElementById(id);
    });
    uiState.lockerFilterOptions = [];
    uiState.lockerFilterValue = '';
    uiState.monthlyReportMonths = [];
    viewState.entryModeShown = 'parcel';
    viewState.removeScanDetail = 'ស្កេន Barcode ហើយផ្ទៀងផ្ទាត់ព័ត៌មានមុនដក។';
    uiState.monthlyReportMonth = '';
    uiState.drawerOpen = false;
    uiState.notifyDrawerOpen = false;
    uiState.notifyView = null;
    uiState.notifyRemovedView = null;
}
