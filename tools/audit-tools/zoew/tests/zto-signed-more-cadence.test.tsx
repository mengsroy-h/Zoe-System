import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';
/**
 * Guard (failed before the fix · status · sign-close continuation behind the /detail fail backoff). Harness copied from
 * zto-signed-skipped-markers.test.tsx; the rule and scenario are described above the describe() below.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { cleanupInFlight, runAutomaticCleanupRules } from '../../../../ZoeW/src/domain/cleanup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { clearZtoPickupStatusStore, runZtoStatusSweep } from '../../../../ZoeW/src/features/zto-status';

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
    configureFixtureBackend('zto-signed-more-cadence');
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


/**
 * CLAUDE.md «Sign-list sweep»: «the sign read never waits behind the /detail backoff (… scheduleZtoStatusSweep() runs when the
 * sign read is due)» and «≤ ZTO_STATUS_SWEEP_BATCH per round (rest ➜ next round)»; core row «7-day cleanup ↔ ZTO signed list»:
 * «every other failure … backs off ≤ ZTO_SIGNED_SWEEP_FAIL_MAX_MS < ZTO_ABANDON_HOLD_MAX_MS so a retry lands inside the wait».
 *
 * Scenario: shop reopens after a break; many open parcels (> ZTO_STATUS_SWEEP_BATCH × rounds) are ripe and already signed in ZTO.
 * The sign list reads fine, but /detail (status=1) keeps failing ➜ ztoStatusFailStreak climbs ➜ the `more` continuation is
 * scheduled at ztoStatusSweepGapMs() (up to 10 min) instead of the sign cadence, and that pending timer also swallows the 60 s
 * cycle trigger. The 30-min hold episode ends before the remaining signed parcels are closed ➜ they are abandoned (deducted).
 */
describe('guard ៖ the sign-close continuation (`more`) must not wait behind the /detail fail backoff', () => {
    it('all signed ripe parcels close as pickup inside the hold episode even while /detail fails', async () => {
        const { ZTO_STATUS_SWEEP_BATCH, ZTO_ABANDON_HOLD_MAX_MS, ZTO_SIGNED_SWEEP_VISIBLE_MS } = await import('../../../../ZoeW/src/features/zto-status');
        const n = ZTO_STATUS_SWEEP_BATCH * 8 - 3;
        const codes = Array.from({ length: n }, (_, i) => 'ZTPMB' + String(i).padStart(5, '0'));
        dataState.scanHistory = codes.map((code, i) => openItem('m' + i, code, 9 * DAY));
        vi.stubGlobal('fetch', vi.fn(async (u: string) => (String(u).includes('list=1') ? signedPage(codes) : json({ error: 'down' }, 503))));
        const timeouts = vi.spyOn(globalThis, 'setTimeout');
        const delays: number[] = [];
        let nextSweepAt = Date.now();
        const start = Date.now();
        await cleanupNow();
        for (let minute = 0; Date.now() - start <= ZTO_ABANDON_HOLD_MAX_MS + 60000; minute++) {
            if (Date.now() >= nextSweepAt) {
                timeouts.mockClear();
                ztoState.ztoStatusInFlight = false;
                await runZtoStatusSweep(false);
                const timer = ztoState.ztoStatusSweepTimer;
                const call = timeouts.mock.calls.find((c, i) => timeouts.mock.results[i]?.value === timer);
                clearTimeout(timer as any);
                ztoState.ztoStatusSweepTimer = null;
                const delay = call ? Number(call[1]) : Infinity;
                delays.push(delay);
                nextSweepAt = Date.now() + delay;
            }
            vi.setSystemTime(new Date(Date.now() + 60000));
            await cleanupNow();
        }
        const closed = new Set(h.calls.map((c) => c.code));
        const deducted = codes.filter((code, i) => !closed.has(code) && abandoned('m' + i));
        expect.soft(delays.slice(0, 7).every((d) => d <= ZTO_SIGNED_SWEEP_VISIBLE_MS + 1000),
            'continuation delays (ms) after each `more` round: ' + delays.join(', ')).toBe(true);
        expect(deducted, '⛔ ZTO-signed parcels must close as pickup, never be abandoned (deducted)').toEqual([]);
    });
});
