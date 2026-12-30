import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { addRevenueToDailyAndMonthlyRecord, alignMonthlyLedgerToDaily, correctRevenueLedgerToActual } from '../../../../ZoeW/src/domain/ledger';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((yes) => { resolve = yes; });
    return { promise, resolve };
}
const day = '2026-09-27';
const delta = { cod: 5, dod: 0, count: 1 };
const zero = { cod: 0, dod: 0, count: 0 };
let transaction: ReturnType<typeof vi.fn>;

function switchProject() {
    firebaseState.authGeneration++;
    firebaseState.db = { name: 'next' } as any;
    firebaseState.dbRefDailyRevenue = { db: firebaseState.db, path: 'daily' } as any;
    firebaseState.dbRefMonthlyRevenue = { db: firebaseState.db, path: 'monthly' } as any;
    dataState.dailyRevenueData = { [day]: { codDollar: 100, dodDollar: 0, totalCount: 10 } };
    dataState.monthlyRevenueData = { '2026-09': { codDollar: 100, dodDollar: 0, totalCount: 10 } };
}

beforeEach(() => {
    vi.useFakeTimers();
    switchProject();
    transaction = vi.fn(async () => ({ committed: false }));
    firebaseState.fb = { ref: (db: any, path: string) => ({ db, path }), runTransaction: transaction } as any;
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('Ledger ៖ សំណងយឺតមិនប៉ះគម្រោងថ្មី', () => {
    it('ការតម្រឹមថ្ងៃនិងខែយឺត ➜ មិនសរសេរគម្រោងថ្មី', async () => {
        const daily = deferred<typeof delta>();
        const running = alignMonthlyLedgerToDaily('2026-09', daily.promise, Promise.resolve(zero));
        switchProject();
        daily.resolve(delta);
        await running;
        expect(transaction).not.toHaveBeenCalled();
    });

    it('ការកែតម្រូវកំពុងរង់ចាំ ➜ មិនបង្កើត delta ថ្មីក្រោយប្ដូរគម្រោង', async () => {
        const daily = deferred<typeof delta>();
        const running = correctRevenueLedgerToActual(day, { dailyServer: daily.promise, monthlyServer: Promise.resolve(zero) }, 5, 0, 1);
        switchProject();
        daily.resolve(zero);
        await running;
        expect(transaction).not.toHaveBeenCalled();
        expect(dataState.dailyRevenueData[day].codDollar).toBe(100);
    });

    it.each([['ប្ដូរគម្រោងមុនចម្លើយ', true, 100], ['control ៖ វគ្គដដែល', false, 100]] as const)('ការសរសេរធ្លាក់ · %s ➜ ដកសតិវិញតែវគ្គដើម', async (_name, switches, want) => {
        const answer = deferred<void>();
        transaction.mockImplementation(async () => { await answer.promise; throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED', txOutcome: 'not-applied' }); });
        const applied = addRevenueToDailyAndMonthlyRecord(day, 5, 0, 1);
        expect(dataState.dailyRevenueData[day].codDollar).toBe(105);
        if (switches) switchProject();
        answer.resolve();
        await vi.advanceTimersByTimeAsync(60000);
        await Promise.all([applied.dailyServer, applied.monthlyServer].map((server) => server!.catch(() => null)));
        expect([dataState.dailyRevenueData[day].codDollar, dataState.monthlyRevenueData['2026-09'].codDollar]).toEqual([want, want]);
    });
});
