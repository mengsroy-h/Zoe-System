import { dbListenerPendingPaths, dbListenerFailedPaths, VIEW_NOT_MEASURABLE_NOTICE, VIEW_UNKNOWN_VALUE } from '../core/text';
import { firebaseState } from '../core/state';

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

export const DB_LIVENESS_PROBE_PATH = 'zoew_barcode_registry/__zoew_liveness__';

export const DB_LIVENESS_PROBE_TIMEOUT_MS = 10000;
