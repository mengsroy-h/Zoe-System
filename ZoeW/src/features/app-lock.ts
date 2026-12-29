import { blurActiveElement, focusField, isFieldFocused, setFieldValue, fieldValue } from '../app/refs';
import { setupAppLockAwayGuard } from '../app/behaviors/app-lock-guard';
import { dataState, firebaseState, securityState, uiState } from '../core/state';
import { viewState } from '../core/view-state';
import { elapsedSince } from '../core/elapsed';
import { appLocalStore, appSessionStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { APP_LOCK_AWAY_KEY, APP_LOCK_PREF_KEY, APP_LOCK_SESSION_KEY } from '../core/storage-keys';
import { safeFocusScanner } from '../core/timezone';
import { biometricUnlockPin, clearBiometricRecord, isBiometricEnabled, refreshBiometricUi } from './biometric';
import { resetClearHistoryOperationState } from './clear-history';
import { clearCustomerDataTableCache } from './customer-table';
import { loginBackendScope } from './login-memory';
import { requestPinBeforeConfig, unlockLookupSecretForPin } from './pin';
import { LOCAL_LOGOUT_UNPERSISTED_TOAST, clearRememberedSession, showLoginModalWithPrefill } from './session';
import { documentIsHidden } from '../platform/document-io';
import { forgetStoredLookupSecretKey, verifyStoredPin } from '../services/crypto';
import { detachDatabaseListeners, resetDbListenerHealthState } from '../services/db-listeners';
import { localLogoutIntent } from '../services/local-logout-intent';
import { drawerAction } from '../ui/page-nav';
import { reannounceOrShowToast, releaseHeldToasts, showToast } from '../ui/toast';

export const APP_LOCK_MAX_FAILS = 5;

export const APP_LOCK_LOCKOUT_MS = 60000;

let appLockPinFocus: () => FocusOptions | undefined = () => undefined;
let appLockUnlockGeneration = 0;
let appLockLogoutOwner: { auth: unknown; sdk: unknown; uid: string | undefined; authGeneration: number; late: boolean } | null = null;

export function setAppLockPinFocusOptions(options: () => FocusOptions | undefined) {
    appLockPinFocus = options;
}

export const APP_LOCK_EXCUSE_WINDOW_MS = 60000;
export const APP_LOCK_EXCUSE_AWAY_MS = 300000;
export const APP_LOCK_RELOAD_WINDOW_MS = 60000;

export const APP_LOCK_EXCUSE_SELECTOR = 'a[href^="tel:"], a[href^="mailto:"], a[download], a[target="_blank"], input[type="file"]';

export function appLockPinIsSet() {
    try {
        return !!(appLocalStore as Storage).getItem('zoew_security_pin_hash');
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

export function setAppLockPref(enabled: boolean) {
    return safeStoreSet(appLocalStore, APP_LOCK_PREF_KEY, enabled ? '1' : '0');
}

export function appLockUnlockedThisSession() {
    try {
        return (appSessionStore as Storage).getItem(APP_LOCK_SESSION_KEY) === '1';
    } catch (e) {
        return false;
    }
}

export function markAppUnlockedForSession() {
    safeStoreSet(appSessionStore, APP_LOCK_SESSION_KEY, '1');
}

export function clearAppUnlockedForSession() {
    safeStoreRemove(appSessionStore, APP_LOCK_SESSION_KEY);
    forgetStoredLookupSecretKey();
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

function appLockAbsenceNeedsPin() {
    const mark = safeStoreGet(appSessionStore, APP_LOCK_AWAY_KEY);
    if (!mark || !appLockIsEnabled()) return false;
    const [leftAt, allowed] = mark.split(':').map(Number);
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

export function relockAppAfterAway() {
    securityState.appLockAwayNoted = false;
    const locks = securityState.appLockVeiled || appLockAbsenceNeedsPin();
    forgetAppLockAbsence();
    if (!locks) {
        if (!securityState.appLockExcuseAt && securityState.appLockExcuseTrips > 0) noteAppLockExcuse(securityState.appLockExcuseTrips);
        return;
    }
    endAppLockExcuse();
    showAppLockScreen();
    if (isBiometricEnabled()) runAppLockBiometric(true);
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

export function appLockLockoutSecondsLeft() {
    const until = parseInt(safeStoreGet(appLocalStore, 'zoew_pin_lockout_until') || '0');
    if (!until || Date.now() >= until) return 0;
    return Math.ceil((until - Date.now()) / 1000);
}

export function registerAppLockFailure() {
    const fails = (parseInt(safeStoreGet(appLocalStore, 'zoew_pin_fail_count') || '0') || 0) + 1;
    if (fails >= APP_LOCK_MAX_FAILS) {
        safeStoreSet(appLocalStore, 'zoew_pin_lockout_until', String(Date.now() + APP_LOCK_LOCKOUT_MS));
        safeStoreSet(appLocalStore, 'zoew_pin_fail_count', '0');
        return 0;
    }
    safeStoreSet(appLocalStore, 'zoew_pin_fail_count', String(fails));
    return APP_LOCK_MAX_FAILS - fails;
}

function captureAppUnlock() {
    const generation = appLockUnlockGeneration;
    return () => generation === appLockUnlockGeneration && securityState.appIsLocked;
}

export async function completeAppUnlock(pin: string, savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash'), isCurrent = captureAppUnlock()) {
    if (!await unlockLookupSecretForPin(pin, savedPin, () => isCurrent() && !!savedPin)) return false;
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    safeStoreRemove(appLocalStore, 'zoew_pin_fail_count');
    safeStoreRemove(appLocalStore, 'zoew_pin_lockout_until');
    markAppUnlockedForSession();
    hideAppLockScreen();
    safeFocusScanner();
    return true;
}

export async function verifyAppLockPin() {
    if (securityState.appLockBusy) return false;
    const isCurrent = captureAppUnlock();
    const entered = fieldValue('appLockPinInput').trim();
    setFieldValue('appLockPinInput', '');
    const waitLeft = appLockLockoutSecondsLeft();
    if (waitLeft > 0) {
        setAppLockMsg('បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ' + waitLeft + ' វិនាទី។');
        return false;
    }
    if (!entered) {
        setAppLockMsg('សូមវាយលេខកូដ PIN');
        return false;
    }
    setAppLockBusy(true);
    try {
        const savedPin = (appLocalStore as Storage).getItem('zoew_security_pin_hash');
        const verified = savedPin && (await verifyStoredPin(entered, savedPin));
        if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
        if (verified) {
            return await completeAppUnlock(entered, savedPin, isCurrent);
        }
        const left = registerAppLockFailure();
        setAppLockMsg(left > 0
            ? 'លេខ PIN មិនត្រឹមត្រូវទេ! សល់ ' + left + ' ដងទៀត។'
            : 'បញ្ចូល PIN ខុសច្រើនដងពេក! ត្រូវរង់ចាំ ១ នាទី។');
        return false;
    } catch (e) {
        setAppLockMsg('ផ្ទៀងផ្ទាត់ PIN មិនបានទេ! សូមប្រើ HTTPS រួចសាកល្បងម្តងទៀត។');
        return false;
    } finally {
        setAppLockBusy(false);
    }
}

export function submitAppLockForm(event?: { preventDefault(): void }) {
    if (event) event.preventDefault();
    verifyAppLockPin();
}

export async function runAppLockBiometric(silent?: boolean) {
    if (securityState.appLockBusy || securityState.biometricUnlockInFlight) return false;
    if (!isBiometricEnabled()) return false;
    const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
    const isCurrent = captureAppUnlock();
    const waitLeft = appLockLockoutSecondsLeft();
    if (waitLeft > 0) {
        setAppLockMsg('បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ' + waitLeft + ' វិនាទី។');
        return false;
    }
    securityState.biometricUnlockInFlight = true;
    setAppLockBusy(true);
    try {
        const pin = await biometricUnlockPin();
        if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
        if (!pin) {
            if (silent !== true) setAppLockMsg('ស្កេនមិនបានទេ — សូមវាយលេខកូដ PIN ជំនួស។');
            return false;
        }
        if (!savedPin || !(await verifyStoredPin(pin, savedPin))) {
            if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
            clearBiometricRecord();
            refreshBiometricUi();
            refreshAppLockUi();
            setAppLockMsg('ការចងក្រយៅដៃ/មុខលែងត្រូវនឹង PIN បច្ចុប្បន្នទេ! សូមវាយ PIN ជំនួស។');
            return false;
        }
        return await completeAppUnlock(pin, savedPin, isCurrent);
    } catch (e) {
        if (silent !== true) setAppLockMsg('ស្កេនមិនបានទេ — សូមវាយលេខកូដ PIN ជំនួស។');
        return false;
    } finally {
        securityState.biometricUnlockInFlight = false;
        setAppLockBusy(false);
    }
}

export const APP_LOCK_SIGN_OUT_MS = 15000;

function appLockLogoutUnderWay() {
    return !!appLockLogoutOwner && !appLockLogoutOwner.late && appLockLogoutOwner.auth === firebaseState.auth && appLockLogoutOwner.sdk === firebaseState.fb
        && appLockLogoutOwner.uid === firebaseState.auth?.currentUser?.uid && appLockLogoutOwner.authGeneration === firebaseState.authGeneration;
}

export function askForgetAppLockPin(asked = true) {
    if (asked && appLockLogoutUnderWay()) return;
    viewState.appLockForgetAsked = asked;
    if (asked) focusField('appLockForgetBackBtn');
    else focusField('appLockPinInput', appLockPinFocus());
}

export function forgetAppLockPin() {
    viewState.appLockForgetAsked = false;
    if (appLockLogoutUnderWay()) return;
    const signedInUid = firebaseState.auth?.currentUser?.uid;
    if (signedInUid) clearRememberedSession(false);
    const intentDurable = !signedInUid || localLogoutIntent.note(loginBackendScope(), signedInUid);
    let pinRemoved = false;
    if (intentDurable) {
        if (!safeStoreRemove(appLocalStore, 'zoew_security_pin_hash')) {
            if (!signedInUid) {
                showToast('❌ លុប Security PIN មិនបានទេ — PIN និងស្ថានភាពចូលប្រព័ន្ធនៅដដែល។');
                return;
            }
        } else {
            pinRemoved = true;
        }
    }
    const priorPinHash = pinRemoved ? null : safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
    firebaseState.authGeneration++;
    firebaseState.authLoginOperation = null;
    firebaseState.sessionExpiryCheck = 'signed-out';
    resetClearHistoryOperationState();
    resetDbListenerHealthState();
    detachDatabaseListeners();
    firebaseState.isDatabaseInitialized = false;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
    uiState.lockerBarcodeIndex = {};
    clearCustomerDataTableCache();
    safeStoreRemove(appLocalStore, 'zoew_pin_fail_count');
    safeStoreRemove(appLocalStore, 'zoew_pin_lockout_until');
    safeStoreRemove(appLocalStore, APP_LOCK_PREF_KEY);
    clearBiometricRecord();
    clearAppUnlockedForSession();
    clearRememberedSession(false);
    showAppLockScreen(true);
    setAppLockBusy(true);
    const owner = { auth: firebaseState.auth, sdk: firebaseState.fb, uid: firebaseState.auth?.currentUser?.uid, authGeneration: firebaseState.authGeneration, late: false };
    appLockLogoutOwner = owner;
    const generation = appLockUnlockGeneration;
    const logoutAuth = owner.auth;
    const logoutSdk = owner.sdk;
    refreshBiometricUi();
    refreshAppLockUi();
    const finish = (signedOut: boolean, timedOut?: boolean) => {
        if (appLockLogoutOwner !== owner) return;
        appLockLogoutOwner = null;
        if (owner.late && (!signedOut || !securityState.appIsLocked || generation !== appLockUnlockGeneration)) return;
        if (firebaseState.auth !== logoutAuth || firebaseState.fb !== logoutSdk
            || generation !== appLockUnlockGeneration && (pinRemoved ? appLockPinIsSet() : (safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== priorPinHash || !!logoutAuth?.currentUser && owner.authGeneration !== firebaseState.authGeneration))) return;
        const unconfirmed = () => {
            setAppLockBusy(false);
            setAppLockMsg('⚠️ មិនទាន់អាចបញ្ជាក់ថាបានចាកចេញទេ។ សូមចុច «ភ្លេច PIN?» ម្តងទៀត ឬ Refresh។');
        };
        if (logoutAuth?.currentUser && (owner.authGeneration !== firebaseState.authGeneration || logoutAuth.currentUser.uid !== owner.uid)) {
            if (!owner.late && securityState.appIsLocked && generation === appLockUnlockGeneration) unconfirmed();
            return;
        }
        if (logoutAuth?.currentUser) {
            if (owner.late) return;
            unconfirmed();
            if (timedOut === true) {
                owner.late = true;
                appLockLogoutOwner = owner;
            }
            return;
        }
        if (!pinRemoved && signedOut && safeStoreRemove(appLocalStore, 'zoew_security_pin_hash')) {
            pinRemoved = true;
            refreshAppLockUi();
        }
        showLoginModalWithPrefill();
        hideAppLockScreen();
        reannounceOrShowToast(pinRemoved
            ? (signedOut
                ? '⚠️ បានលុប PIN និងចាកចេញពីប្រព័ន្ធ — សូមចូលប្រព័ន្ធម្ដងទៀត'
                : '⚠️ បានលុប PIN ក្នុងឧបករណ៍ ប៉ុន្តែមិនអាចបញ្ជាក់ថាបានចាកចេញពីឧបករណ៍នេះទេ — សូម Refresh ហើយសាកចាកចេញម្តងទៀត')
            : (signedOut
                ? '⚠️ បានចាកចេញពីប្រព័ន្ធ ប៉ុន្តែមិនអាចលុប PIN ក្នុងឧបករណ៍បានទេ — សូមលុបទិន្នន័យ Browser រួចចូលប្រព័ន្ធម្ដងទៀត'
                : (!intentDurable ? LOCAL_LOGOUT_UNPERSISTED_TOAST : '⚠️ មិនអាចលុប PIN ឬបញ្ជាក់ថាបានចាកចេញពីឧបករណ៍នេះទេ — សូម Refresh ហើយសាកចាកចេញម្តងទៀត')));
    };
    if (logoutAuth && logoutSdk) {
        const ceiling = setTimeout(() => finish(false, true), APP_LOCK_SIGN_OUT_MS);
        Promise.resolve().then(() => logoutSdk.signOut(logoutAuth))
            .then(() => { clearTimeout(ceiling); finish(true); }, () => { clearTimeout(ceiling); finish(false); });
    } else finish(false);
}

export function drawerAppLockFlow() {
    drawerAction(function () {
        if (appLockIsEnabled()) {
            requestPinBeforeConfig(disableAppLockAfterPin, 'appLockOff');
            return;
        }
        requestPinBeforeConfig(armAppLockAfterPinSetup, 'appLock');
    });
}

export function armAppLockAfterPinSetup() {
    if (!setAppLockPref(true)) {
        showToast('❌ បើកការចាក់សោមិនបានទេ — ការកំណត់នៅដដែល។');
        return;
    }
    markAppUnlockedForSession();
    refreshAppLockUi();
    showToast('✅ បានបើកការចាក់សោ! លើកក្រោយបើក App ត្រូវវាយ PIN ឬស្កេនក្រយៅដៃ/មុខ។');
}

export function disableAppLockAfterPin() {
    if (!setAppLockPref(false)) {
        showToast('❌ បិទការចាក់សោមិនបានទេ — ការកំណត់នៅដដែល។');
        return;
    }
    markAppUnlockedForSession();
    refreshAppLockUi();
    showToast('✅ បានបិទការចាក់សោពេលបើក App។ Security PIN នៅដដែល។');
}

export function initAppLock() {
    refreshAppLockUi();
    setupAppLockAwayGuard();
    if (appLockAbsenceNeedsPin()) clearAppUnlockedForSession();
    if (!documentIsHidden()) safeStoreRemove(appSessionStore, APP_LOCK_AWAY_KEY);
    if (!appLockShouldArm()) {
        markAppUnlockedForSession();
        return;
    }
    showAppLockScreen();
    if (isBiometricEnabled()) runAppLockBiometric(true);
}
