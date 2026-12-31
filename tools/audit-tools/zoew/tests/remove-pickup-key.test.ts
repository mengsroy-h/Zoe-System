import { callPartialBackendFixtureMethod, setPartialBackendFixtureValue } from './helpers/backend-fixture';
/**
 * ⛔ M5 (ការសម្រេចម្ចាស់គម្រោង ៖ «ដក» ដក key យករួចផង) ៖ ស្ថិតិ «យករួច» តាមប្រាក់។ «ដក» Barcode ដែលបិទរួចកាត់ COD · DOD ·
 *    ចំនួនកញ្ចប់ ប៉ុន្តែ key របស់វានៅក្នុង `zoew_daily_pickup_cod_dod/<ថ្ងៃ>/pickedUpBarcodes` ➜ «យករួច» រាប់កញ្ចប់ដែលលែងមាន
 *    (អត្រាយក > ១០០%)។ ច្បាប់ ៖ copy ក្នុងធុងសំរាមដែលកាត់ប្រាក់ (`remove` · `returned`) មិនរាប់ជា «យករួច» · «ដក» លុប key ·
 *    «ស្តារ» Barcode បិទពីធុងសំរាមនោះដាក់ key វិញ · ទាំងពីររស់រានពេលទំព័រស្លាប់ (journal ការសម្អាត · journal ស្ថិតិយក) និង
 *    ការប្រណាំងឧបករណ៍ ២ (ការលុប key ចុះយឺតក្រោយការស្តារ ➜ ដាក់វិញ)។ ទិសផ្ទុយ ៖ «លុប» · Barcode បើក · Reset មិនកើតវិញ។
 */
import { performance } from 'node:perf_hooks';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { resetServerClock } from '../../../../ZoeW/src/core/clock';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { acceptFixtureSession } from './helpers/accepted-session';
import * as storageAdapter from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import * as cleanup from '../../../../ZoeW/src/domain/cleanup';
import * as pickup from '../../../../ZoeW/src/domain/pickup';
import { NATIVE_RECEIPT_RETENTION_MS } from '../../../../ZoeW/src/services/native-write-recovery';
import { removeSingleBarcode } from '../../../../ZoeW/src/features/barcode-ops';
import { deleteSingleItem, saveEditedPhone, toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { executeRestoreItem, restoreInFlight, saveRestoreClaim, storedRestoreClaims } from '../../../../ZoeW/src/features/restore';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const PICKUP = 'zoew_daily_pickup_cod_dod';
const MIRROR = 'zoew_daily_collected_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const H = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 5, 9, 30, 0);
const DAY = getZoneDateKey(NOW - 2 * H, 0);
const MONTH = DAY.substring(0, 7);
const PHONE = '0960007345';
const DB = { name: 'm5-shop' };
const SHOP_CONFIG = JSON.stringify({ apiKey: 'k', databaseURL: 'https://m5-pickup-default-rtdb.firebaseio.com', projectId: 'p' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitForState(check: () => void, { timeout = 1000 } = {}) {
    const deadline = performance.now() + timeout;
    while (true) {
        try { check(); return; }
        catch (error) {
            const remaining = deadline - performance.now();
            if (remaining <= 0) throw error;
            await sleep(Math.min(50, remaining));
        }
    }
}
const key = (code: string) => barcodeRegistryKey(code);

const lab = { store: {} as Record<string, any>, hang: [] as string[], txGate: null as null | ((path: string) => Promise<void> | null) };

const clone = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
const split = (path: string) => String(path || '').split('/').filter(Boolean);
function getAt(path: string) {
    let cur: any = lab.store;
    for (const part of split(path)) {
        if (cur === null || cur === undefined || typeof cur !== 'object') return null;
        cur = cur[part];
    }
    return cur === undefined ? null : clone(cur);
}
function setAt(path: string, value: any) {
    const parts = split(path);
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] === null || cur[parts[i]] === undefined || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    if (value === null || value === undefined) delete cur[parts[parts.length - 1]];
    else cur[parts[parts.length - 1]] = clone(value);
}
const hangs = (path: string) => lab.hang.some((prefix) => path.indexOf(prefix) === 0);
const makeRef = (db: any, path = '') => ({ db, path: split(path).join('/'), key: split(path).pop() || null });
const snap = (ref: any, value: any) => ({ key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined });
function makeFb() {
    return {
        ref: (db: any, path = '') => makeRef(db, path),
        increment: (n: number) => ({ __inc__: n }),
        get: async (ref: any) => { await sleep(1); return snap(ref, getAt(ref.path)); },
        set: async (ref: any, value: any) => { await sleep(1); setAt(ref.path, value); },
        update: async (ref: any, updates: any) => {
            const paths = Object.keys(updates).map((k) => [ref.path, k].filter(Boolean).join('/'));
            if (paths.some(hangs)) return new Promise(() => {});
            await sleep(1);
            paths.forEach((path, i) => {
                let value = updates[Object.keys(updates)[i]];
                if (value && typeof value === 'object' && value.__inc__ !== undefined) value = (Number(getAt(path)) || 0) + value.__inc__;
                setAt(path, value);
            });
        },
        runTransaction: (ref: any, updater: any) => {
            if (hangs(ref.path)) return new Promise(() => {});
            const gate = lab.txGate ? lab.txGate(ref.path) : null;
            return (gate || Promise.resolve()).then(() => sleep(1)).then(() => {
                const prior = getAt(ref.path);
                const proposed = updater(clone(prior));
                if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
                setAt(ref.path, proposed);
                return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
            });
        },
        onValue: () => () => {},
        off: () => {}
    };
}

function seedItem(id: string, codes: string[], closed: string[], born = NOW - 3 * H) {
    const barcodes = codes.map((code, i) => {
        const b: any = { code, isClosed: closed.includes(code), cod: 4 + i, dod: 1, isDeducted: false, isFromDeletion: false, createdAt: born, time: '13:30:00', locker: 'N/A' };
        if (b.isClosed) b.closedAt = NOW - 2 * H;
        return b;
    });
    const cod = barcodes.reduce((s: number, b: any) => s + b.cod, 0);
    const item: any = { id, phone: PHONE, scanDate: DAY, isClosed: barcodes.every((b: any) => b.isClosed), createdAt: born,
        cod, dod: codes.length, price: cod + codes.length, count: codes.length, barcode: codes[0], time: '13:30:00 (' + DAY + ')', barcodes };
    if (item.isClosed) item.closedAt = NOW - 2 * H;
    setAt(HISTORY + '/' + id, item);
    codes.forEach((code) => setAt('zoew_barcode_registry/' + key(code), true));
    const pickedUp = barcodes.filter((b: any) => b.isClosed);
    pickedUp.forEach((b: any) => setAt(MIRROR + '/' + getZoneDateKey(b.closedAt, 0) + '/' + key(b.code), { c: b.cod, d: b.dod }));
    if (pickedUp.length) {
        const set: Record<string, string> = {};
        pickedUp.forEach((b: any) => { set[key(b.code)] = PHONE; });
        setAt(PICKUP + '/' + DAY, { packagesPickedUp: pickedUp.length, pickedUpPhones: { [PHONE]: pickedUp.length }, pickedUpBarcodes: set });
    }
    setAt(DAILY + '/' + DAY, { codDollar: 100, dodDollar: 10, totalCount: 10 });
    setAt(MONTHLY + '/' + MONTH, { codDollar: 100, dodDollar: 10, totalCount: 10 });
}
function loadViewsFromServer() {
    const list = (root: string) => { const raw = getAt(root) || {}; return Object.keys(raw).map((k) => Object.assign({ id: k }, raw[k])); };
    dataState.scanHistory = list(HISTORY);
    dataState.deletedItems = list(TRASH);
    dataState.dailyPickupData = getAt(PICKUP) || {};
    dataState.dailyCollectedData = getAt(MIRROR) || {};
    dataState.dailyRevenueData = getAt(DAILY) || {};
    dataState.monthlyRevenueData = getAt(MONTHLY) || {};
}
function crashAndReload() {
    firebaseState.authGeneration++;
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    cleanup.cleanupInFlight.clear();
    activeRestoreClaims.clear();
    restoreInFlight.clear();
    dataState.pickupResumeInFlight = false;
    dataState.cleanupResumeInFlight = false;
    lab.hang = [];
    lab.txGate = null;
    loadViewsFromServer();
}
async function resumeDoors() {
    await pickup.resumePickupIntents();
    await cleanup.resumeInterruptedCleanups();
    await cleanup.cleanupResumeBarrier.settled;
}
async function restore(trashId: string) {
    loadViewsFromServer();
    uiState.pendingRestoreId = trashId;
    await executeRestoreItem();
    await sleep(20);
}
const pickupKeys = () => Object.keys((getAt(PICKUP + '/' + DAY) || {}).pickedUpBarcodes || {}).sort();
const pickupCount = () => (getAt(PICKUP + '/' + DAY) || {}).packagesPickedUp;
const memoryKeys = () => Object.keys((dataState.dailyPickupData[DAY] || {}).pickedUpBarcodes || {}).sort();
const pickupJournal = () => pickup.readPickupJournal();
const cleanupJournal = () => cleanup.readCleanupJournal();
const serverBarcode = (id: string, code: string) => ((getAt(HISTORY + '/' + id) || {}).barcodes || []).find((b: any) => b.code === code) || null;
const trashItems = () => Object.entries(getAt(TRASH) || {}).map(([id, item]: [string, any]) => ({ ...item, id }));
const revenueDay = () => {
    const day = getAt(DAILY + '/' + DAY) || {};
    return [Math.round((day.codDollar || 0) * 100) / 100, Math.round((day.dodDollar || 0) * 100) / 100, day.totalCount];
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    lab.store = {};
    lab.hang = [];
    lab.txGate = null;
    appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', SHOP_CONFIG);
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = {};
    dataState.monthlyRevenueData = {};
    dataState.dailyCollectedData = {};
    dataState.dailyPickupData = {};
    dataState.pickupResumeInFlight = false;
    dataState.cleanupResumeInFlight = false;
    uiState.toasts = [];
    uiState.scanRemoveInFlight = null;
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    cleanup.cleanupInFlight.clear();
    activeRestoreClaims.clear();
    restoreInFlight.clear();
    firebaseState.authGeneration++;
    firebaseState.auth = { currentUser: { uid: 'm5-pickup' } } as any;
    firebaseState.db = DB as any;
    firebaseState.firebaseConfig = { databaseURL: 'https://m5-pickup-default-rtdb.firebaseio.com' } as any;
    firebaseState.isDatabaseInitialized = true;
    firebaseState.dbListenersFailed = false;
    firebaseState.isDatabaseConnected = true;
    firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.fb = makeFb() as any;
    acceptFixtureSession();
    setAt('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: liveShopScope(), branch: '', epoch: 1 });
    for (const [name, path] of [['dbRefHistory', HISTORY], ['dbRefDeleted', TRASH], ['dbRefDailyRevenue', DAILY], ['dbRefMonthlyRevenue', MONTHLY],
        ['dbRefDailyCollected', MIRROR], ['dbRefDailyPickup', PICKUP], ['dbRefRegistry', 'zoew_barcode_registry']] as const) {
        (firebaseState as any)[name] = makeRef(DB, path);
    }
    firebaseState.dbLivenessProbe = Promise.resolve(null) as any;
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('alert', () => undefined);
    (window as any).ZoeErrors = { capture: () => {} };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    expect(Date.now()).toBe(NOW);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as any).ZoeErrors;
    firebaseState.dbLivenessProbe = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
    firebaseState.isDatabaseInitialized = false;
    appLocalStore.clear();
});

it('⛔ ដក Barcode បិទ ៖ key យករួចចេញ (server + memory) ក្នុងប្រតិបត្តិការផ្ទាល់ · ប្រាក់ដកម្តង · journal ទទេ', async () => {
    seedItem('p1', ['M5P0001', 'M5P0002'], ['M5P0001']);
    loadViewsFromServer();
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key របស់ Barcode បិទ').toEqual([key('M5P0001')]);
    expect(await removeSingleBarcode('p1', 'M5P0001')).toBe('done');
    await sleep(20);
    expect(revenueDay(), 'ប្រាក់ និងចំនួនកញ្ចប់ដកម្តង').toEqual([96, 9, 9]);
    expect(pickupKeys(), 'key យករួចចេញពី server').toEqual([]);
    expect(pickupCount()).toBe(0);
    expect(memoryKeys(), 'key យករួចចេញពី memory').toEqual([]);
    expect(dataState.dailyPickupData[DAY].packagesPickedUp).toBe(0);
    expect(cleanupJournal()).toEqual([]);
    expect(pickupJournal()).toEqual([]);
});

it('ទិសផ្ទុយ ៖ ដក Barcode បើក · លុបកញ្ចប់បិទ (មិនកាត់ប្រាក់) ➜ ស្ថិតិយករួចមិនប៉ះ', async () => {
    seedItem('p2', ['M5P0021', 'M5P0022'], ['M5P0021']);
    loadViewsFromServer();
    expect(await removeSingleBarcode('p2', 'M5P0022')).toBe('done');
    await sleep(20);
    expect(pickupKeys(), 'ដក Barcode បើក ➜ key របស់ Barcode បិទនៅ').toEqual([key('M5P0021')]);
    expect(pickupCount()).toBe(1);
    loadViewsFromServer();
    await deleteSingleItem('p2', { confirmed: true, quiet: true });
    await sleep(20);
    expect(trashItems().map((t) => t.trashReason).sort(), 'លក្ខខណ្ឌមុន ៖ កញ្ចប់ចូលធុងសំរាម «លុប»').toEqual(['delete', 'remove']);
    expect(pickupKeys(), '«លុប» មិនកាត់ប្រាក់ ➜ key នៅ').toEqual([key('M5P0021')]);
    expect(pickupCount()).toBe(1);
});

it('⛔ ដក ៖ claim កញ្ចប់រួច · ធុងសំរាមមិនទាន់ ➜ ទំព័រស្លាប់ ➜ ការស្តារ journal ដកប្រាក់ ហើយលុប key យករួច', async () => {
    seedItem('p3', ['M5P0031', 'M5P0032'], ['M5P0031']);
    loadViewsFromServer();
    lab.hang = [TRASH];
    void removeSingleBarcode('p3', 'M5P0031');
    await waitForState(() => expect(serverBarcode('p3', 'M5P0031')).toBeNull());
    expect(serverBarcode('p3', 'M5P0031'), 'លក្ខខណ្ឌមុន ៖ Barcode ចេញពីកញ្ចប់លើ server').toBeNull();
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key មិនទាន់ប៉ះ').toEqual([key('M5P0031')]);
    crashAndReload();
    await resumeDoors();
    expect(trashItems().map((t) => [t.trashReason, t.barcodes[0].isDeducted]), 'ធុងសំរាម «ដក» · ប្រាក់ដករួច').toEqual([['remove', true]]);
    expect(revenueDay()).toEqual([96, 9, 9]);
    expect(pickupKeys(), 'ការស្តារលុប key យករួច').toEqual([]);
    expect(pickupCount()).toBe(0);
    expect(cleanupJournal()).toEqual([]);
});

it('⛔ ដកផ្ទាល់ ៖ ការលុប key យករួចព្យួរ ➜ ✅ ភ្លាម · journal នៅ «collected» ➜ ទំព័រស្លាប់ ➜ ការស្តារលុប key · ប្រាក់ដកម្តង', async () => {
    seedItem('p4', ['M5P0041', 'M5P0042'], ['M5P0041']);
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    lab.hang = [PICKUP];
    expect(await removeSingleBarcode('p4', 'M5P0041')).toBe('done');
    await sleep(20);
    expect(cleanupJournal().map((e: any) => e.stage), 'ការលុប key មិនទាន់ចុះ ➜ journal នៅ «collected»').toEqual(['collected']);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key នៅលើ server').toEqual([key('M5P0041')]);
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys(), 'ការស្តារលុប key').toEqual([]);
    expect(cleanupJournal()).toEqual([]);
    expect(revenueDay(), 'ប្រាក់ដកតែម្តង').toEqual([96, 9, 9]);
});

it('⛔ ស្តារ Barcode បិទពីធុងសំរាម «ដក» ➜ key យករួចត្រឡប់ · ប្រាក់បូកវិញម្តង · ស្តារ Barcode បើក ➜ គ្មាន key', async () => {
    seedItem('p5', ['M5P0051', 'M5P0052', 'M5P0053'], ['M5P0051']);
    loadViewsFromServer();
    await removeSingleBarcode('p5', 'M5P0051');
    loadViewsFromServer();
    await removeSingleBarcode('p5', 'M5P0052');
    await sleep(20);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key ចេញ').toEqual([]);
    const closedTrash = trashItems().find((t) => t.barcodes[0].code === 'M5P0051');
    const openTrash = trashItems().find((t) => t.barcodes[0].code === 'M5P0052');
    await restore(closedTrash.id);
    expect(getAt(TRASH + '/' + closedTrash.id), 'លក្ខខណ្ឌមុន ៖ ស្តាររួច').toBeNull();
    expect(serverBarcode('p5', 'M5P0051').isClosed).toBe(true);
    expect(pickupKeys(), 'ស្តារ Barcode បិទ ➜ key ត្រឡប់').toEqual([key('M5P0051')]);
    expect(pickupCount()).toBe(1);
    expect(getAt(PICKUP + '/' + DAY).pickedUpPhones).toEqual({ [PHONE]: 1 });
    await restore(openTrash.id);
    expect(serverBarcode('p5', 'M5P0052').isClosed).toBe(false);
    expect(pickupKeys(), 'ស្តារ Barcode បើក ➜ គ្មាន key ថ្មី').toEqual([key('M5P0051')]);
    expect(revenueDay(), 'ប្រាក់ត្រឡប់ដូចដើម').toEqual([100, 10, 10]);
    expect(pickupJournal()).toEqual([]);
});

it.each(['pickup', 'collected'] as const)('Restore ចម្លើយ %s មកក្រោយប្ដូរហាង មិនលុប claim ថ្មី ឬបង្ហាញជោគជ័យក្នុងហាងថ្មី', async phase => {
    seedItem('late_restore', ['LATE_CLOSED', 'KEPT_OPEN'], ['LATE_CLOSED']);
    loadViewsFromServer();
    await removeSingleBarcode('late_restore', 'LATE_CLOSED');
    await sleep(20);
    const trash = trashItems()[0];
    const sdk = firebaseState.fb as any;
    const originalTx = sdk.runTransaction, originalGet = sdk.get;
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    let waiting = false;
    if (phase === 'pickup') sdk.runTransaction = async (ref: any, updater: any, options: any) => {
        const result = await originalTx(ref, updater, options);
        if (ref.path === PICKUP + '/' + DAY && getAt(TRASH + '/' + trash.id) === null) { waiting = true; await gate; }
        return result;
    };
    else sdk.get = async (ref: any) => {
        const result = await originalGet(ref);
        if (ref.path === HISTORY + '/late_restore' && getAt(TRASH + '/' + trash.id) === null
            && !waiting) { waiting = true; await gate; }
        return result;
    };
    const restoring = restore(trash.id);
    try {
        await waitForState(() => expect(waiting).toBe(true));
        expect(getAt(TRASH + '/' + trash.id)).toBeNull();
        expect(revenueDay()).toEqual([100, 10, 10]);
        firebaseState.authGeneration++;
        firebaseState.db = { name: 'another-shop' } as any;
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://another-shop.firebaseio.com' }));
        const nextClaim = { token: 'next-shop-token', targetId: 'next-shop-row' };
        activeRestoreClaims.set(trash.id, nextClaim);
        saveRestoreClaim(trash.id, nextClaim);
        uiState.toasts = [];
        release();
        await restoring;
        expect.soft(activeRestoreClaims.get(trash.id)).toEqual(nextClaim);
        expect.soft(storedRestoreClaims()[trash.id]).toMatchObject(nextClaim);
        expect(uiState.toasts).toEqual([]);
    } finally { release(); await restoring; }
});

it('⛔ ស្តារ ៖ ការដាក់ key ព្យួរ ➜ ទំព័រស្លាប់ ➜ journal ស្ថិតិយកដាក់ key វិញ', async () => {
    seedItem('p6', ['M5P0061', 'M5P0062'], ['M5P0061']);
    loadViewsFromServer();
    await removeSingleBarcode('p6', 'M5P0061');
    await sleep(20);
    const trash = trashItems()[0];
    lab.hang = [PICKUP];
    void restore(trash.id);
    await waitForState(() => expect(getAt(TRASH + '/' + trash.id), 'លក្ខខណ្ឌមុន ៖ ការស្តារបញ្ចប់លើ server').toBeNull(), { timeout: 3000 });
    await sleep(20);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key មិនទាន់ចុះ').toEqual([]);
    expect(pickupJournal().length, 'journal ស្ថិតិយកនៅ').toBe(1);
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys(), 'ការស្តារ journal ដាក់ key វិញ').toEqual([key('M5P0061')]);
    expect(pickupJournal()).toEqual([]);
});

/** receipt របស់យើងលែងមាន ឬកញ្ចប់រស់នៅកន្លែងផ្សេង ➜ គ្មានអ្វីនៅជំពាក់ ➜ journal ចប់ · កំពុងមានអ្នកកាន់ ឬភស្តុតាងផ្ទុយគ្នា ➜ រង់ចាំ */
const heldProofs = ['scope', 'duplicate', 'clear-claim-false', 'barcode-claim-zero', 'busy-at-holder'];
it.each(['exact', 'missing', 'generation', 'birth', 'time', 'scope', 'duplicate', 'target-birth', 'target-missing', 'different-target-stale-view', 'clear-claim-false', 'barcode-claim-zero', 'target-changed-after-proof', 'barcode-disappears-at-holder', 'birth-changes-at-holder', 'busy-at-holder'] as const)('⛔ ឧបករណ៍ ២ ៖ Remove → Restore · consumption %s · mirror recovery មិនប៉ះប្រាក់', async (proof) => {
    seedItem('p7', ['M5P0071', 'M5P0072'], ['M5P0071']);
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    const adapter: any = firebaseState.fb;
    const runTransaction = adapter.runTransaction;
    let receive!: (value: any) => void;
    const delayedResult = new Promise<any>((resolve) => { receive = resolve; });
    let tracked = false;
    adapter.runTransaction = (ref: any, updater: any) => {
        const pending = runTransaction(ref, updater);
        if (!tracked && ref.path === PICKUP + '/' + DAY) { tracked = true; pending.then(receive); }
        return pending;
    };
    let release: () => void = () => {};
    let gated = 0;
    lab.txGate = (path) => (path.indexOf(PICKUP) === 0 && !gated++ ? new Promise<void>((r) => { release = r; }) : null);
    expect(await removeSingleBarcode('p7', 'M5P0071')).toBe('done');
    await sleep(20);
    expect(gated, 'លក្ខខណ្ឌមុន ៖ ការលុប key កំពុងរង់ចាំ').toBe(1);
    const trash = trashItems()[0];
    expect(trash.trashGeneration).toBe(1);
    if (proof === 'different-target-stale-view') {
        const original = getAt(HISTORY + '/p7');
        setAt(HISTORY + '/p7', { ...original, phone: '098765432' });
        setAt(HISTORY + '/restore_peer', { ...original, id: 'restore_peer', barcode: 'PEER70002', barcodes: original.barcodes.map((b: any) => ({ ...b, code: 'PEER70002' })) });
    }
    await restore(trash.id);
    const receiptPath = 'zoew_trash_consumptions/' + trash.id;
    const receipt = getAt(receiptPath);
    expect(receipt).toMatchObject({ sourceId: trash.id, generation: 1, kind: 'restore', deletedAt: trash.deletedAt, rowBirth: trash.createdAt || 0 });
    const moneyBefore = [getAt(DAILY), getAt(MONTHLY)];
    if (proof === 'missing') setAt(receiptPath, null);
    else if (proof === 'duplicate') setAt(HISTORY + '/duplicate', getAt(HISTORY + '/' + receipt.targetId));
    else if (proof === 'target-birth') { const row = getAt(HISTORY + '/' + receipt.targetId); row.barcodes.find((b: any) => b.code === 'M5P0071').createdAt++; setAt(HISTORY + '/' + receipt.targetId, row); }
    else if (proof === 'target-missing') setAt(HISTORY + '/' + receipt.targetId, null);
    else if (proof === 'clear-claim-false') setAt(HISTORY + '/' + receipt.targetId, { ...getAt(HISTORY + '/' + receipt.targetId), clearClaim: false });
    else if (proof === 'barcode-claim-zero') { const row = getAt(HISTORY + '/' + receipt.targetId); row.barcodes.find((b: any) => b.code === 'M5P0071').trashClaimAt = 0; setAt(HISTORY + '/' + receipt.targetId, row); }
    else if (proof !== 'exact' && proof !== 'different-target-stale-view' && proof !== 'target-changed-after-proof' && !proof.endsWith('-at-holder')) setAt(receiptPath, { ...receipt, ...(proof === 'generation' ? { generation: 2 } : proof === 'birth' ? { rowBirth: receipt.rowBirth + 1 } : proof === 'time' ? { deletedAt: receipt.deletedAt + 1 } : { scope: 'other-shop' }) });
    if (proof !== 'target-missing') expect(serverBarcode(receipt.targetId, 'M5P0071').isClosed, 'លក្ខខណ្ឌមុន ៖ ស្តាររួច').toBe(true);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ ការស្តារដាក់ key').toEqual([key('M5P0071')]);
    let roots = 0;
    if (proof === 'different-target-stale-view') {
        expect(receipt.targetId).toBe('restore_peer');
        expect(getAt('zoew_restore_finalizations/' + trash.id)).toBeNull();
        dataState.scanHistory = dataState.scanHistory.filter(item => item.id !== receipt.targetId);
        expect(dbListenerFailedPaths.size + dbListenerPendingPaths.size).toBe(0);
    }
    if (proof === 'target-changed-after-proof') {
        const read = adapter.get;

        adapter.get = async (ref: any) => { const value = await read(ref); if (ref.path === HISTORY && ++roots === 1) setAt(HISTORY + '/' + receipt.targetId, null); return value; };
    }
    if (proof.endsWith('-at-holder')) {
        const read = adapter.get;
        adapter.get = async (ref: any) => {
            if (ref.path === HISTORY + '/' + receipt.targetId) {
                roots++;
                const row = getAt(ref.path);
                if (proof === 'barcode-disappears-at-holder') row.barcodes = row.barcodes.filter((b: any) => b.code !== 'M5P0071');
                else if (proof === 'birth-changes-at-holder') row.barcodes.find((b: any) => b.code === 'M5P0071').createdAt++;
                else row.clearClaim = false;
                setAt(ref.path, row);
            }
            return read(ref);
        };
    }
    release();
    expect((await delayedResult).committed, 'stale Remove cannot commit over the newer Restore revision').toBe(false);
    expect(pickupKeys(), 'stale Remove refuses the newer restore revision').toEqual([key('M5P0071')]);
    await waitForState(() => expect(cleanup.cleanupJournalLive.has(trash.id)).toBe(false));
    await resumeDoors();
    if (proof === 'target-changed-after-proof' || proof.endsWith('-at-holder')) expect(roots, 'mutation boundary was entered').toBeGreaterThan(0);
    expect(cleanupJournal()).toHaveLength(heldProofs.includes(proof) ? 1 : 0);
    expect([getAt(DAILY), getAt(MONTHLY)], 'mirror recovery never repeats money').toEqual(moneyBefore);
    expect(pickupKeys(), 'Barcode បិទក្នុងប្រវត្តិ ➜ key នៅ').toEqual([key('M5P0071')]);
    expect(pickupCount()).toBe(1);
});

it('⛔ ឧបករណ៍ ២ ៖ ឧបករណ៍ផ្សេង «ដក» Barcode បិទ (key ចេញ) · ឧបករណ៍នេះ (ទិដ្ឋភាពចាស់) បើកជួរទាំងមូលវិញ ➜ key មិនកើតវិញពីស្ថានភាព «មុន» ចាស់', async () => {
    seedItem('p9', ['M5P0091', 'M5P0092'], ['M5P0091', 'M5P0092']);
    loadViewsFromServer();
    const removed = getAt(HISTORY + '/p9');
    const gone = removed.barcodes.find((b: any) => b.code === 'M5P0091');
    const kept = removed.barcodes.filter((b: any) => b.code !== 'M5P0091');
    setAt(HISTORY + '/p9', { ...removed, barcodes: kept, count: 1, barcode: kept[0].code, cod: kept[0].cod, dod: kept[0].dod, price: kept[0].cod + kept[0].dod });
    setAt(TRASH + '/p9_rm1', { ...removed, id: 'p9_rm1', barcodes: [{ ...gone, isDeducted: true }], count: 1, barcode: gone.code, trashReason: 'remove', isFromDeletion: false, deletedAt: NOW });
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [key('M5P0092')]: PHONE } });
    expect(memoryKeys(), 'លក្ខខណ្ឌមុន ៖ ទិដ្ឋភាពឧបករណ៍នេះចាស់ (key ទាំងពីរ)').toEqual([key('M5P0091'), key('M5P0092')].sort());
    expect(await toggleCloseStatus('p9')).toBe(false);
    expect(pickupKeys(), 'បដិសេធ membership ចាស់៖ key ដែលដកមិនរស់ឡើងវិញ ហើយ kept barcode នៅបិទ').toEqual([key('M5P0092')]);
    await waitForState(() => expect(pickup.pickupIntentsLive.size).toBe(0));
    await pickup.resumePickupIntents();
    expect(pickupJournal()).toEqual([]);
    expect(serverBarcode('p9', 'M5P0092').isClosed).toBe(true);
    loadViewsFromServer();
    expect(await toggleCloseStatus('p9')).toBe(true);
    expect(serverBarcode('p9', 'M5P0092').isClosed, 'លក្ខខណ្ឌមុន ៖ ជួរបើកវិញលើ server').toBe(false);
    expect(pickupKeys(), 'Barcode «ដក» មិនរាប់ · Barcode បើក មិនរាប់').toEqual([]);
    expect(pickupCount()).toBe(0);
});

it('ទិសផ្ទុយ ៖ Reset ស្ថិតិយក ➜ ដក Barcode បិទ ➜ Reset មិនកើតវិញ', async () => {
    seedItem('p8', ['M5P0081', 'M5P0082'], ['M5P0081', 'M5P0082']);
    await callPartialBackendFixtureMethod(firebaseState.fb, 'runTransaction', [makeRef(DB, PICKUP + '/' + DAY), pickup.pickupResetRecord]);
    loadViewsFromServer();
    expect(await removeSingleBarcode('p8', 'M5P0081')).toBe('done');
    await sleep(20);
    expect(pickupCount(), 'Reset នៅ ០').toBe(0);
    expect(pickupKeys()).toEqual([]);
});

it('⛔ ការពិតស្ថិតិយក ៖ copy ក្នុងធុងសំរាមកាត់ប្រាក់មិនរាប់ · copy ដែលការស្តារមិនទាន់ចប់មិនរាប់ · «លុប» / «យករួច» រាប់', () => {
    const closedBarcode = (code: string) => ({ code, isClosed: true, closedAt: NOW - H, cod: 1, dod: 0 });
    const item = (id: string, code: string, extra: any = {}) => ({ id, phone: PHONE, scanDate: DAY, isClosed: true, barcodes: [closedBarcode(code)], ...extra });
    const removed = item('t1', 'M5T0001', { trashReason: 'remove', isFromDeletion: false });
    const returned = item('t2', 'M5T0002', { trashReason: 'returned', isFromDeletion: false });
    const deleted = item('t3', 'M5T0003', { trashReason: 'delete', isFromDeletion: true });
    const cleaned = item('t4', 'M5T0004', { trashReason: 'pickup', isFromDeletion: true });
    const pending = item('h1', 'M5T0001', { restoreClaimId: 't1', restoreClaimToken: 'tok', restoreAddedCodes: JSON.stringify(['M5T0001']) });
    const trash = [removed, returned, deleted, cleaned];
    const wanted = ['M5T0001', 'M5T0002', 'M5T0003', 'M5T0004'].map(key);
    const marks = pickup.pickupTruthMarks(DAY, wanted, [pending], trash);
    const closedOf = (code: string) => marks.find((m) => m.key === key(code))?.closed;
    expect([closedOf('M5T0001'), closedOf('M5T0002'), closedOf('M5T0003'), closedOf('M5T0004')]).toEqual([false, false, true, true]);
});

it('មិនដក Barcode ពេលនាឡិកាមិនទាន់បានផ្ទៀងផ្ទាត់', async () => {
    seedItem('p1', ['M5P0001', 'M5P0002'], ['M5P0001']);
    loadViewsFromServer();
    const source = clone(dataState.scanHistory[0]);
    expect(source?.barcodes?.length).toBeGreaterThan(0);
    firebaseState.serverClockTrusted = false;
    const before = clone(lab.store[HISTORY]);
    expect(await removeSingleBarcode(source.id, source.barcodes[0].code)).toBe('failed');
    expect(lab.store[HISTORY]).toEqual(before);
    expect(trashItems()).toEqual([]);
});


it('មិនដកតាមគម្រោងចាស់ក្រោយនាឡិកាបាត់ទំនុកចិត្ត និង Sync វិញ', async () => {
    seedItem('p1', ['M5P0001', 'M5P0002'], ['M5P0001']);
    loadViewsFromServer();
    let calls = 0;
    lab.txGate = (path) => {
        if (path === HISTORY + '/p1' && ++calls === 2) {
            resetServerClock();
            firebaseState.serverClockTrusted = true;
        }
        return null;
    };
    expect(await removeSingleBarcode('p1', 'M5P0001')).not.toBe('done');
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(serverBarcode('p1', 'M5P0001')).not.toBeNull();
    expect(trashItems()).toEqual([]);
});

it('ការដកដែលបានបញ្ជាក់នៅតែបញ្ចប់ដោយពេលគម្រោងដើម បើនាឡិកាប្រែក្រោយសរសេរ', async () => {
    seedItem('p1', ['M5P0001', 'M5P0002'], ['M5P0001']);
    loadViewsFromServer();
    const runTransaction = firebaseState.fb.runTransaction;
    let calls = 0;
    setPartialBackendFixtureValue(firebaseState.fb, "runTransaction", async (ref, updater) => {
        const result = await runTransaction(ref, updater);
        if (ref.path === HISTORY + '/p1' && ++calls === 2 && result.committed) {
            firebaseState.serverClockTrusted = false;
            firebaseState.serverTimeOffsetMs = 7 * 86400000;
        }
        return result;
    });
    expect(await removeSingleBarcode('p1', 'M5P0001')).toBe('done');
    expect(trashItems()).toHaveLength(1);
    expect(trashItems()[0].deletedAt, 'ពេលគម្រោងដើម មិនមែននាឡិកាដែលប្រែ').toBe(NOW);
    expect(trashItems()[0].closedAt, 'ត្រាបិទរបស់ barcode ដែលដក (A603) មិនមែននាឡិកាដែលប្រែ').toBe(NOW - 2 * H);
    expect(serverBarcode('p1', 'M5P0001')).toBeNull();
});


it.each(['exact', 'reset', 'missing-final', 'wrong-final-token', 'wrong-final-target', 'wrong-final-at', 'missing-consumption', 'generation', 'scope', 'actor', 'source', 'birth', 'deleted-at', 'consumption-token', 'consumption-target', 'extra-final', 'unread', 'session'] as const)('Restore ACK បាត់ ៖ exact financial receipts %s បន្តតែ mirrors · ខ្វះ proof នៅ HOLD', async proof => {
    seedItem('ack', ['ACK0001', 'ACK0002'], ['ACK0001']); loadViewsFromServer();
    expect(await removeSingleBarcode('ack', 'ACK0001')).toBe('done'); await sleep(20);
    const trash = trashItems()[0]; expect(pickupKeys()).toEqual([]);
    const sdk: any = firebaseState.fb, originalUpdate = sdk.update, originalGet = sdk.get;
    let finalized = 0, proofReads = 0;
    sdk.update = async (ref: any, patch: any) => {
        await originalUpdate(ref, patch);
        if (!patch['zoew_restore_finalizations/' + trash.id]) return;
        finalized++;
        const finalPath = 'zoew_restore_finalizations/' + trash.id, receiptPath = 'zoew_trash_consumptions/' + trash.id;
        if (proof === 'missing-final') setAt(finalPath, null);
        if (proof === 'wrong-final-token') setAt(finalPath, { ...getAt(finalPath), token: 'foreign' });
        if (proof === 'wrong-final-target') setAt(finalPath, { ...getAt(finalPath), targetId: 'foreign' });
        if (proof === 'wrong-final-at') setAt(finalPath, { ...getAt(finalPath), finalizedAt: NOW - 1 });
        if (proof === 'missing-consumption') setAt(receiptPath, null);
        if (proof === 'generation') setAt(receiptPath, { ...getAt(receiptPath), generation: 2 });
        if (proof === 'scope') setAt(receiptPath, { ...getAt(receiptPath), scope: 'other-shop' });
        const field = { actor: 'actorUid', source: 'sourceId', birth: 'rowBirth', 'deleted-at': 'deletedAt', 'consumption-token': 'token', 'consumption-target': 'targetId' }[proof];
        if (field) { const saved = getAt(receiptPath); setAt(receiptPath, { ...saved, [field]: typeof saved[field] === 'number' ? saved[field] + 1 : 'foreign' }); }
        if (proof === 'extra-final') setAt(finalPath, { ...getAt(finalPath), extra: true });
        if (proof === 'reset') setAt(PICKUP + '/' + DAY, { ...getAt(PICKUP + '/' + DAY), pickupRevision: 20, pickupResetEpoch: 1, packagesPickedUp: 0 });
        throw Object.assign(new Error('committed financial write; acknowledgement unavailable'), { txOutcome: 'unknown' });
    };
    sdk.get = async (ref: any) => {
        if (finalized && (ref.path === 'zoew_restore_finalizations/' + trash.id || ref.path === 'zoew_trash_consumptions/' + trash.id)) {
            proofReads++;
            if (proof === 'unread') throw new Error('authoritative receipt read unavailable');
            if (proof === 'session') firebaseState.authGeneration++;
        }
        return originalGet(ref);
    };
    await restore(trash.id);
    expect(finalized).toBe(1);
    expect(getAt(TRASH + '/' + trash.id)).toBeNull(); expect(revenueDay()).toEqual([100, 10, 10]);
    const exact = proof === 'exact' || proof === 'reset';
    expect(pickupKeys()).toEqual(proof === 'exact' ? [key('ACK0001')] : []);
    if (exact) expect(getAt(MIRROR + '/' + DAY + '/' + key('ACK0001'))).toEqual({ c: 4, d: 1 });
    else expect(pickupJournal()).toHaveLength(1);
    const settledMoney = [getAt(DAILY), getAt(MONTHLY)];
    if (proof !== 'session') { crashAndReload(); await resumeDoors(); }
    expect([getAt(DAILY), getAt(MONTHLY)]).toEqual(settledMoney);
    expect(pickupKeys()).toEqual(proof === 'exact' ? [key('ACK0001')] : []);
    expect(finalized).toBe(1); expect(proofReads).toBeGreaterThan(0);
});


it.each(['exact', 'reordered', 'reset', 'missing-final', 'final-token', 'final-target', 'final-at', 'missing-consumption', 'consumption-generation', 'consumption-time', 'consumption-birth', 'consumption-scope', 'consumption-uid', 'consumption-token', 'consumption-target', 'identity-birth', 'identity-restored', 'identity-intent', 'identity-closedAt', 'identity-open', 'identity-phone', 'identity-date', 'identity-duplicate', 'legacy-v2', 'plan-version', 'plan-extra', 'plan-entry-field', 'plan-entry-key', 'plan-entry-allowed', 'protocol-unknown', 'session-db', 'session-sdk', 'session-uid', 'session-scope', 'session-generation'] as const)('Restore origin restart ៖ %s exact durable proof តែម្ដង · UNKNOWN មិនសន្មត pickup', async fault => {
    seedItem('origin', ['ORIGIN01', 'ORIGIN02'], ['ORIGIN01']); loadViewsFromServer();
    expect(await removeSingleBarcode('origin', 'ORIGIN01')).toBe('done'); await sleep(20);
    const trash = trashItems()[0], sdk: any = firebaseState.fb, originalUpdate = sdk.update, originalGet = sdk.get;
    let finalWrites = 0, proofBlocked = true, resumeProofReads = 0;
    sdk.update = async (ref: any, patch: any) => {
        await originalUpdate(ref, patch);
        if (!patch['zoew_restore_finalizations/' + trash.id]) return;
        finalWrites++;
        throw Object.assign(new Error('financial commit ACK unavailable'), { txOutcome: 'unknown' });
    };
    sdk.get = async (ref: any) => {
        const proof = ref.path === 'zoew_restore_finalizations/' + trash.id || ref.path === 'zoew_trash_consumptions/' + trash.id;
        if (finalWrites && proof) { if (proofBlocked) throw new Error('financial proof unread until restart'); resumeProofReads++; }
        return originalGet(ref);
    };
    await restore(trash.id);
    const entry = pickupJournal()[0], journalKey = pickup.PICKUP_JOURNAL_V2_PREFIX + entry.id;
    expect(entry).toMatchObject({ protocol: 3, kind: 'restore', stage: 'started', allowedAddKeys: [] });
    expect(entry.restorePlan.consumption).toEqual(getAt('zoew_trash_consumptions/' + trash.id));
    expect(entry.restorePlan.finalization).toEqual(getAt('zoew_restore_finalizations/' + trash.id));
    expect(pickupKeys()).toEqual([]); expect(revenueDay()).toEqual([100, 10, 10]); expect(finalWrites).toBe(1);
    const rowId = entry.item, originalReceipt = getAt('zoew_restore_finalizations/' + trash.id), originalConsumption = getAt('zoew_trash_consumptions/' + trash.id);
    if (fault === 'missing-final') setAt('zoew_restore_finalizations/' + trash.id, null);
    if (fault.startsWith('final-')) { const field = { 'final-token': 'token', 'final-target': 'targetId', 'final-at': 'finalizedAt' }[fault]; setAt('zoew_restore_finalizations/' + trash.id, { ...originalReceipt, [field]: field === 'finalizedAt' ? originalReceipt[field] + 1 : 'foreign' }); }
    if (fault === 'missing-consumption') setAt('zoew_trash_consumptions/' + trash.id, null);
    if (fault.startsWith('consumption-')) { const field = { 'consumption-generation': 'generation', 'consumption-time': 'deletedAt', 'consumption-birth': 'rowBirth', 'consumption-scope': 'scope', 'consumption-uid': 'actorUid', 'consumption-token': 'token', 'consumption-target': 'targetId' }[fault]; setAt('zoew_trash_consumptions/' + trash.id, { ...originalConsumption, [field]: typeof originalConsumption[field] === 'number' ? originalConsumption[field] + 1 : 'foreign' }); }
    if (fault === 'reordered') { setAt('zoew_restore_finalizations/' + trash.id, Object.fromEntries(Object.entries(originalReceipt).reverse())); setAt('zoew_trash_consumptions/' + trash.id, Object.fromEntries(Object.entries(originalConsumption).reverse())); }
    if (fault.startsWith('identity-')) {
        const row = getAt(HISTORY + '/' + rowId), barcode = row.barcodes.find((b: any) => b.code === 'ORIGIN01');
        if (fault === 'identity-birth') barcode.createdAt++;
        if (fault === 'identity-restored') barcode.restoredAt = 1;
        if (fault === 'identity-intent') barcode.scanIntent = 'scan_' + 'a'.repeat(32);
        if (fault === 'identity-closedAt') barcode.closedAt++;
        if (fault === 'identity-open') { barcode.isClosed = false; delete barcode.closedAt; }
        if (fault === 'identity-phone') row.phone = '099999999';
        if (fault === 'identity-date') row.scanDate = '2026-10-04';
        setAt(HISTORY + '/' + rowId, row);
        if (fault === 'identity-duplicate') setAt(HISTORY + '/duplicate', { ...row, id: 'duplicate', barcodes: [barcode] });
    }
    if (fault === 'reset') setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 20, pickupResetEpoch: 1 });
    const edited: any = clone(entry);
    if (fault === 'legacy-v2') { edited.protocol = 2; delete edited.kind; delete edited.restorePlan; }
    if (fault === 'plan-version') edited.restorePlan.v = 2;
    if (fault === 'plan-extra') edited.restorePlan.extra = true;
    if (fault === 'plan-entry-field') edited.unknownField = true;
    if (fault === 'plan-entry-key') edited.keys = [...edited.keys, 5];
    if (fault === 'plan-entry-allowed') edited.allowedAddKeys = ['FOREIGN'];
    if (fault === 'protocol-unknown') edited.protocol = 4;
    if (fault === 'legacy-v2' || fault.startsWith('plan-') || fault === 'protocol-unknown') appLocalStore.setItem(journalKey, JSON.stringify(edited));
    const rawBefore = appLocalStore.getItem(journalKey), stableMoney = [getAt(DAILY), getAt(MONTHLY)];
    proofBlocked = false; crashAndReload();
    let switched = false;
    const read = sdk.get;
    sdk.get = async (ref: any) => {
        const value = await read(ref);
        if (!switched && fault.startsWith('session-') && ref.path === 'zoew_restore_finalizations/' + trash.id) {
            switched = true;
            if (fault === 'session-db') firebaseState.db = { name: 'foreign' } as any;
            if (fault === 'session-sdk') firebaseState.fb = { ...sdk };
            if (fault === 'session-uid') setPartialBackendFixtureValue(firebaseState.auth.currentUser, "uid", 'foreign');
            if (fault === 'session-scope') appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://foreign.firebaseio.com' }));
            if (fault === 'session-generation') firebaseState.authGeneration++;
        }
        return value;
    };
    await pickup.resumePickupIntents();
    // A951 ៖ the receipts prove that the restore landed ➜ a barcode at rest in the life it was restored in is decided by what the server holds now
    // (closed ➜ counted · open ➜ not), one scanned again since is not this restore's any more.
    const counted = { exact: true, reordered: true, reset: false, 'identity-restored': true, 'identity-closedAt': true, 'identity-phone': true, 'identity-open': false, 'identity-birth': false }[fault];
    const succeeds = counted !== undefined;
    expect(pickupKeys()).toEqual(counted ? [key('ORIGIN01')] : []);
    expect([getAt(DAILY), getAt(MONTHLY)]).toEqual(stableMoney); expect(finalWrites).toBe(1);
    if (succeeds) { expect(pickupJournal()).toEqual([]); expect(getAt(MIRROR + '/' + DAY + '/' + key('ORIGIN01'))).toEqual(fault === 'identity-open' ? null : { c: 4, d: 1 }); expect(getAt('zoew_restore_finalizations/' + trash.id)).toBeNull(); }
    else { expect(appLocalStore.getItem(journalKey)).not.toBeNull(); if (fault.startsWith('plan-') || fault === 'protocol-unknown' || fault.startsWith('session-')) expect(appLocalStore.getItem(journalKey)).toBe(rawBefore); }
    if (fault.startsWith('session-')) expect(switched).toBe(true);
    if (!fault.startsWith('plan-') && fault !== 'protocol-unknown' && fault !== 'legacy-v2') expect(resumeProofReads).toBeGreaterThan(0);
});

it.each(['phone', 'open', 'foreign-key', 'exact'] as const)('Restore origin restart ៖ mark %s ខុសពីភស្តុតាង ➜ គ្មាន transaction លើស្ថិតិយក · mark ត្រូវ ➜ ចុះម្ដង', async kind => {
    seedItem('origin', ['ORIGIN01', 'ORIGIN02'], ['ORIGIN01']); loadViewsFromServer();
    expect(await removeSingleBarcode('origin', 'ORIGIN01')).toBe('done'); await sleep(20);
    const trash = trashItems()[0], sdk: any = firebaseState.fb, originalUpdate = sdk.update, originalGet = sdk.get;
    let blocked = true, finalized = false;
    sdk.update = async (ref: any, patch: any) => {
        await originalUpdate(ref, patch);
        if (!patch['zoew_restore_finalizations/' + trash.id]) return;
        finalized = true;
        throw Object.assign(new Error('financial commit ACK unavailable'), { txOutcome: 'unknown' });
    };
    sdk.get = async (ref: any) => {
        if (finalized && blocked && (ref.path === 'zoew_restore_finalizations/' + trash.id || ref.path === 'zoew_trash_consumptions/' + trash.id)) throw new Error('financial proof unread until restart');
        return originalGet(ref);
    };
    await restore(trash.id);
    expect(finalized).toBe(true);
    const entry = pickupJournal()[0];
    expect(entry).toMatchObject({ protocol: 3, stage: 'started' }); expect(pickupKeys()).toEqual([]);
    blocked = false; crashAndReload();
    expect(pickup.patchPickupJournalEntry(entry.id, { transitionKnown: true, allowedAddKeys: [key('ORIGIN01')] })).toBe(true);
    const owner = { ...await pickup.capturePickupContext(DAY), intent: entry.id };
    const phoneKey = entry.restorePlan.phoneKey, before = getAt(PICKUP + '/' + DAY), money = [getAt(DAILY), getAt(MONTHLY)];
    const mark = { exact: { key: key('ORIGIN01'), phoneKey, closed: true }, phone: { key: key('ORIGIN01'), phoneKey: '012000999', closed: true },
        open: { key: key('ORIGIN01'), phoneKey, closed: false }, 'foreign-key': { key: key('ORIGIN02'), phoneKey, closed: true } }[kind];
    const transaction = sdk.runTransaction; let pickupWrites = 0;
    sdk.runTransaction = (ref: any, updater: any, options: any) => { if (ref.path === PICKUP + '/' + DAY) pickupWrites++; return transaction(ref, updater, options); };
    const committed = await pickup.commitPickupMarks(DAY, [mark], false, true, undefined, owner);
    sdk.runTransaction = transaction;
    if (kind === 'exact') { expect(committed).toBe(true); expect(pickupWrites).toBe(1); expect(pickupKeys()).toEqual([key('ORIGIN01')]); }
    else { expect(committed).toBeNull(); expect(pickupWrites).toBe(0); expect(getAt(PICKUP + '/' + DAY)).toEqual(before); expect(pickupJournal().map((e: any) => e.id)).toEqual([entry.id]); }
    expect([getAt(DAILY), getAt(MONTHLY)]).toEqual(money);
});

it.each(['admission', 'ready'] as const)('Restore v3 journal persistence %s បរាជ័យ មិនបញ្ចប់ហិរញ្ញវត្ថុ', async stage => {
    seedItem('persist', ['PERSIST1', 'PERSIST2'], ['PERSIST1']); loadViewsFromServer();
    expect(await removeSingleBarcode('persist', 'PERSIST1')).toBe('done'); await sleep(20);
    const trash = trashItems()[0], money = [getAt(DAILY), getAt(MONTHLY)], original = storageAdapter.safeStoreSet;
    let denied = 0;
    vi.spyOn(storageAdapter, 'safeStoreSet').mockImplementation((store, name, value) => {
        if (name.startsWith(pickup.PICKUP_JOURNAL_V2_PREFIX)) { const entry = JSON.parse(String(value)); if (entry.protocol === 3 && (stage === 'admission' || entry.restorePlan)) { denied++; return false; } }
        return original(store, name, value);
    });
    await restore(trash.id);
    expect(denied, JSON.stringify({ journal: pickupJournal(), source: getAt(TRASH + '/' + trash.id), toasts: uiState.toasts.map(row => row.msg) })).toBeGreaterThan(0); expect([getAt(DAILY), getAt(MONTHLY)]).toEqual(money);
    expect(getAt('zoew_restore_finalizations/' + trash.id)).toBeNull(); expect(getAt('zoew_trash_consumptions/' + trash.id)).toBeNull(); expect(pickupKeys()).toEqual([]);
    expect(getAt(TRASH + '/' + trash.id)).toBeTruthy();
    if (stage === 'admission') { expect(getAt(TRASH + '/' + trash.id + '/restoreClaim')).toBeNull(); expect(serverBarcode('persist', 'PERSIST1')).toBeNull(); }
    else expect(pickupJournal()[0]).toMatchObject({ protocol: 3, stage: 'started', kind: 'restore' });
});

it.each(['unchanged', 'phone', 'birth', 'finalization', 'consumption'] as const)('Restore atomic guard→server denial ៖ %s រក្សា UNKNOWN journal ដោយមិនមាន fallback', async change => {
    seedItem('race', ['RACE0001', 'RACE0002'], ['RACE0001']); loadViewsFromServer();
    expect(await removeSingleBarcode('race', 'RACE0001')).toBe('done'); await sleep(20);
    const trash = trashItems()[0], sdk: any = firebaseState.fb, originalUpdate = sdk.update, originalGet = sdk.get;
    let finalized = 0;
    sdk.update = async (ref: any, patch: any) => {
        await originalUpdate(ref, patch);
        if (patch['zoew_restore_finalizations/' + trash.id]) { finalized++; throw Object.assign(new Error('financial ACK lost'), { txOutcome: 'unknown' }); }
    };
    sdk.get = async (ref: any) => {
        if (finalized && (ref.path === 'zoew_restore_finalizations/' + trash.id || ref.path === 'zoew_trash_consumptions/' + trash.id)) throw new Error('initial proof read outage');
        return originalGet(ref);
    };
    await restore(trash.id); expect(finalized).toBe(1); expect(pickupKeys()).toEqual([]);
    expect(pickupJournal()[0]).toMatchObject({ protocol: 3, kind: 'restore' });
    sdk.update = originalUpdate; sdk.get = originalGet; crashAndReload();
    const money = [getAt(DAILY), getAt(MONTHLY)], finalPath = 'zoew_restore_finalizations/' + trash.id, consumptionPath = 'zoew_trash_consumptions/' + trash.id;
    const transaction = sdk.runTransaction; let entered = 0;
    sdk.runTransaction = async (ref: any, updater: any) => {
        if (ref.path === PICKUP + '/' + DAY && !entered) {
            entered++;
            if (change === 'phone') setAt(HISTORY + '/race/phone', '0999999999');
            if (change === 'birth') { const row = getAt(HISTORY + '/race'); row.barcodes.find((b: any) => b.code === 'RACE0001').createdAt++; setAt(HISTORY + '/race', row); }
            if (change === 'finalization') setAt(finalPath, { ...getAt(finalPath), token: 'foreign' });
            if (change === 'consumption') setAt(consumptionPath, { ...getAt(consumptionPath), generation: 2, token: 'foreign' });
        }
        return transaction(ref, (current: any) => {
            const next = updater(current);
            if (ref.path === PICKUP + '/' + DAY && next !== undefined) {
                expect(next.restoreGuard).toMatchObject({ v: 1, sourceId: trash.id, targetId: 'race', actorUid: 'm5-pickup', phone: PHONE, phoneKey: PHONE, date: DAY, epoch: 0,
                    target: { slot: '1', key: key('RACE0001'), code: 'RACE0001', scanIntent: '' } });
                expect(Object.keys(next.restoreGuard)).toHaveLength(15); expect(Object.keys(next.restoreGuard.target)).toHaveLength(7);
                if (change !== 'unchanged') throw Object.assign(new Error('server denied stale Restore companion'), { code: 'PERMISSION_DENIED' });
            }
            return next;
        });
    };
    await pickup.resumePickupIntents();
    expect(entered).toBe(1); expect([getAt(DAILY), getAt(MONTHLY)]).toEqual(money);
    expect(pickupKeys()).toEqual(change === 'unchanged' ? [key('RACE0001')] : []);
    if (change === 'unchanged') expect(pickupJournal()).toEqual([]);
    else { expect(pickupJournal()).toHaveLength(1); expect(pickupJournal()[0].hold).toBe('recovery-pending'); expect(getAt(finalPath)).toBeTruthy(); }
});

it.each(['complete', 'second-denied', 'reset-between', 'second-unknown'] as const)('Restore v3 serial guards ៖ %s កញ្ចប់ពីរមាន witness/CAS ដាច់ដោយឡែក', async fault => {
    seedItem('multi', ['MULTI001', 'MULTI002', 'MULTI003'], ['MULTI001', 'MULTI002']);
    const whole = getAt(HISTORY + '/multi'), restoring = whole.barcodes.slice(0, 2).map((b: any) => ({ ...b, isDeducted: true }));
    const trash = { ...whole, id: 'multi_trash', barcodes: restoring, count: 2, cod: 9, dod: 2, price: 11, isClosed: true,
        deletedAt: NOW - 1000, trashGeneration: 1, trashReason: 'remove', trashMode: 'local', isFromDeletion: false };
    setAt(TRASH + '/' + trash.id, trash); setAt(HISTORY + '/multi', { ...whole, barcodes: whole.barcodes.slice(2), count: 1, cod: 6, dod: 1, price: 7, barcode: 'MULTI003' });
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 3, pickupResetEpoch: 0 }); setAt(MIRROR, null);
    for (const [root, bucket] of [[DAILY, DAY], [MONTHLY, MONTH]]) setAt(root + '/' + bucket, { codDollar: 91, dodDollar: 8, totalCount: 8, ded: { [trash.id]: { at: trash.deletedAt, cod: 9, dod: 2, count: 2 } } });
    loadViewsFromServer(); const sdk: any = firebaseState.fb, transaction = sdk.runTransaction; let blocked = 0;
    sdk.runTransaction = (ref: any, updater: any) => transaction(ref, (current: any) => {
        const next = updater(current);
        if (ref.path === PICKUP + '/' + DAY && next?.restoreGuard) { blocked++; throw Object.assign(new Error('guarded server write unavailable'), { code: 'PERMISSION_DENIED' }); }
        return next;
    });
    await restore(trash.id); expect(blocked).toBe(1); expect(pickupKeys()).toEqual([]); expect(pickupJournal()[0].restorePlan.targets).toHaveLength(2); expect(revenueDay()).toEqual([100, 10, 10]);
    sdk.runTransaction = transaction; crashAndReload(); const seen: any[] = [];
    sdk.runTransaction = async (ref: any, updater: any) => {
        const result = await transaction(ref, (current: any) => {
            const next = updater(current);
            if (ref.path === PICKUP + '/' + DAY && next?.restoreGuard) {
                const guard = next.restoreGuard; seen.push(clone(guard));
                expect(Object.keys(guard)).toHaveLength(15); expect(Object.keys(guard.target)).toHaveLength(7); expect(guard.epoch).toBe(0);
                if (seen.length === 1) expect(Object.keys(next.pickedUpBarcodes)).toEqual([key('MULTI001')]);
                if (seen.length === 2 && fault === 'second-denied') throw Object.assign(new Error('server rejected changed second target'), { code: 'PERMISSION_DENIED' });
            }
            return next;
        });
        if (ref.path === PICKUP + '/' + DAY && result.committed && seen.length === 1 && fault === 'reset-between') setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: result.snapshot.val().pickupRevision + 1, pickupResetEpoch: 1 });
        if (ref.path === PICKUP + '/' + DAY && result.committed && seen.length === 2 && fault === 'second-unknown') throw Object.assign(new Error('second committed ACK unavailable'), { txOutcome: 'unknown' });
        return result;
    };
    await pickup.resumePickupIntents();
    expect(seen.map(guard => guard.target.code)).toEqual(fault === 'reset-between' ? ['MULTI001'] : ['MULTI001', 'MULTI002']);
    expect(revenueDay()).toEqual([100, 10, 10]);
    expect(pickupKeys()).toEqual(fault === 'reset-between' ? [] : fault === 'second-denied' ? [key('MULTI001')] : [key('MULTI001'), key('MULTI002')]);
    if (fault === 'complete') expect(pickupJournal()).toEqual([]);
    else { expect(pickupJournal()).toHaveLength(1); expect(getAt('zoew_restore_finalizations/' + trash.id)).toBeTruthy(); }
    if (fault === 'second-unknown' || fault === 'reset-between') {
        sdk.runTransaction = transaction; loadViewsFromServer(); await pickup.resumePickupIntents();
        expect(pickupJournal()).toEqual([]); expect(revenueDay()).toEqual([100, 10, 10]);
        expect(pickupKeys()).toEqual(fault === 'reset-between' ? [] : [key('MULTI001'), key('MULTI002')]);
    }
});

it.each(['096 000-7345', '+855 (96) 0007345', '9'.repeat(80), 'គ្មានលេខ'])('Restore guard ៖ raw phone %s ខុសពី pickup key តែទាំងពីរត្រូវរក្សា', async phone => {
    seedItem('phone_guard', ['PHONEG01', 'PHONEG02'], ['PHONEG01']); const row = getAt(HISTORY + '/phone_guard'); row.phone = phone; setAt(HISTORY + '/phone_guard', row); loadViewsFromServer();
    expect(await removeSingleBarcode('phone_guard', 'PHONEG01')).toBe('done'); await sleep(20); const trash = trashItems()[0];
    const sdk: any = firebaseState.fb, transaction = sdk.runTransaction; let observed: any = null;
    sdk.runTransaction = (ref: any, updater: any) => transaction(ref, (current: any) => { const next = updater(current); if (next?.restoreGuard) observed = clone(next.restoreGuard); return next; });
    await restore(trash.id); expect(observed?.phone).toBe(phone); expect(observed?.phoneKey).toBe(pickup.getPickupPhoneKey(getAt(HISTORY + '/' + observed.targetId)));
    expect(getAt(PICKUP + '/' + DAY + '/pickedUpBarcodes/' + key('PHONEG01'))).toBe(observed.phoneKey); expect(pickupJournal()).toEqual([]); expect(revenueDay()).toEqual([100, 10, 10]);
});

it('Restore guard រួច F អស់ ៖ normal Close និង Reset canonical record មិនយក guard ចាស់មកប្រើ', async () => {
    seedItem('canonical', ['CANON001', 'CANON002'], ['CANON001']); loadViewsFromServer();
    expect(await removeSingleBarcode('canonical', 'CANON001')).toBe('done'); await sleep(20); const trash = trashItems()[0];
    await restore(trash.id); loadViewsFromServer(); expect(getAt(PICKUP + '/' + DAY + '/restoreGuard')).toBeTruthy(); expect(getAt('zoew_restore_finalizations/' + trash.id)).toBeNull();
    const sdk: any = firebaseState.fb, transaction = sdk.runTransaction; let plainWrites = 0;
    sdk.runTransaction = (ref: any, updater: any) => transaction(ref, (current: any) => {
        const next = updater(current);
        if (ref.path === PICKUP + '/' + DAY && next !== undefined) { plainWrites++; expect(next.restoreGuard).toBeUndefined(); }
        return next;
    });
    const closed = await toggleCloseStatus('canonical'); expect(closed, JSON.stringify({ server: getAt(HISTORY), local: dataState.scanHistory, journals: pickupJournal(), toasts: uiState.toasts.map(row => row.msg) })).toBe(true); await waitForState(() => expect(pickupKeys()).toEqual([key('CANON001'), key('CANON002')])); loadViewsFromServer();
    expect(plainWrites).toBeGreaterThan(0); expect(pickupKeys()).toEqual([key('CANON001'), key('CANON002')]); expect(getAt(PICKUP + '/' + DAY + '/restoreGuard')).toBeNull();
    expect(pickup.pickupResetRecord({ ...getAt(PICKUP + '/' + DAY), restoreGuard: { stale: true } }).restoreGuard).toBeUndefined();
    expect(revenueDay()).toEqual([100, 10, 10]);
});


it('Restore targets ទទេក្រោយ lost codes ៖ exact F/K បញ្ចប់ journal ដោយ zero pickup CAS មិនបូកប្រាក់ម្ដងទៀត', async () => {
    seedItem('lost', ['LOST0001'], ['LOST0001']); loadViewsFromServer();
    expect(await removeSingleBarcode('lost', 'LOST0001')).toBe('done'); await sleep(20); const trash = trashItems()[0], token = 'restore_lost_original', targetId = 'restore_empty';
    setAt(TRASH + '/' + trash.id + '/restoreClaim', { token, targetId, claimedAt: NOW });
    const prepared = { ...getAt(TRASH + '/' + trash.id), id: targetId, barcodes: [], count: 0, cod: 0, dod: 0, price: 0,
        restoreClaimId: trash.id, restoreClaimToken: token, restoreAddedCodes: JSON.stringify(['LOST0001']) };
    for (const field of ['deletedAt', 'trashGeneration', 'trashReason', 'trashMode', 'isFromDeletion', 'restoreClaim']) delete prepared[field];
    setAt(HISTORY + '/' + targetId, prepared);
    saveRestoreClaim(trash.id, { token, targetId }); loadViewsFromServer();
    const sdk: any = firebaseState.fb, update = sdk.update, get = sdk.get; let financial = 0, blocked = true;
    sdk.update = async (ref: any, patch: any) => { await update(ref, patch); if (patch['zoew_restore_finalizations/' + trash.id]) { financial++; throw new Error('financial ACK unavailable'); } };
    sdk.get = async (ref: any) => { if (financial && blocked && (ref.path === 'zoew_restore_finalizations/' + trash.id || ref.path === 'zoew_trash_consumptions/' + trash.id)) throw new Error('proof unavailable'); return get(ref); };
    await restore(trash.id); expect(financial).toBe(1); expect(revenueDay()).toEqual([100, 10, 10]);
    expect(pickupJournal()[0].restorePlan.targets).toEqual([]); expect(getAt(HISTORY + '/' + targetId)).toBeNull(); expect(pickupKeys()).toEqual([]);
    const counter = getAt(PICKUP + '/' + DAY), money = [getAt(DAILY), getAt(MONTHLY)], transaction = sdk.runTransaction; let pickupWrites = 0;
    sdk.runTransaction = (ref: any, updater: any) => { if (ref.path === PICKUP + '/' + DAY) pickupWrites++; return transaction(ref, updater); };
    blocked = false; crashAndReload(); await pickup.resumePickupIntents();
    expect(pickupWrites).toBe(0); expect(getAt(PICKUP + '/' + DAY)).toEqual(counter); expect([getAt(DAILY), getAt(MONTHLY)]).toEqual(money); expect(financial).toBe(1);
    expect(pickupJournal()).toEqual([]); expect(getAt('zoew_restore_finalizations/' + trash.id)).toBeNull();
});

// A932 ៖ a restore writes the collected money of its closed barcodes last. A page that dies with that write unanswered leaves it to the
// next one, which sends it again: when another device has meanwhile Removed the barcode or opened it again, the money came back for good.
// The journal entry of the restore takes back the money of a barcode that nothing counts, then retires (A951).
const collectedLeaves = () => Object.entries(getAt(MIRROR) || {}).flatMap(([day, set]: [string, any]) =>
    Object.entries(set || {}).map(([leaf, value]: [string, any]) => [day, leaf, value.c, value.d])).sort();
const RC = 'M5RC001';
const rcLeaf = () => [[DAY, key(RC), 4, 1]];
const afterRestore: Record<string, (rowId: string) => void> = {
    'nothing': () => {},
    'removed it again': (rowId) => {
        const row = getAt(HISTORY + '/' + rowId), barcode = row.barcodes.find((b: any) => b.code === RC);
        setAt(HISTORY + '/' + rowId, { ...row, barcodes: row.barcodes.filter((b: any) => b.code !== RC), count: row.count - 1 });
        setAt(TRASH + '/again', { ...row, id: 'again', trashReason: 'remove', isFromDeletion: false, deletedAt: NOW, barcodes: [{ ...barcode, isDeducted: true }] });
    },
    'opened it again': (rowId) => {
        const row = getAt(HISTORY + '/' + rowId);
        row.barcodes.forEach((b: any) => { if (b.code === RC) { b.isClosed = false; delete b.closedAt; } });
        setAt(HISTORY + '/' + rowId, row);
    },
    'deleted the row': (rowId) => {
        const row = getAt(HISTORY + '/' + rowId);
        setAt(HISTORY + '/' + rowId, null);
        setAt(TRASH + '/' + rowId, { ...row, trashReason: 'delete', isFromDeletion: true, deletedAt: NOW, barcodes: row.barcodes.map((b: any) => ({ ...b, isFromDeletion: true })) });
    }
};
/** Restores a closed barcode, kills the page while the collected write is on the wire, lets `act` happen and the write land last. */
async function restoreDiesAtCollected(act: (rowId: string) => void) {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    loadViewsFromServer();
    expect(await removeSingleBarcode('rc', RC)).toBe('done');
    await sleep(20);
    expect(collectedLeaves(), 'លក្ខខណ្ឌមុន ៖ ការដកលុបចំណូល').toEqual([]);
    const sdk: any = firebaseState.fb, update = sdk.update;
    let land: null | (() => void) = null;
    sdk.update = async (ref: any, patch: any) => {
        const paths = Object.keys(patch).filter((path) => patch[path] !== null).map((path) => (ref.path ? ref.path + '/' : '') + path);
        if (!land && paths.some((path) => path.startsWith(MIRROR + '/'))) await new Promise<void>((resolve) => { land = resolve; });
        return update(ref, patch);
    };
    void restore(trashItems()[0].id);
    await waitForState(() => expect(land, 'លក្ខខណ្ឌមុន ៖ ការសរសេរចំណូលនៅតាមផ្លូវ').not.toBeNull(), { timeout: 3000 });
    const [entry] = pickupJournal();
    expect(entry).toMatchObject({ protocol: 3, stage: 'started', item: 'rc' });
    expect(serverBarcode('rc', RC).isClosed, 'លក្ខខណ្ឌមុន ៖ ស្តាររួច').toBe(true);
    act('rc');
    firebaseState.authGeneration++;
    land!();
    await sleep(20);
    sdk.update = update;
    expect(collectedLeaves(), 'លក្ខខណ្ឌមុន ៖ ការសរសេរយឺតដាក់ចំណូលចុះ').toEqual(rcLeaf());
    return { entry, sdk, update };
}

it.each([['nothing', rcLeaf()], ['removed it again', []], ['opened it again', []], ['deleted the row', rcLeaf()]] as const)('A932 restore restart ៖ another device: %s · the collected write landed last ➜ the money follows the barcode', async (what, leaves) => {
    const { sdk, update } = await restoreDiesAtCollected(afterRestore[what]);
    crashAndReload();
    await resumeDoors();
    expect(collectedLeaves()).toEqual(leaves);
    expect(pickupJournal(), 'គ្មានអ្វីនៅរង់ចាំ').toEqual([]);
    let writes = 0;
    sdk.update = async (ref: any, patch: any) => { if (JSON.stringify([ref.path, Object.keys(patch)]).includes(MIRROR)) writes++; return update(ref, patch); };
    crashAndReload();
    await resumeDoors();
    expect(writes, 'ជុំក្រោយ ⛔ មិនសរសេរម្តងទៀត').toBe(0);
    expect(collectedLeaves()).toEqual(leaves);
});

it('A932 restore restart ៖ this device has not seen the late entry yet ➜ taken back all the same', async () => {
    await restoreDiesAtCollected(afterRestore['removed it again']);
    crashAndReload();
    dataState.dailyCollectedData = {};
    await resumeDoors();
    expect(collectedLeaves()).toEqual([]);
    expect(pickupJournal()).toEqual([]);
});

// A951 ៖ a restore cut off by a dead page left its journal entry waiting for ever: the proof wants the barcode exactly as the restore left it.
// Another device that opened, Deleted, Removed or cleaned it, or edited the phone ➜ «⏳ ការផ្ទៀងទិន្នន័យ ៖ 1 រង់ចាំ · 1 ត្រូវពិនិត្យ» never went away,
// «យករួច» missed the parcel, and every change in the shop read the whole list and bin again. A restore cut before it had a plan never finished either.
const restoredRow = (rowId: string, change: (row: any, barcode: any) => void) => {
    const row = getAt(HISTORY + '/' + rowId);
    change(row, row.barcodes.find((b: any) => b.code === RC));
    setAt(HISTORY + '/' + rowId, row);
};
const movedToTrash = (rowId: string, reason: string) => {
    const row = getAt(HISTORY + '/' + rowId);
    setAt(HISTORY + '/' + rowId, null);
    setAt(TRASH + '/' + rowId, { ...row, trashReason: reason, isFromDeletion: true, deletedAt: NOW, barcodes: row.barcodes.map((b: any) => ({ ...b, isFromDeletion: true })) });
};
const sourceId = () => trashItems().find((item) => item.trashReason === 'remove')!.id;
/** Restores a closed barcode whose page dies at `point`: the claim, the final write (kept from the server), the pick-up count or the money picked up. */
async function restoreDiesAt(point: 'claim' | 'final' | 'count' | 'money') {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    loadViewsFromServer();
    expect(await removeSingleBarcode('rc', RC)).toBe('done');
    await sleep(20);
    const id = sourceId(), sdk: any = firebaseState.fb, plain = { update: sdk.update, runTransaction: sdk.runTransaction };
    let died = false, bury = (_answer?: any) => {};
    const die = () => { died = true; return new Promise((resolve) => { bury = resolve; }); };
    sdk.update = (ref: any, patch: any) => point === 'final' && patch['zoew_restore_finalizations/' + id]
        || point === 'money' && ref.path === MIRROR && getAt('zoew_restore_finalizations/' + id) ? die() : plain.update(ref, patch);
    sdk.runTransaction = (ref: any, updater: any, options: any) => point === 'claim' && ref.path === TRASH + '/' + id
        || point === 'count' && ref.path === PICKUP + '/' + DAY && getAt('zoew_restore_finalizations/' + id) ? die() : plain.runTransaction(ref, updater, options);
    void restore(id);
    await waitForState(() => expect(died, 'លក្ខខណ្ឌមុន ៖ ទំព័រស្លាប់នៅ ' + point).toBe(true), { timeout: 3000 });
    Object.assign(sdk, plain);
    const [entry] = pickupJournal();
    expect(entry).toMatchObject({ protocol: 3, stage: 'started', item: 'rc' });
    expect(!!entry.restorePlan).toBe(point !== 'claim');
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key មិនទាន់ត្រឡប់').toEqual(point === 'money' ? [key(RC)] : []);
    return { entry, id, bury: () => bury({ committed: false }) };
}

const deathThen: Record<string, { act: (rowId: string) => void; keys: string[]; leaves: any[]; phone?: string }> = {
    'opened it': { act: afterRestore['opened it again'], keys: [], leaves: [] },
    'opened and closed it': { act: (rowId) => restoredRow(rowId, (_row, barcode) => { barcode.closedAt = NOW + 5; }), keys: [key(RC)], leaves: rcLeaf() },
    'Removed it': { act: afterRestore['removed it again'], keys: [], leaves: [] },
    'Deleted the row': { act: (rowId) => movedToTrash(rowId, 'delete'), keys: [key(RC)], leaves: rcLeaf() },
    'cleaned it': { act: (rowId) => movedToTrash(rowId, 'pickup'), keys: [key(RC)], leaves: rcLeaf() },
    'edited the phone': { act: (rowId) => restoredRow(rowId, (row) => { row.phone = '0112233445'; }), keys: [key(RC)], leaves: rcLeaf(), phone: '0112233445' },
    'did a Reset': { act: () => setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 9, pickupResetEpoch: 1 }), keys: [], leaves: rcLeaf() },
    'did a Reset and Deleted the row': { act: (rowId) => { movedToTrash(rowId, 'delete'); setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 9, pickupResetEpoch: 1 }); }, keys: [], leaves: rcLeaf() }
};
it.each(Object.keys(deathThen))('⛔ A951 restore restart ៖ the page died before «យករួច» was written, another device %s ➜ the count is right and nothing waits', async (what) => {
    const { act, keys, leaves, phone } = deathThen[what];
    const { id } = await restoreDiesAt('count');
    act('rc');
    const money = [getAt(DAILY), getAt(MONTHLY)];
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys()).toEqual(keys);
    expect(pickupCount()).toBe(keys.length);
    expect(getAt(PICKUP + '/' + DAY).pickedUpPhones ?? null, 'អតិថិជនតាមលេខបច្ចុប្បន្ន').toEqual(keys.length ? { [phone || PHONE]: 1 } : null);
    expect(collectedLeaves()).toEqual(leaves);
    expect(pickupJournal(), 'គ្មានអ្វីនៅរង់ចាំ').toEqual([]);
    expect(getAt('zoew_restore_finalizations/' + id)).toBeNull();
    expect([getAt(DAILY), getAt(MONTHLY)], 'ប្រាក់ថ្ងៃ និងខែមិនប៉ះ').toEqual(money);
});

it('⛔ A951 restore restart ៖ the barcode is found nowhere (another device is moving it) ➜ waits · comes back in the bin ➜ counted', async () => {
    await restoreDiesAt('count');
    const row = getAt(HISTORY + '/rc');
    setAt(HISTORY + '/rc', null);
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal().map((e: any) => e.hold)).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
    setAt(TRASH + '/rc', { ...row, trashReason: 'delete', isFromDeletion: true, deletedAt: NOW });
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys()).toEqual([key(RC)]);
    expect(pickupJournal()).toEqual([]);
});

const scannedAgain = () => {
    const old = getAt(HISTORY + '/rc') || getAt(TRASH + '/rc'), barcode = old.barcodes.find((b: any) => b.code === RC);
    setAt(HISTORY + '/new', { ...old, id: 'new', count: 1, isClosed: true, barcodes: [{ ...barcode, createdAt: NOW + 1, closedAt: NOW + 2, scanIntent: 'scan_' + 'b'.repeat(32) }] });
};
const purged = () => { setAt(HISTORY + '/rc', null); setAt('zoew_barcode_registry/' + key(RC), null); };
it.each([
    ['nowhere, still registered (on its way)', () => setAt(HISTORY + '/rc', null), 1],
    ['nowhere, no longer registered (purged from the bin)', purged, 0],
    ['as a new parcel only (purged, then scanned again)', () => { scannedAgain(); setAt(HISTORY + '/rc', null); }, 0],
    ['twice, as a new parcel and in the bin', () => { scannedAgain(); movedToTrash('rc', 'delete'); }, 1]
] as const)('A951 restore restart ៖ the barcode is found %s ➜ never counted by guess · journal %#', async (_what, act, held) => {
    await restoreDiesAt('count');
    act();
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal()).toHaveLength(held);
    expect(pickupKeys()).toEqual([]);
});

it.each(['nobody touched it', 'the same device restored it again', 'another device restored it', 'the bin was emptied', 'a Reset followed'] as const)('⛔ A951 restore restart ៖ the page died at the claim, %s ➜ nothing waits', async (what) => {
    const { entry, id } = await restoreDiesAt('claim');
    crashAndReload();
    if (what === 'another device restored it') { saveRestoreClaim(id, null); firebaseState.auth = { currentUser: { uid: 'other-phone' } } as any; acceptFixtureSession(); }
    if (what.endsWith('restored it again') || what.endsWith('device restored it')) await restore(id);
    if (what === 'another device restored it') { firebaseState.auth = { currentUser: { uid: 'm5-pickup' } } as any; acceptFixtureSession(); }
    if (what === 'the bin was emptied') { setAt(TRASH + '/' + id, null); setAt('zoew_barcode_registry/' + key(RC), null); }
    if (what === 'a Reset followed') setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 9, pickupResetEpoch: 1 });
    const restored = what.endsWith('restored it again') || what.endsWith('device restored it');
    expect(pickupJournal().map((e: any) => e.id), 'លក្ខខណ្ឌមុន ៖ មានតែការងារចាស់').toEqual([entry.id]);
    const before = [getAt(PICKUP + '/' + DAY), getAt(MIRROR), getAt(DAILY), getAt(MONTHLY)];
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(restored ? [key(RC)] : []);
    expect([getAt(PICKUP + '/' + DAY), getAt(MIRROR), getAt(DAILY), getAt(MONTHLY)], 'ការងារដែលមិនដល់ទីបញ្ចប់ ⛔ មិនសរសេរអ្វីទេ').toEqual(before);
});

it('A951 restore restart ៖ the page died at the claim but the parcel is back and nothing counted it ➜ still waits, never guessed', async () => {
    const { id } = await restoreDiesAt('claim');
    const source = getAt(TRASH + '/' + id), row = getAt(HISTORY + '/rc');
    setAt(TRASH + '/' + id, null);
    setAt(HISTORY + '/rc', { ...row, count: row.count + 1, barcodes: [...row.barcodes, { ...source.barcodes[0], isDeducted: false }] });
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal().map((e: any) => e.hold)).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
});

it('⛔ A951 restore restart ៖ the final write never reached the server ➜ waits while it can still arrive · done again by hand ➜ nothing waits', async () => {
    const { entry, id } = await restoreDiesAt('final');
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal().map((e: any) => [e.id, e.hold])).toEqual([[entry.id, 'recovery-pending']]);
    expect(getAt(TRASH + '/' + id), 'កញ្ចប់នៅធុងសំរាម').toBeTruthy();
    await restore(id);
    expect(getAt(TRASH + '/' + id)).toBeNull();
    expect(pickupKeys()).toEqual([key(RC)]);
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([key(RC)]);
    expect(pickupCount()).toBe(1);
    expect(collectedLeaves()).toEqual(rcLeaf());
    expect(revenueDay()).toEqual([100, 10, 10]);
});

it.each([['gone', undefined], ['somebody else’s', { token: 'other' }], ['for another row', { targetId: 'other' }]] as const)('A951 restore restart ៖ the final write never reached the server and the claim is %s ➜ it never can ➜ nothing waits', async (_what, claim) => {
    const { id } = await restoreDiesAt('final');
    const source = getAt(TRASH + '/' + id), row = getAt(HISTORY + '/rc');
    setAt(TRASH + '/' + id, { ...source, restoreClaim: claim && { ...source.restoreClaim, ...claim } });
    row.barcodes = row.barcodes.filter((b: any) => b.code !== RC);
    for (const field of ['restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes']) delete row[field];
    setAt(HISTORY + '/rc', { ...row, count: row.barcodes.length });
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(collectedLeaves()).toEqual([]);
});

it.each([['a minute before', -60000, true, 1], ['past', 60000, true, 0], ['past (says an unverified clock)', 60000, false, 1]] as const)('A951 restore restart ៖ the final write never reached the server, %s the time an unsent write may still be sent ➜ journal %#', async (_when, offset, clock, held) => {
    const { id } = await restoreDiesAt('final');
    vi.setSystemTime(new Date(NOW + NATIVE_RECEIPT_RETENTION_MS + offset));
    try {
        crashAndReload();
        firebaseState.serverClockTrusted = clock;
        await resumeDoors();
        expect(pickupJournal()).toHaveLength(held);
        expect(pickupKeys()).toEqual([]);
        expect(getAt(TRASH + '/' + id), 'កញ្ចប់នៅធុងសំរាម អាចស្តារម្តងទៀត').toBeTruthy();
    } finally { vi.setSystemTime(new Date(NOW)); }
});

it('A951 restore restart ៖ a receipt that is not this restore’s, and nothing owed ➜ nothing waits, the receipt is left alone', async () => {
    const { id } = await restoreDiesAt('count');
    const foreign = { ...getAt('zoew_restore_finalizations/' + id), finalizedAt: NOW + 1 };
    setAt('zoew_restore_finalizations/' + id, foreign);
    afterRestore['removed it again']('rc');
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(getAt('zoew_restore_finalizations/' + id)).toEqual(foreign);
});

it('⛔ A951 restore restart ៖ another device opens the barcode between the look and the write ➜ not counted', async () => {
    await restoreDiesAt('count');
    movedToTrash('rc', 'delete');
    crashAndReload();
    const sdk: any = firebaseState.fb, run = sdk.runTransaction;
    let raced = 0;
    sdk.runTransaction = (ref: any, updater: any, options: any) => {
        if (ref.path === PICKUP + '/' + DAY && !raced++) {
            const row = getAt(TRASH + '/rc'), day = getAt(PICKUP + '/' + DAY);
            row.barcodes.forEach((b: any) => { if (b.code === RC) { b.isClosed = false; delete b.closedAt; } });
            setAt(TRASH + '/rc', row);
            setAt(PICKUP + '/' + DAY, { ...day, pickupRevision: day.pickupRevision + 1 });
        }
        return run(ref, updater, options);
    };
    await resumeDoors();
    expect(raced).toBe(1);
    expect(pickupKeys()).toEqual([]);
    expect(pickupJournal().map((e: any) => e.hold)).toEqual(['version-conflict']);
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys()).toEqual([]);
    expect(pickupJournal()).toEqual([]);
});

it('A951 restore restart ៖ another operation starts on the row just before the count is written ➜ waits for it, then counted', async () => {
    await restoreDiesAt('count');
    crashAndReload();
    const sdk: any = firebaseState.fb, get = sdk.get;
    let looks = 0;
    sdk.get = async (ref: any) => {
        if (ref.path === HISTORY && ++looks === 3) restoredRow('rc', (row) => { row.scanPending = { token: 'another' }; });
        return get(ref);
    };
    await pickup.resumePickupIntents();
    expect(looks).toBe(3);
    expect(pickupKeys()).toEqual([]);
    expect(pickupJournal().map((e: any) => e.hold)).toEqual(['recovery-pending']);
    restoredRow('rc', (row) => { delete row.scanPending; });
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys()).toEqual([key(RC)]);
    expect(pickupJournal()).toEqual([]);
});

it('A951 restore restart ៖ the money write is refused ➜ waits · the parcel is counted once, never a second time', async () => {
    await restoreDiesAt('count');
    movedToTrash('rc', 'delete');
    crashAndReload();
    const sdk: any = firebaseState.fb, update = sdk.update;
    sdk.update = (ref: any, patch: any) => JSON.stringify([ref.path, Object.keys(patch)]).includes(MIRROR) ? Promise.reject(Object.assign(new Error('refused'), { code: 'PERMISSION_DENIED' })) : update(ref, patch);
    await resumeDoors();
    expect(pickupKeys()).toEqual([key(RC)]);
    expect(pickupJournal()).toHaveLength(1);
    sdk.update = update;
    const day = getAt(PICKUP + '/' + DAY);
    setAt(PICKUP + '/' + DAY, { ...day, packagesPickedUp: 0, pickedUpPhones: null, pickedUpBarcodes: null, pickupRevision: day.pickupRevision + 1 });
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys()).toEqual([]);
    expect(collectedLeaves()).toEqual(rcLeaf());
    expect(pickupJournal()).toEqual([]);
});

it('A951 restore restart ៖ a damaged day record ➜ waits, untouched · repaired ➜ counted', async () => {
    await restoreDiesAt('count');
    movedToTrash('rc', 'delete');
    const day = getAt(PICKUP + '/' + DAY), damaged = { ...day, pickedUpPhones: ['x'] };
    setAt(PICKUP + '/' + DAY, damaged);
    crashAndReload();
    await resumeDoors();
    expect(getAt(PICKUP + '/' + DAY)).toEqual(damaged);
    expect(pickupJournal().map((e: any) => e.hold)).toEqual(['recovery-pending']);
    setAt(PICKUP + '/' + DAY, day);
    crashAndReload();
    await resumeDoors();
    expect(pickupKeys()).toEqual([key(RC)]);
    expect(pickupJournal()).toEqual([]);
});

it('A951 restore restart ៖ the server refuses the count ➜ kept, and not sent again at every change', async () => {
    firebaseState.db = { ...DB } as any;   // writes on one connection wait for each other ➜ away from those that other tests left open
    const { bury } = await restoreDiesAt('count');
    movedToTrash('rc', 'delete');
    crashAndReload();
    bury();
    await sleep(5);
    const sdk: any = firebaseState.fb, run = sdk.runTransaction;
    let sent = 0;
    sdk.runTransaction = (ref: any, updater: any, options: any) => {
        if (ref.path !== PICKUP + '/' + DAY) return run(ref, updater, options);
        sent++;
        return Promise.reject(Object.assign(new Error('refused'), { code: 'PERMISSION_DENIED' }));
    };
    for (let round = 0; round < cleanup.CLEANUP_LEDGER_RETRY_MAX + 3; round++) await pickup.resumePickupIntents();
    expect(sent).toBe(cleanup.CLEANUP_LEDGER_RETRY_MAX);
    expect(pickupJournal()).toHaveLength(1);
    sdk.runTransaction = run;
    vi.setSystemTime(new Date(NOW + pickup.PICKUP_COMMIT_REFUSED_RETRY_MS + 1000));
    try {
        await pickup.resumePickupIntents();
        expect(pickupKeys()).toEqual([key(RC)]);
        expect(pickupJournal()).toEqual([]);
    } finally { vi.setSystemTime(new Date(NOW)); }
});

it.each([['the registry', (path: string) => path.startsWith('zoew_barcode_registry/'), 1], ['the day', (path: string) => path === PICKUP + '/' + DAY, 2], ['the money', (path: string) => path === HISTORY + '/rc', 1]] as const)('⛔ A951 restore restart ៖ the shop is switched while %s is read ➜ nothing more is written, the entry stays', async (what, watched, nth) => {
    await restoreDiesAt('count');
    if (what === 'the registry') setAt(HISTORY + '/rc', null);
    else movedToTrash('rc', 'delete');
    crashAndReload();
    const sdk: any = firebaseState.fb, get = sdk.get;
    let reads = 0, before: any = null;
    sdk.get = async (ref: any) => {
        const value = await get(ref);
        if (watched(ref.path) && ++reads === nth) { firebaseState.authGeneration++; before = clone(lab.store); }
        return value;
    };
    await pickup.resumePickupIntents();
    expect(reads, 'លក្ខខណ្ឌមុន ៖ បានអាន').toBeGreaterThanOrEqual(nth);
    expect(lab.store).toEqual(before);
    expect(pickupJournal()).toHaveLength(1);
});

// A992 ៖ the restore landed and was counted, the line went at the money picked up. Its write arrives after another device Removed the barcode again
// and deleted it for good ➜ money of a parcel that exists nowhere. The journal of the restore still names the parcel ➜ not counted = its money goes too.
const goneForGoodMoneyLate = () => {
    for (const root of [HISTORY, TRASH]) Object.entries(getAt(root) || {}).filter(([, item]: [string, any]) => item.barcodes.some((b: any) => b.code === RC)).forEach(([rowId]) => setAt(root + '/' + rowId, null));
    setAt('zoew_barcode_registry/' + key(RC), null);
    setAt(MIRROR + '/' + DAY + '/' + key(RC), { c: 4, d: 1 });
};
const removedAgain = () => {
    afterRestore['removed it again']('rc');
    const day = getAt(PICKUP + '/' + DAY);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: day.pickupRevision + 1, pickupResetEpoch: day.pickupResetEpoch });
};
it.each([
    ['Removed it again and deleted it for good', removedAgain, [], []],
    ['deleted it for good while it was counted (picked up)', () => {}, [key(RC)], rcLeaf()],
    ['did a Reset and deleted it for good (a Reset never touches the money)', () => setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 9, pickupResetEpoch: 1 }), [], rcLeaf()]
] as const)('A992 restore restart ៖ the page died before the money was written, another device %s, the money arrives after that ➜ count and money are right, nothing waits', async (_what, act, keys, leaves) => {
    const { id } = await restoreDiesAt('money');
    expect(collectedLeaves(), 'លក្ខខណ្ឌមុន ៖ លុយមិនទាន់ដល់ server').toEqual([]);
    act();
    goneForGoodMoneyLate();
    crashAndReload();
    await resumeDoors();
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([keys, leaves, []]);
    expect(getAt('zoew_restore_finalizations/' + id)).toBeNull();
});
it('A992 restore restart ៖ the server refuses to take that money away ➜ the journal waits, the next pass finishes', async () => {
    const { id } = await restoreDiesAt('money');
    removedAgain();
    goneForGoodMoneyLate();
    crashAndReload();
    const sdk: any = firebaseState.fb, update = sdk.update;
    sdk.update = (ref: any, patch: any) => ref.path === MIRROR ? Promise.reject(Object.assign(new Error('refused'), { code: 'PERMISSION_DENIED' })) : update(ref, patch);
    await resumeDoors();
    expect([collectedLeaves(), pickupJournal().map((e: any) => e.collectedTries)]).toEqual([rcLeaf(), [1]]);
    expect(getAt('zoew_restore_finalizations/' + id), 'ភស្តុតាងនៅ រហូតចប់').toBeTruthy();
    sdk.update = update;
    crashAndReload();
    await resumeDoors();
    expect([collectedLeaves(), pickupJournal()]).toEqual([[], []]);
    expect(getAt('zoew_restore_finalizations/' + id)).toBeNull();
});

// A993 ៖ a restore from the bin whose money had stayed counted (Deleted «លុប», or cleaned after the pick-up) kept no journal. It moves the money picked up to today;
// that write can arrive after the page died, when another device already worked on the parcel ➜ the money of a parcel that is open, Removed or gone. The journal now
// holds the parcel until its money agrees with the truth ⛔ and never counts it: whether «យករួច» has the parcel is not this restore's to decide.
let barrenDay = false;
afterEach(() => { barrenDay = false; });
async function keptRestoreDiesAt(point: 'claim' | 'final' | 'money', reason: 'delete' | 'pickup' = 'delete', born?: number) {
    seedItem('rc', [RC, 'M5RC002'], [RC], born);
    if (barrenDay) setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 4, pickupResetEpoch: 1 });
    loadViewsFromServer();
    expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    setAt(TRASH + '/rc', { ...getAt(TRASH + '/rc'), trashReason: reason });
    expect([pickupKeys(), collectedLeaves()], 'លក្ខខណ្ឌមុន ៖ ការលុបរក្សាលុយ និងចំនួន').toEqual([barrenDay ? [] : [key(RC)], rcLeaf()]);
    const sdk: any = firebaseState.fb, plain = { update: sdk.update, runTransaction: sdk.runTransaction };
    let late: any = null, died = false;
    const die = (patch?: any) => { died = true; late = patch; return new Promise(() => {}); };
    sdk.update = (ref: any, patch: any) => point === 'final' && patch['zoew_restore_finalizations/rc']
        || point === 'money' && ref.path === MIRROR && getAt('zoew_restore_finalizations/rc') ? die(patch) : plain.update(ref, patch);
    sdk.runTransaction = (ref: any, updater: any, options: any) => point === 'claim' && ref.path === TRASH + '/rc' ? die() : plain.runTransaction(ref, updater, options);
    void restore('rc');
    await waitForState(() => expect(died, 'លក្ខខណ្ឌមុន ៖ ទំព័រស្លាប់ត្រង់ ' + point).toBe(true), { timeout: 3000 });
    Object.assign(sdk, plain);
    return { land: () => plain.update(point === 'final' ? {} : { path: MIRROR }, late) };
}
const nobodyCounts = () => {
    const day = getAt(PICKUP + '/' + DAY);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: (day.pickupRevision || 0) + 1, pickupResetEpoch: day.pickupResetEpoch || 0 });
};
const resetDay = () => setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 9, pickupResetEpoch: 1 });
const goneForGood = () => {
    for (const root of [HISTORY, TRASH]) Object.entries(getAt(root) || {}).filter(([, item]: [string, any]) => item.barcodes.some((b: any) => b.code === RC)).forEach(([rowId]) => setAt(root + '/' + rowId, null));
    setAt('zoew_barcode_registry/' + key(RC), null);
};
const keptThen: Record<string, { act: () => void; keys: string[]; leaves: any[] }> = {
    'did nothing': { act: () => {}, keys: [key(RC)], leaves: rcLeaf() },
    'opened it': { act: () => { afterRestore['opened it again']('rc'); nobodyCounts(); }, keys: [], leaves: [] },
    'Removed it': { act: () => { afterRestore['removed it again']('rc'); nobodyCounts(); }, keys: [], leaves: [] },
    'Removed it and deleted it for good': { act: () => { afterRestore['removed it again']('rc'); nobodyCounts(); goneForGood(); }, keys: [], leaves: [] },
    'Deleted the row again': { act: () => movedToTrash('rc', 'delete'), keys: [key(RC)], leaves: rcLeaf() },
    'Deleted the row again and for good (its money stays counted)': { act: () => { movedToTrash('rc', 'delete'); goneForGood(); }, keys: [key(RC)], leaves: rcLeaf() },
    'did a Reset': { act: resetDay, keys: [], leaves: rcLeaf() },
    'did a Reset, then opened it': { act: () => { resetDay(); afterRestore['opened it again']('rc'); }, keys: [], leaves: [] },
    'did a Reset, then Deleted it for good': { act: () => { resetDay(); movedToTrash('rc', 'delete'); goneForGood(); }, keys: [], leaves: rcLeaf() }
};
it.each(['delete', 'pickup'].flatMap((reason) => Object.keys(keptThen).map((what) => [reason, what] as const)))('A993 restore from the bin (%s) ៖ the page died while the money was on its way, another device %s, the money lands last ➜ right, nothing waits', async (reason, what) => {
    const { act, keys, leaves } = keptThen[what];
    const { land } = await keptRestoreDiesAt('money', reason as any);
    act();
    setAt(MIRROR, null);
    await land();
    expect(collectedLeaves(), 'លក្ខខណ្ឌមុន ៖ លុយមកដល់ក្រោយគេ').toEqual(rcLeaf());
    crashAndReload();
    const money = [getAt(DAILY), getAt(MONTHLY)];
    await resumeDoors();
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([keys, leaves, []]);
    expect([getAt(DAILY), getAt(MONTHLY)], 'ប្រាក់ថ្ងៃ និងខែមិនប៉ះ').toEqual(money);
    expect(getAt('zoew_restore_finalizations/rc')).toBeNull();
});
it.each([
    ['all goes well', false],
    ['the page dies at the money, another device Deletes the parcel for good', true]
] as const)('⛔ A993 restore from the bin ៖ «យករួច» did not have the parcel (a Reset before), %s ➜ never counted by the restore, and its money is not taken by guess', async (_what, dies) => {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: 4, pickupResetEpoch: 1 });
    loadViewsFromServer();
    expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    const sdk: any = firebaseState.fb, update = sdk.update;
    let died = false;
    sdk.update = (ref: any, patch: any) => dies && ref.path === MIRROR && getAt('zoew_restore_finalizations/rc') ? (died = true, new Promise(() => {})) : update(ref, patch);
    const done = restore('rc');
    if (dies) await waitForState(() => expect(died).toBe(true), { timeout: 3000 });
    else await done;
    sdk.update = update;
    if (dies) { movedToTrash('rc', 'delete'); goneForGood(); }
    crashAndReload();
    await resumeDoors();
    expect(getAt(PICKUP + '/' + DAY)).toEqual({ packagesPickedUp: 0, pickupRevision: 4, pickupResetEpoch: 1 });
    expect([collectedLeaves(), pickupJournal()]).toEqual([rcLeaf(), []]);
});
it('A993 restore from the bin ៖ all goes well ➜ money on the day of the restore, count untouched, no journal and no receipt left', async () => {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    loadViewsFromServer();
    expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    await restore('rc');
    expect([pickupKeys(), pickupCount(), collectedLeaves(), pickupJournal()]).toEqual([[key(RC)], 1, rcLeaf(), []]);
    expect(serverBarcode('rc', RC)).toMatchObject({ isClosed: true, closedAt: NOW });
    expect(getAt('zoew_restore_finalizations/rc')).toBeNull();
    expect(uiState.toasts.at(-1)?.msg).toContain('✅');
});
it.each([false, true])('A993 restore from the bin ៖ the page died at the claim (a Reset after the pick-up: %s) ➜ nothing is owed, nothing waits, nothing is written', async (reset) => {
    barrenDay = reset;
    await keptRestoreDiesAt('claim');
    expect(pickupJournal(), 'លក្ខខណ្ឌមុន').toHaveLength(1);
    crashAndReload();
    const before = [getAt(PICKUP), getAt(MIRROR), getAt(DAILY), getAt(MONTHLY)];
    await resumeDoors();
    expect(pickupJournal()).toEqual([]);
    expect([getAt(PICKUP), getAt(MIRROR), getAt(DAILY), getAt(MONTHLY)]).toEqual(before);
    expect(getAt(TRASH + '/rc'), 'កញ្ចប់នៅធុងសំរាម អាចស្តារម្តងទៀត').toBeTruthy();
});
const YESTERDAY = getZoneDateKey(NOW - 24 * H, 0), SCANNED_BEFORE = NOW - 27 * H;
const pickedUpYesterday = () => setAt(MIRROR, { [YESTERDAY]: { [key(RC)]: { c: 4, d: 1 } } });
it.each([false, true])('A993 restore from the bin ៖ the page died at the last write (a Reset after the pick-up: %s) ➜ it can still arrive, so the money waits · it arrives ➜ the money moves to the day of the restore, nothing waits', async (reset) => {
    barrenDay = reset;
    const { land } = await keptRestoreDiesAt('final', 'delete', SCANNED_BEFORE);
    pickedUpYesterday();
    crashAndReload();
    const day = getAt(PICKUP);
    await resumeDoors();
    expect([pickupJournal().map((e: any) => e.hold), collectedLeaves()]).toEqual([['recovery-pending'], [[YESTERDAY, key(RC), 4, 1]]]);
    await land();
    expect(serverBarcode('rc', RC)).toMatchObject({ isClosed: true, closedAt: NOW });
    crashAndReload();
    await resumeDoors();
    expect([getAt(PICKUP), collectedLeaves(), pickupJournal()]).toEqual([day, rcLeaf(), []]);
    expect(getAt('zoew_restore_finalizations/rc')).toBeNull();
});
it('A993 restore from the bin ៖ the last write never arrives, two days pass ➜ nothing waits, nothing is written', async () => {
    barrenDay = true;
    await keptRestoreDiesAt('final', 'delete', SCANNED_BEFORE);
    pickedUpYesterday();
    crashAndReload();
    const day = getAt(PICKUP);
    vi.setSystemTime(new Date(NOW + NATIVE_RECEIPT_RETENTION_MS + 1000));
    try {
        await resumeDoors();
        expect([getAt(PICKUP), collectedLeaves(), pickupJournal()]).toEqual([day, [[YESTERDAY, key(RC), 4, 1]], []]);
    } finally { vi.setSystemTime(new Date(NOW)); }
});
it('A993 restore from the bin ៖ the page died at the last write, restored again by hand ➜ one parcel, its money once on the day of the restore, nothing waits', async () => {
    await keptRestoreDiesAt('final', 'delete', SCANNED_BEFORE);
    pickedUpYesterday();
    crashAndReload();
    await resumeDoors();
    await restore('rc');
    crashAndReload();
    await resumeDoors();
    expect(serverBarcode('rc', RC)).toMatchObject({ isClosed: true });
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([[key(RC)], rcLeaf(), []]);
});
it.each([
    ['the pick-up count cannot be read', () => { const sdk: any = firebaseState.fb, get = sdk.get; sdk.get = (ref: any) => ref.path === PICKUP + '/' + DAY ? Promise.reject(new Error('offline')) : get(ref); }],
    ['the journal takes no more', () => { vi.spyOn(storageAdapter, 'safeStoreSet').mockImplementation(((store: any, name: string, value: string) => { if (String(name).startsWith(pickup.PICKUP_JOURNAL_V2_PREFIX)) return false; store.setItem(name, value); return true; }) as any); }],
    ['the barcode has no birth (an old row)', () => { const row = getAt(TRASH + '/rc'); row.barcodes.forEach((b: any) => { delete b.createdAt; }); setAt(TRASH + '/rc', row); }]
] as const)('⛔ A993 restore from the bin ៖ %s ➜ the parcel still comes back, as before the journal', async (_what, spoil) => {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    loadViewsFromServer();
    expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    spoil();
    await restore('rc');
    vi.restoreAllMocks();
    expect(serverBarcode('rc', RC)).toMatchObject({ isClosed: true });
    expect(uiState.toasts.map((toast: any) => toast.msg).filter((msg: string) => msg.includes('សាកម្តងទៀត')), 'ស្តារបានហើយ ⛔ មិនប្រាប់ឲ្យសាកម្តងទៀត').toEqual([]);
    expect(uiState.toasts.at(-1)?.msg).toContain('✅');
    expect(getAt(TRASH + '/rc')).toBeNull();
    expect(collectedLeaves()).toEqual(rcLeaf());
    expect(pickup.pickupIntentsLive.size, 'គ្មានការងារជាប់ដៃទំព័រ').toBe(0);
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal()).toEqual([]);
});
it.each(['delete', 'remove'] as const)('A993 restore of an open parcel (%s) ៖ never writes the money picked up ➜ a late write cannot take what another device just counted', async (how) => {
    seedItem('rc', [RC, 'M5RC002'], []);
    loadViewsFromServer();
    if (how === 'delete') expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    else expect(await removeSingleBarcode('rc', RC)).toBe('done');
    await sleep(20);
    const sdk: any = firebaseState.fb, update = sdk.update;
    let writes = 0;
    sdk.update = (ref: any, patch: any) => { if (JSON.stringify([ref.path, Object.keys(patch)]).includes(MIRROR)) writes++; return update(ref, patch); };
    await restore(trashItems()[0].id);
    expect(serverBarcode('rc', RC)).toMatchObject({ isClosed: false });
    expect([writes, pickupJournal()]).toEqual([0, []]);
});
it('⛔ A993 restore restart ៖ another device is moving the parcel (found nowhere) ➜ the money waits · it comes back open ➜ taken back', async () => {
    const { land } = await keptRestoreDiesAt('money');
    const row = getAt(HISTORY + '/rc');
    setAt(HISTORY + '/rc', null);
    await land();
    crashAndReload();
    await resumeDoors();
    expect([pickupJournal().map((e: any) => e.hold), collectedLeaves()]).toEqual([['recovery-pending'], rcLeaf()]);
    row.barcodes.forEach((b: any) => { if (b.code === RC) { b.isClosed = false; delete b.closedAt; } });
    setAt(HISTORY + '/rc', row);
    nobodyCounts();
    crashAndReload();
    await resumeDoors();
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([[], [], []]);
});
it('A993 restore from the bin ៖ the money write is refused by the network ➜ said so, the restore waits for it and finishes by itself', async () => {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    loadViewsFromServer();
    expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    setAt(MIRROR, null);
    const sdk: any = firebaseState.fb, plain = { update: sdk.update, runTransaction: sdk.runTransaction };
    sdk.update = (ref: any, patch: any) => ref.path === MIRROR ? Promise.reject(new Error('disconnected')) : plain.update(ref, patch);
    sdk.runTransaction = (ref: any, updater: any, options: any) => String(ref.path).startsWith(MIRROR) ? Promise.reject(new Error('disconnected')) : plain.runTransaction(ref, updater, options);
    await restore('rc');
    Object.assign(sdk, plain);
    expect([uiState.toasts.at(-1)?.msg.slice(0, 1), pickupJournal().length, collectedLeaves()]).toEqual(['⏳', 1, []]);
    crashAndReload();
    await resumeDoors();
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([[key(RC)], rcLeaf(), []]);
    expect(getAt('zoew_restore_finalizations/rc')).toBeNull();
});
const nextDayAgain = () => {
    const row = getAt(HISTORY + '/rc'), next = getZoneDateKey(NOW + 20 * H, 0), source = Object.keys(getAt('zoew_trash_consumptions'))[0];
    row.barcodes.forEach((b: any) => { if (b.code === RC) b.closedAt = NOW + 20 * H; });
    setAt(HISTORY + '/rc', row);
    setAt('zoew_restore_finalizations/' + source, null);
    setAt('zoew_trash_consumptions/' + source, { ...getAt('zoew_trash_consumptions/' + source), token: 'restore_again' });
    setAt(MIRROR, { [DAY]: { [key(RC)]: { c: 4, d: 1 } }, [next]: { [key(RC)]: { c: 4, d: 1 } } });
    return next;
};
it.each([['Deleted', () => keptRestoreDiesAt('money')], ['Removed', () => restoreDiesAt('money')]] as const)('A993 restore restart ៖ another device %s and restored the parcel again the next day, the late money lands on the first day ➜ counted once', async (_what, dies) => {
    await dies();
    const next = nextDayAgain();
    vi.setSystemTime(new Date(NOW + 21 * H));
    try {
        crashAndReload();
        await resumeDoors();
        expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([[key(RC)], [[next, key(RC), 4, 1]], []]);
    } finally { vi.setSystemTime(new Date(NOW)); }
});
it.each([['Deleted', () => keptRestoreDiesAt('money')], ['Removed', () => restoreDiesAt('money')]] as const)('A993 restore restart ៖ another device %s, restored, Removed and deleted the parcel for good, the late money lands ➜ taken back', async (_what, dies) => {
    await dies();
    nextDayAgain();
    afterRestore['removed it again']('rc');
    nobodyCounts();
    goneForGood();
    setAt(MIRROR, { [DAY]: { [key(RC)]: { c: 4, d: 1 } } });
    crashAndReload();
    await resumeDoors();
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([[], [], []]);
});
it('⛔ A993 restore restart ៖ another device restored the parcel again and is moving it (found nowhere) ➜ waits · it comes back open ➜ the late money is taken back', async () => {
    await keptRestoreDiesAt('money');
    nextDayAgain();
    setAt(MIRROR, { [DAY]: { [key(RC)]: { c: 4, d: 1 } } });
    const row = getAt(HISTORY + '/rc');
    setAt(HISTORY + '/rc', null);
    crashAndReload();
    await resumeDoors();
    expect([pickupJournal().map((e: any) => e.hold), collectedLeaves()]).toEqual([['recovery-pending'], rcLeaf()]);
    row.barcodes.forEach((b: any) => { if (b.code === RC) { b.isClosed = false; delete b.closedAt; } });
    setAt(HISTORY + '/rc', row);
    nobodyCounts();
    crashAndReload();
    await resumeDoors();
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([[], [], []]);
});
it.each([
    ['Deleted, its money stayed counted ➜ the money stops waiting, nothing is guessed', () => keptRestoreDiesAt('money'), 0],
    ['Removed ➜ «យករួច» is still owed, so it keeps waiting', () => restoreDiesAt('money'), 1]
] as const)('A993 restore restart ៖ the parcel is found nowhere for two days, it had been %s', async (_what, dies, held) => {
    await dies();
    setAt(HISTORY + '/rc', null);
    setAt(MIRROR, { [DAY]: { [key(RC)]: { c: 4, d: 1 } } });
    crashAndReload();
    await resumeDoors();
    expect(pickupJournal(), 'លក្ខខណ្ឌមុន').toHaveLength(1);
    vi.setSystemTime(new Date(NOW + NATIVE_RECEIPT_RETENTION_MS + 1000));
    try {
        crashAndReload();
        await resumeDoors();
        expect([pickupKeys(), collectedLeaves(), pickupJournal().length]).toEqual([[key(RC)], rcLeaf(), held]);
    } finally { vi.setSystemTime(new Date(NOW)); }
});
it('⛔ A993 restore restart ៖ after a Reset the money is refused once more, then another device Deletes the parcel for good ➜ its money is still not taken by guess', async () => {
    barrenDay = true;
    await keptRestoreDiesAt('money');
    pickedUpYesterday();
    crashAndReload();
    const sdk: any = firebaseState.fb, plain = { update: sdk.update, runTransaction: sdk.runTransaction };
    sdk.update = (ref: any, patch: any) => ref.path === MIRROR ? Promise.reject(new Error('disconnected')) : plain.update(ref, patch);
    await resumeDoors();
    Object.assign(sdk, plain);
    expect(pickupJournal(), 'លក្ខខណ្ឌមុន').toHaveLength(1);
    movedToTrash('rc', 'delete');
    goneForGood();
    setAt(MIRROR, { [DAY]: { [key(RC)]: { c: 4, d: 1 } } });
    crashAndReload();
    await resumeDoors();
    expect([pickupKeys(), collectedLeaves(), pickupJournal()]).toEqual([[], rcLeaf(), []]);
});

// A1005 ៖ «🔄 ស្តារ» a parcel picked up whose money had stayed counted, cut off half-way ➜ the row is back in the list, the bin still holds the parcel. A phone edit of that
// row is allowed, but the barcode counts for the bin until the restore ends ➜ «យករួច» keeps the old phone. The end of the restore said nothing about it ➜ the parcel stayed
// under the phone the customer no longer has («តាមទូរស័ព្ទ» · the number of customers). Now the end sets it to the phone of the row ⛔ and never adds a barcode the day does not count.
const OTHER = '0967770123';
async function editPhone(rowId: string, phone: string) {
    loadViewsFromServer();
    uiState.editingItemId = rowId;
    const input = document.createElement('input');
    refTo('editPhoneInput')(input);
    setFieldValue('editPhoneInput', phone);
    const saved = await saveEditedPhone();
    refTo('editPhoneInput')(null);
    await sleep(30);
    return saved;
}
const phonesCounted = () => { const day = getAt(PICKUP + '/' + DAY); return [day.pickedUpBarcodes || {}, day.pickedUpPhones || {}, day.packagesPickedUp]; };
async function halfRestored(reset = false) {
    barrenDay = reset;
    await keptRestoreDiesAt('final');
    crashAndReload();
    expect([getAt(HISTORY + '/rc').restoreClaimId, !!getAt(TRASH + '/rc')], 'លក្ខខណ្ឌមុន ៖ ស្តារពាក់កណ្តាល').toEqual(['rc', true]);
}
it.each([
    ['another phone', OTHER, OTHER],
    ['no phone', '', '__item_rc']
] as const)('⛔ A1005 restore cut off half-way, the phone of the row edited (%s), 🔄 again ➜ «យករួច» says what the row says', async (_what, typed, owner) => {
    await halfRestored();
    expect(await editPhone('rc', typed)).toBeTruthy();
    expect(getAt(HISTORY + '/rc').phone, 'លក្ខខណ្ឌមុន ៖ លេខកែរួច').toBe(typed || 'គ្មានលេខ');
    await restore('rc');
    expect(serverBarcode('rc', RC)).toMatchObject({ isClosed: true });
    expect([getAt(HISTORY + '/rc').restoreClaimId ?? null, getAt(TRASH + '/rc')]).toEqual([null, null]);
    expect(phonesCounted()).toEqual([{ [key(RC)]: owner }, { [owner]: 1 }, 1]);
    expect(uiState.toasts.at(-1)?.msg).toContain('✅');
    crashAndReload();
    await resumeDoors();
    expect([phonesCounted()[1], collectedLeaves(), pickupJournal()]).toEqual([{ [owner]: 1 }, rcLeaf(), []]);
});
it('⛔ A1005 the same, and the page dies again before the end could follow the phone ➜ the restart follows it', async () => {
    await halfRestored();
    expect(await editPhone('rc', OTHER)).toBeTruthy();
    const sdk: any = firebaseState.fb, update = sdk.update;
    let died = false;
    vi.setSystemTime(new Date(NOW + 60 * 1000));
    sdk.update = (ref: any, patch: any) => ref.path === MIRROR && getAt('zoew_restore_finalizations/rc') ? (died = true, new Promise(() => {})) : update(ref, patch);
    lab.txGate = (path) => path === PICKUP + '/' + DAY && getAt('zoew_restore_finalizations/rc') ? new Promise(() => {}) : null;
    void restore('rc');
    await waitForState(() => expect(died, 'លក្ខខណ្ឌមុន ៖ ទំព័រស្លាប់').toBe(true), { timeout: 3000 });
    sdk.update = update;
    expect(phonesCounted()[0], 'លក្ខខណ្ឌមុន').toEqual({ [key(RC)]: PHONE });
    crashAndReload();
    await resumeDoors();
    vi.setSystemTime(new Date(NOW));
    expect(phonesCounted()).toEqual([{ [key(RC)]: OTHER }, { [OTHER]: 1 }, 1]);
    expect([collectedLeaves(), pickupJournal()]).toEqual([rcLeaf(), []]);
    expect(getAt('zoew_restore_finalizations/rc')).toBeNull();
});
it('⛔ A1005 the same after a Reset ➜ the restore still counts nothing', async () => {
    await halfRestored(true);
    expect(await editPhone('rc', OTHER)).toBeTruthy();
    const day = getAt(PICKUP + '/' + DAY);
    await restore('rc');
    expect(getAt(HISTORY + '/rc').phone).toBe(OTHER);
    crashAndReload();
    await resumeDoors();
    expect([pickupKeys(), pickupCount(), getAt(PICKUP + '/' + DAY).pickupResetEpoch]).toEqual([[], 0, day.pickupResetEpoch]);
    expect([collectedLeaves(), pickupJournal()]).toEqual([rcLeaf(), []]);
});
it('⛔ A1005 another device edits the phone while the last write of the restore is on its way ➜ «យករួច» says what the row says', async () => {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    loadViewsFromServer();
    expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    const sdk: any = firebaseState.fb, update = sdk.update;
    sdk.update = (ref: any, patch: any) => {
        if (patch['zoew_restore_finalizations/rc']) setAt(HISTORY + '/rc/phone', OTHER);
        return update(ref, patch);
    };
    await restore('rc');
    sdk.update = update;
    expect(getAt(HISTORY + '/rc').phone, 'លក្ខខណ្ឌមុន').toBe(OTHER);
    expect(phonesCounted()).toEqual([{ [key(RC)]: OTHER }, { [OTHER]: 1 }, 1]);
    expect(pickupJournal()).toEqual([]);
});
it('⛔ A1005 the page dies after the last write of the restore ➜ the restart sets the phone, nothing waits', async () => {
    const { land } = await keptRestoreDiesAt('money');
    setAt(HISTORY + '/rc/phone', OTHER);
    await land();
    crashAndReload();
    await resumeDoors();
    expect(phonesCounted()).toEqual([{ [key(RC)]: OTHER }, { [OTHER]: 1 }, 1]);
    expect([collectedLeaves(), pickupJournal()]).toEqual([rcLeaf(), []]);
    expect(getAt('zoew_restore_finalizations/rc')).toBeNull();
});
it('⛔ A1005 the storage of the phone is full (no journal) ➜ the parcel still comes back, under the phone of the row', async () => {
    await halfRestored();
    expect(await editPhone('rc', OTHER)).toBeTruthy();
    vi.spyOn(storageAdapter, 'safeStoreSet').mockImplementation(((store: any, name: string, value: string) => { if (String(name).startsWith(pickup.PICKUP_JOURNAL_V2_PREFIX)) return false; store.setItem(name, value); return true; }) as any);
    await restore('rc');
    vi.restoreAllMocks();
    await waitForState(() => expect(phonesCounted()).toEqual([{ [key(RC)]: OTHER }, { [OTHER]: 1 }, 1]));
    expect(uiState.toasts.at(-1)?.msg).toContain('✅');
});
it('A1005 the phone was not touched ➜ the restore writes nothing to the day of the pick-ups', async () => {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    loadViewsFromServer();
    expect(await deleteSingleItem('rc', { confirmed: true })).toBe('deleted');
    await pickup.capturePickupContext(DAY);
    const day = getAt(PICKUP + '/' + DAY);
    await restore('rc');
    expect(serverBarcode('rc', RC)).toMatchObject({ isClosed: true });
    expect([getAt(PICKUP + '/' + DAY), pickupJournal()]).toEqual([day, []]);
});
it('A1005 a parcel with no phone, picked up and cleaned away, restored into a row of its own ➜ counted for that row', async () => {
    seedItem('rc', [RC, 'M5RC002'], [RC]);
    setAt(HISTORY + '/rc/phone', 'គ្មានលេខ');
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { __item_rc: 1 }, pickedUpBarcodes: { [key(RC)]: '__item_rc' } });
    const row = getAt(HISTORY + '/rc'), taken = row.barcodes.filter((b: any) => b.code === RC);
    setAt(HISTORY + '/rc', { ...row, barcodes: row.barcodes.filter((b: any) => b.code !== RC), count: 1 });
    setAt(TRASH + '/taken', { ...row, id: 'taken', isClosed: true, closedAt: NOW - 2 * H, trashReason: 'pickup', isFromDeletion: true, deletedAt: NOW - H, trashGeneration: 1, count: 1, barcodes: taken });
    await restore('taken');
    expect(serverBarcode('taken', RC)).toMatchObject({ isClosed: true });
    expect(phonesCounted()).toEqual([{ [key(RC)]: '__item_taken' }, { __item_taken: 1 }, 1]);
    expect(pickupJournal()).toEqual([]);
});
