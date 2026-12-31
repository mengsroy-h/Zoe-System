import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * ⛔ `vi.spyOn(module, 'x')` និង `vi.mock(module)` ប្តូរតែច្រកចេញរបស់ module នោះ។ module ដែលគ្រាន់តែ re-export `x` ➜ កូដដែល import
 * `x` ពីឯកសារដែលប្រកាសវា មិនឃើញការប្តូរទេ ➜ `expect(x).not.toHaveBeenCalled()` បៃតងទទេ ទោះកូដហៅ `x` ពិត (ជួបពេលបំបែកឯកសារ)។
 * អ្នកយាមនេះតម្រូវឲ្យ spy និង mock ដែលមានការអះអាង ចង្អុលឯកសារដែលប្រកាសឈ្មោះនោះ។
 */
const TESTS = import.meta.dirname;
const SRC = path.resolve(TESTS, '../../../../ZoeW/src');

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? files(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : []));

function moduleOf(from: string, spec: string) {
    const base = path.resolve(path.dirname(from), spec);
    return ['', '.ts', '.tsx'].map((end) => base + end).find((file) => file.startsWith(SRC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile());
}

const onlyPasses = (module: string, name: string) => {
    const text = fs.readFileSync(module, 'utf8');
    return !new RegExp(`export (?:async )?(?:function|const|let|class) ${name}\\b`).test(text) && new RegExp(`export \\{[^}]*\\b${name}\\b[^}]*\\} from`).test(text);
};

function hollowSpies(file: string, text: string) {
    const spaces = new Map<string, string>();
    for (const [, name, spec] of text.matchAll(/import \* as (\w+) from '([^']+)'/g)) spaces.set(name!, spec!);
    for (const [, name, spec] of text.matchAll(/(?:const|let) (\w+)(?:: [^=;]+)? = await import\('([^']+)'\)/g)) if (!spaces.has(name!)) spaces.set(name!, spec!);
    const found: string[] = [];
    const check = (spec: string | undefined, name: string) => {
        const module = spec && moduleOf(file, spec);
        if (module && onlyPasses(module, name)) found.push(path.relative(TESTS, file) + ' ៖ ' + name + ' ➜ ' + path.relative(SRC, module));
    };
    for (const [, space, name] of text.matchAll(/spyOn\((\w+)(?: as \w+)?, '(\w+)'/g)) check(spaces.get(space!), name!);
    const mocked = new Set([...text.matchAll(/vi\.(?:do)?[mM]ock\('([^']+)'/g)].map(([, spec]) => spec!));
    for (const [, names, spec] of text.matchAll(/import \{([^}]+)\} from '([^']+)'/g)) {
        if (!mocked.has(spec!)) continue;
        for (const part of names!.split(',')) {
            const [name, local = name] = part.trim().split(/\s+as\s+/) as [string, string?];
            if (name && new RegExp(`expect\\((?:vi\\.mocked\\()?${local}\\)+\\.(?:not\\.)?toHaveBeenCalled`).test(text)) check(spec, name);
        }
    }
    return found;
}

describe('spy និង mock ត្រូវចង្អុលឯកសារដែលប្រកាសឈ្មោះ', () => {
    it('គ្មានតេស្តណា spy លើ module ដែលគ្រាន់តែ re-export', () => {
        const all = files(TESTS);
        expect(all.length).toBeGreaterThan(500);
        expect(all.flatMap((file) => hollowSpies(file, fs.readFileSync(file, 'utf8')))).toEqual([]);
    });
    it('ចាប់ spy និង mock ដែលចង្អុលច្រកឆ្លង ហើយទទួលឯកសារដើម', () => {
        const at = path.join(TESTS, 'fixture.test.ts'), src = '../../../../ZoeW/src/';
        const spy = (module: string) => `import * as m from '${src}${module}';\nvi.spyOn(m, 'clearCustomerDataTableCache');`;
        expect(hollowSpies(at, spy('features/customer-table'))).toHaveLength(1);
        expect(hollowSpies(at, spy('features/customer-table-rows'))).toEqual([]);
        const mock = (module: string) => `vi.mock('${src}${module}', () => ({}));\nimport { clearCustomerDataTableCache as c } from '${src}${module}';\nexpect(c).not.toHaveBeenCalled();`;
        expect(hollowSpies(at, mock('features/customer-table'))).toHaveLength(1);
        expect(hollowSpies(at, mock('features/customer-table-rows'))).toEqual([]);
    });
});
