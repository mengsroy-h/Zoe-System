/**
 * A658 ៖ anchor ledger របស់ A647 (`anchorCleanupLedger()` ក្នុង `cleanupLedgerPrior()`) មិនប៉ះលុយ ហើយអ្នកហៅមិនប្រើលទ្ធផលរបស់វា
 * (អានឡើងវិញពី server ជានិច្ច) ➜ ការសរសេរ anchor ដែលកាត់កណ្តាលផ្លូវ ⛔ មិនត្រូវបន្សល់ជួរ journal ដែលរារាំងការសរសេរទាំងអស់។
 *
 * មុនកែ ៖ anchor ជា transaction មាន token `op` តែគ្មាន intent ➜ Firebase ៖ App បិទពេល anchor កំពុងផ្ញើ ➜ ឧបករណ៍ផ្សេងស្កេនថ្ងៃដដែល ➜
 * បើកវិញ ➜ recovery ឃើញ record ប្រែ គ្មាន token anchor ➜ `blocked` ➜ ការសរសេរទាំងអស់ `write_recovery_pending` រហូតដល់ «លុបការសរសេររង់ចាំ»។
 * Supabase ៖ ចម្លើយបាត់ ➜ ការផ្ញើម្តងទៀតត្រូវ rules បដិសេធ ឬ App បិទលើសបង្អួច replay (24 ម៉ោង) ➜ ជួរ tagged ➜ `recoveryBlocked`។
 * control ៖ anchor ចុះពិត តែចម្លើយបាត់ ➜ ការអានឡើងវិញឃើញ token ➜ `prior` រក្សា anchor (ភស្តុតាងសម្រាប់ resume មិនបាត់)។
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
import { acceptFixtureSession } from './helpers/accepted-session';

const HOST = 'https://shop.firebaseio.com';
const DAY = '2026-12-05';
const MONTH = '2026-12';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const TOKENLESS_DAY = { codDollar: 24, dodDollar: 0, totalCount: 1 };
const RINGED_MONTH = { codDollar: 24, dodDollar: 0, totalCount: 1, op: 'op_month_seed', ops: { op_month_seed: 1 } };
const FOREIGN_SCAN_DAY = { codDollar: 30, dodDollar: 0, totalCount: 2, op: 'op_otherscan01', ops: { op_otherscan01: 2 } };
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

describe('Firebase ៖ anchor ដែល App បិទកណ្តាលផ្លូវ មិនរារាំងការសរសេរពេលបើកវិញ', () => {
    const journalRows = () => Object.keys(localStorage).filter(k => k.startsWith('zoew_connection_writes_v1:'))
        .map(k => JSON.parse(localStorage.getItem(k)!));
    function lab(write: any, transaction: any) {
        const app = { options: { databaseURL: HOST } };
        const auth = { app, currentUser: { uid: 'A', getIdToken: async () => 'fake-token' } };
        const db = { app };
        const raw = { getAuth: () => auth, getDatabase: () => db, ref: (_db: any, path = '') => ({ toString: () => HOST + '/' + path }),
            update: write, set: write, runTransaction: transaction, deleteApp: async () => {},
            onAuthStateChanged: (a: any, cb: any) => { cb(a.currentUser); return () => {}; } };
        const sdk = withTransactionOutcomeResolution(raw);
        sdk.getAuth(app); sdk.getDatabase(app);
        Object.assign(firebaseState, { firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
            isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true, sessionExpiryCheck: 'live', authLoginOperation: null });
        appLocalStore.setItem('zoew_firebase_config', JSON.stringify(app.options));
        acceptFixtureSession();
        resetServerClock(); acceptServerClockOffset(0, null, false);
        return { sdk, db, app };
    }
    const serveRest = (day: any) => vi.stubGlobal('fetch', async (url: string) => Response.json(
        String(url).includes(`${DAILY}/${DAY}`) ? day : String(url).includes(`${MONTHLY}/${MONTH}`) ? RINGED_MONTH : null));

    async function closedMidAnchor(after: any, locks: boolean) {
        vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: true, ...(locks ? { locks: webLocks } : {}) });
        serveRest(TOKENLESS_DAY);
        let sentDailyAnchor = false;
        let holdAnchor!: (v: any) => void;
        const first = lab(vi.fn(async () => {}), (ref: any, updater: any) => {
            const next = updater(clone(TOKENLESS_DAY));
            sentDailyAnchor = String(ref.toString()).endsWith(`${DAILY}/${DAY}`) && !!next && typeof next.op === 'string' && next.op.startsWith('op_a');
            return new Promise(resolve => { holdAnchor = resolve; });
        });
        const prior = cleanupLedgerPrior(DAY).catch((e: any) => e);
        await vi.waitFor(() => expect(holdAnchor).toBeTypeOf('function'));
        for (let i = 0; i < 60; i++) await Promise.resolve();
        await first.sdk.deleteApp(first.app);
        serveRest(after);
        const second = lab(vi.fn(async () => {}), (_ref: any, updater: any) => {
            const v = updater(clone(after));
            return Promise.resolve({ committed: v !== undefined, snapshot: { val: () => v ?? after } });
        });
        const later = await verdictOf(second.sdk.set(second.sdk.ref(second.db, 'zoew_settings/exchange_rate'), 4300));
        const out = { sentDailyAnchor, later, blocked: nativeWriteRecoveryState(second.db).blocked, journalRows: journalRows().length };
        holdAnchor({ committed: false, snapshot: { val: () => TOKENLESS_DAY } });
        await prior;
        return out;
    }

    it('A658 ៖ App បិទពេល anchor ថ្ងៃកំពុងផ្ញើ ➜ ឧបករណ៍ផ្សេងស្កេនថ្ងៃនោះ ➜ បើកវិញ ការសរសេរបន្ទាប់ចុះ (មិន blocked)', async () => {
        expect(await closedMidAnchor(FOREIGN_SCAN_DAY, true)).toEqual({ sentDailyAnchor: true, later: 'sent', blocked: 0, journalRows: 0 });
    }, 30000);

    it('A658 ៖ ឧបករណ៍គ្មាន Web Locks ៖ server មិនប្រែក៏ដោយ anchor កាត់កណ្តាលផ្លូវមិនរារាំង', async () => {
        expect(await closedMidAnchor(TOKENLESS_DAY, false)).toEqual({ sentDailyAnchor: true, later: 'sent', blocked: 0, journalRows: 0 });
    }, 30000);

    it('control ៖ server មិនប្រែ + Web Locks ➜ មិន blocked (មុន និងក្រោយកែ)', async () => {
        expect(await closedMidAnchor(TOKENLESS_DAY, true)).toMatchObject({ sentDailyAnchor: true, later: 'sent', blocked: 0 });
    }, 30000);

    it('control ៖ anchor ចុះពិត តែចម្លើយបាត់ (disconnect) ➜ ការអានឡើងវិញឃើញ token ➜ prior.d រក្សា anchor · គ្មាន journal', async () => {
        vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: true, locks: webLocks });
        let landed: any = null;
        vi.stubGlobal('fetch', async (url: string) => Response.json(String(url).includes(`${DAILY}/${DAY}`) ? (landed || TOKENLESS_DAY)
            : String(url).includes(`${MONTHLY}/${MONTH}`) ? RINGED_MONTH : null));
        lab(vi.fn(async () => {}), async (_ref: any, updater: any) => {
            landed = updater(clone(landed || TOKENLESS_DAY));
            throw new Error('disconnect');
        });
        const prior: any = await cleanupLedgerPrior(DAY);
        expect(landed && landed.op).toMatch(/^op_a/);
        expect({ d: prior.d, m: prior.m, journalRows: journalRows().length })
            .toEqual({ d: [landed.op], m: ['op_month_seed'], journalRows: 0 });
    }, 30000);
});

describe('Supabase ៖ anchor ដែលចម្លើយបាត់ មិនបន្សល់ជួរ journal ដែលរារាំងវគ្គបន្ទាប់', () => {
    const makeJournal = () => {
        const rows = new Map<string, any>();
        return { rows, put: (row: any) => { rows.set(row.opId, clone(row)); return true; },
            list: (scope: string, topic: string) => [...rows.values()].filter(x => x.scope === scope && x.topic === topic),
            remove: (_scope: string, _topic: string, id: string) => rows.delete(id) };
    };
    const hooks = () => ({ onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() });
    function server(day: any, now: () => number) {
        const docs = new Map<string, any>([[`${DAILY}/${DAY}`, clone(day)], [`${MONTHLY}/${MONTH}`, clone(RINGED_MONTH)]]);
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

    async function lostAnchor(after: 'refused' | 'closed') {
        const journal = makeJournal();
        const first = server(TOKENLESS_DAY, () => Date.now());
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
        } }, hooks(), { writeJournal: journal, retryStepsMs: [5], pollFallbackMs: 600000, rpcTimeoutMs: 1000 });
        db.setTenantTopic('zoe:A'); db.setAuthed(true, 'project|user');
        await turn();
        await vi.waitFor(() => expect(db.recoveryState().recovering).toBeFalsy());
        wire(db);
        const prior = cleanupLedgerPrior(DAY).catch((e: any) => e);
        await vi.waitFor(() => expect(anchorSends).toBeGreaterThanOrEqual(after === 'refused' ? 2 : 1), { timeout: 5000 });
        if (after === 'closed') db.close('test');
        await prior;
        db.close('test');
        const leftover = [...journal.rows.values()].map(r => r.stage);
        const second = server(FOREIGN_SCAN_DAY, () => Date.now() + 3 * 86400000);
        const db2: any = createSupabaseDatabase({ subscribe: () => () => {}, ping: async () => true, rpc: async (fn: string, args: any) => {
            if (fn === 'zoe_now') return Date.now() + 3 * 86400000;
            if (fn === 'zoe_pull') return second.pull();
            if (fn === 'zoe_read') return second.read(args);
            if (fn === 'zoe_write_v2') return second.write(args);
            throw new Error('unexpected ' + fn);
        } }, hooks(), { writeJournal: journal });
        db2.setTenantTopic('zoe:A'); db2.setAuthed(true, 'project|user');
        await turn();
        const later = await verdictOf(db2.set(db2.ref('zoew_settings/exchange_rate'), 4200));
        const blocked = db2.recoveryState().blocked;
        db2.close('test');
        return { anchorSent: anchorSends >= 1, leftover, later, blocked };
    }

    it('A658 ៖ ចម្លើយ anchor បាត់ ➜ ការផ្ញើម្តងទៀតត្រូវ rules បដិសេធ ➜ វគ្គបន្ទាប់សរសេរបាន (មិន blocked)', async () => {
        expect(await lostAnchor('refused')).toEqual({ anchorSent: true, leftover: [], later: 'sent', blocked: 0 });
    }, 30000);

    it('A658 ៖ ចម្លើយ anchor បាត់ ➜ App បិទ ➜ បើកវិញក្រោយបង្អួច replay ហើយឧបករណ៍ផ្សេងស្កេនថ្ងៃនោះ ➜ មិន blocked', async () => {
        expect(await lostAnchor('closed')).toEqual({ anchorSent: true, leftover: [], later: 'sent', blocked: 0 });
    }, 30000);
});
