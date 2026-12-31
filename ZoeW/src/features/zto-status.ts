import { dataState, uiState, ztoState } from '../core/state';
import { getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { appLocalStore, safeStoreSet } from '../core/storage';
import { ZTO_AUTOCLOSE_KEY } from '../core/storage-keys';
import { VIEW_NOT_MEASURABLE_TEXT, ZTO_SYNC_VIEW_KEYS } from '../core/text';
import { getZoneDateKey, ztoScanStampMillis } from '../core/timezone';
import { barcodeSignIdentity, itemHasRestoreMarkers } from '../domain/barcode';
import { rowOperationActive } from '../services/row-operation-lock';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { lookupApiIsPalm } from '../services/lookup-mode';
import { requestPinBeforeConfig } from './pin';
import { removeReturnedZtoBarcodes } from './zto-returned';
import { scheduleZtoFinalMarks, trashZtoTerminalDecision } from './zto-final-marks';
import { anyDbListenerViewIsStale, emptyViewMessage } from '../services/listener-health';
import { linkIsFrugal } from '../services/network';
import { claimZtoSweepLane, ztoSweepLaneOf, ztoSweepLaneTurn } from '../services/zto-sweep-lane';
import { documentIsHidden } from '../platform/document-io';
import { showToast } from '../ui/toast';
import type { ZtoDayRange, ZtoReturnedRead } from '../core/zto-types';
import type { LookupConfig } from '../services/lookup-types';
import { ZTO_STATUS_TTL_MS, captureZtoSession, getZtoPickupVerdict, loadZtoPickupStatusOnce, setZtoPickupVerdict, ztoPickupStatus, ztoPickupVerdictSeenAt } from '../services/zto-verdicts';
import { drawerAction } from '../ui/drawer-state';
import { autoLookupInFlight } from './auto-lookup-state';
import { isPinFlowPending } from './pin-flow';
import { fetchZtoListPage, fetchZtoReturnedPages, fetchZtoScanPages, ztoListPageLimit } from './zto-list-fetch';
import { ZTO_SIGNED_SWEEP_MAX_DAYS, collectClosedBarcodesForZtoStatus, collectOpenBarcodesForZtoStatus, ztoReturnedTrashCandidates, ztoStatusPendingList } from './zto-status-queue';
import { ZTO_FAST_MODE_HINT, ZTO_OPEN_RECHECK_MS, refreshZtoAutoCloseUi, ztoAutoCloseEnabled, ztoFastModeIsOn, ztoStatusFeatureConfig, ztoStatusSecretIsLocked } from './zto-switches';
import type { ZtoRows, ZtoStatusEntry } from './zto-status-queue';
import { ZTO_SIGNED_SWEEP_ACTIVE_MS, ZTO_STATUS_SWEEP_BATCH, autoCloseBarcodeFromZto, captureZtoSignedAnswerOwners, checkZtoStatusForBarcode, closeZtoSignedBarcodes, collectTerminalTrashBarcodesForZtoStatus, ztoAbandonHoldIsActive, ztoOldestOpenStamp, ztoOpenRecheckIsDue, ztoOpenSinceDay, ztoSignedLivePollWanted, ztoSignedNetworkAllowed, ztoSignedSweepCadenceMs, ztoSignedSweepIsDue, ztoSignedSweepRange, ztoSignedSweepWaitIsNormal, ztoUserIsActive } from './zto-signed-sweep';
import { ztoBarWalk, ztoReturnedOwed, ztoReturnedTrashAskedAt, ztoSignedTimeProbeAt, ztoStatusAskedAt } from './zto-status-reset';
import { renderZtoSyncModalList, renderZtoSyncViews, ztoSyncModalIsOpen } from './zto-sync-bar';
import type { ZtoStatusAnswer } from './zto-signed-sweep';

export { ZTO_STATUS_MAX, ZTO_STATUS_TTL_MS, captureZtoSession, evictOneZtoPickupVerdict, getZtoPickupVerdict, loadZtoPickupStatusOnce, persistZtoImportVerdict, saveZtoPickupStatus, setZtoPickupVerdict, ztoPickupStatus, ztoSignedTimeMillis, ztoVerdictCandidate } from '../services/zto-verdicts';
export { ZTO_OPEN_RECHECK_MS, refreshZtoAutoCloseUi, ztoAutoCloseEnabled, ztoFastModeIsOn, ztoStatusFeatureConfig, ztoStatusSecretIsLocked } from './zto-switches';
export { CODE128_PATTERNS, CODE128_QUIET, CODE128_START_B, CODE128_START_C, CODE128_STOP, code128Bars, code128Values } from './code128';
export { ZTO_SIGNED_SWEEP_MAX_DAYS, collectClosedBarcodesForZtoStatus, collectOpenBarcodesForZtoStatus, ztoReturnedTrashCandidates, ztoStatusPendingList, ztoStatusTrashItemCounts, ztoStatusUnmeasuredCount } from './zto-status-queue';
export { ZTO_STATUS_BANNER_CODES, closeZtoSyncModal, openZtoSyncModal, renderZtoSyncBanner, renderZtoSyncModalList, renderZtoSyncViews, ztoStatusPendingCodes, ztoSyncModalIsOpen } from './zto-sync-bar';
export { clearZtoPickupStatusStore } from './zto-status-reset';
export { ZTO_ABANDON_HOLD_MAX_MS, ZTO_ABANDON_RESUME_GAP_MS, ZTO_SIGNED_CLOSE_RETRY_MS, ZTO_SIGNED_FRESH_MS, ZTO_SIGNED_SWEEP_ACTIVE_MS, ZTO_SIGNED_SWEEP_FAIL_MAX_MS, ZTO_SIGNED_SWEEP_GAP_MS, ZTO_SIGNED_SWEEP_IDLE_MS, ZTO_SIGNED_SWEEP_LOOKBACK_DAYS, ZTO_SIGNED_SWEEP_RECENT_MS, ZTO_SIGNED_SWEEP_VISIBLE_MS, ZTO_STATUS_SWEEP_BATCH, ZTO_USER_ACTIVE_WINDOW_MS, autoCloseBarcodeFromZto, checkZtoStatusForBarcode, closeZtoSignedBarcodes, collectTerminalTrashBarcodesForZtoStatus, ztoAbandonCleanupIsHeld, ztoAbandonHoldIsActive, ztoOldestOpenStamp, ztoOpenRecheckIsDue, ztoOpenSinceDay, ztoSignedCloseIsHeld, ztoSignedCloseRetryIsHeld, ztoSignedLivePollWanted, ztoSignedNetworkAllowed, ztoSignedSweepBackoffMs, ztoSignedSweepCadenceMs, ztoSignedSweepIsDue, ztoSignedSweepRange, ztoSignedSweepWaitIsNormal } from './zto-signed-sweep';

export const ZTO_STATUS_SWEEP_DELAY_MS = 1500;

export const ZTO_STATUS_SWEEP_GAP_MS = 20000;

export const ZTO_STATUS_FAIL_BACKOFF_MS = [20000, 60000, 180000, 600000];

export const ZTO_STATUS_READ_CONCURRENCY = 3;

const ZTO_RETURNED_PARTIAL_TRIES_MAX = 3;

function ztoReturnedOwedRange(oldestOpen: number): ZtoDayRange {
    const range = ztoSignedSweepRange(oldestOpen);
    if (!ztoReturnedOwed.from) return range;
    const floor = getZoneDateKey(getServerNow(), -ZTO_SIGNED_SWEEP_MAX_DAYS);
    return { from: ztoReturnedOwed.from > floor ? ztoReturnedOwed.from : floor, to: range.to };
}

function settleZtoReturnedOwed(back: ZtoReturnedRead) {
    const states = [back.state, back.sentState];
    if (states.includes('failed') || states.includes('partial') && ++ztoReturnedOwed.partials < ZTO_RETURNED_PARTIAL_TRIES_MAX) return;
    Object.assign(ztoReturnedOwed, { from: '', partials: 0 });
}

async function ztoSentAfterArrival(cfg: LookupConfig, arrived: Map<string, number>, from: string) {
    const to = getZoneDateKey(getServerNow(), 0);
    const [sent, problem] = await Promise.all([fetchZtoScanPages(cfg, from, to, 'sent'), fetchZtoScanPages(cfg, from, to, 'problem')]);
    const problemAt = new Map(problem.returned.map((row) => [pickupBarcodeKey(row.barcode), row.at]));
    const unsure = problem.state === 'ok' ? null : { sentUnverified: true };
    const rows = sent.returned.filter((row) => ztoScanStampMillis(row.at) >= (arrived.get(pickupBarcodeKey(row.barcode)) as number)).map((row) => {
        const wrongPlace = problemAt.get(pickupBarcodeKey(row.barcode));
        return typeof wrongPlace === 'string' && wrongPlace <= row.at && ztoScanStampMillis(wrongPlace) >= (arrived.get(pickupBarcodeKey(row.barcode)) as number)
            ? { ...row, misplaced: true, problemAt: wrongPlace, ...unsure } : { ...row, sentOut: true, ...unsure };
    });
    return { rows, checked: sent.state !== 'failed' };
}

async function ztoReturnedStanding(cfg: LookupConfig, { returned, state }: ZtoReturnedRead, dataToScan: ZtoRows) {
    const recent = getZoneDateKey(getServerNow(), -1);
    const open = new Set((Array.isArray(dataToScan) ? dataToScan : []).flatMap((item) => (Array.isArray(item?.barcodes) ? item.barcodes : [])
        .filter((barcode) => barcode && !barcode.isClosed).map((barcode) => pickupBarcodeKey(barcode.code))));
    const old = new Set(returned.filter((row) => row.at.slice(0, 10) < recent && open.has(pickupBarcodeKey(row.barcode))));
    if (!old.size) return { returned, checked: true };
    const arrived = new Map<string, number>();
    const from = returned.reduce((day, row) => old.has(row) && row.at.slice(0, 10) < day ? row.at.slice(0, 10) : day, recent);
    try {
        for (let page = 1, last = 1; page <= last; page++) {
            const body = await fetchZtoListPage(cfg, from, getZoneDateKey(getServerNow(), 0), page);
            if (!body) return { returned: returned.filter((row) => !old.has(row)), checked: false };
            body.rows.forEach((row) => {
                const key = pickupBarcodeKey(row?.barcode), at = ztoScanStampMillis(row?.at);
                if (key && at > (arrived.get(key) || 0)) arrived.set(key, at);
            });
            last = Math.min(ztoListPageLimit(body), body.pagesUnknown === true ? page + 1 : Number(body.pages) || 1);
        }
    } catch (_) {
        return { returned: returned.filter((row) => !old.has(row)), checked: false };
    }
    const back = returned.filter((row) => old.has(row) && (arrived.get(pickupBarcodeKey(row.barcode)) as number) > ztoScanStampMillis(row.at));
    const standing = returned.filter((row) => !back.includes(row));
    const again = new Map(back.filter((row) => !row.sentOut && !row.misplaced).map((row) => [pickupBarcodeKey(row.barcode), arrived.get(pickupBarcodeKey(row.barcode)) as number]));
    if (!again.size || state !== 'ok') return { returned: standing, checked: true };
    const gone = await ztoSentAfterArrival(cfg, again, from);
    return { returned: standing.concat(gone.rows), checked: gone.checked };
}

export function rotateZtoSweepQueue<Entry>(list: Entry[] | null | undefined, cursor: number): Entry[] {
    if (!Array.isArray(list) || list.length <= 1) return list || [];
    const at = ((cursor % list.length) + list.length) % list.length;
    if (!at) return list;
    return list.slice(at).concat(list.slice(0, at));
}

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

function pruneZtoPickupVerdictSeen(closedAll: ZtoStatusEntry[], openAll: ZtoStatusEntry[]) {
    if (!ztoPickupVerdictSeenAt.size && !ztoSignedTimeProbeAt.size && !ztoStatusAskedAt.size) return;
    const keep = new Set();
    for (const entry of closedAll) keep.add(entry.key);
    for (const entry of openAll) keep.add(entry.key);
    ztoPickupVerdictSeenAt.forEach((_at, key) => { if (!keep.has(key)) ztoPickupVerdictSeenAt.delete(key); });
    ztoSignedTimeProbeAt.forEach((_at, key) => { if (!keep.has(key)) ztoSignedTimeProbeAt.delete(key); });
    ztoStatusAskedAt.forEach((_at, key) => { if (!keep.has(key)) ztoStatusAskedAt.delete(key); });
}

function ztoStatusLastAskedAt(entry: ZtoStatusEntry) {
    return Math.max(getZtoPickupVerdict(entry.code, entry.candidate)?.at || 0, ztoStatusAskedAt.get(entry.key) || 0);
}

function captureZtoStatusAnswerOwner(key: string, history: ZtoRows, trash: ZtoRows, terminalDecision = false) {
    const liveHistory = history === dataState.scanHistory;
    const liveTrash = trash === dataState.deletedItems;
    const identity = () => {
        const identities = new Set<string>();
        const sources: ZtoRows[] = [liveHistory ? dataState.scanHistory : history, liveTrash ? dataState.deletedItems : trash];
        sources.forEach((list, side) => {
            for (const item of Array.isArray(list) ? list : []) {
                for (const barcode of Array.isArray(item?.barcodes) ? item.barcodes : []) {
                    if (pickupBarcodeKey(barcode?.code) !== key) continue;
                    const released = !terminalDecision || side === 1 && !!trashZtoTerminalDecision(item)
                        && !item.restoreClaim && !item.clearClaim && !itemHasRestoreMarkers(item) && !rowOperationActive(item);
                    identities.add(JSON.stringify([side, item.id ?? null, barcodeSignIdentity(item, barcode), barcode.scanIntent ?? null, released]));
                }
            }
        });
        return identities.size === 1 ? identities.values().next().value : null;
    };
    const captured = identity();
    const measured = ztoPickupStatus.get(key);
    return () => captured !== null && identity() === captured && ztoPickupStatus.get(key) === measured;
}

export async function runZtoStatusSweep(force: boolean, dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    const session = captureZtoSession();
    const cfg = ztoStatusFeatureConfig();
    if (!cfg) return 0;
    if (ztoStatusSecretIsLocked(cfg)) return 0;
    if (ztoState.ztoStatusInFlight) return 0;
    const detailAllowed = ztoStatusNetworkAllowed(force);
    if (!detailAllowed && !ztoSignedNetworkAllowed(force)) {
        if (ztoStatusBlockIsTransient()) {
            const gap = ztoStatusSweepGapMs();
            scheduleZtoStatusSweep(ztoSignedLivePollWanted(dataToScan, trashToScan) ? Math.min(gap, ztoSignedSweepCadenceMs()) : gap);
        }
        return 0;
    }
    const detailDue = detailAllowed && (force || elapsedSince(ztoState.ztoStatusLastSweepAt) >= ztoStatusSweepGapMs());
    const signedDue = ztoAutoCloseEnabled() && ztoSignedSweepIsDue(force);
    if (!detailDue && !signedDue) return 0;
    loadZtoPickupStatusOnce();
    if (detailDue) ztoState.ztoStatusLastSweepAt = Date.now();
    const closedAll: ZtoStatusEntry[] = collectClosedBarcodesForZtoStatus(dataToScan, trashToScan);
    const openAll = ztoAutoCloseEnabled() ? collectOpenBarcodesForZtoStatus(dataToScan) : [];
    const terminalAll = ztoAutoCloseEnabled() ? collectTerminalTrashBarcodesForZtoStatus(trashToScan) : [];
    pruneZtoPickupVerdictSeen(closedAll.concat(terminalAll), openAll);
    const signTimeKeys = lookupApiIsPalm(cfg)
        ? new Set(collectClosedBarcodesForZtoStatus(dataToScan, []).map((entry) => entry.key)) : null;
    const closedWork = closedAll
        .filter((entry) => {
            const verdict = getZtoPickupVerdict(entry.code, entry.candidate);
            if (!verdict) return force || !ztoPickupVerdictSeenAt.has(entry.key);
            if (verdict.closed === true) return !!signTimeKeys && signTimeKeys.has(entry.key) && verdict.signedAtExact !== true
                && (force || !ztoSignedTimeProbeAt.has(entry.key) || elapsedSince(ztoSignedTimeProbeAt.get(entry.key)) >= ZTO_OPEN_RECHECK_MS);
            return force || (verdict.closed === false || verdict.closed === null && !entry.signed && (entry.closedAt as number) > 0
                && getServerNow() - (entry.closedAt as number) <= ZTO_STATUS_TTL_MS) && ztoOpenRecheckIsDue(verdict);
        });
    const openWork = openAll
        .filter((entry) => force || ztoOpenRecheckIsDue(getZtoPickupVerdict(entry.code, entry.candidate)
            || (ztoPickupVerdictSeenAt.has(entry.key) ? { at: ztoPickupVerdictSeenAt.get(entry.key) } : null)));
    const terminalWork = terminalAll.filter((entry) => {
        const verdict = getZtoPickupVerdict(entry.code, entry.candidate);
        if (entry.signed && verdict?.signedAtExact === true) return false;
        return force || ztoOpenRecheckIsDue(verdict || (ztoPickupVerdictSeenAt.has(entry.key) ? { at: ztoPickupVerdictSeenAt.get(entry.key) } : null));
    });
    const returnedTrashAll = detailDue && lookupApiIsPalm(cfg) ? ztoReturnedTrashCandidates(trashToScan, true) : null;
    if (returnedTrashAll) {
        const keep = new Set(returnedTrashAll.map((entry) => entry.key));
        ztoReturnedTrashAskedAt.forEach((_at, key) => { if (!keep.has(key)) ztoReturnedTrashAskedAt.delete(key); });
    }
    const statusKeys = returnedTrashAll ? new Set(closedAll.concat(openAll, terminalAll).map((entry) => entry.key)) : null;
    const returnedTrashWork = (returnedTrashAll || [])
        .filter((entry) => !(statusKeys as Set<string>).has(entry.key)
            && (force || ztoOpenRecheckIsDue(ztoReturnedTrashAskedAt.has(entry.key) ? { at: ztoReturnedTrashAskedAt.get(entry.key) } : null)))
        .map((entry) => ({ ...entry, returnedTrash: true }));
    const barKeys = force && detailDue ? new Set(ztoStatusPendingList(dataToScan, trashToScan).map((entry) => entry.key)) : null;
    const queue = detailDue ? closedWork.filter((entry) => !barKeys || !barKeys.has(entry.key)).concat(openWork, terminalWork, returnedTrashWork) : [];
    const barWork = barKeys ? closedWork.filter((entry) => barKeys.has(entry.key))
        .sort((a, b) => ztoStatusLastAskedAt(a) - ztoStatusLastAskedAt(b))
        .slice(0, queue.length ? ZTO_STATUS_SWEEP_BATCH - 1 : ZTO_STATUS_SWEEP_BATCH) : [];
    const barCount = barWork.length;
    const work = barWork.concat(rotateZtoSweepQueue(queue, ztoState.ztoStatusSweepCursor)).slice(0, ZTO_STATUS_SWEEP_BATCH);
    const answerOwners = new Map(work.map((entry) => [entry.key, captureZtoStatusAnswerOwner(entry.key, dataToScan, trashToScan, entry.terminalDecision)]));
    let signedEntries = signedDue ? collectOpenBarcodesForZtoStatus(dataToScan) : [];
    let signedPending = signedDue ? ztoStatusPendingList(dataToScan, trashToScan).concat(terminalAll.filter((entry) => !entry.signed)) : [];
    let returnedCandidates: ZtoStatusEntry[] = signedDue && !signedEntries.length && detailAllowed && elapsedSince(ztoState.ztoReturnedSweepAt) >= ZTO_OPEN_RECHECK_MS
        ? ztoReturnedTrashCandidates(trashToScan) : [];
    const signedAnswerOwners = signedDue ? captureZtoSignedAnswerOwners(closedAll.concat(openAll, terminalAll), dataToScan, trashToScan) : null;
    if (!work.length && !signedEntries.length && !signedPending.length && !returnedCandidates.length) return 0;
    ztoState.ztoStatusInFlight = true;
    let measured = 0;
    let autoClosed = 0;
    let recorded = 0;
    let attempted = 0;
    let queuePassed = 0;
    let signedMore = false;
    let signedKeys = new Set<string>();
    let laneWaitMs = 0;
    try {
        if (!force && !ztoAbandonHoldIsActive() && (signedEntries.length || signedPending.length || returnedCandidates.length)) {
            const turn = ztoSweepLaneTurn(ztoSweepLaneOf(cfg, lookupApiIsPalm(cfg)), ztoSignedSweepCadenceMs());
            const claimed = turn.mode === 'claim' ? await claimZtoSweepLane(turn) : turn.mode;
            if (!session.current()) return 0;
            if (claimed === 'wait' || claimed === 'lost') {
                laneWaitMs = Math.max(1, turn.waitMs);
                signedEntries = [];
                signedPending = [];
                returnedCandidates = [];
            }
        }
        if (signedEntries.length || signedPending.length || returnedCandidates.length) {
            const signedStale = closedAll.filter((entry) => !entry.signed && getZtoPickupVerdict(entry.code, entry.candidate)?.closed !== true)
                .concat(signedPending.filter((entry) => entry.terminalDecision));
            const returnedSince = returnedCandidates.concat(signedPending.filter((entry) => entry.terminalDecision))
                .reduce((oldest, entry) => !oldest || entry.since < oldest ? entry.since : oldest, 0);
            if (!session.current() || !ztoSignedNetworkAllowed(force)) return 0;
            const signed = await closeZtoSignedBarcodes(cfg, signedEntries, dataToScan, force, signedStale, returnedSince, signedAnswerOwners);
            if (!session.current()) return 0;
            autoClosed += signed.closed;
            measured += signed.closed + signed.flipped;
            signedMore = signed.more;
            signedKeys = signed.keys;
            if (signed.readRange && (!ztoReturnedOwed.from || signed.readRange.from < ztoReturnedOwed.from)) ztoReturnedOwed.from = signed.readRange.from;
            if (signed.closed || signed.flipped) {
                renderZtoSyncViews(dataToScan, trashToScan);
                scheduleZtoFinalMarks();
            }
            if (signed.signedCodes && (signedEntries.length || returnedCandidates.length && signed.signedRange) && !lookupApiIsPalm(cfg) && ztoStatusNetworkAllowed(force) && elapsedSince(ztoState.ztoReturnedSweepAt) >= ZTO_OPEN_RECHECK_MS) {
                ztoState.ztoReturnedSweepAt = Date.now();
                const oldestOpen = ztoOldestOpenStamp(dataToScan);
                const range = ztoReturnedOwedRange(oldestOpen);
                const back = await fetchZtoReturnedPages(cfg, range.from, range.to, ztoOpenSinceDay(oldestOpen, range.from));
                if (!session.current()) return 0;
                const standing = await ztoReturnedStanding(cfg, back, dataToScan);
                if (!session.current()) return 0;
                if (standing.checked) settleZtoReturnedOwed(back);
                if (signedEntries.length) {
                    removeReturnedZtoBarcodes(standing.returned, dataToScan, signed.signedCodes);
                } else {
                    const currentCandidates = signed.signedRange ? ztoReturnedTrashCandidates(dataState.deletedItems).filter((entry) =>
                        getZoneDateKey(entry.since, 0) >= (signed.signedRange as ZtoDayRange).from && returnedCandidates.some((prior) => prior.key === entry.key
                            && prior.itemId === entry.itemId && prior.since === entry.since && prior.deletedAt === entry.deletedAt)) : [];
                    const covered = new Set(currentCandidates.map((entry) => entry.key));
                    const held = new Set((Array.isArray(dataState.deletedItems) ? dataState.deletedItems : []).flatMap((item) =>
                        Array.isArray(item?.barcodes) ? item.barcodes.map((barcode) => pickupBarcodeKey(barcode?.code)).filter((key) => !covered.has(key)) : []));
                    if (!session.current() || !ztoStatusNetworkAllowed(force)) return 0;
                    removeReturnedZtoBarcodes(back.returned.filter((entry) => covered.has(pickupBarcodeKey(entry.barcode)) && !held.has(pickupBarcodeKey(entry.barcode))), [], signed.signedCodes);
                }
            }
        }
        const reads = new Map<string, Promise<ZtoStatusAnswer | null>>();
        let nextRead = 0;
        const fill = (until: number) => {
            while (nextRead < work.length && nextRead < until) {
                if (!session.current() || !ztoStatusNetworkAllowed(force)) return;
                const entry = work[nextRead++];
                if (!entry) return;
                if (signedKeys.has(entry.key) || reads.has(entry.key) || !answerOwners.get(entry.key)?.()) continue;
                const read = Promise.resolve().then(() => {
                    if (!session.current() || !ztoStatusNetworkAllowed(force) || !answerOwners.get(entry.key)?.()) return null;
                    return checkZtoStatusForBarcode(cfg, entry.code);
                }).catch(() => null);
                reads.set(entry.key, read);
            }
        };
        try {
            for (const [i, entry] of work.entries()) {
                if (signedKeys.has(entry.key)) {
                    if (i >= barCount) queuePassed++;
                    continue;
                }
                if (!session.current() || !ztoStatusNetworkAllowed(force)) break;
                fill(i + ZTO_STATUS_READ_CONCURRENCY);
                if (entry.returnedTrash) {
                    attempted++;
                    if (i >= barCount) queuePassed++;
                    ztoReturnedTrashAskedAt.set(entry.key, Date.now());
                    const back = await reads.get(entry.key);
                    if (!session.current() || !ztoStatusNetworkAllowed(force)) break;
                    if (!back || !answerOwners.get(entry.key)?.()) continue;
                    recorded++;
                    if (back.returnedAt && back.closed !== true) removeReturnedZtoBarcodes([{ barcode: entry.code, at: back.returnedAt,
                        misplaced: back.misplaced === true, sentOut: back.sentOut === true }], []);
                    continue;
                }
                const prior = getZtoPickupVerdict(entry.code, entry.candidate);
                const probing = !entry.open && prior?.closed === true;
                const holdFalse = !entry.open && !entry.signed && prior?.closed === false;
                attempted++;
                if (i >= barCount) queuePassed++;
                ztoStatusAskedAt.set(entry.key, Date.now());
                const answer = await reads.get(entry.key);
                if (!session.current() || !ztoStatusNetworkAllowed(force)) break;
                if (!answer || !answerOwners.get(entry.key)?.()) continue;
                recorded++;
                if (lookupApiIsPalm(cfg) && (answer.closed === true || probing)) ztoSignedTimeProbeAt.set(entry.key, Date.now());
                if (probing && answer.closed !== true) continue;
                if (holdFalse && typeof answer.closed !== 'boolean') {
                    setZtoPickupVerdict(entry.code, false);
                    continue;
                }
                setZtoPickupVerdict(entry.code, answer.closed, answer.signedAt);
                if (answer.returnedAt && answer.closed !== true) removeReturnedZtoBarcodes([{ barcode: entry.code, at: answer.returnedAt, misplaced: answer.misplaced === true,
                    sentOut: answer.sentOut === true }], entry.open ? dataToScan : []);
                if (typeof answer.closed === 'boolean') {
                    measured++;
                    if (entry.open && answer.closed === true) {
                        if (await autoCloseBarcodeFromZto(entry, dataToScan, undefined, answer.signedAt)) autoClosed++;
                        if (!session.current()) return 0;
                    }
                    renderZtoSyncViews(dataToScan, trashToScan);
                }
            }
        } finally {
            await Promise.allSettled(reads.values());
        }
    } finally {
        if (session.ownsLock()) ztoState.ztoStatusInFlight = false;
        if (session.current()) ztoState.ztoStatusSweepCursor += queuePassed;
    }
    if (!session.current()) return 0;
    if (autoClosed > 0) {
        showToast('✅ ZTO បិទរួច ➜ បិទ ' + autoClosed + ' កញ្ចប់ក្នុង ZoeW ដោយស្វ័យប្រវត្តិ');
    }
    if (recorded > 0) ztoState.ztoStatusFailStreak = 0;
    else if (attempted > 0) ztoState.ztoStatusFailStreak++;
    renderZtoSyncViews(dataToScan, trashToScan);
    if ((recorded > 0 && work.length === ZTO_STATUS_SWEEP_BATCH) || signedMore) {
        scheduleZtoStatusSweep(Math.min(signedMore ? ZTO_STATUS_SWEEP_GAP_MS : ztoStatusSweepGapMs(), laneWaitMs || Infinity) + 500);
    } else if (ztoSignedLivePollWanted(dataToScan, trashToScan)) {
        scheduleZtoStatusSweep((laneWaitMs || ztoSignedSweepCadenceMs()) + 500);
    }
    return measured;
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
