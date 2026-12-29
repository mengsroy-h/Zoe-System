import { fieldValue, focusField, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { firebaseState, securityState } from '../core/state';
import { shopScope } from '../core/shop-scope';
import { modalIsOpen } from '../core/modals';
import { isMobileDevice } from '../core/timezone';
import { STORAGE_FULL_TEXT, appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { markAppUnlockedForSession, refreshAppLockUi } from './app-lock';
import { clearBiometricRecord, isBiometricEnabled, refreshBiometricUi, runBiometricUnlock } from './biometric';
import { openConfigModal } from './config';
import { refreshZtoPalmSession } from './zto-palm-login';
import { deriveLookupSecretKey, hashPin, rememberLookupSecretKey, verifyStoredPin } from '../services/crypto';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import type { RefName } from '../app/refs';
import { scheduleZtoStatusSweep } from '../core/app-calls';

type PinAction = (pin: string) => unknown;

export const PIN_PROMPT_MESSAGES = {
    config: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បី Config ឬ Reconfig',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការ Config ឬ Reconfig លើកក្រោយ'
    },
    lookupApi: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីកំណត់ API ស្វែងរកអតិថិជន',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការកំណត់ API ស្វែងរកអតិថិជន លើកក្រោយ'
    },
    lookupUnlock: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីដោះសោការស្វែងរកអតិថិជន',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ដោះសោការស្វែងរកអតិថិជន លើកក្រោយ'
    },
    scanQueueUnlock: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីដោះសោការស្វែងរកអតិថិជនសម្រាប់ជួរ «📥»',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ដោះសោការស្វែងរកអតិថិជនសម្រាប់ជួរ «📥» លើកក្រោយ'
    },
    phoneViewUnlock: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីដោះសោការស្វែងរកអតិថិជន ហើយមើលលេខទូរស័ព្ទ',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ដោះសោការស្វែងរកអតិថិជន ហើយមើលលេខទូរស័ព្ទ លើកក្រោយ'
    },
    ztoStatus: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីពិនិត្យស្ថានភាពកញ្ចប់នៅ ZTO',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពិនិត្យស្ថានភាពកញ្ចប់នៅ ZTO លើកក្រោយ'
    },
    palmSignUnlock: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បី Sign កញ្ចប់នេះតាម ZTO',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការ Sign កញ្ចប់តាម ZTO លើកក្រោយ'
    },
    customerTableUnlock: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីទាញតារាងអតិថិជន',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការទាញតារាងអតិថិជន លើកក្រោយ'
    },
    sheetListUnlock: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីទាញបញ្ជីពី Google Sheet ចូលជួរ',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការទាញបញ្ជីពី Google Sheet ចូលជួរ លើកក្រោយ'
    },
    ztoListSync: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីទាញបញ្ជីកញ្ចប់ពី ZTO',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការទាញបញ្ជីកញ្ចប់ពី ZTO លើកក្រោយ'
    },
    locker: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីកំណត់ទូ Locker',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការកំណត់ទូ Locker លើកក្រោយ'
    },
    manualAdjust: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីកែទឹកប្រាក់ ឬចំនួនកញ្ចប់',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការកែទឹកប្រាក់ ឬចំនួនកញ្ចប់ លើកក្រោយ'
    },
    editBarcodePrice: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីកែតម្លៃកញ្ចប់',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការកែតម្លៃកញ្ចប់ លើកក្រោយ'
    },
    editPhone: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីកែលេខទូរស័ព្ទ',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការកែលេខទូរស័ព្ទ លើកក្រោយ'
    },
    exchangeRate: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីប្តូរអត្រាប្រាក់',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការប្តូរអត្រាប្រាក់ លើកក្រោយ'
    },
    resetPickup: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បី Reset ចំនួនអតិថិជន និងកញ្ចប់យករួច',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការ Reset ចំនួនអតិថិជន និងកញ្ចប់យករួច លើកក្រោយ'
    },
    discardPendingWrites: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីលុបការសរសេររង់ចាំដែលផ្ទៀងផ្ទាត់មិនបាន',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការលុបការសរសេររង់ចាំ លើកក្រោយ'
    },
    resolvePriceOperations: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីបញ្ចប់ការកែតម្លៃដែលជាប់',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការបញ្ចប់ការកែតម្លៃដែលជាប់ លើកក្រោយ'
    },
    discardUnreadableSign: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីលុបការងារ Sign ដែលអានមិនបាន',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការលុបការងារ Sign ដែលអានមិនបាន លើកក្រោយ'
    },
    resolveScanEvidence: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីបញ្ចប់ភស្តុតាងស្កេនរង់ចាំ',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការបញ្ចប់ភស្តុតាងស្កេនរង់ចាំ លើកក្រោយ'
    },
    clearHistory: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីលុបទិន្នន័យទាំងអស់',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការលុបទិន្នន័យទាំងអស់ លើកក្រោយ'
    },
    appLock: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីបើកការចាក់សោពេលបើក App',
        setup: 'សូមកំណត់លេខកូដ PIN ដែលនឹងប្រើដោះសោ App រាល់ពេលបើក'
    },
    appLockOff: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីបិទការចាក់សោពេលបើក App',
        setup: 'សូមកំណត់លេខកូដ PIN សិន មុននឹងប្តូរការចាក់សោពេលបើក App'
    },
    sheetImport: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីនាំចូល Excel ទៅ Google Sheet',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការនាំចូល Excel ទៅ Google Sheet លើកក្រោយ'
    },
    setupLink: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីអនុវត្ត Setup Link ចូល Config',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការអនុវត្ត Setup Link លើកក្រោយ'
    },
    seatEnrollment: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីចុះឈ្មោះឧបករណ៍',
        setup: 'សូមកំណត់លេខកូដ PIN សម្រាប់ការពារការចុះឈ្មោះឧបករណ៍'
    },
    biometric: {
        verify: 'សូមវាយលេខកូដសុវត្ថិភាពដើម្បីបើកការចូលដោយក្រយៅដៃ ឬមុខ',
        setup: 'សូមកំណត់លេខកូដ PIN សិន មុននឹងបើកការចូលដោយក្រយៅដៃ ឬមុខ'
    },
    changePin: {
        verify: 'សូមវាយ PIN បច្ចុប្បន្ន ដើម្បីប្តូរ PIN',
        setup: 'សូមកំណត់លេខកូដ PIN សិន មុននឹងប្តូរ PIN'
    }
};

export function applyPinPromptText(promptKey: string) {
    const texts = PIN_PROMPT_MESSAGES[promptKey as keyof typeof PIN_PROMPT_MESSAGES] || PIN_PROMPT_MESSAGES.config;
    viewState.pinPromptVerifyText = texts.verify;
    viewState.pinPromptSetupText = texts.setup;
}

export function requestPinBeforeConfig(targetAction: PinAction | null, promptKey: string) {
    securityState.pinFlowGeneration++;
    securityState.pinTargetAction = targetAction || openConfigModal;
    applyPinPromptText(promptKey);
    let savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');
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

export function resumeInSameSession(run: () => unknown) {
    const shop = shopScope();
    const auth = firebaseState.authGeneration;
    return () => {
        if (shopScope() === shop && firebaseState.authGeneration === auth) { run(); return; }
        showToast('⚠️ គណនី ឬហាងបានប្តូរ — សូមចុចម្តងទៀត។');
    };
}

export function capturePinFlow(modalId = 'pinModal') {
    const generation = securityState.pinFlowGeneration;
    const action = securityState.pinTargetAction;
    return () => generation === securityState.pinFlowGeneration && action === securityState.pinTargetAction && modalIsOpen(modalId);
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
    let pinVal = fieldValue('newSecurityPinInput').trim();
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

    let enteredPin = fieldValue('securityPinInput').trim();
    setFieldValue('securityPinInput', '');
    let savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash');

    const lockoutUntil = parseInt(safeStoreGet(appLocalStore, 'zoew_pin_lockout_until') || '0');
    if (lockoutUntil && Date.now() < lockoutUntil) {
        const secondsLeft = Math.ceil((lockoutUntil - Date.now()) / 1000);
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
            let failCount = (parseInt(safeStoreGet(appLocalStore, 'zoew_pin_fail_count') || '0') || 0) + 1;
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

async function keepLookupKeyInUse(key: CryptoKey | null) {
    const held = securityState.lookupSecretKey;
    try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key as CryptoKey, await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, held as CryptoKey, iv));
        return held;
    } catch (e) {
        return key;
    }
}

export async function unlockLookupSecretForPin(pin: string, savedPin: string | null, isCurrent: () => boolean) {
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    const key = await keepLookupKeyInUse(await deriveLookupSecretKey(pin));
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    securityState.lookupSecretKey = key;
    await rememberLookupSecretKey(key);
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    return true;
}

export async function completePinUnlock(pin: string, isCurrent = capturePinFlow(), savedPin = safeStoreGet(appLocalStore, 'zoew_security_pin_hash')) {
    if (!await unlockLookupSecretForPin(pin, savedPin, isCurrent)) return false;
    if (!isCurrent() || safeStoreGet(appLocalStore, 'zoew_security_pin_hash') !== savedPin) return false;
    safeStoreRemove(appLocalStore, 'zoew_pin_fail_count');
    safeStoreRemove(appLocalStore, 'zoew_pin_lockout_until');
    closeModal('pinModal');
    scheduleZtoStatusSweep();
    refreshZtoPalmSession();
    (securityState.pinTargetAction || openConfigModal)(pin);
    return true;
}
