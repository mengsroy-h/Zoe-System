import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';

// ខ្សែរវាងអាដាប់ទ័រ Supabase និង cache ឯកសារក្នុងទូរស័ព្ទ ៖ វាស់តាមការហៅ load · save · clear លើ cache · ការទាញដែលចេញពិត និងទិន្នន័យដែល App ឃើញ។
// មិនអានឈ្មោះខាងក្នុងទេ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលខ្សែនេះផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
const TENANT = 'tenant-cache';
const TOPIC = 'zoe:' + TENANT;
const SCOPE = 'https://docs-cache.supabase.co|user-a';
const OTHER = 'https://docs-cache.supabase.co|user-b';
const HIST = 'zoew_scan_history_cod_dod';

const databases: any[] = [];
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => { unhandled.push(reason); };

afterEach(() => {
    for (const db of databases.splice(0)) db.close('test');
    process.off('unhandledRejection', onUnhandled);
    unhandled.length = 0;
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const turns = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
async function until(fn: () => boolean, label: string) {
    for (let i = 0; i < 400 && !fn(); i++) await wait(5);
    expect(fn(), label).toBe(true);
}

type Row = { r: string; k: string; v: unknown; s: number };

function record(scope: string, docs: Array<[string, string, unknown, number]>, cursor: number, extra: Record<string, unknown> = {}) {
    return { v: 1, scope, tenant: TENANT, cursor, docs, ...extra };
}

function memoryCache(first?: any) {
    const store = new Map<string, any>();
    if (first) store.set(first.scope, first);
    const log: string[] = [];
    const cache: any = {
        load: async (scope: string) => { log.push('load'); return store.get(scope) ?? null; },
        save: async (scope: string, rec: any) => { log.push('save ' + rec.cursor); store.clear(); store.set(scope, structuredClone(rec)); return true; },
        clear: async () => { log.push('clear'); store.clear(); return true; }
    };
    return { cache, store, log, saves: () => log.filter((line) => line.startsWith('save')).length };
}

function shop(cache: any, options: Record<string, unknown> = {}) {
    const rows: Row[] = [{ r: HIST, k: 'i1', v: { n: 1 }, s: 1 }, { r: HIST, k: 'i2', v: { n: 2 }, s: 2 }];
    const pulls: any[] = [];
    const net: { gate: null | (() => Promise<void>); fail: null | Error; ping: () => Promise<boolean>; reply: null | ((args: any, normal: any) => any); tenant: string } = {
        gate: null, fail: null, ping: async () => true, reply: null, tenant: TENANT
    };
    const head = () => Math.max(...rows.map((row) => row.s));
    const transport = {
        ping: () => net.ping(),
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_write_v2') {
                const op = args.p_ops[0], startSeq = head();
                const row = { r: op.p[0], k: op.p[1], v: op.v, s: startSeq + 1 };
                rows.push(row);
                return { ok: true, seq: row.s, startSeq, now: Date.now(), docs: [row] };
            }
            if (fn !== 'zoe_pull' && fn !== 'zoe_pull_delta') throw new Error('Unexpected RPC ' + fn);
            pulls.push(args);
            if (net.gate) await net.gate();
            if (net.fail) throw net.fail;
            const full = args.p_since === 0;
            const latest = new Map(rows.map((row) => [row.r + '/' + row.k, row]));
            const normal = { seq: head(), head: head(), more: false, reset: full, tenant: net.tenant, now: Date.now(),
                rows: [...latest.values()].filter((row) => row.s > args.p_since && (!full || row.v !== null)) };
            return net.reply ? net.reply(args, normal) : normal;
        }
    };
    const db: any = createSupabaseDatabase(transport as any, { onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() } as any,
        { docsCache: cache, deltaPull: false, pollFallbackMs: 600000, rpcTimeoutMs: 600000, retryStepsMs: [5, 10], docsCacheFirstSaveMs: 10, docsCacheMinIntervalMs: 10, ...options });
    databases.push(db);
    let view: any = 'unset';
    db.onValue(db.ref(HIST), (snapshot: any) => { view = snapshot.val(); });
    const signIn = (scope = SCOPE) => { db.setTenantTopic(TOPIC); db.setAuthed(true, scope); };
    const change = (key: string, value: unknown) => { rows.push({ r: HIST, k: key, v: value, s: head() + 1 }); };
    return { db, net, pulls, signIn, change, head, since: () => pulls.map((args) => args.p_since), keys: () => (view && view !== 'unset' ? Object.keys(view).sort() : view) };
}

function held() {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => { open = resolve; });
    return { wait: () => promise, open };
}

describe('cache ឯកសាររបស់ Supabase ៖ ពេលផ្ទុក', () => {
    it.each([
        ['បដិសេធ', () => Promise.reject(new Error('idb'))],
        ['បោះកំហុសភ្លាម', () => { throw new Error('idb'); }]
    ])('load %s ➜ ទាញពេញភ្លាម មិនរង់ចាំពិដាន', async (_name, load) => {
        const { cache } = memoryCache();
        cache.load = load;
        const { db, since, signIn, keys } = shop(cache, { docsCacheLoadMaxMs: 600000 });
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        expect(since()).toEqual([0]);
        expect(keys()).toEqual(['i1', 'i2']);
    });

    it.each([
        ['កំណែផ្សេង', { v: 2 }], ['scope គណនីផ្សេង', { scope: OTHER }], ['doc ទទេ', { docs: [[HIST, 'ghost', null, 2]] }]
    ])('កំណត់ត្រាមិនត្រឹមត្រូវ (%s) ➜ ទាញពេញពី 0', async (_name, extra) => {
        const { cache } = memoryCache();
        cache.load = async () => record(SCOPE, [[HIST, 'ghost', { n: 9 }, 2]], 2, extra);
        const { db, since, signIn, keys } = shop(cache);
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        expect(since()).toEqual([0]);
        expect(keys()).toEqual(['i1', 'i2']);
    });

    it('Server ឆ្លើយ reset លើ cache ➜ ឯកសារពី cache មិនលាយជាមួយការទាញពេញ', async () => {
        const { cache } = memoryCache(record(SCOPE, [[HIST, 'ghost', { n: 9 }, 40]], 1));
        const { db, net, signIn, keys } = shop(cache);
        net.reply = (_args, normal) => ({ ...normal, reset: true, rows: [{ r: HIST, k: 'i1', v: { n: 1 }, s: 1 }, { r: HIST, k: 'i2', v: { n: 2 }, s: 2 }] });
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        expect(keys()).toEqual(['i1', 'i2']);
    });

    it('ផ្ទុកម្តងគត់ក្នុងមួយវគ្គ ទោះការទាញដំបូងបរាជ័យ', async () => {
        const { cache, log } = memoryCache();
        const { db, net, pulls, signIn } = shop(cache);
        net.fail = new SbNetworkError('offline');
        signIn();
        await until(() => pulls.length >= 3, 'សាកទាញម្តងទៀត');
        net.fail = null;
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        expect(log.filter((line) => line === 'load')).toHaveLength(1);
    });

    it('ប្តូរគណនីកណ្តាលពេលផ្ទុក ➜ បោះលទ្ធផលចាស់ ហើយផ្ទុក cache របស់គណនីថ្មី', async () => {
        const { cache } = memoryCache();
        const first = held();
        const asked: string[] = [];
        cache.load = async (scope: string) => {
            asked.push(scope);
            if (scope === SCOPE) { await first.wait(); return record(SCOPE, [[HIST, 'leak', { n: 9 }, 2]], 2); }
            return record(OTHER, [[HIST, 'i1', { n: 1 }, 1]], 1);
        };
        const { db, since, signIn, keys } = shop(cache);
        signIn();
        await until(() => asked.length === 1, 'ផ្ទុកគណនីទី ១');
        db.setAuthed(true, OTHER);
        await turns();
        first.open();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        expect(asked).toEqual([SCOPE, OTHER]);
        expect(since()).toEqual([1]);
        expect(keys()).toEqual(['i1', 'i2']);
    });

    it('ចាកចេញ ហើយចូលវិញក្នុងគណនីដដែល ➜ សួរ cache ម្តងទៀត', async () => {
        const { cache, log } = memoryCache();
        const { db, signIn } = shop(cache, { docsCacheFirstSaveMs: 600000 });
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        db.resetForSignOut();
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមវិញ');
        expect(log).toEqual(['load', 'clear', 'load']);
    });

    it('ដឹងហាងក្នុងពេលកំពុងផ្ទុក ➜ ផ្ទុកម្តងទៀត ហើយនៅទាញតែពីចំណុចក្នុង cache', async () => {
        const { cache, log } = memoryCache(record(SCOPE, [[HIST, 'i1', { n: 1 }, 1]], 1));
        const gate = held(), load = cache.load;
        cache.load = async (scope: string) => { const found = await load(scope); await gate.wait(); return found; };
        const { db, since, keys } = shop(cache);
        db.setAuthed(true, SCOPE);
        await until(() => log.length === 1, 'ផ្ទុកលើកទី ១');
        db.setTenantTopic(TOPIC);
        gate.open();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        expect(log.filter((line) => line === 'load')).toHaveLength(2);
        expect(since()).toEqual([1]);
        expect(keys()).toEqual(['i1', 'i2']);
    });

    it('វគ្គដាច់មុនការទាញដំបូង ➜ វគ្គវិលមកវិញ សួរ cache ម្តងទៀត', async () => {
        const { cache, log } = memoryCache();
        const { db, net, pulls, signIn } = shop(cache, { retryStepsMs: [600000] });
        net.fail = new SbNetworkError('offline');
        signIn();
        await until(() => pulls.length === 1, 'ការទាញដំបូង');
        await wait(10);
        db.setAuthed(false);
        net.fail = null;
        db.setAuthed(true, SCOPE);
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        expect(log.filter((line) => line === 'load')).toHaveLength(2);
    });

    it('គណនីដដែលប្តូរហាង ➜ លុប cache ហើយសួរវាម្តងទៀត', async () => {
        const { cache, log } = memoryCache();
        const { db, net, signIn } = shop(cache, { docsCacheFirstSaveMs: 600000 });
        signIn();
        await until(() => db.isReady(), 'ហាងទី ១');
        net.tenant = 'tenant-second';
        db.setTenantTopic('zoe:tenant-second');
        await until(() => db.isReady(), 'ហាងទី ២');
        expect(log).toEqual(['load', 'clear', 'load']);
    });

    it('ចាកចេញមុន Server បញ្ជាក់ហាងរបស់ cache ➜ គណនីថ្មីទាញពេញតែម្តង', async () => {
        const { cache } = memoryCache(record(SCOPE, [[HIST, 'leak', { n: 9 }, 1]], 1));
        const { db, net, pulls, signIn, since, keys } = shop(cache);
        const gate = held();
        net.gate = gate.wait;
        signIn();
        await until(() => pulls.length === 1, 'ទាញពីចំណុចក្នុង cache');
        db.resetForSignOut();
        net.gate = null;
        net.tenant = 'tenant-second';
        db.setTenantTopic('zoe:tenant-second');
        db.setAuthed(true, OTHER);
        gate.open();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        await wait(20);
        expect(since()).toEqual([1, 0]);
        expect(keys()).toEqual(['i1', 'i2']);
    });
});

describe('cache ឯកសាររបស់ Supabase ៖ ពេលរក្សាទុក', () => {
    it('ការទាញកំពុងដំណើរការ ➜ ពន្យារការរក្សាទុក រួចរក្សាទុកពេលទាញចប់', async () => {
        const { cache, log, saves } = memoryCache();
        const { db, net, pulls, signIn, change, head } = shop(cache, { docsCacheFirstSaveMs: 30, docsCacheMinIntervalMs: 30 });
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        const gate = held();
        net.gate = gate.wait;
        change('i3', { n: 3 });
        db.onBrowserOnline();
        await until(() => pulls.length === 2, 'ការទាញទី ២ ចេញ');
        await wait(80);
        expect(saves()).toBe(0);
        net.gate = null;
        net.reply = () => { throw new SbNetworkError('offline'); };
        gate.open();
        await until(() => saves() === 1, 'រក្សាទុកក្រោយការទាញចប់ ទោះវាបរាជ័យ');
        expect(log[log.length - 1]).toBe('save ' + (head() - 1));
    });

    it('ការផ្លាស់ប្តូរញឹកញាប់ ➜ រក្សាទុកម្តងក្នុងមួយចន្លោះ · លើកដំបូងចេញឆាប់', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(Date.UTC(2026, 10, 8));
        const { cache, log, saves } = memoryCache();
        const { db, signIn } = shop(cache, { docsCacheFirstSaveMs: 1000, docsCacheMinIntervalMs: 30000 });
        signIn();
        await vi.advanceTimersByTimeAsync(0);
        expect(db.isReady()).toBe(true);
        const put = async (n: number) => { db.set(db.ref(HIST + '/w' + n), { n }); await vi.advanceTimersByTimeAsync(0); };
        await put(1); await put(2);
        await vi.advanceTimersByTimeAsync(999);
        expect(saves()).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(log.slice(-1)).toEqual(['save 4']);
        await put(3); await put(4);
        await vi.advanceTimersByTimeAsync(29999);
        expect(saves()).toBe(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(log.slice(-1)).toEqual(['save 6']);
        expect(saves()).toBe(2);
        await vi.advanceTimersByTimeAsync(120000);
        expect(saves()).toBe(2);
        await put(5);
        await vi.advanceTimersByTimeAsync(999);
        expect(saves()).toBe(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(saves()).toBe(3);
    });

    it('ចាកចេញ ➜ ចូលគណនីថ្មី ៖ ចន្លោះរក្សាទុកចាប់ពីដើម ហើយការរក្សាទុកចាស់មិនចេញ', async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(Date.UTC(2026, 10, 8));
        const { cache, saves } = memoryCache();
        const { db, signIn } = shop(cache, { docsCacheFirstSaveMs: 1000, docsCacheMinIntervalMs: 30000 });
        signIn();
        await vi.advanceTimersByTimeAsync(1000);
        expect(saves()).toBe(1);
        db.resetForSignOut();
        signIn(OTHER);
        await vi.advanceTimersByTimeAsync(600);
        db.resetForSignOut();
        signIn();
        await vi.advanceTimersByTimeAsync(999);
        expect(saves()).toBe(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(saves()).toBe(2);
    });

    it('ទាញដាច់ពាក់កណ្តាលពេលកំពុងបំពេញពី 0 ➜ មិនរក្សាទុកទិដ្ឋភាពមិនទាន់ពេញ', async () => {
        const { cache, saves } = memoryCache();
        const { db, net, pulls, signIn } = shop(cache, { retryStepsMs: [600000] });
        net.reply = (args, normal) => (args.p_since === 0 ? { ...normal, seq: 1, more: true, rows: normal.rows.slice(0, 1) } : (() => { throw new SbNetworkError('offline'); })());
        signIn();
        await until(() => pulls.length === 2, 'ការទាញទំព័រទី ២');
        await wait(60);
        expect(db.isReady()).toBe(false);
        expect(saves()).toBe(0);
    });

    it('delta ខូច ➜ cursor ត្រឡប់ទៅ 0 ➜ មិនរក្សាទុកជាន់ cache ល្អ', async () => {
        const { cache, saves } = memoryCache();
        const { db, net, pulls, signIn } = shop(cache, { deltaPull: true, retryStepsMs: [600000], docsCacheFirstSaveMs: 60 });
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
        net.reply = (_args, normal) => ({ ...normal, seq: 3, head: 3, reset: false, rows: [{ r: HIST, k: 'unknown', d: [{ p: ['n'], v: 1 }], s: 3 }] });
        db.onBrowserOnline();
        await until(() => pulls.length === 2, 'ការទាញ delta');
        await wait(120);
        expect(pulls).toHaveLength(2);
        expect(saves()).toBe(0);
    });

    it('save និង clear បរាជ័យ ➜ App នៅដំណើរការ គ្មានកំហុសលេចចេញ', async () => {
        process.on('unhandledRejection', onUnhandled);
        const { cache } = memoryCache();
        let saves = 0, clears = 0;
        cache.save = () => { saves++; return Promise.reject(new Error('quota')); };
        cache.clear = () => { clears++; return Promise.reject(new Error('idb')); };
        const { db, signIn, keys } = shop(cache);
        signIn();
        await until(() => saves === 1, 'សាករក្សាទុក');
        db.resetForSignOut();
        cache.clear = () => { clears++; throw new Error('idb'); };
        signIn();
        db.resetForSignOut();
        signIn();
        await until(() => db.isReady(), 'ហាងត្រៀមវិញ');
        await wait(20);
        expect(clears).toBe(2);
        expect(keys()).toEqual(['i1', 'i2']);
        expect(unhandled).toEqual([]);
    });
});
