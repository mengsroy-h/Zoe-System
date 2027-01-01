import { firebaseState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { loadDeviceInfo } from './device-info';
import { documentIsHidden } from '../platform/document-io';
import type { BackendAuth, BackendSdk } from '../services/backend-types';
import { must } from '../core/check';

type LabelSdk = Required<Pick<BackendSdk, 'setShopDeviceLabel'>>;

export const SHOP_DEVICE_RETRY_MS = 5 * 60 * 1000;
export const SHOP_DEVICE_HEARTBEAT_MS = 5 * 60 * 1000;

const shopDeviceState: { noted: string; notedAt: number; pending: null | { key: string; promise: Promise<boolean> }; failedKey: string; failedAt: number } = { noted: '', notedAt: 0, pending: null, failedKey: '', failedAt: 0 };

function shopTenantOf(sdk: BackendSdk | null, account: BackendAuth | null) {
    return sdk && typeof sdk.tenantScope === 'function' ? sdk.tenantScope(account as BackendAuth) : '';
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
        .then(() => must(sdk.noteDevice, 'noteDevice').call(sdk, account, { serial: info.serial, model: info.model, platform: info.platform }))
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
export const SHOP_DEVICE_LABEL_MAX = 40;
export const SHOP_DEVICE_CLOSER_PATTERN = /^[0-9a-f]{8}$/;

export type ShopDeviceName = { model: string; platform: string; label: string };

const shopDeviceDirectory: { tenant: string; at: number; epoch: number; names: Map<string, ShopDeviceName>; pending: null | Promise<boolean> } = { tenant: '', at: 0, epoch: 0, names: new Map(), pending: null };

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
    const epoch = shopDeviceDirectory.epoch;
    const pending = Promise.resolve()
        .then(() => must(sdk.listShopDevices, 'listShopDevices').call(sdk, account))
        .then((rows) => {
            if (!Array.isArray(rows) || firebaseState.fb !== sdk || firebaseState.auth !== account || shopTenantOf(sdk, account) !== tenant) return false;
            if (shopDeviceDirectory.epoch !== epoch) return false;
            const names = new Map<string, ShopDeviceName>();
            rows.forEach((row) => {
                const closer = row && typeof row.closer === 'string' ? row.closer : '';
                if (!SHOP_DEVICE_CLOSER_PATTERN.test(closer) || names.has(closer)) return;
                names.set(closer, { model: shopDeviceText(row.model, 80), platform: shopDeviceText(row.platform, 40), label: Array.from(shopDeviceLabelText(row.label)).slice(0, SHOP_DEVICE_LABEL_MAX).join('') });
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

export function shopDeviceLabelText(value: unknown): string {
    return shopDeviceText(value, 1000).replace(/\s+/g, ' ');
}

export function shopDeviceCanLabel(closer: string): boolean {
    const sdk = firebaseState.fb;
    const account = firebaseState.auth;
    return SHOP_DEVICE_CLOSER_PATTERN.test(closer) && !!sdk && !!sdk.__supabase && typeof sdk.setShopDeviceLabel === 'function'
        && !!account && !!account.currentUser && !!shopTenantOf(sdk, account);
}

export type ShopDeviceLabelResult = 'saved' | 'missing' | 'invalid' | 'offline' | 'failed' | 'stale';

export async function setShopDeviceLabel(closer: string, value: unknown): Promise<ShopDeviceLabelResult> {
    const sdk = firebaseState.fb;
    const account = firebaseState.auth;
    const label = shopDeviceLabelText(value);
    if (!shopDeviceCanLabel(closer)) return 'failed';
    if (Array.from(label).length > SHOP_DEVICE_LABEL_MAX) return 'invalid';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    const tenant = shopTenantOf(sdk, account);
    let saved: boolean;
    try {
        saved = await (sdk as LabelSdk).setShopDeviceLabel(account as BackendAuth, closer, label);
    } catch {
        return firebaseState.fb !== sdk || firebaseState.auth !== account || shopTenantOf(sdk, account) !== tenant ? 'stale' : 'failed';
    }
    if (firebaseState.fb !== sdk || firebaseState.auth !== account || shopTenantOf(sdk, account) !== tenant) return 'stale';
    if (!saved) return 'missing';
    shopDeviceDirectory.epoch++;
    shopDeviceDirectory.pending = null;
    if (shopDeviceDirectory.tenant === tenant) {
        const current = shopDeviceDirectory.names.get(closer);
        if (current) {
            const names = new Map(shopDeviceDirectory.names);
            names.set(closer, { ...current, label });
            shopDeviceDirectory.names = names;
        } else {
            shopDeviceDirectory.at = 0;
        }
    }
    return 'saved';
}
