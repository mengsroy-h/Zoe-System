import { MODAL_IDS } from '../core/modals';
import { fieldValue, setFieldChecked, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { firebaseState, securityState, uiState } from '../core/state';
import { requestServerClockRefresh, serverClockIsTrustworthy, serverClockSettled } from '../core/clock';
import { continueSetupLink, setupLinkInUse } from './config';
import { rememberedLoginFor } from './login-memory';
import { prefillRememberedPassword } from './password-memory';
import { closeConfigQrScanner } from './config-qr';
import { DB_OP_TIMEOUT_MS, withTimeout } from '../services/network';
import { forceDatabaseReconnect } from '../services/connection';
import { closeModal, openModalHelper } from '../ui/modal';
import { paintToast, reannounceOrShowToast, refreshLiveToasts, settleLiveToast } from '../ui/toast';
import { detachDatabaseListeners } from '../services/db-listeners';
import { SESSION_ENDED_TEXT, localAuthSessionCurrent, localLogoutIntent } from '../core/local-logout-intent';
import { loginBackendScope } from '../core/backend-scope';
import type { BackendAuth, BackendSdk, BackendUser } from '../services/backend-types';
import { SESSION_EXPIRED_TOAST, LOCAL_LOGOUT_UNPERSISTED_TOAST } from '../core/text';
import { must } from '../core/check';
import { hideAppLockScreen } from './app-lock-screen';
import { clearRememberedSession, clearSensitiveModalFields, getFirebaseSessionVerdict, sessionAuthTime, sessionExpiryOwner, sessionVerdictAt } from './login-session';
import { hasPendingInvite, routePendingInvite } from './pending-invite';
import type { SessionOwner, SessionVerdict } from './login-session';

export { clearRememberedSession, clearSensitiveModalFields, endScanFlow, getFirebaseSessionVerdict } from './login-session';

let loginPrefillScope: string | null = null;

let sessionExpiryArm: SessionOwner | null = null;

export function retrySessionVerification() {
    if (navigator.onLine !== false) forceDatabaseReconnect();
    requestServerClockRefresh();
    return runSessionExpiryCheck();
}

let openSession: { auth: BackendAuth | null; uid: string; explained: boolean } | null = null;

export function explainSessionEnd(reason: string) {
    if (openSession) openSession.explained = true;
    const msg = '⚠️ ' + reason;
    const starting = uiState.toasts.find((toast) => toast.live === 'signin');
    if (!starting) {
        reannounceOrShowToast(msg);
        return;
    }
    paintToast(starting.id, msg, 'warn');
    settleLiveToast(starting.id);
}

export function closeOpenSession() {
    const ended = openSession;
    openSession = null;
    const ownEnd = firebaseState.sessionExpiryCheck === 'signed-out' || firebaseState.sessionExpiryCheck === 'expired';
    if (ended && ended.auth === firebaseState.auth && !ended.explained && !ownEnd) explainSessionEnd(SESSION_ENDED_TEXT);
}

export function forceExpireSession() {
    const expiryGeneration = ++firebaseState.authGeneration;
    const expiryAuth = firebaseState.auth;
    const expiryFb = firebaseState.fb;
    const expiryScope = loginBackendScope();
    const expiredUser = expiryAuth && expiryAuth.currentUser;
    const intentDurable = !expiredUser?.uid || localLogoutIntent.note(expiryScope, expiredUser.uid);
    firebaseState.sessionExpiryCheck = 'expired';
    detachDatabaseListeners();
    firebaseState.isDatabaseInitialized = false;
    refreshLiveToasts();
    const isCurrent = () => firebaseState.auth === expiryAuth && firebaseState.fb === expiryFb && loginBackendScope() === expiryScope
        && (!must(expiryAuth, 'expiryAuth').currentUser || must(expiryAuth, 'expiryAuth').currentUser === expiredUser && firebaseState.authGeneration === expiryGeneration) && !firebaseState.authLoginOperation;
    const finish = (confirmed: boolean) => {
        if (!isCurrent()) return;
        firebaseState.sessionExpiryCheck = 'signed-out';
        clearRememberedSession(true);
        hideAppLockScreen();
        showLoginModalWithPrefill();
        reannounceOrShowToast(!confirmed && !intentDurable ? LOCAL_LOGOUT_UNPERSISTED_TOAST : SESSION_EXPIRED_TOAST);
    };
    withTimeout(Promise.resolve().then(() => isCurrent() ? (expiryFb as BackendSdk).signOut(must(expiryAuth, 'expiryAuth')) : undefined), DB_OP_TIMEOUT_MS, 'Session sign out stalled').then(() => finish(true), () => finish(false));
}

export function armSessionExpiryCheck(user: BackendUser | null, generation: number) {
    if (!localAuthSessionCurrent(firebaseState.auth, loginBackendScope(), user)) return false;
    if (openSession?.uid !== must(user, 'user').uid || openSession.auth !== firebaseState.auth) openSession = { auth: firebaseState.auth, uid: must(user, 'user').uid, explained: false };
    if (sessionExpiryArm?.current() && sessionExpiryArm.user === user && sessionExpiryArm.generation === generation) return true;
    const owner = sessionExpiryOwner(user as BackendUser);
    if (generation !== owner.generation || !owner.current()) return false;
    sessionExpiryArm = owner;
    const verifiedLive = firebaseState.sessionExpiryCheck === 'live' && sessionAuthTime?.owner.current()
        && sessionAuthTime.owner.user === user && sessionVerdictAt(sessionAuthTime.authTimeMs) === 'live';
    if (!verifiedLive) firebaseState.sessionExpiryCheck = 'pending';
    const settle = (verdict: SessionVerdict) => {
        if (sessionExpiryArm === owner) sessionExpiryArm = null;
        if (generation !== firebaseState.authGeneration || !owner.current()) return;
        if (verdict !== 'unverified') verdict = sessionVerdictAt(sessionAuthTime?.authTimeMs);
        firebaseState.sessionExpiryCheck = verdict;
        if (verdict === 'expired') forceExpireSession();
        else refreshLiveToasts();
    };
    getFirebaseSessionVerdict(user as BackendUser).then(settle, () => settle('unverified'));
    return true;
}

export function runSessionExpiryCheck(): Promise<boolean> {
    if (firebaseState.sessionExpiryCheckInFlight || firebaseState.sessionExpiryCheck === 'pending' || firebaseState.sessionExpiryCheck === 'expired' || firebaseState.sessionExpiryCheck === 'signed-out') return Promise.resolve(false);
    if (!firebaseState.auth || !firebaseState.auth.currentUser) return Promise.resolve(false);
    const settling = serverClockSettled();
    if (settling) return settling.then(() => runSessionExpiryCheck());
    firebaseState.sessionExpiryCheckInFlight = true;
    const user = firebaseState.auth.currentUser;
    const owner = sessionExpiryOwner(user);
    if (!serverClockIsTrustworthy()) firebaseState.sessionExpiryCheck = 'unverified';
    return getFirebaseSessionVerdict(user).then((verdict) => {
        if (!owner.current()) return false;
        if (verdict !== 'unverified') verdict = sessionVerdictAt(sessionAuthTime?.authTimeMs);
        firebaseState.sessionExpiryCheck = verdict;
        if (verdict === 'expired') forceExpireSession();
        else refreshLiveToasts();
        return verdict === 'expired';
    }, () => false).finally(() => {
        firebaseState.sessionExpiryCheckInFlight = false;
    });
}

export function endSessionUi() {
    securityState.pinFlowGeneration++;
    securityState.pinTargetAction = null;
    clearSensitiveModalFields();
    closeConfigQrScanner();
    MODAL_IDS.forEach((id) => closeModal(id));
}

export function showLoginModalWithPrefill() {
    const setupLink = setupLinkInUse();
    const typedPin = setupLink?.pinWindow ? (['securityPinInput', 'newSecurityPinInput', 'confirmSecurityPinInput'] as const).map((id) => ({ id, digits: fieldValue(id) })) : [];
    viewState.loginMode = 'login';
    clearSensitiveModalFields(true);
    typedPin.forEach(({ id, digits }) => setFieldValue(id, digits));
    refreshLiveToasts();
    closeConfigQrScanner();
    MODAL_IDS.forEach((id) => {
        if (id !== 'loginModal' && id !== setupLink?.pinWindow) closeModal(id);
    });
    openModalHelper('loginModal');
    if (setupLink) continueSetupLink(setupLink);
    const scope = loginBackendScope();
    const savedEmail = rememberedLoginFor(scope);
    if (savedEmail) {
        setFieldValue('loginEmailInput', savedEmail);
        setFieldChecked('rememberMeCheckbox', true);
    } else if (loginPrefillScope !== null && loginPrefillScope !== scope) {
        setFieldValue('loginEmailInput', '');
    }
    loginPrefillScope = scope;
    prefillRememberedPassword(savedEmail, scope);
    if (viewState.backendKind === 'supabase' && hasPendingInvite()) routePendingInvite();
}
