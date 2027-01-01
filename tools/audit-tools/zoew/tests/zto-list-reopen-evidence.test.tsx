import { acceptFixtureSession } from './helpers/accepted-session';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
/**
 * Guard (list, failed before the fix) — closing and reopening the ZTO list dialog while a pull is still in flight
 * (status probes of old rows) wipes the pull's own Sign evidence; the in-flight pull then publishes
 * its result without it ➜ a parcel ZTO already signed is shown and imported as open.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import {
    classifyZtoListRows, closeZtoListSyncModal, importZtoListRows, openZtoListSyncModal, runZtoListSyncPreview
} from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';

const h = vi.hoisted(() => ({ saves: [] as any[] }));
vi.mock('../../../../ZoeW/src/features/barcode-ops', () => ({ toggleIndividualBarcodeClose: async () => false,
    openEditBarcodePriceModal: () => {}, closeEditBarcodeModal: () => {}, saveEditedBarcodePrice: () => {},
    applyBarcodeCloseChange: async () => true
}));
vi.mock('../../../../ZoeW/src/features/barcode-remove', async (original) => ({ ...(await original<any>()), openViewListModal: () => {}, removeSingleBarcode: async () => 'failed' }));
vi.mock('../../../../ZoeW/src/features/scan-action', () => ({
    triggerScanAction: () => {}, confirmPhone: async () => {},
    addOrUpdateEntry: async (barcode: string, phone: string, cod: number, dod: number, locker: string, stampMs: number, closedAtMs: number) => {
        h.saves.push({ barcode, closedAtMs });
        dataState.scanHistory = dataState.scanHistory.concat([{ id: 'it-' + barcode, phone, scanDate: getZoneDateKey(stampMs, 0), isClosed: !!closedAtMs,
            createdAt: stampMs, barcodes: [{ code: barcode, isClosed: !!closedAtMs, cod, dod, createdAt: stampMs }] }]);
        return true;
    }
}));
vi.mock('../../../../ZoeW/src/features/scan-shared', async (original) => ({ ...(await original<any>()), dropOptimisticBarcode: () => {} }));

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((y) => { resolve = y; }); return { promise, resolve }; }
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

describe('guard ៖ dialog closed + reopened while the pull is in flight', () => {
    it('the pull that finishes afterwards still carries its own Sign evidence (signed row stays born closed)', async () => {
        const probe = deferred<Response>();
        const fetch = vi.fn((url: string) => {
            const u = new URL(url);
            if (u.searchParams.get('returned') === '1') return Promise.resolve(json({ success: true, list: true, enabled: true, kind: 'returned', rows: [], returned: null, returnedOk: false }));
            if (u.searchParams.get('sent') === '1') return Promise.resolve(json({ success: true, list: true, enabled: true, kind: 'sent', rows: [], sent: null, sentOk: false }));
            if (u.searchParams.get('list') === '1') {
                return Promise.resolve(json({ success: true, list: true, enabled: true, pages: 1, total: 2,
                    rows: [row('ZTSIGNED0001'), row('ZTOLDROW0001', { at: '2026-09-20 08:00:00' })],
                    signed: ['ZTSIGNED0001'], signedOk: true, signedPages: 1 }));
            }
            return probe.promise; // /detail status probe of the old row
        });
        vi.stubGlobal('fetch', fetch);
        const running = runZtoListSyncPreview();
        await vi.waitFor(() => expect(fetch.mock.calls.some((c) => !new URL(String(c[0])).searchParams.get('list'))).toBe(true));
        // Staff closes the dialog by mistake and opens it again while the pull is still running.
        closeZtoListSyncModal();
        openZtoListSyncModal();
        probe.resolve(json({ found: true, ztoClosed: false }));
        await running;
        const result = ztoState.ztoListSyncResult;
        expect(result, 'the in-flight pull published its result into the reopened dialog').toBeTruthy();
        const groups = classifyZtoListRows(result.rows, [], [], result.signedRows, result, {});
        const signed = groups.fresh.find((r: any) => r.barcode === 'ZTSIGNED0001');
        await importZtoListRows();
        const saved = h.saves.find((s) => s.barcode === 'ZTSIGNED0001');
        expect({ previewBornClosed: signed && signed.closedAtZto, importedClosed: !!(saved && saved.closedAtMs > 0) },
            'ZTO signed this parcel in this very read ➜ it must still show and import as «យករួច» (born closed)')
            .toEqual({ previewBornClosed: true, importedClosed: true });
    });
});
