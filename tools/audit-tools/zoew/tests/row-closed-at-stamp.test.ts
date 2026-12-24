import { acceptFixtureSession } from './helpers/accepted-session';
// ច្បាប់ «Row money totals» ៖ `isClosed` ដេរីវេពី barcode ទាំងអស់ ហើយ `closedAt` របស់ជួរ = ត្រាបិទចុងក្រោយរបស់ barcode។
// ផ្លូវដែលដក barcode បើកចេញពីជួរលាយ (Remove · ការសម្អាត ៨ ថ្ងៃមួយផ្នែក) ឬបញ្ចូល barcode បិទត្រឡប់ (reclaim) ធ្វើឲ្យជួរបិទទាំងស្រុង ៖
// មុនកែ ត្រាជួរ = ពេលដំណើរការ (`getServerNow()`) ជាពេលដែលគ្មាន barcode ណាបិទសោះ ➜ ការកត់ត្រាអាជីវកម្ម (`zoe_business_audit`)
// និងច្បាប់ធុងសំរាមរបស់ Remove ទទួលពេលបិទក្លែង។ Remove barcode បិទចេញពីជួរលាយ ៖ ច្បាប់ធុងសំរាមយកត្រាជួរមេ ឬ `deletedAt` ជំនួសត្រារបស់ barcode ខ្លួនឯង។
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanupServerRead } from './helpers/cleanup-server-read';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, restoreClaimedItemToScanHistory, runAutomaticCleanupRules } from '../../../../ZoeW/src/domain/cleanup';
import { removeSingleBarcode } from '../../../../ZoeW/src/features/barcode-ops';
import { stagedScanRow } from '../../../../ZoeW/src/services/scan-operation';
import { noteZtoTrashMode, resetZtoTrashMode } from '../../../../ZoeW/src/services/zto-trash-mode';

const H = 'zoew_scan_history_cod_dod', T = 'zoew_recently_deleted_cod_dod', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const HOST = 'https://audit-row-closed.firebaseio.com';
const NOW = Date.UTC(2026, 9, 24, 2);
const BORN = NOW - 9 * 86400000;
const CLOSED_EARLY = BORN + 3600000;
const CLOSED_LATE = BORN + 7200000;
const OPEN = '77130500000081', SHUT = '77130500000082', SHUT2 = '77130500000083';
const lab = { store: {} as any, tx: [] as string[] };
const clone = <V,>(v: V): V => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const parts = (p: string) => p.split('/').filter(Boolean);
const getAt = (p: string) => clone(parts(p).reduce((n: any, k) => n?.[k], lab.store) ?? null);
function setAt(p: string, v: any) {
    const segs = parts(p); const leaf = segs.pop()!; let node = lab.store;
    for (const s of segs) node = node[s] ||= {};
    if (v === null || v === undefined) delete node[leaf]; else node[leaf] = clone(v);
}
const ref = (p = '') => ({ path: p, key: parts(p).at(-1) || null, toString: () => HOST + '/' + p });
const snap = (r: any, v: any) => ({ ref: r, key: r.key, val: () => clone(v), exists: () => v !== null && v !== undefined });
function sdk() {
    return {
        ref: (_db: any, p = '') => ref(p), increment: (n: number) => ({ __inc: n }),
        get: async (r: any) => snap(r, getAt(r.path)),
        set: async (r: any, v: any) => setAt(r.path, v),
        update: async (r: any, ups: any) => {
            for (const [k, v] of Object.entries(ups)) {
                const p = [r.path, k].filter(Boolean).join('/');
                setAt(p, (v as any)?.__inc !== undefined ? (Number(getAt(p)) || 0) + (v as any).__inc : v);
            }
        },
        runTransaction: async (r: any, change: (v: any) => any) => {
            lab.tx.push(r.path);
            const prior = getAt(r.path);
            const next = change(clone(prior));
            if (next === undefined) return { committed: false, snapshot: snap(r, prior) };
            setAt(r.path, next); return { committed: true, snapshot: snap(r, getAt(r.path)) };
        },
        onValue: () => () => {}, off: () => {}
    };
}
const DAY = () => getFormattedDate(new Date(BORN));
const bc = (code: string, closedAt = 0) => ({ code, time: '08:00:00 (' + DAY() + ')', cod: 10, dod: 2, locker: 'N/A', isDeducted: false,
    isFromDeletion: false, createdAt: BORN, isClosed: closedAt > 0, ...(closedAt > 0 ? { closedAt } : {}) });
function seed(barcodes: any[]) {
    const id = 'id_' + BORN + '_rowclosed';
    const closed = barcodes.every((b) => b.isClosed);
    lab.store = {
        [H]: { [id]: { id, phone: '012345678', scanDate: DAY(), time: barcodes[0].time, createdAt: BORN, count: barcodes.length,
            cod: 10 * barcodes.length, dod: 2 * barcodes.length, price: 12 * barcodes.length, isClosed: closed, isCalled: false,
            barcode: barcodes[0].code, locker: 'N/A', barcodes, ...(closed ? { closedAt: Math.max(...barcodes.map((b) => b.closedAt)) } : {}) } },
        [D]: { [DAY()]: { codDollar: 110, dodDollar: 22, totalCount: 11 } },
        [M]: { [DAY().slice(0, 7)]: { codDollar: 110, dodDollar: 22, totalCount: 11 } }
    };
    sync();
    return id;
}
function sync() {
    dataState.scanHistory = Object.values(getAt(H) || {});
    dataState.deletedItems = Object.values(getAt(T) || {});
    dataState.dailyRevenueData = getAt(D) || {}; dataState.monthlyRevenueData = getAt(M) || {};
    dataState.dailyPickupData = {}; dataState.dailyCollectedData = {};
}

beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', webcrypto); vi.stubGlobal('confirm', () => true); vi.stubGlobal('alert', vi.fn());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    lab.store = {}; lab.tx = [];
    appLocalStore.clear(); cleanupInFlight.clear(); cleanupJournalLive.clear();
    dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
    firebaseState.authGeneration++; firebaseState.db = { name: 'audit-row-closed-db' } as any; firebaseState.fb = sdk() as any;
    firebaseState.auth = { currentUser: { uid: 'audit-user', getIdToken: async () => 'synthetic-id' } } as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.isDatabaseInitialized = true; firebaseState.isDatabaseConnected = true; firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.sessionExpiryCheck = 'live'; firebaseState.serverClockTrusted = true; firebaseState.serverTimeOffsetMs = 0;
    firebaseState.dbRefHistory = ref(H) as any; firebaseState.dbRefDeleted = ref(T) as any; firebaseState.dbRefDailyRevenue = ref(D) as any; firebaseState.dbRefMonthlyRevenue = ref(M) as any;
    firebaseState.dbRefDailyPickup = ref('zoew_daily_pickup_cod_dod') as any; firebaseState.dbRefDailyCollected = ref('zoew_daily_collected_cod_dod') as any;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
    acceptFixtureSession();
    resetZtoTrashMode(); noteZtoTrashMode(null); uiState.toasts = [];
    vi.stubGlobal('fetch', vi.fn(cleanupServerRead(getAt)));
    (window as any).ZoeErrors = { capture: vi.fn() };
});
afterEach(() => { firebaseState.authGeneration++; vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); delete (window as any).ZoeErrors; });

async function settle<V>(operation: Promise<V>) {
    let done = false;
    const completion = operation.then(() => { done = true; }, () => { done = true; });
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; !done && i < 200; i++) await vi.advanceTimersByTimeAsync(50);
    await completion;
    return operation;
}
const row = (id: string) => getAt(H + '/' + id);

it('ការសម្អាត ៨ ថ្ងៃមួយផ្នែក ៖ ជួរដែលនៅសល់តែ barcode បិទ យកត្រាបិទចុងក្រោយរបស់វា មិនមែនពេលសម្អាត', async () => {
    const id = seed([bc(OPEN), bc(SHUT, CLOSED_EARLY), bc(SHUT2, CLOSED_LATE)]);
    await settle(claimAndCleanupItem(id, 'abandon'));
    const left = row(id);
    expect(left.barcodes.map((b: any) => b.code), 'barcode បើកចាស់ចេញទៅធុងសំរាម').toEqual([SHUT, SHUT2]);
    expect(left.isClosed).toBe(true);
    expect(left.closedAt, 'ត្រាជួរ = ត្រាបិទចុងក្រោយរបស់ barcode ដែលនៅ').toBe(CLOSED_LATE);
});

it('Remove barcode បើកចេញពីជួរលាយ ៖ ជួរដែលនៅសល់បិទ យកត្រាបិទចុងក្រោយរបស់ barcode', async () => {
    const id = seed([bc(OPEN), bc(SHUT, CLOSED_EARLY), bc(SHUT2, CLOSED_LATE)]);
    expect(await settle(removeSingleBarcode(id, OPEN))).toBe('done');
    const left = row(id);
    expect(left.barcodes.map((b: any) => b.code)).toEqual([SHUT, SHUT2]);
    expect(left.isClosed).toBe(true);
    expect(left.closedAt, 'ត្រាជួរ = ត្រាបិទចុងក្រោយរបស់ barcode ដែលនៅ').toBe(CLOSED_LATE);
});

it('Remove barcode បិទចេញពីជួរលាយ ៖ ច្បាប់ធុងសំរាមយកត្រាបិទរបស់ barcode ខ្លួនឯង', async () => {
    const id = seed([bc(OPEN), bc(SHUT, CLOSED_EARLY)]);
    expect(await settle(removeSingleBarcode(id, SHUT))).toBe('done');
    sync();
    const copy = dataState.deletedItems.find((it: any) => it.trashReason === 'remove');
    expect(copy, 'ច្បាប់ Remove នៅក្នុងធុងសំរាម').toBeTruthy();
    expect(copy.barcodes.map((b: any) => b.code)).toEqual([SHUT]);
    expect(copy.isClosed).toBe(true);
    expect(copy.closedAt, 'ត្រាច្បាប់ = ត្រាបិទរបស់ barcode ដែលដក').toBe(CLOSED_EARLY);
    expect(row(id).isClosed, 'ជួរដែលនៅ (barcode បើក) នៅបើក').toBe(false);
    expect(row(id).closedAt).toBeUndefined();
});

it('reclaim ៖ barcode បិទដែលបញ្ចូលត្រឡប់ទៅជួរដែលបាត់ យកត្រាបិទចុងក្រោយរបស់វា', async () => {
    const id = 'id_' + BORN + '_reclaim';
    lab.store = { [H]: {} };
    const partial = { id, phone: '012345678', scanDate: DAY(), createdAt: BORN, isClosed: false, barcodes: [bc(SHUT, CLOSED_EARLY), bc(SHUT2, CLOSED_LATE)] };
    await settle(restoreClaimedItemToScanHistory(id, null, partial));
    const back = row(id);
    expect(back.barcodes.map((b: any) => b.code)).toEqual([SHUT, SHUT2]);
    expect(back.isClosed).toBe(true);
    expect(back.closedAt, 'ត្រាជួរ = ត្រាបិទចុងក្រោយ មិនមែនពេលបញ្ចូលវិញ').toBe(CLOSED_LATE);
});

it('reclaim ៖ barcode បិទថ្មីជាងបញ្ចូលទៅជួរបិទ ➜ ត្រាជួរឡើងទៅត្រាចុងក្រោយ', async () => {
    const id = seed([bc(SHUT, CLOSED_EARLY)]);
    const partial = { ...row(id), barcodes: [bc(SHUT2, CLOSED_LATE)] };
    await settle(restoreClaimedItemToScanHistory(id, null, partial));
    const back = row(id);
    expect(back.barcodes.map((b: any) => b.code)).toEqual([SHUT, SHUT2]);
    expect(back.closedAt).toBe(CLOSED_LATE);
});

it('បញ្ជាផ្ទុយ ៖ ជួរដែលនៅតែមាន barcode បើក មិនមានត្រាបិទ', async () => {
    const id = seed([bc(OPEN), bc(SHUT, CLOSED_EARLY), bc(SHUT2, CLOSED_LATE)]);
    expect(await settle(removeSingleBarcode(id, SHUT))).toBe('done');
    expect(row(id).isClosed).toBe(false);
    expect(row(id).closedAt).toBeUndefined();
});

// ការរើស ៖ barcode បិទដែលគ្មាន `closedAt` មិនដែលទុំ (`barcodeCloseIsRipe()`) ➜ មុនកែ ការសម្អាតជុំនីមួយៗចាប់ផ្តើម `claimAndCleanupItem('close')`
// ដែលបោះបង់ក្នុង updater ជានិច្ច (journal claim · transaction · កន្លែងមួយនៃ `CLEANUP_SWEEP_BATCH`) ដោយមិនសម្អាតអ្វីសោះ។
it('ជុំសម្អាត ៖ barcode បិទគ្មានត្រាបិទ មិនចាប់ផ្តើមការសម្អាតឥតប្រយោជន៍ · barcode ទុំ ២ ម៉ោង នៅតែសម្អាត', async () => {
    const stampless = bc(SHUT, 0); stampless.isClosed = true;
    const id = seed([stampless]);
    runAutomaticCleanupRules(); await settle(Promise.resolve());
    expect(lab.tx.filter((p) => p === H + '/' + id), 'គ្មាន transaction លើជួរដែលគ្មានអ្វីទុំ').toEqual([]);
    expect(row(id).barcodes.map((b: any) => b.code)).toEqual([SHUT]);
    const ripe = seed([bc(SHUT2, NOW - 3 * 3600000)]);
    runAutomaticCleanupRules(); await settle(Promise.resolve()); await vi.advanceTimersByTimeAsync(2000);
    expect(lab.tx.filter((p) => p === H + '/' + ripe).length, 'បញ្ជាផ្ទុយ ៖ barcode ទុំ ២ ម៉ោង ចាប់ផ្តើមការសម្អាត').toBeGreaterThan(0);
    expect(row(ripe), 'ជួរទុំចេញទៅធុងសំរាម «យករួច»').toBeNull();
});

// ការសម្អាត «យករួច» មួយផ្នែកពីជួរបិទទាំងស្រុង ៖ barcode ដែលបិទក្រោយគេទុំ ហើយចេញ ខណៈ barcode ចាស់ជាងនៅក្នុងជួរ (ប្រតិបត្តិការផ្សេងកាន់វា ·
// Palm ទុំតាម `ztoSignedAt`) ➜ មុនកែ ជួររក្សាត្រាចាស់ (`if (!updated.closedAt)`) ដែលជាត្រារបស់ barcode ដែលលែងនៅក្នុងជួរ។
it('ការសម្អាត «យករួច» មួយផ្នែក ៖ ជួរដែលនៅបិទ យកត្រាបិទចុងក្រោយរបស់ barcode ដែលនៅ មិនមែនត្រារបស់ barcode ដែលចេញ', async () => {
    const held = { ...bc(SHUT, NOW - 5 * 3600000), trashClaim: 'tc_other_device_live', trashClaimAt: NOW - 60000 };
    const id = seed([held, bc(SHUT2, NOW - 3 * 3600000)]);
    expect(row(id).closedAt, 'លក្ខខណ្ឌមុន ៖ ត្រាជួរ = barcode ដែលនឹងចេញ').toBe(NOW - 3 * 3600000);
    await settle(claimAndCleanupItem(id, 'close'));
    const left = row(id);
    expect(left.barcodes.map((b: any) => b.code), 'barcode ដែលប្រតិបត្តិការផ្សេងកាន់ នៅក្នុងជួរ').toEqual([SHUT]);
    expect(left.isClosed).toBe(true);
    expect(left.closedAt, 'ត្រាជួរ = ត្រាបិទរបស់ barcode ដែលនៅ').toBe(NOW - 5 * 3600000);
    sync();
    const copy = dataState.deletedItems.find((it: any) => it.trashReason === 'pickup');
    expect(copy?.barcodes.map((b: any) => b.code), 'barcode ទុំចេញទៅធុងសំរាម «យករួច»').toEqual([SHUT2]);
    expect(copy.closedAt).toBe(NOW - 3 * 3600000);
});

it('ស្កេនបញ្ចូលជួរ ៖ ត្រាជួរបិទ = ត្រាបិទចុងក្រោយ (ទាំង barcode ថ្មីបិទមុន និងបិទក្រោយ) · ជួរបើកគ្មានត្រា ទោះច្បាប់ចាស់មានត្រាសល់', () => {
    const born = NOW - 3600000, scanDate = getFormattedDate(new Date(born));
    const scan = (current: any, closedAt: number) => stagedScanRow(current, { id: 'op_scan', actorUid: 'audit-user', code: 'NEW', cod: 7, dod: 1, birth: born, scanDate,
        month: scanDate.slice(0, 7), targetId: 'id_scan', payloadHash: 'hash' } as any, '012345678', 'N/A', closedAt) as any;
    const existing = (barcode: any, extra = {}) => ({ id: 'id_scan', phone: '012345678', scanDate, createdAt: born, isClosed: barcode.isClosed, barcodes: [barcode], ...extra });
    const view = (row: any) => [row.isClosed, row.closedAt, row.count, row.cod, row.dod, row.barcodes.map((b: any) => [b.code, b.isClosed, b.closedAt, b.isDeducted, b.isFromDeletion])];
    const early = NOW - 1800000, late = NOW - 600000;
    expect(view(scan(null, 0))).toEqual([false, undefined, 1, 7, 1, [['NEW', false, undefined, false, false]]]);
    expect(view(scan(null, early))).toEqual([true, early, 1, 7, 1, [['NEW', true, early, false, false]]]);
    for (const [old, fresh] of [[early, late], [late, early]]) {
        expect(view(scan(existing(bc(SHUT, old), { closedAt: old }), fresh)), 'ត្រាជួរ = ត្រាចុងក្រោយ')
            .toEqual([true, late, 2, 17, 3, [[SHUT, true, old, false, false], ['NEW', true, fresh, false, false]]]);
    }
    expect(view(scan(existing(bc(OPEN), { closedAt: early }), 0)), 'ជួរបើកមិនរក្សាត្រាចាស់')
        .toEqual([false, undefined, 2, 17, 3, [[OPEN, false, undefined, false, false], ['NEW', false, undefined, false, false]]]);
    expect(scan(existing(bc(OPEN)), 0)?.count, 'លក្ខខណ្ឌមុន ៖ ជួរទំនេរទទួលការស្កេន').toBe(2);
    for (const held of [{ trashClaim: 'other-device' }, { trashClaimAt: NOW }]) {
        expect(scan(existing({ ...bc(OPEN), ...held }), 0), 'ជួរដែលកំពុងដក ឬសម្អាត ' + Object.keys(held)[0]).toBeNull();
    }
    expect(scan(existing(bc(OPEN), { clearClaim: { token: 'clear', at: NOW } }), 0), 'ជួរដែលកំពុងលុបជាក្រុម').toBeNull();
    expect(scan(existing(bc(OPEN)), late), 'barcode បិទមិនចូលជួរបើក').toBeNull();
    expect(scan(existing(bc(SHUT, early), { closedAt: early }), 0), 'barcode បើកមិនចូលជួរបិទ').toBeNull();
});
