import type { CleanupTrash, CleanupOwner, CleanupJournalRecord, CleanupCurrent, CleanupCollected, CleanupRow, CleanupPickupContext } from './cleanup-types';
import type { BackendDatabase, BackendSnapshot } from '../services/backend-types';
import type { TrashConsumption } from './trash-generation';
import type { ParcelRow, DeletedParcelRow } from './parcel';
import { firebaseState, dataState } from '../core/state';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { cleanupCollectedRestoreProven, claimCleanupTrashSlot } from './cleanup-trash-slot';
import { dbOp, retryAsync } from '../services/network';
import { trashGenerationOf } from './trash-generation';
import { DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED } from '../core/text';
import { captureConnectionOperation } from '../services/connection-flow';
import { barcodeEntriesOf, restorePendingCode } from './barcode';
import { trashReasonOf } from './trash-reason';
import { patchCleanupJournalEntry, cleanupJournalScopeMismatch, readCleanupJournal, cleanupJournalClaimMatches, clearCleanupJournalEntry, CLEANUP_STAGE_COLLECTED, CLEANUP_LEDGER_RETRY_MAX } from './cleanup-journal';
import { capturePickupContext, pickupContextIsCurrent, pickupBarcodeKey, getPickupPhoneKey, commitPickupMarks, pickupCopyMarks } from './pickup';
import type { CollectedMark } from './statistics';
import { collectedMarksFor, markCollectedRevenue, collectedRetentionCutoffKey, collectedDayOfStamp, reconcileCollectedHistory } from './collected';
import { getServerClockBounds, getServerNow } from '../core/clock';
import { trashSlotSharesClaim, cleanupTrashLifecycleMatches, cleanupBarcodesBackInHistory, cleanupScanDateOf, cleanupDropsMirror } from './cleanup-row';
import { dbListenerViewIsStale } from '../services/listener-health';

export async function cleanupHistoryForRecovery(sourceId: unknown, trashItem?: CleanupTrash | null, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<ParcelRow[] | null> {
    if (typeof sourceId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(sourceId)) return null;
    const recoveryDatabase = db || firebaseState.db;
    const generation = firebaseState.authGeneration;
    const current = () => firebaseState.db === recoveryDatabase && firebaseState.authGeneration === generation;
    if (!current()) return null;
    if (restoreReceipt) {
        const owner = captureTrashGenerationOwner();
        if (!owner || owner.db !== recoveryDatabase) return null;
        const proof = await cleanupCollectedRestoreProven(trashItem, owner, restoreReceipt);
        if (!proof || !current()) return null;
        return Object.entries(proof.history).map(([id, value]) => ({ ...(value as object), id }));
    }
    try {
        const readNode = <T>(path: string): Promise<BackendSnapshot<T>> => {
            const recoverySdk = firebaseState.fb;
            if (!recoverySdk || !recoveryDatabase) throw new TypeError('CLEANUP_HISTORY_BACKEND_MISSING');
            return dbOp(recoverySdk.get(recoverySdk.ref<T>(recoveryDatabase, path)));
        };
        const snap = await readNode<ParcelRow>(`zoew_scan_history_cod_dod/${sourceId}`);
        if (!current()) return null;
        const source = snap.exists() ? snap.val() : null;
        const fresh = new Map<string | undefined, ParcelRow | null>([[sourceId, source]]);
        if (trashItem && typeof trashItem.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(trashItem.id) && !trashSlotSharesClaim(source, trashItem)) {
            const finalSnap = await readNode<{ targetId?: unknown }>(`zoew_restore_finalizations/${trashItem.id}`);
            if (!current()) return null;
            const targetId = finalSnap.exists() ? finalSnap.val()?.targetId : null;
            if (typeof targetId === 'string' && /^[a-zA-Z0-9_-]+$/.test(targetId)) {
                const target = await readNode<ParcelRow>(`zoew_scan_history_cod_dod/${targetId}`);
                if (!current()) return null;
                fresh.set(targetId, target.exists() ? target.val() : null);
            }
        }
        const history = dataState.scanHistory.filter((item) => item && !fresh.has(item.id));
        fresh.forEach((value, id) => { if (value) history.push(Object.assign({}, value, { id })); });
        return history;
    } catch (readErr) {
        return null;
    }
}

export async function resolveCleanupSlot(trashItem: CleanupTrash, sourceId?: string, owner: CleanupOwner = captureTrashGenerationOwner()): Promise<'wait' | 'ours' | 'elsewhere' | 'claimed'> {
    if (!owner) return 'wait';
    const slotDb = owner.db;
    const slotIsCurrent = () => trashGenerationOwnerCurrent(owner);
    let existing = null;
    try {
        const snap = await dbOp(owner.sdk.get(owner.sdk.ref(slotDb, `zoew_recently_deleted_cod_dod/${trashItem.id}`)));
        existing = snap.exists() ? snap.val() : null;
    } catch (readErr) {
        return 'wait';
    }
    if (!slotIsCurrent()) return 'wait';
    if (!existing && trashGenerationOf(trashItem) === 0) return 'wait';
    if (existing && cleanupTrashLifecycleMatches(existing, trashItem)) return 'ours';
    if (existing && existing.deletedAt === trashItem.deletedAt) return 'wait';
    if (existing && trashSlotSharesClaim(existing, trashItem)) return 'elsewhere';
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return 'wait';
    let history: ParcelRow[] | null = dataState.scanHistory;
    if (sourceId !== undefined) {
        history = await cleanupHistoryForRecovery(sourceId, trashItem, slotDb);
        if (!history || !slotIsCurrent()) return 'wait';
    }
    if (history.some((item) => item && trashSlotSharesClaim(item, trashItem))) return 'elsewhere';
    if (dataState.deletedItems.some((item) => item && item.id !== trashItem.id && trashSlotSharesClaim(item, trashItem))) return 'elsewhere';
    const back = cleanupBarcodesBackInHistory(trashItem, history);
    if (back === null) return 'wait';
    if (back) return 'elsewhere';
    try {
        const claimed = await retryAsync(() => (slotIsCurrent() ? claimCleanupTrashSlot(trashItem, undefined, undefined, owner) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true }))), 3, 1500, captureConnectionOperation());
        if (!slotIsCurrent()) return 'wait';
        return claimed ? 'claimed' : 'elsewhere';
    } catch (claimErr) {
        return 'wait';
    }
}

export async function cleanupCollectedKept(entry: CleanupJournalRecord, isCurrent: CleanupCurrent, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<CleanupCollected | null> {
    const closed = cleanupDropsMirror(entry) ? barcodeEntriesOf(entry.trashItem.barcodes).map(({ barcode }) => barcode).filter((barcode) => barcode && barcode.isClosed && barcode.code) : [];
    const kept = new Map();
    if (!closed.length) return { closed, kept };
    if (!isCurrent() || !firebaseState.isDatabaseConnected) return null;
    const keptDb = db || firebaseState.db;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return null;
    const history = await cleanupHistoryForRecovery(entry.id, entry.trashItem, keptDb, restoreReceipt);
    if (!history || !isCurrent()) return null;
    const wanted = new Set(closed.map((barcode) => barcode.code));
    history.forEach((item) => barcodeEntriesOf(item && item.barcodes).forEach(({ barcode }) => {
        if (barcode && wanted.has(barcode.code) && !kept.has(barcode.code) && !restorePendingCode(item, barcode.code)) kept.set(barcode.code, { id: item.id, trash: false, closed: !!barcode.isClosed });
    }));
    const holds = (item: CleanupRow, code: string | undefined) => !!item && barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode && barcode.code === code);
    const keepsMark = (item: CleanupRow, code: string | undefined) => {
        const reason = item ? trashReasonOf(item) : '';
        return (reason === 'pickup' || reason === 'delete')
            && barcodeEntriesOf(item?.barcodes).some(({ barcode }) => barcode && barcode.code === code && barcode.isClosed && barcode.isDeducted !== true);
    };
    const copies = dataState.deletedItems.filter((item) => item && typeof item.id === 'string' && item.id !== entry.trashItem.id && /^[a-zA-Z0-9_-]+$/.test(item.id)
        && closed.some((barcode) => !kept.has(barcode.code) && holds(item, barcode.code)));
    try {
        for (const copy of copies) {
            const keptSdk = firebaseState.fb;
            if (!keptSdk || !keptDb) throw new TypeError('CLEANUP_KEPT_BACKEND_MISSING');
            const snap = await dbOp(keptSdk.get(keptSdk.ref(keptDb, `zoew_recently_deleted_cod_dod/${copy.id}`)));
            if (!isCurrent()) return null;
            const fresh = snap.exists() ? snap.val() : null;
            closed.forEach((barcode) => { if (!kept.has(barcode.code) && keepsMark(fresh, barcode.code)) kept.set(barcode.code, { id: copy.id, trash: true, closed: true }); });
        }
    } catch (readErr) {
        return null;
    }
    return { closed, kept };
}

export function holdCleanupPickup(entry: CleanupJournalRecord | null | undefined, reason: string) {
    if (!entry || !entry.trashItem) return false;
    patchCleanupJournalEntry(entry.trashItem.id, { pickupHold: reason }, entry.trashItem, entry.scope);
    return false;
}

export async function cleanupPickupContext(entry: CleanupJournalRecord, date: string, isCurrent: CleanupCurrent, db?: BackendDatabase | null): Promise<CleanupPickupContext | null> {
    if (!isCurrent() || (db && db !== firebaseState.db) || cleanupJournalScopeMismatch(entry)) return null;
    if (!firebaseState.isDatabaseConnected || (navigator.onLine as boolean) === false) {
        holdCleanupPickup(entry, 'recovery-pending');
        return null;
    }
    const resetEpoch = entry.pickupResetEpoch;
    if (typeof resetEpoch !== 'number' || !Number.isSafeInteger(resetEpoch) || resetEpoch < 0 || entry.pickupDate !== date
        || entry.pickupUid !== firebaseState.auth?.currentUser?.uid) {
        holdCleanupPickup(entry, 'legacy-proof');
        return null;
    }
    try {
        const owner = await capturePickupContext(date);
        if (!isCurrent() || !pickupContextIsCurrent(owner)) return null;
        if (owner.epoch > resetEpoch) return { ...owner, resetCancelled: true };
        if (owner.epoch !== resetEpoch) {
            holdCleanupPickup(entry, 'reset-conflict');
            return null;
        }
        return owner;
    } catch (error) {
        if (isCurrent()) holdCleanupPickup(entry, 'recovery-pending');
        return null;
    }
}

export async function dropCleanupCollected(entry: CleanupJournalRecord, isCurrent: CleanupCurrent, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<boolean | 'refused'> {
    const day = cleanupScanDateOf(entry.trashItem);
    const needsPickup = cleanupDropsMirror(entry) && barcodeEntriesOf(entry.trashItem.barcodes).some(({ barcode }) => barcode?.isClosed && barcode.code);
    const pickupOwner = needsPickup ? await cleanupPickupContext(entry, day, isCurrent, db) : null;
    if (needsPickup && !pickupOwner) return false;
    const found = await cleanupCollectedKept(entry, isCurrent, db, restoreReceipt);
    if (!found || !isCurrent()) return false;
    const marks: CollectedMark[] = [];
    found.closed.forEach((barcode) => { if (!found.kept.has(barcode.code)) marks.push(...collectedMarksFor(barcode, false, barcode.closedAt)); });
    const applied = marks.length ? markCollectedRevenue(marks, true) : null;
    const pickupMarks = found.closed.filter((barcode) => !(found.kept.get(barcode.code) || {}).closed)
        .map((barcode) => ({ key: pickupBarcodeKey(barcode.code), phoneKey: getPickupPhoneKey(entry.trashItem), closed: false }));
    const pickupDrop = pickupMarks.length && !pickupOwner?.resetCancelled ? commitPickupMarks(day, pickupMarks, false, true, undefined, pickupOwner, true) : null;
    try {
        if (pickupDrop && await dbOp(pickupDrop) !== true) return holdCleanupPickup(entry, 'version-conflict');
        if (applied && await dbOp(applied.server) !== true) return pickupOwner ? holdCleanupPickup(entry, 'recovery-pending') : 'refused';
    } catch (writeErr) {
        if (needsPickup && isCurrent()) holdCleanupPickup(entry, 'recovery-pending');
        return false;
    }
    return remarkCleanupCollectedKept(entry, isCurrent, db, applied || pickupDrop ? null : found, applied || pickupDrop ? null : pickupOwner, restoreReceipt);
}

export async function remarkCleanupCollectedKept(entry: CleanupJournalRecord, isCurrent: CleanupCurrent, db?: BackendDatabase | null, known?: CleanupCollected | null, knownContext?: CleanupPickupContext | null, restoreReceipt?: TrashConsumption): Promise<boolean | 'refused'> {
    const needsPickup = cleanupDropsMirror(entry) && barcodeEntriesOf(entry.trashItem.barcodes).some(({ barcode }) => barcode?.isClosed && barcode.code);
    const pickupOwner = knownContext || (needsPickup ? await cleanupPickupContext(entry, cleanupScanDateOf(entry.trashItem), isCurrent, db) : null);
    if (needsPickup && !pickupOwner) return false;
    const found = known || await cleanupCollectedKept(entry, isCurrent, db, restoreReceipt);
    if (!found) return false;
    const remarkDb = db || firebaseState.db;
    const readNode = <T>(path: string): Promise<BackendSnapshot<T>> => {
        const remarkSdk = firebaseState.fb;
        if (!remarkSdk || !remarkDb) throw new TypeError('CLEANUP_REMARK_BACKEND_MISSING');
        return dbOp(remarkSdk.get(remarkSdk.ref<T>(remarkDb, path)));
    };
    const holders = new Map();
    found.kept.forEach((holder, code) => {
        if (!holder || typeof holder.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(holder.id)) return;
        const holderPath = (holder.trash ? 'zoew_recently_deleted_cod_dod/' : 'zoew_scan_history_cod_dod/') + holder.id;
        if (!holders.has(holderPath)) holders.set(holderPath, { id: holder.id, trash: holder.trash, codes: [] });
        holders.get(holderPath).codes.push(code);
    });
    const bounds = getServerClockBounds();
    const cutoff = bounds ? collectedRetentionCutoffKey(bounds.lowerMs) : '';
    const pickupDays = new Map();
    try {
        for (const [holderPath, holder] of holders) {
            if (!isCurrent()) return false;
            const snap = await readNode<DeletedParcelRow>(holderPath);
            if (!isCurrent()) return false;
            const value = snap.exists() ? snap.val() : null;
            if (!value) return 'refused';
            const keys = [];
            const counted = pickupCopyMarks(value, holder.trash).filter((mark) => mark.closed);
            const pickupDay = /^[0-9-]+$/.test(String(value.scanDate || '')) ? value.scanDate : '';
            for (const code of holder.codes) {
                if (!holder.trash && restorePendingCode(value, code)) continue;
                const key = pickupBarcodeKey(code);
                const mark = pickupDay ? counted.find((candidate) => candidate.key === key) : null;
                if (mark && !pickupOwner?.resetCancelled) {
                    if (!pickupOwner || pickupDay !== pickupOwner.date) return holdCleanupPickup(entry, 'legacy-proof');
                    const picked = await readNode(`zoew_daily_pickup_cod_dod/${pickupDay}/pickedUpBarcodes/${key}`);
                    if (!isCurrent()) return false;
                    if (!picked.exists()) {
                        if (!pickupDays.has(pickupDay)) pickupDays.set(pickupDay, []);
                        pickupDays.get(pickupDay).push(mark);
                    }
                }
                const barcode = barcodeEntriesOf(value.barcodes).map((held) => held.barcode).find((candidate) => candidate && candidate.code === code);
                const day = barcode && barcode.isClosed && barcode.isDeducted !== true ? collectedDayOfStamp(barcode.closedAt) : '';
                if (!day || bounds && day < cutoff) continue;
                const leaf = await readNode(`zoew_daily_collected_cod_dod/${day}/${key}`);
                if (!isCurrent()) return false;
                if (!leaf.exists()) {
                    if (!bounds) return false;
                    keys.push(key);
                }
            }
            if (keys.length && await reconcileCollectedHistory(holder.id, keys, undefined, undefined, true) !== true) {
                const currentBounds = getServerClockBounds();
                if (!currentBounds || collectedRetentionCutoffKey(currentBounds.lowerMs) !== collectedRetentionCutoffKey(currentBounds.upperMs)) return false;
                return pickupOwner ? holdCleanupPickup(entry, 'recovery-pending') : 'refused';
            }
        }
        for (const [pickupDay, marks] of pickupDays) {
            if (!isCurrent()) return false;
            if (await dbOp(commitPickupMarks(pickupDay, marks, false, true, undefined, pickupOwner, true)) !== true) return isCurrent() ? holdCleanupPickup(entry, 'version-conflict') : false;
        }
    } catch (readErr) {
        if (needsPickup && isCurrent()) holdCleanupPickup(entry, 'recovery-pending');
        return false;
    }
    if (!isCurrent()) return false;
    if (pickupOwner?.resetCancelled) {
        const proof = { pickupOutcome: 'reset-cancelled', pickupObservedResetEpoch: pickupOwner.epoch, pickupCompletedAt: getServerNow(), pickupHold: '' };
        if (!patchCleanupJournalEntry(entry.trashItem.id, proof, entry.trashItem, entry.scope)) return false;
        const stored = readCleanupJournal().find(row => row.trashItem.id === entry.trashItem.id && cleanupJournalClaimMatches(row, entry.trashItem, entry.scope));
        if (!stored || stored.pickupOutcome !== proof.pickupOutcome || stored.pickupObservedResetEpoch !== proof.pickupObservedResetEpoch) return false;
    }
    return true;
}

export async function finishCleanupCollected(entry: CleanupJournalRecord, outcome: string, isCurrent: CleanupCurrent, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<string> {
    if (!isCurrent()) return '';
    const trashId = entry.trashItem.id;
    if (!cleanupDropsMirror(entry)) {
        clearCleanupJournalEntry(trashId, entry.trashItem, entry.scope);
        return outcome;
    }
    if (!restoreReceipt || entry.stage === CLEANUP_STAGE_COLLECTED) patchCleanupJournalEntry(trashId, { stage: CLEANUP_STAGE_COLLECTED, outcome: outcome || '' }, entry.trashItem, entry.scope);
    if (!isCurrent()) return '';
    const dropped = await dropCleanupCollected(entry, isCurrent, db, restoreReceipt);
    if (!isCurrent()) return '';
    if (dropped === 'refused') {
        if (Number.isSafeInteger(entry.pickupResetEpoch)) { holdCleanupPickup(entry, 'recovery-pending'); return ''; }
        const tries = (typeof entry.collectedTries === 'number' && isFinite(entry.collectedTries) ? entry.collectedTries : 0) + 1;
        if (tries < CLEANUP_LEDGER_RETRY_MAX) {
            patchCleanupJournalEntry(trashId, { collectedTries: tries }, entry.trashItem, entry.scope);
            return '';
        }
        if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Cleanup collected mirror write refused'), { zone: 'data', context: 'finishCleanupCollected', itemId: entry.id });
    } else if (dropped !== true) {
        return '';
    }
    if (restoreReceipt) {
        const owner = captureTrashGenerationOwner();
        if (!owner || db && owner.db !== db || !await cleanupCollectedRestoreProven(entry.trashItem, owner, restoreReceipt, entry) || !isCurrent()) return '';
    }
    const stored = readCleanupJournal().find(row => row.trashItem.id === trashId && cleanupJournalClaimMatches(row, entry.trashItem, entry.scope));
    if (outcome === 'unverified' && stored?.pickupOutcome === 'reset-cancelled') {
        holdCleanupPickup(entry, 'money-unverified');
        return '';
    }
    clearCleanupJournalEntry(trashId, entry.trashItem, entry.scope);
    return outcome;
}
