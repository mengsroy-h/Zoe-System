/**
 * ✏️ ឈ្មោះទូរស័ព្ទក្នុង «💵 ចំណូលប្រចាំថ្ងៃ» (សំណើម្ចាស់គម្រោង ៖ «ក្នុងចំណូលប្រចាំថ្ងៃ វាបង្ហាញតែ model ចង់អោយដាក់ឈ្មោះទូរស័ព្ទបាន»)។
 *    ច្បាប់ ៖ ហាង Supabase ៖ ចុច ✏️ ក្បែរឈ្មោះទូរស័ព្ទ ➜ RPC `set_my_shop_device_label` (លេខកូដ ៨ hex · ឈ្មោះ ≤ `SHOP_DEVICE_LABEL_MAX` តួ ·
 *    ចន្លោះទទេ ➜ លុបឈ្មោះ) ➜ កាតបង្ហាញឈ្មោះ ហើយម៉ូដែល · លេខកូដ ៤ តួចុង នៅជួរតូចខាងក្រោម · គ្មានឈ្មោះ ➜ ម៉ូដែលដូចមុន ·
 *    ហាង Firebase · ZTO ស្វ័យប្រវត្តិ · មិនដឹងទូរស័ព្ទ ➜ គ្មាន ✏️ · ការអានបញ្ជីដែលចាប់ផ្តើមមុនការរក្សាទុក មិនសរសេរឈ្មោះចាស់ពីលើ ·
 *    វគ្គប្តូរពេលកំពុងរក្សាទុក ➜ ស្ងាត់ (មិនប៉ះបញ្ជីវគ្គថ្មី)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { SHOP_DEVICE_LABEL_MAX, refreshShopDeviceDirectory, setShopDeviceLabel, shopDeviceCanLabel, shopDeviceNameOf } from '../../../../ZoeW/src/features/shop-device';
import { openCollectedStatsModal, renameShopDevice } from '../../../../ZoeW/src/features/stats-modals';
import { ACTION_ALLOWLIST } from '../../../../ZoeW/src/core/runtime';
import { lookupAction } from '../../../../ZoeW/src/core/action-registry';
import { createRequire } from 'node:module';

const { projectReviewedDeviceLabel } = createRequire(import.meta.url)('../../reviewed-shop-device-label.cjs');

const device = vi.hoisted(() => ({ key: 'a1b2c3d4' }));
vi.mock('../../../../ZoeW/src/features/device-info', async () => {
    const actual: any = await vi.importActual('../../../../ZoeW/src/features/device-info');
    return { ...actual, deviceCloserKey: () => device.key };
});

const OTHER = 'c0ffee12';
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

type Row = { closer: string; model: string; platform: string; label?: string };

function fakeShop(tenant: string, rows: Row[]) {
    const state = { rows: rows.map((r) => ({ label: '', ...r })), sets: [] as Array<{ closer: string; label: string }>, lists: 0,
        mode: '' as '' | 'throw' | 'missing', holdList: null as null | Promise<void>, holdSet: null as null | Promise<void> };
    const sdk: any = {
        __supabase: true,
        tenantScope: (auth: any) => (auth && auth._tenant) || '',
        async listShopDevices() {
            state.lists += 1;
            const snapshot = state.rows.map((r) => ({ ...r }));
            if (state.holdList) await state.holdList;
            return snapshot;
        },
        async setShopDeviceLabel(_auth: any, closer: string, label: string) {
            state.sets.push({ closer, label });
            if (state.holdSet) await state.holdSet;
            if (state.mode === 'throw') throw new Error('boom');
            const row = state.rows.find((r) => r.closer === closer);
            if (!row || state.mode === 'missing') return false;
            row.label = label;
            return true;
        }
    };
    const auth: any = { currentUser: { uid: 'u-' + tenant }, _tenant: tenant };
    return { state, sdk, auth };
}

let tenantSeq = 0;
function install(rows: Row[]) {
    const shop = fakeShop('t' + (++tenantSeq), rows);
    firebaseState.fb = shop.sdk;
    firebaseState.auth = shop.auth;
    return shop;
}

beforeEach(() => {
    uiState.deviceInfo = { state: 'ready', model: 'Pixel 8', platform: 'Android 15', serial: 'x', serialKind: 'app' } as any;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
});

afterEach(() => {
    firebaseState.fb = null;
    firebaseState.auth = null;
    dataState.dailyCollectedData = {};
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('setShopDeviceLabel ៖ RPC · ទម្រង់ឈ្មោះ · បញ្ជីក្នុង memory', () => {
    it('1. ឈ្មោះកាត់ចន្លោះ · ដកតួបញ្ជា · រួមចន្លោះ ➜ ផ្ញើលេខកូដ និងឈ្មោះស្អាត · បញ្ជីបង្ហាញឈ្មោះភ្លាម', async () => {
        const shop = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }]);
        expect(await refreshShopDeviceDirectory()).toBe(true);
        expect(shopDeviceNameOf(OTHER)).toEqual({ model: 'SM-A546E', platform: 'Android 14', label: '' });
        expect(await setShopDeviceLabel(OTHER, '  តុ\u0007លក់   ១\n ')).toBe('saved');
        expect(shop.state.sets).toEqual([{ closer: OTHER, label: 'តុលក់ ១' }]);
        expect(shopDeviceNameOf(OTHER)?.label).toBe('តុលក់ ១');
    });

    it('2. ៤០ តួ ➜ ទទួល · ៤១ តួ (រាប់តាម code point មិនមែន UTF-16) ➜ invalid គ្មានការហៅ', async () => {
        const shop = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }]);
        await refreshShopDeviceDirectory();
        expect(SHOP_DEVICE_LABEL_MAX).toBe(40);
        expect(await setShopDeviceLabel(OTHER, '📱'.repeat(40))).toBe('saved');
        expect(await setShopDeviceLabel(OTHER, 'ក'.repeat(41))).toBe('invalid');
        expect(shop.state.sets.map((s) => Array.from(s.label).length)).toEqual([40]);
    });

    it('3. បញ្ជីពី server ដែលមានឈ្មោះ ➜ ឈ្មោះ · ឈ្មោះមានតួបញ្ជា ➜ ដកចេញ', async () => {
        install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14', label: 'បញ្ជរ\u0000 ២' }]);
        await refreshShopDeviceDirectory();
        expect(shopDeviceNameOf(OTHER)?.label).toBe('បញ្ជរ ២');
    });

    it('4. server ឆ្លើយ false ➜ missing · បោះកំហុស ➜ failed · គ្មានអ៊ីនធឺណិត ➜ offline · លេខកូដខុស ➜ failed', async () => {
        const shop = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }]);
        await refreshShopDeviceDirectory();
        shop.state.mode = 'missing';
        expect(await setShopDeviceLabel(OTHER, 'ក')).toBe('missing');
        shop.state.mode = 'throw';
        expect(await setShopDeviceLabel(OTHER, 'ក')).toBe('failed');
        shop.state.mode = '';
        expect(await setShopDeviceLabel('zto', 'ក')).toBe('failed');
        expect(await setShopDeviceLabel('', 'ក')).toBe('failed');
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
        expect(await setShopDeviceLabel(OTHER, 'ក')).toBe('offline');
        expect(shop.state.sets.length).toBe(2);
        expect(shopDeviceNameOf(OTHER)?.label).toBe('');
    });

    it('5. វគ្គប្តូរពេលកំពុងរក្សាទុក ➜ stale · បញ្ជីវគ្គថ្មីមិនប៉ះ', async () => {
        const first = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }]);
        await refreshShopDeviceDirectory();
        let release: () => void = () => {};
        first.state.holdSet = new Promise<void>((r) => { release = r; });
        const pending = setShopDeviceLabel(OTHER, 'ហាងចាស់');
        await settle();
        const second = install([{ closer: OTHER, model: 'iPhone', platform: 'iOS 26' }]);
        await refreshShopDeviceDirectory();
        release();
        expect(await pending).toBe('stale');
        expect(shopDeviceNameOf(OTHER)).toEqual({ model: 'iPhone', platform: 'iOS 26', label: '' });
        expect(second.state.sets.length).toBe(0);
    });

    it('6. ការអានបញ្ជីដែលចាប់ផ្តើមមុនការរក្សាទុក ➜ មិនសរសេរឈ្មោះចាស់ពីលើ · ការអានបន្ទាប់ឃើញឈ្មោះថ្មី', async () => {
        const shop = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }]);
        let release: () => void = () => {};
        shop.state.holdList = new Promise<void>((r) => { release = r; });
        const stale = refreshShopDeviceDirectory();
        await settle();
        shop.state.holdList = null;
        expect(await setShopDeviceLabel(OTHER, 'ថ្មី')).toBe('saved');
        const fresh = refreshShopDeviceDirectory();
        release();
        expect(await stale).toBe(false);
        expect(await fresh).toBe(true);
        expect(shopDeviceNameOf(OTHER)?.label).toBe('ថ្មី');
    });

    it('7. ហាង Firebase (គ្មាន __supabase) · គ្មានគណនី · គ្មានហាង ➜ មិនអាចដាក់ឈ្មោះ', () => {
        const shop = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }]);
        expect(shopDeviceCanLabel(OTHER)).toBe(true);
        expect(shopDeviceCanLabel('zto')).toBe(false);
        expect(shopDeviceCanLabel('')).toBe(false);
        firebaseState.fb = { ...shop.sdk, __supabase: false } as any;
        expect(shopDeviceCanLabel(OTHER)).toBe(false);
        firebaseState.fb = shop.sdk;
        firebaseState.auth = { currentUser: null, _tenant: 't' } as any;
        expect(shopDeviceCanLabel(OTHER)).toBe(false);
        firebaseState.auth = { currentUser: { uid: 'u' }, _tenant: '' } as any;
        expect(shopDeviceCanLabel(OTHER)).toBe(false);
    });
});

function seedCollected(day: string, at: number) {
    const bc = (code: string, extra: any = {}) => ({ code, isClosed: true, closedAt: at, cod: 1, dod: 0, ...extra });
    dataState.scanHistory = [{ id: 'h1', barcodes: [bc('A1', { closedBy: device.key }), bc('B1', { closedBy: OTHER }), bc('Z1', { ztoSignedAt: at }), bc('U1')] }] as any;
    dataState.deletedItems = [];
    const record: any = {};
    for (const code of ['A1', 'B1', 'Z1', 'U1']) record[pickupBarcodeKey(code)] = { c: 1, d: 0 };
    dataState.dailyCollectedData = { [day]: record } as any;
}

describe('កាត «💵 ចំណូលប្រចាំថ្ងៃ» ៖ ឈ្មោះ · ម៉ូដែលជាជួរតូច · ✏️', () => {
    it('8. គ្មានឈ្មោះ ➜ ម៉ូដែលដូចមុន · មានឈ្មោះ ➜ ឈ្មោះ + ម៉ូដែល · លេខកូដ · ✏️ តែទូរស័ព្ទមានលេខកូដ', async () => {
        const at = Date.now();
        const day = getZoneDateKey(at, 0);
        seedCollected(day, at);
        install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }, { closer: device.key, model: 'Pixel 8', platform: 'Android 15', label: 'បញ្ជរ ១' }]);
        await refreshShopDeviceDirectory();
        openCollectedStatsModal();
        await settle();
        const devices = (uiState.collectedStatsView as any).cards[0].devices;
        const by = Object.fromEntries(devices.map((d: any) => [d.key, d]));
        expect(by[device.key]).toMatchObject({ name: 'បញ្ជរ ១', detail: 'ទូរស័ព្ទនេះ · Pixel 8 · ••c3d4', closer: device.key });
        expect(by[OTHER]).toMatchObject({ name: 'SM-A546E', detail: 'Android 14 · ••ee12', closer: OTHER });
        expect(by.zto).toMatchObject({ name: 'បិទតាម ZTO ស្វ័យប្រវត្តិ', closer: '' });
        expect(by.unknown).toMatchObject({ name: 'មិនដឹងទូរស័ព្ទ', closer: '' });
        expect(await setShopDeviceLabel(OTHER, 'តុលក់ ២')).toBe('saved');
        openCollectedStatsModal();
        await settle();
        const after = Object.fromEntries((uiState.collectedStatsView as any).cards[0].devices.map((d: any) => [d.key, d]));
        expect(after[OTHER]).toMatchObject({ name: 'តុលក់ ២', detail: 'SM-A546E · Android 14 · ••ee12' });
    });

    it('8ខ. កាតបើករួច ➜ ឈ្មោះពីម៉ាស៊ីនបម្រើចូលកាតភ្លាមពេលបញ្ជីមកដល់ (បើកលើកដំបូង · ប្តូរឈ្មោះពេលបញ្ជីចាស់ហើយ)', async () => {
        const at = Date.now();
        const day = getZoneDateKey(at, 0);
        seedCollected(day, at);
        const shop = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14' }, { closer: device.key, model: 'Pixel 8', platform: 'Android 15', label: 'បញ្ជរ ១' }]);
        const names = () => Object.fromEntries((uiState.collectedStatsView as any).cards[0].devices.map((d: any) => [d.key, d.name]));
        registerModalMeta('collectedStatsModal', {});
        openCollectedStatsModal();
        expect(names()[OTHER], 'បញ្ជីមិនទាន់មកដល់').toBe('ទូរស័ព្ទ ••ee12');
        await vi.waitFor(() => expect(names()).toMatchObject({ [OTHER]: 'SM-A546E', [device.key]: 'បញ្ជរ ១' }));
        shop.state.rows[1].label = 'បញ្ជរ ៩';
        vi.stubGlobal('prompt', vi.fn(() => 'តុលក់ ៣'));
        const clock = Date.now.bind(Date);
        vi.spyOn(Date, 'now').mockImplementation(() => clock() + 10 * 60 * 1000);
        await renameShopDevice(OTHER);
        await vi.waitFor(() => expect(names(), 'ឈ្មោះដែលទូរស័ព្ទផ្សេងទើបប្តូរក៏ចូលដែរ').toMatchObject({ [OTHER]: 'តុលក់ ៣', [device.key]: 'បញ្ជរ ៩' }));
        unregisterModalMeta('collectedStatsModal');
    });

    it('9. ហាង Firebase ➜ ម៉ូដែលទូរស័ព្ទនេះ · «ទូរស័ព្ទ ••xxxx» · គ្មាន ✏️', async () => {
        const at = Date.now();
        const day = getZoneDateKey(at, 0);
        seedCollected(day, at);
        firebaseState.fb = { __supabase: false } as any;
        firebaseState.auth = { currentUser: { uid: 'u' } } as any;
        openCollectedStatsModal();
        await settle();
        const by = Object.fromEntries((uiState.collectedStatsView as any).cards[0].devices.map((d: any) => [d.key, d]));
        expect(by[device.key]).toMatchObject({ name: 'Pixel 8', detail: 'ទូរស័ព្ទនេះ · ••c3d4', closer: '' });
        expect(by[OTHER]).toMatchObject({ name: 'ទូរស័ព្ទ ••ee12', detail: 'ទូរស័ព្ទផ្សេង', closer: '' });
    });

    it('10. renameShopDevice ៖ prompt ➜ រក្សាទុក · បោះបង់ ➜ គ្មានការហៅ · ទទេលើឈ្មោះមានស្រាប់ ➜ សួរ confirm (APK មិនបំពេញតម្លៃចាស់) · ប៊ូតុងស្ថិតក្នុង ACTION_REGISTRY និង mirror', async () => {
        const shop = install([{ closer: OTHER, model: 'SM-A546E', platform: 'Android 14', label: 'ចាស់' }]);
        await refreshShopDeviceDirectory();
        const prompt = vi.fn(() => '  ថ្មី ');
        vi.stubGlobal('prompt', prompt);
        await renameShopDevice(OTHER);
        expect(prompt).toHaveBeenCalledTimes(1);
        expect((prompt.mock.calls[0] as any[])[1]).toBe('ចាស់');
        expect(shop.state.sets).toEqual([{ closer: OTHER, label: 'ថ្មី' }]);
        prompt.mockReturnValueOnce(null as any);
        await renameShopDevice(OTHER);
        expect(shop.state.sets.length).toBe(1);
        await renameShopDevice('zto');
        expect(prompt).toHaveBeenCalledTimes(2);
        const confirm = vi.fn(() => false);
        vi.stubGlobal('confirm', confirm);
        prompt.mockReturnValueOnce('   ');
        await renameShopDevice(OTHER);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(shop.state.sets.length).toBe(1);
        confirm.mockReturnValueOnce(true);
        prompt.mockReturnValueOnce('');
        await renameShopDevice(OTHER);
        expect(shop.state.sets).toEqual([{ closer: OTHER, label: 'ថ្មី' }, { closer: OTHER, label: '' }]);
        prompt.mockReturnValueOnce('');
        await renameShopDevice(OTHER);
        expect(confirm).toHaveBeenCalledTimes(2);
        expect(shop.state.sets.length).toBe(3);
        expect(lookupAction('renameShopDevice')).toBe(renameShopDevice);
        expect(ACTION_ALLOWLIST).toContain('renameShopDevice');
    });
});

describe('reviewed-shop-device-label ៖ ដកតែជួរឈរ label ដែលបានត្រួត', () => {
    const table = (columns: any[]) => ({ relations: [{ schema: 'public', name: 'member_devices', kind: 'r', columns }, { schema: 'public', name: 'tenants', kind: 'r', columns: [['id', 'uuid', true]] }] });
    const base = [['tenant_id', 'uuid', true], ['last_seen', 'timestamp with time zone', true]];
    it('11. label text not null ជួរចុង ➜ ដកចេញ · ទម្រង់ផ្សេង (nullable · ប្រភេទផ្សេង · មិននៅចុង · គ្មាន) ➜ បោះកំហុស', () => {
        expect(projectReviewedDeviceLabel(table([...base, ['label', 'text', true]])).relations[0].columns).toEqual(base);
        expect(projectReviewedDeviceLabel(table([...base, ['label', 'text', true]])).relations[1].columns).toEqual([['id', 'uuid', true]]);
        expect(() => projectReviewedDeviceLabel(table([...base, ['label', 'text', false]]))).toThrow();
        expect(() => projectReviewedDeviceLabel(table([...base, ['label', 'character varying(40)', true]]))).toThrow();
        expect(() => projectReviewedDeviceLabel(table([['label', 'text', true], ...base]))).toThrow();
        expect(() => projectReviewedDeviceLabel(table(base))).toThrow();
        expect(() => projectReviewedDeviceLabel({ relations: [] })).toThrow();
    });
});
