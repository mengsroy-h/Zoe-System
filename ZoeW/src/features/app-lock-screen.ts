import { blurActiveElement, focusField, isFieldFocused, setFieldValue } from '../app/refs';
import { elapsedSince } from '../core/elapsed';
import { securityState } from '../core/state';
import { appLocalStore, appSessionStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { APP_LOCK_AWAY_KEY, APP_LOCK_PREF_KEY, APP_LOCK_SESSION_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { appLockIsEnabled, appLockPinIsSet } from '../services/app-lock-state';
import { forgetStoredLookupSecretKey } from '../services/crypto';
import { releaseHeldToasts } from '../ui/toast';
import { isBiometricEnabled } from './biometric-state';

export let appLockPinFocus: () => FocusOptions | undefined = () => undefined;
export let appLockUnlockGeneration = 0;

export function setAppLockPinFocusOptions(options: () => FocusOptions | undefined) {
    appLockPinFocus = options;
}

export const APP_LOCK_EXCUSE_WINDOW_MS = 60000;
export const APP_LOCK_EXCUSE_AWAY_MS = 300000;
export const APP_LOCK_RELOAD_WINDOW_MS = 60000;
export const APP_LOCK_EXCUSE_SELECTOR = 'a[href^="tel:"], a[href^="mailto:"], a[download], a[target="_blank"], input[type="file"]';

export function setAppLockPref(enabled: boolean) {
    return safeStoreSet(appLocalStore, APP_LOCK_PREF_KEY, enabled ? '1' : '0');
}

export function markAppUnlockedForSession() {
    safeStoreSet(appSessionStore, APP_LOCK_SESSION_KEY, '1');
}

export function clearAppUnlockedForSession() {
    safeStoreRemove(appSessionStore, APP_LOCK_SESSION_KEY);
    forgetStoredLookupSecretKey();
}

export function appLockAbsenceNeedsPin() {
    const mark = safeStoreGet(appSessionStore, APP_LOCK_AWAY_KEY);
    if (!mark || !appLockIsEnabled()) return false;
    const [leftAt, allowed = NaN] = mark.split(':').map(Number);
    return !(elapsedSince(leftAt) < allowed);
}

export function forgetAppLockAbsence() {
    securityState.appLockVeiled = false;
    safeStoreRemove(appSessionStore, APP_LOCK_AWAY_KEY);
}

export function noteAppLockAway(reloading = false) {
    if (securityState.appLockAwayNoted) return;
    securityState.appLockAwayNoted = true;
    const excused = elapsedSince(securityState.appLockExcuseAt) < APP_LOCK_EXCUSE_WINDOW_MS;
    securityState.appLockExcuseAt = 0;
    securityState.appLockExcuseTrips = excused ? securityState.appLockExcuseTrips - 1 : 0;
    if (!appLockIsEnabled()) return;
    if (!securityState.appIsLocked) {
        const allowed = excused ? APP_LOCK_EXCUSE_AWAY_MS : reloading ? APP_LOCK_RELOAD_WINDOW_MS : 0;
        safeStoreSet(appSessionStore, APP_LOCK_AWAY_KEY, Date.now() + ':' + allowed);
    }
    if (excused) return;
    appLockUnlockGeneration++;
    if (securityState.appIsLocked) {
        securityState.lookupSecretKey = null;
        return;
    }
    securityState.appLockVeiled = true;
    showAppLockScreen(true);
}

export function setAppLockMsg(text: string) {
    viewState.appLockMessage = text || '';
}

export function setAppLockBusy(busy: boolean) {
    securityState.appLockBusy = !!busy;
}

export function refreshAppLockUi() {
    viewState.appLockToggleText = !appLockPinIsSet() ? 'ត្រូវកំណត់ PIN' : (appLockIsEnabled() ? 'បើក' : 'បិទ');
    viewState.appLockToggleOn = appLockIsEnabled();
    viewState.appLockBiometricVisible = isBiometricEnabled();
    viewState.changePinVisible = appLockPinIsSet();
}

export function showAppLockScreen(keepSessionFlag?: boolean) {
    appLockUnlockGeneration++;
    securityState.appIsLocked = true;
    if (keepSessionFlag !== true) clearAppUnlockedForSession();
    viewState.appLockOpen = true;
    viewState.appLockForgetAsked = false;
    setAppLockMsg('');
    setAppLockBusy(false);
    refreshAppLockUi();
    setFieldValue('appLockPinInput', '');
    if (!isFieldFocused('appLockPinInput')) {
        try { blurActiveElement(); } catch (e) { setAppLockMsg(''); }
    }
    try { focusField('appLockPinInput', appLockPinFocus()); } catch (e) { setAppLockMsg(''); }
}

export function focusAppLockPin() {
    if (!securityState.appIsLocked || viewState.appLockForgetAsked || isFieldFocused('appLockPinInput')) return;
    try { focusField('appLockPinInput', appLockPinFocus()); } catch (e) { setAppLockMsg(''); }
}

export function hideAppLockScreen() {
    appLockUnlockGeneration++;
    securityState.appIsLocked = false;
    forgetAppLockAbsence();
    viewState.appLockOpen = false;
    viewState.appLockForgetAsked = false;
    setFieldValue('appLockPinInput', '');
    setAppLockMsg('');
    setAppLockBusy(false);
    releaseHeldToasts();
}
