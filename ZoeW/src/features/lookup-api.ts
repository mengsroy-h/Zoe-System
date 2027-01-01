import { setFieldValue } from '../app/refs';
import { fetchCustomerDataTableRows } from './customer-table';
import { getLookupApiConfig } from '../services/lookup-mode';
import { openModalHelper } from '../ui/modal';
import { lookupApiSupportsList } from '../services/lookup-request';
import { clearZtoWarmSoon, customerTablePrefetchAllowed, scheduleZtoWarmSoon, warmZtoLookupProxyIfConfigured } from './customer-table-timing';

export { ZTO_IDENTITY_RETRY_REASONS, ZTO_ID_TOKEN_LOOKUP_TIMEOUT_MS, ZTO_ID_TOKEN_TIMEOUT_MS, addPalmSessionHeader, addZtoIdentityHeader, buildCustomerListApiUrl, buildLookupRequestHeaders, lookupApiIsAppsScript, lookupApiSendsHeader, lookupApiSupportsList, ztoAccountSignedIn, ztoIdToken, ztoIdentityRefusalIsTransient } from '../services/lookup-request';
export { clearZtoWarmSoon, runZtoWarmSoon, scheduleZtoWarmSoon } from './customer-table-timing';

export function warmZtoLookupProxyNow() {
    try {
        const cfg = getLookupApiConfig();
        if (!cfg || !cfg.enabled) return false;
        if (!customerTablePrefetchAllowed()) {
            scheduleZtoWarmSoon();
            return false;
        }
        clearZtoWarmSoon();
        return warmZtoLookupProxyIfConfigured(cfg);
    } catch (e) {
        return false;
    }
}

export function openCustomerDataTableModal() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.url) {
        alert("សូមកំណត់ Config API ស្វែងរកអតិថិជនជាមុនសិន (⋯ ➜ 🔌 API ស្វែងរកអតិថិជន) មុននឹងបើកតារាងនេះ។");
        return;
    }
    if (!lookupApiSupportsList(cfg)) {
        alert("ZTO Lookup មិនមានតារាងទិន្នន័យទាំងមូលទេ។ សូមស្កេន Barcode ដើម្បីស្វែងរកផ្ទាល់ពី ZTO។");
        return;
    }
    setFieldValue('customerDataTableSearchInput', '');
    openModalHelper('customerDataTableModal');
    fetchCustomerDataTableRows(false);
}
