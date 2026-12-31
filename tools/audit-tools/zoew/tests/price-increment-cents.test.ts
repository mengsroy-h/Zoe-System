// ការកែតម្លៃ ៖ increment ដែលផ្ញើទៅ server ត្រូវធ្លាក់ត្រឹមសេន ហើយដកដល់សូន្យពិត (float មិនបន្សល់ -2.8e-17 ដែលច្បាប់ >=0 បដិសេធ)។
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { moneyCents } from '../../../../ZoeW/src/core/money';

const file = path.resolve(__dirname, '../../../../ZoeW/src/services/price-operation.ts');
const source = fs.readFileSync(file, 'utf8');
const pick = (name: string) => {
    const start = source.indexOf('function ' + name + '(');
    expect(start, name + '() ត្រូវមានក្នុង price-operation.ts').toBeGreaterThan(-1);
    const end = source.indexOf('\n}\n', start);
    return source.slice(start, end + 2);
};
const js = ts.transpileModule(['type StoredAmount = any;', pick('priceCents'), pick('incrementSafe'), pick('priceIncrement'),
    'return { incrementSafe, priceIncrement };'].join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const { incrementSafe, priceIncrement } = new Function('moneyCents', js)(moneyCents) as { incrementSafe: (v: unknown, d: number) => boolean; priceIncrement: (v: unknown, d: number) => number };

describe('priceIncrement ៖ ដកអស់ ➜ សូន្យពិត', () => {
    it.each([[0.3, -0.3], [0.1 + 0.2, -0.3], [12.34, -12.34], ['5.10', -5.1], [100.07, -100.07]])('%s + (%s) ➜ 0 ពិត', (stored, delta) => {
        const sent = priceIncrement(stored, delta);
        expect(Number(stored) + sent).toBe(0);
    });

    it('មិនដល់សូន្យ ➜ ផ្ញើ delta ដដែល', () => {
        expect(priceIncrement(5, -2.5)).toBe(-2.5);
        expect(priceIncrement(0, 1.25)).toBe(1.25);
    });
});

describe('incrementSafe ៖ ផ្ញើតែពេលលទ្ធផលស្ថិតត្រឹមសេន និងមិនអវិជ្ជមាន', () => {
    it('លទ្ធផលត្រឹមសេន ➜ true', () => {
        expect(incrementSafe(1.1, 2.2)).toBe(true);
        expect(incrementSafe('10.05', -10.05)).toBe(true);
        expect(incrementSafe(0, 0.01)).toBe(true);
    });

    it('អវិជ្ជមាន ឬមិនមែនលេខ ➜ false', () => {
        expect(incrementSafe(1, -1.01)).toBe(false);
        expect(incrementSafe(Infinity, 1)).toBe(false);
    });

    it('ការបូក float ច្រើនដង (ដូច increment របស់ server) មិនរំកិលចេញពីសេន ពេលឆ្លងតាម incrementSafe + priceIncrement', () => {
        let bucket = 0;
        for (let i = 0; i < 20000; i++) {
            const delta = (i % 7 === 0 ? -1 : 1) * ((i % 13) + 1) / 100;
            if (!incrementSafe(bucket, delta)) continue;
            bucket += priceIncrement(bucket, delta);
            expect(Math.abs(bucket * 100 - Math.round(bucket * 100))).toBeLessThan(1e-6);
            expect(bucket).toBeGreaterThanOrEqual(0);
        }
    });
});
