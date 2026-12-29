import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../../ZoeW/src/app/App';
import { AppErrorBoundary } from '../../../../ZoeW/src/app/components/shell/AppErrorBoundary';
import { documentBaseTitle } from '../../../../ZoeW/src/app/components/shell/DocumentEffects';
import { elementOf } from '../../../../ZoeW/src/app/refs';
import { bootApplication } from '../../../../ZoeW/src/app/lifecycle/boot';
import { MODAL_IDS } from '../../../../ZoeW/src/core/modals';
import { chromeTrackState, dataState, firebaseState, lookupState, scanState, securityState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { ACTIVE_LOCKER_KEY, LOCKER_COUNT_KEY, LOCKER_PREFIX_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { initAppLock } from '../../../../ZoeW/src/features/app-lock';
import { labelPrinterState } from '../../../../ZoeW/src/features/label-printer';
import { chooseLocker, openLockerPicker, openLockerSettingsModal } from '../../../../ZoeW/src/features/locker';
import { triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { palmSignOutboxState } from '../../../../ZoeW/src/features/palm-sign-outbox';
import { PIN_PROMPT_MESSAGES } from '../../../../ZoeW/src/features/pin';
import { PRICE_EXIT_LABEL } from '../../../../ZoeW/src/core/text';
import { SCAN_EVIDENCE_EXIT_LABEL } from '../../../../ZoeW/src/services/scan-pending';
import { ZTO_FAST_MODE_HINT } from '../../../../ZoeW/src/features/zto-list-sync';
import { refreshZtoAutoCloseUi } from '../../../../ZoeW/src/features/zto-status';
import { NOTIFY_GROUP_EXPIRY } from '../../../../ZoeW/src/features/notifications';
import { emptySheetImportView } from '../../../../ZoeW/src/features/sheet-import-view';
import { buildHistoryRowModel } from '../../../../ZoeW/src/app/components/history/rowModel';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import { BOOT_REVEAL_CLEANUP_MS, BOOT_SPLASH_FALLBACK_MS, BOOT_SPLASH_MIN_MS, revealAppAfterBoot } from '../../../../ZoeW/src/ui/boot-splash';
import { renderLockerList } from '../../../../ZoeW/src/ui/entry-list';
import { renderHistory } from '../../../../ZoeW/src/ui/history-render';
import { toggleMoreDropdown } from '../../../../ZoeW/src/features/more-menu';
import { showToast } from '../../../../ZoeW/src/ui/toast';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { byId, mount, step, unmount } from './native/react-harness';
import { type ManualScanFill } from '../../../../ZoeW/src/core/scan-report';

// App ពិតទាំងមូល (`App.tsx` · `AppShell`) គូរម្តង ➜ state ប្តូរម្តងមួយ ➜ អ្វីដែលបុគ្គលិកឃើញត្រូវប្តូរតាម ទាំងពេលបើក និងពេលបិទ។
// តែ boot ប៉ុណ្ណោះដែលជំនួស (គ្មាន listener · SDK · កាមេរ៉ាក្នុងតេស្តនេះ)។
vi.mock('../../../../ZoeW/src/app/lifecycle/boot', () => ({ bootApplication: vi.fn() }));

const SHEET_LOOKUP = JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' });
const STORES: any[] = [chromeTrackState, dataState, firebaseState, lookupState, scanState, securityState, uiState, ztoState, viewState, labelPrinterState, palmSignOutboxState];
let before: Array<[any, Record<string, unknown>]>;
const text = (el: Element) => (el.textContent || '').replace(/\s+/g, ' ').trim();
const t = (id: string) => text(byId(id));
const shown = (id: string) => byId(id).style.display;
const has = (id: string, cls: string) => byId(id).classList.contains(cls);
const texts = (selector: string) => [...document.querySelectorAll(selector)].map(text);
const click = (el: Element) => step(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
const pick = (id: string, value: string) => step(() => {
    const select = byId(id) as HTMLSelectElement;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    before = STORES.map((store) => [store, { ...store }]);
    mount(<App />);
});
afterEach(() => {
    unmount();
    for (const [store, fields] of before) for (const key of Object.keys(fields)) if (!Object.is(store[key], fields[key])) store[key] = fields[key];
    vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals();
    document.body.removeAttribute('class'); document.body.removeAttribute('style');
});

describe('ផ្ទាំងគ្រប់ប្រភេទ', () => {
    it('ផ្ទាំងនីមួយៗបើកឃើញចំណងជើង និងប៊ូតុងមានឈ្មោះ រួចបិទវិញ', () => {
        expect(MODAL_IDS.length).toBeGreaterThan(30);
        const wrong: string[] = [];
        step(() => { uiState.askQuestion = { text: 'សំណួរ', yes: 'យល់ព្រម' }; });
        for (const id of MODAL_IDS) {
            step(() => { openModalHelper(id); });
            const el = document.getElementById(id);
            if (!el || el.style.display !== 'flex') { wrong.push(id + ' មិនបើក'); continue; }
            if (!text(el.querySelector('h2, h3') || document.createElement('i'))) wrong.push(id + ' គ្មានចំណងជើង');
            const buttons = [...el.querySelectorAll('button')];
            if (!buttons.length) wrong.push(id + ' គ្មានប៊ូតុង');
            for (const b of buttons) if (!text(b) && !b.getAttribute('aria-label') && !b.title) wrong.push(id + ' ប៊ូតុងគ្មានឈ្មោះ');
            step(() => { closeModal(id); });
            if ((el.style.display as string) !== 'none') wrong.push(id + ' មិនបិទ');
        }
        expect(wrong).toEqual([]);
        expect(vi.mocked(bootApplication)).toHaveBeenCalled();
    });

    it('អត្ថបទដែល state ផ្តល់ បង្ហាញក្នុងផ្ទាំងរបស់វា', () => {
        const fields: Array<[string, string]> = [['callMarkPhoneText', 'callMarkPhoneText'], ['editBcPcText', 'editBcPcText'], ['editModalBarcodeText', 'editModalBarcodeText'],
            ['exportFilterLabel', 'exportFilterLabel'], ['listModalPhoneText', 'listModalPhoneText'], ['ztoSyncModalNote', 'ztoSyncModalNote'],
            ['pinModalDesc', 'pinPromptVerifyText'], ['appLockMsg', 'appLockMessage'], ['selectedFilterTitle', 'selectedFilterTitle'], ['count', 'historyCountText']];
        for (const [id, field] of fields) {
            step(() => { (viewState as any)[field] = 'គំរូ ' + field; });
            expect(t(id), id).toBe('គំរូ ' + field);
        }
    });

    it('ក្តារចុចបើក ➜ តែផ្ទាំងដែលកំពុងវាយប៉ុណ្ណោះទទួលទំហំថ្មី', () => {
        step(() => { openModalHelper('editPhoneModal'); uiState.modalKeyboardFit = { id: 'editPhoneModal', shift: 12, max: 300, hold: true } as any; });
        expect(byId('editPhoneModal').className).toBe('modal modal-kb modal-kb-hold');
        expect(byId('editPhoneModal').style.getPropertyValue('--modal-kb-max')).toBe('300px');
        expect(byId('configModal').classList.contains('modal-kb')).toBe(false);
        step(() => { uiState.modalKeyboardFit = null as any; });
        expect(byId('editPhoneModal').className).toBe('modal');
    });
});

describe('ការចាក់សោ និងការបើក App', () => {
    it('អេក្រង់ចាក់សោ ៖ សារ · ប៊ូតុងក្រយៅដៃ · ពេលកំពុងផ្ទៀង · វគ្គផុតកំណត់', () => {
        const bio = () => byId('appLockBiometricBtn') as HTMLButtonElement, submit = () => byId('appLockSubmitBtn') as HTMLButtonElement;
        expect([has('appLockScreen', 'is-open'), bio().classList.contains('hidden')]).toEqual([false, true]);
        step(() => { viewState.appLockOpen = true; viewState.appLockBiometricVisible = true; });
        expect([has('appLockScreen', 'is-open'), bio().classList.contains('hidden'), bio().disabled, submit().disabled]).toEqual([true, false, false, false]);
        const idle = text(bio());
        step(() => { securityState.appLockBusy = true; });
        expect([bio().disabled, submit().disabled]).toEqual([true, true]);
        expect(text(bio())).not.toBe(idle);
        expect(document.body.classList.contains('app-locked')).toBe(true);
        step(() => { viewState.appLockOpen = false; securityState.appLockBusy = false; });
        expect([has('appLockScreen', 'is-open'), document.body.classList.contains('app-locked')]).toEqual([false, false]);
        step(() => { firebaseState.auth = { currentUser: { uid: 'uid-a' } } as any; firebaseState.sessionExpiryCheck = 'pending'; });
        const card = () => document.querySelector('[data-session-verification]')!;
        const checking = text(card().querySelector('h2')!);
        expect([has('appLockScreen', 'is-open'), byId('appLockSubmitBtn').closest('.app-lock-card')!.classList.contains('hidden')]).toEqual([true, true]);
        step(() => { firebaseState.sessionExpiryCheck = 'expired'; });
        expect(text(card().querySelector('h2')!)).not.toBe(checking);
        expect((card().querySelector('.app-lock-submit') as HTMLButtonElement).disabled).toBe(true);
    });

    it('ផ្ទាំង PIN ៖ ប៊ូតុងក្រយៅដៃបង្ហាញតែពេលឧបករណ៍មាន ហើយចាក់សោពេលកំពុងស្កេន', () => {
        const btn = () => byId('pinBiometricBtn') as HTMLButtonElement;
        expect(btn().style.display).toBe('none');
        step(() => { viewState.pinBiometricVisible = true; });
        expect([btn().style.display, btn().disabled]).toEqual(['', false]);
        const idle = text(btn());
        step(() => { viewState.pinBiometricBusy = true; });
        expect(btn().disabled).toBe(true);
        expect(text(btn())).not.toBe(idle);
    });

    it('អេក្រង់បើក App ៖ បាត់តាមជំហាន ហើយបាត់ដោយខ្លួនឯង ទោះ boot គាំង', () => {
        const cls = () => byId('bootSplash').className;
        expect([viewState.bootSplashPhase, cls()]).toEqual(['shown', 'boot-splash']);
        step(() => { vi.advanceTimersByTime(BOOT_SPLASH_FALLBACK_MS - 1); });
        expect(cls()).toBe('boot-splash');
        step(() => { vi.advanceTimersByTime(1); });
        expect(cls()).toBe('boot-splash boot-splash-out');
        step(() => { vi.advanceTimersByTime(700); });
        expect(cls()).toBe('boot-splash boot-splash-out boot-splash-gone');
    });

    it('App រួចរាល់ ➜ អេក្រង់បើក App បាត់ភ្លាម មិនរង់ចាំពិដាន · ការប្រកាសម្តងទៀតមិនបង្ហាញវាវិញ', () => {
        vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16));
        const now = () => [viewState.bootSplashPhase, viewState.bootRevealing, byId('bootSplash').className];
        const reveal = () => step(() => { revealAppAfterBoot(); vi.advanceTimersByTime(BOOT_SPLASH_MIN_MS + 32); });
        expect(now()).toEqual(['shown', false, 'boot-splash']);
        reveal();
        expect(now()).toEqual(['out', true, 'boot-splash boot-splash-out']);
        step(() => { vi.advanceTimersByTime(BOOT_REVEAL_CLEANUP_MS); });
        expect(now()).toEqual(['gone', false, 'boot-splash boot-splash-out boot-splash-gone']);
        reveal();
        expect(now()).toEqual(['gone', false, 'boot-splash boot-splash-out boot-splash-gone']);
    });

    it('បដាកំណែថ្មី ៖ បង្ហាញតែពេលមាន · ✕ បិទ · Refresh ផ្ទុក App ឡើងវិញ', () => {
        const reload = vi.fn();
        vi.stubGlobal('location', { ...window.location, reload, href: window.location.href, search: '', hash: '' });
        expect(document.getElementById('zoeUpdateBanner')).toBeNull();
        step(() => { uiState.updateBannerOpen = true; });
        click(byId('zoeUpdateBanner').querySelector('.app-update-refresh')!);
        expect(reload).toHaveBeenCalledTimes(1);
        click(byId('zoeUpdateBanner').querySelector('.app-update-dismiss')!);
        expect([uiState.updateBannerOpen, document.getElementById('zoeUpdateBanner')]).toEqual([false, null]);
        step(() => { uiState.updateReady = true; });
        click(byId('notifyVersionSection').querySelector('.notify-refresh-btn')!);
        expect(reload).toHaveBeenCalledTimes(2);
    });

    it('ផ្នែកណាមួយដួល ➜ ផ្ទាំងប្រាប់ និងប៊ូតុងផ្ទុកឡើងវិញដើរ', () => {
        unmount();
        const reload = vi.fn(), Broken = () => { throw new Error('render'); };
        vi.stubGlobal('location', { ...window.location, reload });
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        mount(<AppErrorBoundary><Broken /></AppErrorBoundary>);
        quiet.mockRestore();
        click(byId('appCrashFallback').querySelector('.app-crash-reload')!);
        expect(reload).toHaveBeenCalledTimes(1);
    });
});

describe('ឯកសារទាំងមូល', () => {
    it('ចំណងជើង · ការចាក់សោ scroll · ថ្នាក់របស់ body · ទំហំរបារ ប្តូរតាម state', () => {
        const base = document.title, body = document.body.classList, root = document.documentElement.style;
        expect(documentBaseTitle(), 'ចំណងជើងដើមនៃទំព័រ').toBe(base);
        step(() => { uiState.isModalOpen = true; viewState.bootRevealing = true; viewState.perfLite = true; viewState.documentTitle = 'គំរូ ZoeW'; });
        expect([document.body.style.overflow, body.contains('boot-reveal'), body.contains('perf-lite'), document.title]).toEqual(['hidden', true, true, 'គំរូ ZoeW']);
        step(() => { uiState.isModalOpen = false; viewState.bootRevealing = false; viewState.perfLite = false; viewState.documentTitle = null; });
        expect([document.body.style.overflow, body.contains('boot-reveal'), body.contains('perf-lite'), document.title]).toEqual(['', false, false, base]);
        step(() => { uiState.chromeTopVar = '11px'; uiState.tabbarHeightVar = '22px'; uiState.pageExtensionVar = '33px'; uiState.chromeBottomVar = '44px'; });
        expect(['--chrome-top', '--tabbar-height', '--page-extension', '--chrome-bottom'].map((name) => root.getPropertyValue(name))).toEqual(['11px', '22px', '33px', '44px']);
    });

    it('របារផ្ទាំងក្រោម ៖ ទំព័រដែលកំពុងបើកសម្គាល់តែមួយ ហើយទំព័រនោះឯងបង្ហាញ', () => {
        const active = () => ['pageTabData', 'pageTabEntry', 'pageData', 'pageEntry'].map((id) => has(id, 'active'));
        step(() => { uiState.currentAppPage = 'data'; });
        expect(active()).toEqual([true, false, true, false]);
        step(() => { uiState.currentAppPage = 'entry'; });
        expect(active()).toEqual([false, true, false, true]);
    });

    it('សារខ្លី (toast) ចេញក្នុងប្រអប់របស់វា', () => {
        step(() => { showToast('សារគំរូ'); });
        expect(t('toastContainer')).toContain('សារគំរូ');
    });
});

describe('ទំព័រទិន្នន័យ', () => {
    it('ប៊ូតុងតម្រងថ្ងៃ ៖ មានគ្រប់ ៤ · សម្គាល់តែមួយ · ចុចហើយប្តូរ', () => {
        const ids = ['btnFilterToday', 'btnFilterYesterday', 'btnFilterDayBefore', 'btnFilterAll'];
        const active = () => ids.filter((id) => has(id, 'active'));
        step(() => { uiState.currentFilterMode = 'today'; });
        expect(active()).toEqual(['btnFilterToday']);
        for (const [id, mode] of [['btnFilterYesterday', 'yesterday'], ['btnFilterAll', 'all'], ['btnFilterDayBefore', 'dayBefore']]) {
            click(byId(id));
            expect([uiState.currentFilterMode, active()]).toEqual([mode, [id]]);
        }
    });

    it('លេខសង្ខេប និងប្រាក់ ៖ ប្រអប់នីមួយៗបង្ហាញលេខរបស់វា', () => {
        const ids = Object.keys(viewState.dataSummary);
        expect(ids.length).toBeGreaterThanOrEqual(10);
        step(() => { viewState.dataSummary = Object.fromEntries(ids.map((id, i) => [id, 'v' + i])) as any; });
        expect(ids.map((id) => t(id))).toEqual(ids.map((_, i) => 'v' + i));
    });

    it('បដា ZTO ៖ លាក់ពេលគ្មាន · បង្ហាញចំណងជើង និងព័ត៌មានពេលមាន', () => {
        expect(has('ztoSyncBanner', 'hidden')).toBe(true);
        step(() => { ztoState.ztoBannerView = { headline: 'ចំណងជើង', detail: 'ព័ត៌មាន' }; });
        expect([has('ztoSyncBanner', 'hidden'), texts('#ztoSyncBanner .zto-sync-copy > *')]).toEqual([false, ['ចំណងជើង', 'ព័ត៌មាន']]);
    });

    it('លេខដែលណែនាំ ៖ ទីតាំងប្រអប់ · ជួរសកម្ម · ចុចហើយលេខចូលប្រអប់ស្វែងរក', () => {
        step(() => {
            uiState.phoneSuggestItems = [{ phone: '000111', packages: 2 }, { phone: '000222', packages: 5 }] as any;
            uiState.phoneSuggestActiveIndex = 1; uiState.phoneSuggestOpen = true;
            uiState.phoneSuggestWidth = '120px'; uiState.phoneSuggestLeft = '7px'; uiState.phoneSuggestTop = '9px';
        });
        const box = byId('phoneSuggestBox'), rows = () => [...box.querySelectorAll('.phone-suggest-item')];
        expect([has('phoneSuggestBox', 'show'), box.style.width, box.style.left, box.style.top]).toEqual([true, '120px', '7px', '9px']);
        expect(texts('.phone-suggest-number')).toEqual(['000111', '000222']);
        expect(rows().map((r) => r.classList.contains('active'))).toEqual([false, true]);
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        step(() => { rows()[0].dispatchEvent(press); });
        expect(press.defaultPrevented).toBe(true);
        click(rows()[0]);
        expect([(byId('searchPhoneInput') as HTMLInputElement).value, has('phoneSuggestBox', 'show')]).toEqual(['000111', false]);
    });

    it('លេខថ្មីៗ ៖ ប្រអប់បញ្ចូលលេខយោងទៅបញ្ជីដែលមានលេខទាំងនោះ', () => {
        step(() => { dataState.recentPhonesOptions = ['000111', '000222'] as any; });
        for (const id of ['modalPhoneInput', 'editPhoneInput']) {
            const list = byId(byId(id).getAttribute('list')!);
            expect([...list.querySelectorAll('option')].map((o) => o.getAttribute('value')), id).toEqual(['000111', '000222']);
        }
    });

    it('ជួរប្រវត្តិ ៖ ទីតាំងច្រើន ➜ រាយឈ្មោះ និងចំនួន · ទីតាំងទទេមិនរាប់', () => {
        const at = (...lockers: string[]) => buildHistoryRowModel({ id: 'r', phone: '000111', locker: 'ដើម', barcodes: lockers.map((locker, i) => ({ code: 'A' + i, locker })) }, 1, false, false).lockerLoc;
        expect([at('A1', 'B2', 'A1', '', 'N/A'), at('A1', 'N/A'), at('', 'N/A')]).toEqual(['A1, B2 (2 កន្លែង)', 'A1', 'ដើម']);
    });
});

describe('ទំព័រស្កេន', () => {
    it('របៀប ៤ ៖ ប៊ូតុងមានគ្រប់ · សម្គាល់តែមួយ · ផ្ទាំងខាងក្រោមត្រូវនឹងរបៀប', () => {
        const ids = { parcel: 'modeParcelBtn', locker: 'modeLockerBtn', phone: 'modePhoneBtn', remove: 'modeRemoveBtn' } as const;
        for (const mode of ['locker', 'phone', 'remove', 'parcel'] as const) {
            step(() => { viewState.entryModeShown = mode; });
            expect(Object.entries(ids).filter(([, id]) => has(id, 'active')).map(([key]) => key)).toEqual([mode]);
            expect(byId(ids[mode]).getAttribute('aria-pressed')).toBe('true');
            expect([has('parcelPanel', 'hidden'), has('lockerPanel', 'hidden'), has('removeScanBanner', 'hidden'), !document.getElementById('phoneViewCard')])
                .toEqual([mode === 'locker', mode !== 'locker', mode !== 'remove', mode !== 'phone']);
        }
    });

    it('កាមេរ៉ា ៖ វីដេអូស្ងាត់ · ប្រអប់អនុញ្ញាត ឬវីដេអូ · ពិល · ពង្រីក', () => {
        const video = byId('video') as HTMLVideoElement;
        expect([video.muted, video.hasAttribute('muted')]).toEqual([true, true]);
        const qr = byId('configQrVideo') as HTMLVideoElement;
        expect([qr.muted, qr.hasAttribute('muted')]).toEqual([true, true]);
        expect([elementOf('video'), elementOf('configQrVideo')], 'កូដកាមេរ៉ាត្រូវស្គាល់វីដេអូដែលកំពុងបង្ហាញ').toEqual([video, qr]);
        const applied: any[] = [];
        step(() => {
            viewState.cameraView = 'live'; viewState.cameraOverlayDisplay = 'flex'; viewState.cameraZoomDisplay = 'flex'; viewState.cameraTorchDisplay = 'none';
            viewState.cameraZoomRange = { min: 1, max: 4, step: 0.5 };
            scanState.currentVideoTrack = { applyConstraints: async (c: any) => { applied.push(c); } } as any;
        });
        const slider = byId('zoomSlider') as HTMLInputElement;
        expect([shown('permission-box'), shown('video-container'), shown('videoControlsOverlay'), shown('zoomSliderWrap'), shown('torchToggleBtn'), slider.max]).toEqual(['none', 'block', 'flex', 'flex', 'none', '4']);
        step(() => { slider.value = '2.5'; slider.dispatchEvent(new Event('input', { bubbles: true })); });
        expect(applied).toEqual([{ advanced: [{ zoom: 2.5 }] }]);
        step(() => { viewState.cameraTorchDisplay = 'flex'; scanState.torchOn = true; });
        expect([shown('torchToggleBtn'), has('torchToggleBtn', 'active')]).toEqual(['flex', true]);
        step(() => { viewState.cameraView = 'closed'; scanState.torchOn = false; });
        expect([shown('permission-box'), shown('video-container'), has('torchToggleBtn', 'active')]).toEqual(['block', 'none', false]);
    });

    it('បញ្ជីខាងក្រោម ៖ ពង្រីក · ស្វែងរកពេលពង្រីក · ចុចដៃកាន់', () => {
        const main = () => has('entryMainSection', 'entry-search-open'), side = () => has('entrySideSection', 'collapsed');
        step(() => { uiState.entrySearchActive = true; });
        expect([side(), main()]).toEqual([false, false]);
        step(() => { uiState.entryPanelCollapsed = true; });
        expect([side(), main()]).toEqual([true, true]);
        step(() => { uiState.entrySearchActive = false; uiState.entryPanelCollapsed = false; });
        expect([side(), main()]).toEqual([false, false]);
        click(byId('entryDragHandle'));
        expect(uiState.entryPanelCollapsed).toBe(true);
    });

    it('តម្រងទីតាំង ៖ ជម្រើសមកពី state · ជ្រើសហើយតម្រងប្តូរ', () => {
        const parcel = (id: string, locker: string) => ({ id, phone: '000' + id, createdAt: 1, barcodes: [{ code: 'A' + id, locker }] });
        step(() => { dataState.scanHistory = [parcel('1', 'B2'), parcel('2', 'A1'), parcel('3', 'B2')] as any; renderLockerList(); });
        expect([...byId('lockerListFilter').querySelectorAll('option')].map((o) => o.value)).toEqual(['', 'A1', 'B2']);
        const rows = () => document.querySelectorAll('#lockerListTableBody tr').length;
        expect(rows()).toBe(3);
        pick('lockerListFilter', 'B2');
        expect([uiState.lockerFilterValue, (byId('lockerListFilter') as HTMLSelectElement).value, rows()]).toEqual(['B2', 'B2', 2]);
    });

    it('ជ្រើសទូ ៖ ក្រឡាមកពី state · ទូបច្ចុប្បន្នសម្គាល់ · ចុចហើយប្តូរទូ និងបិទផ្ទាំង', () => {
        step(() => { uiState.lockerGridView = { cells: ['ទូ-1', 'ទូ-2'], active: 'ទូ-2' }; openModalHelper('lockerPickerModal'); });
        const cells = [...byId('lockerGrid').querySelectorAll('button')];
        expect(cells.map((c) => [text(c), c.classList.contains('current')])).toEqual([['ទូ-1', false], ['ទូ-2', true]]);
        click(cells[0]);
        expect([uiState.activeLocker, t('activeLockerLabel'), shown('lockerPickerModal')]).toEqual(['ទូ-1', 'ទូ-1', 'none']);
    });

    it('កំណត់ទូ ៖ ប្រអប់បង្ហាញតម្លៃបច្ចុប្បន្ន · រក្សាទុក ➜ ក្រឡាថ្មី ហើយបើកលើកក្រោយនៅដដែល · រក្សាទុកមិនបាន ➜ នៅតម្លៃចាស់', () => {
        const field = (id: string) => (byId(id) as HTMLInputElement).value;
        const write = (id: string, value: string) => { (byId(id) as HTMLInputElement).value = value; };
        const grid = () => [...byId('lockerGrid').querySelectorAll('button')].map(text);
        for (const key of [LOCKER_PREFIX_KEY, LOCKER_COUNT_KEY, ACTIVE_LOCKER_KEY]) appLocalStore.removeItem(key);
        step(() => { openLockerSettingsModal(); });
        expect([shown('lockerSettingsModal'), field('lockerPrefixInput'), field('lockerCountInput')]).toEqual(['flex', 'ទូ', '24']);
        write('lockerPrefixInput', ' A- '); write('lockerCountInput', '3');
        click(byId('lockerSettingsSaveBtn'));
        expect([shown('lockerSettingsModal'), grid()]).toEqual(['none', ['A-1', 'A-2', 'A-3']]);
        expect(t('toastContainer')).toContain('បានរក្សាទុកការកំណត់ទូ');
        step(() => { openLockerSettingsModal(); });
        expect([field('lockerPrefixInput'), field('lockerCountInput')]).toEqual(['A-', '3']);
        write('lockerPrefixInput', 'B-'); write('lockerCountInput', '5');
        const write5 = appLocalStore.setItem.bind(appLocalStore);
        const set = vi.spyOn(appLocalStore, 'setItem').mockImplementation((key: string, value: string) => {
            if (key === LOCKER_COUNT_KEY && value === '5') throw new DOMException('full', 'QuotaExceededError');
            write5(key, value);
        });
        click(byId('lockerSettingsSaveBtn'));
        set.mockRestore();
        expect([shown('lockerSettingsModal'), appLocalStore.getItem(LOCKER_PREFIX_KEY), appLocalStore.getItem(LOCKER_COUNT_KEY)]).toEqual(['flex', 'A-', '3']);
        expect(t('toastContainer')).toContain('រក្សាទុកការកំណត់ទូមិនបានពេញលេញទេ');
        write('lockerPrefixInput', ''); write('lockerCountInput', '999');
        click(byId('lockerSettingsSaveBtn'));
        expect([grid().length, grid()[0], appLocalStore.getItem(LOCKER_COUNT_KEY)]).toEqual([200, 'ទូ1', '200']);
    });

    it('ទីតាំងផ្សេង ៖ ឈ្មោះវាយដោយដៃក្លាយជាទូបច្ចុប្បន្ន ហើយចាំទុក · ឈ្មោះមិនត្រឹមត្រូវ ➜ ទូមិនប្តូរ', () => {
        const custom = byId('customLockerInput') as HTMLInputElement;
        const choose = () => custom.parentElement!.querySelector('button')!;
        step(() => { uiState.activeLocker = 'ទូ9'; openLockerPicker(); });
        for (const bad of ['', '   ', 'n/a', 'x'.repeat(65)]) {
            custom.value = bad;
            click(choose());
            expect([uiState.activeLocker, shown('lockerPickerModal')], JSON.stringify(bad)).toEqual(['ទូ9', 'flex']);
        }
        expect(t('toastContainer')).toContain('សូមបញ្ចូលទីតាំងពិតប្រាកដ');
        custom.value = '  VIP 1 ';
        click(choose());
        expect([uiState.activeLocker, t('activeLockerLabel'), custom.value, appLocalStore.getItem(ACTIVE_LOCKER_KEY), shown('lockerPickerModal')]).toEqual(['VIP 1', 'VIP 1', '', 'VIP 1', 'none']);
        step(() => { uiState.activeLocker = 'N/A'; openLockerPicker(); });
        expect([uiState.activeLocker, appLocalStore.getItem(ACTIVE_LOCKER_KEY)]).toEqual(['', null]);
        step(() => { chooseLocker('N/A'); });
        expect([uiState.activeLocker, shown('lockerPickerModal')]).toEqual(['', 'flex']);
    });

    it('មើលលេខ ៖ កញ្ចប់ចុងក្រោយធំ · កញ្ចប់មុនៗជាបញ្ជី · ទីតាំង និងប្រាក់', () => {
        const entry = (seq: number, extra = {}) => ({ seq, code: 'A' + seq, phone: '000111222', locker: '', cod: 0, dod: 0, state: 'ok', note: '', ...extra });
        step(() => {
            viewState.entryModeShown = 'phone';
            viewState.phoneViewRecent = [entry(3, { locker: 'B2', cod: 4, note: 'ចំណាំ' }), entry(2, { phone: '', state: 'wait' }), entry(1, { phone: '', state: 'warn' })] as any;
        });
        expect(text(document.querySelector('#phoneViewCurrent .phone-view-number')!).replace(/\s/g, '')).toBe('000111222');
        expect([...document.querySelectorAll('#phoneViewCurrent .phone-view-code, #phoneViewCurrent .phone-view-locker, #phoneViewCurrent .phone-view-note')].map(text)).toEqual(['A3', '📍 B2', 'ចំណាំ']);
        expect(text(document.querySelector('#phoneViewCurrent .phone-view-money')!)).toContain('4');
        const rest = [...document.querySelectorAll('#phoneViewRecent > li')];
        expect(rest.map((li) => [text(li.querySelector('.phone-view-code')!), li.className])).toEqual([['A2', 'phone-view-recent-item is-wait'], ['A1', 'phone-view-recent-item is-warn']]);
        step(() => { viewState.phoneViewRecent = []; });
        expect([document.getElementById('phoneViewCurrent'), document.querySelectorAll('.phone-view-empty').length]).toEqual([null, 1]);
        expect(document.querySelectorAll('#labelPrinterBar').length).toBe(1);
    });
});

describe('ការងារលើកញ្ចប់មួយ', () => {
    const signIn = () => {
        Object.assign(firebaseState, { serverClockTrusted: true, sessionExpiryCheck: 'live', db: {}, auth: { currentUser: { uid: 'owner' } }, fb: {} });
        configureFixtureBackend('app-shell-scan');
        acceptFixtureSession();
        Object.assign(uiState, { isModalOpen: false, modalStack: [], modalDisplay: {}, entryScanMode: 'parcel', toasts: [] });
        Object.assign(scanState, { pendingBarcode: '' });
        dataState.scanHistory = []; dataState.deletedItems = [];
    };
    afterEach(() => { step(() => { closeModal('phoneModal'); closeModal('callMarkModal'); scanState.pendingBarcode = ''; }); localStorage.clear(); });

    it.each([
        ['Lookup បិទ', null, undefined, ['', '', '']],
        ['បំពេញពីជួរស្កេន ប្រភពដដែល', SHEET_LOOKUP, { phone: '012345678', cod: 3.5, dod: 1, src: 'sheet' }, ['012345678', '3.5', '1']],
        ['ប្រាក់គ្មានប្រភព ➜ មិនបំពេញប្រាក់', null, { phone: '012345678', cod: 3.5, dod: 1 }, ['012345678', '', '']]
    ] as [string, string | null, ManualScanFill | undefined, string[]][])('ស្កេន (%s) ➜ ផ្ទាំងលេខទូរស័ព្ទបើក · ប្រអប់មានតម្លៃត្រូវ · វាយលេខបានភ្លាម', (_name, lookup, fill, values) => {
        step(signIn);
        if (lookup) localStorage.setItem('zoew_lookup_api_config', lookup);
        const scan = () => triggerScanAction('SHELL00001', undefined, fill);
        step(scan);
        expect([shown('phoneModal'), t('modalBarcodeText')]).toEqual(['flex', 'SHELL00001']);
        const phone = byId('modalPhoneInput') as HTMLInputElement;
        expect([phone, byId('modalCodInput'), byId('modalDodInput')].map((el) => (el as HTMLInputElement).value)).toEqual(values);
        expect(document.activeElement).not.toBe(phone);
        step(() => { vi.advanceTimersByTime(150); });
        expect(document.activeElement).toBe(phone);
    });

    it('ចុចលេខទូរស័ព្ទលើជួរទី ២ ➜ ផ្ទាំងសម្គាល់ការខលបង្ហាញលេខរបស់ជួរនោះ មិនមែនជួរទី ១', () => {
        const parcel = (id: string, phone: string) => ({ id, phone, scanDate: getFormattedDate(new Date()), time: '08:00:00', createdAt: Date.now(), cod: 1, dod: 0, count: 1, barcode: 'CALL' + id, barcodes: [{ code: 'CALL' + id, cod: 1, dod: 0, createdAt: Date.now() }] });
        step(signIn);
        step(() => {
            uiState.currentFilterMode = 'all';
            dataState.scanHistory = [parcel('one', '012345678'), parcel('two', '000222')] as any;
            renderHistory(dataState.scanHistory);
        });
        expect(texts('.phone-clickable').sort()).toEqual(['000222', '012345678']);
        click([...document.querySelectorAll('.phone-clickable')].find((el) => text(el) === '000222')!);
        expect([shown('callMarkModal'), t('callMarkPhoneText'), uiState.markingItemId]).toEqual(['flex', '000222', 'two']);
    });
});

describe('ផ្ទាំងការងារ', () => {
    it('កែប្រែដោយដៃ ៖ កំពុងរក្សាទុក ➜ ប៊ូតុងបញ្ជាក់ចាក់សោ', () => {
        const btn = byId('manualAdjustSubmitBtn') as HTMLButtonElement;
        expect(btn.disabled).toBe(false);
        step(() => { viewState.manualAdjustBusy = true; });
        expect(btn.disabled).toBe(true);
    });

    it('តារាងអតិថិជន ៖ ជួរនីមួយៗ · ចំនួនដែលនៅសល់ · ពាក្យពេលទទេ', () => {
        const row = (n: number) => ({ barcode: 'A' + n, dod: 'd' + n, cod: 'c' + n, phone: 'p' + n });
        step(() => { openModalHelper('customerDataTableModal'); lookupState.customerTableView = { empty: null, rows: [row(1), row(2)], overflow: 7 }; });
        const table = byId('customerDataTableModal');
        const cells = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map(text));
        expect(cells.slice(0, 2)).toEqual([['A1', 'd1', 'c1', 'p1'], ['A2', 'd2', 'c2', 'p2']]);
        expect(cells[2][0]).toContain('7');
        step(() => { lookupState.customerTableView = { empty: 'គ្មានទិន្នន័យ', rows: [], overflow: 0 }; });
        expect(text(table.querySelector('tbody')!)).toBe('គ្មានទិន្នន័យ');
    });

    it('ពិនិត្យប្រព័ន្ធ ៖ ជំហានណែនាំបង្ហាញគ្រប់ និងតាមលំដាប់', () => {
        step(() => { openModalHelper('healthCheckModal'); uiState.healthAdvice = { level: 'bad', title: 'ណែនាំ', steps: ['ទី១', 'ទី២'], healed: [] } as any; });
        expect([has('healthAdvice', 'health-bad'), texts('#healthAdvice li')]).toEqual([true, ['ទី១', 'ទី២']]);
    });

    it('ចំណូលប្រចាំថ្ងៃ ៖ ឧបករណ៍នីមួយៗដែលបិទមានជួររបស់វា', () => {
        const device = (n: number, known: boolean) => ({ key: 'k' + n, name: 'ឧបករណ៍ ' + n, detail: 'ចំណាំ ' + n, count: n, total: n + '.00', riel: n + '000', share: n + '0%', known, closer: '' });
        step(() => { openModalHelper('collectedStatsModal'); uiState.collectedStatsView = { empty: null, cards: [{ day: 'ថ្ងៃ-ក', count: 3, cod: '1.00', dod: '2.00', total: '3.00', riel: '12,000', devices: [device(1, true), device(2, false)] }] } as any; });
        expect(texts('#collectedStatsContainer .collected-closer-name')).toEqual(['ឧបករណ៍ 1', 'ឧបករណ៍ 2']);
        expect([...document.querySelectorAll('#collectedStatsContainer .collected-closer')].map((el) => el.classList.contains('is-unknown'))).toEqual([false, true]);
        expect(text(byId('collectedStatsContainer'))).toContain('12,000');
    });

    it('របាយការណ៍ខែ ៖ បញ្ជីខែ · ជ្រើសខែហើយប្តូរ · ក្បាលតារាង', () => {
        step(() => { openModalHelper('monthlyReportModal'); uiState.monthlyReportMonths = ['2026-02', '2026-01'] as any; uiState.monthlyReportMonth = '2026-02'; });
        expect([...byId('monthlyReportMonthSel').querySelectorAll('option')].map((o) => o.value)).toEqual(['2026-02', '2026-01']);
        expect((byId('monthlyReportMonthSel') as HTMLSelectElement).value).toBe('2026-02');
        pick('monthlyReportMonthSel', '2026-01');
        expect([uiState.monthlyReportMonth, (byId('monthlyReportMonthSel') as HTMLSelectElement).value]).toEqual(['2026-01', '2026-01']);
        step(() => { dataState.dailyRevenueData = { '2026-01-02': { codDollar: 10, dodDollar: 2, totalCount: 1 } } as any; });
        expect(texts('.mrep-table th')).toEqual(['ថ្ងៃ', 'កញ្ចប់ចូល', 'COD យករួច ($)', 'DOD យករួច ($)', 'ចំណូលយករួច ($)', 'មិនទាន់យក ($)', 'តម្លៃទាំងអស់ ($)', 'កញ្ចប់យករួច', 'អតិថិជនយក']);
        expect(document.querySelectorAll('.mrep-table tbody tr:first-child td')).toHaveLength(9);
    });

    it('ជួរ Sign លើរបារ ៖ បាត់ពេល App ចាក់សោ', () => {
        const bell = () => [...document.querySelectorAll('.nav-bell-btn')].filter((b) => (b.getAttribute('aria-label') || '').includes('Sign'));
        step(() => { palmSignOutboxState.message = 'មានការងាររង់ចាំ'; });
        expect(bell()).toHaveLength(1);
        for (const field of ['appIsLocked', 'appLockVeiled'] as const) {
            step(() => { securityState[field] = true; });
            expect(bell(), field).toHaveLength(0);
            step(() => { securityState[field] = false; });
        }
        expect(bell()).toHaveLength(1);
    });

    it('បញ្ជី ZTO ៖ ក្រុម · ជួរ · ប្រភព · ចំណាំ · ចំនួនដែលនៅសល់', () => {
        const row = (barcode: string, origin: string, notes: string[]) => ({ barcode, primary: 'មេ ' + barcode, origin, notes });
        step(() => {
            openModalHelper('ztoListSyncModal');
            ztoState.ztoListPreview = { empty: null, groups: [{ title: 'ថ្មី', tone: 'is-new', rows: [row('A1', '🇨🇳', ['ចំណាំ ក', 'ចំណាំ ខ']), row('A2', '', [])], more: 4 }, { title: 'មាន', tone: 'is-old', rows: [], more: 0 }] };
        });
        expect(texts('.zto-list-group-head')).toEqual(['ថ្មី', 'មាន']);
        expect([texts('.zto-list-code'), texts('.zto-list-meta'), texts('.zto-list-origin'), texts('.zto-list-note')]).toEqual([['A1', 'A2'], ['មេ A1', 'មេ A2'], ['🇨🇳'], ['ចំណាំ ក', 'ចំណាំ ខ']]);
        expect([texts('.zto-list-more').length, texts('.zto-list-row-none').length]).toEqual([1, 1]);
        expect(texts('.zto-list-more')[0]).toContain('4');
        step(() => { ztoState.ztoListPreview = { empty: 'គ្មានកញ្ចប់', groups: [] }; });
        expect(texts('.zto-list-empty')).toEqual(['គ្មានកញ្ចប់']);
    });

    it('កញ្ចប់ដែល ZTO មិនទាន់បិទ ៖ ២០ ជួរម្តង · «បង្ហាញទៀត» · បើកម្តងទៀតចាប់ពី ២០ វិញ · ជួរប្តូរតាមទិន្នន័យ', () => {
        const entries = Array.from({ length: 45 }, (_, i) => ({ code: 'SYNTH' + String(1000 + i), phone: '000' + i, locker: i ? '' : 'A1' }));
        step(() => { ztoState.ztoSyncListView = { empty: null, entries }; openModalHelper('ztoSyncModal'); });
        const count = () => document.querySelectorAll('#ztoSyncList .zto-sync-item').length;
        expect([count(), texts('#ztoSyncList .zto-sync-meta')[0]]).toEqual([20, '0000 · A1']);
        click(document.querySelector('#ztoSyncList .zto-sync-more-btn')!);
        expect(count()).toBe(40);
        step(() => { ztoState.ztoSyncListView = { empty: null, entries: entries.map((e, i) => i ? e : { ...e, locker: 'B2' }) }; });
        expect([count(), texts('#ztoSyncList .zto-sync-meta')[0]]).toEqual([40, '0000 · B2']);
        step(() => { closeModal('ztoSyncModal'); });
        step(() => { openModalHelper('ztoSyncModal'); });
        expect(count()).toBe(20);
    });
});

describe('ផ្ទាំងជូនដំណឹង', () => {
    const rows = Array.from({ length: 45 }, (_, i) => ({ key: 'k' + i, phone: '000' + i, locker: '', count: 1, hoursLeft: 5, flag: '' }));
    const open = () => step(() => {
        uiState.notifyDrawerOpen = true;
        viewState.drawerGroupsOpen = [NOTIFY_GROUP_EXPIRY];
        uiState.notifyView = { measurable: true, emptyText: '', packages: 45, customers: 45, rows } as any;
    });
    const count = () => document.querySelectorAll('#notifyExpiryList > li').length;

    it('បញ្ជីវែង ៖ ២០ ជួរម្តង ហើយ «បង្ហាញទៀត» រហូតដល់ចប់', () => {
        open();
        expect(count()).toBe(20);
        const more = () => document.querySelector('.notify-page-more-btn');
        expect(text(more()!)).toContain('25');
        click(more()!);
        expect(count()).toBe(40);
        click(more()!);
        expect([count(), more()]).toEqual([45, null]);
    });

    it('រំកិលដល់ចុងបញ្ជី ➜ ២០ ជួរបន្ទាប់ចេញដោយខ្លួនឯង ម្តងក្នុងមួយដង ហើយអ្នកតាមដានចាស់ឈប់', () => {
        const watchers: Array<{ fire: (seen: boolean) => void; stopped: boolean; at: Element | null }> = [];
        vi.stubGlobal('IntersectionObserver', class {
            me: any;
            constructor(cb: (e: any[]) => void) { this.me = { fire: (seen: boolean) => cb([{ isIntersecting: seen }]), stopped: false, at: null }; watchers.push(this.me); }
            observe(el: Element) { this.me.at = el; }
            disconnect() { this.me.stopped = true; }
        });
        open();
        const mine = () => watchers.filter((w) => w.at?.classList.contains('notify-page-more'));
        expect([mine().length, count()]).toEqual([1, 20]);
        step(() => { mine()[0].fire(false); });
        expect(count()).toBe(20);
        step(() => { mine()[0].fire(true); mine()[0].fire(true); });
        expect([count(), mine()[0].stopped]).toEqual([40, true]);
        step(() => { mine()[1].fire(true); });
        expect([count(), mine()[1].stopped]).toEqual([45, true]);
    });

    it('សេចក្តីប្រកាស ៖ ចំណុចនីមួយៗបង្ហាញ', () => {
        step(() => { uiState.notifyFeed = [{ id: 'n1', kind: 'version', title: 'ចំណងជើង', date: '', body: '', points: ['ចំណុច ក', 'ចំណុច ខ'] }] as any; });
        expect(texts('.notify-feed-points li')).toEqual(['ចំណុច ក', 'ចំណុច ខ']);
    });
});

describe('នាំចូល Excel ទៅ Sheet', () => {
    it('ផ្នែកនីមួយៗបង្ហាញតែពេល state បើក', () => {
        for (const id of ['siConfigSummary', 'siConfigEditRow', 'siFileCard', 'siMapCard']) {
            step(() => { viewState.siParts = { ...viewState.siParts, [id]: true }; });
            expect(has(id, 'hidden'), id).toBe(false);
            step(() => { viewState.siParts = { ...viewState.siParts, [id]: false }; });
            expect(has(id, 'hidden'), id).toBe(true);
        }
    });

    it('សារនីមួយៗចេញនៅកន្លែងរបស់វា · Tab និង Column មកពីឯកសារ', () => {
        const hosts = ['siConfigMsg', 'siFileMsg', 'siMapMsg', 'siActionMsg', 'siClearMsg'];
        step(() => {
            uiState.sheetImportView = { ...emptySheetImportView(), msgs: Object.fromEntries(hosts.map((h) => [h, { text: 'សារ ' + h, kind: 'ok' }])), summary: { url: 'https://example.test/exec' },
                sheetNames: ['Tab ក', 'Tab ខ'], sheetValue: 'Tab ខ', mapping: { siMapCod: { options: [{ value: '0', label: 'A' }, { value: '1', label: 'B' }], value: '1', filled: true } as any } };
        });
        for (const h of hosts) expect(t(h), h).toBe('សារ ' + h);
        expect(t('siConfigSummary')).toContain('https://example.test/exec');
        expect([...byId('siSheetSel').querySelectorAll('option')].map((o) => o.value)).toEqual(['Tab ក', 'Tab ខ']);
        expect([(byId('siSheetSel') as HTMLSelectElement).value, (byId('siMapCod') as HTMLSelectElement).value]).toEqual(['Tab ខ', '1']);
        pick('siMapCod', '0');
        expect([(uiState.sheetImportView as any).mapping.siMapCod.value, (uiState.sheetImportView as any).mapping.siMapCod.options.length]).toEqual(['0', 2]);
        pick('siSheetSel', 'Tab ក');
        expect((byId('siSheetSel') as HTMLSelectElement).value).toBe('Tab ក');
    });
});

const dialogs = () => Object.entries(uiState.modalDisplay).filter(([, display]) => display === 'flex').map(([id]) => id);
const submitted = (inputId: string) => {
    const event = new Event('submit', { bubbles: true, cancelable: true });
    step(() => { (byId(inputId) as HTMLInputElement).form!.dispatchEvent(event); });
    return event.defaultPrevented;
};

describe('ម៉ឺនុយ «...»', () => {
    const entries = () => [...byId('globalMoreMenu').querySelectorAll('button')];
    const menuIsOpen = () => has('globalMoreMenu', 'show');
    const choose = (word: string) => {
        const found = entries().filter((button) => text(button).includes(word));
        expect(found, word).toHaveLength(1);
        click(found[0]);
        expect(menuIsOpen(), word + ' ➜ ម៉ឺនុយបិទ').toBe(false);
    };
    const openHeaderMenu = () => { click(document.querySelector('.header-more-btn')!); expect(menuIsOpen()).toBe(true); };
    const openRowMenu = (item: any) => {
        step(() => {
            dataState.scanHistory = [item];
            const button = document.createElement('button');
            document.body.append(button);
            toggleMoreDropdown(button, new MouseEvent('click'), item.id);
            button.remove();
        });
        expect(menuIsOpen()).toBe(true);
    };
    const toasts = () => uiState.toasts.map((toast: any) => toast.msg).join(' | ');
    const ROW = { id: 'row-1', phone: '012345678', scanDate: '2026-01-05', cod: 3, dod: 1, count: 1, barcode: 'MENU0001', barcodes: [{ code: 'MENU0001', cod: 3, dod: 1, src: 'sheet' }] };

    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem('zoew_security_pin_hash', 'pin-hash');
        localStorage.setItem('zoew_lookup_api_config', SHEET_LOOKUP);
        step(() => { uiState.modalDisplay = {}; uiState.modalStack = []; uiState.toasts = []; uiState.moreMenuOpen = false; uiState.moreMenuItems = null; });
    });
    afterEach(() => { localStorage.clear(); });

    it('ម៉ឺនុយក្បាលបញ្ជី ៖ ៧ ជម្រើសតាមលំដាប់', () => {
        openHeaderMenu();
        const words = ['Export', 'របាយការណ៍', 'កែទឹកប្រាក់', 'អត្រាប្រាក់', 'ធុងសំរាម', 'Reset', 'លុបទាំងអស់'];
        expect(entries().map((button) => words.findIndex((word) => text(button).includes(word)))).toEqual([0, 1, 2, 3, 4, 5, 6]);
    });

    it.each([['Export', 'exportDataModal'], ['របាយការណ៍', 'monthlyReportModal'], ['ធុងសំរាម', 'recentlyDeletedModal']])('%s ➜ បើកផ្ទាំងរបស់វាភ្លាម', (word, id) => {
        openHeaderMenu();
        choose(word);
        expect(dialogs()).toEqual([id]);
        if (id === 'exportDataModal') expect(t('exportFilterLabel').length).toBeGreaterThan(0);
    });

    it.each([
        ['កែទឹកប្រាក់', 'manualAdjust', () => expect(dialogs()).toEqual(['manualAdjustModal'])],
        ['អត្រាប្រាក់', 'exchangeRate', () => expect(dialogs()).toEqual(['exchangeRateModal'])],
        ['Reset', 'resetPickup', () => expect(toasts()).toMatch(/យករួច.*Reset/)],
        ['លុបទាំងអស់', 'clearHistory', () => expect(toasts()).toContain('ដើម្បីលុបទេ')]
    ] as const)('%s ➜ សុំ PIN ដែលប្រាប់ពីការងារនោះ · PIN ត្រូវ ➜ ធ្វើការងារនោះ', (word, key, outcome) => {
        openHeaderMenu();
        choose(word);
        expect(dialogs()).toEqual(['pinModal']);
        expect(t('pinModalDesc')).toBe(PIN_PROMPT_MESSAGES[key].verify);
        expect(toasts()).toBe('');
        step(() => { closeModal('pinModal'); securityState.pinTargetAction!('482915'); });
        outcome();
    });

    it('កែទឹកប្រាក់ពេលភ្ជាប់ ZTO ➜ ប្រាប់មូលហេតុ មិនសុំ PIN', () => {
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url: 'https://zoew.netlify.app/.netlify/functions/zto-order-detail?barcode={barcode}' }));
        openHeaderMenu();
        choose('កែទឹកប្រាក់');
        expect(dialogs()).toEqual([]);
        expect(toasts()).toContain('ZTO');
    });

    it('ម៉ឺនុយនៃជួរ ៖ តម្លៃ ➜ បញ្ជី Barcode របស់ជួរនោះ · លេខ ➜ PIN រួចលេខរបស់ជួរនោះ · លុប ➜ សួរអំពីជួរនោះ', () => {
        openRowMenu(ROW);
        expect(entries()).toHaveLength(3);
        choose('កែតម្លៃកញ្ចប់');
        expect([dialogs(), t('listModalPhoneText')]).toEqual([['viewListModal'], '012345678']);
        step(() => { closeModal('viewListModal'); });

        openRowMenu(ROW);
        choose('កែលេខទូរស័ព្ទ');
        expect([dialogs(), t('pinModalDesc')]).toEqual([['pinModal'], PIN_PROMPT_MESSAGES.editPhone.verify]);
        step(() => { closeModal('pinModal'); securityState.pinTargetAction!('482915'); });
        expect([dialogs(), (byId('editPhoneInput') as HTMLInputElement).value]).toEqual([['editPhoneModal'], '012345678']);
        step(() => { vi.advanceTimersByTime(150); });
        expect(document.activeElement, 'ផ្ទាំងបើក ➜ វាយលេខបានភ្លាម').toBe(byId('editPhoneInput'));
        step(() => { closeModal('editPhoneModal'); });

        step(() => {
            Object.assign(firebaseState, { serverClockTrusted: true, sessionExpiryCheck: 'live', db: {}, auth: { currentUser: { uid: 'owner' } }, fb: {} });
            configureFixtureBackend('app-shell-menu');
            acceptFixtureSession();
        });
        openRowMenu(ROW);
        choose('លុប');
        expect(dialogs()).toEqual(['askModal']);
        expect(t('askModal')).toContain('តើអ្នកពិតជាចង់លុបបញ្ជី «012345678» (1 កញ្ចប់) មែនទេ?');
        click(byId('askCancelBtn'));
        expect([dialogs(), dataState.scanHistory.map((item: any) => item.id)]).toEqual([[], ['row-1']]);
    });

    it('ជួរគ្មាន Barcode ➜ គ្មានជម្រើសតម្លៃ', () => {
        openRowMenu({ ...ROW, barcodes: [] });
        expect(entries().map((button) => text(button).includes('តម្លៃ'))).toEqual([false, false]);
    });
});

describe('ទម្រង់ PIN និងការចាក់សោពេលបើក App', () => {
    beforeEach(() => { localStorage.clear(); sessionStorage.clear(); step(() => { uiState.modalDisplay = {}; uiState.modalStack = []; uiState.toasts = []; }); });
    afterEach(() => { localStorage.clear(); sessionStorage.clear(); });

    it('Enter ក្នុងអេក្រង់ចាក់សោ ➜ ផ្ទៀង PIN ហើយទំព័រមិនផ្ទុកឡើងវិញ', () => {
        step(() => { viewState.appLockOpen = true; securityState.appIsLocked = true; });
        expect(submitted('appLockPinInput')).toBe(true);
        expect(t('appLockMsg')).toBe('សូមវាយលេខកូដ PIN');
    });

    it('Enter ក្នុងផ្ទាំង PIN ➜ ផ្ទៀង PIN ហើយទំព័រមិនផ្ទុកឡើងវិញ', async () => {
        const said = vi.fn();
        vi.stubGlobal('alert', said);
        step(() => { openModalHelper('pinModal'); });
        (byId('securityPinInput') as HTMLInputElement).value = '000000';
        expect(submitted('securityPinInput')).toBe(true);
        await vi.waitFor(() => expect(said).toHaveBeenCalledWith('លេខ PIN មិនត្រឹមត្រូវទេ!'));
        expect((byId('securityPinInput') as HTMLInputElement).value).toBe('');
        expect(dialogs()).toEqual(['pinModal']);
    });

    it('ម៉ឺនុយឆ្វេង «ចាក់សោពេលបើក App» ៖ សុំ PIN ➜ បើក · ចុចម្តងទៀត ➜ បិទ', () => {
        localStorage.setItem('zoew_security_pin_hash', 'pin-hash');
        for (const [key, pref, stateText] of [['appLock', '1', 'បើក'], ['appLockOff', '0', 'បិទ']] as const) {
            step(() => { uiState.drawerOpen = true; });
            click(byId('appLockToggleBtn'));
            expect([uiState.drawerOpen, dialogs(), t('pinModalDesc')]).toEqual([false, ['pinModal'], PIN_PROMPT_MESSAGES[key].verify]);
            expect(localStorage.getItem('zoew_app_lock_v1') === pref).toBe(false);
            step(() => { closeModal('pinModal'); securityState.pinTargetAction!('482915'); });
            expect([localStorage.getItem('zoew_app_lock_v1'), t('appLockToggleState')]).toEqual([pref, stateText]);
        }
    });

    it('ម៉ឺនុយឆ្វេង ៖ ប៊ូតុងបើក/បិទនីមួយៗបង្ហាញឈ្មោះ និងស្ថានភាពពិត · ហាងគ្មាន ZTO ➜ លាក់', () => {
        const toggle = (id: string) => { const el = byId(id); return [el.querySelector('.drawer-toggle-label')!.textContent, el.querySelector('.drawer-toggle-state')!.textContent, el.classList.contains('is-on'), el.classList.contains('hidden')]; };
        step(() => { Object.assign(viewState, { ztoAutoCloseVisible: true, ztoAutoCloseOn: true, ztoAutoCloseText: 'បើក', ztoListSyncDrawerVisible: false, ztoListSyncOn: false, ztoListSyncText: 'បិទ', biometricToggleOn: false, biometricToggleText: 'មិនស្គាល់', biometricUnsupported: true }); });
        expect(toggle('ztoAutoCloseBtn')).toEqual(['បិទតាម ZTO ស្វ័យប្រវត្តិ', 'បើក', true, false]);
        expect(toggle('ztoListSyncDrawerBtn')).toEqual(['ទាញបញ្ជីកញ្ចប់ពី ZTO', 'បិទ', false, true]);
        expect(toggle('biometricToggleBtn')).toEqual(['ចូលដោយក្រយៅដៃ ឬមុខ', 'មិនស្គាល់', false, false]);
        expect(has('biometricToggleBtn', 'is-unsupported')).toBe(true);
    });

    it('ម៉ឺនុយឆ្វេង ៖ ការកំណត់ និងផ្លូវចេញនីមួយៗ ➜ បិទម៉ឺនុយ សុំ PIN តាមគោលបំណងរបស់វា រួចបើកតែផ្ទាំងរបស់វា', async () => {
        localStorage.setItem('zoew_security_pin_hash', 'pin-hash');
        const item = (label: string) => [...document.querySelectorAll('.drawer-item')].filter((el) => text(el).includes(label));
        const ask = (label: string, key: keyof typeof PIN_PROMPT_MESSAGES) => {
            step(() => { uiState.drawerOpen = true; uiState.toasts = []; });
            expect(item(label)).toHaveLength(1);
            click(item(label)[0]);
            expect([label, uiState.drawerOpen, dialogs(), t('pinModalDesc')]).toEqual([label, false, ['pinModal'], PIN_PROMPT_MESSAGES[key].verify]);
            step(() => { closeModal('pinModal'); });
        };
        for (const [label, key, dialog] of [['Config / Reconfig', 'config', 'configModal'], ['API ស្វែងរកអតិថិជន', 'lookupApi', 'lookupApiConfigModal'], ['កំណត់ទូ Locker', 'locker', 'lockerSettingsModal']] as const) {
            ask(label, key);
            step(() => { securityState.pinTargetAction!('482915'); });
            expect([label, dialogs()]).toEqual([label, [dialog]]);
            step(() => closeModal(dialog));
        }
        ask('ចូលដោយក្រយៅដៃ ឬមុខ', 'biometric');
        step(() => { Object.assign(viewState, { connectionPhase: 'blocked', scanEvidenceRetained: 2, priceOperationsStuck: 3 }); });
        for (const [label, key] of [['លុបការសរសេររង់ចាំ', 'discardPendingWrites'], [SCAN_EVIDENCE_EXIT_LABEL, 'resolveScanEvidence'], [PRICE_EXIT_LABEL, 'resolvePriceOperations']] as const) {
            ask(label, key);
            let done: unknown;
            await act(async () => { done = await securityState.pinTargetAction!('482915'); });
            expect(done).toBe(false);
            expect(uiState.toasts.map((toast: any) => toast.msg)).toEqual(['⚠️ មិនទាន់ភ្ជាប់ហាង — មិនអាច' + label + 'បានទេ']);
        }
    });

    it('ម៉ឺនុយឆ្វេង «បិទតាម ZTO ស្វ័យប្រវត្តិ» ៖ គ្មាន Fast Mode ➜ ប្រាប់ មិនប្តូរ · មាន ➜ បិទ ហើយបើកវិញ', () => {
        const press = () => {
            step(() => { uiState.drawerOpen = true; uiState.toasts = []; });
            click(byId('ztoAutoCloseBtn'));
            return [uiState.drawerOpen, localStorage.getItem('zoew_zto_autoclose_v1'), t('ztoAutoCloseState'), has('ztoAutoCloseBtn', 'hidden'), uiState.toasts.map((toast: any) => String(toast.msg).split(' ៖')[0])];
        };
        step(() => { refreshZtoAutoCloseUi(); });
        expect(press()).toEqual([false, null, 'បិទ', true, [ZTO_FAST_MODE_HINT]]);
        localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url: 'https://lookup.example/{barcode}' }));
        step(() => { refreshZtoAutoCloseUi(); });
        expect([t('ztoAutoCloseState'), has('ztoAutoCloseBtn', 'hidden'), has('ztoAutoCloseBtn', 'is-on')]).toEqual(['បើក', false, true]);
        expect(press()).toEqual([false, '0', 'បិទ', false, ['ℹ️ បិទរួច']]);
        expect(press()).toEqual([false, '1', 'បើក', false, ['✅ បើករួច']]);
    });

    it('ផ្ទាំង ៣ ជាន់ ៖ បិទផ្ទាំងលើបង្អស់ ➜ ពីរដែលនៅសល់រក្សាលំដាប់ដែលបានបើក', () => {
        const layer = (id: string) => Number(byId(id).style.zIndex) || 0;
        step(() => { openModalHelper('recentlyDeletedModal'); openModalHelper('phoneModal'); openModalHelper('askModal'); });
        expect([layer('recentlyDeletedModal') < layer('phoneModal'), layer('phoneModal') < layer('askModal')]).toEqual([true, true]);
        step(() => closeModal('askModal'));
        expect(uiState.modalStack.filter((id) => ['recentlyDeletedModal', 'phoneModal', 'askModal'].includes(id))).toEqual(['recentlyDeletedModal', 'phoneModal']);
        expect([layer('recentlyDeletedModal') > 0, layer('recentlyDeletedModal') < layer('phoneModal')]).toEqual([true, true]);
    });

    it('បើក App ៖ ចាក់សោតែពេលបានកំណត់ · ចេញពី App ហើយត្រឡប់ ➜ ចាក់សោម្តងទៀត · ជ្រើសឯកសារមិនចាក់សោ', () => {
        const added: Array<[string, any, any]> = [];
        const listen = document.addEventListener.bind(document);
        vi.spyOn(document, 'addEventListener').mockImplementation((type: any, fn: any, options: any) => { added.push([type, fn, options]); listen(type, fn, options); });
        let away = false;
        const hidden = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => away);
        const leave = (value: boolean) => step(() => { away = value; document.dispatchEvent(new Event('visibilitychange')); });
        const locked = () => [has('appLockScreen', 'is-open'), securityState.appIsLocked];
        try {
            step(() => { securityState.appLockVeiled = false; securityState.appLockAwayNoted = false; securityState.appLockExcuseAt = 0; initAppLock(); });
            expect([locked(), sessionStorage.getItem('zoew_app_unlocked')]).toEqual([[false, false], '1']);
            leave(true); leave(false);
            expect(locked(), 'មិនបានកំណត់ការចាក់សោ').toEqual([false, false]);

            localStorage.setItem('zoew_security_pin_hash', 'pin-hash');
            localStorage.setItem('zoew_app_lock_v1', '1');
            leave(true);
            expect(locked(), 'ចេញពី App ➜ បាំងភ្លាម').toEqual([true, true]);
            leave(false);
            expect([locked(), sessionStorage.getItem('zoew_app_unlocked')], 'ត្រឡប់មក ➜ ត្រូវដោះសោ').toEqual([[true, true], null]);

            step(() => { viewState.appLockOpen = false; securityState.appIsLocked = false; });
            const file = document.createElement('input');
            file.type = 'file'; file.id = 'menu-lock-file';
            const label = document.createElement('label');
            label.htmlFor = 'menu-lock-file';
            const word = document.createElement('input');
            word.type = 'text'; word.id = 'menu-lock-word';
            const wordLabel = document.createElement('label');
            wordLabel.htmlFor = 'menu-lock-word';
            document.body.append(file, label, word, wordLabel);
            click(label);
            leave(true); leave(false);
            expect(locked(), 'ជ្រើសឯកសារ ➜ មិនចាក់សោ').toEqual([false, false]);
            click(wordLabel);
            leave(true);
            expect(locked(), 'ចុចអ្វីផ្សេង ➜ ចាក់សោ').toEqual([true, true]);
            file.remove(); label.remove(); word.remove(); wordLabel.remove();

            step(() => { viewState.appLockOpen = false; securityState.appIsLocked = false; initAppLock(); });
            expect(locked(), 'បើក App ម្តងទៀតពេលកំណត់រួច').toEqual([true, true]);
        } finally {
            for (const [type, fn, options] of added) document.removeEventListener(type, fn, options);
            hidden.mockRestore();
            vi.restoreAllMocks();
        }
    });
});

it('ឧបករណ៍វាស់សុវត្ថិភាពអេក្រង់ ៖ គ្មានលើ web (តែ Android ដើមប៉ុណ្ណោះត្រូវការ)', () => {
    expect(document.querySelector('[style*="safe-area-inset-top"]')).toBeNull();
});

it('ដក App ចេញ ➜ អ្វីដែល boot ចាក់ (listener · timer) ត្រូវឈប់ទាំងអស់', async () => {
    await act(async () => { await Promise.resolve(); });
    const scope = vi.mocked(bootApplication).mock.calls.at(-1)![0];
    let stopped = 0;
    scope.onDispose(() => { stopped++; });
    expect(scope.disposed).toBe(false);
    unmount();
    expect([scope.disposed, stopped]).toEqual([true, 1]);
});
