import { APP_VERSION } from '../core/version';
import { quietFailure } from '../core/quiet';

type PalmSignRefusal = { stage: 'dispatch' | 'receipt'; code?: unknown; reason?: unknown; status?: number; attempts?: number; queuedMs?: number | undefined };

const CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
const REASON = /^[a-z][a-z0-9_-]{0,39}$/;

function minutesBucket(ms: number | undefined) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return undefined;
    const minutes = ms / 60000;
    return minutes < 1 ? 0 : minutes < 10 ? Math.floor(minutes) : minutes < 60 ? 10 * Math.floor(minutes / 10) : 60;
}

export function reportPalmSignRefusal(refusal: PalmSignRefusal) {
    const errors = typeof window === 'undefined' ? undefined : window.ZoeErrors;
    if (!errors || typeof errors.capture !== 'function') return;
    const code = typeof refusal.code === 'string' && CODE.test(refusal.code) ? refusal.code : 'UNKNOWN';
    const reason = typeof refusal.reason === 'string' && REASON.test(refusal.reason) ? refusal.reason : undefined;
    const extra: Record<string, unknown> = { zone: 'palm-sign', context: 'palm sign ' + refusal.stage, stage: refusal.stage, code, version: APP_VERSION };
    if (reason) extra.reason = reason;
    if (Number.isInteger(refusal.status) && refusal.status >= 100 && refusal.status < 600) extra.httpStatus = refusal.status;
    if (Number.isInteger(refusal.attempts) && refusal.attempts >= 0) extra.attempts = Math.min(refusal.attempts, 50);
    const queued = minutesBucket(refusal.queuedMs);
    if (queued !== undefined) extra.queuedMinutes = queued;
    try { errors.capture(new Error('ZTO Palm Sign refused: ' + code + (reason ? ' · ' + reason : '')), extra); } catch (e) { quietFailure('palm-sign-report', e); }
}
