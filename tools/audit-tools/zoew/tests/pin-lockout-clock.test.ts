import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../../../ZoeW/src/features/pin';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { securityState } from '../../../../ZoeW/src/core/state';
import { appLocalStore, appSessionStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLockLockoutSecondsLeft } from '../../../../ZoeW/src/services/app-lock-state';
import { registerAppLockFailure, showAppLockScreen, verifyAppLockPin } from '../../../../ZoeW/src/features/app-lock';
import { hashPin } from '../../../../ZoeW/src/services/crypto';

// ⛔ PIN ខុស ៥ ដងពេលម៉ោងទូរស័ព្ទលឿន ៦ ម៉ោង ➜ ម៉ោងត្រូវវិញ ➜ ការចាក់សោនៅ ១ នាទី មិនមែន ៦ ម៉ោង។
const REAL = Date.UTC(2026, 11, 30, 2, 0, 0), HOURS = 3600000;

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(REAL);
    appLocalStore.clear();
    appSessionStore.clear();
    appLocalStore.setItem('zoew_security_pin_hash', await hashPin('246813'));
    securityState.appLockBusy = false;
    const field = document.createElement('input');
    document.body.replaceChildren(field);
    refTo('appLockPinInput')(field);
    showAppLockScreen();
});
afterEach(() => { vi.useRealTimers(); });

const failFive = () => { for (let i = 0; i < 5; i++) registerAppLockFailure(); };

it('ម៉ោងត្រូវ ៖ ខុស ៥ ដង ➜ ចាក់សោ ៦០ វិនាទី រួចបើក', () => {
    failFive();
    expect(appLockLockoutSecondsLeft()).toBe(60);
    vi.setSystemTime(REAL + 59001);
    expect(appLockLockoutSecondsLeft()).toBe(1);
    vi.setSystemTime(REAL + 60000);
    expect(appLockLockoutSecondsLeft()).toBe(0);
});

it('ម៉ោងលឿន ៦ ម៉ោងពេលខុស ➜ កែម៉ោងត្រូវវិញ ➜ រង់ចាំ ១ នាទី រួច PIN ត្រូវបើក App', async () => {
    vi.setSystemTime(REAL + 6 * HOURS);
    failFive();
    vi.setSystemTime(REAL);
    setFieldValue('appLockPinInput', '246813');
    expect(await verifyAppLockPin()).toBe(false);
    expect(viewState.appLockMessage).toContain(' 60 វិនាទី');
    expect(securityState.appIsLocked).toBe(true);

    vi.setSystemTime(REAL + 30000);
    expect(appLockLockoutSecondsLeft(), 'ការសួរម្តងទៀតមិនចាប់ផ្តើមរាប់ឡើងវិញ').toBe(30);
    vi.setSystemTime(REAL + 61000);
    setFieldValue('appLockPinInput', '246813');
    expect([await verifyAppLockPin(), viewState.appLockMessage]).toEqual([true, '']);
    expect(securityState.appIsLocked).toBe(false);
});
