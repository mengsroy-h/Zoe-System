import { isRecord } from '../core/check';
import type { ParcelRow } from './parcel';

const isParcelRow = (value: unknown): value is ParcelRow => isRecord(value);

export function parcelRowOf(value: unknown): ParcelRow | null {
    return isParcelRow(value) ? value : null;
}
