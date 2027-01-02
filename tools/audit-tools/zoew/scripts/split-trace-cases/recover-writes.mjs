/** `recoverWrites()` ៖ ជួរ journal របស់ Supabase ពេលបើក App ៖ purge · scan · ទិញតាមលុយ · ជួរដែលទប់ · session ប្តូរ · ចម្លើយបាត់ · ការតាមដានលុយ។ */
export default {
    entry: 'recoverWrites',
    quiet: ['quietly', 'failureOf', 'readServerTime', 'readWriteReply', 'readDocValue'],
    world(w) {
        const calm = w.chance('calm', 0.4);
        const scope = 'url|u1', topic = 'zoe:A';
        const flip = (name) => !calm && w.chance(name + ' flip', 0.06);
        const view = { closed: false, authed: true, authScope: scope, tenantTopic: topic, sessionEpoch: 1, serverTenant: w.pick('tenant', 'A', 'A', 'A', 'B') };
        const trouble = (name) => { if (flip(name)) w.pick(name + ' how', () => { view.tenantTopic = 'zoe:B'; }, () => { view.sessionEpoch++; }, () => { view.closed = true; }, () => { view.authed = false; })(); };
        class SbNetworkError extends Error { constructor(message, unsent) { super(message); this.unsent = unsent; } }
        class SbRpcError extends Error { constructor(message, status) { super(message); this.status = status; } }
        const fail = (name) => w.pick(name + ' fail', () => new SbNetworkError('net ' + name), () => new SbRpcError('refused ' + name, 400), () => new SbRpcError('forbidden', 403), () => new SbRpcError('auth', 401), () => new Error('odd ' + name))();
        const answer = async (name) => { await w.wait(10 + Math.floor(w.roll(name + ' ms') * 900)); trouble(name); if (!calm && w.chance(name + ' throws', 0.12)) throw fail(name); };
        const count = 1 + Math.floor(w.roll('rows') * 6);
        const rows = Array.from({ length: count }, (_, n) => {
            const id = 'op' + n;
            const one = { v: 1, scope, topic, opId: id, writeProtocol: w.pick('protocol ' + n, 2, 2, 2, 2, 2, 3, 1, undefined), stage: w.pick('stage ' + n, 'sent', 'queued', 'queued', 'unresolved', 'cancelled', 'purge-queued'),
                sentAfter: w.pick('sent ' + n, 0, w.now - 1000, w.now - 500000), uncertain: w.chance('uncertain ' + n, 0.3), ops: [{ k: w.pick('kind ' + n, 'set', 'cas', 'inc'), p: ['r' + n, 'k'], v: n }] };
            if (w.chance('discarded ' + n, 0.05)) one.discarded = true;
            if (w.chance('awaiting ' + n, 0.05)) one.awaitingRecovery = true;
            if (w.chance('intent ' + n, 0.6)) one.intent = { kind: 'revenue-delta', token: 'op_' + n, ...(n && w.chance('follows ' + n, 0.15) ? { follows: 'op' + (n - 1) } : {}), ...(w.chance('companion ' + n, 0.04) ? { companion: true } : {}) };
            return one;
        });
        const admittedNow = { ok: true };
        const state = {
            blocked: 0, finished: [], live: null, follow: new Map(),
            recoveredFor: (context) => w.chance('recovered', 0.02) && (w.log('recovered ' + context), true), retryRequired: () => w.chance('retry required', 0.5),
            running: () => state.live, begin: () => w.log('begin'), track: (promise) => { state.live = promise; }, untrack: () => { state.live = null; w.log('untrack'); },
            block: (n = 1) => { state.blocked += n; w.log('block ' + n); }, blockForStorage: () => w.log('block storage'), retire: (one) => w.log('retire ' + one.owner + ' ' + JSON.stringify(one.ops)),
            finish: (context) => w.log('finish ' + context), report: (retired) => w.log('report ' + state.blocked + ' ' + JSON.stringify(retired ?? null)), takeRetired: () => ['r'], requireRetry: () => w.log('require retry'),
            followUpOwner: (id) => state.follow.get(id), startFollowUp: (id, current) => { state.follow.set(id, current); w.log('follow ' + id); }, endFollowUp: (id) => { state.follow.delete(id); w.log('end follow ' + id); }
        };
        if (!calm && w.chance('stale owner', 0.1)) state.follow.set('op0', () => false);
        const journalRows = rows.map((one) => ({ ...one }));
        const writeJournal = {
            list: (s, t) => { if (!calm && w.chance('list throws', 0.03)) throw new Error('journal'); return journalRows.filter((one) => one.scope === s && one.topic === t).map((one) => ({ ...one })); },
            remove: (s, t, id) => { const at = journalRows.findIndex((one) => one.opId === id); w.log('remove ' + id + ' ' + (at >= 0)); if (at >= 0) journalRows.splice(at, 1); return at >= 0 && !w.chance('remove false', 0.05); }
        };
        const tools = {
            hooks: { onListenerError: (error) => w.log('listener ' + error.message) }, writeJournal: w.chance('no journal', 0.02) ? null : writeJournal,
            purgeRules: w.chance('purge rules', 0.5) ? { intent: () => (w.chance('rules purge', 0.3) ? { receipts: [{ id: 'rr', releasedBy: 'u1' }] } : null) } : null,
            writeSessionWitness: () => () => { if (flip('admitted')) admittedNow.ok = false; return admittedNow.ok; },
            retireUnproven: (one) => w.pick('owner ' + one.opId, '', '', 'cleanup', 'rate'),
            claimRow: async (id) => { await w.wait(5); trouble('claim'); w.log('claim ' + id); return w.chance('claimed ' + id, 0.93); },
            dropWrite: (id) => w.log('drop ' + id),
            purgeRpc: async (one, readOnly) => { w.log('purge ' + one.opId + ' ' + readOnly); await answer('purge'); return { purge: { outcome: w.pick('purge outcome', 'applied', 'not-found', 'pending') } }; },
            purgeLikeOps: () => w.chance('purge like', 0.1),
            rpc: async (fn, args, ...more) => { w.log('rpc ' + fn + ' ' + JSON.stringify(args) + ' ' + JSON.stringify(more)); await answer(fn);
                if (fn === 'zoe_read') return w.chance('read hit', 0.5) ? { [args.p_key]: { phase: 'committed' } } : {};
                return w.pick('write reply', { ok: true, now: w.now }, { ok: true, now: w.now }, { ok: false, conflict: true, now: w.now }, { ok: false, conflict: true }, { ok: false }); },
            requestSync: () => w.log('sync'), serverNowSeen: () => w.now,
            ledgerDecision: (one) => w.pick('decision ' + one.opId, 'hold', null, { kind: 'revenue-delta', token: 'op_f' + one.opId }, { kind: 'revenue-delta', token: 'op_g' + one.opId }),
            ledgerFollowUp: async (followUp, current) => { w.log('follow up ' + followUp.opId + ' ' + current()); await answer('follow'); return w.chance('settled', 0.7); },
            standaloneDeltaRow: (one) => !!one.intent && w.chance('standalone ' + one.opId, 0.85), neverSentRow: (one) => one.stage === 'queued' && !one.uncertain,
            unsentRow: (one) => ({ ...one, stage: 'queued' }), deltaRows: (s, t, intent) => journalRows.filter((one) => one.intent && intent && one.intent.token === intent.token),
            applyWriteResult: (res) => w.log('apply ' + JSON.stringify(res))
        };
        w.entryArgs = [view, state, tools];
        w.peek = () => ({ journalRows, view, follow: [...state.follow.keys()] });
        return {
            SbNetworkError, SbRpcError, SB_OPS_PER_WRITE: 3, SB_OP_REPLAY_SAFE_MS: 100000, REGISTRY_RELEASES_ROOT: 'zoew_registry_releases', SCAN_OPERATIONS_ROOT: 'zoew_scan_operations',
            quietly: () => () => {}, failureOf: (error) => (error && typeof error === 'object' ? error : {}),
            readServerTime: (value) => (typeof value === 'number' ? value : NaN), readWriteReply: (value) => value, readDocValue: (answerOf, key) => (answerOf ? answerOf[key] ?? null : null),
            scanTransportIntent: (ops) => (w.chance('scan intent', 0.1) ? { operation: { id: 'scan_' + ops[0].p[0] } } : null), scanTransportReceipt: () => w.chance('scan receipt', 0.5),
            registryPurgeIntent: () => (w.chance('purge intent', 0.1) ? { receipts: [{ id: 'rc', releasedBy: w.pick('released by', 'u1', 'u1', 'u2') }] } : null), registryPurgeReceiptMatches: () => w.chance('receipt matches', 0.6),
            sbRefusalProvesUnsent: () => w.chance('refusal unsent', 0.4), sbPurgeRefusalProvesUnsent: () => w.chance('purge refusal unsent', 0.4), sbPlainCasRow: () => w.chance('plain cas', 0.4)
        };
    },
    run: (entry, w) => entry(...w.entryArgs),
    final: (g, w) => w.peek()
};
