import fs from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as clock from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState, uiState, ztoState } from '../../../../ZoeW/src/core/state';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { importZtoListRows, ZTO_LIST_IMPORT_CONCURRENCY } from '../../../../ZoeW/src/features/zto-list-sync';
import { cleanupInFlight, runScheduledCleanup } from '../../../../ZoeW/src/domain/cleanup';
import { resetZtoTrashMode } from '../../../../ZoeW/src/services/zto-trash-mode';
import { debouncedRenderAfterHistorySync } from '../../../../ZoeW/src/services/network';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/features/session';
import { clearZtoPickupStatusStore, getZtoPickupVerdict, ztoVerdictCandidate } from '../../../../ZoeW/src/features/zto-status';
import { createScanEvidenceJournal } from '../../../../ZoeW/src/services/scan-evidence';
import { pendingScanScope } from '../../../../ZoeW/src/services/scan-pending';
import { createSupabaseDatabase, getAt, SbNetworkError, SbRpcError, setAt, canonicalJson } from '../../../../ZoeW/src/services/supabase-rtdb';
import { createSupabaseSdk } from '../../../../ZoeW/src/services/supabase-sdk';
import { stagedScanRow } from '../../../../ZoeW/src/services/scan-operation';
import { createSupabaseTransport, SB_AUTH_STORAGE_KEY } from '../../../../ZoeW/src/services/supabase-transport';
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
                        return { ok: true, seq, startSeq: seq - 1, docs, now: Date.now() };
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
                    const startSeq = seq;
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
                    const reply = { ok: true, seq, startSeq, docs: out, now: Date.now() };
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

        async function runBornClosedSupabase(options: { missingRpc?: boolean; duplicateTrash?: boolean; scanCommit?: boolean; rows?: number } = {}) {
            let seq = 10;
            const tree: Record<string, Record<string, any>> = { [H]: {}, [T]: {}, [D]: {}, [M]: {}, [P]: {}, [C]: {}, zoew_barcode_registry: {}, zoew_scan_operations: {}, zoew_scan_pending: {} };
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
            let counting = false;
            let scanCommitCalls = 0;
            const rpcCalls: string[] = [];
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
                    if (counting) rpcCalls.push(fn);
                    if (fn === 'zoe_now') return NOW;
                    if (fn === 'zoe_pickup_cleanup_v1') throw new SbRpcError('Could not find the function public.zoe_pickup_cleanup_v1', 'PGRST202', 404, '');
                    if (fn === 'zoe_scan_commit_v1' || fn === 'zoe_scan_commit_v2' || fn === 'zoe_scan_commit_v3') {
                        scanCommitCalls++;
                        if (!options.scanCommit) throw new SbRpcError('Could not find the function public.' + fn, 'PGRST202', 404, '');
                        inFlightWrites++;
                        maxInFlightWrites = Math.max(maxInFlightWrites, inFlightWrites);
                        try {
                            await sleep(5);
                            const startSeq = seq;
                            const touched = new Set<string>();
                            const put = (r: string, k: string, v: any) => {
                                tree[r] = tree[r] || {};
                                if (v === null) delete tree[r][k]; else tree[r][k] = copy(v);
                                seq++;
                                docSeq.set(r + '/' + k, seq);
                                touched.add(r + '/' + k);
                            };
                            const results = args.p_items.map((item: any) => {
                                const holders = [H, T].some((root) => Object.values(tree[root] || {}).some((row: any) =>
                                    Object.values(row?.barcodes || {}).some((b: any) => b?.code === item.code)));
                                if (tree.zoew_barcode_registry[item.registryKey] || holders) return { opId: item.opId, status: 'taken', reason: 'holder' };
                                const op = { v: 2, id: item.opId, actorUid: 'perf-user', scope: item.scope, code: item.code, registryKey: item.registryKey,
                                    birth: item.birth, scanDate: item.scanDate, month: item.scanDate.slice(0, 7), cod: item.cod, dod: item.dod, count: 1,
                                    monthToken: 'op_m' + item.opId.slice(5), phase: 'committed', targetId: item.newTargetId, payloadHash: item.payloadHash,
                                    phone: item.phone, locker: item.locker, closedAt: item.closedAt };
                                const row = stagedScanRow(null, op as any, item.phone, item.locker, item.closedAt);
                                delete row.scanPending;
                                if (fn !== 'zoe_scan_commit_v1' && item.signedAt) Object.assign(row.barcodes[0], { ztoSignedAt: item.signedAt, ...(item.signedExact ? { ztoSignedExact: true } : {}) });
                                put('zoew_scan_operations', item.opId, op);
                                put('zoew_scan_pending', item.opId, null);
                                put('zoew_barcode_registry', item.registryKey, { v: 2, intent: item.opId, actorUid: 'perf-user', birth: item.birth });
                                put(H, item.newTargetId, row);
                                for (const [root, key] of [[D, item.scanDate], [M, item.scanDate.slice(0, 7)]]) {
                                    const bucket = tree[root][key] || { codDollar: 0, dodDollar: 0, totalCount: 0 };
                                    put(root, key, { ...bucket, codDollar: bucket.codDollar + item.cod, dodDollar: bucket.dodDollar + item.dod, totalCount: bucket.totalCount + 1 });
                                }
                                if (item.closed) {
                                    const day = new Date(item.closedAt + 7 * 3600000).toISOString().slice(0, 10);
                                    put(C, day, { ...(tree[C][day] || {}), [item.registryKey]: { c: item.cod, d: item.dod } });
                                    const pickup = tree[P][item.scanDate] || {};
                                    const set = { ...(pickup.pickedUpBarcodes || {}), [item.registryKey]: item.phone };
                                    put(P, item.scanDate, { pickupRevision: (pickup.pickupRevision || 0) + 1, pickupResetEpoch: pickup.pickupResetEpoch || 0,
                                        packagesPickedUp: Object.keys(set).length, pickedUpPhones: Object.fromEntries(Object.values(set).map((phone) => [phone, 1])), pickedUpBarcodes: set });
                                }
                                return { opId: item.opId, status: 'applied', replayed: false, code: item.code, registryKey: item.registryKey, targetId: item.newTargetId,
                                    itemId: item.newTargetId, scanDate: item.scanDate, merged: false, holderVerified: true, collectedSaved: true, pickupSaved: true,
                                    pickupResetCancelled: false, barcode: row.barcodes[0], ...(fn !== 'zoe_scan_commit_v1' && item.signedAt ? { signSaved: true } : {}) };
                            });
                            if (broadcast && seq > startSeq) broadcast({ seq });
                            return { ok: true, startSeq, seq, now: NOW, results,
                                docs: [...touched].map((tk) => docOf(tk.split('/')[0], tk.split('/')[1])) };
                        } finally {
                            inFlightWrites--;
                        }
                    }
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
                            return { ok: true, seq, startSeq: seq - 1, now: NOW, docs: [...touched].map((tk) => docOf(tk.split('/')[0], tk.split('/')[1])) };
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
            const total = options.rows || 4;
            ztoState.ztoListSyncResult = {
                verifiedAt: NOW, verifiedServerAt: NOW, palm: false, signedRows: [], from: DAY, to: DAY, total,
                rows: Array.from({ length: total }, (_, i) => total === 4 ? {
                    barcode: 'BORN_SB_00' + (i + 1), phone: '01299988' + i, cod: 5, dod: 0,
                    at: DAY + ' 10:0' + i + ':00', ztoClosed: true, skip: '', from: 'fixture'
                } : {
                    barcode: 'BORN_SB_' + String(i + 1).padStart(3, '0'), phone: '012000' + String(i).padStart(3, '0'), cod: 5, dod: 0,
                    at: DAY + ' 10:' + String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0'), ztoClosed: true, skip: '', from: 'fixture'
                })
            } as any;
            counting = true;
            await importZtoListRows();
            counting = false;
            return { tree, fullRootReads, holderRpcCalls, maxInFlightWrites, deltaPulls, scanCommitCalls, rpcCalls };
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

        it('commits 100 born-closed rows through zoe_scan_commit_v1 in chunks of 8 with at most 20 RPCs, at most 2 zoe_read and no delta pull', async () => {
            const res = await runBornClosedSupabase({ scanCommit: true, rows: 100 });
            expect(res.scanCommitCalls).toBe(13);
            expect(res.rpcCalls.filter((fn) => fn === 'zoe_scan_commit_v3')).toHaveLength(13);
            expect(res.rpcCalls).not.toContain('zoe_scan_commit_v1');
            expect(res.rpcCalls.length, res.rpcCalls.join(',')).toBeLessThanOrEqual(20);
            expect(res.rpcCalls.filter((fn) => fn === 'zoe_read').length).toBeLessThanOrEqual(2);
            expect(res.rpcCalls.filter((fn) => fn === 'zoe_write_v2').length).toBeLessThanOrEqual(1);
            expect(res.rpcCalls).not.toContain('zoe_find_barcode_holders');
            expect(res.deltaPulls).toBe(0);
            expect(res.fullRootReads).toEqual([]);
            expect(res.maxInFlightWrites).toBe(1);
            expect(res.tree[D]?.[DAY]).toEqual({ codDollar: 500, dodDollar: 0, totalCount: 100 });
            expect(res.tree[P]?.[DAY]?.packagesPickedUp).toBe(100);
            expect(createScanEvidenceJournal(localStorage, 2).list(pendingScanScope())).toEqual([]);
            const bcList = (r: any) => (Array.isArray(r?.barcodes) ? r.barcodes : Object.values(r?.barcodes || {}));
            for (const code of ['BORN_SB_001', 'BORN_SB_050', 'BORN_SB_100']) {
                const item: any = Object.values(res.tree[H]).find((r: any) => bcList(r).some((b: any) => b?.code === code));
                const bc = bcList(item).find((b: any) => b?.code === code);
                expect(getZtoPickupVerdict(code, ztoVerdictCandidate(item, bc))?.closed, code).toBe(true);
                expect(bc.ztoSignedAt, code + ' sign stamp written by the same call').toBe(NOW);
                expect(bc, code).not.toHaveProperty('ztoSignedExact');
            }
        }, 60000);

        it('PGRST202 from a database without zoe_scan_commit_v1 transparently falls back once and still commits all 100 rows', async () => {
            const res = await runBornClosedSupabase({ rows: 100 });
            expect(res.scanCommitCalls, 'each missing RPC (v3, v2, then v1) is cached after its first miss').toBe(3);
            expect(res.tree[D]?.[DAY]).toEqual({ codDollar: 500, dodDollar: 0, totalCount: 100 });
            expect(Object.keys(res.tree[C]?.[DAY] || {})).toHaveLength(100);
            expect(createScanEvidenceJournal(localStorage, 2).list(pendingScanScope())).toEqual([]);
        }, 120000);

        it('rejects malformed or foreign-root zoe_find_barcode_holders payloads cleanly without polluting doc cache', async () => {
            let reply: any = { docs: [{ r: 'zoew_settings', k: 'rogue', v: { bad: true }, s: 99 }] };
            const transport = {
                ping: async () => true,
                subscribe: () => () => {},
                rpc: async (fn: string, args: any) => {
                    if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') {
                        return { seq: 1, more: false, reset: args.p_since === 0, head: 1, tenant: 'tenant-perf', now: NOW, rows: [] };
                    }
                    if (fn === 'zoe_find_barcode_holders') return reply;
                    throw new Error('Unexpected RPC ' + fn);
                }
            };
            const db: any = createSupabaseDatabase(transport, hooks(), { pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
            let settingsSnap: any = 'unset';
            db.onValue(db.ref('zoew_settings'), (s: any) => { settingsSnap = s.val(); });
            try {
                db.setTenantTopic(TOPIC);
                db.setAuthed(true, SCOPE);
                await until(() => db.isReady() && settingsSnap === null, 'initial ready');
                await expect(db.findBarcodeHolders('BC_BAD_ROOT')).rejects.toThrow();
                expect(settingsSnap, 'foreign root from malformed RPC never mutates cached roots').toBeNull();
                reply = { docs: null };
                await expect(db.findBarcodeHolders('BC_BAD_SHAPE')).rejects.toThrow();
            } finally {
                db.close('test');
            }
        });
    });

    it('5. Postgres 57014 statement_timeout (HTTP 500) retries idempotently as transient SbNetworkError while HTTP 500 XX000 stays permanent SbRpcError', async () => {
        const memStore = () => {
            const m = new Map<string, string>();
            return {
                getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
                setItem: (k: string, v: string) => { m.set(k, String(v)); },
                removeItem: (k: string) => { m.delete(k); },
                key: (i: number) => Array.from(m.keys())[i] ?? null,
                get length() { return m.size; }
            };
        };
        const makeTransport = (fetchImpl: any) => {
            const local = memStore();
            const exp = Math.floor(Date.now() / 1000) + 3600;
            local.setItem(SB_AUTH_STORAGE_KEY, JSON.stringify({
                access_token: 'live.token.x', refresh_token: 'r', token_type: 'bearer',
                expires_in: 3600, expires_at: exp, user: { id: 'u1', email: 'a@users.zoew.invalid', aud: 'authenticated' }
            }));
            const t = createSupabaseTransport({ supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' }, {
                fetch: fetchImpl, localStorage: local, sessionStorage: memStore(), fetchTimeoutMs: 2000
            });
            t.subscribe = () => () => {};
            return t;
        };

        const t57014 = makeTransport(async () => new Response(JSON.stringify({
            code: '57014', details: null, hint: null, message: 'canceling statement due to statement timeout'
        }), { status: 500, headers: { 'content-type': 'application/json' } }));
        const err57014: any = await t57014.rpc('zoe_write_v2', {}, 5000).then(() => null, (e: any) => e);
        expect(err57014).toBeInstanceOf(SbNetworkError);
        t57014.close();

        const tXX000 = makeTransport(async () => new Response(JSON.stringify({
            code: 'XX000', details: null, hint: null, message: 'internal error'
        }), { status: 500, headers: { 'content-type': 'application/json' } }));
        const errXX000: any = await tXX000.rpc('zoe_write_v2', {}, 5000).then(() => null, (e: any) => e);
        expect(errXX000).toBeInstanceOf(SbRpcError);
        expect(errXX000.code).toBe('XX000');
        tXX000.close();

        const seenOpIds: string[] = [];
        let failOnce = true;
        const tRetry = makeTransport(async (input: any, init: any) => {
            const u = String(input?.url || input);
            const fn = (u.match(/\/rpc\/([a-z0-9_]+)/) || [])[1] || '';
            const body = init?.body ? JSON.parse(String(init.body)) : {};
            if (fn === 'zoe_now') return new Response(JSON.stringify(Date.now()), { status: 200 });
            if (fn === 'zoe_pull') return new Response(JSON.stringify({ seq: 1, more: false, reset: true, head: 1, tenant: 'tenant-perf', now: Date.now(), rows: [] }), { status: 200 });
            if (fn === 'zoe_write_v2') {
                seenOpIds.push(body.p_op_id);
                if (failOnce) {
                    failOnce = false;
                    return new Response(JSON.stringify({ code: '57014', message: 'canceling statement due to statement timeout' }), { status: 500 });
                }
                return new Response(JSON.stringify({ ok: true, seq: 2, now: Date.now(), docs: [{ r: 'zoew_settings', k: 'k1', v: 7, s: 2 }] }), { status: 200 });
            }
            return new Response(JSON.stringify({ code: 'PGRST202', message: fn }), { status: 404 });
        });
        const db: any = createSupabaseDatabase(tRetry, hooks(), { retryStepsMs: [5, 10], pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
        try {
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await until(() => db.isReady(), 'db ready for 57014 retry');
            await db.set(db.ref('zoew_settings/k1'), 7);
            expect(seenOpIds.length).toBe(2);
            expect(seenOpIds[0]).toBe(seenOpIds[1]);
        } finally {
            db.close('test');
            tRetry.close();
        }
    });

    it('6. write gate prioritizes finishing an active scan operation ahead of starting new admits while keeping maxInFlightWrites === 1', async () => {
        let seq = 1;
        let inFlight = 0;
        let maxInFlight = 0;
        const order: string[] = [];
        let releaseBlocker!: () => void;
        const blockerGate = new Promise<void>((resolve) => { releaseBlocker = resolve; });

        const transport = {
            ping: async () => true,
            subscribe: () => () => {},
            rpc: async (fn: string, args: any) => {
                if (fn === 'zoe_now') return Date.now();
                if (fn === 'zoe_pull' || fn === 'zoe_pull_delta') {
                    return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-perf', now: Date.now(), rows: [] };
                }
                if (fn === 'zoe_write_v2') {
                    inFlight++;
                    maxInFlight = Math.max(maxInFlight, inFlight);
                    try {
                        const first = args.p_ops?.[0];
                        const tag = first?.p?.[0] === 'zoew_settings' ? 'blocker'
                            : first?.p?.[0] === 'zoew_scan_operations' && first?.v?.phase === 'admitted' ? 'admit:' + first.p[1]
                            : first?.p?.[0] === 'zoew_scan_operations' && first?.v?.phase === 'committed' ? 'finalize:' + first.p[1]
                            : first?.p?.[0] === 'zoew_scan_history_cod_dod' ? 'stage:' + first.p[1]
                            : 'other';
                        order.push(tag);
                        if (tag === 'blocker') await blockerGate;
                        else await sleep(5);
                        seq++;
                        return { ok: true, seq, startSeq: seq - 1, now: Date.now(), docs: args.p_ops.map((op: any) => ({ r: op.p[0], k: op.p[1], v: op.v, s: seq })) };
                    } finally {
                        inFlight--;
                    }
                }
                throw new Error('Unexpected RPC ' + fn);
            }
        };
        const db: any = createSupabaseDatabase(transport, hooks(), { pollFallbackMs: 600000, rpcTimeoutMs: 5000 });
        try {
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await until(() => db.isReady(), 'db ready for priority test');
            const pBlocker = db.set(db.ref('zoew_settings/block'), 1);
            await until(() => order.includes('blocker'), 'blocker in flight');
            const pAdmit1 = db.update(db.ref(), { 'zoew_scan_operations/op1': { phase: 'admitted' }, 'zoew_scan_pending/op1': 'u1' });
            const pAdmit2 = db.update(db.ref(), { 'zoew_scan_operations/op2': { phase: 'admitted' }, 'zoew_scan_pending/op2': 'u1' });
            const pStage = db.runTransaction(db.ref('zoew_scan_history_cod_dod/row1'), () => ({ scanPending: { intent: 'op0' } }));
            const pFinalize = db.update(db.ref(), { 'zoew_scan_operations/op0': { phase: 'committed' }, 'zoew_scan_pending/op0': null });
            await sleep(15);
            releaseBlocker();
            await Promise.all([pBlocker, pAdmit1, pAdmit2, pStage, pFinalize]);
            expect(maxInFlight).toBe(1);
            expect(order).toEqual(['blocker', 'finalize:op0', 'stage:row1', 'admit:op1', 'admit:op2']);
        } finally {
            db.close('test');
        }
    });

    it('7. SQL performance migrations preserve guards, exact AST fast paths, iterative evaluator, audit/canon/Realtime optimizations, and non-colliding mutation anchors', () => {
        const migDir = path.join(REPO, 'supabase', 'migrations');
        const files = fs.readdirSync(migDir).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
        const perfFile = files.find((f) => f.endsWith('_zoe_write_perf.sql'));
        const deltaPerfFile = files.find((f) => f.endsWith('_zoe_daily_delta_perf.sql'));
        const timeoutPerfFile = files.find((f) => f.endsWith('_zoe_write_timeout_perf.sql'));
        expect(perfFile, 'append-only write perf migration exists').toBeTruthy();
        expect(deltaPerfFile, 'append-only daily delta perf migration exists').toBeTruthy();
        expect(timeoutPerfFile, 'append-only write timeout perf migration exists').toBeTruthy();
        expect(perfFile! > '20261120075735_zoe_deep_audit_wave2_fixes.sql').toBe(true);
        expect(deltaPerfFile! > perfFile!).toBe(true);
        expect(timeoutPerfFile! > '20261122170000_zoe_audit_fields_perf.sql').toBe(true);

        const perfSql = fs.readFileSync(path.join(migDir, perfFile!), 'utf8');
        const deltaPerfSql = fs.readFileSync(path.join(migDir, deltaPerfFile!), 'utf8');
        const timeoutPerfSql = fs.readFileSync(path.join(migDir, timeoutPerfFile!), 'utf8');
        for (const [name, sql] of [[perfFile!, perfSql], [deltaPerfFile!, deltaPerfSql], [timeoutPerfFile!, timeoutPerfSql]]) {
            expect(sql, name + ' never redefines SHA-256 pinned zoe_apply_engine_v1').not.toMatch(/function\s+private\.zoe_apply_engine_v1\b/i);
            expect(sql, name + ' never redefines SHA-256 pinned zoe_eval').not.toMatch(/function\s+private\.zoe_eval\(/i);
            expect(sql, name + ' never redefines SHA-256 pinned zoe_snap_val').not.toMatch(/function\s+private\.zoe_snap_val\b/i);
            expect(sql, name + ' never redefines SHA-256 pinned zoe_admin_export').not.toMatch(/function\s+public\.zoe_admin_export\b/i);
        }
        expect(timeoutPerfSql, 'no SQL comments in migration').not.toMatch(/--|\/\*/);
        expect(timeoutPerfSql, 'no auth.jwt() read in new migration (supabase-rls-test guard)').not.toMatch(/auth\.jwt\s*\(/i);
        expect(timeoutPerfSql, 'does not redefine zoe_audit_fields_v1 metadata').not.toMatch(/function\s+private\.zoe_audit_fields_v1\b/i);
        expect(timeoutPerfSql).toMatch(/create or replace function private\.zoe_eval_fast\(p_expr jsonb, p_ctx jsonb, p_scope jsonb\) returns jsonb/i);
        expect(timeoutPerfSql).toMatch(/revoke all on function private\.zoe_eval_fast\(jsonb, jsonb, jsonb\)/i);
        expect(timeoutPerfSql).toContain("        if node ? 'v' then\n            if private.zoe_snap_exists(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path[1:i])), p_ctx)");
        expect(timeoutPerfSql).toContain("        if i = depth and (node ? 'c' or node ? 'x') then");
        expect(timeoutPerfSql).toContain("jsonb_build_object('vars', child_vars, 'loc', to_jsonb(child_path), 'nv', child_value)");
        expect(timeoutPerfSql).toContain("starts_with(p_path[1], 'zoew_')");
        expect(timeoutPerfSql).toMatch(/create or replace function private\.zoe_audit_members_v1\(/i);
        expect(timeoutPerfSql).toMatch(/when e\.val_type <> 'object' then '\{\}'::jsonb/i);
        expect(timeoutPerfSql).toMatch(/create or replace function private\.zoe_audit_summary_v1\(/i);
        expect(timeoutPerfSql).toMatch(/create or replace function private\.zoe_business_audit_capture_v1\(/i);
        expect(timeoutPerfSql).toMatch(/create or replace function private\.zoe_canon\(/i);
        expect(timeoutPerfSql).not.toContain("jsonb_path_query_array(p_value, '$.keyvalue()')");
        expect(timeoutPerfSql).toContain("    if kind <> 'object' and kind <> 'array' then\n        return p_value;");
        expect(timeoutPerfSql).toContain("        if kind = 'object' and (octet_length(child_key) not between 1 and 768 or child_key ~ '[\\]\\[.#$/\\x01-\\x1f\\x7f]') then");
        expect(timeoutPerfSql).toContain("        if abs((p_value #>> '{}')::numeric) > 1.7976931348623157e308 then");
        expect(timeoutPerfSql).toContain("            if abs((child #>> '{}')::numeric) > 1.7976931348623157e308 then");
        expect(timeoutPerfSql).toContain("        return to_jsonb((p_value #>> '{}')::float8);");
        expect(timeoutPerfSql).toContain("                child := to_jsonb((child #>> '{}')::float8);");
        expect(timeoutPerfSql).toMatch(/create policy zoe_tenant_broadcast_read on realtime\.messages for select to authenticated/i);
        expect(timeoutPerfSql).toContain("                and (select realtime.topic()) = 'zoe:' || (select private.current_tenant_id())::text\n");
        expect(timeoutPerfSql).not.toContain("    docs jsonb;\nbegin\n    if tenant is null then\n        raise exception 'forbidden' using errcode = '42501';\n    end if;");

        const rlsTestText = fs.readFileSync(path.join(REPO, 'tools', 'audit-tools', 'supabase-rls-test.js'), 'utf8');
        expect(rlsTestText).toContain('zoe_eval_fast: []');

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
        const validateTreeFile = files.filter((f) => /create or replace function private\.zoe_validate_tree\(/i.test(fs.readFileSync(path.join(migDir, f), 'utf8'))).at(-1)!;
        expect(validateTreeFile >= timeoutPerfFile!, 'newest zoe_validate_tree definition is the write-timeout migration or a later one').toBe(true);
        const fastPathSql = fs.readFileSync(path.join(migDir, validateTreeFile), 'utf8');
        const sqlAstLiterals = [...fastPathSql.matchAll(/\$ast\$([\s\S]*?)\$ast\$::jsonb/g)].map((m) => JSON.parse(m[1]));
        expect(sqlAstLiterals.length).toBeGreaterThanOrEqual(4);
        for (const expected of expectedAsts) {
            expect(sqlAstLiterals.some((actual) => canonicalJson(actual) === canonicalJson(expected)),
                'fast-path AST matches compiled rules: ' + JSON.stringify(expected).slice(0, 80)).toBe(true);
        }
    });

    it('8. SQL flattened CEK evaluator migration eliminates O(D^2) stack copies, pre-flattens heavy roots safely, and keeps all mutation/RLS anchors', () => {
        const migDir = path.join(REPO, 'supabase', 'migrations');
        const files = fs.readdirSync(migDir).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort();
        const flatPerfFile = files.find((f) => f.endsWith('_zoe_eval_flat_perf.sql'));
        expect(flatPerfFile, 'append-only flat eval perf migration exists').toBeTruthy();
        expect(flatPerfFile! > '20261122200000_zoe_write_timeout_perf.sql').toBe(true);

        const flatSql = fs.readFileSync(path.join(migDir, flatPerfFile!), 'utf8');
        expect(flatSql, 'no SQL comments in migration').not.toMatch(/--|\/\*/);
        expect(flatSql, 'no auth.jwt() read in new migration').not.toMatch(/auth\.jwt\s*\(/i);
        expect(flatSql, 'never redefines SHA-256 pinned zoe_apply_engine_v1').not.toMatch(/function\s+private\.zoe_apply_engine_v1\b/i);
        expect(flatSql, 'never redefines SHA-256 pinned zoe_eval').not.toMatch(/function\s+private\.zoe_eval\(/i);
        expect(flatSql, 'never redefines SHA-256 pinned zoe_snap_val').not.toMatch(/function\s+private\.zoe_snap_val\b/i);
        expect(flatSql, 'never redefines SHA-256 pinned zoe_admin_export').not.toMatch(/function\s+public\.zoe_admin_export\b/i);
        expect(flatSql, 'never redefines zoe_audit_fields_v1').not.toMatch(/function\s+private\.zoe_audit_fields_v1\b/i);
        expect(flatSql, 'never redefines private.zoe_rules()').not.toMatch(/function\s+private\.zoe_rules\s*\(/i);

        expect(flatSql).toMatch(/create or replace function private\.zoe_flatten_expr_v1\(p_expr jsonb, p_slim boolean default false\) returns jsonb/i);
        expect(flatSql).not.toContain('do $build_flat_rules$');
        expect(flatSql).not.toContain('zoe_flatten_rules_v1');
        expect(flatSql).not.toContain('zoe_rules_orig_root_v1');
        expect(flatSql).not.toContain('zoe_rules_flat_root_v1');
        expect(flatSql).not.toContain("sha256(convert_to(node::text, 'UTF8'))");
        expect(flatSql).toMatch(/create or replace function private\.zoe_rules_flat_v1\(\) returns jsonb/i);
        expect(flatSql).toContain('do $build_flat_hash$');
        expect(flatSql).toMatch(/create or replace function private\.zoe_rules_orig_hash_v1\(\) returns bytea/i);
        expect(flatSql).toMatch(/create or replace function private\.zoe_eval_fast\(p_expr jsonb, p_ctx jsonb, p_scope jsonb\) returns jsonb/i);
        expect(flatSql).toMatch(/create or replace function private\.zoe_check_location\(p_rules jsonb, p_path text\[\], p_ctx jsonb\) returns boolean/i);

        // Zero-bloat CEK evaluator must NOT use st_expr jsonb[] parent stack or copy cur -> 'l' onto a jsonb[] stack.
        expect(flatSql).not.toContain('st_expr jsonb[]');
        expect(flatSql).toContain("when 'and', 'or' then");
        expect(flatSql).toContain("when 'f' then");
        expect(flatSql).toContain("when 'mf' then");
        expect(flatSql).toContain("hint := cur -> 'h';");
        expect(flatSql).toContain("when (cur -> 'o' ->> 't') in ('m', 'f') and cur -> 'o' ? 'f' then cur -> 'o' -> 'f'");
        expect(flatSql).toContain('cur_arr jsonb');
        expect(flatSql).toContain('arr_s1 jsonb');

        // Exact mutation anchors must appear once each in the updated functions.
        const tenantAnchor = '    where z.tenant_id = tenant and z.root = snap_path[1] and z.key = snap_path[2];';
        expect(flatSql.split(tenantAnchor).length).toBe(2);
        const ancestorValidateAnchor = "        if node ? 'v' then\n            if private.zoe_snap_exists(jsonb_build_object('$s', 1, 'p', to_jsonb(p_path[1:i])), p_ctx)";
        expect(flatSql.split(ancestorValidateAnchor).length).toBe(2);
        const childValidateAnchor = "        if i = depth and (node ? 'c' or node ? 'x') then";
        expect(flatSql.split(childValidateAnchor).length).toBe(2);
        expect(flatSql).toContain("starts_with(p_path[1], 'zoew_')");
        expect(flatSql).toContain("use_flat boolean := use_fast and (sha256(convert_to(private.zoe_rules()::text, 'UTF8')) = private.zoe_rules_orig_hash_v1());");
        expect(flatSql).toContain('flat_node := private.zoe_rules_flat_v1() -> seg;');

        // Static pre-flattened map in zoe_rules_flat_v1() must match deterministic flattening of latest *_zoe_rules.sql byte-for-byte.
        const flattenExpr = (expr: any, slim: boolean): any => {
            if (!expr || typeof expr !== 'object' || Array.isArray(expr)) return expr;
            const kind = expr.t;
            if (kind === '&&' || kind === '||') {
                const work = [expr];
                const parts: any[] = [];
                while (work.length) {
                    const it = work.pop();
                    if (it && it.t === kind) { work.push(it.r, it.l); }
                    else parts.push(it);
                }
                if (slim || parts.length >= 5) {
                    return { t: kind === '&&' ? 'and' : 'or', a: parts.map((e) => flattenExpr(e, true)) };
                }
                return { t: kind, l: flattenExpr(expr.l, false), r: flattenExpr(expr.r, false) };
            }
            if (kind === 'm') {
                if (slim && Object.prototype.hasOwnProperty.call(expr, 'f')) return { t: 'f', f: expr.f };
                if (slim && expr.o && expr.o.t === 'm' && Object.prototype.hasOwnProperty.call(expr.o, 'f')) {
                    const a = (expr.a || []).map((e: any) => flattenExpr(e, true));
                    return a.length ? { t: 'mf', n: expr.n, h: expr.o.f, a } : { t: 'mf', n: expr.n, h: expr.o.f };
                }
                const out: any = { t: 'm', n: expr.n, o: flattenExpr(expr.o, slim), a: (expr.a || []).map((e: any) => flattenExpr(e, slim)) };
                if (Object.prototype.hasOwnProperty.call(expr, 'f')) out.f = expr.f;
                return out;
            }
            if (kind === 'b') return { t: 'b', o: expr.o, l: flattenExpr(expr.l, slim), r: flattenExpr(expr.r, slim) };
            if (kind === 'u') return { t: 'u', o: expr.o, e: flattenExpr(expr.e, slim) };
            if (kind === 'p') return { t: 'p', n: expr.n, o: flattenExpr(expr.o, slim) };
            if (kind === 'arr') return { t: 'arr', items: (expr.items || []).map((e: any) => flattenExpr(e, slim)) };
            return expr;
        };
        const flattenTree = (node: any): any => {
            if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
            const out: any = {};
            if (Object.prototype.hasOwnProperty.call(node, 'w')) out.w = flattenExpr(node.w, true);
            if (Object.prototype.hasOwnProperty.call(node, 'v')) out.v = flattenExpr(node.v, Buffer.byteLength(JSON.stringify(node.v)) > 1500);
            if (Object.prototype.hasOwnProperty.call(node, 'c')) {
                out.c = {};
                for (const k of Object.keys(node.c).sort()) out.c[k] = flattenTree(node.c[k]);
            }
            if (Object.prototype.hasOwnProperty.call(node, 'x')) out.x = { n: node.x.n, r: flattenTree(node.x.r) };
            return out;
        };
        const rulesFile = files.filter((f) => f.endsWith('_zoe_rules.sql')).at(-1)!;
        const rules = JSON.parse(fs.readFileSync(path.join(migDir, rulesFile), 'utf8').split('$zoe_rules_json$')[1]);
        const expectedFlatMap: Record<string, any> = {};
        for (const k of Object.keys(rules.c).sort()) {
            const flat = flattenTree(rules.c[k]);
            if (canonicalJson(flat) !== canonicalJson(rules.c[k])) expectedFlatMap[k] = flat;
        }
        const flatMapFile = files.filter((f) => fs.readFileSync(path.join(migDir, f), 'utf8').includes('$zoe_f$')).at(-1)!;
        const hashFile = files.filter((f) => fs.readFileSync(path.join(migDir, f), 'utf8').includes('do $build_flat_hash$')).at(-1)!;
        expect(flatMapFile >= flatPerfFile!, 'newest pre-flattened map is the flat-eval migration or a later one').toBe(true);
        expect(hashFile > rulesFile, 'zoe_rules_orig_hash_v1 is rebuilt after the newest *_zoe_rules.sql, or the flat path is off for every write').toBe(true);
        expect(flatMapFile, 'pre-flattened map and rules hash are rebuilt in the same migration').toBe(hashFile);
        for (const f of files.filter((name) => name > flatPerfFile!)) {
            const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
            if (!sql.includes('$zoe_f$') && !/create or replace function private\.zoe_validate_tree\(/i.test(sql)) continue;
            expect(sql, f + ' no SQL comments').not.toMatch(/--|\/\*/);
            expect(sql, f + ' no auth.jwt() read').not.toMatch(/auth\.jwt\s*\(/i);
            expect(sql, f + ' never redefines SHA-256 pinned zoe_apply_engine_v1').not.toMatch(/function\s+private\.zoe_apply_engine_v1\b/i);
            expect(sql, f + ' never redefines SHA-256 pinned zoe_eval').not.toMatch(/function\s+private\.zoe_eval\(/i);
            expect(sql, f + ' never redefines SHA-256 pinned zoe_snap_val').not.toMatch(/function\s+private\.zoe_snap_val\b/i);
            expect(sql, f + ' never redefines private.zoe_rules()').not.toMatch(/function\s+private\.zoe_rules\s*\(/i);
            expect(sql, f + ' revokes the functions it defines').toMatch(/revoke all on function [^;]*private\.zoe_rules_flat_v1\(\)[^;]*from public, anon, authenticated, service_role;/i);
        }
        const flatMapMatch = fs.readFileSync(path.join(migDir, flatMapFile), 'utf8').match(/\$zoe_f\$([\s\S]*?)\$zoe_f\$::jsonb/);
        expect(flatMapMatch, 'static pre-flattened JSONB map literal present').toBeTruthy();
        const actualFlatMap = JSON.parse(flatMapMatch![1]);
        expect(Object.keys(actualFlatMap).sort(), 'static pre-flattened root keys match compiled rules').toEqual(Object.keys(expectedFlatMap).sort());
        for (const k of Object.keys(expectedFlatMap)) {
            expect(canonicalJson(actualFlatMap[k]), 'static flattened root ' + k + ' matches deterministic flattening').toBe(canonicalJson(expectedFlatMap[k]));
        }

        // Migration self-check must verify flat parity without touching zoe_canon or untouched zoe_docs.
        expect(flatSql).toContain('do $flat_parity$');
        expect(flatSql).not.toContain('private.zoe_canon(');

        // Explicit revokes + RLS allowlist for all 3 new private functions.
        expect(flatSql).toMatch(/revoke all on function private\.zoe_flatten_expr_v1\(jsonb, boolean\)/i);
        expect(flatSql).toContain('private.zoe_rules_flat_v1()');
        expect(flatSql).toContain('private.zoe_rules_orig_hash_v1()');
        expect(flatSql).toContain('private.zoe_eval_fast(jsonb, jsonb, jsonb)');
        expect(flatSql).toContain('private.zoe_check_location(jsonb, text[], jsonb)');

        const rlsTestText = fs.readFileSync(path.join(REPO, 'tools', 'audit-tools', 'supabase-rls-test.js'), 'utf8');
        for (const fnName of ['zoe_flatten_expr_v1', 'zoe_rules_flat_v1', 'zoe_rules_orig_hash_v1']) {
            expect(rlsTestText, fnName + ' listed in EXPECT_PRIVATE_EXEC').toContain(fnName + ': []');
        }
        expect(rlsTestText).not.toContain('zoe_flatten_rules_v1');
        expect(rlsTestText).not.toContain('zoe_rules_orig_root_v1');
        expect(rlsTestText).not.toContain('zoe_rules_flat_root_v1');
    });

    describe('9-11. Client ZTO import serialization, cleanup pause during import, and Supabase stall-timeout resilience', () => {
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
            cleanupInFlight.clear();
            dataState.cleanupSweepVisited.clear();
            if (dataState.cleanupSweepTimer) { clearTimeout(dataState.cleanupSweepTimer); dataState.cleanupSweepTimer = null; }
            localStorage.setItem('zoew_firebase_config', JSON.stringify({ supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' }));
            (window as any).ZoeErrors = { capture: vi.fn() };
            sessions = [];
        });
        afterEach(() => {
            for (const s of sessions) s.db.close('test');
            ztoState.ztoListSyncInFlight = false;
            cleanupInFlight.clear();
            dataState.cleanupSweepVisited.clear();
            if (dataState.cleanupSweepTimer) { clearTimeout(dataState.cleanupSweepTimer); dataState.cleanupSweepTimer = null; }
            firebaseState.authGeneration++;
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
            vi.useRealTimers();
            delete (window as any).ZoeErrors;
        });

        it('9. Supabase ZTO import serializes across lanes (0 CAS conflicts on monthly/pickup and 1 active row at a time)', async () => {
            let seq = 10;
            const tree: Record<string, Record<string, any>> = {};
            const docSeq = new Map<string, number>();
            let casConflicts = 0;
            let activeScanOps = 0;
            let maxActiveScanOps = 0;
            const openOps = new Set<string>();
            const docOf = (r: string, k: string) => ({ r, k, v: tree[r]?.[k] ?? null, s: docSeq.get(r + '/' + k) || 1 });

            const transport: any = {
                ping: async () => true,
                subscribe: () => () => {},
                rpc: async (fn: string, args: any) => {
                    if (fn === 'zoe_now') return NOW;
                    if (fn === 'zoe_pull_delta' || fn === 'zoe_pull') {
                        return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-perf', now: NOW, rows: [] };
                    }
                    if (fn === 'zoe_read') {
                        const keys = args.p_key ? [args.p_key] : Object.keys(tree[args.p_root] || {});
                        return { now: NOW, docs: keys.filter((k) => tree[args.p_root]?.[k] !== undefined).map((k) => docOf(args.p_root, k)) };
                    }
                    if (fn === 'zoe_find_barcode_holders') {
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
                        await sleep(3);
                        let draft: any = copy(tree);
                        const touched = new Set<string>();
                        for (const op of args.p_ops) {
                            const p = op.p as string[];
                            if (op.k === 'cas') {
                                const cur = getAt(draft, p);
                                if (canonicalJson(cur) !== canonicalJson(op.x === undefined ? null : op.x)) {
                                    casConflicts++;
                                    return { ok: false, conflict: true, now: NOW, value: cur };
                                }
                                draft = setAt(draft, p, op.v) || {};
                            } else if (op.k === 'inc') {
                                const cur = getAt(draft, p);
                                draft = setAt(draft, p, (typeof cur === 'number' ? cur : 0) + op.d) || {};
                            } else {
                                draft = setAt(draft, p, op.v) || {};
                            }
                            if (p[0] === 'zoew_scan_operations' && p[1]) {
                                if (op.v?.phase === 'admitted') openOps.add(p[1]);
                                else if (op.v?.phase === 'committed' || op.v?.phase === 'cancelled') openOps.delete(p[1]);
                                activeScanOps = openOps.size;
                                maxActiveScanOps = Math.max(maxActiveScanOps, activeScanOps);
                            }
                            if (p.length === 1) {
                                for (const k of new Set([...Object.keys(tree[p[0]] || {}), ...Object.keys(draft[p[0]] || {})])) touched.add(p[0] + '/' + k);
                            } else touched.add(p[0] + '/' + p[1]);
                        }
                        Object.keys(tree).forEach((k) => delete tree[k]);
                        Object.assign(tree, draft);
                        seq++;
                        for (const tk of touched) docSeq.set(tk, seq);
                        return { ok: true, seq, startSeq: seq - 1, now: NOW, docs: [...touched].map((tk) => docOf(tk.split('/')[0], tk.split('/')[1])) };
                    }
                    if (/^zoe_(scan_commit_v[123]|pickup_cleanup_v1)$/.test(fn)) throw new SbRpcError('Could not find the function public.' + fn, 'PGRST202', 404, '');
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
            const db = sdk.getDatabase(app);
            sessions.push({ db });
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await until(() => db.isReady(), 'sb ready for serial import');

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
            dataState.scanHistory = []; dataState.deletedItems = [];
            dataState.dailyRevenueData = {}; dataState.monthlyRevenueData = {};
            dataState.dailyPickupData = {}; dataState.dailyCollectedData = {}; uiState.toasts = [];
            ztoState.ztoListSyncInFlight = false;
            const rowCount = Math.max(8, ZTO_LIST_IMPORT_CONCURRENCY * 2);
            ztoState.ztoListSyncResult = {
                verifiedAt: NOW, verifiedServerAt: NOW, palm: false, signedRows: [], from: DAY, to: DAY, total: rowCount,
                rows: Array.from({ length: rowCount }, (_, i) => ({
                    barcode: 'SER_SB_' + String(i + 1).padStart(3, '0'),
                    phone: '0120008' + String(i).padStart(2, '0'),
                    cod: 5, dod: 0,
                    at: DAY + ' 10:' + String(i).padStart(2, '0') + ':00',
                    ztoClosed: true, skip: '', from: 'fixture'
                }))
            } as any;

            await importZtoListRows();
            expect(maxActiveScanOps, 'Supabase ZTO import runs 1 active scan operation at a time instead of fanning out 4 concurrent workers behind a 1-slot write gate').toBe(1);
            expect(casConflicts, 'serializing lanes on Supabase eliminates monthly/pickup CAS conflict storms').toBe(0);
            expect(resTotal(tree[D]?.[DAY]?.totalCount)).toBe(rowCount);
            expect(tree[P]?.[DAY]?.packagesPickedUp).toBe(rowCount);
            expect(Object.keys(tree[C]?.[DAY] || {}).length).toBe(rowCount);
            expect(createScanEvidenceJournal(localStorage, 2).list(pendingScanScope())).toEqual([]);
        }, 30000);

        it('10. automatic cleanup sweeps pause during ztoListSyncInFlight and cap Supabase cleanup batch to <= 2', async () => {
            resetZtoTrashMode();
            const txCalls: string[] = [];
            const sbFb: any = {
                __supabase: true,
                tenantScope: () => 'tenant-perf',
                ref: (_db: any, p = '') => ({ path: p, key: p.split('/').pop() || null, toString: () => 'supabase:' + p }),
                increment: (n: number) => ({ inc: n }),
                get: async (ref: any) => ({ key: ref.key, ref, val: () => null, exists: () => false }),
                update: async () => {},
                runTransaction: async (ref: any) => {
                    txCalls.push(ref.path);
                    return new Promise(() => {});
                },
                onValue: () => () => {},
                off: () => {}
            };
            const app = { options: { supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' } };
            const auth = { app, currentUser: { uid: 'perf-user', getIdToken: async () => 'tok' } };
            const db = { app, _sb: true };
            firebaseState.authGeneration++;
            Object.assign(firebaseState, {
                firebaseConfig: app.options, fb: sbFb, auth, db, isDatabaseInitialized: true,
                isInitializingFirebase: false, firebaseSdkUnavailable: false, isDatabaseConnected: true,
                serverClockTrusted: true, hasEverConnectedToDatabase: true, serverTimeOffsetMs: 0,
                sessionExpiryCheck: 'live', authLoginOperation: null, dbListenersFailed: false
            });
            for (const [field, p] of Object.entries({ dbRefHistory: H, dbRefDeleted: T, dbRefDailyRevenue: D, dbRefMonthlyRevenue: M, dbRefDailyPickup: P, dbRefDailyCollected: C })) {
                (firebaseState as any)[field] = sbFb.ref(db, p);
            }
            clock.acceptServerClockOffset(0, Object.freeze({ epochMs: NOW, monotonicMs: performance.now(), wallMs: NOW }), false);
            acceptFixtureSession();
            const oldAt = NOW - ABANDON_AGE_MS - 3600000;
            dataState.scanHistory = Array.from({ length: 6 }, (_, i) => ({
                id: 'ripe_' + i, phone: '01200070' + i, scanDate: '2026-11-10', createdAt: oldAt,
                count: 1, cod: 3, dod: 0, price: 3, isClosed: false,
                barcodes: [{ code: 'RIPE_' + i, cod: 3, dod: 0, isClosed: false, createdAt: oldAt }]
            }));
            dataState.deletedItems = [];

            ztoState.ztoListSyncInFlight = true;
            debouncedRenderAfterHistorySync();
            await sleep(150);
            runScheduledCleanup();
            await sleep(20);
            expect(cleanupInFlight.size, 'cleanup sweeps must stay paused while ztoListSyncInFlight is active').toBe(0);
            expect(txCalls.length, 'no cleanup transactions fired during active ZTO list sync').toBe(0);

            ztoState.ztoListSyncInFlight = false;
            runScheduledCleanup();
            expect(cleanupInFlight.size, 'cleanup resumes after ztoListSyncInFlight clears').toBeGreaterThan(0);
            expect(cleanupInFlight.size, 'Supabase cleanup batch stays bounded to <= 2 to prevent write-gate contention').toBeLessThanOrEqual(2);
        });

        it('11. Supabase import row timeout tolerates an 18s slow save without false 15s stall while still stopping on >30s hang', async () => {
            vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
            vi.setSystemTime(NOW);
            vi.spyOn(clock, 'getServerNow').mockReturnValue(NOW);

            let seq = 1;
            const tree: Record<string, Record<string, any>> = { [H]: {}, [T]: {}, [D]: {}, [M]: {}, [P]: {}, [C]: {}, zoew_barcode_registry: {} };
            const docSeq = new Map<string, number>();
            const docOf = (r: string, k: string) => ({ r, k, v: tree[r]?.[k] ?? null, s: docSeq.get(r + '/' + k) || 1 });
            let stageBlocked = false;
            let releaseStage!: () => void;
            const stageGate = new Promise<void>((resolve) => { releaseStage = resolve; });
            const transport: any = {
                ping: async () => true,
                subscribe: () => () => {},
                rpc: async (fn: string, args: any) => {
                    if (fn === 'zoe_now') return NOW;
                    if (fn === 'zoe_pull_delta' || fn === 'zoe_pull') {
                        return { seq, more: false, reset: args.p_since === 0, head: seq, tenant: 'tenant-perf', now: NOW, rows: [] };
                    }
                    if (fn === 'zoe_read') {
                        const keys = args.p_key ? [args.p_key] : Object.keys(tree[args.p_root] || {});
                        return { now: NOW, docs: keys.filter((k) => tree[args.p_root]?.[k] !== undefined).map((k) => docOf(args.p_root, k)) };
                    }
                    if (fn === 'zoe_write_v2') {
                        const isStage = args.p_ops.some((op: any) => op.p[0] === H);
                        if (isStage && !stageBlocked) {
                            stageBlocked = true;
                            await stageGate;
                        }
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
                        return { ok: true, seq, startSeq: seq - 1, now: NOW, docs: [...touched].map((tk) => docOf(tk.split('/')[0], tk.split('/')[1])) };
                    }
                    if (/^zoe_(scan_commit_v[123]|pickup_cleanup_v1)$/.test(fn)) throw new SbRpcError('Could not find the function public.' + fn, 'PGRST202', 404, '');
                    throw new Error('Unexpected RPC ' + fn);
                }
            };

            const sdk: any = createSupabaseSdk(() => transport, {
                onListenerError: vi.fn(), onAccountBlocked: vi.fn(), onTxOutcomeUnknown: vi.fn(),
                docsCache: null, writeJournal: null, dbOptions: { deltaPull: true, pollFallbackMs: 600000, retryStepsMs: [10], rpcTimeoutMs: 60000 }
            });
            const app = sdk.initializeApp({ supabaseUrl: SB_URL, supabaseKey: 'sb_publishable_test' });
            const auth = { app, currentUser: { uid: 'perf-user', getIdToken: async () => 'tok' }, _account: { tenant_id: 'tenant-perf' }, _transport: transport, _verifyAccount: async () => null };
            app._auth = auth;
            app._tenantTopic = TOPIC;
            const db = sdk.getDatabase(app);
            sessions.push({ db });
            db.setTenantTopic(TOPIC);
            db.setAuthed(true, SCOPE);
            await vi.advanceTimersByTimeAsync(50);
            expect(db.isReady()).toBe(true);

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
            dataState.scanHistory = []; dataState.deletedItems = [];
            dataState.dailyRevenueData = {}; dataState.monthlyRevenueData = {};
            dataState.dailyPickupData = {}; dataState.dailyCollectedData = {}; uiState.toasts = [];
            ztoState.ztoListSyncInFlight = false;
            ztoState.ztoListSyncResult = {
                verifiedAt: NOW, verifiedServerAt: NOW, palm: false, signedRows: [], from: DAY, to: DAY, total: 2,
                rows: [
                    { barcode: 'SLOW_SB_001', phone: '012000601', cod: 4, dod: 0, at: DAY + ' 10:00:00', ztoClosed: false, skip: '', from: 'fixture' },
                    { barcode: 'SLOW_SB_002', phone: '012000602', cod: 6, dod: 0, at: DAY + ' 10:01:00', ztoClosed: false, skip: '', from: 'fixture' }
                ]
            } as any;

            const importing = importZtoListRows();
            await vi.waitFor(() => expect(stageBlocked, 'reached stage write').toBe(true));
            await vi.advanceTimersByTimeAsync(18000);
            releaseStage();
            await importing;
            expect(tree[D]?.[DAY]?.totalCount, 'both rows finish despite an 18s slow write on Supabase').toBe(2);
            expect(ztoState.ztoListSyncResult, 'preview cleared when all rows finish without false stall').toBeNull();
        });
    });
});

function resTotal(v: unknown) {
    return typeof v === 'number' ? v : 0;
}
