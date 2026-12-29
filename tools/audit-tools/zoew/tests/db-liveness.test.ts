import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { DB_LIVENESS_PROBE_PATH, DB_LIVENESS_PROBE_TIMEOUT_MS } from '../../../../ZoeW/src/services/listener-health';
import {
    DB_LIVENESS_CYCLE_MIN_GAP_MS, DB_LIVENESS_IDLE_MS, DB_LIVENESS_SLEEP_GRACE_MS, DB_LISTENER_PROGRESS_GRACE_MS,
    attachInfoListeners, clearReconnectWatchdog, detachInfoListeners, probeDatabaseLiveness, probeDatabaseLivenessIfIdle
} from '../../../../ZoeW/src/services/connection';

import { withConnectionOwnership } from '../../../../ZoeW/src/services/connection-flow';
import { DB_OP_TIMEOUT_MS, dbOp, notifyIfSlow } from '../../../../ZoeW/src/services/network';

type Calls = { get: string[]; goOffline: number; goOnline: number; captures: any[] };

function install(getImpl: (ref: any) => any): Calls {
    const calls: Calls = { get: [], goOffline: 0, goOnline: 0, captures: [] };
    firebaseState.db = { id: 'db-1' } as any;
    firebaseState.fb = {
        ref: (db: any, path: string) => ({ db, path }),
        get: (ref: any) => { calls.get.push(ref.path); return getImpl(ref); },
        goOffline: () => { calls.goOffline++; },
        goOnline: () => { calls.goOnline++; }
    } as any;
    firebaseState.isDatabaseConnected = true;
    firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.dbLivenessProbe = null;
    firebaseState.lastDbLivenessCycleAt = 0;
    firebaseState.lastDbLivenessOkAt = 0;
    firebaseState.lastForcedReconnectAt = 0;
    dbListenerPendingPaths.clear();
    (window as any).ZoeErrors = { capture: (err: any, ctx: any) => calls.captures.push({ err, ctx }) };
    return calls;
}

const never = () => new Promise(() => {});

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-30T08:00:00Z'));
});
afterEach(() => {
    clearReconnectWatchdog();
    dbListenerPendingPaths.clear();
    firebaseState.dbLivenessProbe = null;
    delete (window as any).ZoeErrors;
    vi.clearAllTimers();
    vi.useRealTimers();
});

describe('ការវាស់ភាពរស់របស់ការតភ្ជាប់ Database (zombie socket)', () => {
    it('Server ឆ្លើយ ➜ រស់ · មិនផ្តាច់ · round trip លើ path ដែលគ្មាន listener', async () => {
        const calls = install(() => Promise.resolve({ val: () => null }));
        const verdict = await probeDatabaseLiveness('test');
        expect(verdict).toBe(true);
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
        expect(calls.goOffline).toBe(0);
        expect(firebaseState.lastDbLivenessOkAt).toBe(Date.now());
    });

    it('Server បដិសេធ (permission_denied) ➜ នៅតែជាភស្តុតាងនៃ round trip ➜ រស់', async () => {
        const calls = install(() => Promise.reject(new Error('permission_denied')));
        expect(await probeDatabaseLiveness('test')).toBe(true);
        expect(calls.goOffline).toBe(0);
    });

    it('Server មិនឆ្លើយ ➜ ផុតពិដាន ➜ ផ្តាច់ម្តង (goOffline ➜ goOnline) + Sentry zone network', async () => {
        const calls = install(never);
        const running = probeDatabaseLiveness('stall');
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS - 1);
        expect(calls.goOffline).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(await running).toBe(false);
        expect(calls.goOffline).toBe(1);
        expect(calls.goOnline).toBe(1);
        expect(calls.captures.map((c) => c.ctx.zone)).toEqual(['network']);
    });

    it('ការហៅស្របគ្នា ➜ round trip តែមួយ', async () => {
        const calls = install(() => Promise.resolve(null));
        const a = probeDatabaseLiveness('a');
        const b = probeDatabaseLiveness('b');
        expect(a).toBe(b);
        await a;
        expect(calls.get.length).toBe(1);
    });

    it('listener ទើបចាប់ផ្ដើមទាញ ➜ ទុក grace មុនវាស់', async () => {
        const calls = install(never);
        dbListenerPendingPaths.add('history');
        firebaseState.dbListenerProgressAt = Date.now();
        expect(await probeDatabaseLiveness('test')).toBe(null);
        expect(calls.get.length).toBe(0);
    });

    it('listener ដំបូងនៅ pending គ្មាន progress ➜ probe ផុតពិដាន ហើយភ្ជាប់ឡើងវិញ ដោយរក្សា pending', async () => {
        const calls = install(never);
        dbListenerPendingPaths.add('history');
        firebaseState.lastDbLivenessOkAt = Date.now();
        firebaseState.dbListenerProgressAt = 0;
        expect(await probeDatabaseLiveness('initial-fresh')).toBe(null);
        await vi.advanceTimersByTimeAsync(DB_LISTENER_PROGRESS_GRACE_MS);
        const running = probeDatabaseLiveness('initial-stalled');
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect(await running).toBe(false);
        expect(calls.goOffline).toBe(1);
        expect(calls.goOnline).toBe(1);
        expect([...dbListenerPendingPaths]).toEqual(['history']);
    });

    it('pending យូរ តែ Server ឆ្លើយ probe ➜ មិនសន្មតថាទិន្នន័យទាញចប់', async () => {
        const calls = install(() => Promise.resolve(null));
        dbListenerPendingPaths.add('history');
        firebaseState.dbListenerProgressAt = 0;
        expect(await probeDatabaseLiveness('initial-alive')).toBe(true);
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
        expect(calls.goOffline).toBe(0);
        expect([...dbListenerPendingPaths]).toEqual(['history']);
    });

    it('listener ជំនាន់ថ្មីចាប់ផ្ដើមពេល probe ចាស់នៅ pending ➜ មិន cycle ជំនាន់ថ្មី', async () => {
        const calls = install(never);
        dbListenerPendingPaths.add('history');
        firebaseState.dbListenerProgressAt = 0;
        const running = probeDatabaseLiveness('old-initial');
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
        firebaseState.dbListenerGeneration++;
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect(await running).toBe(null);
        expect(calls.goOffline).toBe(0);
    });

    it('មិនទាន់ភ្ជាប់ ➜ មិនវាស់ (ជណ្តើរភ្ជាប់ឡើងវិញជាអ្នកទទួលខុសត្រូវ)', async () => {
        const calls = install(never);
        firebaseState.isDatabaseConnected = false;
        expect(await probeDatabaseLiveness('test')).toBe(null);
        expect(calls.get.length).toBe(0);
    });

    it('Database ប្តូរកណ្តាលការវាស់ (Reconfig) ➜ សាលក្រមចាស់មិនប៉ះការតភ្ជាប់ថ្មី', async () => {
        const calls = install(never);
        const running = probeDatabaseLiveness('test');
        firebaseState.db = { id: 'db-2' } as any;
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect(await running).toBe(null);
        expect(calls.goOffline).toBe(0);
    });

    it('ការតភ្ជាប់ដាច់ដោយខ្លួនឯងកណ្តាលការវាស់ ➜ មិនផ្តាច់ស្ទួន', async () => {
        const calls = install(never);
        const running = probeDatabaseLiveness('test');
        firebaseState.isDatabaseConnected = false;
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect(await running).toBe(false);
        expect(calls.goOffline).toBe(0);
    });

    it('ការផ្តាច់ ≤ ១ ដងក្នុង DB_LIVENESS_CYCLE_MIN_GAP_MS', async () => {
        const calls = install(never);
        const first = probeDatabaseLiveness('a');
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        await first;
        firebaseState.isDatabaseConnected = true;
        const second = probeDatabaseLiveness('b');
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        await second;
        expect(calls.goOffline).toBe(1);
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_CYCLE_MIN_GAP_MS);
        firebaseState.isDatabaseConnected = true;
        const third = probeDatabaseLiveness('c');
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        await third;
        expect(calls.goOffline).toBe(2);
    });

    it('`get()` បោះ synchronous ➜ មិនបានវាស់ (មិនផ្តាច់ និងមិនបង្កើតភស្តុតាង)', async () => {
        const calls = install(() => { throw new Error('boom'); });
        expect(await probeDatabaseLiveness('test')).toBe(null);
        expect(calls.goOffline).toBe(0);
        expect(firebaseState.lastDbLivenessOkAt).toBe(0);
    });

    it('ការបដិសេធពី client មិនស្មើចម្លើយ server', async () => {
        const calls = install(() => Promise.reject(new Error('offline')));
        expect(await probeDatabaseLiveness('test')).toBe(null);
        expect(calls.goOffline).toBe(0);
        expect(firebaseState.lastDbLivenessOkAt).toBe(0);
    });

    it('វដ្ត ៦០ វិ. ៖ វាស់តែពេលមើលឃើញ និងគ្មាន round trip ក្នុង DB_LIVENESS_IDLE_MS', async () => {
        const calls = install(() => Promise.resolve(null));
        firebaseState.lastDbLivenessOkAt = Date.now();
        expect(probeDatabaseLivenessIfIdle()).toBe(null);
        vi.setSystemTime(Date.now() + DB_LIVENESS_IDLE_MS);
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        expect(probeDatabaseLivenessIfIdle()).toBe(null);
        hidden.mockReturnValue(false);
        expect(await probeDatabaseLivenessIfIdle()).toBe(true);
        expect(calls.get.length).toBe(1);
    });
});


describe('ការងារ Database យឺត', () => {
    it('dbOp ជាប់គាំងដល់ពិដាន ➜ វាស់ភាពរស់ភ្លាម · ការបដិសេធធម្មតា ➜ មិនវាស់', async () => {
        const calls = install(() => Promise.resolve({ val: () => null }));
        await expect(dbOp(Promise.reject(new Error('permission_denied')))).rejects.toThrow('permission_denied');
        await vi.advanceTimersByTimeAsync(0);
        expect(calls.get).toEqual([]);
        const stalled = expect(dbOp(never())).rejects.toThrow('stalled');
        await vi.advanceTimersByTimeAsync(DB_OP_TIMEOUT_MS - 1);
        expect(calls.get).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        await stalled;
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
    });

    it('notifyIfSlow ៖ ការងារចប់មុនពេល (ជោគជ័យ ឬបរាជ័យ) ➜ មិនប្រាប់ថាយឺត · នៅរង់ចាំ ➜ ប្រាប់ម្តង', async () => {
        const slow = () => uiState.toasts.filter((toast: any) => toast.msg === 'នៅរង់ចាំ Server').length;
        uiState.toasts = [];
        await notifyIfSlow(Promise.resolve(), 1000, 'នៅរង់ចាំ Server');
        await notifyIfSlow(Promise.reject(new Error('refused')), 1000, 'នៅរង់ចាំ Server').catch(() => {});
        await vi.advanceTimersByTimeAsync(1000);
        expect(slow()).toBe(0);
        void notifyIfSlow(never(), 1000, 'នៅរង់ចាំ Server');
        await vi.advanceTimersByTimeAsync(1000);
        expect(slow()).toBe(1);
        uiState.toasts = [];
    });
});

describe('ការវាស់ភាពរស់តាមជំនាន់ transport និងការទាញទិន្នន័យ', () => {
    it('listener ចាប់ផ្តើមទាញក្រោយ probe ➜ timeout មិនផ្តាច់ការទាញថ្មី', async () => {
        const calls = install(never);
        const running = probeDatabaseLiveness('before-sync');
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
        await vi.advanceTimersByTimeAsync(1);
        dbListenerPendingPaths.add('history');
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect({ verdict: await running, cycles: calls.goOffline, reports: calls.captures.length })
            .toEqual({ verdict: null, cycles: 0, reports: 0 });
        dbListenerPendingPaths.clear();
        const current = probeDatabaseLiveness('after-sync');
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect(await current).toBe(false);
        expect(calls.goOffline).toBe(1);
    });

    it('listener ទាញខណៈ probe ឆ្លើយពិត ➜ នៅកត់ភាពរស់ ដោយមិនផ្តាច់', async () => {
        let reply!: (value: unknown) => void;
        const calls = install(() => new Promise((resolve) => { reply = resolve; }));
        const running = probeDatabaseLiveness('before-sync');
        dbListenerPendingPaths.add('history');
        reply(null);
        expect(await running).toBe(true);
        expect(firebaseState.lastDbLivenessOkAt).toBe(Date.now());
        expect(calls.goOffline).toBe(0);
    });

    for (const backend of ['firebase', 'supabase']) {
        for (const change of ['reconnect', 'same-transport']) {
            it(backend + ' ៖ ' + change + ' មុន probe timeout ➜ ការផ្តាច់ត្រូវចង transport ដើម', async () => {
                const calls = install(never);
                const raw = firebaseState.fb;
                const app = { options: {} };
                const auth = { app, currentUser: null };
                const db = { app };
                const callbacks = new Map<string, (snapshot: unknown) => void>();
                const sdk = withConnectionOwnership({ ...raw, __supabase: backend === 'supabase',
                    getAuth: () => auth, getDatabase: () => db,
                    onValue: (ref: { path: string }, callback: (snapshot: unknown) => void) => {
                        callbacks.set(ref.path, callback);
                        return () => callbacks.delete(ref.path);
                    }, off: (ref: { path: string }) => callbacks.delete(ref.path)
                } as any);
                firebaseState.fb = sdk;
                firebaseState.auth = sdk.getAuth(app as any);
                firebaseState.db = sdk.getDatabase(app as any);
                firebaseState.dbRefConnected = sdk.ref(db as any, '.info/connected');
                firebaseState.dbRefServerTimeOffset = sdk.ref(db as any, '.info/serverTimeOffset');
                firebaseState.dbListenersFailed = false;
                firebaseState.isDatabaseInitialized = true;
                const connected = (value: boolean) => callbacks.get('.info/connected')!({ val: () => value });
                try {
                    expect(attachInfoListeners()).toBe(true);
                    connected(true);
                    const generation = sdk.connectionEpoch(firebaseState.dbRefConnected);
                    expect(generation).toBe(1);
                    const running = probeDatabaseLiveness('before-reconnect');
                    expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
                    await vi.advanceTimersByTimeAsync(1);
                    if (change === 'reconnect') connected(false);
                    connected(true);
                    expect(sdk.connectionEpoch(firebaseState.dbRefConnected)).toBe(change === 'reconnect' ? 3 : 1);
                    const recoveredAt = firebaseState.lastDbLivenessOkAt;
                    await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
                    expect({ verdict: await running, cycles: calls.goOffline, reports: calls.captures.length })
                        .toEqual(change === 'reconnect' ? { verdict: null, cycles: 0, reports: 0 }
                            : { verdict: false, cycles: 1, reports: 1 });
                    expect(firebaseState.lastDbLivenessOkAt).toBe(recoveredAt);
                    if (change === 'reconnect') {
                        const current = probeDatabaseLiveness('new-transport-stall');
                        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
                        expect(await current).toBe(false);
                        expect(calls.goOffline).toBe(1);
                    }
                } finally {
                    detachInfoListeners();
                    firebaseState.auth = null;
                    firebaseState.dbRefConnected = null;
                    firebaseState.dbRefServerTimeOffset = null;
                }
            });
        }
    }
});

describe('ទូរស័ព្ទដេកកណ្តាលការវាស់ភាពរស់', () => {
    const SLEEP_MS = 11 * 60 * 1000;

    it('ទូរស័ព្ទដេកពេល probe នៅរង់ចាំ ➜ timer ហួសពេលពេលភ្ញាក់ មិនមែនភស្តុតាង ➜ មិនផ្តាច់ មិនរាយការណ៍', async () => {
        const calls = install(never);
        const running = probeDatabaseLiveness('stall');
        vi.setSystemTime(Date.now() + SLEEP_MS);
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect({ verdict: await running, cycles: calls.goOffline, reports: calls.captures.length })
            .toEqual({ verdict: null, cycles: 0, reports: 0 });
        expect(firebaseState.dbLivenessProbe).toBe(null);
    });

    it('ក្រោយភ្ញាក់ socket ងាប់ពិត ➜ probe ថ្មីនៅតែផ្តាច់ម្តង', async () => {
        const calls = install(never);
        const slept = probeDatabaseLiveness('stall');
        vi.setSystemTime(Date.now() + SLEEP_MS);
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect(await slept).toBe(null);
        const awake = probeDatabaseLiveness('resume');
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect({ verdict: await awake, cycles: calls.goOffline, reports: calls.captures.length })
            .toEqual({ verdict: false, cycles: 1, reports: 1 });
    });

    it('ភ្ញាក់ពេល probe មុនដេកមិនទាន់ឆ្លើយ ➜ ការវាស់ពេលភ្ញាក់ចាប់ផ្តើម round trip ថ្មី មិនយកសាលក្រមចាស់', async () => {
        let replies = 0;
        const calls = install(() => (replies++ === 0 ? never() : Promise.resolve(null)));
        const slept = probeDatabaseLiveness('stall');
        vi.setSystemTime(Date.now() + SLEEP_MS);
        const awake = probeDatabaseLiveness('resume');
        expect(awake).not.toBe(slept);
        expect(await awake).toBe(true);
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH, DB_LIVENESS_PROBE_PATH]);
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect({ verdict: await slept, cycles: calls.goOffline, reports: calls.captures.length })
            .toEqual({ verdict: null, cycles: 0, reports: 0 });
        expect(firebaseState.dbLivenessProbe).toBe(null);
    });

    it('App នៅ background ពេលផុតពិដាន ➜ មិនផ្តាច់ មិនរាយការណ៍', async () => {
        const calls = install(never);
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
        try {
            const running = probeDatabaseLiveness('stall');
            hidden.mockReturnValue(true);
            await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
            expect({ verdict: await running, cycles: calls.goOffline, reports: calls.captures.length })
                .toEqual({ verdict: null, cycles: 0, reports: 0 });
        } finally { hidden.mockRestore(); }
    });

    it('នាឡិកាឧបករណ៍ថយក្រោយកណ្តាល probe ➜ មិនមែនការដេក ➜ ការហៅស្របគ្នានៅ round trip តែមួយ ហើយ timeout នៅផ្តាច់', async () => {
        const calls = install(never);
        const running = probeDatabaseLiveness('stall');
        vi.setSystemTime(Date.now() - SLEEP_MS);
        expect(probeDatabaseLiveness('save')).toBe(running);
        expect(calls.get).toEqual([DB_LIVENESS_PROBE_PATH]);
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect({ verdict: await running, cycles: calls.goOffline }).toEqual({ verdict: false, cycles: 1 });
    });

    it('timer យឺតបន្តិច (ក្នុង DB_LIVENESS_SLEEP_GRACE_MS) ➜ នៅជា socket ងាប់ ➜ ផ្តាច់', async () => {
        const calls = install(never);
        const running = probeDatabaseLiveness('stall');
        vi.setSystemTime(Date.now() + DB_LIVENESS_SLEEP_GRACE_MS);
        await vi.advanceTimersByTimeAsync(DB_LIVENESS_PROBE_TIMEOUT_MS);
        expect({ verdict: await running, cycles: calls.goOffline }).toEqual({ verdict: false, cycles: 1 });
    });
});
