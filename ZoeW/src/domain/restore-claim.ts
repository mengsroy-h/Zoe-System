import type { ParcelRestoreClaimView } from './parcel';
import type { BackendDatabase, BackendFinalization, BackendSdk } from '../services/backend-types';
import { firebaseState } from '../core/state';
import { getServerClockBounds } from '../core/clock';
import { dbOp } from '../services/network';

export type RestoreClaimTarget = { token: string; targetId: string };
export type ActiveRestoreClaim = RestoreClaimTarget & { interrupted?: boolean; finished?: boolean; finalUnknown?: boolean };

export const RESTORE_CLAIM_LEASE_MS = 2 * 60 * 1000;

export const activeRestoreClaims = new Map<string | undefined, ActiveRestoreClaim>();

export function isActiveRestoreClaim(claim: ParcelRestoreClaimView | null | undefined, futureMs = 0) {
    const bounds = getServerClockBounds();
    if (claim && !bounds) return true;
    const claimedAt = claim && parseFloat(claim.claimedAt);
    return !!(claim && bounds && typeof claim.token === 'string' && claim.token && isFinite(claimedAt as number) && (claimedAt as number) <= bounds.upperMs + futureMs && (bounds.lowerMs - (claimedAt as number)) < RESTORE_CLAIM_LEASE_MS);
}

export async function clearRestoreFinalization(sourceId: string, token: string, isCurrent?: () => boolean) {
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!sourceId || !token) return;
    await dbOp((firebaseState.fb as BackendSdk).runTransaction((firebaseState.fb as BackendSdk).ref<BackendFinalization>(firebaseState.db as BackendDatabase, `zoew_restore_finalizations/${sourceId}`), (currentFinalization) => {
        if (isCurrent && !isCurrent()) return;
        if (currentFinalization === null) return null;
        if (!currentFinalization || currentFinalization.token !== token) return;
        return null;
    }));
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
}
