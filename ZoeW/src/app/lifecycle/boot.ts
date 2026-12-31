import { scanState, uiState } from '../../core/state';
import { renderAppVersionLabels } from '../../core/actions';
import { APP_VERSION } from '../../core/version';
import { elapsedSince } from '../../core/elapsed';
import { safeFocusScanner } from '../../core/timezone';
import { runScheduledCleanup } from '../../domain/cleanup';
import { releaseExpiredTrashClaims } from '../../domain/trash-claim';
import { initAppLock } from '../../features/app-lock';
import { setAppLockPinFocusOptions } from '../../features/app-lock-screen';
import { initBiometricUi } from '../../features/biometric';
import { applySetupLinkFromUrl } from '../../features/config';
import { prefetchCustomerDataTableRowsIfConfigured } from '../../features/customer-table';
import { CUSTOMER_TABLE_CACHE_MS } from '../../features/customer-table-timing';
import { setupHardwareScanner, setupVisibilityHandling } from '../behaviors/scanner-input';
import { routeLicenseInvitation, resumeLicenseInvitation, cancelLicenseInvitation } from '../../features/license-invitations';
import { LICENSE_RECHECK_INTERVAL_MS, runPeriodicLicenseCheck, runShopExpiryLicenseCheck } from '../../features/license';
import { warmZtoLookupProxyNow } from '../../features/lookup-api';
import { refreshShopBoundUi, refreshZtoTrashModeMark } from '../../features/shop-bound-ui';
import { runSessionExpiryCheck } from '../../features/session';
import { noteShopDevice } from '../../features/shop-device';
import { retryZtoShopSweepListener } from '../../services/zto-shop-sweep';
import { retryZtoTrashModeListener } from '../../services/zto-trash-mode';
import { retryZtoSweepLaneListener } from '../../services/zto-sweep-lane';
import { scheduleZtoFinalMarks } from '../../features/zto-final-marks';
import { noteZtoUserActivity, scheduleZtoStatusSweep } from '../../features/zto-status';
import { renderZtoSyncViews } from '../../features/zto-sync-bar';
import { refreshZtoPalmSession } from '../../features/zto-palm-session';
import { isNativeApp } from '../../platform/native';
import { probeDatabaseLivenessIfIdle, setupConnectionRecovery } from '../../services/connection';
import { restoreLookupSecretKey } from '../../services/crypto';
import { updateRecentPhonesList } from '../../services/db-listeners';
import { resumePendingScanOperations } from '../../services/scan-operation';
import { resumePriceOperations } from '../../services/price-operation';
import { settleLandedReceipts } from '../../features/landed-receipts';
import { warnUnfinishedRestores } from '../../features/restore';
import { initFirebase } from '../../services/firebase-init';
import { initNotifications, NOTIFY_FEED_INTERVAL_MS, notifyPeriodicTick } from '../../features/notifications';
import { loadDeviceInfo } from '../../features/device-info';
import { consumePushOpenRequest, ensureNativePushListeners, handleServiceWorkerMessage, refreshPushStatus, resyncPush, syncExpirySchedule, watchPushIdentity } from '../../features/push';
import { NATIVE_SCAN_FORMAT_NAMES, initScanEngine, scanEngineReady, upgradeNativeDetectorForQr } from '../../services/scan-engine';
import { revealAppAfterBoot, showUpdateAvailableBanner } from '../../ui/boot-splash';
import { setupChromeAutoHide } from '../behaviors/chrome-autohide';
import { refreshViewsOnNewDay, sweepRecallHighlights } from '../../ui/history-refresh';
import { cleanupResources } from '../../ui/modal';
import { closeGlobalMoreMenu } from '../../features/more-menu';
import { switchAppPage } from '../../ui/page-nav';
import { setupSwipeGestures } from '../behaviors/panel-motion';
import { setupPhoneSuggestions } from '../behaviors/phone-search';
import { sampleScrollHz, setupAdaptivePerformance } from '../../ui/perf';
import { setupIOSPullToRefresh } from '../behaviors/pull-to-refresh';
import { setupScrollThumb } from '../behaviors/scroll-thumb';
import { showToast } from '../../ui/toast';
import { dismissModal } from '../../ui/modal-stack';
import { closeTopmostLayer, dismissGlobalMoreMenuOnResize, dismissGlobalMoreMenuOutside, modalBackdropTarget, moreMenuScrollDismisses, noteMoreMenuInput } from './layers';
import { setupNativeShell } from './native-shell';
import { setupWebBack } from './web-back';
import { checkPackageCountGuard } from '../../features/package-count-guard';
import { healMoney } from '../../features/money-self-heal';
import { healPickupMismatches } from '../../features/pickup-self-heal';
import { listenIOSDocumentScroll, listenIOSKeyboard, listenIOSPageSize, listenIOSSearchFocus } from '../behaviors/ios-viewport';
import { listenEntrySearchPanel } from '../behaviors/entry-search';
import { appLockPinFocusOptions, listenModalKeyboard, settleDocumentScroll } from '../behaviors/modal-keyboard';
import { listenModalFocusTrap } from '../behaviors/modal-focus-trap';
import { listenSecondTap } from '../behaviors/second-tap';
import { pageTextIsSelected } from '../refs';
import { applyOrientationLock } from '../../platform/orientation';
import { oncePerPage, type LifecycleScope } from '../../platform/lifecycle-scope';
import { listenThemeChanges } from '../../ui/theme';
import { listenPinHashChanges } from '../../features/pin-change';
import { setupPalmSignOutbox } from '../../features/palm-sign-outbox';
import { resumeCleanups } from '../../features/cleanup-resume';
import { prefetchLaterScreens } from '../later-screens';
import { quietly } from '../../core/quiet';

export function bootApplication(scope: LifecycleScope): void {
    bootShell(scope);
    scope.onLoad(() => {
        startCoreServices();
        listenSetupLinkNavigation(scope);
        routeLicenseInvitation();
        scope.listen(window, 'hashchange', routeLicenseInvitation);
        scope.listen(window, 'online', () => { void resumeLicenseInvitation(); });
        scope.onDispose(cancelLicenseInvitation);
        listenPushNetwork(scope);
        startPeriodicTasks(scope);
        scope.onDispose(setupConnectionRecovery());
        startScanEngine();
        startInteractions();
        startGlobalDismissals(scope);
        scope.listen(window, 'scroll', sampleScrollHz, { capture: true, passive: true });
        revealAppAfterBoot();
        prefetchLaterScreens(scope);
    });
}

export function listenSetupLinkNavigation(scope: LifecycleScope): void {
    scope.listen(window, 'hashchange', () => {
        if (/^#setup=/.test(window.location.hash || '')) applySetupLinkFromUrl();
    });
}

export function listenPushNetwork(scope: LifecycleScope): void {
    scope.listen(window, 'online', () => { resyncPush(); });
}

function bootShell(scope: LifecycleScope): void {
    renderAppVersionLabels();
    listenThemeChanges(scope);
    listenPinHashChanges(scope);

    if (window.visualViewport) {
        scope.listen(window.visualViewport, 'resize', settleDocumentScroll);
    }
    listenIOSDocumentScroll(scope);
    listenIOSSearchFocus(scope);
    listenIOSKeyboard(scope);
    listenIOSPageSize(scope);
    listenEntrySearchPanel(scope);
    listenModalKeyboard(scope);
    setAppLockPinFocusOptions(appLockPinFocusOptions);
    listenModalFocusTrap(scope);
    applyOrientationLock();
    scope.listen(window, 'resize', applyOrientationLock);

    if ('serviceWorker' in navigator && !isNativeApp()) {
        scope.onLoad(() => registerServiceWorker(scope));
    }

    scope.listen(window, 'beforeunload', cleanupResources);
    scope.listen(window, 'vite:preloadError', showUpdateAvailableBanner);

    oncePerPage('app-lock', initAppLock);

    restoreLookupSecretKey(true).then((restored) => {
        if (!restored || scope.disposed) return;
        renderZtoSyncViews();
        scheduleZtoStatusSweep();
        refreshZtoPalmSession();
    }, quietly('boot'));

    setupNativeShell(scope);
    setupWebBack(scope);
    setupPalmSignOutbox(scope);
}

function registerServiceWorker(scope: LifecycleScope): void {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
        const SW_UPDATE_MIN_GAP_MS = 15 * 60 * 1000;
        let lastSwUpdateAt = Date.now();
        const throttledSwUpdate = () => {
            if (navigator.onLine === false) return;
            if (elapsedSince(lastSwUpdateAt) < SW_UPDATE_MIN_GAP_MS) return;
            lastSwUpdateAt = Date.now();
            reg.update().catch(quietly('boot'));
        };
        scope.listen(document, 'visibilitychange', () => {
            if (document.visibilityState === 'visible') throttledSwUpdate();
        });
        scope.listen(window, 'focus', throttledSwUpdate);
        scope.listen(window, 'online', throttledSwUpdate);
        scope.every(30 * 60 * 1000, throttledSwUpdate);
    }).catch(quietly('boot'));

    scope.listen(navigator.serviceWorker, 'message', (event: MessageEvent) => handleServiceWorkerMessage(event.data));

    let hadController = !!navigator.serviceWorker.controller;
    scope.listen(navigator.serviceWorker, 'controllerchange', () => {
        if (hadController) showUpdateAvailableBanner();
        else hadController = true;
    });
}

function startCoreServices(): void {
    oncePerPage('core-services', () => {
        if (window.ZoeErrors) ZoeErrors.init('zoew', 'zoew@' + APP_VERSION);
        if (window.ZoeLicense) window.ZoeLicense.syncServerTime().catch(quietly('boot'));
        applySetupLinkFromUrl();
        initFirebase();
        initNotifications();
        loadDeviceInfo();
        refreshPushStatus();
        watchPushIdentity();
        consumePushOpenRequest();
        ensureNativePushListeners();
        resyncPush();
    });
    refreshShopBoundUi();
    prefetchCustomerDataTableRowsIfConfigured();
}

function startPeriodicTasks(scope: LifecycleScope): void {
    scope.every(CUSTOMER_TABLE_CACHE_MS, () => {
        prefetchCustomerDataTableRowsIfConfigured();
    });
    scope.every(60000, runSessionExpiryCheck);
    scope.every(LICENSE_RECHECK_INTERVAL_MS, runPeriodicLicenseCheck);
    refreshViewsOnNewDay();
    scope.every(60000, sweepRecallHighlights);
    scope.every(NOTIFY_FEED_INTERVAL_MS, () => {
        notifyPeriodicTick();
        syncExpirySchedule();
    });
    scope.every(60000, () => {
        refreshViewsOnNewDay();
        noteShopDevice();
        retryZtoShopSweepListener();
        retryZtoTrashModeListener();
        retryZtoSweepLaneListener();
        refreshZtoTrashModeMark();
        runScheduledCleanup();
        resumeCleanups();
        resumePendingScanOperations();
        resumePriceOperations();
        warnUnfinishedRestores();
        void settleLandedReceipts();
        scheduleZtoStatusSweep();
        scheduleZtoFinalMarks();
        refreshZtoPalmSession();
        probeDatabaseLivenessIfIdle();
        void healPickupMismatches();
        void healMoney();
        checkPackageCountGuard();
        void releaseExpiredTrashClaims();
        runShopExpiryLicenseCheck();
    });
    scope.listen(document, 'visibilitychange', () => {
        if (document.hidden) return;
        runSessionExpiryCheck();
        refreshViewsOnNewDay();
        sweepRecallHighlights();
        noteShopDevice();
        retryZtoShopSweepListener();
        retryZtoTrashModeListener();
        retryZtoSweepLaneListener();
        refreshZtoTrashModeMark();
        runScheduledCleanup();
        resumeCleanups();
        resumePendingScanOperations();
        resumePriceOperations();
        scheduleZtoStatusSweep();
        scheduleZtoFinalMarks();
        refreshZtoPalmSession();
        notifyPeriodicTick();
        runShopExpiryLicenseCheck();
        resyncPush();
        syncExpirySchedule();
        if (uiState.currentAppPage === 'entry') warmZtoLookupProxyNow();
    });
}

function startScanEngine(): void {
    oncePerPage('scan-engine', () => {
        (function waitForZXingThenInitScanEngine(deadline?: number) {
            deadline = deadline || (Date.now() + 15000);
            if (scanEngineReady()) { initScanEngine(); return; }
            if (Date.now() >= deadline) {
                showToast('⚠️ មិនអាចផ្ទុកម៉ាស៊ីនស្កេន Barcode បានទេ! កាមេរ៉ាអាចនឹងប្រើការមិនកើត សូម Refresh ទំព័រ ឬប្រើម៉ាស៊ីនស្កេន/វាយបញ្ចូលដោយដៃ');
                return;
            }
            setTimeout(() => waitForZXingThenInitScanEngine(deadline), 300);
        })();

        if ('BarcodeDetector' in window) {
            try {
                scanState.nativeDetector = new BarcodeDetector({ formats: NATIVE_SCAN_FORMAT_NAMES });
                void upgradeNativeDetectorForQr();
            } catch {
                scanState.nativeDetector = null;
            }
        }
    });
}

function startInteractions(): void {
    oncePerPage('interactions', () => {
        setupHardwareScanner();
        switchAppPage('data');
        initBiometricUi();
        setupSwipeGestures();
        setupChromeAutoHide();
        setupAdaptivePerformance();
        setupIOSPullToRefresh();
        setupScrollThumb();
        setupVisibilityHandling();
        updateRecentPhonesList();
        setupPhoneSuggestions();
    });
}

export function startGlobalDismissals(scope: LifecycleScope): void {
    listenSecondTap(scope);
    scope.listen(document, 'click', (e) => {
        dismissGlobalMoreMenuOutside(e);
        if (!pageTextIsSelected()) safeFocusScanner();
    });

    scope.listen(document, 'pointerdown', dismissGlobalMoreMenuOutside, { capture: true, passive: true });
    scope.listen(document, 'pointerdown', noteMoreMenuInput, { capture: true, passive: true });
    scope.listen(document, 'wheel', noteMoreMenuInput, { capture: true, passive: true });
    scope.listen(document, 'keydown', noteMoreMenuInput, { capture: true, passive: true });
    scope.listen(document, 'pointerdown', noteZtoUserActivity, { capture: true, passive: true });
    scope.listen(document, 'keydown', noteZtoUserActivity, { capture: true, passive: true });
    scope.listen(window, 'scroll', (e) => {
        if (moreMenuScrollDismisses(e.target)) closeGlobalMoreMenu();
    }, { capture: true, passive: true });
    scope.listen(window, 'resize', dismissGlobalMoreMenuOnResize);

    scope.listen(document, 'click', (e) => {
        const id = modalBackdropTarget(e.target);
        if (id) dismissModal(id);
    });
    scope.listen(document, 'keydown', (e) => {
        if (e.key !== 'Escape') return;
        closeTopmostLayer({ includeMoreMenu: true });
    });
}
