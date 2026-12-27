import { firebaseState } from '../core/state';
import { ledgerAppliedDelta, ledgerDeltaWithClamp, ledgerLatestMonths, ledgerOpRing, ledgerOpRingOf, ledgerTotalsOf, newLedgerToken } from '../domain/ledger';
import { dbOp } from './network';
import { monthlyRootMutation } from './scan-operation';
import { txReadServerValue, txRestUrl } from './tx-outcome';

export type ManualAdjustStatus = { ok: boolean, stale?: boolean, pending?: boolean };

const MANUAL_ADJUST_TRIES = 3;
const DAILY_ROOT = 'zoew_daily_revenue_cod_dod/';
const MONTHLY_ROOT = 'zoew_monthly_revenue_cod_dod';

function appendBucketIncrements(updates: Record<string, any>, sdk, path: string, record, after, token: string) {
    for (const field of ['codDollar', 'dodDollar', 'totalCount']) {
        const stored = record ? record[field] : undefined;
        if (stored !== undefined && stored !== null && typeof stored !== 'number') updates[path + '/' + field] = after[field];
        else updates[path + '/' + field] = sdk.increment(after[field] - (stored || 0));
    }
    const ring = ledgerOpRing(record, token);
    for (const key of Object.keys(ledgerOpRingOf(record))) if (!(key in ring)) updates[path + '/ops/' + key] = null;
    updates[path + '/ops/' + token] = ring[token];
}

export function manualAdjustPlan(sdk, scanDate: string, day, months, cod: number, dod: number, count: number, token: string, monthKept: boolean) {
    const month = scanDate.slice(0, 7);
    const path = DAILY_ROOT + scanDate;
    const before = ledgerTotalsOf(day);
    const after = ledgerDeltaWithClamp(before, cod, dod, count, 'Daily', scanDate);
    const updates: Record<string, any> = {};
    appendBucketIncrements(updates, sdk, path, day, after, token);
    const proof = { token, before: [{ path, ops: ledgerOpRingOf(day) }] };
    const applied = ledgerAppliedDelta(before, after);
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
    const { fb: sdk, db, authGeneration }: any = firebaseState;
    const current = () => firebaseState.db === db && firebaseState.authGeneration === authGeneration;
    const token = newLedgerToken();
    const read = (path: string, fresh: boolean) => {
        const ref = sdk.ref(db, path);
        return fresh ? txReadServerValue(txRestUrl(ref)) : dbOp(sdk.get(ref)).then((snapshot) => snapshot.val());
    };
    let refused = '';
    for (let attempt = 0; attempt < MANUAL_ADJUST_TRIES; attempt++) {
        let sent: Promise<void> | null = null;
        try {
            const [day, months] = await Promise.all([DAILY_ROOT + scanDate, MONTHLY_ROOT].map((path) => read(path, attempt > 0)));
            const { updates, proof, whole } = manualAdjustPlan(sdk, scanDate, day, months, cod, dod, count, token, monthKept);
            const plan = JSON.stringify(updates);
            if (plan === refused) return { ok: false };
            refused = plan;
            await monthlyRootMutation(db, sdk, current, () => {
                sent = Promise.resolve(sdk.update(sdk.ref(db), updates, proof));
                return sent;
            }).catch((error) => { if (!sent) throw error; });
            await sent;
            return { ok: whole };
        } catch (error) {
            if (!current()) return { ok: false, stale: true };
            if (!sent || error?.txOutcome === 'not-applied' || error?.code === 'write_journal_unavailable') return { ok: false };
            if (!/permission[_ ]denied/i.test(String(error?.code || error?.message))) return { ok: false, pending: true };
        }
    }
    return { ok: false };
}
