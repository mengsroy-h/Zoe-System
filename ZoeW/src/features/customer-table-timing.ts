import { elapsedSince } from '../core/elapsed';
import { quietly } from '../core/quiet';
import { firebaseState, lookupState, uiState } from '../core/state';
import { getLookupApiConfig, lookupApiIsPalm, lookupApiIsZto } from '../services/lookup-mode';
import { fetchWithTimeout, linkIsFrugal } from '../services/network';
import { autoLookupInFlight } from './auto-lookup-state';
import type { MaybeLookupConfig } from '../services/lookup-types';

export const CUSTOMER_TABLE_CACHE_MS = 5 * 60 * 1000;
export const CUSTOMER_TABLE_FAIL_COOLDOWN_MS = 60 * 1000;
export const CUSTOMER_TABLE_TRUST_MS = 2 * CUSTOMER_TABLE_CACHE_MS;
export const CUSTOMER_TABLE_TICK_SLACK_MS = 5 * 1000;
export const CUSTOMER_TABLE_SOON_BUSY_MS = 3000;
export const CUSTOMER_TABLE_SOON_MAX_WAIT_MS = 90 * 1000;
export const ZTO_WARMUP_COOLDOWN_MS = 4 * 60 * 1000;
export const ZTO_WARMUP_TIMEOUT_MS = 6000;

export function customerTablePrefetchAllowed() {
    if (!firebaseState.auth || !firebaseState.auth.currentUser) return false;
    if (navigator.onLine === false) return false;
    if (linkIsFrugal()) return false;
    if (uiState.isModalOpen) return false;
    if (autoLookupInFlight.size > 0) return false;
    return true;
}

export function clearCustomerTableRetry() {
    if (lookupState.customerTableRetryTimer) {
        clearTimeout(lookupState.customerTableRetryTimer);
        lookupState.customerTableRetryTimer = null;
    }
    lookupState.customerTableFailStreak = 0;
}

export function customerTableNeedsRefresh() {
    if (!Array.isArray(lookupState.customerDataTableRows)) return true;
    if (lookupState.customerTableIsPartial) return true;
    return elapsedSince(lookupState.customerDataTableFetchedAt) >= CUSTOMER_TABLE_CACHE_MS - CUSTOMER_TABLE_TICK_SLACK_MS;
}

export function clearCustomerTableSoonRefresh() {
    if (lookupState.customerTableSoonTimer) {
        clearTimeout(lookupState.customerTableSoonTimer);
        lookupState.customerTableSoonTimer = null;
    }
    lookupState.customerTableSoonArmedAt = 0;
}

export function warmZtoLookupProxyIfConfigured(cfg: MaybeLookupConfig) {
    if (!cfg || !cfg.enabled || !lookupApiIsZto(cfg) || lookupState.ztoWarmupInFlight || elapsedSince(lookupState.ztoWarmupAt) < ZTO_WARMUP_COOLDOWN_MS) return false;
    const raw = String(cfg.url).trim();
    const marker = '/.netlify/functions/zto-order-detail';
    const markerAt = raw.toLowerCase().indexOf(marker);
    const target = (markerAt === -1 ? marker : raw.slice(0, markerAt) + marker) + (lookupApiIsPalm(cfg) ? '?palm=1' : '');
    lookupState.ztoWarmupAt = Date.now();
    lookupState.ztoWarmupInFlight = true;
    fetchWithTimeout(target, { method: 'OPTIONS', cache: 'no-store', credentials: 'same-origin' }, ZTO_WARMUP_TIMEOUT_MS, 'ZTO warmup timed out')
        .catch(quietly('customer-table-prefetch'))
        .finally(() => { lookupState.ztoWarmupInFlight = false; });
    return true;
}

export function clearZtoWarmSoon() {
    if (lookupState.ztoWarmSoonTimer) {
        clearTimeout(lookupState.ztoWarmSoonTimer);
        lookupState.ztoWarmSoonTimer = null;
    }
    lookupState.ztoWarmSoonArmedAt = 0;
}

export function scheduleZtoWarmSoon() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !lookupApiIsZto(cfg)) {
        clearZtoWarmSoon();
        return false;
    }
    if (lookupState.ztoWarmSoonTimer) return true;
    lookupState.ztoWarmSoonArmedAt = Date.now();
    lookupState.ztoWarmSoonTimer = setTimeout(runZtoWarmSoon, CUSTOMER_TABLE_SOON_BUSY_MS);
    return true;
}

export function runZtoWarmSoon() {
    lookupState.ztoWarmSoonTimer = null;
    if (elapsedSince(lookupState.ztoWarmSoonArmedAt) >= CUSTOMER_TABLE_SOON_MAX_WAIT_MS) {
        lookupState.ztoWarmSoonArmedAt = 0;
        return;
    }
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !lookupApiIsZto(cfg)) {
        clearZtoWarmSoon();
        return;
    }
    if (!customerTablePrefetchAllowed()) {
        lookupState.ztoWarmSoonTimer = setTimeout(runZtoWarmSoon, CUSTOMER_TABLE_SOON_BUSY_MS);
        return;
    }
    lookupState.ztoWarmSoonArmedAt = 0;
    warmZtoLookupProxyIfConfigured(cfg);
}
