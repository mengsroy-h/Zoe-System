import { fieldValue, focusField, setFieldValue } from '../app/refs';
import { isRootScreen, modalIsOpen } from '../core/modals';
import { latinDigits } from '../core/text';
import { firebaseState, scanState, uiState } from '../core/state';
import { sessionUserActionAllowed } from '../core/session-verification';
import { viewState } from '../core/view-state';
import { isBarcodeAlreadyUsed } from '../domain/registry';
import { enqueueScannedBarcode, enqueueScannedBarcodes } from './scan-queue';
import { scanQueueActive } from './scan-shared';
import { writeLocked } from '../services/write-lock';
import { closeModal, openModalHelper } from '../ui/modal';
import { showToast } from '../ui/toast';
import { triggerScanAction } from '../core/app-calls';
import { type ScanConfirmationOutcome } from '../core/scan-report';

export const BATCH_SCAN_MAX = 200;

export const SCAN_FLOW_MODALS = ['phoneModal', 'scanRemoveModal', 'locationWarningModal'];

interface BatchRun {
    queue: string[];
    index: number;
    saved: number;
    skipped: number;
    existing: number;
    pending: number;
    confirming: number;
    currentConfirmation: { started: boolean } | null;
    current: string;
    waiting: boolean;
    scanner: boolean;
    mode: string;
    db: unknown;
    auth: number;
    unsubscribe: (() => void) | null;
}

let batchRun: BatchRun | null = null;

export function parseBatchBarcodes(text: unknown) {
    const seen = new Set<string>();
    const codes: string[] = [];
    String(text || '').split(/[\s,;]+/).forEach((raw) => {
        const code = latinDigits(raw).trim();
        if (!code) return;
        const key = code.toUpperCase();
        if (seen.has(key)) return;
        seen.add(key);
        codes.push(code);
    });
    return codes;
}

export function batchScanIsRunning() {
    return batchRun !== null;
}

function batchScanStatusText(run: BatchRun) {
    const done = run.index;
    return (run.scanner ? '📥 ការស្កេនតាមជួរ ' : '📋 កំពុងបញ្ចូល ') + done + '/' + run.queue.length + (run.current ? ' · ' + run.current : '');
}

function renderBatchScanStatus() {
    viewState.batchScanStatus = batchRun ? batchScanStatusText(batchRun) : '';
}

export function updateBatchScanCount() {
    const n = parseBatchBarcodes(fieldValue('batchBarcodeInput')).length;
    viewState.batchScanCountText = n ? n + ' Barcode' : '';
}

export function openBatchScanModal() {
    if (uiState.isModalOpen || batchScanIsRunning()) return;
    if (uiState.entryScanMode !== 'parcel') {
        showToast('⚠️ ការបញ្ចូលច្រើនប្រើបានតែក្នុងរបៀប «បញ្ចូលកញ្ចប់»។');
        return;
    }
    updateBatchScanCount();
    openModalHelper('batchScanModal');
    setTimeout(() => focusField('batchBarcodeInput'), 150);
}

function endBatchScan(reason: 'done' | 'stopped' | 'session' | 'mode' | 'offline') {
    const run = batchRun;
    if (!run) return;
    batchRun = null;
    if (run.unsubscribe) run.unsubscribe();
    viewState.batchScanStatus = '';
    if (reason === 'session') return;
    const left = run.queue.length - run.index;
    if (run.scanner) {
        if (reason === 'done') return;
        const rest = left > 0 ? ' ៖ មិនទាន់ស្កេន ' + left + ' (' + run.queue.slice(run.index).join(', ') + ')' : '';
        showToast((reason === 'mode' ? '⚠️ ការស្កេនតាមជួរឈប់ (ប្តូររបៀបស្កេន)' : 'ℹ️ បានបញ្ឈប់ការស្កេនតាមជួរ') + rest + '។');
        return;
    }
    const parts = ['បញ្ចូល ' + run.saved];
    if (run.existing) parts.push('មានរួច ' + run.existing);
    if (run.skipped) parts.push('រំលង ' + run.skipped);
    const unconfirmed = run.pending + run.confirming;
    if (unconfirmed) parts.push('មិនទាន់បញ្ជាក់ ' + unconfirmed);
    if (left > 0) parts.push('មិនទាន់បញ្ចូល ' + left);
    const head = reason === 'done' ? (unconfirmed ? '⚠️' : '✅') + ' បញ្ចូលច្រើនចប់ ៖ ' : (reason === 'mode' ? '⚠️ ការបញ្ចូលច្រើនឈប់ (ប្តូររបៀបស្កេន) ៖ ' : (reason === 'offline' ? '⚠️ ការបញ្ចូលច្រើនឈប់ (ក្រៅបណ្ដាញ) ៖ ' : 'ℹ️ បានបញ្ឈប់ការបញ្ចូលច្រើន ៖ '));
    showToast(head + parts.join(' · '));
}

function batchSessionIsCurrent(run: BatchRun) {
    return run.db === firebaseState.db && run.auth === firebaseState.authGeneration;
}

function settleCurrent(run: BatchRun) {
    if (!run.current) return;
    if (run.scanner) {
        run.current = '';
        return;
    }
    if (!run.currentConfirmation?.started) run.skipped++;
    run.currentConfirmation = null;
    run.current = '';
}

function currentIsOpen(run: BatchRun) {
    return run.scanner ? uiState.isModalOpen : modalIsOpen('phoneModal');
}

function scanPathBusy() {
    return uiState.isModalOpen || !!uiState.scanRemoveInFlight;
}

function pumpBatchScan() {
    const run = batchRun;
    if (!run) return;
    if (!batchSessionIsCurrent(run)) { endBatchScan('session'); return; }
    if (!sessionUserActionAllowed('scan')) return;
    if (run.waiting) {
        if (currentIsOpen(run)) return;
        run.waiting = false;
        settleCurrent(run);
        renderBatchScanStatus();
    }
    if (scanPathBusy()) return;
    if (uiState.entryScanMode !== run.mode) { endBatchScan('mode'); return; }
    if (!run.scanner && navigator.onLine === false) { endBatchScan('offline'); return; }
    while (run.index < run.queue.length) {
        const code = run.queue[run.index];
        run.index++;
        if (code === undefined) continue;
        if (!run.scanner && isBarcodeAlreadyUsed(code)) { run.existing++; continue; }
        run.current = code;
        renderBatchScanStatus();
        if (run.scanner) triggerScanAction(code);
        else {
            const confirmation: { started: boolean; outcome?: ScanConfirmationOutcome } = { started: false };
            run.currentConfirmation = confirmation;
            triggerScanAction(code, (outcome) => {
                if (batchRun !== run || !batchSessionIsCurrent(run)) return;
                if (confirmation.outcome === 'saving') run.confirming--;
                else if (confirmation.outcome === 'saved') run.saved--;
                else if (confirmation.outcome === 'skipped') run.skipped--;
                else if (confirmation.outcome === 'pending') run.pending--;
                confirmation.outcome = outcome;
                if (outcome === 'saving') {
                    confirmation.started = true;
                    run.confirming++;
                    return;
                }
                if (!confirmation.started) return;
                if (outcome === 'saved') run.saved++;
                else if (outcome === 'skipped') run.skipped++;
                else run.pending++;
                queueMicrotask(() => { if (batchRun === run) pumpBatchScan(); });
            });
        }
        if (currentIsOpen(run)) { run.waiting = true; return; }
        settleCurrent(run);
        if (scanPathBusy()) return;
    }
    if (run.confirming === 0) endBatchScan('done');
}

function beginRun(codes: string[], scanner: boolean) {
    const run: BatchRun = {
        queue: codes, index: 0, saved: 0, skipped: 0, existing: 0, pending: 0, confirming: 0, currentConfirmation: null, current: '', waiting: false,
        scanner, mode: scanner ? String(uiState.entryScanMode || 'parcel') : 'parcel',
        db: firebaseState.db, auth: firebaseState.authGeneration, unsubscribe: null
    };
    batchRun = run;
    const pump = () => { if (batchRun === run) pumpBatchScan(); };
    const stopUi = uiState.subscribe(pump);
    const stopSession = firebaseState.subscribe(pump);
    run.unsubscribe = () => { stopUi(); stopSession(); };
    renderBatchScanStatus();
    pumpBatchScan();
}

export function queueScannedCode(raw: string): boolean {
    const code = latinDigits(String(raw || '')).trim();
    if (!code) return false;
    const key = code.toUpperCase();
    const open = Array.isArray(uiState.modalStack) ? uiState.modalStack : [];
    const top = open[open.length - 1];
    if (isRootScreen(top || null)) {
        showToast(`⚠️ Barcode (${code}) មិនបានបញ្ចូល — សូមបញ្ចប់ផ្ទាំងនេះសិន រួចស្កេនម្ដងទៀត។`);
        return false;
    }
    if (uiState.currentAppPage !== 'entry') {
        showToast(`⚠️ Barcode (${code}) មិនបានបញ្ចូល — សូមស្កេននៅទំព័រស្កេន។`);
        return false;
    }
    const shown = modalIsOpen('phoneModal') ? scanState.pendingBarcode : (modalIsOpen('scanRemoveModal') && uiState.pendingScannedRemoval ? uiState.pendingScannedRemoval.barcodeCode : '');
    if (String(shown || '').trim().toUpperCase() === key) {
        showToast(`ℹ️ Barcode (${code}) កំពុងបើកនៅផ្ទាំងនេះរួចហើយ។`);
        return false;
    }
    const run = batchRun;
    if (!run && uiState.entryScanMode === 'parcel' && scanQueueActive()
        && (!top || SCAN_FLOW_MODALS.indexOf(top) !== -1 || top === 'scanQueueModal')) {
        return enqueueScannedBarcode(code);
    }
    if (!run && open.length && !open.some((id) => SCAN_FLOW_MODALS.indexOf(id) !== -1)) {
        showToast(`⚠️ Barcode (${code}) មិនបានបញ្ចូល — បិទផ្ទាំងនេះ រួចស្កេនម្ដងទៀត។`);
        return false;
    }
    if (run) {
        const waiting = run.queue.slice(run.index).concat(run.current ? [run.current] : []);
        if (waiting.some((c) => c.toUpperCase() === key)) {
            showToast(`ℹ️ Barcode (${code}) នៅក្នុងជួររួចហើយ។`);
            return false;
        }
        if (run.queue.length - run.index >= BATCH_SCAN_MAX) {
            showToast(`⚠️ ជួររង់ចាំពេញ (${BATCH_SCAN_MAX}) — Barcode (${code}) មិនបានបញ្ចូល។ សូមស្កេនម្ដងទៀតក្រោយ។`);
            return false;
        }
        run.queue.push(code);
        renderBatchScanStatus();
        showToast(`⏳ 📥 Barcode (${code}) នៅក្នុងជួរ — នឹងបើកតាមលំដាប់ (នៅសល់ ${run.queue.length - run.index})។`);
        pumpBatchScan();
        return true;
    }
    showToast(`⏳ 📥 Barcode (${code}) នៅក្នុងជួរ — នឹងបើកក្រោយផ្ទាំងនេះបិទ។`);
    beginRun([code], true);
    return true;
}

export function startBatchScan() {
    if (batchRun) return;
    const codes = parseBatchBarcodes(fieldValue('batchBarcodeInput'));
    if (!codes.length) {
        showToast('⚠️ សូមវាយ ឬស្កេន Barcode យ៉ាងតិចមួយ (មួយជួរមួយ Barcode)។');
        return;
    }
    if (codes.length > BATCH_SCAN_MAX) {
        showToast('⚠️ បញ្ចូលបានយ៉ាងច្រើន ' + BATCH_SCAN_MAX + ' Barcode ក្នុងមួយលើក (មាន ' + codes.length + ')។');
        return;
    }
    if (!scanQueueActive() && writeLocked()) return;
    setFieldValue('batchBarcodeInput', '');
    viewState.batchScanCountText = '';
    closeModal('batchScanModal');
    if (scanQueueActive()) {
        const out = enqueueScannedBarcodes(codes);
        const parts = ['📥 ចូលជួរ ' + out.added + ' Barcode'];
        if (out.used) parts.push('មានក្នុងប្រព័ន្ធរួច ' + out.used);
        if (out.queued) parts.push('នៅក្នុងជួររួច ' + out.queued);
        if (out.full) parts.push('ជួរពេញ មិនបានចូល ' + out.full);
        showToast(parts.join(' · ') + ' — Lookup កំពុងរក ➜ ចុច «📥 បញ្ចូល» ពេលរួចរាល់។');
        return;
    }
    beginRun(codes, false);
}

export function stopBatchScan() {
    if (!batchRun) return;
    if (!batchRun.scanner && batchRun.waiting && modalIsOpen('phoneModal')) {
        batchRun.queue.length = batchRun.index;
        renderBatchScanStatus();
        showToast('ℹ️ នឹងបញ្ឈប់ក្រោយកញ្ចប់នេះ។');
        return;
    }
    endBatchScan('stopped');
}

export function resetBatchScan() {
    const run = batchRun;
    batchRun = null;
    if (run && run.unsubscribe) run.unsubscribe();
    viewState.batchScanStatus = '';
    viewState.batchScanCountText = '';
    setFieldValue('batchBarcodeInput', '');
}
