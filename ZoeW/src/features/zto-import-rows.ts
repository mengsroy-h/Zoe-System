import { captureClockOperation, getServerNow } from '../core/clock';
import { dataState, firebaseState } from '../core/state';
import { getFormattedClockTime, getZoneDateKey } from '../core/timezone';
import { barcodeSignIdentity, generateUniqueId } from '../domain/barcode';
import { claimBarcodeInRegistry, isBarcodeAlreadyUsed, releaseBarcodesInRegistry, releaseLateBarcodeClaim } from '../domain/registry';
import { armLateWrite, withTimeout } from '../services/network';
import { cancelScanOperation, commitScanBatchOnServer, finishScanImportCollected, importPickupEpoch, scanCommitItem } from '../services/scan-operation';
import { finishPendingScan, notePendingScan, pendingScanIsCurrent, preparePendingScan, releasePendingScan, releasePendingScanAfter, scanEvidenceRefusalText, warnPendingScans } from '../services/scan-pending';
import { captureZtoSession, persistZtoImportVerdict, setZtoPickupVerdict, ztoSignedTimeMillis } from '../services/zto-verdicts';
import { quietFailure } from '../core/quiet';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { showToast } from '../ui/toast';
import { applyBarcodeCloseChange } from './barcode-ops';
import { addOrUpdateEntry } from './scan-action';
import { settleLateScanAnswer } from './scan-queue';
import { dropOptimisticBarcode, SCAN_COMMIT_NOT_STARTED, scanVerdictAt } from './scan-shared';
import { ztoListCloseTargets } from './zto-list-model';
import { setZtoListSyncNote } from './zto-palm-pull';
import { autoCloseBarcodeFromZto } from './zto-signed-sweep';
import type { ZtoListSyncResult } from '../core/state';
import type { ParcelBarcode } from '../domain/parcel';
import type { BackendDatabase, BackendScanCommitItem, CaughtFailure } from '../services/backend-types';
import type { ScanImportBinding, ScanImportProof } from '../services/scan-import-proof';
import type { ScanImportReport } from '../services/scan-operation';
import type { PendingScanHandle } from '../services/scan-pending';
import type { ZtoListFailure } from './zto-list-fetch';
import type { ZtoListRow } from './zto-list-model';

type ZtoImportEntry = { row: ZtoListRow; date: string; scanEvidence: PendingScanHandle; importProof?: ScanImportProof | undefined; item: BackendScanCommitItem };
type RowVerdict = 'next' | 'stop' | 'lost';
type LateWork = { work: Promise<unknown> | null };
export type ZtoImportRun = {
    session: ReturnType<typeof captureZtoSession>; clock: ReturnType<typeof captureClockOperation>; result: ZtoListSyncResult;
    total: number; rowTimeoutMs: number; started: number; finished: number; stop: boolean; stalled: boolean;
    saved: number; taken: number; failed: number; pending: number; takenOver: number; notTried: number; closedInZoew: number; closeNotTried: number;
    savedDates: Set<string>; origins: ReturnType<typeof ztoOriginOf>[];
};
const ZTO_IMPORT_COMMIT_SIZE = 8;

export const ztoOriginOf = (row: ZtoListRow) => ({ code: row.barcode, from: row.from });
const noteProgress = (run: ZtoImportRun) => setZtoListSyncNote('⏳ កំពុងបញ្ចូល ' + run.finished + '/' + run.total + '...');

export async function markZtoListRowPickedUp(code: string, signedAt?: string, createdAt?: number, settlementReport?: Partial<ScanImportReport>) {
    const item = dataState.scanHistory.find((i) => i && Array.isArray(i.barcodes)
        && i.barcodes.some((b) => b && b.code === code));
    if (!item || !item.id) return false;
    const barcode = (item.barcodes as ParcelBarcode[]).find((entry) => entry && entry.code === code);
    if (createdAt !== undefined && (!(Number(createdAt) > 0) || Number(barcode?.createdAt) !== Number(createdAt))) return false;
    const expectedSignIdentity = barcodeSignIdentity(item, barcode);
    try {
        const closedAt = ztoSignedTimeMillis(signedAt);
        const done = (await applyBarcodeCloseChange(item.id, code, true,
            { silent: true, showModal: false, expectedSignIdentity, settlementReport, ...(closedAt ? { closedAt } : {}) })) === true;
        if (done && !(createdAt !== undefined && barcode?.scanIntent)) setZtoPickupVerdict(code, true, signedAt);
        return done;
    } catch (e) {
        if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'money', context: 'markZtoListRowPickedUp', barcode: code });
        return false;
    }
}

function ztoListCloseStamp(row: Pick<ZtoListRow, 'closedAtZto' | 'signedAt'>, birth: number) {
    if (row.closedAtZto !== true) return 0;
    const signed = ztoSignedTimeMillis(row.signedAt);
    return signed && signed >= birth ? signed : getServerNow();
}

export function ztoListImportProof(result: ZtoListSyncResult, row: Pick<ZtoListRow, 'closedAtZto' | 'signedAt'>, birth: number, date: string): ScanImportProof | undefined {
    if (row.closedAtZto !== true) return undefined;
    const signedAt = ztoSignedTimeMillis(row.signedAt);
    return { v: 1 as const, provider: result.palm === true ? 'palm' as const : 'cookie' as const,
        observedAt: result.verifiedAt, signedAt: signedAt || result.verifiedServerAt, signedAtExact: !!signedAt,
        identity: JSON.stringify([date, birth, getFormattedClockTime(birth) + ' (' + date + ')', null]) };
}

function dropUnsentEntries(entries: ZtoImportEntry[]) {
    for (const entry of entries) { finishPendingScan(entry.scanEvidence, 'not-started'); releasePendingScan(entry.scanEvidence); }
}

async function prepareZtoImportChunk(run: ZtoImportRun, chunk: ZtoListRow[], epochs: Map<string, number | undefined>): Promise<ZtoImportEntry[] | 'stop' | 'lost'> {
    const entries: ZtoImportEntry[] = [];
    let failedAt = -1;
    for (const [i, row] of chunk.entries()) {
        if (isBarcodeAlreadyUsed(row.barcode)) { run.taken++; continue; }
        let scanEvidence;
        try {
            const clock = captureClockOperation();
            const birth = row.stampMs || getServerNow();
            const date = getZoneDateKey(birth, 0);
            const importProof = ztoListImportProof(run.result, row, birth, date);
            if (importProof && !epochs.has(date)) epochs.set(date, await importPickupEpoch(date));
            if (!run.session.current()) break;
            scanEvidence = preparePendingScan(row.barcode, row.cod, row.dod, birth, 'zto-import', 2, importProof,
                importProof ? epochs.get(date) : undefined, clock);
            notePendingScan(scanEvidence, 'claim-pending');
            const closedStampMs = ztoListCloseStamp(row, birth);
            entries.push({ row, date, scanEvidence, importProof,
                item: await scanCommitItem(scanEvidence, row.phone, 'N/A', closedStampMs, generateUniqueId()) });
        } catch (caught) {
            const e = caught as ZtoListFailure | null;
            if (scanEvidence) { finishPendingScan(scanEvidence, 'not-started'); releasePendingScan(scanEvidence); }
            if (!run.session.current()) break;
            run.failed++;
            showToast(scanEvidenceRefusalText(e, true));
            failedAt = i;
            break;
        }
    }
    if (!run.session.current()) {
        for (const entry of entries) finishPendingScan(entry.scanEvidence, 'not-started');
        for (const entry of entries) releasePendingScan(entry.scanEvidence);
        return 'lost';
    }
    if (failedAt >= 0) {
        dropUnsentEntries(entries);
        run.started += failedAt + 1 - entries.length;
        return 'stop';
    }
    run.started += chunk.length;
    return entries;
}

function settleZtoImportEntry(run: ZtoImportRun, { row, date, scanEvidence, importProof, item }: ZtoImportEntry, verdict: ReturnType<typeof scanVerdictAt>, actorUid: string | undefined) {
    if (verdict.status === 'applied' || verdict.status === 'replayed') {
        run.savedDates.add(date);
        run.origins.push(ztoOriginOf(row));
        if (!importProof) {
            run.saved++;
            finishPendingScan(scanEvidence, 'saved-and-ledger-confirmed');
        } else {
            const binding = { v: 1, provider: importProof.provider, scope: item.scope, actorUid, intent: verdict.opId,
                code: row.barcode, birth: item.birth, identity: importProof.identity } as ScanImportBinding;
            if (verdict.holderVerified === true && verdict.collectedSaved === true && verdict.pickupSaved === true
                && persistZtoImportVerdict(binding, importProof) === 'stored') {
                run.saved++;
                run.takenOver++;
                finishPendingScan(scanEvidence, 'saved-and-ledger-confirmed');
            } else {
                try { notePendingScan(scanEvidence, 'collected-pending', verdict.targetId); } catch (e) { quietFailure('zto-import', e); }
                run.pending++;
            }
        }
    } else if (verdict.status === 'taken') {
        run.taken++;
        finishPendingScan(scanEvidence, 'not-started');
    } else if (verdict.status === 'bad_request') {
        run.failed++;
        finishPendingScan(scanEvidence, 'not-started');
    } else if (SCAN_COMMIT_NOT_STARTED.has(verdict.status) && finishPendingScan(scanEvidence, 'not-started')) {
        run.failed++;
    } else {
        try { notePendingScan(scanEvidence, 'hold'); } catch (e) { quietFailure('zto-import', e); }
        run.pending++;
    }
    releasePendingScan(scanEvidence);
}

async function commitZtoImportChunk(run: ZtoImportRun, entries: ZtoImportEntry[]): Promise<RowVerdict | 'unsupported'> {
    const commit = commitScanBatchOnServer(firebaseState.db as BackendDatabase, entries.map((entry) => entry.item), () => run.session.current());
    commit.catch(() => null).then(() => { if (!run.session.current()) for (const entry of entries) releasePendingScan(entry.scanEvidence); });
    let out = null;
    try {
        out = await withTimeout(commit, run.rowTimeoutMs, 'Save timed out');
    } catch (e) {
        if (!run.session.current()) return 'lost';
        const late = commit.then((answer) => settleLateScanAnswer(entries.map((entry) => entry.scanEvidence), answer, 'សូមទាញបញ្ជី ZTO ម្ដងទៀត រួចចុច «បញ្ចូល»'));
        for (const entry of entries) {
            try { notePendingScan(entry.scanEvidence, 'hold'); } catch (x) { quietFailure('zto-import', x); }
            releasePendingScanAfter(entry.scanEvidence, late);
            run.savedDates.add(entry.date);
        }
        run.pending += entries.length;
        run.stalled = true;
        return 'stop';
    }
    if (!run.session.current()) return 'lost';
    if (!out) { dropUnsentEntries(entries); return 'unsupported'; }
    const actorUid = firebaseState.auth?.currentUser?.uid;
    for (const [i, entry] of entries.entries()) settleZtoImportEntry(run, entry, scanVerdictAt(out, i), actorUid);
    return 'next';
}

export async function commitZtoRowsInBatches(run: ZtoImportRun, queue: ZtoListRow[]): Promise<ZtoListRow[] | null> {
    noteProgress(run);
    const epochs = new Map<string, number | undefined>();
    let oneByOne: ZtoListRow[] = [];
    for (let at = 0; at < queue.length && !run.stop; at += ZTO_IMPORT_COMMIT_SIZE) {
        if (!run.session.current()) return null;
        if (!run.clock.current() || navigator.onLine === false) { run.stop = true; break; }
        const chunk = queue.slice(at, at + ZTO_IMPORT_COMMIT_SIZE);
        const entries = await prepareZtoImportChunk(run, chunk, epochs);
        if (entries === 'lost') return null;
        if (entries === 'stop') { run.stop = true; break; }
        if (!entries.length) { run.finished += chunk.length; continue; }
        const verdict = await commitZtoImportChunk(run, entries);
        if (verdict === 'lost') return null;
        if (verdict === 'stop') { run.stop = true; break; }
        if (verdict === 'unsupported') {
            run.started -= chunk.length;
            oneByOne = queue.slice(at);
            break;
        }
        run.finished += chunk.length;
        noteProgress(run);
    }
    if (!run.session.current()) return null;
    warnPendingScans();
    return oneByOne;
}

function refuseZtoRow(run: ZtoImportRun, scanEvidence: PendingScanHandle | undefined, caught: unknown): RowVerdict {
    if (scanEvidence) finishPendingScan(scanEvidence, 'not-started');
    releasePendingScan(scanEvidence);
    if (!run.session.current()) return 'lost';
    run.failed++;
    showToast(scanEvidenceRefusalText(caught as ZtoListFailure | null, true));
    return 'stop';
}

async function claimZtoRow(run: ZtoImportRun, row: ZtoListRow, scanEvidence: PendingScanHandle, late: LateWork): Promise<RowVerdict | null> {
    const claimPromise = claimBarcodeInRegistry(row.barcode, scanEvidence);
    let claim = 'unknown';
    try {
        claim = await withTimeout(claimPromise, run.rowTimeoutMs, 'Barcode claim timed out');
    } catch (caught) {
        const e = caught as ZtoListFailure | null;
        if (run.session.current()) releaseLateBarcodeClaim(claimPromise, row.barcode, scanEvidence);
        claim = e && e.message === 'Barcode claim timed out' ? 'stalled' : 'unknown';
        if (claim === 'stalled') late.work = claimPromise;
    }
    if (!run.session.current()) return 'lost';
    if (claim === 'taken') { run.taken++; return 'next'; }
    if (claim === 'stalled') { run.failed++; run.stalled = true; run.stop = true; return 'stop'; }
    if (claim !== 'claimed') { run.failed++; return 'next'; }
    try { notePendingScan(scanEvidence, 'claimed'); }
    catch (e) {
        if (run.session.current() && pendingScanIsCurrent(scanEvidence)) cancelScanOperation(scanEvidence);
        run.failed++;
        run.stop = true;
        return 'stop';
    }
    return null;
}

async function saveZtoRow(run: ZtoImportRun, row: ZtoListRow, scanEvidence: PendingScanHandle, late: LateWork): Promise<RowVerdict> {
    const rollbackImportedRow = (error?: CaughtFailure) => {
        if (!run.session.current()) return;
        if (scanEvidence.record.v === 2) { cancelScanOperation(scanEvidence); return; }
        if (!error?.scanReleaseHandled) releaseBarcodesInRegistry([row.barcode]);
        dropOptimisticBarcode(row.barcode);
        refreshCurrentHistoryView();
    };
    const markPickedUp = async () => {
        const settlement = {};
        const done = await markZtoListRowPickedUp(row.barcode, row.signedAt, scanEvidence.record.createdAt, settlement);
        return { done, settlement };
    };
    const rowDateKey = getZoneDateKey(row.stampMs || getServerNow(), 0);
    const closedStampMs = ztoListCloseStamp(row, scanEvidence.record.createdAt as number);
    const savePromise = addOrUpdateEntry(row.barcode, row.phone, row.cod, row.dod, 'N/A', scanEvidence.record.createdAt, closedStampMs, scanEvidence);
    try {
        const status = await withTimeout(savePromise, run.rowTimeoutMs, 'Save timed out');
        if (!run.session.current()) return 'lost';
        if (status === true || status === false) {
            run.saved++;
            run.savedDates.add(rowDateKey);
            run.origins.push(ztoOriginOf(row));
            if (closedStampMs) {
                const { done, settlement } = await markPickedUp();
                if (done) run.takenOver++;
                await finishScanImportCollected(scanEvidence, settlement);
            }
        }
        else run.failed++;
    } catch (caught) {
        const e = caught as ZtoListFailure | null;
        if (!run.session.current()) return 'lost';
        if (e && e.message === 'Save timed out') {
            late.work = savePromise;
            run.pending++;
            run.savedDates.add(rowDateKey);
            armLateWrite(savePromise, async () => {
                const status = await savePromise;
                if (!run.session.current() || (status !== true && status !== false)) return undefined;
                refreshCurrentHistoryView();
                if (!closedStampMs) return undefined;
                const { done, settlement } = await markPickedUp();
                await finishScanImportCollected(scanEvidence, settlement);
                return done;
            }, rollbackImportedRow, 'ZTO list import save');
            run.stalled = true;
            run.stop = true;
            return 'stop';
        }
        run.failed++;
        rollbackImportedRow(e);
    }
    return 'next';
}

async function importZtoRow(run: ZtoImportRun, row: ZtoListRow): Promise<RowVerdict> {
    if (!run.session.current() || !run.clock.current()) return 'lost';
    if (isBarcodeAlreadyUsed(row.barcode)) { run.taken++; return 'next'; }
    let scanEvidence;
    try {
        const clock = captureClockOperation();
        const birth = row.stampMs || getServerNow();
        const date = getZoneDateKey(birth, 0);
        const importProof = ztoListImportProof(run.result, row, birth, date);
        const pickupEpoch = importProof ? await importPickupEpoch(date) : undefined;
        if (!run.session.current()) return 'lost';
        scanEvidence = preparePendingScan(row.barcode, row.cod, row.dod, birth, 'zto-import', 2, importProof, pickupEpoch, clock);
        notePendingScan(scanEvidence, 'claim-pending');
    } catch (caught) {
        return refuseZtoRow(run, scanEvidence, caught);
    }
    const late: LateWork = { work: null };
    try {
        return await claimZtoRow(run, row, scanEvidence, late) || await saveZtoRow(run, row, scanEvidence, late);
    } finally { releasePendingScanAfter(scanEvidence, late.work); if (run.session.current()) warnPendingScans(); }
}

export async function importZtoRowsInLanes(run: ZtoImportRun, rows: ZtoListRow[], laneLimit: number) {
    const laneOf = new Map<string, ZtoListRow[]>();
    for (const row of rows) {
        const laneKey = row.phone + '|' + getZoneDateKey(row.stampMs || getServerNow(), 0);
        const lane = laneOf.get(laneKey);
        if (lane) lane.push(row); else laneOf.set(laneKey, [row]);
    }
    const lanes = Array.from(laneOf.values());
    let laneNext = 0;
    const worker = async () => {
        while (!run.stop && laneNext < lanes.length) {
            const lane = lanes[laneNext++] ?? [];
            for (const row of lane) {
                if (run.stop) return;
                if (navigator.onLine === false) { run.stop = true; return; }
                run.started++;
                const verdict = await importZtoRow(run, row);
                run.finished++;
                noteProgress(run);
                if (verdict !== 'next') { run.stop = true; return; }
            }
        }
    };
    if (rows.length) noteProgress(run);
    await Promise.all(lanes.slice(0, laneLimit).map(worker));
}

export async function closeZtoListedRows(run: ZtoImportRun, closeTargets: ReturnType<typeof ztoListCloseTargets>, signedTimes: Map<string, string | undefined>) {
    for (const [i, target] of closeTargets.entries()) {
        if (!run.session.current()) return;
        if (run.stalled || run.notTried || navigator.onLine === false) { run.closeNotTried = closeTargets.length - i; break; }
        setZtoListSyncNote('⏳ កំពុងបិទតាម ZTO ' + (i + 1) + '/' + closeTargets.length + '...');
        const signedAt = signedTimes.get(target.key);
        const done = await autoCloseBarcodeFromZto(target, dataState.scanHistory, undefined, signedAt);
        if (!run.session.current()) return;
        if (done === undefined) {
            run.pending++;
            run.closeNotTried = closeTargets.length - i - 1;
            break;
        }
        if (done) {
            run.closedInZoew++;
            setZtoPickupVerdict(target.code, true, signedAt);
        }
    }
}
