/**
 * ⛔ journal សម្អាត (Delete · សម្អាតកញ្ចប់យករួច) ជាប់នៅ stage `slot`/`moved` ៖ ធុងសំរាមចុះលើ server រួច តែ App ស្លាប់មុនលុប journal ➜
 *    ឧបករណ៍ផ្សេងស្តារធុងសំរាមនោះ (receipt `restore` ក្នុង zoew_trash_consumptions)។
 *    ច្បាប់ (resumeCleanupJournalEntry · cleanupTrashRestored) ៖ receipt ស្តារត្រូវនឹង generation · deletedAt · rowBirth ➜ journal ចូលនិវត្តន៍ ·
 *    លុយមិនប្រែ · reload ម្តងហើយម្តងទៀតមិនដក/បូកស្ទួន។ ករណី ១–៥ ៖ ការដករបស់ Remove · abandon · pickup · Delete ត្រឹមត្រូវ និងតែម្តង។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, readCleanupJournal, releaseCleanupJournalLive, resumeInterruptedCleanups } from '../../../../ZoeW/src/domain/cleanup';
import { executeRestoreItem } from '../../../../ZoeW/src/features/restore';
import { removeSingleBarcode } from '../../../../ZoeW/src/features/barcode-ops';
import { deleteSingleItem } from '../../../../ZoeW/src/features/entry-ops';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const DAY = '2026-09-20';
const MONTH = '2026-09';
const ID = 'id_x';
const HOST = 'https://shop.firebaseio.com';

const lab = {
    store: {} as Record<string, any>,
    // ការសរសេរ transaction ដែលចុះលើ server តែចម្លើយមិនមកវិញ (App ស្លាប់)
    hang: { trash: false, history: false },
    beforeTx: null as ((path: string) => void) | null,
    historyArmed: false
};

function clone<T>(value: T): T {
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
}
function split(path: string) {
    return String(path || '').split('/').filter(Boolean);
}
function getAt(path: string) {
    let cur: any = lab.store;
    for (const key of split(path)) {
        if (cur === null || cur === undefined || typeof cur !== 'object') return null;
        cur = cur[key];
    }
    return cur === undefined ? null : clone(cur);
}
function prune(node: any): any {
    if (node === null || node === undefined) return null;
    if (typeof node !== 'object') return node;
    const out: any = Array.isArray(node) ? [] : {};
    let keys = 0;
    for (const key of Object.keys(node)) {
        const value = prune(node[key]);
        if (value === null || value === undefined) continue;
        out[key] = value;
        keys++;
    }
    return keys ? out : null;
}
function setAt(path: string, value: any) {
    const parts = split(path);
    if (!parts.length) { lab.store = prune(clone(value)) || {}; return; }
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] === null || cur[parts[i]] === undefined || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    const next = prune(clone(value));
    if (next === null) delete cur[parts[parts.length - 1]]; else cur[parts[parts.length - 1]] = next;
    lab.store = prune(lab.store) || {};
}
const INC = '__inc__';
function makeRef(path = '') {
    const p = split(path).join('/');
    return { path: p, key: split(p).pop() || null, toString: () => HOST + '/' + p };
}
function snap(ref: any, value: any) {
    return { key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined };
}
const hung = () => new Promise(() => {});
function hangsAfterApply(path: string) {
    if (path.startsWith(TRASH + '/')) return lab.hang.trash && journalStage() !== 'flip';
    if (path.startsWith(HISTORY + '/')) return lab.hang.history && lab.historyArmed;
    return false;
}
function makeFb() {
    return {
        ref: (_db: any, path = '') => makeRef(path),
        increment: (n: number) => ({ [INC]: n }),
        get: async (ref: any) => snap(ref, getAt(ref.path)),
        update: async (ref: any, updates: any) => {
            for (const key of Object.keys(updates)) {
                const path = [ref.path, key].filter(Boolean).join('/');
                let value = updates[key];
                if (value && typeof value === 'object' && value[INC] !== undefined) value = (Number(getAt(path)) || 0) + value[INC];
                setAt(path, value);
            }
        },
        set: async (ref: any, value: any) => { setAt(ref.path, value); },
        runTransaction: async (ref: any, updater: any) => {
            if (lab.beforeTx) lab.beforeTx(ref.path);
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            setAt(ref.path, proposed);
            if (hangsAfterApply(ref.path)) return hung();
            return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
}
const flush = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

function barcode(code: string, cod: number, createdAt: number) {
    return { code, time: '08:00:00 (' + DAY + ')', cod, dod: 0, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt };
}
function seed(items: any[]) {
    lab.store = {
        zoew_restore_policy: { shop: { v: 1, mode: 'local', scope: HOST, branch: '', epoch: 1 } },
        [HISTORY]: Object.fromEntries(items.map((it) => [it.id, clone(it)])),
        [TRASH]: {},
        [DAILY]: { [DAY]: { codDollar: 100, dodDollar: 0, totalCount: 10, op: 'op_seeddaily01', ops: { op_seeddaily01: 1 } } },
        [MONTHLY]: { [MONTH]: { codDollar: 100, dodDollar: 0, totalCount: 10, op: 'op_seedmonth01', ops: { op_seedmonth01: 1 } } }
    };
    firebaseState.db = { name: 'test-db', app: { options: { databaseURL: HOST } } } as any;
    firebaseState.fb = makeFb() as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
    acceptFixtureSession();
    firebaseState.isDatabaseInitialized = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.sessionExpiryCheck = 'live'; firebaseState.serverClockTrusted = true;
    firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.dbListenersFailed = false;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.dbRefHistory = makeRef(HISTORY) as any;
    firebaseState.dbRefDeleted = makeRef(TRASH) as any;
    firebaseState.dbRefDailyRevenue = makeRef(DAILY) as any;
    firebaseState.dbRefMonthlyRevenue = makeRef(MONTHLY) as any;
    firebaseState.dbRefDailyPickup = makeRef('zoew_daily_pickup_cod_dod') as any;
    firebaseState.dbRefDailyCollected = makeRef('zoew_daily_collected_cod_dod') as any;
    dataState.scanHistory = items.map((it) => clone(it));
    dataState.deletedItems = [];
    dataState.dailyRevenueData = clone(lab.store[DAILY]);
    dataState.monthlyRevenueData = clone(lab.store[MONTHLY]);
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
}
function expiredItem(id = ID, cod = 10) {
    const old = getServerNow() - ABANDON_AGE_MS - 3600000;
    const a = barcode('A', cod, old);
    return { id, phone: '012', scanDate: DAY, time: a.time, createdAt: old, count: 1, cod, dod: 0, price: cod, isClosed: false, isCalled: false, barcode: 'A', barcodes: [a] };
}
function syncLocalViewsFromServer() {
    dataState.scanHistory = Object.values(getAt(HISTORY) || {}).map((v: any) => clone(v));
    dataState.deletedItems = Object.values(getAt(TRASH) || {}).map((v: any) => clone(v));
    dataState.dailyRevenueData = clone(getAt(DAILY) || {});
    dataState.monthlyRevenueData = clone(getAt(MONTHLY) || {});
}
function reloadPage() {
    lab.hang = { trash: false, history: false };
    lab.beforeTx = null;
    firebaseState.authGeneration++;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
    firebaseState.auth = { ...firebaseState.auth, currentUser: { ...firebaseState.auth.currentUser } };
    acceptFixtureSession();
    cleanupInFlight.clear();
    for (const id of cleanupJournalLive.keys()) releaseCleanupJournalLive(id);
    dataState.cleanupResumeInFlight = false;
    syncLocalViewsFromServer();
}
async function restoreOnOtherDevice(trashId: string) {
    syncLocalViewsFromServer();
    uiState.pendingRestoreId = trashId;
    await executeRestoreItem();
    await flush();
}
const ledger = () => getAt(DAILY + '/' + DAY) || {};
const month = () => getAt(MONTHLY + '/' + MONTH) || {};
const money = () => ({ day: [ledger().codDollar, ledger().totalCount], month: [month().codDollar, month().totalCount] });
const journalStage = () => (readCleanupJournal()[0] || {}).stage;

beforeEach(() => {
    lab.hang = { trash: false, history: false };
    lab.beforeTx = null;
    lab.historyArmed = false;
    uiState.toasts = [];
    try { localStorage.clear(); } catch {}
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    activeRestoreClaims.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.cleanupResumeInFlight = false;
    (window as any).ZoeErrors = { capture: vi.fn() };
    vi.stubGlobal('confirm', () => true);
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(getAt(new URL(url).pathname.replace(/\.json$/, ''))), { status: 200 }));
    firebaseState.authGeneration++;
});

afterEach(() => {
    firebaseState.authGeneration++;
    firebaseState.isDatabaseConnected = false;
    firebaseState.db = null;
    clearTimeout(dataState.cleanupSweepTimer); dataState.cleanupSweepTimer = null;
    dataState.cleanupSweepVisited.clear();
    for (const id of cleanupJournalLive.keys()) releaseCleanupJournalLive(id);
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

function row(id: string, bcs: any[]) {
    const cod = bcs.reduce((s, b) => s + b.cod, 0);
    return { id, phone: '012', scanDate: DAY, time: bcs[0].time, createdAt: bcs[0].createdAt, count: bcs.length, cod, dod: 0, price: cod, isClosed: bcs.every(b => b.isClosed), isCalled: false, barcode: bcs[0].code, barcodes: bcs };
}
const allTrash = () => Object.values(getAt(TRASH) || {}) as any[];

describe('ការដករបស់ការសម្អាតចុះត្រឹមត្រូវ និងតែម្តង', () => {
    it('១ Remove ដកតាមតម្លៃ barcode លើ server មិនមែនតម្លៃក្នុងស្រុកចាស់', async () => {
        const at = getServerNow() - 3600000;
        seed([row(ID, [barcode('A', 10, at), barcode('B', 3, at)])]);
        setAt(HISTORY + '/' + ID + '/barcodes/0/cod', 15);
        setAt(HISTORY + '/' + ID + '/cod', 18);
        const r = await removeSingleBarcode(ID, 'A');
        await flush();
        expect(r).toBe('done');
        expect(money()).toEqual({ day: [85, 9], month: [85, 9] });
        expect(allTrash().map(t => t.barcodes.map((b: any) => [b.code, b.cod, b.isDeducted]))).toEqual([[['A', 15, true]]]);
    }, 20000);

    it('២ ជួរចម្រុះ ៖ abandon ដកតែ barcode បើកដែលហួសអាយុ · សម្អាតកញ្ចប់យករួចមិនដកដាច់ខាត', async () => {
        const old = getServerNow() - ABANDON_AGE_MS - 3600000;
        const a = { ...barcode('A', 4, old), isClosed: true, closedAt: getServerNow() - 3 * 3600000 };
        seed([row(ID, [a, barcode('B', 7, old), barcode('C', 5, old)])]);
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [88, 8], month: [88, 8] });
        syncLocalViewsFromServer();
        await claimAndCleanupItem(ID, 'close');
        await flush();
        expect(money()).toEqual({ day: [88, 8], month: [88, 8] });
        const t = allTrash().map(x => [x.trashReason, x.barcodes.map((b: any) => [b.code, b.isDeducted])]).sort();
        expect(t).toEqual([['pickup', [['A', false]]], ['returned', [['B', true], ['C', true]]]]);
        expect(getAt(HISTORY + '/' + ID)).toBeNull();
    }, 20000);

    it('៣ Remove ដាច់ក្រោយ history ចុះ មុនសរសេរធុងសំរាម ➜ resume ដកតែម្តង', async () => {
        const at = getServerNow() - 3600000;
        seed([row(ID, [barcode('A', 10, at), barcode('B', 3, at)])]);
        lab.beforeTx = (path) => { if (path.startsWith(HISTORY + '/')) lab.historyArmed = readCleanupJournal().length > 0; };
        lab.hang.history = true;
        void removeSingleBarcode(ID, 'A');
        await flush();
        expect(readCleanupJournal().map(e => e.stage)).toEqual(['slot']);
        lab.historyArmed = false;
        reloadPage();
        await resumeInterruptedCleanups();
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(allTrash().map(t => t.barcodes.map((b: any) => [b.code, b.isDeducted]))).toEqual([[['A', true]]]);
        expect(readCleanupJournal()).toHaveLength(0);
        reloadPage();
        await resumeInterruptedCleanups();
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
    }, 20000);

    it('៤ abandon ដាច់ក្រោយ history ចុះ មុនសរសេរ journal ឡើងវិញ ➜ resume ដកតែម្តង', async () => {
        seed([expiredItem(ID, 10)]);
        lab.beforeTx = (path) => { if (path.startsWith(HISTORY + '/')) lab.historyArmed = readCleanupJournal().length > 0; };
        lab.hang.history = true;
        void claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(readCleanupJournal().map(e => e.stage)).toEqual(['slot']);
        lab.historyArmed = false;
        reloadPage();
        await resumeInterruptedCleanups();
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(allTrash().map(t => [t.trashReason, t.barcodes.map((b: any) => [b.code, b.isDeducted])])).toEqual([['returned', [['A', true]]]]);
        expect(readCleanupJournal()).toHaveLength(0);
    }, 20000);

    it('៥ Delete មិនដកលុយ ហើយរក្សា isDeducted', async () => {
        const at = getServerNow() - 3600000;
        seed([row(ID, [barcode('A', 10, at), barcode('B', 3, at)])]);
        const r = await deleteSingleItem(ID, { confirmed: true, quiet: true });
        await flush();
        expect(r).toBe('deleted');
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(allTrash().map(t => [t.trashReason, t.barcodes.map((b: any) => b.isDeducted)])).toEqual([['delete', [false, false]]]);
    }, 20000);
});

describe('⛔ journal ជាប់ stage slot ក្រោយការស្តារលើឧបករណ៍ផ្សេង ➜ ត្រូវចូលនិវត្តន៍', () => {
    it('៦ Delete ៖ ធុងសំរាមចុះ · App ស្លាប់មុនលុប journal · ស្តារលើឧបករណ៍ផ្សេង ➜ journal ចូលនិវត្តន៍ · លុយមិនប្រែ', async () => {
        const at = getServerNow() - 3600000;
        seed([row(ID, [barcode('A', 10, at)])]);
        lab.hang.trash = true;
        void deleteSingleItem(ID, { confirmed: true, quiet: true });
        await flush();
        expect(readCleanupJournal().map(e => [e.reason, e.stage])).toEqual([['delete', 'slot']]);
        const trashId = readCleanupJournal()[0].trashItem.id;
        expect(getAt(TRASH + '/' + trashId)).not.toBeNull();
        reloadPage();
        await restoreOnOtherDevice(trashId);
        expect(getAt(TRASH + '/' + trashId)).toBeNull();
        expect(getAt('zoew_trash_consumptions/' + trashId)?.kind).toBe('restore');
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        for (let i = 0; i < 5; i++) { reloadPage(); await resumeInterruptedCleanups(); await flush(); }
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(readCleanupJournal().map(e => [e.reason, e.stage])).toEqual([]);
    }, 30000);
    it('៧ សម្អាតកញ្ចប់យករួច ៖ ធុងសំរាមចុះ · App ស្លាប់មុនលុប journal · ស្តារលើឧបករណ៍ផ្សេង ➜ journal ចូលនិវត្តន៍ · លុយមិនប្រែ', async () => {
        const at = getServerNow() - 5 * 3600000;
        const a = { ...barcode('A', 10, at), isClosed: true, closedAt: getServerNow() - 3 * 3600000 };
        seed([row(ID, [a])]);
        lab.hang.trash = true;
        void claimAndCleanupItem(ID, 'close');
        await flush();
        expect(readCleanupJournal().map(e => [e.reason, e.stage])).toEqual([['close', 'slot']]);
        const trashId = readCleanupJournal()[0].trashItem.id;
        expect(getAt(TRASH + '/' + trashId)?.trashReason).toBe('pickup');
        reloadPage();
        await restoreOnOtherDevice(trashId);
        expect(getAt('zoew_trash_consumptions/' + trashId)?.kind).toBe('restore');
        for (let i = 0; i < 5; i++) { reloadPage(); await resumeInterruptedCleanups(); await flush(); }
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(readCleanupJournal().map(e => [e.reason, e.stage])).toEqual([]);
    }, 30000);
});
