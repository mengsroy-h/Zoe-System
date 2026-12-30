import { firebaseState } from '../core/state';
import { alignMonthlyLedgerToDaily, ledgerAppliedDelta, ledgerDeltaWithClamp, ledgerLatestMonths, ledgerManualNotes, ledgerOpRing, ledgerOpRingOf, ledgerTokenSeen, ledgerTotalsOf } from '../domain/ledger';
import { getServerNow } from '../core/clock';
import { dbOp } from './network';
import { monthlyRootMutation } from './scan-operation';
import { txReadServerValue, txRestUrl } from './tx-outcome';
import { tellMoneyOutcome } from '../core/app-calls';
import type { correctRevenueLedgerToActual, LedgerMap } from '../domain/ledger';
import type { LedgerBucketView, LedgerTotals } from '../domain/statistics';
import type { BackendSdk, BackendUpdateProof, CaughtFailure, LiveBackend } from './backend-types';
import { failureOf } from '../core/check';

type AdjustRecord = LedgerBucketView | null | undefined;
type AdjustOp = { p: string[]; v?: { '.sv'?: { increment?: unknown } } | null };

export type ManualAdjustStatus = { ok: boolean, stale?: boolean, pending?: boolean };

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
    const saved = await txReadServerValue(txRestUrl(sdk.ref(db, DAILY_ROOT + named.p[1]))).catch(() => null);
    if (firebaseState.db !== db || firebaseState.authGeneration !== authGeneration || ledgerTokenSeen(saved, named.p[3])) return;
    const changeOf = (field: string) => Number(day.find((op) => op.p[2] === field)?.v?.['.sv']?.increment) || 0;
    if (window.ZoeErrors) ZoeErrors.capture(new Error('Interrupted manual adjustment refused by the server'), { zone: 'money', context: 'reportUnsavedAdjustment', scanDate: named.p[1] });
    tellMoneyOutcome({ kind: 'adjustment-refused', day: named.p[1], cod: changeOf('codDollar'), dod: changeOf('dodDollar'), count: changeOf('totalCount') });
}
