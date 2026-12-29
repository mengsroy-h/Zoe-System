/**
 * ⛔ `src/domain` (ច្បាប់លុយ) · `src/services` · `src/features` ឆ្លង type តឹងម្តងមួយឯកសារ (សំណើម្ចាស់គម្រោង)។
 *
 * ឯកសារខ្លះទាញ import រាប់រយឯកសារ ➜ ដាក់ក្នុង `tsconfig.domain-strict.json` ត្រង់ៗ នឹងរាប់កំហុសរបស់ App ទាំងមូល។
 * ឧបករណ៍នេះបើកជម្រើសតឹងដដែល (អានពី tsconfig នោះ) តែ **រាប់កំហុសតែក្នុងឯកសារដែលជ្រើស** ៖ គ្រប់ឯកសារក្នុងថតទាំងបី (`STRICT_DIRS`)
 * លើកលែង `PENDING` ➜ ឯកសារថ្មីត្រូវតឹងដោយស្វ័យប្រវត្តិ។ `PENDING` រួញបាន តែរីកមិនបាន ៖ ឯកសារដែលលែងមានកំហុសត្រូវដកចេញ ⛔ កុំបន្ថែមឈ្មោះចូល។
 *
 * ⛔ `any` · `!` · `@ts-ignore` លាក់កំហុសជំនួសឲ្យការកែវា ➜ ក្រហមដែរ។ `ANY_ALLOWED` ជាចំនួន `any` ចាស់ដែលមានហេតុ ៖ រួញបាន តែរីកមិនបាន។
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
export const STRICT_DIRS = ['domain', 'services', 'features'];
const CONFIG = posix(path.resolve(HERE, '../tsconfig.domain-strict.json'));
const STRICT_FLAGS = ['strictNullChecks', 'noImplicitAny', 'useUnknownInCatchVariables'];

const ZTO_LOCKED = 'តំបន់ចាក់សោ ZTO (CLAUDE.md «Locked zone — ZTO» · tests/zto-lock.test.ts) ៖ កែតែពេលម្ចាស់គម្រោងស្នើផ្ទាល់';
const NOT_YET = 'មិនទាន់ធ្វើ';

/** ឈ្មោះ ➜ ហេតុផល។ @type {Record<string, string>} */
export const PENDING = {
    'services/zto-shop-sweep': ZTO_LOCKED,
    'services/zto-sweep-lane': ZTO_LOCKED,
    'features/auto-lookup': ZTO_LOCKED,
    'features/lookup-api': ZTO_LOCKED,
    'features/zto-list-sync': ZTO_LOCKED,
    'features/zto-palm-login': ZTO_LOCKED,
    'features/zto-status': ZTO_LOCKED,
    ...Object.fromEntries([
        'services/supabase-rtdb',
        'services/supabase-sdk',
        'services/supabase-transport',
        'features/account',
        'features/app-lock',
        'features/auth',
        'features/barcode-ops',
        'features/barcode-origin',
        'features/batch-scan',
        'features/biometric',
        'features/clear-history',
        'features/config-qr',
        'features/config',
        'features/customer-table-prefetch',
        'features/customer-table',
        'features/daily-stats',
        'features/data-source',
        'features/entry-ops',
        'features/exchange-rate',
        'features/export',
        'features/health-advice',
        'features/health-check',
        'features/health-database-read',
        'features/license-invitations',
        'features/license',
        'features/locker-assign',
        'features/locker',
        'features/login-memory',
        'features/lookup-config',
        'features/monthly-report',
        'features/next-step',
        'features/notifications',
        'features/origin-probe',
        'features/palm-sign-outbox',
        'features/parcel-windows',
        'features/password-memory',
        'features/pending-writes',
        'features/phone-suggest',
        'features/phone-view',
        'features/pin-change',
        'features/pin',
        'features/protected-edits',
        'features/push',
        'features/restore',
        'features/scan-action',
        'features/scan-queue',
        'features/scan-remove',
        'features/session',
        'features/sheet-import-validation',
        'features/sheet-import',
        'features/sheet-list-pull',
        'features/shop-device',
        'features/shop-expiry',
        'features/stats-modals',
        'features/trash',
        'features/zto-final-marks',
        'features/zto-palm-sign',
        'features/zto-restore-status',
        'features/zto-returned'
    ].map((name) => [name, NOT_YET]))
};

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

/** `overlay` ៖ អត្ថបទជំនួសតាមឈ្មោះ `ថត/ឯកសារ` (`null` = គ្មានឯកសារ) · `parsed` ៖ ឯកសារដែល parse រួច ប្រើរួមគ្នារវាងការរត់។ */
export function inspectDomainStrict({ overlay = {}, pending = PENDING, anyAllowed = ANY_ALLOWED, options = strictOptions(), parsed = new Map() } = {}) {
    const names = new Set(STRICT_DIRS.flatMap((dir) => fs.readdirSync(SRC + dir).filter((file) => file.endsWith('.ts')).map((file) => dir + '/' + file.slice(0, -3))));
    for (const [name, text] of Object.entries(overlay)) if (text === null) names.delete(name); else names.add(name);
    const chosen = [...names].filter((name) => !Object.hasOwn(pending, name)).sort();
    const problems = [];
    for (const flag of STRICT_FLAGS) if (options[flag] !== true) problems.push(`tsconfig.domain-strict.json មិនបើក ${flag}`);
    for (const [name, why] of Object.entries(pending)) {
        if (!names.has(name)) problems.push(`PENDING មាន ${name} តែ src/${name}.ts គ្មាន ➜ លុបចេញពីបញ្ជី`);
        if (!why) problems.push(`PENDING មាន ${name} តែគ្មានហេតុផល`);
    }
    for (const name of Object.keys(anyAllowed)) if (!chosen.includes(name)) problems.push(`ANY_ALLOWED មាន ${name} តែវាមិនមែនឯកសារដែលពិនិត្យ`);
    for (const dir of STRICT_DIRS) if (!chosen.some((name) => name.startsWith(dir + '/'))) problems.push(`រកមិនឃើញឯកសារ src/${dir} ដែលត្រូវពិនិត្យ`);
    // ⛔ ការកំណត់ខុស ➜ លទ្ធផល type គ្មានន័យ ៖ ប្រាប់ភ្លាម មុន compile។
    if (problems.length) return { chosen, problems };

    const textOf = (file) => file.startsWith(SRC) ? overlay[file.slice(SRC.length, -3)] : undefined;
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
    const program = ts.createProgram([...[...names].map((name) => SRC + name + '.ts'), ...types], options, host);
    for (const issue of [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()]) problems.push(ts.flattenDiagnosticMessageText(issue.messageText, ' '));
    for (const name of chosen) {
        const source = program.getSourceFile(SRC + name + '.ts');
        if (!source) { problems.push(`អាន src/${name}.ts មិនបាន`); continue; }
        for (const issue of [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]) {
            const { line } = source.getLineAndCharacterOfPosition(issue.start ?? 0);
            problems.push(`src/${name}.ts:${line + 1} TS${issue.code} ${ts.flattenDiagnosticMessageText(issue.messageText, ' ')}`);
        }
        const hidden = hiddenErrors(source);
        hidden.other.forEach((spot) => problems.push(`src/${name}.ts:${spot.line} ${spot.what} លាក់កំហុស type ➜ ដាក់ type ឬពិនិត្យតម្លៃជំនួស`));
        const allowed = anyAllowed[name]?.count || 0;
        if (hidden.any.length > allowed) problems.push(`src/${name}.ts បន្ទាត់ ${hidden.any.map((spot) => spot.line).join(', ')} ៖ any ${hidden.any.length} (អនុញ្ញាត ${allowed}) ➜ ប្រើ unknown ឬ interface`);
        if (hidden.any.length < allowed) problems.push(`src/${name}.ts នៅសល់ any ${hidden.any.length} ➜ បន្ថយ ANY_ALLOWED ពី ${allowed}`);
    }
    // ⛔ ឯកសារក្នុង PENDING ដែលលែងមានកំហុស ➜ ដកចេញ (បញ្ជីរួញ) មិនមែនទុកវាឲ្យធូរវិញ។
    for (const name of Object.keys(pending)) {
        const source = program.getSourceFile(SRC + name + '.ts');
        const hidden = source && hiddenErrors(source);
        if (source && !hidden.any.length && !hidden.other.length && !program.getSemanticDiagnostics(source).length) problems.push(`src/${name}.ts តឹងរួច ➜ លុបចេញពី PENDING`);
    }
    return { chosen, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const { chosen, problems } = inspectDomainStrict();
    if (problems.length) {
        console.error(`⛔ domain-strict ៖ ${problems.length} បញ្ហា\n  ` + problems.join('\n  '));
        process.exit(1);
    }
    const left = Object.keys(PENDING);
    console.log(`✅ domain-strict ៖ ${chosen.length} ឯកសារក្នុង src/${STRICT_DIRS.join(' · src/')} ឆ្លង type តឹង · ${left.length ? `នៅសល់ ${left.length} (${left.join(' · ')})` : 'គ្មានឯកសារលើកលែង'}`);
}
