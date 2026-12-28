import { elapsedSince } from '../core/elapsed';
import { SERVER_CLOCK_DIVERGENCE_MS } from '../core/clock';

export const SB_CLOCK_SKEW_WARN_MS = 5 * 60 * 1000;
export const SB_SERVER_NOW_FRESH_MS = 10 * 60 * 1000;

export type ServerClockSample = Readonly<{ epochMs: number; estimateEpochMs: number; uncertaintyMs: number; monotonicMs: number; wallMs: number; source: string }>;

export function createServerClock(maxSampleRttMs: number, hooks: { onClockSkew?: (offsetMs: number) => void }, fireInfo: () => void) {
    let serverOffset = 0;
    let serverNowSeen = 0;
    let serverNowSeenAt = 0;
    let serverTimeStale = false;
    let offsetKnown = false;
    let serverClockSample: ServerClockSample | null = null;
    let serverClockSampleVersion = 0;
    let clockSkewWarned = false;

    const serverNowIsOld = () => serverTimeStale || !(serverNowSeen > 0) || elapsedSince(serverNowSeenAt) > SB_SERVER_NOW_FRESH_MS;
    const markServerTimeStale = () => { serverTimeStale = true; };
    const noteServerTime = (now: unknown, t0: number, wallStarted: number) => {
        const sampledAt = performance.now();
        const roundTrip = sampledAt - t0;
        const wallNow = Date.now();
        const wallRoundTrip = wallNow - wallStarted;
        if (typeof now !== 'number' || !Number.isFinite(now) || now <= 0 || !Number.isFinite(roundTrip) || roundTrip < 0 || roundTrip > maxSampleRttMs
            || !Number.isFinite(wallRoundTrip) || Math.abs(wallRoundTrip - roundTrip) > SERVER_CLOCK_DIVERGENCE_MS) return;
        const epochMs = now;
        const estimateEpochMs = Math.round(now + roundTrip / 2);
        serverClockSample = Object.freeze({ epochMs, estimateEpochMs, uncertaintyMs: Math.max(roundTrip, wallRoundTrip), monotonicMs: sampledAt, wallMs: wallNow, source: 'supabase-rpc' });
        serverClockSampleVersion++;
        serverOffset = estimateEpochMs - wallNow;
        serverNowSeen = now;
        serverNowSeenAt = wallNow;
        serverTimeStale = false;
        offsetKnown = true;
        if (!clockSkewWarned && Math.abs(serverOffset) > SB_CLOCK_SKEW_WARN_MS && hooks.onClockSkew) {
            clockSkewWarned = true;
            hooks.onClockSkew(serverOffset);
        }
        fireInfo();
    };

    return {
        serverNowIsOld, markServerTimeStale, noteServerTime,
        serverNowSeen: () => serverNowSeen,
        serverOffset: () => serverOffset,
        offsetKnown: () => offsetKnown,
        serverClockSample: () => serverClockSample,
        serverClockSampleVersion: () => serverClockSampleVersion
    };
}
