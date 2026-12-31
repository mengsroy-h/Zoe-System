/**
 * ⛔ សំណើម្ចាស់គម្រោង (ការដំឡើងងាយសម្រាប់អ្នកមិនសូវយល់បច្ចេកវិទ្យា) ៖ ប្រអប់ «🔐 បង្កើតលេខ PIN» ពិត (React)
 * ១. វាល PIN ទាំង ២ ប្រើក្តារលេខ (inputMode numeric) · autocomplete off (password manager មិនយក PIN)
 * ២. វាយខុសគ្នា ➜ សារក្នុងប្រអប់ · គ្មាន hash · វាលបញ្ជាក់ទទេ
 * ៣. ខ្លីជាង ៦ ➜ សារក្នុងប្រអប់ (មិនមែន alert)
 * ៤. វាលបញ្ជាក់ទទេ (Enter លើវាលទី ១) ➜ focus វាលបញ្ជាក់ · គ្មានសារខុស · គ្មាន hash
 * ៥. ដូចគ្នា ➜ hash រក្សាទុក · គោលដៅរត់ · វាលទាំង ២ ទទេ
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../../../ZoeW/src/services/crypto', async (original) => ({
    ...(await original<any>()), hashPin: async () => 'test-pin-hash',
    deriveLookupSecretKey: async () => ({ type: 'secret' }), rememberLookupSecretKey: async () => true
}));
vi.mock('../../../../ZoeW/src/features/biometric-state', async (original) => ({ ...(await original<any>()), isBiometricEnabled: () => false, refreshBiometricUi: vi.fn(), clearBiometricRecord: vi.fn() }));
import { fieldValue } from '../../../../ZoeW/src/app/refs';
import { registerModalMeta, setModalDisplay, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { securityState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { requestPinBeforeConfig, saveNewSecurityPin } from '../../../../ZoeW/src/features/pin';
import { PinSetupModal } from '../../../../ZoeW/src/app/components/modals/PinSetupModal';
import { byId, mount, step, unmount } from './native/react-harness';

const target = vi.fn();
const input = (id: string) => byId(id) as HTMLInputElement;

beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('alert', vi.fn());
    Object.assign(securityState, { isVerifyingPin: false, pinTargetAction: null, lookupSecretKey: null, appIsLocked: false });
    uiState.modalDisplay = {}; uiState.modalStack = [];
    registerModalMeta('pinSetupModal', {});
    target.mockReset();
    mount(<PinSetupModal />);
    step(() => requestPinBeforeConfig(target, 'config'));
});
afterEach(() => {
    unmount(); setModalDisplay('pinSetupModal', 'none'); unregisterModalMeta('pinSetupModal');
    vi.unstubAllGlobals(); localStorage.clear();
});

it('វាល PIN ទាំង ២ ៖ ក្តារលេខ · autocomplete off · ប្រអប់បើក', () => {
    expect(uiState.modalDisplay.pinSetupModal).toBe('flex');
    for (const id of ['newSecurityPinInput', 'confirmSecurityPinInput']) {
        expect(input(id).getAttribute('inputmode')).toBe('numeric');
        expect(input(id).getAttribute('autocomplete')).toBe('off');
        expect(input(id).type).toBe('password');
    }
});

it('វាយខុសគ្នា ➜ សារក្នុងប្រអប់ · គ្មាន PIN រក្សាទុក · វាលបញ្ជាក់ទទេ · គ្មាន alert', async () => {
    input('newSecurityPinInput').value = '482915';
    input('confirmSecurityPinInput').value = '482916';
    await saveNewSecurityPin();
    step(() => {});
    expect(localStorage.getItem('zoew_security_pin_hash')).toBeNull();
    expect(byId('pinSetupError').textContent).toContain('មិនដូចគ្នា');
    expect(fieldValue('confirmSecurityPinInput')).toBe('');
    expect(target).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
});

it('ខ្លីជាង ៦ ខ្ទង់ ➜ សារក្នុងប្រអប់ (មិនមែន alert) · គ្មាន PIN', async () => {
    input('newSecurityPinInput').value = '1234';
    input('confirmSecurityPinInput').value = '1234';
    await saveNewSecurityPin();
    step(() => {});
    expect(localStorage.getItem('zoew_security_pin_hash')).toBeNull();
    expect(byId('pinSetupError').textContent).toContain('៦');
    expect(alert).not.toHaveBeenCalled();
});

it.each([['អក្សរ', 'abc123'], ['លេខខ្មែរ', '១២៣៤៥៦'], ['ដកឃ្លាកណ្តាល', '482 915']])('⛔ PIN ជា%s ➜ សារក្នុងប្រអប់ · គ្មាន PIN (ក្តារលេខលើទូរស័ព្ទវាយវាមិនបាន)', async (_label, pin) => {
    input('newSecurityPinInput').value = pin;
    input('confirmSecurityPinInput').value = pin;
    await saveNewSecurityPin();
    step(() => {});
    expect(localStorage.getItem('zoew_security_pin_hash')).toBeNull();
    expect(byId('pinSetupError').textContent).toContain('0-9');
    expect(target).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
});

it('Enter លើវាលទី ១ (វាលបញ្ជាក់ទទេ) ➜ ទៅវាលបញ្ជាក់ · គ្មានសារខុស · គ្មាន PIN', async () => {
    input('newSecurityPinInput').value = '482915';
    await saveNewSecurityPin({ preventDefault: vi.fn() });
    step(() => {});
    expect(localStorage.getItem('zoew_security_pin_hash')).toBeNull();
    expect(document.getElementById('pinSetupError')).toBeNull();
    expect(document.activeElement).toBe(input('confirmSecurityPinInput'));
});

it('ដូចគ្នា ➜ PIN រក្សាទុក · គោលដៅរត់ម្តង · វាលទាំង ២ ទទេ · ប្រអប់បិទ', async () => {
    input('newSecurityPinInput').value = '482915';
    input('confirmSecurityPinInput').value = '482915';
    await saveNewSecurityPin();
    step(() => {});
    expect(localStorage.getItem('zoew_security_pin_hash')).toBe('test-pin-hash');
    expect(target).toHaveBeenCalledTimes(1);
    expect(target).toHaveBeenCalledWith('482915');
    expect(fieldValue('newSecurityPinInput')).toBe('');
    expect(fieldValue('confirmSecurityPinInput')).toBe('');
    expect(uiState.modalDisplay.pinSetupModal).not.toBe('flex');
    expect(viewState.pinSetupError).toBe('');
});
