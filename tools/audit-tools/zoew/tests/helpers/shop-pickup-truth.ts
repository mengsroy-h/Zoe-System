/** «យករួច» ត្រូវ និងចំនួនដែលហាងបង្ហាញ ៖ អានពី Server ក្លែងផ្ទាល់ មិនហៅកូដ App (`shop-pickup-heal` · `shop-journal-ends`)។ */
import { LAB_DAY, ROOTS, type ShopLab } from './shop-lab';

type Json = any;
const SHOP_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh' });
const dayOf = (stamp: number) => SHOP_DAY.format(stamp);
export const rowsOf = (lab: ShopLab, root: string) => Object.values(lab.shop().raw(root) || {}) as Json[];
export const barcodesOf = (row: Json) => Object.values(row.barcodes || {}) as Json[];
const addedCodes = (row: Json): string[] => row.restoreClaimId ? JSON.parse(row.restoreAddedCodes || '[]') : [];

/** កញ្ចប់ «យករួច» ពិត ៖ barcode បិទ ដែលនៅប្រវត្តិ ឬក្នុងធុងដោយលុយមិនត្រូវបានដក។ */
export function pickupTruth(lab: ShopLab) {
    const keys: Record<string, string> = {}, leaves: Record<string, [string, number, number]> = {}, known = new Set<string>();
    const take = (row: Json, barcode: Json) => { keys[barcode.code] = row.phone; leaves[barcode.code] = [dayOf(barcode.closedAt), barcode.cod, barcode.dod]; };
    for (const row of rowsOf(lab, ROOTS.history)) for (const barcode of barcodesOf(row)) if (!addedCodes(row).includes(barcode.code)) { known.add(barcode.code); if (barcode.isClosed) take(row, barcode); }
    for (const row of rowsOf(lab, ROOTS.trash)) for (const barcode of barcodesOf(row)) { known.add(barcode.code); if (barcode.isClosed && !/^(remove|returned)$/.test(row.trashReason)) take(row, barcode); }
    return { keys, leaves, known };
}

/** ចំនួនដែលហាងកំពុងបង្ហាញ (លើ Server) ៖ តែ barcode ដែលនៅមានកន្លែង។ */
export function pickupShown(lab: ShopLab, known: Set<string>) {
    const day = lab.shop().raw(`${ROOTS.pickup}/${LAB_DAY}`) || {}, all: Record<string, string> = day.pickedUpBarcodes || {}, phones: Record<string, number> = {};
    for (const phone of Object.values(all)) phones[phone] = (phones[phone] || 0) + 1;
    const leaves: Record<string, [string, number, number]> = {};
    for (const [date, record] of Object.entries(lab.shop().raw(ROOTS.collected) || {}) as [string, Json][]) for (const [key, leaf] of Object.entries(record) as [string, Json][]) {
        if (known.has(key)) leaves[key] = leaves[key] ? ['ពីរថ្ងៃ', 0, 0] : [date, leaf.c || 0, leaf.d || 0];
    }
    return { keys: Object.fromEntries(Object.entries(all).filter(([key]) => known.has(key))), leaves,
        sums: { packages: day.packagesPickedUp || 0, phones: day.pickedUpPhones || {} }, wanted: { packages: Object.keys(all).length, phones } };
}
