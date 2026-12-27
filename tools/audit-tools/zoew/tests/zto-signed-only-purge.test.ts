import { acceptFixtureSession } from './helpers/accepted-session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupServerRead } from './helpers/cleanup-server-read';
import { prunedPut } from './helpers/purge-slot-model';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey, ztoScanStampMillis } from '../../../../ZoeW/src/core/timezone';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { cleanupInFlight, runAutomaticCleanupRules, runAutomaticDeletedCleanup } from '../../../../ZoeW/src/domain/cleanup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { addOrUpdateEntry } from '../../../../ZoeW/src/features/scan-action';
import { applyBarcodeCloseChange } from '../../../../ZoeW/src/features/barcode-ops';
import { classifyZtoListRows, importZtoListRows } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore, setZtoPickupVerdict } from '../../../../ZoeW/src/features/zto-status';
import { resetZtoFinalMarks, syncZtoFinalMarks } from '../../../../ZoeW/src/features/zto-final-marks';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const REGISTRY = 'zoew_barcode_registry';
const H = 60 * 60 * 1000;
const DAY = 24 * H;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lab = { latMs: 5, store: {} as Record<string, any> };

function getPath(path: string) {
    const parts = path.split('/').filter(Boolean);
    let cur: any = lab.store;
    for (const p of parts) {
        if (!cur || typeof cur !== 'object' || !(p in cur)) return null;
        cur = cur[p];
    }
    return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
}
function setPath(path: string, value: any) {
    const parts = path.split('/').filter(Boolean);
    let cur: any = lab.store;
    if (value === null || value === undefined) {
        for (let i = 0; i < parts.length - 1; i++) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') return;
            cur = cur[parts[i]];
        }
        prunedPut(lab.store, path, null);
        return;
    }
    for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = JSON.parse(JSON.stringify(value));
}
function makeFb() {
    return {
        getIdTokenResult: async () => ({ token: 't' }),
        ref: (_db: unknown, path = '') => ({ path }),
        get: async (ref: any) => {
            await sleep(lab.latMs);
            const v = getPath(ref.path);
            return { val: () => v, exists: () => v !== null };
        },
        update: async (ref: any, payload: any) => {
            await sleep(lab.latMs);
            for (const k of Object.keys(payload)) setPath(ref.path + '/' + k, payload[k]);
            return true;
        },
        set: async (ref: any, value: any) => {
            await sleep(lab.latMs);
            setPath(ref.path, value);
            return true;
        },
        runTransaction: async (ref: any, fn: any) => {
            await sleep(lab.latMs);
            const cur = getPath(ref.path);
            const next = fn(cur);
            if (next === undefined) return { committed: false, snapshot: { val: () => cur }, txOutcome: 'not-applied' };
            setPath(ref.path, next);
            const v = getPath(ref.path);
            return { committed: true, snapshot: { val: () => v }, txOutcome: 'committed' };
        },
        onValue: () => () => {},
        off: () => {},
        increment: (n: number) => n
    };
}
const listOf = (node: any) => node && typeof node === 'object' ? Object.keys(node).map((k) => node[k]) : [];
function syncViewFromStore() {
    dataState.scanHistory = listOf(lab.store[HISTORY]);
    dataState.deletedItems = listOf(lab.store[TRASH]);
    dataState.dailyPickupData = getPath('zoew_daily_pickup_cod_dod') || {};
}
function at(ms: number) {
    vi.setSystemTime(new Date(ms));
}
async function settle(ms = 150) {
    await sleep(ms);
}
function numberAfter(label: string) {
    const match = viewState.ztoListSyncNote.match(new RegExp(label + ' (\\d+)'));
    return match ? Number(match[1]) : 0;
}

const CODE = 'ZTX1000001';
const PHONE = '0961234567';
const D = Date.UTC(2026, 8, 5, 3, 0, 0);
const SIGN_AT = D + H;
const S_AT = '2026-09-05 11:00:00';
const PULL = D + 30 * DAY + 2.5 * H;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(D);
    lab.store = {};
    appLocalStore.clear();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
        url: 'https://example.invalid/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    appLocalStore.setItem('zoew_zto_listsync_v1', '1');
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    resetZtoFinalMarks();
    cleanupInFlight.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoListSyncResult = null;
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyCollectedData = {};
    dataState.dailyPickupData = {};
    dataState.deletedCleanupInFlight = false;
    uiState.isModalOpen = false;
    uiState.toasts = [];
    viewState.ztoListSyncNote = '';
    firebaseState.authGeneration++;
    const options = { databaseURL: 'https://signed-only-purge-fixture.firebaseio.com' };
    firebaseState.auth = { currentUser: { uid: 'purge-user', getIdToken: async () => 't' }, app: { options } } as any;
    firebaseState.db = { purge: true, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options;
    acceptFixtureSession();
    firebaseState.isDatabaseConnected = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.fb = makeFb() as any;
    for (const [name, path] of [['dbRefHistory', HISTORY], ['dbRefDeleted', TRASH],
        ['dbRefDailyRevenue', 'zoew_daily_revenue_cod_dod'], ['dbRefMonthlyRevenue', 'zoew_monthly_revenue_cod_dod'],
        ['dbRefDailyCollected', 'zoew_daily_collected_cod_dod'], ['dbRefDailyPickup', 'zoew_daily_pickup_cod_dod'],
        ['dbRefRegistry', REGISTRY]] as const) {
        (firebaseState as any)[name] = { path };
    }
    firebaseState.dbLivenessProbe = Promise.resolve(null) as any;
    vi.stubGlobal('fetch', cleanupServerRead(getPath));
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('alert', () => undefined);
    (window as any).ZoeErrors = { capture: () => {} };
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    resetZtoFinalMarks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as any).ZoeErrors;
    firebaseState.dbLivenessProbe = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
    appLocalStore.clear();
});

async function scanCloseAndClean(untilMs: number) {
    expect(await addOrUpdateEntry(CODE, PHONE, 10, 0, 'N/A', 0, 0)).toBe(true);
    expect(getPath(REGISTRY + '/' + barcodeRegistryKey(CODE))).toMatchObject({ v: 2, actorUid: 'purge-user' });
    const item = dataState.scanHistory.find((i: any) => i.barcodes.some((b: any) => b.code === CODE));
    expect(await applyBarcodeCloseChange(item.id, CODE, true, { silent: true, showModal: false })).toBe(true);
    at(SIGN_AT);
    syncViewFromStore();
    cleanupInFlight.clear();
    const unsignedHistory = getPath(HISTORY);
    const revenue = getPath('zoew_daily_revenue_cod_dod');
    runAutomaticCleanupRules();
    await settle(400);
    expect(getPath(HISTORY)).toEqual(unsignedHistory);
    expect(listOf(getPath(TRASH))).toHaveLength(0);
    expect(getPath('zoew_daily_revenue_cod_dod')).toEqual(revenue);

    setZtoPickupVerdict(CODE, true, S_AT);
    expect(await syncZtoFinalMarks()).toBe(1);
    syncViewFromStore();
    expect(dataState.scanHistory[0].barcodes[0]).toMatchObject({ ztoSignedAt: SIGN_AT, ztoSignedExact: true });
    runAutomaticCleanupRules();
    await settle(400);
    expect(listOf(getPath(HISTORY))).toHaveLength(1);
    expect(listOf(getPath(TRASH))).toHaveLength(0);
    at(D + 2 * H);
    runAutomaticCleanupRules();
    await settle(400);
    syncViewFromStore();
    expect(dataState.scanHistory).toHaveLength(0);
    expect(dataState.deletedItems).toHaveLength(1);
    expect(dataState.deletedItems[0]).toMatchObject({ trashMode: 'cookie', restoreBlocked: true });
    expect(getPath('zoew_daily_revenue_cod_dod')).toEqual(revenue);
    at(untilMs);
    syncViewFromStore();
    dataState.deletedCleanupInFlight = false;
    await runAutomaticDeletedCleanup();
    await settle(400);
    syncViewFromStore();
}
const signedRowsFor = (code: string, at = S_AT) => [{ barcode: code, phone: PHONE, cod: 10, dod: 0, at, from: '' }];

describe('signed-only list row of a parcel ZoeW already picked up, after its pickup trash was purged (ZTO-2)', () => {
    it('1. scan ➜ hand close ➜ Sign confirmed before 2h ➜ cleanup after close +2h ➜ 30d purge ➜ list pull skipped · ledger counts once', async () => {
        const dayKey = getZoneDateKey(D, 0);
        await scanCloseAndClean(PULL);
        expect(listOf(getPath(TRASH)).length).toBe(0);
        expect(getPath(REGISTRY + '/' + barcodeRegistryKey(CODE))).toBe(null);
        const range = { from: '2026-09-05', to: getZoneDateKey(PULL, 0) };
        const groups = classifyZtoListRows([], dataState.scanHistory, dataState.deletedItems, signedRowsFor(CODE), range, dataState.dailyPickupData);
        expect(groups.fresh.length).toBe(0);
        expect(groups.skipped.some((r: any) => r.key === barcodeRegistryKey(CODE) && r.skip === 'too-old-purged')).toBe(true);
        ztoState.ztoListSyncResult = { rows: [], signedRows: signedRowsFor(CODE), from: range.from, to: range.to, total: 0 } as any;
        await importZtoListRows();
        await settle(300);
        expect(numberAfter('✅ បញ្ចូល')).toBe(0);
        expect(listOf(getPath(HISTORY)).length).toBe(0);
        expect(getPath('zoew_daily_revenue_cod_dod/' + dayKey).codDollar).toBe(10);
    }, 20000);

    it('2. control ៖ 29 days (pickup trash still there) ➜ existing, nothing imported', async () => {
        await scanCloseAndClean(D + 29 * DAY);
        expect(dataState.deletedItems.length).toBe(1);
        const range = { from: '2026-09-05', to: getZoneDateKey(D + 29 * DAY, 0) };
        const groups = classifyZtoListRows([], dataState.scanHistory, dataState.deletedItems, signedRowsFor(CODE), range, dataState.dailyPickupData);
        expect(groups.fresh.length).toBe(0);
        expect(groups.existing.length).toBe(1);
    }, 20000);

    it('3. reverse ៖ an unseen signed-only parcel still within retention is imported born closed', async () => {
        at(PULL);
        const other = 'ZTX2000002';
        const unseenSignedRows = signedRowsFor(other, '2026-09-05 13:00:00');
        const range = { from: '2026-09-05', to: getZoneDateKey(PULL, 0) };
        const groups = classifyZtoListRows([], [], [], unseenSignedRows, range, { [getZoneDateKey(D, 0)]: { pickedUpBarcodes: { [barcodeRegistryKey(CODE)]: PHONE } } });
        expect(groups.fresh.length).toBe(1);
        expect(groups.fresh[0].signedOnly).toBe(true);
        ztoState.ztoListSyncResult = { rows: [], signedRows: unseenSignedRows, verifiedAt: Date.now(), verifiedServerAt: Date.now(), from: range.from, to: range.to, total: 0 } as any;
        await importZtoListRows();
        await settle(300);
        expect(numberAfter('✅ បញ្ចូល')).toBe(1);
        const imported = listOf(getPath(HISTORY)).concat(listOf(getPath(TRASH))).flatMap((row: any) => row.barcodes).filter((barcode: any) => barcode.code === other);
        expect(imported).toHaveLength(1);
        expect(imported[0]).toMatchObject({ isClosed: true, closedAt: ztoScanStampMillis('2026-09-05 13:00:00') });
        expect(imported[0].scanIntent).toMatch(/^scan_[a-f0-9]{32}$/);
    });
});

beforeEach(() => { firebaseState.serverClockTrusted = true; firebaseState.sessionExpiryCheck = 'live'; });
