import type { SupabaseReplyDoc as ReplyDoc, SupabaseRpc, SupabaseSessionView } from './supabase-types';
import { SbNetworkError, SbRpcError, exportVal, cloneCanonical, disconnectError } from './supabase-rtdb-nodes';

type BatchItem = { opId?: unknown };
type BatchReply = { ok: unknown; seq: number; startSeq: number; now?: number; docs: ReplyDoc[]; results: Array<{ status: string; opId: unknown }> };

export type BatchRpcTools = {
    rpc: SupabaseRpc;
    writeSessionWitness: () => () => boolean;
    waitForWriteRecovery: () => Promise<void>;
    waitForLink: () => Promise<void>;
    requestSync: () => void;
    setConnected: (value: boolean) => void;
    scheduleRetry: () => void;
    applyWriteResult: (res: BatchReply, advanceCursor?: boolean) => void;
    putAnsweredDoc: (doc: ReplyDoc) => void;
    notify: () => void;
    rpcFailureToError: (error: unknown, path: string[]) => Error;
};

export function createBatchRpc(view: SupabaseSessionView, tools: BatchRpcTools) {
    const { rpc, writeSessionWitness, waitForWriteRecovery, waitForLink, requestSync, setConnected, scheduleRetry,
        applyWriteResult, putAnsweredDoc, notify, rpcFailureToError } = tools;
    let barcodeHoldersRpc = true;
    const batchRpcMissing: string[] = [];

    const findBarcodeHolders = async (code: string) => {
        const epoch = view.sessionEpoch;
        const scope = view.authScope;
        const topic = view.tenantTopic;
        const current = () => !view.closed && epoch === view.sessionEpoch && scope === view.authScope && topic === view.tenantTopic;
        if (!current()) throw disconnectError();
        if (!barcodeHoldersRpc || typeof code !== 'string' || !code.length) return null;
        let res: { docs: ReplyDoc[] };
        try {
            res = await rpc('zoe_find_barcode_holders', { p_code: code });
            if (!res || !Array.isArray(res.docs)) throw new SbRpcError('bad read response', 'bad_response', 0, '');
            for (const d of res.docs) {
                if (!d || typeof d.r !== 'string' || typeof d.k !== 'string'
                    || d.r !== 'zoew_scan_history_cod_dod' && d.r !== 'zoew_recently_deleted_cod_dod') {
                    throw new SbRpcError('bad read response', 'bad_response', 0, '');
                }
            }
        } catch (e) {
            if (!current()) throw disconnectError();
            if (e instanceof SbRpcError && e.code === 'PGRST202') {
                barcodeHoldersRpc = false;
                return null;
            }
            if (e instanceof SbNetworkError) {
                setConnected(false);
                scheduleRetry();
                throw new Error('Client is offline.');
            }
            throw rpcFailureToError(e, ['zoew_scan_history_cod_dod']);
        }
        if (!current()) throw disconnectError();
        const history = Object.create(null);
        const trash = Object.create(null);
        for (const d of res.docs) {
            if (typeof d.s === 'number' && d.s > 0) putAnsweredDoc(d);
            if (d.v === null || d.v === undefined) continue;
            if (d.r === 'zoew_scan_history_cod_dod') history[d.k] = cloneCanonical(d.v);
            else trash[d.k] = cloneCanonical(d.v);
        }
        notify();
        return [Object.keys(history).length ? exportVal(history) : null, Object.keys(trash).length ? exportVal(trash) : null];
    };

    const batchCommit = async (name: string, items: BatchItem[], ownerCurrent?: () => boolean) => {
        const epoch = view.sessionEpoch;
        const scope = view.authScope;
        const topic = view.tenantTopic;
        const admitted = writeSessionWitness();
        const current = () => !view.closed && view.authed && epoch === view.sessionEpoch && scope === view.authScope && topic === view.tenantTopic && admitted()
            && (typeof ownerCurrent !== 'function' || ownerCurrent());
        if (batchRpcMissing.indexOf(name) !== -1) return null;
        if (!current() || typeof topic !== 'string' || !topic.startsWith('zoe:') || topic.length <= 4
            || !Array.isArray(items) || !items.length) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
        await waitForWriteRecovery();
        if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
        await waitForLink();
        if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
        let res: BatchReply;
        try {
            res = await rpc(name, { p_expected_tenant: topic.slice(4), p_items: items }, undefined, undefined, undefined, current);
        } catch (e) {
            if (e instanceof SbRpcError && e.code === 'PGRST202') {
                batchRpcMissing.push(name);
                if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'not-applied', noRetry: true });
                return null;
            }
            if (current()) requestSync();
            throw e;
        }
        if (!current()) throw Object.assign(disconnectError(), { txOutcome: 'unknown', noRetry: true });
        const readable = !!res && typeof res === 'object' && !Array.isArray(res) && res.ok === true
            && Number.isSafeInteger(res.seq) && Number.isSafeInteger(res.startSeq) && res.seq >= res.startSeq
            && Array.isArray(res.docs) && Array.isArray(res.results) && res.results.length === items.length
            && res.docs.every((d) => !!d && typeof d === 'object' && typeof d.r === 'string' && typeof d.k === 'string' && 'v' in d
                && Number.isSafeInteger(d.s) && d.s > res.startSeq && d.s <= res.seq)
            && res.results.every((r, i) => !!r && typeof r === 'object' && typeof r.status === 'string'
                && r.opId === (typeof items[i]?.opId === 'string' ? items[i].opId : null));
        if (!readable) {
            requestSync();
            throw Object.assign(new SbRpcError('batch commit reply unreadable', 'bad_response', 0, ''), { txOutcome: 'unknown', noRetry: true });
        }
        applyWriteResult(res, true);
        notify();
        return { ok: true, seq: res.seq, startSeq: res.startSeq, now: res.now, docs: [], results: cloneCanonical(res.results), rpc: name };
    };

    return {
        findBarcodeHolders,
        commitScanOperations: (items: BatchItem[], ownerCurrent?: () => boolean) => batchCommit('zoe_scan_commit_v3', items, ownerCurrent),
        cleanupPickupBatch: (items: BatchItem[], ownerCurrent?: () => boolean) => batchCommit('zoe_pickup_cleanup_v1', items, ownerCurrent)
    };
}
