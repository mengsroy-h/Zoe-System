import { captureConnectionOperation } from '../services/connection-flow';
import { fieldValue } from '../app/refs';
import { viewState } from '../core/view-state';
import { lookupState } from '../core/state';
import { elapsedSince } from '../core/elapsed';
import { latinDigits, normalizeStoredPhone } from '../core/text';
import { getFormattedClockTime } from '../core/timezone';
import { autoLookupFailureAt, autoLookupInFlight, clearAutoLookupQueueRetries, lookupFastCache } from './auto-lookup';
import { CUSTOMER_TABLE_CACHE_MS, CUSTOMER_TABLE_FAIL_COOLDOWN_MS, CUSTOMER_TABLE_TICK_SLACK_MS, CUSTOMER_TABLE_TRUST_MS, clearCustomerTableRetry, clearCustomerTableSoonRefresh, customerTablePrefetchAllowed, scheduleCustomerTableRetry, scheduleCustomerTableSoonRefresh, warmZtoLookupProxyIfConfigured } from './customer-table-prefetch';
import { buildCustomerListApiUrl, clearZtoWarmSoon, lookupApiSendsHeader, lookupApiSupportsList, scheduleZtoWarmSoon } from './lookup-api';
import { isPinFlowPending } from './config';
import { lookupKeyedUrl, lookupSecretLocked } from './lookup-config';
import { requestPinBeforeConfig, resumeInSameSession } from './pin';
import { captureLookupOperation } from '../services/lookup-operation';
import { decryptLookupSecret } from '../services/crypto';
import { fetchFailureText, fetchWithTimeout, preconnectToLookupHost, retryAsync, retryTransientLookupResponse } from '../services/network';
import { getLookupApiConfig } from '../services/lookup-mode';
import { lookupMoneyOf } from '../domain/parcel-number';
import { phoneHasDigits, phoneQueryDigits, PHONE_QUERY_PATTERN } from '../domain/phone-match';
import type { LookupConfig } from '../services/lookup-types';
import { sheetImportCellToText, sheetImportToMoney } from './sheet-cells';
import { failureOf, fieldsOf } from '../core/check';
export type LookupScalar = string | number | null | undefined;

export type CustomerRow = { barcode?: unknown; phone?: LookupScalar; cod?: LookupScalar; dod?: LookupScalar };
type ImportedCustomer = { barcode: string; dod: number; cod: number; phone: string };
type ImportProof = { added?: number | null; keep?: { dod: boolean; cod: boolean; phone: boolean } | null } | null;

export const lookupsSupersededByImport = new Map<string, unknown>();

const SCRIPT_REFUSAL_TEXT = {
    'unauthorized': 'API_KEY មិនត្រឹមត្រូវ — សូមវាយវាម្តងទៀតក្នុង «🔌 API ស្វែងរកអតិថិជន»',
    'invalid-money': 'Google Sheet មានប្រាក់ COD/DOD ដែលអានមិនច្បាស់ (invalid-money) — សូមកែក្នុង Sheet ហើយសាកម្តងទៀត',
    'sheet-missing': 'រកមិនឃើញ tab «Customers» ក្នុង Google Sheet',
    'API_KEY script property': 'Apps Script មិនទាន់កំណត់ API_KEY — សូមមើលជំហាន 2.3 ក្នុង README'
};

export function customerTableFailureText(error: unknown) {
    if (error && failureOf(error).message === 'Customer table fetch timed out') return 'អស់ពេល (Timeout)';
    if (error && failureOf(error).name === 'SyntaxError') return 'ចម្លើយមិនមែនជាទិន្នន័យ — សូមពិនិត្យ URL (Google Sheet ៖ Deploy ជា Web app ហើយ «Who has access» ជា Anyone)';
    const said = fetchFailureText(error);
    const known = Object.keys(SCRIPT_REFUSAL_TEXT).find((code) => said.indexOf(code) === 0);
    return known ? SCRIPT_REFUSAL_TEXT[known as keyof typeof SCRIPT_REFUSAL_TEXT] : said;
}

export async function fetchCustomerDataTableRows(force?: boolean, wantFresh?: boolean) {
    getLookupApiConfig();
    const operation = captureLookupOperation();
    const cfg = getLookupApiConfig() as LookupConfig;
    if (!lookupApiSupportsList(cfg)) return;
    if (lookupSecretLocked(cfg)) {
        viewState.customerTableStatus = "🔒 សូមវាយ PIN ម្តង ដើម្បីដោះសោការទាញតារាងអតិថិជន";
        return;
    }

    const isFresh = lookupState.customerDataTableRows && (elapsedSince(lookupState.customerDataTableFetchedAt) < CUSTOMER_TABLE_CACHE_MS - CUSTOMER_TABLE_TICK_SLACK_MS);
    if (!force && isFresh) {
        renderCustomerDataTableStatus(lookupState.customerDataTableRows as CustomerRow[]);
        filterCustomerDataTable();
        return;
    }

    if (lookupState.customerDataTableFetchPromise) {
        viewState.customerTableStatus = "កំពុងទាញយកទិន្នន័យ...";
        return lookupState.customerDataTableFetchPromise;
    }

    if (!force && elapsedSince(lookupState.customerDataTableLastFailedAt) < CUSTOMER_TABLE_FAIL_COOLDOWN_MS) {
        return;
    }

    const listUrl = buildCustomerListApiUrl(cfg, wantFresh);
    if (!listUrl) return;

    viewState.customerTableStatus = "កំពុងទាញយកទិន្នន័យ...";

    const loadingStatus = viewState.customerTableStatus;
    const myGeneration = lookupState.customerDataTableFetchGeneration;
    const startedAt = Date.now();
    const running = Promise.resolve().then(async () => {
        try {
            const headers: Record<string, string> = {};
            if (lookupApiSendsHeader(cfg) && cfg.headerValueEnc) {
                const decrypted = await decryptLookupSecret(cfg.headerValueEnc);
                if (decrypted) headers[cfg.headerName as string] = decrypted;
            }
            const keyedUrl = cfg.urlKeyEnc ? await lookupKeyedUrl(cfg, listUrl) : listUrl;
            const out = await retryAsync(
                () => {
                    operation.assertCurrent();
                    return fetchWithTimeout(keyedUrl, { headers }, 20000, 'Customer table fetch timed out',
                        (r) => (r.ok ? r.json() : null)).then((out) => { operation.assertCurrent(); return retryTransientLookupResponse(out); });
                },
                2, 2000, captureConnectionOperation()
            );
            operation.assertCurrent();
            if (!out.res.ok) throw new Error('HTTP ' + out.res.status);
            const data = out.body;
            if (data && data.error) throw new Error(data.error);
            if (myGeneration !== lookupState.customerDataTableFetchGeneration) return;
            const rows = Array.isArray(data && data.rows) ? data.rows : [];
            lookupState.customerDataTableFetchGeneration++;
            lookupState.customerDataTableRows = rows;
            lookupState.customerDataTableFetchedAt = startedAt;
            lookupState.customerDataTableLastFailedAt = 0;
            lookupState.customerTableIsPartial = false;
            clearCustomerTableRetry();
            clearCustomerTableSoonRefresh();
            renderCustomerDataTableStatus(rows);
            filterCustomerDataTable();
        } catch (e) {
            if (!operation.current()) {
                if (lookupState.customerDataTableFetchPromise === running && viewState.customerTableStatus === loadingStatus)
                    viewState.customerTableStatus = 'ការកំណត់បានប្តូរ — សូមទាញតារាងម្ដងទៀត';
                return;
            }
            if (myGeneration !== lookupState.customerDataTableFetchGeneration) return;
            lookupState.customerDataTableLastFailedAt = Date.now();
            scheduleCustomerTableRetry();
            if (window.ZoeErrors) ZoeErrors.capture(e, { zone: 'lookup', context: 'fetchCustomerDataTableRows' });
            viewState.customerTableStatus = "❌ ទាញយកទិន្នន័យបរាជ័យ៖ " + customerTableFailureText(e);
            if (lookupState.customerDataTableRows) filterCustomerDataTable();
        } finally {
            if (lookupState.customerDataTableFetchPromise === running) {
                lookupState.customerDataTableFetchPromise = null;
                if (myGeneration !== lookupState.customerDataTableFetchGeneration && operation.current()
                    && viewState.customerTableStatus === loadingStatus && Array.isArray(lookupState.customerDataTableRows)) {
                    renderCustomerDataTableStatus(lookupState.customerDataTableRows);
                    filterCustomerDataTable();
                }
            }
        }
    });

    lookupState.customerDataTableFetchPromise = running;
    return running;
}

export function renderCustomerDataTableStatus(rows: readonly unknown[]) {
    const ts = lookupState.customerDataTableFetchedAt ? getFormattedClockTime(lookupState.customerDataTableFetchedAt) : '';
    viewState.customerTableStatus = rows.length + ' ជួរដេក' + (ts ? (' — ទាញយកចុងក្រោយ ' + ts) : '');
}

export function filterCustomerDataTable() {
    const rows: CustomerRow[] = lookupState.customerDataTableRows || [];
    const q = latinDigits(fieldValue('customerDataTableSearchInput')).trim().toLowerCase();
    const phoneDigits = PHONE_QUERY_PATTERN.test(q) && !/^\d+\.\d*$/.test(q) ? phoneQueryDigits(q) : [];

    const filtered = q ? rows.filter((r) =>
        String(r.barcode || '').toLowerCase().indexOf(q) !== -1 ||
        String(r.phone || '').toLowerCase().indexOf(q) !== -1 ||
        (phoneDigits.length > 0 && phoneHasDigits(normalizeStoredPhone(r.phone), phoneDigits)) ||
        String(r.cod || '').indexOf(q) !== -1 ||
        String(r.dod || '').indexOf(q) !== -1
    ) : rows;

    if (filtered.length === 0) {
        lookupState.customerTableView = { empty: rows.length === 0 ? 'មិនទាន់មានទិន្នន័យ' : 'រកមិនឃើញ', rows: [], overflow: 0 };
        lookupState.touch();
        return;
    }

    const maxRender = 500;
    lookupState.customerTableView = {
        empty: null,
        rows: filtered.slice(0, maxRender).map((r) => ({
            barcode: String(r.barcode == null ? '' : r.barcode),
            dod: Number(r.dod || 0).toFixed(2),
            cod: Number(r.cod || 0).toFixed(2),
            phone: String(r.phone == null ? '' : r.phone)
        })),
        overflow: Math.max(0, filtered.length - maxRender)
    };
    lookupState.touch();
}

export function clearCustomerDataTableCache() {
    lookupState.sheetScriptVersionSeen = null;
    clearCustomerTableRetry();
    clearCustomerTableSoonRefresh();
    clearZtoWarmSoon();
    lookupState.customerTableIsPartial = false;
    lookupState.customerDataTableSessionGeneration++;
    lookupState.customerDataTableFetchGeneration++;
    lookupState.customerDataTableRows = null;
    lookupState.customerDataTableFetchedAt = 0;
    lookupState.customerDataTableFetchPromise = null;
    lookupState.customerDataTableLastFailedAt = 0;
    autoLookupFailureAt.clear();
    autoLookupInFlight.clear();
    lookupsSupersededByImport.clear();
    clearAutoLookupQueueRetries();
    lookupFastCache.clear();
    lookupState.customerTableView = null;
    viewState.customerTableStatus = '';
}

export function customerTableIsTrusted() {
    if (!lookupState.customerDataTableRows) return false;
    if (navigator.onLine === false) return true;
    return elapsedSince(lookupState.customerDataTableFetchedAt) < CUSTOMER_TABLE_TRUST_MS;
}

export function findCustomerDataTableRow(barcode: unknown): CustomerRow | null {
    if (!lookupState.customerDataTableRows || !barcode) return null;
    if (!customerTableIsTrusted()) return null;
    const target = String(barcode).trim().toUpperCase();
    for (let i = 0; i < lookupState.customerDataTableRows.length; i++) {
        const r = lookupState.customerDataTableRows[i];
        if (String(r.barcode || '').trim().toUpperCase() === target) return r;
    }
    return null;
}

export function normalizeImportedCustomerRows(rows: unknown) {
    const out: ImportedCustomer[] = [];
    const seen = Object.create(null);
    const list = Array.isArray(rows) ? rows : [];
    for (let i = 0; i < list.length; i++) {
        const row = list[i] || [];
        const barcode = sheetImportCellToText(row[0]);
        if (!barcode) continue;
        const phone = sheetImportCellToText(row[3]);
        const record = {
            barcode: barcode,
            dod: sheetImportToMoney(row[1]),
            cod: sheetImportToMoney(row[2]),
            phone: /\d/.test(phone) ? phone : ''
        };
        const key = barcode.toUpperCase();
        if (seen[key] !== undefined) out[seen[key]] = record;
        else {
            seen[key] = out.length;
            out.push(record);
        }
    }
    return out;
}

export function seedCustomerTableFromImport(rows: unknown, mode: string, rowsAfter: unknown, proof?: ImportProof) {
    const records = normalizeImportedCustomerRows(rows);
    if (!lookupApiSupportsList(getLookupApiConfig())) return true;
    if (mode === 'replace') lookupFastCache.clear();
    else records.forEach((record) => lookupFastCache.delete(record.barcode.toUpperCase()));
    const importedKeys = new Set(records.map((record) => record.barcode.toUpperCase()));
    lookupsSupersededByImport.forEach((run, key) => { if (autoLookupInFlight.get(key) !== run) lookupsSupersededByImport.delete(key); });
    autoLookupInFlight.forEach((run, key) => { if (mode === 'replace' || importedKeys.has(key)) lookupsSupersededByImport.set(key, run); });
    if (!records.length) return false;
    const keep = proof && proof.keep ? proof.keep : null;
    const writerAdded = proof && Number.isFinite(proof.added) ? proof.added : null;
    const hadTable = mode !== 'replace' && Array.isArray(lookupState.customerDataTableRows);
    const base: CustomerRow[] = hadTable ? lookupState.customerDataTableRows as CustomerRow[] : [];
    const baseComplete = hadTable && !lookupState.customerTableIsPartial;
    const merged: CustomerRow[] = [];
    const index = Object.create(null);
    for (let i = 0; i < base.length; i++) {
        const row = base[i];
        const key = String((row && row.barcode) || '').trim().toUpperCase();
        if (!key || index[key] !== undefined) continue;
        index[key] = merged.length;
        merged.push({ barcode: row.barcode, dod: Number(row.dod) || 0, cod: Number(row.cod) || 0, phone: row.phone || '' });
    }
    const added = Object.create(null);
    let addedCount = 0;
    for (let j = 0; j < records.length; j++) {
        const record = records[j];
        const key = record.barcode.toUpperCase();
        if (index[key] !== undefined) {
            if (mode === 'newOnly') continue;
            const current: CustomerRow = merged[index[key]];
            merged[index[key]] = keep ? {
                barcode: current.barcode,
                dod: keep.dod ? current.dod : record.dod,
                cod: keep.cod ? current.cod : record.cod,
                phone: keep.phone ? current.phone : record.phone
            } : record;
        } else {
            index[key] = merged.length;
            merged.push(record);
            added[key] = true;
            addedCount++;
        }
    }
    let table = merged;
    const countsAgree = merged.length === Number(rowsAfter) && (writerAdded === null || writerAdded === addedCount);
    let partial = !countsAgree;
    if ((mode === 'newOnly' || keep) && !(baseComplete && countsAgree && writerAdded !== null)) {
        table = merged.filter((row) => !added[String(row.barcode).toUpperCase()]);
        partial = true;
    }
    lookupState.customerDataTableFetchGeneration++;
    lookupState.customerDataTableFetchPromise = null;
    lookupState.customerDataTableRows = table;
    if (!hadTable) lookupState.customerDataTableFetchedAt = Date.now();
    lookupState.customerDataTableLastFailedAt = 0;
    autoLookupFailureAt.clear();
    lookupState.customerTableIsPartial = partial;
    clearCustomerTableRetry();
    renderCustomerDataTableStatus(table);
    filterCustomerDataTable();
    return true;
}

export function rememberCustomerTableRow(barcode: unknown, phone: unknown, cod: LookupScalar, dod: LookupScalar) {
    const key = String(barcode || '').trim().toUpperCase();
    const supersededRun = lookupsSupersededByImport.get(key);
    if (supersededRun !== undefined) {
        lookupsSupersededByImport.delete(key);
        if (autoLookupInFlight.get(key) === supersededRun) {
            lookupFastCache.delete(key);
            return;
        }
    }
    if (!Array.isArray(lookupState.customerDataTableRows)) return;
    if (!key) return;
    const hasPhone = phone !== null && phone !== undefined && String(phone) !== '';
    const hasCod = cod !== null && cod !== undefined && !isNaN(parseFloat(cod));
    const hasDod = dod !== null && dod !== undefined && !isNaN(parseFloat(dod));
    if (!hasPhone && !hasCod && !hasDod) return;
    const readCod = lookupMoneyOf(cod);
    const readDod = lookupMoneyOf(dod);
    if (Number.isNaN(readCod) || Number.isNaN(readDod)) return;
    const row = {
        barcode: String(barcode),
        dod: readDod,
        cod: readCod,
        phone: hasPhone ? String(phone) : ''
    };
    for (let i = 0; i < lookupState.customerDataTableRows.length; i++) {
        const current = lookupState.customerDataTableRows[i];
        if (String((current && current.barcode) || '').trim().toUpperCase() === key) {
            lookupState.customerDataTableFetchGeneration++;
            lookupState.customerDataTableRows[i] = row;
            return;
        }
    }
    lookupState.customerDataTableFetchGeneration++;
    lookupState.customerDataTableRows.push(row);
}

export function askPinForCustomerTable() {
    if (!lookupSecretLocked(getLookupApiConfig()) || isPinFlowPending()) return;
    requestPinBeforeConfig(resumeInSameSession(reloadCustomerDataTable), 'customerTableUnlock');
}

export function reloadCustomerDataTable() {
    const work = fetchCustomerDataTableRows(true, true);
    askPinForCustomerTable();
    return work;
}

export function prefetchCustomerDataTableRowsIfConfigured() {
    const cfg = getLookupApiConfig();
    if (!cfg || !cfg.enabled || !cfg.url) {
        clearCustomerTableRetry();
        clearCustomerTableSoonRefresh();
        return;
    }
    preconnectToLookupHost();
    if (!lookupApiSupportsList(cfg)) {
        clearCustomerTableRetry();
        clearCustomerTableSoonRefresh();
        if (customerTablePrefetchAllowed()) {
            clearZtoWarmSoon();
            warmZtoLookupProxyIfConfigured(cfg);
        } else {
            scheduleZtoWarmSoon();
        }
        return;
    }
    if (!customerTablePrefetchAllowed()) {
        scheduleCustomerTableSoonRefresh();
        return;
    }
    fetchCustomerDataTableRows(false);
}

export function getNestedField(obj: unknown, path: string | null | undefined): LookupScalar {
    if (!obj || !path) return null;
    return path.split('.').reduce((acc: unknown, key) => (acc !== null && acc !== undefined && fieldsOf(acc)[key] !== undefined) ? fieldsOf(acc)[key] : null, obj) as LookupScalar;
}
