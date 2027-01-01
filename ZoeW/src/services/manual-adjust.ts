import { dataState, firebaseState } from '../core/state';
import { LEDGER_JOURNAL_RULES, alignMonthlyLedgerToDaily, applyLedgerBucketDelta, ledgerAppliedDelta, ledgerDeltaIntent, ledgerDeltaWithClamp, ledgerLatestMonths, ledgerManualNotes, ledgerOpRing, ledgerOpRingOf, ledgerTokenSeen, ledgerTotalsOf, revertLedgerRecordInMemory } from '../domain/ledger';
import { getServerNow } from '../core/clock';
import { DB_OP_TIMEOUT_MS, dbOp, notifyIfSlow } from './network';
import { monthlyRootMutation } from './scan-operation';
import { txReadServerValue, txRestUrl } from './tx-outcome';
import { refreshCurrentHistoryView, tellMoneyOutcome } from '../core/app-calls';
import type { correctRevenueLedgerToActual, LedgerMap } from '../domain/ledger';
import type { LedgerBucketView, LedgerDelta, LedgerTotals } from '../domain/statistics';
import type { BackendSdk, BackendUpdateProof, BackendUpdater, CaughtFailure, LiveBackend } from './backend-types';
import { failureOf, fieldsOf } from '../core/check';
import { quietlyAs } from '../core/quiet';

type AdjustRecord = LedgerBucketView | null | undefined;
type AdjustOp = { p: string[]; v?: { '.sv'?: { increment?: unknown } } | null };

export type ManualAdjustStatus = { ok: boolean, stale?: boolean, pending?: boolean, refused?: boolean };

const MANUAL_ADJUST_TRIES_MAX = 3;
const MONTH_CATCH_UP_MS = [1500, 4000];
const DAILY_ROOT = 'zoew_daily_revenue_cod_dod/';
const MONTHLY_ROOT = 'zoew_monthly_revenue_cod_dod';

function appendBucketIncrements(updates: Record<string, unknown>, sdk: Pick<BackendSdk, 'increment'>, path: string, record: AdjustRecord, after: LedgerTotals, token: string) {
    for (const field of ['codDollar', 'dodDollar', 'totalCount'] as const) {
        const stored = record ? record[field] : undefined;
        if (stored !== undefined && stored !== null && typeof stored !== 'number') updates[path + '/' + field] = after[field];
        else updates[path + '/' + field] = sdk.increment(after[field] - (stored || 0));
    }
    const ring = ledgerOpRing(record, token);
    for (const key of Object.keys(ledgerOpRingOf(record))) if (!(key in ring)) updates[path + '/ops/' + key] = null;
    updates[path + '/ops/' + token] = ring[token];
}

export function manualAdjustPlan(sdk: Pick<BackendSdk, 'increment'>, scanDate: string, day: AdjustRecord, months: LedgerMap | null | undefined, cod: number, dod: number, count: number, token: string, monthKept: boolean, at: number) {
    const month = scanDate.slice(0, 7);
    const path = DAILY_ROOT + scanDate;
    const before = ledgerTotalsOf(day);
    const after = ledgerDeltaWithClamp(before, cod, dod, count, 'Daily', scanDate);
    const updates: Record<string, unknown> = {};
    appendBucketIncrements(updates, sdk, path, day, after, token);
    const proof: BackendUpdateProof = { token, before: [{ path, ops: ledgerOpRingOf(day) }] };
    const applied = ledgerAppliedDelta(before, after);
    for (const [id, note] of Object.entries(ledgerManualNotes(before, after, token, at))) updates[path + '/ded/' + id] = note;
    let whole = applied.cod === cod && applied.dod === dod && applied.count === count;
    const held = months && typeof months === 'object' ? months : {};
    const latest = ledgerLatestMonths({ ...held, [month]: held[month] || {} });
    if (monthKept && month in latest) {
        const record = held[month];
        const monthBefore = ledgerTotalsOf(record);
        const monthAfter = ledgerDeltaWithClamp(monthBefore, applied.cod, applied.dod, applied.count, 'Monthly', month);
        const monthApplied = ledgerAppliedDelta(monthBefore, monthAfter);
        whole = whole && monthApplied.cod === applied.cod && monthApplied.dod === applied.dod && monthApplied.count === applied.count;
        appendBucketIncrements(updates, sdk, MONTHLY_ROOT + '/' + month, record, monthAfter, token);
        for (const key of Object.keys(held)) if (!(key in latest)) updates[MONTHLY_ROOT + '/' + key] = null;
        proof.before.push({ path: MONTHLY_ROOT + '/' + month, ops: ledgerOpRingOf(record) });
    }
    return { updates, proof, whole };
}

export async function commitManualAdjustment(scanDate: string, cod: number, dod: number, count: number, monthKept: boolean): Promise<ManualAdjustStatus> {
    const { fb: sdk, db, authGeneration } = firebaseState as typeof firebaseState & LiveBackend;
    const current = () => firebaseState.db === db && firebaseState.authGeneration === authGeneration;
    const adjustedAt = getServerNow();
    const token = 'op_e' + crypto.randomUUID().replace(/-/g, '');
    const read = (path: string, fresh: boolean): Promise<unknown> => {
        const ref = sdk.ref(db, path);
        return fresh ? txReadServerValue(txRestUrl(ref)) : dbOp(sdk.get(ref)).then((snapshot) => snapshot.val());
    };
    let refused = '', clamped = '';
    let sentWhole = false;
    for (let attempt = 0; attempt < MANUAL_ADJUST_TRIES_MAX; attempt++) {
        let sent: Promise<void> | null = null;
        try {
            const [day, months] = await Promise.all([DAILY_ROOT + scanDate, MONTHLY_ROOT].map((path) => read(path, attempt > 0))) as [AdjustRecord, LedgerMap | null | undefined];
            if ([day, months?.[scanDate.slice(0, 7)]].some((record) => ledgerTokenSeen(record, token))) return { ok: sentWhole };
            const { updates, proof, whole } = manualAdjustPlan(sdk, scanDate, day, months, cod, dod, count, token, monthKept, adjustedAt);
            const plan = JSON.stringify(updates);
            if (plan === refused) return { ok: false };
            if (!whole && plan !== clamped && attempt < MANUAL_ADJUST_TRIES_MAX - 1) { clamped = plan; continue; }
            refused = plan;
            sentWhole = whole;
            await monthlyRootMutation(db, sdk, current, () => {
                sent = Promise.resolve(sdk.update(sdk.ref(db), updates, proof));
                return sent;
            }).catch((error) => { if (!sent) throw error; });
            await sent;
            return { ok: whole };
        } catch (error) {
            if (!current()) return { ok: false, stale: true };
            if (!sent || failureOf(error).txOutcome === 'not-applied' || failureOf(error).code === 'write_journal_unavailable') return { ok: false };
            if (!/permission[_ ]denied/i.test(String(failureOf(error).code || (error as CaughtFailure)?.message))) return { ok: false, pending: true };
        }
    }
    return { ok: false };
}

export async function commitPairedAdjustment(scanDate: string, cod: number, dod: number, count: number, manualAt: number): Promise<ManualAdjustStatus> {
    const { fb: sdk, db, authGeneration } = firebaseState as typeof firebaseState & LiveBackend;
    const current = () => firebaseState.db === db && firebaseState.authGeneration === authGeneration;
    const month = scanDate.slice(0, 7);
    const token = 'op_e' + crypto.randomUUID().replace(/-/g, '');
    const intent = { ...ledgerDeltaIntent('daily', scanDate, cod, dod, count, manualAt), month, token };
    const whole = (applied: LedgerDelta | null) => !!applied && applied.cod === cod && applied.dod === dod && applied.count === count;
    const deltaOf = (before: unknown, after: unknown) => ledgerAppliedDelta(ledgerTotalsOf(fieldsOf(before)), ledgerTotalsOf(fieldsOf(after)));
    const shown = (['dailyRevenueData', 'monthlyRevenueData'] as const).map((bucket, i) => {
        const key = i ? month : scanDate;
        const applied = applyLedgerBucketDelta(dataState[bucket], key, cod, dod, count);
        const record = dataState[bucket][key];
        return () => { if (record && dataState[bucket][key] === record) revertLedgerRecordInMemory(record, applied); };
    });
    let day: unknown = null, dayApplied: LedgerDelta | null = null, monthApplied: LedgerDelta | null = null;
    const updater: BackendUpdater = Object.assign((latest: unknown) => {
        if (LEDGER_JOURNAL_RULES.witness(latest, null, intent) === 'applied') return undefined;
        day = latest;
        const [next] = LEDGER_JOURNAL_RULES.plan([latest], intent);
        dayApplied = deltaOf(latest, next);
        return next;
    }, {
        connectionIntent: intent,
        txOutcomeWitness: (server: unknown, prior: unknown) => LEDGER_JOURNAL_RULES.witness(server, prior, intent),
        txPartner: { path: MONTHLY_ROOT, required: true, next: (months: unknown) => {
            const kept = { ...fieldsOf(fieldsOf(months)[month]) };
            const next = LEDGER_JOURNAL_RULES.plan([day, months], intent)[1];
            monthApplied = month in fieldsOf(next) ? deltaOf(kept, fieldsOf(next)[month]) : null;
            return next;
        } }
    });
    let failure: CaughtFailure | null = null;
    for (let attempt = 0; attempt < MANUAL_ADJUST_TRIES_MAX; attempt++) {
        try {
            const result = await notifyIfSlow(sdk.runTransaction(sdk.ref(db, DAILY_ROOT + scanDate), updater), DB_OP_TIMEOUT_MS,
                '⏳ បណ្តាញយឺត — កំពុងរង់ចាំ Server ទទួលការកែប្រែស្ថិតិ។ សូមកុំបញ្ចូលម្តងទៀត។');
            if (!current()) return { ok: false, stale: true };
            if (result.committed || LEDGER_JOURNAL_RULES.witness(result.snapshot?.val(), null, intent) === 'applied') return { ok: whole(dayApplied) && whole(monthApplied) };
            failure = null;
            break;
        } catch (error) {
            failure = failureOf(error);
            if (!current() || failure.txOutcome !== 'not-applied' || failure.noRetry) break;
        }
    }
    if (!current()) return { ok: false, stale: true };
    shown.forEach((revert) => revert());
    refreshCurrentHistoryView();
    return { ok: false, pending: failure?.txOutcome === 'unknown', refused: failure?.code === 'PAIR_REFUSED' };
}

type TwoBucketStatus = Awaited<ReturnType<typeof correctRevenueLedgerToActual>> & { pending?: boolean };
type Amounts = { cod: number, dod: number, count: number };
const sameAmounts = (first: Amounts, second: Amounts) => first.cod === second.cod && first.dod === second.dod && first.count === second.count;

export async function settleManualMonth(scanDate: string, saved: Promise<TwoBucketStatus>, wanted: Amounts, isCurrent: () => boolean): Promise<TwoBucketStatus> {
    let status = await saved;
    for (const wait of MONTH_CATCH_UP_MS) {
        if (status.ok || status.stale || status.pending || status.monthly.unknown || sameAmounts(status.daily, status.monthly)) return status;
        await new Promise((resolve) => setTimeout(resolve, wait));
        if (!isCurrent()) return { ...status, stale: true };
        const monthly = await alignMonthlyLedgerToDaily(scanDate.slice(0, 7), Promise.resolve(status.daily), Promise.resolve(status.monthly), isCurrent);
        status = { ...status, monthly, ok: !monthly.unknown && sameAmounts(status.daily, wanted) && sameAmounts(monthly, wanted) };
    }
    return status;
}

export async function reportUnsavedAdjustment(ops: unknown[]) {
    const { fb: sdk, db, authGeneration } = firebaseState as typeof firebaseState & LiveBackend;
    const day = (ops as AdjustOp[]).filter((op) => op.p[0] + '/' === DAILY_ROOT);
    const named = day.find((op) => op.p[2] === 'ops' && op.v !== null);
    if (!named) return;
    const [, namedDay = '', , token = ''] = named.p;
    const saved = await txReadServerValue(txRestUrl(sdk.ref(db, DAILY_ROOT + namedDay))).catch(quietlyAs('manual-adjust', null));
    if (firebaseState.db !== db || firebaseState.authGeneration !== authGeneration || ledgerTokenSeen(saved, token)) return;
    const changeOf = (field: string) => Number(day.find((op) => op.p[2] === field)?.v?.['.sv']?.increment) || 0;
    if (window.ZoeErrors) ZoeErrors.capture(new Error('Interrupted manual adjustment refused by the server'), { zone: 'money', context: 'reportUnsavedAdjustment', scanDate: namedDay });
    tellMoneyOutcome({ kind: 'adjustment-refused', day: namedDay, cod: changeOf('codDollar'), dod: changeOf('dodDollar'), count: changeOf('totalCount') });
}
