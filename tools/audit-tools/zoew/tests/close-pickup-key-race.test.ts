/**
 * Deep audit 9 · M3 ៖ the close of a row commits on the server, then re-writes the «យករួច» keys of the barcodes the server row holds closed
 * (`reapplyPickupMarks(…, true)`). When another device Removes one of them between that commit and the re-write (its Remove deletes
 * the key), the re-write put the key back ➜ «យករួច» counted a parcel that sits deducted in «ដក» trash (customers +1 when it was the
 * phone's only closed barcode), and the pickup journal (marked done) never healed it. After the re-write commits, the row is read again:
 * a written key whose barcode left the row or is open there is set from fresh server truth (only deleted, never re-added ➜ a Reset stays).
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
import { healPickupKeysLeftRow, PICKUP_HEAL_TRIES, reconcileCollectedHistory } from '../../../../ZoeW/src/domain/collected';
import { toggleIndividualBarcodeClose } from '../../../../ZoeW/src/features/barcode-ops';
import { saveEditedPhone, toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { refTo, setFieldValue } from '../../../../ZoeW/src/app/refs';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { restoreInFlight } from '../../../../ZoeW/src/features/restore';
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
const key = (code: string) => barcodeRegistryKey(code);

const lab = { store: {} as Record<string, any>, hang: [] as string[], txGate: null as null | ((path: string) => Promise<void> | null),
    getGate: null as null | ((path: string) => Promise<void> | null), getFail: false, getHang: false,
    updateGate: null as null | ((paths: string[]) => Promise<void> | null) };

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
            const held = lab.updateGate ? lab.updateGate(paths) : null;
            if (held) await held;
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
const serverBarcode = (id: string, code: string) => ((getAt(HISTORY + '/' + id) || {}).barcodes || []).find((b: any) => b.code === code) || null;
const trashItems = () => Object.entries(getAt(TRASH) || {}).map(([id, item]: [string, any]) => ({ ...item, id }));

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    lab.store = {};
    lab.hang = [];
    lab.txGate = null;
    lab.getGate = null;
    lab.getFail = false;
    lab.getHang = false;
    lab.updateGate = null;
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
    appLocalStore.clear();
});


async function removeOnOtherDevice(id: string, code: string) {
    const row = getAt(HISTORY + '/' + id);
    const moved = row.barcodes.find((b: any) => b.code === code);
    row.barcodes = row.barcodes.filter((b: any) => b.code !== code);
    row.count = row.barcodes.length;
    setAt(HISTORY + '/' + id, row);
    setAt(TRASH + '/rm_' + id, { id: 'rm_' + id, phone: row.phone, scanDate: row.scanDate, trashReason: 'remove', isFromDeletion: false,
        deletedAt: NOW, barcodes: [{ ...moved, isDeducted: true }] });
    const day = getAt(PICKUP + '/' + DAY) || {};
    const set = { ...(day.pickedUpBarcodes || {}) };
    delete set[key(code)];
    const count = Object.keys(set).length;
    const metadata = pickup.pickupMetadata(day);
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: count, pickedUpPhones: count ? { [PHONE]: count } : {}, pickedUpBarcodes: set, pickupRevision: metadata.revision + 1, pickupResetEpoch: metadata.epoch });
}

async function holdPickupWrite(nth: number, during: () => Promise<void>) {
    await pickup.capturePickupContext(DAY);
    let seen = 0;
    lab.txGate = (path: string) => {
        if (path !== PICKUP + '/' + DAY) return null;
        seen++;
        return seen === nth ? during() : null;
    };
}

it('M3 ៖ whole-row close · another device Removes one closed barcode before the re-write ➜ its key does not come back', async () => {
    seedItem('c1', ['ZZP0001', 'ZZP0002'], []);
    loadViewsFromServer();
    await holdPickupWrite(2, () => removeOnOtherDevice('c1', 'ZZP0001'));
    await toggleCloseStatus('c1');
    await sleep(40);
    expect(serverBarcode('c1', 'ZZP0002')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបិទ commit').toBe(true);
    expect(trashItems().map((t) => t.trashReason), 'លក្ខខណ្ឌមុន ៖ ឧបករណ៍ផ្សេងដក ZZP0001').toEqual(['remove']);
    expect(pickupKeys()).toEqual([key('ZZP0002')]);
    expect(pickupCount()).toBe(1);
    expect((getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones).toEqual({ [PHONE]: 1 });
});

it('M3 ៖ single-barcode close · another device Removes it before the re-write ➜ no key', async () => {
    seedItem('c2', ['ZZQ0001', 'ZZQ0002'], []);
    loadViewsFromServer();
    await holdPickupWrite(2, () => removeOnOtherDevice('c2', 'ZZQ0001'));
    await toggleIndividualBarcodeClose('c2', 'ZZQ0001');
    await sleep(40);
    expect(trashItems().map((t) => t.trashReason), 'លក្ខខណ្ឌមុន').toEqual(['remove']);
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount()).toBe(0);
});

// A626 ៖ `deleteSingleItem()` removes the row from history first and writes its «លុប» trash copy after that commit. A heal that reads
// in between finds the barcode nowhere ➜ it deleted the key, and the trash copy then held the barcode closed without it (CI emu run 1).
function deleteInTransitOnOtherDevice(id: string) {
    const row = getAt(HISTORY + '/' + id);
    setAt(HISTORY + '/' + id, null);
    return () => setAt(TRASH + '/' + id, { ...row, trashReason: 'delete', isFromDeletion: true, deletedAt: NOW,
        barcodes: row.barcodes.map((b: any) => ({ ...b, isFromDeletion: true })) });
}

it.each([['single', 'ZZD0001'], ['whole', 'ZZD0101']])('A626 ៖ %s close · another device Deletes the row (trash copy not yet written when the heal reads) ➜ the key stays', async (mode, code) => {
    const id = 'd_' + mode;
    seedItem(id, [code], []);
    loadViewsFromServer();
    let landTrash: () => void = () => {};
    await holdPickupWrite(2, async () => { landTrash = deleteInTransitOnOtherDevice(id); });
    if (mode === 'single') await toggleIndividualBarcodeClose(id, code);
    else await toggleCloseStatus(id);
    await sleep(40);
    expect(getAt(HISTORY + '/' + id), 'លក្ខខណ្ឌមុន ៖ ជួរចេញពី history ពេល heal អាន').toBeNull();
    expect(trashItems(), 'លក្ខខណ្ឌមុន ៖ copy ធុងសំរាមមិនទាន់ចុះ').toEqual([]);
    landTrash();
    expect(trashItems().map((t) => [t.trashReason, t.barcodes[0].isClosed])).toEqual([['delete', true]]);
    expect(pickupKeys()).toEqual([key(code)]);
    expect(pickupCount()).toBe(1);
    expect((getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones).toEqual({ [PHONE]: 1 });
});

it('control ៖ no foreign Remove ➜ the close keeps both keys', async () => {
    seedItem('c3', ['ZZR0001', 'ZZR0002'], []);
    loadViewsFromServer();
    await toggleCloseStatus('c3');
    await sleep(40);
    expect(pickupKeys()).toEqual([key('ZZR0001'), key('ZZR0002')].sort());
    expect(pickupCount()).toBe(2);
});

// Re-audit ៖ the heal of the close's re-write must neither hold back the `pickupDone` flag (a Reset made later came back on resume)
// nor delete a key that a newer close wrote while the heal was reading (one device · close ➜ reopen ➜ close · or another device).
async function resumeAfterReset(id: string) {
    await callPartialBackendFixtureMethod(firebaseState.fb, 'runTransaction', [makeRef(DB, PICKUP + '/' + DAY), pickup.pickupResetRecord]);
    lab.getFail = false;
    lab.getHang = false;
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    loadViewsFromServer();
    await pickup.resumePickupIntents();
    await sleep(30);
    expect(serverBarcode(id, (getAt(HISTORY + '/' + id) || {}).barcodes[0].code)?.isClosed, 'លក្ខខណ្ឌមុន ៖ Barcode នៅបិទក្នុងជួរ').toBe(true);
}

it('M1 ៖ the re-write committed but the heal cannot read ➜ the intent is marked done · a later Reset stays after the resume', async () => {
    seedItem('h1', ['ZZK0001', 'ZZK0002'], []);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => { lab.getFail = true; });
    await toggleIndividualBarcodeClose('h1', 'ZZK0001');
    await sleep(40);
    expect(pickup.readPickupJournal().map((e) => e.pickupDone === true), 'ការសរសេរ «យករួច» commit ➜ ត្រា pickupDone').toEqual([true]);
    await resumeAfterReset('h1');
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount()).toBe(0);
});

it('M1 ៖ the App dies while the heal reads ➜ the next page never re-adds a key a Reset cleared', async () => {
    seedItem('h2', ['ZZK0101'], []);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => { lab.getHang = true; });
    void toggleIndividualBarcodeClose('h2', 'ZZK0101');
    await sleep(40);
    expect(pickup.readPickupJournal().map((e) => e.pickupDone === true)).toEqual([true]);
    await resumeAfterReset('h2');
    expect(pickupKeys()).toEqual([]);
});

it('M1 ៖ the resume still finishes the heal ៖ a key whose barcode another device Removed is deleted (delete only)', async () => {
    seedItem('h5', ['ZZK0201', 'ZZK0202'], []);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => { await removeOnOtherDevice('h5', 'ZZK0201'); lab.getFail = true; });
    await toggleCloseStatus('h5');
    await sleep(40);
    expect(pickupKeys(), 'លក្ខខណ្ឌមុន ៖ heal អានមិនបាន ➜ key នៅសល់').toEqual([key('ZZK0201'), key('ZZK0202')].sort());
    lab.getFail = false;
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    loadViewsFromServer();
    await pickup.resumePickupIntents();
    await sleep(30);
    expect(pickupKeys()).toEqual([key('ZZK0202')]);
});

it('M2 ៖ a newer close on this device adds the key while the heal deletes ➜ the key stays', async () => {
    seedItem('h3', ['ZZT0001'], []);
    loadViewsFromServer();
    const K = key('ZZT0001');
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [K]: PHONE } });
    const context = await pickup.capturePickupContext(DAY);
    let seen = 0;
    lab.txGate = (path: string) => {
        if (path !== PICKUP + '/' + DAY || seen++) return null;
        return (async () => {
            const row = getAt(HISTORY + '/h3');
            row.barcodes[0].isClosed = true;
            row.barcodes[0].closedAt = NOW;
            row.isClosed = true;
            setAt(HISTORY + '/h3', row);
            const newer = pickup.markPickupBarcodes(DAY, [{ key: K, phoneKey: PHONE, closed: true }]);
            await newer!.commit;
        })();
    };
    const healed = healPickupKeysLeftRow('h3', { scanDate: DAY, marks: [{ key: K, phoneKey: PHONE, closed: true }], previous: [], changed: true,
        commit: Promise.resolve(true), context });
    expect(await healed.commit, 'a moved day is read again ៖ the row and the day agree').toBe(true);
    expect(seen, 'លក្ខខណ្ឌមុន ៖ heal បានព្យាយាមលុប').toBeGreaterThanOrEqual(2);
    expect(pickupKeys()).toEqual([K]);
});

it('M2 ៖ a newer close on this device has only marked its key (its history write is still on the way) ➜ the heal sends no delete and the App keeps showing it', async () => {
    seedItem('h7', ['ZZT0301'], []);
    loadViewsFromServer();
    const K = key('ZZT0301');
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [K]: PHONE } });
    dataState.dailyPickupData = getAt(PICKUP);
    const context = await pickup.capturePickupContext(DAY);
    const adapter: any = firebaseState.fb;
    const get = adapter.get;
    let newer: any = null;
    adapter.get = async (ref: any) => {
        const snapshot = await get(ref);
        if (ref.path === TRASH && !newer) {
            newer = pickup.markPickupBarcodes(DAY, [{ key: K, phoneKey: PHONE, closed: true }]);
            await newer.commit;
        }
        return snapshot;
    };
    const healed = healPickupKeysLeftRow('h7', { scanDate: DAY, marks: [{ key: K, phoneKey: PHONE, closed: true }], previous: [], changed: true,
        commit: Promise.resolve(true), context });
    expect(await healed.commit, 'គ្មានអ្វីត្រូវលុប ➜ ចប់ ⛔ មិនមែនរង់ចាំស្តារ').toBe(true);
    expect(newer, 'លក្ខខណ្ឌមុន ៖ ការបិទថ្មីចូលពេល heal អាន').not.toBeNull();
    expect(pickupKeys()).toEqual([K]);
    expect(Object.keys((dataState.dailyPickupData as any)[DAY].pickedUpBarcodes)).toEqual([K]);
});

it('M2 ៖ another device closes the barcode again while the heal reads the shop ➜ the heal re-reads its row and keeps the key', async () => {
    seedItem('h4', ['ZZT0101'], []);
    loadViewsFromServer();
    const K = key('ZZT0101');
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [K]: PHONE } });
    const context = await pickup.capturePickupContext(DAY);
    let fired = false;
    let captured!: () => void;
    const historyCaptured = new Promise<void>((resolve) => { captured = resolve; });
    const adapter: any = firebaseState.fb;
    const get = adapter.get;
    adapter.get = async (ref: any) => {
        if (ref.path === TRASH && !fired) {
            await historyCaptured;
            fired = true;
            const row = getAt(HISTORY + '/h4');
            row.barcodes[0].isClosed = true;
            row.barcodes[0].closedAt = NOW;
            row.isClosed = true;
            setAt(HISTORY + '/h4', row);
        }
        const snapshot = await get(ref);
        if (ref.path === HISTORY) captured();
        return snapshot;
    };
    const healed = healPickupKeysLeftRow('h4', { scanDate: DAY, marks: [{ key: K, phoneKey: PHONE, closed: true }], previous: [], changed: true,
        commit: Promise.resolve(true), context });
    expect(await healed.commit).toBe(true);
    expect(fired, 'លក្ខខណ្ឌមុន ៖ ឧបករណ៍ផ្សេងបិទម្តងទៀតពេល heal អាន').toBe(true);
    expect(pickupKeys()).toEqual([K]);
});

it.each(['a trash copy', 'another row'])('M2 ៖ the closed barcode lives in %s when the heal reads the shop ➜ its key stays', async (where) => {
    seedItem('h5', ['ZZT0201'], ['ZZT0201']);
    loadViewsFromServer();
    const context = await pickup.capturePickupContext(DAY);
    const row = getAt(HISTORY + '/h5');
    setAt(HISTORY + '/h5', null);
    if (where === 'a trash copy') setAt(TRASH + '/h5', { ...row, trashReason: 'pickup', trashMode: 'local', isFromDeletion: true, deletedAt: NOW });
    else setAt(HISTORY + '/h6', { ...row, id: 'h6' });
    const healed = healPickupKeysLeftRow('h5', { scanDate: DAY, marks: [{ key: key('ZZT0201'), phoneKey: PHONE, closed: true }], previous: [], changed: true,
        commit: Promise.resolve(true), context });
    expect(await healed.commit).toBe(true);
    expect(pickupKeys()).toEqual([key('ZZT0201')]);
    expect(pickupCount()).toBe(1);
});

it('whole-row close without a close plan ៖ the server row holds a barcode this device never saw ➜ its key is in the journal before the reply', async () => {
    seedItem('c6', ['ZZS0201', 'ZZS0202'], []);
    const row = getAt(HISTORY + '/c6');
    delete row.barcodes[0].createdAt;
    setAt(HISTORY + '/c6', { ...row, count: 1, barcodes: [row.barcodes[0]] });
    loadViewsFromServer();
    setAt(HISTORY + '/c6', row);
    const adapter: any = firebaseState.fb;
    const run = adapter.runTransaction;
    adapter.runTransaction = (ref: any, updater: any) => run(ref, updater).then((result: any) => (ref.path === HISTORY + '/c6' ? new Promise(() => {}) : result));
    void toggleCloseStatus('c6');
    await sleep(60);
    expect(serverBarcode('c6', 'ZZS0202')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបិទដល់ server តែចម្លើយមិនមក').toBe(true);
    expect(pickup.readPickupJournal().flatMap((entry: any) => entry.keys).sort()).toEqual([key('ZZS0201'), key('ZZS0202')].sort());
});

it('whole-row close without a close plan ៖ the reply names a barcode this device never saw ➜ its pickup key and its collected money are saved too', async () => {
    seedItem('c7', ['ZZS0301', 'ZZS0302'], []);
    const row = getAt(HISTORY + '/c7');
    delete row.barcodes[0].createdAt;
    setAt(HISTORY + '/c7', { ...row, count: 1, barcodes: [row.barcodes[0]] });
    loadViewsFromServer();
    setAt(HISTORY + '/c7', row);
    expect(await toggleCloseStatus('c7')).toBe(true);
    await sleep(60);
    expect(row.barcodes.map((barcode: any) => serverBarcode('c7', barcode.code)?.isClosed)).toEqual([true, true]);
    expect(pickupKeys()).toEqual([key('ZZS0301'), key('ZZS0302')].sort());
    expect(Object.values(getAt(MIRROR) || {}).flatMap((entry: any) => Object.keys(entry)).sort()).toEqual([key('ZZS0301'), key('ZZS0302')].sort());
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each([[1, 'the first'], [2, 'the second']])('reopen ៖ write %i (%s of its two equal pickup writes) is lost ➜ the other one removed the key and recovery closes the journal', async (lost) => {
    seedItem('r1', ['ZZR0301'], ['ZZR0301']);
    await pickup.capturePickupContext(DAY);
    loadViewsFromServer();
    const adapter: any = firebaseState.fb;
    const run = adapter.runTransaction;
    let seen = 0;
    adapter.runTransaction = (ref: any, updater: any) => (ref.path === PICKUP + '/' + DAY && ++seen === lost
        ? Promise.reject(new Error('network request failed')) : run(ref, updater));
    expect(await toggleCloseStatus('r1')).toBe(true);
    await sleep(60);
    expect(seen, 'លក្ខខណ្ឌមុន ៖ ការបើកវិញសរសេរ «យករួច» ពីរដង').toBeGreaterThanOrEqual(2);
    expect(serverBarcode('r1', 'ZZR0301')?.isClosed).toBe(false);
    expect(pickupKeys()).toEqual([]);
    expect(pickupCount()).toBe(0);
    await pickup.resumePickupIntents();
    await sleep(30);
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(pickupKeys()).toEqual([]);
});

// Review of A679 ៖ a whole-row close re-writes the keys the server verdict names and, beside them, reverts from truth a key its own
// optimistic write marked that the verdict excludes (`reapplyPickupMarks(…, true)`). Here the row has no close plan (a barcode without
// `createdAt`), so the verdict comes from the server row: another device closed ZZS0001 after this device read its view ➜ only ZZS0002
// changes and ZZS0001 is excluded. That revert captured its revision fence while the re-write was still in flight ➜ the re-write's own
// commit moved the revision, the revert was refused (`version-conflict`) and the pickup journal stayed held for recovery. The revert now
// waits for the re-write before it reads its fence.
it('A679 review ៖ whole-row close · an excluded key is reverted beside the re-write ➜ both land on the live path, no held journal', async () => {
    seedItem('c4', ['ZZS0001', 'ZZS0002'], []);
    const row = getAt(HISTORY + '/c4');
    delete row.barcodes[1].createdAt;
    setAt(HISTORY + '/c4', row);
    loadViewsFromServer();
    row.barcodes[0].isClosed = true;
    row.barcodes[0].closedAt = NOW - H;
    setAt(HISTORY + '/c4', row);
    setAt(MIRROR + '/' + getZoneDateKey(NOW - H, 0) + '/' + key('ZZS0001'), { c: 4, d: 1 });
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [key('ZZS0001')]: PHONE }, pickupRevision: 1, pickupResetEpoch: 0 });
    await toggleCloseStatus('c4');
    await sleep(60);
    expect(serverBarcode('c4', 'ZZS0002')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបិទ commit').toBe(true);
    expect(serverBarcode('c4', 'ZZS0001')?.closedAt, 'លក្ខខណ្ឌមុន ៖ ZZS0001 រក្សាត្រាបិទរបស់ឧបករណ៍ផ្សេង').toBe(NOW - H);
    expect(pickup.readPickupJournal().map((e: any) => e.hold || e.stage), 'journal ទទេក្រោយផ្លូវផ្ទាល់ (មុន recovery)').toEqual([]);
    expect(pickupKeys()).toEqual([key('ZZS0001'), key('ZZS0002')].sort());
    expect(pickupCount()).toBe(2);
    expect((getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones).toEqual({ [PHONE]: 2 });
});

// Review of A679 (Supabase reordering) ៖ the revert of an excluded key also waits for the caller's original optimistic write, not only
// for the re-write. When the optimistic write lands after the re-write, a revert that read its fence before it was refused
// (`version-conflict`) and the journal stayed held for recovery.
it('A679 review ៖ whole-row close · the original optimistic write lands after the re-write ➜ the excluded key revert is not refused', async () => {
    seedItem('c5', ['ZZT0001', 'ZZT0002'], []);
    const row = getAt(HISTORY + '/c5');
    delete row.barcodes[1].createdAt;
    setAt(HISTORY + '/c5', row);
    loadViewsFromServer();
    row.barcodes[0].isClosed = true;
    row.barcodes[0].closedAt = NOW - H;
    setAt(HISTORY + '/c5', row);
    setAt(MIRROR + '/' + getZoneDateKey(NOW - H, 0) + '/' + key('ZZT0001'), { c: 4, d: 1 });
    setAt(PICKUP + '/' + DAY, { packagesPickedUp: 1, pickedUpPhones: { [PHONE]: 1 }, pickedUpBarcodes: { [key('ZZT0001')]: PHONE }, pickupRevision: 1, pickupResetEpoch: 0 });
    let releaseOptimistic!: () => void;
    const optimisticGate = new Promise<void>((resolve) => { releaseOptimistic = resolve; });
    let optimisticLanded!: () => void;
    const optimisticApplied = new Promise<void>((resolve) => { optimisticLanded = resolve; });
    const order: number[] = [];
    let seen = 0;
    lab.txGate = (path: string) => {
        if (path !== PICKUP + '/' + DAY) return null;
        seen++;
        if (seen === 1) return optimisticGate;
        if (seen === 3) { releaseOptimistic(); return optimisticApplied; }
        return null;
    };
    const adapter: any = firebaseState.fb;
    const runTransaction = adapter.runTransaction;
    adapter.runTransaction = async (ref: any, updater: any) => {
        const nth = ref.path === PICKUP + '/' + DAY ? seen + 1 : 0;
        const result = await runTransaction(ref, updater);
        if (nth) order.push(result.committed ? nth : -nth);
        if (nth === 1) optimisticLanded();
        if (nth === 2) setTimeout(releaseOptimistic, 50);
        return result;
    };
    await toggleCloseStatus('c5');
    await sleep(120);
    adapter.runTransaction = runTransaction;
    lab.txGate = null;
    expect(serverBarcode('c5', 'ZZT0002')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបិទ commit').toBe(true);
    expect(order.slice(0, 2), 'លក្ខខណ្ឌមុន ៖ ការសរសេរ optimistic ចុះក្រោយការសរសេរឡើងវិញ').toEqual([2, 1]);
    expect(order.every((n) => n > 0), 'គ្មានការសរសេរ «យករួច» ណាត្រូវបដិសេធ ' + JSON.stringify(order)).toBe(true);
    expect(pickup.readPickupJournal().map((e: any) => e.hold || e.stage), 'journal ទទេក្រោយផ្លូវផ្ទាល់ (មុន recovery)').toEqual([]);
    expect(pickupKeys()).toEqual([key('ZZT0001'), key('ZZT0002')].sort());
    expect(pickupCount()).toBe(2);
    expect((getAt(PICKUP + '/' + DAY) || {}).pickedUpPhones).toEqual({ [PHONE]: 2 });
});

// A932 ៖ the close writes the collected money of its barcode (`zoew_daily_collected_cod_dod/<day>/<key>`) after its history commit.
// When that write reached the server after another device had Removed the barcode (a slow line, or a page that died and whose
// unfinished write is sent again by the next one), the entry came back and stayed until the retention took the day away ➜
// «💵 ចំណូលប្រចាំថ្ងៃ» counted money of a parcel that sits deducted in the bin. Every collected write is now followed by one look at where the barcode sits on the server.
const mirrorLeaves = () => Object.entries(getAt(MIRROR) || {}).flatMap(([day, set]: [string, any]) =>
    Object.entries(set || {}).map(([leaf, value]: [string, any]) => [day, leaf, value.c, value.d])).sort();
const dropLeaf = (code: string) => Object.keys(getAt(MIRROR) || {}).forEach((day) => setAt(MIRROR + '/' + day + '/' + key(code), null));
const toastTexts = () => uiState.toasts.map((toast: any) => String(toast.msg));
const NOT_SYNCED = 'ចំណូលប្រចាំថ្ងៃមិនទាន់ Sync ពេញលេញ';

/** Takes the barcode out of its row, as every device does before it writes the copy; returns what the row held. */
function takeFromRow(id: string, code: string) {
    const row = getAt(HISTORY + '/' + id), kept = row.barcodes.filter((b: any) => b.code !== code);
    setAt(HISTORY + '/' + id, kept.length ? { ...row, barcodes: kept, count: kept.length } : null);
    return { row, barcode: row.barcodes.find((b: any) => b.code === code) };
}
/** Where another device can have put the closed barcode while the collected write of this device was on its way. */
const elsewhere: Record<string, (id: string, code: string) => void | Promise<void>> = {
    'removed': async (id, code) => { await removeOnOtherDevice(id, code); dropLeaf(code); },
    'deleted, copy under another id': (id, code) => {
        const { row, barcode } = takeFromRow(id, code);
        setAt(TRASH + '/copy_' + id, { ...row, id: 'copy_' + id, trashReason: 'delete', isFromDeletion: true, deletedAt: NOW, barcodes: [{ ...barcode, isFromDeletion: true }] });
    },
    'cleaned up, copy under another id': (id, code) => {
        const { row, barcode } = takeFromRow(id, code);
        setAt(TRASH + '/copy_' + id, { ...row, id: 'copy_' + id, trashReason: 'pickup', isFromDeletion: true, deletedAt: NOW, barcodes: [{ ...barcode, isFromDeletion: true }] });
    },
    'between its row and the bin': (id, code) => { takeFromRow(id, code); },
    'in a bin copy that names no reason': (id, code) => {
        const { row, barcode } = takeFromRow(id, code);
        setAt(TRASH + '/copy_' + id, { ...row, id: 'copy_' + id, isFromDeletion: false, deletedAt: NOW, barcodes: [barcode] });
    },
    'removed, restored to another customer row': (id, code) => {
        const { row, barcode } = takeFromRow(id, code);
        dropLeaf(code);
        setAt(HISTORY + '/back_' + id, { ...row, id: 'back_' + id, barcodes: [{ ...barcode, closedAt: NOW - 26 * H }], count: 1 });
        setAt(MIRROR + '/' + getZoneDateKey(NOW - 26 * H, 0) + '/' + key(code), { c: barcode.cod, d: barcode.dod });
    },
    'removed, restored and opened again': (id, code) => {
        const { row, barcode } = takeFromRow(id, code);
        dropLeaf(code);
        const { closedAt: _closedAt, ...open } = barcode;
        setAt(HISTORY + '/back_' + id, { ...row, id: 'back_' + id, isClosed: false, barcodes: [{ ...open, isClosed: false }], count: 1 });
    },
    'removed, its restore not finished': (id, code) => {
        const { row, barcode } = takeFromRow(id, code);
        dropLeaf(code);
        const claim = { restoreClaimId: 'rm_' + id, restoreClaimToken: 'restore-token', restoreAddedCodes: [code] };
        setAt(HISTORY + '/back_' + id, { ...row, id: 'back_' + id, barcodes: [barcode], count: 1, ...claim });
        setAt(TRASH + '/rm_' + id, { ...row, id: 'rm_' + id, trashReason: 'remove', isFromDeletion: false, deletedAt: NOW, barcodes: [{ ...barcode, isDeducted: true }],
            restoreClaim: { token: 'restore-token', targetId: 'back_' + id, at: NOW } });
    }
};
const today = getZoneDateKey(NOW, 0);
const rightLeaf: Record<string, (code: string) => any[]> = {
    'removed': () => [],
    'deleted, copy under another id': (code) => [[today, key(code), 4, 1]],
    'cleaned up, copy under another id': (code) => [[today, key(code), 4, 1]],
    'between its row and the bin': (code) => [[today, key(code), 4, 1]],
    'in a bin copy that names no reason': (code) => [[today, key(code), 4, 1]],
    'removed, restored to another customer row': (code) => [[getZoneDateKey(NOW - 26 * H, 0), key(code), 4, 1]],
    'removed, restored and opened again': () => [],
    'removed, its restore not finished': () => []
};

/** Holds the first collected write of this device: the other device acts, then the write lands. */
function duringCollectedWrite(act: () => void | Promise<void>) {
    let seen = 0;
    lab.updateGate = (paths: string[]) => (paths.some((path) => path.startsWith(MIRROR + '/')) && !seen++ ? Promise.resolve(act()) : null);
    return () => seen;
}
async function restartAndResume() {
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    dataState.pickupResumeInFlight = false;
    uiState.toasts = [];
    loadViewsFromServer();
    await pickup.resumePickupIntents();
    await sleep(40);
}

it.each(Object.keys(elsewhere).flatMap((place) => [[place, 'one'], [place, 'row']]))('A932 ៖ the barcode is %s while the close (%s) writes the collected money ➜ the entry follows the barcode', async (place, mode) => {
    const id = 'w_' + mode, code = 'ZZW0001', stays = 'ZZW0002';
    seedItem(id, [code, stays], []);
    loadViewsFromServer();
    const writes = duringCollectedWrite(() => elsewhere[place](id, code));
    if (mode === 'one') await toggleIndividualBarcodeClose(id, code);
    else await toggleCloseStatus(id);
    await sleep(60);
    expect(writes(), 'លក្ខខណ្ឌមុន ៖ ការសរសេរចំណូលត្រូវបានឃាត់').toBeGreaterThan(0);
    expect(serverBarcode(id, code), 'លក្ខខណ្ឌមុន ៖ Barcode ចេញពីជួរ').toBeNull();
    const kept = mode === 'row' ? [[today, key(stays), 5, 1]] : [];
    expect(mirrorLeaves()).toEqual([...rightLeaf[place](code), ...kept].sort());
    const told = toastTexts();
    const unknown = place === 'between its row and the bin' || place === 'in a bin copy that names no reason';
    expect(told.some((text) => text.includes(NOT_SYNCED)), JSON.stringify(told)).toBe(unknown);
    expect(told.some((text) => text.startsWith('✅')), JSON.stringify(told)).toBe(!unknown);
    expect(pickup.readPickupJournal().length, 'ចប់ ➜ journal ទទេ · មិនទាន់ដឹង ➜ journal នៅ').toBe(unknown ? 1 : 0);
});

it.each([['removed', []], ['deleted', [[today, key('ZZW0101'), 4, 1]]]])('A932 ៖ the barcode was between its row and the bin · its %s copy lands later ➜ the next resume settles the entry', async (end, leaves) => {
    seedItem('w1', ['ZZW0101'], []);
    loadViewsFromServer();
    let moved: any = null;
    duringCollectedWrite(() => { moved = takeFromRow('w1', 'ZZW0101'); });
    await toggleIndividualBarcodeClose('w1', 'ZZW0101');
    await sleep(60);
    expect(pickup.readPickupJournal().length, 'លក្ខខណ្ឌមុន').toBe(1);
    const copy = { ...moved.row, id: 'late_w1', deletedAt: NOW, trashReason: end === 'removed' ? 'remove' : 'delete', isFromDeletion: end !== 'removed',
        barcodes: [{ ...moved.barcode, isDeducted: end === 'removed' }] };
    setAt(TRASH + '/late_w1', copy);
    await restartAndResume();
    expect(mirrorLeaves()).toEqual(leaves);
    expect(pickup.readPickupJournal()).toEqual([]);
});

/** The page dies while its collected write is on the wire: the write lands (or is sent again by the next page) after `act`. */
async function dieDuringCollectedWrite(id: string, close: () => Promise<any>, act: () => void | Promise<void>) {
    let land: () => void = () => {};
    let seen = 0;
    lab.updateGate = (paths: string[]) => (paths.some((path) => path.startsWith(MIRROR + '/')) && !seen++ ? new Promise<void>((resolve) => { land = resolve; }) : null);
    void close();
    await sleep(60);
    expect(seen, 'លក្ខខណ្ឌមុន ៖ ការសរសេរចំណូលនៅតាមផ្លូវ').toBe(1);
    expect(getAt(HISTORY + '/' + id).barcodes[0].isClosed, 'លក្ខខណ្ឌមុន ៖ ការបិទ commit').toBe(true);
    await act();
    firebaseState.authGeneration++;
    land();
    await sleep(20);
}

it.each([['one', 'removed', []], ['row', 'removed', [[today, key('ZZW0202'), 5, 1]]], ['one', 'nothing', [[today, key('ZZW0201'), 4, 1]]],
    ['one', 'deleted, copy under another id', [[today, key('ZZW0201'), 4, 1]]]])('A932 restart (%s) ៖ the page died · the other device: %s · the write landed last ➜ the resumed App leaves the right entry', async (mode, place, leaves) => {
    seedItem('w2', ['ZZW0201', 'ZZW0202'], []);
    loadViewsFromServer();
    await dieDuringCollectedWrite('w2', () => (mode === 'one' ? toggleIndividualBarcodeClose('w2', 'ZZW0201') : toggleCloseStatus('w2')),
        () => (elsewhere[place] ? elsewhere[place]('w2', 'ZZW0201') : undefined));
    expect(mirrorLeaves().some(([, leaf]) => leaf === key('ZZW0201')), 'លក្ខខណ្ឌមុន ៖ ការសរសេរយឺតដាក់លេខនោះចុះ').toBe(true);
    expect(pickup.readPickupJournal().length, 'លក្ខខណ្ឌមុន ៖ journal នៅ').toBe(1);
    await restartAndResume();
    expect(mirrorLeaves()).toEqual(leaves);
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(toastTexts(), 'ការស្តារធ្វើដោយស្ងាត់').toEqual([]);
});

it('A932 restart ៖ the delete of the stale entry is refused ➜ the journal keeps it and the next resume finishes', async () => {
    seedItem('w3', ['ZZW0301', 'ZZW0302'], []);
    loadViewsFromServer();
    await dieDuringCollectedWrite('w3', () => toggleIndividualBarcodeClose('w3', 'ZZW0301'), () => elsewhere.removed('w3', 'ZZW0301'));
    lab.updateGate = (paths: string[]) => (paths.some((path) => path.startsWith(MIRROR + '/')) ? Promise.reject(new Error('PERMISSION_DENIED')) : null);
    await restartAndResume();
    expect(mirrorLeaves().length, 'លក្ខខណ្ឌមុន ៖ បដិសេធ ➜ លេខចាស់នៅ').toBe(1);
    expect(pickup.readPickupJournal().map((e: any) => e.collectedTries)).toEqual([1]);
    lab.updateGate = null;
    await restartAndResume();
    expect(mirrorLeaves()).toEqual([]);
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each(['another shop', 'another account'])('A932 ៖ %s opens while the App looks where the barcode went ➜ nothing is written there', async (kind) => {
    seedItem('w4', ['ZZW0401', 'ZZW0402'], []);
    loadViewsFromServer();
    const adapter: any = firebaseState.fb, get = adapter.get, update = adapter.update;
    let switched = false;
    const late: string[][] = [];
    adapter.update = async (ref: any, updates: any) => { if (switched) late.push(Object.keys(updates)); return update(ref, updates); };
    adapter.get = async (ref: any) => {
        const value = await get(ref);
        if (!switched && ref.path === TRASH && trashItems().length) {
            switched = true;
            firebaseState.authGeneration++;
            if (kind === 'another shop') firebaseState.db = { name: 'next-shop' } as any;
        }
        return value;
    };
    duringCollectedWrite(() => elsewhere.removed('w4', 'ZZW0401'));
    await toggleIndividualBarcodeClose('w4', 'ZZW0401');
    await sleep(60);
    expect(switched, 'លក្ខខណ្ឌមុន ៖ App មើលធុងសំរាម').toBe(true);
    expect(late).toEqual([]);
    expect(toastTexts().filter((text) => text.includes(NOT_SYNCED))).toEqual([]);
    expect(pickup.readPickupJournal().length, 'ការងារនៅរង់ចាំគណនីដើម').toBe(1);
});

it.each([['an open row, then a closed bin copy', false, true, today], ['a closed row, then an open bin copy', true, false, getZoneDateKey(NOW - 26 * H, 0)],
    ['a closed row, then a closed bin copy', true, true, getZoneDateKey(NOW - 26 * H, 0)]])('A932 ៖ the shop holds the barcode twice (%s) ➜ the money follows the copy that the pickup count follows', async (_name, rowClosed, copyClosed, day) => {
    const code = 'ZZW0601';
    seedItem('w6', [code, 'ZZW0602'], []);
    loadViewsFromServer();
    duringCollectedWrite(() => {
        const { row, barcode } = takeFromRow('w6', code);
        dropLeaf(code);
        const { closedAt: _closedAt, ...rest } = barcode, open = { ...rest, isClosed: false };
        setAt(HISTORY + '/back_w6', { ...row, id: 'back_w6', isClosed: rowClosed, barcodes: [rowClosed ? { ...barcode, closedAt: NOW - 26 * H } : open], count: 1 });
        setAt(TRASH + '/copy_w6', { ...row, id: 'copy_w6', trashReason: 'delete', isFromDeletion: true, deletedAt: NOW, barcodes: [copyClosed ? barcode : open], count: 1 });
    });
    await toggleIndividualBarcodeClose('w6', code);
    await sleep(60);
    expect(mirrorLeaves()).toEqual([[day, key(code), 4, 1]]);
    loadViewsFromServer();
    expect(pickup.pickupTruthMarks(DAY, [key(code)]).map((mark: any) => mark.closed)).toEqual([true]);
});

it('A932 ៖ a barcode still in its own row is judged by that row alone, not by an old copy in the bin', async () => {
    seedItem('w8', ['ZZW0801', 'ZZW0802'], []);
    loadViewsFromServer();
    duringCollectedWrite(async () => {
        await elsewhere.removed('w8', 'ZZW0802');
        const row = getAt(HISTORY + '/w8'), { closedAt: _closedAt, ...rest } = row.barcodes[0];
        setAt(TRASH + '/old_w8', { ...row, id: 'old_w8', trashReason: 'delete', isFromDeletion: true, deletedAt: NOW });
        setAt(HISTORY + '/w8', { ...row, isClosed: false, barcodes: [{ ...rest, isClosed: false }] });
    });
    await toggleCloseStatus('w8');
    await sleep(60);
    expect(serverBarcode('w8', 'ZZW0801').isClosed, 'លក្ខខណ្ឌមុន ៖ ឧបករណ៍ផ្សេងបើកវិញ').toBe(false);
    expect(mirrorLeaves()).toEqual([]);
});

it('A932 ៖ another row with a scan that nobody can prove yet does not stop the look', async () => {
    seedItem('w7', ['ZZW0701'], []);
    seedItem('busy', ['ZZW0799'], []);
    setAt(HISTORY + '/busy/scanPending', { intent: 'invalid-proof' });
    loadViewsFromServer();
    duringCollectedWrite(() => elsewhere.removed('w7', 'ZZW0701'));
    await toggleIndividualBarcodeClose('w7', 'ZZW0701');
    await sleep(60);
    expect(mirrorLeaves()).toEqual([]);
    expect(toastTexts().filter((text) => text.includes(NOT_SYNCED))).toEqual([]);
});

it('A932 ៖ the cleaned-up copy answers for the barcode ➜ the whole shop is not read', async () => {
    seedItem('w9', ['ZZW0901'], ['ZZW0901']);
    const { row, barcode } = takeFromRow('w9', 'ZZW0901');
    setAt(TRASH + '/cl_w9', { ...row, id: 'cl_w9', trashReason: 'pickup', isFromDeletion: true, deletedAt: NOW, barcodes: [barcode] });
    loadViewsFromServer();
    const before = mirrorLeaves(), read: string[] = [];
    lab.getGate = (path: string) => { read.push(path); return null; };
    await reconcileCollectedHistory('w9', [key('ZZW0901')]);
    expect(read, 'លក្ខខណ្ឌមុន ៖ App មើលច្បាប់ចម្លង').toContain(TRASH + '/cl_w9');
    expect(read.filter((path) => path === HISTORY || path === TRASH)).toEqual([]);
    expect(mirrorLeaves()).toEqual(before);
});

it('A932 ៖ a price edit judges only what its own row holds ➜ a barcode that left the row is not looked for elsewhere', async () => {
    seedItem('w10', ['ZZW1001', 'ZZW1002'], ['ZZW1001', 'ZZW1002']);
    const { row, barcode } = takeFromRow('w10', 'ZZW1001');
    setAt(HISTORY + '/back_w10', { ...row, id: 'back_w10', barcodes: [{ ...barcode, cod: 9 }], count: 1 });
    loadViewsFromServer();
    const before = mirrorLeaves(), read: string[] = [];
    lab.getGate = (path: string) => { read.push(path); return null; };
    await reconcileCollectedHistory('w10', [key('ZZW1001')], undefined, true);
    expect(read, 'លក្ខខណ្ឌមុន ៖ App មើលជួរខ្លួន').toContain(HISTORY + '/w10');
    expect(read.filter((path) => path === HISTORY || path === TRASH)).toEqual([]);
    expect(mirrorLeaves()).toEqual(before);
});

it('A932 ៖ the resume asks for a barcode outside its row only when its own close is proven', () => {
    const barcode = (code: string, isClosed: boolean) => ({ code, isClosed, createdAt: NOW });
    const row = (id: string, codes: any[], extra = {}) => ({ id, phone: PHONE, scanDate: DAY, barcodes: codes, ...extra });
    const keys = ['ZZW0501', 'ZZW0502', 'ZZW0503', 'ZZW0504'];
    const history = [row('home', [barcode('ZZW0501', true)]), row('other', [barcode('ZZW0502', false)])];
    const trash = [row('rm_home', [barcode('ZZW0503', true)], { trashReason: 'remove' })];
    expect(pickup.pickupCollectedKeys('home', keys, history, trash)).toEqual(['ZZW0501']);
    expect(pickup.pickupCollectedKeys('home', keys, history, trash, true), 'គ្មានទីណា ➜ មិនប៉ះ').toEqual(['ZZW0501', 'ZZW0502', 'ZZW0503']);
    expect(pickup.pickupCollectedKeys('home', keys, undefined, undefined, true)).toEqual([]);
    expect(pickup.pickupCollectedKeys('home', undefined, history, trash, true)).toEqual([]);
});

// A933 ៖ the other direction. A reopen deletes the keys of its barcodes, and like a close it writes the day again after its history commit. When that
// write reached the server late (a slow line) after another device had closed the same barcodes again, it deleted the key of the newer close: the row
// was closed and «យករួច» one parcel short for good. Every pickup write of a close, a reopen and a phone edit is now followed by one look at its row,
// and a day that does not say what the row says is set from fresh server truth.
const dayOf = () => getAt(PICKUP + '/' + DAY) || {};
const ownersOf = () => dayOf().pickedUpBarcodes || {};
let foreign = 0;

/** Another device closes barcodes of a row again: its history commit with the stamp the App writes, then its key in the day. */
function closeOnOtherDevice(id: string, codes: string[], options: { phone?: string; stamped?: boolean; counted?: boolean; epoch?: number } = {}) {
    const row = getAt(HISTORY + '/' + id), day = dayOf(), metadata = pickup.pickupMetadata(day);
    const changing = row.barcodes.filter((b: any) => codes.includes(b.code) && !b.isClosed);
    const intent = 'pk-other-' + (++foreign);
    if (options.phone) row.phone = options.phone;
    changing.forEach((b: any) => {
        b.isClosed = true;
        b.closedAt = NOW;
        delete b.pickupTransition;
        if (options.stamped !== false) b.pickupTransition = { intent, actorUid: 'other-device', scope: liveShopScope(), scanDate: DAY, itemId: id, code: b.code,
            epoch: options.epoch ?? metadata.epoch, birth: b.createdAt, restored: b.restoredAt ?? 0, closed: true, closedAt: NOW, changes: changing.length };
    });
    row.isClosed = row.barcodes.every((b: any) => b.isClosed);
    if (row.isClosed) row.closedAt = NOW;
    setAt(HISTORY + '/' + id, row);
    if (options.counted === false) return;
    const set = { ...(day.pickedUpBarcodes || {}) };
    changing.forEach((b: any) => { set[key(b.code)] = pickup.getPickupPhoneKey(row); });
    setAt(PICKUP + '/' + DAY, pickup.buildPickupRecordFromSet(set, { revision: metadata.revision + 1, epoch: metadata.epoch }, day));
}
/** A device that is gone: its old write to the day lands now (blind, as a reopen or a phone edit sends it). */
function staleWriteLands(marks: any[], existingOnly = false) {
    const day = dayOf(), metadata = pickup.pickupMetadata(day);
    const set = pickup.applyPickupMarksToSet({ ...(day.pickedUpBarcodes || {}) }, marks, existingOnly);
    setAt(PICKUP + '/' + DAY, pickup.buildPickupRecordFromSet(set, { revision: metadata.revision + 1, epoch: metadata.epoch }, day));
}
const resetOnOtherDevice = () => setAt(PICKUP + '/' + DAY, pickup.pickupResetRecord(dayOf()));
const reopen = (mode: string, id: string, code: string) => (mode === 'row' ? toggleCloseStatus(id) : toggleIndividualBarcodeClose(id, code));
const consistentDay = () => {
    const owners = ownersOf(), phones: Record<string, number> = {};
    Object.values(owners).forEach((phone: any) => { phones[phone] = (phones[phone] || 0) + 1; });
    expect(dayOf().packagesPickedUp).toBe(Object.keys(owners).length);
    expect(dayOf().pickedUpPhones || {}).toEqual(phones);
};
/** Counts the pickup writes and the reads of the whole shop that an action needs. */
function watchCost() {
    const adapter: any = firebaseState.fb, run = adapter.runTransaction, get = adapter.get;
    const cost = { writes: 0, shop: 0 };
    adapter.runTransaction = (ref: any, updater: any) => { if (ref.path === PICKUP + '/' + DAY) cost.writes++; return run(ref, updater); };
    adapter.get = (ref: any) => { if (ref.path === HISTORY || ref.path === TRASH) cost.shop++; return get(ref); };
    return cost;
}

it.each(['row', 'one'])('A933 (%s) ៖ another device closes the barcode again before the second write of the reopen lands ➜ its key stays', async (mode) => {
    seedItem('v1', ['ZZV0001', 'ZZV0002'], ['ZZV0001', 'ZZV0002']);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => closeOnOtherDevice('v1', ['ZZV0001']));
    expect(await reopen(mode, 'v1', 'ZZV0001')).toBe(true);
    await sleep(40);
    expect(serverBarcode('v1', 'ZZV0001')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ឧបករណ៍ផ្សេងបិទម្ដងទៀត').toBe(true);
    expect(ownersOf()).toEqual(mode === 'row' ? { [key('ZZV0001')]: PHONE } : { [key('ZZV0001')]: PHONE, [key('ZZV0002')]: PHONE });
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
    expect(Object.keys((dataState.dailyPickupData as any)[DAY].pickedUpBarcodes)).toContain(key('ZZV0001'));
});

it('A933 ៖ the first write of the reopen is the one that lands last, while its money is still being written ➜ the key of the newer close stays', async () => {
    seedItem('v2', ['ZZV0101'], ['ZZV0101']);
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    let land!: () => void, landMoney!: () => void;
    const firstLands = new Promise<void>((resolve) => { land = resolve; }), moneyLands = new Promise<void>((resolve) => { landMoney = resolve; });
    let seen = 0;
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY && ++seen === 1 ? firstLands : null);
    lab.updateGate = (paths: string[]) => (paths.some((path) => path.startsWith(MIRROR + '/')) ? moneyLands : null);
    const done = toggleCloseStatus('v2');
    await sleep(40);
    expect(seen, 'លក្ខខណ្ឌមុន ៖ ការសរសេរទី ២ ទៅដល់មុន').toBeGreaterThanOrEqual(2);
    expect(serverBarcode('v2', 'ZZV0101')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបើកវិញ commit').toBe(false);
    closeOnOtherDevice('v2', ['ZZV0101']);
    land();
    await sleep(20);
    landMoney();
    expect(await done).toBe(true);
    await sleep(40);
    expect(ownersOf()).toEqual({ [key('ZZV0101')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each(['the read fails', 'the page dies'])('A933 ៖ %s after the late write ➜ the journal stays open and the resumed App puts the key back', async (how) => {
    seedItem('v3', ['ZZV0201'], ['ZZV0201']);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => { closeOnOtherDevice('v3', ['ZZV0201']); if (how === 'the page dies') lab.getHang = true; else lab.getFail = true; });
    void toggleCloseStatus('v3');
    await sleep(60);
    expect(ownersOf(), 'លក្ខខណ្ឌមុន ៖ ការសរសេរយឺតលុប key').toEqual({});
    expect(pickup.readPickupJournal().map((entry: any) => entry.pickupDone === true)).toEqual([false]);
    lab.getHang = false;
    lab.getFail = false;
    await restartAndResume();
    expect(ownersOf()).toEqual({ [key('ZZV0201')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each(['live', 'after a restart'])('A933 (%s) ៖ a Reset after the newer close ➜ the late reopen never brings a key back', async (when) => {
    seedItem('v4', ['ZZV0301'], ['ZZV0301']);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => {
        closeOnOtherDevice('v4', ['ZZV0301']);
        if (when === 'live') resetOnOtherDevice();
        else lab.getFail = true;
    });
    await toggleCloseStatus('v4');
    await sleep(40);
    if (when !== 'live') resetOnOtherDevice();
    lab.getFail = false;
    await restartAndResume();
    expect(ownersOf()).toEqual({});
    expect(pickupCount()).toBe(0);
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each(['live', 'after a restart'])('A933 (%s) ៖ the barcode was not counted when the reopen began (a Reset) and the newer close counted it ➜ its key comes back', async (when) => {
    seedItem('v5', ['ZZV0401'], ['ZZV0401']);
    await pickup.capturePickupContext(DAY);
    resetOnOtherDevice();
    loadViewsFromServer();
    let seen = 0;
    lab.txGate = (path: string) => {
        if (path !== PICKUP + '/' + DAY || ++seen !== 2) return null;
        closeOnOtherDevice('v5', ['ZZV0401']);
        if (when !== 'live') lab.getFail = true;
        return Promise.resolve();
    };
    await toggleCloseStatus('v5');
    await sleep(40);
    expect(seen, 'លក្ខខណ្ឌមុន').toBeGreaterThanOrEqual(2);
    lab.getFail = false;
    if (when !== 'live') await restartAndResume();
    expect(ownersOf()).toEqual({ [key('ZZV0401')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each([['no receipt', { stamped: false }], ['the receipt of a close begun before the Reset', { epoch: 0 }]])('A933 ៖ the barcode was not counted when the reopen began and the closed state carries %s ➜ no key is invented', async (_what, proof) => {
    seedItem('v6', ['ZZV0501'], ['ZZV0501']);
    await pickup.capturePickupContext(DAY);
    resetOnOtherDevice();
    loadViewsFromServer();
    let seen = 0;
    lab.txGate = (path: string) => {
        if (path === PICKUP + '/' + DAY && ++seen === 2) closeOnOtherDevice('v6', ['ZZV0501'], { ...proof, counted: false });
        return null;
    };
    await toggleCloseStatus('v6');
    await sleep(40);
    await restartAndResume();
    expect(ownersOf()).toEqual({});
    expect(pickup.readPickupJournal()).toEqual([]);
});

const afterNewerClose: Record<string, (id: string, code: string) => void | Promise<void>> = {
    'deleted the row': (id) => { const { row, barcode } = takeFromRow(id, getAt(HISTORY + '/' + id).barcodes[0].code);
        setAt(TRASH + '/' + id, { ...row, trashReason: 'delete', isFromDeletion: true, deletedAt: NOW, barcodes: [{ ...barcode, isFromDeletion: true }] }); },
    'moved it to the bin as picked up': (id) => { const { row, barcode } = takeFromRow(id, getAt(HISTORY + '/' + id).barcodes[0].code);
        setAt(TRASH + '/' + id, { ...row, trashReason: 'pickup', isFromDeletion: true, deletedAt: NOW, barcodes: [{ ...barcode, isFromDeletion: true }] }); },
    'removed the barcode': (id, code) => removeOnOtherDevice(id, code)
};
it.each([['deleted the row', true], ['moved it to the bin as picked up', true], ['removed the barcode', false]])('A933 ៖ the other device closed it again and %s ➜ the count follows the copy in the bin', async (then, counted) => {
    seedItem('v7', ['ZZV0601'], ['ZZV0601']);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => { closeOnOtherDevice('v7', ['ZZV0601']); await afterNewerClose[then as string]('v7', 'ZZV0601'); });
    await toggleCloseStatus('v7');
    await sleep(40);
    expect(getAt(HISTORY + '/v7')?.barcodes?.length || 0, 'លក្ខខណ្ឌមុន ៖ Barcode ចេញពីជួរ').toBe(0);
    expect(ownersOf()).toEqual(counted ? { [key('ZZV0601')]: PHONE } : {});
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A933 ៖ the row is between history and the bin when the App looks ➜ the journal waits and the resumed App decides from the copy', async () => {
    seedItem('v8', ['ZZV0701'], ['ZZV0701']);
    loadViewsFromServer();
    let landTrash: () => void = () => {};
    await holdPickupWrite(2, async () => { closeOnOtherDevice('v8', ['ZZV0701']); landTrash = deleteInTransitOnOtherDevice('v8'); });
    await toggleCloseStatus('v8');
    await sleep(40);
    expect(pickup.readPickupJournal().length, 'មិនទាន់ដឹង ➜ journal នៅ').toBe(1);
    await restartAndResume();
    expect(pickup.readPickupJournal().length, 'App បើកវិញ ខណៈកញ្ចប់នៅចន្លោះ ➜ journal នៅរង់ចាំ').toBe(1);
    landTrash();
    await restartAndResume();
    expect(ownersOf()).toEqual({ [key('ZZV0701')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each(['once', 'every time the App tries'])('A933 ៖ another write moves the day (%s) while the key is put back ➜ the App reads again, and the resumed App finishes what is left', async (when) => {
    const others = Array.from({ length: 12 }, (_, i) => 'ZZV08' + (50 + i));
    seedItem('v9', ['ZZV0801'], ['ZZV0801']);
    seedItem('v9b', others, []);
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    let seen = 0;
    const counted: string[] = [];
    lab.txGate = (path: string) => {
        if (path !== PICKUP + '/' + DAY) return null;
        seen++;
        if (seen === 2) closeOnOtherDevice('v9', ['ZZV0801']);
        if (seen === 3 || seen > 3 && when !== 'once') { counted.push(others[counted.length]); closeOnOtherDevice('v9b', counted.slice(-1)); }
        return null;
    };
    await toggleCloseStatus('v9');
    await sleep(60);
    const all = () => Object.fromEntries(['ZZV0801', ...counted].map((code) => [key(code), PHONE]));
    if (when === 'once') {
        expect(seen, 'លក្ខខណ្ឌមុន ៖ បដិសេធម្តង រួចសាកម្តងទៀត').toBe(4);
        expect(ownersOf()).toEqual(all());
        expect(pickup.readPickupJournal()).toEqual([]);
    } else {
        expect(seen, 'ការសាកមានកម្រិត').toBe(2 + PICKUP_HEAL_TRIES);
        expect(ownersOf()[key('ZZV0801')], 'លក្ខខណ្ឌមុន ៖ key មិនទាន់ត្រឡប់').toBeUndefined();
        expect(pickup.readPickupJournal().length, 'មិនទាន់ត្រូវ ➜ journal នៅ').toBe(1);
    }
    lab.txGate = null;
    await restartAndResume();
    expect(ownersOf()).toEqual(all());
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A933 ៖ the look that finds a wrong day and cannot write it for another reason than a moved day does not try again', async () => {
    seedItem('v18', ['ZZV1701'], ['ZZV1701']);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => closeOnOtherDevice('v18', ['ZZV1701']));
    const adapter: any = firebaseState.fb, run = adapter.runTransaction;
    let seen = 0;
    adapter.runTransaction = (ref: any, updater: any) => (ref.path === PICKUP + '/' + DAY && ++seen > 2
        ? Promise.reject(Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' })) : run(ref, updater));
    await toggleCloseStatus('v18');
    await sleep(60);
    expect(seen).toBe(3);
    expect(pickup.readPickupJournal().length).toBe(1);
    adapter.runTransaction = run;
    vi.setSystemTime(new Date(NOW + H));
    await restartAndResume();
    expect(ownersOf()).toEqual({ [key('ZZV1701')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A933 ៖ the answer of the reopen is lost after a Reset · another device closed the parcel again · the old write then deletes its key ➜ the resumed App puts it back', async () => {
    seedItem('v17', ['ZZV1601'], ['ZZV1601']);
    await pickup.capturePickupContext(DAY);
    resetOnOtherDevice();
    loadViewsFromServer();
    const adapter: any = firebaseState.fb, run = adapter.runTransaction;
    let land!: () => void;
    const lands = new Promise<void>((resolve) => { land = resolve; });
    adapter.runTransaction = (ref: any, updater: any) => {
        if (ref.path === HISTORY + '/v17') return run(ref, updater).then(() => new Promise(() => {}));
        return ref.path === PICKUP + '/' + DAY ? lands.then(() => run(ref, updater)) : run(ref, updater);
    };
    void toggleCloseStatus('v17');
    await sleep(60);
    expect(serverBarcode('v17', 'ZZV1601')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបើកវិញ commit').toBe(false);
    closeOnOtherDevice('v17', ['ZZV1601']);
    land();
    await sleep(40);
    expect(ownersOf(), 'លក្ខខណ្ឌមុន ៖ ការសរសេរយឺតលុប key').toEqual({});
    adapter.runTransaction = run;
    await restartAndResume();
    expect(ownersOf()).toEqual({ [key('ZZV1601')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A933 ៖ the same person closes the parcel again while the reopen is still writing ➜ the parcel counts', async () => {
    seedItem('v10', ['ZZV0901'], ['ZZV0901']);
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    let land!: () => void;
    const secondLands = new Promise<void>((resolve) => { land = resolve; });
    let seen = 0;
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY && ++seen === 2 ? secondLands : null);
    const reopening = toggleCloseStatus('v10');
    await sleep(40);
    expect(serverBarcode('v10', 'ZZV0901')?.isClosed, 'លក្ខខណ្ឌមុន ៖ ការបើកវិញ commit').toBe(false);
    loadViewsFromServer();
    expect(await toggleCloseStatus('v10')).toBe(true);
    land();
    expect(await reopening).toBe(true);
    await sleep(40);
    expect(serverBarcode('v10', 'ZZV0901')?.isClosed).toBe(true);
    expect(ownersOf()).toEqual({ [key('ZZV0901')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A933 ៖ a close whose key an old write of a lost device deletes before the App looks ➜ the key is written again', async () => {
    seedItem('v11', ['ZZV1001'], []);
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    const adapter: any = firebaseState.fb, run = adapter.runTransaction;
    let seen = 0;
    adapter.runTransaction = async (ref: any, updater: any) => {
        const result = await run(ref, updater);
        if (ref.path === PICKUP + '/' + DAY && ++seen === 2) staleWriteLands([{ key: key('ZZV1001'), closed: false }]);
        return result;
    };
    expect(await toggleCloseStatus('v11')).toBe(true);
    await sleep(40);
    expect(seen, 'លក្ខខណ្ឌមុន').toBeGreaterThanOrEqual(2);
    expect(ownersOf()).toEqual({ [key('ZZV1001')]: PHONE });
    expect(pickup.readPickupJournal()).toEqual([]);
});

const OTHER_PHONE = '0960007999';
async function editPhone(id: string, phone: string) {
    uiState.editingItemId = id;
    uiState.editingPhoneShown = dataState.scanHistory.find((row: any) => row.id === id)?.phone;
    const input = document.createElement('input');
    refTo('editPhoneInput')(input);
    setFieldValue('editPhoneInput', phone);
    const saved = await saveEditedPhone();
    refTo('editPhoneInput')(null);
    return saved;
}
function phoneOnOtherDevice(id: string, phone: string) {
    const row = getAt(HISTORY + '/' + id);
    setAt(HISTORY + '/' + id, { ...row, phone });
    staleWriteLands(row.barcodes.filter((b: any) => b.isClosed).map((b: any) => ({ key: key(b.code), phoneKey: pickup.getPickupPhoneKey({ ...row, phone }), closed: true })), true);
}

it.each(['row', 'one'])('A933 (%s) ៖ another device changes the phone while the close writes the day ➜ the parcel counts for the phone of its row', async (mode) => {
    seedItem('v12', ['ZZV1101'], []);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => phoneOnOtherDevice('v12', OTHER_PHONE));
    expect(await reopen(mode, 'v12', 'ZZV1101')).toBe(true);
    await sleep(40);
    expect(getAt(HISTORY + '/v12').phone, 'លក្ខខណ្ឌមុន').toBe(OTHER_PHONE);
    expect(ownersOf()).toEqual({ [key('ZZV1101')]: OTHER_PHONE });
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A933 ៖ two devices change the phone of a picked up parcel · the older write lands last ➜ the day names the phone of the row', async () => {
    seedItem('v13', ['ZZV1201'], ['ZZV1201']);
    loadViewsFromServer();
    await holdPickupWrite(2, async () => phoneOnOtherDevice('v13', OTHER_PHONE));
    await editPhone('v13', '0960007111');
    await sleep(60);
    expect(getAt(HISTORY + '/v13').phone, 'លក្ខខណ្ឌមុន').toBe(OTHER_PHONE);
    expect(ownersOf()).toEqual({ [key('ZZV1201')]: OTHER_PHONE });
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('A933 ៖ a phone edit after a Reset still brings no key back', async () => {
    seedItem('v14', ['ZZV1301'], ['ZZV1301']);
    await pickup.capturePickupContext(DAY);
    resetOnOtherDevice();
    loadViewsFromServer();
    const cost = watchCost();
    await editPhone('v14', '0960007111');
    await sleep(60);
    expect(getAt(HISTORY + '/v14').phone).toBe('0960007111');
    expect(ownersOf()).toEqual({});
    expect(cost.shop, 'មិនអានហាងទាំងមូល').toBe(0);
    expect(toastTexts().filter((text) => !text.startsWith('✅')), 'គ្មានអ្វីរង់ចាំ ➜ មិនប្រាប់ឱ្យរង់ចាំ').toEqual([]);
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each(['live', 'after a restart'])('A933 (%s) ៖ another device picks the parcel up just before a phone edit lands ➜ the parcel counts for the new phone and nothing else is added', async (when) => {
    seedItem('v16', ['ZZV1501', 'ZZV1502'], []);
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    let closed = false;
    lab.txGate = (path: string) => {
        if (path === HISTORY + '/v16' && !closed) { closed = true; closeOnOtherDevice('v16', ['ZZV1501']); }
        return path === PICKUP + '/' + DAY && when !== 'live' ? new Promise<void>(() => {}) : null;
    };
    void editPhone('v16', OTHER_PHONE);
    await sleep(60);
    expect([closed, getAt(HISTORY + '/v16').phone], 'លក្ខខណ្ឌមុន').toEqual([true, OTHER_PHONE]);
    if (when !== 'live') {
        expect(ownersOf(), 'លក្ខខណ្ឌមុន ៖ នៅរាប់ក្រោមលេខចាស់').toEqual({ [key('ZZV1501')]: PHONE });
        lab.txGate = null;
        await restartAndResume();
    }
    expect(ownersOf()).toEqual({ [key('ZZV1501')]: OTHER_PHONE });
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it.each([['row', true, PHONE], ['one', true, PHONE], ['row', false, PHONE], ['one', false, PHONE], ['row', true, 'គ្មានលេខ'], ['one', false, 'គ្មានលេខ']])('A933 cost (%s · closed before: %s · %s) ៖ nobody else touches the parcel ➜ two pickup writes and no read of the whole shop', async (mode, closed, phone) => {
    seedItem('v15', ['ZZV1401', 'ZZV1402'], closed ? ['ZZV1401', 'ZZV1402'] : []);
    if (phone !== PHONE) {
        const row = { ...getAt(HISTORY + '/v15'), phone };
        setAt(HISTORY + '/v15', row);
        if (closed) setAt(PICKUP + '/' + DAY, pickup.buildPickupRecordFromSet({ [key('ZZV1401')]: pickup.getPickupPhoneKey(row), [key('ZZV1402')]: pickup.getPickupPhoneKey(row) }));
    }
    loadViewsFromServer();
    await pickup.capturePickupContext(DAY);
    const cost = watchCost();
    expect(await reopen(mode as string, 'v15', 'ZZV1401')).toBe(true);
    await sleep(40);
    expect(cost).toEqual({ writes: 2, shop: 0 });
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
});

/** ការមើលក្រោយការសរសេរ ឃើញថាថ្ងៃខុសពីជួរ ➜ ការជួសជុលដាច់ខ្សែ ឬ App បិទ ➜ App ដែលបើកវិញត្រូវធ្វើវាឱ្យចប់ (ទោះការសរសេរដំបូងចប់ហើយ)។ */
async function repairCutAfter(act: () => void, run: () => Promise<any>) {
    await pickup.capturePickupContext(DAY);
    let writes = 0, acted = false;
    lab.txGate = (path: string) => (path === PICKUP + '/' + DAY && ++writes > 2 ? new Promise<void>(() => {}) : null);
    lab.getGate = (path: string) => { if (path === PICKUP + '/' + DAY && writes === 2 && !acted) { acted = true; act(); } return null; };
    void run();
    await sleep(80);
    expect([acted, writes], 'លក្ខខណ្ឌមុន ៖ ការជួសជុលចាប់ផ្ដើម ហើយដាច់').toEqual([true, 3]);
    expect(pickup.readPickupJournal().length, 'លក្ខខណ្ឌមុន ៖ កំណត់ត្រានៅសល់').toBe(1);
    lab.txGate = null;
    lab.getGate = null;
}
const dropKeyLate = (code: string) => {
    const owners = { ...ownersOf() };
    delete owners[key(code)];
    const metadata = pickup.pickupMetadata(dayOf());
    setAt(PICKUP + '/' + DAY, pickup.buildPickupRecordFromSet(owners, { revision: metadata.revision + 1, epoch: metadata.epoch }));
};

it.each([['row', ['ZZX0001', 'ZZX0002']], ['one', ['ZZX0001']]])('ការបើកវិញយឺតរបស់ឧបករណ៍ផ្សេងលុប key ក្រោយការបិទ (%s) ហើយការជួសជុលដាច់ ➜ App ដែលបើកវិញដាក់ key មកវិញ', async (mode, counted) => {
    seedItem('x1', ['ZZX0001', 'ZZX0002'], []);
    loadViewsFromServer();
    await repairCutAfter(() => dropKeyLate('ZZX0001'), () => (mode === 'row' ? toggleCloseStatus('x1') : toggleIndividualBarcodeClose('x1', 'ZZX0001')));
    expect(ownersOf(), 'លក្ខខណ្ឌមុន ៖ key បាត់').toEqual(mode === 'row' ? { [key('ZZX0002')]: PHONE } : {});
    await restartAndResume();
    expect(ownersOf()).toEqual(Object.fromEntries((counted as string[]).map((code) => [key(code), PHONE])));
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('ការកែលេខ ៖ ឧបករណ៍ផ្សេងដាក់លេខចាស់លើ key ហើយការជួសជុលដាច់ ➜ App ដែលបើកវិញដាក់លេខថ្មី', async () => {
    seedItem('x2', ['ZZX0101'], ['ZZX0101']);
    loadViewsFromServer();
    const metadata = () => pickup.pickupMetadata(dayOf());
    await repairCutAfter(() => setAt(PICKUP + '/' + DAY, pickup.buildPickupRecordFromSet({ [key('ZZX0101')]: PHONE }, { revision: metadata().revision + 1, epoch: metadata().epoch })), () => editPhone('x2', OTHER_PHONE));
    expect([getAt(HISTORY + '/x2').phone, ownersOf()], 'លក្ខខណ្ឌមុន').toEqual([OTHER_PHONE, { [key('ZZX0101')]: PHONE }]);
    await restartAndResume();
    expect(ownersOf()).toEqual({ [key('ZZX0101')]: OTHER_PHONE });
    consistentDay();
    expect(pickup.readPickupJournal()).toEqual([]);
});

it('ការជួសជុលដាច់ រួច Reset ➜ App ដែលបើកវិញមិននាំ key ចាស់មកវិញ', async () => {
    seedItem('x3', ['ZZX0201'], []);
    loadViewsFromServer();
    await repairCutAfter(() => dropKeyLate('ZZX0201'), () => toggleCloseStatus('x3'));
    resetOnOtherDevice();
    await restartAndResume();
    expect(ownersOf()).toEqual({});
    expect(pickup.readPickupJournal()).toEqual([]);
});
