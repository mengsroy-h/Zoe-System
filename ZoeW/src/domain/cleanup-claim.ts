import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { rowOperationActive } from '../services/row-operation-lock';
import { firebaseState } from '../core/state';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds, getServerNow } from '../core/clock';
import { barcodeAbandonIsRipe, barcodeCloseIsRipe, barcodeEntriesOf, barcodeReturnCounts, cloneRestoreItem, itemHasRestoreMarkers, normalizeBarcodesOf, parseTimestampFromId, recalcItemMoneyFromBarcodes, settleRowCloseState, stampTrashPolicy, stripHistoryOnlyMarkers, stripTrashClaim } from './barcode';
import { collectedDayOfStamp, collectedMarkValueOf, collectedRetentionCutoffKey } from './collected';
import { pickupBarcodeKey } from './pickup-marks';
import { ABANDON_AGE_MS } from './time-limits';
import { dbOp } from '../services/network';
import { trashClaimHeldByOther, trashClaimOwned, trashMoveWitness } from './trash-claim';
import { readRestoreServerNode } from '../services/server-node';
import { getManualZtoTrashMode, getShopZtoTrashMode } from '../services/lookup-mode';
import { barcodeHoldMs } from '../core/app-calls';
import { beginCleanupOperation, patchCleanupJournalEntry } from './cleanup-journal';
import { prepareCleanupClaim, prepareCleanupTrashGeneration, trashPartner } from './cleanup-trash-slot';
import { cleanupAdmissionMatches, cleanupPartialTrashId, cleanupScanDateOf } from './cleanup-row';
import { quietFailure } from '../core/quiet';
import { roundMoney } from '../core/money';
import type { ParcelBarcode, ParcelRow } from './parcel';
import type { ClaimedParcel, ClaimedTrash, CleanupBarcode, CleanupJournalEntry, CleanupOperation, CleanupOptions, CleanupRow, CleanupUpdater } from './cleanup-types';

export type CleanupMove = { trashItem: ClaimedTrash; revenue: { scanDate: string; cod?: number | undefined; dod?: number | undefined; count: number } | null };

export interface CleanupRun {
    readonly id: string;
    readonly reason: string;
    readonly mode: string;
    readonly token: string;
    readonly operation: CleanupOperation | null;
    readonly owner: ReturnType<typeof captureTrashGenerationOwner>;
    readonly db: typeof firebaseState.db;
    readonly clock: ReturnType<typeof captureClockOperation>;
    readonly current: () => boolean;
    readonly returned: Set<unknown> | null;
    readonly returnedAt: Map<unknown, unknown> | null;
    readonly held: Set<unknown> | null;
    readonly collected: Map<string | undefined, string>;
    claiming: boolean;
    whole: ClaimedParcel | null;
    partial: ClaimedParcel | null;
    entry: CleanupJournalEntry | null;
    landed: CleanupMove | null;
}

const cleanupModeNow = (reason: string) => (reason === 'close' ? getShopZtoTrashMode() : getManualZtoTrashMode());

function forgetTaken(run: CleanupRun) {
    run.whole = null;
    run.partial = null;
}

const takenOf = (run: CleanupRun) => run.whole || run.partial;

export function openCleanupRun(id: string, reason: string, opts: CleanupOptions | undefined, clock: CleanupRun['clock'], token: string, mode: string): CleanupRun {
    const operation = beginCleanupOperation(id, token);
    const owner = captureTrashGenerationOwner();
    const cleanupDb = firebaseState.db, cleanupGeneration = firebaseState.authGeneration;
    const returned = reason === 'abandon' && opts && Array.isArray(opts.codes) ? new Set(opts.codes) : null;
    return {
        id, reason, mode, token, operation, owner, db: cleanupDb, clock,
        current: () => trashGenerationOwnerCurrent(owner) && firebaseState.db === cleanupDb && firebaseState.authGeneration === cleanupGeneration,
        returned,
        returnedAt: returned && opts?.returnedAt instanceof Map ? opts.returnedAt : null,
        held: reason === 'abandon' && !returned && opts && Array.isArray(opts.hold) ? new Set(opts.hold) : null,
        collected: new Map(), claiming: true, whole: null, partial: null, entry: null, landed: null
    };
}

export function noteCleanupSessionSwitch(run: CleanupRun, step: string, trashId: string | null | undefined) {
    if (trashId && run.operation) { try { patchCleanupJournalEntry(trashId, { switchReported: true }, run.entry?.trashItem, run.operation.scope); } catch (journalErr) { quietFailure('cleanup', journalErr); } }
    if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Cleanup stopped after a database switch'), { zone: 'money', context: 'claimAndCleanupItem session switch ' + step, itemId: run.id, reason: run.reason });
}

function collectedBasis(item: CleanupRow, barcode: CleanupBarcode) {
    return JSON.stringify([item?.scanDate, item?.createdAt ?? 0, barcode?.code, barcode?.createdAt ?? 0,
        barcode?.scanIntent ?? null, barcode?.restoredAt ?? null, barcode?.closedAt ?? null, barcode?.cod, barcode?.dod, barcode?.isClosed, barcode?.isDeducted ?? false]);
}

export async function proveCleanupCollected(run: CleanupRun) {
    const { owner, db } = run;
    if (!owner || !db || !cleanupClockIsTrustworthy()) return false;
    const source = await readRestoreServerNode(owner.sdk, db, `zoew_scan_history_cod_dod/${run.id}`);
    if (!run.current() || !source || rowOperationActive(source)) return false;
    const bounds = getServerClockBounds();
    if (!bounds) return false;
    const cutoff = collectedRetentionCutoffKey(bounds.lowerMs);
    await dbOp(Promise.all(barcodeEntriesOf(source.barcodes).map(async ({ barcode }) => {
        if (!barcodeCloseIsRipe(barcode, bounds.lowerMs, run.mode)) return;
        const day = collectedDayOfStamp(barcode.closedAt), key = pickupBarcodeKey(barcode.code);
        if (!day || !key) return;
        const basis = collectedBasis(source, barcode);
        if (day < cutoff) { run.collected.set(barcode.code, basis); return; }
        const actual = await readRestoreServerNode(owner.sdk, db, `zoew_daily_collected_cod_dod/${day}/${key}`);
        const expected = collectedMarkValueOf(barcode);
        if (run.current() && actual && typeof actual === 'object' && !Array.isArray(actual)
            && Object.keys(actual).length === 2 && actual.c === expected.c && actual.d === expected.d) run.collected.set(barcode.code, basis);
    })));
    return run.current() && run.collected.size > 0;
}

function claimable(run: CleanupRun, barcode: CleanupBarcode) {
    return run.claiming ? !trashClaimHeldByOther(barcode, run.token, getServerNow()) : trashClaimOwned(barcode, run.token, getServerNow());
}

function closedBarcodeLeaves(run: CleanupRun, item: ParcelRow, barcode: ParcelBarcode, ageNow: number) {
    return barcodeCloseIsRipe(barcode, ageNow, run.mode) && claimable(run, barcode)
        && (run.reason !== 'close' || run.mode !== 'palm' || run.collected.get(barcode.code) === collectedBasis(item, barcode));
}

function returnedBarcodeLeaves(run: CleanupRun, item: ParcelRow, barcode: ParcelBarcode, bornAt: number, ageNow: number) {
    return (run.returned
        ? !!barcode && !barcode.isClosed && run.returned.has(barcode.code) && (!run.returnedAt || barcodeReturnCounts(barcode, item.createdAt, run.returnedAt.get(barcode.code)))
        : barcodeAbandonIsRipe(barcode, bornAt, ageNow, barcodeHoldMs(item, barcode)) && !(run.held && run.held.has(barcode.code))) && claimable(run, barcode);
}

function takeBarcodes(run: CleanupRun, item: ParcelRow, barcodes: ParcelBarcode[], leaving: ParcelBarcode[]) {
    const kept = barcodes.filter((barcode) => !leaving.includes(barcode));
    if (kept.length === 0) {
        run.whole = item as ClaimedParcel;
        return null;
    }
    run.partial = { ...item, barcodes: leaving };
    const updated = { ...item, barcodes: kept };
    updated.count = kept.length;
    recalcItemMoneyFromBarcodes(updated);
    updated.barcode = kept[0]?.code;
    return settleRowCloseState(updated, getServerNow);
}

function selectCleanupRow(run: CleanupRun, currentItem: ParcelRow | null): ParcelRow | null | undefined {
    forgetTaken(run);
    if (!run.clock.current()) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const ageNow = bounds.lowerMs;
    if (!currentItem) return currentItem;
    if (rowOperationActive(currentItem)) return;
    if (currentItem.clearClaim) return currentItem;
    if (itemHasRestoreMarkers(currentItem)) return;
    normalizeBarcodesOf(currentItem);
    const abandon = run.reason === 'abandon';
    const bornAt = currentItem.createdAt || parseTimestampFromId(run.id) || getServerNow();
    if (abandon && (currentItem.isClosed || !run.returned && ageNow - bornAt <= ABANDON_AGE_MS)) return currentItem;
    const { barcodes } = currentItem;
    if (!Array.isArray(barcodes) || !barcodes.length) return currentItem;
    const leaving = barcodes.filter((barcode) => (abandon ? returnedBarcodeLeaves(run, currentItem, barcode, bornAt, ageNow) : closedBarcodeLeaves(run, currentItem, barcode, ageNow)));
    if (leaving.length) return takeBarcodes(run, currentItem, barcodes, leaving);
    return abandon ? currentItem : undefined;
}

export function cleanupCodesToClaim(run: CleanupRun, item: ParcelRow) {
    if (cleanupModeNow(run.reason) !== run.mode) return [];
    run.claiming = true;
    selectCleanupRow(run, JSON.parse(JSON.stringify(item)));
    const taken = takenOf(run);
    forgetTaken(run);
    return taken ? barcodeEntriesOf(taken.barcodes).map(({ barcode }) => barcode.code) : [];
}

function takeClaimedRow(run: CleanupRun, source: ParcelRow, selection: ParcelRow, current: ParcelRow | null) {
    forgetTaken(run);
    if (!run.current()) { noteCleanupSessionSwitch(run, 'claim', run.entry && run.entry.trashItem.id); return; }
    if (!run.clock.current()) return;
    if (cleanupModeNow(run.reason) !== run.mode) return;
    if (!cleanupAdmissionMatches(source, current)) return;
    run.claiming = false;
    let next = selectCleanupRow(run, current);
    const taken = takenOf(run);
    if (taken) {
        if (!cleanupAdmissionMatches(selection, taken)) { forgetTaken(run); return; }
        barcodeEntriesOf(taken.barcodes).forEach(({ barcode }) => stripTrashClaim(barcode));
    }
    const kept = next === undefined ? current : next;
    const ours = kept ? barcodeEntriesOf(kept.barcodes).filter(({ barcode }) => barcode && barcode.trashClaim === run.token) : [];
    if (ours.length) {
        ours.forEach(({ barcode }) => stripTrashClaim(barcode));
        if (next === undefined) next = current;
    }
    return next;
}

export async function prepareCleanupMove(run: CleanupRun, claimed: ParcelRow): Promise<CleanupUpdater | null> {
    const { id, reason, owner } = run;
    if (!owner) return null;
    const source = cloneRestoreItem(claimed);
    run.claiming = false;
    selectCleanupRow(run, cloneRestoreItem(source));
    const selection = cloneRestoreItem(takenOf(run));
    if (!selection) return null;
    const trashId = run.partial ? cleanupPartialTrashId(id, reason, run.partial) : id;
    const trashReason = reason === 'abandon' ? 'returned' : reason === 'remove' ? 'remove' : 'pickup';
    if (!await prepareCleanupTrashGeneration({ ...selection, id: trashId, trashReason }, run.operation, owner) || !run.current() || !run.clock.current()) return null;
    const entry = prepareCleanupClaim(id, reason, run.whole, run.partial, run.mode, run.operation);
    run.entry = entry;
    const updater: CleanupUpdater = (current) => takeClaimedRow(run, source, selection, current);
    updater.txOutcomeWitness = trashMoveWitness(run.token, () => barcodeEntriesOf(takenOf(run)?.barcodes).map(({ barcode }) => barcode));
    updater.txPartner = trashPartner(entry.trashItem.id, () => (run.landed = takenOf(run) ? cleanupMoveOf(run) : null) && run.landed.trashItem);
    return updater;
}

export function cleanupMoveOf(run: CleanupRun): CleanupMove {
    const { id, reason, mode, whole, partial, entry } = run;
    let trashItem: ClaimedTrash;
    let revenue: CleanupMove['revenue'] = null;
    if (partial) {
        const partialIsPickup = reason !== 'abandon';
        trashItem = { ...partial, id: cleanupPartialTrashId(id, reason, partial) };
        trashItem.barcodes = trashItem.barcodes.map(b => partialIsPickup ? ({ ...b, isFromDeletion: true }) : ({ ...b,
            cod: roundMoney(parseFloat(b.cod) || 0),
            dod: roundMoney(parseFloat(b.dod) || 0),
            isDeducted: false, isFromDeletion: false }));
        trashItem.count = trashItem.barcodes.length;
        recalcItemMoneyFromBarcodes(trashItem);
        trashItem.barcode = trashItem.barcodes[0]?.code;
        trashItem.deletedAt = getServerNow();
        if (partialIsPickup) {
            trashItem.isClosed = true;
            trashItem.closedAt = trashItem.barcodes.reduce((latest, b) => Math.max(latest, parseFloat(b.closedAt) || 0), 0) || getServerNow();
            trashItem.isFromDeletion = true;
            trashItem.trashReason = 'pickup';
        } else {
            trashItem.isClosed = false;
            delete trashItem.closedAt;
            trashItem.isFromDeletion = false;
            trashItem.trashReason = 'returned';
            revenue = { scanDate: cleanupScanDateOf(trashItem), cod: trashItem.cod, dod: trashItem.dod, count: trashItem.count };
        }
    } else {
        trashItem = { ...whole, id } as ClaimedTrash;
        trashItem.deletedAt = getServerNow();

        if (reason === 'abandon') {
            trashItem.isFromDeletion = false;
            trashItem.trashReason = 'returned';
            trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b,
                cod: roundMoney(parseFloat(b.cod) || 0),
                dod: roundMoney(parseFloat(b.dod) || 0),
                isDeducted: false, isFromDeletion: false }));
            recalcItemMoneyFromBarcodes(trashItem);
            revenue = { scanDate: cleanupScanDateOf(trashItem), cod: roundMoney(parseFloat(trashItem.cod) || 0),
                dod: roundMoney(parseFloat(trashItem.dod) || 0), count: trashItem.barcodes.length };
        } else {
            trashItem.isFromDeletion = true;
            trashItem.trashReason = 'pickup';
            trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b, isFromDeletion: true }));
        }
    }

    stripHistoryOnlyMarkers(trashItem);
    if (entry) { trashItem.id = entry.trashItem.id; trashItem.deletedAt = entry.trashItem.deletedAt; trashItem.trashGeneration = entry.trashItem.trashGeneration; }
    stampTrashPolicy(trashItem, entry?.trashItem.trashMode || mode);
    return { trashItem, revenue };
}
