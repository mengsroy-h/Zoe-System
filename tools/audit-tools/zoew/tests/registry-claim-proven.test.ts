import { afterEach, describe, expect, it } from 'vitest';
import { SbNetworkError, createSupabaseDatabase } from '../../../../ZoeW/src/services/supabase-rtdb';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/registry';
import { firebaseState } from '../../../../ZoeW/src/core/state';

type Mode = 'ok' | 'drop' | 'down';

function fakeServer() {
    let mode: Mode = 'ok';
    let seq = 0;
    const docs = new Map<string, any>();
    const done = new Map<string, any>();
    const writes: string[] = [];
    const rowOf = (key: string) => {
        const [r, k] = key.split('|');
        return { r, k, v: docs.has(key) ? docs.get(key) : null, s: seq };
    };
    const apply = (args: any) => {
        const prior = done.get(args.p_op_id);
        if (prior) return Object.assign({}, prior, { replayed: true });
        const op = args.p_ops[0];
        const key = op.p[0] + '|' + op.p[1];
        const current = docs.has(key) ? docs.get(key) : null;
        if (JSON.stringify(op.x === undefined ? null : op.x) !== JSON.stringify(current)) return { ok: false, conflict: true, value: current };
        if (op.v === null) docs.delete(key); else docs.set(key, op.v);
        seq++;
        writes.push(args.p_op_id);
        const result = { ok: true, seq, docs: [rowOf(key)] };
        done.set(args.p_op_id, result);
        return result;
    };
    const transport = {
        rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_pull') {
                if (mode !== 'ok') throw new SbNetworkError('network');
                return { seq, more: false, reset: true, head: seq, tenant: 't1', now: Date.now(), rows: [...docs.keys()].map(rowOf) };
            }
            if (fn === 'zoe_now') return Date.now();
            if (fn !== 'zoe_write_v2') throw new Error('unexpected ' + fn);
            expect.soft(args.p_expected_tenant).toBe('t1');
            if (mode === 'down') {
                mode = 'ok';
                throw new SbNetworkError('timeout');
            }
            const res = apply(args);
            if (mode === 'drop') {
                mode = 'ok';
                throw new SbNetworkError('timeout');
            }
            return res;
        },
        ping: async () => true,
        subscribe: () => () => {}
    };
    return {
        transport, writes,
        dropNextReply: () => { mode = 'drop'; },
        loseNextRequest: () => { mode = 'down'; },
        foreignClaim: (key: string) => { docs.set('zoew_barcode_registry|' + key, { v: 2, intent: 'scan_other' }); seq++; },
        valueOf: (key: string) => (docs.has('zoew_barcode_registry|' + key) ? docs.get('zoew_barcode_registry|' + key) : null)
    };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function openSupabase(server: ReturnType<typeof fakeServer>) {
    const db: any = createSupabaseDatabase(server.transport as any, {
        onListenerError: () => {}, onSynced: () => {}, onForbidden: () => {}, onTxOutcomeUnknown: () => {}
    } as any, { retryStepsMs: [5, 10, 20], pollFallbackMs: 600000, rpcTimeoutMs: 1000 });
    db.setTenantTopic('zoe:t1');
    db.setAuthed(true, 'scope');
    let fired = false;
    db.onValue(db.ref('zoew_barcode_registry'), () => { fired = true; });
    for (let i = 0; i < 100 && !fired; i++) await sleep(5);
    expect(fired).toBe(true);
    const sdk = { ref: (d: any, path: string) => d.ref(path), runTransaction: (ref: any, fn: any) => ref._db.runTransaction(ref, fn) };
    firebaseState.db = db;
    firebaseState.fb = withTransactionOutcomeResolution(sdk as any) as any;
    firebaseState.authGeneration++;
    return db;
}

afterEach(() => {
    firebaseState.db = null as any;
    firebaseState.fb = null as any;
});

/** ការយកសោ Barcode មួយលើ database ពិតរបស់ App ៖ សោទំនេរ ➜ ដាក់ឈ្មោះម្ចាស់ · មានម្ចាស់ ➜ មិនសរសេរ */
async function claim(code: string, owner = { v: 2, intent: 'scan_mine' }) {
    const result: any = await firebaseState.fb!.runTransaction(firebaseState.fb!.ref(firebaseState.db!, 'zoew_barcode_registry/' + barcodeRegistryKey(code)), (current: any) => current === null ? owner : undefined);
    return { committed: result.committed, proven: result.txProven === true || result.txOutcome === undefined };
}

describe('registry claim after a lost reply (SUPABASE-2) ៖ only an op_id-proven commit counts as ours', () => {
    it('1. reply lost after the server committed ➜ the resent op_id answers ok ➜ committed and proven · one write · the key is ours', async () => {
        const server = fakeServer();
        await openSupabase(server);
        server.dropNextReply();
        expect(await claim('ZT001')).toEqual({ committed: true, proven: true });
        expect(server.writes.length).toBe(1);
        expect(server.valueOf(barcodeRegistryKey('ZT001'))).toEqual({ v: 2, intent: 'scan_mine' });
    });

    it('2. request lost, another device claims meanwhile ➜ the resend conflicts ➜ never answered as ours · the other device keeps the key', async () => {
        const server = fakeServer();
        await openSupabase(server);
        const key = barcodeRegistryKey('ZT002');
        server.loseNextRequest();
        const pending = claim('ZT002');
        server.foreignClaim(key);
        await expect(pending).rejects.toMatchObject({ code: 'DISCONNECT' });
        expect(server.writes.length).toBe(0);
        expect(server.valueOf(key)).toEqual({ v: 2, intent: 'scan_other' });
    });

    it('3. normal reply ➜ committed · key already held ➜ not committed and nothing written', async () => {
        const server = fakeServer();
        await openSupabase(server);
        expect(await claim('ZT003')).toEqual({ committed: true, proven: true });
        expect((await claim('ZT003', { v: 2, intent: 'scan_second' })).committed).toBe(false);
        expect(server.writes.length).toBe(1);
        expect(server.valueOf(barcodeRegistryKey('ZT003'))).toEqual({ v: 2, intent: 'scan_mine' });
    });
});
