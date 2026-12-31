/**
 * ⛔ ច្បាប់ចម្លងធុងសំរាមនៃការសម្អាត/ដក ៖ App ត្រូវសម្រេចពីភស្តុតាងលើ server ម្តងទៀត មុនប៉ះលុយ ឬដាក់កញ្ចប់ត្រឡប់។
 *    អានមិនបាន · ប្តូរគណនី · ច្បាប់ចម្លងជារបស់អ្នកផ្សេង · អ្នកផ្សេងកំពុងស្តារ ➜ រង់ចាំ មិនទាយ មិនសរសេរ។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_HISTORY, dbListenerFailedPaths, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { acceptServerClockOffset, resetServerClock } from '../../../../ZoeW/src/core/clock';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { cleanupJournalLive, readCleanupJournal } from '../../../../ZoeW/src/domain/cleanup-journal';
import * as slot from '../../../../ZoeW/src/domain/cleanup-trash-slot';
import * as standing from '../../../../ZoeW/src/domain/cleanup-standing';
import { CLEANUP_NOWHERE_BREAK_MS, CLEANUP_NOWHERE_HOLD_MS } from '../../../../ZoeW/src/domain/time-limits';
import { captureTrashGenerationOwner } from '../../../../ZoeW/src/services/trash-generation';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { acceptFixtureSession, configureFixtureBackend } from './helpers/accepted-session';

const NOW = 1800000000000, DAY = '2027-01-15', MONTH = '2027-01', BORN = NOW - 5000;
const TRASH = 'zoew_recently_deleted_cod_dod/', HISTORY = 'zoew_scan_history_cod_dod', RECEIPT = 'zoew_trash_consumptions/', REGISTRY = 'zoew_barcode_registry/';
const server = new Map<string, any>();
let failing: Set<string>, onRead: ((path: string) => void) | undefined, onWrite: (() => void) | undefined, capture: ReturnType<typeof vi.fn>;
const copy = (value: any) => value === undefined || value === null ? null : structuredClone(value);
const barcode = (code: string, more: object = {}) => ({ code, createdAt: BORN, cod: 2, dod: 1, isClosed: false, ...more });
const trash = (more: object = {}): any => ({ id: 't1', phone: '012345678', scanDate: DAY, createdAt: BORN, deletedAt: NOW - 1000, trashGeneration: 1, trashReason: 'returned', barcodes: [barcode('A')], ...more });
const owner = () => captureTrashGenerationOwner()!;
const receipt = (kind: 'purge' | 'restore', more: object = {}) => ({ v: 1, sourceId: 't1', generation: 1, kind, actorUid: 'owner', scope: liveShopScope(), deletedAt: NOW - 1000, rowBirth: BORN,
    ...(kind === 'restore' ? { token: 'tok', targetId: 'row1' } : {}), ...more });
const entryOf = (more: object = {}): any => ({ id: 'row1', reason: 'remove', journalAt: NOW, stage: 'moved', trashItem: trash(), revenue: null, scope: liveShopScope(), actorUid: 'owner', ...more });
const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] }); vi.setSystemTime(NOW);
    localStorage.clear(); configureFixtureBackend('slots');
    server.clear(); failing = new Set(); onRead = onWrite = undefined; cleanupJournalLive.clear(); dbListenerPendingPaths.clear(); dbListenerFailedPaths.clear();
    capture = vi.fn(); vi.stubGlobal('ZoeErrors', { capture });
    dataState.scanHistory = []; dataState.deletedItems = [];
    firebaseState.auth = { currentUser: { uid: 'owner' } } as any; firebaseState.authGeneration = 1; firebaseState.isDatabaseConnected = true; firebaseState.db = {} as any; acceptFixtureSession();
    const valueAt = (path: string) => {
        if (path !== HISTORY) return copy(server.get(path));
        const rows = [...server].filter(([key]) => key.startsWith(HISTORY + '/')).map(([key, value]) => [key.slice(HISTORY.length + 1), copy(value)]);
        return rows.length ? Object.fromEntries(rows) : null;
    };
    firebaseState.fb = {
        ref: (_db: unknown, path: string) => ({ path }),
        get: async (ref: { path: string }) => {
            onRead?.(ref.path);
            if (failing.has(ref.path)) throw new Error('offline');
            const value = valueAt(ref.path);
            return { val: () => value };
        },
        runTransaction: async (ref: { path: string }, updater: (value: any) => any) => {
            onWrite?.();
            const next = updater(copy(server.get(ref.path)));
            if (next === undefined) return { committed: false, snapshot: { val: () => copy(server.get(ref.path)) } };
            if (next === null) server.delete(ref.path); else server.set(ref.path, copy(next));
            return { committed: true, snapshot: { val: () => copy(next) } };
        }
    } as any;
    resetServerClock();
    expect(acceptServerClockOffset(1, Object.freeze({ epochMs: NOW, estimateEpochMs: NOW, uncertaintyMs: 0, monotonicMs: performance.now(), wallMs: Date.now() }) as any, true)).toBe(true);
});
afterEach(() => { resetServerClock(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('ច្បាប់ចម្លងក្នុងធុងសំរាមជារបស់អ្នកណា (`cleanupTrashStanding`)', () => {
    it.each<[string, () => void, string]>([
        ['ធុងសំរាមទទេ គ្មាន receipt', () => {}, 'empty'],
        ['ច្បាប់ចម្លងរបស់យើង', () => server.set(TRASH + 't1', trash()), 'ours'],
        ['អ្នកផ្សេងកំពុងស្តារវា', () => server.set(TRASH + 't1', trash({ restoreClaim: { token: 'x' } })), 'wait'],
        ['លុបអចិន្ត្រៃយ៍រួច', () => server.set(RECEIPT + 't1', receipt('purge')), 'purged'],
        ['លុបរួច ហើយកញ្ចប់ដដែលចូលវិញ', () => { server.set(RECEIPT + 't1', receipt('purge')); server.set(TRASH + 't1', trash({ trashGeneration: 2, deletedAt: NOW })); }, 'replaced'],
        ['ស្តាររួច', () => server.set(RECEIPT + 't1', receipt('restore')), 'restored'],
        ['receipt ស្តារនៃជួរមានកំណើតផ្សេង', () => server.set(RECEIPT + 't1', receipt('restore', { rowBirth: BORN - 1 })), 'replaced'],
        ['កន្លែងត្រូវអ្នកផ្សេងយក', () => server.set(TRASH + 't1', trash({ trashGeneration: 2, deletedAt: NOW, barcodes: [barcode('Z')] })), 'replaced'],
        ['ម៉ោងដដែល តែ barcode ខុស ➜ មិនទាន់ច្បាស់', () => server.set(TRASH + 't1', trash({ barcodes: [barcode('Z')] })), 'wait'],
        ['អាន receipt មិនបាន', () => failing.add(RECEIPT + 't1'), 'wait'],
        ['អានធុងសំរាមមិនបាន', () => failing.add(TRASH + 't1'), 'wait']
    ])('%s', async (_title, arrange, state) => {
        arrange();
        expect((await standing.cleanupTrashStanding(trash(), owner())).state).toBe(state);
    });

    it('receipt លេចឡើងចន្លោះការអាន ២ លើក ឬប្តូរគណនី ➜ រង់ចាំ', async () => {
        onRead = (path) => { if (path === TRASH + 't1') server.set(RECEIPT + 't1', receipt('purge')); };
        expect((await standing.cleanupTrashStanding(trash(), owner())).state).toBe('wait');
        server.clear();
        const mine = owner();
        onRead = (path) => { if (path === TRASH + 't1') firebaseState.authGeneration = 2; };
        expect((await standing.cleanupTrashStanding(trash(), mine)).state).toBe('wait');
    });

    it('ច្បាប់ចម្លងចាស់គ្មានលេខជំនាន់ ៖ បាត់ពីធុងសំរាម មិនបញ្ជាក់អ្វីទេ', async () => {
        const { trashGeneration, ...old } = trash();
        expect(trashGeneration).toBe(1);
        expect((await standing.cleanupTrashStanding(old, owner())).state).toBe('wait');
    });
});

describe('ចូលកន្លែងធុងសំរាមបានឬទេ (`cleanupTrashSlotAdmission` · `claimCleanupTrashSlot`)', () => {
    it.each<[string, () => void, string]>([
        ['ទទេ', () => {}, 'ok'], ['មានច្បាប់ចម្លងយើង', () => server.set(TRASH + 't1', trash()), 'ok'],
        ['មានអ្នកកំពុងស្តារ', () => server.set(TRASH + 't1', trash({ restoreClaimId: 'x' })), 'held'],
        ['ជារបស់អ្នកផ្សេង', () => server.set(TRASH + 't1', trash({ deletedAt: NOW })), 'held'],
        ['ប្រើរួច', () => server.set(RECEIPT + 't1', receipt('restore')), 'held'],
        ['អាន receipt មិនបាន', () => failing.add(RECEIPT + 't1'), 'unreadable'],
        ['អានធុងសំរាមមិនបាន', () => failing.add(TRASH + 't1'), 'unreadable']
    ])('%s', async (_title, arrange, verdict) => {
        arrange();
        expect(await slot.cleanupTrashSlotAdmission(trash(), owner())).toBe(verdict);
    });

    it('គ្មានគណនី · ប្តូរគណនីកណ្តាលទី · ត្រូវការប្រភពតែវាទទេ ➜ `held`', async () => {
        expect(await slot.cleanupTrashSlotAdmission(trash(), null)).toBe('held');
        expect(await slot.cleanupTrashSlotAdmission(trash(), owner(), true)).toBe('held');
        const mine = owner();
        onRead = (path) => { if (path === TRASH + 't1') { firebaseState.authGeneration = 2; failing.add(path); } };
        expect(await slot.cleanupTrashSlotAdmission(trash(), mine)).toBe('held');
    });

    it('ចុះម្តង · រត់ម្តងទៀតឃើញច្បាប់ដដែល ➜ បាន · កន្លែងមានអ្នកផ្សេងក្រោយពិនិត្យ ➜ HOLD មិនសរសេរជាន់', async () => {
        expect(await slot.claimCleanupTrashSlot(trash())).toBe(true);
        expect(server.get(TRASH + 't1')).toEqual(trash());
        expect(await slot.claimCleanupTrashSlot(trash())).toBe(true);
        server.delete(TRASH + 't1');
        const other = trash({ deletedAt: NOW, barcodes: [barcode('Z')] });
        onWrite = () => { server.set(TRASH + 't1', other); };
        await expect(slot.claimCleanupTrashSlot(trash())).rejects.toMatchObject({ message: 'TRASH_GENERATION_HOLD', noRetry: true });
        expect(server.get(TRASH + 't1')).toEqual(other);
    });

    it('អានមិនបាន ➜ សាកម្តងទៀតបាន (`trashNotSent` គ្មាន `noRetry`) · ប្រើរួច ➜ បញ្ឈប់', async () => {
        failing.add(TRASH + 't1');
        const unread = await slot.claimCleanupTrashSlot(trash()).catch((error: any) => error);
        expect(unread).toMatchObject({ message: 'TRASH_SLOT_UNREADABLE', trashNotSent: true });
        expect(unread.noRetry).toBeUndefined();
        failing.clear(); server.set(RECEIPT + 't1', receipt('purge'));
        await expect(slot.claimCleanupTrashSlot(trash())).rejects.toMatchObject({ message: 'TRASH_GENERATION_HOLD', noRetry: true, trashNotSent: true });
        expect(server.has(TRASH + 't1')).toBe(false);
    });

    it('អ្នកតាមដានការផ្ញើ ៖ មិនទាន់ផ្ញើ ➜ ដាក់ត្រឡប់បាន · ធ្លាប់ផ្ញើ ➜ ត្រូវរង់ចាំ', async () => {
        const tracker = slot.trashSendTracker(), unread: any = Object.assign(new Error('TRASH_SLOT_UNREADABLE'), { trashNotSent: true });
        await expect(tracker.claim(Promise.reject(unread))).rejects.toBe(unread);
        expect(tracker.holds(unread)).toBe(false);
        await expect(tracker.claim(Promise.reject(new Error('timeout')))).rejects.toThrow('timeout');
        expect(tracker.holds(unread)).toBe(true);
        expect(slot.trashSendTracker().holds(new Error('TRASH_GENERATION_HOLD'))).toBe(true);
    });
});

describe('លេខជំនាន់ថ្មី (`prepareCleanupTrashGeneration`)', () => {
    const plan = (more: object = {}): any => ({ deletedAt: 0, trashGeneration: null, trashTargetId: null, ...more });
    it('កន្លែងទទេ ➜ ជំនាន់ ១ · ក្រោយលុបអចិន្ត្រៃយ៍ ➜ ជំនាន់បន្ទាប់', async () => {
        const first = plan();
        expect(await slot.prepareCleanupTrashGeneration(trash(), first, owner())).toBe(true);
        expect(first).toMatchObject({ trashTargetId: 't1', trashGeneration: 1, deletedAt: NOW });
        server.set(RECEIPT + 't1', receipt('purge'));
        const second = plan();
        expect(await slot.prepareCleanupTrashGeneration(trash(), second, owner())).toBe(true);
        expect(second.trashGeneration).toBe(2);
    });

    it('កន្លែងមានកញ្ចប់ផ្សេង ➜ កន្លែងថ្មី មិនជាន់វា', async () => {
        server.set(TRASH + 't1', trash({ barcodes: [barcode('Z')] }));
        const moved = plan();
        expect(await slot.prepareCleanupTrashGeneration(trash(), moved, owner())).toBe(true);
        expect(moved.trashTargetId).toMatch(/^id_/);
        server.set(TRASH + moved.trashTargetId, trash({ barcodes: [barcode('Y')] }));
        expect(await slot.prepareCleanupTrashGeneration(trash(), plan(), owner())).toBe(false);
    });

    it.each<[string, () => void]>([
        ['កន្លែងមានកញ្ចប់ដដែលរួច', () => server.set(TRASH + 't1', trash())], ['កន្លែងមានទិន្នន័យខូច', () => server.set(TRASH + 't1', 'x')],
        ['កន្លែងមានជួរគ្មាន barcode', () => server.set(TRASH + 't1', { id: 't1' })], ['អានមិនបាន', () => failing.add(TRASH + 't1')],
        ['ម៉ោងមិនទាន់ហួសការលុបមុន', () => server.set(RECEIPT + 't1', receipt('purge', { deletedAt: NOW }))],
        ['ប្តូរគណនីកណ្តាលទី', () => { onRead = () => { firebaseState.authGeneration = 2; }; }]
    ])('%s ➜ មិនផ្តល់ជំនាន់', async (_title, arrange) => {
        const mine = owner(), target = plan();
        arrange();
        expect(await slot.prepareCleanupTrashGeneration(trash(), target, mine)).toBe(false);
        expect(target.trashGeneration).toBeNull();
    });

    it('គ្មានម៉ោង server ➜ មិនផ្តល់ជំនាន់ · journal ប្តូរទៅកន្លែងថ្មីតែពេលបាន', async () => {
        const changed = { current: () => false } as any;
        expect(await slot.prepareCleanupTrashGeneration(trash(), plan({ clock: changed }), owner())).toBe(false);
        expect(await slot.prepareCleanupTrashGeneration(trash(), null, owner())).toBe(false);
        const entry = slot.prepareCleanupClaim('row1', 'abandon', null, { ...trash(), id: 'row1' } as any, 'manual', { journalId: 'j1', journal: new Map() } as any);
        failing.add(TRASH + entry.trashItem.id);
        await standing.rekeyCleanupEntry(entry, owner());
        expect(readCleanupJournal()[0].trashItem.trashGeneration).toBe(entry.trashItem.trashGeneration);
        failing.clear(); server.set(RECEIPT + entry.trashItem.id, receipt('purge', { sourceId: entry.trashItem.id }));
        vi.setSystemTime(NOW + 10);
        await standing.rekeyCleanupEntry(entry, owner());
        expect(readCleanupJournal().map((one) => [one.trashItem.id, one.trashItem.trashGeneration])).toEqual([[entry.trashItem.id, 2]]);
    });
});

describe('ការស្តារដែលឧបករណ៍ផ្សេងបញ្ចប់ (`cleanupCollectedRestoreProven` · `cleanupRestoreMovedOn`)', () => {
    const row = (more: object = {}) => ({ id: 'row1', scanDate: DAY, createdAt: BORN, barcodes: [barcode('A')], ...more });
    const proof = { at: NOW - 1000, cod: 2, dod: 1, count: 1, back: true };
    beforeEach(() => { server.set(RECEIPT + 't1', receipt('restore')); server.set(HISTORY + '/row1', row()); });

    it('receipt ត្រូវ ធុងសំរាមទទេ ជួរមាន barcode ដដែលតែមួយ ➜ បញ្ជាក់បាន', async () => {
        expect(await slot.cleanupCollectedRestoreProven(trash(), owner())).toMatchObject({ receipt: { targetId: 'row1' } });
        expect(await slot.cleanupCollectedRestoreProven(trash(), owner(), receipt('restore') as any)).toBeTruthy();
    });

    it.each<[string, () => void]>([
        ['គ្មាន receipt', () => server.delete(RECEIPT + 't1')], ['receipt ជាការលុប', () => server.set(RECEIPT + 't1', receipt('purge'))],
        ['receipt ម៉ោងផ្សេង', () => server.set(RECEIPT + 't1', receipt('restore', { deletedAt: 5 }))],
        ['ធុងសំរាមនៅមាន', () => server.set(TRASH + 't1', trash())], ['ជួរបាត់', () => server.delete(HISTORY + '/row1')],
        ['ជួរកំពុងស្តារ', () => server.set(HISTORY + '/row1', row({ restoreClaimId: 't1' }))],
        ['barcode មានកំណើតផ្សេង', () => server.set(HISTORY + '/row1', row({ barcodes: [barcode('A', { createdAt: BORN - 1 })] }))],
        ['barcode នៅដកលុយ', () => server.set(HISTORY + '/row1', row({ barcodes: [barcode('A', { isDeducted: true })] }))],
        ['barcode មានក្នុង ២ ជួរ', () => server.set(HISTORY + '/row2', row({ id: 'row2' }))],
        ['អានមិនបាន', () => failing.add(HISTORY)]
    ])('%s ➜ មិនបញ្ជាក់', async (_title, arrange) => {
        arrange();
        expect(await slot.cleanupCollectedRestoreProven(trash(), owner())).toBe(false);
    });

    it('លុយដែលជំពាក់ ៖ ត្រូវមានកូនសោត្រឡប់ទាំងថ្ងៃ និងខែ · ខែចាស់ដែលត្រូវកាត់ចេញ មិនរាប់', async () => {
        const owed = entryOf({ stage: 'ledger', ledger: 'keyed', revenue: { scanDate: DAY, cod: 2, dod: 1, count: 1 } });
        const proven = () => slot.cleanupCollectedRestoreProven(trash(), owner(), undefined, owed);
        expect(await proven()).toBe(false);
        server.set('zoew_daily_revenue_cod_dod/' + DAY, { ded: { t1: proof } }); server.set('zoew_monthly_revenue_cod_dod/' + MONTH, { ded: { t1: proof } });
        expect(await proven()).toBeTruthy();
        server.set('zoew_monthly_revenue_cod_dod/' + MONTH, { ded: { t1: { ...proof, back: false } } });
        expect(await proven()).toBe(false);
        server.delete('zoew_monthly_revenue_cod_dod/' + MONTH); server.set('zoew_monthly_revenue_cod_dod', { '2027-02': {}, '2027-03': {}, '2027-04': {} });
        expect(await proven()).toBeTruthy();
        expect(await slot.cleanupCollectedRestoreProven(trash(), owner(), undefined, { ...owed, ledger: undefined })).toBe(false);
    });

    it('barcode ដែលស្តារហើយផ្លាស់ចេញម្តងទៀត ➜ `movedOn` · នៅដដែល ឬអានមិនបាន ➜ មិនមែន', async () => {
        expect(await standing.cleanupRestoreMovedOn(trash(), receipt('restore') as any, owner())).toBe(false);
        server.set(HISTORY + '/row1', row({ barcodes: [barcode('B')] }));
        expect(await standing.cleanupRestoreMovedOn(trash(), receipt('restore') as any, owner())).toBe(true);
        failing.add(HISTORY + '/row1');
        expect(await standing.cleanupRestoreMovedOn(trash(), receipt('restore') as any, owner())).toBe(false);
    });
});

describe('កញ្ចប់ដែលរកមិនឃើញ (`cleanupWhereabouts` · `cleanupNowhereHeld`)', () => {
    const look = (landed = false, occupant: any = null, more: object = {}) => standing.cleanupWhereabouts(entryOf({ trashItem: trash(more) }), occupant, landed, owner());
    it('បញ្ជីមិនទាន់ Sync ឬអានមិនបាន ➜ រង់ចាំ', async () => {
        dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY);
        expect(await look()).toBe('wait');
        dbListenerPendingPaths.clear(); failing.add(REGISTRY + 'A');
        expect(await look()).toBe('wait');
    });

    it('ឃើញក្នុងប្រវត្តិ · ធុងសំរាម · កន្លែងដដែល ➜ `elsewhere`', async () => {
        expect(await look(false, trash())).toBe('elsewhere');
        dataState.deletedItems = [trash({ id: 't2' })];
        expect(await look()).toBe('elsewhere');
        dataState.deletedItems = []; server.set(HISTORY + '/row9', { id: 'row9', barcodes: [barcode('A')] });
        expect(await look()).toBe('elsewhere');
    });

    it('រកមិនឃើញ ៖ សោ barcode នៅជារបស់ការស្កេននេះ ➜ `nowhere` · សោជារបស់អ្នកផ្សេង ឬទំនេរ ➜ `elsewhere`', async () => {
        const scanned = { barcodes: [barcode('A', { scanIntent: 'in1' })] };
        expect(await look()).toBe('elsewhere');
        server.set(REGISTRY + 'A', true);
        expect(await look()).toBe('nowhere');
        expect(await look(false, null, scanned)).toBe('elsewhere');
        server.set(REGISTRY + 'A', { v: 2, intent: 'in1' });
        expect(await look(false, null, scanned)).toBe('nowhere');
        server.delete(REGISTRY + 'A');
        expect(await look(true)).toBe('nowhere');
    });

    it('ត្រូវឃើញថាបាត់ជាប់គ្នាឲ្យគ្រប់ពេល · ឈប់មើលយូរ ➜ រាប់ឡើងវិញ · គ្មានម៉ោង server ➜ រង់ចាំ', () => {
        const entry = slot.prepareCleanupClaim('row1', 'abandon', null, { ...trash(), id: 'row1' } as any, 'manual');
        const step = (at: number) => { vi.setSystemTime(NOW + at); vi.advanceTimersByTime(0); return standing.cleanupNowhereHeld(readCleanupJournal()[0] as any); };
        expect(standing.cleanupNowhereHeld(entry)).toBe(true);
        expect(readCleanupJournal()[0].nowhere).toMatchObject({ since: expect.any(Number), seen: expect.any(Number) });
        const seen = readCleanupJournal()[0].nowhere!;
        expect(standing.cleanupNowhereHeld({ ...entry, nowhere: { since: seen.since - CLEANUP_NOWHERE_HOLD_MS - 1000, seen: seen.seen } } as any)).toBe(false);
        expect(standing.cleanupNowhereHeld({ ...entry, nowhere: { since: seen.since - CLEANUP_NOWHERE_HOLD_MS * 2, seen: seen.seen - CLEANUP_NOWHERE_BREAK_MS - 1 } } as any)).toBe(true);
        resetServerClock();
        expect(step(0)).toBe(true);
    });
});

describe('ការដាក់កញ្ចប់ត្រឡប់ទៅប្រវត្តិ (`restoreClaimedItemToScanHistory` · `awaitReturnedItem`)', () => {
    const row = (...barcodes: object[]): any => ({ id: 'row1', phone: '012345678', scanDate: DAY, createdAt: BORN, barcodes });
    it('ជួរទទេ ➜ ត្រឡប់ទាំងមូល ដោយគ្មានសញ្ញារបស់ធុងសំរាម', async () => {
        await slot.restoreClaimedItemToScanHistory('row1', { ...row(barcode('A', { trashClaim: 'c', trashClaimAt: 1 })), trashGeneration: 3, restoreClaimId: 'x' }, null);
        expect(server.get(HISTORY + '/row1')).toEqual(row(barcode('A')));
    });

    it('ជួរនៅមាន barcode ផ្សេង ➜ បញ្ចូលតែអ្វីដែលខ្វះ ហើយគណនាសរុបវិញ', async () => {
        server.set(HISTORY + '/row1', row(barcode('A'), barcode('B')));
        await slot.restoreClaimedItemToScanHistory('row1', null, row(barcode('B', { cod: 99 }), barcode('C', { cod: 5, isDeducted: true })));
        const saved = server.get(HISTORY + '/row1');
        expect(saved.barcodes.map((one: any) => [one.code, one.cod, one.isDeducted])).toEqual([['A', 2, undefined], ['B', 2, undefined], ['C', 5, undefined]]);
        expect(saved).toMatchObject({ count: 3, cod: 9, dod: 3, barcode: 'A' });
    });

    it('អ្នកផ្សេងកំពុងលុបទាំងអស់ ➜ មិនសរសេរ · គ្មាន Database ➜ បោះកំហុស', async () => {
        server.set(HISTORY + '/row1', { ...row(barcode('B')), clearClaim: { token: 'x' } });
        await expect(slot.restoreClaimedItemToScanHistory('row1', null, row(barcode('A')))).rejects.toThrow('CLEAR_HISTORY_IN_PROGRESS');
        expect(server.get(HISTORY + '/row1').barcodes).toEqual([barcode('B')]);
        firebaseState.db = null;
        await expect(slot.restoreClaimedItemToScanHistory('row1', null, row(barcode('A')))).rejects.toThrow('CLEANUP_RESTORE_BACKEND_MISSING');
    });

    it('ចម្លើយមកយឺត ៖ ចុះពិត ➜ បញ្ចប់ journal ម្តង · បរាជ័យ ➜ Sentry · ប្តូរគណនី ➜ មិនប៉ះ', async () => {
        const back = vi.fn(), entry = slot.prepareCleanupClaim('row1', 'abandon', null, row(barcode('A')), 'manual');
        const stalled = (putBack: Promise<any>, current = true) => slot.awaitReturnedItem({ message: 'x', putBack } as any, entry.trashItem, () => current, back, 'fixture');
        expect(slot.awaitReturnedItem({ message: 'x' } as any, entry.trashItem, () => true, back, 'fixture')).toBe(false);
        expect(stalled(Promise.resolve({ committed: true }), false)).toBe(false);
        expect(stalled(Promise.reject(new Error('denied')))).toBe(true);
        await settle();
        expect(capture).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ zone: 'money', context: 'fixture late put-back failed' }));
        expect([back.mock.calls.length, readCleanupJournal().length]).toEqual([0, 1]);
        expect(stalled(Promise.resolve({ committed: true }))).toBe(true);
        await settle();
        expect([back.mock.calls.length, readCleanupJournal().length]).toEqual([1, 0]);
    });
});

describe('កំណត់ត្រាមុនប៉ះទិន្នន័យ (`prepareCleanupClaim`)', () => {
    const row: any = { id: 'row1', phone: '012345678', scanDate: DAY, createdAt: BORN, barcodes: [barcode('A'), barcode('B', { isDeducted: true, cod: 7 })] };
    it('ដក ➜ ជំពាក់តែ barcode ដែលមិនទាន់ដកលុយ · សម្អាតយករួច ➜ មិនជំពាក់', () => {
        expect(slot.prepareCleanupClaim('row1', 'remove', null, row, 'manual')).toMatchObject({ stage: 'slot', revenue: { scanDate: DAY, cod: 2, dod: 1, count: 1 }, trashItem: { trashReason: 'remove', isFromDeletion: false, count: 2 } });
        expect(slot.prepareCleanupClaim('row1', 'close', row, null, 'manual')).toMatchObject({ revenue: null, trashItem: { trashReason: 'pickup', isFromDeletion: true } });
    });

    it('ម៉ោងប្តូរ · ខ្វះបរិបទ «យករួច» · កន្លែងរក្សាទុកពេញ ➜ ឈប់មុនប៉ះទិន្នន័យ', () => {
        expect(() => slot.prepareCleanupClaim('row1', 'remove', null, row, 'manual', { clock: { current: () => false } } as any)).toThrow('CLEANUP_CLOCK_CHANGED');
        expect(() => slot.prepareCleanupClaim('row1', 'remove', null, { ...row, barcodes: [barcode('A', { isClosed: true, closedAt: BORN })] }, 'manual')).toThrow('PICKUP_CONTEXT_REQUIRED');
        const full = vi.spyOn(appLocalStore!, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
        expect(() => slot.prepareCleanupClaim('row1', 'remove', null, row, 'manual')).toThrow();
        full.mockRestore();
        expect([readCleanupJournal().length, cleanupJournalLive.size]).toEqual([0, 0]);
    });
});
