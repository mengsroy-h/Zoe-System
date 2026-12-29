import { dataState, firebaseState } from '../core/state';
import { cleanupClockIsTrustworthy, getServerNow } from '../core/clock';
import { shopScopePending } from '../core/shop-scope';
import { ztoScanStampMillis } from '../core/timezone';
import { barcodeReturnBasis, barcodeReturnCounts, itemHasRestoreMarkers } from '../domain/barcode';
import { claimAndCleanupItem } from '../domain/cleanup';
import { pickupBarcodeKey } from '../domain/pickup';
import { noteZtoReturnedEvidence, scheduleZtoFinalMarks, trashZtoTerminalDecision, trashZtoStatusEnrichment } from './zto-final-marks';
import { ztoAutoCloseEnabled, ztoStatusFeatureConfig } from './zto-status';
import type { DeletedParcelRow } from '../domain/parcel';
type ZtoReturnedScan = NonNullable<ZtoReturnedEntry>;

type ZtoReturnedKind = 'misplaced' | 'returned' | 'left' | 'sent';
type ZtoReturnedEntry = { barcode?: unknown; at?: unknown; problemAt?: unknown; misplaced?: unknown; sentOut?: unknown; sentUnverified?: unknown } | null | undefined;
type ZtoReturnedTarget = { itemId: string; codes: string[]; returnedAt: Map<string, number>; kinds: Map<string, ZtoReturnedKind | undefined> };

export function ztoReturnedKindOf(entry: ZtoReturnedEntry): ZtoReturnedKind {
    if (entry && entry.misplaced === true) return 'misplaced';
    if (!entry || entry.sentOut !== true) return 'returned';
    return entry.sentUnverified === true ? 'left' : 'sent';
}

export function ztoReturnedTargets(returned: unknown, dataToScan: DeletedParcelRow[] = dataState.scanHistory, signedCodes?: unknown, terminalTrash = false): ZtoReturnedTarget[] {
    const signed = new Set((Array.isArray(signedCodes) ? signedCodes : []).map((code) => pickupBarcodeKey(code)));
    const backAt = new Map<string, number>();
    const kindOf = new Map<string, ZtoReturnedKind>();
    const problemAt = new Map<string, number>();
    const unverified = new Set<string>();
    const list: ZtoReturnedEntry[] = Array.isArray(returned) ? returned : [];
    for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const key = entry && typeof entry.barcode === 'string' ? pickupBarcodeKey(entry.barcode) : '';
        const at = entry && typeof entry.at === 'string' ? ztoScanStampMillis(entry.at) : 0;
        if (!key || !at || signed.has(key)) continue;
        if (backAt.has(key) && at <= (backAt.get(key) as number)) continue;
        backAt.set(key, at);
        kindOf.set(key, ztoReturnedKindOf(entry));
        problemAt.set(key, typeof (entry as ZtoReturnedScan).problemAt === 'string' ? ztoScanStampMillis((entry as ZtoReturnedScan).problemAt) : 0);
        if ((entry as ZtoReturnedScan).sentUnverified === true) unverified.add(key);
        else unverified.delete(key);
    }
    const out: ZtoReturnedTarget[] = [];
    if (!backAt.size || !Array.isArray(dataToScan)) return out;
    for (let i = 0; i < dataToScan.length; i++) {
        const item = dataToScan[i];
        if (!item || !item.id || item.clearClaim || itemHasRestoreMarkers(item) || !Array.isArray(item.barcodes)) continue;
        const codes: string[] = [];
        const returnedAt = new Map<string, number>();
        const kinds = new Map<string, ZtoReturnedKind | undefined>();
        for (let j = 0; j < item.barcodes.length; j++) {
            const b = item.barcodes[j];
            const decisionRow = terminalTrash && (!!trashZtoTerminalDecision(item) || trashZtoStatusEnrichment(item));
            if (!b || !decisionRow && b.isClosed) continue;
            const at = backAt.get(pickupBarcodeKey(b.code));
            const counts = (stamp: unknown): stamp is number => decisionRow ? Number.isSafeInteger(stamp) && stamp > 0 && stamp <= getServerNow() && stamp <= 9007199254740990 && stamp >= barcodeReturnBasis(b, item.createdAt) : barcodeReturnCounts(b, item.createdAt, stamp);
            if (!counts(at)) continue;
            codes.push(b.code as string);
            returnedAt.set(b.code as string, at);
            const key = pickupBarcodeKey(b.code);
            const kind = kindOf.get(key);
            const wrongPlace = problemAt.get(key);
            const earlier = kind === 'misplaced' && wrongPlace && !counts(wrongPlace);
            kinds.set(b.code as string, earlier ? (unverified.has(key) ? 'left' : 'sent') : kind);
        }
        if (codes.length) out.push({ itemId: String(item.id), codes, returnedAt, kinds });
    }
    return out;
}

export function removeReturnedZtoBarcodes(returned: unknown, dataToScan: DeletedParcelRow[] = dataState.scanHistory, signedCodes?: unknown) {
    if (!firebaseState.db || !ztoStatusFeatureConfig() || !ztoAutoCloseEnabled()) return 0;
    if (!cleanupClockIsTrustworthy() || shopScopePending()) return 0;
    const targets = ztoReturnedTargets(returned, dataToScan, signedCodes);
    let queued = 0;
    for (let i = 0; i < targets.length; i++) {
        targets[i].returnedAt.forEach((at, code) => noteZtoReturnedEvidence(code, at, targets[i].kinds.get(code)));
        Promise.resolve(claimAndCleanupItem(targets[i].itemId, 'abandon', { codes: targets[i].codes, returnedAt: targets[i].returnedAt }))
            .then(scheduleZtoFinalMarks, scheduleZtoFinalMarks);
        queued += targets[i].codes.length;
    }
    const removedEarlier = ztoReturnedTargets(returned, (Array.isArray(dataState.deletedItems) ? dataState.deletedItems : [])
        .filter((item) => item && (item.trashReason === 'returned' || trashZtoTerminalDecision(item) || trashZtoStatusEnrichment(item)) && !item.restoreClaim), signedCodes, true);
    removedEarlier.forEach((target) => target.returnedAt.forEach((at, code) => noteZtoReturnedEvidence(code, at, target.kinds.get(code))));
    if (removedEarlier.length) scheduleZtoFinalMarks();
    return queued;
}
