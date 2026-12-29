// A695 (ម្ចាស់គម្រោងសុំកែចំណុចដែលរង់ចាំការសម្រេច) ៖ រាល់ពេលបើក App លើ Firebase ទាញ root
// zoew_daily_revenue_cod_dod និង zoew_daily_pickup_cod_dod ទាំងមូល (មួយកំណត់ត្រាក្នុងមួយថ្ងៃ រក្សាជារៀងរហូត)។
// ឥឡូវ listener សួរតែថ្ងៃនៃ DAILY_WINDOW_MONTHS ខែចុងក្រោយ ហើយថ្ងៃចាស់ទាញតាមតម្រូវការ (ស្ថិតិប្រចាំថ្ងៃ · របាយការណ៍ប្រចាំខែ ·
// «ទាំងអស់» · Reset ទាំងអស់ · បញ្ចូលបញ្ជី ZTO)។ អេក្រង់ ឬការសម្រេចណាដែលត្រូវការថ្ងៃចាស់ បង្ហាញ «—» ឬរង់ចាំ
// រហូតថ្ងៃទាំងនោះមកដល់ ⛔ មិនដែលបង្ហាញលេខពីទិដ្ឋភាពមិនពេញ។
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as clock from '../../../../ZoeW/src/core/clock';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { nameCompare } from '../../../../ZoeW/src/core/rtdb-key';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { VIEW_NOT_MEASURABLE_TEXT, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { runCleanupLedgerKeySweep } from '../../../../ZoeW/src/domain/cleanup';
import { updateDailyScheduleStats } from '../../../../ZoeW/src/features/daily-stats';
import { collectedValueIsMeasurable, pickupStatsAreMeasurable } from '../../../../ZoeW/src/features/export';
import { buildMonthlyReport, buildMonthlyReportView, exportMonthlyReportAsExcel, exportMonthlyReportAsPDF, openMonthlyReportModal } from '../../../../ZoeW/src/features/monthly-report';
import { openDailyStatsModal } from '../../../../ZoeW/src/features/stats-modals';
import { classifyZtoListRows, importZtoListRows, openZtoListSyncModal, renderZtoListSyncPreview } from '../../../../ZoeW/src/features/zto-list-sync';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { DAILY_ARCHIVE_RETRY_MS, DAILY_ARCHIVE_WAIT_MS, DAILY_WINDOW_MONTHS, dailyScopeLoaded, dailyWindowStartKey, waitDailyArchive } from '../../../../ZoeW/src/services/daily-window';
import { detachDatabaseListeners, initDatabaseListeners, requestDailyArchive } from '../../../../ZoeW/src/services/db-listeners';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { PACKAGE_GUARD_CONFIRM_MS, checkPackageCountGuard } from '../../../../ZoeW/src/features/package-count-guard';
import { acceptFixtureSession } from './helpers/accepted-session';
import { resetPickupStats } from '../../../../ZoeW/src/features/pickup-reset-flow';

const REV = 'zoew_daily_revenue_cod_dod';
const PICK = 'zoew_daily_pickup_cod_dod';
const NOW = Date.UTC(2026, 11, 15, 5, 0, 0);
const FROM = '2026-10-01';

type Listener = { path: string; start?: string; end?: string; cb: (s: { val: () => unknown }) => void; err?: (e: Error) => void; active: boolean };
let listeners: Listener[] = [];
let server: Record<string, Record<string, any>> = {};
let sdk: any;
let captured: any[] = [];

function makeSdk(withQuery: boolean) {
    const api: any = {
        ref: (_db: unknown, path: string) => ({ kind: 'ref', path }),
        onValue: (target: any, cb: Listener['cb'], err?: Listener['err']) => {
            const row: Listener = { path: target.path, start: target.start, end: target.end, cb, err, active: true };
            listeners.push(row);
            return () => { row.active = false; };
        },
        off: (target: any) => {
            listeners.forEach((row) => {
                if (row.path !== target.path) return;
                if (target.kind === 'ref' || (row.start === target.start && row.end === target.end)) row.active = false;
            });
        },
        set: vi.fn(() => new Promise(() => {})),
        update: vi.fn(() => new Promise(() => {})),
        get: vi.fn(() => new Promise(() => {})),
        runTransaction: vi.fn(() => new Promise(() => {}))
    };
    if (withQuery) {
        Object.assign(api, {
            query: (ref: any, ...constraints: any[]) => ({
                kind: 'query', path: ref.path,
                start: constraints.find((c) => c.t === 'startAt')?.v,
                end: constraints.find((c) => c.t === 'endBefore')?.v,
                ordered: constraints.some((c) => c.t === 'orderByKey')
            }),
            orderByKey: () => ({ t: 'orderByKey' }),
            startAt: (v: string) => ({ t: 'startAt', v }),
            endBefore: (v: string) => ({ t: 'endBefore', v })
        });
    }
    return api;
}

function viewOf(row: Listener) {
    const node = server[row.path];
    if (!node) return null;
    const out: Record<string, any> = {};
    for (const key of Object.keys(node)) {
        if (row.start !== undefined && nameCompare(key, row.start) < 0) continue;
        if (row.end !== undefined && nameCompare(key, row.end) >= 0) continue;
        out[key] = JSON.parse(JSON.stringify(node[key]));
    }
    return Object.keys(out).length ? out : null;
}

const active = (path: string) => listeners.filter((row) => row.active && row.path === path);
const archiveRows = (path: string) => active(path).filter((row) => row.end !== undefined);
const windowRows = (path: string) => active(path).filter((row) => row.end === undefined);

function deliver(path: string, rows = active(path)) {
    rows.forEach((row) => { const value = viewOf(row); row.cb({ val: () => value }); });
}

function deliverWindow() {
    deliver(REV, windowRows(REV));
    deliver(PICK, windowRows(PICK));
}

function deliverArchive() {
    deliver(REV, archiveRows(REV));
    deliver(PICK, archiveRows(PICK));
}

function seedServer() {
    server = {
        [REV]: {
            '2026-06-10': { codDollar: 5, dodDollar: 1, totalCount: 2 },
            '2026-09-30': { codDollar: 3, dodDollar: 0, totalCount: 1 },
            '2026-10-01': { codDollar: 7, dodDollar: 0, totalCount: 3 },
            '2026-12-15': { codDollar: 10, dodDollar: 2, totalCount: 4 }
        },
        [PICK]: {
            '2026-06-10': { packagesPickedUp: 2, pickedUpPhones: { '012': 2 }, pickedUpBarcodes: { OLD1: '012', OLD2: '012' } },
            '2026-12-15': { packagesPickedUp: 1, pickedUpPhones: { '015': 1 }, pickedUpBarcodes: { NEW1: '015' } }
        }
    };
}

function attach(withQuery = true) {
    sdk = makeSdk(withQuery);
    firebaseState.fb = sdk;
    for (const key of ['dbRefMonthlyRevenue', 'dbRefDailyCollected', 'dbRefHistory', 'dbRefDeleted', 'dbRefExchangeRate',
        'dbRefZtoSignedSweep', 'dbRefZtoTrashMode', 'dbRefZtoSweepLane']) (firebaseState as any)[key] = null;
    firebaseState.dbRefDailyRevenue = sdk.ref(firebaseState.db, REV);
    firebaseState.dbRefDailyPickup = sdk.ref(firebaseState.db, PICK);
    initDatabaseListeners();
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    appLocalStore.clear();
    listeners = [];
    captured = [];
    seedServer();
    (window as any).ZoeErrors = { capture: (error: unknown, extra: unknown) => { captured.push({ error, extra }); } };
    (clock as any).resetServerClock();
    (clock as any).acceptServerClockOffset(0, { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() }, false);
    firebaseState.serverClockTrusted = true;
    firebaseState.serverTimeOffsetMs = 0;
    firebaseState.isDatabaseConnected = true;
    firebaseState.authGeneration++;
    firebaseState.auth = { currentUser: { uid: 'daily-window-user' } } as any;
    firebaseState.db = { id: 'daily-window-shop' } as any;
    firebaseState.firebaseConfig = { databaseURL: 'https://daily-window.invalid' };
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
    acceptFixtureSession();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.scanHistory = [];
    dataState.deletedItems = [];
    dataState.monthlyRevenueData = {};
    uiState.currentFilterMode = 'today';
    uiState.toasts = [];
    vi.stubGlobal('confirm', vi.fn(() => false));
    uiState.modalDisplay = {};
    uiState.modalStack = [];
    ['dailyStatsModal', 'monthlyReportModal'].forEach((id) => registerModalMeta(id, {} as any));
});

afterEach(() => {
    detachDatabaseListeners();
    ['dailyStatsModal', 'monthlyReportModal'].forEach((id) => { try { closeModal(id); } catch {} unregisterModalMeta(id); });
    vi.unstubAllGlobals();
    vi.useRealTimers();
    appLocalStore.clear();
    delete (window as any).ZoeErrors;
});

const toastText = () => JSON.stringify(uiState.toasts);
const keys = (data: unknown) => Object.keys(data as object).sort();

describe('A695 ៖ listener ប្រចាំថ្ងៃទាញតែ ៣ ខែចុងក្រោយ', () => {
    it('ថ្ងៃចាប់ផ្តើម = ថ្ងៃទី ១ នៃខែ ២ ខែមុន តាមម៉ោង Asia/Phnom_Penh (ឆ្លងឆ្នាំ · ម៉ោងឆ្លងថ្ងៃ)', () => {
        expect(DAILY_WINDOW_MONTHS).toBe(3);
        expect(dailyWindowStartKey(NOW)).toBe(FROM);
        expect(dailyWindowStartKey(Date.UTC(2027, 0, 5, 5))).toBe('2026-11-01');
        expect(dailyWindowStartKey(Date.UTC(2027, 1, 28, 5))).toBe('2026-12-01');
        expect(dailyWindowStartKey(Date.UTC(2027, 2, 1, 5))).toBe('2027-01-01');
        expect(dailyWindowStartKey(Date.UTC(2026, 11, 31, 18))).toBe('2026-11-01');
        expect(dailyWindowStartKey(Date.UTC(2026, 11, 31, 16))).toBe(FROM);
        for (const bad of [NaN, Infinity, -Infinity, 0, -1, undefined, null, '1765774800000', {}]) expect(dailyWindowStartKey(bad as any)).toBe('');
    });

    it('⛔ listener ទាំង ២ សួរតែថ្ងៃ ≥ ថ្ងៃចាប់ផ្តើម (orderByKey + startAt) ➜ ថ្ងៃចាស់មិនមកដល់', () => {
        attach();
        for (const path of [REV, PICK]) {
            expect(active(path)).toHaveLength(1);
            expect(active(path)[0]).toMatchObject({ start: FROM, end: undefined });
        }
        deliverWindow();
        expect(keys(dataState.dailyRevenueData)).toEqual(['2026-10-01', '2026-12-15']);
        expect(keys(dataState.dailyPickupData)).toEqual(['2026-12-15']);
        expect(firebaseState.dailyWindowFrom).toBe(FROM);
        expect(firebaseState.dailyArchiveState).toBe('idle');
        expect(dailyScopeLoaded('2026-10-01')).toBe(true);
        expect(dailyScopeLoaded('2026-10')).toBe(true);
        expect(dailyScopeLoaded('2026-09-30')).toBe(false);
        expect(dailyScopeLoaded('2026-09')).toBe(false);
        expect(dailyScopeLoaded('')).toBe(false);
        for (const bad of ['all', '2026', '2026-1', null, undefined]) expect(dailyScopeLoaded(bad as any)).toBe(false);
    });

    it('ថ្ងៃចាស់មកតាមសំណើ (endBefore) ➜ «រួច» តែពេលទាំង ២ មកដល់ · ទិដ្ឋភាពរួម · មិនភ្ជាប់ស្ទួន', () => {
        attach();
        deliverWindow();
        expect(requestDailyArchive()).toBe(true);
        for (const path of [REV, PICK]) {
            expect(archiveRows(path)).toHaveLength(1);
            expect(archiveRows(path)[0]).toMatchObject({ start: undefined, end: FROM });
        }
        expect(firebaseState.dailyArchiveState).toBe('pending');
        expect(requestDailyArchive()).toBe(true);
        expect(archiveRows(REV)).toHaveLength(1);
        deliver(REV, archiveRows(REV));
        expect(keys(dataState.dailyRevenueData)).toEqual(['2026-06-10', '2026-09-30', '2026-10-01', '2026-12-15']);
        expect(firebaseState.dailyArchiveState).toBe('pending');
        expect(dailyScopeLoaded('2026-06-10')).toBe(false);
        deliver(PICK, archiveRows(PICK));
        expect(firebaseState.dailyArchiveState).toBe('ready');
        expect(keys(dataState.dailyPickupData)).toEqual(['2026-06-10', '2026-12-15']);
        expect(dailyScopeLoaded('2026-06-10')).toBe(true);
        expect(dailyScopeLoaded('')).toBe(true);
        server[REV]['2026-12-15'].codDollar = 11;
        server[REV]['2026-06-10'].codDollar = 6;
        deliver(REV, windowRows(REV));
        expect(dataState.dailyRevenueData['2026-06-10'].codDollar).toBe(5);
        expect(dataState.dailyRevenueData['2026-12-15'].codDollar).toBe(11);
        deliver(REV, archiveRows(REV));
        expect(dataState.dailyRevenueData['2026-06-10'].codDollar).toBe(6);
        expect(dataState.dailyRevenueData['2026-12-15'].codDollar).toBe(11);
    });

    it('⛔ ថ្ងៃចាស់មកដល់ ឬបរាជ័យ ➜ មិនលុបថ្ងៃក្នុងរយៈ ៣ ខែដែល App ទើបកែក្នុងម៉ាស៊ីន (មុន snapshot ថ្មីនៃរយៈ)', () => {
        attach();
        deliverWindow();
        dataState.dailyPickupData['2026-12-16'] = { packagesPickedUp: 1, pickedUpPhones: { '099': 1 }, pickedUpBarcodes: { LOCAL1: '099' } };
        dataState.dailyPickupData['2026-12-15'] = { ...dataState.dailyPickupData['2026-12-15'], pickedUpBarcodes: { NEW1: '015', LOCAL2: '015' } };
        requestDailyArchive();
        deliverArchive();
        expect(keys(dataState.dailyPickupData)).toEqual(['2026-06-10', '2026-12-15', '2026-12-16']);
        expect(Object.keys(dataState.dailyPickupData['2026-12-15'].pickedUpBarcodes).sort()).toEqual(['LOCAL2', 'NEW1']);
        detachDatabaseListeners();
        attach();
        deliverWindow();
        dataState.dailyRevenueData['2026-12-16'] = { codDollar: 1, totalCount: 1 };
        requestDailyArchive();
        archiveRows(PICK)[0].err!(new Error('permission_denied'));
        expect(firebaseState.dailyArchiveState).toBe('failed');
        expect(keys(dataState.dailyRevenueData)).toEqual(['2026-10-01', '2026-12-15', '2026-12-16']);
        deliverWindow();
        expect(keys(dataState.dailyRevenueData), 'snapshot ថ្មីនៃរយៈនៅជាការពិត').toEqual(['2026-10-01', '2026-12-15']);
    });

    it('ថ្ងៃចាស់ទាញមិនបាន ➜ «បរាជ័យ» · Sentry ម្តង · រង់ចាំ DAILY_ARCHIVE_RETRY_MS មុនសាកម្តងទៀត', () => {
        attach();
        deliverWindow();
        requestDailyArchive();
        deliver(REV, archiveRows(REV));
        archiveRows(PICK)[0].err!(new Error('permission_denied'));
        expect(firebaseState.dailyArchiveState).toBe('failed');
        expect(archiveRows(REV)).toHaveLength(0);
        expect(archiveRows(PICK)).toHaveLength(0);
        expect(keys(dataState.dailyRevenueData)).toEqual(['2026-10-01', '2026-12-15']);
        expect(dailyScopeLoaded('')).toBe(false);
        expect(captured.filter((c) => c.extra?.context === 'daily archive listener')).toHaveLength(1);
        expect(captured[0].extra.zone).toBe('data');
        expect(requestDailyArchive()).toBe(false);
        expect(archiveRows(REV)).toHaveLength(0);
        vi.setSystemTime(new Date(NOW + DAILY_ARCHIVE_RETRY_MS + 1));
        expect(requestDailyArchive()).toBe(true);
        expect(archiveRows(REV)).toHaveLength(1);
        expect(firebaseState.dailyArchiveState).toBe('pending');
        archiveRows(REV)[0].err!(new Error('permission_denied'));
        expect(captured.filter((c) => c.extra?.context === 'daily archive listener')).toHaveLength(1);
        vi.setSystemTime(new Date(NOW + 2 * DAILY_ARCHIVE_RETRY_MS + 2));
        requestDailyArchive();
        deliverArchive();
        expect(firebaseState.dailyArchiveState).toBe('ready');
        expect(dailyScopeLoaded('')).toBe(true);
    });

    it('⛔ session ថ្មី ៖ ថ្ងៃចាស់ទាញមិនបាន ➜ Sentry ម្តងទៀត (មិនលាក់ដោយសារ session មុនរាយការណ៍រួច)', () => {
        attach();
        deliverWindow();
        requestDailyArchive();
        archiveRows(REV)[0].err!(new Error('permission_denied'));
        expect(captured.filter((c) => c.extra?.context === 'daily archive listener')).toHaveLength(1);
        firebaseState.authGeneration++;
        acceptFixtureSession();
        initDatabaseListeners();
        deliverWindow();
        expect(requestDailyArchive()).toBe(true);
        archiveRows(PICK)[0].err!(new Error('permission_denied'));
        expect(firebaseState.dailyArchiveState).toBe('failed');
        expect(captured.filter((c) => c.extra?.context === 'daily archive listener')).toHaveLength(2);
    });

    it('⛔ វគ្គថ្មីភ្ជាប់ listener ពេលការរង់ចាំថ្ងៃចាស់នៃវគ្គមុនមិនទាន់ចប់ ➜ ការរង់ចាំចប់ភ្លាម (មិនរារាំងហាងថ្មី ១៥ វិ.) · វគ្គដដែលភ្ជាប់ឡើងវិញ ➜ បន្តរង់ចាំ', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(new Date(NOW));
        attach();
        deliverWindow();
        expect(requestDailyArchive()).toBe(true);
        let done: boolean | null = null;
        waitDailyArchive().then((v) => { done = v; });
        attach();
        for (let i = 0; i < 5; i++) await Promise.resolve();
        expect(firebaseState.dailyArchiveState, 'វគ្គដដែល ៖ ទាញថ្ងៃចាស់ម្តងទៀត').toBe('pending');
        expect(done, 'វគ្គដដែលភ្ជាប់ឡើងវិញ ➜ នៅរង់ចាំ').toBeNull();
        detachDatabaseListeners();
        firebaseState.authGeneration++;
        attach();
        for (let i = 0; i < 5; i++) await Promise.resolve();
        expect(done, 'វគ្គថ្មី ➜ ការរង់ចាំចាស់ចប់ភ្លាម').toBe(false);
    });

    it('ភ្ជាប់ឡើងវិញក្នុង session ដដែល ➜ ទាញថ្ងៃចាស់ម្តងទៀតដោយខ្លួនឯង · session ថ្មី ➜ មិនទាញ', () => {
        attach();
        deliverWindow();
        requestDailyArchive();
        deliverArchive();
        initDatabaseListeners();
        expect(windowRows(REV)).toHaveLength(1);
        expect(archiveRows(REV)).toHaveLength(1);
        expect(firebaseState.dailyArchiveState).toBe('pending');
        deliverWindow();
        deliverArchive();
        expect(firebaseState.dailyArchiveState).toBe('ready');
        firebaseState.authGeneration++;
        acceptFixtureSession();
        initDatabaseListeners();
        expect(windowRows(REV)).toHaveLength(1);
        expect(archiveRows(REV)).toHaveLength(0);
        expect(firebaseState.dailyArchiveState).toBe('idle');
    });

    it('⛔ callback ចាស់ (ជំនាន់មុន) មិនសរសេរចូលទិដ្ឋភាព', () => {
        attach();
        deliverWindow();
        requestDailyArchive();
        const oldWindow = windowRows(REV)[0];
        const oldArchive = archiveRows(REV)[0];
        initDatabaseListeners();
        deliverWindow();
        oldWindow.cb({ val: () => ({ '2026-12-20': { codDollar: 99, totalCount: 9 } }) });
        oldArchive.cb({ val: () => ({ '2026-01-01': { codDollar: 99, totalCount: 9 } }) });
        oldArchive.err?.(new Error('late'));
        expect(dataState.dailyRevenueData['2026-12-20']).toBeUndefined();
        expect(dataState.dailyRevenueData['2026-01-01']).toBeUndefined();
        expect(firebaseState.dailyArchiveState).toBe('pending');
        expect(captured).toHaveLength(0);
    });

    it('detach ➜ ដក listener ប្រចាំថ្ងៃទាំងអស់ · ឈប់ទទួលទិន្នន័យ · សំណើថ្មីមិនភ្ជាប់', () => {
        attach();
        deliverWindow();
        requestDailyArchive();
        deliverArchive();
        const rows = [...active(REV), ...active(PICK)];
        expect(rows).toHaveLength(4);
        detachDatabaseListeners();
        expect(active(REV)).toHaveLength(0);
        expect(active(PICK)).toHaveLength(0);
        expect(firebaseState.dailyArchiveState).toBe('idle');
        const before = JSON.stringify(dataState.dailyRevenueData);
        rows.forEach((row) => row.cb({ val: () => ({ '2026-12-21': { codDollar: 1, totalCount: 1 } }) }));
        expect(JSON.stringify(dataState.dailyRevenueData)).toBe(before);
        expect(requestDailyArchive()).toBe(false);
        expect(listeners.filter((row) => row.active)).toHaveLength(0);
    });

    it('SDK គ្មាន query() ➜ listener ទាំង root ដូចមុន · គ្មានការរង់ចាំថ្ងៃចាស់', () => {
        attach(false);
        expect(active(REV)[0]).toMatchObject({ start: undefined, end: undefined });
        deliver(REV);
        deliver(PICK);
        expect(firebaseState.dailyWindowFrom).toBe('');
        expect(keys(dataState.dailyRevenueData)).toEqual(['2026-06-10', '2026-09-30', '2026-10-01', '2026-12-15']);
        expect(dailyScopeLoaded('2026-06-10')).toBe(true);
        expect(dailyScopeLoaded('')).toBe(true);
        expect(requestDailyArchive()).toBe(false);
        expect(active(REV)).toHaveLength(1);
    });
});

describe('A695 ៖ អេក្រង់ និងការសម្រេចដែលត្រូវការថ្ងៃចាស់ រង់ចាំ មិនបង្ហាញលេខខុស', () => {
    it('ទំព័រទិន្នន័យ «ទាំងអស់» · ថ្ងៃចាស់ ➜ «—» + ទាញថ្ងៃចាស់ ➜ ផលបូកពេញ', () => {
        attach();
        deliverWindow();
        uiState.currentFilterMode = 'today';
        updateDailyScheduleStats([], false);
        expect(viewState.dataSummary.todayTotalCount).toBe('4');
        expect(archiveRows(REV)).toHaveLength(0);
        uiState.currentFilterMode = 'all';
        updateDailyScheduleStats([], false);
        expect([viewState.dataSummary.todayTotalCount, viewState.dataSummary.todayClosedCount, viewState.dataSummary.todayPackagesPickedUpCount])
            .toEqual(['—', '—', '—']);
        expect(archiveRows(REV)).toHaveLength(1);
        deliverArchive();
        updateDailyScheduleStats([], false);
        expect([viewState.dataSummary.todayTotalCount, viewState.dataSummary.todayClosedCount, viewState.dataSummary.todayPackagesPickedUpCount])
            .toEqual(['10', '2', '3']);
        uiState.currentFilterMode = 'custom';
        uiState.customFilterDate = '2026-06-10';
        updateDailyScheduleStats([], false);
        expect([viewState.dataSummary.todayTotalCount, viewState.dataSummary.todayPackagesPickedUpCount]).toEqual(['2', '2']);
    });

    it('ថ្ងៃផ្ទាល់ខ្លួនចាស់ មុនទាញ ➜ «—» មិនមែន 0', () => {
        attach();
        deliverWindow();
        uiState.currentFilterMode = 'custom';
        uiState.customFilterDate = '2026-06-10';
        updateDailyScheduleStats([], false);
        expect([viewState.dataSummary.todayTotalCount, viewState.dataSummary.todayClosedCount, viewState.dataSummary.todayPackagesPickedUpCount])
            .toEqual(['—', '—', '—']);
        expect(firebaseState.dailyArchiveState).toBe('pending');
    });

    it('រង្វាស់ ៖ ចំណូលខែចាស់ · «យករួច» ទាំងអស់ វាស់បានតែពេលថ្ងៃចាស់មកដល់', () => {
        attach();
        deliverWindow();
        expect(collectedValueIsMeasurable('2026-12')).toBe(true);
        expect(collectedValueIsMeasurable('2026-12-15')).toBe(true);
        expect(collectedValueIsMeasurable('2026-06')).toBe(false);
        expect(collectedValueIsMeasurable('')).toBe(false);
        expect(pickupStatsAreMeasurable('2026-12-15')).toBe(true);
        expect(pickupStatsAreMeasurable('')).toBe(false);
        requestDailyArchive();
        deliverArchive();
        expect(collectedValueIsMeasurable('2026-06')).toBe(true);
        expect(collectedValueIsMeasurable('')).toBe(true);
        expect(pickupStatsAreMeasurable('')).toBe(true);
    });

    it('ស្ថិតិប្រចាំថ្ងៃ ៖ បង្ហាញថ្ងៃដែលមាន + កំណត់សម្គាល់ ⏳ ➜ ថ្ងៃចាស់មកដល់ ➜ បង្ហាញឡើងវិញដោយខ្លួនឯង', () => {
        attach();
        deliverWindow();
        openDailyStatsModal();
        let view: any = uiState.dailyStatsView;
        expect(view.cards.map((c: any) => c.key)).toEqual(['2026-12-15', '2026-10-01']);
        expect(view.note).toContain('⏳');
        expect(view.note).toContain(FROM);
        deliverArchive();
        view = uiState.dailyStatsView;
        expect(view.cards.map((c: any) => c.key)).toEqual(['2026-12-15', '2026-10-01', '2026-09-30', '2026-06-10']);
        expect(view.note).toBeNull();
    });

    it('របាយការណ៍ប្រចាំខែ ៖ ខែចាស់មុនទាញ ➜ មិនគណនា · Excel/PDF បដិសេធ ➜ ក្រោយទាញ ➜ គណនាពេញ', async () => {
        attach();
        deliverWindow();
        const pending = buildMonthlyReport('2026-06');
        expect(pending.loaded).toBe(false);
        expect(pending.days).toHaveLength(0);
        expect(buildMonthlyReportView('2026-06').empty).toContain('⏳');
        expect(buildMonthlyReport('2026-12').loaded).toBe(true);
        uiState.monthlyReportMonth = '2026-06';
        uiState.toasts = [];
        await exportMonthlyReportAsExcel();
        exportMonthlyReportAsPDF();
        expect(uiState.toasts.filter((t: any) => String(t.msg).includes('⏳'))).toHaveLength(2);
        expect(uiState.pdfExportView).toBeNull();
        expect(firebaseState.dailyArchiveState).toBe('pending');
        deliverArchive();
        const report = buildMonthlyReport('2026-06');
        expect(report.loaded).toBe(true);
        expect(report.days.map((d: any) => d.date)).toEqual(['2026-06-10']);
        expect(report.totals.picked).toBe(2);
    });

    it('របាយការណ៍ប្រចាំខែ ៖ បើក ➜ បញ្ជីខែបន្ថែមខែចាស់ពេលទាញរួច', () => {
        attach();
        deliverWindow();
        uiState.monthlyReportMonth = '';
        openMonthlyReportModal();
        expect(uiState.monthlyReportMonths).toEqual(['2026-12', '2026-10']);
        uiState.monthlyReportMonth = '2026-12';
        deliverArchive();
        expect(uiState.monthlyReportMonths).toEqual(['2026-12', '2026-10', '2026-09', '2026-06']);
        expect(uiState.monthlyReportMonth).toBe('2026-12');
    });

    it('⛔ Reset «ទាំងអស់» មុនទាញថ្ងៃចាស់ ➜ មិនសួរ មិនសរសេរ · ក្រោយទាញ ➜ សួររាប់ថ្ងៃចាស់ផង', async () => {
        attach();
        deliverWindow();
        uiState.currentFilterMode = 'all';
        await resetPickupStats();
        expect(confirm).not.toHaveBeenCalled();
        expect(toastText()).toContain('មិនទាន់ Sync');
        expect(sdk.runTransaction).not.toHaveBeenCalled();
        expect(sdk.update).not.toHaveBeenCalled();
        expect(sdk.set).not.toHaveBeenCalled();
        expect(firebaseState.dailyArchiveState).toBe('pending');
        deliverArchive();
        await resetPickupStats();
        expect(confirm).toHaveBeenCalledTimes(1);
        const question = String((confirm as any).mock.calls[0][0]);
        expect(question).toContain('(2)');
        expect(question).toContain('(3)');
        expect(question).toContain('2 ថ្ងៃ');
        expect(sdk.runTransaction).not.toHaveBeenCalled();
    });

    it('Reset «ថ្ងៃនេះ» មិនរង់ចាំថ្ងៃចាស់ (ថ្ងៃនេះនៅក្នុងរយៈ ៣ ខែជានិច្ច)', async () => {
        attach();
        deliverWindow();
        uiState.currentFilterMode = 'today';
        await resetPickupStats();
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(String((confirm as any).mock.calls[0][0])).toContain('(1)');
        expect(firebaseState.dailyArchiveState).toBe('idle');
        expect(archiveRows(PICK)).toHaveLength(0);
    });

    it('⛔ ម៉ោងឧបករណ៍លឿនពេលភ្ជាប់ ➜ ថ្ងៃថ្មីៗធ្លាក់ក្រៅរយៈ ➜ អ្នកយាមចំនួនកញ្ចប់មិនរាយការណ៍ចន្លោះក្លែង (ចំណូលមកដល់ តែ «យករួច» នៅរង់ចាំ)', () => {
        vi.setSystemTime(new Date(NOW + 120 * 24 * 60 * 60 * 1000));
        (clock as any).resetServerClock();
        attach();
        expect(firebaseState.dailyWindowFrom).toBe('2027-02-01');
        vi.setSystemTime(new Date(NOW));
        (clock as any).acceptServerClockOffset(0, { epochMs: NOW, wallMs: Date.now(), monotonicMs: performance.now() }, false);
        deliverWindow();
        expect(keys(dataState.dailyRevenueData)).toEqual([]);
        requestDailyArchive();
        deliver(REV, archiveRows(REV));
        expect(dataState.dailyRevenueData['2026-12-15'].totalCount).toBe(4);
        expect(firebaseState.dailyArchiveState).toBe('pending');
        expect(checkPackageCountGuard(NOW)).toEqual([]);
        for (let at = NOW + 60000; at <= NOW + PACKAGE_GUARD_CONFIRM_MS; at += 60000) expect(checkPackageCountGuard(at)).toEqual([]);
        expect(captured.filter((c) => c.extra?.zone === 'money')).toHaveLength(0);
        deliver(PICK, archiveRows(PICK));
        expect(firebaseState.dailyArchiveState).toBe('ready');
        expect(dailyScopeLoaded('2026-12-15')).toBe(true);
    });

    it('⛔ សម្អាត isDeducted តាមកូនសោ ledger ៖ ថ្ងៃស្កេនចាស់មុនទាញ ➜ រំលង · ក្រោយទាញ ➜ ដំណើរការ', () => {
        const deletedAt = NOW - 60 * 60 * 1000;
        server[REV]['2026-06-10'].ded = { trashOld: { at: deletedAt, cod: 5, dod: 1, count: 1 } };
        server[REV]['2026-12-15'].ded = { trashNew: { at: deletedAt, cod: 1, dod: 0, count: 1 } };
        const trash = (id: string, scanDate: string) => ({
            id, trashReason: 'remove', deletedAt, scanDate, phone: '012', isFromDeletion: false,
            barcodes: [{ code: id.toUpperCase(), cod: 1, dod: 0, isClosed: false, isDeducted: false, createdAt: deletedAt - 1000 }]
        });
        attach();
        deliverWindow();
        dataState.deletedItems = [trash('trashOld', '2026-06-10'), trash('trashNew', '2026-12-15')] as any;
        runCleanupLedgerKeySweep();
        const paths = () => sdk.runTransaction.mock.calls.map((call: any[]) => call[0].path);
        expect(paths()).toEqual(['zoew_recently_deleted_cod_dod/trashNew']);
        requestDailyArchive();
        deliverArchive();
        runCleanupLedgerKeySweep();
        expect(paths()).toEqual(['zoew_recently_deleted_cod_dod/trashNew', 'zoew_recently_deleted_cod_dod/trashOld']);
    });

    it('⛔ បញ្ចូលបញ្ជី ZTO មុនទាញ «យករួច» ចាស់ ➜ រង់ចាំ · ថ្ងៃចាស់ទាញមិនបាន ➜ បដិសេធ (ការពារបញ្ចូលកញ្ចប់យករួចដែលបានលុបចោលម្តងទៀត)', async () => {
        attach();
        deliverWindow();
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = { rows: [{ barcode: 'OLD1', phone: '012', cod: 1, dod: 0, at: '2026-12-10 10:00:00' }], signedRows: [] } as any;
        const importing = importZtoListRows();
        expect(firebaseState.dailyArchiveState).toBe('pending');
        archiveRows(REV)[0].err?.(new Error('permission_denied'));
        await importing;
        expect(toastText()).toContain(VIEW_NOT_MEASURABLE_TEXT + ' — មិនអាចបញ្ចូលបានទេ');
        expect(toastText(), 'សារប្រាប់មូលហេតុ ៖ ទាញថ្ងៃចាស់មិនបាន').toContain('ទាញទិន្នន័យថ្ងៃមុន ' + FROM + ' មិនបាន');
        expect(confirm).not.toHaveBeenCalled();
        expect(sdk.runTransaction).not.toHaveBeenCalled();
        expect(sdk.set).not.toHaveBeenCalled();
        expect(sdk.update).not.toHaveBeenCalled();
        ztoState.ztoListSyncResult = null;
    });

    it('បញ្ចូលបញ្ជី ZTO ៖ ថ្ងៃចាស់មកដល់ពេលរង់ចាំ ➜ បន្ត · «យករួច» ចាស់ (OLD1) មិនបញ្ចូលម្តងទៀត · សួរតែកញ្ចប់ថ្មី · ចុចស្ទួនពេលរង់ចាំ ➜ មិនសួរពីរដង', async () => {
        attach();
        deliverWindow();
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = { rows: [], signedRows: [
            { barcode: 'OLD1', phone: '012', cod: 1, dod: 0, at: '2026-12-10 10:00:00', from: '' },
            { barcode: 'NEW9', phone: '017', cod: 1, dod: 0, at: '2026-12-10 11:00:00', from: '' }
        ], from: '2026-12-01', to: '2026-12-15', total: 2 } as any;
        const importing = importZtoListRows();
        await importZtoListRows();
        expect(toastText()).toContain('⏳ កំពុងទាញទិន្នន័យថ្ងៃមុន');
        expect(confirm).not.toHaveBeenCalled();
        deliverArchive();
        await importing;
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(String((confirm as any).mock.calls[0][0])).toContain('បញ្ចូល 1 កញ្ចប់ថ្មី');
        expect(sdk.runTransaction).not.toHaveBeenCalled();
        ztoState.ztoListSyncResult = null;
    });

    it('បញ្ចូលបញ្ជី ZTO ៖ បិទផ្ទាំង (បញ្ជីលែងមាន) ឬប្តូរវគ្គពេលរង់ចាំ ➜ មិនបន្ត', async () => {
        attach();
        deliverWindow();
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = { rows: [{ barcode: 'NEW9', phone: '017', cod: 1, dod: 0, at: '2026-12-10 10:00:00' }], signedRows: [] } as any;
        const closed = importZtoListRows();
        ztoState.ztoListSyncResult = null;
        deliverArchive();
        await closed;
        expect(confirm).not.toHaveBeenCalled();
        detachDatabaseListeners();
        attach();
        deliverWindow();
        ztoState.ztoListSyncResult = { rows: [{ barcode: 'NEW9', phone: '017', cod: 1, dod: 0, at: '2026-12-10 10:00:00' }], signedRows: [] } as any;
        const switched = importZtoListRows();
        firebaseState.authGeneration++;
        deliverArchive();
        await switched;
        expect(confirm).not.toHaveBeenCalled();
        ztoState.ztoListSyncResult = null;
    });

    it('បញ្ចូលបញ្ជី ZTO ៖ ថ្ងៃចាស់មិនឆ្លើយក្នុង DAILY_ARCHIVE_WAIT_MS ➜ ឈប់រង់ចាំ ➜ បដិសេធ', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(new Date(NOW));
        attach();
        deliverWindow();
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = { rows: [{ barcode: 'NEW9', phone: '017', cod: 1, dod: 0, at: '2026-12-10 10:00:00' }], signedRows: [] } as any;
        const importing = importZtoListRows();
        vi.advanceTimersByTime(DAILY_ARCHIVE_WAIT_MS - 1);
        await Promise.resolve();
        expect(toastText()).not.toContain('មិនអាចបញ្ចូលបានទេ');
        vi.advanceTimersByTime(2);
        await importing;
        expect(toastText()).toContain(VIEW_NOT_MEASURABLE_TEXT + ' — មិនអាចបញ្ចូលបានទេ');
        expect(toastText(), 'សារប្រាប់មូលហេតុ ៖ ថ្ងៃចាស់នៅកំពុងទាញ').toContain('កំពុងទាញទិន្នន័យថ្ងៃមុន ' + FROM);
        expect(confirm).not.toHaveBeenCalled();
        ztoState.ztoListSyncResult = null;
    });

    it('បញ្ចូលបញ្ជី ZTO ៖ ភ្ជាប់ថ្ងៃចាស់បរាជ័យភ្លាម (onValue បោះកំហុស) ➜ បដិសេធភ្លាម មិនរង់ចាំ DAILY_ARCHIVE_WAIT_MS', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(new Date(NOW));
        attach();
        deliverWindow();
        const onValue = sdk.onValue;
        sdk.onValue = (target: any, cb: any, err: any) => {
            if (target.end !== undefined) throw new Error('query refused');
            return onValue(target, cb, err);
        };
        ztoState.ztoListSyncInFlight = false;
        ztoState.ztoListSyncResult = { rows: [{ barcode: 'NEW9', phone: '017', cod: 1, dod: 0, at: '2026-12-10 10:00:00' }], signedRows: [] } as any;
        let done = false;
        const importing = importZtoListRows().then(() => { done = true; });
        for (let i = 0; i < 20 && !done; i++) await Promise.resolve();
        expect(firebaseState.dailyArchiveState).toBe('failed');
        expect(done).toBe(true);
        expect(toastText()).toContain(VIEW_NOT_MEASURABLE_TEXT + ' — មិនអាចបញ្ចូលបានទេ');
        expect(toastText(), 'សារប្រាប់មូលហេតុ ៖ ទាញថ្ងៃចាស់មិនបាន').toContain('ទាញទិន្នន័យថ្ងៃមុន ' + FROM + ' មិនបាន');
        expect(confirm).not.toHaveBeenCalled();
        vi.advanceTimersByTime(DAILY_ARCHIVE_WAIT_MS + 1);
        await importing;
        sdk.onValue = onValue;
        ztoState.ztoListSyncResult = null;
    });

    it('ហេតុផល ៖ «យករួច» ចាស់ (ធុងសំរាមលុបចោលរួច) មើលឃើញតែក្រោយទាញថ្ងៃចាស់ ➜ មុនទាញ កញ្ចប់ Sign ក្នុង ZTO ហាក់ដូចជាថ្មី', () => {
        attach();
        deliverWindow();
        const signedRows = [{ barcode: 'OLD1', phone: '012', cod: 10, dod: 0, at: '2026-12-10 10:00:00', from: '' }];
        const range = { from: '2026-12-01', to: '2026-12-15' };
        const partial = classifyZtoListRows([], [], [], signedRows, range, dataState.dailyPickupData);
        expect(partial.fresh.map((r: any) => r.key)).toEqual([barcodeRegistryKey('OLD1')]);
        requestDailyArchive();
        deliverArchive();
        const full = classifyZtoListRows([], [], [], signedRows, range, dataState.dailyPickupData);
        expect(full.fresh).toHaveLength(0);
        expect(full.skipped.some((r: any) => r.key === barcodeRegistryKey('OLD1') && r.skip === 'too-old-purged')).toBe(true);
    });

    it('បើកផ្ទាំងបញ្ជី ZTO ➜ ទាញថ្ងៃចាស់ភ្លាម · មើលជាមុន «វាស់មិនបាន» ➜ ថ្ងៃចាស់មកដល់ ➜ មើលជាមុនឡើងវិញដោយខ្លួនឯង', () => {
        appLocalStore.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, fastMode: true,
            url: window.location.origin + '/.netlify/functions/zto-order-detail?barcode={barcode}' }));
        appLocalStore.setItem('zoew_zto_listsync_v1', '1');
        registerModalMeta('ztoListSyncModal', {} as any);
        try {
            attach();
            deliverWindow();
            openZtoListSyncModal();
            expect(uiState.modalDisplay.ztoListSyncModal).toBe('flex');
            expect(firebaseState.dailyArchiveState).toBe('pending');
            ztoState.ztoListSyncResult = { rows: [{ barcode: 'NEW9', phone: '017', cod: 1, dod: 0, at: '2026-12-14 10:00:00', ztoClosed: null, skip: '' }],
                signedRows: [], from: '2026-12-01', to: '2026-12-15', total: 1 } as any;
            renderZtoListSyncPreview();
            expect((ztoState.ztoListPreview as any).groups[0].title).toContain(VIEW_NOT_MEASURABLE_TEXT);
            deliverArchive();
            expect((ztoState.ztoListPreview as any).groups[0].title).not.toContain(VIEW_NOT_MEASURABLE_TEXT);
            expect((ztoState.ztoListPreview as any).groups[0].title).toContain('(1)');
        } finally {
            ztoState.ztoListSyncResult = null;
            try { closeModal('ztoListSyncModal'); } catch {}
            unregisterModalMeta('ztoListSyncModal');
        }
    });
});
