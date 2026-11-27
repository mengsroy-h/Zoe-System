import { appLocalStore, safeStoreGet } from './storage';
import { THEME_PREF_KEY } from './storage-keys';

export const THEME_PREFS = ['system', 'light', 'dark'] as const;

export type ThemePref = typeof THEME_PREFS[number];

export const THEME_DARK_QUERY = '(prefers-color-scheme: dark)';

export function normalizeThemePref(raw: unknown): ThemePref {
    return raw === 'light' || raw === 'dark' ? raw : 'system';
}

export function storedThemePref(store: Storage | null = appLocalStore): ThemePref {
    return normalizeThemePref(safeStoreGet(store, THEME_PREF_KEY));
}

export function themeMediaQuery(): MediaQueryList | null {
    try {
        return typeof window.matchMedia === 'function' ? window.matchMedia(THEME_DARK_QUERY) : null;
    } catch (e) {
        return null;
    }
}

export function systemPrefersDark(): boolean {
    const query = themeMediaQuery();
    return !!(query && query.matches);
}

export function themeIsDark(pref: ThemePref, systemDark: boolean): boolean {
    return pref === 'dark' || (pref === 'system' && systemDark);
}
