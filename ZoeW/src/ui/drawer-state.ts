import { uiState } from '../core/state';
import { markNotifyFeedSeen, markNotifyRemovedSeen } from '../features/notifications';

export function closeSideDrawer() {
    if (uiState.notifyDrawerOpen) {
        markNotifyFeedSeen();
        markNotifyRemovedSeen();
    }
    uiState.drawerOpen = false;
    uiState.notifyDrawerOpen = false;
}

export function isSideDrawerOpen() {
    return uiState.drawerOpen || uiState.notifyDrawerOpen;
}

export function drawerAction(fn?: (() => unknown) | null) {
    closeSideDrawer();
    if (typeof fn === 'function') fn();
}
