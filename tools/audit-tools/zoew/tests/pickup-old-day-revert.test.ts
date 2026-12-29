// A698 (ពិនិត្យកូដម្តងទៀតក្រោយ A695) ៖ listener ប្រចាំថ្ងៃសួរតែថ្ងៃក្នុង DAILY_WINDOW_MONTHS ខែចុងក្រោយ។ barcode ដែលបិទក្នុង ZoeW
// តែមិនទាន់ Sign ក្នុង ZTO (ZTO Palm login) នៅក្នុងប្រវត្តិរហូត ➜ ថ្ងៃស្កេនរបស់វាអាចចាស់ជាងបង្អួចនោះ។ ការបើក (reopen) វាលុប key «យករួច»
// មុន ហើយពេលប្រតិបត្តិការប្រវត្តិបរាជ័យ វាត្រឡប់ key ទៅស្ថានភាពមុន។ ស្ថានភាពមុននោះយកពីទិដ្ឋភាពក្នុង memory ដែលគ្មានថ្ងៃនោះ
// ➜ «មិនបានបិទ» ➜ key ដែល server មានពីមុនមិនត្រឡប់មកវិញ («យករួច» ខ្វះមួយកញ្ចប់)។ ឥឡូវ៖ ថ្ងៃដែលទិដ្ឋភាពមិនទាន់មាន ស្ថានភាពមុនជា
// «មិនដឹង» ហើយការត្រឡប់វិញសម្រេចពីការពិតលើ server (ប្រវត្តិ + ធុងសំរាម) ⛔ មិនដែលពីទិដ្ឋភាពមិនពេញ។
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import * as cleanup from '../../../../ZoeW/src/domain/cleanup';
import * as pickup from '../../../../ZoeW/src/domain/pickup';
import { reapplyPickupMarks, revertPickupMarks } from '../../../../ZoeW/src/domain/collected';
import { toggleIndividualBarcodeClose } from '../../../../ZoeW/src/features/barcode-ops';
import { restoreInFlight } from '../../../../ZoeW/src/features/restore';
import { dailyScopeLoaded, dailyWindowStartKey } from '../../../../ZoeW/src/services/daily-window';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const PICKUP = 'zoew_daily_pickup_cod_dod';
const MIRROR = 'zoew_daily_collected_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const H = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 5, 9, 30, 0);
const OLD_AT = Date.UTC(2026, 5, 10, 3, 0, 0);
const OLD = getZoneDateKey(OLD_AT, 0);
const RECENT = getZoneDateKey(NOW - 2 * H, 0);
const PHONE = '0960007361';
const DB = { name: 'a698-shop' };
const SHOP_CONFIG = JSON.stringify({ apiKey: 'k', databaseURL: 'https://a698-pickup-default-rtdb.firebaseio.com', projectId: 'p' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = (code: string) => barcodeRegistryKey(code);

const lab = { store: {} as Record<string, any>, txGate: null as null | ((path: string) => Promise<void> | null) };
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
const makeRef = (db: any, path = '') => ({ db, path: split(path).join('/'), key: split(path).pop() || null });
const snap = (ref: any, value: any) => ({ key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined });
function makeFb() {
    return {
        ref: (db: any, path = '') => makeRef(db, path),
        increment: (n: number) => ({ __inc__: n }),
        get: async (ref: any) => { await sleep(1); return snap(ref, getAt(ref.path)); },
        set: async (ref: any, value: any) => { await sleep(1); setAt(ref.path, value); },
        update: async (ref: any, updates: any) => {
            await sleep(1);
            Object.keys(updates).forEach((k) => {
                const path = [ref.path, k].filter(Boolean).join('/');
                let value = updates[k];
                if (value && typeof value === 'object' && value.__inc__ !== undefined) value = (Number(getAt(path)) || 0) + value.__inc__;
                setAt(path, value);
            });
        },
        runTransaction: (ref: any, updater: any) => {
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

function seedClosedOldRow(id: string, codes: string[]) {
    const barcodes = codes.map((code, i) => ({ code, isClosed: true, closedAt: OLD_AT + H, cod: 4 + i, dod: 1, isDeducted: false, isFromDeletion: false,
        createdAt: OLD_AT, time: '10:00:00', locker: 'N/A' }));
    const cod = barcodes.reduce((s, b) => s + b.cod, 0);
    setAt(HISTORY + '/' + id, { id, phone: PHONE, scanDate: OLD, isClosed: true, closedAt: OLD_AT + H, createdAt: OLD_AT, cod, dod: codes.length,
        price: cod + codes.length, count: codes.length, barcode: codes[0], time: '10:00:00 (' + OLD + ')', barcodes });
    codes.forEach((code) => setAt('zoew_barcode_registry/' + key(code), true));
    const set: Record<string, string> = {};
    codes.forEach((code) => { set[key(code)] = PHONE; });
    setAt(PICKUP + '/' + OLD, { packagesPickedUp: codes.length, pickedUpPhones: { [PHONE]: codes.length }, pickedUpBarcodes: set, pickupRevision: 3, pickupResetEpoch: 0 });
    setAt(PICKUP + '/' + RECENT, { packagesPickedUp: 0, pickupRevision: 1, pickupResetEpoch: 0 });
    setAt(DAILY + '/' + OLD, { codDollar: cod, dodDollar: codes.length, totalCount: codes.length });
    setAt(MONTHLY + '/' + OLD.substring(0, 7), { codDollar: cod, dodDollar: codes.length, totalCount: codes.length });
}

function loadWindowedViews(windowed: boolean) {
    const list = (root: string) => { const raw = getAt(root) || {}; return Object.keys(raw).map((k) => Object.assign({ id: k }, raw[k])); };
    const days = (root: string) => {
        const raw = getAt(root) || {};
        if (!windowed) return raw;
        const from = dailyWindowStartKey(NOW);
        return Object.fromEntries(Object.entries(raw).filter(([day]) => day >= from));
    };
    firebaseState.dailyWindowFrom = windowed ? dailyWindowStartKey(NOW) : '';
    firebaseState.dailyArchiveState = 'idle';
    dataState.scanHistory = list(HISTORY);
    dataState.deletedItems = list(TRASH);
    dataState.dailyPickupData = days(PICKUP);
    dataState.dailyRevenueData = days(DAILY);
    dataState.monthlyRevenueData = getAt(MONTHLY) || {};
    dataState.dailyCollectedData = getAt(MIRROR) || {};
}

const pickupKeys = (day: string) => Object.keys((getAt(PICKUP + '/' + day) || {}).pickedUpBarcodes || {}).sort();
const pickupCount = (day: string) => (getAt(PICKUP + '/' + day) || {}).packagesPickedUp;

let pickupDeleted = false;
function holdHistoryRowAfterPickupDelete(id: string, day: string, code: string) {
    pickupDeleted = false;
    lab.txGate = (path: string) => {
        if (path !== HISTORY + '/' + id) return null;
        return (async () => {
            for (let i = 0; i < 200 && pickupKeys(day).includes(key(code)); i++) await sleep(2);
            pickupDeleted = !pickupKeys(day).includes(key(code));
            const row = getAt(path);
            setAt(path, { ...row, scanPending: { op: 'other-device' } });
        })();
    };
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    lab.store = {};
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
    pickup.pickupIntentsLive.clear();
    cleanup.cleanupJournalLive.clear();
    cleanup.cleanupInFlight.clear();
    activeRestoreClaims.clear();
    restoreInFlight.clear();
    firebaseState.authGeneration++;
    firebaseState.auth = { currentUser: { uid: 'a698-pickup' } } as any;
    firebaseState.db = DB as any;
    firebaseState.firebaseConfig = { databaseURL: 'https://a698-pickup-default-rtdb.firebaseio.com' } as any;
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
    firebaseState.dailyWindowFrom = '';
    firebaseState.dailyArchiveState = 'idle';
    firebaseState.dbLivenessProbe = null as any;
    firebaseState.serverClockTrusted = false;
    firebaseState.isDatabaseConnected = false;
    firebaseState.isDatabaseInitialized = false;
    appLocalStore.clear();
});

for (const windowed of [false, true]) {
    it(`A698 ៖ បើក barcode បិទលើថ្ងៃចាស់ ហើយប្រវត្តិបដិសេធ ➜ key «យករួច» ត្រឡប់មកវិញ (${windowed ? 'ថ្ងៃនៅក្រៅបង្អួច' : 'ទិដ្ឋភាពពេញ'})`, async () => {
        seedClosedOldRow('o1', ['ZZW0001', 'ZZW0002']);
        loadWindowedViews(windowed);
        expect(dailyScopeLoaded(OLD), 'លក្ខខណ្ឌមុន ៖ ថ្ងៃចាស់ក្នុង/ក្រៅទិដ្ឋភាព').toBe(!windowed);
        holdHistoryRowAfterPickupDelete('o1', OLD, 'ZZW0001');
        await toggleIndividualBarcodeClose('o1', 'ZZW0001');
        for (let i = 0; i < 80 && pickupKeys(OLD).length !== 2; i++) await sleep(10);
        expect(pickupDeleted, 'លក្ខខណ្ឌមុន ៖ ការបើកលុប key «យករួច» លើ server មុនប្រវត្តិបដិសេធ').toBe(true);
        expect((getAt(HISTORY + '/o1') || {}).barcodes.find((b: any) => b.code === 'ZZW0001').isClosed, 'លក្ខខណ្ឌមុន ៖ ការបើកមិនបាន commit').toBe(true);
        expect(pickupKeys(OLD)).toEqual([key('ZZW0001'), key('ZZW0002')].sort());
        expect(pickupCount(OLD)).toBe(2);
        expect((getAt(PICKUP + '/' + OLD) || {}).pickedUpPhones).toEqual({ [PHONE]: 2 });
    });
}

it('A698 ៖ ថ្ងៃដែលទិដ្ឋភាពមិនទាន់មាន ➜ គ្មានកំណត់ត្រាពាក់កណ្តាលក្នុង memory · ស្ថានភាពមុនជា «មិនដឹង»', async () => {
    seedClosedOldRow('o2', ['ZZW0011']);
    loadWindowedViews(true);
    const context = pickup.capturePickupContext(OLD);
    const applied = pickup.markPickupBarcodes(OLD, [{ key: key('ZZW0011'), phoneKey: PHONE, closed: false }], false, context);
    expect(dataState.dailyPickupData[OLD], 'ថ្ងៃក្រៅទិដ្ឋភាពមិនត្រូវសរសេរពាក់កណ្តាល').toBeUndefined();
    expect(applied?.previous).toEqual([{ key: key('ZZW0011'), phoneKey: null, closed: false, unknown: true }]);
    await applied?.commit;
    const control = pickup.markPickupBarcodes(RECENT, [{ key: key('ZZW0099'), phoneKey: PHONE, closed: true }], false, pickup.capturePickupContext(RECENT));
    expect(control?.previous, 'ថ្ងៃក្នុងទិដ្ឋភាព ៖ ស្ថានភាពមុនដឹងច្បាស់').toEqual([{ key: key('ZZW0099'), phoneKey: null, closed: false }]);
    expect(dataState.dailyPickupData[RECENT]?.pickedUpBarcodes).toEqual({ [key('ZZW0099')]: PHONE });
    await control?.commit;
});

it('A698 ៖ កែលេខទូរស័ព្ទ ៖ key ដែល server មិនរាប់ពីមុន ហើយស្ថានភាពមុនមិនដឹង ➜ សម្រេចពីការពិតលើ server ⛔ មិនលុបដោយងងឹត', async () => {
    seedClosedOldRow('o3', ['ZZW0021', 'ZZW0022']);
    const moved = getAt(HISTORY + '/o3').barcodes.find((b: any) => b.code === 'ZZW0022');
    setAt(TRASH + '/pk_o3', { id: 'pk_o3', phone: PHONE, scanDate: OLD, trashReason: 'pickup', isFromDeletion: true, deletedAt: NOW - H, barcodes: [moved] });
    const row = getAt(HISTORY + '/o3');
    row.barcodes = row.barcodes.filter((b: any) => b.code !== 'ZZW0022');
    row.count = 1;
    setAt(HISTORY + '/o3', row);
    loadWindowedViews(true);
    const context = pickup.capturePickupContext(OLD);
    const NEW_PHONE = '0960007362';
    const marks = [key('ZZW0021'), key('ZZW0022')].map((k) => ({ key: k, phoneKey: NEW_PHONE, closed: true }));
    const applied = pickup.markPickupBarcodes(OLD, marks, true, context);
    await applied?.commit;
    const serverMarks = [{ key: key('ZZW0021'), phoneKey: NEW_PHONE, closed: true }];
    const reapplied = reapplyPickupMarks(applied, serverMarks, OLD, true);
    await reapplied?.commit;
    expect(pickupKeys(OLD), 'ZZW0022 នៅក្នុងធុងសំរាម «យករួច» ➜ នៅតែរាប់').toEqual([key('ZZW0021'), key('ZZW0022')].sort());
    expect(pickupCount(OLD)).toBe(2);
});

it('A698 ៖ ស្ថានភាពមុនមិនដឹង ហើយរក barcode មិនឃើញក្នុងប្រវត្តិ ឬធុងសំរាមលើ server ➜ មិនសរសេរ key នោះ · ទុកឲ្យ recovery សម្រេច', async () => {
    seedClosedOldRow('o4', ['ZZW0031']);
    setAt(HISTORY + '/o4', null);
    loadWindowedViews(true);
    const before = getAt(PICKUP + '/' + OLD);
    const context = pickup.capturePickupContext(OLD);
    const applied = { scanDate: OLD, context, marks: [{ key: key('ZZW0031'), phoneKey: PHONE, closed: false }],
        previous: [{ key: key('ZZW0031'), phoneKey: null, closed: false, unknown: true }] };
    const reverted = revertPickupMarks(applied, null, true);
    expect(await reverted?.commit).toBeNull();
    expect(getAt(PICKUP + '/' + OLD), 'key មិនត្រូវលុប ឬប្តូរ').toEqual(before);
});
