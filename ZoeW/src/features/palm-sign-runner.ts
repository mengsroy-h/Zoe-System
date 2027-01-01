import { captureClockOperation, cleanupClockIsTrustworthy, getServerClockBounds, getServerNow } from '../core/clock';
import { quietly } from '../core/quiet';
import { dataState } from '../core/state';
import { barcodeSignIdentity } from '../domain/barcode';
import { documentIsHidden } from '../platform/document-io';
import { holdSignKeepAlive } from '../platform/sign-keep-alive';
import { getLookupApiConfig } from '../services/lookup-mode';
import { PALM_RESERVATION_PROTOCOL, SIGN_OUTBOX_LEASE_MS, addSignJob, replaceSignJob, sealSignJob } from '../services/palm-sign-outbox-store';
import { palmOriginalFingerprint, palmOriginalPhotoHash, palmSignConnectionKey } from '../services/palm-sign-transport';
import { rowOperationActive } from '../services/row-operation-lock';
import { SIGN_CLEANUP_MS, context, endInterruptedLease, lifecycle, localContext, palmSignBackgroundOpen, readyContext, updateJob } from './palm-sign-context';
import { activeJobs, busyActions, palmSignOutboxState, publish, readJobs, refreshPalmSignQueue } from './palm-sign-queue-view';
import { retainedParcelCurrent, sameConnection, signedEvidence } from './palm-sign-rules';
import { pendingDeadline, processJob, reconcileHeldSign, waiting } from './palm-sign-steps';
import type { SignJob, StoredSignJob } from '../services/palm-sign-outbox-store';

let running: Promise<void> | null = null;
let rerun = false;
const SIGN_QUEUE_WAIT_MS = 600000;
const SIGN_STATUS_RECHECK_MS = 300000;
let persisting = 0;

function sendablePending(job: SignJob, op: { signature: string; configKey: string }) {
    return !job.recovery && job.phase !== 'action' && !job.verificationRequired && sameConnection(job, op);
}

type SignJobInput = Pick<SignJob, 'code' | 'itemId' | 'requestId' | 'signMan' | 'photo' | 'dispatchProof' | 'confirmationToken' | 'autoConfirm'>;

export async function persistPalmSignJob(input: SignJobInput, current: () => boolean) {
    persisting++;
    void holdSignKeepAlive(true);
    try { await persistJob(input, current); }
    finally { persisting--; }
    void runPalmSignOutbox();
}

async function persistJob(input: SignJobInput, current: () => boolean) {
    const known = context();
    const op = known === undefined ? await readyContext() : known;
    if (!op || !current()) throw new Error('outbox:session');
    const item = dataState.scanHistory.find((v) => v.id === input.itemId);
    const barcode = item?.barcodes?.find((b) => b.code === input.code);
    if (!barcode || rowOperationActive(item)) throw new Error('outbox:parcel');
    const identity = barcodeSignIdentity(item, barcode);
    const parcelCurrent = () => {
        const currentItem = dataState.scanHistory.find((row) => row.id === input.itemId);
        const currentBarcode = currentItem?.barcodes?.find((entry) => entry.code === input.code);
        return !!currentBarcode && !rowOperationActive(currentItem) && barcodeSignIdentity(currentItem, currentBarcode) === identity;
    };
    const clock = captureClockOperation();
    const signQueuedAt = clock.current() ? getServerNow() : undefined;
    const row = await sealSignJob(op.owner, op.key, { ...input, signQueuedAt, signMan: input.signMan.trim(), reservationProtocol: PALM_RESERVATION_PROTOCOL,
        originalFingerprint: await palmOriginalFingerprint(input.code, input.requestId, input.signMan, input.photo), originalSHA256: await palmOriginalPhotoHash(input.photo), signature: op.signature, parcelIdentity: barcodeSignIdentity(item, barcode), phase: 'queued', attempts: 0, message: '⏳ កំពុងផ្ញើរូប និង Sign ទៅ ZTO' });
    const added = await addSignJob(row, () => op.current() && current() && parcelCurrent() && (signQueuedAt === undefined || clock.current()), op.key);
    if (!added) throw new Error('outbox:duplicate');
    if (op.current()) {
        if (palmSignOutboxState.owner !== op.owner) { palmSignOutboxState.rows = []; palmSignOutboxState.recoveryRows = []; }
        palmSignOutboxState.owner = op.owner;
        palmSignOutboxState.rows = palmSignOutboxState.rows.concat({ id: row.id, code: input.code, phase: 'queued', message: '⏳ កំពុងផ្ញើរូប និង Sign ទៅ ZTO', busy: false });
    }
}

function queuedStatusDue(job: SignJob, now: number) {
    const check = job.recoveryCheck;
    if (!check?.statusChecked) return signedEvidence(job) || !!job.recovery && (now < job.recovery.archivedAt || now - job.recovery.archivedAt >= SIGN_STATUS_RECHECK_MS);
    return !Number.isFinite(check.at) || now < check.at || now - check.at >= SIGN_STATUS_RECHECK_MS;
}

export function runPalmSignOutbox(warmed = false): Promise<void> {
    if (running) { rerun = true; return running; }
    const known = context();
    if (known === undefined && !warmed) {
        running = palmSignConnectionKey(getLookupApiConfig()).catch(() => '').then(() => { running = null; return runPalmSignOutbox(true); });
        return running;
    }
    const op = known || null;
    if (!op) {
        if (!persisting) void holdSignKeepAlive(false);
        const local = localContext();
        if (!local) return refreshPalmSignQueue();
        return (async () => { await maintainQueueLifecycle(local, (await readJobs(local)).jobs); await refreshPalmSignQueue(); })().catch(quietly('palm-sign-outbox'));
    }
    if (palmSignOutboxState.owner !== op.owner) { palmSignOutboxState.owner = op.owner; palmSignOutboxState.rows = []; palmSignOutboxState.recoveryRows = []; }
    running = (async () => {
        try {
            let loaded = await readJobs(op);
            if (!op.current()) return;
            await maintainQueueLifecycle(op, loaded.jobs);
            loaded = await readJobs(op);
            if (!op.current()) return;
            const backgroundOpen = palmSignBackgroundOpen();
            if (navigator.onLine !== false && (!documentIsHidden() || backgroundOpen) && (!lifecycle || !lifecycle.disposed)) {
                for (const value of loaded.jobs) {
                    if (activeJobs.size >= 2 || !op.current()) break;
                    const observedSign = (value.job.recovery || value.job.phase === 'action') && !value.job.signedCleanupAt
                        && queuedStatusDue(value.job, Date.now()) && retainedParcelCurrent(value.job);
                    if (activeJobs.has(value.row.id) || busyActions.has(value.row.id) || !observedSign && (value.job.recovery || value.job.phase === 'action' || value.job.verificationRequired) || !sameConnection(value.job, op)
                        || waiting(value.row, Date.now(), value.job)) continue;
                    const work = (observedSign ? reconcileHeldSign(op, value) : processJob(op, value)).catch(quietly('palm-sign-outbox')).finally(() => {
                        activeJobs.delete(value.row.id);
                        endInterruptedLease(op, value);
                        void runPalmSignOutbox();
                    });
                    activeJobs.set(value.row.id, work);
                }
            }
            if (op.current()) {
                void holdSignKeepAlive(persisting > 0 || activeJobs.size > 0 || loaded.jobs.some((value) => sendablePending(value.job, op)));
                await publish(op, loaded);
            }
        } catch (_) {
            if (op.current()) palmSignOutboxState.message = '⚠️ បើកបញ្ជី Sign ដែលរក្សាទុកមិនបាន។ សូមកុំលុបទិន្នន័យ App។';
        }
    })().finally(() => {
        running = null;
        if (rerun) { rerun = false; queueMicrotask(() => { void runPalmSignOutbox(); }); }
    });
    return running;
}

async function maintainQueueLifecycle(op: NonNullable<ReturnType<typeof localContext>>, jobs: StoredSignJob[]) {
    for (const value of jobs) {
        if (!op.current()) return;
        if (activeJobs.has(value.row.id) || busyActions.has(value.row.id)
            || pendingDeadline(value.row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS)) continue;
        const clock = captureClockOperation();
        const current = () => op.current() && clock.current() && cleanupClockIsTrustworthy();
        const bounds = getServerClockBounds();
        const now = getServerNow();
        if (!current() || !bounds || !Number.isFinite(now) || now <= 0) continue;
        const job = value.job;
        const ageCurrent = (since: number, age: number) => {
            const fresh = getServerClockBounds();
            return current() && !!fresh && fresh.lowerMs - since >= age;
        };
        if (job.signedCleanupAt !== undefined) {
            if (Number.isFinite(job.signedVerifiedAt) && job.signedVerifiedAt > 0
                && job.signedCleanupAt === job.signedVerifiedAt + SIGN_CLEANUP_MS
                && bounds.lowerMs >= job.signedCleanupAt && job.signedCleanupConfirmed === true) {
                await replaceSignJob(value.row, null, () => ageCurrent(Number(job.signedVerifiedAt), SIGN_CLEANUP_MS));
            }
            continue;
        }
        if (job.signedCleanupConfirmed === true) {
            const verifiedAt = Number.isFinite(job.signedVerifiedAt) && job.signedVerifiedAt > 0 ? job.signedVerifiedAt : now;
            await updateJob({ ...op, current }, value, { signedVerifiedAt: verifiedAt, signedCleanupAt: verifiedAt + SIGN_CLEANUP_MS });
            continue;
        }
        if (job.recovery || signedEvidence(job)) continue;
        if (!Number.isFinite(job.signQueuedAt) || job.signQueuedAt <= 0) {
            await updateJob({ ...op, current }, value, { signQueuedAt: now }, value.row.due, value.row.leaseUntil);
        } else {
            const since = Number.isFinite(job.userRetryAt) && job.userRetryAt >= job.signQueuedAt ? job.userRetryAt : job.signQueuedAt;
            if (bounds.lowerMs - since < SIGN_QUEUE_WAIT_MS) continue;
            await updateJob({ ...op, current: () => ageCurrent(since, SIGN_QUEUE_WAIT_MS) }, value, { recovery: { archivedAt: now, previousPhase: job.phase, previousMessage: job.message },
                phase: 'action', readOnlyProbe: true, continueRequested: false, continuationAllowed: false,
                message: '⚠️ ហួសពេលរង់ចាំ 10 នាទី។ ' + job.message });
        }
    }
}
