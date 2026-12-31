import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * ⛔ `vi.spyOn(module, 'x')` និង `vi.mock(module, () => ({ x }))` ប្តូរតែច្រកចេញរបស់ module នោះ។ module ដែលគ្រាន់តែ re-export `x` ➜ កូដដែល import
 * `x` ពីឯកសារដែលប្រកាសវា ហៅ function ពិត មិនមែន mock ➜ `expect(x).not.toHaveBeenCalled()` បៃតងទទេ ហើយតេស្តវាស់ផ្លូវផ្សេងពីអ្វីដែលវាប្រាប់ (ជួបពេលបំបែកឯកសារ ៖ mock 103 កន្លែង)។
 * អ្នកយាមនេះតម្រូវឲ្យ spy និងគ្រប់ឈ្មោះក្នុង factory របស់ mock ចង្អុលឯកសារដែលប្រកាសឈ្មោះនោះ លើកលែងតែគ្មានកូដណា import វាពីឯកសារផ្សេង។
 */
const TESTS = import.meta.dirname;
const SRC = path.resolve(TESTS, '../../../../ZoeW/src');

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? files(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : []));
const parse = (file: string, text = fs.readFileSync(file, 'utf8')) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

function moduleOf(from: string, spec: string) {
    const base = path.resolve(path.dirname(from), spec);
    return ['', '.ts', '.tsx'].map((end) => base + end).find((file) => file.startsWith(SRC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile());
}

/** ច្រកឆ្លងតាមឈ្មោះ (`export { x } from`) និងអ្នក import ឈ្មោះនីមួយៗ ៖ `បានពី` ➜ សំណុំ module ដែលកូដ App ប្រើ។ */
const passes = new Map<string, Map<string, string>>();
const takenFrom = new Map<string, Set<string>>();
for (const file of files(SRC)) {
    const own = new Map<string, string>();
    passes.set(file, own);
    for (const one of parse(file).statements) {
        const spec = (ts.isExportDeclaration(one) || ts.isImportDeclaration(one)) && one.moduleSpecifier && ts.isStringLiteral(one.moduleSpecifier) ? moduleOf(file, one.moduleSpecifier.text) : undefined;
        if (!spec) continue;
        if (ts.isExportDeclaration(one) && one.exportClause && ts.isNamedExports(one.exportClause)) for (const part of one.exportClause.elements) own.set(part.name.text, spec);
        const names = ts.isImportDeclaration(one) ? one.importClause?.namedBindings : undefined;
        if (names && ts.isNamedImports(names)) for (const part of names.elements) {
            const key = (part.propertyName || part.name).text;
            takenFrom.set(key, (takenFrom.get(key) || new Set()).add(spec));
        }
    }
}
const missesUsers = (module: string, name: string) => passes.get(module)?.has(name) === true && [...(takenFrom.get(name) || [])].some((home) => home !== module);

function hollowSpies(file: string, text: string) {
    if (!/\bspyOn\(|\bvi\.(?:mock|doMock)\(/.test(text)) return [];
    const source = parse(file, text), spaces = new Map<string, string>(), found: string[] = [];
    const check = (spec: string | undefined, name: string) => {
        const module = spec && moduleOf(file, spec);
        if (module && missesUsers(module, name)) found.push(path.relative(TESTS, file) + ' ៖ ' + name + ' ➜ ' + path.relative(SRC, module));
    };
    for (const [, name, spec] of text.matchAll(/import \* as (\w+) from '([^']+)'/g)) spaces.set(name!, spec!);
    for (const [, name, spec] of text.matchAll(/(?:const|let) (\w+)(?:: [^=;]+)? = await import\('([^']+)'\)/g)) if (!spaces.has(name!)) spaces.set(name!, spec!);
    for (const [, space, name] of text.matchAll(/spyOn\((\w+)(?: as \w+)?, '(\w+)'/g)) check(spaces.get(space!), name!);
    const factoryNames = (node: ts.Node, spec: string): void => {
        if (!ts.isObjectLiteralExpression(node)) return ts.forEachChild(node, (child) => factoryNames(child, spec));
        for (const part of node.properties) if (part.name && ts.isIdentifier(part.name)) check(spec, part.name.text);
    };
    (function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && /^vi\.(?:mock|doMock)$/.test(node.expression.getText(source))) {
            const [spec, factory] = node.arguments;
            if (spec && ts.isStringLiteral(spec) && factory) factoryNames(factory, spec.text);
        }
        ts.forEachChild(node, visit);
    })(source);
    return found;
}

describe('spy និង mock ត្រូវចង្អុលឯកសារដែលប្រកាសឈ្មោះ', () => {
    it('គ្មានតេស្តណា spy ឬ mock លើ module ដែលគ្រាន់តែ re-export', () => {
        const all = files(TESTS);
        expect(all.length).toBeGreaterThan(500);
        expect(all.flatMap((file) => hollowSpies(file, fs.readFileSync(file, 'utf8')))).toEqual([]);
    }, 60_000);
    it('ចាប់ spy និង mock ដែលចង្អុលច្រកឆ្លង ហើយទទួលឯកសារដើម', () => {
        const at = path.join(TESTS, 'fixture.test.ts'), src = '../../../../ZoeW/src/';
        const spy = (module: string) => `import * as m from '${src}${module}';\nvi.spyOn(m, 'clearCustomerDataTableCache');`;
        expect(hollowSpies(at, spy('features/customer-table'))).toHaveLength(1);
        expect(hollowSpies(at, spy('features/customer-table-rows'))).toEqual([]);
        for (const body of ['async (original) => ({ ...(await original<any>()), clearCustomerDataTableCache: vi.fn() })', '() => { return { clearCustomerDataTableCache() {} }; }']) {
            expect(hollowSpies(at, `vi.mock('${src}features/customer-table', ${body});`)).toHaveLength(1);
            expect(hollowSpies(at, `vi.mock('${src}features/customer-table-rows', ${body});`)).toEqual([]);
        }
    });
});
