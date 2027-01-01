import { captureClockOperation } from '../core/clock';
import { dataState, firebaseState, ztoState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_PICKUP, VIEW_NOT_MEASURABLE_TEXT, ZTO_SYNC_VIEW_KEYS } from '../core/text';
import { dailyArchiveNote, dailyScopeLoaded, waitDailyArchive } from '../services/daily-window';
import { requestDailyArchive } from '../services/db-listeners';
import { anyDbListenerViewIsStale } from '../services/listener-health';
import { lookupApiIsPalm } from '../services/lookup-mode';
import { debouncedRenderAfterHistorySync } from '../services/network';
import { captureZtoSession } from '../services/zto-verdicts';
import { askInApp } from '../ui/ask';
import { showToast } from '../ui/toast';
import { saveBarcodeOrigins } from './barcode-origin';
import { noteKnownOrigins } from './known-origin';
import { classifyZtoListRows, ztoListCloseTargets, ztoListSignedEvidence, ztoListSignedProbe } from './zto-list-model';
import { renderZtoListSyncPreview } from './zto-import-preview';
import { closeZtoListedRows, commitZtoRowsInBatches, importZtoRowsInLanes, ztoOriginOf } from './zto-import-rows';
import { ztoImportQuestion, ztoImportSummary } from './zto-import-text';
import { setZtoListSyncNote } from './zto-palm-pull';
import { ztoStatusFeatureConfig } from './zto-switches';
import type { ZtoImportRun } from './zto-import-rows';
import type { ZtoListSyncResult } from '../core/state';

export { ZTO_PALM_UNVERIFIED_SHOWN, renderZtoListSyncPreview, ztoListSignedNote } from './zto-import-preview';
export { markZtoListRowPickedUp, ztoListImportProof } from './zto-import-rows';

export const ZTO_LIST_IMPORT_MAX = 100;
export const ZTO_LIST_IMPORT_CONCURRENCY = 4;

let ztoListArchiveWaiting = false;
const ztoImportViewsStale = () => anyDbListenerViewIsStale([...ZTO_SYNC_VIEW_KEYS, DB_LISTENER_KEY_DAILY_PICKUP]);

function ztoImportResult(clock: ReturnType<typeof captureClockOperation>): ZtoListSyncResult | null {
    if (!clock.current()) {
        showToast('⏳ ' + VIEW_NOT_MEASURABLE_TEXT);
        return null;
    }
    if (ztoState.ztoListSyncInFlight) {
        showToast('⏳ កំពុងដំណើរការរួចហើយ...');
        return null;
    }
    const result = ztoState.ztoListSyncResult;
    if (!result || !Array.isArray(result.rows)
        || (!result.rows.length && !(Array.isArray(result.signedRows) && result.signedRows.length))) {
        showToast('⚠️ សូមទាញបញ្ជីជាមុនសិន');
        return null;
    }
    if (navigator.onLine === false) {
        showToast('⚠️ ក្រៅបណ្ដាញ — មិនអាចបញ្ចូលបានទេ');
        return null;
    }
    return result;
}

async function loadZtoImportArchive() {
    if (ztoListArchiveWaiting) {
        showToast(dailyArchiveNote() || '⏳ ' + VIEW_NOT_MEASURABLE_TEXT);
        return false;
    }
    ztoListArchiveWaiting = true;
    try {
        if (requestDailyArchive()) await waitDailyArchive();
    } finally {
        ztoListArchiveWaiting = false;
    }
    return true;
}

function ztoImportViewsReady() {
    const stale = ztoImportViewsStale();
    if (!stale && dailyScopeLoaded('')) return true;
    const archiveNote = !stale ? dailyArchiveNote() : null;
    requestDailyArchive();
    showToast('⏳ ' + VIEW_NOT_MEASURABLE_TEXT + ' — មិនអាចបញ្ចូលបានទេ' + (archiveNote ? '។ ' + archiveNote : ''));
    return false;
}

export async function importZtoListRows() {
    const session = captureZtoSession();
    const clock = captureClockOperation();
    const result = ztoImportResult(clock);
    if (!result) return;
    const samePull = () => session.current() && clock.current() && !ztoState.ztoListSyncInFlight && ztoState.ztoListSyncResult === result;
    if (!dailyScopeLoaded('') && !ztoImportViewsStale() && (!await loadZtoImportArchive() || !samePull())) return;
    if (!ztoImportViewsReady()) return;
    const classify = () => classifyZtoListRows(result.rows, dataState.scanHistory, dataState.deletedItems, result.signedRows, result, dataState.dailyPickupData);
    const groups = classify();
    const queue = groups.fresh.slice(0, ZTO_LIST_IMPORT_MAX);
    const closeTargets = ztoListCloseTargets(groups.existing);
    const origins = groups.existing.map(ztoOriginOf);
    if (!queue.length && !closeTargets.length) {
        const filled = await saveBarcodeOrigins(origins);
        if (!session.current()) return;
        showToast(filled ? '📍 បំពេញប្រភព ' + filled + ' កញ្ចប់' : 'ℹ️ គ្មានកញ្ចប់ថ្មីត្រូវបញ្ចូលទេ');
        return;
    }
    const question = ztoImportQuestion({ queue, freshCount: groups.fresh.length, limit: ZTO_LIST_IMPORT_MAX, closeCount: closeTargets.length, from: result.from,
        palm: lookupApiIsPalm(ztoStatusFeatureConfig()) });
    const askedStillHolds = () => {
        if (!samePull() || ztoImportViewsStale() || !dailyScopeLoaded('')) return false;
        const live = classify();
        const present = new Set(live.fresh.concat(live.existing).map((row) => row.key));
        return queue.every((row) => present.has(row.key));
    };
    if (!await askInApp(question, queue.length ? '➕ បញ្ចូល' : '🔒 បិទ', askedStillHolds)) return;
    for (const row of queue) noteKnownOrigins([ztoOriginOf(row)]);
    ztoState.ztoListSyncInFlight = true;
    const sdk = firebaseState.fb, serializedBackend = !!sdk && sdk.__supabase === true;
    const run: ZtoImportRun = { session, clock, result, total: queue.length, rowTimeoutMs: serializedBackend ? 30000 : 15000, started: 0, finished: 0, stop: false, stalled: false,
        saved: 0, taken: 0, failed: 0, pending: 0, takenOver: 0, notTried: 0, closedInZoew: 0, closeNotTried: 0, savedDates: new Set(), origins };
    try {
        const rows = serializedBackend && typeof sdk.commitScanOperations === 'function' && queue.length ? await commitZtoRowsInBatches(run, queue) : queue;
        if (!rows) return;
        await importZtoRowsInLanes(run, rows, serializedBackend ? 1 : ZTO_LIST_IMPORT_CONCURRENCY);
        if (!session.current()) return;
        if (run.stop) run.notTried = queue.length - run.started;
        await closeZtoListedRows(run, closeTargets, new Map(groups.existing.map((row) => [row.key, row.signedAt])));
    } finally {
        if (session.ownsLock()) {
            ztoState.ztoListSyncInFlight = false;
            if (session.current() && typeof debouncedRenderAfterHistorySync === 'function') debouncedRenderAfterHistorySync();
        }
    }
    if (!session.current()) return;
    if (!run.notTried && !run.closeNotTried) {
        ztoState.ztoListSyncResult = null;
        ztoListSignedProbe.clear();
        ztoListSignedEvidence.clear();
    }
    renderZtoListSyncPreview();
    const summary = ztoImportSummary(run);
    showToast(summary.toast);
    saveBarcodeOrigins(origins).catch(() => 0);
    setZtoListSyncNote(summary.note);
}
