import { quietFailure } from '../core/quiet';

export const SB_REALTIME_RETRY_STEPS_MS = [5000, 15000, 30000, 60000];
export const SB_SELF_ECHO_GRACE_MS = 200;

type RealtimeTransport = {
    subscribe: (topic: string, onEvent: (payload: { seq?: unknown } | null | undefined) => void, onStatus: (status: string) => void) => () => void;
};

export type RealtimeView = {
    readonly closed: boolean;
    readonly authed: boolean;
    readonly online: boolean;
    readonly tenantTopic: string | null;
    readonly cursor: number;
    readonly writeRpcInFlight: number;
    readonly pollTimer: unknown;
};

export function createRealtimeLink(transport: RealtimeTransport, view: RealtimeView, requestSync: () => void, schedulePoll: () => void) {
    let realtimeHealthy = false;
    let unsubscribeRealtime: (() => void) | null = null;
    let realtimeGeneration = 0;
    let realtimeRetryTimer: ReturnType<typeof setTimeout> | null = null;
    let realtimeRetryAttempt = 0;
    let deferredSyncSeq = 0;
    let deferredSyncTimer: ReturnType<typeof setTimeout> | null = null;

    const clearDeferredSync = () => {
        deferredSyncSeq = 0;
        if (deferredSyncTimer) { clearTimeout(deferredSyncTimer); deferredSyncTimer = null; }
    };
    const flushDeferredSync = () => {
        if (!deferredSyncSeq) return;
        if (deferredSyncSeq <= view.cursor) {
            clearDeferredSync();
            return;
        }
        if (view.writeRpcInFlight === 0) {
            const target = deferredSyncSeq;
            clearDeferredSync();
            if (target > view.cursor) requestSync();
        }
    };

    const scheduleRealtimeRetry = () => {
        if (realtimeRetryTimer || view.closed) return;
        const step = SB_REALTIME_RETRY_STEPS_MS[Math.min(realtimeRetryAttempt++, SB_REALTIME_RETRY_STEPS_MS.length - 1)];
        realtimeRetryTimer = setTimeout(() => {
            realtimeRetryTimer = null;
            if (realtimeHealthy || view.closed) return;
            stopRealtime();
            startRealtime();
        }, step);
    };

    const startRealtime = () => {
        if (unsubscribeRealtime || !view.tenantTopic || !view.online || view.closed || !view.authed) return;
        const generation = ++realtimeGeneration;
        try {
            unsubscribeRealtime = transport.subscribe(view.tenantTopic, (payload) => {
                if (generation !== realtimeGeneration) return;
                const seq = payload && typeof payload.seq === 'number' ? payload.seq : Infinity;
                if (seq > view.cursor) {
                    if (view.writeRpcInFlight > 0 && Number.isFinite(seq)) {
                        if (seq > deferredSyncSeq) deferredSyncSeq = seq;
                        if (!deferredSyncTimer) {
                            deferredSyncTimer = setTimeout(() => {
                                deferredSyncTimer = null;
                                if (view.writeRpcInFlight > 0) return;
                                const target = deferredSyncSeq;
                                deferredSyncSeq = 0;
                                if (target > view.cursor) requestSync();
                            }, SB_SELF_ECHO_GRACE_MS);
                        }
                    } else {
                        requestSync();
                    }
                }
            }, (status) => {
                if (generation !== realtimeGeneration) return;
                const healthy = status === 'SUBSCRIBED';
                if (healthy && !realtimeHealthy) requestSync();
                const healthChanged = healthy !== realtimeHealthy;
                realtimeHealthy = healthy;
                if (healthy) realtimeRetryAttempt = 0;
                else scheduleRealtimeRetry();
                if (healthChanged || !view.pollTimer) schedulePoll();
            });
        } catch (e) {
            unsubscribeRealtime = null;
            realtimeHealthy = false;
            scheduleRealtimeRetry();
        }
    };

    const stopRealtime = () => {
        realtimeGeneration++;
        realtimeHealthy = false;
        clearDeferredSync();
        if (realtimeRetryTimer) { clearTimeout(realtimeRetryTimer); realtimeRetryTimer = null; }
        if (unsubscribeRealtime) { try { unsubscribeRealtime(); } catch (e) { quietFailure('supabase-realtime-link', e); } }
        unsubscribeRealtime = null;
    };

    return {
        startRealtime, stopRealtime, clearDeferredSync, flushDeferredSync,
        realtimeHealthy: () => realtimeHealthy
    };
}
