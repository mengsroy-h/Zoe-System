import { PALM_SIGN_OUTBOX_DB_NAME } from '../core/storage-keys';
import { quietFailure } from '../core/quiet';

type RecoveryMark = { archivedAt: number; previousPhase: SignJob['phase']; previousMessage: string; dismissed?: boolean };
export type SignRecoveryCheck = { at: number; signed?: boolean | undefined; photoVerified: boolean; reason?: string | undefined; continuation?: 'reserved' | 'blocked' | undefined; statusChecked?: boolean; statusUnavailable?: boolean; signedStatusVerified?: boolean };
export type SignJob = {
    signQueuedAt?: number | undefined; userRetryAt?: number; signedCleanupConfirmed?: boolean; signedVerifiedAt?: number | undefined; signedCleanupAt?: number | undefined;
    code: string; itemId: string; requestId: string; signMan: string; photo: string; dispatchProof: string;
    reservationProtocol?: string; originalFingerprint?: string; reservationOwner?: string | undefined; reservationToken?: string | undefined; everReserved?: boolean;
    restartIntent?: { requestId: string; originalFingerprint: string; pending: boolean } | undefined;
    restartHistory?: { requestId: string; originalFingerprint?: string | undefined; reservationOwner?: string | undefined; at: number }[];
    refreshRequestId?: string | undefined; refreshStage?: 'receipt-warning-refresh' | 'receipt-prewrite-refresh' | undefined;
    continuationAllowed?: boolean; continueRequested?: boolean; warningRefreshRetryAfter?: number;
    readOnlyProbe?: boolean; cancelRequested?: boolean; cancelConfirmationToken?: string;
    photoGraceStartedAt?: number; photoGraceLastObservedAt?: number; photoGraceChecks?: number;
    photoPollStep?: number; photoPollDelay?: number | undefined; manualReviewReason?: string | undefined; dispatchRefreshRetryAfter?: number;
    recovery?: RecoveryMark | undefined; recoveryHistory?: (RecoveryMark & { resumedAt: number })[]; recoveryCheck?: SignRecoveryCheck;
    originalSHA256?: string; photoVerified?: boolean; scanCompleted?: boolean; photoBindRetryAfter?: number; signature: string; parcelIdentity: string; confirmationToken?: string | undefined; warningToken?: string; autoConfirm?: boolean; verificationRequired?: boolean; message: string;
    phase: 'queued' | 'checking' | 'confirmed' | 'action'; attempts: number;
};
export type SignEnvelope = { id: string; owner: string; revision: number; leaseUntil: number; due: number; iv: Uint8Array<ArrayBuffer>; cipher: ArrayBuffer };
export type StoredSignJob = { row: SignEnvelope; job: SignJob };
export type SignReseal = { before: SignEnvelope; after: SignEnvelope };
export const signOutboxActivity: { idle: () => boolean; refresh: () => Promise<void> } = { idle: () => false, refresh: async () => {} };
export const PALM_RESERVATION_PROTOCOL = 'original-reservation-v1';
const STORE = 'jobs';
export const SIGN_OUTBOX_MAX = 40;
export const SIGN_OUTBOX_UNREADABLE_MAX = 40;
export const SIGN_OUTBOX_SIGNED_MAX = 400;
export const SIGN_OUTBOX_LEASE_MS = 90000;
const DEADLINE_MS = 5000;
const RESEAL_DEADLINE_MS = 60000;

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore, result: (value: T) => void) => void, deadline = DEADLINE_MS): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        let db: IDBDatabase;
        let tx: IDBTransaction;
        let done = false;
        let value: T;
        const finish = (error?: unknown) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (error) { try { tx?.abort(); } catch (e) { quietFailure('palm-sign-outbox-store', e); } }
            db?.close();
            if (error) reject(error); else resolve(value);
        };
        const timer = setTimeout(() => finish(new Error('outbox:timeout')), deadline);
        try {
            const req = indexedDB.open(PALM_SIGN_OUTBOX_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
                store.createIndex('owner', 'owner');
            };
            req.onerror = () => finish(req.error || new Error('outbox:open'));
            req.onblocked = () => finish(new Error('outbox:blocked'));
            req.onsuccess = () => {
                db = req.result;
                if (done) { db.close(); return; }
                try {
                    tx = db.transaction(STORE, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
                    tx.oncomplete = () => finish();
                    tx.onabort = () => finish(tx.error || new Error('outbox:aborted'));
                    tx.onerror = () => finish(tx.error || new Error('outbox:write'));
                    action(tx.objectStore(STORE), (next) => { value = next; });
                } catch (error) { finish(error); }
            };
        } catch (error) { finish(error); }
    });
}

export async function sealSignJob(owner: string, key: CryptoKey, job: SignJob): Promise<SignEnvelope> {
    const bytes = new TextEncoder();
    const hash = await crypto.subtle.digest('SHA-256', bytes.encode(owner + '\n' + job.code.toUpperCase()));
    const id = Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes.encode(owner + '\n' + id) }, key, bytes.encode(JSON.stringify(job)));
    return { id, owner, iv, cipher, revision: 1, leaseUntil: 0, due: 0 };
}

export async function openSignJob(row: SignEnvelope, key: CryptoKey): Promise<SignJob> {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData: new TextEncoder().encode(row.owner + '\n' + row.id) }, key, row.cipher);
    const job = JSON.parse(new TextDecoder().decode(plain));
    if (!job || !['queued', 'checking', 'confirmed', 'action'].includes(job.phase) || !job.code || !job.itemId || !job.requestId
        || !job.photo || typeof job.signature !== 'string' || typeof job.parcelIdentity !== 'string' || !Number.isFinite(job.attempts)
        || job.reservationProtocol !== PALM_RESERVATION_PROTOCOL || !/^[a-f0-9]{64}$/.test(job.originalFingerprint || '') || !/^[a-f0-9]{64}$/.test(job.originalSHA256 || '')
        || ['signQueuedAt', 'userRetryAt', 'signedVerifiedAt', 'signedCleanupAt'].some(field => job[field] !== undefined && (!Number.isFinite(job[field]) || job[field] <= 0))
        || job.signedCleanupConfirmed !== undefined && typeof job.signedCleanupConfirmed !== 'boolean'
        || job.restartIntent !== undefined && (!job.restartIntent || typeof job.restartIntent.requestId !== 'string' || !job.restartIntent.requestId
            || job.restartIntent.requestId === job.requestId || !/^[a-f0-9]{64}$/.test(job.restartIntent.originalFingerprint || '') || typeof job.restartIntent.pending !== 'boolean')
        || job.restartHistory !== undefined && (!Array.isArray(job.restartHistory) || job.restartHistory.length > 5
            || job.restartHistory.some((entry: { requestId?: unknown; at?: number } | null) => !entry || typeof entry.requestId !== 'string' || !entry.requestId || !Number.isFinite(entry.at) || entry.at <= 0))
        || job.autoConfirm !== undefined && typeof job.autoConfirm !== 'boolean'
        || job.verificationRequired !== undefined && typeof job.verificationRequired !== 'boolean'
        || job.recovery !== undefined && (!job.recovery || !Number.isFinite(job.recovery.archivedAt) || job.recovery.archivedAt <= 0
            || !['queued', 'checking', 'confirmed', 'action'].includes(job.recovery.previousPhase) || typeof job.recovery.previousMessage !== 'string'
            || job.recovery.dismissed !== undefined && typeof job.recovery.dismissed !== 'boolean')) throw new Error('outbox:shape');
    return job;
}

export function listSignJobs(owner: string): Promise<SignEnvelope[]> {
    return transact('readonly', (store, result) => {
        const request = store.index('owner').getAll(owner);
        request.onsuccess = () => result(request.result);
    });
}

function countSignJobs(owner: string): Promise<number> {
    return transact('readonly', (store, result) => {
        const request = store.index('owner').count(owner);
        request.onsuccess = () => result(request.result);
    });
}

async function classifySignJobs(owner: string, key: CryptoKey) {
    const held = new Set<string>();
    const signed = new Set<string>();
    for (const row of await listSignJobs(owner)) {
        try {
            if ((await openSignJob(row, key)).signedCleanupConfirmed === true) signed.add(row.id);
        } catch { held.add(row.id); }
    }
    return { held, signed };
}

export async function addSignJob(row: SignEnvelope, current: () => boolean, key?: CryptoKey): Promise<boolean> {
    let classified = !!(key && await countSignJobs(row.owner) >= SIGN_OUTBOX_MAX);
    let known = classified ? await classifySignJobs(row.owner, key as CryptoKey) : { held: new Set<string>(), signed: new Set<string>() };
    const attempt = (): Promise<boolean | 'retry'> => {
        let capacityBlocked = false;
        return transact<boolean>('readwrite', (store, result) => {
            const stored = store.index('owner').getAllKeys(row.owner);
            stored.onsuccess = () => {
                const ids = stored.result.map(String);
                const signed = ids.filter((id) => known.signed.has(id)).length;
                const active = ids.filter((id) => !known.held.has(id) && !known.signed.has(id)).length;
                if (!current()) { store.transaction.abort(); return; }
                if (active >= SIGN_OUTBOX_MAX || signed >= SIGN_OUTBOX_SIGNED_MAX || ids.length - signed >= SIGN_OUTBOX_MAX + SIGN_OUTBOX_UNREADABLE_MAX) {
                    capacityBlocked = true;
                    store.transaction.abort();
                    return;
                }
                const request = store.get(row.id);
                request.onsuccess = () => {
                    if (!current()) { store.transaction.abort(); return; }
                    if (request.result) { result(false); return; }
                    store.add(row);
                    result(true);
                };
            };
        }).catch((err) => {
            if (capacityBlocked && key && !classified && current()) return 'retry' as const;
            throw err;
        });
    };
    const first = await attempt();
    if (first === 'retry') {
        classified = true;
        known = await classifySignJobs(row.owner, key as CryptoKey);
        const second = await attempt();
        return second === true;
    }
    return first;
}

function sameEncryptedSnapshot(left: SignEnvelope, right: SignEnvelope) {
    if (!(left.iv instanceof Uint8Array) || !(right.iv instanceof Uint8Array)
        || !(left.cipher instanceof ArrayBuffer) || !(right.cipher instanceof ArrayBuffer)
        || left.iv.byteLength !== right.iv.byteLength || left.cipher.byteLength !== right.cipher.byteLength) return false;
    if (!left.iv.every((value, index) => value === right.iv[index])) return false;
    const leftBytes = new Uint8Array(left.cipher);
    const rightBytes = new Uint8Array(right.cipher);
    return leftBytes.every((value, index) => value === rightBytes[index]);
}

export function replaceSignJob(previous: SignEnvelope, next: SignEnvelope | null, current: () => boolean): Promise<boolean> {
    return transact('readwrite', (store, result) => {
        const request = store.get(previous.id);
        request.onsuccess = () => {
            const row = request.result as SignEnvelope | undefined;
            if (!current() || !row || row.owner !== previous.owner || row.revision !== previous.revision
                || !sameEncryptedSnapshot(row, previous)) { result(false); return; }
            if (next) store.put({ ...next, id: row.id, owner: row.owner, revision: row.revision + 1 });
            else store.delete(row.id);
            result(true);
        };
    });
}

function listAllSignJobs(): Promise<SignEnvelope[]> {
    return transact('readonly', (store, result) => {
        const request = store.getAll();
        request.onsuccess = () => result(request.result);
    }, RESEAL_DEADLINE_MS);
}

export async function prepareSignJobReseal(oldKey: CryptoKey, newKey: CryptoKey, now: number): Promise<SignReseal[] | 'busy'> {
    const pairs: SignReseal[] = [];
    const encoder = new TextEncoder();
    for (const row of await listAllSignJobs()) {
        const additionalData = encoder.encode(row.owner + '\n' + row.id);
        let plain: ArrayBuffer;
        try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData }, oldKey, row.cipher); }
        catch { continue; }
        if (Number.isFinite(row.leaseUntil) && row.leaseUntil > now && row.leaseUntil - now <= SIGN_OUTBOX_LEASE_MS) return 'busy';
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, newKey, plain);
        pairs.push({ before: row, after: { ...row, iv, cipher, revision: row.revision + 1 } });
    }
    return pairs;
}

export function commitSignJobReseal(pairs: SignReseal[], forward: boolean): Promise<boolean> {
    if (!pairs.length) return Promise.resolve(true);
    return transact<boolean>('readwrite', (store, result) => {
        let left = pairs.length;
        let refused = false;
        for (const pair of pairs) {
            const expected = forward ? pair.before : pair.after;
            const request = store.get(expected.id);
            request.onsuccess = () => {
                if (refused) return;
                const row = request.result as SignEnvelope | undefined;
                if (!row || row.owner !== expected.owner || row.revision !== expected.revision || !sameEncryptedSnapshot(row, expected)) {
                    refused = true;
                    result(false);
                    return;
                }
                if (--left) return;
                for (const next of pairs) store.put(forward ? next.after : { ...next.before, revision: next.after.revision + 1 });
                result(true);
            };
        }
    }, RESEAL_DEADLINE_MS);
}
