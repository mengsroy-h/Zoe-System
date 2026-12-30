import { SbRpcError, canonicalJson, firebaseLikeError } from './supabase-rtdb-nodes';
import type { SbNodeLike } from './supabase-rtdb-nodes';
import type { SbNode, SbOp, SbTree } from './supabase-types';
import { failureOf } from '../core/check';

export const SB_REPLAY_REFUSAL_PROOFS = Object.freeze([
    { code: '42501', message: 'permission_denied', detail: null },
    { code: '22023', message: 'quota_exceeded', detail: 'bytes' },
    { code: '22023', message: 'invalid_path', detail: '' },
    { code: '22023', message: 'invalid_op', detail: 'overlap' },
    { code: '22023', message: 'invalid_data', detail: 'root' },
    { code: '22023', message: 'invalid_data', detail: 'depth' },
    { code: '22023', message: 'invalid_data', detail: 'number' },
    { code: '22023', message: 'invalid_data', detail: 'key' }
].map((proof) => Object.freeze(proof)));

export function sbReplayRefusalProvesUnsent(error: unknown): error is SbRpcError {
    return error instanceof SbRpcError && SB_REPLAY_REFUSAL_PROOFS.some((proof) => proof.code === error.code && proof.message === error.message
        && (proof.detail === null || proof.detail === (error.detail || '')));
}

export function sbPairRefused(error: unknown, ops: unknown): error is SbRpcError {
    return error instanceof SbRpcError && error.code === '22023' && error.message === 'invalid_op' && !error.detail
        && Array.isArray(ops) && ops.length === 2 && ops.every((op) => op?.k === 'cas');
}

export const sbRefusalProvesUnsent = (error: unknown, ops: unknown) => sbReplayRefusalProvesUnsent(error) || sbPairRefused(error, ops);

export const SB_PURGE_REFUSAL_PROOFS = Object.freeze([
    { code: 'PT409', message: 'purge-source-conflict' }
].map((proof) => Object.freeze(proof)));

export function sbPurgeRefusalProvesUnsent(error: unknown): error is SbRpcError {
    return error instanceof SbRpcError && SB_PURGE_REFUSAL_PROOFS.some((proof) => proof.code === error.code && proof.message === error.message);
}

const sbLedgerTagged = (value: SbNodeLike) => !!value && typeof value === 'object' && !Array.isArray(value) && typeof value.op === 'string';

export const sbLedgerIntent = (intent: { kind?: unknown } | null | undefined) => !!intent && typeof intent === 'object' && (intent.kind === 'revenue-delta' || intent.kind === 'ledger-event');

const sbLedgerBody = (record: SbNodeLike): SbNode => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return record === undefined ? null : record;
    const body = { ...record };
    delete body.op;
    delete body.ops;
    return body;
};

const sbMonthMoved = (base: SbNodeLike, next: SbNodeLike) => canonicalJson(sbLedgerBody(next))
    !== canonicalJson(sbLedgerBody(base === undefined || base === null ? { codDollar: 0, dodDollar: 0, totalCount: 0 } : base));

export function sbPlainCasRow(row: { intent?: unknown; ops: SbOp[] } | null | undefined) {
    return !!row && !row.intent && Array.isArray(row.ops) && row.ops.length > 0 && row.ops.every((op) => op && op.k === 'cas'
        && (!sbLedgerTagged(op.v) || !!op.x && typeof op.x === 'object' && !Array.isArray(op.x) && !sbMonthMoved(op.x, op.v))
        && !(Array.isArray(op.p) && op.p.length === 1 && op.p[0] === 'zoew_monthly_revenue_cod_dod'
            && op.v && typeof op.v === 'object' && Object.keys(op.v).some((month) => sbLedgerTagged((op.v as SbTree)[month]))
            && Object.keys(op.v).some((month) => sbMonthMoved(op.x && typeof op.x === 'object' ? op.x[month] : null, (op.v as SbTree)[month]))));
}

export const journalUnavailable = (path: string[]) => Object.assign(firebaseLikeError('write_journal_unavailable', path), { txOutcome: 'not-applied', noRetry: true });

export const rpcFailureToError = (e: unknown, path: string[]) => {
    if (e instanceof SbRpcError) {
        if (e.code === 'write_journal') return journalUnavailable(path);
        if (e.code === '42501' || e.status === 401 || e.status === 403) return firebaseLikeError('permission_denied', path);
        return firebaseLikeError(e.message || 'error', path, e.detail);
    }
    return firebaseLikeError('unknown', path, String((e && failureOf(e).message) || e));
};
