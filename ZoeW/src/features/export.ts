import { commitNow } from '../app/flush';
import { documentBaseTitle } from '../app/components/shell/DocumentEffects';
import { injectScript } from '../platform/document-io';
import { viewState } from '../core/view-state';
import { dataState, uiState } from '../core/state';
import { PICKUP_DATE_KEY_PATTERN, getServerNow } from '../core/clock';
import { DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, STATS_DAILY_VIEW_KEYS, VIEW_NOT_MEASURABLE_TEXT } from '../core/text';
import { getFormattedClockTime, getFormattedDate, getZoneDateKey } from '../core/timezone';
import { MONTHLY_REPORT_UNKNOWN, monthlyReportRiel } from './monthly-report';
import { dbListenerViewIsStale, emptyViewMessage } from '../services/db-listeners';
import { dailyScopeLoaded } from '../services/daily-window';
import { barcodeRegistryKey } from '../domain/registry';
import { ledgerDedOf, statsMoney } from '../domain/ledger';
import { closeModal, openModalHelper } from '../ui/modal';
import { getFilteredDataByDate } from '../ui/more-menu';
import { scanConfirmedBarcodes, scanPendingSlot } from '../domain/scan-protocol';
import { priceValueUnproven } from '../services/row-operation-lock';
import { showToast } from '../ui/toast';
import { PRINT_RETURNED_EVENT, SHARE_CLOSED_NOTICE, printCurrentView, saveTextFile, saveWorkbook } from '../platform/file-output';
import { noteAppLockExcuse } from '../services/app-lock-state';
import type { DeletedParcelRow, ParcelBarcode, ParcelRow } from '../domain/parcel';
import type { CaughtFailure } from '../services/backend-types';

type ScriptKey = keyof typeof EXPORT_LIBS;
type DayValue = { cod: number; dod: number };
type SheetCells = Record<string, { t?: string; v?: unknown; z?: string; w?: unknown; f?: unknown } | undefined>;
type Failure = NonNullable<CaughtFailure>;
export type ExportRow = {
    no: number;
    phone: string;
    barcode: string;
    locker: string;
    cod: number;
    dod: number;
    total: number;
    status: string;
    scanDate: string;
    time: string;
};

export const EXPORT_LIBS: { xlsx: { url: string; integrity?: string } } = {
    xlsx: { url: './vendor/xlsx.full.min.js' }
};

export const loadedScriptPromises: Partial<Record<ScriptKey, Promise<void>>> = {};

export function exportFailureMessage(e: unknown, file = 'Excel') {
    const failed = '❌ Export ' + file + ' បរាជ័យ! ';
    if (e && (e as Failure).code === 'SCRIPT_LOAD_TIMEOUT') {
        return failed + "ផ្ទុកឯកសារ Excel យូរពេក (បណ្តាញឆ្លើយមិនចេញ) — សូមសាកម្តងទៀត";
    }
    if (e && (e as Failure).code === 'SCRIPT_LOAD_FAILED') {
        return failed + ((navigator.onLine as boolean) === false
            ? "ឧបករណ៍ក្រៅបណ្ដាញ ហើយឯកសារ Excel មិនទាន់ចូល cache ទេ"
            : "ផ្ទុកឯកសារ Excel មិនបានទេ — សូម Refresh ទំព័រម្តង");
    }
    const detail = e && (e as Failure).message ? (e as Failure).message as string : String(e);
    if (/ENOSPC|no space left/i.test(detail)) return failed + 'ទំហំផ្ទុកពេញ — សូមលុបរូប ឬ App ដែលមិនប្រើ រួចសាកម្តងទៀត។';
    if (/sharing is in progress/i.test(detail)) return failed + 'ផ្ទាំងចែករំលែកមុននៅបើក — សូមបិទវា រួចសាកម្តងទៀត។';
    return failed + detail;
}

export function loadScriptOnce(key: ScriptKey) {
    if (loadedScriptPromises[key]) return loadedScriptPromises[key];
    const lib = EXPORT_LIBS[key];
    const SCRIPT_LOAD_TIMEOUT_MS = 25000;
    const pending = new Promise<void>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const stop = () => {
            if (timer === null) return;
            clearTimeout(timer);
            timer = null;
        };
        const failWith = (code: string, message: string) => {
            if (settled) return;
            settled = true;
            stop();
            if (loadedScriptPromises[key] === pending) delete loadedScriptPromises[key];
            const err: Error & { code?: string } = new Error(message);
            err.code = code;
            reject(err);
        };
        const onLoad = () => {
            if (settled) return;
            settled = true;
            stop();
            resolve();
        };
        const onError = () => failWith('SCRIPT_LOAD_FAILED', 'Failed to load ' + lib.url);
        timer = setTimeout(() => failWith('SCRIPT_LOAD_TIMEOUT', 'Script load timed out: ' + lib.url), SCRIPT_LOAD_TIMEOUT_MS);
        injectScript({ url: lib.url, integrity: lib.integrity, onLoad: onLoad, onError: onError });
    });
    loadedScriptPromises[key] = pending;
    return pending;
}

export function getFilterTargetDateKey() {
    const now = getServerNow();
    if (uiState.currentFilterMode === 'today') return getZoneDateKey(now, 0);
    if (uiState.currentFilterMode === 'yesterday') return getZoneDateKey(now, -1);
    if (uiState.currentFilterMode === 'dayBefore') return getZoneDateKey(now, -2);
    if (uiState.currentFilterMode === 'custom') return uiState.customFilterDate;
    return "";
}

export function getPickupResetTargetDates() {
    if (uiState.currentFilterMode === 'all') {
        return Object.keys(dataState.dailyPickupData).filter((d) => PICKUP_DATE_KEY_PATTERN.test(d)).sort();
    }
    const key = getFilterTargetDateKey();
    return PICKUP_DATE_KEY_PATTERN.test(key) ? [key] : [];
}

export function pickupStatsScope() {
    return uiState.currentFilterMode === 'all' ? '' : getFilterTargetDateKey();
}

export function getCurrentFilterLabel() {
    if (uiState.currentFilterMode === 'yesterday') return "ម្សិលមិញ";
    if (uiState.currentFilterMode === 'dayBefore') return "ម្សិលម្ងៃ";
    if (uiState.currentFilterMode === 'custom') return uiState.customFilterDate || "ថ្ងៃផ្សេង";
    if (uiState.currentFilterMode === 'all') return "ទាំងអស់";
    return "ថ្ងៃនេះ";
}

export function getExportFilenameBase() {
    const label = (uiState.currentFilterMode === 'custom' ? uiState.customFilterDate : uiState.currentFilterMode) || 'data';
    return `ZoeW_${label}_${getFormattedDate()}`.replace(/[^a-zA-Z0-9_\-]/g, '');
}

export function buildExportRows() {
    const filteredData = getFilteredDataByDate();
    const rows: ExportRow[] = [];
    let rowNum = 0;
    filteredData.forEach(item => {
        if (item.pricePending && priceValueUnproven(item)) throw new Error('ការកែតម្លៃមិនទាន់ផ្ទៀងបញ្ចប់ — សូមរង់ចាំមុន Export');
        const barcodes = scanConfirmedBarcodes(item);
        if (barcodes === null) throw new Error('ភស្តុតាងស្កេនមិនទាន់អាចផ្ទៀងបាន — មិនអាច Export ជាទិន្នន័យរួចរាល់ទេ');
        barcodes.forEach(b => {
            rowNum++;
            const cod = parseFloat(b.cod) || 0;
            const dod = parseFloat(b.dod) || 0;
            rows.push({
                no: rowNum,
                phone: item.phone === "គ្មានលេខ" ? "" : String(item.phone || ''),
                barcode: String(b.code || ''),
                locker: b.locker || 'N/A',
                cod: cod,
                dod: dod,
                total: Math.round((cod + dod) * 100) / 100,
                status: b.isClosed ? 'យកហើយ' : 'នៅសល់',
                scanDate: item.scanDate || '',
                time: b.time || item.time || ''
            });
        });
    });
    return rows;
}

function exportRowsForRequest() {
    try { return buildExportRows(); }
    catch (error) {
        showToast('⚠️ ' + ((error as Error | null | undefined)?.message || 'មិនអាចផ្ទៀងទិន្នន័យសម្រាប់ Export បានទេ។'));
        return null;
    }
}

export const EXPORT_HEADERS = ['ល.រ', 'លេខទូរស័ព្ទ', 'Barcode', 'ទីតាំង Locker', 'COD ($)', 'DOD ($)', 'សរុប ($)', 'ស្ថានភាព', 'ថ្ងៃស្កេន', 'ម៉ោង'];

export const EXPORT_TEXT_COLUMN_INDEXES = [1, 2];

export function forceSheetTextCells(ws: SheetCells, rowCount: number, columnIndexes: readonly number[]) {
    const cols = Array.isArray(columnIndexes) ? columnIndexes : [];
    const cellCount = ws && typeof ws === 'object' ? Object.keys(ws).length : 0;
    const rows = Math.min(Math.floor(rowCount), cellCount);
    if (!cols.length || !Number.isFinite(rows) || rows < 1) return;
    for (let r = 1; r <= rows; r++) {
        cols.forEach(c => {
            const cell = ws[XLSX.utils.encode_cell({ r: r, c: c })];
            if (!cell) return;
            cell.t = 's';
            cell.v = String(cell.v === undefined || cell.v === null ? '' : cell.v);
            cell.z = '@';
            delete cell.w;
            delete cell.f;
        });
    }
}

export function forceExportTextCells(ws: SheetCells, rowCount: number) {
    forceSheetTextCells(ws, rowCount, EXPORT_TEXT_COLUMN_INDEXES);
}

export function openExportDataModal() {
    viewState.exportFilterLabel = getCurrentFilterLabel();
    openModalHelper('exportDataModal');
}

export async function exportDataAsExcel() {
    const rows = exportRowsForRequest();
    if (!rows) return;
    if (!rows.length) { showToast(emptyViewMessage(STATS_DAILY_VIEW_KEYS, "⚠️ គ្មានទិន្នន័យសម្រាប់ Export ទេ!")); return; }
    const filename = getExportFilenameBase() + '.xlsx';
    closeModal('exportDataModal');
    showToast("⏳ កំពុងរៀបចំ Excel...");
    try {
        await loadScriptOnce('xlsx');
        const aoa = [EXPORT_HEADERS, ...rows.map(r => [r.no, r.phone, r.barcode, r.locker, r.cod, r.dod, r.total, r.status, r.scanDate, r.time])];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        forceExportTextCells(ws, rows.length);
        ws['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'ប្រវត្តិ');
        const saved = await saveWorkbook(wb, filename);
        showToast(saved === false ? SHARE_CLOSED_NOTICE : "✅ បាន Export ជា Excel ជោគជ័យ!");
    } catch (e) {
        console.error("Excel export failed:", e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: "Excel export failed:" });
        showToast(exportFailureMessage(e));
    }
}

let pdfExportRestoreArmed = false;

let pdfPrintOwner: object | null = null;

function disarmPdfExportRestore() {
    if (!pdfExportRestoreArmed) return;
    pdfExportRestoreArmed = false;
    window.removeEventListener('pointerdown', restoreAfterPdfExport, true);
    window.removeEventListener('keydown', restoreAfterPdfExport, true);
}

export function armPdfExportRestore() {
    if (pdfExportRestoreArmed || !uiState.pdfExportView) return;
    pdfExportRestoreArmed = true;
    window.addEventListener('pointerdown', restoreAfterPdfExport, true);
    window.addEventListener('keydown', restoreAfterPdfExport, true);
}

export function restoreAfterPdfExport(event?: Event) {
    if (!event) pdfPrintOwner = null;
    disarmPdfExportRestore();
    if (uiState.pdfExportOriginalTitle !== null) {
        viewState.documentTitle = null;
        uiState.pdfExportOriginalTitle = null;
    }
    uiState.pdfExportView = null;
    uiState.touch();
}

function exportRowsForOutput() {
    const rows = exportRowsForRequest();
    if (!rows) return null;
    if (!rows.length) { showToast(emptyViewMessage(STATS_DAILY_VIEW_KEYS, "⚠️ គ្មានទិន្នន័យសម្រាប់ Export ទេ!")); return null; }
    closeModal('exportDataModal');
    return rows;
}

export function exportDataAsPDF() {
    const rows = exportRowsForOutput();
    if (!rows) return;

    const totalCod = Math.round(rows.reduce((sum, r) => sum + r.cod, 0) * 100) / 100;
    const totalDod = Math.round(rows.reduce((sum, r) => sum + r.dod, 0) * 100) / 100;
    const totalAll = Math.round((totalCod + totalDod) * 100) / 100;

    uiState.pdfExportView = {
        title: 'ZoeW — របាយការណ៍ប្រវត្តិកញ្ចប់ (' + getCurrentFilterLabel() + ')',
        headers: EXPORT_HEADERS,
        rows: rows.map((r) => [String(r.no), r.phone, r.barcode, r.locker,
            r.cod.toFixed(2), r.dod.toFixed(2), r.total.toFixed(2), r.status, r.scanDate, r.time]),
        totalRow: {
            cells: ['សរុប (' + rows.length + ' កញ្ចប់)', totalCod.toFixed(2), totalDod.toFixed(2), totalAll.toFixed(2), ''],
            spans: [4, undefined, undefined, undefined, 3]
        },
        footer: 'នាំចេញនៅ ' + (getZoneDateKey(getServerNow(), 0) + ' ' + getFormattedClockTime(getServerNow()))
    };
    beginPdfPrint(getExportFilenameBase());
}

export function beginPdfPrint(filenameBase: string) {
    disarmPdfExportRestore();
    const owner = {};
    pdfPrintOwner = owner;
    if (uiState.pdfExportOriginalTitle === null) uiState.pdfExportOriginalTitle = documentBaseTitle();
    viewState.documentTitle = filenameBase;
    commitNow();
    window.addEventListener('afterprint', armPdfExportRestore);
    window.addEventListener(PRINT_RETURNED_EVENT, restoreAfterPdfExport);
    noteAppLockExcuse();
    try {
        reportPrintFailure(printCurrentView(filenameBase, () => pdfPrintOwner === owner));
    } catch (e) {
        failPdfPrint(e, owner);
    }
}

function failPdfPrint(e: unknown, owner: object | null) {
    if (!owner || pdfPrintOwner !== owner) return;
    restoreAfterPdfExport();
    if (window.ZoeErrors) ZoeErrors.capture(e, { context: 'Native print failed:' });
    showToast("❌ Export PDF បរាជ័យ!");
}

export function reportPrintFailure(printed: Promise<void> | void) {
    if (!printed) return;
    const owner = pdfPrintOwner;
    printed.catch((e) => failPdfPrint(e, owner));
}

export function exportDataAsCsvForSheets() {
    const rows = exportRowsForOutput();
    if (!rows) return;

    const csvEscape = (val: unknown) => {
        let s = String(val === undefined || val === null ? '' : val);
        if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
        return s;
    };
    const sheetsText = (val: unknown) => {
        const s = String(val === undefined || val === null ? '' : val);
        return s === '' ? '' : '="' + s.replace(/"/g, '""') + '"';
    };
    const csvSafeText = (val: unknown) => {
        const s = String(val === undefined || val === null ? '' : val);
        return /^[=+\-@\t\r\n＝＋－＠]/.test(s) ? "'" + s : s;
    };
    const lines = [EXPORT_HEADERS.map(csvEscape).join(',')];
    rows.forEach(r => {
        lines.push([r.no, sheetsText(r.phone), sheetsText(r.barcode), csvSafeText(r.locker), r.cod.toFixed(2), r.dod.toFixed(2), r.total.toFixed(2), csvSafeText(r.status), csvSafeText(r.scanDate), csvSafeText(r.time)].map(csvEscape).join(','));
    });

    const csvContent = '\uFEFF' + lines.join('\r\n');
    const doneMessage = "✅ បាន Export ជា CSV ជោគជ័យ! បើក Google Sheets ➜ File ➜ Import ដើម្បីនាំចូល";
    const saved = saveTextFile(csvContent, getExportFilenameBase() + '.csv', 'text/csv;charset=utf-8;');
    if (!saved) { showToast(doneMessage); return; }
    saved.then((shared) => showToast(shared === false ? SHARE_CLOSED_NOTICE : doneMessage), (e) => {
        console.error("CSV export failed:", e);
        if (window.ZoeErrors) ZoeErrors.capture(e, { context: "CSV export failed:" });
        showToast(exportFailureMessage(e, 'CSV'));
    });
}

export function uncollectedBarcodeValue(entry: Pick<ParcelBarcode, 'cod' | 'dod'> | null | undefined): DayValue | null {
    if (!entry || typeof entry !== 'object') return null;
    return { cod: statsMoney(entry.cod), dod: statsMoney(entry.dod) };
}

export function uncollectedItemValue(item: ParcelRow & { isDeducted?: boolean } | null | undefined, skipKeys?: Set<string> | null) {
    const out = { cod: 0, dod: 0 };
    if (!item || typeof item !== 'object') return out;
    const add = (source: Pick<ParcelBarcode, 'cod' | 'dod'>) => {
        const value = uncollectedBarcodeValue(source);
        if (!value) return;
        out.cod += value.cod;
        out.dod += value.dod;
    };
    const entries = (item.barcodes && Array.isArray(item.barcodes)) ? scanConfirmedBarcodes(item) : null;
    if (scanPendingSlot(item) === null) return out;
    if (entries) {
        entries.forEach((b) => { if (b && !b.isClosed && !b.isDeducted && !(skipKeys && skipKeys.has(barcodeRegistryKey(b.code)))) add(b); });
        return out;
    }
    if (!item.isClosed && !item.isDeducted) add(item);
    return out;
}

export function trashDeductionLanded(item: DeletedParcelRow | null | undefined, date: string) {
    if (!item || typeof item.id !== 'string' || typeof item.deletedAt !== 'number' || !isFinite(item.deletedAt)) return false;
    const record = dataState.dailyRevenueData && dataState.dailyRevenueData[date];
    const entry = ledgerDedOf(record, item.id);
    return !!entry && entry.at === item.deletedAt && !entry.back;
}

export function uncollectedValueByDate() {
    const out: Partial<Record<string, DayValue>> = {};
    const restoring = new Map<string, Set<string>>();
    (Array.isArray(dataState.deletedItems) ? dataState.deletedItems : []).forEach((source) => {
        if (!source || typeof source !== 'object' || !source.restoreClaim || typeof source.id !== 'string') return;
        restoring.set(source.id, new Set((Array.isArray(source.barcodes) ? source.barcodes : []).filter(Boolean).map((b) => barcodeRegistryKey(b.code))));
    });
    [dataState.scanHistory, dataState.deletedItems].forEach((list) => {
        if (!Array.isArray(list)) return;
        const history = list === dataState.scanHistory;
        list.forEach((item) => {
            if (!item || typeof item !== 'object') return;
            const date = String(item.scanDate === undefined || item.scanDate === null ? '' : item.scanDate);
            if (!PICKUP_DATE_KEY_PATTERN.test(date)) return;
            if (!history && trashDeductionLanded(item, date)) return;
            const value = uncollectedItemValue(item, history && item.restoreClaimId ? restoring.get(item.restoreClaimId) : null);
            if (!value.cod && !value.dod) return;
            const bucket = out[date] || (out[date] = { cod: 0, dod: 0 });
            bucket.cod += value.cod;
            bucket.dod += value.dod;
        });
    });
    return out;
}

export function collectedValueOf(ledgerCod: unknown, ledgerDod: unknown, uncollected: Partial<DayValue> | null | undefined) {
    const open: Partial<DayValue> = (uncollected && typeof uncollected === 'object') ? uncollected : {};
    const cod = Math.round(Math.max(0, statsMoney(ledgerCod) - statsMoney(open.cod)) * 100) / 100;
    const dod = Math.round(Math.max(0, statsMoney(ledgerDod) - statsMoney(open.dod)) * 100) / 100;
    return { cod: cod, dod: dod, total: Math.round((cod + dod) * 100) / 100 };
}

export function collectedValueIsMeasurable(scope = '') {
    if (![dataState.scanHistory, dataState.deletedItems].every(list =>
        Array.isArray(list) && list.every(item => item !== null && typeof item === 'object' && !Array.isArray(item)))) return false;
    const prefix = String(scope);
    return !dataState.scanHistory.some(item => (scanPendingSlot(item) === null || item.pricePending && priceValueUnproven(item))
            && !(typeof item.scanDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.scanDate) && !item.scanDate.startsWith(prefix)))
        && !dbListenerViewIsStale(DB_LISTENER_KEY_HISTORY)
        && !dbListenerViewIsStale(DB_LISTENER_KEY_DELETED)
        && !dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_REVENUE)
        && dailyScopeLoaded(scope);
}

export function pickupStatsAreMeasurable(scope = '') {
    return !dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_PICKUP) && dailyScopeLoaded(scope);
}

export function collectedMoneyText(dollar: unknown, measurable: unknown) {
    if (!measurable) return MONTHLY_REPORT_UNKNOWN;
    return '$' + statsMoney(dollar).toFixed(2);
}

export function collectedRielText(dollar: unknown, measurable: unknown) {
    if (!measurable) return VIEW_NOT_MEASURABLE_TEXT;
    return monthlyReportRiel(statsMoney(dollar)).toLocaleString() + ' ៛';
}
