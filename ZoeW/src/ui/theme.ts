import { uiState } from '../core/state';
import { appLocalStore, safeStoreRemove, safeStoreSet } from '../core/storage';
import { THEME_PREF_KEY } from '../core/storage-keys';
import { normalizeThemePref, storedThemePref, systemPrefersDark, themeIsDark, themeMediaQuery, type ThemePref } from '../core/theme-pref';
import type { LifecycleScope } from '../platform/lifecycle-scope';

function applyThemePref(pref: ThemePref): void {
    uiState.themePref = pref;
    uiState.themeDark = themeIsDark(pref, systemPrefersDark());
}

export function setThemePreference(raw?: unknown): void {
    const pref = normalizeThemePref(raw);
    if (pref === 'system') safeStoreRemove(appLocalStore, THEME_PREF_KEY);
    else safeStoreSet(appLocalStore, THEME_PREF_KEY, pref);
    applyThemePref(pref);
}

export function listenThemeChanges(scope: LifecycleScope): void {
    const query = themeMediaQuery();
    if (query && typeof query.addEventListener === 'function') {
        scope.listen(query, 'change', () => { applyThemePref(uiState.themePref); });
    }
    scope.listen(window, 'storage', (event: StorageEvent) => {
        if (event.key === THEME_PREF_KEY || event.key === null) applyThemePref(storedThemePref());
    });
    applyThemePref(uiState.themePref);
}
