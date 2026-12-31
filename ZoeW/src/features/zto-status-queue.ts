import { cleanupClockIsTrustworthy, getServerNow } from '../core/clock';
import { shopScopePending } from '../core/shop-scope';
import { dataState } from '../core/state';
import { getZoneDateKey } from '../core/timezone';
import { barcodeReturnBasis, barcodeSignBasis, barcodeZtoMisplaced, barcodeZtoReturned, barcodeZtoSentOut, barcodeZtoSigned, itemHasRestoreMarkers } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { trashReasonOf, trashRetentionMs } from '../domain/trash-reason';
import { lookupApiIsPalm } from '../services/lookup-mode';
import { rowOperationActive } from '../services/row-operation-lock';
import { ZTO_STATUS_TTL_MS, getZtoPickupVerdict, loadZtoPickupStatusOnce, ztoPickupStatus, ztoPickupVerdictSeenAt, ztoVerdictCandidate } from '../services/zto-verdicts';
import { trashRestoreBlockOf, trashZtoTerminalDecision } from './zto-final-marks';
import { ztoAutoCloseEnabled, ztoStatusFeatureConfig } from './zto-switches';
import type { DeletedParcelRow } from '../domain/parcel';
import type { ScanImportCandidate } from '../services/scan-import-proof';

export type ZtoRows = DeletedParcelRow[];

export type ZtoStatusEntry = {
    key: string; code: string; since: number; candidate?: ScanImportCandidate | undefined; itemId?: string; open?: boolean; signed?: boolean;
    closedAt?: number; deletedAt?: number; terminalDecision?: boolean; returnedTrash?: boolean;
};

export type ZtoPlacedEntry = ZtoStatusEntry & { phone: string; locker: string };
type ZtoOpenEntry = ZtoStatusEntry & { itemId: string };
export const ZTO_SIGNED_SWEEP_MAX_DAYS = 30;

export function ztoStatusTrashItemCounts(item: DeletedParcelRow | null | undefined) {
    if (!item || trashReasonOf(item) !== 'pickup') return false;
    const deletedAt = parseFloat(item.deletedAt);
    if (!isFinite(deletedAt) || deletedAt <= 0) return false;
    return (getServerNow() - deletedAt) <= ZTO_STATUS_TTL_MS;
}

export function collectClosedBarcodesForZtoStatus(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    const out: ZtoPlacedEntry[] = [];
    const seen = new Set<string>();
    const addFrom = (list: ZtoRows, trashSide: boolean) => {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (trashSide && (trashZtoTerminalDecision(item) || !ztoStatusTrashItemCounts(item))) continue;
            const codes = item && Array.isArray(item.barcodes) ? item.barcodes : null;
            if (!codes) continue;
            for (let j = 0; j < codes.length; j++) {
                const b = codes[j];
                if (!b || !b.isClosed) continue;
                const key = pickupBarcodeKey(b.code);
                if (!key || seen.has(key)) continue;
                seen.add(key);
                out.push({
                    candidate: ztoVerdictCandidate(item, b),
                    key: key,
                    code: String(b.code || ''),
                    phone: String((item && item.phone) || ''),
                    locker: String((b && b.locker) || (item && item.locker) || ''),
                    signed: barcodeZtoSigned(b),
                    since: barcodeSignBasis(b, item),
                    closedAt: Number.isFinite(b.closedAt) && b.closedAt > 0 ? b.closedAt : 0
                });
            }
        }
    };
    addFrom(dataToScan, false);
    addFrom(trashToScan, true);
    return out;
}

export function collectOpenBarcodesForZtoStatus(dataToScan: ZtoRows = dataState.scanHistory) {
    const out: ZtoOpenEntry[] = [];
    const seen = new Set<string>();
    if (!Array.isArray(dataToScan)) return out;
    for (let i = 0; i < dataToScan.length; i++) {
        const item = dataToScan[i];
        if (!item || !item.id) continue;
        if (item.clearClaim || itemHasRestoreMarkers(item)) continue;
        const codes = Array.isArray(item.barcodes) ? item.barcodes : null;
        if (!codes) continue;
        for (let j = 0; j < codes.length; j++) {
            const b = codes[j];
            if (!b || b.isClosed) continue;
            const key = pickupBarcodeKey(b.code);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            out.push({ candidate: ztoVerdictCandidate(item, b), key: key, code: String(b.code || ''), itemId: String(item.id), open: true, since: barcodeSignBasis(b, item) });
        }
    }
    return out;
}

export function ztoReturnedTrashCandidates(trashToScan: ZtoRows = dataState.deletedItems, palm = false): ZtoOpenEntry[] {
    const cfg = ztoStatusFeatureConfig();
    if (!cfg || lookupApiIsPalm(cfg) !== palm || !ztoAutoCloseEnabled() || !cleanupClockIsTrustworthy() || shopScopePending()) return [];
    const now = getServerNow();
    const floor = getZoneDateKey(now, -ZTO_SIGNED_SWEEP_MAX_DAYS);
    const out = [];
    const occurrences = new Map<string, number>();
    for (const item of Array.isArray(trashToScan) ? trashToScan : []) {
        for (const barcode of Array.isArray(item?.barcodes) ? item.barcodes : []) {
            const key = pickupBarcodeKey(barcode?.code);
            if (key) occurrences.set(key, (occurrences.get(key) || 0) + 1);
        }
    }
    for (const item of Array.isArray(trashToScan) ? trashToScan : []) {
        const terminalReturn = trashZtoTerminalDecision(item) === 'returned';
        if (!item?.id || !terminalReturn && item.trashReason !== 'returned' || item.clearClaim || item.restoreClaim || itemHasRestoreMarkers(item)
            || rowOperationActive(item) || !terminalReturn && trashRestoreBlockOf(item, true) || !Array.isArray(item.barcodes)) continue;
        const deletedAt = Number(item.deletedAt);
        if (!Number.isFinite(deletedAt) || deletedAt <= 0 || deletedAt > now || now - deletedAt > trashRetentionMs(item)) continue;
        for (const barcode of item.barcodes) {
            if (!barcode || !terminalReturn && barcode.isClosed || barcodeZtoSigned(barcode) || barcodeZtoReturned(barcode)
                || barcodeZtoMisplaced(barcode) || barcodeZtoSentOut(barcode)) continue;
            const key = pickupBarcodeKey(barcode.code);
            const since = barcodeReturnBasis(barcode, item.createdAt);
            if (!key || occurrences.get(key) !== 1 || !Number.isFinite(since) || since <= 0 || since > now || getZoneDateKey(since, 0) < floor) continue;
            out.push({ key, code: String(barcode.code), since, itemId: String(item.id), deletedAt });
        }
    }
    return out;
}

export function ztoStatusPendingList(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems): ZtoPlacedEntry[] {
    loadZtoPickupStatusOnce();
    let hasOpenVerdict = false;
    ztoPickupStatus.forEach((entry) => { if (entry && entry.closed === false) hasOpenVerdict = true; });
    if (!hasOpenVerdict) return [];
    const out: ZtoPlacedEntry[] = [];
    collectClosedBarcodesForZtoStatus(dataToScan, trashToScan).forEach((entry) => {
        const verdict = getZtoPickupVerdict(entry.code, entry.candidate);
        if (verdict && verdict.closed === false && !entry.signed) out.push(entry);
    });
    return out;
}

export function ztoStatusUnmeasuredCount(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    let n = 0;
    collectClosedBarcodesForZtoStatus(dataToScan, trashToScan).forEach((entry) => {
        if (!getZtoPickupVerdict(entry.code, entry.candidate) && !ztoPickupVerdictSeenAt.has(entry.key)) n++;
    });
    return n;
}
