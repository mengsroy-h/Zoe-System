/** ឧបករណ៍ធៀបមុន/ក្រោយការបំបែកឯកសារ ៖ ការផ្លាស់ទីសុទ្ធ = បៃតង · បាត់ លើស ខុសតួ ច្បាប់ចម្លង ឬចងឈ្មោះខុស = ក្រហម។ */
import { describe, expect, it } from 'vitest';
import { compareTrees } from '../scripts/split-equivalence.mjs';

const at = (files: Record<string, string>) => new Map(Object.entries(files).map(([name, text]) => ['ZoeW/src/' + name, text]));
const LIB = "export function price() { return 1; }\n";
const OTHER = "export function price() { return 2; }\n";
const BEFORE = at({
    'lib.ts': LIB, 'other.ts': OTHER, 'user.ts': "import { total } from './big';\nexport const seen = () => total(2);\n",
    'big.ts': "import { price } from './lib';\nlet calls = 0;\nexport type Row = { cod: number };\nfunction rate(n: number) { calls += 1; return n * price(); }\nexport function total(n: number): number { return rate(n) + calls; }\n"
});
const PART = "import { price } from './lib';\nlet calls = 0;\nexport function rate(n: number) { calls += 1; return n * price(); }\nexport function total(n: number): number {\n    return rate(n) + calls;\n}\n";
const HEAD = "export { total } from './part';\nexport type Row = { cod: number };\n";
const after = (big: string, part: string) => at({ 'lib.ts': LIB, 'other.ts': OTHER, 'user.ts': BEFORE.get('ZoeW/src/user.ts') as string, 'big.ts': big, 'part.ts': part });
const run = (big: string, part: string, allow: string[] = []) => compareTrees(BEFORE, after(big, part), allow).problems;

describe('ការធៀបមុន/ក្រោយការបំបែក', () => {
    it('ផ្លាស់ទីដដែល (ចន្លោះ និង `export` ខុស) ➜ គ្មានកំហុស ហើយរាប់ប្រកាសគ្រប់', () => {
        expect(compareTrees(BEFORE, after(HEAD, PART))).toMatchObject({ problems: [], declarations: 4 });
    });
    it.each([
        ['បាត់ function មួយ', HEAD, PART.replace(/export function rate.*\n/, ''), /^បាត់ ៖ rate/],
        ['ខុស token មួយក្នុងតួ', HEAD, PART.replace('n * price()', 'n + price()'), /^តួខុស ៖ rate/],
        ['function លើស', HEAD, PART + 'export function extra() { return 0; }\n', /^លើស ៖ extra/],
        ['state ពីរច្បាប់', HEAD + 'let calls = 0;\n', PART, /^ចំនួនច្បាប់ខុស ៖ calls 1 ➜ 2/],
        ['តួដដែល តែ import ពីម៉ូឌុលផ្សេង', HEAD, PART.replace('./lib', './other'), /^ចងឈ្មោះខុសប្រភព ៖ rate/],
        ['ឯកសារដើមលែង export', HEAD.replace(/export \{ total.*\n/, ''), PART, /^លែង export ៖ total/],
        ['កូដពេលផ្ទុកម៉ូឌុលលើស', HEAD, PART + 'rate(1);\n', /^កូដពេលផ្ទុកម៉ូឌុលខុស/]
    ])('⛔ %s ➜ ក្រហម', (_title, big, part, wanted) => {
        const problems = run(big, part);
        expect(problems.some((text) => wanted.test(text)), problems.join('\n')).toBe(true);
    });
    it('`--allow` អនុញ្ញាតតែឈ្មោះដែលកែពិត', () => {
        const part = PART.replace('n * price()', 'n + price()');
        expect(run(HEAD, part, ['rate'])).toEqual([]);
        expect(run(HEAD, part, ['rate', 'total'])).toEqual(['--allow មិនចាំបាច់ ៖ total (ដដែលរួច ឬគ្មាន)']);
    });
});
