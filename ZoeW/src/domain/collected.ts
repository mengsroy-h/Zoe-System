import { sessionVerificationRequired } from '../core/session-verification';
import { dataState, firebaseState, uiState } from '../core/state';
import { PICKUP_DATE_KEY_PATTERN, captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds, getServerNow } from '../core/clock';
import { DB_LISTENER_KEY_DAILY_COLLECTED } from '../core/text';
import { getZoneDateKey } from '../core/timezone';
import { elapsedSince } from '../core/elapsed';
import { liveShopScope } from '../core/shop-scope';
import { scanConfirmedBarcodes, scanPendingSlot } from './scan-protocol';
import { barcodeEntriesOf } from './barcode';
import { statsMoney } from './ledger';
import { admitPickupKeysClosedAgain, applyPickupMarksInMemory, capturePickupContext, commitPickupMarks, countPickedUpCustomers, markPickupBarcodes, pickupAddClockNow, pickupBarcodeKey, pickupCopyMarks, pickupKeyAddedSince, pickupTruthMarks, readPickupTruthViews } from './pickup';
import { getCurrentFilterLabel, getPickupResetTargetDates, pickupStatsAreMeasurable, pickupStatsScope } from '../features/export';
import { requestPinBeforeConfig } from '../features/pin';
import { dbListenerViewIsStale, requestDailyArchive } from '../services/db-listeners';
import { armLateWrite, dbOp, dbOpStalled } from '../services/network';
import { txReadServerValue, txRestUrl } from '../services/tx-outcome';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { askInApp } from '../ui/ask';
import { showToast, startJobToast } from '../ui/toast';
import { parseParcelNumber } from './parcel-number';
import type { ParcelBarcode, ParcelRow } from './parcel';
import type { CollectedAmount, CollectedAmountView, CollectedMark, CollectedMarkBatch, PickupApplied, PickupDayView, PickupMark } from './statistics';
import type { BackendPickupResetResult, BackendSnapshot } from '../services/backend-types';
import { PICKUP_RESET_CHECKED_TEXT, PICKUP_RESET_PENDING_TEXT, PICKUP_RESET_UNAVAILABLE_TEXT, pickupResetPendingState, resumePickupResetOutcomes, runPickupResetBatch } from '../services/pickup-reset';

type Stamp = number | string | null | undefined;
type MoneyView = Pick<ParcelBarcode, 'cod' | 'dod'>;
type CollectedSource = MoneyView & { code?: unknown; closedAt?: Stamp } | null | undefined;
type CollectedState = { code?: string; cod: number; dod: number; isClosed: boolean; closedAt: number | null };

export const DAILY_COLLECTED_KEEP_DAYS = 7;

export const DAILY_COLLECTED_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function collectedSetFromRecord(record: unknown): Record<string, CollectedAmount> {
    const out: Record<string, CollectedAmount> = {};
    if (!record || typeof record !== 'object') return out;
    Object.keys(record).forEach((key) => {
        const entry = (record as Record<string, CollectedAmountView | null | undefined>)[key];
        if (!entry || typeof entry !== 'object') return;
        out[key] = { c: statsMoney(entry.c), d: statsMoney(entry.d) };
    });
    return out;
}

export function collectedMarkValueOf(barcode: MoneyView | null | undefined): CollectedAmount {
    return { c: statsMoney(barcode && barcode.cod), d: statsMoney(barcode && barcode.dod) };
}

export function collectedDayOfStamp(stamp: Stamp) {
    const ms = parseFloat(stamp);
    return isFinite(ms) && ms > 0 ? getZoneDateKey(ms, 0) : '';
}

export function collectedDayHoldingKey(key: string) {
    if (!key || !dataState.dailyCollectedData || typeof dataState.dailyCollectedData !== 'object') return '';
    const days = Object.keys(dataState.dailyCollectedData).sort().reverse();
    for (let i = 0; i < days.length; i++) {
        const record = dataState.dailyCollectedData[days[i]];
        if (record && typeof record === 'object' && Object.prototype.hasOwnProperty.call(record, key)) return days[i];
    }
    return '';
}

export function collectedMarksFor(barcode: CollectedSource, desiredClosed: unknown, previousClosedAt?: Stamp): CollectedMark[] {
    const key = pickupBarcodeKey(barcode && barcode.code);
    if (!key) return [];
    const priorDay = collectedDayHoldingKey(key) || collectedDayOfStamp(previousClosedAt);
    if (!desiredClosed) return priorDay ? [{ key: key, day: priorDay, value: null }] : [];
    const day = collectedDayOfStamp(barcode && barcode.closedAt);
    if (!day) return [];
    const out: CollectedMark[] = [];
    if (priorDay && priorDay !== day) out.push({ key: key, day: priorDay, value: null });
    out.push({ key: key, day: day, value: collectedMarkValueOf(barcode) });
    return out;
}

export function commitCollectedMarks(marks: readonly CollectedMark[] | null | undefined, quiet?: boolean): Promise<boolean | null> {
    if (!firebaseState.dbRefDailyCollected || !firebaseState.db || !firebaseState.fb || !marks || !marks.length) return Promise.resolve(null);
    const collectedAuthGeneration = firebaseState.authGeneration;
    const collectedDatabase = firebaseState.db;
    const updates: Record<string, CollectedAmount | null> = {};
    marks.forEach((mark) => {
        if (!mark || !mark.key || !mark.day) return;
        updates[`${mark.day}/${mark.key}`] = mark.value ? { c: mark.value.c, d: mark.value.d } : null;
    });
    if (!Object.keys(updates).length) return Promise.resolve(null);
    return firebaseState.fb.update(firebaseState.dbRefDailyCollected, updates).then(() => true, () => {
        if (!quiet && collectedAuthGeneration === firebaseState.authGeneration && collectedDatabase === firebaseState.db) showToast("⚠️ បរាជ័យក្នុងការ Save ចំណូលប្រចាំថ្ងៃ!");
        return null;
    });
}

export function markCollectedRevenue(marks: readonly CollectedMark[] | null | undefined, quiet?: boolean): CollectedMarkBatch | null {
    const list = (marks || []).filter((mark) => mark && mark.key && mark.day);
    if (!list.length) return null;
    return Object.assign(list, { server: commitCollectedMarks(list, quiet) });
}

export function reconcileCollectedPriceState(current: unknown, barcode: MoneyView & { isClosed?: boolean } | null | undefined, keep: unknown) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return null;
    return barcode && barcode.isClosed && keep ? collectedMarkValueOf(barcode) : null;
}

export const COLLECTED_SETTLE_HOLD_MS = 2 * 60 * 1000;

export function collectedSettleHolds(): Map<string, Map<object, number>> {
    const memo: typeof collectedSettleHolds & { holds?: Map<string, Map<object, number>> } = collectedSettleHolds;
    if (!(memo.holds instanceof Map)) memo.holds = new Map();
    return memo.holds;
}

export function holdCollectedSettle(itemId: string) {
    const settles = collectedSettleHolds();
    const token = {};
    let holds = settles.get(itemId);
    if (!holds) settles.set(itemId, holds = new Map());
    holds.set(token, Date.now());
    return () => {
        const current = settles.get(itemId);
        if (!current) return;
        current.delete(token);
        if (!current.size) settles.delete(itemId);
    };
}

export function collectedSettleHeld(itemId: string) {
    const settles = collectedSettleHolds();
    const holds = settles.get(itemId);
    if (!holds) return false;
    let held = false;
    holds.forEach((at, token) => { if (elapsedSince(at) < COLLECTED_SETTLE_HOLD_MS) held = true; else holds.delete(token); });
    if (!holds.size) settles.delete(itemId);
    return held;
}

export async function reconcileCollectedHistory(itemId: string | undefined, keys: readonly string[] | null | undefined, attemptsLeft?: number, preserveCollectedDay?: boolean, quiet?: boolean,
    report?: { refused?: boolean }, operationCurrent?: () => unknown): Promise<true | 'pending' | null> {
    const targetKeys = [...new Set((keys || []).filter(Boolean))];
    if (!targetKeys.length || !firebaseState.dbRefDailyCollected || !firebaseState.db || !firebaseState.fb) return null;
    const clock = preserveCollectedDay ? null : captureClockOperation();
    const attemptLimit = Math.min(3, Math.max(1, attemptsLeft || 3));
    const collectedAuthGeneration = firebaseState.authGeneration;
    const collectedDatabase = firebaseState.db;
    const collectedSdk = firebaseState.fb;
    const historyRef = collectedSdk.ref(collectedDatabase, `zoew_scan_history_cod_dod/${itemId}`);
    const isCurrent = () => collectedAuthGeneration === firebaseState.authGeneration && collectedDatabase === firebaseState.db
        && (!operationCurrent || operationCurrent()) && (!clock || clock.current());
    const barcodesOf = (item: ParcelRow | null | undefined) => {
        const barcodes = scanConfirmedBarcodes(item);
        if (barcodes === null) throw new Error('Pending scan proof unavailable');
        return barcodes;
    };
    const stateOf = (item: ParcelRow | null | undefined): (CollectedState | null)[] => {
        if (scanPendingSlot(item) !== undefined && targetKeys.includes(pickupBarcodeKey(item?.scanPending?.code))) throw new Error('Pending scan not finalized');
        const barcodes = barcodesOf(item);
        return targetKeys.map((key) => {
            const barcode = barcodes.find((entry) => entry && pickupBarcodeKey(entry.code) === key);
            return barcode ? { code: barcode.code, cod: statsMoney(barcode.cod), dod: statsMoney(barcode.dod), isClosed: !!barcode.isClosed, closedAt: barcode.closedAt || null } : null;
        });
    };
    const readState = (snapshot: BackendSnapshot<ParcelRow> | null | undefined) => stateOf(snapshot && snapshot.val());
    const readCurrentState = async () => {
        const history = await dbOp(collectedSdk.get(historyRef));
        if (!isCurrent()) return [];
        const state = history && history.val() ? readState(history)
            : readState(await dbOp(collectedSdk.get(collectedSdk.ref(collectedDatabase, `zoew_recently_deleted_cod_dod/${itemId}`))));
        if (!isCurrent()) return [];
        const missing = new Set(targetKeys.filter((key, index) => !state[index]));
        if (!missing.size) return state;
        const copies = (dataState.deletedItems || []).filter((entry) => entry && typeof entry.id === 'string' && entry.id !== itemId && /^[a-zA-Z0-9_-]+$/.test(entry.id)
            && barcodesOf(entry).some((barcode) => barcode && missing.has(pickupBarcodeKey(barcode.code))));
        for (const copy of copies) {
            const snapshot = await dbOp(collectedSdk.get(collectedSdk.ref(collectedDatabase, `zoew_recently_deleted_cod_dod/${copy.id}`)));
            if (!isCurrent()) return [];
            const value = snapshot && snapshot.val();
            if (!value || value.trashReason !== 'pickup') continue;
            readState(snapshot).forEach((entry, index) => { if (!state[index] && entry && entry.isClosed) state[index] = entry; });
            if (state.every(Boolean)) break;
        }
        if (preserveCollectedDay || state.every(Boolean)) return state;
        const truth = await readPickupTruthViews();
        if (!isCurrent()) return [];
        const place = (item: ParcelRow & { trashReason?: string }, inTrash: boolean) => {
            if (inTrash && !item?.trashReason) return;
            const held = pickupCopyMarks(item, inTrash).filter((mark) => missing.has(mark.key));
            if (!held.length) return;
            const entries = stateOf(item);
            held.forEach((mark) => {
                const index = targetKeys.indexOf(mark.key);
                const entry = entries[index];
                if (!entry || state[index] && (state[index].isClosed || !mark.closed)) return;
                state[index] = { ...entry, isClosed: mark.closed };
            });
        };
        truth.history.forEach((item) => place(item, false));
        truth.trash.forEach((item) => place(item, true));
        return state;
    };
    const failedText = "⚠️ ស្ថានភាពបានរក្សាទុក ប៉ុន្តែចំណូលប្រចាំថ្ងៃមិនទាន់ Sync ពេញលេញទេ!";
    let latePending = false;
    try {
        let state = await readCurrentState();
        for (let attempt = 0; attempt < attemptLimit; attempt++) {
            if (!isCurrent()) return null;
            const barcodes = state.filter((barcode): barcode is CollectedState => Boolean(barcode));
            if (!barcodes.length) break;
            let applied: { server: Promise<boolean | null> } | null;
            if (preserveCollectedDay) {
                const viewDays = new Set(Object.keys(dataState.dailyCollectedData || {}).filter((day) => PICKUP_DATE_KEY_PATTERN.test(day)));
                const now = getServerNow();
                for (let index = 0; index < DAILY_COLLECTED_KEEP_DAYS; index++) viewDays.add(getZoneDateKey(now, -index));
                barcodes.forEach((barcode) => { const day = collectedDayOfStamp(barcode.closedAt); if (day) viewDays.add(day); });
                const days = [...viewDays].sort().reverse();
                const writeLeaf = (day: string, key: string, decide: (current: CollectedAmountView | null) => CollectedAmount | null) => {
                    let held = false;
                    return collectedSdk.runTransaction(collectedSdk.ref(collectedDatabase, `zoew_daily_collected_cod_dod/${day}/${key}`), (current) => {
                        if (!isCurrent()) return;
                        held = !!(current && typeof current === 'object' && !Array.isArray(current));
                        return decide(current);
                    }, { applyLocally: false }).then((result) => ({ committed: !!(result && result.committed), held: held, day: day }));
                };
                const writeBarcode = async (barcode: CollectedState) => {
                    const key = pickupBarcodeKey(barcode.code);
                    const first = await Promise.all(days.map((day) => writeLeaf(day, key, (current) => reconcileCollectedPriceState(current, barcode, true))));
                    if (first.some((entry) => !entry.committed)) return false;
                    const heldDays = first.filter((entry) => entry.held).map((entry) => entry.day);
                    if (!barcode.isClosed || heldDays.length < 2) return true;
                    const older = await Promise.all(heldDays.slice(1).map((day) => writeLeaf(day, key, (current) => reconcileCollectedPriceState(current, barcode, false))));
                    return older.every((entry) => entry.committed);
                };
                applied = { server: Promise.all(barcodes.map(writeBarcode)).then((results) => results.every(Boolean)) };
            } else {
                const days = new Set(Object.keys(dataState.dailyCollectedData || {}).filter((day) => PICKUP_DATE_KEY_PATTERN.test(day)));
                const bounds = getServerClockBounds();
                if (!bounds) return null;
                const now = bounds.lowerMs;
                const cutoff = collectedRetentionCutoffKey(now);
                const latestCutoff = collectedRetentionCutoffKey(bounds.upperMs);
                if (barcodes.some((barcode) => {
                    const day = barcode.isClosed && collectedDayOfStamp(barcode.closedAt);
                    return day && day >= cutoff && day < latestCutoff;
                })) return null;
                for (let index = 0; index < DAILY_COLLECTED_KEEP_DAYS; index++) days.add(getZoneDateKey(now, -index));
                const marks: CollectedMark[] = [];
                barcodes.forEach((barcode) => {
                    const key = pickupBarcodeKey(barcode.code);
                    days.forEach((day) => { marks.push({ key: key, day: day, value: null }); });
                    if (barcode.isClosed) marks.push(...collectedMarksFor(barcode, true, barcode.closedAt).filter((mark) => !mark.value || mark.day >= cutoff));
                });
                applied = markCollectedRevenue(marks, quiet);
            }
            if (!applied) return null;
            let saved;
            try {
                saved = await dbOp(applied.server);
            } catch (error) {
                if (preserveCollectedDay && error && (error as { message?: unknown }).message === 'set' && attempt + 1 < attemptLimit && isCurrent()) {
                    state = await readCurrentState();
                    continue;
                }
                if (dbOpStalled(error) && attempt + 1 < attemptLimit) {
                    const retriesLeft = attemptLimit - attempt - 1;
                    latePending = armLateWrite(applied.server, () => {
                        if (!isCurrent()) return null;
                        return Promise.resolve(reconcileCollectedHistory(itemId, targetKeys, retriesLeft, preserveCollectedDay, quiet, undefined, operationCurrent)).then((saved) => {
                            if (saved === true && isCurrent() && !quiet) showToast("✅ បណ្តាញត្រឡប់មកវិញ — ចំណូលប្រចាំថ្ងៃបាន Sync រួចរាល់!");
                            return saved;
                        });
                    }, null, 'reconcileCollectedHistory');
                }
                throw error;
            }
            if (!saved || !isCurrent()) {
                if (!saved && report && typeof report === 'object') report.refused = true;
                return null;
            }
            const next = await readCurrentState();
            if (!isCurrent()) return null;
            if (JSON.stringify(next) === JSON.stringify(state)) {
                if (state.some((barcode) => !barcode)) break;
                return true;
            }
            state = next;
        }
    } catch (error) {}
    if (!isCurrent()) return null;
    if (latePending) {
        if (!quiet) showToast("⏳ ស្ថានភាពបានរក្សាទុក — ចំណូលប្រចាំថ្ងៃនឹង Sync ដោយស្វ័យប្រវត្តិពេលបណ្តាញត្រឡប់មកវិញ។");
        return 'pending';
    }
    if (!quiet) showToast(failedText);
    return null;
}

export function syncCollectedValueForBarcode(itemId: string, barcodeCode: unknown, operationCurrent?: () => unknown) {
    const key = pickupBarcodeKey(barcodeCode);
    if (!key) return null;
    return reconcileCollectedHistory(itemId, [key], undefined, true, undefined, undefined, operationCurrent);
}

export function collectedTotalsOfDay(record: unknown) {
    const set = collectedSetFromRecord(record);
    const keys = Object.keys(set);
    let cod = 0;
    let dod = 0;
    keys.forEach((key) => { cod += set[key].c; dod += set[key].d; });
    cod = Math.round(cod * 100) / 100;
    dod = Math.round(dod * 100) / 100;
    return { cod: cod, dod: dod, total: Math.round((cod + dod) * 100) / 100, count: keys.length };
}

export const COLLECTED_CLOSER_ZTO = 'zto';
export const COLLECTED_CLOSER_UNKNOWN = '';

export type CollectedCloserTally = { closer: string; count: number; cod: number; dod: number; total: number };

function collectedCloserOf(barcodes: ParcelBarcode[]) {
    const tagged = barcodes.find((barcode): barcode is ParcelBarcode & { closedBy: string } => typeof barcode.closedBy === 'string' && /^[0-9a-f]{8}$/.test(barcode.closedBy));
    if (tagged) return tagged.closedBy;
    return barcodes.some((barcode) => Number(barcode.ztoSignedAt) > 0) ? COLLECTED_CLOSER_ZTO : COLLECTED_CLOSER_UNKNOWN;
}

export function collectedClosersOfDay(day: string, record: unknown, rows: readonly (ParcelRow | null | undefined)[] | null | undefined): CollectedCloserTally[] {
    const set = collectedSetFromRecord(record);
    const keys = Object.keys(set);
    if (!keys.length) return [];
    const wanted = new Set(keys);
    const found = new Map<string, ParcelBarcode[]>();
    (Array.isArray(rows) ? rows : []).forEach((row) => {
        barcodeEntriesOf(row && row.barcodes).forEach(({ barcode }) => {
            if (!barcode || barcode.isClosed !== true || collectedDayOfStamp(barcode.closedAt) !== day) return;
            const key = pickupBarcodeKey(barcode.code);
            if (!key || !wanted.has(key)) return;
            const seen = found.get(key);
            if (seen) seen.push(barcode);
            else found.set(key, [barcode]);
        });
    });
    const sums = new Map<string, { count: number; c: number; d: number }>();
    keys.forEach((key) => {
        const closer = collectedCloserOf(found.get(key) || []);
        let sum = sums.get(closer);
        if (!sum) sums.set(closer, sum = { count: 0, c: 0, d: 0 });
        sum.count += 1;
        sum.c += set[key].c;
        sum.d += set[key].d;
    });
    const rank = (closer: string) => closer === COLLECTED_CLOSER_UNKNOWN ? 2 : closer === COLLECTED_CLOSER_ZTO ? 1 : 0;
    return [...sums.entries()].map(([closer, sum]): CollectedCloserTally => {
        const cod = Math.round(sum.c * 100) / 100;
        const dod = Math.round(sum.d * 100) / 100;
        return { closer: closer, count: sum.count, cod: cod, dod: dod, total: Math.round((cod + dod) * 100) / 100 };
    }).sort((a, b) => rank(a.closer) - rank(b.closer) || b.count - a.count || (a.closer < b.closer ? -1 : a.closer > b.closer ? 1 : 0));
}

export function collectedRetentionCutoffKey(now: number) {
    return getZoneDateKey(now, -(DAILY_COLLECTED_KEEP_DAYS - 1));
}

export function staleCollectedDays(map: unknown, now: number) {
    const source = (map && typeof map === 'object') ? map : {};
    const cutoff = collectedRetentionCutoffKey(now);
    return Object.keys(source)
        .filter((day) => DAILY_COLLECTED_DAY_PATTERN.test(day) && day < cutoff)
        .sort();
}

export function runAutomaticCollectedCleanup() {
    if (sessionVerificationRequired()) return;
    if (!firebaseState.db || !firebaseState.fb || !firebaseState.dbRefDailyCollected) return;
    if (!cleanupClockIsTrustworthy()) return;
    if (dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_COLLECTED)) return;
    const bounds = getServerClockBounds();
    if (!bounds) return;
    const stale = staleCollectedDays(dataState.dailyCollectedData, bounds.lowerMs);
    if (!stale.length) return;
    const collectedAuthGeneration = firebaseState.authGeneration;
    const collectedDatabase = firebaseState.db;
    const payload: Record<string, null> = {};
    stale.forEach((day) => {
        payload[day] = null;
    });
    dbOp(firebaseState.fb.update(firebaseState.dbRefDailyCollected, payload), 'ការសម្អាតចំណូលប្រចាំថ្ងៃ').catch((error) => {
        if (collectedAuthGeneration !== firebaseState.authGeneration || collectedDatabase !== firebaseState.db) return;
        if (window.ZoeErrors) window.ZoeErrors.capture(error, { zone: 'data', context: 'runAutomaticCollectedCleanup' });
    });
}

export function reapplyPickupMarks(applied: PickupApplied | null | undefined, marks: PickupMark[] | null | undefined, scanDateStr?: string | null,
    existingOnly = false, excludedFromServer = false): PickupApplied | null {
    const next = (marks || []).filter((m) => m && m.key);
    const keep: Record<string, boolean> = {};
    next.forEach((m) => { keep[m.key] = true; });
    const excluded = ((applied && applied.previous) || []).filter((p) => !keep[p.key]);
    const day = scanDateStr || (applied && applied.scanDate);
    const onlyExisting = existingOnly || applied?.existingOnly === true;
    if ((excludedFromServer || excluded.some((p) => p.unknown === true)) && excluded.length) {
        const requested = new Set(excluded.map((p) => p.key));
        const written = next.length ? markPickupBarcodes(day, next, onlyExisting, applied?.context) : null;
        const resolved = revertPickupMarks({ scanDate: day, existingOnly: onlyExisting, previous: excluded, context: applied?.context,
            commit: Promise.all([applied && applied.commit, written && written.commit]), marks: ((applied && applied.marks) || []).filter((m) => m && requested.has(m.key)) }, null, true);
        if (!resolved) throw new TypeError('PICKUP_REVERT_DAY_MISSING');
        const commit = Promise.all([resolved.commit, written ? written.commit : true]).then(([truth, saved]) => (truth === true && saved === true ? true : null));
        return { scanDate: day, marks: next, context: applied?.context, previous: written ? written.previous : [], changed: !!(written && written.changed), commit, excludedReverted: true, ...(onlyExisting ? { existingOnly: true } : {}) };
    }
    const undo = excluded.map((p) => ({ key: p.key, phoneKey: p.phoneKey, closed: !!p.closed }));
    const all = undo.concat(next);
    if (!all.length) return null;
    return { ...markPickupBarcodes(day, all, onlyExisting, applied?.context), earlier: applied?.commit };
}

export const PICKUP_HEAL_TRIES = 4;

export function healPickupKeysLeftRow(itemId: string | undefined, applied: PickupApplied | null | undefined) {
    const written = ((applied && applied.marks) || []).filter((m) => m && m.key);
    if (!applied || !written.length || !applied.commit || !/^[a-zA-Z0-9_-]+$/.test(String(itemId || ''))) return applied;
    const healDb = firebaseState.db;
    const healSdk = firebaseState.fb;
    const healGeneration = firebaseState.authGeneration;
    const since = pickupAddClockNow();
    const existingOnly = applied.existingOnly === true;
    const current = () => healDb === firebaseState.db && healGeneration === firebaseState.authGeneration;
    const readRow = async () => {
        if (!healSdk || !healDb) throw new TypeError('PICKUP_HEAL_BACKEND_MISSING');
        const ref = healSdk.ref(healDb, 'zoew_scan_history_cod_dod/' + itemId);
        const url = txRestUrl(ref);
        const row = url ? await txReadServerValue(url) : (await dbOp(healSdk.get(ref))).val();
        return row ? [{ ...row, id: itemId, scanDate: applied.scanDate }] : [];
    };
    const marksIn = (history: ParcelRow[], trash: ParcelRow[]) => new Map<string, PickupMark>(pickupTruthMarks(applied.scanDate, written.map((m) => m.key), history, trash).map((m: PickupMark) => [m.key, m]));
    const commit = Promise.resolve(applied.commit).then(async (saved) => {
        if (saved !== true || !current() || !healSdk) return saved;
        if (applied.earlier) await dbOp(Promise.resolve(applied.earlier)).catch(() => null);
        const owner = await applied.context;
        if (!owner) return null;
        const healDay = applied.scanDate;
        if (!healDay) throw new TypeError('PICKUP_HEAL_DAY_MISSING');
        let seen: unknown = null;
        for (let attempt = 0; attempt < PICKUP_HEAL_TRIES; attempt++) {
            const fence = await capturePickupContext(healDay, owner);
            if (fence.revision === seen) return null;
            seen = fence.revision;
            const counted = (key: string) => Object.prototype.hasOwnProperty.call(fence.present, key);
            const fits = (mark: PickupMark) => mark.closed ? (counted(mark.key) ? fence.present[mark.key] === mark.phoneKey : existingOnly) : existingOnly || !counted(mark.key);
            const own = marksIn(await readRow(), []);
            if (!current()) return null;
            const differs = written.filter((m) => { const mine = own.get(m.key); return !mine || !fits(mine); });
            if (!differs.length) return true;
            const views = await readPickupTruthViews();
            const history = views.history.filter((item: ParcelRow) => item.id !== itemId).concat(await readRow());
            if (!current()) return null;
            const truth = marksIn(history, views.trash);
            const keep = (key: string) => truth.get(key)?.closed === true || !pickupKeyAddedSince(key, since);
            const repair = differs.map((m) => truth.get(m.key)).filter((m): m is PickupMark => !!m && !fits(m) && keep(m.key));
            const settled = differs.every((m) => m.closed || truth.has(m.key)) ? true : null;
            if (!repair.length) return settled;
            const back = repair.filter((m) => m.closed), drop = repair.filter((m) => !m.closed);
            if (back.length) admitPickupKeysClosedAgain(fence.intent, back.map((m) => m.key), history, views.trash);
            if (drop.length) applyPickupMarksInMemory(healDay, drop, existingOnly);
            if (await commitPickupMarks(healDay, repair, existingOnly, true, keep, fence, true, existingOnly) === true) return settled;
        }
        return null;
    }).catch(() => null);
    return { ...applied, commit, pickupCommit: written.some((m) => m.closed) ? applied.commit : commit };
}

export function revertPickupMarks(applied: PickupApplied | null | undefined, truthMarks?: PickupMark[] | null, refreshFromServer = false): PickupApplied | null {
    if (!applied || !applied.scanDate || !applied.previous || !applied.previous.length) return null;
    const previous = applied.previous, scanDate = applied.scanDate;
    if (refreshFromServer) {
        const rollbackDb = firebaseState.db;
        const rollbackGeneration = firebaseState.authGeneration;
        const commit = Promise.resolve(applied.context).then(async (owner) => {
            if (!owner) return null;
            await dbOp(Promise.resolve(applied.commit)).catch(() => null);
            const fence = await capturePickupContext(scanDate, owner);
            const views = await readPickupTruthViews();
            if (rollbackDb !== firebaseState.db || rollbackGeneration !== firebaseState.authGeneration) return null;
            const marks = pickupTruthMarks(applied.scanDate, previous.map((mark) => mark.key), views.history, views.trash);
            const reverted = revertPickupMarks({ ...applied, context: fence, compareRevision: true }, marks);
            return reverted ? reverted.commit : null;
        }).catch(() => null);
        return Object.assign({}, applied, { commit, pickupCommit: undefined, marks: undefined, reverted: true });
    }
    const truth = new Map<string, PickupMark>();
    (Array.isArray(truthMarks) ? truthMarks : []).forEach((mark) => { if (mark && mark.key) truth.set(mark.key, mark); });
    const wanted = new Map<string, PickupMark>();
    (applied.marks || []).forEach((mark) => { if (mark && mark.key) wanted.set(mark.key, mark); });
    const marks = previous.map((p) => {
        if (p.unknown === true) {
            const found = truth.get(p.key);
            return found ? { key: p.key, phoneKey: found.phoneKey, closed: !!found.closed } : null;
        }
        const requested = wanted.get(p.key);
        const changed = requested && (!!requested.closed !== !!p.closed || requested.closed && requested.phoneKey !== p.phoneKey);
        const current = changed ? truth.get(p.key) || p : p;
        return { key: p.key, phoneKey: current.phoneKey, closed: !!current.closed };
    }).filter((mark): mark is PickupMark => Boolean(mark));
    if (!marks.length) return Object.assign({}, applied, { commit: Promise.resolve(null), pickupCommit: undefined, marks: undefined, reverted: true });
    applyPickupMarksInMemory(applied.scanDate, marks, applied.existingOnly === true);
    const commit = commitPickupMarks(applied.scanDate, marks, applied.existingOnly === true, false, undefined, applied.context, applied.compareRevision === true);
    return Object.assign({}, applied, { commit: commit, pickupCommit: undefined, marks: undefined, reverted: true });
}

let pickupResetCheck: { generation: number } | null = null;

function toldPickupResetRuns() {
    const runs = dataState.pickupResetInFlight || pickupResetCheck?.generation === firebaseState.authGeneration;
    if (runs) showToast('⏳ Reset មុនកំពុងដំណើរការ — សូមរង់ចាំវាចប់សិន។');
    return runs;
}

export function requestPinBeforeResetPickup() {
    if (toldPickupResetRuns()) return;
    requestPinBeforeConfig(resetPickupStats, 'resetPickup');
}

let pickupResetOwner: object | null = null;

function applyPickupResetSnapshot(dateKey: string, result: Pick<BackendPickupResetResult, 'snapshot'> | null | undefined) {
    const saved = result?.snapshot?.val() as PickupDayView | null | undefined;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return;
    const currentRevision = dataState.dailyPickupData[dateKey]?.pickupRevision;
    if (Number.isSafeInteger(currentRevision) && (!Number.isSafeInteger(saved.pickupRevision) || (currentRevision as number) > (saved.pickupRevision as number))) return;
    dataState.dailyPickupData[dateKey] = { ...saved, pickedUpPhones: saved.pickedUpPhones || {}, pickedUpBarcodes: saved.pickedUpBarcodes || {} };
}

async function recheckPickupReset(scope: string, uid: string | undefined) {
    const check = { generation: firebaseState.authGeneration };
    pickupResetCheck = check;
    const job = startJobToast('⏳ កំពុងពិនិត្យ Reset មុនជាមួយ Server...');
    try { await resumePickupResetOutcomes(); }
    finally {
        job.end();
        if (pickupResetCheck === check) pickupResetCheck = null;
    }
    if (scope !== liveShopScope() || uid !== firebaseState.auth?.currentUser?.uid) return;
    const state = pickupResetPendingState(scope, uid);
    showToast(state === 'unavailable' ? PICKUP_RESET_UNAVAILABLE_TEXT : state ? PICKUP_RESET_PENDING_TEXT : PICKUP_RESET_CHECKED_TEXT);
}

export async function resetPickupStats() {
    if (toldPickupResetRuns()) return;
    const resetScope = liveShopScope();
    const resetUid = firebaseState.auth?.currentUser?.uid;
    const pendingState = resetScope && resetUid ? pickupResetPendingState(resetScope, resetUid) : '';
    if (pendingState === 'pending') return recheckPickupReset(resetScope, resetUid);
    if (pendingState) {
        showToast(PICKUP_RESET_UNAVAILABLE_TEXT);
        return;
    }
    const filterLabel = getCurrentFilterLabel();
    if (!pickupStatsAreMeasurable(pickupStatsScope())) {
        requestDailyArchive();
        showToast(`⏳ ចំនួន «យករួច» មិនទាន់ Sync — សូមរង់ចាំបន្តិច រួច Reset តម្រង «${filterLabel}» ម្តងទៀត។`);
        return;
    }
    const targetDates = getPickupResetTargetDates();
    if (!targetDates.length) {
        showToast(`⚠️ គ្មានទិន្នន័យ «យករួច» ក្នុងតម្រង «${filterLabel}» ដើម្បី Reset ទេ។`);
        return;
    }
    const customersNow = () => targetDates.reduce((sum, d) => sum + countPickedUpCustomers(dataState.dailyPickupData[d]), 0);
    const packagesNow = () => targetDates.reduce((sum, d) => sum + (parseParcelNumber((dataState.dailyPickupData[d] || {}).packagesPickedUp) || 0), 0);
    const currentCustomers = customersNow();
    const currentPackages = packagesNow();
    if (!currentCustomers && !currentPackages) {
        showToast(`⚠️ តម្រង «${filterLabel}» មានចំនួនយករួច 0 រួចជាស្រេច — គ្មានអ្វីត្រូវ Reset ទេ។`);
        return;
    }
    const scopeNote = uiState.currentFilterMode === 'all'
        ? `ទិន្នន័យ ${targetDates.length} ថ្ងៃ`
        : `ថ្ងៃផ្សេងមិនប៉ះពាល់ទេ`;
    if (!await askInApp(`តើអ្នកពិតជាចង់ Reset ចំនួនអតិថិជនយក (${currentCustomers}) និងចំនួនកញ្ចប់យក (${currentPackages}) ក្នុងតម្រង «${filterLabel}» ទៅ 0 មែនទេ?\n\n· ${scopeNote}\n· ទឹកប្រាក់ COD/DOD និងបញ្ជីកញ្ចប់ មិនប្តូរទេ`,
        'Reset ទៅ 0', () => !dataState.pickupResetInFlight && customersNow() === currentCustomers && packagesNow() === currentPackages)) return;
    if (!firebaseState.dbRefDailyPickup || !firebaseState.db || !firebaseState.fb) {
        showToast("⚠️ មិនអាច Reset បានទេ! សូមពិនិត្យការតភ្ជាប់ Firebase ហើយសាកល្បងម្តងទៀត។");
        return;
    }
    if (!resetScope || !resetUid) {
        showToast('⚠️ មិនទាន់ផ្ទៀងផ្ទាត់ហាង និងគណនីសម្រាប់ Reset ទេ។');
        return;
    }
    const confirmedPendingState = pickupResetPendingState(resetScope, resetUid);
    if (confirmedPendingState) {
        showToast(confirmedPendingState === 'unavailable' ? PICKUP_RESET_UNAVAILABLE_TEXT : PICKUP_RESET_PENDING_TEXT);
        return;
    }

    const resetDatabase = firebaseState.db;
    const resetAuthGeneration = firebaseState.authGeneration;
    const resetSdk = firebaseState.fb;
    const resetOwner = {};
    pickupResetOwner = resetOwner;
    const resetIsCurrent = () => pickupResetOwner === resetOwner && resetDatabase === firebaseState.db && resetSdk === firebaseState.fb
        && resetAuthGeneration === firebaseState.authGeneration && resetScope === liveShopScope() && resetUid === firebaseState.auth?.currentUser?.uid;
    dataState.pickupResetInFlight = true;
    let result;
    let resetDays = 0;
    const progress = () => `⏳ កំពុង Reset ${resetDays}/${targetDates.length} ថ្ងៃ...`;
    const job = startJobToast(progress());
    try {
        result = await runPickupResetBatch(targetDates, resetIsCurrent, (dateKey, saved) => {
            if (!resetIsCurrent()) return;
            applyPickupResetSnapshot(dateKey, saved);
            resetDays++;
            job.step(progress());
        });
    } finally {
        job.end();
        if (resetIsCurrent()) dataState.pickupResetInFlight = false;
    }
    if (!resetIsCurrent()) return;
    refreshCurrentHistoryView();
    if (!result || result.status === 'hold') {
        showToast((result?.doneCount ? `⏳ Reset បានផ្ទៀងផ្ទាត់ ${result.doneCount} ថ្ងៃ។ ` : '') + PICKUP_RESET_PENDING_TEXT);
    } else if (result.status === 'unavailable') {
        showToast(PICKUP_RESET_UNAVAILABLE_TEXT);
    } else if (result.status !== 'stale' && !result.doneCount && result.failedCount > 0) {
        showToast('❌ Reset មិនបានជោគជ័យទេ — គ្មានការសម្អាតដែលបានបញ្ជាក់។ សូម Sync រួចពិនិត្យមុនសាកល្បងម្តងទៀត។');
    } else if (result.status === 'complete') {
        showToast(`✅ Reset ចំនួនអតិថិជន និងកញ្ចប់យករួច ក្នុងតម្រង «${filterLabel}» ជោគជ័យ!`);
    } else if (result.status !== 'stale') {
        showToast(`⚠️ Reset បានផ្ទៀងផ្ទាត់ ${result.doneCount} ថ្ងៃ — សូមពិនិត្យទិន្នន័យមុនស្នើ Reset ថ្មី។`);
    }
}
