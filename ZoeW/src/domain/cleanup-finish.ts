import { captureConnectionOperation } from '../services/connection-flow';
import { dataState } from '../core/state';
import { getServerNow } from '../core/clock';
import { TRASH_WRITE_SLOW_NOTICE_MS } from './time-limits';
import { notifyIfSlow, retryAsync } from '../services/network';
import { tellMoneyOutcome } from '../core/app-calls';
import { CLEANUP_STAGE_FLIP, CLEANUP_STAGE_SLOT, clearCleanupJournalEntry, markCleanupJournalLive, markCleanupJournalStage, noteCleanupJournalEntry, releaseCleanupOperation } from './cleanup-journal';
import { deductCleanupRevenue, settleCleanupDeduction } from './cleanup-ledger';
import { awaitReturnedItem, claimCleanupTrashSlot, restoreClaimedItemToScanHistory, showTrashCopy, trashSendTracker } from './cleanup-trash-slot';
import { quietFailure } from '../core/quiet';
import { cleanupMoveOf, noteCleanupSessionSwitch } from './cleanup-claim';
import type { BackendTransactionResult } from '../services/backend-types';
import type { ParcelRow } from './parcel';
import type { ClaimedTrash, CleanupFailure } from './cleanup-types';
import type { CleanupMove, CleanupRun } from './cleanup-claim';

function forgetCleanupEntry(trashItem: ClaimedTrash) {
    try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) { quietFailure('cleanup', journalErr); }
}

function dropTrashCopy(trashItem: ClaimedTrash) {
    const at = dataState.deletedItems.findIndex(i => i.id === trashItem.id);
    if (at !== -1) dataState.deletedItems.splice(at, 1);
}

function noteCleanupMove(run: CleanupRun, trashItem: ClaimedTrash, revenue: CleanupMove['revenue']) {
    const { entry } = run;
    try { markCleanupJournalLive(trashItem.id, run.operation); } catch (liveErr) { quietFailure('cleanup', liveErr); }
    try {
        noteCleanupJournalEntry({
            id: run.id,
            reason: run.reason,
            ...(entry?.journalId ? { journalId: entry.journalId } : {}),
            ...(entry?.claim ? { claim: entry.claim } : {}),
            journalAt: getServerNow(),
            stage: CLEANUP_STAGE_SLOT,
            trashItem: trashItem,
            revenue,
            ...(entry && Number.isSafeInteger(entry.pickupResetEpoch) ? { pickupDate: entry.pickupDate, pickupResetEpoch: entry.pickupResetEpoch, pickupUid: entry.pickupUid } : {})
        });
    } catch (journalErr) {
        console.error('Cleanup journal write failed', journalErr);
    }
}

async function returnUnsavedCleanup(run: CleanupRun, trashItem: ClaimedTrash, held: boolean, trashErr: CleanupFailure) {
    const { id, reason } = run;
    dropTrashCopy(trashItem);
    console.error('Trash write permanently failed for automatic cleanup of', id, trashErr);
    if (!run.current()) {
        noteCleanupSessionSwitch(run, 'trash', trashItem.id);
        return;
    }
    if (held) {
        if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Cleanup trash held after the history row was deleted'), { zone: 'money', context: 'claimAndCleanupItem trash held', itemId: id, reason, cause: trashErr?.message });
        tellMoneyOutcome({ kind: 'cleanup-waiting' });
        return;
    }
    if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(trashErr, { zone: 'money', context: 'claimAndCleanupItem trash write failed after retries', itemId: id, reason });

    try {
        await restoreClaimedItemToScanHistory(id, run.whole, run.partial);
        forgetCleanupEntry(trashItem);
    } catch (restoreErr) {
        if (awaitReturnedItem(restoreErr as CleanupFailure, trashItem, run.current, () => {}, 'claimAndCleanupItem')) return;
        console.error('Failed to restore item to scan history after trash write failure for', id, restoreErr);
        if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(restoreErr, { zone: 'money', context: 'claimAndCleanupItem restore-after-trash-failure also failed', itemId: id, reason });
        tellMoneyOutcome({ kind: 'cleanup-at-risk', itemId: id });
    }
}

async function saveCleanupTrash(run: CleanupRun, trashItem: ClaimedTrash): Promise<'saved' | 'elsewhere' | 'failed'> {
    let elsewhere = false;
    const trashSend = trashSendTracker();
    const writeTrash = () => (run.current() ? trashSend.claim(claimCleanupTrashSlot(trashItem, false, run.operation, run.owner)) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true })))
        .then((claimed) => { elsewhere = !claimed; });
    try {
        await notifyIfSlow(retryAsync(writeTrash, 4, 1500, captureConnectionOperation()),
            TRASH_WRITE_SLOW_NOTICE_MS,
            "⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងរក្សាទុកការសម្អាតស្វ័យប្រវត្តិ… សូមកុំបិទ App។", TRASH_WRITE_SLOW_NOTICE_MS * 4);
    } catch (e) {
        const trashErr = e as CleanupFailure;
        await returnUnsavedCleanup(run, trashItem, trashSend.holds(trashErr), trashErr);
        return 'failed';
    }
    return elsewhere ? 'elsewhere' : 'saved';
}

async function settleCleanupMoney(run: CleanupRun, trashItem: ClaimedTrash, revenue: NonNullable<CleanupMove['revenue']>) {
    const { id, reason } = run;
    const deduction = await deductCleanupRevenue(id, trashItem, revenue);
    if (deduction === 'stale' || !run.current()) {
        noteCleanupSessionSwitch(run, 'ledger', trashItem.id);
        return false;
    }
    if (deduction === 'deducted') {
        try { markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_FLIP, trashItem); } catch (journalErr) { quietFailure('cleanup', journalErr); }
        return settleCleanupDeduction(trashItem);
    }
    if (deduction === 'unread') console.warn('Automatic cleanup ledger read deferred until the network returns', id);
    else if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Automatic cleanup revenue awaits confirmation'), { zone: 'money', context: 'claimAndCleanupItem ledger ' + deduction, itemId: id, reason });
    tellMoneyOutcome({ kind: 'cleanup-money-pending' });
    return false;
}

export async function finishCleanup(run: CleanupRun, result: BackendTransactionResult<ParcelRow>) {
    const { entry } = run;
    if (!result.committed || (!run.whole && !run.partial)) {
        if (run.current() && entry) clearCleanupJournalEntry(entry.trashItem.id, entry.trashItem);
        return;
    }
    if (!run.current()) {
        noteCleanupSessionSwitch(run, 'claim', entry && entry.trashItem.id);
        return;
    }
    const landed = result.partner === true;
    const { trashItem, revenue } = landed && run.landed || cleanupMoveOf(run);
    noteCleanupMove(run, trashItem, revenue);
    try {
        showTrashCopy(trashItem, landed);
        const saved = landed ? 'saved' : await saveCleanupTrash(run, trashItem);
        if (saved === 'failed') return;
        if (!run.current()) {
            noteCleanupSessionSwitch(run, 'trash', trashItem.id);
            return;
        }
        if (saved === 'elsewhere') dropTrashCopy(trashItem);
        else if (revenue && !await settleCleanupMoney(run, trashItem, revenue)) return;
        forgetCleanupEntry(trashItem);
    } finally {
        try { releaseCleanupOperation(null, run.operation); } catch (liveErr) { quietFailure('cleanup', liveErr); }
    }
}
