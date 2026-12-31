import { rowOperationActive } from '../services/row-operation-lock';
import { firebaseState } from '../core/state';
import { canonicalBarcodeRegistryKey } from '../domain/barcode-key';
import { barcodeEntriesOf, cloneRestoreItem, recalcItemMoneyFromBarcodes } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { dbOp } from '../services/network';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';

export type RestoreMerge = (target: ParcelRow, addedCodes: string[], insertMissing?: boolean) => ParcelRow;

export function restoreMergeInto(target: ParcelRow, itemToRestore: ParcelRow, restoredId: string, addedCodes: readonly string[] | null | undefined, insertMissing = true) {
    if (!target.barcodes || !Array.isArray(target.barcodes)) target.barcodes = [];
    const merged = target.barcodes;
    if (itemToRestore.barcodes && Array.isArray(itemToRestore.barcodes)) {
        itemToRestore.barcodes.forEach(restoredBc => {
            const existing = merged.find(b => b && b.code === restoredBc.code);
            if (!existing) {
                if (insertMissing) {
                    merged.push({ ...restoredBc });
                    copyRestoredOrigin(target, itemToRestore, restoredBc && restoredBc.code);
                }
            }
            else if (target.restoreClaimId === restoredId && restoredBc.code !== undefined && addedCodes?.includes(restoredBc.code) && !restoredBc.isClosed) {
                if (restoredBc.restoredAt === undefined) delete existing.restoredAt;
                else existing.restoredAt = restoredBc.restoredAt;
            }
        });
    }
    target.count = target.barcodes.length;
    recalcItemMoneyFromBarcodes(target);
    return target;
}

function originsOf(item: ParcelRow | null | undefined) {
    return item && item.origins && typeof item.origins === 'object' && !Array.isArray(item.origins) ? item.origins : null;
}

function copyRestoredOrigin(target: ParcelRow, source: ParcelRow, code: string | undefined) {
    const key = canonicalBarcodeRegistryKey(code);
    const from = key ? originsOf(source)?.[key] : undefined;
    if (typeof from !== 'string' || !from) return;
    const origins = originsOf(target) || {};
    if (origins[key]) return;
    target.origins = { ...origins, [key]: from };
}

export function isRestoreMergeTarget(target: ParcelRow | null | undefined, itemToRestore: ParcelRow | null | undefined) {
    return !!(target && !target.clearClaim && itemToRestore && (!target.restoreClaimId || target.restoreClaimId === itemToRestore.id) && itemToRestore.phone !== "គ្មានលេខ" && target.phone === itemToRestore.phone && Array.isArray(target.barcodes) && Array.isArray(itemToRestore.barcodes) && target.scanDate === itemToRestore.scanDate && !target.isClosed);
}

export async function findRestoreTargetId(itemToRestore: DeletedParcelRow) {
    if (!itemToRestore || !itemToRestore.id || !firebaseState.dbRefHistory || !firebaseState.fb) return itemToRestore && itemToRestore.id;
    const historySnap = await dbOp(firebaseState.fb.get(firebaseState.dbRefHistory));
    const history = historySnap && historySnap.val();
    if (!history || typeof history !== 'object') return itemToRestore.id;
    const existingClaim = itemToRestore.restoreClaim;
    const preparedTarget = existingClaim?.targetId ? history[existingClaim.targetId] : null;
    if (existingClaim && preparedTarget && preparedTarget.restoreClaimId === itemToRestore.id && preparedTarget.restoreClaimToken === existingClaim.token) {
        if (rowOperationActive(preparedTarget)) throw new Error('ROW_OPERATION_BUSY');
        return existingClaim.targetId;
    }
    const matchingId = Object.keys(history).find((id) => {
        const candidate = cloneRestoreItem(history[id]);
        const matches = candidate && isRestoreMergeTarget(candidate, itemToRestore);
        if (matches && rowOperationActive(candidate)) throw new Error('ROW_OPERATION_BUSY');
        return matches;
    });
    return matchingId || itemToRestore.id;
}

export function restoreRowWithout(item: ParcelRow, drop: (barcode: ParcelBarcode) => unknown): ParcelRow | null {
    const next: ParcelRow & { barcodes?: ParcelBarcode[] | undefined } = cloneRestoreItem(item);
    next.barcodes = (Array.isArray(next.barcodes) ? next.barcodes : []).filter(b => b && !drop(b));
    delete next.restoreClaimId;
    delete next.restoreClaimToken;
    delete next.restoreAddedCodes;
    const [first] = next.barcodes;
    if (!first) return null;
    next.count = next.barcodes.length;
    recalcItemMoneyFromBarcodes(next);
    if (first.code === undefined) delete next.barcode;
    else next.barcode = first.code;
    const closedStamps = next.barcodes.map(b => b.closedAt).filter((stamp): stamp is number => typeof stamp === 'number' && isFinite(stamp));
    next.isClosed = next.barcodes.every(b => !!b.isClosed);
    if (!next.isClosed) delete next.closedAt;
    else if (closedStamps.length) next.closedAt = Math.max(...closedStamps);
    return next;
}

export function closedPickupKeysOf(item: DeletedParcelRow) {
    return barcodeEntriesOf(item.barcodes)
        .filter(({ barcode }) => barcode?.isClosed).map(({ barcode }) => pickupBarcodeKey(barcode.code)).filter(Boolean);
}
