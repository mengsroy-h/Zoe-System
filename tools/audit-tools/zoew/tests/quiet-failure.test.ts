import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';

/* ⛔ កំហុសដែល App ចាប់បានហើយបន្តធ្វើការ ៖ គ្មាន toast · គ្មានការបោះបន្ត · តែត្រូវទុកស្នាម (`console.debug` ➜ breadcrumb របស់ Sentry
 * ជាប់របាយការណ៍ crash បន្ទាប់) ហើយមិនដាក់ទិន្នន័យអតិថិជន (សារ error ធម្មតាអាចមានបាកូដ ឬ URL)។ */
const REPO = resolve(__dirname, '../../../..');
const TESTS = resolve(__dirname);

describe('quietFailure', () => {
    let debug: ReturnType<typeof vi.spyOn>;
    beforeEach(() => { vi.resetModules(); debug = vi.spyOn(console, 'debug').mockImplementation(() => {}); });
    afterEach(() => { debug.mockRestore(); });
    const lines = () => debug.mock.calls.map((call) => String(call[0]));

    it('កត់ឈ្មោះ និងលេខកូដ តែមិនកត់សារដែលអាចមានទិន្នន័យ', async () => {
        const { quietFailure } = await import('../../../../ZoeW/src/core/quiet');
        quietFailure('camera', Object.assign(new Error('barcode 8412345678 phone 012345678'), { code: 'E_BUSY' }));
        expect(lines()).toEqual(['[quiet] camera: Error E_BUSY ×1']);
    });

    it('កំហុសកូដ (TypeError) កត់សារដែលប្រាប់កន្លែងខុស', async () => {
        const { quietFailure } = await import('../../../../ZoeW/src/core/quiet');
        quietFailure('sheet', new TypeError("Cannot read properties of undefined (reading 'rows')"));
        expect(lines()[0]).toContain("(reading 'rows')");
    });

    it('កំហុសដដែលច្រើនដងមិនបំពេញ breadcrumb ៖ កត់ដង 1 · 2 · 4 · 8 …', async () => {
        const { quietly } = await import('../../../../ZoeW/src/core/quiet');
        const note = quietly('probe');
        for (let i = 0; i < 100; i++) note(new Error('offline'));
        expect(lines().map((line) => line.split('×')[1])).toEqual(['1', '2', '4', '8', '16', '32', '64']);
    });

    it('តម្លៃចម្លែកណាមួយក៏មិនបោះ error ហើយចំនួនប្រភេទមានកម្រិត', async () => {
        const { quietFailure } = await import('../../../../ZoeW/src/core/quiet');
        for (const odd of [undefined, null, 'x', 7, {}, [], { name: {}, code: null }, Object.create(null)]) expect(() => quietFailure('odd', odd)).not.toThrow();
        for (let i = 0; i < 1000; i++) quietFailure('many', { code: 'c' + i });
        quietFailure('many', { code: 'c999' });
        expect(lines().at(-1)).toBe('[quiet] many: c999 ×2');
    });

    it('promise ដែលបរាជ័យបន្តជា undefined ដូច handler ទទេមុន', async () => {
        const { quietly } = await import('../../../../ZoeW/src/core/quiet');
        await expect(Promise.reject(new Error('x')).catch(quietly('p'))).resolves.toBeUndefined();
    });
});

describe('គ្មាន catch ទទេក្នុងប្រភព', () => {
    const lint = async (code: string, file: string) => {
        const eslint = new ESLint({ cwd: resolve(REPO, 'ZoeW') });
        const [result] = await eslint.lintText(code, { filePath: resolve(REPO, file) });
        return result!.messages.map((message) => message.ruleId + ':' + message.line);
    };
    const EMPTY = ['export function f(p: Promise<void>) {', 'try { p.then(() => {}); } catch {}', 'void p.catch(() => {});', 'void p.then(() => {}, () => {});',
        'void p.catch(function () {});', 'void p.then(() => {});', 'void p.catch(() => null);', '}', ''].join('\n');
    const REFUSED = ['no-empty:2', 'no-restricted-syntax:3', 'no-restricted-syntax:4', 'no-restricted-syntax:5'];

    it.each(['core', 'domain', 'services', 'features', 'ui', 'platform', 'app', 'sw'])('lint បដិសេធ handler ទទេក្នុង src/%s', async (area) => {
        const found = await lint(EMPTY, `ZoeW/src/${area}/quiet-probe.ts`);
        expect(found.filter((one) => /no-empty:|no-restricted-syntax/.test(one))).toEqual(REFUSED);
    }, 30000);

    it('ការលើកលែងមានតែឯកសារចាក់សោ ហើយបញ្ជីមានតែរួញ', () => {
        const config = readFileSync(resolve(REPO, 'ZoeW/eslint.config.mjs'), 'utf8');
        const listed = [.../LOCKED_WITH_EMPTY_CATCH = \[([\s\S]*?)\]/.exec(config)![1]!.matchAll(/'ZoeW\/([^']+)'/g)].map((hit) => hit[1]!);
        const locks = readFileSync(resolve(TESTS, 'zto-lock.test.ts'), 'utf8') + readFileSync(resolve(TESTS, 'forbidden-zone-lock.test.ts'), 'utf8');
        expect(listed.length).toBeLessThanOrEqual(6);
        expect(listed.filter((file) => !locks.includes(file.replace(/^src\//, '')))).toEqual([]);
        for (const file of listed) expect(readFileSync(resolve(REPO, 'ZoeW', file), 'utf8'), file).toMatch(/catch(?: \(\w+\))? \{\s*\}/);
    });

    it('`quietlyAs()` ប្រគល់តម្លៃជំនួស ហើយទុកស្នាម · ផ្លូវលុយ និងសង្គ្រោះមិនលេបកំហុសដោយគ្មានស្នាម', async () => {
        vi.resetModules();
        const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
        const { quietlyAs } = await import('../../../../ZoeW/src/core/quiet');
        expect(await Promise.reject(Object.assign(new Error('phone 012345678'), { code: 'E_NET' })).catch(quietlyAs('price', null))).toBeNull();
        expect(debug.mock.calls.flat().join(' ')).toBe('[quiet] price: Error E_NET ×1');
        for (const [file, zone] of [['domain/collected.ts', 'pickup-heal'], ['features/pickup-self-heal.ts', 'pickup-heal'], ['services/manual-adjust.ts', 'manual-adjust'],
            ['services/price-operation.ts', 'price'], ['features/package-count-guard.ts', 'package-count'], ['features/restore-claims.ts', 'restore']] as const) {
            expect(readFileSync(path.resolve(__dirname, '../../../../ZoeW/src', file), 'utf8'), file).toContain("quietlyAs('" + zone + "', ");
        }
        debug.mockRestore();
    });
});
