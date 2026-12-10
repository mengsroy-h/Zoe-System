/**
 * ⛔ សំណើម្ចាស់គម្រោង (ការដំឡើងងាយសម្រាប់អ្នកមិនសូវយល់បច្ចេកវិទ្យា) ៖ ក្រោយភ្ជាប់ហាងតាម Setup Link ហើយចូលគណនីរួច
 *    App ប្រាប់ «ជំហានបន្ទាប់ ៖ ភ្ជាប់ ZTO» ម្តង (ប្រអប់ `nextStepModal`)។
 * ១. គ្មាន Setup Link ក្នុង Tab នេះ ➜ មិនដែលបង្ហាញ (ការចូលធម្មតា · តេស្ត browser ផ្សេងៗ)
 * ២. Lookup រួចរាល់ (Sheet បើក · Palm មាន session) ➜ មិនបង្ហាញ ហើយបោះសញ្ញាចោល
 * ៣. ប្រអប់ផ្សេងកំពុងបើក (Activation · PIN …) ឬ App ចាក់សោ ➜ រង់ចាំ រួចបង្ហាញពេលទំនេរ
 * ៤. ចេញ/ប្តូរគណនីខណៈរង់ចាំ ➜ មិនបង្ហាញឡើយ · បង្ហាញម្តងប៉ុណ្ណោះ
 * ៥. «🔐 ភ្ជាប់ ZTO ឥឡូវ» ➜ បិទប្រអប់ ហើយសុំ PIN មុនបើក API ស្វែងរក
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerModalMeta, setModalDisplay, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { firebaseState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { NEXT_STEP_SESSION_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { lookupIsReady, noteSetupLinkConnected, offerNextStepAfterLogin, startNextStepZto } from '../../../../ZoeW/src/features/next-step';
import { NextStepModal } from '../../../../ZoeW/src/app/components/modals/NextStepModal';
import { byId, mount, step, unmount } from './native/react-harness';

const PALM = 'https://zoew.example/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}';
const SCRIPT = 'https://script.google.com/macros/s/AKfyNext/exec?code={barcode}';
const shown = () => uiState.modalDisplay.nextStepModal === 'flex';
const user = { uid: 'next-step-user' };

function signedIn() {
    firebaseState.auth = { currentUser: user } as any;
    firebaseState.authGeneration += 1;
}
function lookup(cfg: object) {
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ shop: 'https://next-step.firebaseio.com', phoneField: 'phone', codField: 'cod', dodField: 'dod', ...cfg }));
}

beforeEach(() => {
    vi.useFakeTimers();
    appLocalStore.clear();
    appSessionStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ apiKey: 'k', databaseURL: 'https://next-step.firebaseio.com', projectId: 'next-step' }));
    Object.assign(securityState, { appIsLocked: false, isVerifyingPin: false, pinTargetAction: null });
    uiState.modalDisplay = {};
    uiState.modalStack = [];
    for (const id of ['nextStepModal', 'pinModal', 'pinSetupModal', 'activationModal']) registerModalMeta(id, {});
    mount(<NextStepModal />);
    signedIn();
});

afterEach(() => {
    unmount();
    for (const id of ['nextStepModal', 'pinModal', 'pinSetupModal', 'activationModal']) { setModalDisplay(id, 'none'); unregisterModalMeta(id); }
    firebaseState.auth = null as any;
    vi.useRealTimers();
    appLocalStore.clear();
    appSessionStore.clear();
});

describe('ជំហានបន្ទាប់ ៖ ភ្ជាប់ ZTO', () => {
    it('គ្មាន Setup Link ក្នុង Tab នេះ ➜ មិនបង្ហាញ', () => {
        step(() => { expect(offerNextStepAfterLogin()).toBe(false); });
        expect(shown()).toBe(false);
    });

    it('Setup Link ➜ ចូលរួច · គ្មាន Lookup ➜ បង្ហាញម្តង · សញ្ញាត្រូវបោះចោល · ការចូលលើកក្រោយមិនបង្ហាញទៀត', () => {
        noteSetupLinkConnected();
        step(() => { offerNextStepAfterLogin(); });
        expect(shown()).toBe(true);
        expect(byId('nextStepZtoBtn').textContent).toContain('ភ្ជាប់ ZTO');
        expect(appSessionStore.getItem(NEXT_STEP_SESSION_KEY)).toBe(null);
        step(() => setModalDisplay('nextStepModal', 'none'));
        signedIn();
        step(() => { expect(offerNextStepAfterLogin()).toBe(false); });
        expect(shown()).toBe(false);
    });

    it('Link មានសោភ្ជាប់ Palm តែមិនទាន់ Login ➜ នៅតែបង្ហាញ (ទូរស័ព្ទនេះត្រូវ Login ឬប្រើ Login ហាង)', () => {
        lookup({ enabled: false, url: PALM, headerName: 'X-Zoe-Proxy-Key', headerValueEnc: 'sealed' });
        noteSetupLinkConnected();
        step(() => { offerNextStepAfterLogin(); });
        expect(shown()).toBe(true);
    });

    it('Lookup រួចរាល់ (Sheet បើក · Palm មាន session ហាង) ➜ មិនបង្ហាញ ហើយបោះសញ្ញាចោល', () => {
        expect(lookupIsReady({ enabled: true, url: SCRIPT })).toBe(true);
        expect(lookupIsReady({ enabled: true, url: PALM, palmShared: true })).toBe(true);
        expect(lookupIsReady({ enabled: true, url: PALM })).toBe(false);
        expect(lookupIsReady({ enabled: false, url: SCRIPT })).toBe(false);
        lookup({ enabled: true, url: PALM, palmShared: true, headerName: 'X-Zoe-Proxy-Key', headerValueEnc: 'sealed' });
        noteSetupLinkConnected();
        step(() => { offerNextStepAfterLogin(); });
        expect(shown()).toBe(false);
        expect(appSessionStore.getItem(NEXT_STEP_SESSION_KEY)).toBe(null);
    });

    it('ប្រអប់ផ្សេងកំពុងបើក ឬ App ចាក់សោ ➜ រង់ចាំ · ទំនេរ ➜ បង្ហាញ', () => {
        step(() => setModalDisplay('activationModal', 'flex'));
        noteSetupLinkConnected();
        step(() => { offerNextStepAfterLogin(); });
        expect(shown()).toBe(false);
        step(() => { securityState.appIsLocked = true; setModalDisplay('activationModal', 'none'); });
        expect(shown()).toBe(false);
        step(() => { securityState.appIsLocked = false; });
        expect(shown()).toBe(true);
    });

    it('ចេញ ឬប្តូរគណនីខណៈរង់ចាំ ➜ មិនបង្ហាញឡើយ (ទោះប្រអប់បិទក្រោយមក)', () => {
        step(() => setModalDisplay('activationModal', 'flex'));
        noteSetupLinkConnected();
        step(() => { offerNextStepAfterLogin(); });
        step(() => { firebaseState.auth = { currentUser: { uid: 'other' } } as any; firebaseState.authGeneration += 1; });
        step(() => setModalDisplay('activationModal', 'none'));
        vi.advanceTimersByTime(5000);
        step(() => {});
        expect(shown()).toBe(false);
    });

    it('រង់ចាំមានពិដាន ៖ ហួស ១០ នាទី ➜ ឈប់ (មិនលោតប្រអប់ពេលក្រោយ)', () => {
        step(() => setModalDisplay('activationModal', 'flex'));
        noteSetupLinkConnected();
        step(() => { offerNextStepAfterLogin(); });
        vi.advanceTimersByTime(11 * 60 * 1000);
        step(() => setModalDisplay('activationModal', 'none'));
        expect(shown()).toBe(false);
    });

    it('«🔐 ភ្ជាប់ ZTO ឥឡូវ» ➜ បិទប្រអប់នេះ · សុំ PIN (គ្មាន PIN ➜ បង្កើត PIN) មុនបើក API ស្វែងរក', () => {
        noteSetupLinkConnected();
        step(() => { offerNextStepAfterLogin(); });
        step(() => startNextStepZto());
        expect(shown()).toBe(false);
        expect(uiState.modalDisplay.pinSetupModal).toBe('flex');
        expect(uiState.modalDisplay.lookupApiConfigModal).not.toBe('flex');
    });
});
