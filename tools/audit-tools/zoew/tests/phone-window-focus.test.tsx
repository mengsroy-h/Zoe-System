/**
 * A1002 ៖ ផ្ទាំងកញ្ចប់បើក ➜ App ដាក់ cursor ក្នុងលេខទូរស័ព្ទក្រោយបន្តិច ⛔ មិនដែលដកវាចេញពីប្រអប់ដែលបុគ្គលិកជ្រើសរួច
 *   (វាស់ក្នុង Safari ពិត ៖ DOD «1.25» ចូលប្រអប់លេខទូរស័ព្ទ ➜ កញ្ចប់រក្សាទុក «09611122331.25» · DOD 0)។
 * - ចុច COD · DOD · Locker មុន App ដាក់ cursor ➜ cursor នៅកន្លែងដែលជ្រើស · វាយរួច ➜ នៅដដែល
 * - ទិសផ្ទុយ ៖ មិនទាន់ប៉ះអ្វី ➜ cursor ចូលលេខទូរស័ព្ទ · «📋 បញ្ចូលច្រើន» បើកកញ្ចប់បន្ទាប់ពេល cursor នៅ DOD របស់កញ្ចប់មុន ➜ ចូលលេខទូរស័ព្ទ
 * - ផ្ទាំងបិទមុន ➜ មិន focus ប្រអប់ក្នុងផ្ទាំងដែលបិទ
 */
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PageEntry } from '../../../../ZoeW/src/app/components/PageEntry';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { dataState, firebaseState, scanState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { byId, mount, step, unmount } from './native/react-harness';
import { type ManualScanFill } from '../../../../ZoeW/src/core/scan-report';

const FIRST = '771230000201';
const NEXT = '771230000202';
const FILLS: [string, ManualScanFill | undefined][] = [['ស្កេនធម្មតា', undefined], ['ជួរ «📥» ✏️ បំពេញដោយដៃ', { phone: '096444333' }]];
const input = (id: string) => byId(id) as HTMLInputElement;
const cursor = () => (document.activeElement as HTMLElement | null)?.id || '';
const open = (code: string, manual?: ManualScanFill) => {
    step(() => { triggerScanAction(code, undefined, manual); });
    expect([modalIsOpen('phoneModal'), scanState.pendingBarcode], 'លក្ខខណ្ឌមុន ៖ ផ្ទាំងកញ្ចប់បើក').toEqual([true, code]);
};
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const type = (id: string, text: string) => act(() => {
    input(id).focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(id), text);
    input(id).dispatchEvent(new Event('input', { bubbles: true }));
});

beforeEach(() => {
    vi.useFakeTimers();
    appLocalStore.clear();
    Object.assign(firebaseState, { isInitializingFirebase: false, isDatabaseInitialized: true, serverClockTrusted: true, sessionExpiryCheck: 'live',
        auth: { currentUser: null }, db: { name: 'phone-window' }, fb: {} });
    dataState.scanHistory = []; dataState.deletedItems = [];
    Object.assign(uiState, { toasts: [], modalDisplay: {}, modalStack: [], isModalOpen: false, entryScanMode: 'parcel', currentAppPage: 'entry' });
    scanState.pendingBarcode = ''; scanState.pendingScanSession = null;
    mount(<><PageEntry /><PhoneModal /></>);
});
afterEach(() => {
    unmount();
    vi.useRealTimers();
    Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false });
    Object.assign(firebaseState, { auth: null, db: null, fb: null, isDatabaseInitialized: false });
    scanState.pendingBarcode = ''; scanState.pendingScanSession = null;
});

it.each(FILLS)('%s ៖ មិនទាន់ប៉ះអ្វី ➜ cursor ចូលលេខទូរស័ព្ទ', (_name, manual) => {
    open(FIRST, manual);
    expect(cursor()).not.toBe('modalPhoneInput');
    wait(400);
    expect(cursor()).toBe('modalPhoneInput');
});

for (const [name, manual] of FILLS) {
    it.each(['modalCodInput', 'modalDodInput', 'modalLockerInput'])('⛔ ' + name + ' ៖ បុគ្គលិកចុច %s មុន ➜ cursor នៅទីនោះ ហើយលេខដែលវាយចូលប្រអប់នោះ', (id) => {
        open(FIRST, manual);
        wait(100);
        act(() => { input(id).focus(); });
        wait(400);
        expect(cursor()).toBe(id);
    });
}

it('⛔ វាយ COD រួច ហើយបិទក្តារចុច ➜ cursor មិនលោតចូលលេខទូរស័ព្ទ', () => {
    open(FIRST);
    type('modalCodInput', '5');
    act(() => { input('modalCodInput').blur(); });
    wait(400);
    expect([cursor() === 'modalPhoneInput', input('modalCodInput').value]).toEqual([false, '5']);
});

it('ទិសផ្ទុយ ៖ កញ្ចប់បន្ទាប់បើកភ្លាម ពេល cursor នៅ DOD របស់កញ្ចប់មុន (ផ្ទាំងមិនទាន់លាក់) ➜ cursor ចូលលេខទូរស័ព្ទ', () => {
    open(FIRST);
    wait(400);
    type('modalDodInput', '1.25');
    step(() => { closeModal('phoneModal'); act(() => { input('modalDodInput').focus(); }); triggerScanAction(NEXT); });
    expect([scanState.pendingBarcode, cursor()], 'លក្ខខណ្ឌមុន ៖ cursor នៅប្រអប់ចាស់').toEqual([NEXT, 'modalDodInput']);
    wait(400);
    expect(cursor()).toBe('modalPhoneInput');
});

it('⛔ ផ្ទាំងបិទមុន App ដាក់ cursor ➜ មិន focus ប្រអប់ក្នុងផ្ទាំងដែលបិទ', () => {
    open(FIRST);
    step(() => { closeModal('phoneModal'); });
    act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    wait(400);
    expect(cursor()).toBe('');
});
