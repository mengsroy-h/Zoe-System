/**
 * ⛔ ថ្នាក់ ៖ delta ledger (កែស្ថិតិដោយដៃ · ថ្ងៃ និងខែ) ចូល queue តែមិនដែលឆ្លើយ ➜ reload ➜ recovery សម្រេចតាម token ៖
 *    មិនទាន់ចុះ ➜ បូកម្តង · ចុះរួច ➜ មិនបូកទៀត · ចុះតែចម្លើយបាត់ ➜ អានបញ្ជាក់ · អានមិនបាន ➜ រង់ចាំ (`deferred` មិនទាយ)។
 *    row ពីកំណែចាស់ដែលមាន `intent.companion` (ស្កេន ឬកែតម្លៃមុន v2) ➜ **រក្សាទុកហើយប្រាប់** (`blocked`) ⛔ មិនបូក ⛔ មិនលុបស្ងាត់ៗ។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { addRevenueToDailyAndMonthlyRecord } from '../../../../ZoeW/src/domain/ledger';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { acceptFixtureSession } from './helpers/accepted-session';

const host = 'https://shop.firebaseio.com';
const DAY = '2026-10-14';
const MONTH = '2026-10';
const DAILY = 'zoew_daily_revenue_cod_dod/' + DAY;
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const turn = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
const records = () => Object.keys(localStorage).filter(k => k.startsWith('zoew_connection_writes_v1:')).map(k => JSON.parse(localStorage.getItem(k)!));
const pathOf = (ref: any) => String(ref).slice(host.length + 1);

function fakeLocks() {
    const chains = new Map<string, Promise<any>>();
    return { request: (name: string, options: any, callback?: any) => {
        const run = typeof options === 'function' ? options : callback;
        const prev = chains.get(name) || Promise.resolve();
        const next = prev.then(() => run({ name }));
        chains.set(name, next.catch(() => {}));
        return next;
    } };
}
beforeEach(() => {
    localStorage.clear(); dbListenerPendingPaths.clear(); firebaseState.authGeneration++;
    vi.stubGlobal('navigator', { onLine: true, locks: fakeLocks() });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function lab(transaction: any, update: any = vi.fn(async () => {})) {
    const app = { options: { databaseURL: host } }; const auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } }; const db = { app };
    const raw = { getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => host + '/' + path }),
        update, set: update, runTransaction: transaction, deleteApp: async () => {} };
    const sdk = withTransactionOutcomeResolution(raw as any); sdk.getAuth(app as any); sdk.getDatabase(app as any);
    Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
        isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, serverClockTrusted: true, sessionExpiryCheck: 'live', authLoginOperation: null });
    localStorage.setItem('zoew_firebase_config', JSON.stringify(app.options));
    acceptFixtureSession();
    firebaseState.dbRefDailyRevenue = sdk.ref(db as any, 'zoew_daily_revenue_cod_dod');
    firebaseState.dbRefMonthlyRevenue = sdk.ref(db as any, MONTHLY);
    dataState.dailyRevenueData = { [DAY]: { codDollar: 40, dodDollar: 0, totalCount: 2 } };
    dataState.monthlyRevenueData = { [MONTH]: { codDollar: 40, dodDollar: 0, totalCount: 2 } };
    return { sdk, db, app };
}

const priorDaily = { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } };
const priorMonths = { [MONTH]: { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_mon', ops: { op_prior_mon: 3 } } };

/** session ១ ៖ delta ledger (ថ្ងៃ + ខែ) ចូល queue ហើយមិនដែលចុះ (reload មុន ack ៖ promise របស់ SDK ចាស់មិនដែល settle) ➜ journal ២ row */
async function queueDelta(cod: number) {
    const pending: any[] = [];
    const first = lab((_ref: any, updater: any) => { updater(pathOf(_ref) === DAILY ? structuredClone(priorDaily) : structuredClone(priorMonths)); return new Promise(r => { pending.push(r); }); });
    addRevenueToDailyAndMonthlyRecord(DAY, cod, 0, 0);
    await vi.waitFor(() => expect(records()).toHaveLength(2)); await turn();
    const saved = records();
    await first.sdk.deleteApp(first.app as any);
    return saved;
}

/** session ២ ៖ server ឆ្លើយតាម path · transaction ពិតកត់ផ្លូវនិងតម្លៃដែលសរសេរ */
function boot(server: Record<string, any>, serverDaily = priorDaily, serverMonths: any = priorMonths, answersLost = false) {
    const state = { daily: structuredClone(serverDaily), months: structuredClone(serverMonths) };
    const lost = new Set<string>();
    vi.stubGlobal('fetch', async (url: string) => {
        const p = decodeURIComponent(new URL(String(url)).pathname).replace(/^\/|\.json$/g, '');
        if (p in server) { if (server[p] instanceof Error) throw server[p]; return Response.json(server[p]); }
        if (p === DAILY) return Response.json(state.daily);
        if (p === MONTHLY) return Response.json(state.months);
        return Response.json(null);
    });
    const writes: { path: string; value: any }[] = [];
    const otherDevice = (record: any) => ({ ...record, codDollar: record.codDollar + 7, op: 'op_other_dev', ops: { ...record.ops, op_other_dev: 9 } });
    const second = lab(async (ref: any, updater: any) => {
        const path = pathOf(ref);
        const current = path === DAILY ? state.daily : state.months;
        const next = updater(structuredClone(current));
        if (next === undefined) return { committed: false, snapshot: { val: () => current } };
        if (path === DAILY) state.daily = next; else state.months = next;
        writes.push({ path, value: next });
        if (answersLost && !lost.has(path)) {
            lost.add(path);
            if (path === DAILY) state.daily = otherDevice(next); else state.months = { ...next, [MONTH]: otherDevice(next[MONTH]) };
            throw new Error('disconnect');
        }
        return { committed: true, snapshot: { val: () => next } };
    });
    return { ...second, writes, state };
}
const settle = async (lab2: any) => {
    const verdict = await lab2.sdk.set(lab2.sdk.ref(lab2.db, 'zoew_settings/exchange_rate'), 4300).then(() => 'sent', (e: any) => e.code || e.message);
    return { verdict, rows: records().length, blocked: nativeWriteRecoveryState(lab2.db).blocked, deferred: nativeWriteRecoveryState(lab2.db).deferred };
};

const landed = (rows: any[]) => {
    const [day, month] = rows.map((r) => r.intent.token);
    return { daily: { codDollar: 45, dodDollar: 0, totalCount: 2, op: day, ops: { op_prior_day: 3, [day]: 4 } },
        months: { [MONTH]: { codDollar: 45, dodDollar: 0, totalCount: 2, op: month, ops: { op_prior_mon: 3, [month]: 4 } } } };
};
const storeAgain = (rows: any[]) => rows.forEach((r) => localStorage.setItem('zoew_connection_writes_v1:' + encodeURIComponent(r.scope) + ':' + encodeURIComponent(r.topic) + ':' + r.opId, JSON.stringify(r)));

it('delta មិនទាន់ចុះ ➜ បូកម្តង (ថ្ងៃ + ខែ) · row ចេញ', async () => {
    await queueDelta(5);
    const second = boot({});
    const out = await settle(second);
    expect({ ...out, writes: second.writes.map(w => w.path).sort() }).toEqual({ verdict: 'sent', rows: 0, blocked: 0, deferred: false, writes: [DAILY, MONTHLY] });
    expect(second.state.daily.codDollar).toBe(45);
    expect(second.state.months[MONTH].codDollar).toBe(45);
});

it('⛔ delta ចុះរួច (token ក្នុង ring) ➜ មិនបូកទៀត · row ចេញ · recovery ម្តងទៀតក៏មិនបូក', async () => {
    const saved = await queueDelta(5), server = landed(saved);
    for (let round = 0; round < 2; round++) {
        storeAgain(saved);
        const next = boot({}, server.daily as any, server.months);
        const out = await settle(next);
        expect({ ...out, writes: next.writes.length, day: next.state.daily.codDollar, month: next.state.months[MONTH].codDollar })
            .toEqual({ verdict: 'sent', rows: 0, blocked: 0, deferred: false, writes: 0, day: 45, month: 45 });
        await next.sdk.deleteApp(next.app as any);
    }
});

it('⛔ ចុះ server តែចម្លើយបាត់ ហើយឧបករណ៍ផ្សេងសរសេរបន្ត ➜ អានសៀវភៅលុយបញ្ជាក់ · មិនបូកពីរដង · មិនរាយថាមិនដឹង', async () => {
    const capture = vi.fn();
    vi.stubGlobal('ZoeErrors', { capture });
    await queueDelta(5);
    const second = boot({}, priorDaily, priorMonths, true);
    const out = await settle(second);
    expect({ ...out, writes: second.writes.map(w => w.path).sort(), day: second.state.daily.codDollar, month: second.state.months[MONTH].codDollar, unknown: capture.mock.calls.length })
        .toEqual({ verdict: 'sent', rows: 0, blocked: 0, deferred: false, writes: [DAILY, MONTHLY], day: 52, month: 52, unknown: 0 });
});

it('សៀវភៅលុយអានមិនបាន (បណ្តាញ) ➜ deferred · មិនបូក · row នៅ (មិន blocked · មិនទាយ)', async () => {
    await queueDelta(5);
    const second = boot({ [DAILY]: new TypeError('Failed to fetch'), [MONTHLY]: new TypeError('Failed to fetch') });
    const pending = settle(second);
    await vi.waitFor(() => expect(nativeWriteRecoveryState(second.db as any).deferred).toBe(true));
    expect({ rows: records().length, blocked: nativeWriteRecoveryState(second.db as any).blocked, writes: second.writes.length }).toEqual({ rows: 2, blocked: 0, writes: 0 });
    await second.sdk.deleteApp(second.app as any);
    await Promise.race([pending, new Promise(r => setTimeout(r, 50))]);
});

it.each([['មិនទាន់ចុះ', false], ['ចុះរួច', true]] as const)('⛔ row ពីកំណែចាស់ដែលមាន companion (%s) ➜ នៅទុក និងប្រាប់ · មិនបូក · មិនលុបស្ងាត់ៗ', async (_name, counted) => {
    const saved = await queueDelta(5), server = landed(saved);
    storeAgain(saved.map((r: any) => ({ ...r, intent: { ...r.intent, companion: { path: 'zoew_scan_history_cod_dod/item1', code: 'B1', wantCod: 15, wantDod: 0, priorCod: 10, priorDod: 0 } } })));
    const second = counted ? boot({}, server.daily as any, server.months) : boot({});
    settle(second).catch(() => {});
    await vi.waitFor(() => expect(nativeWriteRecoveryState(second.db as any)).toMatchObject({ recovering: false, blocked: 2 }));
    expect({ rows: records().length, writes: second.writes.length, day: second.state.daily.codDollar }).toEqual({ rows: 2, writes: 0, day: counted ? 45 : 40 });
});
