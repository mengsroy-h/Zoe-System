/**
 * ⛔ A934 ៖ ម៉ាស៊ីនស្កេន = keyboard ➜ ស្កេនខណៈប្រអប់ PIN · ចូលប្រព័ន្ធ · តម្លៃ · លេខទូរស័ព្ទ focus ➜ លេខកូដជាប់ក្នុងប្រអប់នោះ ហើយ Enter បញ្ជូនវា។
 *    វាស់លើ App ពិតមុនកែ ៖ អេក្រង់ចាក់សោ ស្កេន ៥ ដង ➜ PIN ខុស ៥ ដង ➜ រង់ចាំ ១ នាទី · ផ្ទាំងចូលប្រព័ន្ធ (វគ្គផុតកំណត់កណ្តាលការងារ) ➜ ឈ្មោះគណនីខុស
 *    ហើយ Login ត្រូវបញ្ជូន · ផ្ទាំងតម្លៃ ➜ `12.5` ក្លាយជា `12.57713991400003` · កាត «កំពុងផ្ទៀងផ្ទាត់វគ្គ» ដែលប៊ូតុង «ចាកចេញពីប្រព័ន្ធ» focus ➜ ចាកចេញភ្លាម
 *    ហើយការស្កេនលើកាតនោះបាត់ស្ងាត់។
 * ⛔ ច្បាប់ ៖ តួអក្សរចូលប្រអប់តាមធម្មតា (មនុស្សវាយមិនយឺត) · ចប់ដោយ Enter/Tab ហើយលឿនដូចម៉ាស៊ីនស្កេន ➜ ប្រអប់ត្រឡប់តម្លៃមុនស្កេន · គ្មានអ្វីត្រូវបញ្ជូន
 *    ឬចុច · App ប្រាប់។ ទិសផ្ទុយ ៖ PIN វាយដោយដៃទោះលឿន · កម្មវិធីចាំពាក្យសម្ងាត់ (វាយស្វ័យប្រវត្តិ) · Key/Link ដែលស្កេនបានពិត ➜ មិនប៉ះ។
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ ran: [] as string[] }));
vi.mock('../../../../ZoeW/src/core/action-registry', () => ({
    ACTION_REGISTRY: {}, ACTION_NAMES: [], lookupAction: (name: string) => () => { h.ran.push(name); }
}));

import * as scanAction from '../../../../ZoeW/src/features/scan-action';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { GUARDED_FIELDS, SCANNER_UNSENT_NOTICE_MS, noteScannerKeyDown, setupHardwareScanner } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { listenModalFocusTrap } from '../../../../ZoeW/src/app/behaviors/modal-focus-trap';
import { showAppLockScreen } from '../../../../ZoeW/src/features/app-lock';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { REF_NAMES } from '../../../../ZoeW/src/app/refs';
import { AppPages } from '../../../../ZoeW/src/app/components/AppPages';
import { AppLockScreen } from '../../../../ZoeW/src/app/components/AppLockScreen';
import { ChangePinModal } from '../../../../ZoeW/src/app/components/modals/ChangePinModal';
import { ConfigModal } from '../../../../ZoeW/src/app/components/modals/ConfigModal';
import { EditBarcodePriceModal } from '../../../../ZoeW/src/app/components/modals/EditBarcodePriceModal';
import { EditPhoneModal } from '../../../../ZoeW/src/app/components/modals/EditPhoneModal';
import { ExchangeRateModal } from '../../../../ZoeW/src/app/components/modals/ExchangeRateModal';
import { LockerSettingsModal } from '../../../../ZoeW/src/app/components/modals/LockerSettingsModal';
import { LockerPickerModal } from '../../../../ZoeW/src/app/components/modals/LockerPickerModal';
import { LoginModal } from '../../../../ZoeW/src/app/components/modals/LoginModal';
import { LookupApiConfigModal } from '../../../../ZoeW/src/app/components/modals/LookupApiConfigModal';
import { ManualAdjustModal } from '../../../../ZoeW/src/app/components/modals/ManualAdjustModal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { PinModal } from '../../../../ZoeW/src/app/components/modals/PinModal';
import { PinSetupModal } from '../../../../ZoeW/src/app/components/modals/PinSetupModal';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';

const CODE = '7713991400003';
const LETTERS = 'SPXKH034012345678';
const WINDOWS = ['pinModal', 'pinSetupModal', 'changePinModal', 'loginModal', 'lookupApiConfigModal', 'editPhoneModal', 'editBarcodePriceModal', 'exchangeRateModal', 'manualAdjustModal', 'lockerSettingsModal', 'lockerPickerModal', 'phoneModal', 'configModal'];

let clock = 100000;
let toasts: string[];
let scanned: string[];
let scope: LifecycleScope;
let saved: any;

const field = (id: string) => byId(id) as HTMLInputElement;
/** ប្រអប់លេខពិតបង្ហាញ «-» ឬ «12.» ទោះ `value` នៅទទេ */
const shownText = new Map<HTMLInputElement, string>();
const ran = () => h.ran.filter((name) => !['noteField', 'renderEntryList'].includes(name));

function press(k: string, init: Partial<KeyboardEventInit> = {}) {
    const target = (document.activeElement || document.body) as HTMLElement;
    const code = /^[0-9]$/.test(k) ? 'Digit' + k : (/^[A-Za-z]$/.test(k) ? 'Key' + k.toUpperCase() : k);
    const ev = new KeyboardEvent('keydown', Object.assign({ key: k, code, bubbles: true, cancelable: true }, init));
    Object.defineProperty(ev, 'timeStamp', { value: clock });
    target.dispatchEvent(ev);
    if (ev.defaultPrevented) return ev;
    if (target instanceof HTMLInputElement && k.length === 1) {
        if (target.type !== 'number') target.value += k;
        else if (/[0-9.-]/.test(k)) {
            const raw = (shownText.get(target) ?? target.value) + k;
            target.value = raw;
            if (target.value === raw) shownText.delete(target);
            else shownText.set(target, raw);
        }
        target.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (k === 'Enter' && target instanceof HTMLInputElement && target.form) step(() => target.form!.requestSubmit());
    if (k === 'Enter' && target instanceof HTMLButtonElement) step(() => target.click());
    return ev;
}

function wait(ms: number) {
    clock += ms;
    step(() => { vi.advanceTimersByTime(ms); });
}

function type(text: string, gap: number | number[] = 10) {
    Array.from(text).forEach((c, i) => {
        if (/[A-Z]/.test(c)) press('Shift', { shiftKey: true });
        press(c, { shiftKey: /[A-Z]/.test(c) });
        wait(Array.isArray(gap) ? gap[i % gap.length] : gap);
    });
}

function scan(code: string, suffix = 'Enter', gap = 10) {
    type(code, gap);
    return press(suffix);
}

function person(text: string) {
    wait(1500);
    type(text, 170);
}

function focusBox(id: string, value = '') {
    const el = field(id);
    el.value = value;
    el.focus();
    expect(document.activeElement).toBe(el);
    return el;
}

const told = (text: string) => toasts.some((t) => t.includes(text));

beforeEach(() => {
    vi.useFakeTimers();
    clock += 100000;
    toasts = [];
    scanned = [];
    h.ran.length = 0;
    localStorage.clear();
    vi.spyOn(scanAction, 'triggerScanAction').mockImplementation(((code: string) => { scanned.push(code); }) as any);
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { toasts.push(String(message)); return 0; });
    vi.spyOn(toast, 'reannounceOrShowToast').mockImplementation((message: any) => { toasts.push(String(message)); return 0; });
    saved = { auth: firebaseState.auth, trusted: firebaseState.serverClockTrusted, check: firebaseState.sessionExpiryCheck };
    step(() => {
        uiState.modalDisplay = {};
        uiState.modalStack = [];
        uiState.isModalOpen = false;
        uiState.drawerOpen = false;
        uiState.notifyDrawerOpen = false;
        uiState.currentAppPage = 'entry';
        uiState.entryScanMode = 'parcel';
        securityState.appIsLocked = false;
        viewState.appLockOpen = false;
        viewState.appLockMessage = '';
    });
    mount(<><AppPages /><PinModal /><PinSetupModal /><ChangePinModal /><LoginModal /><LookupApiConfigModal /><EditPhoneModal /><EditBarcodePriceModal /><ExchangeRateModal /><ManualAdjustModal /><LockerSettingsModal /><LockerPickerModal /><PhoneModal /><ConfigModal /><AppLockScreen /></>);
    document.querySelectorAll<HTMLElement>('input, button, select, textarea, a').forEach((el) => {
        el.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
    });
    scope = createLifecycleScope();
    listenModalFocusTrap(scope);
    setupHardwareScanner();
    (document.activeElement as HTMLElement | null)?.blur?.();
});

afterEach(() => {
    step(() => { WINDOWS.forEach((id) => closeModal(id)); securityState.appIsLocked = false; viewState.appLockOpen = false; viewState.loginMode = 'login'; viewState.lookupMode = 'custom'; });
    scope.dispose();
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    vi.restoreAllMocks();
    vi.useRealTimers();
    unmount();
    document.body.innerHTML = '';
    step(() => { firebaseState.auth = saved.auth; firebaseState.serverClockTrusted = saved.trusted; firebaseState.sessionExpiryCheck = saved.check; uiState.currentAppPage = 'data'; });
});

describe('ក. អេក្រង់ចាក់សោ', () => {
    beforeEach(() => { step(() => showAppLockScreen(true)); field('appLockPinInput').focus(); });

    for (const suffix of ['Enter', 'Tab']) {
        it('⛔ ស្កេន ៥ ដង + ' + suffix + ' ➜ មិនបញ្ជូន PIN · ប្រអប់ទទេ · កាតប្រាប់ · លេខកូដមិនបង្ហាញ', () => {
            for (let i = 0; i < 5; i++) { expect(scan(CODE, suffix).defaultPrevented).toBe(true); wait(700); }
            expect(ran()).toEqual([]);
            expect(field('appLockPinInput').value).toBe('');
            expect(document.activeElement).toBe(field('appLockPinInput'));
            expect(byId('appLockMsg').textContent).toMatch(/ម៉ាស៊ីនស្កេន.*ដោះសោ/);
            expect(byId('appLockMsg').textContent).not.toContain(CODE);
        });
    }

    it('⛔ ស្លាក Locker មានអក្សរ (ខ្លី) ➜ មិនមែន PIN ➜ មិនបញ្ជូន', () => {
        scan('KHA12');
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '']);
    });

    it('⛔ មនុស្សវាយ PIN បានខ្លះ រួចស្កេន ➜ លេខដែលមនុស្សវាយនៅដដែល', () => {
        person('135');
        wait(900);
        scan(CODE);
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '135']);
        person('790');
        press('Enter');
        expect([ran(), field('appLockPinInput').value]).toEqual([['submitAppLockForm'], '135790']);
    });

    it('⛔ មនុស្សរំកិលម្រាមដៃវាយ ៤ ខ្ទង់ ឈប់ វាយ ២ ខ្ទង់ រួចស្កេន (ផ្អាក ២ ដង) ➜ ការស្កេននៅតែមិនមែន PIN', () => {
        wait(1500);
        type('1234', [35, 35, 35, 200]);
        type('56', [35, 500]);
        scan(CODE);
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '123456']);
    });

    it('⛔ មនុស្សវាយ ២ ខ្ទង់លឿន ឈប់កន្លះវិនាទី រួចស្កេន ➜ ២ ខ្ទង់នោះនៅដដែល', () => {
        wait(1500);
        type('12', [35, 500]);
        scan(CODE);
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '12']);
    });

    it('⛔ Shift ជាប់ពេល Enter (Shift+Enter) ➜ ដូច Enter', () => {
        type(LETTERS);
        expect(press('Enter', { shiftKey: true }).defaultPrevented).toBe(true);
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '']);
    });

    it('⛔ ម៉ាស៊ីនស្កេនយឺតក្រោយតួទី ១ (១០០ms) ➜ តួទី ១ មិននៅសល់ក្នុងប្រអប់', () => {
        type('7');
        wait(90);
        scan('713991400003');
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '']);
    });

    it('⛔ ស្កេនក្នុងផ្ទាំងដែលគ្មានប្រអប់ focus ហើយសោលេចកណ្តាលកូដ ➜ កាត PIN ប្រាប់ · គ្មានតួណាចូលប្រអប់ PIN', () => {
        step(() => { securityState.appIsLocked = false; viewState.appLockOpen = false; openModalHelper('editPhoneModal'); });
        (document.activeElement as HTMLElement | null)?.blur?.();
        wait(1500);
        type('7713991');
        step(() => showAppLockScreen(true));
        field('appLockPinInput').focus();
        expect(scan('4000').defaultPrevented).toBe(true);
        wait(20);
        expect([ran(), field('appLockPinInput').value, toasts]).toEqual([[], '', []]);
        expect(byId('appLockMsg').textContent).toMatch(/ម៉ាស៊ីនស្កេន/);
    });

    it('⛔ Enter ចុងកូដជាប់ (repeat ចាប់ផ្តើមក្រោយ ៥០០ms) ➜ មិនបញ្ជូន PIN ម្តងណា', () => {
        scan(CODE);
        wait(500);
        for (let i = 0; i < 20; i++) { expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true); wait(33); }
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '']);
    });

    it('⛔ ម៉ាស៊ីនស្កេនផ្ញើ Enter ២ ដង (CR+LF) · ប៊ូតុង «ភ្លេច PIN?» focus ➜ គ្មានអ្វីត្រូវចុច', () => {
        const forgot = document.querySelector<HTMLElement>('.app-lock-forgot')!;
        forgot.focus();
        expect(document.activeElement).toBe(forgot);
        scan(CODE);
        wait(20);
        expect(press('Enter').defaultPrevented).toBe(true);
        expect(ran()).toEqual([]);
        expect(byId('appLockMsg').textContent).toMatch(/ម៉ាស៊ីនស្កេន/);
    });

    /** A935 ៖ សំណួរ «ភ្លេច PIN?» ធ្លាប់ជា `confirm()` របស់ browser ➜ Enter របស់ម៉ាស៊ីនស្កេនឆ្លើយ «យល់ព្រម» ➜ PIN ត្រូវលុប ហើយឧបករណ៍ចាកចេញ */
    describe('សំណួរ «ភ្លេច PIN?» ក្នុងកាត', () => {
        const back = () => byId('appLockForgetBackBtn');
        beforeEach(() => {
            step(() => { viewState.appLockForgetAsked = true; });
            document.querySelectorAll<HTMLElement>('[data-forgot-pin] button').forEach((el) => { el.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList; });
            back().focus();
            expect(document.activeElement).toBe(back());
        });
        afterEach(() => { step(() => { viewState.appLockForgetAsked = false; }); });

        for (const [name, run] of [
            ['Enter', () => scan(CODE)], ['Tab', () => scan(CODE, 'Tab')], ['Enter ២ ដង', () => { scan(CODE); wait(20); press('Enter'); }], ['Tab រួច Enter', () => { scan(CODE, 'Tab'); wait(8); press('Enter'); }],
            ['ផ្អាកកណ្តាលកូដ', () => { type('7713991', 10); wait(90); scan('400003'); }], ['ស្កេន ៣ កញ្ចប់ជាប់គ្នា', () => { for (let i = 0; i < 3; i++) { scan(CODE); wait(700); } }],
            ['Enter ជាប់', () => { scan(CODE); wait(500); for (let i = 0; i < 10; i++) { press('Enter', { repeat: true }); wait(33); } }]
        ] as [string, () => void][]) {
            it('⛔ ស្កេន (' + name + ') ➜ គ្មានប៊ូតុងណាត្រូវចុច · សំណួរនៅដដែល · កាតប្រាប់', () => {
                run();
                wait(20);
                expect(ran()).toEqual([]);
                expect(document.querySelector('[data-forgot-pin] .app-lock-msg')!.textContent).toMatch(/ម៉ាស៊ីនស្កេន/);
                expect(back()).toBeTruthy();
            });
        }

        it('⛔ ស្កេនពេល focus លើ «លុប PIN ហើយចាកចេញ» ក៏មិនចុចវា', () => {
            byId('appLockForgetYesBtn').focus();
            scan(CODE); wait(20); press('Enter');
            expect(ran()).toEqual([]);
        });

        it('មនុស្សចុច Enter លើប៊ូតុងដែល focus ➜ ត្រឡប់ក្រោយ · ចុចប៊ូតុងទី ២ ➜ លុប PIN', () => {
            wait(1500);
            press('Enter');
            expect(ran()).toEqual(['askForgetAppLockPin']);
            step(() => byId('appLockForgetYesBtn').click());
            expect(ran()).toEqual(['askForgetAppLockPin', 'forgetAppLockPin']);
        });
    });

    it('⛔ ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ➜ លេខកូដមិននៅលាក់ក្នុងប្រអប់ PIN', () => {
        type(CODE);
        wait(SCANNER_UNSENT_NOTICE_MS + 50);
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '']);
        expect(byId('appLockMsg').textContent).toMatch(/ម៉ាស៊ីនស្កេន/);
    });

    it('⛔ ម៉ាស៊ីនស្កេន Bluetooth ផ្អាក ១០០ms ពាក់កណ្តាលកូដ ➜ នៅតែមិនបញ្ជូន', () => {
        type('7713991', 10);
        wait(90);
        scan('400003');
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '']);
    });

    it.each([
        ['៦ ខ្ទង់ លឿនស្មើម៉ាស៊ីនស្កេន', '135790', 40], ['៨ ខ្ទង់ រំកិលម្រាមដៃ ៤ ហើយ ៤', '12349876', [35, 35, 35, 130]], ['១០ ខ្ទង់ វាយធម្មតា', '1357902468', 140],
        ['៨ ខ្ទង់ ចុងក្រោយលឿន', '13579024', [140, 140, 140, 140, 45, 45, 45, 45]]
    ])('ទិសផ្ទុយ ៖ មនុស្សវាយ PIN (%s) ➜ បញ្ជូនធម្មតា', (_name, pin, gap) => {
        wait(1500);
        type(pin, gap as number);
        expect(press('Enter').defaultPrevented).toBe(false);
        expect([ran(), field('appLockPinInput').value]).toEqual([['submitAppLockForm'], pin]);
    });

    it('ទិសផ្ទុយ ៖ សង្កត់គ្រាប់ដដែល (repeat) ➜ តួអក្សរចូលគ្រប់', () => {
        wait(1500);
        press('1');
        for (let i = 0; i < 20; i++) { wait(35); expect(press('1', { repeat: true }).defaultPrevented).toBe(false); }
        wait(SCANNER_UNSENT_NOTICE_MS);
        expect(field('appLockPinInput').value).toBe('1'.repeat(21));
    });

    it('⛔ ស្កេនលើទំព័រ ហើយសោលេចឡើងពាក់កណ្តាលកូដ ➜ កន្ទុយមិនមែន PIN · ក្បាលមិននៅក្នុងប្រអប់ Barcode', () => {
        step(() => { securityState.appIsLocked = false; viewState.appLockOpen = false; });
        const box = focusBox('hwScannerInput');
        type('77139');
        step(() => showAppLockScreen(true));
        field('appLockPinInput').focus();
        scan('91400003');
        expect([ran(), field('appLockPinInput').value, box.value, scanned]).toEqual([[], '', '', []]);
    });

    it.each([['កន្ទុយខ្លី ៤ ខ្ទង់', '771399140', '0003', 10, 10], ['ក្បាលខ្លី ៣ ខ្ទង់', '771', '3991', 10, 10], ['ម៉ាស៊ីនផ្អាក ៤០០ms ពេលសោលេច', '771399140', '0003', 400, 10], ['ផ្អាកម្ដងទៀតកណ្តាលកន្ទុយ', '77139', '91400003', 10, [10, 400]], ['នៅសល់តែ Enter', CODE, '', 60, 10]])('⛔ សោលេចកណ្តាលការស្កេន (%s) ➜ គ្មានតួណាចូលប្រអប់ PIN · Enter មិនបញ្ជូន · ប្រអប់ Barcode ទទេ', (_name, head, tail, pause, gap) => {
        step(() => { securityState.appIsLocked = false; viewState.appLockOpen = false; });
        const box = focusBox('hwScannerInput');
        wait(1500);
        type(head);
        step(() => showAppLockScreen(true));
        field('appLockPinInput').focus();
        wait(pause);
        for (const [i, c] of Array.from(tail).entries()) {
            expect(press(c).defaultPrevented).toBe(true);
            wait(Array.isArray(gap) ? gap[i % gap.length] : gap);
        }
        expect(press('Enter').defaultPrevented).toBe(true);
        expect([ran(), field('appLockPinInput').value, box.value, scanned]).toEqual([[], '', '', []]);
        wait(20);
        expect(byId('appLockMsg').textContent).toMatch(/ម៉ាស៊ីនស្កេន/);
        person('135790');
        press('Enter');
        expect([ran(), field('appLockPinInput').value]).toEqual([['submitAppLockForm'], '135790']);
    });

    it('⛔ ម៉ាស៊ីនស្កេនយឺតក្នុងផ្ទាំងកញ្ចប់ (តួទី ១ វាយចូលលេខទូរស័ព្ទរួច) ហើយសោលេច ➜ លេខទូរស័ព្ទត្រឡប់ដូចដើម', () => {
        step(() => { securityState.appIsLocked = false; viewState.appLockOpen = false; openModalHelper('phoneModal'); });
        const phone = focusBox('modalPhoneInput', '0961234567');
        wait(1500);
        type('7');
        wait(90);
        type('71399');
        expect(phone.value).toBe('09612345677');
        step(() => showAppLockScreen(true));
        field('appLockPinInput').focus();
        expect(scan('1400').defaultPrevented).toBe(true);
        expect([ran(), field('appLockPinInput').value, phone.value]).toEqual([[], '', '0961234567']);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយយឺតក្នុងប្រអប់ស្វែងរក សោលេចឡើង ហើយវាយ PIN ភ្លាម ➜ PIN គ្រប់តួ · អក្សរស្វែងរកនៅដដែល', () => {
        step(() => { securityState.appIsLocked = false; viewState.appLockOpen = false; });
        const search = focusBox('entryListSearchInput');
        wait(1500);
        type('096', 140);
        step(() => showAppLockScreen(true));
        field('appLockPinInput').focus();
        type('135790', 140);
        press('Enter');
        expect([ran(), field('appLockPinInput').value, search.value]).toEqual([['submitAppLockForm'], '135790', '096']);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សវាយថ្ងៃ (បញ្ជីជ្រើស) សោលេចឡើង ហើយវាយ PIN ➜ PIN គ្រប់តួ', () => {
        step(() => { securityState.appIsLocked = false; viewState.appLockOpen = false; uiState.currentAppPage = 'data'; });
        const date = byId('customDateInput') as HTMLInputElement;
        date.focus();
        expect(document.activeElement).toBe(date);
        wait(1500);
        type('12', 140);
        step(() => showAppLockScreen(true));
        field('appLockPinInput').focus();
        wait(160);
        h.ran.length = 0;
        type('135790', 140);
        press('Enter');
        expect([ran(), field('appLockPinInput').value]).toEqual([['submitAppLockForm'], '135790']);
    });

    it('⛔ ស្កេនគ្មាន Enter/Tab រួចចុច «ដោះសោ» ភ្លាម ➜ ប្រអប់ទទេមុនប៊ូតុងដំណើរការ', () => {
        type(CODE);
        wait(200);
        let sent = '?';
        const button = document.querySelector<HTMLElement>('.app-lock-forgot')!;
        button.addEventListener('click', () => { sent = field('appLockPinInput').value; });
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        Object.defineProperty(click, 'timeStamp', { value: clock });
        step(() => { button.dispatchEvent(click); });
        expect([sent, field('appLockPinInput').value]).toEqual(['', '']);
        expect(byId('appLockMsg').textContent).toMatch(/ម៉ាស៊ីនស្កេន/);
    });

    it('⛔ ស្កេនគ្មាន Enter រួចសង្កត់ Backspace ➜ លេខកូដនៅតែត្រូវដកចេញ', () => {
        const pin = focusBox('appLockPinInput', '12');
        type(CODE); wait(60);
        press('Backspace');
        for (let i = 0; i < 5; i++) { wait(33); press('Backspace', { repeat: true }); }
        wait(SCANNER_UNSENT_NOTICE_MS);
        expect(pin.value).toBe('12');
        expect(byId('appLockMsg').textContent).toMatch(/ម៉ាស៊ីនស្កេន/);
    });

    it('⛔ PIN ដែលវាយដោយដៃ មិននៅក្នុងការចងចាំរបស់ម៉ាស៊ីនស្កេនលើស ១ វិនាទី', () => {
        const idle = vi.getTimerCount();
        for (const k of '4821') {
            press(k);
            expect(vi.getTimerCount()).toBe(idle + 1);
            wait(170);
        }
        for (let i = 0; i < 4; i++) { press('1', { repeat: true }); expect(vi.getTimerCount()).toBe(idle + 1); wait(35); }
        wait(SCANNER_UNSENT_NOTICE_MS);
        expect(vi.getTimerCount()).toBe(idle);
        expect(toasts).toEqual([]);
    });

    it('⛔ គ្រាប់ចុចចុងក្រោយរបស់ម៉ាស៊ីនស្កេនជាប់ (repeat) ➜ មិនបំពេញប្រអប់ PIN', () => {
        type(CODE);
        for (let i = 0; i < 40; i++) { wait(35); expect(press('3', { repeat: true }).defaultPrevented).toBe(true); }
        wait(SCANNER_UNSENT_NOTICE_MS + 50);
        expect([ran(), field('appLockPinInput').value]).toEqual([[], '']);
    });
});

describe('ខ. កាត «កំពុងផ្ទៀងផ្ទាត់វគ្គ»', () => {
    beforeEach(() => step(() => {
        firebaseState.auth = { currentUser: { uid: 'u1' } } as any;
        firebaseState.sessionExpiryCheck = 'live';
        firebaseState.serverClockTrusted = false;
    }));
    const logout = () => Array.from(document.querySelectorAll<HTMLElement>('[data-session-verification] button')).pop()!;

    it('⛔ ប៊ូតុង «ចាកចេញពីប្រព័ន្ធ» focus ➜ ស្កេន + Enter ➜ មិនចាកចេញ · App ប្រាប់ឲ្យស្កេនម្ដងទៀត', () => {
        logout().getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
        logout().focus();
        expect(document.activeElement).toBe(logout());
        expect(scan(CODE).defaultPrevented).toBe(true);
        expect(ran()).toEqual([]);
        expect(told('ស្កេនម្ដងទៀត')).toBe(true);
    });

    it('⛔ App ចាក់សោ និងកាតផ្ទៀងផ្ទាត់ត្រួតគ្នា ➜ សារនៅ toast (កាត PIN មិនទាន់មើលឃើញ)', () => {
        step(() => { securityState.appIsLocked = true; viewState.appLockOpen = true; });
        scan(CODE);
        wait(20);
        expect([told('ស្កេនម្ដងទៀត'), viewState.appLockMessage]).toEqual([true, '']);
    });

    it('⛔ គ្មានអ្វី focus · Tab ចុងកូដ ➜ focus មិនរត់ទៅប៊ូតុង «ចាកចេញពីប្រព័ន្ធ» · ស្កេនម្ដងទៀត + Enter ➜ មិនចាកចេញ', () => {
        logout().getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
        scan(CODE, 'Tab');
        expect(document.activeElement).not.toBe(logout());
        expect(told('ស្កេនម្ដងទៀត')).toBe(true);
        wait(500);
        scan(CODE);
        expect(ran()).toEqual([]);
    });

    it('⛔ ស្លាកខ្លីមានតែលេខ (៥ ខ្ទង់) + Enter ពេលប៊ូតុង «ចាកចេញ» focus ➜ មិនចាកចេញ', () => {
        logout().getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
        logout().focus();
        expect(scan('10234').defaultPrevented).toBe(true);
        expect([ran(), told('ស្កេនម្ដងទៀត')]).toEqual([[], true]);
    });

    it('ទិសផ្ទុយ ៖ មនុស្សចុច Tab រួច Enter ➜ ប៊ូតុងដំណើរការ', () => {
        logout().getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
        wait(1500);
        press('Tab');
        expect(document.activeElement).toBe(logout());
        wait(700);
        press('Enter');
        expect(ran()).toEqual(['logoutApp']);
    });
});

describe('គ. ប្រអប់ PIN ក្នុងផ្ទាំង', () => {
    it.each([['pinModal', 'securityPinInput'], ['pinSetupModal', 'newSecurityPinInput'], ['pinSetupModal', 'confirmSecurityPinInput'], ['changePinModal', 'changePinNewInput'], ['changePinModal', 'changePinConfirmInput']])('⛔ %s · %s ➜ ស្កេនមិនបញ្ជូន · តម្លៃមុននៅដដែល · App ប្រាប់ដោយគ្មានលេខកូដ', (modal, id) => {
        step(() => openModalHelper(modal));
        for (const suffix of ['Enter', 'Tab']) {
            const el = focusBox(id, '24');
            wait(1500);
            expect(scan(CODE, suffix).defaultPrevented).toBe(true);
            expect([ran(), el.value, document.activeElement === el]).toEqual([[], '24', true]);
        }
        expect(told('PIN')).toBe(true);
        expect(told(CODE)).toBe(false);
    });

    it('ទិសផ្ទុយ ៖ Shift+Tab ក្រោយស្កេនគ្មាន Enter ➜ របស់មនុស្ស · លេខកូដមិននៅក្នុងប្រអប់', () => {
        step(() => openModalHelper('changePinModal'));
        const el = focusBox('changePinConfirmInput', '24');
        wait(1500);
        type(CODE);
        expect(press('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
        expect(ran()).toEqual([]);
        wait(SCANNER_UNSENT_NOTICE_MS + 50);
        expect([ran(), el.value]).toEqual([[], '24']);
    });

    it('⛔ ស្កេនលើទំព័រទិន្នន័យ ម៉ាស៊ីនផ្អាក ២០០ms ហើយផ្ទាំង PIN បើកកណ្តាលកូដ ➜ កន្ទុយខ្លីមិនចូលប្រអប់ PIN · App ប្រាប់ថាត្រូវកាត់', () => {
        step(() => { uiState.currentAppPage = 'data'; });
        wait(1500);
        type('771399140');
        step(() => openModalHelper('pinModal'));
        const el = focusBox('securityPinInput');
        wait(200);
        expect(scan('0003').defaultPrevented).toBe(true);
        expect([ran(), el.value, told('កាត់'), told('0003')]).toEqual([[], '', true, false]);
    });

    it.each([1, 2, 5])('⛔ ផ្ទាំង PIN បើកក្រោយតួទី %i នៃការស្កេនលើទំព័រ ➜ ក្បាលមិននៅសល់ក្នុងប្រអប់ Barcode · កន្ទុយមិនចូលប្រអប់ PIN', (head) => {
        const box = focusBox('hwScannerInput');
        wait(1500);
        type(CODE.slice(0, head));
        step(() => openModalHelper('pinModal'));
        const el = focusBox('securityPinInput');
        expect(scan(CODE.slice(head)).defaultPrevented).toBe(true);
        expect([ran(), el.value, box.value, scanned, told('កាត់')]).toEqual([[], '', '', [], true]);
    });

    it('ទិសផ្ទុយ ៖ PIN ៦ ខ្ទង់លឿន + Enter ➜ បញ្ជូន', () => {
        step(() => openModalHelper('pinModal'));
        focusBox('securityPinInput');
        wait(1500);
        scan('135790', 'Enter', 40);
        expect([ran(), field('securityPinInput').value, toasts]).toEqual([['submitSecurityPinForm'], '135790', []]);
    });
});

describe('ឃ. ឈ្មោះគណនី · ពាក្យសម្ងាត់', () => {
    beforeEach(() => step(() => { viewState.backendKind = 'supabase'; }));
    afterEach(() => step(() => { viewState.backendKind = 'firebase'; }));
    const open: Record<string, () => void> = {
        login: () => { viewState.loginMode = 'login'; openModalHelper('loginModal'); },
        register: () => { viewState.loginMode = 'register'; openModalHelper('loginModal'); },
        reset: () => { viewState.loginMode = 'reset'; openModalHelper('loginModal'); },
        zto: () => { viewState.lookupMode = 'zto'; openModalHelper('lookupApiConfigModal'); }
    };
    const BOXES = [['login', 'loginEmailInput'], ['login', 'loginPasswordInput'], ['register', 'registerUsernameInput'], ['register', 'registerPasswordInput'], ['register', 'registerPasswordConfirmInput'],
        ['reset', 'resetUsernameInput'], ['reset', 'resetPasswordInput'], ['reset', 'resetPasswordConfirmInput'], ['zto', 'ztoPalmUsernameInput'], ['zto', 'ztoPalmPasswordInput']];

    it.each(BOXES)('⛔ %s · %s ➜ ស្កេនមិនបញ្ជូន Login · តម្លៃមុននៅដដែល · App ប្រាប់', (name, id) => {
        step(open[name]);
        for (const [code, suffix] of [[CODE, 'Enter'], [LETTERS, 'Tab'], ['SPXKH03101135', 'Enter']]) {
            const el = focusBox(id, 'sokha');
            wait(1500);
            expect(scan(code, suffix).defaultPrevented).toBe(true);
            expect([ran(), el.value, document.activeElement === el]).toEqual([[], 'sokha', true]);
            expect(told('ម៉ាស៊ីនស្កេន')).toBe(true);
            expect(told(code)).toBe(false);
        }
    });

    it('ទិសផ្ទុយ ៖ កម្មវិធីចាំពាក្យសម្ងាត់វាយស្វ័យប្រវត្តិ (លេខទូរស័ព្ទ + Tab + ពាក្យសម្ងាត់ + Enter) ➜ មិនប៉ះ', () => {
        step(open.login);
        focusBox('loginEmailInput');
        wait(1500);
        expect(scan('0961234567', 'Tab', 5).defaultPrevented).toBe(false);
        focusBox('loginPasswordInput');
        expect(scan('Sokha-2024-Phnom8', 'Enter', 5).defaultPrevented).toBe(false);
        expect([ran(), field('loginEmailInput').value, field('loginPasswordInput').value, toasts]).toEqual([['submitLoginForm'], '0961234567', 'Sokha-2024-Phnom8', []]);
    });

    it.each(['Sokha-2024-Phnom8', 'sokha20241231', '0961234567', 'SOKHA2024', 'SOKHA-2024-AB'])('ទិសផ្ទុយ ៖ ពាក្យសម្ងាត់ «%s» វាយស្វ័យប្រវត្តិគ្មាន Enter ➜ នៅក្នុងប្រអប់', (password) => {
        step(open.login);
        focusBox('loginPasswordInput');
        wait(1500);
        type(password, 5);
        wait(SCANNER_UNSENT_NOTICE_MS + 50);
        expect([field('loginPasswordInput').value, toasts]).toEqual([password, []]);
    });

    it.each([1, 2, 3, 6, 12])('⛔ ផ្ទាំងបិទក្រោយតួទី %i នៃការស្កេន (Login ជោគជ័យ) ➜ កន្ទុយកូដមិនចូលប្រអប់ Barcode · មិនបញ្ជូនកូដកាត់', (head) => {
        step(open.login);
        focusBox('loginPasswordInput');
        wait(1500);
        type(CODE.slice(0, head));
        step(() => closeModal('loginModal'));
        const box = focusBox('hwScannerInput');
        expect(scan(CODE.slice(head)).defaultPrevented).toBe(true);
        expect([ran(), box.value, scanned, told('ស្កេនម្ដងទៀត')]).toEqual([[], '', [], true]);
    });

    it('⛔ ផ្ទាំងបិទកណ្តាលការស្កេន ហើយម៉ាស៊ីនផ្អាក · Enter យឺត ១០០ms ➜ Enter មិនចុចអ្វីលើទំព័រ', () => {
        step(open.login);
        focusBox('loginPasswordInput');
        wait(1500);
        type(CODE.slice(0, 5));
        step(() => closeModal('loginModal'));
        (document.activeElement as HTMLElement | null)?.blur?.();
        wait(400);
        type(CODE.slice(5));
        wait(90);
        expect(press('Enter').defaultPrevented).toBe(true);
        expect([ran(), scanned, field('hwScannerInput').value, told('ស្កេនម្ដងទៀត')]).toEqual([[], [], '', true]);
    });

    it('⛔ ផ្ទាំងចូលប្រព័ន្ធបិទដោយដៃមិនបាន ➜ សារមិនប្រាប់ឲ្យ «បិទផ្ទាំងនេះ»', () => {
        step(open.login);
        (document.activeElement as HTMLElement | null)?.blur?.();
        scan(CODE);
        expect(told(CODE)).toBe(true);
        expect(told('បិទផ្ទាំងនេះ')).toBe(false);
    });
});

describe('ង. តម្លៃ · លេខទូរស័ព្ទ · ការកំណត់', () => {
    const BOXES: [string, string, string][] = [['editBarcodePriceModal', 'editBcCodInput', '12.5'], ['editBarcodePriceModal', 'editBcDodInput', '3'], ['editPhoneModal', 'editPhoneInput', '0961234567'], ['exchangeRateModal', 'exchangeRateInput', '4100'],
        ['manualAdjustModal', 'manualDateInput', '2026-12-25'], ['manualAdjustModal', 'manualCodChangeInput', '-5'], ['manualAdjustModal', 'manualDodChangeInput', '2'], ['manualAdjustModal', 'manualCountChangeInput', '1'],
        ['lockerSettingsModal', 'lockerPrefixInput', 'ទូ'], ['lockerSettingsModal', 'lockerCountInput', '40']];

    it.each(BOXES)('⛔ %s · %s ➜ តម្លៃមុននៅដដែល · លេខកូដក្នុងសារ', (modal, id, value) => {
        step(() => openModalHelper(modal));
        for (const [code, suffix] of [[CODE, 'Enter'], [LETTERS, 'Tab']]) {
            const el = focusBox(id, value);
            wait(1500);
            expect(scan(code, suffix).defaultPrevented).toBe(true);
            expect([ran(), el.value, document.activeElement === el]).toEqual([[], value, true]);
            expect(told('(' + code + ') មិនបានបញ្ចូល')).toBe(true);
        }
        expect(scanned).toEqual([]);
    });

    it('⛔ Firefox · Safari ៖ ប្រអប់លេខទទួលអក្សរ ហើយ `value` នៅទទេ ➜ អក្សរស្កេនមិននៅមើលឃើញ', () => {
        step(() => openModalHelper('editBarcodePriceModal'));
        const el = focusBox('editBcCodInput');
        let raw = '';
        const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
        const browserBox: PropertyDescriptor & ThisType<HTMLInputElement> = {
            configurable: true,
            get() { return this === el ? (/^-?[0-9]*\.?[0-9]+$/.test(raw) ? raw : '') : native.get!.call(this); },
            set(v: string) { if (this === el) raw = v; else native.set!.call(this, v); },
        };
        Object.defineProperty(el, 'value', browserBox);
        Object.defineProperty(HTMLInputElement.prototype, 'value', browserBox);
        try {
            wait(1500);
            for (const c of LETTERS) { press(c, { shiftKey: /[A-Z]/.test(c) }); raw += raw.endsWith(c) && /[0-9]/.test(c) ? '' : c; wait(10); }
            raw = LETTERS;
            press('Enter');
        } finally {
            Object.defineProperty(HTMLInputElement.prototype, 'value', native);
        }
        expect([raw, told('(' + LETTERS + ') មិនបានបញ្ចូល')]).toEqual(['', true]);
    });

    it('⛔ ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab ➜ តម្លៃត្រឡប់មកវិញ · App ប្រាប់', () => {
        step(() => openModalHelper('editBarcodePriceModal'));
        const el = focusBox('editBcCodInput', '12.5');
        wait(1500);
        type(CODE);
        wait(SCANNER_UNSENT_NOTICE_MS + 50);
        expect([el.value, told(CODE), told('គ្មាន Enter/Tab')]).toEqual(['12.5', true, true]);
    });

    it('⛔ មនុស្សចុចសម្អាតប្រអប់កណ្តាលការស្កេន ➜ តម្លៃចាស់ដែលគេលុបមិនត្រឡប់មកវិញ', () => {
        step(() => openModalHelper('editPhoneModal'));
        const el = focusBox('editPhoneInput', '0961234567');
        wait(1500);
        type('7713');
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        Object.defineProperty(click, 'timeStamp', { value: clock });
        step(() => { el.dispatchEvent(click); el.value = ''; });
        scan('991400003');
        expect([ran(), el.value]).toEqual([[], '']);
    });

    it.each([['editBarcodePriceModal', 'editBcCodInput', '125.75', 45], ['editPhoneModal', 'editPhoneInput', '0961234567', 90], ['manualAdjustModal', 'manualCodChangeInput', '-5.25', 60], ['manualAdjustModal', 'manualDateInput', '2026-12-25', 80]])('ទិសផ្ទុយ ៖ %s · %s ➜ មនុស្សវាយ «%s» រួច Tab ➜ មិនប៉ះ', (modal, id, text, gap) => {
        step(() => openModalHelper(modal));
        const el = focusBox(id);
        wait(1500);
        type(text, gap);
        expect(press('Tab').defaultPrevented).toBe(false);
        expect([el.value, toasts]).toEqual([text, []]);
    });
});

describe('ច. ប្រអប់ដែលស្កេនបានពិត · បញ្ជីពេញ', () => {
    it('⛔ ឈ្មោះ Locker វាយដោយដៃ (`customLockerInput`) ៖ លេខកញ្ចប់មិនក្លាយជាឈ្មោះ Locker · ស្លាក Locker ស្កេនចូលបាន', () => {
        step(() => openModalHelper('lockerPickerModal'));
        const el = focusBox('customLockerInput', 'A5');
        wait(1500);
        scan(CODE);
        expect([el.value, told('(' + CODE + ') មិនបានបញ្ចូល')]).toEqual(['A5', true]);
        el.value = '';
        wait(1500);
        expect(scan('LOCKER-A12').defaultPrevented).toBe(false);
        expect(el.value).toBe('LOCKER-A12');
    });

    it('ទិសផ្ទុយ ៖ «🔗 Link កំណត់» ➜ QR ដែលម៉ាស៊ីនស្កេនអាន ចូលប្រអប់ ហើយ Enter ដំណើរការ', () => {
        step(() => openModalHelper('configModal'));
        const el = document.getElementById('setupLinkInput') as HTMLInputElement | null;
        if (!el) { expect(Object.values(GUARDED_FIELDS).flat()).not.toContain('setupLinkInput'); return; }
        el.focus();
        wait(1500);
        expect(scan('https-zoew-12345678901234').defaultPrevented).toBe(false);
        expect(el.value).toBe('https-zoew-12345678901234');
    });

    it('⛔ គ្រប់ប្រអប់អក្សររបស់ App ស្ថិតក្នុងក្រុមមួយ ៖ ប្រអប់ថ្មី ➜ សម្រេចថាការស្កេនធ្វើអ្វីនៅទីនោះ', () => {
        const OWN = ['hwScannerInput', 'batchBarcodeInput', 'palmSignBarcode', 'palmSignName', 'modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'];
        const SEARCH = ['entryListSearchInput', 'deletedSearchInput', 'customerDataTableSearchInput', 'searchPhoneInput', 'lockerListSearchInput'];
        const CODES = ['activationKeyInput', 'licenseInvitationCode', 'registerInviteInput', 'resetCodeInput', 'setupLinkInput', 'setupLookupCodeInput', 'firebaseConfigInput', 'sbDomainInput', 'sbKeyInput', 'sbUrlInput',
            'lookupApiUrlInput', 'sheetApiKeyInput', 'lookupApiHeaderNameInput', 'lookupApiHeaderValueInput', 'lookupApiPhoneFieldInput', 'lookupApiCodFieldInput', 'lookupApiDodFieldInput', 'ztoPalmProxyKeyInput', 'siApiUrlInput'];
        const root = path.resolve(import.meta.dirname, '../../../../ZoeW/src/app/components');
        const files = (fs.readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'));
        const found: string[] = [];
        for (const file of files) for (const tag of fs.readFileSync(path.join(root, file), 'utf8').match(/<(?:input|textarea)\b(?:[^>"'{]|"[^"]*"|\{(?:[^{}]|\{[^{}]*\})*\}|=>)*/g) || []) {
            const kind = /\btype="([a-z-]+)"/.exec(tag)?.[1] || 'text';
            if (['checkbox', 'radio', 'file', 'date', 'month', 'time', 'hidden', 'range', 'color'].includes(kind) || /\breadOnly\b/.test(tag)) continue;
            found.push(/\bid="([^"]+)"/.exec(tag)?.[1] || /\bid=\{([^}]+)\}/.exec(tag)?.[1] || file + ' ' + tag.slice(0, 60).replace(/\s+/g, ' '));
        }
        const guarded: string[] = Object.values(GUARDED_FIELDS).flat();
        expect(found.length).toBeGreaterThan(50);
        expect(guarded.filter((name) => !(REF_NAMES as readonly string[]).includes(name))).toEqual([]);
        expect(guarded.filter((name) => !found.includes(name))).toEqual([]);
        expect([...new Set(found)].filter((name) => ![...OWN, ...SEARCH, ...CODES, ...guarded].includes(name))).toEqual([]);
        expect([...OWN, ...SEARCH, ...CODES].filter((name) => guarded.includes(name))).toEqual([]);
    });
});

void scanState;
