import { rowOperationActive } from '../../../../ZoeW/src/services/row-operation-lock';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as barcodes from '../../../../ZoeW/src/domain/barcode';

const NOW = Date.UTC(2026, 9, 29, 4);
const PATH = 'zoew_scan_history_cod_dod/parcel';
const SOURCE = ts.transpileModule(readFileSync(path.join(__dirname, '../../../../ZoeW/src/domain/trash-claim.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
}).outputText;
const copy = (value: any) => value === undefined ? value : JSON.parse(JSON.stringify(value));
let server: any;
let storage: Map<string, string>;
let writes: number;
let denyStorage: boolean;
let clockTrusted = true;
let clockGeneration = 0;

function lockManager() {
    const held = new Set<string>();
    const releases = new Map<string, () => void>();
    return {
        held,
        request: vi.fn((name: string, options: any, callback?: any) => {
            const cb = callback || options;
            if (held.has(name)) return Promise.resolve(cb(null));
            held.add(name);
            const crashed = new Promise<void>(resolve => releases.set(name, resolve));
            const work = Promise.resolve().then(() => cb({ name }));
            return Promise.race([work, crashed]).finally(() => { held.delete(name); releases.delete(name); });
        }),
        crash: async () => { releases.forEach(release => release()); await Promise.resolve(); await Promise.resolve(); }
    };
}

function tab(locks?: ReturnType<typeof lockManager>, start: { historyPending?: boolean; coldCache?: boolean; history?: any[]; scopePending?: boolean; offline?: boolean } = {}) {
    const state = { db: { test: true }, fb: null as any, authGeneration: 1, isDatabaseConnected: start.offline !== true };
    const guesses: any[] = [];
    let asked = 0;
    const scope = () => 'firebase:https://tab-claim.firebaseio.com|user';
    const store = {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { if (denyStorage) throw new Error('quota'); storage.set(key, value); },
        removeItem: (key: string) => storage.delete(key)
    };
    const modules: Record<string, any> = {
        '../core/state': { firebaseState: state, dataState: { get scanHistory() { return start.history ?? [copy(server)]; } } },
        '../services/row-operation-lock': { rowOperationActive },
        '../core/clock': { getServerClockBounds: () => clockTrusted ? { lowerMs: Date.now(), upperMs: Date.now() } : null, getServerNow: () => Date.now(), captureClockOperation: () => { const generation = clockGeneration, trusted = clockTrusted; return { current: () => trusted && clockTrusted && generation === clockGeneration }; } },
        '../core/shop-scope': { liveShopScope: scope, shopScopePending: () => start.scopePending === true },
        '../core/storage': {
            appLocalStore: store,
            safeStoreGet: (s: typeof store, key: string) => s.getItem(key),
            safeStoreSet: (s: typeof store, key: string, value: string) => { try { s.setItem(key, value); return true; } catch { return false; } },
            safeStoreRemove: (s: typeof store, key: string) => s.removeItem(key)
        },
        './barcode': barcodes,
        '../services/network': { dbOp: (p: Promise<any>) => p, dbOpStalled: () => false },
        '../core/quiet': { quietFailure: () => {}, quietly: () => () => {} },
        '../services/listener-health': { dbListenerViewIsStale: () => start.historyPending === true },
        '../core/text': { DB_LISTENER_KEY_HISTORY: 'history' }
    };
    state.fb = {
        ref: (_db: any, path: string) => ({ path }),
        runTransaction: async (ref: { path: string }, update: (v: any) => any) => {
            asked++;
            expect(ref.path).toBe(PATH);
            if (start.coldCache) {
                const guess = update(null); guesses.push(guess);
                if (guess === undefined) return { committed: false, snapshot: { val: () => null } };
                if (server === null) return { committed: true, snapshot: { val: () => null } };
            }
            const next = update(copy(server));
            if (next !== undefined) { server = copy(next); writes++; }
            return { committed: next !== undefined, snapshot: { val: () => copy(server) } };
        }
    };
    const exports: any = {};
    vm.runInNewContext(SOURCE, { exports, require: (name: string) => {
        if (!modules[name]) throw new Error('Unexpected import: ' + name);
        return modules[name];
    }, navigator: locks ? { locks } : {}, Date, Math, Map, Set, Promise, console, setTimeout, clearTimeout });
    return { api: exports, scope, state, guesses, asked: () => asked };
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
    server = { id: 'parcel', barcodes: [{ code: 'TAB001', cod: 12.5, dod: 1, isClosed: false }] };
    storage = new Map(); writes = 0; denyStorage = false; clockTrusted = true; clockGeneration = 0;
});
afterEach(() => vi.useRealTimers());

it('tab B មិនចាត់ទុក journal របស់ tab A ថាជា claim ស្លាប់', async () => {
    const locks = lockManager(); const a = tab(locks); const b = tab(locks);
    const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    expect(b.api.trashClaimHeldByOther(server.barcodes[0], 'new_token_b', NOW)).toBe(true);
    await claim.settle(false);
});

it('tab B មិនលួច claim របស់ tab A ដែលកំពុងរង់ចាំចម្លើយ', async () => {
    const locks = lockManager(); const a = tab(locks); const b = tab(locks);
    const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    const before = copy(server);
    const result = await b.api.claimTrashBarcodes('parcel', 'new_token_b', () => ['TAB001']);
    expect(result.state).toBe('busy');
    expect(server).toEqual(before);
    await claim.settle(false);
});

it('ការសង្គ្រោះ tab B មិនដោះ claim រស់របស់ tab A', async () => {
    const locks = lockManager(); const a = tab(locks); const b = tab(locks);
    const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    const before = copy(server); const priorWrites = writes;
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(server).toEqual(before); expect(writes).toBe(priorWrites);
    expect(b.api.pendingTrashClaims(b.scope())).toHaveLength(1);
    await claim.settle(false);
});

it('ក្រោយ tab A ស្លាប់ សោ browser រលត់ ➜ tab B ដោះ claim រួចស្កេនបន្តបាន', async () => {
    const locks = lockManager(); const a = tab(locks); const b = tab(locks);
    const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    await locks.crash();
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(server.barcodes[0].trashClaim).toBeUndefined();
    expect(b.api.pendingTrashClaims(b.scope())).toEqual([]);
    expect((await b.api.claimTrashBarcodes('parcel', 'new_token_b', () => ['TAB001'])).state).toBe('claimed');
});

it('គ្មាន Web Locks ៖ tab B មិនសន្មត claim ថ្មីជាស្លាប់ · ផុត lease ទើបដោះ', async () => {
    const a = tab(); const b = tab(); const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    const before = copy(server);
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(server).toEqual(before);
    vi.setSystemTime(NOW + a.api.trashClaimPolicy().staleMs + 1);
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(server.barcodes[0].trashClaim).toBeUndefined();
});

it('journal សរសេរមិនបាន ➜ start បដិសេធ មុនប៉ះ server', async () => {
    const a = tab(lockManager()); const claim = a.api.beginTrashClaim('parcel');
    denyStorage = true;
    await expect(Promise.resolve().then(() => claim.start())).rejects.toThrow('write_journal_unavailable');
    expect(writes).toBe(0);
    await claim.settle(false);
});

it('claim ស្លាប់ក្នុង document ដដែលនៅតែអាចសង្គ្រោះភ្លាម', async () => {
    const a = tab(); const dead = 'dead_token_123';
    a.api.noteTrashClaim('parcel', dead);
    await a.api.claimTrashBarcodes('parcel', dead, () => ['TAB001']);
    expect(a.api.trashClaimHeldByOther(server.barcodes[0], 'next_token_123', NOW)).toBe(false);
    expect((await a.api.claimTrashBarcodes('parcel', 'next_token_123', () => ['TAB001'])).state).toBe('claimed');
});

it('tab កំណែចាស់មិនឃើញ token ថ្មីក្នុង journal v1 ហើយ v1 មិនត្រូវផ្លាស់ដោយទាយ', async () => {
    const prior = JSON.stringify([{ itemId: 'parcel', token: 'old_token_123', scope: 'old-shop' }]);
    storage.set('zoew_trash_claims_v1', prior);
    const a = tab(lockManager()); const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    expect(a.api.trashClaimPolicy().storeKey).not.toBe('zoew_trash_claims_v1');
    expect(storage.get('zoew_trash_claims_v1')).toBe(prior);
    expect(a.api.pendingTrashClaims(a.scope()).map((row: any) => row.token)).toEqual([claim.token]);
    await claim.settle(false);
    expect(storage.get('zoew_trash_claims_v1')).toBe(prior);
});

it('សោនៅរស់រហូតដល់ការដោះ claim លើ server ចប់', async () => {
    const locks = lockManager(); const a = tab(locks); const b = tab(locks);
    const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    const execute = a.state.fb.runTransaction;
    let continueRelease!: () => void;
    const barrier = new Promise<void>(resolve => { continueRelease = resolve; });
    a.state.fb.runTransaction = async (...args: any[]) => { await barrier; return execute(...args); };
    const settling = claim.settle(false);
    expect(locks.held.has('zoew-trash-claim:' + claim.token)).toBe(true);
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(server.barcodes[0].trashClaim).toBe(claim.token);
    continueRelease(); await settling;
    await Promise.resolve(); await Promise.resolve();
    expect(locks.held.has('zoew-trash-claim:' + claim.token)).toBe(false);
});

it('ប្ដូរ session ខណៈរង់ចាំសោ ➜ មិនបោះពុម្ព journal ឬសរសេរទៅ session ថ្មី', async () => {
    const locks = lockManager();
    const request = locks.request;
    let continueStart!: () => void;
    const barrier = new Promise<void>(resolve => { continueStart = resolve; });
    locks.request = vi.fn(async (...args: Parameters<typeof request>) => { await barrier; return request(...args); });
    const a = tab(locks); const claim = a.api.beginTrashClaim('parcel');
    const starting = Promise.resolve(claim.start());
    a.state.authGeneration++;
    continueStart();
    await expect(starting).rejects.toThrow('TRASH_CLAIM_SESSION_SWITCHED');
    expect(a.api.pendingTrashClaims(a.scope())).toEqual([]);
    expect(writes).toBe(0);
    await claim.settle(false);
    await Promise.resolve(); await Promise.resolve();
    expect(locks.held.size).toBe(0);
});

it('browser បដិសេធសោ ➜ មិនធ្វើសកម្មភាពដោយគ្មានម្ចាស់', async () => {
    const locks = lockManager();
    locks.request = vi.fn(async () => { throw new Error('locks unavailable'); });
    const a = tab(locks); const claim = a.api.beginTrashClaim('parcel');
    await expect(Promise.resolve(claim.start())).rejects.toThrow('locks unavailable');
    expect(a.api.pendingTrashClaims(a.scope())).toEqual([]);
    expect(writes).toBe(0);
    await claim.settle(false);
});


it('នាឡិកាមិនទុកចិត្ត មិនបង្កើត claim ថ្មី', async () => {
    const a = tab(); clockTrusted = false;
    const before = copy(server);
    await a.api.claimTrashBarcodes('parcel', 'new_token', () => ['TAB001']);
    expect(server).toEqual(before); expect(writes).toBe(0);
});

it('នាឡិកាប្ដូរជំនាន់ ហើយ Sync វិញ មិនបើក updater ចាស់', async () => {
    const a = tab(); const execute = a.state.fb.runTransaction;
    a.state.fb.runTransaction = (ref: any, update: any) => {
        clockGeneration++;
        return execute(ref, update);
    };
    const before = copy(server);
    await a.api.claimTrashBarcodes('parcel', 'new_token', () => ['TAB001']);
    expect(server).toEqual(before); expect(writes).toBe(0);
});

it('ដោះ claim ផុតកំណត់ មិនបន្តក្រោយប្ដូរជំនាន់នាឡិកា', async () => {
    const a = tab(); server.barcodes[0].trashClaim = 'old_token';
    server.barcodes[0].trashClaimAt = NOW - 2 * a.api.trashClaimPolicy().staleMs;
    const execute = a.state.fb.runTransaction;
    a.state.fb.runTransaction = (ref: any, update: any) => { clockGeneration++; return execute(ref, update); };
    const before = copy(server);
    expect(await a.api.releaseTrashClaims('parcel', 'old_token', undefined, true)).toBe(false);
    expect(server).toEqual(before);
});

// A1007 ៖ SDK Firebase ពិតហៅ updater ជាមួយ null មុន ពេល cache មិនទាន់មានជួរ ៖ undefined ➜ បោះបង់ភ្លាម មិនសួរ Server · null ➜ Server ប្រៀបធៀប រួចហៅម្តងទៀតជាមួយតម្លៃពិត
async function deadClaim(locks: ReturnType<typeof lockManager>) {
    const a = tab(locks); const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    expect(server.barcodes[0].trashClaim).toBe(claim.token);
    await locks.crash();
}

it('A1007 ៖ បើក App វិញ ហើយបញ្ជីមិនទាន់មកដល់ ➜ ជុំដំបូងដោះ claim របស់ខ្លួន មិនរង់ចាំជុំក្រោយ', async () => {
    const locks = lockManager(); await deadClaim(locks);
    const b = tab(locks, { historyPending: true, coldCache: true });
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(server.barcodes[0].trashClaim).toBeUndefined();
    expect(server.barcodes[0].trashClaimAt).toBeUndefined();
    expect(server.barcodes[0]).toMatchObject({ code: 'TAB001', cod: 12.5, dod: 1, isClosed: false });
    expect(b.api.pendingTrashClaims(b.scope())).toEqual([]);
});

it('A1007 ៖ ជួរលែងមានលើ Server ➜ មិនបង្កើតជួរវិញ ហើយ journal ចប់', async () => {
    const locks = lockManager(); await deadClaim(locks);
    server = null; const priorWrites = writes;
    const b = tab(locks, { historyPending: true, coldCache: true });
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(server).toBeNull(); expect(writes).toBe(priorWrites);
    expect(b.api.pendingTrashClaims(b.scope())).toEqual([]);
});

it('A1007 ៖ ប្តូរ session កណ្តាលទី ➜ មិនស្នើ null ហើយទុក journal', async () => {
    const locks = lockManager(); await deadClaim(locks);
    const before = copy(server);
    const b = tab(locks, { historyPending: true, coldCache: true });
    const run = b.state.fb.runTransaction;
    b.state.fb.runTransaction = (ref: any, update: any) => { b.state.authGeneration++; return run(ref, update); };
    await b.api.releaseLeftoverTrashClaims(b.scope(), () => true);
    expect(b.guesses).toEqual([undefined]);
    expect(server).toEqual(before);
    expect(b.api.pendingTrashClaims(b.scope())).toHaveLength(1);
});

it('A1007 ៖ បញ្ជីស្រស់រួចថាជួរលែងមាន ➜ មិនសួរ Server ឥតប្រយោជន៍', async () => {
    const b = tab(lockManager(), { coldCache: true });
    await b.api.releaseTrashClaims('parcel', 'old_token');
    expect(b.guesses).toEqual([undefined]);
    expect(writes).toBe(0);
});

// A1008 ៖ ទូរស័ព្ទដែលលុបពាក់កណ្តាល មិនដែលបើកវិញ (បាត់ · លុប App) ➜ claim ផុត ២៤ ម៉ោងមិនកាន់អ្វីទៀត (writes-recovery.md) ប៉ុន្តែគ្មាននរណាដោះវា ➜ បិទ ឬបើកកញ្ចប់នោះមិនបានរហូត
const HOUR = 60 * 60 * 1000;
const claimedAt = (at: number) => { server.barcodes[0].trashClaim = 'lost_phone_1'; server.barcodes[0].trashClaimAt = at; };

it('A1008 ៖ claim របស់ទូរស័ព្ទបាត់ ផុត ២៤ ម៉ោង ➜ ឧបករណ៍ណាក៏ដោះបាន ដោយមិនប៉ះអ្វីផ្សេង', async () => {
    const plain = copy(server); claimedAt(NOW - 25 * HOUR);
    const b = tab(lockManager());
    await b.api.releaseExpiredTrashClaims();
    expect(server).toEqual(plain);
    const done = writes; await b.api.releaseExpiredTrashClaims();
    expect(writes).toBe(done);
});

it.each([
    ['claim ២៣ ម៉ោងនៅរស់', () => claimedAt(NOW - 23 * HOUR), {}],
    ['ម៉ោង Server មិនទុកចិត្ត', () => { claimedAt(NOW - 25 * HOUR); clockTrusted = false; }, {}],
    ['ទិដ្ឋភាពបញ្ជីមិនទាន់ស្រស់', () => claimedAt(NOW - 25 * HOUR), { historyPending: true }],
    ['ហាងមិនទាន់ដឹង', () => claimedAt(NOW - 25 * HOUR), { scopePending: true }],
    ['អ៊ីនធឺណិតដាច់', () => claimedAt(NOW - 25 * HOUR), { offline: true }],
    ['ជួរកំពុងផ្ទៀងប្រាក់', () => { claimedAt(NOW - 25 * HOUR); server.scanPending = { id: 'x', phase: 'reserved' }; }, {}]
])('A1008 ៖ %s ➜ មិនដោះ ហើយមិនសួរ Server', async (_name, seed, start) => {
    seed(); const before = copy(server);
    const b = tab(lockManager(), start);
    await b.api.releaseExpiredTrashClaims();
    expect(server).toEqual(before);
    expect(b.asked()).toBe(0);
});

it('A1008 ៖ ប្រតិបត្តិការដែល tab នេះកំពុងធ្វើ ➜ មិនដោះ claim របស់ខ្លួន ទោះម៉ោងលើវាចាស់', async () => {
    const a = tab(lockManager()); const claim = a.api.beginTrashClaim('parcel');
    await claim.start(); await a.api.claimTrashBarcodes('parcel', claim.token, () => ['TAB001']);
    server.barcodes[0].trashClaimAt = NOW - 25 * HOUR;
    const asked = a.asked(); await a.api.releaseExpiredTrashClaims();
    expect(a.asked()).toBe(asked);
    expect(server.barcodes[0].trashClaim).toBe(claim.token);
    await claim.settle(false);
});

it('A1008 ៖ ជុំថ្មីចាប់ផ្តើមពេលជុំចាស់មិនទាន់ចប់ ➜ សួរ Server តែម្តង', async () => {
    claimedAt(NOW - 25 * HOUR);
    const b = tab(lockManager(), { history: [copy(server)] });
    await Promise.all([b.api.releaseExpiredTrashClaims(), b.api.releaseExpiredTrashClaims()]);
    expect(b.asked()).toBe(1);
    expect(server.barcodes[0].trashClaim).toBeUndefined();
});

it('A1008 ៖ ប្តូរ session រវាងជួរ ➜ ឈប់ មិនប៉ះជួរបន្ទាប់', async () => {
    claimedAt(NOW - 25 * HOUR);
    const b = tab(lockManager(), { history: [copy(server), copy(server)] });
    const run = b.state.fb.runTransaction;
    b.state.fb.runTransaction = async (ref: any, update: any) => { const out = await run(ref, update); b.state.authGeneration++; return out; };
    await b.api.releaseExpiredTrashClaims();
    expect(b.asked()).toBe(1);
});

it('A1008 ៖ ទិដ្ឋភាពចាស់ថាផុត តែ Server មាន claim ថ្មីនៃប្រតិបត្តិការដដែល ➜ មិនលួច', async () => {
    claimedAt(NOW - 25 * HOUR); const old = [copy(server)];
    server.barcodes[0].trashClaimAt = NOW - HOUR; const before = copy(server);
    const b = tab(lockManager(), { history: old });
    await b.api.releaseExpiredTrashClaims();
    expect(server).toEqual(before);
});
