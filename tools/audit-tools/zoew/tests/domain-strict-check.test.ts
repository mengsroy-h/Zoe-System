// @vitest-environment node
/**
 * ⛔ អ្នកពិនិត្យ `scripts/domain-strict-check.mjs` ខ្លួនវាត្រូវក្រហមពេលត្រូវក្រហម ៖ បើជម្រើសតឹងបិទ បញ្ជីហួសសម័យ
 *    ឬ `any` លាក់កំហុស ➜ `npm run typecheck` នៅបៃតងដោយមិនបានពិនិត្យអ្វី។ `overlay` ជំនួសអត្ថបទឯកសារពិតក្នុងអង្គចងចាំ។
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANY_ALLOWED, NEXT_PENDING, STRICT_FLAGS, inspectDomainStrict, inspectNextStrict, strictOptions } from '../scripts/domain-strict-check.mjs';

const parsed = new Map();
const source = (name: string) => readFileSync(path.resolve(__dirname, '../../../../ZoeW/src', name + '.ts'), 'utf8');
const swap = (name: string, from: string, to: string) => {
    const text = source(name);
    expect(text.split(from)).toHaveLength(2);
    return { [name]: text.replace(from, to) };
};
const inspect = (options = {}) => (inspectDomainStrict({ parsed, ...options }) as { chosen: string[]; problems: string[] });
const inspectNext = (options = {}) => (inspectNextStrict({ parsed, ...options }) as { clean: number; counts: Record<string, number>; problems: string[] });

/** ⛔ ពិដាននេះថយបាន តែឡើងមិនបាន ៖ កំហុសដែលនៅសល់ក្រោម `NEXT_FLAGS`។ */
const NEXT_LEFT_MAX = 702;

/** ករណីនីមួយៗ compile គម្រោងពិតម្តង ➜ ពិដានលំនាំដើម ៥ វិនាទី តឹងពេកលើម៉ាស៊ីន CI ដែលរត់តេស្តច្រើនស្របគ្នា។ */
describe('domain-strict-check', { timeout: 60000 }, () => {
    it('កូដបច្ចុប្បន្ន ៖ គ្មានបញ្ហា គ្មានឯកសារលើកលែង · any ចាស់រួញបានតែរីកមិនបាន', () => {
        const { chosen, problems } = inspect();
        expect(problems).toEqual([]);
        expect(chosen).toEqual(expect.arrayContaining(['domain/cleanup', 'domain/collected', 'domain/ledger', 'domain/pickup', 'domain/registry', 'services/scan-operation', 'services/write-journal', 'features/package-count-guard',
            'core/clock', 'core/state', 'platform/native', 'ui/toast', 'ui/chrome-autohide', 'app/behaviors/panels', 'app/lifecycle/boot', 'features/trash-rows', 'app/components/history/HistoryTableBody',
            'features/auto-lookup', 'features/lookup-api', 'features/zto-list-sync', 'features/zto-palm-login', 'features/zto-status', 'services/zto-shop-sweep', 'services/zto-sweep-lane',
            'app/behaviors/chrome-autohide', 'app/behaviors/panel-motion', 'app/behaviors/phone-search', 'app/behaviors/pull-to-refresh', 'ui/page-nav', 'sw/sw']));
        expect(chosen.filter((name) => name.startsWith('domain/'))).toHaveLength(readdirSync(path.resolve(__dirname, '../../../../ZoeW/src/domain')).filter((file) => file.endsWith('.ts')).length);
        expect(Object.values(ANY_ALLOWED as Record<string, { count: number }>).reduce((sum, entry) => sum + entry.count, 0)).toBeLessThanOrEqual(3);
    });

    it.each([
        ['parameter គ្មាន type', swap('domain/origin-hold', 'originText(raw: unknown)', 'originText(raw)'), 'TS7006'],
        ['អានតម្លៃដែលអាច null', swap('domain/unproven-write', "op?.k === 'cas'", "op.k === 'cas'"), 'TS18047'],
        ['អាន catch ដោយមិនពិនិត្យ', swap('domain/pickup-cleanup-batch', 'failureOf(error).txOutcome', 'error.txOutcome'), 'TS2339'],
        ['លាក់ដោយ any', swap('domain/trash-reason', 'trashReasonDeducted(item: TrashReasonSource)', 'trashReasonDeducted(item: any)'), 'any 1 (អនុញ្ញាត 0)'],
        ['លាក់ដោយ !', swap('domain/unproven-write', "op?.k === 'cas'", "op!.k === 'cas'"), 'non-null'],
        ['លាក់ដោយ @ts-ignore', swap('domain/origin-hold', 'export function originText(raw: unknown)', '// @ts-ignore\nexport function originText(raw)'), '@ts-ignore'],
        ['ឯកសារ domain ថ្មីមិនតឹង', { 'domain/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/domain/brand-new.ts:1 TS7006'],
        ['ឯកសារ services ថ្មីមិនតឹង', { 'services/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/services/brand-new.ts:1 TS7006'],
        ['ឯកសារ features ថ្មីមិនតឹង', { 'features/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/features/brand-new.ts:1 TS7006'],
        ['ឯកសារ core ថ្មីមិនតឹង', { 'core/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/core/brand-new.ts:1 TS7006'],
        ['ឯកសារ platform ថ្មីមិនតឹង', { 'platform/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/platform/brand-new.ts:1 TS7006'],
        ['ឯកសារ sw ថ្មីមិនតឹង', { 'sw/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/sw/brand-new.ts:1 TS7006'],
        ['ប្រភេទ switch ធ្លាក់ចុះក្រោម', { 'core/brand-new': 'export function f(v: number) { let n = 0; switch (v) { case 1: n = 1; case 2: n = 2; break; } return n; }\n' }, 'src/core/brand-new.ts:1 TS7029'],
        ['ឯកសារ ui ថ្មីមិនតឹង', { 'ui/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/ui/brand-new.ts:1 TS7006'],
        ['ឯកសារ .tsx ថ្មីក្នុងថតរងមិនតឹង', { 'app/components/zto/brand-new.tsx': 'export const Label = ({ text }) => <b>{text}</b>;\n' }, 'src/app/components/zto/brand-new.tsx:1 TS7031'],
        ['ឯកសារ .tsx ចាស់លាក់ដោយ !', swap('app/hooks/useStore', 'same && prev && !Object.is(prev.value[k]', 'same && !Object.is(prev!.value[k]'), 'src/app/hooks/useStore.ts:58 សញ្ញា ! (non-null)']
    ])('%s ➜ ក្រហម', (_name, overlay, expected) => {
        const { problems } = inspect({ overlay });
        expect(problems.join('\n')).toContain(expected);
    });

    it('any ហួសបញ្ជី ឬជម្រើសតឹងបិទ ➜ ក្រហម', () => {
        expect(inspect({ anyAllowed: { ...ANY_ALLOWED, 'domain/parcel': { count: 1, why: '' } } }).problems).toEqual([expect.stringContaining('បន្ថយ ANY_ALLOWED')]);
        expect(inspect({ anyAllowed: { ...ANY_ALLOWED, gone: { count: 1, why: '' } } }).problems).toEqual([expect.stringContaining('ANY_ALLOWED មាន gone')]);
        for (const flag of STRICT_FLAGS) {
            expect(inspect({ options: { ...strictOptions(), [flag]: false } }).problems).toContain('ZoeW/tsconfig.app.json មិនបើក ' + flag);
        }
    });

    it('ជម្រើសតឹងបន្ទាប់ ៖ ឯកសារថ្មីត្រូវស្អាត · ចំនួនដែលនៅសល់រួញបានតែរីកមិនបាន', () => {
        const now = inspectNext();
        expect(now.problems).toEqual([]);
        expect(Object.values(now.counts).reduce((sum, count) => sum + count, 0)).toBeLessThanOrEqual(NEXT_LEFT_MAX);
        for (const name of ['core/money', 'domain/phone-match', 'domain/price-marker', 'core/clock', 'domain/registry']) expect(now.counts[name] || 0).toBe(0);
        const overlay = {
            'core/brand-new': 'export const first = (rows: string[]): string => rows[0];\n',
            'services/brand-new': 'export const made: { at?: number } = { at: undefined };\n'
        };
        const worse = inspectNext({ overlay, pending: { ...NEXT_PENDING, 'domain/ledger': (NEXT_PENDING as Record<string, number>)['domain/ledger'] + 1, 'domain/gone': 1 } }).problems.join('\n');
        expect(worse).toContain('src/core/brand-new.ts:1 TS2322');
        expect(worse).toContain('src/services/brand-new.ts:1 TS2375');
        expect(worse).toContain('src/domain/ledger.ts នៅសល់');
        expect(worse).toContain('strict-next-pending.json មាន domain/gone');
    });

    it('typecheck រត់អ្នកពិនិត្យនេះ', () => {
        const { scripts } = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../ZoeW/package.json'), 'utf8'));
        expect(scripts.typecheck).toContain('domain-strict-check.mjs');
    });
});
