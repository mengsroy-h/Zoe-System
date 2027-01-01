import { createRestoreAttestationFixture } from './helpers/restore-attestation';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { acceptFixtureSession } from './helpers/accepted-session';
/**
 * ↩️ ម្ចាស់គម្រោង ៖ «អីវ៉ាន់ដែល ត្រលប់ អោយដកចេញពី ZoeW អោយដូច ផុតកំណត់ដែរទៅ … មិនបាច់មានច្បាប់ដក ថ្ងៃទី8 ក៏បាន … ដកលុយដូចគ្នា» ·
 * «ដកវាចេញភ្លាមទៅធុងសំរាម ស្លាក "ត្រឡប់" … ដកលុយដកចំនួនកញ្ចប់ … ដូចកញ្ចប់ផុតកំណត់បេះបិទ» · «ដកមុខងារ ផុតកំណត់ចេញ ព្រោះវាជា ត្រឡប់»។
 * «ដាក់ returned ទៅ ខ្ញុំចូលចិត្ត ពិតពិត» · «កែអោយស្អាតទៅ គ្មានទិន្នន័យអតិថិជនណាមួយឡើយ» ➜ ថ្នាក់តែមួយ ៖ ច្បាប់ ៨ ថ្ងៃ និង ZTO ស្កេនត្រឡប់
 * សរសេរ **`trashReason: 'returned'`** (ស្លាក «ត្រឡប់») · គ្មាន `expired` · ដកលុយ និងចំនួនកញ្ចប់ (journal · ledger keyed · flip · ២ ថ្ងៃ · ស្តារ) ·
 * តែដកតែ barcode បើកដែលបានប្រាប់ ដោយមិនរង់ចាំអាយុ · barcode បិទ ឬមិនបានប្រាប់ មិនប៉ះ ·
 * `removeReturnedZtoBarcodes()` ៖ ស្កេន «ត្រឡប់» ក្រោយ barcode ចូល ZoeW (`createdAt` · `restoredAt`) · កុងតាក់ «បិទតាម ZTO ស្វ័យប្រវត្តិ» · នាឡិកា server + ហាងដឹង។
 */
import { cleanupServerRead } from './helpers/cleanup-server-read';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { dataState, firebaseState, lookupState, securityState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { sealLookupHeader } from './helpers/sealed-lookup';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { CLEANUP_KEY_SWEEP_GRACE_MS, claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, runCleanupLedgerKeySweep, trashRetentionMs } from '../../../../ZoeW/src/domain/cleanup';
import { RETURNED_TRASH_RETENTION_MS } from '../../../../ZoeW/src/domain/time-limits';
import { TRASH_REASON_META, trashReasonOf } from '../../../../ZoeW/src/domain/trash-reason';
import { buildTrashGroups, trashDisplayReasonOf } from '../../../../ZoeW/src/features/trash';
import { removedParcelsView } from '../../../../ZoeW/src/features/notifications';
import { executeRestoreItem, restoreLedgerKeyFor } from '../../../../ZoeW/src/features/restore';
import { ZTO_RETURN_RETRY_MS, removeReturnedZtoBarcodes } from '../../../../ZoeW/src/features/zto-returned';
import { collectZtoFinalTargets, resetZtoFinalMarks, syncZtoFinalMarks, trashRestoreBlockOf, ztoReturnedEvidence, ztoReturnsOwed, ztoFinalFailedAt } from '../../../../ZoeW/src/features/zto-final-marks';
import { verifyZtoRestoreStatus } from '../../../../ZoeW/src/features/zto-restore-status';
import { runZtoListSyncPreview } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore, runZtoStatusSweep } from '../../../../ZoeW/src/features/zto-status';
import { ztoListGroupModel } from '../../../../ZoeW/src/app/components/zto/model';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';

const req = createRequire(import.meta.url);
const fn = req('../../../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
const fx = req('../../idtoken-fixture.js');
const KEY = 'ret-clean-proxy-key';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const DAY = '2026-09-20';
const MONTH = '2026-09';
const ID = 'id_x';
const HOST = 'https://shop.firebaseio.com';

type TxHook = (info: { path: string; prior: any; proposed: any; apply: () => void }) => any;
const lab = {
    store: {} as Record<string, any>,
    tx: [] as { path: string; prior: any; proposed: any }[],
    hook: null as TxHook | null,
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
            lab.tx.push({ path: ref.path, prior: clone(prior), proposed: clone(proposed) });
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            const apply = () => setAt(ref.path, proposed);
            if (lab.hook) {
                const out = lab.hook({ path: ref.path, prior, proposed, apply });
                if (out !== undefined) return out;
            }
            apply();
            return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
}
const flush = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

function barcode(code: string, cod: number, createdAt: number) {
    return { code, time: '08:00:00 (' + DAY + ')', cod, dod: 0, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt };
}
function seed(items: any[]) {
    lab.store = {
        [HISTORY]: Object.fromEntries(items.map((it) => [it.id, clone(it)])),
        [TRASH]: {},
        [DAILY]: { [DAY]: { codDollar: 100, dodDollar: 0, totalCount: 10 } },
        [MONTHLY]: { [MONTH]: { codDollar: 100, dodDollar: 0, totalCount: 10 } }
    };
    const options = { databaseURL: HOST };
    firebaseState.db = { name: 'test-db', app: { options } } as any;
    firebaseState.fb = makeFb() as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' }, app: { options } } as any;
    firebaseState.isInitializingFirebase = false;
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    acceptFixtureSession();
    firebaseState.isDatabaseInitialized = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.serverClockTrusted = true;
    firebaseState.hasEverConnectedToDatabase = true;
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
const ledger = () => getAt(DAILY + '/' + DAY);
const month = () => getAt(MONTHLY + '/' + MONTH);
const DAY_MS = 86400000;
const NOW_AGE = () => getServerNow() - 2 * DAY_MS;
const ztoStamp = (ms: number) => new Date(ms + 7 * 3600000).toISOString().replace('T', ' ').slice(0, 19);
function youngItem(codes: Array<[string, number, boolean?]>, id = ID) {
    const at = NOW_AGE();
    const barcodes = codes.map(([code, cod, closed]) => (closed
        ? { ...barcode(code, cod, at), isClosed: true, closedAt: getServerNow() - 600000 }
        : barcode(code, cod, at)));
    const cod = barcodes.reduce((sum, b) => sum + b.cod, 0);
    return { id, phone: '012', scanDate: DAY, time: barcodes[0].time, createdAt: at, count: barcodes.length, cod, dod: 0, price: cod,
        isClosed: barcodes.every((b: any) => b.isClosed), isCalled: false, barcode: barcodes[0].code, barcodes };
}
const trashItems = () => Object.values(getAt(TRASH) || {}) as any[];
const historyCodes = (id = ID) => ((getAt(HISTORY + '/' + id) || {}).barcodes || []).map((b: any) => b.code);

beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(cleanupServerRead(getAt)));
    lab.tx = [];
    lab.hook = null;
    lab.beforeTx = null;
    uiState.toasts = [];
    try { localStorage.clear(); } catch {}
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true, headerName: 'X-Zoe-Proxy-Key',
        url: 'https://zoew.example/.netlify/functions/zto-order-detail?barcode={barcode}' }));
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    activeRestoreClaims.clear();
    clearZtoPickupStatusStore();
    resetZtoFinalMarks();
    ztoState.ztoReturnedSweepAt = 0;
    ztoState.ztoStatusInFlight = false;
    ztoState.ztoListSyncInFlight = false;
    ztoState.ztoStatusLastSweepAt = 0;
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    (window as any).ZoeErrors = { capture: vi.fn() };
    firebaseState.authGeneration++;
});

afterEach(() => {
    vi.unstubAllGlobals();
    resetZtoFinalMarks();
    delete (window as any).ZoeErrors;
});

describe('↩️ ដកកញ្ចប់ត្រឡប់ដូចច្បាប់ ៨ ថ្ងៃ ៖ `claimAndCleanupItem(id, \'abandon\', { codes })`', () => {
    it('កញ្ចប់ក្មេង (២ ថ្ងៃ) ៖ ដកតែ barcode បើកដែលប្រាប់ ➜ ធុងសំរាម «ត្រឡប់» · លុយ និងចំនួនកញ្ចប់ដក · barcode បើកផ្សេង និងបិទ នៅដដែល · គ្មានស្លាក «ផុតកំណត់»', async () => {
        seed([youngItem([['A', 10], ['B', 5], ['C', 3, true]])]);
        await claimAndCleanupItem(ID, 'abandon', { codes: ['A', 'C'] });
        await flush();
        expect(historyCodes()).toEqual(['B', 'C']);
        const trash = trashItems();
        expect(trash).toHaveLength(1);
        expect(trash[0].trashReason).toBe('returned');
        const meta: any = (TRASH_REASON_META as any)[trashReasonOf(trash[0])];
        expect(meta).toMatchObject({ label: 'ត្រឡប់', deducted: true });
        expect(Object.values(TRASH_REASON_META).map((m: any) => m.label), 'ម្ចាស់គម្រោង ៖ «ដកមុខងារ ផុតកំណត់ចេញ»').not.toContain('ផុតកំណត់');
        expect(trash[0].isFromDeletion).toBe(false);
        expect(trash[0].barcodes.map((b: any) => b.code)).toEqual(['A']);
        expect(trash[0].barcodes[0].isDeducted, 'flag ធុងសំរាមតាមលុយ').toBe(true);
        expect(ledger().codDollar).toBe(90);
        expect(ledger().totalCount, 'ចំនួនកញ្ចប់ដក').toBe(9);
        expect(month().codDollar).toBe(90);
        expect(month().totalCount).toBe(9);
        expect(trashRetentionMs(trash[0]), 'លុបអចិន្ត្រៃយ៍ក្រោយ ២ ថ្ងៃ ដូចច្បាប់ ៨ ថ្ងៃ').toBe(RETURNED_TRASH_RETENTION_MS);
    });

    it('barcode បើកទាំងអស់ត្រឡប់ ➜ ធុងសំរាមទាំងកញ្ចប់ (id ដដែល) · ដកលុយទាំងអស់', async () => {
        seed([youngItem([['A', 10], ['B', 5]])]);
        await claimAndCleanupItem(ID, 'abandon', { codes: ['A', 'B'] });
        await flush();
        expect(getAt(HISTORY + '/' + ID)).toBeNull();
        expect(getAt(TRASH + '/' + ID).trashReason).toBe('returned');
        expect(ledger().codDollar).toBe(85);
        expect(ledger().totalCount).toBe(8);
    });

    it('ទិសផ្ទុយ ៖ គ្មាន `codes` ➜ កញ្ចប់ក្មេងមិនប៉ះ (ច្បាប់ ៨ ថ្ងៃដដែល) · `codes` តែ barcode បិទ ➜ មិនប៉ះ', async () => {
        seed([youngItem([['A', 10], ['C', 3, true]])]);
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        await claimAndCleanupItem(ID, 'abandon', { codes: ['C', 'Z'] });
        await flush();
        expect(historyCodes()).toEqual(['A', 'C']);
        expect(trashItems()).toHaveLength(0);
        expect(ledger().codDollar).toBe(100);
    });
});

describe('↩️ `removeReturnedZtoBarcodes()` ៖ ស្គាល់ថាត្រឡប់ ➜ ដកភ្លាម', () => {
    it('ស្កេនត្រឡប់ក្រោយ barcode ចូល ZoeW ➜ ដក · ត្រឡប់មុនចូល (វដ្តចាស់) ➜ ទុក', async () => {
        seed([youngItem([['A', 10], ['B', 5]])]);
        const queued = removeReturnedZtoBarcodes([
            { barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS) },
            { barcode: 'B', at: ztoStamp(getServerNow() - 3 * DAY_MS) }
        ]);
        expect(queued).toBe(1);
        await flush();
        expect(historyCodes()).toEqual(['B']);
        expect(trashItems().map((t: any) => t.barcodes.map((b: any) => b.code))).toEqual([['A']]);
        expect(ledger().codDollar).toBe(90);
    });

    /** A1095 ៖ បញ្ជីត្រឡប់ (Cookie) អានម្តងក្នុង 1 ម៉ោង ហើយមិនប្រាប់ម្តងទៀត ➜ ជួរដែលកំពុងរវល់ ត្រូវសាកម្តងទៀត។ */
    describe('A1095 ៖ ជួរកំពុងរវល់ ពេលដឹងថាត្រឡប់', () => {
        const back = () => [{ barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS) }];
        const pass = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };
        beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: Date.now() }); });
        afterEach(async () => { await pass(3 * 3600000); vi.useRealTimers(); });

        it('កញ្ចប់ផ្សេងក្នុងជួរដដែលកំពុងចូលធុងសំរាម ➜ សាកម្តងទៀតក្រោយ 1 នាទី ➜ ធុងសំរាម «ត្រឡប់» · លុយដកម្តង', async () => {
            seed([youngItem([['A', 10], ['B', 5]])]);
            cleanupInFlight.add(ID);
            removeReturnedZtoBarcodes(back());
            await pass(1000);
            expect(historyCodes(), 'ជួររវល់ ➜ មិនប៉ះ').toEqual(['A', 'B']);
            cleanupInFlight.delete(ID);
            await pass(ZTO_RETURN_RETRY_MS + 5000);
            expect(historyCodes()).toEqual(['B']);
            expect(trashItems().map((t: any) => [t.trashReason, t.barcodes.map((b: any) => b.code)])).toEqual([['returned', ['A']]]);
            expect(ledger().codDollar).toBe(90);
            dataState.scanHistory = Object.values(getAt(HISTORY)) as any;
            const settled = clone(lab.store), writes = () => lab.tx.filter((tx) => tx.proposed !== undefined).length, before = writes(), asked = lab.tx.length;
            await pass(3600000);
            expect(writes(), 'ចប់ហើយ ➜ លែងសរសេរ').toBe(before);
            expect(lab.tx.length - asked, 'ពិនិត្យត្រា «ត្រឡប់» យ៉ាងច្រើនម្តង មិនសាកដកម្តងទៀត').toBeLessThanOrEqual(1);
            expect(lab.store).toEqual(settled);
            expect(ledger().codDollar).toBe(90);
        });

        it('នៅរវល់យូរ ➜ សាកមិនលើស 5 ដងក្នុង 1 ម៉ោង រួចឈប់ (ចម្លើយ ZTO ចាស់ពេក) ➜ ច្បាប់ 7 ថ្ងៃ', async () => {
            seed([youngItem([['A', 10], ['B', 5]])]);
            cleanupInFlight.add(ID);
            const asked = vi.spyOn(cleanupInFlight, 'has');
            removeReturnedZtoBarcodes(back());
            await pass(4 * 3600000);
            expect(asked.mock.calls.filter(([id]) => id === ID).length).toBeLessThanOrEqual(6);
            asked.mockRestore();
            cleanupInFlight.delete(ID);
            await pass(4 * 3600000);
            expect(historyCodes()).toEqual(['A', 'B']);
        });

        it.each<[string, () => void]>([
            ['បិទដោយបុគ្គលិក', () => { (dataState.scanHistory[0] as any).barcodes[0].isClosed = true; }],
            ['ZTO Sign ក្នុងការអានថ្មី', () => { removeReturnedZtoBarcodes([], dataState.scanHistory, ['A']); }],
            ['ប្តូរហាង', () => { firebaseState.db = { ...(firebaseState.db as any) }; }],
            ['កុងតាក់ «បិទតាម ZTO ស្វ័យប្រវត្តិ» បិទ', () => { appLocalStore.setItem('zoew_zto_autoclose_v1', '0'); }]
        ])('%s មុនសាកម្តងទៀត ➜ មិនដក', async (_name, change) => {
            seed([youngItem([['A', 10], ['B', 5]])]);
            cleanupInFlight.add(ID);
            removeReturnedZtoBarcodes(back());
            await pass(1000);
            cleanupInFlight.delete(ID);
            change();
            await pass(2 * 3600000);
            expect(historyCodes()).toEqual(['A', 'B']);
            expect(trashItems()).toHaveLength(0);
            expect(ledger().codDollar).toBe(100);
        });
    });

    it('📍 ខុសទីតាំង (ZTO ស្កេនបញ្ជូនចេញក្រោយមកដល់) ➜ ដកដូចត្រឡប់ (ធុងសំរាម returned · លុយដក) · 🔔 និងធុងសំរាមស្លាក «ខុសទីតាំង»', async () => {
        seed([youngItem([['A', 10], ['B', 5]])]);
        const queued = removeReturnedZtoBarcodes([{ barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS), misplaced: true }]);
        expect(queued).toBe(1);
        await flush();
        expect(historyCodes()).toEqual(['B']);
        const trash = trashItems();
        expect(trash.map((t: any) => t.trashReason)).toEqual(['returned']);
        expect(ledger().codDollar).toBe(90);
        expect(trashReasonOf(trash[0])).toBe('returned');
        expect(trashDisplayReasonOf(trash[0])).toBe('misplaced');
        const view = removedParcelsView(trash, getServerNow(), false, []);
        expect(view.rows.map((r: any) => r.misplaced)).toEqual([true]);
    });

    it('📤 បញ្ជូនចេញ (គ្មានស្កេនបញ្ហា «ទីតាំងមិនត្រឹមត្រូវ») ➜ ដកដូចត្រឡប់ · 🔔 និងធុងសំរាមស្លាក «បញ្ជូនចេញ» · មិនទាន់ពិនិត្យស្កេនបញ្ហា ➜ «ត្រឡប់»', async () => {
        seed([youngItem([['A', 10], ['B', 5], ['C', 3]])]);
        const at = ztoStamp(getServerNow() - DAY_MS);
        expect(removeReturnedZtoBarcodes([{ barcode: 'A', at, sentOut: true }])).toBe(1);
        await flush();
        expect(removeReturnedZtoBarcodes([{ barcode: 'B', at, sentOut: true, sentUnverified: true }])).toBe(1);
        await flush();
        expect(historyCodes()).toEqual(['C']);
        const trash = trashItems();
        expect(trash.map((t: any) => t.trashReason)).toEqual(['returned', 'returned']);
        expect(ledger().codDollar).toBe(85);
        const byCode = (code: string) => trash.find((t: any) => t.barcodes[0].code === code);
        expect([trashDisplayReasonOf(byCode('A')), trashDisplayReasonOf(byCode('B'))]).toEqual(['sent', 'returned']);
        expect([trashRestoreBlockOf(byCode('A')), trashRestoreBlockOf(byCode('B'))]).toEqual(['', '']);
        const view = removedParcelsView([byCode('A'), byCode('B')], getServerNow(), false, []);
        expect(view.rows.map((r: any) => [r.key === byCode('A').id, r.sentOut, r.misplaced]).sort()).toEqual([[false, false, false], [true, true, false]]);
    });

    it('ZTO ចុះហត្ថលេខា (បញ្ជីចុះហត្ថលេខា) ➜ មិនដកជាត្រឡប់', async () => {
        seed([youngItem([['A', 10]])]);
        expect(removeReturnedZtoBarcodes([{ barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS) }], dataState.scanHistory, ['A'])).toBe(0);
        await flush();
        expect(historyCodes()).toEqual(['A']);
        expect(ledger().codDollar).toBe(100);
    });

    it('ម្ចាស់គម្រោងស្តារពីធុងសំរាមក្រោយការត្រឡប់ (`restoredAt` ក្រោយ) ➜ មិនដកម្តងទៀត', async () => {
        const item: any = youngItem([['A', 10]]);
        item.barcodes[0].restoredAt = getServerNow() - 3600000;
        seed([item]);
        expect(removeReturnedZtoBarcodes([{ barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS) }])).toBe(0);
        await flush();
        expect(historyCodes()).toEqual(['A']);
    });

    it('view ក្នុងទូរស័ព្ទចាស់ (មិនទាន់ឃើញការស្តារ) ៖ Server មាន `restoredAt` ក្រោយការត្រឡប់ ➜ transaction មិនដកម្តងទៀត · លុយមិនដក', async () => {
        const item: any = youngItem([['A', 10], ['B', 5]]);
        seed([item]);
        setAt(HISTORY + '/' + ID + '/barcodes/0/restoredAt', getServerNow() - 3600000);
        expect(dataState.scanHistory[0].barcodes[0].restoredAt, 'លក្ខខណ្ឌ ៖ view ក្នុងទូរស័ព្ទមិនទាន់ឃើញការស្តារ').toBeUndefined();
        expect(removeReturnedZtoBarcodes([{ barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS) }]), 'view ចាស់ស្នើដក').toBe(1);
        await flush();
        expect(historyCodes()).toEqual(['A', 'B']);
        expect(trashItems()).toHaveLength(0);
        expect(ledger().codDollar).toBe(100);
        expect(ledger().totalCount).toBe(10);
    });

    it('ទិសផ្ទុយ ៖ Server គ្មានការស្តារ ➜ transaction ដកតាមម៉ោងត្រឡប់ពិត', async () => {
        seed([youngItem([['A', 10], ['B', 5]])]);
        expect(removeReturnedZtoBarcodes([{ barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS) }])).toBe(1);
        await flush();
        expect(historyCodes()).toEqual(['B']);
        expect(ledger().codDollar).toBe(90);
    });

    it('កុងតាក់ «បិទតាម ZTO ស្វ័យប្រវត្តិ» បិទ · នាឡិកា server មិនទុកចិត្ត ➜ មិនដក', async () => {
        seed([youngItem([['A', 10]])]);
        const back = [{ barcode: 'A', at: ztoStamp(getServerNow() - DAY_MS) }];
        appLocalStore.setItem('zoew_zto_autoclose_v1', '0');
        expect(removeReturnedZtoBarcodes(back)).toBe(0);
        appLocalStore.removeItem('zoew_zto_autoclose_v1');
        firebaseState.serverClockTrusted = false;
        expect(removeReturnedZtoBarcodes(back)).toBe(0);
        await flush();
        expect(historyCodes()).toEqual(['A']);
        expect(ledger().codDollar).toBe(100);
    });
});

const dk = (back: number) => new Date(Date.now() + 7 * 3600000 - back * DAY_MS).toISOString().slice(0, 10);
let sealedZto: any = null;
function zto(returns: Array<{ code: string; at: string }>, detail?: (code: string) => any, signs: Array<{ code: string; at: string }> = [],
    sends: Array<{ code: string; at: string }> = [], problems: Array<{ code: string; at: string; reason?: string }> = [], arrivals: Array<{ code: string; at: string }> = []) {
    process.env.ZTO_PROXY_KEY = KEY;
    process.env.ZTO_AUTHORIZATION = 'Bearer t';
    process.env.FIREBASE_PROJECT_IDS = fx.TEST_PROJECT;
    if (fn.resetCachesForTests) fn.resetCachesForTests();
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify(sealedZto));
    const token = fx.tokenForSite('777001');
    (firebaseState.fb as any).getIdTokenResult = async () => ({ token });
    const calls: Array<Record<string, string>> = [];
    vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
        const href = String(u);
        if (href.startsWith(HOST + '/')) return cleanupServerRead(getAt)(u, init);
        if (href.includes(fx.CERTS_HOST)) return new Response(JSON.stringify({ [fx.TEST_KID]: fx.TEST_CERT_PEM }), { status: 200 });
        if (href.startsWith(window.location.origin + '/.netlify/functions/zto-order-detail')) {
            const q: Record<string, string> = {};
            new URL(href).searchParams.forEach((v, k) => { q[k] = v; });
            calls.push(q);
            if (!q.list) return new Response(JSON.stringify(detail ? detail(q.barcode) : { found: true, ztoClosed: false }), { status: 200 });
            const h: Record<string, string> = {};
            Object.entries((init && init.headers) || {}).forEach(([k, v]) => { h[k.toLowerCase()] = String(v); });
            const r = await fn.handler({ httpMethod: 'GET', headers: h, queryStringParameters: q });
            return new Response(r.body, { status: r.statusCode });
        }
        const b = JSON.parse(String(init.body));
        const c = b.condition;
        if (c.scanTypeCode === '05' && (globalThis as any).__signFail) return new Response('{}', { status: 502 });
        const rows = c.scanTypeCode === '-710' ? returns.filter((r) => r.at >= c.scanStartTime && r.at <= c.scanEndTime).map((r) => ({ scanBillCode: r.code,
            consigneeMobile: '855977000111', scanTypeCode: '-710', scanTypeDesc: 'ត្រឡប់ការស្កេន', scanTime: r.at, scanSite: 'S', agentAmount: 0, fcAmount: 0 }))
            : (c.scanTypeCode === '05' ? signs.filter((r) => r.at >= c.scanStartTime && r.at <= c.scanEndTime).map((r) => ({ scanBillCode: r.code,
                consigneeMobile: '855977000111', scanTypeCode: '05', scanTime: r.at, scanSite: 'S', agentAmount: 0, fcAmount: 0 }))
            : (c.scanTypeCode === '02' ? sends.filter((r) => r.at >= c.scanStartTime && r.at <= c.scanEndTime).map((r) => ({ scanBillCode: r.code,
                consigneeMobile: '855977000111', scanTypeCode: '02', scanTime: r.at, scanSite: 'S', agentAmount: 0, fcAmount: 0 }))
            : (c.scanTypeCode === '30' ? problems.filter((r) => r.at >= c.scanStartTime && r.at <= c.scanEndTime).map((r) => ({ scanBillCode: r.code,
                consigneeMobile: '855977000111', scanTypeCode: '30', scanTime: r.at, scanSite: 'S', agentAmount: 0, fcAmount: 0,
                problemReason: r.reason || 'ទីតាំងមិនត្រឹមត្រូវ' }))
            : arrivals.filter((r) => r.at >= c.scanStartTime && r.at <= c.scanEndTime).map((r) => ({ scanBillCode: r.code,
                consigneeMobile: '855977000111', scanTypeCode: '03', scanTime: r.at, scanSite: 'S', agentAmount: 0, fcAmount: 0 })))));
        return new Response(JSON.stringify({ success: true, error: null,
            data: { pageNum: b.pageNum, pages: rows.length ? 1 : 0, total: rows.length, result: rows } }), { status: 200 });
    }));
    return calls;
}
function setRange(from: string, to: string) {
    for (const [name, value] of [['ztoListSyncFrom', from], ['ztoListSyncTo', to]] as const) {
        const input = document.createElement('input');
        input.value = value;
        refTo(name)(input);
    }
}

describe('↩️ ទ្វារដែល App ដឹងថាកញ្ចប់ត្រឡប់', () => {
    beforeEach(async () => {
        sealedZto = await sealLookupHeader({ enabled: true, fastMode: true, headerName: 'X-Zoe-Proxy-Key',
            url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }, KEY);
    });
    afterEach(() => {
        securityState.lookupSecretKey = null;
        refTo('ztoListSyncFrom')(null);
        refTo('ztoListSyncTo')(null);
        delete process.env.ZTO_PROXY_KEY;
        delete process.env.ZTO_AUTHORIZATION;
        delete process.env.FIREBASE_PROJECT_IDS;
    });

    it('ទាញបញ្ជី (Cookie) ៖ កញ្ចប់បើកក្នុង ZoeW ដែលសាខាស្កេនត្រឡប់ ➜ ធុងសំរាម «ត្រឡប់» · ដកលុយ', async () => {
        seed([youngItem([['ZTRET0000001', 10], ['ZTKEEP000001', 5]])]);
        zto([{ code: 'ZTRET0000001', at: ztoStamp(getServerNow() - 3600000) }]);
        setRange(dk(3), dk(0));
        await runZtoListSyncPreview();
        await flush();
        expect(historyCodes()).toEqual(['ZTKEEP000001']);
        expect(trashItems().map((t: any) => [t.trashReason, t.barcodes.map((b: any) => b.code)])).toEqual([['returned', ['ZTRET0000001']]]);
        expect(ledger().codDollar).toBe(90);
    });

    it('ទាញបញ្ជី (Cookie) ៖ អានបញ្ជីចុះហត្ថលេខាមិនបាន ➜ មិនដកជាត្រឡប់ (ហត្ថលេខាឈ្នះ · មិនដឹងថាចុះហត្ថលេខាឬអត់) · ប្រអប់មិនប្រាប់ថានឹងដក', async () => {
        seed([youngItem([['ZTRET0000001', 10], ['ZTKEEP000001', 5]])]);
        zto([{ code: 'ZTRET0000001', at: ztoStamp(getServerNow() - 3600000) }]);
        (globalThis as any).__signFail = true;
        try {
            setRange(dk(3), dk(0));
            await runZtoListSyncPreview();
            await flush();
        } finally {
            delete (globalThis as any).__signFail;
        }
        expect(ztoState.ztoListSyncResult && ztoState.ztoListSyncResult.signedState, 'លក្ខខណ្ឌ ៖ បញ្ជីចុះហត្ថលេខាមិនបាន').not.toBe('ok');
        expect(historyCodes()).toEqual(['ZTRET0000001', 'ZTKEEP000001']);
        expect(trashItems()).toHaveLength(0);
        expect(ledger().codDollar).toBe(100);
        const returnedGroup = (ztoState.ztoListPreview as any).groups.flatMap((g: any) => g.rows || []).filter((r: any) => r.removeInZoew);
        expect(returnedGroup, 'ប្រអប់មិនប្រាប់ «🗑️ ដក» ពេលមិនដក').toHaveLength(0);
    });

    it('ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ អានបញ្ជីត្រឡប់ ➜ ដក · ≤ ម្តងក្នុងមួយម៉ោង', async () => {
        seed([youngItem([['ZTRET0000001', 10], ['ZTKEEP000001', 5]])]);
        const calls = zto([{ code: 'ZTRET0000001', at: ztoStamp(getServerNow() - 3600000) }]);
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        expect(historyCodes()).toEqual(['ZTKEEP000001']);
        expect(ledger().codDollar).toBe(90);
        expect(calls.filter((q) => q.returned === '1')).toHaveLength(1);
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        expect(calls.filter((q) => q.returned === '1'), 'ម្តងក្នុងមួយម៉ោង').toHaveLength(1);
    });

    it('📍 ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ «ទីតាំងមិនត្រឹមត្រូវ» ➜ បញ្ជូនចេញ 02 ➜ «ខុសទីតាំង» · 02 តែម្យ៉ាង ➜ «បញ្ជូនចេញ» ស្តារបាន · ដកលុយ · ត្រឡប់ + បញ្ជូនចេញ ➜ «ត្រឡប់»', async () => {
        seed([youngItem([['ZTMIS0000001', 10]], 'id_mis'), youngItem([['ZTRET0000001', 5]], 'id_ret'), youngItem([['ZTKEEP000001', 5]], 'id_keep'),
            youngItem([['ZTMIX0000001', 1], ['ZTMIX0000002', 1]], 'id_mix'), youngItem([['ZTSENT000001', 3]], 'id_sent')]);
        const at = ztoStamp(getServerNow() - 3600000);
        const calls = zto([{ code: 'ZTRET0000001', at }, { code: 'ZTMIX0000002', at }], undefined, [],
            [{ code: 'ZTMIS0000001', at }, { code: 'ZTRET0000001', at }, { code: 'ZTMIX0000001', at }, { code: 'ZTSENT000001', at }],
            [{ code: 'ZTMIS0000001', at }, { code: 'ZTSENT000001', at, reason: 'ទាក់ទងអតិថិជនមិនបាន' }]);
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        expect(historyCodes('id_keep')).toEqual(['ZTKEEP000001']);
        expect(['id_mis', 'id_ret', 'id_mix', 'id_sent'].map((id) => historyCodes(id))).toEqual([[], [], [], []]);
        expect(ledger().codDollar, 'លុយដក ១០ + ៥ + ២ + ៣').toBe(80);
        expect(calls.filter((q) => q.sent === '1')).toHaveLength(1);
        expect(calls.filter((q) => q.problem === '1')).toHaveLength(1);
        const labels = buildTrashGroups(trashItems()).flatMap((g: any) => g.codes.map((code: string) => code + ':' + g.reason)).sort();
        expect(labels, 'ជួរតែមួយមានទាំងត្រឡប់ និងខុសទីតាំង ➜ «ត្រឡប់» (ព្រំដែនទទួលស្គាល់)')
            .toEqual(['ZTMIS0000001:misplaced', 'ZTMIX0000001:returned', 'ZTMIX0000002:returned', 'ZTRET0000001:returned', 'ZTSENT000001:sent']);
        expect(trashItems().every((t: any) => t.trashReason === 'returned')).toBe(true);
        const sent = trashItems().find((t: any) => t.barcodes[0].code === 'ZTSENT000001');
        expect(trashRestoreBlockOf(sent), '📤 បញ្ជូនចេញ (មិនមែន -710) ➜ ស្តារបាន').toBe('');
        expect(trashRestoreBlockOf(trashItems().find((t: any) => t.barcodes[0].code === 'ZTRET0000001'))).toBe('returned');
    });

    it('ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ «ទីតាំងមិនត្រឹមត្រូវ» មុនកញ្ចប់ចូល ZoeW (វដ្តមុន) ➜ «បញ្ជូនចេញ» ស្តារបាន មិនមែន «ខុសទីតាំង»', async () => {
        const entered = getServerNow() - 3 * 3600000;
        const young = youngItem([['ZTCYCLE00001', 4]], 'id_cycle');
        seed([{ ...young, createdAt: entered, barcodes: young.barcodes.map((b: any) => ({ ...b, createdAt: entered })) }]);
        const send = ztoStamp(getServerNow() - 3600000);
        const before = ztoStamp(getServerNow() - 4 * 3600000);
        const calls = zto([], undefined, [], [{ code: 'ZTCYCLE00001', at: send }], [{ code: 'ZTCYCLE00001', at: before }]);
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        expect(calls.filter((q) => q.problem === '1'), 'លក្ខខណ្ឌ ៖ អានស្កេនបញ្ហា').toHaveLength(1);
        await flush();
        expect(historyCodes('id_cycle')).toEqual([]);
        expect(buildTrashGroups(trashItems()).map((g: any) => g.reason)).toEqual(['sent']);
        expect(trashRestoreBlockOf(trashItems()[0])).toBe('');
    });

    it('ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ ចន្លោះបញ្ជីត្រឡប់តូច (ម្សិលមិញ ➜ ថ្ងៃនេះ) តែ «ទីតាំងមិនត្រឹមត្រូវ» ស្កេនមុននោះ ក្រោយកញ្ចប់ចូល ZoeW ➜ អានបញ្ជី 30 ពីថ្ងៃកញ្ចប់បើកចាស់បំផុត ➜ «ខុសទីតាំង»', async () => {
        const entered = getServerNow() - 4 * 24 * 3600000;
        const young = youngItem([['ZTLONG000001', 4]], 'id_long');
        seed([{ ...young, createdAt: entered, barcodes: young.barcodes.map((b: any) => ({ ...b, createdAt: entered })) }]);
        const send = ztoStamp(getServerNow() - 3600000);
        const wrong = ztoStamp(getServerNow() - 3 * 24 * 3600000);
        const calls = zto([], undefined, [], [{ code: 'ZTLONG000001', at: send }], [{ code: 'ZTLONG000001', at: wrong }]);
        ztoState.ztoSignedSweepOkAt = Date.now() - 60000;
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        const sent = calls.find((q) => q.sent === '1');
        const problem = calls.find((q) => q.problem === '1');
        expect(sent && sent.from, 'លក្ខខណ្ឌ ៖ ចន្លោះតូច (ម្សិលមិញ)').toBe(dk(1));
        expect(problem && problem.from, 'បញ្ជី 30 ពីថ្ងៃកញ្ចប់បើកចាស់បំផុត').toBe(dk(4));
        expect(historyCodes('id_long')).toEqual([]);
        expect(buildTrashGroups(trashItems()).map((g: any) => g.reason)).toEqual(['misplaced']);
    });

    it('ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ ZTO ចុះហត្ថលេខា + ស្កេនត្រឡប់ ➜ ហត្ថលេខាឈ្នះ ទោះបិទមិនទាន់ដល់ (លើស batch មួយជុំ) ➜ មិនដក · លុយមិនដក', async () => {
        const codes = Array.from({ length: 11 }, (_, i) => 'ZTSIGN' + String(i).padStart(6, '0'));
        const items = codes.map((code, i) => youngItem([[code, 1]], 'id_s' + String(i).padStart(2, '0')));
        seed(items);
        const at = ztoStamp(getServerNow() - 3600000);
        const last = codes[codes.length - 1];
        const calls = zto([{ code: last, at }], undefined, codes.map((code) => ({ code, at })));
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        expect(calls.filter((q) => q.returned === '1'), 'លក្ខខណ្ឌ ៖ ទាញបញ្ជីត្រឡប់ក្នុងជុំនេះ').toHaveLength(1);
        expect(historyCodes('id_s10'), 'barcode ទី ១១ នៅបើក (ជុំក្រោយបិទតាមហត្ថលេខា)').toEqual([last]);
        expect(trashItems().filter((t: any) => t.trashReason === 'returned')).toHaveLength(0);
        expect(ledger().codDollar).toBe(100);
        expect(ledger().totalCount).toBe(10);
    });

    it('ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ អានបញ្ជីចុះហត្ថលេខាមិនបាន ➜ មិនដកជាត្រឡប់ជុំនោះ (មិនដឹងថាចុះហត្ថលេខាឬអត់)', async () => {
        seed([youngItem([['ZTRET0000001', 10]])]);
        const calls = zto([{ code: 'ZTRET0000001', at: ztoStamp(getServerNow() - 3600000) }]);
        const real = (globalThis.fetch as any);
        vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
            const q = new URL(String(u), window.location.origin).searchParams;
            if (q.get('list') && q.get('signed')) return new Response(JSON.stringify({ error: 'boom', code: 'ZTO_UPSTREAM_ERROR' }), { status: 502 });
            return real(u, init);
        }));
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        expect(historyCodes()).toEqual(['ZTRET0000001']);
        expect(ledger().codDollar).toBe(100);
        expect(calls.filter((q) => q.returned === '1')).toHaveLength(0);
    });

    it('ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ ចាកចេញ · ប្តូរហាង · ប្តូរ Config (`clearZtoPickupStatusStore()`) ➜ វគ្គថ្មីអានបញ្ជីត្រឡប់ភ្លាម (មិនរង់ចាំ ១ ម៉ោងរបស់វគ្គមុន)', async () => {
        seed([youngItem([['ZTKEEP000001', 5]])]);
        const calls = zto([]);
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        expect(calls.filter((q) => q.returned === '1'), 'លក្ខខណ្ឌ ៖ វគ្គមុនអានរួច').toHaveLength(1);
        clearZtoPickupStatusStore();
    ztoReturnedEvidence.clear();
    ztoFinalFailedAt.clear();
        seed([youngItem([['ZTRET0000001', 10]])]);
        const next = zto([{ code: 'ZTRET0000001', at: ztoStamp(getServerNow() - 3600000) }]);
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        expect(next.filter((q) => q.returned === '1')).toHaveLength(1);
        expect(trashItems().map((t: any) => t.trashReason)).toEqual(['returned']);
        expect(ledger().codDollar).toBe(90);
    });

    it('ពិនិត្យនៅខាងក្រោយ ៖ ចម្លើយ `ztoClosed: true` + `ztoReturnedAt` ➜ មិនដកជាត្រឡប់ · លុយមិនដក', async () => {
        seed([youngItem([['ZTRET0000001', 10]])]);
        zto([], () => ({ found: true, ztoClosed: true, ztoReturnedAt: ztoStamp(getServerNow() - 3600000) }));
        ztoState.ztoReturnedSweepAt = Date.now();
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        expect(trashItems()).toHaveLength(0);
        expect(ledger().codDollar).toBe(100);
    });

    it('ពិនិត្យនៅខាងក្រោយ ៖ ចម្លើយ Barcode មួយមាន `ztoReturnedAt` (Palm status=1) ➜ ដក', async () => {
        seed([youngItem([['ZTRET0000001', 10], ['ZTKEEP000001', 5]])]);
        zto([], (code) => (code === 'ZTRET0000001'
            ? { found: true, ztoClosed: false, ztoReturnedAt: ztoStamp(getServerNow() - 3600000) }
            : { found: true, ztoClosed: false }));
        ztoState.ztoReturnedSweepAt = Date.now();
        await runZtoStatusSweep(true, dataState.scanHistory, []);
        await flush();
        expect(historyCodes()).toEqual(['ZTKEEP000001']);
        expect(ledger().codDollar).toBe(90);
    });

    /** A1087 ៖ ZTO ត្រឡប់ **មុន** កញ្ចប់ចូល ZoeW ហើយផ្ញើចេញ **ក្រោយ** ➜ ពីមុន App ឃើញតែម៉ោងត្រឡប់ ➜ កញ្ចប់នៅបើកដល់ច្បាប់ ៧ ថ្ងៃ។ */
    describe('A1087 ៖ ត្រឡប់មុនចូល ZoeW ហើយផ្ញើចេញក្រោយ', () => {
        const CODE = 'ZTBACK000001', hours = (n: number) => ztoStamp(getServerNow() - n * 3600000);
        const entered = () => {
            const at = getServerNow() - 3 * 3600000, young = youngItem([[CODE, 10]]);
            seed([{ ...young, createdAt: at, barcodes: young.barcodes.map((b: any) => ({ ...b, createdAt: at })) }]);
        };
        const gone = () => {
            expect(historyCodes()).toEqual([]);
            expect(trashItems().map((t: any) => [t.trashReason, t.barcodes.map((b: any) => b.code)])).toEqual([['returned', [CODE]]]);
            expect([ledger().codDollar, ledger().totalCount]).toEqual([90, 9]);
            expect(buildTrashGroups(trashItems()).map((g: any) => g.reason)).toEqual(['sent']);
            expect(ztoReturnedEvidence.get(CODE)?.kind).toBe('sent');
        };

        it('Palm status=1 ៖ `ztoLeftAt` ក្រោយ `ztoReturnedAt` ➜ ធុងសំរាម · លុយដកម្តង', async () => {
            entered();
            zto([], () => ({ found: true, ztoClosed: false, ztoReturnedAt: hours(4), ztoLeftAt: hours(1) }));
            ztoState.ztoReturnedSweepAt = Date.now();
            await runZtoStatusSweep(true, dataState.scanHistory, []);
            await flush();
            gone();
        });

        it('Cookie ៖ បញ្ជី -710 និង 02 នៃលេខដដែល ➜ ធុងសំរាម · លុយដកម្តង', async () => {
            entered();
            zto([{ code: CODE, at: hours(4) }], undefined, [], [{ code: CODE, at: hours(1) }]);
            await runZtoStatusSweep(true, dataState.scanHistory, []);
            await flush();
            gone();
        });

        it('Cookie ទិសផ្ទុយ ៖ ផ្ញើចេញមុនចូល ZoeW ➜ នៅបើក · មិនហៅ ZTO បន្ថែម', async () => {
            entered();
            const calls = zto([{ code: CODE, at: hours(4) }], undefined, [], [{ code: CODE, at: hours(3.5) }]);
            await runZtoStatusSweep(true, dataState.scanHistory, []);
            await flush();
            expect(historyCodes()).toEqual([CODE]);
            expect(ledger().codDollar).toBe(100);
            expect(calls.filter((q) => q.sent === '1')).toHaveLength(1);
            expect(calls.filter((q) => q.problem === '1')).toHaveLength(0);
        });

        it('Cookie ទិសផ្ទុយ ៖ មកដល់ម្តងទៀតក្រោយផ្ញើចេញ ➜ នៅបើក (កញ្ចប់នៅសាខា)', async () => {
            entered();
            zto([{ code: CODE, at: hours(4) }], undefined, [], [{ code: CODE, at: hours(1) }], [], [{ code: CODE, at: hours(0.5) }]);
            await runZtoStatusSweep(true, dataState.scanHistory, []);
            await flush();
            expect(historyCodes()).toEqual([CODE]);
            expect(ledger().codDollar).toBe(100);
        });

        it('Cookie ៖ បញ្ជីមកដល់អានមិនបាន ➜ រង់ចាំ (មិនដក)', async () => {
            entered();
            zto([{ code: CODE, at: hours(4) }], undefined, [], [{ code: CODE, at: hours(1) }]);
            const real = globalThis.fetch as any;
            vi.stubGlobal('fetch', vi.fn(async (u: any, init: any) => {
                const q = new URL(String(u), window.location.origin).searchParams;
                const plain = q.get('list') && !['signed', 'returned', 'sent', 'problem', 'withSigned'].some((name) => q.get(name));
                return plain ? new Response(JSON.stringify({ error: 'boom', code: 'ZTO_UPSTREAM_ERROR' }), { status: 502 }) : real(u, init);
            }));
            await runZtoStatusSweep(true, dataState.scanHistory, []);
            await flush();
            expect(historyCodes()).toEqual([CODE]);
            expect(ledger().codDollar).toBe(100);
        });

        it.each([['គ្មានការផ្ញើចេញ', undefined], ['ផ្ញើចេញក៏មុនចូល ZoeW', 3.5], ['ម៉ោងផ្ញើចេញខូច', NaN]])('ទិសផ្ទុយ ៖ %s ➜ នៅបើក (វដ្តមុន) · លុយមិនប៉ះ', async (_name, sentAgo) => {
            entered();
            const ztoLeftAt = sentAgo === undefined ? undefined : Number.isNaN(sentAgo) ? 'x' : hours(sentAgo as number);
            zto([], () => ({ found: true, ztoClosed: false, ztoReturnedAt: hours(4), ztoLeftAt }));
            ztoState.ztoReturnedSweepAt = Date.now();
            await runZtoStatusSweep(true, dataState.scanHistory, []);
            await flush();
            expect(historyCodes()).toEqual([CODE]);
            expect(trashItems()).toHaveLength(0);
            expect(ledger().codDollar).toBe(100);
        });

        it('ត្រឡប់ **ក្រោយ** ចូល ZoeW ហើយផ្ញើចេញ ➜ «ត្រឡប់» ដដែល (មិនក្លាយជា «បញ្ជូនចេញ» · ស្តារមិនបាន)', async () => {
            entered();
            zto([], () => ({ found: true, ztoClosed: false, ztoReturnedAt: hours(2), ztoLeftAt: hours(1) }));
            ztoState.ztoReturnedSweepAt = Date.now();
            await runZtoStatusSweep(true, dataState.scanHistory, []);
            await flush();
            expect(buildTrashGroups(trashItems()).map((g: any) => g.reason)).toEqual(['returned']);
            expect(trashRestoreBlockOf(trashItems()[0])).toBe('returned');
            expect(ledger().codDollar).toBe(90);
        });

        it('ជួរកំពុងរវល់ពេលដឹង ➜ នៅជំពាក់ ហើយសាកម្តងទៀត (ម៉ោងផ្ញើចេញក៏រាប់)', async () => {
            entered();
            cleanupInFlight.add(ID);
            expect(removeReturnedZtoBarcodes([{ barcode: CODE, at: hours(4), leftAt: hours(1) }])).toBe(1);
            await flush();
            expect(historyCodes()).toEqual([CODE]);
            expect([...ztoReturnsOwed.keys()]).toEqual([CODE]);
            cleanupInFlight.delete(ID);
        });
    });
});

describe('↩️ ប្រអប់បញ្ជី ZTO ៖ កញ្ចប់ត្រឡប់ដែលនៅបើកក្នុង ZoeW ប្រាប់ការពិត', () => {
    const notes = (row: any) => ztoListGroupModel('t', [{ barcode: 'R1', phone: '012', at: '2026-10-17 08:00:00', returnedAt: '2026-10-17 09:00:00', ...row }], 'x').rows[0].notes;
    it('ដក ➜ 🗑️ · កុងតាក់បិទ ➜ 📌 កុងតាក់ · បញ្ជីចុះហត្ថលេខាមិនគ្រប់ ➜ 📌 មិនទាន់ដក (មិនមែន «កុងតាក់បិទ»)', () => {
        expect(notes({ openInZoew: true, removeInZoew: true, removeHeld: '' }).join(' ')).toContain('🗑️');
        const off = notes({ openInZoew: true, removeInZoew: false, removeHeld: 'switch' }).join(' ');
        expect(off).toContain('«បិទតាម ZTO ស្វ័យប្រវត្តិ» បិទ');
        const held = notes({ openInZoew: true, removeInZoew: false, removeHeld: 'signed' }).join(' ');
        expect(held).toContain('អានបញ្ជីចុះហត្ថលេខាមិនគ្រប់');
        expect(held).not.toContain('«បិទតាម ZTO ស្វ័យប្រវត្តិ» បិទ');
        expect(notes({ openInZoew: false, removeInZoew: false, removeHeld: '' }).join(' ')).not.toContain('📌');
    });

    it('🗑️ ឈ្មោះធុងសំរាមតាមប្រភេទ ៖ ត្រឡប់ -710 · ខុសទីតាំង · បញ្ជូនចេញ · បញ្ជូនចេញមិនទាន់ពិនិត្យស្កេនបញ្ហា ➜ «ត្រឡប់»', () => {
        const bin = (row: any) => notes({ openInZoew: true, removeInZoew: true, removeHeld: '', ...row }).join(' ');
        expect(bin({})).toContain('ធុងសំរាម «ត្រឡប់»');
        expect(bin({ misplaced: true })).toContain('ធុងសំរាម «ខុសទីតាំង»');
        expect(bin({ sentOut: true })).toContain('ធុងសំរាម «បញ្ជូនចេញ»');
        expect(bin({ sentOut: true, sentUnverified: true })).toContain('ធុងសំរាម «ត្រឡប់»');
    });
});

describe('↩️ ធុងសំរាម «ត្រឡប់» ៖ ច្បាប់ ៨ ថ្ងៃ និង ZTO ស្កេនត្រឡប់ ជាថ្នាក់តែមួយ', () => {
    const DEL_AT = () => getServerNow() - CLEANUP_KEY_SWEEP_GRACE_MS - 60000;
    function returnedTrash(id: string) {
        return { id, phone: '012', scanDate: DAY, time: '08:00:00 (' + DAY + ')', createdAt: NOW_AGE(), count: 1, cod: 10, dod: 0, price: 10,
            isClosed: false, isFromDeletion: false, trashReason: 'returned', deletedAt: DEL_AT(), barcode: 'R1',
            barcodes: [{ ...barcode('R1', 10, NOW_AGE()), isDeducted: false }] };
    }

    it('ច្បាប់ ៨ ថ្ងៃ (គ្មាន `codes`) ៖ `returned` ដដែល ➜ ស្លាក «ត្រឡប់» · លុយ និងចំនួនកញ្ចប់ដក', async () => {
        const old: any = youngItem([['A', 10]]);
        const at = getServerNow() - 8 * DAY_MS;
        old.createdAt = at;
        old.barcodes[0].createdAt = at;
        seed([old]);
        await claimAndCleanupItem(ID, 'abandon');
        await flush();
        const trash = getAt(TRASH + '/' + ID);
        expect(trash.trashReason).toBe('returned');
        expect((TRASH_REASON_META as any)[trashReasonOf(trash)].label).toBe('ត្រឡប់');
        expect(ledger().codDollar).toBe(90);
        expect(ledger().totalCount).toBe(9);
    });

    it('តម្លៃតែមួយ `returned` ៖ ស្លាក «ត្រឡប់» · ២ ថ្ងៃ · គ្មាន `expired` ក្នុង App និង rules (ម្ចាស់គម្រោង ៖ «កែអោយស្អាត»)', () => {
        expect(Object.keys(TRASH_REASON_META).sort()).toEqual(['delete', 'misplaced', 'pickup', 'remove', 'returned', 'sent']);
        expect(trashReasonOf({ trashReason: 'misplaced' })).toBe('remove');
        expect(trashReasonOf({ trashReason: 'sent' })).toBe('remove');
        expect(trashRetentionMs({ trashReason: 'returned' })).toBe(RETURNED_TRASH_RETENTION_MS);
        const rules = JSON.parse(readFileSync(path.join(__dirname, '../../../../ZoeW', '..', 'firebase-database.rules.json'), 'utf8'));
        const check = rules.rules.zoew_recently_deleted_cod_dod.$itemId.trashReason['.validate'];
        expect(check).toContain("'returned'");
        expect(check).not.toContain("'expired'");
        expect(check).not.toContain("'misplaced'");
        expect(check).not.toContain("'sent'");
    });

    it('sweep កូនសោ ledger ៖ ធុងសំរាម «ត្រឡប់» ដែល flag មិនទាន់ flip ➜ flip', async () => {
        seed([]);
        const item = returnedTrash('id_r');
        setAt(TRASH + '/id_r', item);
        dataState.deletedItems = [clone(item)];
        dataState.dailyRevenueData = { [DAY]: { codDollar: 90, dodDollar: 0, totalCount: 9, ded: { id_r: { at: item.deletedAt, cod: 10, dod: 0, count: 1 } } } };
        runCleanupLedgerKeySweep();
        await flush();
        expect(getAt(TRASH + '/id_r').barcodes[0].isDeducted).toBe(true);
    });

    it('ស្តារ ៖ ធុងសំរាម «ត្រឡប់» ដែលមានកូនសោ ledger ➜ បូកវិញតាមកូនសោ', async () => {
        seed([]);
        const item = returnedTrash('id_r');
        dataState.dailyRevenueData = { [DAY]: { codDollar: 90, dodDollar: 0, totalCount: 9, ded: { id_r: { at: item.deletedAt, cod: 10, dod: 0, count: 1 } } } };
        const deltas: any[] = [];
        const proof = { at: item.deletedAt, cod: 10, dod: 0, count: 1 };
        setAt(DAILY + '/' + DAY + '/ded/id_r', proof);
        setAt(MONTHLY + '/' + MONTH + '/ded/id_r', proof);
        expect(await restoreLedgerKeyFor({ ...item, modern: true } as any, 'id_r', deltas)).toEqual([
            { path: DAILY + '/' + DAY + '/ded/id_r', value: { ...proof, back: true } },
            { path: MONTHLY + '/' + MONTH + '/ded/id_r', value: { ...proof, back: true } }
        ]);
        expect(deltas).toEqual(['daily', 'monthly'].map(bucket => ({ scanDate: DAY, bucket, cod: 10, dod: 0, count: 1 })));
    });

    it.each(['daily', 'monthly'])('ស្តារ ៖ ខ្វះភស្តុតាង server %s ទោះ listener មាន ➜ HOLD មិនបូកប្រាក់', async (missing) => {
        seed([]);
        const item = returnedTrash('id_r');
        const proof = { at: item.deletedAt, cod: 10, dod: 0, count: 1 };
        dataState.dailyRevenueData = { [DAY]: { ded: { id_r: proof } } };
        dataState.monthlyRevenueData = { [MONTH]: { ded: { id_r: proof } } };
        if (missing !== 'daily') setAt(DAILY + '/' + DAY + '/ded/id_r', proof);
        if (missing !== 'monthly') setAt(MONTHLY + '/' + MONTH + '/ded/id_r', proof);
        const before = clone(lab.store);
        const deltas: any[] = [];
        await expect(restoreLedgerKeyFor({ ...item, modern: true } as any, 'id_r', deltas)).rejects.toThrow('RESTORE_LEDGER_PROOF_REQUIRED');
        expect(deltas).toEqual([]);
        expect(lab.store).toEqual(before);
        expect(lab.tx).toEqual([]);
    });

    it('🔔 «📤 កញ្ចប់ដែលដករួច» ៖ រាប់ធុងសំរាម «ត្រឡប់» · ប្រភេទផ្សេងមិនរាប់', () => {
        const now = getServerNow();
        const view = removedParcelsView([
            { ...returnedTrash('id_r'), deletedAt: now - 3600000 },
            { id: 'id_p', phone: '014', trashReason: 'pickup', isFromDeletion: true, deletedAt: now, barcodes: [{ code: 'P1' }] },
            { id: 'id_d', phone: '015', trashReason: 'remove', isFromDeletion: false, deletedAt: now, barcodes: [{ code: 'D1' }] }
        ], now, false, []);
        expect(view.packages).toBe(1);
        expect(view.rows.map((r: any) => r.key)).toEqual(['id_r']);
        expect(trashRetentionMs({ trashReason: 'returned' })).toBe(RETURNED_TRASH_RETENTION_MS);
    });
});

// Deep audit ៩ ៖ the 8-day rule usually removes a ripe parcel (trash «ត្រឡប់», money deducted) before staff return-scan it in ZTO.
// The hourly Cookie return read saw the `-710` but noted evidence only for open barcodes in history ➜ the trash copy never got
// `ztoReturnedAt` / 🔒, a restore added the money back and the parcel came back open (deducted again on day 8). Return evidence is
// noted for `returned` trash copies too (same timing basis · signed wins) ➜ 🔒 and the restore is refused.
function oldItem(code: string, cod: number, id: string, ageMs: number) {
    const at = getServerNow() - ageMs;
    const b = barcode(code, cod, at);
    return { id, phone: '012', scanDate: DAY, time: b.time, createdAt: at, count: 1, cod, dod: 0, price: cod,
        isClosed: false, isCalled: false, barcode: code, barcodes: [b] };
}

describe('ច្បាប់ ៨ ថ្ងៃដកមុន ➜ បុគ្គលិកស្កេន «ត្រឡប់» ក្នុង ZTO ក្រោយ ➜ 🔒', () => {
    beforeEach(async () => {
        sealedZto = await sealLookupHeader({ enabled: true, fastMode: true, headerName: 'X-Zoe-Proxy-Key',
            url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }, KEY);
    });
    afterEach(() => {
        securityState.lookupSecretKey = null;
        delete process.env.ZTO_PROXY_KEY;
        delete process.env.ZTO_AUTHORIZATION;
        delete process.env.FIREBASE_PROJECT_IDS;
    });

    it.each([true, false])('Cookie កញ្ចប់បើកផ្សេង=%s ៖ ធាតុ «ត្រឡប់» (ថ្ងៃទី ៨) + ZTO `-710` ក្រោយការដក ➜ ការពិនិត្យខាងក្រោយបិទត្រា ztoReturnedAt/🔒 · ការស្តារត្រូវបដិសេធ · លុយមិនបូកវិញ', async (hasOpen) => {
        seed([oldItem('ZTOLD0000001', 10, 'id_old', 8 * DAY_MS + 3600000), ...(hasOpen ? [oldItem('ZTKEEP000001', 5, 'id_keep', 2 * DAY_MS)] : [])]);
        await claimAndCleanupItem('id_old', 'abandon');
        await flush();
        const trash = trashItems();
        expect(trash.map((t: any) => [t.trashReason, t.barcodes[0].code])).toEqual([['returned', 'ZTOLD0000001']]);
        expect(ledger().codDollar, 'ច្បាប់ ៨ ថ្ងៃដកលុយ').toBe(90);
        dataState.scanHistory = Object.values(getAt(HISTORY) || {}) as any[];
        dataState.deletedItems = trash.map((t: any) => clone(t));
        // staff follow 🔔 📤 «ពិនិត្យថាបានស្កេនត្រឡប់» ➜ return-scan in ZTO 10 minutes later
        const calls = zto([{ code: 'ZTOLD0000001', at: ztoStamp(getServerNow() - 600000) }], (code) => ({
            success: true, found: true, barcode: code, cached: false, verifiedForRestore: true, ztoClosed: false }));
        await runZtoStatusSweep(true, dataState.scanHistory, dataState.deletedItems);
        await flush();
        expect(calls.filter((q) => q.returned === '1').length, 'លក្ខខណ្ឌ ៖ បញ្ជី -710 ត្រូវបានអាន').toBe(1);
        await syncZtoFinalMarks();
        await flush();
        const after = getAt(TRASH + '/' + trash[0].id);
        console.info('F2 trash barcode after sweep', JSON.stringify(after.barcodes[0]), 'block', JSON.stringify(trashRestoreBlockOf(after)),
            'targets', JSON.stringify(collectZtoFinalTargets()));
        const attestation = createRestoreAttestationFixture({ get: getAt, set: setAt,
            policy: { v: 1, mode: 'cookie', scope: liveShopScope(), branch: '12345', epoch: 1 } });
        const transport = fetch;
        vi.stubGlobal('fetch', (input: any, init: any) => new URL(String(input)).pathname.endsWith('/zto-restore-proof')
            ? attestation.route(input, init) : transport(input, init));
        let restoreVerdict = 'allowed';
        try { await verifyZtoRestoreStatus(after, attestation.operation(after.id)); } catch (e: any) { restoreVerdict = String(e && e.message); }
        expect(restoreVerdict).toBe('RESTORE_ZTO_FINAL');
        expect(attestation.answers.at(-1)?.body).toMatchObject({ kind: 'deny' });
        console.info('F2 Cookie restore verification', restoreVerdict);
        dataState.deletedItems = Object.values(getAt(TRASH) || {}).map((v: any) => clone(v));
        dataState.scanHistory = Object.values(getAt(HISTORY) || {}).map((v: any) => clone(v));
        dataState.dailyRevenueData = clone(getAt(DAILY));
        dataState.monthlyRevenueData = clone(getAt(MONTHLY));
        uiState.pendingRestoreId = trash[0].id;
        await executeRestoreItem();
        await flush();
        const restored = (Object.values(getAt(HISTORY) || {}) as any[]).flatMap((it: any) => (it.barcodes || []).map((b: any) => ({ ...b, item: it.id })));
        console.info('F2 restore of a ZTO-returned parcel ➜ ledger', JSON.stringify(ledger()), 'history', JSON.stringify(restored.map((b: any) => [b.item, b.code, b.isClosed, !!b.restoredAt])),
            'toasts', JSON.stringify(uiState.toasts.map((t: any) => t.msg)));
        expect(after.barcodes[0].ztoReturnedAt, 'ZTO ស្កេនត្រឡប់រួច ➜ ត្រាលើធុងសំរាម').toBeGreaterThan(0);
        expect(trashRestoreBlockOf(after), 'guide ៖ «ធាតុដែល ZTO ស្កេនត្រឡប់រួច បង្ហាញ 🔒 ហើយមិនអាចស្តារ»').toBe('returned');
        expect(ledger().codDollar, 'ស្តារត្រូវបដិសេធ ➜ លុយមិនបូកវិញ').toBe(90);
        expect(ledger().totalCount).toBe(9);
    });
});

describe('Cookie ៖ ភស្តុតាងត្រឡប់ពេលគ្មានកញ្ចប់បើក', () => {
    beforeEach(async () => {
        sealedZto = await sealLookupHeader({ enabled: true, fastMode: true, headerName: 'X-Zoe-Proxy-Key',
            url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }, KEY);
    });
    afterEach(() => {
        securityState.lookupSecretKey = null;
        delete process.env.ZTO_PROXY_KEY;
        delete process.env.ZTO_AUTHORIZATION;
        delete process.env.FIREBASE_PROJECT_IDS;
        delete (globalThis as any).__signFail;
    });
    async function returnedTrash(age = 8 * DAY_MS + 3600000) {
        seed([oldItem('ZTGUARD00001', 10, 'id_guard', age)]);
        await claimAndCleanupItem('id_guard', 'abandon');
        await flush();
        dataState.scanHistory = Object.values(getAt(HISTORY) || {}) as any[];
        dataState.deletedItems = trashItems();
        expect(dataState.scanHistory).toEqual([]);
        expect(dataState.deletedItems).toHaveLength(1);
        return dataState.deletedItems[0];
    }
    it('គ្មានកញ្ចប់ត្រូវពិនិត្យ ➜ គ្មានសំណើ និងលុយមិនផ្លាស់ប្ដូរ', async () => {
        seed([]);
        const calls = zto([]);
        const before = clone(lab.store);
        await runZtoStatusSweep(true, [], []);
        expect(calls).toEqual([]);
        expect(lab.store).toEqual(before);
    });
    it.each(['auth', 'database', 'lookup'])('ប្ដូរ %s ក្រោយអាន signed ➜ មិនអានត្រឡប់ និងមិនសរសេរ', async (boundary) => {
        await returnedTrash();
        const calls = zto([{ code: 'ZTGUARD00001', at: ztoStamp(getServerNow() - 600000) }]);
        const originalFetch = globalThis.fetch;
        let crossed = false;
        vi.stubGlobal('fetch', vi.fn(async (...args: any[]) => {
            const result = await (originalFetch as any)(...args);
            const href = String(args[0]);
            if (!crossed && href.startsWith(window.location.origin) && new URL(href).searchParams.get('signed') === '1') {
                crossed = true;
                if (boundary === 'auth') firebaseState.authGeneration++;
                else if (boundary === 'lookup') lookupState.customerDataTableSessionGeneration++;
                else firebaseState.db = { name: 'different-test-db' } as any;
            }
            return result;
        }));
        const before = clone(lab.store);
        await runZtoStatusSweep(true);
        await flush();
        expect(crossed).toBe(true);
        expect(calls.filter(q => q.returned === '1')).toEqual([]);
        expect(lab.store).toEqual(before);
    });
    it.each(['older-than-range', 'expired-trash', 'restore-claim', 'row-operation', 'invalid-birth', 'untrusted-clock'])('%s ➜ មិនអាន មិនសន្និដ្ឋាន និងមិនប្ដូរលុយ', async (kind) => {
        const item = await returnedTrash(kind === 'older-than-range' ? 31 * DAY_MS : undefined);
        if (kind === 'expired-trash') item.deletedAt = getServerNow() - RETURNED_TRASH_RETENTION_MS - 1;
        if (kind === 'restore-claim') item.restoreClaim = 'another-device';
        if (kind === 'row-operation') item.scanPending = { token: 'another-operation' };
        if (kind === 'invalid-birth') { item.createdAt = 0; item.barcodes[0].createdAt = 0; }
        if (kind === 'untrusted-clock') firebaseState.serverClockTrusted = false;
        const calls = zto([{ code: 'ZTGUARD00001', at: ztoStamp(getServerNow() - 600000) }]);
        const before = clone(lab.store);
        const complete = ztoState.ztoSignedCompleteServerAt;
        await runZtoStatusSweep(true);
        await flush();
        expect(calls).toEqual([]);
        expect(lab.store).toEqual(before);
        expect(ztoState.ztoSignedCompleteServerAt).toBe(complete);
    });
    it.each(['stale-return', 'signed-before-seven-days', 'failed-signed', 'partial-signed', 'mismatched-signed'])('%s ➜ មិនបិទត្រាត្រឡប់ដោយភស្តុតាងមិនគ្រប់', async (kind) => {
        const item = await returnedTrash();
        const backAt = kind === 'stale-return' ? item.createdAt - 600000 : getServerNow() - 600000;
        const signs = kind === 'signed-before-seven-days' ? [{ code: 'ZTGUARD00001', at: ztoStamp(item.createdAt + 600000) }] : [];
        const calls = zto([{ code: 'ZTGUARD00001', at: ztoStamp(backAt) }], undefined, signs);
        if (kind === 'failed-signed') (globalThis as any).__signFail = true;
        if (kind === 'partial-signed' || kind === 'mismatched-signed') {
            const originalFetch = globalThis.fetch;
            vi.stubGlobal('fetch', vi.fn(async (...args: any[]) => {
                const href = String(args[0]);
                const result = await (originalFetch as any)(...args);
                if (!href.startsWith(window.location.origin) || new URL(href).searchParams.get('signed') !== '1') return result;
                if (kind === 'partial-signed' && Number(new URL(href).searchParams.get('page')) > 1) return new Response('{}', { status: 502 });
                const body = await result.json();
                if (kind === 'partial-signed') body.pages = 2;
                else body.signedMismatch = 1;
                return new Response(JSON.stringify(body), { status: 200 });
            }));
        }
        const before = clone(lab.store);
        const complete = ztoState.ztoSignedCompleteServerAt;
        await runZtoStatusSweep(true);
        await flush();
        await syncZtoFinalMarks();
        await flush();
        expect(lab.store).toEqual(before);
        expect(ztoState.ztoSignedCompleteServerAt).toBe(complete);
        if (['failed-signed', 'partial-signed', 'mismatched-signed'].includes(kind)) expect(calls.filter(q => q.returned === '1')).toEqual([]);
        else expect(calls.filter(q => q.returned === '1')).toHaveLength(1);
        const signedReads = calls.filter(q => q.signed === '1');
        expect(signedReads.length).toBeGreaterThan(0);
        expect(signedReads[0].from <= ztoStamp(item.createdAt).slice(0, 10)).toBe(true);
    });
    it.each(['claimed', 'older', 'outside-range'].flatMap(kind => [false, true].map(other => [kind, other] as const)))('%s ស្ទួនជាមួយជីវិតផ្សេង និងកញ្ចប់ស្អាត=%s ➜ មិនបញ្ចូលភស្តុតាងតាម code', async (kind, other) => {
        const item = await returnedTrash();
        const duplicate = clone(item);
        duplicate.id = 'id_other_lifecycle';
        duplicate.createdAt -= kind === 'outside-range' ? 31 * DAY_MS : DAY_MS;
        duplicate.barcodes[0].createdAt = duplicate.createdAt;
        if (kind === 'claimed') duplicate.restoreClaim = 'other-device';
        setAt(TRASH + '/' + duplicate.id, duplicate);
        if (other) {
            const clean = clone(item);
            clean.id = 'id_unique';
            clean.barcodes[0].code = 'ZTUNIQUE0001';
            setAt(TRASH + '/' + clean.id, clean);
        }
        dataState.deletedItems = trashItems();
        const calls = zto(['ZTGUARD00001', 'ZTUNIQUE0001'].map(code => ({ code, at: ztoStamp(getServerNow() - 600000) })));
        const money = ledger();
        await runZtoStatusSweep(true);
        await flush();
        await syncZtoFinalMarks();
        await flush();
        expect(ztoReturnedEvidence.has('ZTGUARD00001')).toBe(false);
        expect(getAt(TRASH + '/' + item.id)).toEqual(item);
        expect(getAt(TRASH + '/' + duplicate.id)).toEqual(duplicate);
        expect(ledger()).toEqual(money);
        expect(calls.filter(q => q.returned === '1')).toHaveLength(other ? 1 : 0);
        if (other) expect(getAt(TRASH + '/id_unique').barcodes[0].ztoReturnedAt).toBeGreaterThan(0);
    });
    it.each([false, true])('កញ្ចប់បើកថ្មី និងធុងសំរាម code ដូចគ្នា ៖ ស្កេនក្រោយជីវិតថ្មី=%s រក្សាផ្លូវចាស់', async (fresh) => {
        const trash = await returnedTrash();
        trash.restoreClaim = 'other-device';
        setAt(TRASH + '/' + trash.id, trash);
        const open = oldItem('ZTGUARD00001', 10, 'id_new_lifecycle', DAY_MS);
        setAt(HISTORY + '/' + open.id, open);
        dataState.scanHistory = [open];
        dataState.deletedItems = [trash];
        const calls = zto([{ code: 'ZTGUARD00001', at: ztoStamp(fresh ? getServerNow() - 600000 : open.createdAt - 600000) }]);
        await runZtoStatusSweep(true);
        await flush();
        expect(calls.filter(q => q.returned === '1')).toHaveLength(1);
        expect(!!getAt(HISTORY + '/' + open.id)).toBe(!fresh);
        expect(getAt(TRASH + '/' + trash.id)).toEqual(trash);
    });
    it('ត្រឡប់តែមួយ ➜ មិនប្រកាសបញ្ជីហាងគ្រប់ និងមិនអានម្ដងទៀតមុនមួយម៉ោង', async () => {
        await returnedTrash();
        const calls = zto([]);
        const before = clone(lab.store);
        const complete = ztoState.ztoSignedCompleteServerAt;
        await runZtoStatusSweep(true);
        const readCount = calls.length;
        expect(calls.filter(q => q.returned === '1')).toHaveLength(1);
        await runZtoStatusSweep(true);
        expect(calls).toHaveLength(readCount);
        expect(ztoState.ztoSignedCompleteServerAt).toBe(complete);
        expect(lab.store).toEqual(before);
    });
});

beforeEach(() => { firebaseState.serverClockTrusted = true; firebaseState.sessionExpiryCheck = 'live'; });
