import { acceptFixtureSession } from './helpers/accepted-session';
import { cleanupServerRead } from './helpers/cleanup-server-read';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState, uiState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, readCleanupJournal, resumeInterruptedCleanups, trashSendTracker } from '../../../../ZoeW/src/domain/cleanup';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { deleteSingleItem } from '../../../../ZoeW/src/features/entry-ops';
import { ABANDON_AGE_MS } from '../../../../ZoeW/src/domain/time-limits';

// 🛡️ ម្ចាស់គម្រោង ៖ «ចាំជួយពនិត្យមើល ទិន្នន័យបាត់ 1» · «ចាំកែកូដហើយសាងកូដតេស្តនឹងអ្នកយាមកុំអោយកើតករណីហ្នឹងទៀត»
// ធ្នូ 2026 ៖ ការសម្អាតស្វ័យប្រវត្តិ (ZTO ត្រឡប់) លុបជួរចេញពីប្រវត្តិ ហើយការសរសេរធុងសំរាមមិនដែលដល់ server ➜ កញ្ចប់ 1 មិននៅប្រវត្តិ
// មិននៅធុងសំរាម មិនបានដកលុយ (ស្កេន 898 · យក 850 · នៅសល់ 47)។ ការអានបង្កាន់ដៃធុងសំរាមដែលបណ្តាញបាត់ ធ្លាប់ក្លាយជា HOLD (មិនសាកម្តងទៀត
// មិនស្តារ) ➜ កញ្ចប់នៅតែក្នុង journal របស់ឧបករណ៍មួយ។ ឥឡូវ ៖ សាកម្តងទៀត · បើនៅតែមិនបាន ដាក់កញ្ចប់ត្រឡប់ចូលប្រវត្តិវិញ។
const HISTORY = 'zoew_scan_history_cod_dod';
const TRASH = 'zoew_recently_deleted_cod_dod';
const DAILY = 'zoew_daily_revenue_cod_dod';
const MONTHLY = 'zoew_monthly_revenue_cod_dod';
const DAY = '2026-09-20';
const MONTH = '2026-09';
const ID = 'id_1758000000000_lost1';
const FIREBASE_HOST = 'https://shop.firebaseio.com';

type TxHook = (info: { path: string; prior: any; proposed: any; apply: () => void }) => any;
const lab = { store: {} as Record<string, any>, tx: [] as { path: string; prior: any; proposed: any }[], updates: [] as string[], hook: null as TxHook | null };

function clone<T>(value: T): T {
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
}
function split(path: string) {
    return String(path || '').split('/').filter(Boolean);
}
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
const INC = '__inc__';
function makeRef(path = '') {
    const p = split(path).join('/');
    return { path: p, key: split(p).pop() || null, toString: () => FIREBASE_HOST + '/' + p };
}
function snap(ref: any, value: any) {
    return { key: ref && ref.key, ref, val: () => clone(value), exists: () => value !== null && value !== undefined };
}
function makeFb() {
    return {
        ref: (_db: any, path = '') => makeRef(path),
        increment: (n: number) => ({ [INC]: n }),
        get: async (ref: any) => snap(ref, getAt(ref.path)),
        update: async (ref: any, updates: any) => {
            for (const key of Object.keys(updates)) {
                const path = [ref.path, key].filter(Boolean).join('/');
                let value = updates[key];
                if (value && typeof value === 'object' && value[INC] !== undefined) value = (Number(getAt(path)) || 0) + value[INC];
                setAt(path, value);
                lab.updates.push(path);
            }
        },
        runTransaction: async (ref: any, updater: any) => {
            const prior = getAt(ref.path);
            const proposed = updater(clone(prior));
            lab.tx.push({ path: ref.path, prior: clone(prior), proposed: clone(proposed) });
            if (proposed === undefined) return { committed: false, snapshot: snap(ref, prior) };
            const apply = () => setAt(ref.path, proposed);
            if (lab.hook) {
                const out = lab.hook({ path: ref.path, prior, proposed, apply });
                if (out !== undefined) return out;
            }
            apply();
            return { committed: true, snapshot: snap(ref, getAt(ref.path)) };
        },
        onValue: () => () => {},
        off: () => {}
    };
}

function staleItem() {
    const createdAt = getServerNow() - ABANDON_AGE_MS - 3600000;
    const c: any = { code: 'C', time: '08:00:00 (' + DAY + ')', cod: 7, dod: 0, locker: 'N/A', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt };
    return { id: ID, phone: '012', scanDate: DAY, time: c.time, createdAt, count: 1, cod: 7, dod: 0, price: 7, isClosed: false, isCalled: false, barcode: 'C', barcodes: [c] } as any;
}
function install() {
    const item = staleItem();
    lab.store = {
        [HISTORY]: { [ID]: clone(item) },
        [DAILY]: { [DAY]: { codDollar: 100, dodDollar: 0, totalCount: 10 } },
        [MONTHLY]: { [MONTH]: { codDollar: 100, dodDollar: 0, totalCount: 10 } }
    };
    const options = { databaseURL: FIREBASE_HOST };
    firebaseState.db = { name: 'test-db', app: { options } } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify(options));
    firebaseState.fb = makeFb() as any;
    firebaseState.firebaseConfig = { databaseURL: FIREBASE_HOST } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'tok' } } as any;
    acceptFixtureSession();
    firebaseState.isDatabaseInitialized = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.sessionExpiryCheck = 'live'; firebaseState.serverClockTrusted = true;
    firebaseState.hasEverConnectedToDatabase = true;
    firebaseState.dbRefHistory = makeRef(HISTORY) as any;
    firebaseState.dbRefDeleted = makeRef(TRASH) as any;
    firebaseState.dbRefDailyRevenue = makeRef(DAILY) as any;
    firebaseState.dbRefMonthlyRevenue = makeRef(MONTHLY) as any;
    firebaseState.dbRefDailyPickup = makeRef('zoew_daily_pickup_cod_dod') as any;
    firebaseState.dbRefDailyCollected = makeRef('zoew_daily_collected_cod_dod') as any;
    dataState.scanHistory = [clone(item)];
    dataState.deletedItems = [];
    dataState.dailyRevenueData = clone(lab.store[DAILY]);
    dataState.monthlyRevenueData = clone(lab.store[MONTHLY]);
    dataState.dailyPickupData = {};
    dataState.dailyCollectedData = {};
    return item;
}

// the network loses `failures` reads of the trash receipt, starting right after the history row is deleted
const net = { rowDeleted: false, failures: 0, lost: 0 };
function loseReceiptReadsAfterDelete(failures: number) {
    net.rowDeleted = false;
    net.failures = failures;
    net.lost = 0;
    lab.hook = ({ path, proposed }) => {
        if (path === HISTORY + '/' + ID && proposed === null) net.rowDeleted = true;
        return undefined;
    };
}
// the trash copy lands on the server, but its reply is lost, and every receipt read after it is lost too
function loseTrashReplyThenReads() {
    net.rowDeleted = false;
    net.failures = Number.MAX_SAFE_INTEGER;
    net.lost = 0;
    let replied = false;
    lab.hook = ({ path, proposed, apply }) => {
        if (path === TRASH + '/' + ID && proposed && !replied) {
            replied = true;
            apply();
            net.rowDeleted = true;
            throw new TypeError('Failed to fetch');
        }
        return undefined;
    };
}
// the first `unreadable` receipt reads are lost (nothing sent); the next send lands but its own reply carries `finalError`
function loseReadsThenFinalReply(unreadable: number, finalError: () => any, landed = true) {
    net.rowDeleted = false;
    net.failures = unreadable;
    net.lost = 0;
    let replied = false;
    lab.hook = ({ path, proposed, apply }) => {
        if (path === HISTORY + '/' + ID && proposed === null) net.rowDeleted = true;
        if (path === TRASH + '/' + ID && proposed && !replied) {
            replied = true;
            if (landed) apply();
            throw finalError();
        }
        return undefined;
    };
}
const flush = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const trashCopiesOf = (code: string): any[] => Object.values(getAt(TRASH) || {}).filter((t: any) => t && Array.isArray(t.barcodes) && t.barcodes.some((b: any) => b && b.code === code));
const historyCodes = (): string[] => Object.values(getAt(HISTORY) || {}).flatMap((t: any) => (t && Array.isArray(t.barcodes) ? t.barcodes.map((b: any) => b.code) : []));

beforeEach(() => {
    lab.tx = [];
    lab.updates = [];
    lab.hook = null;
    uiState.toasts = [];
    try { localStorage.clear(); } catch {}
    (window as any).ZoeErrors = { capture: vi.fn() };
    cleanupInFlight.clear();
    cleanupJournalLive.clear();
    dbListenerPendingPaths.clear();
    dbListenerFailedPaths.clear();
    const read = cleanupServerRead(getAt);
    vi.stubGlobal('fetch', vi.fn(async (input: any, init?: any) => {
        const path = decodeURIComponent(new URL(String(input)).pathname.slice(1, -5));
        if (net.rowDeleted && net.lost < net.failures && path.startsWith('zoew_trash_consumptions/')) {
            net.lost++;
            throw new TypeError('Failed to fetch');
        }
        return read(input, init);
    }));
    vi.stubGlobal('confirm', () => true);
    // ម៉ោងរង់ចាំខ្លី (ការសម្រាករបស់ `retryAsync()` និង `wait()` ក្នុងឯកសារនេះ) ដើរលឿន ១០០ ដងស្មើគ្នា ⛔ ពិដាន `dbOp` 15 វិ. នៅតាមម៉ោងពិត
    const pause = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', (run: () => void, ms = 0, ...rest: unknown[]) => pause(run, ms > 0 && ms < 15000 ? ms / 100 : ms, ...rest as []));
    firebaseState.authGeneration++;
});

afterEach(() => {
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

describe('ការសម្អាតស្វ័យប្រវត្តិ ៖ ការអានបង្កាន់ដៃធុងសំរាមបាត់ក្រោយលុបជួរ ➜ កញ្ចប់មិនបាត់', () => {
    it('១. បណ្តាញបាត់ការអាន 1 ដង ➜ សាកម្តងទៀត ➜ កញ្ចប់ចូលធុងសំរាម «ត្រឡប់» · ដកលុយម្តង · journal ទទេ', async () => {
        install();
        loseReceiptReadsAfterDelete(1);
        await claimAndCleanupItem(ID, 'abandon');
        await wait(2500);
        await flush();
        expect(net.lost).toBe(1);
        expect(historyCodes()).not.toContain('C');
        const copies = trashCopiesOf('C');
        expect(copies).toHaveLength(1);
        expect(copies[0].trashReason).toBe('returned');
        expect(getAt(DAILY + '/' + DAY).totalCount).toBe(9);
        expect(getAt(DAILY + '/' + DAY).codDollar).toBe(93);
        expect(readCleanupJournal()).toHaveLength(0);
    }, 20000);

    it('២. បណ្តាញបាត់ការអានគ្រប់ដង ➜ ដាក់កញ្ចប់ត្រឡប់ចូលប្រវត្តិវិញ · គ្មានធុងសំរាម · មិនកែលុយ · Sentry money', async () => {
        install();
        loseReceiptReadsAfterDelete(Number.MAX_SAFE_INTEGER);
        await claimAndCleanupItem(ID, 'abandon');
        await wait(12500);
        await flush();
        expect(net.lost).toBeGreaterThanOrEqual(4);
        expect(historyCodes()).toContain('C');
        expect(trashCopiesOf('C')).toHaveLength(0);
        expect(dataState.deletedItems, 'ធុងសំរាមលើអេក្រង់មិនបង្ហាញកញ្ចប់ដែលត្រឡប់ទៅប្រវត្តិ').toEqual([]);
        expect(getAt(DAILY + '/' + DAY).totalCount).toBe(10);
        expect(getAt(DAILY + '/' + DAY).codDollar).toBe(100);
        expect(readCleanupJournal()).toHaveLength(0);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ zone: 'money' }));
    }, 30000);

    it('៤. ធុងសំរាមដល់ server តែចម្លើយបាត់ ហើយការអានបាត់គ្រប់ដង ➜ មិនដាក់ត្រឡប់ចូលប្រវត្តិ (កុំឲ្យមានពីរកន្លែង) · journal នៅ · Sentry money', async () => {
        install();
        loseTrashReplyThenReads();
        await claimAndCleanupItem(ID, 'abandon');
        await wait(12500);
        await flush();
        expect(net.lost).toBeGreaterThanOrEqual(3);
        expect(historyCodes()).not.toContain('C');
        expect(trashCopiesOf('C')).toHaveLength(1);
        expect(getAt(DAILY + '/' + DAY).totalCount).toBe(10);
        expect(readCleanupJournal()).toHaveLength(1);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledWith(expect.objectContaining({ message: 'Cleanup trash held after the history row was deleted' }), expect.objectContaining({ zone: 'money', cause: 'TRASH_SLOT_UNREADABLE' }));
    }, 30000);

    it('៥. trashSendTracker ៖ ការអានបាត់មុនផ្ញើ ➜ ដាក់ត្រឡប់បាន · ក្រោយផ្ញើ (ឬមិនដឹង) ➜ រង់ចាំ · HOLD ➜ រង់ចាំជានិច្ច', async () => {
        const unreadable = () => Object.assign(new Error('TRASH_SLOT_UNREADABLE'), { trashNotSent: true });
        const fresh = trashSendTracker();
        await expect(fresh.claim(Promise.reject(unreadable()))).rejects.toThrow('TRASH_SLOT_UNREADABLE');
        expect(fresh.holds(unreadable())).toBe(false);
        expect(fresh.holds(new Error('TRASH_GENERATION_HOLD'))).toBe(true);
        expect(fresh.holds(new TypeError('Failed to fetch'))).toBe(false);
        const sentLost = trashSendTracker();
        await expect(sentLost.claim(Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow('Failed to fetch');
        expect(sentLost.holds(unreadable())).toBe(true);
        const sentOk = trashSendTracker();
        await expect(sentOk.claim(Promise.resolve(true))).resolves.toBe(true);
        expect(sentOk.holds(unreadable())).toBe(true);
        const lostReply = () => Object.assign(new Error('disconnect'), { txOutcome: 'unknown' });
        const finalLost = trashSendTracker();
        await expect(finalLost.claim(Promise.reject(lostReply()))).rejects.toThrow('disconnect');
        expect(finalLost.holds(lostReply())).toBe(true);
        const refused = () => Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' });
        const finalRefused = trashSendTracker();
        await expect(finalRefused.claim(Promise.reject(refused()))).rejects.toThrow('permission_denied');
        expect(finalRefused.holds(refused())).toBe(false);
        const notApplied = () => Object.assign(new Error('write_journal_unavailable'), { txOutcome: 'not-applied' });
        const finalNotApplied = trashSendTracker();
        await expect(finalNotApplied.claim(Promise.reject(notApplied()))).rejects.toThrow('write_journal_unavailable');
        expect(finalNotApplied.holds(notApplied())).toBe(false);
    });

    it('៦. ការអានបាត់ ៣ ដង (មិនទាន់ផ្ញើ) ➜ ការផ្ញើលើកទី ៤ ដល់ server តែចម្លើយបាត់ ➜ មិនដាក់ត្រឡប់ចូលប្រវត្តិ · journal ដកលុយតែម្តង ទោះ resume ម្តងទៀត (A640)', async () => {
        install();
        loseReadsThenFinalReply(3, () => Object.assign(new Error('disconnect'), { txOutcome: 'unknown' }));
        await claimAndCleanupItem(ID, 'abandon');
        await wait(12500);
        await flush();
        expect(net.lost).toBe(3);
        expect(historyCodes()).not.toContain('C');
        expect(trashCopiesOf('C')).toHaveLength(1);
        expect([10, 9]).toContain(getAt(DAILY + '/' + DAY).totalCount);
        expect(readCleanupJournal()).toHaveLength(getAt(DAILY + '/' + DAY).totalCount === 10 ? 1 : 0);
        expect((window as any).ZoeErrors.capture).toHaveBeenCalledWith(expect.objectContaining({ message: 'Cleanup trash held after the history row was deleted' }), expect.objectContaining({ zone: 'money' }));
        expect((window as any).ZoeErrors.capture).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ context: 'claimAndCleanupItem trash write failed after retries' }));
        lab.hook = null;
        net.failures = 0;
        dataState.scanHistory = Object.values(getAt(HISTORY) || {}) as any;
        dataState.deletedItems = Object.values(getAt(TRASH) || {}) as any;
        await resumeInterruptedCleanups();
        await wait(500);
        await flush();
        expect(historyCodes()).not.toContain('C');
        const copies = trashCopiesOf('C');
        expect(copies).toHaveLength(1);
        expect(copies[0].trashReason).toBe('returned');
        expect(getAt(DAILY + '/' + DAY).totalCount).toBe(9);
        expect(getAt(DAILY + '/' + DAY).codDollar).toBe(93);
        expect(getAt(MONTHLY + '/' + MONTH).totalCount).toBe(9);
        expect(readCleanupJournal()).toHaveLength(0);
    }, 40000);

    it('៧. control ៖ ការផ្ញើលើកទី ៤ ត្រូវ server បដិសេធជាស្ថាពរ ➜ ដាក់ត្រឡប់ចូលប្រវត្តិ · គ្មានធុងសំរាម · មិនកែលុយ', async () => {
        install();
        loseReadsThenFinalReply(3, () => Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED' }), false);
        await claimAndCleanupItem(ID, 'abandon');
        await wait(12500);
        await flush();
        expect(net.lost).toBe(3);
        expect(historyCodes()).toContain('C');
        expect(trashCopiesOf('C')).toHaveLength(0);
        expect(dataState.deletedItems, 'ធុងសំរាមលើអេក្រង់មិនបង្ហាញកញ្ចប់ដែលត្រឡប់ទៅប្រវត្តិ').toEqual([]);
        expect(getAt(DAILY + '/' + DAY).totalCount).toBe(10);
        expect(readCleanupJournal()).toHaveLength(0);
    }, 40000);

    it('៨. អ្នកប្រើចុច «លុប» ហើយធុងសំរាមត្រូវ server បដិសេធ ➜ ជួរត្រឡប់ចូលប្រវត្តិ · ធុងសំរាមទទេ (server និងអេក្រង់) · មិនកែលុយ · journal ទទេ', async () => {
        const item = install();
        lab.hook = ({ path, proposed }) => {
            if (path.startsWith(TRASH + '/') && proposed) throw Object.assign(new Error('permission_denied'), { code: 'PERMISSION_DENIED', noRetry: true });
            return undefined;
        };
        expect(await deleteSingleItem(ID)).toBe('failed');
        await flush();
        expect(historyCodes()).toEqual(['C']);
        expect(getAt(HISTORY + '/' + ID)).toMatchObject({ id: ID, phone: item.phone, cod: 7, count: 1 });
        expect(getAt(TRASH)).toBeNull();
        expect(dataState.deletedItems).toEqual([]);
        expect(getAt(DAILY + '/' + DAY)).toEqual({ codDollar: 100, dodDollar: 0, totalCount: 10 });
        expect(readCleanupJournal()).toEqual([]);
        expect(uiState.toasts.map((toast: any) => JSON.stringify(toast)).join(' ')).not.toContain('បានលុបទៅធុងសំរាម');
    }, 20000);

    it('៣. គ្មានចុងផ្លូវណាដែលកញ្ចប់ «មិននៅប្រវត្តិ មិននៅធុងសំរាម» ក្រោយការអានបាត់ 0–5 ដង', async () => {
        for (const failures of [0, 2, 5]) {
            install();
            loseReceiptReadsAfterDelete(failures);
            await claimAndCleanupItem(ID, 'abandon');
            await wait(failures ? 12500 : 200);
            await flush();
            const inHistory = historyCodes().includes('C');
            const inTrash = trashCopiesOf('C').length === 1;
            expect(inHistory !== inTrash).toBe(true);
            expect(getAt(DAILY + '/' + DAY).totalCount).toBe(inTrash ? 9 : 10);
        }
    }, 60000);
});
