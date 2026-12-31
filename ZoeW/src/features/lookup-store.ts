import { sameShop, shopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreSet } from '../core/storage';
import { ztoTrashModeOf } from '../services/lookup-mode';
import { withdrawZtoTrashMode } from '../services/zto-trash-mode';
import { clearCustomerDataTableCache } from './customer-table-rows';
import { clearZtoPickupStatusStore } from './zto-status-reset';
import type { LookupConfig } from '../services/lookup-types';

function storedZtoTrashModeHere() {
    try {
        const cfg = JSON.parse(safeStoreGet(appLocalStore, 'zoew_lookup_api_config') || 'null');
        return cfg && (!cfg.shop || sameShop(cfg.shop, shopScope())) ? ztoTrashModeOf(cfg) : 'local';
    } catch (e) {
        return 'local';
    }
}

export function storeLookupApiConfig(cfg: LookupConfig) {
    const before = storedZtoTrashModeHere();
    if (!safeStoreSet(appLocalStore, 'zoew_lookup_api_config', JSON.stringify(cfg))) {
        alert("មិនអាចរក្សាទុក Config បានទេ! ទំហំផ្ទុករបស់ browser ពេញ ឬត្រូវបានបិទ (ឧ. Private Mode)។");
        return false;
    }
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    if (ztoTrashModeOf(cfg) !== before) withdrawZtoTrashMode(before);
    return true;
}
