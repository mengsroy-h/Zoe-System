import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { firebaseState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { modalIsOpen, modalMeta, registerModalMeta, setModalDisplay, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { act as reactAct, createElement, Fragment } from 'react';
import { mount, step, unmount } from './native/react-harness';
import { AppLockScreen } from '../../../../ZoeW/src/app/components/AppLockScreen';
import { LoginModal } from '../../../../ZoeW/src/app/components/modals/LoginModal';
import { DocumentEffects } from '../../../../ZoeW/src/app/components/shell/DocumentEffects';
import { dismissModal } from '../../../../ZoeW/src/ui/modal-stack';
import { modalBackdropTarget } from '../../../../ZoeW/src/app/lifecycle/layers';
import { clearRememberedSession } from '../../../../ZoeW/src/features/login-session';
import { APP_LOCK_SESSION_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';

const cryptoCalls = vi.hoisted(() => ({ derive: vi.fn(), remember: vi.fn() }));
vi.mock('../../../../ZoeW/src/services/crypto', async original => ({ ...await original<any>(),
    deriveLookupSecretKey: cryptoCalls.derive, rememberLookupSecretKey: cryptoCalls.remember,
    forgetStoredLookupSecretKey: vi.fn(async () => true), verifyStoredPin: vi.fn(async (pin, hash) => hash === 'pin:' + pin)
}));
const loginCalls = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../../../ZoeW/src/features/session', async original => ({ ...await original<any>(), showLoginModalWithPrefill: () => { loginCalls.count++; setModalDisplay('loginModal', 'flex'); }
}));
vi.mock('../../../../ZoeW/src/features/login-session', async (original) => ({ ...(await original<any>()), clearRememberedSession: vi.fn() }));
import { APP_LOCK_SIGN_OUT_MS, askForgetAppLockPin, completeAppUnlock, forgetAppLockPin, hideAppLockScreen, noteAppLockAway, relockAppAfterAway, showAppLockScreen, verifyAppLockPin } from '../../../../ZoeW/src/features/app-lock';
import { noteAppLockExcuse } from '../../../../ZoeW/src/services/app-lock-state';

function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const turns = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
beforeEach(() => {
    appLocalStore.clear(); appSessionStore.clear();
    configureFixtureBackend('app-lock-ownership-fixture');
    appLocalStore.setItem('zoew_security_pin_hash', 'pin:482915');
    appLocalStore.setItem('zoew_app_lock_v1', '1');
    Object.assign(securityState, { appIsLocked: false, appLockVeiled: false, appLockAwayNoted: false, appLockBusy: false, appLockExcuseAt: 0, lookupSecretKey: null });
    Object.assign(viewState, { appLockOpen: false, appLockMessage: '' });
    firebaseState.authGeneration++; firebaseState.auth = { currentUser: { uid: 'shop-a' } } as any;
    firebaseState.fb = { signOut: vi.fn(async () => { firebaseState.auth.currentUser = null; }) } as any;
    setPartialBackendFixtureValue(firebaseState, "db", {});
    acceptFixtureSession();
    resetServerClock(); firebaseState.isDatabaseConnected = true;
    acceptServerClockOffset(0, { epochMs: Date.now(), wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
    firebaseState.sessionExpiryCheck = 'live';
    refTo('appLockPinInput')(document.createElement('input')); registerModalMeta('loginModal', {}); setModalDisplay('loginModal', 'none');
    cryptoCalls.derive.mockReset().mockResolvedValue({ type: 'secret' });
    cryptoCalls.remember.mockReset().mockResolvedValue(true); questions = 0;
    vi.stubGlobal('confirm', () => { throw new Error('browser question'); });
});
afterEach(() => { unmount(); refTo('appLockPinInput')(null); setModalDisplay('loginModal', 'none'); unregisterModalMeta('loginModal'); vi.unstubAllGlobals(); });

let questions = 0;
/** ដូចមនុស្សចុច ៖ «ភ្លេច PIN?» ➜ «លុប PIN ហើយចាកចេញ» · រាប់ថាសំណួរបើកប៉ុន្មានដង */
function pressForget() {
    askForgetAppLockPin();
    if (!viewState.appLockForgetAsked) return;
    questions++;
    forgetAppLockPin();
    expect(viewState.appLockForgetAsked).toBe(false);
}

it.each(['success', 'failure'])('F01៖ ភ្លេច PIN រក្សាស្រទាប់គ្រប រហូត logout %s', async outcome => {
    const pending = deferred<void>(); firebaseState.fb.signOut = vi.fn(() => pending.promise);
    showAppLockScreen(); pressForget(); await turns();
    expect(securityState.appIsLocked || modalIsOpen('loginModal')).toBe(true);
    expect(viewState.appLockOpen || modalIsOpen('loginModal')).toBe(true);
    if (outcome === 'success') { firebaseState.auth.currentUser = null; pending.resolve(); } else pending.reject(new Error('synthetic logout failure'));
    await turns();
    expect(modalIsOpen('loginModal')).toBe(outcome === 'success');
    expect(securityState.appIsLocked).toBe(outcome !== 'success');
    expect(securityState.appLockBusy).toBe(false);
});
it('F01៖ callback ចាស់មិនបិទសោថ្មី ក្រោយ auth ផ្លាស់', async () => {
    const pending = deferred<void>(); firebaseState.fb.signOut = vi.fn(() => pending.promise);
    showAppLockScreen(); pressForget();
    firebaseState.authGeneration++; firebaseState.auth = { currentUser: { uid: 'shop-b' } } as any;
    appLocalStore.setItem('zoew_security_pin_hash', 'pin:current'); showAppLockScreen();
    pending.resolve(); await turns(); expect(securityState.appIsLocked).toBe(true); expect(modalIsOpen('loginModal')).toBe(false);
});
it.each([
    { session: 'replacement', outcome: 'success' }, { session: 'replacement', outcome: 'failure' },
    { session: 'generation', outcome: 'success' }, { session: 'generation', outcome: 'failure' }
])('F01 integration៖ $session / old $outcome មិនទប់ logout ថ្មី ឬបិទសោរបស់វា', async ({ session, outcome }) => {
    const old = deferred<void>(), next = deferred<void>();
    const oldSignOut = vi.fn().mockImplementationOnce(() => old.promise).mockImplementation(() => next.promise); firebaseState.fb.signOut = oldSignOut;
    const nextAuth = session === 'replacement' ? { currentUser: { uid: 'shop-b' } as any } : firebaseState.auth;
    const nextSignOut = session === 'replacement' ? vi.fn(() => next.promise) : oldSignOut;
    try {
        showAppLockScreen(); pressForget(); await turns(); pressForget(); await turns();
        expect(oldSignOut).toHaveBeenCalledOnce(); expect(questions).toBe(1);
        firebaseState.authGeneration++;
        if (session === 'replacement') { firebaseState.auth = nextAuth as any; firebaseState.fb = { signOut: nextSignOut } as any; }
        appLocalStore.setItem('zoew_security_pin_hash', 'pin:replacement'); showAppLockScreen(); pressForget(); await turns();
        const expectedCalls = session === 'replacement' ? 1 : 2;
        expect(nextSignOut).toHaveBeenCalledTimes(expectedCalls); expect(nextSignOut).toHaveBeenLastCalledWith(nextAuth); expect(questions).toBe(2);
        expect(appLocalStore.getItem('zoew_security_pin_hash')).toBeNull(); expect(securityState.appLockBusy).toBe(true);
        if (outcome === 'success') old.resolve(); else old.reject(new Error('synthetic old-session signout failure'));
        await turns();
        expect(securityState.appIsLocked).toBe(true); expect(viewState.appLockOpen).toBe(true); expect(modalIsOpen('loginModal')).toBe(false);
        expect(securityState.appLockBusy).toBe(true); pressForget(); await turns(); expect(nextSignOut).toHaveBeenCalledTimes(expectedCalls);
        nextAuth.currentUser = null; next.resolve(); await turns();
        expect(modalIsOpen('loginModal')).toBe(true); expect(securityState.appIsLocked).toBe(false); expect(securityState.appLockBusy).toBe(false);
    } finally { old.resolve(); next.resolve(); await turns(); }
});
it('F01 integration control៖ same UID/user object ថ្មី នៅ epoch ដដែល មិនបង្កើត logout ស្ទួន', async () => {
    const pending = deferred<void>(), signOut = vi.fn(() => pending.promise); firebaseState.fb.signOut = signOut;
    try {
        showAppLockScreen(); pressForget(); await turns();
        setPartialBackendFixtureValue(firebaseState.auth, "currentUser", { uid: firebaseState.auth.currentUser.uid });
        pressForget(); await turns(); expect(signOut).toHaveBeenCalledOnce(); expect(questions).toBe(1);
        firebaseState.auth.currentUser = null; pending.resolve(); await turns(); expect(modalIsOpen('loginModal')).toBe(true);
    } finally { pending.resolve(); await turns(); }
});
it.each(['success', 'failure'])('F01 integration៖ same UID/user object ថ្មី នៅ epoch ដដែល បញ្ចប់ $0 រួចអាច retry ក្រោម veil', async outcome => {
    const pending = deferred<void>(), signOut = vi.fn(() => pending.promise); firebaseState.fb.signOut = signOut;
    try {
        showAppLockScreen(); pressForget(); await turns();
        setPartialBackendFixtureValue(firebaseState.auth, "currentUser", { uid: firebaseState.auth.currentUser.uid });
        pressForget(); await turns(); expect(signOut).toHaveBeenCalledOnce();
        if (outcome === 'success') pending.resolve(); else pending.reject(new Error('synthetic same-session signout failure'));
        await turns();
        expect(securityState.appLockBusy).toBe(false); expect(securityState.appIsLocked).toBe(true);
        expect(viewState.appLockOpen).toBe(true); expect(viewState.appLockMessage).not.toBe(''); expect(modalIsOpen('loginModal')).toBe(false);
        const retry = deferred<void>(); firebaseState.fb.signOut = vi.fn(() => retry.promise);
        try {
            pressForget(); await turns(); expect(firebaseState.fb.signOut).toHaveBeenCalledOnce(); expect(securityState.appLockBusy).toBe(true);
        } finally { retry.resolve(); await turns(); }
    } finally { pending.resolve(); await turns(); }
});
it('F01 integration control៖ signed-out null និង epoch ថ្មី អនុញ្ញាត safe login handoff', async () => {
    const pending = deferred<void>(); firebaseState.fb.signOut = vi.fn(() => pending.promise);
    try {
        showAppLockScreen(); pressForget(); await turns();
        firebaseState.authGeneration++; firebaseState.auth.currentUser = null; pending.resolve(); await turns();
        expect(modalIsOpen('loginModal')).toBe(true); expect(securityState.appIsLocked).toBe(false); expect(securityState.appLockBusy).toBe(false);
    } finally { pending.resolve(); await turns(); }
});
it.each(['uid', 'generation'])('F01 integration control៖ active session %s ថ្មី មិនទទួលសារបរាជ័យរបស់ logout ចាស់', async change => {
    const pending = deferred<void>(); firebaseState.fb.signOut = vi.fn(() => pending.promise);
    try {
        showAppLockScreen(); pressForget(); await turns();
        if (change === 'uid') setPartialBackendFixtureValue(firebaseState.auth, "currentUser", { uid: 'replacement-account' }); else firebaseState.authGeneration++;
        showAppLockScreen(true); expect(viewState.appLockMessage).toBe('');
        pending.reject(new Error('synthetic old-session logout failure')); await turns();
        expect(viewState.appLockMessage).toBe(''); expect(securityState.appIsLocked).toBe(true);
        expect(securityState.appLockBusy).toBe(false); expect(modalIsOpen('loginModal')).toBe(false);
    } finally { pending.resolve(); await turns(); }
});
it.each(['correct', 'wrong'])('F08 control៖ PIN %s គោរពសោ', async kind => {
    showAppLockScreen(); setFieldValue('appLockPinInput', kind === 'correct' ? '482915' : '000000');
    expect(await verifyAppLockPin()).toBe(kind === 'correct'); expect(securityState.appIsLocked).toBe(kind !== 'correct');
});
it.each(['derive', 'remember'])('F08៖ ចាកចេញពេល %s រង់ចាំ មិនអាចដោះសោពីសំណើចាស់', async stage => {
    const pending = deferred<any>(); cryptoCalls[stage].mockReturnValueOnce(pending.promise);
    showAppLockScreen(); setFieldValue('appLockPinInput', '482915'); const work = verifyAppLockPin();
    await vi.waitFor(() => expect(cryptoCalls[stage]).toHaveBeenCalled()); noteAppLockAway();
    pending.resolve(stage === 'derive' ? { type: 'secret' } : true); await work; relockAppAfterAway();
    expect(securityState.appIsLocked).toBe(true); expect(appSessionStore.getItem(APP_LOCK_SESSION_KEY)).toBeNull(); expect(securityState.lookupSecretKey).toBeNull();
});
it('F08 control៖ intentional exit exemption អនុញ្ញាត unlock ដដែល', async () => {
    const pending = deferred<any>(); cryptoCalls.derive.mockReturnValueOnce(pending.promise);
    showAppLockScreen(); setFieldValue('appLockPinInput', '482915'); const work = verifyAppLockPin();
    await vi.waitFor(() => expect(cryptoCalls.derive).toHaveBeenCalled()); noteAppLockExcuse(); noteAppLockAway();
    pending.resolve({ type: 'secret' }); expect(await work).toBe(true); relockAppAfterAway(); expect(securityState.appIsLocked).toBe(false);
});

it('F08 integration៖ App មិនដោះសោពេលគ្មាន saved PIN', async () => {
    showAppLockScreen(); appLocalStore.removeItem('zoew_security_pin_hash');
    appLocalStore.setItem('zoew_pin_fail_count', '3');
    expect(await completeAppUnlock('482915')).toBe(false);
    expect(cryptoCalls.derive).not.toHaveBeenCalled(); expect(cryptoCalls.remember).not.toHaveBeenCalled();
    expect(securityState.appIsLocked).toBe(true); expect(appSessionStore.getItem(APP_LOCK_SESSION_KEY)).toBeNull();
    expect(appLocalStore.getItem('zoew_pin_fail_count')).toBe('3');
});
it.each(['derive', 'remember'])('F08 integration៖ PIN ប្ដូរពេល %s រង់ចាំ រក្សាសោ និងចំនួនខុស', async stage => {
    const pending = deferred<any>(); cryptoCalls[stage].mockReturnValueOnce(pending.promise);
    appLocalStore.setItem('zoew_pin_fail_count', '3');
    showAppLockScreen(); setFieldValue('appLockPinInput', '482915'); const work = verifyAppLockPin();
    await vi.waitFor(() => expect(cryptoCalls[stage]).toHaveBeenCalled());
    appLocalStore.setItem('zoew_security_pin_hash', 'pin:replacement');
    pending.resolve(stage === 'derive' ? { type: 'secret' } : true);
    expect(await work).toBe(false); expect(securityState.appIsLocked).toBe(true);
    expect(appSessionStore.getItem(APP_LOCK_SESSION_KEY)).toBeNull(); expect(appLocalStore.getItem('zoew_pin_fail_count')).toBe('3');
});
it('F08 integration៖ ចាកចេញនៅ microtask ក្រោយ shared key completion មិនបិទសោ ឬលុបចំនួនខុស', async () => {
    cryptoCalls.remember.mockImplementationOnce(() => {
        const done = Promise.resolve(true);
        void done.then(() => queueMicrotask(() => noteAppLockAway()));
        return done;
    });
    appLocalStore.setItem('zoew_pin_fail_count', '3');
    showAppLockScreen(); setFieldValue('appLockPinInput', '482915');
    expect(await verifyAppLockPin()).toBe(false); expect(securityState.appIsLocked).toBe(true);
    expect(securityState.lookupSecretKey).toBeNull(); expect(appSessionStore.getItem(APP_LOCK_SESSION_KEY)).toBeNull();
    expect(appLocalStore.getItem('zoew_pin_fail_count')).toBe('3');
});

it.each(['success','failure'])('F01៖ ភ្លេច PIN → ចាកចេញ → logout %s → ត្រឡប់ នៅមានផ្លូវចេញដោយសុវត្ថិភាព',async outcome=>{
    const pending=deferred<void>();firebaseState.fb.signOut=vi.fn(()=>pending.promise);
    mount(createElement(Fragment,null,createElement(DocumentEffects),createElement(AppLockScreen),createElement(LoginModal),createElement('div',{id:'privateBusiness'},'synthetic cached customer')));
    step(()=>showAppLockScreen());
    const forgotten=document.querySelector('.app-lock-forgot') as HTMLButtonElement;
    const pressYes=()=>step(()=>(document.getElementById('appLockForgetYesBtn') as HTMLButtonElement).click());
    step(()=>forgotten.click());pressYes();step(()=>noteAppLockAway());
    expect(appLocalStore.getItem('zoew_security_pin_hash')).toBeNull();expect(document.body.classList.contains('app-locked')).toBe(true);
    await reactAct(async()=>{
        if(outcome==='success'){firebaseState.auth.currentUser=null;pending.resolve();}else pending.reject(new Error('synthetic retained local session'));
        await turns();
    });step(()=>relockAppAfterAway());
    if(outcome==='failure'){
        expect(document.getElementById('privateBusiness')?.textContent).toBe('synthetic cached customer');
        expect(document.body.classList.contains('app-locked')).toBe(true);expect(document.querySelector('#appLockScreen.is-open')).not.toBeNull();
        expect(securityState.appLockBusy).toBe(false);expect(forgotten.disabled).toBe(false);
        firebaseState.fb.signOut=vi.fn(async()=>{firebaseState.auth.currentUser=null;});step(()=>(document.querySelector('.app-lock-forgot') as HTMLButtonElement).click());await reactAct(async()=>{pressYes();await turns();});
    }
    expect(modalIsOpen('loginModal')).toBe(true);expect(modalMeta('loginModal')?.noDismiss).toBe(true);
    const backdrop=modalBackdropTarget(document.getElementById('loginModal'));step(()=>dismissModal(backdrop));expect(modalIsOpen('loginModal')).toBe(true);step(()=>dismissModal('loginModal'));expect(modalIsOpen('loginModal')).toBe(true);
    expect(securityState.appIsLocked).toBe(false);expect(securityState.appLockBusy).toBe(false);
});

/** A935 ៖ សំណួរ «ភ្លេច PIN?» ជាផ្នែកនៃកាតចាក់សោ (ផ្ទាំងផ្សេងលាក់ពេល App ចាក់សោ) */
it('A935៖ «ភ្លេច PIN?» ➜ សួរសិន · «ត្រឡប់ក្រោយ» ➜ ប្រអប់ PIN វិញ · គ្មានអ្វីប្តូរ', () => {
    mount(createElement(Fragment,null,createElement(DocumentEffects),createElement(AppLockScreen)));
    step(()=>showAppLockScreen());
    const card=()=>document.querySelector('[data-forgot-pin]');
    const pinCard=()=>document.getElementById('appLockPinInput')!.closest('.app-lock-card')!;
    const signOut=firebaseState.fb.signOut;
    expect(card()).toBeNull();
    step(()=>(document.querySelector('.app-lock-forgot') as HTMLButtonElement).click());
    expect(card()!.textContent).toContain('ចាកចេញ');expect(pinCard().classList.contains('hidden')).toBe(true);
    expect(document.activeElement?.id).toBe('appLockForgetBackBtn');
    expect(appLocalStore.getItem('zoew_security_pin_hash')).toBe('pin:482915');expect(signOut).not.toHaveBeenCalled();
    step(()=>document.getElementById('appLockForgetBackBtn')!.click());
    expect(card()).toBeNull();expect(pinCard().classList.contains('hidden')).toBe(false);expect(document.activeElement?.id).toBe('appLockPinInput');
    expect(appLocalStore.getItem('zoew_security_pin_hash')).toBe('pin:482915');expect(signOut).not.toHaveBeenCalled();expect(securityState.appIsLocked).toBe(true);
});
it.each([['App ចាក់សោម្តងទៀត',()=>showAppLockScreen()],['សោបើក',()=>hideAppLockScreen()]] as [string,()=>void][])('A935៖ សំណួរមិននៅសល់ពេល %s', (_name,change) => {
    showAppLockScreen(); askForgetAppLockPin(); expect(viewState.appLockForgetAsked).toBe(true);
    change(); expect(viewState.appLockForgetAsked).toBe(false);
});
it('A935៖ «លុប PIN ហើយចាកចេញ» ២ ដងជាប់គ្នា ➜ ចាកចេញតែម្តង · សំណួរមិនលេចពេលកំពុងចាកចេញ', async () => {
    const signOut=vi.fn(()=>new Promise<void>(()=>{}));firebaseState.fb.signOut=signOut;
    showAppLockScreen(); askForgetAppLockPin(); forgetAppLockPin(); forgetAppLockPin(); await turns();
    expect(signOut).toHaveBeenCalledTimes(1); expect(securityState.appLockBusy).toBe(true);
    askForgetAppLockPin(); expect(viewState.appLockForgetAsked).toBe(false);
});
it('A935៖ កាត «កំពុងផ្ទៀងផ្ទាត់វគ្គ» នៅលើគេ ➜ សំណួរលាក់ រួចត្រឡប់មកវិញ', () => {
    mount(createElement(Fragment,null,createElement(DocumentEffects),createElement(AppLockScreen)));
    step(()=>{showAppLockScreen();askForgetAppLockPin();});expect(document.querySelector('[data-forgot-pin]')).not.toBeNull();
    step(()=>{firebaseState.sessionExpiryCheck='verifying' as never;});
    expect(document.querySelector('[data-session-verification]')).not.toBeNull();expect(document.querySelector('[data-forgot-pin]')).toBeNull();
    step(()=>{firebaseState.sessionExpiryCheck='live';});
    expect(document.querySelector('[data-forgot-pin]')).not.toBeNull();
});

it('Forgot PIN ៖ a sign-out that never settles ends within APP_LOCK_SIGN_OUT_MS ➜ not busy, a message, and Forgot can be pressed again', async () => {
    vi.useFakeTimers();
    try {
        appLocalStore.clear(); appSessionStore.clear();
        appLocalStore.setItem('zoew_security_pin_hash', 'pin:111111');
        refTo('appLockPinInput')(document.createElement('input'));
        firebaseState.authGeneration++; firebaseState.auth = { currentUser: { uid: 'hang-user' } } as any;
        const signOut = vi.fn(() => new Promise<void>(() => {}));
        firebaseState.fb = { signOut } as any;
        showAppLockScreen();
        pressForget();
        for (let i = 0; i < 50; i++) await Promise.resolve();
        expect(securityState.appLockBusy).toBe(true);
        await vi.advanceTimersByTimeAsync(APP_LOCK_SIGN_OUT_MS + 10);
        expect(securityState.appLockBusy).toBe(false);
        expect(viewState.appLockMessage).toContain('មិនទាន់អាចបញ្ជាក់ថាបានចាកចេញ');
        expect(appLocalStore.getItem('zoew_security_pin_hash')).toBeNull();
        pressForget();
        for (let i = 0; i < 50; i++) await Promise.resolve();
        expect(questions).toBe(2);
        expect(signOut).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

const SIGNED_OUT_TOAST = '⚠️ បានលុប PIN និងចាកចេញពីប្រព័ន្ធ — សូមចូលប្រព័ន្ធម្ដងទៀត';
const UNCONFIRMED_TOAST = '⚠️ បានលុប PIN ក្នុងឧបករណ៍ ប៉ុន្តែមិនអាចបញ្ជាក់ថាបានចាកចេញពីឧបករណ៍នេះទេ — សូម Refresh ហើយសាកចាកចេញម្តងទៀត';
const toastCount = (msg: string) => uiState.toasts.filter(t => t.msg === msg).length;
async function forgetPastCeiling(signOut: () => Promise<void>) {
    firebaseState.fb = { signOut: vi.fn(signOut) } as any;
    showAppLockScreen(); pressForget(); await turns();
    expect(securityState.appLockBusy).toBe(true);
    await vi.advanceTimersByTimeAsync(APP_LOCK_SIGN_OUT_MS + 10);
}

it.each(['auth-event', 'same-generation'])('Forgot PIN ៖ a sign-out that succeeds after APP_LOCK_SIGN_OUT_MS (%s) ends at the login dialog exactly once, no stale message', async mode => {
    vi.useFakeTimers();
    try {
        uiState.toasts = []; loginCalls.count = 0;
        const pending = deferred<void>();
        await forgetPastCeiling(() => pending.promise);
        expect(viewState.appLockMessage).toContain('មិនទាន់អាចបញ្ជាក់ថាបានចាកចេញ');
        expect(securityState.appLockBusy).toBe(false); expect(loginCalls.count).toBe(0);
        if (mode === 'auth-event') firebaseState.authGeneration++;
        firebaseState.auth.currentUser = null; pending.resolve(); await turns();
        expect(modalIsOpen('loginModal')).toBe(true); expect(loginCalls.count).toBe(1);
        expect(securityState.appIsLocked).toBe(false); expect(viewState.appLockOpen).toBe(false);
        expect(viewState.appLockMessage).toBe(''); expect(securityState.appLockBusy).toBe(false);
        expect(toastCount(SIGNED_OUT_TOAST)).toBe(1); expect(toastCount(UNCONFIRMED_TOAST)).toBe(0);
        await vi.advanceTimersByTimeAsync(APP_LOCK_SIGN_OUT_MS * 2); await turns();
        expect(loginCalls.count).toBe(1); expect(securityState.appIsLocked).toBe(false); expect(viewState.appLockMessage).toBe('');
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
it('Forgot PIN control ៖ a late success of an older attempt after Forgot was pressed again leaves the new attempt in charge', async () => {
    vi.useFakeTimers();
    try {
        uiState.toasts = []; loginCalls.count = 0;
        const first = deferred<void>(), second = deferred<void>();
        await forgetPastCeiling(() => first.promise);
        firebaseState.fb.signOut = vi.fn(() => second.promise);
        pressForget(); await turns();
        expect(questions).toBe(2); expect(securityState.appLockBusy).toBe(true);
        firebaseState.auth.currentUser = null; first.resolve(); await turns();
        expect(loginCalls.count).toBe(0); expect(securityState.appIsLocked).toBe(true); expect(securityState.appLockBusy).toBe(true);
        second.resolve(); await turns();
        expect(loginCalls.count).toBe(1); expect(securityState.appIsLocked).toBe(false); expect(toastCount(SIGNED_OUT_TOAST)).toBe(1);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
it.each(['auth-replaced', 'other-user'])('Forgot PIN control ៖ a late success after a session change (%s) does nothing', async change => {
    vi.useFakeTimers();
    try {
        uiState.toasts = []; loginCalls.count = 0;
        const pending = deferred<void>();
        await forgetPastCeiling(() => pending.promise);
        const message = viewState.appLockMessage;
        firebaseState.authGeneration++;
        if (change === 'auth-replaced') { firebaseState.auth = { currentUser: null } as any; firebaseState.fb = { signOut: vi.fn(async () => {}) } as any; }
        else setPartialBackendFixtureValue(firebaseState.auth, "currentUser", { uid: 'shop-b' });
        pending.resolve(); await turns();
        expect(loginCalls.count).toBe(0); expect(modalIsOpen('loginModal')).toBe(false);
        expect(securityState.appIsLocked).toBe(true); expect(viewState.appLockMessage).toBe(message);
        expect(toastCount(SIGNED_OUT_TOAST)).toBe(0);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
it('Forgot PIN control ៖ a late failure after APP_LOCK_SIGN_OUT_MS keeps the screen as it is and Forgot still works', async () => {
    vi.useFakeTimers();
    try {
        uiState.toasts = []; loginCalls.count = 0;
        const pending = deferred<void>();
        await forgetPastCeiling(() => pending.promise);
        const message = viewState.appLockMessage;
        pending.reject(new Error('synthetic late sign-out failure')); await turns();
        expect(viewState.appLockMessage).toBe(message); expect(securityState.appLockBusy).toBe(false);
        expect(securityState.appIsLocked).toBe(true); expect(viewState.appLockOpen).toBe(true);
        expect(loginCalls.count).toBe(0); expect(uiState.toasts.length).toBe(0);
        firebaseState.fb.signOut = vi.fn(async () => { firebaseState.auth.currentUser = null; });
        pressForget(); await turns();
        expect(questions).toBe(2); expect(loginCalls.count).toBe(1); expect(securityState.appIsLocked).toBe(false);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
it('Forgot PIN control ៖ signed out already at the ceiling ➜ one login dialog, the late answer adds nothing', async () => {
    vi.useFakeTimers();
    try {
        uiState.toasts = []; loginCalls.count = 0;
        const pending = deferred<void>();
        firebaseState.fb = { signOut: vi.fn(() => { firebaseState.auth.currentUser = null; return pending.promise; }) } as any;
        showAppLockScreen(); pressForget(); await turns();
        await vi.advanceTimersByTimeAsync(APP_LOCK_SIGN_OUT_MS + 10);
        expect(loginCalls.count).toBe(1); expect(securityState.appIsLocked).toBe(false); expect(toastCount(UNCONFIRMED_TOAST)).toBe(1);
        pending.resolve(); await turns();
        expect(loginCalls.count).toBe(1); expect(toastCount(SIGNED_OUT_TOAST)).toBe(0); expect(toastCount(UNCONFIRMED_TOAST)).toBe(1);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
it.each(['same-user', 'other-user'])('Forgot PIN ៖ a session change (%s) while the sign-out hangs leaves the same lock screen not busy, with a message, at APP_LOCK_SIGN_OUT_MS', async change => {
    vi.useFakeTimers();
    try {
        uiState.toasts = []; loginCalls.count = 0;
        const pending = deferred<void>();
        firebaseState.fb = { signOut: vi.fn(() => pending.promise) } as any;
        showAppLockScreen(); pressForget(); await turns();
        expect(securityState.appLockBusy).toBe(true);
        firebaseState.authGeneration++;
        setPartialBackendFixtureValue(firebaseState.auth, "currentUser", { uid: change === 'same-user' ? 'shop-a' : 'shop-b' });
        await vi.advanceTimersByTimeAsync(APP_LOCK_SIGN_OUT_MS + 10);
        expect(securityState.appLockBusy).toBe(false);
        expect(viewState.appLockMessage).toContain('មិនទាន់អាចបញ្ជាក់ថាបានចាកចេញ');
        expect(securityState.appIsLocked).toBe(true); expect(loginCalls.count).toBe(0); expect(modalIsOpen('loginModal')).toBe(false);
        firebaseState.auth.currentUser = null; pending.resolve(); await turns();
        expect(loginCalls.count).toBe(0); expect(toastCount(SIGNED_OUT_TOAST)).toBe(0);
        firebaseState.fb.signOut = vi.fn(async () => { firebaseState.auth.currentUser = null; });
        setPartialBackendFixtureValue(firebaseState.auth, "currentUser", { uid: 'shop-a' });
        pressForget(); await turns();
        expect(questions).toBe(2); expect(loginCalls.count).toBe(1); expect(securityState.appIsLocked).toBe(false);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});
it('Forgot PIN ៖ គ្មានគណនីចូល ហើយ browser មិនឲ្យលុប PIN ➜ PIN និងការចងចាំគណនីនៅដដែល ដូចសារប្រាប់', () => {
    firebaseState.auth = { currentUser: null } as any;
    vi.mocked(clearRememberedSession).mockClear();
    const remove = vi.spyOn(appLocalStore, 'removeItem').mockImplementation(() => { throw new Error('storage refused'); });
    try {
        uiState.toasts = [];
        const generation = firebaseState.authGeneration;
        pressForget();
        expect(uiState.toasts.map((t: any) => String(t.msg))).toEqual([expect.stringMatching(/PIN និងស្ថានភាពចូលប្រព័ន្ធនៅដដែល/)]);
        expect([vi.mocked(clearRememberedSession).mock.calls.length, firebaseState.authGeneration - generation, appLocalStore.getItem('zoew_security_pin_hash')]).toEqual([0, 0, 'pin:482915']);
    } finally { remove.mockRestore(); }
});
