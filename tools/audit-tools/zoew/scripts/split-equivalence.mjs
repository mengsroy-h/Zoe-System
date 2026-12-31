#!/usr/bin/env node
/**
 * ការធៀបមុន និងក្រោយពេលបំបែកឯកសារ ៖ ប្រកាសនីមួយៗ (function · ថេរ · type) ត្រូវនៅដដែលគ្រប់ token។
 *
 *   node tools/audit-tools/zoew/scripts/split-equivalence.mjs <មុន> [<ក្រោយ>] [--allow=ឈ្មោះ,ឈ្មោះ]
 *
 * <មុន> · <ក្រោយ> ជា commit ណាក៏បាន ៖ គ្មាន <ក្រោយ> ➜ អានឯកសារក្នុង checkout។ ឧបករណ៍អានឯកសារក្រោម `ZoeW/src` ដែលខុសគ្នា ហើយវាស់ ៖
 *   ១. ប្រកាសចាស់ដែលបាត់ · ប្រកាសថ្មីដែលលើស · តួដែលខុស (ពាក្យ `export` និងចន្លោះមិនរាប់)
 *   ២. ប្រកាសមួយមានច្បាប់ចម្លងលើសមុន (`let` ពីរច្បាប់ = state ពីរ)
 *   ៣. ឈ្មោះក្រៅឯកសារដែលតួប្រើ ចង់ទៅប្រភពដដែល (import ខុសម៉ូឌុល = កូដដដែល តែធ្វើការខុស)
 *   ៤. ឈ្មោះដែលឯកសារដើម export នៅ export ដដែល
 *   ៥. កូដដែលរត់ពេលផ្ទុកម៉ូឌុល (statement គ្មានឈ្មោះ) នៅគ្រប់
 * `--allow` ៖ ឈ្មោះដែលកែ ឬបន្ថែមដោយចេតនា (function វែងដែលបំបែកខាងក្នុង) ៖ វាត្រូវមានតេស្តឥរិយាបថរបស់ខ្លួន ហើយឈ្មោះដែលមិនខុសពិត = ក្រហម។
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const ts = createRequire(path.join(REPO, 'ZoeW/package.json'))('typescript');
const SRC = 'ZoeW/src/';
const TYPES = new Set([ts.SyntaxKind.InterfaceDeclaration, ts.SyntaxKind.TypeAliasDeclaration]);

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

function tokens(text, tsx) {
    const scan = ts.createScanner(ts.ScriptTarget.Latest, true, tsx ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, text);
    const out = [];
    for (let kind = scan.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scan.scan()) out.push(scan.getTokenText());
    return out.join(' ');
}

const bindingNames = (name) => (ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((one) => (one.name ? bindingNames(one.name) : [])));
const isExported = (node) => !!node.modifiers?.some((one) => one.kind === ts.SyntaxKind.ExportKeyword);

/** ឈ្មោះដែលតួប្រើ មិនរាប់ `a.name` និង `{ name: … }`។ */
function usedNames(node) {
    const names = new Set();
    (function visit(at) {
        if (ts.isIdentifier(at)) {
            const up = at.parent;
            const label = (ts.isPropertyAccessExpression(up) || ts.isPropertyAssignment(up) || ts.isPropertySignature(up) || ts.isMethodSignature(up)) && up.name === at;
            if (!label && !(ts.isBindingElement(up) && up.propertyName === at)) names.add(at.text);
        }
        ts.forEachChild(at, visit);
    })(node);
    return names;
}

function resolve(tree, from, specifier) {
    if (!specifier.startsWith('.')) return specifier;
    const base = path.posix.join(path.posix.dirname(from), specifier);
    return ['', '.ts', '.tsx', '/index.ts'].map((end) => base + end).find((file) => tree.has(file)) || base;
}

export function readModule(tree, file) {
    const source = parse(file, tree.get(file));
    const found = { decls: [], bare: [], imports: new Map(), exports: new Map() };
    for (const node of source.statements) {
        if (ts.isImportDeclaration(node)) {
            const from = resolve(tree, file, node.moduleSpecifier.text), clause = node.importClause, bound = clause?.namedBindings;
            if (!clause) found.bare.push('import ' + from);
            if (clause?.name) found.imports.set(clause.name.text, [from, 'default']);
            if (bound && ts.isNamespaceImport(bound)) found.imports.set(bound.name.text, [from, '*']);
            else if (bound) for (const one of bound.elements) found.imports.set(one.name.text, [from, (one.propertyName || one.name).text]);
        } else if (ts.isExportDeclaration(node)) {
            const from = node.moduleSpecifier ? resolve(tree, file, node.moduleSpecifier.text) : file;
            if (!node.exportClause || !ts.isNamedExports(node.exportClause)) found.exports.set('*' + from, [from, '*']);
            else for (const one of node.exportClause.elements) found.exports.set(one.name.text, [from, (one.propertyName || one.name).text]);
        } else {
            const names = ts.isVariableStatement(node) ? node.declarationList.declarations.flatMap((one) => bindingNames(one.name)) : node.name ? [node.name.text] : [];
            const text = tokens(node.getText(source), file.endsWith('x')).replace(/^export (?:default )?/, '');
            if (!names.length) { found.bare.push(text); continue; }
            found.decls.push({ names, file, text, source: node.getText(source).replace(/^export (?:default )?/, ''), type: TYPES.has(node.kind), used: usedNames(node) });
            if (isExported(node)) for (const name of names) found.exports.set(name, [file, name]);
        }
    }
    return found;
}

/** ចំនួនម៉ូឌុលដែលប្រកាសឈ្មោះនេះ ៖ ឈ្មោះដដែលក្នុងម៉ូឌុលពីរ ➜ ត្រូវសម្គាល់ដោយតួ ⛔ មិនមែនដោយឈ្មោះ។ */
function twins(modules, name) {
    modules.count ||= [...modules.values()].flatMap((module) => module.decls.flatMap((one) => one.names))
        .reduce((map, one) => map.set(one, (map.get(one) || 0) + 1), new Map());
    return modules.count.get(name) || 0;
}

const bodies = (modules) => new Set([...modules.values()].flatMap((module) => module.decls.flatMap((one) => one.names.map((name) => name + ' ' + one.text))));

/** ប្រកាសពិតនៃ `name` ដែល `file` ឃើញ ៖ `{ decl }` ឬ `null` (ឈ្មោះក្រៅ `src`)។ */
export function resolveName(modules, file, name, seen = new Set()) {
    const at = file + '#' + name, module = modules.get(file);
    if (seen.has(at) || !module) return null;
    seen.add(at);
    const decl = module.decls.find((one) => one.names.includes(name));
    if (decl) return { decl };
    const next = module.imports.get(name) || module.exports.get(name)
        || [...module.exports.values()].find(([from, what]) => what === '*' && modules.get(from)?.exports.has(name))?.slice(0, 1).concat(name);
    return next ? resolveName(modules, next[0], next[1], seen) : null;
}

/** ដើមពិតនៃ `name` ក្នុង `file` ៖ ដើរតាម import និង export បន្តរហូតដល់ប្រកាស។ `modules.other` = តួរបស់ខាងម្ខាងទៀត ៖ តួដែលកែ រាយការណ៍ម្តងនៅកន្លែងវា មិនមែននៅអ្នកហៅ។ */
function originOf(modules, file, name, seen = new Set()) {
    const at = file + '#' + name;
    if (seen.has(at)) return at;
    seen.add(at);
    const own = resolveName(modules, file, name)?.decl;
    if (own) return 'decl#' + name + (twins(modules, name) > 1 ? '@' + (modules.other.has(name + ' ' + own.text) ? createHash('sha1').update(own.text).digest('hex').slice(0, 8) : 'កែ') : '');
    const module = modules.get(file);
    const next = module && (module.imports.get(name) || module.exports.get(name));
    return next ? originOf(modules, next[0], next[1], seen) : at;
}

/** `before` · `after` ៖ Map នៃ «ផ្លូវ ➜ អត្ថបទ»។ ត្រឡប់បញ្ជីកំហុស (ទទេ = ដដែល)។ */
export function compareTrees(before, after, allowed = []) {
    const allow = new Set(allowed), usedAllow = new Set(), problems = [];
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter((file) => before.get(file) !== after.get(file));
    const read = (tree) => new Map([...tree.keys()].map((file) => [file, readModule(tree, file)]));
    const old = read(before), now = read(after);
    old.other = bodies(now); now.other = bodies(old);
    const listed = (modules) => {
        const map = new Map();
        for (const file of changed) for (const one of modules.get(file)?.decls || []) {
            const key = (one.type ? 'type ' : '') + one.names.join(',');
            map.set(key, [...(map.get(key) || []), one]);
        }
        return map;
    };
    const report = (name, text) => { if (allow.has(name)) usedAllow.add(name); else problems.push(text); };
    const was = listed(old), is = listed(now);
    const outside = (modules, one) => [...one.used].filter((name) => !one.names.includes(name))
        .map((name) => name + '=' + originOf(modules, one.file, name)).filter((text) => !text.endsWith(one.file + '#' + text.split('=')[0])).sort().join(' ');
    for (const [name, list] of was) {
        const next = is.get(name) || [];
        if (!next.length) { report(name, 'បាត់ ៖ ' + name + ' (' + list[0].file + ')'); continue; }
        if (next.length !== list.length) { report(name, 'ចំនួនច្បាប់ខុស ៖ ' + name + ' ' + list.length + ' ➜ ' + next.length + ' (' + next.map((one) => one.file).join(' · ') + ')'); continue; }
        const texts = (all) => all.map((one) => one.text).sort().join('\n');
        if (texts(list) !== texts(next)) { report(name, 'តួខុស ៖ ' + name + ' (' + next[0].file + ')'); continue; }
        const wants = list.map((one) => outside(old, one)).sort(), gets = next.map((one) => outside(now, one)).sort();
        if (wants.join('\n') !== gets.join('\n')) {
            const a = new Set(wants.join(' ').split(' ')), b = new Set(gets.join(' ').split(' '));
            report(name, 'ចងឈ្មោះខុសប្រភព ៖ ' + name + ' (' + next[0].file + ') ' + [...a].filter((x) => !b.has(x)).join(' ') + ' ➜ ' + [...b].filter((x) => !a.has(x)).join(' '));
        }
    }
    for (const [name, list] of is) if (!was.has(name)) report(name, 'លើស ៖ ' + name + ' (' + list[0].file + ')');
    const bare = (modules) => changed.flatMap((file) => modules.get(file)?.bare || []).sort().join('\n');
    if (bare(old) !== bare(now)) problems.push('កូដពេលផ្ទុកម៉ូឌុលខុស');
    for (const file of changed) if (old.has(file)) {
        for (const name of old.get(file).exports.keys()) {
            if (!now.get(file)?.exports.has(name)) report(name, 'លែង export ៖ ' + name + ' (' + file + ')');
        }
    }
    for (const name of allow) if (!usedAllow.has(name)) problems.push('--allow មិនចាំបាច់ ៖ ' + name + ' (ដដែលរួច ឬគ្មាន)');
    return { problems, declarations: [...was.values()].flat().length, files: changed.length };
}

export function commitTree(ref) {
    const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 28 });
    const files = git('ls-tree', '-r', '--name-only', ref, '--', SRC).split('\n').filter((file) => /\.tsx?$/.test(file));
    return new Map(files.map((file) => [file, git('show', ref + ':' + file)]));
}

export function checkoutTree() {
    const root = path.join(REPO, SRC);
    return new Map(readdirSync(root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && /\.tsx?$/.test(one.name))
        .map((one) => path.join(one.parentPath, one.name)).map((file) => [SRC + path.relative(root, file).split(path.sep).join('/'), readFileSync(file, 'utf8')]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
    const refs = process.argv.slice(2).filter((one) => !one.startsWith('--'));
    const allowed = process.argv.filter((one) => one.startsWith('--allow=')).flatMap((one) => one.slice(8).split(',')).filter(Boolean);
    if (!refs.length) { console.error('ប្រើ ៖ split-equivalence.mjs <មុន> [<ក្រោយ>] [--allow=…]'); process.exit(2); }
    const result = compareTrees(commitTree(refs[0]), refs[1] ? commitTree(refs[1]) : checkoutTree(), allowed);
    for (const text of result.problems) console.error('  FAIL  ' + text);
    console.log(result.problems.length ? '\n❌ ខុស ' + result.problems.length
        : '✅ ' + result.declarations + ' ប្រកាសក្នុង ' + result.files + ' ឯកសារដែលខុសគ្នា ដដែលគ្រប់ token' + (allowed.length ? ' · កែដោយចេតនា ' + allowed.length : ''));
    process.exit(result.problems.length ? 1 : 0);
}
