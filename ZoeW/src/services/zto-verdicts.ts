import { captureClockOperation, getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { liveShopScope } from '../core/shop-scope';
import { firebaseState, lookupState, ztoState } from '../core/state';
import { appLocalStore, safeStoreSet } from '../core/storage';
import { ZTO_STATUS_STORE_KEY } from '../core/storage-keys';
import { appZoneParts, ztoScanStampMillis } from '../core/timezone';
import { barcodeSignIdentity } from '../domain/barcode';
import { pickupBarcodeKey } from '../domain/pickup-marks';
import { createScanImportProofCache } from './scan-import-proof';
import type { ZtoVerdict } from '../core/zto-types';
import type { ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { ScanImportBinding, ScanImportCandidate, ScanImportProof } from './scan-import-proof';

export const ZTO_STATUS_TTL_MS = 3 * 24 * 60 * 60 * 1000;
export const ZTO_STATUS_MAX = 2000;
export const ztoPickupVerdictSeenAt = new Map<string, number>();
export const ztoPickupStatus = new Map<string, ZtoVerdict>();

export function ztoVerdictCandidate(item: ParcelRow | null | undefined, barcode: ParcelBarcode | null | undefined): ScanImportCandidate | undefined {
    if (!barcode?.scanIntent || !barcode?.code) return undefined;
    return { scope: liveShopScope(), intent: barcode.scanIntent, code: barcode.code,
        birth: barcode.createdAt as number, identity: barcodeSignIdentity(item, barcode) };
}

function ztoImportLegacyValid(entry: ZtoVerdict | null | undefined) {
    return !!entry && typeof entry === 'object' && !Array.isArray(entry) && [true, false, null].includes(entry.closed)
        && Number.isFinite(entry.at) && entry.at > 0 && (entry.closed !== true || Number.isFinite(entry.signedAt)
            && entry.signedAt > 0 && typeof entry.signedAtExact === 'boolean');
}

function readDurableZtoImportLegacy(code: unknown): { ok: boolean; value: ZtoVerdict | null } {
    try {
        if (!appLocalStore) return { ok: false, value: null };
        const raw = appLocalStore.getItem(ZTO_STATUS_STORE_KEY);
        if (raw === null) return { ok: true, value: null };
        const map = JSON.parse(raw);
        if (!map || typeof map !== 'object' || Array.isArray(map)) return { ok: false, value: null };
        const entry = map[pickupBarcodeKey(code)];
        if (entry === undefined) return { ok: true, value: null };
        if (!ztoImportLegacyValid(entry)) return { ok: false, value: null };
        return { ok: true, value: entry };
    } catch (e) { return { ok: false, value: null }; }
}

export function getZtoPickupVerdict(code: unknown, candidate?: ScanImportCandidate) {
    loadZtoPickupStatusOnce();
    const legacy = ztoPickupStatus.get(pickupBarcodeKey(code));
    if (resolveZtoPickupSignTime(legacy)) saveZtoPickupStatus();
    const stored = candidate && pickupBarcodeKey(candidate.code) === pickupBarcodeKey(code) ? createScanImportProofCache(appLocalStore).inspect(candidate, Date.now()) : null;
    if (stored?.status === 'invalid') return undefined;
    const bound = stored?.status === 'bound' ? stored.entry : null;
    if (!bound) return legacy;
    const durable = readDurableZtoImportLegacy(code);
    if (!durable.ok || legacy && !ztoImportLegacyValid(legacy)) return undefined;
    const latest = !legacy || durable.value && durable.value.at >= legacy.at ? durable.value : legacy;
    return latest && latest.at >= bound.at ? latest : bound;
}

export function persistZtoImportVerdict(binding: ScanImportBinding, proof: ScanImportProof) {
    loadZtoPickupStatusOnce();
    const current = () => {
        const legacy = ztoPickupStatus.get(pickupBarcodeKey(binding.code));
        const durable = readDurableZtoImportLegacy(binding.code);
        return durable.ok && [legacy, durable.value].every(value => !value || ztoImportLegacyValid(value)
            && (value.at < proof.observedAt || value.closed === true));
    };
    if (!current()) return 'hold';
    const result = createScanImportProofCache(appLocalStore).publish(binding, proof, Date.now());
    return current() ? result : 'hold';
}

export function captureZtoSession() {
    const generation = ztoState.ztoSessionGeneration;
    const capturedAuthGeneration = firebaseState.authGeneration;
    const lookupGeneration = lookupState.customerDataTableSessionGeneration;
    const capturedDatabase = firebaseState.db;
    return {
        ownsLock: () => generation === ztoState.ztoSessionGeneration,
        current: () => generation === ztoState.ztoSessionGeneration
            && capturedAuthGeneration === firebaseState.authGeneration
            && lookupGeneration === lookupState.customerDataTableSessionGeneration
            && capturedDatabase === firebaseState.db
    };
}

export function loadZtoPickupStatusOnce() {
    if (ztoState.ztoStatusLoaded) return;
    ztoState.ztoStatusLoaded = true;
    let parsed = null;
    try {
        const raw = appLocalStore ? appLocalStore.getItem(ZTO_STATUS_STORE_KEY) : null;
        parsed = raw ? JSON.parse(raw) : null;
    } catch (e) {
        parsed = null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    let upgraded = false;
    Object.keys(parsed).forEach((key) => {
        const entry = parsed[key];
        if (!entry || typeof entry !== 'object') return;
        if (entry.closed !== true && entry.closed !== false && entry.closed !== null) return;
        const at = parseFloat(entry.at);
        if (!isFinite(at) || elapsedSince(at) > ZTO_STATUS_TTL_MS) return;
        const restored: ZtoVerdict = { closed: entry.closed, at: at };
        if (entry.closed === true) {
            const stored = typeof entry.signedAt === 'number' && isFinite(entry.signedAt) && entry.signedAt > 0 ? entry.signedAt : 0;
            restored.signedAt = stored;
            const pending = entry.signedAtPending ?? (!stored ? entry.signedAt : undefined);
            if (ztoSignedTimeMillis(pending, Infinity)) restored.signedAtPending = pending;
            restored.signedAtExact = !!restored.signedAt && entry.signedAtExact === true;
            if (resolveZtoPickupSignTime(restored)) upgraded = true;
        }
        ztoPickupStatus.set(key, restored);
    });
    if (upgraded) saveZtoPickupStatus();
}

export function saveZtoPickupStatus() {
    const out: Record<string, ZtoVerdict> = {};
    ztoPickupStatus.forEach((entry, key) => {
        out[key] = { closed: entry.closed, at: entry.at };
        if (entry.closed === true && ztoSignedTimeMillis(entry.signedAtPending, Infinity)) out[key].signedAtPending = entry.signedAtPending;
        if (entry.closed === true && typeof entry.signedAt === 'number' && isFinite(entry.signedAt) && entry.signedAt > 0) {
            out[key].signedAt = entry.signedAt;
            out[key].signedAtExact = entry.signedAtExact === true;
        }
    });
    safeStoreSet(appLocalStore, ZTO_STATUS_STORE_KEY, JSON.stringify(out));
}

export function storedZtoVerdict(key: string) {
    return ztoPickupStatus.get(key);
}

export function hasOpenZtoVerdict() {
    let open = false;
    ztoPickupStatus.forEach((entry) => { if (entry && entry.closed === false) open = true; });
    return open;
}

export function forgetZtoVerdicts() {
    ztoPickupStatus.clear();
}

export function evictOneZtoPickupVerdict(protectedKey?: string) {
    let victim: string | null = null;
    ztoPickupStatus.forEach((entry, key) => {
        if (victim !== null || key === protectedKey) return;
        if (!entry || entry.closed !== false) victim = key;
    });
    if (victim === null) {
        ztoPickupStatus.forEach((_entry, key) => {
            if (victim !== null || key === protectedKey) return;
            victim = key;
        });
    }
    if (victim === null) return false;
    ztoPickupStatus.delete(victim);
    return true;
}

export function ztoSignedTimeMillis(value: unknown, now = getServerNow()) {
    let stamp = typeof value === 'number' ? value : 0;
    if (typeof value === 'string') {
        const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
        if (!parts) return 0;
        stamp = ztoScanStampMillis(value);
        if (!stamp) return 0;
        const shown = appZoneParts(stamp);
        if ([shown.year, shown.month, shown.day, shown.hour, shown.minute, shown.second].join('-')
            !== [parts[1], parts[2], parts[3], parts[4], parts[5], parts[6] || '00'].join('-')) return 0;
    }
    return Number.isFinite(stamp) && stamp > 0 && stamp <= now ? stamp : 0;
}

function resolveZtoPickupSignTime(entry: ZtoVerdict | null | undefined) {
    if (!entry || entry.closed !== true || !entry.signedAtPending && Number.isFinite(entry.signedAt) && entry.signedAt > 0) return false;
    const clock = captureClockOperation();
    const now = getServerNow();
    if (!clock.current()) return false;
    const exact = ztoSignedTimeMillis(entry.signedAtPending, now);
    const retained = typeof entry.signedAt === 'number' && isFinite(entry.signedAt) && entry.signedAt > 0 ? entry.signedAt : 0;
    entry.signedAt = exact || retained || now;
    entry.signedAtExact = !!exact || !!retained && entry.signedAtExact === true;
    delete entry.signedAtPending;
    return true;
}

export function setZtoPickupVerdict(code: unknown, closed: boolean | null | undefined, signedAt?: string | number, deferSave?: boolean) {
    const key = pickupBarcodeKey(code);
    if (!key) return;
    if (closed !== true && closed !== false && closed !== null) return;
    loadZtoPickupStatusOnce();
    const prior = ztoPickupStatus.get(key);
    resolveZtoPickupSignTime(prior);
    const verdict: ZtoVerdict = { closed: closed, at: Date.now() };
    if (closed === true) {
        const clock = captureClockOperation();
        const now = getServerNow();
        const trusted = clock.current();
        const exact = trusted ? ztoSignedTimeMillis(signedAt, now) : 0;
        const retained = prior && prior.closed === true && typeof prior.signedAt === 'number' && isFinite(prior.signedAt) && prior.signedAt > 0 ? prior.signedAt : 0;
        verdict.signedAt = exact || retained || (trusted ? now : 0);
        verdict.signedAtExact = !!exact || !!retained && (prior as ZtoVerdict).signedAtExact === true;
        if (!trusted) {
            const pending = ztoSignedTimeMillis(signedAt, Infinity) ? signedAt : prior?.signedAtPending;
            if (ztoSignedTimeMillis(pending, Infinity)) verdict.signedAtPending = pending;
        }
    }
    ztoPickupStatus.delete(key);
    ztoPickupStatus.set(key, verdict);
    ztoPickupVerdictSeenAt.set(key, Date.now());
    while (ztoPickupStatus.size > ZTO_STATUS_MAX) {
        if (!evictOneZtoPickupVerdict(key)) break;
    }
    if (!deferSave) saveZtoPickupStatus();
}
