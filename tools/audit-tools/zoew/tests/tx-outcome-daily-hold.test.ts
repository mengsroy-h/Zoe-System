import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { runTransactionResolved } from '../../../../ZoeW/src/services/tx-outcome';

type Ref = { key: string | null; parent: Ref | null; path: string; toString(): string };

function makeRef(path: string): Ref {
    const parts = path.split('/').filter(Boolean);
    let node: Ref = { key: null, parent: null, path: '', toString: () => 'https://audit.firebaseio.com/' };
    parts.forEach((part, i) => {
        const at = parts.slice(0, i + 1).join('/');
        node = { key: part, parent: node, path: at, toString: () => 'https://audit.firebaseio.com/' + at };
    });
    return node;
}

function localFirstSdk(server: Record<string, any>, opts: { failListen?: Error } = {}) {
    const listening = new Map<string, number>();
    const seen: any[] = [];
    let listens = 0;
    const covered = (path: string) => [...listening.keys()].some((p) => path === p || path.startsWith(p + '/'));
    const sdk = {
        listens: () => listens,
        active: () => [...listening.values()].reduce((a, b) => a + b, 0),
        seen,
        onValue(ref: Ref, cb: (s: any) => void, err?: (e: Error) => void) {
            listens++;
            let live = true;
            queueMicrotask(() => {
                if (!live) return;
                if (opts.failListen) { if (err) err(opts.failListen); return; }
                listening.set(ref.path, (listening.get(ref.path) || 0) + 1);
                cb({ val: () => server[ref.path] ?? null });
            });
            return () => {
                if (!live) return;
                live = false;
                const n = (listening.get(ref.path) || 0) - 1;
                if (n > 0) listening.set(ref.path, n); else listening.delete(ref.path);
            };
        },
        async runTransaction(ref: Ref, fn: (v: any) => any) {
            const local = covered(ref.path) ? (server[ref.path] ?? null) : null;
            seen.push(local);
            let next = fn(local);
            if (next === undefined) return { committed: false, snapshot: { val: () => local } };
            const current = server[ref.path] ?? null;
            if (JSON.stringify(current) !== JSON.stringify(local)) {
                seen.push(current);
                next = fn(current);
                if (next === undefined) return { committed: false, snapshot: { val: () => current } };
            }
            server[ref.path] = next;
            return { committed: true, snapshot: { val: () => next } };
        }
    };
    return sdk;
}

const deduct = (v: any) => (v === null ? undefined : { ...v, codDollar: v.codDollar - 1 });

beforeEach(() => {
    firebaseState.dailyWindowFrom = '2026-10-01';
    firebaseState.dailyArchiveState = 'pending';
});
afterEach(() => {
    firebaseState.dailyWindowFrom = '';
    firebaseState.dailyArchiveState = 'idle';
});

describe('A699 ៖ transaction លើថ្ងៃក្រៅបង្អួច (Firebase ដំណើរការលើ cache មុន)', () => {
    it('⛔ ដកលុយថ្ងៃចាស់ ខណៈថ្ងៃចាស់មិនទាន់ទាញ ➜ ត្រូវឃើញតម្លៃពិត ហើយ commit (មិនមែន null ➜ បោះបង់ក្នុងម៉ាស៊ីន)', async () => {
        const server = { 'zoew_daily_revenue_cod_dod/2026-06-10': { codDollar: 5 } };
        const sdk = localFirstSdk(server);
        const result: any = await runTransactionResolved(sdk, makeRef('zoew_daily_revenue_cod_dod/2026-06-10'), deduct, undefined);
        expect(sdk.seen[0]).toEqual({ codDollar: 5 });
        expect(result.committed).toBe(true);
        expect(server['zoew_daily_revenue_cod_dod/2026-06-10']).toEqual({ codDollar: 4 });
        expect(sdk.active()).toBe(0);
    });

    it('⛔ «យករួច» ថ្ងៃចាស់ (zoew_daily_pickup_cod_dod) និងផ្លូវកូនក្រោមថ្ងៃ ➜ ឃើញតម្លៃពិតដូចគ្នា', async () => {
        const server = { 'zoew_daily_pickup_cod_dod/2026-06-10': { codDollar: 3 }, 'zoew_daily_revenue_cod_dod/2026-06-10/ded/t1': { codDollar: 2 } };
        const sdk = localFirstSdk(server);
        const a: any = await runTransactionResolved(sdk, makeRef('zoew_daily_pickup_cod_dod/2026-06-10'), deduct, undefined);
        const b: any = await runTransactionResolved(sdk, makeRef('zoew_daily_revenue_cod_dod/2026-06-10/ded/t1'), deduct, undefined);
        expect([a.committed, b.committed]).toEqual([true, true]);
        expect(sdk.active()).toBe(0);
    });

    it('ថ្ងៃក្នុងបង្អួច ឬថ្ងៃចាស់ទាញរួច (ready) ឬបង្អួចបិទ ➜ មិនភ្ជាប់អ្វីបន្ថែម', async () => {
        const server = { 'zoew_daily_revenue_cod_dod/2026-12-10': { codDollar: 5 }, 'zoew_daily_revenue_cod_dod/2026-06-10': { codDollar: 5 }, 'zoew_monthly_revenue_cod_dod/2026-06': { codDollar: 5 } };
        const sdk = localFirstSdk(server);
        await runTransactionResolved(sdk, makeRef('zoew_daily_revenue_cod_dod/2026-12-10'), (v: any) => v, undefined);
        await runTransactionResolved(sdk, makeRef('zoew_monthly_revenue_cod_dod/2026-06'), (v: any) => v, undefined);
        firebaseState.dailyArchiveState = 'ready';
        await runTransactionResolved(sdk, makeRef('zoew_daily_revenue_cod_dod/2026-06-10'), (v: any) => v, undefined);
        firebaseState.dailyArchiveState = 'pending';
        firebaseState.dailyWindowFrom = '';
        await runTransactionResolved(sdk, makeRef('zoew_daily_revenue_cod_dod/2026-06-10'), (v: any) => v, undefined);
        expect(sdk.listens()).toBe(0);
    });

    it('ការអានថ្ងៃចាស់ត្រូវបដិសេធ ➜ transaction បរាជ័យដោយកំហុសនោះ មិនដំណើរការ updater លើ null', async () => {
        const denied = Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
        const sdk = localFirstSdk({ 'zoew_daily_revenue_cod_dod/2026-06-10': { codDollar: 5 } }, { failListen: denied });
        await expect(runTransactionResolved(sdk, makeRef('zoew_daily_revenue_cod_dod/2026-06-10'), deduct, undefined)).rejects.toBe(denied);
        expect(sdk.seen).toEqual([]);
        expect(sdk.active()).toBe(0);
    });
});
