import { pairRefusedByOldServer } from './helpers/old-server-pair';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fields = vi.hoisted(() => ({} as Record<string, string>));
vi.mock('../../../../ZoeW/src/app/refs', async (original) => {
    const real: any = await original();
    return { ...real, fieldValue: (name: string) => fields[name] || '', setFieldValue: (name: string, value: string) => { fields[name] = value; }, focusField: () => {} };
});

import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { DB_LISTENER_KEY_MONTHLY_REVENUE, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { openManualAdjustModal, submitManualAdjustment } from '../../../../ZoeW/src/features/stats-modals';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { buildMonthlyReport } from '../../../../ZoeW/src/features/monthly-report';

const OLD_DAY = '2026-07-15';
const OLD_MONTH = OLD_DAY.slice(0, 7);
const KEPT = ['2026-08', '2026-09', '2026-10'];
const DAILY = 'zoew_daily_revenue_cod_dod/' + OLD_DAY;
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
type Pending = { path: string; update: (value: any) => any; resolve: (value: any) => void };
let pending: Pending[];
let server: Record<string, any>;
let confirmText: string[];
let captured: any[];
const savedFb = firebaseState.fb;
const savedPending = new Set(dbListenerPendingPaths);
const savedFailed = new Set(dbListenerFailedPaths);
const clone = (value: any) => value === undefined ? undefined : structuredClone(value);
const flush = async () => { for (let i = 0; i < 12; i++) await vi.advanceTimersByTimeAsync(0); };

function fill(cod = '5', dod = '1.25', count = '1') {
    fields.manualDateInput = OLD_DAY;
    fields.manualCodChangeInput = cod;
    fields.manualDodChangeInput = dod;
    fields.manualCountChangeInput = count;
}

function ledgerMonths(months: string[]) {
    return Object.fromEntries(months.map((m) => [m, { codDollar: 1, dodDollar: 0, totalCount: 1 }]));
}

async function settleAll() {
    for (let round = 0; round < 8; round++) {
        await flush();
        const batch = pending.splice(0);
        if (!batch.length) break;
        batch.forEach(({ path, update, resolve }) => {
            const next = update(clone(server[path]));
            if (next !== undefined) server[path] = clone(next);
            resolve({ committed: next !== undefined, snapshot: { val: () => clone(server[path]) } });
        });
    }
    await flush();
}

beforeEach(() => {
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
    vi.useFakeTimers();
    confirmText = [];
    captured = [];
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('confirm', (text: string) => { confirmText.push(String(text)); return true; });
    (window as any).ZoeErrors = { capture: (error: any, extra: any) => { captured.push({ error, extra }); } };
    pending = [];
    server = { [DAILY]: { codDollar: 10, dodDollar: 2, totalCount: 2 }, [MONTHLY]: ledgerMonths(KEPT) };
    firebaseState.authGeneration++;
    firebaseState.db = { name: 'manual-adjust-old-month' } as any;
    firebaseState.dbRefDailyRevenue = { path: DAILY.split('/')[0] } as any;
    firebaseState.dbRefMonthlyRevenue = { path: MONTHLY } as any;
    firebaseState.fb = {
        __supabase: true,   /* ថ្ងៃ និងខែជា transaction ពីរ = ផ្លូវ Supabase · Firebase សរសេរតែម្តង ៖ manual-adjust-atomic.test.ts */
        ref: (_db: any, path: string) => ({ path }),
        runTransaction: (ref: any, update: (value: any) => any) => pairRefusedByOldServer(update) || new Promise((resolve) => { pending.push({ path: ref.path, update, resolve }); })
    } as any;
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    dataState.dailyRevenueData = { [OLD_DAY]: clone(server[DAILY]) };
    dataState.monthlyRevenueData = clone(server[MONTHLY]);
    uiState.toasts = [];
    viewState.manualAdjustBusy = false;
    registerModalMeta('manualAdjustModal', {});
    openManualAdjustModal();
    fill();
});

afterEach(() => {
    firebaseState.fb = savedFb;
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    savedPending.forEach((key) => dbListenerPendingPaths.add(key));
    savedFailed.forEach((key) => dbListenerFailedPaths.add(key));
    delete (window as any).ZoeErrors;
    closeModal('manualAdjustModal');
    unregisterModalMeta('manualAdjustModal');
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('កែស្ថិតិដោយដៃលើខែចាស់ជាង ៣ ខែដែលសរុបប្រចាំខែរក្សាទុក', () => {
    it('រក្សាទុកក្នុងថ្ងៃតែម្តង គ្មានខែក្លែងក្នុង memory សារពិត និងគ្មាន Sentry money', async () => {
        submitManualAdjustment();
        expect(confirmText).toHaveLength(1);
        expect(confirmText[0]).not.toContain('មិនត្រូវបានរក្សាទុក');
        expect(confirmText[0]).toContain(OLD_DAY);
        await settleAll();
        expect(server[DAILY]).toMatchObject({ codDollar: 15, dodDollar: 3.25, totalCount: 3 });
        expect(Object.keys(server[MONTHLY]).sort()).toEqual(KEPT);
        expect(Object.keys(dataState.monthlyRevenueData).sort()).toEqual(KEPT);
        expect(buildMonthlyReport(OLD_MONTH).ledger).toBeNull();
        expect(buildMonthlyReport(OLD_MONTH).mismatch).toBe(false);
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(true);
        expect(uiState.toasts.some((toast: any) => toast.msg.includes('មិនទាន់រក្សាទុកពេញលេញ'))).toBe(false);
        expect(captured.filter((entry) => entry.extra && entry.extra.zone === 'money')).toHaveLength(0);
        expect(viewState.manualAdjustBusy).toBe(false);
    });

    it('ថ្ងៃបដិសេធគ្រប់លើក៖ គ្មាន ✅ ហើយ memory ថ្ងៃត្រឡប់ទៅដើម', async () => {
        submitManualAdjustment();
        for (let round = 0; round < 8; round++) {
            await flush();
            pending.splice(0).forEach(({ path, resolve }) => {
                expect(path).not.toBe(MONTHLY);
                resolve({ committed: false });
            });
        }
        await flush();
        expect(server[DAILY]).toMatchObject({ codDollar: 10, dodDollar: 2, totalCount: 2 });
        expect(dataState.dailyRevenueData[OLD_DAY]).toMatchObject({ codDollar: 10, dodDollar: 2, totalCount: 2 });
        expect(Object.keys(dataState.monthlyRevenueData).sort()).toEqual(KEPT);
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(false);
        expect(uiState.toasts.some((toast: any) => toast.msg.includes('មិនទាន់រក្សាទុកពេញលេញ'))).toBe(true);
        expect(viewState.manualAdjustBusy).toBe(false);
    });

    it('ការសរសេរលើកទី ១ មិនចុះ ➜ សរសេរផ្នែកដែលខ្វះម្តងទៀត មុនបង្ហាញ ✅', async () => {
        submitManualAdjustment();
        await flush();
        expect(pending.map(({ path }) => path)).toEqual([DAILY]);
        pending.shift()!.resolve({ committed: false });
        await settleAll();
        expect(server[DAILY]).toMatchObject({ codDollar: 15, dodDollar: 3.25, totalCount: 3 });
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(true);
        expect(captured).toHaveLength(0);
    });

    it('server មានតិចជាងចំនួនដែលដក (ឧបករណ៍ផ្សេងដកមុន) ➜ ដកបានត្រឹមអ្វីដែលមាន · គ្មាន ✅', async () => {
        fill('-5', '-1.5', '-1');
        server[DAILY] = { codDollar: 3, dodDollar: 1, totalCount: 1 };
        submitManualAdjustment();
        await settleAll();
        expect(server[DAILY]).toMatchObject({ codDollar: 0, dodDollar: 0, totalCount: 0 });
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(false);
        expect(uiState.toasts.some((toast: any) => toast.msg.includes('មិនទាន់រក្សាទុកពេញលេញ'))).toBe(true);
        expect(viewState.manualAdjustBusy).toBe(false);
    });

    it('ទិដ្ឋភាពខែមិនទាន់ Sync៖ មិនសរសេរ (មិនដឹងថាខែនៅរក្សាទុកឬអត់)', () => {
        dbListenerPendingPaths.add(DB_LISTENER_KEY_MONTHLY_REVENUE);
        submitManualAdjustment();
        expect(pending).toHaveLength(0);
        expect(viewState.manualAdjustBusy).toBe(false);
        expect(confirmText).toHaveLength(0);
        expect(dataState.dailyRevenueData[OLD_DAY]).toEqual({ codDollar: 10, dodDollar: 2, totalCount: 2 });
    });

    it('ខែដែលនៅរក្សាទុក៖ ផ្លូវដើម (ថ្ងៃ + ខែ) មិនប្រែ', async () => {
        fields.manualDateInput = '2026-10-02';
        dataState.dailyRevenueData['2026-10-02'] = { codDollar: 0, dodDollar: 0, totalCount: 0 };
        submitManualAdjustment();
        expect(confirmText).toHaveLength(0);
        await settleAll();
        expect(server[MONTHLY]['2026-10']).toMatchObject({ codDollar: 6, dodDollar: 1.25, totalCount: 2 });
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(true);
    });
});
