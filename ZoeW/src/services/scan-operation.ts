import { dataState, firebaseState } from '../core/state';
import { appLocalStore } from '../core/storage';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { getFormattedClockTime } from '../core/timezone';
import { applyBarcodeCloseState, barcodeEntriesOf, barcodeSignIdentity, generateUniqueId, itemHasRestoreMarkers, normalizeBarcodesOf, recalcItemMoneyFromBarcodes } from '../domain/barcode';
import { ledgerLatestMonths, ledgerOpRing, ledgerTokenSeen } from '../domain/ledger';
import { trashSourceUnconsumed, TRASH_CONSUMPTIONS_ROOT } from '../domain/trash-generation';
import { collectedDayOfStamp, collectedRetentionCutoffKey, reconcileCollectedHistory } from '../domain/collected';
import { getPickupPhoneKey, pickupBarcodeKey } from '../domain/pickup-marks';
import { capturePickupContext, commitPickupMarks } from '../domain/pickup-day';
import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds } from '../core/clock';
import { SCAN_LEDGER_MAX_MONEY, SCAN_OPERATIONS_ROOT, SCAN_PENDING_ROOT, scanLedgerIncrementSafe, scanOperationSame, scanOperationValid, scanPendingMatches, scanStoredMoney, scanRegistryOwned, scanRegistryOwner, type ScanOperation } from '../domain/scan-protocol';
import { createScanEvidenceJournal, type ScanEvidencePayload, type ScanEvidenceRecord } from './scan-evidence';
import { finishPendingScan, notePendingScan, pendingScanIsCurrent, pendingScanIsLive, pendingScanScope, releasePendingScan, retainedPendingScans, SCAN_EVIDENCE_LOCK_PREFIX, warnPendingScans, withIdleScanEvidence, type PendingScanHandle } from './scan-pending';
import { scanImportProofValid, SCAN_IMPORT_CACHE_TTL_MS, type ScanImportBinding } from './scan-import-proof';
import { rowOperationActive } from './row-operation-lock';
import { releaseScanRowClaim, resolveScanRowTarget, scanRowClaimKey, SCAN_ROW_LOOKS_MAX, settledScanRow, takeScanRowClaim, type ScanRowClaim } from './scan-row-claim';
import { dbOp, DB_OP_TIMEOUT_MS, withTimeout } from './network';
import { EVIDENCE_RETENTION_MS } from './evidence-retention';
import { nativeRecoveryRound, nativeScanUnsent } from './native-write-recovery';
import { readRestoreServerNode } from './server-node';
import { refreshCurrentHistoryView, returnCancelledScan, persistZtoImportVerdict, tellMoneyOutcome } from '../core/app-calls';
import type { BackendDatabase, BackendScanCommitItem, BackendScanCommitItemResult, BackendScanCommitResult, BackendSdk, BackendUpdater, CaughtFailure } from './backend-types';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { LedgerBucketView, LedgerTotals } from '../domain/statistics';
import type { LedgerMap } from '../domain/ledger';
import { barcodeRegistryKey } from '../domain/barcode-key';
import { quietFailure, quietly } from '../core/quiet';
import { failureOf, fieldsOf, isRecord, must } from '../core/check';
import { parcelRowOf } from '../domain/parcel-row';

type RecoveryOwner = { db: BackendDatabase; sdk: BackendSdk; auth: number; scope: string; active: boolean; again?: boolean };
type HeldRow = DeletedParcelRow | null | undefined;
type HeldBarcode = ParcelBarcode | null | undefined;
type ScanHolder = { id: string; item: DeletedParcelRow; barcode: ParcelBarcode; trash: boolean; consumed?: unknown };
export type ScanImportReport = Pick<BackendScanCommitItemResult, 'collectedSaved' | 'pickupSaved' | 'itemId' | 'scanDate'> & { barcode?: ParcelBarcode };
type Settled = { value?: unknown; error?: unknown };
type ScanMonthUpdater = ((current: LedgerMap | null) => LedgerMap | null | undefined) & { txOutcomeWitness?: (value: LedgerMap | null) => 'applied' | null };
type StagedRow = ParcelRow & { barcodes: ParcelBarcode[] };
type RetainedScan = ReturnType<typeof retainedPendingScans>[number];

const activeScans = new Map<string, PendingScanHandle>();
const freshScanAdmissions = new WeakSet<PendingScanHandle>();
const claimedScanHandles = new WeakSet<PendingScanHandle>();
const liveImportCollected = new WeakMap<PendingScanHandle, ScanOperation>();
const originalScanHandles = new WeakSet<PendingScanHandle>();
const unsentScans = new Set<string>();
let recoveryOwner: RecoveryOwner | null = null;
export const SCAN_IMPORT_PICKUP_TRIES_MAX = 8;
export const SCAN_EVIDENCE_DROP_CODES_MAX = 20;
let recoveryCursor: (RecoveryOwner & { id: string | null }) | null = null;
const recoveryAttempts = new Map<string, { handle: PendingScanHandle; promise: Promise<void> }>();
const attemptOutcomes = new Map<string, 'held' | 'retry'>();
const SCAN_EVIDENCE_EXIT_ATTEMPTS = 2;
export const SCAN_RECOVERY_AFTER_FAILURE_MS = 1000;

type MonthlyWaiter = { current: () => boolean; action: () => Promise<unknown>;
    resolve: (value: unknown) => void; reject: (error: unknown) => void; deadline: number; timer: ReturnType<typeof setTimeout> | undefined };
type MonthlyQueue = { active: MonthlyWaiter | null; waiting: MonthlyWaiter[] };
const monthlyQueues = new WeakMap<object, MonthlyQueue>();

export function monthlyRootMutation<T>(db: BackendDatabase, sdk: BackendSdk, current: () => boolean, action: () => Promise<T>): Promise<T> {
    if (sdk.__supabase) return Promise.resolve().then(() => {
        if (!current()) throw new Error('Monthly mutation owner changed');
        return action();
    });
    let queue = monthlyQueues.get(db);
    if (!queue) { queue = { active: null, waiting: [] }; monthlyQueues.set(db, queue); }
    const owner = queue;
    const drain = () => {
        if (owner.active) return;
        const next = owner.waiting.shift();
        if (!next) {
            if (monthlyQueues.get(db) === owner) monthlyQueues.delete(db);
            return;
        }
        if (performance.now() >= next.deadline || !next.current()) {
            clearTimeout(next.timer); next.reject(new Error('Monthly mutation wait expired or owner changed')); drain(); return;
        }
        owner.active = next;
        Promise.resolve().then(() => {
            if (!next.current()) throw new Error('Monthly mutation owner changed');
            return next.action();
        }).then(value => {
            if (!next.current()) throw new Error('Monthly mutation owner changed');
            next.resolve(value);
        }).catch(error => next.reject(error)).finally(() => {
            clearTimeout(next.timer);
            if (owner.active === next) owner.active = null;
            drain();
        });
    };
    return new Promise<T>((resolve, reject) => {
        const waiter: MonthlyWaiter = { current, action, resolve: resolve as MonthlyWaiter['resolve'], reject, deadline: performance.now() + DB_OP_TIMEOUT_MS, timer: undefined };
        waiter.timer = setTimeout(() => {
            const index = owner.waiting.indexOf(waiter);
            if (index >= 0) owner.waiting.splice(index, 1);
            reject(new Error('Monthly mutation timed out'));
            if (!owner.active) drain();
        }, DB_OP_TIMEOUT_MS);
        owner.waiting.push(waiter); drain();
    });
}

function scanMonthMutation<T>(handle: PendingScanHandle, operation: ScanOperation, action: () => Promise<T>): Promise<T> {
    return monthlyRootMutation(handle.db, handle.sdk, () => operationCurrent(handle, operation), action);
}

function operationOf(handle: PendingScanHandle): ScanOperation | null {
    const record = handle?.record;
    if (record?.v !== 2 || !pendingScanIsCurrent(handle)) return null;
    const actorUid = firebaseState.auth?.currentUser?.uid;
    const operation: ScanOperation = {
        v: 2, id: record.id, actorUid, scope: liveShopScope(), code: record.barcode, registryKey: barcodeRegistryKey(record.barcode),
        birth: record.createdAt, scanDate: record.scanDate, month: record.scanDate?.slice(0, 7), cod: record.cod, dod: record.dod,
        count: 1, monthToken: 'op_m' + record.id.slice(5), phase: 'admitted'
    } as ScanOperation;
    return scanOperationValid(operation) ? operation : null;
}

function operationCurrent(handle: PendingScanHandle, operation: ScanOperation) {
    return !shopScopePending() && pendingScanIsCurrent(handle) && operation.actorUid === firebaseState.auth?.currentUser?.uid && operation.scope === liveShopScope();
}

function scanMayStartEffect(handle: PendingScanHandle, operation: ScanOperation) {
    return operationCurrent(handle, operation) && handle.clock?.current() === true;
}

async function readOperationNode<T = unknown>(handle: PendingScanHandle, operation: ScanOperation, path: string): Promise<T | null> {
    if (!operationCurrent(handle, operation)) throw new Error('Scan operation owner changed');
    const value = await readRestoreServerNode<T>(handle.sdk, handle.db, path);
    if (!operationCurrent(handle, operation)) throw new Error('Scan operation owner changed');
    return value as T | null;
}

async function readOperationBarcodeRoots(handle: PendingScanHandle, operation: ScanOperation): Promise<Array<Record<string, DeletedParcelRow> | null>> {
    if (!operationCurrent(handle, operation)) throw new Error('Scan operation owner changed');
    if (typeof handle.sdk.findBarcodeHolders === 'function') {
        const found = await dbOp(handle.sdk.findBarcodeHolders(handle.db, operation.code));
        if (!operationCurrent(handle, operation)) throw new Error('Scan operation owner changed');
        if (Array.isArray(found) && found.length === 2) return found as Array<Record<string, DeletedParcelRow> | null>;
    }
    return await Promise.all(['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod'].map(path => readOperationNode<Record<string, DeletedParcelRow>>(handle, operation, path)));
}

function scanRefused(error: unknown) {
    return /permission[_ ]denied/i.test(String(failureOf(error).code || failureOf(error).message));
}

function scanHeld(handle: PendingScanHandle, definitive = true) {
    attemptOutcomes.set(handle.record.id, definitive ? 'held' : 'retry');
    try { notePendingScan(handle, 'hold'); } catch (e) { quietFailure('scan-operation', e); }
    return false;
}

function retainCommittedImportCollected(handle: PendingScanHandle, operation: ScanOperation) {
    notePendingScan(handle, 'collected-pending', operation.targetId);
    if (!pendingScanIsCurrent(handle)) return false;
    if (activeScans.get(operation.id) === handle && originalScanHandles.has(handle)) liveImportCollected.set(handle, operation);
    return true;
}

export async function importPickupEpoch(date: string) {
    try { return (await capturePickupContext(date)).epoch; }
    catch (e) { throw Object.assign(new Error('Pickup epoch unavailable'), { code: 'pickup_epoch_unavailable', noRetry: true }); }
}

async function settleImportPickup(handle: PendingScanHandle, operation: ScanOperation, readHolder: () => Promise<ScanHolder | null>) {
    const recorded = handle.record.pickupEpoch;
    const epoch = recorded === undefined ? 0 : recorded;
    const key = pickupBarcodeKey(operation.code);
    let triedAt: number | undefined;
    for (let attempt = 0; attempt < SCAN_IMPORT_PICKUP_TRIES_MAX; attempt++) {
        const context = await capturePickupContext(operation.scanDate);
        if (!operationCurrent(handle, operation)) return false;
        if (context.epoch !== epoch) return recorded !== undefined;
        if (context.revision === triedAt && !context.presentKeys.includes(key)) return false;
        const holder = await readHolder();
        if (!holder) return false;
        if (context.presentKeys.includes(key)) return true;
        triedAt = context.revision;
        await dbOp(commitPickupMarks(operation.scanDate, [{ key, phoneKey: getPickupPhoneKey(holder.item), closed: true }], false, true, undefined, context, true));
        if (!operationCurrent(handle, operation)) return false;
    }
    return false;
}

async function completeImportCollected(handle: PendingScanHandle, operation: ScanOperation, live: boolean, report?: ScanImportReport | null) {
    try {
        if (!pendingScanIsCurrent(handle) || live && (report?.collectedSaved !== true || report?.pickupSaved !== true)) return false;
        const matches = (item: { scanDate?: string | undefined } | null | undefined, barcode: HeldBarcode) => item?.scanDate === operation.scanDate
            && barcode?.code === operation.code && barcode.scanIntent === operation.id && barcode.createdAt === operation.birth
            && barcode.isClosed === true && barcode.isDeducted !== true && barcode.closedAt === operation.closedAt
            && barcodeSignIdentity(item, barcode) === handle.record.importProof?.identity;
        if (live && (!report?.barcode || report.itemId !== operation.targetId || !matches({ scanDate: report.scanDate }, report.barcode)
            || report.barcode.cod !== operation.cod || report.barcode.dod !== operation.dod)) return false;
        const saved = createScanEvidenceJournal(appLocalStore).list(handle.record.scope).find(entry => entry.id === operation.id);
        if (!saved || saved.corrupt || saved.phase !== 'collected-pending' || JSON.stringify(saved.importProof) !== JSON.stringify(handle.record.importProof)
            || saved.pickupEpoch !== handle.record.pickupEpoch) return false;
        const readHolder = async (): Promise<ScanHolder | null> => {
            const roots = ['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod'];
            const [target, receipt, registry] = await Promise.all([
                readOperationNode<ParcelRow>(handle, operation, roots[0] + '/' + operation.targetId),
                readOperationNode(handle, operation, SCAN_OPERATIONS_ROOT + '/' + operation.id),
                readOperationNode(handle, operation, 'zoew_barcode_registry/' + operation.registryKey)
            ]);
            if (!scanOperationSame(receipt, operation) || receipt.phase !== 'committed' || !scanRegistryOwned(registry, operation)) return null;
            const validHolder = (item: HeldRow, barcode: HeldBarcode, id: string | undefined): item is DeletedParcelRow => !!item && !!barcode && id !== undefined && item.id === id && /^[a-zA-Z0-9_-]+$/.test(id) && matches(item, barcode)
                && !rowOperationActive(item) && !itemHasRestoreMarkers(item)
                && !(['clearClaim', 'restoreClaim'] as const).some(key => item[key] !== undefined && item[key] !== null)
                && !(['trashClaim', 'trashClaimAt'] as const).some(key => barcode[key] !== undefined && barcode[key] !== null);
            const ownCodes = barcodeEntriesOf(target?.barcodes).filter(entry => entry.barcode?.code === operation.code);
            const [own] = ownCodes;
            if (own) return ownCodes.length === 1 && validHolder(target, own.barcode, operation.targetId)
                ? { id: must(operation.targetId, 'targetId'), item: target, barcode: own.barcode, trash: false } : null;
            const values = await readOperationBarcodeRoots(handle, operation);
            const holders = values.flatMap((root, index) => Object.entries(root || {}).flatMap(([id, item]) =>
                barcodeEntriesOf(item?.barcodes).filter(entry => entry.barcode?.code === operation.code)
                    .map(entry => ({ id, item, barcode: entry.barcode, trash: index === 1 }))));
            const [holder] = holders;
            if (holders.length !== 1 || !holder) return null;
            const { item, barcode } = holder;
            if (!holder.trash || !validHolder(item, barcode, holder.id) || item.trashReason !== 'pickup'
                || fieldsOf(item).isDeducted === true || !(item.trashGeneration !== undefined && item.trashGeneration > 0)) return null;
            const consumed = await readOperationNode(handle, operation, TRASH_CONSUMPTIONS_ROOT + '/' + holder.id);
            return trashSourceUnconsumed(item, consumed) ? { ...holder, consumed } : null;
        };
        const holder = await readHolder() || await readHolder();
        if (!holder) { attemptOutcomes.set(handle.record.id, 'held'); return false; }
        const day = collectedDayOfStamp(operation.closedAt);
        if (!day) { attemptOutcomes.set(handle.record.id, 'held'); return false; }
        const leafPath = 'zoew_daily_collected_cod_dod/' + day + '/' + operation.registryKey;
        const leafHolds = (leaf: unknown) => isRecord(leaf) && Object.keys(leaf).length === 2 && leaf.c === holder.barcode.cod && leaf.d === holder.barcode.dod;
        const leaf = await readOperationNode(handle, operation, leafPath);
        const bounds = getServerClockBounds();
        if (!leafHolds(leaf) && !(leaf === null && cleanupClockIsTrustworthy() && bounds && day < collectedRetentionCutoffKey(bounds.lowerMs))) {
            if (live) return false;
            const healed = await reconcileCollectedHistory(holder.id, [operation.registryKey], undefined, undefined, true, undefined, () => operationCurrent(handle, operation));
            if (healed !== true || !leafHolds(await readOperationNode(handle, operation, leafPath))) return false;
        }
        if (!await settleImportPickup(handle, operation, readHolder)) return false;
        const after = await readHolder();
        const stableBarcode = (barcode: ParcelBarcode) => {
            const value = { ...barcode };
            delete value.ztoSignedAt; delete value.ztoSignedExact;
            return JSON.stringify(value);
        };
        if (!after || after.id !== holder.id || after.trash !== holder.trash
            || stableBarcode(after.barcode) !== stableBarcode(holder.barcode)
            || holder.trash && JSON.stringify(after) !== JSON.stringify(holder)) return false;
        const done = finishPendingScan(handle, 'saved-and-ledger-confirmed');
        if (done) liveImportCollected.delete(handle);
        return done;
    } catch (e) {
        attemptOutcomes.set(handle.record.id, 'retry');
        return false;
    }
}

export async function finishScanImportCollected(handle: PendingScanHandle, report: ScanImportReport | null | undefined) {
    const operation = liveImportCollected.get(handle);
    return !!operation && completeImportCollected(handle, operation, true, report);
}

async function retainOrCompleteImport(handle: PendingScanHandle, operation: ScanOperation) {
    if (!retainCommittedImportCollected(handle, operation)) return false;
    return liveImportCollected.has(handle) || await completeImportCollected(handle, operation, false);
}

async function finishCommittedScan(handle: PendingScanHandle, operation: ScanOperation) {
    const proof = handle.record.importProof;
    if (proof === undefined) return finishPendingScan(handle, 'saved-and-ledger-confirmed');
    if (!scanImportProofValid(proof) || operation.phase !== 'committed' || !operationCurrent(handle, operation)) return scanHeld(handle);
    const durable = createScanEvidenceJournal(appLocalStore).list(handle.record.scope).find(row => row.id === handle.record.id);
    if (!durable || durable.corrupt || JSON.stringify(durable.importProof) !== JSON.stringify(proof)) return scanHeld(handle);
    const now = Date.now();
    if (proof.observedAt > now) return scanHeld(handle);
    if (now > proof.observedAt + SCAN_IMPORT_CACHE_TTL_MS) {
        const first = durable.phase !== 'collected-pending';
        if (!retainCommittedImportCollected(handle, operation)) return false;
        if (first) tellMoneyOutcome({ kind: 'scan-proof-expired', code: operation.code });
        return liveImportCollected.has(handle) || await completeImportCollected(handle, operation, false);
    }
    const roots = await readOperationBarcodeRoots(handle, operation);
    const holders = roots.flatMap(root => Object.values(root || {}).flatMap((item) => barcodeEntriesOf(item?.barcodes)
        .filter(({ barcode }) => barcode?.code === operation.code).map(({ barcode }) => ({ item, barcode }))));
    const [holder] = holders;
    if (holders.length !== 1 || !holder) return scanHeld(handle);
    const { item, barcode } = holder;
    if (rowOperationActive(item) || (['clearClaim', 'restoreClaim', 'restoreClaimId', 'restoreClaimToken'] as const).some(key => item[key] !== undefined && item[key] !== null)
        || (['trashClaim', 'trashClaimAt'] as const).some(key => barcode[key] !== undefined && barcode[key] !== null)
        || barcode.isClosed !== true || barcode.scanIntent !== operation.id || barcode.createdAt !== operation.birth
        || barcodeSignIdentity(item, barcode) !== proof.identity) return scanHeld(handle);
    const binding: ScanImportBinding = { v: 1, provider: proof.provider, scope: operation.scope, actorUid: operation.actorUid,
        intent: operation.id, code: operation.code, birth: operation.birth, identity: proof.identity };
    if (persistZtoImportVerdict(binding, proof) !== 'stored') return scanHeld(handle);
    return retainOrCompleteImport(handle, operation);
}

function heldByAnotherScan({ id, barcode: code }: PendingScanHandle['record']) {
    const wanted = String(code).toUpperCase();
    return [dataState.scanHistory, dataState.deletedItems].some(rows => rows.some(item => barcodeEntriesOf(item?.barcodes)
        .some(({ barcode }) => String(barcode?.code).toUpperCase() === wanted && barcode.scanIntent !== id)));
}

function finishCancelledScan(handle: PendingScanHandle) {
    const done = finishPendingScan(handle, 'compensated-and-release-confirmed');
    if (!done || heldByAnotherScan(handle.record)) return done;
    returnCancelledScan(handle.record);
    tellMoneyOutcome({ kind: 'scan-cancelled', code: handle.record.barcode });
    return done;
}

function validLedgerBucket(value: unknown): value is LedgerBucketView & LedgerTotals {
    const { codDollar, dodDollar, totalCount } = fieldsOf(value);
    return [codDollar, dodDollar].every(amount => scanStoredMoney(amount) && amount <= SCAN_LEDGER_MAX_MONEY)
        && typeof totalCount === 'number' && Number.isSafeInteger(totalCount) && totalCount >= 0 && totalCount < 9007199254740990;
}

async function admittedOperation(handle: PendingScanHandle, operation: ScanOperation, admission: { untouched: boolean; unsure?: boolean }) {
    const path = SCAN_OPERATIONS_ROOT + '/' + operation.id;
    let saved = await readOperationNode(handle, operation, path);
    admission.untouched = false;
    if (saved === null && !scanMayStartEffect(handle, operation)) admission.unsure = true;
    else if (saved === null) {
        const updates = { [path]: operation, [SCAN_PENDING_ROOT + '/' + operation.id]: operation.actorUid };
        try { await handle.sdk.update(handle.sdk.ref(handle.db), updates); } catch (e) { admission.unsure = !scanRefused(e); }
        saved = await readOperationNode(handle, operation, path);
    }
    return scanOperationSame(saved, operation, false) ? saved : null;
}

export async function claimScanOperation(handle: PendingScanHandle, code: string) {
    const original = operationOf(handle);
    freshScanAdmissions.delete(handle);
    if (!original || original.code !== code) return 'unknown';
    const admission = { untouched: !claimedScanHandles.has(handle) };
    claimedScanHandles.add(handle);
    activeScans.set(original.id, handle);
    try {
        const operation = await admittedOperation(handle, original, admission);
        if (!operation || operation.phase === 'cancelled') return 'unknown';
        if (operation.phase === 'committed') return 'claimed';
        if (!scanMayStartEffect(handle, operation)) return 'unknown';
        const ref = handle.sdk.ref(handle.db, 'zoew_barcode_registry/' + operation.registryKey);
        const updater: BackendUpdater = (value) => {
            if (!scanMayStartEffect(handle, operation)) return;
            return value === null || scanRegistryOwned(value, operation) ? scanRegistryOwner(operation) : undefined;
        };
        updater.txOutcomeWitness = (value) => scanRegistryOwned(value, operation) ? 'applied' : null;
        const result = await handle.sdk.runTransaction(ref, updater, { applyLocally: false });
        if (!operationCurrent(handle, operation)) return 'unknown';
        const stored = await readOperationNode(handle, operation, 'zoew_barcode_registry/' + operation.registryKey);
        if (scanRegistryOwned(stored, operation)) {
            if (operation.phase === 'admitted') freshScanAdmissions.add(handle);
            return 'claimed';
        }
        if (result?.committed === false && stored !== null) {
            await cancelScanOperation(handle);
            return 'taken';
        }
        return 'unknown';
    } catch (e) {
        return 'unknown';
    } finally {
        if (activeScans.get(original.id) === handle) activeScans.delete(original.id);
        if (admission.untouched) {
            if (finishPendingScan(handle, 'not-started')) returnCancelledScan(handle.record);
            else {
                unsentScans.add(original.id);
                resumeScansSoon();
            }
        }
    }
}

export async function cancelScanOperation(handle: PendingScanHandle) {
    const original = operationOf(handle);
    if (!original) return false;
    try {
        const operation = await readOperationNode(handle, original, SCAN_OPERATIONS_ROOT + '/' + original.id);
        if (!scanOperationSame(operation, original, false)) return scanHeld(handle);
        if (operation.phase === 'committed') return await finishCommittedScan(handle, operation);
        if (operation.phase === 'cancelled') return finishCancelledScan(handle);
        if (operation.targetId) {
            const row = await readOperationNode<ParcelRow>(handle, operation, 'zoew_scan_history_cod_dod/' + operation.targetId);
            if (row?.scanPending?.intent === operation.id) return scanHeld(handle);
        }
        const registryPath = 'zoew_barcode_registry/' + operation.registryKey;
        const registry = await readOperationNode(handle, operation, registryPath);
        const updates: Record<string, unknown> = {
            [SCAN_OPERATIONS_ROOT + '/' + operation.id]: { ...operation, phase: 'cancelled' },
            [SCAN_PENDING_ROOT + '/' + operation.id]: null
        };
        if (scanRegistryOwned(registry, operation)) updates[registryPath] = null;
        let answered = true;
        try { await handle.sdk.update(handle.sdk.ref(handle.db), updates); } catch (e) { answered = scanRefused(e); }
        const saved = await readOperationNode(handle, operation, SCAN_OPERATIONS_ROOT + '/' + operation.id);
        if (!scanOperationSame(saved, operation) || saved.phase !== 'cancelled') return scanHeld(handle, answered);
        return finishCancelledScan(handle);
    } catch (e) {
        return scanHeld(handle, scanRefused(e));
    }
}

async function prepareScanMonth(handle: PendingScanHandle, operation: ScanOperation) {
    const update: ScanMonthUpdater = (current) => {
        if (!scanMayStartEffect(handle, operation)) return;
        const months: LedgerMap = current && typeof current === 'object' ? { ...current } : {};
        const prior = months[operation.month];
        if (prior !== undefined && prior !== null && !validLedgerBucket(prior)) return;
        months[operation.month] = prior || { codDollar: 0, dodDollar: 0, totalCount: 0 };
        const kept = ledgerLatestMonths(months);
        if (!Object.prototype.hasOwnProperty.call(kept, operation.month)) return;
        if (ledgerTokenSeen(kept[operation.month], operation.monthToken)) return current;
        kept[operation.month] = { ...kept[operation.month], op: operation.monthToken, ops: ledgerOpRing(must(kept[operation.month], 'month ledger'), operation.monthToken) };
        return kept;
    };
    update.txOutcomeWitness = (value) => ledgerTokenSeen(value?.[operation.month], operation.monthToken) ? 'applied' : null;
    await scanMonthMutation(handle, operation, () => {
        if (!scanMayStartEffect(handle, operation)) throw new Error('Scan clock changed');
        return handle.sdk.runTransaction(handle.sdk.ref(handle.db, 'zoew_monthly_revenue_cod_dod'), update, { applyLocally: false });
    });
    const bucket = await readOperationNode(handle, operation, 'zoew_monthly_revenue_cod_dod/' + operation.month);
    return validLedgerBucket(bucket) && ledgerTokenSeen(bucket, operation.monthToken);
}

function scanRowJoinable(row: ParcelRow | null | undefined, scanDate: string | undefined, phone: string, closedAt: number) {
    return !!row && typeof row === 'object' && !row.clearClaim && !itemHasRestoreMarkers(row) && row.scanDate === scanDate && row.phone === phone
        && (row.isClosed === true) === (closedAt > 0)
        && !barcodeEntriesOf(row.barcodes).some(({ barcode }) => barcode?.trashClaim || barcode?.trashClaimAt);
}

export function stagedScanRow(current: ParcelRow | null | undefined, operation: ScanOperation, phone: string, locker: string, closedAt: number, src?: string): ParcelRow | null {
    if (current && (rowOperationActive(current) || current.clearClaim || itemHasRestoreMarkers(current)
        || barcodeEntriesOf(current.barcodes).some(({ barcode }) => barcode?.trashClaim || barcode?.trashClaimAt))) return null;
    if (current && (current.scanDate !== operation.scanDate || current.phone !== phone || (current.isClosed === true) !== (closedAt > 0))) return null;
    const time = getFormattedClockTime(operation.birth) + ' (' + operation.scanDate + ')';
    const row: StagedRow = current ? JSON.parse(JSON.stringify(current)) : { id: operation.targetId, createdAt: operation.birth, phone, barcodes: [] };
    normalizeBarcodesOf(row);
    if (!Array.isArray(row.barcodes) || row.barcodes.some(barcode => barcode?.code === operation.code)) return null;
    const slot = String(row.barcodes.length);
    row.barcodes.push(applyBarcodeCloseState({ code: operation.code, scanIntent: operation.id, time, cod: operation.cod, dod: operation.dod, locker,
        isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: operation.birth, ...(src === 'zto' || src === 'sheet' ? { src } : {}) }, closedAt > 0, closedAt));
    row.id = operation.targetId; row.count = row.barcodes.length; row.barcode = operation.code; row.time = time;
    row.scanDate = operation.scanDate; row.isCalled = false;
    row.isClosed = row.barcodes.every(barcode => barcode?.isClosed === true);
    if (row.isClosed) row.closedAt = row.barcodes.reduce((stamp, barcode) => Math.max(stamp, Number(barcode?.closedAt) || 0), 0);
    else delete row.closedAt;
    recalcItemMoneyFromBarcodes(row);
    row.scanPending = { intent: operation.id, actorUid: operation.actorUid, code: operation.code, birth: operation.birth, slot,
        payloadHash: operation.payloadHash };
    return row;
}

export async function finalizeScanOperation(handle: PendingScanHandle, operation: ScanOperation, stagedRow?: ParcelRow | null) {
    if (!scanOperationValid(operation) || operation.phase !== 'prepared' || !operation.targetId) return scanHeld(handle);
    try {
        const settle = (read: Promise<unknown>): Promise<Settled> => read.then(value => ({ value }), error => ({ error }));
        const [saved, ...nodes] = await Promise.all([
            readOperationNode(handle, operation, SCAN_OPERATIONS_ROOT + '/' + operation.id),
            stagedRow === undefined ? settle(readOperationNode(handle, operation, 'zoew_scan_history_cod_dod/' + operation.targetId)) : Promise.resolve<Settled>({ value: stagedRow }),
            settle(readOperationNode(handle, operation, 'zoew_barcode_registry/' + operation.registryKey)),
            settle(readOperationNode(handle, operation, 'zoew_monthly_revenue_cod_dod/' + operation.month)),
            settle(readOperationNode(handle, operation, 'zoew_daily_revenue_cod_dod/' + operation.scanDate))
        ]);
        if (!scanOperationSame(saved, operation)) return scanHeld(handle);
        if (saved.phase === 'committed') return await finishCommittedScan(handle, saved);
        if (saved.phase !== 'prepared') return scanHeld(handle);
        const failed = nodes.find(node => 'error' in node);
        if (failed) throw failed.error;
        const [row, registry, seen, daily] = nodes.map(node => node.value);
        if (!scanPendingMatches(parcelRowOf(row), operation) || !scanRegistryOwned(registry, operation) || daily !== null && !validLedgerBucket(daily)) return scanHeld(handle);
        let month = seen;
        if (!validLedgerBucket(month) || !ledgerTokenSeen(month, operation.monthToken)) {
            if (!await prepareScanMonth(handle, operation)) return scanHeld(handle, false);
            month = await readOperationNode(handle, operation, 'zoew_monthly_revenue_cod_dod/' + operation.month);
        }
        if (!validLedgerBucket(month) || !ledgerTokenSeen(month, operation.monthToken)) return scanHeld(handle);
        if (![daily, month].map(fieldsOf).every(bucket => scanLedgerIncrementSafe(Number(bucket.codDollar || 0), operation.cod)
            && scanLedgerIncrementSafe(Number(bucket.dodDollar || 0), operation.dod))) return scanHeld(handle);
        const updates: Record<string, unknown> = {
            [SCAN_OPERATIONS_ROOT + '/' + operation.id]: { ...operation, phase: 'committed' },
            [SCAN_PENDING_ROOT + '/' + operation.id]: null,
            ['zoew_scan_history_cod_dod/' + operation.targetId + '/scanPending']: null,
            ['zoew_barcode_registry/' + operation.registryKey]: scanRegistryOwner(operation)
        };
        for (const root of ['zoew_daily_revenue_cod_dod/' + operation.scanDate, 'zoew_monthly_revenue_cod_dod/' + operation.month]) {
            updates[root + '/codDollar'] = handle.sdk.increment(operation.cod);
            updates[root + '/dodDollar'] = handle.sdk.increment(operation.dod);
            updates[root + '/totalCount'] = handle.sdk.increment(1);
        }
        let answered = true;
        try { await scanMonthMutation(handle, operation, () => handle.sdk.update(handle.sdk.ref(handle.db), updates)); } catch (e) { answered = scanRefused(e); }
        const receipt = await readOperationNode(handle, operation, SCAN_OPERATIONS_ROOT + '/' + operation.id);
        if (!scanOperationSame(receipt, operation) || receipt.phase !== 'committed') return scanHeld(handle, answered);
        const local = dataState.scanHistory.find(item => item.id === operation.targetId);
        if (local?.scanPending?.intent === operation.id) delete local.scanPending;
        return await finishCommittedScan(handle, receipt);
    } catch (e) {
        return scanHeld(handle, scanRefused(e));
    }
}

export async function scanPayloadHash(phone: string, locker: string, closedAt: number) {
    const encoded = new TextEncoder().encode(JSON.stringify({ phone, locker, closedAt }));
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function scanCommitItem(handle: PendingScanHandle, phone: string, locker: string, closedAt: number | string | null | undefined, newTargetId: string): Promise<BackendScanCommitItem> {
    const record = handle.record as ScanEvidenceRecord & ScanEvidencePayload & { scanDate: string };
    const closedStamp = Number(closedAt) > 0 ? Number(closedAt) : 0;
    return {
        opId: record.id, scope: liveShopScope(), code: record.barcode, registryKey: barcodeRegistryKey(record.barcode), birth: record.createdAt,
        cod: record.cod, dod: record.dod, closed: closedStamp > 0, closedAt: closedStamp, scanDate: record.scanDate, phone, locker,
        newTargetId, payloadHash: await scanPayloadHash(phone, locker, closedStamp),
        ...(record.pickupEpoch === undefined ? {} : { pickupEpoch: record.pickupEpoch }),
        ...(record.src === 'zto' || record.src === 'sheet' ? { src: record.src } : {}),
        ...(closedStamp > 0 && scanImportProofValid(record.importProof)
            ? { signedAt: record.importProof.signedAt, signedExact: record.importProof.signedAtExact } : {})
    };
}

function resumeScansSoon() {
    const { db, fb, authGeneration } = firebaseState;
    setTimeout(() => {
        if (db === firebaseState.db && fb === firebaseState.fb && authGeneration === firebaseState.authGeneration) void resumePendingScanOperations();
    }, SCAN_RECOVERY_AFTER_FAILURE_MS);
}

export async function commitScanBatchOnServer(db: BackendDatabase, items: BackendScanCommitItem[], current?: () => boolean): Promise<BackendScanCommitResult | null> {
    const sdk = firebaseState.fb;
    if (!sdk || typeof sdk.commitScanOperations !== 'function') return null;
    try { return await sdk.commitScanOperations(db, items, current) || null; }
    catch (error) { resumeScansSoon(); throw error; }
}

export async function saveScanOperation(handle: PendingScanHandle, phone: string, locker: string, closedAt = 0) {
    const original = operationOf(handle);
    if (!original) return 'unknown';
    const admittedHere = freshScanAdmissions.delete(handle);
    if (pendingScanIsLive(original.id, handle)) originalScanHandles.add(handle);
    activeScans.set(original.id, handle);
    let rowClaim: ScanRowClaim | null = null;
    const patience = { looks: 0 };
    const claimCurrent = () => scanMayStartEffect(handle, original);
    const releaseCurrent = () => operationCurrent(handle, original);
    try {
        const payloadHash = await scanPayloadHash(phone, locker, closedAt);
        const localRow = () => phone === 'គ្មានលេខ' ? null : dataState.scanHistory.find(item => item.phone === phone
            && item.scanDate === original.scanDate && (item.isClosed === true) === (closedAt > 0));
        const freshTarget = generateUniqueId();
        const reading = readOperationNode(handle, original, SCAN_OPERATIONS_ROOT + '/' + original.id);
        const claiming = admittedHere && !localRow() ? takeScanRowClaim(handle.sdk, handle.db, scanRowClaimKey(original.scanDate, phone, closedAt > 0), freshTarget, claimCurrent) : null;
        let operation: unknown;
        try { operation = await reading; }
        catch (error) {
            if (claiming) void claiming.then(claim => releaseScanRowClaim(handle.sdk, handle.db, claim, releaseCurrent), quietly('scan-operation'));
            throw error;
        }
        rowClaim = claiming ? await claiming : null;
        if (!scanOperationSame(operation, original, false)) { scanHeld(handle); return 'unknown'; }
        if (operation.phase === 'committed') return await finishCommittedScan(handle, operation) || 'unknown';
        if (operation.phase === 'cancelled') return 'unknown';
        if (!scanMayStartEffect(handle, operation)) { scanHeld(handle); return 'unknown'; }
        let preparedHere = false;
        if (operation.phase === 'admitted') {
            const existing = localRow();
            let targetId = existing?.id;
            if (rowOperationActive(existing)) {
                const settled = await settledScanRow(handle.sdk, handle.db, must(targetId, 'row id'), patience, claimCurrent);
                if (!settled) { await cancelScanOperation(handle); return 'unknown'; }
                if (!scanRowJoinable(settled.row, original.scanDate, phone, closedAt)) targetId = undefined;
            }
            if (!targetId) {
                const resolved = await resolveScanRowTarget(handle.sdk, handle.db, rowClaim, freshTarget,
                    row => scanRowJoinable(row, original.scanDate, phone, closedAt), claimCurrent);
                targetId = resolved.id;
                if (resolved.claim !== rowClaim && rowClaim?.mine) await releaseScanRowClaim(handle.sdk, handle.db, rowClaim, releaseCurrent);
                rowClaim = resolved.claim;
                if (!scanMayStartEffect(handle, operation)) throw new Error('Scan operation owner changed');
            }
            const prepared = { ...operation, phase: 'prepared', targetId, payloadHash, phone, locker, closedAt };
            const update: BackendUpdater = value => scanMayStartEffect(handle, original) && (value === null
                || scanOperationSame(value, original, false) && value.phase === 'admitted') ? prepared : undefined;
            update.txOutcomeWitness = value => scanOperationSame(value, prepared) && value.phase === 'prepared' ? 'applied' : null;
            const bound = await handle.sdk.runTransaction(handle.sdk.ref(handle.db, SCAN_OPERATIONS_ROOT + '/' + original.id), update, { applyLocally: false });
            preparedHere = bound?.committed === true && (bound.txOutcome !== 'applied' || bound.txProven === true);
            operation = await readOperationNode(handle, original, SCAN_OPERATIONS_ROOT + '/' + original.id);
        }
        if (!scanOperationValid(operation) || operation.phase !== 'prepared' || operation.payloadHash !== payloadHash) { scanHeld(handle); return 'unknown'; }
        if (rowClaim?.mine && rowClaim.id === operation.targetId) rowClaim = null;
        notePendingScan(handle, 'save-pending', operation.targetId);
        const monthReady = preparedHere ? await prepareScanMonth(handle, operation)
            : ledgerTokenSeen(await readOperationNode(handle, operation, 'zoew_monthly_revenue_cod_dod/' + operation.month), operation.monthToken);
        if (!monthReady) { scanHeld(handle, false); return 'unknown'; }
        const stage: BackendUpdater = value => {
            if (!scanMayStartEffect(handle, operation)) return;
            const current = parcelRowOf(value);
            if (value && !current) return;
            if (scanPendingMatches(current, operation)) return value;
            return stagedScanRow(current, operation, phone, locker, closedAt, handle.record.src) || undefined;
        };
        stage.txOutcomeWitness = value => scanPendingMatches(parcelRowOf(value), operation) ? 'applied' : null;
        const stageRow = () => handle.sdk.runTransaction(handle.sdk.ref(handle.db, 'zoew_scan_history_cod_dod/' + operation.targetId), stage, { applyLocally: false });
        let result: Awaited<ReturnType<typeof stageRow>> | undefined;
        try {
            result = await stageRow();
            while (result?.committed === false && patience.looks++ < SCAN_ROW_LOOKS_MAX) {
                const settled = await settledScanRow(handle.sdk, handle.db, must(operation.targetId, 'row id'), patience, claimCurrent);
                if (!settled?.row || !stagedScanRow(settled.row, operation, phone, locker, closedAt, handle.record.src)) break;
                result = await stageRow();
            }
        } catch (e) {
            const row = await readOperationNode<ParcelRow>(handle, operation, 'zoew_scan_history_cod_dod/' + operation.targetId);
            if (!scanPendingMatches(row, operation)) {
                if ((e as CaughtFailure)?.txOutcome === 'not-applied' || scanRefused(e)) await cancelScanOperation(handle);
                scanHeld(handle); return 'unknown';
            }
        }
        const row = await readOperationNode<ParcelRow>(handle, operation, 'zoew_scan_history_cod_dod/' + operation.targetId);
        if (!scanPendingMatches(row, operation)) {
            if (result?.committed === false) await cancelScanOperation(handle);
            return 'unknown';
        }
        const staged = JSON.parse(JSON.stringify(row));
        const at = dataState.scanHistory.findIndex(item => item.id === operation.targetId);
        const stagedRow = must(row, 'staged row');
        if (at >= 0) dataState.scanHistory[at] = stagedRow;
        else dataState.scanHistory.push(stagedRow);
        refreshCurrentHistoryView();
        return await finalizeScanOperation(handle, operation, staged) || 'unknown';
    } catch (e) {
        scanHeld(handle);
        return 'unknown';
    } finally {
        if (rowClaim?.mine) void releaseScanRowClaim(handle.sdk, handle.db, rowClaim, releaseCurrent);
        if (activeScans.get(original.id) === handle) activeScans.delete(original.id);
        if (!liveImportCollected.has(handle)) {
            releasePendingScan(handle);
            warnPendingScans();
        }
    }
}

export function scanImportCollectedOwned(handle: PendingScanHandle) {
    return liveImportCollected.has(handle);
}

function absentScanCanBeFenced(handle: PendingScanHandle, base: ScanOperation) {
    const bounds = getServerClockBounds();
    return typeof handle.sdk.commitScanOperations === 'function' && (!bounds || base.birth > bounds.upperMs - EVIDENCE_RETENTION_MS);
}

function scanNeverSent(handle: PendingScanHandle, base: ScanOperation) {
    const bounds = getServerClockBounds(), locks = typeof navigator !== 'undefined' && navigator.locks;
    return !!locks && typeof locks.request === 'function' && !!bounds && base.birth > bounds.upperMs - EVIDENCE_RETENTION_MS && nativeScanUnsent(handle.db, base.id);
}

async function recoverScanRecord(handle: PendingScanHandle, base: ScanOperation) {
    const admission: { untouched: boolean; unsure?: boolean } = { untouched: false };
    try {
        if (!createScanEvidenceJournal(appLocalStore).holds(handle.record)) return;
        const unsent = unsentScans.has(base.id) || scanNeverSent(handle, base);
        let operation = await readOperationNode(handle, base, SCAN_OPERATIONS_ROOT + '/' + base.id);
        if (operation === null && absentScanCanBeFenced(handle, base)) operation = await admittedOperation(handle, base, admission);
        else if (operation === null && unsent) {
            if (finishCancelledScan(handle)) unsentScans.delete(base.id);
            return;
        }
        if (!scanOperationSame(operation, base, false)) { scanHeld(handle, !admission.unsure); return; }
        if (operation.phase === 'committed') await finishCommittedScan(handle, operation);
        else if (operation.phase === 'cancelled') finishCancelledScan(handle);
        else if (operation.phase === 'prepared') {
            const row = await readOperationNode<ParcelRow>(handle, operation, 'zoew_scan_history_cod_dod/' + operation.targetId);
            if (scanPendingMatches(row, operation)) await finalizeScanOperation(handle, operation, row);
            else if (row?.scanPending && barcodeEntriesOf(row.barcodes).some(({ barcode }) => barcode?.scanIntent === operation.id)) scanHeld(handle);
            else await cancelScanOperation(handle);
        } else await cancelScanOperation(handle);
    } catch (e) { scanHeld(handle, false); }
}

export async function resumePendingScanOperations() {
    for (const [id, attempt] of recoveryAttempts) {
        if (!pendingScanIsCurrent(attempt.handle)) recoveryAttempts.delete(id);
    }
    const scope = pendingScanScope();
    if (!scope || !firebaseState.db || !firebaseState.fb || shopScopePending()) return;
    const sameContext = (owner: RecoveryOwner | null): owner is RecoveryOwner => !!owner && owner.db === firebaseState.db && owner.sdk === firebaseState.fb
        && owner.auth === firebaseState.authGeneration && owner.scope === pendingScanScope() && !shopScopePending();
    if (sameContext(recoveryOwner)) { recoveryOwner.again = true; return; }
    const owner = { db: firebaseState.db, sdk: firebaseState.fb, auth: firebaseState.authGeneration, scope, active: true, again: false };
    recoveryOwner = owner;
    if (!sameContext(recoveryCursor)) recoveryCursor = { ...owner, id: null };
    const cursor = recoveryCursor;
    const current = () => owner.active && recoveryOwner === owner && sameContext(owner);
    const handled = (record: ScanEvidenceRecord) => record.corrupt || pendingScanIsCurrent(activeScans.get(record.id)) || pendingScanIsLive(record.id)
        || pendingScanIsCurrent(recoveryAttempts.get(record.id)?.handle);
    const run = async () => {
        const journal = createScanEvidenceJournal(appLocalStore);
        const records = journal.list(scope);
        const last = records.findIndex(record => record.id === cursor.id);
        if (last >= 0) records.push(...records.splice(0, last + 1));
        for (const record of records) {
            if (!current()) return;
            if (handled(record)) continue;
            const handle: PendingScanHandle = { record, clock: captureClockOperation(), db: owner.db, sdk: owner.sdk, auth: owner.auth };
            const base = operationOf(handle);
            if (!base) continue;
            cursor.id = record.id;
            const attempt = { handle, promise: null as unknown as Promise<void> };
            recoveryAttempts.set(record.id, attempt);
            attempt.promise = (async () => {
                try { await withIdleScanEvidence(record.id, () => recoverScanRecord(handle, base)); }
                finally {
                    if (recoveryAttempts.get(record.id) === attempt) recoveryAttempts.delete(record.id);
                }
            })();
            await attempt.promise;
        }
    };
    try {
        if (!createScanEvidenceJournal(appLocalStore).list(scope).every(handled)) await withTimeout(nativeRecoveryRound(owner.db), DB_OP_TIMEOUT_MS, 'Write recovery still running').catch(quietly('scan-operation'));
        await dbOp(run());
    } catch (e) { quietFailure('scan-operation', e); }
    finally {
        owner.active = false;
        if (recoveryOwner === owner) recoveryOwner = null;
        if (sameContext(owner)) {
            warnPendingScans();
            if (owner.again) resumeScansSoon();
        }
    }
}

export async function resolveRetainedScanEvidence() {
    const scope = pendingScanScope(), db = firebaseState.db, sdk = firebaseState.fb, auth = firebaseState.authGeneration;
    const result = { status: 'unavailable', finished: 0, dropped: 0, kept: 0 };
    if (!scope || !db || !sdk || shopScopePending() || !firebaseState.isDatabaseConnected) return result;
    if (recoveryOwner) return { ...result, status: 'busy' };
    const same = () => firebaseState.db === db && firebaseState.fb === sdk && firebaseState.authGeneration === auth
        && pendingScanScope() === scope && !shopScopePending();
    const busy = (id: string) => pendingScanIsCurrent(activeScans.get(id)) || pendingScanIsLive(id) || pendingScanIsCurrent(recoveryAttempts.get(id)?.handle);
    const owner = { db, sdk, auth, scope, active: true };
    recoveryOwner = owner;
    const dropped: Array<RetainedScan & { server: string }> = [], kept: RetainedScan[] = [];
    let finished = 0;
    try {
        let entries: RetainedScan[];
        try { entries = retainedPendingScans(scope); } catch (e) { return { ...result, status: 'unreadable' }; }
        const locks = typeof navigator !== 'undefined' && navigator.locks;
        for (const entry of entries) {
            if (!same()) { kept.push(entry); continue; }
            if (busy(entry.id)) { kept.push(entry); continue; }
            const record = createScanEvidenceJournal(appLocalStore, entry.v === 2 ? 2 : 1).list(scope).find(row => row.id === entry.id);
            if (!record) { finished++; continue; }
            const handle: PendingScanHandle = { record, clock: captureClockOperation(), db, sdk, auth };
            const base = record.corrupt ? null : operationOf(handle);
            let completed = false;
            for (let round = 0; base && round < SCAN_EVIDENCE_EXIT_ATTEMPTS; round++) {
                if (round && (!same() || !completed || attemptOutcomes.get(entry.id) !== 'retry'
                    || !retainedPendingScans(scope).some(row => row.id === entry.id))) break;
                attemptOutcomes.delete(entry.id);
                completed = false;
                const attempt = { handle, promise: null as unknown as Promise<void> };
                recoveryAttempts.set(entry.id, attempt);
                attempt.promise = withIdleScanEvidence(entry.id, () => recoverScanRecord(handle, base)).then(() => {}).finally(() => {
                    if (recoveryAttempts.get(entry.id) === attempt) recoveryAttempts.delete(entry.id);
                });
                try { await dbOp(attempt.promise); completed = true; }
                catch (e) { completed = false; }
            }
            if (!same()) { kept.push(entry); continue; }
            if (!retainedPendingScans(scope).some(row => row.id === entry.id)) { finished++; continue; }
            if (base && (!completed || attemptOutcomes.get(entry.id) !== 'held')) { kept.push(entry); continue; }
            let receipt: unknown;
            try {
                receipt = await readRestoreServerNode(sdk, db, SCAN_OPERATIONS_ROOT + '/' + (/^scan_[a-f0-9]{32}$/.test(entry.id) ? entry.id : 'scan_' + '0'.repeat(32)));
            } catch (e) { kept.push(entry); continue; }
            if (!same() || busy(entry.id)) { kept.push(entry); continue; }
            const drop = () => { try { return createScanEvidenceJournal(appLocalStore, entry.v === 2 ? 2 : 1).discard(entry); } catch (e) { return false; } };
            let gone = false;
            if (locks && typeof locks.request === 'function') {
                try { gone = await locks.request(SCAN_EVIDENCE_LOCK_PREFIX + entry.id, { ifAvailable: true }, (lock) => !!lock && drop()) === true; } catch (e) { gone = false; }
            } else gone = drop();
            if (gone) dropped.push({ ...entry, server: scanOperationValid(receipt) ? receipt.phase : receipt === null ? 'none' : 'invalid' });
            else kept.push(entry);
        }
    } finally {
        owner.active = false;
        if (recoveryOwner === owner) recoveryOwner = null;
    }
    if (dropped.length && window.ZoeErrors) {
        ZoeErrors.capture(new Error('Unresolved scan evidence discarded by the owner'), { zone: 'money', context: 'resolveRetainedScanEvidence',
            count: dropped.length, kept: kept.length, codes: dropped.slice(0, SCAN_EVIDENCE_DROP_CODES_MAX).map(entry => entry.barcode || entry.id).join(' · '),
            phases: dropped.slice(0, SCAN_EVIDENCE_DROP_CODES_MAX).map(entry => entry.phase + '/' + entry.server).join(' · ') });
    }
    if (same()) warnPendingScans();
    return { status: 'done', finished, dropped: dropped.length, kept: kept.length };
}
