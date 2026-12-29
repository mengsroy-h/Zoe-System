import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SB_POLL_REALTIME_MS, SB_REALTIME_RETRY_STEPS_MS } from '../../../../ZoeW/src/services/supabase-rtdb';

// ខ្សែ realtime របស់ Supabase ៖ វាស់តាមការ subscribe · ការទាញ · ping ដែលចេញពិត និង timer ដែលនៅសល់។
// មិនអានឈ្មោះខាងក្នុងទេ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលខ្សែនេះផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
const TENANT = 'tenant-rt';
const TOPIC = 'zoe:' + TENANT;
const SCOPE = 'https://realtime-link.supabase.co|user-a';
const HIST = 'zoew_scan_history_cod_dod';
const POLL = 30000;

const databases: any[] = [];
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(Date.UTC(2026, 10, 9));
});
afterEach(() => {
    for (const db of databases.splice(0)) db.close('test');
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
type Gate = { open: () => void; promise: Promise<void> };
function gate(): Gate {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => { open = resolve; });
    return { promise, open };
}

function shop() {
    const rows = [{ r: HIST, k: 'i1', v: { n: 1 } as unknown, s: 3 }];
    const head = () => Math.max(...rows.map((row) => row.s));
    const subs: Array<{ topic: string; event: (payload: unknown) => void; status: (status: string) => void; off: number }> = [];
    const count = { pulls: 0, pings: 0, writes: 0 };
    const net: { status: string | null; subscribe: null | (() => void); unsubscribe: null | (() => void); pull: Gate | null; writes: Gate[] } = {
        status: 'SUBSCRIBED', subscribe: null, unsubscribe: null, pull: null, writes: []
    };
    const transport = {
        ping: async () => { count.pings++; return true; },
        subscribe: (topic: string, event: (payload: unknown) => void, status: (status: string) => void) => {
            const sub = { topic, event, status, off: 0 };
            subs.push(sub);
            if (net.subscribe) net.subscribe();
            const first = net.status;
            if (first) Promise.resolve().then(() => status(first));
            return () => { sub.off++; if (net.unsubscribe) net.unsubscribe(); };
        },
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_write_v2') {
                const held = net.writes[count.writes++];
                if (held) await held.promise;
                const op = args.p_ops[0], startSeq = head();
                const row = { r: op.p[0], k: op.p[1], v: op.v, s: startSeq + 1 };
                rows.push(row);
                return { ok: true, seq: row.s, startSeq, now: Date.now(), docs: [row] };
            }
            if (fn !== 'zoe_pull') throw new Error('Unexpected RPC ' + fn);
            count.pulls++;
            if (net.pull) await net.pull.promise;
            const full = args.p_since === 0;
            return { seq: head(), head: head(), more: false, reset: full, tenant: TENANT, now: Date.now(), rows: rows.filter((row) => row.s > args.p_since) };
        }
    };
    const db: any = createSupabaseDatabase(transport as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() } as any,
        { pollFallbackMs: POLL, rpcTimeoutMs: 600000, retryStepsMs: [600000] });
    databases.push(db);
    db.onValue(db.ref(HIST), () => {});
    const open = async () => {
        db.setTenantTopic(TOPIC);
        db.setAuthed(true, SCOPE);
        await pass(50);
        expect(db.isReady(), 'ហាងត្រៀមរួច').toBe(true);
        expect(subs).toHaveLength(1);
        count.pulls = 0; count.pings = 0;
    };
    const write = (key: string) => { db.set(db.ref(HIST + '/' + key), { key }); };
    return { db, net, subs, count, open, write, head, live: () => subs[subs.length - 1] };
}

describe('realtime ៖ ការភ្ជាប់ និងការផ្តាច់', () => {
    it('មិនទាន់ចូលគណនី ឬកំពុង offline ➜ មិន subscribe · ចូលគណនី និង online ➜ subscribe ម្តងគត់', async () => {
        const { db, subs } = shop();
        db.setTenantTopic(TOPIC);
        db.start();
        await pass(10);
        expect(subs).toHaveLength(0);
        db.goOffline();
        db.setAuthed(true, SCOPE);
        await pass(10);
        expect(subs).toHaveLength(0);
        db.goOnline();
        await pass(10);
        expect(subs.map((sub) => sub.topic)).toEqual([TOPIC]);
    });

    it('App ភ្ញាក់ ឬអ៊ីនធឺណិតត្រឡប់ ពេល channel នៅរស់ ➜ មិនបើក channel ទីពីរ', async () => {
        const { db, subs, open } = shop();
        await open();
        db.start();
        db.onBrowserOnline();
        db.goOnline();
        await pass(50);
        expect(subs).toHaveLength(1);
        expect(subs[0].off).toBe(0);
    });

    it('បិទ App ➜ ផ្តាច់ channel · គ្មាន subscribe ថ្មី និងគ្មាន timer នៅសល់', async () => {
        const { db, net, subs, open, write, live } = shop();
        await open();
        net.writes = [gate()];
        write('w1');
        await pass(0);
        live().event({ seq: 90 });
        live().event({ seq: 91 });
        db.close('test');
        expect(subs[0].off).toBe(1);
        db.setTenantTopic('zoe:other');
        db.setAuthed(false);
        db.setAuthed(true, SCOPE);
        await pass(700000);
        expect(subs).toHaveLength(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('subscribe បោះកំហុសពេល App កំពុងបិទ ➜ មិនសាកម្តងទៀត', async () => {
        const { db, net, subs } = shop();
        net.subscribe = () => { db.close('test'); throw new Error('socket'); };
        db.setTenantTopic(TOPIC);
        db.setAuthed(true, SCOPE);
        await pass(0);
        expect(subs).toHaveLength(1);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('unsubscribe បោះកំហុស ➜ ការដាច់ និងការភ្ជាប់វិញនៅដំណើរការ', async () => {
        const { db, net, subs, open } = shop();
        await open();
        net.unsubscribe = () => { throw new Error('socket'); };
        expect(() => db.goOffline()).not.toThrow();
        db.goOnline();
        await pass(10);
        expect(subs).toHaveLength(2);
    });

    it('ចាកចេញរួច ➜ channel ចាស់ផ្ញើព្រឹត្តិការណ៍ ឬស្ថានភាព ក៏គ្មានសំណើចេញ', async () => {
        const { db, subs, count, open } = shop();
        await open();
        db.setAuthed(false);
        await pass(10);
        count.pings = 0; count.pulls = 0;
        subs[0].event({ seq: 90 });
        subs[0].status('CHANNEL_ERROR');
        subs[0].status('SUBSCRIBED');
        await pass(20000);
        expect(count).toMatchObject({ pings: 0, pulls: 0 });
        expect(subs).toHaveLength(1);
    });
});

describe('realtime ៖ ការសាកភ្ជាប់ឡើងវិញ និងចង្វាក់ទាញ', () => {
    it('បរាជ័យជាប់ៗគ្នា ➜ ចន្លោះសាកវែងឡើងតាមជំហាន រួចឈប់នៅជំហានចុងក្រោយ', async () => {
        const { net, subs, open } = shop();
        await open();
        net.status = 'CHANNEL_ERROR';
        subs[0].status('CHANNEL_ERROR');
        const steps = [...SB_REALTIME_RETRY_STEPS_MS, SB_REALTIME_RETRY_STEPS_MS[SB_REALTIME_RETRY_STEPS_MS.length - 1]];
        for (let i = 0; i < steps.length; i++) {
            await pass(steps[i] - 1);
            expect(subs, 'មុនជំហាន ' + i).toHaveLength(i + 1);
            await pass(1);
            expect(subs, 'ក្រោយជំហាន ' + i).toHaveLength(i + 2);
        }
    });

    it('channel ជាខ្លួនឯងវិញ រួចខូចម្តងទៀត ➜ នៅតែសាកភ្ជាប់', async () => {
        const { subs, open } = shop();
        await open();
        subs[0].status('CHANNEL_ERROR');
        await pass(1000);
        subs[0].status('SUBSCRIBED');
        await pass(SB_REALTIME_RETRY_STEPS_MS[0]);
        expect(subs).toHaveLength(1);
        subs[0].status('CHANNEL_ERROR');
        await pass(SB_REALTIME_RETRY_STEPS_MS[0]);
        expect(subs).toHaveLength(2);
    });

    it('ភ្ជាប់វិញ ➜ ទាញម្តងដើម្បីតាមឲ្យទាន់ · SUBSCRIBED ស្ទួន ➜ មិនទាញទៀត', async () => {
        const { subs, count, open } = shop();
        await open();
        subs[0].status('SUBSCRIBED');
        await pass(10);
        expect(count.pulls).toBe(0);
        subs[0].status('CHANNEL_ERROR');
        await pass(10);
        expect(count.pulls).toBe(0);
        subs[0].status('SUBSCRIBED');
        await pass(10);
        expect(count.pulls).toBe(1);
    });

    it('realtime ដាច់ ➜ ចង្វាក់ទាញខ្លីវិញភ្លាម មិនរង់ចាំចង្វាក់វែង', async () => {
        const { net, subs, count, open } = shop();
        await open();
        net.status = null;
        subs[0].status('CHANNEL_ERROR');
        await pass(POLL - 1);
        expect(count.pulls).toBe(0);
        await pass(1);
        expect(count.pulls).toBe(1);
    });

    it('offline ហើយ online វិញ ដោយ channel ថ្មីមិនទាន់ឆ្លើយ ➜ ចង្វាក់ទាញខ្លី', async () => {
        const { db, net, count, open } = shop();
        await open();
        await pass(POLL * 2);
        expect(count.pulls).toBe(0);
        expect(SB_POLL_REALTIME_MS).toBeGreaterThan(POLL * 2);
        net.status = null;
        db.goOffline();
        db.goOnline();
        await pass(10);
        expect(count.pulls).toBe(1);
        await pass(POLL);
        expect(count.pulls).toBe(2);
    });

    it('realtime ខូចតាំងពីដើម ពេលការទាញដំបូងនៅយឺត ➜ ចង្វាក់ទាញចាប់ផ្តើមរួច', async () => {
        const { db, net, count } = shop();
        net.status = 'CHANNEL_ERROR';
        const first = gate();
        net.pull = first;
        db.setTenantTopic(TOPIC);
        db.setAuthed(true, SCOPE);
        await pass(0);
        const started = count.pulls;
        expect(started).toBe(1);
        await pass(POLL);
        net.pull = null;
        first.open();
        await pass(0);
        expect(db.isReady()).toBe(true);
        expect(count.pulls).toBe(started + 1);
    });
});

describe('realtime ៖ សារពីឧបករណ៍ផ្សេង', () => {
    it.each([
        ['លេខចាស់ ឬស្មើ', { seq: 3 }, 0], ['លេខថ្មី', { seq: 4 }, 1], ['គ្មានលេខ', {}, 1], ['គ្មាន payload', null, 1], ['លេខជាអក្សរ', { seq: '2' }, 1]
    ])('%s ➜ ទាញត្រឹមត្រូវ', async (_name, payload, pulls) => {
        const { live, count, open } = shop();
        await open();
        live().event(payload);
        await pass(10);
        expect(count.pulls).toBe(pulls);
    });

    it('សំឡេងត្រឡប់នៃការសរសេរខ្លួនឯង ➜ មិនទាញសូម្បីម្តង', async () => {
        const { live, net, count, open, write, head } = shop();
        await open();
        const w1 = gate();
        net.writes = [w1];
        write('w1');
        await pass(0);
        live().event({ seq: head() + 1 });
        w1.open();
        await pass(5000);
        expect(count.pulls).toBe(0);
    });

    it('ឧបករណ៍ផ្សេងសរសេរពេលយើងកំពុងផ្ញើ ➜ ទាញម្តង ភ្លាមពេលចម្លើយមកដល់ · ការសរសេរបន្ទាប់មិនទាញស្ទួន', async () => {
        const { live, net, count, open, write } = shop();
        await open();
        const w1 = gate();
        net.writes = [w1];
        write('w1');
        await pass(0);
        live().event({ seq: 90 });
        live().event({ seq: 4 });
        await pass(5000);
        expect(count.pulls).toBe(0);
        w1.open();
        await pass(0);
        expect(count.pulls).toBe(1);
        write('w2');
        await pass(5000);
        expect(count.writes).toBe(2);
        expect(count.pulls).toBe(1);
    });

    it('ការសរសេរពីរជាប់គ្នា ➜ ទាញម្តងក្រោយចម្លើយទីមួយ · ចម្លើយទីពីរមិនទាញស្ទួន', async () => {
        const { live, net, count, open, write } = shop();
        await open();
        const w1 = gate(), w2 = gate();
        net.writes = [w1, w2];
        write('w1');
        write('w2');
        await pass(0);
        expect(count.writes).toBe(1);
        live().event({ seq: 90 });
        w1.open();
        await pass(1000);
        expect(count.writes).toBe(2);
        expect(count.pulls).toBe(1);
        w2.open();
        await pass(5000);
        expect(count.pulls).toBe(1);
    });

    it('សារគ្មានលេខពេលកំពុងសរសេរ ➜ ទាញភ្លាម មិនពន្យារ', async () => {
        const { live, net, count, open, write } = shop();
        await open();
        const w1 = gate();
        net.writes = [w1];
        write('w1');
        await pass(0);
        live().event({});
        await pass(0);
        expect(count.pulls).toBe(1);
        w1.open();
        await pass(0);
    });

    it('ចាកចេញពេលមានការទាញពន្យារ ➜ ចម្លើយសរសេរយឺតមិនបង្កើតសំណើ', async () => {
        const { db, live, net, count, open, write } = shop();
        await open();
        const w1 = gate();
        net.writes = [w1];
        write('w1');
        await pass(0);
        live().event({ seq: 90 });
        db.setAuthed(false);
        await pass(10);
        count.pings = 0;
        w1.open();
        await pass(5000);
        expect(count).toMatchObject({ pings: 0, pulls: 0 });
    });

    it('ប្តូរគណនីពេលមានការទាញពន្យារ ➜ គណនីថ្មីទាញពេញតែម្តង', async () => {
        const { db, live, net, count, open, write } = shop();
        await open();
        const w1 = gate();
        net.writes = [w1];
        write('w1');
        await pass(0);
        live().event({ seq: 90 });
        db.setAuthed(true, SCOPE.replace('user-a', 'user-b'));
        await pass(10);
        expect(count.pulls).toBe(1);
        w1.open();
        await pass(5000);
        expect(count.pulls).toBe(1);
    });
});
