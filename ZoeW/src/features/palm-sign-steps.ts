import { getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { quietFailure } from '../core/quiet';
import { dataState, firebaseState } from '../core/state';
import { barcodeSignIdentity } from '../domain/barcode';
import { cleanupHistoryForRecovery } from '../domain/cleanup-collected';
import { dbOp } from '../services/network';
import { SIGN_OUTBOX_LEASE_MS, replaceSignJob } from '../services/palm-sign-outbox-store';
import { reportPalmSignRefusal } from '../services/palm-sign-report';
import { PALM_KEY_REFUSED_TEXT, PALM_PHOTO_PROTOCOL as PHOTO_PROTOCOL, failureMessage, palmKeyRefused, palmPhotoConfirmed, palmScanConfirmed as scanConfirmed, recordPalmSignResult, requestPalmSignWithConfirmation } from '../services/palm-sign-transport';
import { rowOperationActive } from '../services/row-operation-lock';
import { showToast } from '../ui/toast';
import { context, request, retainSignedJob, updateJob } from './palm-sign-context';
import { UNVERIFIED_OPEN_SIGN_TEXT, applyFreshSignStatus, freshDispatchProof, freshSignStatus, freshSignedStatus, manualReview, manualReviewMessage, matchingTrash, originalParcelIsOpen, previousSignCheck, reservationBinding, reservationReady, retainedParcelCurrent, sameConnection, signedEvidence, signedStatusTime, trashMatches, warningOf, warningRefreshRequired } from './palm-sign-rules';
import { noteZtoPalmSessionRejected } from './zto-palm-session';
import type { DeletedParcelRow } from '../domain/parcel';
import type { BackendDatabase } from '../services/backend-types';
import type { SignJob, SignRecoveryCheck, StoredSignJob } from '../services/palm-sign-outbox-store';

const receiptConfirmedAt = new Map<string, number>();
const SIGNED_CLOSE_FRESH_MS = 600000;
const PHOTO_GRACE_MS = 300000;
const PHOTO_GRACE_CHECKS = 5;
const PHOTO_POLL_DELAYS = [15000, 30000, 60000, 120000, 300000];
const DISPATCH_REFRESH_GAP_MS = 300000;

export function pendingDeadline(deadline: number, now: number, maximum: number) {
    return Number.isFinite(deadline) && deadline > now && deadline - now <= maximum;
}

export function waiting(row: StoredSignJob['row'], now: number, job: SignJob) {
    if (!pendingDeadline(row.leaseUntil, now, SIGN_OUTBOX_LEASE_MS) && photoGraceEnded(job, now)) return false;
    const step = job.photoPollStep;
    const maximum = job.scanCompleted && !job.photoVerified && Number.isInteger(step) && step > 0 && step <= PHOTO_POLL_DELAYS.length
        && typeof job.photoPollDelay === 'number' && job.photoPollDelay > 0 && job.photoPollDelay <= (PHOTO_POLL_DELAYS[step - 1] ?? 0) ? job.photoPollDelay : 15000;
    return pendingDeadline(row.leaseUntil, now, SIGN_OUTBOX_LEASE_MS) || pendingDeadline(row.due, now, maximum);
}

function photoPoll(job: SignJob) {
    const step = Number.isInteger(job.photoPollStep) && job.photoPollStep >= 0 && job.photoPollStep <= PHOTO_POLL_DELAYS.length ? job.photoPollStep : 0;
    const next = Math.min(step + 1, PHOTO_POLL_DELAYS.length);
    return { photoPollStep: next, photoPollDelay: PHOTO_POLL_DELAYS[next - 1] };
}

function photoGraceEnded(job: SignJob, now: number) {
    if (!job.scanCompleted || job.photoVerified) return false;
    const start = job.photoGraceStartedAt;
    if (start === undefined) return (job.photoPollStep || 0) >= PHOTO_GRACE_CHECKS;
    return !Number.isFinite(start) || start <= 0 || now < start || now - start >= PHOTO_GRACE_MS
        || job.photoGraceLastObservedAt !== undefined && (!Number.isFinite(job.photoGraceLastObservedAt) || now < job.photoGraceLastObservedAt)
        || (job.photoGraceChecks || 0) >= PHOTO_GRACE_CHECKS;
}

async function holdUnverifiedPhoto(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob) {
    await updateJob(op, value, { phase: 'action', continuationAllowed: false, continueRequested: false, confirmationToken: '', warningToken: '',
        manualReviewReason: 'photo_unverified', message: '✅ ZTO បង្ហាញថា Sign រួច។ មិនទាន់ផ្ទៀងថារូបនៅ ZTO ដូចរូបដើមទេ; រូបដើមនៅរក្សាទុក។ អាចរក្សាទុករូប ឬចុចពិនិត្យស្ថានភាពឡើងវិញ។' });
}

async function waitForPhoto(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob, message: string) {
    if (value.job.scanCompleted && !value.job.photoVerified && (value.job.readOnlyProbe || photoGraceEnded(value.job, Date.now()))) { await holdUnverifiedPhoto(op, value); return; }
    const poll: Partial<Pick<SignJob, 'photoPollStep' | 'photoPollDelay'>> = value.job.scanCompleted && !value.job.photoVerified ? photoPoll(value.job) : {};
    if (poll.photoPollDelay && value.job.photoGraceStartedAt !== undefined) poll.photoPollDelay = Math.min(poll.photoPollDelay, Math.max(1, value.job.photoGraceStartedAt + PHOTO_GRACE_MS - Date.now()));
    await updateJob(op, value, { phase: value.job.phase === 'confirmed' && value.job.photoVerified ? 'confirmed' : 'checking', ...poll, message }, Date.now() + (poll.photoPollDelay || 15000));
}

export async function reconcileHeldSign(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob) {
    if (!op.current() || !retainedParcelCurrent(value.job)) return;
    await updateJob(op, value, {}, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
    const check = previousSignCheck(value.job);
    try {
        const out = await request(op, { stage: 'status', barcode: value.job.code, requestId: value.job.requestId });
        applyFreshSignStatus(check, out, value.job);
        if (await retainSignedJob(op, value, check)) return;
    } catch (e) { quietFailure('palm-sign-outbox', e); }
    if (op.current()) await updateJob(op, value, { recoveryCheck: check, ...(!check.statusUnavailable && check.signed === false ? { signedCleanupConfirmed: false, signedCleanupAt: undefined, signedVerifiedAt: undefined } : {}) });
}

async function checkTrashedParent(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob) {
    const trash = matchingTrash(value.job);
    if (!trash) return false;
    const current = () => {
        const latest = matchingTrash(value.job);
        return op.current() && !!latest && latest.id === trash.id && latest.deletedAt === trash.deletedAt
            && !latest.restoreClaim && !latest.restoreClaimId && !latest.restoreClaimToken;
    };
    let verified = false, signed: boolean | undefined = signedEvidence(value.job) || undefined, statusChecked = false, statusUnavailable = false;
    try {
        await updateJob(op, value, { phase: 'checking', manualReviewReason: 'parent_in_trash', readOnlyProbe: true,
            continuationAllowed: false, continueRequested: false }, 0, value.row.leaseUntil);
        if (!current()) throw new Error('outbox:changed');
        const job = value.job;
        const body = { stage: 'receipt-status', barcode: job.code, requestId: job.requestId, photoProtocol: PHOTO_PROTOCOL,
            originalSHA256: job.originalSHA256, reservationProtocol: job.reservationProtocol, originalFingerprint: job.originalFingerprint,
            reservationOwner: job.reservationOwner, reservationToken: job.reservationToken };
        let out = await request(op, body, current);
        if (current() && out.body?.code === 'ZTO_PALM_SIGN_PHOTO_BIND_REQUIRED' && out.body.barcode === job.code && out.body.requestId === job.requestId) {
            out = await request(op, { ...body, photo: job.photo, signMan: job.signMan }, current);
        }
        verified = current() && palmPhotoConfirmed(out, job);
        if (current() && out.body?.barcode === job.code && out.body?.ztoClosed === true) signed = true;
        if (!verified && signed && current()) {
            statusChecked = true;
            statusUnavailable = true;
            const status = await request(op, { stage: 'status', barcode: job.code, requestId: job.requestId }, current);
            const fresh = freshSignStatus(status, job);
            statusUnavailable = fresh === undefined;
            if (fresh !== undefined) signed = fresh;
            if (current() && freshSignedStatus(status, job) && await retainSignedJob(op, value, { at: Date.now(), signed: true, photoVerified: false, statusChecked: true, signedStatusVerified: true })) return true;
        }
        const api = firebaseState.fb, database = firebaseState.db;
        if (verified && firebaseState.isDatabaseConnected && /^[a-zA-Z0-9_-]+$/.test(job.itemId) && api?.get && api?.ref) {
            const readTrash = async () => (await dbOp(api.get(api.ref(database as BackendDatabase, `zoew_recently_deleted_cod_dod/${trash.id}`)))).val();
            const sameTrash = (item: DeletedParcelRow | null) => trashMatches(job, item) && item.id === trash.id && item.deletedAt === trash.deletedAt
                && !item.restoreClaim && !item.restoreClaimId && !item.restoreClaimToken;
            const deleted = await readTrash();
            if (current() && sameTrash(deleted)) {
                const history = await cleanupHistoryForRecovery(job.itemId, deleted as DeletedParcelRow & { id: string }, database);
                if (current() && history && !history.some(item => item.barcodes?.some(barcode => barcode.code === job.code))
                    && sameTrash(await readTrash()) && current() && firebaseState.isDatabaseConnected
                    && await retainSignedJob(op, value, { at: Date.now(), signed: true, photoVerified: true, statusChecked: true, signedStatusVerified: true })) {
                    showToast('✅ ZTO បានផ្ទៀង Sign និងរូបដើម។ កញ្ចប់នៅក្នុងធុងសំរាមដដែល; ការងារ Sign បានបញ្ចប់។');
                    return true;
                }
            }
        }
    } catch (e) { quietFailure('palm-sign-outbox', e); }
    if (op.current()) await updateJob(op, value, { phase: 'action', manualReviewReason: 'parent_in_trash', readOnlyProbe: true,
        continuationAllowed: false, continueRequested: false, recoveryCheck: { at: Date.now(), signed, photoVerified: verified, statusChecked, statusUnavailable },
        message: '⚠️ កញ្ចប់ដើមនេះបង្ហាញក្នុងធុងសំរាម ZoeW។ ' + (verified ? 'Sign និងរូបដើមនៅ ZTO បានផ្ទៀង តែស្ថានភាពកញ្ចប់ក្នុង ZoeW មិនទាន់បញ្ជាក់។' : signed ? 'Sign រួច · មិនទាន់ផ្ទៀងរូបដើមរបស់ការងារនេះ។' : 'មិនទាន់បានស្ថានភាព Sign ថ្មី និងភស្តុតាងរូបដើមរបស់ការងារនេះ។')
            + ' រូបដើមនៅរក្សាទុក; អាចរក្សាទុករូប និងពិនិត្យឡើងវិញដោយមិនផ្ញើ Sign។' });
    return true;
}

export async function finishLocal(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob, known?: { signedAt?: string }) {
    const current = () => {
        const item = dataState.scanHistory.find((row) => row.id === value.job.itemId);
        const barcode = item?.barcodes?.find((entry) => entry.code === value.job.code);
        return op.current() && !!barcode && barcodeSignIdentity(item, barcode) === value.job.parcelIdentity;
    };
    if (!current()) { if (op.current()) await checkTrashedParent(op, value); return; }
    if (!value.job.photoVerified) {
        await waitForPhoto(op, value, originalParcelIsOpen(value.job) ? UNVERIFIED_OPEN_SIGN_TEXT : '✅ Sign រួច · ⏳ រង់ចាំផ្ទៀងរូបដើមពី ZTO; រូបនៅរក្សាទុក');
        return;
    }
    const confirmedAt = receiptConfirmedAt.get(value.row.id);
    let signedAt = known?.signedAt;
    if (!known && (!confirmedAt || elapsedSince(confirmedAt) > SIGNED_CLOSE_FRESH_MS)) {
        try {
            signedAt = signedStatusTime(await request(op, { stage: 'status', barcode: value.job.code, requestId: value.job.requestId }, current), value.job);
        } catch (e) { quietFailure('palm-sign-outbox', e); }
        if (!current()) return;
    }
    if (await recordPalmSignResult(value.job.itemId, value.job.code, current, value.job.parcelIdentity, signedAt ? signedAt : undefined, true) && current()) {
        receiptConfirmedAt.delete(value.row.id);
        if (!value.job.photoVerified) {
            await waitForPhoto(op, value, '✅ Sign រួច · ⏳ រង់ចាំផ្ទៀងរូបដើមពី ZTO; រូបនៅរក្សាទុក');
            return;
        }
        if (await retainSignedJob(op, value, { at: Date.now(), signed: true, photoVerified: true, statusChecked: true, signedStatusVerified: true })) showToast('✅ ' + value.job.code + ' · ZTO ទទួលរូប និង Sign រួច');
    } else if (op.current()) {
        if (!value.job.photoVerified) { await waitForPhoto(op, value, '✅ ZTO បង្ហាញថា Sign រួច · រង់ចាំរក្សាទុកក្នុង ZoeW និងផ្ទៀងរូបដើម; រូបនៅរក្សាទុក'); return; }
        await updateJob(op, value, { message: value.job.photoVerified ? '✅ Sign និងរូបដើមបានផ្ទៀង · ⏳ រង់ចាំរក្សាទុកក្នុង ZoeW' : '✅ Sign រួច · ⏳ រង់ចាំរក្សាទុកក្នុង ZoeW និងផ្ទៀងរូបដើម; រូបនៅរក្សាទុក' }, Date.now() + 10000);
    }
}

async function cancelJob(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob) {
    const job = value.job;
    const current = () => {
        const item = dataState.scanHistory.find((row) => row.id === job.itemId);
        const barcode = item?.barcodes?.find((entry) => entry.code === job.code);
        return op.current() && !!barcode && barcodeSignIdentity(item, barcode) === job.parcelIdentity;
    };
    if (!current()) return;
    if (!job.reservationOwner || !job.reservationToken || !job.cancelConfirmationToken) {
        await updateJob(op, value, { phase: 'action', message: '⚠️ មិនអាចបញ្ជាក់ការបោះបង់ការងារដើមបាន។ រូបនៅរក្សាទុក។' });
        return;
    }
    const out = await request(op, { stage: 'receipt-cancel', barcode: job.code, requestId: job.requestId, photoProtocol: PHOTO_PROTOCOL,
        originalSHA256: job.originalSHA256, reservationProtocol: job.reservationProtocol, originalFingerprint: job.originalFingerprint,
        reservationOwner: job.reservationOwner, reservationToken: job.reservationToken, confirmationToken: job.cancelConfirmationToken }, current);
    if (!current()) return;
    const body = out.body;
    if (out.res.ok && body?.success === true && body.cancelled === true && body.stage === 'receipt-cancel'
        && body.barcode === job.code && body.requestId === job.requestId && body.photoProtocol === PHOTO_PROTOCOL
        && body.originalSHA256 === job.originalSHA256 && body.reservationProtocol === job.reservationProtocol
        && body.originalFingerprint === job.originalFingerprint && body.reservationOwner === job.reservationOwner
        && body.reservationToken === job.reservationToken) {
        if (await replaceSignJob(value.row, null, current)) showToast('✅ បានបោះបង់ការងារមិនទាន់ផ្ញើ និងលុបរូបដើមតាមការបញ្ជាក់របស់អ្នក។');
    } else if (out.res.status >= 400 && out.res.status < 500 && body?.code) {
        await updateJob(op, value, { phase: 'action', cancelRequested: false, warningToken: '', confirmationToken: '',
            message: '⚠️ Server មិនបញ្ជាក់ការបោះបង់។ រូបដើមនៅរក្សាទុក; សូមផ្ទៀងការងារក្នុង ZTO។' });
    } else {
        await updateJob(op, value, { phase: 'checking', message: '⏳ រង់ចាំបញ្ជាក់ការបោះបង់; រូបដើមនៅរក្សាទុក និងមិនផ្ញើ Sign។' }, Date.now() + 15000);
    }
}

async function refreshBeforeWrite(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob, stage: 'receipt-warning-refresh' | 'receipt-prewrite-refresh', current: () => boolean) {
    if (!current()) return null;
    if (pendingDeadline(value.job.warningRefreshRetryAfter || 0, Date.now(), 300000)) {
        if (stage === 'receipt-prewrite-refresh') {
            const status = await request(op, { stage: 'receipt-status', barcode: value.job.code, requestId: value.job.requestId, photoProtocol: PHOTO_PROTOCOL,
                originalSHA256: value.job.originalSHA256, reservationProtocol: value.job.reservationProtocol, originalFingerprint: value.job.originalFingerprint,
                reservationOwner: value.job.reservationOwner, reservationToken: value.job.reservationToken, refreshRequestId: value.job.refreshRequestId }, current);
            if (!current()) return null;
            if (status.body?.refreshRequestId || status.body?.warningRefreshed) return applyRefreshDecision(op, value, status);
            if (scanConfirmed(status, value.job.code, value.job.requestId) || manualReview(status, value.job)
                && (status.body.reason !== 'blocked' || status.body.continuationAllowed !== true)) return status;
        }
        await updateJob(op, value, { phase: 'checking', message: '⏳ រង់ចាំផ្ទៀងលក្ខខណ្ឌ Sign ឡើងវិញ; រូបដើមនៅរក្សាទុក។' }, Date.now() + 15000);
        return null;
    }
    await updateJob(op, value, { refreshRequestId: value.job.refreshRequestId || crypto.randomUUID(), refreshStage: stage, warningRefreshRetryAfter: Date.now() + 300000 }, 0, value.row.leaseUntil);
    const body = () => ({ stage, refreshRequestId: value.job.refreshRequestId, barcode: value.job.code, requestId: value.job.requestId, photoProtocol: PHOTO_PROTOCOL,
        originalSHA256: value.job.originalSHA256, reservationProtocol: value.job.reservationProtocol, originalFingerprint: value.job.originalFingerprint,
        reservationOwner: value.job.reservationOwner, reservationToken: value.job.reservationToken, photo: value.job.photo, signMan: value.job.signMan,
        dispatchProof: value.job.dispatchProof, confirmationToken: stage === 'receipt-warning-refresh' ? value.job.confirmationToken : undefined, background: true });
    let out = await request(op, body(), current);
    if (!current()) return null;
    if (out.body?.code === 'ZTO_PALM_DISPATCH_REQUIRED' && out.body.barcode === value.job.code
        && (!out.body.requestId || out.body.requestId === value.job.requestId)) {
        const status = await request(op, { stage: 'status', barcode: value.job.code, requestId: value.job.requestId }, current);
        if (!current()) return null;
        const proof = freshDispatchProof(status, value.job);
        if (proof) {
            await updateJob(op, value, { dispatchProof: proof }, 0, value.row.leaseUntil);
            out = await request(op, body(), current);
            if (!current()) return null;
        } else {
            await updateJob(op, value, { phase: 'action', continueRequested: false, message: '⚠️ មិនទាន់ផ្ទៀងភស្តុតាងចែកចាយថ្មីបាន។ មិនផ្ញើចែកចាយ ឬ Sign ស្ទួន; រូបនៅរក្សាទុក។' });
            return null;
        }
    }
    return applyRefreshDecision(op, value, out);
}

async function applyRefreshDecision(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob, out: Awaited<ReturnType<typeof request>>) {
    const result = out.body;
    const bound = value.job.refreshStage && typeof value.job.refreshRequestId === 'string' && /^[a-f0-9-]{36}$/i.test(value.job.refreshRequestId)
        && result?.refreshRequestId === value.job.refreshRequestId && reservationBinding(result, value.job);
    if (manualReview(out, value.job) && bound) {
        await updateJob(op, value, { reservationOwner: result.reservationOwner, reservationToken: result.reservationToken, everReserved: true,
            continueRequested: false, refreshRequestId: undefined, refreshStage: undefined, warningRefreshRetryAfter: 0 }, 0, value.row.leaseUntil);
        return out;
    }
    if (result?.warningRefreshed === true && bound) {
        if (warningOf(out, value.job.code) && result.warningChanged === true) {
            await updateJob(op, value, { phase: 'action', reservationOwner: result.reservationOwner, reservationToken: result.reservationToken,
                everReserved: true, confirmationToken: '', warningToken: result.confirmationToken, autoConfirm: false, continueRequested: false,
                continuationAllowed: false, warningRefreshRetryAfter: 0, refreshRequestId: undefined, refreshStage: undefined, message: result.message });
            return null;
        }
        if (reservationReady(out, value.job) && typeof result.confirmationToken === 'string' && result.confirmationToken.length <= 8192) {
            await updateJob(op, value, { reservationOwner: result.reservationOwner, reservationToken: result.reservationToken, everReserved: true,
                confirmationToken: result.confirmationToken, warningToken: '', autoConfirm: false, continueRequested: false, continuationAllowed: false, warningRefreshRetryAfter: 0, refreshRequestId: undefined, refreshStage: undefined }, 0, value.row.leaseUntil);
            return out;
        }
    }
    if (result?.code === 'ZTO_PALM_SIGN_RESUME_READY' || result?.warningRefreshed || result?.refreshRequestId || result?.code === 'ZTO_PALM_DISPATCH_REQUIRED') {
        await updateJob(op, value, { phase: 'action', continueRequested: false, message: '⚠️ ភស្តុតាងផ្ទៀងលក្ខខណ្ឌថ្មីមិនពេញលេញ។ មិនបន្ត Sign; រូបដើមនៅរក្សាទុក។' });
        return null;
    }
    if (manualReview(out, value.job) || out.res.status >= 400 && out.res.status < 500 && result?.code && !result.uncertain) {
        await updateJob(op, value, { continueRequested: false, warningRefreshRetryAfter: 0 }, 0, value.row.leaseUntil);
    }
    return out;
}

async function refreshDispatchProof(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob, current: () => boolean) {
    const waiting = { phase: 'checking' as const, confirmationToken: '', message: '⏳ កំពុងផ្ទៀងស្ថានភាពចែកចាយឡើងវិញ' };
    const retryAfter = value.job.dispatchRefreshRetryAfter || 0;
    const due = pendingDeadline(retryAfter, Date.now(), DISPATCH_REFRESH_GAP_MS) ? Date.now() + 15000 : 0;
    await updateJob(op, value, { dispatchRefreshRetryAfter: Date.now() + DISPATCH_REFRESH_GAP_MS }, 0, value.row.leaseUntil);
    let status;
    try { status = await request(op, { stage: 'status', barcode: value.job.code, requestId: value.job.requestId }, current); } catch (e) { quietFailure('palm-sign-outbox', e); }
    if (!op.current()) return;
    const proof = freshDispatchProof(status, value.job);
    if (proof) { await updateJob(op, value, { ...waiting, dispatchProof: proof }, due); return; }
    if (status?.res?.ok === true && status.body?.success === true && status.body.stage === 'status' && status.body.barcode === value.job.code
        && status.body.ztoClosed === false && status.body.dispatched === false) {
        await updateJob(op, value, { phase: 'action', continueRequested: false, confirmationToken: '', message: '⚠️ ZTO មិនទាន់បង្ហាញការចែកចាយកញ្ចប់នេះ។ មិនផ្ញើចែកចាយ ឬ Sign ស្ទួន; រូបនៅរក្សាទុក។' });
        return;
    }
    await updateJob(op, value, waiting, Date.now() + 15000);
}

export async function processJob(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob) {
    const { job } = value;
    if (!op.current() || job.recovery || job.phase === 'action' || job.verificationRequired || waiting(value.row, Date.now(), value.job)) return;
    if (!sameConnection(job, op)) return;
    const lease = { ...value.row, revision: value.row.revision + 1, leaseUntil: Date.now() + SIGN_OUTBOX_LEASE_MS };
    if (!await replaceSignJob(value.row, lease, op.current)) return;
    value.row = lease;
    try {
        const item = dataState.scanHistory.find((v) => v.id === job.itemId);
        const barcode = item?.barcodes?.find((b) => b.code === job.code);
        if (rowOperationActive(item)) {
            await updateJob(op, value, { message: '⏳ កញ្ចប់នេះកំពុងរង់ចាំផ្ទៀងប្រតិបត្តិការ; ការងារ Sign និងរូបដើមនៅរក្សាទុក។' }, Date.now() + 10000);
            return;
        }
        if (!barcode && await checkTrashedParent(op, value)) return;
        if (!job.readOnlyProbe && photoGraceEnded(job, Date.now())) { await holdUnverifiedPhoto(op, value); return; }
        if (!barcode) {
            await updateJob(op, value, { message: '⏳ រង់ចាំផ្ទៀងកញ្ចប់ក្នុង ZoeW' }, Date.now() + 10000);
            return;
        }
        const parcelCurrent = () => {
            const currentItem = dataState.scanHistory.find((row) => row.id === job.itemId);
            const currentBarcode = currentItem?.barcodes?.find((entry) => entry.code === job.code);
            return op.current() && !!currentBarcode && barcodeSignIdentity(currentItem, currentBarcode) === job.parcelIdentity;
        };
        const sendCurrent = () => parcelCurrent() && !rowOperationActive(dataState.scanHistory.find((row) => row.id === job.itemId));
        if (barcodeSignIdentity(item, barcode) !== job.parcelIdentity) {
            await updateJob(op, value, { phase: 'action', message: '⚠️ កញ្ចប់នេះត្រូវបានស្តារ ឬបញ្ចូលឡើងវិញ។ សូមពិនិត្យការងារ Sign ដើមក្នុង ZTO។', confirmationToken: '', warningToken: '' });
            return;
        }
        if (job.cancelRequested === true && !job.readOnlyProbe) { await cancelJob(op, value); return; }
        if (job.phase === 'confirmed' && job.photoVerified) { await finishLocal(op, value); return; }
        if (job.everReserved && (!job.reservationOwner || !job.reservationToken)) {
            await updateJob(op, value, { phase: 'action', message: '⚠️ ភស្តុតាងកក់ការងារ Sign មិនពេញលេញ។ រូបនៅរក្សាទុក; សូមពិនិត្យការងារដើម។' });
            return;
        }
        let out;
        if (job.continueRequested === true) {
            if (job.continuationAllowed !== true || job.readOnlyProbe === true) {
                await updateJob(op, value, { phase: 'action', continueRequested: false, message: '⚠️ មិនមានភស្តុតាងសម្រាប់បន្ត Sign។ រូបដើមនៅរក្សាទុក។' });
                return;
            }
            out = await refreshBeforeWrite(op, value, 'receipt-prewrite-refresh', sendCurrent);
            if (!out) return;
        } else {
            if (job.phase === 'queued') await updateJob(op, value, { phase: 'checking' }, 0, lease.leaseUntil);
            const statusBody = { stage: 'receipt-status', barcode: job.code, requestId: job.requestId, photoProtocol: PHOTO_PROTOCOL, originalSHA256: value.job.originalSHA256,
                reservationProtocol: job.reservationProtocol, originalFingerprint: job.originalFingerprint,
                reservationOwner: job.reservationOwner, reservationToken: job.reservationToken, confirmationToken: job.confirmationToken || undefined,
                refreshRequestId: job.refreshStage ? job.refreshRequestId : undefined };
            out = await request(op, statusBody, sendCurrent);
            if (!op.current()) return;
            if (out.body?.warningRefreshed || out.body?.refreshRequestId) {
                out = await applyRefreshDecision(op, value, out);
                if (!out) return;
            }
            if (warningRefreshRequired(out, value.job)) {
                out = await refreshBeforeWrite(op, value, 'receipt-warning-refresh', sendCurrent);
                if (!out) return;
            }
            if (out.body?.code === 'ZTO_PALM_SIGN_PHOTO_BIND_REQUIRED' && out.body.barcode === job.code && !pendingDeadline(value.job.photoBindRetryAfter || 0, Date.now(), 300000)) {
                await updateJob(op, value, { photoBindRetryAfter: Date.now() + 300000 }, 0, lease.leaseUntil);
                out = await request(op, { ...statusBody, photo: job.photo, signMan: job.signMan }, sendCurrent);
                if (!op.current()) return;
            }
        }
        if (reservationReady(out, value.job)) {
            await updateJob(op, value, { reservationOwner: out.body.reservationOwner, reservationToken: out.body.reservationToken, everReserved: true }, 0, lease.leaseUntil);
            if (value.job.readOnlyProbe === true) {
                await updateJob(op, value, { phase: 'action', message: 'ℹ️ បានពិនិត្យសិទ្ធិសំណើ។ ការផ្ទៀងនេះមិនផ្ញើរូប ឬ Sign ឡើងវិញទេ; រូបដើមនៅរក្សាទុក។' });
                return;
            }
            out = null;
        }
        if (!out) {
            if (!dataState.scanHistory.some((item) => item.id === job.itemId && item.barcodes?.some((b) => b.code === job.code))) {
                if (await checkTrashedParent(op, value)) return;
                await updateJob(op, value, { message: '⏳ រង់ចាំផ្ទៀងកញ្ចប់ក្នុង ZoeW' }, Date.now() + 10000);
                return;
            }
            await updateJob(op, value, { phase: 'checking', attempts: value.job.attempts + 1 }, 0, lease.leaseUntil);
            if (!op.current()) return;
            const send = value.job;
            const current = () => {
                if (!op.current()) return false;
                const currentItem = dataState.scanHistory.find((row) => row.id === send.itemId);
                const currentBarcode = currentItem?.barcodes?.find((entry) => entry.code === send.code);
                return !!currentBarcode && !rowOperationActive(currentItem) && barcodeSignIdentity(currentItem, currentBarcode) === send.parcelIdentity;
            };
            if (!current()) return;
            const body = { reservationProtocol: send.reservationProtocol, originalFingerprint: send.originalFingerprint, reservationOwner: send.reservationOwner, reservationToken: send.reservationToken,
                photoProtocol: PHOTO_PROTOCOL, originalSHA256: send.originalSHA256, barcode: send.code, requestId: send.requestId, stage: 'receipt', signMan: send.signMan, photo: send.photo,
                dispatchProof: send.dispatchProof, confirmationToken: send.confirmationToken || undefined, background: true };
            out = send.autoConfirm === true
                ? await requestPalmSignWithConfirmation((input) => request(op, input, current), body, parcelCurrent, async (confirmation) => {
                    await updateJob(op, value, { confirmationToken: confirmation.token, warningToken: '', refreshRequestId: crypto.randomUUID(), refreshStage: undefined, warningRefreshRetryAfter: 0 }, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
                })
                : await request(op, body, current);
        }
        if (!op.current()) return;
        const refused = (code: unknown, reason?: unknown) => reportPalmSignRefusal({ stage: 'receipt', code, reason, status: out.res?.status, attempts: value.job.attempts,
            queuedMs: value.job.signQueuedAt ? getServerNow() - value.job.signQueuedAt : undefined });
        if (manualReview(out, value.job)) {
            refused(out.body.code, out.body.reason);
            await updateJob(op, value, { phase: 'action', continueRequested: false, continuationAllowed: out.body.reason === 'blocked' && out.body.continuationAllowed === true && out.body.reservationOwner === value.job.reservationOwner,
                manualReviewReason: out.body.reason, message: manualReviewMessage(out.body.reason) });
        } else if (scanConfirmed(out, job.code, job.requestId)) {
            if (!palmPhotoConfirmed(out, value.job)) {
                const check: SignRecoveryCheck = { at: Date.now(), signed: true, photoVerified: false, statusChecked: true, statusUnavailable: true };
                try {
                    const status = await request(op, { stage: 'status', barcode: job.code, requestId: job.requestId }, parcelCurrent);
                    applyFreshSignStatus(check, status, job);
                    if (parcelCurrent() && await retainSignedJob(op, value, check)) return;
                } catch (e) { quietFailure('palm-sign-outbox', e); }
                if (!parcelCurrent()) return;
                await updateJob(op, value, { recoveryCheck: check }, 0, value.row.leaseUntil);
            }
            const grace = palmPhotoConfirmed(out, value.job) ? {} : { photoGraceStartedAt: value.job.photoGraceStartedAt ?? Date.now(),
                photoGraceLastObservedAt: Math.max(value.job.photoGraceLastObservedAt || 0, Date.now()),
                photoGraceChecks: Math.min(PHOTO_GRACE_CHECKS, (value.job.photoGraceChecks || 0) + (value.job.readOnlyProbe ? 0 : 1)) };
            receiptConfirmedAt.set(value.row.id, Date.now());
            await updateJob(op, value, { ...grace, phase: 'confirmed', scanCompleted: true, photoVerified: palmPhotoConfirmed(out, value.job), message: '✅ Sign រួច · ⏳ កំពុងផ្ទៀងរូបដើម និងរក្សាទុកក្នុង ZoeW', confirmationToken: '', warningToken: '' }, 0, value.row.leaseUntil);
            await finishLocal(op, value);
        } else if (out.body?.code === 'ZTO_PALM_SIGN_REPORTED_REJECTED' && out.body.barcode === job.code && out.body.verificationRequired === true) {
            refused(out.body.code);
            await updateJob(op, value, { phase: 'action', verificationRequired: true, message: failureMessage(out.body.code, out.body.reason, op.cfg), confirmationToken: '', warningToken: '' });
        } else if (warningOf(out, job.code)) {
            await updateJob(op, value, { phase: 'action', message: out.body.message, confirmationToken: '', warningToken: out.body.confirmationToken });
            showToast('⚠️ ' + job.code + ' · សូមបើកបញ្ជី Sign ដើម្បីបញ្ជាក់សារ ZTO');
        } else if (out.body?.code === 'ZTO_PALM_DISPATCH_REQUIRED') {
            await refreshDispatchProof(op, value, parcelCurrent);
        } else if (out.body?.code === 'ZTO_PALM_SIGN_RETRY_LATER' && out.body.barcode === job.code && out.body.retryable === true) {
            await updateJob(op, value, { phase: 'checking', message: '⏳ ZTO ឆ្លើយយឺត · Sign មិនទាន់ផ្ញើ · App ផ្ញើម្ដងទៀតដោយស្វ័យប្រវត្តិ; រូបនៅរក្សាទុក' }, Date.now() + 15000);
        } else if (out.body?.uncertain || !out.body?.code || out.res.status >= 500 && out.body?.code !== 'ZTO_PALM_SIGN_PHOTO_REJECTED') {
            await waitForPhoto(op, value, value.job.scanCompleted ? '✅ Sign រួច · ⏳ មិនទាន់ផ្ទៀងរូបដើម; រូបនៅរក្សាទុក' : palmKeyRefused(out) ? '⚠️ ' + PALM_KEY_REFUSED_TEXT : '⏳ រង់ចាំផ្ទៀង ZTO · មិនទាន់បញ្ជាក់ Sign');
        } else {
            const code = out.body.code;
            refused(code, out.body.reason);
            const message = code === 'ZTO_PALM_SIGN_CHECK_REJECTED' && typeof out.body.message === 'string' && out.body.message.length <= 4000
                ? out.body.message : failureMessage(code, out.body.reason, op.cfg);
            await updateJob(op, value, { phase: 'action', message, warningToken: '', confirmationToken: '' });
            if (code === 'ZTO_AUTH_EXPIRED' || code === 'ZTO_PALM_RELOGIN_REQUIRED') noteZtoPalmSessionRejected(op.cfg);
        }
    } catch (_) {
        if (op.current()) {
            try { await waitForPhoto(op, value, '⏳ បណ្ដាញ ឬការរក្សាទុកមិនទាន់បញ្ជាក់ · ការងារនៅរង់ចាំ'); } catch (e) { quietFailure('palm-sign-outbox', e); }
        }
    }
}
