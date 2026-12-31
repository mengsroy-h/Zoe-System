import { dataState, firebaseState } from '../core/state';
import { liveShopScope } from '../core/shop-scope';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { CLEANUP_JOURNAL_KEY, CLEANUP_LEGACY_JOURNAL_KEY, PICKUP_JOURNAL_KEY } from '../core/storage-keys';
import { getServerClockBounds } from '../core/clock';
import { barcodeEntriesOf, generateUniqueId } from './barcode';
import { dbOp } from '../services/network';
import { tellMoneyOutcome } from '../core/app-calls';
import { cleanupJournalEntryKey, cleanupJournalStorageKeys, readCleanupJournal } from './cleanup-journal';
import { pickupBarcodeKey } from './pickup-marks';
import { pickupClosedReceiptKeys, pickupJournalItemId, pickupRestoreEntryValid, pickupTransitionShape } from './pickup-plan';
import type { ParcelBarcode, PickupTransition } from './parcel';
import type { PickupOwner } from './statistics';
import type { PickupRow, PickupRows } from './pickup-marks';
import type { PickupJournalEntry } from './pickup-plan';

export type PickupOwnerView = { [Field in 'db' | 'sdk' | 'uid' | 'date']?: PickupOwner[Field] | null | undefined } & Pick<PickupOwner, 'generation' | 'scope'>;
type PickupJournalPatch = Partial<Omit<PickupJournalEntry, 'allowedAddKeys'>> & { allowedAddKeys?: unknown };
export const PICKUP_JOURNAL_V2_PREFIX = 'zoew_pickup_journal_v2:';
export const PICKUP_JOURNAL_MAX = 200;
export const pickupIntentsLive = new Set<string>();
let pickupStorageFailure = '';
let pickupReadFailed = false;
export const pickupPageOwner = generateUniqueId();
const pickupLocks = new Map<string, () => void>();
export const pickupOwners = new Map<string, PickupOwnerView>();

function pickupJournalChanged() {
    dataState.pickupPendingVersion++;
}

export function readPickupJournal(): PickupJournalEntry[] {
    try {
        if (!appLocalStore) throw new Error('PICKUP_STORAGE_UNAVAILABLE');
        const entries: PickupJournalEntry[] = [];
        for (let i = 0; i < appLocalStore.length; i++) {
            const key = appLocalStore.key(i);
            if (!key?.startsWith(PICKUP_JOURNAL_V2_PREFIX)) continue;
            const entry = JSON.parse(appLocalStore.getItem(key) ?? 'null');
            if (!entry || ![2, 3].includes(entry.protocol) || typeof entry.id !== 'string' || key !== PICKUP_JOURNAL_V2_PREFIX + entry.id || typeof entry.date !== 'string' || !/^[0-9-]+$/.test(entry.date) || !Array.isArray(entry.keys)
                || entry.protocol === 3 && !pickupRestoreEntryValid(entry) || entry.protocol === 2 && (entry.kind !== undefined || entry.restorePlan !== undefined)) throw new Error('PICKUP_JOURNAL_INVALID');
            entries.push(entry);
        }
        pickupReadFailed = false;
        return entries;
    } catch (e) {
        pickupStorageFailure = liveShopScope();
        pickupReadFailed = true;
        return [];
    }
}

export function writePickupJournal(entries: readonly (PickupJournalPatch & { id: string })[] | null | undefined) {
    let saved = true;
    for (const entry of entries || []) {
        const key = PICKUP_JOURNAL_V2_PREFIX + entry.id;
        const raw = JSON.stringify(entry);
        if (!safeStoreSet(appLocalStore, key, raw) || safeStoreGet(appLocalStore, key) !== raw) saved = false;
    }
    if (!saved) pickupStorageFailure = liveShopScope();
    else pickupStorageFailure = '';
    pickupJournalChanged();
    return saved;
}

export function removePickupJournalEntry(id: string) {
    const key = PICKUP_JOURNAL_V2_PREFIX + id;
    const saved = safeStoreRemove(appLocalStore, key) && safeStoreGet(appLocalStore, key) === null;
    if (!saved) pickupStorageFailure = liveShopScope();
    pickupJournalChanged();
    return saved;
}

export function pickupPendingSummary() {
    const scope = liveShopScope();
    const uid = firebaseState.auth?.currentUser?.uid;
    if (!scope || !uid) return { total: 0, held: 0, reasons: [] };
    const allEntries = readPickupJournal();
    const entries = allEntries.filter((entry) => entry.scope === scope && entry.uid === uid);
    const reasons = new Set<string>(entries.map((entry) => entry.hold || 'recovery-pending'));
    if (allEntries.length >= PICKUP_JOURNAL_MAX) reasons.add('capacity');
    let legacy = 0;
    let cleanupHeld = 0;
    let cleanupPending = 0;
    try {
        const cleanups = readCleanupJournal();
        const valid = new Set(cleanups.map(cleanupJournalEntryKey));
        const prefix = CLEANUP_JOURNAL_KEY + encodeURIComponent(scope) + ':';
        if (cleanupJournalStorageKeys().some((key) => key.startsWith(prefix) && !valid.has(key))) reasons.add('storage-unavailable');
        cleanups.filter((entry) => entry.scope === scope && entry.actorUid === uid && (entry.pickupHold || entry.stage === 'collected' && Number.isSafeInteger(entry.pickupResetEpoch)))
            .forEach((entry) => { cleanupPending++; if (entry.pickupHold) cleanupHeld++; reasons.add(entry.pickupHold || 'recovery-pending'); });
        for (const key of [PICKUP_JOURNAL_KEY, CLEANUP_LEGACY_JOURNAL_KEY]) {
            const old = JSON.parse(safeStoreGet(appLocalStore, key) || '[]');
            if (!Array.isArray(old)) throw new Error('JOURNAL_LEGACY_INVALID');
            legacy += old.filter((entry) => entry && (!entry.scope || entry.scope === scope)).length;
        }
        if (legacy) reasons.add('legacy-proof');
    } catch (e) { reasons.add('storage-unavailable'); }
    if (pickupStorageFailure === scope) reasons.add('storage-unavailable');
    return { total: entries.length + legacy + cleanupPending, held: entries.filter((entry) => !!entry.hold).length + legacy + cleanupHeld, reasons: [...reasons] };
}

export function beginPickupIntent(scanDateStr: string | null | undefined, keys: readonly unknown[] | null | undefined, itemId?: string, ownership?: { id?: string; locked?: boolean; kind?: string | undefined }) {
    const list = (keys || []).filter((k): k is string => typeof k === 'string' && !!k);
    if (!scanDateStr || !/^[0-9-]+$/.test(scanDateStr) || !list.length) return null;
    const prior = readPickupJournal();
    const scope = liveShopScope();
    const uid = firebaseState.auth?.currentUser?.uid;
    if (!scope || !uid || pickupReadFailed || prior.length >= PICKUP_JOURNAL_MAX) {
        tellMoneyOutcome({ kind: 'pickup-unrecorded' });
        return null;
    }
    const id = ownership?.id || 'pk' + generateUniqueId().slice(3);
    if (safeStoreGet(appLocalStore, PICKUP_JOURNAL_V2_PREFIX + id) !== null) return null;
    const entry: PickupJournalEntry = { id, protocol: ownership?.kind === 'restore' ? 3 : 2, ...(ownership?.kind === 'restore' ? { kind: 'restore' } : {}), stage: 'prepared', owner: pickupPageOwner, locked: ownership?.locked === true, scope, uid, date: scanDateStr, keys: list, at: Date.now() };
    const item = itemId ?? '';
    if (pickupJournalItemId(item)) entry.item = item;
    const serverAt = entry.protocol === 2 ? pickupServerStampNow() : 0;
    if (pickupServerStampValid(serverAt)) entry.serverAt = serverAt;
    if (entry.protocol === 3 && !pickupRestoreEntryValid(entry)) return null;
    if (!writePickupJournal([entry])) {
        tellMoneyOutcome({ kind: 'storage-full' });
        return null;
    }
    pickupIntentsLive.add(id);
    pickupOwners.set(id, { db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration, scope, uid, date: scanDateStr });
    return id;
}

export function patchPickupJournalEntry(id: string | null | undefined, patch: PickupJournalPatch | null | undefined) {
    if (!id || !patch) return false;
    const entry = readPickupJournal().find((e) => e.id === id);
    return !!entry && writePickupJournal([{ ...entry, ...patch }]);
}

export function notePickupIntentDone(id: string) {
    patchPickupJournalEntry(id, { pickupDone: true });
}

export function notePickupIntentOwes(id: string | null | undefined) {
    patchPickupJournalEntry(id, { pickupDone: false });
}

export function admitPickupKeys(entry: Pick<PickupJournalEntry, 'id' | 'allowedAddKeys'>, keys: readonly string[], patch: PickupJournalPatch = {}) {
    const allowed = entry.allowedAddKeys || [], added = [...new Set(keys)].filter((key) => !allowed.includes(key));
    return patchPickupJournalEntry(entry.id, { ...patch, allowedAddKeys: [...allowed, ...added], ...(added.length ? { pickupDone: false } : {}) });
}

export function addPickupIntentKeys(id: string, keys: readonly unknown[] | null | undefined) {
    const entry = readPickupJournal().find((e) => e.id === id);
    if (!entry) return false;
    return patchPickupJournalEntry(id, { keys: [...new Set([...entry.keys, ...(keys || []).filter((key): key is string => typeof key === 'string' && !!key)])] });
}

export function releasePickupIntent(id: string | null | undefined) {
    if (!id) return;
    pickupIntentsLive.delete(id);
    pickupOwners.delete(id);
    pickupLocks.get(id)?.();
    pickupLocks.delete(id);
}

export function endPickupIntent(id: string | null | undefined, settled?: unknown): Promise<boolean> {
    if (!id) return Promise.resolve(true);
    return Promise.resolve(settled === undefined ? true : settled).then((saved) => {
        const done = saved === true && removePickupJournalEntry(id);
        releasePickupIntent(id);
        return done;
    }, () => { releasePickupIntent(id); return false; });
}

export async function acquirePickupIntent(id: string) {
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    if (!locks || typeof locks.request !== 'function') return false;
    let active = true;
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    try {
        await dbOp(new Promise<void>((resolve, reject) => {
            Promise.resolve(locks.request('zoew-pickup-live:' + id, () => {
                if (!active) return;
                pickupLocks.set(id, release);
                resolve();
                return held;
            })).catch(reject);
        }));
        return true;
    } catch (e) {
        active = false;
        release();
        throw e;
    }
}

export async function withPickupIntentOwnership(entry: PickupJournalEntry, run: () => Promise<void>): Promise<void> {
    if (entry.owner !== pickupPageOwner && entry.locked !== true) {
        patchPickupJournalEntry(entry.id, { hold: 'recovery-pending' });
        return;
    }
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    if (locks && typeof locks.request === 'function') {
        try { return await locks.request('zoew-pickup-live:' + entry.id, { ifAvailable: true }, (lock) => lock ? run() : undefined); }
        catch (e) { return; }
    }
    if (entry.owner === pickupPageOwner && entry.locked !== true) return run();
    patchPickupJournalEntry(entry.id, { hold: 'recovery-pending' });
}

export function stampPickupTransition(item: PickupRow, previousBarcodes: readonly (ParcelBarcode | null | undefined)[] | null | undefined, intent: string | null | undefined) {
    const entry = readPickupJournal().find((candidate) => candidate.id === intent);
    if (!entry || entry.stage !== 'started' || entry.scope !== liveShopScope() || entry.uid !== firebaseState.auth?.currentUser?.uid
        || !item || item.scanDate !== entry.date || !Array.isArray(previousBarcodes)) return false;
    const previous = new Map(previousBarcodes.filter((barcode) => !!barcode).map((barcode) => [barcode.code, barcode]));
    const changed = barcodeEntriesOf(item.barcodes).map(({ barcode }) => ({ barcode, previous: previous.get(barcode?.code) }))
        .filter((change): change is { barcode: ParcelBarcode; previous: ParcelBarcode } => !!change.barcode && !!change.previous && (change.barcode.isClosed === true) !== (change.previous.isClosed === true));
    changed.forEach(({ barcode }) => { delete barcode.pickupTransition; });
    if (!changed.length) return false;
    const keys = changed.map(({ barcode }) => pickupBarcodeKey(barcode.code));
    if (new Set(keys).size !== keys.length || !keys.every((key) => entry.keys.includes(key))) return false;
    const proven: { barcode: ParcelBarcode; proof: PickupTransition }[] = [];
    for (const { barcode, previous: before } of changed) {
        const proof = {
            intent: entry.id, actorUid: entry.uid, scope: entry.scope, scanDate: entry.date, itemId: entry.item,
            code: barcode.code, epoch: entry.pickupResetEpoch, birth: barcode.createdAt, restored: barcode.restoredAt ?? 0,
            closed: barcode.isClosed === true, closedAt: barcode.isClosed === true ? barcode.closedAt : 0, changes: changed.length
        };
        if (!pickupTransitionShape(proof) || before.createdAt !== proof.birth || (before.restoredAt ?? 0) !== proof.restored) return false;
        proven.push({ barcode, proof });
    }
    proven.forEach(({ barcode, proof }) => { barcode.pickupTransition = proof; });
    return true;
}

export function admitPickupKeysClosedAgain(id: string | null | undefined, keys: readonly string[], historyItems: PickupRows, trashItems: PickupRows) {
    const stored = () => readPickupJournal().find((candidate) => candidate.id === id);
    const entry = stored(), allowed = entry?.allowedAddKeys;
    if (!entry || !Array.isArray(allowed)) return entry;
    const proven = pickupClosedReceiptKeys(entry, historyItems, trashItems).filter((key) => keys.includes(key) && !allowed.includes(key));
    return proven.length && admitPickupKeys(entry, proven) ? stored() : entry;
}

export function pickupServerStampValid(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function pickupServerStampNow() {
    const bounds = getServerClockBounds();
    return bounds ? Math.ceil(bounds.upperMs) : 0;
}
