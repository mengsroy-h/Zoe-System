import { syncHistoryExpandedLock } from '../app/behaviors/panels';
import { setPhoneSearchPulledUp } from '../app/behaviors/phone-search';
import { setScrollTop } from '../app/refs';
import { scanState, uiState } from '../core/state';
import { refreshDrawerGroups } from '../core/actions';
import { closeConfigQrScanner } from '../features/config-qr';
import { showCameraClosedBox, stopCurrentStream } from '../features/daily-stats';
import { warmZtoLookupProxyNow } from '../features/lookup-api';
import { hidePhoneSuggestions } from '../features/phone-suggest';
import { setEntryScanMode } from '../features/scan-remove';
import { markNotifyFeedSeen, markNotifyRemovedSeen } from '../features/notifications';
import { showAppChrome } from './chrome-autohide';
import { refreshZtoAutoCloseUi, refreshZtoListSyncUi } from '../features/zto-switches';

export { closeSideDrawer, drawerAction, isSideDrawerOpen } from './drawer-state';

export function switchAppPage(page?: string) {
    const target = page === 'entry' ? 'entry' : 'data';
    uiState.currentAppPage = target;

    hidePhoneSuggestions();
    setPhoneSearchPulledUp(false);
    showAppChrome();
    syncHistoryExpandedLock();
    setScrollTop('appPages', 0);

    if (target === 'entry') {
        setEntryScanMode(uiState.entryScanMode);
        warmZtoLookupProxyNow();
    } else {
        const cameraWasLive = scanState.isCameraScanning || scanState.isCameraStarting;
        stopCurrentStream();
        if (cameraWasLive) showCameraClosedBox();
        closeConfigQrScanner();
    }
}

export function openSideDrawer() {
    hidePhoneSuggestions();
    refreshZtoAutoCloseUi();
    refreshZtoListSyncUi();
    refreshDrawerGroups();
    if (uiState.notifyDrawerOpen) {
        markNotifyFeedSeen();
        markNotifyRemovedSeen();
    }
    uiState.notifyDrawerOpen = false;
    uiState.drawerOpen = true;
}
