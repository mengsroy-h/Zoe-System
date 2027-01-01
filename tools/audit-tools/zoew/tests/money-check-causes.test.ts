/**
 * ⛔ `domain/money-check.ts` ជាអ្នកប្រាប់ថា «លុយថ្ងៃណាខុស ហើយខុសដោយសារកញ្ចប់ណា»។ ប្រាប់ខុស ➜ App ជួសជុលលុយខុសកន្លែង។
 *    តេស្តនេះវាស់ការគណនាសុទ្ធ ៖ មូលហេតុ · កំណត់ចំណាំថ្ងៃ (`man_` · `gone_` · `paid_`) · ខែធៀបថ្ងៃ · លេខកញ្ចប់ដែលគ្មានជួរ។
 */
import { describe, expect, it } from 'vitest';
import { type MoneyBook, type MoneyParcel, type MoneyViews, alteredParcels, keptMoneyOf, misplacedParcels, moneyBooks, moneyCauseOf, moneyGapOf, moneyIsZero, moneyLess, moneyOf, monthGapOf } from '../../../../ZoeW/src/domain/money-check';
import { barcodeRegistryKey } from '../../../../ZoeW/src/domain/barcode-key';

const DAY = '2026-09-20', AT = 1758337200000, ZERO = { cod: 0, dod: 0, count: 0 };
const size = (cod: number, dod: number, count: number) => ({ cod, dod, count });
const parcel = (more: Partial<MoneyParcel> = {}): MoneyParcel => ({ code: 'C1', cod: 5, dod: 1, flagged: false, landed: false, ...more });
const bookWith = (...parcels: MoneyParcel[]): MoneyBook => ({ sum: { ...ZERO }, held: false, parcels });
const row = (more: object = {}) => ({ id: 'id_1', phone: '0960001111', scanDate: DAY, createdAt: 1, count: 1, cod: 5, dod: 1, barcodes: [{ code: 'C1', cod: 5, dod: 1, isDeducted: false }], ...more });
const views = (more: object) => ({ days: {}, history: [], trash: [], ...more }) as unknown as MoneyViews;
const note = (cod: number, dod: number, count: number, more: object = {}) => ({ at: AT, cod, dod, count, ...more });

describe('មូលហេតុនៃលុយខុស', () => {
    it.each<[string, [number, number, number], MoneyParcel[], object]>([
        ['ចំនួនត្រូវ តែប្រាក់ខុស ➜ តម្លៃ', [2, 0, 0], [parcel()], { cause: 'price' }],
        ['លើស ១ ត្រូវនឹងកញ្ចប់ដែលដាក់សញ្ញាដករួច ➜ មិនទាន់ដក', [5, 1, 1], [parcel(), parcel({ code: 'C2', flagged: true })], { cause: 'not-deducted', code: 'C2' }],
        ['លើស ១ គ្មានសញ្ញាដក ➜ បូកពីរដង', [5, 1, 1], [parcel()], { cause: 'added-twice', code: 'C1' }],
        ['ខ្វះ ១ កញ្ចប់ដករួច ➜ ដកពីរដង', [-5, -1, -1], [parcel(), parcel({ code: 'C2', flagged: true })], { cause: 'deducted-twice', code: 'C2' }],
        ['ខ្វះ ១ ការដកចុះបញ្ជីរួច ➜ ដកពីរដង', [-5, -1, -1], [parcel({ code: 'C3', landed: true })], { cause: 'deducted-twice', code: 'C3' }],
        ['ខ្វះ ១ កញ្ចប់នៅរាប់ ➜ មិនទាន់បូក', [-5, -1, -1], [parcel()], { cause: 'never-added', code: 'C1' }],
        ['លើស ១ តែការដកចុះបញ្ជីរួច ➜ មិនដឹង', [5, 1, 1], [parcel({ flagged: true, landed: true })], { cause: 'unknown' }],
        ['ខុសលើសពី ១ កញ្ចប់ ➜ មិនទាយ', [10, 2, 2], [parcel(), parcel({ code: 'C2' })], { cause: 'unknown' }],
        ['COD ត្រូវ DOD មិនត្រូវ ➜ មិនទាយ', [5, 2, 1], [parcel()], { cause: 'unknown' }]
    ])('%s', (_title, [cod, dod, count], parcels, want) => { expect(moneyCauseOf(size(cod, dod, count), bookWith(...parcels))).toEqual(want); });

    it('គ្មានទិន្នន័យថ្ងៃនោះ ➜ មិនដឹង', () => { expect(moneyCauseOf(size(5, 1, 1), undefined)).toEqual({ cause: 'unknown' }); });
});

describe('ការបូកដកជាសេន', () => {
    it('0.1 + 0.2 = 0.30 ហើយខុសគ្នាសូន្យពិត', () => {
        const books = moneyBooks(views({ history: [row({ barcodes: [{ code: 'A', cod: 0.1, dod: 0 }, { code: 'B', cod: 0.2, dod: 0 }] })] }));
        expect(books.get(DAY)?.sum).toEqual(size(0.3, 0, 2));
        const gap = moneyGapOf(DAY, { [DAY]: { codDollar: 0.3, dodDollar: 0, totalCount: 2 } }, books);
        expect([gap, moneyIsZero(gap)]).toEqual([ZERO, true]);
    });

    it('ថ្ងៃគ្មានកញ្ចប់ និងគ្មានកំណត់ត្រា ➜ សូន្យ · លុយនៅសល់ ➜ ឃើញទាំងអស់', () => {
        expect(moneyGapOf(DAY, {}, new Map())).toEqual(ZERO);
        expect(moneyGapOf(DAY, { [DAY]: { codDollar: 7, dodDollar: 2, totalCount: 1 } }, new Map())).toEqual(size(7, 2, 1));
        expect(moneyIsZero(size(0, 0, 1))).toBe(false);
        expect(moneyOf(null)).toEqual(ZERO);
        expect(moneyLess(size(1.005, 0, 1), size(0, 0.1, 1))).toEqual(size(1.01, -0.1, 0));
    });

    it('លុយដែលធុងសំរាមនៅកាន់ ➜ រាប់តែ barcode មិនទាន់ដក', () => {
        const item = row({ barcodes: [{ code: 'A', cod: 2.675, dod: 1 }, { code: 'B', cod: 9, dod: 9, isDeducted: true }, null, { code: 'C', cod: 1, dod: 0, isDeducted: false }] });
        expect(keptMoneyOf(item as never)).toEqual(size(3.68, 1, 2));
        expect(keptMoneyOf({ id: 'x' } as never)).toEqual(ZERO);
    });

    it('ខែ = ផលបូកថ្ងៃរបស់ខែនោះ · ថ្ងៃខែផ្សេង និង key មិនមែនថ្ងៃ មិនរាប់', () => {
        const days = { '2026-09-01': { codDollar: 1.1, dodDollar: 0, totalCount: 1 }, '2026-09-02': { codDollar: 2.2, dodDollar: 1, totalCount: 2 }, '2026-10-01': { codDollar: 50, dodDollar: 0, totalCount: 9 }, '2026-09-xx': { codDollar: 99, dodDollar: 0, totalCount: 9 } };
        expect(monthGapOf('2026-09', { '2026-09': { codDollar: 3.3, dodDollar: 1, totalCount: 3 } }, days)).toEqual(ZERO);
        expect(monthGapOf('2026-09', { '2026-09': { codDollar: 3.3, dodDollar: 1, totalCount: 4 } }, days)).toEqual(size(0, 0, 1));
        expect(monthGapOf('2026-09', {}, days)).toEqual(size(-3.3, -1, -3));
    });
});

describe('កំណត់ចំណាំថ្ងៃ', () => {
    const books = (ded: Record<string, unknown>, more: object = {}) => moneyBooks(views({ days: { [DAY]: { codDollar: 0, dodDollar: 0, totalCount: 0, ded } }, ...more })).get(DAY);
    const cases: [string, Record<string, unknown>, object, object, boolean][] = [
        ['កែដោយដៃ បន្ថែម ➜ បូក', { man_x_b: note(4, 0, 2, { back: true }) }, {}, size(4, 0, 2), false],
        ['កែដោយដៃ ដក ➜ ដក', { man_x_d: note(3, 1, 1) }, {}, size(-3, -1, -1), false],
        ['លុបអចិន្ត្រៃយ៍មានប្រាក់កត់ទុក ➜ បូកទាំង ២ កំណត់ចំណាំ', { gone_t: note(0, 0, 1), paid_t: note(5, 1, 0) }, {}, size(5, 1, 1), false],
        ['លុបអចិន្ត្រៃយ៍គ្មានប្រាក់កត់ទុក ➜ រង់ចាំ', { gone_t: note(0, 0, 1) }, {}, size(0, 0, 1), true],
        ['ជួរដែលលុប បានដកលុយរួច ➜ មិនរាប់', { gone_t: note(0, 0, 1), paid_t: note(5, 1, 0), t: note(5, 1, 1) }, {}, ZERO, false],
        ['ដករួច តែស្តារវិញ ➜ រាប់ម្តងទៀត', { gone_t: note(0, 0, 1), paid_t: note(5, 1, 0), t: note(5, 1, 1, { back: true }) }, {}, size(5, 1, 1), false],
        ['កំណត់ចំណាំខូច ➜ មិនយកមករាប់', { man_x_b: { at: 0, cod: 9, dod: 9, count: 9 }, gone_t: null }, {}, ZERO, false],
        ['ជួរនៅក្នុងធុងសំរាមនៅឡើយ ➜ រាប់តាមជួរ មិនតាមកំណត់ចំណាំ', { gone_id_1: note(0, 0, 1), paid_id_1: note(5, 1, 0) }, { trash: [row({ trashReason: 'delete', deletedAt: AT })] }, size(5, 1, 1), false]
    ];
    it.each(cases)('%s', (_title, ded, more, sum, held) => {
        const book = books(ded, more);
        expect([book?.sum, book?.held]).toEqual([sum, held]);
    });

    it('ជួរទទេ (null) ក្នុងបញ្ជី ឬធុងសំរាម ➜ មិនគាំង', () => {
        expect(moneyBooks(views({ history: [null], trash: [null] })).size).toBe(0);
    });
});

describe('លេខកញ្ចប់ធៀបជួរ', () => {
    const key = (code: string) => barcodeRegistryKey(code), birthDay = (birth: number) => birth === 7 ? DAY : '2026-09-19';
    it('លេខគ្មានជួរនៅថ្ងៃនោះ ➜ បាត់ · គ្មានម៉ោងកើត ➜ មិនស្គាល់ថ្ងៃ · លេខមានពីរច្បាប់ ➜ ស្ទួន', () => {
        const keys = { [key('LOST')]: { birth: 7 }, [key('OTHER')]: { birth: 8 }, [key('OLD')]: true, [key('C1')]: { birth: 7 }, [key('FREE')]: null };
        const found = misplacedParcels(keys, views({ history: [row()], trash: [row({ id: 'id_2' }), row({ id: 'id_3', scanDate: '2026-09-19', barcodes: [{ code: 'X' }, { code: '' }] })] }), birthDay, DAY);
        expect(found).toEqual({ lost: [key('LOST')], undated: [key('OLD')], moved: [], twice: ['C1'] });
    });

    it('ថ្ងៃកើតក្នុង registry មិនត្រូវនឹងថ្ងៃរបស់ជួរ ➜ ផ្លាស់ថ្ងៃ (ទាំងចេញ និងចូលថ្ងៃនោះ)', () => {
        const keys = { [key('C1')]: { birth: 8 }, [key('GONE')]: { birth: 7 }, [key('SAME')]: { birth: 7 }, [key('FAR')]: { birth: 8 } };
        const history = [row(), row({ id: 'id_4', barcodes: [{ code: 'SAME' }] }), row({ id: 'id_5', scanDate: '2026-09-19', barcodes: [{ code: 'GONE' }, { code: 'FAR' }] })];
        expect(misplacedParcels(keys, views({ history }), birthDay, DAY)).toEqual({ lost: [], undated: [], moved: ['C1', 'GONE'], twice: [] });
    });

    it('គ្មាន registry និងជួរទទេ ➜ គ្មានអ្វីត្រូវប្រាប់', () => {
        for (const keys of [null, undefined, {}]) expect(misplacedParcels(keys, views({ history: [null] }), birthDay, DAY)).toEqual({ lost: [], undated: [], moved: [], twice: [] });
    });
});

describe('តម្លៃកញ្ចប់ធៀបកំណត់ត្រាស្កេន', () => {
    const scan = (code: string, cod: number, dod: number, more: Partial<MoneyParcel> = {}) => ({ parcel: parcel({ code, ...more }), scan: { cod, dod } });
    it.each<[string, Parameters<typeof alteredParcels>, string[]]>([
        ['តម្លៃដូចពេលស្កេន ➜ គ្មាន', [bookWith(), [scan('A', 5, 1)], size(3, 0, 0)], []],
        ['គ្មានកំណត់ត្រាស្កេន ➜ គ្មានការចោទ', [bookWith(), [{ parcel: parcel({ src: 'zto' }), scan: null }], size(3, 0, 0)], []],
        ['ប្រភព ZTO ប្រែតម្លៃ ➜ ឈ្មោះវា ទោះចន្លោះមិនស្មើ', [bookWith(), [scan('A', 8, 1, { src: 'zto' }), scan('B', 6, 1)], size(99, 0, 0)], ['A']],
        ['បញ្ចូលដោយដៃប្រែតម្លៃ ហើយផលបូកស្មើចន្លោះ ➜ ឈ្មោះទាំងអស់', [bookWith(), [scan('A', 8, 1), scan('B', 5, 2.5)], size(3, 1.5, 0)], ['A', 'B']],
        ['បញ្ចូលដោយដៃប្រែតម្លៃ តែផលបូកមិនស្មើចន្លោះ ➜ គ្មាន', [bookWith(), [scan('A', 8, 1)], size(2, 0, 0)], []],
        ['ខុសក្រោមកន្លះសេន ➜ មិនមែនការប្រែ', [bookWith(), [scan('A', 5.004, 1, { src: 'zto' })], size(3, 0, 0)], []],
        ['ជួរក្នុងបញ្ជីមានសញ្ញាដករួច ➜ ឈ្មោះវា · ច្បាប់ក្នុងធុងសំរាម មិនរាប់', [bookWith(parcel({ code: 'H', flagged: true }), parcel({ code: 'T', flagged: true, trashId: 't1' })), [], size(3, 0, 0)], ['H']],
        ['លេខដដែលជាប់ទាំងពីរមូលហេតុ ➜ ម្តងគត់', [bookWith(parcel({ code: 'A', flagged: true })), [scan('A', 8, 1, { src: 'zto' })], size(3, 0, 0)], ['A']],
        ['គ្មានសៀវភៅថ្ងៃ ➜ មិនគាំង', [undefined, [], size(0, 0, 0)], []],
    ])('%s', (_name, args, expected) => { expect(alteredParcels(...args)).toEqual(expected); });
});
