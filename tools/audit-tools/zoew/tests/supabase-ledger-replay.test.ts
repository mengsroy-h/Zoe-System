import * as workerThreads from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
/**
 * ⛔ Supabase ៖ ថ្នាក់ដូច `ledger-replay.test.ts` លើ adapter ៖ delta ledger (កែស្ថិតិដោយដៃ · CAS ថ្ងៃ ឬខែ) ចេញក្រៅបណ្តាញ ➜ reload ➜
 *    recovery ផ្ញើ CAS ដើមម្តងទៀត ➜ ឧបករណ៍ផ្សេងសរសេរមុន (conflict) ➜ សម្រេចតាម intent (transaction ថ្មី · idempotent តាម token)។
 *    follow-up ដាច់កណ្តាល · ត្រូវបដិសេធ · ចម្លើយបាត់ · session ប្តូរ ➜ row នៅរហូតដល់ ledger ផ្ទៀងផ្ទាត់រួច ហើយបូកតែម្តង។
 *    row ពីកំណែចាស់ដែលមាន `intent.companion` ➜ រក្សាទុកហើយប្រាប់ (blocked) ⛔ មិនផ្ញើ ⛔ មិនលុបស្ងាត់ៗ។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LEDGER_JOURNAL_RULES, ledgerDeltaIntent, ledgerJournalUpdate, ledgerOpRing, ledgerTagged } from '../../../../ZoeW/src/domain/ledger';
import { SB_OP_REPLAY_SAFE_MS, SbNetworkError, SbRpcError, createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';

const DAY = '2026-10-14';
const LEDGER = 'zoew_daily_revenue_cod_dod/' + DAY;
const ITEM = 'zoew_scan_history_cod_dod/item1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const item = (cod: number, extra: any = {}) => ({ id: 'item1', phone: '012000111', scanDate: DAY, barcodes: [{ code: 'B1', cod, dod: 0, isClosed: false }], ...extra });
const ledger = (cod: number, token: string) => ({ codDollar: cod, dodDollar: 0, totalCount: 2, op: token, ops: { [token]: 3 } });

function fakeServer() {
    let down = false;
    let seq = 0;
    const docs = new Map<string, any>();
    const done = new Map<string, any>();
    const writes: { opId: string; k: string; ok: boolean }[] = [];
    const docOf = (k: string) => (docs.has(k) ? docs.get(k) : null);
    const apply = (args: any) => {
        const prior = done.get(args.p_op_id);
        if (prior) return Object.assign({}, prior, { replayed: true, now: Date.now() });
        const op = args.p_ops[0];
        const k = op.p[0] + '/' + op.p[1];
        if (JSON.stringify(op.x === undefined ? null : op.x) !== JSON.stringify(docOf(k))) { writes.push({ opId: args.p_op_id, k, ok: false }); return { ok: false, conflict: true, now: Date.now(), value: docOf(k) }; }
        seq++;
        docs.set(k, op.v === undefined ? null : op.v);
        writes.push({ opId: args.p_op_id, k, ok: true });
        const result = { ok: true, seq, now: Date.now(), docs: [{ r: op.p[0], k: op.p[1], v: docs.get(k), s: seq }] };
        done.set(args.p_op_id, result);
        return result;
    };
    const rows = () => Array.from(docs.entries()).filter(([, v]) => v !== null).map(([k, v]) => ({ r: k.split('/')[0], k: k.split('/')[1], v, s: seq }));
    const transport = {
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_pull') return { seq, more: false, reset: true, head: seq, tenant: 't1', now: Date.now(), rows: rows() };
            if (fn !== 'zoe_write_v2') throw new Error('unexpected ' + fn);
            expect.soft(args.p_expected_tenant).toBe('t1');
            if (down) throw new SbNetworkError('network');
            return apply(args);
        },
        ping: async () => true,
        subscribe: () => () => {}
    };
    return { transport, writes, setDown: (d: boolean) => { down = d; }, set: (k: string, v: any) => { seq++; docs.set(k, v); }, get: (k: string) => docOf(k) };
}

const makeJournal = () => {
    const rows = new Map<string, any>();
    return { rows, put: (row: any) => { rows.set(row.opId, structuredClone(row)); return true; },
        list: (scope: string, topic: string) => [...rows.values()].filter((x) => x.scope === scope && x.topic === topic),
        remove: (_scope: string, _topic: string, id: string) => rows.delete(id) };
};

async function open(server: ReturnType<typeof fakeServer>, journal: any, waitForListener = true, onTxOutcomeUnknown = () => {}) {
    const db = createSupabaseDatabase(server.transport as any, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown } as any,
        { retryStepsMs: [5, 10, 600000], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: journal,
            ledgerJournal: LEDGER_JOURNAL_RULES });
    db.setTenantTopic('zoe:t1');
    db.setAuthed(true, 'scope');
    let fired = false;
    db.onValue(db.ref(LEDGER), () => { fired = true; });
    if (waitForListener) {
        for (let i = 0; i < 200 && !fired; i++) await wait(5);
        expect(fired).toBe(true);
    }
    return db;
}

/** delta (+5) របស់យើង ៖ CAS ដើម `sent` · uncertain ក្នុង journal ៖ server មានកំណត់ត្រាឧបករណ៍ផ្សេង ➜ CAS ដើម conflict ➜ follow-up */
const intent = { ...ledgerDeltaIntent('daily', DAY, 5, 0, 0), token: 'op_mine_token_1' };
const before = ledger(40, 'op_prior_day'), foreign = ledger(50, 'op_other_dev');
const row = (extra: any = {}) => ({ v: 1, writeProtocol: 2, scope: 'scope', topic: 'zoe:t1', opId: 'operation_abcdefghijkl', stage: 'sent', uncertain: true,
    sentAfter: Date.now() - 1000, queuedAt: Date.now() - 1000, ops: [{ k: 'cas', p: LEDGER.split('/'), x: before, v: ledgerJournalUpdate(before, intent) }], intent, ...extra });
const landedWrites = (server: ReturnType<typeof fakeServer>) => server.writes.filter((w) => w.ok).length;
const followUpOf = (args: any) => args.p_op_id !== 'operation_abcdefghijkl';

/** session ១ ៖ delta ledger + CAS history ធម្មតា (គ្មាន intent) ក្រៅបណ្តាញ ➜ ទាំងពីរ uncertain ➜ «reload» (close) */
async function offlineWrites(server: ReturnType<typeof fakeServer>, journal: any) {
    const db = await open(server, journal);
    server.setDown(true);
    const ledgerUpdater: any = Object.assign((v: any) => ledgerTagged({ ...v, codDollar: (v.codDollar || 0) + 5 }, intent.token, ledgerOpRing(v, intent.token)), { connectionIntent: intent });
    const ledgerTx = db.runTransaction(db.ref(LEDGER), ledgerUpdater).catch(() => 'ended');
    const historyTx = db.runTransaction(db.ref(ITEM), (it: any) => ({ ...it, barcodes: [{ ...it.barcodes[0], cod: 15 }] })).catch(() => 'ended');
    for (let i = 0; i < 200 && [...journal.rows.values()].filter((r) => r.uncertain).length < 2; i++) await wait(5);
    db.close('reload');
    await Promise.all([ledgerTx, historyTx]);
    server.setDown(false);
    return [...journal.rows.values()].map((r) => ({ stage: r.stage, uncertain: r.uncertain, path: r.ops[0].p.join('/') }));
}

beforeEach(() => { vi.restoreAllMocks(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('⛔ ledger ផ្លាស់ប្តូរដោយឧបករណ៍ផ្សេង (CAS ledger conflict) ➜ delta អនុវត្តតាម intent (មិនទម្លាក់ចោល)', async () => {
    const server = fakeServer(); const journal = makeJournal();
    server.set(ITEM, item(10)); server.set(LEDGER, before);
    const rows = await offlineWrites(server, journal);
    expect(rows.map((r) => r.uncertain)).toEqual([true, true]);
    server.set(LEDGER, foreign);
    const db = await open(server, journal);
    for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
    const state = db.recoveryState(); db.close('test');
    expect({ rows: journal.rows.size, blocked: state.blocked, item: server.get(ITEM).barcodes[0].cod, ledger: server.get(LEDGER).codDollar })
        .toEqual({ rows: 0, blocked: 0, item: 15, ledger: 55 });
    expect(server.writes.filter((w) => w.k === ITEM && w.ok).length, 'row CAS គ្មាន intent ផ្ញើជា op ដើម').toBe(1);
});

it('⛔ CAS ledger ចុះរួច ហើយឧបករណ៍ផ្សេងសរសេរបន្ត ➜ token ក្នុង ring បញ្ជាក់ · មិនបូកទៀត · recovery ម្តងទៀតក៏មិនបូក', async () => {
    const server = fakeServer(); const journal = makeJournal();
    const landed = ledgerJournalUpdate(before, intent);
    server.set(LEDGER, ledgerJournalUpdate(landed, { ...ledgerDeltaIntent('daily', DAY, 7, 0, 1), token: 'op_other_dev' }));
    for (let round = 0; round < 2; round++) {
        journal.put(row());
        const db = await open(server, journal);
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        for (let i = 0; i < 10; i++) await wait(5);
        const blocked = db.recoveryState().blocked; db.close('test');
        expect({ rows: journal.rows.size, blocked, ledger: server.get(LEDGER).codDollar, landed: landedWrites(server) }).toEqual({ rows: 0, blocked: 0, ledger: 52, landed: 0 });
    }
});

it.each([['មិនទាន់ចុះ', false], ['ចុះរួច', true]] as const)('⛔ row ពីកំណែចាស់ដែលមាន companion (%s) ➜ នៅទុក និងប្រាប់ · មិនផ្ញើ · មិនលុបស្ងាត់ៗ · ម្ចាស់បោះបង់បាន', async (_name, counted) => {
    const server = fakeServer(); const journal = makeJournal();
    const kept = row({ intent: { ...intent, companion: { path: ITEM, code: 'B1', wantCod: 15, wantDod: 0, priorCod: 10, priorDod: 0 } } });
    journal.put(kept); server.set(ITEM, item(15)); server.set(LEDGER, counted ? kept.ops[0].v : before);
    const db = await open(server, journal);
    try {
        for (let i = 0; i < 100 && !db.recoveryState().blocked; i++) await wait(5);
        expect({ rows: journal.rows.size, blocked: db.recoveryState().blocked, ledger: server.get(LEDGER).codDollar, sent: server.writes.length })
            .toEqual({ rows: 1, blocked: 1, ledger: counted ? 45 : 40, sent: 0 });
        expect((await db.discardPendingWrites()).count).toBe(1);
        expect({ rows: journal.rows.size, ledger: server.get(LEDGER).codDollar }).toEqual({ rows: 0, ledger: counted ? 45 : 40 });
    } finally { db.close('test'); }
});

it('បិទ session ក្រោយសម្រេច delta មុនផ្ញើ follow-up ➜ reload បញ្ចប់តែម្តង', async () => {
    const server = fakeServer(); const journal = makeJournal();
    const saved = row();
    journal.put(saved);
    server.set(LEDGER, foreign);
    let stopped = false;
    const interrupted = createSupabaseDatabase(server.transport as any, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {},
        onWriteRecovery: () => { stopped = true; interrupted.close('reload'); } } as any,
    { retryStepsMs: [5], pollFallbackMs: 600000, writeJournal: journal,
        ledgerJournal: LEDGER_JOURNAL_RULES } as any);
    interrupted.setTenantTopic('zoe:t1'); interrupted.setAuthed(true, 'scope');
    for (let i = 0; i < 100 && !stopped; i++) await wait(5);
    interrupted.close('test');
    expect(stopped).toBe(true);
    expect(landedWrites(server)).toBe(0);
    expect(journal.rows.size, 'ត្រូវរក្សា intent រហូតដល់ ledger ផ្ទៀងផ្ទាត់រួច').toBe(1);
    const resumed = await open(server, journal);
    try {
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        expect(journal.rows.size).toBe(0);
        expect(server.get(LEDGER).codDollar).toBe(55);
    } finally { resumed.close('test'); }
    journal.put(saved);
    const repeated = await open(server, journal);
    try {
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        expect(journal.rows.size).toBe(0);
        expect(server.get(LEDGER).codDollar).toBe(55);
    } finally { repeated.close('test'); }
});

it.each(['manual', 'online'] as const)('follow-up ត្រូវបដិសេធ ➜ intent នៅសល់ ហើយ retry %s បញ្ចប់ដោយមិនបូកស្ទួន', async (trigger) => {
    const server = fakeServer(); const journal = makeJournal();
    journal.put(row()); server.set(LEDGER, foreign);
    const rpc = server.transport.rpc;
    let rejected = false;
    server.transport.rpc = async (fn, args) => {
        if (fn === 'zoe_write_v2' && followUpOf(args) && !rejected) { rejected = true; throw new SbRpcError('refused', '42501', 403, ''); }
        return rpc(fn, args);
    };
    const db = await open(server, journal);
    try {
        for (let i = 0; i < 100 && !rejected; i++) await wait(5);
        expect(rejected).toBe(true);
        expect(server.get(LEDGER).codDollar).toBe(50);
        expect(journal.rows.size).toBe(1);
        expect(db.recoveryState()).toMatchObject({ blocked: 1, recovering: false });
        if (trigger === 'manual') await db.retryWriteRecovery();
        else { db.goOffline(); db.goOnline(); }
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        expect(journal.rows.size).toBe(0);
        expect(server.get(LEDGER).codDollar).toBe(55);
        expect(landedWrites(server)).toBe(1);
        expect(db.recoveryState()).toMatchObject({ blocked: 0, recovering: false });
    } finally { db.close('test'); }
});

it('follow-up ចុះ server តែចម្លើយមកក្រោយ reload ➜ session ថ្មីសម្រេច intent ដោយបូកតែម្តង', async () => {
    const server = fakeServer(); const journal = makeJournal();
    journal.put(row()); server.set(LEDGER, foreign);
    const rpc = server.transport.rpc;
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    let held = false;
    server.transport.rpc = async (fn, args) => {
        const reply = await rpc(fn, args);
        if (fn === 'zoe_write_v2' && followUpOf(args) && !held) { held = true; await delayed; }
        return reply;
    };
    const first = await open(server, journal);
    let second: ReturnType<typeof createSupabaseDatabase> | null = null;
    try {
        for (let i = 0; i < 100 && !held; i++) await wait(5);
        expect(held).toBe(true);
        expect(server.get(LEDGER).codDollar).toBe(55);
        expect(journal.rows.has('operation_abcdefghijkl')).toBe(true);
        expect(first.recoveryState().recovering).toBe(true);
        first.close('reload');
        second = await open(server, journal);
        release();
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        expect(journal.rows.size).toBe(0);
        expect(server.get(LEDGER).codDollar).toBe(55);
        expect(landedWrites(server)).toBe(1);
    } finally { release(); first.close('test'); second?.close('test'); }
});

it('follow-up ចុះ server តែចម្លើយបាត់រហូតហួសពេលផ្ញើឡើងវិញ ➜ អានសៀវភៅលុយបញ្ជាក់ថាបូករួច · មិនប្រាប់ថា «មិនដឹង» · មិនបូកស្ទួន', async () => {
    const server = fakeServer(); const journal = makeJournal();
    journal.put(row()); server.set(LEDGER, foreign);
    const rpc = server.transport.rpc, clock = Date.now.bind(Date), unknown = vi.fn();
    let later = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => clock() + later);
    server.transport.rpc = async (fn, args) => {
        if (fn === 'zoe_now') return Date.now() as any;
        const reply = await rpc(fn, args);
        if (fn === 'zoe_write_v2' && followUpOf(args) && !later) { later = SB_OP_REPLAY_SAFE_MS + 60000; throw new SbNetworkError('ចម្លើយបាត់'); }
        return reply;
    };
    const db = await open(server, journal, true, unknown);
    try {
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        expect(later).toBeGreaterThan(0);
        expect({ rows: journal.rows.size, blocked: db.recoveryState().blocked, ledger: server.get(LEDGER).codDollar, sent: server.writes.length, unknown: unknown.mock.calls.length })
            .toEqual({ rows: 0, blocked: 0, ledger: 55, sent: 2, unknown: 0 });
    } finally { db.close('test'); }
});

it('session ដដែលចូលវិញមុន follow-up ចាស់បញ្ចប់ ➜ recovery ថ្មីមិនជាប់ owner ចាស់', async () => {
    const server = fakeServer(); const journal = makeJournal();
    journal.put(row()); server.set(LEDGER, foreign);
    const rpc = server.transport.rpc;
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    let releaseNext!: () => void;
    const delayedNext = new Promise<void>((resolve) => { releaseNext = resolve; });
    let held = false;
    let nextHeld = false;
    server.transport.rpc = async (fn, args) => {
        if (fn === 'zoe_write_v2' && followUpOf(args) && !held) {
            held = true; await delayed;
            throw new SbRpcError('session ended', '42501', 403, '');
        }
        const reply = await rpc(fn, args);
        if (fn === 'zoe_write_v2' && followUpOf(args)) { expect.soft(args.p_expected_tenant).toBe('t1'); nextHeld = true; await delayedNext; }
        return reply;
    };
    const db = await open(server, journal);
    try {
        for (let i = 0; i < 100 && !held; i++) await wait(5);
        expect(held).toBe(true);
        db.resetForSignOut(); db.setTenantTopic('zoe:t1'); db.setAuthed(true, 'scope');
        for (let i = 0; i < 100 && !db.isReady(); i++) await wait(5);
        expect(db.isReady()).toBe(true);
        release();
        for (let i = 0; i < 100 && !nextHeld; i++) await wait(5);
        expect(nextHeld).toBe(true);
        expect(db.recoveryState().recovering).toBe(true);
        expect((await db.discardPendingWrites()).count).toBe(0);
        expect(journal.rows.has('operation_abcdefghijkl')).toBe(true);
        releaseNext();
        db.goOnline();
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        expect(journal.rows.size).toBe(0);
        expect(server.get(LEDGER).codDollar).toBe(55);
        expect(db.recoveryState()).toMatchObject({ blocked: 0, recovering: false });
    } finally { release(); releaseNext(); db.close('test'); }
});

it.skipIf(!workerThreads.locks?.request).each(['relogin', 'close'] as const)('native lock %s: session ដដែលចូលវិញមុន follow-up ចាស់បញ្ចប់ ➜ recovery ថ្មីមិនជាប់ owner ចាស់', async (transition) => {
    // Native Web Locks (Node >=24.5), not a synchronous mock. Namespace each test.
    const prefix = randomUUID() + ':';
    const locks = workerThreads.locks;
    vi.stubGlobal('navigator', { onLine: true, locks: {
        request(name: string, options: any, callback?: any) {
            return typeof options === 'function' ? locks.request(prefix + name, options) : locks.request(prefix + name, options, callback);
        }
    } });
    const server = fakeServer(); const journal = makeJournal();
    journal.put(row()); server.set(LEDGER, foreign);
    const rpc = server.transport.rpc;
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => { release = resolve; });
    let releaseNext!: () => void;
    const delayedNext = new Promise<void>((resolve) => { releaseNext = resolve; });
    let held = false;
    let nextHeld = false;
    server.transport.rpc = async (fn, args) => {
        if (fn === 'zoe_write_v2' && followUpOf(args) && !held) {
            held = true; await delayed;
            throw new SbRpcError('session ended', '42501', 403, '');
        }
        const reply = await rpc(fn, args);
        if (fn === 'zoe_write_v2' && followUpOf(args)) { expect.soft(args.p_expected_tenant).toBe('t1'); nextHeld = true; await delayedNext; }
        return reply;
    };
    let db = await open(server, journal);
    try {
        for (let i = 0; i < 100 && !held; i++) await wait(5);
        expect(held).toBe(true);
        if (transition === 'close') { db.close('handoff'); db = await open(server, journal, false); }
        else { db.resetForSignOut(); db.setTenantTopic('zoe:t1'); db.setAuthed(true, 'scope'); }
        if (transition === 'relogin') {
            for (let i = 0; i < 100 && !db.isReady(); i++) await wait(5);
            expect(db.isReady()).toBe(true);
        }
        release();
        for (let i = 0; i < 100 && !nextHeld; i++) await wait(5);
        expect(nextHeld).toBe(true);
        expect(db.recoveryState().recovering).toBe(true);
        expect((await db.discardPendingWrites()).count).toBe(0);
        expect(journal.rows.has('operation_abcdefghijkl')).toBe(true);
        releaseNext();
        db.goOnline();
        for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
        expect(journal.rows.size).toBe(0);
        expect(server.get(LEDGER).codDollar).toBe(55);
        expect(db.recoveryState()).toMatchObject({ blocked: 0, recovering: false });
    } finally { release(); releaseNext(); db.close('test'); }
});
