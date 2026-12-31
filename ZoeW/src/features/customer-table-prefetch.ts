import { lookupState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { fetchCustomerDataTableRows } from './customer-table';
import { getLookupApiConfig } from '../services/lookup-mode';
import { lookupApiSupportsList } from '../services/lookup-request';
import { CUSTOMER_TABLE_FAIL_COOLDOWN_MS, CUSTOMER_TABLE_SOON_BUSY_MS, CUSTOMER_TABLE_SOON_MAX_WAIT_MS, clearCustomerTableRetry, clearCustomerTableSoonRefresh, customerTableNeedsRefresh, customerTablePrefetchAllowed } from './customer-table-timing';

export { safeLookupReason, lookupApiIsZto, lookupApiIsPalm } from '../services/lookup-mode';
export { ZTO_BARCODE_RE, ztoBarcodeShapeIsValid } from '../services/scan-formats';
export { CUSTOMER_TABLE_CACHE_MS, CUSTOMER_TABLE_FAIL_COOLDOWN_MS, CUSTOMER_TABLE_SOON_BUSY_MS, CUSTOMER_TABLE_SOON_MAX_WAIT_MS, CUSTOMER_TABLE_TICK_SLACK_MS, CUSTOMER_TABLE_TRUST_MS, ZTO_WARMUP_COOLDOWN_MS, ZTO_WARMUP_TIMEOUT_MS, clearCustomerTableRetry, clearCustomerTableSoonRefresh, customerTableNeedsRefresh, customerTablePrefetchAllowed, warmZtoLookupProxyIfConfigured } from './customer-table-timing';

export const CUSTOMER_TABLE_RETRY_STEPS_MS = [65 * 1000, 2 * 60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];

export const CUSTOMER_TABLE_RETRY_BUSY_MS = 20 * 1000;

export const CUSTOMER_TABLE_SOON_MS = 1200;

export function scheduleCustomerTableRetry() {
    if (lookupState.customerTableRetryTimer) return;
    const idx = Math.min(lookupState.customerTableFailStreak, CUSTOMER_TABLE_RETRY_STEPS_MS.length - 1);
    lookupState.customerTableFailStreak++;
    lookupState.customerTableRetryTimer = setTimeout(runCustomerTableRetry, CUSTOMER_TABLE_RETRY_STEPS_MS[idx]);
}

export function runCustomerTableRetry() {
    lookupState.customerTableRetryTimer = null;
    if (!customerTablePrefetchAllowed()) {
        lookupState.customerTableRetryTimer = setTimeout(runCustomerTableRetry, CUSTOMER_TABLE_RETRY_BUSY_MS);
        return;
    }
    const cfg = getLookupApiConfig();
    if (!lookupApiSupportsList(cfg)) {
        clearCustomerTableRetry();
        return;
    }
    fetchCustomerDataTableRows(true);
}

export function scheduleCustomerTableSoonRefresh(force?: boolean) {
    const cfg = getLookupApiConfig();
    if (!lookupApiSupportsList(cfg)) {
        clearCustomerTableSoonRefresh();
        return;
    }
    if (lookupState.customerTableSoonTimer) return;
    if (!force && !customerTableNeedsRefresh()) return;
    lookupState.customerTableSoonArmedAt = Date.now();
    lookupState.customerTableSoonTimer = setTimeout(runCustomerTableSoonRefresh, CUSTOMER_TABLE_SOON_MS);
}

export function runCustomerTableSoonRefresh() {
    lookupState.customerTableSoonTimer = null;
    if (elapsedSince(lookupState.customerTableSoonArmedAt) >= CUSTOMER_TABLE_SOON_MAX_WAIT_MS) {
        lookupState.customerTableSoonArmedAt = 0;
        return;
    }
    if (!customerTablePrefetchAllowed()) {
        lookupState.customerTableSoonTimer = setTimeout(runCustomerTableSoonRefresh, CUSTOMER_TABLE_SOON_BUSY_MS);
        return;
    }
    lookupState.customerTableSoonArmedAt = 0;
    if (elapsedSince(lookupState.customerDataTableLastFailedAt) < CUSTOMER_TABLE_FAIL_COOLDOWN_MS) return;
    const cfg = getLookupApiConfig();
    if (lookupApiSupportsList(cfg)) fetchCustomerDataTableRows(true, true);
}
