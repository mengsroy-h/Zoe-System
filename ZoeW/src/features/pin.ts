import { fieldValue, focusField, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { securityState } from '../core/state';
import { isMobileDevice } from '../core/timezone';
import { STORAGE_FULL_TEXT, appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { appLockLockoutSecondsLeft } from '../services/app-lock-state';
import { runBiometricUnlock } from './biometric';
import { deriveLookupSecretKey, hashPin, rememberLookupSecretKey, verifyStoredPin } from '../services/crypto';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import type { RefName } from '../app/refs';
import { markAppUnlockedForSession, refreshAppLockUi } from './app-lock-screen';
import { clearBiometricRecord, isBiometricEnabled, refreshBiometricUi } from './biometric-state';
import { openConfigModal } from './config-form';
import { applyPinPromptText, capturePinFlow } from './pin-flow';
import { completePinUnlock } from './pin-unlock';

export { PIN_PROMPT_MESSAGES, applyPinPromptText, capturePinFlow, resumeInSameSession } from './pin-flow';
export { completePinUnlock, unlockLookupSecretForPin } from './pin-unlock';

type PinAction = (pin: string) => unknown;

export function requestPinBeforeConfig(targetAction: PinAction | null, promptKey: string) {
    securityState.pinFlowGeneration++;
    securityState.pinTargetAction = targetAction || openConfigModal;
    applyPinPromptText(promptKey);
    const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
    if (!savedPin) {
        viewState.pinSetupError = '';
        openModalHelper('pinSetupModal');
    } else {
        setFieldValue('securityPinInput', '');
        openModalHelper('pinModal');
        if (!isMobileDevice()) focusField('securityPinInput');
        refreshBiometricUi();
        if (isBiometricEnabled()) runBiometricUnlock();
    }
}

export const PIN_MIN_LENGTH = 6;

function pinSetupProblem(text: string, field: RefName) {
    viewState.pinSetupError = text;
    focusField(field);
}

export async function saveNewSecurityPin(event?: { preventDefault?(): void } | null) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (securityState.isVerifyingPin) return;
    const isCurrent = capturePinFlow('pinSetupModal');
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash')) return;
    const pinVal = fieldValue('newSecurityPinInput').trim();
    const confirmVal = fieldValue('confirmSecurityPinInput').trim();
    if (!pinVal) {
        pinSetupProblem('សូមវាយ PIN ថ្មី (យ៉ាងតិច ៦ ខ្ទង់)', 'newSecurityPinInput');
        return;
    }
    if (!/^[0-9]+$/.test(pinVal)) {
        pinSetupProblem('PIN ប្រើតែលេខ 0-9 (មិនមែនអក្សរ ឬលេខខ្មែរ)', 'newSecurityPinInput');
        return;
    }
    if (pinVal.length < PIN_MIN_LENGTH) {
        pinSetupProblem('PIN ត្រូវមានយ៉ាងតិច ៦ ខ្ទង់ ដើម្បីសុវត្ថិភាព', 'newSecurityPinInput');
        return;
    }
    if (!confirmVal) {
        viewState.pinSetupError = '';
        focusField('confirmSecurityPinInput');
        return;
    }
    if (confirmVal !== pinVal) {
        setFieldValue('confirmSecurityPinInput', '');
        pinSetupProblem('PIN ទាំង ២ មិនដូចគ្នា — សូមវាយ PIN ដដែលម្តងទៀត', 'confirmSecurityPinInput');
        return;
    }
    viewState.pinSetupError = '';
    securityState.isVerifyingPin = true;
    try {
        const pinHash = await hashPin(pinVal);
        if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash')) return;
        const key = await deriveLookupSecretKey(pinVal);
        if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash')) return;
        if (!safeStoreSet(appLocalStore, 'zoew_security_pin_hash', pinHash)) {
            pinSetupProblem('មិនបានកំណត់ PIN ទេ — ' + STORAGE_FULL_TEXT, 'newSecurityPinInput');
            return;
        }
        securityState.lookupSecretKey = key;
        await rememberLookupSecretKey(key);
        if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== pinHash) return;
    } catch (e) {
        if (!isCurrent()) return;
        alert("មិនអាចកំណត់ PIN បានទេ! សូមប្រើ HTTPS ហើយសាកល្បងម្តងទៀត។");
        return;
    } finally {
        securityState.isVerifyingPin = false;
        if (isCurrent()) {
            setFieldValue('newSecurityPinInput', '');
            setFieldValue('confirmSecurityPinInput', '');
        }
    }
    closeModal('pinSetupModal');
    clearBiometricRecord();
    refreshBiometricUi();
    markAppUnlockedForSession();
    refreshAppLockUi();
    showToast("✅ បានកំណត់ Security PIN រួចរាល់!");
    (securityState.pinTargetAction || openConfigModal)(pinVal);
}

export function submitSecurityPinForm(event?: { preventDefault(): void }) {
    if (event) event.preventDefault();
    verifySecurityPin();
}

export async function verifySecurityPin() {
    if (securityState.isVerifyingPin) return;
    const isCurrent = capturePinFlow();
    if (!isCurrent()) return;

    const enteredPin = fieldValue('securityPinInput').trim();
    setFieldValue('securityPinInput', '');
    const savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');

    const secondsLeft = appLockLockoutSecondsLeft();
    if (secondsLeft > 0) {
        alert(`បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ${secondsLeft} វិនាទី មុននឹងសាកល្បងម្តងទៀត។`);
        return;
    }

    securityState.isVerifyingPin = true;
    try {
        const verified = savedPin && (await verifyStoredPin(enteredPin, savedPin));
        if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return;
        if (verified) {
            await completePinUnlock(enteredPin, isCurrent, savedPin);
        } else {
            const failCount = (parseInt(safeStoreGet(appLocalStore, 'zoew_pin_fail_count') || '0') || 0) + 1;
            if (failCount >= 5) {
                safeStoreSet(appLocalStore, 'zoew_pin_lockout_until', (Date.now() + 60000).toString());
                safeStoreSet(appLocalStore, 'zoew_pin_fail_count', '0');
                alert("បញ្ចូល PIN ខុសច្រើនដងពេក! សូមរង់ចាំ ១ នាទី មុននឹងសាកល្បងម្តងទៀត។");
            } else {
                safeStoreSet(appLocalStore, 'zoew_pin_fail_count', failCount.toString());
                alert("លេខ PIN មិនត្រឹមត្រូវទេ!");
            }
        }
    } catch (e) {
        if (!isCurrent()) return;
        alert("មិនអាចផ្ទៀងផ្ទាត់ PIN បានទេ! សូមប្រើ HTTPS ហើយសាកល្បងម្តងទៀត។");
    } finally {
        securityState.isVerifyingPin = false;
    }
}
