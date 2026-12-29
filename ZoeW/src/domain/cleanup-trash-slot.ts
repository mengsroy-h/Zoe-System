import type { DeletedParcelRow, ParcelRow } from './parcel';
import { firebaseState } from '../core/state';
import type { BackendTransactionResult } from '../services/backend-types';
import { dbOp, dbOpStalled, retryAsync, armLateCommit } from '../services/network';
import type { CleanupFailure, CleanupTrash, CleanupCurrent, CleanupRow, CleanupOwner, CleanupJournalRecord, CleanupRestoreProof, CleanupSlotPlan, CleanupOperation, CleanupJournalEntry } from './cleanup-types';
import { rowOperationActive } from '../services/row-operation-lock';
import { normalizeBarcodesOf, cloneRestoreItem, barcodeEntriesOf, stripTrashClaim, ensureBarcodeArrayForItem, recalcItemMoneyFromBarcodes, settleRowCloseState, itemHasRestoreMarkers, settleRemovedRow, stripHistoryOnlyMarkers, stampTrashPolicy } from './barcode';
import { getServerNow, captureClockOperation } from '../core/clock';
import { captureConnectionOperation } from '../services/connection-flow';
import { markCleanupJournalLive, cleanupJournalLive, releaseCleanupJournalLive, clearCleanupJournalEntry, CLEANUP_STAGE_FLIP, CLEANUP_STAGE_LEDGER, CLEANUP_LEDGER_KEYED, CLEANUP_STAGE_SLOT, noteCleanupJournalEntry, readCleanupJournal, cleanupJournalScope } from './cleanup-journal';
import { trashGenerationOf, trashSourceUnconsumed, trashConsumptionValid, trashConsumptionSame } from './trash-generation';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent, readTrashConsumption, allocateTrashGeneration } from '../services/trash-generation';
import { readRestoreServerNode } from '../services/server-node';
import type { TrashConsumption } from './trash-generation';
import { ledgerMonthTrimmed } from './ledger';
import type { LedgerDeductionRecord, PickupContext } from './statistics';
import { transactionOutcomeUnknown } from '../services/tx-outcome';
import { getManualZtoTrashMode } from '../services/lookup-mode';
import { pickupContextIsCurrent } from './pickup';
import { trashSlotSharesClaim, cleanupTrashLifecycleMatches, cleanupPartialTrashId, cleanupTrashCodes, cleanupScanDateOf, cleanupDropsMirror } from './cleanup-row';

export async function restoreClaimedItemToScanHistory(id: string, claimedWhole: DeletedParcelRow | null, claimedPartial: DeletedParcelRow | null) {
    const restoreDb = firebaseState.db;
    const restoreGeneration = firebaseState.authGeneration;
    const liveSdk = () => {
        const sdk = firebaseState.fb;
        if (!sdk) throw new TypeError('CLEANUP_RESTORE_BACKEND_MISSING');
        return sdk;
    };
    if (!restoreDb) throw new TypeError('CLEANUP_RESTORE_BACKEND_MISSING');
    const itemRef = liveSdk().ref<ParcelRow>(restoreDb, `zoew_scan_history_cod_dod/${id}`);
    let clearClaimBlocked = false;
    const watched = (putBack: Promise<BackendTransactionResult<ParcelRow>>) => dbOp(putBack).catch((error: CleanupFailure) => {
        throw dbOpStalled(error) ? Object.assign(new Error('Database operation stalled'), { noRetry: true, putBack }) : error;
    });
    return retryAsync(() => (firebaseState.db !== restoreDb || firebaseState.authGeneration !== restoreGeneration
        ? Promise.reject(Object.assign(new Error('Restore session changed'), { noRetry: true }))
        : watched(liveSdk().runTransaction(itemRef, (currentItem) => {
        clearClaimBlocked = false;
        if (currentItem && (currentItem.clearClaim || rowOperationActive(currentItem))) {
            clearClaimBlocked = true;
            return;
        }
        normalizeBarcodesOf(currentItem);
        if (claimedWhole && !currentItem) {
            const updated = cloneRestoreItem(claimedWhole);
            barcodeEntriesOf(updated.barcodes).forEach(({ barcode }) => stripTrashClaim(barcode));
            delete updated.trashGeneration;
            delete updated.restoreClaim;
            delete updated.restoreClaimId;
            delete updated.restoreClaimToken;
            delete updated.restoreAddedCodes;
            return updated;
        }
        const source = claimedWhole ? cloneRestoreItem(claimedWhole) : claimedPartial;
        if (claimedWhole) ensureBarcodeArrayForItem(source);
        if (!source) throw new TypeError('CLEANUP_RESTORE_ROW_MISSING');
        const reclaimed = barcodeEntriesOf(source.barcodes).map(({ barcode }) => { const { isDeducted, ...rest } = barcode; return stripTrashClaim(rest); });
        if (!reclaimed.length) return currentItem;
        const base: DeletedParcelRow = currentItem || { ...claimedPartial, barcodes: [] };
        if (!currentItem) {
            delete base.restoreClaim;
            delete base.restoreClaimId;
            delete base.restoreClaimToken;
            delete base.restoreAddedCodes;
        }
        const existingCodes = new Set((base.barcodes || []).map(b => b.code));
        const merged = [...(base.barcodes || []), ...reclaimed.filter(b => !existingCodes.has(b.code))];
        const updated = { ...base, barcodes: merged };
        delete updated.trashGeneration;
        updated.count = merged.length;
        recalcItemMoneyFromBarcodes(updated);
        updated.barcode = merged[0] ? merged[0].code : updated.barcode;
        return settleRowCloseState(updated, getServerNow);
    }))), 3, 1500, captureConnectionOperation()).then((result) => {
        if (clearClaimBlocked || !result || !result.committed) throw new Error('CLEAR_HISTORY_IN_PROGRESS');
        return result;
    });
}

export function awaitReturnedItem(error: CleanupFailure, trashItem: CleanupTrash, isCurrent: CleanupCurrent, onReturned: () => void, label: string): boolean {
    const putBack = error?.putBack;
    if (!putBack || !isCurrent()) return false;
    markCleanupJournalLive(trashItem.id);
    const live = cleanupJournalLive.get(trashItem.id), holder = {};
    live?.operations.add(holder);
    const release = () => releaseCleanupJournalLive(trashItem.id, live, holder);
    return armLateCommit(putBack, () => {
        try {
            if (!isCurrent()) return;
            clearCleanupJournalEntry(trashItem.id, trashItem);
            onReturned();
        } finally {
            release();
        }
    }, (lateErr: CleanupFailure) => {
        release();
        if (lateErr && window.ZoeErrors) window.ZoeErrors.capture(lateErr, { zone: 'money', context: label + ' late put-back failed', itemId: trashItem.id });
    }, label);
}

export async function cleanupTrashSlotAdmission(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner(), requireSource = false): Promise<'ok' | 'held' | 'unreadable'> {
    if (!owner || !trashGenerationOwnerCurrent(owner)) return 'held';
    const lost = (result: { ok: boolean; unreadable?: boolean }) => (!result.ok && result.unreadable === true && trashGenerationOwnerCurrent(owner) ? 'unreadable' : 'held');
    const consumption = await readTrashConsumption(trashItem?.id, owner);
    if (!consumption.ok) return lost(consumption);
    if (!trashSourceUnconsumed(trashItem, consumption.value)) return 'held';
    let source;
    try {
        source = await readRestoreServerNode(owner.sdk, owner.db, `zoew_recently_deleted_cod_dod/${trashItem.id}`);
    } catch (error) { return trashGenerationOwnerCurrent(owner) ? 'unreadable' : 'held'; }
    try {
        if (!trashGenerationOwnerCurrent(owner) || !(source === null && !requireSource && trashGenerationOf(trashItem) !== 0 || cleanupTrashLifecycleMatches(source, trashItem)
            && !rowOperationActive(source) && !(['restoreClaim', 'restoreClaimId', 'restoreClaimToken'] as const).some(key => (source as DeletedParcelRow)[key] !== undefined && (source as DeletedParcelRow)[key] !== null))) return 'held';
    } catch (error) { return 'held'; }
    const confirmed = await readTrashConsumption(trashItem.id, owner);
    if (!confirmed.ok) return lost(confirmed);
    return trashGenerationOwnerCurrent(owner) && trashSourceUnconsumed(trashItem, confirmed.value) ? 'ok' : 'held';
}

export async function cleanupTrashUnconsumed(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner(), requireSource = false) {
    return await cleanupTrashSlotAdmission(trashItem, owner, requireSource) === 'ok';
}

export async function cleanupTrashPurged(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner()) {
    if (!owner || !trashGenerationOwnerCurrent(owner)) return false;
    const consumption = await readTrashConsumption(trashItem?.id, owner);
    const receipt = consumption.ok ? consumption.value : null;
    return trashGenerationOwnerCurrent(owner) && trashConsumptionValid(receipt) && receipt.kind === 'purge' && receipt.sourceId === trashItem.id
        && receipt.generation === trashGenerationOf(trashItem) && receipt.deletedAt === trashItem.deletedAt;
}

export async function cleanupTrashRestored(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner()) {
    if (!owner || !trashGenerationOwnerCurrent(owner)) return false;
    const consumption = await readTrashConsumption(trashItem?.id, owner);
    const receipt = consumption.ok ? consumption.value : null;
    return trashGenerationOwnerCurrent(owner) && trashConsumptionValid(receipt) && receipt.kind === 'restore' && receipt.sourceId === trashItem.id
        && receipt.generation === trashGenerationOf(trashItem) && receipt.deletedAt === trashItem.deletedAt && receipt.rowBirth === (trashItem.createdAt ?? 0);
}

export async function cleanupCollectedRestoreProven(trashItem: CleanupTrash | null | undefined, owner: CleanupOwner, expectedReceipt?: TrashConsumption, entry?: CleanupJournalRecord): Promise<CleanupRestoreProof | false> {
    const generation = trashGenerationOf(trashItem);
    if (!owner || !trashItem || generation === null || !trashGenerationOwnerCurrent(owner)) return false;
    const result = await readTrashConsumption(trashItem.id, owner);
    const receipt = result.ok ? result.value : null;
    if (!receipt || receipt.kind !== 'restore' || receipt.generation !== generation
        || receipt.deletedAt !== trashItem.deletedAt || receipt.rowBirth !== (trashItem.createdAt ?? 0)
        || expectedReceipt && !trashConsumptionSame(expectedReceipt, receipt)) return false;
    try {
        const source = await readRestoreServerNode(owner.sdk, owner.db, `zoew_recently_deleted_cod_dod/${trashItem.id}`);
        const history = await readRestoreServerNode(owner.sdk, owner.db, 'zoew_scan_history_cod_dod');
        const target = receipt.targetId !== undefined && history && typeof history === 'object' && !Array.isArray(history) ? history[receipt.targetId] : null;
        if (!trashGenerationOwnerCurrent(owner) || source !== null || !target || rowOperationActive(target)
            || ['clearClaim', 'restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes'].some(key => Object.prototype.hasOwnProperty.call(target, key))
            || itemHasRestoreMarkers(target)) return false;
        const expected = barcodeEntriesOf(trashItem.barcodes).map(({ barcode }) => barcode);
        const actual = barcodeEntriesOf(target.barcodes).map(({ barcode }) => barcode);
        if (!expected.length || generation === 0 && expected.some(barcode => !Number.isSafeInteger(barcode.createdAt) || (barcode.createdAt ?? 0) <= 0) || !expected.every(barcode => {
            const matches = actual.filter(candidate => candidate?.code === barcode?.code);
            const holders = Object.values(history as Record<string, CleanupRow>).flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode)).filter(candidate => candidate?.code === barcode?.code);
            return holders.length === 1 && matches.length === 1 && (matches[0].createdAt ?? 0) === (barcode.createdAt ?? 0)
                && (matches[0].scanIntent ?? null) === (barcode.scanIntent ?? null)
                && matches[0].isDeducted !== true && !['trashClaim', 'trashClaimAt'].some(key => Object.prototype.hasOwnProperty.call(matches[0], key));
        })) return false;
        if (entry && (entry.stage === CLEANUP_STAGE_FLIP || entry.stage === CLEANUP_STAGE_LEDGER || generation === 0 && entry.revenue)) {
            const day = trashItem.scanDate, month = typeof day === 'string' ? day.substring(0, 7) : '';
            if (entry.ledger !== CLEANUP_LEDGER_KEYED || !entry.revenue || entry.revenue.scanDate !== day || !/^\d{4}-\d{2}-\d{2}$/.test(day)
                || expected.some(barcode => !Number.isSafeInteger(barcode.createdAt) || (barcode.createdAt ?? 0) <= 0)) return false;
            const records = await Promise.all([
                readRestoreServerNode(owner.sdk, owner.db, `zoew_daily_revenue_cod_dod/${day}`),
                readRestoreServerNode(owner.sdk, owner.db, `zoew_monthly_revenue_cod_dod/${month}`)
            ]);
            const trimmed = records[1] === null && ledgerMonthTrimmed(await readRestoreServerNode(owner.sdk, owner.db, 'zoew_monthly_revenue_cod_dod'), month);
            if (!trashGenerationOwnerCurrent(owner) || !records.every((record, index) => {
                if (index === 1 && trimmed) return true;
                const proof = record?.ded?.[trashItem.id] as Partial<LedgerDeductionRecord> | undefined;
                return proof && typeof proof === 'object' && !Array.isArray(proof) && proof.at === trashItem.deletedAt && proof.back === true
                    && (['cod', 'dod', 'count'] as const).every(key => typeof proof[key] === 'number' && Number.isFinite(proof[key]) && (proof[key] as number) >= 0);
            })) return false;
        }
        const confirmed = await readTrashConsumption(trashItem.id, owner);
        return confirmed.ok && trashGenerationOwnerCurrent(owner) && trashConsumptionSame(receipt, confirmed.value) ? { receipt, history } as CleanupRestoreProof : false;
    } catch (error) { return false; }
}

export async function prepareCleanupTrashGeneration(trashItem: CleanupTrash, operation: CleanupSlotPlan | null | undefined, owner: CleanupOwner = captureTrashGenerationOwner()) {
    if (!owner || !operation || !trashGenerationOwnerCurrent(owner)) return false;
    const clock = operation.clock || captureClockOperation();
    if (!clock.current()) return false;
    const readSlot = async (id: string) => {
        const value = await readRestoreServerNode(owner.sdk, owner.db, `zoew_recently_deleted_cod_dod/${id}`);
        if (!trashGenerationOwnerCurrent(owner)) throw new Error('TRASH_GENERATION_SESSION');
        return value;
    };
    try {
        let targetId = trashItem.id;
        const existing = await readSlot(targetId);
        if (existing !== null) {
            if (!existing || typeof existing !== 'object' || Array.isArray(existing) || !cleanupTrashCodes(existing).size || trashSlotSharesClaim(existing, trashItem)) return false;
            targetId = cleanupPartialTrashId(targetId, String(trashItem.trashReason) + '|slot', trashItem);
            if (!targetId || targetId === trashItem.id || await readSlot(targetId) !== null) return false;
        }
        if (!clock.current()) return false;
        const deletedAt = operation.deletedAt || getServerNow();
        const generation = await allocateTrashGeneration(targetId, owner, deletedAt);
        if (generation === null || !trashGenerationOwnerCurrent(owner) || !clock.current()) return false;
        operation.trashTargetId = targetId;
        operation.trashGeneration = generation;
        operation.deletedAt = deletedAt;
        return true;
    } catch (error) { return false; }
}

export async function claimCleanupTrashSlot(trashItem: CleanupTrash, moved?: boolean, operation?: CleanupOperation | null, owner: CleanupOwner = captureTrashGenerationOwner()) {
    const admission = owner ? await cleanupTrashSlotAdmission(trashItem, owner) : 'held';
    if (admission === 'unreadable') throw Object.assign(new Error('TRASH_SLOT_UNREADABLE'), { trashNotSent: true });
    if (!owner || admission !== 'ok') throw Object.assign(new Error('TRASH_GENERATION_HOLD'), { noRetry: true, trashNotSent: true });
    const result = await owner.sdk.runTransaction(owner.sdk.ref(owner.db, `zoew_recently_deleted_cod_dod/${trashItem.id}`), current =>
        !trashGenerationOwnerCurrent(owner) || current ? undefined : trashItem);
    if (!trashGenerationOwnerCurrent(owner)) throw Object.assign(new Error('TRASH_GENERATION_HOLD'), { noRetry: true });
    const existing = result?.snapshot?.val();
    if (!existing || !cleanupTrashLifecycleMatches(existing, trashItem)) throw Object.assign(new Error('TRASH_GENERATION_HOLD'), { noRetry: true });
    return true;
}

export function trashSendTracker() {
    let sent = false;
    return {
        claim: <T>(attempt: Promise<T>): Promise<T> => attempt.then((value) => { sent = true; return value; }, (error: CleanupFailure) => {
            if (!error?.trashNotSent) sent = true;
            throw error;
        }),
        holds: (error: CleanupFailure) => error?.message === 'TRASH_GENERATION_HOLD'
            || (sent && (error?.message === 'TRASH_SLOT_UNREADABLE' || error?.txOutcome === 'unknown' || (error?.txOutcome === undefined && transactionOutcomeUnknown(error))))
    };
}

export function prepareCleanupClaim(id: string, reason: string, whole: DeletedParcelRow | null, partial: DeletedParcelRow | null, mode: string = getManualZtoTrashMode(), operation?: CleanupOperation | null,
    pickupContext?: PickupContext | null): CleanupJournalEntry {
    if (operation?.clock && !operation.clock.current()) throw new Error('CLEANUP_CLOCK_CHANGED');
    const trashItem = cloneRestoreItem(partial || whole) as CleanupTrash;
    trashItem.id = operation?.trashTargetId || (partial ? cleanupPartialTrashId(id, reason, partial) : id);
    if (operation?.trashGeneration !== null && operation?.trashGeneration !== undefined) trashItem.trashGeneration = operation.trashGeneration;
    if (operation && !operation.deletedAt) operation.deletedAt = getServerNow();
    trashItem.deletedAt = operation?.deletedAt || getServerNow();
    trashItem.isFromDeletion = reason === 'close';
    trashItem.trashReason = reason === 'abandon' ? 'returned' : reason === 'remove' ? 'remove' : 'pickup';
    if (Array.isArray(trashItem.barcodes)) {
        trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b, isFromDeletion: trashItem.isFromDeletion }));
        trashItem.count = trashItem.barcodes.length;
        recalcItemMoneyFromBarcodes(trashItem);
        trashItem.barcode = trashItem.barcodes[0]?.code || trashItem.barcode;
        trashItem.isClosed = trashItem.barcodes.length > 0 && trashItem.barcodes.every(b => b.isClosed);
    }
    if (reason === 'remove') settleRemovedRow(trashItem);
    stripHistoryOnlyMarkers(trashItem);
    stampTrashPolicy(trashItem, mode);
    const owedBarcodes = reason === 'remove' && Array.isArray(trashItem.barcodes) ? trashItem.barcodes.filter(b => b && b.isDeducted !== true) : null;
    const owed: Pick<DeletedParcelRow, 'barcodes' | 'cod' | 'dod' | 'price' | 'count'> = owedBarcodes ? { barcodes: owedBarcodes, count: owedBarcodes.length } : trashItem;
    if (owedBarcodes) recalcItemMoneyFromBarcodes(owed);
    const deduct = reason === 'abandon' || (reason === 'remove' && owed.count !== 0);
    const entry: CleanupJournalRecord = { id, reason, journalAt: getServerNow(), stage: CLEANUP_STAGE_SLOT, trashItem,
        ...(operation?.journalId ? { journalId: operation.journalId } : {}),
        revenue: deduct ? { scanDate: cleanupScanDateOf(trashItem), cod: owed.cod, dod: owed.dod, count: owed.count } : null };
    if (cleanupDropsMirror(entry) && barcodeEntriesOf(trashItem.barcodes).some(({ barcode }) => barcode?.isClosed && barcode.code)) {
        if (!pickupContext || !pickupContextIsCurrent(pickupContext) || pickupContext.date !== cleanupScanDateOf(trashItem)) throw new Error('PICKUP_CONTEXT_REQUIRED');
        Object.assign(entry, { pickupDate: pickupContext.date, pickupResetEpoch: pickupContext.epoch, pickupUid: pickupContext.uid });
    }
    markCleanupJournalLive(trashItem.id, operation);
    const liveOwner = cleanupJournalLive.get(trashItem.id);
    try { noteCleanupJournalEntry(entry); }
    catch (error) { releaseCleanupJournalLive(trashItem.id, liveOwner, operation); throw error; }
    const persisted = readCleanupJournal().find(e => e.scope === cleanupJournalScope() && e.actorUid === firebaseState.auth?.currentUser?.uid && e.trashItem.id === trashItem.id && e.trashItem.deletedAt === trashItem.deletedAt && trashGenerationOf(e.trashItem) === trashGenerationOf(trashItem));
    if (!persisted || (entry.pickupDate && (persisted.pickupDate !== entry.pickupDate || persisted.pickupResetEpoch !== entry.pickupResetEpoch || persisted.pickupUid !== entry.pickupUid))) {
        releaseCleanupJournalLive(trashItem.id, liveOwner, operation);
        throw new Error('write_journal_unavailable');
    }
    return persisted;
}
