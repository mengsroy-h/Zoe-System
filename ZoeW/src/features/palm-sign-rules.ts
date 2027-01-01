import { PALM_KEY_REFUSED_TEXT, PALM_PHOTO_PROTOCOL as PHOTO_PROTOCOL } from '../services/palm-sign-transport';
import { dataState } from '../core/state';
import { barcodeSignIdentity, barcodeZtoSigned } from '../domain/barcode';
import { PALM_RESERVATION_PROTOCOL } from '../services/palm-sign-outbox-store';
import { cleanupPartialTrashId } from '../domain/cleanup-row';
import { failureOf } from '../core/check';
import type { SignJob, SignRecoveryCheck } from '../services/palm-sign-outbox-store';
import type { DeletedParcelRow } from '../domain/parcel';
import type { LookupReplyBody } from '../services/lookup-types';

type SignReply = { res: { status: number; ok: boolean }; body?: LookupReplyBody | null };
type MaybeSignReply = SignReply | null | undefined;
export const UNVERIFIED_OPEN_SIGN_TEXT = '⚠️ ZTO បង្ហាញថា Sign រួច តែរូបដើមមិនទាន់ផ្ទៀងត្រូវ។ កញ្ចប់ក្នុង ZoeW មិនទាន់បិទ។ រូប និងសំណើដើមនៅរក្សាទុក; សូមពិនិត្យស្ថានភាព មិនផ្ញើ Sign ស្ទួន។';
export const SIGNED_RETAINED_TEXT = '✅ ZTO បញ្ជាក់ Sign រួច។ ការងារ រូបដើម និងប្រវត្តិក្នុងឧបករណ៍នឹងលុបអចិន្ត្រៃយ៍ក្រោយ 24 ម៉ោង។';

export function sameConnection(job: SignJob, op: { signature: string; configKey: string }) {
    return !!job.signature && (job.signature === op.signature || job.signature === op.configKey);
}

export function reservationBinding(body: LookupReplyBody | null | undefined, job: SignJob) {
    return body?.stage === 'receipt'
        && body.barcode === job.code && body.requestId === job.requestId && body.photoProtocol === PHOTO_PROTOCOL
        && body.originalSHA256 === job.originalSHA256 && body.originalFingerprint === job.originalFingerprint
        && body.reservationProtocol === PALM_RESERVATION_PROTOCOL
        && typeof body.reservationOwner === 'string' && body.reservationOwner.length > 0 && body.reservationOwner.length <= 256
        && (!job.reservationOwner || body.reservationOwner === job.reservationOwner)
        && typeof body.reservationToken === 'string' && body.reservationToken.length > 0 && body.reservationToken.length <= 8192;
}

export function reservationReady(out: MaybeSignReply, job: SignJob) {
    return out?.res?.status === 409 && out.body?.code === 'ZTO_PALM_SIGN_RESUME_READY' && reservationBinding(out.body, job);
}

export function warningRefreshRequired(out: MaybeSignReply, job: SignJob) {
    return out?.res?.status === 409 && out.body?.code === 'ZTO_PALM_SIGN_WARNING_REFRESH_REQUIRED' && out.body.warningRefreshRequired === true
        && reservationBinding(out.body, job) && out.body.reservationToken === job.reservationToken
        && !!job.confirmationToken && out.body.confirmationToken === job.confirmationToken;
}

export function manualReview(out: MaybeSignReply, job: SignJob) {
    const body = out?.body;
    return body?.code === 'ZTO_PALM_SIGN_MANUAL_REVIEW_REQUIRED' && body.manualReview === true && body.stage === 'receipt'
        && body.barcode === job.code && body.requestId === job.requestId && body.photoProtocol === PHOTO_PROTOCOL
        && body.originalSHA256 === job.originalSHA256
        && body.reservationProtocol === job.reservationProtocol && body.originalFingerprint === job.originalFingerprint
        && typeof body.reason === 'string' && /^[a-z_]{1,64}$/.test(body.reason);
}

export function manualReviewMessage(reason: string) {
    const reasons: Record<string, string> = {
        missing_journal: 'Server មិនរកឃើញការកក់ការងារដើមដែលបានបញ្ជាក់។',
        preimage_uncertain: 'មិនទាន់បញ្ជាក់លទ្ធផលផ្ញើរូបដើម ដូច្នេះមិនផ្ញើស្ទួន។',
        photo_unverified: 'មិនទាន់ផ្ទៀងរូបនៅ ZTO ថាដូចរូបដើម។',
        blocked: 'ZTO មិនអនុញ្ញាតឱ្យបន្តការងារនេះដោយស្វ័យប្រវត្តិ។',
        reservation_conflict: 'ភស្តុតាងកក់ការងារមិនត្រូវនឹងសំណើនេះ។',
        different_request: 'Barcode នេះមានការងារសំណើផ្សេងដែលត្រូវផ្ទៀងជាមុន។',
        unsupported_photo: 'ទម្រង់ចម្លើយរូបពី ZTO មិនទាន់អាចផ្ទៀងដោយស្វ័យប្រវត្តិ។',
        server_unavailable: 'មិនទាន់អានស្ថានភាពសំណើដើមពី Server បាន។',
        key_refused: PALM_KEY_REFUSED_TEXT,
        parent_unavailable: 'មិនមានកញ្ចប់សកម្មដែលត្រូវនឹងការងារដើមសម្រាប់បន្ត។'
    };
    return '⚠️ ' + (reasons[reason] || 'ត្រូវផ្ទៀងការងារ និងរូបដើមក្នុង ZTO ដោយដៃ។') + ' រូបដើមនៅរក្សាទុក; អាចចុចពិនិត្យស្ថានភាពឡើងវិញ។';
}

export function matchingTrash(job: SignJob) {
    if (dataState.scanHistory.some(item => item.id === job.itemId && item.barcodes?.some(barcode => barcode.code === job.code))) return null;
    return dataState.deletedItems.find(item => trashMatches(job, item));
}

function partialTrashReason(item: DeletedParcelRow) {
    return item.trashReason === 'pickup' ? 'close' : item.trashReason === 'returned' ? 'abandon' : item.trashReason === 'remove' ? 'remove' : '';
}

export function trashMatches(job: SignJob, item: DeletedParcelRow | null | undefined): item is DeletedParcelRow {
    return (item && typeof item.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(item.id)
        && Number.isFinite(item.deletedAt) && item.deletedAt > 0 && Array.isArray(item.barcodes)
        && (item.id === job.itemId || !!partialTrashReason(item) && item.id === cleanupPartialTrashId(job.itemId, partialTrashReason(item), item))
        && item.barcodes.some(barcode => barcode?.code === job.code && barcodeSignIdentity(item, barcode) === job.parcelIdentity)) as boolean;
}

export function signedEvidence(job: SignJob) {
    if (job.scanCompleted === true || job.recoveryCheck?.signed === true) return true;
    const item = dataState.scanHistory.find(row => row.id === job.itemId && row.barcodes?.some(barcode => barcode.code === job.code)) || matchingTrash(job);
    const barcode = item?.barcodes?.find(row => row.code === job.code && barcodeSignIdentity(item, row) === job.parcelIdentity);
    return !!barcode && barcodeZtoSigned(barcode);
}

export function recoveryMessage(check: SignRecoveryCheck) {
    const status = check.signed === true ? check.photoVerified ? '✅ Sign និងរូបដើមរបស់ការងារនេះបានផ្ទៀង។' : '✅ Sign រួច · មិនទាន់ផ្ទៀងរូបដើមរបស់ការងារនេះ។'
        : check.signed === false ? 'ℹ️ ពេលផ្ទៀងចុងក្រោយ ZTO មិនទាន់ Sign។' : 'ℹ️ មិនទាន់បានស្ថានភាព Sign ថ្មីពី ZTO។';
    const detail = check.continuation ? ' អាចស្នើបន្តការផ្ញើដើម; App នឹងផ្ទៀងសិទ្ធិម្ដងទៀតមុនបន្ត។'
        : check.signed === true ? ' មិនផ្ញើ Sign ឬបន្ថែមរូបស្វ័យប្រវត្តិ។'
            : check.reason ? ' ' + manualReviewMessage(check.reason) : ' ត្រូវផ្ទៀងសំណើដើម មុនអាចបន្តបាន។';
    return (check.statusUnavailable ? 'ពិនិត្យ ZTO ថ្មីមិនបាន។ ស្ថានភាពដែលរក្សាទុក៖ ' : '') + status + detail + ' រូប និងការងារដើមនៅរក្សាទុកក្នុងឧបករណ៍នេះ។';
}

export function freshSignStatus(out: MaybeSignReply, job: SignJob): boolean | undefined {
    if (out?.res?.ok === true && out.res.status === 200 && out.body?.success === true && out.body.stage === 'status'
        && out.body.barcode === job.code && typeof out.body.ztoClosed === 'boolean' && out.body.cached !== true
        && out.body.returned !== true && out.body.ztoReturned !== true) return out.body.ztoClosed;
}

export function freshSignedStatus(out: MaybeSignReply, job: SignJob) {
    return freshSignStatus(out, job) === true;
}

export function previousSignCheck(job: SignJob): SignRecoveryCheck {
    return { at: Date.now(), signed: job.recoveryCheck?.signed ?? (signedEvidence(job) ? true : undefined),
        photoVerified: job.photoVerified === true || job.recoveryCheck?.photoVerified === true,
        statusChecked: true, statusUnavailable: true, signedStatusVerified: false };
}

export function applyFreshSignStatus(check: SignRecoveryCheck, out: MaybeSignReply, job: SignJob) {
    const signed = freshSignStatus(out, job);
    check.statusChecked = true;
    check.statusUnavailable = signed === undefined;
    check.signedStatusVerified = signed === true;
    if (signed !== undefined) check.signed = signed;
}

export function retainedParcelCurrent(job: SignJob) {
    const item = dataState.scanHistory.find(row => row.id === job.itemId);
    const trash = matchingTrash(job);
    return item?.barcodes?.some(barcode => barcode.code === job.code && barcodeSignIdentity(item, barcode) === job.parcelIdentity)
        || !!trash && !trash.restoreClaim && !trash.restoreClaimId && !trash.restoreClaimToken;
}

export function originalParcelIsOpen(job: SignJob) {
    const item = dataState.scanHistory.find(row => row.id === job.itemId);
    const barcode = item?.barcodes?.find(entry => entry.code === job.code && barcodeSignIdentity(item, entry) === job.parcelIdentity);
    return !!barcode && !barcode.isClosed;
}

export function warningOf(out: SignReply, code: string) {
    const b = out.body;
    return out.res.status === 409 && b?.code === 'ZTO_PALM_SIGN_CONFIRM_REQUIRED' && b.barcode === code && b.stage === 'receipt'
        && typeof b.message === 'string' && b.message.trim() && b.message.length <= 4000
        && typeof b.confirmationToken === 'string' && b.confirmationToken.length > 0 && b.confirmationToken.length <= 8192;
}

export function signedStatusTime(out: MaybeSignReply, job: SignJob) {
    const at = freshSignedStatus(out, job) ? out?.body?.ztoSignedAt : undefined;
    return typeof at === 'string' && at.length > 0 && at.length <= 32 ? at : undefined;
}

export function freshDispatchProof(out: MaybeSignReply, job: SignJob) {
    const body = out?.body;
    return out?.res?.ok === true && body?.success === true && body.stage === 'status' && body.barcode === job.code
        && body.ztoClosed === false && body.dispatched === true && typeof body.dispatchProof === 'string'
        && body.dispatchProof.length > 0 && body.dispatchProof.length <= 8192 ? body.dispatchProof : '';
}

export function signJobShapeError(error: unknown) {
    return error instanceof SyntaxError || failureOf(error).message === 'outbox:shape';
}

export function recoveryParentCurrent(job: SignJob) {
    const item = dataState.scanHistory.find(row => row.id === job.itemId);
    const barcode = item?.barcodes?.find(row => row.code === job.code);
    return !!barcode && barcodeSignIdentity(item, barcode) === job.parcelIdentity && !barcodeZtoSigned(barcode);
}

export function restartEligible(job: SignJob) {
    return !signedEvidence(job) && recoveryParentCurrent(job) && !job.verificationRequired && !job.cancelRequested
        && !job.refreshStage && (job.restartIntent !== undefined || (job.manualReviewReason || job.recoveryCheck?.reason) === 'different_request');
}

export function restartBinding(body: LookupReplyBody | null | undefined, job: SignJob) {
    return !!job.restartIntent && body?.barcode === job.code && body.requestId === job.restartIntent.requestId
        && body.restartFromRequestId === job.requestId && body.photoProtocol === PHOTO_PROTOCOL
        && body.originalSHA256 === job.originalSHA256 && body.reservationProtocol === PALM_RESERVATION_PROTOCOL
        && body.originalFingerprint === job.restartIntent.originalFingerprint;
}
