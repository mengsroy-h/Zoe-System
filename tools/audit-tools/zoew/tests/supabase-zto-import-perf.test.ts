import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as clock from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { importZtoListRows } from '../../../../ZoeW/src/features/zto-list-sync';
import { clearZtoPickupStatusStore, getZtoPickupVerdict, ztoVerdictCandidate } from '../../../../ZoeW/src/features/zto-status';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import { createSupabaseDatabase, getAt, SbNetworkError, SbRpcError, setAt, canonicalJson } from '../../../../ZoeW/src/services/supabase-rtdb';
import { createSupabaseSdk } from '../../../../ZoeW/src/services/supabase-sdk';
import { acceptFixtureSession } from './helpers/accepted-session';

const REPO = path.resolve(__dirname, '../../../..');
const H = 'zoew_scan_history_cod_dod';
const T = 'zoew_recently_deleted_cod_dod';
const D = 'zoew_daily_revenue_cod_dod';
const M = 'zoew_monthly_revenue_cod_dod';
const P = 'zoew_daily_pickup_cod_dod';
const C = 'zoew_daily_collected_cod_dod';
const SB_URL = 'https://zto-import-perf.supabase.co';
const TOPIC = 'zoe:tenant-perf';
const SCOPE = SB_URL + '|perf-user';
const DAY = '2026-11-22';
const NOW = Date.UTC(2026, 10, 22, 3, 0, 0);

const copy = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function until(fn: () => boolean, label = 'condition') {
    for (let i = 0; i < 400 && !fn(); i++) await sleep(5);
    expect(fn(), label).toBe(true);
}

const hooks = () => ({ onListenerError: vi.fn(), onSynced: vi.fn(), onForbidden: vi.fn(), onTxOutcomeUnknown: vi.fn() });

describe('Supabase ZTO import performance & contention regressions', () => {
    it('1. per-tab write gate serializes concurrent zoe_write_v2 calls without blocking zoe_read or retry backoff', async () => {
        let seq = 1;
        let inFlightWrites = 0;
        let maxInFlightWrites = 0;
        let readsDuringWrite = 0;
        let failFirstNetwork = true;
        const transport = {
            ping: async () => true,
            subscribe: () => () => {},
            rpc: async (fn: string, args: any) => {
                if (fn === 'zoe_now') return Date.now();
                if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') {
                    return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-perf', now: Date.now(), rows: [] };
                }
                if (fn === 'zoe_read') {
                    if (inFlightWrites > 0) readsDuringWrite++;
                    return { docs: [], now: Date.now() };
                }
                if (fn === 'zoe_write_v2') {
                    inFlightWrites++;
                    maxInFlightWrites = Math.max(maxInFlightWrites, inFlightWrites);
                    try {
                        await sleep(25);
                        if (failFirstNetwork && args.p_ops?.[0]?.p?.[1] === 'w0') {
                            failFirstNetwork = false;
                            throw new SbNetworkError('transient');
                        }
                        seq++;
                        const docs = args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: seq }));
                        return { ok: true, seq, docs, now: Date.now() };
                    } finally {
                        inFlightWrites--;
                    }
                }
                throw new Error('Unexpected RPC ' + fn);
            }
        };
        const db: any = createSupabaseDatabase(transport, hooks(), { retryStepsMs: [40], pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
        try {
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await until(() => db.isReady(), 'db ready');
            const writes = Promise.all([
                db.set(db.ref('zoew_settings/w0'), 1),
                db.set(db.ref('zoew_settings/w1'), 2),
                db.set(db.ref('zoew_settings/w2'), 3),
                db.runTransaction(db.ref('zoew_settings/w3'), () => 4)
            ]);
            await sleep(10);
            await db.get(db.ref('zoew_settings/probe'));
            await writes;
            expect(maxInFlightWrites, 'tab sends at most 1 zoe_write_v2 at a time so workers do not burn Postgres 8s statement_timeout waiting on tenant FOR UPDATE').toBe(1);
            expect(readsDuringWrite, 'zoe_read is not blocked behind the write gate').toBeGreaterThanOrEqual(1);
        } finally {
            db.close('test');
        }
    });

    it('2. Realtime self-echo broadcasts (both after and racing before HTTP reply) do not trigger redundant zoe_pull_delta, while remote writes still sync immediately', async () => {
        let seq = 5;
        let deltaPulls = 0;
        let broadcast: ((payload: any) => void) | null = null;
        let raceBeforeReply = false;
        const docs = new Map<string, { r: string; k: string; v: any; s: number }>();
        docs.set('zoew_settings/seed', { r: 'zoew_settings', k: 'seed', v: 1, s: 5 });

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
                    return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-perf', now: Date.now(), rows };
                }
                if (fn === 'zoe_write_v2') {
                    seq++;
                    const out = args.p_ops.map((op: any) => {
                        const row = { r: op.p[0], k: op.p[1], v: op.v, s: seq };
                        docs.set(row.r + '/' + row.k, row);
                        return row;
                    });
                    if (raceBeforeReply && broadcast) {
                        broadcast({ seq });
                        await sleep(15);
                    }
                    const reply = { ok: true, seq, docs: out, now: Date.now() };
                    if (!raceBeforeReply && broadcast) Promise.resolve().then(() => broadcast && broadcast({ seq }));
                    return reply;
                }
                throw new Error('Unexpected RPC ' + fn);
            }
        };

        const db: any = createSupabaseDatabase(transport, hooks(), { deltaPull: true, pollFallbackMs: 600000, retryStepsMs: [10], rpcTimeoutMs: 5000 });
        let settingsView: any = null;
        db.onValue(db.ref('zoew_settings'), (snap: any) => { settingsView = snap.val(); });
        try {
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await until(() => db.isReady() && settingsView?.seed === 1, 'initial sync');
            deltaPulls = 0;

            for (let i = 0; i < 6; i++) {
                raceBeforeReply = i >= 3;
                await db.set(db.ref('zoew_settings/k' + i), i);
                await sleep(15);
            }
            await sleep(40);
            expect(deltaPulls, 'contiguous own writes advance cursor and suppress self-echo zoe_pull_delta').toBe(0);
            expect(db.cursor()).toBe(11);

            seq++;
            docs.set('zoew_settings/remote1', { r: 'zoew_settings', k: 'remote1', v: 'from-other-device', s: seq });
            broadcast!({ seq });
            await until(() => settingsView?.remote1 === 'from-other-device', 'idle remote write syncs');
            expect(deltaPulls).toBe(1);

            // Another device commits seq+1 while our own write commits seq+2 -> gap detected -> sync pulls remote2.
            seq++;
            docs.set('zoew_settings/remote2', { r: 'zoew_settings', k: 'remote2', v: 'concurrent-other', s: seq });
            broadcast!({ seq });
            raceBeforeReply = true;
            await db.set(db.ref('zoew_settings/mineAfterGap'), 99);
            await until(() => settingsView?.remote2 === 'concurrent-other', 'remote write interleaved with own write still syncs');
            expect(settingsView?.mineAfterGap).toBe(99);
        } finally {
            db.close('test');
        }
    });

    it('3. db.get() returning an unchanged doc at the same seq does not re-serialize an entire large root listener', async () => {
        let siblingReads = 0;
        const counted = (i: number) => {
            const o: any = {};
            Object.defineProperty(o, 'x', { enumerable: true, get() { if (i > 0) siblingReads++; return i; } });
            return o;
        };
        const bigDocs: any[] = [];
        for (let i = 0; i < 50; i++) bigDocs.push({ r: 'big', k: 'd' + i, v: counted(i), s: i + 1 });
        let d0Value: any = { x: 0 };
        let d0Seq = 1;

        const transport = {
            ping: async () => true,
            subscribe: () => () => {},
            rpc: async (fn: string, args: any) => {
                if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') {
                    return { seq: 50, more: false, reset: true, head: 50, tenant: 'tenant-perf', now: Date.now(), rows: bigDocs };
                }
                if (fn === 'zoe_read' && args.p_root === 'big' && args.p_key === 'd0') {
                    return { docs: [{ r: 'big', k: 'd0', v: d0Value, s: d0Seq }], now: Date.now() };
                }
                throw new Error('Unexpected RPC ' + fn);
            }
        };
        const db: any = createSupabaseDatabase(transport, hooks(), { pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
        const seen: any[] = [];
        db.onValue(db.ref('big'), (s: any) => seen.push(s.val()));
        try {
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await until(() => seen.length === 1, 'initial big view');
            siblingReads = 0;
            const snap = await db.get(db.ref('big/d0'));
            expect(snap.val()).toEqual({ x: 0 });
            expect(siblingReads, 'unchanged db.get() at same seq does not mark big root dirty and re-serialize 49 siblings').toBe(0);
            expect(seen.length).toBe(1);

            d0Value = { x: 999 };
            d0Seq = 51;
            const updated = await db.get(db.ref('big/d0'));
            expect(updated.val()).toEqual({ x: 999 });
            expect(seen.length).toBe(2);
            expect(seen[1].d0).toEqual({ x: 999 });
        } finally {
            db.close('test');
        }
    });

    describe('4. born-closed ZTO import on Supabase uses zoe_find_barcode_holders instead of full-table zoe_read', () => {
        let sessions: any[] = [];
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(NOW);
            vi.spyOn(clock, 'getServerNow').mockReturnValue(NOW);
            vi.stubGlobal('crypto', webcrypto);
            vi.stubGlobal('confirm', () => true);
            vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
            localStorage.clear();
            clearZtoPickupStatusStore();
            dbListenerFailedPaths.clear();
            dbListenerPendingPaths.clear();
            localStorage.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' }));
            (window as any).ZoeErrors = { capture: vi.fn() };
            sessions = [];
        });
        afterEach(async () => {
            for (const s of sessions) s.db.close('test');
            firebaseState.authGeneration++;
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
            vi.useRealTimers();
            delete (window as any).ZoeErrors;
        });

        async function runBornClosedSupabase(options: { missingRpc?: boolean; duplicateTrash?: boolean } = {}) {
            let seq = 10;
            const tree: Record<string, Record<string, any>> = { [H]: {}, [T]: {}, [D]: {}, [M]: {}, [P]: {}, [C]: {}, zoew_barcode_registry: {} };
            const docSeq = new Map<string, number>();
            for (let i = 0; i < 40; i++) {
                const code = 'OLDHIST' + i;
                tree[H]['old_' + i] = { id: 'old_' + i, phone: '012000' + String(i).padStart(3, '0'), scanDate: '2026-11-20', createdAt: NOW - 86400000, count: 1, cod: 1, dod: 0, price: 1, isClosed: false, barcodes: [{ code, cod: 1, dod: 0, isClosed: false, createdAt: NOW - 86400000 }] };
                docSeq.set(H + '/old_' + i, 5);
            }
            if (options.duplicateTrash) {
                tree[T]['dup_trash'] = { id: 'dup_trash', phone: '012999888', scanDate: DAY, createdAt: NOW, trashReason: 'pickup', trashGeneration: 1, barcodes: [{ code: 'BORN_SB_001', cod: 5, dod: 0, isClosed: true, createdAt: NOW }] };
                docSeq.set(T + '/dup_trash', 6);
            }
            const fullRootReads: string[] = [];
            let holderRpcCalls = 0;
            let maxInFlightWrites = 0;
            let inFlightWrites = 0;
            let deltaPulls = 0;
            let broadcast: ((p: any) => void) | null = null;
            const docOf = (r: string, k: string) => ({ r, k, v: tree[r]?.[k] ?? null, s: docSeq.get(r + '/' + k) || 1 });

            const transport: any = {
                ping: async () => true,
                subscribe: (_topic: string, onEvent: (p: any) => void, onStatus: (s: string) => void) => {
                    broadcast = onEvent;
                    Promise.resolve().then(() => onStatus('SUBSCRIBED'));
                    return () => { broadcast = null; };
                },
                rpc: async (fn: string, args: any) => {
                    if (fn === 'zoe_now') return NOW;
                    if (fn === 'zoe_pull_delta' || fn === 'zoe_pull') {
                        if (args.p_since > 0) deltaPulls++;
                        const rows: any[] = [];
                        for (const r of Object.keys(tree)) for (const k of Object.keys(tree[r] || {})) {
                            const d = docOf(r, k);
                            if (args.p_since === 0 || d.s > args.p_since) rows.push(d);
                        }
                        return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-perf', now: NOW, rows };
                    }
                    if (fn === 'zoe_read') {
                        if (args.p_key === null && (args.p_root === H || args.p_root === T)) fullRootReads.push(args.p_root);
                        const keys = args.p_key ? [args.p_key] : Object.keys(tree[args.p_root] || {});
                        return { now: NOW, docs: keys.filter((k) => tree[args.p_root]?.[k] !== undefined).map((k) => docOf(args.p_root, k)) };
                    }
                    if (fn === 'zoe_find_barcode_holders') {
                        holderRpcCalls++;
                        if (options.missingRpc) throw new SbRpcError('Could not find function', 'PGRST202', 404, '');
                        const matched: any[] = [];
                        for (const root of [H, T]) {
                            for (const [k, item] of Object.entries(tree[root] || {})) {
                                const list = Array.isArray(item?.barcodes) ? item.barcodes : Object.values(item?.barcodes || {});
                                if (list.some((b: any) => b?.code === args.p_code)) matched.push(docOf(root, k));
                            }
                        }
                        return { now: NOW, docs: matched };
                    }
                    if (fn === 'zoe_write_v2') {
                        inFlightWrites++;
                        maxInFlightWrites = Math.max(maxInFlightWrites, inFlightWrites);
                        try {
                            await sleep(5);
                            let draft: any = copy(tree);
                            const touched = new Set<string>();
                            for (const op of args.p_ops) {
                                const p = op.p as string[];
                                if (op.k === 'cas') {
                                    const cur = getAt(draft, p);
                                    if (canonicalJson(cur) !== canonicalJson(op.x === undefined ? null : op.x)) {
                                        return { ok: false, conflict: true, now: NOW, value: cur };
                                    }
                                    draft = setAt(draft, p, op.v) || {};
                                } else if (op.k === 'inc') {
                                    const cur = getAt(draft, p);
                                    draft = setAt(draft, p, (typeof cur === 'number' ? cur : 0) + op.d) || {};
                                } else {
                                    draft = setAt(draft, p, op.v) || {};
                                }
                                if (p.length === 1) {
                                    for (const k of new Set([...Object.keys(tree[p[0]] || {}), ...Object.keys(draft[p[0]] || {})])) touched.add(p[0] + '/' + k);
                                } else touched.add(p[0] + '/' + p[1]);
                            }
                            Object.keys(tree).forEach((k) => delete tree[k]);
                            Object.assign(tree, draft);
                            seq++;
                            for (const tk of touched) docSeq.set(tk, seq);
                            if (broadcast) broadcast({ seq });
                            return { ok: true, seq, now: NOW, docs: [...touched].map((tk) => docOf(tk.split('/')[0], tk.split('/')[1])) };
                        } finally {
                            inFlightWrites--;
                        }
                    }
                    throw new Error('Unexpected RPC ' + fn);
                }
            };

            const sdk: any = createSupabaseSdk(() => transport, {
                onListenerError: vi.fn(), onAccountBlocked: vi.fn(), onTxOutcomeUnknown: vi.fn(),
                docsCache: null, writeJournal: null, dbOptions: { deltaPull: true, pollFallbackMs: 600000, retryStepsMs: [10], rpcTimeoutMs: 5000 }
            });
            const app = sdk.initializeApp({ supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' });
            const auth = { app, currentUser: { uid: 'perf-user', getIdToken: async () => 'tok' }, _account: { tenant_id: 'tenant-perf' }, _transport: transport, _verifyAccount: async () => null };
            app._auth = auth;
            app._tenantTopic = TOPIC;
            firebaseState.auth = auth as any;
            firebaseState.firebaseConfig = app.options;
            acceptFixtureSession();
            const db = sdk.getDatabase(app);
            sessions.push({ db });
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await until(() => db.isReady(), 'sb ready');
            deltaPulls = 0;

            firebaseState.authGeneration++;
            Object.assign(firebaseState, {
                firebaseConfig: app.options, fb: sdk, auth, db, isDatabaseInitialized: true,
                isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true,
                serverClockTrusted: true, hasEverConnectedToDatabase: true, serverTimeOffsetMs: 0,
                sessionExpiryCheck: 'live', authLoginOperation: null
            });
            acceptFixtureSession();
            for (const [field, p] of Object.entries({ dbRefHistory: H, dbRefDeleted: T, dbRefDailyRevenue: D, dbRefMonthlyRevenue: M, dbRefDailyPickup: P, dbRefDailyCollected: C })) {
                (firebaseState as any)[field] = sdk.ref(db, p);
            }
            dataState.scanHistory = Object.values(copy(tree[H]));
            dataState.deletedItems = [];
            dataState.dailyRevenueData = {}; dataState.monthlyRevenueData = {};
            dataState.dailyPickupData = {}; dataState.dailyCollectedData = {}; uiState.toasts = [];
            ztoState.ztoListSyncInFlight = false;
            ztoState.ztoListSyncResult = {
                verifiedAt: NOW, verifiedServerAt: NOW, palm: false, signedRows: [], from: DAY, to: DAY, total: 4,
                rows: [0, 1, 2, 3].map((i) => ({
                    barcode: 'BORN_SB_00' + (i + 1), phone: '01299988' + i, cod: 5, dod: 0,
                    at: DAY + ' 10:0' + i + ':00', ztoClosed: true, skip: '', from: 'fixture'
                }))
            } as any;
            await importZtoListRows();
            return { tree, fullRootReads, holderRpcCalls, maxInFlightWrites, deltaPulls };
        }

        it('commits 4 concurrent born-closed rows with 0 full-root reads, 0 self-echo delta pulls, and serialized writes', async () => {
            const res = await runBornClosedSupabase();
            expect(res.holderRpcCalls).toBe(4);
            expect(res.fullRootReads).toEqual([]);
            expect(res.maxInFlightWrites).toBe(1);
            expect(res.deltaPulls).toBe(0);
            expect(res.tree[D]?.[DAY]).toEqual({ codDollar: 20, dodDollar: 0, totalCount: 4 });
            expect(res.tree[M]?.['2026-11']).toMatchObject({ codDollar: 20, dodDollar: 0, totalCount: 4 });
            expect(res.tree[P]?.[DAY]?.packagesPickedUp).toBe(4);
            expect(Object.keys(res.tree[C]?.[DAY] || {}).sort()).toEqual(['BORN_SB_001', 'BORN_SB_002', 'BORN_SB_003', 'BORN_SB_004']);
            expect(createScanEvidenceJournal(localStorage, 2).list(pendingScanScope())).toEqual([]);
            const bcList = (r: any) => (Array.isArray(r?.barcodes) ? r.barcodes : Object.values(r?.barcodes || {}));
            const item: any = Object.values(res.tree[H]).find((r: any) => bcList(r).some((b: any) => b?.code === 'BORN_SB_001'));
            const bc = bcList(item).find((b: any) => b?.code === 'BORN_SB_001');
            expect(getZtoPickupVerdict('BORN_SB_001', ztoVerdictCandidate(item, bc))?.closed).toBe(true);
        }, 20000);

        it('negative control: duplicate holder returned by zoe_find_barcode_holders still HOLDs', async () => {
            const res = await runBornClosedSupabase({ duplicateTrash: true });
            expect(res.fullRootReads).toEqual([]);
            const held = createScanEvidenceJournal(localStorage, 2).list(pendingScanScope());
            expect(held.some((entry) => entry.barcode === 'BORN_SB_001' && entry.phase === 'hold')).toBe(true);
            expect(res.tree[C]?.[DAY]?.BORN_SB_001).toBeUndefined();
            expect(res.tree[C]?.[DAY]?.BORN_SB_002).toEqual({ c: 5, d: 0 });
        }, 20000);

        it('backward compatibility: PGRST202 on older Supabase DB transparently falls back to full-root zoe_read once', async () => {
            const res = await runBornClosedSupabase({ missingRpc: true });
            expect(res.holderRpcCalls, 'caches PGRST202 fallback after first miss').toBe(1);
            expect(res.fullRootReads.length).toBeGreaterThanOrEqual(8);
            expect(res.tree[D]?.[DAY]).toEqual({ codDollar: 20, dodDollar: 0, totalCount: 4 });
            expect(createScanEvidenceJournal(localStorage, 2).list(pendingScanScope())).toEqual([]);
        }, 20000);
    });

    it('5. SQL performance migrations preserve guards, exact AST fast paths, and non-colliding mutation anchors', () => {
        const migDir = path.join(REPO, 'supabase', 'migrations');
        const files = fs.readdirSync(migDir).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
        const perfFile = files.find((f) => f.endsWith('_zoe_write_perf.sql'));
        const deltaPerfFile = files.find((f) => f.endsWith('_zoe_daily_delta_perf.sql'));
        expect(perfFile, 'append-only write perf migration exists').toBeTruthy();
        expect(deltaPerfFile, 'append-only daily delta perf migration exists').toBeTruthy();
        expect(perfFile! > '20261120075735_zoe_deep_audit_wave2_fixes.sql').toBe(true);
        expect(deltaPerfFile! > perfFile!).toBe(true);

        const perfSql = fs.readFileSync(path.join(migDir, perfFile!), 'utf8');
        const deltaPerfSql = fs.readFileSync(path.join(migDir, deltaPerfFile!), 'utf8');
        expect(perfSql).not.toMatch(/function\s+private\.zoe_apply_engine_v1\b/i);
        expect(perfSql).not.toMatch(/function\s+private\.zoe_eval\b/i);
        expect(perfSql).not.toMatch(/function\s+private\.zoe_snap_val\b/i);
        expect(deltaPerfSql).not.toMatch(/function\s+private\.zoe_apply_engine_v1\b/i);
        expect(perfSql).toContain("        if node ? 'v' then\n            if private.zoe_snap_exists(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path[1:i])), p_ctx)");
        expect(perfSql).not.toContain("    docs jsonb;\nbegin\n    if tenant is null then\n        raise exception 'forbidden' using errcode = '42501';\n    end if;");
        expect(perfSql).toMatch(/create or replace function public\.zoe_find_barcode_holders\(p_code text\) returns jsonb/i);
        expect(perfSql).toMatch(/security invoker/i);
        expect(perfSql).toMatch(/grant execute on function public\.zoe_find_barcode_holders\(text\) to authenticated;/i);
        expect(perfSql).toMatch(/revoke all on function private\.zoe_doc_barcode_codes\(jsonb\) from public, anon, authenticated, service_role;/i);
        expect(deltaPerfSql).toMatch(/create or replace function public\.zoe_pull_delta\(/i);
        expect(deltaPerfSql).toMatch(/create index if not exists zoe_daily_deltas_tenant_doc_seq_idx/i);

        // Verify fast-path AST constants in SQL match the live compiled rules byte-for-byte (canonical JSON equality).
        const rulesFile = files.filter((f) => f.endsWith('_zoe_rules.sql')).at(-1)!;
        const rulesSqlText = fs.readFileSync(path.join(migDir, rulesFile), 'utf8');
        const rules = JSON.parse(rulesSqlText.split('$zoe_rules_json$')[1]);
        const expectedAsts = [
            rules.c.zoew_daily_pickup_cod_dod.x.r.c.pickedUpPhones.x.r.v,
            rules.c.zoew_daily_pickup_cod_dod.x.r.c.pickedUpBarcodes.x.r.v,
            rules.c.zoew_monthly_revenue_cod_dod.x.r.c.ops.x.r.v,
            rules.c.zoew_daily_collected_cod_dod.x.r.x.r
        ];
        const sqlAstLiterals = [...perfSql.matchAll(/\$ast\$([\s\S]*?)\$ast\$::jsonb/g)].map((m) => JSON.parse(m[1]));
        expect(sqlAstLiterals.length).toBeGreaterThanOrEqual(4);
        for (const expected of expectedAsts) {
            expect(sqlAstLiterals.some((actual) => canonicalJson(actual) === canonicalJson(expected)),
                'fast-path AST matches compiled rules: ' + JSON.stringify(expected).slice(0, 80)).toBe(true);
        }
    });
});
