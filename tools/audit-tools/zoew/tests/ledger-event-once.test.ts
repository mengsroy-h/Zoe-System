/**
 * «ដក» និង «ស្តារ» របស់ធាតុធុងសំរាមមួយ ប៉ះលុយម្តងប៉ុណ្ណោះ ៖ ឧបករណ៍ទីពីរ · ការចុចស្ទួន · ការបន្តក្រោយបិទ App
 * ផ្ញើព្រឹត្តិការណ៍ដដែល (`trashId` · `at`) ម្តងទៀតលើកំណត់ត្រា server ដដែល ➜ «already» គ្មានការបូក/ដកទីពីរ។
 * ⛔ ករណីពិបាក ៖ ring `ops` មានព្រំដែន ➜ ក្រោយការកែ ledger ច្រើនដង token ចាស់ធ្លាក់ចេញ ហើយមានតែ `ded` ដែលបញ្ជាក់។
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { commitDailyRevenueDelta, commitLedgerEventStep, commitMonthlyRevenueDelta, ledgerTotalsOf } from '../../../../ZoeW/src/domain/ledger';

const DAY = '2026-10-05', MONTH = '2026-10', TRASH = 'trash_once', AT = 1790000000000;
const DAILY = `zoew_daily_revenue_cod_dod/${DAY}`, MONTHLY = 'zoew_monthly_revenue_cod_dod';
const AMOUNTS = { cod: 5, dod: 2, count: 1 };
let store: Record<string, any>;
const clone = (value: any) => (value === undefined || value === null ? null : JSON.parse(JSON.stringify(value)));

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
const step = (bucket: string, mode: string, trash = TRASH) => commitLedgerEventStep(bucket, DAY, trash, AT, mode, AMOUNTS, null) as Promise<any>;
async function evictTokens(bucket: string) {
    for (let i = 0; i < 80; i++) {
        if (bucket === 'daily') await commitDailyRevenueDelta(DAY, 1, 0, 1, { cod: 0, dod: 0, count: 0 }, true);
        else await commitMonthlyRevenueDelta(MONTH, 1, 0, 1, { cod: 0, dod: 0, count: 0 }, true);
    }
}

describe.each(['daily', 'monthly'])('ledger %s ៖ ព្រឹត្តិការណ៍ដដែលប៉ះលុយម្តង', (bucket) => {
    it.each([false, true])('ដក ២ ដង · ស្តារ ២ ដង ➜ សរុបដើមវិញ (token ចាស់ធ្លាក់ចេញពី ring ៖ %s)', async (evicted) => {
        const start = totals(bucket);
        expect((await step(bucket, 'deduct')).state).toBe('applied');
        const deducted = totals(bucket);
        expect(deducted).toEqual({ cod: start.cod - 5, dod: start.dod - 2, count: start.count - 1 });
        if (evicted) await evictTokens(bucket);
        let expected = totals(bucket);
        expect((await step(bucket, 'deduct')).state, 'ដកម្តងទៀត').toBe('already');
        expect(totals(bucket)).toEqual(expected);

        expect((await step(bucket, 'undo')).state).toBe('applied');
        expected = { cod: expected.cod + 5, dod: expected.dod + 2, count: expected.count + 1 };
        expect(totals(bucket)).toEqual(expected);
        if (evicted) { await evictTokens(bucket); expected = totals(bucket); }
        expect((await step(bucket, 'undo')).state, 'ស្តារម្តងទៀត').toBe('already');
        expect(totals(bucket)).toEqual(expected);
        expect((await step(bucket, 'deduct')).state, 'ការដកចាស់មកយឺតក្រោយស្តារ').toBe('restored');
        expect(totals(bucket)).toEqual(expected);
    });

    it('ការដកធាតុទីពីររក្សាភស្តុតាងរបស់ធាតុទីមួយ ➜ ធាតុទីមួយមិនដកម្តងទៀត ហើយស្តារបានម្តង', async () => {
        expect((await step(bucket, 'deduct')).state).toBe('applied');
        expect((await step(bucket, 'deduct', 'trash_other')).state).toBe('applied');
        await evictTokens(bucket);
        const before = totals(bucket);
        expect((await step(bucket, 'deduct')).state).toBe('already');
        expect(totals(bucket)).toEqual(before);
        expect((await step(bucket, 'undo')).state).toBe('applied');
        expect(totals(bucket)).toEqual({ cod: before.cod + 5, dod: before.dod + 2, count: before.count + 1 });
    });
});
