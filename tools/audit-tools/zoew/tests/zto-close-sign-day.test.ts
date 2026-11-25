import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { cleanupServerRead } from './helpers/cleanup-server-read';
import { prunedPut } from './helpers/purge-slot-model';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { pickupBarcodeKey } from '../../../../ZoeW/src/domain/pickup';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { cleanupInFlight } from '../../../../ZoeW/src/domain/cleanup';
import { clearCustomerDataTableCache } from '../../../../ZoeW/src/features/customer-table';
import { importZtoListRows, markZtoListRowPickedUp } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore, runZtoStatusSweep } from '../../../../ZoeW/src/features/zto-status';
import { resetZtoFinalMarks } from '../../../../ZoeW/src/features/zto-final-marks';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const REGISTRY = 'zoew_barcode_registry';
const COLLECTED = 'zoew_daily_collected_cod_dod';
const CODE = '77130500001740';
const PHONE = '0961234567';
const ARRIVED_TEXT = '2026-11-23 12:47:47';
const ARRIVED = Date.UTC(2026, 10, 23, 5, 47, 47);
const SIGNED_TEXT = '2026-11-24 13:07:51';
const SIGNED = Date.UTC(2026, 10, 24, 6, 7, 51);
const NOW = Date.UTC(2026, 10, 25, 1, 4, 48);
const COOKIE_URL = window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}';
const PALM_URL = window.location.origin + '/.netlify/functions/zto-order-detail?palm=1&barcode={barcode}';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lab = { latMs: 3, store: {} as Record<string, any> };
const calls: URL[] = [];

function getPath(path: string) {
    let cur: any = lab.store;
    for (const p of path.split('/').filter(Boolean)) {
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
        get: async (ref: any) => { await sleep(lab.latMs); const v = getPath(ref.path); return { val: () => v, exists: () => v !== null }; },
        update: async (ref: any, payload: any) => { await sleep(lab.latMs); for (const k of Object.keys(payload)) setPath(ref.path + '/' + k, payload[k]); return true; },
        set: async (ref: any, value: any) => { await sleep(lab.latMs); setPath(ref.path, value); return true; },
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
    dataState.scanHistory = listOf(getPath(HISTORY));
    dataState.deletedItems = listOf(getPath(TRASH));
    dataState.dailyPickupData = getPath('zoew_daily_pickup_cod_dod') || {};
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const signedPage = (codes: string[], withTimes: boolean) => ({ success: true, list: true, enabled: true, kind: 'signed', page: 1, pages: 1, total: codes.length,
    rows: [], otherScans: 0, signedScans: codes.length, signed: codes, signedOk: true,
    signedRows: withTimes ? codes.map((barcode) => ({ barcode, phone: PHONE, cod: 3.92, dod: 0, at: SIGNED_TEXT, from: '' })) : [] });
type Ztoroute = { signed: string[]; signedTimes: boolean; status: (code: string) => Response | Promise<Response> };
function installZto(route: Ztoroute) {
    const rest = cleanupServerRead(getPath);
    vi.stubGlobal('fetch', vi.fn(async (input: any, init?: any) => {
        const url = new URL(String(input));
        if (url.origin !== window.location.origin) return rest(input, init);
        calls.push(url);
        if (url.searchParams.get('status') === '1') return route.status(String(url.searchParams.get('barcode') || ''));
        if (url.searchParams.get('list') === '1' && url.searchParams.get('signed') === '1') return json(signedPage(route.signed, route.signedTimes));
        if (url.searchParams.get('list') === '1') return json({ success: true, list: true, enabled: true, page: 1, pages: 1, total: 0, rows: [], otherScans: 0, signedScans: 0, signed: [], signedOk: true });
        return json({ success: true, found: false });
    }));
}
const statusSigned = (code: string) => json({ success: true, found: true, barcode: code, ztoClosed: true, ztoSignedAt: SIGNED_TEXT, provider: 'zto' });
function seedOpen(extra: Record<string, unknown> = {}) {
    const scanDate = getZoneDateKey(ARRIVED, 0);
    const item = { id: 'item1', phone: PHONE, scanDate, isClosed: false, createdAt: ARRIVED, cod: 3.92, dod: 0, price: 3.92, count: 1,
        barcode: CODE, time: '12:47:47 (' + scanDate + ')',
        barcodes: [{ code: CODE, isClosed: false, cod: 3.92, dod: 0, isDeducted: false, isFromDeletion: false, createdAt: ARRIVED, ...extra }] };
    setPath(HISTORY + '/item1', item);
    setPath(REGISTRY + '/' + barcodeRegistryKey(CODE), true);
    syncViewFromStore();
}
const barcodeOf = (code = CODE) => listOf(getPath(HISTORY)).flatMap((row: any) => row.barcodes || []).find((b: any) => b.code === code);
const collectedDays = (code = CODE) => Object.keys(getPath(COLLECTED) || {}).filter((day) => (getPath(COLLECTED + '/' + day) || {})[pickupBarcodeKey(code)]);
const TODAY = (stamp: number) => typeof stamp === 'number' && stamp >= NOW && stamp < NOW + 60000;
function lookup(url: string) {
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, url,
        ...(url === PALM_URL ? { palmShared: true, palmAccount: { siteCode: 'KH001' } } : {}), shop: 'https://sign-day-zto.firebaseio.com' }));
}

beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    lab.store = {};
    calls.length = 0;
    appLocalStore.clear();
    lookup(COOKIE_URL);
    appLocalStore.setItem('zoew_zto_listsync_v1', '1');
    clearCustomerDataTableCache();
    clearZtoPickupStatusStore();
    resetZtoFinalMarks();
    cleanupInFlight.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    Object.assign(ztoState, { ztoListSyncInFlight: false, ztoListSyncResult: null, ztoStatusInFlight: false, ztoSignedSweepAt: 0, ztoStatusLastSweepAt: 0,
        ztoStatusSweepCursor: 0, ztoSignedOff: false, ztoSignedSweepWaitMs: 0 });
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
    const options = { databaseURL: 'https://sign-day-zto.firebaseio.com' };
    firebaseState.auth = { currentUser: { uid: 'sign-day-user', getIdToken: async () => 't' }, app: { options } } as any;
    firebaseState.db = { signDay: true, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.firebaseConfig = options;
    acceptFixtureSession();
    firebaseState.isDatabaseConnected = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.sessionExpiryCheck = 'live';
    firebaseState.fb = makeFb() as any;
    for (const [name, path] of [['dbRefHistory', HISTORY], ['dbRefDeleted', TRASH],
        ['dbRefDailyRevenue', 'zoew_daily_revenue_cod_dod'], ['dbRefMonthlyRevenue', 'zoew_monthly_revenue_cod_dod'],
        ['dbRefDailyCollected', COLLECTED], ['dbRefDailyPickup', 'zoew_daily_pickup_cod_dod'],
        ['dbRefRegistry', REGISTRY]] as const) {
        (firebaseState as any)[name] = { path };
    }
    firebaseState.dbLivenessProbe = Promise.resolve(null) as any;
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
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

async function sweep() {
    await runZtoStatusSweep(true);
    await vi.waitFor(() => expect(barcodeOf()?.isClosed).toBe(true));
    await vi.waitFor(() => expect(collectedDays()).toHaveLength(1));
    await sleep(100);
}

describe('auto-close ពី ZTO ចុះ «ចំណូលប្រចាំថ្ងៃ (តាមថ្ងៃយក)» តាមថ្ងៃ Sign ពិត', () => {
    it('Cookie sign list ៖ ជួរ Sign មានម៉ោង ➜ closedAt = ម៉ោង Sign · ថ្ងៃយក = ម្សិលមិញ', async () => {
        seedOpen();
        installZto({ signed: [CODE], signedTimes: true, status: () => json({ success: true, found: false }) });
        await sweep();
        expect(barcodeOf()).toMatchObject({ isClosed: true, closedAt: SIGNED });
        expect(collectedDays()).toEqual([getZoneDateKey(SIGNED, 0)]);
    });

    it('Palm sign list (គ្មានម៉ោង) ➜ អានស្ថានភាពកញ្ចប់ម្តង ➜ closedAt = ម៉ោង Sign ពិត', async () => {
        lookup(PALM_URL);
        seedOpen();
        installZto({ signed: [CODE], signedTimes: false, status: statusSigned });
        await sweep();
        expect(barcodeOf()).toMatchObject({ isClosed: true, closedAt: SIGNED });
        expect(collectedDays()).toEqual([getZoneDateKey(SIGNED, 0)]);
        expect(calls.filter((url) => url.searchParams.get('status') === '1').map((url) => url.searchParams.get('barcode'))).toEqual([CODE]);
    });

    it('reverse ៖ Palm អានស្ថានភាពមិនបាន ➜ នៅបិទ (ម៉ោងបច្ចុប្បន្ន) មិនទុកកញ្ចប់ Sign ឲ្យបើក', async () => {
        lookup(PALM_URL);
        seedOpen();
        installZto({ signed: [CODE], signedTimes: false, status: () => json({ code: 'ZTO_UPSTREAM_REJECTED' }, 502) });
        await sweep();
        expect(barcodeOf().isClosed).toBe(true);
        expect(TODAY(barcodeOf().closedAt)).toBe(true);
    });

    it('/detail ៖ មិននៅក្នុងបញ្ជី Sign តែ status ឆ្លើយ Sign រួចមានម៉ោង ➜ closedAt = ម៉ោង Sign', async () => {
        seedOpen();
        installZto({ signed: [], signedTimes: true, status: statusSigned });
        await sweep();
        expect(barcodeOf()).toMatchObject({ isClosed: true, closedAt: SIGNED });
        expect(collectedDays()).toEqual([getZoneDateKey(SIGNED, 0)]);
    });

    it('reverse ៖ ម៉ោង Sign មុនការស្តារ ➜ មិនមែនភស្តុតាងនៃជីវិតនេះ ➜ ម៉ោងបច្ចុប្បន្ន', async () => {
        seedOpen({ restoredAt: SIGNED + 60 * 60 * 1000 });
        installZto({ signed: [], signedTimes: true, status: statusSigned });
        await sweep();
        expect(TODAY(barcodeOf().closedAt)).toBe(true);
    });
});

describe('ទាញបញ្ជី ZTO ៖ ការបញ្ចូល និងការបិទចុះថ្ងៃ Sign ពិត', () => {
    const range = { from: '2026-11-23', to: '2026-11-25' };
    const pull = (rows: any[], signedRows: any[]) => {
        ztoState.ztoListSyncResult = { rows, signedRows, verifiedAt: Date.now(), verifiedServerAt: Date.now(), from: range.from, to: range.to, total: rows.length } as any;
    };
    const arrival = (code: string) => ({ barcode: code, phone: PHONE, cod: 3.92, dod: 0, at: ARRIVED_TEXT, from: '', ztoClosed: true });
    const signedRow = (code: string) => ({ barcode: code, phone: PHONE, cod: 3.92, dod: 0, at: SIGNED_TEXT, from: '' });

    it('កញ្ចប់ថ្មី មកដល់ថ្ងៃ 23 Sign ថ្ងៃ 24 ➜ បញ្ចូលជា «យករួច» closedAt = ម៉ោង Sign · createdAt = ម៉ោងមកដល់', async () => {
        installZto({ signed: [], signedTimes: true, status: () => json({ success: true, found: false }) });
        const code = '77130500002741';
        pull([arrival(code)], [signedRow(code)]);
        await importZtoListRows();
        await vi.waitFor(() => expect(collectedDays(code)).toHaveLength(1));
        expect(barcodeOf(code)).toMatchObject({ isClosed: true, createdAt: ARRIVED, closedAt: SIGNED });
        expect(collectedDays(code)).toEqual([getZoneDateKey(SIGNED, 0)]);
    });

    it('កញ្ចប់មានស្រាប់ក្នុង ZoeW (បើក) ➜ ការទាញបិទវាដោយម៉ោង Sign នៃជួរ', async () => {
        seedOpen();
        installZto({ signed: [], signedTimes: true, status: () => json({ success: true, found: false }) });
        pull([arrival(CODE)], [signedRow(CODE)]);
        await importZtoListRows();
        await vi.waitFor(() => expect(collectedDays()).toHaveLength(1));
        expect(barcodeOf()).toMatchObject({ isClosed: true, closedAt: SIGNED });
        expect(collectedDays()).toEqual([getZoneDateKey(SIGNED, 0)]);
    });

    it('ជួរដែលការរក្សាទុកមកយឺត ➜ markZtoListRowPickedUp បិទដោយម៉ោង Sign', async () => {
        seedOpen();
        installZto({ signed: [], signedTimes: true, status: () => json({ success: true, found: false }) });
        expect(await markZtoListRowPickedUp(CODE, SIGNED_TEXT)).toBe(true);
        await vi.waitFor(() => expect(collectedDays()).toHaveLength(1));
        expect(barcodeOf()).toMatchObject({ isClosed: true, closedAt: SIGNED });
    });

    it('reverse ៖ ជួរគ្មានម៉ោង Sign ➜ ម៉ោងបច្ចុប្បន្នដូចមុន', async () => {
        seedOpen();
        installZto({ signed: [], signedTimes: true, status: () => json({ success: true, found: false }) });
        expect(await markZtoListRowPickedUp(CODE)).toBe(true);
        await vi.waitFor(() => expect(collectedDays()).toHaveLength(1));
        expect(TODAY(barcodeOf().closedAt)).toBe(true);
    });
});
