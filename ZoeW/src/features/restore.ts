import { TRASH_CONSUMPTIONS_ROOT, trashConsumptionOf, trashConsumptionSame, trashConsumptionValid, trashSourceUnconsumed, type TrashConsumption } from '../domain/trash-generation';
import { captureTrashGenerationOwner, readTrashConsumption, trashGenerationOwnerCurrent, type TrashGenerationOwner } from '../services/trash-generation';
import { rowOperationActive } from '../services/row-operation-lock';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import type { BackendDatabase, BackendSdk, BackendSnapshot } from '../services/backend-types';
import { modalIsOpen, setModalDisplay } from '../core/modals';
import { STORAGE_FULL_TEXT, storageRefused } from '../core/storage';
import { liveShopScope } from '../core/shop-scope';
import { dataState, firebaseState, uiState } from '../core/state';
import { captureClockOperation, getServerNow } from '../core/clock';
import { DB_LISTENER_KEY_DELETED, ZTO_RESTORE_FINAL_TEXT } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { barcodeEntriesOf, cloneRestoreItem, generateUniqueId, normalizeBarcodesOf, restoreAddedCodesOf } from '../domain/barcode';
import { healPickupKeysLeftRow, reconcileCollectedHistory } from '../domain/collected';
import { getPickupPhoneKey, pickupBarcodeKey } from '../domain/pickup-marks';
import { pickupIntentTracker } from '../domain/pickup';
import { settlePickupBeforeMove } from '../domain/pickup-heal';
import { TRASH_WRITE_SLOW_NOTICE_MS } from '../domain/time-limits';
import { openRecentlyDeletedModal, renderRecentlyDeleted } from './trash';
import { trashReasonDeducted } from '../domain/trash-reason';
import { updateRecentPhonesList } from '../services/db-listeners';
import { purgeTrashWithRegistry } from '../services/registry-purge';
import { forgetTrashGone, noteTrashGone } from '../services/day-count-note';
import { connectionFlowSnapshot } from '../services/connection-flow';
import { dbOp, notifyIfSlow } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { requestRestoreAuthorization, verifyZtoRestoreStatus } from './zto-restore-status';
import { readRestoreServerNode } from '../services/server-node';
import { activeRestoreClaims, clearRestoreFinalization } from '../domain/restore-claim';
import { rawSnapshotToItemList } from '../domain/snapshot-rows';
import type { PickupContext, PickupMark } from '../domain/statistics';
import type { ActiveRestoreClaim, RestoreClaimTarget } from '../domain/restore-claim';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietFailure, quietly } from '../core/quiet';
import { failureOf, fieldsOf, must } from '../core/check';
import { closedPickupKeysOf, findRestoreTargetId, isRestoreMergeTarget, restoreMergeInto } from './restore-merge';
import type { RestoreMerge } from './restore-merge';
import { appendRestoreRevenueIncrements, restoreAwaitsLedgerView, restoreLedgerKeyFor } from './restore-ledger';
import type { RestoreLedgerKey, RestoreRevenueDelta } from './restore-ledger';
import { capturePickupContext, markPickupBarcodes } from '../domain/pickup-day';
import { purgeInFlight, restoreInFlight, trashRestoreHalf, trashRowBusy } from './restore-standing';
import { RESTORE_RECOVERY_REQUIRED_TEXT, RESTORE_SAFE_ID, bindRestoreClaimTarget, claimDeletedItemForRestore, expiredRestoreClaimOf, generateRestoreClaimToken, knownRestoreClaimOf, rejectBlockedRestore, releaseStaleRestoreClaimForPurge, saveRestoreClaim, storedRestoreClaims } from './restore-claims';

export { appendRestoreRevenueIncrements, restoreAwaitsLedgerView, restoreLedgerKeyFor } from './restore-ledger';
export { findRestoreTargetId, isRestoreMergeTarget, restoreMergeInto, restoreRowWithout } from './restore-merge';
export { purgeInFlight, restoreInFlight, trashRestoreHalf, trashRowBusy } from './restore-standing';
export { RESTORE_CLAIM_FUTURE_MS, RESTORE_INTENTS_KEY, RESTORE_RECOVERY_REQUIRED_TEXT, bindRestoreClaimTarget, cancelBlockedRestore, claimDeletedItemForRestore, generateRestoreClaimToken, rejectBlockedRestore, releaseStaleRestoreClaimForPurge, restoreAwaitsCancellation, restoreCancellationInFlight, restoreRecoveryHolds, resumeBlockedRestoreCancellations, saveRestoreClaim, storedRestoreClaims } from './restore-claims';

type RestoreFailure = { message?: string; code?: unknown; txOutcome?: unknown; source?: DeletedParcelRow; attestedTerminal?: boolean };
type RestoreRow = DeletedParcelRow & { id: string };
type RestoreClock = ReturnType<typeof captureClockOperation>;
type RestoreFinalization = RestoreClaimTarget & { finalizedAt: number };
type RestoreCallPatch = { isCalled: boolean; callMark: string | null; callMarkTime: number };
type RestorePickupJournal = ReturnType<typeof pickupIntentTracker>;
type RestorePickupPlan = {
    targetId: string;
    revenueScanDate: string;
    consumption: TrashConsumption | null;
    finalization: RestoreFinalization;
    preparedItem: ParcelRow;
    moneyKept: boolean;
    closedMarks: PickupMark[];
    pickupMarks: PickupMark[];
};

export const RESTORE_ZTO_NEEDS_LOOKUP_TEXT = '⚠️ ហាងនេះប្រើ ZTO ៖ ស្តារពីឧបករណ៍ដែលភ្ជាប់ ZTO Lookup ដើម្បីផ្ទៀងស្ថានភាព Sign មុន។';
export const RESTORE_ZTO_UNCONFIRMED_TEXT = '⚠️ ZTO មិនអាចបញ្ជាក់ថាកញ្ចប់នេះមិនទាន់ Sign (ឧ. កញ្ចប់សាខាផ្សេង ឬ Function មិនទាន់កំណត់ស្ថានភាព Sign) — មិនស្តារដើម្បីការពារប្រាក់។';
export const RESTORE_SHOP_MODE_UNSYNCED_TEXT = '⏳ ការកំណត់ ZTO របស់ហាងមិនទាន់ Sync — សូមរង់ចាំបន្តិច ហើយស្តារម្តងទៀត។';
export const RESTORE_AUTHORITY_UNSET_TEXT = '🔒 សិទ្ធិស្តារ ZTO លើ server (Netlify) មិនទាន់កំណត់ — ការរង់ចាំមិនជួយទេ។ សូមឱ្យអ្នកគ្រប់គ្រងកំណត់វាជាមុន; កញ្ចប់នៅក្នុងធុងសំរាម មិនប៉ះប្រាក់។';
export const RESTORE_PROJECT_MISMATCH_TEXT = '🔒 Server ស្តារ (Netlify SUPABASE_URL) ភ្ជាប់ Supabase project ផ្សេងពី App នេះ — ការរង់ចាំមិនជួយទេ។ សូមឱ្យអ្នកគ្រប់គ្រងកែ SUPABASE_URL ឱ្យដូច URL ក្នុង Config របស់ App ហើយ deploy ម្តងទៀត; កញ្ចប់នៅក្នុងធុងសំរាម មិនប៉ះប្រាក់។';
export const RESTORE_FINAL_UNKNOWN_TEXT = '⏳ App មិនទាន់បានចម្លើយថាស្តារចប់ឬនៅ។ សូមរង់ចាំ Sync ៖ បើនៅឃើញ ⏳🔄 ក្នុង 🗑️ សូមចុចវា — ប្រាក់មិនបូកពីរដងទេ។';
export const RESTORE_POLICY_UNSET_TEXT = '🔒 ហាងនេះមិនទាន់មានការកំណត់ស្តារ (zoew_restore_policy) ត្រឹមត្រូវ — ការរង់ចាំមិនជួយទេ។ សូមឱ្យអ្នកគ្រប់គ្រងកំណត់វាជាមុន; កញ្ចប់នៅក្នុងធុងសំរាម មិនប៉ះប្រាក់។';
export function restoreLostCodesText(codes: string[]) {
    return '✅ បានស្តាររួច · Barcode ' + codes.length + ' (' + codes.slice(0, 5).join(', ') + (codes.length > 5 ? ' …' : '') + ') បានចេញពីជួរអតិថិជនមុនការស្តារចប់ ហើយមិនដាក់ចូលម្តងទៀតទេ។';
}

let unfinishedRestoreNotice = '';

function noteInterruptedRestore(restoredId: string, finalUnknown = false) {
    const claim = activeRestoreClaims.get(restoredId);
    if (claim) Object.assign(claim, { interrupted: true, finished: finalUnknown && claim.finished === true, finalUnknown: finalUnknown || claim.finalUnknown === true });
    unfinishedRestoreNotice = '';
}

function interruptedRestoreMayFinish(claims: ActiveRestoreClaim[]) {
    const flow = connectionFlowSnapshot();
    return flow.phase !== 'ready' || flow.pendingWrites > 0 && claims.some((claim) => claim.finalUnknown);
}

export function warnUnfinishedRestores() {
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return;
    const abandoned = (claim: ActiveRestoreClaim | undefined) => !claim || !!claim.interrupted && !claim.finished;
    const half = dataState.deletedItems.filter((item) => trashRestoreHalf(item) && !restoreInFlight.has(item.id)
        && abandoned(activeRestoreClaims.get(item.id)));
    const interrupted = half.map((item) => activeRestoreClaims.get(item.id)).filter((claim) => claim !== undefined);
    if (interrupted.length && interruptedRestoreMayFinish(interrupted)) return;
    const claims = half.length ? storedRestoreClaims() : {}, scope = liveShopScope();
    const mine = half.filter((item) => {
        const stored = item.id === undefined ? undefined : claims[item.id];
        return stored?.scope === scope && !stored.spent && stored.token === item.restoreClaim?.token;
    });
    const signature = mine.length ? [firebaseState.authGeneration, scope, ...mine.map((item) => item.id).sort()].join('|') : '';
    if (signature === unfinishedRestoreNotice) return;
    unfinishedRestoreNotice = signature;
    if (!mine.length) return;
    const codes = mine.flatMap((item) => barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode?.code)).filter(Boolean);
    showToast(`⏳ ការស្តារ ${mine.length} មិនទាន់ចប់៖ ${codes.slice(0, 3).join(', ')}${codes.length > 3 ? ' …' : ''}។ សូមបញ្ចប់ការស្តារ (⏳🔄 ក្នុង 🗑️)។`);
}

export async function applyClaimedRestoreToHistory(targetId: string, sourceId: string, token: string, itemToRestore: ParcelRow, applyRestoreMergeInto: RestoreMerge, isCurrent?: () => boolean, clockOperation = captureClockOperation()) {
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    let targetChanged = false;
    let targetBusy = false;
    let committedItem: ParcelRow | null = null;
    let lost: string[] = [];
    const result = await dbOp(must(firebaseState.fb, 'fb').runTransaction(must(firebaseState.fb, 'fb').ref<ParcelRow>(must(firebaseState.db, 'db'), `zoew_scan_history_cod_dod/${targetId}`), (currentItem) => {
        targetChanged = false;
        if (!clockOperation.current()) return;
        if (isCurrent && !isCurrent()) return;
        targetBusy = rowOperationActive(currentItem);
        if (targetBusy) return;
        committedItem = null;
        lost = [];
        if (currentItem) normalizeBarcodesOf(currentItem);
        if (currentItem && currentItem.clearClaim) {
            targetChanged = true;
            return;
        }
        const alreadyPrepared = currentItem && currentItem.restoreClaimId === sourceId;
        if (!alreadyPrepared && currentItem && !isRestoreMergeTarget(currentItem, itemToRestore)) {
            targetChanged = true;
            return;
        }
        const existingCodes = new Set((currentItem?.barcodes || []).map(b => b?.code));
        const newCodes = [...new Set((itemToRestore.barcodes || []).map(b => b?.code).filter((code): code is string => typeof code === 'string' && !existingCodes.has(code)))];
        if (alreadyPrepared) lost = newCodes;
        const added = alreadyPrepared ? restoreAddedCodesOf(currentItem) || [] : newCodes;
        const target = currentItem ? applyRestoreMergeInto(currentItem, added, !alreadyPrepared) : cloneRestoreItem(itemToRestore);
        if (!target) return;
        target.id = targetId;
        target.restoreClaimId = sourceId;
        target.restoreClaimToken = token;
        if (!alreadyPrepared) target.restoreAddedCodes = JSON.stringify(added);
        committedItem = target;
        return target;
    }));
    if (isCurrent && !isCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    if (targetBusy) throw new Error('ROW_OPERATION_BUSY');
    if (targetChanged) return { targetChanged: true, item: null, lost: [] };
    if (!result || !result.committed || !committedItem) throw new Error('RESTORE_HISTORY_WRITE_FAILED');
    const snapshotItem = result.snapshot ? cloneRestoreItem(result.snapshot.val()) : committedItem;
    return { targetChanged: false, item: snapshotItem, lost };
}

function followFinalWrite(restoredId: string, token: string, write: Promise<void>) {
    write.then(() => {
        const claim = activeRestoreClaims.get(restoredId);
        if (claim?.token === token) Object.assign(claim, { finished: true, finalUnknown: false });
    }, quietly('restore'));
    return write;
}

function finalWriteRefused(error: unknown) {
    return failureOf(error).txOutcome === 'not-applied' || /permission[_ ]denied/i.test(String(failureOf(error).code || failureOf(error).message || ''));
}

function finalWriteUnknown(cause: unknown) {
    return Object.assign(new Error('RESTORE_FINAL_UNKNOWN'), { cause });
}

export async function finalizeClaimedRestore(sourceId: string, token: string, targetId: string, revenueDeltas: readonly RestoreRevenueDelta[], ledgerKey?: RestoreLedgerKey | RestoreLedgerKey[] | null, callPatch?: RestoreCallPatch | null, dropTarget?: boolean, consumption?: TrashConsumption | null, finalization?: RestoreFinalization, attestedSource?: DeletedParcelRow | null) {
    const owner = captureTrashGenerationOwner();
    if (!owner || !trashConsumptionValid(consumption) || consumption.kind !== 'restore' || consumption.sourceId !== sourceId
        || consumption.token !== token || consumption.targetId !== targetId || consumption.actorUid !== owner.uid || consumption.scope !== owner.scope) throw new Error('RESTORE_GENERATION_HOLD');
    const clockOperation = captureClockOperation();
    if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    const target = `zoew_scan_history_cod_dod/${targetId}`;
    finalization = finalization || { token, targetId, finalizedAt: getServerNow() };
    if (typeof finalization !== 'object' || Array.isArray(finalization) || Object.keys(finalization).length !== 3 || finalization.token !== token || finalization.targetId !== targetId
        || !Number.isSafeInteger(finalization.finalizedAt) || finalization.finalizedAt <= 0) throw new Error('RESTORE_GENERATION_HOLD');
    const updates: Record<string, unknown> = {
        [`${TRASH_CONSUMPTIONS_ROOT}/${sourceId}`]: consumption,
        [`zoew_restore_finalizations/${sourceId}`]: finalization,
        [`zoew_recently_deleted_cod_dod/${sourceId}`]: null,
        ...(dropTarget ? { [target]: null } : { [`${target}/restoreClaimId`]: null, [`${target}/restoreClaimToken`]: null, [`${target}/restoreAddedCodes`]: null })
    };
    if (callPatch && !dropTarget) {
        for (const field of ['isCalled', 'callMark', 'callMarkTime'] as const) {
            updates[`zoew_scan_history_cod_dod/${targetId}/${field}`] = callPatch[field];
        }
    }
    appendRestoreRevenueIncrements(updates, revenueDeltas);
    if (ledgerKey) (Array.isArray(ledgerKey) ? ledgerKey : [ledgerKey]).forEach(key => { updates[key.path] = key.value; });
    const finalizeDb = firebaseState.db;
    const finalizeGeneration = firebaseState.authGeneration;
    const stopIfSwitched = () => {
        if (firebaseState.db !== finalizeDb || firebaseState.authGeneration !== finalizeGeneration || !trashGenerationOwnerCurrent(owner)) throw new Error('RESTORE_SESSION_SWITCHED');
    };
    let lastError: unknown = null;
    let retrySource: DeletedParcelRow | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        stopIfSwitched();
        if (retrySource) {
            await rejectBlockedRestore(retrySource, token);
            stopIfSwitched();
        }
        const proofSource = retrySource || attestedSource;
        if (proofSource?.restoreAttestationId) {
            try {
                const proof = await requestRestoreAuthorization(proofSource, { token, targetId, current: () => {
                    stopIfSwitched(); return true;
                }, action: 'refresh' });
                if (proof.kind !== 'allow') throw new Error('RESTORE_FINAL_UNKNOWN');
            } catch (error) {
                if (failureOf(error).message === 'RESTORE_ZTO_FINAL' && failureOf(error).source) await rejectBlockedRestore(failureOf(error).source as DeletedParcelRow, token, failureOf(error).attestedTerminal === true);
                throw error;
            }
            stopIfSwitched();
        }
        if (!clockOperation.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
        try {
            await dbOp(followFinalWrite(sourceId, token, must(firebaseState.fb, 'fb').update(must(firebaseState.fb, 'fb').ref(must(finalizeDb, 'finalizeDb')), updates)));
            return;
        } catch (error) {
            const unanswered = !finalWriteRefused(error) || !!lastError && !finalWriteRefused(lastError);
            lastError = error;
            stopIfSwitched();
            let trashSnapshot;
            try {
                trashSnapshot = await dbOp(must(firebaseState.fb, 'fb').get(must(firebaseState.fb, 'fb').ref(must(finalizeDb, 'finalizeDb'), `zoew_recently_deleted_cod_dod/${sourceId}`)));
            } catch (readError) {
                throw unanswered ? finalWriteUnknown(error) : error;
            }
            stopIfSwitched();
            if (!trashSnapshot.exists()) {
                try {
                    const [receipt, settled] = await Promise.all([
                        readRestoreServerNode<Record<string, unknown>>(owner.sdk, must(finalizeDb, 'finalizeDb'), `zoew_restore_finalizations/${sourceId}`),
                        readTrashConsumption(sourceId, owner)
                    ]);
                    stopIfSwitched();
                    if (receipt && typeof receipt === 'object' && !Array.isArray(receipt) && Object.keys(receipt).length === 3
                        && Object.keys(finalization).every(key => receipt[key] === fieldsOf(finalization)[key])
                        && settled.ok && trashConsumptionSame(consumption, settled.value)) return;
                } catch (proofError) { stopIfSwitched(); }
                throw finalWriteUnknown(error);
            }
            const currentTrash = trashSnapshot.val();
            const currentClaim = currentTrash && currentTrash.restoreClaim;
            if (!currentClaim || currentClaim.token !== token || currentClaim.targetId !== targetId) throw new Error('RESTORE_CLAIM_LOST');
            retrySource = { ...currentTrash, id: sourceId };
            if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
        }
    }
    throw finalWriteRefused(lastError) ? lastError : finalWriteUnknown(lastError);
}

function captureRestoreSession() {
    const restoreDb = firebaseState.db;
    const restoreGeneration = firebaseState.authGeneration;
    const restoreOwner = captureTrashGenerationOwner();
    const restoreIsCurrent = () => !!restoreOwner && trashGenerationOwnerCurrent(restoreOwner)
        && firebaseState.db === restoreDb && firebaseState.authGeneration === restoreGeneration;
    return { restoreOwner, restoreIsCurrent };
}

function restoreSourceOf(previewSnap: BackendSnapshot<DeletedParcelRow>, restoredId: string): RestoreRow {
    if (!previewSnap.exists()) throw new Error('ALREADY_RESTORED');
    const previewItem = cloneRestoreItem(previewSnap.val());
    if (!previewItem) throw new Error('ALREADY_RESTORED');
    return Object.assign(previewItem, { id: restoredId });
}

async function rejectAppliedRestore(previewItem: DeletedParcelRow, restoredId: string, restoreOwner: TrashGenerationOwner, { token, targetId }: RestoreClaimTarget, stopIfSwitched: () => void) {
    const settled = await readTrashConsumption(restoredId, restoreOwner);
    stopIfSwitched();
    if (!settled.ok || !trashConsumptionSame(trashConsumptionOf(previewItem, 'restore', restoreOwner, token, targetId), settled.value)) {
        throw new Error('RESTORE_GENERATION_HOLD');
    }
    throw new Error('ALREADY_RESTORED');
}

async function moveRestoreTarget(claimedSource: DeletedParcelRow, restoredId: string, { token, targetId }: RestoreClaimTarget, restoreIsCurrent: () => boolean) {
    if (claimedSource.restoreAttestationId) {
        const rebound = await requestRestoreAuthorization(claimedSource, { token, targetId, current: restoreIsCurrent, action: 'rebind' });
        if (rebound.kind !== 'allow') throw new Error('RESTORE_GENERATION_HOLD');
        Object.assign(claimedSource, rebound.source);
    } else await bindRestoreClaimTarget(restoredId, token, targetId, restoreIsCurrent);
}

function refreshRestoredItem(itemToRestore: DeletedParcelRow, restoreClock: RestoreClock) {
    delete itemToRestore.trashGeneration;
    delete itemToRestore.deletedAt;
    delete itemToRestore.isFromDeletion;
    delete itemToRestore.trashReason;
    delete itemToRestore.trashMode;
    delete itemToRestore.restoreBlocked;
    delete itemToRestore.restoreClaim;
    delete itemToRestore.restoreClaimId;
    delete itemToRestore.restoreClaimToken;
    delete itemToRestore.restoreAddedCodes;
    delete itemToRestore.restoreAttestationId;
    delete itemToRestore.restorePublication;
    delete itemToRestore.ztoTerminalDecision;
    if (!restoreClock.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
    if (itemToRestore.isClosed) {
        itemToRestore.closedAt = getServerNow();
    } else {
        itemToRestore.createdAt = getServerNow();
    }

    const appliedRevenueDeltas: RestoreRevenueDelta[] = [];
    const revenueScanDate = itemToRestore.scanDate || getFormattedDate();
    if (itemToRestore.barcodes && Array.isArray(itemToRestore.barcodes)) {
        itemToRestore.barcodes.forEach((restoredBc) => {
            if (restoredBc.isDeducted) {
                const targetCod = parseFloat(restoredBc.cod) || 0;
                const targetDod = parseFloat(restoredBc.dod) || 0;
                appliedRevenueDeltas.push({ scanDate: revenueScanDate, cod: targetCod, dod: targetDod, count: 1 });
                restoredBc.isDeducted = false;
            }
            restoredBc.isFromDeletion = false;
            delete restoredBc.pickupTransition;
            delete restoredBc.ztoReturnedAt;
            delete restoredBc.ztoMisplacedAt;
            delete restoredBc.ztoSentOutAt;
            if (restoredBc.isClosed) restoredBc.closedAt = getServerNow();
            else {
                delete restoredBc.closedAt;
                restoredBc.restoredAt = getServerNow();
            }
        });
    }
    return { appliedRevenueDeltas, revenueScanDate };
}

function newerCallMarkOf(itemToRestore: ParcelRow, preparedItem: ParcelRow): RestoreCallPatch | null {
    return itemToRestore.callMarkTime && (!preparedItem.callMarkTime || itemToRestore.callMarkTime > preparedItem.callMarkTime)
        ? { isCalled: itemToRestore.isCalled === true, callMark: itemToRestore.callMark || null, callMarkTime: itemToRestore.callMarkTime }
        : null;
}

function restoredPickupMarksOf(itemToRestore: ParcelRow, preparedItem: ParcelRow, lostCodes: Set<string>) {
    return barcodeEntriesOf(itemToRestore.barcodes).map(({ barcode }) => barcode)
        .filter((barcode) => barcode && barcode.isClosed && !(barcode.code !== undefined && lostCodes.has(barcode.code)) && pickupBarcodeKey(barcode.code))
        .map((barcode) => ({ key: pickupBarcodeKey(barcode.code), phoneKey: getPickupPhoneKey(preparedItem), closed: true }));
}

function bindRestorePickup(pickupJournal: RestorePickupJournal | null, plan: RestorePickupPlan) {
    const { targetId, revenueScanDate, consumption, finalization, preparedItem, moneyKept, closedMarks, pickupMarks } = plan;
    const journalKeys = (moneyKept ? closedMarks : pickupMarks).map((mark) => mark.key);
    if (pickupMarks.length && (moneyKept || !pickupJournal)) throw new Error('PICKUP_ADMISSION_FAILED');
    if (pickupJournal && !(pickupJournal.setItem(targetId) && (!journalKeys.length || pickupJournal.add(revenueScanDate, journalKeys))
        && pickupJournal.bindRestore(consumption, finalization, preparedItem, journalKeys))) {
        if (!moneyKept) throw new Error('PICKUP_ADMISSION_FAILED');
        pickupJournal.release();
        return null;
    }
    return pickupJournal;
}

function settleRestorePickup(pickupJournal: RestorePickupJournal | null, pickupContext: PickupContext | null, plan: RestorePickupPlan) {
    const { targetId, revenueScanDate, moneyKept, closedMarks, pickupMarks } = plan;
    const restoredCollectedKeys = closedMarks.map((mark) => mark.key);
    if (pickupJournal && !pickupJournal.confirm(pickupMarks.map((mark) => mark.key)) && !moneyKept) throw new Error('PICKUP_ADMISSION_FAILED');
    const pickupApplied = pickupMarks.length ? markPickupBarcodes(revenueScanDate, pickupMarks, false, pickupContext) : null;
    if (pickupApplied) must(pickupJournal, 'pickupJournal').note(pickupApplied);
    if (moneyKept && closedMarks.length) {
        const phoneFollowed = healPickupKeysLeftRow(targetId, { scanDate: revenueScanDate, marks: closedMarks, existingOnly: true, commit: Promise.resolve(true),
            context: pickupJournal ? pickupContext : capturePickupContext(revenueScanDate) });
        if (pickupJournal) pickupJournal.note(phoneFollowed);
    }
    const collectedSync = restoredCollectedKeys.length
        ? Promise.resolve(pickupApplied?.commit).catch(() => null).then(() => reconcileCollectedHistory(targetId, restoredCollectedKeys).catch(() => null))
        : Promise.resolve(true);
    return pickupJournal ? pickupJournal.finish(collectedSync) : collectedSync.then(() => true);
}

function showRestoreResult(restoredId: string, targetId: string, lostCodes: Set<string>, pickupSaved: unknown) {
    refreshCurrentHistoryView();
    updateRecentPhonesList();
    if (lostCodes.size) {
        const lostList = [...lostCodes];
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Restore finished without codes that left the prepared row'), { zone: 'money', context: 'executeRestoreItem lost codes', itemId: restoredId, targetId, lostCount: lostList.length, lostBarcodes: lostList.slice(0, 20).join(' · ') });
        showToast(restoreLostCodesText(lostList));
    } else showToast(pickupSaved ? "✅ បានស្តារទិន្នន័យមកទីតាំងដើមវិញដោយសុវត្ថិភាព!" : "⏳ ស្តារបញ្ជីរួច — ស្ថិតិយកនៅរង់ចាំផ្ទៀងផ្ទាត់។");
}

function restoreRefusalShown(restoredId: string, error: RestoreFailure | null | undefined, restoreIsCurrent: () => boolean) {
    if (!restoreIsCurrent()) {
        if (window.ZoeErrors) ZoeErrors.capture(new Error('Restore stopped after a database switch'), { zone: 'money', context: 'executeRestoreItem session switch', itemId: restoredId });
        return true;
    }
    if (error?.message === 'RESTORE_CLOCK_UNTRUSTED') {
        showToast('⏳ នាឡិកាមិនទាន់បានផ្ទៀងផ្ទាត់។ សូមរង់ចាំ Sync ហើយសាកស្តារម្ដងទៀត។');
        return true;
    }
    if (error?.message === 'RESTORE_FINAL_UNKNOWN') {
        noteInterruptedRestore(restoredId, true);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: 'executeRestoreItem final result unknown', itemId: restoredId });
        showToast(RESTORE_FINAL_UNKNOWN_TEXT);
        return true;
    }
    if (error?.message === 'RESTORE_GENERATION_HOLD') {
        unfinishedRestoreNotice = '';
        showToast('⏳ វដ្តធុងសំរាមនេះមិនទាន់បានផ្ទៀងផ្ទាត់។ ការស្តារត្រូវបានរក្សាទុករង់ចាំ Sync ដោយមិនសន្មតទិន្នន័យថ្មី។');
        return true;
    }
    if (error && (error.message === 'RESTORE_RECOVERY_REQUIRED' || error.message === 'RESTORE_CANCEL_PENDING')) {
        if (error.message === 'RESTORE_RECOVERY_REQUIRED' && window.ZoeErrors) ZoeErrors.capture(new Error('Restore held: prepared row cannot be completed'), { zone: 'money', context: 'executeRestoreItem held', itemId: restoredId });
        showToast(error.message === 'RESTORE_RECOVERY_REQUIRED' ? RESTORE_RECOVERY_REQUIRED_TEXT : '⏳ កំពុងបញ្ចប់ការបោះបង់ស្តារ។ សូមរង់ចាំ Sync។');
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_FINAL') {
        showToast(ZTO_RESTORE_FINAL_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_UNVERIFIED') {
        showToast('⚠️ មិនទាន់អាចផ្ទៀងផ្ទាត់ស្ថានភាព ZTO បាន។ សូមភ្ជាប់បណ្តាញ ហើយសាកស្តារម្តងទៀត។');
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_UNCONFIRMED') {
        showToast(RESTORE_ZTO_UNCONFIRMED_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_ZTO_NEEDS_LOOKUP') {
        showToast(RESTORE_ZTO_NEEDS_LOOKUP_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_SHOP_MODE_UNSYNCED') {
        showToast(RESTORE_SHOP_MODE_UNSYNCED_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_POLICY_UNSET') {
        showToast(RESTORE_POLICY_UNSET_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_AUTHORITY_UNSET') {
        showToast(RESTORE_AUTHORITY_UNSET_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_PROJECT_MISMATCH') {
        showToast(RESTORE_PROJECT_MISMATCH_TEXT);
        return true;
    }
    if (error && error.message === 'RESTORE_LEDGER_PROOF_REQUIRED') {
        showToast('⚠️ មិនទាន់អាចស្តារបាន៖ ខ្វះភស្តុតាងប្រាក់ដែលបានដកតាមថ្ងៃ ឬខែ។ សូមឱ្យអ្នកថែទាំពិនិត្យទិន្នន័យ មិនបូកប្រាក់តាមការសន្មតទេ។');
        return true;
    }
    if (error && error.message === 'RESTORE_LEDGER_PENDING') {
        showToast('⏳ ការដកប្រាក់នៃកញ្ចប់នេះមិនទាន់បញ្ចប់នៅឧបករណ៍ដែលដក ឬសម្អាត — បើកឧបករណ៍នោះពេលមានបណ្តាញ រួចស្តារម្តងទៀត');
        return true;
    }
    if (error && error.message === 'RESTORE_LEDGER_UNSYNCED') {
        showToast('⏳ ស្ថិតិចំណូលមិនទាន់ Sync — សូមរង់ចាំបន្តិច ហើយស្តារម្តងទៀត');
        return true;
    }
    return false;
}

async function resyncAfterFailedRestore(restoredId: string, error: RestoreFailure | null | undefined, restoreIsCurrent: () => boolean) {
    const alreadyRestored = !!(error && (error.message === 'ALREADY_RESTORED' || error.message === 'RESTORE_CLAIM_LOST'));
    const waitText = error && ({
        RESTORE_IN_PROGRESS: '⏳ ឧបករណ៍ផ្សេងកំពុងស្តារកញ្ចប់នេះ — សូមរង់ចាំ។ ក្រោយ 2 នាទីនៅមិនទាន់ចប់ ➜ សូមចុច ⏳🔄 ក្នុង 🗑️ ម្តងទៀត។',
        ROW_OPERATION_BUSY: '⏳ បញ្ជីរបស់លេខទូរស័ព្ទនេះកំពុងបញ្ចូលកញ្ចប់ ឬផ្ទៀងប្រាក់ — សូមរង់ចាំបន្តិច រួចស្តារម្តងទៀត។',
        RESTORE_TARGET_CHANGED: '⏳ បញ្ជីរបស់លេខទូរស័ព្ទនេះទើបប្តូរពីឧបករណ៍ផ្សេង — សូមស្តារម្តងទៀត។'
    } as Record<string, string>)[error.message as string];
    if (alreadyRestored || error && error.message === 'RESTORE_IN_PROGRESS') {
        dropRestoreClaim(restoredId, error.message === 'ALREADY_RESTORED');
    }
    if (!alreadyRestored && !waitText) {
        noteInterruptedRestore(restoredId);
        console.error("Restore failed: ", restoredId, error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: "Restore failed: " });
    }
    try {
        const historyBeforeRead = dataState.scanHistory;
        const deletedBeforeRead = dataState.deletedItems;
        const [histSnap, delSnap] = await dbOp(Promise.all([must(firebaseState.fb, 'fb').get(firebaseState.dbRefHistory as NonNullable<typeof firebaseState.dbRefHistory>), must(firebaseState.fb, 'fb').get(firebaseState.dbRefDeleted as NonNullable<typeof firebaseState.dbRefDeleted>)]));
        if (!restoreIsCurrent()) return;
        if (dataState.scanHistory === historyBeforeRead) dataState.scanHistory = rawSnapshotToItemList(histSnap.val(), 'history').map(normalizeBarcodesOf);
        if (dataState.deletedItems === deletedBeforeRead) dataState.deletedItems = rawSnapshotToItemList(delSnap.val(), 'deleted').map(normalizeBarcodesOf);
    } catch (resyncError) {
        if (!restoreIsCurrent()) return;
        console.error("Resync after failed restore also failed: ", resyncError);
        if (window.ZoeErrors) ZoeErrors.capture(resyncError, { zone: 'money', context: "Resync after failed restore also failed: " });
    }
    if (alreadyRestored) {
        showToast("⚠️ ទិន្នន័យនេះត្រូវបានស្តារ ឬលុបចោលរួចហើយពី device ផ្សេង! ស្ថានភាពត្រូវបានធ្វើបច្ចុប្បន្នភាពវិញ។");
    } else if (waitText) {
        showToast(waitText);
    } else if (activeRestoreClaims.get(restoredId)?.finalUnknown) {
        showToast(RESTORE_FINAL_UNKNOWN_TEXT);
    } else {
        showToast("❌ ស្តារទិន្នន័យបរាជ័យ! ទិន្នន័យនៅរក្សាទុកដោយសុវត្ថិភាព ហើយអាចសាកល្បងម្តងទៀតបាន។\n\nមូលហេតុ: " + (storageRefused(error) ? STORAGE_FULL_TEXT : error && error.message ? error.message : error));
    }
    refreshCurrentHistoryView();
}

function noteRestoreFinal(restoredId: string, { token, targetId, finalizedAt }: RestoreFinalization) {
    const stored = storedRestoreClaims()[restoredId];
    const finals = stored?.token === token && Array.isArray(stored.finals) ? stored.finals : [];
    try { saveRestoreClaim(restoredId, { token, targetId, finals: [...finals, finalizedAt] }); } catch (e) { quietFailure('restore', e); }
}

function dropRestoreClaim(restoredId: string, receiptMayRemain: boolean) {
    activeRestoreClaims.delete(restoredId);
    const stored = storedRestoreClaims()[restoredId];
    const owed = receiptMayRemain && stored?.scope === liveShopScope() && stored.finals?.length;
    try { saveRestoreClaim(restoredId, owed ? { ...stored, spent: true } : null); } catch (e) { quietFailure('restore', e); }
}

export async function executeRestoreItem() {
    const restoredId = uiState.pendingRestoreId;
    if (!restoredId || !firebaseState.db || !firebaseState.fb || !firebaseState.dbRefDeleted) return;
    if (restoreInFlight.has(restoredId)) return;
    restoreInFlight.add(restoredId);
    closeModal('restoreWarningModal');
    uiState.pendingRestoreId = null;
    openRecentlyDeletedModal();
    const { restoreOwner, restoreIsCurrent } = captureRestoreSession();
    const stopIfSwitched = () => {
        if (!restoreIsCurrent()) throw new Error('RESTORE_SESSION_SWITCHED');
    };
    let pickupJournal: RestorePickupJournal | null = null;
    let pickupContext: PickupContext | null = null;
    let restoreBound = false;
    try {
        stopIfSwitched();
        if (!RESTORE_SAFE_ID.test(restoredId)) throw new Error('Unsafe id during restore');
        const existingClaim = knownRestoreClaimOf(restoredId);
        let token = existingClaim ? existingClaim.token : generateRestoreClaimToken();
        let targetId = existingClaim ? existingClaim.targetId : '';
        const previewSnap = await dbOp(firebaseState.fb.get(firebaseState.fb.ref(firebaseState.db, `zoew_recently_deleted_cod_dod/${restoredId}`)));
        const previewItem = restoreSourceOf(previewSnap, restoredId);
        const expiredClaim = existingClaim ? null : expiredRestoreClaimOf(previewItem);
        if (expiredClaim) {
            let adoptExpired = !previewItem.restoreAttestationId;
            if (!adoptExpired) {
                const oldTargetSnap = await dbOp(firebaseState.fb.get(firebaseState.fb.ref(firebaseState.db, `zoew_scan_history_cod_dod/${expiredClaim.targetId}`)));
                stopIfSwitched();
                adoptExpired = oldTargetSnap.exists() && oldTargetSnap.val()?.restoreClaimId === restoredId;
            }
            if (adoptExpired) {
                token = expiredClaim.token;
                targetId = expiredClaim.targetId;
            }
        }
        stopIfSwitched();
        const consumed = await readTrashConsumption(restoredId, must(restoreOwner, 'restoreOwner'));
        if (!consumed.ok || !trashSourceUnconsumed(previewItem, consumed.value)
            || !trashConsumptionOf(previewItem, 'restore', must(restoreOwner, 'restoreOwner'), token, targetId || restoredId)) throw new Error('RESTORE_GENERATION_HOLD');
        stopIfSwitched();
        if (restoreAwaitsLedgerView(previewItem)) throw new Error('RESTORE_LEDGER_UNSYNCED');
        await rejectBlockedRestore(previewItem);
        if (!targetId) {
            targetId = must(await findRestoreTargetId(previewItem), 'restore target');
            stopIfSwitched();
        }
        saveRestoreClaim(restoredId, { token, targetId });
        if (Array.isArray(previewItem.barcodes)) {
            await restoreLedgerKeyFor(previewItem, restoredId, []);
            stopIfSwitched();
        }
        let authorization;
        try {
            authorization = await verifyZtoRestoreStatus(previewItem, { token, targetId, current: restoreIsCurrent });
        } catch (caught) {
            const error = caught as RestoreFailure;
            stopIfSwitched();
            if (failureOf(error).message === 'RESTORE_ZTO_FINAL') {
                const source = error.source || previewItem;
                await rejectBlockedRestore(source, source.restoreClaim ? token : undefined, error.attestedTerminal);
            }
            throw error;
        }
        if (authorization.kind === 'already_applied') await rejectAppliedRestore(previewItem, restoredId, must(restoreOwner, 'restoreOwner'), { token, targetId }, stopIfSwitched);
        stopIfSwitched();
        await rejectBlockedRestore(previewItem);
        if (Array.isArray(previewItem.barcodes)) {
            await restoreLedgerKeyFor(previewItem, restoredId, []);
            stopIfSwitched();
        }
        const moneyKept = !trashReasonDeducted(previewItem);
        const previewPickupKeys = closedPickupKeysOf(previewItem);
        if (previewPickupKeys.length) {
            if (moneyKept) await settlePickupBeforeMove(previewItem, restoreIsCurrent);
            stopIfSwitched();
            pickupJournal = pickupIntentTracker(restoreIsCurrent, targetId, 'restore');
            pickupContext = await pickupJournal.prepare(previewItem.scanDate || getFormattedDate(), previewPickupKeys, moneyKept);
            if (!pickupContext || !pickupJournal.start()) {
                if (!moneyKept) throw new Error('PICKUP_ADMISSION_FAILED');
                pickupJournal.release();
                pickupJournal = null;
            }
            stopIfSwitched();
        }
        const restoreClock = captureClockOperation();
        if (!restoreClock.current()) throw new Error('RESTORE_CLOCK_UNTRUSTED');
        saveRestoreClaim(restoredId, { token, targetId });
        const claimed = authorization.kind === 'allow'
            ? { item: cloneRestoreItem(authorization.source as DeletedParcelRow), targetId }
            : await claimDeletedItemForRestore(restoredId, token, targetId, previewItem, restoreIsCurrent);
        stopIfSwitched();
        targetId = claimed.targetId;
        saveRestoreClaim(restoredId, { token, targetId });
        activeRestoreClaims.set(restoredId, { token, targetId });

        const claimedSource = cloneRestoreItem(claimed.item);
        if (!trashConsumptionOf(claimedSource, 'restore', must(restoreOwner, 'restoreOwner'), token, targetId)) throw new Error('RESTORE_GENERATION_HOLD');
        const itemToRestore = claimed.item;
        await rejectBlockedRestore(itemToRestore, token);
        if (restoreAwaitsLedgerView(itemToRestore)) throw new Error('RESTORE_LEDGER_UNSYNCED');
        const restoredTrash = { trashReason: itemToRestore.trashReason, deletedAt: itemToRestore.deletedAt, scanDate: itemToRestore.scanDate, isFromDeletion: itemToRestore.isFromDeletion, barcodes: cloneRestoreItem(itemToRestore)?.barcodes, deducted: barcodeEntriesOf(itemToRestore.barcodes).some(({ barcode }) => barcode?.isDeducted) };
        const { appliedRevenueDeltas, revenueScanDate } = refreshRestoredItem(itemToRestore, restoreClock);
        const restoredLedgerKey = await restoreLedgerKeyFor(restoredTrash, restoredId, appliedRevenueDeltas);
        stopIfSwitched();
        const applyRestoreMergeInto: RestoreMerge = (target, addedCodes, insertMissing = true) => restoreMergeInto(target, itemToRestore, restoredId, addedCodes, insertMissing);

        let prepared = await applyClaimedRestoreToHistory(targetId, restoredId, token, itemToRestore, applyRestoreMergeInto, restoreIsCurrent, restoreClock);
        stopIfSwitched();
        if (prepared.targetChanged) {
            targetId = generateUniqueId();
            saveRestoreClaim(restoredId, { token, targetId });
            await moveRestoreTarget(claimedSource, restoredId, { token, targetId }, restoreIsCurrent);
            stopIfSwitched();
            activeRestoreClaims.set(restoredId, { token, targetId });
            prepared = await applyClaimedRestoreToHistory(targetId, restoredId, token, itemToRestore, applyRestoreMergeInto, restoreIsCurrent, restoreClock);
            stopIfSwitched();
        }
        if (prepared.targetChanged || !prepared.item) throw new Error('RESTORE_TARGET_CHANGED');
        await rejectBlockedRestore(claimedSource, token);
        stopIfSwitched();
        const callPatch = newerCallMarkOf(itemToRestore, prepared.item);
        const lostCodes = new Set(prepared.lost || []);
        const closedMarks = restoredPickupMarksOf(itemToRestore, prepared.item, lostCodes);
        const pickupMarks = trashReasonDeducted(claimedSource) ? closedMarks : [];
        const consumption = trashConsumptionOf(claimedSource, 'restore', must(restoreOwner, 'restoreOwner'), token, targetId);
        const finalization = { token, targetId, finalizedAt: getServerNow() };
        const pickupPlan = { targetId, revenueScanDate, consumption, finalization, preparedItem: prepared.item, moneyKept, closedMarks, pickupMarks };
        pickupJournal = bindRestorePickup(pickupJournal, pickupPlan);
        restoreBound = true;
        noteRestoreFinal(restoredId, finalization);
        await finalizeClaimedRestore(restoredId, token, targetId, appliedRevenueDeltas, restoredLedgerKey, callPatch, lostCodes.size > 0 && !barcodeEntriesOf(prepared.item.barcodes).length,
            consumption, finalization, claimedSource);
        stopIfSwitched();
        const pickupSaved = await settleRestorePickup(pickupJournal, pickupContext, pickupPlan);
        stopIfSwitched();
        dropRestoreClaim(restoredId, true);
        if (!pickupJournal || pickupSaved) await clearRestoreFinalization(restoredId, token, restoreIsCurrent).then(() => dropRestoreClaim(restoredId, false), quietly('restore'));
        stopIfSwitched();
        void forgetTrashGone(restoredId, revenueScanDate);
        showRestoreResult(restoredId, targetId, lostCodes, pickupSaved);
    } catch (caught) {
        const error = caught as RestoreFailure | null | undefined;
        if (pickupJournal && !restoreBound && restoreIsCurrent()) pickupJournal.abort();
        if (!restoreRefusalShown(restoredId, error, restoreIsCurrent)) await resyncAfterFailedRestore(restoredId, error, restoreIsCurrent);
    } finally {
        if (pickupJournal) pickupJournal.release();
        restoreInFlight.delete(restoredId);
        if (restoreIsCurrent() && modalIsOpen('recentlyDeletedModal')) renderRecentlyDeleted();
    }
}

export function promptPermanentDelete(id?: string) {
    uiState.pendingPermanentDeleteId = id ?? null;
    setModalDisplay('recentlyDeletedModal', 'none');
    openModalHelper('permanentDeleteWarningModal');
}

export function cancelPermanentDelete() {
    uiState.pendingPermanentDeleteId = null;
    closeModal('permanentDeleteWarningModal');
    openRecentlyDeletedModal();
}

export async function executePermanentDelete() {
    const id = uiState.pendingPermanentDeleteId;
    uiState.pendingPermanentDeleteId = null;
    closeModal('permanentDeleteWarningModal');
    if (!id) { openRecentlyDeletedModal(); return; }
    const item = dataState.deletedItems.find(candidate => candidate.id === id);
    if (!item || trashRowBusy(id)) { openRecentlyDeletedModal(); return; }
    const source = JSON.parse(JSON.stringify(item));
    const owner = { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration,
        uid: firebaseState.auth?.currentUser?.uid, scope: liveShopScope() };
    const current = () => owner.db === firebaseState.db && owner.sdk === firebaseState.fb && owner.generation === firebaseState.authGeneration
        && owner.uid === firebaseState.auth?.currentUser?.uid && owner.scope === liveShopScope();
    const refresh = async () => {
        const displayed = dataState.deletedItems;
        const fresh = await readRestoreServerNode<DeletedParcelRow>(owner.sdk as BackendSdk, owner.db as BackendDatabase, 'zoew_recently_deleted_cod_dod/' + id);
        if (!current() || dataState.deletedItems !== displayed) return;
        const visible = rawSnapshotToItemList(fresh === null ? {} : { [id]: fresh && typeof fresh === 'object' && !Array.isArray(fresh) ? { ...fresh, id } : fresh }, 'deleted')
            .map(normalizeBarcodesOf)[0];
        const index = dataState.deletedItems.findIndex(candidate => candidate.id === id);
        if (!visible) { if (index !== -1) dataState.deletedItems.splice(index, 1); }
        else if (index === -1) dataState.deletedItems.push(visible);
        else dataState.deletedItems.splice(index, 1, visible);
        renderRecentlyDeleted();
    };
    try {
        purgeInFlight.add(id);
        openRecentlyDeletedModal();
        const released = await releaseStaleRestoreClaimForPurge(id, current);
        if (!current()) return;
        if (!released || !await settlePickupBeforeMove(source, current)) throw new Error('REGISTRY_PURGE_HOLD');
        if (!current()) return;
        void noteTrashGone(source);
        const done = await notifyIfSlow(purgeTrashWithRegistry(source), TRASH_WRITE_SLOW_NOTICE_MS,
            '⏳ កំពុងផ្ទៀងការលុប និងសិទ្ធិ Barcode… ទិន្នន័យនៅរង់ចាំរហូតដល់មានភស្តុតាង។');
        if (!current()) return;
        if (!done) throw new Error(done === null ? 'REGISTRY_PURGE_DEDUCTION_PENDING' : 'REGISTRY_PURGE_HOLD');
        await refresh();
    } catch (error) {
        if (!current()) return;
        try { await refresh(); } catch (readError) { quietFailure('restore', readError); }
        if (current()) showToast(failureOf(error).message === 'REGISTRY_PURGE_DEDUCTION_PENDING'
            ? '⏳ ការដកប្រាក់នៃកញ្ចប់នេះមិនទាន់បញ្ចប់នៅឧបករណ៍ដែលដក ឬសម្អាត — បើកឧបករណ៍នោះពេលមានបណ្តាញ ឬរង់ចាំ ៖ ពេលផុតរយៈរក្សាទុកក្នុងធុងសំរាម App ដកប្រាក់ និងលុបដោយខ្លួនឯង'
            : '⏳ ការលុបមិនទាន់បានផ្ទៀងបញ្ចប់។ សូមរង់ចាំ Sync ហើយពិនិត្យធុងសំរាមម្ដងទៀត។');
    } finally {
        purgeInFlight.delete(id);
        if (current() && modalIsOpen('recentlyDeletedModal')) renderRecentlyDeleted();
    }
}
