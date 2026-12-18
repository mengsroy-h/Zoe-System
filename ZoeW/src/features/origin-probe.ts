import { firebaseState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { barcodeAbandonIsRipe } from '../domain/barcode';
import { canonicalBarcodeRegistryKey } from '../domain/barcode-key';
import { itemStoredOrigin, originHoldMs, originText } from '../domain/origin-hold';
import { fetchWithTimeout } from '../services/network';
import { saveBarcodeOrigins } from './barcode-origin';
import { lookupApiIsPalm, lookupApiIsZto, ztoBarcodeShapeIsValid } from './customer-table-prefetch';
import { addZtoIdentityHeader, buildLookupRequestHeaders } from './lookup-api';
import { getLookupApiConfig, lookupKeyedUrl, lookupSecretLocked } from './lookup-config';

export const ORIGIN_PROBE_LEAD_MS = 24 * 60 * 60 * 1000;
export const ORIGIN_PROBE_TIMEOUT_MS = 13000;
export const ORIGIN_PROBE_RETRY_MS = 10 * 60 * 1000;
export const ORIGIN_PROBE_TRIES_MAX = 3;
export const ORIGIN_KNOWN_MAX = 5000;

type ProbeTry = { n: number; at: number };

const originProbeState = {
    db: null as any,
    known: new Map<string, string>(),
    settled: new Set<string>(),
    tries: new Map<string, ProbeTry>(),
    queue: [] as { key: string; code: string }[],
    queued: new Set<string>(),
    running: false
};

export function resetOriginProbe() {
    originProbeState.db = firebaseState.db;
    originProbeState.known.clear();
    originProbeState.settled.clear();
    originProbeState.tries.clear();
    originProbeState.queue = [];
    originProbeState.queued.clear();
}

function originProbeScoped() {
    if (originProbeState.db !== firebaseState.db) resetOriginProbe();
    return originProbeState;
}

export function noteKnownOrigins(entries) {
    const state = originProbeScoped();
    const list = Array.isArray(entries) ? entries : [];
    for (let i = 0; i < list.length; i++) {
        const text = originText(list[i] && list[i].from);
        const key = canonicalBarcodeRegistryKey(list[i] && list[i].code);
        if (!text || !key) continue;
        state.known.delete(key);
        state.known.set(key, text);
    }
    while (state.known.size > ORIGIN_KNOWN_MAX) state.known.delete(state.known.keys().next().value);
}

export function barcodeOrigin(item, code) {
    const stored = itemStoredOrigin(item, code);
    if (stored) return stored;
    const key = canonicalBarcodeRegistryKey(code);
    return key ? originProbeScoped().known.get(key) || '' : '';
}

export function barcodeHoldMs(item, barcode) {
    return originHoldMs(barcodeOrigin(item, barcode && barcode.code));
}

export function originProbeAvailable() {
    const cfg = getLookupApiConfig();
    return !!(cfg && cfg.enabled && cfg.url && lookupApiIsZto(cfg));
}

export function originProbeHolds(item, parentCreatedAt, now, available) {
    const held = new Set<string>();
    if (!available || !item || item.isClosed || !Array.isArray(item.barcodes)) return held;
    const state = originProbeScoped();
    for (let i = 0; i < item.barcodes.length; i++) {
        const b = item.barcodes[i];
        if (!b || b.isClosed || barcodeOrigin(item, b.code)) continue;
        if (!barcodeAbandonIsRipe(b, parentCreatedAt, now + ORIGIN_PROBE_LEAD_MS)) continue;
        const key = canonicalBarcodeRegistryKey(b.code);
        if (!key || state.settled.has(key)) continue;
        const tried = state.tries.get(key);
        if (tried && tried.n >= ORIGIN_PROBE_TRIES_MAX) continue;
        if (barcodeAbandonIsRipe(b, parentCreatedAt, now)) held.add(b.code);
        if (!tried || elapsedSince(tried.at) >= ORIGIN_PROBE_RETRY_MS) enqueueProbe(key, String(b.code));
    }
    return held;
}

function enqueueProbe(key, code) {
    const state = originProbeScoped();
    if (state.queued.has(key)) return;
    state.queued.add(key);
    state.queue.push({ key, code });
    if (!state.running) pumpOriginProbes().catch(() => {});
}

async function probeOrigin(code) {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url || !lookupApiIsZto(cfg)) return { answered: false, from: '' };
    if (!ztoBarcodeShapeIsValid(code)) return { answered: true, from: '' };
    if (lookupSecretLocked(cfg) || (navigator.onLine as boolean) === false) return { answered: false, from: '' };
    try {
        const url = cfg.url.replace('{barcode}', encodeURIComponent(code));
        const target = await lookupKeyedUrl(cfg, lookupApiIsPalm(cfg) ? url + (url.indexOf('?') === -1 ? '?' : '&') + 'origin=1' : url);
        const headers = await buildLookupRequestHeaders(cfg);
        await addZtoIdentityHeader(cfg, headers);
        const out = await fetchWithTimeout(target, { headers }, ORIGIN_PROBE_TIMEOUT_MS, 'Origin probe timed out', (r) => r.json().catch(() => null));
        const data = out && out.body;
        if (!out || !out.res || !out.res.ok || !data || typeof data !== 'object' || data.error) return { answered: false, from: '' };
        return { answered: true, from: originText(data.from) };
    } catch (e) {
        return { answered: false, from: '' };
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
            const next = state.queue.shift();
            state.queued.delete(next.key);
            if (state.settled.has(next.key) || state.known.has(next.key)) continue;
            const outcome = await probeOrigin(next.code);
            if (!current()) return;
            if (!outcome.answered) {
                const prior = state.tries.get(next.key);
                state.tries.set(next.key, { n: (prior ? prior.n : 0) + 1, at: Date.now() });
                continue;
            }
            state.settled.add(next.key);
            if (!outcome.from) continue;
            noteKnownOrigins([{ code: next.code, from: outcome.from }]);
            try { await saveBarcodeOrigins([{ code: next.code, from: outcome.from }]); } catch (e) {}
        }
    } finally {
        state.running = false;
        if (state.queue.length && firebaseState.db) setTimeout(() => { pumpOriginProbes().catch(() => {}); }, 0);
    }
}
