import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SB_OP_REPLAY_SAFE_MS, SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';

/** គែមរបស់ adapter Supabase ដែលគ្មានតេស្តណាចាប់ពេលកូដត្រូវដកចេញ ៖ ការទាញថ្មីក្រោយការសរសេរយឺត · ចម្លើយបាត់ហួសពេល · CAS ទាស់ · ការឈប់ស្តាប់ · ការលុបធុងសំរាមគ្មានភស្តុតាង · សំណើលុបដែលផ្ញើមិនដល់។ */
const turn = async () => { for (let i = 0; i < 120; i++) await Promise.resolve(); };
const hooks = () => ({ onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() });
const makeJournal = () => {
    const rows = new Map<string, any>();
    return { rows, put: (row: any) => { rows.set(row.opId, structuredClone(row)); return true; },
        list: (scope: string, topic: string) => [...rows.values()].filter((x) => x.scope === scope && x.topic === topic),
        remove: (_scope: string, _topic: string, id: string) => rows.delete(id) };
};
const RATE = 'zoew_settings/exchange_rate';

function open(answers: Record<string, (args: any) => any>, doc: () => any, extra: any = {}) {
    let push!: (payload: any) => void;
    let seq = 1, last = JSON.stringify(doc());
    const calls: string[] = [];
    const db: any = createSupabaseDatabase({
        subscribe: (_topic: string, message: any, status: any) => { push = message; status('SUBSCRIBED'); return () => {}; }, ping: async () => true,
        rpc: async (fn: string, args: any) => {
            calls.push(fn);
            if (answers[fn]) return answers[fn](args);
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_write_v2') return { ok: true, docs: [], now: Date.now() };
            const now = JSON.stringify(doc());
            if (now !== last) { last = now; seq++; }
            return { seq, more: false, reset: true, tenant: 'A', now: Date.now(), rows: [{ r: 'zoew_settings', k: 'exchange_rate', v: doc(), s: seq }] };
        }
    } as any, hooks() as any, { retryStepsMs: [5], pollFallbackMs: 86400000, ...extra } as any);
    db.setTenantTopic('zoe:A');
    db.setAuthed(true, 'project|user');
    return { db, calls, push: (payload: any) => push(payload), sent: () => calls.filter((fn) => fn === 'zoe_write_v2').length };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('ឧបករណ៍ផ្សេងប្តូរទិន្នន័យពេលការសរសេរយឺតកំពុងរត់ ➜ ទាញវាភ្លាមដែលការសរសេរចប់', async () => {
    vi.useFakeTimers();
    let value = 4000, finish!: () => void;
    const { db, push } = open({ zoe_write_v2: () => new Promise((resolve) => { finish = () => resolve({ ok: true, docs: [], now: Date.now() }); }) }, () => value);
    try {
        const seen: any[] = [];
        db.onValue(db.ref(RATE), (snap: any) => { seen.push(snap.val()); });
        await turn();
        expect(seen).toEqual([4000]);
        const saved = db.set(db.ref('zoew_settings/shop_name'), 'ហាង');
        await turn();
        value = 4100;
        push({ seq: 2 });
        await vi.advanceTimersByTimeAsync(60000);
        expect(seen, 'រង់ចាំការសរសេររបស់ខ្លួន').toEqual([4000]);
        finish();
        await saved;
        await turn();
        expect(seen).toEqual([4000, 4100]);
    } finally { db.close('test'); }
});

it('ចម្លើយបាត់ហួសពេលផ្ញើឡើងវិញ ហើយ server សរសេរយឺត ➜ អាន server ម្តងទៀតមុនសម្រេចថាលុយបានបូកឬអត់', async () => {
    vi.useFakeTimers();
    let value = 1, wrote = 0;
    const { db, sent } = open({
        zoe_write_v2: () => { wrote++; throw new SbNetworkError('rpc timed out'); },
        zoe_now: () => { if (wrote) value = 2; return Date.now(); }
    }, () => value);
    try {
        await turn();
        const updater: any = (current: number) => current + 1;
        updater.txOutcomeWitness = (current: number) => current === 2 ? 'applied' : 'not-applied';
        const outcome = db.runTransaction(db.ref(RATE), updater).then((r: any) => [r.committed, r.txOutcome], (e: any) => ['rejected', e.txOutcome]);
        await turn();
        expect(wrote).toBe(1);
        vi.setSystemTime(Date.now() + SB_OP_REPLAY_SAFE_MS + 60000);
        await vi.advanceTimersByTimeAsync(200);
        await turn();
        expect(await outcome).toEqual([true, 'applied']);
        expect(sent()).toBe(1);
    } finally { db.close('test'); }
});

it('CAS ទាស់ ហើយប្រតិបត្តិការឈប់ ➜ ទិដ្ឋភាពទាញតម្លៃរបស់ឧបករណ៍ផ្សេងភ្លាម មិនរង់ចាំវដ្ត', async () => {
    let value = 4000;
    const { db } = open({ zoe_write_v2: () => ({ ok: false, conflict: true, now: Date.now(), value }) }, () => value);
    try {
        const seen: any[] = [];
        db.onValue(db.ref(RATE), (snap: any) => { seen.push(snap.val()); });
        await turn();
        value = 4200;
        const result = await db.runTransaction(db.ref(RATE), (current: number) => current === 4000 ? 4001 : undefined);
        await turn();
        expect(result.committed).toBe(false);
        expect(seen.at(-1)).toBe(4200);
    } finally { db.close('test'); }
});

it('ឈប់ស្តាប់ `.info` ➜ មិនហៅម្តងទៀត · អ្នកស្តាប់ផ្សេងនៅដដែល', async () => {
    const { db } = open({}, () => 1);
    try {
        const first = vi.fn(), second = vi.fn(), offset = vi.fn();
        const stop = db.onValue(db.ref('.info/connected'), (snap: any) => first(snap.val()));
        db.onValue(db.ref('.info/connected'), (snap: any) => second(snap.val()));
        db.onValue(db.ref('.info/serverTimeOffset'), offset);
        await turn();
        expect(first).toHaveBeenLastCalledWith(true);
        expect(second).toHaveBeenLastCalledWith(true);
        stop();
        const calls = first.mock.calls.length;
        db.goOffline();
        await turn();
        expect(second).toHaveBeenLastCalledWith(false);
        expect(first.mock.calls.length).toBe(calls);
        db.off(db.ref('.info/connected'));
        const after = second.mock.calls.length;
        db.goOnline();
        await turn();
        expect(second.mock.calls.length).toBe(after);
        const late = vi.fn();
        db.onValue(db.ref('.info/connected'), (snap: any) => late(snap.val()));
        await turn();
        expect(late).toHaveBeenLastCalledWith(true);
    } finally { db.close('test'); }
});

describe('ការលុបធុងសំរាម និងសោ Barcode ក្នុងការសរសេរតែមួយ', () => {
    const update = async (values: Record<string, any>) => {
        const journal = makeJournal();
        const { db, sent } = open({}, () => 1, { writeJournal: journal });
        try {
            await turn();
            const outcome = await Promise.resolve().then(() => db.update(db.ref('/'), values)).then(() => 'sent', (e: any) => [e.code, e.txOutcome]);
            return { outcome, sent: sent(), rows: journal.rows.size };
        } finally { db.close('test'); }
    };
    it('គ្មានភស្តុតាងលុប ➜ បដិសេធមុនផ្ញើ · គ្មានអ្វីនៅក្នុងជួរ', async () => {
        expect(await update({ 'zoew_recently_deleted_cod_dod/t1': null, 'zoew_barcode_registry/B1': null }))
            .toEqual({ outcome: ['WRITE_RECOVERY_PENDING', 'not-applied'], sent: 0, rows: 0 });
    });
    it.each([
        ['ធុងសំរាមតែឯង', { 'zoew_recently_deleted_cod_dod/t1': null }],
        ['សោតែឯង', { 'zoew_barcode_registry/B1': null }],
        ['ធុងសំរាម + សោដែលកក់', { 'zoew_recently_deleted_cod_dod/t1': null, 'zoew_barcode_registry/B1': 5 }],
        ['ដាក់ចូលធុងសំរាម + ដោះសោ', { 'zoew_recently_deleted_cod_dod/t1': { id: 't1' }, 'zoew_barcode_registry/B1': null }]
    ])('ទិសផ្ទុយ ៖ %s ➜ ផ្ញើធម្មតា', async (_name, values) => {
        expect(await update(values)).toEqual({ outcome: 'sent', sent: 1, rows: 0 });
    });
});

it.each([
    ['មិនបានចេញពីឧបករណ៍ ➜ ត្រឡប់ទៅជួរដើម (អាយុមិនរាប់)', true, { stage: 'purge-queued', sentAfter: 0 }],
    ['ចម្លើយបាត់ ➜ កត់ថាមិនទាន់ដឹង', false, { stage: 'sent', uncertain: true }]
])('សំណើលុបអចិន្ត្រៃយ៍ ៖ %s', async (_name, unsent, expected) => {
    const journal = makeJournal();
    const hash = 'a'.repeat(64);
    const receipt = { id: 'rel1', releasedBy: 'user', scope: 'project#A', generation: 1, deletedAt: 5, rowBirth: 1, rowCount: 1 };
    const registryPurge = { intent: (ops: any[]) => ops.some((o) => o.p[0] === 'zoew_registry_releases') ? { sourceId: 'src1', receipts: [receipt] } : null, hash: async () => hash, rowOps: (ops: any[]) => ops };
    const row = (opId: string, scope: string) => ({ v: 1, writeProtocol: 3, scope, topic: 'zoe:A', opId, stage: 'purge-queued', awaitingRecovery: false, sentAfter: 0, queuedAt: Date.now(), purgeHash: hash,
        ops: [{ k: 'set', p: ['zoew_registry_releases', 'rel1'], v: { x: 1 } }] });
    journal.put(row('purge_row_000000000001', 'project|user'));
    const context = { v: 1, tenant: 'A', actorUid: 'user', hash, sourceId: 'src1', generation: 1, deletedAt: 5, rowBirth: 1, rowCount: 1 };
    const { db, calls } = open({
        zoe_purge_status_v1: (args: any) => ({ ok: true, seq: 1, now: Date.now(), docs: [], purge: { ...context, opId: args.p_op_id, outcome: 'unknown', proof: 'none' } }),
        zoe_purge_execute_v1: () => { throw new SbNetworkError('rpc failed', unsent); }
    }, () => 1, { writeJournal: journal, registryPurge, retryStepsMs: [86400000] });
    try {
        await turn(); await turn();
        expect(calls.filter((fn) => fn === 'zoe_purge_execute_v1')).toHaveLength(1);
        expect(journal.rows.get('purge_row_000000000001')).toMatchObject(expected);
        expect(journal.rows.get('purge_row_000000000001').uncertain === true).toBe(!unsent);
    } finally { db.close('test'); }
});
