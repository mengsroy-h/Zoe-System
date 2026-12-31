/**
 * ⛔ ការបន្តការសម្អាតដែលដាច់ (`cleanup-recovery` · `trash-purge`) ៖ ដកលុយតែពេលដឹងច្បាស់ និងតែម្តង។
 *    អ្នកប្រើផ្សេង · ដាច់អ៊ីនធឺណិត · Server បដិសេធ · ប្តូរគណនី ➜ កំណត់ត្រានៅដដែល លុយនៅដដែល។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as calls from '../../../../ZoeW/src/core/app-calls';
import { liveShopScope } from '../../../../ZoeW/src/core/shop-scope';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { cleanupInFlight, markCleanupJournalLive, noteCleanupJournalEntry, readCleanupJournal } from '../../../../ZoeW/src/domain/cleanup-journal';
import { claimAndCleanupItem } from '../../../../ZoeW/src/domain/cleanup';
import { cleanupLedgerResult, runCleanupLedgerKeySweep } from '../../../../ZoeW/src/domain/cleanup-ledger';
import { resumeCleanupJournalEntry, resumeInterruptedCleanups } from '../../../../ZoeW/src/domain/cleanup-recovery';
import { PURGE_DEDUCTION_RETRY_MS, purgeDeductionWaits, settleLoneDeductions, settlePurgeDeduction } from '../../../../ZoeW/src/domain/trash-purge';
import { SERVER_NOW as NOW, memoryServer } from './helpers/memory-server';

const HOUR = 3600000, DAY = '2027-01-07', MONTH = '2027-01', OLD = NOW - 8 * 24 * HOUR;
const HISTORY = 'zoew_scan_history_cod_dod/', TRASH = 'zoew_recently_deleted_cod_dod/', DAILY = 'zoew_daily_revenue_cod_dod/' + DAY, MONTHLY = 'zoew_monthly_revenue_cod_dod/' + MONTH;
const server = memoryServer('resume');
let capture: ReturnType<typeof vi.fn>;
const barcode = (code: string, more: object = {}) => ({ code, createdAt: OLD, cod: 2, dod: 1, isClosed: false, isDeducted: false, ...more });
const trash = (more: object = {}): any => ({ id: 't1', phone: '012345678', scanDate: DAY, createdAt: OLD, deletedAt: NOW - HOUR, trashGeneration: 1, trashReason: 'returned', trashMode: 'local', cod: 2, dod: 1, count: 1, barcodes: [barcode('A')], ...more });
const entryOf = (more: object = {}): any => ({ id: 'row1', reason: 'abandon', journalAt: NOW, stage: 'moved', trashItem: trash(), revenue: { scanDate: DAY, cod: 2, dod: 1, count: 1 }, scope: liveShopScope(), actorUid: 'owner', ...more });
const books = () => [DAILY, MONTHLY].map((path) => { const { codDollar, dodDollar, totalCount } = server.at(path); return [codDollar, dodDollar, totalCount]; });
const BEFORE = [[5, 3, 2], [5, 3, 2]], AFTER = [[3, 2, 1], [3, 2, 1]];
const deducted = () => server.at(TRASH + 't1').barcodes.map((one: any) => one.isDeducted);
const reports = () => capture.mock.calls.map(([error, info]) => [error.message, info.context]);

beforeEach(() => {
    capture = server.start();
    vi.spyOn(calls, 'restoreAwaitsCancellation').mockReturnValue(false); vi.spyOn(calls, 'resumeBlockedRestoreCancellations').mockResolvedValue();
    for (const path of [DAILY, MONTHLY]) server.put(path, { codDollar: 5, dodDollar: 3, totalCount: 2, op: 'op_seed00000000000', ops: 'op_seed00000000000' });
    server.put(TRASH + 't1', trash()); purgeDeductionWaits.clear(); cleanupInFlight.clear();
    Object.assign(dataState, { cleanupResumeInFlight: false, dailyRevenueData: {} });
});
afterEach(() => { purgeDeductionWaits.clear(); server.stop(); });

describe('បន្តកំណត់ត្រាមួយ', () => {
    it('ច្បាប់ចម្លងនៅធុងសំរាម លុយមិនទាន់ដក ➜ ដកម្តង · រត់ម្តងទៀតមិនដកថែម', async () => {
        noteCleanupJournalEntry(entryOf());
        await resumeInterruptedCleanups();
        expect([books(), deducted(), readCleanupJournal()]).toEqual([AFTER, [true], []]);
        noteCleanupJournalEntry(entryOf());
        await resumeInterruptedCleanups();
        expect(books()).toEqual(AFTER);
    });

    it.each<[string, object, () => void]>([
        ['កំណត់ត្រា «យករួច» របស់អ្នកប្រើផ្សេង', { pickupResetEpoch: 0, pickupUid: 'other' }, () => {}],
        ['ដាច់អ៊ីនធឺណិត', {}, () => { firebaseState.isDatabaseConnected = false; }],
        ['អានធុងសំរាមមិនបាន', {}, () => server.unreadable.add(TRASH + 't1')],
        ['Server បដិសេធសៀវភៅលុយ', {}, () => { server.denied.add('zoew_daily_revenue_cod_dod'); server.denied.add('zoew_monthly_revenue_cod_dod'); }]
    ])('%s ➜ កំណត់ត្រានៅ លុយនៅ', async (_title, more, arrange) => {
        noteCleanupJournalEntry(entryOf(more));
        arrange();
        expect(await resumeCleanupJournalEntry('t1')).toBe('');
        expect([books(), readCleanupJournal().length]).toEqual([BEFORE, 1]);
    });

    it('កំណត់ត្រាចាស់មិនប្រាប់ថាដកលុយឬនៅ ➜ មិនដកដោយទាយ ហើយរាយការណ៍ម្តង', async () => {
        noteCleanupJournalEntry(entryOf({ stage: 'ledger' }));
        expect(await resumeInterruptedCleanups()).toEqual({ restored: 0, unverified: 1 });
        expect([books(), readCleanupJournal(), reports()]).toEqual([BEFORE, [], [['Interrupted cleanup resumed with unverified ledger', 'resumeInterruptedCleanups unverified']]]);
    });

    it('លទ្ធផលសៀវភៅលុយ ៖ session ចាស់ ➜ ទុក · មិនដឹង ➜ រាយការណ៍ម្តងគត់', () => {
        const entry = entryOf({ stage: 'ledger', ledger: 'keyed' });
        noteCleanupJournalEntry(entry);
        const say = (state: string) => cleanupLedgerResult('t1', state, entry.trashItem, entry.scope);
        expect([say('stale'), say('failed'), say('unknown'), say('unknown'), readCleanupJournal().length]).toEqual(['', '', 'unverified', '', 1]);
        expect([say('done'), readCleanupJournal().length]).toEqual(['', 0]);
    });

    it('ប្តូរគណនីកណ្តាលទី ➜ ឈប់ · កំពុងបន្តរួច ឬម្ចាស់នៅធ្វើ ➜ មិនធ្វើស្ទួន', async () => {
        noteCleanupJournalEntry(entryOf());
        dataState.cleanupResumeInFlight = true;
        expect(await resumeInterruptedCleanups()).toBeUndefined();
        dataState.cleanupResumeInFlight = false;
        markCleanupJournalLive('t1');
        expect(await resumeInterruptedCleanups()).toEqual({ restored: 0, unverified: 0 });
        expect([books(), readCleanupJournal().length]).toEqual([BEFORE, 1]);
        firebaseState.authGeneration = 2;
        server.onRead = (path) => { if (path === TRASH + 't1') firebaseState.authGeneration = 3; };
        expect(await resumeInterruptedCleanups()).toBeUndefined();
        expect([books(), readCleanupJournal().length]).toEqual([BEFORE, 1]);
    });

    it('ការស្តារផ្សេងបរាជ័យ ➜ រាយការណ៍ ហើយជុំក្រោយបន្តបាន', async () => {
        noteCleanupJournalEntry(entryOf());
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(calls.resumeBlockedRestoreCancellations).mockRejectedValueOnce(new Error('broken'));
        await resumeInterruptedCleanups();
        expect([books(), reports(), dataState.cleanupResumeInFlight]).toEqual([BEFORE, [['broken', 'resumeInterruptedCleanups']], false]);
        await resumeInterruptedCleanups();
        expect([books(), readCleanupJournal()]).toEqual([AFTER, []]);
    });
});

describe('លុយដែលនៅជំពាក់ក្នុងធុងសំរាម', () => {
    const owner = () => ({ db: firebaseState.db, sdk: firebaseState.fb, generation: firebaseState.authGeneration, uid: 'owner', scope: liveShopScope() });
    const settle = (source: any, restMs = 0, current = () => true) => settlePurgeDeduction({ id: source?.id, source }, owner(), current, restMs);

    it('ជំពាក់ពិត ➜ ដក · លុប (មិនប៉ះលុយ) · ដកអស់ហើយ · មានកំណត់ត្រា · កំពុងស្តារ ➜ មិនដក', async () => {
        server.put(TRASH + 't1', trash({ trashReason: 'delete' }));
        expect([await settle(trash({ trashReason: 'delete' })), books()]).toEqual([null, BEFORE]);
        server.put(TRASH + 't1', trash());
        expect(await settle({ ...trash(), id: 'a/b' })).toBeNull();
        expect(await settle(trash(), 0, () => false)).toBeNull();
        noteCleanupJournalEntry(entryOf());
        expect(await settle(trash())).toBeNull();
        localStorage.clear();
        for (const more of [{ barcodes: [barcode('A', { isDeducted: true })] }, { restoreClaim: { token: 'x' } }, { deletedAt: NOW - 2 * HOUR }]) { server.put(TRASH + 't1', trash(more)); expect(await settle(trash())).toBeNull(); }
        server.unreadable.add(TRASH + 't1');
        expect([await settle(trash()), books()]).toEqual([null, BEFORE]);
        server.unreadable.clear(); server.put(TRASH + 't1', trash());
        expect([await settle(trash()), books()]).toEqual([DAY, AFTER]);
    });

    it('ជួរគ្មានថ្ងៃត្រឹមត្រូវ ➜ រាយការណ៍ម្តង រួចសម្រាកមុនសាកម្តងទៀត', async () => {
        const broken = trash({ scanDate: 'ថ្ងៃ' });
        server.put(TRASH + 't1', broken);
        let reads = 0;
        server.onRead = () => { reads++; };
        for (let i = 0; i < 3; i++) expect(await settle(broken)).toBeNull();
        expect(reads).toBe(1);
        vi.advanceTimersByTime(PURGE_DEDUCTION_RETRY_MS + 1000);
        await settle(broken);
        expect([reads, [...purgeDeductionWaits.values()].map((wait) => wait.gap)]).toEqual([2, [PURGE_DEDUCTION_RETRY_MS * 2]]);
        expect([reports(), books()]).toEqual([[['Trash purge waits for its deduction', 'settlePurgeDeduction']], BEFORE]);
    });

    it('ការដកដែលកំណត់ត្រាបាត់ ➜ ការពិនិត្យតាមម៉ោងដកជំនួសម្តង', async () => {
        dataState.deletedItems = [trash()];
        await settleLoneDeductions();
        expect([books(), deducted()]).toEqual([AFTER, [true]]);
        dataState.deletedItems = [server.at(TRASH + 't1')];
        await settleLoneDeductions();
        expect(books()).toEqual(AFTER);
    });

    it('សៀវភៅលុយដករួច តែទង់មិនទាន់ប្តូរ ➜ ប្តូរទង់ដោយមិនដកម្តងទៀត', async () => {
        noteCleanupJournalEntry(entryOf());
        await resumeInterruptedCleanups();
        server.put(TRASH + 't1', trash()); dataState.deletedItems = [trash()];
        dataState.dailyRevenueData = { [DAY]: server.at(DAILY) };
        runCleanupLedgerKeySweep();
        await vi.waitFor(() => expect(deducted()).toEqual([true]));
        expect(books()).toEqual(AFTER);
    });
});

describe('ជួរដែលមិនទាន់ដល់ពេល', () => {
    it.each<[string, object, string]>([['ទើបចូល', { createdAt: NOW - HOUR }, 'abandon'], ['បិទទាំងជួរ', { isClosed: true, closedAt: NOW }, 'abandon'], ['គ្មាន barcode', { barcodes: [] }, 'abandon'],
        ['បើកទាំងអស់', {}, 'close']])('%s ➜ មិនយកចេញ', async (_title, more, reason) => {
        server.put(HISTORY + 'row1', { id: 'row1', phone: '012345678', scanDate: DAY, createdAt: OLD, isClosed: false, cod: 2, dod: 1, count: 1, barcode: 'A', barcodes: [barcode('A')], ...more });
        server.writes.length = 0;
        await claimAndCleanupItem('row1', reason);
        expect([server.writes.filter((path) => path !== HISTORY + 'row1'), books(), cleanupInFlight.size]).toEqual([[], BEFORE, 0]);
        expect(server.at(HISTORY + 'row1')).toBeTruthy();
    });
});
