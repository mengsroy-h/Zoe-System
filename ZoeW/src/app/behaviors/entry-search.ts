import { scanState, uiState } from '../../core/state';
import { viewState } from '../../core/view-state';
import { commitNow } from '../flush';
import type { LifecycleScope } from '../lifecycle/scope';
import { animateElement, elementOf, fieldValue, isFieldFocused, setElementScrollTop, type RefName } from '../refs';
import { PANEL_SEARCH_GLIDE, PANEL_SEARCH_GLIDE_EASING, panelGlideFrom, type PanelGlideMotion } from './panel-motion';
import { glideExperiment, runGlideTicks } from './glide-experiment';
import { panelIsCollapsed, setPanelCollapsed, syncHistoryExpandedLock, usesIOSPanelHandoff } from './panels';

export const ENTRY_SEARCH_FIELDS: readonly RefName[] = ['entryListSearchInput', 'lockerListSearchInput'];

const ENTRY_SEARCH_WIDE_MIN_PX = 992;

export const ENTRY_SEARCH_IOS_GLIDE_MS = 90;

export const ENTRY_SEARCH_IOS_GLIDE: PanelGlideMotion = {
    duration: ENTRY_SEARCH_IOS_GLIDE_MS,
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
    const ios = collapsed && usesIOSPanelHandoff();
    const exp = ios ? glideExperiment() : 0;
    if (exp === 1) return true;
    if (exp === 2) {
        const delta = before - main.getBoundingClientRect().top;
        const base = parseFloat(getComputedStyle(main).marginTop) || 0;
        if (isFinite(delta) && Math.abs(delta) >= 2) {
            animateElement(main, [{ marginTop: (base + delta) + 'px' }, { marginTop: base + 'px' }], { duration: ENTRY_SEARCH_IOS_GLIDE_MS, easing: PANEL_SEARCH_GLIDE_EASING });
        }
        return true;
    }
    panelGlideFrom(main, before, ios ? ENTRY_SEARCH_IOS_GLIDE : PANEL_SEARCH_GLIDE);
    if (exp === 3) runGlideTicks();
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
