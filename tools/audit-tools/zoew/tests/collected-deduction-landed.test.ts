// Remove and the 8-day rule write the trash copy with `isDeducted: false`, deduct the ledger as a keyed event (the daily record
// gains `ded/<trashId>` with `at` = the copy's `deletedAt`) and only then flip the copy's flag. Between the two, every device
// that reads the ledger already sees the lower day while the copy still counts as uncollected ➜ «ចំណូល (យករួច)» = ledger − open
// subtracted that money twice. The landed receipt of the copy's own lifecycle decides: its barcodes no longer count as open.
import { beforeEach, describe, expect, it } from 'vitest';
import { dataState } from '../../../../ZoeW/src/core/state';
import { collectedValueOf, uncollectedValueByDate } from '../../../../ZoeW/src/features/export';

const DAY = '2026-10-20';
const AT = 1792800000000;
const bc = (code: string, cod: number, extra: any = {}) => ({ code, cod, dod: 0, isClosed: false, isDeducted: false, ...extra });

function setup(ded: any, reason = 'remove', deletedAt = AT) {
    dataState.scanHistory = [{ id: 'row1', scanDate: DAY, phone: '012', barcodes: [bc('OPEN', 5)] }] as any;
    dataState.deletedItems = [{ id: 'trash1', scanDate: DAY, phone: '012', trashReason: reason, isFromDeletion: false, deletedAt,
        barcodes: [bc('GONE', 10)] }] as any;
    dataState.dailyRevenueData = { [DAY]: { codDollar: 15, dodDollar: 0, totalCount: 2, ...(ded ? { ded: { trash1: ded } } : {}) } } as any;
}

beforeEach(() => { dataState.scanHistory = []; dataState.deletedItems = []; dataState.dailyRevenueData = {}; });

describe('ការដកលុយបានចុះលើ ledger តែទង់ក្នុងធុងសំរាមមិនទាន់ប្តូរ', () => {
    for (const reason of ['remove', 'returned']) {
        it(reason + ' ៖ receipt នៃជីវិតដដែល ➜ barcode មិនរាប់ថាមិនទាន់យក ហើយចំណូលយករួចមិនដកស្ទួន', () => {
            setup({ at: AT, cod: 10, dod: 0, count: 1 }, reason);
            dataState.dailyRevenueData[DAY].codDollar = 5;
            dataState.dailyRevenueData[DAY].totalCount = 1;
            const open = uncollectedValueByDate()[DAY];
            expect(open).toEqual({ cod: 5, dod: 0 });
            expect(collectedValueOf(5, 0, open)).toEqual({ cod: 0, dod: 0, total: 0 });
        });
    }

    it('control ៖ គ្មាន receipt (ការដកមិនទាន់ចុះ) ➜ copy នៅរាប់', () => {
        setup(null);
        expect(uncollectedValueByDate()[DAY]).toEqual({ cod: 15, dod: 0 });
    });

    it('control ៖ receipt នៃជីវិតមុន (at ខុស deletedAt) ➜ copy នៅរាប់', () => {
        setup({ at: AT - 1000, cod: 10, dod: 0, count: 1 });
        expect(uncollectedValueByDate()[DAY]).toEqual({ cod: 15, dod: 0 });
    });

    it('control ៖ receipt ដែលស្តារបូកត្រឡប់រួច (back) ➜ copy នៅរាប់', () => {
        setup({ at: AT, cod: 10, dod: 0, count: 1, back: true });
        expect(uncollectedValueByDate()[DAY]).toEqual({ cod: 15, dod: 0 });
    });

    it('control ៖ history copy ដែលមិនមែនធុងសំរាម មិនប៉ះពាល់ដោយ receipt ឈ្មោះដូចគ្នា', () => {
        setup({ at: AT, cod: 10, dod: 0, count: 1 });
        dataState.scanHistory = [{ id: 'trash1', scanDate: DAY, phone: '012', deletedAt: AT, barcodes: [bc('OPEN', 5)] }] as any;
        expect(uncollectedValueByDate()[DAY]).toEqual({ cod: 5, dod: 0 });
    });
});
