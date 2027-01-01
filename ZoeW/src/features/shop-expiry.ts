import { getServerNow, serverClockIsTrustworthy } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { shopScope } from '../core/shop-scope';
import { firebaseState, uiState } from '../core/state';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { appZoneParts, getZoneDateKey } from '../core/timezone';
import { viewState } from '../core/view-state';
import { documentIsHidden } from '../platform/document-io';
import { captureConnectionOperation } from '../services/connection-flow';
import { withTimeout } from '../services/network';
import { showToast } from '../ui/toast';
import type { BackendAuth } from '../services/backend-types';
import { quietFailure } from '../core/quiet';
import { must } from '../core/check';

export const SHOP_EXPIRY_REMIND_DAYS = 3;
export const SHOP_EXPIRY_PAY_TEXT = 'សូមទាក់ទងអ្នកលក់ ដើម្បីបង់ប្រាក់បន្តសុពលភាព';
export const SHOP_EXPIRY_STATE_KEY = 'zoew_shop_expiry_v1';
export const SHOP_EXPIRY_RECHECK_MS = 30 * 60 * 1000;
export const SHOP_EXPIRY_RECHECK_TIMEOUT_MS = 8000;
export const SHOP_EXPIRY_RETRY_MS = 2 * 60 * 1000;
export const SHOP_EXPIRY_CONFIRM_MS = 2 * SHOP_EXPIRY_RECHECK_MS;
export const SHOP_EXPIRY_TOAST_FRESH_MS = 2 * 60 * 1000;

export interface ShopExpiryNotice {
    shop: string;
    day: string;
    daysLeft: number;
    expiresAt: number;
    title: string;
    detail: string;
    isNew: boolean;
}

interface ShopExpirySaved {
    shop: string;
    seen: string;
    toast: string;
}

interface ShopExpiryRuntime {
    license: { owner: string; expiresAt: number; at: number } | null;
    licenseWanted: boolean;
    licenseAskedAt: number;
    account: { owner: string; tenant: string; active: boolean; expiresAt: number; at: number } | null;
    checkOwner: string;
    checkedAt: number;
    checking: boolean;
    checkFailed: boolean;
    seen: string;
    toasted: string;
}

export const shopExpiryRuntime: ShopExpiryRuntime = {
    license: null,
    licenseWanted: false,
    licenseAskedAt: 0,
    account: null,
    checkOwner: '',
    checkedAt: 0,
    checking: false,
    checkFailed: false,
    seen: '',
    toasted: ''
};

function zoneDayNumber(ms: number) {
    const parts = appZoneParts(ms);
    return Math.floor(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86400000);
}

export function shopExpiryDaysLeft(expiresAt: unknown, now: unknown) {
    if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || typeof now !== 'number' || !Number.isFinite(now) || expiresAt <= now) return -1;
    return zoneDayNumber(expiresAt) - zoneDayNumber(now);
}

export function shopExpiryTitle(daysLeft: number) {
    return daysLeft > 0 ? '⏳ គណនីហាងនឹងផុតកំណត់ក្នុង ' + daysLeft + ' ថ្ងៃ' : '⏳ គណនីហាងផុតកំណត់ថ្ងៃនេះ';
}

export function shopExpiryDetail(expiresAt: number) {
    const parts = appZoneParts(expiresAt);
    return 'ផុតថ្ងៃទី ' + parts.day + '/' + parts.month + '/' + parts.year + ' ម៉ោង ' + parts.hour + ':' + parts.minute + ' · ' + SHOP_EXPIRY_PAY_TEXT;
}

function shopExpirySessionKey() {
    const user = firebaseState.auth && firebaseState.auth.currentUser;
    const shop = shopScope();
    if (!user || !shop) return '';
    return viewState.backendKind + '|' + firebaseState.authGeneration + '|' + user.uid + '|' + shop;
}

function shopExpiryOwner() {
    return firebaseState.isDatabaseInitialized ? shopExpirySessionKey() : '';
}

function readShopExpirySaved(): ShopExpirySaved {
    try {
        const raw = JSON.parse(safeStoreGet(appLocalStore, SHOP_EXPIRY_STATE_KEY) || 'null');
        return {
            shop: raw && typeof raw.shop === 'string' ? raw.shop : '',
            seen: raw && typeof raw.seen === 'string' ? raw.seen : '',
            toast: raw && typeof raw.toast === 'string' ? raw.toast : ''
        };
    } catch (e) {
        return { shop: '', seen: '', toast: '' };
    }
}

function writeShopExpirySaved(next: ShopExpirySaved) {
    safeStoreSet(appLocalStore, SHOP_EXPIRY_STATE_KEY, JSON.stringify(next));
}

export function noteLicenseExpiry(status: ZoeLicenseStatus | null | undefined) {
    const owner = shopExpirySessionKey();
    const exp = status && status.state === 'active' ? Number(status.exp) : NaN;
    const prev = shopExpiryRuntime.license;
    if (!owner || viewState.backendKind !== 'firebase' || !Number.isFinite(exp) || exp <= 0) shopExpiryRuntime.license = null;
    else if (must(status, 'status').checkedOnline === true) shopExpiryRuntime.license = { owner, expiresAt: exp, at: Date.now() };
    else shopExpiryRuntime.license = prev && prev.owner === owner && prev.at > 0 ? prev : { owner, expiresAt: exp, at: 0 };
    refreshShopExpiryView();
}

function licenseConfirmed(owner: string, maxAgeMs: number) {
    const license = shopExpiryRuntime.license;
    return !!(license && license.owner === owner && license.at > 0 && elapsedSince(license.at) < maxAgeMs);
}

export function shopExpiryWantsLicenseCheck() {
    if (!shopExpiryRuntime.licenseWanted || navigator.onLine === false) return false;
    if (elapsedSince(shopExpiryRuntime.licenseAskedAt) < SHOP_EXPIRY_RETRY_MS) return false;
    shopExpiryRuntime.licenseAskedAt = Date.now();
    return true;
}

function accountRow() {
    const sdk = firebaseState.fb;
    return sdk && typeof sdk.accountOf === 'function' ? sdk.accountOf(firebaseState.auth as BackendAuth) : null;
}

function accountExpiry(owner: string) {
    const row = accountRow();
    if (!row || !row.tenant_id || row.status !== 'active') return 0;
    const live = shopExpiryRuntime.account;
    if (live && live.owner === owner && live.tenant === String(row.tenant_id)) return live.active ? live.expiresAt : 0;
    const at = Date.parse(String(row.expires_at || ''));
    return Number.isFinite(at) ? at : 0;
}

export function shopExpiresAt() {
    const owner = shopExpiryOwner();
    if (!owner) return 0;
    if (viewState.backendKind === 'supabase') return accountExpiry(owner);
    const license = shopExpiryRuntime.license;
    return viewState.backendKind === 'firebase' && license && license.owner === owner ? license.expiresAt : 0;
}

export function shopExpiryScheduleTag() {
    const at = shopExpiresAt();
    return at > 0 ? '|shop:' + Math.floor(at) : '';
}

async function recheckAccountExpiry(owner: string, tenant: string) {
    const transport = firebaseState.auth && firebaseState.auth._transport;
    if (!transport || typeof transport.rpc !== 'function') return;
    const operation = captureConnectionOperation();
    const current = () => operation.current() && shopExpiryOwner() === owner;
    shopExpiryRuntime.checking = true;
    shopExpiryRuntime.checkOwner = owner;
    shopExpiryRuntime.checkedAt = Date.now();
    let changed = false;
    shopExpiryRuntime.checkFailed = true;
    try {
        const rows = await withTimeout(transport.rpc('my_account', {}, SHOP_EXPIRY_RECHECK_TIMEOUT_MS,
            { observational: true, current, deadline: performance.now() + SHOP_EXPIRY_RECHECK_TIMEOUT_MS }),
            SHOP_EXPIRY_RECHECK_TIMEOUT_MS, 'Shop expiry check timed out');
        const row = Array.isArray(rows) ? rows[0] : null;
        if (current() && row && String(row.tenant_id || '') === tenant) {
            const at = Date.parse(String(row.expires_at || ''));
            shopExpiryRuntime.account = { owner, tenant, active: row.status === 'active', expiresAt: Number.isFinite(at) ? at : 0, at: Date.now() };
            shopExpiryRuntime.checkFailed = false;
            changed = true;
        }
    } catch (e) { quietFailure('shop-expiry', e); } finally {
        shopExpiryRuntime.checking = false;
    }
    if (changed && current()) refreshShopExpiryView();
}

function accountConfirmed(owner: string, maxAgeMs: number) {
    const row = accountRow();
    const live = shopExpiryRuntime.account;
    return !!(row && live && live.owner === owner && live.tenant === String(row.tenant_id || '') && elapsedSince(live.at) < maxAgeMs);
}

function maybeRecheckAccount(owner: string, wantFresh: boolean) {
    const row = accountRow();
    if (!row || !row.tenant_id || shopExpiryRuntime.checking || navigator.onLine === false) return;
    const gap = shopExpiryRuntime.checkFailed ? SHOP_EXPIRY_RETRY_MS : (wantFresh ? SHOP_EXPIRY_TOAST_FRESH_MS : SHOP_EXPIRY_RECHECK_MS);
    if (shopExpiryRuntime.checkOwner === owner && elapsedSince(shopExpiryRuntime.checkedAt) < gap) return;
    void recheckAccountExpiry(owner, String(row.tenant_id));
}

function setNotice(next: ShopExpiryNotice | null) {
    const prev = uiState.shopExpiryNotice;
    if (prev === next || (prev && next && JSON.stringify(prev) === JSON.stringify(next))) return;
    uiState.shopExpiryNotice = next;
}

export function refreshShopExpiryView() {
    shopExpiryRuntime.licenseWanted = false;
    const owner = shopExpiryOwner();
    const now = getServerNow();
    if (!owner || !serverClockIsTrustworthy() || !Number.isFinite(now)) { setNotice(null); return; }
    const expiresAt = shopExpiresAt();
    const daysLeft = shopExpiryDaysLeft(expiresAt, now);
    if (daysLeft < 0 || daysLeft > SHOP_EXPIRY_REMIND_DAYS) { setNotice(null); return; }
    const shop = shopScope();
    const day = getZoneDateKey(now, 0);
    const mark = shop + '|' + day;
    const saved = readShopExpirySaved();
    const sameShop = saved.shop === shop;
    const toastDue = !(sameShop && saved.toast === day) && shopExpiryRuntime.toasted !== mark && !documentIsHidden();
    const supabase = viewState.backendKind === 'supabase';
    if (supabase) {
        maybeRecheckAccount(owner, toastDue && !accountConfirmed(owner, SHOP_EXPIRY_TOAST_FRESH_MS));
        if (!accountConfirmed(owner, SHOP_EXPIRY_CONFIRM_MS)) { setNotice(null); return; }
    } else {
        shopExpiryRuntime.licenseWanted = (toastDue && !licenseConfirmed(owner, SHOP_EXPIRY_TOAST_FRESH_MS)) || !licenseConfirmed(owner, SHOP_EXPIRY_RECHECK_MS);
        if (!licenseConfirmed(owner, SHOP_EXPIRY_CONFIRM_MS)) { setNotice(null); return; }
    }
    const title = shopExpiryTitle(daysLeft);
    const detail = shopExpiryDetail(expiresAt);
    const seen = (sameShop && saved.seen === day) || shopExpiryRuntime.seen === mark;
    setNotice({ shop, day, daysLeft, expiresAt, title, detail, isNew: !seen });
    if (toastDue && (supabase ? accountConfirmed(owner, SHOP_EXPIRY_TOAST_FRESH_MS) : licenseConfirmed(owner, SHOP_EXPIRY_TOAST_FRESH_MS))) {
        shopExpiryRuntime.toasted = mark;
        writeShopExpirySaved({ shop, seen: sameShop ? saved.seen : '', toast: day });
        showToast('⚠️ ' + title + ' — ' + detail);
    }
    if (uiState.notifyDrawerOpen && !documentIsHidden()) markShopExpirySeen();
}

export function markShopExpirySeen() {
    const notice = uiState.shopExpiryNotice;
    if (!notice || !notice.isNew || notice.shop !== shopScope()) return;
    shopExpiryRuntime.seen = notice.shop + '|' + notice.day;
    const saved = readShopExpirySaved();
    writeShopExpirySaved({ shop: notice.shop, seen: notice.day, toast: saved.shop === notice.shop ? saved.toast : '' });
    setNotice(Object.assign({}, notice, { isNew: false }));
}

export function resetShopExpiry() {
    shopExpiryRuntime.license = null;
    shopExpiryRuntime.licenseWanted = false;
    shopExpiryRuntime.licenseAskedAt = 0;
    shopExpiryRuntime.account = null;
    shopExpiryRuntime.checkOwner = '';
    shopExpiryRuntime.checkedAt = 0;
    shopExpiryRuntime.checkFailed = false;
    shopExpiryRuntime.seen = '';
    shopExpiryRuntime.toasted = '';
    uiState.shopExpiryNotice = null;
}
