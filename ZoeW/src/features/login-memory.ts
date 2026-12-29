import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { loginBackendScope } from '../services/backend-scope';

export const REMEMBERED_LOGIN_KEY = 'remembered_email';

export const REMEMBERED_LOGIN_SCOPE_KEY = 'remembered_email_scope';

export function rememberedLoginKind(value: unknown) {
    const text = String(value || '').trim().toLowerCase();
    if (!text) return '';
    return text.indexOf('@') !== -1 && !/\.invalid$/.test(text) ? 'fb' : 'sb';
}

export function rememberedLoginFor(scope?: string) {
    const where = scope === undefined ? loginBackendScope() : scope;
    if (!where) return '';
    const value = safeStoreGet(appLocalStore, REMEMBERED_LOGIN_KEY);
    if (!value) return '';
    const owner = safeStoreGet(appLocalStore, REMEMBERED_LOGIN_SCOPE_KEY);
    if (owner) return owner === where ? value : '';
    return rememberedLoginKind(value) === where.slice(0, 2) ? value : '';
}

export function rememberLogin(value: unknown, scope?: string) {
    const where = scope === undefined ? loginBackendScope() : scope;
    const text = String(value || '').trim();
    if (!text || !where) {
        forgetRememberedLogin();
        return false;
    }
    const stored = safeStoreSet(appLocalStore, REMEMBERED_LOGIN_KEY, text);
    const scoped = safeStoreSet(appLocalStore, REMEMBERED_LOGIN_SCOPE_KEY, where);
    return stored && scoped;
}

export function forgetRememberedLogin() {
    safeStoreRemove(appLocalStore, REMEMBERED_LOGIN_KEY);
    safeStoreRemove(appLocalStore, REMEMBERED_LOGIN_SCOPE_KEY);
}
