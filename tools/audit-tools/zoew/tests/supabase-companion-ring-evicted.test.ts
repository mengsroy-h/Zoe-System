/**
 * ⛔ Supabase ៖ row journal CAS ledger ចាស់ (revenue-delta + companion ពីការស្កេន) ចុះលើ server រួច តែចម្លើយបាត់ ហើយ App បិទ ➜
 *    ឧបករណ៍ផ្សេងសរសេរថ្ងៃដដែល LEDGER_OP_RING_MAX (១២) ដង ➜ token របស់យើងធ្លាក់ចេញពី ring `ops` ➜ witness សម្រេចមិនបាន (null)។
 *    ច្បាប់ (companionDecision ក្នុង supabase-rtdb · ledgerJournalSuperseded) ៖ barcode `holds` + ring មាន seq ខ្ពស់ជាង token យើង ➜
 *    **រក្សា row** (recoveryState().blocked) មិនបូក COD លើកទី ២ (ដូច settleRow() របស់ Firebase) ·
 *    ring បរទេសមានតែ seq ទាបជាងយើង (ឧបករណ៍ផ្សេងសរសេរជាន់ ring) ➜ អនុវត្ត delta តាម intent ដូចដើម ·
 *    row `queued` មិន uncertain (មិនដែលផ្ញើ) ➜ អនុវត្តម្តង ទោះ ring ពេញ ·
 *    ring មាន seq ខ្ពស់ជាងយើងតិចជាង ១២ (ring មិនទាន់ពេញ ➜ token យើងមិនអាចធ្លាក់ចេញ ➜ CAS យើងមិនដែលចុះ) ➜ អនុវត្ត មិន HOLD។
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LEDGER_COMPANION_RULES, LEDGER_OP_RING_MAX, ledgerDeltaCompanion, ledgerDeltaIntent, ledgerJournalUpdate, ledgerJournalWitness } from '../../../../ZoeW/src/domain/ledger';
import { SbNetworkError, createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';

const DAY = '2026-10-14';
const LEDGER = 'zoew_daily_revenue_cod_dod/' + DAY;
const ITEM = 'zoew_scan_history_cod_dod/item1';
const CREATED_AT = 1760400000000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeServer() {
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
            if (fn !== 'zoe_write_v2') throw new SbNetworkError('unexpected ' + fn);
            return apply(args);
        },
        ping: async () => true,
        subscribe: () => () => {}
    };
    return { transport, writes, set: (k: string, v: any) => { seq++; docs.set(k, v); }, get: (k: string) => docOf(k) };
}

const makeJournal = () => {
    const rows = new Map<string, any>();
    return { rows, put: (row: any) => { rows.set(row.opId, structuredClone(row)); return true; },
        list: (scope: string, topic: string) => [...rows.values()].filter((x) => x.scope === scope && x.topic === topic),
        remove: (_scope: string, _topic: string, id: string) => rows.delete(id) };
};

const before = { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } };
// companion រាងស្កេន (ដូច scan-action សង់ ៖ តម្លៃថ្មី + createdAt · គ្មានតម្លៃចាស់)
const intent = { ...ledgerDeltaIntent('daily', DAY, 5, 0, 1, ledgerDeltaCompanion('item1', 'B1', 5, 0, undefined, undefined, CREATED_AT)), token: 'op_mine_token_1' };

/** journal ទុក CAS ledger (+5) ជា `sent` · uncertain ➜ server មាន `ledgerOnServer` + barcode B1 = 5 (holds) ➜ បើក session ថ្មីឲ្យ recovery រត់ */
async function recoverWith(ledgerOnServer: any, base: any = before, rowStage: any = { stage: 'sent', uncertain: true }) {
    const server = fakeServer(); const journal = makeJournal();
    server.set(LEDGER, ledgerOnServer);
    server.set(ITEM, { id: 'item1', phone: '012000111', scanDate: DAY, barcodes: [{ code: 'B1', cod: 5, dod: 0, isClosed: false, createdAt: CREATED_AT }] });
    journal.put({ v: 1, writeProtocol: 2, scope: 'scope', topic: 'zoe:t1', opId: 'operation_abcdefghijkl', ...rowStage,
        sentAfter: Date.now() - 1000, queuedAt: Date.now() - 1000, ops: [{ k: 'cas', p: LEDGER.split('/'), x: base, v: ledgerJournalUpdate(base, intent) }], intent });
    const db = createSupabaseDatabase(server.transport as any, { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {} } as any,
        { retryStepsMs: [5, 10, 600000], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: journal,
            ledgerCompanion: LEDGER_COMPANION_RULES } as any);
    db.setTenantTopic('zoe:t1');
    db.setAuthed(true, 'scope');
    db.onValue(db.ref(LEDGER), () => {});
    for (let i = 0; i < 200 && journal.rows.size; i++) await wait(5);
    for (let i = 0; i < 40; i++) await wait(5);
    const out = { ledger: server.get(LEDGER).codDollar, rows: journal.rows.size, blocked: db.recoveryState().blocked,
        ledgerWrites: server.writes.filter((w) => w.k === LEDGER && w.ok).length };
    db.close('test');
    return out;
}

beforeEach(() => { vi.restoreAllMocks(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('⛔ ស្កេនចុះរួច (ចម្លើយបាត់) · ការសរសេរក្រោយ ១២ ដងរុញ token ចេញពី ring · barcode holds ➜ រក្សា row (blocked) មិនបូក COD លើកទី ២', async () => {
    const landed = ledgerJournalUpdate(before, intent);
    expect(landed.codDollar).toBe(45);
    // ឧបករណ៍ផ្សេង ១២ ស្កេនថ្ងៃដដែល (+1 COD ម្តង · token ផ្ទាល់ខ្លួន) ក្រោយការសរសេររបស់យើង
    let record: any = landed;
    for (let i = 0; i < LEDGER_OP_RING_MAX; i++) {
        record = ledgerJournalUpdate(record, { kind: 'revenue-delta', bucket: 'daily', key: DAY, cod: 1, dod: 0, count: 1, token: 'op_other_dev_' + String(i).padStart(2, '0') });
    }
    expect(record.codDollar).toBe(57);
    expect(Object.keys(record.ops)).not.toContain('op_mine_token_1');
    expect(ledgerJournalWitness(record, before, intent), 'witness ខ្លួនឯងប្រាប់ថា ៖ សម្រេចមិនបាន').toBe(null);
    const out = await recoverWith(record);
    expect(out.ledger, 'recovery បូក COD ស្កេនពីរដង').toBe(57);
    expect(out.ledgerWrites, 'មិនត្រូវសរសេរ ledger ទេ').toBe(0);
    expect(out.rows, 'row journal ត្រូវនៅ (រង់ចាំការសម្រេច) មិនត្រូវលុប').toBe(1);
    expect(out.blocked, 'row ត្រូវរាប់ជា blocked').toBeGreaterThanOrEqual(1);
});

it('ទិសផ្ទុយ ៖ ring បរទេសមានតែ seq ទាបជាងយើង (ឧបករណ៍ផ្សេងសរសេរជាន់ ring · CAS conflict) · barcode holds ➜ អនុវត្ត delta តាម intent ម្តង', async () => {
    const foreign = { codDollar: 50, dodDollar: 0, totalCount: 3, op: 'op_other_dev', ops: { op_other_dev: 3 } };
    const out = await recoverWith(foreign);
    expect(out).toEqual({ ledger: 55, rows: 0, blocked: 0, ledgerWrites: 1 });
});

it('⛔ ring មិនទាន់ពេញ ៖ ledger គ្មាន ring (Supabase SQL ស្កេនសរសេរ inc) · CAS យើងមិនដែលចុះ · ការសរសេរក្រោយ ២ ដង ➜ អនុវត្ត delta មិន HOLD', async () => {
    const ringless = { codDollar: 40, dodDollar: 0, totalCount: 2 };
    let record: any = ringless;
    for (let i = 0; i < 2; i++) record = ledgerJournalUpdate(record, { kind: 'revenue-delta', bucket: 'daily', key: DAY, cod: -1, dod: 0, count: -1, token: 'op_other_dev_' + String(i).padStart(2, '0') });
    expect(Object.keys(record.ops).length, 'ring មានតែ ២ (មិនពេញ ១២) ➜ token យើងមិនដែលនៅទីនោះ').toBe(2);
    const out = await recoverWith(record, ringless);
    expect(out, 'HOLD ទូលាយពេក ៖ row ជាប់ blocked ហើយការបោះបង់បាត់ COD ស្កេន').toEqual({ ledger: 43, rows: 0, blocked: 0, ledgerWrites: 1 });
});

it('⛔ row `queued` មិន uncertain (មិនដែលផ្ញើ) · ការសរសេរក្រោយ ១៣ ដងពី base ដដែល · barcode holds ➜ អនុវត្តម្តង មិន HOLD', async () => {
    let record: any = before;
    for (let i = 0; i < LEDGER_OP_RING_MAX + 1; i++) record = ledgerJournalUpdate(record, { kind: 'revenue-delta', bucket: 'daily', key: DAY, cod: 1, dod: 0, count: 1, token: 'op_other_dev_' + String(i).padStart(2, '0') });
    expect(record.codDollar).toBe(53);
    expect(ledgerJournalWitness(record, before, intent)).toBe(null);
    const out = await recoverWith(record, before, { stage: 'queued', uncertain: false });
    expect(out, 'row មិនដែលផ្ញើត្រូវ HOLD ➜ ការបោះបង់បាត់ COD ស្កេន').toEqual({ ledger: 58, rows: 0, blocked: 0, ledgerWrites: 1 });
});
