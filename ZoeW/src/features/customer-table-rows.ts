import { fieldsOf } from '../core/check';
import { elapsedSince } from '../core/elapsed';
import { lookupState } from '../core/state';
import { viewState } from '../core/view-state';
import { lookupMoneyOf } from '../domain/parcel-number';
import { autoLookupFailureAt, autoLookupInFlight, clearAutoLookupQueueRetries, lookupFastCache } from './auto-lookup-state';
import { CUSTOMER_TABLE_TRUST_MS, clearCustomerTableRetry, clearCustomerTableSoonRefresh, clearZtoWarmSoon } from './customer-table-timing';

export type LookupScalar = string | number | null | undefined;
export type CustomerRow = { barcode?: unknown; phone?: LookupScalar; cod?: LookupScalar; dod?: LookupScalar };
export const lookupsSupersededByImport = new Map<string, unknown>();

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
    for (const r of lookupState.customerDataTableRows) {
        if (String(r.barcode || '').trim().toUpperCase() === target) return r;
    }
    return null;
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

export function getNestedField(obj: unknown, path: string | null | undefined): LookupScalar {
    if (!obj || !path) return null;
    return path.split('.').reduce((acc: unknown, key) => (acc !== null && acc !== undefined && fieldsOf(acc)[key] !== undefined) ? fieldsOf(acc)[key] : null, obj) as LookupScalar;
}
