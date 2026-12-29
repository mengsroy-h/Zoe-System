/**
 * ⛔ A902–A905 ៖ ផ្ទាំង «🔑 ត្រូវការ Activation Key» (វាស់ដោយ License server ពិតក្នុងបន្ទប់ពិសោធន៍)
 *    A902 ៖ ភ្ជាប់ Server មិនបាន ➜ App ប្រាប់ឲ្យសាកម្តងទៀត តែលុប Key វែងចេញពីប្រអប់
 *    A903 ៖ ឧបករណ៍មិនបានផ្ទៀងផ្ទាត់លើស ៣ ថ្ងៃ ហើយ License database មិនឆ្លើយ ➜ ផ្ទាំងនៅជាប់ ទោះ Server ត្រឡប់មកវិញ (ត្រូវបិទបើក App) ·
 *           ប្រអប់ទទេ + «ដាក់ Active» ➜ សុំ Key ដែលឧបករណ៍មានរួច
 *    A904 ៖ ផ្ទាំងដែលបើកពី ☰ «🔐 ចុះឈ្មោះឧបករណ៍» ➜ Back ចេញពី App (ឬបង្រួម) · Escape មិនបិទ
 *    A905 ៖ ផ្ទាំងលោតខណៈហាងកំពុងស្កេន ➜ cursor ចូលប្រអប់ Key ហើយកញ្ចប់ដែលស្កេនចូលប្រអប់នោះស្ងាត់ៗ ·
 *           ឧបករណ៍ថ្មីលើកុំព្យូទ័រ ➜ cursor មិនទៅដល់ប្រអប់ ព្រោះផ្ទាំងនៅក្រោមគម្របផ្ទៀងផ្ទាត់វគ្គ
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toasts: [] as string[], listening: false, init: 0 }));
vi.mock('../../../../ZoeW/src/services/db-listeners', async (orig) => ({
    ...(await orig<any>()), dbListenersBelongToSession: () => h.listening, initDatabaseListeners: () => { h.init++; h.listening = true; return true; }
}));
vi.mock('../../../../ZoeW/src/features/customer-table', async (orig) => ({ ...(await orig<any>()), prefetchCustomerDataTableRowsIfConfigured: vi.fn() }));
vi.mock('../../../../ZoeW/src/features/next-step', async (orig) => ({ ...(await orig<any>()), offerNextStepAfterLogin: vi.fn() }));
vi.mock('../../../../ZoeW/src/domain/cleanup', async (orig) => ({ ...(await orig<any>()), resumeInterruptedCleanups: vi.fn() }));

import { firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import * as license from '../../../../ZoeW/src/features/license';
import { noteScannerKeyDown } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { startGlobalDismissals } from '../../../../ZoeW/src/app/lifecycle/boot';
import { handleNativeBack } from '../../../../ZoeW/src/app/lifecycle/native-shell';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { setupWebBack } from '../../../../ZoeW/src/app/lifecycle/web-back';
import { ActivationModal } from '../../../../ZoeW/src/app/components/modals/ActivationModal';
import { LogoutConfirmModal } from '../../../../ZoeW/src/app/components/modals/LogoutConfirmModal';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import * as toast from '../../../../ZoeW/src/ui/toast';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';

const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const KEY = 'ZOEKEY-synthetic-key-of-two-hundred-characters';
const CODE = '77135550001';
const CEILING = { state: 'offline-grace-exceeded', exp: 1 };
const ACTIVE = { state: 'active', exp: 4102444800000, daysLeft: 30, checkedOnline: true };
const live: FakeWatcher[] = [];
class FakeWatcher {
    onclose: (() => void) | null = null;
    constructor() { live.push(this); }
    destroy() { live.splice(live.indexOf(this), live.includes(this) ? 1 : 0); }
}
const webBack = () => {
    const top = live.pop();
    if (!top) return 'left the app';
    step(() => top.onclose?.());
    return 'handled';
};

let scope: LifecycleScope;
let status: Record<string, unknown>;
let getStatus: ReturnType<typeof vi.fn>;
let activate: ReturnType<typeof vi.fn>;
let agent = PC;
let clock = 50000;
const box = () => byId('activationKeyInput') as HTMLTextAreaElement;
const isOpen = () => modalIsOpen('activationModal');
const user = () => firebaseState.auth!.currentUser as any;

async function settle() {
    for (let i = 0; i < 12; i++) await Promise.resolve();
    step(() => {});
}
async function wait(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    await settle();
}
async function run(work: () => unknown) {
    step(() => { void work(); });
    await settle();
}
/** ចុចប៊ូតុងដូចមនុស្ស */
async function press(id: string) {
    step(() => byId(id).click());
    await settle();
}
/** វគ្គស្ថិតក្រោមគម្រប «ផ្ទៀងផ្ទាត់វគ្គ» ឬផ្ទៀងផ្ទាត់រួច */
const cover = (on: boolean) => step(() => { firebaseState.sessionExpiryCheck = on ? 'pending' : 'live'; });
function scan(code: string) {
    for (const key of [...code, 'Enter']) {
        const target = (document.activeElement || document.body) as HTMLElement;
        const event = new KeyboardEvent('keydown', { key, code: /^[0-9]$/.test(key) ? 'Digit' + key : key, bubbles: true, cancelable: true });
        Object.defineProperty(event, 'timeStamp', { value: clock });
        step(() => { target.dispatchEvent(event); });
        if (!event.defaultPrevented && target instanceof HTMLTextAreaElement) target.value += key === 'Enter' ? '\n' : key;
        clock += 8;
    }
    clock += 3000;
}

beforeEach(() => {
    vi.useFakeTimers();
    h.toasts.length = 0; h.listening = false; h.init = 0; live.length = 0; clock += 100000; agent = PC;
    status = { state: 'required' };
    getStatus = vi.fn(async () => status);
    activate = vi.fn(async () => ({ valid: true }));
    vi.stubGlobal('ZoeLicense', { getStatus, activate, activationKeyString: () => '' });
    vi.stubGlobal('CloseWatcher', FakeWatcher);
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    vi.spyOn(navigator, 'userAgent', 'get').mockImplementation(() => agent);
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { h.toasts.push(String(message)); return 0; });
    configureFixtureBackend('activation-window');
    Object.assign(firebaseState, { fb: {}, db: {}, auth: { currentUser: { uid: 'staff' } }, isDatabaseInitialized: false, sessionExpiryCheck: 'live', serverClockTrusted: true, serverTimeOffsetMs: 0, licenseRecheckInFlight: false });
    firebaseState.authGeneration++;
    acceptFixtureSession();
    Object.assign(viewState, { backendKind: 'firebase', activationBusy: false, seatEnrollmentBusy: false, seatEnrollmentOnly: false, seatEnrollmentJson: '', invitationBusy: false, invitationCode: '' });
    mount(<><ActivationModal /><LogoutConfirmModal /><input id="pageField" /></>);
    step(() => {
        Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false, drawerOpen: false, notifyDrawerOpen: false, moreMenuOpen: false, currentAppPage: 'entry', entryScanMode: 'parcel' });
        securityState.appIsLocked = false; scanState.pendingBarcode = '';
    });
    scope = createLifecycleScope();
    startGlobalDismissals(scope);
    document.addEventListener('keydown', noteScannerKeyDown, true);
});

afterEach(() => {
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    license.cancelActivationRetry();
    step(() => { closeModal('activationModal'); closeModal('logoutConfirmModal'); });
    scope.dispose();
    unmount();
    firebaseState.authGeneration++;
    void license.retryPendingActivation();
    Object.assign(firebaseState, { db: null, auth: null, firebaseConfig: null, sessionExpiryCheck: 'pending', serverClockTrusted: false, isDatabaseInitialized: false });
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('⛔ A902 ៖ Key ក្នុងប្រអប់', () => {
    beforeEach(async () => { await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration)); h.toasts.length = 0; });

    it.each(['network', 'not-configured', 'clock-unverified', 'verify-unavailable', 'seat-unavailable', 'device-unverified'])('⛔ ផ្ទៀងផ្ទាត់មិនបាន (%s) ➜ Key នៅក្នុងប្រអប់ ហើយចុចម្តងទៀតបាន', async (reason) => {
        activate.mockResolvedValueOnce({ valid: false, reason });
        box().value = KEY;
        await press('activationSubmitBtn');
        expect(box().value).toBe(KEY);
        expect(h.toasts).toEqual(['⚠️ ' + license.licenseFailureMessage(reason)]);
        status = ACTIVE;
        await press('activationSubmitBtn');
        expect(activate.mock.calls.map((call) => call[0])).toEqual([KEY, KEY]);
        expect([isOpen(), box().value, h.init]).toEqual([false, '', 1]);
    });

    it.each(['signature', 'format', 'app-mismatch', 'not-found', 'expired', 'expired-server', 'revoked', 'seat-taken', 'seat-released'])('Key ខ្លួនឯងប្រើមិនបាន (%s) ➜ ប្រអប់ទទេ សម្រាប់ដាក់ Key ផ្សេង', async (reason) => {
        activate.mockResolvedValueOnce({ valid: false, reason });
        box().value = KEY;
        await press('activationSubmitBtn');
        expect([isOpen(), box().value]).toEqual([true, '']);
        expect(h.toasts).toEqual(['⚠️ ' + license.licenseFailureMessage(reason)]);
        expect(toast.toastKindOf(h.toasts[0])).toBe('warn');
    });
});

describe('⛔ A903 ៖ លើស ៣ ថ្ងៃមិនបានផ្ទៀងផ្ទាត់', () => {
    it('⛔ បើក App ៖ License database ឆ្លើយវិញ ➜ App បើកដោយខ្លួនឯង មិនបាច់ដាក់ Key ឬបិទបើក', async () => {
        status = CEILING;
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        expect(isOpen()).toBe(true);
        expect(viewState.activationMessage).toMatch(/នៅមានសុពលភាព.*ភ្ជាប់អ៊ីនធឺណិត/);
        expect(h.toasts).toEqual([license.ACTIVATION_RETRY_TOAST]);
        status = ACTIVE;
        await wait(license.ACTIVATION_RETRY_STEPS_MS[0]);
        expect([isOpen(), h.init, getStatus.mock.calls.length]).toEqual([false, 1, 2]);
    });

    it.each([['License database មិនឆ្លើយ', CEILING], ['ម៉ោង Server មិនទាន់ដឹង', { ...CEILING, reason: 'clock-unverified' }]])('⛔ កុំព្យូទ័រដែលបើក App ចោលពេលហាងឈប់ (%s) ➜ ផ្ទាំងលោតខណៈធ្វើការ ហើយបិទដោយខ្លួនឯង', async (_name, answer) => {
        h.listening = true; firebaseState.isDatabaseInitialized = true;
        status = answer;
        await run(license.runPeriodicLicenseCheck);
        expect([isOpen(), h.toasts]).toEqual([true, [license.ACTIVATION_RETRY_TOAST]]);
        await wait(license.ACTIVATION_RETRY_STEPS_MS[0]);
        expect([isOpen(), getStatus.mock.calls.length]).toEqual([true, 2]);
        status = ACTIVE;
        await wait(license.ACTIVATION_RETRY_STEPS_MS[1]);
        expect([isOpen(), h.init, getStatus.mock.calls.length]).toEqual([false, 0, 3]);
    });

    it.each(['seat-unavailable', 'device-unverified'])('មូលហេតុដែលអ៊ីនធឺណិតមិនជួយ (%s) ➜ មិនប្រាប់ថា «បណ្តាញយឺត» · មិនសាកដោយស្វ័យប្រវត្តិ', async (reason) => {
        status = { ...CEILING, reason };
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        await wait(300000);
        expect([isOpen(), viewState.activationMessage, h.toasts, getStatus.mock.calls.length]).toEqual([true, license.licenseFailureMessage(reason), [], 1]);
    });

    it('⛔ ការសាកដោយស្វ័យប្រវត្តិរង់ចាំមនុស្សឆ្លើយផ្ទាំងសួរ ឬចុះឈ្មោះឧបករណ៍ រួចបន្ត', async () => {
        status = CEILING;
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        step(() => openModalHelper('logoutConfirmModal'));
        await wait(license.ACTIVATION_RETRY_STEPS_MS[0]);
        expect(getStatus).toHaveBeenCalledTimes(1);
        step(() => { closeModal('logoutConfirmModal'); viewState.seatEnrollmentJson = '{"payload":"p"}'; });
        await wait(license.ACTIVATION_RETRY_STEPS_MS[0]);
        expect([getStatus.mock.calls.length, viewState.seatEnrollmentJson]).toEqual([1, '{"payload":"p"}']);
        step(() => { viewState.seatEnrollmentJson = ''; });
        status = ACTIVE;
        await wait(license.ACTIVATION_RETRY_STEPS_MS[0]);
        expect([isOpen(), getStatus.mock.calls.length]).toEqual([false, 2]);
    });

    it('⛔ ប្រអប់ទទេ + «ដាក់ Active» ➜ ផ្ទៀងផ្ទាត់ Key ដែលឧបករណ៍មានរួច (មិនសុំ Key ម្តងទៀត)', async () => {
        status = CEILING;
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        h.toasts.length = 0;
        let answer!: (value: unknown) => void;
        getStatus.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
        await press('activationSubmitBtn');
        expect([byId('activationSubmitBtn').textContent, (byId('activationSubmitBtn') as HTMLButtonElement).disabled]).toEqual(['កំពុងផ្ទៀងផ្ទាត់...', true]);
        answer(CEILING);
        await settle();
        expect([isOpen(), h.toasts, (byId('activationSubmitBtn') as HTMLButtonElement).disabled]).toEqual([true, [license.ACTIVATION_RETRY_TOAST], false]);
        status = ACTIVE;
        await press('activationSubmitBtn');
        expect([isOpen(), activate.mock.calls.length, h.init]).toEqual([false, 0, 1]);
    });

    it('⛔ វាយ Key ថ្មីខណៈការផ្ទៀងផ្ទាត់ចាស់នៅរង់ចាំ ➜ ផ្ទៀងផ្ទាត់ Key ដែលវាយ មិនមែន Key ចាស់', async () => {
        status = CEILING;
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        status = ACTIVE;
        box().value = KEY;
        await press('activationSubmitBtn');
        expect(activate.mock.calls.map((call) => call[0])).toEqual([KEY]);
        expect([isOpen(), box().value]).toEqual([false, '']);
    });

    it('ការផ្ទៀងផ្ទាត់រង់ចាំ តែគ្មានគណនី ➜ មិនសាកម្តងទៀត · ប្រអប់ទទេសុំ Key', async () => {
        firebaseState.auth = { currentUser: null } as any;
        status = CEILING;
        await run(() => license.ensureAppActivated());
        await run(() => license.retryPendingActivation());
        await run(() => license.submitActivationKey());
        expect([getStatus.mock.calls.length, h.init, h.toasts]).toEqual([1, 0, ['⚠️ សូមបញ្ចូល Activation Key!']]);
    });

    it('ឧបករណ៍គ្មាន Key · វគ្គប្តូរ ➜ ប្រអប់ទទេនៅតែសុំ Key', async () => {
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        await press('activationSubmitBtn');
        expect(h.toasts).toEqual(['⚠️ សូមបញ្ចូល Activation Key!']);
        status = CEILING;
        await run(() => license.ensureAppActivated());
        firebaseState.authGeneration++; h.toasts.length = 0; getStatus.mockClear();
        await press('activationSubmitBtn');
        expect([h.toasts, getStatus.mock.calls.length]).toEqual([['⚠️ សូមបញ្ចូល Activation Key!'], 0]);
    });
});

describe('⛔ A904 ៖ ផ្ទាំងដែលមនុស្សបើកពី ☰ «🔐 ចុះឈ្មោះឧបករណ៍» បិទដូចផ្ទាំងដទៃ', () => {
    const enroll = () => step(() => { viewState.seatEnrollmentOnly = true; openModalHelper('activationModal'); });
    const demand = () => step(() => { viewState.seatEnrollmentOnly = false; openModalHelper('activationModal'); });
    const escape = () => step(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    const backdrop = () => step(() => { byId('activationModal').dispatchEvent(new MouseEvent('click', { bubbles: true })); });

    it('⛔ App Android ៖ Back បិទផ្ទាំង មិនបង្រួម App · ផ្ទាំងដែល App ទាមទារ Key ➜ បង្រួមដូចដើម', () => {
        const minimize = vi.fn();
        enroll();
        step(() => handleNativeBack(minimize));
        expect([isOpen(), viewState.seatEnrollmentOnly, minimize.mock.calls.length]).toEqual([false, false, 0]);
        demand();
        step(() => handleNativeBack(minimize));
        expect([isOpen(), minimize.mock.calls.length]).toEqual([true, 1]);
    });

    it('⛔ Chrome លើ Android ៖ Back បិទផ្ទាំង មិនចេញពី App · ផ្ទាំងដែល App ទាមទារ Key ➜ ទុកឲ្យ browser', () => {
        agent = ANDROID;
        setupWebBack(scope);
        enroll();
        expect([webBack(), isOpen()]).toEqual(['handled', false]);
        expect(webBack()).toBe('left the app');
        demand();
        expect([webBack(), isOpen()]).toEqual(['left the app', true]);
    });

    it('⛔ Key ត្រូវបានទទួលខណៈផ្ទាំងបើក (លិខិតអញ្ជើញនៅសល់) ➜ ផ្ទាំងក្លាយជាផ្ទាំងដែលបិទបាន ហើយ Back បិទវា', () => {
        agent = ANDROID;
        setupWebBack(scope);
        demand();
        step(() => { viewState.seatEnrollmentOnly = true; });
        expect([webBack(), isOpen()]).toEqual(['handled', false]);
    });

    it('⛔ Escape បិទផ្ទាំង · ចុចផ្ទៃងងឹតមិនបិទ (សំណើដែលរៀបចំរួចមិនបាត់) · ផ្ទាំងដែល App ទាមទារ Key មិនបិទទាំង ២', () => {
        enroll();
        backdrop();
        expect(isOpen()).toBe(true);
        escape();
        expect([isOpen(), viewState.seatEnrollmentOnly]).toEqual([false, false]);
        demand();
        backdrop(); escape();
        expect(isOpen()).toBe(true);
    });
});

describe('⛔ A905 ៖ cursor និងការស្កេន', () => {
    it('⛔ Key ត្រូវដកហូតសិទ្ធិខណៈកំពុងស្កេន ➜ App ប្រាប់លេខដែលមិនបានបញ្ចូល · លេខមិនចូលប្រអប់ Key', async () => {
        h.listening = true; firebaseState.isDatabaseInitialized = true;
        status = { state: 'required', reason: 'revoked' };
        await run(license.runPeriodicLicenseCheck);
        expect(isOpen()).toBe(true);
        expect(document.activeElement).not.toBe(box());
        scan(CODE);
        expect([h.toasts, box().value]).toEqual([[`⚠️ Barcode (${CODE}) មិនបានបញ្ចូល — សូមបញ្ចប់ផ្ទាំងនេះសិន រួចស្កេនម្ដងទៀត។`], '']);
    });

    it('⛔ ការសាកដោយស្វ័យប្រវត្តិមិនទាញ cursor ចេញពីប្រអប់ដែលមនុស្សកំពុងវាយ', async () => {
        status = CEILING;
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        const invitation = byId('licenseInvitationCode') as HTMLInputElement;
        step(() => invitation.focus());
        await wait(license.ACTIVATION_RETRY_STEPS_MS[0]);
        expect([getStatus.mock.calls.length, document.activeElement]).toEqual([2, invitation]);
    });

    it('⛔ ឧបករណ៍ថ្មីលើកុំព្យូទ័រ ➜ cursor ចូលប្រអប់ Key ពេលគម្របផ្ទៀងផ្ទាត់វគ្គបាត់', async () => {
        cover(true);
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        expect(isOpen()).toBe(true);
        expect(document.activeElement).not.toBe(box());
        cover(false);
        expect(document.activeElement).toBe(box());
    });

    it('⛔ App ចាក់សោ ➜ cursor មិនចូលប្រអប់ Key ក្រោមអេក្រង់ PIN · ដោះសោ ➜ ចូល', async () => {
        step(() => { securityState.appIsLocked = true; });
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        expect(isOpen()).toBe(true);
        expect(document.activeElement).not.toBe(box());
        step(() => { securityState.appIsLocked = false; });
        expect(document.activeElement).toBe(box());
    });

    it('⛔ ទូរស័ព្ទ ➜ មិនលោត keyboard ពីលើផ្ទាំងដោយខ្លួនឯង', async () => {
        agent = ANDROID;
        await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
        expect(isOpen()).toBe(true);
        expect(document.activeElement).not.toBe(box());
    });

    it('⛔ iPad (ប្រាប់ថាជា Mac) ➜ មិនលោត keyboard ដែរ · Mac ពិត (គ្មានអេក្រង់ប៉ះ) ➜ cursor ចូលប្រអប់', async () => {
        const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
        for (const [points, takes] of [[5, false], [0, true]] as const) {
            agent = IPAD;
            Object.defineProperty(window.navigator, 'maxTouchPoints', { value: points, configurable: true });
            await run(() => license.proceedAfterLogin(user(), firebaseState.authGeneration));
            expect(isOpen()).toBe(true);
            expect(document.activeElement === box(), 'maxTouchPoints ' + points).toBe(takes);
            step(() => { (document.activeElement as HTMLElement).blur(); closeModal('activationModal'); });
        }
        delete (window.navigator as any).maxTouchPoints;
    });
});
