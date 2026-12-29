import { fieldValue, setFieldChecked, setFieldValue } from '../app/refs';
import { modalIsOpen } from '../core/modals';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { REMEMBER_PASSWORD_PREF_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { lookupKeyDbRun } from '../services/crypto';
import { loginBackendScope } from '../services/backend-scope';

export const REMEMBERED_PASSWORD_ID = 'rememberedLoginPassword';

let memorySeq = 0;
let prefillSeq = 0;
let prefilledPassword = '';

function loginKey(login: unknown) {
    return String(login === null || login === undefined ? '' : login).trim().toLowerCase();
}

function bindingOf(scope: string, login: unknown) {
    return new TextEncoder().encode('zoew-login-password:' + scope + '|' + loginKey(login));
}

export function rememberPasswordPrefIsOff() {
    return safeStoreGet(appLocalStore, REMEMBER_PASSWORD_PREF_KEY) === '0';
}

export function setRememberPasswordPref(enabled: boolean) {
    return enabled
        ? safeStoreRemove(appLocalStore, REMEMBER_PASSWORD_PREF_KEY)
        : safeStoreSet(appLocalStore, REMEMBER_PASSWORD_PREF_KEY, '0');
}

export function forgetLoginPassword() {
    const seq = ++memorySeq;
    prefillSeq++;
    prefilledPassword = '';
    try {
        return lookupKeyDbRun('readwrite', (store) => seq === memorySeq ? store.delete(REMEMBERED_PASSWORD_ID) : null).then((r) => seq === memorySeq && r !== null, () => false);
    } catch (e) {
        return Promise.resolve(false);
    }
}

export async function rememberLoginPassword(login: unknown, password: unknown, scope: string) {
    const name = loginKey(login);
    if (!name || typeof password !== 'string' || !password || !scope) {
        await forgetLoginPassword();
        return false;
    }
    const mySeq = ++memorySeq;
    try {
        const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bindingOf(scope, name) }, key, new TextEncoder().encode(password));
        if (mySeq !== memorySeq) return false;
        const record = { key, iv: Array.from(iv), data: Array.from(new Uint8Array(data)) };
        const stored = await lookupKeyDbRun('readwrite', (store) => mySeq === memorySeq ? store.put(record, REMEMBERED_PASSWORD_ID) : null);
        if (mySeq !== memorySeq) return false;
        return stored !== null;
    } catch (e) {
        return false;
    }
}

export async function rememberedPasswordFor(login: unknown, scope: string) {
    const name = loginKey(login);
    if (!name || !scope) return '';
    try {
        const rec = await lookupKeyDbRun('readonly', (store) => store.get(REMEMBERED_PASSWORD_ID)) as { key?: CryptoKey; iv?: unknown; data?: unknown } | null | undefined;
        if (!rec || typeof rec !== 'object' || !rec.key || typeof rec.key !== 'object' || rec.key.type !== 'secret' || !Array.isArray(rec.iv) || !Array.isArray(rec.data)) return '';
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(rec.iv), additionalData: bindingOf(scope, name) }, rec.key, new Uint8Array(rec.data));
        return new TextDecoder().decode(plain);
    } catch (e) {
        return '';
    }
}

export function syncRememberPasswordBox() {
    setFieldChecked('rememberPasswordCheckbox', !rememberPasswordPrefIsOff());
}

export function prefillRememberedPassword(login: unknown, scope: string) {
    const seq = ++prefillSeq;
    prefilledPassword = '';
    syncRememberPasswordBox();
    if (!loginKey(login) || !scope || rememberPasswordPrefIsOff()) return Promise.resolve(false);
    return rememberedPasswordFor(login, scope).then((password) => {
        if (!password || seq !== prefillSeq || rememberPasswordPrefIsOff()) return false;
        if (!modalIsOpen('loginModal') || viewState.loginMode !== 'login' || viewState.loginBusy) return false;
        if (fieldValue('loginPasswordInput') || loginKey(fieldValue('loginEmailInput')) !== loginKey(login) || loginBackendScope() !== scope) return false;
        setFieldValue('loginPasswordInput', password);
        prefilledPassword = password;
        return true;
    }, () => false);
}

export function toggleRememberPassword(el?: { checked?: boolean } | null) {
    const enabled = !!(el && el.checked);
    setRememberPasswordPref(enabled);
    if (enabled) return;
    const shown = prefilledPassword;
    forgetLoginPassword();
    if (shown && fieldValue('loginPasswordInput') === shown) setFieldValue('loginPasswordInput', '');
}
