import { firebaseState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { barcodeAbandonBasis } from '../domain/barcode';
import { canonicalBarcodeRegistryKey } from '../domain/barcode-key';
import { itemStoredOrigin, originHoldMs, originText } from '../domain/origin-hold';
import { ABANDON_AGE_MS } from '../domain/time-limits';
import { fetchWithTimeout } from '../services/network';
import { saveBarcodeOrigins } from './barcode-origin';
import { ztoBarcodeShapeIsValid } from './customer-table-prefetch';
import { addZtoIdentityHeader, buildLookupRequestHeaders } from './lookup-api';
import { lookupKeyedUrl, lookupSecretLocked } from './lookup-config';
import { ztoShopSweepHolds } from '../services/zto-shop-sweep';
import { noteZtoPalmSessionRejected } from './zto-palm-login';
import { lookupApiIsPalm, lookupApiIsZto, getLookupApiConfig } from '../services/lookup-mode';
import type { BackendDatabase } from '../services/backend-types';
import type { ParcelRow } from '../domain/parcel';
import { quietFailure, quietly } from '../core/quiet';

type OriginView = Pick<ParcelRow, 'origins'> | null | undefined;
type OldestFirst = { readonly size: number; keys(): Iterable<string>; delete(key: string): unknown };

export const ORIGIN_PROBE_LEAD_MS = 3 * 24 * 60 * 60 * 1000;
export const ORIGIN_PROBE_TIMEOUT_MS = 13000;
export const ORIGIN_PROBE_RETRY_MS = 10 * 60 * 1000;
export const ORIGIN_PROBE_TRIES_MAX = 3;
export const ORIGIN_KNOWN_MAX = 5000;
export const ORIGIN_SETTLE_MS = 15 * 60 * 1000;
export const ORIGIN_ARRIVAL_GRACE_MS = 2 * 60 * 1000;
export const ORIGIN_RESAVE_MS = 60 * 1000;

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

const originProbeState: OriginProbeState = {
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

function trimOldest(collection: OldestFirst) {
    for (const oldest of collection.keys()) {
        if (collection.size <= ORIGIN_KNOWN_MAX) return;
        collection.delete(oldest);
    }
}

function originProbeScoped() {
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

export function originProbeAvailable() {
    const cfg = getLookupApiConfig();
    return !!(cfg && cfg.enabled && cfg.url && lookupApiIsZto(cfg) && !lookupSecretLocked(cfg));
}

export function originProbeHolds(item: ParcelRow | null | undefined, parentCreatedAt: number, now: number, available: boolean) {
    const held = new Set<string | undefined>();
    if (!item || item.isClosed || !Array.isArray(item.barcodes)) return held;
    const state = originProbeScoped();
    for (let i = 0; i < item.barcodes.length; i++) {
        const b = item.barcodes[i];
        if (!b || b.isClosed) continue;
        const ripeAt = barcodeAbandonBasis(b, parentCreatedAt) + ABANDON_AGE_MS;
        const early = ripeAt >= now + ORIGIN_PROBE_LEAD_MS;
        if (early && !earlyResaveSweep(state, now) || itemStoredOrigin(item, b.code)) continue;
        const key = canonicalBarcodeRegistryKey(b.code);
        if (!key) continue;
        const learned = state.known.get(key);
        if (learned) {
            if (!early || elapsedSince(learned.at) >= ORIGIN_RESAVE_MS) resaveOrigin(state, key, String(b.code), learned.from);
            continue;
        }
        if (early || state.settled.has(key)) continue;
        const ripe = now > ripeAt;
        if (!available) {
            if (originSettling(state, key, ripe, ripeAt)) held.add(b.code);
            continue;
        }
        const tried = state.tries.get(key);
        if (tried && tried.n >= (ripe ? ORIGIN_PROBE_TRIES_MAX : ORIGIN_PROBE_TRIES_MAX - 1)) continue;
        if (ripe) held.add(b.code);
        if (!tried || elapsedSince(tried.at) >= ORIGIN_PROBE_RETRY_MS) enqueueProbe(key, String(b.code));
    }
    return held;
}

function earlyResaveSweep(state: typeof originProbeState, now: number) {
    if (state.earlySweep !== now) {
        state.earlySweep = now;
        state.earlyDue = state.known.size > 0 && elapsedSince(state.earlyAt) >= ORIGIN_RESAVE_MS;
        if (state.earlyDue) state.earlyAt = Date.now();
    }
    return state.earlyDue;
}

function originSettling(state: typeof originProbeState, key: string, ripe: boolean, ripeAt: number) {
    const stamp = Date.now();
    let seen = state.seen.get(key);
    if (!seen) {
        const since = elapsedSince(state.baseline);
        seen = { at: stamp, late: ripe && Number.isFinite(since) && since > ORIGIN_ARRIVAL_GRACE_MS, ripeSince: 0 };
        state.seen.set(key, seen);
        trimOldest(state.seen);
    }
    if (!ripe) return false;
    if (!seen.ripeSince) seen.ripeSince = stamp;
    if (seen.late) return originSettleRunning(seen.at);
    return ztoShopSweepHolds(ripeAt) && originSettleRunning(seen.ripeSince);
}

function originSettleRunning(mark: number) {
    const elapsed = elapsedSince(mark);
    return !Number.isFinite(elapsed) || elapsed < ORIGIN_SETTLE_MS;
}

function resaveOrigin(state: typeof originProbeState, key: string, code: string, from: string) {
    const last = state.resaved.get(key);
    if (last !== undefined && elapsedSince(last) < ORIGIN_RESAVE_MS) return;
    state.resaved.delete(key);
    state.resaved.set(key, Date.now());
    trimOldest(state.resaved);
    state.resave.push({ code, from });
    if (state.resave.length === 1) Promise.resolve().then(flushOriginResave);
}

function flushOriginResave() {
    const state = originProbeScoped();
    const entries = state.resave;
    state.resave = [];
    if (entries.length) saveBarcodeOrigins(entries).catch(() => 0);
}

function enqueueProbe(key: string, code: string) {
    const state = originProbeScoped();
    if (state.queued.has(key)) return;
    state.queued.add(key);
    state.queue.push({ key, code });
    if (!state.running) pumpOriginProbes().catch(quietly('origin-probe'));
}

async function probeOrigin(code: string) {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url || !lookupApiIsZto(cfg)) return { answered: false, sent: false, from: '' };
    if (!ztoBarcodeShapeIsValid(code)) return { answered: true, sent: false, from: '' };
    if (lookupSecretLocked(cfg) || navigator.onLine === false) return { answered: false, sent: false, from: '' };
    try {
        const url = cfg.url.replace('{barcode}', encodeURIComponent(code));
        const target = await lookupKeyedUrl(cfg, lookupApiIsPalm(cfg) ? url + (url.indexOf('?') === -1 ? '?' : '&') + 'origin=1' : url);
        const headers = await buildLookupRequestHeaders(cfg);
        await addZtoIdentityHeader(cfg, headers);
        const out = await fetchWithTimeout(target, { headers }, ORIGIN_PROBE_TIMEOUT_MS, 'Origin probe timed out', (r) => r.json().catch(() => null));
        const data = out && out.body;
        if (out && out.res && out.res.status === 401 && lookupApiIsPalm(cfg)) noteZtoPalmSessionRejected(cfg);
        if (!out || !out.res || !out.res.ok || !data || typeof data !== 'object' || data.error) return { answered: false, sent: true, from: '' };
        if (data.success === false && data.code !== 'ZTO_NOT_FOUND') return { answered: false, sent: true, from: '' };
        const from = originText(data.from);
        if (!from && data.found === true && lookupApiIsPalm(cfg)) return { answered: false, sent: true, from: '' };
        return { answered: true, sent: true, from };
    } catch (e) {
        return { answered: false, sent: true, from: '' };
    }
}

export async function pumpOriginProbes() {
    const state = originProbeScoped();
    if (state.running) return;
    state.running = true;
    const probeDb = firebaseState.db;
    const generation = firebaseState.authGeneration;
    const current = () => probeDb === firebaseState.db && generation === firebaseState.authGeneration;
    try {
        while (state.queue.length && current()) {
            const next = state.queue.shift() as { key: string; code: string };
            try {
                if (state.settled.has(next.key) || state.known.has(next.key)) continue;
                const outcome = await probeOrigin(next.code);
                if (!current()) return;
                if (!outcome.answered) {
                    if (outcome.sent) {
                        const prior = state.tries.get(next.key);
                        state.tries.set(next.key, { n: (prior ? prior.n : 0) + 1, at: Date.now() });
                        trimOldest(state.tries);
                    }
                    for (let i = 0; i < state.queue.length; i++) state.queued.delete(state.queue[i].key);
                    state.queue = [];
                    continue;
                }
                state.settled.add(next.key);
                trimOldest(state.settled);
                if (!outcome.from) continue;
                noteKnownOrigins([{ code: next.code, from: outcome.from }]);
                try { await saveBarcodeOrigins([{ code: next.code, from: outcome.from }]); } catch (e) { quietFailure('origin-probe', e); }
            } finally {
                state.queued.delete(next.key);
            }
        }
    } finally {
        state.running = false;
        if (state.queue.length && firebaseState.db) setTimeout(() => { pumpOriginProbes().catch(quietly('origin-probe')); }, 0);
    }
}
