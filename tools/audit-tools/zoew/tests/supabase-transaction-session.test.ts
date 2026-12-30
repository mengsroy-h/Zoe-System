import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';

// `runTransaction` របស់ Supabase ៖ session ត្រូវអានថ្មីក្រោយការរង់ចាំនីមួយៗ — មុនផ្ញើ · ពេលរង់ចាំចម្លើយ · ក្រោយចម្លើយបាត់។
// មិនអានឈ្មោះខាងក្នុងទេ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលកូដនេះផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
const H = 'zoew_scan_history_cod_dod';
const D = 'zoew_daily_revenue_cod_dod';
const DAY = '2026-12-01';
const SCOPE = 'https://tx-session.supabase.co|u1';
const RETRY = 5000;

const databases: any[] = [];
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(Date.UTC(2026, 11, 28));
});
afterEach(() => {
    for (const db of databases.splice(0)) db.close('test');
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const settled = (promise: Promise<any>) => {
    const box: { done: boolean; value?: any; error?: any } = { done: false };
    promise.then((value) => { box.done = true; box.value = { ...value, snapshot: value.snapshot?.val() }; }, (error) => { box.done = true; box.error = error; });
    return box;
};
const gate = () => { let open!: () => void; const promise = new Promise<void>((resolve) => { open = resolve; }); return { promise, open }; };
const memoryJournal = (rows: any[]) => ({
    list: (scope: string, topic: string) => rows.filter((row) => row.scope === scope && row.topic === topic).map((row) => structuredClone(row)),
    put: (row: any) => { const at = rows.findIndex((one) => one.opId === row.opId); if (at < 0) rows.push(structuredClone(row)); else rows[at] = structuredClone(row); return true; },
    remove: (_scope: string, _topic: string, opId: string) => { const at = rows.findIndex((one) => one.opId === opId); if (at >= 0) rows.splice(at, 1); return true; }
});
const intent = { kind: 'revenue-delta', bucket: 'daily', key: DAY, token: 'op_session', cod: 3, dod: 0, count: 1 };
const rules = {
    update: (value: any) => ({ ...value, cod: (value?.cod || 0) + 3, op: 'op_session' }),
    plan: (values: any[]) => values.map((value) => rules.update(value)),
    witness: (value: any) => value?.op === 'op_session' ? 'applied' : 'not-applied',
    state: () => 'holds'
};
const delta = () => Object.assign((value: any) => value?.op === 'op_session' ? undefined : rules.update(value), { connectionIntent: intent, txOutcomeWitness: rules.witness });

type Reply = 'invalid' | 'ok' | 'conflict' | 'lost-applied' | 'lost-unapplied' | 'denied' | 'empty';
async function boot(options: { replies?: Reply[]; hold?: ReturnType<typeof gate>; rows?: any[]; journal?: any; now?: () => any; pull?: () => any; read?: () => any } = {}) {
    const calls: Array<{ fn: string; args: any }> = [];
    const docs = new Map<string, any>([[H + '/r1', { id: 'r1', n: 1 }], [D + '/' + DAY, { cod: 10 }]]);
    const replies = [...(options.replies || [])];
    const done = new Map<string, any>();
    let seq = 5;
    const hooks = { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn(), onWriteRecovery: vi.fn() };
    const db: any = createSupabaseDatabase({
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            calls.push({ fn, args });
            if (fn === 'zoe_now') { const now = options.now ? options.now() : Date.now(); if (now instanceof Error) throw now; return now; }
            if (fn === 'zoe_pull') await options.pull?.();
            if (fn === 'zoe_read') {
                if (options.read) throw options.read();
                const path = args.p_root + '/' + args.p_key;
                return { now: Date.now(), docs: docs.has(path) ? [{ r: args.p_root, k: args.p_key, v: docs.get(path), s: seq }] : [] };
            }
            if (fn === 'zoe_pull') return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'A', now: Date.now(),
                rows: args.p_since >= seq ? [] : [...docs].map(([path, v]) => ({ r: path.split('/')[0], k: path.split('/')[1], v, s: seq })) };
            const op = args.p_ops[0];
            const path = op.p.join('/');
            const reply = replies.shift() || 'ok';
            if (options.hold) await options.hold.promise;
            if (reply === 'lost-unapplied') throw new SbNetworkError('timeout');
            if (reply === 'denied') throw new SbRpcError('not allowed', '42501', 403, '');
            if (reply === 'invalid') throw new SbRpcError('invalid_data', '22023', 400, 'number');
            if (reply === 'empty') return { now: Date.now() };
            if (done.has(args.p_op_id)) return { ...done.get(args.p_op_id), replayed: true, now: Date.now() };
            if (reply === 'conflict') { docs.set(path, { ...docs.get(path), other: ++seq }); return { ok: false, conflict: true, value: docs.get(path), now: Date.now() }; }
            const startSeq = seq;
            docs.set(path, op.v);
            const answer = { ok: true, seq: ++seq, startSeq, now: Date.now(), docs: [{ r: op.p[0], k: op.p[1], v: op.v, s: seq }] };
            done.set(args.p_op_id, answer);
            if (reply === 'lost-applied') throw new SbNetworkError('timeout');
            return answer;
        }
    } as any, hooks as any, { pollFallbackMs: 600000, rpcTimeoutMs: 600000, retryStepsMs: [RETRY], ledgerJournal: rules, writeJournal: options.journal || (options.rows ? memoryJournal(options.rows) : null) } as any);
    databases.push(db);
    const views: any[] = [];
    db.onValue(db.ref(H), (snap: any) => views.push(snap.val()));
    db.setTenantTopic('zoe:A');
    db.setAuthed(true, SCOPE);
    await pass(10);
    const writes = () => calls.filter((call) => call.fn === 'zoe_write_v2');
    const add = (path = H + '/r1') => settled(db.runTransaction(db.ref(path), (value: any) => ({ ...value, n: (value?.n || 0) + 1 })));
    return { db, calls, views, hooks, docs, writes, add, back: () => { db.setTenantTopic('zoe:A'); db.setAuthed(true, SCOPE); } };
}

// ពាក្យខ្លីនៃលទ្ធផល ៖ `denied` បដិសេធមុនចុះ · `wait` នៅរង់ចាំ · `ok` ចុះ · `proven` ចម្លើយដំបូងបាត់ តែ Server បញ្ជាក់ថាចុះម្តង · `unknown` មិនដឹង
const outcome = (box: any) => {
    if (!box.done) return 'wait';
    if (box.value) return box.value.txProven && box.value.txOutcome === 'applied' ? 'proven' : box.value.committed ? 'ok' : 'none';
    if (box.error.txOutcome === 'unknown') return box.error.txServerUnread === true ? 'unknown' : 'unknown?';
    return box.error.code === 'PERMISSION_DENIED' ? 'denied' : box.error.code === 'DISCONNECT' ? 'closed' : box.error.code;
};

type Scene = { name: string; change: (db: any) => void; offline: [string, string]; lost: [string, string]; conflict: string; delta: [string, number, string, number, number] };
const SCENES: Scene[] = [
    { name: 'ប្តូរហាង', change: (db) => db.setTenantTopic('zoe:B'), offline: ['denied', 'denied'], lost: ['unknown', 'unknown'], conflict: 'denied', delta: ['denied', 0, 'denied', 0, 10] },
    { name: 'ប្តូរគណនី', change: (db) => db.setAuthed(true, SCOPE + '2'), offline: ['denied', 'denied'], lost: ['unknown', 'unknown'], conflict: 'denied', delta: ['denied', 0, 'denied', 0, 10] },
    { name: 'ចាកចេញ', change: (db) => db.resetForSignOut(), offline: ['wait', 'ok'], lost: ['wait', 'proven'], conflict: 'denied', delta: ['wait', 1, 'ok', 0, 13] },
    { name: 'ចាកចេញ រួចចូលគណនីដដែលវិញ', change: (db) => { db.resetForSignOut(); db.setTenantTopic('zoe:A'); db.setAuthed(true, SCOPE); }, offline: ['ok', 'ok'], lost: ['proven', 'proven'], conflict: 'denied', delta: ['ok', 0, 'ok', 0, 13] },
    { name: 'ផុតការចូល', change: (db) => db.setAuthed(false), offline: ['wait', 'ok'], lost: ['wait', 'proven'], conflict: 'denied', delta: ['wait', 1, 'ok', 0, 13] },
    { name: 'ហាងមិនទាន់ស្គាល់', change: (db) => db.setTenantTopic(null), offline: ['denied', 'denied'], lost: ['unknown', 'unknown'], conflict: 'denied', delta: ['denied', 0, 'denied', 0, 10] },
    { name: 'បិទ App', change: (db) => db.close('test'), offline: ['closed', 'closed'], lost: ['unknown', 'unknown'], conflict: 'closed', delta: ['unknown', 1, 'unknown', 1, 10] }
];

describe.each(SCENES)('$name', ({ change, offline, lost, conflict, delta: money }) => {
    it('ខណៈរង់ចាំអ៊ីនធឺណិត ➜ ត្រឡប់ចូលវិញក៏ផ្ញើមិនលើសម្តង', async () => {
        const t = await boot();
        t.db.goOffline();
        const box = t.add();
        await pass(10);
        change(t.db);
        t.db.goOnline();
        await pass(10);
        const first = outcome(box);
        t.back();
        await pass(RETRY * 3);
        expect([first, outcome(box), t.db.recoveryState().pending]).toEqual([...offline, 0]);
        expect([t.writes().length, t.docs.get(H + '/r1').n]).toEqual(offline[1] === 'ok' ? [1, 2] : [0, 1]);
        expect(t.hooks.onTxOutcomeUnknown).not.toHaveBeenCalled();
    });

    it('ខណៈរង់ចាំចម្លើយ ➜ ប្រាប់ថាចុះ តែទិដ្ឋភាព session ថ្មីមិនទទួលឯកសារចាស់', async () => {
        const hold = gate();
        const t = await boot({ hold });
        const box = t.add();
        await pass(10);
        change(t.db);
        await pass(10);
        const views = t.views.length;
        hold.open();
        await pass(10);
        expect([outcome(box), box.value.snapshot]).toEqual(['ok', { id: 'r1', n: 2 }]);
        expect([t.views.slice(views), t.writes().length]).toEqual([[], 1]);
    });

    it('ចម្លើយបាត់ រួចប្តូរ ➜ មិនដែលចុះពីរដង · unknown ប្រាប់ជាមួយហាងចាស់', async () => {
        const t = await boot({ replies: ['lost-applied'] });
        const box = t.add();
        await pass(10);
        change(t.db);
        await pass(RETRY * 3);
        const first = outcome(box);
        t.back();
        await pass(RETRY * 3);
        expect([first, outcome(box)]).toEqual(lost);
        expect(t.hooks.onTxOutcomeUnknown.mock.calls).toEqual(lost[1] === 'unknown' ? [[[H, 'r1'], 'zoe:A']] : []);
        expect(t.docs.get(H + '/r1').n).toBe(2);
        expect(new Set(t.writes().map((call) => call.args.p_op_id)).size).toBe(1);
    });

    it('conflict មកដល់ក្រោយប្តូរ ➜ មិនសាកឡើងវិញក្នុង session ថ្មី', async () => {
        const hold = gate();
        const t = await boot({ hold, replies: ['conflict'] });
        const box = t.add();
        await pass(10);
        change(t.db);
        await pass(10);
        hold.open();
        await pass(10);
        t.back();
        await pass(RETRY * 3);
        expect([outcome(box), t.writes().length, t.docs.get(H + '/r1').n]).toEqual([conflict, 1, 1]);
    });

    it('លុយក្នុង journal ខណៈរង់ចាំអ៊ីនធឺណិត ➜ ចូលម្តងគត់ ឬមិនចូល', async () => {
        const rows: any[] = [];
        const t = await boot({ rows });
        t.db.goOffline();
        const box = settled(t.db.runTransaction(t.db.ref(D + '/' + DAY), delta()));
        await pass(10);
        expect(rows).toHaveLength(1);
        change(t.db);
        t.db.goOnline();
        await pass(10);
        const first = [outcome(box), rows.length];
        t.back();
        await pass(RETRY * 3);
        expect([...first, outcome(box), rows.length, t.docs.get(D + '/' + DAY).cod]).toEqual(money);
    });
});

describe('ជួរ និង session ដែលមិនប្តូរ', () => {
    it('ប្រតិបត្តិការលើឯកសារដដែលរត់តាមលំដាប់ · ឯកសារផ្សេងមិនជាប់', async () => {
        const hold = gate();
        const t = await boot({ hold });
        const boxes = [t.add(), t.add(), t.add(D + '/' + DAY)];
        await pass(10);
        expect([t.writes().map((call) => call.args.p_ops[0].p.join('/')), t.db.recoveryState().pending]).toEqual([[H + '/r1'], 3]);
        hold.open();
        await pass(10);
        expect(boxes.map(outcome)).toEqual(['ok', 'ok', 'ok']);
        expect([t.docs.get(H + '/r1').n, t.docs.get(D + '/' + DAY).n, t.db.recoveryState().pending]).toEqual([3, 1, 0]);
    });

    it('រង់ចាំប្រតិបត្តិការមុន ខណៈចូលម្តងទៀត ➜ អានពី Server មិនមែនពីទិដ្ឋភាពទទេ · មិនផ្ញើក្នុង session ថ្មី', async () => {
        const hold = gate();
        const pull = gate();
        let gated = false;
        const t = await boot({ hold, pull: () => gated ? pull.promise : undefined });
        const first = t.add();
        const seen: any[] = [];
        const second = settled(t.db.runTransaction(t.db.ref(H + '/r1'), (value: any) => { seen.push(value); return { ...value, m: 1 }; }));
        await pass(10);
        gated = true;
        t.db.resetForSignOut();
        t.back();
        hold.open();
        await pass(10);
        expect(t.db.isReady()).toBe(false);
        expect([outcome(first), outcome(second), seen, t.docs.get(H + '/r1')]).toEqual(['ok', 'denied', [{ id: 'r1', n: 2 }], { id: 'r1', n: 2 }]);
        expect(t.calls.filter((call) => call.fn === 'zoe_read')).toHaveLength(1);
        pull.open();
        await pass(10);
        expect(t.db.isReady()).toBe(true);
    });

    it('រង់ចាំប្រតិបត្តិការមុន ខណៈ Server ដកសិទ្ធិ ➜ មិនផ្ញើពីទិដ្ឋភាពចាស់', async () => {
        const hold = gate();
        let refuse = false;
        const forbidden = () => new SbRpcError('forbidden', '42501', 403, '');
        const t = await boot({ hold, pull: () => { if (refuse) throw forbidden(); }, read: forbidden });
        const first = t.add();
        const second = t.add();
        await pass(10);
        refuse = true;
        t.db.goOffline();
        t.db.goOnline();
        await pass(10);
        expect(t.hooks.onForbidden).toHaveBeenCalled();
        hold.open();
        await pass(10);
        expect([outcome(first), outcome(second), t.writes().length]).toEqual(['ok', 'denied', 1]);
    });

    it('conflict ➜ គណនាលើតម្លៃថ្មីរបស់ Server', async () => {
        const t = await boot({ replies: ['conflict'] });
        const box = t.add();
        await pass(10);
        expect([outcome(box), t.writes().length, box.value.snapshot]).toEqual(['ok', 2, { id: 'r1', n: 2, other: 6 }]);
    });

    it('លុយក្នុង journal ៖ session ប្តូរ រួចគណនីដដែលវិញ ➜ ការសង្គ្រោះរត់ម្តងទៀត ហើយមិនបូកពីរដង', async () => {
        const rows: any[] = [];
        const t = await boot({ rows, replies: ['lost-applied'] });
        const box = settled(t.db.runTransaction(t.db.ref(D + '/' + DAY), delta()));
        await pass(10);
        expect(rows).toHaveLength(1);
        const rounds = t.hooks.onWriteRecovery.mock.calls.length;
        t.db.resetForSignOut();
        t.back();
        await pass(RETRY * 6);
        expect([outcome(box), rows.length, t.docs.get(D + '/' + DAY).cod]).toEqual(['proven', 0, 13]);
        expect(t.hooks.onWriteRecovery.mock.calls.length).toBeGreaterThan(rounds + 1);
    });
});

describe('ទ្វារនៃការសាកឡើងវិញ', () => {
    const HOUR = 3600000;
    const lateReply = async (options: Parameters<typeof boot>[0], away: number, witness?: (server: any, prior: any) => any) => {
        const t = await boot({ replies: ['lost-applied'], ...options });
        const update = Object.assign((value: any) => ({ ...value, n: (value?.n || 0) + 1 }), witness ? { txOutcomeWitness: witness } : {});
        const box = settled(t.db.runTransaction(t.db.ref(H + '/r1'), update));
        await pass(10);
        t.db.setAuthed(false);
        await pass(away);
        t.back();
        await pass(RETRY * 3);
        return { ...t, box };
    };

    it('root និង .info ➜ បដិសេធភ្លាម មិនផ្ញើ', async () => {
        const t = await boot();
        expect(() => t.db.runTransaction({ _path: [] }, () => 1)).toThrow('root');
        expect(() => t.db.runTransaction(t.db.ref('.info/connected'), () => 1)).toThrow('read-only');
        expect([t.writes().length, t.db.recoveryState().pending]).toEqual([0, 0]);
    });

    it('updater ត្រឡប់ undefined ➜ មិនចុះ ហើយមិនផ្ញើ', async () => {
        const t = await boot();
        const box = settled(t.db.runTransaction(t.db.ref(H + '/r1'), () => undefined));
        await pass(10);
        expect([box.value, t.writes().length, t.db.recoveryState().pending]).toEqual([{ committed: false, snapshot: { id: 'r1', n: 1 } }, 0, 0]);
    });

    it('បាត់ចម្លើយក្រោម ១២ ម៉ោង ➜ ផ្ញើ op ដដែលភ្លាម មិនសួរម៉ោង', async () => {
        const t = await lateReply({}, 11 * HOUR);
        expect([outcome(t.box), t.docs.get(H + '/r1').n, t.writes().length]).toEqual(['proven', 2, 2]);
        expect(t.calls.filter((call) => call.fn === 'zoe_now')).toHaveLength(0);
    });

    it('១៣ ម៉ោង ➜ សួរម៉ោង Server មុន រួចផ្ញើ op ដដែល', async () => {
        const t = await lateReply({}, 13 * HOUR);
        expect([outcome(t.box), t.docs.get(H + '/r1').n, t.writes().length]).toEqual(['proven', 2, 2]);
        const order = t.calls.map((call) => call.fn).filter((fn) => fn !== 'zoe_pull');
        expect(order).toEqual(['zoe_write_v2', 'zoe_now', 'zoe_write_v2']);
    });

    it.each([
        ['២៥ ម៉ោង', undefined], ['ម៉ោង Server មិនមែនលេខ', () => 'soon'], ['ម៉ោង Server មិនកំណត់', () => Infinity], ['ម៉ោង Server ថយក្រោយ', () => 1]
    ])('%s ➜ មិនផ្ញើឡើងវិញ · សាក្សីក្នុងឯកសារសម្រេច', async (name, now) => {
        const away = now ? 13 * HOUR : 25 * HOUR;
        const seen: any[] = [];
        for (const [verdict, expected] of [['applied', 'ok'], ['not-applied', 'not-applied'], ['later', 'unknown'], [null, 'unknown']] as const) {
            const t = await lateReply({ now }, away, verdict === null ? undefined : (server, prior) => { seen.push([server, prior]); return verdict; });
            expect([t.writes().length, t.docs.get(H + '/r1').n], name + ' ' + verdict).toEqual([1, 2]);
            expect(t.box.value ? 'ok' : t.box.error.txOutcome, name + ' ' + verdict).toBe(expected);
            if (t.box.value) expect(t.box.value).toEqual({ committed: true, snapshot: { id: 'r1', n: 2 }, txOutcome: 'applied' });
            expect(t.hooks.onTxOutcomeUnknown.mock.calls).toEqual(expected === 'unknown' ? [[[H, 'r1'], 'zoe:A']] : []);
        }
        expect(seen).toEqual([1, 2, 3].map(() => [{ id: 'r1', n: 2 }, { id: 'r1', n: 1 }]));
    });

    it('សាក្សីបោះកំហុស ➜ មិនដឹង មិនមែនមិនចុះ', async () => {
        const t = await lateReply({}, 25 * HOUR, () => { throw new Error('bad row'); });
        expect([t.box.error.code, t.box.error.txOutcome, t.writes().length]).toEqual(['DISCONNECT', 'unknown', 1]);
    });

    const rowsOf = (rows: any[]) => rows.map((row) => row.stage + (row.uncertain ? '?' : ''));
    const KINDS: Record<string, () => any> = {
        'លុយ': delta, 'ធម្មតា': () => (value: any) => ({ ...value, n: (value?.n || 0) + 1 }),
        'txAdvisory': () => Object.assign((value: any) => ({ ...value, n: (value?.n || 0) + 1 }), { txAdvisory: true })
    };
    const PROVEN = ['INVALID_DATA', 'not-applied', true];
    const LOST = ['DISCONNECT', 'unknown', undefined];

    it.each([
        ['លុយ', 'invalid', PROVEN, [], 0], ['លុយ', 'denied', LOST, ['unresolved?'], 1],
        ['ធម្មតា', 'invalid', PROVEN, [], 0], ['ធម្មតា', 'denied', LOST, [], 1],
        ['txAdvisory', 'invalid', ['INVALID_DATA', undefined, undefined], [], 0], ['txAdvisory', 'denied', ['PERMISSION_DENIED', undefined, undefined], [], 0]
    ] as const)('%s ៖ ចម្លើយបាត់ រួច Server បដិសេធការផ្ញើឡើងវិញ (%s) ➜ មានតែការបដិសេធដែលជាភស្តុតាងទើបថាមិនចុះ', async (kind, reply, error, left, told) => {
        const rows: any[] = [];
        const t = await boot({ rows, replies: ['lost-unapplied', reply] });
        const running = t.db.runTransaction(t.db.ref(kind === 'លុយ' ? D + '/' + DAY : H + '/r1'), KINDS[kind]());
        const atAnswer = running.then(() => [], () => [rowsOf(rows), t.writes().length]);
        const box = settled(running);
        await pass(RETRY * 3);
        expect([box.error.code, box.error.txOutcome, box.error.noRetry]).toEqual(error);
        expect([...await atAnswer, t.hooks.onTxOutcomeUnknown.mock.calls.length, t.hooks.onListenerError.mock.calls.length]).toEqual([left, 2, told, 0]);
        // ⛔ លុយដែល «មិនដឹង» មិនរង់ចាំបើក App ម្តងទៀត (A1067) ៖ recovery ក្នុងវគ្គដដែលសម្រេចជួរនោះ ➜ បូកម្តងគត់
        const undecided = left.length > 0;
        expect([rowsOf(rows), t.writes().length, t.docs.get(D + '/' + DAY).cod]).toEqual([[], undecided ? 3 : 2, undecided ? 13 : 10]);
    });

    it.each([['លុយ', true], ['ធម្មតា', undefined]] as const)('%s ៖ ចម្លើយបាត់ រួចប្តូរហាង ➜ ជួរភស្តុតាងនៅដដែល', async (kind, noRetry) => {
        const rows: any[] = [];
        const t = await boot({ rows, replies: ['lost-applied'] });
        const box = settled(t.db.runTransaction(t.db.ref(kind === 'លុយ' ? D + '/' + DAY : H + '/r1'), KINDS[kind]()));
        await pass(10);
        t.db.setTenantTopic('zoe:B');
        await pass(RETRY * 3);
        expect([rowsOf(rows), outcome(box), box.error.noRetry, t.writes().length]).toEqual([['sent?'], 'unknown', noRetry, 1]);
        expect(t.hooks.onTxOutcomeUnknown.mock.calls.map((call) => call[1])).toEqual(['zoe:A']);
    });

    it.each([['applied', []], ['not-applied', []], ['later', ['sent?']]] as const)('ហួស ២៤ ម៉ោង ហើយសាក្សីថា %s ➜ ជួរលុបតែពេលដឹងច្បាស់', async (verdict, left) => {
        const rows: any[] = [];
        const t = await boot({ rows, replies: ['lost-applied'] });
        settled(t.db.runTransaction(t.db.ref(H + '/r1'), Object.assign(KINDS['ធម្មតា'](), { txOutcomeWitness: () => verdict })));
        await pass(10);
        t.db.setAuthed(false);
        await pass(25 * HOUR);
        t.back();
        await pass(RETRY * 3);
        expect([rowsOf(rows), t.writes().length]).toEqual([left, 1]);
    });

    const ENDED = ['unknown', 'unknown', 1];
    const RETURNS = ['wait', 'proven', 2];
    const AWAY: Record<string, any[]> = { 'ប្តូរហាង': ENDED, 'ប្តូរគណនី': ENDED, 'ចាកចេញ': RETURNS, 'ចាកចេញ រួចចូលគណនីដដែលវិញ': ['proven', 'proven', 2], 'ផុតការចូល': RETURNS, 'ហាងមិនទាន់ស្គាល់': ENDED, 'បិទ App': ENDED };
    const pausedAt = async (stage: 'now' | 'pull', away: number, change: (db: any) => void) => {
        const wait = gate();
        let gated = false;
        const seen: any[] = [];
        const t = await boot({ replies: ['lost-applied'], now: () => gated && stage === 'now' ? wait.promise.then(() => Date.now()) : Date.now(), pull: () => gated && stage === 'pull' ? wait.promise : undefined });
        const box = settled(t.db.runTransaction(t.db.ref(H + '/r1'), Object.assign((value: any) => ({ ...value, n: (value?.n || 0) + 1 }),
            { txOutcomeWitness: (server: any) => { seen.push(server); return 'later'; } })));
        await pass(10);
        t.db.setAuthed(false);
        await pass(away);
        t.back();
        await pass(10);
        gated = true;
        await pass(RETRY * 2);
        expect([outcome(box), t.writes().length]).toEqual(['wait', 1]);
        t.docs.set(H + '/r1', { id: 'r1', n: 77 });
        change(t.db);
        await pass(10);
        gated = false;
        wait.open();
        await pass(10);
        const first = outcome(box);
        t.back();
        await pass(RETRY * 3);
        return { ...t, seen, result: [first, outcome(box), t.writes().length] };
    };

    it.each(SCENES.map((scene) => [scene.name, scene.change] as const))('%s កណ្តាលការសួរម៉ោង Server ➜ មិនផ្ញើ និងមិនសម្រេចជំនួស session ដើម', async (name, change) => {
        const t = await pausedAt('now', 13 * HOUR, change);
        expect([t.result, t.seen, t.docs.get(H + '/r1').n]).toEqual([AWAY[name], [], 77]);
        expect(t.hooks.onTxOutcomeUnknown).toHaveBeenCalledTimes(AWAY[name] === ENDED ? 1 : 0);
    });

    it.each(SCENES.map((scene) => [scene.name, scene.change] as const))('%s កណ្តាលការទាញឯកសារថ្មី ➜ មិនផ្ញើ op ហួសអាយុ', async (name, change) => {
        const t = await pausedAt('pull', 25 * HOUR, change);
        const closed = name === 'បិទ App';
        expect(t.result).toEqual([closed ? 'unknown' : 'wait', closed ? 'unknown' : 'unknown?', 1]);
        expect([t.seen.length, t.docs.get(H + '/r1').n]).toEqual([closed ? 0 : 1, 77]);
        expect(t.hooks.onTxOutcomeUnknown).toHaveBeenCalledTimes(1);
    });

    it('txAdvisory ➜ មិនប្រាប់ «មិនដឹង» ដល់អ្នកប្រើ', async () => {
        const t = await boot({ replies: ['lost-applied'] });
        const box = settled(t.db.runTransaction(t.db.ref(H + '/r1'), Object.assign((value: any) => ({ ...value, n: 2 }), { txAdvisory: true })));
        await pass(10);
        t.db.setTenantTopic('zoe:B');
        await pass(RETRY * 3);
        expect([outcome(box), t.hooks.onTxOutcomeUnknown.mock.calls]).toEqual(['unknown', []]);
    });

    it('Server បដិសេធ ➜ កំហុសសិទ្ធិ · ក្រោយចម្លើយបាត់ ➜ មិនដឹង', async () => {
        const refused = await boot({ replies: ['denied'] });
        const first = refused.add();
        await pass(10);
        expect([outcome(first), first.error.txOutcome, refused.writes().length]).toEqual(['denied', undefined, 1]);
        const after = await boot({ replies: ['lost-unapplied', 'denied'] });
        const second = after.add();
        await pass(RETRY * 3);
        expect([outcome(second), after.writes().length, after.hooks.onTxOutcomeUnknown.mock.calls]).toEqual(['unknown', 2, [[[H, 'r1'], 'zoe:A']]]);
    });

    it('ចម្លើយគ្មាន ok និង conflict ➜ ទុកដូចចម្លើយបាត់ ៖ ផ្ញើ op ដដែលម្តងទៀត', async () => {
        const t = await boot({ replies: ['empty'] });
        const box = t.add();
        await pass(10);
        expect([outcome(box), t.writes().length]).toEqual(['wait', 1]);
        await pass(RETRY * 3);
        expect([outcome(box), t.docs.get(H + '/r1').n, new Set(t.writes().map((call) => call.args.p_op_id)).size]).toEqual(['proven', 2, 1]);
    });

    it('conflict មិនឈប់ ➜ ឈប់ត្រឹម ២៥ ដង', async () => {
        const t = await boot({ replies: Array(40).fill('conflict') });
        const box = t.add();
        await pass(100);
        expect([box.error.code, t.writes().length, new Set(t.writes().map((call) => call.args.p_op_id)).size]).toEqual(['MAXRETRY', 25, 25]);
    });

    it('ប្តូរហាងមុនផ្ញើ ហើយអាន journal មិនបាន ➜ រាយការណ៍ និងមិនផ្ញើ', async () => {
        const rows: any[] = [];
        const base = memoryJournal(rows);
        let broken = false;
        const t = await boot({ journal: { ...base, list: (scope: string, topic: string) => { if (broken) throw new Error('storage'); return base.list(scope, topic); } } });
        t.db.goOffline();
        const box = settled(t.db.runTransaction(t.db.ref(H + '/r1'), (value: any) => ({ ...value, n: 9 })));
        await pass(10);
        t.db.setTenantTopic('zoe:B');
        broken = true;
        t.db.goOnline();
        await pass(10);
        expect([outcome(box), t.writes().length]).toEqual(['denied', 0]);
        expect(t.hooks.onListenerError.mock.calls.map(([error]) => error.message)).toContain('storage');
    });
});
