/**
 * ⛔ ការសម្អាតដែលដាច់ពាក់កណ្តាល ត្រូវដក «យករួច» និងចំណូលតាមថ្ងៃយករបស់ barcode ដែលចាកចេញ ម្តងគត់ និងតែពេលមានភស្តុតាង (`cleanup-collected`)។
 *    អានមិនបាន · សរសេរមិនបាន · Reset ដើរមុន · ប្តូរគណនី · barcode នៅកន្លែងផ្សេង ➜ រង់ចាំ ឬរក្សាសញ្ញា ហើយកំណត់ត្រាស្តារនៅដដែល។
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { DB_LISTENER_KEY_DELETED, DB_LISTENER_KEY_HISTORY, dbListenerPendingPaths } from '../../../../ZoeW/src/core/text';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { noteCleanupJournalEntry, readCleanupJournal } from '../../../../ZoeW/src/domain/cleanup-journal';
import { cleanupCollectedKept, cleanupHistoryForRecovery, cleanupPickupContext, finishCleanupCollected, holdCleanupPickup, remarkCleanupCollectedKept } from '../../../../ZoeW/src/domain/cleanup-collected';
import { SERVER_NOW as NOW, memoryServer } from './helpers/memory-server';

const HOUR = 3600000, DAY = '2027-01-15', PHONE = '012345678';
const HISTORY = 'zoew_scan_history_cod_dod/', TRASH = 'zoew_recently_deleted_cod_dod/', PICKUP = 'zoew_daily_pickup_cod_dod/' + DAY, MIRROR = 'zoew_daily_collected_cod_dod/' + DAY + '/';
const server = memoryServer('collected');
const live = () => true;
const barcode = (code: string, more: object = {}) => ({ code, createdAt: NOW - 5 * HOUR, closedAt: NOW - 3 * HOUR, cod: 2, dod: 1, isClosed: true, ...more });
const row = (id: string, more: object = {}): any => ({ id, phone: PHONE, scanDate: DAY, createdAt: NOW - 5 * HOUR, barcodes: [barcode('A')], ...more });
const inTrash = (id: string, more: object = {}) => row(id, { deletedAt: NOW - 1000, trashGeneration: 1, trashReason: 'remove', ...more });
const entryOf = (more: object = {}): any => ({ id: 'row1', reason: 'remove', journalAt: NOW, stage: 'ledger', trashItem: inTrash('t1'), revenue: null, scope: liveShopScope(), actorUid: 'owner',
    pickupDate: DAY, pickupResetEpoch: 0, pickupUid: 'owner', ...more });
const counted = (epoch = 0, keys: Record<string, string> = { A: PHONE }) => ({ pickupRevision: 3, pickupResetEpoch: epoch, packagesPickedUp: Object.keys(keys).length, pickedUpBarcodes: keys,
    pickedUpPhones: Object.keys(keys).length ? { [PHONE]: Object.keys(keys).length } : null });
const put = (path: string, value: any) => server.put(path, value);
const signs = () => ({ picked: Object.keys(server.at(PICKUP + '/pickedUpBarcodes') || {}), leaf: server.at(MIRROR + 'A') });
const holdOf = () => readCleanupJournal().map((entry) => entry.pickupHold ?? '');
const noted = (more: object = {}) => { const entry = entryOf(more); expect(noteCleanupJournalEntry(entry)).toBe(true); return entry; };
const BOTH = { picked: ['A'], leaf: { c: 2, d: 1 } };

beforeEach(() => {
    server.start();
    put(PICKUP, counted()); put(MIRROR + 'A', { c: 2, d: 1 }); put(TRASH + 't1', inTrash('t1'));
});
afterEach(() => server.stop());

describe('ដកសញ្ញារបស់ barcode ដែលចាកចេញ', () => {
    it('ភស្តុតាងគ្រប់ ➜ ដកទាំងពីរម្តងគត់ · កំណត់ត្រាចប់ · រត់ម្តងទៀតមិនសរសេរ', async () => {
        const entry = noted();
        expect(await finishCleanupCollected(entry, 'moved', live)).toBe('moved');
        expect(signs()).toEqual({ picked: [], leaf: null });
        expect(server.at(PICKUP)).toMatchObject({ packagesPickedUp: 0, pickupRevision: 4 });
        expect(readCleanupJournal()).toEqual([]);
    });

    it('ការយកចេញដែលមិនប៉ះសញ្ញា (លុប) ➜ បិទកំណត់ត្រា គ្មានការសរសេរ', async () => {
        const entry = noted({ reason: 'close', revenue: null });
        expect(await finishCleanupCollected(entry, 'moved', live)).toBe('moved');
        expect(signs()).toEqual(BOTH);
        expect([server.writes, readCleanupJournal()]).toEqual([[], []]);
    });

    it.each<[string, object, () => void, string]>([
        ['ដាច់អ៊ីនធឺណិត', {}, () => { firebaseState.isDatabaseConnected = false; }, 'recovery-pending'],
        ['កំណត់ត្រាចាស់គ្មានលេខ Reset', { pickupResetEpoch: undefined }, () => {}, 'legacy-proof'],
        ['ថ្ងៃក្នុងកំណត់ត្រាមិនត្រូវនឹងកញ្ចប់', { pickupDate: '2027-01-14' }, () => {}, 'legacy-proof'],
        ['អ្នកប្រើផ្សេងបានចាប់ផ្តើម', { pickupUid: 'other' }, () => {}, 'legacy-proof'],
        ['លេខ Reset លើ Server ចាស់ជាងកំណត់ត្រា', { pickupResetEpoch: 2 }, () => put(PICKUP, counted(1)), 'reset-conflict'],
        ['អានថ្ងៃយករួចមិនបាន', {}, () => server.unreadable.add(PICKUP), 'recovery-pending'],
        ['បញ្ជីប្រវត្តិមិនទាន់ Sync', {}, () => dbListenerPendingPaths.add(DB_LISTENER_KEY_HISTORY), ''],
        ['បញ្ជីធុងសំរាមមិនទាន់ Sync', {}, () => dbListenerPendingPaths.add(DB_LISTENER_KEY_DELETED), ''],
        ['អានជួរដើមមិនបាន', {}, () => server.unreadable.add(HISTORY + 'row1'), '']
    ])('%s ➜ សញ្ញានៅដដែល ហើយរង់ចាំ', async (_title, more, arrange, hold) => {
        const entry = noted(more);
        arrange();
        expect(await finishCleanupCollected(entry, 'moved', live)).toBe('');
        expect(server.at(MIRROR + 'A')).toEqual(BOTH.leaf);
        expect(server.at(PICKUP + '/pickedUpBarcodes')).toEqual({ A: PHONE });
        expect(holdOf()).toEqual([hold]);
    });

    it('Server បដិសេធ «យករួច» ➜ រង់ចាំ · ជុំក្រោយដកវាម្តងគត់', async () => {
        const entry = noted();
        server.denied.add(PICKUP);
        expect(await finishCleanupCollected(entry, 'moved', live)).toBe('');
        expect([signs(), holdOf()]).toEqual([{ picked: ['A'], leaf: null }, ['version-conflict']]);
        server.denied.clear();
        expect(await finishCleanupCollected(readCleanupJournal()[0]!, 'moved', live)).toBe('moved');
        expect([signs(), server.at(PICKUP + '/pickupRevision'), readCleanupJournal()]).toEqual([{ picked: [], leaf: null }, 4, []]);
    });

    it('Server បដិសេធចំណូលតាមថ្ងៃយក ➜ រង់ចាំ · ជុំក្រោយបញ្ចប់ដោយមិនដក «យករួច» ពីរដង', async () => {
        const entry = noted();
        server.denied.add(MIRROR);
        expect(await finishCleanupCollected(entry, 'moved', live)).toBe('');
        expect([signs(), holdOf()]).toEqual([{ picked: [], leaf: BOTH.leaf }, ['recovery-pending']]);
        server.denied.clear();
        put(PICKUP, { ...counted(0, { B: PHONE }), pickupRevision: 9 });
        expect(await finishCleanupCollected(readCleanupJournal()[0]!, 'moved', live)).toBe('moved');
        expect([server.at(MIRROR + 'A'), server.at(PICKUP + '/pickedUpBarcodes'), readCleanupJournal()]).toEqual([null, { B: PHONE }, []]);
    });

    it.each([['moved', '', []], ['unverified', '', ['money-unverified']]])('Reset ដើរមុន · លទ្ធផល %s ➜ មិនប៉ះ «យករួច» ថ្មី', async (outcome, _none, holds) => {
        const entry = noted();
        put(PICKUP, counted(1));
        expect(await finishCleanupCollected(entry, outcome, live)).toBe(outcome === 'moved' ? 'moved' : '');
        expect(signs()).toEqual({ picked: ['A'], leaf: null });
        expect(holdOf()).toEqual(holds);
    });

    it('ប្តូរគណនីកណ្តាលទី ➜ ឈប់ គ្មានការសរសេរបន្ត', async () => {
        for (const step of [HISTORY + 'row1', PICKUP]) {
            const entry = noted();
            let mine = true;
            server.onRead = (path) => { if (path === step) mine = false; };
            expect(await finishCleanupCollected(entry, 'moved', () => mine)).toBe('');
            expect(signs()).toEqual(BOTH);
        }
        expect(await finishCleanupCollected(noted(), 'moved', () => false)).toBe('');
        expect(server.writes).toEqual([]);
    });
});

describe('barcode នៅកន្លែងផ្សេង ➜ រក្សា និងដាក់សញ្ញាវិញ', () => {
    it('ជួរប្រវត្តិផ្សេងកាន់វាបិទ ➜ សញ្ញានៅ', async () => {
        const other = row('row2');
        put(HISTORY + 'row2', other); dataState.scanHistory = [other];
        expect(await finishCleanupCollected(noted(), 'moved', live)).toBe('moved');
        expect([signs(), readCleanupJournal()]).toEqual([BOTH, []]);
    });

    it.each<[string, string, any]>([['ជួរប្រវត្តិ', HISTORY + 'row2', row('row2')], ['ច្បាប់ចម្លងធុងសំរាម', TRASH + 't2', inTrash('t2', { trashReason: 'pickup' })]])('%s កាន់វាបិទ តែសញ្ញាបាត់ ➜ ដាក់វិញទាំងពីរ', async (_title, path, holder) => {
        put(path, holder); put(PICKUP, counted(0, {})); put(MIRROR + 'A', null);
        if (path.startsWith(HISTORY)) dataState.scanHistory = [holder]; else dataState.deletedItems = [holder];
        expect(await finishCleanupCollected(noted(), 'moved', live)).toBe('moved');
        expect(signs()).toEqual(BOTH);
    });

    it.each<[string, () => void, string[]]>([
        ['ម្ចាស់ថ្មីបាត់មុនដាក់សញ្ញា', () => { let seen = 0; server.onRead = (path) => { if (path === HISTORY + 'row2' && !seen++) put(HISTORY + 'row2', null); }; put(HISTORY + 'row2', null); }, ['recovery-pending']],
        ['ម្ចាស់ថ្មីនៅថ្ងៃផ្សេង', () => put(HISTORY + 'row2', row('row2', { scanDate: '2027-01-14' })), ['legacy-proof']],
        ['អានម្ចាស់ថ្មីមិនបាន', () => server.unreadable.add(HISTORY + 'row2'), ['recovery-pending']],
        ['Server បដិសេធការដាក់ «យករួច» វិញ', () => server.denied.add(PICKUP), ['version-conflict']],
        ['Server បដិសេធការដាក់ចំណូលវិញ', () => server.denied.add(MIRROR), ['recovery-pending']]
    ])('%s ➜ រង់ចាំ', async (_title, arrange, holds) => {
        const other = row('row2');
        put(HISTORY + 'row2', other); dataState.scanHistory = [other];
        put(PICKUP, counted(0, {})); put(MIRROR + 'A', null);
        arrange();
        expect(await finishCleanupCollected(noted(), 'moved', live)).toBe('');
        expect(holdOf()).toEqual(holds);
        expect(server.at(PICKUP + '/pickedUpBarcodes')).toBeNull();
    });

    it('ធុងសំរាមផ្សេងកាន់វា ៖ អានមិនបាន ➜ រង់ចាំ · ដកលុយរួច ➜ មិនរាប់ជាម្ចាស់', async () => {
        const other = inTrash('t2', { trashReason: 'pickup' });
        put(TRASH + 't2', other); dataState.deletedItems = [other];
        server.unreadable.add(TRASH + 't2');
        expect(await cleanupCollectedKept(entryOf(), live)).toBeNull();
        server.unreadable.clear();
        expect([...(await cleanupCollectedKept(entryOf(), live))!.kept]).toEqual([['A', { id: 't2', trash: true, closed: true }]]);
        put(TRASH + 't2', inTrash('t2', { trashReason: 'pickup', barcodes: [barcode('A', { isDeducted: true })] }));
        expect((await cleanupCollectedKept(entryOf(), live))!.kept.size).toBe(0);
    });
});

describe('ច្រកចូលដោយផ្ទាល់', () => {
    it('id មិនត្រឹមត្រូវ · database ចាស់ · គ្មាន SDK ➜ គ្មានចម្លើយ មិនទាយ', async () => {
        expect(await cleanupHistoryForRecovery('a/b')).toBeNull();
        expect(await cleanupHistoryForRecovery('row1', null, {} as any)).toBeNull();
        expect(await cleanupPickupContext(entryOf(), DAY, live, {} as any)).toBeNull();
        expect(await cleanupPickupContext(entryOf({ scope: 'other-shop' }), DAY, live)).toBeNull();
        expect(holdCleanupPickup(null, 'x')).toBe(false);
        firebaseState.fb = null;
        expect(await cleanupHistoryForRecovery('row1')).toBeNull();
        const found = { closed: [barcode('A')], kept: new Map([['A', { id: 'row2', trash: false, closed: true }]]) } as any;
        expect(await remarkCleanupCollectedKept(entryOf({ reason: 'close' }), live, null, found)).toBe(false);
    });

    it('ជួរដើមត្រូវបានស្តារទៅ id ថ្មី ➜ អានជួរនោះដែរ · អានមិនបាន ➜ គ្មានចម្លើយ', async () => {
        put('zoew_restore_finalizations/t1', { targetId: 'row9' }); put(HISTORY + 'row9', row('row9'));
        expect((await cleanupHistoryForRecovery('row1', inTrash('t1')))!.map((item) => item.id)).toEqual(['row9']);
        server.unreadable.add(HISTORY + 'row9');
        expect(await cleanupHistoryForRecovery('row1', inTrash('t1'))).toBeNull();
        for (const step of [HISTORY + 'row1', 'zoew_restore_finalizations/t1', HISTORY + 'row9']) {
            server.unreadable.clear(); firebaseState.authGeneration = 1;
            server.onRead = (path) => { if (path === step) firebaseState.authGeneration = 2; };
            expect(await cleanupHistoryForRecovery('row1', inTrash('t1')), step).toBeNull();
        }
    });
});
