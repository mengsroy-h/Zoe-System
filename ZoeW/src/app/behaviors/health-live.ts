import { captureConnectionOperation } from '../../services/connection-flow';
import { createLifecycleScope } from '../../platform/lifecycle-scope';
import { firebaseState, lookupState, securityState, uiState } from '../../core/state';
import { viewState } from '../../core/view-state';
import { appLocalStore, safeStoreGet } from '../../core/storage';
import { modalIsOpen } from '../../core/modals';
import { buildHealthAdvice } from '../../features/health-advice';
import { healthPendingRow, healthWaitingRow } from '../../features/health-rows';
import type { HealthRow } from '../../features/health-rows';
import { forgetHealthDatabaseMeasure, healthCheckResultIsCurrent, healthDatabaseShownRow, invalidateHealthCheck, runHealthCheck } from '../../features/health-check';
import { healthClockRow, healthCustomerTableRow, healthDatabaseRow, healthNetworkRow, healthSheetScriptRow } from '../../features/health-live-rows';

const HEALTH_POLL_INTERVAL_MS = 30000;
const HEALTH_CHANGE_DEBOUNCE_MS = 250;
const HEALTH_REFRESH_MS = 1000;

export function watchHealthCheck() {
    const scope = createLifecycleScope();
    let stopped = false;
    let dirty = false;
    let nextAutomaticAt = 0;
    let recovering = false;
    let nextRecoveryAt = 0;
    let wasBusy = viewState.healthRecheckBusy;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const signature = () => JSON.stringify([
        firebaseState.authGeneration, firebaseState.auth?.currentUser?.uid,
        firebaseState.auth?._account, firebaseState.auth?._accountUnverified,
        !!securityState.lookupSecretKey, safeStoreGet(appLocalStore, 'zoew_lookup_api_config')
    ]);
    const databaseMark = () => JSON.stringify(healthDatabaseRow());
    const tableMark = () => JSON.stringify([lookupState.customerDataTableFetchedAt, lookupState.customerTableIsPartial, lookupState.customerDataTableRows?.length]);
    let previous = signature();
    let previousSecret = securityState.lookupSecretKey;
    let owner = captureConnectionOperation();
    let database = databaseMark();
    let table = tableMark();
    const noteContext = () => {
        previous = signature();
        previousSecret = securityState.lookupSecretKey;
        owner = captureConnectionOperation();
        database = databaseMark();
        table = tableMark();
    };
    const available = () => !stopped && modalIsOpen('healthCheckModal') && !document.hidden;
    const clear = () => { if (timer !== null) clearTimeout(timer); timer = null; };
    const untilAllowed = () => (dirty && recovering ? Math.min(nextAutomaticAt, nextRecoveryAt) : nextAutomaticAt) - performance.now();
    const schedule = (ms: number) => {
        clear();
        if (available()) timer = setTimeout(tick, Math.max(ms, untilAllowed()));
    };
    const invalidate = (clearPalm = false) => {
        invalidateHealthCheck(clearPalm);
        uiState.healthRows = [navigator.onLine === false ? healthNetworkRow()
            : untilAllowed() > HEALTH_CHANGE_DEBOUNCE_MS ? healthWaitingRow() : healthPendingRow()];
        uiState.healthAdvice = null;
    };
    const changed = (clearPalm = false) => {
        if (!available()) return;
        dirty = true;
        recovering ||= viewState.healthRecheckBusy || wasBusy;
        invalidate(clearPalm);
        schedule(HEALTH_CHANGE_DEBOUNCE_MS);
    };
    const tick = () => {
        timer = null;
        if (!available()) return;
        if (!dirty && viewState.healthRecheckBusy) { schedule(HEALTH_POLL_INTERVAL_MS); return; }
        if (!dirty) { dirty = true; schedule(HEALTH_CHANGE_DEBOUNCE_MS); return; }
        if (viewState.healthRecheckBusy) return;
        dirty = false;
        if (recovering) nextRecoveryAt = performance.now() + HEALTH_POLL_INTERVAL_MS;
        recovering = false;
        nextAutomaticAt = performance.now() + HEALTH_POLL_INTERVAL_MS;
        void runHealthCheck(false, false, true).finally(() => {
            nextAutomaticAt = performance.now() + HEALTH_POLL_INTERVAL_MS;
            if (available()) schedule(dirty ? HEALTH_CHANGE_DEBOUNCE_MS : HEALTH_POLL_INTERVAL_MS);
        });
    };
    const put = (row: HealthRow) => {
        const next = JSON.stringify(row);
        if (!uiState.healthRows?.some((shown) => shown.label === row.label && JSON.stringify(shown) !== next)) return;
        uiState.healthRows = uiState.healthRows.map((shown) => shown.label === row.label ? row : shown);
        uiState.healthAdvice = buildHealthAdvice(uiState.healthRows);
    };
    const refresh = () => {
        if (!available()) return;
        put(healthClockRow());
        put(healthSheetScriptRow());
        const nextTable = tableMark();
        if (nextTable !== table) {
            table = nextTable;
            put(healthCustomerTableRow());
        }
        const nextDatabase = databaseMark();
        if (nextDatabase !== database) {
            database = nextDatabase;
            forgetHealthDatabaseMeasure();
            if (healthDatabaseRow().state === 'bad') put(healthNetworkRow());
        }
        put(healthDatabaseShownRow());
        if (dirty || viewState.healthRecheckBusy || !((uiState.healthRows?.length ?? 0) > 1) || healthCheckResultIsCurrent()) return;
        dirty = true;
        recovering = true;
        schedule(HEALTH_CHANGE_DEBOUNCE_MS);
    };
    const stateChanged = () => {
        if (signature() === previous && previousSecret === securityState.lookupSecretKey && owner.current()) { refresh(); return; }
        noteContext();
        changed();
    };
    const keepFresh = () => { refreshTimer = setTimeout(() => { keepFresh(); stateChanged(); }, HEALTH_REFRESH_MS); };
    const externalChange = () => {
        noteContext();
        changed(true);
    };
    const visibility = () => {
        if (document.hidden) {
            clear();
            recovering ||= viewState.healthRecheckBusy || wasBusy;
            invalidate(true);
            dirty = true;
        }
        else externalChange();
    };
    const storage = (event: StorageEvent) => {
        if (event.storageArea && event.storageArea !== appLocalStore) return;
        if (event.key !== null && !['zoew_firebase_config', 'zoew_lookup_api_config', 'zoe_license_activation_ZOE',
            'zoe_license_device_id', 'zoew-sb-auth', 'zoew-sb-account', 'zoew-sb-auth-owner'].includes(event.key)) return;
        externalChange();
    };
    const offs = [firebaseState, lookupState, securityState].map((store) => store.subscribe(stateChanged));
    offs.push(viewState.subscribe(() => {
        if (wasBusy && !viewState.healthRecheckBusy) nextAutomaticAt = performance.now() + HEALTH_POLL_INTERVAL_MS;
        wasBusy = viewState.healthRecheckBusy;
        stateChanged();
        if (dirty && !viewState.healthRecheckBusy) {
            if (healthCheckResultIsCurrent()) { dirty = false; recovering = false; schedule(HEALTH_POLL_INTERVAL_MS); }
            else schedule(HEALTH_CHANGE_DEBOUNCE_MS);
        }
    }));
    window.addEventListener('online', externalChange);
    window.addEventListener('offline', externalChange);
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', visibility);
    const workers = navigator.serviceWorker;
    if (typeof workers?.addEventListener === 'function') scope.listen(workers, 'controllerchange', externalChange);
    schedule(HEALTH_POLL_INTERVAL_MS);
    keepFresh();
    return () => {
        stopped = true;
        clear();
        if (refreshTimer !== null) clearTimeout(refreshTimer);
        invalidateHealthCheck(true);
        offs.forEach((off) => off());
        window.removeEventListener('online', externalChange);
        window.removeEventListener('offline', externalChange);
        window.removeEventListener('storage', storage);
        document.removeEventListener('visibilitychange', visibility);
        scope.dispose();
    };
}
