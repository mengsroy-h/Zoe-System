import { isRecord } from '../core/check';
import { isNode } from './supabase-node';
import { SbRpcError } from './supabase-rtdb-nodes';
import type { BackendAccount } from './backend-types';
import type { BatchReply } from './supabase-batch-rpc';
import type { PullReply, PullRow } from './supabase-pull-apply';
import type { PurgeReply } from './supabase-purge-rpc';
import type { ResetReply } from './supabase-pickup-reset-rpc';
import type { SupabaseReplyDoc, SupabaseWriteReply } from './supabase-types';

export type WriteReply = NonNullable<SupabaseWriteReply> & { replayed?: boolean };

const unreadable = (what: string) => new SbRpcError(what, 'bad_response', 0, '');

const isSeq = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function isReplyDoc(value: unknown): value is SupabaseReplyDoc {
    return isRecord(value) && typeof value.r === 'string' && typeof value.k === 'string' && (value.v === undefined || isNode(value.v))
        && (value.s === undefined || value.s === null || typeof value.s === 'number');
}

const MAX_SEQ = Number.MAX_SAFE_INTEGER;

type WireRow = { r?: unknown; k?: unknown; s?: unknown } | null | undefined;

function arePullRows(rows: WireRow[]): rows is PullRow[] {
    for (const row of rows) {
        if (!row || typeof row.r !== 'string' || typeof row.k !== 'string' || typeof row.s !== 'number' || !(row.s >= 0 && row.s <= MAX_SEQ) || row.s % 1 !== 0) return false;
    }
    return true;
}

const isPullReply = (value: unknown): value is PullReply => isRecord(value) && Array.isArray(value.rows) && isSeq(value.seq) && arePullRows(value.rows);

export function readPullReply(value: unknown): PullReply {
    if (!isPullReply(value)) throw unreadable('bad pull response');
    return value;
}

const isDocsReply = (value: unknown): value is Record<string, unknown> & { docs: SupabaseReplyDoc[] } => isRecord(value) && Array.isArray(value.docs) && value.docs.every(isReplyDoc);

export function readReplyDocs(value: unknown): SupabaseReplyDoc[] {
    if (!isDocsReply(value)) throw unreadable('bad read response');
    return value.docs;
}

export function isWriteReply(value: unknown): value is WriteReply {
    return isRecord(value) && (value.ok === true || value.conflict === true) && (value.value === undefined || isNode(value.value));
}

export function readWriteReply(value: unknown): WriteReply {
    if (!isWriteReply(value)) throw unreadable('write reply unreadable');
    return value;
}

export function readServerTime(value: unknown): number {
    return typeof value === 'number' ? value : NaN;
}

const isAccountRow = (value: unknown): value is BackendAccount => isRecord(value) && typeof value.tenant_id === 'string' && typeof value.status === 'string';

export function readAccountRow(value: unknown): BackendAccount | null {
    if (!Array.isArray(value) || value.length && !isAccountRow(value[0])) throw unreadable('account reply unreadable');
    return value.length ? value[0] : null;
}

export function readDocValue(value: unknown, key: string): unknown {
    return isDocsReply(value) ? value.docs.find((doc) => doc.k === key)?.v : null;
}

const isPurgeReply = (value: unknown): value is PurgeReply => isRecord(value) && value.ok === true && isSeq(value.seq)
    && typeof value.now === 'number' && value.now > 0 && Number.isFinite(value.now) && isDocsReply(value) && isRecord(value.purge);

export function readPurgeReply(value: unknown): PurgeReply {
    if (!isPurgeReply(value)) throw unreadable('purge reply unreadable');
    return value;
}

export function isBatchReply(value: unknown, opIds: ReadonlyArray<string | null>): value is BatchReply {
    if (!isRecord(value) || value.ok !== true || !isSeq(value.seq) || !isSeq(value.startSeq) || value.seq < value.startSeq
        || !Array.isArray(value.results) || value.results.length !== opIds.length || !isDocsReply(value)) return false;
    const { seq, startSeq, docs, results } = value;
    return docs.every((doc) => 'v' in doc && isSeq(doc.s) && doc.s > startSeq && doc.s <= seq)
        && results.every((one, i) => isRecord(one) && typeof one.status === 'string' && one.opId === opIds[i]);
}

export function isResetReply(value: unknown): value is ResetReply {
    return isRecord(value) && isSeq(value.seq) && isSeq(value.now) && value.now > 0 && isDocsReply(value)
        && (value.replayed === undefined || typeof value.replayed === 'boolean');
}
