import { getLookupApiConfig, ztoTrashModeOf } from './lookup-config';
import { lookupApiIsAppsScript } from './lookup-api';

export type DataSource = 'zto' | 'sheet';

export const ZTO_MONEY_LOCK_TEXT = '🔒 ភ្ជាប់ ZTO (Login ឬ Cookie) — COD · DOD · ចំនួនកញ្ចប់ យកពី Server ZTO ប៉ុណ្ណោះ មិនអាចកែបានទេ (កែបានតែលេខទូរស័ព្ទ)';

export const ZTO_BARCODE_LOCK_TEXT = '🔒 កញ្ចប់នេះបញ្ចូលពី ZTO — COD · DOD ត្រូវតែដូច Server ZTO មិនអាចកែបានទេ (កែបានតែលេខទូរស័ព្ទ)';

export const UNKNOWN_SOURCE_LOCK_TEXT = '🔒 កញ្ចប់នេះបញ្ចូលមុនពេល App កត់ប្រភពទិន្នន័យ — ដើម្បីការពារទិន្នន័យ ZTO មិនអាចកែ COD · DOD បានទេ (កែបានតែលេខទូរស័ព្ទ)';

export const SHEET_ONLY_EDIT_TEXT = '🔒 កែ COD · DOD · ចំនួនកញ្ចប់ បានតែពេលភ្ជាប់ Sheet Lookup ប៉ុណ្ណោះ';

export function dataSourceValid(value): value is DataSource {
    return value === 'zto' || value === 'sheet';
}

export function ztoLookupConnected(cfg = getLookupApiConfig()) {
    return ztoTrashModeOf(cfg) !== 'local';
}

export function sheetLookupConnected(cfg = getLookupApiConfig()) {
    return !!cfg && cfg.enabled === true && lookupApiIsAppsScript(cfg);
}

export function currentScanSource(cfg = getLookupApiConfig()): DataSource {
    return ztoLookupConnected(cfg) ? 'zto' : 'sheet';
}

export function moneyEditBlockText(barcode?, cfg = getLookupApiConfig()) {
    if (ztoLookupConnected(cfg)) return ZTO_MONEY_LOCK_TEXT;
    if (!sheetLookupConnected(cfg)) return SHEET_ONLY_EDIT_TEXT;
    if (barcode !== undefined && barcode?.src === 'zto') return ZTO_BARCODE_LOCK_TEXT;
    if (barcode !== undefined && barcode?.src !== 'sheet') return UNKNOWN_SOURCE_LOCK_TEXT;
    return '';
}
