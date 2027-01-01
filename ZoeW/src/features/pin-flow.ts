import { modalIsOpen } from '../core/modals';
import { shopScope } from '../core/shop-scope';
import { firebaseState, securityState } from '../core/state';
import { viewState } from '../core/view-state';
import { showToast } from '../ui/toast';

export function isPinFlowPending() {
    return modalIsOpen('pinModal') || modalIsOpen('pinSetupModal');
}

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
