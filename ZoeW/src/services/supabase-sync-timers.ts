import { SB_POLL_REALTIME_MS } from './supabase-limits';
import type { LiveState } from './supabase-live';

export type SyncTimerTools = { retrySteps: readonly number[]; pollFallbackMs: number; realtimeHealthy: () => boolean; requestSync: () => void };

export function createSyncTimers(live: LiveState, tools: SyncTimerTools) {
    const { retrySteps, pollFallbackMs, realtimeHealthy, requestSync } = tools;

    const scheduleRetry = () => {
        if (live.retryTimer || live.closed) return;
        const step = retrySteps[Math.min(live.retryAttempt, retrySteps.length - 1)];
        live.retryAttempt++;
        live.retryTimer = setTimeout(() => {
            live.retryTimer = null;
            requestSync();
        }, step);
    };

    const schedulePoll = () => {
        if (live.pollTimer) { clearTimeout(live.pollTimer); live.pollTimer = null; }
        if (live.closed || !live.online) return;
        live.pollTimer = setTimeout(() => {
            live.pollTimer = null;
            requestSync();
        }, realtimeHealthy() ? SB_POLL_REALTIME_MS : pollFallbackMs);
    };

    return { scheduleRetry, schedulePoll };
}
