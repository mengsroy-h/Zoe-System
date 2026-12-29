// @vitest-environment node
/**
 * ⛔ អ្នកពិនិត្យ `scripts/domain-strict-check.mjs` ខ្លួនវាត្រូវក្រហមពេលត្រូវក្រហម ៖ បើជម្រើសតឹងបិទ បញ្ជីហួសសម័យ
 *    ឬ `any` លាក់កំហុស ➜ `npm run typecheck` នៅបៃតងដោយមិនបានពិនិត្យអ្វី។ `overlay` ជំនួសអត្ថបទឯកសារពិតក្នុងអង្គចងចាំ។
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANY_ALLOWED, PENDING, inspectDomainStrict, strictOptions } from '../scripts/domain-strict-check.mjs';

const parsed = new Map();
const source = (name: string) => readFileSync(path.resolve(__dirname, '../../../../ZoeW/src', name + '.ts'), 'utf8');
const swap = (name: string, from: string, to: string) => {
    const text = source(name);
    expect(text.split(from)).toHaveLength(2);
    return { [name]: text.replace(from, to) };
};
const ZTO_LOCKED = ['features/auto-lookup', 'features/lookup-api', 'features/zto-list-sync', 'features/zto-palm-login', 'features/zto-status', 'services/zto-shop-sweep', 'services/zto-sweep-lane'];
const GESTURE_LOCKED = ['app/behaviors/chrome-autohide', 'app/behaviors/panel-motion', 'app/behaviors/phone-search', 'app/behaviors/pull-to-refresh', 'ui/page-nav'];
const inspect = (options = {}) => (inspectDomainStrict({ parsed, ...options }) as { chosen: string[]; problems: string[] });

/** ករណីនីមួយៗ compile គម្រោងពិតម្តង ➜ ពិដានលំនាំដើម ៥ វិនាទី តឹងពេកលើម៉ាស៊ីន CI ដែលរត់តេស្តច្រើនស្របគ្នា។ */
describe('domain-strict-check', { timeout: 60000 }, () => {
    it('កូដបច្ចុប្បន្ន ៖ គ្មានបញ្ហា · បញ្ជីលើកលែង និង any ចាស់រួញបានតែរីកមិនបាន', () => {
        const { chosen, problems } = inspect();
        expect(problems).toEqual([]);
        expect(chosen).toEqual(expect.arrayContaining(['domain/cleanup', 'domain/collected', 'domain/ledger', 'domain/pickup', 'domain/registry', 'services/scan-operation', 'services/write-journal', 'features/package-count-guard',
            'core/clock', 'core/state', 'platform/native', 'ui/toast', 'ui/chrome-autohide', 'app/behaviors/panels', 'app/lifecycle/boot', 'app/components/trash/model', 'app/components/history/HistoryTableBody']));
        const pending = PENDING as Record<string, string>;
        expect(chosen.filter((name) => name.startsWith('domain/'))).toHaveLength(readdirSync(path.resolve(__dirname, '../../../../ZoeW/src/domain')).filter((file) => file.endsWith('.ts')).length);
        expect(Object.keys(pending).filter((name) => ![...ZTO_LOCKED, ...GESTURE_LOCKED].includes(name))).toEqual([]);
        for (const [name, why] of Object.entries(pending)) expect(why).toContain(ZTO_LOCKED.includes(name) ? 'tests/zto-lock.test.ts' : 'tests/forbidden-zone-lock.test.ts');
        expect(Object.values(ANY_ALLOWED as Record<string, { count: number }>).reduce((sum, entry) => sum + entry.count, 0)).toBeLessThanOrEqual(4);
    });

    it.each([
        ['parameter គ្មាន type', swap('domain/origin-hold', 'originText(raw: unknown)', 'originText(raw)'), 'TS7006'],
        ['អានតម្លៃដែលអាច null', swap('domain/unproven-write', "op?.k === 'cas'", "op.k === 'cas'"), 'TS18047'],
        ['អាន catch ដោយមិនពិនិត្យ', swap('domain/pickup-cleanup-batch', '(error as { txOutcome?: unknown }).txOutcome', 'error.txOutcome'), 'TS2339'],
        ['លាក់ដោយ any', swap('domain/trash-reason', 'trashReasonDeducted(item: TrashReasonSource)', 'trashReasonDeducted(item: any)'), 'any 1 (អនុញ្ញាត 0)'],
        ['លាក់ដោយ !', swap('domain/unproven-write', "op?.k === 'cas'", "op!.k === 'cas'"), 'non-null'],
        ['លាក់ដោយ @ts-ignore', swap('domain/origin-hold', 'export function originText(raw: unknown)', '// @ts-ignore\nexport function originText(raw)'), '@ts-ignore'],
        ['ឯកសារ domain ថ្មីមិនតឹង', { 'domain/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/domain/brand-new.ts:1 TS7006'],
        ['ឯកសារ services ថ្មីមិនតឹង', { 'services/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/services/brand-new.ts:1 TS7006'],
        ['ឯកសារ features ថ្មីមិនតឹង', { 'features/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/features/brand-new.ts:1 TS7006'],
        ['ឯកសារ core ថ្មីមិនតឹង', { 'core/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/core/brand-new.ts:1 TS7006'],
        ['ឯកសារ platform ថ្មីមិនតឹង', { 'platform/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/platform/brand-new.ts:1 TS7006'],
        ['ឯកសារ ui ថ្មីមិនតឹង', { 'ui/brand-new': 'export const twice = (value) => value * 2;\n' }, 'src/ui/brand-new.ts:1 TS7006'],
        ['ឯកសារ .tsx ថ្មីក្នុងថតរងមិនតឹង', { 'app/components/zto/brand-new.tsx': 'export const Label = ({ text }) => <b>{text}</b>;\n' }, 'src/app/components/zto/brand-new.tsx:1 TS7031'],
        ['ឯកសារ .tsx ចាស់លាក់ដោយ !', swap('app/hooks/useStore', '(prev as Snapshot<Pick<S, K>>).value[k]', 'prev!.value[k]'), 'src/app/hooks/useStore.ts:58 សញ្ញា ! (non-null)']
    ])('%s ➜ ក្រហម', (_name, overlay, expected) => {
        const { problems } = inspect({ overlay });
        expect(problems.join('\n')).toContain(expected);
    });

    it('កំហុសក្នុងឯកសារលើកលែង មិនរាប់ · ឯកសារដែលនាំចូលវានៅត្រូវពិនិត្យ', () => {
        const overlay = { 'domain/cleanup': source('domain/cleanup') + '\nexport const looseExtra = (value) => value.any;\n' };
        expect(inspect({ overlay, pending: { ...PENDING, 'domain/cleanup': 'តេស្ត' } }).problems).toEqual([]);
        expect(inspect({ overlay }).problems.join('\n')).toContain('src/domain/cleanup.ts:');
    });

    it('បញ្ជីហួសសម័យ ឬជម្រើសតឹងបិទ ➜ ក្រហម', () => {
        expect(inspect({ pending: { ...PENDING, 'domain/gone': 'តេស្ត' } }).problems).toEqual([expect.stringContaining('PENDING មាន domain/gone')]);
        expect(inspect({ pending: { ...PENDING, 'domain/parcel': 'តេស្ត' } }).problems).toEqual(['src/domain/parcel.ts តឹងរួច ➜ លុបចេញពី PENDING']);
        expect(inspect({ pending: { ...PENDING, 'domain/cleanup': '' } }).problems).toEqual(['PENDING មាន domain/cleanup តែគ្មានហេតុផល']);
        expect(inspect({ anyAllowed: { ...ANY_ALLOWED, 'domain/parcel': { count: 1, why: '' } } }).problems).toEqual([expect.stringContaining('បន្ថយ ANY_ALLOWED')]);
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
