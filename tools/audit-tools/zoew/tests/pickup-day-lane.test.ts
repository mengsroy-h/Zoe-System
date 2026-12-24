import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import * as pickup from '../../../../ZoeW/src/domain/pickup';

// Firebase SDK ៖ ពេល Server ឆ្លើយ datastale SDK រត់ transaction ទាំងអស់ដែលរង់ចាំលើផ្លូវដដែលឡើងវិញ ហើយផ្ញើរួមជាការសរសេរតែមួយ
// (pickupRevision +2) ➜ rules `pickupRevision === data + 1` បដិសេធទាំងអស់ (permission_denied)។ ម៉ូដែលខាងក្រោម ៖ transaction ពីរលើផ្លូវដដែល
// ពីឧបករណ៍មួយដែលត្រួតគ្នា = ការសរសេររួម ➜ ពិនិត្យ rules +1 លើតម្លៃចុងក្រោយ ដូច emulator ពិត (emu probe ៖ Promise.all + ឧបករណ៍ទីពីរ ➜ ERR permission_denied)។
const DAY = '2026-10-29', OTHER = '2026-10-30';
const clone = (value: any) => value == null ? value : JSON.parse(JSON.stringify(value));
let store: Record<string, any>, inflight: Map<string, { updaters: any[]; base: any; settle: Array<(r: any) => void>; fail: Array<(e: any) => void> }>;
let denials: number, peak: Map<string, number>, live: Map<string, number>, supabase = false;
const get = (path: string) => clone(store[path] ?? null);
function flush(path: string) {
    const batch = inflight.get(path)!; inflight.delete(path);
    let value = get(path);
    const outs: any[] = [];
    for (const updater of batch.updaters) { const next = updater(clone(value)); outs.push(next); if (next !== undefined) value = next; }
    const before = get(path);
    const plus1 = (before?.pickupRevision ?? 0) + 1 === value?.pickupRevision || !before?.pickupRevision && value?.pickupRevision === 1;
    if (outs.some((out) => out !== undefined) && !plus1) {
        denials++;
        const error = Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
        for (const fail of batch.fail) fail(error);
        return;
    }
    if (outs.some((out) => out !== undefined)) store[path] = clone(value);
    batch.settle.forEach((settle, i) => settle({ committed: outs[i] !== undefined, snapshot: { val: () => get(path) } }));
}
function sdk() {
    return {
        ...(supabase ? { __supabase: true } : {}),
        ref: (_db: any, path: string) => ({ path }),
        get: async ({ path }: any) => ({ val: () => get(path), exists: () => store[path] != null }),
        runTransaction: ({ path }: any, updater: any) => new Promise((resolve, reject) => {
            live.set(path, (live.get(path) || 0) + 1);
            peak.set(path, Math.max(peak.get(path) || 0, live.get(path)!));
            const done = (fn: any) => (value: any) => { live.set(path, live.get(path)! - 1); fn(value); };
            const batch = inflight.get(path) || { updaters: [], base: get(path), settle: [], fail: [] };
            batch.updaters.push(updater); batch.settle.push(done(resolve)); batch.fail.push(done(reject));
            if (!inflight.has(path)) { inflight.set(path, batch); setTimeout(() => flush(path), 5); }
        })
    };
}
const mark = (key: string, phone = '0960000001') => ({ key, phoneKey: phone, closed: true });
beforeEach(() => {
    store = {}; inflight = new Map(); denials = 0; peak = new Map(); live = new Map(); supabase = false; appLocalStore.clear();
    appLocalStore.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://pickup-lane.test' }));
    firebaseState.auth = { currentUser: { uid: 'user1' } } as any;
    firebaseState.db = {} as any; firebaseState.fb = sdk() as any; firebaseState.authGeneration++;
    dataState.dailyPickupData = {}; dataState.scanHistory = []; dataState.deletedItems = [];
    dbListenerFailedPaths.clear(); dbListenerPendingPaths.clear(); vi.stubGlobal('confirm', () => true);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); appLocalStore.clear(); });

it('ឧបករណ៍មួយបិទ ៦ កញ្ចប់ថ្ងៃដដែលព្រមគ្នា ➜ ការសរសេររួមត្រូវ rules បដិសេធ ➜ សាកម្តងមួយ ➜ ទាំង ៦ ចូល · ចំនួនយក ៦', async () => {
    const results = await Promise.all(['A1', 'A2', 'A3', 'A4', 'A5', 'A6'].map((key, i) => pickup.commitPickupMarks(DAY, [mark(key, '096000000' + (i % 3))], false, true)));
    expect(denials, 'លក្ខខណ្ឌមុន ៖ ម៉ូដែលរួមការសរសេរ ហើយ rules បដិសេធ').toBeGreaterThan(0);
    expect(results).toEqual([true, true, true, true, true, true]);
    expect(get('zoew_daily_pickup_cod_dod/' + DAY)).toMatchObject({ packagesPickedUp: 6, pickupResetEpoch: 0, pickedUpPhones: { '0960000000': 2, '0960000001': 2, '0960000002': 2 } });
    expect(Object.keys(get('zoew_daily_pickup_cod_dod/' + DAY).pickedUpBarcodes).sort()).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A6']);
});

it('ការបដិសេធពិត (rules បដិសេធជានិច្ច) ៖ transaction តែមួយ ➜ មិនសាកឡើងវិញ · ត្រួតគ្នា ➜ សាកតែ ១ ដង ➜ ធ្លាក់ទៅផ្លូវ journal ដូចមុន', async () => {
    store['zoew_daily_pickup_cod_dod/' + DAY] = { pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 };
    let calls = 0;
    firebaseState.fb.runTransaction = (async () => { calls++; await new Promise((r) => setTimeout(r, 5)); throw new Error('permission_denied'); }) as any;
    expect(await pickup.commitPickupMarks(DAY, [mark('F1')], false, true)).toBe(null);
    expect(calls, 'គ្មាន transaction ផ្សេងលើថ្ងៃដដែល ➜ SDK មិនអាចរួមការសរសេរ ➜ មិនសាក').toBe(1);
    calls = 0;
    expect(await Promise.all([pickup.commitPickupMarks(DAY, [mark('F2')], false, true), pickup.commitPickupMarks(DAY, [mark('F3')], false, true)])).toEqual([null, null]);
    expect(calls, 'ត្រួតគ្នា ➜ សាកម្តងក្នុងមួយ').toBe(4);
});

it('ត្រួតគ្នា ហើយ transaction មួយត្រូវបដិសេធមុន ➜ ការសាកឡើងវិញរង់ចាំ transaction ដែលនៅរត់ចប់សិន (កុំឲ្យ SDK រួមការសរសេរម្តងទៀត)', async () => {
    const path = 'zoew_daily_pickup_cod_dod/' + DAY, calls: any[] = [];
    store[path] = { pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 };
    firebaseState.fb.runTransaction = ((_ref: any, updater: any) => new Promise((resolve, reject) => {
        calls.push({
            deny: () => reject(Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' })),
            land: () => { const next = updater(get(path)); if (next !== undefined) store[path] = clone(next); resolve({ committed: next !== undefined, snapshot: { val: () => get(path) } }); }
        });
    })) as any;
    const both = Promise.all([pickup.commitPickupMarks(DAY, [mark('G1')], false, true), pickup.commitPickupMarks(DAY, [mark('G2')], false, true)]);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    calls[0].deny();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls, 'transaction ទី ២ នៅរត់ ➜ មិនទាន់សាក').toHaveLength(2);
    calls[1].land();
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    calls[2].land();
    expect(await both).toEqual([true, true]);
    expect(get(path)).toMatchObject({ pickupRevision: 3, packagesPickedUp: 2 });
});

it('ថ្ងៃផ្សេងគ្នាមិនរង់ចាំគ្នា (រត់ស្របគ្នាដូចមុន)', async () => {
    const original = firebaseState.fb.runTransaction; let overlap = 0;
    firebaseState.fb.runTransaction = ((ref: any, updater: any) => {
        const others = [...live.entries()].filter(([path, n]) => path !== ref.path && n > 0).length;
        overlap = Math.max(overlap, others);
        return original(ref, updater);
    }) as any;
    await Promise.all([pickup.commitPickupMarks(DAY, [mark('B1')], false, true), pickup.commitPickupMarks(OTHER, [mark('B2')], false, true)]);
    expect(overlap).toBe(1);
    expect(denials).toBe(0);
    expect(get('zoew_daily_pickup_cod_dod/' + DAY).packagesPickedUp).toBe(1);
    expect(get('zoew_daily_pickup_cod_dod/' + OTHER).packagesPickedUp).toBe(1);
});

it('transaction មួយបរាជ័យ មិនរារាំងការបិទបន្ទាប់លើថ្ងៃដដែល', async () => {
    const original = firebaseState.fb.runTransaction; let first = true;
    firebaseState.fb.runTransaction = ((ref: any, updater: any) => {
        if (first && ref.path.endsWith(DAY) && updater({ pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 })?.pickupRevision === 2) { first = false; return Promise.reject(Object.assign(new Error('network'), { code: 'NETWORK' })); }
        return original(ref, updater);
    }) as any;
    store['zoew_daily_pickup_cod_dod/' + DAY] = { pickupRevision: 1, pickupResetEpoch: 0, packagesPickedUp: 0 };
    const [a, b] = await Promise.all([pickup.commitPickupMarks(DAY, [mark('C1')], false, true), pickup.commitPickupMarks(DAY, [mark('C2')], false, true)]);
    expect(a).toBe(null); expect(b).toBe(true);
    expect(get('zoew_daily_pickup_cod_dod/' + DAY)).toMatchObject({ packagesPickedUp: 1, pickedUpBarcodes: { C2: '0960000001' } });
});

it('Supabase (adapter RPC) មិនឆ្លងផ្លូវរង់ចាំ ៖ transaction ត្រួតគ្នាបានដូចមុន', async () => {
    supabase = true; firebaseState.fb = sdk() as any;
    await Promise.all([pickup.commitPickupMarks(DAY, [mark('E1')], false, true), pickup.commitPickupMarks(DAY, [mark('E2')], false, true)]);
    expect(peak.get('zoew_daily_pickup_cod_dod/' + DAY)).toBe(2);
});
