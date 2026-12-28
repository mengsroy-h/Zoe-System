import { priceOperationMarkerValid } from '../services/row-operation-lock';
import { DB_LISTENER_KEY_DELETED } from '../core/text';
import { clearStaleRestoreMarkers } from './cleanup';
import { ABANDON_AGE_MS, TWO_HOURS_MS } from './time-limits';
import { dbListenerViewIsStale } from '../services/db-listeners';

export function parseTimestampFromId(idStr) {
    if (!idStr) return null;
    let parts = idStr.split('_');
    if (parts.length >= 2 && !isNaN(parts[1])) {
        return Number(parts[1]);
    }
    return null;
}

export function generateUniqueId() {
    return 'id_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

export function barcodeSignIdentity(item, barcode) {
    return JSON.stringify([item?.scanDate ?? null, barcode?.createdAt ?? item?.createdAt ?? null,
        barcode?.time ?? item?.time ?? null, barcode?.restoredAt ?? item?.restoredAt ?? null]);
}

export function barcodeEntriesOf(value) {
    if (Array.isArray(value)) {
        const out = [];
        value.forEach((b, i) => { if (b !== null && b !== undefined) out.push({ barcode: b, index: i }); });
        return out;
    }
    if (value && typeof value === 'object') {
        return Object.keys(value)
            .filter((k) => /^\d+$/.test(k))
            .sort((a, b) => Number(a) - Number(b))
            .map((k) => ({ barcode: value[k], index: Number(k) }))
            .filter((e) => e.barcode !== null && e.barcode !== undefined);
    }
    return [];
}

export function rowCodes(row): string[] {
    return barcodeEntriesOf(row?.barcodes).map(({ barcode }) => String(barcode.code));
}

export function normalizeBarcodesOf(item) {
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

export function ensureBarcodeArrayForItem(item) {
    if (!item || typeof item !== 'object') return [];
    normalizeBarcodesOf(item);
    return Array.isArray(item.barcodes) ? item.barcodes : [];
}

export function stripTrashClaim(barcode) {
    if (!barcode || typeof barcode !== 'object') return barcode;
    delete barcode.trashClaim;
    delete barcode.trashClaimAt;
    return barcode;
}

export function stripHistoryOnlyMarkers(item) {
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

export function itemHasRestoreMarkers(item) {
    return !!(item && (item.restoreClaimId !== undefined || item.restoreClaimToken !== undefined));
}

export function dropStaleRestoreMarkers(currentItem) {
    if (!itemHasRestoreMarkers(currentItem)) return false;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return false;
    clearStaleRestoreMarkers(currentItem);
    return false;
}

export function recalcItemMoneyFromBarcodes(target) {
    target.cod = Math.round(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.cod) || 0), 0) * 100) / 100;
    target.dod = Math.round(target.barcodes.reduce((sum, b) => sum + (parseFloat(b.dod) || 0), 0) * 100) / 100;
    target.price = Math.round((target.cod + target.dod) * 100) / 100;
}

export function applyBarcodeCloseState(barcode, closed, at?) {
    if (!barcode || typeof barcode !== 'object') return barcode;
    barcode.isClosed = !!closed;
    if (closed) barcode.closedAt = at;
    else {
        delete barcode.closedAt;
        delete barcode.closedBy;
    }
    return barcode;
}

export function stampBarcodeCloser(barcode, wasClosed, by) {
    if (!barcode || typeof barcode !== 'object') return barcode;
    if (barcode.isClosed !== true) { delete barcode.closedBy; return barcode; }
    if (wasClosed === true) return barcode;
    if (typeof by === 'string' && /^[0-9a-f]{8}$/.test(by)) barcode.closedBy = by;
    else delete barcode.closedBy;
    return barcode;
}

export function claimBarcodeCloser(barcode, by) {
    if (!barcode || typeof barcode !== 'object' || barcode.isClosed !== true) return barcode;
    if (typeof barcode.closedBy === 'string' && /^[0-9a-f]{8}$/.test(barcode.closedBy)) return barcode;
    if (typeof by === 'string' && /^[0-9a-f]{8}$/.test(by)) barcode.closedBy = by;
    return barcode;
}

export function latestBarcodeCloseStamp(item, at) {
    return barcodeEntriesOf(item?.barcodes).reduce((latest, { barcode }) =>
        barcode?.isClosed === true && Number.isSafeInteger(barcode.closedAt) && barcode.closedAt > latest ? barcode.closedAt : latest, at);
}

export function settleRowCloseState(item, nowFn) {
    const entries = barcodeEntriesOf(item.barcodes);
    item.isClosed = entries.length > 0 && entries.every(({ barcode }) => !!barcode.isClosed);
    if (item.isClosed) {
        item.closedAt = latestBarcodeCloseStamp(item, 0) || item.closedAt || nowFn();
    } else {
        delete item.closedAt;
    }
    return item;
}

export function barcodeCloseIsRipe(barcode, now, mode = 'local') {
    if (typeof now !== 'number' || !isFinite(now)) return false;
    if (mode === 'palm') {
        if (!barcode?.isClosed || !barcodeZtoSigned(barcode) || barcode.ztoSignedAt > now) return false;
        return now - barcode.ztoSignedAt >= TWO_HOURS_MS;
    }
    if (mode === 'cookie') {
        return !!(barcode?.isClosed && typeof barcode.closedAt === 'number' && isFinite(barcode.closedAt)
            && barcode.closedAt > 0 && now - barcode.closedAt >= TWO_HOURS_MS);
    }
    return !!(barcode && barcode.isClosed && typeof barcode.closedAt === 'number' && isFinite(barcode.closedAt) && barcode.closedAt > 0 && (now - barcode.closedAt) > TWO_HOURS_MS);
}

export function barcodeAbandonBasis(barcode, parentCreatedAt) {
    const restoredAt = barcode && typeof barcode.restoredAt === 'number' && isFinite(barcode.restoredAt) && barcode.restoredAt >= 0 ? barcode.restoredAt : 0;
    return Math.max(parentCreatedAt, restoredAt);
}

export function barcodeAbandonIsRipe(barcode, parentCreatedAt, now, holdMs = ABANDON_AGE_MS) {
    if (!barcode || barcode.isClosed) return false;
    return now - barcodeAbandonBasis(barcode, parentCreatedAt) > holdMs;
}

export function barcodeReturnBasis(barcode, parentCreatedAt) {
    return Math.max(Number(barcode && barcode.createdAt) || Number(parentCreatedAt) || 0, Number(barcode && barcode.restoredAt) || 0);
}

export function barcodeReturnCounts(barcode, parentCreatedAt, returnedAt) {
    return !!barcode && !barcode.isClosed && typeof returnedAt === 'number' && returnedAt > 0 && returnedAt >= barcodeReturnBasis(barcode, parentCreatedAt);
}

export function barcodeSignBasis(barcode, item) {
    return Math.max(Number(barcode && barcode.restoredAt) || 0, Number(item && item.restoredAt) || 0);
}

export function barcodeZtoSigned(barcode) {
    return !!barcode && typeof barcode.ztoSignedAt === 'number' && Number.isFinite(barcode.ztoSignedAt) && barcode.ztoSignedAt > 0;
}

export function barcodeZtoReturned(barcode) {
    return !!barcode && typeof barcode.ztoReturnedAt === 'number' && barcode.ztoReturnedAt > 0;
}

export function barcodeZtoMisplaced(barcode) {
    return !!barcode && typeof barcode.ztoMisplacedAt === 'number' && barcode.ztoMisplacedAt > 0;
}

export function barcodeZtoSentOut(barcode) {
    return !!barcode && typeof barcode.ztoSentOutAt === 'number' && barcode.ztoSentOutAt > 0;
}

export function trashZtoFinalBlock(item) {
    if (item?.trashMode === 'palm' && item?.trashReason === 'pickup') return 'palm';
    const barcodes = barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode).filter(Boolean);
    if (barcodes.some(barcodeZtoSigned)) return 'signed';
    if (item?.trashReason === 'returned' && barcodes.some((b) => barcodeZtoReturned(b)
        && b.ztoReturnedAt > Math.max(barcodeZtoMisplaced(b) ? Number(b.ztoMisplacedAt) : 0, barcodeZtoSentOut(b) ? Number(b.ztoSentOutAt) : 0))) return 'returned';
    return item?.restoreBlocked === true ? 'signed' : '';
}

export function trashEntryIsFinal(mode, items) {
    return (Array.isArray(items) ? items : [items]).some((item) => (item?.trashMode || mode) === 'palm' && item?.trashReason === 'pickup'
        || item?.restoreBlocked === true || barcodeEntriesOf(item?.barcodes).some(({ barcode }) => barcodeZtoSigned(barcode)));
}

export function stampTrashPolicy(item, mode = 'local') {
    if (!item || typeof item !== 'object') return item;
    if (!item.trashMode) item.trashMode = mode;
    if (item.trashMode === 'palm' && item.trashReason === 'pickup' || barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcodeZtoSigned(barcode))) item.restoreBlocked = true;
    return item;
}

export function itemAbandonRipeAt(item, parentCreatedAt, now, holdOf = (_barcode) => ABANDON_AGE_MS) {
    const barcodes = item && Array.isArray(item.barcodes) ? item.barcodes : [];
    let latest = 0;
    for (let i = 0; i < barcodes.length; i++) {
        const holdMs = holdOf(barcodes[i]);
        if (barcodeAbandonIsRipe(barcodes[i], parentCreatedAt, now, holdMs)) latest = Math.max(latest, barcodeAbandonBasis(barcodes[i], parentCreatedAt) + holdMs);
    }
    return latest || parentCreatedAt + ABANDON_AGE_MS;
}

export function sanitizeInput(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
