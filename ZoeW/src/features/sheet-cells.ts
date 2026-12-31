import { roundMoney } from '../core/money';

export function sheetImportCellToText(value: unknown) {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return '';
    if (typeof value === 'number') return isFinite(value) ? String(value) : '';
    return String(value).trim();
}

export function sheetImportToMoney(value: unknown) {
    if (value === null || value === undefined || value === '') return 0;
    const n = typeof value === 'number' ? value : parseFloat(String(value).replace(/[^0-9.\-]/g, ''));
    if (!isFinite(n)) return 0;
    return roundMoney(n);
}
