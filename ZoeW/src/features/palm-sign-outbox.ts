import { getServerNow } from '../core/clock';
import { palmOriginalFingerprint, PALM_PHOTO_PROTOCOL as PHOTO_PROTOCOL, palmOriginalPhotoHash, palmPhotoConfirmed, palmKeyRefused } from '../services/palm-sign-transport';
import { firebaseState, securityState } from '../core/state';
import { listSignJobs, openSignJob, PALM_RESERVATION_PROTOCOL, replaceSignJob, SIGN_OUTBOX_LEASE_MS, signOutboxActivity, type SignJob, type SignRecoveryCheck, type StoredSignJob } from '../services/palm-sign-outbox-store';
import type { LifecycleScope } from '../platform/lifecycle-scope';
import { askInApp } from '../ui/ask';
import { showToast } from '../ui/toast';
import { requestPinBeforeConfig } from './pin';
import { quietFailure, quietly } from '../core/quiet';
import { applyFreshSignStatus, manualReview, matchingTrash, originalParcelIsOpen, previousSignCheck, recoveryMessage, recoveryParentCurrent, reservationBinding, reservationReady, restartBinding, restartEligible, sameConnection, signJobShapeError, signedEvidence, signedStatusTime } from './palm-sign-rules';
import { bindPalmSignLifecycle, connectionView, context, endInterruptedLease, localContext, readyContext, request, retainSignedJob, updateJob } from './palm-sign-context';
import { activeJobs, busyActions, palmSignOutboxState, publish, readJobs, refreshPalmSignQueue } from './palm-sign-queue-view';
import { runPalmSignOutbox } from './palm-sign-runner';
import { finishLocal, pendingDeadline } from './palm-sign-steps';
import type { ConnectionView } from './palm-sign-context';

export { SIGN_BACKGROUND_MAX_MS, bindPalmSignLifecycle, canQueuePalmSign } from './palm-sign-context';
export { palmSignOutboxState, refreshPalmSignQueue } from './palm-sign-queue-view';
export type { SignQueueView } from './palm-sign-queue-view';
export { persistPalmSignJob, runPalmSignOutbox } from './palm-sign-runner';

async function deleteQueuedSign(id: string) {
    const local = localContext();
    if (!local || busyActions.has(id) || activeJobs.has(id)) return;
    busyActions.add(id);
    let value: StoredSignJob | undefined;
    try {
        const op = await connectionView(local);
        value = (await readJobs(op)).jobs.find(entry => entry.row.id === id);
        if (!value || !op.current() || activeJobs.has(id)
            || pendingDeadline(value.row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS)) return;
        if (!await askInApp('លុបការងារ Sign ' + value.job.code + ' អចិន្ត្រៃយ៍?\nរូបដើម និងប្រវត្តិការងារក្នុងឧបករណ៍នេះនឹងបាត់ គ្មាន Undo។ កំណត់ត្រាកញ្ចប់ លុយ និង ZTO មិនលុប។ សំណើដែលបានផ្ញើទៅ Server មិនត្រូវបានបោះបង់ដោយការលុបនេះទេ ហើយអាចនៅតែត្រូវផ្ទៀងមុន Sign ថ្មី។', '🗑️ លុបអចិន្ត្រៃយ៍', () => op.current() && !activeJobs.has(id))) return;
        const remote = await readyContext();
        let cancelled = false;
        if (remote && sameConnection(value.job, remote) && navigator.onLine !== false) {
            await updateJob(op, value, {}, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
            try {
                const job = value.job;
                const statusBody = { stage: 'receipt-status', barcode: job.code, requestId: job.requestId, photoProtocol: PHOTO_PROTOCOL,
                    originalSHA256: job.originalSHA256, reservationProtocol: job.reservationProtocol, originalFingerprint: job.originalFingerprint,
                    reservationOwner: job.reservationOwner, reservationToken: job.reservationToken,
                    confirmationToken: job.warningToken || job.confirmationToken || undefined };
                const status = await request(remote, statusBody);
                const blocked = manualReview(status, job) && status.body.reason === 'blocked'
                    && status.body.reservationOwner === job.reservationOwner;
                const original = { ...statusBody, stage: 'receipt' };
                const capability = ![200, 409].includes(status.res.status)
                    || status.body?.code === 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED' && !blocked ? null
                    : reservationBinding(status.body, job) ? status.body
                        : blocked && reservationBinding(original, job) ? original : null;
                if (remote.current() && capability) {
                    await updateJob(op, value, {}, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
                    const result = await request(remote, { ...statusBody, stage: 'receipt-cancel', reservationOwner: capability.reservationOwner,
                        reservationToken: capability.reservationToken });
                    cancelled = result.res.ok && result.body?.success === true && result.body.cancelled === true
                        && result.body.stage === 'receipt-cancel' && result.body.barcode === job.code && result.body.requestId === job.requestId
                        && result.body.photoProtocol === PHOTO_PROTOCOL && result.body.originalSHA256 === job.originalSHA256
                        && result.body.originalFingerprint === job.originalFingerprint && result.body.reservationProtocol === job.reservationProtocol
                        && result.body.reservationOwner === capability.reservationOwner && result.body.reservationToken === capability.reservationToken;
                }
            } catch (e) { quietFailure('palm-sign-outbox', e); }
        }
        if (await replaceSignJob(value.row, null, () => op.current() && !activeJobs.has(id))) {
            showToast(cancelled ? '✅ លុបការងារ និងរូបដើមរួច។ Server បានបោះបង់សំណើមិនទាន់ផ្ញើ។'
                : '✅ លុបការងារ និងរូបក្នុងឧបករណ៍រួច។ សំណើចាស់នៅ Server អាចត្រូវផ្ទៀងមុន Sign ថ្មី។');
        }
    } catch {
        if (local.current()) showToast('⚠️ លុបមិនបាន។ ការងារនៅដដែល សូមសាកម្ដងទៀត។');
    } finally {
        busyActions.delete(id);
        endInterruptedLease(local, value);
        if (local.current()) await connectionView(local).then(publish).catch(quietly('palm-sign-outbox'));
    }
}

async function archiveQueuedSign(id: string) {
    const op = localContext();
    if (!op || busyActions.has(id) || activeJobs.has(id)) return;
    busyActions.add(id);
    try {
        const value = (await readJobs(op)).jobs.find(entry => entry.row.id === id);
        if (!value || value.job.recovery || !op.current() || activeJobs.has(id)) return;
        if (pendingDeadline(value.row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS)) { showToast('⏳ សំណើមុននៅរង់ចាំផ្ទៀងថាចប់។ មិនផ្លាស់ការងារកំពុងដំណើរការ; រូបដើមនៅរក្សាទុក។'); return; }
        const check: SignRecoveryCheck = { at: Date.now(), signed: signedEvidence(value.job) ? true : value.job.recoveryCheck?.signed,
            photoVerified: value.job.photoVerified === true, reason: value.job.manualReviewReason };
        await updateJob(op, value, { recovery: { archivedAt: Date.now(), previousPhase: value.job.phase, previousMessage: value.job.message },
            recoveryCheck: check, phase: 'action', readOnlyProbe: true, continueRequested: false, continuationAllowed: false, message: recoveryMessage(check) });
    } catch {
        if (op.current()) showToast('⚠️ ផ្លាស់ទៅការងារត្រូវសង្គ្រោះមិនបាន។ រូប និងការងារដើមនៅដដែល។');
    } finally {
        busyActions.delete(id);
        if (op.current()) await connectionView(op).then(publish).catch(quietly('palm-sign-outbox'));
    }
}

async function inspectRecovery(op: NonNullable<ReturnType<typeof context>>, value: StoredSignJob, seen?: { signedAt?: string | undefined }) {
    const job = value.job;
    const check = previousSignCheck(job);
    const actualHash = await palmOriginalPhotoHash(job.photo);
    if (actualHash !== job.originalSHA256 || await palmOriginalFingerprint(job.code, job.requestId, job.signMan, job.photo) !== job.originalFingerprint) {
        check.reason = 'reservation_conflict';
        return check;
    }
    const body = { stage: 'receipt-status', barcode: job.code, requestId: job.requestId, photoProtocol: PHOTO_PROTOCOL, originalSHA256: actualHash,
        reservationProtocol: job.reservationProtocol, originalFingerprint: job.originalFingerprint, reservationOwner: job.reservationOwner,
        reservationToken: job.reservationToken, confirmationToken: job.confirmationToken || job.warningToken || undefined };
    let out = await request(op, body);
    if (!op.current()) return check;
    if (out.body?.code === 'ZTO_PALM_SIGN_PHOTO_BIND_REQUIRED' && out.body.barcode === job.code && out.body.requestId === job.requestId) {
        out = await request(op, { ...body, photo: job.photo, signMan: job.signMan });
        if (!op.current()) return check;
    }
    check.photoVerified = check.photoVerified || palmPhotoConfirmed(out, value.job);
    if (out.body?.barcode === job.code && out.body?.ztoClosed === true) check.signed = true;
    else if (out.res.ok && out.body?.success === true && out.body?.barcode === job.code && out.body?.ztoClosed === false && check.signed !== true) check.signed = false;
    try {
        const status = await request(op, { stage: 'status', barcode: job.code, requestId: job.requestId });
        if (op.current()) applyFreshSignStatus(check, status, job);
        if (seen && op.current()) seen.signedAt = signedStatusTime(status, job);
    } catch (e) { quietFailure('palm-sign-outbox', e); }
    if (!op.current()) return check;
    check.reason = manualReview(out, value.job) ? out.body.reason : out.body?.requestId && out.body.requestId !== job.requestId ? 'different_request'
        : palmKeyRefused(out) ? 'key_refused' : out.res.status >= 500 || !out.res.ok && !out.body?.code ? 'server_unavailable' : check.photoVerified ? undefined : 'photo_unverified';
    const heldOwner = !job.everReserved || !!job.reservationOwner && !!job.reservationToken;
    const ready = reservationReady(out, value.job);
    const blocked = manualReview(out, value.job) && out.body.reason === 'blocked' && out.body.continuationAllowed === true && reservationBinding(out.body, value.job);
    if ((ready || blocked) && !recoveryParentCurrent(value.job)) check.reason = 'parent_unavailable';
    if (heldOwner && !check.statusUnavailable && check.signed === false && !signedEvidence(value.job) && !job.verificationRequired && !job.cancelRequested && !job.refreshStage
        && recoveryParentCurrent(value.job) && (ready || blocked)) {
        await updateJob(op, value, { reservationOwner: out.body.reservationOwner, reservationToken: out.body.reservationToken, everReserved: true }, 0, value.row.leaseUntil);
        check.continuation = blocked ? 'blocked' : 'reserved'; check.reason = undefined;
    }
    return check;
}

async function recoverQueuedSign(id: string, resume: boolean) {
    const op = await readyContext();
    if (!op || busyActions.has(id) || activeJobs.has(id)) return;
    busyActions.add(id);
    let value: StoredSignJob | undefined;
    let start = false;
    try {
        value = (await readJobs(op)).jobs.find(entry => entry.row.id === id);
        if (!value?.job.recovery || value.job.restartIntent?.pending || !op.current() || !sameConnection(value.job, op) || activeJobs.has(id)
            || pendingDeadline(value.row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS)) return;
        await updateJob(op, value, { phase: 'action', readOnlyProbe: true, continueRequested: false, continuationAllowed: false,
            recoveryCheck: previousSignCheck(value.job),
            message: '⏳ កំពុងផ្ទៀងស្ថានភាព និងសិទ្ធិសំណើដើម; មិនផ្ញើ Sign។' }, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
        const seen: { signedAt?: string } = {};
        const check = await inspectRecovery(op, value, seen);
        if (!op.current()) return;
        if (check.photoVerified && check.signedStatusVerified
            && (!value.job.photoVerified && originalParcelIsOpen(value.job)
                || value.job.photoVerified && value.job.scanCompleted && !value.job.signedCleanupConfirmed)) {
            await updateJob(op, value, { photoVerified: true, scanCompleted: true, recoveryCheck: check,
                recovery: { ...value.job.recovery, dismissed: false }, signedCleanupConfirmed: false, signedCleanupAt: undefined,
                message: '✅ Sign និងរូបដើមបានផ្ទៀង · ⏳ រង់ចាំរក្សាទុកក្នុង ZoeW' }, 0, value.row.leaseUntil);
            await finishLocal(op, value, seen);
            return;
        }
        if (await retainSignedJob(op, value, check)) return;
        if (!check.statusUnavailable && check.signed === false) await updateJob(op, value, { signedCleanupConfirmed: false, signedCleanupAt: undefined, signedVerifiedAt: undefined }, 0, value.row.leaseUntil);
        if (resume && check.continuation && check.signed === false && !signedEvidence(value.job) && recoveryParentCurrent(value.job)) {
            const blocked = check.continuation === 'blocked' || !!value.job.restartHistory?.length && !value.job.dispatchProof;
            await updateJob(op, value, { recoveryHistory: [...(value.job.recoveryHistory || []), { ...value.job.recovery, resumedAt: Date.now() }],
                recovery: undefined, userRetryAt: getServerNow(), recoveryCheck: { ...check, continuation: undefined }, phase: 'checking', readOnlyProbe: false, autoConfirm: false,
                continuationAllowed: blocked, continueRequested: blocked, refreshRequestId: blocked ? crypto.randomUUID() : undefined,
                refreshStage: blocked ? 'receipt-prewrite-refresh' : undefined, warningRefreshRetryAfter: 0, confirmationToken: '', warningToken: '',
                message: '⏳ កំពុងបន្តការផ្ញើដើមតាមការស្នើរបស់អ្នក; រូបដើមនៅរក្សាទុក។' });
            start = true;
        } else await updateJob(op, value, { recoveryCheck: check, message: recoveryMessage(check) });
    } catch {
        if (value && op.current()) {
            const check: SignRecoveryCheck = { ...previousSignCheck(value.job), reason: 'server_unavailable' };
            try { await updateJob(op, value, { phase: 'action', recoveryCheck: check, message: recoveryMessage(check) }); } catch (e) { quietFailure('palm-sign-outbox', e); }
        }
    } finally {
        busyActions.delete(id);
        endInterruptedLease(op, value);
        if (op.current()) await publish(op).catch(quietly('palm-sign-outbox'));
    }
    if (start) void runPalmSignOutbox();
}

async function restartQueuedSign(id: string) {
    const session = await readyContext();
    if (!session || navigator.onLine === false || busyActions.has(id) || activeJobs.has(id)) return;
    busyActions.add(id);
    let value: StoredSignJob | undefined;
    try {
        value = (await readJobs(session)).jobs.find(entry => entry.row.id === id);
        if (!value || !session.current() || !sameConnection(value.job, session) || !restartEligible(value.job)
            || pendingDeadline(value.row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS)) return;
        const original = value.job;
        const op = { ...session, current: () => session.current() && recoveryParentCurrent(original) && !signedEvidence(original) };
        const actualHash = await palmOriginalPhotoHash(original.photo);
        if (!op.current() || original.originalSHA256 !== actualHash) return;
        const nextId = original.restartIntent?.requestId || crypto.randomUUID();
        const fingerprint = await palmOriginalFingerprint(original.code, nextId, original.signMan, original.photo);
        if (original.restartIntent && original.restartIntent.originalFingerprint !== fingerprint) return;
        await updateJob(op, value, { originalSHA256: actualHash,
            restartIntent: original.restartIntent || { requestId: nextId, originalFingerprint: fingerprint, pending: false },
            phase: 'action', readOnlyProbe: true, continueRequested: false, continuationAllowed: false,
            message: '⏳ កំពុងពិនិត្យផ្លូវចាប់ផ្ដើមថ្មី; មិនផ្ញើរូប ឬ Sign។' }, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
        await publish(op);
        const body = { barcode: original.code, requestId: nextId, restartFromRequestId: original.requestId,
            photoProtocol: PHOTO_PROTOCOL, originalSHA256: actualHash, reservationProtocol: PALM_RESERVATION_PROTOCOL, originalFingerprint: fingerprint };
        let out = await request(op, { ...body, stage: 'receipt-restart-check' }, op.current);
        if (!op.current()) return;
        const challenge = out.res.status === 409 && out.body?.code === 'ZTO_PALM_SIGN_RESTART_CONFIRM_REQUIRED'
            && out.body.stage === 'receipt-restart-check' && restartBinding(out.body, value.job)
            && typeof out.body.restartToken === 'string' && out.body.restartToken.length > 0 && out.body.restartToken.length <= 8192
            && Number.isFinite(out.body.expiresAt) && out.body.expiresAt > getServerNow();
        if (challenge) {
            await updateJob(op, value, {}, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
            if (!await askInApp('ចាប់ផ្ដើម Sign ថ្មីសម្រាប់ ' + original.code + '?\nរូប ឬសំណើមុនអាចបានទៅដល់ ZTO ឬមកដល់យឺត។ សូមផ្ទៀងក្នុង ZTO មុនបញ្ជាក់ ព្រោះការបន្តអាចផ្ញើស្ទួន។ រូបដើមនៅរក្សាទុក។\nជំហាននេះមិនផ្ញើរូប ឬ Sign ទេ។ ក្រោយចាប់ផ្ដើមថ្មី អ្នកត្រូវពិនិត្យរូប ឈ្មោះអ្នកទទួល ហើយចុចបន្តដោយចេតនា។', '✍️ ចាប់ផ្ដើមថ្មី', op.current)) {
                await updateJob(op, value, { restartIntent: original.restartIntent?.pending ? original.restartIntent : undefined, message: original.message });
                return;
            }
            await updateJob(op, value, { restartIntent: { ...value.job.restartIntent as NonNullable<SignJob['restartIntent']>, pending: true } }, 0, Date.now() + SIGN_OUTBOX_LEASE_MS);
            out = await request(op, { ...body, stage: 'receipt-restart-confirm', restartToken: out.body.restartToken, restartConsent: true }, op.current);
            if (!op.current()) return;
        }
        const successor = { ...value.job, requestId: nextId, reservationProtocol: PALM_RESERVATION_PROTOCOL,
            originalFingerprint: fingerprint, reservationOwner: undefined, reservationToken: undefined };
        if (restartBinding(out.body, value.job) && out.body.restarted === true && reservationReady(out, successor)) {
            await updateJob(op, value, { requestId: nextId, originalFingerprint: fingerprint, reservationProtocol: PALM_RESERVATION_PROTOCOL,
                reservationOwner: out.body.reservationOwner, reservationToken: out.body.reservationToken, everReserved: true,
                restartHistory: [...(original.restartHistory || []).slice(-4), { requestId: original.requestId, originalFingerprint: original.originalFingerprint, reservationOwner: original.reservationOwner, at: Date.now() }],
                restartIntent: undefined, recovery: original.recovery || { archivedAt: Date.now(), previousPhase: original.phase, previousMessage: original.message },
                recoveryCheck: { at: Date.now(), signed: false, photoVerified: false, continuation: 'reserved', statusChecked: true, statusUnavailable: false },
                phase: 'action', readOnlyProbe: true, autoConfirm: false, verificationRequired: false, continuationAllowed: false, continueRequested: false,
                manualReviewReason: undefined, confirmationToken: '', warningToken: '', dispatchProof: '', attempts: 0,
                scanCompleted: false, photoVerified: false, signedCleanupConfirmed: false, signedCleanupAt: undefined, signedVerifiedAt: undefined,
                message: '✅ ចាប់ផ្ដើមការងារថ្មីរួច; មិនទាន់ផ្ញើរូប ឬ Sign។ សូមពិនិត្យរូបដើម និងឈ្មោះអ្នកទទួល រួចចុចបន្តដោយចេតនា។' });
        } else {
            const bound = out.res.status === 409 && restartBinding(out.body, value.job);
            const wait = bound && out.body.code === 'ZTO_PALM_SIGN_RESTART_WAIT';
            const minutes = Number.isFinite(out.body?.retryAfterMs) && out.body.retryAfterMs > 0
                ? Math.min(15, Math.ceil(out.body.retryAfterMs / 60000)) : 0;
            const reasons: Record<string, string> = {
                signed: 'ZTO បង្ហាញថា Sign រួច។ សូមចុចពិនិត្យស្ថានភាពធម្មតាឡើងវិញ; មិនចាប់ផ្ដើម Sign ថ្មី។',
                ineligible: 'កញ្ចប់មិនត្រូវលក្ខខណ្ឌចាប់ផ្ដើមថ្មី។ សូមពិនិត្យស្ថានភាពក្នុង ZTO។',
                active: 'សំណើមុនកំពុងដំណើរការ។ សូមរង់ចាំ ហើយពិនិត្យម្ដងទៀត។',
                conflict: 'សំណើលើ Server បានផ្លាស់ប្តូរ។ សូមពិនិត្យការចាប់ផ្ដើមថ្មីម្ដងទៀត។',
                not_restartable: 'ស្ថានភាពសំណើមុនមិនអនុញ្ញាតឱ្យចាប់ផ្ដើមថ្មី។ សូមពិនិត្យក្នុង ZTO។',
                missing_journal: 'Server មិនរកឃើញកំណត់ត្រាសំណើមុន។ សូមពិនិត្យស្ថានភាពឡើងវិញ។'
            };
            const reason = bound && out.body.code === 'ZTO_PALM_SIGN_RESTART_BLOCKED' ? reasons[out.body.reason] : '';
            await updateJob(op, value, { message: wait ? '⏳ Server កំណត់ឱ្យរង់ចាំ' + (minutes ? ' ប្រហែល ' + minutes + ' នាទី' : '') + '។ សូមពិនិត្យការចាប់ផ្ដើមថ្មីម្ដងទៀតពេលក្រោយ; មិនផ្ញើ Sign។'
                : '⚠️ ' + (reason || 'មិនទាន់បញ្ជាក់ការចាប់ផ្ដើមថ្មីបាន។ សូមពិនិត្យម្ដងទៀត។') + ' មិនសាកបញ្ជាក់ឡើងវិញដោយស្វ័យប្រវត្តិ។ រូបដើមនៅរក្សាទុក។' });
        }
    } catch {
        if (value && session.current()) {
            try { await updateJob(session, value, { phase: 'action', readOnlyProbe: true, message: '⚠️ មិនទាន់ដឹងលទ្ធផលចាប់ផ្ដើមថ្មី។ សូមចុចពិនិត្យការចាប់ផ្ដើមថ្មី; មិនផ្ញើរូប ឬ Sign ស្ទួន។ រូបដើមនៅរក្សាទុក។' }); } catch (e) { quietFailure('palm-sign-outbox', e); }
        }
    } finally {
        busyActions.delete(id);
        endInterruptedLease(session, value);
        if (session.current()) await publish(session).catch(quietly('palm-sign-outbox'));
    }
}

async function setRetainedVisibility(id: string, dismissed: boolean) {
    const op = localContext();
    if (!op || busyActions.has(id) || activeJobs.has(id)) return;
    busyActions.add(id);
    try {
        const value = (await readJobs(op)).jobs.find(entry => entry.row.id === id);
        if (!value?.job.recovery || !op.current() || activeJobs.has(id) || pendingDeadline(value.row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS)) return;
        await updateJob(op, value, { recovery: { ...value.job.recovery, dismissed } });
    } catch {
        if (op.current()) showToast('⚠️ ប្ដូរបញ្ជីមិនបាន។ រូប និងការងារដើមនៅដដែល។');
    } finally {
        busyActions.delete(id);
        if (op.current()) await connectionView(op).then(publish).catch(quietly('palm-sign-outbox'));
    }
}

export async function actOnQueuedSign(id: string, action: 'approve' | 'cancel' | 'retry' | 'continue' | 'archive' | 'recover' | 'resume' | 'dismiss' | 'show' | 'delete' | 'restart') {
    if (action === 'restart') return restartQueuedSign(id);
    if (action === 'delete') return deleteQueuedSign(id);
    if (action === 'dismiss' || action === 'show') return setRetainedVisibility(id, action === 'dismiss');
    if (action === 'archive') return archiveQueuedSign(id);
    if (action === 'recover' || action === 'resume') return recoverQueuedSign(id, action === 'resume');
    const op = await readyContext();
    if (!op || busyActions.has(id)) return;
    busyActions.add(id);
    try {
        const value = (await readJobs(op)).jobs.find((v) => v.row.id === id);
        if (!value || value.job.restartIntent?.pending || value.job.recovery || value.job.verificationRequired || !op.current() || pendingDeadline(value.row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS) || !sameConnection(value.job, op) || value.job.phase !== 'action') return;
        if (matchingTrash(value.job) && action !== 'retry') {
            await updateJob(op, value, { phase: 'action', manualReviewReason: 'parent_in_trash', readOnlyProbe: true,
                continuationAllowed: false, continueRequested: false, message: '⚠️ កញ្ចប់ដើមបង្ហាញក្នុងធុងសំរាម។ សូមរក្សាទុករូបដើម ហើយពិនិត្យស្ថានភាពដោយមិនផ្ញើ Sign។' });
            return;
        }
        if (value.job.manualReviewReason === 'parent_in_trash' && action !== 'retry') return;
        if (action === 'cancel') {
            if (value.job.warningToken) {
                if (!await askInApp('បោះបង់ការងារដែលមិនទាន់ផ្ញើ និងលុបរូបដើមក្នុងឧបករណ៍?\n\nសូមប្រើ «រក្សាទុករូបដើម» មុនបញ្ជាក់ បើអ្នកចង់រក្សាច្បាប់ចម្លង។ រូបនឹងត្រូវលុបតែក្រោយ Server បញ្ជាក់ថាការងារមិនទាន់ផ្ញើ និងបានបោះបង់។', '🗑️ បោះបង់ការងារ', op.current)) return;
                await updateJob(op, value, { cancelRequested: true, cancelConfirmationToken: value.job.warningToken, phase: 'checking',
                    photoPollStep: 0, photoPollDelay: undefined, message: '⏳ កំពុងបញ្ជាក់ការបោះបង់; រូបដើមនៅរក្សាទុក។' });
            }
        } else if (action === 'continue') {
            if (value.job.continuationAllowed !== true || value.job.warningToken || value.job.refreshStage) return;
            await updateJob(op, value, { phase: 'checking', userRetryAt: getServerNow(), continueRequested: true, refreshRequestId: crypto.randomUUID(), refreshStage: 'receipt-prewrite-refresh', readOnlyProbe: false, autoConfirm: false,
                confirmationToken: '', warningRefreshRetryAfter: 0, photoPollStep: 0, photoPollDelay: undefined, message: '⏳ កំពុងផ្ទៀងលក្ខខណ្ឌថ្មី មុនបន្ត Sign ដែលអ្នកបានស្នើ។' });
        } else if (action === 'approve') {
            if (value.job.warningToken) await updateJob(op, value, { userRetryAt: getServerNow(), phase: 'queued', readOnlyProbe: false, refreshRequestId: crypto.randomUUID(), refreshStage: undefined, warningRefreshRetryAfter: 0, confirmationToken: value.job.warningToken, warningToken: '', message: '⏳ កំពុងផ្ញើរូប និង Sign ទៅ ZTO' });
        } else {
            await updateJob(op, value, { phase: 'checking', readOnlyProbe: true, continueRequested: false, photoPollStep: 0, photoPollDelay: undefined, manualReviewReason: undefined, confirmationToken: value.job.refreshStage === 'receipt-warning-refresh' ? value.job.confirmationToken : '', warningToken: '', message: '⏳ កំពុងពិនិត្យ ZTO' });
        }
    } catch (_) {
        if (op.current()) showToast('⚠️ រក្សាទុកការសម្រេចមិនបាន។ សូមសាកម្ដងទៀត។');
    } finally {
        busyActions.delete(id);
        if (op.current()) await publish(op).catch(quietly('palm-sign-outbox'));
    }
    void runPalmSignOutbox();
}

let discardingUnreadable = false;

function palmSignOutboxIdle() {
    return activeJobs.size === 0 && busyActions.size === 0 && !discardingUnreadable;
}

signOutboxActivity.idle = palmSignOutboxIdle;
signOutboxActivity.refresh = refreshPalmSignQueue;

export function requestDiscardUnreadablePalmSignJobs() {
    requestPinBeforeConfig(discardUnreadablePalmSignJobs, 'discardUnreadableSign');
}

export async function discardUnreadablePalmSignJobs() {
    const local = localContext();
    if (!local || discardingUnreadable) return;
    discardingUnreadable = true;
    let op: ConnectionView | null = null;
    try {
        op = await connectionView(local);
        if (!op?.current()) return;
        const targets = [];
        let inUse = false;
        for (const row of await listSignJobs(op.owner)) {
            try { await openSignJob(row, op.key); continue; } catch (error) { if (signJobShapeError(error)) continue; }
            if (activeJobs.has(row.id) || busyActions.has(row.id) || pendingDeadline(row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS)) inUse = true;
            else targets.push(row);
        }
        if (!op.current()) return;
        if (!targets.length) {
            if (inUse) showToast('⏳ ការងារ Sign នេះទើបប្រើហើយ។ សូមចុចម្ដងទៀតក្រោយ ២ នាទី។');
            return;
        }
        const count = String(targets.length).replace(/\d/g, (digit) => '០១២៣៤៥៦៧៨៩'.charAt(Number(digit)));
        if (!await askInApp('លុបការងារ Sign ' + count + ' ដែល PIN បច្ចុប្បន្នអានមិនបាន អចិន្ត្រៃយ៍?\n\nរូប និងការងារទាំងនេះនឹងអានមិនបានទៀតទេ ទោះប្រើ PIN ដើមវិញ។ ការងារដែលអានបាន និងស្ថានភាពកញ្ចប់មិនប៉ះពាល់។', '🗑️ លុបអចិន្ត្រៃយ៍', () => !!op?.current())) return;
        let removed = 0;
        for (const row of targets) {
            if (!op.current()) break;
            if (await replaceSignJob(row, null, () => !!op?.current() && !activeJobs.has(row.id) && !busyActions.has(row.id))) removed++;
        }
        if (op.current()) showToast(removed === targets.length
            ? '✅ បានលុបការងារ Sign ' + count + ' ដែលអានមិនបាន។'
            : '⚠️ លុបបានតែ ' + String(removed).replace(/\d/g, (digit) => '០១២៣៤៥៦៧៨៩'.charAt(Number(digit))) + ' — ការងារខ្លះកំពុងប្រើ ឬបានប្រែ។ សូមសាកម្ដងទៀត។');
    } catch (_) {
        if (op?.current()) showToast('⚠️ លុបការងារ Sign ដែលអានមិនបាន មិនបានសម្រេច។ សូមសាកម្ដងទៀត។');
    } finally {
        discardingUnreadable = false;
        if (op?.current()) await publish(op).catch(quietly('palm-sign-outbox'));
    }
}

export function setupPalmSignOutbox(scope: LifecycleScope) {
    bindPalmSignLifecycle(scope);
    const wake = () => {
        const op = localContext();
        if (!op || palmSignOutboxState.owner !== op.owner) { palmSignOutboxState.rows = []; palmSignOutboxState.recoveryRows = []; palmSignOutboxState.owner = op?.owner || ''; palmSignOutboxState.message = ''; }
        if (!scope.disposed) void runPalmSignOutbox();
    };
    scope.listen(window, 'online', wake);
    scope.listen(document, 'visibilitychange', wake);
    scope.every(5000, wake);
    scope.onDispose(firebaseState.subscribe(wake));
    scope.onDispose(securityState.subscribe(wake));
    scope.onLoad(wake);
}
