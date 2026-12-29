import type { DeletedParcelRow } from './parcel';
import { readCleanupJournal, cleanupJournalScope, cleanupJournalClaimMatches, cleanupJournalScopeMismatch, CLEANUP_STAGE_COLLECTED, CLEANUP_STAGE_FLIP, CLEANUP_STAGE_LEDGER, clearCleanupJournalEntry, CLEANUP_STAGE_SLOT, CLEANUP_STAGE_MOVED, patchCleanupJournalEntry, CLEANUP_LEDGER_KEYED, cleanupStoredOutcome, markCleanupJournalStage, cleanupJournalLive, releaseCleanupJournalLive, cleanupResumeBarrier, withCleanupEntryOwnership, cleanupClaimJournaled } from './cleanup-journal';
import { firebaseState, dataState } from '../core/state';
import { captureTrashGenerationOwner, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { cleanupCollectedRestoreProven, claimCleanupTrashSlot } from './cleanup-trash-slot';
import { stampTrashPolicy } from './barcode';
import { cleanupLedgerResult, settleCleanupDeduction, deductCleanupLedgerKeyed, CLEANUP_NO_PRIOR, deductCleanupRevenue } from './cleanup-ledger';
import { finishCleanupCollected } from './cleanup-collected';
import { notifyIfSlow, retryAsync } from '../services/network';
import { captureConnectionOperation } from '../services/connection-flow';
import { TRASH_WRITE_SLOW_NOTICE_MS } from './time-limits';
import { shopScopePending, liveShopScope } from '../core/shop-scope';
import { pendingTrashClaims, releaseLeftoverTrashClaims } from './trash-claim';
import { restoreAwaitsCancellation, resumeBlockedRestoreCancellations } from '../core/app-calls';
import type { CleanupResumeResult } from './cleanup-types';
import { cleanupMoveLanding, cleanupTrashStanding, cleanupRestoreMovedOn, cleanupWhereabouts, cleanupNowhereHeld, rekeyCleanupEntry } from './cleanup-standing';

export async function resumeCleanupJournalEntry(trashId: string, expectedTrash?: DeletedParcelRow | null): Promise<string> {
    const entry = readCleanupJournal().find((e) => e.trashItem.id === trashId && e.scope === cleanupJournalScope() && e.actorUid === firebaseState.auth?.currentUser?.uid && (!expectedTrash || cleanupJournalClaimMatches(e, expectedTrash)));
    if (!entry) return '';
    const trashItem = entry.trashItem;
    if ((Number.isSafeInteger(entry.pickupResetEpoch) || entry.pickupHold) && entry.pickupUid !== firebaseState.auth?.currentUser?.uid) return '';
    if (cleanupJournalScopeMismatch(entry)) return '';
    const generationOwner = captureTrashGenerationOwner();
    if (!generationOwner || !firebaseState.isDatabaseConnected || navigator.onLine === false) return '';
    const resumeDb = generationOwner.db;
    const resumeIsCurrent = () => trashGenerationOwnerCurrent(generationOwner);
    const noteConsumed = (finding: 'purged' | 'restored' | 'replaced') => {
        if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Cleanup journal retired: trash ' + finding), { zone: 'data', context: 'resumeCleanupJournalEntry ' + finding, itemId: trashItem.id });
    };
    const retire = (finding?: 'purged' | 'restored' | 'replaced') => {
        clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
        if (finding) noteConsumed(finding);
        return '';
    };
    const rev = entry.revenue;
    const keyed = entry.ledger === CLEANUP_LEDGER_KEYED;
    let stage = entry.stage;
    const early = stage === CLEANUP_STAGE_SLOT || stage === CLEANUP_STAGE_MOVED;
    const landing = stage === CLEANUP_STAGE_SLOT ? await cleanupMoveLanding(entry, generationOwner) : 'unsure';
    if (landing === 'wait' || !resumeIsCurrent()) return '';
    if (landing === 'never') return retire();
    const standing = await cleanupTrashStanding(trashItem, generationOwner);
    if (standing.state === 'wait' || !resumeIsCurrent()) return '';
    if (standing.state === 'purged') {
        if (stage !== CLEANUP_STAGE_COLLECTED) noteConsumed('purged');
        return finishCleanupCollected(entry, cleanupStoredOutcome(entry), resumeIsCurrent, resumeDb);
    }
    if (standing.state === 'restored') {
        if (early) return retire('restored');
        const proof = await cleanupCollectedRestoreProven(trashItem, generationOwner, standing.receipt, entry);
        if (!resumeIsCurrent()) return '';
        if (proof) return finishCleanupCollected(entry, cleanupStoredOutcome(entry), resumeIsCurrent, resumeDb, proof.receipt);
        return await cleanupRestoreMovedOn(trashItem, standing.receipt, generationOwner) && resumeIsCurrent() ? retire('restored') : '';
    }
    let outcome = '', gone = false;
    if (standing.state !== 'ours') {
        const landed = landing === 'landed', placed = stage !== CLEANUP_STAGE_SLOT;
        if (placed && standing.state === 'replaced') return retire('replaced');
        const where = await cleanupWhereabouts(entry, standing.occupant, landed, generationOwner);
        if (where === 'wait' || !resumeIsCurrent()) return '';
        if (where === 'elsewhere') return retire(placed ? 'replaced' : undefined);
        if (!landed && cleanupNowhereHeld(entry)) return '';
        if (standing.state === 'replaced') {
            await rekeyCleanupEntry(entry, generationOwner);
            return '';
        }
        gone = !early;
        if (!gone) {
            const { trashMode, restoreBlocked } = trashItem;
            stampTrashPolicy(trashItem, trashMode || 'local');
            if (trashMode !== trashItem.trashMode || restoreBlocked !== trashItem.restoreBlocked) patchCleanupJournalEntry(trashId, { trashItem }, trashItem, entry.scope);
            try {
                await notifyIfSlow(retryAsync(() => (resumeIsCurrent() ? claimCleanupTrashSlot(trashItem, undefined, undefined, generationOwner) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true }))), 3, 1500, captureConnectionOperation()),
                    TRASH_WRITE_SLOW_NOTICE_MS,
                    "⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងបញ្ចប់ការសម្អាតដែលត្រូវរំខានពីមុន… សូមកុំបិទ App។", TRASH_WRITE_SLOW_NOTICE_MS * 4);
            } catch (claimErr) {
                return '';
            }
            if (!resumeIsCurrent()) return '';
            outcome = 'restored';
        }
    }
    if (stage === CLEANUP_STAGE_COLLECTED) return finishCleanupCollected(entry, cleanupStoredOutcome(entry), resumeIsCurrent, resumeDb);
    if (stage === CLEANUP_STAGE_FLIP) {
        if (rev && !gone && !await settleCleanupDeduction(trashItem)) return '';
        return finishCleanupCollected(entry, '', resumeIsCurrent, resumeDb);
    }
    if (stage === CLEANUP_STAGE_SLOT) {
        markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_MOVED, trashItem, entry.scope);
        stage = CLEANUP_STAGE_MOVED;
    }
    if (stage === CLEANUP_STAGE_MOVED && rev) {
        const deduction = await deductCleanupRevenue(entry.id, trashItem, rev);
        if (deduction === 'deducted') {
            markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_FLIP, trashItem, entry.scope);
            if (!(await settleCleanupDeduction(trashItem))) return outcome;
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
            if (!gone && !(await settleCleanupDeduction(trashItem))) return '';
            outcome = gone ? '' : 'restored';
        }
    }
    return finishCleanupCollected(entry, outcome, resumeIsCurrent, resumeDb);
}

export async function resumeInterruptedCleanups(): Promise<CleanupResumeResult | undefined> {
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
        await releaseLeftoverTrashClaims(claimScope, () => firebaseState.db === claimDb && firebaseState.authGeneration === claimGeneration, cleanupClaimJournaled);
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
    if (unverified && window.ZoeErrors) {
        window.ZoeErrors.capture(new Error('Interrupted cleanup resumed with unverified ledger'), { zone: 'money', context: 'resumeInterruptedCleanups unverified', itemCount: unverified });
    }
    return { restored, unverified };
}
