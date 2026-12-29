import type { DeletedParcelRow } from './parcel';
import { readCleanupJournal, cleanupJournalScope, cleanupJournalClaimMatches, cleanupJournalScopeMismatch, CLEANUP_STAGE_COLLECTED, CLEANUP_STAGE_FLIP, CLEANUP_STAGE_LEDGER, CLEANUP_STAGE_UNDO, clearCleanupJournalEntry, CLEANUP_STAGE_SLOT, CLEANUP_STAGE_MOVED, patchCleanupJournalEntry, CLEANUP_LEDGER_KEYED, cleanupStoredOutcome, markCleanupJournalStage, cleanupJournalLive, releaseCleanupJournalLive, cleanupResumeBarrier, withCleanupEntryOwnership } from './cleanup-journal';
import { firebaseState, dataState } from '../core/state';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { cleanupTrashUnconsumed, cleanupCollectedRestoreProven, cleanupTrashPurged, cleanupTrashRestored } from './cleanup-trash-slot';
import { stampTrashPolicy } from './barcode';
import { cleanupLedgerResult, undoCleanupRevenue, settleCleanupDeduction, deductCleanupLedgerKeyed, CLEANUP_NO_PRIOR, deductCleanupRevenue } from './cleanup-ledger';
import { finishCleanupCollected, resolveCleanupSlot, cleanupHistoryForRecovery } from './cleanup-collected';
import { dbOp, notifyIfSlow, retryAsync } from '../services/network';
import { saveSingleDeletedItemToFirebase } from '../services/history-write';
import { captureConnectionOperation } from '../services/connection-flow';
import { TRASH_WRITE_SLOW_NOTICE_MS } from './time-limits';
import { shopScopePending, liveShopScope } from '../core/shop-scope';
import { pendingTrashClaims, releaseLeftoverTrashClaims } from './trash-claim';
import { restoreAwaitsCancellation, resumeBlockedRestoreCancellations, showToast } from '../core/app-calls';
import { cleanupBarcodesBackInHistory } from './cleanup-row';

export async function resumeCleanupJournalEntry(trashId: string, expectedTrash?: DeletedParcelRow | null): Promise<string> {
    const entry = readCleanupJournal().find((e) => e.trashItem.id === trashId && e.scope === cleanupJournalScope() && e.actorUid === firebaseState.auth?.currentUser?.uid && (!expectedTrash || cleanupJournalClaimMatches(e, expectedTrash)));
    if (!entry) return '';
    const trashItem = entry.trashItem;
    if ((Number.isSafeInteger(entry.pickupResetEpoch) || entry.pickupHold) && entry.pickupUid !== firebaseState.auth?.currentUser?.uid) return '';
    if (cleanupJournalScopeMismatch(entry)) return '';
    const generationOwner = captureTrashGenerationOwner();
    if (!generationOwner || !firebaseState.isDatabaseConnected || (navigator.onLine as boolean) === false) return '';
    const collected = entry.stage === CLEANUP_STAGE_COLLECTED;
    const restoredStage = collected || entry.stage === CLEANUP_STAGE_FLIP || entry.stage === CLEANUP_STAGE_LEDGER;
    let restoreReceipt;
    if (!await cleanupTrashUnconsumed(trashItem, generationOwner, restoredStage)) {
        const proof = restoredStage && await cleanupCollectedRestoreProven(trashItem, generationOwner, undefined, entry);
        if (!proof) {
            if (!collected && entry.stage !== CLEANUP_STAGE_UNDO && await cleanupTrashPurged(trashItem, generationOwner)) {
                clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
                if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Cleanup journal retired: trash purged'), { zone: 'data', context: 'resumeCleanupJournalEntry purged', itemId: trashItem.id });
            } else if ((entry.stage === CLEANUP_STAGE_SLOT || entry.stage === CLEANUP_STAGE_MOVED) && await cleanupTrashRestored(trashItem, generationOwner)) {
                clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
                if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Cleanup journal retired: trash restored'), { zone: 'data', context: 'resumeCleanupJournalEntry restored', itemId: trashItem.id });
            }
            return '';
        }
        restoreReceipt = proof.receipt;
    }
    const priorMode = trashItem.trashMode;
    const priorBlocked = trashItem.restoreBlocked;
    stampTrashPolicy(trashItem, priorMode || 'local');
    if (priorMode !== trashItem.trashMode || priorBlocked !== trashItem.restoreBlocked) patchCleanupJournalEntry(trashId, { trashItem }, trashItem, entry.scope);
    const resumeDb = firebaseState.db;
    const resumeGeneration = firebaseState.authGeneration;
    const resumeIsCurrent = () => trashGenerationOwnerCurrent(generationOwner) && firebaseState.db === resumeDb && firebaseState.authGeneration === resumeGeneration;
    const rev = entry.revenue;
    let stage = entry.stage;
    const keyed = entry.ledger === CLEANUP_LEDGER_KEYED;
    if (stage === CLEANUP_STAGE_UNDO) return cleanupLedgerResult(trashItem.id, rev && keyed ? await undoCleanupRevenue(entry) : 'done', trashItem, entry.scope);
    if (stage === CLEANUP_STAGE_COLLECTED || restoreReceipt) return finishCleanupCollected(entry, cleanupStoredOutcome(entry), resumeIsCurrent, resumeDb, restoreReceipt);
    if (stage === CLEANUP_STAGE_FLIP) {
        const settled = rev ? await settleCleanupDeduction(entry.id, trashItem, rev, true, entry) : true;
        if (typeof settled === 'string') return cleanupLedgerResult(trashItem.id, settled, trashItem, entry.scope);
        if (settled) await finishCleanupCollected(entry, '', resumeIsCurrent, resumeDb);
        return '';
    }
    let outcome = '';
    if (stage === CLEANUP_STAGE_SLOT) {
        const slot = await resolveCleanupSlot(trashItem, entry.id, generationOwner);
        if (slot === 'wait' || !resumeIsCurrent()) return '';
        if (slot === 'elsewhere') {
            clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
            return '';
        }
        markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_MOVED, trashItem, entry.scope);
        stage = CLEANUP_STAGE_MOVED;
        if (slot === 'claimed') outcome = 'restored';
    }
    let present = false;
    try {
        const resumeSdk = firebaseState.fb;
        if (!resumeSdk || !resumeDb) throw new TypeError('CLEANUP_RESUME_BACKEND_MISSING');
        const snap = await dbOp(resumeSdk.get(resumeSdk.ref(resumeDb, `zoew_recently_deleted_cod_dod/${trashItem.id}`)));
        present = snap.exists();
    } catch (readErr) {
        return '';
    }
    if (!resumeIsCurrent()) return '';
    if (!present) {
        const history = await cleanupHistoryForRecovery(entry.id, trashItem, resumeDb);
        if (!history || !resumeIsCurrent()) return '';
        const back = cleanupBarcodesBackInHistory(trashItem, history);
        if (back === null) return '';
        if (stage !== CLEANUP_STAGE_MOVED) {
            if (!keyed || !rev) return finishCleanupCollected(entry, rev ? 'unverified' : '', resumeIsCurrent, resumeDb);
            if (back) return cleanupLedgerResult(trashItem.id, await undoCleanupRevenue(entry), trashItem, entry.scope);
            const deduction = await deductCleanupLedgerKeyed(trashItem, rev, entry.prior || CLEANUP_NO_PRIOR);
            if (deduction === 'deducted') return finishCleanupCollected(entry, '', resumeIsCurrent, resumeDb);
            return cleanupLedgerResult(trashItem.id, deduction, trashItem, entry.scope);
        }
        if (back) {
            clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
            return '';
        }
        try {
            await notifyIfSlow(retryAsync(() => (resumeIsCurrent() ? dbOp(saveSingleDeletedItemToFirebase(trashItem)) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true }))), 3, 1500, captureConnectionOperation()),
                TRASH_WRITE_SLOW_NOTICE_MS,
                "⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងបញ្ចប់ការសម្អាតដែលត្រូវរំខានពីមុន… សូមកុំបិទ App។", TRASH_WRITE_SLOW_NOTICE_MS * 4);
            outcome = 'restored';
        } catch (writeErr) {
            return '';
        }
        if (!resumeIsCurrent()) return '';
    }
    if (stage === CLEANUP_STAGE_MOVED && rev) {
        const deduction = await deductCleanupRevenue(entry.id, trashItem, rev);
        if (deduction === 'deducted') {
            markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_FLIP, trashItem, entry.scope);
            if (!(await settleCleanupDeduction(entry.id, trashItem, rev, false))) return outcome;
        } else {
            return outcome;
        }
    } else if (stage === CLEANUP_STAGE_LEDGER && rev) {
        if (!keyed) {
            outcome = 'unverified';
        } else {
            const deduction = await deductCleanupLedgerKeyed(trashItem, rev, entry.prior || CLEANUP_NO_PRIOR);
            if (deduction !== 'deducted') return cleanupLedgerResult(trashItem.id, deduction, trashItem, entry.scope);
            markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_FLIP, trashItem, entry.scope);
            if (!(await settleCleanupDeduction(entry.id, trashItem, rev, false))) return '';
            outcome = 'restored';
        }
    }
    return finishCleanupCollected(entry, outcome, resumeIsCurrent, resumeDb);
}

export async function resumeInterruptedCleanups() {
    if (dataState.cleanupResumeInFlight || !firebaseState.db || !firebaseState.fb || !firebaseState.dbRefDeleted || shopScopePending()) return;
    const resumeOwner = captureTrashGenerationOwner();
    if (!resumeOwner) return;
    const resumeIsCurrent = () => trashGenerationOwnerCurrent(resumeOwner) && !shopScopePending();
    for (const [trashId, owner] of cleanupJournalLive) {
        if (owner.db !== firebaseState.db || owner.generation !== firebaseState.authGeneration || owner.hold && !owner.hold()) releaseCleanupJournalLive(trashId, owner);
    }
    const claimScope = liveShopScope();
    if (pendingTrashClaims(claimScope).length) {
        const claimDb = firebaseState.db;
        const claimGeneration = firebaseState.authGeneration;
        await releaseLeftoverTrashClaims(claimScope, () => firebaseState.db === claimDb && firebaseState.authGeneration === claimGeneration);
    }
    if (!resumeIsCurrent() || dataState.cleanupResumeInFlight) return;
    const list = readCleanupJournal().filter(entry => entry.scope === cleanupJournalScope() && entry.actorUid === firebaseState.auth?.currentUser?.uid);
    if (!list.length && !dataState.deletedItems.some(restoreAwaitsCancellation)) return;
    dataState.cleanupResumeInFlight = true;
    let finishResume = () => {};
    const resumeBarrier = new Promise<void>((resolve) => { finishResume = resolve; });
    cleanupResumeBarrier.settled = resumeBarrier;
    let restored = 0;
    let unverified = 0;
    try {
        await resumeBlockedRestoreCancellations();
        for (let i = 0; i < list.length; i++) {
            if (!resumeIsCurrent()) return;
            const trashId = list[i].trashItem.id;
            let outcome = '';
            const owned = await withCleanupEntryOwnership(trashId, async () => {
                if (!resumeIsCurrent()) return;
                outcome = await resumeCleanupJournalEntry(trashId, list[i].trashItem);
            });
            if (!resumeIsCurrent()) return;
            if (!owned) continue;
            if (outcome === 'restored') restored++;
            else if (outcome === 'unverified') unverified++;
        }
    } catch (resumeErr) {
        if (!resumeIsCurrent()) return;
        console.error('resumeInterruptedCleanups failed', resumeErr);
        if (window.ZoeErrors) window.ZoeErrors.capture(resumeErr, { zone: 'money', context: 'resumeInterruptedCleanups' });
    } finally {
        if (cleanupResumeBarrier.settled === resumeBarrier) dataState.cleanupResumeInFlight = false;
        finishResume();
    }
    if (!resumeIsCurrent()) return;
    if (restored) showToast('✅ បញ្ចប់ការសម្អាតស្វ័យប្រវត្តិដែលត្រូវរំខានពីមុនវិញ ' + restored + ' កញ្ចប់។');
    if (unverified) {
        if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Interrupted cleanup resumed with unverified ledger'), { zone: 'money', context: 'resumeInterruptedCleanups unverified', itemCount: unverified });
        showToast('⚠️ កញ្ចប់ត្រូវបានស្តារចូលធុងសំរាមវិញ ប៉ុន្តែស្ថិតិប្រាក់មិនអាចផ្ទៀងផ្ទាត់បានទេ! សូមប្រាប់ Admin ពិនិត្យ។');
    }
}
