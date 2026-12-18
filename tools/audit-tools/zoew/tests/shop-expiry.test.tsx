/**
 * ⛔ សំណើម្ចាស់គម្រោង ៖ រំលឹកអ្នកប្រើពេលគណនីហាងជិតផុតកំណត់ ៣ ថ្ងៃមុន រៀងរាល់ថ្ងៃ ឲ្យទាក់ទងអ្នកលក់ដើម្បីបង់ប្រាក់បន្ត។
 * ⛔ ក្នុង App ៖ ជួរខាងលើផ្ទាំង 🔔 (Telegram អ្នកលក់) + ស្លាក «ថ្មី» ម្តងក្នុងមួយថ្ងៃ + toast ម្តងក្នុងមួយថ្ងៃ (ក្នុងមួយហាង)។
 * ⛔ សំណើម្ចាស់ ៖ លេខ 1 លើ 🔔 នៅជាប់រហូតបន្តសុពលភាព (បើក 🔔 មិនលុប) ហើយបាត់ខ្លួនឯងពេល Extend។
 * ⛔ ថ្ងៃផុតពី Server ៖ Firebase = License ដែល `ensureAppActivated()` ផ្ទៀងរួច (`exp` = `expiresAt` ក្នុង License Project ឈ្នះ exp ក្នុង Key)
 *    · Supabase = `my_account()` (ក្នុងបង្អួច ៣ ថ្ងៃ អានផ្ទាល់ឡើងវិញ ≤ ១ ដងក្នុង `SHOP_EXPIRY_RECHECK_MS` ➜ Extend រួចឈប់រំលឹក)។
 * ⛔ ម៉ោង Server មិនទាន់ទុកចិត្ត · វគ្គផ្សេង · ចាកចេញ ➜ គ្មានការរំលឹក (មិនរំលឹកខុស)។
 * ⛔ ថ្ងៃផុតប្រែ ➜ កាលវិភាគ Push ផ្ញើម្តងទៀត ➜ Server កត់ថ្ងៃថ្មី (ការរំលឹកម៉ោង ៩ ព្រឹកក្នុង `push-server.test.ts`)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { ensureAppActivated, cancelActivationRetry, runShopExpiryLicenseCheck } from '../../../../ZoeW/src/features/license';
import { notifyBadgeCount, openNotifyDrawer, refreshNotifyView } from '../../../../ZoeW/src/features/notifications';
import { PUSH_STATE_KEY, pushRuntime, scheduleSignature, syncExpirySchedule } from '../../../../ZoeW/src/features/push';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import {
    SHOP_EXPIRY_CONFIRM_MS, SHOP_EXPIRY_PAY_TEXT, SHOP_EXPIRY_RECHECK_MS, SHOP_EXPIRY_REMIND_DAYS, SHOP_EXPIRY_RETRY_MS, SHOP_EXPIRY_STATE_KEY, noteLicenseExpiry,
    refreshShopExpiryView, resetShopExpiry, shopExpiryDetail, shopExpiryScheduleTag, shopExpiryTitle
} from '../../../../ZoeW/src/features/shop-expiry';
import { closeSideDrawer } from '../../../../ZoeW/src/ui/page-nav';
import { AppNavbar } from '../../../../ZoeW/src/app/components/AppNavbar';
import { NotifyDrawer } from '../../../../ZoeW/src/app/components/NotifyDrawer';
import { SELLER_TELEGRAM_HANDLE } from '../../../../ZoeW/src/app/components/shell/SellerTelegramLink';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { mount, step, unmount } from './native/react-harness';

const DAY = 24 * 3600e3;
const NOW = Date.UTC(2026, 11, 17, 3, 0, 0);
const user = { uid: 'shop-expiry-user' };
const toasts = () => uiState.toasts.map((t: any) => String(t.msg));
const shopToasts = () => toasts().filter((m) => m.includes(SHOP_EXPIRY_PAY_TEXT));

let clock = NOW;

async function flush() {
    for (let i = 0; i < 10; i++) await Promise.resolve();
}

async function activateWith(exp: number, state = 'active', checkedOnline = true) {
    (window as any).ZoeLicense = { getStatus: vi.fn(async () => ({ state, exp, daysLeft: Math.ceil((exp - clock) / DAY), checkedOnline })), activationKeyString: () => 'ZOEKEY-payload.signature' };
    expect(await ensureAppActivated()).toBe(state === 'active');
}

beforeEach(() => {
    clock = NOW;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    try { localStorage.clear(); } catch {}
    configureFixtureBackend('shop-expiry');
    viewState.backendKind = 'firebase';
    firebaseState.auth = { currentUser: user } as any;
    setPartialBackendFixtureValue(firebaseState, 'fb', {}); setPartialBackendFixtureValue(firebaseState, 'db', {});
    firebaseState.authGeneration = 11;
    firebaseState.sessionExpiryCheck = 'live';
    acceptFixtureSession();
    firebaseState.isDatabaseInitialized = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    dbListenerPendingPaths.clear();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.toasts = [];
    uiState.notifyFeed = [];
    uiState.notifySellerFeed = [];
    uiState.notifySeenIds = [];
    uiState.notifyDismissedIds = [];
    uiState.notifyView = null;
    uiState.updateReady = false;
    uiState.isModalOpen = false;
    resetShopExpiry();
    (window as any).ZoeErrors = { capture: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ items: [] }), { status: 200 }))));
});

afterEach(() => {
    unmount();
    closeSideDrawer();
    cancelActivationRetry();
    resetShopExpiry();
    viewState.backendKind = 'firebase';
    firebaseState.auth = null;
    delete (window as any).ZoeLicense;
    uiState.toasts = [];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('ហាង Firebase ៖ ថ្ងៃផុតពី License ដែលផ្ទៀងរួច', () => {
    it('៣ ថ្ងៃមុន ➜ 🔔 ជួរខាងលើ + ផ្លាក ១ + toast ១ · បើក 🔔 ➜ ឃើញហើយ · ថ្ងៃដដែលមិនរំលឹកម្តងទៀត · ថ្ងៃថ្មី ➜ ថ្មីម្តងទៀត', async () => {
        const exp = NOW + 3 * DAY;
        await activateWith(exp);
        const notice = uiState.shopExpiryNotice!;
        expect(notice).toMatchObject({ daysLeft: SHOP_EXPIRY_REMIND_DAYS, expiresAt: exp, isNew: true, title: shopExpiryTitle(3), detail: shopExpiryDetail(exp) });
        expect(notice.detail).toContain(SHOP_EXPIRY_PAY_TEXT);
        expect(shopToasts()).toEqual(['⚠️ ' + shopExpiryTitle(3) + ' — ' + shopExpiryDetail(exp)]);
        expect(notifyBadgeCount(null, [], [], null, notice)).toBe(1);
        mount(<><AppNavbar /><NotifyDrawer /></>);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('1');
        step(() => { openNotifyDrawer(); });
        const row = document.getElementById('notifyShopExpiry')!;
        expect(row.textContent).toContain(shopExpiryTitle(3));
        expect(row.textContent).toContain(SHOP_EXPIRY_PAY_TEXT);
        expect(uiState.shopExpiryNotice!.isNew).toBe(false);
        expect(notifyBadgeCount(null, [], [], null, uiState.shopExpiryNotice), 'បើក 🔔 ➜ លេខ 1 នៅជាប់ រហូតបន្តសុពលភាព').toBe(1);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('1');
        step(() => { refreshNotifyView(); });
        clock = NOW + 50 * 60e3;
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice!.isNew).toBe(false);
        expect(shopToasts(), 'ថ្ងៃដដែល ➜ toast តែម្តង').toHaveLength(1);
        step(() => { closeSideDrawer(); });
        clock = NOW + DAY;
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'License ពីម្សិលមិញ (គ្មានចម្លើយផ្ទាល់ក្នុង ៦០ នាទី) ➜ មិនទាន់បង្ហាញ').toBeNull();
        expect(shopToasts(), 'ថ្ងៃថ្មី ➜ toast រង់ចាំ License ផ្ទាល់ថ្មី').toHaveLength(1);
        await runShopExpiryLicenseCheck();
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, isNew: true, title: shopExpiryTitle(2) });
        expect(shopToasts(), 'ថ្ងៃថ្មី ➜ toast ម្តងទៀត').toHaveLength(2);
        clock = NOW + 3 * DAY - 3600e3;
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 0, title: shopExpiryTitle(0) });
        clock = NOW + 3 * DAY;
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'ផុតរួច ➜ App សួរ Activation Key (មិនមែនការរំលឹក)').toBeNull();
        expect(document.getElementById('notifyShopExpiry')).toBeNull();
    });

    it('លំដាប់ចូលពិត (`proceedAfterLogin` ៖ Activation មុន Listener) ➜ Listener ភ្ជាប់រួច រំលឹកភ្លាម (មិនរង់ចាំការពិនិត្យ License ១៥ នាទី)', async () => {
        const exp = NOW + 2 * DAY;
        firebaseState.isDatabaseInitialized = false;
        await activateWith(exp);
        expect(uiState.shopExpiryNotice, 'មុន Listener ភ្ជាប់ ➜ មិនទាន់បង្ហាញ').toBeNull();
        expect(shopToasts()).toEqual([]);
        firebaseState.isDatabaseInitialized = true;
        refreshNotifyView();
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, expiresAt: exp, isNew: true });
        expect(shopToasts()).toHaveLength(1);
        expect(shopExpiryScheduleTag()).toBe('|shop:' + exp);
    });

    it('⛔ ចុច Push ➜ App បើក 🔔 មុនវគ្គរួច ➜ ជួររំលឹកលេចក្នុង 🔔 ដែលកំពុងបើក ➜ ឃើញហើយ · បិទ 🔔 ➜ លេខ 1 នៅជាប់ (សំណើម្ចាស់)', async () => {
        const exp = NOW + 2 * DAY;
        firebaseState.isDatabaseInitialized = false;
        mount(<><AppNavbar /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        expect(uiState.shopExpiryNotice, 'វគ្គមិនទាន់រួច ➜ គ្មានជួរ').toBeNull();
        await activateWith(exp);
        firebaseState.isDatabaseInitialized = true;
        step(() => { refreshNotifyView(); });
        expect(document.getElementById('notifyShopExpiry')!.textContent).toContain(shopExpiryTitle(2));
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, isNew: false });
        expect(shopToasts()).toHaveLength(1);
        step(() => { closeSideDrawer(); });
        expect(notifyBadgeCount(null, [], [], null, uiState.shopExpiryNotice)).toBe(1);
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('1');
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice!.isNew, 'ថ្ងៃដដែល ➜ ស្លាក «ថ្មី» មិនត្រឡប់មកវិញ').toBe(false);
        clock = NOW + DAY;
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'ថ្ងៃថ្មី (🔔 បិទ) ➜ ថ្មីម្តងទៀត').toMatchObject({ daysLeft: 1, isNew: true });
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('1');
    });

    it('🔔 បើកពេលឆ្លងថ្ងៃ ➜ ឃើញហើយភ្លាម · 🔔 បើកតែ App នៅខាងក្រោយ ➜ មិនទាន់ឃើញ រហូតត្រឡប់មកមើល', async () => {
        await activateWith(NOW + 3 * DAY);
        step(() => { openNotifyDrawer(); });
        expect(uiState.shopExpiryNotice!.isNew).toBe(false);
        clock = NOW + DAY;
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'កំពុងមើល 🔔 ➜ គ្មានផ្លាក').toMatchObject({ daysLeft: 2, isNew: false });
        expect(shopToasts()).toHaveLength(2);
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        clock = NOW + 2 * DAY;
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        expect(uiState.shopExpiryNotice, 'App នៅខាងក្រោយ (ពិនិត្យ License នៅដំណើរការ) ➜ មិនទាន់ឃើញ').toMatchObject({ daysLeft: 1, isNew: true });
        expect(shopToasts()).toHaveLength(2);
        hidden.mockReturnValue(false);
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 1, isNew: false });
        await runShopExpiryLicenseCheck();
        expect(shopToasts()).toHaveLength(3);
        expect(JSON.parse(appLocalStore!.getItem(SHOP_EXPIRY_STATE_KEY) || '{}'), 'ឃើញ និង toast ថ្ងៃដដែលនៅទាំងពីរ').toMatchObject({ seen: uiState.shopExpiryNotice!.day, toast: uiState.shopExpiryNotice!.day });
    });

    it('នៅសល់ ៤ ថ្ងៃ ➜ គ្មាន · Extend (License ពិនិត្យ ១៥ នាទីម្តង) ➜ បាត់ · Key លែងសកម្ម ➜ បាត់', async () => {
        await activateWith(NOW + 4 * DAY);
        expect(uiState.shopExpiryNotice).toBeNull();
        expect(shopToasts()).toHaveLength(0);
        await activateWith(NOW + 2 * DAY);
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2 });
        await activateWith(NOW + 32 * DAY);
        expect(uiState.shopExpiryNotice).toBeNull();
        await activateWith(NOW + 2 * DAY);
        expect(uiState.shopExpiryNotice).not.toBeNull();
        await activateWith(NOW + 2 * DAY, 'offline-grace-exceeded');
        expect(uiState.shopExpiryNotice).toBeNull();
    });

    it.each([[false, 0], [true, NaN]])('⛔ ម៉ោង Server មិនទាន់ទុកចិត្ត (%s · %s) ➜ គ្មានការរំលឹក', async (trusted, offset) => {
        await activateWith(NOW + DAY);
        firebaseState.serverClockTrusted = trusted as boolean;
        firebaseState.serverTimeOffsetMs = offset as number;
        uiState.shopExpiryNotice = null;
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice).toBeNull();
    });

    it('⛔ វគ្គផ្សេង (authGeneration · អ្នកប្រើ · ហាង) ➜ មិនប្រើថ្ងៃផុតចាស់ · ចាកចេញ ➜ សម្អាត', async () => {
        await activateWith(NOW + DAY);
        expect(uiState.shopExpiryNotice).not.toBeNull();
        firebaseState.authGeneration++;
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice).toBeNull();
        firebaseState.authGeneration--;
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice).not.toBeNull();
        configureFixtureBackend('shop-expiry-other');
        acceptFixtureSession();
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice, 'ហាងផ្សេង').toBeNull();
        await activateWith(NOW + DAY);
        expect(uiState.shopExpiryNotice).not.toBeNull();
        expect(shopToasts(), 'ហាងផ្សេង ➜ toast របស់ហាងនោះ').toHaveLength(2);
        clearSensitiveModalFields();
        expect(uiState.shopExpiryNotice).toBeNull();
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice).toBeNull();
    });

    it('ផ្ទុក localStorage មិនបាន ➜ នៅរំលឹកបាន (មិនបោះ)', async () => {
        const setItem = appLocalStore!.setItem.bind(appLocalStore);
        vi.spyOn(appLocalStore!, 'setItem').mockImplementation((key: string, value: string) => {
            if (key === SHOP_EXPIRY_STATE_KEY) throw new Error('QuotaExceededError');
            setItem(key, value);
        });
        noteLicenseExpiry({ state: 'active', exp: NOW + DAY, checkedOnline: true });
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 1 });
        expect(appLocalStore!.getItem(SHOP_EXPIRY_STATE_KEY)).toBeNull();
        for (let i = 0; i < 5; i++) { clock += 60e3; refreshNotifyView(); }
        expect(shopToasts(), 'ផ្ទុកមិនបាន ➜ នៅតែ toast ម្តងក្នុងមួយថ្ងៃ (មិនមែនរាល់ ៦០ វិនាទី)').toHaveLength(1);
        openNotifyDrawer();
        expect(uiState.shopExpiryNotice!.isNew).toBe(false);
        for (let i = 0; i < 3; i++) { clock += 60e3; refreshNotifyView(); }
        expect(uiState.shopExpiryNotice!.isNew, 'បើក 🔔 រួច ➜ ស្លាក «ថ្មី» មិនត្រឡប់មកវិញ').toBe(false);
        expect(notifyBadgeCount(null, [], [], null, uiState.shopExpiryNotice), 'លេខ 1 នៅជាប់រហូតបន្តសុពលភាព').toBe(1);
    });

    it('⛔ License ពិនិត្យក្រៅបណ្ដាញ (`checkedOnline` false · ថ្ងៃផុតពី record ចាស់) ➜ គ្មានជួរ ផ្លាក toast (code review ជុំទី ៤)', async () => {
        mount(<><AppNavbar /><NotifyDrawer /></>);
        await activateWith(NOW + 2 * DAY, 'active', false);
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice).toBeNull();
        expect(document.getElementById('navNotifyBadge')).toBeNull();
        expect(shopToasts()).toHaveLength(0);
        const getStatus = vi.fn(async () => ({ state: 'active', exp: NOW + 2 * DAY, daysLeft: 2, checkedOnline: true }));
        (window as any).ZoeLicense.getStatus = getStatus;
        await runShopExpiryLicenseCheck();
        expect(getStatus, 'ថ្ងៃផុតចាស់ក្នុងបង្អួច ➜ សុំពិនិត្យ License ផ្ទាល់ (មិនរង់ចាំ ១៥ នាទី)').toHaveBeenCalledTimes(1);
        expect(uiState.shopExpiryNotice, 'License ឆ្លើយផ្ទាល់ ➜ រំលឹក').toMatchObject({ daysLeft: 2, isNew: true });
        expect(shopToasts()).toHaveLength(1);
    });

    it('⛔ ការពិនិត្យ License ត្រូវរំលងយូរ (ប្រអប់បើក) ➜ ចម្លើយផ្ទាល់ចាស់ជាង ៣០ នាទី ➜ សុំពិនិត្យ · លើស ៦០ នាទី ➜ មិនបង្ហាញ · ប្រអប់បិទ ➜ ពិនិត្យ (code review ជុំទី ៥)', async () => {
        const exp = NOW + 2 * DAY;
        await activateWith(exp);
        expect(shopToasts()).toHaveLength(1);
        const getStatus = vi.fn(async () => ({ state: 'active', exp: exp + 30 * DAY, daysLeft: 32, checkedOnline: true }));
        (window as any).ZoeLicense.getStatus = getStatus;
        uiState.isModalOpen = true;
        clock = NOW + 20 * 60e3;
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        expect(getStatus, 'ចម្លើយ ២០ នាទី ➜ មិនទាន់ត្រូវពិនិត្យ').not.toHaveBeenCalled();
        clock = NOW + SHOP_EXPIRY_RECHECK_MS + 60e3;
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        expect(getStatus, 'ប្រអប់បើក ➜ ការពិនិត្យរំលង').not.toHaveBeenCalled();
        expect(uiState.shopExpiryNotice, 'ក្នុង ៦០ នាទី ➜ នៅបង្ហាញ').toMatchObject({ daysLeft: 2 });
        clock = NOW + SHOP_EXPIRY_CONFIRM_MS + 1;
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'លើស ៦០ នាទីគ្មានចម្លើយផ្ទាល់ ➜ មិនបង្ហាញ (Extend អាចកើតរួច)').toBeNull();
        uiState.isModalOpen = false;
        await runShopExpiryLicenseCheck();
        expect(getStatus, 'ប្រអប់បិទ ➜ ពិនិត្យភ្លាម').toHaveBeenCalledTimes(1);
        expect(uiState.shopExpiryNotice, 'Extend រួច ➜ គ្មាន').toBeNull();
        expect(shopToasts()).toHaveLength(1);
    });

    it('⛔ Extend ខណៈឧបករណ៍ក្រៅបណ្ដាញ ➜ ថ្ងៃបន្ទាប់ (ក្រៅបណ្ដាញ) មិនរំលឹកពី License ចាស់ · ក្នុង ៦០ នាទីនៅបង្ហាញ (មិនលោតបាត់) · ចូលបណ្ដាញវិញ ➜ គ្មាន', async () => {
        const exp = NOW + 3 * DAY;
        await activateWith(exp);
        expect(shopToasts()).toHaveLength(1);
        clock = NOW + 30 * 60e3;
        await activateWith(exp, 'active', false);
        expect(uiState.shopExpiryNotice, 'ក្រៅបណ្ដាញក្នុង ៦០ នាទីក្រោយ License ផ្ទាល់ ➜ នៅបង្ហាញ').toMatchObject({ daysLeft: 3 });
        clock = NOW + SHOP_EXPIRY_CONFIRM_MS + 1;
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'ក្រៅបណ្ដាញលើស ៦០ នាទី ➜ មិនបង្ហាញពី License ចាស់').toBeNull();
        clock = NOW + DAY;
        await activateWith(exp, 'active', false);
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'ថ្ងៃថ្មីក្រៅបណ្ដាញ ➜ គ្មានជួរ').toBeNull();
        expect(shopToasts(), 'ថ្ងៃថ្មីក្រៅបណ្ដាញ ➜ គ្មាន toast «បង់ប្រាក់»').toHaveLength(1);
        await activateWith(exp + 30 * DAY);
        expect(uiState.shopExpiryNotice, 'ចូលបណ្ដាញ ➜ Extend រួច ➜ គ្មាន').toBeNull();
        expect(shopToasts()).toHaveLength(1);
    });

    it.each([[true, 'Extend មុនអធ្រាត្រ ➜ គ្មាន toast'], [false, 'មិន Extend ➜ toast ក្រោយ License ផ្ទាល់']])('⛔ ថ្ងៃថ្មីពាក់កណ្ដាលអធ្រាត្រ ➜ toast រង់ចាំ License ផ្ទាល់ថ្មី (≤ ២ នាទី) · %s · %s', async (extended) => {
        const exp = NOW + 3 * DAY;
        const midnight = NOW + 14 * 3600e3;
        await activateWith(exp);
        clock = midnight - 15 * 60e3;
        await activateWith(exp);
        expect(shopToasts()).toHaveLength(1);
        const getStatus = vi.fn(async () => ({ state: 'active', exp: extended ? exp + 30 * DAY : exp, daysLeft: 9, checkedOnline: true }));
        (window as any).ZoeLicense.getStatus = getStatus;
        clock = midnight + 60e3;
        step(() => { refreshNotifyView(); });
        expect(shopToasts(), 'License ពី ២៣:៤៥ ➜ មិនទាន់ toast').toHaveLength(1);
        expect(getStatus).not.toHaveBeenCalled();
        await runShopExpiryLicenseCheck();
        expect(getStatus, 'toast ដល់ពេល ➜ ពិនិត្យ License ផ្ទាល់ភ្លាម').toHaveBeenCalledTimes(1);
        if (extended) {
            expect(uiState.shopExpiryNotice).toBeNull();
            expect(shopToasts()).toHaveLength(1);
        } else {
            expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2 });
            expect(shopToasts()).toHaveLength(2);
        }
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        expect(getStatus, 'toast រួច ឬ Extend ➜ មិនពិនិត្យបន្ថែម').toHaveBeenCalledTimes(1);
    });

    it('⛔ ពិនិត្យ License សម្រាប់ toast ≤ ១ ដងក្នុង ២ នាទី · ក្រៅបណ្ដាញ ➜ មិនពិនិត្យ', async () => {
        const exp = NOW + 2 * DAY;
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        await activateWith(exp);
        hidden.mockReturnValue(false);
        clock = NOW + 10 * 60e3;
        const getStatus = vi.fn(async () => ({ state: 'active', exp, daysLeft: 2, checkedOnline: false }));
        (window as any).ZoeLicense.getStatus = getStatus;
        step(() => { refreshNotifyView(); });
        expect(shopToasts(), 'License ពី ១០ នាទីមុន ➜ មិនទាន់ toast').toHaveLength(0);
        await runShopExpiryLicenseCheck();
        expect(getStatus).toHaveBeenCalledTimes(1);
        expect(shopToasts(), 'ចម្លើយក្រៅបណ្ដាញ ➜ មិន toast').toHaveLength(0);
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        expect(getStatus, '≤ ១ ដងក្នុង ២ នាទី').toHaveBeenCalledTimes(1);
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        clock += SHOP_EXPIRY_RETRY_MS + 1;
        step(() => { refreshNotifyView(); });
        await runShopExpiryLicenseCheck();
        expect(getStatus, 'navigator ក្រៅបណ្ដាញ ➜ មិនពិនិត្យ').toHaveBeenCalledTimes(1);
        online.mockReturnValue(true);
        getStatus.mockImplementation(async () => ({ state: 'active', exp, daysLeft: 2, checkedOnline: true }));
        await runShopExpiryLicenseCheck();
        expect(getStatus).toHaveBeenCalledTimes(2);
        expect(shopToasts(), 'License ផ្ទាល់ ➜ toast ម្តង').toHaveLength(1);
    });

    it('⛔ App នៅខាងក្រោយ (hidden) ➜ មិន toast មិនកត់ថ្ងៃ toast · ត្រឡប់មកមើល ➜ toast ម្តង', async () => {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        await activateWith(NOW + DAY);
        expect(uiState.shopExpiryNotice, 'ជួរ 🔔 នៅតែមាន').toMatchObject({ daysLeft: 1, isNew: true });
        refreshNotifyView();
        expect(shopToasts(), 'hidden ➜ toast មិនទាន់ចេញ').toHaveLength(0);
        expect(JSON.parse(appLocalStore!.getItem(SHOP_EXPIRY_STATE_KEY) || '{}').toast || '').toBe('');
        hidden.mockReturnValue(false);
        refreshNotifyView();
        refreshNotifyView();
        expect(shopToasts()).toHaveLength(1);
    });
});

describe('ហាង Supabase ៖ ថ្ងៃផុតពី my_account ផ្ទាល់ (cache តែសម្រេចថាត្រូវអានឬទេ)', () => {
    const SB = 'https://abcdefghijklmnopqrst.supabase.co';
    const TENANT = '11111111-2222-3333-4444-555555555555';

    function supabaseShop(row: any, rpc: (...args: any[]) => any) {
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: SB, supabaseKey: 'sb_publishable_' + 'k'.repeat(30) }));
        viewState.backendKind = 'supabase';
        firebaseState.auth = { currentUser: user, app: { options: { supabaseUrl: SB } }, _transport: { rpc } } as any;
        setPartialBackendFixtureValue(firebaseState, 'fb', { accountOf: () => (row ? { ...row } : null), tenantScope: () => TENANT });
        acceptFixtureSession();
    }

    it('ក្នុងបង្អួច ៣ ថ្ងៃ ➜ អាន my_account ផ្ទាល់ (observational) ➜ រំលឹកពីចម្លើយ · Extend ➜ បាត់ · ≤ ១ ដងក្នុង ៣០ នាទី · ក្រៅបង្អួចមិនអាន', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + 2 * DAY).toISOString() };
        const live = { ...row };
        const rpc = vi.fn(async (_name: string, _args: any, _timeout: number, opts: any) => {
            expect(opts.observational).toBe(true);
            return [live];
        });
        supabaseShop(row, rpc);
        expect(await ensureAppActivated()).toBe(true);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc.mock.calls[0][0]).toBe('my_account');
        expect(uiState.shopExpiryNotice, 'មុនចម្លើយផ្ទាល់ ➜ មិនទាន់បង្ហាញ').toBeNull();
        await flush();
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, title: shopExpiryTitle(2), isNew: true });
        expect(shopToasts()).toHaveLength(1);
        live.expires_at = new Date(NOW + 32 * DAY).toISOString();
        clock = NOW + 10 * 60e3;
        refreshShopExpiryView();
        await flush();
        expect(rpc, 'មិនអានម្តងទៀតក្នុង ៣០ នាទី').toHaveBeenCalledTimes(1);
        clock = NOW + SHOP_EXPIRY_RECHECK_MS + 1;
        refreshShopExpiryView();
        await flush();
        expect(rpc).toHaveBeenCalledTimes(2);
        expect(uiState.shopExpiryNotice, 'Extend ➜ ឈប់រំលឹក ទោះ cache នៅចាស់').toBeNull();
        clock = NOW + DAY;
        refreshShopExpiryView();
        await flush();
        expect(rpc, 'ក្រៅបង្អួច ➜ មិនអាន').toHaveBeenCalledTimes(2);
        expect(shopToasts()).toHaveLength(1);
    });

    it('ហាងបិទ (status) ➜ គ្មាន · ចម្លើយហាងផ្សេង ➜ មិនប្រើ ហើយមិនបង្ហាញ · ផ្ទាល់ថាបិទ ➜ បាត់', async () => {
        const row = { tenant_id: TENANT, status: 'revoked', expires_at: new Date(NOW + DAY).toISOString() };
        const rpc = vi.fn(async () => [{ ...row, status: 'active', tenant_id: 'other-tenant', expires_at: new Date(NOW + DAY).toISOString() }]);
        supabaseShop(row, rpc);
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice).toBeNull();
        expect(rpc, 'cache ថាបិទ ➜ មិនអាន').not.toHaveBeenCalled();
        row.status = 'active';
        refreshShopExpiryView();
        await flush();
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(uiState.shopExpiryNotice, 'ចម្លើយហាងផ្សេង ➜ មិនបញ្ជាក់').toBeNull();
        rpc.mockImplementation(async () => [{ ...row }]);
        clock = NOW + SHOP_EXPIRY_RETRY_MS + 1;
        refreshShopExpiryView();
        await flush();
        expect(rpc, 'មិនបញ្ជាក់ ➜ អានម្តងទៀតក្រោយ ២ នាទី').toHaveBeenCalledTimes(2);
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 1 });
        rpc.mockImplementation(async () => [{ ...row, status: 'revoked' }]);
        clock = NOW + SHOP_EXPIRY_RETRY_MS + SHOP_EXPIRY_RECHECK_MS + 2;
        refreshShopExpiryView();
        await flush();
        expect(uiState.shopExpiryNotice).toBeNull();
    });

    it('⛔ អានផ្ទាល់បរាជ័យ (auth-unavailable · ក្រៅបណ្ដាញ) ➜ មិនបង្ហាញពី cache · ព្យាយាមម្តងទៀតក្រោយ ២ នាទី (មិនមែន ៣០) · ចម្លើយចាស់ជាង ៦០ នាទី ➜ បាត់', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + DAY).toISOString() };
        const rpc = vi.fn(async (): Promise<any[]> => { throw Object.assign(new Error('auth-unavailable'), { name: 'SbNetworkError' }); });
        supabaseShop(row, rpc);
        refreshShopExpiryView();
        await flush();
        expect(uiState.shopExpiryNotice, 'មិនបានបញ្ជាក់ ➜ គ្មានជួរ គ្មានផ្លាក').toBeNull();
        expect(shopToasts()).toHaveLength(0);
        clock = NOW + 60e3;
        refreshShopExpiryView();
        await flush();
        expect(rpc).toHaveBeenCalledTimes(1);
        clock = NOW + SHOP_EXPIRY_RETRY_MS + 1;
        refreshShopExpiryView();
        await flush();
        expect(rpc, 'បរាជ័យ ➜ ព្យាយាមវិញក្រោយ ២ នាទី').toHaveBeenCalledTimes(2);
        rpc.mockImplementation(async () => [{ ...row }]);
        clock += SHOP_EXPIRY_RETRY_MS + 1;
        refreshShopExpiryView();
        await flush();
        expect(rpc).toHaveBeenCalledTimes(3);
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 1 });
        expect(shopToasts()).toHaveLength(1);
        const confirmedAt = clock;
        rpc.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
        for (let t = SHOP_EXPIRY_RECHECK_MS + 1; t < SHOP_EXPIRY_CONFIRM_MS; t += 5 * 60e3) {
            clock = confirmedAt + t;
            refreshShopExpiryView();
            await flush();
            expect(uiState.shopExpiryNotice, 'ចម្លើយក្នុង ៦០ នាទី ➜ នៅបង្ហាញ (មិនលោតបាត់ៗ)').not.toBeNull();
        }
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
        const calls = rpc.mock.calls.length;
        clock = confirmedAt + SHOP_EXPIRY_CONFIRM_MS + 1;
        refreshShopExpiryView();
        await flush();
        expect(rpc, 'ក្រៅបណ្ដាញ ➜ មិនអាន').toHaveBeenCalledTimes(calls);
        expect(uiState.shopExpiryNotice, 'ចម្លើយចាស់ជាង ៦០ នាទី ➜ មិនបង្ហាញ').toBeNull();
        expect(shopToasts()).toHaveLength(1);
    });

    it('⛔ ថ្ងៃផុតក្នុង cache ចាស់ (Extend រួច ខណៈ App បើកពេញយប់) ➜ គ្មានជួរ គ្មានផ្លាក គ្មាន toast មុនចម្លើយផ្ទាល់ · ផ្ទាល់ថាដដែល ➜ រំលឹក', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + 2 * DAY).toISOString() };
        let answer: (rows: any[]) => void = () => {};
        const rpc = vi.fn(() => new Promise<any[]>((resolve) => { answer = resolve; }));
        supabaseShop(row, rpc);
        mount(<AppNavbar />);
        step(() => { refreshShopExpiryView(); });
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(uiState.shopExpiryNotice, 'cache តែម្នាក់ឯង ➜ មិនបង្ហាញ').toBeNull();
        expect(document.getElementById('navNotifyBadge')).toBeNull();
        expect(shopToasts()).toHaveLength(0);
        answer([{ ...row, expires_at: new Date(NOW + 32 * DAY).toISOString() }]);
        await flush();
        step(() => {});
        expect(uiState.shopExpiryNotice, 'Extend រួច ➜ គ្មាន').toBeNull();
        expect(document.getElementById('navNotifyBadge')).toBeNull();
        expect(shopToasts(), '⛔ គ្មាន toast ខុស').toHaveLength(0);
        clock = NOW + DAY;
        row.expires_at = new Date(NOW + 3 * DAY).toISOString();
        resetShopExpiry();
        refreshShopExpiryView();
        expect(shopToasts()).toHaveLength(0);
        answer([{ ...row }]);
        await flush();
        step(() => {});
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, isNew: true });
        expect(document.getElementById('navNotifyBadge')!.textContent).toBe('1');
        expect(shopToasts(), 'ផ្ទាល់បញ្ជាក់ ➜ toast ម្តង').toHaveLength(1);
        refreshShopExpiryView();
        expect(shopToasts()).toHaveLength(1);
    });

    it('⛔ ចម្លើយ my_account មកក្រោយវគ្គប្តូរ (authGeneration) ➜ មិនប្រើ · ចម្លើយរបស់វគ្គចាស់មិនបញ្ជាក់វគ្គថ្មី', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + 2 * DAY).toISOString() };
        const answers: Array<(rows: any[]) => void> = [];
        const rpc = vi.fn(() => new Promise<any[]>((resolve) => { answers.push(resolve); }));
        supabaseShop(row, rpc);
        refreshShopExpiryView();
        expect(rpc).toHaveBeenCalledTimes(1);
        firebaseState.authGeneration++;
        answers[0]([{ ...row }]);
        await flush();
        expect(uiState.shopExpiryNotice, 'ចម្លើយវគ្គចាស់ ➜ មិនបង្ហាញ').toBeNull();
        expect(shopToasts()).toHaveLength(0);
        firebaseState.authGeneration--;
        clock = NOW + SHOP_EXPIRY_RETRY_MS + 1;
        refreshShopExpiryView();
        expect(rpc).toHaveBeenCalledTimes(2);
        answers[1]([{ ...row }]);
        await flush();
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, isNew: true });
        firebaseState.authGeneration++;
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice, 'វគ្គថ្មី (គ្មាន reset) ➜ ចម្លើយវគ្គចាស់មិនបញ្ជាក់').toBeNull();
        expect(rpc, 'វគ្គថ្មី ➜ អានផ្ទាល់ភ្លាម').toHaveBeenCalledTimes(3);
        answers[2]([{ ...row }]);
        await flush();
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2 });
        expect(shopToasts(), 'ហាងដដែល ថ្ងៃដដែល ➜ toast តែម្តង').toHaveLength(1);
    });

    it('ថ្ងៃថ្មី ខណៈ App បើក ➜ toast ក្រោយចម្លើយផ្ទាល់ថ្មី (≤ ២ នាទី) មិនប្រើចម្លើយពីយប់មិញ', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + 3 * DAY).toISOString() };
        const live = { ...row };
        const rpc = vi.fn(async () => [{ ...live }]);
        supabaseShop(row, rpc);
        refreshShopExpiryView();
        await flush();
        expect(shopToasts()).toHaveLength(1);
        const midnight = NOW + 14 * 3600e3;
        clock = midnight - 20 * 60e3;
        refreshShopExpiryView();
        await flush();
        expect(rpc, 'ម៉ោង ២៣:៤០ ➜ អានតាមកាលកំណត់ ៣០ នាទី').toHaveBeenCalledTimes(2);
        live.expires_at = new Date(NOW + 40 * DAY).toISOString();
        clock = midnight + 60e3;
        refreshShopExpiryView();
        expect(rpc, 'ម៉ោង ០០:០១ toast ថ្ងៃថ្មីរង់ចាំ ➜ អានផ្ទាល់ភ្លាម ទោះមិនទាន់ ៣០ នាទី').toHaveBeenCalledTimes(3);
        expect(shopToasts(), 'មុនចម្លើយ ➜ គ្មាន toast').toHaveLength(1);
        await flush();
        expect(uiState.shopExpiryNotice).toBeNull();
        expect(shopToasts(), 'Extend ពេលយប់ ➜ គ្មាន toast ថ្ងៃថ្មី').toHaveLength(1);
    });
});

describe('សំណើម្ចាស់ ៖ Telegram អ្នកលក់ក្នុងជួររំលឹក · លេខ 1 នៅជាប់រហូតបង់ប្រាក់បន្តសុពលភាព', () => {
    const badge = () => document.getElementById('navNotifyBadge')?.textContent ?? null;

    it('ជួរ «⏳» ក្នុង 🔔 មាន Telegram អ្នកលក់ (បើកក្រៅ App) នៅក្រោមសារបង់ប្រាក់', async () => {
        await activateWith(NOW + 2 * DAY);
        mount(<><AppNavbar /><NotifyDrawer /></>);
        step(() => { openNotifyDrawer(); });
        const row = document.getElementById('notifyShopExpiry')!;
        const link = row.querySelector<HTMLAnchorElement>('a[href="https://t.me/' + SELLER_TELEGRAM_HANDLE + '"]');
        expect(link, 'Telegram ក្នុងជួររំលឹក').not.toBeNull();
        expect(link!.textContent).toBe('@' + SELLER_TELEGRAM_HANDLE);
        expect(link!.target).toBe('_blank');
        expect(link!.rel).toContain('noopener');
        expect(row.textContent!.indexOf(SHOP_EXPIRY_PAY_TEXT)).toBeLessThan(row.textContent!.indexOf('@' + SELLER_TELEGRAM_HANDLE));
        step(() => { closeSideDrawer(); });
        await activateWith(NOW + 32 * DAY);
        step(() => { openNotifyDrawer(); });
        expect(document.querySelector('a[href="https://t.me/' + SELLER_TELEGRAM_HANDLE + '"]'), 'Extend ➜ ជួរ និង Telegram បាត់').toBeNull();
    });

    it('Firebase ៖ បើក 🔔 · បិទ · ម៉ោងក្រោយ · ថ្ងៃក្រោយ ➜ លេខ 1 នៅ · Extend ➜ លេខបាត់ខ្លួនឯង', async () => {
        await activateWith(NOW + 3 * DAY);
        mount(<><AppNavbar /><NotifyDrawer /></>);
        expect(badge()).toBe('1');
        step(() => { openNotifyDrawer(); });
        expect(uiState.shopExpiryNotice!.isNew, 'ស្លាក «ថ្មី» ក្នុងជួរ ៖ ឃើញហើយ').toBe(false);
        expect(badge(), 'បើក 🔔 ➜ លេខមិនបាត់').toBe('1');
        step(() => { closeSideDrawer(); });
        clock = NOW + 50 * 60e3;
        step(() => { refreshNotifyView(); });
        expect(badge()).toBe('1');
        clock = NOW + DAY;
        await runShopExpiryLicenseCheck();
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2 });
        expect(badge(), 'ថ្ងៃក្រោយ ➜ នៅ 1 (មិនមែន 2)').toBe('1');
        step(() => { openNotifyDrawer(); closeSideDrawer(); });
        expect(badge()).toBe('1');
        await activateWith(NOW + 33 * DAY);
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice, 'បង់ប្រាក់ (Extend) ➜ ឈប់រំលឹក').toBeNull();
        expect(badge(), 'Extend ➜ លេខបាត់ខ្លួនឯង').toBeNull();
    });

    it('Supabase ៖ បើក 🔔 ➜ លេខ 1 នៅ · Extend (my_account ផ្ទាល់) ➜ លេខបាត់ខ្លួនឯង', async () => {
        const SB = 'https://abcdefghijklmnopqrst.supabase.co';
        const TENANT = '11111111-2222-3333-4444-555555555555';
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + 2 * DAY).toISOString() };
        const live = { ...row };
        const rpc = vi.fn(async () => [{ ...live }]);
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: SB, supabaseKey: 'sb_publishable_' + 'k'.repeat(30) }));
        viewState.backendKind = 'supabase';
        firebaseState.auth = { currentUser: user, app: { options: { supabaseUrl: SB } }, _transport: { rpc } } as any;
        setPartialBackendFixtureValue(firebaseState, 'fb', { accountOf: () => ({ ...row }), tenantScope: () => TENANT });
        acceptFixtureSession();
        mount(<><AppNavbar /><NotifyDrawer /></>);
        step(() => { refreshShopExpiryView(); });
        await flush();
        step(() => {});
        expect(badge()).toBe('1');
        step(() => { openNotifyDrawer(); closeSideDrawer(); });
        expect(badge(), 'បើក 🔔 ➜ លេខមិនបាត់').toBe('1');
        live.expires_at = new Date(NOW + 32 * DAY).toISOString();
        clock = NOW + SHOP_EXPIRY_RECHECK_MS + 1;
        step(() => { refreshShopExpiryView(); });
        await flush();
        step(() => {});
        expect(uiState.shopExpiryNotice).toBeNull();
        expect(badge(), 'Extend ➜ លេខបាត់ខ្លួនឯង').toBeNull();
    });
});

describe('កាលវិភាគ Push ៖ ថ្ងៃផុតប្រែ ➜ ផ្ញើម្តងទៀត (Server កត់ថ្ងៃថ្មី)', () => {
    it('ថ្ងៃផុតមិនស្គាល់ ➜ ហត្ថលេខាដដែល · ស្គាល់/ប្រែ ➜ ផ្ញើកាលវិភាគទោះម៉ោងកញ្ចប់ដដែល', async () => {
        expect(shopExpiryScheduleTag()).toBe('');
        const posts: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            posts.push(new URL(url, 'https://x.invalid/').searchParams.get('op') || '');
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }));
        Object.assign(pushRuntime, { scheduleAttemptAt: 0, scheduleInFlight: false });
        (window as any).ZoeLicense = { activationKeyString: () => 'ZOEKEY-payload.signature' };
        localStorage.setItem(PUSH_STATE_KEY, JSON.stringify({ on: true, schedSig: scheduleSignature([]), schedAt: Date.now() }));
        expect(await syncExpirySchedule()).toBe(false);
        expect(posts).toHaveLength(0);
        noteLicenseExpiry({ state: 'active', exp: NOW + 20 * DAY, checkedOnline: true });
        expect(shopExpiryScheduleTag()).toBe('|shop:' + (NOW + 20 * DAY));
        expect(await syncExpirySchedule()).toBe(true);
        expect(posts).toEqual(['schedule']);
        Object.assign(pushRuntime, { scheduleAttemptAt: 0 });
        expect(await syncExpirySchedule()).toBe(false);
        noteLicenseExpiry({ state: 'active', exp: NOW + 50 * DAY, checkedOnline: true });
        expect(await syncExpirySchedule()).toBe(true);
        expect(posts).toEqual(['schedule', 'schedule']);
    });
});
