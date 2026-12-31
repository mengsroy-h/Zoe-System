import { must } from '../core/check';
import { PICKUP_DATE_KEY_PATTERN, getServerClockBounds } from '../core/clock';
import { liveShopScope } from '../core/shop-scope';
import { dataState, firebaseState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_COLLECTED, DB_LISTENER_KEY_DAILY_PICKUP } from '../core/text';
import { dailyScopeLoaded } from '../services/daily-window';
import { dbListenerViewIsStale } from '../services/listener-health';
import { dbOp } from '../services/network';
import { rowOperationActive } from '../services/row-operation-lock';
import { readRestoreServerNode } from '../services/server-node';
import { barcodeEntriesOf, itemHasRestoreMarkers } from './barcode';
import { DAILY_COLLECTED_KEEP_DAYS, collectedDayOfStamp, collectedDayOfThisScan, collectedMarkValueOf, collectedRetentionCutoffKey, collectedSetFromRecord, commitCollectedMarks, reconcileCollectedHistory } from './collected';
import type { DeletedParcelRow, ParcelBarcode } from './parcel';
import { getPickupPhoneKey, pickupBarcodeKey, pickupSetFromRecord } from './pickup-marks';
import { pickupClosedReceiptKeys } from './pickup-plan';
import { capturePickupContext, commitPickupMarks, pickupContextIsCurrent, pickupMetadata } from './pickup-day';
import type { CollectedMark, PickupDayView, PickupMark } from './statistics';
import { DAY_MS } from './time-limits';
import { trashReasonDeducted } from './trash-reason';

type PickupRow = DeletedParcelRow | null | undefined;
type PickupDay = { present: Record<string, string>; epoch: number };
type PickupViews = { leaves: Map<string, CollectedMark[]> | null; cutoff: string; cutoffAt: number; closingDays: Map<number, string> };
type PickupOwed = { marks: PickupMark[]; written: string[]; dropped: CollectedMark[] };
export type PickupCopy = { id: string; inTrash: boolean };
export type PickupMismatch = PickupCopy & { day: string; keys: string[]; owed: string };

const CLOSING_DAY_SLOT_MS = 15 * 60 * 1000;
const PLAIN_CODE = /^[A-Z0-9]+$/;

const keyOfCode = (code: unknown) => typeof code === 'string' && PLAIN_CODE.test(code) ? code : pickupBarcodeKey(code);
const healBarcodesOf = (item: PickupRow) => Array.isArray(item?.barcodes) ? item.barcodes : barcodeEntriesOf(item?.barcodes).map(({ barcode }) => barcode);
const owes = (owed: PickupOwed) => owed.marks.length + owed.written.length + owed.dropped.length > 0;

function pickupDayView(record: PickupDayView | null | undefined): PickupDay | null {
    try {
        return { epoch: pickupMetadata(record).epoch, present: pickupSetFromRecord(record) };
    } catch (error) { return null; }
}

function copyAtRest(item: PickupRow, inTrash: boolean): item is DeletedParcelRow {
    return !!item && typeof item === 'object' && !itemHasRestoreMarkers(item) && !item.clearClaim && !rowOperationActive(item)
        && (!inTrash || !!item.trashReason && !item.restoreClaim) && healBarcodesOf(item).every((barcode) => !barcode?.trashClaim);
}

function collectedLeavesByKey() {
    const leaves = new Map<string, CollectedMark[]>();
    for (const [day, record] of Object.entries(dataState.dailyCollectedData || {})) for (const [key, value] of Object.entries(collectedSetFromRecord(record))) {
        const held = leaves.get(key);
        if (held) held.push({ key, day, value });
        else leaves.set(key, [{ key, day, value }]);
    }
    return leaves;
}

function pickupViews(): PickupViews {
    const now = getServerClockBounds()?.upperMs;
    const measurable = now !== undefined && !dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_COLLECTED);
    return { leaves: measurable ? collectedLeavesByKey() : null, cutoff: measurable ? collectedRetentionCutoffKey(now) : '',
        cutoffAt: measurable ? now - (DAILY_COLLECTED_KEEP_DAYS + 1) * DAY_MS : 0, closingDays: new Map() };
}

function closingDayOf(barcode: ParcelBarcode, views: PickupViews) {
    const stamp = Number(barcode.closedAt), slot = Math.floor(stamp / CLOSING_DAY_SLOT_MS);
    if (!(stamp >= views.cutoffAt)) return '';
    const known = views.closingDays.get(slot);
    if (known !== undefined) return known;
    const day = collectedDayOfStamp(stamp);
    views.closingDays.set(slot, day);
    return day;
}

function pickupOwedOf(item: PickupRow, inTrash: boolean, day: PickupDay | null, views: PickupViews): PickupOwed {
    const owed: PickupOwed = { marks: [], written: [], dropped: [] };
    if (!item || typeof item !== 'object') return owed;
    const uncounted = inTrash && trashReasonDeducted(item), phoneKey = getPickupPhoneKey(item);
    let proven: Set<string> | null = null;
    for (const barcode of healBarcodesOf(item)) {
        const key = keyOfCode(barcode?.code);
        if (!barcode || !key) continue;
        const closed = !uncounted && barcode.isClosed === true;
        if (day) {
            const counted = Object.prototype.hasOwnProperty.call(day.present, key);
            if (!closed && counted) owed.marks.push({ key, phoneKey, closed });
            else if (closed && counted && day.present[key] !== phoneKey && !(inTrash && phoneKey.startsWith('__item_'))) owed.marks.push({ key, phoneKey, closed });
            else if (closed && !counted) {
                if (day.epoch > 0) proven ||= new Set(pickupClosedReceiptKeys({ date: item.scanDate ?? '', scope: liveShopScope(), pickupResetEpoch: day.epoch }, [item], []));
                if (!proven || proven.has(key)) owed.marks.push({ key, phoneKey, closed });
            }
        }
        if (!views.leaves) continue;
        const closing = closed && barcode.isDeducted !== true ? closingDayOf(barcode, views) : '';
        const held = views.leaves.get(key)?.filter((leaf) => leaf.day === closing || collectedDayOfThisScan(leaf.day, barcode.createdAt));
        if (!closed) {
            if (held?.length) owed.dropped.push(...held.map((leaf) => ({ ...leaf, value: null })));
            continue;
        }
        if (!closing || closing < views.cutoff) continue;
        const value = collectedMarkValueOf(barcode), leaf = held?.[0];
        if (held?.length !== 1 || leaf?.day !== closing || leaf.value?.c !== value.c || leaf.value.d !== value.d) owed.written.push(key);
    }
    return owes(owed) && copyAtRest(item, inTrash) ? owed : { marks: [], written: [], dropped: [] };
}

function repeatedPickupKeys(keys: ReadonlySet<string>) {
    const once = new Set<string>(), repeated = new Set<string>();
    if (keys.size) for (const rows of [dataState.scanHistory, dataState.deletedItems]) for (const item of rows || []) for (const barcode of healBarcodesOf(item)) {
        const key = keyOfCode(barcode?.code);
        if (!keys.has(key)) continue;
        if (once.has(key)) repeated.add(key);
        else once.add(key);
    }
    return repeated;
}

function withoutRepeatedKeys(all: readonly PickupOwed[]): PickupOwed[] {
    const keysOf = (owed: PickupOwed) => [...owed.marks.map((mark) => mark.key), ...owed.dropped.map((mark) => mark.key), ...owed.written];
    const repeated = repeatedPickupKeys(new Set(all.flatMap(keysOf)));
    return repeated.size ? all.map((owed) => ({ marks: owed.marks.filter((mark) => !repeated.has(mark.key)),
        written: owed.written.filter((key) => !repeated.has(key)), dropped: owed.dropped.filter((mark) => !repeated.has(mark.key)) })) : [...all];
}

export function findPickupMismatches(): PickupMismatch[] {
    const views = pickupViews(), days = new Map<string, PickupDay | null>();
    const found: { copy: PickupCopy; day: string; owed: PickupOwed }[] = [];
    const look = (rows: readonly PickupRow[] | null | undefined, inTrash: boolean) => (rows || []).forEach((item) => {
        const day = item?.scanDate;
        if (!item?.id || typeof day !== 'string') return;
        if (!days.has(day)) days.set(day, PICKUP_DATE_KEY_PATTERN.test(day) && dailyScopeLoaded(day) ? pickupDayView(dataState.dailyPickupData?.[day]) : null);
        const owed = pickupOwedOf(item, inTrash, days.get(day) ?? null, views);
        if (owes(owed)) found.push({ copy: { id: item.id, inTrash }, day, owed });
    });
    look(dataState.scanHistory, false);
    look(dataState.deletedItems, true);
    const single = withoutRepeatedKeys(found.map((one) => one.owed));
    return found.flatMap(({ copy, day }, index) => {
        const owed = single[index];
        return owed && owes(owed) && PICKUP_DATE_KEY_PATTERN.test(day)
            ? [{ ...copy, day, owed: JSON.stringify(owed), keys: [...new Set([...owed.marks, ...owed.dropped].map((mark) => mark.key).concat(owed.written))] }] : [];
    });
}

export async function settlePickupCopies(day: string, copies: readonly PickupCopy[], isCurrent: () => boolean = () => true): Promise<boolean> {
    const context = await capturePickupContext(day);
    const current = () => isCurrent() && pickupContextIsCurrent(context);
    const rows = await Promise.all(copies.map(async ({ id, inTrash }) => {
        const row = await readRestoreServerNode<DeletedParcelRow>(context.sdk, context.db, (inTrash ? 'zoew_recently_deleted_cod_dod/' : 'zoew_scan_history_cod_dod/') + id);
        return row && typeof row === 'object' && row.scanDate === day ? { ...row, id } : null;
    }));
    if (!current()) return false;
    const views = pickupViews();
    const owed = withoutRepeatedKeys(copies.map((copy, index) => pickupOwedOf(rows[index] ?? null, copy.inTrash, context, views)));
    const marks = owed.flatMap((one) => one.marks), dropped = owed.flatMap((one) => one.dropped);
    let settled = !marks.length || await commitPickupMarks(day, marks, false, true, undefined, context, true) === true;
    if (dropped.length && current()) settled = await dbOp(commitCollectedMarks(dropped, true)) === true && settled;
    for (const [index, copy] of copies.entries()) {
        const written = owed[index]?.written ?? [];
        if (written.length && current()) settled = await reconcileCollectedHistory(copy.id, written, undefined, undefined, true, undefined, current) === true && settled;
    }
    return settled && current();
}

export async function settlePickupBeforeMove(item: PickupRow, isCurrent: () => boolean = () => true): Promise<boolean> {
    const day = item?.scanDate, id = item?.id;
    if (!id || typeof day !== 'string' || !PICKUP_DATE_KEY_PATTERN.test(day)) return true;
    const loaded = dailyScopeLoaded(day);
    if (loaded && dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_PICKUP)) return false;
    try {
        const record = loaded ? dataState.dailyPickupData?.[day]
            : await readRestoreServerNode<PickupDayView>(must(firebaseState.fb, 'sdk'), must(firebaseState.db, 'db'), 'zoew_daily_pickup_cod_dod/' + day);
        if (!isCurrent()) return false;
        const [owed] = withoutRepeatedKeys([pickupOwedOf(item, true, pickupDayView(record), pickupViews())]);
        if (!owed) return false;
        return !owes(owed) || await settlePickupCopies(day, [{ id, inTrash: true }], isCurrent);
    } catch (error) { return false; }
}
