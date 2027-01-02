/**
 * `runTransaction()` របស់ Supabase ពេលចម្លើយបាត់ ហើយបណ្តាញមកវិញភ្លាម ឬច្រើនម៉ោងក្រោយ ៖ ផ្ញើ op ដដែល · អាយុលើស `SB_OP_REPLAY_SAFE_MS` ➜ អាន Server ហើយសួរភស្តុតាង · មិនដឹង ➜ `unknown`។
 * class · កំហុស · ដែនកំណត់ពេល ជាកូដពិតរបស់ App; Server ក្លែងចងចាំ op ២ ថ្ងៃដូច `zoe_ops`។
 */
const MINUTE = 60000, HOUR = 60 * MINUTE;
export default {
    entry: 'runTransaction',
    tools: '{ SbNetworkError, SbRpcError }',
    quiet: ['quietly'],
    world(w) {
        const copy = (value) => (value === undefined || value === null ? null : JSON.parse(JSON.stringify(value)));
        const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
        const view = { ready: w.chance('ready', 0.8), forbidden: null, closed: false, authed: true, authScope: 'url|u1', tenantTopic: 'zoe:A', sessionEpoch: 1 };
        const signOut = () => { view.authed = false; view.authScope = null; w.wait(5 * MINUTE).then(() => { view.authed = true; view.authScope = w.pick('signs in', 'url|u1', 'url|u1', 'url|u2'); view.sessionEpoch++; }); };
        const leave = (name) => { if (w.chance(name + ' leaves', 0.06)) w.pick(name + ' how', () => { view.tenantTopic = 'zoe:B'; }, () => { view.sessionEpoch++; }, () => { view.closed = true; }, () => { view.authScope = 'url|u2'; }, signOut)(); };
        const day = ['zoew_daily_revenue_cod_dod', '2027-01-01'], month = 'zoew_monthly_revenue_cod_dod/2027-01';
        const server = new Map([[day.join('/'), { cod: 10 }], [month, { cod: 100 }]]), receipts = new Map(), journal = [], pending = [];
        pending.push = (gate) => { w.log('gate ' + JSON.stringify(gate.keys) + ' ' + !!gate.done); gate.done?.then(() => w.log('gate released')); return Array.prototype.push.call(pending, gate); };
        let ids = 0, lastNow = w.chance('never heard the server', 0.1) ? 0 : w.now - MINUTE, losses = w.pick('losses', 1, 1, 2, 4);
        const lose = (name, unsent) => { if (losses > 0 && w.chance(name + ' lost', 0.7)) { losses--; throw new w.tools.SbNetworkError(name, unsent); } };
        const otherPhone = (when, share) => {
            if (w.chance('other phone ' + when, share)) server.set(w.pick('other path ' + when, day.join('/'), day.join('/'), month), w.pick('other value ' + when, { cod: 50 }, { cod: 60 }, undefined));
        };
        const land = (id, ops) => {
            const kept = receipts.get(id);
            if (kept && w.now - kept.at <= 48 * HOUR) return { ...copy(kept.reply), now: w.now, replayed: true };
            const at = ops.findIndex((op) => !same(server.get(op.p.join('/')), op.x));
            if (at >= 0) return { ok: false, conflict: true, at, value: server.has(ops[at].p.join('/')) && server.get(ops[at].p.join('/')) === undefined ? undefined : copy(server.get(ops[at].p.join('/'))), ...(w.chance('old server without now', 0.1) ? {} : { now: w.now }) };
            for (const op of ops) server.set(op.p.join('/'), copy(op.v));
            const reply = { ok: true, seq: receipts.size + 1, now: w.now, docs: [] };
            receipts.set(id, { at: w.now, reply });
            return reply;
        };
        const rpc = async (fn, args, ...more) => {
            w.log('rpc ' + fn + ' ' + JSON.stringify(args) + ' ' + JSON.stringify(more.slice(0, 3)));
            await w.wait(20);
            leave(fn);
            if (fn === 'zoe_now') { lose('now', true); return w.pick('now answer', w.now, w.now, w.now, w.now, null); }
            if (w.chance('request never left', 0.3)) lose('unsent', w.chance('known unsent', 0.5));
            if (w.chance('refused', 0.06)) throw new w.tools.SbRpcError(...w.pick('refusal', ['permission_denied', '42501', 403], ['invalid_op', '22023', 400], ['quota_exceeded', '22023', 400, 'bytes'], ['odd', 'XX000', 500]));
            const reply = land(args.p_op_id, args.p_ops);
            otherPhone('after', 0.25);
            lose('reply', false);
            if (reply.ok) lastNow = w.now;
            return reply;
        };
        const plus = (value) => ({ ...(value || {}), cod: ((value && value.cod) || 0) + 3 });
        const updater = (value) => plus(value);
        if (w.chance('advisory', 0.1)) updater.txAdvisory = true;
        if (w.chance('intent', 0.6)) updater.connectionIntent = { kind: 'revenue-delta', token: 'op_t', cod: 3 };
        if (w.chance('partner', 0.4)) updater.txPartner = { path: month, required: w.chance('required', 0.5), next: plus };
        if (w.chance('witness', 0.7)) updater.txOutcomeWitness = (now, prior) => { w.log('witness ' + JSON.stringify([now, prior])); if (w.chance('witness throws', 0.08)) throw new Error('witness'); return w.pick('witness says', 'applied', 'not-applied', null); };
        const tools = {
            db: { ref: (at) => at, get: async (at) => { await w.wait(20); w.log('get ' + at); return { _node: copy(server.get(at)) }; } },
            pairs: { refused: false }, pending, rpc, retrySteps: [1000, 30000],
            hooks: { onListenerError: (error) => w.log('listener ' + error.message), onTxOutcomeUnknown: (at, topic) => w.log('unknown ' + at.join('/') + ' ' + topic) },
            writeJournal: w.chance('journal', 0.9) ? { list: () => copy(journal), remove: (s, t, id) => { const at = journal.findIndex((row) => row.opId === id); w.log('journal remove ' + id + ' ' + (at >= 0)); if (at >= 0) journal.splice(at, 1); return at >= 0; } } : null,
            ledgerRules: { plan: (values) => values.map(plus) },
            assertWritable: (name, at) => w.log('assert ' + name + ' ' + at.join('/')), writeSessionWitness: () => () => true, standaloneDelta: (intent) => !!intent,
            deltaRows: () => copy(journal), neverSentRow: (row) => row.stage === 'queued' && !row.uncertain,
            queueDelta: (s, t, opId, ops) => { w.log('queue ' + opId + ' ' + JSON.stringify(ops)); journal.push({ opId, stage: w.pick('journal stage', 'queued', 'sent') }); },
            nextWriteSeq: () => 1, requireLedgerRetry: () => w.log('ledger retry'), holdWrite: (id) => { w.log('hold ' + id); }, dropWrite: (id) => w.log('drop ' + id),
            waitDeps: async () => { w.log('wait deps'); }, waitForWriteRecovery: async () => { w.log('wait recovery'); },
            waitForLink: async () => { await w.wait(w.pick('link back', 1, 1, MINUTE, 13 * HOUR, 30 * HOUR, 60 * HOUR)); otherPhone('first', 0.25); leave('link'); },
            syncFresh: async () => { w.log('sync fresh'); await w.wait(200); leave('sync'); }, requestSync: () => w.log('request sync'), scheduleRetry: () => w.log('schedule retry'),
            setConnected: (value) => w.log('connected ' + value), serverValueAt: (at) => copy(server.get(at.join('/'))), serverNowSeen: () => lastNow, serverNowIsOld: () => w.chance('now old', 0.3),
            applyWriteResult: (res) => w.log('apply ' + JSON.stringify(res)), putDocFromConflict: (at, value) => w.log('put ' + at.join('/') + ' ' + JSON.stringify(value)), notify: () => w.log('notify'),
            rpcFailureToError: (error, at) => Object.assign(new Error('rpc ' + error.message), { code: error.code, path: at.join('/') })
        };
        w.entryArgs = [view, tools, { _path: day, key: day[1] }, updater];
        w.peek = () => ({ server: [...server], journal, pending: pending.length, refused: tools.pairs.refused });
        return { txDisconnectResolving: { set: (key, error) => w.log('resolving ' + error.message), delete: () => w.log('resolving end') }, performance: { now: () => w.now }, newOpId: () => 'op_' + ++ids, quietly: () => () => {} };
    },
    run: (entry, w) => entry(...w.entryArgs),
    final: (g, w) => w.peek()
};
