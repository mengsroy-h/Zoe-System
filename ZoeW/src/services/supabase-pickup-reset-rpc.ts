import type { PickupResetAppliedReceipt, PickupResetCas, pickupResetBoundReceipt, pickupResetCasOf, pickupResetReceiptMatches } from '../domain/pickup-reset-proof';
import type { SupabaseReplyDoc as ReplyDoc, SupabaseRpc, SupabaseSessionView } from './supabase-types';
import type { PendingWrite, SbNode, SbOp } from './supabase-types';
import { SbNetworkError, SbRpcError, describe, toCanonical, canonicalJson, cloneCanonical, firebaseLikeError, SbSnapshot, opDocKeys } from './supabase-rtdb-nodes';
import { quietFailure } from '../core/quiet';

type ResetGate = { seq: number; since: number; keys: string[]; ops: SbOp[]; overlay: boolean; scope: string | null; topic: string; done?: Promise<void> };

type ResetReference = { _db?: unknown; _path?: string[] } | null | undefined;
type ResetReply = {
    ok: boolean; conflict?: boolean; replayed?: boolean; seq: number; now: number;
    docs: ReplyDoc[]; reset?: Record<string, unknown> | null; value?: Record<string, unknown> | null;
};

export type PickupResetRules = {
    boundReceipt: typeof pickupResetBoundReceipt;
    receiptMatches: typeof pickupResetReceiptMatches;
    cas: typeof pickupResetCasOf;
};

export type PickupResetTools = {
    rpc: SupabaseRpc;
    writeSessionWitness: () => () => boolean;
    waitDeps: (write: PendingWrite) => Promise<void>;
    waitForWriteRecovery: () => Promise<void>;
    waitForLink: () => Promise<void>;
    noteServerTime: (now: number, started: number, wallStarted: number) => void;
    requestSync: () => void;
    applyWriteResult: (res: ResetReply) => void;
    notify: () => void;
    serverValueAt: (path: string[]) => SbNode;
    nextWriteSeq: () => number;
    pending: PendingWrite[];
};

export function createPickupResetRpc(db: object, view: SupabaseSessionView, tools: PickupResetTools, pickupResetRules: PickupResetRules | null,
    hooks: { onTxOutcomeUnknown?: (path: string[], topic: string) => void }) {
    const { rpc, writeSessionWitness, waitDeps, waitForWriteRecovery, waitForLink, noteServerTime, requestSync,
        applyWriteResult, notify, serverValueAt, nextWriteSeq, pending } = tools;

    const pickupResetRequest = (ref: ResetReference, raw: unknown, ownerCurrent?: () => boolean) => {
        const path = Array.isArray(ref?._path) ? ref._path.slice() : [];
        const scope = view.authScope, topic = view.tenantTopic, epoch = view.sessionEpoch;
        const fail = () => Object.assign(firebaseLikeError('pickup_reset_context', path), { txOutcome: 'not-applied', noRetry: true });
        let request;
        try { request = JSON.parse(JSON.stringify(raw)); } catch (error) { throw fail(); }
        const names = ['tenant', 'actorUid', 'context', 'attemptId', 'casText'];
        const split = typeof scope === 'string' ? scope.lastIndexOf('|') : -1;
        const admitted = writeSessionWitness();
        const sessionCurrent = () => !view.closed && view.authed && scope === view.authScope && topic === view.tenantTopic && epoch === view.sessionEpoch && admitted();
        const current = () => {
            try { return sessionCurrent() && (ownerCurrent === undefined || typeof ownerCurrent === 'function' && ownerCurrent()); }
            catch (error) { return false; }
        };
        if (!pickupResetRules || !current() || ref?._db !== db || path.length !== 2 || path[0] !== 'zoew_daily_pickup_cod_dod'
            || !request || typeof request !== 'object' || Array.isArray(request) || Object.keys(request).length !== names.length
            || !names.every(name => Object.prototype.hasOwnProperty.call(request, name)) || split <= 0
            || typeof topic !== 'string' || !topic.startsWith('zoe:') || topic.length <= 4 || request.tenant !== topic.slice(4)
            || request.actorUid !== (scope as string).slice(split + 1) || !request.actorUid || request.context?.scope !== (scope as string).slice(0, split) + '#' + request.tenant
            || path[1] !== request.context?.day) throw fail();
        const cas = pickupResetRules.cas(request.casText);
        if (!cas || cas.day !== path[1]) throw fail();
        return { path, scope, topic, current, sessionCurrent, request, cas, fail };
    };

    const pickupResetReply = (res: ResetReply, expected: PickupResetAppliedReceipt, cas: PickupResetCas, status: boolean) => {
        if (!res || typeof res !== 'object' || Array.isArray(res) || !Number.isSafeInteger(res.seq) || res.seq < 0
            || !Number.isSafeInteger(res.now) || res.now <= 0 || !Array.isArray(res.docs)
            || res.replayed !== undefined && typeof res.replayed !== 'boolean') return null;
        const reset = res.reset;
        const unknown = { ...expected, outcome: 'unknown', proof: 'none' };
        const fullUnknown = !!reset && typeof reset === 'object' && !Array.isArray(reset)
            && Object.keys(reset).length === Object.keys(unknown).length && Object.keys(unknown).every(key => reset[key] === (unknown as Record<string, unknown>)[key]);
        const applied = (pickupResetRules as PickupResetRules).receiptMatches(reset, expected);
        if (status) return res.ok === true && res.conflict !== true && res.docs.length === 0
            && (applied || fullUnknown) ? { outcome: applied ? 'applied' : 'unknown', pickupReset: applied ? cloneCanonical(reset) : null } : null;
        if (res.ok === false && res.conflict === true && res.docs.length === 0 && fullUnknown
            && Object.prototype.hasOwnProperty.call(res, 'value') && (res.value === null || typeof res.value === 'object' && !Array.isArray(res.value))) {
            try {
                const value = toCanonical(res.value, describe(cas.operation.p));
                if (canonicalJson(value) === canonicalJson(res.value)) return { committed: false, value };
            } catch (error) { quietFailure('supabase-pickup-reset-rpc', error); }
            return null;
        }
        if (res.ok !== true || res.conflict === true || !applied) return null;
        if (res.replayed === true) return res.docs.length === 0 ? { committed: true, pickupReset: cloneCanonical(reset) } : null;
        const physical = toCanonical(cas.operation.v, describe(cas.operation.p));
        if (cas.operation.x && Object.prototype.hasOwnProperty.call(cas.operation.x, 'pickupResetApplied')) {
            (physical as Record<string, unknown>).pickupResetApplied = { ...expected, proof: 'native-day' };
        }
        const doc = res.docs[0];
        if (res.docs.length !== 1 || !doc || Object.keys(doc).length !== 4 || doc.r !== cas.operation.p[0] || doc.k !== cas.day
            || doc.s !== res.seq || doc.s <= 0 || canonicalJson(doc.v) !== canonicalJson(physical)) return null;
        return { committed: true, pickupReset: cloneCanonical(reset), fresh: true };
    };

    const executePickupReset = async (ref: ResetReference, raw: unknown, ownerCurrent?: () => boolean) => {
        const context = pickupResetRequest(ref, raw, ownerCurrent);
        const { path, scope, topic, current, sessionCurrent, request, cas, fail } = context;
        const gate: ResetGate = { seq: nextWriteSeq(), since: performance.now(), keys: opDocKeys({ p: path }), ops: [], overlay: false, scope, topic };
        let release: (() => void) | undefined;
        gate.done = new Promise<void>(resolve => { release = resolve; });
        pending.push(gate);
        let sent = false;
        try {
            await waitDeps(gate);
            if (!current()) throw fail();
            await waitForWriteRecovery();
            if (!current()) throw fail();
            const expected = await (pickupResetRules as PickupResetRules).boundReceipt(request.tenant, request.actorUid, request.context, request.attemptId, request.casText, 'operation');
            if (!current() || !expected) throw fail();
            await waitForLink();
            if (!current()) throw fail();
            const started = performance.now();
            const wallStarted = Date.now();
            sent = true;
            const res: ResetReply = await rpc('zoe_pickup_reset_execute_v1', { p_expected_tenant: request.tenant, p_attempt_id: request.attemptId,
                p_context: request.context, p_cas_text: request.casText });
            const decided = pickupResetReply(res, expected, cas, false);
            if (!decided) throw fail();
            if (!current()) {
                if (!sessionCurrent() && decided.committed === true) return { committed: true, pickupReset: decided.pickupReset };
                throw fail();
            }
            noteServerTime(res.now, started, wallStarted);
            if (!decided.committed) {
                requestSync();
                return { committed: false, snapshot: new SbSnapshot(ref, cloneCanonical(decided.value)) };
            }
            if (decided.fresh) {
                applyWriteResult(res);
                notify();
                return { committed: true, pickupReset: decided.pickupReset, snapshot: new SbSnapshot(ref, cloneCanonical(serverValueAt(path))) };
            }
            requestSync();
            return { committed: true, pickupReset: decided.pickupReset };
        } catch (error) {
            if (!sent || error instanceof SbNetworkError && error.unsent
                || error instanceof SbRpcError && error.code !== 'bad_response' && error.code !== 'PT409') throw Object.assign(error as object, { txOutcome: 'not-applied', noRetry: true });
            const unknown = Object.assign(firebaseLikeError('disconnect', path), { txOutcome: 'unknown', txServerUnread: true, noRetry: true });
            if (sessionCurrent() && typeof hooks.onTxOutcomeUnknown === 'function') hooks.onTxOutcomeUnknown(path, topic);
            throw unknown;
        } finally {
            const index = pending.indexOf(gate);
            if (index !== -1) pending.splice(index, 1);
            (release as () => void)();
        }
    };

    const pickupResetStatus = async (ref: ResetReference, raw: unknown, ownerCurrent?: () => boolean) => {
        const unknown = { outcome: 'unknown', pickupReset: null };
        try {
            const { current, request, cas } = pickupResetRequest(ref, raw, ownerCurrent);
            const expected = await (pickupResetRules as PickupResetRules).boundReceipt(request.tenant, request.actorUid, request.context, request.attemptId, request.casText, 'operation');
            if (!current() || !expected) return unknown;
            const started = performance.now();
            const wallStarted = Date.now();
            const res: ResetReply = await rpc('zoe_pickup_reset_status_v1', { p_expected_tenant: request.tenant, p_attempt_id: request.attemptId,
                p_context: request.context, p_cas_text: request.casText });
            if (!current()) return unknown;
            const decided = pickupResetReply(res, expected, cas, true);
            if (!decided) return unknown;
            noteServerTime(res.now, started, wallStarted);
            return decided;
        } catch (error) { return unknown; }
    };

    return { executePickupReset, pickupResetStatus };
}
