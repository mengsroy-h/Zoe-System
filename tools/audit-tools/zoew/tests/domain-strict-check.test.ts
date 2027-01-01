// @vitest-environment node
/**
 * ⛔ អ្នកពិនិត្យ `scripts/domain-strict-check.mjs` ខ្លួនវាត្រូវក្រហមពេលត្រូវក្រហម ៖ បើជម្រើសតឹងបិទ បញ្ជីហួសសម័យ
 *    ឬ `any` លាក់កំហុស ➜ `npm run typecheck` នៅបៃតងដោយមិនបានពិនិត្យអ្វី។ `overlay` ជំនួសអត្ថបទឯកសារពិតក្នុងអង្គចងចាំ។
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANY_ALLOWED, STRICT_FLAGS, inspectDomainStrict, strictOptions } from '../scripts/domain-strict-check.mjs';

const parsed = new Map();
const source = (name: string) => readFileSync(path.resolve(__dirname, '../../../../ZoeW/src', name + '.ts'), 'utf8');
const swap = (name: string, from: string, to: string) => {
    const text = source(name);
    expect(text.split(from)).toHaveLength(2);
    return { [name]: text.replace(from, to) };
};
const inspect = (options = {}) => (inspectDomainStrict({ parsed, ...options }) as { chosen: string[]; problems: string[] });

const loose = 'export const twice = (value) => value * 2;\n';
const MUTANTS: { name: string; file: string; overlay: Record<string, string>; expected: string }[] = [
    { name: 'parameter គ្មាន type', file: 'domain/origin-hold.ts:', overlay: swap('domain/origin-hold', 'originText(raw: unknown)', 'originText(raw)'), expected: 'TS7006' },
    { name: 'អានតម្លៃដែលអាច null', file: 'domain/unproven-write.ts:', overlay: swap('domain/unproven-write', "op?.k === 'cas'", "op.k === 'cas'"), expected: 'TS18049' },
    { name: 'អាន catch ដោយមិនពិនិត្យ', file: 'domain/pickup-cleanup-batch.ts:', overlay: swap('domain/pickup-cleanup-batch', 'failureOf(error).txOutcome', 'error.txOutcome'), expected: 'TS2339' },
    { name: 'លាក់ដោយ any', file: 'domain/trash-reason.ts ', overlay: swap('domain/trash-reason', 'trashReasonDeducted(item: TrashReasonSource)', 'trashReasonDeducted(item: any)'), expected: 'any 1 (អនុញ្ញាត 0)' },
    { name: 'លាក់ដោយ !', file: 'domain/unproven-write.ts:', overlay: swap('domain/unproven-write', "op?.k === 'cas'", "op!.k === 'cas'"), expected: 'non-null' },
    { name: 'លាក់ដោយ @ts-ignore', file: 'domain/origin-hold.ts:', overlay: swap('domain/origin-hold', 'export function originText(raw: unknown)', '// @ts-ignore\nexport function originText(raw)'), expected: '@ts-ignore' },
    ...['core', 'domain', 'features', 'platform', 'services', 'sw', 'ui'].map((dir) => ({ name: `ឯកសារ ${dir} ថ្មីមិនតឹង`, file: `${dir}/brand-new.ts:1 `, overlay: { [dir + '/brand-new']: loose }, expected: 'TS7006' })),
    { name: 'ប្រភេទ switch ធ្លាក់ចុះក្រោម', file: 'core/brand-new-switch.ts:1 ', overlay: { 'core/brand-new-switch': 'export function f(v: number) { let n = 0; switch (v) { case 1: n = 1; case 2: n = 2; break; } return n; }\n' }, expected: 'TS7029' },
    { name: 'អាន list[i] ដោយមិនពិនិត្យ', file: 'core/brand-new-index.ts:1 ', overlay: { 'core/brand-new-index': 'export const first = (rows: string[]): string => rows[0];\n' }, expected: 'TS2322' },
    { name: 'ដាក់ undefined ក្នុង field ដែលអាចខ្វះ', file: 'services/brand-new-field.ts:1 ', overlay: { 'services/brand-new-field': 'export const made: { at?: number } = { at: undefined };\n' }, expected: 'TS2375' },
    { name: 'ឯកសារ .tsx ថ្មីក្នុងថតរងមិនតឹង', file: 'app/components/zto/brand-new.tsx:1 ', overlay: { 'app/components/zto/brand-new.tsx': 'export const Label = ({ text }) => <b>{text}</b>;\n' }, expected: 'TS7031' },
    { name: 'ឯកសារ .tsx ចាស់លាក់ដោយ !', file: 'app/hooks/useStore.ts:58 ', overlay: swap('app/hooks/useStore', 'same && prev && !Object.is(prev.value[k]', 'same && !Object.is(prev!.value[k]'), expected: 'សញ្ញា ! (non-null)' }
];

/** compile គម្រោងពិតម្តងស៊ី ~១៤ វិនាទី ➜ ករណីដែលប៉ះឯកសារផ្សេងគ្នា ចែក compile តែមួយ។ បញ្ហាដាក់ឈ្មោះឯកសារ ➜ ករណីនីមួយៗនៅតែវិនិច្ឆ័យតាមឯកសាររបស់វា។ */
const batches: { overlay: Record<string, string>; problems?: string[] }[] = [];
for (const { overlay } of MUTANTS) {
    const free = batches.find((batch) => Object.keys(overlay).every((name) => !(name in batch.overlay)));
    if (free) Object.assign(free.overlay, overlay); else batches.push({ overlay: { ...overlay } });
}
const problemsWith = (overlay: Record<string, string>) => {
    const batch = batches.find((one) => Object.entries(overlay).every(([name, text]) => one.overlay[name] === text));
    if (!batch) throw new Error('ករណីគ្មានក្រុម ៖ ' + Object.keys(overlay).join(', '));
    return batch.problems ??= inspect({ overlay: batch.overlay }).problems;
};

/** compile គម្រោងពិតម្តងៗ ➜ ពិដានលំនាំដើម ៥ វិនាទី តឹងពេកលើម៉ាស៊ីន CI ដែលរត់តេស្តច្រើនស្របគ្នា។ */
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

    it.each(MUTANTS)('$name ➜ ក្រហម', ({ file, overlay, expected }) => {
        const mine = problemsWith(overlay).filter((problem) => problem.startsWith('src/' + file));
        expect(mine.join('\n')).toContain(expected);
    });

    it('បញ្ជីជម្រើសតឹងរួញមិនបាន', () => {
        expect(STRICT_FLAGS).toEqual(expect.arrayContaining(['strict', 'strictNullChecks', 'noImplicitAny', 'useUnknownInCatchVariables', 'noFallthroughCasesInSwitch',
            'noImplicitOverride', 'noUnusedLocals', 'noUnusedParameters', 'noUncheckedIndexedAccess', 'exactOptionalPropertyTypes']));
    });

    it('any ហួសបញ្ជី ឬជម្រើសតឹងបិទ ➜ ក្រហម', () => {
        expect(inspect({ anyAllowed: { ...ANY_ALLOWED, 'domain/parcel': { count: 1, why: '' } } }).problems).toEqual([expect.stringContaining('បន្ថយ ANY_ALLOWED')]);
        expect(inspect({ anyAllowed: { ...ANY_ALLOWED, gone: { count: 1, why: '' } } }).problems).toEqual([expect.stringContaining('ANY_ALLOWED មាន gone')]);
        for (const flag of STRICT_FLAGS) {
            expect(inspect({ options: { ...strictOptions(), [flag]: false } }).problems).toContain('ZoeW/tsconfig.app.json មិនបើក ' + flag);
        }
    });

    it('typecheck រត់អ្នកពិនិត្យនេះ', () => {
        const { scripts } = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../ZoeW/package.json'), 'utf8'));
        expect(scripts.typecheck).toContain('domain-strict-check.mjs');
    });
});
