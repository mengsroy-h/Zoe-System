import { openModalIds } from '../core/modals';
import { firebaseState, securityState, uiState } from '../core/state';
import { shopScope, shopScopePending } from '../core/shop-scope';
import { appSessionStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { NEXT_STEP_SESSION_KEY } from '../core/storage-keys';
import { lookupApiIsPalm } from './customer-table-prefetch';
import { getLookupApiConfig, openLookupApiConfigModal } from './lookup-config';
import { requestPinBeforeConfig } from './pin';
import { closeModal, openModalHelper } from '../ui/modal';
import type { MaybeLookupConfig } from '../services/lookup-types';

export const NEXT_STEP_WAIT_MAX_MS = 10 * 60 * 1000;

export const NEXT_STEP_POLL_MS = 2000;

let stopWaiting: (() => void) | null = null;

export function noteSetupLinkConnected() {
    safeStoreSet(appSessionStore, NEXT_STEP_SESSION_KEY, '1');
}

export function lookupIsReady(cfg: MaybeLookupConfig) {
    if (!cfg || !cfg.enabled || !cfg.url) return false;
    return !lookupApiIsPalm(cfg) || !!(cfg.palmTokenEnc || cfg.palmShared);
}

function cancelNextStepWait() {
    if (stopWaiting) stopWaiting();
    stopWaiting = null;
}

export function offerNextStepAfterLogin() {
    if (safeStoreGet(appSessionStore, NEXT_STEP_SESSION_KEY) !== '1') return false;
    cancelNextStepWait();
    const auth = firebaseState.authGeneration;
    const user = firebaseState.auth && firebaseState.auth.currentUser;
    if (!user) return false;
    let ticks = Math.ceil(NEXT_STEP_WAIT_MAX_MS / NEXT_STEP_POLL_MS);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe: (() => void)[] = [];
    const stop = () => {
        unsubscribe.forEach((fn) => fn());
        if (timer) clearTimeout(timer);
        timer = null;
        if (stopWaiting === stop) stopWaiting = null;
    };
    const check = () => {
        if (stopWaiting !== stop) return;
        if (firebaseState.authGeneration !== auth || !firebaseState.auth || firebaseState.auth.currentUser !== user) return stop();
        if (shopScopePending() || !shopScope()) return;
        if (lookupIsReady(getLookupApiConfig())) {
            safeStoreRemove(appSessionStore, NEXT_STEP_SESSION_KEY);
            return stop();
        }
        if (securityState.appIsLocked || openModalIds().length) return;
        safeStoreRemove(appSessionStore, NEXT_STEP_SESSION_KEY);
        stop();
        openModalHelper('nextStepModal');
    };
    const poll = () => {
        timer = null;
        if (stopWaiting !== stop) return;
        if (--ticks <= 0) return stop();
        check();
        if (stopWaiting === stop) timer = setTimeout(poll, NEXT_STEP_POLL_MS);
    };
    stopWaiting = stop;
    unsubscribe.push(uiState.subscribe(check), firebaseState.subscribe(check), securityState.subscribe(check));
    check();
    if (stopWaiting === stop) timer = setTimeout(poll, NEXT_STEP_POLL_MS);
    return true;
}

export function startNextStepZto() {
    closeModal('nextStepModal');
    requestPinBeforeConfig(openLookupApiConfigModal, 'lookupApi');
}
