import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SB_CLOCK_SKEW_WARN_MS, SB_SERVER_NOW_FRESH_MS, SbNetworkError } from '../../../../ZoeW/src/services/supabase-rtdb';

// នាឡិកា Server របស់អាដាប់ទ័រ Supabase ៖ វាស់តាមអ្វីដែល App ទទួល (`.info/serverTimeOffset` · `onClockSkew`) និង RPC ដែលចេញពិត។
// មិនអានឈ្មោះខាងក្នុងទេ ➜ តេស្តដដែលរត់បានទាំងមុន និងក្រោយពេលនាឡិកាផ្លាស់ទៅឯកសារផ្ទាល់ខ្លួន។
const TENANT = 'tenant-clock';
const TOPIC = 'zoe:' + TENANT;
const SCOPE = 'https://server-clock.supabase.co|clock-user';
const START = Date.UTC(2026, 10, 8);
const MINUTE = 60000;

let elapsed = 1000;
const databases: any[] = [];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    elapsed = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
});
afterEach(() => {
    for (const db of databases.splice(0)) db.close('test');
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
const settle = async () => { for (let i = 0; i < 4; i++) await pause(); };
async function until(fn: () => boolean, label: string) {
    for (let i = 0; i < 400 && !fn(); i++) await pause();
    expect(fn(), label).toBe(true);
}
function pass(monotonicMs: number, wallMs = monotonicMs) {
    elapsed += monotonicMs;
    vi.setSystemTime(Date.now() + wallMs);
}

type World = { serverNow: () => unknown; travel?: () => void; holdPull?: boolean; failWrite?: () => Error | null };

function shop(world: World) {
    let seq = 1;
    const calls: string[] = [];
    const events: string[] = [];
    const offsets: Array<{ value: number; sample: any }> = [];
    const skews: number[] = [];
    const transport = {
        ping: async () => true,
        subscribe: () => () => {},
        rpc: async (fn: string, args: any) => {
            calls.push(fn);
            const travel = world.travel;
            if (fn === 'zoe_now') { travel?.(); return world.serverNow(); }
            if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') {
                if (world.holdPull) await new Promise<void>(() => {});
                travel?.();
                return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: TENANT, now: world.serverNow(), rows: [] };
            }
            if (fn !== 'zoe_write_v2') throw new Error('Unexpected RPC ' + fn);
            const failure = world.failWrite?.();
            if (failure) throw failure;
            seq++;
            return { ok: true, seq, startSeq: seq - 1, now: world.serverNow(), docs: args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: seq })) };
        }
    };
    const db: any = createSupabaseDatabase(transport as any, {
        onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn(),
        onClockSkew: (ms: number) => { skews.push(ms); events.push('skew'); }
    }, { pollFallbackMs: 86400000, rpcTimeoutMs: 600000, retryStepsMs: [5, 10] });
    databases.push(db);
    db.onValue(db.ref('.info/serverTimeOffset'), (snapshot: any) => {
        offsets.push({ value: snapshot.val(), sample: snapshot.serverClockSample });
        events.push('offset');
    });
    const signIn = async () => {
        db.setTenantTopic(TOPIC);
        db.setAuthed(true, SCOPE);
        await until(() => db.isReady(), 'ហាងត្រៀមរួច');
    };
    let writes = 0;
    const put = async () => {
        const from = calls.length;
        await db.set(db.ref('zoew_settings/clock' + ++writes), writes);
        return calls.slice(from).filter((fn) => fn === 'zoe_now' || fn === 'zoe_write_v2');
    };
    return { db, calls, events, offsets, skews, signIn, put };
}

const ASKED = ['zoe_now', 'zoe_write_v2'];
const DIRECT = ['zoe_write_v2'];

describe('នាឡិកា Server របស់ Supabase', () => {
    it.each([[1000, 1500], [1500, 1000]])('sample រក្សាពេលពាក់កណ្តាលផ្លូវ ហើយភាពមិនប្រាកដយករយៈពេលវែងជាង (monotonic %i · wall %i)', async (monotonicMs, wallMs) => {
        const { offsets, signIn } = shop({ serverNow: () => START + 10 * MINUTE, travel: () => pass(monotonicMs, wallMs) });
        await signIn();
        const last = offsets[offsets.length - 1];
        const estimateEpochMs = START + 10 * MINUTE + monotonicMs / 2;
        expect(last.sample).toEqual({ epochMs: START + 10 * MINUTE, estimateEpochMs, uncertaintyMs: 1500,
            monotonicMs: elapsed, wallMs: Date.now(), source: 'supabase-rpc' });
        expect(last.value).toBe(estimateEpochMs - Date.now());
    });

    it.each([0, -1, NaN, Infinity])('ម៉ោង Server %s ក្នុងការទាញ មិនបង្កើត offset ហើយការសរសេរដំបូងសួរម៉ោងសិន', async (bad) => {
        let now: unknown = bad;
        const { offsets, signIn, put } = shop({ serverNow: () => now });
        await signIn();
        await settle();
        expect(offsets).toEqual([]);
        now = START;
        expect(await put()).toEqual(ASKED);
    });

    it('ចម្លើយ `zoe_now` ជាអក្សរ មិនបង្កើត offset ហើយមិនឲ្យការសរសេរចេញ', async () => {
        const world: World = { serverNow: () => 0 };
        const { db, calls, offsets, signIn } = shop(world);
        await signIn();
        world.serverNow = () => String(START);
        const done = db.set(db.ref('zoew_settings/text'), 1);
        done.catch(() => {});
        await until(() => calls.filter((fn) => fn === 'zoe_now').length > 1, 'សួរម៉ោងម្តងទៀត');
        expect(offsets).toEqual([]);
        expect(calls).not.toContain('zoe_write_v2');
        world.serverNow = () => START;
        await done;
        expect(calls.filter((fn) => fn === 'zoe_write_v2')).toHaveLength(1);
    });

    it('នាឡិកា monotonic ថយក្រោយក្នុងពេលសំណើ ➜ មិនយក sample', async () => {
        const { offsets, signIn } = shop({ serverNow: () => START, travel: () => pass(-5, 0) });
        await signIn();
        await settle();
        expect(offsets).toEqual([]);
    });

    it('sample ថ្មីទៅដល់ App ទោះ offset ដដែល', async () => {
        const { offsets, signIn, put } = shop({ serverNow: () => Date.now() });
        await signIn();
        await settle();
        const before = offsets.length;
        pass(MINUTE);
        expect(await put()).toEqual(DIRECT);
        await settle();
        expect(offsets.length).toBeGreaterThan(before);
        expect(offsets.every((entry) => entry.value === 0)).toBe(true);
        expect(offsets[offsets.length - 1].sample.epochMs).toBe(START + MINUTE);
    });

    it('ម៉ោង Server ចាស់ ១០ នាទីគត់នៅប្រើបាន · លើស ១ ms ត្រូវសួរថ្មី · អាយុរាប់ពីចម្លើយចុងក្រោយ', async () => {
        const { signIn, put } = shop({ serverNow: () => Date.now() });
        await signIn();
        pass(SB_SERVER_NOW_FRESH_MS);
        expect(await put(), 'ចាស់គត់ ១០ នាទី').toEqual(DIRECT);
        pass(SB_SERVER_NOW_FRESH_MS);
        expect(await put(), 'រាប់ពីការសរសេរមុន').toEqual(DIRECT);
        pass(SB_SERVER_NOW_FRESH_MS + 1);
        expect(await put(), 'ចាស់លើស ១០ នាទី').toEqual(ASKED);
    });

    it.each([
        ['App ផ្តាច់ខ្សែ', (db: any) => { db.goOffline(); }, (db: any) => { db.goOnline(); }],
        ['ទូរស័ព្ទដាច់អ៊ីនធឺណិត', (db: any) => { db.onBrowserOffline(); }, (db: any) => { db.onBrowserOnline(); }]
    ])('%s ➜ ភ្ជាប់វិញ ៖ ការសរសេរដំបូងសួរម៉ោងថ្មី ការសរសេរបន្ទាប់មិនសួរទៀត', async (_name, cut, back) => {
        const world: World = { serverNow: () => Date.now() };
        const { db, signIn, put } = shop(world);
        await signIn();
        await settle();
        world.holdPull = true;
        cut(db);
        back(db);
        expect(await put()).toEqual(ASKED);
        expect(await put()).toEqual(DIRECT);
    });

    it('ការសរសេរដែលមិនទាន់ចេញពីឧបករណ៍ ➜ សួរម៉ោងថ្មីមុនផ្ញើម្តងទៀត', async () => {
        let failures = 1;
        const world: World = { serverNow: () => Date.now(), failWrite: () => (failures-- > 0 ? new SbNetworkError('offline', true) : null) };
        const { signIn, put } = shop(world);
        await signIn();
        await settle();
        world.holdPull = true;
        expect(await put()).toEqual(['zoe_write_v2', 'zoe_now', 'zoe_write_v2']);
    });

    it.each([1, -1])('គម្លាត ៥ នាទីគត់មិនព្រមាន · លើស ១ ms ព្រមានម្តងគត់ មុនជូន offset (ទិស %i)', async (sign) => {
        let gap = sign * SB_CLOCK_SKEW_WARN_MS;
        const { events, skews, signIn, put } = shop({ serverNow: () => Date.now() + gap });
        await signIn();
        await put();
        expect(skews).toEqual([]);
        gap += sign;
        events.length = 0;
        await put();
        expect(skews).toEqual([gap]);
        expect(events.slice(0, 2)).toEqual(['skew', 'offset']);
        gap += sign * MINUTE;
        await put();
        expect(skews).toHaveLength(1);
    });
});
