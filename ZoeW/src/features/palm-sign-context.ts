import { captureClockOperation, cleanupClockIsTrustworthy, getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { shopScope } from '../core/shop-scope';
import { firebaseState, securityState } from '../core/state';
import { documentIsHidden } from '../platform/document-io';
import { isNativeAndroid } from '../platform/native';
import { getLookupApiConfig, lookupApiIsPalm } from '../services/lookup-mode';
import { fetchWithTimeout } from '../services/network';
import { replaceSignJob, sealSignJob } from '../services/palm-sign-outbox-store';
import { endpoint, headersFor, palmSignConfigKey, palmSignConnectionKey, palmSignConnectionKeyNow } from '../services/palm-sign-transport';
import { SIGNED_RETAINED_TEXT, UNVERIFIED_OPEN_SIGN_TEXT, originalParcelIsOpen, retainedParcelCurrent } from './palm-sign-rules';
import type { LifecycleScope } from '../platform/lifecycle-scope';
import type { LookupConfig } from '../services/lookup-types';
import type { SignJob, SignRecoveryCheck, StoredSignJob } from '../services/palm-sign-outbox-store';

export let lifecycle: LifecycleScope | null = null;
export const endedLeases = new Map<string, number>();
export const SIGN_CLEANUP_MS = 86400000;
export const SIGN_BACKGROUND_MAX_MS = 170000;
let hiddenSince = 0;

export function palmSignBackgroundOpen() {
    if (!documentIsHidden() && !securityState.appLockVeiled) { hiddenSince = 0; return false; }
    if (!isNativeAndroid()) return false;
    if (!hiddenSince) hiddenSince = Date.now();
    return elapsedSince(hiddenSince) < SIGN_BACKGROUND_MAX_MS;
}

function lockStopsSign() {
    const open = palmSignBackgroundOpen();
    return securityState.appLockVeiled ? !open : securityState.appIsLocked;
}

export function endInterruptedLease(op: { interrupted: () => boolean }, value?: StoredSignJob) {
    if (value && op.interrupted()) endedLeases.set(value.row.id, value.row.leaseUntil);
}

export function localContext() {
    const shop = shopScope();
    const uid = firebaseState.auth?.currentUser?.uid;
    const key = securityState.lookupSecretKey as CryptoKey;
    const operationDb = firebaseState.db;
    if (!shop || !uid || !key || !operationDb || lockStopsSign()) return null;
    const owner = JSON.stringify([shop, uid]);
    const generation = firebaseState.authGeneration;
    const scope = lifecycle;
    const session = () => shopScope() === shop && firebaseState.auth?.currentUser?.uid === uid && firebaseState.db === operationDb
        && firebaseState.authGeneration === generation && lifecycle === scope && !scope?.disposed;
    const unlocked = () => securityState.lookupSecretKey === key && !lockStopsSign();
    return { owner, key, current: () => session() && unlocked(), interrupted: () => session() && !unlocked() };
}

export function context() {
    const cfg = getLookupApiConfig();
    const local = localContext();
    if (!local || !cfg?.enabled || !lookupApiIsPalm(cfg)) return null;
    const signature = palmSignConnectionKeyNow(cfg);
    if (signature === undefined) return undefined;
    if (!signature) return null;
    const configKey = palmSignConfigKey(cfg);
    return { ...local, cfg, signature, configKey, current: () => local.current() && palmSignConfigKey(getLookupApiConfig()) === configKey };
}

export async function readyContext() {
    const known = context();
    if (known !== undefined) return known;
    await palmSignConnectionKey(getLookupApiConfig());
    return context() || null;
}

export type ConnectionView = NonNullable<ReturnType<typeof localContext>> & { signature: string; configKey: string };

export async function connectionView(local: NonNullable<ReturnType<typeof localContext>>): Promise<ConnectionView> {
    const cfg = getLookupApiConfig();
    const palm = !!cfg?.enabled && lookupApiIsPalm(cfg);
    return { ...local, configKey: palmSignConfigKey(cfg), signature: palm ? palmSignConnectionKeyNow(cfg) ?? await palmSignConnectionKey(cfg) : '' };
}

export function canQueuePalmSign() {
    const cfg = getLookupApiConfig();
    return typeof indexedDB !== 'undefined' && !!localContext() && !!cfg?.enabled && lookupApiIsPalm(cfg);
}

export async function updateJob(op: NonNullable<ReturnType<typeof localContext>>, value: StoredSignJob, patch: Partial<SignJob>, due = 0, leaseUntil = 0) {
    const clock = patch.userRetryAt === undefined ? null : captureClockOperation();
    if (clock && !clock.current()) throw new Error('outbox:clock');
    const current = () => op.current() && (!clock || clock.current());
    const job = { ...value.job, ...patch };
    const sealed = await sealSignJob(op.owner, op.key, job);
    const next = { ...sealed, revision: value.row.revision + 1, due, leaseUntil };
    if (!await replaceSignJob(value.row, next, current)) throw new Error('outbox:changed');
    value.row = next;
    value.job = job;
}

export async function request(op: NonNullable<ReturnType<typeof context>>, body: object, current = op.current) {
    const headers = { ...await headersFor(getLookupApiConfig() as LookupConfig), 'Content-Type': 'application/json' };
    if (!current()) throw new Error('outbox:session');
    return fetchWithTimeout(endpoint(op.cfg, 'sign'), { method: 'POST', headers, body: JSON.stringify(body) },
        45000, 'Palm sign timed out', (r) => r.json().catch(() => null));
}

export async function retainSignedJob(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob, check: SignRecoveryCheck) {
    if (!op.current() || !check.signedStatusVerified || !retainedParcelCurrent(value.job)) return false;
    const clock = captureClockOperation();
    const existing = Number.isFinite(value.job.signedVerifiedAt) && value.job.signedVerifiedAt > 0;
    const verifiedAt = existing ? value.job.signedVerifiedAt : cleanupClockIsTrustworthy() && clock.current() ? getServerNow() : undefined;
    const unverifiedOpen = !check.photoVerified && originalParcelIsOpen(value.job);
    await updateJob({ ...op, current: () => op.current() && retainedParcelCurrent(value.job)
        && (existing || verifiedAt === undefined || clock.current() && cleanupClockIsTrustworthy()) }, value, { recovery: { ...(value.job.recovery || { archivedAt: Date.now(), previousPhase: value.job.phase, previousMessage: value.job.message }), dismissed: !unverifiedOpen },
        phase: 'action', readOnlyProbe: true, continueRequested: false, continuationAllowed: false,
        recoveryCheck: { ...check, continuation: undefined }, signedCleanupConfirmed: true, signedVerifiedAt: verifiedAt,
        signedCleanupAt: verifiedAt ? verifiedAt + SIGN_CLEANUP_MS : undefined, message: unverifiedOpen ? UNVERIFIED_OPEN_SIGN_TEXT : SIGNED_RETAINED_TEXT });
    return true;
}

export function bindPalmSignLifecycle(scope: LifecycleScope) {
    lifecycle = scope;
}
