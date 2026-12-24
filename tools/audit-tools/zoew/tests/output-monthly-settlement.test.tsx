import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ prints: [] as any[] }));
vi.mock('../../../../ZoeW/src/platform/file-output', async (original) => ({
    ...(await original<Record<string, unknown>>()),
    printCurrentView: () => { h.prints.push(JSON.parse(JSON.stringify(uiState.pdfExportView))); }
}));

import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_DAILY_PICKUP, DB_LISTENER_KEY_DAILY_REVENUE, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { buildMonthlyReport, monthlyReportRows, renderMonthlyReport } from '../../../../ZoeW/src/features/monthly-report';
import { exportDataAsPDF, restoreAfterPdfExport } from '../../../../ZoeW/src/features/export';
import { PdfPrintArea } from '../../../../ZoeW/src/app/components/PdfPrintArea';
import { MonthlyReportModal } from '../../../../ZoeW/src/app/components/modals/MonthlyReportModal';
import { mount, step, unmount } from './native/react-harness';

const DAY = '2026-10-30';

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 9, 30, 9));
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    dbListenerFailedPaths.clear();
    dbListenerPendingPaths.clear();
    uiState.monthlyReportMonth = '2026-10';
    uiState.pdfExportOriginalTitle = null;
    uiState.pdfExportView = null;
    uiState.modalDisplay = {};
    uiState.modalStack = [];
    uiState.isModalOpen = false;
    dataState.scanHistory = [{ id: 'closed', phone: '012000001', scanDate: DAY, barcodes: [{ code: 'OUTPUT1', cod: 5, dod: 2, isClosed: true }] }];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = { [DAY]: { codDollar: 5, dodDollar: 2, totalCount: 1 } };
    dataState.monthlyRevenueData = { '2026-10': { codDollar: 5, dodDollar: 2, totalCount: 1 } };
    dataState.dailyPickupData = { [DAY]: { packagesPickedUp: 1, pickedUpBarcodes: { OUTPUT1: '012000001' }, pickedUpPhones: { '012000001': 1 } } };
    dataState.exchangeRateRiel = 4100;
    h.prints.length = 0;
    mount(<><MonthlyReportModal /><div id="printed"><PdfPrintArea /></div></>);
    step(() => { uiState.modalDisplay.monthlyReportModal = 'flex'; });
});

afterEach(() => {
    step(() => restoreAfterPdfExport());
    unmount();
    vi.useRealTimers();
    dbListenerFailedPaths.clear();
    dbListenerPendingPaths.clear();
});

function clickPdf() {
    const button = Array.from(document.querySelectorAll<HTMLButtonElement>('#monthlyReportModal button')).find((b) => b.textContent?.includes('PDF'))!;
    expect(button.disabled).toBe(false);
    step(() => button.click());
    expect(h.prints).toHaveLength(1);
    return h.prints[0];
}

it('PDF · screen · Excel បង្ហាញចំនួន និងប្រាក់ដែលវាស់បានដូចគ្នា', () => {
    const report = buildMonthlyReport('2026-10');
    expect(report.totals.pickupMeasurable).toBe(true);
    expect(report.totals.collectedMeasurable).toBe(true);
    expect(monthlyReportRows(report)[0]).toEqual([DAY, 1, 5, 2, 7, 0, 7, 1, 1]);
    step(() => renderMonthlyReport());
    expect(uiState.monthlyReportView.rows[0].picked).toBe('1');
    const view = clickPdf();
    expect(view.rows[0]).toEqual([DAY, '1', '$5.00', '$2.00', '$7.00', '$0.00', '7.00', '1', '1']);
    expect(view.totalRow.cells.slice(1)).toEqual(view.rows[0].slice(1));
});

function printed() {
    const cells = (tr: Element) => Array.from(tr.children).map((cell) => cell.textContent);
    const area = document.getElementById('printed')!;
    return { title: area.querySelector('h2')!.textContent, head: cells(area.querySelector('thead tr')!), body: Array.from(area.querySelectorAll('tbody tr'), cells),
        columns: Array.from(area.querySelectorAll('tr'), (tr) => Array.from(tr.children).reduce((sum, cell) => sum + (cell as HTMLTableCellElement).colSpan, 0)),
        footer: area.querySelector('.export-footer')!.textContent };
}

it('តារាងក្នុងក្រដាស PDF ស្មើទិន្នន័យ ៖ ចំណងជើង · ក្បាលតារាង · គ្រប់ជួរ · ជួរសរុប (របាយការណ៍ខែ និងប្រវត្តិ)', () => {
    const monthly = clickPdf();
    expect(monthly.rows.length).toBeGreaterThan(0);
    expect(printed()).toEqual({ title: monthly.title, head: monthly.headers, body: [...monthly.rows, monthly.totalRow.cells],
        columns: Array(monthly.rows.length + 2).fill(monthly.headers.length), footer: monthly.footer });
    step(() => restoreAfterPdfExport());
    expect(document.getElementById('printed')!.textContent).toBe('');
    uiState.currentFilterMode = 'all';
    dataState.scanHistory = [{ id: 'two', phone: '012000002', scanDate: DAY, time: '08:00:00', barcodes: [{ code: 'P1', cod: 0.1, dod: 0 }, { code: 'P2', cod: 0.2, dod: 3, locker: 'A1', isClosed: true }] }] as any;
    step(() => exportDataAsPDF());
    const history = printed();
    expect(history.head).toHaveLength(10);
    expect(history.body).toEqual([['1', '012000002', 'P1', 'N/A', '0.10', '0.00', '0.10', 'នៅសល់', DAY, '08:00:00'],
        ['2', '012000002', 'P2', 'A1', '0.20', '3.00', '3.20', 'យកហើយ', DAY, '08:00:00'], ['សរុប (2 កញ្ចប់)', '0.30', '3.00', '3.30', '']]);
    expect(history.columns).toEqual([10, 10, 10, 10]);
});

it.each(['pending', 'failed'])('pickup %s រក្សា — ក្នុង PDF រាល់ថ្ងៃ និងសរុប ដូច screen/Excel', (kind) => {
    (kind === 'pending' ? dbListenerPendingPaths : dbListenerFailedPaths).add(DB_LISTENER_KEY_DAILY_PICKUP);
    const report = buildMonthlyReport('2026-10');
    expect(report.totals.pickupMeasurable).toBe(false);
    expect(monthlyReportRows(report).map((r) => r.slice(-2))).toEqual([['—', '—'], ['—', '—']]);
    step(() => renderMonthlyReport());
    expect([uiState.monthlyReportView.rows[0].picked, uiState.monthlyReportView.rows[0].customers]).toEqual(['—', '—']);
    const view = clickPdf();
    expect.soft(view.rows[0].slice(-2)).toEqual(['—', '—']);
    expect.soft(view.totalRow.cells.slice(-2)).toEqual(['—', '—']);
    expect(view.rows[0].slice(2, 7)).toEqual(['$5.00', '$2.00', '$7.00', '$0.00', '7.00']);
});

it.each([DB_LISTENER_KEY_HISTORY, DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_DAILY_REVENUE].flatMap((path) => ['pending', 'failed'].map((kind) => ({ path, kind }))))('money $path $kind រក្សា — ដោយមិនបាត់ចំនួនដែលវាស់បាន', ({ path, kind }) => {
    (kind === 'pending' ? dbListenerPendingPaths : dbListenerFailedPaths).add(path);
    const report = buildMonthlyReport('2026-10');
    expect(report.totals.collectedMeasurable).toBe(false);
    expect(monthlyReportRows(report)[0].slice(2, 6)).toEqual(['—', '—', '—', '—']);
    const view = clickPdf();
    expect(view.rows[0].slice(2, 6)).toEqual(['—', '—', '—', '—']);
    expect(view.totalRow.cells.slice(2, 6)).toEqual(['—', '—', '—', '—']);
    expect(view.rows[0].slice(-3)).toEqual(['7.00', '1', '1']);
    expect(view.footer).toContain('ចំណូលសរុប (យករួច) —');
    expect(view.footer).toContain('តម្លៃកញ្ចប់ទាំងអស់ $7.00');
});
