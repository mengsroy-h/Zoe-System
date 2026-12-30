import { rowOperationActive } from '../services/row-operation-lock';
import { dataState, firebaseState } from '../core/state';
import { captureClockOperation, getServerClockBounds, getServerNow } from '../core/clock';
import { appLocalStore, safeStoreGet, safeStoreRemove, safeStoreSet } from '../core/storage';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { barcodeEntriesOf, ensureBarcodeArrayForItem, itemHasRestoreMarkers, normalizeBarcodesOf, stripTrashClaim } from './barcode';
import { dbOp, dbOpStalled } from '../services/network';
import { DB_LISTENER_KEY_HISTORY } from '../core/text';
import type { BackendDatabase, BackendSdk } from '../services/backend-types';
import type { ParcelBarcode, ParcelRow } from './parcel';
import { dbListenerViewIsStale } from '../services/listener-health';
import { quietFailure, quietly } from '../core/quiet';

type ClaimView = Pick<ParcelBarcode, 'trashClaim' | 'trashClaimAt'> | null | undefined;
type TrashClaimOwner = ReturnType<typeof trashClaimOwner>;
type TrashClaimRecord = { itemId: string; token: string; scope?: string; page?: string; locked?: boolean; journaled?: boolean };
type TrashClaimLookup = (token: string) => boolean;
type RowUpdater = ((item: ParcelRow | null) => ParcelRow | null | undefined) & { txOutcomeWitness?: (server: ParcelRow | null) => 'applied' | 'not-applied' | 'unknown' };
type ClaimedCode = string | undefined;
type TrashClaimOutcome = { state: 'claimed' | 'busy' | 'idle' | 'none' | 'failed' | 'stale'; codes: ClaimedCode[]; blocked?: boolean; reason?: string; source?: ParcelRow | null; error?: unknown };

export function trashClaimPolicy() {
    return { staleMs: 24 * 60 * 60 * 1000, refreshMs: 60 * 60 * 1000, futureMs: 10 * 60 * 1000, storeKey: 'zoew_trash_claims_v2', storeMax: 200 };
}

export function newTrashClaimToken() {
    return 'tc_' + Math.max(0, Math.floor(getServerNow())).toString(36) + '_' + Math.random().toString(36).slice(2, 12).padEnd(10, '0');
}

export function trashClaimAge(barcode: ClaimView, now: number, futureNow = now) {
    const at = barcode && typeof barcode.trashClaimAt === 'number' && isFinite(barcode.trashClaimAt) ? barcode.trashClaimAt : 0;
    if (!at || at - futureNow > trashClaimPolicy().futureMs) return Infinity;
    return Math.max(0, now - at);
}

function trashClaimMayBeLive(barcode: ClaimView) {
    const bounds = getServerClockBounds();
    return !bounds || trashClaimAge(barcode, bounds.lowerMs, bounds.upperMs) <= trashClaimPolicy().staleMs;
}

export function trashClaimHeldByOther(barcode: ClaimView, token: string | null | undefined, _now?: number) {
    return !!barcode && typeof barcode.trashClaim === 'string' && barcode.trashClaim !== token
        && trashClaimMayBeLive(barcode) && !ownLeftoverTrashClaim(barcode.trashClaim);
}

export function ownLeftoverTrashClaim(claim: string) {
    return !liveTrashClaims.has(claim) && trashClaimRecords().some((r) => r.token === claim && r.page === trashClaimPage && r.scope === liveShopScope() && r.journaled !== true);
}

export function trashClaimOwned(barcode: ClaimView, token: string | null | undefined, _now?: number) {
    const bounds = getServerClockBounds();
    return !!bounds && !!barcode && !!token && barcode.trashClaim === token && trashClaimAge(barcode, bounds.upperMs) <= trashClaimPolicy().refreshMs;
}

export function trashClaimOnlyOurs(token: string) {
    const bounds = getServerClockBounds(), birth = parseInt(token.split('_')[1] || '', 36);
    return !!bounds && birth > 0 && bounds.upperMs - birth < trashClaimPolicy().staleMs - trashClaimPolicy().refreshMs;
}

export function trashMoveWitness(token: string, moved: () => readonly (ParcelBarcode | null | undefined)[]) {
    return (server: ParcelRow | null) => {
        const life = (barcode: ParcelBarcode | null | undefined) => (barcode?.code ? barcode.code + '|' + (barcode.createdAt ?? 0) : '');
        const taken = new Set(moved().map(life).filter(Boolean));
        if (barcodeEntriesOf(server && server.barcodes).some(({ barcode }) => barcode?.trashClaim === token || taken.has(life(barcode)))) return 'not-applied' as const;
        return trashClaimOnlyOurs(token) ? 'applied' as const : 'unknown' as const;
    };
}

export function itemHasLiveTrashClaim(item: Pick<ParcelRow, 'barcodes'> | null | undefined, now: number, token?: string) {
    return barcodeEntriesOf(item && item.barcodes).some(({ barcode }) => trashClaimHeldByOther(barcode, token, now));
}

function trashClaimRecords(): TrashClaimRecord[] {
    try {
        const parsed = JSON.parse(safeStoreGet(appLocalStore, trashClaimPolicy().storeKey) || '[]');
        return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r.itemId === 'string' && typeof r.token === 'string') : [];
    } catch (e) {
        return [];
    }
}

function writeTrashClaimRecords(records: TrashClaimRecord[]) {
    try {
        if (!records.length) return safeStoreRemove(appLocalStore, trashClaimPolicy().storeKey);
        return safeStoreSet(appLocalStore, trashClaimPolicy().storeKey, JSON.stringify(records.slice(-trashClaimPolicy().storeMax)));
    } catch (e) {
        return false;
    }
}

export function noteTrashClaim(itemId: string, token: string, locked = false) {
    const records = trashClaimRecords().filter((r) => r.token !== token);
    records.push({ itemId, token, scope: liveShopScope(), page: trashClaimPage, locked });
    return writeTrashClaimRecords(records);
}

export function forgetTrashClaim(token: string) {
    const records = trashClaimRecords();
    const kept = records.filter((r) => r.token !== token);
    if (kept.length !== records.length) writeTrashClaimRecords(kept);
}

function handTrashClaimToJournal(token: string) {
    const records = trashClaimRecords();
    records.forEach((r) => { if (r.token === token) r.journaled = true; });
    writeTrashClaimRecords(records);
}

export function pendingTrashClaims(scope: string) {
    return trashClaimRecords().filter((r) => r.scope === scope);
}

export const liveTrashClaims = new Set<string>();
export const trashClaimPage = Math.random().toString(36).slice(2);

export function trashClaimOwner() {
    return { db: firebaseState.db, api: firebaseState.fb, generation: firebaseState.authGeneration, uid: firebaseState.auth?.currentUser?.uid, scope: liveShopScope() };
}

function trashClaimOwnerIsCurrent(owner: TrashClaimOwner | null | undefined): owner is TrashClaimOwner & { db: BackendDatabase; api: BackendSdk } {
    return !!owner && !!owner.db && !!owner.api && firebaseState.db === owner.db && firebaseState.fb === owner.api && firebaseState.authGeneration === owner.generation
        && firebaseState.auth?.currentUser?.uid === owner.uid && liveShopScope() === owner.scope;
}

export function claimTrashBarcodes(itemId: string | null | undefined, token: string, pick: (item: ParcelRow, now: number) => Iterable<ClaimedCode> | null | undefined, allowEmptySource = false): Promise<TrashClaimOutcome> {
    const emptyBarcodes = (value: unknown) => value == null || typeof value === 'object' && Object.keys(value).length === 0;
    const owner = trashClaimOwner();
    if (!owner.api || !owner.db || !itemId || !/^[a-zA-Z0-9_-]+$/.test(itemId)) return Promise.resolve({ state: 'failed', codes: [] });
    const clock = captureClockOperation();
    const current = () => trashClaimOwnerIsCurrent(owner);
    if (!clock.current()) return Promise.resolve({ state: 'stale', codes: [] });
    let stamped: ClaimedCode[] = [];
    let blocked = false;
    let reason = '';
    let present = false;
    const updater: RowUpdater = (item) => {
        stamped = [];
        blocked = false;
        reason = '';
        present = !!item && typeof item === 'object';
        if (!current() || !clock.current()) return;
        if (allowEmptySource && item === null) return null;
        if (!item || typeof item !== 'object') return;
        const emptySource = allowEmptySource && !Array.isArray(item) && emptyBarcodes(item.barcodes);
        if (emptySource && item.clearClaim !== undefined) { blocked = true; reason = 'clear'; return; }
        if (rowOperationActive(item)) { blocked = true; reason = 'operation'; return; }
        if (item.clearClaim || itemHasRestoreMarkers(item)) {
            blocked = true;
            reason = item.clearClaim ? 'clear' : 'restore';
            return;
        }
        normalizeBarcodesOf(item);
        ensureBarcodeArrayForItem(item);
        const now = getServerNow();
        const wanted = new Set(pick(item, now) || []);
        if (!clock.current()) return;
        barcodeEntriesOf(item.barcodes).forEach(({ barcode }) => {
            if (!barcode || !wanted.has(barcode.code)) return;
            if (trashClaimHeldByOther(barcode, token, now)) { blocked = true; reason = 'claim'; return; }
            if (trashClaimOwned(barcode, token, now)) { stamped.push(barcode.code); return; }
            barcode.trashClaim = token;
            barcode.trashClaimAt = now;
            stamped.push(barcode.code);
        });
        return stamped.length || emptySource && !wanted.size ? item : undefined;
    };
    updater.txOutcomeWitness = (server) => {
        const owned = new Set(barcodeEntriesOf(server && server.barcodes).filter(({ barcode }) => barcode && barcode.trashClaim === token).map(({ barcode }) => barcode.code));
        if (stamped.length && stamped.every((code) => owned.has(code))) return 'applied';
        return stamped.some((code) => owned.has(code)) ? 'unknown' : 'not-applied';
    };
    const tx = owner.api.runTransaction(owner.api.ref(owner.db, `zoew_scan_history_cod_dod/${itemId}`), updater);
    return dbOp(tx).then((result) => {
        if (!current()) return { state: 'stale', codes: [] };
        const committed = result && result.committed && result.snapshot ? result.snapshot.val() : null;
        const now = getServerNow();
        const codes = barcodeEntriesOf(committed && committed.barcodes).filter(({ barcode }) => trashClaimOwned(barcode, token, now)).map(({ barcode }) => barcode.code);
        if (codes.length) return { state: 'claimed', codes, blocked, reason, source: committed };
        if (blocked) return { state: 'busy', codes: [], reason };
        if (allowEmptySource && committed && typeof committed === 'object' && !Array.isArray(committed) && emptyBarcodes(committed.barcodes)) return { state: 'idle', codes: [], reason, source: committed };
        return { state: present ? 'idle' : 'none', codes: [], reason };
    }, (error) => {
        if (dbOpStalled(error)) Promise.resolve(tx).then((late) => { if (late && late.committed) void releaseTrashClaims(itemId, token, owner); }, quietly('trash-claim'));
        return current() ? { state: 'failed', codes: [], error } : { state: 'stale', codes: [] };
    });
}

export function releaseTrashClaims(itemId: string | null | undefined, token: string, owner = trashClaimOwner(), staleOnly = false): Promise<boolean> {
    return dropTrashClaim(itemId, token, owner, staleOnly).then((dropped) => dropped !== 'kept');
}

export function dropTrashClaim(itemId: string | null | undefined, token: string, owner = trashClaimOwner(), staleOnly = false): Promise<'stripped' | 'absent' | 'unsure' | 'kept'> {
    if (!trashClaimOwnerIsCurrent(owner) || !itemId || !/^[a-zA-Z0-9_-]+$/.test(itemId)) return Promise.resolve('kept');
    const clock = staleOnly ? captureClockOperation() : null;
    if (clock && !clock.current()) return Promise.resolve('kept');
    let held = false;
    let blocked = false;
    let changed = false;
    const updater: RowUpdater = (item) => {
        held = false;
        changed = false;
        blocked = rowOperationActive(item) || !!clock && !clock.current();
        if (blocked) return;
        if (!trashClaimOwnerIsCurrent(owner)) return;
        if (item === null && dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY)) return null;
        if (!item || typeof item !== 'object') return;
        if (staleOnly && barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode?.trashClaim === token && trashClaimMayBeLive(barcode))) {
            held = true;
            return;
        }
        barcodeEntriesOf(item.barcodes).forEach(({ barcode }) => {
            if (barcode && barcode.trashClaim === token) { stripTrashClaim(barcode); changed = true; }
        });
        if (changed) return item;
        return item.clearClaim || itemHasRestoreMarkers(item) ? undefined : item;
    };
    updater.txOutcomeWitness = (server) => (barcodeEntriesOf(server && server.barcodes).some(({ barcode }) => barcode && barcode.trashClaim === token) ? 'not-applied' : 'applied');
    return dbOp(owner.api.runTransaction(owner.api.ref(owner.db, `zoew_scan_history_cod_dod/${itemId}`), updater))
        .then((result) => {
            const committed = !!result && result.committed === true;
            if (!trashClaimOwnerIsCurrent(owner) || held || blocked) return 'kept';
            if (!committed && dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY)) return 'kept';
            forgetTrashClaim(token);
            if (!changed) return 'absent';
            return committed && (result.txOutcome !== 'applied' || result.txProven === true) ? 'stripped' : 'unsure';
        }, () => 'kept');
}

export function beginTrashClaim(itemId: string, journaled?: TrashClaimLookup) {
    const token = newTrashClaimToken();
    const owner = trashClaimOwner();
    let settled = false;
    let started = false;
    let releaseLock = () => {};
    return {
        token,
        async start() {
            liveTrashClaims.add(token);
            try {
                const locks = typeof navigator !== 'undefined' && navigator.locks;
                let locked = false;
                if (locks && typeof locks.request === 'function') {
                    const held = new Promise<void>((resolve) => { releaseLock = resolve; });
                    await dbOp(new Promise<void>((resolve, reject) => {
                        Promise.resolve(locks.request('zoew-trash-claim:' + token, () => {
                            locked = true;
                            resolve();
                            return held;
                        })).catch(reject);
                    }));
                }
                if (!trashClaimOwnerIsCurrent(owner)) throw new Error('TRASH_CLAIM_SESSION_SWITCHED');
                if (!noteTrashClaim(itemId, token, locked)) throw new Error('write_journal_unavailable');
                started = true;
            } catch (error) {
                liveTrashClaims.delete(token);
                releaseLock();
                throw error;
            }
        },
        settle(consumed: unknown) {
            if (settled) return Promise.resolve();
            settled = true;
            liveTrashClaims.delete(token);
            if (!started) { releaseLock(); return Promise.resolve(); }
            if (consumed) {
                forgetTrashClaim(token);
                releaseLock();
                return Promise.resolve();
            }
            if (journaled?.(token)) {
                handTrashClaimToJournal(token);
                releaseLock();
                return Promise.resolve();
            }
            return releaseTrashClaims(itemId, token, owner).then(() => {}).finally(releaseLock);
        }
    };
}

export async function releaseLeftoverTrashClaims(scope: string, isCurrent: () => boolean, journaled?: TrashClaimLookup) {
    for (const record of pendingTrashClaims(scope)) {
        if (!isCurrent()) return;
        if (liveTrashClaims.has(record.token) || journaled?.(record.token)) continue;
        const owner = trashClaimOwner();
        if (record.page === trashClaimPage) {
            await releaseTrashClaims(record.itemId, record.token, owner);
            continue;
        }
        try {
            const locks = typeof navigator !== 'undefined' && navigator.locks;
            if (record.locked === true && locks && typeof locks.request === 'function') {
                await dbOp(locks.request('zoew-trash-claim:' + record.token, { ifAvailable: true }, async (lock) => {
                    if (lock && isCurrent()) await releaseTrashClaims(record.itemId, record.token, owner);
                }));
            } else {
                await releaseTrashClaims(record.itemId, record.token, owner, true);
            }
        } catch (e) { quietFailure('trash-claim', e); }
    }
}

const expiredClaimSweeps = new Set<string>();

export async function releaseExpiredTrashClaims() {
    if (!firebaseState.isDatabaseConnected || shopScopePending() || dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY) || !getServerClockBounds()) return;
    const owner = trashClaimOwner();
    for (const item of [...(dataState.scanHistory || [])]) {
        if (!item || rowOperationActive(item)) continue;
        const expired = new Set<string>(barcodeEntriesOf(item.barcodes)
            .filter(({ barcode }) => barcode && typeof barcode.trashClaim === 'string' && !liveTrashClaims.has(barcode.trashClaim) && !trashClaimMayBeLive(barcode))
            .map(({ barcode }) => barcode.trashClaim as string));
        for (const token of expired) {
            const sweep = item.id + '|' + token;
            if (expiredClaimSweeps.has(sweep)) continue;
            expiredClaimSweeps.add(sweep);
            try { await releaseTrashClaims(item.id, token, owner, true); } finally { expiredClaimSweeps.delete(sweep); }
        }
    }
}
