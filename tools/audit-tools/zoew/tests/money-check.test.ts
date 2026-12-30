/**
 * ⛔ ថ្ងៃដែលនៅមានការងារមិនទាន់ចប់ ➜ `moneyBooks()` ដាក់ `held` ➜ App មិនជួសជុលលុយថ្ងៃនោះ (`features/money-self-heal.ts`)។
 *    បើភ្លេចមួយ ៖ App ជួសជុល រួចទូរស័ព្ទដែលធ្វើការងារនោះបន្តចប់ ➜ លុយបូក ឬដកពីរដង។
 */
import { describe, expect, it } from 'vitest';
import { type MoneyViews, moneyBooks, moneyGapOf } from '../../../../ZoeW/src/domain/money-check';

const DAY = '2026-09-20', AT = 1758337200000;
const row = (more: object = {}, barcode: object = {}) => ({ id: 'id_1', phone: '0960001111', scanDate: DAY, time: '08:00:00', createdAt: 1, count: 1, cod: 5, dod: 1,
    barcodes: [{ code: 'C1', cod: 5, dod: 1, isDeducted: false, ...barcode }], ...more });
const price = { token: 'price_' + 'a'.repeat(32), actorUid: 'u9', code: 'C1', slot: '0', birth: 1, rowBirth: 1, scanDate: DAY, priorCod: 5, priorDod: 1, wantCod: 9, wantDod: 1 };
const day = (ded: Record<string, unknown> = {}) => ({ [DAY]: { codDollar: 5, dodDollar: 1, totalCount: 1, ded } });
const booksOf = (views: object) => moneyBooks({ days: day(), history: [], trash: [], ...views } as unknown as MoneyViews);
const claim = { token: 'x', claimedAt: AT, targetId: 'id_1' };

describe('ថ្ងៃមានការងារមិនទាន់ចប់ ➜ App មិនជួសជុលលុយ', () => {
    it.each<[string, object]>([
        ['«លុបទាំងអស់» កំពុងកាន់ជួរ', { history: [row({ clearClaim: { token: 'x', claimedAt: AT, deletedAt: AT, trashGeneration: 1 } })] }],
        ['ការស្តារនៅពាក់កណ្តាល (ក្នុងបញ្ជី)', { history: [row({ restoreClaimId: 'id_1', restoreClaimToken: 'x' })] }],
        ['ការស្តារនៅពាក់កណ្តាល (ក្នុងធុងសំរាម)', { trash: [row({ trashReason: 'delete', deletedAt: AT, restoreClaim: claim })] }],
        ['ការស្កេនមិនទាន់ចប់', { history: [row({ scanPending: { token: 'x' } })] }],
        ['ការកែតម្លៃមិនទាន់ចប់', { history: [row({ pricePending: { ...price, phase: 'history' } })] }],
        ['ដកចេញ តែលុយមិនទាន់ដក', { trash: [row({ trashReason: 'remove', deletedAt: AT })] }],
        ['ZTO ត្រឡប់ តែលុយមិនទាន់ដក', { trash: [row({ trashReason: 'returned', deletedAt: AT })] }],
        ['លុបជាអចិន្ត្រៃយ៍ តែគ្មានកំណត់ចំណាំលុយ', { days: day({ gone_id_9: { at: AT, cod: 0, dod: 0, count: 1 } }) }],
        ['ជួរគ្មាន barcode', { history: [row({ barcodes: [] })] }],
        ['barcode គ្មានលេខ', { history: [row({}, { code: '' })] }]
    ])('%s', (_title, views) => { expect(booksOf(views).get(DAY)?.held).toBe(true); });

    it('ជួរគ្មានថ្ងៃ ➜ គ្រប់ថ្ងៃរង់ចាំ', () => { expect(booksOf({ history: [row({ scanDate: '' })] }).get('*')?.held).toBe(true); });
});

describe('ការងារចប់អស់ ➜ លុយដែលកញ្ចប់បញ្ជាក់', () => {
    it.each<[string, object]>([
        ['ក្នុងបញ្ជី', { history: [row()] }],
        ['លុប (លុយនៅ)', { trash: [row({ trashReason: 'delete', deletedAt: AT })] }],
        ['កែតម្លៃចប់', { history: [row({ pricePending: { ...price, phase: 'settled', outcome: 'committed' } })] }],
        ['លុបជាអចិន្ត្រៃយ៍មានកំណត់ចំណាំ', { days: day({ gone_id_9: { at: AT, cod: 0, dod: 0, count: 1 }, paid_id_9: { at: AT, cod: 5, dod: 1, count: 0 } }) }]
    ])('%s ➜ ស្មើលុយថ្ងៃ', (_title, views) => {
        const books = booksOf(views);
        expect([books.get(DAY)?.held, moneyGapOf(DAY, day(), books)]).toEqual([false, { cod: 0, dod: 0, count: 0 }]);
    });

    it.each<[string, object]>([
        ['ដកចេញ លុយដករួច', { trash: [row({ trashReason: 'remove', deletedAt: AT }, { isDeducted: true })] }],
        ['ដកចេញ លុយដករួច តែសញ្ញាមិនទាន់ដាក់', { trash: [row({ trashReason: 'remove', deletedAt: AT })], days: day({ id_1: { at: AT, cod: 5, dod: 1, count: 1 } }) }]
    ])('%s ➜ មិនរាប់ម្តងទៀត', (_title, views) => {
        const books = booksOf(views);
        expect([books.get(DAY)?.held, books.get(DAY)?.sum]).toEqual([false, { cod: 0, dod: 0, count: 0 }]);
    });
});
