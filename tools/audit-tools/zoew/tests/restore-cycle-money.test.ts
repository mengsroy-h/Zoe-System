/**
 * ⛔ វដ្តស្តារលុយ (regression) ៖ ការស្តារពីធុងសំរាមបូកលុយវិញស្មើតែចំនួនដែលបានដកពិត (receipt) · តែម្តង។
 *    គ្រប executeRestoreItem លើ Remove ➜ ស្តារ ➜ Remove ម្តងទៀត · finalize ចុះតែចម្លើយបាត់ · finalize ដាច់ (lease ផុត) ·
 *    ស្តារបញ្ចូលជួរបើកដែលមានស្រាប់ · ការដកដែលត្រូវកាត់ (ថ្ងៃមានលុយតិចជាងតម្លៃ) · ធុងសំរាម Delete មិនបូកអ្វីទាំងអស់។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { DB_LISTENER_KEY_DAILY_REVENUE, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, releaseCleanupJournalLive, resumeInterruptedCleanups } from '../../../../ZoeW/src/domain/cleanup';
import { pickupBarcodeKey, pickupIntentsLive, resumePickupIntents } from '../../../../ZoeW/src/domain/pickup';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { executePermanentDelete, executeRestoreItem, restoreInFlight } from '../../../../ZoeW/src/features/restore';
import { deleteSingleItem, toggleCloseStatus } from '../../../../ZoeW/src/features/entry-ops';
import { removeSingleBarcode, toggleIndividualBarcodeClose } from '../../../../ZoeW/src/features/barcode-ops';
import { clearHistory, resetClearHistoryOperationState } from '../../../../ZoeW/src/features/clear-history';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const PICKUP = 'zoew_daily_pickup_cod_dod';
const COLLECTED = 'zoew_daily_collected_cod_dod';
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
    dataState.dailyPickupData = clone(getAt(PICKUP) || {});
    dataState.dailyCollectedData = clone(getAt(COLLECTED) || {});
}
function reloadPage() {
    pickupIntentsLive.clear();
    dataState.pickupResumeInFlight = false;
    firebaseState.authGeneration++;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
    firebaseState.auth = { ...firebaseState.auth, currentUser: { ...firebaseState.auth.currentUser } };
    acceptFixtureSession();
    cleanupInFlight.clear();
    for (const id of cleanupJournalLive.keys()) releaseCleanupJournalLive(id);
    dataState.cleanupResumeInFlight = false;
    resetClearHistoryOperationState();
    syncLocalViewsFromServer();
}
async function restoreOnOtherDevice(trashId: string, ticks = 60) {
    syncLocalViewsFromServer();
    uiState.pendingRestoreId = trashId;
    await executeRestoreItem();
    await flush(ticks);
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

    it('ការដកមិនទាន់មានសញ្ញាលើ barcode ហើយស្ថិតិចំណូលមិនទាន់ Sync ➜ រង់ចាំ ៖ គ្មានការសរសេរ · Sync រួច ➜ បូកតែម្តង', async () => {
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        const flagged = getAt(TRASH + '/' + ID);
        setAt(TRASH + '/' + ID + '/barcodes/0/isDeducted', false);
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_REVENUE);
        const before = clone(lab.store);
        await restoreOnOtherDevice(ID);
        expect(lab.store).toEqual(before);
        expect(uiState.toasts.map((t: any) => t.msg)).toEqual([expect.stringContaining('ស្ថិតិចំណូលមិនទាន់ Sync')]);
        dbListenerPendingPaths.clear();
        await restoreOnOtherDevice(ID);
        expect([money(), codesIn(ID), trashIds()]).toEqual([{ day: [100, 10], month: [100, 10] }, ['A'], []]);
        // ទិសផ្ទុយ ៖ សញ្ញាដកមានរួច ➜ ស្ថិតិមិនទាន់ Sync មិនរារាំងការស្តារ
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        expect([flagged.barcodes[0].isDeducted, getAt(TRASH + '/' + ID).barcodes[0].isDeducted]).toEqual([true, true]);
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_REVENUE);
        await restoreOnOtherDevice(ID);
        expect([money(), codesIn(ID), trashIds()]).toEqual([{ day: [100, 10], month: [100, 10] }, ['A'], []]);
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

/**
 * ⛔ តារាងសេណារីយ៉ូលុយ (CLAUDE.md «Scenario table») វាស់លើជួរពិតនៅ Server ៖ `trashReason` · `isFromDeletion` · `isDeducted` · `closedAt` · លុយ។
 *    រួច App ស្លាប់ត្រង់ការសរសេរនីមួយៗ (មិនដល់ Server · ដល់តែ App មិនដឹង) ➜ ក្រោយបើកវិញ លទ្ធផលត្រូវដូចការងារដែលចប់ធម្មតា ឬដូចមិនទាន់ធ្វើ។
 */
describe('តារាងសេណារីយ៉ូលុយ ៖ ជួរពិតនៅ Server', () => {
    const ROW = 'id_r', HOUR = 3600000;
    const shut = (b: any, at: number) => ({ ...b, isClosed: true, closedAt: at });
    const pair = (closed: 'none' | 'A' | 'all', closedAgo = 3 * HOUR) => {
        const base: any = twoCodeItem(ROW), at = getServerNow() - closedAgo;
        const [A, B] = base.barcodes.map((b: any) => ({ ...b, createdAt: at - HOUR }));
        base.createdAt = at - HOUR;
        base.barcodes = [closed === 'none' ? A : shut(A, at), closed === 'all' ? shut(B, at + 1000) : B];
        return closed === 'all' ? shut(base, at + 1000) : base;
    };
    const marks = (row: any) => row && {
        reason: row.trashReason, deletion: row.isFromDeletion, closed: !!row.isClosed, closedAt: row.closedAt,
        codes: Object.fromEntries((row.barcodes || []).map((b: any) => [b.code, { deletion: !!b.isFromDeletion, deducted: !!b.isDeducted, closed: !!b.isClosed, closedAt: b.closedAt }]))
    };
    const history = () => marks(getAt(HISTORY + '/' + ROW));
    const trash = () => { const ids = trashIds(); expect(ids).toHaveLength(1); return marks(getAt(TRASH + '/' + ids[0])); };
    const FULL = { day: [100, 10], month: [100, 10] };
    const settled = async (work: Promise<unknown>) => { await work; await flush(25); syncLocalViewsFromServer(); };
    const resumed = async () => { await resumeInterruptedCleanups(); await resumePickupIntents(); };
    /** ជួរ + «យករួច» នៃ barcode ដែលបិទ (ស្ថិតិថ្ងៃ និងកញ្ចក់ចំណូលប្រមូល) ដូច App ចុះពេលបិទពិត */
    const seedRow = (row: any) => {
        seed([row]);
        const picked = row.barcodes.filter((b: any) => b.isClosed);
        if (picked.length) setAt(PICKUP + '/' + DAY, { packagesPickedUp: picked.length, pickedUpPhones: { [row.phone]: picked.length },
            pickedUpBarcodes: Object.fromEntries(picked.map((b: any) => [pickupBarcodeKey(b.code), row.phone])) });
        for (const b of picked) setAt(COLLECTED + '/' + getZoneDateKey(b.closedAt, 0) + '/' + pickupBarcodeKey(b.code), { c: b.cod, d: b.dod });
        syncLocalViewsFromServer();
        return row;
    };
    const closedCodes = (row: any) => row.barcodes.filter((b: any) => b.isClosed).map((b: any) => b.code);
    const picked = () => { const day = getAt(PICKUP + '/' + DAY) || {}; return [Object.keys(day.pickedUpBarcodes || {}).sort(), day.packagesPickedUp || 0]; };
    const pickedAs = (codes: string[]) => [codes.map((code) => pickupBarcodeKey(code)).sort(), codes.length];

    const toTrash: Record<string, { closed: 'none' | 'A' | 'all'; run: () => Promise<unknown>; reason: string; deletion: boolean; deducted: string[]; codes: string[]; money: object; left: string[] }> = {
        'ដក ១ Barcode ដែលបិទ': { closed: 'A', run: () => removeSingleBarcode(ROW, 'A'), reason: 'remove', deletion: false, codes: ['A'], deducted: ['A'], left: ['B'], money: { day: [90, 9], month: [90, 9] } },
        'ដក ១ Barcode ដែលបើក': { closed: 'A', run: () => removeSingleBarcode(ROW, 'B'), reason: 'remove', deletion: false, codes: ['B'], deducted: ['B'], left: ['A'], money: { day: [95, 9], month: [95, 9] } },
        'លុបកញ្ចប់': { closed: 'A', run: () => deleteSingleItem(ROW, { confirmed: true, quiet: true }), reason: 'delete', deletion: true, codes: ['A', 'B'], deducted: [], left: [], money: FULL },
        'លុបកញ្ចប់ដែលបិទទាំងអស់': { closed: 'all', run: () => deleteSingleItem(ROW, { confirmed: true, quiet: true }), reason: 'delete', deletion: true, codes: ['A', 'B'], deducted: [], left: [], money: FULL },
        'លុបទាំងអស់': { closed: 'A', run: () => { uiState.currentFilterMode = 'all'; return clearHistory(); }, reason: 'delete', deletion: true, codes: ['A', 'B'], deducted: [], left: [], money: FULL },
        'សម្អាតក្រោយយក': { closed: 'all', run: () => claimAndCleanupItem(ROW, 'close'), reason: 'pickup', deletion: true, codes: ['A', 'B'], deducted: [], left: [], money: FULL },
        'សម្អាតក្រោយយក ៖ កញ្ចប់លាយ': { closed: 'A', run: () => claimAndCleanupItem(ROW, 'close'), reason: 'pickup', deletion: true, codes: ['A'], deducted: [], left: ['B'], money: FULL },
        'ZTO ត្រឡប់': { closed: 'none', run: () => claimAndCleanupItem(ROW, 'abandon', { codes: ['A', 'B'] }), reason: 'returned', deletion: false, codes: ['A', 'B'], deducted: ['A', 'B'], left: [], money: { day: [85, 8], month: [85, 8] } },
        'ZTO ត្រឡប់ ៖ កញ្ចប់លាយ': { closed: 'none', run: () => claimAndCleanupItem(ROW, 'abandon', { codes: ['A'] }), reason: 'returned', deletion: false, codes: ['A'], deducted: ['A'], left: ['B'], money: { day: [90, 9], month: [90, 9] } }
    };

    const checkRestored = (before: number, codes: string[]) => {
        expect(trashIds()).toEqual([]);
        expect(money()).toEqual(FULL);
        const rows = Object.values(getAt(HISTORY) || {}) as any[];
        expect(rows.flatMap((row) => row.barcodes.map((b: any) => b.code)).sort()).toEqual(['A', 'B']);
        for (const row of rows) {
            expect([row.trashReason, row.isFromDeletion, row.deletedAt, row.trashGeneration]).toEqual([undefined, undefined, undefined, undefined]);
            for (const b of row.barcodes) {
                expect([!!b.isDeducted, !!b.isFromDeletion], b.code).toEqual([false, false]);
                expect(b.closedAt === undefined, b.code).toBe(!b.isClosed);
                if (b.isClosed && codes.includes(b.code)) expect(b.closedAt, b.code).toBeGreaterThanOrEqual(before);
            }
            expect(!!row.isClosed).toBe(row.barcodes.every((b: any) => b.isClosed));
            if (row.isClosed) expect(Math.abs(row.closedAt - Math.max(...row.barcodes.map((b: any) => b.closedAt))), 'ម៉ោងបិទរបស់ជួរ = barcode ចុងក្រោយ').toBeLessThan(1000);
            else expect(row.closedAt).toBeUndefined();
        }
    };

    /** App ស្លាប់ត្រង់ការសរសេរលេខ n ៖ (ក) ការសរសេរមិនដល់ Server · (ខ) ដល់ Server តែ App មិនដឹង ➜ បើកវិញក្រោយ lease ផុត ➜ `after` */
    const dieAtEveryWrite = async (start: () => Promise<unknown>, run: () => Promise<unknown>, after: () => Promise<string>) => {
        const outcomes: string[] = [], problems: string[] = [];
        for (let nth = 1, alive = false; !alive; nth++) for (const lost of [true, false]) {
            firebaseState.serverTimeOffsetMs = 0;
            await start();
            const live: any = firebaseState.fb, liveFetch = globalThis.fetch, never = () => new Promise<never>(() => {});
            let seen = 0, dead = false, label = '';
            const dying: any = { ...live, get: (ref: any) => (dead ? never() : live.get(ref)) };
            for (const call of ['runTransaction', 'set', 'update']) dying[call] = async (ref: any, value: any) => {
                if (dead) return never();
                if (++seen !== nth) return live[call](ref, value);
                label = call + ' ' + (ref.path || Object.keys(value).map((key) => key.split('/')[0]).join('+')).replace(/_cod_dod/g, '');
                dead = true;
                if (!lost) await live[call](ref, value);
                return never();
            };
            firebaseState.fb = dying;
            vi.stubGlobal('fetch', (url: any, options: any) => (dead ? never() : liveFetch(url, options)));
            // ⛔ App ស្លាប់ = timer របស់វាស្លាប់ដែរ ➜ បើមិនដូច្នេះ ការងារចាស់ភ្ញាក់ក្នុងតេស្តបន្ទាប់ ឬក្រោយឯកសារចប់
            const liveTimeout = globalThis.setTimeout, timers: any[] = [];
            vi.stubGlobal('setTimeout', (...args: any[]) => { const id = (liveTimeout as any)(...args); timers.push(id); return id; });
            const work = run();
            await flush(25);
            alive = !dead;
            if (alive) await work;
            dead = true;
            firebaseState.fb = live;
            vi.stubGlobal('fetch', liveFetch);
            vi.stubGlobal('setTimeout', liveTimeout);
            if (alive) break;
            for (const id of timers) clearTimeout(id);
            restoreInFlight.clear();
            firebaseState.serverTimeOffsetMs = 3 * 60 * 1000;
            reloadPage();
            const at = `#${nth} ${lost ? 'ការសរសេរបាត់' : 'ចម្លើយបាត់'} ៖ ${label}`;
            try { outcomes.push(await after()); } catch (error: any) {
                problems.push(at + ' ➜ ' + String(error?.message).split('\n')[0] + ' ' + JSON.stringify({ history: getAt(HISTORY), trash: getAt(TRASH), money: money() }));
            }
        }
        firebaseState.serverTimeOffsetMs = 0;
        expect(problems).toEqual([]);
        return outcomes;
    };

    for (const [name, step] of Object.entries(toTrash)) {
        const check = (seeded: any) => {
            const kept = Object.fromEntries(seeded.barcodes.map((b: any) => [b.code, b.closedAt]));
            const row = trash();
            expect({ reason: row.reason, deletion: row.deletion }).toEqual({ reason: step.reason, deletion: step.deletion });
            expect(row.codes).toEqual(Object.fromEntries(step.codes.map((code) => [code, { deletion: step.deletion, deducted: step.deducted.includes(code), closed: kept[code] !== undefined, closedAt: kept[code] }])));
            expect(codesIn(ROW)).toEqual(step.left);
            expect(money()).toEqual(step.money);
            expect(picked(), 'យករួច ៖ ចេញតែ barcode បិទដែលត្រូវដកលុយ').toEqual(pickedAs(closedCodes(seeded).filter((code: string) => !step.deducted.includes(code))));
        };
        it(name + ' ➜ ធុងសំរាម', async () => {
            const seeded = seedRow(pair(step.closed));
            await settled(step.run());
            check(seeded);
        }, 30000);

        it(name + ' ➜ App ស្លាប់ត្រង់ការសរសេរណាក៏ដោយ ➜ បើកវិញ ៖ barcode នៅកន្លែងតែមួយ ហើយលុយត្រូវនឹងកន្លែងនោះ', async () => {
            let seeded: any;
            const outcomes = await dieAtEveryWrite(async () => { seeded = seedRow(pair(step.closed)); }, step.run, async () => {
                await settled(resumed());
                if (JSON.stringify([codesIn(ROW), trashIds(), money(), picked()]) === JSON.stringify([['A', 'B'], [], FULL, pickedAs(closedCodes(seeded))])) return 'នៅដដែល';
                check(seeded);
                return 'ចប់';
            });
            expect(outcomes.filter((outcome) => outcome === 'នៅដដែល').length).toBeGreaterThanOrEqual(3);
            expect(outcomes.filter((outcome) => outcome === 'ចប់').length).toBeGreaterThanOrEqual(3);
        }, 60000);

        it(name + ' ➜ ស្តារ ៖ សញ្ញាធុងសំរាមរលុប · បិទ = ម៉ោងស្តារ · លុយត្រឡប់ត្រឹមអ្វីដែលបានដក', async () => {
            const seeded = seedRow(pair(step.closed));
            await settled(step.run());
            expect(trashIds()).toHaveLength(1);
            const before = getServerNow();
            await restoreOnOtherDevice(trashIds()[0], 25);
            checkRestored(before, step.codes);
            expect(picked(), 'យករួច ៖ ត្រឡប់ដូចមុនចូលធុងសំរាម').toEqual(pickedAs(closedCodes(seeded)));
        }, 30000);

        it(name + ' ➜ ស្តារ ➜ App ស្លាប់ត្រង់ការសរសេរណាក៏ដោយ ➜ ចុចស្តារម្តងទៀត ៖ កញ្ចប់ត្រឡប់តែម្តង លុយត្រឡប់តែម្តង', async () => {
            let before = 0, seeded: any;
            const outcomes = await dieAtEveryWrite(async () => {
                seeded = seedRow(pair(step.closed));
                await settled(step.run());
                expect(trashIds()).toHaveLength(1);
                before = getServerNow();
            }, async () => { uiState.pendingRestoreId = trashIds()[0]; await executeRestoreItem(); }, async () => {
                await settled(resumed());
                const again = trashIds();
                if (again.length) { await restoreOnOtherDevice(again[0], 25); await settled(resumed()); }
                checkRestored(before, step.codes);
                expect(picked(), 'យករួច ៖ ត្រឡប់ដូចមុនចូលធុងសំរាម').toEqual(pickedAs(closedCodes(seeded)));
                return again.length ? 'ចុចម្តងទៀត' : 'ចប់មុនស្លាប់';
            });
            expect(outcomes.filter((outcome) => outcome === 'ចុចម្តងទៀត').length).toBeGreaterThanOrEqual(3);
        }, 60000);
    }

    /** barcode នីមួយៗនៅកន្លែងតែមួយ · លុយ = សរុបដើម ដក barcode ដែលនៅធុងសំរាម «ដក/ត្រឡប់» · «យករួច» = barcode បិទដែលមិនត្រូវដកលុយ */
    const consistent = (seeded: any) => {
        const rows = Object.values(getAt(HISTORY) || {}) as any[], bins = Object.values(getAt(TRASH) || {}) as any[];
        const owed = bins.filter((bin) => ['remove', 'returned'].includes(bin.trashReason)).flatMap((bin) => bin.barcodes);
        expect([...rows, ...bins].flatMap((row) => row.barcodes.map((b: any) => b.code)).sort()).toEqual(['A', 'B']);
        expect(owed.map((b: any) => [b.code, b.isDeducted]), 'barcode ក្នុងធុង «ដក/ត្រឡប់» ដកលុយរួច').toEqual(owed.map((b: any) => [b.code, true]));
        const left = [100 - owed.reduce((sum: number, b: any) => sum + b.cod, 0), 10 - owed.length];
        expect(money()).toEqual({ day: left, month: left });
        expect(picked()).toEqual(pickedAs(closedCodes(seeded).filter((code: string) => !owed.some((b: any) => b.code === code))));
    };
    const deviceStore = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).map((key) => [key, localStorage.getItem(key)!]));
    const openOn = (store: Record<string, string>) => {
        localStorage.clear();
        for (const [key, value] of Object.entries(store)) localStorage.setItem(key, value);
        activeRestoreClaims.clear(); restoreInFlight.clear();
        reloadPage();
    };
    for (const [name, step] of Object.entries(toTrash)) it(name + ' ➜ App ស្លាប់កណ្តាលទី ➜ ឧបករណ៍ផ្សេងស្តារពីធុងសំរាម ➜ ឧបករណ៍ដើមបើកវិញ ៖ លុយ និង barcode នៅត្រូវគ្នា', async () => {
        let seeded: any;
        const outcomes = await dieAtEveryWrite(async () => { localStorage.clear(); seeded = seedRow(pair(step.closed)); }, step.run, async () => {
            const first = deviceStore();
            openOn({});
            const found = trashIds();
            if (found.length) await restoreOnOtherDevice(found[0], 25);
            const second = deviceStore();
            openOn(first);
            await settled(resumed());
            openOn(second);
            await settled(resumed());
            consistent(seeded);
            return found.length ? (trashIds().length ? 'រង់ចាំ' : 'ស្តារ') : 'គ្មានធុងសំរាម';
        });
        expect(outcomes.filter((outcome) => outcome === 'ស្តារ').length, outcomes.join(' ')).toBeGreaterThanOrEqual(1);
    }, 60000);

    it('បិទ · បើក ១ Barcode និងទាំងកញ្ចប់ ៖ ម៉ោងបិទតាមជួរ ហើយលុយមិនប្រែ', async () => {
        seed([pair('none')]);
        const before = getServerNow();
        await settled(toggleIndividualBarcodeClose(ROW, 'A'));
        const one: any = history();
        expect([one.closed, one.closedAt, one.codes.B.closed, one.codes.B.closedAt]).toEqual([false, undefined, false, undefined]);
        expect(one.codes.A.closedAt).toBeGreaterThanOrEqual(before);
        expect(picked()).toEqual(pickedAs(['A']));
        await settled(toggleCloseStatus(ROW));
        const whole: any = history();
        expect(whole.closed).toBe(true);
        expect(whole.codes.A.closedAt, 'ម៉ោងបិទដើមរក្សា').toBe(one.codes.A.closedAt);
        expect(whole.codes.B.closedAt).toBeGreaterThanOrEqual(before);
        expect(whole.closedAt).toBe(Math.max(whole.codes.A.closedAt, whole.codes.B.closedAt));
        expect(picked()).toEqual(pickedAs(['A', 'B']));
        await settled(toggleIndividualBarcodeClose(ROW, 'B'));
        expect(history()).toMatchObject({ closed: false, closedAt: undefined, codes: { A: { closed: true, closedAt: one.codes.A.closedAt }, B: { closed: false, closedAt: undefined } } });
        expect(picked()).toEqual(pickedAs(['A']));
        await settled(toggleIndividualBarcodeClose(ROW, 'B'));
        await settled(toggleCloseStatus(ROW));
        expect(history()).toMatchObject({ closed: false, closedAt: undefined, codes: { A: { closed: false, closedAt: undefined }, B: { closed: false, closedAt: undefined } } });
        expect([money(), trashIds(), picked()]).toEqual([FULL, [], pickedAs([])]);
    }, 30000);

    it('លុបជាអចិន្ត្រៃយ៍ ៖ ធុងសំរាមទទេ · លុយដែលបានដក ឬមិនបានដក នៅដដែល', async () => {
        for (const [run, left] of [[toTrash['លុបកញ្ចប់'].run, FULL], [toTrash['ZTO ត្រឡប់'].run, toTrash['ZTO ត្រឡប់'].money]] as const) {
            seed([pair('none')]);
            await settled(run());
            uiState.pendingPermanentDeleteId = trashIds()[0];
            await settled(executePermanentDelete());
            expect([trashIds(), codesIn(ROW), money()]).toEqual([[], [], left]);
        }
    }, 30000);
});
