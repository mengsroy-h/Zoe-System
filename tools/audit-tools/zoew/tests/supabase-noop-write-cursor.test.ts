import { describe, expect, it, vi } from 'vitest';
import { createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';

// ⛔ A747 ៖ ឧបករណ៍ B commit doc ថ្មី (seq = cursor + 1) ខណៈឧបករណ៍ A កំពុងសរសេរ ហើយការសរសេររបស់ A គ្មានអ្វីប្រែ
//    (server ឆ្លើយ seq = head ដោយមិន allocate)។ A មិនត្រូវបង្កើន cursor ពី reply នោះទេ ព្រោះវានឹងរំលង doc របស់ B ជារៀងរហូត
//    (cursor រក្សាក្នុង cache)។ ការបង្កើន cursor ពី reply អនុញ្ញាតតែពេល startSeq = cursor (server ប្រាប់ head មុនការសរសេរ)។
const TOPIC = 'zoe:tenant-noop';
const SCOPE = 'https://noop-cursor.supabase.co|noop-user';
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(fn: () => boolean, label = 'condition') {
    for (let i = 0; i < 400 && !fn(); i++) await sleep(5);
    expect(fn(), label).toBe(true);
}
const hooks = () => ({ onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() });

function engine(sendStartSeq: boolean) {
    let seq = 5;
    let deltaPulls = 0;
    let broadcast: ((payload: any) => void) | null = null;
    let remoteDuringWrite: null | { k: string; v: any } = null;
    const docs = new Map<string, { r: string; k: string; v: any; s: number }>();
    docs.set('zoew_settings/seed', { r: 'zoew_settings', k: 'seed', v: 1, s: 5 });
    const same = (a: any, b: any) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const transport = {
        ping: async () => true,
        subscribe: (_topic: string, onEvent: (payload: any) => void, onStatus: (s: string) => void) => {
            broadcast = onEvent;
            Promise.resolve().then(() => onStatus('SUBSCRIBED'));
            return () => { broadcast = null; };
        },
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_pull_delta' || fn === 'zoe_pull') {
                if (args.p_since > 0) deltaPulls++;
                const rows = [...docs.values()].filter((d) => args.p_since === 0 || d.s > args.p_since);
                return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-noop', now: Date.now(), rows };
            }
            if (fn === 'zoe_write_v2') {
                if (remoteDuringWrite) {
                    seq++;
                    const r = { r: 'zoew_settings', k: remoteDuringWrite.k, v: remoteDuringWrite.v, s: seq };
                    docs.set(r.r + '/' + r.k, r);
                    remoteDuringWrite = null;
                    if (broadcast) broadcast({ seq });
                    await sleep(15);
                }
                const head = seq;
                const changed = args.p_ops.some((op: any) => !same(docs.get(op.p[0] + '/' + op.p[1])?.v, op.v));
                const next = changed ? head + 1 : head;
                const out = args.p_ops.map((op: any) => {
                    const key = op.p[0] + '/' + op.p[1];
                    const cur = docs.get(key);
                    if (!same(cur?.v, op.v)) {
                        const row = { r: op.p[0], k: op.p[1], v: op.v, s: next };
                        docs.set(key, row);
                        return row;
                    }
                    return { r: op.p[0], k: op.p[1], v: cur ? cur.v : null, s: cur ? cur.s : 0 };
                });
                seq = next;
                if (changed && broadcast) Promise.resolve().then(() => broadcast && broadcast({ seq }));
                return { ok: true, seq: next, ...(sendStartSeq ? { startSeq: head } : {}), now: Date.now(), docs: out };
            }
            throw new Error('Unexpected RPC ' + fn);
        }
    };
    return {
        transport,
        remoteNext: (k: string, v: any) => { remoteDuringWrite = { k, v }; },
        deltaPulls: () => deltaPulls,
        resetPulls: () => { deltaPulls = 0; }
    };
}

async function scenario(sendStartSeq: boolean) {
    const fake = engine(sendStartSeq);
    const db: any = createSupabaseDatabase(fake.transport as any, hooks() as any, { deltaPull: true, pollFallbackMs: 600000, retryStepsMs: [10], rpcTimeoutMs: 5000 });
    let view: any = null;
    db.onValue(db.ref('zoew_settings'), (snap: any) => { view = snap.val(); });
    try {
        db.setTenantTopic(TOPIC);
        db.setAuthed(true, SCOPE);
        await until(() => db.isReady() && view?.seed === 1, 'initial sync');
        fake.remoteNext('fromOtherPhone', 'B');
        await db.set(db.ref('zoew_settings/absent'), null);
        await sleep(60);
        await until(() => view?.fromOtherPhone === 'B', 'other phone doc committed during our no-op write reaches this phone');
        expect(db.cursor()).toBe(6);
        fake.resetPulls();
        await db.set(db.ref('zoew_settings/mine'), 7);
        await sleep(40);
        expect(view?.mine).toBe(7);
        return { pullsAfterOwnWrite: fake.deltaPulls(), cursor: db.cursor() };
    } finally {
        db.close('test');
    }
}

describe('A747 Supabase no-op write never moves the delta cursor past another phone commit', () => {
    it('server with startSeq: no-op write does not skip the other phone doc, own write still suppresses its self-echo pull', async () => {
        const out = await scenario(true);
        expect(out.cursor).toBe(7);
        expect(out.pullsAfterOwnWrite, 'own contiguous write still advances the cursor through startSeq').toBe(0);
    });

    it('server without startSeq (before the migration is applied): no-op write still does not skip the other phone doc', async () => {
        const out = await scenario(false);
        expect(out.cursor).toBe(7);
    });
});
