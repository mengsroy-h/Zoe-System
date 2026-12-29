import { SbNetworkError, SbRpcError, SbSnapshot, disconnectError, getAt } from './supabase-rtdb-nodes';
import { rpcFailureToError } from './supabase-refusals';
import type { DocView } from './supabase-doc-view';
import type { LiveState } from './supabase-live';
import type { SupabaseSync } from './supabase-sync';
import type { SbNode, SupabaseDatabase, SupabaseReference, SupabaseReplyDoc, SupabaseRpc, SupabaseTransport } from './supabase-types';
import type { BackendSnapshot } from './backend-types';

type ReadReply = { docs: SupabaseReplyDoc[] } | null | undefined;

export type DbReadTools = Pick<DocView, 'notify' | 'putAnsweredDoc' | 'setConnected'> & Pick<SupabaseSync, 'scheduleRetry'>
    & { rpc: SupabaseRpc; serverOffset: () => number };

export function attachDbReads(db: SupabaseDatabase, live: LiveState, transport: SupabaseTransport, tools: DbReadTools) {
    const { notify, putAnsweredDoc, setConnected, scheduleRetry, rpc, serverOffset } = tools;

    db.getForHealth = async <T>(ref: SupabaseReference<T>, timeoutMs: number, ownerCurrent = () => true, signal?: AbortSignal) => {
        const epoch = live.sessionEpoch;
        const scope = live.authScope;
        const topic = live.tenantTopic;
        const deadline = performance.now() + timeoutMs;
        const current = () => !live.closed && epoch === live.sessionEpoch && scope === live.authScope
            && topic === live.tenantTopic && !signal?.aborted && ownerCurrent();
        if (!current()) throw disconnectError();
        const path = ref._path;
        if (ref._db !== db || path.length !== 2) throw new Error('Health read requires a document reference');
        let res: ReadReply;
        try {
            res = await transport.rpc<ReadReply>('zoe_read', { p_root: path[0], p_key: path[1] }, timeoutMs,
                { observational: true, current, deadline, signal });
        } catch (e) {
            if (!current()) throw disconnectError();
            if (e instanceof SbNetworkError && e.message === 'timeout') throw new Error('Health database read timed out');
            throw e;
        }
        if (!current()) throw disconnectError();
        if (!res || !Array.isArray(res.docs)) throw new SbRpcError('bad read response', 'bad_response', 0, '');
        if (res.docs.length > 1 || res.docs.some(d => !d || d.r !== path[0] || d.k !== path[1] || d.v === undefined)) {
            throw new SbRpcError('bad read response', 'bad_response', 0, '');
        }
        return new SbSnapshot<T>(ref, res.docs.length ? res.docs[0].v as SbNode : null) as BackendSnapshot<T>;
    };

    db.get = async <T>(ref: SupabaseReference<T>) => {
        const epoch = live.sessionEpoch;
        const scope = live.authScope;
        const topic = live.tenantTopic;
        const current = () => !live.closed && epoch === live.sessionEpoch && scope === live.authScope && topic === live.tenantTopic;
        if (!current()) throw disconnectError();
        const path = ref._path;
        if (path[0] === '.info') return new SbSnapshot<T>(ref, path[1] === 'connected' ? live.connected : serverOffset()) as BackendSnapshot<T>;
        if (!path.length) throw new Error('get() on the database root is not supported');
        let res: ReadReply;
        try {
            res = await rpc<ReadReply>('zoe_read', { p_root: path[0], p_key: path.length > 1 ? path[1] : null });
            if (!res || !Array.isArray(res.docs)) throw new SbRpcError('bad read response', 'bad_response', 0, '');
        } catch (e) {
            if (!current()) throw disconnectError();
            if (e instanceof SbNetworkError) {
                setConnected(false);
                scheduleRetry();
                throw new Error('Client is offline.');
            }
            throw rpcFailureToError(e, path);
        }
        if (!current()) throw disconnectError();
        for (const d of (res && res.docs) || []) {
            if (typeof d.s === 'number' && d.s > 0) putAnsweredDoc(d);
        }
        let node: SbNode = null;
        if (path.length === 1) {
            const out = Object.create(null);
            for (const d of (res && res.docs) || []) if (d.v !== null && d.v !== undefined) out[d.k] = d.v;
            node = Object.keys(out).length ? out : null;
        } else {
            const doc = ((res && res.docs) || []).find((d) => d.k === path[1]);
            node = getAt(doc ? doc.v as SbNode : null, path.slice(2));
        }
        notify();
        return new SbSnapshot<T>(ref, node) as BackendSnapshot<T>;
    };
}
