import { dataState } from '../core/state';
import { rowOperationActive } from './row-operation-lock';
import { dbOp } from './network';
import { txReadServerValue, txRestUrl } from './tx-outcome';
import { getFormattedDate } from '../core/timezone';
import { readRestoreServerNode } from './server-node';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import type { BackendDatabase, BackendSdk, BackendUpdater } from './backend-types';
import { quietFailure } from '../core/quiet';

export const SCAN_ROW_CLAIMS_ROOT = 'zoew_scan_row_claims';
export const SCAN_ROW_CLAIM_WAIT_MS = 3000;
export const SCAN_ROW_CLAIM_POLL_MS = 250;
export const SCAN_ROW_LOOKS_MAX = Math.ceil(SCAN_ROW_CLAIM_WAIT_MS / SCAN_ROW_CLAIM_POLL_MS);
export const SCAN_ROW_CLAIM_KEEP_DAYS = 2;
export const SCAN_ROW_CLAIM_SWEEP_BATCH = 200;

const CLAIM_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HISTORY_ROOT = 'zoew_scan_history_cod_dod';
const TRASH_ROOT = 'zoew_recently_deleted_cod_dod';

export type ScanRowClaim = { key: string; id: string; mine: boolean };

export function scanRowClaimKey(scanDate: unknown, phone: unknown, closed: boolean) {
    if (typeof phone !== 'string' || !phone || phone === 'គ្មានលេខ' || typeof scanDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(scanDate)) return null;
    const key = scanDate + (closed ? '_c_' : '_o_') + encodeURIComponent(phone).replace(/\./g, '%2E');
    return key.length <= 80 ? key : null;
}

export function scanRowClaimsUsable(sdk: Partial<BackendSdk> | null | undefined): sdk is BackendSdk {
    return !!sdk && sdk.__supabase !== true && typeof sdk.runTransaction === 'function' && typeof sdk.ref === 'function';
}

function claimId(value: unknown) {
    return typeof value === 'string' && CLAIM_ID.test(value) ? value : null;
}

async function swapClaim(sdk: BackendSdk, db: BackendDatabase, key: string, from: string | null, to: string | null, current: () => boolean) {
    if (!current()) return { committed: false, value: undefined };
    const update: BackendUpdater = (value) => current() && (value === null || value === undefined || value === from) ? to : undefined;
    update.txOutcomeWitness = (value) => (to === null ? value === null || value === undefined : value === to) ? 'applied' : null;
    const result = await sdk.runTransaction(sdk.ref(db, SCAN_ROW_CLAIMS_ROOT + '/' + key), update, { applyLocally: false });
    const value = result?.snapshot && typeof result.snapshot.val === 'function' ? result.snapshot.val() : undefined;
    return { committed: result?.committed === true, value };
}

export async function takeScanRowClaim(sdk: BackendSdk, db: BackendDatabase, key: string | null, fresh: string, current: () => boolean): Promise<ScanRowClaim | null> {
    if (!key || !claimId(fresh) || !scanRowClaimsUsable(sdk) || !current()) return null;
    try {
        const { committed, value } = await swapClaim(sdk, db, key, null, fresh, current);
        if (committed && value === fresh) return { key, id: fresh, mine: true };
        const held = claimId(value);
        return held ? { key, id: held, mine: held === fresh } : null;
    } catch (error) {
        return null;
    }
}

export async function releaseScanRowClaim(sdk: BackendSdk, db: BackendDatabase, claim: ScanRowClaim | null, current: () => boolean) {
    if (!claim || !claim.mine || !current()) return;
    try { await swapClaim(sdk, db, claim.key, claim.id, null, current); } catch (error) { quietFailure('scan-row-claim', error); }
}

function trashedLocally(id: string) {
    return (dataState.deletedItems || []).some((item: DeletedParcelRow & { sourceId?: unknown } | null) => item && (item.id === id || item.sourceId === id));
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function settledScanRow(sdk: BackendSdk, db: BackendDatabase, id: string, patience: { looks: number }, current: () => boolean): Promise<{ row: ParcelRow | null } | null> {
    try {
        while (patience.looks++ < SCAN_ROW_LOOKS_MAX && current()) {
            const row = await readRestoreServerNode<ParcelRow>(sdk, db, HISTORY_ROOT + '/' + id);
            if (!rowOperationActive(row)) return { row };
            await pause(SCAN_ROW_CLAIM_POLL_MS);
        }
    } catch (error) { quietFailure('scan-row-claim', error); }
    return null;
}

export async function resolveScanRowTarget(sdk: BackendSdk, db: BackendDatabase, claim: ScanRowClaim | null, fresh: string, accepts: (row: ParcelRow) => boolean,
    current: () => boolean, replaceDepth = 0): Promise<{ id: string; claim: ScanRowClaim | null }> {
    if (!claim) return { id: fresh, claim: null };
    if (claim.mine) return { id: claim.id, claim };
    let waits = SCAN_ROW_LOOKS_MAX;
    let stale = false;
    let trashChecked = false;
    try {
        while (!stale) {
            if (!current()) return { id: fresh, claim: null };
            const row = await readRestoreServerNode<ParcelRow>(sdk, db, HISTORY_ROOT + '/' + claim.id);
            const missing = !row || typeof row !== 'object';
            if (!missing) {
                if (!accepts(row)) { stale = true; break; }
                if (!rowOperationActive(row)) return { id: claim.id, claim };
            } else if (trashedLocally(claim.id)) {
                stale = true; break;
            } else if (!trashChecked) {
                trashChecked = true;
                if (await readRestoreServerNode(sdk, db, TRASH_ROOT + '/' + claim.id) !== null) { stale = true; break; }
            }
            if (waits-- <= 0) {
                if (missing) { stale = true; break; }
                return { id: fresh, claim: null };
            }
            await pause(SCAN_ROW_CLAIM_POLL_MS);
        }
        const { committed, value } = await swapClaim(sdk, db, claim.key, claim.id, fresh, current);
        if (committed && value === fresh) return { id: fresh, claim: { key: claim.key, id: fresh, mine: true } };
        const held = claimId(value);
        if (held && held !== claim.id && replaceDepth < 1) {
            return resolveScanRowTarget(sdk, db, { key: claim.key, id: held, mine: false }, fresh, accepts, current, replaceDepth + 1);
        }
    } catch (error) { quietFailure('scan-row-claim', error); }
    return { id: fresh, claim: null };
}

export function scanRowClaimCutoffKey(today: string) {
    const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
    if (!parsed) return null;
    const day = new Date(Date.UTC(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3])) - SCAN_ROW_CLAIM_KEEP_DAYS * 86400000);
    return day.toISOString().slice(0, 10);
}

let sweptBefore: string | null = null;

export async function sweepScanRowClaims(sdk: BackendSdk | null | undefined, db: BackendDatabase, current: () => boolean, today: string = getFormattedDate()) {
    const cutoff = scanRowClaimCutoffKey(today);
    if (!cutoff || !scanRowClaimsUsable(sdk) || typeof sdk.update !== 'function' || !current()) return 0;
    const url = txRestUrl(sdk.ref(db, SCAN_ROW_CLAIMS_ROOT));
    if (!url || sweptBefore === cutoff + '|' + url) return 0;
    const query = new URL(url);
    query.searchParams.set('orderBy', JSON.stringify('$key'));
    query.searchParams.set('endAt', JSON.stringify(cutoff));
    query.searchParams.set('limitToFirst', String(SCAN_ROW_CLAIM_SWEEP_BATCH));
    const value = await txReadServerValue(query.toString(), undefined, current);
    if (!current()) return 0;
    const keys = value && typeof value === 'object' ? Object.keys(value).filter((key) => key < cutoff && /^\d{4}-\d{2}-\d{2}_[oc]_/.test(key)) : [];
    if (keys.length) await dbOp(sdk.update(sdk.ref(db), Object.fromEntries(keys.map((key) => [SCAN_ROW_CLAIMS_ROOT + '/' + key, null]))));
    if (keys.length < SCAN_ROW_CLAIM_SWEEP_BATCH) sweptBefore = cutoff + '|' + url;
    return keys.length;
}
