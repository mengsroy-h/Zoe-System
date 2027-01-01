import type { ParcelRow } from './parcel';
import { firebaseState, dataState } from '../core/state';
import { rowOperationActive } from '../services/row-operation-lock';
import { DB_LISTENER_KEY_DELETED } from '../core/text';
import { activeRestoreClaims } from './restore-claim';
import { dbOp } from '../services/network';
import { itemHasRestoreMarkers } from './barcode';
import { dbListenerViewIsStale } from '../services/listener-health';
import { readRestoreServerNode } from '../services/server-node';
import { cleanupReadFailureTransient } from './cleanup-row';

export const staleRestoreMarkerSweeps = new Set<string | undefined>();

export function clearStaleRestoreMarkers(item: ParcelRow | null | undefined) {
    const markerDb = firebaseState.db, markerApi = firebaseState.fb, markerGeneration = firebaseState.authGeneration;
    const markerCurrent = () => firebaseState.db === markerDb && firebaseState.authGeneration === markerGeneration;
    if (!markerDb || !markerApi || !item || !item.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) return;
    if (rowOperationActive(item)) return;
    if (staleRestoreMarkerSweeps.has(item.id)) return;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return;
    const sourceId = item.restoreClaimId;
    const sourceToken = item.restoreClaimToken;
    if (typeof sourceId === 'string' && activeRestoreClaims.has(sourceId)) return;
    const source = (typeof sourceId === 'string')
        ? dataState.deletedItems.find((entry) => entry && entry.id === sourceId)
        : null;
    if (source && source.restoreClaim) return;
    staleRestoreMarkerSweeps.add(item.id);
    const release = () => { staleRestoreMarkerSweeps.delete(item.id); };
    const sourceRead = Promise.resolve().then(() => markerCurrent() && typeof sourceId === 'string' && /^[a-zA-Z0-9_-]+$/.test(sourceId)
        ? readRestoreServerNode(markerApi, markerDb, `zoew_recently_deleted_cod_dod/${sourceId}`)
        : null);
    sourceRead.then((currentSource) => {
        if (!markerCurrent()) return;
        if (currentSource && currentSource.restoreClaim) return;
        return dbOp(markerApi.runTransaction(markerApi.ref<ParcelRow>(markerDb, `zoew_scan_history_cod_dod/${item.id}`), (currentItem) => {
            if (!markerCurrent() || rowOperationActive(currentItem)) return;
            if (!currentItem) return currentItem;
            if (!itemHasRestoreMarkers(currentItem)) return;
            if (currentItem.restoreClaimId !== sourceId || currentItem.restoreClaimToken !== sourceToken) return;
            delete currentItem.restoreClaimId;
            delete currentItem.restoreClaimToken;
            delete currentItem.restoreAddedCodes;
            return currentItem;
        }));
    }).then(release, (error) => {
        release();
        if (!markerCurrent() || cleanupReadFailureTransient(error)) return;
        console.error('Failed to clear stale restore markers for', item.id, error);
        if (window.ZoeErrors) window.ZoeErrors.capture(error, { zone: 'data', context: 'clearStaleRestoreMarkers', itemId: item.id });
    });
}

export function dropStaleRestoreMarkers(currentItem: ParcelRow | null | undefined) {
    if (!itemHasRestoreMarkers(currentItem)) return false;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return false;
    clearStaleRestoreMarkers(currentItem);
    return false;
}
