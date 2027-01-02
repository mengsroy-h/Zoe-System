import { dataState, uiState, ztoState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { appLocalStore, safeStoreSet } from '../core/storage';
import { ZTO_AUTOCLOSE_KEY } from '../core/storage-keys';
import { VIEW_NOT_MEASURABLE_TEXT, ZTO_SYNC_VIEW_KEYS } from '../core/text';
import { getZoneDateKey } from '../core/timezone';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { lookupApiIsPalm } from '../services/lookup-mode';
import { requestPinBeforeConfig } from './pin';
import { removeReturnedZtoBarcodes, ztoReturnStillOpenSince } from './zto-returned';
import { scheduleZtoFinalMarks } from './zto-final-marks';
import { anyDbListenerViewIsStale, emptyViewMessage } from '../services/listener-health';
import { linkIsFrugal } from '../services/network';
import { claimZtoSweepLane, ztoSweepLaneOf, ztoSweepLaneTurn } from '../services/zto-sweep-lane';
import { documentIsHidden } from '../platform/document-io';
import { showToast } from '../ui/toast';
import { captureZtoSession, getZtoPickupVerdict, loadZtoPickupStatusOnce, setZtoPickupVerdict } from '../services/zto-verdicts';
import { drawerAction } from '../ui/drawer-state';
import { autoLookupInFlight } from './auto-lookup-state';
import { isPinFlowPending } from './pin-flow';
import { fetchZtoReturnedPages } from './zto-list-fetch';
import { collectOpenBarcodesForZtoStatus, ztoReturnedTrashCandidates, ztoStatusPendingList } from './zto-status-queue';
import { refreshZtoAutoCloseUi, ZTO_FAST_MODE_HINT, ZTO_OPEN_RECHECK_MS, ztoAutoCloseEnabled, ztoFastModeIsOn, ztoStatusFeatureConfig, ztoStatusSecretIsLocked } from './zto-switches';
import { autoCloseBarcodeFromZto, captureZtoSignedAnswerOwners, checkZtoStatusForBarcode, closeZtoSignedBarcodes, ZTO_SIGNED_SWEEP_ACTIVE_MS, ZTO_STATUS_SWEEP_BATCH, ztoAbandonHoldIsActive, ztoOldestOpenStamp, ztoOpenSinceDay, ztoSignedLivePollWanted, ztoSignedNetworkAllowed, ztoSignedSweepCadenceMs, ztoSignedSweepIsDue, ztoSignedSweepWaitIsNormal, ztoUserIsActive } from './zto-signed-sweep';
import { ztoBarWalk, ztoReturnedOwed, ztoReturnedTrashAskedAt, ztoSignedTimeProbeAt, ztoStatusAskedAt } from './zto-status-reset';
import { renderZtoSyncModalList, renderZtoSyncViews, ztoSyncModalIsOpen } from './zto-sync-bar';
import { sweepZtoPalmLap, ztoReturnLapIsDue } from './zto-palm-lap';
import { settleZtoReturnedOwed, ztoReturnedOwedRange, ztoReturnedStanding } from './zto-returned-standing';
import { captureZtoStatusAnswerOwner, chooseZtoDetailWork, collectZtoSweepRows } from './zto-status-work';
import type { ZtoDayRange, ZtoReturnedRead } from '../core/zto-types';
import type { LookupConfig } from '../services/lookup-types';
import type { ZtoRows, ZtoStatusEntry } from './zto-status-queue';
import type { ZtoStatusAnswer } from './zto-signed-sweep';
import type { ZtoDetailWork, ZtoSweepRows } from './zto-status-work';

export { ZTO_STATUS_MAX, ZTO_STATUS_TTL_MS, captureZtoSession, evictOneZtoPickupVerdict, getZtoPickupVerdict, loadZtoPickupStatusOnce, persistZtoImportVerdict, saveZtoPickupStatus, setZtoPickupVerdict, ztoPickupStatus, ztoSignedTimeMillis, ztoVerdictCandidate } from '../services/zto-verdicts';
export { ZTO_OPEN_RECHECK_MS, refreshZtoAutoCloseUi, ztoAutoCloseEnabled, ztoFastModeIsOn, ztoStatusFeatureConfig, ztoStatusSecretIsLocked } from './zto-switches';
export { CODE128_PATTERNS, CODE128_QUIET, CODE128_START_B, CODE128_START_C, CODE128_STOP, code128Bars, code128Values } from './code128';
export { ZTO_SIGNED_SWEEP_MAX_DAYS, collectClosedBarcodesForZtoStatus, collectOpenBarcodesForZtoStatus, ztoReturnedTrashCandidates, ztoStatusPendingList, ztoStatusTrashItemCounts, ztoStatusUnmeasuredCount } from './zto-status-queue';
export { ZTO_STATUS_BANNER_CODES, closeZtoSyncModal, openZtoSyncModal, renderZtoSyncBanner, renderZtoSyncModalList, renderZtoSyncViews, ztoStatusPendingCodes, ztoSyncModalIsOpen } from './zto-sync-bar';
export { clearZtoPickupStatusStore } from './zto-status-reset';
export { rotateZtoSweepQueue } from './zto-status-work';
export { ZTO_ABANDON_HOLD_MAX_MS, ZTO_ABANDON_RESUME_GAP_MS, ZTO_SIGNED_CLOSE_RETRY_MS, ZTO_SIGNED_FRESH_MS, ZTO_SIGNED_SWEEP_ACTIVE_MS, ZTO_SIGNED_SWEEP_FAIL_MAX_MS, ZTO_SIGNED_SWEEP_GAP_MS, ZTO_SIGNED_SWEEP_IDLE_MS, ZTO_SIGNED_SWEEP_LOOKBACK_DAYS, ZTO_SIGNED_SWEEP_RECENT_MS, ZTO_SIGNED_SWEEP_VISIBLE_MS, ZTO_STATUS_SWEEP_BATCH, ZTO_USER_ACTIVE_WINDOW_MS, autoCloseBarcodeFromZto, checkZtoStatusForBarcode, closeZtoSignedBarcodes, collectTerminalTrashBarcodesForZtoStatus, ztoAbandonCleanupIsHeld, ztoAbandonHoldIsActive, ztoOldestOpenStamp, ztoOpenRecheckIsDue, ztoOpenSinceDay, ztoSignedCloseIsHeld, ztoSignedCloseRetryIsHeld, ztoSignedLivePollWanted, ztoSignedNetworkAllowed, ztoSignedSweepBackoffMs, ztoSignedSweepCadenceMs, ztoSignedSweepIsDue, ztoSignedSweepRange, ztoSignedSweepWaitIsNormal } from './zto-signed-sweep';

export const ZTO_STATUS_SWEEP_DELAY_MS = 1500;

export const ZTO_STATUS_SWEEP_GAP_MS = 20000;

export const ZTO_STATUS_FAIL_BACKOFF_MS = [20000, 60000, 180000, 600000];

export const ZTO_STATUS_READ_CONCURRENCY = 3;

export function drawerZtoAutoCloseFlow() {
    drawerAction(function () {
        if (!ztoFastModeIsOn()) {
            showToast(ZTO_FAST_MODE_HINT);
            return;
        }
        const next = !ztoAutoCloseEnabled();
        safeStoreSet(appLocalStore, ZTO_AUTOCLOSE_KEY, next ? '1' : '0');
        refreshZtoAutoCloseUi();
        showToast(next
            ? '✅ បើករួច ៖ កញ្ចប់ដែល ZTO បិទរួច នឹងបិទក្នុង ZoeW ដោយស្វ័យប្រវត្តិ'
            : 'ℹ️ បិទរួច ៖ ត្រូវចុចបិទ «យក» ដោយដៃវិញ');
        if (next) scheduleZtoStatusSweep(ZTO_STATUS_SWEEP_DELAY_MS);
    });
}

export function noteZtoUserActivity() {
    const wasActive = ztoUserIsActive();
    ztoState.ztoUserActiveAt = Date.now();
    if (wasActive || !ztoState.ztoStatusSweepTimer || documentIsHidden() || !ztoSignedSweepWaitIsNormal()) return;
    if (!ztoSignedLivePollWanted(dataState.scanHistory, dataState.deletedItems)) return;
    const left = ztoState.ztoSignedSweepAt ? ZTO_SIGNED_SWEEP_ACTIVE_MS - elapsedSince(ztoState.ztoSignedSweepAt) : 0;
    clearTimeout(ztoState.ztoStatusSweepTimer);
    ztoState.ztoStatusSweepTimer = null;
    scheduleZtoStatusSweep(Math.max(0, left) + 500);
}

export const CODE128_HEIGHT = 60;

export function ztoStatusNetworkAllowed(userAsked?: boolean) {
    if (navigator.onLine === false) return false;
    if (!userAsked && linkIsFrugal()) return false;
    if (!userAsked && uiState.isModalOpen) return false;
    return autoLookupInFlight.size === 0;
}

export function ztoStatusSweepGapMs() {
    const idx = Math.min(ztoState.ztoStatusFailStreak, ZTO_STATUS_FAIL_BACKOFF_MS.length - 1);
    const step = ZTO_STATUS_FAIL_BACKOFF_MS[idx] ?? 0;
    return step > ZTO_STATUS_SWEEP_GAP_MS ? step : ZTO_STATUS_SWEEP_GAP_MS;
}

export function ztoStatusBlockIsTransient() {
    if (navigator.onLine === false) return false;
    if (linkIsFrugal()) return false;
    return true;
}

export function resumeZtoStatusSweep() {
    if (!ztoState.ztoStatusSweepTimer) return;
    clearTimeout(ztoState.ztoStatusSweepTimer);
    ztoState.ztoStatusSweepTimer = null;
    scheduleZtoStatusSweep(ZTO_STATUS_SWEEP_DELAY_MS);
}

export function scheduleZtoStatusSweep(delayMs?: number) {
    if (ztoState.ztoStatusSweepTimer || ztoState.ztoStatusInFlight) return;
    if (!delayMs && ztoState.ztoStatusLastSweepAt
        && elapsedSince(ztoState.ztoStatusLastSweepAt) < ztoStatusSweepGapMs()
        && !(ztoAutoCloseEnabled() && ztoSignedSweepIsDue(false))) return;
    if (!ztoStatusFeatureConfig()) return;
    ztoState.ztoStatusSweepTimer = setTimeout(() => {
        ztoState.ztoStatusSweepTimer = null;
        runZtoStatusSweep(false);
    }, delayMs || ZTO_STATUS_SWEEP_DELAY_MS);
}

type ZtoSweep = {
    readonly cfg: LookupConfig;
    readonly session: ReturnType<typeof captureZtoSession>;
    readonly force: boolean;
    readonly history: ZtoRows;
    readonly trash: ZtoRows;
    readonly rows: ZtoSweepRows;
    measured: number;
    autoClosed: number;
    recorded: number;
    attempted: number;
    queuePassed: number;
    signedMore: boolean;
    signedKeys: Set<string>;
    laneWaitMs: number;
};
type ZtoSweepDue = { detailAllowed: boolean; detail: boolean; signed: boolean };
type ZtoSignedTargets = { entries: ZtoStatusEntry[]; pending: ZtoStatusEntry[]; returned: ZtoStatusEntry[]; owners: ReturnType<typeof captureZtoSignedAnswerOwners> | null };

function ztoSweepDue(force: boolean, history: ZtoRows, trash: ZtoRows): ZtoSweepDue | null {
    const detailAllowed = ztoStatusNetworkAllowed(force);
    if (!detailAllowed && !ztoSignedNetworkAllowed(force)) {
        if (ztoStatusBlockIsTransient()) {
            const gap = ztoStatusSweepGapMs();
            scheduleZtoStatusSweep(ztoSignedLivePollWanted(history, trash) ? Math.min(gap, ztoSignedSweepCadenceMs()) : gap);
        }
        return null;
    }
    const detail = detailAllowed && (force || elapsedSince(ztoState.ztoStatusLastSweepAt) >= ztoStatusSweepGapMs());
    const signed = ztoAutoCloseEnabled() && ztoSignedSweepIsDue(force);
    return detail || signed ? { detailAllowed, detail, signed } : null;
}

function ztoSignedTargets(due: ZtoSweepDue, rows: ZtoSweepRows, history: ZtoRows, trash: ZtoRows): ZtoSignedTargets {
    if (!due.signed) return { entries: [], pending: [], returned: [], owners: null };
    const entries = collectOpenBarcodesForZtoStatus(history);
    const pending: ZtoStatusEntry[] = ztoStatusPendingList(history, trash);
    const returned = !entries.length && due.detailAllowed && elapsedSince(ztoState.ztoReturnedSweepAt) >= ZTO_OPEN_RECHECK_MS ? ztoReturnedTrashCandidates(trash) : [];
    return { entries, pending: pending.concat(rows.terminal.filter((entry) => !entry.signed)), returned,
        owners: captureZtoSignedAnswerOwners(rows.closed.concat(rows.open, rows.terminal), history, trash) };
}

function hasZtoSignedTargets(targets: ZtoSignedTargets) {
    return !!(targets.entries.length || targets.pending.length || targets.returned.length);
}

async function takeZtoSweepLane(sweep: ZtoSweep) {
    const turn = ztoSweepLaneTurn(ztoSweepLaneOf(sweep.cfg, lookupApiIsPalm(sweep.cfg)), ztoSignedSweepCadenceMs());
    const claimed = turn.mode === 'claim' ? await claimZtoSweepLane(turn) : turn.mode;
    if (claimed !== 'wait' && claimed !== 'lost') return true;
    sweep.laneWaitMs = Math.max(1, turn.waitMs);
    return false;
}

function returnedTrashRows(sweep: ZtoSweep, asked: ZtoStatusEntry[], back: ZtoReturnedRead, signedRange: ZtoDayRange | null) {
    const { session, force } = sweep;
    const current = signedRange ? ztoReturnedTrashCandidates(dataState.deletedItems).filter((entry) => getZoneDateKey(entry.since, 0) >= signedRange.from
        && asked.some((prior) => prior.key === entry.key && prior.itemId === entry.itemId && prior.since === entry.since && prior.deletedAt === entry.deletedAt)) : [];
    const covered = new Set(current.map((entry) => entry.key));
    const held = new Set((Array.isArray(dataState.deletedItems) ? dataState.deletedItems : []).flatMap((item) =>
        Array.isArray(item?.barcodes) ? item.barcodes.map((barcode) => pickupBarcodeKey(barcode?.code)).filter((key) => !covered.has(key)) : []));
    if (!session.current() || !ztoStatusNetworkAllowed(force)) return null;
    return back.returned.filter((entry) => covered.has(pickupBarcodeKey(entry.barcode)) && !held.has(pickupBarcodeKey(entry.barcode)));
}

async function sweepZtoReturned(sweep: ZtoSweep, targets: ZtoSignedTargets, signedCodes: string[], signedRange: ZtoDayRange | null) {
    const { cfg, session, history } = sweep;
    ztoState.ztoReturnedSweepAt = Date.now();
    const oldestOpen = ztoOldestOpenStamp(history);
    const range = ztoReturnedOwedRange(oldestOpen);
    const back = await fetchZtoReturnedPages(cfg, range.from, range.to, ztoOpenSinceDay(oldestOpen, range.from));
    if (!session.current()) return false;
    const standing = await ztoReturnedStanding(cfg, back, history);
    if (!session.current()) return false;
    if (standing.checked) settleZtoReturnedOwed(back, ztoReturnStillOpenSince(standing.returned, history, signedCodes));
    if (targets.entries.length) {
        removeReturnedZtoBarcodes(standing.returned, history, signedCodes);
        return true;
    }
    const inTrash = returnedTrashRows(sweep, targets.returned, back, signedRange);
    if (!inTrash) return false;
    removeReturnedZtoBarcodes(inTrash, [], signedCodes);
    return true;
}

function noteZtoSignedRead(sweep: ZtoSweep, read: { closed: number; flipped: number; more: boolean; keys: Set<string> }) {
    sweep.autoClosed += read.closed;
    sweep.measured += Math.max(read.closed + read.flipped, read.keys.size);
    sweep.signedMore = sweep.signedMore || read.more;
    read.keys.forEach((key) => sweep.signedKeys.add(key));
    if (!read.closed && !read.flipped) return;
    renderZtoSyncViews(sweep.history, sweep.trash);
    scheduleZtoFinalMarks();
}

async function sweepZtoSigned(sweep: ZtoSweep, targets: ZtoSignedTargets) {
    const { cfg, session, force, history } = sweep;
    const terminal = targets.pending.filter((entry) => entry.terminalDecision);
    const stale = sweep.rows.closed.filter((entry) => !entry.signed && getZtoPickupVerdict(entry.code, entry.candidate)?.closed !== true).concat(terminal);
    const returnedSince = targets.returned.concat(terminal).reduce((oldest, entry) => !oldest || entry.since < oldest ? entry.since : oldest, 0);
    if (!session.current() || !ztoSignedNetworkAllowed(force)) return false;
    const signed = await closeZtoSignedBarcodes(cfg, targets.entries, history, force, stale, returnedSince, targets.owners);
    if (!session.current()) return false;
    noteZtoSignedRead(sweep, signed);
    if (signed.readRange && (!ztoReturnedOwed.from || signed.readRange.from < ztoReturnedOwed.from)) ztoReturnedOwed.from = signed.readRange.from;
    if (lookupApiIsPalm(cfg)) {
        if (!targets.owners || ztoState.ztoSignedOff) return true;
        const lap = await sweepZtoPalmLap({ cfg, history, force, signedCodes: signed.signedCodes || [], closed: signed.closed, completeServerAt: signed.completeServerAt, owners: targets.owners },
            targets.entries, targets.pending.filter((entry) => !entry.terminalDecision));
        if (!lap) return false;
        noteZtoSignedRead(sweep, lap);
        return true;
    }
    if (!signed.signedCodes) return true;
    if (!targets.entries.length && !(targets.returned.length && signed.signedRange)) return true;
    if (!ztoStatusNetworkAllowed(force) || !ztoReturnLapIsDue(ztoState.ztoReturnedSweepAt)) return true;
    return sweepZtoReturned(sweep, targets, signed.signedCodes, signed.signedRange);
}

function removeWhenZtoReturned(entry: ZtoStatusEntry, answer: ZtoStatusAnswer, history: ZtoRows) {
    if (!answer.returnedAt || answer.closed === true) return;
    removeReturnedZtoBarcodes([{ barcode: entry.code, at: answer.returnedAt, leftAt: answer.leftAt, misplaced: answer.misplaced === true, sentOut: answer.sentOut === true }], history);
}

async function recordZtoAnswer(sweep: ZtoSweep, entry: ZtoStatusEntry, prior: ReturnType<typeof getZtoPickupVerdict>, answer: ZtoStatusAnswer) {
    const { history, trash } = sweep;
    const probing = !entry.open && prior?.closed === true;
    const holdFalse = !entry.open && !entry.signed && prior?.closed === false;
    if (lookupApiIsPalm(sweep.cfg) && (answer.closed === true || probing)) ztoSignedTimeProbeAt.set(entry.key, Date.now());
    if (probing && answer.closed !== true) return;
    if (holdFalse && typeof answer.closed !== 'boolean') {
        setZtoPickupVerdict(entry.code, false);
        return;
    }
    setZtoPickupVerdict(entry.code, answer.closed, answer.signedAt);
    removeWhenZtoReturned(entry, answer, entry.open ? history : []);
    if (typeof answer.closed !== 'boolean') return;
    sweep.measured++;
    if (entry.open && answer.closed === true) {
        if (await autoCloseBarcodeFromZto(entry, history, undefined, answer.signedAt)) sweep.autoClosed++;
        if (!sweep.session.current()) return;
    }
    renderZtoSyncViews(history, trash);
}

async function askZtoDetails(sweep: ZtoSweep, work: ZtoDetailWork, owners: Map<string, () => boolean>) {
    const { list, barCount } = work;
    const { signedKeys } = sweep;
    const allowed = () => sweep.session.current() && ztoStatusNetworkAllowed(sweep.force);
    const owned = (entry: ZtoStatusEntry) => !!owners.get(entry.key)?.();
    const reads = new Map<string, Promise<ZtoStatusAnswer | null>>();
    let nextRead = 0;
    const readAhead = (until: number) => {
        for (const entry of list.slice(nextRead, until)) {
            if (!allowed()) return;
            nextRead++;
            if (signedKeys.has(entry.key) || reads.has(entry.key) || !owned(entry)) continue;
            reads.set(entry.key, Promise.resolve().then(() => (allowed() && owned(entry) ? checkZtoStatusForBarcode(sweep.cfg, entry.code) : null)).catch(() => null));
        }
    };
    try {
        for (const [i, entry] of list.entries()) {
            const signedAlready = signedKeys.has(entry.key);
            if (!signedAlready && !allowed()) break;
            if (i >= barCount) sweep.queuePassed++;
            if (signedAlready) continue;
            readAhead(i + ZTO_STATUS_READ_CONCURRENCY);
            const prior = entry.returnedTrash ? undefined : getZtoPickupVerdict(entry.code, entry.candidate);
            sweep.attempted++;
            (entry.returnedTrash ? ztoReturnedTrashAskedAt : ztoStatusAskedAt).set(entry.key, Date.now());
            const answer = await reads.get(entry.key);
            if (!allowed()) break;
            if (!answer || !owned(entry)) continue;
            sweep.recorded++;
            if (entry.returnedTrash) removeWhenZtoReturned(entry, answer, []);
            else await recordZtoAnswer(sweep, entry, prior, answer);
        }
    } finally {
        await Promise.allSettled(reads.values());
    }
}

function finishZtoSweep(sweep: ZtoSweep, asked: number) {
    const { history, trash, laneWaitMs, signedMore } = sweep;
    if (sweep.autoClosed > 0) {
        showToast('✅ ZTO បិទរួច ➜ បិទ ' + sweep.autoClosed + ' កញ្ចប់ក្នុង ZoeW ដោយស្វ័យប្រវត្តិ');
    }
    if (sweep.recorded > 0) ztoState.ztoStatusFailStreak = 0;
    else if (sweep.attempted > 0) ztoState.ztoStatusFailStreak++;
    renderZtoSyncViews(history, trash);
    if ((sweep.recorded > 0 && asked === ZTO_STATUS_SWEEP_BATCH) || signedMore) {
        scheduleZtoStatusSweep(Math.min(signedMore ? ZTO_STATUS_SWEEP_GAP_MS : ztoStatusSweepGapMs(), laneWaitMs || Infinity) + 500);
    } else if (ztoSignedLivePollWanted(history, trash)) {
        scheduleZtoStatusSweep((laneWaitMs || ztoSignedSweepCadenceMs()) + 500);
    }
}

export async function runZtoStatusSweep(force: boolean, dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    const session = captureZtoSession();
    const cfg = ztoStatusFeatureConfig();
    if (!cfg || ztoStatusSecretIsLocked(cfg) || ztoState.ztoStatusInFlight) return 0;
    const due = ztoSweepDue(force, dataToScan, trashToScan);
    if (!due) return 0;
    loadZtoPickupStatusOnce();
    if (due.detail) ztoState.ztoStatusLastSweepAt = Date.now();
    const rows = collectZtoSweepRows(dataToScan, trashToScan);
    const work = chooseZtoDetailWork(cfg, rows, dataToScan, trashToScan, force, due.detail);
    const owners = new Map(work.list.map((entry) => [entry.key, captureZtoStatusAnswerOwner(entry.key, dataToScan, trashToScan, entry.terminalDecision)]));
    const targets = ztoSignedTargets(due, rows, dataToScan, trashToScan);
    if (!work.list.length && !hasZtoSignedTargets(targets)) return 0;
    const sweep: ZtoSweep = { cfg, session, force, history: dataToScan, trash: trashToScan, rows, measured: 0, autoClosed: 0, recorded: 0, attempted: 0, queuePassed: 0,
        signedMore: false, signedKeys: new Set(), laneWaitMs: 0 };
    ztoState.ztoStatusInFlight = true;
    try {
        if (hasZtoSignedTargets(targets)) {
            const mine = force || ztoAbandonHoldIsActive() || await takeZtoSweepLane(sweep);
            if (!session.current()) return 0;
            if (mine && !await sweepZtoSigned(sweep, targets)) return 0;
        }
        await askZtoDetails(sweep, work, owners);
    } finally {
        if (session.ownsLock()) ztoState.ztoStatusInFlight = false;
        if (session.current()) ztoState.ztoStatusSweepCursor += sweep.queuePassed;
    }
    if (!session.current()) return 0;
    finishZtoSweep(sweep, work.list.length);
    return sweep.measured;
}

export async function recheckZtoPickupStatus() {
    const session = captureZtoSession();
    const cfg = ztoStatusFeatureConfig();
    if (!cfg) return;
    if (ztoStatusSecretIsLocked(cfg)) {
        showToast('🔒 សូមវាយ PIN ម្តងជាមុន ដើម្បីពិនិត្យស្ថានភាពនៅ ZTO');
        if (!isPinFlowPending()) requestPinBeforeConfig(recheckZtoPickupStatus, 'ztoStatus');
        return;
    }
    if (navigator.onLine === false) {
        showToast('⚠️ ក្រៅបណ្ដាញ — មិនអាចពិនិត្យស្ថានភាពនៅ ZTO បានទេ');
        return;
    }
    if (ztoState.ztoStatusInFlight) {
        showToast('⏳ កំពុងពិនិត្យស្ថានភាពនៅ ZTO រួចហើយ...');
        return;
    }
    showToast('🔄 កំពុងពិនិត្យស្ថានភាពនៅ ZTO...');
    if (!ztoBarWalk.from || elapsedSince(ztoBarWalk.from) >= ZTO_OPEN_RECHECK_MS) ztoBarWalk.from = Date.now();
    const measured = await runZtoStatusSweep(true);
    if (!session.current()) return;
    if (!measured) {
        showToast('⚠️ ពិនិត្យស្ថានភាពនៅ ZTO មិនបាន — សូមសាកម្ដងទៀត');
        return;
    }
    const pendingLeft = ztoStatusPendingList();
    const left = pendingLeft.length;
    const unchecked = pendingLeft.filter((entry) => !((getZtoPickupVerdict(entry.code, entry.candidate)?.at as number) >= ztoBarWalk.from)).length;
    if (!unchecked) ztoBarWalk.from = 0;
    if (ztoSyncModalIsOpen()) renderZtoSyncModalList();
    const leftIsPartial = anyDbListenerViewIsStale(ZTO_SYNC_VIEW_KEYS);
    showToast(left
        ? '🔄 នៅសល់ ' + left + ' កញ្ចប់ដែល ZTO មិនទាន់បិទ'
            + (unchecked ? ' · ' + unchecked + ' មិនទាន់ពិនិត្យ — សូមចុចម្តងទៀត' : '')
            + (leftIsPartial ? ' · ' + VIEW_NOT_MEASURABLE_TEXT : '')
        : emptyViewMessage(ZTO_SYNC_VIEW_KEYS, '✅ កញ្ចប់ដែលពិនិត្យរួច ត្រូវគ្នានឹង ZTO ទាំងអស់'));
}
