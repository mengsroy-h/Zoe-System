/**
 * ការធៀបឥរិយាបថ function វែង មុន និងក្រោយពេលបំបែកខាងក្នុង ៖ កូដពីរកំណែរត់លើសេណារីយ៉ូចៃដន្យដូចគ្នា ហើយ «ដាន» ត្រូវដូចគ្នាគ្រប់បន្ទាត់
 * (រាល់ការហៅទៅក្រៅ · argument · លំដាប់ · ពេល · លទ្ធផល · state ចុងក្រោយ)។
 *
 *   node tools/audit-tools/zoew/scripts/split-trace.mjs <មុន> [<ក្រោយ>] [--case=ឈ្មោះ] [--seeds=300] [--mutants]
 *
 * `split-equivalence.mjs` បញ្ជាក់ប្រកាសដែលគ្រាន់តែផ្លាស់កន្លែង (ដដែលគ្រប់ token)។ function ដែលបំបែក **ខាងក្នុង** មាន token ខុស ➜ ត្រូវធៀបឥរិយាបថដោយឧបករណ៍នេះ។
 * ករណីនីមួយៗ (`split-trace-cases/<ឈ្មោះ>.mjs`) ប្រាប់ ៖ `entry` · `world(w)` = ព្រំដែនក្លែង (ឈ្មោះដែលមិនរាយ ➜ កូដពិតរបស់កំណែនោះ) · `run(entry, w)` · `final(g)`។
 * `tools` ៖ អត្ថបទ object ដែលមើលឃើញអថេររបស់ម៉ូឌុល (`w.tools`) ៖ សម្រាប់អាន ឬប្តូរ state ខាងក្នុងពេលកំពុងរត់។
 * class ក្នុង `world` ទៅដល់កូដដោយមិនរុំ (`new` និង `instanceof` ត្រូវដំណើរការ)។ ដានដែលមានកំហុសរបស់ពិភពក្លែងផ្ទាល់ (`broken`) ➜ ❌ ទោះកូដពីរកំណែដូចគ្នា ៖ វាមិនមែនភស្តុតាង។
 *   w.pick(ឈ្មោះ, ជម្រើស…) ៖ ចម្លើយចៃដន្យតាម seed និងការហៅ (មិនអាស្រ័យលំដាប់) · w.wait(ms) ៖ ពេលក្លែង
 * `--mutants` ៖ បំប្លែងកូដមុនម្តងមួយកន្លែង (ត្រឡប់លក្ខខណ្ឌ · លុប statement) ➜ ដានត្រូវខុស; ចំនួនដែលមិនចាប់បាន ប្រាប់ថាសេណារីយ៉ូខ្វះត្រង់ណា។
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkoutTree, commitTree, readModule, resolveName } from './split-equivalence.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ts = createRequire(path.join(HERE, '../../../../ZoeW/package.json'))('typescript');
const CASES = path.join(HERE, 'split-trace-cases');

const plain = (text) => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, verbatimModuleSyntax: false } }).outputText
    .replace(/^export \{\};?\s*$/gm, '');

/** ប្រមូលប្រកាសពិតដែល `entry` ត្រូវការ ៖ ឈ្មោះក្នុង `stubs` ឈប់នៅព្រំដែន។ */
export function collectSource(tree, entry, stubs) {
    const cache = new Map();
    const moduleOf = (name) => { if (!cache.has(name)) cache.set(name, readModule(tree, name)); return cache.get(name); };
    const modules = { get: (name) => (tree.has(name) ? moduleOf(name) : undefined) };
    const taken = new Map(), order = [];
    const visit = (from, name) => {
        if (stubs.has(name)) return;
        const found = resolveName(modules, from, name);
        if (!found) return;
        const { decl } = found;
        if (decl.type) return;
        for (const one of decl.names) {
            if (taken.has(one) && taken.get(one) !== decl) throw new Error('ឈ្មោះ «' + one + '» មានពីរក្នុងកូដពិត (' + taken.get(one).file + ' · ' + decl.file + ') ➜ ដាក់ក្នុង world');
        }
        if (taken.get(decl.names[0]) === decl) return;
        for (const one of decl.names) taken.set(one, decl);
        for (const used of decl.used) if (!decl.names.includes(used)) visit(decl.file, used);
        order.push(decl);
    };
    const homes = [...tree.keys()].filter((file) => tree.get(file).includes('function ' + entry + '(') && moduleOf(file).decls.some((one) => one.names.includes(entry)));
    if (homes.length !== 1) throw new Error(entry + ' ត្រូវមានប្រកាសតែមួយ ៖ ' + (homes.join(' · ') || 'គ្មាន'));
    visit(homes[0], entry);
    return order;
}

export const textOf = (decls, change) => plain(decls.map((one) => (change?.has(one.names[0]) ? change.get(one.names[0]) : one.source)).join('\n'));

function show(value, depth = 0, seen = new Set()) {
    if (value === undefined) return 'undefined';
    if (typeof value === 'function') return 'ƒ';
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
    if (typeof value !== 'object') return JSON.stringify(String(value));
    if (seen.has(value) || depth > 8) return '…';
    if (typeof value.then === 'function') return 'promise';
    const deeper = new Set(seen).add(value), inner = (one) => show(one, depth + 1, deeper);
    if (value instanceof Error) return 'Error(' + value.message + Object.keys(value).map((key) => ' ' + key + '=' + inner(value[key])).join('') + ')';
    if (value instanceof Map) return 'Map{' + [...value].map(([key, one]) => inner(key) + '=>' + inner(one)).join(',') + '}';
    if (value instanceof Set) return 'Set{' + [...value].map(inner).join(',') + '}';
    if (Array.isArray(value)) return '[' + value.map(inner).join(',') + ']';
    return '{' + Object.keys(value).map((key) => key + ':' + inner(value[key])).join(',') + '}';
}

const isClass = (value) => typeof value === 'function' && /^class\b/.test(Function.prototype.toString.call(value));

/**
 * កំហុសដែលកើតពីពិភពក្លែងខ្លួនឯង (ឈ្មោះបាត់ · class ហៅខុស · សេណារីយ៉ូមិនចប់) ៖ កូដពីរកំណែធ្លាក់ដូចគ្នា ➜ «ដានដូចគ្នា» ដោយគ្មានផ្លូវពិតណាត្រូវបានធៀប
 * ហើយ `--mutants` រាប់សេណារីយ៉ូមិនចប់ថា «ចាប់បាន» គ្រប់កន្លែង។
 */
const WORLD_FAULT = /cannot be invoked without 'new'|is not a (?:function|constructor)|is not defined|Cannot (?:read|set) properties of|^\d+ មិនចប់$/;
const END = /^\d+ ((?:ចប់|បោះ) .*)$/s;

/** ពិភពក្លែងមួយ seed ៖ ចម្លើយគិតពី hash នៃ (seed · ឈ្មោះ · លេខការហៅ) ➜ កូដពីរកំណែទទួលចម្លើយដូចគ្នា។ */
function createWorld(seed) {
    const lines = [], counts = new Map(), waiting = [];
    const w = {
        seed, now: 1_800_000_000_000, lines, step: 0,
        roll(name) {
            const at = counts.get(name) || 0;
            counts.set(name, at + 1);
            return createHash('sha1').update(seed + '|' + name + '|' + at).digest().readUInt32BE(0) / 2 ** 32;
        },
        pick(name, ...options) { return options[Math.floor(w.roll(name) * options.length)]; },
        chance(name, share) { return w.roll(name) < share; },
        log(line) { lines.push(w.step + ' ' + line); },
        wait(ms, value) { return new Promise((resolve) => waiting.push({ at: w.now + ms, resolve: () => resolve(value) })); },
        timer(run, ms = 0) { const one = { at: w.now + ms, resolve: run }; waiting.push(one); return one; },
        cancel(one) { const at = waiting.indexOf(one); if (at >= 0) waiting.splice(at, 1); }
    };
    w.settle = async () => {
        for (let turn = 0; turn < 5000 && lines.length < 5000; turn++) {
            await new Promise((resolve) => setImmediate(resolve));
            if (!waiting.length) return;
            waiting.sort((a, b) => a.at - b.at);
            const next = waiting.shift();
            w.now = Math.max(w.now, next.at); w.step++;
            next.resolve();
        }
        w.log('មិនចប់');
    };
    return w;
}

export async function traceOf(code, one, seed) {
    const w = createWorld(seed);
    const given = one.world(w), g = {};
    for (const [name, value] of Object.entries(given)) {
        g[name] = typeof value !== 'function' || isClass(value) || one.quiet?.includes(name) ? value : function (...args) {
            w.log(name + '(' + args.map((arg) => show(arg)).join(', ') + ')');
            return value.apply(this, args);
        };
    }
    let turns = 0;
    const base = { __turn: () => { if (++turns > 5000) throw new Error('មិនចប់'); }, setTimeout: (run, ms) => w.timer(run, ms), clearTimeout: (id) => w.cancel(id), console: { log() {}, info() {}, warn: (...args) => w.log('warn ' + args.map((arg) => show(arg)).join(' ')), error: (...args) => w.log('error ' + args.map((arg) => show(arg)).join(' ')) },
        Date: class extends Date { constructor(...args) { super(...(args.length ? args : [w.now])); } static now() { return w.now; } } };
    const all = { ...base, ...g };
    const unhandled = (error) => w.log('unhandled ' + show(error));
    process.on('unhandledRejection', unhandled);
    try {
        const [entry, tools] = new Function(...Object.keys(all), code + '\nreturn [' + one.entry + ', ' + (one.tools || 'null') + '];')(...Object.values(all));
        w.tools = tools;
        const work = Promise.resolve().then(() => (one.run ? one.run(entry, w, all) : entry()));
        work.then((value) => w.log('ចប់ ' + show(value)), (error) => w.log('បោះ ' + show(error)));
        await w.settle();
        if (one.final) w.log('state ' + show(one.final(all, w)));
    } finally { process.off('unhandledRejection', unhandled); }
    return w.lines;
}

/**
 * កន្លែងដំបូងដែលដានពីរខុសគ្នា (`null` = ដូចគ្នា)។ ករណីដែលរត់ផ្លូវស្របគ្នា ប្រាប់ `lane(line)` ៖ លំដាប់ក្នុងផ្លូវមួយត្រូវដូចគ្នាគ្រប់បន្ទាត់ ហើយបន្ទាត់នីមួយៗនៅជំហានពេលដដែល
 * (លេខខាងដើមបន្ទាត់); តែផ្លូវពីរក្នុងជំហានតែមួយអាចឆ្លាស់គ្នា (`await` បន្ថែមមួយមិនប្តូរអ្វីក្រៅពីនេះ)។
 */
function firstDifference(a, b, lane) {
    const split = (lines) => { const map = new Map(); for (const line of lines) { const key = lane ? lane(line) : ''; map.set(key, [...(map.get(key) || []), line]); } return map; };
    const was = split(a), is = split(b);
    for (const key of new Set([...was.keys(), ...is.keys()])) {
        const x = was.get(key) || [], y = is.get(key) || [], at = x.findIndex((line, i) => line !== y[i]);
        if (at >= 0 || x.length !== y.length) { const i = at < 0 ? x.length : at; return { at: i, was: x[i], now: y[i] }; }
    }
    return null;
}

/** រង្វិលជុំ ឬ callback (ឧ. `Set.forEach` ដែលបន្ថែមធាតុចូលវិញ) ដែលការបំប្លែងធ្វើឲ្យមិនចប់ ➜ បោះ (⛔ មិនព្យួរឧបករណ៍ · មិនអស់អង្គចងចាំ)។ */
const LOOPS = new Set([ts.SyntaxKind.WhileStatement, ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.DoStatement]);
function guardLoops(source) {
    const file = ts.createSourceFile('m.ts', source, ts.ScriptTarget.Latest, true), at = [];
    (function visit(node) {
        const body = LOOPS.has(node.kind) ? node.statement : ts.isArrowFunction(node) ? node.body : null;
        if (body && ts.isBlock(body)) at.push(body.getStart(file) + 1);
        ts.forEachChild(node, visit);
    })(file);
    return at.sort((a, b) => b - a).reduce((text, one) => text.slice(0, one) + ' __turn();' + text.slice(one), source);
}

/** បំប្លែងតួ `entry` ម្តងមួយកន្លែង។ */
export function mutantsOf(source) {
    const file = ts.createSourceFile('m.ts', source, ts.ScriptTarget.Latest, true), out = [];
    const put = (node, next, what) => out.push({ what, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, was: node.getText(file).split('\n')[0].slice(0, 100),
        source: source.slice(0, node.getStart(file)) + next + source.slice(node.end) });
    (function visit(node) {
        if (ts.isIfStatement(node)) put(node.expression, '!(' + node.expression.getText(file) + ')', 'ត្រឡប់ if');
        if (ts.isConditionalExpression(node)) put(node.condition, '!(' + node.condition.getText(file) + ')', 'ត្រឡប់ ?:');
        if (ts.isExpressionStatement(node)) put(node, ';', 'លុប');
        if (ts.isBinaryExpression(node) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken].includes(node.operatorToken.kind)) {
            const text = node.getText(file), left = node.left.getText(file);
            put(node, '(' + left + ')', 'កាត់ខាងស្តាំ'); put(node, '(' + text.slice(node.right.getStart(file) - node.getStart(file)) + ')', 'កាត់ខាងឆ្វេង');
        }
        ts.forEachChild(node, visit);
    })(file);
    return out;
}

export async function compareCase(before, after, one, { seeds = 300, mutants = false } = {}) {
    const names = new Set(Object.keys(one.world(createWorld(0))));
    const old = collectSource(before, one.entry, names), now = collectSource(after, one.entry, names);
    const oldCode = textOf(old), newCode = textOf(now);
    const differ = [], traces = [];
    for (let seed = 1; seed <= seeds; seed++) {
        const a = await traceOf(oldCode, one, seed);
        traces.push(a);
        if (oldCode === newCode) continue;
        const b = await traceOf(newCode, one, seed);
        const gap = firstDifference(a, b, one.lane);
        if (gap) differ.push({ seed, ...gap });
    }
    const result = { differ, distinct: new Set(traces.map((lines) => lines.join('\n'))).size, lines: traces.reduce((sum, lines) => sum + lines.length, 0), real: old.map((decl) => decl.names[0]),
        ends: [...new Set(traces.flatMap((lines) => lines.map((line) => END.exec(line)?.[1]).filter(Boolean)))].sort(), broken: [...new Set(traces.flat().filter((line) => WORLD_FAULT.test(line)))] };
    if (!mutants) return result;
    const target = old.find((decl) => decl.names.includes(one.entry));
    result.survivors = []; result.mutants = 0;
    for (const mutant of mutantsOf(target.source)) {
        result.mutants++;
        let caught = false, code;
        try { code = textOf(old, new Map([[one.entry, guardLoops(mutant.source)]])); } catch { continue; }
        for (let seed = 1; seed <= seeds && !caught; seed++) {
            try { caught = !!firstDifference(traces[seed - 1], await traceOf(code, one, seed), one.lane); } catch { caught = true; }
        }
        if (!caught) result.survivors.push(mutant);
    }
    return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
    const flag = (name) => process.argv.find((one) => one.startsWith('--' + name + '='))?.slice(name.length + 3);
    const refs = process.argv.slice(2).filter((one) => !one.startsWith('--'));
    if (!refs.length) { console.error('ប្រើ ៖ split-trace.mjs <មុន> [<ក្រោយ>] [--case=…] [--seeds=…] [--mutants]'); process.exit(2); }
    const wanted = flag('case')?.split(','), names = (existsSync(CASES) ? readdirSync(CASES) : []).filter((name) => name.endsWith('.mjs')).map((name) => name.slice(0, -4));
    for (const name of wanted || []) if (!names.includes(name)) { console.error('គ្មានករណី ' + name); process.exit(2); }
    const before = commitTree(refs[0]), after = refs[1] ? commitTree(refs[1]) : checkoutTree();
    let bad = 0;
    for (const name of wanted || names) {
        const { default: one } = await import(pathToFileURL(path.join(CASES, name + '.mjs')).href);
        const result = await compareCase(before, after, one, { seeds: Number(flag('seeds') || 300), mutants: process.argv.includes('--mutants') });
        if (process.argv.includes('--real')) console.log('  កូដពិត ៖ ' + result.real.join(' · '));
        for (const one of result.differ.slice(0, 5)) console.error('  FAIL  ' + name + ' seed ' + one.seed + ' បន្ទាត់ ' + one.at + '\n    មុន   ៖ ' + one.was + '\n    ក្រោយ ៖ ' + one.now);
        for (const line of result.broken.slice(0, 5)) console.error('  FAIL  ' + name + ' ពិភពក្លែងខូច ៖ ' + line);
        for (const one of result.survivors || []) console.log('  មិនចាប់ ៖ ' + one.line + ' ' + one.what + ' ៖ ' + one.was);
        console.log((result.differ.length || result.broken.length ? '❌ ' : '✅ ') + name + ' ៖ ' + one.entry + ' · ' + result.distinct + ' ដានខុសៗគ្នា · ' + result.lines + ' ព្រឹត្តិការណ៍ · លទ្ធផល ' + result.ends.length + ' បែប · ខុស ' + result.differ.length
            + (result.mutants ? ' · ចាប់ការបំប្លែង ' + (result.mutants - result.survivors.length) + '/' + result.mutants : ''));
        if (result.differ.length || result.broken.length) bad++;
    }
    process.exit(bad ? 1 : 0);
}
