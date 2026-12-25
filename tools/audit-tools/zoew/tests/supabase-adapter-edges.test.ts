import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SB_OP_REPLAY_SAFE_MS, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';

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

function open(answers: Record<string, (args: any) => any>, doc: () => any, extra: any = {}, more: any = {}) {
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
    } as any, { ...hooks(), ...more } as any, { retryStepsMs: [5], pollFallbackMs: 86400000, ...extra } as any);
    db.setTenantTopic('zoe:A');
    db.setAuthed(true, 'project|user');
    return { db, calls, push: (payload: any) => push(payload), sent: () => calls.filter((fn) => fn === 'zoe_write_v2').length };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it.each([['បានជោគជ័យ', true], ['ត្រូវបដិសេធ', false]])('ឧបករណ៍ផ្សេងប្តូរទិន្នន័យពេលការសរសេរយឺតកំពុងរត់ ➜ ទាញវាភ្លាមដែលការសរសេរចប់ (%s)', async (_name, accepted) => {
    vi.useFakeTimers();
    let value = 4000, finish!: () => void;
    const { db, push } = open({ zoe_write_v2: () => new Promise((resolve, reject) => {
        finish = () => accepted ? resolve({ ok: true, docs: [], now: Date.now() }) : reject(new SbRpcError('forbidden', '42501', 403, ''));
    }) }, () => value);
    try {
        const seen: any[] = [];
        db.onValue(db.ref(RATE), (snap: any) => { seen.push(snap.val()); });
        await turn();
        expect(seen).toEqual([4000]);
        const saved = db.set(db.ref('zoew_settings/shop_name'), 'ហាង').then(() => true, () => false);
        await turn();
        value = 4100;
        push({ seq: 2 });
        await vi.advanceTimersByTimeAsync(60000);
        expect(seen, 'រង់ចាំការសរសេររបស់ខ្លួន').toEqual([4000]);
        finish();
        expect(await saved).toBe(accepted);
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
        ['វិក្កយបត្រដោះសោ', { 'zoew_registry_releases/r1': { id: 'r1' }, 'zoew_settings/note': 'x' }],
        ['សញ្ញា «លុបអចិន្ត្រៃយ៍» លើធុងសំរាម', { 'zoew_trash_consumptions/t1': { kind: 'purge' } }]
    ])('%s គ្មានភស្តុតាងលុប ➜ បដិសេធមុនផ្ញើ', async (_name, values) => {
        expect(await update(values)).toEqual({ outcome: ['WRITE_RECOVERY_PENDING', 'not-applied'], sent: 0, rows: 0 });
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

it('សោនៃកញ្ចប់តែមួយត្រូវបានសរសេរពីរដង ➜ ផ្ញើតាមលំដាប់បញ្ជា ទោះការសរសេរក្រោយមានអាទិភាពខ្ពស់ជាង', async () => {
    const order: string[] = [];
    let release!: () => void;
    const { db } = open({ zoe_write_v2: (args: any) => {
        order.push(args.p_ops.map((op: any) => op.p.join('/') + '=' + JSON.stringify(op.v)).join(' '));
        const answer = { ok: true, docs: [], now: Date.now() };
        return order.length === 1 ? new Promise((resolve) => { release = () => resolve(answer); }) : answer;
    } }, () => 1);
    try {
        await turn();
        const saved = [db.set(db.ref('zoew_settings/shop_name'), 'ហាង')];
        await turn();
        saved.push(db.set(db.ref('zoew_barcode_registry/B1'), 1));
        saved.push(db.update(db.ref('/'), { 'zoew_barcode_registry/B1': 2, 'zoew_settings/exchange_rate': 4100 }));
        saved.push(db.update(db.ref('/'), { 'zoew_barcode_registry/B2': 9, 'zoew_settings/note': 'x' }));
        await turn();
        expect(order, 'ការសរសេរដំបូងមិនទាន់ចប់').toHaveLength(1);
        release();
        await Promise.all(saved);
        expect(order.slice(1), 'កញ្ចប់ផ្សេងដែលអាទិភាពខ្ពស់ទៅមុន · B1 រក្សាលំដាប់').toEqual([
            'zoew_barcode_registry/B2=9 zoew_settings/note="x"', 'zoew_barcode_registry/B1=1', 'zoew_barcode_registry/B1=2 zoew_settings/exchange_rate=4100']);
    } finally { db.close('test'); }
});

it('ចាកចេញពេលការសរសេរព្យួរ ➜ អ្វីដែលរង់ចាំវេនត្រូវបដិសេធ ហើយអ្នកប្រើបន្ទាប់សរសេរបានភ្លាម', async () => {
    const sent: string[] = [];
    const { db } = open({ zoe_write_v2: (args: any) => { sent.push(args.p_ops[0].v); return sent.length === 1 ? new Promise(() => {}) : { ok: true, docs: [], now: Date.now() }; } }, () => 1);
    const watch = (work: Promise<any>) => { const box = { state: 'រង់ចាំ' }; work.then(() => { box.state = 'បាន'; }, () => { box.state = 'បដិសេធ'; }); return box; };
    try {
        await turn();
        watch(db.set(db.ref('zoew_settings/shop_name'), 'ដំបូង'));
        await turn();
        const queued = watch(db.set(db.ref('zoew_settings/note'), 'រង់ចាំវេន'));
        await turn();
        expect({ sent, queued: queued.state }).toEqual({ sent: ['ដំបូង'], queued: 'រង់ចាំ' });
        db.resetForSignOut();
        db.setTenantTopic('zoe:A');
        db.setAuthed(true, 'project|other');
        await turn();
        const next = watch(db.set(db.ref('zoew_settings/phone'), 'អ្នកប្រើថ្មី'));
        await vi.waitFor(async () => { await turn(); expect([queued.state, next.state]).toEqual(['បដិសេធ', 'បាន']); });
        expect(sent).toEqual(['ដំបូង', 'អ្នកប្រើថ្មី']);
    } finally { db.close('test'); }
});

it('បិទហាងពេលកំពុងអាន server ម្តងទៀតក្រោយចម្លើយបាត់ ➜ លទ្ធផល «មិនដឹង» ភ្លាម មិនព្យួរ', async () => {
    vi.useFakeTimers();
    let wrote = 0, reread = 0;
    const { db } = open({
        zoe_write_v2: () => { wrote++; throw new SbNetworkError('rpc timed out'); },
        zoe_pull: () => { if (wrote) { reread++; return new Promise(() => {}); } return { seq: 1, more: false, reset: true, tenant: 'A', now: Date.now(), rows: [] }; }
    }, () => 1);
    await turn();
    const outcome = vi.fn();
    db.runTransaction(db.ref(RATE), () => 5).then(() => outcome('committed'), (e: any) => outcome(e.txOutcome));
    await turn();
    vi.setSystemTime(Date.now() + SB_OP_REPLAY_SAFE_MS + 60000);
    await vi.advanceTimersByTimeAsync(200);
    await turn();
    expect({ wrote, reread, settled: outcome.mock.calls }).toEqual({ wrote: 1, reread: 1, settled: [] });
    db.close('test');
    await vi.advanceTimersByTimeAsync(1000);
    expect(outcome.mock.calls).toEqual([['unknown']]);
});

it('ផ្លូវឫស និង `.info` ៖ សរសេរមិនបាន (គ្មានអ្វីចេញពីឧបករណ៍)', async () => {
    const { db, sent } = open({}, () => 1);
    try {
        await turn();
        for (const write of [() => db.set(db.ref('/'), null), () => db.set(db.ref('.info/connected'), true),
            () => db.update(db.ref('.info'), { connected: true }), () => db.runTransaction(db.ref('/'), () => ({}))]) expect(write).toThrow(/root|read-only/);
        await turn();
        expect(sent()).toBe(0);
    } finally { db.close('test'); }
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

it('សិទ្ធិសរសេររបស់វគ្គចប់ពេលកំពុងគណនាតម្លៃថ្មី ➜ មិនផ្ញើ ហើយប្រាប់ច្បាស់ថា «មិនបានរក្សាទុក» (មិនមែន «មិនដឹង»)', async () => {
    let allowed = true;
    const { db, sent } = open({}, () => 1, {}, { writeSessionWitness: () => () => allowed });
    try {
        await turn();
        const outcome = db.runTransaction(db.ref(RATE), (current: number) => { allowed = false; return current + 1; }).then(() => 'រក្សាទុក', (e: any) => [e?.code, e?.txOutcome, e?.noRetry]);
        expect([await outcome, sent()]).toEqual([['PERMISSION_DENIED', 'not-applied', true], 0]);
    } finally { db.close('test'); }
});

/** A940 · `val()` ផ្តល់ array មានរន្ធ ពេល Barcode ខ្វះលេខលំដាប់កណ្តាល ({0, 2}) ដូច Firebase ➜ App សរសេរជួរនោះត្រឡប់ទៅវិញ (ឧ. «ស្តារ»)
 *  ត្រូវបានទទួល ⛔ មុន ៖ adapter បោះ `Invalid key "undefined"` មុនផ្ញើ ខណៈ SDK Firebase រំលងរន្ធ។ */
it('⛔ ជួរដែលខ្វះលេខលំដាប់ Barcode ➜ អាន រួចសរសេរត្រឡប់បាន (transaction · set · update) ហើយលេខលំដាប់នៅដដែល', async () => {
    const sent: any[] = [];
    let row: any = { id: 'r1', barcodes: { 0: { code: 'A' }, 2: { code: 'C' } } };
    let seq = 1;
    const db: any = createSupabaseDatabase({ subscribe: () => () => {}, ping: async () => true, rpc: async (fn: string, args: any) => {
        if (fn === 'zoe_now') return Date.now();
        if (fn === 'zoe_write_v2') {
            sent.push(structuredClone(args.p_ops[0].v));
            row = args.p_ops[0].v; seq++;
            return { ok: true, seq, docs: [{ r: 'zoew_recently_deleted_cod_dod', k: 'r1', v: row, s: seq }], now: Date.now() };
        }
        return { seq, more: false, reset: true, head: seq, tenant: 'A', now: Date.now(), rows: [{ r: 'zoew_recently_deleted_cod_dod', k: 'r1', v: row, s: seq }] };
    } } as any, hooks() as any, { retryStepsMs: [5], pollFallbackMs: 86400000 } as any);
    db.setTenantTopic('zoe:A'); db.setAuthed(true, 'project|user');
    try {
        await vi.waitFor(() => expect(db.isReady()).toBe(true));
        const ref = db.ref('zoew_recently_deleted_cod_dod/r1');
        const claimed = await db.runTransaction(ref, (current: any) => { expect(Object.keys(current.barcodes)).toEqual(['0', '2']); current.restoreClaim = { token: 't' }; return current; });
        expect(claimed.committed).toBe(true);
        const list: any[] = [{ code: 'A' }]; list[2] = { code: 'C' };
        await db.set(ref, { id: 'r1', barcodes: list });
        await db.update(db.ref('zoew_recently_deleted_cod_dod'), { r1: { id: 'r1', barcodes: list } });
        expect(sent.map((value) => JSON.stringify(value.barcodes))).toEqual(Array(3).fill('{"0":{"code":"A"},"2":{"code":"C"}}'));
        expect(() => db.set(ref, { barcodes: [{ code: 'A' }, undefined] })).toThrow(/undefined in property/);
        expect(sent.length).toBe(3);
    } finally { db.close('test'); }
});
