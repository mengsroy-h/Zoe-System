/**
 * ⛔ A746 ៖ ការស្តារកញ្ចប់ចូលជួរដែលមានស្រាប់ (លេខទូរស័ព្ទ និងថ្ងៃស្កេនដូចគ្នា) ត្រូវយកប្រភព (`origins`) របស់ Barcode ដែលបញ្ចូលទៅជាមួយ ។
 *    បើបាត់ ➜ កញ្ចប់ចិនក្លាយជា «មិនស្គាល់» ហើយដកនៅ ៧ ថ្ងៃ (មិនមែន ១០) · ក្នុងស្រុកដកនៅ ៧ ថ្ងៃ ➜ លុយដកខុស។
 */
import { describe, expect, it } from 'vitest';
import { restoreMergeInto, restoreRowWithout } from '../../../../ZoeW/src/features/restore';
import { itemStoredOrigin } from '../../../../ZoeW/src/domain/origin-hold';

const CHINA = 'ZTO ឃ្លាំងក្វាងចូវអន្តរជាតិ';
const DOMESTIC = 'ZTO ភ្នំពេញ PP-01';

describe('A746 ៖ ស្តារចូលជួរមានស្រាប់ រក្សាប្រភព', () => {
    it('Barcode ថ្មីយកប្រភពមកជាមួយ · ប្រភពរបស់ជួរគោលនៅដដែល · លុយគណនាពី Barcode', () => {
        const target: any = { id: 't', phone: '012', scanDate: '2026-12-10', isClosed: false, barcodes: [{ code: 'PP0000000001', cod: 2, dod: 0, isClosed: false }], origins: { PP0000000001: DOMESTIC } };
        const restored: any = { id: 'r', phone: '012', scanDate: '2026-12-10', barcodes: [{ code: 'cn0000000001', cod: 3, dod: 0, isClosed: false, restoredAt: 5 }], origins: { CN0000000001: CHINA } };
        const out = restoreMergeInto(target, restored, 'r', ['cn0000000001'], true);
        expect(out.barcodes.map((b: any) => b.code)).toEqual(['PP0000000001', 'cn0000000001']);
        expect(itemStoredOrigin(out, 'cn0000000001')).toBe(CHINA);
        expect(itemStoredOrigin(out, 'PP0000000001')).toBe(DOMESTIC);
        expect(out.count).toBe(2);
    });
    it('insertMissing = false ➜ មិនបញ្ចូល Barcode និងមិនបន្ថែមប្រភព', () => {
        const target: any = { id: 't', phone: '012', scanDate: '2026-12-10', isClosed: false, barcodes: [] };
        const restored: any = { id: 'r', barcodes: [{ code: 'CN0000000002', cod: 1, dod: 0, isClosed: false }], origins: { CN0000000002: CHINA } };
        const out = restoreMergeInto(target, restored, 'r', [], false);
        expect(out.barcodes).toEqual([]);
        expect(out.origins).toBeUndefined();
    });
});

describe('បោះបង់ការស្តារ ៖ ជួរគោលនៅសល់តែ Barcode ដើមរបស់វា', () => {
    const row = (...own: any[]) => ({ id: 't', phone: '012345678', scanDate: '2026-12-10', count: own.length + 1, barcode: 'NEW1', isClosed: true, closedAt: 900, cod: 99, dod: 99, price: 99,
        restoreClaimId: 'r', restoreClaimToken: 'token', restoreAddedCodes: ['NEW1'], barcodes: [{ code: 'NEW1', cod: 5, dod: 0, isClosed: true, closedAt: 900 }, ...own] });
    const undo = (item: any) => restoreRowWithout(item, (barcode: any) => barcode.code === 'NEW1');

    it('សល់បិទទាំងអស់ ➜ នៅបិទ · ម៉ោងបិទ = Barcode ដើមដែលបិទក្រោយគេ · ចំនួន និងប្រាក់គណនាវិញ · សញ្ញាស្តាររលុប', () => {
        const source = row({ code: 'A', cod: 2, dod: 1, isClosed: true, closedAt: 300 }, { code: 'B', cod: 1, dod: 0, isClosed: true, closedAt: 500 }, { code: 'C', cod: 0, dod: 0, isClosed: true, closedAt: '700' });
        const out: any = undo(source);
        expect(out).toMatchObject({ count: 3, barcode: 'A', isClosed: true, closedAt: 500, cod: 3, dod: 1 });
        expect(['restoreClaimId', 'restoreClaimToken', 'restoreAddedCodes'].filter((key) => key in out)).toEqual([]);
        expect(source.barcodes).toHaveLength(4);
    });
    it('សល់ Barcode បើកមួយ ➜ ជួរបើក ហើយគ្មានម៉ោងបិទ', () => {
        const out: any = undo(row({ code: 'A', cod: 2, dod: 1, isClosed: true, closedAt: 300 }, { code: 'B', cod: 1, dod: 0, isClosed: false }));
        expect([out.isClosed, 'closedAt' in out, out.count]).toEqual([false, false, 2]);
    });
    it('Barcode ដើមគ្មានម៉ោងបិទ ➜ ម៉ោងបិទរបស់ជួរនៅដដែល · គ្មាន Barcode សល់ ➜ null', () => {
        expect((undo(row({ code: 'A', cod: 2, dod: 1, isClosed: true })) as any).closedAt).toBe(900);
        expect(undo(row())).toBeNull();
    });
});
