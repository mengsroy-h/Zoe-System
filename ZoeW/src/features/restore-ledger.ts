import { firebaseState } from '../core/state';
import { DB_LISTENER_KEY_DAILY_REVENUE } from '../core/text';
import { getFormattedDate } from '../core/timezone';
import { barcodeEntriesOf } from '../domain/barcode';
import { ledgerDedOf, ledgerMonthTrimmed } from '../domain/ledger';
import { readRestoreServerNode } from '../services/server-node';
import { dbListenerViewIsStale } from '../services/listener-health';
import { must } from '../core/check';
import { roundMoney } from '../core/money';
import type { DeletedParcelRow } from '../domain/parcel';
import type { LedgerBucketView, LedgerDeduction } from '../domain/statistics';

export type RestoreRevenueDelta = { scanDate: string; bucket?: string; cod?: number; dod?: number; count?: number };
export type RestoreLedgerKey = { path: string; value: { at: number; cod: number; dod: number; count: number; back: true; undo?: true } };
type RestoreLedgerEntry = LedgerDeduction & { trimmed?: boolean };
type RestoreTotals = Record<string, { cod: number; dod: number; count: number }>;

export function appendRestoreRevenueIncrements(updates: Record<string, unknown>, deltas: readonly RestoreRevenueDelta[]) {
    const daily: RestoreTotals = {};
    const monthly: RestoreTotals = {};
    deltas.forEach((delta) => {
        const scanDate = delta.scanDate || getFormattedDate();
        const month = scanDate.substring(0, 7);
        if (!daily[scanDate]) daily[scanDate] = { cod: 0, dod: 0, count: 0 };
        if (!monthly[month]) monthly[month] = { cod: 0, dod: 0, count: 0 };
        if (delta.bucket !== 'monthly') {
            daily[scanDate].cod += parseFloat(delta.cod) || 0;
            daily[scanDate].dod += parseFloat(delta.dod) || 0;
            daily[scanDate].count += parseFloat(delta.count) || 0;
        }
        if (delta.bucket !== 'daily') {
            monthly[month].cod += parseFloat(delta.cod) || 0;
            monthly[month].dod += parseFloat(delta.dod) || 0;
            monthly[month].count += parseFloat(delta.count) || 0;
        }
    });
    const append = (path: string, amount: number) => {
        const value = roundMoney(parseFloat(amount) || 0);
        if (value) updates[path] = must(firebaseState.fb, 'fb').increment(value);
    };
    Object.keys(daily).forEach((scanDate) => {
        const delta = daily[scanDate];
        append(`zoew_daily_revenue_cod_dod/${scanDate}/codDollar`, delta.cod);
        append(`zoew_daily_revenue_cod_dod/${scanDate}/dodDollar`, delta.dod);
        append(`zoew_daily_revenue_cod_dod/${scanDate}/totalCount`, delta.count);
    });
    Object.keys(monthly).forEach((month) => {
        const delta = monthly[month];
        append(`zoew_monthly_revenue_cod_dod/${month}/codDollar`, delta.cod);
        append(`zoew_monthly_revenue_cod_dod/${month}/dodDollar`, delta.dod);
        append(`zoew_monthly_revenue_cod_dod/${month}/totalCount`, delta.count);
    });
}

export function restoreAwaitsLedgerView(item: DeletedParcelRow | null | undefined) {
    return !!item && (item.trashReason === 'returned' || item.trashReason === 'remove') && Array.isArray(item.barcodes) && item.barcodes.length > 0
        && !item.barcodes.some((b) => b && b.isDeducted) && dbListenerViewIsStale(DB_LISTENER_KEY_DAILY_REVENUE);
}

export async function restoreLedgerKeyFor(item: DeletedParcelRow | null | undefined, trashId: string, revenueDeltas: RestoreRevenueDelta[]) {
    const at = item ? item.deletedAt : null;
    const needsProof = !!item && (item.trashReason === 'returned' || item.trashReason === 'remove' || item.isFromDeletion === false || 'deducted' in item && item.deducted === true || barcodeEntriesOf(item.barcodes).some(({ barcode }) => barcode?.isDeducted));
    if (!item || !needsProof && item.trashReason !== 'returned' && item.trashReason !== 'remove') return null;
    if (typeof at !== 'number' || !isFinite(at) || at <= 0) {
        if (needsProof) throw new Error('RESTORE_LEDGER_PROOF_REQUIRED');
        return null;
    }
    const scanDate = item.scanDate || getFormattedDate(new Date(at));
    if (typeof scanDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(scanDate) || !/^[a-zA-Z0-9_-]{1,64}$/.test(trashId)) {
        if (needsProof) throw new Error('RESTORE_LEDGER_PROOF_REQUIRED');
        return null;
    }
    const readDb = firebaseState.db;
    const generation = firebaseState.authGeneration;
    const api = firebaseState.fb;
    const paths = [`zoew_daily_revenue_cod_dod/${scanDate}`, `zoew_monthly_revenue_cod_dod/${scanDate.substring(0, 7)}`];
    const records = await Promise.all(paths.map(path => readRestoreServerNode<LedgerBucketView>(must(api, 'api'), must(readDb, 'readDb'), path)));
    if (firebaseState.db !== readDb || firebaseState.authGeneration !== generation) throw new Error('RESTORE_SESSION_SWITCHED');
    const monthTrimmed = records[1] === null && ledgerMonthTrimmed(await readRestoreServerNode(must(api, 'api'), must(readDb, 'readDb'), 'zoew_monthly_revenue_cod_dod'), scanDate.substring(0, 7));
    if (firebaseState.db !== readDb || firebaseState.authGeneration !== generation) throw new Error('RESTORE_SESSION_SWITCHED');
    const entries: (RestoreLedgerEntry | null)[] = records.map(record => {
        const entry = ledgerDedOf(record, trashId);
        return entry && entry.at === at ? entry : null;
    });
    if (monthTrimmed && entries[0]) entries[1] = { ...entries[0], trimmed: true };
    if (needsProof && entries.some(entry => !entry)) {
        const listed = barcodeEntriesOf(item.barcodes);
        const pending = listed.length > 0 && !listed.some(({ barcode }) => barcode?.isDeducted) && entries.every(entry => !entry);
        throw new Error(pending ? 'RESTORE_LEDGER_PENDING' : 'RESTORE_LEDGER_PROOF_REQUIRED');
    }
    if (!revenueDeltas.length && entries[0] && !entries[0].back) {
        revenueDeltas.push({ scanDate, cod: entries[0].cod, dod: entries[0].dod, count: entries[0].count });
    }
    const fallback = revenueDeltas.map(delta => ({ ...delta }));
    revenueDeltas.length = 0;
    const keys: RestoreLedgerKey[] = [];
    ['daily', 'monthly'].forEach((bucket, i) => {
        const entry = entries[i];
        if (entry?.trimmed || bucket === 'monthly' && monthTrimmed) return;
        if (!entry) {
            fallback.forEach(delta => revenueDeltas.push({ ...delta, bucket }));
            return;
        }
        revenueDeltas.push({ scanDate, bucket, cod: entry.back ? 0 : entry.cod, dod: entry.back ? 0 : entry.dod, count: entry.back ? 0 : entry.count });
        keys.push({ path: `${paths[i]}/ded/${trashId}`, value: { at, cod: entry.cod, dod: entry.dod, count: entry.count, back: true } });
    });
    return keys;
}
