import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TEST_KINDS, filesOfKind, testFiles, testKind } from '../test-kinds.mjs';

const TESTS = path.dirname(fileURLToPath(import.meta.url));
const LAUNCH = 'chromium' + '.launch(', HARNESS = 'supabase' + '-pg';

describe('test-kinds ៖ browser និង Postgres ដាច់ពីតេស្តកូដ', () => {
    it('ឯកសារតេស្តនីមួយៗស្ថិតក្នុងក្រុមតែមួយគត់ ហើយក្រុមទាំងអស់រួមគ្នា = បញ្ជីពេញ', () => {
        const all = testFiles(TESTS);
        const grouped = TEST_KINDS.flatMap((kind: string) => filesOfKind(TESTS, kind));
        expect(all.length).toBeGreaterThan(200);
        expect([...grouped].sort()).toEqual([...all].sort());
        expect(new Set(grouped).size).toBe(grouped.length);
    });

    it('តេស្តក្រុមកូដមិនបើក Chromium ឬ Postgres ពិត', () => {
        for (const file of filesOfKind(TESTS, 'code') as string[]) {
            const source = readFileSync(file, 'utf8');
            expect(source.includes(LAUNCH), file).toBe(false);
            expect(/\bcreatePgHarness\(/.test(source), file).toBe(false);
        }
    });

    it('ការចាត់ក្រុមមកពីប្រភពពិត មិនមែនពីបញ្ជីដៃ ហើយឈ្មោះក្រុមខុសត្រូវបដិសេធ', () => {
        expect(testKind('a.test.ts', 'await ' + LAUNCH + '{});')).toBe('browser');
        expect(testKind('b.test.ts', "const { createPgHarness } = require('../../" + HARNESS + ".js');")).toBe('postgres');
        expect(testKind('c.pg.test.ts', '')).toBe('postgres');
        expect(testKind('d.test.ts', 'expect(1).toBe(1);')).toBe('code');
        expect(filesOfKind(TESTS, '')).toBeNull();
        expect(() => filesOfKind(TESTS, 'xyz')).toThrow('ZOEW_TEST_KIND');
    });
});
