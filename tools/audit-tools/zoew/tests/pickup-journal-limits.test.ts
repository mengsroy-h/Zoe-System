/**
 * ⛔ កំណត់ត្រា «យករួច» (`pickup-journal`) ៖ មិនបោះបង់កំណត់ត្រាចាស់ដើម្បីយកកន្លែង · កន្លែងផ្ទុកមិនបាន ឬខូច ➜ ប្រាប់អ្នកប្រើ មិនធ្វើដូចគ្មានអ្វី
 *    · ម្ចាស់របស់ការងារបញ្ជាក់ដោយសោ មិនមែនដោយការស្មាន។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as calls from '../../../../ZoeW/src/core/app-calls';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { CLEANUP_LEGACY_JOURNAL_KEY, PICKUP_JOURNAL_KEY } from '../../../../ZoeW/src/core/storage-keys';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { firebaseState } from '../../../../ZoeW/src/core/state';
import { noteCleanupJournalEntry } from '../../../../ZoeW/src/domain/cleanup-journal';
import * as journal from '../../../../ZoeW/src/domain/pickup-journal';
import { SERVER_NOW as NOW, memoryServer } from './helpers/memory-server';

const DAY = '2027-01-15', V2 = journal.PICKUP_JOURNAL_V2_PREFIX;
const server = memoryServer('pickup-journal');
let told: string[];
const begin = (keys: string[] = ['A'], more: object = {}) => journal.beginPickupIntent(DAY, keys, 'row1', more);
const patch = (id: string, fields: object) => expect(journal.patchPickupJournalEntry(id, fields)).toBe(true);
const useLocks = (request: any) => Object.defineProperty(navigator, 'locks', { configurable: true, value: request && { request } });

beforeEach(() => { server.start(); told = []; vi.spyOn(calls, 'tellMoneyOutcome').mockImplementation(({ kind }) => { told.push(kind); }); useLocks(undefined); });
afterEach(() => { journal.pickupIntentsLive.clear(); journal.pickupOwners.clear(); delete (navigator as any).locks; server.stop(); });

describe('ចាប់ផ្តើមកំណត់ត្រា', () => {
    it('ពេញពិដាន ➜ មិនលុបអ្នកចាស់ ប្រាប់អ្នកប្រើ ហើយសង្ខេបប្រាប់ថាពេញ', () => {
        for (let i = 0; i < journal.PICKUP_JOURNAL_MAX; i++) expect(begin(['K' + i])).toBeTruthy();
        expect(begin()).toBeNull();
        expect(told).toEqual(['pickup-unrecorded']);
        expect(journal.readPickupJournal()).toHaveLength(journal.PICKUP_JOURNAL_MAX);
        expect(journal.pickupPendingSummary()).toMatchObject({ total: journal.PICKUP_JOURNAL_MAX, reasons: expect.arrayContaining(['capacity']) });
    });

    it('ថ្ងៃខុស · គ្មាន key · id មានរួច · កំណត់ត្រាស្តារគ្មានជួរ ➜ មិនចាប់ផ្តើម', () => {
        expect([journal.beginPickupIntent('ថ្ងៃ', ['A']), journal.beginPickupIntent(DAY, [null, '']), journal.beginPickupIntent(DAY, ['A'], undefined, { kind: 'restore' })]).toEqual([null, null, null]);
        const id = begin()!;
        expect(begin(['B'], { id })).toBeNull();
        expect(journal.readPickupJournal().map((entry) => entry.keys)).toEqual([['A']]);
        expect(told).toEqual([]);
    });

    it('កន្លែងផ្ទុកពេញ ➜ ប្រាប់ថាពេញ · កំណត់ត្រាខូច ➜ មិនចាប់ផ្តើមថ្មី', () => {
        const full = vi.spyOn(appLocalStore!, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
        expect([begin(), told]).toEqual([null, ['storage-full']]);
        expect(journal.pickupPendingSummary().reasons).toContain('storage-unavailable');
        full.mockRestore();
        appLocalStore!.setItem(V2 + 'bad', '{');
        expect(begin()).toBeNull();
        expect(told).toEqual(['storage-full', 'pickup-unrecorded']);
        appLocalStore!.removeItem(V2 + 'bad');
        expect(begin()).toBeTruthy();
    });

    it('គ្មានគណនី ➜ មិនរាប់អ្វី និងមិនចាប់ផ្តើម', () => {
        firebaseState.auth = null;
        expect([begin(), journal.pickupPendingSummary()]).toEqual([null, { total: 0, held: 0, reasons: [] }]);
    });
});

describe('សង្ខេបអ្វីដែលមិនទាន់ចប់', () => {
    it('រាប់កំណត់ត្រាសម្អាតដែលរង់ចាំ និងកំណត់ត្រាចាស់ · កំណត់ត្រាចាស់ខូច ➜ ប្រាប់ថាអានមិនបាន', () => {
        const entry = (id: string, more: object): any => ({ id: 'row1', reason: 'remove', journalAt: NOW, stage: 'collected', scope: liveShopScope(), actorUid: 'owner', revenue: null,
            trashItem: { id, scanDate: DAY, deletedAt: NOW, trashGeneration: 1, barcodes: [{ code: id }] }, pickupResetEpoch: 0, ...more });
        noteCleanupJournalEntry(entry('t1', { pickupHold: 'legacy-proof' })); noteCleanupJournalEntry(entry('t2', {}));
        expect(journal.pickupPendingSummary()).toEqual({ total: 2, held: 1, reasons: ['legacy-proof', 'recovery-pending'] });
        appLocalStore!.setItem(PICKUP_JOURNAL_KEY, JSON.stringify([{ id: 'old' }, { id: 'other', scope: 'shop-b' }]));
        expect(journal.pickupPendingSummary()).toMatchObject({ total: 3, held: 2 });
        appLocalStore!.setItem(CLEANUP_LEGACY_JOURNAL_KEY, '{"not":"a list"}');
        expect(journal.pickupPendingSummary().reasons).toContain('storage-unavailable');
    });

    it('បន្ថែម key ទៅកំណត់ត្រាដែលគ្មាន ➜ បដិសេធ · មាន ➜ បញ្ចូលមិនស្ទួន', () => {
        const id = begin()!;
        expect([journal.addPickupIntentKeys('gone', ['B']), journal.addPickupIntentKeys(id, ['A', 'B', null])]).toEqual([false, true]);
        expect(journal.readPickupJournal()[0]!.keys).toEqual(['A', 'B']);
    });

    it('បញ្ចប់ ៖ បានរក្សា ➜ លុបកំណត់ត្រា · មិនបាន ឬ error ➜ ទុកសម្រាប់ស្តារ ហើយដោះលែងម្ចាស់', async () => {
        const [saved, unsaved, failed] = [begin()!, begin()!, begin()!];
        expect([await journal.endPickupIntent(null), await journal.endPickupIntent(saved, true), await journal.endPickupIntent(unsaved, null), await journal.endPickupIntent(failed, Promise.reject(new Error('x')))]).toEqual([true, true, false, false]);
        expect(journal.readPickupJournal().map((entry) => entry.id).sort()).toEqual([unsaved, failed].sort());
        expect([journal.pickupIntentsLive.size, journal.pickupOwners.size]).toEqual([0, 0]);
    });
});

describe('ម្ចាស់របស់ការងារ', () => {
    it('គ្មានសោក្នុង browser ➜ មិនអះអាងថាកាន់ · សោបរាជ័យ ➜ បោះ error ហើយមិនកាន់', async () => {
        expect(await journal.acquirePickupIntent('x')).toBe(false);
        useLocks(async () => { throw new Error('LOCK_FAILED'); });
        await expect(journal.acquirePickupIntent('x')).rejects.toThrow('LOCK_FAILED');
        let freed = false;
        useLocks((_name: string, run: any) => run().then(() => { freed = true; }));
        expect(await journal.acquirePickupIntent('x')).toBe(true);
        journal.releasePickupIntent('x');
        await vi.waitFor(() => expect(freed).toBe(true));
    });

    it('ទំព័រផ្សេងគ្មានសោ ➜ រង់ចាំ មិនរត់ · ទំព័រខ្លួនឯង ➜ រត់ · សោជាប់ ឬបរាជ័យ ➜ មិនរត់', async () => {
        const run = vi.fn(async () => {}), id = begin()!, entry = () => journal.readPickupJournal()[0]!;
        await journal.withPickupIntentOwnership(entry(), run);
        expect(run).toHaveBeenCalledTimes(1);
        patch(id, { owner: 'other-page' });
        await journal.withPickupIntentOwnership(entry(), run);
        expect([run.mock.calls.length, entry().hold]).toEqual([1, 'recovery-pending']);
        patch(id, { locked: true, hold: undefined });
        await journal.withPickupIntentOwnership(entry(), run);
        expect([run.mock.calls.length, entry().hold]).toEqual([1, 'recovery-pending']);
        useLocks(async (_name: string, _options: object, take: any) => take(null));
        await journal.withPickupIntentOwnership(entry(), run);
        useLocks(async () => { throw new Error('LOCK_FAILED'); });
        await journal.withPickupIntentOwnership(entry(), run);
        expect(run).toHaveBeenCalledTimes(1);
        useLocks(async (_name: string, _options: object, take: any) => take({}));
        await journal.withPickupIntentOwnership(entry(), run);
        expect(run).toHaveBeenCalledTimes(2);
    });
});

describe('ត្រាបញ្ជាក់លើ barcode ដែលប្តូរ (`stampPickupTransition`)', () => {
    const before = { code: 'A', createdAt: NOW - 1000, isClosed: false };
    const row = (more: object = {}, item: object = {}): any => ({ id: 'row1', scanDate: DAY, barcodes: [{ ...before, isClosed: true, closedAt: NOW, ...more }], ...item });
    it('ត្រូវគ្រប់ ➜ ដាក់ត្រា · barcode ផ្សេង ជីវិតផ្សេង ថ្ងៃផ្សេង ឬគ្មានអ្វីប្តូរ ➜ មិនដាក់', () => {
        const id = begin()!;
        expect(journal.stampPickupTransition(row(), [before], id)).toBe(false);
        patch(id, { stage: 'started', pickupResetEpoch: 0 });
        const good = row();
        expect(journal.stampPickupTransition(good, [before], id)).toBe(true);
        expect(good.barcodes[0].pickupTransition).toMatchObject({ intent: id, code: 'A', closed: true, closedAt: NOW, changes: 1 });
        for (const [item, previous] of [[row({}, { scanDate: '2027-01-14' }), [before]], [row({ createdAt: NOW }), [before]], [row({ code: 'Z' }), [{ ...before, code: 'Z' }]], [row({ isClosed: false }), [before]],
            [row({ closedAt: undefined }), [before]], [row(), null]] as const) {
            expect(journal.stampPickupTransition(item, previous as any, id)).toBe(false);
            expect(item.barcodes[0].pickupTransition).toBeUndefined();
        }
    });
});
