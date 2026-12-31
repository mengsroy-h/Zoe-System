/**
 * ⛔ អ្នកយាមចំនួនកញ្ចប់ត្រូវដកចេញនូវអ្វីដែលមានហេតុផលកត់ទុក (កែដោយដៃ · លុបអចិន្ត្រៃយ៍) មុនប្រាប់ថា «មិនត្រូវគ្នា»
 *    ហើយមិនត្រូវអភ័យលើសពីអ្វីដែលកំណត់ចំណាំបញ្ជាក់។ ទិន្នន័យខូច ➜ មិនគាំង ហើយមិនបង្កើតការព្រមានក្លែង។
 */
import { describe, expect, it } from 'vitest';
import { findPackageCountGaps, keptUnpickedOf } from '../../../../ZoeW/src/domain/package-count-guard';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';

const DAY = '2026-12-05', NOON = Date.parse(DAY + 'T05:00:00Z'), LATER = Date.parse('2026-12-07T05:00:00Z');
const note = (count: number, more: object = {}) => ({ at: NOON, cod: 0, dod: 0, count, ...more });
const gapsOf = (day: object | undefined, more: object = {}) => findPackageCountGaps({ dailyRevenue: { [DAY]: day }, dailyPickup: {}, history: [], trash: [], sinceDay: '2026-11-13', ...more } as never).map((gap) => gap.gap);

describe('កំណត់ចំណាំថ្ងៃ ➜ ចំនួនដែលមានហេតុផល', () => {
    it.each<[string, number, Record<string, unknown>, number[]]>([
        ['កែដោយដៃ +2', 2, { man_a_b: note(2, { back: true }) }, []],
        ['កែដោយដៃ −1 (ស្កេនពិត 0)', -1, { man_a_d: note(1) }, []],
        ['លុបអចិន្ត្រៃយ៍ ១ មិនទាន់យក', 1, { gone_t: note(1) }, []],
        ['លុបអចិន្ត្រៃយ៍ ដែលបានដករួច ➜ មិនអភ័យពីរដង', 1, { gone_t: note(1), t: note(1) }, [1]],
        ['ដករួច រួចស្តារវិញ ➜ អភ័យតាមកំណត់ចំណាំ', 1, { gone_t: note(1), t: note(1, { back: true }) }, []],
        ['ដកលើសចំនួនកត់ទុក ➜ មិនក្លាយជាលេខអវិជ្ជមាន', 0, { gone_t: note(1), t: note(5) }, []],
        ['កំណត់ចំណាំខូច ➜ មិនអភ័យ', 1, { man_a_b: { at: 0, count: 1, back: true }, gone_t: null }, [1]]
    ])('%s', (_title, totalCount, ded, want) => { expect(gapsOf({ totalCount, ded })).toEqual(want); });

    it('ជួរនៅក្នុងធុងសំរាម ➜ កំណត់ចំណាំ `gone_` របស់វាមិនរាប់', () => {
        const trash = [{ id: 't', scanDate: DAY, trashReason: 'delete', barcodes: [{ code: 'A' }] }, null];
        expect(gapsOf({ totalCount: 1, ded: { gone_t: note(1) } }, { trash })).toEqual([]);
    });
});

describe('លេខដែលស្កេនម្តងទៀតក្រោយលុបអចិន្ត្រៃយ៍', () => {
    const day = (at: number) => ({ totalCount: 2, ded: { paid_t: note(1, { at }) } });
    const picked = (...codes: string[]) => ({ dailyPickup: { [DAY]: { packagesPickedUp: codes.length, pickedUpBarcodes: Object.fromEntries(codes.map((code) => [barcodeRegistryKey(code), 'p'])) } } });
    const again = { history: [{ id: 'h', scanDate: DAY, barcodes: [{ code: 'A', isClosed: true }] }] };
    it('លុបក្នុងថ្ងៃស្កេន ហើយ key ទី ១ បាត់ ➜ អភ័យ ១', () => { expect(gapsOf(day(NOON), { ...again, ...picked('A') })).toEqual([]); });
    it('លុបនៅថ្ងៃក្រោយ ➜ មិនអភ័យ', () => { expect(gapsOf(day(LATER), { ...again, ...picked('A') })).toEqual([1]); });
    it('key របស់ជីវិតទី ១ នៅសល់ ➜ មិនអភ័យ', () => { expect(gapsOf({ ...day(NOON), totalCount: 3 }, { ...again, ...picked('A', 'B') })).toEqual([1]); });
    it('គ្មានកំណត់ត្រាយក ➜ អភ័យតែចំនួនដែលលុប', () => { expect(gapsOf(day(NOON))).toEqual([1]); });
});

describe('ទិន្នន័យចាស់ ឬខូច', () => {
    it('ជួរគ្មាន barcode ប្រើ `count` · ចំនួនអវិជ្ជមាន ឬមិនមែនលេខ ➜ 0', () => {
        expect(keptUnpickedOf({ id: 'a', count: 3 } as never)).toBe(3);
        for (const count of [-2, 'abc', null, undefined, NaN]) expect(keptUnpickedOf({ id: 'a', count } as never), String(count)).toBe(0);
        expect(keptUnpickedOf({ id: 'a', count: 3, isClosed: true } as never)).toBe(0);
        expect(keptUnpickedOf(null)).toBe(0);
    });

    it('ចំនួនមិនមែនលេខ · ថ្ងៃខុសទម្រង់ · ថ្ងៃក្រៅចន្លោះ ➜ មិនវាស់', () => {
        const look = (dailyRevenue: object, more: object = {}) => findPackageCountGaps({ dailyRevenue, dailyPickup: null, history: null, trash: null, sinceDay: '2026-12-01', ...more } as never);
        expect(look({ [DAY]: { totalCount: 'abc' }, [DAY + 'x']: { totalCount: 4 }, '2026-11-30': { totalCount: 4 }, '2026-12-09': { totalCount: 4 } }, { untilDay: '2026-12-08' })).toEqual([]);
        expect(findPackageCountGaps({ dailyRevenue: null, dailyPickup: null, history: null, trash: null, sinceDay: '2026-12-01' })).toEqual([]);
    });

    it('ចំនួនយកខូច ➜ រាប់ជា 0 · ថ្ងៃដែល Reset រួច ➜ មិនវាស់', () => {
        expect(gapsOf({ totalCount: 1 }, { dailyPickup: { [DAY]: { packagesPickedUp: 'abc' } } })).toEqual([1]);
        expect(gapsOf({ totalCount: 1 }, { dailyPickup: { [DAY]: { packagesPickedUp: 0, pickupResetEpoch: 1 } } })).toEqual([]);
        expect(gapsOf({ totalCount: 1 }, { dailyPickup: { [DAY]: { packagesPickedUp: 0, pickupResetEpoch: 0 } } })).toEqual([1]);
    });
});
