/**
 * ⛔ Supabase ៖ journal សរសេរមិនចូល (localStorage ពេញ · setItem បោះ) មិនត្រូវធ្វើឲ្យ row ដែលប្រហែលចុះ server ក្លាយជា `queued` មិន uncertain ទេ ៖
 *    recovery ចាត់ `queued` មិន uncertain ថា «មិនដែលផ្ញើ» ហើយ apply delta companion (A662) ➜ បើវាចុះរួច = បូក COD ស្កេនពីរដង។
 *    (ក) ការសម្គាល់ uncertain បាត់ ➜ ការប៉ុនប៉ងបន្ទាប់ដែលមាន row មុន `sent` ត្រូវសរសេរ uncertain ពីដើម ·
 *    (ខ) ការសរសេរមុនផ្ញើធ្លាក់ពេលមាន row `queued` មុន ក្នុង runTransaction ➜ ដក row នោះចេញ (ឆ្លើយ not-applied ➜ runLedgerTransaction ផ្ញើ token ដដែលម្តងទៀតក្នុង row ថ្មី) ·
 *    (គ) recovery ពេលបើក App គ្មានអ្នក retry ➜ រក្សា row `queued` ទុក (blocked) ឲ្យជុំក្រោយផ្ញើ។
 */
import { expect, it } from 'vitest';
import { LEDGER_COMPANION_RULES, LEDGER_OP_RING_MAX, ledgerDeltaCompanion, ledgerDeltaIntent, ledgerJournalUpdate, ledgerJournalWitness } from '../../../../ZoeW/src/domain/ledger';
import { SbNetworkError, createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';

const DAY = '2026-10-14';
const LEDGER = 'zoew_daily_revenue_cod_dod/' + DAY;
const ITEM = 'zoew_scan_history_cod_dod/item1';
const CREATED_AT = 1760400000000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeServer() {
    let seq = 0;
    const docs = new Map();
    const writes = [];
    let mode = 'normal';
    const docOf = (k) => (docs.has(k) ? docs.get(k) : null);
    const rows = () => Array.from(docs.entries()).filter(([, v]) => v !== null).map(([k, v]) => ({ r: k.split('/')[0], k: k.split('/')[1], v, s: seq }));
    let writeCalls = 0;
    const transport = {
        rpc: async (fn, args) => {
            if (fn === 'zoe_pull') return { seq, more: false, reset: true, head: seq, tenant: 't1', now: Date.now(), rows: rows() };
            if (fn === 'zoe_now') return Date.now();
            if (fn !== 'zoe_write_v2') throw new SbNetworkError('unexpected ' + fn);
            writeCalls++;
            if (mode === 'lose-then-offline') {
                if (writeCalls === 1) {
                    const op = args.p_ops[0]; const k = op.p[0] + '/' + op.p[1];
                    if (JSON.stringify(op.x ?? null) === JSON.stringify(docOf(k))) { seq++; docs.set(k, op.v); writes.push({ k, ok: true }); }
                    throw new SbNetworkError('timeout'); // ចុះរួច ចម្លើយបាត់
                }
                throw new SbNetworkError('auth-unavailable', true); // មិនបានផ្ញើ (ប្រាកដ)
            }
            const op = args.p_ops[0]; const k = op.p[0] + '/' + op.p[1];
            if (JSON.stringify(op.x ?? null) !== JSON.stringify(docOf(k))) return { ok: false, conflict: true, now: Date.now(), value: docOf(k) };
            seq++; docs.set(k, op.v); writes.push({ k, ok: true });
            return { ok: true, seq, now: Date.now(), docs: [{ r: op.p[0], k: op.p[1], v: op.v, s: seq }] };
        },
        ping: async () => true,
        subscribe: () => () => {}
    };
    return { transport, writes, setMode: (m) => { mode = m; }, set: (k, v) => { seq++; docs.set(k, v); }, get: docOf };
}

it('(ក) ចុះរួច ចម្លើយបាត់ · ការសម្គាល់ uncertain សរសេរមិនចូល · ការប៉ុនប៉ងបន្ទាប់ unsent ➜ recovery មិនបូកលើកទី ២', async () => {
    const server = fakeServer();
    const rows = new Map();
    let failUncertainOnce = true;
    const journal = { rows,
        put: (row) => { if (row.uncertain === true && failUncertainOnce) { failUncertainOnce = false; return false; } rows.set(row.opId, structuredClone(row)); return true; },
        list: (s, t) => [...rows.values()].filter((x) => x.scope === s && x.topic === t).map((x) => structuredClone(x)),
        remove: (_s, _t, id) => rows.delete(id) };
    const before = { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } };
    server.set(LEDGER, before);
    server.set(ITEM, { id: 'item1', phone: '012000111', scanDate: DAY, barcodes: [{ code: 'B1', cod: 5, dod: 0, isClosed: false, createdAt: CREATED_AT }] });
    const intent = { ...ledgerDeltaIntent('daily', DAY, 5, 0, 1, ledgerDeltaCompanion('item1', 'B1', 5, 0, undefined, undefined, CREATED_AT)), token: 'op_mine_token_1' };
    const hooks = { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {} };
    const opts = { retryStepsMs: [5, 10, 20], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: journal, ledgerCompanion: LEDGER_COMPANION_RULES };
    const db1 = createSupabaseDatabase(server.transport as any, hooks as any, opts as any);
    db1.setTenantTopic('zoe:t1'); db1.setAuthed(true, 'scope'); db1.onValue(db1.ref(LEDGER), () => {});
    for (let i = 0; i < 40; i++) await wait(5);
    server.setMode('lose-then-offline');
    const updater: any = (cur) => ledgerJournalUpdate(cur, intent);
    updater.connectionIntent = intent;
    updater.txOutcomeWitness = (s, p) => ledgerJournalWitness(s, p, intent);
    const tx = db1.runTransaction(db1.ref(LEDGER), updater).catch((e) => e);
    for (let i = 0; i < 30; i++) await wait(5);
    const mid = [...rows.values()].map((r) => ({ stage: r.stage, uncertain: r.uncertain }));
    db1.close('crash');
    await tx;
    const afterCrash = [...rows.values()].map((r) => ({ stage: r.stage, uncertain: r.uncertain }));
    expect(server.get(LEDGER).codDollar).toBe(45); // ចុះម្តង
    expect(afterCrash, JSON.stringify({ mid, afterCrash })).toEqual([{ stage: 'sent', uncertain: true }]);
    // ឧបករណ៍ផ្សេងសរសេរ ១២ ដង
    let rec = server.get(LEDGER);
    for (let i = 0; i < LEDGER_OP_RING_MAX; i++) rec = ledgerJournalUpdate(rec, { kind: 'revenue-delta', bucket: 'daily', key: DAY, cod: 1, dod: 0, count: 1, token: 'op_other_dev_' + String(i).padStart(2, '0') });
    server.set(LEDGER, rec);
    server.setMode('normal');
    const db2 = createSupabaseDatabase(server.transport as any, hooks as any, opts as any);
    db2.setTenantTopic('zoe:t1'); db2.setAuthed(true, 'scope'); db2.onValue(db2.ref(LEDGER), () => {});
    for (let i = 0; i < 200 && rows.size; i++) await wait(5);
    for (let i = 0; i < 40; i++) await wait(5);
    const out = { mid, afterCrash, ledger: server.get(LEDGER).codDollar, rows: rows.size, blocked: db2.recoveryState().blocked };
    db2.close('t');
    expect(out.ledger, 'បូក COD ស្កេនពីរដង').toBe(57);
});

it('(ខ) row `queued` · ការសរសេរមុនផ្ញើធ្លាក់ · retry token ដដែលចុះ ➜ row ចាស់មិននៅសល់ឲ្យ recovery បូកលើកទី ២', async () => {
    let seq = 0; const docs = new Map(); let mode = 'normal';
    const docOf = (k) => (docs.has(k) ? docs.get(k) : null);
    const rowsOf = () => Array.from(docs.entries()).filter(([, v]) => v !== null).map(([k, v]) => ({ r: k.split('/')[0], k: k.split('/')[1], v, s: seq }));
    const transport = {
        rpc: async (fn, args) => {
            if (fn === 'zoe_pull') return { seq, more: false, reset: true, head: seq, tenant: 't1', now: Date.now(), rows: rowsOf() };
            if (fn === 'zoe_now') return Date.now();
            if (fn !== 'zoe_write_v2') throw new SbNetworkError('unexpected ' + fn);
            if (mode === 'offline') throw new SbNetworkError('auth-unavailable', true);
            const op = args.p_ops[0]; const k = op.p[0] + '/' + op.p[1];
            if (JSON.stringify(op.x ?? null) !== JSON.stringify(docOf(k))) return { ok: false, conflict: true, now: Date.now(), value: docOf(k) };
            seq++; docs.set(k, op.v);
            return { ok: true, seq, now: Date.now(), docs: [{ r: op.p[0], k: op.p[1], v: op.v, s: seq }] };
        }, ping: async () => true, subscribe: () => () => {} };
    const rows = new Map(); let failSentOverQueued = false;
    const journal = { rows,
        put: (row) => { const prev = rows.get(row.opId); if (failSentOverQueued && prev && prev.stage === 'queued' && row.stage === 'sent') { failSentOverQueued = false; return false; } rows.set(row.opId, structuredClone(row)); return true; },
        list: (s, t) => [...rows.values()].filter((x) => x.scope === s && x.topic === t).map((x) => structuredClone(x)),
        remove: (_s, _t, id) => rows.delete(id) };
    const before = { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } };
    seq++; docs.set(LEDGER, before);
    seq++; docs.set(ITEM, { id: 'item1', phone: '012000111', scanDate: DAY, barcodes: [{ code: 'B1', cod: 5, dod: 0, isClosed: false, createdAt: CREATED_AT }] });
    const intent = { ...ledgerDeltaIntent('daily', DAY, 5, 0, 1, ledgerDeltaCompanion('item1', 'B1', 5, 0, undefined, undefined, CREATED_AT)), token: 'op_mine_token_1' };
    const hooks = { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {} };
    const opts = { retryStepsMs: [5, 10, 20], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: journal, ledgerCompanion: LEDGER_COMPANION_RULES };
    const mk = () => { const u: any = (cur) => ledgerJournalUpdate(cur, intent); u.connectionIntent = intent; u.txOutcomeWitness = (s, p) => ledgerJournalWitness(s, p, intent); return u; };
    const db1 = createSupabaseDatabase(transport as any, hooks as any, opts as any);
    db1.setTenantTopic('zoe:t1'); db1.setAuthed(true, 'scope'); db1.onValue(db1.ref(LEDGER), () => {});
    for (let i = 0; i < 40; i++) await wait(5);
    mode = 'offline'; failSentOverQueued = true;
    const tx1 = db1.runTransaction(db1.ref(LEDGER), mk()).then(() => 'resolved', (e) => e.txOutcome + ':' + e.message);
    setTimeout(() => { mode = 'normal'; }, 3);
    await tx1;
    // runLedgerTransaction ផ្ញើ not-applied ម្តងទៀតដោយ token ដដែល
    await db1.runTransaction(db1.ref(LEDGER), mk()).then((r) => r.committed, (e) => e.txOutcome + ':' + e.message);
    expect(docOf(LEDGER).codDollar).toBe(45);
    db1.close('crash');
    let rec = docOf(LEDGER);
    for (let i = 0; i < LEDGER_OP_RING_MAX; i++) rec = ledgerJournalUpdate(rec, { kind: 'revenue-delta', bucket: 'daily', key: DAY, cod: 1, dod: 0, count: 1, token: 'op_other_dev_' + String(i).padStart(2, '0') });
    seq++; docs.set(LEDGER, rec);
    const db2 = createSupabaseDatabase(transport as any, hooks as any, opts as any);
    db2.setTenantTopic('zoe:t1'); db2.setAuthed(true, 'scope'); db2.onValue(db2.ref(LEDGER), () => {});
    for (let i = 0; i < 200 && rows.size; i++) await wait(5);
    for (let i = 0; i < 40; i++) await wait(5);
    db2.close('t');
    expect(docOf(LEDGER).codDollar, 'បូក COD ស្កេនពីរដង').toBe(57);
});

it('(គ) recovery ពេលបើក App ៖ row `queued` (មិនដែលផ្ញើ) · ការសរសេរមុនផ្ញើធ្លាក់ ➜ មិនដក row ចោល (គ្មានអ្នក retry) ➜ ការដក -5 មិនបាត់', async () => {
    let seq = 0; const docs = new Map(); let mode = 'normal';
    const docOf = (k) => (docs.has(k) ? docs.get(k) : null);
    const rowsOf = () => Array.from(docs.entries()).filter(([, v]) => v !== null).map(([k, v]) => ({ r: k.split('/')[0], k: k.split('/')[1], v, s: seq }));
    const transport = {
        rpc: async (fn, args) => {
            if (fn === 'zoe_pull') return { seq, more: false, reset: true, head: seq, tenant: 't1', now: Date.now(), rows: rowsOf() };
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_read') return { docs: [] };
            if (fn !== 'zoe_write_v2') throw new SbNetworkError('unexpected ' + fn);
            if (mode === 'offline') throw new SbNetworkError('auth-unavailable', true);
            const op = args.p_ops[0]; const k = op.p[0] + '/' + op.p[1];
            if (JSON.stringify(op.x ?? null) !== JSON.stringify(docOf(k))) return { ok: false, conflict: true, now: Date.now(), value: docOf(k) };
            seq++; docs.set(k, op.v);
            return { ok: true, seq, now: Date.now(), docs: [{ r: op.p[0], k: op.p[1], v: op.v, s: seq }] };
        }, ping: async () => true, subscribe: () => () => {} };
    const rows = new Map(); let failSentOverQueued = false;
    const journal = { rows,
        put: (row) => { const prev = rows.get(row.opId); if (failSentOverQueued && prev && prev.stage === 'queued' && row.stage === 'sent') { failSentOverQueued = false; return false; } rows.set(row.opId, structuredClone(row)); return true; },
        list: (s, t) => [...rows.values()].filter((x) => x.scope === s && x.topic === t).map((x) => structuredClone(x)),
        remove: (_s, _t, id) => rows.delete(id) };
    seq++; docs.set(LEDGER, { codDollar: 40, dodDollar: 0, totalCount: 2, op: 'op_prior_day', ops: { op_prior_day: 3 } });
    const intent = { ...ledgerDeltaIntent('daily', DAY, -5, 0, -1), token: 'op_deduct_token_1' };
    const hooks = { onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {} };
    const opts = { retryStepsMs: [5, 10, 20], pollFallbackMs: 600000, rpcTimeoutMs: 1000, writeJournal: journal, ledgerCompanion: LEDGER_COMPANION_RULES };
    const u: any = (cur) => ledgerJournalUpdate(cur, intent); u.connectionIntent = intent; u.txOutcomeWitness = (s, p) => ledgerJournalWitness(s, p, intent);
    const db1 = createSupabaseDatabase(transport as any, hooks as any, opts as any);
    db1.setTenantTopic('zoe:t1'); db1.setAuthed(true, 'scope'); db1.onValue(db1.ref(LEDGER), () => {});
    for (let i = 0; i < 40; i++) await wait(5);
    mode = 'offline';
    const tx = db1.runTransaction(db1.ref(LEDGER), u).catch((e) => e);
    for (let i = 0; i < 20; i++) await wait(5);
    db1.close('crash'); await Promise.race([tx, wait(200)]);
    expect([...rows.values()].map((r) => r.stage)).toEqual(['queued']);
    expect(docOf(LEDGER).codDollar).toBe(40);
    mode = 'normal'; failSentOverQueued = true;
    const db2 = createSupabaseDatabase(transport as any, hooks as any, opts as any);
    db2.setTenantTopic('zoe:t1'); db2.setAuthed(true, 'scope'); db2.onValue(db2.ref(LEDGER), () => {});
    for (let i = 0; i < 80; i++) await wait(5);
    const after2 = { rows: rows.size, blocked: db2.recoveryState().blocked, cod: docOf(LEDGER).codDollar };
    db2.close('reload');
    const db3 = createSupabaseDatabase(transport as any, hooks as any, opts as any);
    db3.setTenantTopic('zoe:t1'); db3.setAuthed(true, 'scope'); db3.onValue(db3.ref(LEDGER), () => {});
    for (let i = 0; i < 80; i++) await wait(5);
    const after3 = { rows: rows.size, blocked: db3.recoveryState().blocked, cod: docOf(LEDGER).codDollar };
    db3.close('t');
    expect(after2.rows > 0 || after2.blocked > 0 || after2.cod === 35, JSON.stringify(after2)).toBe(true);
    expect(after3.cod, JSON.stringify({ after2, after3 })).toBe(35);
});
