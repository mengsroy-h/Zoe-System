import { webcrypto } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as purgeProof from '../../../../ZoeW/src/domain/registry-purge-proof';
import { createSupabaseDatabase, SB_PURGE_REFUSAL_PROOFS, SbNetworkError, SbRpcError, sbPurgeRefusalProvesUnsent } from '../../../../ZoeW/src/services/supabase-rtdb';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';

const url = 'https://purge-race.supabase.co';
const scope = url + '|user';
const topic = 'zoe:A';
const helpers = { intent: (ops: any) => (purgeProof as any).boundedRegistryPurgeIntent(ops),
    hash: (ops: any) => (purgeProof as any).registryPurgeBindingHash(ops) };
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const turn = async () => { for (let i = 0; i < 120; i++) await Promise.resolve(); };
const operations = (count = 2) => {
    const entries: any[] = [{ k: 'set', p: ['zoew_recently_deleted_cod_dod', 'trash1'], v: null },
        { k: 'set', p: ['zoew_trash_consumptions', 'trash1'], v: { v: 1, sourceId: 'trash1', generation: 2,
            kind: 'purge', actorUid: 'user', scope: url + '#A', deletedAt: 2000, rowBirth: 900 } }];
    for (let i = 0; i < count; i++) {
        const code = 'RACE' + i;
        const id = 'scan_' + (i + 1).toString(16).padStart(32, '0');
        entries.push({ k: 'set', p: ['zoew_registry_releases', id], v: { v: 2, id, kind: 'scan', actorUid: 'scanner',
            releasedBy: 'user', scope: url + '#A', code, registryKey: code, birth: 1000 + i, trashId: 'trash1',
            slot: String(i), deletedAt: 2000, rowBirth: 900, rowCount: count, generation: 2 } },
        { k: 'set', p: ['zoew_barcode_registry', code], v: null });
    }
    return entries;
};
const patch = (ops: any[]) => Object.fromEntries(ops.map(op => [op.p.join('/'), copy(op.v)]));
const binding = async (ops: any[], opId: string, outcome: string, proof: string) => {
    const intent = helpers.intent(ops), first = intent.receipts[0];
    return { v: 1, outcome, tenant: 'A', actorUid: 'user', opId, hash: await helpers.hash(ops), sourceId: intent.sourceId,
        generation: first.generation, deletedAt: first.deletedAt, rowBirth: first.rowBirth, rowCount: first.rowCount, proof };
};
const sourceConflict = () => new SbRpcError('purge-source-conflict', 'PT409', 409, '');
const open = async (options: any = {}) => {
    const calls: string[] = [], journal = options.journal || createLocalWriteJournal();
    const hooks = { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn(), onWriteRecovery: vi.fn() };
    const transport = { subscribe: () => () => {}, rpc: async (fn: string, args: any) => {
        calls.push(fn);
        if (options.rpc) { const custom = await options.rpc(fn, args); if (custom !== undefined) return custom; }
        if (fn === 'zoe_now') return Date.now();
        if (fn === 'zoe_write_v2') return { ok: true, seq: 1, docs: [], now: Date.now() };
        if (fn === 'zoe_purge_status_v1') return { ok: true, seq: 1, docs: [], now: Date.now(), purge: await binding(args.p_ops, args.p_op_id, 'unknown', 'none') };
        if (fn === 'zoe_purge_execute_v1') return { ok: true, seq: 1, docs: [], now: Date.now(), purge: await binding(args.p_ops, args.p_op_id, 'applied', 'operation') };
        if (fn === 'zoe_read') return { docs: [], now: Date.now() };
        return { seq: 1, more: false, reset: true, tenant: 'A', now: Date.now(), rows: [] };
    } };
    const db = createSupabaseDatabase(transport as any, hooks as any, { writeJournal: journal, registryPurge: helpers, retryStepsMs: [1], pollFallbackMs: 600000 });
    db.setTenantTopic(topic); db.setAuthed(true, scope); await turn();
    return { db, calls, journal, hooks };
};
const settled = (db: any) => vi.waitFor(() => { expect(db.isReady()).toBe(true); expect(db.recoveryState().recovering).toBe(false); }, { timeout: 3000, interval: 5 });
const verdictOf = (p: Promise<any>) => p.then(() => 'sent', (e: any) => e.code || e.message);

beforeEach(() => { localStorage.clear(); vi.stubGlobal('crypto', webcrypto); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Sentry JAVASCRIPT-REACT-1N ៖ ឧបករណ៍ ២ លុបធុងសំរាមចាស់ដដែលព្រមគ្នា ➜ purge-source-conflict ជា not-applied មិនមែន unknown', () => {
    it('ការផ្ញើលើកដំបូង ៖ server បដិសេធ source ➜ not-applied · journal ទទេ · គ្មាន Sentry money · ការសរសេរបន្ទាប់មិនជាប់', async () => {
        const { db, calls, journal, hooks } = await open({ rpc: (fn: string) => { if (fn === 'zoe_purge_execute_v1') throw sourceConflict(); } });
        try {
            await settled(db);
            const error = await db.update(db.ref(), patch(operations())).then(() => null, (e: any) => e);
            const later = await verdictOf(db.set(db.ref('zoew_settings/exchange_rate'), 4100));
            expect({ outcome: error?.txOutcome, noRetry: error?.noRetry, rows: journal.list(scope, topic).length,
                blocked: db.recoveryState().blocked, unknownReports: hooks.onTxOutcomeUnknown.mock.calls.length, later,
                executes: calls.filter(fn => fn === 'zoe_purge_execute_v1').length })
                .toEqual({ outcome: 'not-applied', noRetry: true, rows: 0, blocked: 0, unknownReports: 0, later: 'sent', executes: 1 });
        } finally { db.close('test'); }
    });

    it('ACK បាត់ ➜ status គ្មាន op ➜ ផ្ញើម្ដងទៀតទទួល source conflict ➜ not-applied (op មិនដែលចុះ)', async () => {
        let executes = 0;
        const { db, journal, hooks, calls } = await open({ rpc: (fn: string) => {
            if (fn === 'zoe_purge_execute_v1' && ++executes === 1) throw new SbNetworkError('rpc timed out');
            if (fn === 'zoe_purge_execute_v1') throw sourceConflict();
        } });
        try {
            await settled(db);
            const error = await db.update(db.ref(), patch(operations())).then(() => null, (e: any) => e);
            expect({ outcome: error?.txOutcome, rows: journal.list(scope, topic).length, blocked: db.recoveryState().blocked,
                unknownReports: hooks.onTxOutcomeUnknown.mock.calls.length, statusBeforeReplay: calls.indexOf('zoe_purge_status_v1') > -1, executes })
                .toEqual({ outcome: 'not-applied', rows: 0, blocked: 0, unknownReports: 0, statusBeforeReplay: true, executes: 2 });
        } finally { db.close('test'); }
    });

    it('restart ៖ ជួរ purge-queued ដែល recovery ផ្ញើទៅ ហើយ server បដិសេធ source ➜ ទម្លាក់ជួរ មិនបិទការសរសេរ', async () => {
        const ops = operations(), journal = createLocalWriteJournal();
        journal.put({ v: 1, scope, topic, opId: 'operation_purge_race_0001', ops, writeProtocol: 3, purgeHash: await helpers.hash(ops),
            stage: 'purge-queued', awaitingRecovery: false, sentAfter: 0, queuedAt: Date.now() });
        const { db, calls, hooks } = await open({ journal, rpc: (fn: string) => { if (fn === 'zoe_purge_execute_v1') throw sourceConflict(); } });
        try {
            await settled(db);
            const later = await verdictOf(db.set(db.ref('zoew_settings/exchange_rate'), 4100));
            expect({ rows: journal.list(scope, topic).length, blocked: db.recoveryState().blocked, later,
                unknownReports: hooks.onTxOutcomeUnknown.mock.calls.length, executes: calls.filter(fn => fn === 'zoe_purge_execute_v1').length })
                .toEqual({ rows: 0, blocked: 0, later: 'sent', unknownReports: 0, executes: 1 });
        } finally { db.close('test'); }
    });

    it.each([['tenant-mismatch', 'PT409'], ['purge-context-conflict', 'PT409'], ['purge-source-conflict', 'P0001'], ['purge-source', 'PT409']])(
        'control ៖ %s (%s) មិនមែន proof ➜ HOLD unknown ដដែល', async (message, code) => {
            const { db, journal, hooks } = await open({ rpc: (fn: string) => { if (fn === 'zoe_purge_execute_v1') throw new SbRpcError(message, code, 409, ''); } });
            try {
                await settled(db);
                const error = await db.update(db.ref(), patch(operations())).then(() => null, (e: any) => e);
                expect({ outcome: error?.txOutcome, rows: journal.list(scope, topic).length, reported: hooks.onTxOutcomeUnknown.mock.calls.length > 0 })
                    .toEqual({ outcome: 'unknown', rows: 1, reported: true });
            } finally { db.close('test'); }
        });
});

describe('purge refusal proof ↔ SQL ពិត ៖ មានតែកំហុសដែល zoe_purge_execute_v1 លើកក្រោយការរក zoe_ops ទើបជាភស្តុតាងថា op មិនដែលចុះ', () => {
    const dir = path.resolve(__dirname, '../../../../supabase/migrations');
    const sql = fs.readdirSync(dir).filter(n => n.endsWith('.sql')).sort().map(n => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n');
    const body = (name: string) => {
        let start = -1;
        for (const m of sql.matchAll(new RegExp('create (?:or replace )?function ' + name.replace(/\./g, '\\.') + '\\(', 'gi'))) start = m.index!;
        if (start < 0) return null;
        const tag = /\bas\s+(\$[A-Za-z_]*\$)/.exec(sql.slice(start))!;
        const open = start + tag.index + tag[0].length;
        return sql.slice(open, sql.indexOf(tag[1], open));
    };
    type Raise = { message: string, code: string };
    const raisesOf = (text: string, seen = new Set<string>()): Raise[] => {
        const own = [...text.matchAll(/raise exception '([^']+)' using errcode = '([0-9A-Z]{5})'/g)].map(m => ({ message: m[1], code: m[2] }));
        const called = [...text.matchAll(/\bprivate\.(\w+)\(/g)].map(m => 'private.' + m[1]).filter(n => !seen.has(n));
        return own.concat(called.flatMap(n => { seen.add(n); const b = body(n); return b ? raisesOf(b, seen) : []; }));
    };
    const execute = body('private.zoe_purge_execute_v1') || '';
    const lookup = execute.search(/select o\.result into prior from public\.zoe_ops o where o\.tenant_id = tenant and o\.op_id = p_op_id;\s*if found then/);
    const replay = execute.slice(lookup).search(/end if;/);
    const before = raisesOf(execute.slice(0, Math.max(lookup, 0)));
    const lookupBlock = raisesOf(execute.slice(Math.max(lookup, 0), Math.max(lookup, 0) + Math.max(replay, 0)));
    const after = raisesOf(execute.slice(Math.max(lookup, 0) + Math.max(replay, 0)));
    const status = raisesOf(body('private.zoe_purge_status_v1') || '');

    it('lookup ក្រោម tenant lock មុន zoe_purge_source_v1', () => {
        expect(lookup, 'zoe_ops lookup').toBeGreaterThan(0);
        expect(execute.slice(0, lookup)).toMatch(/from public\.zoe_tenant_state s where s\.tenant_id = tenant for update;\s*$/);
        expect(execute.indexOf('private.zoe_purge_source_v1(')).toBeGreaterThan(lookup);
        expect(after.length, 'raises after the lookup').toBeGreaterThanOrEqual(8);
        expect(before.length, 'raises before the lookup').toBeGreaterThanOrEqual(4);
    });

    it('proof នីមួយៗលើកតែក្រោយ lookup · មិនដែលមុន ឬក្នុងប្លុក replay ឬក្នុង status', () => {
        expect(SB_PURGE_REFUSAL_PROOFS.map((p: any) => p.message)).toEqual(['purge-source-conflict']);
        for (const proof of SB_PURGE_REFUSAL_PROOFS) {
            const same = (r: Raise) => r.code === proof.code && r.message === proof.message;
            expect(after.some(same), proof.message + ' after the lookup').toBe(true);
            expect([...before, ...lookupBlock, ...status].filter(same), proof.message + ' never before the lookup').toEqual([]);
            expect(sbPurgeRefusalProvesUnsent(new SbRpcError(proof.message, proof.code, 409, ''))).toBe(true);
        }
        const accepted = [...before, ...lookupBlock, ...status].filter(r => sbPurgeRefusalProvesUnsent(new SbRpcError(r.message, r.code, 409, '')));
        expect(accepted).toEqual([]);
    });
});
