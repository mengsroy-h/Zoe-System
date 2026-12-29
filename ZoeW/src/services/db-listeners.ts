import { dataState, firebaseState } from '../core/state';
import { modalIsOpen } from '../core/modals';
import { getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { appLocalStore } from '../core/storage';
import { DB_LISTENER_KEYS, DB_LISTENER_KEY_DAILY_COLLECTED, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_MONTHLY_REVENUE, VIEW_NOT_MEASURABLE_NOTICE, VIEW_UNKNOWN_VALUE, dbListenerFailedPaths, dbListenerPendingPaths } from '../core/text';
import { generateUniqueId, normalizeBarcodesOf, parseTimestampFromId } from '../domain/barcode';
import { parseParcelNumber } from '../domain/parcel-number';
import { runAutomaticDeletedCleanup } from '../domain/cleanup';
import { flushPendingRegistryReleases } from '../domain/registry';
import { invalidateStaleNotifyViews, refreshNotifyRemovedView } from '../features/notifications';
import { renderRecentlyDeleted } from '../features/trash';
import { RECENT_PHONES_MAX, collectPhoneSuggestions } from '../features/phone-suggest';
import { DB_LISTENER_PROGRESS_GRACE_MS, DB_LISTENER_RETRY_MIN_GAP_MS, LISTENER_RECOVERY_STEPS_MS, clearInfoListenerRecovery, clearReconnectWatchdog, renderConnectionStatus } from './connection';
import { debouncedRenderAfterHistorySync } from './network';
import { rawSnapshotToItemList } from '../ui/modal-stack';
import { liveSuccessCount, refreshLiveToasts, showToast } from '../ui/toast';
import { attachZtoShopSweepListener, resetZtoShopSweep } from './zto-shop-sweep';
import { attachZtoTrashModeListener, resetZtoTrashMode } from './zto-trash-mode';
import { attachZtoSweepLaneListener, resetZtoSweepLane } from './zto-sweep-lane';
import { resumePickupResetOutcomes } from './pickup-reset';
import { DAILY_ARCHIVE_RETRY_MS, dailyWindowStartKey, notifyDailyArchiveWatchers } from './daily-window';
import type { BackendDatabase, BackendReference, BackendSdk } from './backend-types';

export const dbListenerReportedFailures = new Set();

let listenersAuthGeneration = -1;

type DailyKind = 'revenue' | 'pickup';
type DailyView = Partial<Record<string, unknown>>;
type DailyViews = Record<DailyKind, DailyView | null>;
type DailySdk = BackendSdk & Required<Pick<BackendSdk, 'query' | 'orderByKey' | 'startAt' | 'endBefore'>>;

const dailyWindow = {
    generation: -1,
    db: null as BackendDatabase | null,
    authGeneration: -1,
    wanted: false,
    reported: false,
    attempt: 0,
    recent: { revenue: null, pickup: null } as DailyViews,
    archive: { revenue: null, pickup: null } as DailyViews,
    windowOffs: [] as Array<() => void>,
    archiveOffs: [] as Array<() => void>
};

function dailyQueriesSupported(sdk: BackendSdk | null) {
    return !!sdk && typeof sdk.query === 'function' && typeof sdk.orderByKey === 'function'
        && typeof sdk.startAt === 'function' && typeof sdk.endBefore === 'function';
}

function dropDailyListeners(offs: Array<() => void>) {
    offs.splice(0).forEach((off) => { try { off(); } catch (e) {} });
}

function applyDailyView(kind: DailyKind, keepRecent = false) {
    const current: DailyView = kind === 'revenue' ? dataState.dailyRevenueData : dataState.dailyPickupData;
    const from = firebaseState.dailyWindowFrom;
    let recent = dailyWindow.recent[kind] || {};
    if (keepRecent && from && dailyWindow.recent[kind] && current && typeof current === 'object') {
        recent = {};
        for (const key of Object.keys(current)) if (key >= from) recent[key] = current[key];
    }
    const view = Object.assign({}, dailyWindow.archive[kind] || {}, recent);
    if (kind === 'revenue') dataState.dailyRevenueData = view as typeof dataState.dailyRevenueData;
    else dataState.dailyPickupData = view as typeof dataState.dailyPickupData;
}

function failDailyArchive(error: unknown) {
    dropDailyListeners(dailyWindow.archiveOffs);
    dailyWindow.attempt++;
    dailyWindow.archive = { revenue: null, pickup: null };
    firebaseState.dailyArchiveState = 'failed';
    firebaseState.dailyArchiveFailedAt = Date.now();
    applyDailyView('revenue', true);
    applyDailyView('pickup', true);
    if (!dailyWindow.reported) {
        dailyWindow.reported = true;
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: 'daily archive listener' });
    }
    notifyDailyArchiveWatchers();
    debouncedRenderAfterHistorySync();
}

function attachDailyArchive(listenerGeneration: number) {
    const sdk = firebaseState.fb as DailySdk;
    const from = firebaseState.dailyWindowFrom;
    dropDailyListeners(dailyWindow.archiveOffs);
    const attempt = ++dailyWindow.attempt;
    dailyWindow.archive = { revenue: null, pickup: null };
    firebaseState.dailyArchiveState = 'pending';
    const owns = () => listenerGeneration === firebaseState.dbListenerGeneration && dailyWindow.generation === listenerGeneration && dailyWindow.attempt === attempt;
    const refs: Record<DailyKind, BackendReference<DailyView> | null> = { revenue: firebaseState.dbRefDailyRevenue, pickup: firebaseState.dbRefDailyPickup };
    (['revenue', 'pickup'] as DailyKind[]).forEach((kind) => {
        if (!owns()) return;
        if (!refs[kind]) { dailyWindow.archive[kind] = {}; return; }
        try {
            const off = sdk.onValue(sdk.query(refs[kind] as BackendReference<DailyView>, sdk.orderByKey(), sdk.endBefore(from)), (snapshot) => {
                if (!owns()) return;
                dailyWindow.archive[kind] = snapshot.val() || {};
                applyDailyView(kind, true);
                if (firebaseState.dailyArchiveState === 'pending' && dailyWindow.archive.revenue && dailyWindow.archive.pickup) {
                    firebaseState.dailyArchiveState = 'ready';
                    dailyWindow.reported = false;
                    notifyDailyArchiveWatchers();
                }
                debouncedRenderAfterHistorySync();
            }, (error) => {
                if (owns()) failDailyArchive(error);
            });
            if (typeof off === 'function') dailyWindow.archiveOffs.push(off);
        } catch (error) {
            if (owns()) failDailyArchive(error);
        }
    });
    if (owns() && firebaseState.dailyArchiveState === 'pending' && dailyWindow.archive.revenue && dailyWindow.archive.pickup) {
        firebaseState.dailyArchiveState = 'ready';
        notifyDailyArchiveWatchers();
    }
}

export function requestDailyArchive() {
    if (!firebaseState.dailyWindowFrom || !firebaseState.fb || dailyWindow.generation !== firebaseState.dbListenerGeneration) return false;
    const state = firebaseState.dailyArchiveState;
    if (state === 'pending' || state === 'ready') return true;
    if (state === 'failed' && elapsedSince(firebaseState.dailyArchiveFailedAt) < DAILY_ARCHIVE_RETRY_MS) return false;
    dailyWindow.wanted = true;
    attachDailyArchive(dailyWindow.generation);
    return true;
}

function beginDailyWindow(listenerGeneration: number) {
    dropDailyListeners(dailyWindow.windowOffs);
    dropDailyListeners(dailyWindow.archiveOffs);
    const sameSession = dailyWindow.db === firebaseState.db && dailyWindow.authGeneration === firebaseState.authGeneration;
    dailyWindow.wanted = sameSession && dailyWindow.wanted;
    if (!sameSession) dailyWindow.reported = false;
    dailyWindow.db = firebaseState.db;
    dailyWindow.authGeneration = firebaseState.authGeneration;
    dailyWindow.generation = listenerGeneration;
    dailyWindow.attempt++;
    dailyWindow.recent = { revenue: null, pickup: null };
    dailyWindow.archive = { revenue: null, pickup: null };
    firebaseState.dailyWindowFrom = dailyQueriesSupported(firebaseState.fb) ? dailyWindowStartKey(getServerNow()) : '';
    firebaseState.dailyArchiveState = 'idle';
    firebaseState.dailyArchiveFailedAt = 0;
    return firebaseState.dailyWindowFrom;
}

function dailyWindowTarget<T>(ref: BackendReference<T>, from: string) {
    return from ? (firebaseState.fb as DailySdk).query(ref, (firebaseState.fb as DailySdk).orderByKey(), (firebaseState.fb as DailySdk).startAt(from)) : ref;
}

function keepDailyWindowOff(off: () => void, from: string) {
    if (from && typeof off === 'function') dailyWindow.windowOffs.push(off);
}

export function dbListenersBelongToSession() {
    return firebaseState.isDatabaseInitialized && listenersAuthGeneration === firebaseState.authGeneration;
}

export function detachDatabaseListeners() {
    firebaseState.dbListenerGeneration++;
    resetZtoShopSweep();
    resetZtoTrashMode();
    resetZtoSweepLane();
    dropDailyListeners(dailyWindow.windowOffs);
    dropDailyListeners(dailyWindow.archiveOffs);
    dailyWindow.attempt++;
    dailyWindow.recent = { revenue: null, pickup: null };
    dailyWindow.archive = { revenue: null, pickup: null };
    firebaseState.dailyArchiveState = 'idle';
    firebaseState.dailyArchiveFailedAt = 0;
    if (!firebaseState.fb) return;
    [firebaseState.dbRefDailyRevenue, firebaseState.dbRefMonthlyRevenue, firebaseState.dbRefDailyPickup, firebaseState.dbRefDailyCollected, firebaseState.dbRefHistory, firebaseState.dbRefDeleted, firebaseState.dbRefExchangeRate]
        .forEach((ref) => { if (ref) { try { (firebaseState.fb as BackendSdk).off(ref); } catch (e) {} } });
}

export function clearDbListenerRecovery() {
    if (firebaseState.dbListenerRecoveryTimer) {
        clearTimeout(firebaseState.dbListenerRecoveryTimer);
        firebaseState.dbListenerRecoveryTimer = null;
    }
    firebaseState.dbListenerRecoveryAttempt = 0;
}

export function dbListenerViewIsStale(pathKey: string) {
    return dbListenerPendingPaths.has(pathKey) || dbListenerFailedPaths.has(pathKey);
}

export function anyDbListenerViewIsStale(pathKeys: readonly string[]) {
    if (!Array.isArray(pathKeys)) return false;
    for (let i = 0; i < pathKeys.length; i++) {
        if (dbListenerViewIsStale(pathKeys[i])) return true;
    }
    return false;
}

export function viewIsMeasurable(pathKeys: readonly string[]) {
    return firebaseState.isDatabaseInitialized && !anyDbListenerViewIsStale(pathKeys);
}

export function emptyViewMessage(pathKeys: readonly string[], emptyText: string) {
    return viewIsMeasurable(pathKeys) ? emptyText : VIEW_NOT_MEASURABLE_NOTICE;
}

export function viewCountText(count: number, pathKeys: readonly string[]) {
    return count || viewIsMeasurable(pathKeys) ? String(count) : VIEW_UNKNOWN_VALUE;
}

export function noteDbListenerAlive(pathKey: string) {
    const wasPending = dbListenerPendingPaths.delete(pathKey);
    const wasFailed = dbListenerFailedPaths.delete(pathKey);
    if (wasPending || wasFailed) firebaseState.touch();
    dbListenerReportedFailures.delete(pathKey);
    dbListenerReportedFailures.delete('shop');
    flushPendingRegistryReleases();
    if (wasPending) {
        firebaseState.dbListenerProgressAt = Date.now();
        firebaseState.dbListenerPendingSeen = dbListenerPendingPaths.size;
    }
    if (wasPending && !dbListenerPendingPaths.size) { renderConnectionStatus(); refreshLiveToasts(); }
    if (!firebaseState.dbListenersFailed || dbListenerPendingPaths.size || dbListenerFailedPaths.size) return;
    firebaseState.dbListenersFailed = false;
    firebaseState.dbListenerOutageNoticeShown = false;
    clearDbListenerRecovery();
    const announced = liveSuccessCount();
    renderConnectionStatus();
    if (liveSuccessCount() === announced) showToast('✅ ទិន្នន័យភ្ជាប់មកវិញហើយ — តារាងទាន់សម័យវិញហើយ', 'success', true);
}

export function dbListenerResyncIsProgressing() {
    if (!dbListenerPendingPaths.size) return false;
    return elapsedSince(firebaseState.dbListenerProgressAt) < DB_LISTENER_PROGRESS_GRACE_MS;
}

export function attemptDbListenerRecovery() {
    firebaseState.dbListenerRecoveryTimer = null;
    if (!firebaseState.dbListenersFailed) return;
    if (firebaseState.sessionExpiryCheck === 'expired' || firebaseState.sessionExpiryCheck === 'signed-out') return;
    if (!firebaseState.db || !firebaseState.fb || !firebaseState.auth || !firebaseState.auth.currentUser) { scheduleDbListenerRecovery(); return; }
    if ((navigator.onLine as boolean) === false) { scheduleDbListenerRecovery(); return; }
    if (dbListenerResyncIsProgressing()) { scheduleDbListenerRecovery(); return; }
    const sinceLastAttempt = elapsedSince(firebaseState.lastDbListenerAttemptAt);
    if (sinceLastAttempt < DB_LISTENER_RETRY_MIN_GAP_MS) {
        firebaseState.dbListenerRecoveryTimer = setTimeout(attemptDbListenerRecovery, DB_LISTENER_RETRY_MIN_GAP_MS - sinceLastAttempt);
        return;
    }
    firebaseState.lastDbListenerAttemptAt = Date.now();
    initDatabaseListeners();
    scheduleDbListenerRecovery();
}

export function scheduleDbListenerRecovery() {
    if (firebaseState.dbListenerRecoveryTimer || !firebaseState.dbListenersFailed) return;
    const step = LISTENER_RECOVERY_STEPS_MS[Math.min(firebaseState.dbListenerRecoveryAttempt, LISTENER_RECOVERY_STEPS_MS.length - 1)];
    firebaseState.dbListenerRecoveryAttempt++;
    firebaseState.dbListenerRecoveryTimer = setTimeout(attemptDbListenerRecovery, step);
}

export function resetDbListenerHealthState() {
    firebaseState.sdkUnavailableNoticeShown = false;
    clearInfoListenerRecovery();
    firebaseState.dbListenersFailed = false;
    firebaseState.dbListenerOutageNoticeShown = false;
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dbListenerReportedFailures.clear();
    firebaseState.dbListenerPendingSeen = 0;
    firebaseState.dbListenerProgressAt = 0;
    firebaseState.lastDbListenerAttemptAt = 0;
    clearDbListenerRecovery();
    clearReconnectWatchdog();
}

export function retryFailedDbListenersNow() {
    if (!firebaseState.dbListenersFailed) return;
    clearDbListenerRecovery();
    attemptDbListenerRecovery();
}

export function handleDbListenerError(err: (Error & { shopRefused?: boolean }) | null | undefined, pathKey?: string) {
    console.error('Firebase listener error:', err);
    const reportKey = err && err.shopRefused ? 'shop' : (pathKey ? String(pathKey) : '*');
    if (!dbListenerReportedFailures.has(reportKey)) {
        dbListenerReportedFailures.add(reportKey);
        if (window.ZoeErrors) ZoeErrors.capture(err, { context: 'Firebase listener error' });
    }
    if (pathKey && !dbListenerFailedPaths.has(pathKey)) {
        dbListenerFailedPaths.add(pathKey);
        firebaseState.touch();
    }
    invalidateStaleNotifyViews();
    firebaseState.dbListenersFailed = true;
    renderConnectionStatus();
    if (!firebaseState.dbListenerOutageNoticeShown) {
        firebaseState.dbListenerOutageNoticeShown = true;
        showToast('⚠️ ដាច់ការទាញយកទិន្នន័យពី Server — តារាងអាចមិនទាន់សម័យ។ កំពុងព្យាយាមភ្ជាប់ឡើងវិញ...', 'warn', true);
    }
    scheduleDbListenerRecovery();
}

export function initDatabaseListeners() {
    if (!firebaseState.db || !firebaseState.fb) return false;

    detachDatabaseListeners();
    const listenerGeneration = ++firebaseState.dbListenerGeneration;
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    const listenerRefs: Partial<Record<string, BackendReference | null>> = {
        exchangeRate: firebaseState.dbRefExchangeRate,
        dailyRevenue: firebaseState.dbRefDailyRevenue,
        monthlyRevenue: firebaseState.dbRefMonthlyRevenue,
        dailyPickup: firebaseState.dbRefDailyPickup,
        dailyCollected: firebaseState.dbRefDailyCollected,
        history: firebaseState.dbRefHistory,
        deleted: firebaseState.dbRefDeleted
    };
    DB_LISTENER_KEYS.forEach((key) => { if (listenerRefs[key]) dbListenerPendingPaths.add(key); });
    invalidateStaleNotifyViews();
    firebaseState.dbListenerPendingSeen = dbListenerPendingPaths.size;
    firebaseState.dbListenerProgressAt = 0;

    if (firebaseState.dbRefExchangeRate) {
        firebaseState.fb.onValue(firebaseState.dbRefExchangeRate, (snapshot) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            const val = snapshot.val();
            if (val && !isNaN(val)) {
                dataState.exchangeRateObservedVersion++;
                dataState.exchangeRateRiel = parseParcelNumber(val);
                try { (appLocalStore as Storage).setItem('zoew_exchange_rate', dataState.exchangeRateRiel as unknown as string); } catch (e) {}
                noteDbListenerAlive('exchangeRate');
                debouncedRenderAfterHistorySync();
            } else if (val === null || val === undefined) {
                dataState.exchangeRateObservedVersion++;
                dataState.exchangeRateRiel = 4100;
                try { (appLocalStore as Storage).removeItem('zoew_exchange_rate'); } catch (e) {}
                noteDbListenerAlive('exchangeRate');
                debouncedRenderAfterHistorySync();
            } else {
                noteDbListenerAlive('exchangeRate');
            }
        }, (err) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            handleDbListenerError(err, 'exchangeRate');
        });
    }

    attachZtoShopSweepListener(listenerGeneration);
    attachZtoTrashModeListener(listenerGeneration);
    attachZtoSweepLaneListener(listenerGeneration);

    const dailyFrom = beginDailyWindow(listenerGeneration);

    if (firebaseState.dbRefDailyRevenue) {
        keepDailyWindowOff(firebaseState.fb.onValue(dailyWindowTarget(firebaseState.dbRefDailyRevenue, dailyFrom), (snapshot) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            dailyWindow.recent.revenue = snapshot.val() || {};
            applyDailyView('revenue');
            noteDbListenerAlive(DB_LISTENER_KEY_DAILY_REVENUE);
            debouncedRenderAfterHistorySync();
        }, (err) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            handleDbListenerError(err, DB_LISTENER_KEY_DAILY_REVENUE);
        }), dailyFrom);
    }

    if (firebaseState.dbRefMonthlyRevenue) {
        firebaseState.fb.onValue(firebaseState.dbRefMonthlyRevenue, (snapshot) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            dataState.monthlyRevenueData = snapshot.val() || {};
            noteDbListenerAlive(DB_LISTENER_KEY_MONTHLY_REVENUE);
            debouncedRenderAfterHistorySync();
        }, (err) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            handleDbListenerError(err, DB_LISTENER_KEY_MONTHLY_REVENUE);
        });
    }

    if (firebaseState.dbRefDailyPickup) {
        keepDailyWindowOff(firebaseState.fb.onValue(dailyWindowTarget(firebaseState.dbRefDailyPickup, dailyFrom), (snapshot) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            dailyWindow.recent.pickup = snapshot.val() || {};
            applyDailyView('pickup');
            noteDbListenerAlive('dailyPickup');
            debouncedRenderAfterHistorySync();
        }, (err) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            handleDbListenerError(err, 'dailyPickup');
        }), dailyFrom);
    }

    if (firebaseState.dbRefDailyCollected) {
        firebaseState.fb.onValue(firebaseState.dbRefDailyCollected, (snapshot) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            dataState.dailyCollectedData = snapshot.val() || {};
            noteDbListenerAlive(DB_LISTENER_KEY_DAILY_COLLECTED);
            debouncedRenderAfterHistorySync();
        }, (err) => {
            if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
            handleDbListenerError(err, DB_LISTENER_KEY_DAILY_COLLECTED);
        });
    }

    if (firebaseState.dbRefHistory) {
    firebaseState.fb.onValue(firebaseState.dbRefHistory, (snapshot) => {
        if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
        const data = snapshot.val();
        dataState.scanHistory = rawSnapshotToItemList(data, 'history');

        dataState.scanHistory.forEach(item => {
            if(!item.id) item.id = generateUniqueId();
            if (!item.createdAt) {
                item.createdAt = parseTimestampFromId(item.id) || getServerNow();
            }

            if (item.cod === undefined) {
                item.cod = item.price !== undefined ? parseParcelNumber(item.price) || 0 : 0;
            } else {
                item.cod = parseParcelNumber(item.cod) || 0;
            }

            if (item.dod === undefined) {
                item.dod = 0;
            } else {
                item.dod = parseParcelNumber(item.dod) || 0;
            }

            item.price = Math.round((item.cod + item.dod) * 100) / 100;

            if (Array.isArray(item.barcodes) || (item.barcodes && typeof item.barcodes === 'object')) {
                normalizeBarcodesOf(item);
                if (item.barcodes.length) item.count = item.barcodes.length;
            }

            if (item.barcodes && Array.isArray(item.barcodes)) {
                item.barcodes.forEach(b => {
                    if (!b || typeof b !== 'object') return;
                    b.cod = parseParcelNumber(b.cod) || 0;
                    b.dod = parseParcelNumber(b.dod) || 0;
                    if (b.isDeducted === undefined) b.isDeducted = false;
                    if (b.isFromDeletion === undefined) b.isFromDeletion = false;
                });
            }
        });

        noteDbListenerAlive('history');
        debouncedRenderAfterHistorySync();
    }, (err) => {
        if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
        handleDbListenerError(err, DB_LISTENER_KEY_HISTORY);
    });
    }

    if (firebaseState.dbRefDeleted) {
    firebaseState.fb.onValue(firebaseState.dbRefDeleted, (snapshot) => {
        if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
        const data = snapshot.val();
        dataState.deletedItems = rawSnapshotToItemList(data, 'deleted');

        dataState.deletedItems.forEach(item => {
            if(!item.id) item.id = generateUniqueId();
            if (!item.createdAt) {
                item.createdAt = parseTimestampFromId(item.id) || getServerNow();
            }
            normalizeBarcodesOf(item);
        });
        noteDbListenerAlive('deleted');
        runAutomaticDeletedCleanup();
        refreshNotifyRemovedView();
        if (typeof modalIsOpen === 'function' && modalIsOpen('recentlyDeletedModal')) renderRecentlyDeleted();
        debouncedRenderAfterHistorySync();
    }, (err) => {
        if (listenerGeneration !== firebaseState.dbListenerGeneration) return;
        handleDbListenerError(err, DB_LISTENER_KEY_DELETED);
    });
    }

    if (dailyFrom && dailyWindow.wanted) attachDailyArchive(listenerGeneration);
    notifyDailyArchiveWatchers();

    firebaseState.isDatabaseInitialized = true;
    listenersAuthGeneration = firebaseState.authGeneration;
    if (firebaseState.auth?.currentUser?.uid) void resumePickupResetOutcomes().catch(() => undefined);
    return true;
}

export function updateRecentPhonesList() {
    const entries = collectPhoneSuggestions('', RECENT_PHONES_MAX);
    const signature = entries.map(entry => entry.phone).join('\u0001');
    if (dataState.recentPhonesSignature !== null && signature === dataState.recentPhonesSignature) return;
    dataState.recentPhonesSignature = signature;
    dataState.recentPhonesOptions = entries.map((entry) => entry.phone);
    dataState.touch();
}
