import { securityState } from '../core/state';
import { appLocalStore, appSessionStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { APP_LOCK_PREF_KEY, APP_LOCK_SESSION_KEY } from '../core/storage-keys';
import { must } from '../core/check';

export const APP_LOCK_LOCKOUT_MS = 60000;

export function appLockLockoutSecondsLeft() {
    const until = parseInt(safeStoreGet(appLocalStore, 'zoew_pin_lockout_until') || '0');
    const left = until ? until - Date.now() : 0;
    if (left <= 0) return 0;
    if (left <= APP_LOCK_LOCKOUT_MS) return Math.ceil(left / 1000);
    safeStoreSet(appLocalStore, 'zoew_pin_lockout_until', String(Date.now() + APP_LOCK_LOCKOUT_MS));
    return APP_LOCK_LOCKOUT_MS / 1000;
}

export function appLockPinIsSet() {
    try {
        return !!must(appLocalStore, 'appLocalStore').getItem('zoew_security_pin_hash');
    } catch (e) {
        return false;
    }
}

export function appLockPrefIsOn() {
    return safeStoreGet(appLocalStore, APP_LOCK_PREF_KEY) === '1';
}

export function appLockIsEnabled() {
    return appLockPinIsSet() && appLockPrefIsOn();
}

export function appLockUnlockedThisSession() {
    try {
        return must(appSessionStore, 'appSessionStore').getItem(APP_LOCK_SESSION_KEY) === '1';
    } catch (e) {
        return false;
    }
}

export function appLockShouldArm() {
    return appLockIsEnabled() && !appLockUnlockedThisSession();
}

export function noteAppLockExcuse(trips = 1) {
    securityState.appLockExcuseAt = Date.now();
    securityState.appLockExcuseTrips = trips;
    return securityState.appLockExcuseAt;
}

export function endAppLockExcuse(excuse?: number) {
    if (excuse !== undefined && (!excuse || securityState.appLockExcuseAt !== excuse)) return;
    securityState.appLockExcuseAt = 0;
    securityState.appLockExcuseTrips = 0;
}
