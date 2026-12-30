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
import { restoreInFlight } from '../../../../ZoeW/src/features/restore';
import { releaseExpiredTrashClaims } from '../../../../ZoeW/src/domain/trash-claim';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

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
/** រាប់ជុំនៃ timer (១ ជុំ ≥ 1ms) មិនមែននាឡិកា ៖ Server ក្លែងឆ្លើយក្នុង ១ ជុំ ➜ ម៉ាស៊ីនដែលផ្អាក 300ms មិនធ្វើឱ្យការរង់ចាំចប់មុនការងាររបស់ App */
const sleep = async (turns: number) => { for (let i = 0; i < turns; i++) await new Promise((r) => setTimeout(r, 1)); };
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

it('the same with a journal entry that carries no plan (older protocol) ➜ it waits as well, then restores the keys', async () => {
    const landTrash = await reopenDuringDelete({ refuseRollback: true });
    const [entry] = pickup.readPickupJournal(), slot = pickup.PICKUP_JOURNAL_V2_PREFIX + entry.id;
    const stored = JSON.parse(appLocalStore.getItem(slot)!);
    expect([entry.outcome, stored.closePlan?.desiredClosed], 'លក្ខខណ្ឌមុន').toEqual(['not-applied', false]);
    delete stored.closePlan;
    appLocalStore.setItem(slot, JSON.stringify(stored));
    await resumeNow();
    expect(pickup.readPickupJournal().map((e) => [e.hold, e.closePlan])).toEqual([['recovery-pending', undefined]]);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expectKeysKept();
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
// 30-day purge before the recovery) must not hold the entry forever: PICKUP_KEY_INFLIGHT_HOLD_MS after the first look that finds the key
// nowhere, on the trusted server clock, the entry retires from truth without re-adding the key, with one Sentry `zone: 'data'` report. An
// untrusted clock keeps holding, and a device clock that jumps while the server clock does not keeps holding too.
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
// refused) · the bound is read on the lower clock bound · the stamp is taken by the first look on a trusted clock that finds the key nowhere
// (a phone that slept for hours still waits its whole time) · a look that finds the key again drops it, so the next gap waits its whole time ·
// a stamp ahead of the server clock is taken again from now (never held forever, never expired at once).
const BOUND = pickup.PICKUP_KEY_INFLIGHT_HOLD_MS;
const MIN = 60 * 1000;
async function reopenWithTrashNeverLanding(look = true) {
    const landTrash = await reopenDuringDelete({ refuseRollback: true });
    landTrash();
    setAt(TRASH + '/' + ID, null);
    expect(inFlightStamps(), 'លក្ខខណ្ឌមុន ៖ មិនទាន់រក ➜ គ្មានត្រារង់ចាំ').toEqual([undefined]);
    if (!look) return;
    await resumeNow();
    expect([journalHolds(), inFlightStamps()], 'លក្ខខណ្ឌមុន ៖ រករួច មិនឃើញ ➜ ត្រារង់ចាំ').toEqual([['recovery-pending'], [NOW]]);
}
const journalHolds = () => pickup.readPickupJournal().map((e: any) => e.hold);
const inFlightStamps = () => pickup.readPickupJournal().map((e: any) => e.inFlightAt);
function refuseDayWrites() {
    const adapter: any = firebaseState.fb, runTransaction = adapter.runTransaction, refusal = { count: 0, end: () => { adapter.runTransaction = runTransaction; } };
    adapter.runTransaction = async (ref: any, updater: any) => {
        if (ref.path !== PICKUP + '/' + DAY) return runTransaction(ref, updater);
        refusal.count++;
        return { committed: false, snapshot: snap(ref, getAt(ref.path)) };
    };
    return refusal;
}

it('A679 review ៖ past the bound the day write is refused ➜ the entry stays and the in-flight report is sent once across resumes', async () => {
    await reopenWithTrashNeverLanding();
    const capture = captureSpy();
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    const refusal = refuseDayWrites();
    await resumeNow();
    expect(refusal.count, 'លក្ខខណ្ឌមុន ៖ ការសរសេរថ្ងៃត្រូវបដិសេធ').toBeGreaterThan(0);
    expect(pickup.readPickupJournal().map((e: any) => e.inFlightExpired), 'entry នៅ ហើយកត់ថារាយការណ៍រួច').toEqual([true]);
    expect(dataReports(capture).length).toBe(1);
    const before = refusal.count;
    await resumeNow();
    expect(refusal.count, 'លក្ខខណ្ឌមុន ៖ resume ទីពីរបានដល់ការសរសេរម្តងទៀត').toBeGreaterThan(before);
    expect(pickup.readPickupJournal().length).toBe(1);
    expect(dataReports(capture).length, 'មិនរាយការណ៍ម្តងទៀតពេល entry នៅ').toBe(1);
    refusal.end();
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

it('A679 review ៖ the phone slept past the bound ➜ the count starts at its first trusted look, then the entry retires after its whole time', async () => {
    await reopenWithTrashNeverLanding(false);
    const capture = captureSpy(), woke = NOW + 3 * BOUND;
    firebaseState.serverClockTrusted = false;
    vi.setSystemTime(new Date(woke - MIN));
    await resumeNow();
    expect([journalHolds(), inFlightStamps()], 'នាឡិកាមិនទុកចិត្ត ➜ រង់ចាំ គ្មានត្រា').toEqual([['recovery-pending'], [undefined]]);
    firebaseState.serverClockTrusted = true;
    vi.setSystemTime(new Date(woke));
    await resumeNow();
    expect([journalHolds(), inFlightStamps()], 'ការរកដំបូង ➜ ចាប់រាប់ពីពេលនេះ').toEqual([['recovery-pending'], [woke]]);
    vi.setSystemTime(new Date(woke + BOUND - MIN));
    await resumeNow();
    expect(pickup.readPickupJournal().length, 'មិនទាន់ហួស ➜ នៅរង់ចាំ').toBe(1);
    expect(dataReports(capture)).toEqual([]);
    vi.setSystemTime(new Date(woke + BOUND + MIN));
    await resumeNow();
    expect(pickup.readPickupJournal(), 'ហួសរយៈពេលពីការរកដំបូង ➜ ចប់').toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(dataReports(capture).length).toBe(1);
});

it('A679 review ៖ a look that finds the key again drops the count ➜ the next gap waits its whole time', async () => {
    await reopenWithTrashNeverLanding();
    const capture = captureSpy(), refusal = refuseDayWrites();
    putKeysBackElsewhere();
    vi.setSystemTime(new Date(NOW + BOUND - MIN));
    await resumeNow();
    expect(refusal.count, 'លក្ខខណ្ឌមុន ៖ រកឃើញ ➜ ដល់ការសរសេរថ្ងៃ').toBeGreaterThan(0);
    expect([pickup.readPickupJournal().length, inFlightStamps()], 'រកឃើញវិញ ➜ លុបត្រា').toEqual([1, [undefined]]);
    const day = getAt(PICKUP + '/' + DAY);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: day.pickupRevision + 1, pickupResetEpoch: day.pickupResetEpoch });
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    await resumeNow();
    expect([journalHolds(), inFlightStamps()], 'បាត់ម្តងទៀត ➜ ចាប់រាប់ថ្មី').toEqual([['recovery-pending'], [NOW + BOUND + MIN]]);
    expect(dataReports(capture)).toEqual([]);
    refusal.end();
});

it('A679 review ៖ a stamp ahead of the server clock is taken again from now ➜ held, then retires past the bound from the new stamp', async () => {
    await reopenWithTrashNeverLanding();
    const capture = captureSpy();
    expect(pickup.patchPickupJournalEntry(pickup.readPickupJournal()[0].id, { inFlightAt: NOW + H }), 'លក្ខខណ្ឌមុន ៖ ត្រានៅអនាគត').toBe(true);
    await resumeNow();
    expect([journalHolds(), inFlightStamps()], 'ត្រាអនាគត ➜ នៅរង់ចាំ មិនចប់ភ្លាម · ត្រាថ្មីពីពេលនេះ').toEqual([['recovery-pending'], [NOW]]);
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
    setAt(HISTORY + '/' + ID, rest.length ? { ...row, barcodes: rest, count: rest.length, barcode: rest[0].code } : null);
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
 * hold it; the planned lifecycle found nowhere while its barcode is still registered (Delete gap) keeps holding (A740 · owner decision ក · A952).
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

it('A952 ៖ close never landed · the parcel was deleted for good and its code scanned again (new birth) ➜ the journal retires, the new parcel is not counted', async () => {
    await closeThenPageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    setAt(TRASH + '/' + ID, null);
    const again = { code: CODES[0], isClosed: false, cod: 4, dod: 1, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:30:00', locker: 'N/A' };
    setAt(HISTORY + '/r2', { id: 'r2', phone: PHONE, scanDate: DAY, isClosed: false, createdAt: NOW - H, cod: 4, dod: 1, price: 5, count: 1,
        barcode: CODES[0], time: '15:30:00 (' + DAY + ')', barcodes: [again] });
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(getAt(HISTORY)).toEqual(before[HISTORY]);
    expect(getAt(PICKUP)).toEqual(before[PICKUP]);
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

it('A952 ៖ the target came back restored and another device closed it, its key is counted ➜ nothing is owed, the journal retires and that key stays', async () => {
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
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([key(CODES[0])]);
});

/*
 * A740 (owner decision ក) ៖ a device closes an open barcode offline and its page dies; before it comes back another device Deletes or
 * Removes that barcode and restores it, or closes and reopens it in place. Every changing target is open, found once, in its planned
 * lifecycle (same birth · same day) ➜ no pickup key is owed whether or not the close ever landed ➜ the entry retires without a write.
 * Before the fix it held «recovery-pending» for good. Controls keep holding: the lifecycle found nowhere, a closed target nobody can prove, a restore not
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

it('A952 ៖ reopen lost · the parcel was deleted for good and its code scanned again (new birth) ➜ the journal retires and writes nothing', async () => {
    await reopenOfflinePageDies(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    setAt(TRASH + '/' + ID, null);
    const again = { code: CODES[0], isClosed: false, cod: 4, dod: 1, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:30:00', locker: 'N/A' };
    setAt(HISTORY + '/r2', { id: 'r2', phone: PHONE, scanDate: DAY, isClosed: false, createdAt: NOW - H, cod: 4, dod: 1, price: 5, count: 1,
        barcode: CODES[0], time: '15:30:00 (' + DAY + ')', barcodes: [again] });
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(getAt(HISTORY)).toEqual(before[HISTORY]);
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

/*
 * A952 (labs closestuck · closetwo on the real app, both backends) ៖ a phone closes or reopens a row and loses its line and its page; another
 * phone then works on ONE parcel of that row, or deletes it for good. The recovery wanted every parcel of the plan in one state (all open, or
 * all still carrying this phone's receipt) and held for ever otherwise ➜ the note «⏳ ការផ្ទៀងទិន្នន័យ» never left, and a close that landed
 * with its answer lost never counted the parcel that stayed closed. Each parcel is now settled by itself from what the server holds: gone for
 * good (found nowhere and released from the registry, or scanned again with a later birth) ➜ nothing owed · open ➜ no key · closed with a
 * complete receipt of the same Reset epoch ➜ its key. Unknown stays unknown: registered but found nowhere (Delete gap), a closed parcel nobody
 * can prove, a claim, a receipt that does not match its barcode.
 */
function purgeForGood(...codes: string[]) {
    for (const [id, item] of Object.entries(getAt(TRASH) || {}) as [string, any][]) {
        const rest = item.barcodes.filter((b: any) => !codes.includes(b.code));
        setAt(TRASH + '/' + id, rest.length ? { ...item, barcodes: rest, count: rest.length } : null);
    }
    codes.forEach((code) => setAt('zoew_barcode_registry/' + key(code), null));
}
const mirrorKeys = () => CODES.filter(mirrorHolds);
function scanAgain(code: string, closed: boolean, day = DAY) {
    const again: any = { code, isClosed: closed, cod: 9, dod: 2, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:30:00', locker: 'N/A', ...(closed ? { closedAt: NOW - H / 2 } : {}) };
    setAt(HISTORY + '/r2', { id: 'r2', phone: PHONE, scanDate: day, isClosed: closed, ...(closed ? { closedAt: again.closedAt } : {}), createdAt: NOW - H, cod: 9, dod: 2, price: 11, count: 1,
        barcode: code, time: '15:30:00 (' + DAY + ')', barcodes: [again] });
    setAt('zoew_barcode_registry/' + key(code), true);
}
async function closeLandsAnswerLost(code: string | null = null) {
    seedItem(ID, CODES, []);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.ackLost = [HISTORY + '/' + ID];
    if (code) void applyBarcodeCloseChange(ID, code, true, {});
    else void toggleCloseStatus(ID);
    await sleep(40);
    const changed = code ? [code] : CODES;
    expect(rowState(), 'លក្ខខណ្ឌមុន ៖ ការបិទចុះ server').toEqual(CODES.map((c) => [c, changed.includes(c)]));
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ គ្មានចម្លើយ ➜ គ្មាន key').toEqual([]);
    expect(pickup.readPickupJournal().map((e) => e.transitionKnown === true), 'លក្ខខណ្ឌមុន ៖ មិនទាន់ដឹង').toEqual([false]);
    lab.ackLost = [];
    firebaseState.authGeneration++;
}
function closeElsewhere(code: string, counted = true) {
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes = row.barcodes.map((b: any) => {
        if (b.code !== code) return b;
        const closed: any = { ...b, isClosed: true, closedAt: NOW + 6000 };
        closed.pickupTransition = { ...foreignReopenReceipt(b, 'pk_foreign_close'), closed: true, closedAt: closed.closedAt };
        return closed;
    });
    setAt(HISTORY + '/' + ID, row);
    if (!counted) return;
    const day = getAt(PICKUP + '/' + DAY) || {}, metadata = pickup.pickupMetadata(day);
    const set = { ...(day.pickedUpBarcodes || {}), [key(code)]: PHONE };
    setAt(PICKUP + '/' + DAY, { ...day, pickedUpBarcodes: set, packagesPickedUp: Object.keys(set).length, pickedUpPhones: { [PHONE]: Object.keys(set).length },
        pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
}
function reopenElsewhere(code: string) {
    const row = getAt(HISTORY + '/' + ID);
    row.isClosed = false; delete row.closedAt;
    row.barcodes = row.barcodes.map((b: any) => {
        if (b.code !== code) return b;
        const open = { ...b, isClosed: false, pickupTransition: foreignReopenReceipt(b, 'pk_foreign_reopen') };
        delete open.closedAt;
        return open;
    });
    setAt(HISTORY + '/' + ID, row);
}
const keysOf = (...codes: string[]) => codes.map(key).sort();
const dropMoney = (code: string) => Object.keys(getAt(MIRROR) || {}).forEach((day) => setAt(MIRROR + '/' + day + '/' + key(code), null));

it.each<[string, () => void, string[]]>([
    ['Removes one', () => removeBarcodeElsewhere(CODES[0]), [CODES[1], CODES[2]]],
    ['Removes one for good', () => { removeBarcodeElsewhere(CODES[0]); purgeForGood(CODES[0]); }, [CODES[1], CODES[2]]],
    ['reopens one', () => reopenElsewhere(CODES[0]), [CODES[1], CODES[2]]],
    ['Removes one and reopens another', () => { removeBarcodeElsewhere(CODES[0]); reopenElsewhere(CODES[1]); }, [CODES[2]]],
    ['scans a new parcel into the row', () => scanNewParcelIntoRow(), CODES],
    ['Removes one for good, then Deletes the row', () => { removeBarcodeElsewhere(CODES[0]); purgeForGood(CODES[0]); deleteRowLeavingGap(ID, 'delete')(); }, [CODES[1], CODES[2]]],
    ['Deletes the row for good', () => { deleteRowLeavingGap(ID, 'delete')(); purgeForGood(...CODES); }, []]
])('A952 ៖ a whole close landed, its answer was lost · page dies · another device %s ➜ the parcels that stay closed are counted, the journal retires', async (_name, act, counted) => {
    await closeLandsAnswerLost();
    act();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...counted));
    expect(pickupCount() || 0).toBe(counted.length);
    expect(mirrorKeys(), 'លុយយករួចតាម key').toEqual(counted);
});

it('A952 ៖ the close landed, its answer was lost · a Reset clears the day · another device Removes one ➜ nothing is counted again, the journal retires', async () => {
    await closeLandsAnswerLost();
    removeBarcodeElsewhere(CODES[0]);
    await resetPickupDay();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it.each<[string, () => void]>([
    ['Deletes the row for good', () => { deleteRowLeavingGap(ID, 'delete')(); purgeForGood(...CODES); }],
    ['Removes one for good and Deletes the rest', () => { removeBarcodeElsewhere(CODES[0]); purgeForGood(CODES[0]); deleteRowLeavingGap(ID, 'delete')(); }],
    ['Removes one and closes another', () => { removeBarcodeElsewhere(CODES[0]); purgeForGood(CODES[2]); closeElsewhere(CODES[1]); removeBarcodeElsewhere(CODES[2]); }]
])('A952 ៖ a whole close never landed · page dies · another device %s ➜ the journal retires and writes no key of its own', async (_name, act) => {
    await closeThenPageDies(null);
    act();
    const before = pickupKeys();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(before);
});

it('A952 ៖ a close never landed · another device closed the parcel, its key is still on the way ➜ the key follows the receipt, the journal retires', async () => {
    await closeThenPageDies(null);
    removeBarcodeElsewhere(CODES[0]);
    closeElsewhere(CODES[1], false);
    closeElsewhere(CODES[2]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1], CODES[2]));
});

async function reopenLandsAnswerLost(code: string | null = null) {
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.ackLost = [HISTORY + '/' + ID];
    if (code) void applyBarcodeCloseChange(ID, code, false, {});
    else void toggleCloseStatus(ID);
    await sleep(40);
    const changed = code ? [code] : CODES;
    expect(rowState(), 'លក្ខខណ្ឌមុន ៖ ការបើកវិញចុះ server').toEqual(CODES.map((c) => [c, !changed.includes(c)]));
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key ត្រូវលុប').toEqual(keysOf(...CODES.filter((c) => !changed.includes(c))));
    expect(mirrorKeys(), 'លក្ខខណ្ឌមុន ៖ លុយយករួចនៅ').toEqual(CODES);
    expect(pickup.readPickupJournal().map((e) => e.transitionKnown === true), 'លក្ខខណ្ឌមុន ៖ មិនទាន់ដឹង').toEqual([false]);
    lab.ackLost = [];
    firebaseState.authGeneration++;
}
async function reopenCutAtList(refused: boolean) {
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [HISTORY + '/'];
    void toggleCloseStatus(ID);
    await sleep(40);
    expect(rowState(), 'លក្ខខណ្ឌមុន ៖ ជួរមិនទាន់ប្តូរ').toEqual(CODES.map((c) => [c, true]));
    expect(pickup.readPickupJournal().map((e) => e.transitionKnown === true), 'លក្ខខណ្ឌមុន ៖ មិនទាន់ដឹង').toEqual([false]);
    if (refused) expect(pickup.patchPickupJournalEntry(pickup.readPickupJournal()[0].id, { transitionKnown: true, outcome: 'not-applied' })).toBe(true);
    lab.hang = [];
    firebaseState.authGeneration++;
}
async function changeLandsKnown(closing: boolean, hang: string[], before: () => Promise<void> = async () => {}) {
    seedItem(ID, CODES, closing ? [] : CODES);
    await before();
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = hang;
    void toggleCloseStatus(ID);
    await sleep(60);
    expect(rowState().every(([, closed]: any) => closed === closing), 'លក្ខខណ្ឌមុន ៖ ចុះ server').toBe(true);
    expect(pickup.readPickupJournal().map((e) => [e.transitionKnown, e.pickupDone === true]), 'លក្ខខណ្ឌមុន ៖ ដឹងថាចុះ').toEqual([[true, !hang.includes(PICKUP + '/')]]);
    lab.hang = [];
    firebaseState.authGeneration++;
}
const ZOE_ROOTS = [HISTORY, TRASH, PICKUP, DAILY, MONTHLY, 'zoew_barcode_registry'];
const books = () => ZOE_ROOTS.map((root) => getAt(root));

it.each<[string, () => void, string[]]>([
    ['Removes one', () => removeBarcodeElsewhere(CODES[0]), []],
    ['Removes one for good', () => { removeBarcodeElsewhere(CODES[0]); purgeForGood(CODES[0]); }, []],
    ['closes one again', () => closeElsewhere(CODES[0]), [CODES[0]]],
    ['closes one again, its key is still on the way', () => closeElsewhere(CODES[0], false), [CODES[0]]],
    ['closes one again, its key and its money are still on the way', () => { closeElsewhere(CODES[0], false); dropMoney(CODES[0]); }, [CODES[0]]],
    ['Removes one and closes another again', () => { removeBarcodeElsewhere(CODES[0]); closeElsewhere(CODES[1]); }, [CODES[1]]],
    ['Removes one for good and closes another again', () => { removeBarcodeElsewhere(CODES[0]); purgeForGood(CODES[0]); closeElsewhere(CODES[1]); }, [CODES[1]]],
    ['scans a new parcel into the row', () => scanNewParcelIntoRow(), []],
    ['Deletes the row', () => deleteRowLeavingGap(ID, 'delete')(), []]
])('A952 ៖ a whole reopen landed, its answer was lost · page dies · another device %s ➜ only the parcels closed again count, the money of the reopened ones goes, the journal retires', async (_name, act, counted) => {
    await reopenLandsAnswerLost();
    act();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...counted));
    expect(pickupCount() || 0).toBe(counted.length);
    expect(mirrorKeys(), 'លុយយករួចតាម key').toEqual(counted);
});

it.each<[string, () => Promise<void>]>([
    ['its answer was lost', async () => { await reopenLandsAnswerLost(); }],
    ['it was still on its way when the row went (the count write arrived late)', async () => { await reopenCutAtList(false); }],
    ['the server refused it, the rollback of its count write was cut', async () => { await reopenCutAtList(true); }]
])('A952 ៖ a reopen nobody can prove landed (%s), the row was deleted for good ➜ the count follows the money that stayed: the parcels are counted as before, the journal retires', async (_name, begin) => {
    await begin();
    expect([pickupKeys(), mirrorKeys()], 'លក្ខខណ្ឌមុន ៖ key ត្រូវលុប លុយនៅ').toEqual([[], CODES]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([KEYS, CODES]);
    expect([pickupCount(), (getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones]).toEqual([3, { [PHONE]: 3 }]);
});
it.each<[string, () => Promise<void> | void, string[]]>([
    ['a Reset came after it', async () => { deleteRowLeavingGap(ID, 'delete')(); purgeForGood(...CODES); await resetPickupDay(); }, []],
    ['they were Removed for good (their money went)', () => { CODES.forEach(removeOneForGood); }, []],
    ['one was Removed for good, the rest deleted for good', () => { removeOneForGood(CODES[0]); deleteRowLeavingGap(ID, 'delete')(); purgeForGood(...CODES); }, [CODES[1], CODES[2]]],
    ['one is a new parcel on another day now, picked up there', () => { deleteRowLeavingGap(ID, 'delete')(); purgeForGood(...CODES); dropMoney(CODES[1]); dropMoney(CODES[2]); scanAgain(CODES[0], true, getZoneDateKey(NOW + 24 * H, 0)); }, []],
    ['the mirror no longer keeps that day', () => { deleteRowLeavingGap(ID, 'delete')(); purgeForGood(...CODES); vi.setSystemTime(new Date(NOW + 7 * 24 * H)); }, []]
])('A952 control ៖ a reopen nobody can prove landed · %s ➜ only a parcel whose money stayed is counted again', async (_name, act, counted) => {
    await reopenCutAtList(false);
    await act();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...counted));
});
it('A952 control ៖ picked up before a Reset, then a reopen nobody can prove landed · deleted for good ➜ not counted at the start, not counted now', async () => {
    seedItem(ID, CODES, CODES);
    await resetPickupDay();
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [HISTORY + '/'];
    void toggleCloseStatus(ID);
    await sleep(40);
    lab.hang = [];
    firebaseState.authGeneration++;
    expect(pickup.readPickupJournal().map((e) => [e.transitionKnown === true, e.allowedAddKeys]), 'លក្ខខណ្ឌមុន').toEqual([[false, []]]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], CODES]);
});

it('A952 ៖ a reopen that never landed · the parcels were deleted for good with their keys counted ➜ the journal retires, keys and money stay (picked up before)', async () => {
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [PICKUP + '/', HISTORY + '/'];
    void toggleCloseStatus(ID);
    await sleep(40);
    lab.hang = [];
    firebaseState.authGeneration++;
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    const before = clone(lab.store);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(lab.store).toEqual(before);
    expect([pickupKeys(), mirrorKeys()]).toEqual([KEYS, CODES]);
});

it('A952 ៖ a reopen known to have landed, its money write lost · the parcels were deleted for good ➜ the collected money of the reopened parcels goes', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    expect([pickupKeys(), mirrorKeys()], 'លក្ខខណ្ឌមុន').toEqual([[], CODES]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], []]);
});

it('A952 ៖ the same, but another device had closed one again before the row was deleted for good (its key is counted) ➜ that key and its money stay', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[1]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([keysOf(CODES[1]), [CODES[1]]]);
});

it('A952 ៖ the money write of an ended reopen is refused ➜ the journal stays, the next pass finishes', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    lab.refuseMirror = true;
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => e.collectedTries)).toEqual([1]);
    lab.refuseMirror = false;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(mirrorKeys()).toEqual([]);
});

it('A952 ៖ parcels picked up before a Reset, then reopened (known to have landed, its money write lost) and deleted for good ➜ their collected money goes', async () => {
    await changeLandsKnown(false, [MIRROR + '/'], resetPickupDay);
    expect([pickupKeys(), mirrorKeys(), pickup.readPickupJournal()[0].allowedAddKeys], 'លក្ខខណ្ឌមុន ៖ មិនរាប់ពេលចាប់ផ្តើម').toEqual([[], CODES, []]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], []]);
});

it('A952 ៖ a reopen known to have landed, its money write lost · another device closed one again, its key is still on the way ➜ the money of that parcel stays, its key is left to that device', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[1], false);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], [CODES[1]]]);
});

it('A952 ៖ the same, but the parcels were deleted for good and one was scanned again and picked up (no receipt, its key is still on the way) ➜ the money of the new parcel stays', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    const again = { code: CODES[0], isClosed: true, closedAt: NOW - H / 2, cod: 9, dod: 2, isDeducted: false, isFromDeletion: false, createdAt: NOW - H, time: '15:30:00', locker: 'N/A' };
    setAt(HISTORY + '/r2', { id: 'r2', phone: PHONE, scanDate: DAY, isClosed: true, closedAt: again.closedAt, createdAt: NOW - H, cod: 9, dod: 2, price: 11, count: 1,
        barcode: CODES[0], time: '15:30:00 (' + DAY + ')', barcodes: [again] });
    setAt('zoew_barcode_registry/' + key(CODES[0]), true);
    setAt(MIRROR + '/' + getZoneDateKey(again.closedAt, 0) + '/' + key(CODES[0]), { c: 9, d: 2 });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(mirrorKeys()).toEqual([CODES[0]]);
    expect(getAt(MIRROR + '/' + getZoneDateKey(again.closedAt, 0) + '/' + key(CODES[0]))).toEqual({ c: 9, d: 2 });
});

it('A952 control ៖ a reopen known to have landed, its money write lost · another device closed one again, a Reset cleared the count, the row was deleted for good ➜ nobody can tell any more: the journal retires, the money stays', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[1]);
    await resetPickupDay();
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], CODES]);
});

it('A952 control ៖ a whole close landed beside a parcel picked up earlier · another device reopened that parcel and deleted it for good, its money write still to come ➜ this journal leaves that money alone', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.ackLost = [HISTORY + '/' + ID];
    void toggleCloseStatus(ID);
    await sleep(40);
    lab.ackLost = [];
    firebaseState.authGeneration++;
    expect(rowState(), 'លក្ខខណ្ឌមុន ៖ ការបិទចុះ server').toEqual(CODES.map((c) => [c, true]));
    reopenElsewhere(CODES[0]);
    removeBarcodeElsewhere(CODES[0]);
    purgeForGood(CODES[0]);
    const day = getAt(PICKUP + '/' + DAY), metadata = pickup.pickupMetadata(day);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1], CODES[2]));
    expect(mirrorKeys()).toEqual(CODES);
});

/*
 * A952 (lab closetwo, both backends) ៖ the reopen landed and the line went before its count was written; another phone then Removes one of the
 * open parcels (its money leaf goes, the key it cannot know about stays) and deletes it for good. Nothing on the server names that parcel any
 * more, so its key stayed in «យករួច» for ever without its money. Every close writes a leaf in the collected mirror (`{ c: 0, d: 0 }` too) ➜
 * counted, gone for good and no leaf since it was closed = the key this reopen still owes. With a leaf it was picked up again ➜ it stays.
 */
const removeOneForGood = (code: string) => { removeBarcodeElsewhere(code); dropMoney(code); purgeForGood(code); };
const REOPEN_CUT_AT_COUNT = [PICKUP + '/', MIRROR + '/'];
async function reopenCutAtCount(known: boolean) {
    if (known) { await changeLandsKnown(false, REOPEN_CUT_AT_COUNT); return; }
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.ackLost = [HISTORY + '/' + ID];
    lab.hang = REOPEN_CUT_AT_COUNT;
    void toggleCloseStatus(ID);
    await sleep(60);
    expect(pickup.readPickupJournal().map((e) => e.transitionKnown === true), 'លក្ខខណ្ឌមុន ៖ មិនទាន់ដឹង').toEqual([false]);
    lab.ackLost = [];
    lab.hang = [];
    firebaseState.authGeneration++;
}
it.each<[string, boolean, () => void, string[]]>([
    ['known to have landed · Removes one for good', true, () => removeOneForGood(CODES[0]), []],
    ['known to have landed · Removes one for good, closes another again', true, () => { removeOneForGood(CODES[0]); closeElsewhere(CODES[1]); }, [CODES[1]]],
    ['known to have landed · Removes them all for good, one by one', true, () => CODES.forEach(removeOneForGood), []],
    ['known to have landed · Removes one for good, its code is scanned again (open)', true, () => { removeOneForGood(CODES[0]); scanAgain(CODES[0], false); }, []],
    ['answer lost · Removes one for good', false, () => removeOneForGood(CODES[0]), []],
    ['answer lost · Removes one for good, closes another again', false, () => { removeOneForGood(CODES[0]); closeElsewhere(CODES[1]); }, [CODES[1]]],
    ['answer lost · Removes them all for good, one by one', false, () => CODES.forEach(removeOneForGood), []],
    ['answer lost · Removes one for good, its code is scanned again (open)', false, () => { removeOneForGood(CODES[0]); scanAgain(CODES[0], false); }, []]
])('A952 ៖ a whole reopen cut before its count · %s ➜ the key of the parcel that is gone goes too, count and money agree, the journal retires', async (_name, known, act, counted) => {
    await reopenCutAtCount(known);
    expect([pickupKeys(), mirrorKeys()], 'លក្ខខណ្ឌមុន ៖ key និងលុយនៅគ្រប់').toEqual([KEYS, CODES]);
    act();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...counted));
    expect(pickupCount() || 0).toBe(counted.length);
    expect(mirrorKeys(), 'លុយយករួចតាម key').toEqual(counted);
});
it.each<[string, () => void, string[]]>([
    ['was closed again the same day before it was deleted for good (its money is there)', () => { removeOneForGood(CODES[1]); removeOneForGood(CODES[2]); closeElsewhere(CODES[0]); deleteRowLeavingGap(ID, 'delete')(); purgeForGood(CODES[0]); }, [CODES[0]]],
    ['was closed again the next day before it was deleted for good (its money sits on that day)', () => {
        CODES.forEach(removeOneForGood);
        vi.setSystemTime(new Date(NOW + 26 * H));
        setAt(MIRROR + '/' + getZoneDateKey(NOW + 25 * H, 0) + '/' + key(CODES[0]), { c: 0, d: 0 });
    }, [CODES[0]]],
    ['was scanned again and closed, the money of the new parcel is still on the way', () => { CODES.forEach(removeOneForGood); scanAgain(CODES[0], true); }, [CODES[0]]],
    ['was reopened longer ago than the mirror keeps its days (nobody can tell any more)', () => { CODES.forEach(removeOneForGood); vi.setSystemTime(new Date(NOW + 8 * 24 * H)); }, CODES]
])('A952 control ៖ a whole reopen cut before its count · a parcel that is gone %s ➜ its key stays, the journal retires', async (_name, act, counted) => {
    await reopenCutAtCount(true);
    act();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...counted));
});
it('A952 control ៖ a whole reopen counted, its money write lost · another device picked one up again and deleted it for good, its money is still on the way ➜ its key stays', async () => {
    await changeLandsKnown(false, [MIRROR + '/']);
    closeElsewhere(CODES[0]);
    dropMoney(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0]));
});
it('A952 control ៖ a Reset came after a whole reopen cut before its count · one is Removed for good, another device counts a parcel after the Reset ➜ this journal writes no count', async () => {
    await reopenCutAtCount(true);
    CODES.forEach(removeOneForGood);
    await resetPickupDay();
    const day = getAt(PICKUP + '/' + DAY), metadata = pickup.pickupMetadata(day);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [key(CODES[0])]: PHONE }, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0]));
});
it('A952 control ៖ parcels picked up before a Reset, then reopened (cut before the count) · another device picked one up again and deleted it for good, its money is still on the way ➜ that key is not this journal\'s', async () => {
    await changeLandsKnown(false, REOPEN_CUT_AT_COUNT, resetPickupDay);
    expect([pickupKeys(), pickup.readPickupJournal()[0].allowedAddKeys], 'លក្ខខណ្ឌមុន ៖ មិនរាប់ពេលចាប់ផ្តើម').toEqual([[], []]);
    closeElsewhere(CODES[0]);
    dropMoney(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0]));
});
it.each<[string, string, () => void, () => void]>([
    ['the collected mirror cannot be read', '', () => { lab.getGate = (path: string) => { if (path.startsWith(MIRROR + '/')) throw new Error('network'); return null; }; }, () => { lab.getGate = null; }],
    ['the server clock is not trusted', 'recovery-pending', () => { firebaseState.serverClockTrusted = false; }, () => { firebaseState.serverClockTrusted = true; }]
])('A952 control ៖ %s ➜ no key goes on a guess, the journal waits; the next pass finishes', async (_name, hold, breakIt, heal) => {
    await reopenCutAtCount(true);
    CODES.forEach(removeOneForGood);
    breakIt();
    await resumeNow();
    expect(journalHoldList()).toEqual([hold]);
    expect(pickupKeys()).toEqual(KEYS);
    heal();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});
it.each<[string, number, string[]]>([['the last day the mirror still keeps', 6, []], ['one day later', 7, CODES]])(
    'A952 ៖ a whole reopen cut before its count · Removed for good · the phone comes back on %s ➜ decided only while the mirror can tell', async (_name, days, counted) => {
    await reopenCutAtCount(true);
    CODES.forEach(removeOneForGood);
    vi.setSystemTime(new Date(NOW + days * 24 * H));
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...counted));
});
it('A952 control ៖ the clock may already be past midnight · another device picked one up again on the new day and deleted it for good ➜ its money of that day is found, its key stays', async () => {
    await reopenCutAtCount(true);
    CODES.forEach(removeOneForGood);
    const midnight = Date.parse(DAY + 'T17:00:00Z');
    expect([getZoneDateKey(midnight - 1, 0), getZoneDateKey(midnight, 0)], 'លក្ខខណ្ឌមុន ៖ ពាក់កណ្តាលអធ្រាត្រនៅហាង').toEqual([DAY, getZoneDateKey(NOW + 24 * H, 0)]);
    setAt(MIRROR + '/' + getZoneDateKey(midnight, 0) + '/' + key(CODES[0]), { c: 4, d: 1 });
    vi.setSystemTime(new Date(midnight - 60000));
    clockLab.widenMs = 5 * 60000;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0]));
});
it('A952 control ៖ a whole close known to have landed, the answer of its count write and its money write were lost · the parcels were deleted for good ➜ they were picked up: the count stays', async () => {
    seedItem(ID, CODES, []);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.ackLost = [PICKUP + '/' + DAY];
    lab.hang = [MIRROR + '/'];
    void toggleCloseStatus(ID);
    await sleep(60);
    expect([pickupKeys(), mirrorKeys(), pickup.readPickupJournal().map((e) => [e.transitionKnown, e.pickupDone === true])], 'លក្ខខណ្ឌមុន').toEqual([KEYS, [], [[true, false]]]);
    lab.ackLost = [];
    lab.hang = [];
    firebaseState.authGeneration++;
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
});
it('A952 control ៖ the closing stamp is a little ahead of this clock, on the next day ➜ the day of the stamp is read all the same: the money is there, the keys stay', async () => {
    await reopenCutAtCount(true);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    vi.setSystemTime(new Date(Date.parse(DAY + 'T00:00:00Z') - 7 * H - 60000));
    expect(getZoneDateKey(Date.now(), 0) < DAY, 'លក្ខខណ្ឌមុន').toBe(true);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([KEYS, CODES]);
});
it('A952 control ៖ the clock may already be on the day the mirror drops ➜ nobody can tell: the keys stay', async () => {
    await reopenCutAtCount(true);
    CODES.forEach(removeOneForGood);
    vi.setSystemTime(new Date(Date.parse(DAY + 'T17:00:00Z') + 6 * 24 * H - 60000));
    clockLab.widenMs = 5 * 60000;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
});
it('A952 control ៖ the clock is not trusted but no parcel is gone for good ➜ the count of the reopened parcels goes at once, only their money waits for the clock', async () => {
    await reopenCutAtCount(true);
    firebaseState.serverClockTrusted = false;
    await resumeNow();
    expect([pickupKeys(), mirrorKeys(), pickup.readPickupJournal().length]).toEqual([[], CODES, 1]);
    firebaseState.serverClockTrusted = true;
    await resumeNow();
    expect([pickupKeys(), mirrorKeys(), pickup.readPickupJournal().length]).toEqual([[], [], 0]);
});
it('A952 control ៖ a whole close nobody can prove landed, beside a parcel picked up earlier · another device reopened that parcel (its money write still to come) and the row was deleted for good ➜ this close counts nothing', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [HISTORY + '/'];
    void toggleCloseStatus(ID);
    await sleep(40);
    lab.hang = [];
    firebaseState.authGeneration++;
    expect(pickup.readPickupJournal().map((e) => [e.closePlan.desiredClosed, e.transitionKnown === true, e.allowedAddKeys]), 'លក្ខខណ្ឌមុន').toEqual([[true, false, keysOf(CODES[0])]]);
    const day = getAt(PICKUP + '/' + DAY), metadata = pickup.pickupMetadata(day);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 0, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});
it('A952 cost ៖ parcels closed today cost one small read each in the collected mirror, never a whole day', async () => {
    await reopenCutAtCount(true);
    CODES.forEach(removeOneForGood);
    const reads: string[] = [];
    lab.getGate = (path: string) => { if (path.startsWith(MIRROR)) reads.push(path); return null; };
    await resumeNow();
    expect(reads.sort()).toEqual(CODES.map((code) => MIRROR + '/' + DAY + '/' + key(code)).sort());
});

it.each<[string, () => Promise<void>]>([
    ['counted when it began', async () => {}],
    ['picked up before a Reset', () => resetPickupDay()]
])('A954 ៖ a reopen known to have landed, its money write lost (parcels %s) · the recovery reads inside another device\'s Delete ➜ it waits for the trash copy, then the money of the reopened parcels goes', async (_name, before) => {
    await changeLandsKnown(false, [MIRROR + '/'], before);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList(), 'ចន្លោះ Delete ➜ រង់ចាំ').toEqual(['recovery-pending']);
    expect(mirrorKeys()).toEqual(CODES);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], []]);
});

it('A954 control ៖ the trash copy never appears ➜ past the bound the journal retires with one report, the money is left alone', async () => {
    const capture = captureSpy();
    await changeLandsKnown(false, [MIRROR + '/']);
    deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    vi.setSystemTime(new Date(NOW + BOUND + MIN));
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], CODES]);
    expect(dataReports(capture)).toHaveLength(1);
});

it('A954 control ៖ a close the server refused (nothing admitted) · the row is inside another device\'s Delete ➜ nothing owed, no wait', async () => {
    await closeThenPageDies(CODES[0]);
    const [entry] = pickup.readPickupJournal();
    expect([entry.allowedAddKeys, pickup.patchPickupJournalEntry(entry.id, { transitionKnown: true, outcome: 'not-applied' })], 'លក្ខខណ្ឌមុន').toEqual([[], true]);
    deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

it('A954 control ៖ a settled close whose count write was refused · its counted neighbour is inside another device\'s Remove ➜ no wait for the neighbour, the owed parcel is counted', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.txGate = (path: string) => (path === HISTORY + '/' + ID ? new Promise<void>(() => {}) : null);
    void toggleCloseStatus(ID);
    await sleep(40);
    firebaseState.authGeneration++;
    removeBarcodeElsewhere(CODES[2]);
    closeElsewhere(CODES[1], false);
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => [e.transitionKnown, e.outcome]), 'លក្ខខណ្ឌមុន').toEqual([[true, 'settled']]);
    lab.txGate = null;
    editRow((row) => { row.barcodes = row.barcodes.filter((b: any) => b.code !== CODES[0]); });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0], CODES[1]));
});

it('A954 ៖ a close known to have landed and counted, its money write lost · the recovery reads inside another device\'s Delete ➜ it waits for the trash copy, then the money of the parcels is there', async () => {
    await changeLandsKnown(true, [MIRROR + '/']);
    expect([pickupKeys(), mirrorKeys()], 'លក្ខខណ្ឌមុន ៖ រាប់រួច គ្មានលុយ').toEqual([KEYS, []]);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList(), 'ចន្លោះ Delete ➜ រង់ចាំ').toEqual(['recovery-pending']);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([KEYS, CODES]);
});

it('A954 ៖ a close known to have landed, its count was never written · the recovery reads inside another device\'s Delete ➜ it waits for the trash copy, then counts the parcels', async () => {
    await changeLandsKnown(true, [PICKUP + '/']);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ មិនទាន់រាប់').toEqual([]);
    const landTrash = deleteRowLeavingGap(ID, 'delete');
    await resumeNow();
    expect(journalHoldList(), 'ចន្លោះ Delete ➜ រង់ចាំ').toEqual(['recovery-pending']);
    expect(pickupKeys()).toEqual([]);
    landTrash();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
    expect(pickupCount()).toBe(KEYS.length);
});

it('A954 control ៖ the row was deleted for good instead ➜ no wait, the journal retires, nothing is counted from memory', async () => {
    const capture = captureSpy();
    await changeLandsKnown(true, [PICKUP + '/']);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
    expect(dataReports(capture)).toEqual([]);
});

it('A954 ៖ a whole close known to have landed · one parcel was deleted for good ➜ the others are counted at once, no wait', async () => {
    await changeLandsKnown(true, [PICKUP + '/']);
    removeBarcodeElsewhere(CODES[2]);
    purgeForGood(CODES[2]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0], CODES[1]));
});

it('A952 ៖ the count write of a settled close is refused once ➜ the journal stays, the next pass counts and retires', async () => {
    await closeLandsAnswerLost();
    removeBarcodeElsewhere(CODES[0]);
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal()).toHaveLength(1);
    expect(pickupKeys()).toEqual([]);
    lab.txGate = null;
    removeBarcodeElsewhere(CODES[1]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[2]));
    expect(mirrorKeys()).toEqual([CODES[2]]);
});

it('A952 control ៖ another device closed another row, its key is still on the way ➜ this journal admits and counts only its own parcels', async () => {
    await closeLandsAnswerLost();
    removeBarcodeElsewhere(CODES[0]);
    const other: any = { ...getAt(HISTORY + '/' + ID).barcodes[0], code: 'ZZW0009' };
    other.pickupTransition = { ...other.pickupTransition, intent: 'pk_foreign_close', itemId: 'r9', code: other.code, changes: 1 };
    setAt(HISTORY + '/r9', { ...getAt(HISTORY + '/' + ID), id: 'r9', barcode: other.code, count: 1, barcodes: [other] });
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => [...e.allowedAddKeys].sort())).toEqual([KEYS]);
    lab.txGate = null;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1], CODES[2]));
});

it('A952 ៖ the count write of a close that never landed is refused once (another device closed the parcel, its key was on the way) ➜ the next pass counts and retires', async () => {
    await closeThenPageDies(null);
    removeBarcodeElsewhere(CODES[0]);
    closeElsewhere(CODES[1], false);
    removeBarcodeElsewhere(CODES[2]);
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY ? Promise.reject(new Error('network')) : null);
    await resumeNow();
    expect(pickup.readPickupJournal().map((e: any) => [e.transitionKnown, e.outcome])).toEqual([[true, 'settled']]);
    lab.txGate = null;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1]));
});

it('A952 ៖ close never landed · another device closed the parcel, deleted the row and restored it (a restore drops the receipt) ➜ counted: the journal retires without a write to rows or counts', async () => {
    await closeThenPageDies(CODES[0]);
    closeElsewhere(CODES[0]);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    expect(getAt(HISTORY + '/' + ID).barcodes[0].pickupTransition, 'លក្ខខណ្ឌមុន ៖ គ្មានបង្កាន់ដៃ').toBeUndefined();
    const before = books();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(books()).toEqual(before);
    expect(pickupKeys()).toEqual(keysOf(CODES[0]));
});

it('A952 control ៖ the same, but the key is not there (the restoring device has not finished) ➜ the journal waits, then retires when the key lands', async () => {
    await closeThenPageDies(CODES[0]);
    closeElsewhere(CODES[0], false);
    deleteRowLeavingGap(ID, 'delete')();
    restoreRowFromTrash(ID);
    const before = books();
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(books()).toEqual(before);
    const day = getAt(PICKUP + '/' + DAY), metadata = pickup.pickupMetadata(day);
    setAt(PICKUP + '/' + DAY, { ...day, pickedUpBarcodes: { [key(CODES[0])]: PHONE }, packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[0]));
});

it('A952 ៖ close never landed · a Reset · another device closed the parcel after it ➜ the journal retires, the new count stays', async () => {
    await closeThenPageDies(CODES[0]);
    await resetPickupDay();
    closeElsewhere(CODES[0]);
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes[0].pickupTransition.epoch = 1;
    setAt(HISTORY + '/' + ID, row);
    const before = books();
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(books()).toEqual(before);
    expect(pickupKeys()).toEqual(keysOf(CODES[0]));
});

it('A952 ៖ a whole close landed, its answer was lost · another device changed the phone of the row ➜ the parcels are counted under the new phone', async () => {
    await closeLandsAnswerLost();
    const row = getAt(HISTORY + '/' + ID);
    setAt(HISTORY + '/' + ID, { ...row, phone: '0123456789' });
    removeBarcodeElsewhere(CODES[0]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect((getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones).toEqual({ '0123456789': 2 });
});

const editRow = (change: (row: any) => void) => { const row = getAt(HISTORY + '/' + ID); change(row); setAt(HISTORY + '/' + ID, row); };
it.each<[string, boolean, () => void]>([
    ['landed · the row is inside another device\'s Delete (registered, found nowhere)', true, () => { deleteRowLeavingGap(ID, 'delete'); }],
    ['landed · one parcel is inside another device\'s Remove', true, () => { removeBarcodeElsewhere(CODES[0]); setAt(TRASH, null); }],
    ['landed · one parcel is claimed by another device', true, () => { removeBarcodeElsewhere(CODES[0]); editRow((row) => Object.assign(row.barcodes[0], { trashClaim: 'tc_other', trashClaimAt: NOW })); }],
    ['landed · two copies of one parcel exist (a restore in flight)', true, () => { removeBarcodeElsewhere(CODES[0]); setAt(TRASH + '/copy', { ...getAt(HISTORY + '/' + ID), id: 'copy', trashReason: 'delete', isFromDeletion: true, deletedAt: NOW }); }],
    ['landed · the day record contradicts itself', true, () => { removeBarcodeElsewhere(CODES[0]); setAt(PICKUP + '/' + DAY + '/packagesPickedUp', 5); }],
    ['landed · its own receipt names another moment', true, () => { removeBarcodeElsewhere(CODES[0]); editRow((row) => { row.barcodes[0].closedAt += 1; }); }],
    ['landed · its own receipts name another number of parcels', true, () => { removeBarcodeElsewhere(CODES[0]); editRow((row) => { row.barcodes.forEach((b: any) => { b.pickupTransition.changes = 2; }); row.barcodes.push(row.barcodes.pop()); }); setAt(TRASH + '/id_remove_' + key(CODES[0]) + '/barcodes/0/pickupTransition/changes', 2); }],
    ['never landed · the parcel is closed, uncounted and without a receipt', false, () => { closeElsewhere(CODES[0], false); editRow((row) => { delete row.barcodes[0].pickupTransition; }); }],
    ['never landed · the parcel is closed and uncounted, its receipt names another moment', false, () => { closeElsewhere(CODES[0], false); editRow((row) => { row.barcodes[0].closedAt += 1; }); }],
    ['never landed · the parcel is closed and counted under another phone', false, () => { closeElsewhere(CODES[0]); setAt(PICKUP + '/' + DAY + '/pickedUpBarcodes/' + key(CODES[0]), '0999'); setAt(PICKUP + '/' + DAY + '/pickedUpPhones', { '0999': 1 }); }],
    ['never landed · the parcel is on another day', false, () => { editRow((row) => { row.scanDate = getZoneDateKey(NOW - 40 * H, 0); }); }]
])('A952 control ៖ a close %s ➜ the journal keeps waiting and writes nothing', async (_name, landed, act) => {
    if (landed) await closeLandsAnswerLost();
    else await closeThenPageDies(CODES[0]);
    act();
    const before = books();
    await resumeNow();
    expect(journalHoldList()).toEqual(['recovery-pending']);
    expect(books()).toEqual(before);
});

it('A952 control ៖ the day changed between the capture and the decision ➜ nothing is written this round, the next one finishes', async () => {
    await closeLandsAnswerLost();
    removeBarcodeElsewhere(CODES[0]);
    let reads = 0;
    lab.getGate = (path: string) => { if (path === PICKUP + '/' + DAY && ++reads === 2) bumpPickupRevisionElsewhere(); return null; };
    await resumeNow();
    lab.getGate = null;
    expect(reads, 'លក្ខខណ្ឌមុន').toBeGreaterThan(1);
    expect(pickup.readPickupJournal()).toHaveLength(1);
    expect(pickupKeys()).toEqual([]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1], CODES[2]));
});

/*
 * A953 (lab closestuck on the real app, both backends) ៖ phone A reopened a parcel; the row changed but the count write never went out and
 * its page died. Until phone A came back, every other phone was refused when the customer took that parcel («⏳ ស្ថានភាព និងស្ថិតិយក …»):
 * the parcel is open while its key is still counted. A key counted for a parcel the server holds open is owed by nobody ➜ the closing
 * phone removes it first (revision compared, lists read after the day) and then closes as usual. The refusal stays when the server says
 * the parcel is closed, when it cannot be read, or when the removal is refused.
 */
const setAside = () => {
    const kept = pickup.readPickupJournal();
    kept.forEach((entry) => appLocalStore.removeItem(pickup.PICKUP_JOURNAL_V2_PREFIX + entry.id));
    pickup.pickupIntentsLive.clear();
    return kept;
};
async function reopenLandsCountLost(code: string | null) {
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = [PICKUP + '/'];
    lab.ackLost = [HISTORY + '/' + ID];
    if (code) void applyBarcodeCloseChange(ID, code, false, {});
    else void toggleCloseStatus(ID);
    await sleep(60);
    expect(rowState(), 'លក្ខខណ្ឌមុន ៖ ការបើកវិញចុះ server').toEqual(CODES.map((c) => [c, code !== null && c !== code]));
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ key នៅរាប់').toEqual(KEYS);
    lab.hang = [];
    lab.ackLost = [];
    firebaseState.authGeneration++;
    const phoneA = setAside();
    expect(phoneA).toHaveLength(1);
    loadViewsFromServer();
    return phoneA;
}
const refusedText = () => uiState.toasts.some((toast: any) => /មិនទាន់ត្រូវគ្នា/.test(toast.msg));

it.each<[string, string | null, () => Promise<any>]>([
    ['one parcel', CODES[0], () => applyBarcodeCloseChange(ID, CODES[0], true, {})],
    ['one parcel of a row reopened as a whole', null, () => applyBarcodeCloseChange(ID, CODES[1], true, {})],
    ['the whole row', null, () => toggleCloseStatus(ID)],
    ['the rest of the row', CODES[2], () => toggleCloseStatus(ID)]
])('A953 ៖ phone A reopened and lost its count write · phone B closes %s ➜ closed and counted once, the money follows; phone A comes back ➜ nothing moves', async (_name, reopened, close) => {
    const phoneA = await reopenLandsCountLost(reopened);
    expect(await close()).toBe(true);
    await sleep(30);
    const closed = CODES.filter((_c, i) => rowState()[i][1]);
    expect(closed.length).toBeGreaterThan(0);
    expect(refusedText()).toBe(false);
    expect(pickup.readPickupJournal()).toEqual([]);
    closed.forEach((code) => expect(pickupKeys()).toContain(key(code)));
    pickup.writePickupJournal(phoneA);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...closed));
    expect(pickupCount()).toBe(closed.length);
    expect((getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones).toEqual({ [PHONE]: closed.length });
    expect(mirrorKeys()).toEqual(closed);
});

it('A953 control ៖ this phone still shows the parcel open, the server holds it closed ➜ refused as before, nothing is written', async () => {
    const phoneA = await reopenLandsCountLost(CODES[0]);
    closeElsewhere(CODES[0]);
    const before = clone(lab.store);
    expect(await applyBarcodeCloseChange(ID, CODES[0], true, {})).toBe(false);
    expect(refusedText()).toBe(true);
    expect(lab.store).toEqual(before);
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(phoneA).toHaveLength(1);
});

it('A953 control ៖ the lists cannot be read ➜ refused, nothing is written, no journal stays', async () => {
    await reopenLandsCountLost(CODES[0]);
    lab.getGate = (path: string) => (path === HISTORY || path === TRASH ? Promise.reject(new Error('network')) : null);
    const before = clone(lab.store);
    expect(await applyBarcodeCloseChange(ID, CODES[0], true, {})).toBe(false);
    expect(lab.store).toEqual(before);
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A953 control ៖ the removal of the stale key is refused ➜ refused as before, the row stays open', async () => {
    await reopenLandsCountLost(CODES[0]);
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY ? Promise.reject(new Error('network')) : null);
    const before = clone(lab.store);
    expect(await applyBarcodeCloseChange(ID, CODES[0], true, {})).toBe(false);
    expect(refusedText()).toBe(true);
    expect(lab.store).toEqual(before);
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A953 ៖ the count write of phone A arrives while phone B looks ➜ phone B closes all the same', async () => {
    await reopenLandsCountLost(CODES[0]);
    let landed = false;
    lab.getGate = (path: string) => {
        if (path !== TRASH || landed) return null;
        landed = true;
        const day = getAt(PICKUP + '/' + DAY), metadata = pickup.pickupMetadata(day), set = { ...day.pickedUpBarcodes };
        delete set[key(CODES[0])];
        setAt(PICKUP + '/' + DAY, { ...day, pickedUpBarcodes: set, packagesPickedUp: 2, pickedUpPhones: { [PHONE]: 2 }, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
        return null;
    };
    expect(await applyBarcodeCloseChange(ID, CODES[0], true, {})).toBe(true);
    await sleep(30);
    expect(landed, 'លក្ខខណ្ឌមុន').toBe(true);
    expect(pickupKeys()).toEqual(KEYS);
    expect(pickupCount()).toBe(KEYS.length);
});

it('A953 control ៖ a third phone picks the parcel up right after phone B read the lists ➜ its count stays, phone B is refused', async () => {
    await reopenLandsCountLost(CODES[0]);
    let picked = false;
    lab.getGate = (path: string) => {
        if (path !== TRASH || picked) return null;
        picked = true;
        return sleep(15).then(() => closeElsewhere(CODES[0]));
    };
    expect(await applyBarcodeCloseChange(ID, CODES[0], true, {})).toBe(false);
    await sleep(30);
    expect(picked, 'លក្ខខណ្ឌមុន').toBe(true);
    expect([pickupKeys(), pickupCount()]).toEqual([KEYS, KEYS.length]);
    expect(rowState().map(([, closed]: any) => closed)).toEqual([true, true, true]);
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A953 cost ៖ an ordinary close, and a whole close beside a counted closed parcel, read no whole list', async () => {
    seedItem(ID, CODES, [CODES[2]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    const roots: string[] = [];
    lab.getGate = (path: string) => { if (path === HISTORY || path === TRASH) roots.push(path); return null; };
    expect(await applyBarcodeCloseChange(ID, CODES[0], true, {})).toBe(true);
    await sleep(30);
    loadViewsFromServer();
    expect(await toggleCloseStatus(ID)).toBe(true);
    await sleep(30);
    expect(roots).toEqual([]);
    expect(pickupKeys()).toEqual(KEYS);
});

/*
 * A992 (lab closetwo, iPhone + Safari on Supabase) ៖ the close landed and the line went while its count and its money were being written.
 * The money write was already in the write journal of the phone. Another phone Removed that parcel (its money leaf goes) and deleted it for
 * good; the first phone came back and sent the money again ➜ «💵 ចំណូលប្រចាំថ្ងៃ» held money for a parcel that no longer exists and that
 * «យករួច» does not count. The same write arrives late from a page that was never closed. The journal of the close still knows the parcel and
 * the moment of the close ➜ gone for good and not counted = the money this close wrote goes too. Counted ➜ it was picked up: the money stays.
 */
const LEAF = MIRROR + '/' + DAY + '/';
const moneySentAgain = (...codes: string[]) => codes.forEach((code) => setAt(LEAF + key(code), { c: 4 + CODES.indexOf(code), d: 1 }));
const uncount = (code: string) => {
    const day = getAt(PICKUP + '/' + DAY), metadata = pickup.pickupMetadata(day), set = { ...(day.pickedUpBarcodes || {}) };
    if (!set[key(code)]) return;
    delete set[key(code)];
    const left = Object.keys(set).length;
    setAt(PICKUP + '/' + DAY, { ...(left ? { pickedUpBarcodes: set, pickedUpPhones: { [PHONE]: left } } : {}), packagesPickedUp: left, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
};
const removedForGood = (code: string) => { removeOneForGood(code); uncount(code); };
const COUNT_LOST = [PICKUP + '/', MIRROR + '/'], MONEY_LOST = [MIRROR + '/'];
it.each<[string, string[], () => void, string[]]>([
    ['its count and its money were lost · another device Removes one for good', COUNT_LOST, () => { removedForGood(CODES[0]); moneySentAgain(...CODES); }, [CODES[1], CODES[2]]],
    ['its money was lost · another device Removes one for good', MONEY_LOST, () => { removedForGood(CODES[0]); moneySentAgain(...CODES); }, [CODES[1], CODES[2]]],
    ['its count and its money were lost · another device Removes them all for good, one by one', COUNT_LOST, () => { CODES.forEach(removedForGood); moneySentAgain(...CODES); }, []],
    ['its money was lost · another device Removes them all for good, one by one', MONEY_LOST, () => { CODES.forEach(removedForGood); moneySentAgain(...CODES); }, []],
    ['its count and its money were lost · another device Deletes the row for good', COUNT_LOST, () => { deleteRowLeavingGap(ID, 'delete')(); purgeForGood(...CODES); moneySentAgain(...CODES); }, []],
    ['its money was lost · another device Removes one for good, its code is scanned again (open)', MONEY_LOST, () => { removedForGood(CODES[0]); scanAgain(CODES[0], false); moneySentAgain(...CODES); }, [CODES[1], CODES[2]]]
])('A992 ៖ a whole close landed, %s · the money write of the first phone arrives after that ➜ the money of the parcel that is gone goes, count and money agree, the journal retires', async (_name, hang, act, counted) => {
    await changeLandsKnown(true, hang);
    expect(mirrorKeys(), 'លក្ខខណ្ឌមុន ៖ លុយមិនទាន់ដល់ server').toEqual([]);
    act();
    expect(mirrorKeys(), 'លក្ខខណ្ឌមុន ៖ លុយមកដល់យឺត').toEqual(CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(...counted));
    expect(pickupCount() || 0).toBe(counted.length);
    expect(mirrorKeys(), 'លុយយករួចតាម key').toEqual(counted);
});
it('A992 ៖ the close of one parcel landed, its count and its money were lost · another device Removes it for good, the money arrives after that ➜ it goes', async () => {
    seedItem(ID, CODES, []);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = COUNT_LOST;
    void applyBarcodeCloseChange(ID, CODES[0], true, {});
    await sleep(60);
    expect(pickup.readPickupJournal().map((e) => e.transitionKnown), 'លក្ខខណ្ឌមុន ៖ ដឹងថាចុះ').toEqual([true]);
    lab.hang = [];
    firebaseState.authGeneration++;
    removedForGood(CODES[0]);
    moneySentAgain(CODES[0]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], []]);
});
it('A992 control ៖ the close was counted, its money was lost and arrives late · another device deleted the row for good ➜ the parcels were picked up: the count and the money stay', async () => {
    await changeLandsKnown(true, MONEY_LOST);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    moneySentAgain(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([KEYS, CODES]);
});
it('A992 control ៖ a Reset cleared the count after the close · the row was deleted for good ➜ a Reset never touches the money, so nobody can tell any more: the money stays', async () => {
    await changeLandsKnown(true, MONEY_LOST);
    await resetPickupDay();
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    moneySentAgain(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], CODES]);
});
it('A992 control ៖ one parcel was Removed for good, its code scanned again and picked up the same day ➜ the money of the new parcel stays', async () => {
    await changeLandsKnown(true, COUNT_LOST);
    CODES.forEach(removedForGood);
    scanAgain(CODES[0], true);
    setAt(LEAF + key(CODES[0]), { c: 9, d: 2 });
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(mirrorKeys()).toEqual([CODES[0]]);
    expect(getAt(LEAF + key(CODES[0]))).toEqual({ c: 9, d: 2 });
});
it('A992 control ៖ a parcel picked up earlier stood in the row · another device reopened it and Removed it for good, its money write still to come ➜ this close leaves that money alone', async () => {
    seedItem(ID, CODES, [CODES[0]]);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    lab.hang = COUNT_LOST;
    void toggleCloseStatus(ID);
    await sleep(60);
    expect(pickup.readPickupJournal().map((e) => e.transitionKnown), 'លក្ខខណ្ឌមុន ៖ ដឹងថាចុះ').toEqual([true]);
    lab.hang = [];
    firebaseState.authGeneration++;
    removeBarcodeElsewhere(CODES[0]);
    purgeForGood(CODES[0]);
    uncount(CODES[0]);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual(keysOf(CODES[1], CODES[2]));
    expect(mirrorKeys()).toEqual(CODES);
});
it('A992 control ៖ the server refuses to take the money away ➜ the journal waits, the next pass finishes', async () => {
    await changeLandsKnown(true, MONEY_LOST);
    CODES.forEach(removedForGood);
    moneySentAgain(...CODES);
    lab.refuseMirror = true;
    await resumeNow();
    expect(pickup.readPickupJournal().map((e) => e.collectedTries)).toEqual([1]);
    expect(mirrorKeys()).toEqual(CODES);
    lab.refuseMirror = false;
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(mirrorKeys()).toEqual([]);
});
it('A992 control ៖ parcels picked up yesterday are reopened today, the money write is lost · another device deletes the row for good ➜ the money of yesterday goes', async () => {
    vi.setSystemTime(new Date(NOW + 24 * H));
    await changeLandsKnown(false, MONEY_LOST);
    expect([getZoneDateKey(Date.now(), 0) === DAY, mirrorKeys()], 'លក្ខខណ្ឌមុន').toEqual([false, CODES]);
    deleteRowLeavingGap(ID, 'delete')();
    purgeForGood(...CODES);
    await resumeNow();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect([pickupKeys(), mirrorKeys()]).toEqual([[], []]);
});

/** A1008/A1009 ៖ a phone claims the row for a Delete and its line dies before the move ➜ the claim stays on the row until that phone returns */
async function heldByAnotherPhone(at: number) {
    seedItem(ID, CODES, CODES);
    await pickup.capturePickupContext(DAY);
    const row = getAt(HISTORY + '/' + ID);
    row.barcodes.forEach((b: any) => { b.trashClaim = 'tc_other_device'; b.trashClaimAt = at; });
    setAt(HISTORY + '/' + ID, row);
    loadViewsFromServer();
}
const claimsLeft = () => (getAt(HISTORY + '/' + ID)?.barcodes || []).filter((b: any) => 'trashClaim' in b || 'trashClaimAt' in b).length;
const texts = () => uiState.toasts.map((t: any) => String(t.msg));
const REOPENS: [string, () => Promise<unknown>, string[]][] = [
    ['one barcode', () => applyBarcodeCloseChange(ID, CODES[0], false, { showModal: false }), CODES.slice(1)],
    ['the whole row', () => toggleCloseStatus(ID), []]
];
it.each(REOPENS)('A1009 ៖ %s reopened while another phone is still deleting it ➜ nothing changes and the message says so, never «changed or deleted»', async (_name, reopen) => {
    await heldByAnotherPhone(NOW - H);
    await reopen();
    await sleep(30);
    expect(texts().filter((t) => t.includes('កំពុងលុប ឬដកមិនទាន់ចប់'))).toHaveLength(1);
    expect(texts().filter((t) => t.includes('ត្រូវបានផ្លាស់ប្តូរ'))).toEqual([]);
    expect([claimsLeft(), pickupKeys(), pickup.readPickupJournal()]).toEqual([CODES.length, KEYS, []]);
    expect(getAt(HISTORY + '/' + ID).barcodes.map((b: any) => b.isClosed)).toEqual([true, true, true]);
});
it.each(REOPENS)('A1008 ៖ %s ៖ that phone never comes back ➜ after the 24 h of its claim any phone frees the row and it can be reopened', async (_name, reopen, stillClosed) => {
    await heldByAnotherPhone(NOW - 25 * H);
    await releaseExpiredTrashClaims();
    loadViewsFromServer();
    expect(claimsLeft()).toBe(0);
    await reopen();
    await sleep(30);
    expect(getAt(HISTORY + '/' + ID).barcodes.filter((b: any) => b.isClosed).map((b: any) => b.code)).toEqual(stillClosed);
    expect([pickupKeys(), pickup.readPickupJournal()]).toEqual([stillClosed.map(key).sort(), []]);
    expect([getAt(DAILY + '/' + DAY), trashItems()]).toEqual([{ codDollar: 100, dodDollar: 10, totalCount: 10 }, []]);
});
