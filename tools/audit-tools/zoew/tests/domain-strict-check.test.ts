// @vitest-environment node
/**
 * ⛔ អ្នកពិនិត្យ `scripts/domain-strict-check.mjs` ខ្លួនវាត្រូវក្រហមពេលត្រូវក្រហម ៖ បើជម្រើសតឹងបិទ បញ្ជីហួសសម័យ
 *    ឬ `any` លាក់កំហុស ➜ `npm run typecheck` នៅបៃតងដោយមិនបានពិនិត្យអ្វី។ `overlay` ជំនួសអត្ថបទឯកសារពិតក្នុងអង្គចងចាំ។
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANY_ALLOWED, PENDING, inspectDomainStrict, strictOptions } from '../scripts/domain-strict-check.mjs';

const START = ['barcode', 'cleanup', 'collected', 'ledger', 'pickup', 'registry', 'trash-claim'];
const parsed = new Map();
const source = (name: string) => readFileSync(path.resolve(__dirname, '../../../../ZoeW/src/domain', name + '.ts'), 'utf8');
const swap = (name: string, from: string, to: string) => {
    const text = source(name);
    expect(text.split(from)).toHaveLength(2);
    return { [name]: text.replace(from, to) };
};
const inspect = (options = {}) => (inspectDomainStrict({ parsed, ...options }) as { chosen: string[]; problems: string[] });

/** ករណីនីមួយៗ compile គម្រោងពិតម្តង ➜ ពិដានលំនាំដើម ៥ វិនាទី តឹងពេកលើម៉ាស៊ីន CI ដែលរត់តេស្តច្រើនស្របគ្នា។ */
describe('domain-strict-check', { timeout: 60000 }, () => {
    it('កូដបច្ចុប្បន្ន ៖ គ្មានបញ្ហា · បញ្ជីមិនទាន់ធ្វើ និង any ចាស់រួញបានតែរីកមិនបាន', () => {
        const { chosen, problems } = inspect();
        expect(problems).toEqual([]);
        expect(chosen).toEqual(expect.arrayContaining(['origin-hold', 'package-count-guard', 'parcel', 'pickup-cleanup-batch', 'trash-reason', 'unproven-write']));
        expect(PENDING.filter((name) => !START.includes(name))).toEqual([]);
        expect(Object.values(ANY_ALLOWED as Record<string, { count: number }>).reduce((sum, entry) => sum + entry.count, 0)).toBeLessThanOrEqual(3);
    });

    it.each([
        ['parameter គ្មាន type', swap('origin-hold', 'originText(raw: unknown)', 'originText(raw)'), 'TS7006'],
        ['អានតម្លៃដែលអាច null', swap('unproven-write', "op?.k === 'cas'", "op.k === 'cas'"), 'TS18047'],
        ['អាន catch ដោយមិនពិនិត្យ', swap('pickup-cleanup-batch', '(error as { txOutcome?: unknown }).txOutcome', 'error.txOutcome'), 'TS2339'],
        ['លាក់ដោយ any', swap('trash-reason', 'trashReasonDeducted(item: TrashReasonSource)', 'trashReasonDeducted(item: any)'), 'any 1 (អនុញ្ញាត 0)'],
        ['លាក់ដោយ !', swap('unproven-write', "op?.k === 'cas'", "op!.k === 'cas'"), 'non-null'],
        ['លាក់ដោយ @ts-ignore', swap('origin-hold', 'export function originText(raw: unknown)', '// @ts-ignore\nexport function originText(raw)'), '@ts-ignore'],
        ['ឯកសារ domain ថ្មីមិនតឹង', { 'brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/domain/brand-new.ts:1 TS7006']
    ])('%s ➜ ក្រហម', (_name, overlay, expected) => {
        const { problems } = inspect({ overlay });
        expect(problems.join('\n')).toContain(expected);
    });

    it('កំហុសក្នុងឯកសារមិនទាន់ធ្វើ មិនរាប់ · ឯកសារដែលនាំចូលវានៅត្រូវពិនិត្យ', () => {
        const { problems } = inspect({ overlay: { registry: source('registry') + '\nexport const looseExtra = (value) => value.any;\n' } });
        expect(problems).toEqual([]);
        expect(inspect({ pending: PENDING.filter((name) => name !== 'registry') }).problems.join('\n')).toContain('src/domain/registry.ts:');
    });

    it('បញ្ជីហួសសម័យ ឬជម្រើសតឹងបិទ ➜ ក្រហម', () => {
        expect(inspect({ pending: [...PENDING, 'gone'] }).problems).toEqual([expect.stringContaining('PENDING មាន gone')]);
        expect(inspect({ anyAllowed: { ...ANY_ALLOWED, parcel: { count: 1, why: '' } } }).problems).toEqual([expect.stringContaining('បន្ថយ ANY_ALLOWED')]);
        expect(inspect({ anyAllowed: { ...ANY_ALLOWED, gone: { count: 1, why: '' } } }).problems).toEqual([expect.stringContaining('ANY_ALLOWED មាន gone')]);
        for (const flag of ['strictNullChecks', 'noImplicitAny', 'useUnknownInCatchVariables']) {
            expect(inspect({ options: { ...strictOptions(), [flag]: false } }).problems).toContain('tsconfig.domain-strict.json មិនបើក ' + flag);
        }
    });

    it('typecheck រត់អ្នកពិនិត្យនេះ', () => {
        const { scripts } = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../ZoeW/package.json'), 'utf8'));
        expect(scripts.typecheck).toContain('domain-strict-check.mjs');
    });
});
