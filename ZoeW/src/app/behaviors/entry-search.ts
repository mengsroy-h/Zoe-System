import { scanState, uiState } from '../../core/state';
import { viewState } from '../../core/view-state';
import { commitNow } from '../flush';
import type { LifecycleScope } from '../lifecycle/scope';
import { elementOf, fieldValue, isFieldFocused, setElementScrollTop, type RefName } from '../refs';
import { PANEL_SEARCH_GLIDE, panelGlideFrom } from './panel-motion';
import { keyboardTraceVariant } from './keyboard-trace-variant';
import { panelIsCollapsed, setPanelCollapsed, syncHistoryExpandedLock, usesIOSPanelHandoff } from './panels';

export const ENTRY_SEARCH_FIELDS: readonly RefName[] = ['entryListSearchInput', 'lockerListSearchInput'];

const ENTRY_SEARCH_WIDE_MIN_PX = 992;

let entrySearchCollapsed = false;

export function entrySearchFieldFocused(): boolean {
    return ENTRY_SEARCH_FIELDS.some((f) => isFieldFocused(f));
}

function entrySearchInUse(): boolean {
    if (entrySearchFieldFocused()) return true;
    if (viewState.entryModeShown === 'locker') return isFieldFocused('lockerListFilter') || !!uiState.lockerFilterValue || !!fieldValue('lockerListSearchInput').trim();
    return !!fieldValue('entryListSearchInput').trim();
}

export function glideEntryPanelCollapsed(collapsed: boolean): boolean {
    const main = elementOf('entryMainSection');
    if (!main || !elementOf('entrySideSection') || panelIsCollapsed('entry') === collapsed) return false;
    commitNow();
    const before = main.getBoundingClientRect().top;
    setPanelCollapsed('entry', collapsed);
    if (collapsed) uiState.entrySearchActive = true;
    syncHistoryExpandedLock();
    commitNow();
    if (!collapsed) setElementScrollTop(elementOf('appPages'), 0);
    const variant = collapsed && usesIOSPanelHandoff() ? keyboardTraceVariant() : 0;
    if (variant === 2) panelGlideFrom(main, before, { duration: 90, easing: PANEL_SEARCH_GLIDE.easing, holdUntilFramesFlow: false });
    else if (variant !== 1) panelGlideFrom(main, before, PANEL_SEARCH_GLIDE);
    return true;
}

export function entrySearchMovesField(): boolean {
    if (window.innerWidth >= ENTRY_SEARCH_WIDE_MIN_PX || uiState.currentAppPage !== 'entry') return false;
    return panelIsCollapsed('entry') || !(scanState.isCameraScanning || scanState.isCameraStarting);
}

export function listenEntrySearchPanel(scope: LifecycleScope): void {
    entrySearchCollapsed = false;
    uiState.entrySearchActive = false;
    scope.onDispose(uiState.subscribe(() => {
        if (uiState.entryPanelCollapsed) return;
        entrySearchCollapsed = false;
        if (uiState.entrySearchActive) uiState.entrySearchActive = false;
    }));
}

export function entrySearchFocused(): void {
    if (!entrySearchMovesField()) return;
    if (glideEntryPanelCollapsed(true)) entrySearchCollapsed = true;
    else if (panelIsCollapsed('entry')) uiState.entrySearchActive = true;
}

export function entrySearchBlurred(): void {
    setTimeout(() => {
        if (!entrySearchCollapsed || entrySearchInUse()) return;
        entrySearchCollapsed = false;
        if (uiState.currentAppPage === 'entry') glideEntryPanelCollapsed(false);
        else setPanelCollapsed('entry', false);
    }, 150);
}
