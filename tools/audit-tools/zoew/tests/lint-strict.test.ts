// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const REPO = resolve(__dirname, '../../../..');
const TESTS = resolve(REPO, 'tools/audit-tools/zoew/tests');
const CONFIG = readFileSync(resolve(REPO, 'ZoeW/eslint.config.mjs'), 'utf8');

const lint = async (code: string, file: string) => {
    const eslint = new ESLint({ cwd: resolve(REPO, 'ZoeW') });
    const [result] = await eslint.lintText(code, { filePath: resolve(REPO, file) });
    return result!.messages.map((message) => message.ruleId + ':' + message.line);
};

const PROBE = [
    'export function f(input: string) {',
    '    let fixed = input.trim();',
    '    var old = fixed;',
    '    let later = 0;',
    '    later = fixed.length;',
    '    const unused = later;',
    '    const loose: any = old;',
    '    return /[\\/]/.test(String(loose)) ? String(arguments[0]).length : old.length;',
    '}',
    ''
].join('\n');
const EXPECTED = ['prefer-const:2', 'no-var:3', 'no-useless-assignment:4', '@typescript-eslint/no-unused-vars:6', '@typescript-eslint/no-explicit-any:7', 'no-useless-escape:8', 'prefer-rest-params:8'];

describe('ESLint តឹងលើកូដ App ដែល ship', () => {
    it.each(['core', 'domain', 'services', 'features', 'ui'])('src/%s បដិសេធ const · var · តម្លៃងាប់ · any · escape · arguments', async (area) => {
        const found = await lint(PROBE, `ZoeW/src/${area}/lint-probe.ts`);
        expect(found.filter((one) => EXPECTED.includes(one)).sort()).toEqual([...EXPECTED].sort());
    }, 30000);

    it.each(['app', 'platform', 'sw'])('src/%s បដិសេធ any និងអថេរមិនប្រើ', async (area) => {
        const found = await lint('export function f(value: any) {\n    const unused = value;\n    return 1;\n}\n', `ZoeW/src/${area}/lint-probe.ts`);
        expect(found).toEqual(expect.arrayContaining(['@typescript-eslint/no-explicit-any:1', '@typescript-eslint/no-unused-vars:2']));
    }, 30000);

    it('ច្បាប់ដែលនៅបិទក្នុងកូដស្នូល មានតែ no-empty (ជំនួសដោយ quietFailure) · no-control-regex · preserve-caught-error', () => {
        const block = /files: \['ZoeW\/src\/core\/\*\*\/\*\.ts'[\s\S]*?rules: \{([\s\S]*?)\n {8}\}/.exec(CONFIG)![1]!;
        const off = [...block.matchAll(/'([^']+)': 'off'/g)].map((hit) => hit[1]).sort();
        expect(off).toEqual(['no-control-regex', 'no-empty', 'preserve-caught-error']);
    });

    it('WEB_TWIN មានតែឯកសារដែលត្រូវដូច tools/zto-import/Index.html គ្រប់ byte', () => {
        const listed = [.../WEB_TWIN = \[([\s\S]*?)\]/.exec(CONFIG)![1]!.matchAll(/'ZoeW\/([^']+)'/g)].map((hit) => hit[1]!);
        const twin = readFileSync(resolve(TESTS, 'helpers/sheet-import-protocol.cjs'), 'utf8');
        expect(listed).toEqual(['src/features/sheet-import-write.ts']);
        expect(twin).toContain("'ZoeW/src/features/sheet-import'+part+'.ts'");
        expect(twin).toContain('both actual staged client helpers must be byte-identical');
    });

    it('ការលើកលែង no-useless-assignment មានតែឯកសារជាប់សោ ZTO ហើយបញ្ជីមានតែរួញ', () => {
        const listed = [.../LOCKED_WITH_DEAD_STORE = \[([\s\S]*?)\]/.exec(CONFIG)![1]!.matchAll(/'ZoeW\/([^']+)'/g)].map((hit) => hit[1]!);
        const locks = readFileSync(resolve(TESTS, 'zto-lock.test.ts'), 'utf8');
        expect(listed.length).toBeLessThanOrEqual(7);
        expect(listed.filter((file) => !locks.includes(file.replace(/^src\//, '')))).toEqual([]);
    });
});
