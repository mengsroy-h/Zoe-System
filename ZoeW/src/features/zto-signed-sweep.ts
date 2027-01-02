import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds, getServerNow, serverClockIsTrustworthy } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { sessionVerificationRequired } from '../core/session-verification';
import { shopScopePending } from '../core/shop-scope';
import { dataState, ztoState } from '../core/state';
import { getZoneDateKey } from '../core/timezone';
import { barcodeAbandonIsRipe, barcodeReturnBasis, barcodeSignBasis, barcodeSignIdentity, barcodeZtoSigned, itemHasRestoreMarkers, parseTimestampFromId } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { trashRetentionMs } from '../domain/trash-reason';
import { documentIsHidden } from '../platform/document-io';
import { lookupApiIsPalm } from '../services/lookup-mode';
import { addZtoIdentityHeader, buildLookupRequestHeaders, ZTO_AUTO_LOOKUP_TIMEOUT_MS } from '../services/lookup-request';
import { fetchWithTimeout, linkIsFrugal } from '../services/network';
import { rowOperationActive } from '../services/row-operation-lock';
import { markZtoShopSweep, ztoShopSweepHolds, ztoShopSweepRests } from '../services/zto-shop-sweep';
import { captureZtoSession, getZtoPickupVerdict, saveZtoPickupStatus, setZtoPickupVerdict, storedZtoVerdict, ztoSignedTimeMillis, ztoVerdictCandidate } from '../services/zto-verdicts';
import { showToast } from '../ui/toast';
import { autoLookupInFlight } from './auto-lookup-state';
import { applyBarcodeCloseChange } from './barcode-ops';
import { barcodeHoldMs } from './known-origin';
import { trashZtoTerminalDecision } from './zto-final-marks';
import { fetchZtoSignedCodes, ZTO_LIST_CLIENT_MAX_PAGES } from './zto-list-fetch';
import { ztoListPositiveCount, ztoListReasonIsDefinitive } from './zto-list-model';
import { noteZtoPalmSessionRejected } from './zto-palm-session';
import { collectOpenBarcodesForZtoStatus, ZTO_SIGNED_SWEEP_MAX_DAYS, ztoReturnedTrashCandidates, ztoStatusPendingList } from './zto-status-queue';
import { ztoSignedCloseFailedAt } from './zto-status-reset';
import { ZTO_OPEN_RECHECK_MS, ztoAutoCloseEnabled, ztoStatusFeatureConfig, ztoStatusSecretIsLocked } from './zto-switches';
import type { ZtoDayRange } from '../core/zto-types';
import type { DeletedParcelRow } from '../domain/parcel';
import type { LookupConfig } from '../services/lookup-types';
import type { ScanImportCandidate } from '../services/scan-import-proof';
import type { ZtoPlacedEntry, ZtoRows, ZtoStatusEntry } from './zto-status-queue';

type ZtoSignedOwner = { signatures: string[]; open: { signature: string; signIdentity: string; side: number }[]; signature: string };
type ZtoSignedOwners = ReturnType<typeof captureZtoSignedAnswerOwners>;
type ZtoSignedSweep = { closed: number; flipped: number; more: boolean; keys: Set<string>; signedCodes: string[] | null; signedRange: ZtoDayRange | null; readRange: ZtoDayRange | null; completeServerAt: number };
type ZtoSignedCloses = { readonly cfg: LookupConfig; readonly history: ZtoRows; readonly force: boolean | undefined; readonly owners: ZtoSignedOwners; readonly limit?: number; readonly older?: ReadonlyMap<string, boolean> };
export type ZtoStatusAnswer = { closed: boolean | null; signedAt?: string | number; returnedAt?: string; leftAt?: string; sentOut?: boolean; misplaced?: boolean };
type ZtoListFailure = { notConfigured?: unknown; listReason?: unknown } | null | undefined;
export const ZTO_STATUS_SWEEP_BATCH = 10;
export const ZTO_SIGNED_SWEEP_GAP_MS = 2 * 60 * 1000;
export const ZTO_SIGNED_SWEEP_IDLE_MS = 30 * 60 * 1000;
export const ZTO_SIGNED_SWEEP_FAIL_MAX_MS = 10 * 60 * 1000;
export const ZTO_SIGNED_SWEEP_ACTIVE_MS = 20 * 1000;
export const ZTO_SIGNED_SWEEP_VISIBLE_MS = 60 * 1000;
export const ZTO_USER_ACTIVE_WINDOW_MS = 5 * 60 * 1000;
export const ZTO_SIGNED_SWEEP_LOOKBACK_DAYS = 7;
export const ZTO_SIGNED_SWEEP_RECENT_MS = 12 * 60 * 60 * 1000;
export const ZTO_SIGNED_FRESH_MS = 10 * 60 * 1000;
export const ZTO_ABANDON_HOLD_MAX_MS = 30 * 60 * 1000;
export const ZTO_SIGNED_CLOSE_RETRY_MS = 2 * 60 * 1000;
export const ZTO_ABANDON_RESUME_GAP_MS = 5 * 60 * 1000;
export const ZTO_SHOP_OPENING_GAP_MS = 4 * 60 * 60 * 1000;

export function collectTerminalTrashBarcodesForZtoStatus(trashToScan: ZtoRows = dataState.deletedItems): ZtoPlacedEntry[] {
    if (!cleanupClockIsTrustworthy() || shopScopePending()) return [];
    const now = getServerNow(), floor = getZoneDateKey(now, -ZTO_SIGNED_SWEEP_MAX_DAYS);
    const list = Array.isArray(trashToScan) ? trashToScan : [];
    const occurrences = new Map<string, number>();
    for (const item of list) for (const barcode of Array.isArray(item?.barcodes) ? item.barcodes : []) {
        const key = pickupBarcodeKey(barcode?.code);
        if (key) occurrences.set(key, (occurrences.get(key) || 0) + 1);
    }
    const out = [];
    for (const item of list) {
        if (!trashZtoTerminalDecision(item) || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(item.id)
            || item.clearClaim || item.restoreClaim || itemHasRestoreMarkers(item) || rowOperationActive(item)) continue;
        const deletedAt = Number(item.deletedAt);
        if (!Number.isFinite(deletedAt) || deletedAt <= 0 || deletedAt > now || now - deletedAt > trashRetentionMs(item)) continue;
        for (const barcode of Array.isArray(item.barcodes) ? item.barcodes : []) {
            const key = pickupBarcodeKey(barcode?.code), basis = barcodeReturnBasis(barcode, item.createdAt);
            if (!key || occurrences.get(key) !== 1 || !Number.isFinite(basis) || basis <= 0 || basis > now || getZoneDateKey(basis, 0) < floor) continue;
            out.push({ candidate: ztoVerdictCandidate(item, barcode), key, code: String(barcode.code),
                phone: String(item.phone || ''), locker: String(barcode.locker || item.locker || ''),
                signed: barcodeZtoSigned(barcode), since: Math.max(basis, barcodeSignBasis(barcode, item)), terminalDecision: true });
        }
    }
    return out;
}

export function ztoOpenRecheckIsDue(entry: { at?: number | undefined } | null | undefined) {
    if (!entry) return true;
    return elapsedSince(entry.at) > ZTO_OPEN_RECHECK_MS;
}

export async function autoCloseBarcodeFromZto(entry: Pick<ZtoStatusEntry, 'code' | 'itemId'> | null | undefined, dataToScan: ZtoRows, expectedSignIdentity?: string, signedAt?: unknown) {
    if (!entry || !ztoAutoCloseEnabled() || sessionVerificationRequired()) return false;
    const list = Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory;
    const item = list.find((i) => i && i.id === entry.itemId);
    if (!item || !Array.isArray(item.barcodes)) return false;
    const b = item.barcodes.find((x) => x && x.code === entry.code);
    if (!b || b.isClosed) return false;
    const closedAt = signedAt === undefined ? 0 : ztoSignedTimeMillis(signedAt);
    const done = await applyBarcodeCloseChange(entry.itemId as string, entry.code, true,
        { silent: true, showModal: false, ...(expectedSignIdentity === undefined ? {} : { expectedSignIdentity }), ...(closedAt ? { closedAt } : {}) });
    return done === undefined ? undefined : done === true;
}

export function ztoUserIsActive() {
    return !!ztoState.ztoUserActiveAt && elapsedSince(ztoState.ztoUserActiveAt) <= ZTO_USER_ACTIVE_WINDOW_MS;
}

export function ztoSignedSweepCadenceMs() {
    if (documentIsHidden()) return ZTO_SIGNED_SWEEP_GAP_MS;
    return ztoUserIsActive() ? ZTO_SIGNED_SWEEP_ACTIVE_MS : ZTO_SIGNED_SWEEP_VISIBLE_MS;
}

export function ztoSignedSweepWaitIsNormal() {
    const wait = ztoState.ztoSignedSweepWaitMs || ZTO_SIGNED_SWEEP_GAP_MS;
    return wait === ZTO_SIGNED_SWEEP_GAP_MS;
}

export function ztoSignedSweepIsDue(force: boolean) {
    if (force || !ztoState.ztoSignedSweepAt) return true;
    const wait = ztoSignedSweepWaitIsNormal() ? ztoSignedSweepCadenceMs() : ztoState.ztoSignedSweepWaitMs;
    return elapsedSince(ztoState.ztoSignedSweepAt) >= wait;
}

export function ztoSignedLivePollWanted(dataToScan: ZtoRows, trashToScan: ZtoRows) {
    if (documentIsHidden() || !ztoAutoCloseEnabled() || ztoState.ztoSignedOff || !ztoSignedSweepWaitIsNormal()) return false;
    return collectOpenBarcodesForZtoStatus(dataToScan).length > 0 || ztoStatusPendingList(dataToScan, trashToScan).length > 0
        || collectTerminalTrashBarcodesForZtoStatus(trashToScan).some((entry) => !entry.signed)
        || elapsedSince(ztoState.ztoReturnedSweepAt) >= ZTO_OPEN_RECHECK_MS && ztoReturnedTrashCandidates(trashToScan).length > 0;
}

export function ztoOldestOpenStamp(dataToScan: ZtoRows) {
    let oldest = 0;
    if (!Array.isArray(dataToScan)) return oldest;
    for (let i = 0; i < dataToScan.length; i++) {
        const item = dataToScan[i];
        if (!item || !item.id || !Array.isArray(item.barcodes)) continue;
        if (!item.barcodes.some((b) => b && !b.isClosed)) continue;
        const at = parseFloat(item.createdAt) || parseTimestampFromId(item.id) || 0;
        if (at > 0 && (!oldest || at < oldest)) oldest = at;
    }
    return oldest;
}

export function ztoOpenSinceDay(oldestOpenAt: number, from: string) {
    if (!(oldestOpenAt > 0)) return from;
    const oldest = getZoneDateKey(oldestOpenAt, 0);
    const floor = getZoneDateKey(getServerNow(), -ZTO_SIGNED_SWEEP_MAX_DAYS);
    const day = oldest > floor ? oldest : floor;
    return day < from ? day : from;
}

export function ztoSignedSweepRange(oldestOpenAt?: number, pendingOnly?: boolean): ZtoDayRange {
    const now = getServerNow();
    const recent = !!pendingOnly || (ztoState.ztoSignedSweepOkAt
        && elapsedSince(ztoState.ztoSignedSweepOkAt) < ZTO_SIGNED_SWEEP_RECENT_MS);
    let from = getZoneDateKey(now, recent ? -1 : -ZTO_SIGNED_SWEEP_LOOKBACK_DAYS);
    if (!recent) from = ztoOpenSinceDay(oldestOpenAt as number, from);
    const floor = getZoneDateKey(now, -ZTO_SIGNED_SWEEP_MAX_DAYS);
    if (ztoState.ztoSignedMismatchFrom && ztoState.ztoSignedMismatchFrom < floor) ztoState.ztoSignedMismatchFrom = floor;
    const mismatchFrom = ztoState.ztoSignedMismatchFrom;
    if (!pendingOnly && mismatchFrom && mismatchFrom < from && elapsedSince(ztoState.ztoSignedMismatchWideAt) >= ZTO_SIGNED_FRESH_MS) from = mismatchFrom;
    return { from: from, to: getZoneDateKey(now, 0) };
}

function ztoLocalSweepGuards() {
    return ztoAutoCloseEnabled() && !!ztoStatusFeatureConfig() && !ztoState.ztoSignedOff;
}

export function ztoAbandonCleanupIsHeld(ripeAt?: number) {
    if (ztoState.ztoSignedOff) return false;
    let sharedRipeHeld = false;
    let resumeGap = ZTO_ABANDON_RESUME_GAP_MS;
    if (!ztoLocalSweepGuards()) {
        if (!ztoShopSweepHolds(ripeAt)) {
            if (!ztoShopSweepRests()) return false;
            resumeGap = ZTO_SHOP_OPENING_GAP_MS;
        }
        const bounds = getServerClockBounds();
        sharedRipeHeld = !bounds || bounds.lowerMs - (ripeAt as number) <= ZTO_ABANDON_HOLD_MAX_MS;
    } else {
        const fresh = !!ztoState.ztoSignedCompleteAt && elapsedSince(ztoState.ztoSignedCompleteAt) <= ZTO_SIGNED_FRESH_MS;
        const covers = typeof ripeAt !== 'number' || !isFinite(ripeAt) || ztoState.ztoSignedCompleteServerAt >= ripeAt;
        if (fresh && covers) return false;
        if (ztoStatusSecretIsLocked(ztoStatusFeatureConfig())) {
            ztoState.ztoAbandonCheckedAt = Date.now();
            ztoState.ztoAbandonHoldSince = 0;
            return true;
        }
    }
    const resumed = !!ztoState.ztoAbandonCheckedAt && elapsedSince(ztoState.ztoAbandonCheckedAt) > resumeGap;
    ztoState.ztoAbandonCheckedAt = Date.now();
    if (!ztoState.ztoAbandonHoldSince || resumed) ztoState.ztoAbandonHoldSince = Date.now();
    return sharedRipeHeld || elapsedSince(ztoState.ztoAbandonHoldSince) <= ZTO_ABANDON_HOLD_MAX_MS;
}

export function ztoSignedSweepBackoffMs() {
    const base = Math.max(ZTO_SIGNED_SWEEP_GAP_MS, ztoState.ztoSignedSweepWaitMs || 0);
    return Math.min(ZTO_SIGNED_SWEEP_FAIL_MAX_MS, base * 2);
}

export function ztoSignedCloseRetryIsHeld(key: string) {
    const at = ztoSignedCloseFailedAt.get(key);
    return !!at && elapsedSince(at) < ZTO_SIGNED_CLOSE_RETRY_MS;
}

function ztoSignedEntryRow(entry: ZtoStatusEntry, dataToScan: ZtoRows) {
    const list = Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory;
    const item = list.find((i) => i && i.id === entry.itemId);
    const b = item && Array.isArray(item.barcodes) ? item.barcodes.find((x) => x && x.code === entry.code) : null;
    return { item, b };
}

function ztoSignedBarcodeStillOpen(entry: ZtoStatusEntry, dataToScan: ZtoRows) {
    const { b } = ztoSignedEntryRow(entry, dataToScan);
    return !!b && !b.isClosed;
}

function ztoSignedEntryAbandonRipe(entry: ZtoStatusEntry, dataToScan: ZtoRows) {
    const { item, b } = ztoSignedEntryRow(entry, dataToScan);
    if (!b) return false;
    const now = getServerNow();
    return barcodeAbandonIsRipe(b, (item as DeletedParcelRow).createdAt || parseTimestampFromId((item as DeletedParcelRow).id) || now, now, barcodeHoldMs(item as DeletedParcelRow, b));
}

function ztoOlderSignIsUndecided(entry: ZtoStatusEntry, dataToScan: ZtoRows, listed: boolean) {
    const verdict = getZtoPickupVerdict(entry.code, entry.candidate);
    const answered = verdict?.closed === false || !listed && verdict?.closed === null;
    return ztoSignedEntryAbandonRipe(entry, dataToScan) && !(answered && !ztoOpenRecheckIsDue(verdict));
}

export function ztoSignedCloseIsHeld(key: unknown, force?: boolean, candidate?: ScanImportCandidate) {
    if (force) return false;
    const verdict = getZtoPickupVerdict(key, candidate);
    return !!(verdict && verdict.closed === true && !ztoOpenRecheckIsDue(verdict));
}

function ztoSignMayPrecede(entry: ZtoStatusEntry, dataToScan: ZtoRows, day: string) {
    const { item, b } = ztoSignedEntryRow(entry, dataToScan);
    return getZoneDateKey(Number(b?.createdAt ?? item?.createdAt) || 0, 0) < day;
}

function ztoSignMayPrecedeToday(entry: ZtoStatusEntry, dataToScan: ZtoRows) {
    const { item, b } = ztoSignedEntryRow(entry, dataToScan);
    const basis = Math.max(Number(b?.createdAt ?? item?.createdAt) || 0, Number(entry.since) || 0);
    return !basis || getZoneDateKey(basis, 0) < getZoneDateKey(getServerNow(), 0);
}

function ztoSignedMatchSkipped(dataToScan: ZtoRows, signedFor: (entry: { key: string; since: number }) => boolean) {
    const list = Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory;
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.id || !(item.clearClaim || itemHasRestoreMarkers(item))) continue;
        const codes = Array.isArray(item.barcodes) ? item.barcodes : [];
        for (let j = 0; j < codes.length; j++) {
            const b = codes[j];
            if (!b || b.isClosed) continue;
            const key = pickupBarcodeKey(b.code);
            if (key && signedFor({ key: key, since: barcodeSignBasis(b, item) })) return true;
        }
    }
    return false;
}

function ztoSignedSweepNothing(): ZtoSignedSweep {
    return { closed: 0, flipped: 0, more: false, keys: new Set(), signedCodes: null, signedRange: null, readRange: null, completeServerAt: 0 };
}

export function settleZtoSignedRead(completeServerAt: number, completeAt = Date.now()) {
    if (completeServerAt) {
        ztoState.ztoSignedCompleteAt = completeAt;
        ztoState.ztoSignedCompleteServerAt = completeServerAt;
        ztoState.ztoAbandonHoldSince = 0;
    }
    markZtoShopSweep(completeServerAt);
}

export async function closeZtoSignedEntries({ cfg, history, force, owners, limit = ZTO_STATUS_SWEEP_BATCH, older }: ZtoSignedCloses, entries: ZtoStatusEntry[], signedAtOf: (key: string) => string | number | undefined) {
    const session = captureZtoSession();
    const out = { closed: 0, more: false, finished: true, keys: new Set<string>() };
    let tried = 0;
    for (const entry of entries) {
        if (!owners.current(entry.key)) { out.finished = false; continue; }
        if (ztoSignedCloseRetryIsHeld(entry.key)) {
            out.finished = false;
            out.keys.add(entry.key);
            continue;
        }
        if (ztoSignedCloseIsHeld(entry.key, force, entry.candidate) && !ztoSignedEntryAbandonRipe(entry, history)) continue;
        if (tried >= limit) {
            out.more = true;
            ztoState.ztoSignedSweepWaitMs = 1;
            out.finished = false;
            break;
        }
        if (navigator.onLine === false) { out.finished = false; break; }
        tried++;
        const undecided = !!older?.has(entry.key);
        let signedAt = undecided ? undefined : signedAtOf(entry.key);
        if (undecided || !signedAt && ztoSignMayPrecedeToday(entry, history) && ztoSignedNetworkAllowed(force)) {
            const probe = ztoSignedNetworkAllowed(force) ? await checkZtoStatusForBarcode(cfg, entry.code).catch(() => null) : null;
            if (!session.current()) return null;
            owners.refresh();
            if (!owners.current(entry.key)) { out.finished = false; continue; }
            if (undecided && probe?.closed !== true) {
                if (probe && (probe.closed === false || !older?.get(entry.key))) setZtoPickupVerdict(entry.code, probe.closed);
                else {
                    ztoSignedCloseFailedAt.set(entry.key, Date.now());
                    out.finished = false;
                }
                continue;
            }
            if (probe && probe.closed === true && probe.signedAt) signedAt = probe.signedAt;
        }
        const done = await autoCloseBarcodeFromZto(entry, history, owners.identity(entry.key), signedAt);
        if (!session.current()) return null;
        owners.refresh();
        if (!owners.current(entry.key)) { out.finished = false; continue; }
        if (done === undefined) { out.finished = false; break; }
        if (done === false && ztoSignedBarcodeStillOpen(entry, history)) {
            ztoSignedCloseFailedAt.set(entry.key, Date.now());
            out.keys.add(entry.key);
            out.finished = false;
            continue;
        }
        setZtoPickupVerdict(entry.code, true, signedAt);
        out.keys.add(entry.key);
        if (done) out.closed++;
    }
    return out;
}

export async function closeZtoSignedBarcodes(cfg: LookupConfig, entries: ZtoStatusEntry[], dataToScan: ZtoRows, force?: boolean, pending?: ZtoStatusEntry[], returnedSince = 0, answerOwners?: ZtoSignedOwners | null) {
    const session = captureZtoSession();
    const out = ztoSignedSweepNothing();
    const open = Array.isArray(entries) ? entries : [];
    const stale = Array.isArray(pending) ? pending : [];
    if (!open.length && !stale.length && !returnedSince) return out;
    const owners = answerOwners || captureZtoSignedAnswerOwners(open.concat(stale),
        Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory, dataState.deletedItems);
    ztoState.ztoSignedSweepAt = Date.now();
    const readClock = captureClockOperation();
    const readServerAt = getServerClockBounds()?.lowerMs || 0;
    const oldestOpen = ztoOldestOpenStamp(Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory);
    const range = ztoSignedSweepRange(oldestOpen, !open.length);
    if (returnedSince) range.from = ztoOpenSinceDay(returnedSince, range.from);
    let signed = null;
    try {
        signed = await fetchZtoSignedCodes(cfg, range.from, range.to);
    } catch (caught) {
        const e = caught as ZtoListFailure;
        if (!session.current()) return out;
        const definitive = !!(e && e.notConfigured && ztoListReasonIsDefinitive(e.listReason));
        ztoState.ztoSignedSweepWaitMs = definitive ? ZTO_SIGNED_SWEEP_IDLE_MS : ztoSignedSweepBackoffMs();
        if (definitive) ztoState.ztoSignedOff = true;
        return out;
    }
    if (!session.current()) return out;
    owners.refresh();
    if (!signed || !signed.measured) {
        ztoState.ztoSignedSweepWaitMs = ZTO_SIGNED_SWEEP_IDLE_MS;
        if (signed) ztoState.ztoSignedOff = true;
        return out;
    }
    ztoState.ztoSignedOff = false;
    out.readRange = range;
    ztoState.ztoSignedSweepWaitMs = signed.partial || signed.truncated ? ztoSignedSweepBackoffMs() : ZTO_SIGNED_SWEEP_GAP_MS;
    if (signed.truncated && !ztoState.ztoSignedTruncatedNoted) {
        ztoState.ztoSignedTruncatedNoted = true;
        showToast('⚠️ បញ្ជី «ចុះហត្ថលេខា» ZTO វែងពេក (លើស ' + ZTO_LIST_CLIENT_MAX_PAGES + ' ទំព័រក្នុងមួយថ្ងៃ) ➜ កញ្ចប់ខ្លះនឹងពិនិត្យម្តងមួយ');
    }
    if (!signed.partial && !signed.truncated) {
        out.signedCodes = signed.codes.slice();
        if (!ztoListPositiveCount(signed.signedMismatch)) out.signedRange = range;
    }
    const signedKeys = new Set<string>();
    for (let i = 0; i < signed.codes.length; i++) {
        const key = pickupBarcodeKey(signed.codes[i]);
        if (key) signedKeys.add(key);
    }
    const signedTimes = new Map<string, number>();
    const signedRawTimes = new Map<string, string | number>();
    for (const row of Array.isArray(signed.signedRows) ? signed.signedRows : []) {
        const key = pickupBarcodeKey(row && row.barcode);
        const stamp = ztoSignedTimeMillis(row && row.at, serverClockIsTrustworthy() ? getServerNow() : Infinity);
        if (key && stamp > (signedTimes.get(key) || 0)) {
            signedTimes.set(key, stamp);
            signedRawTimes.set(key, row.at as string);
        }
    }
    const signedFor = (entry: { key: string; since: number }) => {
        if (!signedKeys.has(entry.key)) return false;
        const at = signedTimes.get(entry.key);
        return !at || at >= (Number(entry.since) || 0);
    };
    const wideFrom = lookupApiIsPalm(cfg) ? '' : ztoOpenSinceDay(oldestOpen, getZoneDateKey(getServerNow(), -ZTO_SIGNED_SWEEP_LOOKBACK_DAYS));
    const unseen = (entry: ZtoStatusEntry) => signedKeys.has(entry.key) ? !signedFor(entry) : ztoSignMayPrecede(entry, dataToScan, wideFrom);
    const older = new Map(open.filter((entry) => unseen(entry) && ztoOlderSignIsUndecided(entry, dataToScan, signedKeys.has(entry.key))).map((entry) => [entry.key, signedKeys.has(entry.key)]));
    const closes = await closeZtoSignedEntries({ cfg, history: dataToScan, force, owners, older }, open.filter((entry) => signedFor(entry) || older.has(entry.key)), (key) => signedRawTimes.get(key));
    if (!closes) return ztoSignedSweepNothing();
    let finished = closes.finished;
    out.closed = closes.closed;
    out.more = closes.more;
    out.keys = closes.keys;
    for (const entry of stale) {
        if (out.keys.has(entry.key)) continue;
        if (!signedFor(entry)) continue;
        if (!owners.current(entry.key)) { finished = false; continue; }
        const at = signedTimes.get(entry.key);
        if (!at && (entry.terminalDecision || getZtoPickupVerdict(entry.code, entry.candidate)?.closed !== false)) continue;
        setZtoPickupVerdict(entry.code, true, signedRawTimes.get(entry.key), true);
        out.keys.add(entry.key);
        out.flipped++;
    }
    if (out.flipped) saveZtoPickupStatus();
    if (finished && ztoSignedMatchSkipped(dataToScan, signedFor)) finished = false;
    const rangeComplete = !!open.length && finished && !signed.partial && !signed.truncated;
    const mismatched = ztoListPositiveCount(signed.signedMismatch) > 0;
    const coversMismatch = !ztoState.ztoSignedMismatchFrom || range.from <= ztoState.ztoSignedMismatchFrom;
    if (ztoState.ztoSignedMismatchFrom && coversMismatch) ztoState.ztoSignedMismatchWideAt = Date.now();
    if (rangeComplete && mismatched && (!ztoState.ztoSignedMismatchFrom || range.from < ztoState.ztoSignedMismatchFrom)) {
        ztoState.ztoSignedMismatchFrom = range.from;
        ztoState.ztoSignedMismatchWideAt = Date.now();
    }
    if (rangeComplete && !mismatched && coversMismatch) ztoState.ztoSignedMismatchFrom = '';
    const complete = rangeComplete && !mismatched && !ztoState.ztoSignedMismatchFrom
        && !!readServerAt && readClock.current();
    if (rangeComplete) ztoState.ztoSignedSweepOkAt = Date.now();
    out.completeServerAt = complete ? readServerAt : 0;
    if (!complete || !lookupApiIsPalm(cfg)) settleZtoSignedRead(out.completeServerAt);
    return out;
}

export function ztoAbandonHoldIsActive() {
    return !!ztoState.ztoAbandonHoldSince && elapsedSince(ztoState.ztoAbandonHoldSince) <= ZTO_ABANDON_HOLD_MAX_MS;
}

export function ztoSignedNetworkAllowed(userAsked?: boolean) {
    if (navigator.onLine === false) return false;
    if (!userAsked && linkIsFrugal() && !ztoAbandonHoldIsActive()) return false;
    return autoLookupInFlight.size === 0;
}

export async function checkZtoStatusForBarcode(cfg: LookupConfig, code: string) {
    const session = captureZtoSession();
    const statusUrl = new URL(cfg.url.replace('{barcode}', encodeURIComponent(code)), window.location.href);
    statusUrl.searchParams.set('status', '1');
    const targetUrl = statusUrl.href;
    const headers = await buildLookupRequestHeaders(cfg);
    await addZtoIdentityHeader(cfg, headers);
    if (!session.current()) return null;
    const out = await fetchWithTimeout(targetUrl, { headers }, ZTO_AUTO_LOOKUP_TIMEOUT_MS,
        'ZTO status timed out', (r) => r.json().catch(() => null));
    if (!out.res.ok) {
        if (out.res.status === 401 && lookupApiIsPalm(cfg) && session.current()) noteZtoPalmSessionRejected(cfg);
        return null;
    }
    const data = out.body;
    if (!data || typeof data !== 'object') return null;
    const answer: ZtoStatusAnswer = { closed: typeof data.ztoClosed === 'boolean' ? data.ztoClosed : null };
    const trusted = serverClockIsTrustworthy();
    const signedAt = answer.closed === true ? ztoSignedTimeMillis(data.ztoSignedAt, trusted ? getServerNow() : Infinity) : 0;
    if (signedAt) answer.signedAt = trusted ? signedAt : data.ztoSignedAt;
    if (typeof data.ztoReturnedAt === 'string' && data.ztoReturnedAt) answer.returnedAt = data.ztoReturnedAt;
    if (answer.returnedAt && data.ztoSentOutAt === answer.returnedAt) answer.sentOut = true;
    else if (answer.returnedAt && data.ztoMisplacedAt === answer.returnedAt) answer.misplaced = true;
    else if (answer.returnedAt && typeof data.ztoLeftAt === 'string' && data.ztoLeftAt) answer.leftAt = data.ztoLeftAt;
    return answer;
}

export function captureZtoSignedAnswerOwners(entries: ZtoStatusEntry[], history: ZtoRows, trash: ZtoRows) {
    const terminalKeys = new Set(entries.filter((entry) => entry.terminalDecision).map((entry) => entry.key));
    const liveHistory = history === dataState.scanHistory;
    const liveTrash = trash === dataState.deletedItems;
    const identities = () => {
        const index = new Map<string, ZtoSignedOwner>();
        const sources: ZtoRows[] = [liveHistory ? dataState.scanHistory : history, liveTrash ? dataState.deletedItems : trash];
        sources.forEach((list, side) => {
            for (const item of Array.isArray(list) ? list : []) {
                for (const barcode of Array.isArray(item?.barcodes) ? item.barcodes : []) {
                    const key = pickupBarcodeKey(barcode?.code);
                    if (!key) continue;
                    const signIdentity = barcodeSignIdentity(item, barcode);
                    const released = !terminalKeys.has(key) || side === 1 && !!trashZtoTerminalDecision(item)
                        && !item.restoreClaim && !item.clearClaim && !itemHasRestoreMarkers(item) && !rowOperationActive(item);
                    const signature = JSON.stringify([side, item.id ?? null, signIdentity, barcode.scanIntent ?? null, released]);
                    if (!index.has(key)) index.set(key, { signatures: [], open: [] } as Partial<ZtoSignedOwner> as ZtoSignedOwner);
                    const owner = index.get(key) as ZtoSignedOwner;
                    owner.signatures.push(signature);
                    if (!barcode.isClosed) owner.open.push({ signature, signIdentity, side });
                }
            }
        });
        for (const owner of index.values()) owner.signature = JSON.stringify(owner.signatures.sort());
        return index;
    };
    const captured = identities();
    const measured = new Map(entries.map((entry) => [entry.key, storedZtoVerdict(entry.key)]));
    let latest = captured;
    return {
        refresh: () => { latest = identities(); },
        current: (key: string) => {
            const owner = captured.get(key), live = latest.get(key);
            const terminalOwner = terminalKeys.has(key) && owner?.signatures.length === 1;
            return !!owner && owner.open.length <= 1 && (terminalOwner || owner.open.every((entry) => entry.side === 0)) && live?.signature === owner.signature
                && live.open.length <= owner.open.length
                && live.open.every((entry) => entry.signature === owner.open[0]?.signature)
                && storedZtoVerdict(key) === measured.get(key);
        },
        identity: (key: string) => captured.get(key)?.open[0]?.signIdentity
    };
}
