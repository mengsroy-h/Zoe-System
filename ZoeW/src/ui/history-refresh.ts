import { fieldValue } from '../app/refs';
import { dataState, uiState } from '../core/state';
import { getServerNow } from '../core/clock';
import { sanitizePhoneNumber } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { applyCurrentFilter } from '../features/monthly-report';
import { searchByPhone } from '../features/phone-suggest';
import { FOUR_HOURS_MS } from '../features/session';
import { refreshEntryPagePanels } from './entry-list';

export function scheduleHistoryViewRefresh() {
    if (uiState.pendingHistoryViewRefresh) return;
    uiState.pendingHistoryViewRefresh = setTimeout(() => {
        uiState.pendingHistoryViewRefresh = null;
        refreshCurrentHistoryView();
    }, 0);
}

export function refreshCurrentHistoryView() {
    if (sanitizePhoneNumber(fieldValue('searchPhoneInput'))) searchByPhone();
    else applyCurrentFilter();
}

let shownDay = '';

export function refreshViewsOnNewDay() {
    const today = getFormattedDate();
    const previous = shownDay;
    shownDay = today;
    if (!previous || previous === today) return;
    refreshCurrentHistoryView();
    refreshEntryPagePanels();
}

export function sweepRecallHighlights() {
    if (!dataState.scanHistory || !dataState.scanHistory.length) return;
    const now = getServerNow();
    let signature = '';
    dataState.scanHistory.forEach((item) => {
        if ((item.callMark === 'no-answer' || item.callMark === 'no-connect') && item.callMarkTime && (now - item.callMarkTime) >= FOUR_HOURS_MS) {
            signature += item.id + ',';
        }
    });
    if (signature === uiState.lastRecallSignature) return;
    uiState.lastRecallSignature = signature;
    refreshCurrentHistoryView();
}
