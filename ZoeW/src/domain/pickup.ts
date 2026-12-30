import { rowOperationActive } from '../services/row-operation-lock';
import { elapsedSince } from '../core/elapsed';
import { createRetryPace } from '../core/retry-pace';
import { dataState, firebaseState } from '../core/state';
import { liveShopScope, shopScope, shopScopePending } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { CLEANUP_JOURNAL_KEY, CLEANUP_LEGACY_JOURNAL_KEY, PICKUP_JOURNAL_KEY } from '../core/storage-keys';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { captureClockOperation, getServerClockBounds, getServerNow } from '../core/clock';
import { getFormattedDate, getZoneDateKey } from '../core/timezone';
import { DAILY_COLLECTED_KEEP_DAYS, collectedDayOfStamp, collectedRetentionCutoffKey, commitCollectedMarks, reconcileCollectedHistory } from './collected';
import { applyBarcodeCloseState, barcodeEntriesOf, barcodeSignIdentity, barcodeZtoSigned, generateUniqueId, itemHasRestoreMarkers, latestBarcodeCloseStamp, normalizeBarcodesOf, restorePendingCode } from './barcode';
import { trashReasonDeducted } from './trash-reason';
import { dailyScopeLoaded } from '../services/daily-window';
import { NATIVE_RECEIPT_RETENTION_MS } from '../services/native-write-recovery';
import { LOCK_STALL_RELEASE_MS, dbOp, settleLockWithin } from '../services/network';
import { TX_ROOT_READ_TIMEOUT_MS, txDelay, txReadServerValue, txRestUrl, txSameValue } from '../services/tx-outcome';
import { assertPickupResetApplied, preservePickupResetApplied } from './pickup-reset-proof';
import { trashConsumptionSame, trashConsumptionValid } from './trash-generation';
import { clearRestoreFinalization } from './restore-claim';
import { tellMoneyOutcome } from '../core/app-calls';
import type { BackendReference, BackendTransactionResult } from '../services/backend-types';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow, PickupTransition } from './parcel';
import type { PickupApplied, PickupContext, PickupDayView, PickupFence, PickupMark, PickupOwner, PickupPreviousMark, PickupRestoreGuard } from './statistics';
import type { TrashConsumption } from './trash-generation';
import { dropStaleRestoreMarkers } from './restore-markers';
import { CLEANUP_LEDGER_RETRY_MAX, cleanupJournalStorageKeys, cleanupJournalEntryKey, readCleanupJournal } from './cleanup-journal';
import { dbListenerViewIsStale } from '../services/listener-health';
import { barcodeRegistryKey } from './barcode-key';
import { quietly } from '../core/quiet';

type PickupRow = DeletedParcelRow | null | undefined;
type PickupRows = readonly PickupRow[] | null | undefined;
type PickupRecord = PickupDayView | null | undefined;
type PickupMarks = readonly (PickupMark | null | undefined)[] | null | undefined;
type PickupKeys = readonly string[] | null | undefined;
type PickupOwnerView = { [Field in 'db' | 'sdk' | 'uid' | 'date']?: PickupOwner[Field] | null } & Pick<PickupOwner, 'generation' | 'scope'>;
type PickupCaptureBasis = PickupOwnerView & { epoch?: number; intent?: string };
type PickupTruthRow = DeletedParcelRow & { id: string };
type PickupTruth = { history: PickupTruthRow[]; trash: PickupTruthRow[] };
type PickupTransitionView = { [Field in keyof PickupTransition]?: unknown } | null | undefined;
type PickupBarcodeHolder = { item: DeletedParcelRow; barcode: ParcelBarcode };
type PickupCurrent = () => boolean;
type PickupFailure = { code?: unknown; message?: unknown; txOutcome?: unknown } | null | undefined;

export interface PickupCloseTarget {
    key: string;
    code: string;
    birth: number;
    restored: number;
    closed: boolean;
    closedAt: number;
    identity: string;
    prior: string | null;
}

export interface PickupClosePlan {
    v: number;
    desiredClosed: boolean;
    whole: boolean;
    serverTransitionAt?: number;
    at?: number;
    targets: PickupCloseTarget[];
}

export interface PickupRestoreTarget extends PickupCloseTarget {
    scanIntent: string | null;
}

export interface PickupRestorePlan {
    v: number;
    consumption: TrashConsumption & { token: string; targetId: string };
    finalization: { token: string; targetId: string; finalizedAt: number };
    phone: string;
    phoneKey: string;
    targets: PickupRestoreTarget[];
}

export interface PickupJournalEntry {
    id: string;
    protocol: number;
    kind?: string;
    stage?: string;
    owner?: string;
    locked?: boolean;
    scope?: string;
    uid?: string;
    date: string;
    keys: string[];
    at?: number;
    serverAt?: number;
    item?: string;
    phoneKey?: string;
    pickupResetEpoch?: number;
    allowedAddKeys?: string[];
    closePlan?: PickupClosePlan;
    restorePlan?: PickupRestorePlan;
    existingOnly?: boolean;
    transitionKnown?: boolean;
    pickupDone?: boolean;
    outcome?: string;
    hold?: string;
    collectedTries?: number;
    commitTries?: number;
    commitRefusedAt?: number;
    inFlightAt?: number;
    inFlightExpired?: boolean;
}

type PickupJournalPatch = Partial<Omit<PickupJournalEntry, 'allowedAddKeys'>> & { allowedAddKeys?: unknown };
type PickupReceiptEntry = Pick<PickupJournalEntry, 'id' | 'uid' | 'scope' | 'item' | 'date' | 'pickupResetEpoch' | 'keys'>;
type PickupPlannedEntry = PickupJournalEntry & { closePlan: PickupClosePlan; item: string };
type PickupRestorePlanned = PickupJournalEntry & { restorePlan: PickupRestorePlan };
type PickupRestoreEntry = PickupRestorePlanned & { item: string };
type PickupAdmittedEntry = PickupJournalEntry & { allowedAddKeys: string[] };
type PickupRestoreProof = { keys: string[]; guards: PickupRestoreGuard[] };
type PickupClosePlanState = { kind: 'conflict'; claimed?: boolean; signed?: boolean }
    | { kind: 'before' | 'applied'; marks: PickupMark[]; selected: ParcelBarcode[] };
type PickupCloseResult = { committed?: boolean } | null | undefined;
type PickupCollectedGroup = [itemId: string | undefined, keys: string[]];

export const PICKUP_PHONE_KEY_MAX = 64;

export function getPickupPhoneKey(item: Pick<ParcelRow, 'id' | 'phone'> | null | undefined) {
    const rawPhone = item && item.phone;
    if (!rawPhone || rawPhone === "គ្មានលេខ") return '__item_' + (item && item.id);
    const safePhone = String(rawPhone).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, PICKUP_PHONE_KEY_MAX);
    return safePhone || ('__item_' + (item && item.id));
}

export function countPickedUpCustomers(record: PickupRecord) {
    return record && record.pickedUpPhones ? Object.keys(record.pickedUpPhones).length : 0;
}

export function pickupBarcodeKey(code: unknown) {
    const raw = String(code === undefined || code === null ? '' : code).trim();
    return raw ? barcodeRegistryKey(raw) : '';
}

export function pickupSetSize(set: unknown) {
    return (set && typeof set === 'object') ? Object.keys(set).length : 0;
}

export function tallyPickupPhones(set: Record<string, unknown> | null | undefined): Record<string, number> {
    const phones = new Map<string, number>();
    Object.values(set || {}).forEach((phone) => {
        if (typeof phone !== 'string' || !phone) return;
        phones.set(phone, (phones.get(phone) || 0) + 1);
    });
    return Object.fromEntries(phones);
}

export function pickupSetFromRecord(record: PickupRecord): Record<string, string> {
    return record && record.pickedUpBarcodes && typeof record.pickedUpBarcodes === 'object' ? { ...record.pickedUpBarcodes } : {};
}

export function buildPickupRecordFromSet(set: Record<string, string> | null | undefined, metadata?: { revision: number; epoch: number | undefined }, previous?: unknown): PickupDayView {
    const size = pickupSetSize(set);
    const phones = tallyPickupPhones(set);
    return preservePickupResetApplied(previous, {
        ...(metadata ? { pickupRevision: metadata.revision, pickupResetEpoch: metadata.epoch } : {}),
        packagesPickedUp: size,
        pickedUpPhones: Object.keys(phones).length ? phones : null,
        pickedUpBarcodes: size ? { ...set } : null
    });
}

export function applyPickupMarksToSet(set: Record<string, string>, marks: PickupMarks, existingOnly = false) {
    (marks || []).forEach((mark) => {
        if (!mark || !mark.key) return;
        if (existingOnly && !Object.prototype.hasOwnProperty.call(set, mark.key)) return;
        if (mark.closed) {
            if (typeof mark.phoneKey === 'string' && mark.phoneKey) Object.defineProperty(set, mark.key, { value: mark.phoneKey, writable: true, enumerable: true, configurable: true });
        } else delete set[mark.key];
    });
    return set;
}

export function collectPickupMarks(item: PickupRow, closed?: boolean, phoneKey?: string | null): PickupMark[] {
    if (!item) return [];
    const owner = phoneKey || getPickupPhoneKey(item);
    const marks: PickupMark[] = [];
    barcodeEntriesOf(item.barcodes).forEach(({ barcode: b }) => {
        if (!b) return;
        const key = pickupBarcodeKey(b.code);
        if (key) marks.push({ key: key, phoneKey: owner, closed: closed === undefined ? !!b.isClosed : !!closed });
    });
    return marks;
}

export function pickupCopyMarks(item: PickupRow, inTrash: boolean): PickupMark[] {
    if (!item) return [];
    if (inTrash) return collectPickupMarks(item, trashReasonDeducted(item) ? false : undefined);
    const marks = collectPickupMarks(item);
    if (!itemHasRestoreMarkers(item)) return marks;
    const codes = barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode && barcode.code);
    const pending = new Set(codes.filter((code) => restorePendingCode(item, code)).map(pickupBarcodeKey));
    return marks.filter((mark) => !pending.has(mark.key));
}

export function applyPickupMarksInMemory(scanDateStr: string, marks: PickupMarks, existingOnly = false): { previous: PickupPreviousMark[]; changed: boolean } {
    if (!dailyScopeLoaded(scanDateStr)) {
        const unknown = (marks || []).filter((m): m is PickupMark => !!m && !!m.key).map((m) => ({ key: m.key, phoneKey: null, closed: false, unknown: true }));
        return { previous: unknown, changed: false };
    }
    const set = pickupSetFromRecord(dataState.dailyPickupData[scanDateStr] || null);
    const previous = (marks || []).filter((m): m is PickupMark => !!m && !!m.key).map((m) => ({
        key: m.key,
        phoneKey: typeof set[m.key] === 'string' ? set[m.key] : null,
        closed: Object.prototype.hasOwnProperty.call(set, m.key)
    }));
    applyPickupMarksToSet(set, marks, existingOnly);
    const record = dataState.dailyPickupData[scanDateStr];
    const next = buildPickupRecordFromSet(set, record?.pickupRevision ? { revision: record.pickupRevision, epoch: record.pickupResetEpoch } : undefined, record);
    dataState.dailyPickupData[scanDateStr] = {
        ...next,
        packagesPickedUp: next.packagesPickedUp,
        pickedUpPhones: next.pickedUpPhones || {},
        pickedUpBarcodes: next.pickedUpBarcodes || {}
    };
    const changed = previous.some((p, i) => {
        const mark = marks?.[i];
        if (mark === null || mark === undefined) throw new TypeError('PICKUP_MARK_MISSING');
        return !!p.closed !== !!mark.closed || (mark.closed && p.phoneKey !== mark.phoneKey);
    });
    return { previous: previous, changed: changed };
}

const PICKUP_KEY_ADD_MAX = 2000;
let pickupAddClock = 0;
const pickupKeyLastAdd = new Map<string, number>();

export function pickupAddClockNow() {
    return pickupAddClock;
}

export function pickupKeyAddedSince(key: string, since: number) {
    return (pickupKeyLastAdd.get(key) || 0) > since;
}

function notePickupKeyAdds(marks: PickupMarks) {
    (marks || []).forEach((m) => {
        if (!m || !m.key || !m.closed) return;
        pickupKeyLastAdd.delete(m.key);
        pickupKeyLastAdd.set(m.key, ++pickupAddClock);
    });
    for (let excess = pickupKeyLastAdd.size - PICKUP_KEY_ADD_MAX; excess > 0; excess--) {
        const oldest = pickupKeyLastAdd.keys().next().value;
        if (oldest !== undefined) pickupKeyLastAdd.delete(oldest);
    }
}

export const PICKUP_PROTOCOL_MAX = 9007199254740990;
export const PICKUP_JOURNAL_V2_PREFIX = 'zoew_pickup_journal_v2:';
export const PICKUP_FENCE_CONFIRM_TRIES = 16;
export const PICKUP_FENCE_CONFIRM_GAP_MS = 50;
export const PICKUP_FENCE_CONFIRM_GAP_MAX_MS = 1000;
export const PICKUP_JOURNAL_MAX = 200;
export const pickupIntentsLive = new Set<string>();
let pickupStorageFailure = '';
let pickupReadFailed = false;
const pickupPageOwner = generateUniqueId();
const pickupLocks = new Map<string, () => void>();
const pickupOwners = new Map<string, PickupOwnerView>();
let pickupResumeOwner: { context: PickupOwnerView } | null = null;

export function pickupMetadata(record: PickupRecord) {
    assertPickupResetApplied(record);
    const revision = record?.pickupRevision;
    const epoch = record?.pickupResetEpoch;
    if (revision === undefined && epoch === undefined) return { revision: 0, epoch: 0 };
    if (typeof revision !== 'number' || typeof epoch !== 'number' || !Number.isSafeInteger(revision) || revision < 1 || revision > PICKUP_PROTOCOL_MAX || !Number.isSafeInteger(epoch) || epoch < 0 || epoch > PICKUP_PROTOCOL_MAX) throw new Error('PICKUP_PROTOCOL_INVALID');
    return { revision, epoch };
}

function pickupJournalChanged() {
    dataState.pickupPendingVersion++;
}

export function pickupContextIsCurrent(context: PickupOwnerView | null | undefined): boolean {
    return !!context && !firebaseState.isInitializingFirebase && !shopScopePending() && context.db === firebaseState.db && context.sdk === firebaseState.fb && context.generation === firebaseState.authGeneration
        && context.scope === liveShopScope() && context.uid === firebaseState.auth?.currentUser?.uid;
}

async function readPickupDay(context: PickupOwner): Promise<PickupDayView | null> {
    const ref = context.sdk.ref(context.db, `zoew_daily_pickup_cod_dod/${context.date}`);
    const url = txRestUrl(ref);
    const raw = url ? await txReadServerValue(url, TX_ROOT_READ_TIMEOUT_MS) : (await dbOp(context.sdk.get(ref))).val();
    if (!pickupContextIsCurrent(context)) throw new Error('PICKUP_CONTEXT_CHANGED');
    return raw;
}

type PickupDayResult = BackendTransactionResult<PickupDayView>;
type PickupDayUpdater = (current: PickupDayView | null) => PickupDayView | null | undefined;
type PickupDayRun = { overlapped: boolean; done: Promise<unknown> };
const pickupDayLive = new WeakMap<object, Map<string, Set<PickupDayRun>>>();
const pickupDayRetries = new WeakMap<object, Map<string, Promise<void>>>();

function pickupTransactionDenied(error: PickupFailure) {
    return /permission[_-]?denied/i.test(String(error?.code || '') + ' ' + String(error?.message || ''));
}

async function runPickupDayTransaction(context: PickupOwner, ref: BackendReference<PickupDayView>, date: string, updater: PickupDayUpdater, retryDenied = true): Promise<PickupDayResult> {
    if (context.sdk.__supabase || !context.db || typeof context.db !== 'object') return context.sdk.runTransaction(ref, updater);
    let live = pickupDayLive.get(context.db);
    if (!live) { live = new Map(); pickupDayLive.set(context.db, live); }
    const running = live.get(date) || new Set<PickupDayRun>();
    live.set(date, running);
    const join = (start: () => Promise<PickupDayResult>) => {
        const run: PickupDayRun = { overlapped: running.size > 0, done: Promise.resolve() };
        for (const other of running) other.overlapped = true;
        running.add(run);
        const done = start().finally(() => {
            running.delete(run);
            if (!running.size && live.get(date) === running) live.delete(date);
        });
        run.done = done;
        return { run, done };
    };
    const first = join(() => context.sdk.runTransaction(ref, updater));
    try {
        return await first.done;
    } catch (error) {
        if (!retryDenied || !first.run.overlapped || !pickupTransactionDenied(error as PickupFailure)) throw error;
        let lane = pickupDayRetries.get(context.db);
        if (!lane) { lane = new Map(); pickupDayRetries.set(context.db, lane); }
        const prior = lane.get(date) || Promise.resolve();
        const others = [...running].map((other) => other.done);
        const retry = join(() => Promise.allSettled([prior, ...others]).then(() => context.sdk.runTransaction(ref, updater)));
        const tail = retry.done.then(() => {}, quietly('pickup'));
        lane.set(date, tail);
        void tail.then(() => { if (lane.get(date) === tail) lane.delete(date); });
        return await retry.done;
    }
}

export async function capturePickupContext(date: string, original?: PickupCaptureBasis | null): Promise<PickupContext> {
    const context: PickupCaptureBasis = original || { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration,
        scope: liveShopScope(), uid: firebaseState.auth?.currentUser?.uid, date };
    const { db: ownerDb, sdk: ownerSdk, uid: ownerUid } = context;
    if (!pickupContextIsCurrent(context) || context.date !== date || !ownerDb || !ownerSdk || !context.scope || !ownerUid) throw new Error('PICKUP_CONTEXT_CHANGED');
    const owner = { ...context, db: ownerDb, sdk: ownerSdk, uid: ownerUid, date };
    const ref = ownerSdk.ref(ownerDb, `zoew_daily_pickup_cod_dod/${date}`);
    let raw = await readPickupDay(owner);
    if (!pickupContextIsCurrent(context)) throw new Error('PICKUP_CONTEXT_CHANGED');
    let metadata = pickupMetadata(raw);
    for (let attempt = 0; !metadata.revision && attempt < PICKUP_FENCE_CONFIRM_TRIES; attempt++) {
        if (attempt) {
            await txDelay(Math.min(PICKUP_FENCE_CONFIRM_GAP_MAX_MS, PICKUP_FENCE_CONFIRM_GAP_MS * 2 ** (attempt - 1)));
            if (!pickupContextIsCurrent(context)) throw new Error('PICKUP_CONTEXT_CHANGED');
        }
        const created = await dbOp(runPickupDayTransaction(owner, ref, date, (current) => {
            if (!pickupContextIsCurrent(context)) return;
            const found = pickupMetadata(current);
            if (found.revision) return;
            return { ...(current || { packagesPickedUp: 0 }), pickupRevision: 1, pickupResetEpoch: 0 };
        }));
        raw = await readPickupDay(owner);
        if (!pickupContextIsCurrent(context)) throw new Error('PICKUP_CONTEXT_CHANGED');
        metadata = pickupMetadata(raw);
        if (!metadata.revision && created?.committed) break;
    }
    if (!metadata.revision) throw new Error('PICKUP_FENCE_UNCONFIRMED');
    if (original && metadata.epoch !== original.epoch) {
        if (original.intent) patchPickupJournalEntry(original.intent, { hold: 'reset-conflict' });
        throw new Error('PICKUP_RESET_CHANGED');
    }
    const present = pickupSetFromRecord(raw);
    return { ...owner, ...metadata, present, presentKeys: Object.keys(present) };
}

export function pickupResetRecord(current: PickupRecord): PickupDayView | undefined {
    const metadata = pickupMetadata(current);
    if (metadata.revision >= PICKUP_PROTOCOL_MAX || metadata.epoch >= PICKUP_PROTOCOL_MAX) return;
    return buildPickupRecordFromSet({}, { revision: metadata.revision + 1, epoch: metadata.epoch + 1 });
}

function pickupNativeKeyUnsupported(key: unknown) {
    return key === '__proto__' || key === 'hasOwnProperty';
}

function pickupOwnMapSame(left: unknown, right: unknown) {
    const first = left ?? {}, second = right ?? {};
    if (typeof first !== 'object' || typeof second !== 'object') return false;
    const keys = Object.keys(first);
    return keys.length === Object.keys(second).length && keys.every(key => Object.prototype.hasOwnProperty.call(second, key) && Reflect.get(first, key) === Reflect.get(second, key));
}

export async function commitPickupMarks(scanDateStr: string, marks: PickupMarks, existingOnly = false, quiet = false, keep?: (key: string) => boolean, context?: PickupFence | Promise<PickupFence> | null,
    compareRevision = false, restoreMoved = false): Promise<true | null> {
    notePickupKeyAdds(marks);
    const startDb = firebaseState.db;
    const startGeneration = firebaseState.authGeneration;
    let started: PickupFence | null = null;
    try {
        const owner = context ? await context : await capturePickupContext(scanDateStr);
        started = owner;
        if (!pickupContextIsCurrent(owner) || owner.date !== scanDateStr) return null;
        const entry = owner.intent ? readPickupJournal().find(entry => entry.id === owner.intent) : null;
        if (owner.intent && !pickupJournalStarted(entry)) return null;
        const restore = entry?.protocol === 3 && !restoreMoved;
        const proven = restore ? (await readPickupRestoreEvidence(entry, owner, await readPickupTruthViews()))?.proof : null;
        if (restore && (!proven || owner.epoch !== entry.pickupResetEpoch)) {
            if (pickupContextIsCurrent(owner)) patchPickupJournalEntry(owner.intent, { hold: 'recovery-pending' });
            return null;
        }
        const jobs: { marks: PickupMarks; guard: PickupRestoreGuard | null | undefined }[] = restore
            ? (marks || []).map(mark => ({ marks: [mark], guard: proven?.guards.find(guard => guard.target.key === mark?.key) })) : [{ marks, guard: null }];
        if (restore && jobs.some(job => !job.guard || job.marks?.[0]?.closed !== true || job.marks[0].phoneKey !== job.guard.phoneKey)) return null;
        for (const job of jobs) {
            const currentOwner = restore ? await capturePickupContext(scanDateStr, owner) : owner;
            if (!pickupContextIsCurrent(currentOwner)) return null;
            let refusal = 'version-conflict';
            let expected: PickupDayView | undefined;
            let droppedClosed = false, alreadySaved = false;
            const ref = currentOwner.sdk.ref(currentOwner.db, `zoew_daily_pickup_cod_dod/${scanDateStr}`);
            await dbOp(currentOwner.sdk.get(ref));
            if (!pickupContextIsCurrent(currentOwner)) return null;
            const result = await runPickupDayTransaction(currentOwner, ref, scanDateStr, (current) => {
                alreadySaved = false;
                if (!pickupContextIsCurrent(currentOwner)) return;
                const metadata = pickupMetadata(current);
                if (metadata.epoch !== currentOwner.epoch) { refusal = 'reset-conflict'; return; }
                if ((compareRevision || restore) && metadata.revision !== currentOwner.revision || metadata.revision >= PICKUP_PROTOCOL_MAX) return;
                const set = pickupSetFromRecord(current);
                const proof = currentOwner.intent ? readPickupJournal().find(entry => entry.id === currentOwner.intent) : null;
                if (currentOwner.intent && (!pickupJournalStarted(proof) || restore && !txSameValue(proof?.restorePlan, entry.restorePlan))) return;
                const requested = (job.marks || []).filter((mark): mark is PickupMark => !!mark && (!keep || keep(mark.key)));
                if (!currentOwner.sdk.__supabase && requested.some(mark => pickupNativeKeyUnsupported(mark.key) || mark.closed && pickupNativeKeyUnsupported(mark.phoneKey))) {
                    refusal = 'recovery-pending';
                    return;
                }
                const allowed = requested.filter(mark => !mark.closed || existingOnly || !proof || proof.allowedAddKeys?.includes(mark.key));
                droppedClosed = proof?.outcome !== 'not-applied' && requested.some(mark => mark.closed && !allowed.includes(mark));
                applyPickupMarksToSet(set, allowed, existingOnly);
                if (!currentOwner.sdk.__supabase && Object.keys(set).some(key => pickupNativeKeyUnsupported(key) || pickupNativeKeyUnsupported(set[key]))) {
                    refusal = 'recovery-pending';
                    return;
                }
                const next = buildPickupRecordFromSet(set, { revision: metadata.revision + 1, epoch: metadata.epoch }, current);
                if (restore) next.restoreGuard = job.guard;
                alreadySaved = compareRevision && !restore && entry?.pickupDone === true && !!current && current.packagesPickedUp === next.packagesPickedUp
                    && pickupOwnMapSame(current.pickedUpPhones, next.pickedUpPhones) && pickupOwnMapSame(current.pickedUpBarcodes, next.pickedUpBarcodes);
                if (alreadySaved) return;
                expected = next;
                return next;
            }, !restore);
            if (!pickupContextIsCurrent(currentOwner)) return null;
            if (alreadySaved && !droppedClosed) continue;
            if (!result?.committed) { if (currentOwner.intent) patchPickupJournalEntry(currentOwner.intent, { hold: refusal }); return null; }
            const saved = result.snapshot.val();
            if (!expected || saved?.packagesPickedUp !== expected.packagesPickedUp
                || !pickupOwnMapSame(saved?.pickedUpPhones, expected.pickedUpPhones)
                || !pickupOwnMapSame(saved?.pickedUpBarcodes, expected.pickedUpBarcodes)) {
                if (currentOwner.intent) patchPickupJournalEntry(currentOwner.intent, { hold: 'recovery-pending' });
                return null;
            }
            const visibleMetadata = pickupMetadata(dataState.dailyPickupData[scanDateStr]);
            const savedMetadata = pickupMetadata(saved);
            if (visibleMetadata.epoch <= savedMetadata.epoch && visibleMetadata.revision <= savedMetadata.revision) {
                dataState.dailyPickupData[scanDateStr] = { ...saved, pickedUpPhones: saved?.pickedUpPhones || {}, pickedUpBarcodes: saved?.pickedUpBarcodes || {} };
            }
            if (droppedClosed) return null;
        }
        if (entry?.commitTries !== undefined && pickupContextIsCurrent(owner)) patchPickupJournalEntry(owner.intent, { commitTries: undefined, commitRefusedAt: undefined });
        return true;
    } catch (e) {
        const failure = e as PickupFailure;
        const stillCurrent = started ? pickupContextIsCurrent(started)
            : (startDb === firebaseState.db && startGeneration === firebaseState.authGeneration && failure?.message !== 'PICKUP_CONTEXT_CHANGED');
        const intent = started?.intent;
        if (intent && stillCurrent) {
            const refused = pickupTransactionDenied(failure) && readPickupJournal().find((entry) => entry.id === intent);
            if (refused) notePickupCommitRefused(refused);
            else patchPickupJournalEntry(intent, { hold: 'recovery-pending' });
        }
        if (!quiet && stillCurrent) tellMoneyOutcome({ kind: 'pickup-pending' });
    }
    return null;
}

export function markPickupBarcodes(scanDateStr: string | null | undefined, marks: PickupMarks, existingOnly = false, context?: PickupApplied['context'], compareRevision = false) {
    if (!scanDateStr) scanDateStr = getFormattedDate();
    const list = (marks || []).filter((m): m is PickupMark => !!m && !!m.key);
    if (!list.length) return null;
    const owner = context || capturePickupContext(scanDateStr);
    const applied = applyPickupMarksInMemory(scanDateStr, list, existingOnly);
    const commit = commitPickupMarks(scanDateStr, list, existingOnly, false, undefined, owner, compareRevision);
    return { scanDate: scanDateStr, marks: list, previous: applied.previous, changed: applied.changed, commit, context: owner, ...(existingOnly ? { existingOnly: true } : {}) };
}

export function readPickupJournal(): PickupJournalEntry[] {
    try {
        if (!appLocalStore) throw new Error('PICKUP_STORAGE_UNAVAILABLE');
        const entries: PickupJournalEntry[] = [];
        for (let i = 0; i < appLocalStore.length; i++) {
            const key = appLocalStore.key(i);
            if (!key?.startsWith(PICKUP_JOURNAL_V2_PREFIX)) continue;
            const entry = JSON.parse(appLocalStore.getItem(key) ?? 'null');
            if (!entry || ![2, 3].includes(entry.protocol) || typeof entry.id !== 'string' || key !== PICKUP_JOURNAL_V2_PREFIX + entry.id || typeof entry.date !== 'string' || !/^[0-9-]+$/.test(entry.date) || !Array.isArray(entry.keys)
                || entry.protocol === 3 && !pickupRestoreEntryValid(entry) || entry.protocol === 2 && (entry.kind !== undefined || entry.restorePlan !== undefined)) throw new Error('PICKUP_JOURNAL_INVALID');
            entries.push(entry);
        }
        pickupReadFailed = false;
        return entries;
    } catch (e) {
        pickupStorageFailure = liveShopScope();
        pickupReadFailed = true;
        return [];
    }
}

export function writePickupJournal(entries: readonly (PickupJournalPatch & { id: string })[] | null | undefined) {
    let saved = true;
    for (const entry of entries || []) {
        const key = PICKUP_JOURNAL_V2_PREFIX + entry.id;
        const raw = JSON.stringify(entry);
        if (!safeStoreSet(appLocalStore, key, raw) || safeStoreGet(appLocalStore, key) !== raw) saved = false;
    }
    if (!saved) pickupStorageFailure = liveShopScope();
    else pickupStorageFailure = '';
    pickupJournalChanged();
    return saved;
}

function removePickupJournalEntry(id: string) {
    const key = PICKUP_JOURNAL_V2_PREFIX + id;
    const saved = safeStoreRemove(appLocalStore, key) && safeStoreGet(appLocalStore, key) === null;
    if (!saved) pickupStorageFailure = liveShopScope();
    pickupJournalChanged();
    return saved;
}

export function pickupPendingSummary() {
    const scope = liveShopScope();
    const uid = firebaseState.auth?.currentUser?.uid;
    if (!scope || !uid) return { total: 0, held: 0, reasons: [] };
    const allEntries = readPickupJournal();
    const entries = allEntries.filter((entry) => entry.scope === scope && entry.uid === uid);
    const reasons = new Set<string>(entries.map((entry) => entry.hold || 'recovery-pending'));
    if (allEntries.length >= PICKUP_JOURNAL_MAX) reasons.add('capacity');
    let legacy = 0;
    let cleanupHeld = 0;
    let cleanupPending = 0;
    try {
        const cleanups = readCleanupJournal();
        const valid = new Set(cleanups.map(cleanupJournalEntryKey));
        const prefix = CLEANUP_JOURNAL_KEY + encodeURIComponent(scope) + ':';
        if (cleanupJournalStorageKeys().some((key) => key.startsWith(prefix) && !valid.has(key))) reasons.add('storage-unavailable');
        cleanups.filter((entry) => entry.scope === scope && entry.actorUid === uid && (entry.pickupHold || entry.stage === 'collected' && Number.isSafeInteger(entry.pickupResetEpoch)))
            .forEach((entry) => { cleanupPending++; if (entry.pickupHold) cleanupHeld++; reasons.add(entry.pickupHold || 'recovery-pending'); });
        for (const key of [PICKUP_JOURNAL_KEY, CLEANUP_LEGACY_JOURNAL_KEY]) {
            const old = JSON.parse(safeStoreGet(appLocalStore, key) || '[]');
            if (!Array.isArray(old)) throw new Error('JOURNAL_LEGACY_INVALID');
            legacy += old.filter((entry) => entry && (!entry.scope || entry.scope === scope)).length;
        }
        if (legacy) reasons.add('legacy-proof');
    } catch (e) { reasons.add('storage-unavailable'); }
    if (pickupStorageFailure === scope) reasons.add('storage-unavailable');
    return { total: entries.length + legacy + cleanupPending, held: entries.filter((entry) => !!entry.hold).length + legacy + cleanupHeld, reasons: [...reasons] };
}

export function pickupJournalItemId(value: unknown) {
    return typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value) ? value : '';
}

export function beginPickupIntent(scanDateStr: string | null | undefined, keys: readonly unknown[] | null | undefined, itemId?: string, ownership?: { id?: string; locked?: boolean; kind?: string }) {
    const list = (keys || []).filter((k): k is string => typeof k === 'string' && !!k);
    if (!scanDateStr || !/^[0-9-]+$/.test(scanDateStr) || !list.length) return null;
    const prior = readPickupJournal();
    const scope = liveShopScope();
    const uid = firebaseState.auth?.currentUser?.uid;
    if (!scope || !uid || pickupReadFailed || prior.length >= PICKUP_JOURNAL_MAX) {
        tellMoneyOutcome({ kind: 'pickup-unrecorded' });
        return null;
    }
    const id = ownership?.id || 'pk' + generateUniqueId().slice(3);
    if (safeStoreGet(appLocalStore, PICKUP_JOURNAL_V2_PREFIX + id) !== null) return null;
    const entry: PickupJournalEntry = { id, protocol: ownership?.kind === 'restore' ? 3 : 2, ...(ownership?.kind === 'restore' ? { kind: 'restore' } : {}), stage: 'prepared', owner: pickupPageOwner, locked: ownership?.locked === true, scope, uid, date: scanDateStr, keys: list, at: Date.now() };
    if (pickupJournalItemId(itemId)) entry.item = itemId;
    const serverAt = entry.protocol === 2 ? pickupServerStampNow() : 0;
    if (pickupServerStampValid(serverAt)) entry.serverAt = serverAt;
    if (entry.protocol === 3 && !pickupRestoreEntryValid(entry)) return null;
    if (!writePickupJournal([entry])) {
        tellMoneyOutcome({ kind: 'storage-full' });
        return null;
    }
    pickupIntentsLive.add(id);
    pickupOwners.set(id, { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration, scope, uid, date: scanDateStr });
    return id;
}

export function patchPickupJournalEntry(id: string | null | undefined, patch: PickupJournalPatch | null | undefined) {
    if (!id || !patch) return false;
    const entry = readPickupJournal().find((e) => e.id === id);
    return !!entry && writePickupJournal([{ ...entry, ...patch }]);
}

export function notePickupIntentDone(id: string) {
    patchPickupJournalEntry(id, { pickupDone: true });
}

export function notePickupIntentOwes(id: string | null | undefined) {
    patchPickupJournalEntry(id, { pickupDone: false });
}

function admitPickupKeys(entry: Pick<PickupJournalEntry, 'id' | 'allowedAddKeys'>, keys: readonly string[], patch: PickupJournalPatch = {}) {
    const allowed = entry.allowedAddKeys || [], added = [...new Set(keys)].filter((key) => !allowed.includes(key));
    return patchPickupJournalEntry(entry.id, { ...patch, allowedAddKeys: [...allowed, ...added], ...(added.length ? { pickupDone: false } : {}) });
}

export function addPickupIntentKeys(id: string, keys: readonly unknown[] | null | undefined) {
    const entry = readPickupJournal().find((e) => e.id === id);
    if (!entry) return false;
    return patchPickupJournalEntry(id, { keys: [...new Set([...entry.keys, ...(keys || []).filter((key): key is string => typeof key === 'string' && !!key)])] });
}

export function releasePickupIntent(id: string | null | undefined) {
    if (!id) return;
    pickupIntentsLive.delete(id);
    pickupOwners.delete(id);
    pickupLocks.get(id)?.();
    pickupLocks.delete(id);
}

export function endPickupIntent(id: string | null | undefined, settled?: unknown): Promise<boolean> {
    if (!id) return Promise.resolve(true);
    return Promise.resolve(settled === undefined ? true : settled).then((saved) => {
        const done = saved === true && removePickupJournalEntry(id);
        releasePickupIntent(id);
        return done;
    }, () => { releasePickupIntent(id); return false; });
}

async function acquirePickupIntent(id: string) {
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    if (!locks || typeof locks.request !== 'function') return false;
    let active = true;
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    try {
        await dbOp(new Promise<void>((resolve, reject) => {
            Promise.resolve(locks.request('zoew-pickup-live:' + id, () => {
                if (!active) return;
                pickupLocks.set(id, release);
                resolve();
                return held;
            })).catch(reject);
        }));
        return true;
    } catch (e) {
        active = false;
        release();
        throw e;
    }
}

async function withPickupIntentOwnership(entry: PickupJournalEntry, run: () => Promise<void>): Promise<void> {
    if (entry.owner !== pickupPageOwner && entry.locked !== true) {
        patchPickupJournalEntry(entry.id, { hold: 'recovery-pending' });
        return;
    }
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    if (locks && typeof locks.request === 'function') {
        try { return await locks.request('zoew-pickup-live:' + entry.id, { ifAvailable: true }, (lock) => lock ? run() : undefined); }
        catch (e) { return; }
    }
    if (entry.owner === pickupPageOwner && entry.locked !== true) return run();
    patchPickupJournalEntry(entry.id, { hold: 'recovery-pending' });
}

function pickupTransitionNumber(value: unknown, minimum = 0): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= PICKUP_PROTOCOL_MAX;
}

function pickupTransitionText(value: unknown, maximum: number): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= maximum;
}

function pickupTransitionShape(proof: PickupTransitionView): proof is PickupTransition {
    return !!proof && typeof proof === 'object' && !Array.isArray(proof)
        && pickupTransitionText(proof.intent, 128) && pickupTransitionText(proof.actorUid, 2048)
        && pickupTransitionText(proof.scope, 2048) && pickupTransitionText(proof.itemId, 128)
        && pickupTransitionText(proof.code, 2048) && typeof proof.scanDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(proof.scanDate)
        && pickupTransitionNumber(proof.epoch) && pickupTransitionNumber(proof.birth, 1)
        && pickupTransitionNumber(proof.restored) && pickupTransitionNumber(proof.closedAt)
        && pickupTransitionNumber(proof.changes, 1) && typeof proof.closed === 'boolean'
        && (proof.closed ? proof.closedAt > 0 : proof.closedAt === 0);
}

export function stampPickupTransition(item: PickupRow, previousBarcodes: readonly (ParcelBarcode | null | undefined)[] | null | undefined, intent: string | null | undefined) {
    const entry = readPickupJournal().find((candidate) => candidate.id === intent);
    if (!entry || entry.stage !== 'started' || entry.scope !== liveShopScope() || entry.uid !== firebaseState.auth?.currentUser?.uid
        || !item || item.scanDate !== entry.date || !Array.isArray(previousBarcodes)) return false;
    const previous = new Map(previousBarcodes.filter((barcode) => !!barcode).map((barcode) => [barcode.code, barcode]));
    const changed = barcodeEntriesOf(item.barcodes).map(({ barcode }) => ({ barcode, previous: previous.get(barcode?.code) }))
        .filter((change): change is { barcode: ParcelBarcode; previous: ParcelBarcode } => !!change.barcode && !!change.previous && (change.barcode.isClosed === true) !== (change.previous.isClosed === true));
    changed.forEach(({ barcode }) => { delete barcode.pickupTransition; });
    if (!changed.length) return false;
    const proofs = changed.map(({ barcode }) => ({
        intent: entry.id, actorUid: entry.uid, scope: entry.scope, scanDate: entry.date, itemId: entry.item,
        code: barcode.code, epoch: entry.pickupResetEpoch, birth: barcode.createdAt, restored: barcode.restoredAt ?? 0,
        closed: barcode.isClosed === true, closedAt: barcode.isClosed === true ? barcode.closedAt : 0, changes: changed.length
    }));
    const keys = proofs.map((proof) => pickupBarcodeKey(proof.code));
    if (new Set(keys).size !== keys.length || !proofs.every((proof, index): proof is PickupTransition => pickupTransitionShape(proof) && entry.keys.includes(keys[index])
        && changed[index].previous.createdAt === proof.birth && (changed[index].previous.restoredAt ?? 0) === proof.restored)) return false;
    changed.forEach(({ barcode }, index) => { barcode.pickupTransition = proofs[index]; });
    return true;
}

function pickupOwnReceipts(entry: PickupReceiptEntry, historyItems: PickupRows, trashItems: PickupRows) {
    const found = new Map<string, PickupTransition>();
    let changes = 0;
    for (const item of [...(historyItems || []), ...(trashItems || [])]) {
        if (!item || itemHasRestoreMarkers(item)) continue;
        for (const { barcode } of barcodeEntriesOf(item.barcodes)) {
            const proof = barcode?.pickupTransition;
            if (!proof || proof.intent !== entry.id) continue;
            const key = pickupBarcodeKey(barcode.code);
            if (!pickupTransitionShape(proof) || proof.actorUid !== entry.uid || proof.scope !== entry.scope
                || proof.itemId !== entry.item || proof.scanDate !== entry.date || item.scanDate !== entry.date
                || proof.epoch !== entry.pickupResetEpoch || proof.code !== barcode.code || !entry.keys.includes(key)
                || proof.birth !== barcode.createdAt || proof.restored !== (barcode.restoredAt ?? 0)
                || proof.closed !== (barcode.isClosed === true) || proof.closedAt !== (barcode.isClosed === true ? barcode.closedAt : 0)
                || changes && proof.changes !== changes || found.has(key)) return null;
            changes = proof.changes;
            found.set(key, proof);
        }
    }
    return { found, changes };
}

export function pickupTransitionProofKeys(entry: PickupReceiptEntry, historyItems: PickupRows, trashItems: PickupRows): string[] | null {
    const own = pickupOwnReceipts(entry, historyItems, trashItems);
    return own?.changes && own.found.size === own.changes ? [...own.found].filter(([, proof]) => proof.closed).map(([key]) => key) : null;
}

export function pickupClosedReceiptKeys(entry: Pick<PickupReceiptEntry, 'scope' | 'date' | 'pickupResetEpoch'>, historyItems: PickupRows, trashItems: PickupRows) {
    return [...(historyItems || []), ...(trashItems || [])].filter((item): item is DeletedParcelRow => !!item && item.scanDate === entry.date && !itemHasRestoreMarkers(item))
        .flatMap((item) => barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode))
        .filter((barcode) => {
            const proof = barcode?.pickupTransition;
            return pickupTransitionShape(proof) && proof.closed && proof.scope === entry.scope && proof.scanDate === entry.date
                && proof.epoch === entry.pickupResetEpoch && proof.code === barcode.code && proof.birth === barcode.createdAt
                && proof.restored === (barcode.restoredAt ?? 0) && barcode.isClosed === true && proof.closedAt === barcode.closedAt;
        }).map((barcode) => pickupBarcodeKey(barcode.code));
}

export function admitPickupKeysClosedAgain(id: string | null | undefined, keys: readonly string[], historyItems: PickupRows, trashItems: PickupRows) {
    const stored = () => readPickupJournal().find((candidate) => candidate.id === id);
    const entry = stored(), allowed = entry?.allowedAddKeys;
    if (!entry || !Array.isArray(allowed)) return entry;
    const proven = pickupClosedReceiptKeys(entry, historyItems, trashItems).filter((key) => keys.includes(key) && !allowed.includes(key));
    return proven.length && admitPickupKeys(entry, proven) ? stored() : entry;
}

const PICKUP_TRANSITION_FIELDS: (keyof PickupTransition)[] = ['intent', 'actorUid', 'scope', 'scanDate', 'itemId', 'code', 'epoch', 'birth', 'restored', 'closed', 'closedAt', 'changes'];

function pickupClosePriorReceipt(value: PickupTransitionView): string | null | undefined {
    if (value === undefined || value === null) return null;
    if (!pickupTransitionShape(value) || Object.keys(value).length !== PICKUP_TRANSITION_FIELDS.length) return undefined;
    return JSON.stringify(PICKUP_TRANSITION_FIELDS.map((key) => value[key]));
}

function pickupCloseBasis(item: PickupRow, barcode: ParcelBarcode | null | undefined): PickupCloseTarget | null {
    const prior = pickupClosePriorReceipt(barcode?.pickupTransition);
    const closed = barcode?.isClosed === true;
    const closedAt = closed ? barcode.closedAt : 0;
    if (!barcode || !pickupTransitionText(barcode.code, 2048) || !pickupTransitionNumber(barcode.createdAt, 1)
        || !pickupTransitionNumber(barcode.restoredAt ?? 0) || !pickupTransitionNumber(closedAt, closed ? 1 : 0)
        || !closed && barcode.closedAt != null || prior === undefined) return null;
    return { key: pickupBarcodeKey(barcode.code), code: barcode.code, birth: barcode.createdAt,
        restored: barcode.restoredAt ?? 0, closed, closedAt, identity: barcodeSignIdentity(item, barcode), prior };
}

function pickupClosePriorValid(prior: unknown) {
    if (prior === null) return true;
    if (!pickupTransitionText(prior, 16384)) return false;
    try {
        const values = JSON.parse(prior);
        if (!Array.isArray(values) || values.length !== PICKUP_TRANSITION_FIELDS.length) return false;
        return pickupClosePriorReceipt(Object.fromEntries(PICKUP_TRANSITION_FIELDS.map((key, index) => [key, values[index]]))) === prior;
    } catch (e) { return false; }
}

function pickupCloseBasisSame(a: PickupCloseTarget | null | undefined, b: PickupCloseTarget | null | undefined) {
    return !!a && !!b && (['key', 'code', 'birth', 'restored', 'closed', 'closedAt', 'identity', 'prior'] as const).every((key) => a[key] === b[key]);
}

function pickupRestorePlanValid(entry: PickupJournalEntry | null | undefined): entry is PickupRestoreEntry {
    const plan = entry?.restorePlan;
    if (entry?.protocol !== 3 || entry.kind !== 'restore' || entry.stage !== 'started' || entry.closePlan !== undefined
        || !plan || typeof plan !== 'object' || Array.isArray(plan) || Object.keys(plan).length !== 6 || plan.v !== 1
        || !trashConsumptionValid(plan.consumption) || plan.consumption.kind !== 'restore'
        || plan.consumption.actorUid !== entry.uid || plan.consumption.scope !== entry.scope || plan.consumption.targetId !== entry.item
        || !plan.finalization || typeof plan.finalization !== 'object' || Array.isArray(plan.finalization) || Object.keys(plan.finalization).length !== 3
        || plan.finalization.token !== plan.consumption.token || plan.finalization.targetId !== entry.item || !pickupTransitionNumber(plan.finalization.finalizedAt, 1)
        || typeof plan.phone !== 'string' || plan.phone.length > 2048 || !pickupTransitionText(plan.phoneKey, 256)
        || !Array.isArray(plan.targets) || !Array.isArray(entry.keys) || plan.targets.length > entry.keys.length) return false;
    const keys = new Set();
    return plan.targets.every(target => {
        if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).length !== 9 || !pickupTransitionText(target.code, 2048)
            || target.key !== pickupBarcodeKey(target.code) || !entry.keys.includes(target.key) || keys.has(target.key)
            || !pickupTransitionNumber(target.birth, 1) || !pickupTransitionNumber(target.restored) || target.closed !== true || !pickupTransitionNumber(target.closedAt, 1)
            || !pickupTransitionText(target.identity, 8192) || target.prior !== null || target.scanIntent !== null && (typeof target.scanIntent !== 'string' || !/^scan_[a-f0-9]{32}$/.test(target.scanIntent))) return false;
        keys.add(target.key);
        return true;
    });
}

function pickupRestoreEntryValid(entry: PickupJournalEntry) {
    const fields = ['id', 'protocol', 'kind', 'stage', 'owner', 'locked', 'scope', 'uid', 'date', 'keys', 'at', 'item', 'pickupResetEpoch', 'allowedAddKeys', 'restorePlan', 'transitionKnown', 'pickupDone', 'hold', 'collectedTries', 'commitTries', 'commitRefusedAt', 'existingOnly', 'outcome'];
    if (entry.kind !== 'restore' || entry.stage !== 'prepared' && entry.stage !== 'started' || Object.keys(entry).some(key => !fields.includes(key))
        || !pickupTransitionText(entry.id, 128) || !pickupTransitionText(entry.owner, 128) || typeof entry.locked !== 'boolean'
        || !pickupTransitionText(entry.scope, 2048) || !pickupTransitionText(entry.uid, 2048) || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)
        || !pickupJournalItemId(entry.item) || !pickupTransitionNumber(entry.at, 1) || !entry.keys.length || new Set(entry.keys).size !== entry.keys.length
        || entry.keys.some(key => !pickupTransitionText(key, 768)) || entry.transitionKnown !== undefined && typeof entry.transitionKnown !== 'boolean'
        || entry.pickupDone !== undefined && typeof entry.pickupDone !== 'boolean' || entry.existingOnly !== undefined && typeof entry.existingOnly !== 'boolean'
        || entry.hold !== undefined && !pickupTransitionText(entry.hold, 64) || entry.collectedTries !== undefined && !pickupTransitionNumber(entry.collectedTries)
        || entry.commitTries !== undefined && !pickupTransitionNumber(entry.commitTries) || entry.commitRefusedAt !== undefined && !pickupTransitionNumber(entry.commitRefusedAt)
        || entry.outcome !== undefined && entry.outcome !== 'not-applied') return false;
    const captured = entry.pickupResetEpoch !== undefined || entry.allowedAddKeys !== undefined;
    if ((captured || entry.stage === 'started') && (!pickupTransitionNumber(entry.pickupResetEpoch) || !Array.isArray(entry.allowedAddKeys)
        || new Set(entry.allowedAddKeys).size !== entry.allowedAddKeys.length || entry.allowedAddKeys.some(key => !entry.keys.includes(key)))) return false;
    return entry.restorePlan === undefined ? entry.transitionKnown !== true && entry.pickupDone !== true : pickupRestorePlanValid(entry);
}

function pickupJournalStarted(entry: PickupJournalEntry | null | undefined): entry is PickupJournalEntry {
    return entry?.stage === 'started' && (entry.protocol === 2 && entry.kind === undefined && entry.restorePlan === undefined
        || entry.protocol === 3 && pickupRestorePlanValid(entry));
}

async function readPickupNode(context: PickupOwner, path: string): Promise<unknown> {
    const ref = context.sdk.ref(context.db, path), url = txRestUrl(ref);
    const value = url ? await txReadServerValue(url, TX_ROOT_READ_TIMEOUT_MS) : (await dbOp(context.sdk.get(ref))).val();
    if (!pickupContextIsCurrent(context)) throw new Error('PICKUP_CONTEXT_CHANGED');
    return value;
}

async function readPickupRestoreEvidence(entry: PickupJournalEntry, context: PickupOwner, truth: PickupTruth): Promise<{ landed: boolean; proof: PickupRestoreProof | null } | null> {
    if (!pickupContextIsCurrent(context) || !pickupRestorePlanValid(entry) || entry.uid !== context.uid || entry.scope !== context.scope || entry.date !== context.date) return null;
    const plan = entry.restorePlan;
    const [finalization, consumption] = await Promise.all([readPickupNode(context, 'zoew_restore_finalizations/' + plan.consumption.sourceId),
        readPickupNode(context, 'zoew_trash_consumptions/' + plan.consumption.sourceId)]);
    const landed = txSameValue(plan.finalization, finalization) && trashConsumptionSame(plan.consumption, consumption);
    return { landed, proof: landed ? pickupRestoreProof(entry, context, truth) : null };
}

function pickupRestoreProof(entry: PickupRestoreEntry, context: PickupOwner, truth: PickupTruth): PickupRestoreProof | null {
    const plan = entry.restorePlan, epoch = entry.pickupResetEpoch;
    if (epoch === undefined || !pickupContextIsCurrent(context) || pickupRecoveryRowBusy(entry, truth)) return null;
    const item = truth.history.find(item => item.id === entry.item);
    if (plan.targets.length && (!item || item.scanDate !== entry.date || itemHasRestoreMarkers(item) || item.phone !== plan.phone || getPickupPhoneKey(item) !== plan.phoneKey)) return null;
    const records = [...truth.history, ...truth.trash].flatMap(item => barcodeEntriesOf(item?.barcodes).map(({ barcode, index }) => ({ item, barcode, index })));
    const guards: PickupRestoreGuard[] = [];
    if (!plan.targets.every(target => {
        const found = records.filter(({ barcode }) => pickupBarcodeKey(barcode?.code) === target.key);
        if (found.length !== 1 || found[0].item !== item || !pickupTransitionNumber(found[0].index)
            || !Object.prototype.hasOwnProperty.call(item.barcodes, String(found[0].index)) || item.barcodes?.[found[0].index] !== found[0].barcode
            || (found[0].barcode.scanIntent ?? null) !== target.scanIntent
            || !pickupCloseBasisSame(pickupCloseBasis(item, found[0].barcode), target)) return false;
        const consumed = plan.consumption;
        guards.push({ v: 1, sourceId: consumed.sourceId, token: consumed.token, targetId: consumed.targetId, finalizedAt: plan.finalization.finalizedAt,
            generation: consumed.generation, deletedAt: consumed.deletedAt, rowBirth: consumed.rowBirth, actorUid: consumed.actorUid, scope: consumed.scope,
            phone: plan.phone, phoneKey: plan.phoneKey, date: entry.date, epoch,
            target: { slot: String(found[0].index), key: target.key, code: target.code, birth: target.birth, restored: target.restored, closedAt: target.closedAt, scanIntent: target.scanIntent ?? '' } });
        return true;
    })) return null;
    const current = readPickupJournal().find(candidate => candidate.id === entry.id);
    if (!pickupContextIsCurrent(context) || !current || !(['id', 'protocol', 'kind', 'stage', 'uid', 'scope', 'date', 'item', 'pickupResetEpoch', 'keys', 'restorePlan'] as const)
        .every(key => txSameValue(current[key], entry[key]))) return null;
    return { keys: plan.targets.map(target => target.key), guards };
}

function pickupCloseTimestamp(plan: PickupClosePlan | null | undefined) {
    const legacy = !!plan && Object.prototype.hasOwnProperty.call(plan, 'at');
    const current = !!plan && Object.prototype.hasOwnProperty.call(plan, 'serverTransitionAt');
    return legacy === current ? undefined : current ? plan.serverTransitionAt : plan?.at;
}

function pickupClosePlanValid(entry: PickupJournalEntry | null | undefined): entry is PickupPlannedEntry {
    const plan = entry?.closePlan;
    if (!plan || Object.keys(plan).length !== 5 || plan.v !== 1 || typeof plan.desiredClosed !== 'boolean'
        || typeof plan.whole !== 'boolean' || !pickupTransitionNumber(pickupCloseTimestamp(plan), 1) || !Array.isArray(plan.targets) || !plan.targets.length
        || !Array.isArray(entry.keys) || plan.targets.length !== entry.keys.length || !pickupJournalItemId(entry.item)) return false;
    const keys = new Set();
    return plan.targets.every((target) => {
        if (!target || Object.keys(target).length !== 8 || !pickupTransitionText(target.code, 2048)
            || target.key !== pickupBarcodeKey(target.code) || !entry.keys.includes(target.key) || keys.has(target.key)
            || !pickupTransitionNumber(target.birth, 1) || !pickupTransitionNumber(target.restored)
            || typeof target.closed !== 'boolean' || !pickupTransitionNumber(target.closedAt, target.closed ? 1 : 0)
            || !target.closed && target.closedAt !== 0 || !pickupTransitionText(target.identity, 8192)
            || !pickupClosePriorValid(target.prior)) return false;
        keys.add(target.key);
        return true;
    });
}

function createPickupClosePlan(entry: PickupJournalEntry | null | undefined, item: PickupRow, desiredClosed: boolean, whole: boolean, at = 0): PickupClosePlan | null {
    if (!entry || !item || item.scanDate !== entry.date || typeof desiredClosed !== 'boolean') return null;
    const bases = barcodeEntriesOf(item.barcodes).filter(({ barcode }) => entry.keys.includes(pickupBarcodeKey(barcode?.code)))
        .map(({ barcode }) => pickupCloseBasis(item, barcode));
    const targets = bases.filter((basis) => !!basis);
    if (targets.length !== bases.length) return null;
    const plan: PickupClosePlan = { v: 1, desiredClosed, whole: whole === true, serverTransitionAt: desiredClosed && at > 0 ? at : getServerNow(), targets };
    return pickupClosePlanValid({ ...entry, closePlan: plan }) ? plan : null;
}

function pickupClosePlanState(entry: PickupJournalEntry, item: PickupRow): PickupClosePlanState {
    if (!pickupClosePlanValid(entry) || !item || item.scanDate !== entry.date) return { kind: 'conflict' };
    const plan = entry.closePlan;
    const all = barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcode);
    if (plan.whole && all.length !== plan.targets.length) return { kind: 'conflict' };
    const barcodes = plan.targets.map((target) => all.filter((barcode) => pickupBarcodeKey(barcode?.code) === target.key));
    if (barcodes.some((found) => found.length !== 1)) return { kind: 'conflict' };
    const selected = barcodes.map((found) => found[0]);
    if (selected.some((barcode) => barcode.trashClaim !== undefined || barcode.trashClaimAt !== undefined)) return { kind: 'conflict', claimed: true };
    if (!plan.desiredClosed && selected.some(barcodeZtoSigned)) return { kind: 'conflict', signed: true };
    const bases = selected.map((barcode) => pickupCloseBasis(item, barcode));
    const changed = plan.targets.filter((target) => target.closed !== plan.desiredClosed);
    const marks = (plan.desiredClosed ? changed : plan.targets).map((target) => ({ key: target.key, phoneKey: getPickupPhoneKey(item), closed: plan.desiredClosed }));
    if (bases.every((basis, index) => pickupCloseBasisSame(basis, plan.targets[index]))) return { kind: 'before', marks, selected };
    const proven = pickupTransitionProofKeys(entry, [item], []);
    if (changed.length && proven && selected.every((barcode, index) => {
        const target = plan.targets[index];
        if (target.closed === plan.desiredClosed) return pickupCloseBasisSame(bases[index], target);
        const proof = barcode.pickupTransition;
        return !!bases[index] && bases[index].birth === target.birth && bases[index].restored === target.restored
            && bases[index].identity === target.identity && proof?.intent === entry.id && proof.changes === changed.length
            && proof.closed === plan.desiredClosed && proof.closedAt === (plan.desiredClosed ? pickupCloseTimestamp(plan) : 0);
    })) return { kind: 'applied', marks, selected };
    return { kind: 'conflict' };
}

function pickupCloseAddsNothingAdmitted(entry: PickupJournalEntry): entry is PickupPlannedEntry & PickupAdmittedEntry {
    const allowed = entry.allowedAddKeys;
    return pickupClosePlanValid(entry) && entry.protocol !== 3 && entry.closePlan.desiredClosed === true && entry.transitionKnown !== true
        && Array.isArray(allowed)
        && !entry.closePlan.targets.some((target) => target.closed !== true && allowed.includes(target.key));
}

function pickupClosePlanNeverLanded(entry: PickupJournalEntry, historyItems: readonly DeletedParcelRow[], trashItems: readonly DeletedParcelRow[]) {
    if (!pickupCloseAddsNothingAdmitted(entry)) return false;
    const records = [...historyItems, ...trashItems].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => ({ item, barcode })));
    if (records.some(({ barcode }) => barcode?.pickupTransition?.intent === entry.id)) return false;
    const item = historyItems.find((candidate) => candidate?.id === entry.item);
    if (!item || item.scanDate !== entry.date || item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item)
        || pickupClosePlanState(entry, item).kind !== 'conflict') return false;
    return entry.closePlan.targets.some((target) => {
        if (target.closed === entry.closePlan.desiredClosed) return false;
        const matches = records.filter(({ barcode }) => pickupBarcodeKey(barcode?.code) === target.key);
        if (matches.length !== 1 || matches[0].item !== item) return false;
        const barcode = matches[0].barcode;
        return barcode.trashClaim === undefined && barcode.trashClaimAt === undefined && pickupCloseBasisSame(pickupCloseBasis(item, barcode), target);
    });
}

function pickupTargetsAtRest(entry: Pick<PickupJournalEntry, 'date'>, targets: readonly PickupCloseTarget[], historyItems: readonly DeletedParcelRow[], trashItems: readonly DeletedParcelRow[]) {
    const found = new Map<string, PickupBarcodeHolder[]>(targets.map((target) => [target.key, []]));
    for (const item of [...historyItems, ...trashItems]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) found.get(pickupBarcodeKey(barcode?.code))?.push({ item, barcode });
    }
    const resting = targets.map((target) => ({ target, copies: found.get(target.key) || [] }));
    return resting.every(({ target, copies }) => {
        if (copies.length !== 1) return false;
        const { item, barcode } = copies[0];
        return pickupCloseBasis(item, barcode)?.birth === target.birth && item.scanDate === entry.date && !item.clearClaim && !itemHasRestoreMarkers(item)
            && !rowOperationActive(item) && barcode.trashClaim === undefined && barcode.trashClaimAt === undefined
            && (!trashItems.includes(item) || item.trashReason !== undefined && ['delete', 'remove', 'returned'].includes(item.trashReason) || item.trashReason === 'pickup' && barcode.isClosed === true);
    }) ? resting.map(({ target, copies }) => ({ target, ...copies[0], mark: pickupCopyMarks(copies[0].item, trashItems.includes(copies[0].item)).find((mark) => mark.key === target.key) })) : null;
}

export async function pickupKeysReleased(keys: readonly string[], context: PickupOwner) {
    const owned = await Promise.all(keys.map((key) => readPickupNode(context, 'zoew_barcode_registry/' + key)));
    return keys.filter((_, index) => owned[index] === null);
}

async function pickupEndedKeys(targets: readonly PickupCloseTarget[], context: PickupOwner, truth: PickupTruth) {
    const births = new Map<string, (number | undefined)[]>(targets.map((target) => [target.key, []]));
    for (const item of [...truth.history, ...truth.trash]) {
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) births.get(pickupBarcodeKey(barcode?.code))?.push(barcode?.createdAt);
    }
    const ended: string[] = [];
    for (const target of targets) {
        const found = births.get(target.key) || [], birth = found[0];
        if (found.length ? found.length === 1 && birth !== undefined && birth > target.birth
            : (await pickupKeysReleased([target.key], context)).length) ended.push(target.key);
    }
    return ended;
}

async function pickupPlanSettled(entry: PickupPlannedEntry, context: PickupContext, truth: PickupTruth, resetChanged: boolean, ended: readonly string[]) {
    const closing = entry.closePlan.desiredClosed, changed = entry.closePlan.targets.filter((target) => target.closed !== closing);
    const own = truth.history.find((item) => item?.id === entry.item), receipts = pickupOwnReceipts(entry, truth.history, truth.trash);
    if (!receipts || receipts.changes && receipts.changes !== changed.length || closing && !pickupCloseAddsNothingAdmitted(entry)
        || own && pickupClosePlanState(entry, own).kind === 'before') return null;
    const resting = pickupTargetsAtRest(entry, changed.filter((target) => !ended.includes(target.key)), truth.history, truth.trash);
    const open = resting?.filter(({ barcode }) => barcode.isClosed !== true).map(({ target }) => target.key);
    if (!resting || resetChanged) return open || null;
    const day = await readPickupDay(context), set = pickupSetFromRecord(day), proven = pickupClosedReceiptKeys(entry, truth.history, truth.trash);
    if (pickupMetadata(day).revision !== context.revision || !pickupDayAgrees(day)) return null;
    return !closing || resting.every(({ target, barcode: { pickupTransition: receipt }, mark }) => {
        if (!mark?.closed) return true;
        const counted = Object.prototype.hasOwnProperty.call(set, target.key);
        if (counted && set[target.key] !== mark.phoneKey || target.prior !== null && receipt?.intent === JSON.parse(target.prior)[0]) return false;
        return proven.includes(target.key) || counted && receipt === undefined;
    }) ? open : null;
}

function pickupRestoreExpired(entry: PickupJournalEntry) {
    const bounds = getServerClockBounds();
    return !!entry.restorePlan && !!bounds && bounds.lowerMs - entry.restorePlan.finalization.finalizedAt > NATIVE_RECEIPT_RETENTION_MS;
}

function pickupRestoreCannotLand(entry: PickupJournalEntry, truth: PickupTruth) {
    const plan = entry.restorePlan;
    if (!plan) return true;
    const claim = truth.trash.find((item) => item.id === plan.consumption.sourceId)?.restoreClaim;
    return claim?.token !== plan.consumption.token || claim.targetId !== plan.consumption.targetId || pickupRestoreExpired(entry);
}

async function pickupRestoreMovedKeys(entry: PickupRestorePlanned, context: PickupOwner, truth: PickupTruth) {
    const targets = entry.restorePlan.targets, records = [...truth.history, ...truth.trash].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode));
    if (targets.some((target) => records.some((barcode) => pickupBarcodeKey(barcode?.code) === target.key
        && (barcode.scanIntent ?? null) !== target.scanIntent && !(barcode.createdAt !== undefined && barcode.createdAt > target.birth)))) return null;
    const ended = await pickupEndedKeys(targets, context, truth), alive = targets.filter((target) => !ended.includes(target.key));
    return pickupTargetsAtRest(entry, alive, truth.history, truth.trash) && alive.map((target) => target.key);
}

function pickupRetireOpenGroups(entry: PickupPlannedEntry, historyItems: readonly DeletedParcelRow[], trashItems: readonly DeletedParcelRow[]): PickupCollectedGroup[] {
    const keys = entry.closePlan.targets.filter((target) => target.closed !== entry.closePlan.desiredClosed).map((target) => target.key);
    const groups = new Map<string, string[]>();
    for (const item of [...historyItems, ...trashItems]) {
        const itemId = pickupJournalItemId(item?.id);
        for (const { barcode } of barcodeEntriesOf(item?.barcodes)) {
            const key = pickupBarcodeKey(barcode?.code);
            if (!itemId || barcode?.isClosed || !keys.includes(key)) continue;
            groups.set(itemId, [...(groups.get(itemId) || []), key]);
        }
    }
    return [...groups];
}

async function settlePickupCollected(entry: PickupJournalEntry, groups: readonly PickupCollectedGroup[], isCurrent: PickupCurrent) {
    for (const [itemId, keys] of groups) {
        const report: { refused?: boolean } = {};
        const synced = await reconcileCollectedHistory(itemId, keys, undefined, undefined, true, report);
        if (!isCurrent()) return false;
        if (synced !== true) {
            if (report.refused === true) notePickupCollectedRefused(readPickupJournal().find((e) => e.id === entry.id) || entry);
            return false;
        }
    }
    return true;
}

function pickupPlanMoney(plan: PickupClosePlan) {
    return plan.desiredClosed ? plan.targets.filter((target) => !target.closed).map((target) => ({ ...target, closedAt: pickupCloseTimestamp(plan) })) : plan.targets;
}

async function dropEndedCollected(entry: PickupJournalEntry, targets: readonly { key: string; closedAt?: number }[], isCurrent: PickupCurrent) {
    const marks = targets.map((target) => ({ key: target.key, day: collectedDayOfStamp(target.closedAt), value: null })).filter((mark) => mark.day);
    if (!marks.length) return true;
    const saved = await dbOp(commitCollectedMarks(marks, true));
    if (saved !== true && isCurrent()) notePickupCollectedRefused(readPickupJournal().find((candidate) => candidate.id === entry.id) || entry);
    return saved === true;
}

async function pickupEndedMarks(entry: PickupPlannedEntry & PickupAdmittedEntry, context: PickupContext, truth: PickupTruth, ended: readonly string[], landed: boolean) {
    const targets = entry.closePlan.targets.filter((target) => ended.includes(target.key) && entry.allowedAddKeys.includes(target.key));
    if (!targets.length) return [];
    const bounds = getServerClockBounds();
    if (!bounds) return null;
    const known = new Set([...truth.history, ...truth.trash].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => pickupBarcodeKey(barcode?.code))));
    const days = Array.from({ length: DAILY_COLLECTED_KEEP_DAYS }, (_, index) => getZoneDateKey(bounds.upperMs, -index)), marks: PickupMark[] = [];
    for (const { key, closedAt } of targets) {
        const closedDay = collectedDayOfStamp(closedAt), counted = Object.prototype.hasOwnProperty.call(context.present, key);
        if (closedDay < collectedRetentionCutoffKey(bounds.upperMs) || (counted ? entry.pickupDone === true : landed || known.has(key))) continue;
        const leaves = await Promise.all([closedDay, ...days.filter((day) => day > closedDay)].map((day) => readPickupNode(context, `zoew_daily_collected_cod_dod/${day}/${key}`)));
        const paid = leaves.some((leaf) => leaf !== null);
        if (paid !== counted) marks.push({ key, phoneKey: entry.phoneKey || getPickupPhoneKey({ id: entry.item }), closed: paid });
    }
    return marks;
}

function pickupForeignCloseTargets(entry: PickupJournalEntry, historyItems: readonly DeletedParcelRow[], trashItems: readonly DeletedParcelRow[]) {
    if (!pickupClosePlanValid(entry) || !entry.closePlan.targets.some((target) => target.closed !== entry.closePlan.desiredClosed)) return null;
    const item = historyItems.find((item) => item?.id === entry.item);
    if (!item || item.scanDate !== entry.date || item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item)) return null;
    const plan = entry.closePlan;
    const records = [...historyItems, ...trashItems].flatMap((item) => barcodeEntriesOf(item?.barcodes).map(({ barcode }) => ({ item, barcode, key: pickupBarcodeKey(barcode?.code) })));
    const selected = records.filter((record) => entry.keys.includes(record.key));
    if (selected.length !== plan.targets.length || selected.some((record) => record.item !== item)
        || plan.whole && barcodeEntriesOf(item.barcodes).length !== plan.targets.length) return null;
    const groups = new Map<string, (PickupBarcodeHolder & { key: string })[]>();
    for (const record of records) {
        const id = record.barcode?.pickupTransition?.intent;
        if (id) {
            const group = groups.get(id);
            if (group) group.push(record);
            else groups.set(id, [record]);
        }
    }
    if (groups.has(entry.id)) return null;
    const checked = new Set<string>();
    const targets: (PickupMark & { required: boolean })[] = [];
    for (const target of plan.targets) {
        const matches = selected.filter((record) => record.key === target.key);
        if (matches.length !== 1) return null;
        const barcode = matches[0].barcode, basis = pickupCloseBasis(item, barcode);
        if (!basis || barcode.trashClaim !== undefined || barcode.trashClaimAt !== undefined
            || basis.closed !== plan.desiredClosed || !plan.desiredClosed && barcodeZtoSigned(barcode)) return null;
        const changed = target.closed !== plan.desiredClosed;
        if (changed && plan.desiredClosed && entry.allowedAddKeys?.includes(target.key)) return null;
        if (!changed) {
            if (!pickupCloseBasisSame(basis, target)) return null;
        } else {
            const proof = barcode.pickupTransition;
            if (!proof || pickupClosePriorReceipt(proof) === undefined || proof.intent === entry.id
                || target.prior !== null && proof.intent === JSON.parse(target.prior)[0]
                || proof.scope !== entry.scope || proof.scanDate !== entry.date || proof.itemId !== entry.item
                || proof.epoch !== entry.pickupResetEpoch || basis.birth !== target.birth || basis.restored !== target.restored || basis.identity !== target.identity) return null;
            if (!checked.has(proof.intent)) {
                const group = groups.get(proof.intent) || [];
                if (group.some(({ key }) => records.filter((record) => record.key === key).length !== 1)
                    || group.some(({ item, barcode }) => item.clearClaim || itemHasRestoreMarkers(item) || rowOperationActive(item) || barcode.trashClaim !== undefined
                        || barcode.trashClaimAt !== undefined || pickupClosePriorReceipt(barcode.pickupTransition) === undefined)) return null;
                const foreign = { ...entry, id: proof.intent, uid: proof.actorUid, keys: group.map((record) => record.key) };
                if (pickupTransitionProofKeys(foreign, [...new Set(group.map((record) => record.item))], []) === null) return null;
                checked.add(proof.intent);
            }
        }
        targets.push({ key: target.key, phoneKey: getPickupPhoneKey(item), closed: plan.desiredClosed, required: changed || !plan.desiredClosed });
    }
    return targets;
}

function pickupDayMapsMalformed(day: PickupRecord) {
    return [day?.pickedUpBarcodes, day?.pickedUpPhones].some((map) => map != null && (typeof map !== 'object' || Array.isArray(map)));
}

function pickupDayAgrees(day: PickupRecord) {
    const set = pickupSetFromRecord(day);
    return !pickupDayMapsMalformed(day) && !Object.values(set).some((phone) => typeof phone !== 'string' || !phone)
        && day?.packagesPickedUp === pickupSetSize(set) && txSameValue(day?.pickedUpPhones || {}, tallyPickupPhones(set));
}

async function pickupForeignCloseSatisfied(entry: PickupJournalEntry, context: PickupOwner) {
    if (!pickupContextIsCurrent(context) || !pickupClosePlanValid(entry)) return false;
    const before = await readPickupDay(context), metadata = pickupMetadata(before);
    if (!metadata.revision || metadata.epoch !== entry.pickupResetEpoch) return false;
    const truth = await readPickupTruthViews();
    const after = await readPickupDay(context);
    if (!txSameValue(before, after)) return false;
    const targets = pickupForeignCloseTargets(entry, truth.history, truth.trash);
    if (!targets) return false;
    const set = pickupSetFromRecord(after);
    if (!pickupDayAgrees(after)) return false;
    if (!targets.every((target) => target.closed
        ? (!target.required && !Object.prototype.hasOwnProperty.call(set, target.key) || set[target.key] === target.phoneKey)
        : !Object.prototype.hasOwnProperty.call(set, target.key))) return false;
    const current = readPickupJournal().find((candidate) => candidate.id === entry.id);
    if (!pickupContextIsCurrent(context) || current?.stage !== 'started' || current.transitionKnown === true
        || !(['id', 'uid', 'scope', 'date', 'item', 'pickupResetEpoch', 'keys', 'closePlan', 'allowedAddKeys'] as const).every((key) => txSameValue(current[key], entry[key]))) return false;
    return { item: truth.history.find((item) => item.id === entry.item), record: after };
}

type PickupCloseApplication = { kind: string; item?: PickupRow; marks?: PickupMark[]; signed?: boolean; claimed?: boolean; restoreHeld?: boolean };

function applyPickupClosePlan(entry: PickupJournalEntry | null | undefined, item: PickupRow): PickupCloseApplication {
    if (!entry || entry.stage !== 'started' || entry.scope !== liveShopScope() || entry.uid !== firebaseState.auth?.currentUser?.uid) return { kind: 'conflict' };
    const prepared = preparePickupClose(item, entry.date);
    if (!prepared.item || !item) return { kind: 'conflict', restoreHeld: prepared.restoreHeld };
    const state = pickupClosePlanState(entry, item);
    const plan = entry.closePlan, transitionAt = pickupCloseTimestamp(plan);
    if (state.kind !== 'before' || !plan || transitionAt === undefined) return { ...state, item };
    const previous = state.selected.map((barcode) => ({ ...barcode }));
    const changing = state.selected.filter((barcode) => (barcode.isClosed === true) !== plan.desiredClosed);
    changing.forEach((barcode) => applyBarcodeCloseState(barcode, plan.desiredClosed, transitionAt));
    const wasClosed = item.isClosed === true && typeof item.closedAt === 'number';
    item.isClosed = barcodeEntriesOf(item.barcodes).every(({ barcode }) => barcode.isClosed);
    if (item.isClosed) { if (changing.length || !wasClosed) item.closedAt = latestBarcodeCloseStamp(item, transitionAt); }
    else delete item.closedAt;
    if (plan.desiredClosed) { delete item.callMark; delete item.callMarkTime; }
    if (changing.length && !stampPickupTransition(item, previous, entry.id)) return { kind: 'conflict' };
    return { ...state, item };
}

function pickupCloseAcknowledgedKeys(entry: PickupJournalEntry, item: PickupRow): string[] | null {
    const state = pickupClosePlanState(entry, item), plan = entry.closePlan;
    if (state.kind === 'applied') return state.marks.filter((mark) => mark.closed).map((mark) => mark.key);
    if (state.kind === 'before' && plan?.targets.every((target) => target.closed === plan.desiredClosed)) return [];
    return null;
}

async function replayPickupClosePlan(entry: PickupPlannedEntry, context: PickupOwner) {
    const clock = captureClockOperation();
    if (!clock.current()) return null;
    const ref = context.sdk.ref<ParcelRow>(context.db, 'zoew_scan_history_cod_dod/' + entry.item);
    const result = await dbOp(context.sdk.runTransaction(ref, (item) => {
        if (!pickupContextIsCurrent(context) || !clock.current()) return;
        const current = readPickupJournal().find((candidate) => candidate.id === entry.id);
        if (!current || JSON.stringify(current.closePlan) !== JSON.stringify(entry.closePlan)) return;
        const applied = applyPickupClosePlan(current, item);
        return applied.kind === 'conflict' ? undefined : applied.item;
    }));
    if (!pickupContextIsCurrent(context) || result?.committed !== true) return null;
    return pickupCloseAcknowledgedKeys(entry, result.snapshot?.val());
}

export function preparePickupClose(item: PickupRow, date: string): { item: PickupRow; restoreHeld: boolean } {
    if (!item) return { item, restoreHeld: false };
    if (rowOperationActive(item) || item.clearClaim || (item.scanDate || getFormattedDate()) !== date) return { item: undefined, restoreHeld: false };
    dropStaleRestoreMarkers(item);
    const restoreHeld = itemHasRestoreMarkers(item);
    return { item: restoreHeld ? undefined : normalizeBarcodesOf(item), restoreHeld };
}

export function failPickupClose(journal: { cancel: () => unknown; finish: (collected?: unknown) => unknown }, error: PickupFailure, heal: (error: PickupFailure) => unknown): boolean {
    const undone = error?.txOutcome === 'not-applied' || error?.txOutcome !== 'unknown' && pickupTransactionDenied(error);
    if (undone) journal.cancel();
    journal.finish(undone ? heal(Object.assign(new Error('Pickup close refused'), { txOutcome: 'not-applied' as const })) : heal(error));
    return undone;
}

export function pickupIntentTracker(isCurrent: PickupCurrent, itemId?: string, kind?: string) {
    let intent: string | null = null;
    let commit: PickupApplied['commit'] = null;
    let pickupCommit: PickupApplied['commit'] = null;
    let pickupCommitKeys = new Set<string>();
    const markSignaturesOf = (applied: PickupApplied) => new Set<string>((applied?.marks || []).filter((m) => m && m.key)
        .map((m) => (applied?.existingOnly === true ? 'E' : 'A') + '\0' + m.key + '\0' + (m.closed ? '1:' + (m.phoneKey || '') : '0')));
    const eitherPickupTrue = (first: unknown, second: unknown) => new Promise<unknown>((resolve) => {
        let pending = 2;
        let settled = false;
        const onValue = (value: unknown) => {
            if (settled) return;
            if (value === true) { settled = true; resolve(true); return; }
            if (--pending === 0) { settled = true; resolve(value); }
        };
        Promise.resolve(first).then(onValue, () => onValue(null));
        Promise.resolve(second).then(onValue, () => onValue(null));
    });
    let context: PickupContext | null = null;
    let admissionFailed = false;
    let transitionKnown = false;
    let everProposed = false;
    let closeClock: ReturnType<typeof captureClockOperation> | null = null;
    let pinnedCloseAt = 0;
    const start = (closePlan?: PickupClosePlan | null, phoneKey?: string) => {
        const saved = !!context && isCurrent() && patchPickupJournalEntry(intent, { stage: 'started', ...(closePlan ? { closePlan } : {}), ...(phoneKey ? { phoneKey } : {}) });
        if (!saved) admissionFailed = true;
        return saved;
    };
    return {
        context: () => context,
        startClose: (item: PickupRow, desiredClosed: boolean, whole = false, at = 0) => {
            closeClock = captureClockOperation();
            pinnedCloseAt = desiredClosed && Number.isSafeInteger(at) && at > 0 ? at : 0;
            if (!closeClock.current()) {
                tellMoneyOutcome({ kind: 'pickup-clock-unsure' });
                return false;
            }
            const entry = readPickupJournal().find((entry) => entry.id === intent);
            if (!entry || new Set(entry.keys).size !== entry.keys.length
                || barcodeEntriesOf(item?.barcodes).filter(({ barcode }) => entry.keys.includes(pickupBarcodeKey(barcode?.code))).length > entry.keys.length) return false;
            const plan = createPickupClosePlan(entry, item, desiredClosed, whole, pinnedCloseAt);
            if (plan?.desiredClosed && plan.targets.some((target) => !target.closed && entry.allowedAddKeys?.includes(target.key))) {
                if (entry.stage === 'prepared' && entry.owner === pickupPageOwner && context?.intent === entry.id
                    && context.uid === entry.uid && context.scope === entry.scope && pickupContextIsCurrent(context)) removePickupJournalEntry(entry.id);
                tellMoneyOutcome({ kind: 'pickup-mismatch' });
                return false;
            }
            return start(plan, plan ? getPickupPhoneKey(item) : undefined);
        },
        applyClose: (item: PickupRow): PickupCloseApplication | null => {
            if (closeClock && !closeClock.current()) return { kind: 'conflict' };
            const entry = readPickupJournal().find((candidate) => candidate.id === intent);
            if (!entry) return { kind: 'conflict' };
            if (entry.closePlan === undefined) return null;
            if (!isCurrent()) return { kind: 'conflict' };
            const applied = applyPickupClosePlan(entry, item);
            if (applied.kind !== 'conflict') everProposed = true;
            return applied;
        },
        originalCloseAborted: (result: PickupCloseResult) => {
            if (result?.committed !== false || !isCurrent() || !context || !pickupContextIsCurrent(context)) return false;
            const entry = readPickupJournal().find((candidate) => candidate.id === intent);
            if (!entry || entry.stage !== 'started' || entry.owner !== pickupPageOwner || context.intent !== entry.id
                || context.uid !== entry.uid || context.scope !== entry.scope) return false;
            const allowed = entry.allowedAddKeys;
            return !everProposed || pickupClosePlanValid(entry) && entry.closePlan.desiredClosed === true
                && Array.isArray(allowed)
                && !entry.closePlan.targets.some((target) => !target.closed && allowed.includes(target.key));
        },
        closeTime: () => {
            const plan = readPickupJournal().find((entry) => entry.id === intent)?.closePlan;
            return plan === undefined ? pinnedCloseAt || getServerNow() : pickupCloseTimestamp(plan);
        },
        acknowledgedClose: (item: PickupRow) => {
            if (!isCurrent() || !pickupContextIsCurrent(context)) return null;
            const entry = readPickupJournal().find((candidate) => candidate.id === intent);
            if (!entry) return null;
            if (entry.closePlan === undefined) return undefined;
            if (pickupCloseAcknowledgedKeys(entry, item) === null) return null;
            const local = dataState.scanHistory.find((candidate) => candidate.id === entry.item);
            for (const { barcode } of barcodeEntriesOf(item?.barcodes)) {
                const target = entry.closePlan.targets.find((target) => target.key === pickupBarcodeKey(barcode?.code));
                const cached = barcodeEntriesOf(local?.barcodes).find(({ barcode: candidate }) => candidate?.code === barcode?.code)?.barcode;
                const actual = pickupCloseBasis(item, barcode), visible = pickupCloseBasis(local, cached);
                if (target && cached && actual && visible && visible.prior === target.prior && pickupCloseBasisSame({ ...visible, prior: actual.prior }, actual)
                    && barcode.pickupTransition?.intent === entry.id) cached.pickupTransition = { ...barcode.pickupTransition };
            }
            const state = pickupClosePlanState(entry, item);
            return state.kind === 'conflict' ? undefined : state.marks;
        },
        stampTransition: (item: PickupRow, previousBarcodes: readonly (ParcelBarcode | null | undefined)[] | null | undefined) => isCurrent() && !!context && stampPickupTransition(item, previousBarcodes, intent),
        prepare: async (date: string, keys: readonly string[], existingOnly = false, closing: readonly string[] = []) => {
            const id = 'pk' + generateUniqueId().slice(3);
            try {
                const locked = await acquirePickupIntent(id);
                if (!isCurrent()) { releasePickupIntent(id); return null; }
                intent = beginPickupIntent(date, keys, itemId, { id, locked, kind });
                if (!intent) { releasePickupIntent(id); return null; }
                let captured = await capturePickupContext(date);
                const stale = closing.filter((key) => captured.presentKeys.includes(key));
                if (stale.length) {
                    const truth = await readPickupTruthViews();
                    const open = pickupTruthMarks(date, stale, truth.history, truth.trash).filter((mark) => !mark.closed);
                    if (open.length && isCurrent()) await commitPickupMarks(date, open, false, true, undefined, captured, true);
                    captured = await capturePickupContext(date);
                }
                if (!isCurrent() || !patchPickupJournalEntry(intent, { pickupResetEpoch: captured.epoch, allowedAddKeys: captured.presentKeys.filter((key) => keys.includes(key)), ...(existingOnly ? { existingOnly: true } : {}) })) { removePickupJournalEntry(intent); releasePickupIntent(intent); return null; }
                context = { ...captured, intent };
                return context;
            } catch (e) {
                if (readPickupJournal().find((entry) => entry.id === id)?.stage === 'prepared') removePickupJournalEntry(id);
                releasePickupIntent(id);
                if (kind !== 'restore' || !existingOnly) tellMoneyOutcome({ kind: 'pickup-unverified' });
                return null;
            }
        },
        start,
        startPhoneMove: (phoneKey: string) => start(null, phoneKey),
        bindRestore: (consumption: TrashConsumption | null | undefined, finalization: PickupRestorePlan['finalization'], item: PickupRow, keys: readonly string[]) => {
            const entry = readPickupJournal().find(candidate => candidate.id === intent);
            if (!isCurrent() || !pickupContextIsCurrent(context) || !entry || entry.owner !== pickupPageOwner || entry.item !== item?.id || entry.date !== item?.scanDate) return false;
            const selected = barcodeEntriesOf(item.barcodes).filter(({ barcode }) => keys.includes(pickupBarcodeKey(barcode?.code)));
            const targets = selected.flatMap(({ barcode }) => {
                const basis = pickupCloseBasis(item, barcode);
                return basis ? [{ ...basis, scanIntent: barcode.scanIntent ?? null }] : [];
            });
            const { phone } = item, token = consumption?.token, targetId = consumption?.targetId;
            const restorePlan = consumption && token !== undefined && targetId !== undefined && phone !== undefined
                ? { v: 1, consumption: { ...consumption, token, targetId }, finalization, phone, phoneKey: getPickupPhoneKey(item), targets } : null;
            const saved = !!restorePlan && new Set(keys).size === keys.length && targets.length === selected.length && targets.length === keys.length && pickupRestorePlanValid({ ...entry, restorePlan })
                && patchPickupJournalEntry(intent, { restorePlan, ...(entry.existingOnly === true ? { pickupDone: true } : {}) });
            if (!saved) admissionFailed = true;
            return saved;
        },
        confirm: (keys: readonly string[]) => {
            const entry = readPickupJournal().find((e) => e.id === intent);
            const saved = !!entry && admitPickupKeys(entry, keys, { transitionKnown: true });
            if (!saved) admissionFailed = true;
            else transitionKnown = true;
            return saved;
        },
        cancel: () => {
            transitionKnown = patchPickupJournalEntry(intent, { transitionKnown: true, outcome: 'not-applied' });
            return transitionKnown;
        },
        setItem: (id: string) => {
            const saved = intent ? patchPickupJournalEntry(intent, { item: id }) : false;
            if (!saved) admissionFailed = true;
            return saved;
        },
        add: (scanDateStr: string, keys: readonly unknown[] | null | undefined) => {
            const saved = intent && addPickupIntentKeys(intent, keys);
            if (!saved || context?.date !== scanDateStr) admissionFailed = true;
            return saved && !admissionFailed;
        },
        note: (applied: PickupApplied | null | undefined) => {
            if (!applied || !applied.commit) return;
            commit = applied.commit;
            const nextCommit = applied.pickupCommit || applied.commit;
            const nextKeys = markSignaturesOf(applied);
            if (!pickupCommit) {
                pickupCommit = nextCommit;
                pickupCommitKeys = nextKeys;
            } else if (applied.reverted !== true && applied.excludedReverted !== true && !(applied.marks || []).some((m) => m && !m.closed)
                && nextKeys.size === pickupCommitKeys.size && [...nextKeys].every((k) => pickupCommitKeys.has(k))) {
                pickupCommit = eitherPickupTrue(pickupCommit, nextCommit);
            } else {
                pickupCommit = nextCommit;
                pickupCommitKeys = nextKeys;
            }
        },
        abort: () => {
            if (!intent || !isCurrent()) return false;
            const id = intent;
            const entry = readPickupJournal().find((candidate) => candidate.id === id);
            if (!entry || entry.restorePlan !== undefined) return false;
            if (entry.kind === 'restore' && !admissionFailed) {
                intent = null;
                const removed = removePickupJournalEntry(id);
                releasePickupIntent(id);
                return removed;
            }
            if (entry.kind === 'restore') return false;
            intent = null;
            const removed = removePickupJournalEntry(id);
            releasePickupIntent(id);
            return removed;
        },
        release: () => {
            if (!intent) return;
            const id = intent;
            intent = null;
            releasePickupIntent(id);
        },
        finish: (collected?: unknown): Promise<boolean> => {
            if (!intent) return Promise.resolve(true);
            const id = intent;
            intent = null;
            if (!isCurrent()) { releasePickupIntent(id); return Promise.resolve(false); }
            else if (collected === undefined) return endPickupIntent(id, admissionFailed || !transitionKnown ? false : commit);
            else {
                const saved = Promise.resolve(pickupCommit || true).then((value) => {
                    if (value === true) notePickupIntentDone(id);
                    return value;
                });
                return endPickupIntent(id, Promise.all([saved, commit || true, collected])
                    .then(([pickupSaved, healed, synced]) => !admissionFailed && transitionKnown && pickupSaved === true && healed === true && synced === true));
            }
        }
    };
}

export async function readPickupTruthViews(): Promise<PickupTruth> {
    const readDb = firebaseState.db;
    const readSdk = firebaseState.fb;
    const readGeneration = firebaseState.authGeneration;
    if (!readSdk || !readDb) throw new TypeError('PICKUP_TRUTH_BACKEND_MISSING');
    const read = async (path: 'zoew_scan_history_cod_dod' | 'zoew_recently_deleted_cod_dod'): Promise<Record<string, DeletedParcelRow> | null> => {
        const ref = readSdk.ref(readDb, path);
        const url = txRestUrl(ref);
        if (url) return txReadServerValue(url, TX_ROOT_READ_TIMEOUT_MS);
        const snapshot = await dbOp(readSdk.get(ref));
        return snapshot.val();
    };
    const [history, trash] = await Promise.all([read('zoew_scan_history_cod_dod'), read('zoew_recently_deleted_cod_dod')]);
    if (readDb !== firebaseState.db || readGeneration !== firebaseState.authGeneration) throw new Error('Pickup read context changed');
    const items = (raw: Record<string, DeletedParcelRow> | null) => Object.entries(raw || {}).map(([id, row]) => Object.assign({}, row, { id }));
    return { history: items(history), trash: items(trash) };
}

export function pickupTruthMarks(dateKey: string | null | undefined, keys: PickupKeys, historyItems: PickupRows = dataState.scanHistory, trashItems: PickupRows = dataState.deletedItems): PickupMark[] {
    const want: Record<string, boolean> = {};
    (keys || []).forEach((k) => { want[k] = true; });
    const found: Record<string, PickupMark> = {};
    const collect = (list: PickupRows, inTrash: boolean) => {
        (list || []).forEach((item) => {
            if (!item || item.scanDate !== dateKey) return;
            pickupCopyMarks(item, inTrash).forEach((mark) => {
                if (!want[mark.key]) return;
                const prior = found[mark.key];
                if (!prior || (mark.closed && !prior.closed)) found[mark.key] = mark;
            });
        });
    };
    collect(historyItems, false);
    collect(trashItems, true);
    return Object.keys(found).map((k) => found[k]);
}

export function pickupCollectedKeys(itemId: string | null | undefined, keys: PickupKeys, historyItems: PickupRows, trashItems: PickupRows, moved = false) {
    const holds = (item: PickupRow, key: string, closedOnly: boolean) => !!item && collectPickupMarks(item).some((mark) => mark.key === key && (!closedOnly || mark.closed));
    const holder = (historyItems || []).find((item) => item && item.id === itemId) || (trashItems || []).find((item) => item && item.id === itemId);
    const copies = (trashItems || []).filter((item) => item && item.id !== itemId && item.trashReason === 'pickup');
    const anywhere = moved ? [...(historyItems || []), ...(trashItems || [])] : [];
    return (keys || []).filter((key) => holds(holder, key, false) || copies.some((item) => holds(item, key, true)) || anywhere.some((item) => holds(item, key, false)));
}

export function notePickupCollectedRefused(entry: PickupJournalEntry) {
    const tries = (typeof entry.collectedTries === 'number' && isFinite(entry.collectedTries) ? entry.collectedTries : 0) + 1;
    if (tries < CLEANUP_LEDGER_RETRY_MAX) {
        patchPickupJournalEntry(entry.id, { collectedTries: tries });
        return;
    }
    if (tries === CLEANUP_LEDGER_RETRY_MAX && window.ZoeErrors) window.ZoeErrors.capture(new Error('Pickup journal collected mirror write refused'), { zone: 'data', context: 'resumePickupIntents collected', itemId: pickupJournalItemId(entry.item) || entry.id });
    patchPickupJournalEntry(entry.id, { hold: 'recovery-pending', collectedTries: Math.min(tries, CLEANUP_LEDGER_RETRY_MAX) });
}

export const PICKUP_COMMIT_REFUSED_RETRY_MS = 10 * 60 * 1000;

function notePickupCommitRefused(entry: PickupJournalEntry) {
    const tries = (typeof entry.commitTries === 'number' && isFinite(entry.commitTries) ? entry.commitTries : 0) + 1;
    if (tries === CLEANUP_LEDGER_RETRY_MAX && window.ZoeErrors) window.ZoeErrors.capture(new Error('Pickup journal day write refused'), { zone: 'data', context: 'resumePickupIntents commit', itemId: pickupJournalItemId(entry.item) || entry.id });
    patchPickupJournalEntry(entry.id, { hold: 'recovery-pending', commitTries: Math.min(tries, CLEANUP_LEDGER_RETRY_MAX), ...(tries >= CLEANUP_LEDGER_RETRY_MAX ? { commitRefusedAt: Date.now() } : {}) });
}

function pickupCommitWaits(entry: PickupJournalEntry) {
    return (entry.commitTries ?? 0) >= CLEANUP_LEDGER_RETRY_MAX && elapsedSince(entry.commitRefusedAt) < PICKUP_COMMIT_REFUSED_RETRY_MS;
}

function pickupKeyInFlight(entry: PickupAdmittedEntry, truth: PickupTruth, presentKeys: PickupKeys, ended: readonly string[]) {
    const seen = new Set(pickupTruthMarks(entry.date, entry.keys, truth.history, truth.trash).map((mark) => mark.key));
    const present = new Set(presentKeys || []), landed = entry.outcome === undefined;
    return entry.keys.some((key) => !seen.has(key) && !ended.includes(key) && (landed || entry.allowedAddKeys.includes(key) && !present.has(key)));
}

export const PICKUP_KEY_INFLIGHT_HOLD_MS = 30 * 60 * 1000;
export const PICKUP_PHONE_HOLD_MS = 2 * 60 * 1000;

export function pickupServerStampValid(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function pickupServerStampNow() {
    const bounds = getServerClockBounds();
    return bounds ? Math.ceil(bounds.upperMs) : 0;
}

function pickupHoldExpired(entry: PickupJournalEntry, since: 'serverAt' | 'inFlightAt', holdMs: number) {
    const bounds = getServerClockBounds(), start = entry[since];
    if (!bounds) return false;
    if (!pickupServerStampValid(start) || start > bounds.upperMs) {
        patchPickupJournalEntry(entry.id, { [since]: Math.ceil(bounds.upperMs) });
        return false;
    }
    return bounds.lowerMs - start >= holdMs;
}

function pickupPhoneMoveKnown(entry: PickupJournalEntry, truth: PickupTruth) {
    const item = truth.history.find((row) => row.id === entry.item);
    if (item && entry.phoneKey !== undefined && getPickupPhoneKey(item) === entry.phoneKey) return true;
    const moveSdk = firebaseState.fb, moveDb = firebaseState.db;
    if (!moveSdk || !moveDb) throw new TypeError('PICKUP_MOVE_BACKEND_MISSING');
    const writes = moveSdk.recoveryState?.(moveDb);
    return !(writes && (writes.blocked || writes.recovering || writes.deferred || writes.external || writes.pending))
        && pickupHoldExpired(entry, 'serverAt', PICKUP_PHONE_HOLD_MS);
}

function notePickupInFlightExpired(entry: PickupJournalEntry) {
    if (entry.inFlightExpired === true) return;
    if (window.ZoeErrors) window.ZoeErrors.capture(new Error('Pickup journal in-flight key never reappeared'), { zone: 'data', context: 'resumePickupIntents in-flight', itemId: pickupJournalItemId(entry.item) || entry.id });
    patchPickupJournalEntry(entry.id, { inFlightExpired: true });
}

function pickupRecoveryRowBusy(entry: PickupJournalEntry, truth: PickupTruth) {
    return [...truth.history, ...truth.trash].some((item) => rowOperationActive(item)
        && (item.id === entry.item || item.scanDate === entry.date
            && barcodeEntriesOf(item.barcodes).some(({ barcode }) => entry.keys.includes(pickupBarcodeKey(barcode?.code)))));
}

async function finishPickupRestore(entry: PickupAdmittedEntry, context: PickupContext, truth: PickupTruth, landed: boolean, resetChanged: boolean, isCurrent: PickupCurrent) {
    const moneyOnly = entry.existingOnly === true;
    const plan = entry.restorePlan;
    const resting = plan ? await pickupRestoreMovedKeys({ ...entry, restorePlan: plan }, context, truth) : null;
    const over = moneyOnly && pickupRestoreExpired(entry)
        || !landed && pickupRestoreCannotLand(entry, truth) && (!moneyOnly || !plan || !!resting);
    const keys = landed && resting || (over ? entry.keys : null);
    const day = keys && await readPickupDay(context), present = pickupSetFromRecord(day);
    const counted = (mark: { key: string }) => Object.prototype.hasOwnProperty.call(present, mark.key);
    const taken = resetChanged ? [] : pickupTruthMarks(entry.date, keys, truth.history, truth.trash).filter((mark) => mark.closed);
    const owed = moneyOnly || entry.pickupDone === true ? [] : taken.filter((mark) => !counted(mark));
    const renamed = taken.filter((mark) => counted(mark) && present[mark.key] !== mark.phoneKey);
    if (!keys || pickupDayMapsMalformed(day) || !landed && owed.length) { patchPickupJournalEntry(entry.id, { hold: 'recovery-pending' }); return; }
    if (owed.length) {
        if (pickupCommitWaits(entry) || !admitPickupKeys(entry, owed.map((mark) => mark.key), { transitionKnown: true })
            || await commitPickupMarks(entry.date, owed, false, true, undefined, context, true, true) !== true) return;
        notePickupIntentDone(entry.id);
    }
    if (renamed.length && (pickupCommitWaits(entry) || await commitPickupMarks(entry.date, renamed, true, true, undefined, context, true, true) !== true)) return;
    const collected = resting ? pickupCollectedKeys(entry.item, entry.keys, truth.history, truth.trash, true) : [];
    if (collected.length && !await settlePickupCollected(entry, [[entry.item, collected]], isCurrent)) return;
    if (resting && plan && !resetChanged && !await dropEndedCollected(entry, plan.targets.filter((target) => !collected.includes(target.key)
        && !counted(target) && (!moneyOnly || entry.allowedAddKeys.includes(target.key))), isCurrent)) return;
    if (removePickupJournalEntry(entry.id) && landed && plan) await clearRestoreFinalization(plan.consumption.sourceId, plan.consumption.token,
        () => pickupContextIsCurrent(context)).catch(quietly('pickup'));
}

const pickupResumePace = createRetryPace(12);

export async function resumePickupIntents() {
    for (const [id, owner] of pickupOwners) {
        if (!pickupContextIsCurrent(owner)) releasePickupIntent(id);
    }
    if (pickupResumeOwner && !pickupContextIsCurrent(pickupResumeOwner.context)) {
        pickupResumeOwner = null;
        dataState.pickupResumeInFlight = false;
    }
    if (dataState.pickupResumeInFlight) return;
    if (!firebaseState.db || !firebaseState.fb || !firebaseState.auth || !firebaseState.auth.currentUser || shopScopePending()) return;
    const views = [DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED, 'dailyPickup'];
    if (views.some((k) => dbListenerViewIsStale(k))) return;
    const scope = shopScope();
    if (!scope) return;
    const resumeUid = firebaseState.auth.currentUser.uid;
    const journal = readPickupJournal();
    const turnOf = (id: string) => firebaseState.authGeneration + '|' + id;
    pickupResumePace.keepOnly(journal.map((e) => turnOf(e.id)));
    const due = journal.filter((e) => e.scope === scope && e.uid === resumeUid && !pickupIntentsLive.has(e.id) && !pickupResumePace.resting(turnOf(e.id)));
    if (!due.length) return;
    const owner = { context: { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration, scope, uid: resumeUid } };
    pickupResumeOwner = owner;
    dataState.pickupResumeInFlight = true;
    const resumeDb = firebaseState.db;
    const resumeGeneration = firebaseState.authGeneration;
    const resumeIsCurrent = () => firebaseState.db === resumeDb && firebaseState.authGeneration === resumeGeneration && shopScope() === scope;
    const storedEntry = (id: string): PickupAdmittedEntry | undefined => {
        const found = readPickupJournal().find((e) => e.id === id);
        if (!found) return undefined;
        const allowedAddKeys = found.allowedAddKeys;
        if (!allowedAddKeys) throw new TypeError('PICKUP_ADMISSION_MISSING');
        return { ...found, allowedAddKeys };
    };
    try {
        const since = pickupAddClockNow();
        for (const entry of due) {
            if (!resumeIsCurrent()) return;
            const entryOwner = { ...owner.context, date: entry.date };
            pickupIntentsLive.add(entry.id);
            pickupOwners.set(entry.id, entryOwner);
            const pending = withPickupIntentOwnership(entry, async () => {
                if (!resumeIsCurrent() || !readPickupJournal().some((e) => e.id === entry.id)) return;
                if (entry.stage === 'prepared') { removePickupJournalEntry(entry.id); return; }
                const unbound = entry.protocol === 3 && entry.restorePlan === undefined, resetEpoch = entry.pickupResetEpoch;
                if (!unbound && !pickupJournalStarted(entry) || !Array.isArray(entry.allowedAddKeys) || typeof resetEpoch !== 'number' || !Number.isSafeInteger(resetEpoch)) {
                    patchPickupJournalEntry(entry.id, { hold: entry.protocol === 3 ? 'recovery-pending' : 'legacy-proof' });
                    return;
                }
                let truth = await readPickupTruthViews();
                if (!resumeIsCurrent()) return;
                if (pickupRecoveryRowBusy(entry, truth)) { patchPickupJournalEntry(entry.id, { hold: 'recovery-pending' }); return; }
                const day = await capturePickupContext(entry.date);
                const resetChanged = day.epoch !== resetEpoch;
                if (day.epoch < resetEpoch) { patchPickupJournalEntry(entry.id, { hold: 'reset-conflict' }); return; }
                if (resetChanged) patchPickupJournalEntry(entry.id, { hold: 'reset-conflict' });
                const context = { ...day, intent: entry.id };
                truth = await readPickupTruthViews();
                let stored = storedEntry(entry.id);
                if (!resumeIsCurrent() || !stored) return;
                if (pickupRecoveryRowBusy(stored, truth)) { patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' }); return; }
                const restore = stored.protocol === 3;
                if (restore) {
                    const evidence = unbound ? { landed: false, proof: null } : await readPickupRestoreEvidence(stored, context, truth);
                    if (!resumeIsCurrent()) return;
                    if (!evidence) { patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' }); return; }
                    const proven = evidence.proof;
                    if (!proven || stored.existingOnly === true) { await finishPickupRestore(stored, context, truth, evidence.landed, resetChanged, resumeIsCurrent); return; }
                    if (!admitPickupKeys(stored, proven.keys, { transitionKnown: true })) return;
                    stored = storedEntry(stored.id);
                    if (!stored) return;
                }
                const restorePlan = stored.restorePlan;
                const foreignSatisfied = !restore && !resetChanged && stored.transitionKnown !== true
                    && pickupForeignCloseTargets(stored, truth.history, truth.trash) && await pickupForeignCloseSatisfied(stored, context);
                if (!resumeIsCurrent()) return;
                if (!restore && !foreignSatisfied && (!resetChanged || stored.closePlan !== undefined) && stored.transitionKnown !== true) {
                    const items = [...truth.history, ...truth.trash], unproven = stored;
                    const planned = unproven.closePlan !== undefined;
                    let proven = pickupTransitionProofKeys(unproven, truth.history, truth.trash);
                    if (planned && (!pickupClosePlanValid(unproven) || !items.some((item) => pickupClosePlanState(unproven, item).kind === 'applied'))) proven = null;
                    const ownReceiptSeen = items.some((item) => barcodeEntriesOf(item?.barcodes).some(({ barcode }) => barcode?.pickupTransition?.intent === unproven.id));
                    if (proven === null && !ownReceiptSeen && pickupClosePlanValid(unproven)) {
                        proven = await replayPickupClosePlan(unproven, context);
                        if (!resumeIsCurrent()) return;
                        truth = await readPickupTruthViews();
                        if (!resumeIsCurrent()) return;
                        if (pickupRecoveryRowBusy(unproven, truth)) { patchPickupJournalEntry(unproven.id, { hold: 'recovery-pending' }); return; }
                        if (!proven && pickupClosePlanNeverLanded(unproven, truth.history, truth.trash)) {
                            if (await settlePickupCollected(unproven, pickupRetireOpenGroups(unproven, truth.history, truth.trash), resumeIsCurrent)) removePickupJournalEntry(unproven.id);
                            return;
                        }
                    }
                    if (proven && admitPickupKeys(unproven, proven, { transitionKnown: true })) stored = storedEntry(entry.id);
                }
                if (stored && !restore && !resetChanged && stored.existingOnly === true && stored.closePlan === undefined && stored.transitionKnown !== true
                    && pickupPhoneMoveKnown(stored, truth) && patchPickupJournalEntry(stored.id, { transitionKnown: true })) {
                    stored = storedEntry(entry.id);
                }
                if (!resumeIsCurrent() || !stored) return;
                const checked = stored;
                const planned = !restore && !foreignSatisfied && pickupClosePlanValid(checked) ? checked : null;
                const landed = checked.transitionKnown === true ? checked.outcome === undefined : !!planned && !!pickupOwnReceipts(planned, truth.history, truth.trash)?.changes;
                const ended = planned ? await pickupEndedKeys(planned.closePlan.targets, context, truth) : [];
                const settled = planned && planned.transitionKnown !== true ? await pickupPlanSettled(planned, context, truth, resetChanged, ended) : null;
                if (!resumeIsCurrent()) return;
                if (settled) {
                    const owed = pickupClosedReceiptKeys(checked, truth.history, truth.trash).filter((key) => checked.keys.includes(key));
                    if (!admitPickupKeys(checked, owed, { transitionKnown: true, ...(landed ? {} : { outcome: 'settled' }) })) return;
                    stored = storedEntry(entry.id);
                    if (!stored) return;
                }
                const transitionUnknown = stored.transitionKnown !== true && (!resetChanged || stored.closePlan !== undefined);
                if (transitionUnknown) patchPickupJournalEntry(stored.id, { hold: 'recovery-pending' });
                else if (!restore && !resetChanged && stored.closePlan?.desiredClosed === false) {
                    const admitted = admitPickupKeysClosedAgain(stored.id, stored.keys, truth.history, truth.trash);
                    if (admitted?.allowedAddKeys) stored = { ...admitted, allowedAddKeys: admitted.allowedAddKeys };
                }
                const latest = stored, plannedLatest = planned && { ...latest, closePlan: planned.closePlan, item: planned.item };
                const marks = pickupTruthMarks(latest.date, latest.keys, truth.history, truth.trash)
                    .filter((mark) => (!restore || restorePlan?.targets.some(target => target.key === mark.key))
                        && (mark.closed ? latest.existingOnly === true || latest.allowedAddKeys.includes(mark.key) : !settled || settled.includes(mark.key)) && (latest.pickupDone !== true || !mark.closed && !pickupKeyAddedSince(mark.key, since)));
                if (!restore && !resetChanged && !transitionUnknown && (latest.outcome === 'not-applied' || latest.closePlan !== undefined)
                    && pickupKeyInFlight(latest, truth, day.presentKeys, ended)) {
                    if (!pickupHoldExpired(latest, 'inFlightAt', PICKUP_KEY_INFLIGHT_HOLD_MS)) {
                        patchPickupJournalEntry(latest.id, { hold: 'recovery-pending' });
                        return;
                    }
                    notePickupInFlightExpired(latest);
                } else if (latest.inFlightAt !== undefined) patchPickupJournalEntry(latest.id, { inFlightAt: undefined });
                const counted = (key: string) => Object.prototype.hasOwnProperty.call(day.present, key);
                if (!resetChanged && !transitionUnknown) {
                    const endedMarks = plannedLatest && !plannedLatest.closePlan.desiredClosed
                        ? await pickupEndedMarks(plannedLatest, context, truth, ended.filter((key) => !marks.some((mark) => mark.key === key)), landed) : [];
                    if (!endedMarks) { patchPickupJournalEntry(latest.id, { hold: 'recovery-pending' }); return; }
                    if (!settled || endedMarks.length || marks.some((mark) => mark.closed !== counted(mark.key))) {
                        if (pickupCommitWaits(latest)) return;
                        const result = await commitPickupMarks(latest.date, [...marks, ...endedMarks], latest.existingOnly === true, true, undefined, context, true);
                        if (!resumeIsCurrent() || result !== true) return;
                        notePickupIntentDone(latest.id);
                    }
                }
                const itemId = pickupJournalItemId(latest.item);
                const held = itemId ? pickupCollectedKeys(itemId, latest.keys, truth.history, truth.trash, !transitionUnknown) : [];
                const groups: PickupCollectedGroup[] = settled && plannedLatest && !plannedLatest.closePlan.desiredClosed
                    ? [...pickupRetireOpenGroups(plannedLatest, truth.history, truth.trash), [itemId, marks.filter((mark) => mark.closed && !counted(mark.key)).map((mark) => mark.key)]]
                    : [[itemId, held]];
                if (!await settlePickupCollected(latest, groups.filter(([, keys]) => keys.length), resumeIsCurrent)) return;
                if (plannedLatest && landed && !resetChanged && !await dropEndedCollected(latest,
                    pickupPlanMoney(plannedLatest.closePlan).filter((target) => ended.includes(target.key) && !held.includes(target.key) && !counted(target.key)), resumeIsCurrent)) return;
                if (!resumeIsCurrent()) return;
                if (transitionUnknown) {
                    if (foreignSatisfied) {
                        const verified = await pickupForeignCloseSatisfied(latest, context);
                        if (resumeIsCurrent() && txSameValue(foreignSatisfied, verified)) removePickupJournalEntry(latest.id);
                    }
                    return;
                }
                const retired = removePickupJournalEntry(latest.id);
                if (restore && retired && restorePlan) await clearRestoreFinalization(restorePlan.consumption.sourceId, restorePlan.consumption.token,
                    () => pickupContextIsCurrent(context)).catch(quietly('pickup'));
            }).finally(() => {
                if (pickupOwners.get(entry.id) === entryOwner) releasePickupIntent(entry.id);
            });
            await settleLockWithin(pending, LOCK_STALL_RELEASE_MS, 'resumePickupIntents');
            pickupResumePace.tried(turnOf(entry.id));
        }
    } catch (e) {
        if (window.ZoeErrors) window.ZoeErrors.capture(e, { zone: 'data', context: 'resumePickupIntents' });
    } finally {
        if (pickupResumeOwner === owner) {
            pickupResumeOwner = null;
            dataState.pickupResumeInFlight = false;
        }
    }
}
