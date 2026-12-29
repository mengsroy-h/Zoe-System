import { fieldHasBadInput, fieldValue, focusField, focusFieldSoon, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { dataState, firebaseState, scanState, uiState } from '../core/state';
import { getServerNow } from '../core/clock';
import { sessionUserActionAllowed } from '../core/session-verification';
import { appLocalStore, safeStoreSet } from '../core/storage';
import { latinDigits, normalizeStoredPhone } from '../core/text';
import { getFormattedClockTime, getFormattedDate, safeFocusScanner } from '../core/timezone';
import { applyBarcodeCloseState, barcodeEntriesOf, generateUniqueId, normalizeBarcodesOf, recalcItemMoneyFromBarcodes } from '../domain/barcode';
import { addRevenueToDailyAndMonthlyRecord, correctRevenueLedgerToActual, revertRevenueLedgerDelta, ledgerCompanionState, ledgerDeltaCompanion } from '../domain/ledger';
import { claimBarcodeInRegistry, isBarcodeAlreadyUsed, releaseBarcodesInRegistry, releaseLateBarcodeClaim } from '../domain/registry';
import { armLookupFocus, attemptAutoLookup, clearLookupStatus, fillEmptyLookupFields, lookupAnswersHeldWhileSaving, takeHeldLookupAnswer } from './auto-lookup';
import { handleLockerScan } from './locker-assign';
import { warmZtoLookupProxyNow } from './lookup-api';
import { handleRemoveScan } from './scan-remove';
import { showScannedPhone } from './phone-view';
import { SCAN_QUEUE_MODE, enqueueScannedBarcode, returnCancelledScan, scanQueueActive } from './scan-queue';
import { updateRecentPhonesList } from '../services/db-listeners';
import { mergeBarcodeIntoHistoryItem, playBeep, saveSingleHistoryItemToFirebase } from '../services/history-write';
import { withTimeout } from '../services/network';
import { probeDatabaseLiveness } from '../services/connection';
import { finishPendingScan, notePendingScan, pendingScanIsCurrent, preparePendingScan, releasePendingScan, releasePendingScanAfter, scanEvidenceRefusalText, settlePendingScanRelease, type PendingScanHandle } from '../services/scan-pending';
import { cancelScanOperation, claimScanOperation, commitScanBatchOnServer, saveScanOperation, scanCommitItem, scanImportCollectedOwned } from '../services/scan-operation';
import { TX_OUTCOME_MAX_GAP_MS, TX_ROOT_READ_TIMEOUT_MS } from '../services/tx-outcome';
import { writeLocked } from '../services/write-lock';
import { refreshCurrentHistoryView } from '../ui/history-refresh';
import { closeModal, openModalHelper } from '../ui/modal';
import { rejectScanAndRefocus } from '../ui/modal-stack';
import { showToast } from '../ui/toast';
import { currentScanSource, sheetLookupConnected, ztoLookupConnected } from './data-source';
import { readRestoreServerNode } from '../services/server-node';
import { getLookupApiConfig } from '../services/lookup-mode';
import type { BackendDatabase, BackendSdk, CaughtFailure } from '../services/backend-types';
import type { ParcelRow } from '../domain/parcel';
import type { LedgerCompanion } from '../domain/ledger';

type HeldAnswer = { phone?: unknown; cod?: unknown; dod?: unknown } | null | undefined;
type ScanFailure = CaughtFailure & { scanReleaseHandled?: boolean; scanSettlement?: Promise<unknown> | null };
type PendingScanSession = typeof scanState.pendingScanSession;
type ServerSave = {
    barcode: string;
    phone: string;
    locker: string;
    cod: number;
    dod: number;
    current: () => boolean;
    evidence: PendingScanHandle | null;
    claimStarted: boolean;
    claim: string | null;
    lateSave: Promise<unknown> | null;
    released: boolean;
    outcome: ScanConfirmationOutcome;
};

export const SCAN_MONEY_MAX = 100000;
export const SCAN_COMMIT_NOT_STARTED = new Set(['busy', 'held', 'failed', 'duplicate_in_batch']);

export type ScanConfirmationOutcome = 'saving' | 'saved' | 'pending' | 'skipped' | 'unsaved';
type ServerScanOutcome = 'saved' | 'taken' | 'refused' | 'held' | 'pending' | null;

async function commitScanOnServer(handle: PendingScanHandle, phone: string, locker: string, closedAt: number, current: () => boolean): Promise<ServerScanOutcome> {
    const item = await scanCommitItem(handle, phone, locker, closedAt, generateUniqueId());
    let out;
    try {
        out = await commitScanBatchOnServer(handle.db, [item], current);
    } catch (error) {
        if (pendingScanIsCurrent(handle)) { try { notePendingScan(handle, 'hold'); } catch (e) {} }
        return 'pending';
    }
    if (!out) return null;
    const result = out.results[0];
    if (!pendingScanIsCurrent(handle)) return 'pending';
    if (result.status === 'applied' || result.status === 'replayed') {
        finishPendingScan(handle, 'saved-and-ledger-confirmed');
        return 'saved';
    }
    if (result.status === 'taken') {
        finishPendingScan(handle, 'not-started');
        return 'taken';
    }
    if (result.status === 'bad_request') {
        if (finishPendingScan(handle, 'not-started')) returnCancelledScan(handle.record);
        return 'refused';
    }
    if (SCAN_COMMIT_NOT_STARTED.has(result.status) && finishPendingScan(handle, 'not-started')) {
        returnCancelledScan(handle.record);
        return result.status === 'busy' || result.status === 'held' ? 'held' : 'refused';
    }
    try { notePendingScan(handle, 'hold'); } catch (e) {}
    return result.status === 'busy' || result.status === 'held' || result.status === 'in_progress' ? 'held' : 'pending';
}
type ScanReport = (outcome: ScanConfirmationOutcome, typed?: { phone: string; cod: number; dod: number }) => void;
const scanConfirmationReports = new WeakMap<object, ScanReport>();
const queueFillSessions = new WeakSet<object>();

export interface ManualScanFill {
    phone?: string;
    cod?: number;
    dod?: number;
    src?: 'zto' | 'sheet';
}

export function triggerScanAction(barcode: unknown, report?: ScanReport, manual?: ManualScanFill) {
    if (!sessionUserActionAllowed('scan')) return;
    if (uiState.isModalOpen) return;

    let cleanBarcode = latinDigits(String(barcode || '')).trim();
    if (!cleanBarcode) return;

    if (uiState.entryScanMode === 'phone') {
        showScannedPhone(cleanBarcode);
        safeFocusScanner();
        return;
    }

    const toQueue = uiState.entryScanMode !== 'locker' && uiState.entryScanMode !== 'remove' && !manual && !report && scanQueueActive();
    if (!toQueue && writeLocked(`Barcode (${cleanBarcode}) ៖ `)) {
        if (navigator.vibrate) navigator.vibrate([100, 60, 100]);
        safeFocusScanner();
        return;
    }

    if (uiState.entryScanMode === 'locker') {
        handleLockerScan(cleanBarcode);
        return;
    }

    if (uiState.entryScanMode === 'remove') {
        handleRemoveScan(cleanBarcode);
        return;
    }

    if (isBarcodeAlreadyUsed(cleanBarcode)) {
        showToast(`⚠️ លេខ Barcode នេះ (${cleanBarcode}) មានក្នុងប្រព័ន្ធរួចហើយ!`);
        if (navigator.vibrate) navigator.vibrate([100, 60, 100]);
        safeFocusScanner();
        return;
    }

    if (toQueue) {
        enqueueScannedBarcode(cleanBarcode);
        safeFocusScanner();
        return;
    }

    playBeep();
    if (navigator.vibrate) navigator.vibrate(150);

    scanState.pendingBarcode = cleanBarcode;
    scanState.pendingScanSession = { db: firebaseState.db as BackendDatabase, auth: firebaseState.authGeneration, ...(firebaseState.auth?.currentUser ? {} : { early: true }) };
    if (report) scanConfirmationReports.set(scanState.pendingScanSession, report);
    if (manual) queueFillSessions.add(scanState.pendingScanSession);
    scanState.phoneModalTyped = false;
    scanState.pendingScanSource = currentScanSource();
    viewState.scanMoneyLocked = scanState.pendingScanSource === 'zto';
    viewState.modalBarcodeText = cleanBarcode;
    const filled = manual && (manual.src ? manual.src === scanState.pendingScanSource : !((manual.cod as number) > 0) && !((manual.dod as number) > 0)) ? manual : null;
    scanState.pendingZtoAnswered = !!filled && filled.src === 'zto';

    setFieldValue('modalPhoneInput', manual && manual.phone ? manual.phone : "");

    setFieldValue('modalLockerInput', uiState.lastEnteredLocker);

    setFieldValue('modalCodInput', filled && (filled.cod as number) > 0 ? String(filled.cod) : "");
    setFieldValue('modalDodInput', filled && (filled.dod as number) > 0 ? String(filled.dod) : "");

    clearLookupStatus();
    openModalHelper('phoneModal');
    const focusPhoneSoon = () => focusFieldSoon('modalPhoneInput', 150, () => scanState.pendingBarcode === cleanBarcode && !scanState.phoneModalTyped);
    if (filled) {
        focusPhoneSoon();
        return;
    }
    const lookupPromise = attemptAutoLookup(cleanBarcode);

    const lookupCfg = getLookupApiConfig();
    if (!lookupCfg || !lookupCfg.enabled) {
        focusPhoneSoon();
    } else {
        armLookupFocus('modalPhoneInput', cleanBarcode, lookupPromise);
    }
}

export function notePhoneModalInput() {
    if (scanState.pendingBarcode) scanState.phoneModalTyped = true;
}

export function dropOptimisticBarcode(code: string | null | undefined) {
    if (!code) return;
    for (let i = dataState.scanHistory.length - 1; i >= 0; i--) {
        const item = dataState.scanHistory[i];
        if (!item || !Array.isArray(item.barcodes)) continue;
        const at = item.barcodes.findIndex((b) => b && b.code === code);
        if (at === -1) continue;
        item.barcodes.splice(at, 1);
        if (!item.barcodes.length) { dataState.scanHistory.splice(i, 1); return; }
        item.count = item.barcodes.length;
        recalcItemMoneyFromBarcodes(item);
        return;
    }
}

function heldLookupMoneyOf(value: unknown) {
    const n = parseFloat(value as string);
    if (!Number.isFinite(n)) return null;
    return n > 0 ? Math.round(n * 100) / 100 : 0;
}

export function warnHeldLookupMoney(held: HeldAnswer, barcode: string, cod: number, dod: number) {
    if (!held) return false;
    const heldCod = heldLookupMoneyOf(held.cod);
    const heldDod = heldLookupMoneyOf(held.dod);
    if (!((heldCod as number) > 0) && !((heldDod as number) > 0)) return false;
    if ((heldCod === null || heldCod === cod) && (heldDod === null || heldDod === dod)) return false;
    const shown = (v: number | null) => (v === null ? '—' : String(v));
    const source = ztoLookupConnected() ? 'ZTO' : sheetLookupConnected() ? 'Sheet' : 'Lookup';
    const fix = source === 'ZTO' ? 'សូមពិនិត្យកញ្ចប់នេះ។' : source === 'Sheet' ? 'កែទឹកប្រាក់បានតាម «កែតម្លៃកញ្ចប់»។' : 'កែទឹកប្រាក់បានតាម «កែតម្លៃកញ្ចប់» ពេលភ្ជាប់ Sheet Lookup។';
    showToast(`⚠️ ${source} បង្ហាញ COD ${shown(heldCod)} · DOD ${shown(heldDod)} — កញ្ចប់ (${barcode}) បានរក្សាទុកតាមតម្លៃដែលបានបញ្ចូល (COD ${cod} · DOD ${dod})។ ${fix}`);
    return true;
}

function dropPendingScan() {
    const code = scanState.pendingBarcode;
    scanState.pendingBarcode = '';
    scanState.pendingScanSession = null;
    return code;
}

function pendingScanRefused(opened: PendingScanSession) {
    if (opened && (opened.db !== firebaseState.db || opened.auth !== firebaseState.authGeneration)) {
        const code = dropPendingScan();
        rejectScanAndRefocus(`⚠️ ហាង ឬគណនីបានប្តូរ — កញ្ចប់ (${code}) មិនត្រូវបានរក្សាទុកទេ។ សូមស្កេនម្ដងទៀត។`);
        return true;
    }
    if (scanState.pendingScanSource && scanState.pendingScanSource !== currentScanSource()) {
        const code = dropPendingScan();
        if (opened?.early && scanQueueActive()) {
            closeModal('phoneModal');
            if (enqueueScannedBarcode(code)) showToast(`ℹ️ កញ្ចប់ (${code}) បានដាក់ចូលជួរ «📥» ដើម្បីរកលេខទូរស័ព្ទ និងតម្លៃ`);
            safeFocusScanner();
            return true;
        }
        rejectScanAndRefocus(`⚠️ ការភ្ជាប់ Lookup បានប្តូរ (ZTO ↔ Sheet) — កញ្ចប់ (${code}) មិនត្រូវបានរក្សាទុកទេ។ សូមស្កេនម្ដងទៀត។`);
        return true;
    }
    if (scanState.pendingScanSource === 'zto' && !scanState.pendingZtoAnswered
        && !fieldValue('modalCodInput').trim() && !fieldValue('modalDodInput').trim()) {
        const code = dropPendingScan();
        closeModal('phoneModal');
        const queued = !!code && scanQueueActive() && enqueueScannedBarcode(code);
        showToast(queued
            ? `⏳ ZTO មិនទាន់ឆ្លើយ COD · DOD នៃកញ្ចប់ (${code}) — បានដាក់ចូលជួរ «📥» ដើម្បីរកពី ZTO ម្តងទៀត`
            : `⚠️ ZTO មិនទាន់ឆ្លើយ COD · DOD នៃកញ្ចប់ (${code}) — មិនបានរក្សាទុកទេ ៖ សូមស្កេនម្ដងទៀត`);
        safeFocusScanner();
        return true;
    }
    return false;
}

function readTypedScan(isSkip: boolean) {
    let phone = isSkip ? "គ្មានលេខ" : normalizeStoredPhone(fieldValue('modalPhoneInput'));
    let rawLocker = fieldValue('modalLockerInput').trim();
    let locker = rawLocker;
    const badField = fieldHasBadInput('modalCodInput') ? 'modalCodInput' : (fieldHasBadInput('modalDodInput') ? 'modalDodInput' : null);
    if (badField) {
        const label = badField === 'modalCodInput' ? 'COD' : 'DOD';
        showToast(`⚠️ ${label} មិនមែនជាលេខត្រឹមត្រូវទេ។ មិនបានរក្សាទុកទេ ៖ សូមកែ ${label} ហើយចុច «យល់ព្រម» ម្ដងទៀត។`);
        focusField(badField);
        return null;
    }
    let cod = Math.round((parseFloat(fieldValue('modalCodInput')) || 0) * 100) / 100;
    let dod = Math.round((parseFloat(fieldValue('modalDodInput')) || 0) * 100) / 100;

    const negative = cod < 0 ? 'modalCodInput' : (dod < 0 ? 'modalDodInput' : null);
    if (negative) {
        const label = negative === 'modalCodInput' ? 'COD' : 'DOD';
        showToast(`⚠️ ${label} មិនអាចតិចជាង 0 ទេ។ មិនបានរក្សាទុកទេ ៖ សូមកែ ${label} ហើយចុច «យល់ព្រម» ម្ដងទៀត។`);
        focusField(negative);
        return null;
    }
    if (!Number.isFinite(cod)) cod = 0;
    if (!Number.isFinite(dod)) dod = 0;

    const oversized = cod > SCAN_MONEY_MAX ? 'modalCodInput' : (dod > SCAN_MONEY_MAX ? 'modalDodInput' : null);
    if (oversized) {
        const label = oversized === 'modalCodInput' ? 'COD' : 'DOD';
        const amount = oversized === 'modalCodInput' ? cod : dod;
        showToast(`⚠️ ${label} $${amount} ធំខុសធម្មតា (លើស $${SCAN_MONEY_MAX}) — ប្រហែលជាលេខ Barcode ឬលេខទូរស័ព្ទចូលខុសប្រអប់។ មិនបានរក្សាទុកទេ ៖ សូមកែ ${label} ហើយចុច «យល់ព្រម» ម្ដងទៀត។`);
        focusField(oversized);
        return null;
    }

    if (isSkip || !phone) {
        phone = "គ្មានលេខ";
    }
    if (!locker) {
        locker = "N/A";
    } else {
        uiState.lastEnteredLocker = rawLocker;
        safeStoreSet(appLocalStore, 'last_entered_locker', rawLocker);
    }
    return { phone, locker, cod, dod };
}

function scanTakenText(barcode: string) {
    return `⚠️ លេខ Barcode នេះ (${barcode}) ត្រូវបានបញ្ចូលរួចហើយ! (ប្រហែលមកពី device ផ្សេង) សូមស្កេនម្ដងទៀត។`;
}

function releaseScanModal(save: ServerSave) {
    if (save.released) return;
    save.released = true;
    if (!save.current()) return;
    viewState.phoneModalBusy = false;
    warmZtoLookupProxyNow();
    const heldAnswer: HeldAnswer = takeHeldLookupAnswer(scanState.pendingBarcode);
    if (heldAnswer) fillEmptyLookupFields(heldAnswer.phone, heldAnswer.cod, heldAnswer.dod);
}

function announceServerSave(save: ServerSave, outcome: ServerScanOutcome, heldAnswer: HeldAnswer) {
    const { barcode, cod, dod } = save;
    if (outcome === 'saved') {
        refreshCurrentHistoryView();
        updateRecentPhonesList();
        showToast(`✅ (${barcode}) រក្សាទុកបានជោគជ័យ!`);
        warnHeldLookupMoney(heldAnswer, barcode, cod, dod);
    } else if (outcome === 'taken') {
        showToast(scanTakenText(barcode));
    } else if (outcome === 'refused') {
        showToast(`⚠️ រក្សាទុកបរាជ័យ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងស្កេន (${barcode}) ម្ដងទៀត។`);
    } else if (outcome === 'held') {
        showToast(`⚠️ (${barcode}) មិនទាន់រក្សាទុក — ជួររបស់អតិថិជននេះកំពុងជាប់ប្រតិបត្តិការផ្សេង ឬស្ថិតិប្រាក់ត្រូវផ្ទៀង។ សូមរង់ចាំបន្តិច ហើយស្កេនម្ដងទៀត។`);
    } else {
        showToast(`⏳ មិនទាន់ដឹងថា (${barcode}) បានរក្សាទុកឬអត់ទេ — App នឹងបង្ហាញតាម Server ពេលភ្ជាប់វិញ។ កុំស្កេនម្ដងទៀត។`);
    }
}

function startServerSave(save: ServerSave) {
    const { evidence, phone, locker, current } = save, sdk = (evidence as PendingScanHandle).sdk;
    if (!sdk || sdk.__supabase !== true || typeof sdk.commitScanOperations !== 'function') return null;
    return commitScanOnServer(evidence as PendingScanHandle, phone, locker, 0, current);
}

function followLateServerSave(save: ServerSave, serverSave: Promise<ServerScanOutcome>) {
    const { barcode, evidence, current } = save;
    save.lateSave = serverSave;
    probeDatabaseLiveness('save');
    const heldAnswer = takeHeldLookupAnswer(barcode);
    serverSave.then((late) => {
        if (!current()) return;
        const notSent = late === null && finishPendingScan(evidence, 'not-started');
        if (notSent) returnCancelledScan((evidence as PendingScanHandle).record);
        announceServerSave(save, notSent ? 'refused' : late, heldAnswer);
    }, () => {});
    closeModal('phoneModal');
    showToast(`⏳ កំពុងរក្សាទុក (${barcode})… សូមកុំស្កេនម្ដងទៀត។`);
}

function settleServerSave(save: ServerSave, server: ServerScanOutcome) {
    if (server === 'taken') {
        save.outcome = 'skipped';
        rejectScanAndRefocus(scanTakenText(save.barcode));
        return true;
    }
    if (server !== null) {
        const heldAnswer = takeHeldLookupAnswer(save.barcode);
        closeModal('phoneModal');
        releaseScanModal(save);
        if (server === 'saved') save.outcome = 'saved';
        else if (server === 'refused') save.outcome = 'skipped';
        announceServerSave(save, server, heldAnswer);
        return true;
    }
    return false;
}

function scanClaimRefused(save: ServerSave, claim: string) {
    const { barcode, evidence } = save;
    if (claim === 'taken') {
        save.outcome = 'skipped';
        if ((evidence as PendingScanHandle).record.v !== 2) finishPendingScan(evidence, 'not-started');
        rejectScanAndRefocus(scanTakenText(barcode));
        return true;
    }

    if (claim !== 'claimed') {
        rejectScanAndRefocus(`⚠️ មិនអាចផ្ទៀងផ្ទាត់ថា (${barcode}) ស្ទួនឬអត់ទេ (ទិន្នន័យមិនទាន់មកដល់) — សូមរង់ចាំបន្តិច ហើយស្កេនម្ដងទៀត។`);
        return true;
    }
    return false;
}

function markScanClaimed(save: ServerSave) {
    const { evidence, current } = save;
    try { notePendingScan(evidence, 'claimed'); }
    catch (error) {
        if (current() && pendingScanIsCurrent(evidence)) (error as ScanFailure).scanSettlement = cancelScanOperation(evidence);
        throw error;
    }
}

function rollbackFailedSave(save: ServerSave, error?: unknown) {
    const { barcode, evidence, current } = save;
    if (!current()) return;
    if ((evidence as PendingScanHandle).record.v === 2) { cancelScanOperation(evidence as PendingScanHandle); return; }
    if (save.claim === 'claimed' && !(error as ScanFailure | null | undefined)?.scanReleaseHandled) releaseBarcodesInRegistry([barcode]);
    dropOptimisticBarcode(barcode);
    refreshCurrentHistoryView();
}

function followLateSave(save: ServerSave, savePromise: Promise<unknown>, heldAnswer: HeldAnswer) {
    const { barcode, cod, dod, current } = save;
    probeDatabaseLiveness('save');
    savePromise.then((lateStatus) => {
        if (!current()) return;
        if (lateStatus === true) showToast(`✅ (${barcode}) រក្សាទុកបានជោគជ័យ!`);
        if (lateStatus === true || lateStatus === false) warnHeldLookupMoney(heldAnswer, barcode, cod, dod);
        refreshCurrentHistoryView();
    }, (lateErr) => {
        if (!current()) return;
        rollbackFailedSave(save, lateErr);
        if (!(lateErr as ScanFailure | null | undefined)?.scanSettlement) showToast(`⚠️ រក្សាទុក (${barcode}) បរាជ័យ! សូមស្កេនម្ដងទៀត។`);
        if (window.ZoeErrors) ZoeErrors.capture(lateErr, { zone: 'data', context: 'savePhoneAndSave late write' });
    });
    showToast(`⏳ កំពុងរក្សាទុក (${barcode})… សូមកុំស្កេនម្ដងទៀត។`);
}

function announceScanFailure(save: ServerSave, e: ScanFailure | null | undefined) {
    const { barcode, evidence, claimStarted, current } = save;
    if (!claimStarted) save.outcome = 'skipped';
    if (evidence && !claimStarted) finishPendingScan(evidence, 'not-started');
    if (!current()) return;
    if (e && e.scanSettlement) return;
    showToast(e && e.code === 'scan_evidence_unavailable'
        ? scanEvidenceRefusalText(e)
        : `⚠️ រក្សាទុកបរាជ័យ! សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត ហើយសាកល្បងស្កេន (${barcode}) ម្ដងទៀត។`);
}

export async function confirmPhone(isSkip = false) {
    if (viewState.phoneModalBusy) return;
    const opened = scanState.pendingScanSession;
    if (pendingScanRefused(opened)) return;
    const operationDb = firebaseState.db;
    const operationAuth = firebaseState.authGeneration;
    const current = () => operationDb === firebaseState.db && operationAuth === firebaseState.authGeneration;
    const typedScan = readTypedScan(isSkip);
    if (!typedScan) return;
    const { phone, locker, cod, dod } = typedScan;

    const barcode = scanState.pendingBarcode;
    if (!barcode) {
        closeModal('phoneModal');
        showToast(`⚠️ សូមស្កេនម្ដងទៀត។`);
        return;
    }

    if (isBarcodeAlreadyUsed(barcode)) {
        rejectScanAndRefocus(scanTakenText(barcode));
        return;
    }

    const report = opened ? scanConfirmationReports.get(opened) : undefined;
    const typed = { phone: phone === "គ្មានលេខ" ? '' : phone, cod, dod };
    report?.('saving', typed);
    viewState.phoneModalBusy = true;
    lookupAnswersHeldWhileSaving.clear();
    const save: ServerSave = { barcode, phone, locker, cod, dod, current, evidence: null, claimStarted: false, claim: null, lateSave: null, released: false,
        outcome: 'pending' };
    try {
        save.evidence = preparePendingScan(barcode, cod, dod, 0, opened && queueFillSessions.has(opened) ? SCAN_QUEUE_MODE : 'interactive', 2, undefined, undefined, undefined, scanState.pendingScanSource || undefined);
        notePendingScan(save.evidence, 'claim-pending');
        save.claimStarted = true;
        const serverSave = startServerSave(save);
        if (serverSave) {
            let server: ServerScanOutcome;
            try {
                server = await withTimeout(serverSave, 15000, 'Save timed out');
            } catch (serverError) {
                if (current()) followLateServerSave(save, serverSave);
                return;
            }
            if (!current()) return;
            if (settleServerSave(save, server)) return;
        }
        const claimPromise = claimBarcodeInRegistry(barcode, save.evidence);
        try {
            save.claim = await withTimeout(claimPromise, 15000, 'Barcode claim timed out');
        } catch (claimError) {
            if (current()) releaseLateBarcodeClaim(claimPromise, barcode, save.evidence);
            probeDatabaseLiveness('claim');
            throw claimError;
        }
        if (!current()) return;
        if (scanClaimRefused(save, save.claim)) return;
        markScanClaimed(save);

        const savePromise = addOrUpdateEntry(barcode, phone, cod, dod, locker, save.evidence.record.createdAt, 0, save.evidence);
        save.lateSave = savePromise;
        const heldAnswer = takeHeldLookupAnswer(barcode);
        closeModal('phoneModal');
        releaseScanModal(save);
        try {
            const saveStatus = await withTimeout(savePromise, 15000, 'Save timed out');
            save.lateSave = null;
            if (!current()) return;
            if (saveStatus === true) save.outcome = 'saved';
            if (saveStatus !== true) {
                if (saveStatus === false) warnHeldLookupMoney(heldAnswer, barcode, cod, dod);
                refreshCurrentHistoryView();
                return;
            }
        } catch (saveError) {
            if (!saveError || (saveError as Error).message !== 'Save timed out') save.lateSave = null;
            if (!current()) return;
            if (saveError && (saveError as Error).message === 'Save timed out') {
                followLateSave(save, savePromise, heldAnswer);
                return;
            }
            rollbackFailedSave(save, saveError);
            throw saveError;
        }

        showToast(`✅ (${barcode}) រក្សាទុកបានជោគជ័យ!`);
        warnHeldLookupMoney(heldAnswer, barcode, cod, dod);
    } catch (e) {
        announceScanFailure(save, e as ScanFailure | null | undefined);
    } finally {
        releasePendingScanAfter(save.evidence, save.lateSave);
        releaseScanModal(save);
        if (current()) report?.(save.outcome === 'pending' && save.evidence?.unsaved ? 'unsaved' : save.outcome, typed);
    }
}

export const SCAN_SAVE_LANE_WAIT_MS = 30000;

const scanSaveLanes = new WeakMap<object, Map<string, Promise<void>>>();

export function inScanSaveLane<T>(db: object | null | undefined, key: string, task: () => Promise<T>): Promise<T> {
    if (!key || !db || typeof db !== 'object') return task();
    let lanes = scanSaveLanes.get(db);
    if (!lanes) { lanes = new Map(); scanSaveLanes.set(db, lanes); }
    const prior = lanes.get(key);
    const ready = prior ? new Promise<void>((resolve) => {
        const ceiling = setTimeout(resolve, SCAN_SAVE_LANE_WAIT_MS);
        prior.then(() => { clearTimeout(ceiling); resolve(); });
    }) : Promise.resolve();
    const result = ready.then(task);
    const tail = result.then(() => {}, () => {});
    lanes.set(key, tail);
    tail.then(() => { if (lanes.get(key) === tail) lanes.delete(key); });
    return result;
}

export const SCAN_SETTLE_READ_TRIES = 3;

export const SCAN_SETTLE_READ_GAP_MS = 1000;

export function addOrUpdateEntry(barcode: string, phone: string, cod: number, dod: number, locker = "N/A", stampMs: number | string | null | undefined = 0, closedAtMs = 0, preparedScan?: PendingScanHandle | null): Promise<boolean | 'unknown' | null> {
    if (!preparedScan || preparedScan.record?.v === 2) {
        let handle = preparedScan as PendingScanHandle;
        try {
            if (!handle) handle = preparePendingScan(barcode, cod, dod, stampMs, 'direct', 2);
            const identity = handle.record;
            if (identity.barcode !== barcode || identity.cod !== cod || identity.dod !== dod
                || Number(stampMs) > 0 && identity.createdAt !== Number(stampMs)) throw new Error('Scan evidence identity changed');
        } catch (error) { return Promise.reject(error); }
        const run = async () => {
            if (!preparedScan) notePendingScan(handle, 'claim-pending');
            const sdk = handle.sdk;
            if (handle.record.importProof === undefined && !!sdk && sdk.__supabase === true && typeof sdk.commitScanOperations === 'function') {
                const server = await commitScanOnServer(handle, phone, locker, closedAtMs, () => pendingScanIsCurrent(handle));
                if (server === 'saved') return true;
                if (server !== null) return 'unknown';
            }
            if (!preparedScan) {
                const claim = await claimScanOperation(handle, barcode);
                if (claim !== 'claimed') return 'unknown';
                notePendingScan(handle, 'claimed');
            }
            return saveScanOperation(handle, phone, locker, closedAtMs);
        };
        const lane = phone === "គ្មានលេខ" ? '' : [phone, handle.record.scanDate, Number(closedAtMs) > 0 ? 1 : 0].join('|');
        return inScanSaveLane(handle.db, lane, run).finally(() => {
            if (!scanImportCollectedOwned(handle)) releasePendingScan(handle);
        });
    }
    let savePromise;
    const stamp = Number(stampMs);
    const currentTimeMillis = isFinite(stamp) && stamp > 0 ? stamp : getServerNow();
    const closeStamp = Number(closedAtMs);
    const bornClosed = isFinite(closeStamp) && closeStamp > 0;
    const dateString = getFormattedDate(currentTimeMillis);

    const timeFormatted = getFormattedClockTime(currentTimeMillis);
    const timeString = `${timeFormatted} (${dateString})`;

    let existingIndex = -1;
    if (phone !== "គ្មានលេខ") {
        existingIndex = dataState.scanHistory.findIndex(item => item.phone === phone && item.scanDate === dateString && (bornClosed ? item.isClosed === true : !item.isClosed));
    }

    const targetItemId = existingIndex !== -1 ? dataState.scanHistory[existingIndex].id : generateUniqueId();
    let scanEvidence = preparedScan;
    let evidenceIdentityMatched = false;
    try {
        if (!scanEvidence) scanEvidence = preparePendingScan(barcode, cod, dod, currentTimeMillis);
        const identity = scanEvidence.record;
        if (identity.barcode !== barcode || identity.createdAt !== currentTimeMillis || identity.cod !== cod || identity.dod !== dod) throw new Error('Scan evidence identity changed');
        evidenceIdentityMatched = true;
        notePendingScan(scanEvidence, 'save-pending', targetItemId);
    } catch (error) {
        const failure: Error & ScanFailure = error instanceof Error ? error : new Error(String(error));
        failure.scanReleaseHandled = true;
        if (evidenceIdentityMatched && scanEvidence && scanEvidence.claimed && pendingScanIsCurrent(scanEvidence)) {
            failure.scanSettlement = settlePendingScanRelease(scanEvidence, Promise.resolve(true), () => releaseBarcodesInRegistry([barcode]));
        } else if (!preparedScan && scanEvidence && pendingScanIsCurrent(scanEvidence)) {
            finishPendingScan(scanEvidence, 'not-started');
        }
        releasePendingScan(scanEvidence);
        return Promise.reject(failure);
    }
    const scanRevenueApplied = addRevenueToDailyAndMonthlyRecord(dateString, cod, dod, 1, ledgerDeltaCompanion(targetItemId, barcode, cod, dod, undefined, undefined, currentTimeMillis));
    const scanIsCurrent = () => typeof scanRevenueApplied.isCurrent !== 'function' || scanRevenueApplied.isCurrent();
    const reconcileSavedScanRevenue = () => {
        if (!scanIsCurrent()) return Promise.resolve(false);
        return correctRevenueLedgerToActual(dateString, scanRevenueApplied, cod, dod, 1).then((status) => {
            if (!scanIsCurrent()) return false;
            if (status && status.ok) {
                finishPendingScan(scanEvidence, 'saved-and-ledger-confirmed');
                return true;
            }
            const ledgerErr = new Error('Scanned parcel revenue reconciliation did not commit');
            if (window.ZoeErrors) ZoeErrors.capture(ledgerErr, { zone: 'money', context: 'addOrUpdateEntry ledger reconciliation', barcode });
            showToast(`⚠️ កញ្ចប់ (${barcode}) បានរក្សាទុក ប៉ុន្តែស្ថិតិប្រាក់មិនទាន់ Sync ពេញលេញទេ! សូមប្រាប់ Admin។`);
            return false;
        }, (ledgerErr) => {
            if (!scanIsCurrent()) return false;
            if (window.ZoeErrors) ZoeErrors.capture(ledgerErr, { zone: 'money', context: 'addOrUpdateEntry ledger reconciliation', barcode });
            showToast(`⚠️ កញ្ចប់ (${barcode}) បានរក្សាទុក ប៉ុន្តែស្ថិតិប្រាក់មិនទាន់ Sync ពេញលេញទេ! សូមប្រាប់ Admin។`);
            return false;
        });
    };
    const revertRevenueOnSaveFailure = (err: unknown): never => {
        if (!err || typeof err !== 'object') err = new Error(String(err));
        const reversed = revertRevenueLedgerDelta(scanRevenueApplied);
        (err as ScanFailure).scanReleaseHandled = true;
        (err as ScanFailure).scanSettlement = settlePendingScanRelease(scanEvidence, reversed && reversed.compensation, () => releaseBarcodesInRegistry([barcode]));
        throw err;
    };
    const settleRejectedSave = (err: unknown, undoView: () => void) => {
        if (!scanIsCurrent()) throw err;
        if (!err || (err as ScanFailure).txOutcome !== 'unknown') {
            undoView();
            return revertRevenueOnSaveFailure(err);
        }
        const readApi = firebaseState.fb;
        const readDb = firebaseState.db;
        let otherLifecycleSeen = false;
        const scanCopyMoved = (budgetMs?: number) => Promise.all(['zoew_recently_deleted_cod_dod', 'zoew_scan_history_cod_dod']
            .map((root) => readRestoreServerNode<Record<string, ParcelRow | null>>(readApi as BackendSdk, readDb as BackendDatabase, root, budgetMs)))
            .then((roots) => {
                let otherCopy = false;
                for (const root of roots) {
                    if (!root || typeof root !== 'object') continue;
                    for (const id of Object.keys(root)) for (const { barcode: b } of barcodeEntriesOf(root[id] && (root[id] as ParcelRow).barcodes)) {
                        if (!b || b.code !== barcode) continue;
                        if (Number(b.createdAt) === currentTimeMillis) return 'moved';
                        otherCopy = true;
                        otherLifecycleSeen = true;
                    }
                }
                return otherCopy || otherLifecycleSeen ? 'unread' : 'absent';
            });
        const readScanOutcome = (budgetMs?: number): Promise<string> => Promise.resolve()
            .then(() => readRestoreServerNode<ParcelRow>(readApi as BackendSdk, readDb as BackendDatabase, `zoew_scan_history_cod_dod/${targetItemId}`))
            .then((row) => {
                const state = ledgerCompanionState(row, ledgerDeltaCompanion(targetItemId, barcode, undefined, undefined, undefined, undefined, currentTimeMillis) as LedgerCompanion);
                if (state !== 'absent') return state;
                const otherCopy = barcodeEntriesOf(row && row.barcodes).some(({ barcode: b }) => b && b.code === barcode);
                if (otherCopy) otherLifecycleSeen = true;
                return scanCopyMoved(budgetMs).then((moved) => moved === 'absent' && otherCopy ? 'unread' : moved, () => 'unread');
            }, () => 'unread');
        const settleScanLater = (gap: number) => { setTimeout(() => {
            if (!scanIsCurrent()) return;
            if ((navigator.onLine as boolean) === false) { settleScanLater(SCAN_SETTLE_READ_GAP_MS); return; }
            readScanOutcome(TX_ROOT_READ_TIMEOUT_MS).then((state) => {
                if (!scanIsCurrent()) return;
                if (state === 'unread') { settleScanLater(Math.min(gap * 2, TX_OUTCOME_MAX_GAP_MS)); return; }
                if (state === 'absent') {
                    const reversed = revertRevenueLedgerDelta(scanRevenueApplied);
                    settlePendingScanRelease(scanEvidence, reversed && reversed.compensation, () => releaseBarcodesInRegistry([barcode]));
                    refreshCurrentHistoryView();
                    return;
                }
                reconcileSavedScanRevenue().then((saved) => { if (saved && scanIsCurrent()) showToast(`✅ (${barcode}) រក្សាទុកបានជោគជ័យ!`); });
            });
        }, gap); };
        const decideScanOutcome = (tries: number): Promise<string> => readScanOutcome().then((state) => {
            if (state !== 'unread' || tries <= 1 || !scanIsCurrent() || (navigator.onLine as boolean) === false) return state;
            return new Promise((resolve) => setTimeout(resolve, SCAN_SETTLE_READ_GAP_MS)).then(() => decideScanOutcome(tries - 1));
        });
        return decideScanOutcome(SCAN_SETTLE_READ_TRIES)
            .then((state): boolean | 'unknown' | Promise<boolean> => {
                if (!scanIsCurrent()) throw err;
                if (state === 'absent') {
                    undoView();
                    return revertRevenueOnSaveFailure(err);
                }
                if (state !== 'unread') return reconcileSavedScanRevenue();
                try { notePendingScan(scanEvidence, otherLifecycleSeen ? 'hold' : 'pending'); } catch (e) {}
                if (window.ZoeErrors) ZoeErrors.capture(err, { zone: 'money', context: 'addOrUpdateEntry save outcome unknown', barcode, itemId: targetItemId });
                showToast(`⏳ មិនទាន់ដឹងថា (${barcode}) បានរក្សាទុកឬអត់ទេ — App នឹងបង្ហាញតាម Server ពេលភ្ជាប់វិញ។ កុំស្កេនម្ដងទៀត។`);
                settleScanLater(SCAN_SETTLE_READ_GAP_MS);
                return 'unknown';
            });
    };

    if (existingIndex !== -1) {
        let item = dataState.scanHistory[existingIndex];
        const itemSnapshot = { ...item, barcodes: Array.isArray(item.barcodes) ? item.barcodes.map(b => ({ ...b })) : item.barcodes };
        let mergeAddedBarcode = false;

        const mergeScannedBarcodeInto = (target: ParcelRow) => {
            mergeAddedBarcode = false;
            normalizeBarcodesOf(target);
            if (!Array.isArray(target.barcodes)) return undefined;

            if (!target.barcodes.some(b => b && b.code === barcode)) {
                mergeAddedBarcode = true;
                target.barcodes.push(applyBarcodeCloseState({
                    code: barcode,
                    time: timeString,
                    cod: cod,
                    dod: dod,
                    locker: locker,
                    isClosed: false,
                    isDeducted: false,
                    isFromDeletion: false,
                    createdAt: currentTimeMillis,
                    ...(scanEvidence?.record?.src === 'zto' || scanEvidence?.record?.src === 'sheet' ? { src: scanEvidence.record.src } : {})
                }, bornClosed, closeStamp));
            }

            target.count = target.barcodes.length;
            recalcItemMoneyFromBarcodes(target);
            target.barcode = barcode;
            target.time = timeString;
            target.scanDate = dateString;
            const allClosed = target.barcodes.length > 0 && target.barcodes.every(b => b && b.isClosed === true);
            const latestClose = allClosed ? target.barcodes.reduce((max, b) => Math.max(max, Number(b.closedAt) || 0), 0) : 0;
            target.isClosed = allClosed;
            if (latestClose > 0) target.closedAt = latestClose;
            else if (!allClosed) delete target.closedAt;
            target.isCalled = false;
            return target;
        };

        mergeScannedBarcodeInto(item);

        dataState.scanHistory.splice(existingIndex, 1);
        dataState.scanHistory.push(item);
        savePromise = mergeBarcodeIntoHistoryItem(item.id, mergeScannedBarcodeInto, item)
            .then((committedItem) => {
                if (!scanIsCurrent()) return false;
                if (!mergeAddedBarcode) {
                    const reversed = revertRevenueLedgerDelta(scanRevenueApplied);
                    Promise.resolve(reversed && reversed.compensation).then((done) => {
                        if (done === true && scanIsCurrent()) finishPendingScan(scanEvidence, 'saved-and-ledger-confirmed');
                    });
                    showToast(`⚠️ លេខ Barcode នេះ (${barcode}) មានក្នុងប្រព័ន្ធរួចហើយ!`);
                    return null;
                }
                return reconcileSavedScanRevenue();
            }, (err) => settleRejectedSave(err, () => {
                    const revertIndex = dataState.scanHistory.findIndex(i => i.id === itemSnapshot.id);
                    if (revertIndex !== -1) dataState.scanHistory[revertIndex] = itemSnapshot;
                    refreshCurrentHistoryView();
                }));
    } else {
        let newItem: ParcelRow = {
            id: targetItemId,
            createdAt: currentTimeMillis,
            phone: phone,
            cod: cod,
            dod: dod,
            price: Math.round((cod + dod) * 100) / 100,
            count: 1,
            barcode: barcode,
            barcodes: [applyBarcodeCloseState({ code: barcode, time: timeString, cod: cod, dod: dod, locker: locker, isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: currentTimeMillis, ...(scanEvidence?.record?.src === 'zto' || scanEvidence?.record?.src === 'sheet' ? { src: scanEvidence.record.src } : {}) }, bornClosed, closeStamp)],
            time: timeString,
            scanDate: dateString,
            isClosed: bornClosed,
            isCalled: false
        };
        if (bornClosed) newItem.closedAt = closeStamp;

        dataState.scanHistory.push(newItem);
        savePromise = saveSingleHistoryItemToFirebase(newItem).then(() => reconcileSavedScanRevenue(), (err) => settleRejectedSave(err, () => {}));
    }

    updateRecentPhonesList();
    return savePromise.finally(() => releasePendingScan(scanEvidence));
}
