import { securityState } from '../core/state';
import { appLocalStore, appSessionStore, safeStoreGet } from '../core/storage';
import { APP_LOCK_PREF_KEY, APP_LOCK_SESSION_KEY } from '../core/storage-keys';
import { must } from '../core/check';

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
