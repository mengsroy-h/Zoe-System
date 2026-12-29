import { isRootScreen, openModalIds } from '../../core/modals';
import { sessionVerificationRequired } from '../../core/session-verification';
import { firebaseState, securityState, uiState } from '../../core/state';
import { isDesktopUaTouchDevice } from '../../core/timezone';
import { viewState } from '../../core/view-state';
import { isNativeAndroid } from '../../platform/native';
import { isSideDrawerOpen } from '../../ui/page-nav';
import { closeTopmostLayer, topmostModal } from './layers';
import type { LifecycleScope } from '../../platform/lifecycle-scope';
import { quietFailure } from '../../core/quiet';

interface BackWatcher {
    onclose: (() => void) | null;
    destroy(): void;
}

export const WEB_BACK_ESCAPE_GAP_MS = 100;

export function backLayerOpen(): boolean {
    if (securityState.appIsLocked || sessionVerificationRequired()) return false;
    if (uiState.moreMenuOpen || isSideDrawerOpen()) return true;
    const open = openModalIds();
    if (open.some(isRootScreen)) return open.length > 1 && !isRootScreen(topmostModal());
    return open.length > 0;
}

export function setupWebBack(scope: LifecycleScope): void {
    const Watcher = (window as unknown as { CloseWatcher?: new () => BackWatcher }).CloseWatcher;
    if (isNativeAndroid() || typeof Watcher !== 'function' || !(/Android/i.test(navigator.userAgent) || isDesktopUaTouchDevice())) return;
    let watcher: BackWatcher | null = null;
    let escapeAt = -Infinity;
    const release = () => {
        const old = watcher;
        watcher = null;
        if (old) old.destroy();
    };
    const sync = () => {
        if (scope.disposed || !backLayerOpen()) { release(); return; }
        if (watcher) return;
        try {
            const next = new Watcher();
            next.onclose = () => {
                if (watcher !== next) return;
                watcher = null;
                if (performance.now() - escapeAt > WEB_BACK_ESCAPE_GAP_MS && backLayerOpen()) closeTopmostLayer({ includeMoreMenu: true });
                sync();
            };
            watcher = next;
        } catch (e) { quietFailure('web-back', e); }
    };
    scope.listen(window, 'keydown', (e) => { if (e.key === 'Escape') escapeAt = performance.now(); }, { capture: true, passive: true });
    scope.onDispose(uiState.subscribe(sync));
    scope.onDispose(securityState.subscribe(sync));
    scope.onDispose(firebaseState.subscribe(sync));
    scope.onDispose(viewState.subscribe(sync));
    scope.onDispose(release);
    sync();
}
