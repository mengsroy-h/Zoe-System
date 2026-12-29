/**
 * ⛔ Task #16 (KC-15) ៖ ការដកលុយនៃការសម្អាត ៧ ថ្ងៃ (`returned`) ត្រូវចុះ **តែម្តង** ទោះ App ស្លាប់ពាក់កណ្តាលការដក (reload · deploy)។
 *    ហាង KC-15 ៖ ការដក ៣ កញ្ចប់ត្រូវកាត់នៅ stage `ledger` ➜ ការស្តារពី journal រាយការណ៍ «unverified» ហើយមិនដក ➜ «ស្កេនតាមថ្ងៃ» ≠ យករួច + នៅសល់។
 *    ច្បាប់ ៖ ការដកជា transaction ២ ជំហាន (ខែ ➜ ថ្ងៃ) ដែលផ្ទុក token កំណត់ពី (trashId · deletedAt) ក្នុង ring `ops` · ថ្ងៃផ្ទុកសោ
 *    `ded/<trashId>` ➜ ការរត់ម្តងទៀត (journal · tab ផ្សេង) ឃើញសោ/token ➜ «រួចហើយ» · token ដែលមានមុនការដកនៅតែមាន ➜ មិនទាន់ចុះ ➜ ដក ·
 *    សម្រេចមិនបាន ➜ មិនប៉ះលុយ + ប្រាប់។ សោក៏ជាភស្តុតាងសម្រាប់ការស្តារ (បូកវិញតាមសោ) និងអ្នកបោសសម្អាតធុងសំរាម (flip ពេលគ្មាន journal)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { CLEANUP_JOURNAL_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { DB_LISTENER_KEY_DAILY_REVENUE, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { claimAndCleanupItem, cleanupLedgerResult, CLEANUP_LEDGER_RETRY_MAX, cleanupInFlight, cleanupJournalLive, readCleanupJournal, releaseCleanupJournalLive, resumeCleanupJournalEntry, resumeInterruptedCleanups, runScheduledCleanup } from '../../../../ZoeW/src/domain/cleanup';
import { executeRestoreItem } from '../../../../ZoeW/src/features/restore';
import { removeSingleBarcode } from '../../../../ZoeW/src/features/barcode-ops';
import { trashZtoFinalBlock } from '../../../../ZoeW/src/domain/barcode';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { trashDisplayReasonOf } from '../../../../ZoeW/src/features/trash';
import { LEDGER_OP_RING_MAX, ledgerEventToken, ledgerJournalUpdate, ledgerOpRing, ledgerRecordTokens } from '../../../../ZoeW/src/domain/ledger';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const DAY = '2026-09-20';
const MONTH = '2026-09';
const ID = 'id_x';
const HOST = 'https://shop.firebaseio.com';

type Mode = 'hang' | 'applyHang' | 'reject' | 'rejectDed' | 'rejectDedApplyHang' | 'rejectRing';
type Kind = 'daily' | 'monthly' | 'flip';
const lab = {
    store: {} as Record<string, any>,
    plan: {} as Partial<Record<Kind, Mode>>,
    beforeTx: null as ((path: string) => void) | null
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
const denied = () => Promise.reject(Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' }));
const hung = () => new Promise(() => {});
function kindOf(path: string): Kind | null {
    if (path === MONTHLY) return 'monthly';
    if (path.startsWith(DAILY + '/')) return 'daily';
    if (path.startsWith(TRASH + '/') && journalStage() === 'flip') return 'flip';
    return null;
}
function carriesDed(proposed: any) {
    return !!(proposed && typeof proposed === 'object' && proposed.ded);
}
function carriesRing(path: string, proposed: any) {
    if (!proposed || typeof proposed !== 'object') return false;
    if (path === MONTHLY) return Object.values(proposed).some((m: any) => m && typeof m === 'object' && m.ops);
    return !!proposed.ops;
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
            const apply = () => setAt(ref.path, proposed);
            const kind = kindOf(ref.path);
            const mode = kind ? lab.plan[kind] : undefined;
            if (mode === 'hang') return hung();
            if (mode === 'applyHang') { apply(); return hung(); }
            if (mode === 'reject') return denied();
            if (mode === 'rejectDed' && carriesDed(proposed)) return denied();
            if (mode === 'rejectDedApplyHang') {
                if (carriesDed(proposed)) return denied();
                apply();
                return hung();
            }
            if (mode === 'rejectRing' && carriesRing(ref.path, proposed)) return denied();
            apply();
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
    lab.plan = {};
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
const trashFlags = (id = ID) => ((getAt(TRASH + '/' + id) || {}).barcodes || []).map((b: any) => b.isDeducted);

beforeEach(() => {
    lab.plan = {};
    lab.beforeTx = null;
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

const cleanupStorageSnapshot = () => Object.fromEntries(Object.keys(localStorage).filter(key => key.startsWith(CLEANUP_JOURNAL_KEY)).map(key => [key, localStorage.getItem(key)!]));
const restoreCleanupStorage = (snapshot: Record<string, string>) => Object.entries(snapshot).forEach(([key, value]) => localStorage.setItem(key, value));

async function cutAtLedger(plan: Partial<Record<Kind, Mode>>) {
    seed([expiredItem()]);
    lab.plan = plan;
    claimAndCleanupItem(ID, 'abandon');
    await flush();
    expect(journalStage()).toBe('ledger');
    expect(trashFlags()).toEqual([false]);
    const raw = cleanupStorageSnapshot();
    reloadPage();
    return raw;
}

describe('KC-15 ៖ App ស្លាប់ពាក់កណ្តាលការដក (stage ledger) ➜ ការស្តារបញ្ចប់ការដកតែម្តង', () => {
    it('១. ការដកមិនដល់ server សោះ (KC-15 ពិត) ➜ ការស្តារដក ១០ (ថ្ងៃ · ខែ) · flip · journal ទទេ · គ្មាន «unverified»', async () => {
        await cutAtLedger({ daily: 'hang', monthly: 'hang' });
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        const outcome = await resumeCleanupJournalEntry(ID);
        await flush();
        expect(outcome).not.toBe('unverified');
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
        expect(readCleanupJournal().length).toBe(0);
    }, 20000);

    it('២ក. ខែចុង · ថ្ងៃចុះតែចម្លើយបាត់ ➜ ការស្តារមិនដកលើកទី ២ (៩០ មិនមែន ៨០) · flip', async () => {
        await cutAtLedger({ daily: 'applyHang' });
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        const outcome = await resumeCleanupJournalEntry(ID);
        await flush();
        expect(outcome).not.toBe('unverified');
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
        expect(readCleanupJournal().length).toBe(0);
    }, 20000);

    it('២ខ. ចម្លើយបាត់គ្រប់ការសរសេរ ledger ➜ ការស្តារបញ្ចប់តែផ្នែកដែលនៅខ្វះ · គ្មានផ្នែកណាដកពីរដង', async () => {
        await cutAtLedger({ daily: 'applyHang', monthly: 'applyHang' });
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
    }, 20000);

    it('៣. ខែចុះ ថ្ងៃមិនដល់ ➜ ថ្ងៃដកតែម្តង · ខែមិនដកលើកទី ២', async () => {
        await cutAtLedger({ monthly: 'applyHang', daily: 'hang' });
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
    }, 20000);

    it('៤. ថ្ងៃចុះ ខែមិនដល់ ➜ ខែដកតែម្តង · ថ្ងៃមិនដកលើកទី ២', async () => {
        await cutAtLedger({ daily: 'applyHang', monthly: 'hang' });
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
    }, 20000);

    it('៥. ទិសផ្ទុយ ៖ journal ចាស់ (stage ledger) ត្រឡប់មកវិញក្រោយការដកបញ្ចប់ ➜ រត់ម្តងទៀតគ្មានការដកលើកទី ២', async () => {
        const raw = await cutAtLedger({ daily: 'applyHang' });
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        restoreCleanupStorage(raw);
        reloadPage();
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
    }, 20000);

    it('៦. ⛔ token ដែលមានមុនការដកបាត់ (ring ពេញ · App ចាស់លុប ring) ➜ សម្រេចមិនបាន ➜ មិនប៉ះលុយ · ប្រាប់ · journal រក្សាទុក', async () => {
        await cutAtLedger({ daily: 'hang', monthly: 'hang' });
        const ring: Record<string, number> = {};
        for (let i = 0; i < 12; i++) ring['op_other' + String(i).padStart(4, '0')] = 10 + i;
        setAt(DAILY + '/' + DAY, { codDollar: 100, dodDollar: 0, totalCount: 10, op: 'op_other0011', ops: ring });
        setAt(MONTHLY + '/' + MONTH, { codDollar: 100, dodDollar: 0, totalCount: 10, op: 'op_other0011', ops: ring });
        syncLocalViewsFromServer();
        const outcome = await resumeCleanupJournalEntry(ID);
        await flush();
        expect(outcome).toBe('unverified');
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(trashFlags()).toEqual([false]);
        expect(readCleanupJournal().length).toBe(1);
        expect(await resumeCleanupJournalEntry(ID)).toBe('');
        expect(readCleanupJournal().length).toBe(1);
    }, 20000);
});

describe('App កំណែចាស់សរសេរ record ថ្ងៃដោយគ្មានសោ ➜ token ក្នុង ring នៅតែជាភស្តុតាង', () => {
    it('៧. ការដកចុះ (ចម្លើយបាត់) ➜ ឧបករណ៍កំណែចាស់សរសេរ record ថ្ងៃ (លុប `ded` · រក្សា ring) ➜ ការស្តារមិនដកលើកទី ២ · flip', async () => {
        await cutAtLedger({ daily: 'applyHang' });
        const day = getAt(DAILY + '/' + DAY);
        const ops = { ...(day.ops || {}) };
        const top = Object.values(ops).reduce((m: number, v: any) => Math.max(m, Number(v) || 0), 0) as number;
        ops.op_oldwriter01 = top + 1;
        setAt(DAILY + '/' + DAY, { codDollar: day.codDollar, dodDollar: day.dodDollar, totalCount: day.totalCount, op: 'op_oldwriter01', ops });
        syncLocalViewsFromServer();
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
    }, 20000);
});

describe('ការស្តារ ៖ បូកវិញតាមសោ · មិនបូកវិញពីរដង', () => {
    it('៨. flip ចុះ តែ App ស្លាប់មុនសម្អាត journal ➜ Restore receipt បញ្ចប់ journal ដោយមិនបូកប្រាក់ស្ទួន', async () => {
        seed([expiredItem()]);
        let flipJournal: Record<string, string> | null = null;
        lab.beforeTx = (path) => {
            if (!flipJournal && path === TRASH + '/' + ID && journalStage() === 'flip') flipJournal = cleanupStorageSnapshot();
        };
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(flipJournal).not.toBeNull();
        expect(trashFlags()).toEqual([true]);
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        restoreCleanupStorage(flipJournal!);
        reloadPage();
        await restoreOnOtherDevice(ID);
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        syncLocalViewsFromServer();
        expect(Object.keys(cleanupStorageSnapshot())).toHaveLength(1);
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(getAt('zoew_trash_consumptions/' + ID)?.kind).toBe('restore');
        expect(readCleanupJournal().length).toBe(0);
        for (let attempt = 0; attempt < 3; attempt++) await resumeCleanupJournalEntry(ID);
        expect(cleanupStorageSnapshot()).toEqual({});
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 20000);

    it('៩. ការដកចុះ · flip មិនដល់ · ឧបករណ៍ស្លាប់ (journal បាត់) ➜ ការស្តារលើឧបករណ៍ផ្សេងបូក ១០ វិញតាមសោ', async () => {
        seed([expiredItem()]);
        lab.plan = { flip: 'hang' };
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(journalStage()).toBe('flip');
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([false]);
        localStorage.clear();
        reloadPage();
        await restoreOnOtherDevice(ID);
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 20000);

    it('៩គ. ដូចគ្នា តែ ledger ថ្ងៃលើឧបករណ៍ស្តារមិនទាន់ Sync (view មិនស្រស់) ➜ មិនស្តារដោយមិនបូក · ស្រស់វិញ ➜ ស្តារបូក ១០', async () => {
        seed([expiredItem()]);
        lab.plan = { flip: 'hang' };
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([false]);
        localStorage.clear();
        reloadPage();
        syncLocalViewsFromServer();
        dataState.dailyRevenueData = {};
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_REVENUE);
        uiState.pendingRestoreId = ID;
        await executeRestoreItem();
        await flush();
        expect(money(), 'លុយមិនបាត់ ៖ មិនស្តារដោយមិនបូក').toEqual({ day: [90, 9], month: [90, 9] });
        expect(getAt(TRASH + '/' + ID), 'ធាតុនៅក្នុងធុងសំរាម').not.toBeNull();
        expect(getAt(HISTORY + '/' + ID), 'មិនចូលប្រវត្តិ').toBeNull();
        expect(uiState.toasts.map((t: any) => t.msg).join(' ')).toContain('Sync');
        dbListenerPendingPaths.delete(DB_LISTENER_KEY_DAILY_REVENUE);
        await restoreOnOtherDevice(ID);
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 20000);

    it('៩ខ. journal នៅរស់ ➜ Restore តាមសោ ➜ recovery បញ្ចប់ journal ដោយមិនបូកប្រាក់ស្ទួន', async () => {
        seed([expiredItem()]);
        lab.plan = { flip: 'hang' };
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        reloadPage();
        await restoreOnOtherDevice(ID);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        syncLocalViewsFromServer();
        expect(Object.keys(cleanupStorageSnapshot())).toHaveLength(1);
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(getAt('zoew_trash_consumptions/' + ID)?.kind).toBe('restore');
        expect(readCleanupJournal().length).toBe(0);
        for (let attempt = 0; attempt < 3; attempt++) await resumeCleanupJournalEntry(ID);
        expect(cleanupStorageSnapshot()).toEqual({});
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 20000);

    it('១០. ទិដ្ឋភាពចាស់ ➜ Restore អានសោ Server ថ្មី ➜ recovery បញ្ចប់ journal ដោយប្រាក់ថ្ងៃនិងខែមិនស្ទួន', async () => {
        seed([expiredItem()]);
        lab.plan = { flip: 'hang' };
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        reloadPage();
        dataState.dailyRevenueData = { [DAY]: { codDollar: 100, dodDollar: 0, totalCount: 10 } };
        uiState.pendingRestoreId = ID;
        dataState.scanHistory = Object.values(getAt(HISTORY) || {}).map((v: any) => clone(v));
        dataState.deletedItems = Object.values(getAt(TRASH) || {}).map((v: any) => clone(v));
        await executeRestoreItem();
        await flush();
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        syncLocalViewsFromServer();
        lab.plan = { monthly: 'hang' };
        resumeCleanupJournalEntry(ID);
        await flush();
        reloadPage();
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(getAt('zoew_trash_consumptions/' + ID)?.kind).toBe('restore');
        expect(readCleanupJournal().length).toBe(0);
        for (let attempt = 0; attempt < 3; attempt++) await resumeCleanupJournalEntry(ID);
        expect(cleanupStorageSnapshot()).toEqual({});
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 20000);

    it('១០ខ. ឧបករណ៍ផ្សេងស្តារចប់ ចន្លោះការផ្ទៀងផ្ទាត់ និងការសរសេររបស់ recovery ➜ លុយបូកវិញតែម្តង · journal ចប់', async () => {
        for (const stage of ['flip', 'ledger'] as const) {
            seed([expiredItem()]);
            lab.plan = stage === 'flip' ? { flip: 'hang' } : { daily: 'applyHang' };
            claimAndCleanupItem(ID, 'abandon');
            await flush();
            expect(journalStage(), stage).toBe(stage);
            expect(money(), stage).toEqual({ day: [90, 9], month: [90, 9] });
            const journal = cleanupStorageSnapshot();
            const cut = clone(lab.store);
            reloadPage();
            await restoreOnOtherDevice(ID);
            expect(money(), stage).toEqual({ day: [100, 10], month: [100, 10] });
            const restored = clone(lab.store);
            lab.store = cut;
            restoreCleanupStorage(journal);
            reloadPage();
            expect(journalStage(), stage).toBe(stage);
            let raced = 0;
            const land = () => { raced++; lab.store = clone(restored); syncLocalViewsFromServer(); };
            const get = firebaseState.fb.get;
            const stages: string[] = [];
            lab.beforeTx = (path) => {
                if (stage === 'flip' && !raced && path === TRASH + '/' + ID) land();
                if (path === DAILY + '/' + DAY) stages.push(String(journalStage()));
            };
            if (stage === 'ledger') firebaseState.fb.get = async (ref: any) => { if (!raced && ref.path === TRASH + '/' + ID) land(); return get(ref); };
            const outcome = await resumeCleanupJournalEntry(ID);
            await flush();
            firebaseState.fb.get = get;
            expect(raced, stage).toBe(1);
            expect(stages, stage).toEqual(['undo']);
            expect(outcome, stage).toBe('');
            expect(money(), stage).toEqual({ day: [100, 10], month: [100, 10] });
            expect(readCleanupJournal(), stage).toEqual([]);
            for (let attempt = 0; attempt < 2; attempt++) await resumeCleanupJournalEntry(ID);
            expect(money(), stage).toEqual({ day: [100, 10], month: [100, 10] });
            localStorage.clear();
        }
    }, 20000);

    it('១០គ. ធុងសំរាមបាត់ដោយគ្មាន receipt · កញ្ចប់ត្រឡប់ក្នុងប្រវត្តិ ➜ ការដកដែលចុះរួចបូកវិញម្តង · ដាច់កណ្តាលក៏បន្តពីកន្លែងចាស់', async () => {
        for (const cut of ['none', 'monthly', 'daily', 'refused'] as const) {
            seed([expiredItem()]);
            lab.plan = { flip: 'hang' };
            claimAndCleanupItem(ID, 'abandon');
            await flush();
            reloadPage();
            const back: any = clone(expiredItem());
            back.barcodes[0].restoredAt = getServerNow();
            lab.beforeTx = (path) => {
                if (path !== TRASH + '/' + ID) return;
                lab.beforeTx = null;
                setAt(TRASH + '/' + ID, null);
                setAt(HISTORY + '/' + ID, back);
                syncLocalViewsFromServer();
                if (cut === 'refused') lab.plan = { monthly: 'reject' };
                else if (cut !== 'none') lab.plan = { [cut]: 'applyHang' };
            };
            const first = resumeCleanupJournalEntry(ID);
            await flush();
            if (cut !== 'none') {
                expect(journalStage(), cut).toBe('undo');
                if (cut === 'refused') expect(money(), cut).toEqual({ day: [100, 10], month: [90, 9] });
                reloadPage();
                await resumeCleanupJournalEntry(ID);
                await flush();
            } else {
                expect(await first).toBe('');
            }
            expect(money(), cut).toEqual({ day: [100, 10], month: [100, 10] });
            expect(readCleanupJournal(), cut).toEqual([]);
            expect(getAt(DAILY + '/' + DAY + '/ded/' + ID), cut).toMatchObject({ back: true, undo: true, cod: 10, count: 1 });
            for (let attempt = 0; attempt < 2; attempt++) await resumeCleanupJournalEntry(ID);
            expect(money(), cut).toEqual({ day: [100, 10], month: [100, 10] });
            localStorage.clear();
        }
    }, 20000);

    it('១០ឃ. ធុងសំរាមបាត់លើ server តែបញ្ជីក្នុងឧបករណ៍នៅបង្ហាញវា ➜ មិនទាន់សម្រេច · journal នៅ · មិនប៉ះលុយ', async () => {
        seed([expiredItem()]);
        lab.plan = { flip: 'hang' };
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        reloadPage();
        const stale = clone(getAt(TRASH + '/' + ID));
        const back: any = clone(expiredItem());
        back.barcodes[0].restoredAt = getServerNow();
        lab.beforeTx = (path) => {
            if (path !== TRASH + '/' + ID) return;
            lab.beforeTx = null;
            setAt(TRASH + '/' + ID, null);
            setAt(HISTORY + '/' + ID, back);
            syncLocalViewsFromServer();
            dataState.deletedItems = [stale];
        };
        const first = resumeCleanupJournalEntry(ID);
        await flush();
        await first;
        expect(readCleanupJournal().map((entry) => entry.trashItem.id), 'បញ្ជីមិនទាន់តាមទាន់ ➜ journal នៅ').toEqual([ID]);
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
    });

    it('📍 ខុសទីតាំង ស្តារបាន ➜ បូក ១០ វិញ · ភស្តុតាងត្រឡប់ (`ztoReturnedAt` · `ztoMisplacedAt`) មិនតាមចូលបញ្ជី ➜ ត្រឡប់ ZTO ពិតក្រោយមក 🔒 ម្តងទៀត', async () => {
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        const trash = getAt(TRASH + '/' + ID);
        trash.barcodes = trash.barcodes.map((b: any) => ({ ...b, ztoReturnedAt: 5, ztoMisplacedAt: 5, ztoSignedAt: undefined }));
        setAt(TRASH + '/' + ID, JSON.parse(JSON.stringify(trash)));
        expect(trashZtoFinalBlock(getAt(TRASH + '/' + ID)), 'ខុសទីតាំង ៖ មិន 🔒').toBe('');
        await restoreOnOtherDevice(ID);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        const back = getAt(HISTORY + '/' + ID);
        expect(back.barcodes.map((b: any) => [b.ztoReturnedAt, b.ztoMisplacedAt])).toEqual([[undefined, undefined]]);
        expect(trashZtoFinalBlock({ trashReason: 'returned', barcodes: back.barcodes.map((b: any) => ({ ...b, ztoReturnedAt: 9 })) }),
            'ការត្រឡប់ ZTO ពិតលើកក្រោយ ➜ 🔒 (គ្មានត្រាខុសទីតាំងចាស់)').toBe('returned');
    }, 20000);

    it('📤 បញ្ជូនចេញ ស្តារបាន ➜ បូក ១០ វិញ · `ztoSentOutAt` មិនតាមចូលបញ្ជី ➜ ច្បាប់ ៨ ថ្ងៃលើកក្រោយ ➜ «ត្រឡប់» (មិនមែន «បញ្ជូនចេញ» ចាស់)', async () => {
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        const trash = getAt(TRASH + '/' + ID);
        trash.barcodes = trash.barcodes.map((b: any) => ({ ...b, ztoSentOutAt: 5, ztoSignedAt: undefined }));
        setAt(TRASH + '/' + ID, JSON.parse(JSON.stringify(trash)));
        expect(trashZtoFinalBlock(getAt(TRASH + '/' + ID)), 'បញ្ជូនចេញ ៖ មិន 🔒').toBe('');
        await restoreOnOtherDevice(ID);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        const back = getAt(HISTORY + '/' + ID);
        expect(back.barcodes.map((b: any) => b.ztoSentOutAt)).toEqual([undefined]);
        expect(trashDisplayReasonOf({ trashReason: 'returned', barcodes: back.barcodes }), 'ច្បាប់ ៨ ថ្ងៃលើកក្រោយ ➜ «ត្រឡប់»').toBe('returned');
    }, 20000);

    it('១១. ទិសផ្ទុយ ៖ ស្តារ ➜ កញ្ចប់ដដែល (id ដដែល) ផុតកំណត់ម្តងទៀត ➜ ដកម្តងទៀត (សោចាស់មិនរារាំង)', async () => {
        seed([expiredItem()]);
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        await restoreOnOtherDevice(ID);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        const item = getAt(HISTORY + '/' + ID);
        expect(item).not.toBeNull();
        const old = getServerNow() - ABANDON_AGE_MS - 3600000;
        item.createdAt = old;
        item.barcodes = item.barcodes.map((b: any) => ({ ...b, createdAt: old, restoredAt: old }));
        setAt(HISTORY + '/' + ID, item);
        syncLocalViewsFromServer();
        firebaseState.serverTimeOffsetMs = 5000;
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
    }, 20000);
});

describe('អ្នកបោសធុងសំរាម ៖ សោក្នុង ledger ថ្ងៃ ➜ flip កញ្ចប់ផុតកំណត់ដែលគ្មាន journal', () => {
    it('១២. ការដកចុះ · flip មិនដល់ · ឧបករណ៍ស្លាប់ ➜ ឧបករណ៍ផ្សេង flip តាមសោ · លុយមិនប្រែ', async () => {
        seed([expiredItem()]);
        lab.plan = { flip: 'hang' };
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(trashFlags()).toEqual([false]);
        localStorage.clear();
        reloadPage();
        firebaseState.serverTimeOffsetMs = 30 * 60 * 1000;
        runScheduledCleanup();
        await flush();
        expect(trashFlags()).toEqual([true]);
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
    }, 20000);

    it('១២ខ. ទិសផ្ទុយ ៖ គ្មានសោ (ការដកមិនដល់ ឬកំណែចាស់) ➜ អ្នកបោសមិនដក មិន flip', async () => {
        seed([expiredItem()]);
        lab.plan = { daily: 'hang', monthly: 'hang' };
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        localStorage.clear();
        reloadPage();
        firebaseState.serverTimeOffsetMs = 30 * 60 * 1000;
        runScheduledCleanup();
        await flush();
        expect(trashFlags()).toEqual([false]);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
    }, 20000);

    it('១២គ. ⛔ សោដែលមិនមែនរបស់ព្រឹត្តិការណ៍នេះ (`back:true` = បូកវិញរួច · `at` ផ្សេង = ព្រឹត្តិការណ៍មុន) ➜ អ្នកបោសមិន flip · លុយមិនប្រែ', async () => {
        for (const tamper of [(e: any) => { e.back = true; }, (e: any) => { e.at = e.at - 1; }]) {
            seed([expiredItem()]);
            lab.plan = { flip: 'hang' };
            claimAndCleanupItem(ID, 'abandon');
            await flush();
            const key = lab.store[DAILY][DAY].ded && lab.store[DAILY][DAY].ded[ID];
            expect(key).toBeTruthy();
            tamper(key);
            localStorage.clear();
            reloadPage();
            firebaseState.serverTimeOffsetMs = 30 * 60 * 1000;
            runScheduledCleanup();
            await flush();
            expect(trashFlags()).toEqual([false]);
            expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        }
    }, 40000);
});

describe('rules មិនទាន់ Publish', () => {
    it('១៣. rules បដិសេធ `ded` ➜ ថ្ងៃមិនដកដោយគ្មានភស្តុតាង · journal រង់ចាំ', async () => {
        seed([expiredItem()]);
        lab.plan = { daily: 'rejectDed' };
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [100, 10], month: [90, 9] });
        expect(trashFlags()).toEqual([false]);
        expect(readCleanupJournal().length).toBe(1);
    }, 20000);

    it('១៣ខ. rules បដិសេធ `ded` ➜ រង់ចាំ · rules គាំទ្រវិញ ➜ ដកតែម្តង', async () => {
        await cutAtLedger({ daily: 'rejectDedApplyHang' });
        await resumeCleanupJournalEntry(ID);
        await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
    }, 20000);

    it('១៣គ. rules ចាស់ជាង ring ➜ មិនដកដោយបោះភស្តុតាង', async () => {
        seed([expiredItem()]);
        lab.plan = { daily: 'rejectRing', monthly: 'rejectRing' };
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(trashFlags()).toEqual([false]);
        expect(readCleanupJournal().length).toBe(1);
    }, 20000);
});

describe('ស្តារជោគជ័យ ➜ មិនប្រកាស «បរាជ័យ» ដោយសារការអានក្រោយ (ផ្លូវស្តារសម្អាត)', () => {
    it('ការអានប្រវត្តិក្រោយ finalize បរាជ័យ ➜ ✅ ស្តារ · គ្មាន alert «ស្តារបរាជ័យ» · គ្មាន Sentry money', async () => {
        seed([expiredItem()]);
        claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(getAt(TRASH + '/' + ID)).not.toBeNull();
        syncLocalViewsFromServer();
        const alerts = vi.fn();
        vi.stubGlobal('alert', alerts);
        const fb: any = firebaseState.fb;
        const realGet = fb.get;
        fb.get = async (ref: any) => {
            if (ref.path === HISTORY + '/' + ID && !getAt(TRASH + '/' + ID)) throw new Error('network read failed');
            return realGet(ref);
        };
        uiState.pendingRestoreId = ID;
        await executeRestoreItem();
        await flush();
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(getAt(HISTORY + '/' + ID)).not.toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(alerts).not.toHaveBeenCalled();
        expect(uiState.toasts.map((t: any) => t.msg).join(' ')).toContain('បានស្តារ');
    }, 20000);
});

describe('listener មកយឺត មិនមែនភស្តុតាងមុនការដក', () => {
    it('server មានសោ តែ local ថ្ងៃគ្មានសោ ➜ ខែចុះ App ស្លាប់ ➜ ស្តារបញ្ចប់ថ្ងៃតែម្តង', async () => {
        seed([expiredItem()]);
        dataState.dailyRevenueData = { [DAY]: { codDollar: 100, dodDollar: 0, totalCount: 10 } };
        lab.plan = { monthly: 'applyHang' };
        void claimAndCleanupItem(ID, 'abandon');
        await flush();
        expect(money()).toEqual({ day: [100, 10], month: [90, 9] });
        const beforeRestart = readCleanupJournal()[0];
        expect(beforeRestart.stage).toBe('ledger');
        reloadPage();
        await resumeCleanupJournalEntry(ID); await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(trashFlags()).toEqual([true]);
        expect(readCleanupJournal()).toEqual([]);
    }, 20000);

    it('ភស្តុតាងបាត់ ➜ រក្សា journal ដែលមិនទាន់អាចសម្រេច មិនដកតាមការសន្មត', async () => {
        await cutAtLedger({ monthly: 'applyHang' });
        setAt(DAILY + '/' + DAY, { codDollar: 100, dodDollar: 0, totalCount: 10, op: 'op_foreign001', ops: { op_foreign001: 1 } });
        syncLocalViewsFromServer();
        const outcome = await resumeCleanupJournalEntry(ID); await flush();
        expect(outcome).toBe('unverified');
        expect(money()).toEqual({ day: [100, 10], month: [90, 9] });
        expect(readCleanupJournal()).toHaveLength(1);
    }, 20000);
});


describe('ភស្តុតាងមុន ledger ត្រូវអាន server និងរក្សាទុកជាមុន', () => {
    it('generation admission អាន server មិនបាន ➜ មិនបង្កើត journal · មិនដក history ឬប្រាក់', async () => {
        seed([expiredItem()]);
        const before = getAt(HISTORY + '/' + ID);
        vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(getAt(HISTORY + '/' + ID)).toEqual(before);
        expect(getAt(TRASH + '/' + ID)).toBeNull();
        expect(readCleanupJournal()).toEqual([]);
    }, 20000);

    it('server មិនអាចអាន ➜ មិនដកប្រាក់ · អានបានវិញស្តារបញ្ចប់', async () => {
        seed([expiredItem()]);
        vi.stubGlobal('fetch', async (url: string) => {
            const path = new URL(url).pathname.replace(/\.json$/, '');
            if (path.startsWith('/' + MONTHLY)) throw new Error('offline');
            return new Response(JSON.stringify(getAt(path)), { status: 200 });
        });
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(journalStage()).toBe('moved');
        vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(getAt(new URL(url).pathname.replace(/\.json$/, ''))), { status: 200 }));
        await resumeCleanupJournalEntry(ID); await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(readCleanupJournal()).toEqual([]);
    }, 20000);
    it('journal មិនអាចរក្សា prior ➜ មិនដកប្រាក់រហូតរក្សាទុកបាន', async () => {
        seed([expiredItem()]);
        const realSet = localStorage.setItem.bind(localStorage);
        const blocked = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
            if (key.startsWith(CLEANUP_JOURNAL_KEY) && JSON.parse(String(value)).stage === 'ledger') throw new Error('quota');
            realSet(key, value);
        });
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(journalStage()).toBe('moved');
        blocked.mockRestore();
        await resumeCleanupJournalEntry(ID); await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        expect(readCleanupJournal()).toEqual([]);
    }, 20000);
    it('session ប្តូរពេលអាន prior ➜ មិនសរសេរ ledger', async () => {
        seed([expiredItem()]);
        let switched = false;
        vi.stubGlobal('fetch', async (url: string) => {
            const path = new URL(url).pathname.replace(/\.json$/, '');
            if (!switched && path.startsWith('/' + MONTHLY)) { switched = true; firebaseState.authGeneration++; }
            return new Response(JSON.stringify(getAt(path)), { status: 200 });
        });
        await claimAndCleanupItem(ID, 'abandon'); await flush();
        expect(switched).toBe(true);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(readCleanupJournal()).toHaveLength(1);
    }, 20000);
    it('អស់ចំនួនសាកល្បង ➜ journal នៅ · រាយការណ៍តែម្តង · tries មានព្រំដែន', async () => {
        await cutAtLedger({ monthly: 'applyHang' });
        const outcomes = Array.from({ length: CLEANUP_LEDGER_RETRY_MAX * 3 }, () => cleanupLedgerResult(ID, 'failed'));
        expect(outcomes.filter((outcome) => outcome === 'unverified')).toHaveLength(1);
        expect(readCleanupJournal()).toHaveLength(1);
        expect(readCleanupJournal()[0].tries).toBe(CLEANUP_LEDGER_RETRY_MAX);
        expect(money()).toEqual({ day: [100, 10], month: [90, 9] });
    }, 20000);
});

// Deep audit ៩ (M4) ៖ ដកកញ្ចប់ «យករួច» · ការដកចុះទាំងខែទាំងថ្ងៃ តែ App បិទមុន flip (journal នៅ stage `ledger`) · ឧបករណ៍ផ្សេងស្តារ
// (ឃើញសោទាំងពីរ ➜ បូកវិញ + សរសេរ tombstone `back`) ➜ barcode បិទត្រឡប់ទៅប្រវត្តិដោយ `closedAt` ថ្មី (គ្មាន `restoredAt`) ➜
// journal ត្រូវបញ្ចប់ស្ងាត់ ៖ tombstone ខែ = ការស្តារបានបិទព្រឹត្តិការណ៍នេះរួច ⛔ មិនមែន «unverified» · ⛔ មិនជាប់ journal ជារៀងរហូត។
describe('M4 ៖ ដកកញ្ចប់បិទ · App បិទកណ្តាលការដក · ឧបករណ៍ផ្សេងស្តារ ➜ journal បញ្ចប់ស្ងាត់ · លុយមិនប្រែ', () => {
    function closedItem(id = ID, cod = 10) {
        const at = getServerNow() - 3600000;
        const a = { ...barcode('A', cod, at), isClosed: true, closedAt: at + 60000 };
        return { id, phone: '012', scanDate: DAY, time: a.time, createdAt: at, count: 1, cod, dod: 0, price: cod, isClosed: true, closedAt: a.closedAt, isCalled: false, barcode: 'A', barcodes: [a] };
    }
    it('ថ្ងៃចុះ ចម្លើយបាត់ · App បិទ ➜ Restore លើឧបករណ៍ផ្សេង ➜ receipt បញ្ចប់ journal ស្ងាត់ ដោយប្រាក់មិនស្ទួន', async () => {
        seed([closedItem()]);
        lab.plan = { daily: 'applyHang' };
        void removeSingleBarcode(ID, 'A');
        await flush();
        expect(journalStage()).toBe('ledger');
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        const trashId = readCleanupJournal()[0].trashItem.id;
        reloadPage();
        await restoreOnOtherDevice(trashId);
        expect(getAt(TRASH + '/' + trashId)).toBeNull();
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        const back = Object.values(getAt(HISTORY) || {}).flatMap((it: any) => it.barcodes || []).filter((b: any) => b.code === 'A');
        expect(back.map((b: any) => [b.isClosed, b.restoredAt === undefined])).toEqual([[true, true]]);
        uiState.toasts = [];
        expect(Object.keys(cleanupStorageSnapshot())).toHaveLength(1);
        for (let i = 0; i < CLEANUP_LEDGER_RETRY_MAX + 2; i++) {
            reloadPage();
            await resumeInterruptedCleanups();
            await flush();
        }
        const alarms = (window as any).ZoeErrors.capture.mock.calls.filter((call: any[]) => /unverified/.test(String(call[1] && call[1].context)));
        expect({ journal: readCleanupJournal().length, alarms: alarms.length, warned: uiState.toasts.some((t: any) => /មិនអាចផ្ទៀងផ្ទាត់/.test(t.msg)), money: money() })
            .toEqual({ journal: 0, alarms: 0, warned: false, money: { day: [100, 10], month: [100, 10] } });
        expect(getAt('zoew_trash_consumptions/' + trashId)?.kind).toBe('restore');
        expect(cleanupStorageSnapshot()).toEqual({});
    }, 30000);
});

// A967 ៖ ring ខែទទួល token ពីរាល់ការស្កេន ➜ ក្រោយស្កេន ១២ ដង token មុនការដកបាត់ ➜ ការដកដែលដាច់កណ្តាលជាប់ «មិនអាចផ្ទៀងផ្ទាត់»
//        រហូតដល់ពេលលុបចេញពីធុងសំរាម ហើយប្រាក់ថ្ងៃ/ខែនៅខ្ពស់ជាងកញ្ចប់។ បង្កាន់ដៃ `ded` ជាអ្នកសម្រេច (`ledger-rolled-ring.test.ts`)។
describe('A967 ៖ ហាងរវល់ ៖ ការដកដាច់កណ្តាល ហើយ ring រុញ token មុនការដកចេញអស់', () => {
    const otherAt = 1790000000000;
    function scansAfterwards(count = LEDGER_OP_RING_MAX) {
        for (let i = 0; i < count; i++) {
            const bucket = month();
            const token = 'op_m' + (i + 1).toString(16).padStart(32, '0');
            setAt(MONTHLY + '/' + MONTH, { ...bucket, op: token, ops: ledgerOpRing(bucket, token) });
        }
    }
    function removalsAfterwards(count = LEDGER_OP_RING_MAX) {
        for (let i = 0; i < count; i++) for (const bucket of ['daily', 'monthly'] as const) {
            const value = bucket === 'daily' ? ledger() : getAt(MONTHLY);
            const next = ledgerJournalUpdate(value, { kind: 'ledger-event', keyed: true, bucket, key: bucket === 'daily' ? DAY : MONTH, trashId: 'id_o' + i,
                at: otherAt + i, mode: 'deduct', token: ledgerEventToken('id_o' + i, otherAt + i, 'd'), amounts: { cod: 0, dod: 0, count: 0 }, prior: null });
            setAt(bucket === 'daily' ? DAILY + '/' + DAY : MONTHLY, next);
        }
    }
    const nothingLeft = () => {
        expect(trashFlags()).toEqual([true]);
        expect(readCleanupJournal()).toEqual([]);
        expect(uiState.toasts.filter((t: any) => /មិនអាចផ្ទៀងផ្ទាត់/.test(t.msg))).toEqual([]);
    };

    it('ស្កេន ១២ ក្រោយការដាច់ ➜ ការបើក App វិញដកតែម្តង (ខែ · ថ្ងៃ) ហើយ journal ចប់', async () => {
        await cutAtLedger({ monthly: 'hang' });
        scansAfterwards();
        expect(ledgerRecordTokens(month())).not.toContain('op_seedmonth01');
        syncLocalViewsFromServer();
        for (let round = 0; round < 3; round++) { await resumeInterruptedCleanups(); await flush(); }
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        nothingLeft();
    }, 20000);

    it('ខែចុះ ថ្ងៃមិនដល់ · អ្នកដទៃដក ១២ កញ្ចប់ក្នុងថ្ងៃដដែល ➜ ថ្ងៃដកតែម្តង · ខែមិនដកលើកទី ២', async () => {
        await cutAtLedger({ monthly: 'applyHang' });
        removalsAfterwards();
        expect(money()).toEqual({ day: [100, 10], month: [90, 9] });
        syncLocalViewsFromServer();
        for (let round = 0; round < 3; round++) { await resumeInterruptedCleanups(); await flush(); }
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        nothingLeft();
    }, 20000);

    it('ការដកចុះទាំងពីរ (ចម្លើយបាត់) · ring រុញអស់ ➜ មិនដកលើកទី ២', async () => {
        await cutAtLedger({ daily: 'applyHang' });
        removalsAfterwards(); scansAfterwards();
        syncLocalViewsFromServer();
        for (let round = 0; round < 3; round++) { await resumeInterruptedCleanups(); await flush(); }
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        nothingLeft();
    }, 20000);

    it('journal ដែលបានប្រកាស «មិនអាចផ្ទៀងផ្ទាត់» រួច (App មុន ឬ token មិនស្គាល់) ➜ ពេលភស្តុតាងគ្រប់ បញ្ចប់ដោយខ្លួនឯង', async () => {
        await cutAtLedger({ monthly: 'hang' });
        const known = getAt(MONTHLY + '/' + MONTH);
        const strange: Record<string, number> = {};
        for (let i = 0; i < LEDGER_OP_RING_MAX; i++) strange['op_strange' + String(i).padStart(4, '0')] = 10 + i;
        setAt(MONTHLY + '/' + MONTH, { ...known, op: 'op_strange0011', ops: strange });
        syncLocalViewsFromServer();
        expect(await resumeCleanupJournalEntry(ID)).toBe('unverified');
        expect(readCleanupJournal()[0].unverifiedReported).toBe(true);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        scansAfterwards();
        reloadPage();
        await resumeInterruptedCleanups(); await flush();
        expect(money()).toEqual({ day: [90, 9], month: [90, 9] });
        nothingLeft();
    }, 20000);

    it('កញ្ចប់ត្រឡប់ក្នុងប្រវត្តិ · ការដកមិនដែលចុះ · ring រុញអស់ ➜ journal ចប់ដោយមិនប៉ះលុយ', async () => {
        await cutAtLedger({ monthly: 'hang' });
        const back: any = clone(expiredItem());
        back.barcodes[0].restoredAt = getServerNow();
        removalsAfterwards(); scansAfterwards();
        syncLocalViewsFromServer();
        const fb: any = firebaseState.fb;
        const realGet = fb.get;
        let returned = 0;
        fb.get = async (ref: any) => {
            if (ref.path === TRASH + '/' + ID && getAt(ref.path)) {
                returned++;
                setAt(TRASH + '/' + ID, null);
                setAt(HISTORY + '/' + ID, back);
                syncLocalViewsFromServer();
            }
            return realGet(ref);
        };
        expect(await resumeCleanupJournalEntry(ID)).toBe(''); await flush();
        expect(returned).toBe(1);
        expect(money()).toEqual({ day: [100, 10], month: [100, 10] });
        expect(readCleanupJournal()).toEqual([]);
        expect(uiState.toasts.filter((t: any) => /មិនអាចផ្ទៀងផ្ទាត់/.test(t.msg))).toEqual([]);
    }, 20000);
});

describe('ការវាស់បញ្ច្រាស៖ ច្រកអនុញ្ញាតការសម្អាត', () => {
    for (const gate of ['pending-session', 'untrusted-clock']) it('មិនប៉ះប្រវត្តិឬប្រាក់នៅពេល ' + gate, async () => {
        const item = expiredItem();
        seed([item]);
        if (gate === 'pending-session') firebaseState.sessionExpiryCheck = 'pending';
        else firebaseState.serverClockTrusted = false;
        const before = clone(lab.store);
        await claimAndCleanupItem(item.id, 'abandon');
        await flush();
        expect(lab.store).toEqual(before);
        expect(readCleanupJournal()).toHaveLength(0);
    });
});
