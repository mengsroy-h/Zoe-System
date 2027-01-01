/**
 * ⛔ ការកែសៀវភៅលុយ (`ledger`) ៖ លេខលើអេក្រង់ត្រូវត្រឡប់វិញពេល Server មិនទទួល · លទ្ធផលមិនដឹង ➜ «រង់ចាំ» មិនមែន «បាន»
 *    · ប្តូរ session កណ្តាលទី ➜ មិនកែបន្ត និងមិនប៉ះលេខរបស់គណនីថ្មី។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as calls from '../../../../ZoeW/src/core/app-calls';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import * as ledger from '../../../../ZoeW/src/domain/ledger';
import { memoryServer } from './helpers/memory-server';

const DAY = '2027-01-15', MONTH = '2027-01', ZERO = { cod: 0, dod: 0, count: 0 }, SALE = { cod: 1.15, dod: 0.35, count: 1 };
const DAILY = 'zoew_daily_revenue_cod_dod/' + DAY, MONTHLY = 'zoew_monthly_revenue_cod_dod/' + MONTH;
const server = memoryServer('ledger');
let told: string[];
const totals = (book: any) => [book.codDollar, book.dodDollar, book.totalCount];
const stored = () => [totals(server.at(DAILY)), totals(server.at(MONTHLY))];
const shown = () => [totals(dataState.dailyRevenueData[DAY]), totals(dataState.monthlyRevenueData[MONTH])];
const OLD = [[5, 3, 2], [5, 3, 2]], NEW = [[6.15, 3.35, 3], [6.15, 3.35, 3]];
const unknown = () => { throw Object.assign(new Error('lost answer'), { txOutcome: 'unknown' }); };
const fix = (applied: any = null) => ledger.correctRevenueLedgerToActual(DAY, applied, SALE.cod, SALE.dod, SALE.count);
const fixDay = () => ledger.correctDailyLedgerToActual(DAY, SALE.cod, SALE.dod, SALE.count, 0);

beforeEach(() => {
    server.start(); told = [];
    vi.spyOn(calls, 'tellMoneyOutcome').mockImplementation(({ kind }) => { told.push(kind); });
    vi.spyOn(calls, 'refreshCurrentHistoryView').mockImplementation(() => {});
    const book = { codDollar: 5, dodDollar: 3, totalCount: 2 };
    server.put(DAILY, book); server.put(MONTHLY, book);
    dataState.dailyRevenueData = { [DAY]: { ...book } }; dataState.monthlyRevenueData = { [MONTH]: { ...book } };
});
afterEach(() => server.stop());

describe('កែសៀវភៅលុយឲ្យត្រូវនឹងការពិត', () => {
    it('Server ទទួល ➜ ថ្ងៃ និងខែឡើងស្មើគ្នា គ្មានសេន្សលើស · ត្រូវរួច ➜ មិនសរសេរ', async () => {
        const done = await fix();
        expect([done, stored(), shown()]).toEqual([{ ok: true, stale: false, daily: SALE, monthly: SALE }, NEW, NEW]);
        const writes = server.writes.length;
        expect(await fix({ dailyServer: Promise.resolve(SALE), monthlyServer: Promise.resolve(SALE) })).toMatchObject({ ok: true });
        expect([server.writes.length, stored()]).toEqual([writes, NEW]);
    });

    it('Server បដិសេធ ➜ មិនបាន · លេខលើអេក្រង់ត្រឡប់វិញ · ប្រាប់អ្នកប្រើ', async () => {
        server.denied.add('zoew_daily_revenue_cod_dod'); server.denied.add('zoew_monthly_revenue_cod_dod');
        expect(await fix()).toMatchObject({ ok: false, stale: false, daily: ZERO, monthly: ZERO });
        expect([stored(), shown(), [...new Set(told)].sort()]).toEqual([OLD, OLD, ['daily-unsaved', 'monthly-unsaved']]);
    });

    it('ចម្លើយបាត់ ➜ «រង់ចាំ» ហើយមិនសរសេរម្តងទៀត', async () => {
        const lost = Promise.reject(Object.assign(new Error('lost'), { txOutcome: 'unknown' }));
        expect(await fix({ dailyServer: lost, monthlyServer: Promise.resolve(SALE) })).toMatchObject({ ok: false, pending: true, daily: { unknown: true } });
        expect(server.writes).toEqual([]);
        server.onWrite = unknown;
        expect(await fix()).toMatchObject({ ok: false, pending: true, daily: { ...ZERO, unknown: true }, monthly: { ...ZERO, unknown: true } });
        let tries = 0;
        server.onWrite = () => { tries++; unknown(); };
        expect(await fixDay()).toMatchObject({ ok: false, pending: true, daily: { unknown: true } });
        expect(tries).toBe(1);
        expect([server.writes, stored()]).toEqual([[], OLD]);
    });

    it('ប្តូរ session កណ្តាលទី ➜ ប្រាប់ថាចាស់ មិនកែបន្ត មិនប៉ះលេខរបស់គណនីថ្មី', async () => {
        expect(await fix({ isCurrent: () => false })).toMatchObject({ ok: false, stale: true });
        expect(server.writes).toEqual([]);
        const next = { [DAY]: { codDollar: 9, dodDollar: 9, totalCount: 9 } };
        server.onWrite = () => { server.onWrite = undefined; firebaseState.authGeneration = 2; dataState.dailyRevenueData = next; };
        expect(await fix()).toMatchObject({ ok: false, stale: true });
        expect([totals(next[DAY]), told]).toEqual([[9, 9, 9], []]);
    });
});

describe('កែតែសៀវភៅប្រចាំថ្ងៃ', () => {
    it('ពេញចំនួន ➜ បាន · ខែមិនប៉ះ', async () => {
        expect(await fixDay()).toEqual({ ok: true, stale: false, daily: SALE });
        expect(stored()).toEqual([NEW[0], OLD[1]]);
    });

    it('Server កាត់ត្រឹម 0 ➜ មិនអះអាងថាកែបានពេញ', async () => {
        const result = await ledger.correctDailyLedgerToActual(DAY, -8, 0, 0, 0);
        expect([result, stored()[0]]).toEqual([{ ok: false, stale: false, pending: false, daily: { cod: -5, dod: 0, count: 0 } }, [0, 3, 2]]);
    });

    it.each([1, 2])('ប្តូរ session នៅការសរសេរទី %i ➜ ប្រាប់ថាចាស់', async (nth) => {
        let seen = 0;
        server.onWrite = () => { if (++seen === nth) firebaseState.authGeneration = 2; };
        expect(await ledger.correctDailyLedgerToActual(DAY, -8, 0, 0, 0)).toMatchObject({ ok: false, stale: true });
        expect(seen).toBe(nth);
    });
});

describe('គ្មានកន្លែងសរសេរ', () => {
    it('សៀវភៅមិនទាន់ភ្ជាប់ ➜ លេខលើអេក្រង់ត្រឡប់វិញ គ្មានអ្វីផ្ញើ', async () => {
        firebaseState.dbRefDailyRevenue = null; firebaseState.dbRefMonthlyRevenue = null;
        const result = ledger.addRevenueToDailyAndMonthlyRecord(DAY, 1, 1, 1);
        expect([await result.dailyServer, await result.monthlyServer, shown(), server.writes]).toEqual([null, ZERO, OLD, []]);
        expect(await ledger.commitLedgerEventStep('daily', DAY, 't1', 1, SALE, null as any)).toEqual({ state: 'failed' });
    });

    it('គ្មានអ្វីត្រូវបន្ថែម ➜ មិនសរសេរ · ប្រាប់ថ្ងៃទទេ ➜ ប្រើថ្ងៃនេះ', async () => {
        const none = ledger.commitRevenueBucketDelta(DAY, 'daily', 0, 0, 0);
        expect([none.applied, await none.server, server.writes]).toEqual([ZERO, null, []]);
        const today = ledger.addRevenueToDailyAndMonthlyRecord('', SALE.cod, SALE.dod, SALE.count);
        expect([today.scanDate, await today.dailyServer, await today.monthlyServer, stored()]).toEqual([DAY, SALE, SALE, NEW]);
    });

    it('ត្រឡប់វិញលើសចំនួនដែលមាន ➜ ត្រឹម 0 មិនអវិជ្ជមាន', () => {
        const book = { codDollar: 1, dodDollar: 1, totalCount: 1 };
        ledger.revertLedgerRecordInMemory(book, { cod: 2, dod: 2, count: 2 });
        expect(totals(book)).toEqual([0, 0, 0]);
    });
});
