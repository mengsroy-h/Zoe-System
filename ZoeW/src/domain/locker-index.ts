import { dataState, uiState } from '../core/state';

export function lockerCodeKey(code: unknown) {
    return String(code === null || code === undefined ? '' : code).trim().toUpperCase();
}

export function buildLockerBarcodeIndex() {
    const idx: typeof uiState.lockerBarcodeIndex = {};
    dataState.scanHistory.forEach((item) => {
        if (!item || !item.id) return;
        if (Array.isArray(item.barcodes) && item.barcodes.length) {
            item.barcodes.forEach((b, i) => {
                if (!b || typeof b !== 'object') return;
                const key = lockerCodeKey(b.code);
                if (key) idx[key] = { itemId: item.id as string, barcodeIdx: i, item };
            });
            return;
        }
    });
    uiState.lockerBarcodeIndex = idx;
}
