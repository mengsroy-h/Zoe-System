// ZTO return removal (core-table row «ZTO returned ➜ trash «ត្រឡប់»») counts a `-710` scan made **at or after** the barcode
// entered ZoeW (`createdAt`, else the row's) or was restored (`restoredAt`). Mutation testing showed every guard green when `>=`
// became `>`: a return stamped in the same second as the barcode's entry or restore would stay open and never be deducted.
// The boundary is measured through the real target selection (`ztoReturnedTargets()`), not a copy of the comparison.
import { describe, expect, it } from 'vitest';
import { ztoScanStampMillis } from '../../../../ZoeW/src/core/timezone';
import { barcodeReturnCounts } from '../../../../ZoeW/src/domain/barcode';
import { ztoReturnedTargets } from '../../../../ZoeW/src/features/zto-returned';

const STAMP = '2026-10-20 10:00:00';
const AT = ztoScanStampMillis(STAMP);
const HOUR = 3600000;
const returned = [{ barcode: 'ZT000000000001', at: STAMP }];
const row = (barcode: any, rowCreatedAt = AT - HOUR) => [{ id: 'row1', phone: '0120000001', createdAt: rowCreatedAt, barcodes: [{ code: 'ZT000000000001', cod: 5, dod: 0, isClosed: false, ...barcode }] }];
const targeted = (data: any) => ztoReturnedTargets(returned, data).map((t: any) => t.codes).flat();

describe('ការស្កេនត្រឡប់ ៖ ព្រំដែន «នៅពេល ឬក្រោយ» ការចូល ឬការស្តារ', () => {
    it('ស្កេនត្រឡប់ក្នុងវិនាទីដដែលនឹងការចូល ZoeW ➜ រាប់', () => {
        expect(Number.isFinite(AT) && AT > 0).toBe(true);
        expect(targeted(row({ createdAt: AT }))).toEqual(['ZT000000000001']);
    });

    it('ស្កេនត្រឡប់មុនការចូល 1ms ➜ មិនរាប់', () => {
        expect(targeted(row({ createdAt: AT + 1 }))).toEqual([]);
    });

    it('ស្កេនត្រឡប់ក្នុងវិនាទីដដែលនឹងការស្តារ ➜ រាប់ · មុនការស្តារ ➜ មិនរាប់', () => {
        expect(targeted(row({ createdAt: AT - HOUR, restoredAt: AT }))).toEqual(['ZT000000000001']);
        expect(targeted(row({ createdAt: AT - HOUR, restoredAt: AT + 1 }))).toEqual([]);
    });

    it('barcode គ្មាន createdAt ➜ ប្រើ createdAt របស់ជួរ (ព្រំដែនដដែល)', () => {
        expect(targeted(row({}, AT))).toEqual(['ZT000000000001']);
        expect(targeted(row({}, AT + 1))).toEqual([]);
    });

    it('barcode បិទរួច ➜ មិនរាប់ ទោះស្កេនត្រឡប់ក្រោយ', () => {
        expect(targeted(row({ createdAt: AT - HOUR, isClosed: true }))).toEqual([]);
    });

    it('ពេលវេលាត្រឡប់មិនត្រឹមត្រូវ ➜ មិនរាប់', () => {
        const b = { code: 'X', isClosed: false, createdAt: 1 };
        expect(barcodeReturnCounts(b, 0, 0)).toBe(false);
        expect(barcodeReturnCounts(b, 0, NaN)).toBe(false);
        expect(barcodeReturnCounts(b, 0, '5' as any)).toBe(false);
        expect(barcodeReturnCounts(null, 0, 5)).toBe(false);
        expect(barcodeReturnCounts(b, 0, 1)).toBe(true);
    });
});
