import { rowOperationActive } from '../services/row-operation-lock';
import { elapsedSince } from '../core/elapsed';
import { createRetryPace } from '../core/retry-pace';
import { dataState, firebaseState } from '../core/state';
import { liveShopScope, shopScope, shopScopePending } from '../core/shop-scope';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY } from '../core/text';
import { captureClockOperation, getServerClockBounds, getServerNow } from '../core/clock';
import { getFormattedDate, getZoneDateKey } from '../core/timezone';
import { DAILY_COLLECTED_KEEP_DAYS, collectedDayOfStamp, collectedRetentionCutoffKey, commitCollectedMarks, reconcileCollectedHistory } from './collected';
import { applyBarcodeCloseState, barcodeEntriesOf, generateUniqueId, itemHasRestoreMarkers, latestBarcodeCloseStamp, normalizeBarcodesOf } from './barcode';
import { NATIVE_RECEIPT_RETENTION_MS } from '../services/native-write-recovery';
import { LOCK_STALL_RELEASE_MS, dbOp, settleLockWithin } from '../services/network';
import { txSameValue } from '../services/tx-outcome';
import { clearRestoreFinalization } from './restore-claim';
import { tellMoneyOutcome } from '../core/app-calls';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from './parcel';
import type { PickupApplied, PickupContext, PickupDayView, PickupMark, PickupOwner } from './statistics';
import type { TrashConsumption } from './trash-generation';
import { dropStaleRestoreMarkers } from './restore-markers';
import { CLEANUP_LEDGER_RETRY_MAX } from './cleanup-journal';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietly } from '../core/quiet';
import { buildPickupRecordFromSet, collectPickupMarks, getPickupPhoneKey, pickupBarcodeKey, pickupDayAgrees, pickupDayMapsMalformed, pickupSetFromRecord } from './pickup-marks';
import type { PickupRecord, PickupRow, PickupRows } from './pickup-marks';
import { PICKUP_PROTOCOL_MAX, createPickupClosePlan, pickupCloseAcknowledgedKeys, pickupCloseAddsNothingAdmitted, pickupCloseBasis, pickupCloseBasisSame, pickupClosePlanNeverLanded, pickupClosePlanState, pickupClosePlanValid, pickupCloseTimestamp, pickupClosedReceiptKeys, pickupForeignCloseTargets, pickupJournalItemId, pickupJournalStarted, pickupOwnReceipts, pickupRestorePlanValid, pickupTargetsAtRest, pickupTransitionProofKeys } from './pickup-plan';
import type { PickupAdmittedEntry, PickupClosePlan, PickupCloseTarget, PickupJournalEntry, PickupPlannedEntry, PickupRestorePlan, PickupRestorePlanned } from './pickup-plan';
import { acquirePickupIntent, addPickupIntentKeys, admitPickupKeys, admitPickupKeysClosedAgain, beginPickupIntent, endPickupIntent, notePickupIntentDone, patchPickupJournalEntry, pickupIntentsLive, pickupOwners, pickupPageOwner, pickupServerStampValid, readPickupJournal, releasePickupIntent, removePickupJournalEntry, stampPickupTransition, withPickupIntentOwnership } from './pickup-journal';
import type { PickupOwnerView } from './pickup-journal';
import { capturePickupContext, commitPickupMarks, pickupAddClockNow, pickupContextIsCurrent, pickupKeyAddedSince, pickupKeysReleased, pickupMetadata, pickupRecoveryRowBusy, pickupTransactionDenied, pickupTruthMarks, readPickupDay, readPickupNode, readPickupRestoreEvidence, readPickupTruthViews } from './pickup-day';
import type { PickupFailure, PickupKeys, PickupTruth } from './pickup-day';

export { PICKUP_JOURNAL_MAX, PICKUP_JOURNAL_V2_PREFIX, addPickupIntentKeys, admitPickupKeysClosedAgain, beginPickupIntent, endPickupIntent, notePickupIntentDone, notePickupIntentOwes, patchPickupJournalEntry, pickupIntentsLive, pickupPendingSummary, pickupServerStampValid, readPickupJournal, releasePickupIntent, stampPickupTransition, writePickupJournal } from './pickup-journal';
export { PICKUP_PROTOCOL_MAX, pickupClosedReceiptKeys, pickupJournalItemId, pickupTransitionProofKeys } from './pickup-plan';
export type { PickupClosePlan, PickupCloseTarget, PickupJournalEntry, PickupRestorePlan, PickupRestoreTarget } from './pickup-plan';
export { PICKUP_PHONE_KEY_MAX, applyPickupMarksToSet, buildPickupRecordFromSet, collectPickupMarks, countPickedUpCustomers, getPickupPhoneKey, pickupBarcodeKey, pickupCopyMarks, pickupSetFromRecord, pickupSetSize, tallyPickupPhones } from './pickup-marks';
export { PICKUP_FENCE_CONFIRM_GAP_MAX_MS, PICKUP_FENCE_CONFIRM_GAP_MS, PICKUP_FENCE_CONFIRM_TRIES, applyPickupMarksInMemory, capturePickupContext, commitPickupMarks, markPickupBarcodes, pickupAddClockNow, pickupContextIsCurrent, pickupKeyAddedSince, pickupKeysReleased, pickupMetadata, pickupTruthMarks, readPickupTruthViews } from './pickup-day';

type PickupCurrent = () => boolean;

type PickupCloseResult = { committed?: boolean } | null | undefined;
type PickupCollectedGroup = [itemId: string | undefined, keys: string[]];

let pickupResumeOwner: { context: PickupOwnerView } | null = null;

export function pickupResetRecord(current: PickupRecord): PickupDayView | undefined {
    const metadata = pickupMetadata(current);
    if (metadata.revision >= PICKUP_PROTOCOL_MAX || metadata.epoch >= PICKUP_PROTOCOL_MAX) return;
    return buildPickupRecordFromSet({}, { revision: metadata.revision + 1, epoch: metadata.epoch + 1 });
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

async function dropEndedCollected(entry: PickupJournalEntry, targets: readonly { key: string; closedAt?: number | undefined }[], isCurrent: PickupCurrent) {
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

function pickupHoldExpired(entry: PickupJournalEntry, since: 'serverAt' | 'inFlightAt', holdMs: number) {
    const bounds = getServerClockBounds(), start = entry[since];
    if (!bounds) return false;
    if (!pickupServerStampValid(start) || start > bounds.upperMs) {
        patchPickupJournalEntry(entry.id, { [since]: Math.ceil(bounds.upperMs) });
        return false;
    }
    return bounds.lowerMs - start >= holdMs;
}

function pickupUnplannedKnown(entry: PickupJournalEntry, truth: PickupTruth) {
    const item = truth.history.find((row) => row.id === entry.item);
    if (item && entry.existingOnly === true && entry.phoneKey !== undefined && getPickupPhoneKey(item) === entry.phoneKey) return true;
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
                if (stored && !restore && !resetChanged && stored.closePlan === undefined && stored.transitionKnown !== true
                    && pickupUnplannedKnown(stored, truth) && patchPickupJournalEntry(stored.id, { transitionKnown: true })) {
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
