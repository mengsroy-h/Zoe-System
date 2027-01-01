/**
 * ⛔ អ្នកបោសសម្អាតសញ្ញាចាស់ (`clearStaleRestoreMarkers()` · `releaseStaleClearHistoryClaim()`) និងការដោះលេខកញ្ចប់
 *    ដំណើរការនៅផ្ទៃក្រោយ ៖ គេចុចប្តូរគណនី ឬប្តូរហាងកណ្តាលទី ➜ ត្រូវឈប់ មិនសរសេរលើហាងថ្មី · សញ្ញារបស់ការងារថ្មីជាង ➜ មិនប៉ះ ·
 *    បណ្តាញបរាជ័យ ➜ សាកម្តងទៀតបាន (មិនជាប់ក្នុងបញ្ជី «កំពុងធ្វើ»)។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_DELETED, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { acceptServerClockOffset, pendingRegistryReleases, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { clearStaleRestoreMarkers, dropStaleRestoreMarkers, staleRestoreMarkerSweeps } from '../../../../ZoeW/src/domain/restore-markers';
import { activeRestoreClaims } from '../../../../ZoeW/src/domain/restore-claim';
import { activeClearHistoryClaims, clearHistoryClaimValid, isActiveClearHistoryClaim, releaseStaleClearHistoryClaim, staleClearClaimSweeps } from '../../../../ZoeW/src/domain/clear-claim';
import { releaseBarcodesInRegistry, releaseRegistryKeys } from '../../../../ZoeW/src/domain/registry';
import { acceptFixtureSession } from './helpers/accepted-session';
import { cleanupServerRead } from './helpers/cleanup-server-read';

const NOW = 1800000000000, HISTORY = 'zoew_scan_history_cod_dod/', TRASH = 'zoew_recently_deleted_cod_dod/';
const server = new Map<string, any>(), writes: string[] = [];
let onRead: (() => void) | undefined, onWrite: (() => void) | undefined, failure: Error | undefined, captured: unknown[];
const copy = (value: any) => value === undefined ? null : structuredClone(value);
const answer = (value: any) => ({ val: () => copy(value), exists: () => value !== undefined && value !== null });
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const row = (more: object = {}) => ({ id: 'row1', barcodes: [{ code: 'A' }], restoreClaimId: 'src1', restoreClaimToken: 'tok', restoreAddedCodes: ['A'], ...more });
const claimed = (at: number, more: object = {}) => ({ id: 'row1', barcodes: [{ code: 'A' }], clearClaim: { token: 'gone', claimedAt: at, deletedAt: at, trashGeneration: 1, ...more } });
const sdk = () => ({
    ref: (_db: unknown, path: string) => ({ path }),
    get: async (ref: { path: string }) => { onRead?.(); if (failure) throw failure; return answer(server.get(ref.path)); },
    runTransaction: async (ref: { path: string }, updater: (value: any) => any) => {
        onWrite?.();
        if (failure) throw failure;
        const next = updater(copy(server.get(ref.path)));
        if (next === undefined) return { committed: false, snapshot: answer(server.get(ref.path)) };
        writes.push(ref.path);
        if (next === null) server.delete(ref.path); else server.set(ref.path, next);
        return { committed: true, snapshot: answer(next) };
    }
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] }); vi.setSystemTime(NOW);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    captured = []; vi.stubGlobal('ZoeErrors', { capture: (error: unknown) => { captured.push(error); } });
    localStorage.clear(); localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://sweep.firebaseio.com' }));
    server.clear(); writes.length = 0; onRead = onWrite = undefined; failure = undefined;
    dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear(); staleRestoreMarkerSweeps.clear(); staleClearClaimSweeps.clear(); activeRestoreClaims.clear(); activeClearHistoryClaims.clear(); pendingRegistryReleases.clear();
    dataState.scanHistory = []; dataState.deletedItems = [];
    firebaseState.auth = { currentUser: { uid: 'owner' } } as any; firebaseState.authGeneration = 1; firebaseState.db = {} as any; firebaseState.fb = sdk() as any;
    resetServerClock();
    expect(acceptServerClockOffset(1, Object.freeze({ epochMs: NOW, estimateEpochMs: NOW, uncertaintyMs: 0, monotonicMs: performance.now(), wallMs: Date.now() }) as any, true)).toBe(true);
});
afterEach(() => { resetServerClock(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

const switchAccount = () => { firebaseState.authGeneration++; };

describe('សញ្ញាស្តារដែលគ្មានម្ចាស់', () => {
    const sweep = async (item: any = row()) => { clearStaleRestoreMarkers(item); await settle(); };

    it('ការស្តារឈប់ហើយ ➜ ដោះសញ្ញាទាំង ៣ ហើយទិន្នន័យផ្សេងនៅដដែល', async () => {
        server.set(HISTORY + 'row1', row({ cod: 5 }));
        await sweep();
        expect(server.get(HISTORY + 'row1')).toEqual({ id: 'row1', barcodes: [{ code: 'A' }], cod: 5 });
        expect(staleRestoreMarkerSweeps.size).toBe(0);
    });

    it.each<[string, () => void, any?]>([
        ['ធុងសំរាមនៅ Server នៅកាន់ការស្តារ', () => { server.set(TRASH + 'src1', { id: 'src1', restoreClaim: { token: 'tok' } }); }],
        ['ធុងសំរាមក្នុងទូរស័ព្ទបង្ហាញការស្តារ', () => { dataState.deletedItems = [{ id: 'src1', restoreClaim: { token: 'tok' } }] as any; }],
        ['ឧបករណ៍នេះកំពុងស្តារខ្លួនឯង', () => { activeRestoreClaims.set('src1', {} as any); }],
        ['ធុងសំរាមមិនទាន់ Sync', () => { dbListenerPendingPaths.add(DB_LISTENER_KEY_DELETED); }],
        ['ការស្តារថ្មីជាង (token ផ្សេង)', () => { server.set(HISTORY + 'row1', row({ restoreClaimToken: 'newer' })); }],
        ['សញ្ញាដោះរួចហើយនៅ Server', () => { server.set(HISTORY + 'row1', { id: 'row1', barcodes: [{ code: 'A' }] }); }],
        ['ជួរលែងមាននៅ Server', () => { server.delete(HISTORY + 'row1'); }],
        ['ប្តូរគណនីពេលកំពុងអាន', () => { onRead = switchAccount; }],
        ['ប្តូរគណនីពេលកំពុងសរសេរ', () => { onWrite = switchAccount; }],
        ['កំពុងបោសសម្អាតជួរនេះរួចហើយ', () => { staleRestoreMarkerSweeps.add('row1'); }],
        ['ជួរកំពុងមានប្រតិបត្តិការ', () => {}, row({ scanPending: { token: 'x' } })],
        ['id ខុសទម្រង់', () => {}, row({ id: 'a/b' })],
        ['គ្មានជួរ', () => {}, null]
    ])('%s ➜ មិនសរសេរ', async (_title, arrange, item: any = row()) => {
        server.set(HISTORY + 'row1', row());
        arrange();
        const before = copy(server.get(HISTORY + 'row1'));
        await sweep(item);
        expect(writes.filter((path) => server.has(path))).toEqual([]);
        expect(copy(server.get(HISTORY + 'row1'))).toEqual(before);
    });

    it('បណ្តាញបរាជ័យ ➜ រាយការណ៍ម្តង ហើយសាកម្តងទៀតបាន', async () => {
        server.set(HISTORY + 'row1', row());
        failure = new Error('permission_denied');
        await sweep();
        expect([captured.length, staleRestoreMarkerSweeps.size, writes.length]).toEqual([1, 0, 0]);
        failure = undefined;
        await sweep();
        expect(server.get(HISTORY + 'row1').restoreClaimId).toBeUndefined();
    });

    it('សញ្ញាគ្មាន id ប្រភព (កំណត់ត្រាចាស់) ➜ ដោះដោយមិនអានធុងសំរាម', async () => {
        const old = row({ restoreClaimId: undefined });
        server.set(HISTORY + 'row1', old);
        onRead = () => { throw new Error('មិនគួរអាន'); };
        await sweep(old);
        expect(server.get(HISTORY + 'row1').restoreClaimToken).toBeUndefined();
    });

    it('`dropStaleRestoreMarkers()` ចាប់ផ្តើមតែពេលមានសញ្ញា និងទិដ្ឋភាពថ្មី · ឆ្លើយ false ជានិច្ច', async () => {
        server.set(HISTORY + 'row1', row());
        expect(dropStaleRestoreMarkers({ id: 'row1' } as any)).toBe(false);
        dbListenerPendingPaths.add(DB_LISTENER_KEY_DELETED);
        expect(dropStaleRestoreMarkers(row() as any)).toBe(false);
        await settle();
        expect(writes).toEqual([]);
        dbListenerPendingPaths.clear();
        expect(dropStaleRestoreMarkers(row() as any)).toBe(false);
        await settle();
        expect(writes).toEqual([HISTORY + 'row1']);
    });
});

describe('សញ្ញាស្តារ ៖ ទូរស័ព្ទទើបភ្ជាប់វិញ ហើយធុងសំរាមក្នុងម៉ាស៊ីននៅចាស់ (A1108)', () => {
    // SDK Firebase ពិត ៖ `get()` លើផ្លូវដែលមាន listener ឆ្លើយពីច្បាប់ចម្លងក្នុងម៉ាស៊ីន មិនសួរ Server ទេ។
    const cached = new Map<string, any>();
    let asked: string[] = [];
    const sweep = async () => { clearStaleRestoreMarkers(row() as any); await vi.waitFor(() => expect(staleRestoreMarkerSweeps.size).toBe(0)); };
    const markers = () => { const live = server.get(HISTORY + 'row1'); return [live.restoreClaimId, live.restoreClaimToken, live.restoreAddedCodes]; };
    beforeEach(() => {
        cached.clear();
        firebaseState.firebaseConfig = { databaseURL: 'https://sweep.firebaseio.com' } as any;
        firebaseState.auth = { currentUser: { uid: 'owner', getIdToken: async () => 'tok' } } as any;
        firebaseState.fb = { ...sdk(), ref: (_db: unknown, path: string) => ({ path, toString: () => 'https://sweep.firebaseio.com/' + path }),
            get: async (ref: { path: string }) => answer(cached.get(ref.path)) } as any;
        acceptFixtureSession();
        asked = []; vi.stubGlobal('fetch', vi.fn(cleanupServerRead((path) => copy(server.get(path)), (path) => { asked.push(path); })));
        server.set(HISTORY + 'row1', row());
    });
    afterEach(() => { firebaseState.firebaseConfig = null as any; });

    it.each([['កំពុងស្តារ', {}], ['ZTO បដិសេធ ហើយកំពុងលុបចោល', { restoreBlocked: true }]])('Server នៅកាន់ការស្តារ (%s) ➜ សញ្ញានៅដដែល', async (_title, more) => {
        cached.set(TRASH + 'src1', { id: 'src1' });
        server.set(TRASH + 'src1', { id: 'src1', restoreClaim: { token: 'tok', targetId: 'row1' }, ...more });
        await sweep();
        expect([markers(), writes, asked, captured]).toEqual([['src1', 'tok', ['A']], [], [TRASH + 'src1'], []]);
    });

    it('Server គ្មានការស្តារហើយ តែក្នុងម៉ាស៊ីននៅឃើញ ➜ ដោះតាម Server', async () => {
        cached.set(TRASH + 'src1', { id: 'src1', restoreClaim: { token: 'tok', targetId: 'row1' } });
        await sweep();
        expect([markers(), writes, asked]).toEqual([[undefined, undefined, undefined], [HISTORY + 'row1'], [TRASH + 'src1']]);
    });

    it.each<[string, () => unknown, number]>([
        ['Server បដិសេធ', async () => new Response('null', { status: 403 }), 1],
        ['Server រវល់', async () => new Response('null', { status: 503 }), 0],
        ['បណ្តាញយឺតហួសកំណត់', async () => { throw new Error('Transaction outcome read timed out'); }, 0],
        ['ដាច់អ៊ីនធឺណិត', async () => { throw new TypeError('Failed to fetch'); }, 0]
    ])('%s ➜ មិនដោះ ហើយសាកម្តងទៀតបាន', async (_title, reply, reports) => {
        vi.stubGlobal('fetch', vi.fn(reply));
        await sweep();
        expect([markers(), writes, captured.length]).toEqual([['src1', 'tok', ['A']], [], reports]);
        vi.stubGlobal('fetch', vi.fn(cleanupServerRead((path) => copy(server.get(path)))));
        await sweep();
        expect(writes).toEqual([HISTORY + 'row1']);
    });

    it('ចេញពីគណនីពេលកំពុងអាន ➜ មិនដោះ និងមិនរាយការណ៍កំហុស', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => { firebaseState.authGeneration++; throw new Error('Connection session changed'); }));
        await sweep();
        expect([markers(), writes, captured]).toEqual([['src1', 'tok', ['A']], [], []]);
    });
});

describe('សិទ្ធិ «លុបទាំងអស់» ដែលស្លាប់', () => {
    const OLD = NOW - 10 * 60 * 1000;
    const sweep = async (item: any = claimed(OLD)) => { releaseStaleClearHistoryClaim(item); await settle(); };

    it('ផុតកំណត់ ➜ ដោះ', async () => {
        server.set(HISTORY + 'row1', claimed(OLD));
        await sweep();
        expect(server.get(HISTORY + 'row1')).toEqual({ id: 'row1', barcodes: [{ code: 'A' }] });
        expect(staleClearClaimSweeps.size).toBe(0);
    });

    it.each<[string, () => void, any?]>([
        ['នៅរស់', () => {}, claimed(NOW - 1000)],
        ['Server កាន់សិទ្ធិថ្មីជាង', () => { server.set(HISTORY + 'row1', claimed(NOW - 1000)); }],
        ['Server កាន់សិទ្ធិខុសទម្រង់', () => { server.set(HISTORY + 'row1', claimed(OLD, { extra: 1 })); }],
        ['ឧបករណ៍នេះកំពុងលុប', () => { activeClearHistoryClaims.set('row1', {}); }],
        ['ឧបករណ៍នេះចាប់ផ្តើមលុបពេលកំពុងសរសេរ', () => { onWrite = () => { activeClearHistoryClaims.set('row1', {}); }; }],
        ['ប្តូរគណនីពេលកំពុងសរសេរ', () => { onWrite = switchAccount; }],
        ['ម៉ោង Server មិនទុកចិត្ត', () => { resetServerClock(); }],
        ['មិនទាន់ចូលគណនី', () => { firebaseState.auth = null as any; }],
        ['ជួរមានប្រតិបត្តិការនៅ Server', () => { server.set(HISTORY + 'row1', { ...claimed(OLD), scanPending: { token: 'x' } }); }],
        ['កំពុងដោះរួចហើយ', () => { staleClearClaimSweeps.add('row1'); }],
        ['id ខុសទម្រង់', () => {}, { ...claimed(OLD), id: 'a.b' }]
    ])('%s ➜ មិនប៉ះ', async (_title, arrange, item: any = claimed(OLD)) => {
        server.set(HISTORY + 'row1', claimed(OLD));
        arrange();
        const before = copy(server.get(HISTORY + 'row1'));
        await sweep(item);
        expect([writes, server.get(HISTORY + 'row1')]).toEqual([[], before]);
    });

    it('បណ្តាញបរាជ័យ ➜ រាយការណ៍ ហើយមិនជាប់', async () => {
        server.set(HISTORY + 'row1', claimed(OLD));
        failure = new Error('permission_denied');
        await sweep();
        expect([captured.length, staleClearClaimSweeps.size, writes.length]).toEqual([1, 0, 0]);
    });

    it('ទម្រង់សិទ្ធិ ៖ គ្រប់ field ត្រូវត្រឹមត្រូវ · ម៉ោងមិនទុកចិត្ត ➜ ចាត់ទុកថានៅរស់', () => {
        const good = claimed(OLD).clearClaim;
        expect(clearHistoryClaimValid(good)).toBe(true);
        for (const bad of [null, undefined, [], { ...good, token: '' }, { ...good, claimedAt: 0 }, { ...good, trashGeneration: 1.5 }, { ...good, deletedAt: '5' }, { ...good, more: 1 }]) expect(clearHistoryClaimValid(bad as any), JSON.stringify(bad)).toBe(false);
        expect(isActiveClearHistoryClaim(good)).toBe(false);
        resetServerClock();
        expect(isActiveClearHistoryClaim(good)).toBe(true);
        expect(isActiveClearHistoryClaim(null)).toBe(false);
    });
});

describe('ការដោះលេខកញ្ចប់', () => {
    const KEY = 'zoew_barcode_registry/';
    it('ដោះតែលេខគ្មានម្ចាស់ · លេខមានម្ចាស់ថ្មី ➜ ទុក ហើយដាក់ជួរសាកម្តងទៀត', async () => {
        server.set(KEY + 'A', true); server.set(KEY + 'B', { intent: 'new' });
        expect(await releaseRegistryKeys(['A'])).toBe(true);
        expect(await releaseRegistryKeys(['B'])).toBe(false);
        expect([server.has(KEY + 'A'), server.get(KEY + 'B')]).toEqual([false, { intent: 'new' }]);
    });

    it('ប្តូរគណនីពេលកំពុងដោះ ➜ មិនរាប់ថារួច', async () => {
        server.set(KEY + 'A', true); onWrite = switchAccount;
        expect(await releaseRegistryKeys(['A'])).toBe(false);
    });

    it('គ្មានលេខ ឬមិនទាន់ភ្ជាប់ ➜ គ្មានអ្វីសរសេរ', async () => {
        expect(await releaseRegistryKeys([])).toBe(true);
        for (const codes of [null, undefined, [], ['', null]]) expect(await releaseBarcodesInRegistry(codes as any)).toBe(false);
        firebaseState.db = null as any;
        expect(await releaseBarcodesInRegistry(['A'])).toBe(false);
        expect(writes).toEqual([]);
    });
});
