import { dataState, firebaseState } from '../core/state';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { sessionVerificationRequired } from '../core/session-verification';
import { shopScopePending } from '../core/shop-scope';
import { barcodeCloseIsRipe, itemHasRestoreMarkers, normalizeBarcodesOf } from './barcode';
import { collectedDayOfStamp, collectedMarkValueOf, collectedRetentionCutoffKey, collectedSettleHeld } from './collected';
import { pickupBarcodeKey } from './pickup';
import { trashClaimHeldByOther } from './trash-claim';
import { claimAndCleanupItem, cleanupInFlight, cleanupPartialTrashId } from './cleanup';
import { getShopZtoTrashMode } from '../features/lookup-config';
import { dbListenerViewIsStale } from '../services/db-listeners';
import { dbOp } from '../services/network';
import { rowOperationActive } from '../services/row-operation-lock';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';

export const PICKUP_CLEANUP_BATCH_MAX = 10;

export const PICKUP_CLEANUP_RETRY_MS = 60 * 1000;

export const pickupCleanupBatch = { inFlight: false, retryAt: new Map<string, number>(), running: null as null | Promise<boolean> };

const DONE_STATUSES = ['applied', 'replayed', 'gone'];

function pickupCollectedReady(barcode, cutoff, collected) {
    const day = collectedDayOfStamp(barcode && barcode.closedAt);
    const key = pickupBarcodeKey(barcode && barcode.code);
    if (!day || !key) return false;
    if (day < cutoff) return true;
    const record = collected && typeof collected === 'object' ? collected[day] : null;
    const leaf = record && typeof record === 'object' ? record[key] : null;
    const expected = collectedMarkValueOf(barcode);
    return !!leaf && typeof leaf === 'object' && !Array.isArray(leaf) && Object.keys(leaf).length === 2
        && leaf.c === expected.c && leaf.d === expected.d;
}

export function pickupCleanupPlan(item, now, mode) {
    if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(item.id)) return null;
    if (rowOperationActive(item) || item.clearClaim || itemHasRestoreMarkers(item)) return null;
    const source = normalizeBarcodesOf(JSON.parse(JSON.stringify(item)));
    const barcodes = Array.isArray(source.barcodes) ? source.barcodes : [];
    const cutoff = collectedRetentionCutoffKey(now);
    const picked = barcodes.filter((barcode) => barcodeCloseIsRipe(barcode, now, mode) && !trashClaimHeldByOther(barcode, null, now)
        && (mode !== 'palm' || pickupCollectedReady(barcode, cutoff, dataState.dailyCollectedData)));
    if (!picked.length || picked.some((barcode) => typeof barcode.code !== 'string' || !barcode.code)) return null;
    const whole = picked.length === barcodes.length;
    return { codes: picked.map((barcode) => barcode.code), trashId: whole ? item.id : cleanupPartialTrashId(item.id, 'close', { ...source, barcodes: picked }) };
}

function newPickupOpId() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return 'pc_' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function serverPickupCleanupAvailable() {
    const sdk: any = firebaseState.fb;
    return !!sdk && sdk.__supabase === true && typeof sdk.cleanupPickupBatch === 'function';
}

export function serverPickupCleanupReady() {
    return serverPickupCleanupAvailable() && !!firebaseState.db && !sessionVerificationRequired() && !shopScopePending()
        && cleanupClockIsTrustworthy() && firebaseState.isDatabaseConnected === true
        && !dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) && !dbListenerViewIsStale(DB_LISTENER_KEY_DELETED);
}

export function runServerPickupCleanup(items): Promise<boolean> {
    const sdk: any = firebaseState.fb;
    const targetDb = firebaseState.db;
    if (pickupCleanupBatch.inFlight || !serverPickupCleanupReady()) return Promise.resolve(false);
    const mode = getShopZtoTrashMode();
    const clock = captureClockOperation();
    const owner = captureTrashGenerationOwner();
    const bounds = getServerClockBounds();
    if (!mode || !owner || !bounds || !clock.current()) return Promise.resolve(false);
    pickupCleanupBatch.retryAt.forEach((at, id) => { if (elapsedSince(at) >= PICKUP_CLEANUP_RETRY_MS) pickupCleanupBatch.retryAt.delete(id); });
    const plans = [];
    for (const item of Array.isArray(items) ? items : []) {
        if (plans.length >= PICKUP_CLEANUP_BATCH_MAX) break;
        if (!item || cleanupInFlight.has(item.id) || collectedSettleHeld(item.id)) continue;
        if (elapsedSince(pickupCleanupBatch.retryAt.get(item.id)) < PICKUP_CLEANUP_RETRY_MS) continue;
        const plan = pickupCleanupPlan(item, bounds.lowerMs, mode);
        if (plan) plans.push({ opId: newPickupOpId(), itemId: item.id, mode, codes: plan.codes, trashId: plan.trashId });
    }
    if (!plans.length) return Promise.resolve(false);
    const current = () => trashGenerationOwnerCurrent(owner) && clock.current() && getShopZtoTrashMode() === mode;
    pickupCleanupBatch.inFlight = true;
    plans.forEach((plan) => cleanupInFlight.add(plan.itemId));
    let call;
    try {
        call = Promise.resolve(sdk.cleanupPickupBatch(targetDb, plans, current));
    } catch (error) {
        call = Promise.reject(error);
    }
    const release = () => {
        plans.forEach((plan) => cleanupInFlight.delete(plan.itemId));
        pickupCleanupBatch.inFlight = false;
    };
    call.then(release, release);
    const running = settleServerPickupCleanup(call, plans, current);
    pickupCleanupBatch.running = running;
    return running;
}

async function settleServerPickupCleanup(call, plans, current) {
    let out = null;
    try {
        out = await dbOp(call, 'Pickup cleanup batch stalled');
    } catch (error) {
        if (current() && window.ZoeErrors && !(error && error.txOutcome === 'not-applied')) ZoeErrors.capture(error, { zone: 'data', context: 'runServerPickupCleanup' });
        return true;
    }
    if (!current()) return true;
    const fallback = plans.filter((plan, index) => out === null || !DONE_STATUSES.includes(out.results[index]?.status));
    fallback.forEach((plan) => {
        if (out !== null) pickupCleanupBatch.retryAt.set(plan.itemId, Date.now());
        claimAndCleanupItem(plan.itemId, 'close');
    });
    plans.forEach((plan) => { if (!fallback.includes(plan)) pickupCleanupBatch.retryAt.delete(plan.itemId); });
    return true;
}
