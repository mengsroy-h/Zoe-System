/**
 * ⛔ A859 ៖ ZoeW ក្នុង Chrome ឬ PWA លើ Android ៖ Back (ប៊ូតុង ឬអូសគែម) ពេលមានផ្ទាំង ម៉ឺនុយ ឬរបា Slide បើក បិទ App ទាំងមូល ➜ លេខ និងទឹកប្រាក់ដែលកំពុងវាយបាត់។
 *    ឥឡូវ Back បិទស្រទាប់លើគេមុន តាម `CloseWatcher` របស់ Chrome (ដូច App Android) ៖
 *    ក. ម្តង = ស្រទាប់មួយ · ម៉ឺនុយ ➜ របា Slide (គូរពីលើប្រអប់ · A900) ➜ ប្រអប់ · ផ្ទាំងសួរ = «ត្រឡប់ក្រោយ»
 *    ខ. គ្មានស្រទាប់ · ចាក់សោ App · ផ្ទាំងចូលគណនី ➜ មិនចាប់ Back (browser ចាត់ចែង)
 *    គ. Escape មិនបិទពីរស្រទាប់ · ប្រអប់កំពុងរង់ចាំ (noDismiss) ➜ នៅដដែល ហើយ Back បន្ទាប់នៅតែមិនបិទ App
 *    ឃ. iPhone · កុំព្យូទ័រ · App Android · browser គ្មាន CloseWatcher ➜ ដូចដើម
 *    ង. ផ្ទាំងផ្ទៀងផ្ទាត់វគ្គ (ទូរស័ព្ទភ្ញាក់ ➜ ម៉ោង Server មិនទាន់ច្បាស់) ប្តូរតែ firebaseState ➜ watcher ត្រូវតាមវាដែរ
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseState, scanState, securityState, uiState } from '../../../../ZoeW/src/core/state';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { backLayerOpen, setupWebBack } from '../../../../ZoeW/src/app/lifecycle/web-back';
import { startGlobalDismissals } from '../../../../ZoeW/src/app/lifecycle/boot';
import { createLifecycleScope, type LifecycleScope } from '../../../../ZoeW/src/platform/lifecycle-scope';
import { AskModal } from '../../../../ZoeW/src/app/components/modals/AskModal';
import { ExchangeRateModal } from '../../../../ZoeW/src/app/components/modals/ExchangeRateModal';
import { Modal } from '../../../../ZoeW/src/app/components/modals/Modal';
import { PhoneModal } from '../../../../ZoeW/src/app/components/modals/PhoneModal';
import * as native from '../../../../ZoeW/src/platform/native';
import { askInApp } from '../../../../ZoeW/src/ui/ask';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { acceptLocalAuthSession } from '../../../../ZoeW/src/services/local-logout-intent';
import '../../../../ZoeW/src/app/flush';
import { mount, step, unmount } from './native/react-harness';
import { loginBackendScope } from '../../../../ZoeW/src/services/backend-scope';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const live: FakeWatcher[] = [];
class FakeWatcher {
    onclose: (() => void) | null = null;
    constructor() { live.push(this); }
    destroy() { live.splice(live.indexOf(this), live.includes(this) ? 1 : 0); }
}
/** Chrome បញ្ជូន Back ឲ្យ watcher ចុងក្រោយ · គ្មាន watcher ➜ បិទ App */
const back = () => {
    const top = live.pop();
    if (!top) return 'left the app';
    step(() => top.onclose?.());
    return 'handled';
};
let scope: LifecycleScope;
const start = (agent = ANDROID) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
    scope = createLifecycleScope();
    startGlobalDismissals(scope);
    setupWebBack(scope);
};
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); step(() => {}); };
/** ដំណឹងចុងក្រោយរបស់ store ទាំងអស់មកដល់រួច ➜ តេស្តមិនជាប់ដោយសារដំណឹងចាស់ដែលមកយឺត */
const quiet = async () => { await settle(); for (let i = 0; i < 6; i++) await Promise.resolve(); };

beforeEach(() => {
    live.length = 0;
    vi.stubGlobal('CloseWatcher', FakeWatcher);
    vi.stubGlobal('confirm', vi.fn(() => true));
    firebaseState.auth = null as never;
    step(() => {
        uiState.modalDisplay = {}; uiState.modalStack = []; uiState.isModalOpen = false; uiState.drawerOpen = false; uiState.notifyDrawerOpen = false; uiState.moreMenuOpen = false;
        securityState.appIsLocked = false;
    });
    mount(<><PhoneModal /><ExchangeRateModal /><Modal id="configModal"><div className="modal-content" /></Modal><Modal id="loginModal" noDismiss><div className="modal-content" /></Modal><Modal id="ztoPalmSignModal" noDismiss><div className="modal-content" /></Modal><AskModal /></>);
});
afterEach(() => {
    step(() => { for (const id of ['askModal', 'phoneModal', 'exchangeRateModal', 'configModal', 'loginModal', 'ztoPalmSignModal'] as const) closeModal(id); uiState.drawerOpen = false; uiState.moreMenuOpen = false; });
    scope.dispose();
    unmount();
    Object.assign(firebaseState, { auth: null, firebaseConfig: null, sessionExpiryCheck: 'pending', serverClockTrusted: false });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('Android (Chrome · PWA)', () => {
    it('ប្រអប់បើក ➜ Back បិទប្រអប់ · បន្ទាប់មក Back ជារបស់ browser', () => {
        start();
        expect(back()).toBe('left the app');
        step(() => openModalHelper('exchangeRateModal'));
        expect(back()).toBe('handled');
        expect(modalIsOpen('exchangeRateModal')).toBe(false);
        expect(back()).toBe('left the app');
    });

    it('ម៉ឺនុយ ➜ របា Slide ➜ ប្រអប់ ៖ ម្តងមួយស្រទាប់', () => {
        start();
        step(() => { uiState.drawerOpen = true; });
        step(() => openModalHelper('exchangeRateModal'));
        step(() => { uiState.moreMenuOpen = true; });
        expect(back()).toBe('handled');
        expect([uiState.moreMenuOpen, modalIsOpen('exchangeRateModal'), uiState.drawerOpen]).toEqual([false, true, true]);
        expect(back()).toBe('handled');
        expect([modalIsOpen('exchangeRateModal'), uiState.drawerOpen]).toEqual([true, false]);
        expect(back()).toBe('handled');
        expect(modalIsOpen('exchangeRateModal')).toBe(false);
        expect(back()).toBe('left the app');
    });

    it('⛔ ម៉ឺនុយ «⋯» បើកតែឯង (គ្មានផ្ទាំង) ➜ Back បិទម៉ឺនុយ មិនចេញពី App', () => {
        start();
        step(() => { uiState.moreMenuOpen = true; });
        expect(back()).toBe('handled');
        expect(uiState.moreMenuOpen).toBe(false);
        expect(back()).toBe('left the app');
    });

    it('⛔ វាយអក្សរធម្មតា រួចចុច Back ភ្លាម ➜ Back នៅតែបិទផ្ទាំង (មានតែ Escape ដែលរាប់ជាបិទរួច)', () => {
        start();
        step(() => openModalHelper('exchangeRateModal'));
        step(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true, cancelable: true })); });
        expect(back()).toBe('handled');
        expect(modalIsOpen('exchangeRateModal')).toBe(false);
    });

    it('⛔ ផ្ទាំងសួរលុប ➜ Back = «ត្រឡប់ក្រោយ» (មិនលុប)', async () => {
        start();
        let answer: boolean | undefined;
        step(() => { void askInApp('លុប?', '🗑️ លុប', () => true).then((yes) => { answer = yes; }); });
        expect(back()).toBe('handled');
        await settle();
        expect(answer).toBe(false);
        expect(confirm).not.toHaveBeenCalled();
    });

    it('⛔ កញ្ចប់កំពុងវាយលេខ ➜ Back មិនបិទ App ហើយលេខដែលវាយនៅដដែល (ប្រអប់នេះបិទតែដោយប៊ូតុង)', async () => {
        start();
        step(() => { openModalHelper('phoneModal'); scanState.pendingBarcode = 'P1'; });
        for (let i = 0; i < 2; i++) {
            expect(back()).toBe('handled');
            await settle();
            expect([modalIsOpen('phoneModal'), scanState.pendingBarcode]).toEqual([true, 'P1']);
        }
        step(() => { scanState.pendingBarcode = ''; });
    });

    it('បិទដោយប៊ូតុង ➜ watcher រលាយ · បើកប្រអប់ផ្សេងភ្លាម ➜ នៅចាប់ Back', () => {
        start();
        step(() => openModalHelper('exchangeRateModal'));
        step(() => { closeModal('exchangeRateModal'); openModalHelper('phoneModal'); });
        expect(live).toHaveLength(1);
        step(() => closeModal('phoneModal'));
        expect(live).toHaveLength(0);
        expect(back()).toBe('left the app');
    });

    it('⛔ ប្រអប់កំពុងរង់ចាំចម្លើយ (noDismiss) ➜ នៅបើក · Back បន្ទាប់មិនបិទ App', () => {
        start();
        step(() => openModalHelper('ztoPalmSignModal'));
        for (let i = 0; i < 3; i++) {
            expect(back()).toBe('handled');
            expect(modalIsOpen('ztoPalmSignModal')).toBe(true);
        }
    });

    it('⛔ ចាក់សោ App · ផ្ទាំងចូលគណនី ➜ មិនចាប់ Back', () => {
        start();
        step(() => openModalHelper('exchangeRateModal'));
        step(() => { securityState.appIsLocked = true; });
        expect([backLayerOpen(), back()]).toEqual([false, 'left the app']);
        expect(modalIsOpen('exchangeRateModal')).toBe(true);
        step(() => { securityState.appIsLocked = false; closeModal('exchangeRateModal'); openModalHelper('loginModal'); });
        expect(back()).toBe('left the app');
    });

    it('⛔ ទូរស័ព្ទភ្ញាក់ ៖ ផ្ទាំងផ្ទៀងផ្ទាត់វគ្គ ➜ មិនចាប់ Back · ផ្ទៀងផ្ទាត់រួច ➜ ប្រអប់ដែលនៅបើកនៅតែចាប់ Back', async () => {
        step(() => {
            Object.assign(firebaseState, { firebaseConfig: { databaseURL: 'https://web-back.invalid' }, auth: { currentUser: { uid: 'web-back' } }, sessionExpiryCheck: 'live', serverClockTrusted: true });
            acceptLocalAuthSession(firebaseState.auth, loginBackendScope(), firebaseState.auth.currentUser);
        });
        start();
        step(() => openModalHelper('exchangeRateModal'));
        await quiet();
        expect([backLayerOpen(), live.length]).toEqual([true, 1]);
        step(() => { firebaseState.serverClockTrusted = false; });
        await quiet();
        expect([backLayerOpen(), live.length]).toEqual([false, 0]);
        step(() => { uiState.themeDark = !uiState.themeDark; });
        await quiet();
        step(() => { firebaseState.serverClockTrusted = true; });
        await quiet();
        expect([backLayerOpen(), live.length]).toEqual([true, 1]);
        expect(back()).toBe('handled');
        expect(modalIsOpen('exchangeRateModal')).toBe(false);
    });

    it('Config ពីលើផ្ទាំងចូលគណនី ➜ Back បិទ Config ហើយផ្ទាំងចូលគណនីនៅដដែល', async () => {
        start();
        step(() => openModalHelper('loginModal'));
        await quiet();
        expect(live).toHaveLength(0);
        step(() => openModalHelper('configModal'));
        await quiet();
        expect(back()).toBe('handled');
        await quiet();
        expect([modalIsOpen('configModal'), modalIsOpen('loginModal'), live.length]).toEqual([false, true, 0]);
        expect(back()).toBe('left the app');
    });

    it('⛔ Escape របស់ក្តារចុច ➜ បិទតែមួយស្រទាប់ (Chrome បញ្ជូន Escape ឲ្យ CloseWatcher ដែរ)', () => {
        start();
        step(() => { uiState.drawerOpen = true; });
        step(() => openModalHelper('exchangeRateModal'));
        step(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
        expect(back()).toBe('handled');
        expect([modalIsOpen('exchangeRateModal'), uiState.drawerOpen]).toEqual([true, false]);
        vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);
        expect(back()).toBe('handled');
        expect(modalIsOpen('exchangeRateModal')).toBe(false);
    });

    it('លែងប្រើ (dispose) ➜ គ្មាន watcher សល់', () => {
        start();
        step(() => openModalHelper('exchangeRateModal'));
        scope.dispose();
        expect(live).toHaveLength(0);
    });
});

describe('កន្លែងដែលមិនប៉ះ', () => {
    it('iPhone · កុំព្យូទ័រ · App Android · browser គ្មាន CloseWatcher', () => {
        const open = () => { step(() => openModalHelper('exchangeRateModal')); const n = live.length; step(() => closeModal('exchangeRateModal')); scope.dispose(); return n; };
        start('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1');
        expect(open()).toBe(0);
        start('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36');
        expect(open()).toBe(0);
        const app = vi.spyOn(native, 'isNativeAndroid').mockReturnValue(true);
        start();
        expect(open()).toBe(0);
        app.mockRestore();
        vi.stubGlobal('CloseWatcher', undefined);
        start();
        expect(open()).toBe(0);
        vi.stubGlobal('CloseWatcher', class { constructor() { throw new Error('InvalidStateError'); } });
        start();
        expect(open()).toBe(0);
    });
});
