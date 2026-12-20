import { firebaseState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { loadDeviceInfo } from './device-info';
import { documentIsHidden } from '../platform/document-io';

export const SHOP_DEVICE_RETRY_MS = 5 * 60 * 1000;
export const SHOP_DEVICE_HEARTBEAT_MS = 5 * 60 * 1000;

const shopDeviceState = { noted: '', notedAt: 0, pending: null as null | { key: string; promise: Promise<boolean> }, failedKey: '', failedAt: 0 };

function shopTenantOf(sdk, account) {
    return sdk && typeof sdk.tenantScope === 'function' ? sdk.tenantScope(account) : '';
}

function shopDeviceCanSend() {
    if (documentIsHidden()) return false;
    return !(typeof navigator !== 'undefined' && navigator.onLine === false);
}

export async function noteShopDevice() {
    const sdk = firebaseState.fb;
    const account = firebaseState.auth;
    if (!sdk || !sdk.__supabase || typeof sdk.noteDevice !== 'function' || !account || !account.currentUser) return false;
    const tenant = shopTenantOf(sdk, account);
    if (!tenant) return false;
    const info = await loadDeviceInfo();
    if (!info || !info.serial) return false;
    if (firebaseState.fb !== sdk || firebaseState.auth !== account || !account.currentUser || shopTenantOf(sdk, account) !== tenant) return false;
    const key = [tenant, account.currentUser.uid, info.serial, info.model, info.platform].join('|');
    if (key === shopDeviceState.noted && elapsedSince(shopDeviceState.notedAt) < SHOP_DEVICE_HEARTBEAT_MS) return true;
    if (shopDeviceState.pending && shopDeviceState.pending.key === key) return shopDeviceState.pending.promise;
    if (shopDeviceState.failedKey === key && elapsedSince(shopDeviceState.failedAt) < SHOP_DEVICE_RETRY_MS) return false;
    if (!shopDeviceCanSend()) return false;
    const promise = Promise.resolve()
        .then(() => sdk.noteDevice(account, { serial: info.serial, model: info.model, platform: info.platform }))
        .then((ok) => {
            if (ok !== true) return false;
            shopDeviceState.noted = key;
            shopDeviceState.notedAt = Date.now();
            shopDeviceState.failedKey = '';
            return true;
        }, () => {
            shopDeviceState.failedKey = key;
            shopDeviceState.failedAt = Date.now();
            return false;
        })
        .finally(() => {
            if (shopDeviceState.pending && shopDeviceState.pending.promise === promise) shopDeviceState.pending = null;
        });
    shopDeviceState.pending = { key, promise };
    return promise;
}

export const SHOP_DEVICE_LIST_TTL_MS = 5 * 60 * 1000;

export type ShopDeviceName = { model: string; platform: string };

const shopDeviceDirectory = { tenant: '', at: 0, names: new Map<string, ShopDeviceName>(), pending: null as null | Promise<boolean> };

function shopDeviceText(value: unknown, max: number): string {
    return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, max) : '';
}

export function shopDeviceNameOf(closer: string): ShopDeviceName | null {
    const sdk = firebaseState.fb;
    const account = firebaseState.auth;
    if (!closer || !shopDeviceDirectory.tenant || shopDeviceDirectory.tenant !== shopTenantOf(sdk, account)) return null;
    return shopDeviceDirectory.names.get(closer) || null;
}

export function refreshShopDeviceDirectory(): Promise<boolean> {
    const sdk = firebaseState.fb;
    const account = firebaseState.auth;
    if (!sdk || !sdk.__supabase || typeof sdk.listShopDevices !== 'function' || !account || !account.currentUser) return Promise.resolve(false);
    const tenant = shopTenantOf(sdk, account);
    if (!tenant) return Promise.resolve(false);
    if (shopDeviceDirectory.tenant === tenant && elapsedSince(shopDeviceDirectory.at) < SHOP_DEVICE_LIST_TTL_MS) return Promise.resolve(true);
    if (shopDeviceDirectory.pending) return shopDeviceDirectory.pending;
    if (!shopDeviceCanSend()) return Promise.resolve(false);
    const pending = Promise.resolve()
        .then(() => sdk.listShopDevices(account))
        .then((rows) => {
            if (!Array.isArray(rows) || firebaseState.fb !== sdk || firebaseState.auth !== account || shopTenantOf(sdk, account) !== tenant) return false;
            const names = new Map<string, ShopDeviceName>();
            rows.forEach((row) => {
                const closer = row && typeof row.closer === 'string' ? row.closer : '';
                if (!/^[0-9a-f]{8}$/.test(closer) || names.has(closer)) return;
                names.set(closer, { model: shopDeviceText(row.model, 80), platform: shopDeviceText(row.platform, 40) });
            });
            shopDeviceDirectory.tenant = tenant;
            shopDeviceDirectory.at = Date.now();
            shopDeviceDirectory.names = names;
            return true;
        }, () => false)
        .finally(() => {
            if (shopDeviceDirectory.pending === pending) shopDeviceDirectory.pending = null;
        });
    shopDeviceDirectory.pending = pending;
    return pending;
}
