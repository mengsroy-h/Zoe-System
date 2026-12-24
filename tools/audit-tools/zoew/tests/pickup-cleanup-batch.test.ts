import { acceptFixtureSession } from './helpers/accepted-session';
import { cleanupServerRead } from './helpers/cleanup-server-read';
import { expectedPickupCleanup } from './helpers/pickup-cleanup-expected';
/**
 * ⛔ ការសម្អាត «យករួច» លើហាង Supabase ៖ App ផ្ញើកញ្ចប់ដែលដល់ពេល ≤ PICKUP_CLEANUP_BATCH_MAX ក្នុង RPC `zoe_pickup_cleanup_v1` មួយ
 *    ជំនួសការសរសេរ ៣–៤ ដង + ការអាន ២–៣ ដងក្នុងមួយកញ្ចប់ ➜ កញ្ចប់បិទចូលធុងសំរាមភ្លាមក្រោយបញ្ចូលច្រើន (owner report ៖ «កញ្ចប់ដែលបិទរួចមិនចូលធុងសំរាម»)។
 * ⛔ helper `expectedPickupCleanup()` (តេស្ត Postgres ប្រៀបធៀប RPC ជាមួយវា) ត្រូវស្មើលទ្ធផល claimAndCleanupItem('close') ពិត ៖ ផ្ទៀងនៅទីនេះ។
 * ⛔ DB គ្មាន RPC (`null`) · ស្ថានភាពផ្សេងក្រៅពី applied/replayed/gone (រួមទាំង idle ៖ server មិនយល់ស្របនឹងទិដ្ឋភាព client) ➜ ផ្លូវចាស់សម្រាប់កញ្ចប់នោះ · ការប្តូរហាងពេល RPC ហោះ ➜ គ្មានការសរសេរបន្ត ·
 *    Firebase មិនប្រើ RPC ទេ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { getZoneDateKey } from '../../../../ZoeW/src/core/timezone';
import * as cleanup from '../../../../ZoeW/src/domain/cleanup';
import { cleanupInFlight, cleanupJournalLive, cleanupPartialTrashId, runAutomaticCleanupRules } from '../../../../ZoeW/src/domain/cleanup';
import { PICKUP_CLEANUP_BATCH_MAX, PICKUP_CLEANUP_RETRY_MS, pickupCleanupBatch, pickupCleanupPlan } from '../../../../ZoeW/src/domain/pickup-cleanup-batch';
import { canonicalBarcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';
import { collectedMarkValueOf } from '../../../../ZoeW/src/domain/collected';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { getZtoTrashMode } from '../../../../ZoeW/src/features/lookup-config';
import { deleteSingleItem } from '../../../../ZoeW/src/features/entry-ops';

const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const COLLECTED = 'zoew_daily_collected_cod_dod';
const HOST = 'https://shop.firebaseio.com';
const HOUR = 3600000;

const lab = { store: {} as Record<string, any>, tx: [] as string[], batches: [] as any[][], batchReply: null as null | ((items: any[]) => any), gate: null as null | Promise<void> };
const clone = <T,>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
const split = (path: string) => String(path || '').split('/').filter(Boolean);
function getAt(path: string) {
    let cur: any = lab.store;
    for (const key of split(path)) {
        if (cur === null || cur === undefined || typeof cur !== 'object') return null;
        cur = cur[key];
    }
    return cur === undefined ? null : clone(cur);
}
function prune(node: any): any {
    if (node === null || node === undefined) return null;
    if (typeof node !== 'object') return node;
    const out: any = Array.isArray(node) ? [] : {};
    let keys = 0;
    for (const key of Object.keys(node)) {
        const value = prune(node[key]);
        if (value === null || value === undefined) continue;
        out[key] = value;
        keys++;
    }
    return keys ? out : null;
}
function setAt(path: string, value: any) {
    const parts = split(path);
    let cur: any = lab.store;
    for (let i = 0; i < parts.length - 1; i++) {
        if (cur[parts[i]] === null || cur[parts[i]] === undefined || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
    }
    const next = prune(clone(value));
    if (next === null) delete cur[parts[parts.length - 1]]; else cur[parts[parts.length - 1]] = next;
    lab.store = prune(lab.store) || {};
}
const makeRef = (path = '') => {
    const p = split(path).join('/');
    return { path: p, key: split(p).pop() || null, toString: () => HOST + '/' + p };
};
const snap = (ref: any, value: any) => ({ key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined });
function serverBatch(items: any[]) {
    return items.map((item) => {
        const row = getAt(HISTORY + '/' + item.itemId);
        if (!row) return { opId: item.opId, itemId: item.itemId, status: 'gone' };
        const moved = expectedPickupCleanup(row, item.codes, item.trashId, getServerNow(), item.mode);
        setAt(HISTORY + '/' + item.itemId, moved.history);
        setAt(TRASH + '/' + item.trashId, moved.trash);
        return { opId: item.opId, itemId: item.itemId, status: 'applied', trashId: item.trashId };
    });
}
function makeFb(supabase: boolean) {
    const fb: any = {
        ref: (_db: any, path = '') => makeRef(path),
        increment: (n: number) => ({ __inc__: n }),
        get: async (ref: any) => snap(ref, getAt(ref.path)),
        update: async (ref: any, updates: any) => {
            for (const key of Object.keys(updates)) setAt([ref.path, key].filter(Boolean).join('/'), updates[key]);
        },
        runTransaction: async (ref: any, updater: any) => {
            lab.tx.push(ref.path);
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            setAt(ref.path, proposed);
            return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
    if (supabase) {
        fb.__supabase = true;
        fb.cleanupPickupBatch = async (_db: any, items: any[], current = () => true) => {
            lab.batches.push(clone(items));
            if (lab.gate) await lab.gate;
            if (!current()) throw Object.assign(new Error('Pickup cleanup owner changed'), { txOutcome: 'not-applied' });
            if (lab.batchReply) return lab.batchReply(clone(items));
            return { ok: true, seq: 1, startSeq: 0, now: getServerNow(), docs: [], results: serverBatch(items) };
        };
    }
    return fb;
}
function setMode(mode: string) {
    if (mode === 'local') localStorage.removeItem('zoew_lookup_api_config');
    else localStorage.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, shop: HOST,
        url: 'https://zoew.example/.netlify/functions/zto-order-detail' + (mode === 'palm' ? '?palm=1' : '') }));
    expect(getZtoTrashMode()).toBe(mode);
}
const day = () => getZoneDateKey(getServerNow() - 2 * 86400000, 0);
function barcode(code: string, over: any = {}) {
    const createdAt = getServerNow() - 2 * 86400000;
    return { code, cod: 2.5, dod: 0.5, locker: 'N/A', isClosed: true, isDeducted: false, isFromDeletion: false, createdAt,
        time: '09:00:00 (' + day() + ')', closedAt: getServerNow() - 3 * HOUR, ...over };
}
function row(id: string, barcodes: any[], over: any = {}) {
    const cod = Math.round(barcodes.reduce((s, b) => s + b.cod, 0) * 100) / 100;
    const dod = Math.round(barcodes.reduce((s, b) => s + b.dod, 0) * 100) / 100;
    const closed = barcodes.every((b) => b.isClosed);
    return { id, phone: '012000' + id.slice(-3).padStart(3, '0'), scanDate: day(), createdAt: getServerNow() - 2 * 86400000, time: '09:00:00 (' + day() + ')',
        locker: 'N/A', isCalled: false, count: barcodes.length, cod, dod, price: Math.round((cod + dod) * 100) / 100, barcode: barcodes[0].code, isClosed: closed,
        ...(closed ? { closedAt: Math.max(...barcodes.map((b) => b.closedAt || 0)) } : {}), barcodes, ...over };
}
function install(rows: any[], supabase: boolean, collected: any = {}) {
    lab.store = { [HISTORY]: Object.fromEntries(rows.map((r) => [r.id, clone(r)])), [TRASH]: {},
        [DAILY]: { [day()]: { codDollar: 1000, dodDollar: 0, totalCount: 100 } }, [MONTHLY]: { [day().slice(0, 7)]: { codDollar: 1000, dodDollar: 0, totalCount: 100 } },
        [COLLECTED]: clone(collected) };
    const options = { databaseURL: HOST };
    firebaseState.db = { name: 'test-db', app: { options } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.fb = makeFb(supabase);
    firebaseState.firebaseConfig = options as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    acceptFixtureSession();
    Object.assign(firebaseState, { isDatabaseInitialized: true, isDatabaseConnected: true, sessionExpiryCheck: 'live', serverClockTrusted: true, hasEverConnectedToDatabase: true });
    firebaseState.dbRefHistory = makeRef(HISTORY) as any;
    firebaseState.dbRefDeleted = makeRef(TRASH) as any;
    firebaseState.dbRefDailyRevenue = makeRef(DAILY) as any;
    firebaseState.dbRefMonthlyRevenue = makeRef(MONTHLY) as any;
    firebaseState.dbRefDailyPickup = makeRef('zoew_daily_pickup_cod_dod') as any;
    firebaseState.dbRefDailyCollected = makeRef(COLLECTED) as any;
    syncViews();
}
function syncViews() {
    dataState.scanHistory = Object.values(getAt(HISTORY) || {});
    dataState.deletedItems = Object.values(getAt(TRASH) || {});
    dataState.dailyRevenueData = clone(getAt(DAILY));
    dataState.monthlyRevenueData = clone(getAt(MONTHLY));
    dataState.dailyCollectedData = clone(getAt(COLLECTED)) || {};
}
const flush = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
async function settle() {
    for (let i = 0; i < 40 && (cleanupInFlight.size || pickupCleanupBatch.inFlight); i++) await flush(10);
    await flush(20);
    syncViews();
}
function collectedOf(barcodes: any[]) {
    const out: any = {};
    for (const b of barcodes) {
        const key = getZoneDateKey(b.closedAt, 0);
        out[key] = { ...(out[key] || {}), [canonicalBarcodeRegistryKey(b.code)]: collectedMarkValueOf(b) };
    }
    return out;
}

beforeEach(() => {
    lab.tx = [];
    lab.batches = [];
    lab.batchReply = null;
    lab.gate = null;
    uiState.toasts = [];
    try { localStorage.clear(); } catch {}
    (window as any).ZoeErrors = { capture: vi.fn() };
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    pickupCleanupBatch.inFlight = false;
    pickupCleanupBatch.retryAt.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    vi.stubGlobal('fetch', vi.fn(cleanupServerRead(getAt)));
    firebaseState.authGeneration++;
});

afterEach(() => {
    firebaseState.authGeneration++;
    firebaseState.isDatabaseConnected = false;
    firebaseState.db = null;
    clearTimeout(dataState.cleanupSweepTimer); dataState.cleanupSweepTimer = null;
    dataState.cleanupSweepVisited.clear();
    for (const id of cleanupJournalLive.keys()) cleanup.releaseCleanupJournalLive(id);
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

describe('expectedPickupCleanup() ស្មើ claimAndCleanupItem(close) ពិត (ផ្លូវចាស់)', () => {
    it.each(['cookie', 'local', 'palm'])('%s ៖ ជួរទាំងមូល និងជួរចម្រុះ', async (mode) => {
        const whole = mode === 'palm'
            ? [barcode('W' + mode + '_A', { ztoSignedAt: getServerNow() - 3 * HOUR, ztoSignedExact: true }), barcode('W' + mode + '_B', { ztoSignedAt: getServerNow() - 4 * HOUR })]
            : [barcode('W' + mode + '_A'), barcode('W' + mode + '_B', { cod: 1.25 })];
        const mixed = mode === 'palm'
            ? [barcode('M' + mode + '_A', { ztoSignedAt: getServerNow() - 3 * HOUR }), barcode('M' + mode + '_B', { isClosed: false, closedAt: undefined })]
            : [barcode('M' + mode + '_A'), barcode('M' + mode + '_B', { isClosed: false, closedAt: undefined })];
        const rows = [row('id_1758000000001_w' + mode, whole), row('id_1758000000002_m' + mode, mixed.map((b) => clone(b)))];
        install(rows, false, mode === 'palm' ? collectedOf([...whole, mixed[0]]) : {});
        setMode(mode);
        const before = Object.fromEntries(rows.map((r) => [r.id, getAt(HISTORY + '/' + r.id)]));
        await cleanup.claimAndCleanupItem(rows[0].id, 'close');
        await cleanup.claimAndCleanupItem(rows[1].id, 'close');
        await settle();
        const wholeTrash = getAt(TRASH + '/' + rows[0].id);
        expect(wholeTrash).toEqual(prune(expectedPickupCleanup(before[rows[0].id], whole.map((b) => b.code), rows[0].id, wholeTrash.deletedAt, mode).trash));
        expect(getAt(HISTORY + '/' + rows[0].id)).toBeNull();
        const partialId = cleanupPartialTrashId(rows[1].id, 'close', { ...before[rows[1].id], barcodes: [before[rows[1].id].barcodes[0]] });
        const partialTrash = getAt(TRASH + '/' + partialId);
        const expected = expectedPickupCleanup(before[rows[1].id], [mixed[0].code], partialId, partialTrash.deletedAt, mode);
        expect(partialTrash).toEqual(prune(expected.trash));
        expect(getAt(HISTORY + '/' + rows[1].id)).toEqual(prune(expected.history));
    });
});

describe('ហាង Supabase ៖ សម្អាត «យករួច» ជាក្រុមតាម zoe_pickup_cleanup_v1', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => row('id_17580000' + String(10000 + i) + '_b', [barcode('B' + i)]));

    it('25 ជួរដល់ពេល ➜ RPC ម្តង ' + PICKUP_CLEANUP_BATCH_MAX + ' ជួរ · គ្មាន transaction ក្នុងមួយកញ្ចប់ · ជុំបន្តបញ្ចប់ទាំងអស់ · លុយមិនប៉ះ', async () => {
        install(many(25), true);
        setMode('cookie');
        for (let round = 0; round < 5 && Object.keys(getAt(HISTORY) || {}).length; round++) {
            runAutomaticCleanupRules();
            await settle();
        }
        expect(lab.batches.map((b) => b.length)).toEqual([10, 10, 5]);
        expect(lab.batches.flat().every((item) => /^pc_[a-f0-9]{32}$/.test(item.opId) && item.mode === 'cookie' && item.codes.length === 1)).toBe(true);
        expect(lab.tx.filter((path) => path.startsWith(HISTORY + '/') || path.startsWith(TRASH + '/'))).toEqual([]);
        expect(getAt(HISTORY)).toBeNull();
        expect(Object.keys(getAt(TRASH))).toHaveLength(25);
        expect(getAt(DAILY + '/' + day())).toEqual({ codDollar: 1000, dodDollar: 0, totalCount: 100 });
    });

    it('Palm ៖ ផ្ញើតែ barcode ដែលដល់ ២ ម៉ោងក្រោយ Sign និងមាន collected leaf ក្នុងទិដ្ឋភាព ➜ partial id ដូចផ្លូវចាស់', async () => {
        const signed = barcode('PA', { ztoSignedAt: getServerNow() - 3 * HOUR, ztoSignedExact: true });
        const young = barcode('PB', { ztoSignedAt: getServerNow() - HOUR });
        const noLeaf = barcode('PC', { ztoSignedAt: getServerNow() - 3 * HOUR });
        const source = row('id_1758000000777_p', [signed, young, noLeaf]);
        install([source], true, collectedOf([signed, young]));
        setMode('palm');
        runAutomaticCleanupRules();
        await settle();
        expect(lab.batches).toHaveLength(1);
        const sent = lab.batches[0][0];
        expect(sent).toMatchObject({ itemId: source.id, mode: 'palm', codes: ['PA'] });
        expect(sent.trashId).toBe(cleanupPartialTrashId(source.id, 'close', { ...source, barcodes: [signed] }));
    });

    it('DB គ្មាន RPC (null) ➜ ផ្លូវចាស់សម្អាតគ្រប់ជួរ', async () => {
        install(many(3), true);
        setMode('cookie');
        lab.batchReply = () => null;
        runAutomaticCleanupRules();
        await settle();
        expect(lab.batches).toHaveLength(1);
        expect(lab.tx.filter((path) => path.startsWith(HISTORY + '/')).length).toBeGreaterThanOrEqual(3);
        expect(getAt(HISTORY)).toBeNull();
        expect(Object.keys(getAt(TRASH))).toHaveLength(3);
    });

    it('ស្ថានភាព changed ➜ ផ្លូវចាស់សម្រាប់ជួរនោះ · ជុំបន្ទាប់មិនផ្ញើជួរនោះតាម RPC ម្តងទៀតក្នុង ១ នាទី', async () => {
        const rows = many(2);
        install(rows, true);
        setMode('cookie');
        lab.batchReply = (items) => ({ ok: true, seq: 1, startSeq: 0, now: getServerNow(), docs: [],
            results: items.map((item, i) => (i === 0 ? { opId: item.opId, itemId: item.itemId, status: 'changed' } : serverBatch([item])[0])) });
        runAutomaticCleanupRules();
        await settle();
        expect(lab.tx.filter((path) => path === HISTORY + '/' + rows[0].id).length).toBeGreaterThan(0);
        expect(getAt(HISTORY)).toBeNull();
        expect(pickupCleanupBatch.retryAt.has(rows[0].id)).toBe(true);
        setAt(HISTORY + '/' + rows[0].id, rows[0]);
        syncViews();
        lab.batches = [];
        runAutomaticCleanupRules();
        await settle();
        expect(lab.batches).toEqual([]);
    });

    // ⛔ CLAUDE «2h/8d cleanup» ៖ a stuck or failing head never starves the tail។ Server ឆ្លើយ idle ពេលវាមិនយល់ស្របជាមួយទិដ្ឋភាព client
    //    (claim ដែលនៅសល់របស់ទំព័រនេះ · ការបង្គត់ leaf collected ខុស A557) ➜ ជួរនោះត្រូវទៅផ្លូវចាស់ ហើយមិនកាន់ slot RPC រៀងរាល់ជុំ។
    it('server ឆ្លើយ idle ឱ្យ ' + PICKUP_CLEANUP_BATCH_MAX + ' ជួរខាងមុខរៀងរាល់ជុំ ➜ ជួរខាងក្រោយនៅតែចូល RPC · ជួរ idle ទៅផ្លូវចាស់ ហើយរំលង RPC ១ នាទី', async () => {
        const rows = many(PICKUP_CLEANUP_BATCH_MAX + 2);
        install(rows, true);
        setMode('cookie');
        const stuck = new Set(rows.slice(0, PICKUP_CLEANUP_BATCH_MAX).map((r) => r.id));
        lab.batchReply = (items) => ({ ok: true, seq: 1, startSeq: 0, now: getServerNow(), docs: [],
            results: items.map((item) => (stuck.has(item.itemId) ? { opId: item.opId, itemId: item.itemId, status: 'idle' } : serverBatch([item])[0])) });
        for (let round = 0; round < 4; round++) {
            runAutomaticCleanupRules();
            await settle();
        }
        const sent = lab.batches.flat().map((item) => item.itemId);
        expect(sent).toEqual(expect.arrayContaining(rows.slice(PICKUP_CLEANUP_BATCH_MAX).map((r) => r.id)));
        expect(sent.filter((id) => stuck.has(id))).toHaveLength(PICKUP_CLEANUP_BATCH_MAX);
        expect(getAt(HISTORY)).toBeNull();
        expect(Object.keys(getAt(TRASH))).toHaveLength(rows.length);
        expect(getAt(DAILY + '/' + day())).toEqual({ codDollar: 1000, dodDollar: 0, totalCount: 100 });
    });

    it('retryAt មិនកើនរហូត ៖ ធាតុដែលផុត PICKUP_CLEANUP_RETRY_MS (ជួរសម្អាតតាមផ្លូវចាស់រួច ឬលែងមាន) ត្រូវលុបនៅជុំបន្ទាប់ · ធាតុថ្មីនៅដដែល', async () => {
        install(many(1), true);
        setMode('cookie');
        for (let i = 0; i < 50; i++) pickupCleanupBatch.retryAt.set('id_ghost_' + i, Date.now() - 2 * PICKUP_CLEANUP_RETRY_MS);
        pickupCleanupBatch.retryAt.set('id_recent', Date.now());
        runAutomaticCleanupRules();
        await settle();
        expect([...pickupCleanupBatch.retryAt.keys()]).toEqual(['id_recent']);
        expect(getAt(HISTORY)).toBeNull();
    });

    it('RPC កំពុងហោះ ➜ ជួរទាំងនោះជាប់សោ (លុបដោយដៃត្រូវរង់ចាំ) · ចម្លើយមក ➜ ដោះសោ', async () => {
        const rows = many(2);
        install(rows, true);
        setMode('cookie');
        let open = () => {};
        lab.gate = new Promise<void>((resolve) => { open = resolve; });
        runAutomaticCleanupRules();
        await flush(10);
        expect(lab.batches).toHaveLength(1);
        expect([...cleanupInFlight].sort()).toEqual(rows.map((r) => r.id).sort());
        expect(await deleteSingleItem(rows[0].id, { confirmed: true, quiet: true })).toBe('blocked');
        expect(lab.tx).toEqual([]);
        open();
        await settle();
        expect(cleanupInFlight.size).toBe(0);
        expect(getAt(HISTORY)).toBeNull();
        expect(Object.keys(getAt(TRASH)).sort()).toEqual(rows.map((r) => r.id).sort());
    });

    it('barcode បិទដែលគ្មានលេខកូដ ➜ គ្មានផែនការ (មិនផ្ញើ codes ទទេទៅ server)', () => {
        install([], true);
        setMode('cookie');
        const made = () => row('id_1758000000001_g', [barcode('G1'), barcode('G2')]);
        expect(pickupCleanupPlan(made(), getServerNow(), 'cookie')).toEqual({ codes: ['G1', 'G2'], trashId: 'id_1758000000001_g' });
        for (const code of ['', undefined, 5]) {
            const broken = made();
            broken.barcodes[1].code = code;
            expect(pickupCleanupPlan(broken, getServerNow(), 'cookie'), String(code)).toBeNull();
        }
    });

    it('ប្តូរហាងពេល RPC កំពុងហោះ ➜ គ្មានផ្លូវចាស់ ឬការសរសេរបន្ត', async () => {
        install(many(2), true);
        setMode('cookie');
        let open = () => {};
        lab.gate = new Promise<void>((resolve) => { open = resolve; });
        runAutomaticCleanupRules();
        await flush(10);
        expect(lab.batches).toHaveLength(1);
        firebaseState.authGeneration++;
        open();
        await settle();
        expect(lab.tx).toEqual([]);
        expect(Object.keys(getAt(HISTORY) || {})).toHaveLength(2);
        expect(Object.keys(getAt(TRASH) || {})).toEqual([]);
        expect(pickupCleanupBatch.inFlight).toBe(false);
        expect(cleanupInFlight.size).toBe(0);
    });

    // CI ផ្នែក 2/5 (supabase-money-multishop · pickup2h/offline-online) ៖ ក្រោយ goOnline ទិដ្ឋភាពនៅចាស់មួយភ្លែត ➜ RPC ក្រុមមិនអាចផ្ញើបានទេ
    // ➜ កញ្ចប់នោះត្រូវទៅផ្លូវចាស់ (claimAndCleanupItem · journal) ដូចមុន ⛔ មិនមែនបោះបង់រហូតជុំក្រោយទេ។
    it.each([
        ['ទិដ្ឋភាពប្រវត្តិចាស់ (listener pending)', () => { dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY); }],
        ['ទិដ្ឋភាពធុងសំរាមបរាជ័យ', () => { dbListenerFailedPaths.add(DB_LISTENER_KEY_DELETED); }]
    ])('%s ➜ ផ្លូវចាស់ claimAndCleanupItem(close) ដូចមុន · គ្មាន RPC', async (_label, gate) => {
        install(many(2), true);
        setMode('cookie');
        (gate as () => void)();
        runAutomaticCleanupRules();
        await settle();
        expect(lab.batches).toEqual([]);
        expect(lab.tx.filter((path) => path.startsWith(HISTORY + '/')).length).toBeGreaterThanOrEqual(2);
        expect(getAt(HISTORY)).toBeNull();
        expect(Object.keys(getAt(TRASH))).toHaveLength(2);
    });

    it('ទិសផ្ទុយ ៖ offline (isDatabaseConnected false) ➜ គ្មាន RPC និងគ្មានផ្លូវចាស់ (ការសម្អាតបំផ្លាញត្រូវការការតភ្ជាប់)', async () => {
        install(many(2), true);
        setMode('cookie');
        firebaseState.isDatabaseConnected = false;
        expect(runAutomaticCleanupRules()).toBeUndefined();
        await settle();
        expect(lab.batches).toEqual([]);
        expect(lab.tx).toEqual([]);
        expect(Object.keys(getAt(HISTORY))).toHaveLength(2);
    });

    it('runAutomaticCleanupRules() ឲ្យ promise ដែលស្ងប់តែក្រោយ RPC ក្រុមចប់ · ការហៅពេល RPC ហោះ មិនទៅផ្លូវចាស់ ហើយរង់ចាំ RPC ដដែល', async () => {
        install(many(3), true);
        setMode('cookie');
        let open = () => {};
        lab.gate = new Promise<void>((resolve) => { open = resolve; });
        const first: any = runAutomaticCleanupRules();
        expect(first).toBeInstanceOf(Promise);
        let firstDone = false;
        first.then(() => { firstDone = true; });
        await flush(10);
        expect(lab.batches).toHaveLength(1);
        const second: any = runAutomaticCleanupRules();
        expect(second).toBeInstanceOf(Promise);
        let secondDone = false;
        second.then(() => { secondDone = true; });
        await flush(10);
        expect(lab.batches).toHaveLength(1);
        expect(lab.tx).toEqual([]);
        expect(firstDone || secondDone).toBe(false);
        open();
        await first;
        await second;
        expect(Object.keys(getAt(TRASH))).toHaveLength(3);
        expect(getAt(HISTORY)).toBeNull();
        expect(pickupCleanupBatch.inFlight).toBe(false);
    });

    it('ទិសផ្ទុយ ៖ ហាង Firebase មិនហៅ RPC ទេ (ផ្លូវចាស់ដដែល)', async () => {
        install(many(3), false);
        setMode('cookie');
        runAutomaticCleanupRules();
        await settle();
        expect(lab.batches).toEqual([]);
        expect(lab.tx.filter((path) => path.startsWith(HISTORY + '/')).length).toBeGreaterThanOrEqual(3);
        expect(Object.keys(getAt(TRASH))).toHaveLength(3);
    });
});
