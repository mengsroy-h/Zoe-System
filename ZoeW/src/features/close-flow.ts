import { rowOperationActive } from '../services/row-operation-lock';
import { firebaseState } from '../core/state';
import { must } from '../core/check';
import { RESTORE_IN_PROGRESS_CLOSE_TEXT, TRASH_CLAIM_CLOSE_TEXT, ZTO_SIGNED_REOPEN_TEXT } from '../core/text';
import { healPickupKeysLeftRow, holdCollectedSettle, reapplyPickupMarks, reconcileCollectedHistory, revertPickupMarks } from '../domain/collected';
import { failPickupClose, pickupIntentTracker, preparePickupClose } from '../domain/pickup';
import { markPickupBarcodes } from '../domain/pickup-day';
import { armLateCommit, dbOp, dbOpStalled } from '../services/network';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { showToast } from '../ui/toast';
import { CLOSE_REVERTED_TEXT, CLOSE_UNPROVEN_TEXT } from './money-messages';
import type { ParcelRow } from '../domain/parcel';
import type { PickupApplied, PickupContext, PickupMark } from '../domain/statistics';
import type { BackendTransactionResult } from '../services/backend-types';
import type { RowFailure, RowResult } from './barcode-remove';

export type CloseRun = {
    id: string | undefined;
    desiredClosed: boolean;
    whole: boolean;
    current: () => boolean;
    journal: ReturnType<typeof pickupIntentTracker>;
    context: PickupContext;
    scanDate: string | null | undefined;
    applied: PickupApplied | null | undefined;
    serverMarks: PickupMark[] | null | undefined;
    serverApplied: boolean;
    signedRefused: boolean;
    restoreHeld: boolean;
    claimHeld: boolean;
    basisHeld: boolean;
    rowBusy: boolean;
};

type ClosePlan = { date: string; keys: string[]; adding: string[]; whole: boolean; closedAt?: number };

export type CloseWords = {
    label: string;
    failed: string;
    busy: string;
    moved: string;
    stalled: string;
    lateFailed: string;
    saved: (late: boolean) => string;
};

export type CloseSteps = {
    words: CloseWords;
    revertRow: () => void;
    keys: string[];
    landed?: (result: RowResult) => void;
    report?: (result: RowResult, saved: { collectedSaved: boolean; pickupSaved: boolean }) => void;
    silent?: boolean;
};

export function keptFields<T extends object, K extends keyof T>(from: T, names: K[]): [K, T[K]][] {
    return names.map((name) => [name, from[name]]);
}

export function putFieldsBack<T extends object, K extends keyof T>(to: T, kept: [K, T[K]][]) {
    kept.forEach(([name, value]) => {
        if (value !== undefined) to[name] = value;
        else delete to[name];
    });
}

export function closeSession() {
    const closeAuthGeneration = firebaseState.authGeneration;
    const closeDatabase = firebaseState.db;
    return () => closeAuthGeneration === firebaseState.authGeneration && closeDatabase === firebaseState.db;
}

export async function openCloseRun(id: string | undefined, row: ParcelRow | undefined, desiredClosed: boolean, current: () => boolean, plan: ClosePlan): Promise<CloseRun | null> {
    const journal = pickupIntentTracker(current, id);
    const context = await journal.prepare(plan.date, plan.keys, false, plan.adding);
    if (!context || !current() || !journal.startClose(row, desiredClosed, plan.whole, plan.closedAt)) { journal.release(); return null; }
    return {
        id, desiredClosed, whole: plan.whole, current, journal, context, scanDate: null, applied: null, serverMarks: null,
        serverApplied: false, signedRefused: false, restoreHeld: false, claimHeld: false, basisHeld: false, rowBusy: false
    };
}

export function markCloseHere(run: CloseRun, marks: PickupMark[] | null) {
    run.applied = marks ? markPickupBarcodes(run.scanDate as string, marks, false, run.context) : null;
    run.journal.note(run.applied);
}

export function beginCloseAttempt(run: CloseRun, currentItem: ParcelRow | null) {
    run.serverApplied = false;
    run.serverMarks = null;
    run.signedRefused = false;
    run.claimHeld = false;
    run.rowBusy = rowOperationActive(currentItem);
    run.basisHeld = run.rowBusy;
    return !run.rowBusy;
}

export function plannedClose(run: CloseRun, currentItem: ParcelRow | null) {
    const planned = run.journal.applyClose(currentItem);
    if (!planned) return null;
    run.restoreHeld = !!planned.restoreHeld;
    run.signedRefused = !!planned.signed;
    run.claimHeld = !!planned.claimed;
    if (planned.kind === 'conflict') { run.basisHeld = true; return { conflict: true, item: undefined }; }
    run.serverMarks = planned.marks;
    run.scanDate = must(currentItem, 'currentItem').scanDate;
    run.serverApplied = true;
    return { conflict: false, item: planned.item };
}

export function closeRowOf(run: CloseRun, currentItem: ParcelRow | null) {
    const prepared = preparePickupClose(currentItem, run.context.date) as { item: ParcelRow | null; restoreHeld: boolean };
    run.restoreHeld = prepared.restoreHeld;
    return prepared.item;
}

export function admitCloseMarks(run: CloseRun, currentItem: ParcelRow, marks: PickupMark[]) {
    run.serverMarks = marks;
    if (!run.journal.add(run.context.date, marks.map((mark) => mark.key))) return false;
    if (currentItem.scanDate) run.scanDate = currentItem.scanDate;
    return true;
}

function reconcilePickupDeltaWithServer(run: CloseRun) {
    const { id, journal, serverMarks } = run;
    if (!serverMarks) return;
    if (!journal.add(run.scanDate as string, serverMarks.map((mark) => mark.key)) || !journal.confirm(serverMarks.filter((mark) => mark.closed).map((mark) => mark.key))) return;
    run.applied = healPickupKeysLeftRow(id, reapplyPickupMarks(run.applied || { context: run.context }, serverMarks, run.scanDate, false, true));
    journal.note(run.applied);
    refreshCurrentHistoryView();
}

function revertClose(run: CloseRun, steps: CloseSteps) {
    if (!run.current()) return;
    steps.revertRow();
    if (!run.applied) return;
    run.journal.note(revertPickupMarks(run.applied));
    run.applied = null;
}

function refusedCloseText(run: CloseRun, words: CloseWords) {
    if (run.signedRefused) return ZTO_SIGNED_REOPEN_TEXT;
    if (run.restoreHeld) return RESTORE_IN_PROGRESS_CLOSE_TEXT;
    if (run.claimHeld) return TRASH_CLAIM_CLOSE_TEXT;
    return run.rowBusy ? words.busy : words.moved;
}

async function settleClose(run: CloseRun, steps: CloseSteps, closeResult: RowResult, late: boolean) {
    const { journal, current } = run;
    if (!current()) { journal.finish(); return false; }
    const acknowledged = closeResult?.committed ? journal.acknowledgedClose(closeResult.snapshot?.val()) : undefined;
    if (!run.serverApplied || !(closeResult && closeResult.committed) || acknowledged === null) {
        if (acknowledged !== null && (!run.basisHeld || journal.originalCloseAborted(closeResult))) journal.cancel();
        revertClose(run, steps);
        journal.finish();
        showToast(refusedCloseText(run, steps.words));
        return false;
    }
    if (acknowledged !== undefined) run.serverMarks = acknowledged;
    if (steps.landed) steps.landed(closeResult);
    reconcilePickupDeltaWithServer(run);
    const collectedSync = reconcileCollectedHistory(run.id, run.whole ? [...new Set([...steps.keys, ...(run.serverMarks || []).map((mark) => mark.key)])] : steps.keys);
    const pickupSettled = journal.finish(collectedSync);
    const saved = await Promise.all([collectedSync, pickupSettled]);
    if (!current()) return false;
    const collectedSaved = saved[0] === true, pickupSaved = saved[1] === true;
    if (steps.report) steps.report(closeResult, { collectedSaved, pickupSaved });
    if (!steps.silent && collectedSaved && pickupSaved) showToast(steps.words.saved(late));
    if (!pickupSaved) showToast('⏳ ស្ថានភាពបានរក្សាទុក — ស្ថិតិយកនៅរង់ចាំផ្ទៀងផ្ទាត់។');
    return true;
}

export async function sendClose(run: CloseRun, steps: CloseSteps, update: (currentItem: ParcelRow | null) => ParcelRow | null | undefined) {
    const { id, journal, current } = run, { words } = steps;
    const releaseSettle = run.desiredClosed ? holdCollectedSettle(id as string) : () => {};
    const healCollectedAfterFailure = (error: { txOutcome?: unknown } | null | undefined) => {
        if (!error || error.txOutcome === 'not-applied' || !current()) { releaseSettle(); return undefined; }
        const healed = reconcileCollectedHistory(id, steps.keys, undefined, undefined, true);
        void healed.finally(releaseSettle);
        return healed;
    };
    const settle = (result: RowResult, late: boolean) => settleClose(run, steps, result, late).finally(releaseSettle);
    let closeTx: Promise<BackendTransactionResult<ParcelRow>> | null = null;
    try {
        const sdk = must(firebaseState.fb, 'fb');
        closeTx = sdk.runTransaction(sdk.ref<ParcelRow>(must(firebaseState.db, 'db'), `zoew_scan_history_cod_dod/${id}`), (currentItem) => (current() ? update(currentItem) : undefined));
        return settle(await dbOp(closeTx), false);
    } catch (error) {
        if (!current()) { releaseSettle(); journal.finish(); return false; }
        if (dbOpStalled(error) && armLateCommit(closeTx, (lateResult) => settle(lateResult, true), (lateErr, lateResult) => {
            if (lateResult) return settle(lateResult, true);
            if (!current()) { releaseSettle(); journal.finish(); return; }
            revertClose(run, steps);
            showToast(failPickupClose(journal, lateErr, healCollectedAfterFailure) ? words.lateFailed : CLOSE_UNPROVEN_TEXT);
            if (lateErr && window.ZoeErrors) ZoeErrors.capture(lateErr, { zone: 'money', context: words.label + ' late transaction failed' });
        }, words.label)) {
            showToast(words.stalled);
            return;
        }
        console.error(words.failed, error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'money', context: words.failed });
        revertClose(run, steps);
        showToast(failPickupClose(journal, error as RowFailure, healCollectedAfterFailure) ? CLOSE_REVERTED_TEXT : CLOSE_UNPROVEN_TEXT);
        return false;
    }
}
