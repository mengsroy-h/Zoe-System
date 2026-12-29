import { rowOperationActive } from '../services/row-operation-lock';
import { dataState, firebaseState, ztoState } from '../core/state';
import { itemHasRestoreMarkers } from '../domain/barcode';
import { ORIGIN_COUNTRIES, ORIGIN_TEXT_MAX, itemStoredOrigin, originCountry, originText } from '../domain/origin-hold';
import { dbOp, dbOpStalled } from '../services/network';
import { noteKnownOrigins } from './origin-probe';
import type { ParcelRow } from '../domain/parcel';
import type { CaughtFailure } from '../services/backend-types';
import { barcodeRegistryKey } from '../domain/barcode-key';

type OriginEntry = { code?: unknown; from?: unknown } | null | undefined;
type OriginMap = Record<string, string>;
type Failure = NonNullable<CaughtFailure>;

export { ORIGIN_COUNTRIES, ORIGIN_TEXT_MAX, originText };

export function originLabel(raw: unknown) {
    const text = originText(raw);
    if (!text) return { icon: '', name: '', short: '', full: '' };
    const country = originCountry(text);
    if (!country) return { icon: '📍', name: text, short: '📍 ' + text, full: '📍 ' + text };
    const short = country.flag + ' ' + country.name;
    return { icon: country.flag, name: country.name, short: short, full: short + ' · ' + text };
}

export function itemOriginOf(item: Pick<ParcelRow, 'origins'> | null | undefined, code: unknown) {
    return itemStoredOrigin(item, code);
}

export function itemOriginSummary(item: ParcelRow | null | undefined) {
    const counts = new Map<string, number>();
    const barcodes = item && Array.isArray(item.barcodes) ? item.barcodes : [];
    for (let i = 0; i < barcodes.length; i++) {
        const b = barcodes[i];
        if (!b || b.isDeducted) continue;
        const text = itemOriginOf(item, b.code);
        if (text) counts.set(text, (counts.get(text) || 0) + 1);
    }
    if (!counts.size) return { icon: '', text: '', full: '', more: 0 };
    let best = '';
    let bestCount = 0;
    counts.forEach((n, text) => {
        if (n > bestCount) { best = text; bestCount = n; }
    });
    const label = originLabel(best);
    return { icon: label.icon, text: label.name, full: label.full, more: counts.size - 1 };
}

function historyItemOwning(code: unknown) {
    const key = barcodeRegistryKey(code);
    if (!key) return null;
    const list = dataState.scanHistory || [];
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.id || !Array.isArray(item.barcodes)) continue;
        if (item.barcodes.some((b) => b && barcodeRegistryKey(b.code) === key)) return item;
    }
    return null;
}

export function barcodeOriginWrites(entries: unknown) {
    const writes: Array<{ itemId: string; key: string; text: string }> = [];
    const seen = new Set();
    const list: OriginEntry[] = Array.isArray(entries) ? entries : [];
    for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const text = originText(entry && entry.from);
        const key = barcodeRegistryKey(entry && entry.code);
        if (!text || !key || seen.has(key)) continue;
        const item = historyItemOwning((entry as { code?: unknown }).code);
        if (rowOperationActive(item)) continue;
        if (!item || !/^[a-zA-Z0-9_-]+$/.test(item.id as string)) continue;
        if (itemOriginOf(item, (entry as { code?: unknown }).code) === text) continue;
        seen.add(key);
        writes.push({ itemId: item.id as string, key: key, text: text });
    }
    return writes;
}

export function applyBarcodeOrigins(current: ParcelRow | null | undefined, wanted: OriginMap | null | undefined) {
    if (!current || typeof current !== 'object' || !Array.isArray(current.barcodes) || !current.barcodes.length) return undefined;
    if (rowOperationActive(current)) return undefined;
    if (itemHasRestoreMarkers(current) || current.clearClaim) return undefined;
    const present = new Set(current.barcodes.filter(Boolean).map((b) => barcodeRegistryKey(b.code)));
    const origins: OriginMap = current.origins && typeof current.origins === 'object' && !Array.isArray(current.origins) ? { ...current.origins } : {};
    let changed = false;
    Object.keys(wanted || {}).forEach((key) => {
        if (!present.has(key) || origins[key] === (wanted as OriginMap)[key]) return;
        origins[key] = (wanted as OriginMap)[key];
        changed = true;
    });
    if (!changed) return undefined;
    current.origins = origins;
    return current;
}

export async function saveBarcodeOrigins(entries: unknown) {
    noteKnownOrigins(entries);
    const api = firebaseState.fb;
    const targetDb = firebaseState.db;
    if (!api || !targetDb || typeof api.runTransaction !== 'function' || typeof api.ref !== 'function') return 0;
    if (ztoState.ztoOriginRefusedDb && ztoState.ztoOriginRefusedDb === targetDb) return 0;
    const sessionAtStart = firebaseState.authGeneration;
    const writes = barcodeOriginWrites(entries);
    if (!writes.length) return 0;
    const current = () => firebaseState.db === targetDb && firebaseState.authGeneration === sessionAtStart;
    const byItem = new Map<string, OriginMap>();
    writes.forEach((w) => {
        if (!byItem.has(w.itemId)) byItem.set(w.itemId, {});
        (byItem.get(w.itemId) as OriginMap)[w.key] = w.text;
    });
    let written = 0;
    let refused = 0;
    let tried = 0;
    for (const [itemId, wanted] of byItem) {
        if (!current()) return written;
        tried++;
        let result = null;
        try {
            result = await dbOp(api.runTransaction(api.ref<ParcelRow>(targetDb, 'zoew_scan_history_cod_dod/' + itemId),
                (snapshotItem) => applyBarcodeOrigins(snapshotItem, wanted)), 'Origin write stalled');
        } catch (e) {
            if (!current()) return written;
            if (dbOpStalled(e)) return written;
            if (/permission/i.test(String((e && ((e as Failure).code || (e as Failure).message)) || e))) refused++;
            continue;
        }
        if (!current()) return written;
        if (result && result.committed) written += Object.keys(wanted).length;
    }
    if (!written && refused && refused === tried && current()) ztoState.ztoOriginRefusedDb = targetDb;
    return written;
}
