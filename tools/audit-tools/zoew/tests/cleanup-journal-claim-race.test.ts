import { acceptFixtureSession } from './helpers/accepted-session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { getServerNow } from '../../../../ZoeW/src/core/clock';
import { dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { claimAndCleanupItem, cleanupInFlight, cleanupJournalLive, cleanupOperationOwners, clearCleanupJournalEntry, finishCleanupCollected, markCleanupJournalStage, noteCleanupJournalEntry, patchCleanupJournalEntry, readCleanupJournal, releaseCleanupJournalLive } from '../../../../ZoeW/src/domain/cleanup';
import { LOCK_STALL_RELEASE_MS } from '../../../../ZoeW/src/services/network';

const ID = 'id_journal_race';
const HISTORY = 'zoew_scan_history_cod_dod/' + ID;
const TRASH = 'zoew_recently_deleted_cod_dod/';
const clone = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
const flush = async () => { for (let i = 0; i < 160; i++) await Promise.resolve(); };
const rows = new Map<string, any>();
const snapshot = (value: any) => ({ val: () => clone(value), exists: () => value !== null });
let hook: ((path: string, result: any) => Promise<any> | undefined) | null;

function seed(code: string) {
    const now = getServerNow();
    const barcode = { code, cod: 10, dod: 2, isClosed: true, isDeducted: false,
        createdAt: now - 4 * 3600000, closedAt: now - 3 * 3600000 };
    const item = { id: ID, phone: '012', scanDate: '2026-10-26', createdAt: barcode.createdAt,
        closedAt: barcode.closedAt, isClosed: true, count: 1, cod: 10, dod: 2, price: 12,
        barcode: code, barcodes: [barcode] };
    rows.set(HISTORY, clone(item));
    dataState.scanHistory = [clone(item)] as any;
}

beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    rows.clear(); hook = null;
    cleanupInFlight.clear(); cleanupOperationOwners.clear(); cleanupJournalLive.clear();
    dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
    firebaseState.authGeneration++;
    firebaseState.db = { name: 'journal-race' } as any;
    localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://journal-race.firebaseio.com' }));
    firebaseState.firebaseConfig = { databaseURL: 'https://journal-race.firebaseio.com' } as any;
    firebaseState.auth = { currentUser: { uid: 'u1', getIdToken: async () => 'fixture-token' } } as any;
    firebaseState.isDatabaseInitialized = true;
    firebaseState.isDatabaseConnected = true;
    firebaseState.sessionExpiryCheck = 'live'; firebaseState.serverClockTrusted = true;
    firebaseState.hasEverConnectedToDatabase = true;
    const ref = (_db: any, path = '') => ({ path, key: path.split('/').pop(), toString: () => 'https://journal-race.firebaseio.com/' + path });
    firebaseState.fb = {
        ref,
        get: async (r: any) => snapshot(rows.get(r.path) ?? null),
        runTransaction: async (r: any, update: any) => {
            const prior = clone(rows.get(r.path) ?? null);
            const next = update(prior);
            if (next === undefined) return { committed: false, snapshot: snapshot(prior) };
            rows.set(r.path, clone(next));
            const result = { committed: true, snapshot: snapshot(next) };
            return hook?.(r.path, result) ?? result;
        }
    } as any;
    acceptFixtureSession();
    vi.stubGlobal('fetch', async (input: string) => {
        const url = new URL(String(input));
        if (url.origin !== 'https://journal-race.firebaseio.com' || !url.pathname.endsWith('.json')) throw new Error('Unexpected fixture read');
        return new Response(JSON.stringify(rows.get(decodeURIComponent(url.pathname.slice(1, -5))) ?? null), { status: 200 });
    });
    dataState.deletedItems = [];
    dataState.dailyCollectedData = {};
    dataState.dailyPickupData = {};
    dataState.dailyRevenueData = { '2026-10-26': { codDollar: 20, dodDollar: 4, totalCount: 2 } } as any;
    dataState.monthlyRevenueData = { '2026-10': { codDollar: 20, dodDollar: 4, totalCount: 2 } } as any;
    (window as any).ZoeErrors = { capture: vi.fn() };
});

afterEach(async () => {
    firebaseState.authGeneration++;
    firebaseState.db = null;
    for (const id of cleanupJournalLive.keys()) releaseCleanupJournalLive(id);
    await flush();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as any).ZoeErrors;
});

describe('a late cleanup may only clear its own durable claim', () => {
    it.each([false, true])('old trash ACK after the timeout cannot erase a newer claim for the same history id (same timestamp=%s)', async (sameTimestamp) => {
        seed('A');
        const initialClock = Date.now();
        let releaseOld!: () => void;
        let releaseNext!: () => void;
        let holdingOld = false;
        let holdingNext = false;
        hook = (path, result) => {
            if (path === TRASH + ID && !holdingOld) {
                holdingOld = true;
                return new Promise(resolve => { releaseOld = () => resolve(result); });
            }
        };
        const old = claimAndCleanupItem(ID, 'close');
        await flush();
        expect(holdingOld).toBe(true);
        expect(rows.get(HISTORY)).toBeNull();
        expect(rows.get(TRASH + ID).barcode).toBe('A');
        await vi.advanceTimersByTimeAsync(LOCK_STALL_RELEASE_MS + 1);
        await old;
        expect(cleanupInFlight.has(ID)).toBe(false);

        // A peer reuses the emptied parent for another barcode while the old ACK is delayed.
        // Both history transactions are sequential, so adapter path serialization permits this.
        if (sameTimestamp) vi.setSystemTime(initialClock);
        seed('B');
        hook = (path, result) => {
            if (path === HISTORY && result.snapshot.val() === null) {
                holdingNext = true;
                return new Promise(resolve => { releaseNext = () => resolve(result); });
            }
        };
        const next = claimAndCleanupItem(ID, 'close');
        await flush();
        expect(holdingNext).toBe(true);
        expect(rows.get(HISTORY)).toBeNull();
        expect(readCleanupJournal().map((entry) => entry.trashItem.barcode).sort()).toEqual(['A', 'B']);
        const nextJournal = clone(readCleanupJournal().filter((entry) => entry.trashItem.barcode === 'B'));
        const money = clone([dataState.dailyRevenueData, dataState.monthlyRevenueData]);
        releaseOld();
        await flush();
        try {
            expect(readCleanupJournal()).toEqual(nextJournal);
            expect(rows.get(TRASH + ID).barcode).toBe('A');
            expect([dataState.dailyRevenueData, dataState.monthlyRevenueData]).toEqual(money);
            expect(cleanupInFlight.has(ID)).toBe(true);
        } finally {
            // Stop the pending new callback as a logout would; its journal must survive a restart.
            firebaseState.authGeneration++;
            releaseNext();
            await next;
        }
    });

    it.each(['deletedAt', 'code', 'closedAt', 'restoredAt'])('a stale %s witness cannot clear or advance its successor journal', (changed) => {
        seed('A');
        const original = { ...clone(rows.get(HISTORY)), deletedAt: getServerNow() };
        const successor = clone(original);
        if (changed === 'deletedAt') successor.deletedAt++;
        else if (changed === 'code') successor.barcodes[0].code = 'B';
        else successor.barcodes[0][changed] = (successor.barcodes[0][changed] || 0) + 1;
        noteCleanupJournalEntry({ id: ID, reason: 'close', stage: 'slot', trashItem: successor });
        const journal = clone(readCleanupJournal());
        expect(patchCleanupJournalEntry(ID, { switchReported: true }, original)).toBe(false);
        markCleanupJournalStage(ID, 'flip', original);
        clearCleanupJournalEntry(ID, original);
        expect(readCleanupJournal()).toEqual(journal);

        expect(patchCleanupJournalEntry(ID, { switchReported: true }, successor)).toBe(true);
        markCleanupJournalStage(ID, 'flip', successor);
        expect(readCleanupJournal()[0]).toMatchObject({ stage: 'flip', switchReported: true });
        clearCleanupJournalEntry(ID, successor);
        expect(readCleanupJournal()).toEqual([]);
    });

    it('an ordinary current cleanup still moves the barcode and clears its completed journal', async () => {
        seed('A');
        const money = clone([dataState.dailyRevenueData, dataState.monthlyRevenueData]);
        await claimAndCleanupItem(ID, 'close');
        expect(rows.get(HISTORY)).toBeNull();
        expect(rows.get(TRASH + ID).barcode).toBe('A');
        expect(readCleanupJournal()).toEqual([]);
        expect([dataState.dailyRevenueData, dataState.monthlyRevenueData]).toEqual(money);
    });

    it.each([false, true])('an old-session history reply (committed=%s) cannot change an identical claim in a different shop', async (committed) => {
        firebaseState.firebaseConfig = { databaseURL: 'https://shop-a.firebaseio.com' };
        localStorage.setItem('zoew_firebase_config', JSON.stringify(firebaseState.firebaseConfig));
        acceptFixtureSession();
        seed('A');
        let abort!: () => void;
        const claimStep = firebaseState.fb.runTransaction;
        let historyCalls = 0;
        firebaseState.fb.runTransaction = ((ref: any, update: any) => {
            if (++historyCalls === 1) return claimStep(ref, update);
            const prior = clone(rows.get(HISTORY));
            update(prior);
            return new Promise(resolve => { abort = () => resolve({ committed, snapshot: snapshot(prior) }); });
        }) as any;
        const old = claimAndCleanupItem(ID, 'close');
        await flush();
        const captured = readCleanupJournal()[0];
        expect(captured.scope).toBe('https://shop-a.firebaseio.com');
        firebaseState.authGeneration++;
        firebaseState.db = { name: 'shop-b' } as any;
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://shop-b.firebaseio.com' }));
        noteCleanupJournalEntry({ ...captured, scope: 'https://shop-b.firebaseio.com' });
        const successor = clone(readCleanupJournal());
        expect(successor.map((entry) => entry.scope).sort()).toEqual(['https://shop-a.firebaseio.com', 'https://shop-b.firebaseio.com']);
        abort();
        await old;
        expect(readCleanupJournal()).toEqual(successor.map((entry) => entry.scope === 'https://shop-a.firebaseio.com' && committed
            ? { ...entry, switchReported: true } : entry));
    });

    it('a collected recovery resumed after logout cannot clear or advance another shop journal', async () => {
        seed('A');
        const trashItem = { ...clone(rows.get(HISTORY)), deletedAt: getServerNow() };
        const captured = { id: ID, reason: 'close', stage: 'collected', scope: 'https://shop-a.firebaseio.com', trashItem };
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://shop-a.firebaseio.com' }));
        noteCleanupJournalEntry(captured);
        localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://shop-b.firebaseio.com' }));
        noteCleanupJournalEntry({ ...captured, scope: 'https://shop-b.firebaseio.com' });
        const successor = clone(readCleanupJournal());
        expect(successor.map((entry) => entry.scope).sort()).toEqual(['https://shop-a.firebaseio.com', 'https://shop-b.firebaseio.com']);
        await finishCleanupCollected(captured, '', () => false);
        expect(readCleanupJournal()).toEqual(successor);
    });
});
