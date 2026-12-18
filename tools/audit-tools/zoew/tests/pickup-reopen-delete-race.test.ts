/**
 * CI emu run (money-multidevice seed 31) ៖ device b reopens a closed row while device c Deletes it. c's claim makes b's history
 * transaction abort, but b's optimistic «យករួច» write had already deleted the keys of the closed barcodes and moved the pickup
 * revision. b's rollback took its fence before its own write landed ➜ refused «version-conflict»; the recovery then read history and
 * trash inside c's Delete gap (row gone, trash copy not yet written), found the barcodes nowhere and retired the journal ➜ the keys of
 * parcels still closed in «លុប» trash were lost for good (Delete keeps keys). Scenarios: the live rollback, a rollback refused by a
 * third writer, the page dying after the optimistic write, plus controls (a committed reopen deletes the keys · a Reset stays).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { callPartialBackendFixtureMethod } from './helpers/backend-fixture';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import * as cleanup from '../../../../ZoeW/src/domain/cleanup';
import * as pickup from '../../../../ZoeW/src/domain/pickup';
import { applyBarcodeCloseChange } from '../../../../ZoeW/src/features/barcode-ops';
import { toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { activeRestoreClaims, restoreInFlight } from '../../../../ZoeW/src/features/restore';

const clockLab = vi.hoisted(() => ({ widenMs: 0 }));
vi.mock('../../../../ZoeW/src/core/clock', async (load) => {
    const actual = await load<any>();
    return { ...actual, getServerClockBounds: () => {
        const bounds = actual.getServerClockBounds();
        return bounds && clockLab.widenMs ? { lowerMs: bounds.lowerMs - clockLab.widenMs, upperMs: bounds.upperMs + clockLab.widenMs } : bounds;
    } };
});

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
const DB = { name: 'rd-shop' };
const SHOP_CONFIG = JSON.stringify({ apiKey: 'k', databaseURL: 'https://rd-pickup-default-rtdb.firebaseio.com', projectId: 'p' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = (code: string) => barcodeRegistryKey(code);

const lab = { store: {} as Record<string, any>, hang: [] as string[], ackLost: [] as string[], txGate: null as null | ((path: string) => Promise<void> | null),
    getGate: null as null | ((path: string) => Promise<void> | null), getFail: false, getHang: false, refuseMirror: false };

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
    if (value === null || value === undefined) {
        const trail: any[] = [lab.store];
        for (let i = 0; i < parts.length - 1; i++) {
            const next = trail[i][parts[i]];
            if (next === null || next === undefined || typeof next !== 'object') return;
            trail.push(next);
        }
        delete trail[parts.length - 1][parts[parts.length - 1]];
        for (let i = parts.length - 1; i > 0 && !Object.keys(trail[i]).length; i--) delete trail[i - 1][parts[i - 1]];
        return;
    }
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] === null || cur[parts[i]] === undefined || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = clone(value);
}
const hangs = (path: string) => lab.hang.some((prefix) => path.indexOf(prefix) === 0);
const makeRef = (db: any, path = '') => ({ db, path: split(path).join('/'), key: split(path).pop() || null });
const snap = (ref: any, value: any) => ({ key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined });
function makeFb() {
    return {
        ref: (db: any, path = '') => makeRef(db, path),
        increment: (n: number) => ({ __inc__: n }),
        get: async (ref: any) => {
            const gate = lab.getGate ? lab.getGate(ref.path) : null;
            if (gate) await gate;
            if (lab.getHang) return new Promise(() => {});
            if (lab.getFail) throw new Error('read failed');
            await sleep(1);
            return snap(ref, getAt(ref.path));
        },
        set: async (ref: any, value: any) => { await sleep(1); setAt(ref.path, value); },
        update: async (ref: any, updates: any) => {
            const paths = Object.keys(updates).map((k) => [ref.path, k].filter(Boolean).join('/'));
            if (paths.some(hangs)) return new Promise(() => {});
            if (lab.refuseMirror && paths.some((path) => path.indexOf(MIRROR + '/') === 0)) throw new Error('PERMISSION_DENIED');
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
                if (lab.ackLost.includes(ref.path)) return new Promise(() => {});
                return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
            });
        },
        onValue: () => () => {},
        off: () => {}
    };
}

function seedItem(id: string, codes: string[], closed: string[]) {
    const barcodes = codes.map((code, i) => {
        const b: any = { code, isClosed: closed.includes(code), cod: 4 + i, dod: 1, isDeducted: false, isFromDeletion: false, createdAt: NOW - 3 * H, time: '13:30:00', locker: 'N/A' };
        if (b.isClosed) b.closedAt = NOW - 2 * H;
        return b;
    });
    const cod = barcodes.reduce((s: number, b: any) => s + b.cod, 0);
    const item: any = { id, phone: PHONE, scanDate: DAY, isClosed: barcodes.every((b: any) => b.isClosed), createdAt: NOW - 3 * H,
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
const pickupKeys = () => Object.keys((getAt(PICKUP + '/' + DAY) || {}).pickedUpBarcodes || {}).sort();
const pickupCount = () => (getAt(PICKUP + '/' + DAY) || {}).packagesPickedUp;
const trashItems = () => Object.entries(getAt(TRASH) || {}).map(([id, item]: [string, any]) => ({ ...item, id }));

beforeEach(() => {
    clockLab.widenMs = 0;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    lab.store = {};
    lab.hang = [];
    lab.ackLost = [];
    lab.txGate = null;
    lab.getGate = null;
    lab.getFail = false;
    lab.getHang = false;
    lab.refuseMirror = false;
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
    firebaseState.auth = { currentUser: { uid: 'rd-pickup' } } as any;
    firebaseState.db = DB as any;
    firebaseState.firebaseConfig = { databaseURL: 'https://rd-pickup-default-rtdb.firebaseio.com' } as any;
    firebaseState.isDatabaseInitialized = true;
    firebaseState.dbListenersFailed = false;
    firebaseState.isDatabaseConnected = true;
    firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.fb = makeFb() as any;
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (window as any).ZoeErrors;
    firebaseState.dbLivenessProbe = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
    firebaseState.isDatabaseInitialized = false;
});

const ID = 'r1';
const CODES = ['ZZW0001', 'ZZW0002', 'ZZW0003'];
const KEYS = CODES.map(key).sort();

function stampForeignClaim(id: string) {
    const row = getAt(HISTORY + '/' + id);
    if (!row) return;
    row.barcodes.forEach((b: any) => { b.trashClaim = 'tc_other_device'; b.trashClaimAt = NOW; });
    setAt(HISTORY + '/' + id, row);
}
type TrashReason = 'delete' | 'remove' | 'pickup';
function deleteRowLeavingGap(id: string, reason: TrashReason = 'delete') {
    const row = getAt(HISTORY + '/' + id);
    setAt(HISTORY + '/' + id, null);
    const fromDeletion = reason !== 'remove';
    return () => setAt(TRASH + '/' + id, { ...row, trashReason: reason, isFromDeletion: fromDeletion, deletedAt: NOW,
        barcodes: row.barcodes.map((b: any) => {
            const copy = { ...b, isFromDeletion: fromDeletion, ...(reason === 'remove' ? { isDeducted: true } : {}) };
            delete copy.trashClaim; delete copy.trashClaimAt; return copy;
        }) });
}
function bumpPickupRevisionElsewhere() {
    const day = getAt(PICKUP + '/' + DAY) || {};
    const metadata = pickup.pickupMetadata(day);
    setAt(PICKUP + '/' + DAY, { ...day, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
}
async function resumeNow() {
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    loadViewsFromServer();
    await pickup.resumePickupIntents();
    await sleep(30);
}
async function resetPickupDay() {
    await callPartialBackendFixtureMethod(firebaseState.fb, 'runTransaction', [makeRef(DB, PICKUP + '/' + DAY), pickup.pickupResetRecord]);
}

async function reopenDuringDelete(opts: { refuseRollback?: boolean; reason?: TrashReason } = {}) {
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key ទាំង ៣').toEqual(KEYS);
    let landTrash: null | (() => void) = null;
    let historyAborted = false;
    let releaseOptimistic!: () => void;
    const optimisticGate = new Promise<void>((resolve) => { releaseOptimistic = resolve; });
    let optimisticLanded!: () => void;
    const optimisticApplied = new Promise<void>((resolve) => { optimisticLanded = resolve; });
    let staleFenceServed = false;
    let pickupTx = 0;
    lab.txGate = (path: string) => {
        if (path === HISTORY + '/' + ID) { stampForeignClaim(ID); return null; }
        if (path !== PICKUP + '/' + DAY) return null;
        pickupTx++;
        if (pickupTx === 1) return optimisticGate;
        if (pickupTx === 2 && opts.refuseRollback) { bumpPickupRevisionElsewhere(); return null; }
        return null;
    };
    lab.getGate = (path: string) => {
        if (path === HISTORY && !landTrash) landTrash = deleteRowLeavingGap(ID, opts.reason);
        return null;
    };
    const adapter: any = firebaseState.fb;
    const get = adapter.get;
    const runTransaction = adapter.runTransaction;
    adapter.runTransaction = async (ref: any, updater: any) => {
        const result = await runTransaction(ref, updater);
        if (ref.path === HISTORY + '/' + ID && !result.committed) historyAborted = true;
        if (ref.path === PICKUP + '/' + DAY && pickupTx === 1 && result.committed) optimisticLanded();
        return result;
    };
    adapter.get = async (ref: any) => {
        if (ref.path === PICKUP + '/' + DAY && historyAborted && !staleFenceServed) {
            staleFenceServed = true;
            const before = getAt(ref.path);
            releaseOptimistic();
            await optimisticApplied;
            return snap(ref, before);
        }
        return get(ref);
    };
    await toggleCloseStatus(ID);
    await sleep(30);
    releaseOptimistic();
    await optimisticApplied;
    await sleep(40);
    expect(historyAborted, 'លក្ខខណ្ឌមុន ៖ ការបើកឡើងវិញ abort ដោយ claim របស់ឧបករណ៍ c').toBe(true);
    expect(getAt(HISTORY + '/' + ID), 'លក្ខខណ្ឌមុន ៖ ជួរចេញពី history (Delete របស់ c)').toBeNull();
    expect(trashItems(), 'លក្ខខណ្ឌមុន ៖ copy ធុងសំរាមមិនទាន់ចុះ').toEqual([]);
    lab.txGate = null;
    lab.getGate = null;
    adapter.get = get;
    adapter.runTransaction = runTransaction;
    return () => { expect(landTrash, 'លក្ខខណ្ឌមុន ៖ ការអានការពិតបានឆ្លងកាត់ចន្លោះ Delete').not.toBeNull(); landTrash!(); };
}

function expectKeysKept() {
    expect(trashItems().map((t) => [t.trashReason, t.barcodes.every((b: any) => b.isClosed)])).toEqual([['delete', true]]);
    expect(pickupKeys()).toEqual(KEYS);
    expect(pickupCount()).toBe(KEYS.length);
    expect((getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones).toEqual({ [PHONE]: KEYS.length });
}

it('reopen aborted by a concurrent Delete · own optimistic write lands after the rollback starts ➜ the keys of the deleted closed barcodes stay', async () => {
    const landTrash = await reopenDuringDelete();
    expect(pickupKeys(), 'ការដកវិញផ្ទាល់ត្រូវដាក់ key វិញ ទោះការអានការពិតធ្លាក់ក្នុងចន្លោះ Delete').toEqual(KEYS);
    expect(pickup.readPickupJournal(), 'ការដកវិញផ្ទាល់មិនត្រូវ Server បដិសេធ (version-conflict)').toEqual([]);
    await resumeNow();
    landTrash();
    await resumeNow();
    expectKeysKept();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('reopen aborted by a concurrent Delete · the rollback is refused by a third writer · recovery reads inside the Delete gap ➜ it waits, then restores the keys', async () => {
    const landTrash = await reopenDuringDelete({ refuseRollback: true });
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'ការងារមិនទាន់ដឹងលទ្ធផល ➜ journal នៅ').toBe(1);
    landTrash();
    await resumeNow();
    expectKeysKept();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('control ៖ the rollback is refused, then a Reset clears the day ➜ the recovery never brings the keys back', async () => {
    const landTrash = await reopenDuringDelete({ refuseRollback: true });
    landTrash();
    await resetPickupDay();
    await resumeNow();
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount()).toBe(0);
});

async function reopenThenPageDies(opts: { reason?: TrashReason; resetFirst?: boolean } = {}) {
    seedItem(ID, CODES, CODES);
    if (opts.resetFirst) {
        await resetPickupDay();
        expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ Reset សម្អាត key មុនការបើកឡើងវិញ').toEqual([]);
    }
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? new Promise<void>(() => {}) : null);
    void toggleCloseStatus(ID);
    await sleep(40);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ ការសរសេរ optimistic លុប key រួច').toEqual([]);
    expect(pickup.readPickupJournal().map((e) => e.stage), 'លក្ខខណ្ឌមុន ៖ journal នៅ').toEqual(['started']);
    lab.txGate = null;
    deleteRowLeavingGap(ID, opts.reason)();
    firebaseState.authGeneration++;
}

it('the page dies after its optimistic reopen write · the other device finishes its Delete ➜ the recovery restores the keys', async () => {
    await reopenThenPageDies();
    await resumeNow();
    expectKeysKept();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('control ៖ the page dies after its optimistic reopen write · a Reset clears the day before the recovery ➜ the keys stay cleared', async () => {
    await reopenThenPageDies();
    await resetPickupDay();
    await resumeNow();
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount()).toBe(0);
});

it('control ៖ a committed reopen with no concurrent Delete deletes the keys', async () => {
    seedItem(ID, CODES, CODES);
    loadViewsFromServer();
    await toggleCloseStatus(ID);
    await sleep(40);
    expect(((getAt(HISTORY + '/' + ID) || {}).barcodes || []).every((b: any) => !b.isClosed), 'លក្ខខណ្ឌមុន ៖ ការបើក commit').toBe(true);
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount()).toBe(0);
    await resumeNow();
    expect(pickupKeys()).toEqual([]);
});

function expectKeysCleared() {
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount() || 0).toBe(0);
    expect(pickup.readPickupJournal()).toEqual([]);
}
function putKeysBackElsewhere() {
    const day = getAt(PICKUP + '/' + DAY) || {};
    const metadata = pickup.pickupMetadata(day);
    const set: Record<string, string> = {};
    KEYS.forEach((k) => { set[k] = PHONE; });
    setAt(PICKUP + '/' + DAY, { ...day, pickedUpBarcodes: set, packagesPickedUp: KEYS.length, pickedUpPhones: { [PHONE]: KEYS.length },
        pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
}

it('control ៖ a Reset in the same epoch before the reopen · the page dies · the other device finishes its Delete ➜ the keys stay cleared and the journal empties', async () => {
    await reopenThenPageDies({ resetFirst: true });
    const [entry] = pickup.readPickupJournal();
    expect(entry.allowedAddKeys, 'លក្ខខណ្ឌមុន ៖ គ្មាន key ដែលការបើកឡើងវិញបានលុប').toEqual([]);
    expect(pickup.pickupMetadata(getAt(PICKUP + '/' + DAY)).epoch, 'លក្ខខណ្ឌមុន ៖ epoch ដូច journal').toBe(entry.pickupResetEpoch);
    await resumeNow();
    expect(trashItems().map((t) => t.trashReason), 'លក្ខខណ្ឌមុន ៖ copy «លុប» ចុះហើយ').toEqual(['delete']);
    expectKeysCleared();
});

it('control ៖ the page dies after its optimistic reopen write · the trash copy is a Remove copy ➜ the keys stay deleted', async () => {
    await reopenThenPageDies({ reason: 'remove' });
    await resumeNow();
    expect(trashItems().map((t) => t.trashReason), 'លក្ខខណ្ឌមុន ៖ copy «ដក» ចុះហើយ').toEqual(['remove']);
    expectKeysCleared();
});

it('control ៖ the page dies after its optimistic reopen write · the trash copy is a pickup-cleanup copy ➜ the keys come back', async () => {
    await reopenThenPageDies({ reason: 'pickup' });
    await resumeNow();
    expect(trashItems().map((t) => [t.trashReason, t.barcodes.every((b: any) => b.isClosed)])).toEqual([['pickup', true]]);
    expect(pickupKeys()).toEqual(KEYS);
    expect(pickupCount()).toBe(KEYS.length);
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('the rollback is refused · a third writer puts the keys back · the trash copy never lands ➜ the entry retires without a hold', async () => {
    await reopenDuringDelete({ refuseRollback: true });
    expect(pickup.readPickupJournal().length, 'លក្ខខណ្ឌមុន ៖ journal នៅ').toBe(1);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key បាត់').toEqual([]);
    putKeysBackElsewhere();
    await resumeNow();
    expect(trashItems(), 'លក្ខខណ្ឌមុន ៖ copy ធុងសំរាមមិនដែលចុះ').toEqual([]);
    expect(pickup.readPickupJournal(), 'key មានវិញហើយ ➜ គ្មានអ្វីកំពុងហោះ ➜ មិនរង់ចាំ').toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
    expect(pickupCount()).toBe(KEYS.length);
});

it('control ៖ the rollback is refused, then a Remove copy appears ➜ the keys stay deleted', async () => {
    const landTrash = await reopenDuringDelete({ refuseRollback: true, reason: 'remove' });
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'ការងារមិនទាន់ដឹងលទ្ធផល ➜ journal នៅ').toBe(1);
    landTrash();
    await resumeNow();
    expect(trashItems().map((t) => t.trashReason), 'លក្ខខណ្ឌមុន ៖ copy «ដក» ចុះហើយ').toEqual(['remove']);
    expectKeysCleared();
});

// Review of A679 ៖ the in-flight hold waits for the Delete's trash copy. A copy that never comes (✖️ permanent delete · 2-day or
// 30-day purge before the recovery) must not hold the entry forever: past PICKUP_KEY_INFLIGHT_HOLD_MS on the trusted server clock
// the entry retires from truth without re-adding the key, with one Sentry `zone: 'data'` report. An untrusted clock keeps holding,
// and a device clock that jumps while the server clock does not keeps holding too.
function captureSpy() {
    const capture = vi.fn();
    (window as any).ZoeErrors = { capture };
    return capture;
}
const dataReports = (capture: any) => capture.mock.calls.filter(([, ctx]: any) => ctx && ctx.zone === 'data' && ctx.context === 'resumePickupIntents in-flight');

it('A679 review ៖ the trash copy is permanently deleted before the recovery ➜ held within the bound, then retires without the key and reports once', async () => {
    const landTrash = await reopenDuringDelete({ refuseRollback: true });
    const capture = captureSpy();
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => e.hold), 'លក្ខខណ្ឌមុន ៖ រង់ចាំ copy ធុងសំរាម').toEqual(['recovery-pending']);
    landTrash();
    setAt(TRASH + '/' + ID, null);
    vi.setSystemTime(new Date(NOW + pickup.PICKUP_KEY_INFLIGHT_HOLD_MS - 60 * 1000));
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'ក្នុងរយៈពេលកំណត់ ➜ នៅរង់ចាំ').toBe(1);
    expect(dataReports(capture)).toEqual([]);
    vi.setSystemTime(new Date(NOW + pickup.PICKUP_KEY_INFLIGHT_HOLD_MS + 60 * 1000));
    await resumeNow();
    expect(pickup.readPickupJournal(), 'ហួសរយៈពេល ➜ entry ចប់ពីការពិត').toEqual([]);
    expect(pickupKeys(), 'មិនដាក់ key វិញក្រោយរយៈពេល').toEqual([]);
    expect(pickupCount() || 0).toBe(0);
    expect(dataReports(capture).length, 'Sentry zone data ម្តង').toBe(1);
    await resumeNow();
    expect(dataReports(capture).length, 'មិនរាយការណ៍ម្តងទៀត').toBe(1);
});

it('A679 review ៖ past the bound but the server clock is untrusted ➜ the entry keeps holding and nothing is reported', async () => {
    await reopenDuringDelete({ refuseRollback: true });
    const capture = captureSpy();
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'លក្ខខណ្ឌមុន ៖ journal នៅ').toBe(1);
    vi.setSystemTime(new Date(NOW + 2 * pickup.PICKUP_KEY_INFLIGHT_HOLD_MS));
    firebaseState.serverClockTrusted = false;
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => e.hold), 'នាឡិកាមិនទុកចិត្ត ➜ នៅរង់ចាំ').toEqual(['recovery-pending']);
    expect(dataReports(capture)).toEqual([]);
    firebaseState.serverClockTrusted = true;
    await resumeNow();
    expect(pickup.readPickupJournal(), 'នាឡិកាទុកចិត្តវិញ ➜ ចប់').toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(dataReports(capture).length).toBe(1);
});

it('A679 review ៖ the device clock jumps past the bound while the server clock does not ➜ the entry keeps holding', async () => {
    await reopenDuringDelete({ refuseRollback: true });
    const capture = captureSpy();
    await resumeNow();
    vi.setSystemTime(new Date(NOW + 2 * pickup.PICKUP_KEY_INFLIGHT_HOLD_MS));
    firebaseState.serverTimeOffsetMs = -2 * pickup.PICKUP_KEY_INFLIGHT_HOLD_MS;
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => e.hold), 'នាឡិកាឧបករណ៍ទេ នាឡិកា Server ➜ នៅរង់ចាំ').toEqual(['recovery-pending']);
    expect(dataReports(capture)).toEqual([]);
});

// Second review of A679 ៖ each part of the bound is pinned. The report is sent once even when the entry outlives the bound (its day write
// refused) · the bound is read on the lower clock bound · the stamp is taken when the entry is created (an untrusted clock at the first
// resume never restarts it) · a stamp ahead of the server clock is taken again from now (never held forever, never expired at once).
const BOUND = pickup.PICKUP_KEY_INFLIGHT_HOLD_MS;
const MIN = 60 * 1000;
async function reopenWithTrashNeverLanding() {
    const landTrash = await reopenDuringDelete({ refuseRollback: true });
    landTrash();
    setAt(TRASH + '/' + ID, null);
    const [entry] = pickup.readPickupJournal();
    expect(entry && entry.serverAt, 'លក្ខខណ្ឌមុន ៖ journal មានត្រា Server').toBeTypeOf('number');
    return entry;
}
const journalHolds = () => pickup.readPickupJournal().map((e: any) => e.hold);

it('A679 review ៖ past the bound the day write is refused ➜ the entry stays and the in-flight report is sent once across resumes', async () => {
    await reopenWithTrashNeverLanding();
    const capture = captureSpy();
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    const adapter: any = firebaseState.fb;
    const runTransaction = adapter.runTransaction;
    let refused = 0;
    adapter.runTransaction = async (ref: any, updater: any) => {
        if (ref.path !== PICKUP + '/' + DAY) return runTransaction(ref, updater);
        refused++;
        return { committed: false, snapshot: snap(ref, getAt(ref.path)) };
    };
    await resumeNow();
    expect(refused, 'លក្ខខណ្ឌមុន ៖ ការសរសេរថ្ងៃត្រូវបដិសេធ').toBeGreaterThan(0);
    expect(pickup.readPickupJournal().map((e: any) => e.inFlightExpired), 'entry នៅ ហើយកត់ថារាយការណ៍រួច').toEqual([true]);
    expect(dataReports(capture).length).toBe(1);
    const before = refused;
    await resumeNow();
    expect(refused, 'លក្ខខណ្ឌមុន ៖ resume ទីពីរបានដល់ការសរសេរម្តងទៀត').toBeGreaterThan(before);
    expect(pickup.readPickupJournal().length).toBe(1);
    expect(dataReports(capture).length, 'មិនរាយការណ៍ម្តងទៀតពេល entry នៅ').toBe(1);
    adapter.runTransaction = runTransaction;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(dataReports(capture).length).toBe(1);
});

it('A679 review ៖ the bound is read on the lower server clock bound ➜ past it on the upper bound only, the entry keeps holding', async () => {
    await reopenWithTrashNeverLanding();
    const capture = captureSpy();
    clockLab.widenMs = 5 * MIN;
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    await resumeNow();
    expect(journalHolds(), 'ហួសតែលើព្រំខាងលើ ➜ នៅរង់ចាំ').toEqual(['recovery-pending']);
    expect(dataReports(capture)).toEqual([]);
    vi.setSystemTime(new Date(NOW + BOUND + 2 * clockLab.widenMs + MIN));
    await resumeNow();
    expect(pickup.readPickupJournal(), 'ហួសលើព្រំខាងក្រោម ➜ ចប់').toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(dataReports(capture).length).toBe(1);
});

it('A679 review ៖ the bound counts from the entry creation ➜ an untrusted clock at the first resume never restarts it', async () => {
    const entry = await reopenWithTrashNeverLanding();
    expect(entry.serverAt, 'ត្រាពេលបង្កើត entry').toBe(NOW);
    const capture = captureSpy();
    firebaseState.serverClockTrusted = false;
    vi.setSystemTime(new Date(NOW + 10 * MIN));
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'នាឡិកាមិនទុកចិត្ត ➜ នៅរង់ចាំ').toBe(1);
    expect(pickup.readPickupJournal()[0].serverAt, 'នាឡិកាមិនទុកចិត្តមិនប្តូរត្រា').toBe(NOW);
    firebaseState.serverClockTrusted = true;
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    await resumeNow();
    expect(pickup.readPickupJournal(), 'ហួសរយៈពេលគិតពីការបង្កើត ➜ ចប់').toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(dataReports(capture).length).toBe(1);
});

it('A679 review ៖ a stamp ahead of the server clock is taken again from now ➜ held, then retires past the bound from the new stamp', async () => {
    const entry = await reopenWithTrashNeverLanding();
    const capture = captureSpy();
    expect(pickup.patchPickupJournalEntry(entry.id, { serverAt: NOW + H }), 'លក្ខខណ្ឌមុន ៖ ត្រានៅអនាគត').toBe(true);
    await resumeNow();
    expect(journalHolds(), 'ត្រាអនាគត ➜ នៅរង់ចាំ មិនចប់ភ្លាម').toEqual(['recovery-pending']);
    expect(pickup.readPickupJournal()[0].serverAt, 'ត្រាថ្មីពីពេលនេះ').toBe(NOW);
    expect(dataReports(capture)).toEqual([]);
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    await resumeNow();
    expect(pickup.readPickupJournal(), 'ហួសរយៈពេលគិតពីត្រាថ្មី ➜ ចប់').toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(dataReports(capture).length).toBe(1);
});

/*
 * A737 (deep audit · emu/money-multidevice seeds 102 · 104 with 5 devices) ៖ a device closes an open barcode, its page dies before the
 * history transaction leaves (offline + reload) and another device Deletes the row or Removes that barcode. The close plan's target now
 * sits open, at its exact plan basis, in one trash copy and the row no longer holds it ➜ the atomic close never landed, nothing was
 * admitted, so the entry retires without any write. Before the fix it stayed «recovery-pending» for good (money and counts were right).
 */
async function closeThenPageDies(code: string | null) {
    seedItem(ID, CODES, []);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? new Promise<void>(() => {}) : null);
    if (code) void applyBarcodeCloseChange(ID, code, true, {});
    else void toggleCloseStatus(ID);
    await sleep(40);
    expect(pickup.readPickupJournal().map((e) => [e.stage, e.closePlan && e.closePlan.desiredClosed]), 'លក្ខខណ្ឌមុន ៖ journal បិទនៅ').toEqual([['started', true]]);
    expect((getAt(HISTORY + '/' + ID).barcodes as any[]).every((b) => !b.isClosed), 'លក្ខខណ្ឌមុន ៖ ការបិទមិនដែលចុះ server').toBe(true);
    lab.txGate = null;
    firebaseState.authGeneration++;
}
function removeBarcodeElsewhere(code: string, reason: 'remove' | 'returned' = 'remove') {
    const row = getAt(HISTORY + '/' + ID);
    const moved = row.barcodes.find((b: any) => b.code === code);
    const rest = row.barcodes.filter((b: any) => b.code !== code);
    setAt(HISTORY + '/' + ID, { ...row, barcodes: rest, count: rest.length, barcode: rest[0].code });
    setAt(TRASH + '/id_remove_' + key(code), { ...row, id: 'id_remove_' + key(code), barcodes: [{ ...moved, isDeducted: true, isFromDeletion: false }],
        count: 1, barcode: code, trashReason: reason, isFromDeletion: false, deletedAt: NOW });
}
const journalHoldList = () => pickup.readPickupJournal().map((e) => e.hold || '');

it('A737 ៖ close of one barcode · page dies · another device Deletes the row ➜ the journal retires, no pickup key, the trash copy stays open', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount() || 0).toBe(0);
    expect(trashItems().map((t) => [t.trashReason, t.barcodes.some((b: any) => b.isClosed)])).toEqual([['delete', false]]);
});

it('A737 ៖ close of one barcode · page dies · another device Removes that barcode ➜ the journal retires, no pickup key, the row keeps the rest open', async () => {
    await closeThenPageDies(CODES[0]);
    removeBarcodeElsewhere(CODES[0]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect((getAt(HISTORY + '/' + ID).barcodes as any[]).map((b) => [b.code, b.isClosed])).toEqual([[CODES[1], false], [CODES[2], false]]);
});

it('A737 ៖ close of one barcode · page dies · another device moves it to «ត្រឡប់» (8-day rule · ZTO return) ➜ the journal retires without a key', async () => {
    await closeThenPageDies(CODES[1]);
    removeBarcodeElsewhere(CODES[1], 'returned');
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A737 ៖ whole-row close · page dies · another device Deletes the row ➜ the journal retires without a key', async () => {
    await closeThenPageDies(null);
    deleteRowLeavingGap(ID, 'delete')();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A737 control ៖ the Delete gap (row gone · trash copy not yet written) keeps the journal holding until the copy lands', async () => {
    await closeThenPageDies(CODES[0]);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList(), 'កញ្ចប់រកមិនឃើញកន្លែងណា ➜ រង់ចាំ').toEqual(['recovery-pending']);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A737 control ៖ the close landed (pickup write hung) · another device Deletes the row ➜ the closed key is still written (Delete keeps keys)', async () => {
    seedItem(ID, CODES, []);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [PICKUP + '/'];
    void applyBarcodeCloseChange(ID, CODES[0], true, {});
    await sleep(60);
    const closed = (getAt(HISTORY + '/' + ID).barcodes as any[]).find((b) => b.code === CODES[0]);
    expect(closed && closed.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបិទចុះ server').toBe(true);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key មិនទាន់សរសេរ').toEqual([]);
    expect(pickup.readPickupJournal().length, 'លក្ខខណ្ឌមុន ៖ journal នៅ').toBe(1);
    lab.hang = [];
    firebaseState.authGeneration++;
    deleteRowLeavingGap(ID, 'delete')();
    await resumeNow();
    expect(pickupKeys()).toEqual([key(CODES[0])]);
    expect(pickup.readPickupJournal()).toEqual([]);
});



/*
 * A737 review ៖ a changing target found once, open, in its planned lifecycle retires the entry without a write. A replay that fails on the
 * network while the target sits at its exact basis in its own row is kept and lands later; a restore of that trash copy in flight does not
 * hold it; the planned lifecycle found nowhere (purged, scanned again) and a closed target keep holding (A740 · owner decision ក).
 */
function restoreRowFromTrash(trashId: string) {
    const source = getAt(TRASH + '/' + trashId);
    const row: any = { ...source };
    delete row.trashReason; delete row.isFromDeletion; delete row.deletedAt;
    row.barcodes = source.barcodes.map((b: any) => {
        const copy = { ...b, isFromDeletion: false, isDeducted: false };
        delete copy.pickupTransition;
        if (copy.isClosed) copy.closedAt = NOW + 5000;
        else { delete copy.closedAt; copy.restoredAt = NOW + 5000; }
        return copy;
    });
    setAt(TRASH + '/' + trashId, null);
    setAt(HISTORY + '/' + trashId, row);
}
const rowState = () => ((getAt(HISTORY + '/' + ID) || {}).barcodes || []).map((b: any) => [b.code, !!b.isClosed]);

it('A737 control ៖ the replay fails on the network while the target sits at its exact basis in history ➜ kept, the next pass replays and closes', async () => {
    await closeThenPageDies(CODES[0]);
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'បណ្តាញដាច់ ➜ មិនចូលនិវត្តន៍ (ការបិទរបស់អ្នកប្រើមិនបាត់)').toBe(1);
    expect(rowState()[0]).toEqual([CODES[0], false]);
    lab.txGate = null;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(rowState()[0]).toEqual([CODES[0], true]);
    expect(pickupKeys()).toEqual([key(CODES[0])]);
});

it('A737 control ៖ another device restoring that trash copy (`restoreClaim` in flight) does not hold the proof ➜ the journal retires without a key', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    setAt(TRASH + '/' + ID + '/restoreClaim', { token: 'rc_other_device', claimedAt: NOW, targetId: ID });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A737 control ៖ the planned lifecycle was purged and the code scanned again (new birth) ➜ the journal keeps holding (no proof)', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    setAt(TRASH + '/' + ID, null);
    const again = { code: CODES[0], isClosed: false, cod: 4, dod: 1, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:30:00', locker: 'N/A' };
    setAt(HISTORY + '/r2', { id: 'r2', phone: PHONE, scanDate: DAY, isClosed: false, createdAt: NOW - H, cod: 4, dod: 1, price: 5, count: 1,
        barcode: CODES[0], time: '15:30:00 (' + DAY + ')', barcodes: [again] });
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
});

it('A740 ៖ Delete ➜ restore ➜ Delete again (the trash copy is open, its basis moved on) ➜ the journal retires without a write', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    deleteRowLeavingGap(ID, 'delete')();
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
});

it('A737 control ៖ the target came back restored and another device closed it ➜ the journal keeps holding and the other device\'s key stays', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    const row = getAt(HISTORY + '/' + ID);
    setAt(HISTORY + '/' + ID, { ...row, barcodes: row.barcodes.map((b: any) => {
        if (b.code !== CODES[0]) return b;
        const closed = { ...b, isClosed: true, closedAt: NOW + 6000 };
        delete closed.restoredAt;
        return closed;
    }) });
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [key(CODES[0])]: PHONE } });
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([key(CODES[0])]);
});

/*
 * A740 (owner decision ក) ៖ a device closes an open barcode offline and its page dies; before it comes back another device Deletes or
 * Removes that barcode and restores it, or closes and reopens it in place. Every changing target is open, found once, in its planned
 * lifecycle (same birth · same day) ➜ no pickup key is owed whether or not the close ever landed ➜ the entry retires without a write.
 * Before the fix it held «recovery-pending» for good. Controls keep holding: the lifecycle found nowhere, a closed target, a restore not
 * yet finished (two copies · restore markers), another operation's claim, another day, an open copy in a pickup-cleanup trash item.
 */
function foreignReopenReceipt(barcode: any, intent = 'pk_foreign_reopen') {
    return { intent, actorUid: 'other-device', scope: 'https://rd-pickup-default-rtdb.firebaseio.com', scanDate: DAY, itemId: ID, code: barcode.code,
        epoch: 0, birth: barcode.createdAt, restored: barcode.restoredAt ?? 0, closed: false, closedAt: 0, changes: 1 };
}
function restoreRemovedIntoRow(code: string) {
    const trashId = 'id_remove_' + key(code);
    const copy = getAt(TRASH + '/' + trashId).barcodes[0];
    const back = { ...copy, isDeducted: false, isFromDeletion: false, restoredAt: NOW + 5000 };
    delete back.pickupTransition; delete back.closedAt;
    const row = getAt(HISTORY + '/' + ID);
    setAt(TRASH + '/' + trashId, null);
    setAt(HISTORY + '/' + ID, { ...row, barcodes: [...row.barcodes, back], count: row.barcodes.length + 1 });
}
const openRow = () => rowState().every(([, closed]: any) => closed === false);

it('A740 ៖ close of one barcode · page dies · another device Deletes the row and restores it ➜ the journal retires, no write, the barcode stays open', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
    expect(openRow()).toBe(true);
});

it('A740 ៖ close of one barcode · page dies · another device Removes that barcode and restores it into the row ➜ the journal retires, no write', async () => {
    await closeThenPageDies(CODES[1]);
    removeBarcodeElsewhere(CODES[1]);
    restoreRemovedIntoRow(CODES[1]);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
    expect(pickupKeys()).toEqual([]);
});

it('A740 ៖ whole-row close · page dies · another device Deletes the row and restores it ➜ the journal retires, no write', async () => {
    await closeThenPageDies(null);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
    expect(openRow()).toBe(true);
});

it('A740 ៖ close of one barcode · page dies · another device closes and reopens it in place (foreign receipt) ➜ the journal retires, no write', async () => {
    await closeThenPageDies(CODES[0]);
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes[0].pickupTransition = foreignReopenReceipt(row.barcodes[0]);
    setAt(HISTORY + '/' + ID, row);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
});

it('A740 control ៖ Delete ➜ permanent delete (the lifecycle is found nowhere) ➜ the journal keeps holding (the close may have landed)', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    setAt(TRASH + '/' + ID, null);
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
});

it('A740 control ៖ a restore not yet finished (two copies, then restore markers on the row) keeps holding; once finished the journal retires', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    const source = getAt(TRASH + '/' + ID);
    restoreRowFromTrash(ID);
    const restored = getAt(HISTORY + '/' + ID);
    setAt(TRASH + '/' + ID, { ...source, restoreClaim: { token: 'rc_other_device', claimedAt: NOW, targetId: ID } });
    setAt(HISTORY + '/' + ID, { ...restored, restoreClaimId: ID, restoreClaimToken: 'rc_other_device' });
    await resumeNow();
    expect(journalHoldList(), 'ធុងសំរាម និងជួរ មានកញ្ចប់ដដែល ➜ រង់ចាំ').toEqual(['recovery-pending']);
    setAt(TRASH + '/' + ID, null);
    await resumeNow();
    expect(journalHoldList(), 'សញ្ញាស្តារនៅលើជួរ ➜ រង់ចាំ').toEqual(['recovery-pending']);
    setAt(HISTORY + '/' + ID, restored);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A740 control ៖ the restored row is being cleared (Delete all claim) ➜ the journal keeps holding', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    setAt(HISTORY + '/' + ID + '/clearClaim', { token: 'cc_other_device', at: NOW });
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
});

it('A740 control ៖ another operation claims the restored barcodes (trashClaim) ➜ the journal keeps holding', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    stampForeignClaim(ID);
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
});

it('A740 control ៖ the open copy sits on another day ➜ the journal keeps holding', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    setAt(HISTORY + '/' + ID + '/scanDate', getZoneDateKey(NOW + 24 * H, 0));
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
});

it('A740 control ៖ the open copy sits in a pickup-cleanup trash item ➜ the journal keeps holding', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'pickup')();
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
});

/*
 * A741 (A740 review) ៖ a whole-row close of a row that already holds a closed, counted barcode admits that barcode's present key at
 * prepare. The key belongs to a target the close does not change, so it never gated a retirement; before the fix any admitted key held
 * the entry for good after a Delete or Remove. Only a changing target's admitted key keeps it holding.
 */
async function mixedCloseThenPageDies() {
    seedItem(ID, CODES, [CODES[2]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? new Promise<void>(() => {}) : null);
    void toggleCloseStatus(ID);
    await sleep(40);
    expect(pickup.readPickupJournal().map((e) => [e.stage, e.allowedAddKeys]), 'លក្ខខណ្ឌមុន ៖ key កញ្ចប់បិទស្រាប់ត្រូវបាន admit').toEqual([['started', [key(CODES[2])]]]);
    lab.txGate = null;
    firebaseState.authGeneration++;
}

it('A741 ៖ whole close of a row with a counted closed barcode · page dies · another device Deletes the row ➜ the journal retires, the closed key stays', async () => {
    await mixedCloseThenPageDies();
    deleteRowLeavingGap(ID, 'delete')();
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
    expect(pickupKeys()).toEqual([key(CODES[2])]);
});

it('A741 ៖ whole close of a row with a counted closed barcode · page dies · another device Removes an open one ➜ the journal retires without a write', async () => {
    await mixedCloseThenPageDies();
    removeBarcodeElsewhere(CODES[0]);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
    expect(pickupKeys()).toEqual([key(CODES[2])]);
});

it('A741 ៖ whole close of a row with a counted closed barcode · page dies · Delete ➜ restore ➜ the journal retires without a write', async () => {
    await mixedCloseThenPageDies();
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
});

it('A741 control ៖ a changing target holding an admitted key (crafted · new closes refuse it at admission) ➜ the journal keeps holding after a Delete', async () => {
    await closeThenPageDies(CODES[0]);
    const [entry] = pickup.readPickupJournal();
    expect(pickup.patchPickupJournalEntry(entry.id, { allowedAddKeys: [key(CODES[0])] })).toBe(true);
    deleteRowLeavingGap(ID, 'delete')();
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
});

/*
 * A742 (A740 review · A625 ក applied to every reopen shape) ៖ a device reopens a closed row offline; its optimistic «យករួច» write deletes
 * the keys and its page dies before the history transaction leaves. Before it comes back another device scans a new parcel into that
 * row, or Deletes the row and restores it, or Removes the barcode. The barcodes still closed owe their key (present before the reopen,
 * no Reset since) ➜ the recovery writes it back and retires; a barcode open now or in a Remove copy owes none. Before the fix the entry
 * held for good and «យករួច» stayed short by the reopened barcodes.
 */
async function reopenOfflinePageDies(code: string | null) {
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? new Promise<void>(() => {}) : null);
    if (code) void applyBarcodeCloseChange(ID, code, false, {});
    else void toggleCloseStatus(ID);
    await sleep(40);
    expect(pickup.readPickupJournal().map((e) => [e.stage, e.closePlan && e.closePlan.desiredClosed]), 'លក្ខខណ្ឌមុន ៖ journal បើកវិញនៅ').toEqual([['started', false]]);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ ការសរសេរ optimistic លុប key').toEqual(code ? KEYS.filter((k) => k !== key(code)) : []);
    expect(rowState().every(([, closed]: any) => closed), 'លក្ខខណ្ឌមុន ៖ ការបើកវិញមិនដែលចុះ server').toBe(true);
    lab.txGate = null;
    firebaseState.authGeneration++;
}
function scanNewParcelIntoRow() {
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes.push({ code: 'ZZW0009', isClosed: false, cod: 3, dod: 1, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:00:00', locker: 'N/A' });
    setAt(HISTORY + '/' + ID, { ...row, count: row.barcodes.length, isClosed: false, closedAt: null });
}

it('A742 ៖ whole reopen offline · page dies · another device scans a new parcel into the row ➜ the closed barcodes get their keys back, the journal retires', async () => {
    await reopenOfflinePageDies(null);
    scanNewParcelIntoRow();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
    expect(pickupCount()).toBe(3);
    expect(rowState()).toEqual([[CODES[0], true], [CODES[1], true], [CODES[2], true], ['ZZW0009', false]]);
});

it('A742 ៖ whole reopen offline · page dies · another device Deletes the row and restores it ➜ the keys come back, the journal retires', async () => {
    await reopenOfflinePageDies(null);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
    expect(rowState().every(([, closed]: any) => closed)).toBe(true);
});

it('A742 ៖ reopen of one barcode offline · page dies · another device Removes it ➜ no key owed (Remove copy), the journal retires without a write', async () => {
    await reopenOfflinePageDies(CODES[0]);
    removeBarcodeElsewhere(CODES[0]);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
});

it('A742 ៖ reopen of one barcode offline · page dies · another device reopens it in place ➜ no key owed (open), the journal retires without a write', async () => {
    await reopenOfflinePageDies(CODES[0]);
    const row = getAt(HISTORY + '/' + ID);
    const reopened = { ...row.barcodes[0], isClosed: false };
    delete reopened.closedAt;
    reopened.pickupTransition = foreignReopenReceipt(row.barcodes[0]);
    setAt(HISTORY + '/' + ID, { ...row, isClosed: false, closedAt: null, barcodes: [reopened, ...row.barcodes.slice(1)] });
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    for (const root of [HISTORY, TRASH, PICKUP, DAILY, MONTHLY, 'zoew_barcode_registry']) expect(getAt(root)).toEqual(before[root] ?? null);
    expect(pickupKeys()).toEqual(KEYS.filter((k) => k !== key(CODES[0])));
    expect(Object.values(getAt(MIRROR) || {}).some((day: any) => day && day[key(CODES[0])]), 'mirror តាមកញ្ចប់ដែលបើក').toBe(false);
});

it('A742 ៖ the reopen landed, its reply and its pickup write were lost · page dies · another device Deletes and restores the row (receipt gone) ➜ the stale key goes, the journal retires', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [PICKUP + '/'];
    lab.ackLost = [HISTORY + '/' + ID];
    void applyBarcodeCloseChange(ID, CODES[0], false, {});
    await sleep(60);
    expect(rowState()[0], 'លក្ខខណ្ឌមុន ៖ ការបើកវិញចុះ server').toEqual([CODES[0], false]);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key នៅ (ការសរសេរ pickup ជាប់)').toEqual([key(CODES[0])]);
    expect(pickup.readPickupJournal().map((e) => e.transitionKnown === true), 'លក្ខខណ្ឌមុន ៖ គ្មាន ACK ➜ មិនទាន់ដឹង').toEqual([false]);
    lab.hang = [];
    lab.ackLost = [];
    firebaseState.authGeneration++;
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(rowState()[0]).toEqual([CODES[0], false]);
});

it('A742 control ៖ the day record is malformed ➜ the journal keeps holding and writes nothing', async () => {
    await reopenOfflinePageDies(null);
    scanNewParcelIntoRow();
    setAt(PICKUP + '/' + DAY + '/pickedUpBarcodes', true);
    const before = clone(lab.store);
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(lab.store).toEqual(before);
});

it('A742 control ៖ a Reset clears the day after the reopen · another device scans a new parcel ➜ the keys stay cleared, the journal retires', async () => {
    await reopenOfflinePageDies(null);
    scanNewParcelIntoRow();
    await resetPickupDay();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A742 control ៖ the replay fails on the network while the row still accepts it ➜ kept, the next pass reopens the barcodes', async () => {
    await reopenOfflinePageDies(null);
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'បណ្តាញដាច់ ➜ មិនចូលនិវត្តន៍').toBe(1);
    expect(pickupKeys()).toEqual([]);
    lab.txGate = null;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(rowState().every(([, closed]: any) => !closed)).toBe(true);
    expect(pickupKeys()).toEqual([]);
});

it('A742 control ៖ a restore not yet finished (two copies) keeps holding and writes nothing', async () => {
    await reopenOfflinePageDies(null);
    deleteRowLeavingGap(ID, 'delete')();
    const source = getAt(TRASH + '/' + ID);
    restoreRowFromTrash(ID);
    setAt(TRASH + '/' + ID, { ...source, restoreClaim: { token: 'rc_other_device', claimedAt: NOW, targetId: ID } });
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
});

it('A742 control ៖ another operation claims the barcodes of the row (trashClaim) ➜ the journal keeps holding and writes nothing', async () => {
    await reopenOfflinePageDies(null);
    scanNewParcelIntoRow();
    stampForeignClaim(ID);
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
});

it('A742 ៖ the reopen landed, its reply and its pickup write were lost · page dies · another device Removes the open barcode ➜ the stale key goes, the journal retires', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [PICKUP + '/'];
    lab.ackLost = [HISTORY + '/' + ID];
    void applyBarcodeCloseChange(ID, CODES[0], false, {});
    await sleep(60);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key នៅ (ការសរសេរ pickup ជាប់)').toEqual([key(CODES[0])]);
    lab.hang = [];
    lab.ackLost = [];
    firebaseState.authGeneration++;
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes[0].pickupTransition = foreignReopenReceipt(row.barcodes[0], 'pk_foreign_close_then_reopen');
    setAt(HISTORY + '/' + ID, row);
    removeBarcodeElsewhere(CODES[0]);
    expect(trashItems().map((t) => t.barcodes[0].isClosed), 'លក្ខខណ្ឌមុន ៖ copy «ដក» បើក').toEqual([false]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A742 control ៖ the planned lifecycle was purged and the code scanned again (new birth) ➜ the journal keeps holding and writes nothing', async () => {
    await reopenOfflinePageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    setAt(TRASH + '/' + ID, null);
    const again = { code: CODES[0], isClosed: false, cod: 4, dod: 1, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:30:00', locker: 'N/A' };
    setAt(HISTORY + '/r2', { id: 'r2', phone: PHONE, scanDate: DAY, isClosed: false, createdAt: NOW - H, cod: 4, dod: 1, price: 5, count: 1,
        barcode: CODES[0], time: '15:30:00 (' + DAY + ')', barcodes: [again] });
    const before = clone(lab.store);
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(getAt(PICKUP)).toEqual(before[PICKUP]);
});

it('A742 control ៖ the restored row sits on another day ➜ the journal keeps holding and writes nothing', async () => {
    await reopenOfflinePageDies(null);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    setAt(HISTORY + '/' + ID + '/scanDate', getZoneDateKey(NOW + 24 * H, 0));
    const before = clone(lab.store);
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(getAt(PICKUP)).toEqual(before[PICKUP]);
});

it('A742 control ៖ the row is being cleared (Delete all claim) ➜ the journal keeps holding and writes nothing', async () => {
    await reopenOfflinePageDies(null);
    scanNewParcelIntoRow();
    setAt(HISTORY + '/' + ID + '/clearClaim', { token: 'cc_other_device', at: NOW });
    const before = clone(lab.store);
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(getAt(PICKUP)).toEqual(before[PICKUP]);
});

it('A742 control ៖ restore markers still on the restored row keep holding; once cleared the keys come back', async () => {
    await reopenOfflinePageDies(null);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    const restored = getAt(HISTORY + '/' + ID);
    setAt(HISTORY + '/' + ID, { ...restored, restoreClaimId: ID, restoreClaimToken: 'rc_other_device' });
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
    setAt(HISTORY + '/' + ID, restored);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
});

it('A742 control ៖ an untrusted clock stops the replay while the row still takes it ➜ kept; with the clock back the replay reopens the barcodes', async () => {
    await reopenOfflinePageDies(null);
    firebaseState.serverClockTrusted = false;
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'ម៉ោងមិនទុកចិត្ត ➜ មិនចូលនិវត្តន៍ មិនដាក់ key វិញ').toBe(1);
    expect(pickupKeys()).toEqual([]);
    expect(rowState().every(([, closed]: any) => closed)).toBe(true);
    firebaseState.serverClockTrusted = true;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(rowState().every(([, closed]: any) => !closed)).toBe(true);
    expect(pickupKeys()).toEqual([]);
});

it('A742 control ៖ the key write is refused (another writer moved the day) ➜ the journal stays; the next pass writes the keys and retires', async () => {
    await reopenOfflinePageDies(null);
    scanNewParcelIntoRow();
    let bumped = false;
    lab.txGate = (path: string) => {
        if (path === PICKUP + '/' + DAY && !bumped) { bumped = true; bumpPickupRevisionElsewhere(); }
        return null;
    };
    await resumeNow();
    expect(bumped, 'លក្ខខណ្ឌមុន ៖ ការសរសេរ key ត្រូវបានសាក').toBe(true);
    expect(pickup.readPickupJournal().length, 'ការសរសេរត្រូវបដិសេធ ➜ journal នៅ').toBe(1);
    expect(pickupKeys()).toEqual([]);
    lab.txGate = null;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
});

/*
 * A745 (code review of A740 · A742) ៖ the recovery that retires a reopen settled from the server (A742) or a close whose targets all stay
 * open (A740) removed the journal entry without reconciling the daily-collected mirror. A reopen that landed with its reply and its
 * mirror step lost leaves the mirror leaf of a barcode that is open now; when the other device's own mirror step never ran either, the
 * leaf stayed for good and «ប្រមូលបាន» of that day stayed high. The entry now stays until the mirror reconcile answers true, like every
 * other recovery path; a refused mirror write keeps it and counts toward the retry ceiling.
 */
const mirrorHolds = (code: string) => Object.values(getAt(MIRROR) || {}).some((day: any) => !!(day && day[key(code)]));

async function reopenLandsRepliesLost() {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [PICKUP + '/'];
    lab.ackLost = [HISTORY + '/' + ID];
    void applyBarcodeCloseChange(ID, CODES[0], false, {});
    await sleep(60);
    expect(rowState()[0], 'លក្ខខណ្ឌមុន ៖ ការបើកវិញចុះ server').toEqual([CODES[0], false]);
    expect(mirrorHolds(CODES[0]), 'លក្ខខណ្ឌមុន ៖ mirror នៅ (ជំហាន mirror មិនដែលរត់)').toBe(true);
    lab.hang = [];
    lab.ackLost = [];
    firebaseState.authGeneration++;
}

it('A745 ៖ the reopen landed, its reply and its mirror step were lost · another device Deletes and restores the row ➜ the mirror leaf goes, then the journal retires', async () => {
    await reopenLandsRepliesLost();
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(mirrorHolds(CODES[0]), 'កញ្ចប់បើក ➜ គ្មាន mirror').toBe(false);
});

it('A745 ៖ the reopen landed, its reply and its mirror step were lost · another device Removes the open barcode ➜ the mirror leaf goes, then the journal retires', async () => {
    await reopenLandsRepliesLost();
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes[0].pickupTransition = foreignReopenReceipt(row.barcodes[0], 'pk_foreign_close_then_reopen');
    setAt(HISTORY + '/' + ID, row);
    removeBarcodeElsewhere(CODES[0]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(mirrorHolds(CODES[0]), 'copy «ដក» បើក ➜ គ្មាន mirror').toBe(false);
});

it('A745 ៖ the mirror write is refused ➜ the journal stays and counts the refusal; the next pass reconciles and retires', async () => {
    await reopenLandsRepliesLost();
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    lab.refuseMirror = true;
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => e.collectedTries), 'mirror ត្រូវបដិសេធ ➜ journal នៅ').toEqual([1]);
    expect(pickupKeys(), 'key ចាស់ត្រូវលុបរួច').toEqual([]);
    expect(mirrorHolds(CODES[0])).toBe(true);
    lab.refuseMirror = false;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(mirrorHolds(CODES[0])).toBe(false);
});

it('A745 control ៖ the closed barcodes keep their mirror leaf when the keys come back (reopen never landed · Delete ➜ restore)', async () => {
    await reopenOfflinePageDies(null);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
    expect(CODES.map(mirrorHolds), 'កញ្ចប់នៅបិទ ➜ mirror នៅ').toEqual([true, true, true]);
});

it('A745 control ៖ a closed barcode in a Remove copy gets no mirror leaf back (money already deducted)', async () => {
    await reopenOfflinePageDies(CODES[0]);
    removeBarcodeElsewhere(CODES[0]);
    setAt(MIRROR + '/' + getZoneDateKey(NOW - 2 * H, 0) + '/' + key(CODES[0]), null);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
});

it('A745 ៖ close of one barcode · page dies · another device closes and reopens it while a late mirror write of this close left a leaf ➜ the leaf goes, then the journal retires', async () => {
    await closeThenPageDies(CODES[0]);
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes[0].pickupTransition = foreignReopenReceipt(row.barcodes[0]);
    setAt(HISTORY + '/' + ID, row);
    setAt(MIRROR + '/' + getZoneDateKey(NOW, 0) + '/' + key(CODES[0]), { c: 4, d: 1 });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(mirrorHolds(CODES[0]), 'កញ្ចប់បើក ➜ គ្មាន mirror').toBe(false);
});

it('A745 ៖ close · page dies · Delete ➜ restore · the mirror write is refused ➜ the journal stays; the next pass retires', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    setAt(MIRROR + '/' + getZoneDateKey(NOW, 0) + '/' + key(CODES[0]), { c: 4, d: 1 });
    lab.refuseMirror = true;
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => e.collectedTries)).toEqual([1]);
    lab.refuseMirror = false;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(mirrorHolds(CODES[0])).toBe(false);
    expect(openRow()).toBe(true);
});

it('A745 ៖ whole-row close never landed · another device closes one barcode · a stale leaf on an open one ➜ only the open leaf goes, then the journal retires', async () => {
    await closeThenPageDies(null);
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes[1] = { ...row.barcodes[1], isClosed: true, closedAt: NOW - H };
    setAt(HISTORY + '/' + ID, row);
    setAt(MIRROR + '/' + getZoneDateKey(NOW - H, 0) + '/' + key(CODES[1]), { c: 5, d: 1 });
    setAt(MIRROR + '/' + getZoneDateKey(NOW, 0) + '/' + key(CODES[0]), { c: 4, d: 1 });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(CODES.map(mirrorHolds), 'កញ្ចប់ដែលឧបករណ៍ផ្សេងបិទរក្សា mirror · កញ្ចប់បើកគ្មាន').toEqual([false, true, false]);
});
