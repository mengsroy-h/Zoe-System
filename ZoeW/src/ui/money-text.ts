import { dataState } from '../core/state';
import { statsMoney } from '../domain/ledger';
import { VIEW_NOT_MEASURABLE_TEXT } from '../core/text';

export const MONTHLY_REPORT_UNKNOWN = '—';

export function monthlyReportRiel(dollar: unknown) {
    return Math.round((Number(dollar) || 0) * dataState.exchangeRateRiel);
}

export function collectedMoneyText(dollar: unknown, measurable: unknown) {
    if (!measurable) return MONTHLY_REPORT_UNKNOWN;
    return '$' + statsMoney(dollar).toFixed(2);
}

export function collectedRielText(dollar: unknown, measurable: unknown) {
    if (!measurable) return VIEW_NOT_MEASURABLE_TEXT;
    return monthlyReportRiel(statsMoney(dollar)).toLocaleString() + ' ៛';
}
