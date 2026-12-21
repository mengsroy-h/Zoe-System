import { scanState, uiState } from '../../core/state';
import { viewState } from '../../core/view-state';
import { commitNow } from '../flush';
import type { LifecycleScope } from '../lifecycle/scope';
import { elementOf, fieldValue, isFieldFocused, setElementScrollTop, type RefName } from '../refs';
import { PANEL_SEARCH_GLIDE, PANEL_SEARCH_GLIDE_EASING, panelGlideFrom, type PanelGlideMotion } from './panel-motion';
import { panelIsCollapsed, setPanelCollapsed, syncHistoryExpandedLock, usesIOSPanelHandoff } from './panels';

export const ENTRY_SEARCH_FIELDS: readonly RefName[] = ['entryListSearchInput', 'lockerListSearchInput'];

const ENTRY_SEARCH_WIDE_MIN_PX = 992;

export const ENTRY_SEARCH_KEY_GLIDE_MS = 90;

export const ENTRY_SEARCH_KEY_GLIDE: PanelGlideMotion = {
    duration: ENTRY_SEARCH_KEY_GLIDE_MS,
    easing: PANEL_SEARCH_GLIDE_EASING,
    holdUntilFramesFlow: false
};

let entrySearchCollapsed = false;

export function entrySearchFieldFocused(): boolean {
    return ENTRY_SEARCH_FIELDS.some((f) => isFieldFocused(f));
}

function entrySearchInUse(): boolean {
    if (entrySearchFieldFocused()) return true;
    if (viewState.entryModeShown === 'locker') return isFieldFocused('lockerListFilter') || !!uiState.lockerFilterValue || !!fieldValue('lockerListSearchInput').trim();
    return !!fieldValue('entryListSearchInput').trim();
}

export function glideEntryPanelCollapsed(collapsed: boolean, motion: PanelGlideMotion = PANEL_SEARCH_GLIDE): boolean {
    const main = elementOf('entryMainSection');
    if (!main || !elementOf('entrySideSection') || panelIsCollapsed('entry') === collapsed) return false;
    commitNow();
    const before = main.getBoundingClientRect().top;
    setPanelCollapsed('entry', collapsed);
    if (collapsed) uiState.entrySearchActive = true;
    syncHistoryExpandedLock();
    commitNow();
    if (!collapsed) setElementScrollTop(elementOf('appPages'), 0);
    panelGlideFrom(main, before, motion);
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

function collapseForEntrySearch(motion: PanelGlideMotion): void {
    if (!entrySearchMovesField()) return;
    if (glideEntryPanelCollapsed(true, motion)) entrySearchCollapsed = true;
    else if (panelIsCollapsed('entry')) uiState.entrySearchActive = true;
}

export function entrySearchFocused(): void {
    collapseForEntrySearch(usesIOSPanelHandoff() ? ENTRY_SEARCH_KEY_GLIDE : PANEL_SEARCH_GLIDE);
}

export function entrySearchTapped(): void {
    collapseForEntrySearch(PANEL_SEARCH_GLIDE);
}

export function entrySearchBlurred(): void {
    setTimeout(() => {
        if (!entrySearchCollapsed || entrySearchInUse()) return;
        entrySearchCollapsed = false;
        if (uiState.currentAppPage === 'entry') glideEntryPanelCollapsed(false);
        else setPanelCollapsed('entry', false);
    }, 150);
}
