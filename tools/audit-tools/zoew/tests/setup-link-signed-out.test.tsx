// A898 ៖ ឧបករណ៍មាន Config រួច តែគ្មានគណនីចូល (ផុត ៤ ម៉ោង · បានចាកចេញ) ➜ បុគ្គលិកចុច Setup Link។ App បើកផ្ទាំង PIN ហើយលុប Link ពី URL
// ➜ ចម្លើយ «គ្មានគណនី» មកដល់ ➜ `showLoginModalWithPrefill()` បិទគ្រប់ផ្ទាំង ➜ Link បាត់ដោយគ្មានសារ។ Link ដែលកំពុងប្រើ
// ត្រូវនៅពីលើផ្ទាំងចូល ៖ PIN កំពុងវាយ ➜ នៅដដែល · កាត Server បើករួច ➜ សួរ PIN ម្តងទៀត (វគ្គចាស់ចប់ ➜ key ដោះសោត្រូវលុប) ➜ កាតត្រឡប់មកវិញ។
// Link ដែលបុគ្គលិកបោះបង់ និង PIN របស់មុខងារផ្សេង ➜ បិទដូចមុន។
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../ZoeW/src/services/firebase-init', () => ({ initFirebase: vi.fn(), loadSupabaseFb: vi.fn() }));
vi.mock('../../../../ZoeW/src/services/crypto', async (original) => ({ ...(await original<any>()),
    verifyStoredPin: async (pin) => pin === '482915', deriveLookupSecretKey: async () => ({ type: 'secret' }), rememberLookupSecretKey: async () => true
}));
vi.mock('../../../../ZoeW/src/features/zto-status', async (original) => ({ ...(await original<any>()), scheduleZtoStatusSweep: vi.fn() }));
vi.mock('../../../../ZoeW/src/features/zto-palm-session', async (original) => ({ ...(await original<any>()), refreshZtoPalmSession: vi.fn() }));

import { AppLockScreen } from '../../../../ZoeW/src/app/components/AppLockScreen';
import { ConfigModal } from '../../../../ZoeW/src/app/components/modals/ConfigModal';
import { LoginModal } from '../../../../ZoeW/src/app/components/modals/LoginModal';
import { PinModal } from '../../../../ZoeW/src/app/components/modals/PinModal';
import { PinSetupModal } from '../../../../ZoeW/src/app/components/modals/PinSetupModal';
import '../../../../ZoeW/src/app/flush';
import { sessionUserActionAllowed } from '../../../../ZoeW/src/core/session-verification';
import { firebaseState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { clearPendingInvite, hasPendingInvite } from '../../../../ZoeW/src/features/account';
import { applySetupLinkFromUrl, cancelPinEntryFlow, openConfigModal } from '../../../../ZoeW/src/features/config';
import { requestPinBeforeConfig } from '../../../../ZoeW/src/features/pin';
import { showLoginModalWithPrefill } from '../../../../ZoeW/src/features/session';
import { initFirebase } from '../../../../ZoeW/src/services/firebase-init';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { byId, mount, step, unmount } from './native/react-harness';

const OLD = { supabaseUrl: 'https://old1234.supabase.co', supabaseKey: 'sb_publishable_' + 'o'.repeat(24) };
const NEW = { supabaseUrl: 'https://new5678.supabase.co', supabaseKey: 'sb_publishable_' + 'n'.repeat(24) };
const before = window.location.href;
const stack = () => uiState.modalStack.slice();
const stored = () => JSON.parse(appLocalStore!.getItem('zoew_firebase_config') || 'null');

function openLink(payload: object) {
    (window as any).happyDOM.setURL(new URL('/#setup=' + encodeURIComponent(btoa(JSON.stringify(payload))), before).href);
    step(() => applySetupLinkFromUrl());
    expect(window.location.hash).toBe('');
}
function answerPin() {
    step(() => {
        const next = securityState.pinTargetAction as any;
        closeModal(uiState.modalStack[uiState.modalStack.length - 1]);
        next();
    });
}

const turns = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); step(() => {}); };
/** រង់ចាំលទ្ធផលខ្លួនឯង ៖ hash ពិតរបស់ Link (`crypto.subtle`) គណនានៅ thread ផ្សេង ➜ រាប់ជុំមិនមែនជាការរង់ចាំទេ */
const until = async (met: () => boolean) => { for (const end = performance.now() + 4000; !met() && performance.now() < end;) { await new Promise((r) => setTimeout(r, 0)); await turns(); } };
function sdkStillHoldsUser() {
    firebaseState.auth = { currentUser: { uid: 'old-user' } } as any;
    firebaseState.sessionExpiryCheck = 'signed-out';
}

beforeEach(() => {
    appLocalStore!.clear();
    appLocalStore!.setItem('zoew_firebase_config', JSON.stringify(OLD));
    appLocalStore!.setItem('zoew_security_pin_hash', 'saved-pin');
    clearPendingInvite();
    firebaseState.auth = null;
    firebaseState.fb = null;
    firebaseState.sessionExpiryCheck = 'unknown';
    viewState.backendKind = 'supabase';
    step(() => {
        uiState.modalDisplay = {};
        uiState.modalStack = [];
        uiState.isModalOpen = false;
        uiState.toasts = [];
        securityState.pinTargetAction = null;
        securityState.lookupSecretKey = null;
    });
    vi.mocked(initFirebase).mockReset();
    mount(<><LoginModal /><PinModal /><PinSetupModal /><ConfigModal /><AppLockScreen /></>);
});
afterEach(() => {
    unmount();
    step(() => { uiState.modalDisplay = {}; uiState.modalStack = []; uiState.isModalOpen = false; });
    securityState.pinTargetAction = null;
    firebaseState.auth = null;
    firebaseState.sessionExpiryCheck = 'unknown';
    (window as any).happyDOM.setURL(before);
});

describe('A898 ៖ Setup Link លើឧបករណ៍ដែលមិនទាន់ចូលគណនី', () => {
    it('⛔ PIN កំពុងសួរ ➜ ចម្លើយ «គ្មានគណនី» ➜ ផ្ទាំង PIN នៅពីលើផ្ទាំងចូល ➜ កាត ➜ ភ្ជាប់បាន', () => {
        openLink({ ...NEW, invite: 'INV-CODE-9' });
        expect(stack()).toEqual(['pinModal']);
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        answerPin();
        expect(stack()).toEqual(['loginModal', 'configModal']);
        expect(byId('configLinkCard').textContent).toContain('new5678.supabase.co');
        step(() => (byId('configLinkConnectBtn') as HTMLButtonElement).click());
        expect(stored()).toEqual(NEW);
        expect(initFirebase).toHaveBeenCalledTimes(1);
        expect(hasPendingInvite()).toBe(true);
    });

    it('⛔ បុគ្គលិកវាយ PIN បានពាក់កណ្តាល ➜ ផ្ទាំងចូលមកក្រោម មិនលុបលេខដែលវាយរួច', () => {
        openLink(NEW);
        (byId('securityPinInput') as HTMLInputElement).value = '482';
        step(() => showLoginModalWithPrefill());
        expect([stack(), (byId('securityPinInput') as HTMLInputElement).value]).toEqual([['loginModal', 'pinModal'], '482']);
        step(() => cancelPinEntryFlow());
        step(() => showLoginModalWithPrefill());
        expect([stack(), (byId('securityPinInput') as HTMLInputElement).value]).toEqual([['loginModal'], '']);
    });

    it('⛔ បង្កើត PIN ថ្មីបានពាក់កណ្តាល ➜ ប្រអប់ទាំង ២ នៅដដែល', () => {
        appLocalStore!.removeItem('zoew_security_pin_hash');
        openLink(NEW);
        (byId('newSecurityPinInput') as HTMLInputElement).value = '482915';
        (byId('confirmSecurityPinInput') as HTMLInputElement).value = '4829';
        step(() => showLoginModalWithPrefill());
        expect(['newSecurityPinInput', 'confirmSecurityPinInput'].map((id) => (byId(id) as HTMLInputElement).value)).toEqual(['482915', '4829']);
    });

    it('ទិសផ្ទុយ ៖ PIN របស់មុខងារផ្សេង ➜ លេខដែលវាយត្រូវលុបពេលវគ្គចប់', () => {
        step(() => requestPinBeforeConfig(openConfigModal, 'config'));
        (byId('securityPinInput') as HTMLInputElement).value = '482';
        step(() => showLoginModalWithPrefill());
        expect((byId('securityPinInput') as HTMLInputElement).value).toBe('');
    });

    it('⛔ ឧបករណ៍មិនទាន់មាន PIN ➜ ផ្ទាំងកំណត់ PIN នៅពីលើផ្ទាំងចូល', () => {
        appLocalStore!.removeItem('zoew_security_pin_hash');
        openLink(NEW);
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal', 'pinSetupModal']);
        answerPin();
        expect(byId('configLinkCard').textContent).toContain('new5678.supabase.co');
    });

    it('⛔ ចម្លើយមក ២ ដង (ផុតវគ្គ រួចចាកចេញ) ➜ ផ្ទាំង PIN តែមួយនៅដដែល', () => {
        openLink(NEW);
        step(() => showLoginModalWithPrefill());
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        answerPin();
        expect(byId('configLinkCard').textContent).toContain('new5678.supabase.co');
    });

    it('⛔ កាត Server បើករួច ➜ វគ្គចប់ ➜ សួរ PIN ម្តងទៀត ➜ កាត Server ដដែលត្រឡប់មកវិញ', () => {
        openLink(NEW);
        answerPin();
        expect(stack()).toEqual(['configModal']);
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        answerPin();
        expect(stack()).toEqual(['loginModal', 'configModal']);
        expect(byId('configLinkCard').textContent).toContain('new5678.supabase.co');
        step(() => (byId('configLinkConnectBtn') as HTMLButtonElement).click());
        expect(stored()).toEqual(NEW);
    });

    it('⛔ Link មានកូដអញ្ជើញលើ Server ដដែល ៖ ផ្ទាំង PIN នៅខាងមុខ ➜ ភ្ជាប់ ➜ ទម្រង់ចុះឈ្មោះមានកូដរួច', async () => {
        const registerAccount = vi.fn(async () => ({ body: { code: 'invite-usable' } }));
        firebaseState.firebaseConfig = OLD as any;
        firebaseState.fb = { __supabase: true, registerAccount } as any;
        firebaseState.auth = { app: {}, currentUser: null } as any;
        openLink({ ...OLD, invite: 'ABCD-ABCD-ABCD-ABCD-ABCD' });
        answerPin();
        expect(hasPendingInvite()).toBe(true);
        step(() => showLoginModalWithPrefill());
        await until(() => stack().length === 2);
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        answerPin();
        step(() => (byId('configLinkConnectBtn') as HTMLButtonElement).click());
        step(() => showLoginModalWithPrefill());
        await until(() => viewState.loginMode === 'register');
        expect(viewState.loginMode).toBe('register');
        expect(stack()).toEqual(['loginModal']);
        expect((byId('registerInviteInput') as HTMLInputElement).value).toBe('ABCD-ABCD-ABCD-ABCD-ABCD');
    });

    it('ទិសផ្ទុយ ៖ បុគ្គលិកបោះបង់ផ្ទាំង PIN ឬបិទកាត ➜ Link មិនលោតមកវិញក្រោយចាកចេញ', () => {
        openLink(NEW);
        step(() => cancelPinEntryFlow());
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal']);
        openLink(NEW);
        answerPin();
        step(() => closeModal('configModal'));
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal']);
        step(() => openConfigModal());
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal']);
        expect(document.getElementById('configLinkCard')).toBe(null);
    });

    it('ទិសផ្ទុយ ៖ PIN របស់មុខងារផ្សេង ➜ បិទពេលវគ្គចប់ ដូចមុន', () => {
        step(() => requestPinBeforeConfig(vi.fn(), 'clearHistory'));
        expect(stack()).toEqual(['pinModal']);
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal']);
        openLink(NEW);
        step(() => cancelPinEntryFlow());
        step(() => requestPinBeforeConfig(vi.fn(), 'config'));
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal']);
    });
});

describe('A898 ៖ ការចាកចេញមិនទាន់ចប់ក្នុងឧបករណ៍ (SDK នៅកាន់គណនីចាស់) ➜ ផ្ទាំង PIN និងផ្ទាំងភ្ជាប់ហាងត្រូវដើរ', () => {
    it('⛔ Link ➜ វាយ PIN ដោយ Enter ➜ កាត ➜ «✅ ភ្ជាប់» ៖ គ្រប់ជំហានដើរតាមប៊ូតុងពិត', async () => {
        sdkStillHoldsUser();
        openLink(NEW);
        step(() => showLoginModalWithPrefill());
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        const box = byId('securityPinInput') as HTMLInputElement;
        box.value = '482915';
        const enter = new Event('submit', { bubbles: true, cancelable: true });
        step(() => { box.closest('form')!.dispatchEvent(enter); });
        expect(enter.defaultPrevented).toBe(true);
        await turns();
        expect(stack()).toEqual(['loginModal', 'configModal']);
        step(() => (byId('configLinkConnectBtn') as HTMLButtonElement).click());
        expect(stored()).toEqual(NEW);
        expect(initFirebase).toHaveBeenCalledTimes(1);
    });

    it('⛔ «បោះបង់» ក្នុងផ្ទាំង PIN បិទវា ➜ នៅសល់ផ្ទាំងចូល', () => {
        sdkStillHoldsUser();
        openLink(NEW);
        step(() => showLoginModalWithPrefill());
        step(() => byId('pinModal').querySelector<HTMLButtonElement>('.btn-cancel')!.click());
        expect(stack()).toEqual(['loginModal']);
    });

    it('⛔ គ្រប់សកម្មភាពក្នុងផ្ទាំង PIN · កំណត់ PIN · ភ្ជាប់ហាង · ស្កេន QR ត្រូវអនុញ្ញាត (បញ្ជីមកពីកូដពិត)', () => {
        const dir = resolve(process.cwd(), 'src/app/components/modals');
        const names = ['PinModal', 'PinSetupModal', 'ConfigModal', 'ConfigQrScanModal'].flatMap((file) =>
            [...readFileSync(resolve(dir, file + '.tsx'), 'utf8').matchAll(/onAct\(["']([A-Za-z]+)["']/g)].map((m) => m[1]));
        expect(new Set(names).size).toBeGreaterThanOrEqual(15);
        sdkStillHoldsUser();
        expect(names.filter((name) => !sessionUserActionAllowed(name))).toEqual([]);
        expect(['triggerScanAction', 'executeRestoreItem', 'submitPhoneModal', 'openRecentlyDeletedModal', 'openZtoPalmSign'].filter(sessionUserActionAllowed)).toEqual([]);
    });

    it('⛔ ទម្រង់ដែលសកម្មភាពត្រូវបដិសេធ ➜ Enter មិនផ្ទុកទំព័រឡើងវិញ', () => {
        sdkStillHoldsUser();
        expect(sessionUserActionAllowed('submitAppLockForm')).toBe(false);
        const enter = new Event('submit', { bubbles: true, cancelable: true });
        step(() => { byId('appLockPinInput').closest('form')!.dispatchEvent(enter); });
        expect(enter.defaultPrevented).toBe(true);
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        step(() => { byId('appLockScreen').querySelector('.app-lock-forgot')!.dispatchEvent(click); });
        expect(click.defaultPrevented).toBe(false);
    });
});

// A955 (lab wrongconfig) ៖ Config ចាស់ ឬខុសហាង ហើយវគ្គផុត ➜ ផ្ទាំងចូលប្រព័ន្ធបិទគ្រប់អ្វីទាំងអស់ (គ្មានរបា ☰) ➜ បុគ្គលិកគ្មានផ្លូវទៅ Config ទេ
// លុះត្រាតែអ្នកលក់ផ្ញើ Setup Link ថ្មី ឬលុប App ចោល។ ផ្ទាំងចូលត្រូវមានប៊ូតុង Config ដែលសួរ PIN ដូចក្នុងរបា ☰។
describe('A955 ៖ ផ្លូវទៅ Config ពីផ្ទាំងចូលប្រព័ន្ធ', () => {
    const configButton = () => byId('loginConfigBtn') as HTMLButtonElement;
    const press = (el: HTMLElement) => step(() => el.click());
    const said = vi.fn();
    beforeEach(() => { said.mockReset(); vi.stubGlobal('alert', said); });
    afterEach(() => { vi.unstubAllGlobals(); });
    async function typePin(digits: string) {
        const box = byId('securityPinInput') as HTMLInputElement;
        box.value = digits;
        step(() => { box.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
        await turns();
    }
    it.each(['supabase', 'firebase'] as const)('⛔ %s ៖ ប៊ូតុង ➜ PIN ➜ Config ពីលើផ្ទាំងចូល ➜ បោះបង់ ➜ ផ្ទាំងចូល និងឈ្មោះដែលវាយនៅដដែល', async (kind) => {
        step(() => { viewState.backendKind = kind; });
        step(() => showLoginModalWithPrefill());
        (byId('loginEmailInput') as HTMLInputElement).value = 'sokha';
        press(configButton());
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        press(byId('pinModal').querySelector<HTMLButtonElement>('.btn-cancel')!);
        expect(stack()).toEqual(['loginModal']);
        press(configButton());
        await typePin('000000');
        expect(stack(), 'PIN ខុស ➜ មិនបើក Config').toEqual(['loginModal', 'pinModal']);
        expect(said).toHaveBeenCalledTimes(1);
        await typePin('482915');
        expect(stack()).toEqual(['loginModal', 'configModal']);
        press(byId('configModal').querySelector<HTMLButtonElement>('.btn-cancel')!);
        expect(stack()).toEqual(['loginModal']);
        expect((byId('loginEmailInput') as HTMLInputElement).value).toBe('sokha');
        expect(stored()).toEqual(OLD);
        expect(initFirebase).not.toHaveBeenCalled();
    });
    it('⛔ ឧបករណ៍មិនទាន់មាន PIN ➜ កំណត់ PIN មុន', () => {
        appLocalStore!.removeItem('zoew_security_pin_hash');
        step(() => showLoginModalWithPrefill());
        press(configButton());
        expect(stack()).toEqual(['loginModal', 'pinSetupModal']);
    });
    it('⛔ ការចូលកំពុងរង់ចាំ Server ដែលមិនឆ្លើយ ➜ ប៊ូតុង Config នៅចុចបាន · ចុចពីរដង ➜ ផ្ទាំង PIN តែមួយ', () => {
        step(() => showLoginModalWithPrefill());
        step(() => { viewState.loginBusy = true; });
        expect((byId('loginBtn') as HTMLButtonElement).disabled).toBe(true);
        press(configButton());
        press(configButton());
        expect(stack()).toEqual(['loginModal', 'pinModal']);
        step(() => { viewState.loginBusy = false; });
    });
    it('⛔ SDK នៅកាន់គណនីចាស់ (ការចាកចេញមិនទាន់ចប់) ➜ ប៊ូតុងដើរ ➜ ភ្ជាប់ហាងថ្មីបាន', async () => {
        sdkStillHoldsUser();
        step(() => showLoginModalWithPrefill());
        press(configButton());
        await typePin('482915');
        expect(stack()).toEqual(['loginModal', 'configModal']);
        (byId('setupLinkInput') as HTMLInputElement).value = 'https://zoew.example/#setup=' + encodeURIComponent(btoa(JSON.stringify(NEW)));
        press(byId('setupLinkApplyBtn'));
        await turns();
        expect(stored()).toEqual(NEW);
        expect(initFirebase).toHaveBeenCalledTimes(1);
        expect(stack()).toEqual([]);
    });
    it('ទម្រង់ចុះឈ្មោះ និងប្តូរពាក្យសម្ងាត់ ➜ «ត្រឡប់» ជាផ្លូវតែមួយ (គ្មានប៊ូតុង Config ពីរកន្លែង)', () => {
        step(() => showLoginModalWithPrefill());
        for (const mode of ['register', 'reset'] as const) {
            step(() => { viewState.loginMode = mode; });
            expect(document.querySelectorAll('#loginConfigBtn')).toHaveLength(0);
        }
        step(() => { viewState.loginMode = 'login'; });
        expect(document.querySelectorAll('#loginConfigBtn')).toHaveLength(1);
    });
});
