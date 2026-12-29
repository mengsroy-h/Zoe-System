import { sessionVerificationRequired } from '../core/session-verification';
import { captureConnectionOperation } from '../services/connection-flow';
import { trashConsumptionSame, trashConsumptionValid, trashGenerationOf, trashSourceUnconsumed } from './trash-generation';
import { allocateTrashGeneration, captureTrashGenerationOwner, readTrashConsumption, trashGenerationOwnerCurrent } from '../services/trash-generation';
import { purgeTrashWithRegistry } from '../services/registry-purge';
import { rowOperationActive } from '../services/row-operation-lock';
import type { TrashConsumption } from './trash-generation';
import type { TrashGenerationOwner } from '../services/trash-generation';
import type { BackendDatabase, BackendReference, BackendSdk, BackendSnapshot, BackendTransactionResult } from '../services/backend-types';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from './parcel';
import type { CollectedMark, LedgerBucketView, LedgerDeductionRecord, PickupContext } from './statistics';
import { dataState, firebaseState, ztoState } from '../core/state';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds, getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { CLEANUP_JOURNAL_KEY } from '../core/storage-keys';
import { DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { settleRemovedRow, settleRowCloseState, stripTrashClaim, barcodeAbandonIsRipe, barcodeCloseIsRipe, barcodeReturnCounts, barcodeSignBasis, itemAbandonRipeAt, barcodeEntriesOf, cloneRestoreItem, ensureBarcodeArrayForItem, itemHasRestoreMarkers, normalizeBarcodesOf, parseTimestampFromId, restorePendingCode, stampTrashPolicy, stripHistoryOnlyMarkers, recalcItemMoneyFromBarcodes } from './barcode';
import { collectedDayOfStamp, collectedMarkValueOf, collectedMarksFor, collectedRetentionCutoffKey, collectedSettleHeld, markCollectedRevenue, reconcileCollectedHistory, runAutomaticCollectedCleanup } from './collected';
import { commitLedgerEventStep, ledgerDedOf, ledgerEventToken, ledgerMonthTrimmed, ledgerOpRing, ledgerRecordTokens, ledgerTokenSeen } from './ledger';
import type { LedgerAmounts } from './ledger';
import { capturePickupContext, pickupContextIsCurrent, commitPickupMarks, getPickupPhoneKey, pickupBarcodeKey, pickupCopyMarks, resumePickupIntents } from './pickup';
import { flushPendingRegistryReleases } from './registry';
import { releaseStaleClearHistoryClaim } from '../features/clear-history';
import { activeRestoreClaims, isActiveRestoreClaim, readRestoreServerNode, releaseStaleRestoreClaimForPurge, restoreAwaitsCancellation, resumeBlockedRestoreCancellations } from '../features/restore';
import { ABANDON_AGE_MS, RETURNED_TRASH_RETENTION_MS, TRASH_RETENTION_MS, TRASH_WRITE_SLOW_NOTICE_MS, TWO_HOURS_MS } from './time-limits';
import { barcodeHoldMs, originProbeAvailable, originProbeHolds } from '../features/origin-probe';
import { ZTO_STATUS_TTL_MS, loadZtoPickupStatusOnce, ztoAbandonCleanupIsHeld, ztoAutoCloseEnabled, getZtoPickupVerdict, ztoVerdictCandidate } from '../features/zto-status';
import { dbListenerViewIsStale } from '../services/db-listeners';
import { runEvidenceRetentionSweep } from '../services/evidence-retention';
import { saveSingleDeletedItemToFirebase } from '../services/history-write';
import { DB_OP_TIMEOUT_MS, LOCK_STALL_RELEASE_MS, armLateCommit, dbOp, dbOpStalled, notifyIfSlow, retryAsync, settleLockWithin, withTimeout } from '../services/network';
import { transactionOutcomeUnknown } from '../services/tx-outcome';
import { beginTrashClaim, claimTrashBarcodes, pendingTrashClaims, releaseLeftoverTrashClaims, trashClaimHeldByOther, trashClaimOwned } from './trash-claim';
import { showToast } from '../ui/toast';
import { liveShopScope, shopScope, shopScopePending } from '../core/shop-scope';
import { getManualZtoTrashMode, getShopZtoTrashMode } from '../features/lookup-config';
import { trashReasonOf } from './trash-reason';
import { pickupCleanupBatch, runServerPickupCleanup, serverPickupCleanupReady } from './pickup-cleanup-batch';
import { sweepScanRowClaims } from '../services/scan-row-claim';

type CleanupRow = DeletedParcelRow | null | undefined;
type CleanupTrash = DeletedParcelRow & { id: string };
type ClaimedParcel = DeletedParcelRow & { barcodes: ParcelBarcode[] };
type ClaimedTrash = ClaimedParcel & { id: string };
type CleanupBarcode = ParcelBarcode | null | undefined;
type CleanupFields = Record<string, unknown>;
type CleanupHoldOf = (barcode: CleanupBarcode) => number;
type CleanupCurrent = () => boolean;
type CleanupOwner = TrashGenerationOwner | null | undefined;
type CleanupFailure = { code?: unknown; message?: unknown; txOutcome?: unknown; trashNotSent?: unknown; putBack?: Promise<BackendTransactionResult<ParcelRow>> } | null | undefined;
type CleanupLedgerPrior = { d: string[]; m: string[] };
type CleanupLedgerMonths = Partial<Record<string, LedgerBucketView>>;
type CleanupLedgerNode = LedgerBucketView | CleanupLedgerMonths;
type CleanupLedgerUpdater = { (latest: CleanupLedgerNode | null): CleanupLedgerNode | undefined; txOutcomeWitness?: (server: CleanupLedgerNode | null) => 'applied' | 'not-applied' | null };
type CleanupKept = { id: string | undefined; trash: boolean; closed: boolean };
type CleanupCollected = { closed: ParcelBarcode[]; kept: Map<string | undefined, CleanupKept> };
type CleanupPickupContext = PickupContext & { resetCancelled?: boolean };
type CleanupUpdater = { (current: ParcelRow | null): ParcelRow | null | undefined; txOutcomeWitness?: (server: ParcelRow | null) => 'applied' | 'not-applied' };
type CleanupRestoreProof = { receipt: TrashConsumption; history: Record<string, ParcelRow> };
type CleanupOptions = { hold?: readonly unknown[]; codes?: readonly unknown[]; returnedAt?: unknown } | null;
type CleanupJournalOwner = {
    release: (() => void) | null;
    settled: Promise<void>;
    db: typeof firebaseState.db;
    generation: number;
    operations: Set<object>;
    hold?: CleanupCurrent;
};
type PurgeOwner = { db: typeof firebaseState.db; sdk: typeof firebaseState.fb; generation?: number; uid: string | undefined; scope: string };
type PurgeCandidate = { id: string; source: CleanupTrash; staleClaim?: boolean };

export interface CleanupOperation {
    clock: ReturnType<typeof captureClockOperation>;
    journal: Map<string, CleanupJournalOwner>;
    scope: string;
    journalId: string;
    deletedAt: number;
    trashGeneration: number | null;
    trashTargetId: string | null;
}

type CleanupSlotPlan = Pick<CleanupOperation, 'deletedAt' | 'trashGeneration' | 'trashTargetId'> & { clock?: CleanupOperation['clock'] };

export interface CleanupRevenue {
    scanDate: string;
    cod?: number;
    dod?: number;
    count?: number;
}

export interface CleanupJournalRecord {
    id: string;
    reason?: string;
    trashItem: CleanupTrash;
    scope?: string;
    actorUid?: string;
    journalId?: string;
    journalAt?: number;
    stage?: string;
    revenue?: CleanupRevenue | null;
    ledger?: string;
    prior?: CleanupLedgerPrior;
    uprior?: CleanupLedgerPrior;
    tries?: number;
    collectedTries?: number;
    outcome?: string;
    unverifiedReported?: boolean;
    switchReported?: boolean;
    pickupDate?: string;
    pickupResetEpoch?: number;
    pickupUid?: string;
    pickupHold?: string;
    pickupOutcome?: string;
    pickupObservedResetEpoch?: number;
    pickupCompletedAt?: number;
}

export type CleanupJournalEntry = CleanupJournalRecord & { scope: string; actorUid: string };

export const cleanupInFlight = new Set<string>();

export const cleanupOperationOwners = new Map<string, CleanupOperation>();

export function beginCleanupOperation(id: string | null | undefined): CleanupOperation | null {
    if (typeof id !== 'string' || !id) return null;
    const owner = { clock: captureClockOperation(), journal: new Map(), scope: cleanupJournalScope(), journalId: ledgerEventToken(id, getServerNow() + '|' + Math.random(), 'j'), deletedAt: 0, trashGeneration: null, trashTargetId: null };
    cleanupOperationOwners.set(id, owner);
    cleanupInFlight.add(id);
    return owner;
}

export function releaseCleanupOperation(id: string | null | undefined, owner: CleanupOperation | null | undefined, keepJournal = false) {
    if (!owner || !(owner.journal instanceof Map)) return;
    if (id && cleanupOperationOwners.get(id) === owner) {
        cleanupOperationOwners.delete(id);
        cleanupInFlight.delete(id);
    }
    if (!keepJournal) owner.journal.forEach((journalOwner, trashId) => releaseCleanupJournalLive(trashId, journalOwner, owner));
}

export const staleRestoreMarkerSweeps = new Set<string | undefined>();

export function trashRetentionMs(item: Pick<DeletedParcelRow, 'trashReason'> | null | undefined) {
    return item && item.trashReason === 'returned' ? RETURNED_TRASH_RETENTION_MS : TRASH_RETENTION_MS;
}

export function clearStaleRestoreMarkers(item: ParcelRow | null | undefined) {
    const markerDb = firebaseState.db, markerApi = firebaseState.fb, markerGeneration = firebaseState.authGeneration;
    const markerCurrent = () => firebaseState.db === markerDb && firebaseState.authGeneration === markerGeneration;
    if (!markerDb || !markerApi || !item || !item.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) return;
    if (rowOperationActive(item)) return;
    if (staleRestoreMarkerSweeps.has(item.id)) return;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return;
    const sourceId = item.restoreClaimId;
    const sourceToken = item.restoreClaimToken;
    if (typeof sourceId === 'string' && activeRestoreClaims.has(sourceId)) return;
    const source = (typeof sourceId === 'string')
        ? dataState.deletedItems.find((entry) => entry && entry.id === sourceId)
        : null;
    if (source && source.restoreClaim) return;
    staleRestoreMarkerSweeps.add(item.id);
    const release = () => { staleRestoreMarkerSweeps.delete(item.id); };
    const sourceRead = Promise.resolve().then(() => markerCurrent() && typeof sourceId === 'string' && /^[a-zA-Z0-9_-]+$/.test(sourceId)
        ? dbOp(markerApi.get(markerApi.ref(markerDb, `zoew_recently_deleted_cod_dod/${sourceId}`)))
        : null);
    sourceRead.then((snapshot) => {
        if (!markerCurrent()) return;
        const currentSource = snapshot && snapshot.val();
        if (currentSource && currentSource.restoreClaim) return;
        return dbOp(markerApi.runTransaction(markerApi.ref<ParcelRow>(markerDb, `zoew_scan_history_cod_dod/${item.id}`), (currentItem) => {
            if (!markerCurrent() || rowOperationActive(currentItem)) return;
            if (!currentItem) return currentItem;
            if (!itemHasRestoreMarkers(currentItem)) return;
            if (currentItem.restoreClaimId !== sourceId || currentItem.restoreClaimToken !== sourceToken) return;
            delete currentItem.restoreClaimId;
            delete currentItem.restoreClaimToken;
            delete currentItem.restoreAddedCodes;
            return currentItem;
        }));
    }).then(release, (error) => {
        release();
        if (dbOpStalled(error)) return;
        console.error('Failed to clear stale restore markers for', item.id, error);
        if (window.ZoeErrors) window.ZoeErrors.capture(error, { zone: 'data', context: 'clearStaleRestoreMarkers', itemId: item.id });
    });
}

export const CLEANUP_SWEEP_BATCH = 8;

export const CLEANUP_SWEEP_YIELD_MS = 50;

export function runAutomaticCleanupRules(sweepLimit?: number) {
    if (!cleanupClockIsTrustworthy() || shopScopePending()) return;
    const mode = getShopZtoTrashMode();
    if (!mode) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const currentTime = bounds.lowerMs;
    const effectiveLimit = sweepLimit && typeof firebaseState.fb === 'object' && !!firebaseState.fb && firebaseState.fb.__supabase === true
        ? Math.min(sweepLimit, 2)
        : sweepLimit;
    const visited = effectiveLimit ? dataState.cleanupSweepVisited : null;
    let started = 0;
    const batchSdk = firebaseState.fb;
    const pickupBatch: ParcelRow[] = [];
    const batchPickups = !!batchSdk && batchSdk.__supabase === true && typeof batchSdk.cleanupPickupBatch === 'function';
    const batchReady = batchPickups && !pickupCleanupBatch.inFlight && serverPickupCleanupReady();
    const dispatchPickups = () => (pickupBatch.length ? runServerPickupCleanup(pickupBatch)
        : batchPickups && pickupCleanupBatch.inFlight ? pickupCleanupBatch.running : undefined);
    const probeReady = originProbeAvailable();

    for (const item of dataState.scanHistory) {
        if (rowOperationActive(item)) continue;
        if (!item.id || !Array.isArray(item.barcodes)) continue;
        if (visited) {
            if (visited.has(item.id)) continue;
            if (effectiveLimit && started >= effectiveLimit) {
                scheduleCleanupSweepContinuation();
                return dispatchPickups();
            }
            visited.add(item.id);
        }
        if (item.clearClaim) {
            releaseStaleClearHistoryClaim(item);
            continue;
        }
        if (itemHasRestoreMarkers(item)) {
            clearStaleRestoreMarkers(item);
            continue;
        }
        if (cleanupInFlight.has(item.id)) continue;
        const inFlight = cleanupInFlight.size;
        let itemTimestamp = item.createdAt || parseTimestampFromId(item.id) || currentTime;

        const originHold = originProbeHolds(item, itemTimestamp, currentTime, probeReady);
        const aged = !item.isClosed && currentTime - itemTimestamp > ABANDON_AGE_MS;
        const holdOf = aged ? memoBarcodeHold(item) : null;
        const signedHold = aged ? abandonZtoSignedHolds(item, itemTimestamp, currentTime, holdOf) : null;
        const held = signedHold && originHold.size ? new Set([...signedHold, ...originHold]) : signedHold || originHold;
        if (holdOf && signedHold && item.barcodes.some(b => barcodeAbandonIsRipe(b, itemTimestamp, currentTime, holdOf(b)) && !signedHold.has(b.code)) && !ztoAbandonCleanupIsHeld(itemAbandonRipeAt(item, itemTimestamp, currentTime, holdOf)) && item.barcodes.some(b => barcodeAbandonIsRipe(b, itemTimestamp, currentTime, holdOf(b)) && !held.has(b.code))) {
            claimAndCleanupItem(item.id, 'abandon', held.size ? { hold: Array.from(held) } : undefined);
        } else if (item.barcodes.some(b => b && b.isClosed && barcodeCloseIsRipe(b, currentTime, mode))) {
            if (!batchPickups) claimAndCleanupItem(item.id, 'close');
            else if (batchReady) pickupBatch.push(item);
            else if (!pickupCleanupBatch.inFlight) claimAndCleanupItem(item.id, 'close');
        }
        if (cleanupInFlight.size > inFlight) started++;
    }
    if (visited) visited.clear();
    return dispatchPickups();
}

function memoBarcodeHold(item: ParcelRow): CleanupHoldOf {
    const seen = new Map<ParcelBarcode, number>();
    return (b) => {
        if (!b || b.isClosed) return ABANDON_AGE_MS;
        let holdMs = seen.get(b);
        if (holdMs === undefined) {
            holdMs = barcodeHoldMs(item, b);
            seen.set(b, holdMs);
        }
        return holdMs;
    };
}

export function abandonZtoSignedHolds(item: ParcelRow | null | undefined, itemTimestamp: number, currentTime: number, holdOf?: CleanupHoldOf | null) {
    const held = new Set<string | undefined>();
    if (!item || item.isClosed || !Array.isArray(item.barcodes)) return held;
    const holdFor = holdOf || memoBarcodeHold(item);
    loadZtoPickupStatusOnce();
    item.barcodes.forEach((b) => {
        if (!b || !barcodeAbandonIsRipe(b, itemTimestamp, currentTime, holdFor(b))) return;
        const verdict = getZtoPickupVerdict(b.code, ztoVerdictCandidate(item, b));
        if (verdict && verdict.closed === true && elapsedSince(verdict.at) <= ZTO_STATUS_TTL_MS
            && (Number(verdict.signedAt) || 0) >= barcodeSignBasis(b, item)) held.add(b.code);
    });
    return held.size && ztoAutoCloseEnabled() ? held : new Set();
}

export function scheduleCleanupSweepContinuation() {
    if (dataState.cleanupSweepTimer) return;
    dataState.cleanupSweepTimer = setTimeout(() => {
        dataState.cleanupSweepTimer = null;
        if (!firebaseState.db || !firebaseState.isDatabaseInitialized || firebaseState.dbListenersFailed) {
            dataState.cleanupSweepVisited.clear();
            return;
        }
        if (typeof ztoState.ztoListSyncInFlight === 'boolean' && ztoState.ztoListSyncInFlight) return;
        runAutomaticCleanupRules(CLEANUP_SWEEP_BATCH);
    }, CLEANUP_SWEEP_YIELD_MS);
}

export const CLEANUP_JOURNAL_MAX = 200;

export const CLEANUP_STAGE_MOVED = 'moved';

export const CLEANUP_STAGE_LEDGER = 'ledger';

export const CLEANUP_STAGE_FLIP = 'flip';

export const CLEANUP_STAGE_SLOT = 'slot';

export const CLEANUP_STAGE_UNDO = 'undo';

export const CLEANUP_STAGE_COLLECTED = 'collected';

export const CLEANUP_LEDGER_KEYED = 'keyed';

export const CLEANUP_LEDGER_RETRY_MAX = 10;

export const CLEANUP_NO_PRIOR: CleanupLedgerPrior = { d: [], m: [] };

export function cleanupJournalStorageKeys() {
    const keys: string[] = [];
    if (!appLocalStore) throw new Error('cleanup_storage_unavailable');
    for (let index = 0; index < appLocalStore.length; index++) {
        const key = appLocalStore.key(index);
        if (key && key.startsWith(CLEANUP_JOURNAL_KEY)) keys.push(key);
    }
    return keys;
}

export function cleanupJournalEntryKey(entry: CleanupJournalRecord) {
    const scope = typeof entry.scope === 'string' ? entry.scope : cleanupJournalScope();
    const identity = entry.journalId
        ? [entry.actorUid || '', entry.id, 'operation', entry.journalId].join('|')
        : [entry.actorUid || '', entry.id, entry.reason, entry.trashItem.id, entry.trashItem.deletedAt || 0,
            cleanupPartialTrashId(entry.id, entry.reason, entry.trashItem), ...((trashGenerationOf(entry.trashItem) ?? 0) > 0 ? ['generation', trashGenerationOf(entry.trashItem)] : [])].join('|');
    return CLEANUP_JOURNAL_KEY + encodeURIComponent(scope) + ':' + ledgerEventToken(entry.id, identity, 'j');
}

export function readCleanupJournal(): CleanupJournalEntry[] {
    const entries: CleanupJournalEntry[] = [];
    try {
        for (const key of cleanupJournalStorageKeys()) {
            try {
                const entry = JSON.parse(safeStoreGet(appLocalStore, key) || 'null');
                if (entry && typeof entry === 'object' && typeof entry.id === 'string' && typeof entry.scope === 'string' && !!entry.scope
                    && typeof entry.actorUid === 'string' && !!entry.actorUid && entry.trashItem && typeof entry.trashItem.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(entry.trashItem.id)
                    && cleanupJournalEntryKey(entry) === key) entries.push(entry);
            } catch (error) {}
        }
    } catch (error) {}
    return entries;
}

export function writeCleanupJournal(entries: readonly CleanupJournalRecord[] | null | undefined) {
    let saved = true;
    const list = Array.isArray(entries) ? entries : [];
    for (const entry of list) {
        const record = { ...entry, scope: typeof entry.scope === 'string' ? entry.scope : cleanupJournalScope(),
            actorUid: typeof entry.actorUid === 'string' ? entry.actorUid : firebaseState.auth?.currentUser?.uid || '' };
        if (!record.scope || !record.actorUid) { saved = false; continue; }
        const key = cleanupJournalEntryKey(record);
        const raw = JSON.stringify(record);
        if (!safeStoreSet(appLocalStore, key, raw) || safeStoreGet(appLocalStore, key) !== raw) saved = false;
    }
    if (list.length) dataState.pickupPendingVersion++;
    return saved;
}

export function cleanupJournalScope() {
    return liveShopScope();
}

export function cleanupJournalScopeMismatch(entry: { scope?: string } | null | undefined) {
    if (!entry || typeof entry.scope !== 'string' || !entry.scope) return false;
    const scope = cleanupJournalScope();
    return !!scope && scope !== entry.scope;
}

export function noteCleanupJournalEntry(entry: CleanupJournalRecord | null | undefined) {
    if (!entry || typeof entry.id !== 'string' || !entry.trashItem || typeof entry.trashItem.id !== 'string') return;
    if (!writeCleanupJournal([Object.assign({}, entry, { scope: typeof entry.scope === 'string' ? entry.scope : cleanupJournalScope() })])) throw Object.assign(new Error('write_journal_unavailable'), { noRetry: true });
    return true;
}

export function cleanupJournalClaimMatches(entry: CleanupJournalEntry, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    if (entry.actorUid !== firebaseState.auth?.currentUser?.uid) return false;
    if (entry.scope !== (expectedScope === undefined ? cleanupJournalScope() : expectedScope)) return false;
    if (!expectedTrash) return true;
    const stored = entry.trashItem;
    return trashGenerationOf(stored) !== null && trashGenerationOf(stored) === trashGenerationOf(expectedTrash)
        && stored.deletedAt === expectedTrash.deletedAt
        && cleanupPartialTrashId(entry.id, entry.reason, stored) === cleanupPartialTrashId(entry.id, entry.reason, expectedTrash);
}

export function markCleanupJournalStage(trashId: string | undefined, stage: string, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const list = readCleanupJournal();
    const changed = list.filter(e => e.trashItem.id === trashId && cleanupJournalClaimMatches(e, expectedTrash, expectedScope) && e.stage !== stage);
    changed.forEach(entry => { entry.stage = stage; });
    if (changed.length) writeCleanupJournal(changed);
}

export function patchCleanupJournalEntry(trashId: string | undefined, fields: Partial<CleanupJournalRecord>, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const changed = readCleanupJournal().filter(entry => entry.trashItem.id === trashId && cleanupJournalClaimMatches(entry, expectedTrash, expectedScope));
    changed.forEach(entry => Object.assign(entry, fields));
    if (!changed.length) return false;
    const saved = writeCleanupJournal(changed);
    return saved;
}

export function noteCleanupLedgerTry(trashId: string | undefined, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const entry = readCleanupJournal().find((e) => e.trashItem.id === trashId && cleanupJournalClaimMatches(e, expectedTrash, expectedScope));
    const tries = Math.min(CLEANUP_LEDGER_RETRY_MAX, (entry && typeof entry.tries === 'number' && isFinite(entry.tries) ? entry.tries : 0) + 1);
    patchCleanupJournalEntry(trashId, { tries }, expectedTrash, expectedScope);
    return tries;
}

export function clearCleanupJournalEntry(trashId: string | undefined, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const matched = readCleanupJournal().filter(entry => entry.trashItem.id === trashId && cleanupJournalClaimMatches(entry, expectedTrash, expectedScope));
    for (const entry of matched) safeStoreRemove(appLocalStore, cleanupJournalEntryKey(entry));
    if (matched.length) dataState.pickupPendingVersion++;
}

export function cleanupTrashCodes(trashItem: CleanupRow) {
    const codes = new Set<string | undefined>();
    barcodeEntriesOf(trashItem && trashItem.barcodes).forEach(({ barcode }) => {
        if (barcode && barcode.code) codes.add(barcode.code);
    });
    return codes;
}

export function markCleanupTrashDeducted(trashItem: DeletedParcelRow): Promise<'claimed' | 'flipped' | 'gone'> {
    const codes = cleanupTrashCodes(trashItem);
    let claimed = false;
    const flipSdk = firebaseState.fb, flipDb = firebaseState.db;
    if (!flipSdk || !flipDb) throw new TypeError('CLEANUP_FLIP_BACKEND_MISSING');
    return flipSdk.runTransaction(flipSdk.ref<DeletedParcelRow>(flipDb, `zoew_recently_deleted_cod_dod/${trashItem.id}`), (current) => {
        claimed = false;
        if (current === null || current === undefined) return null;
        if (typeof current !== 'object' || !cleanupTrashLifecycleMatches(current, trashItem)) return;
        if (current.restoreClaim && isActiveRestoreClaim(current.restoreClaim)) {
            claimed = true;
            return;
        }
        normalizeBarcodesOf(current);
        if (Array.isArray(current.barcodes)) {
            current.barcodes = current.barcodes.map((b) => (b && codes.has(b.code) ? { ...b, isDeducted: true } : b));
        }
        stampTrashPolicy(current, current.trashMode || 'local');
        return current;
    }).then((result) => {
        if (claimed) return 'claimed';
        const value = result && result.committed && result.snapshot ? result.snapshot.val() : null;
        return value ? 'flipped' : 'gone';
    });
}

export function cleanupBarcodesBackInHistory(trashItem: DeletedParcelRow, history: readonly CleanupRow[] = dataState.scanHistory) {
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return null;
    const codes = cleanupTrashCodes(trashItem);
    if (!codes.size) return false;
    const since = (parseFloat(trashItem.deletedAt) || 0) - TWO_HOURS_MS;
    return history.some((item) => item && barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode
        && codes.has(barcode.code) && (parseFloat(barcode.restoredAt) || 0) >= since));
}

export function cleanupScanDateOf(trashItem: Pick<DeletedParcelRow, 'deletedAt' | 'scanDate'> | null | undefined): string {
    const at = trashItem && typeof trashItem.deletedAt === 'number' && isFinite(trashItem.deletedAt) ? trashItem.deletedAt : getServerNow();
    return (trashItem && trashItem.scanDate) || getFormattedDate(at);
}

export function cleanupEventAt(trashItem: Pick<DeletedParcelRow, 'deletedAt'> | null | undefined) {
    const at = trashItem ? trashItem.deletedAt : null;
    return typeof at === 'number' && isFinite(at) && at > 0 ? at : 0;
}

export function cleanupEventAmounts(rev: Partial<CleanupRevenue> | null | undefined) {
    return {
        cod: Math.round((parseFloat(rev && rev.cod) || 0) * 100) / 100,
        dod: Math.round((parseFloat(rev && rev.dod) || 0) * 100) / 100,
        count: parseFloat(rev && rev.count) || 0
    };
}

function cleanupLedgerUnanchored(record: LedgerBucketView | null | undefined): record is LedgerBucketView {
    return !!record && typeof record === 'object' && !ledgerRecordTokens(record).length;
}

async function anchorCleanupLedger(api: BackendSdk, anchorDb: BackendDatabase, daily: boolean, scanDate: string, current: CleanupCurrent) {
    const ymKey = String(scanDate).substring(0, 7);
    const anchor = 'op_a' + ledgerEventToken(scanDate, getServerNow() + '|' + Math.random(), daily ? 'd' : 'm').slice(4);
    const ref: BackendReference<CleanupLedgerNode> = api.ref(anchorDb, daily ? `zoew_daily_revenue_cod_dod/${scanDate}` : 'zoew_monthly_revenue_cod_dod');
    const update: CleanupLedgerUpdater = (latest) => {
        if (!current()) return undefined;
        if (daily) return cleanupLedgerUnanchored(latest) ? { ...latest, op: anchor, ops: ledgerOpRing(latest, anchor) } : undefined;
        const months = latest && typeof latest === 'object' ? latest as CleanupLedgerMonths : null;
        if (!months || ledgerMonthTrimmed(months, ymKey) || !cleanupLedgerUnanchored(months[ymKey])) return undefined;
        return { ...months, [ymKey]: { ...months[ymKey], op: anchor, ops: ledgerOpRing(months[ymKey], anchor) } };
    };
    update.txOutcomeWitness = (server) => {
        const record = daily ? server : server && typeof server === 'object' ? (server as CleanupLedgerMonths)[ymKey] : null;
        if (!record || typeof record !== 'object') return null;
        return ledgerTokenSeen(record, anchor) ? 'applied' : 'not-applied';
    };
    try {
        await dbOp(api.runTransaction(ref, update));
    } catch (e) {}
}

export async function cleanupLedgerPrior(scanDate: string): Promise<CleanupLedgerPrior> {
    const priorDb = firebaseState.db;
    const priorGeneration = firebaseState.authGeneration;
    const priorScope = shopScope();
    const api = firebaseState.fb;
    const current = () => firebaseState.db === priorDb && firebaseState.authGeneration === priorGeneration && shopScope() === priorScope;
    if (!api || !priorDb) throw new TypeError('CLEANUP_PRIOR_BACKEND_MISSING');
    const read = () => Promise.all([
        readRestoreServerNode(api, priorDb, `zoew_daily_revenue_cod_dod/${scanDate}`),
        readRestoreServerNode(api, priorDb, `zoew_monthly_revenue_cod_dod/${String(scanDate).substring(0, 7)}`)
    ]);
    let records = await read();
    if (!current()) throw new Error('CLEANUP_SESSION_CHANGED');
    const anchors = [0, 1].filter(index => cleanupLedgerUnanchored(records[index]));
    if (anchors.length) {
        await Promise.all(anchors.map(index => anchorCleanupLedger(api, priorDb, index === 0, scanDate, current)));
        if (!current()) throw new Error('CLEANUP_SESSION_CHANGED');
        records = await read();
        if (!current()) throw new Error('CLEANUP_SESSION_CHANGED');
    }
    return { d: ledgerRecordTokens(records[0]), m: ledgerRecordTokens(records[1]) };
}

export async function deductCleanupLedgerKeyed(trashItem: CleanupTrash, rev: CleanupRevenue | null | undefined, prior: CleanupLedgerPrior | null | undefined): Promise<string> {
    const ledgerDb = firebaseState.db;
    const ledgerGeneration = firebaseState.authGeneration;
    const at = cleanupEventAt(trashItem);
    if (!at || !rev || !/^[a-zA-Z0-9_-]{1,64}$/.test(trashItem.id)) return 'refused';
    const amounts = cleanupEventAmounts(rev);
    const monthly = await commitLedgerEventStep('monthly', rev.scanDate, trashItem.id, at, 'deduct', amounts, prior ? prior.m : null);
    if (firebaseState.db !== ledgerDb || firebaseState.authGeneration !== ledgerGeneration) return 'stale';
    if (monthly.state === 'restored') return 'deducted';
    if (monthly.state !== 'applied' && monthly.state !== 'already') return monthly.state;
    const daily = await commitLedgerEventStep('daily', rev.scanDate, trashItem.id, at, 'deduct', amounts, prior ? prior.d : null);
    if (daily.state === 'applied' || daily.state === 'already' || daily.state === 'restored') return 'deducted';
    return (daily.state as string) === 'refused' ? 'failed' : daily.state;
}

export async function deductCleanupRevenue(itemId: string, trashItem: CleanupTrash, rev: CleanupRevenue): Promise<string> {
    const priorDb = firebaseState.db;
    const priorGeneration = firebaseState.authGeneration;
    let prior;
    try {
        prior = await cleanupLedgerPrior(rev.scanDate);
        if (firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration) return 'stale';
        if (!patchCleanupJournalEntry(trashItem.id, { stage: CLEANUP_STAGE_LEDGER, ledger: CLEANUP_LEDGER_KEYED, prior }, trashItem)) return 'failed';
        const stored = readCleanupJournal().find(entry => entry.trashItem.id === trashItem.id && cleanupJournalClaimMatches(entry, trashItem));
        if (!stored || stored.stage !== CLEANUP_STAGE_LEDGER || stored.ledger !== CLEANUP_LEDGER_KEYED || JSON.stringify(stored.prior) !== JSON.stringify(prior)) return 'failed';
    } catch (priorError) {
        if (firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration) return 'stale';
        return cleanupReadFailureTransient(priorError as CleanupFailure) && readCleanupJournal().some(entry => entry.trashItem.id === trashItem.id && cleanupJournalClaimMatches(entry, trashItem)) ? 'unread' : 'failed';
    }
    return deductCleanupLedgerKeyed(trashItem, rev, null);
}

export async function undoCleanupLedgerKeyed(trashItem: CleanupTrash, rev: CleanupRevenue | null | undefined, prior: CleanupLedgerPrior, uprior: CleanupLedgerPrior | null | undefined): Promise<string> {
    const at = cleanupEventAt(trashItem);
    if (!at || !rev) return 'unknown';
    const daily = await commitLedgerEventStep('daily', rev.scanDate, trashItem.id, at, 'undo', null, prior.d);
    let amounts: LedgerAmounts | null = null;
    let evidence: string[] | null = null;
    if (daily.state === 'applied') {
        amounts = daily.entry;
    } else if (daily.state === 'already') {
        if (!daily.undo) return 'done';
        amounts = daily.entry || cleanupEventAmounts(rev);
    } else if (daily.state === 'absent') {
        amounts = cleanupEventAmounts(rev);
        evidence = prior.m;
    } else {
        return (daily.state as string) === 'refused' ? 'failed' : daily.state;
    }
    const monthly = await commitLedgerEventStep('monthly', rev.scanDate, trashItem.id, at, 'undo', amounts, uprior ? uprior.m : null, evidence);
    if (monthly.state === 'applied' || monthly.state === 'already' || monthly.state === 'absent') return 'done';
    return (monthly.state as string) === 'refused' ? 'failed' : monthly.state;
}

export async function undoCleanupRevenue(entry: CleanupJournalRecord): Promise<string> {
    const trashItem = entry.trashItem;
    const rev = entry.revenue;
    const rerun = entry.stage === CLEANUP_STAGE_UNDO;
    let uprior = entry.uprior || CLEANUP_NO_PRIOR;
    if (!rerun) {
        const priorDb = firebaseState.db;
        const priorGeneration = firebaseState.authGeneration;
        try {
            if (!rev) throw new TypeError('CLEANUP_REVENUE_MISSING');
            uprior = await cleanupLedgerPrior(rev.scanDate);
            if (firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration) return 'stale';
            if (!patchCleanupJournalEntry(trashItem.id, { stage: CLEANUP_STAGE_UNDO, uprior }, trashItem)) return 'failed';
            const stored = readCleanupJournal().find(candidate => candidate.trashItem.id === trashItem.id && cleanupJournalClaimMatches(candidate, trashItem));
            if (!stored || stored.stage !== CLEANUP_STAGE_UNDO || JSON.stringify(stored.uprior) !== JSON.stringify(uprior)) return 'failed';
        } catch (priorError) {
            return firebaseState.db !== priorDb || firebaseState.authGeneration !== priorGeneration ? 'stale' : 'failed';
        }
    }
    return undoCleanupLedgerKeyed(trashItem, rev, entry.prior || CLEANUP_NO_PRIOR, rerun ? uprior : null);
}

export function cleanupLedgerResult(trashId: string, state: string, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    if (state === 'done' || state === 'deducted') {
        clearCleanupJournalEntry(trashId, expectedTrash, expectedScope);
        return '';
    }
    if (state === 'stale') return '';
    if (state !== 'unknown' && state !== 'refused' && noteCleanupLedgerTry(trashId, expectedTrash, expectedScope) < CLEANUP_LEDGER_RETRY_MAX) return '';
    const entry = readCleanupJournal().find(candidate => candidate.trashItem.id === trashId && cleanupJournalClaimMatches(candidate, expectedTrash, expectedScope));
    if (entry && entry.unverifiedReported === true) return '';
    patchCleanupJournalEntry(trashId, { unverifiedReported: true }, expectedTrash, expectedScope);
    return 'unverified';
}

export async function settleCleanupDeduction(itemId: string, trashItem: CleanupTrash, rev: CleanupRevenue | null | undefined, decideGone: boolean, entry?: CleanupJournalRecord): Promise<boolean | string> {
    const settleDb = firebaseState.db;
    const settleGeneration = firebaseState.authGeneration;
    const settleIsCurrent = () => firebaseState.db === settleDb && firebaseState.authGeneration === settleGeneration;
    let verdict;
    try {
        verdict = await retryAsync(() => (settleIsCurrent() ? dbOp(markCleanupTrashDeducted(trashItem)) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true }))), 3, 1500, captureConnectionOperation());
    } catch (flipErr) {
        return false;
    }
    if (!settleIsCurrent()) return false;
    if (verdict === 'flipped') return true;
    if (verdict === 'claimed' || !decideGone) return false;
    if (dataState.deletedItems.some((t) => t && t.id === trashItem.id)) return false;
    const history = entry ? await cleanupHistoryForRecovery(entry.id, trashItem) : dataState.scanHistory;
    if (!history || !settleIsCurrent()) return false;
    const back = cleanupBarcodesBackInHistory(trashItem, history);
    if (back === null) return false;
    if (back && rev && entry) return undoCleanupRevenue(entry);
    return true;
}

export const CLEANUP_KEY_SWEEP_GRACE_MS = 10 * 60 * 1000;

export const CLEANUP_KEY_SWEEP_BATCH = 4;

export const cleanupKeySweepInFlight = new Set<string | undefined>();

export function runCleanupLedgerKeySweep() {
    if (!firebaseState.db || !firebaseState.fb || !cleanupClockIsTrustworthy()) return;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DELETED) || dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_REVENUE)) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const now = bounds.lowerMs;
    const days = dataState.dailyRevenueData && typeof dataState.dailyRevenueData === 'object' ? dataState.dailyRevenueData : {};
    let journaled: string[] = [];
    try { journaled = readCleanupJournal().map((e) => e.trashItem.id); } catch (journalErr) {}
    let started = 0;
    for (const item of dataState.deletedItems) {
        if (started >= CLEANUP_KEY_SWEEP_BATCH) return;
        if (!item || typeof item.id !== 'string' || (item.trashReason !== 'returned' && item.trashReason !== 'remove')) continue;
        const at = cleanupEventAt(item);
        if (!at || now - at < CLEANUP_KEY_SWEEP_GRACE_MS) continue;
        if (journaled.indexOf(item.id) !== -1 || cleanupJournalLive.has(item.id) || cleanupKeySweepInFlight.has(item.id)) continue;
        if (item.restoreClaim && isActiveRestoreClaim(item.restoreClaim)) continue;
        if (!barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode && barcode.isDeducted !== true)) continue;
        const entry = ledgerDedOf(days[cleanupScanDateOf(item)], item.id);
        if (!entry || entry.at !== at || entry.back) continue;
        started++;
        cleanupKeySweepInFlight.add(item.id);
        const done = () => { cleanupKeySweepInFlight.delete(item.id); };
        dbOp(markCleanupTrashDeducted(item)).then(done, (flipErr) => {
            done();
            if (dbOpStalled(flipErr)) return;
            if (window.ZoeErrors) window.ZoeErrors.capture(flipErr, { zone: 'money', context: 'runCleanupLedgerKeySweep flip', itemId: item.id });
        });
    }
}

export async function cleanupHistoryForRecovery(sourceId: unknown, trashItem?: CleanupTrash | null, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<ParcelRow[] | null> {
    if (typeof sourceId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(sourceId)) return null;
    const recoveryDatabase = db || firebaseState.db;
    const generation = firebaseState.authGeneration;
    const current = () => firebaseState.db === recoveryDatabase && firebaseState.authGeneration === generation;
    if (!current()) return null;
    if (restoreReceipt) {
        const owner = captureTrashGenerationOwner();
        if (!owner || owner.db !== recoveryDatabase) return null;
        const proof = await cleanupCollectedRestoreProven(trashItem, owner, restoreReceipt);
        if (!proof || !current()) return null;
        return Object.entries(proof.history).map(([id, value]) => ({ ...(value as object), id }));
    }
    try {
        const readNode = <T>(path: string): Promise<BackendSnapshot<T>> => {
            const recoverySdk = firebaseState.fb;
            if (!recoverySdk || !recoveryDatabase) throw new TypeError('CLEANUP_HISTORY_BACKEND_MISSING');
            return dbOp(recoverySdk.get(recoverySdk.ref<T>(recoveryDatabase, path)));
        };
        const snap = await readNode<ParcelRow>(`zoew_scan_history_cod_dod/${sourceId}`);
        if (!current()) return null;
        const source = snap.exists() ? snap.val() : null;
        const fresh = new Map<string | undefined, ParcelRow | null>([[sourceId, source]]);
        if (trashItem && typeof trashItem.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(trashItem.id) && !trashSlotSharesClaim(source, trashItem)) {
            const finalSnap = await readNode<{ targetId?: unknown }>(`zoew_restore_finalizations/${trashItem.id}`);
            if (!current()) return null;
            const targetId = finalSnap.exists() ? finalSnap.val()?.targetId : null;
            if (typeof targetId === 'string' && /^[a-zA-Z0-9_-]+$/.test(targetId)) {
                const target = await readNode<ParcelRow>(`zoew_scan_history_cod_dod/${targetId}`);
                if (!current()) return null;
                fresh.set(targetId, target.exists() ? target.val() : null);
            }
        }
        const history = dataState.scanHistory.filter((item) => item && !fresh.has(item.id));
        fresh.forEach((value, id) => { if (value) history.push(Object.assign({}, value, { id })); });
        return history;
    } catch (readErr) {
        return null;
    }
}

export async function resolveCleanupSlot(trashItem: CleanupTrash, sourceId?: string, owner: CleanupOwner = captureTrashGenerationOwner()): Promise<'wait' | 'ours' | 'elsewhere' | 'claimed'> {
    if (!owner) return 'wait';
    const slotDb = owner.db;
    const slotIsCurrent = () => trashGenerationOwnerCurrent(owner);
    let existing = null;
    try {
        const snap = await dbOp(owner.sdk.get(owner.sdk.ref(slotDb, `zoew_recently_deleted_cod_dod/${trashItem.id}`)));
        existing = snap.exists() ? snap.val() : null;
    } catch (readErr) {
        return 'wait';
    }
    if (!slotIsCurrent()) return 'wait';
    if (!existing && trashGenerationOf(trashItem) === 0) return 'wait';
    if (existing && cleanupTrashLifecycleMatches(existing, trashItem)) return 'ours';
    if (existing && existing.deletedAt === trashItem.deletedAt) return 'wait';
    if (existing && trashSlotSharesClaim(existing, trashItem)) return 'elsewhere';
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return 'wait';
    let history: ParcelRow[] | null = dataState.scanHistory;
    if (sourceId !== undefined) {
        history = await cleanupHistoryForRecovery(sourceId, trashItem, slotDb);
        if (!history || !slotIsCurrent()) return 'wait';
    }
    if (history.some((item) => item && trashSlotSharesClaim(item, trashItem))) return 'elsewhere';
    if (dataState.deletedItems.some((item) => item && item.id !== trashItem.id && trashSlotSharesClaim(item, trashItem))) return 'elsewhere';
    const back = cleanupBarcodesBackInHistory(trashItem, history);
    if (back === null) return 'wait';
    if (back) return 'elsewhere';
    try {
        const claimed = await retryAsync(() => (slotIsCurrent() ? claimCleanupTrashSlot(trashItem, undefined, undefined, owner) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true }))), 3, 1500, captureConnectionOperation());
        if (!slotIsCurrent()) return 'wait';
        return claimed ? 'claimed' : 'elsewhere';
    } catch (claimErr) {
        return 'wait';
    }
}

export function cleanupDropsMirror(entry: Pick<CleanupJournalRecord, 'reason' | 'revenue'> | null | undefined) {
    return !!entry && (!!entry.revenue || entry.reason === 'remove' || entry.reason === 'abandon');
}

export async function cleanupCollectedKept(entry: CleanupJournalRecord, isCurrent: CleanupCurrent, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<CleanupCollected | null> {
    const closed = cleanupDropsMirror(entry) ? barcodeEntriesOf(entry.trashItem.barcodes).map(({ barcode }) => barcode).filter((barcode) => barcode && barcode.isClosed && barcode.code) : [];
    const kept = new Map();
    if (!closed.length) return { closed, kept };
    if (!isCurrent() || !firebaseState.isDatabaseConnected) return null;
    const keptDb = db || firebaseState.db;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)) return null;
    const history = await cleanupHistoryForRecovery(entry.id, entry.trashItem, keptDb, restoreReceipt);
    if (!history || !isCurrent()) return null;
    const wanted = new Set(closed.map((barcode) => barcode.code));
    history.forEach((item) => barcodeEntriesOf(item && item.barcodes).forEach(({ barcode }) => {
        if (barcode && wanted.has(barcode.code) && !kept.has(barcode.code) && !restorePendingCode(item, barcode.code)) kept.set(barcode.code, { id: item.id, trash: false, closed: !!barcode.isClosed });
    }));
    const holds = (item: CleanupRow, code: string | undefined) => !!item && barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode && barcode.code === code);
    const keepsMark = (item: CleanupRow, code: string | undefined) => {
        const reason = item ? trashReasonOf(item) : '';
        return (reason === 'pickup' || reason === 'delete')
            && barcodeEntriesOf(item?.barcodes).some(({ barcode }) => barcode && barcode.code === code && barcode.isClosed && barcode.isDeducted !== true);
    };
    const copies = dataState.deletedItems.filter((item) => item && typeof item.id === 'string' && item.id !== entry.trashItem.id && /^[a-zA-Z0-9_-]+$/.test(item.id)
        && closed.some((barcode) => !kept.has(barcode.code) && holds(item, barcode.code)));
    try {
        for (const copy of copies) {
            const keptSdk = firebaseState.fb;
            if (!keptSdk || !keptDb) throw new TypeError('CLEANUP_KEPT_BACKEND_MISSING');
            const snap = await dbOp(keptSdk.get(keptSdk.ref(keptDb, `zoew_recently_deleted_cod_dod/${copy.id}`)));
            if (!isCurrent()) return null;
            const fresh = snap.exists() ? snap.val() : null;
            closed.forEach((barcode) => { if (!kept.has(barcode.code) && keepsMark(fresh, barcode.code)) kept.set(barcode.code, { id: copy.id, trash: true, closed: true }); });
        }
    } catch (readErr) {
        return null;
    }
    return { closed, kept };
}

export function holdCleanupPickup(entry: CleanupJournalRecord | null | undefined, reason: string) {
    if (!entry || !entry.trashItem) return false;
    patchCleanupJournalEntry(entry.trashItem.id, { pickupHold: reason }, entry.trashItem, entry.scope);
    return false;
}

export async function cleanupPickupContext(entry: CleanupJournalRecord, date: string, isCurrent: CleanupCurrent, db?: BackendDatabase | null): Promise<CleanupPickupContext | null> {
    if (!isCurrent() || (db && db !== firebaseState.db) || cleanupJournalScopeMismatch(entry)) return null;
    if (!firebaseState.isDatabaseConnected || (navigator.onLine as boolean) === false) {
        holdCleanupPickup(entry, 'recovery-pending');
        return null;
    }
    const resetEpoch = entry.pickupResetEpoch;
    if (typeof resetEpoch !== 'number' || !Number.isSafeInteger(resetEpoch) || resetEpoch < 0 || entry.pickupDate !== date
        || entry.pickupUid !== firebaseState.auth?.currentUser?.uid) {
        holdCleanupPickup(entry, 'legacy-proof');
        return null;
    }
    try {
        const owner = await capturePickupContext(date);
        if (!isCurrent() || !pickupContextIsCurrent(owner)) return null;
        if (owner.epoch > resetEpoch) return { ...owner, resetCancelled: true };
        if (owner.epoch !== resetEpoch) {
            holdCleanupPickup(entry, 'reset-conflict');
            return null;
        }
        return owner;
    } catch (error) {
        if (isCurrent()) holdCleanupPickup(entry, 'recovery-pending');
        return null;
    }
}

export async function dropCleanupCollected(entry: CleanupJournalRecord, isCurrent: CleanupCurrent, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<boolean | 'refused'> {
    const day = cleanupScanDateOf(entry.trashItem);
    const needsPickup = cleanupDropsMirror(entry) && barcodeEntriesOf(entry.trashItem.barcodes).some(({ barcode }) => barcode?.isClosed && barcode.code);
    const pickupOwner = needsPickup ? await cleanupPickupContext(entry, day, isCurrent, db) : null;
    if (needsPickup && !pickupOwner) return false;
    const found = await cleanupCollectedKept(entry, isCurrent, db, restoreReceipt);
    if (!found || !isCurrent()) return false;
    const marks: CollectedMark[] = [];
    found.closed.forEach((barcode) => { if (!found.kept.has(barcode.code)) marks.push(...collectedMarksFor(barcode, false, barcode.closedAt)); });
    const applied = marks.length ? markCollectedRevenue(marks, true) : null;
    const pickupMarks = found.closed.filter((barcode) => !(found.kept.get(barcode.code) || {}).closed)
        .map((barcode) => ({ key: pickupBarcodeKey(barcode.code), phoneKey: getPickupPhoneKey(entry.trashItem), closed: false }));
    const pickupDrop = pickupMarks.length && !pickupOwner?.resetCancelled ? commitPickupMarks(day, pickupMarks, false, true, undefined, pickupOwner, true) : null;
    try {
        if (pickupDrop && await dbOp(pickupDrop) !== true) return holdCleanupPickup(entry, 'version-conflict');
        if (applied && await dbOp(applied.server) !== true) return pickupOwner ? holdCleanupPickup(entry, 'recovery-pending') : 'refused';
    } catch (writeErr) {
        if (needsPickup && isCurrent()) holdCleanupPickup(entry, 'recovery-pending');
        return false;
    }
    return remarkCleanupCollectedKept(entry, isCurrent, db, applied || pickupDrop ? null : found, applied || pickupDrop ? null : pickupOwner, restoreReceipt);
}

export async function remarkCleanupCollectedKept(entry: CleanupJournalRecord, isCurrent: CleanupCurrent, db?: BackendDatabase | null, known?: CleanupCollected | null, knownContext?: CleanupPickupContext | null, restoreReceipt?: TrashConsumption): Promise<boolean | 'refused'> {
    const needsPickup = cleanupDropsMirror(entry) && barcodeEntriesOf(entry.trashItem.barcodes).some(({ barcode }) => barcode?.isClosed && barcode.code);
    const pickupOwner = knownContext || (needsPickup ? await cleanupPickupContext(entry, cleanupScanDateOf(entry.trashItem), isCurrent, db) : null);
    if (needsPickup && !pickupOwner) return false;
    const found = known || await cleanupCollectedKept(entry, isCurrent, db, restoreReceipt);
    if (!found) return false;
    const remarkDb = db || firebaseState.db;
    const readNode = <T>(path: string): Promise<BackendSnapshot<T>> => {
        const remarkSdk = firebaseState.fb;
        if (!remarkSdk || !remarkDb) throw new TypeError('CLEANUP_REMARK_BACKEND_MISSING');
        return dbOp(remarkSdk.get(remarkSdk.ref<T>(remarkDb, path)));
    };
    const holders = new Map();
    found.kept.forEach((holder, code) => {
        if (!holder || typeof holder.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(holder.id)) return;
        const holderPath = (holder.trash ? 'zoew_recently_deleted_cod_dod/' : 'zoew_scan_history_cod_dod/') + holder.id;
        if (!holders.has(holderPath)) holders.set(holderPath, { id: holder.id, trash: holder.trash, codes: [] });
        holders.get(holderPath).codes.push(code);
    });
    const bounds = getServerClockBounds();
    const cutoff = bounds ? collectedRetentionCutoffKey(bounds.lowerMs) : '';
    const pickupDays = new Map();
    try {
        for (const [holderPath, holder] of holders) {
            if (!isCurrent()) return false;
            const snap = await readNode<DeletedParcelRow>(holderPath);
            if (!isCurrent()) return false;
            const value = snap.exists() ? snap.val() : null;
            if (!value) return 'refused';
            const keys = [];
            const counted = pickupCopyMarks(value, holder.trash).filter((mark) => mark.closed);
            const pickupDay = /^[0-9-]+$/.test(String(value.scanDate || '')) ? value.scanDate : '';
            for (const code of holder.codes) {
                if (!holder.trash && restorePendingCode(value, code)) continue;
                const key = pickupBarcodeKey(code);
                const mark = pickupDay ? counted.find((candidate) => candidate.key === key) : null;
                if (mark && !pickupOwner?.resetCancelled) {
                    if (!pickupOwner || pickupDay !== pickupOwner.date) return holdCleanupPickup(entry, 'legacy-proof');
                    const picked = await readNode(`zoew_daily_pickup_cod_dod/${pickupDay}/pickedUpBarcodes/${key}`);
                    if (!isCurrent()) return false;
                    if (!picked.exists()) {
                        if (!pickupDays.has(pickupDay)) pickupDays.set(pickupDay, []);
                        pickupDays.get(pickupDay).push(mark);
                    }
                }
                const barcode = barcodeEntriesOf(value.barcodes).map((held) => held.barcode).find((candidate) => candidate && candidate.code === code);
                const day = barcode && barcode.isClosed && barcode.isDeducted !== true ? collectedDayOfStamp(barcode.closedAt) : '';
                if (!day || bounds && day < cutoff) continue;
                const leaf = await readNode(`zoew_daily_collected_cod_dod/${day}/${key}`);
                if (!isCurrent()) return false;
                if (!leaf.exists()) {
                    if (!bounds) return false;
                    keys.push(key);
                }
            }
            if (keys.length && await reconcileCollectedHistory(holder.id, keys, undefined, undefined, true) !== true) {
                const currentBounds = getServerClockBounds();
                if (!currentBounds || collectedRetentionCutoffKey(currentBounds.lowerMs) !== collectedRetentionCutoffKey(currentBounds.upperMs)) return false;
                return pickupOwner ? holdCleanupPickup(entry, 'recovery-pending') : 'refused';
            }
        }
        for (const [pickupDay, marks] of pickupDays) {
            if (!isCurrent()) return false;
            if (await dbOp(commitPickupMarks(pickupDay, marks, false, true, undefined, pickupOwner, true)) !== true) return isCurrent() ? holdCleanupPickup(entry, 'version-conflict') : false;
        }
    } catch (readErr) {
        if (needsPickup && isCurrent()) holdCleanupPickup(entry, 'recovery-pending');
        return false;
    }
    if (!isCurrent()) return false;
    if (pickupOwner?.resetCancelled) {
        const proof = { pickupOutcome: 'reset-cancelled', pickupObservedResetEpoch: pickupOwner.epoch, pickupCompletedAt: getServerNow(), pickupHold: '' };
        if (!patchCleanupJournalEntry(entry.trashItem.id, proof, entry.trashItem, entry.scope)) return false;
        const stored = readCleanupJournal().find(row => row.trashItem.id === entry.trashItem.id && cleanupJournalClaimMatches(row, entry.trashItem, entry.scope));
        if (!stored || stored.pickupOutcome !== proof.pickupOutcome || stored.pickupObservedResetEpoch !== proof.pickupObservedResetEpoch) return false;
    }
    return true;
}

export function cleanupStoredOutcome(entry: CleanupJournalRecord | null | undefined) {
    return entry && (entry.outcome === 'restored' || entry.outcome === 'unverified') ? entry.outcome : '';
}

export async function finishCleanupCollected(entry: CleanupJournalRecord, outcome: string, isCurrent: CleanupCurrent, db?: BackendDatabase | null, restoreReceipt?: TrashConsumption): Promise<string> {
    if (!isCurrent()) return '';
    const trashId = entry.trashItem.id;
    if (!cleanupDropsMirror(entry)) {
        clearCleanupJournalEntry(trashId, entry.trashItem, entry.scope);
        return outcome;
    }
    if (!restoreReceipt || entry.stage === CLEANUP_STAGE_COLLECTED) patchCleanupJournalEntry(trashId, { stage: CLEANUP_STAGE_COLLECTED, outcome: outcome || '' }, entry.trashItem, entry.scope);
    if (!isCurrent()) return '';
    const dropped = await dropCleanupCollected(entry, isCurrent, db, restoreReceipt);
    if (!isCurrent()) return '';
    if (dropped === 'refused') {
        if (Number.isSafeInteger(entry.pickupResetEpoch)) { holdCleanupPickup(entry, 'recovery-pending'); return ''; }
        const tries = (typeof entry.collectedTries === 'number' && isFinite(entry.collectedTries) ? entry.collectedTries : 0) + 1;
        if (tries < CLEANUP_LEDGER_RETRY_MAX) {
            patchCleanupJournalEntry(trashId, { collectedTries: tries }, entry.trashItem, entry.scope);
            return '';
        }
        if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Cleanup collected mirror write refused'), { zone: 'data', context: 'finishCleanupCollected', itemId: entry.id });
    } else if (dropped !== true) {
        return '';
    }
    if (restoreReceipt) {
        const owner = captureTrashGenerationOwner();
        if (!owner || db && owner.db !== db || !await cleanupCollectedRestoreProven(entry.trashItem, owner, restoreReceipt, entry) || !isCurrent()) return '';
    }
    const stored = readCleanupJournal().find(row => row.trashItem.id === trashId && cleanupJournalClaimMatches(row, entry.trashItem, entry.scope));
    if (outcome === 'unverified' && stored?.pickupOutcome === 'reset-cancelled') {
        holdCleanupPickup(entry, 'money-unverified');
        return '';
    }
    clearCleanupJournalEntry(trashId, entry.trashItem, entry.scope);
    return outcome;
}

export const cleanupJournalLive = new Map<string, CleanupJournalOwner>();

export const cleanupResumeBarrier = { settled: Promise.resolve() };

export const CLEANUP_LIVE_LOCK_PREFIX = 'zoew-cleanup-live-';

export const CLEANUP_OWNERSHIP_WAIT_MS = 3000;

export function cleanupLockManager() {
    try {
        const locks = typeof navigator !== 'undefined' && navigator ? navigator.locks : null;
        return locks && typeof locks.request === 'function' ? locks : null;
    } catch (e) {
        return null;
    }
}

export function markCleanupJournalLive(trashId: string | null | undefined, operation?: CleanupOperation | null) {
    if (typeof trashId !== 'string' || !trashId) return;
    const existing = cleanupJournalLive.get(trashId);
    if (existing) {
        if (existing.db === firebaseState.db && existing.generation === firebaseState.authGeneration) {
            if (operation) {
                existing.operations.add(operation);
                operation.journal.set(trashId, existing);
            }
            return;
        }
        releaseCleanupJournalLive(trashId, existing);
    }
    let release: (() => void) | null = null;
    let settled = Promise.resolve();
    const locks = cleanupLockManager();
    if (locks) {
        try {
            const held = new Promise<void>((resolve) => { release = resolve; });
            const granted = locks.request(CLEANUP_LIVE_LOCK_PREFIX + trashId, () => held);
            settled = Promise.resolve(granted).then(() => {}, () => {});
        } catch (e) {}
    }
    const liveOwner: CleanupJournalOwner = { release, settled, db: firebaseState.db, generation: firebaseState.authGeneration, operations: new Set(operation ? [operation] : []) };
    cleanupJournalLive.set(trashId, liveOwner);
    if (operation) operation.journal.set(trashId, liveOwner);
}

export function releaseCleanupJournalLive(trashId: string, expectedOwner?: CleanupJournalOwner | null, operation?: object | null) {
    const owner = cleanupJournalLive.get(trashId);
    if (!owner || expectedOwner && owner !== expectedOwner) return;
    if (operation) {
        owner.operations.delete(operation);
        if (owner.operations.size) return;
    }
    cleanupJournalLive.delete(trashId);
    if (typeof owner.release === 'function') owner.release();
    if (firebaseState.db !== owner.db || firebaseState.authGeneration !== owner.generation) return;
    const entry = readCleanupJournal().find((candidate) => candidate.trashItem.id === trashId && candidate.scope === cleanupJournalScope() && candidate.actorUid === firebaseState.auth?.currentUser?.uid);
    if (!entry || cleanupJournalScopeMismatch(entry)) return;
    void Promise.resolve(owner.settled).then(async () => {
        await cleanupResumeBarrier.settled;
        if (firebaseState.db !== owner.db || firebaseState.authGeneration !== owner.generation || cleanupJournalScopeMismatch(entry)) return;
        await resumeInterruptedCleanups();
    }).catch((error) => {
        if (window.ZoeErrors) window.ZoeErrors.capture(error, { zone: 'money', context: 'cleanup owner recovery handoff', itemId: entry.id });
    });
}

export function holdCleanupJournalLive(trashIds: readonly (string | null | undefined)[] | null | undefined, pending: unknown, isCurrent: CleanupCurrent, operation?: CleanupOperation | null) {
    const owners: [string, CleanupJournalOwner][] = [];
    new Set(trashIds || []).forEach((trashId) => {
        const owner = trashId ? cleanupJournalLive.get(trashId) : undefined;
        if (!trashId || !owner) return;
        owner.hold = isCurrent;
        owners.push([trashId, owner]);
    });
    const release = () => owners.forEach(([trashId, owner]) => releaseCleanupJournalLive(trashId, owner, operation));
    if (!isCurrent()) {
        release();
        return;
    }
    void settleLockWithin(pending as Promise<unknown> | undefined, LOCK_STALL_RELEASE_MS, 'cleanup live hold').then(release, release);
}

export function withCleanupEntryOwnership(trashId: string, run: () => unknown): Promise<boolean> {
    const live = cleanupJournalLive.get(trashId);
    if (live) {
        if (typeof live.hold !== 'function' || live.hold()) return Promise.resolve(false);
        releaseCleanupJournalLive(trashId, live);
        return settleLockWithin(live.settled, CLEANUP_OWNERSHIP_WAIT_MS, 'cleanup stale hold').then(() => withCleanupEntryOwnership(trashId, run));
    }
    const locks = cleanupLockManager();
    if (!locks) return Promise.resolve().then(run).then(() => true);
    return new Promise<boolean>((resolve, reject) => {
        let phase = 'waiting';
        const start = () => {
            phase = 'running';
            return Promise.resolve().then(run).then(() => resolve(true), reject);
        };
        const timer = setTimeout(() => {
            if (phase !== 'waiting') return;
            phase = 'abandoned';
            resolve(false);
        }, CLEANUP_OWNERSHIP_WAIT_MS);
        const fallback = () => {
            if (phase !== 'waiting') return;
            clearTimeout(timer);
            start();
        };
        try {
            const request = locks.request(CLEANUP_LIVE_LOCK_PREFIX + trashId, { ifAvailable: true }, (lock) => {
                if (phase !== 'waiting') return undefined;
                clearTimeout(timer);
                if (!lock) {
                    phase = 'busy';
                    resolve(false);
                    return undefined;
                }
                return start();
            });
            if (request && typeof request.catch === 'function') request.catch(fallback);
        } catch (e) {
            fallback();
        }
    });
}

export async function resumeCleanupJournalEntry(trashId: string, expectedTrash?: DeletedParcelRow | null): Promise<string> {
    const entry = readCleanupJournal().find((e) => e.trashItem.id === trashId && e.scope === cleanupJournalScope() && e.actorUid === firebaseState.auth?.currentUser?.uid && (!expectedTrash || cleanupJournalClaimMatches(e, expectedTrash)));
    if (!entry) return '';
    const trashItem = entry.trashItem;
    if ((Number.isSafeInteger(entry.pickupResetEpoch) || entry.pickupHold) && entry.pickupUid !== firebaseState.auth?.currentUser?.uid) return '';
    if (cleanupJournalScopeMismatch(entry)) return '';
    const generationOwner = captureTrashGenerationOwner();
    if (!generationOwner || !firebaseState.isDatabaseConnected || (navigator.onLine as boolean) === false) return '';
    const collected = entry.stage === CLEANUP_STAGE_COLLECTED;
    const restoredStage = collected || entry.stage === CLEANUP_STAGE_FLIP || entry.stage === CLEANUP_STAGE_LEDGER;
    let restoreReceipt;
    if (!await cleanupTrashUnconsumed(trashItem, generationOwner, restoredStage)) {
        const proof = restoredStage && await cleanupCollectedRestoreProven(trashItem, generationOwner, undefined, entry);
        if (!proof) {
            if (!collected && entry.stage !== CLEANUP_STAGE_UNDO && await cleanupTrashPurged(trashItem, generationOwner)) {
                clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
                if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Cleanup journal retired: trash purged'), { zone: 'data', context: 'resumeCleanupJournalEntry purged', itemId: trashItem.id });
            } else if ((entry.stage === CLEANUP_STAGE_SLOT || entry.stage === CLEANUP_STAGE_MOVED) && await cleanupTrashRestored(trashItem, generationOwner)) {
                clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
                if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Cleanup journal retired: trash restored'), { zone: 'data', context: 'resumeCleanupJournalEntry restored', itemId: trashItem.id });
            }
            return '';
        }
        restoreReceipt = proof.receipt;
    }
    const priorMode = trashItem.trashMode;
    const priorBlocked = trashItem.restoreBlocked;
    stampTrashPolicy(trashItem, priorMode || 'local');
    if (priorMode !== trashItem.trashMode || priorBlocked !== trashItem.restoreBlocked) patchCleanupJournalEntry(trashId, { trashItem }, trashItem, entry.scope);
    const resumeDb = firebaseState.db;
    const resumeGeneration = firebaseState.authGeneration;
    const resumeIsCurrent = () => trashGenerationOwnerCurrent(generationOwner) && firebaseState.db === resumeDb && firebaseState.authGeneration === resumeGeneration;
    const rev = entry.revenue;
    let stage = entry.stage;
    const keyed = entry.ledger === CLEANUP_LEDGER_KEYED;
    if (stage === CLEANUP_STAGE_UNDO) return cleanupLedgerResult(trashItem.id, rev && keyed ? await undoCleanupRevenue(entry) : 'done', trashItem, entry.scope);
    if (stage === CLEANUP_STAGE_COLLECTED || restoreReceipt) return finishCleanupCollected(entry, cleanupStoredOutcome(entry), resumeIsCurrent, resumeDb, restoreReceipt);
    if (stage === CLEANUP_STAGE_FLIP) {
        const settled = rev ? await settleCleanupDeduction(entry.id, trashItem, rev, true, entry) : true;
        if (typeof settled === 'string') return cleanupLedgerResult(trashItem.id, settled, trashItem, entry.scope);
        if (settled) await finishCleanupCollected(entry, '', resumeIsCurrent, resumeDb);
        return '';
    }
    let outcome = '';
    if (stage === CLEANUP_STAGE_SLOT) {
        const slot = await resolveCleanupSlot(trashItem, entry.id, generationOwner);
        if (slot === 'wait' || !resumeIsCurrent()) return '';
        if (slot === 'elsewhere') {
            clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
            return '';
        }
        markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_MOVED, trashItem, entry.scope);
        stage = CLEANUP_STAGE_MOVED;
        if (slot === 'claimed') outcome = 'restored';
    }
    let present = false;
    try {
        const resumeSdk = firebaseState.fb;
        if (!resumeSdk || !resumeDb) throw new TypeError('CLEANUP_RESUME_BACKEND_MISSING');
        const snap = await dbOp(resumeSdk.get(resumeSdk.ref(resumeDb, `zoew_recently_deleted_cod_dod/${trashItem.id}`)));
        present = snap.exists();
    } catch (readErr) {
        return '';
    }
    if (!resumeIsCurrent()) return '';
    if (!present) {
        const history = await cleanupHistoryForRecovery(entry.id, trashItem, resumeDb);
        if (!history || !resumeIsCurrent()) return '';
        const back = cleanupBarcodesBackInHistory(trashItem, history);
        if (back === null) return '';
        if (stage !== CLEANUP_STAGE_MOVED) {
            if (!keyed || !rev) return finishCleanupCollected(entry, rev ? 'unverified' : '', resumeIsCurrent, resumeDb);
            if (back) return cleanupLedgerResult(trashItem.id, await undoCleanupRevenue(entry), trashItem, entry.scope);
            const deduction = await deductCleanupLedgerKeyed(trashItem, rev, entry.prior || CLEANUP_NO_PRIOR);
            if (deduction === 'deducted') return finishCleanupCollected(entry, '', resumeIsCurrent, resumeDb);
            return cleanupLedgerResult(trashItem.id, deduction, trashItem, entry.scope);
        }
        if (back) {
            clearCleanupJournalEntry(trashItem.id, trashItem, entry.scope);
            return '';
        }
        try {
            await notifyIfSlow(retryAsync(() => (resumeIsCurrent() ? dbOp(saveSingleDeletedItemToFirebase(trashItem)) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true }))), 3, 1500, captureConnectionOperation()),
                TRASH_WRITE_SLOW_NOTICE_MS,
                "⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងបញ្ចប់ការសម្អាតដែលត្រូវរំខានពីមុន… សូមកុំបិទ App។", TRASH_WRITE_SLOW_NOTICE_MS * 4);
            outcome = 'restored';
        } catch (writeErr) {
            return '';
        }
        if (!resumeIsCurrent()) return '';
    }
    if (stage === CLEANUP_STAGE_MOVED && rev) {
        const deduction = await deductCleanupRevenue(entry.id, trashItem, rev);
        if (deduction === 'deducted') {
            markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_FLIP, trashItem, entry.scope);
            if (!(await settleCleanupDeduction(entry.id, trashItem, rev, false))) return outcome;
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
            if (!(await settleCleanupDeduction(entry.id, trashItem, rev, false))) return '';
            outcome = 'restored';
        }
    }
    return finishCleanupCollected(entry, outcome, resumeIsCurrent, resumeDb);
}

export async function resumeInterruptedCleanups() {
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
        await releaseLeftoverTrashClaims(claimScope, () => firebaseState.db === claimDb && firebaseState.authGeneration === claimGeneration);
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
    if (restored) showToast('✅ បញ្ចប់ការសម្អាតស្វ័យប្រវត្តិដែលត្រូវរំខានពីមុនវិញ ' + restored + ' កញ្ចប់។');
    if (unverified) {
        if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Interrupted cleanup resumed with unverified ledger'), { zone: 'money', context: 'resumeInterruptedCleanups unverified', itemCount: unverified });
        showToast('⚠️ កញ្ចប់ត្រូវបានស្តារចូលធុងសំរាមវិញ ប៉ុន្តែស្ថិតិប្រាក់មិនអាចផ្ទៀងផ្ទាត់បានទេ! សូមប្រាប់ Admin ពិនិត្យ។');
    }
}

export async function restoreClaimedItemToScanHistory(id: string, claimedWhole: DeletedParcelRow | null, claimedPartial: DeletedParcelRow | null) {
    const restoreDb = firebaseState.db;
    const restoreGeneration = firebaseState.authGeneration;
    const liveSdk = () => {
        const sdk = firebaseState.fb;
        if (!sdk) throw new TypeError('CLEANUP_RESTORE_BACKEND_MISSING');
        return sdk;
    };
    if (!restoreDb) throw new TypeError('CLEANUP_RESTORE_BACKEND_MISSING');
    const itemRef = liveSdk().ref<ParcelRow>(restoreDb, `zoew_scan_history_cod_dod/${id}`);
    let clearClaimBlocked = false;
    const watched = (putBack: Promise<BackendTransactionResult<ParcelRow>>) => dbOp(putBack).catch((error: CleanupFailure) => {
        throw dbOpStalled(error) ? Object.assign(new Error('Database operation stalled'), { noRetry: true, putBack }) : error;
    });
    return retryAsync(() => (firebaseState.db !== restoreDb || firebaseState.authGeneration !== restoreGeneration
        ? Promise.reject(Object.assign(new Error('Restore session changed'), { noRetry: true }))
        : watched(liveSdk().runTransaction(itemRef, (currentItem) => {
        clearClaimBlocked = false;
        if (currentItem && (currentItem.clearClaim || rowOperationActive(currentItem))) {
            clearClaimBlocked = true;
            return;
        }
        normalizeBarcodesOf(currentItem);
        if (claimedWhole && !currentItem) {
            const updated = cloneRestoreItem(claimedWhole);
            barcodeEntriesOf(updated.barcodes).forEach(({ barcode }) => stripTrashClaim(barcode));
            delete updated.trashGeneration;
            delete updated.restoreClaim;
            delete updated.restoreClaimId;
            delete updated.restoreClaimToken;
            delete updated.restoreAddedCodes;
            return updated;
        }
        const source = claimedWhole ? cloneRestoreItem(claimedWhole) : claimedPartial;
        if (claimedWhole) ensureBarcodeArrayForItem(source);
        if (!source) throw new TypeError('CLEANUP_RESTORE_ROW_MISSING');
        const reclaimed = barcodeEntriesOf(source.barcodes).map(({ barcode }) => { const { isDeducted, ...rest } = barcode; return stripTrashClaim(rest); });
        if (!reclaimed.length) return currentItem;
        const base: DeletedParcelRow = currentItem || { ...claimedPartial, barcodes: [] };
        if (!currentItem) {
            delete base.restoreClaim;
            delete base.restoreClaimId;
            delete base.restoreClaimToken;
            delete base.restoreAddedCodes;
        }
        const existingCodes = new Set((base.barcodes || []).map(b => b.code));
        const merged = [...(base.barcodes || []), ...reclaimed.filter(b => !existingCodes.has(b.code))];
        const updated = { ...base, barcodes: merged };
        delete updated.trashGeneration;
        updated.count = merged.length;
        recalcItemMoneyFromBarcodes(updated);
        updated.barcode = merged[0] ? merged[0].code : updated.barcode;
        return settleRowCloseState(updated, getServerNow);
    }))), 3, 1500, captureConnectionOperation()).then((result) => {
        if (clearClaimBlocked || !result || !result.committed) throw new Error('CLEAR_HISTORY_IN_PROGRESS');
        return result;
    });
}

export function awaitReturnedItem(error: CleanupFailure, trashItem: CleanupTrash, isCurrent: CleanupCurrent, onReturned: () => void, label: string): boolean {
    const putBack = error?.putBack;
    if (!putBack || !isCurrent()) return false;
    markCleanupJournalLive(trashItem.id);
    const live = cleanupJournalLive.get(trashItem.id), holder = {};
    live?.operations.add(holder);
    const release = () => releaseCleanupJournalLive(trashItem.id, live, holder);
    return armLateCommit(putBack, () => {
        try {
            if (!isCurrent()) return;
            clearCleanupJournalEntry(trashItem.id, trashItem);
            onReturned();
        } finally {
            release();
        }
    }, (lateErr: CleanupFailure) => {
        release();
        if (lateErr && window.ZoeErrors) window.ZoeErrors.capture(lateErr, { zone: 'money', context: label + ' late put-back failed', itemId: trashItem.id });
    }, label);
}

export function trashSlotSharesClaim(occupant: CleanupRow, trashItem: CleanupRow) {
    const codesOf = (item: CleanupRow) => cleanupTrashCodes(item);
    const ours = codesOf(trashItem);
    if (!ours.size) return true;
    const theirs = codesOf(occupant);
    return Array.from(ours).some((code) => theirs.has(code));
}

export function cleanupAdmissionMatches(expected: CleanupRow, current: CleanupRow) {
    const canonical = (value: unknown): string => value === null || typeof value !== 'object' ? JSON.stringify(value)
        : '{' + Object.keys(value).filter(key => (value as CleanupFields)[key] !== undefined).sort().map(key => JSON.stringify(key) + ':' + canonical((value as CleanupFields)[key])).join(',') + '}';
    const basis = (item: CleanupRow) => {
        if (!item || typeof item !== 'object') return null;
        const copied = cloneRestoreItem(item);
        normalizeBarcodesOf(copied);
        delete copied.id;
        return copied;
    };
    return !!expected && !!current && canonical(basis(expected)) === canonical(basis(current));
}

export function cleanupTrashLifecycleMatches(actual: CleanupRow, expected: CleanupRow) {
    const generation = trashGenerationOf(expected);
    const basis = (item: CleanupRow) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => [barcode?.code, barcode?.createdAt ?? 0, barcode?.scanIntent ?? null, barcode?.restoredAt ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return !!actual && !!expected && generation !== null && trashGenerationOf(actual) === generation
        && actual.deletedAt === expected.deletedAt && (actual.createdAt ?? 0) === (expected.createdAt ?? 0)
        && actual.scanDate === expected.scanDate && JSON.stringify(basis(actual)) === JSON.stringify(basis(expected));
}

export async function cleanupTrashSlotAdmission(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner(), requireSource = false): Promise<'ok' | 'held' | 'unreadable'> {
    if (!owner || !trashGenerationOwnerCurrent(owner)) return 'held';
    const lost = (result: { ok: boolean; unreadable?: boolean }) => (!result.ok && result.unreadable === true && trashGenerationOwnerCurrent(owner) ? 'unreadable' : 'held');
    const consumption = await readTrashConsumption(trashItem?.id, owner);
    if (!consumption.ok) return lost(consumption);
    if (!trashSourceUnconsumed(trashItem, consumption.value)) return 'held';
    let source;
    try {
        source = await readRestoreServerNode(owner.sdk, owner.db, `zoew_recently_deleted_cod_dod/${trashItem.id}`);
    } catch (error) { return trashGenerationOwnerCurrent(owner) ? 'unreadable' : 'held'; }
    try {
        if (!trashGenerationOwnerCurrent(owner) || !(source === null && !requireSource && trashGenerationOf(trashItem) !== 0 || cleanupTrashLifecycleMatches(source, trashItem)
            && !rowOperationActive(source) && !(['restoreClaim', 'restoreClaimId', 'restoreClaimToken'] as const).some(key => (source as DeletedParcelRow)[key] !== undefined && (source as DeletedParcelRow)[key] !== null))) return 'held';
    } catch (error) { return 'held'; }
    const confirmed = await readTrashConsumption(trashItem.id, owner);
    if (!confirmed.ok) return lost(confirmed);
    return trashGenerationOwnerCurrent(owner) && trashSourceUnconsumed(trashItem, confirmed.value) ? 'ok' : 'held';
}

export async function cleanupTrashUnconsumed(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner(), requireSource = false) {
    return await cleanupTrashSlotAdmission(trashItem, owner, requireSource) === 'ok';
}

export async function cleanupTrashPurged(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner()) {
    if (!owner || !trashGenerationOwnerCurrent(owner)) return false;
    const consumption = await readTrashConsumption(trashItem?.id, owner);
    const receipt = consumption.ok ? consumption.value : null;
    return trashGenerationOwnerCurrent(owner) && trashConsumptionValid(receipt) && receipt.kind === 'purge' && receipt.sourceId === trashItem.id
        && receipt.generation === trashGenerationOf(trashItem) && receipt.deletedAt === trashItem.deletedAt;
}

export async function cleanupTrashRestored(trashItem: CleanupTrash, owner: CleanupOwner = captureTrashGenerationOwner()) {
    if (!owner || !trashGenerationOwnerCurrent(owner)) return false;
    const consumption = await readTrashConsumption(trashItem?.id, owner);
    const receipt = consumption.ok ? consumption.value : null;
    return trashGenerationOwnerCurrent(owner) && trashConsumptionValid(receipt) && receipt.kind === 'restore' && receipt.sourceId === trashItem.id
        && receipt.generation === trashGenerationOf(trashItem) && receipt.deletedAt === trashItem.deletedAt && receipt.rowBirth === (trashItem.createdAt ?? 0);
}

async function cleanupCollectedRestoreProven(trashItem: CleanupTrash | null | undefined, owner: CleanupOwner, expectedReceipt?: TrashConsumption, entry?: CleanupJournalRecord): Promise<CleanupRestoreProof | false> {
    const generation = trashGenerationOf(trashItem);
    if (!owner || !trashItem || generation === null || !trashGenerationOwnerCurrent(owner)) return false;
    const result = await readTrashConsumption(trashItem.id, owner);
    const receipt = result.ok ? result.value : null;
    if (!receipt || receipt.kind !== 'restore' || receipt.generation !== generation
        || receipt.deletedAt !== trashItem.deletedAt || receipt.rowBirth !== (trashItem.createdAt ?? 0)
        || expectedReceipt && !trashConsumptionSame(expectedReceipt, receipt)) return false;
    try {
        const source = await readRestoreServerNode(owner.sdk, owner.db, `zoew_recently_deleted_cod_dod/${trashItem.id}`);
        const history = await readRestoreServerNode(owner.sdk, owner.db, 'zoew_scan_history_cod_dod');
        const target = receipt.targetId !== undefined && history && typeof history === 'object' && !Array.isArray(history) ? history[receipt.targetId] : null;
        if (!trashGenerationOwnerCurrent(owner) || source !== null || !target || rowOperationActive(target)
            || ['clearClaim', 'restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes'].some(key => Object.prototype.hasOwnProperty.call(target, key))
            || itemHasRestoreMarkers(target)) return false;
        const expected = barcodeEntriesOf(trashItem.barcodes).map(({ barcode }) => barcode);
        const actual = barcodeEntriesOf(target.barcodes).map(({ barcode }) => barcode);
        if (!expected.length || generation === 0 && expected.some(barcode => !Number.isSafeInteger(barcode.createdAt) || (barcode.createdAt ?? 0) <= 0) || !expected.every(barcode => {
            const matches = actual.filter(candidate => candidate?.code === barcode?.code);
            const holders = Object.values(history as Record<string, CleanupRow>).flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode)).filter(candidate => candidate?.code === barcode?.code);
            return holders.length === 1 && matches.length === 1 && (matches[0].createdAt ?? 0) === (barcode.createdAt ?? 0)
                && (matches[0].scanIntent ?? null) === (barcode.scanIntent ?? null)
                && matches[0].isDeducted !== true && !['trashClaim', 'trashClaimAt'].some(key => Object.prototype.hasOwnProperty.call(matches[0], key));
        })) return false;
        if (entry && (entry.stage === CLEANUP_STAGE_FLIP || entry.stage === CLEANUP_STAGE_LEDGER || generation === 0 && entry.revenue)) {
            const day = trashItem.scanDate, month = typeof day === 'string' ? day.substring(0, 7) : '';
            if (entry.ledger !== CLEANUP_LEDGER_KEYED || !entry.revenue || entry.revenue.scanDate !== day || !/^\d{4}-\d{2}-\d{2}$/.test(day)
                || expected.some(barcode => !Number.isSafeInteger(barcode.createdAt) || (barcode.createdAt ?? 0) <= 0)) return false;
            const records = await Promise.all([
                readRestoreServerNode(owner.sdk, owner.db, `zoew_daily_revenue_cod_dod/${day}`),
                readRestoreServerNode(owner.sdk, owner.db, `zoew_monthly_revenue_cod_dod/${month}`)
            ]);
            const trimmed = records[1] === null && ledgerMonthTrimmed(await readRestoreServerNode(owner.sdk, owner.db, 'zoew_monthly_revenue_cod_dod'), month);
            if (!trashGenerationOwnerCurrent(owner) || !records.every((record, index) => {
                if (index === 1 && trimmed) return true;
                const proof = record?.ded?.[trashItem.id] as Partial<LedgerDeductionRecord> | undefined;
                return proof && typeof proof === 'object' && !Array.isArray(proof) && proof.at === trashItem.deletedAt && proof.back === true
                    && (['cod', 'dod', 'count'] as const).every(key => typeof proof[key] === 'number' && Number.isFinite(proof[key]) && (proof[key] as number) >= 0);
            })) return false;
        }
        const confirmed = await readTrashConsumption(trashItem.id, owner);
        return confirmed.ok && trashGenerationOwnerCurrent(owner) && trashConsumptionSame(receipt, confirmed.value) ? { receipt, history } as CleanupRestoreProof : false;
    } catch (error) { return false; }
}

export async function prepareCleanupTrashGeneration(trashItem: CleanupTrash, operation: CleanupSlotPlan | null | undefined, owner: CleanupOwner = captureTrashGenerationOwner()) {
    if (!owner || !operation || !trashGenerationOwnerCurrent(owner)) return false;
    const clock = operation.clock || captureClockOperation();
    if (!clock.current()) return false;
    const readSlot = async (id: string) => {
        const value = await readRestoreServerNode(owner.sdk, owner.db, `zoew_recently_deleted_cod_dod/${id}`);
        if (!trashGenerationOwnerCurrent(owner)) throw new Error('TRASH_GENERATION_SESSION');
        return value;
    };
    try {
        let targetId = trashItem.id;
        const existing = await readSlot(targetId);
        if (existing !== null) {
            if (!existing || typeof existing !== 'object' || Array.isArray(existing) || !cleanupTrashCodes(existing).size || trashSlotSharesClaim(existing, trashItem)) return false;
            targetId = cleanupPartialTrashId(targetId, String(trashItem.trashReason) + '|slot', trashItem);
            if (!targetId || targetId === trashItem.id || await readSlot(targetId) !== null) return false;
        }
        if (!clock.current()) return false;
        const deletedAt = operation.deletedAt || getServerNow();
        const generation = await allocateTrashGeneration(targetId, owner, deletedAt);
        if (generation === null || !trashGenerationOwnerCurrent(owner) || !clock.current()) return false;
        operation.trashTargetId = targetId;
        operation.trashGeneration = generation;
        operation.deletedAt = deletedAt;
        return true;
    } catch (error) { return false; }
}

export async function claimCleanupTrashSlot(trashItem: CleanupTrash, moved?: boolean, operation?: CleanupOperation | null, owner: CleanupOwner = captureTrashGenerationOwner()) {
    const admission = owner ? await cleanupTrashSlotAdmission(trashItem, owner) : 'held';
    if (admission === 'unreadable') throw Object.assign(new Error('TRASH_SLOT_UNREADABLE'), { trashNotSent: true });
    if (!owner || admission !== 'ok') throw Object.assign(new Error('TRASH_GENERATION_HOLD'), { noRetry: true, trashNotSent: true });
    const result = await owner.sdk.runTransaction(owner.sdk.ref(owner.db, `zoew_recently_deleted_cod_dod/${trashItem.id}`), current =>
        !trashGenerationOwnerCurrent(owner) || current ? undefined : trashItem);
    if (!trashGenerationOwnerCurrent(owner)) throw Object.assign(new Error('TRASH_GENERATION_HOLD'), { noRetry: true });
    const existing = result?.snapshot?.val();
    if (!existing || !cleanupTrashLifecycleMatches(existing, trashItem)) throw Object.assign(new Error('TRASH_GENERATION_HOLD'), { noRetry: true });
    return true;
}

export function trashSendTracker() {
    let sent = false;
    return {
        claim: <T>(attempt: Promise<T>): Promise<T> => attempt.then((value) => { sent = true; return value; }, (error: CleanupFailure) => {
            if (!error?.trashNotSent) sent = true;
            throw error;
        }),
        holds: (error: CleanupFailure) => error?.message === 'TRASH_GENERATION_HOLD'
            || (sent && (error?.message === 'TRASH_SLOT_UNREADABLE' || error?.txOutcome === 'unknown' || (error?.txOutcome === undefined && transactionOutcomeUnknown(error))))
    };
}

export function cleanupPartialTrashId(itemId: string | undefined, reason: string | undefined, claimedPartial: Pick<ParcelRow, 'createdAt' | 'barcodes'> | null | undefined) {
    const stamp = parseTimestampFromId(itemId) || parseFloat(claimedPartial && claimedPartial.createdAt) || 0;
    const parts = barcodeEntriesOf(claimedPartial && claimedPartial.barcodes)
        .map(({ barcode }) => [barcode.code, barcode.closedAt || '', barcode.restoredAt || ''].join(':'))
        .sort();
    return 'id_' + stamp + '_' + ledgerEventToken(itemId, String(reason) + '|' + parts.join(','), 'c').slice(4);
}

export function prepareCleanupClaim(id: string, reason: string, whole: DeletedParcelRow | null, partial: DeletedParcelRow | null, mode: string = getManualZtoTrashMode(), operation?: CleanupOperation | null,
    pickupContext?: PickupContext | null): CleanupJournalEntry {
    if (operation?.clock && !operation.clock.current()) throw new Error('CLEANUP_CLOCK_CHANGED');
    const trashItem = cloneRestoreItem(partial || whole) as CleanupTrash;
    trashItem.id = operation?.trashTargetId || (partial ? cleanupPartialTrashId(id, reason, partial) : id);
    if (operation?.trashGeneration !== null && operation?.trashGeneration !== undefined) trashItem.trashGeneration = operation.trashGeneration;
    if (operation && !operation.deletedAt) operation.deletedAt = getServerNow();
    trashItem.deletedAt = operation?.deletedAt || getServerNow();
    trashItem.isFromDeletion = reason === 'close';
    trashItem.trashReason = reason === 'abandon' ? 'returned' : reason === 'remove' ? 'remove' : 'pickup';
    if (Array.isArray(trashItem.barcodes)) {
        trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b, isFromDeletion: trashItem.isFromDeletion }));
        trashItem.count = trashItem.barcodes.length;
        recalcItemMoneyFromBarcodes(trashItem);
        trashItem.barcode = trashItem.barcodes[0]?.code || trashItem.barcode;
        trashItem.isClosed = trashItem.barcodes.length > 0 && trashItem.barcodes.every(b => b.isClosed);
    }
    if (reason === 'remove') settleRemovedRow(trashItem);
    stripHistoryOnlyMarkers(trashItem);
    stampTrashPolicy(trashItem, mode);
    const owedBarcodes = reason === 'remove' && Array.isArray(trashItem.barcodes) ? trashItem.barcodes.filter(b => b && b.isDeducted !== true) : null;
    const owed: Pick<DeletedParcelRow, 'barcodes' | 'cod' | 'dod' | 'price' | 'count'> = owedBarcodes ? { barcodes: owedBarcodes, count: owedBarcodes.length } : trashItem;
    if (owedBarcodes) recalcItemMoneyFromBarcodes(owed);
    const deduct = reason === 'abandon' || (reason === 'remove' && owed.count !== 0);
    const entry: CleanupJournalRecord = { id, reason, journalAt: getServerNow(), stage: CLEANUP_STAGE_SLOT, trashItem,
        ...(operation?.journalId ? { journalId: operation.journalId } : {}),
        revenue: deduct ? { scanDate: cleanupScanDateOf(trashItem), cod: owed.cod, dod: owed.dod, count: owed.count } : null };
    if (cleanupDropsMirror(entry) && barcodeEntriesOf(trashItem.barcodes).some(({ barcode }) => barcode?.isClosed && barcode.code)) {
        if (!pickupContext || !pickupContextIsCurrent(pickupContext) || pickupContext.date !== cleanupScanDateOf(trashItem)) throw new Error('PICKUP_CONTEXT_REQUIRED');
        Object.assign(entry, { pickupDate: pickupContext.date, pickupResetEpoch: pickupContext.epoch, pickupUid: pickupContext.uid });
    }
    markCleanupJournalLive(trashItem.id, operation);
    const liveOwner = cleanupJournalLive.get(trashItem.id);
    try { noteCleanupJournalEntry(entry); }
    catch (error) { releaseCleanupJournalLive(trashItem.id, liveOwner, operation); throw error; }
    const persisted = readCleanupJournal().find(e => e.scope === cleanupJournalScope() && e.actorUid === firebaseState.auth?.currentUser?.uid && e.trashItem.id === trashItem.id && e.trashItem.deletedAt === trashItem.deletedAt && trashGenerationOf(e.trashItem) === trashGenerationOf(trashItem));
    if (!persisted || (entry.pickupDate && (persisted.pickupDate !== entry.pickupDate || persisted.pickupResetEpoch !== entry.pickupResetEpoch || persisted.pickupUid !== entry.pickupUid))) {
        releaseCleanupJournalLive(trashItem.id, liveOwner, operation);
        throw new Error('write_journal_unavailable');
    }
    return persisted;
}

function cleanupReadFailureTransient(error: CleanupFailure) {
    const text = String((error && error.message) || error || '');
    return error instanceof TypeError && /fetch|network|load failed/i.test(text) || dbOpStalled(error) || error?.code === 'DISCONNECT'
        || text === 'Client is offline.' || /timed out$/.test(text) || /^HTTP 5\d\d$/.test(text);
}

export async function claimAndCleanupItem(id: string, reason: string, opts?: CleanupOptions) {
    if (sessionVerificationRequired()) return;
    const clock = captureClockOperation();
    if (!clock.current()) return;
    if (!firebaseState.db || !id || !/^[a-zA-Z0-9_-]+$/.test(id) || cleanupInFlight.has(id)) return;
    if (rowOperationActive(dataState.scanHistory.find(item => item.id === id))) return;
    if (reason === 'close' && collectedSettleHeld(id)) return;
    let journalFull = false;
    try { journalFull = cleanupInFlight.size + readCleanupJournal().length >= CLEANUP_JOURNAL_MAX; } catch (journalErr) {}
    if (journalFull) return;
    const cleanupMode = reason === 'close' ? getShopZtoTrashMode() : getManualZtoTrashMode();
    if (!cleanupMode) return;
    const operation = beginCleanupOperation(id);
    const generationOwner = captureTrashGenerationOwner();
    const cleanupDb = firebaseState.db;
    const cleanupGeneration = firebaseState.authGeneration;
    const cleanupIsCurrent = () => trashGenerationOwnerCurrent(generationOwner) && firebaseState.db === cleanupDb && firebaseState.authGeneration === cleanupGeneration;
    const noteCleanupSessionSwitch = (step: string, trashId: string | null | undefined) => {
        if (trashId && operation) { try { patchCleanupJournalEntry(trashId, { switchReported: true }, preparedEntry?.trashItem, operation.scope); } catch (journalErr) {} }
        if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Cleanup stopped after a database switch'), { zone: 'money', context: 'claimAndCleanupItem session switch ' + step, itemId: id, reason });
    };

    let claimedWhole: ClaimedParcel | null = null;
    let claimedPartial: ClaimedParcel | null = null;
    const forced = reason === 'abandon' && opts && Array.isArray(opts.codes) ? new Set(opts.codes) : null;
    const forcedAt = forced && opts?.returnedAt instanceof Map ? opts.returnedAt : null;
    const held = reason === 'abandon' && !forced && opts && Array.isArray(opts.hold) ? new Set(opts.hold) : null;
    const trashClaim = beginTrashClaim(id);
    const claimToken = trashClaim.token;
    let claimPhase = true;
    const collectedReady = new Map<string | undefined, string>();
    const collectedBasis = (item: CleanupRow, barcode: CleanupBarcode) => JSON.stringify([item?.scanDate, item?.createdAt ?? 0, barcode?.code, barcode?.createdAt ?? 0,
        barcode?.scanIntent ?? null, barcode?.restoredAt ?? null, barcode?.closedAt ?? null, barcode?.cod, barcode?.dod, barcode?.isClosed, barcode?.isDeducted ?? false]);
    const collectedAllows = (item: CleanupRow, barcode: CleanupBarcode) => reason !== 'close' || cleanupMode !== 'palm' || collectedReady.get(barcode?.code) === collectedBasis(item, barcode);
    const claimedNow = (): ClaimedParcel | null => claimedWhole || claimedPartial;
    const claimable = (b: CleanupBarcode) => (claimPhase ? !trashClaimHeldByOther(b, claimToken, getServerNow()) : trashClaimOwned(b, claimToken, getServerNow()));
    const cleanupUpdater = (currentItem: ParcelRow | null): ParcelRow | null | undefined => {
        claimedWhole = null;
        claimedPartial = null;
        if (!clock.current()) return;
        const bounds = getServerClockBounds();
        if (!bounds) return;
        const ageNow = bounds.lowerMs;
        if (!currentItem) return currentItem;
        if (rowOperationActive(currentItem)) return;
        if (currentItem.clearClaim) return currentItem;
        if (itemHasRestoreMarkers(currentItem)) return;
        normalizeBarcodesOf(currentItem);
        const ts = currentItem.createdAt || parseTimestampFromId(id) || getServerNow();

        if (reason === 'abandon') {
            if (currentItem.isClosed || (!forced && (ageNow - ts) <= ABANDON_AGE_MS)) return currentItem;

            if (currentItem.barcodes && Array.isArray(currentItem.barcodes) && currentItem.barcodes.length) {
                const staleOpen = currentItem.barcodes.filter(b => (forced
                    ? !!b && !b.isClosed && forced.has(b.code) && (!forcedAt || barcodeReturnCounts(b, currentItem.createdAt, forcedAt.get(b.code)))
                    : barcodeAbandonIsRipe(b, ts, ageNow, barcodeHoldMs(currentItem, b)) && !(held && held.has(b.code))) && claimable(b));
                const staleSet = new Set(staleOpen);
                const stillActive = currentItem.barcodes.filter(b => !staleSet.has(b));
                if (staleOpen.length === 0) return currentItem;

                if (stillActive.length === 0) {
                    claimedWhole = currentItem as ClaimedParcel;
                    return null;
                }

                claimedPartial = { ...currentItem, barcodes: staleOpen };
                const updated = { ...currentItem, barcodes: stillActive };
                updated.count = stillActive.length;
                recalcItemMoneyFromBarcodes(updated);
                updated.barcode = stillActive[0].code;
                return settleRowCloseState(updated, getServerNow);
            }

            return currentItem;
        } else {
            if (currentItem.barcodes && Array.isArray(currentItem.barcodes) && currentItem.barcodes.length) {
                const ripeClosed = currentItem.barcodes.filter(b => barcodeCloseIsRipe(b, ageNow, cleanupMode) && claimable(b) && collectedAllows(currentItem, b));
                if (ripeClosed.length === 0) return undefined;

                const keptBarcodes = currentItem.barcodes.filter(b => !ripeClosed.includes(b));
                if (keptBarcodes.length === 0) {
                    claimedWhole = currentItem as ClaimedParcel;
                    return null;
                }

                claimedPartial = { ...currentItem, barcodes: ripeClosed };
                const updated = { ...currentItem, barcodes: keptBarcodes };
                updated.count = keptBarcodes.length;
                recalcItemMoneyFromBarcodes(updated);
                updated.barcode = keptBarcodes[0].code;
                return settleRowCloseState(updated, getServerNow);
            }

            return currentItem;
        }
    };
    let plannedSource: ParcelRow | null = null;
    let plannedSelection: ParcelRow | null = null;
    let preparedEntry: CleanupJournalEntry | null = null;
    let pendingCleanup = false;
    let cleanupFinishing = false;
    let claimSent = false;
    const releasePreparedClaim = () => releaseCleanupOperation(null, operation);
    let movedCodes: (string | undefined)[] = [];
    const settleClaim = trashClaim.settle;
    const durableCleanupUpdater: CleanupUpdater = (currentItem) => {
        movedCodes = [];
        claimedWhole = null;
        claimedPartial = null;
        if (!cleanupIsCurrent()) { noteCleanupSessionSwitch('claim', preparedEntry && preparedEntry.trashItem.id); return; }
        if (!clock.current()) return;
        if ((reason === 'close' ? getShopZtoTrashMode() : getManualZtoTrashMode()) !== cleanupMode) return;
        if (!cleanupAdmissionMatches(plannedSource, currentItem)) { claimedWhole = null; claimedPartial = null; return; }
        claimPhase = false;
        let next = cleanupUpdater(currentItem);
        const claimed = claimedNow();
        if (claimed) {
            if (!cleanupAdmissionMatches(plannedSelection, claimed)) { claimedWhole = null; claimedPartial = null; return; }
            barcodeEntriesOf(claimed.barcodes).forEach(({ barcode }) => { movedCodes.push(barcode.code); stripTrashClaim(barcode); });
        }
        const kept = next === undefined ? currentItem : next;
        const ours = kept ? barcodeEntriesOf(kept.barcodes).filter(({ barcode }) => barcode && barcode.trashClaim === claimToken) : [];
        if (ours.length) {
            ours.forEach(({ barcode }) => stripTrashClaim(barcode));
            if (next === undefined) next = currentItem;
        }
        return next;
    };
    durableCleanupUpdater.txOutcomeWitness = (server) => (barcodeEntriesOf(server && server.barcodes)
        .some(({ barcode }) => barcode && barcode.trashClaim === claimToken && movedCodes.includes(barcode.code)) ? 'not-applied' : 'applied');
    const finishCleanup = async (result: BackendTransactionResult<ParcelRow>) => {
        if (!result.committed || (!claimedWhole && !claimedPartial)) {
            if (!cleanupIsCurrent()) return;
            if (preparedEntry) clearCleanupJournalEntry(preparedEntry.trashItem.id, preparedEntry.trashItem);
            return;
        }
        if (!cleanupIsCurrent()) {
            noteCleanupSessionSwitch('claim', preparedEntry && preparedEntry.trashItem.id);
            return;
        }

        let trashItem: ClaimedTrash;
        let revenuePending = false;
        let revenueScanDate = '';
        let revenueCod: number | undefined = 0, revenueDod: number | undefined = 0, revenueCount = 0;
        if (claimedPartial) {
            const partialIsPickup = reason !== 'abandon';
            trashItem = { ...claimedPartial, id: cleanupPartialTrashId(id, reason, claimedPartial) };
            trashItem.barcodes = trashItem.barcodes.map(b => partialIsPickup ? ({ ...b, isFromDeletion: true }) : ({ ...b,
                cod: Math.round((parseFloat(b.cod) || 0) * 100) / 100,
                dod: Math.round((parseFloat(b.dod) || 0) * 100) / 100,
                isDeducted: false, isFromDeletion: false }));
            trashItem.count = trashItem.barcodes.length;
            recalcItemMoneyFromBarcodes(trashItem);
            trashItem.barcode = trashItem.barcodes[0].code;
            trashItem.deletedAt = getServerNow();
            if (partialIsPickup) {
                trashItem.isClosed = true;
                trashItem.closedAt = trashItem.barcodes.reduce((latest, b) => Math.max(latest, parseFloat(b.closedAt) || 0), 0) || getServerNow();
                trashItem.isFromDeletion = true;
                trashItem.trashReason = 'pickup';
            } else {
                trashItem.isClosed = false;
                delete trashItem.closedAt;
                trashItem.isFromDeletion = false;
                trashItem.trashReason = 'returned';
                revenueScanDate = cleanupScanDateOf(trashItem);
                revenueCod = trashItem.cod;
                revenueDod = trashItem.dod;
                revenueCount = trashItem.count;
                revenuePending = true;
            }
        } else {
            trashItem = { ...claimedWhole, id } as ClaimedTrash;
            trashItem.deletedAt = getServerNow();

            if (reason === 'abandon') {
                trashItem.isFromDeletion = false;
                trashItem.trashReason = 'returned';
                trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b,
                    cod: Math.round((parseFloat(b.cod) || 0) * 100) / 100,
                    dod: Math.round((parseFloat(b.dod) || 0) * 100) / 100,
                    isDeducted: false, isFromDeletion: false }));
                recalcItemMoneyFromBarcodes(trashItem);
                revenueScanDate = cleanupScanDateOf(trashItem);
                revenueCod = Math.round((parseFloat(trashItem.cod) || 0) * 100) / 100;
                revenueDod = Math.round((parseFloat(trashItem.dod) || 0) * 100) / 100;
                revenueCount = trashItem.barcodes.length;
                revenuePending = true;
            } else {
                trashItem.isFromDeletion = true;
                trashItem.trashReason = 'pickup';
                trashItem.barcodes = trashItem.barcodes.map(b => ({ ...b, isFromDeletion: true }));
            }
        }

        stripHistoryOnlyMarkers(trashItem);
        if (preparedEntry) { trashItem.id = preparedEntry.trashItem.id; trashItem.deletedAt = preparedEntry.trashItem.deletedAt; trashItem.trashGeneration = preparedEntry.trashItem.trashGeneration; }
        stampTrashPolicy(trashItem, preparedEntry?.trashItem.trashMode || cleanupMode);

        try { markCleanupJournalLive(trashItem.id, operation); } catch (liveErr) {}
        try {
            noteCleanupJournalEntry({
                id: id,
                reason: reason,
                ...(preparedEntry?.journalId ? { journalId: preparedEntry.journalId } : {}),
                journalAt: getServerNow(),
                stage: CLEANUP_STAGE_SLOT,
                trashItem: trashItem,
                revenue: revenuePending ? { scanDate: revenueScanDate, cod: revenueCod, dod: revenueDod, count: revenueCount } : null,
                ...(preparedEntry && Number.isSafeInteger(preparedEntry.pickupResetEpoch) ? { pickupDate: preparedEntry.pickupDate, pickupResetEpoch: preparedEntry.pickupResetEpoch, pickupUid: preparedEntry.pickupUid } : {})
            });
        } catch (journalErr) {
            console.error('Cleanup journal write failed', journalErr);
        }

        try {
            dataState.deletedItems.unshift(trashItem);
            let trashSaved = false;
            let trashElsewhere = false;
            const trashSend = trashSendTracker();
            const writeTrash = () => (cleanupIsCurrent() ? trashSend.claim(claimCleanupTrashSlot(trashItem, false, operation, generationOwner)) : Promise.reject(Object.assign(new Error('Cleanup session changed'), { noRetry: true })))
                .then((claimed) => { trashElsewhere = !claimed; });
            await notifyIfSlow(retryAsync(writeTrash, 4, 1500, captureConnectionOperation()),
                TRASH_WRITE_SLOW_NOTICE_MS,
                "⏳ បណ្តាញឆ្លើយមិនចេញ — កំពុងរក្សាទុកការសម្អាតស្វ័យប្រវត្តិ… សូមកុំបិទ App។", TRASH_WRITE_SLOW_NOTICE_MS * 4).then(() => {
                trashSaved = true;
            }).catch(async (trashErr: CleanupFailure) => {
                const staleIdx = dataState.deletedItems.findIndex(i => i.id === trashItem.id);
                if (staleIdx !== -1) dataState.deletedItems.splice(staleIdx, 1);
                console.error('Trash write permanently failed for automatic cleanup of', id, trashErr);
                if (!cleanupIsCurrent()) {
                    noteCleanupSessionSwitch('trash', trashItem.id);
                    return;
                }
                if (trashSend.holds(trashErr)) {
                    if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Cleanup trash held after the history row was deleted'), { zone: 'money', context: 'claimAndCleanupItem trash held', itemId: id, reason, cause: trashErr?.message });
                    showToast('⏳ ការសម្អាតកំពុងរង់ចាំការផ្ទៀងជំនាន់ធុងសំរាម។');
                    return;
                }
                if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(trashErr, { zone: 'money', context: 'claimAndCleanupItem trash write failed after retries', itemId: id, reason });

                try {
                    await restoreClaimedItemToScanHistory(id, claimedWhole, claimedPartial);
                    try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) {}
                } catch (restoreErr) {
                    if (awaitReturnedItem(restoreErr as CleanupFailure, trashItem, cleanupIsCurrent, () => {}, 'claimAndCleanupItem')) return;
                    console.error('Failed to restore item to scan history after trash write failure for', id, restoreErr);
                    if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(restoreErr, { zone: 'money', context: 'claimAndCleanupItem restore-after-trash-failure also failed', itemId: id, reason });
                    showToast('⚠️ បញ្ហាធ្ងន់ធ្ងរ៖ ទិន្នន័យកញ្ចប់ ' + id + ' អាចនឹងបាត់! សូមប្រាប់ Admin ត្រួតពិនិត្យភ្លាមៗ');
                }
            });
            if (!trashSaved) return;
            if (!cleanupIsCurrent()) {
                noteCleanupSessionSwitch('trash', trashItem.id);
                return;
            }
            if (trashElsewhere) {
                const dupIdx = dataState.deletedItems.findIndex(i => i.id === trashItem.id);
                if (dupIdx !== -1) dataState.deletedItems.splice(dupIdx, 1);
                try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) {}
                return;
            }
            if (!revenuePending) {
                try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) {}
                return;
            }
            const revenue = { scanDate: revenueScanDate, cod: revenueCod, dod: revenueDod, count: revenueCount };
            const deduction = await deductCleanupRevenue(id, trashItem, revenue);
            if (deduction === 'stale' || !cleanupIsCurrent()) {
                noteCleanupSessionSwitch('ledger', trashItem.id);
                return;
            }
            if (deduction === 'deducted') {
                try { markCleanupJournalStage(trashItem.id, CLEANUP_STAGE_FLIP, trashItem); } catch (journalErr) {}
                const settled = await settleCleanupDeduction(id, trashItem, revenue, false);
                if (!settled) return;
            } else {
                if (deduction === 'unread') console.warn('Automatic cleanup ledger read deferred until the network returns', id);
                else if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(new Error('Automatic cleanup revenue awaits confirmation'), { zone: 'money', context: 'claimAndCleanupItem ledger ' + deduction, itemId: id, reason });
                showToast('⏳ ការសម្អាតបានរក្សាទុក — ស្ថិតិប្រាក់នឹង Sync ស្វ័យប្រវត្តិ។');
                return;
            }
            try { clearCleanupJournalEntry(trashItem.id, trashItem); } catch (journalErr) {}
        } finally {
            try { releaseCleanupOperation(null, operation); } catch (liveErr) {}
        }
    };
    const finishDurableCleanup = async (result: BackendTransactionResult<ParcelRow>) => {
        cleanupFinishing = true;
        settleClaim(!!(result && result.committed));
        try { return await finishCleanup(result); } finally { releasePreparedClaim(); }
    };
    try {
        if (reason === 'close' && cleanupMode === 'palm') {
            if (!generationOwner || !cleanupClockIsTrustworthy()) return;
            const source = await readRestoreServerNode(generationOwner.sdk, cleanupDb, `zoew_scan_history_cod_dod/${id}`);
            if (!cleanupIsCurrent() || !source || rowOperationActive(source)) return;
            const bounds = getServerClockBounds();
            if (!bounds) return;
            const cutoff = collectedRetentionCutoffKey(bounds.lowerMs);
            await dbOp(Promise.all(barcodeEntriesOf(source.barcodes).map(async ({ barcode }) => {
                if (!barcodeCloseIsRipe(barcode, bounds.lowerMs, cleanupMode)) return;
                const day = collectedDayOfStamp(barcode.closedAt), key = pickupBarcodeKey(barcode.code);
                if (!day || !key) return;
                const basis = collectedBasis(source, barcode);
                if (day < cutoff) { collectedReady.set(barcode.code, basis); return; }
                const actual = await readRestoreServerNode(generationOwner.sdk, cleanupDb, `zoew_daily_collected_cod_dod/${day}/${key}`);
                const expected = collectedMarkValueOf(barcode);
                if (cleanupIsCurrent() && actual && typeof actual === 'object' && !Array.isArray(actual)
                    && Object.keys(actual).length === 2 && actual.c === expected.c && actual.d === expected.d) collectedReady.set(barcode.code, basis);
            })));
            if (!cleanupIsCurrent() || !collectedReady.size) return;
        }
        if (!clock.current()) return;
        await trashClaim.start();
        if (!clock.current()) return;
        claimSent = true;
        const claim = await claimTrashBarcodes(id, claimToken, (item) => {
            if ((reason === 'close' ? getShopZtoTrashMode() : getManualZtoTrashMode()) !== cleanupMode) return [];
            claimPhase = true;
            cleanupUpdater(JSON.parse(JSON.stringify(item)));
            const target = claimedNow();
            claimedWhole = null;
            claimedPartial = null;
            return target ? barcodeEntriesOf(target.barcodes).map(({ barcode }) => barcode.code) : [];
        });
        if (claim.state !== 'claimed' || !cleanupIsCurrent() || !clock.current()) {
            if (claim.state === 'none' || claim.state === 'idle' || claim.state === 'busy') await settleClaim(true);
            return;
        }
        if (!claim.source || !generationOwner) return;
        plannedSource = cloneRestoreItem(claim.source);
        claimPhase = false;
        cleanupUpdater(cloneRestoreItem(plannedSource));
        plannedSelection = cloneRestoreItem(claimedNow());
        if (!plannedSelection) return;
        const plannedId = claimedPartial ? cleanupPartialTrashId(id, reason, claimedPartial) : id;
        const plannedReason = reason === 'abandon' ? 'returned' : reason === 'remove' ? 'remove' : 'pickup';
        if (!await prepareCleanupTrashGeneration({ ...plannedSelection, id: plannedId, trashReason: plannedReason }, operation, generationOwner) || !cleanupIsCurrent() || !clock.current()) return;
        preparedEntry = prepareCleanupClaim(id, reason, claimedWhole, claimedPartial, cleanupMode, operation);
        const claimSdk = firebaseState.fb;
        if (!claimSdk || !cleanupDb) throw new TypeError('CLEANUP_CLAIM_BACKEND_MISSING');
        const cleanupTx = claimSdk.runTransaction(claimSdk.ref<ParcelRow>(cleanupDb, `zoew_scan_history_cod_dod/${id}`), durableCleanupUpdater);
        let result;
        try {
            result = await dbOp(cleanupTx);
        } catch (txError) {
            if (dbOpStalled(txError)) {
                pendingCleanup = true;
                armLateCommit(cleanupTx, finishDurableCleanup, (lateErr: CleanupFailure, lateResult?: { committed?: boolean } | null) => {
                    if ((lateErr && lateErr.txOutcome === 'not-applied' || !lateErr && lateResult?.committed === false) && preparedEntry && cleanupIsCurrent()) clearCleanupJournalEntry(preparedEntry.trashItem.id, preparedEntry.trashItem);
                    settleClaim(false);
                    releasePreparedClaim();
                }, 'claimAndCleanupItem ' + reason);
                return;
            }
            throw txError;
        }
        await settleLockWithin(finishDurableCleanup(result), LOCK_STALL_RELEASE_MS, 'claimAndCleanupItem ' + reason);
    } catch (e) {
        const failure = e as CleanupFailure;
        if (failure && failure.txOutcome === 'not-applied') {
            if (preparedEntry && cleanupIsCurrent()) clearCleanupJournalEntry(preparedEntry.trashItem.id, preparedEntry.trashItem);
            console.warn('Automatic cleanup transaction was not applied (disconnect) for', id);
        } else if (!claimSent) {
            console.warn('Automatic cleanup stopped before any write for', id, e);
            if (window.ZoeErrors && ZoeErrors && !cleanupReadFailureTransient(failure)) ZoeErrors.capture(e, { zone: 'data', context: 'Automatic cleanup stopped before any write' });
        } else {
            console.error('Automatic cleanup transaction failed for', id, e);
            if (window.ZoeErrors && ZoeErrors) ZoeErrors.capture(e, { zone: 'money', context: 'Automatic cleanup transaction failed for' });
        }
    } finally {
        releaseCleanupOperation(id, operation, true);
        if (!pendingCleanup) await settleClaim(false);
        if (!pendingCleanup && !cleanupFinishing) releasePreparedClaim();
    }
}

let deletedCleanupOwner: PurgeOwner | null = null;
let deletedCleanupCursor: { owner: PurgeOwner; id: string | null } | null = null;
export const PURGE_DEDUCTION_RETRY_MS = 10 * 60 * 1000;
export const PURGE_DEDUCTION_RETRY_MAX_MS = 6 * 60 * 60 * 1000;
export const purgeDeductionWaits = new Map<string, { owner: PurgeOwner; at: number; gap: number; reported: boolean }>();
const TRASH_PURGE_ROW_MAX_MS = 90000;
const PURGE_HOLD_NOTICE_MS = 30000;
const purgeHolds = new Map<string, { owner: PurgeOwner; since: number; at: number; gap: number }>();

function purgeDeductionWaitKey(item: Pick<DeletedParcelRow, 'id' | 'deletedAt'>) {
    return item.id + '|' + item.deletedAt;
}

function samePurgeOwner(left: PurgeOwner | null | undefined, right: PurgeOwner | null | undefined) {
    return !!left && !!right && left.db === right.db && left.sdk === right.sdk && left.generation === right.generation && left.uid === right.uid && left.scope === right.scope;
}

function notePurgeDeductionWait(owner: PurgeOwner, item: DeletedParcelRow, state: string) {
    const key = purgeDeductionWaitKey(item);
    const prior = purgeDeductionWaits.get(key);
    const same = !!prior && samePurgeOwner(prior.owner, owner);
    const gap = same ? Math.min(prior.gap * 2, PURGE_DEDUCTION_RETRY_MAX_MS) : PURGE_DEDUCTION_RETRY_MS;
    const wait = { owner, at: Date.now(), gap, reported: same && prior.reported };
    purgeDeductionWaits.set(key, wait);
    if (wait.reported) return;
    wait.reported = true;
    if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Trash purge waits for its deduction'), { zone: 'money', context: 'settlePurgeDeduction', itemId: item.id, state: String(state) });
}

export async function settlePurgeDeduction(candidate: PurgeCandidate | null | undefined, owner: PurgeOwner, current: CleanupCurrent): Promise<string | null> {
    const id = candidate && candidate.id;
    const local = candidate && candidate.source;
    if (!local || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !current()) return null;
    if (local.trashReason !== 'returned' && local.trashReason !== 'remove') return null;
    const wait = purgeDeductionWaits.get(purgeDeductionWaitKey(local));
    if (wait && samePurgeOwner(wait.owner, owner) && elapsedSince(wait.at) < wait.gap) return null;
    let journaled = true;
    try { journaled = cleanupJournalLive.has(id) || readCleanupJournal().some(entry => entry.trashItem.id === id); } catch (journalError) {}
    if (journaled) return null;
    let item;
    try { item = await readRestoreServerNode(owner.sdk as BackendSdk, owner.db as BackendDatabase, `zoew_recently_deleted_cod_dod/${id}`); } catch (readError) { return null; }
    if (!current() || !item || typeof item !== 'object' || item.deletedAt !== local.deletedAt || item.trashReason !== local.trashReason
        || !Number.isSafeInteger(item.deletedAt) || item.deletedAt <= 0 || !((getServerClockBounds()?.lowerMs ?? NaN) - item.deletedAt > trashRetentionMs(item))
        || item.restoreClaim || itemHasRestoreMarkers(item) || item.clearClaim || rowOperationActive(item)) return null;
    const owedBarcodes = barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode).filter(barcode => barcode && barcode.isDeducted !== true);
    if (!owedBarcodes.length) return null;
    const owed: Pick<DeletedParcelRow, 'barcodes' | 'cod' | 'dod' | 'price' | 'count'> = { barcodes: owedBarcodes, count: owedBarcodes.length };
    recalcItemMoneyFromBarcodes(owed);
    const rev = { scanDate: cleanupScanDateOf(item), cod: owed.cod, dod: owed.dod, count: owed.count };
    if (typeof rev.scanDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(rev.scanDate)) { notePurgeDeductionWait(owner, item, 'day'); return null; }
    const state = await deductCleanupLedgerKeyed({ ...item, id }, rev, null);
    if (!current()) return null;
    if (state !== 'deducted') { notePurgeDeductionWait(owner, item, state); return null; }
    return rev.scanDate;
}

export function notePurgeDeductionHeld(owner: PurgeOwner, item: DeletedParcelRow) {
    notePurgeDeductionWait(owner, item, 'held');
}

function holdTrashPurge(owner: PurgeOwner, item: DeletedParcelRow) {
    const key = purgeDeductionWaitKey(item);
    const known = purgeHolds.get(key);
    const hold = known || { owner, since: Date.now(), at: 0, gap: 0 };
    if (!known) purgeHolds.set(key, hold);
    if (elapsedSince(hold.since) < PURGE_HOLD_NOTICE_MS) return;
    const told = [...purgeHolds.values()].some(other => other.gap);
    hold.at = Date.now();
    hold.gap = Math.min(hold.gap * 2 || PURGE_DEDUCTION_RETRY_MS, PURGE_DEDUCTION_RETRY_MAX_MS);
    if (!told) showToast('⏳ ធុងសំរាមចាស់ខ្លះមិនទាន់បានផ្ទៀងការលុប។ ទិន្នន័យនៅរង់ចាំ Sync។');
}

function deletedCleanupCurrent(owner: PurgeOwner | null | undefined) {
    return !!owner && owner.db === firebaseState.db && owner.sdk === firebaseState.fb && owner.generation === firebaseState.authGeneration
        && owner.uid === firebaseState.auth?.currentUser?.uid && owner.scope === liveShopScope();
}

export async function runAutomaticDeletedCleanup() {
    if (sessionVerificationRequired()) return;
    const clock = captureClockOperation();
    if (deletedCleanupOwner && !deletedCleanupCurrent(deletedCleanupOwner)) { deletedCleanupOwner = null; dataState.deletedCleanupInFlight = false; }
    if (dataState.deletedCleanupInFlight) return;
    if (!cleanupClockIsTrustworthy()) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const currentTime = bounds.lowerMs;
    if (!Number.isFinite(currentTime)) return;
    const candidates: PurgeCandidate[] = [];

    dataState.deletedItems.forEach(item => {
        if (!item || !item.id) return;
        const deletedTime = item.deletedAt || currentTime;
        if (currentTime - deletedTime <= trashRetentionMs(item)) return;
        let staleClaim = false;
        if (item.restoreClaim) {
            if (item.restoreBlocked === true || isActiveRestoreClaim(item.restoreClaim)) return;
            if (activeRestoreClaims.has(item.id)) return;
            staleClaim = true;
        }
        candidates.push({ id: item.id, source: JSON.parse(JSON.stringify(item)), staleClaim });
    });

    if (!candidates.length) return;

    const owner = { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration,
        uid: firebaseState.auth?.currentUser?.uid, scope: liveShopScope() };
    const keys = new Set(candidates.map(candidate => purgeDeductionWaitKey(candidate.source)));
    [...purgeHolds].forEach(([key, hold]) => { if (!keys.has(key) || !samePurgeOwner(hold.owner, owner)) purgeHolds.delete(key); });
    const due = candidates.filter(candidate => {
        const hold = purgeHolds.get(purgeDeductionWaitKey(candidate.source));
        return !hold || elapsedSince(hold.at) >= hold.gap;
    });
    if (!due.length) return;

    dataState.deletedCleanupInFlight = true;
    deletedCleanupOwner = owner;
    const current = () => deletedCleanupOwner === owner && deletedCleanupCurrent(owner)
        && clock.current() && cleanupClockIsTrustworthy() && getServerClockBounds() !== null;
    if (!deletedCleanupCursor || !deletedCleanupCurrent(deletedCleanupCursor.owner)) deletedCleanupCursor = { owner, id: null };
    const cursor = deletedCleanupCursor;
    const last = due.findIndex(candidate => candidate.id === cursor.id);
    if (last >= 0) due.push(...due.splice(0, last + 1));
    const startedAt = performance.now();
    try {
        for (const candidate of due) {
            if (!current() || sessionVerificationRequired() || performance.now() - startedAt >= DB_OP_TIMEOUT_MS) return;
            cursor.id = candidate.id;
            const candidateCurrent = () => current() && (getServerClockBounds()?.lowerMs ?? NaN) - Number(candidate.source.deletedAt) > trashRetentionMs(candidate.source);
            if (!candidateCurrent()) continue;
            let done: boolean | null = false;
            try {
                done = await withTimeout(Promise.resolve().then(async () => {
                    if (candidate.staleClaim && !await releaseStaleRestoreClaimForPurge(candidate.id, candidateCurrent)) return false;
                    if (!current() || sessionVerificationRequired()) return null;
                    const purged = await purgeTrashWithRegistry(candidate.source, candidateCurrent);
                    if (purged !== null || !current() || !await settlePurgeDeduction(candidate, owner, candidateCurrent) || !current()) return purged;
                    const settled = await purgeTrashWithRegistry(candidate.source, candidateCurrent);
                    if (settled === null && current()) notePurgeDeductionHeld(owner, candidate.source);
                    else if (settled) purgeDeductionWaits.delete(purgeDeductionWaitKey(candidate.source));
                    return settled;
                }), TRASH_PURGE_ROW_MAX_MS, 'Trash purge stalled');
            } catch (error) {}
            if (!current()) return;
            if (done === false) holdTrashPurge(owner, candidate.source);
            if (!done) continue;
            const captured = JSON.stringify(candidate.source);
            dataState.deletedItems = dataState.deletedItems.filter(item => item.id !== candidate.id || JSON.stringify(item) !== captured);
        }
    } finally {
        if (deletedCleanupOwner === owner) { deletedCleanupOwner = null; dataState.deletedCleanupInFlight = false; }
    }
}

export function runScheduledCleanup() {
    if (!firebaseState.db || !firebaseState.isDatabaseInitialized || firebaseState.dbListenersFailed) return;
    if (typeof ztoState.ztoListSyncInFlight === 'boolean' && ztoState.ztoListSyncInFlight) return;
    flushPendingRegistryReleases();
    runAutomaticCleanupRules(CLEANUP_SWEEP_BATCH);
    runAutomaticDeletedCleanup();
    runCleanupLedgerKeySweep();
    runAutomaticCollectedCleanup();
    resumePickupIntents();
    void runEvidenceRetentionSweep();
    const claimsDb = firebaseState.db;
    void sweepScanRowClaims(firebaseState.fb, claimsDb, () => cleanupClockIsTrustworthy() && !shopScopePending() && firebaseState.db === claimsDb).catch(() => {});
}
