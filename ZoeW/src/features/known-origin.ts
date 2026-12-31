import { firebaseState } from '../core/state';
import { canonicalBarcodeRegistryKey } from '../domain/barcode-key';
import { itemStoredOrigin, originCountry, originHoldMs, originText } from '../domain/origin-hold';
import type { ParcelRow } from '../domain/parcel';
import type { BackendDatabase } from '../services/backend-types';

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

type OriginView = Pick<ParcelRow, 'origins'> | null | undefined;
type OldestFirst = { readonly size: number; keys(): Iterable<string>; delete(key: string): unknown };
export const ORIGIN_KNOWN_MAX = 5000;
type ProbeTry = { n: number; at: number };
type OriginKnown = { from: string; at: number };
type OriginSeen = { at: number; late: boolean; ripeSince: number };

interface OriginProbeState {
    db: BackendDatabase | null;
    known: Map<string, OriginKnown>;
    earlySweep: number;
    earlyAt: number;
    earlyDue: boolean;
    settled: Set<string>;
    tries: Map<string, ProbeTry>;
    seen: Map<string, OriginSeen>;
    resaved: Map<string, number>;
    resave: { code: string; from: string }[];
    baseline: number;
    queue: { key: string; code: string }[];
    queued: Set<string>;
    running: boolean;
}

export const originProbeState: OriginProbeState = {
    db: null,
    known: new Map(),
    earlySweep: 0,
    earlyAt: 0,
    earlyDue: false,
    settled: new Set(),
    tries: new Map(),
    seen: new Map(),
    resaved: new Map(),
    resave: [],
    baseline: 0,
    queue: [],
    queued: new Set(),
    running: false
};

export function resetOriginProbe() {
    originProbeState.db = firebaseState.db;
    originProbeState.known.clear();
    originProbeState.earlySweep = 0;
    originProbeState.earlyAt = 0;
    originProbeState.earlyDue = false;
    originProbeState.settled.clear();
    originProbeState.tries.clear();
    originProbeState.seen.clear();
    originProbeState.resaved.clear();
    originProbeState.resave = [];
    originProbeState.baseline = Date.now();
    originProbeState.queue = [];
    originProbeState.queued.clear();
}

export function trimOldest(collection: OldestFirst) {
    for (const oldest of collection.keys()) {
        if (collection.size <= ORIGIN_KNOWN_MAX) return;
        collection.delete(oldest);
    }
}

export function originProbeScoped() {
    if (originProbeState.db !== firebaseState.db) resetOriginProbe();
    return originProbeState;
}

export function noteKnownOrigins(entries: unknown) {
    const state = originProbeScoped();
    const list = Array.isArray(entries) ? entries : [];
    for (let i = 0; i < list.length; i++) {
        const text = originText(list[i] && list[i].from);
        const key = canonicalBarcodeRegistryKey(list[i] && list[i].code);
        if (!text || !key) continue;
        state.known.delete(key);
        state.known.set(key, { from: text, at: Date.now() });
    }
    trimOldest(state.known);
}

export function barcodeOrigin(item: OriginView, code: unknown) {
    const stored = itemStoredOrigin(item, code);
    if (stored) return stored;
    const key = canonicalBarcodeRegistryKey(code);
    const known = key ? originProbeScoped().known.get(key) : undefined;
    return known ? known.from : '';
}

export function barcodeHoldMs(item: OriginView, barcode: { code?: unknown } | null | undefined) {
    return originHoldMs(barcodeOrigin(item, barcode && barcode.code));
}
