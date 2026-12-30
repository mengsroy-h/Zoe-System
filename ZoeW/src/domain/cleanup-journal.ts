import type { CleanupOperation, CleanupJournalRecord, CleanupJournalEntry, CleanupJournalOwner, CleanupCurrent } from './cleanup-types';
import { captureClockOperation, getServerNow } from '../core/clock';
import { ledgerEventToken } from './ledger';
import { appLocalStore, safeStoreGet, safeStoreSet, safeStoreRemove } from '../core/storage';
import { CLEANUP_JOURNAL_KEY } from '../core/storage-keys';
import { trashGenerationOf } from './trash-generation';
import { firebaseState, dataState } from '../core/state';
import { liveShopScope } from '../core/shop-scope';
import type { DeletedParcelRow } from './parcel';
import { settleLockWithin, LOCK_STALL_RELEASE_MS } from '../services/network';
import { resumeCleanups } from '../core/app-calls';
import { cleanupPartialTrashId } from './cleanup-row';
import { quietFailure, quietly } from '../core/quiet';

export const cleanupInFlight = new Set<string>();

export const cleanupOperationOwners = new Map<string, CleanupOperation>();

export function beginCleanupOperation(id: string | null | undefined, claim?: string): CleanupOperation | null {
    if (typeof id !== 'string' || !id) return null;
    const owner = { clock: captureClockOperation(), journal: new Map(), scope: cleanupJournalScope(), journalId: ledgerEventToken(id, getServerNow() + '|' + Math.random(), 'j'), claim, deletedAt: 0, trashGeneration: null, trashTargetId: null };
    cleanupOperationOwners.set(id, owner);
    cleanupInFlight.add(id);
    return owner;
}

export function releaseCleanupOperation(id: string | null | undefined, owner: CleanupOperation | null | undefined, keepJournal = false) {
    if (!owner || !(owner.journal instanceof Map)) return;
    if (id && cleanupOperationOwners.get(id) === owner) {
        cleanupOperationOwners.delete(id);
        cleanupInFlight.delete(id);
    }
    if (!keepJournal) owner.journal.forEach((journalOwner, trashId) => releaseCleanupJournalLive(trashId, journalOwner, owner));
}

export const CLEANUP_JOURNAL_MAX = 200;

export const CLEANUP_STAGE_MOVED = 'moved';

export const CLEANUP_STAGE_LEDGER = 'ledger';

export const CLEANUP_STAGE_FLIP = 'flip';

export const CLEANUP_STAGE_SLOT = 'slot';

export const CLEANUP_STAGE_COLLECTED = 'collected';

export const CLEANUP_LEDGER_KEYED = 'keyed';

export const CLEANUP_LEDGER_RETRY_MAX = 10;

export function cleanupJournalStorageKeys() {
    const keys: string[] = [];
    if (!appLocalStore) throw new Error('cleanup_storage_unavailable');
    for (let index = 0; index < appLocalStore.length; index++) {
        const key = appLocalStore.key(index);
        if (key && key.startsWith(CLEANUP_JOURNAL_KEY)) keys.push(key);
    }
    return keys;
}

export function cleanupJournalEntryKey(entry: CleanupJournalRecord) {
    const scope = typeof entry.scope === 'string' ? entry.scope : cleanupJournalScope();
    const identity = entry.journalId
        ? [entry.actorUid || '', entry.id, 'operation', entry.journalId].join('|')
        : [entry.actorUid || '', entry.id, entry.reason, entry.trashItem.id, entry.trashItem.deletedAt || 0,
            cleanupPartialTrashId(entry.id, entry.reason, entry.trashItem), ...((trashGenerationOf(entry.trashItem) ?? 0) > 0 ? ['generation', trashGenerationOf(entry.trashItem)] : [])].join('|');
    return CLEANUP_JOURNAL_KEY + encodeURIComponent(scope) + ':' + ledgerEventToken(entry.id, identity, 'j');
}

export function readCleanupJournal(): CleanupJournalEntry[] {
    const entries: CleanupJournalEntry[] = [];
    try {
        for (const key of cleanupJournalStorageKeys()) {
            try {
                const entry = JSON.parse(safeStoreGet(appLocalStore, key) || 'null');
                if (entry && typeof entry === 'object' && typeof entry.id === 'string' && typeof entry.scope === 'string' && !!entry.scope
                    && typeof entry.actorUid === 'string' && !!entry.actorUid && entry.trashItem && typeof entry.trashItem.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(entry.trashItem.id)
                    && cleanupJournalEntryKey(entry) === key) entries.push(entry);
            } catch (error) { quietFailure('cleanup-journal', error); }
        }
    } catch (error) { quietFailure('cleanup-journal', error); }
    return entries;
}

export function writeCleanupJournal(entries: readonly CleanupJournalRecord[] | null | undefined) {
    let saved = true;
    const list = Array.isArray(entries) ? entries : [];
    for (const entry of list) {
        const record = { ...entry, scope: typeof entry.scope === 'string' ? entry.scope : cleanupJournalScope(),
            actorUid: typeof entry.actorUid === 'string' ? entry.actorUid : firebaseState.auth?.currentUser?.uid || '' };
        if (!record.scope || !record.actorUid) { saved = false; continue; }
        const key = cleanupJournalEntryKey(record);
        const raw = JSON.stringify(record);
        if (!safeStoreSet(appLocalStore, key, raw) || safeStoreGet(appLocalStore, key) !== raw) saved = false;
    }
    if (list.length) dataState.pickupPendingVersion++;
    return saved;
}

export function cleanupJournalScope() {
    return liveShopScope();
}

export function cleanupJournalScopeMismatch(entry: { scope?: string } | null | undefined) {
    if (!entry || typeof entry.scope !== 'string' || !entry.scope) return false;
    const scope = cleanupJournalScope();
    return !!scope && scope !== entry.scope;
}

export function noteCleanupJournalEntry(entry: CleanupJournalRecord | null | undefined) {
    if (!entry || typeof entry.id !== 'string' || !entry.trashItem || typeof entry.trashItem.id !== 'string') return;
    if (!writeCleanupJournal([Object.assign({}, entry, { scope: typeof entry.scope === 'string' ? entry.scope : cleanupJournalScope() })])) throw Object.assign(new Error('write_journal_unavailable'), { noRetry: true });
    return true;
}

export function cleanupJournalClaimMatches(entry: CleanupJournalEntry, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    if (entry.actorUid !== firebaseState.auth?.currentUser?.uid) return false;
    if (entry.scope !== (expectedScope === undefined ? cleanupJournalScope() : expectedScope)) return false;
    if (!expectedTrash) return true;
    const stored = entry.trashItem;
    return trashGenerationOf(stored) !== null && trashGenerationOf(stored) === trashGenerationOf(expectedTrash)
        && stored.deletedAt === expectedTrash.deletedAt
        && cleanupPartialTrashId(entry.id, entry.reason, stored) === cleanupPartialTrashId(entry.id, entry.reason, expectedTrash);
}

export function markCleanupJournalStage(trashId: string | undefined, stage: string, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const list = readCleanupJournal();
    const changed = list.filter(e => e.trashItem.id === trashId && cleanupJournalClaimMatches(e, expectedTrash, expectedScope) && e.stage !== stage);
    changed.forEach(entry => { entry.stage = stage; });
    if (changed.length) writeCleanupJournal(changed);
}

export function patchCleanupJournalEntry(trashId: string | undefined, fields: Partial<CleanupJournalRecord>, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const changed = readCleanupJournal().filter(entry => entry.trashItem.id === trashId && cleanupJournalClaimMatches(entry, expectedTrash, expectedScope));
    changed.forEach(entry => Object.assign(entry, fields));
    if (!changed.length) return false;
    const saved = writeCleanupJournal(changed);
    return saved;
}

export function noteCleanupLedgerTry(trashId: string | undefined, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const entry = readCleanupJournal().find((e) => e.trashItem.id === trashId && cleanupJournalClaimMatches(e, expectedTrash, expectedScope));
    const tries = Math.min(CLEANUP_LEDGER_RETRY_MAX, (entry && typeof entry.tries === 'number' && isFinite(entry.tries) ? entry.tries : 0) + 1);
    patchCleanupJournalEntry(trashId, { tries }, expectedTrash, expectedScope);
    return tries;
}

export function clearCleanupJournalEntry(trashId: string | undefined, expectedTrash?: DeletedParcelRow | null, expectedScope?: string) {
    const matched = readCleanupJournal().filter(entry => entry.trashItem.id === trashId && cleanupJournalClaimMatches(entry, expectedTrash, expectedScope));
    for (const entry of matched) safeStoreRemove(appLocalStore, cleanupJournalEntryKey(entry));
    if (matched.length) dataState.pickupPendingVersion++;
}

export function cleanupClaimJournaled(token: string) {
    return readCleanupJournal().some((entry) => entry.claim === token && entry.stage === CLEANUP_STAGE_SLOT);
}

export function cleanupStoredOutcome(entry: CleanupJournalRecord | null | undefined) {
    return entry && (entry.outcome === 'restored' || entry.outcome === 'unverified') ? entry.outcome : '';
}

export const cleanupJournalLive = new Map<string, CleanupJournalOwner>();

export const cleanupResumeBarrier = { settled: Promise.resolve() };

export const CLEANUP_LIVE_LOCK_PREFIX = 'zoew-cleanup-live-';

export const CLEANUP_OWNERSHIP_WAIT_MS = 3000;

export function cleanupLockManager() {
    try {
        const locks = typeof navigator !== 'undefined' && navigator ? navigator.locks : null;
        return locks && typeof locks.request === 'function' ? locks : null;
    } catch (e) {
        return null;
    }
}

export function markCleanupJournalLive(trashId: string | null | undefined, operation?: CleanupOperation | null) {
    if (typeof trashId !== 'string' || !trashId) return;
    const existing = cleanupJournalLive.get(trashId);
    if (existing) {
        if (existing.db === firebaseState.db && existing.generation === firebaseState.authGeneration) {
            if (operation) {
                existing.operations.add(operation);
                operation.journal.set(trashId, existing);
            }
            return;
        }
        releaseCleanupJournalLive(trashId, existing);
    }
    let release: (() => void) | null = null;
    let settled = Promise.resolve();
    const locks = cleanupLockManager();
    if (locks) {
        try {
            const held = new Promise<void>((resolve) => { release = resolve; });
            const granted = locks.request(CLEANUP_LIVE_LOCK_PREFIX + trashId, () => held);
            settled = Promise.resolve(granted).then(() => {}, quietly('cleanup-journal'));
        } catch (e) { quietFailure('cleanup-journal', e); }
    }
    const liveOwner: CleanupJournalOwner = { release, settled, db: firebaseState.db, generation: firebaseState.authGeneration, operations: new Set(operation ? [operation] : []) };
    cleanupJournalLive.set(trashId, liveOwner);
    if (operation) operation.journal.set(trashId, liveOwner);
}

export function releaseCleanupJournalLive(trashId: string, expectedOwner?: CleanupJournalOwner | null, operation?: object | null) {
    const owner = cleanupJournalLive.get(trashId);
    if (!owner || expectedOwner && owner !== expectedOwner) return;
    if (operation) {
        owner.operations.delete(operation);
        if (owner.operations.size) return;
    }
    cleanupJournalLive.delete(trashId);
    if (typeof owner.release === 'function') owner.release();
    if (firebaseState.db !== owner.db || firebaseState.authGeneration !== owner.generation) return;
    const entry = readCleanupJournal().find((candidate) => candidate.trashItem.id === trashId && candidate.scope === cleanupJournalScope() && candidate.actorUid === firebaseState.auth?.currentUser?.uid);
    if (!entry || cleanupJournalScopeMismatch(entry)) return;
    void Promise.resolve(owner.settled).then(async () => {
        await cleanupResumeBarrier.settled;
        if (firebaseState.db !== owner.db || firebaseState.authGeneration !== owner.generation || cleanupJournalScopeMismatch(entry)) return;
        await resumeCleanups();
    }).catch((error) => {
        if (window.ZoeErrors) window.ZoeErrors.capture(error, { zone: 'money', context: 'cleanup owner recovery handoff', itemId: entry.id });
    });
}

export function holdCleanupJournalLive(trashIds: readonly (string | null | undefined)[] | null | undefined, pending: unknown, isCurrent: CleanupCurrent, operation?: CleanupOperation | null) {
    const owners: [string, CleanupJournalOwner][] = [];
    new Set(trashIds || []).forEach((trashId) => {
        const owner = trashId ? cleanupJournalLive.get(trashId) : undefined;
        if (!trashId || !owner) return;
        owner.hold = isCurrent;
        owners.push([trashId, owner]);
    });
    const release = () => owners.forEach(([trashId, owner]) => releaseCleanupJournalLive(trashId, owner, operation));
    if (!isCurrent()) {
        release();
        return;
    }
    void settleLockWithin(pending as Promise<unknown> | undefined, LOCK_STALL_RELEASE_MS, 'cleanup live hold').then(release, release);
}

export function withCleanupEntryOwnership(trashId: string, run: () => unknown): Promise<boolean> {
    const live = cleanupJournalLive.get(trashId);
    if (live) {
        if (typeof live.hold !== 'function' || live.hold()) return Promise.resolve(false);
        releaseCleanupJournalLive(trashId, live);
        return settleLockWithin(live.settled, CLEANUP_OWNERSHIP_WAIT_MS, 'cleanup stale hold').then(() => withCleanupEntryOwnership(trashId, run));
    }
    const locks = cleanupLockManager();
    if (!locks) return Promise.resolve().then(run).then(() => true);
    return new Promise<boolean>((resolve, reject) => {
        let phase = 'waiting';
        const start = () => {
            phase = 'running';
            return Promise.resolve().then(run).then(() => resolve(true), reject);
        };
        const timer = setTimeout(() => {
            if (phase !== 'waiting') return;
            phase = 'abandoned';
            resolve(false);
        }, CLEANUP_OWNERSHIP_WAIT_MS);
        const fallback = () => {
            if (phase !== 'waiting') return;
            clearTimeout(timer);
            start();
        };
        try {
            const request = locks.request(CLEANUP_LIVE_LOCK_PREFIX + trashId, { ifAvailable: true }, (lock) => {
                if (phase !== 'waiting') return undefined;
                clearTimeout(timer);
                if (!lock) {
                    phase = 'busy';
                    resolve(false);
                    return undefined;
                }
                return start();
            });
            if (request && typeof request.catch === 'function') request.catch(fallback);
        } catch (e) {
            fallback();
        }
    });
}
