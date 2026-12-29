import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase, SB_REALTIME_RETRY_STEPS_MS } from '../../../../ZoeW/src/services/supabase-rtdb';

// A753 · The realtime status callback of an old subscription is generation-gated, the broadcast callback was not: a broadcast
// that a replaced subscription delivers late (a queued event after its channel was dropped and a new one subscribed) still asked
// for a delta pull. The transport also drops callbacks after unsubscribe; this guards the engine on its own (defense in depth),
// so one channel's late event never costs an extra pull from a replaced subscription.
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const hooks = () => ({ onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() });

afterEach(() => { vi.useRealTimers(); });

function fakeTransport() {
    let seq = 3;
    let deltaPulls = 0;
    const subs: { onEvent: (payload: any) => void; onStatus: (s: string) => void; live: boolean }[] = [];
    const transport = {
        ping: async () => true,
        subscribe: (_topic: string, onEvent: (payload: any) => void, onStatus: (s: string) => void) => {
            const sub = { onEvent, onStatus, live: true };
            subs.push(sub);
            Promise.resolve().then(() => onStatus('SUBSCRIBED'));
            return () => { sub.live = false; };
        },
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_pull_delta' || fn === 'zoe_pull') {
                if (args.p_since > 0) deltaPulls++;
                return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-rt', now: Date.now(),
                    rows: args.p_since === 0 ? [{ r: 'zoew_settings', k: 'seed', v: 1, s: 3 }] : [] };
            }
            throw new Error('Unexpected RPC ' + fn);
        }
    };
    return { transport, subs, deltaPulls: () => deltaPulls, bump: () => ++seq };
}

describe('A753 ៖ Supabase realtime ៖ broadcast ពី subscription ចាស់មិនទាញ delta', () => {
    it('subscription ចាស់ផ្ញើ broadcast យឺត ➜ គ្មានការទាញ · subscription បច្ចុប្បន្ន ➜ ទាញ ១', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
        const fake = fakeTransport();
        const db: any = createSupabaseDatabase(fake.transport as any, hooks() as any, { deltaPull: true, pollFallbackMs: 600000, retryStepsMs: [10], rpcTimeoutMs: 5000 });
        db.onValue(db.ref('zoew_settings'), () => {});
        try {
            db.setTenantTopic('zoe:tenant-rt');
            db.setAuthed(true, 'https://realtime-stale.supabase.co|rt-user');
            for (let i = 0; i < 400 && fake.subs.length < 1; i++) await sleep(5);
            expect(fake.subs.length, 'precondition: realtime subscribed').toBe(1);
            await sleep(50);
            fake.subs[0].onStatus('CHANNEL_ERROR');
            await vi.advanceTimersByTimeAsync(SB_REALTIME_RETRY_STEPS_MS[0] + 50);
            for (let i = 0; i < 400 && fake.subs.length < 2; i++) await sleep(5);
            expect(fake.subs.length, 'precondition: realtime re-subscribed after a channel error').toBe(2);
            expect(fake.subs[0].live, 'precondition: the first subscription was dropped').toBe(false);
            await sleep(50);
            const before = fake.deltaPulls();
            fake.subs[0].onEvent({ seq: fake.bump() });
            await sleep(80);
            expect(fake.deltaPulls() - before, 'late broadcast of the replaced subscription').toBe(0);
            fake.subs[1].onEvent({ seq: fake.bump() });
            for (let i = 0; i < 200 && fake.deltaPulls() - before < 1; i++) await sleep(5);
            expect(fake.deltaPulls() - before, 'control: the live subscription still pulls').toBe(1);
        } finally {
            db.close('test');
        }
    }, 20000);
});
