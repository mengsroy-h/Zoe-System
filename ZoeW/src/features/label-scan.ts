import { fieldValue, focusField, setFieldValue } from '../app/refs';
import { getServerNow } from '../core/clock';
import { elapsedSince } from '../core/elapsed';
import { sessionUserActionAllowed } from '../core/session-verification';
import { dataState, firebaseState, scanState, uiState } from '../core/state';
import { latinDigits, normalizeStoredPhone } from '../core/text';
import { getZoneDateKey, isMobileDevice } from '../core/timezone';
import { viewState } from '../core/view-state';
import { readImageFileBarcode } from '../domain/registry';
import { showToast } from '../ui/toast';
import { noteAppLockExcuse } from './app-lock';
import { attemptAutoLookup, type LookupSink } from './auto-lookup';
import { isPinFlowPending } from './config';
import { beginPdfPrint } from './export';
import { LABEL_NO_PHONE_TEXT, LABEL_PRICE_PENDING_TEXT, buildLabelRows, labelImageFiles, labelPricesAreSettled, readLabelOptionsFromFields, saveLabelOptions, shareLabelImages, type LabelRow } from './label-print';
import { requestPinBeforeConfig } from './pin';
import { scanQueueActive, scanQueueState } from './scan-queue';

export const LABEL_SCAN_RECENT_MAX = 5;
export const LABEL_SCAN_REPEAT_MS = 1500;
export const LABEL_SCAN_NOT_SAVED_TEXT = 'មិនទាន់បញ្ចូលប្រវត្តិ';

export type LabelScanState = 'ok' | 'wait' | 'warn';

export interface LabelScanEntry {
    seq: number;
    code: string;
    phone: string;
    state: LabelScanState;
    note: string;
    row: LabelRow | null;
}

let labelScanSeq = 0;
let labelScanLastPrint: { key: string; at: number } | null = null;
let labelScanPinPending: { seq: number; code: string; sessionIsCurrent: () => boolean } | null = null;

function labelScanEntries(): LabelScanEntry[] {
    return Array.isArray(viewState.labelScanRecent) ? viewState.labelScanRecent : [];
}

function putLabelScanEntry(entry: LabelScanEntry) {
    viewState.labelScanRecent = [entry, ...labelScanEntries().filter((e) => e.seq !== entry.seq)].slice(0, LABEL_SCAN_RECENT_MAX);
}

function dropLabelScanEntry(seq: number) {
    viewState.labelScanRecent = labelScanEntries().filter((e) => e.seq !== seq);
}

function labelScanWarn(seq: number, code: string, note: string, phone = '') {
    putLabelScanEntry({ seq, code, phone, state: 'warn', note, row: null });
    return false;
}

function labelScanModalOpen() {
    return !!(uiState.modalDisplay && uiState.modalDisplay.labelPrintModal === 'flex');
}

function captureLabelScanSession() {
    const scanDb = firebaseState.db;
    const scanAuth = firebaseState.authGeneration;
    return () => firebaseState.db === scanDb && firebaseState.authGeneration === scanAuth;
}

function barcodeOfKey(item, key: string) {
    if (!item || !Array.isArray(item.barcodes)) return null;
    return item.barcodes.find((b) => b && String(b.code || '').trim().toUpperCase() === key) || null;
}

function labelScanToday() {
    return getZoneDateKey(getServerNow(), 0);
}

function printLabelScanRow(row: LabelRow) {
    const options = readLabelOptionsFromFields();
    saveLabelOptions(options);
    uiState.pdfExportView = { kind: 'labels', title: 'ស្លាកកញ្ចប់ ' + row.barcode, labels: [row], options };
    beginPdfPrint('ZoeW_label_' + (String(row.barcode).replace(/[^a-zA-Z0-9_-]/g, '') || 'x'));
}

function markLabelScanPrinted(code: string) {
    labelScanLastPrint = { key: code.toUpperCase(), at: Date.now() };
}

function finishLabelScan(seq: number, code: string, row: LabelRow | null, note: string, print: boolean) {
    if (!row || !row.phone || row.phone === LABEL_NO_PHONE_TEXT) {
        return labelScanWarn(seq, code, '⚠️ គ្មានលេខទូរស័ព្ទសម្រាប់ Barcode នេះ — មិនបោះពុម្ពទេ');
    }
    putLabelScanEntry({ seq, code, phone: row.phone, state: 'ok', note, row });
    if (!print) return false;
    markLabelScanPrinted(code);
    printLabelScanRow(row);
    return true;
}

function resumeLabelScanAfterUnlock() {
    const pending = labelScanPinPending;
    labelScanPinPending = null;
    if (!pending || !pending.sessionIsCurrent() || !labelScanModalOpen()) return;
    dropLabelScanEntry(pending.seq);
    submitLabelScan(pending.code);
}

function lookupLabelScan(seq: number, code: string) {
    const sessionIsCurrent = captureLabelScanSession();
    putLabelScanEntry({ seq, code, phone: '', state: 'wait', note: '🔎 កំពុងស្វែងរកពី Lookup...', row: null });
    let outcome: 'fill' | 'miss' | 'busy' | 'locked' | '' = '';
    let note = '';
    let found: { phone: string; cod: unknown; dod: unknown } = { phone: '', cod: 0, dod: 0 };
    const sink: LookupSink = {
        status(kind: string, text: string) { note = text; },
        miss(text: string) { outcome = 'miss'; note = text; },
        fill(phoneVal, codVal, dodVal) {
            outcome = 'fill';
            found = { phone: normalizeStoredPhone(phoneVal === null || phoneVal === undefined ? '' : String(phoneVal)), cod: codVal, dod: dodVal };
        },
        busy() { outcome = 'busy'; },
        locked() { outcome = 'locked'; }
    };
    Promise.resolve().then(() => attemptAutoLookup(code, sink)).catch(() => {}).then(() => {
        if (!sessionIsCurrent()) { dropLabelScanEntry(seq); return; }
        if (!labelScanEntries().some((e) => e.seq === seq)) return;
        if (outcome === 'fill') {
            const row = found.phone ? buildLabelRows([{ phone: found.phone, scanDate: labelScanToday(), barcodes: [{ code, cod: found.cod, dod: found.dod }] }])[0] : null;
            finishLabelScan(seq, code, row || null, (note ? note + ' · ' : '') + LABEL_SCAN_NOT_SAVED_TEXT, labelScanModalOpen());
            return;
        }
        if (outcome === 'locked') {
            labelScanWarn(seq, code, '🔒 សូមវាយ PIN ដើម្បីដោះសោ Lookup — App នឹងស្វែងរក និងបោះពុម្ពភ្លាមក្រោយដោះសោ');
            if (isPinFlowPending()) return;
            labelScanPinPending = { seq, code, sessionIsCurrent };
            requestPinBeforeConfig(resumeLabelScanAfterUnlock, 'labelScanUnlock');
            return;
        }
        if (outcome === 'busy') { labelScanWarn(seq, code, '⏳ Lookup កំពុងរវល់ — សូមស្កេនម្ដងទៀតបន្តិចទៀត'); return; }
        const answered = outcome === 'miss' || (note && note.indexOf('🔎') !== 0);
        labelScanWarn(seq, code, answered && note ? note : '⚠️ Lookup មិនឆ្លើយ — សូមស្កេនម្ដងទៀត');
    });
}

export function submitLabelScan(raw): boolean {
    const code = latinDigits(String(raw === null || raw === undefined ? '' : raw)).trim();
    if (!code || !sessionUserActionAllowed('scan')) return false;
    const key = code.toUpperCase();
    if (labelScanEntries().some((e) => e.state === 'wait' && e.code.toUpperCase() === key)) return false;
    if (labelScanLastPrint && labelScanLastPrint.key === key && elapsedSince(labelScanLastPrint.at) < LABEL_SCAN_REPEAT_MS) return false;
    const seq = ++labelScanSeq;
    const item = dataState.scanHistory.find((i) => !!barcodeOfKey(i, key));
    if (item) {
        if (!labelPricesAreSettled([item])) return labelScanWarn(seq, code, LABEL_PRICE_PENDING_TEXT);
        const barcode = barcodeOfKey(item, key);
        const row = buildLabelRows([{ phone: item.phone, scanDate: item.scanDate, locker: item.locker, barcodes: [barcode] }])[0];
        return finishLabelScan(seq, code, row || null, barcode.isClosed ? '✅ កញ្ចប់នេះយករួចហើយ' : '', true);
    }
    if (dataState.deletedItems.some((i) => !!barcodeOfKey(i, key))) {
        return labelScanWarn(seq, code, '🗑️ Barcode នេះនៅក្នុងធុងសំរាម — មិនបោះពុម្ពទេ');
    }
    const queued = (Array.isArray(scanQueueState.rows) ? scanQueueState.rows : []).find((r) => r && r.phone && String(r.code).toUpperCase() === key);
    if (queued) {
        const row = buildLabelRows([{ phone: queued.phone, scanDate: labelScanToday(), barcodes: [{ code: queued.code, cod: queued.cod, dod: queued.dod }] }])[0];
        return finishLabelScan(seq, code, row || null, '📥 ក្នុងជួរ «📥» · ' + LABEL_SCAN_NOT_SAVED_TEXT, true);
    }
    if (!scanQueueActive()) {
        return labelScanWarn(seq, code, '⚠️ រកមិនឃើញក្នុងប្រវត្តិ — ស្កេនបញ្ចូលកញ្ចប់ជាមុន ឬភ្ជាប់ API Lookup');
    }
    lookupLabelScan(seq, code);
    return false;
}

export function submitLabelScanForm(event?) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const raw = fieldValue('labelScanInput');
    setFieldValue('labelScanInput', '');
    submitLabelScan(raw);
    if (!isMobileDevice()) focusField('labelScanInput');
}

export function pickLabelScanPhoto() {
    noteAppLockExcuse();
}

export function decodeLabelScanImage(e?) {
    const files = e && e.target && e.target.files;
    if (!files || !files.length) return;
    const file = files[0];
    setFieldValue('labelScanImageInput', '');
    if (!scanState.codeReader) {
        showToast('⏳ កម្មវិធីអាន Barcode មិនទាន់រួចរាល់ — សូមសាកម្ដងទៀតបន្តិចទៀត');
        return;
    }
    readImageFileBarcode(file, (text) => { submitLabelScan(text); });
}

function labelScanRowOf(seq) {
    const entry = labelScanEntries().find((e) => e.seq === Number(seq));
    return entry && entry.row ? entry.row : null;
}

export function reprintLabelScan(seq) {
    const row = labelScanRowOf(seq);
    if (!row) return false;
    markLabelScanPrinted(row.barcode);
    printLabelScanRow(row);
    return true;
}

export function saveLabelScanImage(seq) {
    const row = labelScanRowOf(seq);
    if (!row) return false;
    const options = readLabelOptionsFromFields();
    saveLabelOptions(options);
    return shareLabelImages(labelImageFiles([row], options));
}

export function resetLabelScan() {
    labelScanLastPrint = null;
    labelScanPinPending = null;
    viewState.labelScanRecent = [];
}
