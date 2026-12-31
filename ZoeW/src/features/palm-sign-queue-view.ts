import { createStore, registerStore } from '../core/store';
import { SIGN_OUTBOX_LEASE_MS, listSignJobs, openSignJob } from '../services/palm-sign-outbox-store';
import { connectionView, endedLeases, localContext } from './palm-sign-context';
import { SIGNED_RETAINED_TEXT, UNVERIFIED_OPEN_SIGN_TEXT, originalParcelIsOpen, restartEligible, retainedParcelCurrent, sameConnection, signJobShapeError, signedEvidence } from './palm-sign-rules';
import { pendingDeadline } from './palm-sign-steps';
import type { SignJob, StoredSignJob } from '../services/palm-sign-outbox-store';
import type { ConnectionView } from './palm-sign-context';

export type SignQueueView = { restartAllowed?: boolean; restartPending?: boolean; restartReady?: boolean; id: string; code: string; signMan?: string | undefined; message: string; phase: SignJob['phase']; warning?: string; continuationAllowed?: boolean; verificationRequired?: boolean | undefined; manualReviewReason?: string | undefined; recovery?: boolean; recoveryContinuation?: boolean; dismissed?: boolean; signed?: boolean | undefined; statusUnavailable?: boolean; photoVerified?: boolean; cleanupAt?: number | undefined; busy: boolean };
export const palmSignOutboxState = createStore<{ owner: string; rows: SignQueueView[]; recoveryRows: SignQueueView[]; message: string; unreadable: number }>('palmSignOutbox', { owner: '', rows: [], recoveryRows: [], message: '', unreadable: 0 });
registerStore(palmSignOutboxState);
export const activeJobs = new Map<string, Promise<void>>();
export const busyActions = new Set<string>();

export async function readJobs(op: NonNullable<ReturnType<typeof localContext>>) {
    const rows = await listSignJobs(op.owner);
    const jobs: StoredSignJob[] = [];
    let unreadable = 0, malformed = 0;
    for (const stored of rows) {
        const row = endedLeases.get(stored.id) === stored.leaseUntil ? { ...stored, leaseUntil: 0 } : stored;
        try { jobs.push({ row, job: await openSignJob(row, op.key) }); }
        catch (error) { if (signJobShapeError(error)) malformed++; else unreadable++; }
    }
    return { jobs, unreadable, malformed };
}

export async function publish(op: ConnectionView, loaded?: Awaited<ReturnType<typeof readJobs>>) {
    const read = loaded || await readJobs(op);
    if (!op.current()) return;
    const views: SignQueueView[] = [];
    const { unreadable } = read;
    let malformed = read.malformed;
    for (const entry of read.jobs) {
        try { views.push(signQueueView(op, entry.row, entry.job)); }
        catch { malformed++; }
    }
    palmSignOutboxState.owner = op.owner;
    palmSignOutboxState.unreadable = unreadable;
    palmSignOutboxState.message = (malformed ? '⚠️ ការងារ Sign ' + String(malformed).replace(/\d/g, (digit) => '០១២៣៤៥៦៧៨៩'.charAt(Number(digit))) + ' បង្ហាញមិនបាន (ទម្រង់មិនស្គាល់)។ ទិន្នន័យនៅរក្សាទុក។ ' : '') + (unreadable ? '⚠️ ការងារ Sign ' + String(unreadable).replace(/\d/g, (digit) => '០១២៣៤៥៦៧៨៩'.charAt(Number(digit))) + ' អានមិនបានដោយ PIN បច្ចុប្បន្ន (ឧ. ក្រោយ «ភ្លេច PIN?»)។ ទិន្នន័យអ៊ិនគ្រីបនៅរក្សាទុក។ សូមប្រើ PIN ដើមដើម្បីអានរូប ហើយកុំលុបទិន្នន័យ App។' : '');
    palmSignOutboxState.rows = views.filter(row => !row.recovery);
    palmSignOutboxState.recoveryRows = views.filter(row => row.recovery);
}

function signQueueView(op: ConnectionView, row: StoredSignJob['row'], job: SignJob): SignQueueView {
    const unverifiedOpen = signedEvidence(job) && !(job.recoveryCheck?.photoVerified ?? job.photoVerified === true) && originalParcelIsOpen(job);
    const settled = !unverifiedOpen && job.signedCleanupConfirmed === true && retainedParcelCurrent(job);
    return ({ id: row.id, code: job.code, signMan: job.signMan, phase: job.phase, recovery: !!job.recovery,
        cleanupAt: job.signedCleanupAt, dismissed: settled || !unverifiedOpen && job.recovery?.dismissed === true, signed: job.recoveryCheck?.signed ?? (signedEvidence(job) ? true : undefined),
        statusUnavailable: job.recoveryCheck?.statusUnavailable === true || job.recoveryCheck?.statusChecked === true && job.recoveryCheck.signed === undefined,
        photoVerified: job.recoveryCheck?.photoVerified ?? job.photoVerified === true,
        restartAllowed: sameConnection(job, op) && restartEligible(job), restartPending: job.restartIntent?.pending === true,
        restartReady: !!job.restartHistory?.length && !job.restartIntent?.pending && !signedEvidence(job)
            && (!!job.recovery && !!job.recoveryCheck?.continuation || job.continuationAllowed === true && !job.refreshStage),
        recoveryContinuation: !job.restartIntent?.pending && !!job.recovery && !!job.recoveryCheck?.continuation && !signedEvidence(job),
        continuationAllowed: job.continuationAllowed === true && !job.refreshStage,
        verificationRequired: job.verificationRequired, manualReviewReason: job.manualReviewReason,
        message: sameConnection(job, op) ? unverifiedOpen ? UNVERIFIED_OPEN_SIGN_TEXT : settled && job.message === UNVERIFIED_OPEN_SIGN_TEXT ? SIGNED_RETAINED_TEXT : job.message : '⚠️ ការភ្ជាប់ ZTO ប្រែ (សោភ្ជាប់ ឬសាខាមិនដូចពេល Sign)។ ស្តារការភ្ជាប់ដើម ➜ Sign បន្តដោយខ្លួនឯង។ ស្តារមិនបាន ➜ លុបការងារនេះ រួច Sign ថ្មី។',
        warning: job.recovery && unverifiedOpen ? UNVERIFIED_OPEN_SIGN_TEXT : !job.recovery && job.warningToken && job.manualReviewReason !== 'parent_in_trash' ? job.message : '', busy: pendingDeadline(row.leaseUntil, Date.now(), SIGN_OUTBOX_LEASE_MS) || busyActions.has(row.id) || activeJobs.has(row.id) });
}

export async function refreshPalmSignQueue() {
    const local = localContext();
    const op = local && await connectionView(local);
    if (!op) { palmSignOutboxState.owner = ''; palmSignOutboxState.rows = []; palmSignOutboxState.recoveryRows = []; palmSignOutboxState.unreadable = 0; return; }
    try { await publish(op); }
    catch { if (op.current()) palmSignOutboxState.message = '⚠️ បើកបញ្ជី Sign ដែលរក្សាទុកមិនបាន។ សូមកុំលុបទិន្នន័យ App។'; }
}
