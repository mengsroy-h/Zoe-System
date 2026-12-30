/**
 * ⛔ Firebase ៖ «កែប្រែ COD, DOD & កញ្ចប់ដោយដៃ» ចុះថ្ងៃ និងខែ **ក្នុងការសរសេរតែមួយ** (A1017) ៖ `increment()` លើថ្ងៃ និងខែ + ឈ្មោះការកែក្នុង `ops`
 *    + បង្កាន់ដៃ `zoew_write_receipts` ➜ ទូរស័ព្ទបិទត្រង់ណាក៏ដោយ ថ្ងៃ និងខែស្មើគ្នា ហើយបូកម្តងគត់ (ឬមិនបូកទាំងពីរ)។
 *    ធ្លាប់ ៖ transaction ពីរដាច់គ្នា · ជួររបស់ចំហៀងមួយអាចដាក់ក្រោយចំហៀងទៀត (ខែរង់ចាំការផ្ទៀងផ្ទាត់ខែមុន · ថ្ងៃក្រៅបង្អួច ៣ ខែ) ➜ ខុសគ្នាដោយស្ងាត់ ·
 *    ហើយឧបករណ៍ផ្សេងសរសេរ ≥ ១២ ដង ➜ ទូរស័ព្ទជាប់រហូតដល់ PIN ម្ចាស់ហាង។
 *    Lab ថតស្ថានភាព (Server + កំណត់ត្រាលើទូរស័ព្ទ) នៅ**គ្រប់**ជំហាន ➜ «បិទទូរស័ព្ទ» ➜ ឧបករណ៍ផ្សេងសរសេរ ➜ បើកវិញភ្លាម ឬក្រោយ ៣ ថ្ងៃ (បង្កាន់ដៃលុបអស់)។
 *    ⛔ Server ក្លែងធ្វើតាម rules ពិត ៖ បង្កាន់ដៃបង្កើតបានម្តង · ផលបូក ≥ 0 · បដិសេធ ➜ បដិសេធទាំងមូល។ SDK ពិត + rules ពិត ៖ `emu/manual-adjust-sdk-test`។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fields = vi.hoisted(() => ({} as Record<string, string>));
vi.mock('../../../../ZoeW/src/app/refs', async (original) => {
    const real: any = await original();
    return { ...real, fieldValue: (name: string) => fields[name] || '', setFieldValue: (name: string, value: string) => { fields[name] = value; }, focusField: () => {} };
});

import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { viewState } from '../../../../ZoeW/src/core/view-state';
import { registerModalMeta, unregisterModalMeta } from '../../../../ZoeW/src/core/modals';
import { closeModal } from '../../../../ZoeW/src/ui/modal';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { LEDGER_OP_RING_MAX, ledgerDeltaIntent, ledgerJournalUpdate, ledgerRowProof } from '../../../../ZoeW/src/domain/ledger';
import { openManualAdjustModal, submitManualAdjustment } from '../../../../ZoeW/src/features/stats-modals';
import { commitManualAdjustment, manualAdjustPlan } from '../../../../ZoeW/src/services/manual-adjust';
import { DB_OP_TIMEOUT_MS } from '../../../../ZoeW/src/services/network';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { noteWriteRecovery } from '../../../../ZoeW/src/services/write-recovery-note';
import { acceptFixtureSession } from './helpers/accepted-session';

const DAY = '2026-10-14', MONTH = '2026-10', DAILY_ROOT = 'zoew_daily_revenue_cod_dod', MONTHS = 'zoew_monthly_revenue_cod_dod', RECEIPTS = 'zoew_write_receipts', JOURNAL = 'zoew_connection_writes_v1:';
const DAYS_3 = 3 * 86400000, host = 'https://adjust.firebaseio.com';
const copy = (value: any) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const at = (tree: any, path: string) => path.split('/').filter(Boolean).reduce((node, key) => (node && typeof node === 'object' ? node[key] : undefined), tree);
const put = (tree: any, path: string, value: any) => {
    const keys = path.split('/'), last = keys.pop()!, trail: any[] = [tree];
    for (const key of keys) trail.push(trail[trail.length - 1][key] ??= {});
    if (value === null) delete trail[trail.length - 1][last]; else trail[trail.length - 1][last] = value;
    for (let i = keys.length; i > 0; i--) if (!Object.keys(trail[i]).length) delete trail[i - 1][keys[i - 1]];
};
type State = { tree: any; rows: Record<string, string> };
const freshTree = () => ({
    [DAILY_ROOT]: { [DAY]: { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } } },
    [MONTHS]: { [MONTH]: { codDollar: 90, dodDollar: 1, totalCount: 5, op: 'op_prior_mon', ops: { op_prior_mon: 3 } } }
}) as any;
let names = 0;
const othersOn = (tree: any, day: number, month: number) => {
    for (let i = 0; i < day; i++) tree[DAILY_ROOT][DAY] = ledgerJournalUpdate(copy(tree[DAILY_ROOT][DAY]), { ...ledgerDeltaIntent('daily', DAY, 0, 0, 0), token: 'op_other_d' + ++names });
    for (let i = 0; i < month; i++) tree[MONTHS] = ledgerJournalUpdate(copy(tree[MONTHS]), { ...ledgerDeltaIntent('monthly', MONTH, 0, 0, 0), token: 'op_other_m' + ++names });
};

let life = 0;
type Fault = 'lost-answer' | 'denied' | 'offline';
function phone(state: State, { rtt = 6, faults = [] as Fault[], record = null as null | { step: string; state: State }[], onUpdate = null as null | (() => void), views = true } = {}) {
    const mine = ++life, on = () => life === mine;
    localStorage.clear();
    for (const [key, value] of Object.entries(state.rows)) localStorage.setItem(key, value);
    const rows = () => Object.fromEntries(Object.keys(localStorage).filter((key) => key.startsWith(JOURNAL)).map((key) => [key, localStorage.getItem(key)!]));
    let seen = '';
    const snap = (step: string) => { if (record && on()) record.push({ step, state: { tree: copy(state.tree), rows: rows() } }); };
    const look = () => { const now = JSON.stringify(rows()); if (now !== seen) { seen = now; snap('ជួរ ' + Object.keys(rows()).length); } };
    const sent: any[] = [];
    vi.stubGlobal('fetch', async (url: string) => { look(); await wait(rtt / 2); const value = copy(at(state.tree, decodeURIComponent(new URL(String(url)).pathname).replace(/^\/|\.json$/g, '')) ?? null); await wait(rtt / 2); return Response.json(value); });
    const denied = () => Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' });
    const apply = (values: any) => {
        const next = copy(state.tree);
        for (const [path, value] of Object.entries<any>(values)) {
            if (path.startsWith(RECEIPTS + '/') && value !== null && at(next, path) !== undefined) return false;
            const step = value && value['.sv'];
            put(next, path, step === 'timestamp' ? Date.now() : step ? (typeof at(next, path) === 'number' ? at(next, path) : 0) + step.increment : value && value.at ? { ...value, at: Date.now() } : copy(value));
        }
        for (const [day, record] of Object.entries<any>({ ...next[DAILY_ROOT], ...next[MONTHS] })) for (const field of ['codDollar', 'dodDollar', 'totalCount']) if (record[field] !== undefined && !(record[field] >= 0)) return day === '';
        state.tree = next;
        return true;
    };
    const app = { options: { databaseURL: host } }, auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } }, db = { app };
    const raw = {
        getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ path, toString: () => host + '/' + path }), deleteApp: async () => {}, off: () => {}, onValue: () => () => {},
        increment: (delta: number) => ({ '.sv': { increment: delta } }), set: async () => {}, runTransaction: vi.fn(async () => { throw new Error('ការកែដោយដៃលើ Firebase មិនប្រើ transaction'); }),
        get: vi.fn(async (ref: any) => { const value = copy(at(state.tree, ref.path) ?? null); return { val: () => value }; }),
        update: async (_ref: any, values: any) => {
            look(); onUpdate?.(); sent.push(copy(values));
            await wait(rtt / 2); if (!on()) return new Promise<void>(() => {});
            const fault = faults.shift();
            if (fault === 'offline') return new Promise<void>(() => {});
            if (fault === 'denied') { await wait(rtt / 2); throw denied(); }
            let landed = apply(values); snap(landed ? 'ចុះលើ Server' : 'Server បដិសេធ');
            if (fault === 'lost-answer') { await wait(rtt); landed = apply(values); snap('SDK ផ្ញើម្តងទៀត'); }   /* SDK ពិត ៖ បណ្តាញដាច់ ➜ ផ្ញើ put ដដែលឡើងវិញ */
            await wait(rtt / 2);
            if (!on()) return new Promise<void>(() => {});
            snap('ចម្លើយដល់'); if (!landed) throw denied();
        }
    };
    const sdk = withTransactionOutcomeResolution(raw as any); sdk.setConnectionFlowReporter(noteWriteRecovery); sdk.getAuth(app as any); sdk.getDatabase(app as any);
    firebaseState.authGeneration++;
    Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true, isInitializingFirebase: false, firebaseSdkUnavailable: false,
        isDatabaseConnected: true, serverClockTrusted: true, sessionExpiryCheck: 'live', authLoginOperation: null });
    localStorage.setItem('zoew_firebase_config', JSON.stringify(app.options));
    localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://script.google.com/macros/s/TEST/exec?code={barcode}' }));
    acceptFixtureSession(); resetServerClock(); acceptServerClockOffset(0, null, false);
    dataState.dailyRevenueData = views ? copy(state.tree[DAILY_ROOT]) : {}; dataState.monthlyRevenueData = copy(state.tree[MONTHS]);
    uiState.toasts = []; viewState.manualAdjustBusy = false;
    return { sdk, db, sent, raw, rows, look, said: () => uiState.toasts.map((toast: any) => toast.msg).join(' | ') };
}
const totals = (tree: any) => { const d = at(tree, DAILY_ROOT + '/' + DAY) || {}, m = at(tree, MONTHS + '/' + MONTH) || {}; return [d.codDollar, d.dodDollar, d.totalCount, m.codDollar, m.dodDollar, m.totalCount]; };
const BEFORE = [40, 0, 2, 90, 1, 5], AFTER = [43.5, 1.25, 3, 93.5, 2.25, 6];
const type = (cod: string, dod: string, count: string, day = DAY) => { Object.assign(fields, { manualDateInput: day, manualCodChangeInput: cod, manualDodChangeInput: dod, manualCountChangeInput: count }); };
const idle = async () => { for (let i = 0; i < 400 && viewState.manualAdjustBusy; i++) await wait(5); };

beforeEach(() => {
    const chains = new Map<string, Promise<any>>();
    vi.stubGlobal('navigator', { onLine: true, locks: { request: (name: string, options: any, callback?: any) => {
        const run = typeof options === 'function' ? options : callback;
        const next = (chains.get(name) || Promise.resolve()).then(() => run({ name }));
        chains.set(name, next.catch(() => {}));
        return next;
    } } });
    vi.stubGlobal('alert', vi.fn());
    (window as any).ZoeErrors = { capture: vi.fn() };
    type('3.5', '1.25', '1');
});
afterEach(() => { life++; delete (window as any).ZoeErrors; vi.restoreAllMocks(); vi.unstubAllGlobals(); firebaseState.dailyWindowFrom = '' as any; });

/** ចុចរក្សាទុកម្តង ហើយថតគ្រប់ជំហាន */
async function pressed(options: any = {}, tree = freshTree()) {
    const record: { step: string; state: State }[] = [], state: State = { tree, rows: {} };
    const lab = phone(state, { ...options, record });
    submitManualAdjustment();
    await idle(); lab.look();
    return { record, state, lab };
}
/** បើក App វិញពីស្ថានភាពនោះ */
async function reopened(cut: State, day: number, month: number, age: number) {
    const state: State = { tree: copy(cut.tree), rows: { ...cut.rows } };
    othersOn(state.tree, day, month);
    if (age) {
        delete state.tree[RECEIPTS];
        for (const [key, value] of Object.entries(state.rows)) { const row = JSON.parse(value); row.queuedAt -= age; state.rows[key] = JSON.stringify(row); }
    }
    const lab = phone(state);
    const next = await Promise.race([lab.sdk.set(lab.sdk.ref(lab.db as any, 'zoew_settings/exchange_rate'), 4300).then(() => 'សរសេរបន្តបាន', (error: any) => error.code || error.message), wait(1500).then(() => 'ព្យួរ')]);
    return { totals: totals(state.tree), rows: Object.keys(lab.rows()).length, blocked: nativeWriteRecoveryState(lab.db as any).blocked, next };
}

describe('បិទទូរស័ព្ទនៅគ្រប់ជំហាន ➜ ថ្ងៃ និងខែស្មើគ្នា ម្តងគត់', () => {
    const cases: [string, any][] = [['ធម្មតា', {}], ['ចម្លើយបាត់ · SDK ផ្ញើម្តងទៀត', { faults: ['lost-answer'] }], ['ថ្ងៃក្រៅបង្អួច ៣ ខែ', { views: false }]];
    it.each(cases)('%s', async (name, options) => {
        if (!options.views && 'views' in options) { firebaseState.dailyWindowFrom = '2026-10-20'; firebaseState.dailyArchiveState = 'off' as any; }
        const { record, state, lab } = await pressed(options);
        expect([totals(state.tree), Object.keys(lab.rows()).length, lab.said().includes('✅'), lab.sent.length], name).toEqual([AFTER, 0, true, 1]);
        expect(record.map((x) => x.step)).toEqual(expect.arrayContaining(['ជួរ 1', 'ចុះលើ Server', 'ចម្លើយដល់']));
        for (const cut of record) for (const [day, month, age] of [[0, 0, 0], [13, 13, 0], [0, 0, DAYS_3], [3, 13, DAYS_3], [LEDGER_OP_RING_MAX - 2, 13, DAYS_3], [13, 2, DAYS_3]]) {
            const saved = Object.keys(cut.state.rows).length > 0 || cut.step !== 'ជួរ 0' && JSON.stringify(totals(cut.state.tree)) === JSON.stringify(AFTER);
            expect(await reopened(cut.state, day, month, age), `${name} · ${cut.step} · អ្នកដទៃ ${day}/${month} · ${age ? '៣ ថ្ងៃ' : 'ភ្លាម'}`)
                .toEqual({ totals: saved ? AFTER : totals(cut.state.tree), rows: 0, blocked: 0, next: 'សរសេរបន្តបាន' });
        }
    }, 60000);

    it('ring ថ្ងៃមានឈ្មោះ ៨ ពីមុន ហើយអ្នកដទៃដាក់ ៨ ទៀត (ពេញ) ➜ ឈ្មោះមុនដែលនៅសល់សម្រេច · ក្រោយ ៣ ថ្ងៃក៏មិនជាប់', async () => {
        const tree = freshTree(); othersOn(tree, 7, 0);
        const { record } = await pressed({}, tree);
        expect(await reopened(record.find((x) => x.step === 'ជួរ 1')!.state, 8, 13, DAYS_3)).toEqual({ totals: AFTER, rows: 0, blocked: 0, next: 'សរសេរបន្តបាន' });
    });

    it('ថ្ងៃដែលគ្មានឈ្មោះពីមុន (ទទួលតែការស្កេន) ➜ ក្រោយ ៣ ថ្ងៃក៏សម្រេចបាន', async () => {
        const tree = freshTree(); delete tree[DAILY_ROOT][DAY].op; delete tree[DAILY_ROOT][DAY].ops;
        const { record } = await pressed({}, tree);
        for (const cut of record) expect(await reopened(cut.state, 3, 13, DAYS_3), cut.step).toMatchObject({ rows: 0, blocked: 0, totals: Object.keys(cut.state.rows).length || cut.state.tree[DAILY_ROOT][DAY].totalCount === 3 ? AFTER : BEFORE });
    });

    it('⛔ ដែនកំណត់ដែលនៅ ៖ ទុក ៣ ថ្ងៃ (បង្កាន់ដៃលុប) ហើយអ្នកដទៃរុញឈ្មោះចេញទាំងពីរ ➜ HOLD មិនទាយ · ថ្ងៃ និងខែនៅតែស្មើគ្នា', async () => {
        const { record } = await pressed();
        const waiting = record.find((x) => x.step === 'ជួរ 1')!, landed = record.find((x) => x.step === 'ចុះលើ Server')!;
        expect(await reopened(waiting.state, 13, 13, DAYS_3)).toEqual({ totals: BEFORE, rows: 1, blocked: 1, next: 'write_recovery_pending' });
        expect(await reopened(landed.state, 13, 13, DAYS_3)).toEqual({ totals: AFTER, rows: 1, blocked: 1, next: 'write_recovery_pending' });
    });

    it('បិទម្តងទៀតពេលកំពុងបញ្ចប់ការងារ (ក្រោយ ៣ ថ្ងៃ) ➜ នៅតែម្តងគត់', async () => {
        const { record } = await pressed();
        const first: State = copy(record.find((x) => x.step === 'ជួរ 1')!.state);
        const [mine, value] = Object.entries(first.rows)[0], row = JSON.parse(value);
        first.rows[mine] = JSON.stringify({ ...row, queuedAt: row.queuedAt - DAYS_3 });
        const full = phone({ tree: copy(first.tree), rows: { ...first.rows } }), save = appLocalStore.setItem.bind(appLocalStore);
        const noRoom = vi.spyOn(appLocalStore, 'setItem').mockImplementation((key: string, value: string) => { if (key === mine) throw new Error('QuotaExceededError'); save(key, value); });
        full.sdk.set(full.sdk.ref(full.db as any, 'zoew_settings/exchange_rate'), 4300).catch(() => {}); await wait(400);
        noRoom.mockRestore();
        expect(full.sent, 'គ្មានកន្លែងកត់ម៉ោងថ្មី ➜ មិនទាន់ផ្ញើ').toEqual([]);
        const again: { step: string; state: State }[] = [], lab = phone(first, { record: again });
        await lab.sdk.set(lab.sdk.ref(lab.db as any, 'zoew_settings/exchange_rate'), 4300); lab.look();
        expect(totals(first.tree)).toEqual(AFTER);
        const from = again.findIndex((x) => mine in x.state.rows && JSON.parse(x.state.rows[mine]).queuedAt > Date.now() - 60000);
        expect(from, 'មុនផ្ញើវិញ ជួរត្រូវចាប់ម៉ោងថ្មី ➜ បង្កាន់ដៃថ្មីសម្រេច ទោះអ្នកដទៃរុញឈ្មោះចេញ').toBeGreaterThan(-1);
        expect(again.slice(from).map((x) => x.step)).toContain('ចុះលើ Server');
        for (const cut of again.slice(from)) expect(await reopened(cut.state, 13, 13, 0), cut.step).toEqual({ totals: AFTER, rows: 0, blocked: 0, next: 'សរសេរបន្តបាន' });
    });
});

describe('ការសរសេរតែមួយ', () => {
    it('ថ្ងៃ · ខែ · បង្កាន់ដៃ ក្នុង update តែមួយ · គ្មាន transaction · ចុចស្ទួនមិនបូកស្ទួន', async () => {
        const state: State = { tree: freshTree(), rows: {} }, lab = phone(state);
        submitManualAdjustment(); submitManualAdjustment();
        expect(viewState.manualAdjustBusy).toBe(true);
        await idle();
        expect(lab.raw.runTransaction).not.toHaveBeenCalled();
        expect(lab.sent).toHaveLength(1);
        const paths = Object.keys(lab.sent[0]).map((path) => path.replace(/op_e[0-9a-f]{32}(?=$|_b$)/, 'NAME').replace(/native_\w+$/, 'ID')).sort();
        expect(paths).toEqual([DAILY_ROOT + '/' + DAY, MONTHS + '/' + MONTH].flatMap((p) => ['codDollar', 'dodDollar', 'ops/NAME', 'totalCount'].map((f) => p + '/' + f)).concat(RECEIPTS + '/ID', DAILY_ROOT + '/' + DAY + '/ded/man_NAME_b').sort());
        expect(totals(state.tree)).toEqual(AFTER);
        const names = [state.tree[DAILY_ROOT][DAY].ops, state.tree[MONTHS][MONTH].ops].map((ops) => Object.keys(ops).filter((key) => !key.startsWith('op_prior')));
        expect(names[0]).toHaveLength(1); expect(names[1]).toEqual(names[0]);
        expect([state.tree[DAILY_ROOT][DAY].ops.op_prior_day, state.tree[MONTHS][MONTH].ops.op_prior_mon]).toEqual([3, 3]);
    });

    it('ឧបករណ៍ផ្សេងសរសេរនៅចន្លោះ ➜ គ្មានអ្វីបាត់', async () => {
        const state: State = { tree: freshTree(), rows: {} };
        phone(state, { onUpdate: () => { state.tree[DAILY_ROOT][DAY].codDollar += 7; state.tree[MONTHS][MONTH].codDollar += 7; } });
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true)).toEqual({ ok: true });
        expect(totals(state.tree)).toEqual([50.5, 1.25, 3, 100.5, 2.25, 6]);
    });

    it('⛔ ឧបករណ៍ផ្សេងដកមុន ➜ Server បដិសេធទាំងមូល (មិនចុះពាក់កណ្តាល) ➜ អានលេខថ្មី · ដកត្រឹមអ្វីដែលមានទាំងពីរ · គ្មាន ✅', async () => {
        const state: State = { tree: freshTree(), rows: {} };
        let first = true;
        const lab = phone(state, { onUpdate: () => { if (first) { first = false; state.tree[DAILY_ROOT][DAY].codDollar = 10; state.tree[MONTHS][MONTH].codDollar = 60; } } });
        type('-30', '0', '0');
        submitManualAdjustment(); await idle();
        expect(lab.sent).toHaveLength(2);
        expect(totals(state.tree)).toEqual([0, 0, 2, 50, 1, 5]);
        expect([lab.said().includes('✅'), lab.said().includes('មិនទាន់រក្សាទុកពេញលេញ')]).toEqual([false, true]);
    });

    it('⛔ អានលើកទី ២ ត្រូវអានពី Server ផ្ទាល់ ៖ cache របស់ listener នៅលេខចាស់ ➜ បើអានពី cache ការដកមិនដែលចុះ', async () => {
        const state: State = { tree: freshTree(), rows: {} }, old = copy(state.tree);
        const lab = phone(state, { onUpdate: () => { if (lab.sent.length === 0) { state.tree[DAILY_ROOT][DAY].codDollar = 10; state.tree[MONTHS][MONTH].codDollar = 60; } } });
        lab.raw.get.mockImplementation(async (ref: any) => ({ val: () => copy(at(old, ref.path)) }));
        expect(await commitManualAdjustment(DAY, -30, 0, 0, true)).toEqual({ ok: false });
        expect([lab.sent.length, totals(state.tree)]).toEqual([2, [0, 0, 2, 50, 1, 5]]);
    });

    it('⛔ មិនដឹងថាចុះឬអត់ (បណ្តាញដាច់ បង្កាន់ដៃអានមិនបាន) ➜ មិនផ្ញើលើកទី ២ ទោះលេខលើ Server ប្រែ · ជួរនៅ ➜ បញ្ចប់ម្តងគត់', async () => {
        const state: State = { tree: freshTree(), rows: {} }, lab = phone(state);
        const send = lab.raw.update;
        lab.raw.update = async (ref: any, values: any) => { await send(ref, values); state.tree[DAILY_ROOT][DAY].codDollar += 7; state.tree[MONTHS][MONTH].codDollar += 7; vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); }); throw new Error('disconnect'); };
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true)).toEqual({ ok: false, pending: true });
        expect([lab.sent.length, totals(state.tree)]).toEqual([1, [50.5, 1.25, 3, 100.5, 2.25, 6]]);
        const rows = lab.rows(); expect(Object.keys(rows)).toHaveLength(1);
        expect(await reopened({ tree: state.tree, rows }, 2, 2, 0)).toEqual({ totals: [50.5, 1.25, 3, 100.5, 2.25, 6], rows: 0, blocked: 0, next: 'សរសេរបន្តបាន' });
    });

    it('⛔ ចម្លើយបាត់ · SDK ផ្ញើម្តងទៀត · ការអានបង្កាន់ដៃត្រូវបដិសេធម្តង (401) ➜ ឈ្មោះការកែនៅលើ Server ហើយ ➜ មិនផ្ញើលើកទី ២ (ធ្លាប់បូក ២ ដង) (A1018)', async () => {
        for (const [cod, want, ok] of [[3.5, AFTER, true], [-45, [0, 1.25, 3, 50, 2.25, 6], false]] as const) {
            const state: State = { tree: freshTree(), rows: {} }, lab = phone(state, { faults: ['lost-answer'] }), read = globalThis.fetch;
            let refusals = 0;
            vi.stubGlobal('fetch', async (url: string, init: any) => (String(url).includes(RECEIPTS) && !refusals++ ? Response.json({ error: 'Auth token is expired' }, { status: 401 }) : read(url, init)));
            expect(await commitManualAdjustment(DAY, cod, 1.25, 1, true)).toEqual({ ok });
            expect([refusals > 0, lab.sent.length, totals(state.tree), Object.keys(lab.rows()).length]).toEqual([true, 1, want, 0]);
        }
    });

    it('បណ្តាញយឺតលើសពេលរង់ចាំជួរខែ ➜ នៅតែរង់ចាំចម្លើយពិតរបស់ Server (មិនប្រាប់ថាមិនបានរក្សាទុក)', async () => {
        const state: State = { tree: freshTree(), rows: {} }, lab = phone(state, { rtt: 700 });
        const real = globalThis.setTimeout; vi.stubGlobal('setTimeout', (run: any, ms: number, ...args: any[]) => real(run, ms === DB_OP_TIMEOUT_MS ? 300 : ms, ...args));
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true)).toEqual({ ok: true });
        expect([lab.sent.length, totals(state.tree)]).toEqual([1, AFTER]);
    });

    it('Server បដិសេធជានិច្ច (គ្មានសិទ្ធិ) ➜ ផ្ញើម្តង · លេខមិនប្រែ · គ្មានជួរ · គ្មាន ✅', async () => {
        const { state, lab } = await pressed({ faults: ['denied', 'denied', 'denied'] });
        expect([totals(state.tree), lab.sent.length, Object.keys(lab.rows()).length]).toEqual([BEFORE, 1, 0]);
        expect([lab.said().includes('✅'), lab.said().includes('មិនទាន់រក្សាទុកពេញលេញ')]).toEqual([false, true]);
    });

    it('ចាកចេញ/ប្តូរវគ្គពេលកំពុងផ្ញើ ➜ គ្មាន ✅ · ជួរនៅ ➜ ចូលវិញបញ្ចប់ម្តងគត់', async () => {
        const state: State = { tree: freshTree(), rows: {} }, lab = phone(state, { faults: ['offline'] });
        const running = commitManualAdjustment(DAY, 3.5, 1.25, 1, true);
        await vi.waitFor(() => expect(lab.sent).toHaveLength(1));
        const rows = lab.rows();
        expect(Object.keys(rows)).toHaveLength(1);
        expect(await reopened({ tree: state.tree, rows }, 2, 2, 0)).toEqual({ totals: AFTER, rows: 0, blocked: 0, next: 'សរសេរបន្តបាន' });
        void running;
        for (const waits of [false, true]) {
            const other: State = { tree: freshTree(), rows: {} }, second = phone(other, { onUpdate: () => { firebaseState.authGeneration++; } });
            submitManualAdjustment();
            if (!waits) firebaseState.authGeneration++;
            await wait(60);
            expect([totals(other.tree), second.sent.length, second.said().includes('✅'), second.said().includes('⚠️')], waits ? 'ក្រោយផ្ញើ' : 'មុនផ្ញើ').toEqual([waits ? AFTER : BEFORE, waits ? 1 : 0, false, false]);
            expect((window as any).ZoeErrors.capture).not.toHaveBeenCalled();
        }
        const cut = phone({ tree: freshTree(), rows: {} });
        cut.raw.update = async () => { firebaseState.authGeneration++; throw new Error('disconnect'); };
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true)).toEqual({ ok: false, stale: true });
    });

    it('ទូរស័ព្ទឃើញ ៣ ខែថ្មីជាង ➜ សួរមុន · យល់ព្រម ➜ កែតែថ្ងៃ ទោះ Server នៅមានខែនោះ', async () => {
        const state: State = { tree: freshTree(), rows: {} }, lab = phone(state);
        dataState.monthlyRevenueData = { '2026-11': {}, '2026-12': {}, '2027-01': {} } as any;
        const asked: string[] = []; vi.stubGlobal('confirm', (text: string) => { asked.push(text); return true; });
        registerModalMeta('manualAdjustModal', {}); openManualAdjustModal(); type('3.5', '1.25', '1');
        try { await submitManualAdjustment(); await idle(); } finally { closeModal('manualAdjustModal'); unregisterModalMeta('manualAdjustModal'); }
        expect(asked).toHaveLength(1);
        expect(totals(state.tree)).toEqual([43.5, 1.25, 3, 90, 1, 5]); expect(lab.sent).toHaveLength(1);
    });

    it('អានលេខមិនបាន ឬទូរស័ព្ទគ្មានកន្លែងកត់ត្រា ➜ មិនផ្ញើ · ប្រាប់ថាមិនទាន់រក្សាទុក', async () => {
        const state: State = { tree: freshTree(), rows: {} }, lab = phone(state);
        lab.raw.get.mockRejectedValueOnce(new Error('stalled'));
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true)).toEqual({ ok: false });
        const full = vi.spyOn(appLocalStore, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true)).toEqual({ ok: false });
        full.mockRestore();
        const later = phone(state), none = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('SecurityError'); });
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true), 'បើក App ពេលកំណត់ត្រាប្រើមិនបាន').toEqual({ ok: false });
        none.mockRestore();
        expect([lab.sent.length, later.sent.length, totals(state.tree)]).toEqual([0, 0, BEFORE]);
    });
});

describe('គម្រោងសរសេរ', () => {
    const sdk = { increment: (n: number) => ({ '+': n }) }, T = 'op_mine00000001';
    const plan = (day: any, months: any, cod: number, dod: number, count: number, kept = true, date = DAY) => manualAdjustPlan(sdk, date, day, months, cod, dod, count, T, kept, 7);
    it('ថ្ងៃ និងខែថ្មី ➜ ផលបូកពេញ ៣ ប្រអប់ · ខែទី ៤ ចាស់ចេញក្នុងការសរសេរដដែល', () => {
        const { updates, proof, whole } = plan(null, { '2026-07': { codDollar: 1 }, '2026-08': { codDollar: 1 }, '2026-09': { codDollar: 1 } }, 5, 0, 0);
        const d = DAILY_ROOT + '/' + DAY, m = MONTHS + '/' + MONTH;
        expect(updates).toEqual({ [d + '/codDollar']: { '+': 5 }, [d + '/dodDollar']: { '+': 0 }, [d + '/totalCount']: { '+': 0 }, [d + '/ops/' + T]: 1, [d + '/ded/man_' + T + '_b']: { at: 7, cod: 5, dod: 0, count: 0, back: true },
            [m + '/codDollar']: { '+': 5 }, [m + '/dodDollar']: { '+': 0 }, [m + '/totalCount']: { '+': 0 }, [m + '/ops/' + T]: 1, [MONTHS + '/2026-07']: null });
        expect([proof.before.map((x) => x.path), whole]).toEqual([[d, m], true]);
    });
    it('ខែចាស់ជាង ៣ ខែ ➜ តែថ្ងៃ (ទោះទូរស័ព្ទគិតថាខែនៅ)', () => {
        const months = { '2026-08': {}, '2026-09': {}, '2026-10': {} };
        for (const [list, kept] of [[months, true], [months, false], [null, false]] as const) expect(Object.keys(plan({ codDollar: 1, dodDollar: 0, totalCount: 0 }, list, 5, 0, 0, kept, '2026-05-02').updates).every((path) => path.startsWith(DAILY_ROOT + '/2026-05-02/'))).toBe(true);
        expect(Object.keys(plan({ codDollar: 1 }, { [MONTH]: { codDollar: 1 } }, 5, 0, 0, false).updates).every((path) => path.startsWith(DAILY_ROOT + '/' + DAY + '/')), 'អ្នកប្រើយល់ព្រមតែថ្ងៃ').toBe(true);
    });
    it('ដកដល់ 0 ➜ 0 ពិត (គ្មានសំណល់ទសភាគ) · ខែមានតិចជាង ➜ ត្រឹម 0 ហើយប្រាប់ថាមិនពេញ', () => {
        const day = { codDollar: 0.1 + 0.2, dodDollar: 0, totalCount: 3 };
        const { updates, whole } = plan(day, { [MONTH]: { codDollar: 0.2, dodDollar: 0, totalCount: 9 } }, -0.3, 0, -1);
        expect(day.codDollar + (updates[DAILY_ROOT + '/' + DAY + '/codDollar'] as any)['+']).toBe(0);
        expect(0.2 + (updates[MONTHS + '/' + MONTH + '/codDollar'] as any)['+']).toBe(0);
        expect(whole).toBe(false);
    });
    it('លេខចាស់ដែលទុកជាអក្សរ ➜ សរសេរផលបូកពិត មិនមែន increment (Server រាប់អក្សរជា 0)', () => {
        expect(plan({ codDollar: '40', dodDollar: 0, totalCount: 2 }, { [MONTH]: { codDollar: 90, dodDollar: 1, totalCount: 5 } }, 3.5, 0, 0).updates[DAILY_ROOT + '/' + DAY + '/codDollar']).toBe(43.5);
    });
    it('ring ពេញ ➜ ឈ្មោះចាស់បំផុតចេញ · នៅ ១២', () => {
        const ops = Object.fromEntries(Array.from({ length: LEDGER_OP_RING_MAX }, (_, i) => ['op_full_' + String(i).padStart(2, '0'), i + 1]));
        const { updates } = plan({ codDollar: 1, dodDollar: 0, totalCount: 0, ops }, {}, 1, 0, 0);
        expect([updates[DAILY_ROOT + '/' + DAY + '/ops/op_full_00'], updates[DAILY_ROOT + '/' + DAY + '/ops/' + T]]).toEqual([null, LEDGER_OP_RING_MAX + 1]);
        expect(Object.keys(updates).filter((path) => path.startsWith(DAILY_ROOT + '/' + DAY + '/ops/'))).toHaveLength(2);
    });
    it('ភស្តុតាងក្រោយបង្កាន់ដៃលុប ៖ ឈ្មោះមុនសម្រេច · ថ្ងៃដែលគ្មានឈ្មោះពីមុន ៖ ring មិនទាន់ពេញ · ខែទទេ (ខែចាស់ត្រូវដក) មិនមែនភស្តុតាង', () => {
        const d = DAILY_ROOT + '/' + DAY, m = MONTHS + '/' + MONTH, prior = { op_prior_day: 3 };
        const proof = (ops: any) => ({ token: T, before: [{ path: d, ops }, { path: m, ops: {} }] });
        const later = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => ['op_late_' + String(i).padStart(2, '0'), i + 5]));
        const say = (day: any, month: any, ops: any) => ledgerRowProof({ [d]: day, [m]: month }, proof(ops));
        expect(say({ ops: { ...prior, [T]: 4 } }, null, prior)).toBe('applied');
        expect(say({ ops: later(12) }, { ops: { [T]: 1 } }, prior)).toBe('applied');
        expect(ledgerRowProof({ [d]: { ops: { [T]: 4 } }, [m]: { ops: { op_prior_mon: 3 } } }, { token: T, before: [{ path: d, ops: prior }, { path: m, ops: { op_prior_mon: 3 } }] }), 'ឈ្មោះខ្លួនឯងឈ្នះជានិច្ច').toBe('applied');
        expect(say({ ops: { ...prior, ...later(11) } }, null, prior)).toBe('not-applied');
        expect(say({ ops: later(12) }, null, prior)).toBe(null);
        expect(say({ ops: later(3) }, null, prior), 'ឈ្មោះមុនបាត់ដោយ ring មិនពេញ ➜ កំណត់ត្រាត្រូវសរសេរឡើងវិញ ➜ មិនទាយ').toBe(null);
        for (const day of [null, { codDollar: 5 }, { ops: later(11) }]) expect(say(day, null, {})).toBe('not-applied');
        expect(say({ ops: later(12) }, null, {})).toBe(null);
        expect(ledgerRowProof({ [m]: null }, { token: T, before: [{ path: m, ops: {} }] })).toBe(null);
    });
});

describe('ការកែដែលនៅលើទូរស័ព្ទ ហើយ Server បដិសេធពេលបើកវិញ ➜ ប្រាប់អ្នកប្រើ (A1019)', () => {
    const settled = async (state: State, before = (_lab: any) => {}) => {
        const lab = phone(state); before(lab);
        await lab.sdk.set(lab.sdk.ref(lab.db as any, 'zoew_settings/exchange_rate'), 4300); await wait(60);
        return { said: lab.said(), sent: lab.sent.filter((x: any) => Object.keys(x).some((path) => path.startsWith(DAILY_ROOT))).length, rows: Object.keys(lab.rows()).length, blocked: nativeWriteRecoveryState(lab.db as any).blocked };
    };
    it.each([0, DAYS_3])('ដក 30 ដុល្លារ · ឧបករណ៍ផ្សេងដកមុន (នៅសល់ 10) · បើកវិញក្រោយ %i ms ➜ លេខមិនប្រែទាំងពីរ · ប្រាប់ថ្ងៃ និងចំនួន', async (age) => {
        type('-30', '1.25', '-1');
        const { record } = await pressed(), cut = copy(record.find((x) => x.step === 'ជួរ 1')!.state);
        cut.tree[DAILY_ROOT][DAY].codDollar = 10; cut.tree[MONTHS][MONTH].codDollar = 60;
        for (const [key, value] of Object.entries<string>(cut.rows)) { const row = JSON.parse(value); row.queuedAt -= age; cut.rows[key] = JSON.stringify(row); }
        const out = await settled(cut);
        expect([totals(cut.tree), out.sent, out.rows, out.blocked]).toEqual([[10, 0, 2, 60, 1, 5], 1, 0, 0]);
        for (const part of [DAY, 'COD -$30.00', 'DOD +$1.25', 'កញ្ចប់ -1', 'មិនបានរក្សាទុកទេ']) expect(out.said).toContain(part);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledTimes(1);
    });
    it('ចុះរួចហើយ (ឈ្មោះនៅលើ Server) ទោះបង្កាន់ដៃអានមិនបាន ➜ មិនប្រាប់ខុសថាមិនបានរក្សាទុក · ចុះធម្មតា ➜ ស្ងៀម', async () => {
        const { record } = await pressed(), landed = copy(record.find((x) => x.step === 'ចុះលើ Server')!.state), unsent = copy(record.find((x) => x.step === 'ជួរ 1')!.state);
        const refused = await settled(landed, () => { const read = globalThis.fetch; vi.stubGlobal('fetch', async (url: string, init: any) => (String(url).includes(RECEIPTS) ? Response.json({ error: 'Auth token is expired' }, { status: 401 }) : read(url, init))); });
        expect([totals(landed.tree), refused.said, refused.sent, refused.rows]).toEqual([AFTER, '', 0, 0]);
        const plain = await settled(unsent);
        expect([totals(unsent.tree), plain.said, plain.sent, plain.rows]).toEqual([AFTER, '', 1, 0]);
    });
    it('មិនដឹងលទ្ធផលពេល App បើក ហើយ Server បានបដិសេធ ➜ App ផ្ទៀងផ្ទាត់ដោយខ្លួនឯង ហើយប្រាប់ថាមិនបានរក្សាទុក', async () => {
        const state: State = { tree: freshTree(), rows: {} }, lab = phone(state, { faults: ['denied'] }), read = globalThis.fetch;
        let cut = true;
        vi.stubGlobal('fetch', async (url: string, init: any) => { if (cut && String(url).includes(RECEIPTS)) { cut = false; throw new TypeError('Failed to fetch'); } return read(url, init); });
        expect(await commitManualAdjustment(DAY, 3.5, 1.25, 1, true)).toEqual({ ok: false, pending: true });
        await vi.waitFor(() => expect(lab.said()).toContain('មិនបានរក្សាទុកទេ'), 3000);
        expect([totals(state.tree), lab.sent.length, Object.keys(lab.rows()).length]).toEqual([BEFORE, 1, 0]);
    });
});
