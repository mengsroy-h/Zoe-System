/**
 * ⛔ ការសម្អាតស្វ័យប្រវត្តិសម្រេចម្តងទៀតពីជួរថ្មីលើ Server នៅពេលយកចេញពិត (`cleanup-claim` · `cleanup-finish`)។
 *    អ្វីមួយប្តូរចន្លោះ «កាន់» និង «យកចេញ» ➜ មិនយកចេញ មិនដកលុយ មិនបន្សល់ច្បាប់ចម្លងក្នុងធុងសំរាម។
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetServerClock } from '../../../../ZoeW/src/core/clock';
import { dataState, firebaseState } from '../../../../ZoeW/src/core/state';
import { appLocalStore } from '../../../../ZoeW/src/core/storage';
import { claimAndCleanupItem } from '../../../../ZoeW/src/domain/cleanup';
import { readCleanupJournal } from '../../../../ZoeW/src/domain/cleanup-journal';
import { SERVER_NOW as NOW, memoryServer } from './helpers/memory-server';

const HOUR = 3600000, OLD = NOW - 8 * 24 * HOUR, DAY = '2027-01-07', MONTH = '2027-01';
const HISTORY = 'zoew_scan_history_cod_dod/row1', TRASH = 'zoew_recently_deleted_cod_dod', DAILY = 'zoew_daily_revenue_cod_dod/' + DAY, MONTHLY = 'zoew_monthly_revenue_cod_dod/' + MONTH;
const server = memoryServer('claims');
let capture: ReturnType<typeof vi.fn>;
const money = { codDollar: 5, dodDollar: 3, totalCount: 2 };
const barcode = (code: string, more: object = {}) => ({ code, createdAt: OLD, cod: 2, dod: 1, isClosed: false, isDeducted: false, ...more });
const closed = (code: string) => barcode(code, { isClosed: true, closedAt: NOW - 3 * HOUR, cod: 3, dod: 2 });
const rowOf = (barcodes: any[], more: object = {}): any => ({ id: 'row1', phone: '012345678', scanDate: DAY, createdAt: OLD, isClosed: false, count: barcodes.length, barcode: barcodes[0].code, barcodes,
    cod: barcodes.reduce((sum, one) => sum + one.cod, 0), dod: barcodes.reduce((sum, one) => sum + one.dod, 0), ...more });
const seed = (item: any) => { server.put(HISTORY, item); dataState.scanHistory = [structuredClone(item)]; server.put(DAILY, money); server.put(MONTHLY, money); };
const books = () => [DAILY, MONTHLY].map((path) => { const { codDollar, dodDollar, totalCount } = server.at(path); return [codDollar, dodDollar, totalCount]; });
const left = () => (server.at(HISTORY)?.barcodes || []).filter(Boolean).map((one: any) => one.code);
const bin = () => Object.values<any>(server.at(TRASH) || {}).map((item) => [item.trashReason, item.barcodes.filter(Boolean).map((one: any) => one.code)]);
const UNTOUCHED = [[5, 3, 2], [5, 3, 2]];
/** ធ្វើអ្វីមួយក្រោយការសម្អាត «កាន់» barcode រួច តែមុនយកចេញ (ពេលវាអានកន្លែងធុងសំរាម)។ */
const beforeMove = (act: () => void) => { let done = false; server.onRead = (path) => { if (!done && path.startsWith(TRASH + '/')) { done = true; act(); } }; };
const change = (more: (item: any) => object) => () => { const item = server.at(HISTORY); server.put(HISTORY, { ...item, ...more(item) }); };

beforeEach(() => { capture = server.start(); });
afterEach(() => server.stop());

describe('យកចេញពេលគ្មានអ្វីប្តូរ', () => {
    it('យករួចលើស ២ ម៉ោង ➜ ចេញតែ barcode នោះ លុយនៅដដែល', async () => {
        seed(rowOf([closed('A'), barcode('B')]));
        await claimAndCleanupItem('row1', 'close');
        expect([left(), bin(), books(), readCleanupJournal()]).toEqual([['B'], [['pickup', ['A']]], UNTOUCHED, []]);
        expect(server.at(HISTORY)).toMatchObject({ cod: 2, dod: 1, count: 1, barcode: 'B' });
    });

    it('ទុកលើស ៧ ថ្ងៃ ➜ ចេញតែ barcode បើក ហើយដកលុយម្តង', async () => {
        seed(rowOf([closed('A'), barcode('B')]));
        await claimAndCleanupItem('row1', 'abandon');
        expect([left(), bin(), books(), readCleanupJournal()]).toEqual([['A'], [['returned', ['B']]], [[3, 2, 1], [3, 2, 1]], []]);
        await claimAndCleanupItem('row1', 'abandon');
        expect(books()).toEqual([[3, 2, 1], [3, 2, 1]]);
    });

    it('barcode ដែលត្រូវរង់ចាំ ឬមិនក្នុងបញ្ជីត្រឡប់ ➜ នៅដដែល', async () => {
        seed(rowOf([barcode('A'), barcode('B')]));
        await claimAndCleanupItem('row1', 'abandon', { hold: ['A', 'B'] });
        await claimAndCleanupItem('row1', 'abandon', { codes: ['Z'] });
        expect([left(), bin()]).toEqual([['A', 'B'], []]);
        await claimAndCleanupItem('row1', 'abandon', { codes: ['A'], returnedAt: new Map([['A', NOW - HOUR]]) });
        expect([left(), bin()]).toEqual([['B'], [['returned', ['A']]]]);
    });
});

describe('អ្វីមួយប្តូរមុនយកចេញ', () => {
    it.each<[string, () => void]>([
        ['អ្នកផ្សេងកំពុងលុបជួរ', change(() => ({ clearClaim: 'x' }))],
        ['អ្នកផ្សេងកំពុងស្តារជួរ', change(() => ({ restoreClaimId: 'x' }))],
        ['តម្លៃប្តូរ', change((item) => ({ barcodes: item.barcodes.map((one: any) => ({ ...one, cod: 7 })) }))],
        ['barcode ត្រូវបិទ', change((item) => ({ barcodes: item.barcodes.map((one: any) => ({ ...one, isClosed: true, closedAt: NOW })) }))],
        ['barcode ថ្មីចូល', change((item) => ({ barcodes: [...item.barcodes, barcode('C')] }))],
        ['ម៉ោង Server លែងប្រាកដ', () => resetServerClock()],
        ['ធុងសំរាមអានមិនបាន', () => server.unreadable.add(TRASH + '/')],
        ['ធុងសំរាមមានច្បាប់ចម្លងដដែលរួច', () => server.put(TRASH + '/row1', rowOf([barcode('A')], { deletedAt: NOW, trashReason: 'delete' }))]
    ])('%s ➜ barcode នៅដដែល លុយនៅដដែល', async (_title, act) => {
        seed(rowOf([barcode('A'), barcode('B')]));
        if (_title.startsWith('ធុងសំរាមមាន')) act(); else beforeMove(act);
        await claimAndCleanupItem('row1', 'abandon');
        expect(left()).toEqual(expect.arrayContaining(['A', 'B']));
        expect(books()).toEqual(UNTOUCHED);
        expect(bin().filter(([reason]) => reason === 'returned')).toEqual([]);
    });

    it('របៀប ZTO ប្តូរពេលកំពុងយកចេញ ➜ បោះបង់ជុំនេះ', async () => {
        seed(rowOf([closed('A'), barcode('B')]));
        beforeMove(() => appLocalStore!.setItem('zoew_lookup_api_config', JSON.stringify({ enabled: true, url: 'https://app.example/.netlify/functions/zto-order-detail' })));
        await claimAndCleanupItem('row1', 'close');
        expect([left(), bin(), books()]).toEqual([['A', 'B'], [], UNTOUCHED]);
    });

    it('ប្តូរគណនីក្នុង transaction ➜ ឈប់ ហើយរាយការណ៍ដោយគ្មានលេខទូរស័ព្ទ ឬ barcode', async () => {
        seed(rowOf([barcode('A'), barcode('B')]));
        const run = server.sdk.runTransaction;
        firebaseState.fb = { ...server.sdk, runTransaction: (ref: any, updater: any) => {
            if (ref.path === HISTORY && server.at(HISTORY).barcodes[0].trashClaim && readCleanupJournal().length) firebaseState.authGeneration = 2;
            return run(ref, updater);
        } } as any;
        await claimAndCleanupItem('row1', 'abandon');
        expect([left(), bin(), books()]).toEqual([['A', 'B'], [], UNTOUCHED]);
        const told = capture.mock.calls.map(([error, info]) => [error.message, info]);
        expect(told).toEqual([['Cleanup stopped after a database switch', { zone: 'money', context: 'claimAndCleanupItem session switch claim', itemId: 'row1', reason: 'abandon' }]]);
    });

    it('អ្នកផ្សេងកាន់ barcode ➜ មិនយក · ជួរបាត់ ➜ គ្មានអ្វីធ្វើ', async () => {
        const held = { trashClaim: 'tc_' + NOW.toString(36) + '_otherphone', trashClaimAt: NOW - 1000 };
        seed(rowOf([barcode('A', held), barcode('B', held)]));
        await claimAndCleanupItem('row1', 'abandon');
        expect([left(), books()]).toEqual([['A', 'B'], UNTOUCHED]);
        server.put(HISTORY, null);
        await claimAndCleanupItem('row1', 'abandon');
        expect([server.at(HISTORY), bin(), books(), readCleanupJournal()]).toEqual([null, [], UNTOUCHED, []]);
    });

    it('Server បដិសេធធុងសំរាមក្រោយជួរចេញ ➜ barcode មិនបាត់ ៖ ត្រឡប់ចូលប្រវត្តិ ឬនៅក្នុងកំណត់ត្រាស្តារ', async () => {
        seed(rowOf([barcode('A'), barcode('B')]));
        server.denied.add(TRASH + '/');
        vi.useRealTimers();
        await claimAndCleanupItem('row1', 'abandon');
        const kept = new Set([...left(), ...readCleanupJournal().flatMap((entry) => (entry.trashItem.barcodes || []).map((one: any) => one.code))]);
        expect([...kept].sort()).toEqual(['A', 'B']);
        expect(books()).toEqual(UNTOUCHED);
    });
});
