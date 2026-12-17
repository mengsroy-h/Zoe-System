/**
 * ⛔ សំណើម្ចាស់គម្រោង ៖ រំលឹកអ្នកប្រើពេលគណនីហាងជិតផុតកំណត់ ៣ ថ្ងៃមុន រៀងរាល់ថ្ងៃ ឲ្យទាក់ទងអ្នកលក់ដើម្បីបង់ប្រាក់បន្ត។
 * ⛔ ក្នុង App ៖ ជួរខាងលើផ្ទាំង 🔔 + ផ្លាក «ថ្មី» ម្តងក្នុងមួយថ្ងៃ + toast ម្តងក្នុងមួយថ្ងៃ (ក្នុងមួយហាង)។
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
import { ensureAppActivated, cancelActivationRetry } from '../../../../ZoeW/src/features/license';
import { notifyBadgeCount, openNotifyDrawer, refreshNotifyView } from '../../../../ZoeW/src/features/notifications';
import { PUSH_STATE_KEY, pushRuntime, scheduleSignature, syncExpirySchedule } from '../../../../ZoeW/src/features/push';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';
import {
    SHOP_EXPIRY_PAY_TEXT, SHOP_EXPIRY_RECHECK_MS, SHOP_EXPIRY_REMIND_DAYS, SHOP_EXPIRY_STATE_KEY, noteLicenseExpiry,
    refreshShopExpiryView, resetShopExpiry, shopExpiryDetail, shopExpiryScheduleTag, shopExpiryTitle
} from '../../../../ZoeW/src/features/shop-expiry';
import { closeSideDrawer } from '../../../../ZoeW/src/ui/page-nav';
import { AppNavbar } from '../../../../ZoeW/src/app/components/AppNavbar';
import { NotifyDrawer } from '../../../../ZoeW/src/app/components/NotifyDrawer';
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

async function activateWith(exp: number, state = 'active') {
    (window as any).ZoeLicense = { getStatus: vi.fn(async () => ({ state, exp, daysLeft: Math.ceil((exp - clock) / DAY) })), activationKeyString: () => 'ZOEKEY-payload.signature' };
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
    resetShopExpiry();
    (window as any).ZoeErrors = { capture: vi.fn() };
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
        expect(notifyBadgeCount(null, [], [], null, uiState.shopExpiryNotice)).toBe(0);
        expect(document.getElementById('navNotifyBadge')).toBeNull();
        step(() => { refreshNotifyView(); });
        clock = NOW + 3600e3;
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice!.isNew).toBe(false);
        expect(shopToasts(), 'ថ្ងៃដដែល ➜ toast តែម្តង').toHaveLength(1);
        clock = NOW + DAY;
        step(() => { refreshNotifyView(); });
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, isNew: true, title: shopExpiryTitle(2) });
        expect(shopToasts(), 'ថ្ងៃថ្មី ➜ toast ម្តងទៀត').toHaveLength(2);
        clock = NOW + 3 * DAY - 3600e3;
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
        noteLicenseExpiry({ state: 'active', exp: NOW + DAY });
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 1 });
        expect(appLocalStore!.getItem(SHOP_EXPIRY_STATE_KEY)).toBeNull();
        for (let i = 0; i < 5; i++) { clock += 60e3; refreshNotifyView(); }
        expect(shopToasts(), 'ផ្ទុកមិនបាន ➜ នៅតែ toast ម្តងក្នុងមួយថ្ងៃ (មិនមែនរាល់ ៦០ វិនាទី)').toHaveLength(1);
        openNotifyDrawer();
        expect(uiState.shopExpiryNotice!.isNew).toBe(false);
        for (let i = 0; i < 3; i++) { clock += 60e3; refreshNotifyView(); }
        expect(uiState.shopExpiryNotice!.isNew, 'បើក 🔔 រួច ➜ ផ្លាកមិនត្រឡប់មកវិញ').toBe(false);
        expect(notifyBadgeCount(null, [], [], null, uiState.shopExpiryNotice)).toBe(0);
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

describe('ហាង Supabase ៖ ថ្ងៃផុតពី my_account', () => {
    const SB = 'https://abcdefghijklmnopqrst.supabase.co';
    const TENANT = '11111111-2222-3333-4444-555555555555';

    function supabaseShop(row: any, rpc: (...args: any[]) => any) {
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: SB, supabaseKey: 'sb_publishable_' + 'k'.repeat(30) }));
        viewState.backendKind = 'supabase';
        firebaseState.auth = { currentUser: user, app: { options: { supabaseUrl: SB } }, _transport: { rpc } } as any;
        setPartialBackendFixtureValue(firebaseState, 'fb', { accountOf: () => (row ? { ...row } : null), tenantScope: () => TENANT });
        acceptFixtureSession();
    }

    it('ក្នុងបង្អួច ៣ ថ្ងៃ ➜ រំលឹក + អាន my_account ផ្ទាល់ (observational) ➜ Extend ➜ បាត់ · ≤ ១ ដងក្នុង ៣០ នាទី', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + 2 * DAY).toISOString() };
        const live = { ...row };
        const rpc = vi.fn(async (_name: string, _args: any, _timeout: number, opts: any) => {
            expect(opts.observational).toBe(true);
            return [live];
        });
        supabaseShop(row, rpc);
        expect(await ensureAppActivated()).toBe(true);
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2, title: shopExpiryTitle(2) });
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc.mock.calls[0][0]).toBe('my_account');
        await flush();
        expect(uiState.shopExpiryNotice, 'my_account ផ្ទាល់ដដែល ➜ នៅរំលឹក').not.toBeNull();
        live.expires_at = new Date(NOW + 32 * DAY).toISOString();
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
    });

    it('ហាងបិទ/ផុត (status) ➜ គ្មាន · my_account ផ្ទាល់ថាបិទ ➜ បាត់ · ហាងផ្សេងក្នុងចម្លើយ ➜ មិនប្រើ', async () => {
        const row = { tenant_id: TENANT, status: 'revoked', expires_at: new Date(NOW + DAY).toISOString() };
        const rpc = vi.fn(async () => [{ ...row, status: 'active', tenant_id: 'other-tenant', expires_at: new Date(NOW + 90 * DAY).toISOString() }]);
        supabaseShop(row, rpc);
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice).toBeNull();
        row.status = 'active';
        refreshShopExpiryView();
        await flush();
        expect(uiState.shopExpiryNotice, 'ចម្លើយហាងផ្សេង ➜ នៅប្រើ cache').toMatchObject({ daysLeft: 1 });
        rpc.mockImplementation(async () => [{ ...row, status: 'revoked' }]);
        clock = NOW + SHOP_EXPIRY_RECHECK_MS + 1;
        refreshShopExpiryView();
        await flush();
        expect(uiState.shopExpiryNotice).toBeNull();
    });

    it('អាន my_account ផ្ទាល់មិនបាន · ក្រៅបណ្ដាញ ➜ ប្រើថ្ងៃផុតចុងក្រោយ (មិនបោះ)', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + DAY).toISOString() };
        const rpc = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
        supabaseShop(row, rpc);
        refreshShopExpiryView();
        await flush();
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 1 });
        vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
        clock = NOW + SHOP_EXPIRY_RECHECK_MS + 1;
        refreshShopExpiryView();
        await flush();
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 1 });
        expect(shopToasts(), 'មិនទាន់បានបញ្ជាក់ពី Server ➜ គ្មាន toast').toHaveLength(0);
    });

    it('⛔ ថ្ងៃផុតក្នុង cache ចាស់ (Extend រួច ខណៈ App បើកពេញយប់) ➜ មិន toast មុនចម្លើយ my_account ផ្ទាល់ · ផ្ទាល់ថាដដែល ➜ toast ម្តង', async () => {
        const row = { tenant_id: TENANT, status: 'active', expires_at: new Date(NOW + 2 * DAY).toISOString() };
        let answer: (rows: any[]) => void = () => {};
        const rpc = vi.fn(() => new Promise<any[]>((resolve) => { answer = resolve; }));
        supabaseShop(row, rpc);
        refreshShopExpiryView();
        expect(uiState.shopExpiryNotice, 'ជួរ 🔔 ពី cache').toMatchObject({ daysLeft: 2 });
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(shopToasts(), 'រង់ចាំចម្លើយផ្ទាល់ ➜ មិនទាន់ toast').toHaveLength(0);
        answer([{ ...row, expires_at: new Date(NOW + 32 * DAY).toISOString() }]);
        await flush();
        expect(uiState.shopExpiryNotice, 'Extend រួច ➜ បាត់').toBeNull();
        expect(shopToasts(), '⛔ គ្មាន toast ខុស').toHaveLength(0);
        clock = NOW + DAY;
        row.expires_at = new Date(NOW + 3 * DAY).toISOString();
        resetShopExpiry();
        refreshShopExpiryView();
        expect(shopToasts()).toHaveLength(0);
        answer([{ ...row }]);
        await flush();
        expect(uiState.shopExpiryNotice).toMatchObject({ daysLeft: 2 });
        expect(shopToasts(), 'ផ្ទាល់បញ្ជាក់ ➜ toast ម្តង').toHaveLength(1);
        refreshShopExpiryView();
        expect(shopToasts()).toHaveLength(1);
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
        noteLicenseExpiry({ state: 'active', exp: NOW + 20 * DAY });
        expect(shopExpiryScheduleTag()).toBe('|shop:' + (NOW + 20 * DAY));
        expect(await syncExpirySchedule()).toBe(true);
        expect(posts).toEqual(['schedule']);
        Object.assign(pushRuntime, { scheduleAttemptAt: 0 });
        expect(await syncExpirySchedule()).toBe(false);
        noteLicenseExpiry({ state: 'active', exp: NOW + 50 * DAY });
        expect(await syncExpirySchedule()).toBe(true);
        expect(posts).toEqual(['schedule', 'schedule']);
    });
});
