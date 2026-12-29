import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPartialBackendFixtureValue } from './helpers/backend-fixture';
import { acceptFixtureSession } from './helpers/accepted-session';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { pickupResetAttemptId, pickupResetBatchHash, pickupResetCasText } from '../../../../ZoeW/src/domain/pickup-reset-proof';
import { executeNativePickupReset, runTransactionResolved, txPathKey, txRestUrl, txTrackResolving } from '../../../../ZoeW/src/services/tx-outcome';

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
            await Promise.resolve();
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('A699 ៖ transaction លើថ្ងៃក្រៅបង្អួច (Firebase ដំណើរការលើ cache មុន)', () => {
    it('⛔ ដកលុយថ្ងៃចាស់ ខណៈថ្ងៃចាស់មិនទាន់ទាញ ➜ ត្រូវឃើញតម្លៃពិត ហើយ commit (មិនមែន null ➜ បោះបង់ក្នុងម៉ាស៊ីន)', async () => {
        const server = { 'zoew_daily_revenue_cod_dod/2026-06-10': { codDollar: 5 } };
        const sdk = localFirstSdk(server);
        const result: any = await runTransactionResolved(sdk as any, makeRef('zoew_daily_revenue_cod_dod/2026-06-10') as any, deduct, undefined);
        expect(sdk.seen[0]).toEqual({ codDollar: 5 });
        expect(result.committed).toBe(true);
        expect(server['zoew_daily_revenue_cod_dod/2026-06-10']).toEqual({ codDollar: 4 });
        expect(sdk.active()).toBe(0);
    });

    it('⛔ «យករួច» ថ្ងៃចាស់ (zoew_daily_pickup_cod_dod) និងផ្លូវកូនក្រោមថ្ងៃ ➜ ឃើញតម្លៃពិតដូចគ្នា', async () => {
        const server = { 'zoew_daily_pickup_cod_dod/2026-06-10': { codDollar: 3 }, 'zoew_daily_revenue_cod_dod/2026-06-10/ded/t1': { codDollar: 2 } };
        const sdk = localFirstSdk(server);
        const a: any = await runTransactionResolved(sdk as any, makeRef('zoew_daily_pickup_cod_dod/2026-06-10') as any, deduct, undefined);
        const b: any = await runTransactionResolved(sdk as any, makeRef('zoew_daily_revenue_cod_dod/2026-06-10/ded/t1') as any, deduct, undefined);
        expect([a.committed, b.committed]).toEqual([true, true]);
        expect(sdk.active()).toBe(0);
    });

    it('ថ្ងៃក្នុងបង្អួច ឬថ្ងៃចាស់ទាញរួច (ready) ឬបង្អួចបិទ ➜ មិនភ្ជាប់អ្វីបន្ថែម', async () => {
        const server = { 'zoew_daily_revenue_cod_dod/2026-12-10': { codDollar: 5 }, 'zoew_daily_revenue_cod_dod/2026-06-10': { codDollar: 5 }, 'zoew_monthly_revenue_cod_dod/2026-06': { codDollar: 5 } };
        const sdk = localFirstSdk(server);
        await runTransactionResolved(sdk as any, makeRef('zoew_daily_revenue_cod_dod/2026-12-10') as any, (v: any) => v, undefined);
        await runTransactionResolved(sdk as any, makeRef('zoew_monthly_revenue_cod_dod/2026-06') as any, (v: any) => v, undefined);
        firebaseState.dailyArchiveState = 'ready';
        await runTransactionResolved(sdk as any, makeRef('zoew_daily_revenue_cod_dod/2026-06-10') as any, (v: any) => v, undefined);
        firebaseState.dailyArchiveState = 'pending';
        firebaseState.dailyWindowFrom = '';
        await runTransactionResolved(sdk as any, makeRef('zoew_daily_revenue_cod_dod/2026-06-10') as any, (v: any) => v, undefined);
        expect(sdk.listens()).toBe(0);
    });

    it('ការអានថ្ងៃចាស់ត្រូវបដិសេធ ➜ transaction បរាជ័យដោយកំហុសនោះ មិនដំណើរការ updater លើ null', async () => {
        const denied = Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
        const sdk = localFirstSdk({ 'zoew_daily_revenue_cod_dod/2026-06-10': { codDollar: 5 } }, { failListen: denied });
        await expect(runTransactionResolved(sdk as any, makeRef('zoew_daily_revenue_cod_dod/2026-06-10') as any, deduct, undefined)).rejects.toBe(denied);
        expect(sdk.seen).toEqual([]);
        expect(sdk.active()).toBe(0);
    });

    it('⛔ រង់ចាំ transaction មុនលើផ្លូវដដែល ពេលនោះការទាញថ្ងៃចាស់បរាជ័យ ➜ ពិនិត្យការភ្ជាប់ថ្ងៃម្តងទៀតមុនដំណើរការ', async () => {
        firebaseState.firebaseConfig = { databaseURL: 'https://audit.firebaseio.com' };
        firebaseState.dailyArchiveState = 'ready';
        const path = 'zoew_daily_revenue_cod_dod/2026-06-10';
        const server = { [path]: { codDollar: 5 } };
        const sdk = localFirstSdk(server);
        const ref = makeRef(path);
        const release = txTrackResolving(txPathKey(txRestUrl(ref)), new Error('disconnect'));
        const run: any = runTransactionResolved(sdk as any, ref as any, deduct, undefined);
        await Promise.resolve();
        firebaseState.dailyArchiveState = 'failed';
        release();
        const result: any = await run;
        expect(sdk.seen[0]).toEqual({ codDollar: 5 });
        expect(result.committed).toBe(true);
        expect(server[path]).toEqual({ codDollar: 4 });
        expect(sdk.active()).toBe(0);
        firebaseState.firebaseConfig = null;
    });

    it('⛔ សម្អាត «យករួច» ថ្ងៃចាស់ (Firebase) ខណៈថ្ងៃចាស់មិនទាន់ទាញ ➜ ឃើញតម្លៃពិត ហើយ commit · អានបដិសេធ ➜ មិនទាន់ផ្ញើ', async () => {
        vi.stubGlobal('crypto', webcrypto);
        const scope = 'https://demo-reset-project.firebaseio.com';
        const tenant = 'demo-reset-project';
        const actorUid = 'native-owner';
        const day = '2026-06-10';
        const basis = { packagesPickedUp: 1, pickedUpPhones: { synthetic: 1 }, pickedUpBarcodes: { SYNTHETIC_1: 'synthetic' }, pickupRevision: 4, pickupResetEpoch: 2 };
        const desired = { packagesPickedUp: 0, pickedUpPhones: null, pickedUpBarcodes: null, pickupRevision: 5, pickupResetEpoch: 3 };
        firebaseState.firebaseConfig = { databaseURL: scope };
        setPartialBackendFixtureValue(firebaseState, 'auth', { currentUser: { uid: actorUid, getIdToken: vi.fn(async () => 'synthetic-token') } });
        appLocalStore.clear();
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: scope }));
        acceptFixtureSession();
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(server[path]), { status: 200 })));
        const batchId = 'synthetic-batch';
        const context = { v: 1, scope, batchId, batchHash: await pickupResetBatchHash(tenant, scope, actorUid, batchId, [day]), dayId: batchId + ':' + day, day, nonce: 'synthetic-nonce' };
        const casText = pickupResetCasText(day, basis, desired);
        const request = { tenant, actorUid, context, casText, attemptId: await pickupResetAttemptId(tenant, actorUid, context, casText) };
        const path = 'zoew_daily_pickup_cod_dod/' + day;
        const server: Record<string, any> = { [path]: basis };
        const ref = { ...makeRef(path), toString: () => scope + '/' + path };
        const owner = { tenant, actorUid, tokenRealm: async () => tenant };
        const refused = localFirstSdk(server, { failListen: new Error('permission_denied') });
        await expect(executeNativePickupReset(refused as any, ref as any, request as any, () => true, owner)).rejects.toMatchObject({ txOutcome: 'not-applied' });
        expect(refused.seen).toEqual([]);
        expect(server[path]).toEqual(basis);
        const sdk = localFirstSdk(server);
        const result: any = await executeNativePickupReset(sdk as any, ref as any, request as any, () => true, owner);
        expect(sdk.seen[0]).toEqual(basis);
        expect(result.committed).toBe(true);
        expect(server[path]).toMatchObject(desired);
        expect(sdk.active()).toBe(0);
        firebaseState.firebaseConfig = null;
    });
});

describe('A700 ៖ ការរង់ចាំថ្ងៃចាស់ មិនជាប់គាំងពេលប្តូរវគ្គ', () => {
    it('⛔ snapshot ថ្ងៃចាស់មិនទាន់មក ហើយវគ្គប្តូរ (ចាកចេញ · ប្តូរហាង) ➜ transaction បដិសេធ CONNECTION_SCOPE_CHANGED · updater មិនរត់ · listener ដក', async () => {
        let offs = 0;
        const sdk = {
            onValue: vi.fn(() => () => { offs++; }),
            runTransaction: vi.fn(async () => ({ committed: true, snapshot: { val: () => null } }))
        };
        const updater = vi.fn(deduct);
        let settled: any = null;
        const run = Promise.resolve(runTransactionResolved(sdk as any, makeRef('zoew_daily_revenue_cod_dod/2026-06-10') as any, updater, undefined))
            .then((v) => { settled = { v }; }, (e) => { settled = { e }; });
        await Promise.resolve();
        expect(sdk.onValue).toHaveBeenCalledTimes(1);
        expect(settled, 'មុនប្តូរវគ្គ ៖ នៅរង់ចាំ snapshot').toBeNull();
        firebaseState.authGeneration++;
        await run;
        expect(settled?.e?.code, 'ប្តូរវគ្គ ➜ បដិសេធ មិនជាប់គាំងរហូត').toBe('CONNECTION_SCOPE_CHANGED');
        expect(settled.e.txOutcome).toBe('not-applied');
        expect(updater).not.toHaveBeenCalled();
        expect(sdk.runTransaction).not.toHaveBeenCalled();
        expect(offs, 'listener ថ្ងៃចាស់ត្រូវដក').toBe(1);
    });
});
