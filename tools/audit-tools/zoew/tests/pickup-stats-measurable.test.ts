// M4 (deep audit 8): «កញ្ចប់យករួច» · «អតិថិជនយក» · the pickup rate come from the daily pickup listener. While that listener is
// pending or failed (offline boot · rules refused) the screens showed the stale view as a measured number (often 0), and
// «Reset ចំនួនយករួច» picked its days from that view ➜ «nothing to reset», or only some of the days. An unmeasurable pickup
// view shows «—» on the data page and the monthly report, and Reset waits until it is fresh.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import { updateDailyScheduleStats } from '../../../../ZoeW/src/features/daily-stats';
import { applyCurrentFilter, buildMonthlyReport, monthlyReportRows, renderMonthlyReport } from '../../../../ZoeW/src/features/monthly-report';
import { renderEntryList } from '../../../../ZoeW/src/ui/entry-list';
import { resetPickupStats } from '../../../../ZoeW/src/features/pickup-reset-flow';

const NOW = Date.UTC(2026, 9, 20, 5, 0, 0);
const TODAY = getZoneDateKey(NOW, 0);
const toasts: string[] = [];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    firebaseState.serverClockTrusted = true;
    firebaseState.isDatabaseInitialized = true;
    firebaseState.serverTimeOffsetMs = 0;
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = { [TODAY]: { codDollar: 10, dodDollar: 0, totalCount: 4 } } as any;
    dataState.monthlyRevenueData = {};
    dataState.dailyPickupData = { [TODAY]: { packagesPickedUp: 3, pickedUpPhones: { '012': 2, '015': 1 }, pickedUpBarcodes: { A1: '012', A2: '012', A3: '015' } } } as any;
    uiState.currentFilterMode = 'today';
    uiState.monthlyReportMonth = TODAY.slice(0, 7);
    toasts.length = 0;
    uiState.toasts = [];
    vi.stubGlobal('confirm', vi.fn(() => false));
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
});

const toastText = () => JSON.stringify(uiState.toasts);

describe('M4 ៖ ចំនួនយករួច វាស់បានតែពេលទិដ្ឋភាព pickup ស្រស់', () => {
    it('data page summary ៖ stale pickup view ➜ «—» · fresh ➜ the numbers', () => {
        dbListenerPendingPaths.add('dailyPickup');
        updateDailyScheduleStats([], false);
        expect([viewState.dataSummary.todayClosedCount, viewState.dataSummary.todayPackagesPickedUpCount]).toEqual(['—', '—']);
        dbListenerPendingPaths.clear();
        updateDailyScheduleStats([], false);
        expect([viewState.dataSummary.todayClosedCount, viewState.dataSummary.todayPackagesPickedUpCount]).toEqual(['2', '3']);
    });

    it('monthly report ៖ stale pickup view ➜ picked · customers · rate «—» (screen and export) · fresh ➜ the numbers', () => {
        dbListenerFailedPaths.add('dailyPickup');
        renderMonthlyReport();
        const view: any = uiState.monthlyReportView;
        const tile = (label: string) => view.tiles.find((t: any) => t.label === label);
        expect([tile('កញ្ចប់យករួច').value, tile('កញ្ចប់យករួច').sub, tile('អតិថិជនយក').value]).toEqual(['—', 'អត្រាយក —', '—']);
        expect([view.rows[0].picked, view.rows[0].customers]).toEqual(['—', '—']);
        const rows = monthlyReportRows(buildMonthlyReport(TODAY.slice(0, 7)));
        expect(rows.map((r: any[]) => [r[7], r[8]])).toEqual([['—', '—'], ['—', '—']]);
        dbListenerFailedPaths.clear();
        renderMonthlyReport();
        const fresh: any = uiState.monthlyReportView;
        expect([fresh.rows[0].picked, fresh.rows[0].customers]).toEqual(['3', '2']);
    });

    it('Reset ៖ stale pickup view ➜ waits (no confirm · no write) · fresh ➜ asks', async () => {
        dbListenerPendingPaths.add('dailyPickup');
        await resetPickupStats();
        expect(confirm).not.toHaveBeenCalled();
        expect(toastText()).toContain('មិនទាន់ Sync');
        dbListenerPendingPaths.clear();
        await resetPickupStats();
        expect(confirm).toHaveBeenCalledTimes(1);
    });
});

// A948: before the first data arrived the data page said «0 · $0.00 · (0 នាក់)» beside «120» parcels scanned today, while the table below it said
// that the data is not there yet. A number that cannot be measured is «—», the same rule as the empty text of the lists.
describe('A948 ៖ ទិន្នន័យដំបូងមិនទាន់មកដល់ ➜ លេខសង្ខេប និងចំនួនក្នុងបញ្ជីបង្ហាញ «—» មិនមែន 0', () => {
    const MONEY = ['summaryCodDollar', 'summaryCodRiel', 'summaryDodDollar', 'summaryDodRiel', 'summaryTotalDollar', 'summaryTotalRiel'] as const;
    const row = (id: string, scanDate = TODAY) => ({ id, phone: '012345678', scanDate, cod: 2, dod: 1, price: 3, count: 1, createdAt: NOW, barcodes: [{ code: 'M4-' + id, cod: 2, dod: 1, isClosed: false, isDeducted: false, createdAt: NOW }] });
    const shown = () => { applyCurrentFilter(); renderEntryList(); const d = viewState.dataSummary; return { left: d.grandTotalCount, today: d.todayTotalCount, closed: d.todayClosedCount, packs: d.todayPackagesPickedUpCount, money: MONEY.map((k) => d[k]), list: viewState.historyCountText, entry: viewState.entryListCountText }; };
    const DASH = MONEY.map(() => '—');
    const ZERO = ['$0.00', '0 ៛', '$0.00', '0 ៛', '$0.00', '0 ៛'];
    const nothing = () => { dataState.scanHistory = []; dataState.dailyRevenueData = {}; dataState.dailyPickupData = {}; };

    it('មុនភ្ជាប់ listener (ទើបចូល) ➜ គ្រប់លេខ «—» ក្នុងគ្រប់តម្រង និងការស្វែងរក', () => {
        nothing();
        firebaseState.isDatabaseInitialized = false;
        for (const mode of ['today', 'yesterday', 'all']) {
            uiState.currentFilterMode = mode;
            expect([mode, shown()]).toEqual([mode, { left: '—', today: '—', closed: '—', packs: '—', money: DASH, list: '—', entry: '—' }]);
        }
        updateDailyScheduleStats([], true);
        expect(Object.values(viewState.dataSummary)).toEqual(Object.values(viewState.dataSummary).map(() => '—'));
    });

    it('⛔ លេខប្រចាំថ្ងៃមកមុន បញ្ជីមិនទាន់ ➜ «4 · 2 · 3» ពិត តែចំនួន និងទឹកប្រាក់ដែលនៅសល់ «—»', () => {
        dbListenerPendingPaths.add('history');
        expect(shown()).toEqual({ left: '—', today: '4', closed: '2', packs: '3', money: DASH, list: '—', entry: '—' });
        dbListenerPendingPaths.clear();
        dbListenerFailedPaths.add('history');
        expect(shown().money).toEqual(DASH);
    });

    it('⛔ បញ្ជីមកមុន លេខប្រចាំថ្ងៃមិនទាន់ ➜ ចំនួន និងទឹកប្រាក់ពិត · «ស្កេនតាមថ្ងៃ» «—»', () => {
        nothing();
        dataState.scanHistory = [row('a')] as any;
        dbListenerPendingPaths.add('dailyRevenue');
        dbListenerPendingPaths.add('dailyPickup');
        expect(shown()).toMatchObject({ left: '1', today: '—', closed: '—', packs: '—', list: '1', entry: '1' });
        uiState.currentFilterMode = 'all';
        expect(shown()).toMatchObject({ left: '1', today: '—', closed: '—', packs: '—' });
        expect(viewState.dataSummary.summaryTotalDollar).toBe('$3.00');
    });

    it('ទិន្នន័យមកគ្រប់ ហើយគ្មានកញ្ចប់ពិត ➜ 0 ធម្មតា', () => {
        nothing();
        for (const mode of ['today', 'yesterday', 'all']) {
            uiState.currentFilterMode = mode;
            expect([mode, shown()]).toEqual([mode, { left: '0', today: '0', closed: '0', packs: '0', money: ZERO, list: '0', entry: '0' }]);
        }
    });

    it('ភ្ជាប់ឡើងវិញ (បញ្ជីមានជួររួច តែកំពុងរង់ចាំ) ➜ លេខនៅបង្ហាញដដែល · ថ្ងៃដែលគ្មានជួរ «—»', () => {
        dataState.scanHistory = [row('a'), row('b')] as any;
        dbListenerPendingPaths.add('history');
        dbListenerPendingPaths.add('dailyRevenue');
        expect(shown()).toMatchObject({ left: '2', today: '4', list: '2', entry: '2' });
        expect(viewState.dataSummary.summaryTotalDollar).toBe('$6.00');
        uiState.currentFilterMode = 'yesterday';
        expect(shown()).toMatchObject({ left: '—', today: '—', money: DASH, list: '—', entry: '2' });
    });
});
