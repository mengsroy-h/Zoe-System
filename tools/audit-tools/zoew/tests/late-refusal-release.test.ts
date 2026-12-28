/**
 * ⛔ server មិនឆ្លើយទាន់ពេល ហើយក្រោយមកឆ្លើយ ៖
 *    «មិនបានចុះ» ➜ App ដោះការកាន់កាប់កញ្ចប់ បិទ journal ទុកកញ្ចប់ក្នុងប្រវត្តិ ហើយធ្វើម្ដងទៀតបាន · លុយមិនប៉ះ។
 *    ចម្លើយមិនច្បាស់ ➜ journal នៅ ហើយការស្តារអាន server ៖ ចុះហើយ ➜ បញ្ចប់ (កញ្ចប់មិនបាត់) · មិនចុះ ➜ បិទ។
 *    «ចុះហើយ» យឺត ➜ បញ្ចប់ការងារតែម្ដង។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptFixtureSession } from './helpers/accepted-session';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, readCleanupJournal, releaseCleanupJournalLive, resumeInterruptedCleanups } from '../../../../ZoeW/src/domain/cleanup';
import { deleteSingleItem } from '../../../../ZoeW/src/features/entry-ops';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';
import { DB_OP_TIMEOUT_MS } from '../../../../ZoeW/src/services/network';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAY = '2026-09-20';
const DAILY = 'zoew_daily_revenue_cod_dod/' + DAY;
const MONTHLY = 'zoew_monthly_revenue_cod_dod/2026-09';
const HOST = 'https://late-refusal.firebaseio.com';
const ID = 'id_late';
type Answer = 'refused' | 'not-applied' | 'unknown' | 'landed' | 'landed-unknown';
type Step = 'claim' | 'move';

let memory: ReturnType<typeof createScanMemorySdk>;
let held: null | { step: Step; settle: (answer: Answer) => Promise<void> };
let holdStep: Step | null;

const journal = () => readCleanupJournal();
const row = () => memory.get(HISTORY + '/' + ID);
const trash = () => Object.values(memory.get(TRASH) || {}) as any[];
const money = () => [memory.get(DAILY), memory.get(MONTHLY)].map((r: any) => [r.codDollar, r.totalCount]);
const toasts = () => uiState.toasts.map((t: any) => t.msg).join(' | ');
async function turns(count = 60) { for (let i = 0; i < count; i++) await vi.advanceTimersByTimeAsync(0); }

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    localStorage.clear();
    uiState.toasts = [];
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    (window as any).ZoeErrors = { capture: vi.fn() };
    vi.stubGlobal('confirm', () => true);
    held = null;
    holdStep = null;
    memory = createScanMemorySdk();
    const old = getServerNow() - ABANDON_AGE_MS - 3600000;
    const item = { id: ID, phone: '012345678', scanDate: DAY, time: '08:00:00', createdAt: old, count: 1, cod: 10, dod: 0, price: 10, isClosed: false, isCalled: false, barcode: 'LATE1',
        barcodes: [{ code: 'LATE1', time: '08:00:00', cod: 10, dod: 0, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: old }] };
    memory.put(HISTORY + '/' + ID, item);
    memory.put('zoew_restore_policy/shop', { v: 1, mode: 'local', scope: HOST, branch: '', epoch: 1 });
    memory.put(DAILY, { codDollar: 100, dodDollar: 0, totalCount: 10, op: 'op_seeddaily01', ops: { op_seeddaily01: 1 } });
    memory.put(MONTHLY, { codDollar: 100, dodDollar: 0, totalCount: 10, op: 'op_seedmonth01', ops: { op_seedmonth01: 1 } });
    const commit = memory.sdk.runTransaction;
    memory.sdk.runTransaction = ((ref: any, update: any) => {
        const step: Step | null = ref.path !== HISTORY + '/' + ID ? null : journal().length ? 'move' : 'claim';
        if (!step || held || step !== holdStep) return commit(ref, update);
        return new Promise((resolve, reject) => {
            held = { step, settle: async (answer) => {
                if (answer === 'landed-unknown') await commit(ref, update);
                if (answer === 'landed') resolve(await commit(ref, update) as any);
                else if (answer === 'refused') resolve({ committed: false, snapshot: { val: () => row(), exists: () => true } } as any);
                else reject(Object.assign(new Error('late ' + answer), answer === 'not-applied' ? { txOutcome: 'not-applied' } : {}));
                await turns();
            } };
        });
    }) as any;
    const db = { name: 'late-refusal', app: { options: { databaseURL: HOST } } };
    firebaseState.db = db as any;
    firebaseState.fb = memory.sdk as any;
    firebaseState.firebaseConfig = { databaseURL: HOST } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
    firebaseState.authGeneration++;
    acceptFixtureSession();
    Object.assign(firebaseState, { isDatabaseInitialized: true, isDatabaseConnected: true, sessionExpiryCheck: 'live', serverClockTrusted: true,
        hasEverConnectedToDatabase: true, dbListenersFailed: false, serverTimeOffsetMs: 0 });
    for (const [name, path] of Object.entries({ dbRefHistory: HISTORY, dbRefDeleted: TRASH, dbRefDailyRevenue: 'zoew_daily_revenue_cod_dod', dbRefMonthlyRevenue: 'zoew_monthly_revenue_cod_dod',
        dbRefDailyPickup: 'zoew_daily_pickup_cod_dod', dbRefDailyCollected: 'zoew_daily_collected_cod_dod' })) (firebaseState as any)[name] = memory.sdk.ref(db, path);
    dataState.scanHistory = [JSON.parse(JSON.stringify(item))];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = { [DAY]: memory.get(DAILY) };
    dataState.monthlyRevenueData = { '2026-09': memory.get(MONTHLY) };
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
});

afterEach(() => {
    firebaseState.authGeneration++;
    firebaseState.isDatabaseConnected = false;
    firebaseState.db = null;
    clearTimeout(dataState.cleanupSweepTimer); dataState.cleanupSweepTimer = null;
    for (const id of cleanupJournalLive.keys()) releaseCleanupJournalLive(id);
    cleanupInFlight.clear();
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

async function stallAt(step: Step, run: () => any) {
    holdStep = step;
    const working = run();
    await turns();
    expect(held?.step, 'server ទទួលសំណើ តែមិនទាន់ឆ្លើយ').toBe(step);
    await vi.advanceTimersByTimeAsync(DB_OP_TIMEOUT_MS + 1);
    await turns();
    return working;
}

describe('លុបកញ្ចប់ ៖ server ឆ្លើយក្រោយ App ឈប់រង់ចាំ', () => {
    it.each(['refused', 'not-applied'] as const)('ឆ្លើយ %s ➜ ដោះកញ្ចប់ · journal ទទេ · ប្រាប់ · លុបម្ដងទៀតបាន', async (answer) => {
        expect(await stallAt('move', () => deleteSingleItem(ID))).toBe('pending');
        expect(row().barcodes[0].trashClaim, 'កញ្ចប់ត្រូវបានកាន់កាប់').toBeTruthy();
        expect(journal()).toHaveLength(1);
        expect(cleanupInFlight.has(ID)).toBe(true);
        uiState.toasts = [];
        await held!.settle(answer);
        expect(row().barcodes[0].trashClaim).toBeUndefined();
        expect(journal()).toEqual([]);
        expect(trash()).toEqual([]);
        expect(cleanupInFlight.has(ID), 'សោក្នុងឧបករណ៍ដោះ').toBe(false);
        expect(toasts()).toContain('លុបមិនបានជោគជ័យ');
        expect(await deleteSingleItem(ID)).toBe('deleted');
        expect(row()).toBeNull();
        expect(trash().map((item) => [item.trashReason, item.barcodes[0].code, item.barcodes[0].isDeducted])).toEqual([['delete', 'LATE1', false]]);
        expect(money()).toEqual([[100, 10], [100, 10]]);
    });

    it.each(['unknown', 'landed-unknown'] as const)('ចម្លើយមិនច្បាស់ (%s) ➜ ការស្តារអាន server ៖ កញ្ចប់នៅកន្លែងតែមួយ មិនបាត់ មិនស្ទួន', async (answer) => {
        expect(await stallAt('move', () => deleteSingleItem(ID))).toBe('pending');
        await held!.settle(answer);
        expect((window as any).ZoeErrors.capture.mock.calls.map((call: any[]) => call[1].context)).toContain('deleteSingleItem late transaction failed');
        await resumeInterruptedCleanups();
        await turns();
        expect(trash().map((item) => [item.trashReason, item.barcodes[0].code])).toEqual(answer === 'unknown' ? [] : [['delete', 'LATE1']]);
        expect(row()?.barcodes.map((b: any) => [b.code, b.trashClaim])).toEqual(answer === 'unknown' ? [['LATE1', undefined]] : undefined);
        expect(journal()).toEqual([]);
        expect(money()).toEqual([[100, 10], [100, 10]]);
    });

    it('ចុះហើយ តែចម្លើយយឺត ➜ ចូលធុងសំរាមម្ដង · journal ទទេ · លុយមិនប៉ះ', async () => {
        expect(await stallAt('move', () => deleteSingleItem(ID))).toBe('pending');
        uiState.toasts = [];
        await held!.settle('landed');
        expect(row()).toBeNull();
        expect(trash().map((item) => item.barcodes[0].code)).toEqual(['LATE1']);
        expect(journal()).toEqual([]);
        expect(toasts()).toContain('✅ បណ្តាញត្រឡប់មកវិញ — បានលុបទៅធុងសំរាម');
        expect(money()).toEqual([[100, 10], [100, 10]]);
    });

    it('ការកាន់កាប់ចុះយឺត (App ប្រាប់ថាលុបមិនបានរួច) ➜ ដោះវិញដោយខ្លួនឯង ➜ កញ្ចប់មិនជាប់សោ', async () => {
        expect(await stallAt('claim', () => deleteSingleItem(ID))).toBe('failed');
        expect(row().barcodes[0].trashClaim).toBeUndefined();
        await held!.settle('landed');
        expect(row().barcodes[0].trashClaim, 'ការកាន់កាប់ដែលមកដល់យឺត ត្រូវដោះ').toBeUndefined();
        expect(journal()).toEqual([]);
        expect(await deleteSingleItem(ID)).toBe('deleted');
    });
});

describe('សម្អាតស្វ័យប្រវត្តិ (ផុតកំណត់) ៖ server ឆ្លើយក្រោយ App ឈប់រង់ចាំ', () => {
    it.each(['refused', 'not-applied'] as const)('ឆ្លើយ %s ➜ លុយមិនដក · ដោះកញ្ចប់ · journal ទទេ ➜ ជុំក្រោយដកតែម្ដង', async (answer) => {
        await stallAt('move', () => claimAndCleanupItem(ID, 'abandon'));
        expect(journal()).toHaveLength(1);
        await held!.settle(answer);
        expect(money()).toEqual([[100, 10], [100, 10]]);
        expect(row().barcodes[0].trashClaim).toBeUndefined();
        expect(trash()).toEqual([]);
        expect(journal()).toEqual([]);
        expect(cleanupInFlight.has(ID)).toBe(false);
        await claimAndCleanupItem(ID, 'abandon');
        await turns();
        expect(row()).toBeNull();
        expect(trash().map((item) => [item.trashReason, item.barcodes[0].isDeducted])).toEqual([['returned', true]]);
        expect(money()).toEqual([[90, 9], [90, 9]]);
        expect(journal()).toEqual([]);
    });

    it.each(['unknown', 'landed-unknown'] as const)('ចម្លើយមិនច្បាស់ (%s) ➜ ការស្តារអាន server ៖ កញ្ចប់នៅកន្លែងតែមួយ · លុយត្រូវនឹងកញ្ចប់', async (answer) => {
        await stallAt('move', () => claimAndCleanupItem(ID, 'abandon'));
        await held!.settle(answer);
        await resumeInterruptedCleanups();
        await turns();
        expect(trash().map((item) => [item.trashReason, item.barcodes[0].isDeducted])).toEqual(answer === 'unknown' ? [] : [['returned', true]]);
        expect(row() === null).toBe(answer !== 'unknown');
        expect(money()).toEqual(answer === 'unknown' ? [[100, 10], [100, 10]] : [[90, 9], [90, 9]]);
        expect(journal()).toEqual([]);
    });

    it('ចុះហើយ តែចម្លើយយឺត ➜ ធុងសំរាម «ត្រឡប់» · លុយដកតែម្ដង', async () => {
        await stallAt('move', () => claimAndCleanupItem(ID, 'abandon'));
        await held!.settle('landed');
        await turns();
        expect(row()).toBeNull();
        expect(trash().map((item) => [item.trashReason, item.barcodes[0].isDeducted])).toEqual([['returned', true]]);
        expect(money()).toEqual([[90, 9], [90, 9]]);
        expect(journal()).toEqual([]);
    });
});
