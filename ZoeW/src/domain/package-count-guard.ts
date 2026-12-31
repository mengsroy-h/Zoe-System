import { getZoneDateKey } from '../core/timezone';
import { barcodeEntriesOf } from './barcode';
import { barcodeRegistryKey } from './barcode-key';
import type { DeletedParcelRow, ParcelRow } from './parcel';
import { DAY_NOTE_GONE, DAY_NOTE_MANUAL, DAY_NOTE_PAID, ledgerDedOf } from './ledger';
import { parseParcelNumber } from './parcel-number';
import type { LedgerBucketView, PickupDayView } from './statistics';

export type PackageCountGap = { day: string; scanned: number; picked: number; open: number; kept: number; gap: number };

type CountedUnit = { isClosed?: boolean | undefined; isDeducted?: boolean };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function units(item: ParcelRow | null | undefined, predicate: (unit: CountedUnit) => boolean) {
    const entries = barcodeEntriesOf(item && item.barcodes);
    if (entries.length) return entries.filter(({ barcode }) => barcode && predicate(barcode)).length;
    const count = Math.max(0, Math.round(parseParcelNumber(item && item.count) || 0));
    return item && predicate(item) ? count : 0;
}

const isOpen = (b: CountedUnit) => b.isClosed !== true;
const keepsMoney = (b: CountedUnit) => b.isClosed !== true && b.isDeducted !== true;

export const keptUnpickedOf = (item: DeletedParcelRow | null | undefined) => units(item, keepsMoney);

function notedCount(record: LedgerBucketView | undefined, inTrash: Set<string | null | undefined>) {
    return Object.keys(record?.ded || {}).reduce((sum, id) => {
        const manual = id.startsWith(DAY_NOTE_MANUAL), trashId = id.slice(DAY_NOTE_GONE.length), gone = id.startsWith(DAY_NOTE_GONE) && !inTrash.has(trashId);
        const note = manual || gone ? ledgerDedOf(record, id) : null;
        if (!note) return sum;
        if (manual) return sum + (note.back ? note.count : -note.count);
        const deducted = ledgerDedOf(record, trashId);
        return sum + Math.max(0, note.count - (deducted && !deducted.back ? deducted.count : 0));
    }, 0);
}

function replacedPickupCount(day: string, record: LedgerBucketView | undefined, pickup: PickupDayView | undefined, rows: (ParcelRow | DeletedParcelRow | null | undefined)[], inTrash: Set<string | null | undefined>) {
    let purged = 0, purgedOnScanDay = 0;
    Object.keys(record?.ded || {}).forEach((id) => {
        const note = id.startsWith(DAY_NOTE_PAID) && !inTrash.has(id.slice(DAY_NOTE_PAID.length)) ? ledgerDedOf(record, id) : null;
        if (!note) return;
        purged += note.count;
        if (getZoneDateKey(note.at, 0) === day) purgedOnScanDay += note.count;
    });
    if (!purgedOnScanDay) return 0;
    const held = new Set(rows.flatMap((item) => item && item.scanDate === day ? barcodeEntriesOf(item.barcodes).map(({ barcode }) => barcodeRegistryKey(barcode?.code)) : []));
    const missing = purged - Object.keys(pickup?.pickedUpBarcodes || {}).filter((key) => !held.has(key)).length;
    return Math.max(0, Math.min(purgedOnScanDay, missing));
}

export function findPackageCountGaps(input: {
    dailyRevenue: Partial<Record<string, LedgerBucketView>> | null | undefined;
    dailyPickup: Partial<Record<string, PickupDayView>> | null | undefined;
    history: ParcelRow[] | null | undefined;
    trash: DeletedParcelRow[] | null | undefined;
    sinceDay: string;
    untilDay?: string;
}): PackageCountGap[] {
    const dailyRevenue = input.dailyRevenue || {};
    const open = new Map<string, number>();
    const kept = new Map<string, number>();
    const add = (map: Map<string, number>, day: string | null | undefined, n: number) => { if (n && typeof day === 'string') map.set(day, (map.get(day) || 0) + n); };
    (input.history || []).forEach((item) => add(open, item && item.scanDate, units(item, isOpen)));
    (input.trash || []).forEach((item) => {
        const deducted = item ? ledgerDedOf(dailyRevenue[String(item.scanDate)], String(item.id)) : null;
        if (!deducted || deducted.back) add(kept, item && item.scanDate, units(item, keepsMoney));
    });
    const inTrash = new Set((input.trash || []).map((item) => item && item.id));
    const gaps: PackageCountGap[] = [];
    Object.keys(dailyRevenue).sort().forEach((day) => {
        if (!DAY_RE.test(day) || day < input.sinceDay || (input.untilDay && day > input.untilDay)) return;
        const total = parseParcelNumber(dailyRevenue[day] && dailyRevenue[day].totalCount);
        if (!Number.isFinite(total)) return;
        const scanned = total - notedCount(dailyRevenue[day], inTrash);
        const pickup = input.dailyPickup && input.dailyPickup[day];
        if (pickup && Number.isSafeInteger(pickup.pickupResetEpoch) && pickup.pickupResetEpoch > 0) return;
        const pickedRaw = pickup ? parseParcelNumber(pickup.packagesPickedUp) : 0;
        const picked = Number.isFinite(pickedRaw) ? pickedRaw : 0;
        const raw = scanned - picked - (open.get(day) || 0) - (kept.get(day) || 0);
        const gap = raw > 0 ? Math.max(0, raw - replacedPickupCount(day, dailyRevenue[day], pickup || undefined, [...(input.history || []), ...(input.trash || [])], inTrash)) : raw;
        if (gap !== 0) gaps.push({ day, scanned, picked, open: open.get(day) || 0, kept: kept.get(day) || 0, gap });
    });
    return gaps;
}
