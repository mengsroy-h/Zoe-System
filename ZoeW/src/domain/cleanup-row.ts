import type { CleanupRow, CleanupRevenue, CleanupJournalRecord, CleanupFailure } from './cleanup-types';
import { cloneRestoreItem, normalizeBarcodesOf, barcodeEntriesOf, parseTimestampFromId } from './barcode';
import { trashGenerationOf } from './trash-generation';
import type { ParcelRow, DeletedParcelRow } from './parcel';
import { ledgerEventToken } from './ledger';
import { getServerNow } from '../core/clock';
import { getFormattedDate } from '../core/timezone';
import { dbOpStalled } from '../services/network';
import { fieldsOf } from '../core/check';
import { roundMoney } from '../core/money';

export function trashSlotSharesClaim(occupant: CleanupRow, trashItem: CleanupRow) {
    const codesOf = (item: CleanupRow) => cleanupTrashCodes(item);
    const ours = codesOf(trashItem);
    if (!ours.size) return true;
    const theirs = codesOf(occupant);
    return Array.from(ours).some((code) => theirs.has(code));
}

export function cleanupAdmissionMatches(expected: CleanupRow, current: CleanupRow) {
    const canonical = (value: unknown): string => {
        if (value === null || typeof value !== 'object') return JSON.stringify(value);
        const fields = fieldsOf(value);
        return '{' + Object.keys(value).filter(key => fields[key] !== undefined).sort().map(key => JSON.stringify(key) + ':' + canonical(fields[key])).join(',') + '}';
    };
    const basis = (item: CleanupRow) => {
        if (!item || typeof item !== 'object') return null;
        const copied = cloneRestoreItem(item);
        normalizeBarcodesOf(copied);
        delete copied.id;
        return copied;
    };
    return !!expected && !!current && canonical(basis(expected)) === canonical(basis(current));
}

export function cleanupTrashLifecycleMatches(actual: CleanupRow, expected: CleanupRow) {
    const generation = trashGenerationOf(expected);
    const basis = (item: CleanupRow) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => [barcode?.code, barcode?.createdAt ?? 0, barcode?.scanIntent ?? null, barcode?.restoredAt ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return !!actual && !!expected && generation !== null && trashGenerationOf(actual) === generation
        && actual.deletedAt === expected.deletedAt && (actual.createdAt ?? 0) === (expected.createdAt ?? 0)
        && actual.scanDate === expected.scanDate && JSON.stringify(basis(actual)) === JSON.stringify(basis(expected));
}

export function cleanupPartialTrashId(itemId: string | undefined, reason: string | undefined, claimedPartial: Pick<ParcelRow, 'createdAt' | 'barcodes'> | null | undefined) {
    const stamp = parseTimestampFromId(itemId) || parseFloat(claimedPartial && claimedPartial.createdAt) || 0;
    const parts = barcodeEntriesOf(claimedPartial && claimedPartial.barcodes)
        .map(({ barcode }) => [barcode.code, barcode.closedAt || '', barcode.restoredAt || ''].join(':'))
        .sort();
    return 'id_' + stamp + '_' + ledgerEventToken(itemId, String(reason) + '|' + parts.join(','), 'c').slice(4);
}

export function cleanupTrashCodes(trashItem: CleanupRow) {
    const codes = new Set<string | undefined>();
    barcodeEntriesOf(trashItem && trashItem.barcodes).forEach(({ barcode }) => {
        if (barcode && barcode.code) codes.add(barcode.code);
    });
    return codes;
}

export function cleanupScanDateOf(trashItem: Pick<DeletedParcelRow, 'deletedAt' | 'scanDate'> | null | undefined): string {
    const at = trashItem && typeof trashItem.deletedAt === 'number' && isFinite(trashItem.deletedAt) ? trashItem.deletedAt : getServerNow();
    return (trashItem && trashItem.scanDate) || getFormattedDate(at);
}

export function cleanupEventAt(trashItem: Pick<DeletedParcelRow, 'deletedAt'> | null | undefined) {
    const at = trashItem ? trashItem.deletedAt : null;
    return typeof at === 'number' && isFinite(at) && at > 0 ? at : 0;
}

export function cleanupEventAmounts(rev: Partial<CleanupRevenue> | null | undefined) {
    return {
        cod: roundMoney(parseFloat(rev && rev.cod) || 0),
        dod: roundMoney(parseFloat(rev && rev.dod) || 0),
        count: parseFloat(rev && rev.count) || 0
    };
}

export function cleanupDropsMirror(entry: Pick<CleanupJournalRecord, 'reason' | 'revenue'> | null | undefined) {
    return !!entry && (!!entry.revenue || entry.reason === 'remove' || entry.reason === 'abandon');
}

export function cleanupReadFailureTransient(error: CleanupFailure) {
    const text = String((error && error.message) || error || '');
    return error instanceof TypeError && /fetch|network|load failed/i.test(text) || dbOpStalled(error) || error?.code === 'DISCONNECT'
        || text === 'Client is offline.' || /timed out$/.test(text) || /^HTTP 5\d\d$/.test(text);
}
