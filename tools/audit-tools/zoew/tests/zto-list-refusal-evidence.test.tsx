import { acceptFixtureSession } from './helpers/accepted-session';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
/**
 * Guard (failed before the fix) — Supabase ZTO list import (`importZtoListRows()` ➜ `commitScanOperations`) treated the
 * refusals `zoe_scan_commit_v3` returns before writing anything (`busy` · `held` · `failed` · `duplicate_in_batch`) like an
 * unknown outcome: the row's scan evidence was marked `hold`, recovery later read an operation the server never wrote and held
 * it again ➜ a permanent «unfinished scan» counted in `SCAN_EVIDENCE_MAX_PENDING`. The manual scan queue closes the same
 * answers as not-started (A593); the import must do the same, count them as failed (offered again on the next import) and keep
 * the evidence only for answers that name an operation the server holds (`in_progress` · `conflict` · `cancelled`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { importZtoListRows } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';

const h = vi.hoisted(() => ({ finished: [] as any[], noted: [] as any[] }));
vi.mock('../../../../ZoeW/src/features/barcode-ops', () => ({ toggleIndividualBarcodeClose: async () => false,
    openEditBarcodePriceModal: () => {}, closeEditBarcodeModal: () => {}, saveEditedBarcodePrice: () => {},
    applyBarcodeCloseChange: async () => true
}));
vi.mock('../../../../ZoeW/src/features/barcode-remove', async (original) => ({ ...(await original<any>()), openViewListModal: () => {}, removeSingleBarcode: async () => 'failed' }));
vi.mock('../../../../ZoeW/src/features/scan-action', async (orig) => ({
    ...(await orig() as any),
    triggerScanAction: () => {}, confirmPhone: async () => {},
    addOrUpdateEntry: async () => true
}));
vi.mock('../../../../ZoeW/src/features/scan-shared', async (original) => ({ ...(await original<any>()), dropOptimisticBarcode: () => {} }));
vi.mock('../../../../ZoeW/src/services/scan-pending', async (orig) => ({
    ...(await orig() as any),
    preparePendingScan: (barcode: string, cod: number, dod: number, stampMs: number) => ({ barcode,
        record: { v: 2, id: 'op-' + barcode, barcode, cod, dod, createdAt: stampMs || Date.now(), scanDate: '2026-10-05' } }),
    notePendingScan: (handle: any, stage: string) => { h.noted.push({ barcode: handle && handle.barcode, stage }); },
    finishPendingScan: (handle: any, outcome: string) => { h.finished.push({ barcode: handle && handle.barcode, outcome }); return true; },
    releasePendingScan: () => {}, releasePendingScanAfter: () => {}, warnPendingScans: () => {}, pendingScanIsCurrent: () => true
}));

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const row = (barcode: string) => ({ barcode, phone: '0960007345', cod: 2.5, dod: 0, at: '2026-10-05 09:00:00', ztoClosed: null, skip: '' });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    vi.setSystemTime(new Date(NOW));
    h.finished = [];
    h.noted = [];
    appLocalStore.clear();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    appLocalStore.setItem('zoew_zto_listsync_v1', '1');
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    ztoState.ztoStatusInFlight = false;
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoListSyncResult = null;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    uiState.toasts = [];
    viewState.ztoListSyncNote = '';
    firebaseState.authGeneration++;
    const options = { databaseURL: 'https://zto-refusal-fixture.firebaseio.com' };
    firebaseState.auth = { currentUser: { uid: 'audit-user' }, app: { options } } as any;
    firebaseState.db = { audit: true, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options as any;
    acceptFixtureSession();
    resetServerClock(); acceptServerClockOffset(1, { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() } as any, false);
    firebaseState.sessionExpiryCheck = 'live';
    for (const name of ['ztoListSyncFrom', 'ztoListSyncTo'] as const) {
        const input = document.createElement('input');
        input.value = name === 'ztoListSyncFrom' ? '2026-10-03' : '2026-10-06';
        refTo(name)(input);
    }
    vi.stubGlobal('confirm', () => true);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    appLocalStore.clear();
    refTo('ztoListSyncFrom')(null);
    refTo('ztoListSyncTo')(null);
});

async function importWith(status: string) {
    let commits = 0;
    firebaseState.fb = Object.assign(createScanMemorySdk('audit-token').sdk as any, { __supabase: true,
        commitScanOperations: async (_db: any, items: any[]) => {
            commits++;
            return { ok: true, seq: 1, startSeq: 1, now: NOW, docs: [], results: items.map((item: any) => ({ opId: item.opId, status })) };
        } });
    const code = 'ZTREFUSE' + status.toUpperCase().replace(/[^A-Z]/g, '');
    ztoState.ztoListSyncResult = { rows: [row(code)], signedRows: [], from: '2026-10-03', to: '2026-10-06', total: 1,
        signedState: 'ok', returned: [], signed: [], palm: false, verifiedAt: NOW, verifiedServerAt: NOW } as any;
    await importZtoListRows();
    expect(commits, 'precondition: the row reached the Supabase batch').toBe(1);
    return code;
}

describe('Supabase ZTO list import ៖ server refusal before any write closes the scan evidence (A752)', () => {
    for (const status of ['busy', 'held', 'failed', 'duplicate_in_batch']) {
        it(status + ' ➜ evidence finished as not-started · never held', async () => {
            const code = await importWith(status);
            expect(h.finished.filter((f) => f.barcode === code)).toEqual([{ barcode: code, outcome: 'not-started' }]);
            expect(h.noted.filter((n) => n.barcode === code && n.stage === 'hold')).toEqual([]);
            expect(ztoState.ztoListSyncInFlight).toBe(false);
        });
    }
    for (const status of ['in_progress', 'conflict', 'cancelled']) {
        it('control ៖ ' + status + ' (the server holds the operation) ➜ evidence kept for recovery', async () => {
            const code = await importWith(status);
            expect(h.noted.filter((n) => n.barcode === code && n.stage === 'hold')).toEqual([{ barcode: code, stage: 'hold' }]);
            expect(h.finished.filter((f) => f.barcode === code)).toEqual([]);
        });
    }
});
