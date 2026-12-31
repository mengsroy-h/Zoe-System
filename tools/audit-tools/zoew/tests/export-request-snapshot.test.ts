import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { saves, textSaves, prints, scriptLoads, toasts } = vi.hoisted(() => ({ saves: vi.fn(), textSaves: vi.fn(), prints: vi.fn(), scriptLoads: vi.fn(), toasts: vi.fn() }));
vi.mock('../../../../ZoeW/src/platform/file-output', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()), saveWorkbook: saves, saveTextFile: textSaves, printCurrentView: prints
}));
vi.mock('../../../../ZoeW/src/platform/document-io', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()), injectScript: scriptLoads
}));
vi.mock('../../../../ZoeW/src/ui/toast', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()), showToast: toasts
}));

import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { dataState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { buildExportRows, exportDataAsExcel, exportDataAsPDF, exportDataAsCsvForSheets, getExportFilenameBase, loadedScriptPromises, openExportDataModal } from '../../../../ZoeW/src/features/export';
import { exportMonthlyReportAsExcel, monthlyReportFilenameBase } from '../../../../ZoeW/src/features/monthly-report';

const xlsx = createRequire(import.meta.url)('../../../../ZoeW/public/vendor/xlsx.full.min.js');
const scriptPromises = loadedScriptPromises as Record<string, Promise<void>>;
const months = ['2026-08', '2026-09'];
const dates = months.map((month) => month + '-15');
const deferred = () => {
    let resolve!: () => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
};

const flows = [
    {
        name: 'ប្រវត្តិកញ្ចប់',
        select: (index: number) => { uiState.currentFilterMode = 'custom'; uiState.customFilterDate = dates[index]; },
        run: exportDataAsExcel,
        filename: () => getExportFilenameBase() + '.xlsx',
        identity: (workbook: any) => workbook.Sheets[workbook.SheetNames[0]].C2.v,
        expected: (index: number) => 'PARCEL-' + index,
        clear: () => { dataState.scanHistory = []; }
    },
    {
        name: 'របាយការណ៍ប្រចាំខែ',
        select: (index: number) => { uiState.monthlyReportMonth = months[index]; },
        run: exportMonthlyReportAsExcel,
        filename: () => monthlyReportFilenameBase() + '.xlsx',
        identity: (workbook: any) => workbook.Sheets[workbook.SheetNames[0]].A2.v,
        expected: (index: number) => dates[index],
        clear: () => { dataState.dailyRevenueData = {}; dataState.dailyPickupData = {}; dataState.monthlyRevenueData = {}; }
    }
];

it('ស្លាកថ្ងៃក្នុងប្រអប់ Export និងម៉ឺនុយ «Reset ចំនួនយករួច» ត្រូវតាមតម្រងដែលកំពុងជ្រើស', () => {
    const label = (mode: string, date = '') => {
        uiState.currentFilterMode = mode; uiState.customFilterDate = date;
        openExportDataModal();
        return viewState.exportFilterLabel;
    };
    expect(label('today')).toBe('ថ្ងៃនេះ');
    expect(label('yesterday')).toBe('ម្សិលមិញ');
    expect(label('dayBefore')).toBe('ម្សិលម្ងៃ');
    expect(label('custom', '2026-08-15')).toBe('2026-08-15');
    expect(label('all')).toBe('ទាំងអស់');
});

beforeEach(() => {
    registerModalMeta('exportDataModal', {});
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-23T03:00:00Z'));
    vi.stubGlobal('XLSX', xlsx);
    saves.mockReset(); prints.mockReset(); scriptLoads.mockReset();
    textSaves.mockReset();
    toasts.mockReset();
    delete scriptPromises.xlsx;
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.scanHistory = dates.map((scanDate, index) => ({
        id: 'parcel-' + index, phone: '012345678', scanDate, isClosed: true,
        barcodes: [{ code: 'PARCEL-' + index, cod: 10 + index, dod: 2, isClosed: true }]
    }));
    dataState.deletedItems = [];
    dataState.dailyRevenueData = Object.fromEntries(dates.map((date, index) => [date, { codDollar: 10 + index, dodDollar: 2, totalCount: 1 }]));
    dataState.dailyPickupData = {};
    dataState.monthlyRevenueData = {};
    uiState.modalDisplay = {};
    uiState.modalStack = [];
    uiState.isModalOpen = false;
});

afterEach(() => {
    unregisterModalMeta('exportDataModal');
    delete scriptPromises.xlsx;
    dataState.scanHistory = [];
    dataState.dailyRevenueData = {};
    uiState.monthlyReportMonth = '';
    uiState.currentFilterMode = 'today';
    uiState.customFilterDate = '';
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

for (const [format, run] of [['Excel', exportDataAsExcel], ['PDF', exportDataAsPDF], ['CSV', exportDataAsCsvForSheets]] as const) {
    for (const pending of ['scan', 'price']) it(format + ' pending ' + pending + ' ៖ បង្ហាញមូលហេតុដោយមិន throw បិទ modal ឬនាំចេញ', async () => {
        uiState.currentFilterMode = 'all';
        uiState.modalDisplay = { exportDataModal: 'flex' }; uiState.isModalOpen = true;
        uiState.pdfExportView = null;
        if (pending === 'scan') dataState.scanHistory[0].scanPending = { intent: 'invalid-proof' };
        else dataState.scanHistory[0].pricePending = { phase: 'admitted' };
        expect(() => buildExportRows()).toThrow();
        await expect(Promise.resolve().then(() => run())).resolves.toBeUndefined();
        expect(uiState.modalDisplay.exportDataModal).toBe('flex');
        expect(uiState.isModalOpen).toBe(true);
        expect(uiState.pdfExportView).toBeNull();
        expect(saves).not.toHaveBeenCalled(); expect(textSaves).not.toHaveBeenCalled();
        expect(prints).not.toHaveBeenCalled(); expect(scriptLoads).not.toHaveBeenCalled();
        expect(scriptPromises.xlsx).toBeUndefined();
        expect(toasts).toHaveBeenCalledWith(expect.stringContaining('មិនទាន់'));
    });
}

for (const [format, run] of [['PDF', exportDataAsPDF], ['CSV', exportDataAsCsvForSheets]] as const) {
    it(format + ' empty output keeps modal open and reports once without output', () => {
        uiState.currentFilterMode = 'all';
        dataState.scanHistory = [];
        uiState.modalDisplay = { exportDataModal: 'flex' }; uiState.isModalOpen = true;
        uiState.pdfExportView = null;
        expect(() => run()).not.toThrow();
        expect(uiState.modalDisplay.exportDataModal).toBe('flex');
        expect(uiState.isModalOpen).toBe(true);
        expect(toasts).toHaveBeenCalledTimes(1);
        expect(prints).not.toHaveBeenCalled();
        expect(textSaves).not.toHaveBeenCalled();
        expect(uiState.pdfExportView).toBeNull();
    });
    it(format + ' nonempty output closes modal before output and preserves rows', () => {
        uiState.currentFilterMode = 'all';
        uiState.modalDisplay = { exportDataModal: 'flex' }; uiState.isModalOpen = true;
        uiState.pdfExportView = null;
        const output = format === 'PDF' ? prints : textSaves;
        output.mockImplementation(() => {
            expect(uiState.modalDisplay.exportDataModal).toBe('none');
            return undefined;
        });
        run();
        expect(output).toHaveBeenCalledTimes(1);
        if (format === 'PDF') {
            expect(toasts).not.toHaveBeenCalled();
            const view = uiState.pdfExportView;
            if (!view || !('rows' in view)) throw new Error('ត្រូវមានទិដ្ឋភាពបោះពុម្ពតារាង');
            expect(view.rows).toHaveLength(2);
        } else {
            expect(toasts).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('✅'));
            expect(String(textSaves.mock.calls[0][0])).toContain('PARCEL-0');
        }
    });
}

it('CSV លើទូរស័ព្ទ Android ៖ ប្រាប់ «ជោគជ័យ» តែក្រោយឯកសារចុះពិត · រក្សាទុកមិនបាន ➜ ប្រាប់មូលហេតុ', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    uiState.currentFilterMode = 'all';
    for (const fails of [false, true]) {
        const write = deferred();
        toasts.mockReset();
        textSaves.mockReturnValueOnce(write.promise);
        exportDataAsCsvForSheets();
        await vi.advanceTimersByTimeAsync(0);
        expect(toasts, 'ឯកសារមិនទាន់ចុះ').not.toHaveBeenCalled();
        if (fails) write.reject(new Error('disk full')); else write.resolve();
        await vi.advanceTimersByTimeAsync(0);
        expect(toasts).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(fails ? /^❌.*disk full/ : /^✅/));
    }
});

it('PDF ៖ ប្រាក់ក្នុងជួរនីមួយៗ និងជួរសរុប ស្មើទិន្នន័យ (COD · DOD · សរុប គិតដល់សេន)', () => {
    uiState.currentFilterMode = 'all';
    uiState.pdfExportView = null;
    dataState.scanHistory = [{ id: 'cents', phone: '012345678', scanDate: dates[0], isClosed: false, barcodes: [
        { code: 'CENT-1', cod: 0.1, dod: 1.25, isClosed: false }, { code: 'CENT-2', cod: 0.2, dod: 0, isClosed: false }, { code: 'CENT-3', cod: 12.35, dod: 0.05, isClosed: true }] }];
    exportDataAsPDF();
    const view = uiState.pdfExportView as any;
    expect(view.rows.map((row: string[]) => [row[2], row[4], row[5], row[6]]).sort()).toEqual([
        ['CENT-1', '0.10', '1.25', '1.35'], ['CENT-2', '0.20', '0.00', '0.20'], ['CENT-3', '12.35', '0.05', '12.40']]);
    expect(view.totalRow.cells).toEqual(['សរុប (3 កញ្ចប់)', '12.65', '1.30', '13.95', '']);
    expect(view.totalRow.spans.reduce((sum: number, span: number | undefined) => sum + (span ?? 1), 0)).toBe(view.headers.length);
});

for (const flow of flows) {
    describe('Excel ' + flow.name + ' ៖ ឈ្មោះឯកសារតាមសំណើដែលបានចុច', () => {
        it('ផ្ទុកភ្លាម ➜ ឈ្មោះ និងទិន្នន័យត្រូវគ្នា', async () => {
            scriptPromises.xlsx = Promise.resolve();
            flow.select(0);
            const filename = flow.filename();
            await flow.run();
            expect(saves).toHaveBeenCalledTimes(1);
            expect(saves.mock.calls[0][1]).toBe(filename);
            expect(flow.identity(saves.mock.calls[0][0])).toBe(flow.expected(0));
        });

        it('ផ្ទុកយឺត ហើយប្តូរតម្រង ➜ ឈ្មោះនៅជាមួយទិន្នន័យដើម', async () => {
            const pending = deferred();
            scriptPromises.xlsx = pending.promise;
            flow.select(0);
            const filename = flow.filename();
            const saving = flow.run();
            expect(saves).not.toHaveBeenCalled();
            flow.select(1);
            expect(flow.filename()).not.toBe(filename);
            pending.resolve();
            await saving;
            expect(saves).toHaveBeenCalledTimes(1);
            expect(flow.identity(saves.mock.calls[0][0])).toBe(flow.expected(0));
            expect(saves.mock.calls[0][1]).toBe(filename);
        });

        it('សំណើពីរចាំឯកសារតែមួយ ➜ ទិន្នន័យ និងឈ្មោះមិនឆ្លងគ្នា', async () => {
            const pending = deferred();
            scriptPromises.xlsx = pending.promise;
            flow.select(0);
            const firstName = flow.filename();
            const first = flow.run();
            flow.select(1);
            const secondName = flow.filename();
            const second = flow.run();
            expect(saves).not.toHaveBeenCalled();
            pending.resolve();
            await Promise.all([first, second]);
            expect(saves).toHaveBeenCalledTimes(2);
            expect(saves.mock.calls.map(([workbook, filename]) => [flow.identity(workbook), filename])).toEqual([
                [flow.expected(0), firstName], [flow.expected(1), secondName]
            ]);
        });

        it('ផ្ទុកបរាជ័យ ➜ មិនបង្កើតឯកសារ ហើយប្រាប់កំហុស', async () => {
            const pending = deferred();
            scriptPromises.xlsx = pending.promise;
            flow.select(0);
            const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
            const saving = flow.run();
            pending.reject(Object.assign(new Error('timeout'), { code: 'SCRIPT_LOAD_TIMEOUT' }));
            await saving;
            expect(saves).not.toHaveBeenCalled();
            expect(toasts.mock.calls.some(([message]) => String(message).startsWith('❌'))).toBe(true);
            expect(errors).toHaveBeenCalledTimes(1);
        });

        it('ទិន្នន័យទទេ ➜ មិនផ្ទុក Excel និងមិនបង្កើតឯកសារ', async () => {
            flow.select(0);
            flow.clear();
            await flow.run();
            expect(scriptPromises.xlsx).toBeUndefined();
            expect(saves).not.toHaveBeenCalled();
            expect(toasts).toHaveBeenCalledTimes(1);
        });
    });
}


it.each(['=1+1', '+1+1', '@SUM(1,1)', '＝1+1', '＋1+1', '－1+1', '＠SUM(1,1)', '\t=1+1', '\r=1+1', '\n=1+1', 'plain\rnext', 'plain\nnext', 'with,"quote"'])('CSV ជីកជម្រៅ៖ វាលអត្ថបទ %j មិនបង្កើត formula ឬជួរថ្មី', payload => {
    uiState.currentFilterMode = 'all';
    dataState.scanHistory = [{ id: 'csv-synthetic', phone: '012345678', scanDate: payload,
        barcodes: [{ code: '001234567890', cod: 1.25, dod: 0.5, locker: payload, time: payload, isClosed: false }] }];
    exportDataAsCsvForSheets();
    expect(textSaves).toHaveBeenCalledTimes(1);
    const csv = String(textSaves.mock.calls[0][0]);
    const book = xlsx.read(csv, { type: 'string', raw: true });
    const rows = xlsx.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: true, defval: '' }) as unknown[][];
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveLength(10);
    const safe = /^[=+\-@\t\r\n＝＋－＠]/.test(payload) ? "'" + payload : payload;
    for (const column of [3, 8, 9]) expect(rows[1][column]).toBe(safe);
    expect(rows[1][1]).toBe('="012345678"');
    expect(rows[1][2]).toBe('="001234567890"');
    expect(rows[1].slice(4, 7)).toEqual(['1.25', '0.50', '1.75']);
});

it('Export ៖ តម្លៃដែលមានលើសសេន (ទិន្នន័យចាស់) បង្គត់ដល់សេនក្នុងជួរ ➜ Excel · CSV · PDF សរុបដូចគ្នា', () => {
    uiState.currentFilterMode = 'all';
    dataState.scanHistory = [{
        id: 'subcent', phone: '012345678', scanDate: dates[0], isClosed: false,
        barcodes: [1, 2, 3].map((n) => ({ code: 'SUB-' + n, cod: 1.006, dod: 0.004, isClosed: false }))
    }] as any;
    const rows = buildExportRows();
    expect(rows.map((r) => [r.cod, r.dod, r.total])).toEqual([[1.01, 0, 1.01], [1.01, 0, 1.01], [1.01, 0, 1.01]]);
    const sumOfRows = Math.round(rows.reduce((sum, r) => sum + Number(r.cod.toFixed(2)), 0) * 100) / 100;
    expect(sumOfRows).toBe(3.03);
    expect(Math.round(rows.reduce((sum, r) => sum + r.cod, 0) * 100) / 100).toBe(sumOfRows);
});
