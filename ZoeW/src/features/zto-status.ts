import { sessionVerificationRequired } from '../core/session-verification';
import { modalIsOpen } from '../core/modals';
import { viewState } from '../core/view-state';
import { dataState, firebaseState, lookupState, securityState, uiState, ztoState } from '../core/state';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds, getServerNow, serverClockIsTrustworthy } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { createScanImportProofCache, type ScanImportBinding, type ScanImportCandidate, type ScanImportProof } from '../services/scan-import-proof';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { ZTO_AUTOCLOSE_KEY, ZTO_STATUS_STORE_KEY } from '../core/storage-keys';
import { VIEW_NOT_MEASURABLE_NOTICE, VIEW_NOT_MEASURABLE_TEXT, ZTO_SYNC_VIEW_KEYS } from '../core/text';
import { appZoneParts, getZoneDateKey, ztoScanStampMillis } from '../core/timezone';
import { barcodeAbandonIsRipe, barcodeReturnBasis, barcodeZtoReturned, barcodeZtoMisplaced, barcodeZtoSentOut, barcodeSignIdentity, barcodeSignBasis, barcodeZtoSigned, itemHasRestoreMarkers, parseTimestampFromId } from '../domain/barcode';
import { trashRetentionMs } from '../domain/cleanup';
import { rowOperationActive } from '../services/row-operation-lock';
import { pickupBarcodeKey } from '../domain/pickup';
import { ZTO_AUTO_LOOKUP_TIMEOUT_MS, autoLookupInFlight } from './auto-lookup';
import { applyBarcodeCloseChange } from './barcode-ops';
import { isPinFlowPending } from './config';
import { lookupApiIsPalm, lookupApiIsZto } from './customer-table-prefetch';
import { addZtoIdentityHeader, buildLookupRequestHeaders, lookupApiSendsHeader } from './lookup-api';
import { noteZtoPalmSessionRejected } from './zto-palm-login';
import { getLookupApiConfig } from './lookup-config';
import { requestPinBeforeConfig } from './pin';
import { trashReasonOf } from './trash';
import { ZTO_FAST_MODE_HINT, ZTO_LIST_CLIENT_MAX_PAGES, fetchZtoListPage, fetchZtoReturnedPages, fetchZtoScanPages, fetchZtoSignedCodes, ztoListPageLimit, ztoListPositiveCount, ztoListReasonIsDefinitive, ztoListSignedEvidence, ztoListSignedProbe } from './zto-list-sync';
import { removeReturnedZtoBarcodes } from './zto-returned';
import { scheduleZtoFinalMarks, trashRestoreBlockOf, trashZtoTerminalDecision } from './zto-final-marks';
import { anyDbListenerViewIsStale, emptyViewMessage } from '../services/db-listeners';
import { fetchWithTimeout, linkIsFrugal } from '../services/network';
import { markZtoShopSweep, ztoShopSweepHolds } from '../services/zto-shop-sweep';
import { claimZtoSweepLane, ztoSweepLaneOf, ztoSweepLaneTurn } from '../services/zto-sweep-lane';
import { documentIsHidden } from '../platform/document-io';
import { closeModal, openModalHelper } from '../ui/modal';
import { drawerAction } from '../ui/page-nav';
import { showToast } from '../ui/toast';
import type { ZtoDayRange, ZtoReturnedRead, ZtoVerdict } from '../core/zto-types';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { LookupConfig, MaybeLookupConfig } from '../services/lookup-types';

type ZtoRows = DeletedParcelRow[];
type ZtoStatusEntry = {
    key: string; code: string; since: number; candidate?: ScanImportCandidate; itemId?: string; open?: boolean; signed?: boolean;
    closedAt?: number; deletedAt?: number; terminalDecision?: boolean; returnedTrash?: boolean;
};
type ZtoPlacedEntry = ZtoStatusEntry & { phone: string; locker: string };
type ZtoOpenEntry = ZtoStatusEntry & { itemId: string };
type ZtoSignedOwner = { signatures: string[]; open: { signature: string; signIdentity: string; side: number }[]; signature: string };
type ZtoSignedOwners = ReturnType<typeof captureZtoSignedAnswerOwners>;
type ZtoSignedSweep = { closed: number; flipped: number; more: boolean; keys: Set<string>; signedCodes: string[] | null; signedRange: ZtoDayRange | null; readRange: ZtoDayRange | null };
type ZtoStatusAnswer = { closed: boolean | null; signedAt?: string | number; returnedAt?: string; sentOut?: boolean; misplaced?: boolean };
type ZtoListFailure = { notConfigured?: unknown; listReason?: unknown } | null | undefined;

export const ZTO_STATUS_TTL_MS = 3 * 24 * 60 * 60 * 1000;

export const ZTO_STATUS_MAX = 2000;

export const ZTO_STATUS_SWEEP_DELAY_MS = 1500;

export const ZTO_STATUS_SWEEP_GAP_MS = 20000;

export const ZTO_STATUS_FAIL_BACKOFF_MS = [20000, 60000, 180000, 600000];

export const ZTO_STATUS_SWEEP_BATCH = 10;

export const ZTO_STATUS_READ_CONCURRENCY = 3;

export const ZTO_STATUS_BANNER_CODES = 3;

export const ZTO_OPEN_RECHECK_MS = 60 * 60 * 1000;

export const ZTO_SIGNED_SWEEP_GAP_MS = 2 * 60 * 1000;

export const ZTO_SIGNED_SWEEP_IDLE_MS = 30 * 60 * 1000;

export const ZTO_SIGNED_SWEEP_FAIL_MAX_MS = 10 * 60 * 1000;

export const ZTO_SIGNED_SWEEP_ACTIVE_MS = 20 * 1000;

export const ZTO_SIGNED_SWEEP_VISIBLE_MS = 60 * 1000;

export const ZTO_USER_ACTIVE_WINDOW_MS = 5 * 60 * 1000;

export const ZTO_SIGNED_SWEEP_LOOKBACK_DAYS = 7;

export const ZTO_SIGNED_SWEEP_RECENT_MS = 12 * 60 * 60 * 1000;

export const ZTO_SIGNED_SWEEP_MAX_DAYS = 30;

export const ZTO_SIGNED_FRESH_MS = 10 * 60 * 1000;

export const ZTO_ABANDON_HOLD_MAX_MS = 30 * 60 * 1000;

export const ZTO_SIGNED_CLOSE_RETRY_MS = 2 * 60 * 1000;

const ztoSignedCloseFailedAt = new Map<string, number>();
const ztoPickupVerdictSeenAt = new Map<string, number>();
const ztoSignedTimeProbeAt = new Map<string, number>();
const ztoStatusAskedAt = new Map<string, number>();
const ztoReturnedTrashAskedAt = new Map<string, number>();
let ztoBarWalkFrom = 0;

const ZTO_RETURNED_PARTIAL_TRIES_MAX = 3;

let ztoReturnedOwed = { from: '', partials: 0 };

function ztoReturnedOwedRange(oldestOpen: number): ZtoDayRange {
    const range = ztoSignedSweepRange(oldestOpen);
    if (!ztoReturnedOwed.from) return range;
    const floor = getZoneDateKey(getServerNow(), -ZTO_SIGNED_SWEEP_MAX_DAYS);
    return { from: ztoReturnedOwed.from > floor ? ztoReturnedOwed.from : floor, to: range.to };
}

function settleZtoReturnedOwed(back: ZtoReturnedRead) {
    const states = [back.state, back.sentState];
    if (states.includes('failed') || states.includes('partial') && ++ztoReturnedOwed.partials < ZTO_RETURNED_PARTIAL_TRIES_MAX) return;
    ztoReturnedOwed = { from: '', partials: 0 };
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

export const ZTO_ABANDON_RESUME_GAP_MS = 5 * 60 * 1000;

export const ztoPickupStatus = new Map<string, ZtoVerdict>();

export function ztoVerdictCandidate(item: ParcelRow | null | undefined, barcode: ParcelBarcode | null | undefined): ScanImportCandidate | undefined {
    if (!barcode?.scanIntent || !barcode?.code) return undefined;
    return { scope: liveShopScope(), intent: barcode.scanIntent, code: barcode.code,
        birth: barcode.createdAt as number, identity: barcodeSignIdentity(item, barcode) };
}

function ztoImportLegacyValid(entry: ZtoVerdict | null | undefined) {
    return !!entry && typeof entry === 'object' && !Array.isArray(entry) && [true, false, null].includes(entry.closed)
        && Number.isFinite(entry.at) && entry.at > 0 && (entry.closed !== true || Number.isFinite(entry.signedAt)
            && entry.signedAt > 0 && typeof entry.signedAtExact === 'boolean');
}

function readDurableZtoImportLegacy(code: unknown): { ok: boolean; value: ZtoVerdict | null } {
    try {
        if (!appLocalStore) return { ok: false, value: null };
        const raw = appLocalStore.getItem(ZTO_STATUS_STORE_KEY);
        if (raw === null) return { ok: true, value: null };
        const map = JSON.parse(raw);
        if (!map || typeof map !== 'object' || Array.isArray(map)) return { ok: false, value: null };
        const entry = map[pickupBarcodeKey(code)];
        if (entry === undefined) return { ok: true, value: null };
        if (!ztoImportLegacyValid(entry)) return { ok: false, value: null };
        return { ok: true, value: entry };
    } catch (e) { return { ok: false, value: null }; }
}

export function getZtoPickupVerdict(code: unknown, candidate?: ScanImportCandidate) {
    loadZtoPickupStatusOnce();
    const legacy = ztoPickupStatus.get(pickupBarcodeKey(code));
    if (resolveZtoPickupSignTime(legacy)) saveZtoPickupStatus();
    const stored = candidate && pickupBarcodeKey(candidate.code) === pickupBarcodeKey(code) ? createScanImportProofCache(appLocalStore).inspect(candidate, Date.now()) : null;
    if (stored?.status === 'invalid') return undefined;
    const bound = stored?.status === 'bound' ? stored.entry : null;
    if (!bound) return legacy;
    const durable = readDurableZtoImportLegacy(code);
    if (!durable.ok || legacy && !ztoImportLegacyValid(legacy)) return undefined;
    const latest = !legacy || durable.value && durable.value.at >= legacy.at ? durable.value : legacy;
    return latest && latest.at >= bound.at ? latest : bound;
}

export function persistZtoImportVerdict(binding: ScanImportBinding, proof: ScanImportProof) {
    loadZtoPickupStatusOnce();
    const current = () => {
        const legacy = ztoPickupStatus.get(pickupBarcodeKey(binding.code));
        const durable = readDurableZtoImportLegacy(binding.code);
        return durable.ok && [legacy, durable.value].every(value => !value || ztoImportLegacyValid(value)
            && (value.at < proof.observedAt || value.closed === true));
    };
    if (!current()) return 'hold';
    const result = createScanImportProofCache(appLocalStore).publish(binding, proof, Date.now());
    return current() ? result : 'hold';
}

export function captureZtoSession() {
    const generation = ztoState.ztoSessionGeneration;
    const capturedAuthGeneration = firebaseState.authGeneration;
    const lookupGeneration = lookupState.customerDataTableSessionGeneration;
    const capturedDatabase = firebaseState.db;
    return {
        ownsLock: () => generation === ztoState.ztoSessionGeneration,
        current: () => generation === ztoState.ztoSessionGeneration
            && capturedAuthGeneration === firebaseState.authGeneration
            && lookupGeneration === lookupState.customerDataTableSessionGeneration
            && capturedDatabase === firebaseState.db
    };
}

export function loadZtoPickupStatusOnce() {
    if (ztoState.ztoStatusLoaded) return;
    ztoState.ztoStatusLoaded = true;
    let parsed = null;
    try {
        const raw = appLocalStore ? appLocalStore.getItem(ZTO_STATUS_STORE_KEY) : null;
        parsed = raw ? JSON.parse(raw) : null;
    } catch (e) {
        parsed = null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    let upgraded = false;
    Object.keys(parsed).forEach((key) => {
        const entry = parsed[key];
        if (!entry || typeof entry !== 'object') return;
        if (entry.closed !== true && entry.closed !== false && entry.closed !== null) return;
        const at = parseFloat(entry.at);
        if (!isFinite(at) || elapsedSince(at) > ZTO_STATUS_TTL_MS) return;
        const restored: ZtoVerdict = { closed: entry.closed, at: at };
        if (entry.closed === true) {
            const stored = typeof entry.signedAt === 'number' && isFinite(entry.signedAt) && entry.signedAt > 0 ? entry.signedAt : 0;
            restored.signedAt = stored;
            const pending = entry.signedAtPending ?? (!stored ? entry.signedAt : undefined);
            if (ztoSignedTimeMillis(pending, Infinity)) restored.signedAtPending = pending;
            restored.signedAtExact = !!restored.signedAt && entry.signedAtExact === true;
            if (resolveZtoPickupSignTime(restored)) upgraded = true;
        }
        ztoPickupStatus.set(key, restored);
    });
    if (upgraded) saveZtoPickupStatus();
}

export function saveZtoPickupStatus() {
    const out: Record<string, ZtoVerdict> = {};
    ztoPickupStatus.forEach((entry, key) => {
        out[key] = { closed: entry.closed, at: entry.at };
        if (entry.closed === true && ztoSignedTimeMillis(entry.signedAtPending, Infinity)) out[key].signedAtPending = entry.signedAtPending;
        if (entry.closed === true && typeof entry.signedAt === 'number' && isFinite(entry.signedAt) && entry.signedAt > 0) {
            out[key].signedAt = entry.signedAt;
            out[key].signedAtExact = entry.signedAtExact === true;
        }
    });
    safeStoreSet(appLocalStore, ZTO_STATUS_STORE_KEY, JSON.stringify(out));
}

export function clearZtoPickupStatusStore() {
    ztoState.ztoSessionGeneration++;
    clearTimeout(ztoState.ztoStatusSweepTimer);
    ztoState.ztoStatusSweepTimer = null;
    ztoState.ztoStatusInFlight = false;
    ztoState.ztoStatusLastSweepAt = 0;
    ztoState.ztoStatusSweepCursor = 0;
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoListSyncResult = null;
    ztoState.ztoListPreview = null;
    ztoListSignedProbe.clear();
    ztoListSignedEvidence.clear();
    viewState.ztoListSyncSite = '';
    ztoState.ztoSignedSweepAt = 0;
    ztoState.ztoSignedSweepOkAt = 0;
    ztoState.ztoSignedSweepWaitMs = 0;
    ztoState.ztoReturnedSweepAt = 0;
    ztoState.ztoSignedCompleteAt = 0;
    ztoState.ztoSignedCompleteServerAt = 0;
    ztoSignedCloseFailedAt.clear();
    ztoPickupVerdictSeenAt.clear();
    ztoSignedTimeProbeAt.clear();
    ztoStatusAskedAt.clear();
    ztoReturnedTrashAskedAt.clear();
    ztoBarWalkFrom = 0;
    ztoReturnedOwed = { from: '', partials: 0 };
    ztoState.ztoSignedSplitAt = 0;
    ztoState.ztoSignedSplitFrom = '';
    ztoState.ztoSignedMismatchFrom = '';
    ztoState.ztoSignedMismatchWideAt = 0;
    ztoState.ztoSignedOff = false;
    ztoState.ztoSignedTruncatedNoted = false;
    ztoState.ztoAbandonHoldSince = 0;
    ztoPickupStatus.clear();
    createScanImportProofCache(appLocalStore).clear();
    ztoState.ztoStatusBannerSig = '';
    ztoState.ztoStatusModalSig = '';
    ztoState.ztoStatusFailStreak = 0;
    safeStoreRemove(appLocalStore, ZTO_STATUS_STORE_KEY);
    renderZtoSyncBanner();
}

export function evictOneZtoPickupVerdict(protectedKey?: string) {
    let victim: string | null = null;
    ztoPickupStatus.forEach((entry, key) => {
        if (victim !== null || key === protectedKey) return;
        if (!entry || entry.closed !== false) victim = key;
    });
    if (victim === null) {
        ztoPickupStatus.forEach((_entry, key) => {
            if (victim !== null || key === protectedKey) return;
            victim = key;
        });
    }
    if (victim === null) return false;
    ztoPickupStatus.delete(victim);
    return true;
}

export function ztoSignedTimeMillis(value: unknown, now = getServerNow()) {
    let stamp = typeof value === 'number' ? value : 0;
    if (typeof value === 'string') {
        const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
        if (!parts) return 0;
        stamp = ztoScanStampMillis(value);
        if (!stamp) return 0;
        const shown = appZoneParts(stamp);
        if ([shown.year, shown.month, shown.day, shown.hour, shown.minute, shown.second].join('-')
            !== [parts[1], parts[2], parts[3], parts[4], parts[5], parts[6] || '00'].join('-')) return 0;
    }
    return Number.isFinite(stamp) && stamp > 0 && stamp <= now ? stamp : 0;
}

function resolveZtoPickupSignTime(entry: ZtoVerdict | null | undefined) {
    if (!entry || entry.closed !== true || !entry.signedAtPending && Number.isFinite(entry.signedAt) && entry.signedAt > 0) return false;
    const clock = captureClockOperation();
    const now = getServerNow();
    if (!clock.current()) return false;
    const exact = ztoSignedTimeMillis(entry.signedAtPending, now);
    const retained = typeof entry.signedAt === 'number' && isFinite(entry.signedAt) && entry.signedAt > 0 ? entry.signedAt : 0;
    entry.signedAt = exact || retained || now;
    entry.signedAtExact = !!exact || !!retained && entry.signedAtExact === true;
    delete entry.signedAtPending;
    return true;
}

export function setZtoPickupVerdict(code: unknown, closed: boolean | null | undefined, signedAt?: string | number, deferSave?: boolean) {
    const key = pickupBarcodeKey(code);
    if (!key) return;
    if (closed !== true && closed !== false && closed !== null) return;
    loadZtoPickupStatusOnce();
    const prior = ztoPickupStatus.get(key);
    resolveZtoPickupSignTime(prior);
    const verdict: ZtoVerdict = { closed: closed, at: Date.now() };
    if (closed === true) {
        const clock = captureClockOperation();
        const now = getServerNow();
        const trusted = clock.current();
        const exact = trusted ? ztoSignedTimeMillis(signedAt, now) : 0;
        const retained = prior && prior.closed === true && typeof prior.signedAt === 'number' && isFinite(prior.signedAt) && prior.signedAt > 0 ? prior.signedAt : 0;
        verdict.signedAt = exact || retained || (trusted ? now : 0);
        verdict.signedAtExact = !!exact || !!retained && (prior as ZtoVerdict).signedAtExact === true;
        if (!trusted) {
            const pending = ztoSignedTimeMillis(signedAt, Infinity) ? signedAt : prior?.signedAtPending;
            if (ztoSignedTimeMillis(pending, Infinity)) verdict.signedAtPending = pending;
        }
    }
    ztoPickupStatus.delete(key);
    ztoPickupStatus.set(key, verdict);
    ztoPickupVerdictSeenAt.set(key, Date.now());
    while (ztoPickupStatus.size > ZTO_STATUS_MAX) {
        if (!evictOneZtoPickupVerdict(key)) break;
    }
    if (!deferSave) saveZtoPickupStatus();
}

export function rotateZtoSweepQueue<Entry>(list: Entry[] | null | undefined, cursor: number): Entry[] {
    if (!Array.isArray(list) || list.length <= 1) return list || [];
    const at = ((cursor % list.length) + list.length) % list.length;
    if (!at) return list;
    return list.slice(at).concat(list.slice(0, at));
}

export function ztoStatusFeatureConfig() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url || !lookupApiIsZto(cfg)) return null;
    return cfg;
}

export function ztoFastModeIsOn() {
    const cfg = getLookupApiConfig();
    return !!(cfg && cfg.fastMode);
}

export function ztoStatusTrashItemCounts(item: DeletedParcelRow | null | undefined) {
    if (!item || trashReasonOf(item) !== 'pickup') return false;
    const deletedAt = parseFloat(item.deletedAt);
    if (!isFinite(deletedAt) || deletedAt <= 0) return false;
    return (getServerNow() - deletedAt) <= ZTO_STATUS_TTL_MS;
}

export function collectClosedBarcodesForZtoStatus(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    const out: ZtoPlacedEntry[] = [];
    const seen = new Set<string>();
    const addFrom = (list: ZtoRows, trashSide: boolean) => {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (trashSide && (trashZtoTerminalDecision(item) || !ztoStatusTrashItemCounts(item))) continue;
            const codes = item && Array.isArray(item.barcodes) ? item.barcodes : null;
            if (!codes) continue;
            for (let j = 0; j < codes.length; j++) {
                const b = codes[j];
                if (!b || !b.isClosed) continue;
                const key = pickupBarcodeKey(b.code);
                if (!key || seen.has(key)) continue;
                seen.add(key);
                out.push({
                    candidate: ztoVerdictCandidate(item, b),
                    key: key,
                    code: String(b.code || ''),
                    phone: String((item && item.phone) || ''),
                    locker: String((b && b.locker) || (item && item.locker) || ''),
                    signed: barcodeZtoSigned(b),
                    since: barcodeSignBasis(b, item),
                    closedAt: Number.isFinite(b.closedAt) && b.closedAt > 0 ? b.closedAt : 0
                });
            }
        }
    };
    addFrom(dataToScan, false);
    addFrom(trashToScan, true);
    return out;
}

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

export function ztoAutoCloseEnabled() {
    return ztoFastModeIsOn() && safeStoreGet(appLocalStore, ZTO_AUTOCLOSE_KEY) !== '0';
}

export function refreshZtoAutoCloseUi() {
    const on = ztoAutoCloseEnabled();
    viewState.ztoAutoCloseText = on ? 'បើក' : 'បិទ';
    viewState.ztoAutoCloseOn = on;
    viewState.ztoAutoCloseVisible = ztoFastModeIsOn();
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

export function ztoOpenRecheckIsDue(entry: { at?: number } | null | undefined) {
    if (!entry) return true;
    return elapsedSince(entry.at) > ZTO_OPEN_RECHECK_MS;
}

export function collectOpenBarcodesForZtoStatus(dataToScan: ZtoRows = dataState.scanHistory) {
    const out: ZtoOpenEntry[] = [];
    const seen = new Set<string>();
    if (!Array.isArray(dataToScan)) return out;
    for (let i = 0; i < dataToScan.length; i++) {
        const item = dataToScan[i];
        if (!item || !item.id) continue;
        if (item.clearClaim || itemHasRestoreMarkers(item)) continue;
        const codes = Array.isArray(item.barcodes) ? item.barcodes : null;
        if (!codes) continue;
        for (let j = 0; j < codes.length; j++) {
            const b = codes[j];
            if (!b || b.isClosed) continue;
            const key = pickupBarcodeKey(b.code);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            out.push({ candidate: ztoVerdictCandidate(item, b), key: key, code: String(b.code || ''), itemId: String(item.id), open: true, since: barcodeSignBasis(b, item) });
        }
    }
    return out;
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

function ztoUserIsActive() {
    return !!ztoState.ztoUserActiveAt && elapsedSince(ztoState.ztoUserActiveAt) <= ZTO_USER_ACTIVE_WINDOW_MS;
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

export function ztoReturnedTrashCandidates(trashToScan: ZtoRows = dataState.deletedItems, palm = false): ZtoOpenEntry[] {
    const cfg = ztoStatusFeatureConfig();
    if (!cfg || lookupApiIsPalm(cfg) !== palm || !ztoAutoCloseEnabled() || !cleanupClockIsTrustworthy() || shopScopePending()) return [];
    const now = getServerNow();
    const floor = getZoneDateKey(now, -ZTO_SIGNED_SWEEP_MAX_DAYS);
    const out = [];
    const occurrences = new Map<string, number>();
    for (const item of Array.isArray(trashToScan) ? trashToScan : []) {
        for (const barcode of Array.isArray(item?.barcodes) ? item.barcodes : []) {
            const key = pickupBarcodeKey(barcode?.code);
            if (key) occurrences.set(key, (occurrences.get(key) || 0) + 1);
        }
    }
    for (const item of Array.isArray(trashToScan) ? trashToScan : []) {
        const terminalReturn = trashZtoTerminalDecision(item) === 'returned';
        if (!item?.id || !terminalReturn && item.trashReason !== 'returned' || item.clearClaim || item.restoreClaim || itemHasRestoreMarkers(item)
            || rowOperationActive(item) || !terminalReturn && trashRestoreBlockOf(item, true) || !Array.isArray(item.barcodes)) continue;
        const deletedAt = Number(item.deletedAt);
        if (!Number.isFinite(deletedAt) || deletedAt <= 0 || deletedAt > now || now - deletedAt > trashRetentionMs(item)) continue;
        for (const barcode of item.barcodes) {
            if (!barcode || !terminalReturn && barcode.isClosed || barcodeZtoSigned(barcode) || barcodeZtoReturned(barcode)
                || barcodeZtoMisplaced(barcode) || barcodeZtoSentOut(barcode)) continue;
            const key = pickupBarcodeKey(barcode.code);
            const since = barcodeReturnBasis(barcode, item.createdAt);
            if (!key || occurrences.get(key) !== 1 || !Number.isFinite(since) || since <= 0 || since > now || getZoneDateKey(since, 0) < floor) continue;
            out.push({ key, code: String(barcode.code), since, itemId: String(item.id), deletedAt });
        }
    }
    return out;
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
    if (!ztoLocalSweepGuards()) {
        if (!ztoShopSweepHolds(ripeAt)) return false;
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
    const resumed = !!ztoState.ztoAbandonCheckedAt && elapsedSince(ztoState.ztoAbandonCheckedAt) > ZTO_ABANDON_RESUME_GAP_MS;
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

function ztoSignedBarcodeStillOpen(entry: ZtoStatusEntry, dataToScan: ZtoRows) {
    const list = Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory;
    const item = list.find((i) => i && i.id === entry.itemId);
    const b = item && Array.isArray(item.barcodes) ? item.barcodes.find((x) => x && x.code === entry.code) : null;
    return !!b && !b.isClosed;
}

function ztoSignedEntryAbandonRipe(entry: ZtoStatusEntry, dataToScan: ZtoRows) {
    const list = Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory;
    const item = list.find((i) => i && i.id === entry.itemId);
    const b = item && Array.isArray(item.barcodes) ? item.barcodes.find((x) => x && x.code === entry.code) : null;
    if (!b) return false;
    const now = getServerNow();
    return barcodeAbandonIsRipe(b, (item as DeletedParcelRow).createdAt || parseTimestampFromId((item as DeletedParcelRow).id) || now, now);
}

export function ztoSignedCloseIsHeld(key: unknown, force?: boolean, candidate?: ScanImportCandidate) {
    if (force) return false;
    const verdict = getZtoPickupVerdict(key, candidate);
    return !!(verdict && verdict.closed === true && !ztoOpenRecheckIsDue(verdict));
}

function ztoSignMayPrecedeToday(entry: ZtoStatusEntry, dataToScan: ZtoRows) {
    const list = Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory;
    const item = list.find((i) => i && i.id === entry.itemId);
    const b = item && Array.isArray(item.barcodes) ? item.barcodes.find((x) => x && x.code === entry.code) : null;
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
    return { closed: 0, flipped: 0, more: false, keys: new Set(), signedCodes: null, signedRange: null, readRange: null };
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
    const range = ztoSignedSweepRange(ztoOldestOpenStamp(Array.isArray(dataToScan) ? dataToScan : dataState.scanHistory), !open.length);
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
    let tried = 0;
    let finished = true;
    for (let i = 0; i < open.length; i++) {
        if (!signedFor(entries[i])) continue;
        if (!owners.current(open[i].key)) { finished = false; continue; }
        if (ztoSignedCloseRetryIsHeld(entries[i].key)) {
            finished = false;
            out.keys.add(entries[i].key);
            continue;
        }
        if (ztoSignedCloseIsHeld(entries[i].key, force, entries[i].candidate) && !ztoSignedEntryAbandonRipe(entries[i], dataToScan)) continue;
        if (tried >= ZTO_STATUS_SWEEP_BATCH) {
            out.more = true;
            ztoState.ztoSignedSweepWaitMs = 1;
            finished = false;
            break;
        }
        if (navigator.onLine === false) { finished = false; break; }
        tried++;
        let signedAt = signedRawTimes.get(entries[i].key);
        if (!signedAt && ztoSignMayPrecedeToday(entries[i], dataToScan) && ztoSignedNetworkAllowed(force)) {
            const probe = await checkZtoStatusForBarcode(cfg, entries[i].code).catch(() => null);
            if (!session.current()) return ztoSignedSweepNothing();
            owners.refresh();
            if (!owners.current(open[i].key)) { finished = false; continue; }
            if (probe && probe.closed === true && probe.signedAt) signedAt = probe.signedAt;
        }
        const done = await autoCloseBarcodeFromZto(entries[i], dataToScan, owners.identity(open[i].key), signedAt);
        if (!session.current()) return ztoSignedSweepNothing();
        owners.refresh();
        if (!owners.current(open[i].key)) { finished = false; continue; }
        if (done === undefined) { finished = false; break; }
        if (done === false && ztoSignedBarcodeStillOpen(entries[i], dataToScan)) {
            ztoSignedCloseFailedAt.set(entries[i].key, Date.now());
            out.keys.add(entries[i].key);
            finished = false;
            continue;
        }
        setZtoPickupVerdict(entries[i].code, true, signedAt);
        out.keys.add(entries[i].key);
        if (done) out.closed++;
    }
    for (let i = 0; i < stale.length; i++) {
        if (out.keys.has(stale[i].key)) continue;
        if (!signedFor(stale[i])) continue;
        if (!owners.current(stale[i].key)) { finished = false; continue; }
        const at = signedTimes.get(stale[i].key);
        if (!at && (stale[i].terminalDecision || getZtoPickupVerdict(stale[i].code, stale[i].candidate)?.closed !== false)) continue;
        setZtoPickupVerdict(stale[i].code, true, signedRawTimes.get(stale[i].key), true);
        out.keys.add(stale[i].key);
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
    if (complete) {
        ztoState.ztoSignedCompleteAt = Date.now();
        ztoState.ztoSignedCompleteServerAt = readServerAt;
        ztoState.ztoAbandonHoldSince = 0;
    }
    markZtoShopSweep(complete ? readServerAt : 0);
    return out;
}

export function ztoStatusPendingList(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems): ZtoPlacedEntry[] {
    loadZtoPickupStatusOnce();
    let hasOpenVerdict = false;
    ztoPickupStatus.forEach((entry) => { if (entry && entry.closed === false) hasOpenVerdict = true; });
    if (!hasOpenVerdict) return [];
    const out: ZtoPlacedEntry[] = [];
    collectClosedBarcodesForZtoStatus(dataToScan, trashToScan).forEach((entry) => {
        const verdict = getZtoPickupVerdict(entry.code, entry.candidate);
        if (verdict && verdict.closed === false && !entry.signed) out.push(entry);
    });
    return out;
}

export function ztoStatusPendingCodes(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    return ztoStatusPendingList(dataToScan, trashToScan).map((entry) => entry.code);
}

export function ztoStatusUnmeasuredCount(dataToScan: ZtoRows = dataState.scanHistory, trashToScan: ZtoRows = dataState.deletedItems) {
    let n = 0;
    collectClosedBarcodesForZtoStatus(dataToScan, trashToScan).forEach((entry) => {
        if (!getZtoPickupVerdict(entry.code, entry.candidate) && !ztoPickupVerdictSeenAt.has(entry.key)) n++;
    });
    return n;
}

export function renderZtoSyncBanner(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    const pending = ztoStatusPendingCodes(dataToScan, trashToScan);
    const codes = pending.length && ztoStatusFeatureConfig() ? pending : [];
    const waiting = codes.length ? ztoStatusUnmeasuredCount(dataToScan, trashToScan) : 0;
    const stale = anyDbListenerViewIsStale(ZTO_SYNC_VIEW_KEYS);
    const signature = codes.length + '|' + waiting + '|' + (stale ? '1' : '0') + '|'
        + codes.slice(0, ZTO_STATUS_BANNER_CODES).join(',');
    if (signature === ztoState.ztoStatusBannerSig) return;
    ztoState.ztoStatusBannerSig = signature;
    if (!codes.length) {
        ztoState.ztoBannerView = null;
        ztoState.touch();
        return;
    }
    const more = codes.length > ZTO_STATUS_BANNER_CODES
        ? ' · និង ' + (codes.length - ZTO_STATUS_BANNER_CODES) + ' ទៀត' : '';
    const waitingNote = waiting ? ' · កំពុងពិនិត្យបន្ត ' + waiting + ' ទៀត' : '';
    const staleNote = stale ? ' · ' + VIEW_NOT_MEASURABLE_TEXT : '';
    ztoState.ztoBannerView = {
        headline: codes.length + ' កញ្ចប់បិទក្នុង ZoeW តែ ZTO មិនទាន់បិទ',
        detail: codes.slice(0, ZTO_STATUS_BANNER_CODES).join(' · ') + more + waitingNote
            + staleNote + ' — ចុចដើម្បីពិនិត្យម្តងទៀត'
    };
    ztoState.touch();
}

export const CODE128_PATTERNS = [
    '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
    '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
    '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
    '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
    '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
    '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
    '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
    '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
    '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
    '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
    '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
    '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
    '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
    '211214', '211232', '2331112'
];

export const CODE128_START_B = 104;

export const CODE128_START_C = 105;

export const CODE128_STOP = 106;

export const CODE128_QUIET = 10;

export const CODE128_HEIGHT = 60;

export function code128Values(text: unknown) {
    const raw = String(text == null ? '' : text);
    if (!raw) return null;
    if (/^[0-9]+$/.test(raw) && raw.length % 2 === 0) {
        const digits = [CODE128_START_C];
        for (let i = 0; i < raw.length; i += 2) digits.push(parseInt(raw.substr(i, 2), 10));
        return digits;
    }
    const chars = [CODE128_START_B];
    for (let i = 0; i < raw.length; i++) {
        const c = raw.charCodeAt(i);
        if (c < 32 || c > 126) return null;
        chars.push(c - 32);
    }
    return chars;
}

export function code128Bars(text: unknown) {
    const values = code128Values(text);
    if (!values) return null;
    let sum = values[0];
    for (let i = 1; i < values.length; i++) sum += values[i] * i;
    const seq = values.concat([sum % 103, CODE128_STOP]);
    let widths = '';
    for (let i = 0; i < seq.length; i++) widths += CODE128_PATTERNS[seq[i]];
    const bars = [];
    let x = CODE128_QUIET;
    let isBar = true;
    for (let i = 0; i < widths.length; i++) {
        const w = parseInt(widths.charAt(i), 10);
        if (isBar) bars.push([x, w]);
        x += w;
        isBar = !isBar;
    }
    return { bars: bars, width: x + CODE128_QUIET };
}

export function ztoSyncModalIsOpen() {
    return modalIsOpen('ztoSyncModal');
}

export function renderZtoSyncModalList(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    const entries = ztoStatusFeatureConfig()
        ? ztoStatusPendingList(dataToScan, trashToScan) : [];
    const waiting = ztoStatusUnmeasuredCount(dataToScan, trashToScan);
    const stale = anyDbListenerViewIsStale(ZTO_SYNC_VIEW_KEYS);
    const signature = waiting + '|' + (stale ? '1' : '0') + '|'
        + entries.map((entry) => entry.code + '~' + entry.phone + '~' + entry.locker).join(',');
    if (signature === ztoState.ztoStatusModalSig) return;
    ztoState.ztoStatusModalSig = signature;
    {
        const waitingNote = waiting ? ' កំពុងពិនិត្យបន្ត ' + waiting + ' ទៀត។' : '';
        viewState.ztoSyncModalNote = entries.length
            ? 'ស្កេនលេខខាងក្រោមចូល ZTO ដើម្បីបិទ។' + waitingNote
                + (stale ? ' ' + VIEW_NOT_MEASURABLE_NOTICE : '')
            : emptyViewMessage(ZTO_SYNC_VIEW_KEYS, 'កញ្ចប់ដែលពិនិត្យរួច ត្រូវគ្នានឹង ZTO ទាំងអស់។') + waitingNote;
    }
    ztoState.ztoSyncListView = entries.length
        ? { empty: null, entries: entries }
        : { empty: emptyViewMessage(ZTO_SYNC_VIEW_KEYS, '✅ គ្មានកញ្ចប់ណាដែល ZTO មិនទាន់បិទទេ'), entries: [] };
    ztoState.touch();
}

export function renderZtoSyncViews(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    renderZtoSyncBanner(dataToScan, trashToScan);
    if (ztoSyncModalIsOpen()) renderZtoSyncModalList(dataToScan, trashToScan);
}

export function openZtoSyncModal(dataToScan = dataState.scanHistory, trashToScan = dataState.deletedItems) {
    if (!ztoStatusFeatureConfig()) return;
    ztoState.ztoStatusModalSig = '';
    renderZtoSyncModalList(dataToScan, trashToScan);
    openModalHelper('ztoSyncModal');
}

export function closeZtoSyncModal() {
    closeModal('ztoSyncModal');
}

export function ztoStatusSecretIsLocked(cfg: MaybeLookupConfig) {
    return !!(cfg && lookupApiSendsHeader(cfg) && cfg.headerValueEnc && !securityState.lookupSecretKey);
}

export function ztoStatusNetworkAllowed(userAsked?: boolean) {
    if (navigator.onLine === false) return false;
    if (!userAsked && linkIsFrugal()) return false;
    if (!userAsked && uiState.isModalOpen) return false;
    return autoLookupInFlight.size === 0;
}

export function ztoAbandonHoldIsActive() {
    return !!ztoState.ztoAbandonHoldSince && elapsedSince(ztoState.ztoAbandonHoldSince) <= ZTO_ABANDON_HOLD_MAX_MS;
}

export function ztoSignedNetworkAllowed(userAsked?: boolean) {
    if (navigator.onLine === false) return false;
    if (!userAsked && linkIsFrugal() && !ztoAbandonHoldIsActive()) return false;
    return autoLookupInFlight.size === 0;
}

export function ztoStatusSweepGapMs() {
    const idx = Math.min(ztoState.ztoStatusFailStreak, ZTO_STATUS_FAIL_BACKOFF_MS.length - 1);
    const step = ZTO_STATUS_FAIL_BACKOFF_MS[idx];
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
    return answer;
}

function pruneZtoPickupVerdictSeen(closedAll: ZtoStatusEntry[], openAll: ZtoStatusEntry[]) {
    if (!ztoPickupVerdictSeenAt.size && !ztoSignedTimeProbeAt.size && !ztoStatusAskedAt.size) return;
    const keep = new Set();
    for (let i = 0; i < closedAll.length; i++) keep.add(closedAll[i].key);
    for (let i = 0; i < openAll.length; i++) keep.add(openAll[i].key);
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

function captureZtoSignedAnswerOwners(entries: ZtoStatusEntry[], history: ZtoRows, trash: ZtoRows) {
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
    const measured = new Map(entries.map((entry) => [entry.key, ztoPickupStatus.get(entry.key)]));
    let latest = captured;
    return {
        refresh: () => { latest = identities(); },
        current: (key: string) => {
            const owner = captured.get(key), live = latest.get(key);
            const terminalOwner = terminalKeys.has(key) && owner?.signatures.length === 1;
            return !!owner && owner.open.length <= 1 && (terminalOwner || owner.open.every((entry) => entry.side === 0)) && live?.signature === owner.signature
                && live.open.length <= owner.open.length
                && live.open.every((entry) => entry.signature === owner.open[0]?.signature)
                && ztoPickupStatus.get(key) === measured.get(key);
        },
        identity: (key: string) => captured.get(key)?.open[0]?.signIdentity
    };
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
                if (signedKeys.has(entry.key) || reads.has(entry.key) || !answerOwners.get(entry.key)?.()) continue;
                const read = Promise.resolve().then(() => {
                    if (!session.current() || !ztoStatusNetworkAllowed(force) || !answerOwners.get(entry.key)?.()) return null;
                    return checkZtoStatusForBarcode(cfg, entry.code);
                }).catch(() => null);
                reads.set(entry.key, read);
            }
        };
        try {
            for (let i = 0; i < work.length; i++) {
                if (signedKeys.has(work[i].key)) {
                    if (i >= barCount) queuePassed++;
                    continue;
                }
                if (!session.current() || !ztoStatusNetworkAllowed(force)) break;
                fill(i + ZTO_STATUS_READ_CONCURRENCY);
                if (work[i].returnedTrash) {
                    attempted++;
                    if (i >= barCount) queuePassed++;
                    ztoReturnedTrashAskedAt.set(work[i].key, Date.now());
                    const back = await reads.get(work[i].key);
                    if (!session.current() || !ztoStatusNetworkAllowed(force)) break;
                    if (!back || !answerOwners.get(work[i].key)?.()) continue;
                    recorded++;
                    if (back.returnedAt && back.closed !== true) removeReturnedZtoBarcodes([{ barcode: work[i].code, at: back.returnedAt,
                        misplaced: back.misplaced === true, sentOut: back.sentOut === true }], []);
                    continue;
                }
                const prior = getZtoPickupVerdict(work[i].code, work[i].candidate);
                const probing = !work[i].open && prior?.closed === true;
                const holdFalse = !work[i].open && !work[i].signed && prior?.closed === false;
                attempted++;
                if (i >= barCount) queuePassed++;
                ztoStatusAskedAt.set(work[i].key, Date.now());
                const answer = await reads.get(work[i].key);
                if (!session.current() || !ztoStatusNetworkAllowed(force)) break;
                if (!answer || !answerOwners.get(work[i].key)?.()) continue;
                recorded++;
                if (lookupApiIsPalm(cfg) && (answer.closed === true || probing)) ztoSignedTimeProbeAt.set(work[i].key, Date.now());
                if (probing && answer.closed !== true) continue;
                if (holdFalse && typeof answer.closed !== 'boolean') {
                    setZtoPickupVerdict(work[i].code, false);
                    continue;
                }
                setZtoPickupVerdict(work[i].code, answer.closed, answer.signedAt);
                if (answer.returnedAt && answer.closed !== true) removeReturnedZtoBarcodes([{ barcode: work[i].code, at: answer.returnedAt, misplaced: answer.misplaced === true,
                    sentOut: answer.sentOut === true }], work[i].open ? dataToScan : []);
                if (typeof answer.closed === 'boolean') {
                    measured++;
                    if (work[i].open && answer.closed === true) {
                        if (await autoCloseBarcodeFromZto(work[i], dataToScan, undefined, answer.signedAt)) autoClosed++;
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
    if (!ztoBarWalkFrom || elapsedSince(ztoBarWalkFrom) >= ZTO_OPEN_RECHECK_MS) ztoBarWalkFrom = Date.now();
    const measured = await runZtoStatusSweep(true);
    if (!session.current()) return;
    if (!measured) {
        showToast('⚠️ ពិនិត្យស្ថានភាពនៅ ZTO មិនបាន — សូមសាកម្ដងទៀត');
        return;
    }
    const pendingLeft = ztoStatusPendingList();
    const left = pendingLeft.length;
    const unchecked = pendingLeft.filter((entry) => !((getZtoPickupVerdict(entry.code, entry.candidate)?.at as number) >= ztoBarWalkFrom)).length;
    if (!unchecked) ztoBarWalkFrom = 0;
    if (ztoSyncModalIsOpen()) renderZtoSyncModalList();
    const leftIsPartial = anyDbListenerViewIsStale(ZTO_SYNC_VIEW_KEYS);
    showToast(left
        ? '🔄 នៅសល់ ' + left + ' កញ្ចប់ដែល ZTO មិនទាន់បិទ'
            + (unchecked ? ' · ' + unchecked + ' មិនទាន់ពិនិត្យ — សូមចុចម្តងទៀត' : '')
            + (leftIsPartial ? ' · ' + VIEW_NOT_MEASURABLE_TEXT : '')
        : emptyViewMessage(ZTO_SYNC_VIEW_KEYS, '✅ កញ្ចប់ដែលពិនិត្យរួច ត្រូវគ្នានឹង ZTO ទាំងអស់'));
}
