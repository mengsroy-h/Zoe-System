/**
 * A658 ៖ anchor ledger របស់ A647 (`anchorCleanupLedger()` ក្នុង `cleanupLedgerPrior()`) ប្តូរតែ `op`/`ops` នៃ record ដែលមានស្រាប់
 * ហើយមិនប៉ះលុយ ➜ ជួរ journal របស់វា ⛔ មិនត្រូវរារាំងការសរសេរទាំងអស់ឡើយ ប៉ុន្តែនៅត្រូវ replay មុនគេ ពេល server នៅកាន់ base របស់វា
 * (ការសរសេរ ledger ផ្សេងនៃថ្ងៃដដែលដែល SDK Firebase គណនាលើ state ក្នុងម៉ាស៊ីនដែលមាន anchor កំពុងរង់ចាំ ពឹងលើវា)។
 *
 * មុនកែ ៖ ជួរ CAS មាន token `op` តែគ្មាន intent ➜ Firebase ៖ App បិទពេល anchor កំពុងផ្ញើ ➜ ឧបករណ៍ផ្សេងស្កេនថ្ងៃនោះ (ឬគ្មាន Web Locks) ➜
 * បើកវិញ `blocked` ➜ ការសរសេរទាំងអស់ `write_recovery_pending` រហូតដល់ «លុបការសរសេររង់ចាំ»។ Supabase ៖ ចម្លើយបាត់ ➜ ការផ្ញើម្តងទៀតត្រូវ
 * rules បដិសេធ (`unresolved`) ឬ App បិទ ហើយបើកវិញក្រោយបង្អួច replay ➜ `recoveryBlocked`។
 * control ៖ anchor ចុះពិត តែចម្លើយបាត់ ➜ `prior` រក្សា anchor · anchor ខែ (ជួរ monthly root plain ស្រាប់)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { withTransactionOutcomeResolution } from '../../../../ZoeW/src/services/tx-outcome';
import { nativeWriteRecoveryState } from '../../../../ZoeW/src/services/native-write-recovery';
import { createSupabaseDatabase, SbNetworkError, SbRpcError } from '../../../../ZoeW/src/services/supabase-rtdb';
import { dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { cleanupLedgerPrior } from '../../../../ZoeW/src/domain/cleanup';
import { commitDailyRevenueDelta } from '../../../../ZoeW/src/domain/ledger';
import { acceptFixtureSession } from './helpers/accepted-session';

const HOST = 'https://shop.firebaseio.com';
const DAY = '2026-12-05';
const MONTH = '2026-12';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const DAY_PATH = `${DAILY}/${DAY}`;
const TOKENLESS = { codDollar: 24, dodDollar: 0, totalCount: 1 };
const RINGED = { codDollar: 24, dodDollar: 0, totalCount: 1, op: 'op_seed_ring01', ops: { op_seed_ring01: 1 } };
const FOREIGN_SCAN = { codDollar: 30, dodDollar: 0, totalCount: 2, op: 'op_otherscan01', ops: { op_otherscan01: 2 } };
const clone = (v: any) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const verdictOf = (p: Promise<any>) => p.then(() => 'sent', (e: any) => e.code || e.message);
const savedFb = firebaseState.fb;
const savedDb = firebaseState.db;
const webLocks = { request: async (name: string, a: any, b?: any) => (typeof a === 'function' ? a : b)({ name }) };

beforeEach(() => {
    localStorage.clear();
    dbListenerPendingPaths.clear();
    firebaseState.authGeneration++;
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    firebaseState.fb = savedFb;
    firebaseState.db = savedDb;
});

describe('Firebase ៖ anchor ដែល App បិទកណ្តាលផ្លូវ មិនរារាំងការសរសេរ ហើយ replay មុនគេពេល server នៅដដែល', () => {
    const journalRows = () => Object.keys(localStorage).filter(k => k.startsWith('zoew_connection_writes_v1:'))
        .map(k => ({ key: k, row: JSON.parse(localStorage.getItem(k)!) }));
    const pathOf = (ref: any) => String(ref.toString()).slice(HOST.length + 1);

    /** server ក្លែង ៖ ថ្ងៃ `DAY` និង monthly root · REST អានពី server · transaction វគ្គ ១ ទុកក្នុង state ក្នុងម៉ាស៊ីន ហើយ hang (App បិទមុនចម្លើយ) ។ */
    function world(day: any, month: any) {
        const server: any = { daily: clone(day), monthly: { [MONTH]: clone(month) } };
        const get = (p: string) => (p === DAY_PATH ? server.daily : p === MONTHLY ? server.monthly : p === `${MONTHLY}/${MONTH}` ? server.monthly[MONTH] : null);
        const put = (p: string, v: any) => { if (p === DAY_PATH) server.daily = v; else if (p === MONTHLY) server.monthly = v; };
        vi.stubGlobal('fetch', async (url: string) => Response.json(clone(get(new URL(String(url)).pathname.replace(/^\//, '').replace(/\.json$/, ''))) ?? null));
        return { server, get, put };
    }
    function lab(transaction: any, extra: any = {}) {
        const app = { options: { databaseURL: HOST } };
        const auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } };
        const db = { app };
        const raw = { getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => HOST + '/' + path }),
            update: vi.fn(async () => {}), set: vi.fn(async () => {}), runTransaction: transaction, deleteApp: async () => {},
            onAuthStateChanged: (a: any, cb: any) => { cb(a.currentUser); return () => {}; }, ...extra };
        const sdk = withTransactionOutcomeResolution(raw);
        sdk.getAuth(app); sdk.getDatabase(app);
        Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
            isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, sessionExpiryCheck: 'live', authLoginOperation: null });
        firebaseState.dbRefDailyRevenue = sdk.ref(db, DAILY);
        firebaseState.dbRefMonthlyRevenue = sdk.ref(db, MONTHLY);
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify(app.options));
        acceptFixtureSession();
        resetServerClock(); acceptServerClockOffset(0, null, false);
        return { sdk, db, app };
    }
    /** វគ្គ ១ ៖ SDK គណនា transaction លើ state ក្នុងម៉ាស៊ីន (រួម write ដែលកំពុងរង់ចាំ) ហើយមិនដែលឆ្លើយ។ */
    function crashingSession(w: any) {
        const local: any = {};
        const sent: Array<{ path: string; op: any }> = [];
        const first = lab((ref: any, updater: any) => {
            const p = pathOf(ref);
            const next = updater(clone(p in local ? local[p] : w.get(p)));
            if (next !== undefined) { local[p] = next; sent.push({ path: p, op: p === MONTHLY ? next[MONTH]?.op : next.op }); }
            return new Promise(() => {});
        });
        return { first, sent };
    }
    async function reopen(w: any, locks: boolean) {
        vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: true, ...(locks ? { locks: webLocks } : {}) });
        const second = lab((ref: any, updater: any) => {
            const p = pathOf(ref);
            const v = updater(clone(w.get(p)));
            if (v !== undefined) w.put(p, clone(v));
            return Promise.resolve({ committed: v !== undefined, snapshot: { val: () => (v === undefined ? w.get(p) : v) } });
        });
        const later = await verdictOf(second.sdk.set(second.sdk.ref(second.db, 'zoew_settings/exchange_rate'), 4300));
        return { later, blocked: nativeWriteRecoveryState(second.db as any).blocked, journalRows: journalRows().length };
    }
    async function anchorThenCrash(w: any, daily: boolean, locks: boolean, meanwhile?: (run: any) => Promise<void>) {
        vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: true, ...(locks ? { locks: webLocks } : {}) });
        const run = crashingSession(w);
        cleanupLedgerPrior(DAY).catch(() => {});
        const anchorPath = daily ? DAY_PATH : MONTHLY;
        await vi.waitFor(() => expect(run.sent.some(s => s.path === anchorPath && String(s.op).startsWith('op_a'))).toBe(true));
        for (let i = 0; i < 60; i++) await Promise.resolve();
        if (meanwhile) await meanwhile(run);
        const journaled = journalRows().length;
        await run.first.sdk.deleteApp(run.first.app);
        return { run, journaled };
    }

    it('A658 ៖ anchor ថ្ងៃកំពុងផ្ញើ ➜ App បិទ ➜ ឧបករណ៍ផ្សេងស្កេនថ្ងៃនោះ ➜ បើកវិញ ការសរសេរបន្ទាប់ចុះ (មិន blocked) · server មិនប៉ះ', async () => {
        const w = world(TOKENLESS, RINGED);
        const { journaled } = await anchorThenCrash(w, true, true);
        w.server.daily = clone(FOREIGN_SCAN);
        expect({ journaled, ...(await reopen(w, true)), daily: w.server.daily })
            .toEqual({ journaled: 1, later: 'sent', blocked: 0, journalRows: 0, daily: FOREIGN_SCAN });
    }, 30000);

    it('A658 ៖ ឧបករណ៍គ្មាន Web Locks ៖ anchor កាត់កណ្តាលផ្លូវមិនរារាំង (server មិនប្រែ)', async () => {
        const w = world(TOKENLESS, RINGED);
        await anchorThenCrash(w, true, false);
        expect({ ...(await reopen(w, false)), daily: w.server.daily }).toEqual({ later: 'sent', blocked: 0, journalRows: 0, daily: TOKENLESS });
    }, 30000);

    it('A658 ៖ anchor កាត់កណ្តាលផ្លូវ ➜ បើកវិញ rules បដិសេធការអានថ្ងៃនោះ (HTTP 401) ➜ ជួរ anchor ទម្លាក់ (plain) មិន blocked · server មិនប្រែ', async () => {
        const w = world(TOKENLESS, RINGED);
        const { journaled } = await anchorThenCrash(w, true, true);
        vi.stubGlobal('fetch', async (url: string) => {
            const p = new URL(String(url)).pathname.replace(/^\//, '').replace(/\.json$/, '');
            return p === DAY_PATH ? new Response('{"error":"Permission denied"}', { status: 401 }) : Response.json(clone(w.get(p)) ?? null);
        });
        expect({ journaled, ...(await reopen(w, true)), daily: w.server.daily })
            .toEqual({ journaled: 1, later: 'sent', blocked: 0, journalRows: 0, daily: TOKENLESS });
    }, 30000);

    it('A658 ៖ server នៅដដែល + Web Locks ➜ anchor replay ពេលបើកវិញ (record ទទួល token anchor)', async () => {
        const w = world(TOKENLESS, RINGED);
        await anchorThenCrash(w, true, true);
        const out = await reopen(w, true);
        expect({ ...out, body: { ...w.server.daily, op: undefined, ops: undefined }, anchored: String(w.server.daily.op).startsWith('op_a') })
            .toEqual({ later: 'sent', blocked: 0, journalRows: 0, body: { ...TOKENLESS, op: undefined, ops: undefined }, anchored: true });
    }, 30000);

    for (const order of ['queuedAt', 'anchor-after'] as const) {
        it(`A658 (reviewer) ៖ ការសរសេរ ledger ថ្ងៃដដែលគណនាលើ anchor កំពុងរង់ចាំ ➜ App បិទ ➜ បើកវិញ ទាំងពីរ replay តាមលំដាប់ (${order})`, async () => {
            const w = world(TOKENLESS, RINGED);
            let anchorOp = '';
            const { journaled } = await anchorThenCrash(w, true, true, async (run) => {
                anchorOp = run.sent.find((s: any) => s.path === DAY_PATH).op;
                commitDailyRevenueDelta(DAY, 5, 0, 1, null, true);
                await vi.waitFor(() => expect(run.sent.some((s: any) => s.path === DAY_PATH && s.op !== anchorOp)).toBe(true));
                for (let i = 0; i < 60; i++) await Promise.resolve();
                const intent = journalRows().find(r => r.row.intent);
                expect(intent?.row.ops[0].x.op, 'W គណនាលើ state ក្នុងម៉ាស៊ីនដែលមាន anchor').toBe(anchorOp);
                if (order === 'anchor-after') localStorage.setItem(intent!.key, JSON.stringify({ ...intent!.row, queuedAt: 0 }));
            });
            expect(journaled).toBe(2);
            const out = await reopen(w, true);
            const ring = Object.keys(w.server.daily.ops || {});
            expect({ ...out, cod: w.server.daily.codDollar, count: w.server.daily.totalCount, ring: ring.length, anchored: ring.includes(anchorOp) })
                .toEqual({ later: 'sent', blocked: 0, journalRows: 0, cod: 29, count: 2, ring: 2, anchored: true });
        }, 30000);
    }

    it('control ៖ anchor ផ្ញើពេល offline + ការសរសេរ ledger W រង់ចាំពីក្រោយ ➜ ភ្ជាប់វិញ ➜ ដាច់ម្តងទៀត (disconnect) ➜ W rerun លើ server ទៅជា prepared (base គ្មាន anchor) ➜ មិន blocked · លុយត្រូវ', async () => {
        vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: true, locks: webLocks });
        const w = world(TOKENLESS, RINGED);
        const q: Record<string, any[]> = {};
        let connCb: any = null;
        const latest = (p: string) => { const items = q[p] || []; return items.length ? clone(items[items.length - 1].out) : clone(w.get(p)); };
        const run = lab((ref: any, updater: any) => {
            const p = pathOf(ref);
            return new Promise((resolve, reject) => {
                const input = latest(p);
                const out = updater(clone(input));
                if (out === undefined) { resolve({ committed: false, snapshot: { val: () => input } }); return; }
                (q[p] ||= []).push({ updater, out, resolve, reject });
            });
        }, { onValue: (ref: any, cb: any) => { if (pathOf(ref) === '.info/connected') connCb = cb; return () => {}; } });
        run.sdk.onValue(run.sdk.ref(run.db, '.info/connected'), () => {});
        connCb({ val: () => false });
        expect((run.sdk as any).connectionEpoch(run.sdk.ref(run.db, DAY_PATH))).not.toBeNull();
        cleanupLedgerPrior(DAY).catch(() => {});
        await vi.waitFor(() => expect((q[DAY_PATH] || []).length).toBe(1));
        commitDailyRevenueDelta(DAY, 5, 0, 1, null, true).catch(() => {});
        await vi.waitFor(() => expect((q[DAY_PATH] || []).length).toBe(2));
        for (let i = 0; i < 60; i++) await Promise.resolve();
        const wRow = journalRows().find(r => r.row.intent);
        expect(String(wRow?.row.ops[0].x.op)).toMatch(/^op_a/);
        connCb({ val: () => true });
        const [head, ...rest] = q[DAY_PATH];
        q[DAY_PATH] = [];
        let base = clone(w.get(DAY_PATH));
        for (const t of rest) {
            const out = t.updater(clone(base));
            if (out === undefined) t.resolve({ committed: false, snapshot: { val: () => base } });
            else { t.out = out; q[DAY_PATH].push(t); base = out; }
        }
        head.reject(new Error('disconnect'));
        for (let i = 0; i < 200; i++) await Promise.resolve();
        await new Promise(r => setTimeout(r, 50));
        const rows = journalRows().map(r => ({ intent: !!r.row.intent, xop: r.row.ops[0]?.x?.op ?? null, stage: r.row.stage }));
        expect(rows).toEqual([{ intent: true, xop: null, stage: 'prepared' }]);
        await run.sdk.deleteApp(run.app);
        const out = await reopen(w, true);
        expect({ ...out, cod: w.server.daily.codDollar, count: w.server.daily.totalCount })
            .toEqual({ later: 'sent', blocked: 0, journalRows: 0, cod: 29, count: 2 });
    }, 30000);

    it('control ៖ anchor ខែកាត់កណ្តាលផ្លូវ ➜ ខែប្រែដោយឧបករណ៍ផ្សេង ➜ មិន blocked', async () => {
        const w = world(RINGED, TOKENLESS);
        await anchorThenCrash(w, false, true);
        w.server.monthly = { [MONTH]: clone(FOREIGN_SCAN) };
        expect(await reopen(w, true)).toEqual({ later: 'sent', blocked: 0, journalRows: 0 });
    }, 30000);

    it('control ៖ anchor ចុះពិត តែចម្លើយបាត់ (disconnect) ➜ ការអានឡើងវិញឃើញ token ➜ prior.d រក្សា anchor · គ្មាន journal', async () => {
        vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: true, locks: webLocks });
        const w = world(TOKENLESS, RINGED);
        lab(async (ref: any, updater: any) => {
            const p = pathOf(ref);
            const v = updater(clone(w.get(p)));
            if (v !== undefined) w.put(p, clone(v));
            throw new Error('disconnect');
        });
        const prior: any = await cleanupLedgerPrior(DAY);
        expect(String(w.server.daily.op)).toMatch(/^op_a/);
        expect({ d: prior.d, m: prior.m, journalRows: journalRows().length }).toEqual({ d: [w.server.daily.op], m: ['op_seed_ring01'], journalRows: 0 });
    }, 30000);
});

describe('Supabase ៖ anchor ដែលចម្លើយបាត់ មិនរារាំងវគ្គបន្ទាប់', () => {
    const makeJournal = () => {
        const rows = new Map<string, any>();
        return { rows, put: (row: any) => { rows.set(row.opId, clone(row)); return true; },
            list: (scope: string, topic: string) => [...rows.values()].filter(x => x.scope === scope && x.topic === topic),
            remove: (_scope: string, _topic: string, id: string) => rows.delete(id) };
    };
    const hooks = () => ({ onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() });
    function server(day: any, now: () => number) {
        const docs = new Map<string, any>([[DAY_PATH, clone(day)], [`${MONTHLY}/${MONTH}`, clone(RINGED)]]);
        let seq = 1;
        const rows = () => [...docs.entries()].filter(([, v]) => v !== null).map(([k, v]) => ({ r: k.split('/')[0], k: k.slice(k.indexOf('/') + 1), v, s: seq }));
        return {
            docs,
            pull: () => ({ seq, more: false, reset: true, head: seq, tenant: 'A', now: now(), rows: rows() }),
            read: (args: any) => ({ docs: rows().filter(d => d.r === args.p_root && (args.p_key === null || args.p_key === d.k)) }),
            write: (args: any) => {
                for (const op of args.p_ops) {
                    const key = op.p.slice(0, 2).join('/');
                    if (op.k === 'cas' && JSON.stringify(docs.get(key) ?? null) !== JSON.stringify(op.x ?? null)) {
                        return { ok: false, conflict: true, now: now(), value: docs.get(key) ?? null };
                    }
                }
                seq++;
                const changed = args.p_ops.map((op: any) => { const key = op.p.slice(0, 2).join('/'); docs.set(key, clone(op.v ?? null));
                    return { r: op.p[0], k: op.p[1], v: docs.get(key), s: seq }; });
                return { ok: true, seq, now: now(), docs: changed };
            }
        };
    }
    function wire(db: any) {
        firebaseState.fb = {
            ref: (d: any, path: string) => d.ref(path),
            get: (ref: any) => ref._db.get(ref),
            runTransaction: (ref: any, fn: any) => ref._db.runTransaction(ref, fn),
            update: (ref: any, values: any) => ref._db.update(ref, values)
        } as any;
        firebaseState.db = db;
    }
    const turn = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };

    async function lostAnchor(after: 'refused' | 'closed', reopenAfterMs: number, foreignScan: boolean) {
        const journal = makeJournal();
        const first = server(TOKENLESS, () => Date.now());
        let anchorSends = 0;
        const db: any = createSupabaseDatabase({ subscribe: () => () => {}, ping: async () => true, rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now();
            if (fn === 'zoe_pull') return first.pull();
            if (fn === 'zoe_read') return first.read(args);
            if (fn !== 'zoe_write_v2') throw new Error('unexpected ' + fn);
            const anchor = args.p_ops.some((op: any) => op.p[0] === DAILY && op.v && String(op.v.op).startsWith('op_a'));
            if (anchor && ++anchorSends === 1) throw new SbNetworkError('rpc timed out');
            if (anchor && after === 'refused') throw new SbRpcError('new row violates rules', '42501', 403, '');
            if (anchor) throw new SbNetworkError('rpc timed out');
            return first.write(args);
        } } as any, hooks() as any, { writeJournal: journal, retryStepsMs: [5], pollFallbackMs: 600000, rpcTimeoutMs: 1000 } as any);
        db.setTenantTopic('zoe:A'); db.setAuthed(true, 'project|user');
        await turn();
        await vi.waitFor(() => expect(db.recoveryState().recovering).toBeFalsy());
        wire(db);
        const prior = cleanupLedgerPrior(DAY).catch((e: any) => e);
        await vi.waitFor(() => expect(anchorSends).toBeGreaterThanOrEqual(after === 'refused' ? 2 : 1), { timeout: 5000 });
        if (after === 'closed') db.close('test');
        await prior;
        db.close('test');
        const journaledAtCrash = journal.rows.size;
        const second = server(foreignScan ? FOREIGN_SCAN : TOKENLESS, () => Date.now() + reopenAfterMs);
        const db2: any = createSupabaseDatabase({ subscribe: () => () => {}, ping: async () => true, rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now() + reopenAfterMs;
            if (fn === 'zoe_pull') return second.pull();
            if (fn === 'zoe_read') return second.read(args);
            if (fn === 'zoe_write_v2') return second.write(args);
            throw new Error('unexpected ' + fn);
        } } as any, hooks() as any, { writeJournal: journal } as any);
        db2.setTenantTopic('zoe:A'); db2.setAuthed(true, 'project|user');
        await turn();
        const later = await verdictOf(db2.set(db2.ref('zoew_settings/exchange_rate'), 4200));
        const blocked = db2.recoveryState().blocked;
        db2.close('test');
        const daily = second.docs.get(DAY_PATH);
        return { anchorSent: anchorSends >= 1, journaledAtCrash, later, blocked, rowsAfterRecovery: journal.rows.size, anchored: String(daily?.op).startsWith('op_a') };
    }

    it('A658 ៖ ចម្លើយ anchor បាត់ ➜ ការផ្ញើម្តងទៀតត្រូវ rules បដិសេធ ➜ វគ្គបន្ទាប់សរសេរបាន (មិន blocked)', async () => {
        expect(await lostAnchor('refused', 0, true)).toEqual({ anchorSent: true, journaledAtCrash: 0, later: 'sent', blocked: 0, rowsAfterRecovery: 0, anchored: false });
    }, 30000);

    it('A658 ៖ ចម្លើយ anchor បាត់ ➜ App បិទ ➜ បើកវិញក្រោយបង្អួច replay ហើយឧបករណ៍ផ្សេងស្កេនថ្ងៃនោះ ➜ មិន blocked', async () => {
        expect(await lostAnchor('closed', 3 * 86400000, true)).toEqual({ anchorSent: true, journaledAtCrash: 1, later: 'sent', blocked: 0, rowsAfterRecovery: 0, anchored: false });
    }, 30000);

    it('A658 ៖ ចម្លើយ anchor បាត់ ➜ App បិទ ➜ បើកវិញក្នុងបង្អួច replay ហើយឧបករណ៍ផ្សេងស្កេនថ្ងៃនោះ ➜ conflict ➜ មិន blocked', async () => {
        expect(await lostAnchor('closed', 0, true)).toEqual({ anchorSent: true, journaledAtCrash: 1, later: 'sent', blocked: 0, rowsAfterRecovery: 0, anchored: false });
    }, 30000);

    it('control ៖ ចម្លើយ anchor បាត់ ➜ App បិទ ➜ បើកវិញក្នុងបង្អួច server នៅដដែល ➜ anchor replay (op_id ដដែល) ➜ record ទទួល token', async () => {
        expect(await lostAnchor('closed', 0, false)).toEqual({ anchorSent: true, journaledAtCrash: 1, later: 'sent', blocked: 0, rowsAfterRecovery: 0, anchored: true });
    }, 30000);
});
