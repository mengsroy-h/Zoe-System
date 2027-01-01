import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
/**
 * Guard (failed before the fix · status · restore markers): CLAUDE.md core row «7-day cleanup ↔ ZTO signed list»:
 * abandon waits for a fresh complete signed read «… every match closed …» so signed parcels close as pickup
 * instead of expiring (deduct).
 *
 * Scenario: an 8-day-old open barcode P is in the ZTO sign list, but its history row carries restore markers
 * (a restore is merging another trash copy into that row) when the sign read runs. `collectOpenBarcodesForZtoStatus()`
 * skips rows with restore markers, so P is neither closed nor counted as an unfinished match ➜ the round is
 * declared complete. Seconds later the restore finishes (markers gone) ➜ the next cleanup pass sees a fresh complete
 * read whose server stamp covers P's ripe moment ➜ P is abandoned (money deducted) although ZTO says it was signed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { cleanupInFlight, runAutomaticCleanupRules } from '../../../../ZoeW/src/domain/cleanup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { clearZtoPickupStatusStore, runZtoStatusSweep, ztoAbandonCleanupIsHeld } from '../../../../ZoeW/src/features/zto-status';

const h = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('../../../../ZoeW/src/features/barcode-ops', () => ({
    toggleIndividualBarcodeClose: async () => false,
    openEditBarcodePriceModal: () => {},
    closeEditBarcodeModal: () => {},
    saveEditedBarcodePrice: () => {},
    applyBarcodeCloseChange: async (itemId: string, code: string, closed: boolean) => {
        h.calls.push({ itemId, code, closed });
        const item = dataState.scanHistory.find((i: any) => i && i.id === itemId);
        const b = item && item.barcodes.find((x: any) => x.code === code);
        if (b) { b.isClosed = closed; b.closedAt = Date.now(); item.isClosed = item.barcodes.every((x: any) => x.isClosed); }
        return true;
    }
}));
vi.mock('../../../../ZoeW/src/features/barcode-remove', async (original) => ({ ...(await original<any>()), openViewListModal: () => {}, removeSingleBarcode: async () => 'failed' }));

const NOW = Date.UTC(2026, 9, 6, 3, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let tx: string[] = [];

function openItem(id: string, code: string, ageMs: number) {
    return { id, phone: '0960007345', scanDate: getZoneDateKey(NOW - ageMs, 0), isClosed: false, createdAt: NOW - ageMs,
        cod: 1, dod: 0, count: 1, barcode: code, barcodes: [{ code, isClosed: false, cod: 1, dod: 0 }] } as any;
}
function signedPage(codes: string[]) {
    return json({ success: true, list: true, enabled: true, kind: 'signed', page: 1, pages: 1, total: codes.length,
        rows: [], otherScans: 0, signedScans: codes.length, signed: codes, signedOk: true });
}
const abandoned = (id: string) => tx.includes('zoew_scan_history_cod_dod/' + id);
async function cleanupNow() {
    cleanupInFlight.clear();
    runAutomaticCleanupRules();
    for (let turn = 0; cleanupInFlight.size && turn < 40; turn++) await Promise.resolve();
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    appLocalStore.clear();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    h.calls.length = 0;
    tx = [];
    cleanupInFlight.clear();
    ztoState.ztoStatusInFlight = false;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    uiState.isModalOpen = false;
    uiState.toasts = [];
    firebaseState.authGeneration++;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.serverClockTrusted = true;
    (firebaseState as any).sessionExpiryCheck = 'live';
    firebaseState.isDatabaseConnected = true;
    firebaseState.auth = { currentUser: { uid: 'audit-user' } } as any;
    firebaseState.db = { name: 'audit-db' } as any;
    firebaseState.fb = {
        ref: (_db: unknown, path: string) => ({ path }),
        runTransaction: (ref: { path: string }) => {
            tx.push(ref.path);
            return Promise.reject(Object.assign(new Error('audit: not applied'), { txOutcome: 'not-applied' }));
        },
        getIdTokenResult: async () => ({ token: 'audit-token' })
    } as any;
    configureFixtureBackend('zto-signed-skipped-markers');
    acceptFixtureSession();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    appLocalStore.clear();
    firebaseState.db = null as any;
    firebaseState.fb = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
});

describe('guard ៖ a signed match hidden behind restore markers must not make the sign read complete', () => {
    it('signed 8-day parcel whose row carried restore markers during the read is not abandoned once the markers clear', async () => {
        const marked = openItem('rowP', 'ZTPRB00001', 8 * DAY);
        marked.restoreClaimId = 'trashSrc1';
        marked.restoreClaimToken = 'tok';
        dataState.scanHistory = [marked, openItem('rowQ', 'ZTPRB00002', 2 * DAY)];
        vi.stubGlobal('fetch', vi.fn(async () => signedPage(['ZTPRB00001'])));
        await runZtoStatusSweep(false);
        expect(fetch, 'precondition: the sign list was read').toHaveBeenCalled();
        expect(h.calls, 'precondition: P was not closed (row skipped while marked)').toEqual([]);
        // The restore finalizes: the snapshot delivers the same row without markers, seconds later.
        const cleared = openItem('rowP', 'ZTPRB00001', 8 * DAY);
        vi.setSystemTime(new Date(NOW + 5000));
        dataState.scanHistory = [cleared, dataState.scanHistory[1]];
        expect.soft(ztoAbandonCleanupIsHeld(NOW - DAY), 'a read that left a signed match open is not complete ➜ abandon must keep waiting').toBe(true);
        await cleanupNow();
        expect(abandoned('rowP'), '⛔ ZTO signed P ➜ it must close as pickup, never expire as abandon (deduct)').toBe(false);
    });
});

describe('guard ៖ a signed match hidden behind a Delete-all claim must not make the sign read complete', () => {
    it('signed 8-day parcel whose row carried a clearClaim during the read is not abandoned once the claim clears', async () => {
        const claimed = openItem('rowC', 'ZTPRB00003', 8 * DAY);
        claimed.clearClaim = { token: 'clear-tok', claimedAt: NOW - 1000, deletedAt: NOW - 1000, trashGeneration: 1 };
        dataState.scanHistory = [claimed, openItem('rowD', 'ZTPRB00004', 2 * DAY)];
        vi.stubGlobal('fetch', vi.fn(async () => signedPage(['ZTPRB00003'])));
        await runZtoStatusSweep(false);
        expect(fetch, 'precondition: the sign list was read').toHaveBeenCalled();
        expect(h.calls, 'precondition: C was not closed (row skipped while claimed)').toEqual([]);
        const released = openItem('rowC', 'ZTPRB00003', 8 * DAY);
        vi.setSystemTime(new Date(NOW + 5000));
        dataState.scanHistory = [released, dataState.scanHistory[1]];
        expect.soft(ztoAbandonCleanupIsHeld(NOW - DAY), 'a read that left a signed match open is not complete ➜ abandon must keep waiting').toBe(true);
        await cleanupNow();
        expect(abandoned('rowC'), '⛔ ZTO signed C ➜ it must close as pickup, never expire as abandon (deduct)').toBe(false);
    });
});
