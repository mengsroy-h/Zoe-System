import { getServerNow } from '../core/clock';
import { getZoneDateKey } from '../core/timezone';
import { uiState, dataState } from '../core/state';

export function getFilteredDataByDate() {
    const now = getServerNow();
    const todayStr = getZoneDateKey(now, 0);
    const yesterdayStr = getZoneDateKey(now, -1);
    const dayBeforeStr = getZoneDateKey(now, -2);

    if (uiState.currentFilterMode === 'today') {
        return dataState.scanHistory.filter(item => item.scanDate === todayStr);
    } else if (uiState.currentFilterMode === 'yesterday') {
        return dataState.scanHistory.filter(item => item.scanDate === yesterdayStr);
    } else if (uiState.currentFilterMode === 'dayBefore') {
        return dataState.scanHistory.filter(item => item.scanDate === dayBeforeStr);
    } else if (uiState.currentFilterMode === 'custom') {
        return dataState.scanHistory.filter(item => item.scanDate === uiState.customFilterDate);
    } else {
        return dataState.scanHistory;
    }
}
