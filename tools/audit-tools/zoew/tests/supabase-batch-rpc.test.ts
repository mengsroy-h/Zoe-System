import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';

// ការរកម្ចាស់ barcode និងការផ្ញើជាក្រុម (ស្កេន · សម្អាតយករួច) របស់ Supabase ៖ វាស់តាម RPC ដែលចេញពិត ទិដ្ឋភាព និងកំហុស។
// មិនអានឈ្មោះខាងក្នុងទេ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលកូដនេះផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
// ⛔ រង្វាស់សំខាន់ ៖ session ត្រូវអានថ្មីក្រោយ await នីមួយៗ — ប្តូរហាង ឬគណនីពេលរង់ចាំ មិនផ្ញើក្នុងនាមហាងចាស់។
const H = 'zoew_scan_history_cod_dod';
const T = 'zoew_recently_deleted_cod_dod';
const SCOPE = 'https://batch-link.supabase.co|u1';
const RETRY = 5000;
const FIND = 'zoe_find_barcode_holders';
const BATCH = [['commitScanOperations', 'zoe_scan_commit_v3'], ['cleanupPickupBatch', 'zoe_pickup_cleanup_v1']] as const;
const ITEMS = [{ opId: 'op_a' }];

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
    promise.then((value) => { box.done = true; box.value = value; }, (error) => { box.done = true; box.error = error; });
    return box;
};
const memoryJournal = (rows: any[]) => ({
    list: (scope: string, topic: string) => rows.filter((row) => row.scope === scope && row.topic === topic).map((row) => structuredClone(row)),
    put: (row: any) => { const at = rows.findIndex((one) => one.opId === row.opId); if (at < 0) rows.push(structuredClone(row)); else rows[at] = structuredClone(row); return true; },
    remove: (_scope: string, _topic: string, opId: string) => { const at = rows.findIndex((one) => one.opId === opId); if (at >= 0) rows.splice(at, 1); return true; }
});

async function boot(answer: (fn: string, args: any) => any, options: { rows?: any[]; pull?: () => Promise<void>; witness?: () => () => boolean } = {}) {
    const calls: Array<{ fn: string; args: any }> = [];
    const count = (fn: string) => calls.filter((call) => call.fn === fn).length;
    const db: any = createSupabaseDatabase({
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            calls.push({ fn, args });
            if (fn === 'zoe_now') return Date.now();
            if (fn !== 'zoe_pull') return answer(fn, args);
            if (options.pull) await options.pull();
            return { seq: 5, more: false, reset: args.p_since === 0, head: 5, tenant: 'A', now: Date.now(), rows: args.p_since ? [] : [{ r: H, k: 'old', v: { id: 'old' }, s: 5 }] };
        }
    } as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn(), onWriteRecovery: vi.fn(), writeSessionWitness: options.witness } as any,
    { pollFallbackMs: 600000, rpcTimeoutMs: 600000, retryStepsMs: [RETRY], writeJournal: options.rows ? memoryJournal(options.rows) : null } as any);
    databases.push(db);
    const views: any[] = [];
    const links: boolean[] = [];
    db.onValue(db.ref(H), (snap: any) => views.push(snap.val()));
    db.onValue(db.ref('.info/connected'), (snap: any) => links.push(snap.val()));
    db.setTenantTopic('zoe:A');
    db.setAuthed(true, SCOPE);
    await pass(10);
    return { db, calls, count, views, links };
}

const holder = (r: string, k: string, v: unknown, s = 6) => ({ r, k, v, s });
const good = () => ({ ok: true, seq: 7, startSeq: 5, now: Date.now(), docs: [holder(H, 'x1', { id: 'x1' })], results: [{ opId: 'op_a', status: 'applied' }] });

describe('findBarcodeHolders ៖ រកកញ្ចប់ដែលកាន់ barcode', () => {
    it('ចែកប្រវត្តិ និងធុងសំរាម · ទិដ្ឋភាពថ្មីភ្លាម គ្មានការទាញ · តម្លៃប្រគល់ជាច្បាប់ចម្លង', async () => {
        const t = await boot(() => ({ now: Date.now(), docs: [holder(H, 'x1', { id: 'x1' }), holder(T, 'd1', { id: 'd1' }), holder(H, 'old', null), holder(H, 'seen', { id: 'seen' }, 0)] }));
        const pulls = t.count('zoe_pull');
        const [history, trash] = await t.db.findBarcodeHolders('KH1');
        expect([history, trash]).toEqual([{ x1: { id: 'x1' }, seen: { id: 'seen' } }, { d1: { id: 'd1' } }]);
        expect(t.calls.at(-1)).toEqual({ fn: FIND, args: { p_code: 'KH1' } });
        expect(t.views).toEqual([{ old: { id: 'old' } }, { x1: { id: 'x1' } }]);
        history.x1.id = 'changed';
        expect((await t.db.findBarcodeHolders('KH1'))[0].x1.id).toBe('x1');
        await pass(10);
        expect(t.count('zoe_pull')).toBe(pulls);
    });

    it('គ្មានអ្នកកាន់ ➜ null ទាំងពីរ · លេខកូដទទេ ឬមិនមែនអត្ថបទ ➜ null គ្មាន RPC', async () => {
        const t = await boot(() => ({ now: Date.now(), docs: [] }));
        expect(await t.db.findBarcodeHolders('KH1')).toEqual([null, null]);
        for (const code of ['', undefined, 7]) expect(await t.db.findBarcodeHolders(code)).toBeNull();
        expect(t.count(FIND)).toBe(1);
    });

    it('database គ្មាន RPC ➜ null សាកតែម្តង ទោះប្តូរគណនី · RPC ជាក្រុមនៅដំណើរការ', async () => {
        const t = await boot((fn) => { if (fn === FIND) throw new SbRpcError('missing', 'PGRST202', 404, ''); return good(); });
        expect(await t.db.findBarcodeHolders('KH1')).toBeNull();
        t.db.setAuthed(true, SCOPE + '2');
        await pass(10);
        expect(await t.db.findBarcodeHolders('KH1')).toBeNull();
        expect(t.count(FIND)).toBe(1);
        expect((await t.db.commitScanOperations(ITEMS)).ok).toBe(true);
    });

    it('បណ្តាញដាច់ ➜ «offline» · connected ប្រែជា false · ទាញឡើងវិញតាមពេលកំណត់', async () => {
        const t = await boot(() => { throw new SbNetworkError('timeout'); });
        const pulls = t.count('zoe_pull');
        await expect(t.db.findBarcodeHolders('KH1')).rejects.toThrow('Client is offline.');
        expect(t.links.at(-1)).toBe(false);
        await pass(RETRY - 1);
        expect(t.count('zoe_pull')).toBe(pulls);
        await pass(1);
        expect(t.count('zoe_pull')).toBe(pulls + 1);
        expect(t.links.at(-1)).toBe(true);
    });

    it.each([
        ['Server បដិសេធ', () => { throw new SbRpcError('denied', '42501', 403, ''); }, 'PERMISSION_DENIED'],
        ['root ខុស', () => ({ docs: [holder('zoew_settings', 'k', 1)] }), 'BAD READ RESPONSE'],
        ['ធាតុ null', () => ({ docs: [null] }), 'BAD READ RESPONSE'],
        ['គ្មាន docs', () => ({}), 'BAD READ RESPONSE']
    ])('%s ➜ កំហុសច្បាស់ · ទិដ្ឋភាពមិនប្រែ', async (_name, answer, code) => {
        const t = await boot(answer as () => any);
        await expect(t.db.findBarcodeHolders('KH1')).rejects.toMatchObject({ code });
        expect(t.views).toHaveLength(1);
        expect(t.links.at(-1)).toBe(true);
    });
});

const switches: Array<[string, (db: any) => void]> = [
    ['ប្តូរហាង', (db) => db.setTenantTopic('zoe:B')],
    ['ប្តូរគណនី', (db) => db.setAuthed(true, SCOPE + '2')],
    ['ចាកចេញ', (db) => db.resetForSignOut()],
    ['ចាកចេញ រួចចូលគណនីដដែលវិញ', (db) => { db.resetForSignOut(); db.setTenantTopic('zoe:A'); db.setAuthed(true, SCOPE); }],
    ['ផុតការចូល', (db) => db.setAuthed(false)],
    ['ហាងមិនទាន់ស្គាល់', (db) => db.setTenantTopic(null)],
    ['បិទ App', (db) => db.close('test')]
];

// ពីរនេះមិនចាប់ session ថ្មីទេ ៖ គណនី និងហាងដដែលត្រឡប់មកវិញ ➜ សំណើដែលមិនទាន់ផ្ញើបន្តបាន។
const sameSession = ['ផុតការចូល', 'ហាងមិនទាន់ស្គាល់'];

describe('findBarcodeHolders ៖ session អានថ្មីក្រោយចម្លើយ', () => {
    it.each(switches)('%s ខណៈរង់ចាំចម្លើយ ➜ ចម្លើយចាស់មិនប្រគល់ និងមិនចូលទិដ្ឋភាព', async (_name, change) => {
        let open!: () => void;
        const held = new Promise<void>((resolve) => { open = resolve; });
        const t = await boot(async () => { await held; return { now: Date.now(), docs: [holder(H, 'x1', { id: 'x1' })] }; });
        const found = settled(t.db.findBarcodeHolders('KH1'));
        await pass(10);
        change(t.db);
        await pass(10);
        const views = t.views.length;
        open();
        await pass(10);
        expect(found.error).toMatchObject({ code: 'DISCONNECT' });
        expect(t.views.slice(views)).toEqual([]);
    });
});

describe.each(BATCH)('%s ៖ session អានថ្មីក្រោយការរង់ចាំនីមួយៗ', (method, rpc) => {
    it('គ្មានអ៊ីនធឺណិត ➜ រង់ចាំ · ភ្ជាប់វិញ ➜ ផ្ញើម្តងគត់', async () => {
        const t = await boot(good);
        t.db.goOffline();
        const sent = settled(t.db[method](ITEMS));
        await pass(60000);
        expect([t.count(rpc), sent.done]).toEqual([0, false]);
        t.db.goOnline();
        await pass(10);
        expect([t.count(rpc), sent.value?.ok]).toEqual([1, true]);
    });

    it.each(switches)('%s ខណៈរង់ចាំអ៊ីនធឺណិត ➜ not-applied គ្មាន RPC', async (_name, change) => {
        const t = await boot(good);
        t.db.goOffline();
        const sent = settled(t.db[method](ITEMS));
        await pass(10);
        change(t.db);
        t.db.goOnline();
        await pass(10);
        expect(t.count(rpc)).toBe(0);
        expect(sent.error).toMatchObject({ code: 'DISCONNECT', txOutcome: 'not-applied', noRetry: true });
    });

    it.each(switches.slice(0, 6))('%s ខណៈរង់ចាំចម្លើយ ➜ មិនប្រាប់ថាបានចុះ · ឯកសារមិនចូលទិដ្ឋភាពហាងថ្មី', async (_name, change) => {
        let open!: () => void;
        const held = new Promise<void>((resolve) => { open = resolve; });
        const t = await boot(async () => { await held; return good(); });
        const sent = settled(t.db[method](ITEMS));
        await pass(10);
        change(t.db);
        await pass(10);
        const views = t.views.length;
        open();
        await pass(10);
        expect(sent.error).toBeInstanceOf(SbNetworkError);
        expect([sent.error.unsent, sent.error.txOutcome]).toEqual([undefined, undefined]);
        expect(t.views.slice(views)).toEqual([]);
    });

    it('ភស្តុតាងការចូលលែងត្រឹមត្រូវខណៈរង់ចាំចម្លើយ ➜ មិនប្រាប់ថាបានចុះ', async () => {
        let admitted = true, open!: () => void;
        const held = new Promise<void>((resolve) => { open = resolve; });
        const t = await boot(async () => { await held; return good(); }, { witness: () => () => admitted });
        const sent = settled(t.db[method](ITEMS));
        await pass(10);
        admitted = false;
        open();
        await pass(10);
        expect(t.count(rpc)).toBe(1);
        expect([sent.value, sent.done]).toEqual([undefined, true]);
        expect(t.views).toHaveLength(1);
    });

    it('RPC គ្មាន តែ session ប្តូរមុនចម្លើយ ➜ not-applied មិនមែន null', async () => {
        let open!: () => void;
        const held = new Promise<void>((resolve) => { open = resolve; });
        const t = await boot(async () => { await held; throw new SbRpcError('missing', 'PGRST202', 404, ''); });
        const sent = settled(t.db[method](ITEMS));
        await pass(10);
        t.db.resetForSignOut();
        open();
        await pass(10);
        expect(sent.error).toMatchObject({ code: 'DISCONNECT', txOutcome: 'not-applied', noRetry: true });
    });

    it('ការសង្គ្រោះជាប់ ➜ បដិសេធមុនផ្ញើ', async () => {
        const stuck = { v: 1, scope: SCOPE, topic: 'zoe:A', opId: 'stuck-operation-1', ops: [{ k: 'set', p: [H, 'x9'], v: { id: 'x9' } }], writeProtocol: 2, stage: 'unresolved', uncertain: true, sentAfter: 0, queuedAt: 1 };
        const t = await boot(good, { rows: [stuck] });
        await expect(t.db[method](ITEMS)).rejects.toMatchObject({ code: 'WRITE_RECOVERY_PENDING', txOutcome: 'not-applied', noRetry: true });
        expect(t.count(rpc)).toBe(0);
    });

    it.each(switches.filter(([name]) => !sameSession.includes(name)))('%s ខណៈរង់ចាំការសង្គ្រោះ ➜ មិនផ្ញើ', async (_name, change) => {
        let open!: () => void;
        const held = new Promise<void>((resolve) => { open = resolve; });
        const t = await boot(good, { rows: [], pull: () => held });
        const sent = settled(t.db[method](ITEMS));
        await pass(10);
        change(t.db);
        t.db.setTenantTopic('zoe:A');
        t.db.setAuthed(true, SCOPE);
        open();
        await pass(10);
        expect(t.count(rpc)).toBe(0);
        expect(sent.error).toMatchObject({ code: 'DISCONNECT', txOutcome: 'not-applied', noRetry: true });
    });
});
