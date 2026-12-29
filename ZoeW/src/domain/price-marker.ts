import type { PriceOperationMarker } from './parcel';

export type RawPriceMarker = { [Field in keyof PriceOperationMarker]?: unknown } | null | undefined;

export const immutableKeys: Array<keyof PriceOperationMarker> = ['token', 'actorUid', 'code', 'slot', 'birth', 'rowBirth', 'scanDate', 'priorCod', 'priorDod', 'wantCod', 'wantDod'];

export const textBound = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

const birthValid = (value: unknown): value is number => Number.isSafeInteger(value) && value >= 0 && value <= 9007199254740990;

const priceValid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 90071992547409 && Math.round(value * 100) / 100 === value;

export function priceOperationMarkerValid(marker: RawPriceMarker): marker is PriceOperationMarker {
    if (!marker || typeof marker !== 'object' || Array.isArray(marker)) return false;
    if (!/^price_[a-f0-9]{32}$/.test(marker.token as string) || !textBound(marker.actorUid, 2048) || !textBound(marker.code, 2048)
        || typeof marker.slot !== 'string' || !/^(0|[1-9][0-9]{0,8})$/.test(marker.slot)
        || !birthValid(marker.birth) || !birthValid(marker.rowBirth) || !/^\d{4}-\d{2}-\d{2}$/.test(marker.scanDate as string)
        || !(['priorCod', 'priorDod', 'wantCod', 'wantDod'] as const).every((key) => priceValid(marker[key]))
        || !['admitted', 'history', 'cancelling', 'settled'].includes(marker.phase as string)
        || Object.keys(marker).some((key) => !([...immutableKeys, 'phase', 'outcome'] as string[]).includes(key))) return false;
    return marker.phase === 'settled' ? ['committed', 'compensated'].includes(marker.outcome as string) : marker.outcome === undefined;
}
