import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boundedRegistryPurgeIntent, registryPurgeBindingHash } from '../../../../ZoeW/src/domain/registry-purge-proof';
import { createSupabaseDatabase, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';

// state សង្គ្រោះរបស់ Supabase (`recoverWrites`) ៖ អ្នកណាទប់ការសរសេរ · អ្នកណាលែង · ពេលណា session ថ្មីចាប់ផ្តើមជុំថ្មី។
// វាស់តាម API សាធារណៈតែប៉ុណ្ណោះ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលកូដនេះផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
const D = 'zoew_daily_revenue_cod_dod';
const DAY = '2026-12-01';
const RATE = 'zoew_settings/exchange_rate';
const SCOPE = 'https://recovery.supabase.co|u1';
const RETRY = 5000;
const NOW = Date.UTC(2026, 11, 28);

const databases: any[] = [];
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(NOW);
});
afterEach(() => {
    for (const db of databases.splice(0)) db.close('test');
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const settled = (promise: Promise<any>) => {
    const box: { done: boolean; value?: any; error?: any } = { done: false };
    promise.then((value) => { box.done = true; box.value = value; }, (error) => { box.done = true; box.error = error; });
    return box;
};
const verdict = (box: any) => !box.done ? 'wait' : box.error ? box.error.message.split(' at ')[0] + '/' + box.error.txOutcome : 'ok';
const gate = () => { let open!: () => void; const promise = new Promise<void>((resolve) => { open = resolve; }); return { promise, open }; };
const memoryJournal = (rows: any[]) => ({
    list: (scope: string, topic: string) => rows.filter((row) => row.scope === scope && row.topic === topic).map((row) => structuredClone(row)),
    put: (row: any) => { const at = rows.findIndex((one) => one.opId === row.opId); if (at < 0) rows.push(structuredClone(row)); else rows[at] = structuredClone(row); return true; },
    remove: (_scope: string, _topic: string, opId: string) => { const at = rows.findIndex((one) => one.opId === opId); if (at >= 0) rows.splice(at, 1); return true; }
});
const rules = {
    update: (value: any, intent: any) => ({ ...value, cod: (value?.cod || 0) + intent.cod, ops: [...(value?.ops || []), intent.token] }),
    witness: (value: any, _prior: any, intent: any) => value?.ops?.includes(intent.token) ? 'applied' : 'not-applied',
    state: () => 'holds'
};
const row = (opId: string, extra: any = {}) => ({ v: 1, writeProtocol: 2, scope: SCOPE, topic: 'zoe:A', opId: opId.padEnd(20, '_'), stage: 'sent', uncertain: true, sentAfter: NOW - 1000,
    queuedAt: NOW - 1000, ops: [{ k: 'set', p: RATE.split('/'), v: 4200 }], ...extra });
const moneyRow = (extra: any = {}) => row('money', { ops: [{ k: 'cas', p: [D, DAY], x: { cod: 9 }, v: { cod: 12, ops: ['op_m'] } }],
    intent: { kind: 'revenue-delta', bucket: 'daily', key: DAY, token: 'op_m', cod: 3, dod: 0, count: 1 }, ...extra });
const heldRow = () => row('held', { stage: 'unresolved', ops: [{ k: 'inc', p: ['zoew_settings', 'counter'], d: 1 }] });

type Options = { rows?: any[]; journal?: any; hold?: ReturnType<typeof gate>; holdOn?: (args: any) => boolean; refuse?: (args: any) => any; tenant?: string; purge?: (fn: string, args: any) => any };
async function boot(options: Options = {}) {
    const rows = options.rows || [];
    const calls: Array<{ fn: string; args: any }> = [];
    const docs = new Map<string, any>([[D + '/' + DAY, { cod: 10 }], ['zoew_settings/note', 'x']]);
    const done = new Map<string, any>();
    let seq = 5;
    const hooks = { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn(), onWriteRecovery: vi.fn() };
    const journal = options.journal || memoryJournal(rows);
    const db: any = createSupabaseDatabase({
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            calls.push({ fn, args });
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_pull') return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: options.tenant || args.p_expected_tenant || 'A', now: Date.now(),
                rows: args.p_since >= seq ? [] : [...docs].map(([path, v]) => ({ r: path.split('/')[0], k: path.split('/')[1], v, s: seq })) };
            if (fn.startsWith('zoe_purge_')) return options.purge!(fn, args);
            if (options.hold && (!options.holdOn || options.holdOn(args))) await options.hold.promise;
            const refused = options.refuse?.(args);
            if (refused) throw refused;
            if (done.has(args.p_op_id)) return { ...done.get(args.p_op_id), replayed: true, now: Date.now() };
            const out: any[] = [];
            for (const op of args.p_ops) {
                const path = op.p.slice(0, 2).join('/');
                if (op.k === 'cas' && JSON.stringify(docs.get(path) ?? null) !== JSON.stringify(op.x ?? null)) return { ok: false, conflict: true, value: docs.get(path) ?? null, now: Date.now() };
                docs.set(path, op.k === 'inc' ? (docs.get(path) || 0) + op.d : op.v);
                out.push(path);
            }
            const startSeq = seq++;
            const answer = { ok: true, seq, startSeq, now: Date.now(), docs: out.map((path) => ({ r: path.split('/')[0], k: path.split('/')[1], v: docs.get(path), s: seq })) };
            done.set(args.p_op_id, answer);
            return answer;
        }
    } as any, hooks as any, { pollFallbackMs: 600000, rpcTimeoutMs: 600000, retryStepsMs: [RETRY], ledgerJournal: rules, writeJournal: journal,
        registryPurge: { intent: boundedRegistryPurgeIntent, hash: registryPurgeBindingHash } } as any);
    databases.push(db);
    db.setTenantTopic('zoe:A');
    db.setAuthed(true, SCOPE);
    await pass(10);
    const writes = () => calls.filter((call) => call.fn === 'zoe_write_v2').map((call) => call.args.p_op_id);
    const reports = () => hooks.onWriteRecovery.mock.calls.map(([one]) => one);
    return { db, rows, calls, docs, hooks, journal, writes, reports, state: () => { const s = db.recoveryState(); return [s.blocked, s.recovering, s.pending]; },
        save: () => settled(db.set(db.ref(RATE), 4100)), back: () => { db.setTenantTopic('zoe:A'); db.setAuthed(true, SCOPE); } };
}

// `r` = របាយការណ៍ដែលមានបញ្ជី `retired` (ចប់ជុំ) · លេខឯង = ចំនួនដែលទប់ (ក្រោយការតាមដានលុយ ឬការសរសេរដែលមិនដឹងលទ្ធផល)
const brief = (reports: any[]) => reports.map((one) => one.blocked + (Array.isArray(one.retired) ? 'r' : '')).join(' ');
const IDLE = [0, false, 0];
const BUSY = [0, true, 0];
const STUCK = [1, false, 0];

type Scene = { name: string; change: (db: any) => void; away: any[]; rowsLeft: number; replayHeld: boolean; during: [string, string]; resend: string; money: string; held: string; follow: [any[], string]; closed?: boolean };
const SCENES: Scene[] = [
    { name: 'ប្តូរហាង', change: (db) => db.setTenantTopic('zoe:B'), away: IDLE, rowsLeft: 1, replayHeld: false, during: ['0r', '0r'], resend: '0r 0r', money: '0r 0r 0', held: '1r 0r 1r', follow: [IDLE, '0r 0r 0r'] },
    { name: 'ប្តូរគណនី', change: (db) => db.setAuthed(true, SCOPE + '2'), away: IDLE, rowsLeft: 1, replayHeld: false, during: ['0r', '0r'], resend: '0r 0r', money: '0r 0r 0', held: '1r 0r 1r', follow: [IDLE, '0r 0r 0r'] },
    { name: 'ចាកចេញ', change: (db) => db.resetForSignOut(), away: IDLE, rowsLeft: 1, replayHeld: true, during: ['', ''], resend: '0r', money: '0r 0', held: '1r 0r', follow: [IDLE, '0r 0r'] },
    { name: 'ចាកចេញ រួចចូលគណនីដដែលវិញ', change: (db) => { db.resetForSignOut(); db.setTenantTopic('zoe:A'); db.setAuthed(true, SCOPE); }, away: IDLE, rowsLeft: 0, replayHeld: true, during: ['0r', '0r 0'], resend: '0r', money: '0r 0', held: '1r 0r', follow: [[0, false, 1], '0r 0r 0r'] },
    { name: 'ផុតការចូល', change: (db) => db.setAuthed(false), away: STUCK, rowsLeft: 1, replayHeld: false, during: ['', ''], resend: '0r', money: '0r 0', held: '1r', follow: [IDLE, '0r'] },
    { name: 'ហាងមិនទាន់ស្គាល់', change: (db) => db.setTenantTopic(null), away: STUCK, rowsLeft: 1, replayHeld: false, during: ['', ''], resend: '0r', money: '0r 0', held: '1r', follow: [IDLE, '0r'] },
    { name: 'បិទ App', change: (db) => db.close('test'), away: STUCK, rowsLeft: 1, replayHeld: false, during: ['', ''], resend: '', money: '', held: '1r', follow: [[0, false, 1], '0r'], closed: true }
];

describe.each(SCENES)('$name', ({ change, away, rowsLeft, replayHeld, during, resend, money, held, follow, closed }) => {
    it('ខណៈ recovery កំពុងផ្ញើជួរឡើងវិញ ➜ op ដដែលចុះម្តង ហើយ session ថ្មីមិនទទួលចំនួនទប់ចាស់', async () => {
        const hold = gate();
        const t = await boot({ rows: [row('resend')], hold });
        expect([t.state(), t.writes().length, t.reports()]).toEqual([BUSY, 1, []]);
        change(t.db);
        await pass(10);
        expect(t.state()).toEqual(BUSY);
        hold.open();
        await pass(10);
        expect([t.state(), t.rows, brief(t.reports())]).toEqual([IDLE, [], during[0]]);
        t.back();
        await pass(RETRY * 3);
        expect([t.state(), t.writes().length, t.docs.get(RATE), brief(t.reports())]).toEqual([IDLE, 1, 4200, resend]);
    });

    it('ខណៈ recovery សួរជួរលុយ ➜ session ដើមត្រឡប់មកបញ្ចប់លុយម្តងគត់', async () => {
        const hold = gate();
        const t = await boot({ rows: [moneyRow()], hold });
        expect([t.state(), t.writes().length]).toEqual([BUSY, 1]);
        change(t.db);
        await pass(10);
        hold.open();
        await pass(10);
        expect([t.state(), t.rows.length, t.docs.get(D + '/' + DAY).cod, brief(t.reports())]).toEqual([IDLE, rowsLeft, rowsLeft ? 10 : 13, during[1]]);
        t.back();
        await pass(RETRY * 3);
        expect([t.state(), t.rows.length, t.docs.get(D + '/' + DAY).cod, brief(t.reports())]).toEqual([IDLE, closed ? 1 : 0, closed ? 10 : 13, money]);
        expect(new Set(t.writes()).size).toBe(closed ? 1 : 2);
    });

    it('ជួរដែលទប់ ➜ ចំនួនទប់ជារបស់ session នោះតែម្នាក់', async () => {
        const t = await boot({ rows: [heldRow()] });
        expect([t.state(), t.writes().length, brief(t.reports())]).toEqual([STUCK, 0, '1r']);
        change(t.db);
        expect(t.state()).toEqual(away);
        await pass(10);
        t.back();
        await pass(RETRY * 3);
        expect([t.state(), t.rows.length, t.writes().length, brief(t.reports())]).toEqual(replayHeld ? [IDLE, 0, 1, held] : [STUCK, 1, 0, held]);
    });

    it('ខណៈការតាមដានលុយកំពុងផ្ញើ ➜ លុយចុះម្តង · ម្ចាស់ចាស់លែងរាប់ថាកំពុងសង្គ្រោះ', async () => {
        const hold = gate();
        const t = await boot({ rows: [moneyRow()], hold, holdOn: (args) => !args.p_op_id.startsWith('money') });
        expect([t.state(), t.writes().length, brief(t.reports())]).toEqual([[0, true, 1], 2, '0r']);
        change(t.db);
        await pass(10);
        expect(t.state()).toEqual(follow[0]);
        hold.open();
        await pass(10);
        expect([t.state(), t.rows]).toEqual([IDLE, []]);
        t.back();
        await pass(RETRY * 3);
        expect([t.state(), t.writes().length, t.docs.get(D + '/' + DAY).cod, brief(t.reports())]).toEqual([IDLE, 2, 13, follow[1]]);
    });
});

describe('អ្នកទប់ និងអ្នកលែង', () => {
    const PENDING = 'write_recovery_pending';
    it('ទប់ ➜ ការសរសេរថ្មីបដិសេធមុនផ្ញើ · ប្រតិបត្តិការ ក៏ដូចគ្នា', async () => {
        const t = await boot({ rows: [heldRow()] });
        const save = t.save();
        const tx = settled(t.db.runTransaction(t.db.ref(RATE), () => 5000));
        await pass(10);
        expect([verdict(save), verdict(tx), t.writes()]).toEqual([PENDING + '/not-applied', PENDING + '/not-applied', []]);
    });

    it('ការសរសេរពេល recovery មិនទាន់ចប់ ➜ រង់ចាំវា មិនផ្ញើមុន', async () => {
        const hold = gate();
        const t = await boot({ rows: [row('resend')], hold });
        const save = t.save();
        await pass(10);
        expect([verdict(save), t.writes()]).toEqual(['wait', ['resend'.padEnd(20, '_')]]);
        hold.open();
        await pass(10);
        expect([verdict(save), t.writes().length, t.docs.get(RATE)]).toEqual(['ok', 2, 4100]);
    });

    it.each([['retryWriteRecovery', (db: any) => settled(db.retryWriteRecovery())], ['resumeAcceptedSession', (db: any) => { expect(db.resumeAcceptedSession()).toBe(true); return null; }]] as const)(
        '%s ➜ អាន journal ម្តងទៀត ហើយលែងពេលជួរអស់', async (_name, again) => {
            const t = await boot({ rows: [heldRow()] });
            const first = again(t.db);
            await pass(10);
            if (first) expect(verdict(first)).toBe(PENDING + '/not-applied');
            expect([t.state(), brief(t.reports())]).toEqual([STUCK, '1r 1r']);
            t.rows.splice(0);
            const second = again(t.db);
            await pass(10);
            if (second) expect(verdict(second)).toBe('ok');
            const save = t.save();
            await pass(10);
            expect([t.state(), verdict(save), brief(t.reports())]).toEqual([IDLE, 'ok', '1r 1r 0r']);
        });

    it('sync ធម្មតាមិនអាន journal ឡើងវិញ', async () => {
        const t = await boot({ rows: [heldRow()] });
        const list = vi.spyOn(t.journal, 'list');
        t.db.goOffline();
        t.db.goOnline();
        await pass(RETRY);
        expect([list.mock.calls.length, t.state(), brief(t.reports())]).toEqual([0, STUCK, '1r']);
    });

    it('អាន journal មិនបាន ➜ ទប់ ១ ដោយគ្មានបញ្ជី retired', async () => {
        const base = memoryJournal([]);
        let broken = true;
        const t = await boot({ journal: { ...base, list: (scope: string, topic: string) => { if (broken) throw new Error('storage'); return base.list(scope, topic); } } });
        expect([t.state(), t.reports()]).toEqual([STUCK, [{ blocked: 1 }]]);
        broken = false;
        const again = settled(t.db.retryWriteRecovery());
        await pass(10);
        expect([verdict(again), t.state(), brief(t.reports())]).toEqual(['ok', IDLE, '1 0r']);
    });

    it('«លុបការសរសេររង់ចាំ» ➜ លែងភ្លាម · លុបមិនបាន ➜ ទប់តាមចំនួនធំជាង', async () => {
        const t = await boot({ rows: [heldRow(), { ...heldRow(), opId: 'held2'.padEnd(20, '_') }] });
        expect(t.state()).toEqual([2, false, 0]);
        const remove = t.journal.remove;
        const put = t.journal.put;
        t.journal.remove = (scope: string, topic: string, opId: string) => opId.startsWith('held2') ? false : remove(scope, topic, opId);
        t.journal.put = () => false;
        const partial = settled(t.db.discardPendingWrites());
        await pass(10);
        expect([partial.value, t.state(), brief(t.reports())]).toEqual([{ count: 1, paths: ['zoew_settings/counter'], failed: 1 }, [2, false, 0], '2r 2']);
        t.journal.remove = remove;
        t.journal.put = put;
        const all = settled(t.db.discardPendingWrites());
        await pass(10);
        const save = t.save();
        await pass(10);
        expect([all.value, t.state(), verdict(save), brief(t.reports())]).toEqual([{ count: 1, paths: ['zoew_settings/counter'] }, IDLE, 'ok', '2r 2 0r']);
    });

    it('ផ្ទាំងផ្សេងទុកជួរ ២ ក្រោយ recovery ហើយលុបមិនបាន ➜ ចំនួនទប់ឡើងដល់ ២', async () => {
        const t = await boot();
        t.rows.push(heldRow(), { ...heldRow(), opId: 'held2'.padEnd(20, '_') });
        t.journal.remove = () => false;
        t.journal.put = () => false;
        const out = settled(t.db.discardPendingWrites());
        await pass(10);
        expect([out.value, t.state(), brief(t.reports())]).toEqual([{ count: 0, paths: [], failed: 2 }, [2, false, 0], '0r 2']);
    });

    it.each([[true, 'permission_denied/undefined', IDLE, '0r'], [false, 'permission_denied/unknown', STUCK, '0r 1']] as const)('ការសរសេរក្នុង journal ត្រូវបដិសេធ · លុបជួរបាន=%s ➜ %s', async (removable, known, state, reports) => {
        const t = await boot({ refuse: () => new SbRpcError('odd', '42501', 403, '') });
        const { remove, put } = t.journal;
        const save = t.save();
        t.journal.remove = (scope: string, topic: string, opId: string) => removable ? remove(scope, topic, opId) : false;
        t.journal.put = (value: any) => value.discarded ? false : put(value);
        await pass(RETRY);
        expect([verdict(save), t.state(), brief(t.reports())]).toEqual([known, state, reports]);
    });

    it('«លុបការសរសេររង់ចាំ» ពេលអាន journal មិនបាន ➜ ទប់យ៉ាងតិច ១', async () => {
        const base = memoryJournal([]);
        let broken = false;
        const t = await boot({ journal: { ...base, list: (scope: string, topic: string) => { if (broken) throw new Error('storage'); return base.list(scope, topic); } } });
        broken = true;
        const out = settled(t.db.discardPendingWrites());
        await pass(10);
        expect([out.value, t.state(), brief(t.reports())]).toEqual([{ count: 0, paths: [], failed: 1 }, STUCK, '0r']);
    });

    it('ចម្លើយបាត់ រួច Server បដិសេធដោយមិនបញ្ជាក់ ➜ ការសរសេរនេះទប់ការសរសេរបន្ទាប់', async () => {
        let tries = 0;
        const t = await boot({ refuse: () => ++tries === 1 ? new SbNetworkError('timeout') : tries === 2 ? new SbRpcError('odd', 'P0001', 400, '') : null });
        const save = settled(t.db.update(t.db.ref('zoew_settings'), { exchange_rate: 4100 }));
        await pass(RETRY * 3);
        expect([verdict(save), t.state(), t.hooks.onTxOutcomeUnknown.mock.calls.length]).toEqual([PENDING + '/unknown', STUCK, 1]);
        expect(brief(t.reports())).toBe('0r 1 1r');
        const next = t.save();
        await pass(10);
        expect(verdict(next)).toBe(PENDING + '/not-applied');
    });

    it('ការតាមដានលុយបរាជ័យ ➜ ទប់ · រក្សាជួរ · sync បន្ទាប់សាកឡើងវិញដោយខ្លួនឯង', async () => {
        let refuse = true;
        const t = await boot({ rows: [moneyRow()], refuse: (args) => refuse && !args.p_op_id.startsWith('money') ? new SbRpcError('odd', '42501', 403, '') : null });
        expect([t.state(), t.rows.length, t.docs.get(D + '/' + DAY).cod, brief(t.reports())]).toEqual([STUCK, 1, 10, '0r 1']);
        refuse = false;
        t.db.goOffline();
        t.db.goOnline();
        await pass(RETRY);
        expect([t.state(), t.rows, t.docs.get(D + '/' + DAY).cod, brief(t.reports())]).toEqual([IDLE, [], 13, '0r 1 0r 0']);
    });
});

describe('ជួរក្នុងទូរស័ព្ទពេលបើក App', () => {
    const HOUR = 3600000;
    const queued = { stage: 'queued', uncertain: false, sentAfter: 0 };
    const counter = (opId: string, extra: any = {}) => row(opId, { ops: [{ k: 'inc', p: ['zoew_settings', 'counter'], d: 1 }], ...extra });
    const plain = (opId: string, extra: any = {}) => row(opId, { ops: [{ k: 'cas', p: RATE.split('/'), x: null, v: 4200 }], ...extra });
    const money = (opId: string, extra: any = {}, intent: any = {}) => { const base = moneyRow(extra); return { ...base, opId: opId.padEnd(20, '_'), intent: { ...base.intent, ...intent } }; };
    const money10 = (opId: string, extra: any = {}, intent: any = {}) => ({ ...money(opId, extra, intent), ops: [{ k: 'cas', p: [D, DAY], x: { cod: 10 }, v: { cod: 13, ops: { 0: 'op_m' } } }] });
    const make: Record<string, (opId: string, extra?: any) => any> = { 'លុយ': money10, 'ចំនួនបូក': counter, 'តម្លៃធម្មតា': plain };
    const short = (id: string) => { const name = id.replace(/_+$/, ''); return name.length === 2 ? name : 'ថ្មី'; };
    const seen = (t: any) => [t.writes().map(short).join('+'), t.rows.map((one: any) => short(one.opId) + ' ' + one.stage + (one.uncertain ? '?' : '')).join('+'),
        t.docs.get(D + '/' + DAY).cod - 10 || t.docs.get('zoew_settings/counter') || (t.docs.get(RATE) ? 1 : 0), t.state()[0]];
    const follows = (opId: string) => ({ follows: opId.padEnd(20, '_') });

    it.each<[string, any[], string]>([
        ['ជួរ ២ មិនទាន់ផ្ញើ', [money('m1', queued), money('m2', queued)], 'm2+ថ្មី'],
        ['ផ្ញើហើយ ១ · មិនទាន់ផ្ញើ ១', [money('m1'), money('m2', queued)], 'm1+ថ្មី'],
        ['ផ្ញើហើយតម្លៃត្រូវ ១ · មិនទាន់ផ្ញើ ១', [money10('m1'), money('m2', queued)], 'm1+m2'],
        ['មិនទាន់ផ្ញើនៅមុខ · ផ្ញើហើយនៅក្រោយ', [money('m2', queued), money10('m1')], 'm1+m2'],
        ['ផ្ញើហើយទាំង ២', [money10('m1'), money10('m2')], 'm1+m2'],
        ['ជួរតាមដានមិនទាន់ផ្ញើ', [money10('m1'), money('m2', queued, follows('m1'))], 'm2+ថ្មី'],
        ['ជួរតាមដានផ្ញើហើយ', [money10('m1'), money10('m2', {}, follows('m1'))], 'm2'],
        ['ជួរតាមដាន តែជួរដើមបាត់', [money10('m2', {}, follows('m1'))], 'm2']
    ])('លុយដដែលក្នុងជួរច្រើន (%s) ➜ ចូលម្តងគត់', async (_name, rows, sent) => {
        const t = await boot({ rows });
        await pass(10);
        expect(seen(t)).toEqual([sent, '', 3, 0]);
    });

    it.each<[string, any, Record<string, [string, string, number, number]>]>([
        ['មិនទាន់ផ្ញើ', queued, { 'លុយ': ['r1', '', 3, 0], 'ចំនួនបូក': ['r1', '', 1, 0], 'តម្លៃធម្មតា': ['r1', '', 1, 0] }],
        ['មិនទាន់ផ្ញើ តែមិនប្រាកដ', { ...queued, uncertain: true }, { 'លុយ': ['ថ្មី', '', 3, 0], 'ចំនួនបូក': ['', 'r1 queued?', 0, 1], 'តម្លៃធម្មតា': ['', '', 0, 0] }],
        ['ផ្ញើហើយ គ្មានម៉ោង', { sentAfter: 0 }, { 'លុយ': ['ថ្មី', '', 3, 0], 'ចំនួនបូក': ['', 'r1 sent?', 0, 1], 'តម្លៃធម្មតា': ['', '', 0, 0] }],
        ['ម៉ោងផ្ញើនៅអនាគត', { sentAfter: NOW + HOUR }, { 'លុយ': ['ថ្មី', '', 3, 0], 'ចំនួនបូក': ['', 'r1 sent?', 0, 1], 'តម្លៃធម្មតា': ['', '', 0, 0] }],
        ['ផ្ញើ ២៣ ម៉ោងមុន', { sentAfter: NOW - 23 * HOUR }, { 'លុយ': ['r1', '', 3, 0], 'ចំនួនបូក': ['r1', '', 1, 0], 'តម្លៃធម្មតា': ['r1', '', 1, 0] }],
        ['ផ្ញើ ២៥ ម៉ោងមុន', { sentAfter: NOW - 25 * HOUR }, { 'លុយ': ['ថ្មី', '', 3, 0], 'ចំនួនបូក': ['', 'r1 sent?', 0, 1], 'តម្លៃធម្មតា': ['', '', 0, 0] }],
        ['unresolved', { stage: 'unresolved' }, { 'លុយ': ['ថ្មី', '', 3, 0], 'ចំនួនបូក': ['', 'r1 unresolved?', 0, 1], 'តម្លៃធម្មតា': ['', '', 0, 0] }],
        ['cancelled', { stage: 'cancelled' }, { 'លុយ': ['r1', '', 3, 0], 'ចំនួនបូក': ['r1', '', 1, 0], 'តម្លៃធម្មតា': ['r1', '', 1, 0] }],
        ['ទម្រង់ចាស់ ផ្ញើហើយ', { writeProtocol: 1 }, { 'លុយ': ['', 'r1 sent?', 0, 1], 'ចំនួនបូក': ['', 'r1 sent?', 0, 1], 'តម្លៃធម្មតា': ['', '', 0, 0] }],
        ['ទម្រង់ចាស់ មិនទាន់ផ្ញើ', { writeProtocol: 1, ...queued }, { 'លុយ': ['r1', '', 3, 0], 'ចំនួនបូក': ['r1', '', 1, 0], 'តម្លៃធម្មតា': ['r1', '', 1, 0] }],
        ['ទម្រង់ចាស់ មិនប្រាកដ', { writeProtocol: 1, ...queued, uncertain: true }, { 'លុយ': ['', 'r1 queued?', 0, 1], 'ចំនួនបូក': ['', 'r1 queued?', 0, 1], 'តម្លៃធម្មតា': ['', '', 0, 0] }],
        ['រង់ចាំម្ចាស់', { awaitingRecovery: true }, { 'លុយ': ['', 'r1 sent?', 0, 1], 'ចំនួនបូក': ['', 'r1 sent?', 0, 1] }],
        ['បោះចោល', { discarded: true }, { 'លុយ': ['', '', 0, 0], 'ចំនួនបូក': ['', '', 0, 0] }]
    ])('%s ➜ ផ្ញើ op ដើម · លុយគណនាថ្មី · ឬទប់ តាមភស្តុតាង', async (_name, extra, expected) => {
        for (const [kind, result] of Object.entries(expected)) {
            vi.setSystemTime(NOW);
            const t = await boot({ rows: [make[kind]('r1', extra)] });
            await pass(10);
            expect(seen(t), kind).toEqual(result);
            t.db.close('test');
        }
    });

    it('ឧបករណ៍ស្ថិតក្នុងហាងផ្សេងពីជួរ ➜ មិនផ្ញើ មិនលុប ទប់គ្រប់ទម្រង់', async () => {
        for (const kind of Object.keys(make)) for (const extra of [queued, { ...queued, uncertain: true }, {}, { sentAfter: NOW - 25 * HOUR }, { stage: 'unresolved' }, { writeProtocol: 1 }]) {
            vi.setSystemTime(NOW);
            const one = make[kind]('r1', extra);
            const t = await boot({ rows: [one], tenant: 'B' });
            await pass(10);
            expect(seen(t), kind + ' ' + JSON.stringify(extra)).toEqual(['', 'r1 ' + one.stage + (one.uncertain ? '?' : ''), 0, 1]);
            t.db.close('test');
        }
    });

    it.each<[string, any, Record<string, [string, string, number, number, number]>]>([
        ['ការចូលផុត', () => new SbRpcError('jwt', 'x', 401, ''), { 'លុយ': ['r1', 'r1 unresolved?', 0, 0, 0], 'លុយ មិនទាន់ផ្ញើ': ['r1', 'r1 queued', 0, 0, 0], 'ចំនួនបូក': ['r1', 'r1 unresolved?', 0, 0, 0] }],
        ['គ្មានសិទ្ធិ', () => new SbRpcError('forbidden', '42501', 403, ''), { 'លុយ': ['r1', 'r1 unresolved?', 0, 0, 0], 'លុយ មិនទាន់ផ្ញើ': ['r1', 'r1 queued', 0, 0, 0], 'ចំនួនបូក': ['r1', 'r1 unresolved?', 0, 0, 0] }],
        ['ភស្តុតាងថាមិនចុះ', () => new SbRpcError('invalid_data', '22023', 400, 'number'), { 'លុយ': ['r1+ថ្មី', '', 3, 0, 1], 'លុយ មិនទាន់ផ្ញើ': ['r1+ថ្មី', '', 3, 0, 1], 'ចំនួនបូក': ['r1', '', 0, 0, 1] }],
        ['មិនបញ្ជាក់', () => new SbRpcError('odd', 'P0001', 400, ''), { 'លុយ': ['r1', 'r1 unresolved?', 0, 1, 1], 'លុយ មិនទាន់ផ្ញើ': ['r1+ថ្មី', '', 3, 0, 1], 'ចំនួនបូក': ['r1', 'r1 unresolved?', 0, 1, 1] }],
        ['អ៊ីនធឺណិតដាច់', () => new SbNetworkError('timeout'), { 'លុយ': ['r1', 'r1 sent?', 0, 0, 0], 'លុយ មិនទាន់ផ្ញើ': ['r1', 'r1 sent?', 0, 0, 0], 'ចំនួនបូក': ['r1', 'r1 sent?', 0, 0, 0] }]
    ])('Server បដិសេធជួរ (%s) ➜ លុយមិនបាត់ និងមិនចូលពីរដង', async (_name, error, expected) => {
        for (const [name, result] of Object.entries(expected)) {
            vi.setSystemTime(NOW);
            const [kind, fresh] = name.split(' ');
            const t = await boot({ rows: [make[kind]('r1', fresh ? queued : {})], refuse: (args: any) => args.p_op_id.startsWith('r1') ? error() : null });
            await pass(10);
            expect([...seen(t), t.hooks.onListenerError.mock.calls.length], name).toEqual(result);
            t.db.close('test');
        }
    });
});

describe('ជួរលុបធុងសំរាមចាស់ពេលបើក App', () => {
    const HOUR = 3600000;
    const owner = SCOPE.slice(0, SCOPE.lastIndexOf('|')) + '#A';
    const ops = [{ k: 'set', p: ['zoew_recently_deleted_cod_dod', 'trash1'], v: null },
        { k: 'set', p: ['zoew_trash_consumptions', 'trash1'], v: { v: 1, sourceId: 'trash1', generation: 2, kind: 'purge', actorUid: 'u1', scope: owner, deletedAt: 2000, rowBirth: 900 } },
        { k: 'set', p: ['zoew_registry_releases', 'scan_' + '1'.padStart(32, '0')], v: { v: 2, id: 'scan_' + '1'.padStart(32, '0'), kind: 'scan', actorUid: 'scanner', releasedBy: 'u1', scope: owner, code: 'P0',
            registryKey: 'P0', birth: 1000, trashId: 'trash1', slot: '0', deletedAt: 2000, rowBirth: 900, rowCount: 1, generation: 2 } },
        { k: 'set', p: ['zoew_barcode_registry', 'P0'], v: null }];
    const reply = async (args: any, outcome: string, proof: string) => ({ ok: true, seq: 5, docs: [], now: Date.now(), purge: { v: 1, outcome, tenant: 'A', actorUid: 'u1', opId: args.p_op_id,
        hash: await registryPurgeBindingHash(ops as any), sourceId: 'trash1', generation: 2, deletedAt: 2000, rowBirth: 900, rowCount: 1, proof } });
    const errors: Record<string, () => any> = { conflict: () => new SbRpcError('purge-source-conflict', 'PT409', 409, ''), odd: () => new SbRpcError('odd', 'P0001', 400, ''), net: () => new SbNetworkError('timeout') };
    const recover = async (extra: any, status: string, execute: string, stuck = false) => {
        vi.setSystemTime(NOW);
        const rows = [row('purge', { writeProtocol: 3, ops, purgeHash: await registryPurgeBindingHash(ops as any), ...extra })];
        const journal = memoryJournal(rows);
        if (stuck) journal.remove = () => false;
        const answer = (name: string, args: any) => { if (errors[name]) throw errors[name](); return reply(args, name === 'applied' ? 'applied' : 'unknown', name === 'applied' ? 'operation' : 'none'); };
        const t = await boot({ rows, journal, purge: (fn, args) => answer(fn === 'zoe_purge_status_v1' ? status : execute, args) });
        const asked = () => t.calls.some((call) => call.fn.startsWith('zoe_purge_'));
        for (let quiet = 0; quiet < 20;) {
            await new Promise((resolve) => setImmediate(resolve));
            quiet = asked() && !t.db.recoveryState().recovering ? quiet + 1 : 0;
        }
        const sent = t.calls.filter((call) => call.fn.startsWith('zoe_purge_')).map((call) => call.fn === 'zoe_purge_status_v1' ? 'សួរ' : 'ផ្ញើ').join('+');
        const result = [sent, rows.map((one) => one.stage + (one.uncertain ? '?' : '')).join(), t.state()[0], t.hooks.onListenerError.mock.calls.length];
        t.db.close('test');
        return result;
    };
    const fresh = { stage: 'purge-queued', uncertain: false, sentAfter: 0 };

    it.each<[string, any, string, string]>([
        ['មិនទាន់ផ្ញើ', fresh, 'purge-queued', 'sent'], ['ផ្ញើហើយ', {}, 'sent?', 'sent?'], ['cancelled', { stage: 'cancelled' }, 'cancelled?', 'sent?']
    ])('%s ➜ សួរ Server មុន ហើយផ្ញើ op ដើមតែពេល Server មិនស្គាល់', async (_name, extra, kept, sent) => {
        for (const [status, execute, stuck, expected] of [
            ['applied', '', false, ['សួរ', '', 0, 0]], ['applied', '', true, ['សួរ', kept, 1, 0]],
            ['unknown', 'applied', false, ['សួរ+ផ្ញើ', '', 0, 0]], ['unknown', 'applied', true, ['សួរ+ផ្ញើ', sent, 1, 0]],
            ['unknown', 'unknown', false, ['សួរ+ផ្ញើ', sent, 1, 0]],
            ['unknown', 'conflict', false, ['សួរ+ផ្ញើ', '', 0, 0]], ['unknown', 'conflict', true, ['សួរ+ផ្ញើ', 'sent?', 1, 0]],
            ['unknown', 'odd', false, ['សួរ+ផ្ញើ', 'sent?', 1, 1]], ['unknown', 'net', false, ['សួរ+ផ្ញើ', 'sent?', 0, 0]],
            ['odd', '', false, ['សួរ', kept, 1, 1]], ['net', '', false, ['សួរ', kept, 0, 0]]
        ] as Array<[string, string, boolean, any[]]>) expect(await recover(extra, status, execute, stuck), [status, execute, stuck].join()).toEqual(expected);
    });

    it.each<[string, any, string]>([
        ['មិនទាន់ផ្ញើ តែមិនប្រាកដ', { ...fresh, uncertain: true }, 'purge-queued?'], ['មិនទាន់ផ្ញើ តែមានម៉ោងផ្ញើ', { ...fresh, sentAfter: NOW - 1 }, 'purge-queued'],
        ['unresolved', { stage: 'unresolved' }, 'unresolved?'], ['គ្មានម៉ោងផ្ញើ', { sentAfter: 0 }, 'sent?'],
        ['ម៉ោងផ្ញើនៅអនាគត', { sentAfter: NOW + HOUR }, 'sent?'], ['ផ្ញើ ២៥ ម៉ោងមុន', { sentAfter: NOW - 25 * HOUR }, 'sent?']
    ])('%s ➜ សួរតែប៉ុណ្ណោះ មិនផ្ញើឡើងវិញ', async (_name, extra, kept) => {
        for (const [status, expected] of [['applied', ['សួរ', '', 0, 0]], ['unknown', ['សួរ', kept, 1, 0]], ['odd', ['សួរ', kept, 1, 1]], ['net', ['សួរ', kept, 0, 0]]] as Array<[string, any[]]>)
            expect(await recover(extra, status, 'applied'), status).toEqual(expected);
    });
});

describe('ជួរច្រើនក្នុងជុំសង្គ្រោះមួយ', () => {
    const NOTE = 'zoew_settings/note';
    const third = () => row('third', { ops: [{ k: 'set', p: NOTE.split('/'), v: 'y' }] });
    const names = (ids: string[]) => ids.map((id) => id.replace(/_+$/, ''));
    const kept = (t: any) => names(t.rows.map((one: any) => one.opId));

    it('ជួរមួយចប់ ➜ ជួរបន្ទាប់ដំណើរការតាមលំដាប់ ហើយលុយចុះម្តងគត់', async () => {
        const t = await boot({ rows: [row('first'), moneyRow(), third()] });
        await pass(10);
        expect(names(t.writes()).slice(0, 3)).toEqual(['first', 'money', 'third']);
        expect(t.writes().length).toBe(4);
        expect([t.state(), kept(t), t.docs.get(RATE), t.docs.get(D + '/' + DAY), t.docs.get(NOTE)]).toEqual([IDLE, [], 4200, { cod: 13, ops: { 0: 'op_m' } }, 'y']);
    });

    it('ជួរដែលទប់នៅចន្លោះ ➜ មិនបញ្ឈប់ជួរបន្ទាប់ ហើយលុយរង់ចាំទាំងមូល មិនចុះពាក់កណ្តាល', async () => {
        const t = await boot({ rows: [row('first'), moneyRow(), heldRow(), third()] });
        await pass(10);
        expect(names(t.writes())).toEqual(['first', 'money', 'third']);
        expect([t.state(), kept(t), t.docs.get(RATE), t.docs.get(D + '/' + DAY), t.docs.get(NOTE)]).toEqual([[2, false, 0], ['money', 'held'], 4200, { cod: 10 }, 'y']);
    });

    it('session ប្តូរខណៈជួរទីមួយកំពុងផ្ញើ ➜ ជុំឈប់ភ្លាម ជួរក្រោយមិនប៉ះ រួចចុះម្តងគត់ពេលត្រឡប់មកវិញ', async () => {
        const hold = gate();
        const t = await boot({ rows: [row('first'), moneyRow(), third()], hold, holdOn: (args) => args.p_op_id.startsWith('first') });
        expect([t.state(), names(t.writes())]).toEqual([BUSY, ['first']]);
        t.db.setTenantTopic('zoe:B');
        await pass(10);
        hold.open();
        await pass(10);
        expect([names(t.writes()), t.docs.get(D + '/' + DAY), t.docs.get(NOTE)]).toEqual([['first'], { cod: 10 }, 'x']);
        t.back();
        await pass(RETRY * 3);
        expect([t.state(), kept(t), t.docs.get(RATE), t.docs.get(D + '/' + DAY), t.docs.get(NOTE)]).toEqual([IDLE, [], 4200, { cod: 13, ops: { 0: 'op_m' } }, 'y']);
        expect(names(t.writes()).filter((id) => id === 'money' || id === 'third')).toEqual(['money', 'third']);
    });
});
