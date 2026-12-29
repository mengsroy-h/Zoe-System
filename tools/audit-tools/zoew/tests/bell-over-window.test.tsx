/**
 * ⛔ A900 ៖ ចុចការជូនដំណឹងលើទូរស័ព្ទ ខណៈផ្ទាំងមួយកំពុងបើក ➜ «🔔» បើកពីលើផ្ទាំងនោះ (របា ☰ · 🔔 គូរពីលើផ្ទាំងទាំងអស់)
 *    វាស់លើកូដមុនកែ ៖ Back · Escape បិទផ្ទាំងដែលនៅក្រោម (រូប Sign · លេខដែលវាយ បាត់ដោយមើលមិនឃើញ) ហើយ 🔔 នៅបើក ·
 *    លើផ្ទាំងកញ្ចប់ ឬផ្ទាំងចូលគណនី Back មិនបិទអ្វីសោះ ឬបង្រួម App · អក្សរ និងការស្កេនចូលប្រអប់ដែលនៅក្រោម 🔔
 * ច្បាប់ ៖ ស្រទាប់ដែលមើលឃើញលើគេ (☰ · 🔔) ទទួល Back · Escape · Tab · focus · ការស្កេន ហើយផ្ទាំងក្រោមនៅដដែល
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toasts: [] as string[], signed: [] as string[], cancelled: 0 }));
vi.mock('../../../../ZoeW/src/features/zto-palm-sign', async (orig) => ({ ...(await orig<any>()), acceptPalmSignBarcode: (code: string) => { h.signed.push(code); return true; } }));
vi.mock('../../../../ZoeW/src/features/license-invitations', async (orig) => {
    const real = await orig<any>();
    return { ...real, cancelLicenseInvitation: () => { h.cancelled++; return real.cancelLicenseInvitation(); } };
});

import { firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { modalIsOpen, type ModalId } from '../../../../ZoeW/src/core/modals';
import { handleServiceWorkerMessage } from '../../../../ZoeW/src/features/push';
import { listenModalFocusTrap } from '../../../../ZoeW/src/app/behaviors/modal-focus-trap';
import { noteScannerClick, noteScannerKeyDown } from '../../../../ZoeW/src/app/behaviors/scanner-input';
import { startGlobalDismissals } from '../../../../ZoeW/src/app/lifecycle/boot';
import { handleNativeBack } from '../../../../ZoeW/src/app/lifecycle/native-shell';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { backLayerOpen, setupWebBack } from '../../../../ZoeW/src/app/lifecycle/web-back';
import { DrawerBackdrop } from '../../../../ZoeW/src/app/components/DrawerBackdrop';
import { NotifyDrawer } from '../../../../ZoeW/src/app/components/NotifyDrawer';
import { SideDrawer } from '../../../../ZoeW/src/app/components/SideDrawer';
import { ActivationModal } from '../../../../ZoeW/src/app/components/modals/ActivationModal';
import { BatchScanModal } from '../../../../ZoeW/src/app/components/modals/BatchScanModal';
import { ExchangeRateModal } from '../../../../ZoeW/src/app/components/modals/ExchangeRateModal';
import { LoginModal } from '../../../../ZoeW/src/app/components/modals/LoginModal';
import { Modal } from '../../../../ZoeW/src/app/components/modals/Modal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import { openModalHelper } from '../../../../ZoeW/src/ui/modal';
import * as toast from '../../../../ZoeW/src/ui/toast';
import '../../../../ZoeW/src/app/flush';
import { byId, mount, step, unmount } from './native/react-harness';
import { acceptFixtureSession } from './helpers/accepted-session';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const CODE = '77135550001';
const live: FakeWatcher[] = [];
class FakeWatcher {
    onclose: (() => void) | null = null;
    constructor() { live.push(this); }
    destroy() { live.splice(live.indexOf(this), live.includes(this) ? 1 : 0); }
}
/** Back របស់ Chrome លើ Android ៖ watcher ចុងក្រោយទទួល · គ្មាន watcher ➜ ចេញពី App */
const webBack = () => {
    const top = live.pop();
    if (!top) return 'left the app';
    step(() => top.onclose?.());
    return 'handled';
};

let scope: LifecycleScope;
let clock = 50000;
const pushPressed = () => step(() => handleServiceWorkerMessage({ type: 'zoew-open-notify' }));
const show = (id: ModalId) => step(() => openModalHelper(id));
const open = () => [uiState.notifyDrawerOpen, ...uiState.modalStack.filter((id) => modalIsOpen(id))];
const input = (id: string) => byId(id) as HTMLInputElement;

function press(key: string, extra: Partial<KeyboardEventInit> = {}) {
    const target = (document.activeElement || document.body) as HTMLElement;
    const code = /^[0-9]$/.test(key) ? 'Digit' + key : key;
    const event = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true, ...extra });
    Object.defineProperty(event, 'timeStamp', { value: clock });
    step(() => { target.dispatchEvent(event); });
    if (event.defaultPrevented) return event;
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && key.length === 1) target.value += key;
    if (key === 'Enter' && target instanceof HTMLButtonElement) step(() => target.click());
    return event;
}

function scan(code: string, suffix = 'Enter') {
    for (const c of code) { press(c); clock += 8; }
    press(suffix);
    clock += 3000;
}

beforeEach(() => {
    h.toasts.length = 0; h.signed.length = 0; h.cancelled = 0; live.length = 0; clock += 100000;
    vi.stubGlobal('CloseWatcher', FakeWatcher);
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ANDROID);
    vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { h.toasts.push(String(message)); return 0; });
    const options = { databaseURL: 'https://bell-over-window.firebaseio.com' };
    Object.assign(firebaseState, { db: { app: { options } }, auth: { currentUser: { uid: 'staff' }, app: { options } }, firebaseConfig: options, sessionExpiryCheck: 'live', serverClockTrusted: true, serverTimeOffsetMs: 0 });
    acceptFixtureSession();
    mount(<><SideDrawer /><DrawerBackdrop /><NotifyDrawer /><PhoneModal /><LoginModal /><ActivationModal /><ExchangeRateModal /><BatchScanModal />
        <Modal id="ztoPalmSignModal"><div className="modal-content"><button type="button" id="signCloseBtn">បិទ</button></div></Modal></>);
    step(() => {
        Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false, drawerOpen: false, notifyDrawerOpen: false, moreMenuOpen: false, currentAppPage: 'entry', entryScanMode: 'parcel' });
        securityState.appIsLocked = false; scanState.pendingBarcode = '';
    });
    scope = createLifecycleScope();
    startGlobalDismissals(scope);
    setupWebBack(scope);
    listenModalFocusTrap(scope);
    document.addEventListener('keydown', noteScannerKeyDown, true);
    document.addEventListener('click', noteScannerClick, true);
});

afterEach(() => {
    document.removeEventListener('keydown', noteScannerKeyDown, true);
    document.removeEventListener('click', noteScannerClick, true);
    step(() => { Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false, drawerOpen: false, notifyDrawerOpen: false }); });
    scope.dispose();
    unmount();
    Object.assign(firebaseState, { db: null, auth: null, firebaseConfig: null, sessionExpiryCheck: 'pending', serverClockTrusted: false });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('⛔ A900 ៖ ចុចការជូនដំណឹងខណៈផ្ទាំងបើក ➜ Back បិទ 🔔 មុន ហើយផ្ទាំងក្រោមនៅដដែល', () => {
    it('⛔ Chrome លើ Android ៖ Back ទី ១ = 🔔 · Back ទី ២ = ផ្ទាំង · Back ទី ៣ = ចេញពី App', () => {
        show('exchangeRateModal');
        input('exchangeRateInput').value = '4125';
        pushPressed();
        expect(open()).toEqual([true, 'exchangeRateModal']);
        expect(webBack()).toBe('handled');
        expect([open(), input('exchangeRateInput').value]).toEqual([[false, 'exchangeRateModal'], '4125']);
        expect(webBack()).toBe('handled');
        expect(open()).toEqual([false]);
        expect(webBack()).toBe('left the app');
    });

    it('⛔ កុំព្យូទ័រ ៖ Escape ទី ១ = 🔔 · Escape ទី ២ = ផ្ទាំង', () => {
        show('ztoPalmSignModal');
        pushPressed();
        press('Escape');
        expect(open()).toEqual([false, 'ztoPalmSignModal']);
        press('Escape');
        expect(open()).toEqual([false]);
    });

    it('⛔ App Android ៖ ផ្ទាំងធម្មតា · ផ្ទាំងកញ្ចប់ · ផ្ទាំងចូលគណនី · ផ្ទាំង License ➜ Back បិទ 🔔 មិនបង្រួម App', () => {
        for (const id of ['exchangeRateModal', 'phoneModal', 'loginModal', 'activationModal'] as const) {
            step(() => { Object.assign(uiState, { modalDisplay: {}, modalStack: [], isModalOpen: false }); });
            show(id);
            pushPressed();
            h.cancelled = 0;
            const minimize = vi.fn();
            step(() => handleNativeBack(minimize));
            expect([open(), minimize.mock.calls.length, h.cancelled], id).toEqual([[false, id], 0, 0]);
        }
    });

    it('⛔ ផ្ទាំងចូលគណនី + 🔔 ➜ Back របស់ Chrome បិទ 🔔 មិនចេញពី App', () => {
        show('loginModal');
        expect(backLayerOpen()).toBe(false);
        pushPressed();
        expect(backLayerOpen()).toBe(true);
        expect(webBack()).toBe('handled');
        expect(open()).toEqual([false, 'loginModal']);
        expect(backLayerOpen()).toBe(false);
    });
});

describe('⛔ A900 ៖ អក្សរ focus និងការស្កេនមិនចូលផ្ទាំងដែលនៅក្រោម 🔔', () => {
    it('⛔ ប្រអប់ក្នុងផ្ទាំងកំពុង focus ➜ 🔔 បើក ➜ អក្សរដែលវាយមិនចូលប្រអប់ដែលមើលមិនឃើញ', () => {
        show('exchangeRateModal');
        step(() => input('exchangeRateInput').focus());
        input('exchangeRateInput').value = '4100';
        pushPressed();
        expect(byId('exchangeRateModal').contains(document.activeElement)).toBe(false);
        press('9');
        expect(input('exchangeRateInput').value).toBe('4100');
    });

    it('⛔ Tab និង Shift+Tab វិលក្នុង 🔔 · focus ទៅប្រអប់ក្រោម ➜ ត្រឡប់មក 🔔', () => {
        show('exchangeRateModal');
        pushPressed();
        for (const shiftKey of [false, true]) {
            press('Tab', { shiftKey });
            expect(byId('notifyDrawer').contains(document.activeElement)).toBe(true);
        }
        step(() => input('exchangeRateInput').focus());
        expect(byId('notifyDrawer').contains(document.activeElement)).toBe(true);
    });

    it('⛔ «📋 បញ្ចូលច្រើន» ក្រោម 🔔 ➜ ការស្កេនមិនបាត់ដោយស្ងៀម · មិនចុចប៊ូតុងក្នុង 🔔 · បញ្ជីនៅដដែល', () => {
        show('batchScanModal');
        input('batchBarcodeInput').value = '77100000001\n';
        pushPressed();
        press('Tab');
        const focused = document.activeElement;
        for (const suffix of ['Enter', 'Tab']) {
            h.toasts.length = 0;
            scan(CODE, suffix);
            expect(h.toasts.filter((t) => t.includes(CODE)), suffix).toHaveLength(1);
            expect([open(), input('batchBarcodeInput').value], suffix).toEqual([[true, 'batchScanModal'], '77100000001\n']);
            expect(document.activeElement, suffix).toBe(focused);
        }
    });

    it('⛔ «✍️ Sign» ក្រោម 🔔 ➜ ការស្កេនមិនធ្វើការងារ Sign ដែលមើលមិនឃើញ · ប្រាប់ជានិច្ច', () => {
        show('ztoPalmSignModal');
        pushPressed();
        scan(CODE);
        expect(h.signed).toEqual([]);
        expect(h.toasts.filter((t) => t.includes(CODE))).toHaveLength(1);
        press('Escape');
        scan(CODE);
        expect(h.signed).toEqual([CODE]);
    });
});

describe('ទិសផ្ទុយ ៖ គ្មានផ្ទាំងក្រោម ឬគ្មាន 🔔 ➜ ដូចធម្មតា', () => {
    it('🔔 តែមួយ ➜ Back បិទ 🔔 · ផ្ទាំងតែមួយ ➜ Back បិទផ្ទាំង · ប្រអប់ក្នុងផ្ទាំងរក្សា focus', () => {
        pushPressed();
        expect(webBack()).toBe('handled');
        expect(open()).toEqual([false]);
        show('exchangeRateModal');
        step(() => input('exchangeRateInput').focus());
        expect(document.activeElement).toBe(input('exchangeRateInput'));
        press('Escape');
        expect(open()).toEqual([false]);
    });

    it('🔔 បើក ខណៈប៊ូតុងលើទំព័រកំពុង focus ➜ focus មិនត្រូវប៉ះ', () => {
        const button = document.body.appendChild(document.createElement('button'));
        step(() => button.focus());
        pushPressed();
        expect(document.activeElement).toBe(button);
        button.remove();
    });

    it('ផ្ទាំងចូលគណនីតែឯង ➜ App Android បង្រួមដូចដើម', () => {
        show('loginModal');
        const minimize = vi.fn();
        step(() => handleNativeBack(minimize));
        expect([minimize.mock.calls.length, open()]).toEqual([1, [false, 'loginModal']]);
    });
});
