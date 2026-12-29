import { firebaseLikeError } from './supabase-rtdb-nodes';
import type { LiveState } from './supabase-live';
import type { SupabaseHooks, SupabaseRules } from './supabase-types';
import type { RecoveryState } from './supabase-write-recovery';

export function createSessionWait(live: LiveState, hooks: SupabaseHooks, writeJournal: SupabaseRules['writeJournal'] | null, recovery: RecoveryState) {
    const waiters = new Set<() => void>();

    const writeSessionWitness = () => {
        if (typeof hooks.writeSessionWitness !== 'function') return () => true;
        try {
            const witness = hooks.writeSessionWitness();
            return () => { try { return typeof witness === 'function' && witness() === true; } catch (error) { return false; } };
        } catch (error) { return () => false; }
    };

    const writeSessionCurrent = () => writeSessionWitness()();

    const waitForWriteRecovery = async () => {
        if (!writeJournal) return;
        if (!live.ready || !recovery.recoveredFor(live.authScope + '\n' + live.tenantTopic)) {
            await new Promise<void>((resolve) => {
                const wait = () => { if (live.closed || live.ready && recovery.recoveredFor(live.authScope + '\n' + live.tenantTopic)) resolve(); else waiters.add(wait); };
                wait();
            });
        }
        if (recovery.blocked()) throw Object.assign(firebaseLikeError('write_recovery_pending', []), { txOutcome: 'not-applied', noRetry: true });
    };

    const wakeWaiters = () => {
        const list = Array.from(waiters);
        waiters.clear();
        list.forEach((fn) => fn());
    };

    const waitForLink = () => new Promise<void>((resolve) => {
        if (live.closed || (live.online && (navigator.onLine as boolean) !== false)) { resolve(); return; }
        waiters.add(resolve);
    });

    const waitForWriteSession = () => new Promise<void>((resolve) => {
        const wait = () => { if (live.closed || writeSessionCurrent()) resolve(); else waiters.add(wait); };
        wait();
    });

    const waitForSessionView = () => new Promise<void>((resolve) => {
        const wait = () => { if (live.closed || live.ready) resolve(); else waiters.add(wait); };
        wait();
    });

    return { writeSessionWitness, writeSessionCurrent, waitForWriteRecovery, wakeWaiters, waitForLink, waitForWriteSession, waitForSessionView };
}

export type SessionWait = ReturnType<typeof createSessionWait>;
