import { rowOperationActive } from '../services/row-operation-lock';
import { dataState, firebaseState, ztoState } from '../core/state';
import { captureClockOperation, getServerNow, serverClockIsTrustworthy } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { shopScopePending } from '../core/shop-scope';
import { ZTO_SIGNED_REOPEN_TEXT } from '../core/text';
import { barcodeEntriesOf, barcodeReturnBasis, barcodeSignBasis, barcodeZtoMisplaced, barcodeZtoReturned, barcodeZtoSentOut, barcodeZtoSigned, itemHasRestoreMarkers, normalizeBarcodesOf, stampTrashPolicy, trashZtoFinalBlock } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { dbOp, dbOpStalled } from '../services/network';
import { showToast } from '../ui/toast';
import { captureZtoSession, loadZtoPickupStatusOnce, getZtoPickupVerdict, ztoVerdictCandidate } from '../services/zto-verdicts';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import { trashRetentionMs } from '../domain/trash-reason';
import { failureOf } from '../core/check';

export type ZtoReturnedEntry = { barcode?: unknown; at?: unknown; leftAt?: unknown; problemAt?: unknown; misplaced?: unknown; sentOut?: unknown; sentUnverified?: unknown } | null | undefined;
export type ZtoReturnedMark = { at: number; noted: number; notedPending?: boolean; kind: string };
type ZtoFinalWish = { signed?: number; signedExact?: boolean; returned?: number; misplaced?: boolean; sentOut?: number };
type ZtoFinalWishes = Record<string, ZtoFinalWish>;
type ZtoFinalTarget = { path: `zoew_recently_deleted_cod_dod/${string}` | `zoew_scan_history_cod_dod/${string}`; wanted: ZtoFinalWishes; trash: boolean };
type MarkedRow = DeletedParcelRow | null | undefined;
type MarkedBarcode = ParcelBarcode | null | undefined;
type RowBirth = Pick<ParcelRow, 'createdAt'> | null | undefined;
type MarkFailure = { code?: unknown; message?: unknown };

export const ZTO_FINAL_SCHEDULE_MS = 2000;

export const ZTO_FINAL_SWEEP_BATCH = 20;

export const ZTO_FINAL_FAIL_RETRY_MS = 5 * 60 * 1000;

export const ZTO_FINAL_REFUSED_RETRY_MS = 30 * 60 * 1000;

export const ZTO_FINAL_RETURNED_TTL_MS = 3 * 24 * 60 * 60 * 1000;

export const ZTO_FINAL_RETURNED_MAX = 2000;

export const ZTO_SIGNED_REOPEN_PART_TEXT = ' បើក barcode ដែលមិនទាន់ Sign តាម «កញ្ចប់សរុប»។';

export const ZTO_RESTORE_BLOCK_TEXT = {
    'decision-signed': '🔒 ZTO បានហាមស្តារកញ្ចប់នេះ — មិនអាចស្តារបានទេ។',
    palm: '🔒 កញ្ចប់ដែលសម្អាតក្រោយ Sign ក្នុង ZTO Login មិនអាចស្តារបានទេ។',
    returned: '🔒 កញ្ចប់នេះ ZTO ស្កេនត្រឡប់រួច ហើយត្រូវត្រឡប់ទៅសាខាកណ្តាល — មិនអាចស្តារបានទេ។',
    signed: '🔒 កញ្ចប់នេះ Sign ក្នុង ZTO រួច — មិនអាចស្តារបានទេ។'
};

export const ztoReturnedEvidence = new Map<string, ZtoReturnedMark>();

export const ztoReturnsOwed = new Map<string, { entry: ZtoReturnedEntry; noted: number; db: unknown }>();

export const ztoFinalFailedAt = new Map<string, number>();

let ztoFinalRun: object | null = null;

function permissionRefused(e: unknown) {
    return /permission/i.test(String((e && (failureOf(e).code || (e as MarkFailure).message)) || e));
}

export function barcodeVerdictSigned(barcode: MarkedBarcode, item?: MarkedRow) {
    if (!barcode || !barcode.code) return false;
    loadZtoPickupStatusOnce();
    const verdict = getZtoPickupVerdict(barcode.code, ztoVerdictCandidate(item, barcode));
    return !!verdict && verdict.closed === true;
}

export function barcodeSignedInZto(barcode: MarkedBarcode, item?: MarkedRow) {
    return barcodeZtoSigned(barcode) || (!!barcode && barcode.isClosed === true && barcodeVerdictSigned(barcode, item));
}

export function itemReopenLockedByZto(item: MarkedRow) {
    return !!item && item.isClosed === true && Array.isArray(item.barcodes) && item.barcodes.some((b) => barcodeSignedInZto(b, item));
}

export function explainZtoReopenLock(itemId?: string) {
    const item = dataState.scanHistory.find((i) => i.id === itemId);
    const open = item && Array.isArray(item.barcodes) && item.barcodes.some((b) => b && b.isClosed && !barcodeSignedInZto(b, item));
    showToast(ZTO_SIGNED_REOPEN_TEXT + (open ? ZTO_SIGNED_REOPEN_PART_TEXT : ''));
}

export function trashZtoTerminalDecision(item: MarkedRow): 'signed' | 'returned' | '' {
    const decision = item?.ztoTerminalDecision;
    if (decision !== 'signed' && decision !== 'returned') return '';
    return decision === 'signed' || item?.restoreBlocked === true || barcodeEntriesOf(item?.barcodes).some(({ barcode }) => barcodeZtoSigned(barcode))
        ? 'signed' : 'returned';
}

export function trashZtoStatusEnrichment(item: MarkedRow) {
    if (!item || item.trashMode !== 'palm' && item.trashMode !== 'cookie' || !serverClockIsTrustworthy()
        || typeof navigator !== 'undefined' && navigator.onLine === false || shopScopePending()
        || item.restoreClaim || item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item)) return false;
    const deletedAt = Number(item.deletedAt), now = getServerNow();
    return Number.isSafeInteger(deletedAt) && deletedAt > 0 && deletedAt <= now && now - deletedAt <= trashRetentionMs(item);
}

export function trashRestoreBlockOf(item: MarkedRow, _evidenceOnly?: boolean) {
    const stamped = trashZtoFinalBlock(item);
    if (stamped && (stamped !== 'returned' || item?.restoreBlocked === true)) return stamped;
    const barcodes = barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode).filter(Boolean);
    if (barcodes.some((b) => barcodeVerdictSigned(b, item))) return 'signed';
    const decision = trashZtoTerminalDecision(item);
    if (decision) return decision;
    if (trashItemLeftBranch(item)) return '';
    if ((item?.trashMode === 'palm' || item?.trashMode === 'cookie') && barcodes.some((b) => Number.isSafeInteger(b.ztoReturnedAt) && b.ztoReturnedAt > 0
        && b.ztoReturnedAt >= barcodeReturnBasis(b, item?.createdAt)
        && b.ztoReturnedAt > Math.max(Number(b.ztoSentOutAt) || 0, Number(b.ztoMisplacedAt) || 0))) return 'returned';
    if (stamped) return stamped;
    if (!barcodes.length) return '';
    if (barcodes.some((b) => {
        const evidence = barcodeReturnedEvidence(b, item);
        return !!evidence && evidence.kind === 'returned';
    })) return 'returned';
    return '';
}

function barcodeReturnedEvidence(barcode: MarkedBarcode, item?: RowBirth) {
    const evidence = barcode?.code ? ztoReturnedEvidence.get(pickupBarcodeKey(barcode.code)) : null;
    return evidence && evidence.at >= barcodeReturnBasis(barcode, item?.createdAt) ? evidence : null;
}

export function barcodeZtoLeftKind(barcode: MarkedBarcode, item?: RowBirth) {
    if (!barcode) return '';
    const evidence = barcodeReturnedEvidence(barcode, item);
    if (evidence && evidence.kind !== 'returned') return evidence.kind;
    if (evidence && evidence.at >= Math.max(Number(barcode.ztoSentOutAt) || 0, Number(barcode.ztoMisplacedAt) || 0)) return '';
    if (Number.isSafeInteger(barcode.ztoReturnedAt) && barcode.ztoReturnedAt > 0
        && barcode.ztoReturnedAt >= barcodeReturnBasis(barcode, item?.createdAt)
        && barcode.ztoReturnedAt > Math.max(Number(barcode.ztoSentOutAt) || 0, Number(barcode.ztoMisplacedAt) || 0)) return '';
    if (barcodeZtoSentOut(barcode)) return 'sent';
    return barcodeZtoMisplaced(barcode) ? 'misplaced' : '';
}

export function barcodeMisplacedInZto(barcode: MarkedBarcode, item?: RowBirth) {
    return barcodeZtoLeftKind(barcode, item) === 'misplaced';
}

export function barcodeSentOutInZto(barcode: MarkedBarcode, item?: RowBirth) {
    return barcodeZtoLeftKind(barcode, item) === 'sent';
}

function trashReturnedEvery(item: MarkedRow, test: (barcode: ParcelBarcode, item?: RowBirth) => boolean) {
    const barcodes = item && item.trashReason === 'returned' ? barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode).filter(Boolean) : [];
    return barcodes.length > 0 && barcodes.every((barcode) => test(barcode, item));
}

export function trashItemMisplaced(item: MarkedRow) {
    return trashReturnedEvery(item, barcodeMisplacedInZto);
}

export function trashItemSentOut(item: MarkedRow) {
    return trashReturnedEvery(item, barcodeSentOutInZto);
}

export function trashItemLeftBranch(item: MarkedRow) {
    return trashReturnedEvery(item, (b, parent) => !!barcodeZtoLeftKind(b, parent));
}

export function explainZtoRestoreBlock(reason: string) {
    showToast(ZTO_RESTORE_BLOCK_TEXT[reason as keyof typeof ZTO_RESTORE_BLOCK_TEXT] || ZTO_RESTORE_BLOCK_TEXT.signed);
}

export function pruneZtoReturnedEvidence() {
    const clock = captureClockOperation();
    const now = getServerNow();
    ztoReturnedEvidence.forEach((entry, key) => {
        if (!clock.current()) return;
        if (entry.notedPending === true) {
            entry.noted = now;
            delete entry.notedPending;
        }
        const noted = typeof entry.noted === 'number' && isFinite(entry.noted) ? entry.noted : entry.at;
        if (!(now - noted <= ZTO_FINAL_RETURNED_TTL_MS)) ztoReturnedEvidence.delete(key);
    });
    while (ztoReturnedEvidence.size > ZTO_FINAL_RETURNED_MAX) {
        const oldest = ztoReturnedEvidence.keys().next();
        if (oldest.done) break;
        ztoReturnedEvidence.delete(oldest.value);
    }
}

export function noteZtoReturnedEvidence(code: unknown, at: unknown, kind = 'returned') {
    const key = pickupBarcodeKey(code);
    if (!key || typeof at !== 'number' || !isFinite(at) || at <= 0) return;
    const prior = ztoReturnedEvidence.get(key);
    if (prior && prior.at > at) return;
    ztoReturnedEvidence.delete(key);
    const noted = getServerNow();
    ztoReturnedEvidence.set(key, { at: at, noted, ...(serverClockIsTrustworthy() ? {} : { notedPending: true }), kind: kind === 'misplaced' || kind === 'sent' || kind === 'left' ? kind : 'returned' });
    pruneZtoReturnedEvidence();
}

export function applyZtoFinalMarks<T extends DeletedParcelRow>(current: T | null | undefined, wanted: ZtoFinalWishes, trash: boolean): T | undefined {
    if (!current || typeof current !== 'object') return undefined;
    if (!trash && rowOperationActive(current)) return undefined;
    if (trash ? !!current.restoreClaim : (itemHasRestoreMarkers(current) || !!current.clearClaim)) return undefined;
    const terminalDecision = trash && !!trashZtoTerminalDecision(current);
    const statusSource = trash && (terminalDecision || current.trashMode === 'palm' || current.trashMode === 'cookie');
    if (!statusSource) normalizeBarcodesOf(current);
    const barcodes = statusSource ? barcodeEntriesOf(current.barcodes).map(({ barcode }) => barcode)
        .filter((barcode) => barcode && typeof barcode === 'object') : current.barcodes;
    if (!Array.isArray(barcodes) || !barcodes.length) return undefined;
    const returnMarks = trash && (current.trashReason === 'returned' || terminalDecision || trashZtoStatusEnrichment(current));
    let changed = false;
    barcodes.forEach((b) => {
        if (!b || typeof b !== 'object') return;
        const want = wanted[pickupBarcodeKey(b.code)];
        if (!want) return;
        if (want.signed && (!terminalDecision || want.signedExact === true && Number.isSafeInteger(want.signed)
            && want.signed <= getServerNow() && want.signed <= 9007199254740990 && want.signed >= barcodeReturnBasis(b, current.createdAt)) && (trash || b.isClosed === true) && (!barcodeZtoSigned(b) || want.signedExact === true && b.ztoSignedExact !== true)
            && want.signed >= barcodeSignBasis(b, current)) {
            b.ztoSignedAt = want.signed;
            if (want.signedExact === true) b.ztoSignedExact = true;
            changed = true;
        }
        const priorNonReturn = Math.max(barcodeZtoMisplaced(b) ? Number(b.ztoMisplacedAt) : 0, barcodeZtoSentOut(b) ? Number(b.ztoSentOutAt) : 0);
        const canUpdateReturned = !barcodeZtoReturned(b)
            || !want.misplaced && priorNonReturn > 0 && Number(b.ztoReturnedAt) <= priorNonReturn && Number(want.returned) > priorNonReturn;
        if (want.returned && returnMarks && (!statusSource || Number.isSafeInteger(want.returned) && want.returned <= getServerNow() && want.returned <= 9007199254740990) && canUpdateReturned
            && want.returned >= barcodeReturnBasis(b, current.createdAt)) {
            b.ztoReturnedAt = want.returned;
            changed = true;
        }
        if (want.misplaced && want.returned && returnMarks && (!statusSource || Number.isSafeInteger(want.returned) && want.returned <= getServerNow() && want.returned <= 9007199254740990) && !barcodeZtoMisplaced(b)
            && want.returned >= barcodeReturnBasis(b, current.createdAt)) {
            b.ztoMisplacedAt = want.returned;
            changed = true;
        }
        if (want.sentOut && returnMarks && (!statusSource || Number.isSafeInteger(want.sentOut) && want.sentOut <= getServerNow() && want.sentOut <= 9007199254740990) && !barcodeZtoSentOut(b)
            && want.sentOut >= barcodeReturnBasis(b, current.createdAt)) {
            b.ztoSentOutAt = want.sentOut;
            changed = true;
        }
    });
    if (trash && (current.trashMode === 'palm' && current.trashReason === 'pickup' || barcodes.some(barcodeZtoSigned)) && current.restoreBlocked !== true) {
        if (statusSource) current.restoreBlocked = true;
        else stampTrashPolicy(current, current.trashMode || 'local');
        changed = true;
    }
    return changed ? current : undefined;
}

export function collectZtoFinalTargets() {
    if (!serverClockIsTrustworthy()) return [];
    loadZtoPickupStatusOnce();
    pruneZtoReturnedEvidence();
    const signedAt = getServerNow();
    const out: ZtoFinalTarget[] = [];
    const scan = (list: DeletedParcelRow[], trash: boolean) => {
        (Array.isArray(list) ? list : []).forEach((item) => {
            if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(item.id) || !Array.isArray(item.barcodes)) return;
            if (trash ? item.restoreClaim : (item.clearClaim || itemHasRestoreMarkers(item))) return;
            const path = (trash ? 'zoew_recently_deleted_cod_dod/' : 'zoew_scan_history_cod_dod/') + item.id as ZtoFinalTarget['path'];
            if (elapsedSince(Number(ztoFinalFailedAt.get(path))) < ZTO_FINAL_FAIL_RETRY_MS) return;
            const wanted: ZtoFinalWishes = {};
            const terminalDecision = trash && !!trashZtoTerminalDecision(item);
            let any = trash && item.restoreBlocked !== true && (item.trashMode === 'palm' && item.trashReason === 'pickup' || item.barcodes.some(barcodeZtoSigned));
            item.barcodes.forEach((b) => {
                const key = b && b.code ? pickupBarcodeKey(b.code) : '';
                if (!key) return;
                const want: ZtoFinalWish = {};
                const verdict = getZtoPickupVerdict(b.code, ztoVerdictCandidate(item, b));
                const needsSignTime = !barcodeZtoSigned(b) || verdict?.signedAtExact === true && b.ztoSignedExact !== true;
                if ((trash || b.isClosed === true) && needsSignTime && barcodeVerdictSigned(b, item)
                    && (!terminalDecision || verdict?.signedAtExact === true && Number.isSafeInteger(verdict.signedAt) && verdict.signedAt > 0
                        && verdict.signedAt <= signedAt && verdict.signedAt <= 9007199254740990 && verdict.signedAt >= barcodeReturnBasis(b, item.createdAt))) {
                    const actual = verdict?.signedAt;
                    want.signed = Number.isFinite(actual) && actual > 0 && actual <= signedAt ? actual : signedAt;
                    if (verdict?.signedAtExact === true && want.signed === actual) want.signedExact = true;
                }
                const statusSource = trash && (terminalDecision || item.trashMode === 'palm' || item.trashMode === 'cookie');
                const observed = trash && (item.trashReason === 'returned' || terminalDecision || trashZtoStatusEnrichment(item)) ? barcodeReturnedEvidence(b, item) : null;
                const evidence = observed && (!statusSource || Number.isSafeInteger(observed.at) && observed.at <= signedAt && observed.at <= 9007199254740990) ? observed : null;
                if (evidence && evidence.kind === 'sent') {
                    if (!barcodeZtoSentOut(b)) want.sentOut = evidence.at;
                } else if (evidence && evidence.kind !== 'left') {
                    const stampMisplaced = evidence.kind === 'misplaced' && !barcodeZtoMisplaced(b);
                    const priorNonReturn = Math.max(barcodeZtoMisplaced(b) ? Number(b.ztoMisplacedAt) : 0, barcodeZtoSentOut(b) ? Number(b.ztoSentOutAt) : 0);
                    const advanceReturn = evidence.kind === 'returned' && (!barcodeZtoReturned(b)
                        || priorNonReturn > 0 && Number(b.ztoReturnedAt) <= priorNonReturn && evidence.at > priorNonReturn);
                    if (!barcodeZtoReturned(b) || stampMisplaced || advanceReturn) {
                        want.returned = evidence.at;
                        if (stampMisplaced) want.misplaced = true;
                    }
                }
                if (!want.signed && !want.returned && !want.sentOut) return;
                wanted[key] = want;
                any = true;
            });
            if (any) out.push({ path: path, wanted: wanted, trash: trash });
        });
    };
    scan(dataState.scanHistory, false);
    scan(dataState.deletedItems, true);
    return out;
}

export async function syncZtoFinalMarks() {
    const api = firebaseState.fb;
    const targetDb = firebaseState.db;
    if (!api || !targetDb || typeof api.runTransaction !== 'function' || typeof api.ref !== 'function') return 0;
    if (ztoState.ztoFinalInFlight || shopScopePending()) return 0;
    if (ztoState.ztoFinalRefusedDb === targetDb && elapsedSince(ztoState.ztoFinalRefusedAt) < ZTO_FINAL_REFUSED_RETRY_MS) return 0;
    const clock = captureClockOperation();
    if (!clock.current()) return 0;
    const targets = collectZtoFinalTargets().slice(0, ZTO_FINAL_SWEEP_BATCH);
    if (!targets.length) return 0;
    const session = captureZtoSession();
    const owner = {};
    ztoFinalRun = owner;
    const current = () => ztoFinalRun === owner && session.current() && clock.current();
    ztoState.ztoFinalInFlight = true;
    let written = 0;
    let refused = 0;
    let tried = 0;
    try {
        for (const target of targets) {
            if (!current()) return written;
            tried++;
            let result = null;
            const write = (wish: ZtoFinalWishes) => dbOp(api.runTransaction(api.ref(targetDb, target.path),
                (snapshotItem) => current() ? applyZtoFinalMarks(snapshotItem, wish, target.trash) : undefined), 'ZTO final mark write stalled');
            try {
                result = await write(target.wanted);
            } catch (e) {
                if (!current()) return written;
                ztoFinalFailedAt.set(target.path, Date.now());
                if (dbOpStalled(e)) return written;
                if (permissionRefused(e)) refused++;
                continue;
            }
            if (!current()) return written;
            if (result && result.committed) written++;
            else ztoFinalFailedAt.set(target.path, Date.now());
        }
        if (!written && refused && refused === tried) {
            ztoState.ztoFinalRefusedDb = targetDb;
            ztoState.ztoFinalRefusedAt = Date.now();
        }
        return written;
    } finally {
        if (ztoFinalRun === owner) {
            ztoFinalRun = null;
            ztoState.ztoFinalInFlight = false;
        }
    }
}

export function scheduleZtoFinalMarks() {
    if (ztoState.ztoFinalTimer) return;
    ztoState.ztoFinalTimer = setTimeout(() => {
        ztoState.ztoFinalTimer = null;
        syncZtoFinalMarks().catch(() => 0);
    }, ZTO_FINAL_SCHEDULE_MS);
}

export function resetZtoFinalMarks() {
    ztoFinalRun = null;
    ztoState.ztoFinalInFlight = false;
    clearTimeout(ztoState.ztoFinalTimer);
    ztoState.ztoFinalTimer = null;
    ztoState.ztoFinalRefusedDb = null;
    ztoState.ztoFinalRefusedAt = 0;
    ztoReturnedEvidence.clear();
    ztoReturnsOwed.clear();
    ztoFinalFailedAt.clear();
}
