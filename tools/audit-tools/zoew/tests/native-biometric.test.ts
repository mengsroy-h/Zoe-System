/**
 * ក្រយៅដៃ/មុខ ក្នុង APK ៖ PIN ចូល Keystore ដែលចងនឹងក្រយៅដៃបច្ចុប្បន្ន · ដោះសោយក PIN ពី Keystore ·
 * ក្រយៅដៃប្តូរ ➜ ការចងចាស់ត្រូវលុបទាំងក្នុង App និង Keystore · បោះបង់ ➜ ការចងនៅដដែល · បិទ ➜ PIN បាត់ពី Keystore។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { securityState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { BIOMETRIC_STORAGE_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { biometricUnlockPin, initBiometricUi, isBiometricEnabled, startBiometricEnrollment, toggleBiometricUnlock } from '../../../../ZoeW/src/features/biometric';
import { NATIVE_BIOMETRIC_SERVER } from '../../../../ZoeW/src/platform/native-biometric';

const plugin = vi.hoisted(() => ({ isAvailable: vi.fn(), setCredentials: vi.fn(), getSecureCredentials: vi.fn(), deleteCredentials: vi.fn() }));
vi.mock('@capgo/capacitor-native-biometric', () => ({ NativeBiometric: plugin, AccessControl: { NONE: 0, BIOMETRY_CURRENT_SET: 1, BIOMETRY_ANY: 2 } }));

const alerts = vi.fn();
const toasts = () => uiState.toasts.map((t: any) => t.msg);
const enroll = () => appLocalStore.setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify({ mode: 'native', credentialId: NATIVE_BIOMETRIC_SERVER, wrapped: { iv: '', data: '' } }));

beforeEach(() => {
    localStorage.clear();
    uiState.toasts = [];
    alerts.mockReset();
    vi.stubGlobal('alert', alerts);
    vi.stubGlobal('confirm', () => true);
    (window as any).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
    securityState.biometricUnlockInFlight = false;
    plugin.isAvailable.mockReset().mockResolvedValue({ isAvailable: true });
    plugin.setCredentials.mockReset().mockResolvedValue(undefined);
    plugin.getSecureCredentials.mockReset().mockResolvedValue({ username: 'zoew', password: '2468' });
    plugin.deleteCredentials.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { delete (window as any).Capacitor; vi.unstubAllGlobals(); });

it('បើកការចូលដោយក្រយៅដៃ ➜ PIN ចូល Keystore ចងនឹងក្រយៅដៃបច្ចុប្បន្ន · storage របស់ App មិនផ្ទុក PIN', async () => {
    await startBiometricEnrollment('2468');
    expect(plugin.isAvailable).toHaveBeenCalledWith({ useFallback: false });
    expect(plugin.setCredentials.mock.calls).toEqual([[expect.objectContaining({ password: '2468', server: NATIVE_BIOMETRIC_SERVER, accessControl: 1 })]]);
    expect([isBiometricEnabled(), toasts()[0].startsWith('✅ បើករួច')]).toEqual([true, true]);
    expect(Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('|')).not.toContain('2468');
    expect(await biometricUnlockPin()).toBe('2468');
    expect(plugin.getSecureCredentials).toHaveBeenCalledWith(expect.objectContaining({ server: NATIVE_BIOMETRIC_SERVER }));
});

it.each([['ទូរស័ព្ទមិនទាន់បើកក្រយៅដៃ', () => Promise.resolve({ isAvailable: false })], ['plugin ធ្លាក់', () => Promise.reject(new Error('no hardware'))]])(
    '%s ➜ ប្រាប់ឲ្យកំណត់ក្នុង Settings Android · មិនរក្សាទុក PIN · ម៉ឺនុយបង្ហាញ «មិនគាំទ្រ»', async (_name, answer) => {
        plugin.isAvailable.mockImplementation(answer);
        await startBiometricEnrollment('2468');
        expect(alerts.mock.calls.map(([m]) => m.includes('Settings របស់ Android'))).toEqual([true]);
        expect([plugin.setCredentials.mock.calls.length, isBiometricEnabled()]).toEqual([0, false]);
        await initBiometricUi();
        expect([viewState.biometricUnsupported, viewState.biometricToggleText]).toEqual([true, 'មិនគាំទ្រ']);
        plugin.isAvailable.mockResolvedValue({ isAvailable: true });
        await initBiometricUi();
        expect([viewState.biometricUnsupported, viewState.biometricToggleText]).toEqual([false, 'បិទ']);
    });

it('Keystore រក្សាទុកមិនបាន ➜ មិនបង្ហាញថាបើករួច', async () => {
    plugin.setCredentials.mockRejectedValue(new Error('keystore'));
    await startBiometricEnrollment('2468');
    expect([isBiometricEnabled(), toasts()[0].startsWith('❌')]).toEqual([false, true]);
});

it.each([
    ['ក្រយៅដៃក្នុងទូរស័ព្ទប្តូរ (code 21)', () => Promise.reject(Object.assign(new Error('key invalidated'), { code: '21' }))],
    ['គ្មាន crypto object', () => Promise.reject(Object.assign(new Error('Crypto object unavailable'), { code: '0' }))],
    ['Keystore ទទេ', () => Promise.resolve({ username: 'zoew', password: '' })]
])('%s ➜ ការចងចាស់ត្រូវលុបទាំងក្នុង App និង Keystore ហើយប្រាប់ឲ្យវាយ PIN', async (_name, answer) => {
    enroll();
    plugin.getSecureCredentials.mockImplementation(answer);
    expect(await biometricUnlockPin()).toBe('');
    expect(isBiometricEnabled()).toBe(false);
    await vi.waitFor(() => expect(plugin.deleteCredentials).toHaveBeenCalledWith({ server: NATIVE_BIOMETRIC_SERVER }));
    expect(toasts().map((m) => m.includes('សូមវាយ PIN'))).toEqual([true]);
});

it.each([['អ្នកប្រើចុច «វាយ PIN»', '16', 'User canceled'], ['កំហុសផ្សេង', '0', 'Authentication failed']])('%s ➜ មិនដោះសោ ហើយការចងនៅដដែល', async (_name, code, message) => {
    enroll();
    plugin.getSecureCredentials.mockRejectedValue(Object.assign(new Error(message), { code }));
    expect(await biometricUnlockPin()).toBe('');
    await new Promise((r) => setTimeout(r, 0));
    expect([isBiometricEnabled(), plugin.deleteCredentials.mock.calls.length, toasts()]).toEqual([true, 0, []]);
});

it('បិទការចូលដោយក្រយៅដៃ ➜ PIN ត្រូវលុបចេញពី Keystore', async () => {
    enroll();
    await toggleBiometricUnlock();
    expect(isBiometricEnabled()).toBe(false);
    await vi.waitFor(() => expect(plugin.deleteCredentials).toHaveBeenCalledWith({ server: NATIVE_BIOMETRIC_SERVER }));
});
