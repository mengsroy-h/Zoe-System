/**
 * ⛔ QA គ្រប់មុខងារ (សំណើម្ចាស់គម្រោង ៖ «QA មុខងារផ្សេងៗផង … សូមយកចិត្តទុកដាក់») — បញ្ហា ៨ ដែលវាស់ឃើញលើ App ពេញ (ទិន្នន័យក្លែង) មុនកែ ៖
 *    A815 កែស្ថិតិដោយដៃលើថ្ងៃមិនទាន់មកដល់ (ឧ. 2062) ➜ សរុបខែចាស់បំផុតបាត់ពីស្ថិតិខែ (រក្សា ៣ ខែចុងក្រោយ)
 *    A816 អត្រាប្រាក់ទទេ ➜ 4100 ស្ងាត់ · «4.1» · «41000» ត្រូវទទួលសម្រាប់ហាងទាំងមូល
 *    A817 App បើកចោលឆ្លងអធ្រាត្រ ➜ «ថ្ងៃនេះ» នៅបង្ហាញម្សិលមិញ រហូតដល់មានការប៉ះ ឬទិន្នន័យថ្មី
 *    A818 របាយការណ៍ខែ ៖ ចូលខែថ្មីហើយនៅបើកលើខែមុន
 *    A819 លេខទូរស័ព្ទវាយជាលេខខ្មែរ ➜ រកមិនឃើញ ហៅមិនចេញ អតិថិជនម្នាក់ក្លាយជាពីរ
 *    A820 ស្កេនពេលដាច់អ៊ីនធឺណិត (Firebase) ៖ គ្មានអ្វីត្រូវផ្ញើ តែភស្តុតាង «មិនទាន់ចប់» នៅជាប់រហូត ហើយប្រាប់កុំស្កេនម្តងទៀត
 *    A821 ការស្វែងរកក្នុងធុងសំរាម មិនស្គាល់ +855 ឬលេខមានចន្លោះ
 *    A822 រក្សាទុកលេខទូរស័ព្ទលើជួរដែលឧបករណ៍ផ្សេងដករួច ➜ ផ្ទាំងបិទស្ងាត់ដូចរក្សាទុករួច
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refTo } from '../../../../ZoeW/src/app/refs';
import { EditPhoneModal } from '../../../../ZoeW/src/app/components/modals/EditPhoneModal';
import { ExchangeRateModal } from '../../../../ZoeW/src/app/components/modals/ExchangeRateModal';
import { ManualAdjustModal } from '../../../../ZoeW/src/app/components/modals/ManualAdjustModal';
import { MonthlyReportModal } from '../../../../ZoeW/src/app/components/modals/MonthlyReportModal';
import { modalIsOpen } from '../../../../ZoeW/src/core/modals';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { normalizeStoredPhone, sanitizePhoneNumber } from '../../../../ZoeW/src/core/text';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { saveEditedPhone } from '../../../../ZoeW/src/features/entry-ops';
import { EXCHANGE_RATE_MAX, EXCHANGE_RATE_MIN, openExchangeRateModal, saveExchangeRate } from '../../../../ZoeW/src/features/exchange-rate';
import { openMonthlyReportModal } from '../../../../ZoeW/src/features/monthly-report';
import { searchByPhone } from '../../../../ZoeW/src/features/phone-suggest';
import { openManualAdjustModal, submitManualAdjustment } from '../../../../ZoeW/src/features/stats-modals';
import { trashGroupMatchesQuery } from '../../../../ZoeW/src/features/trash';
import { claimScanOperation, resumePendingScanOperations } from '../../../../ZoeW/src/services/scan-operation';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { notePendingScan, pendingScanScope, preparePendingScan, releasePendingScan } from '../../../../ZoeW/src/services/scan-pending';
import { renderEntryList } from '../../../../ZoeW/src/ui/entry-list';
import { refreshCurrentHistoryView, refreshViewsOnNewDay } from '../../../../ZoeW/src/ui/history-refresh';
import { closeModal, openModalHelper } from '../../../../ZoeW/src/ui/modal';
import * as toast from '../../../../ZoeW/src/ui/toast';
import { acceptFixtureSession } from './helpers/accepted-session';
import { createScanMemorySdk } from './helpers/scan-memory-sdk';
import { byId, mount, step, unmount } from './native/react-harness';
import { normalizePhoneDigits } from '../../../../ZoeW/src/domain/phone-match';

const FIELDS = ['searchPhoneInput', 'entryListSearchInput'] as const;
const KHMER = (digits: string) => digits.replace(/[0-9]/g, (d) => String.fromCharCode(0x17E0 + Number(d)));
const input = (id: string) => byId(id) as HTMLInputElement;
/** ម៉ោងភ្នំពេញ ➜ ms (UTC+7) */
const at = (day: string, time: string) => Date.parse(day + 'T' + time + '+07:00');

let toasts: string[];
let alerts: string[];
let memory: ReturnType<typeof createScanMemorySdk>;

function parcel(id: string, phone: string, day: string, code: string) {
    return { id, phone, scanDate: day, time: '10:00:00 (' + day + ')', createdAt: at(day, '10:00:00'), count: 1, cod: 3, dod: 1, isClosed: false,
        barcodes: [{ code, cod: 3, dod: 1, isClosed: false }] };
}

beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
    for (const name of FIELDS) { const field = document.createElement('input'); field.id = name; document.body.append(field); refTo(name)(field); }
    mount(<><ManualAdjustModal /><ExchangeRateModal /><MonthlyReportModal /><EditPhoneModal /></>);
    toasts = [];
    alerts = [];
    vi.spyOn(toast, 'showToast').mockImplementation((text: any) => { toasts.push(String(text)); return 0; });
    vi.stubGlobal('alert', (text: string) => { alerts.push(String(text)); });
    vi.stubGlobal('confirm', () => true);
    appLocalStore.clear();
    const options = { databaseURL: 'https://shop-function-qa.firebaseio.com' };
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(options));
    appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
    memory = createScanMemorySdk();
    Object.assign(firebaseState, { firebaseConfig: options, fb: memory.sdk, db: { app: { options } }, auth: { app: { options }, currentUser: { uid: 'qa-owner' } },
        dbRefHistory: { path: 'zoew_scan_history_cod_dod' }, dbRefExchangeRate: { path: 'zoew_settings/exchange_rate' },
        dbRefDailyRevenue: { path: 'zoew_daily_revenue_cod_dod' }, dbRefMonthlyRevenue: { path: 'zoew_monthly_revenue_cod_dod' },
        isInitializingFirebase: false, serverClockTrusted: true, serverTimeOffsetMs: 0, sessionExpiryCheck: 'live' });
    firebaseState.authGeneration++;
    acceptFixtureSession();
    Object.assign(dataState, { scanHistory: [], deletedItems: [], dailyRevenueData: {}, monthlyRevenueData: {}, exchangeRateRiel: 4100,
        exchangeRateSaveInFlight: false, exchangeRateSaveOperation: null });
    Object.assign(uiState, { currentFilterMode: 'today', currentAppPage: 'entry', entryScanMode: 'parcel', monthlyReportMonth: '', editingItemId: null });
    viewState.manualAdjustBusy = false;
});

afterEach(() => {
    step(() => { for (const id of ['manualAdjustModal', 'exchangeRateModal', 'monthlyReportModal', 'editPhoneModal']) closeModal(id); });
    unmount();
    for (const name of FIELDS) { refTo(name)(null); document.getElementById(name)?.remove(); }
    Object.assign(firebaseState, { db: null, fb: null, auth: null, dbRefHistory: null, dbRefExchangeRate: null, dbRefDailyRevenue: null, dbRefMonthlyRevenue: null });
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('A815 · កែស្ថិតិដោយដៃ ៖ ថ្ងៃដែលមិនទាន់មកដល់', () => {
    const submit = (day: string) => {
        step(() => openManualAdjustModal());
        input('manualDateInput').value = day;
        input('manualCodChangeInput').value = '5';
        const run = vi.spyOn(memory.sdk, 'runTransaction');
        step(() => submitManualAdjustment());
        return run;
    };

    // ម៉ោង 23:30 UTC ថ្ងៃទី ២២ = 06:30 ភ្នំពេញ ថ្ងៃទី ២៣ ➜ «ថ្ងៃនេះ» ជាថ្ងៃទី ២៣ ទោះឧបករណ៍នៅ zone ណា
    beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 23, 30) }); });

    it.each(['2026-12-24', '2027-01-01', '2062-12-31'])('⛔ %s ➜ បដិសេធ · ផ្ទាំងនៅបើក · គ្មានការសរសេរ · ប្រាប់ថ្ងៃ', (day) => {
        const run = submit(day);
        expect(alerts.length).toBe(1);
        expect(alerts[0]).toContain(day);
        expect(run).not.toHaveBeenCalled();
        expect(dataState.dailyRevenueData).toEqual({});
        expect(modalIsOpen('manualAdjustModal')).toBe(true);
        expect(input('manualCodChangeInput').value).toBe('5');
    });

    it('ថ្ងៃនេះ និងថ្ងៃមុន ➜ ទទួលដូចធម្មតា', () => {
        for (const day of ['2026-12-23', '2026-12-22']) {
            submit(day);
            expect(alerts).toEqual([]);
            expect(modalIsOpen('manualAdjustModal')).toBe(false);
            viewState.manualAdjustBusy = false;
        }
    });

    it.each([['0.125', ''], ['-0.125', ''], ['', '1.005']])('⛔ COD «%s» DOD «%s» លើស ២ ខ្ទង់ក្រោយចុច ➜ បដិសេធ · គ្មានការសរសេរ', (cod, dod) => {
        step(() => openManualAdjustModal());
        input('manualDateInput').value = '2026-12-23';
        input('manualCodChangeInput').value = cod;
        input('manualDodChangeInput').value = dod;
        const run = vi.spyOn(memory.sdk, 'runTransaction');
        step(() => submitManualAdjustment());
        expect(alerts.length).toBe(1);
        expect(alerts[0]).toContain('២ ខ្ទង់');
        expect(run).not.toHaveBeenCalled();
        expect(dataState.dailyRevenueData).toEqual({});
        expect(modalIsOpen('manualAdjustModal')).toBe(true);
    });

    it('ថ្ងៃអនាគតដែលមានលេខច្រឡំរួច ➜ នៅកែត្រឡប់បាន', () => {
        dataState.dailyRevenueData = { '2062-12-31': { codDollar: 5, dodDollar: 0, totalCount: 0 } };
        submit('2062-12-31');
        expect(alerts).toEqual([]);
        expect(modalIsOpen('manualAdjustModal')).toBe(false);
    });
});

describe('A816 · អត្រាប្រាក់', () => {
    const save = async (value: string) => {
        step(() => openExchangeRateModal());
        input('exchangeRateInput').value = value;
        return saveExchangeRate();
    };

    it.each(['', '   ', 'abc', '0', '-4100', '4.1', '4.100', '1000', '3999', '4201', '10000', '41000', 'Infinity', '4050.5', '4100.01', '1e3'])('⛔ «%s» ➜ បដិសេធ · អត្រាចាស់នៅ · ផ្ទាំងនៅបើក', async (value) => {
        const set = vi.spyOn(memory.sdk, 'set');
        expect(await save(value)).toBe('invalid');
        expect(set).not.toHaveBeenCalled();
        expect(dataState.exchangeRateRiel).toBe(4100);
        expect(appLocalStore.getItem('zoew_exchange_rate')).toBeNull();
        expect(modalIsOpen('exchangeRateModal')).toBe(true);
        expect(toasts.length).toBe(1);
        expect(toasts[0]).toContain('4100');
        expect(dataState.exchangeRateSaveInFlight).toBe(false);
    });

    it('⛔ ប្រអប់លេខដែល browser អានមិនបាន (badInput) ➜ បដិសេធ', async () => {
        Object.defineProperty(input('exchangeRateInput'), 'validity', { configurable: true, value: { badInput: true } });
        expect(await save('4200')).toBe('invalid');
        expect(dataState.exchangeRateRiel).toBe(4100);
    });

    it('⛔ សំណើម្ចាស់គម្រោង ៖ 4,000 ដល់ 4,200 ៛', () => {
        expect([EXCHANGE_RATE_MIN, EXCHANGE_RATE_MAX]).toEqual([4000, 4200]);
    });

    it.each([String(EXCHANGE_RATE_MIN), '4100', '4050', '4123', String(EXCHANGE_RATE_MAX)])('«%s» ➜ រក្សាទុក', async (value) => {
        expect(await save(value)).toBe('done');
        expect(memory.get('zoew_settings/exchange_rate')).toBe(Number(value.trim()));
        expect(dataState.exchangeRateRiel).toBe(Number(value.trim()));
        expect(modalIsOpen('exchangeRateModal')).toBe(false);
    });
});

describe('A817 · App បើកចោលឆ្លងអធ្រាត្រ', () => {
    const shownPhones = () => (uiState.entryListView || []).map((row: any) => row.phone);
    const shownRows = () => (uiState.historyView || []).map((row: any) => row.id);

    it('⛔ ឆ្លងថ្ងៃភ្នំពេញ ➜ បញ្ជី «បានបញ្ចូលថ្ងៃនេះ» និងលេខថ្ងៃនេះ ប្តូរដោយខ្លួនឯង', () => {
        vi.useFakeTimers({ now: at('2026-12-23', '23:58:00') });
        dataState.scanHistory = [parcel('a', '011111111', '2026-12-23', 'OLD1'), parcel('b', '022222222', '2026-12-24', 'NEW1')] as any;
        refreshViewsOnNewDay();
        refreshCurrentHistoryView();
        renderEntryList();
        expect(shownPhones()).toEqual(['011111111']);
        expect(shownRows()).toEqual(['a']);
        vi.setSystemTime(at('2026-12-23', '23:59:59'));
        refreshViewsOnNewDay();
        expect(shownPhones()).toEqual(['011111111']);
        vi.setSystemTime(at('2026-12-24', '00:00:30'));
        refreshViewsOnNewDay();
        expect(shownPhones()).toEqual(['022222222']);
        expect(shownRows()).toEqual(['b']);
    });

    it('ថ្ងៃដដែល ➜ មិនគូរឡើងវិញ', () => {
        vi.useFakeTimers({ now: at('2026-12-25', '09:00:00') });
        refreshViewsOnNewDay();
        const marker = [{ phone: 'គំនូរដដែល' }] as any;
        uiState.entryListView = marker;
        vi.setSystemTime(at('2026-12-25', '18:00:00'));
        refreshViewsOnNewDay();
        expect(uiState.entryListView).toBe(marker);
        vi.setSystemTime(at('2026-12-26', '08:00:00'));
        refreshViewsOnNewDay();
        expect(uiState.entryListView).not.toBe(marker);
    });

    it('⛔ វដ្ត 60 វិនាទី ការបើក App និងការត្រឡប់មក App ហៅវាពិត', () => {
        const source = readFileSync('src/app/lifecycle/boot.ts', 'utf8');
        const parsed = ts.createSourceFile('boot.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
        const node = parsed.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'startPeriodicTasks')!;
        const code = ts.transpileModule(node.getText(parsed), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
        const calls: string[] = [];
        const every: Array<{ ms: number; run: () => void }> = [];
        const events = new Map<string, () => void>();
        const known: Record<string, unknown> = { document: { hidden: false }, uiState: { currentAppPage: 'data' }, CUSTOMER_TABLE_CACHE_MS: 1,
            LICENSE_RECHECK_INTERVAL_MS: 2, NOTIFY_FEED_INTERVAL_MS: 3, refreshViewsOnNewDay: () => { calls.push('day'); } };
        const context = vm.createContext(new Proxy(known, { has: () => true, get: (target, name: string) => (name in target ? target[name] : (name in globalThis ? (globalThis as any)[name] : () => {})) }));
        vm.runInContext(code + '; startPeriodicTasks;', context)({ every: (ms: number, run: () => void) => every.push({ ms, run }),
            listen: (_target: unknown, event: string, run: () => void) => events.set(event, run) });
        expect(calls.length).toBe(1);
        every.filter((row) => row.ms === 60000).forEach((row) => row.run());
        expect(calls.length).toBe(2);
        events.get('visibilitychange')!();
        expect(calls.length).toBe(3);
    });
});

describe('A818 · របាយការណ៍ប្រចាំខែ', () => {
    it('⛔ ខែថ្មី ➜ បើកលើខែថ្មី · ខែដដែល ➜ ខែដែលបានជ្រើសនៅដដែល', () => {
        vi.useFakeTimers({ now: at('2026-12-31', '20:00:00') });
        dataState.dailyRevenueData = { '2026-11-03': { codDollar: 1, dodDollar: 0, totalCount: 1 }, '2026-12-30': { codDollar: 2, dodDollar: 0, totalCount: 1 } };
        step(() => { openMonthlyReportModal(); });
        expect(uiState.monthlyReportMonth).toBe('2026-12');
        step(() => { uiState.monthlyReportMonth = '2026-11'; closeModal('monthlyReportModal'); });
        step(() => { openMonthlyReportModal(); });
        expect(uiState.monthlyReportMonth).toBe('2026-11');
        step(() => { closeModal('monthlyReportModal'); });
        vi.setSystemTime(at('2027-01-01', '00:10:00'));
        step(() => { openMonthlyReportModal(); });
        expect(uiState.monthlyReportMonth).toBe('2027-01');
        expect(uiState.monthlyReportMonths).toEqual(['2027-01', '2026-12', '2026-11']);
        step(() => { closeModal('monthlyReportModal'); });
    });
});

describe('A819 · លេខទូរស័ព្ទជាលេខខ្មែរ', () => {
    it.each([
        [KHMER('0971234567'), '0971234567'],
        ['+' + KHMER('85597123456'), '097123456'],
        [KHMER('97123456'), '097123456'],
        [KHMER('012345678') + '/' + KHMER('099888777'), '012345678/099888777'],
        ['គ្មានលេខ', 'គ្មានលេខ'],
        ['0971234567', '0971234567']
    ])('«%s» ➜ រក្សាទុកជា «%s»', (typed, stored) => {
        expect(normalizeStoredPhone(typed)).toBe(stored);
    });

    it('⛔ ការបង្ហាញ និងការស្វែងរក ស្គាល់លេខខ្មែរទាំងពីរខាង', () => {
        expect(sanitizePhoneNumber(KHMER('012345678'))).toBe('012345678');
        expect(normalizePhoneDigits(KHMER('012 345-678'))).toBe('012345678');
        dataState.scanHistory = [parcel('a', '0971234567', '2026-12-23', 'K1'), parcel('b', KHMER('099888777'), '2026-12-23', 'K2')] as any;
        const found = (query: string) => { input('searchPhoneInput').value = query; searchByPhone(); return (uiState.historyView || []).map((row: any) => row.id); };
        expect(found(KHMER('0971'))).toEqual(found('0971'));
        expect(found('099888')).toEqual(found(KHMER('099888')));
        expect(found('0971')).toEqual(['a']);
        expect(found('099888')).toEqual(['b']);
    });
});

describe('A820 · ស្កេនពេលដាច់អ៊ីនធឺណិត (ហាង Firebase)', () => {
    const evidence = () => createScanEvidenceJournal(localStorage, 2).list(pendingScanScope());
    const prepare = (code: string) => { const handle = preparePendingScan(code, 2, 0, 0, 'direct', 2); notePendingScan(handle, 'claim-pending'); return handle; };
    const offline = (path: string) => { const get = memory.sdk.get; memory.sdk.get = async (ref: any) => { if (ref.path.startsWith(path)) throw new TypeError('Failed to fetch'); return get(ref); }; return () => { memory.sdk.get = get; }; };

    it('⛔ អាន Server មិនបានមុនផ្ញើអ្វី ➜ «unknown» · គ្មានការសរសេរ · គ្មានភស្តុតាងនៅសល់ · ស្កេនម្តងទៀតបាន', async () => {
        const back = offline('zoew_scan_operations');
        const update = vi.spyOn(memory.sdk, 'update');
        const first = prepare('OFF1');
        expect(evidence().length).toBe(1);
        expect(await claimScanOperation(first, 'OFF1')).toBe('unknown');
        releasePendingScan(first);
        expect(update).not.toHaveBeenCalled();
        expect(evidence()).toEqual([]);
        back();
        await resumePendingScanOperations();
        expect(evidence()).toEqual([]);
        const second = prepare('OFF1');
        expect(await claimScanOperation(second, 'OFF1')).toBe('claimed');
    });

    it('⛔ ទិសផ្ទុយ ៖ ការផ្ញើចេញរួច តែលទ្ធផលមិនច្បាស់ ➜ ភស្តុតាងនៅ', async () => {
        const update = memory.sdk.update;
        memory.sdk.update = async () => { throw new Error('disconnect'); };
        const handle = prepare('SENT1');
        expect(await claimScanOperation(handle, 'SENT1')).toBe('unknown');
        memory.sdk.update = update;
        expect(evidence().map((row) => row.barcode)).toEqual(['SENT1']);
    });

    it('⛔ handle ដដែល ៖ លើកមុនផ្ញើរួច ហើយលើកក្រោយអានមិនបាន ➜ ភស្តុតាងនៅ', async () => {
        const update = memory.sdk.update;
        memory.sdk.update = async () => { throw new Error('disconnect'); };
        const handle = prepare('AGAIN1');
        expect(await claimScanOperation(handle, 'AGAIN1')).toBe('unknown');
        memory.sdk.update = update;
        const back = offline('zoew_scan_operations');
        expect(await claimScanOperation(handle, 'AGAIN1')).toBe('unknown');
        back();
        expect(evidence().map((row) => row.barcode)).toEqual(['AGAIN1']);
    });
});

describe('A821 · ស្វែងរកក្នុងធុងសំរាម', () => {
    const group = { phone: '022222222', codes: ['SPXKH0855221'] };
    it.each([['0222', true], ['+855 22 222 222', true], ['85522222222', true], ['022-222-222', true], [KHMER('0222'), true], ['spxkh085', true], ['', true],
        ['0333', false], ['spx222', false], ['p2', false], ['+', false]])('«%s» ➜ %s', (query, found) => {
        expect(trashGroupMatchesQuery(group as any, String(query).trim().toLowerCase())).toBe(found);
    });
});

describe('A822 · កែលេខទូរស័ព្ទលើជួរដែលបាត់', () => {
    it('⛔ ឧបករណ៍ផ្សេងដកជួររួច ➜ ប្រាប់ថាមិនបានកែ · គ្មានការសរសេរ', async () => {
        dataState.scanHistory = [parcel('gone', '011111111', '2026-12-23', 'G1')] as any;
        uiState.editingItemId = 'gone' as any;
        step(() => openModalHelper('editPhoneModal'));
        input('editPhoneInput').value = '099999999';
        dataState.scanHistory = [];
        const run = vi.spyOn(memory.sdk, 'runTransaction');
        expect(await saveEditedPhone()).toBe(false);
        expect(modalIsOpen('editPhoneModal')).toBe(false);
        expect(run).not.toHaveBeenCalled();
        expect(toasts.length).toBe(1);
        expect(toasts[0]).toContain('មិនត្រូវបានកែ');
    });
});
