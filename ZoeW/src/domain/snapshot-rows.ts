import { barcodeEntriesOf } from './barcode';
import type { DeletedParcelRow } from './parcel';

type SnapshotRecord = DeletedParcelRow & { id: string };

export function rawSnapshotToItemList(data: unknown, label?: string): SnapshotRecord[] {
    if (!data || typeof data !== 'object') return [];
    const isRecord = (v: unknown): v is SnapshotRecord => !!v && typeof v === 'object' && !Array.isArray(v);
    const records = Array.isArray(data)
        ? data.filter(isRecord)
        : Object.keys(data).filter((key) => isRecord((data as Record<string, unknown>)[key])).map((key) => { const v = (data as Record<string, SnapshotRecord>)[key]; if (!v.id) v.id = key; return v; });
    const total = Array.isArray(data) ? data.filter((item) => item !== null && item !== undefined).length : Object.keys(data).length;
    if (records.length !== total && window.ZoeErrors) {
        ZoeErrors.capture(new Error('Skipped non-object records in snapshot'), { zone: 'data', context: 'rawSnapshotToItemList ' + (label || ''), skipped: total - records.length });
    }
    const list = records.filter((item) => barcodeEntriesOf(item.barcodes).some((entry) => entry.barcode && typeof entry.barcode === 'object'));
    if (list.length !== records.length && window.ZoeErrors) {
        ZoeErrors.capture(new Error('Skipped records without barcodes in snapshot'), { zone: 'data', context: 'rawSnapshotToItemList ' + (label || ''), skipped: records.length - list.length });
    }
    return list;
}
