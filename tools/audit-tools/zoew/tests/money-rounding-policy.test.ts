// @vitest-environment node
/**
 * A1097 · គោលការណ៍បង្គត់ប្រាក់តែមួយ ៖ សេនជិតបំផុត · ពាក់កណ្តាលសេនឡើងឆ្ងាយពីសូន្យ តាម **លេខទសភាគដែលសរសេរ**
 * (មិនមែនតាម float គុណ 100)។ ដូច `round(numeric, 2)` របស់ PostgreSQL ➜ App និង Supabase បង្គត់ដូចគ្នា។
 *
 * មុនការកែ ៖ `Math.round(1.005 * 100) / 100` = 1 (1.005 * 100 = 100.49999999999999) ➜ Excel/CSV «1.005» ចូលជា $1.00។
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { moneyCents, roundMoney } from '../../../../ZoeW/src/core/money';
import { sheetImportStrictMoney } from '../../../../ZoeW/src/features/sheet-import-validation';
import { lookupMoneyOf } from '../../../../ZoeW/src/domain/parcel-number';
import { statsMoney } from '../../../../ZoeW/src/domain/ledger';

const HALF_CENTS: Array<[number, number]> = [[1.005, 1.01], [1.015, 1.02], [2.675, 2.68], [10.075, 10.08], [0.1 + 0.2, 0.3], [0.285, 0.29], [1.115, 1.12],
    [8.345, 8.35], [0.005, 0.01], [0.0049, 0], [0.004999999, 0], [99999.995, 100000], [1.0049999, 1], [35.855, 35.86], [4.35, 4.35], [1.1, 1.1], [0, 0], [1e-7, 0]];

/** យោង ៖ អានអក្សរទសភាគដោយ BigInt ➜ គ្មាន float ក្នុងការគណនា */
function decimalReference(text: string): number {
    const [whole, fraction = ''] = text.split('.');
    const thousandths = BigInt(whole + (fraction + '000').slice(0, 3));
    return Number((thousandths + 5n) / 10n) / 100;
}

/** លំដាប់លេខចៃដន្យដដែលរាល់ការរត់ */
function* seeded(count: number, seed = 20261231) {
    let state = seed;
    for (let i = 0; i < count; i++) { state = (state * 1103515245 + 12345) % 2147483648; yield state; }
}

describe('⛔ ពាក់កណ្តាលសេនឡើង', () => {
    it.each(HALF_CENTS)('%s ➜ %s · អវិជ្ជមានឆ្លុះគ្នា', (value, expected) => {
        expect(roundMoney(value)).toBe(expected);
        expect(moneyCents(value)).toBe(Math.round(expected * 100));
        expect(roundMoney(-value)).toBe(expected === 0 ? 0 : -expected);
    });

    it('លេខ ៣ ខ្ទង់ចៃដន្យ ២០ ០០០ ៖ ដូចការគណនាទសភាគពិត', () => {
        const wrong: string[] = [];
        for (const n of seeded(20000)) {
            const text = Math.floor(n % 100000000 / 1000) + '.' + String(n % 1000).padStart(3, '0');
            if (roundMoney(Number(text)) !== decimalReference(text)) wrong.push(text);
        }
        expect(wrong).toEqual([]);
    });

    it('សេនគត់ ៖ បង្គត់ហើយនៅដដែល · ផលបូក និងផលដកនៃសេនគត់ ដូចការបូកជាចំនួនគត់', () => {
        let wrong = 0, total = 0, cents = 0;
        for (const n of seeded(20000)) {
            const amount = n % 10000000;
            if (roundMoney(amount / 100) !== amount / 100 || moneyCents(amount / 100) !== amount) wrong++;
            const sign = n % 3 ? 1 : -1;
            total = roundMoney(total + sign * (amount / 100));
            cents += sign * amount;
            if (total !== cents / 100) wrong++;
        }
        expect(wrong).toBe(0);
    });

    it('លេខធំ និងតម្លៃដែលមិនមែនលេខ ៖ មិនក្លាយជាសូន្យស្ងាត់ៗ', () => {
        expect(moneyCents(268435456.01)).toBe(26843545601);
        expect(moneyCents(90071992547409)).toBe(9007199254740900);
        expect([NaN, Infinity, -Infinity].map(roundMoney)).toEqual([NaN, Infinity, -Infinity]);
        expect(Object.is(roundMoney(-0.001), 0) && Object.is(roundMoney(-0), 0), 'គ្មាន -0 ក្នុងតម្លៃរក្សាទុក').toBe(true);
    });
});

describe('ច្រកចូលប្រាក់ប្រើគោលការណ៍ដដែល', () => {
    it.each(HALF_CENTS)('%s ➜ %s ៖ នាំចូលឯកសារ (លេខ និងអក្សរ) · Lookup · ស្ថិតិ', (value, expected) => {
        const text = value < 1e-6 ? value.toFixed(9) : String(value);
        expect(sheetImportStrictMoney(value, '.')).toBe(expected);
        expect(lookupMoneyOf(value)).toBe(expected);
        expect(statsMoney(value)).toBe(expected);
        expect(sheetImportStrictMoney(text, '.')).toBe(expected);
    });

    it.each([['1.005', '.', 1.01], ['1,005', ',', 1.01], ['១.០០៥', '.', 1.01], ['$2.675', '.', 2.68], ['10,075', ',', 10.08], ['1,234.565', '.', 1234.57], ['1.234,565', ',', 1234.57],
        ['-1.005', '.', -1.01], ['1 234,565', ',', 1234.57], ['1.005', '', null], ['1.2.3', '.', null], ['NaN', '.', null], ['Infinity', '.', null], ['1e3', '.', null], ['5៛', '.', null],
        ['999999999999999999', '.', null], [Number.MAX_VALUE, '.', null], [NaN, '.', null], [-Infinity, '.', null]] as Array<[unknown, string, number | null]>)('ឯកសារ «%s» (ទសភាគ «%s») ➜ %s', (value, mark, expected) => {
        expect(sheetImportStrictMoney(value, mark)).toBe(expected);
    });
});

describe('⛔ រូបមន្តតែមួយកន្លែង', () => {
    const SRC = path.resolve(__dirname, '../../../../ZoeW/src');
    /** ឯកសារជាប់សោ (`zto-lock.test.ts`) ៖ កែតែពេលម្ចាស់គម្រោងស្នើផ្ទាល់ */
    const LOCKED = ['features/auto-lookup.ts', 'features/zto-list-sync.ts'];

    it('គ្មាន `Math.round(… * 100)` ថ្មីក្រៅ `core/money.ts`', () => {
        const files = readdirSync(SRC, { recursive: true }).map(String).filter((file) => /\.tsx?$/.test(file)).map((file) => file.replace(/\\/g, '/'));
        expect(files.length).toBeGreaterThan(300);
        const found = files.filter((file) => /Math\.round\([^\n]*\* 100\)/.test(readFileSync(path.join(SRC, file), 'utf8'))).sort();
        expect(found).toEqual(LOCKED);
    });
});
