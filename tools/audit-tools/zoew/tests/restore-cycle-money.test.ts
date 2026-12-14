/**
 * ⛔ វដ្តស្តារលុយ (regression) ៖ ការស្តារពីធុងសំរាមបូកលុយវិញស្មើតែចំនួនដែលបានដកពិត (receipt) · តែម្តង។
 *    គ្រប executeRestoreItem លើ Remove ➜ ស្តារ ➜ Remove ម្តងទៀត · finalize ចុះតែចម្លើយបាត់ · finalize ដាច់ (lease ផុត) ·
 *    ស្តារបញ្ចូលជួរបើកដែលមានស្រាប់ · ការដកដែលត្រូវកាត់ (ថ្ងៃមានលុយតិចជាងតម្លៃ) · ធុងសំរាម Delete មិនបូកអ្វីទាំងអស់។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, releaseCleanupJournalLive } from '../../../../ZoeW/src/domain/cleanup';
import { activeRestoreClaims, executeRestoreItem, restoreInFlight } from '../../../../ZoeW/src/features/restore';
import { deleteSingleItem } from '../../../../ZoeW/src/features/entry-ops';
import { removeSingleBarcode } from '../../../../ZoeW/src/features/barcode-ops';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/features/session';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const DAY = '2026-09-20';
const MONTH = '2026-09';
const ID = 'id_x';
const HOST = 'https://shop.firebaseio.com';

const lab = { store: {} as Record<string, any> };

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
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            setAt(ref.path, proposed);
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
const alerts: string[] = [];

beforeEach(() => {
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
    alerts.length = 0;
    vi.stubGlobal('alert', (m: string) => { alerts.push(m); });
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

function twoCodeItem(id = 'id_r', a = 10, b = 5) {
    const now = getServerNow() - 60000;
    const A = barcode('A', a, now), B = barcode('B', b, now + 1);
    return { id, phone: '012', scanDate: DAY, time: A.time, createdAt: now, count: 2, cod: a + b, dod: 0, price: a + b, isClosed: false, isCalled: false, barcode: 'A', barcodes: [A, B] };
}
const trashIds = () => Object.keys(getAt(TRASH) || {});
const codesIn = (id: string) => ((getAt(HISTORY + '/' + id) || {}).barcodes || []).map((b: any) => b.code).sort();

describe('វដ្តស្តារលុយ', () => {
    it('Remove A ➜ ស្តារ ➜ Remove A ម្តងទៀត ➜ ស្តារម្តងទៀត ៖ លុយត្រឡប់ត្រឹមត្រូវ · A មានតែមួយ', async () => {
        seed([twoCodeItem()]);
        expect(await removeSingleBarcode('id_r', 'A')).toBe('done'); await flush(); syncLocalViewsFromServer();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        const t1 = trashIds(); expect(t1).toHaveLength(1);
        await restoreOnOtherDevice(t1[0]);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(codesIn('id_r')).toEqual(['A', 'B']);
        firebaseState.serverTimeOffsetMs = 5000;
        syncLocalViewsFromServer();
        expect(await removeSingleBarcode('id_r', 'A')).toBe('done'); await flush(); syncLocalViewsFromServer();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        const t2 = trashIds(); expect(t2).toHaveLength(1); expect(t2[0]).not.toBe(t1[0]);
        await restoreOnOtherDevice(t2[0]);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(codesIn('id_r')).toEqual(['A', 'B']);
        // ស្តារ trash id ដែលប្រើរួចម្តងទៀត ៖ គ្មានអ្វីប្រែ
        await restoreOnOtherDevice(t2[0]);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 30000);

    it('finalize ចុះរួច តែចម្លើយបាត់ ➜ មិនបូកលើកទី ២', async () => {
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        const fb: any = firebaseState.fb;
        const orig = fb.update;
        let n = 0;
        fb.update = async (ref: any, updates: any) => {
            if (Object.keys(updates).some(k => k.startsWith('zoew_restore_finalizations/')) && n++ === 0) {
                await orig(ref, updates);
                throw Object.assign(new Error('disconnect'), { txOutcome: 'unknown' });
            }
            return orig(ref, updates);
        };
        await restoreOnOtherDevice(ID);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        await restoreOnOtherDevice(ID);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 30000);

    it('finalize ដាច់ (App ស្លាប់ក្រោយ prepare) ➜ ឧបករណ៍ផ្សេងក្រោយ lease ផុត ➜ បូកតែម្តង', async () => {
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        const fb: any = firebaseState.fb;
        const orig = fb.update;
        fb.update = async (ref: any, updates: any) => {
            if (Object.keys(updates).some(k => k.startsWith('zoew_restore_finalizations/'))) return new Promise(() => {});
            return orig(ref, updates);
        };
        syncLocalViewsFromServer();
        uiState.pendingRestoreId = ID;
        executeRestoreItem();
        await flush();
        expect(getAt(HISTORY + '/' + ID)?.restoreClaimId).toBe(ID);
        fb.update = orig;
        // ឧបករណ៍ស្លាប់ ៖ លុបស្ថានភាពក្នុងស្រុក · រំកិលនាឡិកាហួស lease
        localStorage.clear(); activeRestoreClaims.clear(); restoreInFlight.clear();
        firebaseState.serverTimeOffsetMs = 3 * 60 * 1000;
        reloadPage();
        await restoreOnOtherDevice(ID);
        expect([alerts, uiState.toasts.map((t: any) => t.msg)]).toEqual([[], expect.anything()]);
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(codesIn(ID)).toEqual(['A']);
    }, 30000);

    it('ស្តារបញ្ចូលជួរបើកដែលមានស្រាប់ (អតិថិជន/ថ្ងៃដដែល) ៖ បូក = receipt · barcode មិនស្ទួន', async () => {
        const base = twoCodeItem('id_r');
        seed([base]);
        expect(await removeSingleBarcode('id_r', 'A')).toBe('done'); await flush(); syncLocalViewsFromServer();
        expect(await removeSingleBarcode('id_r', 'B')).toBe('done'); await flush(); syncLocalViewsFromServer();
        expect(money()).toEqual({ day: [85, 8], month: [85, 8] });
        const ids = trashIds(); expect(ids).toHaveLength(2);
        for (const t of ids) await restoreOnOtherDevice(t);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        const rows = Object.values(getAt(HISTORY) || {}) as any[];
        const all = rows.flatMap(r => (r.barcodes || []).map((b: any) => b.code)).sort();
        expect(all).toEqual(['A', 'B']);
    }, 30000);

    it('ការដកត្រូវកាត់ (ថ្ងៃមានលុយតិចជាងតម្លៃ) ➜ ស្តារបូកតែចំនួនដែលបានដកពិត', async () => {
        seed([twoCodeItem()]);
        setAt(DAILY + '/' + DAY + '/codDollar', 4);
        setAt(MONTHLY + '/' + MONTH + '/codDollar', 7);
        syncLocalViewsFromServer();
        expect(await removeSingleBarcode('id_r', 'A')).toBe('done'); await flush(); syncLocalViewsFromServer();
        expect(money()).toEqual({ day: [0, 9], month: [0, 9] });
        await restoreOnOtherDevice(trashIds()[0]);
        expect(money()).toEqual({ day: [4, 10], month: [7, 10] });
    }, 30000);

    it('ស្តារធុងសំរាម Delete មិនបូកអ្វីទេ (ទោះមានសោ ded ចាស់ back:true នៅ id ដដែល)', async () => {
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        await restoreOnOtherDevice(ID);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        syncLocalViewsFromServer();
        firebaseState.serverTimeOffsetMs = 5000;
        await deleteSingleItem(ID, { confirmed: true, quiet: true }); await flush();
        expect(getAt(TRASH + '/' + ID)?.trashReason).toBe('delete');
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        await restoreOnOtherDevice(ID);
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 30000);
});

