import { barcodeEntriesOf } from './barcode';
import { parseParcelNumber } from './parcel-number';

// 🛡️ Package count guard (read-only) · for every scan day still inside trash retention:
//   ស្កេនតាមថ្ងៃ (daily revenue `totalCount`) = អតិថិជនយក (daily pickup `packagesPickedUp`, closed barcodes)
//                                              + open barcodes still in history
//                                              + open trash barcodes whose money was not deducted (Delete · a deduction not landed yet)
// A day where the two sides differ holds a parcel that left history without reaching trash (or the reverse).
// Dec 2026: an automatic ZTO-returned cleanup deleted one row and never wrote its trash copy ➜ 898 scanned · 850 picked · 47 open.
// ⛔ never repairs: it only measures and reports.

export type PackageCountGap = { day: string; scanned: number; picked: number; open: number; kept: number; gap: number };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function units(item, predicate: (barcode: any) => boolean) {
    const entries = barcodeEntriesOf(item && item.barcodes);
    if (entries.length) return entries.filter(({ barcode }) => barcode && predicate(barcode)).length;
    const count = Math.max(0, Math.round(parseParcelNumber(item && item.count) || 0));
    return item && predicate(item) ? count : 0;
}

const isOpen = (b) => b.isClosed !== true;
const keepsMoney = (b) => b.isClosed !== true && b.isDeducted !== true;

export function findPackageCountGaps(input: {
    dailyRevenue: Record<string, any> | null | undefined;
    dailyPickup: Record<string, any> | null | undefined;
    history: any[] | null | undefined;
    trash: any[] | null | undefined;
    sinceDay: string;
    untilDay?: string;
}): PackageCountGap[] {
    const open = new Map<string, number>();
    const kept = new Map<string, number>();
    const add = (map: Map<string, number>, day, n: number) => { if (n && typeof day === 'string') map.set(day, (map.get(day) || 0) + n); };
    (input.history || []).forEach((item) => add(open, item && item.scanDate, units(item, isOpen)));
    (input.trash || []).forEach((item) => add(kept, item && item.scanDate, units(item, keepsMoney)));
    const gaps: PackageCountGap[] = [];
    Object.keys(input.dailyRevenue || {}).sort().forEach((day) => {
        if (!DAY_RE.test(day) || day < input.sinceDay || (input.untilDay && day > input.untilDay)) return;
        const scanned = parseParcelNumber(input.dailyRevenue[day] && input.dailyRevenue[day].totalCount);
        if (!Number.isFinite(scanned)) return;
        const pickedRaw = input.dailyPickup && input.dailyPickup[day] ? parseParcelNumber(input.dailyPickup[day].packagesPickedUp) : 0;
        const picked = Number.isFinite(pickedRaw) ? pickedRaw : 0;
        const gap = scanned - picked - (open.get(day) || 0) - (kept.get(day) || 0);
        if (gap !== 0) gaps.push({ day, scanned, picked, open: open.get(day) || 0, kept: kept.get(day) || 0, gap });
    });
    return gaps;
}
