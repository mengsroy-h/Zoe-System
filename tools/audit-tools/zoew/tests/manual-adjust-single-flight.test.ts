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
import { DB_LISTENER_KEY_DAILY_REVENUE, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { openManualAdjustModal, submitManualAdjustment } from '../../../../ZoeW/src/features/stats-modals';
import { clearSensitiveModalFields } from '../../../../ZoeW/src/features/session';

const DAY = '2026-10-23';
const MONTH = DAY.slice(0, 7);
const DAILY = 'zoew_daily_revenue_cod_dod/' + DAY;
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
type Pending = { path: string; update: (value: any) => any; resolve: (value: any) => void };
let pending: Pending[];
let server: Record<string, any>;
const savedFb = firebaseState.fb;
const clone = (value: any) => value === undefined ? undefined : structuredClone(value);
const flush = async () => { for (let i = 0; i < 12; i++) await vi.advanceTimersByTimeAsync(0); };

function fill() {
    fields.manualDateInput = DAY;
    fields.manualCodChangeInput = '5';
    fields.manualDodChangeInput = '1.25';
    fields.manualCountChangeInput = '1';
}

function commit(batch = pending.splice(0)) {
    batch.forEach(({ path, update, resolve }) => {
        const next = update(clone(server[path]));
        if (next !== undefined) server[path] = clone(next);
        resolve({ committed: next !== undefined, snapshot: { val: () => clone(server[path]) } });
    });
}

beforeEach(() => {
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
    vi.useFakeTimers();
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('confirm', () => true);
    pending = [];
    server = { [DAILY]: { codDollar: 10, dodDollar: 2, totalCount: 2 }, [MONTHLY]: { [MONTH]: { codDollar: 10, dodDollar: 2, totalCount: 2 } } };
    firebaseState.authGeneration++;
    firebaseState.db = { name: 'manual-adjust' } as any;
    firebaseState.dbRefDailyRevenue = { path: DAILY.split('/')[0] } as any;
    firebaseState.dbRefMonthlyRevenue = { path: MONTHLY } as any;
    firebaseState.fb = {
        __supabase: true,   /* ថ្ងៃ និងខែជា transaction ពីរ = ផ្លូវ Supabase · Firebase សរសេរតែម្តង ៖ manual-adjust-atomic.test.ts */
        ref: (_db: any, path: string) => ({ path }),
        runTransaction: (ref: any, update: (value: any) => any) => pairRefusedByOldServer(update) || new Promise((resolve) => { pending.push({ path: ref.path, update, resolve }); })
    } as any;
    dataState.dailyRevenueData = { [DAY]: clone(server[DAILY]) };
    dataState.monthlyRevenueData = clone(server[MONTHLY]);
    uiState.toasts = [];
    viewState.manualAdjustBusy = false;
    openManualAdjustModal();
    fill();
});

afterEach(() => {
    firebaseState.fb = savedFb;
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('កែស្ថិតិដោយដៃ៖ មួយប្រតិបត្តិការកំពុងរង់ចាំ', () => {
    it('ប្តូរទៅ ZTO ឬដក Lookup ក្រោយបើក modal ៖ ចុចរក្សាទុកមិនសរសេរ និងប្រាប់សោ', async () => {
        for (const cfg of [{ enabled: true, fastMode: true, url: 'https://zoew.netlify.app/.netlify/functions/zto-order-detail?barcode={barcode}' }, null]) {
            openManualAdjustModal();
            fill();
            if (cfg) localStorage.setItem('zoew_lookup_api_config', JSON.stringify(cfg)); else localStorage.removeItem('zoew_lookup_api_config');
            uiState.toasts = [];
            submitManualAdjustment();
            await flush();
            expect(pending).toHaveLength(0);
            expect(viewState.manualAdjustBusy).toBe(false);
            expect(JSON.stringify(uiState.toasts)).toContain('🔒');
            localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
        }
        expect(server[DAILY]).toMatchObject({ codDollar: 10, dodDollar: 2, totalCount: 2 });
    });

    it('ចុចស្ទួន និងបើក modal ឡើងវិញ ខណៈបណ្តាញយឺត៖ ប្រាក់/ចំនួនបូកតែម្តង', async () => {
        submitManualAdjustment();
        submitManualAdjustment();
        await flush();
        expect(pending).toHaveLength(2);
        expect(viewState.manualAdjustBusy).toBe(true);
        openManualAdjustModal();
        fill();
        submitManualAdjustment();
        await flush();
        expect(viewState.manualAdjustBusy).toBe(true);
        expect(pending).toHaveLength(2);
        commit();
        await flush();
        expect(server[DAILY]).toMatchObject({ codDollar: 15, dodDollar: 3.25, totalCount: 3 });
        expect(server[MONTHLY][MONTH]).toMatchObject({ codDollar: 15, dodDollar: 3.25, totalCount: 3 });
        expect(viewState.manualAdjustBusy).toBe(false);
    });

    it('ការផ្ទៀងលេខពិតបោះកំហុស ➜ ប្រាប់ថាមិនទាន់រក្សាទុកពេញលេញ ហើយប៊ូតុងប្រើវិញបាន', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        submitManualAdjustment();
        const broken = pending.splice(0);
        firebaseState.fb = { ...firebaseState.fb, runTransaction: () => { throw new Error('ledger unavailable'); }, get: async () => { throw new Error('ledger unavailable'); } } as any;
        broken.forEach(({ resolve }) => resolve({ committed: false, snapshot: { get val() { throw new Error('unreadable'); } } }));
        let said = '';
        for (let second = 0; second < 120; second++) { await vi.advanceTimersByTimeAsync(1000); said += JSON.stringify(uiState.toasts); }
        expect([viewState.manualAdjustBusy, said.includes('⚠️ ការកែប្រែមិនទាន់រក្សាទុកពេញលេញ'), said.includes('✅')]).toEqual([false, true, false]);
        expect(server[DAILY]).toMatchObject({ codDollar: 10, dodDollar: 2, totalCount: 2 });
        vi.mocked(console.error).mockRestore();
    });

    it.each([['manualCodChangeInput', '-7710000', 'COD -$7710000'], ['manualDodChangeInput', '7710000', 'DOD $7710000'], ['manualCountChangeInput', '-7710000', 'ចំនួនកញ្ចប់ -7710000']])(
        'លេខធំខុសធម្មតាក្នុង %s (%s) ➜ បដិសេធ ហើយសារបង្ហាញលេខ និងសញ្ញាដូចដែលវាយ', async (field, value, shown) => {
            fields[field] = value;
            submitManualAdjustment();
            await flush();
            expect(pending).toHaveLength(0);
            expect(uiState.toasts.map((t: any) => t.msg)).toEqual([expect.stringContaining('⚠️ ' + shown + ' ធំខុសធម្មតា')]);
        });

    it('ដកពីថ្ងៃចាស់ដែលឧបករណ៍មិនទាន់ទាញមក ➜ មិនបដិសេធដោយខ្លួនឯង · Server គិតពីលេខពិត', async () => {
        firebaseState.dailyWindowFrom = '2026-10-24'; firebaseState.dailyArchiveState = 'off' as any;
        dataState.dailyRevenueData = {};
        fields.manualCodChangeInput = '-5'; fields.manualDodChangeInput = '0'; fields.manualCountChangeInput = '0';
        try {
            submitManualAdjustment();
            await flush();
            expect(uiState.toasts.map((t: any) => t.msg).filter((m: string) => m.includes('មានតែ'))).toEqual([]);
            expect(pending.map((p) => p.path)).toContain(DAILY);
            commit();
            await flush();
            expect(server[DAILY]).toMatchObject({ codDollar: 5, dodDollar: 2, totalCount: 2 });
        } finally { firebaseState.dailyWindowFrom = '' as any; }
    });

    it('ប្រតិបត្តិការចប់៖ អាចចាប់ផ្តើមការកែថ្មីបាន', async () => {
        submitManualAdjustment();
        await flush();
        commit();
        await flush();
        expect(viewState.manualAdjustBusy).toBe(false);
        openManualAdjustModal();
        fill();
        submitManualAdjustment();
        await flush();
        expect(pending).toHaveLength(2);
        commit();
        await flush();
        expect(server[DAILY]).toMatchObject({ codDollar: 20, dodDollar: 4.5, totalCount: 4 });
    });

    it('ប្តូរវគ្គ៖ ដោះ busy ចាស់ តែចម្លើយចាស់មិនដោះ busy របស់ការកែថ្មី', async () => {
        submitManualAdjustment();
        await flush();
        const old = pending.splice(0);
        firebaseState.authGeneration++;
        clearSensitiveModalFields();
        expect(viewState.manualAdjustBusy).toBe(false);
        openManualAdjustModal();
        fill();
        submitManualAdjustment();
        await flush();
        expect(pending).toHaveLength(2);
        commit(old);
        await flush();
        expect(viewState.manualAdjustBusy).toBe(true);
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(false);
        commit();
        await flush();
        expect(viewState.manualAdjustBusy).toBe(false);
    });

    it('ថ្ងៃបានបូក តែខែបដិសេធគ្រប់លើក៖ សារមិនណែនាំឱ្យបូកប្រតិបត្តិការដដែលម្តងទៀត', async () => {
        submitManualAdjustment();
        await flush();
        const first = pending.splice(0);
        commit(first.filter((operation) => operation.path === DAILY));
        first.filter((operation) => operation.path === MONTHLY).forEach(({ resolve }) => resolve({ committed: false }));
        for (let i = 0; i < 16 && viewState.manualAdjustBusy; i++) {
            await flush();
            pending.splice(0).forEach(({ path, resolve }) => {
                expect(path).toBe(MONTHLY);
                resolve({ committed: false });
            });
            await flush();
            if (viewState.manualAdjustBusy) await vi.advanceTimersByTimeAsync(1500);
        }
        await flush();
        expect(viewState.manualAdjustBusy).toBe(false);
        expect(server[DAILY]).toMatchObject({ codDollar: 15, dodDollar: 3.25, totalCount: 3 });
        expect(server[MONTHLY][MONTH]).toMatchObject({ codDollar: 10, dodDollar: 2, totalCount: 2 });
        const warning = uiState.toasts.find((toast: any) => toast.msg.includes('ការកែប្រែមិនទាន់រក្សាទុកពេញលេញ'));
        expect(warning).toBeDefined();
        expect(warning!.msg).not.toContain('សាកល្បងម្ដងទៀត');
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(false);
    });

    it('ខែបដិសេធភ្លាមៗ រួចទទួលក្រោយ 1.5 វិនាទី (A1063) ➜ បូកខែម្តងគត់ · ប្រាប់ជោគជ័យ', async () => {
        submitManualAdjustment();
        await flush();
        const first = pending.splice(0);
        commit(first.filter((operation) => operation.path === DAILY));
        first.filter((operation) => operation.path === MONTHLY).forEach(({ resolve }) => resolve({ committed: false }));
        for (await flush(); pending.length; await flush()) pending.splice(0).forEach(({ resolve }) => resolve({ committed: false }));
        expect(viewState.manualAdjustBusy, 'ចាំខែ មិនទាន់ប្រាប់ថាខុស').toBe(true);
        await vi.advanceTimersByTimeAsync(1500);
        expect(pending.map(({ path }) => path)).toEqual([MONTHLY]);
        commit(pending.splice(0));
        await flush();
        expect(viewState.manualAdjustBusy).toBe(false);
        expect(server[MONTHLY][MONTH]).toMatchObject({ codDollar: 15, dodDollar: 3.25, totalCount: 3 });
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(true);
    });

    for (const [field, value] of [
        ['manualCodChangeInput', '1e309'],
        ['manualDodChangeInput', '-1e309'],
        ['manualCodChangeInput', '100000000000000'],
        ['manualCountChangeInput', '1.5'],
        ['manualCountChangeInput', '9007199254740992']
    ]) {
        it(`លេខមិនអាចគណនាបានត្រឹមត្រូវ ${field}=${value}៖ បដិសេធមុនសរសេរ`, () => {
            fields[field] = value;
            submitManualAdjustment();
            expect(pending).toHaveLength(0);
            expect(viewState.manualAdjustBusy).toBe(false);
            expect(alert).toHaveBeenCalledTimes(1);
            expect(dataState.dailyRevenueData[DAY]).toEqual({ codDollar: 10, dodDollar: 2, totalCount: 2 });
        });
    }

    it('ចំនួនតាមទម្រង់ដែល input number ទទួល៖ 1e2 មានន័យថា ១០០ កញ្ចប់', async () => {
        fields.manualCountChangeInput = '1e2';
        submitManualAdjustment();
        await flush();
        commit();
        await flush();
        expect(server[DAILY]).toMatchObject({ totalCount: 102 });
        expect(server[MONTHLY][MONTH]).toMatchObject({ totalCount: 102 });
    });
});

describe('A867 · លុយ ៖ លេខ Barcode ស្កេនចូលប្រអប់កែស្ថិតិ', () => {
    const CASES = [['manualCodChangeInput', '77130500000012'], ['manualDodChangeInput', '-77130500000012'], ['manualCountChangeInput', '77130500000012'], ['manualCodChangeInput', '100000.01'], ['manualCountChangeInput', '-100001']];

    beforeEach(() => { registerModalMeta('manualAdjustModal', {}); openManualAdjustModal(); fill(); });
    afterEach(() => unregisterModalMeta('manualAdjustModal'));

    for (const [field, value] of CASES) {
        it('⛔ ' + field + ' = ' + value + ' ➜ មិនសរសេរ · ផ្ទាំងនៅបើក · ប្រាប់មូលហេតុ', async () => {
            fields[field] = value;
            uiState.toasts = [];
            submitManualAdjustment();
            await flush();
            expect(pending).toHaveLength(0);
            expect(viewState.manualAdjustBusy).toBe(false);
            expect(uiState.modalDisplay.manualAdjustModal).toBe('flex');
            expect(uiState.toasts.map((t: any) => t.msg).join(' ')).toContain('ធំខុសធម្មតា');
            expect(server[DAILY]).toEqual({ codDollar: 10, dodDollar: 2, totalCount: 2 });
        });
    }

    it('ទិសផ្ទុយ ៖ ត្រឹម 100000 (បូក · ដក) ➜ សរសេរធម្មតា', async () => {
        dataState.dailyRevenueData = { [DAY]: { codDollar: 10, dodDollar: 100000, totalCount: 2 } };
        Object.assign(fields, { manualCodChangeInput: '100000', manualDodChangeInput: '-100000', manualCountChangeInput: '100000' });
        submitManualAdjustment();
        await flush();
        expect(pending.length).toBeGreaterThan(0);
    });
});

describe('A873 · លុយ ៖ ដកលើសចំនួនដែលស្ថិតិថ្ងៃនោះមាន', () => {
    beforeEach(() => {
        registerModalMeta('manualAdjustModal', {});
        dbListenerPendingPaths.clear();
        dbListenerFailedPaths.clear();
        openManualAdjustModal();
        fill();
    });
    afterEach(() => unregisterModalMeta('manualAdjustModal'));

    const adjust = async (cod: string, dod: string, count: string, date = DAY) => {
        Object.assign(fields, { manualDateInput: date, manualCodChangeInput: cod, manualDodChangeInput: dod, manualCountChangeInput: count });
        uiState.toasts = [];
        submitManualAdjustment();
        await flush();
        return uiState.toasts.map((t: any) => t.msg).join(' ');
    };

    for (const [cod, dod, count, says] of [['-10.01', '', '2', '$10.00'], ['5', '-2.5', '', '$2.00'], ['', '', '-3', '2 កញ្ចប់']]) {
        it('⛔ COD ' + (cod || 0) + ' · DOD ' + (dod || 0) + ' · ចំនួន ' + (count || 0) + ' ➜ មិនសរសេរ (សូម្បីប្រអប់ផ្សេងដែលត្រូវ) · ផ្ទាំងនៅបើក · ប្រាប់ចំនួនដែលមាន', async () => {
            const said = await adjust(cod, dod, count);
            expect(pending).toHaveLength(0);
            expect(viewState.manualAdjustBusy).toBe(false);
            expect(uiState.modalDisplay.manualAdjustModal).toBe('flex');
            expect(said).toContain(DAY);
            expect(said).toContain(says);
            expect(dataState.dailyRevenueData[DAY]).toEqual({ codDollar: 10, dodDollar: 2, totalCount: 2 });
        });
    }

    it('⛔ ថ្ងៃដែលគ្មានស្ថិតិ ➜ ដកមិនបាន ហើយមិនបង្កើតថ្ងៃនោះ', async () => {
        expect(await adjust('-1', '', '', '2026-10-20')).toContain('$0.00');
        expect(pending).toHaveLength(0);
        expect(dataState.dailyRevenueData['2026-10-20']).toBeUndefined();
    });

    it('ទិសផ្ទុយ ៖ ដកអស់គត់ (10 · 2 · 2) ➜ ថ្ងៃ និងខែនៅ 0 ពិត', async () => {
        await adjust('-10', '-2', '-2');
        commit();
        await flush();
        expect(server[DAILY]).toMatchObject({ codDollar: 0, dodDollar: 0, totalCount: 0 });
        expect(server[MONTHLY][MONTH]).toMatchObject({ codDollar: 0, dodDollar: 0, totalCount: 0 });
        expect(uiState.toasts.some((toast: any) => /^✅/.test(toast.msg))).toBe(true);
    });

    it('ទិសផ្ទុយ ៖ ស្ថិតិថ្ងៃមិនទាន់ Sync ➜ មិនវិនិច្ឆ័យពីលេខចាស់ (Server សម្រេច)', async () => {
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DAILY_REVENUE);
        try {
            server[DAILY] = { codDollar: 50, dodDollar: 2, totalCount: 2 };
            await adjust('-20', '', '');
            expect(pending.length).toBeGreaterThan(0);
        } finally { dbListenerPendingPaths.clear(); }
    });
});

describe('A1073 · លុយ ៖ ថ្ងៃ និងខែក្នុងការសរសេរតែមួយ', () => {
    type Paired = { update: any; resolve: (value: any) => void; reject: (error: any) => void };
    let sent: Paired[];
    beforeEach(() => {
        sent = [];
        firebaseState.fb = { ...firebaseState.fb, runTransaction: (ref: any, update: any) => new Promise((resolve, reject) => {
            expect([ref.path, update.txPartner?.path, update.txPartner?.required]).toEqual([DAILY, MONTHLY, true]);
            sent.push({ update, resolve, reject });
        }) } as any;
    });
    /** Server ពិត ៖ ទាំងពីរចុះ ឬគ្មានអ្វីចុះ។ */
    const land = ({ update, resolve }: Paired) => {
        const day = update(clone(server[DAILY])), months = day === undefined ? undefined : update.txPartner.next(clone(server[MONTHLY]));
        if (months !== undefined) Object.assign(server, { [DAILY]: clone(day), [MONTHLY]: clone(months) });
        resolve({ committed: months !== undefined, partner: months !== undefined, snapshot: { val: () => clone(server[DAILY]) } });
    };
    const money = (record: any) => [record.codDollar, record.dodDollar, record.totalCount];
    const books = () => [server[DAILY], server[MONTHLY][MONTH]].map(money);
    const shown = () => [dataState.dailyRevenueData[DAY], dataState.monthlyRevenueData[MONTH]].map(money);
    const told = () => uiState.toasts.map((toast: any) => toast.msg);

    it('ចុចស្ទួនបីដង ➜ សំណើមួយ · ថ្ងៃ និងខែបូកម្តង · ✅ ម្តង', async () => {
        submitManualAdjustment(); submitManualAdjustment();
        openManualAdjustModal(); fill(); submitManualAdjustment();
        await flush();
        expect(sent).toHaveLength(1);
        expect(shown(), 'អេក្រង់ឃើញភ្លាម').toEqual([[15, 3.25, 3], [15, 3.25, 3]]);
        land(sent[0]);
        await flush();
        expect([books(), told().filter((text: string) => text.startsWith('✅')).length, viewState.manualAdjustBusy]).toEqual([[[15, 3.25, 3], [15, 3.25, 3]], 1, false]);
    });

    it('បណ្តាញយឺតលើស 15 វិនាទី ➜ ប្រាប់ឲ្យរង់ចាំម្តង · បញ្ចូលស្ទួនមិនបាន · ចម្លើយយឺតនៅតែបូកម្តង', async () => {
        submitManualAdjustment();
        await vi.advanceTimersByTimeAsync(14_000);
        expect(told().filter((text: string) => text.includes('សូមកុំបញ្ចូលម្តងទៀត'))).toEqual([]);
        await vi.advanceTimersByTimeAsync(2_000);
        expect([told().filter((text: string) => text.includes('សូមកុំបញ្ចូលម្តងទៀត')).length, viewState.manualAdjustBusy]).toEqual([1, true]);
        openManualAdjustModal(); fill(); submitManualAdjustment();
        await flush();
        expect(sent).toHaveLength(1);
        land(sent[0]);
        await flush();
        expect([books(), viewState.manualAdjustBusy]).toEqual([[[15, 3.25, 3], [15, 3.25, 3]], false]);
    });

    it('Server មានសំណើនេះរួច (ចម្លើយដំបូងបាត់) ➜ មិនបូកពីរដង · ✅', async () => {
        submitManualAdjustment();
        await flush();
        const day = sent[0].update(clone(server[DAILY])), months = sent[0].update.txPartner.next(clone(server[MONTHLY]));
        Object.assign(server, { [DAILY]: clone(day), [MONTHLY]: clone(months) });
        land(sent[0]);
        await flush();
        expect([books(), told().some((text: string) => text.startsWith('✅'))]).toEqual([[[15, 3.25, 3], [15, 3.25, 3]], true]);
    });

    it.each([['not-applied', 'permission_denied'], ['unknown', 'DISCONNECT']])('បរាជ័យ (%s) ➜ អេក្រង់ត្រឡប់លេខដើម · ⚠️ · គ្មាន ✅ · មិនធ្វើពីរជំហាន', async (txOutcome, code) => {
        submitManualAdjustment();
        for (await flush(); sent.length; await flush()) sent.splice(0).forEach(({ reject }) => reject(Object.assign(new Error(code), { code, txOutcome })));
        expect([books(), shown()]).toEqual([[[10, 2, 2], [10, 2, 2]], [[10, 2, 2], [10, 2, 2]]]);
        expect([told().some((text: string) => text.startsWith('✅')), told().filter((text: string) => text.includes('មិនទាន់រក្សាទុកពេញលេញ')).length, viewState.manualAdjustBusy]).toEqual([false, 1, false]);
    });

    it('Server មានតិចជាងចំនួនដែលដក ➜ ថ្ងៃ និងខែដកស្មើគ្នាត្រឹមអ្វីដែលថ្ងៃមាន · ⚠️', async () => {
        Object.assign(fields, { manualCodChangeInput: '-8', manualDodChangeInput: '', manualCountChangeInput: '' });
        submitManualAdjustment();
        await flush();
        Object.assign(server, { [DAILY]: { codDollar: 3, dodDollar: 2, totalCount: 2 }, [MONTHLY]: { [MONTH]: { codDollar: 40, dodDollar: 2, totalCount: 2 } } });
        land(sent[0]);
        await flush();
        expect([books(), told().some((text: string) => text.startsWith('✅'))]).toEqual([[[0, 2, 2], [37, 2, 2]], false]);
    });

    it('ចាកចេញមុនចម្លើយ ➜ គ្មានសារ ហើយមិនដោះសោរបស់ការកែថ្មី', async () => {
        submitManualAdjustment();
        await flush();
        const [old] = sent.splice(0);
        firebaseState.authGeneration++;
        clearSensitiveModalFields();
        openManualAdjustModal(); fill();
        uiState.toasts = [];
        submitManualAdjustment();
        await flush();
        land(old);
        await flush();
        expect([sent.length, viewState.manualAdjustBusy, told().some((text: string) => /^[✅⚠]/u.test(text))]).toEqual([1, true, false]);
        land(sent[0]);
        await flush();
        expect(viewState.manualAdjustBusy).toBe(false);
    });
});
