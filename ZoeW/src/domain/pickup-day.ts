import { tellMoneyOutcome } from '../core/app-calls';
import { quietly } from '../core/quiet';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { dataState, firebaseState } from '../core/state';
import { getFormattedDate } from '../core/timezone';
import { dailyScopeLoaded } from '../services/daily-window';
import { dbOp } from '../services/network';
import { rowOperationActive } from '../services/row-operation-lock';
import { TX_ROOT_READ_TIMEOUT_MS, txDelay, txReadServerValue, txRestUrl, txSameValue } from '../services/tx-outcome';
import { barcodeEntriesOf, itemHasRestoreMarkers } from './barcode';
import { CLEANUP_LEDGER_RETRY_MAX } from './cleanup-journal';
import { patchPickupJournalEntry, readPickupJournal } from './pickup-journal';
import { applyPickupMarksToSet, buildPickupRecordFromSet, getPickupPhoneKey, pickupBarcodeKey, pickupCopyMarks, pickupSetFromRecord } from './pickup-marks';
import { PICKUP_PROTOCOL_MAX, pickupCloseBasis, pickupCloseBasisSame, pickupJournalItemId, pickupJournalStarted, pickupRestorePlanValid, pickupTransitionNumber } from './pickup-plan';
import { assertPickupResetApplied } from './pickup-reset-proof';
import { trashConsumptionSame } from './trash-generation';
import type { BackendReference, BackendTransactionResult } from '../services/backend-types';
import type { DeletedParcelRow } from './parcel';
import type { PickupOwnerView } from './pickup-journal';
import type { PickupMarks, PickupRecord, PickupRows } from './pickup-marks';
import type { PickupJournalEntry, PickupRestoreEntry } from './pickup-plan';
import type { PickupApplied, PickupContext, PickupDayView, PickupFence, PickupMark, PickupOwner, PickupPreviousMark, PickupRestoreGuard } from './statistics';

export type PickupKeys = readonly string[] | null | undefined;
type PickupCaptureBasis = PickupOwnerView & { epoch?: number; intent?: string };
type PickupTruthRow = DeletedParcelRow & { id: string };
export type PickupTruth = { history: PickupTruthRow[]; trash: PickupTruthRow[] };
export type PickupFailure = { code?: unknown; message?: unknown; txOutcome?: unknown } | null | undefined;
type PickupRestoreProof = { keys: string[]; guards: PickupRestoreGuard[] };

export function applyPickupMarksInMemory(scanDateStr: string, marks: PickupMarks, existingOnly = false): { previous: PickupPreviousMark[]; changed: boolean } {
    if (!dailyScopeLoaded(scanDateStr)) {
        const unknown = (marks || []).filter((m): m is PickupMark => !!m && !!m.key).map((m) => ({ key: m.key, phoneKey: null, closed: false, unknown: true }));
        return { previous: unknown, changed: false };
    }
    const set = pickupSetFromRecord(dataState.dailyPickupData[scanDateStr] || null);
    const previous = (marks || []).filter((m): m is PickupMark => !!m && !!m.key).map((m) => {
        const phoneKey = set[m.key];
        return { key: m.key, phoneKey: typeof phoneKey === 'string' ? phoneKey : null, closed: Object.prototype.hasOwnProperty.call(set, m.key) };
    });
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

export const PICKUP_FENCE_CONFIRM_TRIES = 16;
export const PICKUP_FENCE_CONFIRM_GAP_MS = 50;
export const PICKUP_FENCE_CONFIRM_GAP_MAX_MS = 1000;

export function pickupMetadata(record: PickupRecord) {
    assertPickupResetApplied(record);
    const revision = record?.pickupRevision;
    const epoch = record?.pickupResetEpoch;
    if (revision === undefined && epoch === undefined) return { revision: 0, epoch: 0 };
    if (typeof revision !== 'number' || typeof epoch !== 'number' || !Number.isSafeInteger(revision) || revision < 1 || revision > PICKUP_PROTOCOL_MAX || !Number.isSafeInteger(epoch) || epoch < 0 || epoch > PICKUP_PROTOCOL_MAX) throw new Error('PICKUP_PROTOCOL_INVALID');
    return { revision, epoch };
}

export function pickupContextIsCurrent(context: PickupOwnerView | null | undefined): boolean {
    return !!context && !firebaseState.isInitializingFirebase && !shopScopePending() && context.db === firebaseState.db && context.sdk === firebaseState.fb && context.generation === firebaseState.authGeneration
        && context.scope === liveShopScope() && context.uid === firebaseState.auth?.currentUser?.uid;
}

export async function readPickupDay(context: PickupOwner): Promise<PickupDayView | null> {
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

export function pickupTransactionDenied(error: PickupFailure) {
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
    compareRevision = false, restoreMoved = false): Promise<boolean | null> {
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
        if (failure?.code === 'write_journal_unavailable') return false;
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

export async function readPickupNode(context: PickupOwner, path: string): Promise<unknown> {
    const ref = context.sdk.ref(context.db, path), url = txRestUrl(ref);
    const value = url ? await txReadServerValue(url, TX_ROOT_READ_TIMEOUT_MS) : (await dbOp(context.sdk.get(ref))).val();
    if (!pickupContextIsCurrent(context)) throw new Error('PICKUP_CONTEXT_CHANGED');
    return value;
}

export async function readPickupRestoreEvidence(entry: PickupJournalEntry, context: PickupOwner, truth: PickupTruth): Promise<{ landed: boolean; proof: PickupRestoreProof | null } | null> {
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
        const [match] = found;
        if (found.length !== 1 || !match || match.item !== item || !pickupTransitionNumber(match.index)
            || !Object.prototype.hasOwnProperty.call(item.barcodes, String(match.index)) || item.barcodes?.[match.index] !== match.barcode
            || (match.barcode.scanIntent ?? null) !== target.scanIntent
            || !pickupCloseBasisSame(pickupCloseBasis(item, match.barcode), target)) return false;
        const consumed = plan.consumption;
        guards.push({ v: 1, sourceId: consumed.sourceId, token: consumed.token, targetId: consumed.targetId, finalizedAt: plan.finalization.finalizedAt,
            generation: consumed.generation, deletedAt: consumed.deletedAt, rowBirth: consumed.rowBirth, actorUid: consumed.actorUid, scope: consumed.scope,
            phone: plan.phone, phoneKey: plan.phoneKey, date: entry.date, epoch,
            target: { slot: String(match.index), key: target.key, code: target.code, birth: target.birth, restored: target.restored, closedAt: target.closedAt, scanIntent: target.scanIntent ?? '' } });
        return true;
    })) return null;
    const current = readPickupJournal().find(candidate => candidate.id === entry.id);
    if (!pickupContextIsCurrent(context) || !current || !(['id', 'protocol', 'kind', 'stage', 'uid', 'scope', 'date', 'item', 'pickupResetEpoch', 'keys', 'restorePlan'] as const)
        .every(key => txSameValue(current[key], entry[key]))) return null;
    return { keys: plan.targets.map(target => target.key), guards };
}

export async function pickupKeysReleased(keys: readonly string[], context: PickupOwner) {
    const owned = await Promise.all(keys.map((key) => readPickupNode(context, 'zoew_barcode_registry/' + key)));
    return keys.filter((_, index) => owned[index] === null);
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
    return Object.values(found);
}

function notePickupCommitRefused(entry: PickupJournalEntry) {
    const tries = (typeof entry.commitTries === 'number' && isFinite(entry.commitTries) ? entry.commitTries : 0) + 1;
    if (tries === CLEANUP_LEDGER_RETRY_MAX && window.ZoeErrors) window.ZoeErrors.capture(new Error('Pickup journal day write refused'), { zone: 'data', context: 'resumePickupIntents commit', itemId: pickupJournalItemId(entry.item) || entry.id });
    patchPickupJournalEntry(entry.id, { hold: 'recovery-pending', commitTries: Math.min(tries, CLEANUP_LEDGER_RETRY_MAX), ...(tries >= CLEANUP_LEDGER_RETRY_MAX ? { commitRefusedAt: Date.now() } : {}) });
}

export function pickupRecoveryRowBusy(entry: PickupJournalEntry, truth: PickupTruth) {
    return [...truth.history, ...truth.trash].some((item) => rowOperationActive(item)
        && (item.id === entry.item || item.scanDate === entry.date
            && barcodeEntriesOf(item.barcodes).some(({ barcode }) => entry.keys.includes(pickupBarcodeKey(barcode?.code)))));
}
