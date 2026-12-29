import { acceptFixtureSession } from './helpers/accepted-session';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState, scanState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { pendingRegistryReleases } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { ledgerOpRing } from '../../../../ZoeW/src/domain/ledger';
import { addOrUpdateEntry } from '../../../../ZoeW/src/features/scan-action';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import { resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { txResolvingPaths, withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';

/**
 * ល្បឿនស្កេន Firebase v2 ៖ finalize អាន operation ស្របពេលជាមួយ ជួរ · registry · ខែ · ថ្ងៃ (មិនអានមុនម្ដង ហើយរង់ចាំ) ហើយ save
 * ប្រើជួរដែលទើបអានផ្ទៀងក្រោយ stage (REST) ជំនួសការអានជួរម្ដងទៀត។ វាស់ជាជុំទៅមកបន្តគ្នា (serial round trip)។
 * ការពារ ៖ ប្រាក់ចូលម្ដង · អានបរាជ័យនៅតែ HOLD ដូចមុន · operation committed រួចនៅតែបញ្ចប់ · រក្សាការអានមុន claim (មិនសរសេរពេលគ្មានអ៊ីនធឺណិត)។
 */

const H = 'zoew_scan_history_cod_dod';
const D = 'zoew_daily_revenue_cod_dod';
const M = 'zoew_monthly_revenue_cod_dod';
const R = 'zoew_barcode_registry';
const OPS = 'zoew_scan_operations';
const HOST = 'https://scan-round-trips.firebaseio.com';
const CODE = 'RINGSCAN0001';
const NOW = Date.UTC(2026, 9, 24, 2);
const copy = <T,>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
const parts = (path: string) => path.split('/').filter(Boolean);
let server: any;
let holdFinalize = false;
let heldFinalize: ((error: Error) => void)[] = [];
let finalizeAttempts = 0;
let churnAfterStage = 0;
let churnSeq = 0;
let applications: { sdk: any; db: any; app: any }[] = [];
let trace: { kind: string; path: string; depth: number }[] = [];
let doneDepth = 0;
let failRead: (path: string) => boolean = () => false;
/** server ទទួលការសរសេរហើយ តែចម្លើយបាត់ ៖ ត្រឡប់មុខងារ = អ្វីដែលឧបករណ៍ផ្សេងធ្វើបន្ទាប់ */
let loseReply: (path: string) => (() => void) | null = () => null;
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
const money = () => [get(D + '/' + day()), get(M + '/' + month())]
    .map(row => [row?.codDollar ?? 0, row?.dodDollar ?? 0, row?.totalCount ?? 0]);
const evidence = () => ([1, 2] as const).flatMap(version => createScanEvidenceJournal(localStorage, version).list(pendingScanScope()));
const operation = () => Object.values(get(OPS) || {})[0] as any;
const holders = () => Object.values(get(H) || {}).filter((row: any) => Object.values(row.barcodes || {}).some((barcode: any) => barcode?.code === CODE)) as any[];
const flush = async () => { for (let n = 0; n < 25; n++) await new Promise(resolve => setTimeout(resolve, 0)); };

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
                finalizeAttempts++;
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
            const previous = get(ref.path);
            const next = update(copy(previous));
            if (next === undefined) return { committed: false, snapshot: snapshot(ref, previous) };
            put(ref.path, next);
            if (churnAfterStage && ref.path.startsWith(H + '/') && next?.scanPending) {
                const count = churnAfterStage; churnAfterStage = 0;
                churnMonthRing(count);
            }
            const others = loseReply(ref.path);
            if (others) { others(); throw new Error('disconnect'); }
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
    holdFinalize = false; heldFinalize = []; finalizeAttempts = 0; churnAfterStage = 0; churnSeq = 0; applications = [];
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
    resetTrace(); failRead = () => false; loseReply = () => null;
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
        const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\//, '').replace(/\.json$/, '');
        return traced('rest', path, async () => failRead(path)
            ? new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } })
            : new Response(JSON.stringify(get(path)), { status: 200, headers: { 'content-type': 'application/json' } }));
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


const restReads = (path: string) => trace.filter(step => step.kind === 'rest' && step.path === path).length;

async function crashAfterStage() {
    const first = makeNative();
    holdFinalize = true;
    void addOrUpdateEntry(CODE, '012345678', 5, 0, 'A', NOW, 0).catch(() => {});
    await vi.waitFor(() => expect(finalizeAttempts).toBe(1), { timeout: 2000 });
    await flush();
    expect(operation()?.phase).toBe('prepared');
    expect(holders()[0].scanPending?.intent).toBe(operation().id);
    await first.sdk.deleteApp(first.app as any);
    firebaseState.authGeneration++; txResolvingPaths.clear();
    holdFinalize = false;
}

async function reboot() {
    const second = makeNative();
    await second.sdk.retryWriteRecovery(second.db as any);
    dataState.scanHistory = Object.values(get(H));
    dataState.dailyRevenueData = get(D); dataState.monthlyRevenueData = get(M);
    return second;
}

it('[speed-scan] live save ៖ ជុំទៅមកបន្តគ្នាមិនលើស ១៦ (មុនកែ ១៧) · អានជួរ scan ក្រោយ stage តែម្ដង · ប្រាក់ចូលម្ដង', async () => {
    makeNative();
    resetTrace();
    expect(await addOrUpdateEntry(CODE, '012345678', 5, 0, 'A', NOW, 0)).toBe(true);
    const op = operation();
    expect(op.phase).toBe('committed');
    expect(money()).toEqual([[15, 0, 2], [15, 0, 2]]);
    expect(holders()).toHaveLength(1);
    expect(holders()[0].scanPending).toBeUndefined();
    expect(evidence()).toEqual([]);
    expect(restReads(H + '/' + op.targetId), 'save ប្រើជួរដែលអានផ្ទៀងក្រោយ stage មិនអានម្ដងទៀតក្នុង finalize').toBe(1);
    expect(restReads(OPS + '/' + op.id), 'អាន operation ៖ មុន claim · ក្រោយ admit · save · ក្រោយ prepared · finalize · receipt').toBe(6);
    expect(serialDepth(), 'ផ្លូវស្កេនទាំងមូល (claim + save + finalize) មិនលើស ១៦ ជុំបន្តគ្នា').toBeLessThanOrEqual(16);
    const pre = trace.find(step => step.kind === 'rest' && step.path === OPS + '/' + op.id)!;
    const write = trace.find(step => step.kind === 'update')!;
    expect(pre.depth, 'claim នៅតែអាន operation មុនសរសេរ admitted (អានមានពេលកំណត់ · update គ្មាន)').toBeLessThan(write.depth);
    const finalizeOp = trace.filter(step => step.kind === 'rest' && step.path === OPS + '/' + op.id).at(-2)!;
    const finalizeMonth = trace.filter(step => step.kind === 'rest' && step.path === M + '/' + month()).at(-1)!;
    expect(finalizeOp.depth, 'finalize អាន operation ស្របពេលជាមួយខែ').toBe(finalizeMonth.depth);
});

it('[speed-scan] reboot ៖ recovery ផ្ញើជួរដែលអានរួចចូល finalize ➜ commit ម្ដង ហើយអានជួរតែម្ដង', async () => {
    await crashAfterStage();
    churnMonthRing(12);
    await reboot();
    resetTrace();
    await resumePendingScanOperations(); await flush();
    const op = operation();
    expect(op.phase).toBe('committed');
    expect(money()).toEqual([[15, 0, 2], [15, 0, 2]]);
    expect(holders()[0].scanPending).toBeUndefined();
    expect(evidence()).toEqual([]);
    expect(restReads(H + '/' + op.targetId)).toBe(1);
    const settled = copy(server);
    await resumePendingScanOperations(); await flush();
    expect(server).toEqual(settled);
});

it.each([R, D, M] as const)('[speed-scan] finalize អាន %s បរាជ័យ ➜ HOLD មិនបូកប្រាក់ (ដូចមុន) ➜ recovery commit ម្ដង', async root => {
    makeNative();
    let armed = false;
    failRead = path => armed && path.startsWith(root + '/');
    const fetchBefore = globalThis.fetch;
    let staged = false;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
        const path = decodeURIComponent(new URL(String(args[0])).pathname).replace(/^\//, '').replace(/\.json$/, '');
        if (!staged && path.startsWith(H + '/') && get(path)?.scanPending) { staged = true; armed = true; }
        return fetchBefore(...args);
    });
    expect(await addOrUpdateEntry(CODE, '012345678', 5, 0, 'A', NOW, 0)).not.toBe(true);
    expect(staged).toBe(true);
    expect(operation().phase).toBe('prepared');
    expect(money(), 'អានបរាជ័យ ➜ មិន commit').toEqual([[10, 0, 1], [10, 0, 1]]);
    expect(holders()[0].scanPending?.intent).toBe(operation().id);
    expect(evidence()).toHaveLength(1);
    armed = false;
    vi.stubGlobal('fetch', fetchBefore);
    await resumePendingScanOperations(); await flush();
    expect(operation().phase).toBe('committed');
    expect(money()).toEqual([[15, 0, 2], [15, 0, 2]]);
    expect(evidence()).toEqual([]);
});

it('[speed-scan] finalize អានខែបរាជ័យតែម្ដង (អានឡើងវិញបាន) ➜ នៅតែ HOLD មិនប្រើខែទទេ ➜ recovery commit ម្ដង', async () => {
    makeNative();
    let armed = false;
    let failed = 0;
    failRead = path => {
        if (!armed || !path.startsWith(M + '/')) return false;
        armed = false;
        failed++;
        return true;
    };
    const fetchBefore = globalThis.fetch;
    let staged = false;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
        const path = decodeURIComponent(new URL(String(args[0])).pathname).replace(/^\//, '').replace(/\.json$/, '');
        if (!staged && path.startsWith(H + '/') && get(path)?.scanPending) { staged = true; armed = true; }
        return fetchBefore(...args);
    });
    expect(await addOrUpdateEntry(CODE, '012345678', 5, 0, 'A', NOW, 0)).not.toBe(true);
    expect(staged).toBe(true);
    expect(failed).toBe(1);
    expect(operation().phase, 'ការអានខែបរាជ័យ ➜ បោះកំហុស ➜ HOLD មិនមែនរៀបចំខែថ្មីហើយ commit').toBe('prepared');
    expect(money()).toEqual([[10, 0, 1], [10, 0, 1]]);
    expect(evidence()).toHaveLength(1);
    vi.stubGlobal('fetch', fetchBefore);
    await resumePendingScanOperations(); await flush();
    expect(operation().phase).toBe('committed');
    expect(money()).toEqual([[15, 0, 2], [15, 0, 2]]);
    expect(evidence()).toEqual([]);
});

it('[speed-scan] operation ក្លាយជា committed (ផ្លូវផ្សេង) មុន finalize ហើយអាន registry បរាជ័យ ➜ បញ្ចប់ដោយ receipt មិនបូកម្ដងទៀត', async () => {
    await crashAfterStage();
    churnMonthRing(12);
    const op = operation();
    await reboot();
    const attempts = finalizeAttempts;
    const fetchBefore = globalThis.fetch;
    let landed = false;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
        const path = decodeURIComponent(new URL(String(args[0])).pathname).replace(/^\//, '').replace(/\.json$/, '');
        const result = await fetchBefore(...args);
        if (!landed && path === H + '/' + op.targetId) {
            landed = true;
            put(OPS + '/' + op.id, { ...op, phase: 'committed' });
            put('zoew_scan_pending/' + op.id, null);
            put(H + '/' + op.targetId + '/scanPending', null);
            for (const root of [D + '/' + day(), M + '/' + month()]) {
                put(root + '/codDollar', get(root + '/codDollar') + 5);
                put(root + '/totalCount', get(root + '/totalCount') + 1);
            }
            failRead = path => path.startsWith(R + '/');
        }
        return result;
    });
    await resumePendingScanOperations(); await flush();
    expect(landed).toBe(true);
    expect(operation().phase).toBe('committed');
    expect(money(), 'commit ដោយផ្លូវផ្សេងតែម្ដង').toEqual([[15, 0, 2], [15, 0, 2]]);
    expect(evidence(), 'receipt committed បញ្ចប់ភស្តុតាង ទោះអាន registry បរាជ័យ').toEqual([]);
    expect(finalizeAttempts, 'finalize មិនផ្ញើ commit ម្ដងទៀត').toBe(attempts);
});

it('ចម្លើយនៃការកត់ខែបាត់ ហើយឧបករណ៍ផ្សេងបូកប្រាក់ខែដដែលបន្ត ➜ App ស្គាល់ token របស់ខ្លួន ➜ កញ្ចប់ចូលភ្លាម · ប្រាក់គ្រប់ និងមិនស្ទួន', async () => {
    makeNative();
    let lost = 0;
    loseReply = (path) => path !== M || lost ? null : () => {
        lost++;
        churnMonthRing(1);
        const bucket = get(M + '/' + month());
        put(M + '/' + month(), { ...bucket, codDollar: bucket.codDollar + 7, totalCount: bucket.totalCount + 1 });
    };
    expect(await addOrUpdateEntry(CODE, '012345678', 5, 0, 'A', NOW, 0)).toBe(true);
    expect(lost).toBe(1);
    expect(operation().phase).toBe('committed');
    expect(money()).toEqual([[15, 0, 2], [22, 0, 3]]);
    expect([holders().length, holders()[0].scanPending, evidence()]).toEqual([1, undefined, []]);
});

it('ការសរសេរទាំង ៤ នៃការស្កេន ៖ សាក្សីស្គាល់តែស្នាដៃរបស់ខ្លួន ៖ ទទេ ឬរបស់ឧបករណ៍ផ្សេង ➜ មិនអះអាងថាបានសរសេរ', async () => {
    const { sdk } = makeNative();
    const asked: Record<string, [string, unknown, unknown, unknown]> = {};
    const other = (value: any) => JSON.parse(JSON.stringify(value).replace(/scan_[a-f0-9]{32}/g, 'scan_' + 'f'.repeat(32)).replace(/op_m[a-f0-9]{32}/g, 'op_m' + 'f'.repeat(32)));
    firebaseState.fb = new Proxy(sdk, {
        get(target: any, name) {
            if (name !== 'runTransaction') return target[name];
            return async (ref: any, update: any, options: any) => {
                const before = get(ref.path);
                const result = await target.runTransaction(ref, update, options);
                const root = parts(ref.path)[0];
                if (typeof update.txOutcomeWitness === 'function' && result.committed && !asked[root]) {
                    const now = get(ref.path);
                    asked[root] = [update.txOutcomeWitness(copy(now), before), update.txOutcomeWitness(null, before), update.txOutcomeWitness(copy(before), before), update.txOutcomeWitness(other(now), before)];
                }
                return result;
            };
        }
    }) as any;
    expect(await addOrUpdateEntry(CODE, '012345678', 5, 0, 'A', NOW, 0)).toBe(true);
    for (const root of [R, OPS, M, H]) expect(asked[root], root).toEqual(['applied', null, null, null]);
});
