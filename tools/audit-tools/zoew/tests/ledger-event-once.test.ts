/**
 * «ដក» និង «ស្តារ» របស់ធាតុធុងសំរាមមួយ ប៉ះលុយម្តងប៉ុណ្ណោះ ៖ ឧបករណ៍ទីពីរ · ការចុចស្ទួន · ការបន្តក្រោយបិទ App
 * ផ្ញើព្រឹត្តិការណ៍ដដែល (`trashId` · `at`) ម្តងទៀតលើកំណត់ត្រា server ដដែល ➜ «already» គ្មានការបូក/ដកទីពីរ។
 * ការស្តារប្រើមុខងារពិតរបស់ App (`restoreLedgerKeyFor()` + `appendRestoreRevenueIncrements()`) លើថ្ងៃ និងខែជាមួយគ្នា។
 * ⛔ ករណីពិបាក ៖ ring `ops` មានព្រំដែន ➜ ក្រោយការកែ ledger ច្រើនដង token ចាស់ធ្លាក់ចេញ ហើយមានតែ `ded` ដែលបញ្ជាក់។
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { commitLedgerEventStep, ledgerOpRing, ledgerTotalsOf } from '../../../../ZoeW/src/domain/ledger';
import { appendRestoreRevenueIncrements, restoreLedgerKeyFor } from '../../../../ZoeW/src/features/restore';

const DAY = '2026-10-05', MONTH = '2026-10', TRASH = 'trash_once', AT = 1790000000000;
const DAILY = `zoew_daily_revenue_cod_dod/${DAY}`, MONTHLY = 'zoew_monthly_revenue_cod_dod';
const AMOUNTS = { cod: 5, dod: 2, count: 1 };
let store: Record<string, any>;
const clone = (value: any) => (value === undefined || value === null ? null : JSON.parse(JSON.stringify(value)));
const nodeAt = (path: string) => (path.startsWith(MONTHLY + '/') ? store[MONTHLY][path.slice(MONTHLY.length + 1)] : store[path]) ?? null;
beforeEach(() => {
    store = { [DAILY]: { codDollar: 20, dodDollar: 8, totalCount: 4 }, [MONTHLY]: { [MONTH]: { codDollar: 120, dodDollar: 48, totalCount: 24 } } };
    dataState.dailyRevenueData = { [DAY]: clone(store[DAILY]) };
    dataState.monthlyRevenueData = clone(store[MONTHLY]);
    firebaseState.authGeneration++;
    firebaseState.db = { ledgerOnce: true } as any;
    firebaseState.dbRefDailyRevenue = { path: 'zoew_daily_revenue_cod_dod' } as any;
    firebaseState.dbRefMonthlyRevenue = { path: MONTHLY } as any;
    firebaseState.fb = {
        ref: (_db: unknown, path: string) => ({ path }),
        get: async (ref: any) => ({ exists: () => nodeAt(ref.path) !== null, val: () => clone(nodeAt(ref.path)) }),
        increment: (by: number) => ({ by }),
        runTransaction: async (ref: any, update: any) => {
            const next = update(clone(store[ref.path]));
            if (next === undefined) return { committed: false, snapshot: { val: () => clone(store[ref.path]) }, txOutcome: 'not-applied' };
            store[ref.path] = clone(next);
            return { committed: true, snapshot: { val: () => clone(store[ref.path]) } };
        }
    } as any;
});

const record = (bucket: string) => (bucket === 'daily' ? store[DAILY] : store[MONTHLY][MONTH]);
const totals = (bucket: string) => { const value = ledgerTotalsOf(record(bucket)); return { cod: value.codDollar, dod: value.dodDollar, count: value.totalCount }; };
const both = () => ({ daily: totals('daily'), monthly: totals('monthly') });
const moved = (from: ReturnType<typeof both>, times: number) => Object.fromEntries(Object.entries(from).map(([bucket, value]) =>
    [bucket, { cod: value.cod + times * 5, dod: value.dod + times * 2, count: value.count + times }]));
async function deduct(trash = TRASH) {
    const states: string[] = [];
    for (const bucket of ['monthly', 'daily']) states.push((await commitLedgerEventStep(bucket, DAY, trash, AT, AMOUNTS, null)).state);
    return states;
}
/** ការសរសេរចុងក្រោយនៃការស្តារ ៖ ការបូក និងបង្កាន់ដៃចុះជាមួយគ្នា ដូច `finalizeClaimedRestore()` */
async function restore(trash = TRASH) {
    const deltas: any[] = [], updates: Record<string, any> = {};
    const row: any = { id: trash, trashReason: 'remove', deletedAt: AT, scanDate: DAY, barcodes: [{ code: 'C1', cod: 5, dod: 2, isDeducted: true }] };
    const keys = await restoreLedgerKeyFor(row, trash, deltas);
    appendRestoreRevenueIncrements(updates, deltas);
    for (const key of keys || []) updates[key.path] = key.value;
    for (const [path, value] of Object.entries(updates)) {
        const parts = path.split('/'), leaf = parts.pop() as string;
        const owner = parts.pop() === 'ded' ? (record(parts[0] === MONTHLY ? 'monthly' : 'daily').ded ||= {}) : record(path.startsWith(MONTHLY) ? 'monthly' : 'daily');
        owner[leaf] = value && typeof value.by === 'number' ? (owner[leaf] || 0) + value.by : clone(value);
    }
}
/** ការសរសេរផ្សេងៗក្រោយមក ៖ ring ប្តូរ token អស់ តែ `ded` ត្រូវបានយកតាម */
function evictTokens() {
    for (let i = 0; i < 80; i++) for (const bucket of ['daily', 'monthly']) {
        const value = record(bucket), token = 'op_m' + i.toString(16).padStart(32, '0');
        value.ops = ledgerOpRing(value, token);
        value.op = token;
    }
}

describe('ledger ថ្ងៃ និងខែ ៖ ព្រឹត្តិការណ៍ដដែលប៉ះលុយម្តង', () => {
    it.each([false, true])('ដក ២ ដង · ស្តារ ២ ដង ➜ សរុបដើមវិញ (token ចាស់ធ្លាក់ចេញពី ring ៖ %s)', async (evicted) => {
        const start = both();
        expect(await deduct()).toEqual(['applied', 'applied']);
        expect(both()).toEqual(moved(start, -1));
        if (evicted) evictTokens();
        expect(await deduct(), 'ដកម្តងទៀត').toEqual(['already', 'already']);
        expect(both()).toEqual(moved(start, -1));

        await restore();
        expect(both()).toEqual(start);
        if (evicted) evictTokens();
        await restore();
        expect(both(), 'ស្តារម្តងទៀត').toEqual(start);
        expect(await deduct(), 'ការដកចាស់មកយឺតក្រោយស្តារ').toEqual(['restored', 'restored']);
        expect(both()).toEqual(start);
    });

    it('ការដកធាតុទីពីររក្សាភស្តុតាងរបស់ធាតុទីមួយ ➜ ធាតុទីមួយមិនដកម្តងទៀត ហើយស្តារបានម្តង', async () => {
        const start = both();
        expect(await deduct()).toEqual(['applied', 'applied']);
        expect(await deduct('trash_other')).toEqual(['applied', 'applied']);
        evictTokens();
        expect(await deduct()).toEqual(['already', 'already']);
        expect(both()).toEqual(moved(start, -2));
        await restore();
        expect(both()).toEqual(moved(start, -1));
        expect(await deduct('trash_other')).toEqual(['already', 'already']);
        expect(both()).toEqual(moved(start, -1));
    });
});
