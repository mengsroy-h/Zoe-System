/**
 * ⛔ កូដ App ទាំងអស់ក្នុង `STRICT_DIRS` (រួមថតរង និង `.tsx`) ឆ្លង type តឹង ដោយគ្មានឯកសារលើកលែង (សំណើម្ចាស់គម្រោង)។
 *
 * `ZoeW/tsconfig.app.json` បើកជម្រើសតឹងសកល ➜ `tsc -b` ចាប់កំហុសរួចហើយ។ ឧបករណ៍នេះចាប់អ្វីដែល `tsc` មិនប្រាប់ ៖
 *
 *  ១. ជម្រើសតឹងណាមួយត្រូវបានបិទវិញ (`STRICT_FLAGS`)។
 *  ២. `any` · `!` · `@ts-ignore` លាក់កំហុសជំនួសឲ្យការកែវា។ `ANY_ALLOWED` ជាចំនួន `any` ចាស់ដែលមានហេតុ ៖ រួញបាន តែរីកមិនបាន។
 *  ៣. `inspectNextStrict()` ៖ ជម្រើសដែលកំពុងដាក់ចូលបន្តិចម្តងៗ (`NEXT_FLAGS`)។ ឯកសារក្រៅ `NEXT_PENDING` ត្រូវស្អាត ➜ ឯកសារថ្មីតឹងដោយស្វ័យប្រវត្តិ;
 *     ចំនួនក្នុងបញ្ជីរួញបាន តែរីកមិនបាន ⛔ កុំបន្ថែមឈ្មោះ ឬដំឡើងចំនួន។
 *
 * រត់ ៖ `npm --prefix ZoeW run typecheck` (CI រត់វាតាម `zoew-suite`)។
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ts = createRequire(path.join(HERE, '../../../../ZoeW/package.json'))('typescript');
const posix = (file) => file.replace(/\\/g, '/');
const APP = posix(path.resolve(HERE, '../../../../ZoeW'));
const SRC = APP + '/src/';
export const STRICT_DIRS = ['app', 'core', 'domain', 'features', 'platform', 'services', 'sw', 'ui'];
const CONFIG = APP + '/tsconfig.app.json';
export const STRICT_FLAGS = ['strict', 'strictNullChecks', 'noImplicitAny', 'useUnknownInCatchVariables', 'noFallthroughCasesInSwitch', 'noImplicitOverride', 'noUnusedLocals', 'noUnusedParameters'];
/** ជម្រើសដែល `strict` បើកជំនួស ៖ បិទតែពេលសរសេរ `false` ត្រង់ៗ។ */
const STRICT_FAMILY = ['strictNullChecks', 'noImplicitAny', 'useUnknownInCatchVariables'];
export const NEXT_FLAGS = ['noUncheckedIndexedAccess', 'exactOptionalPropertyTypes'];

/** ឯកសារ ➜ ចំនួនកំហុសក្រោម `NEXT_FLAGS`។ ⛔ រួញបាន តែរីកមិនបាន។ @type {Record<string, number>} */
export const NEXT_PENDING = JSON.parse(fs.readFileSync(path.join(HERE, 'strict-next-pending.json'), 'utf8'));

export const ANY_ALLOWED = {
    'domain/registry-purge-proof': { count: 1, why: 'registryPurgeReceiptValid() ពិនិត្យរូបរាងទិន្នន័យឆៅដោយខ្លួនឯង' },
    'domain/scan-protocol': { count: 2, why: 'scanOperationValid() ពិនិត្យរូបរាងដោយខ្លួនឯង · scanConfirmedBarcodes() ឲ្យ features/export.ts អានចំនួនប្រាក់' }
};

export function strictOptions(configFile = CONFIG) {
    const read = ts.readConfigFile(configFile, ts.sys.readFile);
    if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, ' '));
    const { options } = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(configFile), undefined, configFile);
    return { ...options, noEmit: true, composite: false, incremental: false, tsBuildInfoFile: undefined };
}

function hiddenErrors(source) {
    const found = { any: [], other: [] };
    const at = (node, what) => ({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, what });
    const visit = (node) => {
        if (node.kind === ts.SyntaxKind.AnyKeyword) found.any.push(at(node, 'any'));
        if (ts.isNonNullExpression(node)) found.other.push(at(node, 'សញ្ញា ! (non-null)'));
        if ((ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) && node.exclamationToken) found.other.push(at(node, 'សញ្ញា ! (definite)'));
        ts.forEachChild(node, visit);
    };
    visit(source);
    source.text.split('\n').forEach((line, index) => {
        const match = line.match(/@ts-(ignore|expect-error|nocheck)/);
        if (match) found.other.push({ line: index + 1, what: match[0] });
    });
    return found;
}

const nameOf = (file) => file.replace(/\.tsx?$/, '');

/** `overlay` ៖ អត្ថបទជំនួសតាមឈ្មោះ `ថត/ឯកសារ` (`null` = គ្មានឯកសារ · ឯកសារថ្មីជា `.ts` បើឈ្មោះគ្មាន `.tsx`) · `parsed` ៖ ឯកសារដែល parse រួច ប្រើរួមគ្នារវាងការរត់។ */
function compileApp({ overlay = {}, options, parsed = new Map() }) {
    const files = new Map(STRICT_DIRS.flatMap((dir) => fs.readdirSync(SRC + dir, { recursive: true }).map((file) => dir + '/' + posix(file))
        .filter((file) => /\.tsx?$/.test(file)).map((file) => [nameOf(file), file])));
    const texts = new Map();
    for (const [key, text] of Object.entries(overlay)) {
        const name = nameOf(key);
        texts.set(name, text);
        if (text === null) files.delete(name); else if (!files.has(name)) files.set(name, key === name ? name + '.ts' : key);
    }
    const textOf = (file) => file.startsWith(SRC) ? texts.get(nameOf(file.slice(SRC.length))) : undefined;
    const program = () => {
        const host = ts.createCompilerHost(options, true);
        const readSource = host.getSourceFile.bind(host);
        const exists = host.fileExists.bind(host);
        host.fileExists = (file) => { const text = textOf(posix(file)); return text === undefined ? exists(file) : text !== null; };
        host.getSourceFile = (file, ...rest) => {
            const text = textOf(posix(file));
            if (text === null) return undefined;
            if (text !== undefined) return ts.createSourceFile(file, text, rest[0], true);
            if (!parsed.has(file)) parsed.set(file, readSource(file, ...rest));
            return parsed.get(file);
        };
        const types = ts.sys.readDirectory(APP + '/src/types', ['.ts']);
        return ts.createProgram([...[...files.values()].map((file) => SRC + file), ...types], options, host);
    };
    return { files, chosen: [...files.keys()].sort(), program };
}

const flagIsOn = (options, flag) => STRICT_FAMILY.includes(flag) ? options.strict === true && options[flag] !== false : options[flag] === true;

const optionProblems = (program) => [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()].map((issue) => ts.flattenDiagnosticMessageText(issue.messageText, ' '));

function fileProblems(program, source, file) {
    return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)].map((issue) => {
        const { line } = source.getLineAndCharacterOfPosition(issue.start ?? 0);
        return `src/${file}:${line + 1} TS${issue.code} ${ts.flattenDiagnosticMessageText(issue.messageText, ' ')}`;
    });
}

export function inspectDomainStrict({ overlay = {}, anyAllowed = ANY_ALLOWED, options = strictOptions(), parsed } = {}) {
    const { files, chosen, program: build } = compileApp({ overlay, options, parsed });
    const problems = [];
    for (const flag of STRICT_FLAGS) if (!flagIsOn(options, flag)) problems.push(`ZoeW/tsconfig.app.json មិនបើក ${flag}`);
    for (const name of Object.keys(anyAllowed)) if (!files.has(name)) problems.push(`ANY_ALLOWED មាន ${name} តែវាមិនមែនឯកសារដែលពិនិត្យ`);
    for (const dir of STRICT_DIRS) if (!chosen.some((name) => name.startsWith(dir + '/'))) problems.push(`រកមិនឃើញឯកសារ src/${dir} ដែលត្រូវពិនិត្យ`);
    // ⛔ ការកំណត់ខុស ➜ លទ្ធផល type គ្មានន័យ ៖ ប្រាប់ភ្លាម មុន compile។
    if (problems.length) return { chosen, problems };

    const program = build();
    problems.push(...optionProblems(program));
    for (const name of chosen) {
        const file = files.get(name);
        const source = program.getSourceFile(SRC + file);
        if (!source) { problems.push(`អាន src/${file} មិនបាន`); continue; }
        problems.push(...fileProblems(program, source, file));
        const hidden = hiddenErrors(source);
        hidden.other.forEach((spot) => problems.push(`src/${file}:${spot.line} ${spot.what} លាក់កំហុស type ➜ ដាក់ type ឬពិនិត្យតម្លៃជំនួស`));
        const allowed = anyAllowed[name]?.count || 0;
        if (hidden.any.length > allowed) problems.push(`src/${file} បន្ទាត់ ${hidden.any.map((spot) => spot.line).join(', ')} ៖ any ${hidden.any.length} (អនុញ្ញាត ${allowed}) ➜ ប្រើ unknown ឬ interface`);
        if (hidden.any.length < allowed) problems.push(`src/${file} នៅសល់ any ${hidden.any.length} ➜ បន្ថយ ANY_ALLOWED ពី ${allowed}`);
    }
    return { chosen, problems };
}

/** ជម្រើសដែលកំពុងដាក់ចូល ៖ `clean` = ឯកសារស្អាត · `counts` = កំហុសដែលនៅសល់តាមឯកសារ។ */
export function inspectNextStrict({ overlay = {}, pending = NEXT_PENDING, parsed } = {}) {
    const options = { ...strictOptions(), ...Object.fromEntries(NEXT_FLAGS.map((flag) => [flag, true])) };
    const { files, chosen, program: build } = compileApp({ overlay, options, parsed });
    const program = build();
    const problems = optionProblems(program);
    const counts = {};
    let clean = 0;
    for (const name of chosen) {
        const file = files.get(name);
        const source = program.getSourceFile(SRC + file);
        if (!source) { problems.push(`អាន src/${file} មិនបាន`); continue; }
        const found = fileProblems(program, source, file);
        const allowed = pending[name] || 0;
        if (found.length) counts[name] = found.length; else clean++;
        if (found.length > allowed) problems.push(`src/${file} ៖ ${NEXT_FLAGS.join(' · ')} មាន ${found.length} កំហុស (អនុញ្ញាត ${allowed})\n    ` + found.join('\n    '));
        if (found.length < allowed) problems.push(`src/${file} នៅសល់ ${found.length} ➜ បន្ថយ strict-next-pending.json ពី ${allowed}`);
    }
    for (const name of Object.keys(pending)) if (!files.has(name)) problems.push(`strict-next-pending.json មាន ${name} តែឯកសារ src/${name} គ្មាន ➜ លុបចេញ`);
    return { clean, counts, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const parsed = new Map();
    const { chosen, problems } = inspectDomainStrict({ parsed });
    const next = problems.length ? { clean: 0, counts: {}, problems: [] } : inspectNextStrict({ parsed });
    problems.push(...next.problems);
    if (problems.length) {
        console.error(`⛔ domain-strict ៖ ${problems.length} បញ្ហា\n  ` + problems.join('\n  '));
        process.exit(1);
    }
    console.log(`✅ domain-strict ៖ ${chosen.length} ឯកសារក្នុង src/${STRICT_DIRS.join(' · src/')} ឆ្លង type តឹង គ្មានឯកសារលើកលែង · ${NEXT_FLAGS.join(' + ')} ៖ ស្អាត ${next.clean} · នៅសល់ ${Object.keys(next.counts).length} ឯកសារ`);
}
