import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lab = vi.hoisted(() => ({
    verify: null as null | Promise<boolean>,
    key: null as null | Promise<any>,
    hash: null as null | Promise<string>,
    remember: null as null | Promise<boolean>,
    biometric: false
}));
vi.mock('../../../../ZoeW/src/services/crypto', async (original) => ({
    ...(await original<any>()),
    verifyStoredPin: vi.fn(() => lab.verify || Promise.resolve(true)),
    deriveLookupSecretKey: vi.fn(() => lab.key || Promise.resolve({ type: 'secret', owner: 'PIN' })),
    hashPin: vi.fn(() => lab.hash || Promise.resolve('pbkdf2:new-pin')),
    rememberLookupSecretKey: vi.fn(() => lab.remember || Promise.resolve(true))
}));
vi.mock('../../../../ZoeW/src/features/zto-status', async (original) => ({
    ...(await original<any>()), scheduleZtoStatusSweep: vi.fn()
}));
vi.mock('../../../../ZoeW/src/features/zto-palm-session', async (original) => ({ ...(await original<any>()), refreshZtoPalmSession: vi.fn() }));
vi.mock('../../../../ZoeW/src/features/biometric-state', async (original) => ({ ...(await original<any>()), isBiometricEnabled: () => lab.biometric, refreshBiometricUi: vi.fn(), clearBiometricRecord: vi.fn() }));
vi.mock('../../../../ZoeW/src/ui/toast', async (original) => ({
    ...(await original<any>()), showToast: vi.fn()
}));

/** អ្នកប្រើ mock ត្រូវបើកមុនគេ ៖ ក្នុងវង់ជុំ import ឯកសារដែលបើកខណៈ `original()` កំពុងផ្ទុក នឹងចាប់ function ដើម មិនមែន mock ទេ។ */
import '../../../../ZoeW/src/features/pin';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { modalIsOpen, registerModalMeta, setModalDisplay, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { firebaseState, securityState } from '../../../../ZoeW/src/core/state';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { APP_LOCK_SESSION_KEY, BIOMETRIC_STORAGE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { cancelPinEntryFlow, cancelPinSetupFlow } from '../../../../ZoeW/src/features/config';
import { runBiometricUnlock, wrapPinWithRawKey } from '../../../../ZoeW/src/features/biometric';
import { forgetAppLockPin, showAppLockScreen, verifyAppLockPin } from '../../../../ZoeW/src/features/app-lock';
import { completePinUnlock, requestPinBeforeConfig, saveNewSecurityPin, verifySecurityPin } from '../../../../ZoeW/src/features/pin';
import { deriveLookupSecretKey, rememberLookupSecretKey, verifyStoredPin } from '../../../../ZoeW/src/services/crypto';
import { scheduleZtoStatusSweep } from '../../../../ZoeW/src/features/zto-status';
import { refreshZtoPalmSession } from '../../../../ZoeW/src/features/zto-palm-session';

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
};
const turn = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
const modalIds = ['pinModal', 'pinSetupModal', 'configModal'];

beforeEach(() => {
    vi.clearAllMocks();
    appLocalStore.clear();
    appSessionStore.clear();
    appLocalStore.setItem('zoew_security_pin_hash', 'pbkdf2:original-pin');
    securityState.isVerifyingPin = false;
    securityState.lookupSecretKey = null;
    securityState.pinTargetAction = null;
    securityState.appLockBusy = false;
    securityState.appIsLocked = false;
    firebaseState.auth = null;
    lab.verify = null; lab.key = null; lab.hash = null; lab.remember = null; lab.biometric = false;
    for (const id of modalIds) { registerModalMeta(id, {}); setModalDisplay(id, 'none'); }
    refTo('securityPinInput')(document.createElement('input'));
    refTo('newSecurityPinInput')(document.createElement('input'));
    refTo('confirmSecurityPinInput')(document.createElement('input'));
    refTo('appLockPinInput')(document.createElement('input'));
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('confirm', () => true);
});
afterEach(() => {
    for (const id of modalIds) { setModalDisplay(id, 'none'); unregisterModalMeta(id); }
    refTo('securityPinInput')(null); refTo('newSecurityPinInput')(null); refTo('confirmSecurityPinInput')(null);
    refTo('appLockPinInput')(null);
    vi.unstubAllGlobals();
});

describe('ការផ្ទៀងផ្ទាត់ PIN ចងនឹងសំណើដែលអ្នកប្រើមិនទាន់បោះបង់', () => {
    it('សំណើនៅបើក និង PIN ត្រឹមត្រូវ ដំណើរការគោលដៅមួយដង', async () => {
        const action = vi.fn();
        requestPinBeforeConfig(action, 'locker');
        setFieldValue('securityPinInput', '482915');
        await verifySecurityPin();
        expect(action).toHaveBeenCalledExactlyOnceWith('482915');
        expect(modalIsOpen('pinModal')).toBe(false);
    });

    it('បោះបង់ពេលកំពុងផ្ទៀងផ្ទាត់ មិនបើក Config ឡើងវិញ', async () => {
        const gate = deferred<boolean>(); lab.verify = gate.promise;
        const action = vi.fn();
        requestPinBeforeConfig(action, 'locker');
        setFieldValue('securityPinInput', '482915');
        const pending = verifySecurityPin(); await turn();
        cancelPinEntryFlow();
        gate.resolve(true); await pending;
        expect(action).not.toHaveBeenCalled();
        expect(modalIsOpen('configModal')).toBe(false);
        expect(deriveLookupSecretKey).not.toHaveBeenCalled();
    });

    it('បោះបង់ និងសុំគោលដៅដដែលថ្មី មិនប្រើលទ្ធផលចាស់', async () => {
        const gate = deferred<boolean>(); lab.verify = gate.promise;
        const action = vi.fn();
        requestPinBeforeConfig(action, 'locker');
        setFieldValue('securityPinInput', '482915');
        const pending = verifySecurityPin(); await turn();
        cancelPinEntryFlow(); requestPinBeforeConfig(action, 'locker');
        gate.resolve(true); await pending;
        expect(action).not.toHaveBeenCalled();
        expect(modalIsOpen('pinModal')).toBe(true);
    });

    it('បោះបង់ពេលដេរីវេសោ មិនដំណើរការគោលដៅ ឬដាក់សោចូលសតិ', async () => {
        const gate = deferred<any>(); lab.key = gate.promise;
        const action = vi.fn();
        requestPinBeforeConfig(action, 'locker');
        setFieldValue('securityPinInput', '482915');
        const pending = verifySecurityPin(); await turn();
        expect(deriveLookupSecretKey).toHaveBeenCalledOnce();
        cancelPinEntryFlow();
        gate.resolve({ type: 'secret', owner: 'cancelled' }); await pending;
        expect(action).not.toHaveBeenCalled();
        expect(securityState.lookupSecretKey).toBeNull();
        expect(modalIsOpen('configModal')).toBe(false);
    });

    it('PIN ដែលប្តូរពេលកំពុងផ្ទៀងផ្ទាត់ មិនទទួលលទ្ធផល PIN ចាស់', async () => {
        const gate = deferred<boolean>(); lab.verify = gate.promise;
        const action = vi.fn();
        requestPinBeforeConfig(action, 'locker');
        setFieldValue('securityPinInput', '482915');
        const pending = verifySecurityPin(); await turn();
        appLocalStore.setItem('zoew_security_pin_hash', 'pbkdf2:other-pin');
        gate.resolve(true); await pending;
        expect(action).not.toHaveBeenCalled();
        expect(modalIsOpen('pinModal')).toBe(true);
    });

    it('បោះបង់កំណត់ PIN មុន hash ចប់ មិនរក្សាទុក PIN ឬបើក Config', async () => {
        appLocalStore.removeItem('zoew_security_pin_hash');
        const gate = deferred<string>(); lab.hash = gate.promise;
        const action = vi.fn();
        requestPinBeforeConfig(action, 'locker');
        setFieldValue('newSecurityPinInput', '482915');
        setFieldValue('confirmSecurityPinInput', '482915');
        const pending = saveNewSecurityPin(); await turn();
        cancelPinSetupFlow();
        gate.resolve('pbkdf2:cancelled-pin'); await pending;
        expect(appLocalStore.getItem('zoew_security_pin_hash')).toBeNull();
        expect(action).not.toHaveBeenCalled();
        expect(modalIsOpen('configModal')).toBe(false);
    });

    it('បោះបង់ពេលកំពុងស្កេនជីវមាត្រ មិនបើក Config ក្រោយការស្កេនចប់', async () => {
        const key = new Uint8Array(32).fill(7);
        const wrapped = await wrapPinWithRawKey('482915', key);
        appLocalStore.setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify({ mode: 'prf', credentialId: 'AQID', wrapped }));
        const gate = deferred<any>();
        const get = vi.fn(() => gate.promise);
        Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get } });
        const action = vi.fn();
        requestPinBeforeConfig(action, 'locker');
        lab.biometric = true;
        const pending = runBiometricUnlock(); await turn();
        expect(get).toHaveBeenCalledOnce();
        cancelPinEntryFlow();
        gate.resolve({ getClientExtensionResults: () => ({ prf: { results: { first: key.buffer } } }) });
        expect(await pending).toBe(false);
        expect(action).not.toHaveBeenCalled();
        expect(modalIsOpen('configModal')).toBe(false);
        expect(deriveLookupSecretKey).not.toHaveBeenCalled();
    });

    it('PIN ត្រឹមត្រូវក្នុងប្រអប់សោបច្ចុប្បន្ន ដោះសោ App បាន', async () => {
        showAppLockScreen();
        setFieldValue('appLockPinInput', '482915');
        expect(await verifyAppLockPin()).toBe(true);
        expect(appSessionStore.getItem(APP_LOCK_SESSION_KEY)).toBe('1');
        expect(securityState.appIsLocked).toBe(false);
    });

    it.each(['ប្រអប់ PIN', 'អេក្រង់ចាក់សោ App'])('ខុស ៥ ដង ➜ ជាប់សោ ១ នាទី ៖ PIN ត្រឹមត្រូវក៏មិនទទួល រហូតដល់ផុតពេល (%s)', async door => {
        const lock = door !== 'ប្រអប់ PIN', action = vi.fn();
        const submit = async () => {
            setFieldValue(lock ? 'appLockPinInput' : 'securityPinInput', '482915');
            await (lock ? verifyAppLockPin() : verifySecurityPin());
        };
        const state = () => ({ opened: lock ? !securityState.appIsLocked : action.mock.calls.length > 0, compared: vi.mocked(verifyStoredPin).mock.calls.length });
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            if (lock) showAppLockScreen(); else requestPinBeforeConfig(action, 'config');
            lab.verify = Promise.resolve(false);
            const told: string[] = [];
            for (let i = 0; i < 5; i++) { await submit(); told.push(viewState.appLockMessage); }
            expect(state(), 'លក្ខខណ្ឌមុន').toEqual({ opened: false, compared: 5 });
            if (lock) expect(told, 'អេក្រង់ចាក់សោប្រាប់ចំនួនដងដែលនៅសល់ពិត').toEqual([/សល់ 4 ដង/, /សល់ 3 ដង/, /សល់ 2 ដង/, /សល់ 1 ដង/, /រង់ចាំ ១ នាទី/].map((text) => expect.stringMatching(text)));
            lab.verify = Promise.resolve(true);
            vi.setSystemTime(Date.now() + 59000);
            await submit();
            expect(state(), 'ក្នុងអំឡុងជាប់សោ PIN មិនត្រូវបានប្រៀបធៀបសូម្បីម្តង').toEqual({ opened: false, compared: 5 });
            vi.setSystemTime(Date.now() + 2000);
            await submit();
            expect(state(), 'ផុត ១ នាទី ➜ ប្រើបានវិញ').toEqual({ opened: true, compared: 6 });
        } finally {
            vi.useRealTimers();
        }
    });

    it('F08 integration៖ key, counters, sweep, Palm និងគោលដៅ មានលំដាប់ដដែល', async () => {
        const effects: string[] = [];
        vi.mocked(deriveLookupSecretKey).mockImplementationOnce(async () => { effects.push('derive'); return { type: 'secret' } as CryptoKey; });
        vi.mocked(rememberLookupSecretKey).mockImplementationOnce(async () => { effects.push('remember'); return true; });
        vi.mocked(scheduleZtoStatusSweep).mockImplementationOnce(() => { effects.push('sweep'); });
        vi.mocked(refreshZtoPalmSession).mockImplementationOnce(async () => { effects.push('palm'); return 'skipped'; });
        const action = vi.fn(() => {
            effects.push('target'); expect(modalIsOpen('pinModal')).toBe(false);
            expect(appLocalStore.getItem('zoew_pin_fail_count')).toBeNull(); expect(appLocalStore.getItem('zoew_pin_lockout_until')).toBeNull();
        });
        appLocalStore.setItem('zoew_pin_fail_count', '3'); appLocalStore.setItem('zoew_pin_lockout_until', '1');
        requestPinBeforeConfig(action, 'config'); setFieldValue('securityPinInput', '482915'); await verifySecurityPin();
        expect(effects).toEqual(['derive', 'remember', 'sweep', 'palm', 'target']); expect(action).toHaveBeenCalledExactlyOnceWith('482915');
    });

    it('F08 integration៖ generic PIN completion រក្សាកិច្ចសន្យា saved PIN null', async () => {
        appLocalStore.removeItem('zoew_security_pin_hash'); const action = vi.fn();
        securityState.pinTargetAction = action; setModalDisplay('pinModal', 'flex');
        expect(await completePinUnlock('482915')).toBe(true); expect(action).toHaveBeenCalledExactlyOnceWith('482915');
        expect(appLocalStore.getItem('zoew_security_pin_hash')).toBeNull(); expect(modalIsOpen('pinModal')).toBe(false);
    });

    it.each(['derive', 'remember'])('F08 integration៖ PIN ប្ដូរពេល %s រង់ចាំ មិនដំណើរការគោលដៅ ឬលុបចំនួនខុស', async stage => {
        const gate = deferred<any>(); if (stage === 'derive') lab.key = gate.promise; else lab.remember = gate.promise;
        const action = vi.fn(); appLocalStore.setItem('zoew_pin_fail_count', '3');
        requestPinBeforeConfig(action, 'config'); setFieldValue('securityPinInput', '482915');
        const work = verifySecurityPin(); await turn();
        expect(stage === 'derive' ? deriveLookupSecretKey : rememberLookupSecretKey).toHaveBeenCalledOnce();
        appLocalStore.setItem('zoew_security_pin_hash', 'pbkdf2:replacement'); gate.resolve(stage === 'derive' ? { type: 'secret' } : true); await work;
        expect(action).not.toHaveBeenCalled(); expect(modalIsOpen('pinModal')).toBe(true); expect(appLocalStore.getItem('zoew_pin_fail_count')).toBe('3');
    });

    it('F08 integration៖ បោះបង់ពេល remember រង់ចាំ មិនដំណើរការគោលដៅ ឬលុបចំនួនខុស', async () => {
        const gate = deferred<boolean>(); lab.remember = gate.promise; const action = vi.fn();
        appLocalStore.setItem('zoew_pin_fail_count', '3'); requestPinBeforeConfig(action, 'config'); setFieldValue('securityPinInput', '482915');
        const work = verifySecurityPin(); await turn(); expect(rememberLookupSecretKey).toHaveBeenCalledOnce();
        cancelPinEntryFlow(); gate.resolve(true); await work;
        expect(action).not.toHaveBeenCalled(); expect(modalIsOpen('pinModal')).toBe(false); expect(appLocalStore.getItem('zoew_pin_fail_count')).toBe('3');
    });

    it('F08 integration៖ បោះបង់នៅ microtask ក្រោយ shared key completion មិនដំណើរការគោលដៅ ឬលុបចំនួនខុស', async () => {
        vi.mocked(rememberLookupSecretKey).mockImplementationOnce(() => {
            const done = Promise.resolve(true); void done.then(() => queueMicrotask(() => cancelPinEntryFlow())); return done;
        });
        const action = vi.fn(); appLocalStore.setItem('zoew_pin_fail_count', '3'); requestPinBeforeConfig(action, 'config');
        expect(await completePinUnlock('482915')).toBe(false); expect(action).not.toHaveBeenCalled();
        expect(modalIsOpen('pinModal')).toBe(false); expect(appLocalStore.getItem('zoew_pin_fail_count')).toBe('3');
    });

    it('លុប PIN ពេលផ្ទៀងផ្ទាត់កំពុងរង់ចាំ មិនដោះសោដោយលទ្ធផលចាស់', async () => {
        const gate = deferred<boolean>(); lab.verify = gate.promise;
        showAppLockScreen();
        setFieldValue('appLockPinInput', '482915');
        const pending = verifyAppLockPin(); await turn();
        forgetAppLockPin();
        gate.resolve(true);
        expect(await pending).toBe(false);
        expect(appSessionStore.getItem(APP_LOCK_SESSION_KEY)).toBeNull();
        expect(securityState.lookupSecretKey).toBeNull();
    });
});
