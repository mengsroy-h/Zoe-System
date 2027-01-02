import { dataState, firebaseState } from '../core/state';
import { cleanupClockIsTrustworthy, getServerNow } from '../core/clock';
import { shopScopePending } from '../core/shop-scope';
import { getZoneDateKey, ztoScanStampMillis } from '../core/timezone';
import { barcodeReturnBasis, barcodeReturnCounts, itemHasRestoreMarkers } from '../domain/barcode';
import { claimAndCleanupItem } from '../domain/cleanup';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { type ZtoReturnedEntry, noteZtoReturnedEvidence, scheduleZtoFinalMarks, trashZtoTerminalDecision, trashZtoStatusEnrichment, ztoReturnsOwed } from './zto-final-marks';
import { ZTO_OPEN_RECHECK_MS, ztoAutoCloseEnabled, ztoStatusFeatureConfig } from './zto-switches';
import type { DeletedParcelRow } from '../domain/parcel';

type ZtoReturnedKind = 'misplaced' | 'returned' | 'left' | 'sent';
type ZtoReturnedTarget = { itemId: string; codes: string[]; returnedAt: Map<string, number>; kinds: Map<string, ZtoReturnedKind | undefined> };

export const ZTO_RETURN_RETRY_MS = 60 * 1000;

let returnRetryTimer: ReturnType<typeof setTimeout> | null = null;
let returnRetries = 0;

export function ztoReturnedKindOf(entry: ZtoReturnedEntry): ZtoReturnedKind {
    if (entry && entry.misplaced === true) return 'misplaced';
    if (!entry || entry.sentOut !== true) return 'returned';
    return entry.sentUnverified === true ? 'left' : 'sent';
}

export function ztoReturnedTargets(returned: unknown, dataToScan: DeletedParcelRow[] = dataState.scanHistory, signedCodes?: unknown, terminalTrash = false): ZtoReturnedTarget[] {
    const signed = new Set((Array.isArray(signedCodes) ? signedCodes : []).map((code) => pickupBarcodeKey(code)));
    const backAt = new Map<string, number>();
    const leftAt = new Map<string, number>();
    const kindOf = new Map<string, ZtoReturnedKind>();
    const problemAt = new Map<string, number>();
    const unverified = new Set<string>();
    const list: ZtoReturnedEntry[] = Array.isArray(returned) ? returned : [];
    for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const key = entry && typeof entry.barcode === 'string' ? pickupBarcodeKey(entry.barcode) : '';
        const at = entry && typeof entry.at === 'string' ? ztoScanStampMillis(entry.at) : 0;
        if (!entry || !key || !at || signed.has(key)) continue;
        if (backAt.has(key) && at <= Number(backAt.get(key))) continue;
        backAt.set(key, at);
        leftAt.set(key, typeof entry.leftAt === 'string' ? ztoScanStampMillis(entry.leftAt) : 0);
        kindOf.set(key, ztoReturnedKindOf(entry));
        problemAt.set(key, typeof entry.problemAt === 'string' ? ztoScanStampMillis(entry.problemAt) : 0);
        if (entry.sentUnverified === true) unverified.add(key);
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
            const key = pickupBarcodeKey(b.code);
            const counts = (stamp: unknown): stamp is number => decisionRow ? Number.isSafeInteger(stamp) && stamp > 0 && stamp <= getServerNow() && stamp <= 9007199254740990 && stamp >= barcodeReturnBasis(b, item.createdAt) : barcodeReturnCounts(b, item.createdAt, stamp);
            const at = [backAt.get(key), leftAt.get(key)].find(counts);
            if (!at) continue;
            codes.push(b.code as string);
            returnedAt.set(b.code as string, at);
            const kind = at === backAt.get(key) ? kindOf.get(key) : 'sent';
            const wrongPlace = problemAt.get(key);
            const earlier = kind === 'misplaced' && wrongPlace && !counts(wrongPlace);
            kinds.set(b.code as string, earlier ? (unverified.has(key) ? 'left' : 'sent') : kind);
        }
        if (codes.length) out.push({ itemId: String(item.id), codes, returnedAt, kinds });
    }
    return out;
}

export function ztoReturnStillOpenSince(returned: unknown, dataToScan: DeletedParcelRow[], signedCodes: unknown) {
    const rows = (Array.isArray(dataToScan) ? dataToScan : []).map((item) => {
        if (!item || !item.clearClaim && !itemHasRestoreMarkers(item)) return item;
        const { clearClaim: _clearing, restoreClaimId: _claim, restoreClaimToken: _token, ...row } = item;
        return row;
    });
    const stamps = ztoReturnedTargets(returned, rows, signedCodes).flatMap((target) => [...target.returnedAt.values()]);
    return stamps.length ? getZoneDateKey(stamps.reduce((oldest, at) => Math.min(oldest, at)), 0) : '';
}

function owedReturnTargets() {
    const fresh = [...ztoReturnsOwed.values()].filter((owed) => owed.db === firebaseState.db && getServerNow() - owed.noted < ZTO_OPEN_RECHECK_MS);
    const targets = ztoReturnedTargets(fresh.map((owed) => owed.entry));
    const open = new Set(targets.flatMap((target) => target.codes.map(pickupBarcodeKey)));
    ztoReturnsOwed.forEach((_owed, key) => { if (!open.has(key)) ztoReturnsOwed.delete(key); });
    return targets;
}

function returnClaimSettled() {
    scheduleZtoFinalMarks();
    if (returnRetryTimer || !ztoReturnsOwed.size || !owedReturnTargets().length) return;
    returnRetryTimer = setTimeout(() => {
        returnRetryTimer = null;
        if (!claimReturnedParcels(owedReturnTargets())) returnClaimSettled();
    }, ZTO_RETURN_RETRY_MS * 2 ** returnRetries++);
}

function claimReturnedParcels(targets: ZtoReturnedTarget[]) {
    if (!firebaseState.db || !ztoStatusFeatureConfig() || !ztoAutoCloseEnabled()) return 0;
    if (!cleanupClockIsTrustworthy() || shopScopePending()) return 0;
    for (const target of targets) {
        Promise.resolve(claimAndCleanupItem(target.itemId, 'abandon', { codes: target.codes, returnedAt: target.returnedAt })).then(returnClaimSettled, returnClaimSettled);
    }
    return targets.reduce((sum, target) => sum + target.codes.length, 0);
}

export function removeReturnedZtoBarcodes(returned: unknown, dataToScan: DeletedParcelRow[] = dataState.scanHistory, signedCodes?: unknown) {
    if (!firebaseState.db || !ztoStatusFeatureConfig() || !ztoAutoCloseEnabled()) return 0;
    if (!cleanupClockIsTrustworthy() || shopScopePending()) return 0;
    if (Array.isArray(signedCodes)) signedCodes.forEach((code) => ztoReturnsOwed.delete(pickupBarcodeKey(code)));
    const targets = ztoReturnedTargets(returned, dataToScan, signedCodes);
    if (targets.length && returnRetryTimer) {
        clearTimeout(returnRetryTimer);
        returnRetryTimer = null;
    }
    if (targets.length) returnRetries = 0;
    for (const target of targets) target.returnedAt.forEach((at, code) => noteZtoReturnedEvidence(code, at, target.kinds.get(code)));
    const found = new Map(targets.flatMap((target) => [...target.returnedAt].map(([code, at]): [string, number] => [pickupBarcodeKey(code), at])));
    const entries: ZtoReturnedEntry[] = Array.isArray(returned) ? returned : [];
    for (const entry of entries) {
        const key = pickupBarcodeKey(entry?.barcode);
        if (found.has(key) && [entry?.at, entry?.leftAt].some((at) => ztoScanStampMillis(at) === found.get(key))) ztoReturnsOwed.set(key, { entry, noted: getServerNow(), db: firebaseState.db });
    }
    const queued = claimReturnedParcels(targets);
    const removedEarlier = ztoReturnedTargets(returned, (Array.isArray(dataState.deletedItems) ? dataState.deletedItems : [])
        .filter((item) => item && (item.trashReason === 'returned' || trashZtoTerminalDecision(item) || trashZtoStatusEnrichment(item)) && !item.restoreClaim), signedCodes, true);
    removedEarlier.forEach((target) => target.returnedAt.forEach((at, code) => noteZtoReturnedEvidence(code, at, target.kinds.get(code))));
    if (removedEarlier.length) scheduleZtoFinalMarks();
    return queued;
}
