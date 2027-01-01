import { acceptFixtureSession } from './helpers/accepted-session';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
/**
 * Guard (list, failed before the fix) — Supabase batch import (`commitScanOperations`) returns silently when the server
 * clock stops being trustworthy between two 8-row chunks: no summary, no «មិនទាន់បញ្ចូល N», and the
 * dialog note stays frozen on «⏳ កំពុងបញ្ចូល 8/9...» although nothing runs any more. The per-row
 * (legacy) lanes report the same stop as «⏸️ មិនទាន់បញ្ចូល».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { importZtoListRows } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';

const h = vi.hoisted(() => ({ saves: [] as any[], commits: 0 }));
vi.mock('../../../../ZoeW/src/features/barcode-ops', () => ({ toggleIndividualBarcodeClose: async () => false,
    openEditBarcodePriceModal: () => {}, closeEditBarcodeModal: () => {}, saveEditedBarcodePrice: () => {},
    applyBarcodeCloseChange: async () => true
}));
vi.mock('../../../../ZoeW/src/features/barcode-remove', async (original) => ({ ...(await original<any>()), openViewListModal: () => {}, removeSingleBarcode: async () => 'failed' }));
vi.mock('../../../../ZoeW/src/features/scan-action', () => ({
    triggerScanAction: () => {}, confirmPhone: async () => {},
    addOrUpdateEntry: async (barcode: string) => { h.saves.push({ barcode }); return true; }
}));
vi.mock('../../../../ZoeW/src/features/scan-shared', async (original) => ({ ...(await original<any>()), dropOptimisticBarcode: () => {} }));
vi.mock('../../../../ZoeW/src/services/scan-pending', async (orig) => ({
    ...(await orig() as any),
    preparePendingScan: (barcode: string, cod: number, dod: number, stampMs: number) => ({ barcode,
        record: { v: 2, id: 'op-' + barcode, barcode, cod, dod, createdAt: stampMs || Date.now(), scanDate: '2026-10-05' } }),
    notePendingScan: () => {}, finishPendingScan: () => {}, releasePendingScan: () => {}, releasePendingScanAfter: () => {},
    warnPendingScans: () => {}, pendingScanIsCurrent: () => true
}));


const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const row = (barcode: string, extra: any = {}) => Object.assign({ barcode, phone: '0960007345', cod: 2.5, dod: 0, at: '2026-10-05 09:00:00', ztoClosed: null, skip: '' }, extra);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    vi.setSystemTime(new Date(NOW));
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
    const options = { databaseURL: 'https://zto-sync-fixture.firebaseio.com' };
    firebaseState.auth = { currentUser: { uid: 'audit-user' }, app: { options } } as any;
    firebaseState.db = { audit: true, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options as any;
    acceptFixtureSession();
    firebaseState.fb = createScanMemorySdk('audit-token').sdk as any;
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


describe('guard ៖ Supabase batch import stops between chunks', () => {
    it('the user is told the import stopped (summary + rows not tried), the note never stays on «⏳ កំពុងបញ្ចូល»', async () => {
        firebaseState.fb = Object.assign(createScanMemorySdk('audit-token').sdk as any, { __supabase: true,
            commitScanOperations: async (_db: any, items: any[]) => {
                h.commits++;
                // the server clock sample goes stale (device suspend / clock divergence) while the first chunk commits
                if (h.commits === 1) resetServerClock();
                return { results: items.map(() => ({ status: 'applied', opId: 'op' })) };
            } });
        const rows = [];
        for (let i = 0; i < 9; i++) rows.push(row('ZTBATCH0000' + i));
        ztoState.ztoListSyncResult = { rows, signedRows: [], from: '2026-10-03', to: '2026-10-06', total: rows.length,
            signedState: 'ok', returned: [], signed: [], palm: false, verifiedAt: NOW, verifiedServerAt: NOW } as any;
        await importZtoListRows();
        expect(h.commits, 'precondition: first chunk of 8 committed').toBe(1);
        expect({ inFlight: ztoState.ztoListSyncInFlight, note: String(viewState.ztoListSyncNote).slice(0, 18),
            toldNotTried: String(viewState.ztoListSyncNote).includes('មិនទាន់បញ្ចូល') })
            .toEqual({ inFlight: false, note: expect.not.stringMatching(/^⏳/), toldNotTried: true });
    });
});
