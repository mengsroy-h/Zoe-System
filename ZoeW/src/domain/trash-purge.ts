import { firebaseState, dataState } from '../core/state';
import type { CleanupTrash, CleanupCurrent } from './cleanup-types';
import type { DeletedParcelRow } from './parcel';
import { elapsedSince } from '../core/elapsed';
import { cleanupJournalLive, readCleanupJournal } from './cleanup-journal';
import { readRestoreServerNode } from '../services/server-node';
import type { BackendSdk, BackendDatabase } from '../services/backend-types';
import { getServerClockBounds, captureClockOperation, cleanupClockIsTrustworthy } from '../core/clock';
import { trashRetentionMs } from './trash-reason';
import { itemHasRestoreMarkers, barcodeEntriesOf, recalcItemMoneyFromBarcodes } from './barcode';
import { rowOperationActive } from '../services/row-operation-lock';
import { CLEANUP_KEY_SWEEP_BATCH, LONE_DEDUCTION_GRACE_MS, cleanupDeductionOwed, deductCleanupLedgerKeyed, settleCleanupDeduction } from './cleanup-ledger';
import { releaseStaleRestoreClaimForPurge, tellMoneyOutcome } from '../core/app-calls';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { sessionVerificationRequired } from '../core/session-verification';
import { isActiveRestoreClaim, activeRestoreClaims } from './restore-claim';
import { DB_OP_TIMEOUT_MS, withTimeout } from '../services/network';
import { purgeTrashWithRegistry } from '../services/registry-purge';
import { cleanupScanDateOf } from './cleanup-row';
import { quietFailure } from '../core/quiet';
import { settlePickupBeforeMove } from './pickup-heal';

type PurgeOwner = { db: typeof firebaseState.db; sdk: typeof firebaseState.fb; generation?: number; uid: string | undefined; scope: string };

type PurgeCandidate = { id: string; source: CleanupTrash; staleClaim?: boolean };

let deletedCleanupOwner: PurgeOwner | null = null;

let deletedCleanupCursor: { owner: PurgeOwner; id: string | null } | null = null;

export const PURGE_DEDUCTION_RETRY_MS = 10 * 60 * 1000;

export const PURGE_DEDUCTION_RETRY_MAX_MS = 6 * 60 * 60 * 1000;

export const purgeDeductionWaits = new Map<string, { owner: PurgeOwner; at: number; gap: number; reported: boolean }>();

const TRASH_PURGE_ROW_MAX_MS = 90000;

const PURGE_HOLD_NOTICE_MS = 30000;

const purgeHolds = new Map<string, { owner: PurgeOwner; since: number; at: number; gap: number }>();

function purgeDeductionWaitKey(item: Pick<DeletedParcelRow, 'id' | 'deletedAt'>) {
    return item.id + '|' + item.deletedAt;
}

function samePurgeOwner(left: PurgeOwner | null | undefined, right: PurgeOwner | null | undefined) {
    return !!left && !!right && left.db === right.db && left.sdk === right.sdk && left.generation === right.generation && left.uid === right.uid && left.scope === right.scope;
}

function notePurgeDeductionWait(owner: PurgeOwner, item: DeletedParcelRow, state: string) {
    const key = purgeDeductionWaitKey(item);
    const prior = purgeDeductionWaits.get(key);
    const same = !!prior && samePurgeOwner(prior.owner, owner);
    const gap = same ? Math.min(prior.gap * 2, PURGE_DEDUCTION_RETRY_MAX_MS) : PURGE_DEDUCTION_RETRY_MS;
    const wait = { owner, at: Date.now(), gap, reported: same && prior.reported };
    purgeDeductionWaits.set(key, wait);
    if (wait.reported) return;
    wait.reported = true;
    if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Trash purge waits for its deduction'), { zone: 'money', context: 'settlePurgeDeduction', itemId: item.id, state: String(state) });
}

export async function settlePurgeDeduction(candidate: PurgeCandidate | null | undefined, owner: PurgeOwner, current: CleanupCurrent, restMs?: number): Promise<string | null> {
    const id = candidate && candidate.id;
    const local = candidate && candidate.source;
    if (!local || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !current()) return null;
    if (local.trashReason !== 'returned' && local.trashReason !== 'remove') return null;
    const wait = purgeDeductionWaits.get(purgeDeductionWaitKey(local));
    if (wait && samePurgeOwner(wait.owner, owner) && elapsedSince(wait.at) < wait.gap) return null;
    let journaled = true;
    try { journaled = cleanupJournalLive.has(id) || readCleanupJournal().some(entry => entry.trashItem.id === id); } catch (journalError) { quietFailure('trash-purge', journalError); }
    if (journaled) return null;
    let item;
    try { item = await readRestoreServerNode(owner.sdk as BackendSdk, owner.db as BackendDatabase, `zoew_recently_deleted_cod_dod/${id}`); } catch (readError) { return null; }
    if (!current() || !item || typeof item !== 'object' || item.deletedAt !== local.deletedAt || item.trashReason !== local.trashReason
        || !Number.isSafeInteger(item.deletedAt) || item.deletedAt <= 0 || !((getServerClockBounds()?.lowerMs ?? NaN) - item.deletedAt > (restMs ?? trashRetentionMs(item)))
        || item.restoreClaim || itemHasRestoreMarkers(item) || item.clearClaim || rowOperationActive(item)) return null;
    const owedBarcodes = barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode).filter(barcode => barcode && barcode.isDeducted !== true);
    if (!owedBarcodes.length) return null;
    const owed: Pick<DeletedParcelRow, 'barcodes' | 'cod' | 'dod' | 'price' | 'count'> = { barcodes: owedBarcodes, count: owedBarcodes.length };
    recalcItemMoneyFromBarcodes(owed);
    const rev = { scanDate: cleanupScanDateOf(item), cod: owed.cod, dod: owed.dod, count: owed.count };
    if (typeof rev.scanDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rev.scanDate)) { notePurgeDeductionWait(owner, item, 'day'); return null; }
    const state = await deductCleanupLedgerKeyed({ ...item, id }, rev, null);
    if (!current()) return null;
    if (state !== 'deducted') { notePurgeDeductionWait(owner, item, state); return null; }
    return rev.scanDate;
}

export function notePurgeDeductionHeld(owner: PurgeOwner, item: DeletedParcelRow) {
    notePurgeDeductionWait(owner, item, 'held');
}

function holdTrashPurge(owner: PurgeOwner, item: DeletedParcelRow) {
    const key = purgeDeductionWaitKey(item);
    const known = purgeHolds.get(key);
    const hold = known || { owner, since: Date.now(), at: 0, gap: 0 };
    if (!known) purgeHolds.set(key, hold);
    if (elapsedSince(hold.since) < PURGE_HOLD_NOTICE_MS) return;
    const told = [...purgeHolds.values()].some(other => other.gap);
    hold.at = Date.now();
    hold.gap = Math.min(hold.gap * 2 || PURGE_DEDUCTION_RETRY_MS, PURGE_DEDUCTION_RETRY_MAX_MS);
    if (!told) tellMoneyOutcome({ kind: 'purge-waiting' });
}

function deletedCleanupCurrent(owner: PurgeOwner | null | undefined) {
    return !!owner && owner.db === firebaseState.db && owner.sdk === firebaseState.fb && owner.generation === firebaseState.authGeneration
        && owner.uid === firebaseState.auth?.currentUser?.uid && owner.scope === liveShopScope();
}

let loneDeductionsRunning = false;

export async function settleLoneDeductions() {
    if (loneDeductionsRunning || !firebaseState.db || !firebaseState.fb || shopScopePending() || sessionVerificationRequired()) return;
    const owed = cleanupDeductionOwed().slice(0, CLEANUP_KEY_SWEEP_BATCH);
    if (!owed.length) return;
    const owner = { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration, uid: firebaseState.auth?.currentUser?.uid, scope: liveShopScope() };
    const current = () => deletedCleanupCurrent(owner) && cleanupClockIsTrustworthy() && !sessionVerificationRequired();
    loneDeductionsRunning = true;
    try {
        for (const item of owed) {
            const source: CleanupTrash = JSON.parse(JSON.stringify(item));
            await withTimeout(settlePurgeDeduction({ id: item.id, source }, owner, current, LONE_DEDUCTION_GRACE_MS)
                .then((day) => (day && current() ? settleCleanupDeduction(source) : false)), TRASH_PURGE_ROW_MAX_MS, 'Trash deduction stalled');
        }
    } catch (error) { quietFailure('trash-purge', error); }
    finally { loneDeductionsRunning = false; }
}

export async function runAutomaticDeletedCleanup() {
    if (sessionVerificationRequired()) return;
    const clock = captureClockOperation();
    if (deletedCleanupOwner && !deletedCleanupCurrent(deletedCleanupOwner)) { deletedCleanupOwner = null; dataState.deletedCleanupInFlight = false; }
    if (dataState.deletedCleanupInFlight) return;
    if (!cleanupClockIsTrustworthy()) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const currentTime = bounds.lowerMs;
    if (!Number.isFinite(currentTime)) return;
    const candidates: PurgeCandidate[] = [];

    dataState.deletedItems.forEach(item => {
        if (!item || !item.id) return;
        const deletedTime = item.deletedAt || currentTime;
        if (currentTime - deletedTime <= trashRetentionMs(item)) return;
        let staleClaim = false;
        if (item.restoreClaim) {
            if (item.restoreBlocked === true || isActiveRestoreClaim(item.restoreClaim)) return;
            if (activeRestoreClaims.has(item.id)) return;
            staleClaim = true;
        }
        candidates.push({ id: item.id, source: JSON.parse(JSON.stringify(item)), staleClaim });
    });

    if (!candidates.length) return;

    const owner = { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration,
        uid: firebaseState.auth?.currentUser?.uid, scope: liveShopScope() };
    const keys = new Set(candidates.map(candidate => purgeDeductionWaitKey(candidate.source)));
    [...purgeHolds].forEach(([key, hold]) => { if (!keys.has(key) || !samePurgeOwner(hold.owner, owner)) purgeHolds.delete(key); });
    const due = candidates.filter(candidate => {
        const hold = purgeHolds.get(purgeDeductionWaitKey(candidate.source));
        return !hold || elapsedSince(hold.at) >= hold.gap;
    });
    if (!due.length) return;

    dataState.deletedCleanupInFlight = true;
    deletedCleanupOwner = owner;
    const current = () => deletedCleanupOwner === owner && deletedCleanupCurrent(owner)
        && clock.current() && cleanupClockIsTrustworthy() && getServerClockBounds() !== null;
    if (!deletedCleanupCursor || !deletedCleanupCurrent(deletedCleanupCursor.owner)) deletedCleanupCursor = { owner, id: null };
    const cursor = deletedCleanupCursor;
    const last = due.findIndex(candidate => candidate.id === cursor.id);
    if (last >= 0) due.push(...due.splice(0, last + 1));
    const startedAt = performance.now();
    try {
        for (const candidate of due) {
            if (!current() || sessionVerificationRequired() || performance.now() - startedAt >= DB_OP_TIMEOUT_MS) return;
            cursor.id = candidate.id;
            const candidateCurrent = () => current() && (getServerClockBounds()?.lowerMs ?? NaN) - Number(candidate.source.deletedAt) > trashRetentionMs(candidate.source);
            if (!candidateCurrent()) continue;
            let done: boolean | null = false;
            try {
                done = await withTimeout(Promise.resolve().then(async () => {
                    if (candidate.staleClaim && !await releaseStaleRestoreClaimForPurge(candidate.id, candidateCurrent)) return false;
                    if (!await settlePickupBeforeMove(candidate.source, candidateCurrent)) return false;
                    if (!current() || sessionVerificationRequired()) return null;
                    const purged = await purgeTrashWithRegistry(candidate.source, candidateCurrent);
                    if (purged !== null || !current() || !await settlePurgeDeduction(candidate, owner, candidateCurrent) || !current()) return purged;
                    const settled = await purgeTrashWithRegistry(candidate.source, candidateCurrent);
                    if (settled === null && current()) notePurgeDeductionHeld(owner, candidate.source);
                    else if (settled) purgeDeductionWaits.delete(purgeDeductionWaitKey(candidate.source));
                    return settled;
                }), TRASH_PURGE_ROW_MAX_MS, 'Trash purge stalled');
            } catch (error) { quietFailure('trash-purge', error); }
            if (!current()) return;
            if (done === false) holdTrashPurge(owner, candidate.source);
            if (!done) continue;
            const captured = JSON.stringify(candidate.source);
            dataState.deletedItems = dataState.deletedItems.filter(item => item.id !== candidate.id || JSON.stringify(item) !== captured);
        }
    } finally {
        if (deletedCleanupOwner === owner) { deletedCleanupOwner = null; dataState.deletedCleanupInFlight = false; }
    }
}
