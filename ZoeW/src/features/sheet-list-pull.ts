import { firebaseState, lookupState } from '../core/state';
import { liveShopScope, shopScopePending } from '../core/shop-scope';
import { sessionUserActionAllowed } from '../core/session-verification';
import { latinDigits } from '../core/text';
import { isBarcodeAlreadyUsed } from '../domain/registry';
import { fetchCustomerDataTableRows } from './customer-table';
import { customerTableIsTrusted } from './customer-table-rows';
import { sheetLookupConnected } from './data-source';
import { isPinFlowPending, resumeInSameSession } from './pin-flow';
import { lookupSecretLocked } from '../services/lookup-request';
import { requestPinBeforeConfig } from './pin';
import { SCAN_QUEUE_MAX, enqueueScannedBarcodes, openScanQueueModal } from './scan-queue';
import { scanQueueActive, scanQueueState } from './scan-shared';
import { askInApp } from '../ui/ask';
import { closeModal } from '../ui/modal';
import { showToast } from '../ui/toast';
import { getLookupApiConfig } from '../services/lookup-mode';

export const SHEET_LIST_NEED_SHEET_TEXT = '📗 ទាញបញ្ជីបានតែពេលភ្ជាប់ Sheet Lookup (Google Sheet) ហើយបើកការស្វែងរកស្វ័យប្រវត្តិ';

let sheetListPullRunning = false;

export function sheetListMissingCodes(rows: unknown, used: (code: string) => boolean = isBarcodeAlreadyUsed): string[] {
    if (!Array.isArray(rows)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const row of rows) {
        const code = latinDigits(String((row && row.barcode) ?? '')).trim();
        if (!code || code.length > 64) continue;
        const key = code.toUpperCase();
        if (seen.has(key)) continue;
        seen.add(key);
        if (used(code)) continue;
        out.push(code);
    }
    return out;
}

export function sheetListPickNewest(codes: string[], room: number): string[] {
    if (room <= 0) return [];
    return codes.length > room ? codes.slice(codes.length - room) : codes.slice();
}

export async function pullSheetListToScanQueue() {
    if (sheetListPullRunning) { showToast('⏳ កំពុងទាញបញ្ជីពី Sheet...'); return; }
    if (!sessionUserActionAllowed('scan')) return;
    const cfg = getLookupApiConfig();
    if (!sheetLookupConnected(cfg) || !scanQueueActive()) { showToast(SHEET_LIST_NEED_SHEET_TEXT); return; }
    if (lookupSecretLocked(cfg)) {
        if (!isPinFlowPending()) requestPinBeforeConfig(resumeInSameSession(pullSheetListToScanQueue), 'sheetListUnlock');
        return;
    }
    if (navigator.onLine === false) { showToast('⚠️ ក្រៅបណ្ដាញ — មិនអាចទាញបញ្ជីពី Sheet បានទេ'); return; }
    sheetListPullRunning = true;
    const ownerScope = liveShopScope();
    const ownerGeneration = firebaseState.authGeneration;
    const sameSession = () => ownerScope === liveShopScope() && !shopScopePending() && ownerGeneration === firebaseState.authGeneration;
    try {
        const fetchGeneration = lookupState.customerDataTableFetchGeneration;
        await fetchCustomerDataTableRows(true, true);
        if (!sameSession()) return;
        if (!sheetLookupConnected(getLookupApiConfig())) { showToast(SHEET_LIST_NEED_SHEET_TEXT); return; }
        const rows = lookupState.customerDataTableRows;
        if (!Array.isArray(rows) || lookupState.customerDataTableFetchGeneration === fetchGeneration
            || lookupState.customerDataTableLastFailedAt !== 0 || !customerTableIsTrusted()) {
            showToast('❌ ទាញបញ្ជីពី Sheet មិនបាន — សូមព្យាយាមម្ដងទៀត');
            return;
        }
        const missing = sheetListMissingCodes(rows);
        if (!missing.length) { showToast('ℹ️ គ្មានកញ្ចប់ថ្មីក្នុង Sheet ទេ — Barcode ទាំងអស់មានក្នុង ZoeW រួចហើយ'); return; }
        const room = SCAN_QUEUE_MAX - scanQueueState.rows.length;
        const picked = sheetListPickNewest(missing, room);
        if (!picked.length) { showToast(`⚠️ ជួរ «📥» ពេញ (${SCAN_QUEUE_MAX}) — សូមចុច «📥 បញ្ចូល» ជាមុនសិន`); return; }
        const capped = picked.length < missing.length
            ? `\n\nSheet មាន ${missing.length} Barcode មិនទាន់មានក្នុង ZoeW ➜ យកតែ ${picked.length} ជួរចុងក្រោយ (ជួរ «📥» ទុកបាន ${SCAN_QUEUE_MAX})។`
            : '';
        const question = `ដាក់ ${picked.length} Barcode ពី Sheet ចូលជួរ «📥»?` + capped
            + '\n\nលេខទូរស័ព្ទ · COD · DOD យកពី Sheet ដោយផ្ទាល់។ មិនទាន់ចូលប្រវត្តិទេ ➜ ពិនិត្យក្នុង «👁️ មើល» ដកជួរដែលមិនមែនកញ្ចប់នៅហាង រួចចុច «📥 បញ្ចូល»។'
            + '\nកញ្ចប់ចាស់ដែលបានសម្អាតចេញពី ZoeW អាចលេចមកវិញ ព្រោះ Sheet គ្មានថ្ងៃខែ។';
        if (!await askInApp(question, '📥 ដាក់ចូលជួរ', sameSession) || !sameSession()) return;
        const out = enqueueScannedBarcodes(picked);
        const parts = ['📥 ចូលជួរ ' + out.added + ' Barcode ពី Sheet'];
        if (out.used) parts.push('មានក្នុងប្រព័ន្ធរួច ' + out.used);
        if (out.queued) parts.push('នៅក្នុងជួររួច ' + out.queued);
        if (out.full) parts.push('ជួរពេញ មិនបានចូល ' + out.full);
        showToast(parts.join(' · ') + ' — ពិនិត្យ រួចចុច «📥 បញ្ចូល»។');
        if (out.added || out.queued) {
            closeModal('customerDataTableModal');
            openScanQueueModal();
        }
    } finally {
        sheetListPullRunning = false;
    }
}
