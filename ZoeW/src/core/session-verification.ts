import { firebaseState } from './state';
import { serverClockIsTrustworthy } from './clock';
import { localAuthSessionCurrent } from '../services/local-logout-intent';
import { loginBackendScope } from '../services/backend-scope';

const SIGNED_OUT_ACTIONS = [
    'submitLoginForm', 'toggleRememberPassword', 'openRegisterForm', 'openResetPasswordForm', 'submitRegisterForm', 'submitResetPasswordForm', 'backToLoginForm',
    'logoutApp', 'promptLogout', 'confirmLogout', 'cancelLogout', 'askForgetAppLockPin', 'forgetAppLockPin',
    'submitSecurityPinForm', 'verifySecurityPin', 'runBiometricUnlock', 'cancelPinEntryFlow', 'saveNewSecurityPin', 'cancelPinSetupFlow',
    'drawerConfigFlow', 'connectPendingSetupLink', 'applySetupLinkFromInput', 'openConfigQrScanner', 'closeConfigQrScanner', 'decodeConfigQrImage',
    'toggleConfigManual', 'selectConfigBackend', 'saveFirebaseConfig', 'closeModal'
];

function locallySignedOut() {
    return firebaseState.sessionExpiryCheck === 'signed-out' || !!firebaseState.auth?.currentUser
        && !localAuthSessionCurrent(firebaseState.auth, loginBackendScope(), firebaseState.auth.currentUser);
}

export function sessionVerificationRequired() {
    return !!firebaseState.auth?.currentUser && firebaseState.sessionExpiryCheck !== 'signed-out'
        && (!localAuthSessionCurrent(firebaseState.auth, loginBackendScope(), firebaseState.auth.currentUser) || firebaseState.sessionExpiryCheck !== 'live' || !firebaseState.serverClockTrusted);
}

export function sessionUserActionAllowed(name: string) {
    if (!firebaseState.auth?.currentUser) return true;
    if (locallySignedOut()) return SIGNED_OUT_ACTIONS.includes(name);
    const clockSettling = !serverClockIsTrustworthy() && firebaseState.serverClockTrusted;
    return !clockSettling && !sessionVerificationRequired() || name === 'retrySessionVerification' || name === 'logoutApp' || name === 'promptLogout' || name === 'confirmLogout' || name === 'cancelLogout';
}
