import { SB_WRITE_LOCK_PREFIX } from './supabase-limits';
import { disconnectError, firebaseLikeError } from './supabase-rtdb-nodes';
import type { LiveState } from './supabase-live';

export function createWriteLocks(live: Pick<LiveState, 'closed'>) {
    const liveWriteIds = new Set<string>();

    const writeLocks = new Map<string, () => void | Promise<void>>();

    const webLocks = () => (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function' ? navigator.locks : null);

    const holdWrite = (opId: string) => {
        liveWriteIds.add(opId);
        const locks = webLocks();
        if (!locks || writeLocks.has(opId)) return;
        let release: (() => void) | undefined;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let granted = false;
        return new Promise<void>((resolve, reject) => {
            writeLocks.set(opId, () => { (release as () => void)(); if (!granted) reject(disconnectError()); });
            try {
                locks.request(SB_WRITE_LOCK_PREFIX + opId, () => {
                    if (live.closed || !liveWriteIds.has(opId)) { reject(disconnectError()); return; }
                    granted = true;
                    resolve();
                    return held;
                }).catch(reject);
            } catch (error) { reject(error); }
        }).catch(() => {
            dropWrite(opId);
            throw Object.assign(firebaseLikeError('write_lock_unavailable', []), { txOutcome: 'not-applied', noRetry: true });
        });
    };

    const dropWrite = (opId: string) => {
        liveWriteIds.delete(opId);
        const release = writeLocks.get(opId);
        if (!release) return;
        writeLocks.delete(opId);
        return release();
    };

    const claimRow = async (opId: string) => {
        if (liveWriteIds.has(opId)) return false;
        const locks = webLocks();
        if (!locks) {
            liveWriteIds.add(opId);
            return true;
        }
        let release: (() => void) | undefined;
        const held = new Promise<void>((resolve) => { release = resolve; });
        let released: Promise<void>;
        const granted = await new Promise<boolean>((resolve, reject) => {
            try {
                released = locks.request(SB_WRITE_LOCK_PREFIX + opId, { ifAvailable: true }, (lock) => { resolve(!!lock); return lock ? held : undefined; })
                    .then(() => {}, (error) => { reject(error); });
            } catch (e) { reject(e); }
        });
        if (!granted) return false;
        if (liveWriteIds.has(opId)) { (release as unknown as () => void)(); return false; }
        liveWriteIds.add(opId);
        writeLocks.set(opId, () => { (release as () => void)(); return released; });
        return true;
    };

    const dropAllWrites = () => { Array.from(writeLocks.keys()).forEach(dropWrite); };

    return { holdWrite, dropWrite, claimRow, dropAllWrites };
}
