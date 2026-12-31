import { sheetImportStrictMoney, sheetImportMoneyDecimalMark, validateSheetImportDelimitedBytes } from './sheet-import-validation';
import { uiState } from '../core/state';
import type { SheetWorkbook } from '../ui/view-types';
import { emptySheetImportView, type SheetImportView, type SheetTone } from './sheet-import-view';
function patchSheetImportView(patch: Partial<SheetImportView>) {
    uiState.sheetImportView = Object.assign({}, uiState.sheetImportView || emptySheetImportView(), patch);
}

function sheetImportViewNow(): SheetImportView {
    return uiState.sheetImportView || emptySheetImportView();
}

import { fieldValue, openFilePicker, setFieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { firebaseState, lookupState, sheetImportState } from '../core/state';
import { appLocalStore, safeStoreSet } from '../core/storage';
import { SHEET_IMPORT_STORE_KEY } from '../core/storage-keys';
import { shopScope } from '../core/shop-scope';
import { clearCustomerDataTableCache, seedCustomerTableFromImport } from './customer-table';
import { scheduleCustomerTableSoonRefresh } from './customer-table-prefetch';
import { loadScriptOnce } from './export';
import { requestPinBeforeConfig } from './pin';
import { askInApp } from '../ui/ask';
import { closeModal, openModalHelper } from '../ui/modal';
import { drawerAction } from '../ui/page-nav';
import { showToast } from '../ui/toast';
import { sheetImportCellToText } from './sheet-cells';
import { deriveSheetImportKey } from './sheet-key';
import { failureOf, failureText, must } from '../core/check';
import { decryptSheetImportSecret, encryptSheetImportSecret, maskSheetImportUrl, readSheetImportFileBuffer, readSheetImportStoredConfig, sheetImportColumnLetter, sheetImportReadOptions } from './sheet-import-config';
import type { SheetReadOptions, SheetStoredConfig } from './sheet-import-config';
import { callSheetImportApi, forgetCompletedSheetWrites_, forgetSheetImportWriterVersion, runPreparedAppWrite_, sheetImportWriterVersion, sheetPendingScope_ } from './sheet-import-write';
import type { SheetField } from './sheet-import-write';

export { SHEET_IMPORT_TIMEOUT_MS, callSheetImportApi, sheetImportWriterVersion } from './sheet-import-write';

export { SHEET_IMPORT_COLUMN_LETTER_MAX, decryptSheetImportSecret, encryptSheetImportSecret, maskSheetImportUrl, readSheetImportFileBuffer, readSheetImportStoredConfig, sheetImportColumnLetter, sheetImportIsBinaryWorkbook, sheetImportReadOptions } from './sheet-import-config';

type SheetMapping = Record<SheetField, number>;
type SheetMappedRow = [string, number | null, number | null, string];
type SheetMappingView = SheetImportView['mapping'][string] & { filled?: boolean };
export const SHEET_IMPORT_MAX_ROWS = 20000;

export const SHEET_IMPORT_PREVIEW_ROWS = 8;

export const SHEET_IMPORT_HEADER_SCAN_ROWS = 12;

export const SHEET_IMPORT_FIELD_SELECT_IDS = { barcode: 'siMapBarcode', dod: 'siMapDod', cod: 'siMapCod', phone: 'siMapPhone' };

const SHEET_IMPORT_FIELDS = Object.keys(SHEET_IMPORT_FIELD_SELECT_IDS) as SheetField[];

export const SHEET_IMPORT_MSG_CLASSES = { ok: 'si-msg si-msg-ok', warn: 'si-msg si-msg-warn', bad: 'si-msg si-msg-bad' };

export const SHEET_IMPORT_CHIP_CLASSES = { ok: 'si-chip si-chip-ok', warn: 'si-chip si-chip-warn', bad: 'si-chip si-chip-bad' };

export const SHEET_IMPORT_VALUE_FIELDS = ['dod', 'cod', 'phone'];

export const SHEET_IMPORT_KEEP_UNMAPPED_VERSION = 3;

export const SHEET_IMPORT_UPSERT_UNMAPPED_TEXT = '⚠️ «បន្ថែមថ្មី + កែអ្វីដែលប្រែ» ដែលមាន Column «— មិនប្រើ —» ត្រូវការ Apps Script នាំចូលដែលរក្សាតម្លៃចាស់ក្នុង Column នោះ — Apps Script ដែលភ្ជាប់នេះមិនបានប្រាប់ថារក្សាទេ (វាអាចលុបតម្លៃចាស់ក្នុង Sheet)។ សូម Deploy Code.gs ថ្មីពីថត zto-import ឬជ្រើស Column DOD · COD · Phone ឲ្យគ្រប់ ឬប្រើ «បន្ថែមតែ Barcode ថ្មី»។';

export const SHEET_IMPORT_PREPARE_PENDING_TEXT = 'កំពុងរកការផ្គូផ្គង Column របស់ឯកសារនេះ — សូមរង់ចាំបន្តិច';

export const SHEET_IMPORT_UNKNOWN_TEXT = 'មិនទាន់ដឹងលទ្ធផលទេ — Sheet អាចបានទទួលរួច។ តារាងអតិថិជនក្នុងឧបករណ៍ត្រូវបានបោះចោល ហើយនឹងទាញថ្មី។ រក្សាប្រតិបត្តិការដើម ហើយផ្ទៀងផ្ទាត់ Sheet មុនប្រតិបត្តិការថ្មី។';

export function setSheetImportMsg(hostId: string, text: string, kind?: SheetTone) {
    const msgs = Object.assign({}, sheetImportViewNow().msgs);
    msgs[hostId] = text ? { text: text, kind: kind || 'warn' } : null;
    patchSheetImportView({ msgs: msgs });
}

export function showSheetImportPart(id: string, on: boolean) {
    if (viewState.siParts[id] === !!on) return;
    viewState.siParts = Object.assign({}, viewState.siParts, { [id]: !!on });
}

export function clearSheetImportSession() {
    sheetConfigOwner = null;
    sheetOperationGeneration++;
    sheetPrepareGeneration++;
    sheetFileGeneration++;
    sheetPreparePending = false;
    forgetSheetImportWriterVersion();
    sheetImportState.sheetImportKey = null;
    sheetImportState.sheetImportUrl = '';
    sheetImportState.sheetImportPassword = '';
    sheetImportState.sheetImportWorkbook = null;
    sheetImportState.sheetImportSheetRows = [];
    sheetImportState.sheetImportHeaders = [];
    sheetImportState.sheetImportSignature = '';
    sheetImportState.sheetImportBusy = false;
    viewState.siConfigSaving = false;
    viewState.siImportBtnDisabled = false;
    viewState.siImportBtnText = 'នាំចូលទៅ Sheet';
    viewState.siClearBtnBusy = false;
    (['siApiUrlInput', 'siApiPasswordInput', 'siFileInput'] as const).forEach((id) => {
        setFieldValue(id, '');
    });
    viewState.siStatusFoot = '';
    uiState.sheetImportView = emptySheetImportView();
    ['siConfigMsg', 'siFileMsg', 'siMapMsg', 'siActionMsg', 'siClearMsg'].forEach((id) => setSheetImportMsg(id, ''));
    ['siConfigSummary', 'siConfigEditRow', 'siFileCard', 'siMapCard', 'siActionCard', 'siClearCard', 'siPreviewWrap'].forEach((id) => showSheetImportPart(id, false));
    showSheetImportPart('siConfigForm', true);
}

export function closeSheetImportModal() {
    clearSheetImportSession();
    closeModal('sheetImportModal');
}

export function drawerSheetImportFlow() {
    drawerAction(function () { requestPinBeforeConfig(openSheetImportModal, 'sheetImport'); });
}

export async function openSheetImportModal(pin: string) {
    clearSheetImportSession();
    openModalHelper('sheetImportModal');
    const generation = sheetOperationGeneration;
    const shop = shopScope();
    const authEpoch = firebaseState.authGeneration;
    let openingKey: CryptoKey | null = null;
    const current = () => generation === sheetOperationGeneration && shopScope() === shop
        && firebaseState.authGeneration === authEpoch && sheetImportState.sheetImportKey === openingKey;
    const key = await deriveSheetImportKey(pin);
    if (!current()) return;
    openingKey = key;
    sheetImportState.sheetImportKey = key;
    if (!sheetImportState.sheetImportKey) {
        setSheetImportMsg('siConfigMsg', 'បង្កើតកូនសោអ៊ិនគ្រីបមិនបានទេ! សូមប្រើ HTTPS រួចសាកល្បងម្តងទៀត។', 'bad');
        return;
    }
    const stored = readSheetImportStoredConfig();
    if (!stored) return;
    const url = await decryptSheetImportSecret(stored.u);
    if (!current()) return;
    const password = await decryptSheetImportSecret(stored.p);
    if (!current()) return;
    if (!url || !password) {
        setSheetImportMsg('siConfigMsg', 'ស្រាយការតភ្ជាប់មិនបានទេ — ប្រហែល Security PIN ត្រូវបានប្តូរ។ សូមកំណត់ការតភ្ជាប់ម្តងទៀត។', 'bad');
        return;
    }
    sheetImportState.sheetImportUrl = url;
    sheetImportState.sheetImportPassword = password;
    showSheetImportConfigSummary();
    await refreshSheetImportStatus();
}

export function showSheetImportConfigSummary() {
    showSheetImportPart('siConfigForm', false);
    showSheetImportPart('siConfigSummary', true);
    showSheetImportPart('siConfigEditRow', true);
    showSheetImportPart('siFileCard', true);
    showSheetImportPart('siClearCard', true);
    patchSheetImportView({ summary: { url: maskSheetImportUrl(sheetImportState.sheetImportUrl) } });
}

export function editSheetImportConfig() {
    setSheetImportMsg('siConfigMsg', '');
    showSheetImportPart('siConfigForm', true);
    showSheetImportPart('siConfigSummary', false);
    showSheetImportPart('siConfigEditRow', false);
    showSheetImportPart('siFileCard', false);
    showSheetImportPart('siClearCard', false);
    showSheetImportPart('siMapCard', false);
    showSheetImportPart('siActionCard', false);
}

export function setSheetImportFoot(text: string) {
    viewState.siStatusFoot = text;
}

export function sheetImportStatusText(spreadsheetName: unknown, sheetName: unknown, rowCount: unknown) {
    const head = spreadsheetName ? 'គោលដៅ៖ ' + spreadsheetName + ' ➜ tab «' + sheetName + '»' : 'គោលដៅ៖ tab «' + sheetName + '»';
    return head + ' · មាន ' + rowCount + ' ជួរដេក';
}

let sheetOperationGeneration = 0;

function captureSheetImportData() {
    const shop = shopScope();
    const authEpoch = firebaseState.authGeneration;
    const tableSession = lookupState.customerDataTableSessionGeneration;
    const tableVersion = lookupState.customerDataTableFetchGeneration;
    return () => {
        if (shopScope() !== shop || firebaseState.authGeneration !== authEpoch) return null;
        return lookupState.customerDataTableSessionGeneration === tableSession && lookupState.customerDataTableFetchGeneration === tableVersion ? 'table' : 'shop';
    };
}

function captureSheetImportOperation() {
    const generation = ++sheetOperationGeneration;
    const shop = shopScope();
    const authEpoch = firebaseState.authGeneration;
    const key = sheetImportState.sheetImportKey;
    const url = sheetImportState.sheetImportUrl;
    const password = sheetImportState.sheetImportPassword;
    return () => generation === sheetOperationGeneration && shopScope() === shop
        && firebaseState.authGeneration === authEpoch && sheetImportState.sheetImportKey === key
        && sheetImportState.sheetImportUrl === url && sheetImportState.sheetImportPassword === password;
}

function captureSheetImportAsk() {
    const shop = shopScope();
    const key = sheetImportState.sheetImportKey, url = sheetImportState.sheetImportUrl;
    const password = sheetImportState.sheetImportPassword, fileRows = sheetImportState.sheetImportSheetRows;
    const choice = () => JSON.stringify([fieldValue('siModeSel'), sheetImportHeaderRowNumber(), currentSheetImportMapping()]);
    const asked = choice();
    return () => !sheetImportState.sheetImportBusy && !sheetPreparePending && shopScope() === shop && sheetImportState.sheetImportKey === key
        && sheetImportState.sheetImportUrl === url && sheetImportState.sheetImportPassword === password
        && sheetImportState.sheetImportSheetRows === fileRows && choice() === asked;
}

export async function refreshSheetImportStatus() {
    if (sheetImportState.sheetImportBusy) return null;
    const current = captureSheetImportOperation();
    try {
        const status = await callSheetImportApi('status', {});
        if (!current()) return null;
        setSheetImportFoot(sheetImportStatusText(status.spreadsheetName, status.sheetName, status.rowCount));
        return status;
    } catch (e) {
        if (!current()) return null;
        setSheetImportMsg('siConfigMsg', failureText(e), 'bad');
        return null;
    }
}

let sheetConfigOwner: object | null = null;

export async function saveSheetImportConfig() {
    if (sheetImportState.sheetImportBusy) return;
    const url = fieldValue('siApiUrlInput').trim();
    const password = fieldValue('siApiPasswordInput').trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/.test(url)) {
        setSheetImportMsg('siConfigMsg', 'URL ត្រូវជា Web app URL របស់ Apps Script ដែលបញ្ចប់ដោយ /exec', 'bad');
        return;
    }
    if (!password) {
        setSheetImportMsg('siConfigMsg', 'សូមបញ្ចូលពាក្យសម្ងាត់នាំចូល', 'bad');
        return;
    }
    if (!sheetImportState.sheetImportKey) {
        setSheetImportMsg('siConfigMsg', 'សម័យ PIN បានផុតកំណត់! សូមបិទប្រអប់នេះ ហើយបើកម្តងទៀតដើម្បីវាយ PIN សាជាថ្មី។', 'bad');
        return;
    }
    const owner = {};
    sheetConfigOwner = owner;
    const operationCurrent = captureSheetImportOperation();
    const shop = shopScope();
    const authEpoch = firebaseState.authGeneration;
    const key = sheetImportState.sheetImportKey;
    const current = () => sheetConfigOwner === owner && operationCurrent() && shopScope() === shop
        && firebaseState.authGeneration === authEpoch && sheetImportState.sheetImportKey === key;
    sheetImportState.sheetImportBusy = true;
    viewState.siConfigSaving = true;
    setSheetImportMsg('siConfigMsg', 'កំពុងសាកល្បងការតភ្ជាប់...', 'warn');
    try {
        const status = await callSheetImportApi('status', {}, url, password);
        if (!current()) return;
        const stored: SheetStoredConfig = { v: 1, u: await encryptSheetImportSecret(url), p: await encryptSheetImportSecret(password) };
        if (!current()) return;
        if (shop) stored.shop = shop;
        if (!stored.u || !stored.p || !safeStoreSet(appLocalStore, SHEET_IMPORT_STORE_KEY, JSON.stringify(stored))) {
            setSheetImportMsg('siConfigMsg', 'រក្សាទុកមិនបានទេ — សូមពិនិត្យទំហំផ្ទុករបស់ browser', 'bad');
            return;
        }
        sheetImportState.sheetImportUrl = url;
        sheetImportState.sheetImportPassword = password;
        setFieldValue('siApiUrlInput', '');
        setFieldValue('siApiPasswordInput', '');
        setSheetImportMsg('siConfigMsg', '');
        showSheetImportConfigSummary();
        setSheetImportFoot(sheetImportStatusText(status.spreadsheetName, status.sheetName, status.rowCount));
        showToast('✅ ការតភ្ជាប់ត្រឹមត្រូវ!');
    } catch (e) {
        if (!current()) return;
        setSheetImportMsg('siConfigMsg', failureText(e), 'bad');
    } finally {
        if (sheetConfigOwner === owner) {
            sheetConfigOwner = null;
            viewState.siConfigSaving = false;
            sheetImportState.sheetImportBusy = false;
        }
    }
}

export function pickSheetImportFile() {
    openFilePicker('siFileInput');
}

export function handleSheetImportFileInput(inputEl?: { files?: ArrayLike<File> | null } | null) {
    const file = inputEl && inputEl.files ? inputEl.files[0] : null;
    handleSheetImportFile(file);
}

export function sheetImportLibFailureMessage(e: { code?: unknown; message?: string } | null | undefined) {
    if (e && e.code === 'SCRIPT_LOAD_TIMEOUT') {
        return 'ផ្ទុកឯកសារអាន Excel យូរពេក (បណ្តាញឆ្លើយមិនចេញ) — សូមសាកម្តងទៀត';
    }
    if (e && e.code === 'SCRIPT_LOAD_FAILED') {
        return navigator.onLine === false
            ? 'ឧបករណ៍ក្រៅបណ្ដាញ ហើយឯកសារអាន Excel មិនទាន់ចូល cache ទេ'
            : 'ផ្ទុកឯកសារអាន Excel មិនបានទេ — សូម Refresh ទំព័រម្តង';
    }
    return e && e.message ? e.message : String(e);
}

function readSheetImportWorkbook(bytes: Uint8Array, options: SheetReadOptions) {
    try {
        return XLSX.read(bytes, options);
    } catch (e) {
        throw new Error(/password|encrypt/i.test(String(failureOf(e).message || e))
            ? 'ឯកសារនេះចាក់សោដោយពាក្យសម្ងាត់ — សូមដោះពាក្យសម្ងាត់ក្នុង Excel រួចជ្រើសម្តងទៀត'
            : 'ឯកសារនេះមិនមែនជា Excel ឬ CSV ឬឯកសារខូច — សូមជ្រើស .xlsx · .xls · .csv ម្តងទៀត', { cause: e });
    }
}

let sheetFileGeneration = 0;

export async function handleSheetImportFile(file: File | null | undefined) {
    if (!file) return;
    const incomingFileGeneration = ++sheetFileGeneration, incomingScope = sheetPendingScope_();
    try { await forgetCompletedSheetWrites_(appLocalStore, incomingScope, 'import', crypto, () => incomingFileGeneration === sheetFileGeneration && incomingScope === sheetPendingScope_()); } catch (err) { if (incomingFileGeneration !== sheetFileGeneration || incomingScope !== sheetPendingScope_()) return; setSheetImportMsg('siFileMsg', 'មិនអាចពិនិត្យភស្តុតាងសង្គ្រោះក្នុងឧបករណ៍; បានផ្អាកការនាំចូល។', 'bad'); return; }
    if (incomingFileGeneration !== sheetFileGeneration || incomingScope !== sheetPendingScope_()) return;
    const generation = incomingFileGeneration;
    resetSheetImportFileSelection();
    setSheetImportMsg('siFileMsg', 'កំពុងអានឯកសារ...', 'warn');
    let buffer: ArrayBuffer;
    try {
        await loadScriptOnce('xlsx');
        buffer = await readSheetImportFileBuffer(file);
    } catch (e) {
        if (generation !== sheetFileGeneration) return;
        setSheetImportMsg('siFileMsg', 'អានឯកសារមិនបានទេ៖ ' + sheetImportLibFailureMessage(e as Error), 'bad');
        return;
    }
    if (generation !== sheetFileGeneration) return;
    try {
        const sheetImportBytes = new Uint8Array(buffer);
        const delimiter = validateSheetImportDelimitedBytes(sheetImportBytes, file.name || '');
        const options = sheetImportReadOptions(sheetImportBytes);
        if (delimiter) options.FS = delimiter;
        sheetImportState.sheetImportWorkbook = readSheetImportWorkbook(sheetImportBytes, options);
        const names = (sheetImportState.sheetImportWorkbook as SheetWorkbook).SheetNames || [];
        if (!names.length) throw new Error('ឯកសារនេះគ្មាន tab ទេ');
        patchSheetImportView({ sheetNames: names, sheetValue: names[0] || '' });
        setSheetImportMsg('siFileMsg', 'អាន «' + file.name + '» រួចរាល់', 'ok');
        showSheetImportPart('siMapCard', true);
        showSheetImportPart('siActionCard', true);
        await loadSheetImportSelectedSheet();
    } catch (e) {
        setSheetImportMsg('siFileMsg', 'អានឯកសារមិនបានទេ៖ ' + (e && failureOf(e).message ? failureOf(e).message : e), 'bad');
    }
}

export async function loadSheetImportSelectedSheet() {
    if (!sheetImportState.sheetImportWorkbook) return;
    const ws = sheetImportState.sheetImportWorkbook.Sheets[sheetImportViewNow().sheetValue];
    if (!ws) return;
    sheetImportState.sheetImportSheetRows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false });
    let headerIndex = 0;
    for (let i = 0; i < Math.min(sheetImportState.sheetImportSheetRows.length, SHEET_IMPORT_HEADER_SCAN_ROWS); i++) {
        const filled = (sheetImportState.sheetImportSheetRows[i] || []).filter((v: unknown) => sheetImportCellToText(v) !== '');
        if (filled.length >= 2) {
            headerIndex = i;
            break;
        }
    }
    setFieldValue('siHeaderRowInput', String(headerIndex + 1));
    await applySheetImportHeaderRow();
}

export function sheetImportHeaderRowNumber() {
    const parsed = parseInt(fieldValue('siHeaderRowInput'), 10);
    return isNaN(parsed) || parsed < 1 ? 1 : parsed;
}

let sheetPrepareGeneration = 0;

let sheetPreparePending = false;

export async function applySheetImportHeaderRow() {
    const generation = ++sheetPrepareGeneration;
    sheetPreparePending = true;
    viewState.siImportBtnDisabled = true;
    showSheetImportPart('siPreviewWrap', false);
    const index = sheetImportHeaderRowNumber() - 1;
    sheetImportState.sheetImportSignature = '';
    sheetImportState.sheetImportHeaders = (sheetImportState.sheetImportSheetRows[index] || []).map(sheetImportCellToText);
    if (!sheetImportState.sheetImportHeaders.length) {
        sheetPreparePending = false;
        applySheetImportMapping(null);
        setSheetImportMsg('siMapMsg', 'ជួរដេកនេះទទេ — សូមប្តូរលេខជួរដេក header', 'bad');
        return;
    }
    fillSheetImportMappingSelects();
    setSheetImportMsg('siMapMsg', 'កំពុងរកការផ្គូផ្គង...', 'warn');
    try {
        const prepared = await callSheetImportApi('prepare', { headers: sheetImportState.sheetImportHeaders });
        if (generation !== sheetPrepareGeneration) return;
        sheetImportState.sheetImportSignature = typeof prepared.signature === 'string' ? prepared.signature : '';
        applySheetImportMapping(prepared.mapping);
        if (prepared.source === 'saved') {
            if (prepared.mode) setFieldValue('siModeSel', prepared.mode);
            setSheetImportMsg('siMapMsg', '✅ ប្រើការផ្គូផ្គងដែលរក្សាទុកពីលើកមុន', 'ok');
        } else if (prepared.source === 'auto') {
            setSheetImportMsg('siMapMsg', '✅ រកឃើញ Column ដោយស្វ័យប្រវត្តិ', 'ok');
        } else {
            setSheetImportMsg('siMapMsg', 'រកមិនឃើញ Column ដោយស្វ័យប្រវត្តិទេ — សូមជ្រើសដោយដៃ', 'warn');
        }
    } catch (e) {
        if (generation !== sheetPrepareGeneration) return;
        setSheetImportMsg('siMapMsg', failureText(e), 'bad');
    }
    sheetPreparePending = false;
    renderSheetImportPreview();
}

export function fillSheetImportMappingSelects() {
    const options = sheetImportState.sheetImportHeaders.map((header, idx) => ({
        value: String(idx),
        label: sheetImportColumnLetter(idx) + ' · ' + (header || '(ទទេ)')
    }));
    const mapping: Record<string, SheetMappingView> = Object.assign({}, sheetImportViewNow().mapping);
    SHEET_IMPORT_FIELDS.forEach((field) => {
        const id = SHEET_IMPORT_FIELD_SELECT_IDS[field];
        mapping[id] = { options: options, value: '-1', filled: true };
    });
    patchSheetImportView({ mapping: mapping });
}

export function applySheetImportMapping(mapping: Partial<Record<SheetField, unknown>> | null | undefined) {
    const next = Object.assign({}, sheetImportViewNow().mapping);
    SHEET_IMPORT_FIELDS.forEach((field) => {
        const id = SHEET_IMPORT_FIELD_SELECT_IDS[field];
        const value = mapping && typeof mapping[field] === 'number' ? mapping[field] : -1;
        next[id] = Object.assign({}, next[id] || { options: [], filled: false }, { value: String(value) });
    });
    patchSheetImportView({ mapping: next });
}

export function currentSheetImportMapping() {
    const view = sheetImportViewNow();
    const mapping = {} as SheetMapping;
    SHEET_IMPORT_FIELDS.forEach((field) => {
        const cfg = view.mapping[SHEET_IMPORT_FIELD_SELECT_IDS[field]];
        const parsed = parseInt(cfg ? cfg.value : '-1', 10);
        mapping[field] = isNaN(parsed) ? -1 : parsed;
    });
    return mapping;
}

export function sheetImportMappedRows() {
    const mapping = currentSheetImportMapping();
    const start = sheetImportHeaderRowNumber();
    const moneyCells: unknown[] = [];
    for (let i = start; i < sheetImportState.sheetImportSheetRows.length; i++) {
        const row = sheetImportState.sheetImportSheetRows[i] || [];
        if (mapping.barcode < 0 || !sheetImportCellToText(row[mapping.barcode])) continue;
        if (mapping.dod >= 0) moneyCells.push(row[mapping.dod]);
        if (mapping.cod >= 0) moneyCells.push(row[mapping.cod]);
    }
    const decimalMark = sheetImportMoneyDecimalMark(moneyCells);
    const out: SheetMappedRow[] = [];
    for (let i = start; i < sheetImportState.sheetImportSheetRows.length; i++) {
        const row = sheetImportState.sheetImportSheetRows[i] || [];
        const barcode = mapping.barcode >= 0 ? sheetImportCellToText(row[mapping.barcode]) : '';
        out.push([
            barcode,
            barcode && mapping.dod >= 0 ? sheetImportStrictMoney(row[mapping.dod], decimalMark) : 0,
            barcode && mapping.cod >= 0 ? sheetImportStrictMoney(row[mapping.cod], decimalMark) : 0,
            mapping.phone >= 0 ? sheetImportCellToText(row[mapping.phone]) : ''
        ]);
    }
    return out;
}

export function sheetImportMoneyError(rows: SheetMappedRow[]) {
    const invalid = rows.findIndex((row) => row[0] && (row[1] === null || row[2] === null));
    return invalid < 0 ? '' : 'ទឹកប្រាក់ DOD/COD មិនត្រឹមត្រូវនៅជួរដេក ' + (sheetImportHeaderRowNumber() + invalid + 1) + ' — សូមកែទម្រង់ប្រាក់ USD ឬការផ្គូផ្គង Column មុននាំចូល';
}

export function addSheetImportChip(host: SheetImportView['chips'], text: string, kind: SheetTone | '') {
    host.push({ text: text, kind: kind });
}

export function renderSheetImportPreview() {
    const rows = sheetImportMappedRows();
    const error = sheetImportMoneyError(rows);
    if (error) {
        patchSheetImportView({ chips: [{ text: error, kind: 'bad' }], previewRows: [] });
        showSheetImportPart('siPreviewWrap', false);
        viewState.siImportBtnDisabled = true;
        return;
    }
    const usable = rows.filter((r) => r[0] !== '');
    const seen = Object.create(null);
    let duplicates = 0;
    usable.forEach((r) => {
        const key = r[0].toUpperCase();
        if (seen[key]) duplicates++;
        seen[key] = true;
    });
    const chips: SheetImportView['chips'] = [];
    addSheetImportChip(chips, 'ជួរដេកក្នុងឯកសារ ' + rows.length, '');
    addSheetImportChip(chips, 'មាន Barcode ' + usable.length, usable.length ? 'ok' : 'bad');
    if (rows.length - usable.length > 0) addSheetImportChip(chips, 'រំលង ' + (rows.length - usable.length), 'warn');
    if (duplicates) addSheetImportChip(chips, 'ស្ទួនក្នុងឯកសារ ' + duplicates, 'warn');
    patchSheetImportView({
        chips: chips,
        previewRows: usable.slice(0, SHEET_IMPORT_PREVIEW_ROWS).map((r) => [r[0], must(r[1], 'r').toFixed(2), must(r[2], 'r').toFixed(2), r[3]])
    });
    showSheetImportPart('siPreviewWrap', usable.length > 0);
    viewState.siImportBtnDisabled = usable.length === 0 || sheetPreparePending;
}

export async function runSheetImport() {
    if (sheetImportState.sheetImportBusy) return;
    if (sheetPreparePending) {
        setSheetImportMsg('siActionMsg', SHEET_IMPORT_PREPARE_PENDING_TEXT, 'warn');
        return;
    }
    const mappedRows = sheetImportMappedRows();
    const error = sheetImportMoneyError(mappedRows);
    if (error) {
        setSheetImportMsg('siActionMsg', error, 'bad');
        viewState.siImportBtnDisabled = true;
        return;
    }
    const rows = mappedRows.filter((r) => r[0] !== '');
    if (!rows.length) {
        setSheetImportMsg('siActionMsg', 'គ្មានជួរដេកត្រូវនាំចូលទេ', 'bad');
        return;
    }
    if (rows.length > SHEET_IMPORT_MAX_ROWS) {
        setSheetImportMsg('siActionMsg', 'ឯកសារនេះមាន ' + rows.length + ' ជួរដេក ច្រើនជាងកម្រិត ' + SHEET_IMPORT_MAX_ROWS, 'bad');
        return;
    }
    const mode = fieldValue('siModeSel');
    const mapping = currentSheetImportMapping();
    const unmapped = mode === 'upsert' ? SHEET_IMPORT_VALUE_FIELDS.filter((field) => mapping[field as SheetField] < 0) : [];
    if (unmapped.length && sheetImportWriterVersion() < SHEET_IMPORT_KEEP_UNMAPPED_VERSION) {
        setSheetImportMsg('siActionMsg', SHEET_IMPORT_UPSERT_UNMAPPED_TEXT, 'bad');
        return;
    }
    const keep = unmapped.length ? { dod: mapping.dod < 0, cod: mapping.cod < 0, phone: mapping.phone < 0 } : null;
    if (mode === 'replace' && !await askInApp('ជួរដេកទាំងអស់ក្នុង Sheet នឹងត្រូវលុប រួចជំនួសដោយ ' + rows.length + ' ជួរដេកពីឯកសារនេះ។ តើបន្តទេ?', '♻️ ជំនួសទាំងអស់', captureSheetImportAsk())) return;
    const owner = {};
    sheetConfigOwner = owner;
    const current = captureSheetImportOperation();
    const dataCurrent = captureSheetImportData();
    sheetImportState.sheetImportBusy = true;
    viewState.siImportBtnDisabled = true;
    viewState.siImportBtnText = 'កំពុងនាំចូល...';
    setSheetImportMsg('siActionMsg', '');
    try {
        const result = await runPreparedAppWrite_('import', { rows, mode, mapping, signature: sheetImportState.sheetImportSignature }, current, dataCurrent);
        const data = dataCurrent();
        if (!data) return;
        if (!result.importCurrent) {
            clearCustomerDataTableCache();
            scheduleCustomerTableSoonRefresh(true);
            if (current()) {
                setSheetImportMsg('siActionMsg', 'ប្រតិបត្តិការមុនបានបញ្ជាក់។ Sheet មានការកែថ្មីជាងនេះ; បានទាញទិន្នន័យបច្ចុប្បន្នឡើងវិញ។', 'warn');
                if (result.currentStatus) setSheetImportFoot(sheetImportStatusText('', result.currentStatus.sheetName, result.currentStatus.rowCount));
            }
            return;
        }
        if (result.replayed || !result.importCurrent || data !== 'table' || !seedCustomerTableFromImport(rows, mode, result.rowsAfter, { added: result.added as number, keep: keep })) clearCustomerDataTableCache();
        scheduleCustomerTableSoonRefresh(true);
        showToast('✅ នាំចូលរួចរាល់ — ' + result.rowsAfter + ' ជួរដេកក្នុង Sheet');
        if (!current()) return;
        const parts = ['✅ រួចរាល់ — បន្ថែម ' + result.added, 'កែ ' + result.updated, 'ដដែល ' + result.unchanged];
        if (result.skippedNoBarcode) parts.push('រំលង ' + result.skippedNoBarcode);
        if (result.duplicatesInFile) parts.push('ស្ទួនក្នុងឯកសារ ' + result.duplicatesInFile);
        parts.push('សរុបក្នុង Sheet ' + result.rowsAfter + ' ជួរដេក');
        setSheetImportMsg('siActionMsg', parts.join(' · '), 'ok');
        setSheetImportFoot(sheetImportStatusText('', result.sheetName, result.rowsAfter));
    } catch (e) {
        if (!dataCurrent()) return;
        const text = e && failureOf(e).message ? failureText(e) : String(e);
        if (e && failureOf(e).outcomeUnknown) {
            clearCustomerDataTableCache();
            scheduleCustomerTableSoonRefresh(true);
            showToast('⏳ នាំចូល ៖ ' + SHEET_IMPORT_UNKNOWN_TEXT);
            if (current()) setSheetImportMsg('siActionMsg', '⏳ ' + text + ' — ' + SHEET_IMPORT_UNKNOWN_TEXT, 'warn');
            return;
        }
        showToast('❌ នាំចូលមិនបានទេ! ' + text);
        if (current()) setSheetImportMsg('siActionMsg', text, 'bad');
    } finally {
        if (sheetConfigOwner === owner) {
            sheetConfigOwner = null;
            viewState.siImportBtnDisabled = sheetPreparePending;
            viewState.siImportBtnText = 'នាំចូលទៅ Sheet';
            sheetImportState.sheetImportBusy = false;
        }
    }
}

export async function runSheetImportClear() {
    if (sheetImportState.sheetImportBusy) return;
    if (!await askInApp('ជួរដេកទាំងអស់ក្នុង tab គោលដៅនឹងត្រូវលុប ដោយទុកតែជួរ header។ សកម្មភាពនេះមិនអាចដកវិញបានទេ។ តើបន្តទេ?', '🗑️ លុបទាំងអស់', captureSheetImportAsk())) return;
    const owner = {};
    sheetConfigOwner = owner;
    const current = captureSheetImportOperation();
    const dataCurrent = captureSheetImportData();
    sheetImportState.sheetImportBusy = true;
    viewState.siClearBtnBusy = true;
    setSheetImportMsg('siClearMsg', '');
    try {
        await forgetCompletedSheetWrites_(appLocalStore, sheetPendingScope_(), 'clear', crypto, current);
        const result = await runPreparedAppWrite_('clear', {}, current, dataCurrent);
        if (!dataCurrent()) return;
        clearCustomerDataTableCache();
        scheduleCustomerTableSoonRefresh(true);
        if (!result.importCurrent) {
            clearCustomerDataTableCache();
            scheduleCustomerTableSoonRefresh(true);
            if (current()) {
                setSheetImportMsg('siClearMsg', 'ប្រតិបត្តិការមុនបានបញ្ជាក់។ Sheet មានការកែថ្មីជាងនេះ; បានទាញទិន្នន័យបច្ចុប្បន្នឡើងវិញ។', 'warn');
                if (result.currentStatus) setSheetImportFoot(sheetImportStatusText('', result.currentStatus.sheetName, result.currentStatus.rowCount));
            }
            return;
        }
        showToast('✅ សម្អាតរួចរាល់ — លុប ' + result.removed + ' ជួរដេក');
        if (!current()) return;
        setSheetImportMsg('siClearMsg', '✅ សម្អាតរួចរាល់ — លុប ' + result.removed + ' ជួរដេក', 'ok');
        setSheetImportFoot(sheetImportStatusText('', result.sheetName, result.rowsAfter));
    } catch (e) {
        if (!dataCurrent()) return;
        const text = e && failureOf(e).message ? failureText(e) : String(e);
        if (e && failureOf(e).outcomeUnknown) {
            clearCustomerDataTableCache();
            scheduleCustomerTableSoonRefresh(true);
            showToast('⏳ សម្អាត ៖ ' + SHEET_IMPORT_UNKNOWN_TEXT);
            if (current()) setSheetImportMsg('siClearMsg', '⏳ ' + text + ' — ' + SHEET_IMPORT_UNKNOWN_TEXT, 'warn');
            return;
        }
        showToast('❌ សម្អាតមិនបានទេ! ' + text);
        if (current()) setSheetImportMsg('siClearMsg', text, 'bad');
    } finally {
        if (sheetConfigOwner === owner) {
            sheetConfigOwner = null;
            viewState.siClearBtnBusy = false;
            sheetImportState.sheetImportBusy = false;
        }
    }
}

export function resetSheetImportFileSelection() {
    sheetPrepareGeneration++;
    sheetPreparePending = false;
    viewState.siImportBtnDisabled = true;
    applySheetImportMapping(null);
    sheetImportState.sheetImportWorkbook = null;
    sheetImportState.sheetImportSheetRows = [];
    sheetImportState.sheetImportHeaders = [];
    sheetImportState.sheetImportSignature = '';
    setFieldValue('siFileInput', '');
    patchSheetImportView({ chips: [] });
    showSheetImportPart('siMapCard', false);
    showSheetImportPart('siActionCard', false);
    showSheetImportPart('siPreviewWrap', false);
    ['siFileMsg', 'siMapMsg', 'siActionMsg'].forEach((id) => setSheetImportMsg(id, ''));
}
