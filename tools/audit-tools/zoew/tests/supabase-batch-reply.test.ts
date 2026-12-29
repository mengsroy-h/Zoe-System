// ហាង Supabase ផ្ញើការស្កេន (`zoe_scan_commit_v3`) និងការសម្អាតយករួច (`zoe_pickup_cleanup_v1`) ជាក្រុមតាម RPC តែមួយ។
// ⛔ ចម្លើយ 200 ដែលខូចទម្រង់មិនបញ្ជាក់ថា Server បានសរសេរ ឬមិនបានសរសេរទេ ➜ លទ្ធផលត្រូវជា `unknown` (recovery អានភស្តុតាងពី Server)
// ហើយឯកសារក្នុងចម្លើយនោះមិនចូលទិដ្ឋភាព។ បើការត្រួតនេះបាត់ ចម្លើយខុសលំដាប់អាចបិទភស្តុតាងស្កេនរបស់ barcode ផ្សេង។
// RPC ដែលគ្មានក្នុង database (PGRST202) សាកតែម្តងក្នុងមួយ session ហើយមិនបិទ RPC ផ្សេង។
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';

const H = 'zoew_scan_history_cod_dod';
const TENANT = 'tenant-batch';
const SCOPE = 'https://batch-reply.supabase.co|u1';
const NOW = Date.UTC(2026, 11, 22, 3);
const RPC = { scan: 'zoe_scan_commit_v3', pick: 'zoe_pickup_cleanup_v1' } as const;
type Kind = keyof typeof RPC;

const open: any[] = [];
afterEach(() => { open.splice(0).forEach((db) => db.close('test')); });

async function until(fn: () => boolean, label: string) {
    for (let i = 0; i < 400 && !fn(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fn(), label).toBe(true);
}

async function boot(answer: (fn: string, args: any) => any) {
    const calls: { fn: string; args: any }[] = [];
    const count = (fn: string) => calls.filter((call) => call.fn === fn).length;
    const pulls = () => count('zoe_pull') + count('zoe_pull_delta');
    const db: any = createSupabaseDatabase({
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            calls.push({ fn, args });
            if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') return { seq: 5, more: false, reset: args.p_since === 0, head: 5, tenant: TENANT, now: NOW, rows: [] };
            return answer(fn, args);
        }
    } as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() } as any, { pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
    open.push(db);
    const view: { value: any } = { value: 'unset' };
    db.onValue(db.ref(H), (snap: any) => { view.value = snap.val(); });
    db.setTenantTopic('zoe:' + TENANT);
    db.setAuthed(true, SCOPE);
    await until(() => db.isReady() && view.value === null, 'initial sync');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const send = (kind: Kind, items: any[], owner?: () => boolean) => (kind === 'scan' ? db.commitScanOperations(items, owner) : db.cleanupPickupBatch(items, owner));
    return { db, view, calls, count, pulls, send };
}

const ITEMS = [{ opId: 'op_a' }, { opId: 'op_b' }];
const row = (id: string) => ({ id, phone: '0120000001', barcodes: [{ code: 'KH' + id }] });
const good = () => ({ ok: true, seq: 7, startSeq: 5, now: NOW, docs: [{ r: H, k: 'x1', v: row('x1'), s: 6 }],
    results: [{ opId: 'op_a', status: 'applied' }, { opId: 'op_b', status: 'applied' }] });
const settled = (promise: Promise<any>) => promise.then((value) => ({ value, error: null as any }), (error) => ({ value: undefined, error }));

const BROKEN: [string, () => any][] = [
    ['null', () => null],
    ['បញ្ជី ជំនួស object', () => [good()]],
    ['ok មិនមែន true', () => ({ ...good(), ok: 'true' })],
    ['គ្មាន seq', () => ({ ...good(), seq: undefined })],
    ['គ្មាន startSeq', () => ({ ...good(), startSeq: undefined })],
    ['seq ថយក្រោយ startSeq', () => ({ ...good(), seq: 4 })],
    ['គ្មាន docs', () => ({ ...good(), docs: null })],
    ['គ្មាន results', () => ({ ...good(), results: null })],
    ['results ខ្វះមួយ', () => ({ ...good(), results: good().results.slice(0, 1) })],
    ['results ឆ្លាស់លំដាប់ (opId របស់ barcode ផ្សេង)', () => ({ ...good(), results: good().results.reverse() })],
    ['result គ្មាន status', () => ({ ...good(), results: [{ opId: 'op_a' }, { opId: 'op_b', status: 'applied' }] })],
    ['result ជា null', () => ({ ...good(), results: [null, { opId: 'op_b', status: 'applied' }] })],
    ['doc គ្មានតម្លៃ', () => ({ ...good(), docs: [{ r: H, k: 'x1', s: 6 }] })],
    ['doc គ្មាន root', () => ({ ...good(), docs: [{ k: 'x1', v: row('x1'), s: 6 }] })],
    ['doc គ្មាន key', () => ({ ...good(), docs: [{ r: H, v: row('x1'), s: 6 }] })],
    ['doc ចាស់ជាង startSeq', () => ({ ...good(), docs: [{ r: H, k: 'x1', v: row('x1'), s: 5 }] })],
    ['doc ថ្មីជាង seq', () => ({ ...good(), docs: [{ r: H, k: 'x1', v: row('x1'), s: 8 }] })],
    ['doc seq មិនមែនលេខគត់', () => ({ ...good(), docs: [{ r: H, k: 'x1', v: row('x1'), s: 6.5 }] })],
    ['doc ជា null', () => ({ ...good(), docs: [null] })]
];

describe('Supabase ៖ ចម្លើយ RPC ជាក្រុម (ស្កេន · សម្អាតយករួច)', () => {
    for (const kind of Object.keys(RPC) as Kind[]) {
        for (const [name, reply] of BROKEN) {
            it(kind + ' ៖ ចម្លើយខូចទម្រង់ (' + name + ') ➜ unknown · ទិដ្ឋភាពមិនប្រែ · sync ម្តងទៀត', async () => {
                const t = await boot(() => reply());
                const pulls = t.pulls();
                const { value, error } = await settled(t.send(kind, ITEMS));
                expect(value).toBeUndefined();
                expect(error).toBeInstanceOf(SbRpcError);
                expect([error.code, error.txOutcome, error.noRetry]).toEqual(['bad_response', 'unknown', true]);
                await until(() => t.pulls() > pulls, 'sync after an unreadable reply');
                expect(t.view.value).toBeNull();
                expect(t.count(RPC[kind])).toBe(1);
            });
        }

        it(kind + ' ៖ ចម្លើយត្រឹមត្រូវ ➜ លទ្ធផលតាមលំដាប់ · ឯកសារចូលទិដ្ឋភាពភ្លាម គ្មាន sync បន្ថែម', async () => {
            const t = await boot(() => good());
            const pulls = t.pulls();
            const out = await t.send(kind, ITEMS);
            expect(out).toMatchObject({ ok: true, seq: 7, startSeq: 5, docs: [], rpc: RPC[kind], results: good().results });
            await until(() => t.view.value !== null, 'row in the view');
            expect(t.view.value).toEqual({ x1: row('x1') });
            expect(t.pulls()).toBe(pulls);
            expect(t.calls.find((call) => call.fn === RPC[kind])!.args).toEqual({ p_expected_tenant: TENANT, p_items: ITEMS });
        });

        it(kind + ' ៖ RPC គ្មានក្នុង database ➜ null · សាកតែម្តង · RPC ផ្សេងនៅដំណើរការ', async () => {
            const other: Kind = kind === 'scan' ? 'pick' : 'scan';
            const t = await boot((fn) => { if (fn === RPC[kind]) throw new SbRpcError('Could not find the function', 'PGRST202', 404, ''); return good(); });
            expect(await t.send(kind, ITEMS)).toBeNull();
            expect(await t.send(kind, ITEMS)).toBeNull();
            expect(t.count(RPC[kind])).toBe(1);
            expect((await t.send(other, ITEMS)).ok).toBe(true);
        });

        it(kind + ' ៖ បណ្តាញដាច់ ឬ Server បដិសេធ ➜ កំហុសដើម · sync ម្តងទៀត', async () => {
            for (const thrown of [new SbNetworkError('timeout'), new SbRpcError('denied', '42501', 403, '')]) {
                const t = await boot(() => { throw thrown; });
                const pulls = t.pulls();
                expect((await settled(t.send(kind, ITEMS))).error).toBe(thrown);
                await until(() => t.pulls() > pulls, 'sync after a failed call');
            }
        });

        it(kind + ' ៖ ចាកចេញខណៈរង់ចាំចម្លើយ ➜ មិនមែន not-applied · ឯកសារហាងចាស់មិនចូលទិដ្ឋភាព', async () => {
            let release: (value: any) => void = () => {};
            const t = await boot(() => new Promise((resolve) => { release = resolve; }));
            const pending = settled(t.send(kind, ITEMS));
            await until(() => t.count(RPC[kind]) === 1, 'call sent');
            t.db.resetForSignOut();
            release(good());
            const { error } = await pending;
            expect(error).toBeInstanceOf(SbNetworkError);
            expect([!!error.unsent, error.txOutcome === 'not-applied']).toEqual([false, false]);
            expect(t.view.value).toBeNull();
        });

        it(kind + ' ៖ ម្ចាស់លែងបច្ចុប្បន្ន · គ្មានធាតុ · ចាកចេញ ➜ not-applied គ្មាន RPC', async () => {
            const t = await boot(() => good());
            const errors = [(await settled(t.send(kind, ITEMS, () => false))).error, (await settled(t.send(kind, []))).error];
            t.db.resetForSignOut();
            errors.push((await settled(t.send(kind, ITEMS))).error);
            expect(errors.map((error) => [error?.txOutcome, error?.noRetry])).toEqual([['not-applied', true], ['not-applied', true], ['not-applied', true]]);
            expect(t.count(RPC[kind])).toBe(0);
        });
    }
});
