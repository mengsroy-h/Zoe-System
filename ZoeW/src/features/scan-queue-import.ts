import { captureClockOperation, getServerNow } from '../core/clock';
import { getZoneDateKey } from '../core/timezone';
import { generateUniqueId } from '../domain/barcode';
import { claimBarcodeInRegistry, isBarcodeAlreadyUsed, releaseLateBarcodeClaim } from '../domain/registry';
import { type DataSource } from './data-source';
import { armLateWrite, withTimeout } from '../services/network';
import { finishPendingScan, notePendingScan, pendingScanIsCurrent, preparePendingScan, releasePendingScan, releasePendingScanAfter, scanEvidenceRefusalText, type PendingScanHandle, warnPendingScans } from '../services/scan-pending';
import { cancelScanOperation, commitScanBatchOnServer, scanCommitItem } from '../services/scan-operation';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { quietFailure } from '../core/quiet';
import { failureOf } from '../core/check';
import { noteKnownOrigins } from './known-origin';
import { SCAN_COMMIT_NOT_STARTED, SCAN_QUEUE_MODE, scanQueueState, scanVerdictAt } from './scan-shared';
import type { BackendDatabase, BackendScanCommitItem, BackendScanCommitResult } from '../services/backend-types';
import type { ScanQueueRow } from './scan-shared';

export interface QueueEntry extends ScanQueueRow {
    key: string;
    operation?: string;
    freed?: boolean;
    src?: DataSource;
    tries: number;
    retryMark: number;
    retryGap: number;
}
type EvidenceRefusal = { code?: unknown; reason?: unknown };
type QueueCommitRow = { queuedRow: QueueEntry; handle: PendingScanHandle; item: BackendScanCommitItem };
type RowVerdict = 'next' | 'stop' | 'lost';
type LateWork = { work: Promise<unknown> | null };
export type ScanQueueRun = {
    queue: QueueEntry[]; db: BackendDatabase | null; current: () => boolean; sessionLive: () => boolean; publish: () => void;
    save: (barcode: string, phone: string, cod: number, dod: number, locker: string, stampMs: number | undefined, closedAtMs: number, handle: PendingScanHandle) => Promise<unknown>;
    settleLate: (handles: PendingScanHandle[], answer: BackendScanCommitResult | null) => void;
    finished: number; existing: number; saved: number; taken: number; pending: number; failed: number; refusal: string; stop: boolean;
    done: Set<QueueEntry>; takenRows: Set<QueueEntry>; waitingRows: Set<QueueEntry>; origins: { code: string; from: string }[];
};

export const SCAN_QUEUE_IMPORT_CONCURRENCY = 4;
export const SCAN_QUEUE_COMMIT_CHUNK = 8;
export const SCAN_QUEUE_ROW_TIMEOUT_MS = 15000;
const SCAN_QUEUE_COMMIT_TIMEOUT_MS = 30000;
export const SCAN_QUEUE_UNSAVED_NOTE = '⚠️ បញ្ចូលមិនបាន — សូមចុច «បញ្ចូល» ម្ដងទៀត';

export function showQueueProgress(run: ScanQueueRun) {
    scanQueueState.progress = '⏳ កំពុងបញ្ចូល ' + run.finished + '/' + run.queue.length + '...';
}

export function settleQueueRow(run: ScanQueueRun, queuedRow: QueueEntry, kind: 'saved' | 'existing' | 'taken' | 'pending' | 'failed') {
    if (kind === 'failed' || kind === 'pending' && queuedRow.state === 'found') {
        run.failed++;
        queuedRow.state = 'found';
        queuedRow.note = SCAN_QUEUE_UNSAVED_NOTE;
        return;
    }
    queuedRow.state = 'saving';
    run.done.add(queuedRow);
    if (kind === 'saved') { run.saved++; if (queuedRow.from) run.origins.push({ code: queuedRow.code, from: queuedRow.from }); }
    else if (kind === 'existing') run.existing++;
    else if (kind === 'taken') { run.taken++; run.takenRows.add(queuedRow); }
    else {
        run.pending++;
        run.waitingRows.add(queuedRow);
        noteKnownOrigins([{ code: queuedRow.code, from: queuedRow.from }]);
    }
}

function openQueueEvidence(queuedRow: QueueEntry) {
    const handle = preparePendingScan(queuedRow.code, queuedRow.cod, queuedRow.dod, 0, SCAN_QUEUE_MODE, 2, undefined, undefined, captureClockOperation(), queuedRow.src);
    queuedRow.operation = handle.record.id;
    return handle;
}

function dropUnsentRows(rows: QueueCommitRow[]) {
    rows.forEach(({ handle }) => { finishPendingScan(handle, 'not-started'); releasePendingScan(handle); });
}

async function prepareQueueChunk(run: ScanQueueRun, chunk: QueueEntry[]): Promise<QueueCommitRow[] | 'stop' | 'lost'> {
    const rows: QueueCommitRow[] = [];
    let broke = false;
    for (const queuedRow of chunk) {
        if (!run.current()) break;
        if (isBarcodeAlreadyUsed(queuedRow.code)) { settleQueueRow(run, queuedRow, 'existing'); run.finished++; continue; }
        let handle;
        try {
            handle = openQueueEvidence(queuedRow);
            notePendingScan(handle, 'claim-pending');
            rows.push({ queuedRow, handle, item: await scanCommitItem(handle, queuedRow.phone, 'N/A', 0, generateUniqueId()) });
        } catch (e) {
            if (handle) { finishPendingScan(handle, 'not-started'); releasePendingScan(handle); }
            if (!run.current()) break;
            run.refusal = scanEvidenceRefusalText(e as EvidenceRefusal, true);
            broke = true;
            break;
        }
    }
    if (!run.current()) { rows.forEach(({ handle }) => releasePendingScan(handle)); return 'lost'; }
    if (!broke) return rows;
    dropUnsentRows(rows);
    return 'stop';
}

function settleQueueAnswer(run: ScanQueueRun, { queuedRow, handle }: QueueCommitRow, status: string) {
    if (status === 'applied' || status === 'replayed') {
        finishPendingScan(handle, 'saved-and-ledger-confirmed');
        settleQueueRow(run, queuedRow, 'saved');
    } else if (status === 'taken') {
        finishPendingScan(handle, 'not-started');
        settleQueueRow(run, queuedRow, 'taken');
    } else if (status === 'bad_request') {
        finishPendingScan(handle, 'not-started');
        settleQueueRow(run, queuedRow, 'failed');
    } else if (SCAN_COMMIT_NOT_STARTED.has(status) && finishPendingScan(handle, 'not-started')) {
        settleQueueRow(run, queuedRow, 'failed');
    } else {
        try { notePendingScan(handle, 'hold'); } catch (e) { quietFailure('scan-queue', e); }
        settleQueueRow(run, queuedRow, 'pending');
    }
    releasePendingScan(handle);
    run.finished++;
}

async function commitQueueChunk(run: ScanQueueRun, rows: QueueCommitRow[]): Promise<RowVerdict | 'unsupported'> {
    const commit = commitScanBatchOnServer(run.db as BackendDatabase, rows.map((x) => x.item), run.current);
    commit.catch(() => null).then(() => { if (!run.current()) rows.forEach(({ handle }) => releasePendingScan(handle)); });
    let out = null;
    try {
        out = await withTimeout(commit, SCAN_QUEUE_COMMIT_TIMEOUT_MS, 'Save timed out');
    } catch (e) {
        if (!run.current()) return 'lost';
        const late = commit.then((answer) => run.settleLate(rows.map((x) => x.handle), answer));
        rows.forEach(({ queuedRow, handle }) => {
            try { notePendingScan(handle, 'hold'); } catch (x) { quietFailure('scan-queue', x); }
            releasePendingScanAfter(handle, late);
            settleQueueRow(run, queuedRow, 'pending');
        });
        run.finished += rows.length;
        return 'stop';
    }
    if (!run.current()) return 'lost';
    if (!out) { dropUnsentRows(rows); return 'unsupported'; }
    for (const [i, row] of rows.entries()) settleQueueAnswer(run, row, scanVerdictAt(out, i).status);
    return 'next';
}

export async function commitQueueInBatches(run: ScanQueueRun): Promise<QueueEntry[] | null> {
    let oneByOne: QueueEntry[] = [];
    for (let at = 0; at < run.queue.length && !run.stop; at += SCAN_QUEUE_COMMIT_CHUNK) {
        if (!run.current()) return null;
        if (navigator.onLine === false) { run.stop = true; break; }
        const rows = await prepareQueueChunk(run, run.queue.slice(at, at + SCAN_QUEUE_COMMIT_CHUNK));
        if (rows === 'lost') return null;
        if (rows === 'stop') { run.stop = true; break; }
        if (rows.length) {
            const verdict = await commitQueueChunk(run, rows);
            if (verdict === 'lost') return null;
            if (verdict === 'stop') { run.stop = true; break; }
            if (verdict === 'unsupported') { oneByOne = run.queue.slice(at).filter((e) => !run.done.has(e)); break; }
        }
        showQueueProgress(run);
    }
    if (!run.current()) return null;
    warnPendingScans();
    return oneByOne;
}

async function claimQueueRow(run: ScanQueueRun, queuedRow: QueueEntry, handle: PendingScanHandle, late: LateWork): Promise<RowVerdict | null> {
    const claimPromise = claimBarcodeInRegistry(queuedRow.code, handle);
    let claim = 'unknown';
    try {
        claim = await withTimeout(claimPromise, SCAN_QUEUE_ROW_TIMEOUT_MS, 'Barcode claim timed out');
    } catch (e) {
        if (run.current()) releaseLateBarcodeClaim(claimPromise, queuedRow.code, handle);
        claim = e && failureOf(e).message === 'Barcode claim timed out' ? 'stalled' : 'unknown';
        if (claim === 'stalled') late.work = claimPromise;
    }
    if (!run.current()) return 'lost';
    if (claim === 'taken') { settleQueueRow(run, queuedRow, 'taken'); return 'next'; }
    if (claim === 'stalled') { settleQueueRow(run, queuedRow, 'failed'); return 'stop'; }
    if (claim !== 'claimed') { settleQueueRow(run, queuedRow, 'failed'); return 'next'; }
    try { notePendingScan(handle, 'claimed'); }
    catch (e) {
        if (run.current() && pendingScanIsCurrent(handle)) cancelScanOperation(handle);
        settleQueueRow(run, queuedRow, 'failed');
        return 'stop';
    }
    return null;
}

async function saveQueueRow(run: ScanQueueRun, queuedRow: QueueEntry, handle: PendingScanHandle, late: LateWork): Promise<RowVerdict> {
    const rollback = () => { if (run.sessionLive()) cancelScanOperation(handle); };
    const savePromise = run.save(queuedRow.code, queuedRow.phone, queuedRow.cod, queuedRow.dod, 'N/A', handle.record.createdAt, 0, handle);
    try {
        const status = await withTimeout(savePromise, SCAN_QUEUE_ROW_TIMEOUT_MS, 'Save timed out');
        if (!run.current()) return 'lost';
        settleQueueRow(run, queuedRow, status === true ? 'saved' : 'pending');
    } catch (e) {
        if (!run.current()) return 'lost';
        if (e && failureOf(e).message === 'Save timed out') {
            late.work = savePromise;
            settleQueueRow(run, queuedRow, 'pending');
            armLateWrite(savePromise, () => { if (run.sessionLive()) refreshCurrentHistoryView(); }, rollback, 'Scan queue import save');
            return 'stop';
        }
        rollback();
        settleQueueRow(run, queuedRow, 'failed');
    }
    return 'next';
}

async function importQueueRow(run: ScanQueueRun, queuedRow: QueueEntry): Promise<RowVerdict> {
    if (!run.current()) return 'lost';
    if (isBarcodeAlreadyUsed(queuedRow.code)) { settleQueueRow(run, queuedRow, 'existing'); return 'next'; }
    let handle;
    try {
        handle = openQueueEvidence(queuedRow);
        notePendingScan(handle, 'claim-pending');
    } catch (e) {
        if (handle) finishPendingScan(handle, 'not-started');
        releasePendingScan(handle);
        if (!run.current()) return 'lost';
        run.refusal = scanEvidenceRefusalText(e as EvidenceRefusal, true);
        return 'stop';
    }
    const late: LateWork = { work: null };
    try {
        return await claimQueueRow(run, queuedRow, handle, late) || await saveQueueRow(run, queuedRow, handle, late);
    } finally {
        releasePendingScanAfter(handle, late.work);
        if (run.current()) warnPendingScans();
    }
}

export async function importQueueInLanes(run: ScanQueueRun, rows: QueueEntry[], laneLimit: number) {
    const lanes = new Map<string, QueueEntry[]>();
    const today = getZoneDateKey(getServerNow(), 0);
    rows.forEach((queuedRow) => {
        const key = queuedRow.phone + '|' + today;
        const lane = lanes.get(key);
        if (lane) lane.push(queuedRow); else lanes.set(key, [queuedRow]);
    });
    const laneList = Array.from(lanes.values());
    let next = 0;
    const worker = async () => {
        while (!run.stop && next < laneList.length) {
            const lane = laneList[next++] ?? [];
            for (const queuedRow of lane) {
                if (run.stop) return;
                if (navigator.onLine === false) { run.stop = true; return; }
                const verdict = await importQueueRow(run, queuedRow);
                run.finished++;
                if (run.current()) { showQueueProgress(run); run.publish(); }
                if (verdict !== 'next') { run.stop = true; return; }
            }
        }
    };
    await Promise.all(laneList.slice(0, laneLimit).map(worker));
}

export function takeBackUnsavedRows(run: ScanQueueRun, closedElsewhere: Set<string>) {
    run.done.forEach((e) => {
        if ((e.state === 'found' || run.waitingRows.has(e) && closedElsewhere.has(e.code)) && run.done.delete(e)) { run.pending--; settleQueueRow(run, e, 'failed'); }
    });
    run.takenRows.forEach((e) => { if (e.freed && run.done.delete(e)) { run.taken--; settleQueueRow(run, e, 'failed'); } });
}

export function scanQueueImportSummary(run: ScanQueueRun, missing: number) {
    const { saved, existing, taken, pending, failed, refusal } = run;
    const notTried = run.queue.filter((e) => !run.done.has(e) && e.state === 'found' && !e.note).length;
    const mark = saved ? '✅' : failed || notTried ? '⚠️' : pending ? '⏳' : 'ℹ️';
    const parts = [mark + ' បញ្ចូល ' + saved + ' កញ្ចប់'];
    if (existing) parts.push('ℹ️ មានរួច ' + existing);
    if (taken) parts.push('♻️ ស្ទួន ' + taken);
    if (pending) parts.push('⏳ កំពុងរក្សាទុក ' + pending);
    if (failed) parts.push('⚠️ បរាជ័យ ' + failed);
    if (notTried) parts.push('⏸️ មិនទាន់បញ្ចូល ' + notTried + (refusal ? '' : ' (បណ្ដាញមិនឆ្លើយ ➜ ឈប់)'));
    if (missing) parts.push('⚠️ រកមិនឃើញ ' + missing + ' (នៅក្នុងជួរ)');
    return parts.join(' · ') + (refusal ? ' — ' + refusal : '');
}
