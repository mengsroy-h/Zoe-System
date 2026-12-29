import { firebaseState } from '../core/state';
import { appLocalStore } from '../core/storage';
import { liveShopScope } from '../core/shop-scope';
import { getFormattedDate } from '../core/timezone';
import { captureClockOperation, getServerNow } from '../core/clock';
import { type ScanImportProof } from './scan-import-proof';
import { createScanEvidenceJournal, type ScanEvidencePhase, type ScanEvidenceProof, type ScanEvidenceRecord } from './scan-evidence';

import { viewState } from '../core/view-state';
import { showToast } from '../core/app-calls';
import type { BackendDatabase, BackendSdk } from '../services/backend-types';
import { quietFailure, quietly } from '../core/quiet';

export type PendingScanHandle = { record: ScanEvidenceRecord; clock?: ReturnType<typeof captureClockOperation>; db: BackendDatabase; auth: number; sdk: BackendSdk; claimed?: boolean; unsaved?: boolean; settlement?: Promise<boolean> };

const scanEvidenceLive = new Map<string, PendingScanHandle>();
const scanEvidenceLocks = new Map<string, () => void>();
let scanEvidenceNotice = '';
export const SCAN_EVIDENCE_LOCK_PREFIX = 'zoew-scan-live:';

export function pendingScanScope() {
    const uid = firebaseState.auth && firebaseState.auth.currentUser && firebaseState.auth.currentUser.uid;
    const target = liveShopScope();
    return uid && target ? JSON.stringify([String(target), String(uid)]) : '';
}

function holdScanEvidenceLock(handle: PendingScanHandle) {
    const id = handle.record.id;
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    if (!locks || typeof locks.request !== 'function') return;
    try {
        Promise.resolve(locks.request(SCAN_EVIDENCE_LOCK_PREFIX + id, () => new Promise<void>((resolve) => {
            if (scanEvidenceLive.get(id) !== handle) resolve();
            else scanEvidenceLocks.set(id, resolve);
        }))).catch(quietly('scan-pending'));
    } catch (e) { quietFailure('scan-pending', e); }
}

export function withIdleScanEvidence<T>(id: string, run: () => Promise<T>): Promise<T | undefined> {
    const locks = typeof navigator !== 'undefined' && navigator.locks;
    if (!locks || typeof locks.request !== 'function') return run();
    try {
        return Promise.resolve(locks.request(SCAN_EVIDENCE_LOCK_PREFIX + id, { ifAvailable: true }, (lock) => (lock ? run() : undefined)));
    } catch (e) { return Promise.resolve(undefined); }
}

export function preparePendingScan(barcode: string, cod: number, dod: number, stampMs: number | string | null | undefined = 0, mode = 'direct', version: 1 | 2 = 1, importProof?: ScanImportProof, pickupEpoch?: number, clock = captureClockOperation(), source?: 'zto' | 'sheet'): PendingScanHandle {
    const scope = pendingScanScope();
    if (!scope || !firebaseState.db || !firebaseState.fb) throw Object.assign(new Error('Scan evidence scope unavailable'), { code: 'scan_evidence_unavailable', reason: 'account' });
    if (!clock.current()) throw Object.assign(new Error('Scan clock uncertain'), { code: 'clock_uncertain', noRetry: true });
    const createdAt = Number(stampMs) > 0 ? Number(stampMs) : getServerNow();
    const record = createScanEvidenceJournal(appLocalStore, version).prepare(scope, {
        barcode, createdAt, cod, dod, scanDate: getFormattedDate(createdAt), mode, ...(importProof === undefined ? {} : { importProof }),
        ...(pickupEpoch === undefined ? {} : { pickupEpoch }),
        ...(mode === 'zto-import' ? { src: 'zto' as const } : source === 'zto' || source === 'sheet' ? { src: source } : {})
    });
    const handle = { record, clock, db: firebaseState.db, auth: firebaseState.authGeneration, sdk: firebaseState.fb };
    scanEvidenceLive.set(record.id, handle);
    holdScanEvidenceLock(handle);
    return handle;
}

export function pendingScanIsLive(id: string, handle?: PendingScanHandle) {
    const owner = scanEvidenceLive.get(id);
    return (!handle || owner === handle) && pendingScanIsCurrent(owner);
}

export function sameScanIsLive({ barcode, mode }: { barcode?: string; mode?: string }) {
    return Array.from(scanEvidenceLive.values()).some((handle) => handle.record.barcode === barcode && handle.record.mode === mode && pendingScanIsCurrent(handle));
}

export function pendingScanIsCurrent(handle: PendingScanHandle | null | undefined): handle is PendingScanHandle {
    return !!handle && handle.db === firebaseState.db && handle.auth === firebaseState.authGeneration && handle.record.scope === pendingScanScope()
        && (handle.record.v !== 2 || handle.sdk === firebaseState.fb);
}

export function notePendingScan(handle: PendingScanHandle | null | undefined, phase: Exclude<ScanEvidencePhase, 'prepared'>, itemId?: string) {
    if (!pendingScanIsCurrent(handle)) throw new Error('Scan evidence session changed');
    createScanEvidenceJournal(appLocalStore, handle.record.v === 2 ? 2 : 1).appendPhase(handle.record, { phase, ...(itemId ? { itemId } : {}) });
    if (phase === 'claimed') handle.claimed = true;
}

export function releasePendingScan(handle: PendingScanHandle | null | undefined) {
    if (!handle || !handle.record) return;
    scanEvidenceLive.delete(handle.record.id);
    const unlock = scanEvidenceLocks.get(handle.record.id);
    scanEvidenceLocks.delete(handle.record.id);
    if (unlock) unlock();
}

export function releasePendingScanAfter(handle: PendingScanHandle | null | undefined, pending?: Promise<unknown> | null) {
    if (!pending) { releasePendingScan(handle); return; }
    Promise.resolve(pending).catch(quietly('scan-pending')).finally(() => releasePendingScan(handle));
}

export function finishPendingScan(handle: PendingScanHandle | null | undefined, proof: ScanEvidenceProof) {
    if (!pendingScanIsCurrent(handle)) return false;
    try {
        const finished = createScanEvidenceJournal(appLocalStore, handle.record.v === 2 ? 2 : 1).finish(handle.record, proof);
        releasePendingScan(handle);
        if (finished === true && proof !== 'saved-and-ledger-confirmed') handle.unsaved = true;
        return finished === true;
    } catch (e) {
        releasePendingScan(handle);
        return false;
    }
}

export function settlePendingScanRelease(handle: PendingScanHandle | null | undefined, compensation: unknown, releaseRegistry?: (() => unknown) | null): Promise<boolean> {
    if (handle?.settlement) return handle.settlement;
    if (pendingScanIsCurrent(handle)) showToast(`⏳ (${handle.record.barcode}) មិនបានរក្សាទុក។ កំពុងផ្ទៀងការសងប្រាក់ និងដោះសោ Barcode — សូមកុំស្កេនម្ដងទៀត។`);
    const settlement = Promise.resolve(compensation).then(async (money) => {
        if (money !== true || !pendingScanIsCurrent(handle) || typeof releaseRegistry !== 'function') return false;
        const registry = await releaseRegistry();
        if (registry === true && finishPendingScan(handle, 'compensated-and-release-confirmed')) {
            showToast(`⚠️ (${handle.record.barcode}) មិនបានរក្សាទុក។ ស្ថិតិប្រាក់បានផ្ទៀង និងសោ Barcode បានដោះរួច — អាចស្កេនម្ដងទៀត។`);
            return true;
        }
        return false;
    }).catch(() => false).finally(() => releasePendingScan(handle));
    if (handle) handle.settlement = settlement;
    return settlement;
}


export function settlePendingScanClaim(handle: PendingScanHandle, claim: unknown, releaseRegistry: () => unknown): Promise<boolean> {
    const unchanged = () => {
        if (!pendingScanIsCurrent(handle) || handle.claimed) return false;
        try {
            const saved = createScanEvidenceJournal(appLocalStore, handle.record.v === 2 ? 2 : 1).list(handle.record.scope).find((entry) => entry.id === handle.record.id);
            return saved && !saved.corrupt && saved.phase === 'claim-pending'
                && (['barcode', 'createdAt', 'cod', 'dod', 'scanDate', 'itemId', 'mode'] as const).every((key) => saved[key] === handle.record[key]);
        } catch (e) { return false; }
    };
    if (!unchanged()) return Promise.resolve(false);
    if (claim === 'taken') return Promise.resolve(finishPendingScan(handle, 'not-started'));
    if (claim !== 'claimed') return Promise.resolve(false);
    return settlePendingScanRelease(handle, Promise.resolve(true), async () => {
        if (!unchanged()) return false;
        const released = await releaseRegistry();
        return released === true && unchanged();
    });
}

export function retainedPendingScans(scope = pendingScanScope()) {
    if (!scope) return [];
    const seen = new Set<string>();
    return ([1, 2] as const).flatMap((version) => createScanEvidenceJournal(appLocalStore, version).list(scope).map((entry) => ({ ...entry, v: version })))
        .filter((entry) => !pendingScanIsLive(entry.id) && !seen.has(entry.id) && !!seen.add(entry.id));
}

export const SCAN_EVIDENCE_EXIT_LABEL = 'បញ្ចប់ភស្តុតាងស្កេនរង់ចាំ';
export const SCAN_EVIDENCE_EXIT_HINT = 'បើនៅជាប់ សូមឲ្យម្ចាស់ហាងប្រើ ☰ ឧបករណ៍ ➜ «បញ្ចប់ភស្តុតាងស្កេនរង់ចាំ» (PIN)។';

export function scanEvidenceRefusalText(error: { code?: unknown; reason?: unknown } | null | undefined, importing = false) {
    const after = importing ? ' ការបញ្ចូលត្រូវបានផ្អាក មុនប៉ះប្រាក់។' : '';
    if (error?.code === 'clock_uncertain') return '⏳ នាឡិកាមិនទាន់ផ្ទៀងផ្ទាត់បាន។ សូមភ្ជាប់បណ្តាញ ហើយសាកម្ដងទៀត។' + after;
    if (error?.code === 'pickup_epoch_unavailable') return '⏳ មិនអាចផ្ទៀងផ្ទាត់ស្ថិតិយកពី server បាន —' + (after || ' មិនទាន់រក្សាទុក។') + ' សូមភ្ជាប់បណ្តាញ រួចសាកម្តងទៀត។';
    if (error?.reason === 'account') return '⏳ គណនីកំពុងបើក —' + (after || ' មិនទាន់រក្សាទុក។') + ' សូមរង់ចាំបន្តិច ហើយសាកម្ដងទៀត។';
    if (error?.reason === 'unresolved') return '⚠️ ឧបករណ៍នេះមានការស្កេនមិនទាន់បញ្ចប់ច្រើនពេកសម្រាប់ហាង និងគណនីនេះ — មិនទាន់ទទួលការស្កេនថ្មី។' + after
        + ' App ផ្ទៀងវាម្ដងទៀតពេលភ្ជាប់ Server; ' + SCAN_EVIDENCE_EXIT_HINT;
    return '⚠️ មិនអាចរក្សាទុកភស្តុតាងស្កេនក្នុងឧបករណ៍បាន។' + (after || ' សូមពិនិត្យទំហំផ្ទុក មុនសាកម្ដងទៀត។');
}

export function warnPendingScans() {
    const scope = pendingScanScope();
    if (!scope) { viewState.scanEvidenceRetained = 0; return; }
    let pending: Array<{ id: string; phase?: ScanEvidencePhase; barcode?: string }>;
    try { pending = retainedPendingScans(scope); }
    catch (e) { pending = [{ id: 'unreadable' }]; }
    viewState.scanEvidenceRetained = pending.length;
    if (!pending.length) { scanEvidenceNotice = ''; return; }
    const signature = firebaseState.authGeneration + '|' + scope + '|' + pending.map((entry) => entry.id + ':' + entry.phase).sort().join('|');
    if (scanEvidenceNotice === signature) return;
    scanEvidenceNotice = signature;
    const unconfirmed = pending.filter(entry => entry.phase !== 'collected-pending');
    const codes = unconfirmed.slice(0, 3).map((entry) => entry.barcode || entry.id).join(', ');
    const collected = pending.filter(entry => entry.phase === 'collected-pending');
    if (collected.length) showToast(`⏳ កញ្ចប់ ${collected.length} បានរក្សាទុក និងផ្ទៀងប្រាក់រួច ប៉ុន្តែចំណូលយករួចនៅរង់ចាំផ្ទៀង៖ ${collected.slice(0, 3).map(entry => entry.barcode).join(', ')}។ App ផ្ទៀងម្ដងទៀតពេលភ្ជាប់ Server — ${SCAN_EVIDENCE_EXIT_HINT}`);
    if (unconfirmed.length) showToast(`⏳ ការស្កេន ${unconfirmed.length} មិនទាន់មានភស្តុតាងបញ្ចប់៖ ${codes}។ វាអាចកំពុងរក្សាទុកក្នុងផ្ទាំងផ្សេង។ កុំស្កេនម្ដងទៀត រហូតដល់ផ្ទៀងប្រាក់ និងបញ្ជីបាន។ ${SCAN_EVIDENCE_EXIT_HINT}`);
    if (window.ZoeErrors) ZoeErrors.capture(new Error('Unresolved scan evidence retained'), { zone: 'money', context: 'scan evidence pending', count: pending.length });
}
