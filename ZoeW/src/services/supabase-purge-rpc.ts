import { SB_OP_REPLAY_SAFE_MS } from './supabase-limits';
import { SbNetworkError, SbRpcError, canonicalJson, cloneCanonical } from './supabase-rtdb-nodes';
import { WRITE_JOURNAL_MAX_BYTES } from './write-journal';
import { REGISTRY_RELEASES_ROOT, registryPurgeRowOps } from '../domain/registry-purge-proof';
import type { RegistryPurgeIntent } from '../domain/registry-purge-proof';
import type { createServerClock } from './supabase-server-clock';
import type { LiveState } from './supabase-live';
import type { SbOp, SbTree, SupabaseReplyDoc, SupabaseRpc, SupabaseRules } from './supabase-types';
import type { WriteJournalRow } from './write-journal';

type PurgeProof = { outcome: string; proof?: string; [key: string]: unknown };
export type PurgeReply = { ok: boolean; seq: number; now: number; replayed?: boolean; docs: SupabaseReplyDoc[]; purge: PurgeProof };
type PurgeRules = NonNullable<SupabaseRules['registryPurge']>;
type Journal = NonNullable<SupabaseRules['writeJournal']>;

export type PurgeRpcTools = Pick<ReturnType<typeof createServerClock>, 'noteServerTime' | 'serverNowSeen' | 'serverNowIsOld'>
    & { rpc: SupabaseRpc; writeSessionWitness: () => () => boolean };

export function createPurgeRpc(live: LiveState, writeJournal: SupabaseRules['writeJournal'] | null, purgeRules: PurgeRules | null, tools: PurgeRpcTools) {
    const { noteServerTime, serverNowSeen, serverNowIsOld, rpc, writeSessionWitness } = tools;

    const purgeLikeOps = (ops: SbOp[]) => ops.some(op => op?.p?.[0] === REGISTRY_RELEASES_ROOT && op.v !== null
        || op?.p?.[0] === 'zoew_trash_consumptions' && (op.v as SbTree | null | undefined)?.kind === 'purge')
        || ops.some(op => op?.p?.[0] === 'zoew_recently_deleted_cod_dod' && op.v === null)
            && ops.some(op => op?.p?.[0] === 'zoew_barcode_registry' && op.v === null);

    const purgeScopedIntent = (row: WriteJournalRow | null | undefined): RegistryPurgeIntent | null => {
        if (!purgeRules || !row || typeof row.scope !== 'string' || typeof row.topic !== 'string' || !row.topic.startsWith('zoe:')
            || row.topic.length <= 4 || !/^[A-Za-z0-9_-]{16,64}$/.test(row.opId) || row.intent) return null;
        const split = row.scope.lastIndexOf('|');
        const uid = row.scope.slice(split + 1);
        const intent = split > 0 && uid ? purgeRules.intent(row.ops) : null;
        if (!intent || !intent.receipts.every(receipt => receipt.releasedBy === uid && receipt.scope === row.scope.slice(0, split) + '#' + row.topic.slice(4))) return null;
        return intent;
    };

    const purgeContext = async (row: WriteJournalRow): Promise<Record<string, unknown> & { tenant: string }> => {
        const intent = row?.v === 1 && row.writeProtocol === 3 ? purgeScopedIntent(row) : null;
        if (!intent || typeof row.purgeHash !== 'string' || !/^[a-f0-9]{64}$/.test(row.purgeHash)
            || await (purgeRules as PurgeRules).hash(row.ops) !== row.purgeHash) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
        const first = intent.receipts[0];
        return { v: 1, tenant: row.topic.slice(4), actorUid: first.releasedBy, opId: row.opId, hash: row.purgeHash,
            sourceId: intent.sourceId, generation: first.generation, deletedAt: first.deletedAt, rowBirth: first.rowBirth, rowCount: first.rowCount };
    };

    const purgeRpc = async (row: WriteJournalRow, readOnly: boolean) => {
        const admitted = writeSessionWitness();
        if (!admitted()) throw new SbNetworkError('local session closed', true);
        const epoch = live.sessionEpoch;
        const context = await purgeContext(row);
        if (!admitted()) throw new SbNetworkError('local session closed', true);
        if (live.closed || !live.authed || epoch !== live.sessionEpoch || row.scope !== live.authScope || row.topic !== live.tenantTopic || row.topic !== 'zoe:' + live.serverTenant) {
            throw new SbRpcError('purge context changed', 'purge_context', 0, '');
        }
        if (!readOnly) {
            const prior = writeJournal?.list(row.scope, row.topic).find(item => item.opId === row.opId);
            if (!prior || prior.discarded === true || prior.writeProtocol !== 3 || prior.purgeHash !== row.purgeHash
                || prior.awaitingRecovery === true || canonicalJson(prior.ops) !== canonicalJson(row.ops)) throw new SbRpcError('purge journal unverified', 'purge_context', 0, '');
            const age = serverNowSeen() - prior.sentAfter;
            if (!(prior.stage === 'purge-queued' && prior.sentAfter === 0 && !prior.uncertain
                || (prior.stage === 'sent' || prior.stage === 'cancelled') && prior.sentAfter > 0 && age >= 0 && age <= SB_OP_REPLAY_SAFE_MS)) {
                throw new SbRpcError('purge journal changed', 'purge_context', 0, '');
            }
            if (serverNowIsOld()) throw new SbNetworkError('server time unavailable', true);
            const sent = Object.assign({}, prior, { stage: 'sent', awaitingRecovery: false,
                sentAfter: prior.sentAfter > 0 ? prior.sentAfter : serverNowSeen() });
            if (!(sent.sentAfter > 0) || JSON.stringify(sent).length > WRITE_JOURNAL_MAX_BYTES || !(writeJournal as Journal).put(sent)) {
                throw new SbRpcError('write journal unavailable', 'write_journal', 0, '');
            }
        }
        let data: PurgeReply;
        const t0 = performance.now();
        const wallStarted = Date.now();
        const rowOps = (typeof purgeRules?.rowOps === 'function' ? purgeRules.rowOps : registryPurgeRowOps)(row.ops);
        try {
            if (!rowOps) throw new SbRpcError('purge context unverified', 'purge_context', 0, '');
            data = await rpc(readOnly ? 'zoe_purge_status_v1' : 'zoe_purge_execute_v1', {
                p_expected_tenant: context.tenant, p_op_id: row.opId, p_ops: cloneCanonical(rowOps)
            }, undefined, undefined, undefined, admitted);
            const proof = data?.purge;
            if (!data || data.ok !== true || !Number.isSafeInteger(data.seq) || data.seq < 0 || !Number.isFinite(data.now) || !(data.now > 0)
                || !Array.isArray(data.docs) || !proof || Object.keys(proof).length !== Object.keys(context).length + 2
                || !Object.keys(context).every(key => proof[key] === context[key])
                || !(proof.outcome === 'applied' && (proof.proof === 'operation' || proof.proof === 'release-set')
                    || proof.outcome === 'unknown' && proof.proof === 'none')
                || (readOnly || proof.proof !== 'operation') && data.docs.length) throw new SbRpcError('purge reply unreadable', 'bad_response', 0, '');
            if (data.docs.length) {
                const expected = new Map(rowOps.map(op => [op.p.join('/'), op.v]));
                const seen = new Set();
                if (data.docs.length !== expected.size || data.docs.some(doc => {
                    const key = doc?.r + '/' + doc?.k;
                    if (!expected.has(key) || seen.has(key) || !Number.isSafeInteger(doc.s) || doc.s < 0 || doc.s > data.seq
                        || !Object.prototype.hasOwnProperty.call(doc, 'v') || canonicalJson(doc.v) !== canonicalJson(expected.get(key))) return true;
                    seen.add(key); return false;
                })) throw new SbRpcError('purge effects unreadable', 'bad_response', 0, '');
            } else if (!readOnly && proof.proof === 'operation' && data.replayed !== true) {
                data.docs = rowOps.filter(op => op.v === null).map(op => ({ r: op.p[0], k: op.p[1], v: null, s: data.seq }));
            }
            if (!live.closed && epoch === live.sessionEpoch && row.scope === live.authScope && row.topic === live.tenantTopic) noteServerTime(data.now, t0, wallStarted);
        } catch (error) {
            if (!readOnly && writeJournal) {
                const retained = writeJournal.list(row.scope, row.topic).find(item => item.opId === row.opId);
                if (retained && retained.discarded !== true) writeJournal.put(Object.assign({}, retained, error instanceof SbNetworkError && error.unsent
                    && !retained.uncertain ? { stage: 'purge-queued', sentAfter: 0 } : { uncertain: true }));
            }
            throw error;
        }
        return data;
    };

    return { purgeLikeOps, purgeScopedIntent, purgeRpc };
}
