import { dataState, uiState } from '../core/state';
import { createStore } from '../core/store';
import { safeFocusScanner } from '../core/timezone';
import { viewState } from '../core/view-state';
import { recalcItemMoneyFromBarcodes } from '../domain/barcode';
import { getLookupApiConfig } from '../services/lookup-mode';
import type { BackendScanCommitItemResult, BackendScanCommitResult } from '../services/backend-types';

export const SCAN_COMMIT_NOT_STARTED = new Set(['busy', 'held', 'failed', 'duplicate_in_batch']);

export function scanVerdictAt(answer: BackendScanCommitResult, index: number): BackendScanCommitItemResult {
    return answer.results[index] ?? { opId: null, status: 'in_progress' };
}

export function dropOptimisticBarcode(code: string | null | undefined) {
    if (!code) return;
    for (let i = dataState.scanHistory.length - 1; i >= 0; i--) {
        const item = dataState.scanHistory[i];
        if (!item || !Array.isArray(item.barcodes)) continue;
        const at = item.barcodes.findIndex((b) => b && b.code === code);
        if (at === -1) continue;
        item.barcodes.splice(at, 1);
        if (!item.barcodes.length) { dataState.scanHistory.splice(i, 1); return; }
        item.count = item.barcodes.length;
        recalcItemMoneyFromBarcodes(item);
        return;
    }
}

export const SCAN_QUEUE_MODE = 'queue-import';
export type ScanQueueRowState = 'wait' | 'looking' | 'found' | 'missing' | 'retry' | 'failed' | 'locked' | 'saving';

export interface ScanQueueRow {
    code: string;
    state: ScanQueueRowState;
    phone: string;
    cod: number;
    dod: number;
    from: string;
    note: string;
}

export const scanQueueState = createStore<{ rows: ScanQueueRow[]; importing: boolean; progress: string; locked: boolean }>('scanQueue', {
    rows: [],
    importing: false,
    progress: '',
    locked: false
});

export function scanQueueActive() {
    const cfg = getLookupApiConfig();
    return !!(cfg && cfg.enabled && cfg.url);
}

export function refreshRemoveScanBanner() {
    viewState.removeScanDetail = uiState.scanRemoveInFlight
        ? `កំពុងដក Barcode ${uiState.scanRemoveInFlight.barcodeCode}… សូមកុំស្កេនស្ទួន។`
        : 'ស្កេន Barcode ហើយផ្ទៀងផ្ទាត់ព័ត៌មានមុនដក។';
}

export function clearScannedRemovalInFlight(itemId: string, barcodeCode: string, operationToken: object) {
    if (!uiState.scanRemoveInFlight) return;
    if (operationToken && uiState.scanRemoveInFlight.operationToken !== operationToken) return;
    if (itemId && uiState.scanRemoveInFlight.itemId !== itemId) return;
    if (barcodeCode && uiState.scanRemoveInFlight.barcodeCode !== barcodeCode) return;
    uiState.scanRemoveInFlight = null;
    refreshRemoveScanBanner();
    safeFocusScanner();
}
