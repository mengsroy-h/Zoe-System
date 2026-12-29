import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickupResetAttemptId, pickupResetBoundReceipt, pickupResetCasOf, pickupResetReceiptMatches } from '../../../../ZoeW/src/domain/pickup-reset-proof';
import { createSupabaseDatabase, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';

// Reset «យករួច» របស់ Supabase ៖ លំដាប់ជាមួយការសរសេរផ្សេង · session ក្រោយ await · ទិដ្ឋភាព និងម៉ោង Server ក្រោយចម្លើយ។
// ការគណនា hash គិតទុកមុន (crypto រត់ក្រៅវេន JavaScript ➜ ពេលវេលាមិនថេរ)។ ទម្រង់សំណើ និងចម្លើយវាស់ក្នុង `pickup-reset-supabase-adapter.test.ts` ➜ ទីនេះវាស់តែការភ្ជាប់ទៅ session និងជួរ។
// មិនអានឈ្មោះខាងក្នុងទេ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលកូដនេះផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
const URL_BASE = 'https://reset-link.supabase.co';
const SCOPE = URL_BASE + '|user';
const DAY = '2026-11-01';
const ROOT = 'zoew_daily_pickup_cod_dod';
const RUN = 'zoe_pickup_reset_execute_v1';
const STATUS = 'zoe_pickup_reset_status_v1';
const before = { pickupRevision: 4, pickupResetEpoch: 2, packagesPickedUp: 3 };
const after = { pickupRevision: 5, pickupResetEpoch: 3, packagesPickedUp: 0 };

const databases: any[] = [];
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(Date.UTC(2026, 11, 28));
    vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => {
    for (const db of databases.splice(0)) db.close('test');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const settled = (promise: Promise<any>) => {
    const box: { done: boolean; value?: any; error?: any } = { done: false };
    promise.then((value) => { box.done = true; box.value = value; }, (error) => { box.done = true; box.error = error; });
    return box;
};
const gate = () => { let open!: () => void; const promise = new Promise<void>((resolve) => { open = resolve; }); return { promise, open }; };

async function request() {
    const context = { v: 1 as const, scope: URL_BASE + '#A', batchId: 'batch', batchHash: 'a'.repeat(64), dayId: 'batch:' + DAY, day: DAY, nonce: 'nonce' };
    const casText = JSON.stringify({ k: 'cas', p: [ROOT, DAY], x: before, v: { ...after, pickedUpPhones: null, pickedUpBarcodes: null } });
    return { tenant: 'A', actorUid: 'user', context, attemptId: await pickupResetAttemptId('A', 'user', context, casText), casText };
}

async function boot(options: { hold?: ReturnType<typeof gate>; holdWrite?: ReturnType<typeof gate>; answer?: (good: any) => any; serverAhead?: number; stuck?: any; witness?: () => () => boolean; receipt?: () => Promise<any> } = {}) {
    const calls: string[] = [];
    const count = (fn: string) => calls.filter((call) => call === fn).length;
    const req = await request();
    const receipt = await pickupResetBoundReceipt(req.tenant, req.actorUid, req.context, req.attemptId, req.casText, 'operation');
    const rules = { boundReceipt: options.receipt || (async () => receipt), receiptMatches: pickupResetReceiptMatches, cas: pickupResetCasOf };
    let seq = 5;
    const onTxOutcomeUnknown = vi.fn();
    const db: any = createSupabaseDatabase({
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            calls.push(fn);
            if (fn === 'zoe_now') return Date.now();
            if (fn === RUN || fn === STATUS) {
                if (options.hold) await options.hold.promise;
                const good: any = { ok: true, seq: 6, docs: fn === RUN ? [{ r: ROOT, k: DAY, v: after, s: 6 }] : [], now: Date.now() + (options.serverAhead || 0), reset: receipt };
                return options.answer ? options.answer(good) : good;
            }
            if (fn === 'zoe_write_v2') {
                if (options.holdWrite) await options.holdWrite.promise;
                const op = args.p_ops[0];
                return { ok: true, seq: ++seq, startSeq: seq - 1, now: Date.now(), docs: [{ r: op.p[0], k: op.p[1], v: op.v, s: seq }] };
            }
            return { seq: 5, more: false, reset: args.p_since === 0, head: 5, tenant: 'A', now: Date.now(), rows: args.p_since ? [] : [{ r: ROOT, k: DAY, v: before, s: 5 }] };
        }
    } as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown, onWriteRecovery: vi.fn(), writeSessionWitness: options.witness } as any,
    { pickupReset: rules, writeJournal: options.stuck ? { list: () => [structuredClone(options.stuck)], put: () => true, remove: () => true } : null, pollFallbackMs: 600000, rpcTimeoutMs: 600000, retryStepsMs: [600000] } as any);
    databases.push(db);
    const views: any[] = [];
    const offsets: number[] = [];
    db.setTenantTopic('zoe:A');
    db.setAuthed(true, SCOPE);
    const ref = db.ref(ROOT + '/' + DAY);
    db.onValue(ref, (snap: any) => views.push(snap.val()));
    db.onValue(db.ref('.info/serverTimeOffset'), (snap: any) => offsets.push(snap.val()));
    await pass(10);
    return { db, ref, req, receipt, calls, count, views, offsets, onTxOutcomeUnknown, own: () => db.recoveryState().pending };
}

describe('Reset ៖ ជួរជាមួយការសរសេរផ្សេង', () => {
    it('ការសរសេរមុនលើថ្ងៃដដែល ➜ Reset រង់ចាំ · ការសរសេរក្រោយ ➜ រង់ចាំ Reset · ថ្ងៃផ្សេងមិនជាប់', async () => {
        const holdWrite = gate(), hold = gate();
        const t = await boot({ holdWrite, hold });
        const first = settled(t.db.set(t.db.ref(ROOT + '/' + DAY + '/note'), 'a'));
        const reset = settled(t.db.executePickupReset(t.ref, t.req));
        const last = settled(t.db.set(t.db.ref(ROOT + '/' + DAY + '/note'), 'b'));
        await pass();
        expect([t.count('zoe_write_v2'), t.count(RUN), t.own()]).toEqual([1, 0, 3]);
        holdWrite.open();
        await pass();
        expect([first.done, t.count(RUN), t.count('zoe_write_v2')]).toEqual([true, 1, 1]);
        const other = settled(t.db.executePickupReset(t.db.ref(ROOT + '/2026-11-02'), t.req));
        await pass();
        expect(other.error).toMatchObject({ code: 'PICKUP_RESET_CONTEXT', txOutcome: 'not-applied' });
        hold.open();
        await pass();
        expect([reset.value.committed, last.done, t.count('zoe_write_v2'), t.own()]).toEqual([true, true, 2, 0]);
    });

    it('Reset បរាជ័យ ➜ ចេញពីជួរ · ការសរសេរក្រោយបន្ត', async () => {
        const t = await boot({ answer: () => { throw new SbRpcError('denied', '42501', 403, ''); } });
        const reset = settled(t.db.executePickupReset(t.ref, t.req));
        const last = settled(t.db.set(t.db.ref(ROOT + '/' + DAY + '/note'), 'b'));
        await pass();
        expect(reset.error).toMatchObject({ txOutcome: 'not-applied', noRetry: true });
        expect([last.done, last.error, t.own()]).toEqual([true, undefined, 0]);
    });

    it('មើល status ➜ មិនចូលជួរ និងមិនរង់ចាំការសរសេរ', async () => {
        const holdWrite = gate();
        const t = await boot({ holdWrite });
        t.db.set(t.db.ref(ROOT + '/' + DAY + '/note'), 'a');
        await pass();
        expect(await t.db.pickupResetStatus(t.ref, t.req)).toEqual({ outcome: 'applied', pickupReset: t.receipt });
        expect([t.own(), t.count('zoe_write_v2')]).toEqual([1, 1]);
        holdWrite.open();
        await pass();
    });
});

describe('Reset ៖ ទិដ្ឋភាព · ការទាញ · ម៉ោង Server', () => {
    it('ចុះថ្មី ➜ ទិដ្ឋភាពថ្មីភ្លាម គ្មានការទាញ · ម៉ោង Server ចូលនាឡិកា', async () => {
        const t = await boot({ serverAhead: 90000 });
        const pulls = t.count('zoe_pull');
        const out = await t.db.executePickupReset(t.ref, t.req);
        expect([out.committed, out.snapshot.val()]).toEqual([true, after]);
        await pass();
        expect([t.views.at(-1), t.count('zoe_pull') - pulls, t.offsets.at(-1)]).toEqual([after, 0, 90000]);
    });

    it.each([
        ['replay', (good: any) => ({ ...good, replayed: true, docs: [] }), true],
        ['conflict', (good: any) => ({ ...good, ok: false, conflict: true, value: after, docs: [], reset: { ...good.reset, outcome: 'unknown', proof: 'none' } }), false]
    ])('%s ➜ ទាញឡើងវិញម្តង', async (_name, answer, committed) => {
        const t = await boot({ answer });
        const pulls = t.count('zoe_pull');
        expect((await t.db.executePickupReset(t.ref, t.req)).committed).toBe(committed);
        await pass();
        expect(t.count('zoe_pull') - pulls).toBe(1);
    });

    it('status ➜ ម៉ោង Server ចូលនាឡិកា · គ្មានការទាញ', async () => {
        const t = await boot({ serverAhead: 90000 });
        const pulls = t.count('zoe_pull');
        await t.db.pickupResetStatus(t.ref, t.req);
        await pass();
        expect([t.offsets.at(-1), t.count('zoe_pull') - pulls]).toEqual([90000, 0]);
    });
});

const switches: Array<[string, (db: any) => void]> = [
    ['ប្តូរហាង', (db) => db.setTenantTopic('zoe:B')],
    ['ប្តូរគណនី', (db) => db.setAuthed(true, URL_BASE + '|other')],
    ['ចាកចេញ', (db) => db.resetForSignOut()],
    ['ចាកចេញ រួចចូលគណនីដដែលវិញ', (db) => { db.resetForSignOut(); db.setTenantTopic('zoe:A'); db.setAuthed(true, SCOPE); }],
    ['ផុតការចូល', (db) => db.setAuthed(false)],
    ['ហាងមិនទាន់ស្គាល់', (db) => db.setTenantTopic(null)],
    ['បិទ App', (db) => db.close('test')]
];

describe('Reset ៖ session អានថ្មីក្រោយការរង់ចាំ', () => {
    it('គ្មានអ៊ីនធឺណិត ➜ រង់ចាំ · ភ្ជាប់វិញ ➜ ផ្ញើម្តងគត់', async () => {
        const t = await boot();
        t.db.goOffline();
        const reset = settled(t.db.executePickupReset(t.ref, t.req));
        await pass(60000);
        expect([t.count(RUN), reset.done]).toEqual([0, false]);
        t.db.goOnline();
        await pass();
        expect([t.count(RUN), reset.value.committed]).toEqual([1, true]);
    });

    it.each(switches)('%s ខណៈរង់ចាំអ៊ីនធឺណិត ➜ not-applied គ្មាន RPC', async (_name, change) => {
        const t = await boot();
        t.db.goOffline();
        const reset = settled(t.db.executePickupReset(t.ref, t.req));
        await pass();
        change(t.db);
        t.db.goOnline();
        await pass();
        expect(t.count(RUN)).toBe(0);
        expect(reset.error).toMatchObject({ code: 'PICKUP_RESET_CONTEXT', txOutcome: 'not-applied', noRetry: true });
        expect(t.onTxOutcomeUnknown).not.toHaveBeenCalled();
    });

    it.each(switches)('%s ខណៈរង់ចាំការសរសេរមុន ➜ not-applied គ្មាន RPC', async (_name, change) => {
        const holdWrite = gate();
        const t = await boot({ holdWrite });
        settled(t.db.set(t.db.ref(ROOT + '/' + DAY + '/note'), 'a'));
        const reset = settled(t.db.executePickupReset(t.ref, t.req));
        await pass();
        change(t.db);
        holdWrite.open();
        await pass(600000);
        t.db.setTenantTopic('zoe:A');
        t.db.setAuthed(true, SCOPE);
        await pass(600000);
        expect(t.count(RUN)).toBe(0);
        expect(reset.error).toMatchObject({ txOutcome: 'not-applied', noRetry: true });
    });

    it.each(switches)('%s ក្រោយ Server ទទួល ➜ ប្រាប់ថាបានចុះ គ្មាន snapshot · ទិដ្ឋភាព និងនាឡិកាមិនប៉ះ', async (_name, change) => {
        const hold = gate();
        const t = await boot({ hold, serverAhead: 90000 });
        const reset = settled(t.db.executePickupReset(t.ref, t.req));
        await pass();
        expect(t.count(RUN)).toBe(1);
        change(t.db);
        await pass();
        const views = t.views.length;
        hold.open();
        await pass();
        expect(reset.value).toEqual({ committed: true, pickupReset: t.receipt });
        expect([t.views.slice(views), t.offsets.at(-1)]).toEqual([[], 0]);
    });

    it.each(switches)('%s ខណៈរង់ចាំ status ➜ unknown', async (_name, change) => {
        const hold = gate();
        const t = await boot({ hold, serverAhead: 90000 });
        const status = settled(t.db.pickupResetStatus(t.ref, t.req));
        await pass();
        change(t.db);
        hold.open();
        await pass();
        expect(status.value).toEqual({ outcome: 'unknown', pickupReset: null });
        expect(t.offsets.at(-1)).toBe(0);
    });

    it('ចម្លើយបាត់ ➜ unknown និងប្រាប់ម្តង · session ប្តូរហើយ ➜ unknown តែមិនប្រាប់ហាងថ្មី', async () => {
        const lost = () => { throw new SbNetworkError('timeout'); };
        const live = await boot({ answer: lost });
        await expect(live.db.executePickupReset(live.ref, live.req)).rejects.toMatchObject({ code: 'DISCONNECT', txOutcome: 'unknown', txServerUnread: true, noRetry: true });
        expect(live.onTxOutcomeUnknown.mock.calls).toEqual([[[ROOT, DAY], 'zoe:A']]);
        const hold = gate();
        const gone = await boot({ hold, answer: lost });
        const reset = settled(gone.db.executePickupReset(gone.ref, gone.req));
        await pass();
        gone.db.resetForSignOut();
        hold.open();
        await pass();
        expect(reset.error).toMatchObject({ txOutcome: 'unknown', noRetry: true });
        expect(gone.onTxOutcomeUnknown).not.toHaveBeenCalled();
    });

    it('ការសង្គ្រោះជាប់ ➜ បដិសេធមុនផ្ញើ', async () => {
        const stuck = { v: 1, scope: SCOPE, topic: 'zoe:A', opId: 'stuck-operation-1', ops: [{ k: 'set', p: ['zoew_scan_history_cod_dod', 'x9'], v: { id: 'x9' } }], writeProtocol: 2, stage: 'unresolved', uncertain: true, sentAfter: 0, queuedAt: 1 };
        const t = await boot({ stuck });
        await expect(t.db.executePickupReset(t.ref, t.req)).rejects.toMatchObject({ code: 'WRITE_RECOVERY_PENDING', txOutcome: 'not-applied', noRetry: true });
        expect([t.count(RUN), t.own()]).toEqual([0, 0]);
    });

    it('ភស្តុតាងការចូលលែងត្រឹមត្រូវ ➜ មុនផ្ញើ not-applied · ក្រោយផ្ញើ unknown មិនប៉ះទិដ្ឋភាព', async () => {
        let admitted = true;
        const witness = () => () => admitted;
        const early = await boot({ witness });
        early.db.goOffline();
        const waiting = settled(early.db.executePickupReset(early.ref, early.req));
        await pass();
        admitted = false;
        early.db.goOnline();
        await pass();
        expect(early.count(RUN)).toBe(0);
        expect(waiting.error).toMatchObject({ txOutcome: 'not-applied', noRetry: true });
        admitted = true;
        const hold = gate();
        const late = await boot({ witness, hold, serverAhead: 90000 });
        const sent = settled(late.db.executePickupReset(late.ref, late.req));
        await pass();
        const views = late.views.length;
        admitted = false;
        hold.open();
        await pass();
        expect(sent.error).toMatchObject({ txOutcome: 'unknown', noRetry: true });
        expect([late.views.slice(views), late.offsets.at(-1), late.onTxOutcomeUnknown.mock.calls]).toEqual([[], 0, []]);
    });

    it('បង្កាន់ដៃរំពឹងទុកគណនាមិនបាន ឬ session ប្តូរពេលកំពុងគណនា ➜ គ្មាន RPC', async () => {
        const none = await boot({ receipt: async () => null });
        await expect(none.db.executePickupReset(none.ref, none.req)).rejects.toMatchObject({ code: 'PICKUP_RESET_CONTEXT', txOutcome: 'not-applied' });
        expect(await none.db.pickupResetStatus(none.ref, none.req)).toEqual({ outcome: 'unknown', pickupReset: null });
        expect(none.calls.filter((fn) => fn === RUN || fn === STATUS)).toEqual([]);
        const slow = gate();
        const moved = await boot({ receipt: async () => { await slow.promise; return {}; } });
        const status = settled(moved.db.pickupResetStatus(moved.ref, moved.req));
        await pass();
        moved.db.resetForSignOut();
        slow.open();
        await pass();
        expect(status.value).toEqual({ outcome: 'unknown', pickupReset: null });
        expect(moved.count(STATUS)).toBe(0);
    });

    it('ref របស់ database ផ្សេង ➜ បដិសេធ គ្មាន RPC', async () => {
        const t = await boot();
        const other = await boot();
        await expect(t.db.executePickupReset(other.ref, t.req)).rejects.toMatchObject({ code: 'PICKUP_RESET_CONTEXT', txOutcome: 'not-applied' });
        expect([t.count(RUN), other.count(RUN)]).toEqual([0, 0]);
    });

    it('database គ្មានច្បាប់ Reset ➜ បដិសេធ គ្មាន RPC', async () => {
        const t = await boot();
        const calls: string[] = [];
        const bare: any = createSupabaseDatabase({ ping: async () => true, subscribe: () => () => {}, rpc: async (fn: string) => { calls.push(fn); return { seq: 1, more: false, reset: true, head: 1, tenant: 'A', now: Date.now(), rows: [] }; } } as any,
            { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() } as any, { pollFallbackMs: 600000 });
        databases.push(bare);
        bare.setTenantTopic('zoe:A');
        bare.setAuthed(true, SCOPE);
        await pass(10);
        await expect(bare.executePickupReset(bare.ref(ROOT + '/' + DAY), t.req)).rejects.toMatchObject({ code: 'PICKUP_RESET_CONTEXT', txOutcome: 'not-applied' });
        expect(await bare.pickupResetStatus(bare.ref(ROOT + '/' + DAY), t.req)).toEqual({ outcome: 'unknown', pickupReset: null });
        expect(calls.filter((fn) => fn.startsWith('zoe_pickup'))).toEqual([]);
    });
});
