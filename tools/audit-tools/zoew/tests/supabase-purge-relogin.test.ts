import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as purgeProof from '../../../../ZoeW/src/domain/registry-purge-proof';
import { createSupabaseDatabase, SB_OP_REPLAY_SAFE_MS, SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';
import { createLocalWriteJournal } from '../../../../ZoeW/src/services/write-journal';

// Sentry JAVASCRIPT-REACT-1N (zoew@2.50.235 · 2026-12-03): iPhone ចូល background ពេល purge កំពុងផ្ញើ ➜ បើកវិញ fetch ធ្លាក់ (ACK មិនដឹង)
// ➜ វគ្គផុត (logout 204) ➜ login ម្ដងទៀតគណនី + ហាងដដែល ➜ 24 ms ក្រោយ login purge ពិនិត្យ serverTenant (logout លុប ហើយការទាញលើកដំបូងមិនទាន់ឆ្លើយ)
// ➜ 'purge context changed' (ការពិនិត្យក្នុងឧបករណ៍ គ្មានអ្វីផ្ញើ) ➜ holdUnknown ➜ ឧបករណ៍ឈប់សរសេរទាំងស្រុង។ edge logs ៖ execute នោះមិនដែលដល់ server។
// ទីពីរ ៖ resetForSignOut ដាក់ជួរដែលអាចផ្ញើរួចជា 'cancelled' — protocol 2 ចាត់ 'cancelled' ដូច 'sent' (replay op_id ដើមក្នុង SB_OP_REPLAY_SAFE_MS)
// ប៉ុន្តែ purge (protocol 3) ទទួលតែ 'purge-queued' · 'sent' ➜ purge ដែលឆ្លងកាត់ logout ជាប់រហូត ទាំងផ្លូវផ្ទាល់ និង recovery ក្រោយ reload។
const url = 'https://purge-relogin.supabase.co';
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
        const code = 'RELOGIN' + i;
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
const deferred = () => {
    let resolve: (v?: any) => void = () => {}, reject: (e: any) => void = () => {};
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
};
const open = async (options: any = {}) => {
    const calls: Array<{ fn: string, opId?: string }> = [], journal = options.journal || createLocalWriteJournal();
    const hooks = { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn(), onWriteRecovery: vi.fn() };
    const transport = { subscribe: () => () => {}, rpc: async (fn: string, args: any) => {
        calls.push({ fn, opId: args && args.p_op_id });
        if (options.rpc) { const custom = await options.rpc(fn, args); if (custom !== undefined) return custom; }
        if (fn === 'zoe_now') return Date.now();
        if (fn === 'zoe_write_v2') return { ok: true, seq: 1, docs: [], now: Date.now() };
        if (fn === 'zoe_purge_status_v1') return { ok: true, seq: 1, docs: [], now: Date.now(), purge: await binding(args.p_ops, args.p_op_id, 'unknown', 'none') };
        if (fn === 'zoe_purge_execute_v1') return { ok: true, seq: 1, docs: [], now: Date.now(), purge: await binding(args.p_ops, args.p_op_id, 'applied', 'operation') };
        if (fn === 'zoe_read') return { docs: [], now: Date.now() };
        return { seq: 1, more: false, reset: true, tenant: 'A', now: Date.now(), rows: [] };
    } };
    const db = createSupabaseDatabase(transport as any, hooks as any, { writeJournal: journal, registryPurge: options.helpers || helpers, retryStepsMs: [1], pollFallbackMs: 600000 });
    if (options.onDb) options.onDb(db);
    db.setTenantTopic(topic); db.setAuthed(true, scope); await turn();
    return { db, calls, journal, hooks };
};
const settled = (db: any) => vi.waitFor(() => { expect(db.isReady()).toBe(true); expect(db.recoveryState().recovering).toBe(false); }, { timeout: 3000, interval: 5 });
const verdictOf = (p: Promise<any>) => p.then(() => 'sent', (e: any) => e.code || e.message);
const isPull = (fn: string) => fn === 'zoe_pull' || fn === 'zoe_pull_delta';
const purgeRow = async (stage: string, sentAfter: number, extra: any = {}) => {
    const ops = operations();
    return Object.assign({ v: 1, scope, topic, opId: 'operation_purge_relogin_01', ops, writeProtocol: 3, purgeHash: await helpers.hash(ops),
        stage, uncertain: true, awaitingRecovery: false, sentAfter, queuedAt: Date.now() - 60000 }, extra);
};

beforeEach(() => { localStorage.clear(); vi.stubGlobal('crypto', webcrypto); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Sentry JAVASCRIPT-REACT-1N ៖ purge ដែលកំពុងផ្ញើឆ្លងកាត់ logout ➜ login ម្ដងទៀតគណនី + ហាងដដែល មិនបិទការសរសេរ', () => {
    it('ផ្លូវផ្ទាល់ ៖ ACK បាត់ពេល background ➜ logout ➜ login ➜ រង់ចាំការទាញលើកដំបូង ➜ status ➜ replay op_id ដើម ➜ applied', async () => {
        const firstSend = deferred();
        let pullGate: ReturnType<typeof deferred> | null = null, executes = 0;
        const { db, calls, journal, hooks } = await open({ rpc: async (fn: string) => {
            if (fn === 'zoe_purge_execute_v1' && ++executes === 1) return firstSend.promise;
            if (isPull(fn) && pullGate) await pullGate.promise;
            return undefined;
        } });
        try {
            await settled(db);
            const write = db.update(db.ref(), patch(operations()));
            const outcome = write.then(() => 'applied', (e: any) => (e.code || e.message) + ':' + e.txOutcome);
            await vi.waitFor(() => expect(executes).toBe(1), { timeout: 3000, interval: 2 });
            db.resetForSignOut();
            firstSend.reject(new SbNetworkError('Load failed'));
            await turn();
            pullGate = deferred();
            const reloginAt = calls.length;
            db.setTenantTopic(topic); db.setAuthed(true, scope);
            await vi.waitFor(() => expect(calls.slice(reloginAt).some(c => isPull(c.fn))).toBe(true), { timeout: 3000, interval: 2 });
            await new Promise(resolve => setTimeout(resolve, 40));
            const beforePull = calls.slice(reloginAt).filter(c => c.fn.startsWith('zoe_purge_')).map(c => c.fn);
            const heldBeforePull = { blocked: db.recoveryState().blocked, unknownReports: hooks.onTxOutcomeUnknown.mock.calls.length };
            pullGate.resolve();
            const verdict = await outcome;
            await settled(db);
            const later = await verdictOf(db.set(db.ref('zoew_settings/exchange_rate'), 4100));
            const purgeCalls = calls.filter(c => c.fn === 'zoe_purge_execute_v1');
            expect({ verdict, beforePull, heldBeforePull, rows: journal.list(scope, topic).length, blocked: db.recoveryState().blocked,
                unknownReports: hooks.onTxOutcomeUnknown.mock.calls.length, later, executes: purgeCalls.length,
                sameOperation: new Set(purgeCalls.map(c => c.opId)).size,
                statusBeforeReplay: calls.findIndex((c, i) => i > reloginAt && c.fn === 'zoe_purge_status_v1') < calls.lastIndexOf(purgeCalls[1]) })
                .toEqual({ verdict: 'applied', beforePull: [], heldBeforePull: { blocked: 0, unknownReports: 0 }, rows: 0, blocked: 0,
                    unknownReports: 0, later: 'sent', executes: 2, sameOperation: 1, statusBeforeReplay: true });
        } finally { db.close('test'); }
    });

    it('restart ៖ ជួរ purge ដែល logout ដាក់ជា cancelled (អាចផ្ញើរួច · ក្នុងបង្អួច replay) ➜ recovery អាន status ➜ replay op_id ដើម ➜ ជួរទទេ', async () => {
        const journal = createLocalWriteJournal();
        journal.put(await purgeRow('cancelled', Date.now() - 60000));
        const { db, calls, hooks } = await open({ journal });
        try {
            await settled(db);
            const later = await verdictOf(db.set(db.ref('zoew_settings/exchange_rate'), 4100));
            const purgeFns = calls.filter(c => c.fn.startsWith('zoe_purge_'));
            expect({ rows: journal.list(scope, topic).length, blocked: db.recoveryState().blocked, later,
                unknownReports: hooks.onTxOutcomeUnknown.mock.calls.length, purge: purgeFns.map(c => c.fn),
                opIds: [...new Set(purgeFns.map(c => c.opId))] })
                .toEqual({ rows: 0, blocked: 0, later: 'sent', unknownReports: 0,
                    purge: ['zoe_purge_status_v1', 'zoe_purge_execute_v1'], opIds: ['operation_purge_relogin_01'] });
        } finally { db.close('test'); }
    });

    it('restart ៖ status ឆ្លើយ applied លើជួរ cancelled ➜ លុបជួរ គ្មាន execute ទីពីរ', async () => {
        const journal = createLocalWriteJournal();
        journal.put(await purgeRow('cancelled', Date.now() - 60000));
        const { db, calls } = await open({ journal, rpc: async (fn: string, args: any) => fn === 'zoe_purge_status_v1'
            ? { ok: true, seq: 1, docs: [], now: Date.now(), purge: await binding(args.p_ops, args.p_op_id, 'applied', 'release-set') } : undefined });
        try {
            await settled(db);
            expect({ rows: journal.list(scope, topic).length, blocked: db.recoveryState().blocked,
                executes: calls.filter(c => c.fn === 'zoe_purge_execute_v1').length })
                .toEqual({ rows: 0, blocked: 0, executes: 0 });
        } finally { db.close('test'); }
    });

    it('បណ្តាញដាច់រវាង status និង execute ➜ ម៉ោង server ចាស់ ➜ មិនផ្ញើ execute · អាន status ម្ដងទៀតមុន replay op_id ដើម', async () => {
        const journal = createLocalWriteJournal();
        journal.put(await purgeRow('sent', Date.now() - 60000));
        let live: any = null, statuses = 0, dropped = false;
        const { db, calls } = await open({ journal, helpers: { ...helpers, hash: (ops: any) => {
            if (statuses === 1 && !dropped) { dropped = true; live.onBrowserOffline(); }
            return helpers.hash(ops);
        } }, onDb: (value: any) => { live = value; }, rpc: async (fn: string, args: any) => {
            if (fn !== 'zoe_purge_status_v1') return undefined;
            const purge = await binding(args.p_ops, args.p_op_id, 'unknown', 'none');
            statuses++;
            return { ok: true, seq: 1, docs: [], now: Date.now(), purge };
        } });
        try {
            await vi.waitFor(() => expect(journal.list(scope, topic)).toEqual([]), { timeout: 3000, interval: 5 });
            const purgeFns = calls.filter(c => c.fn.startsWith('zoe_purge_'));
            expect(dropped).toBe(true);
            expect(purgeFns.map(c => c.fn)).toEqual(['zoe_purge_status_v1', 'zoe_purge_status_v1', 'zoe_purge_execute_v1']);
            expect(new Set(purgeFns.map(c => c.opId)).size).toBe(1);
        } finally { db.close('test'); }
    });

    it('control ៖ ជួរ cancelled ហួស SB_OP_REPLAY_SAFE_MS ➜ HOLD (zoe_ops អាចលុប reply ហើយ) គ្មាន execute', async () => {
        const journal = createLocalWriteJournal();
        journal.put(await purgeRow('cancelled', Date.now() - SB_OP_REPLAY_SAFE_MS - 60000));
        const { db, calls } = await open({ journal });
        try {
            await settled(db);
            expect({ rows: journal.list(scope, topic).length, blocked: db.recoveryState().blocked,
                executes: calls.filter(c => c.fn === 'zoe_purge_execute_v1').length })
                .toEqual({ rows: 1, blocked: 1, executes: 0 });
        } finally { db.close('test'); }
    });

    it('control ៖ ជួរ unresolved (holdUnknown) នៅ HOLD ដដែល — មានតែ cancelled ទេដែលដូច sent', async () => {
        const journal = createLocalWriteJournal();
        journal.put(await purgeRow('unresolved', Date.now() - 60000));
        const { db, calls } = await open({ journal });
        try {
            await settled(db);
            expect({ rows: journal.list(scope, topic).length, blocked: db.recoveryState().blocked,
                executes: calls.filter(c => c.fn === 'zoe_purge_execute_v1').length })
                .toEqual({ rows: 1, blocked: 1, executes: 0 });
        } finally { db.close('test'); }
    });

    it('control ៖ login ម្ដងទៀតជាគណនីផ្សេង ➜ purge មិនផ្ញើក្នុងវគ្គថ្មី · ជួររបស់គណនីដើមនៅដដែល', async () => {
        const firstSend = deferred();
        let executes = 0;
        const { db, calls, journal } = await open({ rpc: async (fn: string) => {
            if (fn === 'zoe_purge_execute_v1' && ++executes === 1) return firstSend.promise;
            return undefined;
        } });
        try {
            await settled(db);
            const outcome = db.update(db.ref(), patch(operations())).then(() => 'applied', (e: any) => e.code || e.message);
            await vi.waitFor(() => expect(executes).toBe(1), { timeout: 3000, interval: 2 });
            db.resetForSignOut();
            firstSend.reject(new SbNetworkError('Load failed'));
            await turn();
            const reloginAt = calls.length;
            db.setTenantTopic(topic); db.setAuthed(true, url + '|other');
            const verdict = await outcome;
            await settled(db);
            expect({ verdict, newSessionPurges: calls.slice(reloginAt).filter(c => c.fn.startsWith('zoe_purge_')).length,
                originalRows: journal.list(scope, topic).length })
                .toEqual({ verdict: 'PERMISSION_DENIED', newSessionPurges: 0, originalRows: 1 });
        } finally { db.close('test'); }
    });
});
