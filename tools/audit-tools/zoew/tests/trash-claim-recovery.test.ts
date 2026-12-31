/**
 * ⛔ សិទ្ធិកាន់ barcode មុនផ្លាស់ទៅធុងសំរាម (`trashClaim`) ត្រូវដោះបានជានិច្ច ៖ App បិទកណ្តាលទី · ឧបករណ៍ចាស់ · ប្តូរគណនី ·
 *    ចម្លើយមកយឺត។ តែមិនត្រូវដោះសិទ្ធិរបស់ការងារដែលនៅរស់ (លុយអាចដកពីរដង) ហើយមិនត្រូវសរសេរលើហាងផ្សេង។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_HISTORY, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import * as claims from '../../../../ZoeW/src/domain/trash-claim';

const NOW = 1800000000000, HOUR = 3600000, PATH = 'zoew_scan_history_cod_dod/row1', STORE = 'zoew_trash_claims_v2';
const server = new Map<string, any>();
let writes: string[], onWrite: (() => void) | undefined, failure: Error | undefined;
const copy = (value: any) => value === undefined || value === null ? null : structuredClone(value);
const tokenAt = (at: number, tail = 'abcdefghij') => 'tc_' + at.toString(36) + '_' + tail;
const barcode = (code: string, more: object = {}) => ({ code, createdAt: 1, ...more });
const row = (...barcodes: object[]) => ({ id: 'row1', barcodes });
const records = () => JSON.parse(localStorage.getItem(STORE) || '[]');
const pickAll = (item: any) => item.barcodes.map((entry: any) => entry.code);
const claim = (more: { token?: string; id?: string; pick?: any; empty?: boolean } = {}) => claims.claimTrashBarcodes(more.id ?? 'row1', more.token ?? tokenAt(NOW), more.pick ?? pickAll, more.empty);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] }); vi.setSystemTime(NOW);
    localStorage.clear(); localStorage.setItem('zoew_firebase_config', JSON.stringify({ databaseURL: 'https://claims.firebaseio.com' }));
    server.clear(); writes = []; onWrite = undefined; failure = undefined; claims.liveTrashClaims.clear(); dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
    dataState.scanHistory = []; dataState.deletedItems = [];
    firebaseState.auth = { currentUser: { uid: 'owner' } } as any; firebaseState.authGeneration = 1; firebaseState.isDatabaseConnected = true; firebaseState.db = {} as any;
    firebaseState.fb = {
        ref: (_db: unknown, path: string) => ({ path }),
        runTransaction: async (ref: { path: string }, updater: (value: any) => any) => {
            onWrite?.();
            if (failure) throw failure;
            const next = updater(copy(server.get(ref.path)));
            if (next === undefined) return { committed: false, snapshot: { val: () => copy(server.get(ref.path)) } };
            writes.push(ref.path);
            if (next === null) server.delete(ref.path); else server.set(ref.path, next);
            return { committed: true, snapshot: { val: () => copy(next) } };
        }
    } as any;
    resetServerClock();
    expect(acceptServerClockOffset(1, Object.freeze({ epochMs: NOW, estimateEpochMs: NOW, uncertaintyMs: 0, monotonicMs: performance.now(), wallMs: Date.now() }) as any, true)).toBe(true);
});
afterEach(() => { resetServerClock(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('ការចាប់សិទ្ធិ', () => {
    it('barcode ទំនេរ ➜ បាន · ចាប់ម្តងទៀតដោយ token ដដែល ➜ មិនប្តូរម៉ោង', async () => {
        server.set(PATH, row(barcode('A'), barcode('B')));
        expect(await claim({ pick: () => ['A'] })).toMatchObject({ state: 'claimed', codes: ['A'], blocked: false });
        vi.setSystemTime(NOW + 1000);
        expect(await claim({ pick: () => ['A'] })).toMatchObject({ state: 'claimed', codes: ['A'] });
        expect(server.get(PATH).barcodes).toEqual([barcode('A', { trashClaim: tokenAt(NOW), trashClaimAt: NOW }), barcode('B')]);
    });

    it.each<[string, object, string]>([
        ['ការលុបទាំងអស់', { clearClaim: { token: 'x' } }, 'clear'], ['ការស្តារ', { restoreClaimId: 's' }, 'restore'], ['ប្រតិបត្តិការស្កេន', { scanPending: { token: 'x' } }, 'operation']
    ])('ជួរជាប់ %s ➜ busy មិនសរសេរ', async (_title, more, reason) => {
        server.set(PATH, { ...row(barcode('A')), ...more });
        expect(await claim()).toEqual({ state: 'busy', codes: [], reason });
        expect(writes).toEqual([]);
    });

    it('សិទ្ធិនៅរស់របស់អ្នកផ្សេង ➜ busy · សិទ្ធិស្លាប់ (លើស ២៤ ម៉ោង) ➜ យកបាន', async () => {
        server.set(PATH, row(barcode('A', { trashClaim: 'other', trashClaimAt: NOW - HOUR })));
        expect(await claim()).toEqual({ state: 'busy', codes: [], reason: 'claim' });
        server.set(PATH, row(barcode('A', { trashClaim: 'other', trashClaimAt: NOW - 25 * HOUR })));
        expect(await claim()).toMatchObject({ state: 'claimed', codes: ['A'] });
    });

    it('គ្មានអ្វីត្រូវយក ➜ idle · ជួរបាត់ ➜ none · ជួរទទេដែលអនុញ្ញាត ➜ idle មានប្រភព', async () => {
        server.set(PATH, row(barcode('A')));
        expect(await claim({ pick: () => null })).toMatchObject({ state: 'idle', codes: [] });
        server.delete(PATH);
        expect(await claim()).toMatchObject({ state: 'none' });
        expect(await claim({ empty: true })).toMatchObject({ state: 'none' });
        server.set(PATH, { id: 'row1' });
        expect(await claim({ empty: true, pick: () => [] })).toMatchObject({ state: 'idle', source: { id: 'row1' } });
        server.set(PATH, { id: 'row1', clearClaim: null });
        expect(await claim({ empty: true, pick: () => [] })).toMatchObject({ state: 'busy', reason: 'clear' });
    });

    it('id ខុសទម្រង់ ➜ failed · ម៉ោងមិនទុកចិត្ត ➜ stale · ប្តូរគណនីកណ្តាលទី ➜ stale មិនសរសេរ', async () => {
        server.set(PATH, row(barcode('A')));
        expect(await claim({ id: 'a/b' })).toEqual({ state: 'failed', codes: [] });
        onWrite = () => { firebaseState.authGeneration++; };
        expect(await claim()).toEqual({ state: 'stale', codes: [] });
        onWrite = undefined;
        expect(await claim({ pick: () => { resetServerClock(); return ['A']; } })).toMatchObject({ codes: [] });
        expect(await claim()).toEqual({ state: 'stale', codes: [] });
        expect(writes).toEqual([]);
    });

    it('Server បដិសេធ ➜ failed ដោយប្រគល់កំហុស', async () => {
        failure = new Error('permission_denied');
        expect(await claim()).toEqual({ state: 'failed', codes: [], error: failure });
    });
});

describe('ការដោះសិទ្ធិ', () => {
    const mine = tokenAt(NOW - HOUR), held = (at = NOW - HOUR, token = mine) => row(barcode('A', { trashClaim: token, trashClaimAt: at }), barcode('B', { trashClaim: 'other', trashClaimAt: at }));
    it('ដោះតែ token របស់ខ្លួន ហើយភ្លេចកំណត់ត្រា', async () => {
        server.set(PATH, held()); claims.noteTrashClaim('row1', mine);
        expect(await claims.dropTrashClaim('row1', mine)).toBe('stripped');
        expect([server.get(PATH).barcodes.map((entry: any) => entry.trashClaim), records()]).toEqual([[undefined, 'other'], []]);
        expect(await claims.dropTrashClaim('row1', mine)).toBe('absent');
    });

    it.each<[string, () => void]>([
        ['ប្តូរគណនី', () => { onWrite = () => { firebaseState.authGeneration++; }; }],
        ['ជួរមានប្រតិបត្តិការ', () => { server.set(PATH, { ...held(), scanPending: { token: 'x' } }); }],
        ['ប្រវត្តិមិនទាន់ Sync ហើយជួរមើលមិនឃើញ', () => { server.delete(PATH); dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY); onWrite = () => { failure = new Error('disconnect'); }; }]
    ])('%s ➜ kept ហើយកំណត់ត្រានៅ', async (_title, arrange) => {
        server.set(PATH, held()); claims.noteTrashClaim('row1', mine); arrange();
        expect(await claims.dropTrashClaim('row1', mine)).toBe('kept');
        expect(records()).toHaveLength(1);
    });

    it('`staleOnly` ៖ សិទ្ធិនៅរស់ ➜ kept · ស្លាប់ ➜ ដោះ · ម៉ោងមិនទុកចិត្ត ➜ kept', async () => {
        server.set(PATH, held());
        expect(await claims.dropTrashClaim('row1', mine, claims.trashClaimOwner(), true)).toBe('kept');
        server.set(PATH, held(NOW - 25 * HOUR));
        expect(await claims.dropTrashClaim('row1', mine, claims.trashClaimOwner(), true)).toBe('stripped');
        resetServerClock();
        expect(await claims.dropTrashClaim('row1', mine, claims.trashClaimOwner(), true)).toBe('kept');
        expect(await claims.dropTrashClaim('a/b', mine)).toBe('kept');
    });
});

describe('ក្រោយបើក App ឡើងវិញ', () => {
    const scope = () => liveShopScope() as string, mine = tokenAt(NOW - 25 * HOUR);
    const leftover = (more: object = {}) => localStorage.setItem(STORE, JSON.stringify([{ itemId: 'row1', token: mine, scope: scope(), page: 'old-page', locked: false, ...more }]));
    const claimed = () => server.get(PATH).barcodes[0].trashClaim;
    beforeEach(() => { server.set(PATH, row(barcode('A', { trashClaim: mine, trashClaimAt: NOW - 25 * HOUR }))); });

    it('ទំព័រចាស់បិទ ➜ ដោះ', async () => { leftover(); await claims.releaseLeftoverTrashClaims(scope(), () => true); expect([claimed(), records()]).toEqual([undefined, []]); });
    it('ទំព័រចាស់នៅបើក (កាន់សោ) ➜ មិនប៉ះ · សោទំនេរ ➜ ដោះ', async () => {
        const request = vi.fn(async (_name: string, _options: object, run: (lock: unknown) => unknown) => run(null));
        vi.stubGlobal('navigator', { locks: { request } });
        leftover({ locked: true });
        await claims.releaseLeftoverTrashClaims(scope(), () => true);
        expect(claimed()).toBe(mine);
        request.mockImplementation(async (_name, _options, run) => run({}));
        await claims.releaseLeftoverTrashClaims(scope(), () => true);
        expect(claimed()).toBeUndefined();
    });
    it('សោបរាជ័យ ➜ ទុកសាកម្តងទៀត មិនបោះកំហុស', async () => {
        vi.stubGlobal('navigator', { locks: { request: async () => { throw new Error('lock'); } } });
        leftover({ locked: true });
        await expect(claims.releaseLeftoverTrashClaims(scope(), () => true)).resolves.toBeUndefined();
        expect([claimed(), records().length]).toEqual([mine, 1]);
    });
    it('journal នៅកាន់ · កំពុងរស់ក្នុងទំព័រនេះ · session ប្តូរ · ហាងផ្សេង ➜ មិនប៉ះ', async () => {
        leftover();
        await claims.releaseLeftoverTrashClaims(scope(), () => true, () => true);
        await claims.releaseLeftoverTrashClaims(scope(), () => false);
        await claims.releaseLeftoverTrashClaims('other-shop', () => true);
        claims.liveTrashClaims.add(mine);
        await claims.releaseLeftoverTrashClaims(scope(), () => true);
        expect([claimed(), writes]).toEqual([mine, []]);
    });
    it('កំណត់ត្រាក្នុងទូរស័ព្ទខូច ➜ ចាត់ទុកថាគ្មាន មិនគាំង', () => {
        for (const bad of ['{', '5', '[null,{"itemId":1}]']) { localStorage.setItem(STORE, bad); expect(claims.pendingTrashClaims(scope()), bad).toEqual([]); }
        expect(claims.itemHasLiveTrashClaim(null, NOW)).toBe(false);
    });

    it('អ្នកបោសសម្អាតសិទ្ធិផុតកំណត់ ៖ ដោះតែសិទ្ធិស្លាប់ ហើយតែពេលមានបណ្តាញ និងទិដ្ឋភាពថ្មី', async () => {
        dataState.scanHistory = [null, { id: 'busy', scanPending: { token: 'x' } }, copy(server.get(PATH))] as any;
        firebaseState.isDatabaseConnected = false;
        await claims.releaseExpiredTrashClaims();
        expect(claimed()).toBe(mine);
        firebaseState.isDatabaseConnected = true;
        await claims.releaseExpiredTrashClaims();
        expect([claimed(), writes]).toEqual([undefined, [PATH]]);
    });
});

describe('ភស្តុតាងថាការផ្លាស់ទីបានទៅដល់', () => {
    it('token នៅ ឬ barcode ដដែលនៅ ➜ មិនទាន់ · បាត់ ➜ បានទៅ តែ token ចាស់ពេក ➜ មិនដឹង', () => {
        const look = (token: string, now: unknown) => claims.trashMoveWitness(token, () => [barcode('A') as any, null])(now as any);
        const fresh = tokenAt(NOW - HOUR), old = tokenAt(NOW - 24 * HOUR);
        expect([look(fresh, row(barcode('A', { trashClaim: fresh }))), look(fresh, row(barcode('A'))), look(fresh, null), look(fresh, row(barcode('A', { createdAt: 9 }))), look(old, null), look('bad', null)]).toEqual(['not-applied', 'not-applied', 'applied', 'applied', 'unknown', 'unknown']);
        resetServerClock();
        expect(look(fresh, null)).toBe('unknown');
    });
});
