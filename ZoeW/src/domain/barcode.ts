import { priceOperationMarkerValid } from '../services/row-operation-lock';
import { DB_LISTENER_KEY_DELETED } from '../core/text';
import { clearStaleRestoreMarkers } from './cleanup';
import { ABANDON_AGE_MS, TWO_HOURS_MS } from './time-limits';
import { dbListenerViewIsStale } from '../services/db-listeners';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from './parcel';

export type BarcodeEntry = { barcode: ParcelBarcode; index: number };
type MaybeBarcode = ParcelBarcode | null | undefined;
type BarcodeHolder = { barcodes?: unknown } | null | undefined;
type CloseView = { isClosed?: unknown; closedAt?: unknown; ztoSignedAt?: unknown } | null | undefined;
type ReceiptView = { createdAt?: unknown; time?: unknown; restoredAt?: unknown };
type RestoreCopy<T> = T extends null | undefined ? null : T;
type TrashPolicyStamp = Pick<DeletedParcelRow, 'trashMode' | 'restoreBlocked'>;
type TrashPolicyView = { barcodes?: unknown; trashReason?: string } & TrashPolicyStamp | null | undefined;

export function parseTimestampFromId(idStr: string | null | undefined) {
    if (!idStr) return null;
    let parts = idStr.split('_');
    if (parts.length >= 2 && !isNaN(Number(parts[1]))) {
        return Number(parts[1]);
    }
    return null;
}

export function generateUniqueId() {
    return 'id_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

export function barcodeSignIdentity(item: ReceiptView & { scanDate?: unknown } | null | undefined, barcode: ReceiptView | null | undefined) {
    return JSON.stringify([item?.scanDate ?? null, barcode?.createdAt ?? item?.createdAt ?? null,
        barcode?.time ?? item?.time ?? null, barcode?.restoredAt ?? item?.restoredAt ?? null]);
}

export function barcodeEntriesOf(value: unknown): BarcodeEntry[] {
    if (Array.isArray(value)) {
        const out: BarcodeEntry[] = [];
        value.forEach((b, i) => { if (b !== null && b !== undefined) out.push({ barcode: b, index: i }); });
        return out;
    }
    if (value && typeof value === 'object') {
        return Object.keys(value)
            .filter((k) => /^\d+$/.test(k))
            .sort((a, b) => Number(a) - Number(b))
            .map((k) => ({ barcode: (value as Record<string, ParcelBarcode>)[k], index: Number(k) }))
            .filter((e) => e.barcode !== null && e.barcode !== undefined);
    }
    return [];
}

export function rowCodes(row: BarcodeHolder): string[] {
    return barcodeEntriesOf(row?.barcodes).map(({ barcode }) => String(barcode.code));
}

export function normalizeBarcodesOf<T extends BarcodeHolder>(item: T): T {
    if (!item || typeof item !== 'object') return item;
    if (item.barcodes === null || item.barcodes === undefined) return item;
    const list = barcodeEntriesOf(item.barcodes)
        .filter((e) => e.barcode && typeof e.barcode === 'object')
        .map((e) => ({ ...e.barcode }));
    if (!list.length && !Array.isArray(item.barcodes)) {
        delete item.barcodes;
        return item;
    }
    item.barcodes = list;
    return item;
}

export function ensureBarcodeArrayForItem(item: BarcodeHolder): ParcelBarcode[] {
    if (!item || typeof item !== 'object') return [];
    normalizeBarcodesOf(item);
    return Array.isArray(item.barcodes) ? item.barcodes : [];
}

export function stripTrashClaim<T extends MaybeBarcode>(barcode: T): T {
    if (!barcode || typeof barcode !== 'object') return barcode;
    delete barcode.trashClaim;
    delete barcode.trashClaimAt;
    return barcode;
}

export function stripHistoryOnlyMarkers<T extends DeletedParcelRow | null | undefined>(item: T): T {
    if (!item || typeof item !== 'object') return item;
    barcodeEntriesOf(item.barcodes).forEach(({ barcode }) => stripTrashClaim(barcode));
    delete item.clearClaim;
    delete item.restoreClaim;
    delete item.restoreClaimId;
    delete item.restoreClaimToken;
    delete item.restoreAddedCodes;
    if (item.pricePending != null && priceOperationMarkerValid(item.pricePending) && item.pricePending.phase === 'settled') delete item.pricePending;
    return item;
}

export function itemHasRestoreMarkers(item: Pick<ParcelRow, 'restoreClaimId' | 'restoreClaimToken'> | null | undefined) {
    return !!(item && (item.restoreClaimId !== undefined || item.restoreClaimToken !== undefined));
}

export function cloneRestoreItem<T extends Pick<ParcelRow, 'barcodes'> | null | undefined>(item: T): RestoreCopy<T> {
    if (!item || typeof item !== 'object') return null as RestoreCopy<T>;
    const cloned = { ...item, barcodes: Array.isArray(item.barcodes) ? item.barcodes.map(b => b && typeof b === 'object' ? { ...b } : b) : item.barcodes };
    normalizeBarcodesOf(cloned);
    return cloned as RestoreCopy<T>;
}

export function restoreAddedCodesOf(item: Pick<ParcelRow, 'restoreAddedCodes'> | null | undefined): string[] | null {
    if (!item || typeof item.restoreAddedCodes !== 'string') return null;
    try {
        const codes = JSON.parse(item.restoreAddedCodes);
        return Array.isArray(codes) && codes.every(code => typeof code === 'string' && code.length > 0)
            && new Set(codes).size === codes.length ? codes : null;
    } catch (e) { return null; }
}

export function restorePendingCode(item: Pick<ParcelRow, 'restoreClaimId' | 'restoreClaimToken' | 'restoreAddedCodes'> | null | undefined, code: string | undefined) {
    if (!item || !itemHasRestoreMarkers(item)) return false;
    const added: Array<string | undefined> | null = typeof item.restoreClaimToken === 'string' ? restoreAddedCodesOf(item) : null;
    return !added || added.includes(code);
}

export function dropStaleRestoreMarkers(currentItem: ParcelRow | null | undefined) {
    if (!itemHasRestoreMarkers(currentItem)) return false;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return false;
    clearStaleRestoreMarkers(currentItem);
    return false;
}

export function recalcItemMoneyFromBarcodes(target: Pick<ParcelRow, 'cod' | 'dod' | 'price' | 'barcodes'>) {
    if (!target.barcodes) throw new TypeError('ROW_BARCODES_MISSING');
    target.cod = Math.round(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.cod) || 0), 0) * 100) / 100;
    target.dod = Math.round(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.dod) || 0), 0) * 100) / 100;
    target.price = Math.round((target.cod + target.dod) * 100) / 100;
}

export function applyBarcodeCloseState<T extends MaybeBarcode>(barcode: T, closed: unknown, at?: number): T {
    if (!barcode || typeof barcode !== 'object') return barcode;
    barcode.isClosed = !!closed;
    if (closed) barcode.closedAt = at;
    else {
        delete barcode.closedAt;
        delete barcode.closedBy;
    }
    return barcode;
}

export function stampBarcodeCloser<T extends MaybeBarcode>(barcode: T, wasClosed: unknown, by: unknown): T {
    if (!barcode || typeof barcode !== 'object') return barcode;
    if (barcode.isClosed !== true) { delete barcode.closedBy; return barcode; }
    if (wasClosed === true) return barcode;
    if (typeof by === 'string' && /^[0-9a-f]{8}$/.test(by)) barcode.closedBy = by;
    else delete barcode.closedBy;
    return barcode;
}

export function claimBarcodeCloser<T extends MaybeBarcode>(barcode: T, by: unknown): T {
    if (!barcode || typeof barcode !== 'object' || barcode.isClosed !== true) return barcode;
    if (typeof barcode.closedBy === 'string' && /^[0-9a-f]{8}$/.test(barcode.closedBy)) return barcode;
    if (typeof by === 'string' && /^[0-9a-f]{8}$/.test(by)) barcode.closedBy = by;
    return barcode;
}

export function latestBarcodeCloseStamp(item: BarcodeHolder, at: number) {
    return barcodeEntriesOf(item?.barcodes).reduce((latest, { barcode }) =>
        barcode?.isClosed === true && Number.isSafeInteger(barcode.closedAt) && (barcode.closedAt as number) > latest ? barcode.closedAt as number : latest, at);
}

export function settleRemovedRow<T extends DeletedParcelRow>(row: T): T {
    const barcode = Array.isArray(row.barcodes) ? row.barcodes[0] : undefined;
    if (!barcode) return row;
    row.locker = barcode.locker || 'N/A';
    row.time = barcode.time || row.time;
    row.isClosed = barcode.isClosed || false;
    if (row.isClosed) row.closedAt = latestBarcodeCloseStamp(row, 0) || row.closedAt || row.deletedAt;
    else delete row.closedAt;
    return row;
}

export function settleRowCloseState<T extends ParcelRow>(item: T, nowFn: () => number): T {
    const entries = barcodeEntriesOf(item.barcodes);
    item.isClosed = entries.length > 0 && entries.every(({ barcode }) => !!barcode.isClosed);
    if (item.isClosed) {
        item.closedAt = latestBarcodeCloseStamp(item, 0) || item.closedAt || nowFn();
    } else {
        delete item.closedAt;
    }
    return item;
}

export function barcodeCloseIsRipe(barcode: CloseView, now: unknown, mode: string = 'local') {
    if (typeof now !== 'number' || !isFinite(now)) return false;
    if (mode === 'palm') {
        if (!barcode?.isClosed || !barcodeZtoSigned(barcode) || (barcode.ztoSignedAt as number) > now) return false;
        return now - (barcode.ztoSignedAt as number) >= TWO_HOURS_MS;
    }
    if (mode === 'cookie') {
        return !!(barcode?.isClosed && typeof barcode.closedAt === 'number' && isFinite(barcode.closedAt)
            && barcode.closedAt > 0 && now - barcode.closedAt >= TWO_HOURS_MS);
    }
    return !!(barcode && barcode.isClosed && typeof barcode.closedAt === 'number' && isFinite(barcode.closedAt) && barcode.closedAt > 0 && (now - barcode.closedAt) > TWO_HOURS_MS);
}

export function barcodeAbandonBasis(barcode: MaybeBarcode, parentCreatedAt: number) {
    const restoredAt = barcode && typeof barcode.restoredAt === 'number' && isFinite(barcode.restoredAt) && barcode.restoredAt >= 0 ? barcode.restoredAt : 0;
    return Math.max(parentCreatedAt, restoredAt);
}

export function barcodeAbandonIsRipe(barcode: MaybeBarcode, parentCreatedAt: number, now: number, holdMs = ABANDON_AGE_MS) {
    if (!barcode || barcode.isClosed) return false;
    return now - barcodeAbandonBasis(barcode, parentCreatedAt) > holdMs;
}

export function barcodeReturnBasis(barcode: MaybeBarcode, parentCreatedAt: unknown) {
    return Math.max(Number(barcode && barcode.createdAt) || Number(parentCreatedAt) || 0, Number(barcode && barcode.restoredAt) || 0);
}

export function barcodeReturnCounts(barcode: MaybeBarcode, parentCreatedAt: unknown, returnedAt: unknown) {
    return !!barcode && !barcode.isClosed && typeof returnedAt === 'number' && returnedAt > 0 && returnedAt >= barcodeReturnBasis(barcode, parentCreatedAt);
}

export function barcodeSignBasis(barcode: MaybeBarcode, item: Pick<ParcelRow, 'restoredAt'> | null | undefined) {
    return Math.max(Number(barcode && barcode.restoredAt) || 0, Number(item && item.restoredAt) || 0);
}

export function barcodeZtoSigned(barcode: { ztoSignedAt?: unknown } | null | undefined) {
    return !!barcode && typeof barcode.ztoSignedAt === 'number' && Number.isFinite(barcode.ztoSignedAt) && barcode.ztoSignedAt > 0;
}

export function barcodeZtoReturned(barcode: MaybeBarcode) {
    return !!barcode && typeof barcode.ztoReturnedAt === 'number' && barcode.ztoReturnedAt > 0;
}

export function barcodeZtoMisplaced(barcode: MaybeBarcode) {
    return !!barcode && typeof barcode.ztoMisplacedAt === 'number' && barcode.ztoMisplacedAt > 0;
}

export function barcodeZtoSentOut(barcode: MaybeBarcode) {
    return !!barcode && typeof barcode.ztoSentOutAt === 'number' && barcode.ztoSentOutAt > 0;
}

export function trashZtoFinalBlock(item: TrashPolicyView) {
    if (item?.trashMode === 'palm' && item?.trashReason === 'pickup') return 'palm';
    const barcodes = barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode).filter(Boolean);
    if (barcodes.some(barcodeZtoSigned)) return 'signed';
    if (item?.trashReason === 'returned' && barcodes.some((b) => barcodeZtoReturned(b)
        && (b.ztoReturnedAt as number) > Math.max(barcodeZtoMisplaced(b) ? Number(b.ztoMisplacedAt) : 0, barcodeZtoSentOut(b) ? Number(b.ztoSentOutAt) : 0))) return 'returned';
    return item?.restoreBlocked === true ? 'signed' : '';
}

export function trashEntryIsFinal(mode: string, items: TrashPolicyView | TrashPolicyView[]) {
    return (Array.isArray(items) ? items : [items]).some((item) => (item?.trashMode || mode) === 'palm' && item?.trashReason === 'pickup'
        || item?.restoreBlocked === true || barcodeEntriesOf(item?.barcodes).some(({ barcode }) => barcodeZtoSigned(barcode)));
}

export function stampTrashPolicy<T extends TrashPolicyView>(item: T, mode = 'local'): T & TrashPolicyStamp {
    if (!item || typeof item !== 'object') return item as T & TrashPolicyStamp;
    if (!item.trashMode) item.trashMode = mode;
    if (item.trashMode === 'palm' && item.trashReason === 'pickup' || barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcodeZtoSigned(barcode))) item.restoreBlocked = true;
    return item as T & TrashPolicyStamp;
}

export function itemAbandonRipeAt(item: Pick<ParcelRow, 'barcodes'> | null | undefined, parentCreatedAt: number, now: number, holdOf: (barcode: ParcelBarcode) => number = (_barcode) => ABANDON_AGE_MS) {
    const barcodes = item && Array.isArray(item.barcodes) ? item.barcodes : [];
    let latest = 0;
    for (let i = 0; i < barcodes.length; i++) {
        const holdMs = holdOf(barcodes[i]);
        if (barcodeAbandonIsRipe(barcodes[i], parentCreatedAt, now, holdMs)) latest = Math.max(latest, barcodeAbandonBasis(barcodes[i], parentCreatedAt) + holdMs);
    }
    return latest || parentCreatedAt + ABANDON_AGE_MS;
}

export function sanitizeInput(str: unknown) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
