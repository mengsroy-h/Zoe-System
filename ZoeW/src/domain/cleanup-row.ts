import type { CleanupRow, CleanupRevenue, CleanupJournalRecord, CleanupFailure } from './cleanup-types';
import { cloneRestoreItem, normalizeBarcodesOf, barcodeEntriesOf, parseTimestampFromId } from './barcode';
import { trashGenerationOf } from './trash-generation';
import type { ParcelRow, DeletedParcelRow } from './parcel';
import { ledgerEventToken } from './ledger';
import { dataState } from '../core/state';
import { DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED } from '../core/text';
import { TWO_HOURS_MS } from './time-limits';
import { getServerNow } from '../core/clock';
import { getFormattedDate } from '../core/timezone';
import { dbOpStalled } from '../services/network';
import { dbListenerViewIsStale } from '../services/listener-health';
import { fieldsOf } from '../core/check';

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

export function cleanupBarcodesBackInHistory(trashItem: DeletedParcelRow, history: readonly CleanupRow[] = dataState.scanHistory) {
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return null;
    const codes = cleanupTrashCodes(trashItem);
    if (!codes.size) return false;
    const since = (parseFloat(trashItem.deletedAt) || 0) - TWO_HOURS_MS;
    return history.some((item) => item && barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode
        && codes.has(barcode.code) && (parseFloat(barcode.restoredAt) || 0) >= since));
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
        cod: Math.round((parseFloat(rev && rev.cod) || 0) * 100) / 100,
        dod: Math.round((parseFloat(rev && rev.dod) || 0) * 100) / 100,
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
