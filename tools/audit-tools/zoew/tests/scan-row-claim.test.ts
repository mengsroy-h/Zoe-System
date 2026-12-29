import { acceptFixtureSession } from './helpers/accepted-session';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState, scanState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { pendingRegistryReleases } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { ledgerOpRing } from '../../../../ZoeW/src/domain/ledger';
import { runScheduledCleanup } from '../../../../ZoeW/src/domain/cleanup';
import { addOrUpdateEntry } from '../../../../ZoeW/src/features/scan-action';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';
import { txResolvingPaths, withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { scanRowClaimKey, scanRowClaimsUsable, sweepScanRowClaims } from '../../../../ZoeW/src/services/scan-row-claim';
import * as toast from '../../../../ZoeW/src/ui/toast';

// Firebase ៖ ឧបករណ៍ពីរស្កេនលេខថ្មីដដែលក្នុងពេលតែមួយ ➜ ជួរតែមួយ តាម claim ក្នុង zoew_scan_row_claims (A756)។

const H = 'zoew_scan_history_cod_dod';
const D = 'zoew_daily_revenue_cod_dod';
const M = 'zoew_monthly_revenue_cod_dod';
const R = 'zoew_barcode_registry';
const OPS = 'zoew_scan_operations';
const HOST = 'https://scan-row-claim.firebaseio.com';
const CODE = 'CLAIMSCAN0001';
const C = 'zoew_scan_row_claims';
const NOW = Date.UTC(2026, 9, 24, 2);
const copy = <T,>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
const parts = (path: string) => path.split('/').filter(Boolean);
let server: any;
let holdFinalize = false;
let heldFinalize: ((error: Error) => void)[] = [];
let churnAfterStage = 0;
let churnSeq = 0;
let applications: { sdk: any; db: any; app: any }[] = [];
let trace: { kind: string; path: string; depth: number }[] = [];
let doneDepth = 0;
let failRead: (path: string) => boolean = () => false;
let denyClaims = false;
let hangClaims = false;
async function traced<T>(kind: string, path: string, run: () => Promise<T>): Promise<T> {
    const depth = doneDepth + 1;
    trace.push({ kind, path, depth });
    try { const value = await run(); await new Promise(resolve => setTimeout(resolve, 0)); return value; } finally { doneDepth = Math.max(doneDepth, depth); }
}
const resetTrace = () => { trace = []; doneDepth = 0; };
const serialDepth = () => Math.max(0, ...trace.map(step => step.depth));
const day = () => getFormattedDate(new Date(NOW));
const month = () => day().slice(0, 7);
const get = (path: string) => copy(parts(path).reduce((node, key) => node?.[key], server) ?? null);

function put(path: string, value: any) {
    const keys = parts(path);
    const last = keys.pop()!;
    let target = server;
    for (const key of keys) target = target[key] ||= {};
    if (value === null || value === undefined) delete target[last];
    else if (value?.['.sv'] === 'timestamp') target[last] = NOW;
    else if (typeof value?.['.sv']?.increment === 'number') target[last] = (Number(target[last]) || 0) + value['.sv'].increment;
    else target[last] = copy(value);
}

function churnMonthRing(count: number, key = month()) {
    for (let i = 0; i < count; i++) {
        const bucket = get(M + '/' + key);
        const token = 'op_churn' + String(++churnSeq).padStart(6, '0');
        put(M + '/' + key, { ...bucket, op: token, ops: ledgerOpRing(bucket, token) });
    }
}

function reference(path = '') {
    return { path, key: parts(path).at(-1) || null, toString: () => HOST + '/' + path };
}

function snapshot(ref: any, value: any) {
    return { ref, key: ref.key, val: () => copy(value), exists: () => value !== null && value !== undefined };
}

function makeNative() {
    const app = { options: { databaseURL: HOST } };
    const auth = { app, currentUser: { uid: 'scan-owner', getIdToken: async () => 'test-token' } };
    const db = { app };
    const raw = {
        getAuth: () => auth,
        getDatabase: () => db,
        deleteApp: async () => {},
        ref: (_db: any, path = '') => reference(path),
        increment: (amount: number) => ({ '.sv': { increment: amount } }),
        get: async (ref: any) => snapshot(ref, get(ref.path)),
        update: async (ref: any, updates: any) => {
            const writes = Object.entries(updates).map(([key, value]) => ({ path: [ref.path, key].filter(Boolean).join('/'), value: value as any }));
            const commit = writes.find(write => new RegExp('^' + OPS + '/[^/]+$').test(write.path) && write.value?.phase === 'committed');
            if (commit) {
                if (holdFinalize) return new Promise<void>((_resolve, reject) => { heldFinalize.push(reject); });
                const seq = get(M + '/' + commit.value.month + '/ops/' + commit.value.monthToken);
                if (!(typeof seq === 'number' && seq >= 1)) {
                    throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
                }
            }
            for (const write of writes) put(write.path, write.value);
        },
        set: async (ref: any, value: any) => put(ref.path, value),
        runTransaction: async (ref: any, update: any) => {
            if (denyClaims && ref.path.startsWith(C + '/')) throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
            if (hangClaims && ref.path.startsWith(C + '/')) return new Promise(() => {});
            const previous = get(ref.path);
            const next = update(copy(previous));
            if (next === undefined) return { committed: false, snapshot: snapshot(ref, previous) };
            put(ref.path, next);
            if (churnAfterStage && ref.path.startsWith(H + '/') && next?.scanPending) {
                const count = churnAfterStage; churnAfterStage = 0;
                churnMonthRing(count);
            }
            return { committed: true, snapshot: snapshot(ref, get(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
    for (const name of ['get', 'update', 'runTransaction'] as const) {
        const run: any = raw[name];
        (raw as any)[name] = (ref: any, ...rest: any[]) => traced(name, ref.path, () => run(ref, ...rest));
    }
    const sdk = withTransactionOutcomeResolution(raw as any);
    sdk.getAuth(app as any); sdk.getDatabase(app as any);
    Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
        isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true,
        serverClockTrusted: true, sessionExpiryCheck: 'live', authLoginOperation: null, dbLivenessProbe: Promise.resolve(null) });
    acceptFixtureSession();
    firebaseState.dbRefHistory = sdk.ref(db as any, H);
    firebaseState.dbRefDailyRevenue = sdk.ref(db as any, D);
    firebaseState.dbRefMonthlyRevenue = sdk.ref(db as any, M);
    firebaseState.dbRefDailyCollected = sdk.ref(db as any, 'zoew_daily_collected_cod_dod');
    firebaseState.dbRefDailyPickup = sdk.ref(db as any, 'zoew_daily_pickup_cod_dod');
    const result = { sdk, db, app };
    applications.push(result);
    return result;
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', webcrypto);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    localStorage.clear(); pendingRegistryReleases.clear(); clearZtoPickupStatusStore();
    dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear(); txResolvingPaths.clear();
    localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
    holdFinalize = false; heldFinalize = []; churnAfterStage = 0; churnSeq = 0; applications = [];
    const old = { id: 'existing-row', phone: '012000111', scanDate: day(), time: '09:00:00 (' + day() + ')',
        createdAt: NOW - 60000, count: 1, cod: 10, dod: 0, price: 10, isClosed: false, isCalled: false,
        barcode: 'EXISTING0001', barcodes: [{ code: 'EXISTING0001', cod: 10, dod: 0, createdAt: NOW - 60000,
            isClosed: false, isDeducted: false, isFromDeletion: false }] };
    server = { [H]: { [old.id]: old }, [D]: { [day()]: { codDollar: 10, dodDollar: 0, totalCount: 1 } },
        [M]: { [month()]: { codDollar: 10, dodDollar: 0, totalCount: 1 } }, [R]: { EXISTING0001: true } };
    dataState.scanHistory = [copy(old)]; dataState.deletedItems = [];
    dataState.dailyRevenueData = get(D); dataState.monthlyRevenueData = get(M);
    dataState.dailyCollectedData = {}; dataState.dailyPickupData = {};
    scanState.pendingBarcode = ''; scanState.pendingScanSession = null;
    viewState.phoneModalBusy = false; uiState.modalDisplay = {}; uiState.isModalOpen = false; uiState.toasts = [];
    ztoState.ztoListSyncInFlight = false; ztoState.ztoListSyncResult = null;
    firebaseState.authGeneration++;
    resetTrace(); failRead = () => false; denyClaims = false; hangClaims = false;
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
        const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\//, '').replace(/\.json$/, '');
        const query = new URL(String(url)).searchParams;
        let body = get(path);
        if (query.has('orderBy') && body && typeof body === 'object') {
            const end = query.has('endAt') ? JSON.parse(query.get('endAt')!) : null;
            const limit = Number(query.get('limitToFirst') || 0);
            const keys = Object.keys(body).sort().filter(key => end === null || key <= end).slice(0, limit || undefined);
            body = Object.fromEntries(keys.map(key => [key, body[key]]));
        }
        return traced('rest', path, async () => failRead(path)
            ? new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } })
            : new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }));
    (window as any).ZoeErrors = { capture: vi.fn() };
});

afterEach(async () => {
    firebaseState.authGeneration++;
    for (const reject of heldFinalize) reject(new Error('test finished'));
    heldFinalize = [];
    for (const app of applications) await app.sdk.deleteApp(app.app);
    vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
    delete (window as any).ZoeErrors;
});


const PHONE = '012999888';
const claimKey = (closed = false) => day() + (closed ? '_c_' : '_o_') + PHONE;
const rowsOf = (phone = PHONE) => Object.values(get(H) || {}).filter((row: any) => row?.phone === phone) as any[];
const codesOf = (row: any) => Object.values(row?.barcodes || {}).map((barcode: any) => barcode?.code).sort();
const otherRow = (id: string, extra: any = {}) => ({ id, phone: PHONE, scanDate: day(), time: '09:30:00 (' + day() + ')', createdAt: NOW - 5000,
    count: 1, cod: 3, dod: 0, price: 3, isClosed: false, isCalled: false, barcode: 'OTHERDEV0001',
    barcodes: [{ code: 'OTHERDEV0001', cod: 3, dod: 0, createdAt: NOW - 5000, isClosed: false, isDeducted: false, isFromDeletion: false }], ...extra });
const seedOtherDevice = (id: string, extra: any = {}) => {
    put(H + '/' + id, otherRow(id, extra));
    put(C + '/' + claimKey(), id);
    put(R + '/OTHERDEV0001', true);
};
const scan = () => { makeNative(); return addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0); };

it('A756 ៖ ឧបករណ៍ផ្សេងបង្កើតជួរលេខនេះលើ Server រួច (ឧបករណ៍នេះមិនទាន់ឃើញ) ➜ ស្កេនចូលជួរដដែល មិនបង្កើតជួរទីពីរ', async () => {
    seedOtherDevice('id_other_device_row');
    await expect(scan()).resolves.toBe(true);
    const rows = rowsOf();
    expect(rows, 'លេខដដែល ថ្ងៃដដែល ➜ ជួរតែមួយ').toHaveLength(1);
    expect(rows[0].id).toBe('id_other_device_row');
    expect(codesOf(rows[0])).toEqual(['CLAIMSCAN0001', 'OTHERDEV0001']);
    expect(rows[0].cod).toBe(8);
    expect(get(D + '/' + day())).toMatchObject({ codDollar: 15, totalCount: 2 });
    expect(get(C + '/' + claimKey())).toBe('id_other_device_row');
});

it('A756 ៖ claim ពីឧបករណ៍ផ្សេងកំពុងបង្កើតជួរ (ជួរមិនទាន់មាន) ➜ រង់ចាំ ហើយចូលជួរនោះពេលវាលេចឡើង', async () => {
    const id = 'id_' + NOW + '_inflight';
    put(C + '/' + claimKey(), id);
    setTimeout(() => { put(H + '/' + id, otherRow(id)); put(R + '/OTHERDEV0001', true); }, 600);
    await expect(scan()).resolves.toBe(true);
    const rows = rowsOf();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(id);
    expect(codesOf(rows[0])).toEqual(['CLAIMSCAN0001', 'OTHERDEV0001']);
    expect(trace.filter(step => step.path.startsWith('zoew_recently_deleted_cod_dod/' + id)), 'រង់ចាំ ៖ អានធុងសំរាមតែម្តង').toHaveLength(1);
}, 10000);

it('A756 ៖ ជួរដែល claim ចង្អុល កំពុងមាន scan ពីឧបករណ៍ផ្សេង ➜ រង់ចាំ scanPending ចប់ ហើយចូលជួរដដែល', async () => {
    seedOtherDevice('id_busy_row', { scanPending: { intent: 'scan_other_device_intent', actorUid: 'other', code: 'OTHERDEV0001', birth: NOW - 100, slot: '0', payloadHash: 'h' } });
    setTimeout(() => put(H + '/id_busy_row/scanPending', null), 500);
    await expect(scan()).resolves.toBe(true);
    const rows = rowsOf();
    expect(rows).toHaveLength(1);
    expect(codesOf(rows[0])).toEqual(['CLAIMSCAN0001', 'OTHERDEV0001']);
}, 10000);

it('A756 ៖ claim ចាស់ចង្អុលជួរដែលចូលធុងសំរាមរួច ➜ ជួរថ្មី (id ថ្មី) ហើយ claim ប្តូរទៅជួរថ្មី', async () => {
    put(C + '/' + claimKey(), 'id_trashed_row');
    put('zoew_recently_deleted_cod_dod/id_trashed_row', { ...otherRow('id_trashed_row'), deletedAt: NOW - 1000, trashReason: 'pickup' });
    await expect(scan()).resolves.toBe(true);
    const rows = rowsOf();
    expect(rows).toHaveLength(1);
    expect(rows[0].id).not.toBe('id_trashed_row');
    expect(codesOf(rows[0])).toEqual(['CLAIMSCAN0001']);
    expect(get(C + '/' + claimKey())).toBe(rows[0].id);
});

it('ជួរដែល claim ចង្អុល ចាកចេញម្តងមួយផ្នែក (ធុងសំរាមមាន id ផ្សេង · sourceId ដដែល) ➜ ស្គាល់ពីទិន្នន័យក្នុង App ៖ អានជួរនោះតែម្តង មិនរង់ចាំ', async () => {
    makeNative();
    put(C + '/' + claimKey(), 'id_moved_in_parts');
    const part = { ...otherRow('id_part_copy'), sourceId: 'id_moved_in_parts', deletedAt: NOW - 1000, trashReason: 'pickup' };
    put('zoew_recently_deleted_cod_dod/id_part_copy', part);
    dataState.deletedItems = [copy(part)];
    resetTrace();
    await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.toBe(true);
    expect(trace.filter(step => step.kind === 'rest' && step.path === H + '/id_moved_in_parts')).toHaveLength(1);
    const rows = rowsOf();
    expect(rows).toHaveLength(1);
    expect(get(C + '/' + claimKey())).toBe(rows[0].id);
}, 10000);

it('A756 ៖ claim ចង្អុលជួរដែលបិទរួច ពេលស្កេនជួរបើក ➜ ជួរបើកថ្មី មិនលាយជួរបិទ', async () => {
    seedOtherDevice('id_closed_row', { isClosed: true, closedAt: NOW - 100, barcodes: [{ code: 'OTHERDEV0001', cod: 3, dod: 0, createdAt: NOW - 5000, isClosed: true, closedAt: NOW - 100, isDeducted: false, isFromDeletion: false }] });
    await expect(scan()).resolves.toBe(true);
    const open = rowsOf().filter(row => row.isClosed !== true);
    expect(open).toHaveLength(1);
    expect(codesOf(open[0])).toEqual(['CLAIMSCAN0001']);
    expect(get(H + '/id_closed_row/barcodes')).toHaveLength(1);
    expect(get(C + '/' + claimKey())).toBe(open[0].id);
});

it.each([['កំពុងចូលធុងសំរាម', { barcodes: [{ code: 'OTHERDEV0001', cod: 3, dod: 0, createdAt: NOW - 5000, isClosed: false, isDeducted: false, isFromDeletion: false, trashClaim: 'other_device', trashClaimAt: NOW - 100 }] }],
    ['កំពុងលុបទាំងអស់', { clearClaim: { token: 'clear_other', at: NOW - 100 } }], ['កំពុងស្តារ', { restoreClaimId: 'trash_other', restoreClaimToken: 'tok' }]] as [string, any][])(
    'A756 ៖ ជួរដែល claim ចង្អុល %s ដោយឧបករណ៍ផ្សេង ➜ មិនបញ្ចូល barcode ថ្មីទៅជួរនោះ', async (_state, extra) => {
    seedOtherDevice('id_leaving_row', extra);
    const before = get(H + '/id_leaving_row');
    await expect(scan()).resolves.toBe(true);
    expect(get(H + '/id_leaving_row'), 'ជួរដែលកំពុងចាកចេញនៅដដែល').toEqual(before);
    const rows = rowsOf().filter(row => row.id !== 'id_leaving_row');
    expect(rows.map(codesOf)).toEqual([['CLAIMSCAN0001']]);
    expect(get(C + '/' + claimKey())).toBe(rows[0].id);
}, 15000);

it('A756 ៖ claim គ្មានជួរ (App បិទកណ្តាលទី) ➜ រង់ចាំត្រឹមចំនួនជុំកំណត់ (មិនប្រើម៉ោងឧបករណ៍) ➜ ជួរថ្មី ហើយ claim ប្តូរទៅជួរថ្មី', async () => {
    put(C + '/' + claimKey(), 'id_' + (NOW + 86400000) + '_orphan');
    const started = performance.now();
    await expect(scan()).resolves.toBe(true);
    expect(performance.now() - started, 'ការរង់ចាំមានពិដាន').toBeLessThan(5000);
    expect(rowsOf()).toHaveLength(1);
    expect(get(C + '/' + claimKey())).toBe(rowsOf()[0].id);
}, 15000);

it('A756 ៖ លេខថ្មីគ្មាន claim ➜ claim ចង្អុលជួរថ្មី · ជុំទៅមកបន្តគ្នាមិនលើសពីមុន (claim រត់ស្របនឹងការអាន operation)', async () => {
    resetTrace();
    await expect(scan()).resolves.toBe(true);
    const rows = rowsOf();
    expect(rows).toHaveLength(1);
    expect(get(C + '/' + claimKey())).toBe(rows[0].id);
    const claimStep = trace.find(step => step.kind === 'runTransaction' && step.path.startsWith(C + '/'));
    expect(claimStep, 'claim សរសេរតាម transaction').toBeTruthy();
    expect(trace.some(step => step.kind === 'rest' && step.path.startsWith(OPS + '/') && step.depth === claimStep!.depth),
        'claim ចេញជុំដដែលនឹងការអាន operation ➜ មិនបន្ថែមជុំ').toBe(true);
    expect(serialDepth(), 'ដូច [speed-scan] ៖ មិនលើស ១៦').toBeLessThanOrEqual(16);
});

it('A756 ៖ លេខមានជួរក្នុងឧបករណ៍រួច ➜ មិនសរសេរ claim · «គ្មានលេខ» ➜ មិនសរសេរ claim', async () => {
    makeNative();
    await expect(addOrUpdateEntry('CLAIMSCAN0002', '012000111', 5, 0, 'B', NOW, 0)).resolves.toBe(true);
    await expect(addOrUpdateEntry('CLAIMSCAN0003', 'គ្មានលេខ', 5, 0, 'B', NOW, 0)).resolves.toBe(true);
    expect(get(C)).toBeNull();
    expect(trace.some(step => step.path.startsWith(C))).toBe(false);
});

it('A756 ៖ rules ចាស់ (មិនទាន់ Publish) បដិសេធ claim ➜ ស្កេនលេខថ្មីនៅរួចរាល់ ដូចមុន · មិនរាយការណ៍ Sentry', async () => {
    denyClaims = true;
    await expect(scan()).resolves.toBe(true);
    expect(rowsOf()).toHaveLength(1);
    expect(codesOf(rowsOf()[0])).toEqual([CODE]);
    expect(get(C)).toBeNull();
    expect(trace.some(step => step.kind === 'runTransaction' && step.path.startsWith(C))).toBe(true);
    expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
});

it('A756 ៖ បណ្ដាញដាច់ពេល claim កំពុងរង់ចាំ ហើយការអាន operation បរាជ័យ ➜ ការស្កេនចប់ភ្លាមជា HOLD មិនជាប់រង់ចាំ claim', async () => {
    makeNative();
    hangClaims = true;
    failRead = path => path.startsWith(OPS + '/') && trace.some(step => step.kind === 'runTransaction' && step.path.startsWith(R + '/'));
    const started = performance.now();
    const result = await addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0);
    expect(result).not.toBe(true);
    expect(performance.now() - started, 'មិនរង់ចាំ claim ដែលជាប់').toBeLessThan(3000);
    expect(rowsOf()).toHaveLength(0);
    expect(trace.some(step => step.kind === 'runTransaction' && step.path.startsWith(C + '/')), 'claim ចេញពិត').toBe(true);
}, 20000);

it('ការស្កេនឈប់មុនបង្កើតជួរ (អាន operation បរាជ័យ ក្រោយចាប់ claim បាន) ➜ ដោះលែង claim ➜ ឧបករណ៍ផ្សេងមិនរង់ចាំជួរដែលមិនដែលមាន', async () => {
    makeNative();
    let held: any = null;
    failRead = path => {
        held ||= get(C + '/' + claimKey());
        return path.startsWith(OPS + '/') && trace.some(step => step.kind === 'runTransaction' && step.path.startsWith(R + '/'));
    };
    await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.not.toBe(true);
    await vi.waitFor(() => expect(trace.filter(step => step.kind === 'runTransaction' && step.path === C + '/' + claimKey())).toHaveLength(2));
    await vi.waitFor(() => expect(get(C + '/' + claimKey())).toBeNull());
    expect(rowsOf()).toHaveLength(0);
}, 20000);

it('A756 ៖ សម្អាត claim ចាស់ ៖ លុបតែ claim មុន ២ ថ្ងៃ ហើយរត់ម្ដងក្នុងមួយថ្ងៃ', async () => {
    const app = makeNative();
    const keys = ['2026-10-24_o_1', '2026-10-23_c_2', '2026-10-22_o_3', '2026-10-21_o_4', '2026-10-14_c_5', 'junk'];
    for (const key of keys) put(C + '/' + key, 'id_x');
    expect(await sweepScanRowClaims(app.sdk, app.db as any, () => false, '2026-10-24'), 'ម៉ោងមិនទុកចិត្ត ឬប្តូរហាង ➜ មិនលុប').toBe(0);
    expect(Object.keys(get(C))).toHaveLength(keys.length);
    expect(await sweepScanRowClaims(app.sdk, app.db as any, () => true, '2026-10-24')).toBe(2);
    expect(Object.keys(get(C)).sort()).toEqual(['2026-10-22_o_3', '2026-10-23_c_2', '2026-10-24_o_1', 'junk']);
    put(C + '/2026-10-01_o_9', 'id_x');
    expect(await sweepScanRowClaims(app.sdk, app.db as any, () => true, '2026-10-24'), 'ថ្ងៃដដែល ➜ មិនរត់ម្តងទៀត').toBe(0);
    expect(await sweepScanRowClaims(app.sdk, app.db as any, () => true, 'bad-date')).toBe(0);
});

it('A756 ៖ ការសម្អាតតាមកាលវិភាគរបស់ App លុប claim ចាស់ពិត · នាឡិកាមិនទាន់ទុកចិត្ត ➜ មិនលុប', async () => {
    makeNative();
    vi.setSystemTime(NOW + 24 * 60 * 60 * 1000);
    put(C + '/2026-10-14_c_5', 'id_x');
    firebaseState.serverClockTrusted = false;
    runScheduledCleanup();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(Object.keys(get(C))).toEqual(['2026-10-14_c_5']);
    firebaseState.serverClockTrusted = true;
    runScheduledCleanup();
    await vi.waitFor(() => expect(get(C + '/2026-10-14_c_5')).toBeNull());
});

it('A756 ៖ key claim ៖ តួអក្សរហាមក្នុង key ត្រូវ encode · លេខវែងពេក ឬ «គ្មានលេខ» ➜ គ្មាន claim · Supabase មិនប្រើ claim', () => {
    expect(scanRowClaimKey('2026-10-24', '012.345', false)).toBe('2026-10-24_o_012%2E345');
    expect(scanRowClaimKey('2026-10-24', '012/34#5$[]', true)).toBe('2026-10-24_c_012%2F34%235%24%5B%5D');
    expect(scanRowClaimKey('2026-10-24', 'គ្មានលេខ', false)).toBeNull();
    expect(scanRowClaimKey('2026-10-24', '9'.repeat(80), false)).toBeNull();
    expect(scanRowClaimKey('24/10/2026', '012', false)).toBeNull();
    expect(scanRowClaimsUsable({ __supabase: true, runTransaction() {}, ref() {} } as any)).toBe(false);
    expect(scanRowClaimsUsable({ runTransaction() {}, ref() {} } as any)).toBe(true);
});

// A1003 ៖ ជួរភ្ញៀវមាននៅលើអេក្រង់រួច តែឧបករណ៍ផ្សេងកំពុងបញ្ចប់ការងារលើវា ➜ រង់ចាំខ្លី ហើយរក្សាទុក។
const OTHER_SCAN = { intent: 'scan_other_device_intent', actorUid: 'other', code: 'OTHERDEV0001', birth: NOW - 100, slot: '0', payloadHash: 'h' };
const OTHER_PRICE = { token: 'price_' + 'c0de5eed00000002' + 'ab'.repeat(8), actorUid: 'other', code: 'OTHERDEV0001', slot: '0', birth: NOW - 5000, rowBirth: NOW - 5000,
    scanDate: '2026-10-24', priorCod: 3, priorDod: 0, wantCod: 4, wantDod: 0, phase: 'admitted' };
const seeRow = (id: string, extra: any = {}) => { seedOtherDevice(id, extra); dataState.scanHistory.push(get(H + '/' + id)); };
const heard = () => { const said: string[] = []; vi.spyOn(toast, 'showToast').mockImplementation((message: any) => { said.push(String(message)); return 0 as any; }); return said; };
const readsOf = (id: string) => trace.filter(step => step.kind === 'rest' && step.path === H + '/' + id).length;

it.each([['ស្កេនកញ្ចប់ផ្សេងចូលជួរនេះ', { scanPending: OTHER_SCAN }], ['កែតម្លៃកញ្ចប់ក្នុងជួរនេះ', { pricePending: OTHER_PRICE }]] as [string, any][])(
    'A1003 ៖ ឧបករណ៍ផ្សេងកំពុង%s ➜ រង់ចាំវាចប់ ហើយរក្សាទុកក្នុងជួរដដែល', async (_work, extra) => {
        makeNative(); seeRow('id_seen_row', extra); const said = heard();
        setTimeout(() => { for (const key of Object.keys(extra)) put(H + '/id_seen_row/' + key, null); }, 600);
        await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.toBe(true);
        expect(rowsOf().map(row => [row.id, codesOf(row)])).toEqual([['id_seen_row', ['CLAIMSCAN0001', 'OTHERDEV0001']]]);
        expect(get(D + '/' + day())).toMatchObject({ codDollar: 15, totalCount: 2 });
        expect(get(M + '/' + month())).toMatchObject({ codDollar: 15, totalCount: 2 });
        expect(said, 'គ្មានសារថាមិនបានរក្សាទុក').toEqual([]);
    }, 10000);

it('A1003 ៖ ឧបករណ៍ផ្សេងចាប់ជួរនោះរវាងការពិនិត្យ និងការដាក់កញ្ចប់ ➜ រង់ចាំ ហើយរក្សាទុក', async () => {
    const { sdk, db } = makeNative(); seeRow('id_seen_row');
    const run = sdk.runTransaction; let grabbed = false; void db;
    vi.spyOn(firebaseState, 'fb', 'get').mockReturnValue(new Proxy(sdk, { get: (target, key) => key !== 'runTransaction' ? target[key] : (ref: any, ...rest: any[]) => {
        if (!grabbed && ref.path === H + '/id_seen_row') {
            grabbed = true; put(H + '/id_seen_row/scanPending', OTHER_SCAN);
            setTimeout(() => put(H + '/id_seen_row/scanPending', null), 500);
        }
        return (run as any)(ref, ...rest);
    } }));
    await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.toBe(true);
    expect(grabbed).toBe(true);
    expect(rowsOf().map(codesOf)).toEqual([['CLAIMSCAN0001', 'OTHERDEV0001']]);
    expect(get(D + '/' + day())).toMatchObject({ codDollar: 15, totalCount: 2 });
}, 10000);

it('A1003 ៖ ការងាររបស់ឧបករណ៍ផ្សេងមិនចប់ ➜ ឈប់ក្នុងពិដាន · មិនបូកលុយ · Barcode ស្កេនម្តងទៀតបាន · សារប្រាប់', async () => {
    makeNative(); seeRow('id_seen_row', { scanPending: OTHER_SCAN }); const said = heard(); resetTrace();
    const started = performance.now();
    await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.not.toBe(true);
    expect(performance.now() - started, 'ការរង់ចាំមានពិដាន').toBeLessThan(5000);
    expect(readsOf('id_seen_row'), 'ចំនួនអានមានពិដាន').toBeLessThanOrEqual(15);
    expect(codesOf(get(H + '/id_seen_row'))).toEqual(['OTHERDEV0001']);
    expect(get(D + '/' + day())).toMatchObject({ codDollar: 10, totalCount: 1 });
    expect(get(R + '/' + CODE), 'Barcode ត្រូវបានដោះលែង').toBeNull();
    expect(Object.values(get(OPS)).map((operation: any) => operation.phase)).toEqual(['cancelled']);
    expect(said.join(), 'សារប្រាប់').toContain('មិនបានរក្សាទុក');
}, 10000);

it('A1003 ៖ ពេលរង់ចាំ ជួរនោះចូលធុងសំរាម ➜ កញ្ចប់ថ្មីចូលជួរថ្មី មិនធ្វើឲ្យជួរចាស់ត្រឡប់មកវិញ', async () => {
    makeNative(); seeRow('id_seen_row', { scanPending: OTHER_SCAN });
    setTimeout(() => { put('zoew_recently_deleted_cod_dod/id_seen_row', { ...otherRow('id_seen_row'), deletedAt: NOW }); put(H + '/id_seen_row', null); }, 500);
    await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.toBe(true);
    const rows = rowsOf();
    expect(rows.map(codesOf)).toEqual([['CLAIMSCAN0001']]);
    expect(rows[0].id).not.toBe('id_seen_row');
}, 10000);

it('A1003 ៖ អាន Server មិនបានពេលរង់ចាំ ➜ មិនបូកលុយ ហើយ Barcode ត្រូវដោះលែង', async () => {
    makeNative(); seeRow('id_seen_row', { scanPending: OTHER_SCAN });
    failRead = path => path === H + '/id_seen_row';
    await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.not.toBe(true);
    expect(get(D + '/' + day())).toMatchObject({ codDollar: 10, totalCount: 1 });
    expect([get(R + '/' + CODE), Object.values(get(OPS)).map((operation: any) => operation.phase)]).toEqual([null, ['cancelled']]);
}, 20000);

it('A1003 ៖ ជួរមិនរវល់ ➜ គ្មានការអានបន្ថែម និងគ្មានការរង់ចាំ', async () => {
    makeNative(); seeRow('id_seen_row'); resetTrace();
    await expect(addOrUpdateEntry(CODE, PHONE, 5, 0, 'B', NOW, 0)).resolves.toBe(true);
    expect(readsOf('id_seen_row'), 'តែការផ្ទៀងក្រោយដាក់').toBeLessThanOrEqual(1);
});
