import type { LookupConfig, MaybeLookupConfig } from './lookup-types';
import { shopOwnsSetting } from '../core/shop-scope';
import { appLocalStore } from '../core/storage';
import { effectiveZtoTrashMode, lastSeenShopZtoTrashMode } from './zto-trash-mode';
import { must } from '../core/check';

export function safeLookupReason(raw: unknown) {
    const text = String(raw === null || raw === undefined ? '' : raw).trim();
    return /^[A-Za-z0-9_.:@-]{1,80}$/.test(text) ? text : '';
}

export function lookupApiIsZto(cfg: MaybeLookupConfig): cfg is LookupConfig {
    if (!cfg || !cfg.url) return false;
    return /(?:^|\/)\.netlify\/functions\/zto-order-detail\/?(?:[?#]|$)/i.test(String(cfg.url).trim());
}

export function lookupApiIsPalm(cfg: MaybeLookupConfig): cfg is LookupConfig {
    if (!lookupApiIsZto(cfg)) return false;
    try { return new URL(cfg.url, window.location.href).searchParams.get('palm') === '1'; } catch (_) { return false; }
}

export function getLookupApiConfig(adoptLegacy = true): LookupConfig | null {
    try {
        const raw = must(appLocalStore, 'appLocalStore').getItem('zoew_lookup_api_config');
        const cfg = raw ? JSON.parse(raw) : null;
        return shopOwnsSetting(cfg, 'zoew_lookup_api_config', adoptLegacy) ? cfg : null;
    } catch (e) {
        return null;
    }
}

export function ztoTrashModeOf(cfg: MaybeLookupConfig) {
    if (!cfg?.enabled || !lookupApiIsZto(cfg)) return 'local';
    return lookupApiIsPalm(cfg) ? 'palm' : 'cookie';
}

export function getZtoTrashMode() {
    return ztoTrashModeOf(getLookupApiConfig());
}

export function getShopZtoTrashMode() {
    return effectiveZtoTrashMode(getZtoTrashMode());
}

export function getManualZtoTrashMode() {
    return getShopZtoTrashMode() || lastSeenShopZtoTrashMode() || 'local';
}
