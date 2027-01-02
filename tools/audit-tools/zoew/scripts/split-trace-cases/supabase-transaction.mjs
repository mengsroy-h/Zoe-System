/** `runTransaction()` របស់ Supabase ៖ CAS · ដៃគូ · journal លុយ · ចម្លើយបាត់ រួចផ្ញើ op ដដែលឡើងវិញ · conflict ក្រោយបាត់ (អាយុ · ភស្តុតាង) · session ប្តូរ · ការបដិសេធ។ */
export default {
    entry: 'runTransaction',
    quiet: ['describe', 'toCanonical', 'exportVal', 'cloneCanonical', 'parsePath', 'opDocKeys', 'quietly', 'must', 'deferred', 'readWriteReply', 'elapsedSince', 'firebaseLikeError', 'disconnectError'],
    world(w) {
        const calm = w.chance('calm', 0.12);
        const copy = (value) => (value === undefined || value === null ? null : JSON.parse(JSON.stringify(value)));
        const view = { ready: w.chance('ready', 0.8), forbidden: w.chance('forbidden', 0.03) ? 'x' : null, closed: false, authed: true, authScope: 'url|u1', tenantTopic: 'zoe:A', sessionEpoch: 1 };
        const trouble = (name) => { if (!calm && w.chance(name + ' trouble', 0.05)) w.pick(name + ' how', () => { view.tenantTopic = 'zoe:B'; }, () => { view.sessionEpoch++; }, () => { view.closed = true; }, () => { view.authed = false; view.authScope = null; }, () => { view.authScope = 'url|u2'; })(); };
        class SbNetworkError extends Error { constructor(message, unsent) { super(message); if (unsent) this.unsent = true; } }
        const path = ['zoew_daily_revenue_cod_dod', '2027-01-01'], partnerPath = 'zoew_monthly_revenue_cod_dod/2027-01';
        const server = new Map([[path.join('/'), { cod: 10 }], [partnerPath, { cod: 100 }]]);
        let ids = 0, lastNow = w.now - 50000, sends = 0;
        const rpc = async (fn, args, ...more) => {
            w.log('rpc ' + fn + ' ' + JSON.stringify(args) + ' ' + JSON.stringify(more.slice(0, 3)));
            await w.wait(10 + Math.floor(w.roll(fn + ' ms') * 700));
            trouble(fn);
            if (fn === 'zoe_now') { if (!calm && w.chance('now lost', 0.15)) throw new SbNetworkError('now lost', w.chance('now unsent', 0.5)); return w.pick('now answer', w.now, w.now, w.now, null, -1); }
            sends++;
            if (!calm && sends < 6 && w.chance('write lost', 0.3)) throw new SbNetworkError('write lost', w.chance('write unsent', 0.3));
            if (!calm && w.chance('write refused', 0.08)) throw Object.assign(new Error('refused'), { code: w.pick('refused code', 'P0001', '23505', 'x') });
            if (!calm && w.chance('landed quietly', 0.1)) for (const op of args.p_ops) server.set(op.p.join('/'), copy(op.v));
            const conflict = args.p_ops.findIndex((op) => JSON.stringify(server.get(op.p.join('/')) ?? null) !== JSON.stringify(op.x ?? null));
            if (conflict >= 0) return { ok: false, conflict: true, at: conflict, value: copy(server.get(args.p_ops[conflict].p.join('/'))), ...(w.chance('conflict now', 0.8) ? { now: w.pick('conflict age', w.now, w.now - 200000) } : {}) };
            for (const op of args.p_ops) server.set(op.p.join('/'), copy(op.v));
            lastNow = w.now;
            return { ok: true, seq: 7, now: w.now, docs: [] };
        };
        const rows = [];
        const pending = [];
        pending.push = function (gate) { w.log('gate ' + gate.seq + ' ' + JSON.stringify(gate.keys)); if (gate.done) gate.done.then(() => w.log('gate released')); return Array.prototype.push.call(this, gate); };
        const tools = {
            db: { ref: (at) => at, get: async (at) => { await w.wait(50); w.log('get ' + at); return { _node: copy(server.get(at)) }; } },
            pairs: { refused: w.chance('pairs refused', 0.05) },
            hooks: { onListenerError: (error) => w.log('listener ' + error.message), onTxOutcomeUnknown: (at, topic) => w.log('unknown ' + at.join('/') + ' ' + topic) },
            writeJournal: w.chance('journal', 0.85) ? { list: () => rows.map((one) => ({ ...one })), remove: (s, t, id) => { const at = rows.findIndex((one) => one.opId === id); w.log('journal remove ' + id + ' ' + at); if (at >= 0) rows.splice(at, 1); return at >= 0; } } : null,
            ledgerRules: { plan: (values, intent) => values.map((value) => ({ ...(value || {}), cod: ((value && value.cod) || 0) + intent.cod })) },
            retrySteps: [100, 1000, 5000], pending,
            rpc,
            assertWritable: (name, at) => w.log('assert ' + name + ' ' + at.join('/')),
            writeSessionWitness: () => () => calm || !w.chance('witness ended', 0.03),
            standaloneDelta: (intent) => w.chance('standalone', 0.8) && !!intent,
            deltaRows: () => { if (!calm && w.chance('delta rows throw', 0.05)) throw new Error('rows'); return rows.filter(() => w.chance('own row', 0.5)); },
            queueDelta: (s, t, id, ops) => { w.log('queue ' + id + ' ' + JSON.stringify(ops)); rows.push({ opId: id, stage: 'queued' }); },
            neverSentRow: (one) => w.chance('never sent ' + one.opId, 0.5),
            nextWriteSeq: () => 3,
            requireLedgerRetry: () => w.log('ledger retry'),
            holdWrite: (id) => { w.log('hold ' + id); return w.chance('hold waits', 0.3) ? w.wait(30) : undefined; },
            dropWrite: (id) => w.log('drop ' + id),
            waitDeps: () => w.wait(5), waitForWriteRecovery: () => w.wait(5), waitForLink: async () => { await w.wait(w.chance('link slow', 0.1) ? 3000 : 1); },
            syncFresh: async () => { w.log('sync fresh'); await w.wait(200); }, requestSync: () => w.log('request sync'), scheduleRetry: () => w.log('schedule retry'),
            setConnected: (value) => w.log('connected ' + value),
            serverValueAt: (at) => copy(server.get(at.join('/'))), serverNowSeen: () => lastNow, serverNowIsOld: () => w.chance('now old', 0.3),
            applyWriteResult: (res) => w.log('apply ' + res.seq), putDocFromConflict: (at, value) => w.log('put ' + at.join('/') + ' ' + JSON.stringify(value)),
            notify: () => w.log('notify'), rpcFailureToError: (error, at) => Object.assign(new Error('rpc ' + error.message), { code: error.code, path: at.join('/') })
        };
        const updater = (value) => { const next = w.pick('updater', 'add', 'add', 'add', 'skip'); return next === 'skip' ? undefined : { ...(value || {}), cod: ((value && value.cod) || 0) + 3 }; };
        if (w.chance('advisory', 0.1)) updater.txAdvisory = true;
        if (w.chance('intent', 0.7)) updater.connectionIntent = { kind: 'revenue-delta', token: 'op_t', cod: 3, ...(w.chance('follows', 0.1) ? { follows: 'op_0' } : {}) };
        if (w.chance('partner', 0.4)) updater.txPartner = { path: partnerPath, required: w.chance('required', 0.5), next: (value) => w.pick('partner next', 'add', 'add', 'same', 'skip') === 'skip' ? undefined : w.chance('partner same', 0.2) ? value : { ...(value || {}), cod: ((value && value.cod) || 0) + 3 } };
        if (w.chance('witness', 0.6)) updater.txOutcomeWitness = () => { if (w.chance('witness throws', 0.05)) throw new Error('w'); return w.pick('witness says', 'applied', 'not-applied', null); };
        w.entryArgs = [view, tools, { _path: path }, updater];
        w.peek = () => ({ server: [...server], rows, pending: tools.pending.length, refused: tools.pairs.refused, view });
        return {
            SbNetworkError, SB_TX_MAX_RETRIES: 4, SB_OP_REPLAY_SAFE_MS: 100000, performance: { now: () => w.now },
            elapsedSince: (at) => Date.now() - at,
            txDisconnectResolving: { set: (key, value) => w.log('resolving ' + value.message), delete: () => w.log('resolving end') },
            describe: (at) => at.join('/'), toCanonical: (value) => copy(value), exportVal: (value) => value, cloneCanonical: (value) => copy(value), parsePath: (at) => at.split('/'),
            opDocKeys: ({ p }) => [p.slice(0, 2).join('/')], quietly: () => () => {}, readWriteReply: (value) => value,
            must: (value, name) => { if (value === null || value === undefined) throw new Error('must ' + name); return value; },
            deferred: () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; },
            firebaseLikeError: (code, at, message) => Object.assign(new Error(message || code), { code }), disconnectError: () => Object.assign(new Error('disconnect'), { code: 'disconnect' }),
            newOpId: () => 'op_' + ++ids, delay: (ms) => w.wait(ms),
            SbSnapshot: class { constructor(ref, node) { this.path = ref._path.join('/'); this.node = node; } },
            sbPairRefused: () => w.chance('pair refused', 0.3), sbReplayRefusalProvesUnsent: () => w.chance('replay unsent', 0.4)
        };
    },
    run: (entry, w) => entry(...w.entryArgs),
    final: (g, w) => w.peek()
};
