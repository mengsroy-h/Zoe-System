import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { TRASH_GENERATION_MAX } from './trash-generation';
import { rowOperationActive } from '../services/row-operation-lock';
import { firebaseState } from '../core/state';
import { captureClockOperation, getServerClockBounds } from '../core/clock';
import { dbOp, dbOpStalled } from '../services/network';
import type { ParcelRow } from './parcel';

export const CLEAR_HISTORY_CLAIM_LEASE_MS = 2 * 60 * 1000;

export const activeClearHistoryClaims = new Map();

type ClearClaim = { token: string; claimedAt: number; deletedAt: number; trashGeneration: number };
type ClearClaimView = Partial<ClearClaim> | null | undefined;

export function clearHistoryClaimValid(claim: ClearClaimView): claim is ClearClaim {
    return !!claim && typeof claim === 'object' && !Array.isArray(claim) && Object.keys(claim).length === 4
        && typeof claim.token === 'string' && claim.token.length > 0 && claim.token.length <= 2048
        && (['claimedAt', 'deletedAt', 'trashGeneration'] as const).every(key => Number.isSafeInteger(claim[key]) && claim[key] > 0 && claim[key] <= TRASH_GENERATION_MAX);
}

export function isActiveClearHistoryClaim(claim: ClearClaimView) {
    const claimedAt = claim && parseFloat(claim.claimedAt);
    const bounds = getServerClockBounds();
    if (claim && !bounds) return true;
    return !!(claim && bounds && typeof claim.token === 'string' && claim.token && isFinite(claimedAt as number) && (claimedAt as number) <= bounds.upperMs && (bounds.lowerMs - (claimedAt as number)) < CLEAR_HISTORY_CLAIM_LEASE_MS);
}

export const staleClearClaimSweeps = new Set();

export function releaseStaleClearHistoryClaim(item: ParcelRow | null | undefined) {
    if (!firebaseState.db || !firebaseState.fb || !item || !item.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) return;
    const owner = captureTrashGenerationOwner();
    const clock = captureClockOperation();
    if (!owner || !clock.current()) return;
    if (!clearHistoryClaimValid(item.clearClaim) || isActiveClearHistoryClaim(item.clearClaim)) return;
    if (activeClearHistoryClaims.has(item.id)) return;
    if (staleClearClaimSweeps.has(item.id)) return;
    staleClearClaimSweeps.add(item.id);
    const release = () => { staleClearClaimSweeps.delete((item as ParcelRow).id); };
    dbOp(owner.sdk.runTransaction(owner.sdk.ref<ParcelRow>(owner.db, `zoew_scan_history_cod_dod/${item.id}`), (currentItem) => {
        if (!trashGenerationOwnerCurrent(owner) || !clock.current() || activeClearHistoryClaims.has(item.id)) return;
        if (rowOperationActive(currentItem)) return;
        if (!currentItem || !clearHistoryClaimValid(currentItem.clearClaim)) return;
        if (isActiveClearHistoryClaim(currentItem.clearClaim)) return;
        delete currentItem.clearClaim;
        return currentItem;
    })).then(release, (error) => {
        release();
        if (dbOpStalled(error)) return;
        console.error('Failed to release stale clear-history claim for', item.id, error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: 'releaseStaleClearHistoryClaim', itemId: item.id });
    });
}
