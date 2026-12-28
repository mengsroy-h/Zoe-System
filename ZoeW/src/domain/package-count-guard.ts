import { barcodeEntriesOf } from './barcode';
import type { DeletedParcelRow, ParcelRow } from './parcel';
import { parseParcelNumber } from './parcel-number';
import type { LedgerBucketView, PickupDayView } from './statistics';

export type PackageCountGap = { day: string; scanned: number; picked: number; open: number; kept: number; gap: number };

type CountedUnit = { isClosed?: boolean; isDeducted?: boolean };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function units(item: ParcelRow | null | undefined, predicate: (unit: CountedUnit) => boolean) {
    const entries = barcodeEntriesOf(item && item.barcodes);
    if (entries.length) return entries.filter(({ barcode }) => barcode && predicate(barcode)).length;
    const count = Math.max(0, Math.round(parseParcelNumber(item && item.count) || 0));
    return item && predicate(item) ? count : 0;
}

const isOpen = (b: CountedUnit) => b.isClosed !== true;
const keepsMoney = (b: CountedUnit) => b.isClosed !== true && b.isDeducted !== true;

export function findPackageCountGaps(input: {
    dailyRevenue: Partial<Record<string, LedgerBucketView>> | null | undefined;
    dailyPickup: Partial<Record<string, PickupDayView>> | null | undefined;
    history: ParcelRow[] | null | undefined;
    trash: DeletedParcelRow[] | null | undefined;
    sinceDay: string;
    untilDay?: string;
}): PackageCountGap[] {
    const open = new Map<string, number>();
    const kept = new Map<string, number>();
    const add = (map: Map<string, number>, day: string | null | undefined, n: number) => { if (n && typeof day === 'string') map.set(day, (map.get(day) || 0) + n); };
    (input.history || []).forEach((item) => add(open, item && item.scanDate, units(item, isOpen)));
    (input.trash || []).forEach((item) => add(kept, item && item.scanDate, units(item, keepsMoney)));
    const gaps: PackageCountGap[] = [];
    const dailyRevenue = input.dailyRevenue || {};
    Object.keys(dailyRevenue).sort().forEach((day) => {
        if (!DAY_RE.test(day) || day < input.sinceDay || (input.untilDay && day > input.untilDay)) return;
        const scanned = parseParcelNumber(dailyRevenue[day] && dailyRevenue[day].totalCount);
        if (!Number.isFinite(scanned)) return;
        const pickup = input.dailyPickup && input.dailyPickup[day];
        if (pickup && Number.isSafeInteger(pickup.pickupResetEpoch) && (pickup.pickupResetEpoch as number) > 0) return;
        const pickedRaw = pickup ? parseParcelNumber(pickup.packagesPickedUp) : 0;
        const picked = Number.isFinite(pickedRaw) ? pickedRaw : 0;
        const gap = scanned - picked - (open.get(day) || 0) - (kept.get(day) || 0);
        if (gap !== 0) gaps.push({ day, scanned, picked, open: open.get(day) || 0, kept: kept.get(day) || 0, gap });
    });
    return gaps;
}
