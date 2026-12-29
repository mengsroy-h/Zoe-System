import { firebaseState } from './state';
import type { BackendAuth } from '../services/backend-types';
import { appLocalStore, safeStoreGet, safeStoreSet } from './storage';

type LiveBackendHandle = { app?: { options?: { databaseURL?: unknown; supabaseUrl?: unknown } } } | null;

export function shopScope(): string {
    try {
        const raw = safeStoreGet(appLocalStore, 'zoew_firebase_config');
        if (!raw) return '';
        const found = /databaseURL"?'?\s*:\s*["']([^"']+)["']/.exec(raw);
        if (found) return found[1];
        const supabase = /supabaseUrl"?'?\s*:\s*["']([^"']+)["']/.exec(raw);
        if (!supabase || firebaseState.isInitializingFirebase) return '';
        const activeUrl = firebaseState.auth && firebaseState.auth.app && firebaseState.auth.app.options && firebaseState.auth.app.options.supabaseUrl;
        if (activeUrl && String(activeUrl).replace(/\/+$/, '') !== supabase[1].replace(/\/+$/, '')) return '';
        const tenant = firebaseState.fb && typeof firebaseState.fb.tenantScope === 'function' ? firebaseState.fb.tenantScope(firebaseState.auth as BackendAuth) : '';
        return tenant ? supabase[1] + '#' + tenant : '';
    } catch (e) {
        return '';
    }
}

export function liveShopScope(): string {
    const stored = shopScope();
    try {
        const liveDb = firebaseState.db as LiveBackendHandle;
        const liveAuth = firebaseState.auth as LiveBackendHandle;
        const live = (liveDb && liveDb.app && liveDb.app.options) || (liveAuth && liveAuth.app && liveAuth.app.options);
        if (!live || typeof live !== 'object') return stored;
        const raw = safeStoreGet(appLocalStore, 'zoew_firebase_config') || '';
        const found = /databaseURL"?'?\s*:\s*["']([^"']+)["']/.exec(raw);
        const key = (url: unknown) => String(url || '').trim().replace(/\/+$/, '').toLowerCase();
        if (typeof live.databaseURL === 'string' && live.databaseURL) return found && key(found[1]) === key(live.databaseURL) ? stored : live.databaseURL;
        if (typeof live.supabaseUrl === 'string' && live.supabaseUrl) {
            if (stored && !found) return stored;
            const tenant = firebaseState.fb && typeof firebaseState.fb.tenantScope === 'function' ? firebaseState.fb.tenantScope(firebaseState.auth as BackendAuth) : '';
            return tenant ? live.supabaseUrl + '#' + tenant : '';
        }
    } catch (e) {
        return stored;
    }
    return stored;
}

export function shopScopePending() {
    try {
        const raw = safeStoreGet(appLocalStore, 'zoew_firebase_config');
        if (shopScope()) {
            const found = raw ? /databaseURL"?'?\s*:\s*["']([^"']+)["']/.exec(raw) : null;
            const liveDb = firebaseState.db as LiveBackendHandle;
            const liveAuth = firebaseState.auth as LiveBackendHandle;
            const live = (liveDb && liveDb.app && liveDb.app.options) || (liveAuth && liveAuth.app && liveAuth.app.options);
            if (!found || !live || typeof live !== 'object') return false;
            const key = (url: unknown) => String(url || '').trim().replace(/\/+$/, '').toLowerCase();
            return key(live.databaseURL) !== key(found[1]);
        }
        return !!raw && /supabaseUrl"?'?\s*:/.test(raw);
    } catch (e) {
        return false;
    }
}

export function sameShop(a: unknown, b: unknown) {
    const key = (scope: unknown) => String(scope || '').trim().replace(/\/+(#|$)/, '$1').toLowerCase();
    const left = key(a);
    return !!left && left === key(b);
}

export function shopOwnsSetting(setting: { shop?: unknown } | null | undefined, storeKey: string, adoptLegacy = true) {
    if (!setting || typeof setting !== 'object') return false;
    const here = shopScope();
    if (typeof setting.shop === 'string' && setting.shop) return sameShop(setting.shop, here);
    if (here) {
        if (!adoptLegacy) return false;
        setting.shop = here;
        safeStoreSet(appLocalStore, storeKey, JSON.stringify(setting));
    }
    return true;
}
