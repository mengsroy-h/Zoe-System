import { securityState } from '../core/state';
import { appLocalStore, safeStoreGet } from '../core/storage';
import { ZTO_AUTOCLOSE_KEY, ZTO_LISTSYNC_KEY } from '../core/storage-keys';
import { viewState } from '../core/view-state';
import { getLookupApiConfig, lookupApiIsZto } from '../services/lookup-mode';
import { lookupApiSendsHeader } from '../services/lookup-request';
import type { MaybeLookupConfig } from '../services/lookup-types';

export const ZTO_FAST_MODE_HINT = 'ℹ️ សូមគូស «Fast Mode សម្រាប់ ZTO Lookup» ក្នុង API ស្វែងរកជាមុនសិន';

export function ztoListSyncEnabled() {
    return ztoFastModeIsOn()
        && safeStoreGet(appLocalStore, ZTO_LISTSYNC_KEY) !== '0';
}

export function refreshZtoListSyncUi() {
    const on = ztoListSyncEnabled();
    viewState.ztoListSyncText = on ? 'បើក' : 'បិទ';
    viewState.ztoListSyncOn = on;
    viewState.ztoListSyncDrawerVisible = ztoFastModeIsOn();
    viewState.ztoListSyncBtnVisible = !!(on && ztoStatusFeatureConfig());
}

export const ZTO_OPEN_RECHECK_MS = 60 * 60 * 1000;

export function ztoStatusFeatureConfig() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url || !lookupApiIsZto(cfg)) return null;
    return cfg;
}

export function ztoFastModeIsOn() {
    const cfg = getLookupApiConfig();
    return !!(cfg && cfg.fastMode);
}

export function ztoAutoCloseEnabled() {
    return ztoFastModeIsOn() && safeStoreGet(appLocalStore, ZTO_AUTOCLOSE_KEY) !== '0';
}

export function refreshZtoAutoCloseUi() {
    const on = ztoAutoCloseEnabled();
    viewState.ztoAutoCloseText = on ? 'បើក' : 'បិទ';
    viewState.ztoAutoCloseOn = on;
    viewState.ztoAutoCloseVisible = ztoFastModeIsOn();
}

export function ztoStatusSecretIsLocked(cfg: MaybeLookupConfig) {
    return !!(cfg && lookupApiSendsHeader(cfg) && cfg.headerValueEnc && !securityState.lookupSecretKey);
}
