import { rowOperationActive } from './row-operation-lock';
import type { DeletedParcelRow, ParcelRow } from '../domain/parcel';
import { isNativeAndroid } from '../platform/native';
import { playNativeScanBeep } from '../platform/scan-beep';
import { dataState, firebaseState, uiState } from '../core/state';
import { HISTORY_PATCH_QUEUE_MAX, HISTORY_PATCH_RETRY_MAX, pendingHistoryPatches } from '../core/clock';
import { normalizeBarcodesOf } from '../domain/barcode';
import { armLateCommit, dbOp, dbOpStalled } from './network';
import { transactionDisconnectPending } from './tx-outcome';
import { refreshCurrentHistoryView, scheduleHistoryViewRefresh, showToast } from '../core/app-calls';
import type { BackendTransactionResult, CaughtFailure } from './backend-types';
import { dropStaleRestoreMarkers } from '../domain/restore-markers';
import { quietFailure, quietly } from '../core/quiet';
import { failureOf } from '../core/check';

type HistoryMerge = (target: ParcelRow) => ParcelRow | null | undefined;
type HistoryFields = Record<string, unknown>;
export type HistoryPatchResult = ParcelRow | boolean | 'queued' | 'pending';
export interface HistoryPatchOptions {
    retryOnDisconnect?: boolean;
    queuedSuccessToast?: string | null;
    preserveQueuedFields?: boolean;
    onRowBusy?: () => void;
    onNotApplied?: () => void;
    onLateSettled?: (saved: ParcelRow | boolean) => void;
}

export function freshHistoryItemShell(item: ParcelRow | null | undefined) {
    const shell: ParcelRow = { barcodes: [] };
    if (!item || typeof item !== 'object') return shell;
    if (item.id !== undefined) shell.id = item.id;
    if (item.phone !== undefined) shell.phone = item.phone;
    if (item.createdAt !== undefined) shell.createdAt = item.createdAt;
    return shell;
}

export function freshHistoryItemFrom(item: ParcelRow | null | undefined, mergeFn: HistoryMerge) {
    const fresh = mergeFn(freshHistoryItemShell(item));
    if (!fresh || typeof fresh !== 'object') return fresh;
    const only = Array.isArray(fresh.barcodes) && fresh.barcodes.length === 1 ? fresh.barcodes[0] : null;
    const born = only && typeof only === 'object' ? Number(only.createdAt) : 0;
    if (born > 0) fresh.createdAt = born;
    return fresh;
}

export function mergeBarcodeIntoHistoryItem(id: string | undefined, mergeFn: HistoryMerge, fallbackItem: ParcelRow | null | undefined): Promise<ParcelRow | null> {
    if (!firebaseState.db || !firebaseState.fb || !id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
        const err = new Error('Refusing to merge barcode into history item with missing/unsafe id');
        console.error(err.message, id);
        if (window.ZoeErrors) ZoeErrors.capture(err, { zone: 'data', context: 'mergeBarcodeIntoHistoryItem' });
        showToast("⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase! (ID មិនត្រឹមត្រូវ)");
        return Promise.reject(err);
    }
    return firebaseState.fb.runTransaction(firebaseState.fb.ref<ParcelRow>(firebaseState.db, `zoew_scan_history_cod_dod/${id}`), (currentItem) => {
        if (rowOperationActive(currentItem)) return;
        if (currentItem && currentItem.clearClaim) return;
        if (!currentItem) return fallbackItem ? freshHistoryItemFrom(fallbackItem, mergeFn) : fallbackItem;
        dropStaleRestoreMarkers(currentItem);
        return mergeFn(currentItem);
    }).then((result) => {
        if (!result || !result.committed) {
            throw new Error('Barcode merge transaction was not committed');
        }
        const committed = result.snapshot ? result.snapshot.val() : null;
        if (committed && !committed.id) committed.id = id;
        return committed;
    }).catch((error) => {
        console.error("Error merging barcode into history item: ", error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: "Error merging barcode into history item: " });
        showToast("⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase!");
        throw error;
    });
}

export function saveSingleHistoryItemToFirebase(item: ParcelRow): Promise<void> {
    if (rowOperationActive(item)) return Promise.reject(new Error('ROW_OPERATION_BUSY'));
    if (!firebaseState.dbRefHistory || !firebaseState.db || !firebaseState.fb) return Promise.reject(new Error('History Firebase reference unavailable'));
    if (!item || !item.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) {
        const err = new Error('Refusing to save history item with missing/unsafe id');
        console.error(err.message, item && item.id);
        if (window.ZoeErrors) ZoeErrors.capture(err, { zone: 'data', context: 'saveSingleHistoryItemToFirebase' });
        showToast("⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase! (ID មិនត្រឹមត្រូវ)");
        return Promise.reject(err);
    }
    return firebaseState.fb.update(firebaseState.dbRefHistory, { [item.id]: item }).catch((error) => {
        console.error("Error saving history item: ", error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: "Error saving history item: " });
        showToast("⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase!");
        throw error;
    });
}

export function historyPatchErrorIsDisconnect(error: unknown) {
    if (!error) return false;
    const text = String((error && (failureOf(error).message || failureOf(error).code)) || error);
    return /disconnect|already deleted/i.test(text);
}

export function queueHistoryPatchRetry(itemId: string | undefined, fields: HistoryFields | null | undefined, previousFields: HistoryFields | null | undefined,
    successToast?: string | null, preserveQueuedFields?: boolean) {
    if (!itemId || !fields) return false;
    const existing = pendingHistoryPatches.get(itemId);
    if (existing) {
        if (existing.attempts >= HISTORY_PATCH_RETRY_MAX) return false;
        if (preserveQueuedFields) {
            existing.fields = Object.assign({}, fields, existing.fields);
            existing.previousFields = Object.assign({}, existing.previousFields || {}, previousFields || {});
        } else {
            Object.assign(existing.fields, fields);
            existing.previousFields = Object.assign({}, previousFields || {}, existing.previousFields || {});
        }
        if (successToast && !preserveQueuedFields) existing.successToast = successToast;
        return true;
    }
    if (pendingHistoryPatches.size >= HISTORY_PATCH_QUEUE_MAX) return false;
    pendingHistoryPatches.set(itemId, {
        fields: Object.assign({}, fields),
        previousFields: previousFields ? Object.assign({}, previousFields) : null,
        successToast: successToast || '',
        attempts: 0
    });
    return true;
}

export function flushPendingHistoryPatches() {
    if (dataState.historyPatchFlushInFlight) return;
    if (!pendingHistoryPatches.size) return;
    if (!firebaseState.dbRefHistory || !firebaseState.db || !firebaseState.fb) return;
    const flushAuthGeneration = firebaseState.authGeneration;
    const flushDatabase = firebaseState.db;
    const flushIsCurrent = () => flushAuthGeneration === firebaseState.authGeneration && flushDatabase === firebaseState.db;
    const entries = Array.from(pendingHistoryPatches.entries());
    pendingHistoryPatches.clear();
    dataState.historyPatchFlushInFlight = true;
    let settled = 0;
    const done = () => {
        if (!flushIsCurrent()) return;
        settled++;
        if (settled < entries.length) return;
        dataState.historyPatchFlushInFlight = false;
        scheduleHistoryViewRefresh();
    };
    const noteAttempt = (itemId: string, attempts: number) => {
        if (!flushIsCurrent()) return;
        const requeued = pendingHistoryPatches.get(itemId);
        if (requeued) requeued.attempts = attempts;
    };
    entries.forEach((pair) => {
        const itemId = pair[0];
        const entry = pair[1];
        const attempts = entry.attempts + 1;
        const target = dataState.scanHistory.find(i => i.id === itemId) || { id: itemId };
        let rowBusy = false;
        const holdBusyPatch = () => {
            rowBusy = true;
            if (pendingHistoryPatches.has(itemId)) queueHistoryPatchRetry(itemId, entry.fields, entry.previousFields, entry.successToast, true);
            else pendingHistoryPatches.set(itemId, entry);
        };
        if (rowOperationActive(target)) { holdBusyPatch(); done(); return; }
        let started: Promise<HistoryPatchResult> | null = null;
        try {
            started = patchHistoryItemFields(target, entry.fields, entry.previousFields, null,
                { retryOnDisconnect: attempts < HISTORY_PATCH_RETRY_MAX, queuedSuccessToast: entry.successToast, preserveQueuedFields: true, onRowBusy: holdBusyPatch });
        } catch (e) {
            if (!flushIsCurrent()) return;
            if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'data', context: 'flushPendingHistoryPatches' });
            if (attempts < HISTORY_PATCH_RETRY_MAX) {
                queueHistoryPatchRetry(itemId, entry.fields, entry.previousFields, entry.successToast, true);
                noteAttempt(itemId, attempts);
            }
            done();
            return;
        }
        Promise.resolve(started).then((saved) => {
            if (!flushIsCurrent()) return;
            if (rowBusy || saved === 'pending') {
                done();
                return;
            }
            if (!saved || saved === 'queued') noteAttempt(itemId, attempts);
            else if (entry.successToast) showToast(entry.successToast);
            done();
        }, done);
    });
}

export function patchHistoryItemFields(item: ParcelRow, fields: HistoryFields, previousFields: HistoryFields | null | undefined,
    onServerItem?: ((item: ParcelRow) => void) | null, opts?: HistoryPatchOptions): Promise<HistoryPatchResult> {
    const noteNotApplied = () => {
        if (opts && typeof opts.onNotApplied === 'function') opts.onNotApplied();
        return false;
    };
    if (rowOperationActive(item) || !firebaseState.dbRefHistory || !firebaseState.db || !firebaseState.fb) return Promise.resolve(noteNotApplied());
    if (!item || !item.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) {
        const err = new Error('Refusing to patch history item with missing/unsafe id');
        console.error(err.message, item && item.id);
        if (window.ZoeErrors) ZoeErrors.capture(err, { zone: 'data', context: 'patchHistoryItemFields' });
        showToast("⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase! (ID មិនត្រឹមត្រូវ)");
        return Promise.resolve(noteNotApplied());
    }
    const patchAuthGeneration = firebaseState.authGeneration;
    const patchDatabase = firebaseState.db;
    const patchIsCurrent = () => patchAuthGeneration === firebaseState.authGeneration && patchDatabase === firebaseState.db;
    const revertUnchangedFields = () => {
        if (!previousFields) return;
        const revertItem = dataState.scanHistory.find(i => i === item) as HistoryFields | undefined;
        if (!revertItem) return;
        let changed = false;
        Object.keys(previousFields).forEach((key) => {
            const written = fields[key] === null ? undefined : fields[key];
            if (revertItem[key] !== written) return;
            if (previousFields[key] === undefined) delete revertItem[key];
            else revertItem[key] = previousFields[key];
            changed = true;
        });
        if (changed) refreshCurrentHistoryView();
    };
    const settleLatePatch = (saved: ParcelRow | boolean) => {
        if (opts && typeof opts.onLateSettled === 'function') opts.onLateSettled(saved);
    };
    const handlePatchFailure = (error: CaughtFailure): HistoryPatchResult => {
        if (!patchIsCurrent()) return false;
        const cause = (dbOpStalled(error) && transactionDisconnectPending(patchTransaction)) || error;
        if (opts && opts.retryOnDisconnect && historyPatchErrorIsDisconnect(cause)
            && queueHistoryPatchRetry(item.id, fields, previousFields, opts.queuedSuccessToast, opts.preserveQueuedFields)) {
            return 'queued';
        }
        if (dbOpStalled(error) && armLateCommit(patchTransaction, (lateResult) => {
            if (!patchIsCurrent()) return;
            if (!serverItemExisted) {
                revertUnchangedFields();
                showToast("⚠️ ទិន្នន័យនេះលែងមានក្នុងប្រព័ន្ធ! ការកែប្រែមិនត្រូវបានរក្សាទុកទេ។");
                noteNotApplied();
                settleLatePatch(false);
                return;
            }
            const committedItem = lateResult.snapshot ? normalizeBarcodesOf(lateResult.snapshot.val()) : null;
            if (committedItem && !committedItem.id) committedItem.id = item.id;
            if (!(opts && typeof opts.onLateSettled === 'function')) showToast((opts && opts.queuedSuccessToast) || "✅ បណ្តាញត្រឡប់មកវិញ — ការកែប្រែត្រូវបានរក្សាទុកក្នុង Firebase រួចរាល់!");
            settleLatePatch(committedItem || true);
        }, (lateErr, lateResult) => {
            if (!patchIsCurrent()) return;
            if (lateErr) {
                console.error("Error patching history item (late): ", lateErr);
                if (window.ZoeErrors) ZoeErrors.capture(lateErr, { zone: 'data', context: "Error patching history item (late): " });
            }
            if (lateErr ? lateErr.txOutcome === 'not-applied' : lateResult?.committed === false) noteNotApplied();
            revertUnchangedFields();
            if (!lateErr && lateResult?.committed === false && serverRowBusy) {
                if (opts && typeof opts.onRowBusy === 'function') opts.onRowBusy();
                showToast('⏳ កញ្ចប់នេះកំពុងរង់ចាំផ្ទៀងប្រតិបត្តិការ។ សូមរង់ចាំសិន។');
            } else showToast(lateErr ? "⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase! ស្ថានភាពក្នុង App ត្រូវបានត្រឡប់ដើមវិញ។" : "⚠️ ទិន្នន័យនេះលែងមានក្នុងប្រព័ន្ធ! ការកែប្រែមិនត្រូវបានរក្សាទុកទេ។");
            settleLatePatch(false);
        }, 'patchHistoryItemFields')) {
            showToast("⏳ បណ្តាញឆ្លើយមិនចេញ — ការកែប្រែនឹងរក្សាទុកពេលបណ្តាញត្រឡប់មកវិញ។");
            return 'pending';
        }
        console.error("Error patching history item: ", error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: "Error patching history item: " });
        if (error?.txOutcome === 'not-applied') noteNotApplied();
        revertUnchangedFields();
        showToast("⚠️ បរាជ័យក្នុងការ Save ទៅ Firebase! ស្ថានភាពក្នុង App ត្រូវបានត្រឡប់ដើមវិញ។");
        return false;
    };
    let serverItemExisted = false;
    let serverRowBusy = false;
    let patchTransaction: Promise<BackendTransactionResult<ParcelRow>> | undefined;
    try {
        patchTransaction = firebaseState.fb.runTransaction(firebaseState.fb.ref<ParcelRow>(firebaseState.db, `zoew_scan_history_cod_dod/${item.id}`), (currentItem) => {
            if (!patchIsCurrent()) return;
            serverItemExisted = false;
            serverRowBusy = rowOperationActive(currentItem);
            if (!currentItem) return currentItem;
            normalizeBarcodesOf(currentItem);
            if (currentItem.clearClaim || serverRowBusy) return;
            if (onServerItem) onServerItem(currentItem);
            Object.keys(fields).forEach((key) => {
                if (fields[key] === null) delete (currentItem as HistoryFields)[key];
                else (currentItem as HistoryFields)[key] = fields[key];
            });
            serverItemExisted = true;
            return currentItem;
        });
    } catch (error) {
        return Promise.resolve(handlePatchFailure(error as CaughtFailure));
    }
    return dbOp(patchTransaction).then((result) => {
        if (!patchIsCurrent()) return false;
        if (!serverItemExisted || !(result && result.committed)) {
            noteNotApplied();
            revertUnchangedFields();
            if (serverRowBusy && result?.committed === false) {
                if (opts && typeof opts.onRowBusy === 'function') opts.onRowBusy();
                showToast('⏳ កញ្ចប់នេះកំពុងរង់ចាំផ្ទៀងប្រតិបត្តិការ។ សូមរង់ចាំសិន។');
            } else showToast("⚠️ ទិន្នន័យនេះលែងមានក្នុងប្រព័ន្ធ! ការកែប្រែមិនត្រូវបានរក្សាទុកទេ។");
            return false;
        }
        const committedItem = result.snapshot ? normalizeBarcodesOf(result.snapshot.val()) : null;
        if (committedItem && !committedItem.id) committedItem.id = item.id;
        return committedItem || true;
    }, handlePatchFailure);
}

export function saveSingleDeletedItemToFirebase(item: DeletedParcelRow): Promise<void> {
    if (!firebaseState.dbRefDeleted || !firebaseState.db || !firebaseState.fb) return Promise.reject(new Error('Trash Firebase reference unavailable'));
    if (!item || !item.id || !/^[a-zA-Z0-9_-]+$/.test(item.id)) {
        const err = new Error('Refusing to save deleted item with missing/unsafe id');
        console.error(err.message, item && item.id);
        if (window.ZoeErrors) ZoeErrors.capture(err, { zone: 'data', context: 'saveSingleDeletedItemToFirebase' });
        showToast("⚠️ បរាជ័យក្នុងការ Save ធុងសំរាមទៅ Firebase! (ID មិនត្រឹមត្រូវ)");
        return Promise.reject(err);
    }
    return firebaseState.fb.update(firebaseState.dbRefDeleted, { [item.id]: item }).catch((error) => {
        console.error("Error saving deleted item: ", error);
        if (window.ZoeErrors) ZoeErrors.capture(error, { zone: 'data', context: "Error saving deleted item: " });
        showToast("⚠️ បរាជ័យក្នុងការ Save ធុងសំរាមទៅ Firebase!");
        throw error;
    });
}

const beepResumes = new WeakMap<AudioContext, Promise<void>>();
const beepEnds = new WeakMap<AudioContext, number>();

function beepContext() {
    if (!uiState.globalAudioCtx || uiState.globalAudioCtx.state === 'closed') {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
            uiState.globalAudioCtx = new AudioContextClass();
        }
    }
    return uiState.globalAudioCtx;
}

function resumeBeepContext(ctx: AudioContext) {
    let pending = beepResumes.get(ctx);
    if (!pending) {
        pending = ctx.resume().finally(() => { beepResumes.delete(ctx); });
        beepResumes.set(ctx, pending);
    }
    return pending;
}

export function primeBeep() {
    try {
        const ctx = beepContext();
        if (ctx && ctx.state === 'suspended') resumeBeepContext(ctx).catch(quietly('history-write'));
    } catch (e) { quietFailure('history-write', e); }
}

export function playBeep() {
    if (isNativeAndroid()) {
        void playNativeScanBeep().then((played) => { if (!played) playWebBeep(); });
        return;
    }
    playWebBeep();
}

function playWebBeep() {
    try {
        const ctx = beepContext();
        if (!ctx) return;

        if (ctx.state === 'suspended') {
            resumeBeepContext(ctx).then(() => {
                if (uiState.globalAudioCtx === ctx) executeBeepSound(ctx);
            }).catch(quietly('history-write'));
        } else if (ctx.state === 'running') {
            executeBeepSound(ctx);
        }
    } catch (e) { quietFailure('history-write', e); }
}

export function executeBeepSound(audioCtx: AudioContext) {
    try {
        if (audioCtx.state !== 'running') return;
        const now = audioCtx.currentTime;
        if (now < (beepEnds.get(audioCtx) ?? 0)) return;
        const end = now + 0.15;
        const oscillator = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = 800;
        gainNode.gain.setValueAtTime(0, now);
        gainNode.gain.linearRampToValueAtTime(1, now + 0.01);
        gainNode.gain.setValueAtTime(1, now + 0.13);
        gainNode.gain.linearRampToValueAtTime(0, end);
        oscillator.onended = () => {
            oscillator.disconnect();
            gainNode.disconnect();
            if (beepEnds.get(audioCtx) === end) beepEnds.delete(audioCtx);
        };
        oscillator.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        oscillator.start();
        oscillator.stop(end);
        beepEnds.set(audioCtx, end);
    } catch (e) { quietFailure('history-write', e); }
}
