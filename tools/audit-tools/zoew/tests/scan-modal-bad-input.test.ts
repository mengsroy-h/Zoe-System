/**
 * ⛔ ប្រអប់ស្កេន (confirmPhone) ត្រូវបដិសេធ COD/DOD ដែលមានលេខខុសទម្រង់ ដូចការកែលុយដោយដៃ (submitManualAdjustment) ៖
 *    `<input type="number">` ពិតរាយការណ៍ value '' + validity.badInput ពេលវាយ "5-" · "1e" ➜ parseFloat('') = 0 ➜ កញ្ចប់ចុះ $0។
 *    COD/DOD អវិជ្ជមាន ➜ មិនរក្សាទុកដែរ (ម្ចាស់យល់ព្រម ២០២៦-១២-១៤ ៖ មិនប្តូរជា 0 ស្ងាត់ៗ)។
 *    ច្បាប់ ៖ badInput ➜ មិនរក្សាទុក (គ្មានជួរថ្មីក្នុង history) ហើយ ledger ថ្ងៃ/ខែនៅដដែល។
 */
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { confirmPhone, triggerScanAction } from '../../../../ZoeW/src/features/scan-action';
import { dataState, firebaseState, scanState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { pendingRegistryReleases } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getFormattedDate } from '../../../../ZoeW/src/core/timezone';
import { clearZtoPickupStatusStore } from '../../../../ZoeW/src/features/zto-status';
import { txResolvingPaths, withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { acceptFixtureSession } from './helpers/accepted-session';

const H = 'zoew_scan_history_cod_dod';
const D = 'zoew_daily_revenue_cod_dod';
const M = 'zoew_monthly_revenue_cod_dod';
const R = 'zoew_barcode_registry';
const HOST = 'https://scan-modal-guard.firebaseio.com';
const NOW = Date.UTC(2026, 9, 24, 2);
const PHONE = '0955555555';
const fields = ['modalPhoneInput', 'modalLockerInput', 'modalCodInput', 'modalDodInput'] as const;
const copy = <T,>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
const parts = (path: string) => path.split('/').filter(Boolean);
let server: any;
let applications: { sdk: any; app: any }[] = [];
const day = () => getFormattedDate(new Date(NOW));
const get = (path: string) => copy(parts(path).reduce((node, key) => node?.[key], server) ?? null);
const money = () => [get(D + '/' + day()), get(M + '/' + day().slice(0, 7))]
    .map(row => [row?.codDollar ?? 0, row?.dodDollar ?? 0, row?.totalCount ?? 0]);
const flush = async () => { for (let n = 0; n < 25; n++) await new Promise(resolve => setTimeout(resolve, 0)); };
const rowsOf = (phone: string) => Object.values(server[H] || {}).filter((row: any) => row.phone === phone) as any[];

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
            for (const [key, value] of Object.entries(updates)) put([ref.path, key].filter(Boolean).join('/'), value);
        },
        set: async (ref: any, value: any) => put(ref.path, value),
        runTransaction: async (ref: any, update: any) => {
            const previous = get(ref.path);
            const next = update(copy(previous));
            if (next === undefined) return { committed: false, snapshot: snapshot(ref, previous) };
            put(ref.path, next);
            return { committed: true, snapshot: snapshot(ref, get(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
    const sdk = withTransactionOutcomeResolution(raw as any);
    sdk.getAuth(app as any); sdk.getDatabase(app as any);
    Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
        isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true,
        serverClockTrusted: true, sessionExpiryCheck: 'live', authLoginOperation: null, dbLivenessProbe: Promise.resolve(null) });
    acceptFixtureSession();
    firebaseState.dbRefHistory = sdk.ref(db as any, H);
    firebaseState.dbRefDailyRevenue = sdk.ref(db as any, D);
    firebaseState.dbRefMonthlyRevenue = sdk.ref(db as any, M);
    applications.push({ sdk, app });
}

/** អ្វីដែល `<input type="number">` ពិតរាយការណ៍ពេលអ្នកប្រើវាយ "5-" · "1e" ៖ value '' + validity.badInput */
function badInput(field: 'modalCodInput' | 'modalDodInput') {
    const el = document.createElement('input');
    el.type = 'number';
    el.value = '';
    Object.defineProperty(el, 'validity', { value: { badInput: true, valid: false } });
    refTo(field)(el);
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('confirm', () => true);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    localStorage.clear(); pendingRegistryReleases.clear(); clearZtoPickupStatusStore();
    dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear();
    txResolvingPaths.clear();
    localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: HOST }));
    applications = [];
    const old = { id: 'existing-row', phone: '012000111', scanDate: day(), time: '09:00:00 (' + day() + ')',
        createdAt: NOW - 60000, count: 1, cod: 10, dod: 0, price: 10, isClosed: false, isCalled: false,
        barcode: 'EXISTING0001', barcodes: [{ code: 'EXISTING0001', cod: 10, dod: 0, createdAt: NOW - 60000,
            isClosed: false, isDeducted: false, isFromDeletion: false }] };
    server = { [H]: { [old.id]: old }, [D]: { [day()]: { codDollar: 10, dodDollar: 0, totalCount: 1 } },
        [M]: { [day().slice(0, 7)]: { codDollar: 10, dodDollar: 0, totalCount: 1 } }, [R]: { EXISTING0001: true } };
    dataState.scanHistory = [copy(old)]; dataState.deletedItems = [];
    dataState.dailyRevenueData = get(D); dataState.monthlyRevenueData = get(M);
    dataState.dailyCollectedData = {}; dataState.dailyPickupData = {};
    scanState.pendingBarcode = ''; scanState.pendingScanSession = null;
    viewState.phoneModalBusy = false; uiState.modalDisplay = {}; uiState.isModalOpen = false; uiState.toasts = [];
    uiState.entryScanMode = 'parcel'; uiState.lastEnteredLocker = '';
    ztoState.ztoListSyncInFlight = false; ztoState.ztoListSyncResult = null;
    firebaseState.authGeneration++;
    for (const field of fields) refTo(field)(document.createElement('input'));
    vi.stubGlobal('fetch', vi.fn(async (url: any) => {
        const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\//, '').replace(/\.json$/, '');
        return new Response(JSON.stringify(get(path)), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    (window as any).ZoeErrors = { capture: vi.fn() };
});

afterEach(async () => {
    firebaseState.authGeneration++;
    for (const app of applications) await app.sdk.deleteApp(app.app);
    for (const field of fields) refTo(field)(null);
    vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
    delete (window as any).ZoeErrors;
});

async function scanWith(cod: string, dod: string) {
    makeNative();
    triggerScanAction('BADIN00001');
    expect(uiState.isModalOpen).toBe(true);
    setFieldValue('modalPhoneInput', PHONE); setFieldValue('modalCodInput', cod); setFieldValue('modalDodInput', dod);
}

it.each(['modalCodInput', 'modalDodInput'] as const)('⛔ %s មានលេខខុសទម្រង់ (badInput) ➜ មិនរក្សាទុកកញ្ចប់តម្លៃ 0 · ledger នៅដដែល', async (field) => {
    await scanWith('5', '0');
    badInput(field);
    await confirmPhone();
    await flush();
    expect(rowsOf(PHONE)).toHaveLength(0);
    expect(money()).toEqual([[10, 0, 1], [10, 0, 1]]);
});

it.each([['-5', '0'], ['5', '-1']] as const)('⛔ COD %s · DOD %s អវិជ្ជមាន ➜ មិនរក្សាទុកកញ្ចប់ (មិនប្តូរជា 0 ស្ងាត់ៗ) · ledger នៅដដែល', async (cod, dod) => {
    await scanWith(cod, dod);
    await confirmPhone();
    await flush();
    expect(rowsOf(PHONE)).toHaveLength(0);
    expect(money()).toEqual([[10, 0, 1], [10, 0, 1]]);
});

it('ទិសផ្ទុយ ៖ COD 5 ត្រឹមត្រូវ ➜ រក្សាទុកកញ្ចប់ ហើយ ledger បូក 5', async () => {
    await scanWith('5', '0');
    await confirmPhone();
    await flush();
    expect(rowsOf(PHONE).map((row) => row.barcodes.map((b: any) => [b.code, b.cod]))).toEqual([[['BADIN00001', 5]]]);
    expect(money()).toEqual([[15, 0, 2], [15, 0, 2]]);
});
