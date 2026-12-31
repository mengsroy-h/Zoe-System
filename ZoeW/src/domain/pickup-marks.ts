import { barcodeEntriesOf, itemHasRestoreMarkers, restorePendingCode } from './barcode';
import { trashReasonDeducted } from './trash-reason';
import { txSameValue } from '../services/tx-outcome';
import { preservePickupResetApplied } from './pickup-reset-proof';
import { barcodeRegistryKey } from './barcode-key';
import type { DeletedParcelRow, ParcelRow } from './parcel';
import type { PickupDayView, PickupMark } from './statistics';

export type PickupRow = DeletedParcelRow | null | undefined;
export type PickupRows = readonly PickupRow[] | null | undefined;
export type PickupRecord = PickupDayView | null | undefined;
export type PickupMarks = readonly (PickupMark | null | undefined)[] | null | undefined;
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

export function pickupDayMapsMalformed(day: PickupRecord) {
    return [day?.pickedUpBarcodes, day?.pickedUpPhones].some((map) => map != null && (typeof map !== 'object' || Array.isArray(map)));
}

export function pickupDayAgrees(day: PickupRecord) {
    const set = pickupSetFromRecord(day);
    return !pickupDayMapsMalformed(day) && !Object.values(set).some((phone) => typeof phone !== 'string' || !phone)
        && day?.packagesPickedUp === pickupSetSize(set) && txSameValue(day?.pickedUpPhones || {}, tallyPickupPhones(set));
}
