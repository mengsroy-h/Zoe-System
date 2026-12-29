// @vitest-environment node
/**
 * ⛔ សោរចនាសម្ព័ន្ធ ZoeW ៖ កូដមិនអាក្រក់ជាងថ្ងៃដាក់សោ (សំណើម្ចាស់គម្រោង)។ អាន `ZoeW/src` តាម TypeScript AST។
 *
 *   ១. `src/domain` (ច្បាប់លុយ) និង `src/services` មិន import ពី `src/app` · `src/features` · `src/ui` លើសពី `DOMAIN_UPWARD` និង
 *      `SERVICES_UPWARD`។ អ្វីដែលត្រូវហៅឡើងលើ ➜ `src/core/app-calls.ts` (ស្រទាប់ App ចុះឈ្មោះមុន render · `app-calls.test.ts`)។
 *      ចាក់សោដល់ឈ្មោះ ៖ ឈ្មោះថ្មីពីឯកសារដែលអនុញ្ញាតរួច ក៏ជា import ថ្មី។
 *   ២. គ្មាន function ថ្មីវែងលើស `MAX_LINES` បន្ទាត់ (រាប់ពីបន្ទាត់ដើមដល់ `}` · រាប់ function ខាងក្នុងដែរ)។
 *      function ចាស់ក្នុង `OLD_LONG` វែងប៉ុណ្ណាក៏បាន ➜ ការកែកំហុសក្នុងវាមិនជាប់។
 *
 *   ៣. `src/core` មិន import កូដពីស្រទាប់លើវាទាល់តែសោះ (`import type` តាម `CORE_TYPES` ប៉ុណ្ណោះ ព្រោះបាត់ពេល build)។
 *   ៤. វង់ជុំ import មិនធំជាង `LOOPS` ៖ វដ្តចាស់ទទួលយក (`docs/zoew/ARCHITECTURE.md` ផ្នែក ២) តែវដ្តថ្មី ឬរីក ➜ ក្រហម។
 *   ៥. ចំនួន `as` (មិនរាប់ `as const`) ក្នុងស្រទាប់នីមួយៗមិនលើស `CASTS` ៖ តម្លៃដែលមិនស្គាល់រូបរាង ➜ `src/core/check.ts`
 *      (`fieldsOf` · `isRecord` · `must`) ឬមុខអាន `src/services/supabase-wire.ts` ដែលពិនិត្យតម្លៃពិត។
 *   ៦. កូដលុយមិនបង្ហាញសារដោយខ្លួនឯង ៖ `src/domain/**` និង `MONEY_SERVICES` ត្រឡប់លទ្ធផល ឬរាយ `MoneyOutcome`
 *      (`src/core/money-outcome.ts`)។ អក្សរដែលអ្នកប្រើឃើញនៅ `src/features/money-messages.ts` តែមួយកន្លែង។
 *   ៧. ការពិនិត្យពាក្យដែលស្គាល់ប្រៀបធៀបតម្លៃផ្ទាល់ (`===` · `.some((known) => known === v)`) ៖ `[…].includes(String(v))` ឲ្យ `['palm']` ឆ្លងជា `'palm'`។
 *
 * ⛔ បញ្ជីទាំងនេះរួញបាន តែរីកមិនបាន (`START`)។ របស់ដែលលែងមានក្នុងកូដ ត្រូវលុបចេញពីបញ្ជីក្នុង PR ដដែល។
 *    ប្តូរឈ្មោះ ឬផ្លាស់ទី function ចាស់ ➜ ប្តូរឈ្មោះក្នុងបញ្ជី (ចំនួនដដែល)។
 * `RELEASE_LINES` ៖ function ចាស់ចេញពីបញ្ជីពេលបំបែកដល់ ១៥០ ឬតិចជាង — កែឲ្យខ្លីបន្តិចពី ២០៥ មក ១៩៨ មិនធ្វើឲ្យក្រហម ហើយកែវិញមិនជាប់។
 *    ដោយហេតុដដែល function ខាងក្នុងនៃ function ចាស់ ដែលវែងជាង ១៥០ រួចហើយ ក៏នៅក្នុងបញ្ជី។
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const posix = (file: string) => file.replace(/\\/g, '/');
const APP = posix(path.resolve(__dirname, '../../../../ZoeW'));
const SRC = APP + '/src/';
const MAX_LINES = 200;
const RELEASE_LINES = 150;
const UPPER_LAYER = /^(app|features|ui)\//;
const START = { domain: { files: 0, imports: 0, names: 0 }, services: { files: 1, imports: 5, names: 9 }, functions: 21 };

type Allowed = Record<string, { names: string[]; why: string }>;

const DOMAIN_UPWARD: Record<string, Allowed> = {};

const SERVICES_UPWARD: Record<string, Allowed> = {
    'services/palm-sign-transport.ts': {
        'features/barcode-ops.ts': { names: ['applyBarcodeCloseChange'], why: 'Sign បានភស្តុតាង ➜ បិទ barcode តាមផ្លូវលុយដដែលនឹងការបិទដោយដៃ' },
        'features/device-info.ts': { names: ['deviceCloserKey'], why: 'ឈ្មោះឧបករណ៍ដែលបិទ ត្រូវដូចគ្នានឹងការបិទដោយដៃ' },
        'features/lookup-api.ts': { names: ['addZtoIdentityHeader', 'buildLookupRequestHeaders'], why: 'header របស់សំណើ ZTO នៅក្នុងឯកសារជាប់សោ (`zto-lock`)' },
        'features/zto-palm-login.ts': {
            names: ['ZTO_BRANCH_UNSET_TEXT', 'palmRefreshHeld', 'ztoBranchUnsetReason'],
            why: 'ស្ថានភាពចូល Palm នៅក្នុងឯកសារជាប់សោ (`zto-lock`)'
        },
        'features/zto-status.ts': { names: ['setZtoPickupVerdict', 'ztoSignedTimeMillis'], why: 'សាលក្រម ZTO នៅក្នុងឯកសារជាប់សោ (`zto-lock`)' }
    }
};

const CORE_ABOVE = /^(app|features|ui|domain|services|platform|sw)\//;
const CORE_TYPES: Record<string, string[]> = {
    'core/app-calls.ts': ['app/refs.ts', 'domain/parcel.ts', 'services/backend-types.ts', 'services/scan-import-proof.ts', 'ui/view-types.ts'],
    'core/backend-scope.ts': ['services/backend-types.ts'],
    'core/local-logout-intent.ts': ['services/backend-types.ts'],
    'core/shop-scope.ts': ['services/backend-types.ts'],
    'core/state.ts': ['domain/parcel.ts', 'domain/phone-match.ts', 'domain/statistics.ts', 'features/customer-table.ts', 'services/backend-types.ts', 'ui/view-types.ts'],
    'core/view-state.ts': ['ui/view-types.ts']
};
const LOOPS = [42, 4, 4, 3, 2, 2, 2];

const CASTS: Record<string, number> = { app: 65, core: 28, domain: 56, features: 245, platform: 13, services: 219, sw: 3, ui: 3 };

const LAYERS: Record<string, Record<string, Allowed>> = { domain: DOMAIN_UPWARD, services: SERVICES_UPWARD };

const OLD_LONG: Record<string, string> = {
    'app/behaviors/chrome-autohide.ts › setupChromeAutoHide': 'តំបន់ហាម (`forbidden-zone-lock`)',
    'app/behaviors/pull-to-refresh.ts › setupIOSPullToRefresh': 'តំបន់ហាម (`forbidden-zone-lock`)',
    'domain/cleanup.ts › claimAndCleanupItem': 'សម្អាតមួយកញ្ចប់ ៖ claim ➜ ធុងសំរាម ➜ លុយ',
    'domain/cleanup.ts › claimAndCleanupItem › finishCleanup': 'ខាងក្នុង ៖ ជំហានក្រោយ claim ចុះ',
    'domain/pickup.ts › pickupIntentTracker': 'តាមដានការបិទមួយរហូតមានភស្តុតាង',
    'features/auto-lookup.ts › attemptAutoLookup': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'features/barcode-ops.ts › applyBarcodeCloseChange': 'បិទ/បើក barcode មួយ',
    'features/entry-ops.ts › toggleCloseStatus': 'បិទ/បើកកញ្ចប់ទាំងមូល',
    'features/scan-action.ts › addOrUpdateEntry': 'រក្សាទុកការស្កេន',
    'features/scan-queue.ts › importScanQueue': 'បញ្ចូលជួរស្កេន',
    'features/zto-list-sync.ts › fetchZtoPalmListAllPages': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'features/zto-list-sync.ts › importZtoListRows': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'features/zto-status.ts › runZtoStatusSweep': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'services/native-write-recovery.ts › createNativeWriteRecovery': 'closure នៃ journal សង្គ្រោះ Firebase',
    'services/supabase-transaction.ts › runTransaction': 'transaction របស់ Supabase',
    'services/supabase-transaction.ts › runTransaction › run': 'ខាងក្នុង ៖ តួរបស់ transaction',
    'services/supabase-write-recovery.ts › recoverWrites': 'សង្គ្រោះការសរសេររបស់ Supabase',
    'services/supabase-write-recovery.ts › recoverWrites › running': 'ខាងក្នុង ៖ ជុំសង្គ្រោះមួយ',
    'services/supabase-sdk.ts › createAuth': 'closure នៃការចូលគណនី Supabase',
    'services/supabase-sdk.ts › createSupabaseSdk': 'closure នៃ SDK Supabase',
    'services/supabase-transport.ts › createSupabaseTransport': 'closure នៃ HTTP និង realtime Supabase'
};

type Tree = Map<string, string>;
type Import = { from: string; to: string; names: string[]; line: number };
type Fn = { key: string; line: number; lines: number };

const { options: tsOptions } = ts.parseJsonConfigFileContent(
    ts.readConfigFile(APP + '/tsconfig.app.json', ts.sys.readFile).config, { ...ts.sys, readDirectory: () => [] }, APP);

const REAL: Tree = new Map(readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
    .map((entry) => posix(path.join(entry.parentPath, entry.name)))
    .map((file) => [file.slice(SRC.length), readFileSync(file, 'utf8')]));

function parse(rel: string, text: string) {
    return ts.createSourceFile(SRC + rel, text, ts.ScriptTarget.Latest, true);
}

const lineOf = (file: ts.SourceFile, at: number) => file.getLineAndCharacterOfPosition(at).line + 1;

function resolveInSrc(tree: Tree, from: string, specifier: string): string | null {
    const has = (file: string) => file.startsWith(SRC) && tree.has(file.slice(SRC.length));
    const found = ts.resolveModuleName(specifier.replace(/[?#].*$/, ''), SRC + from, tsOptions, {
        fileExists: has,
        readFile: (file) => (has(file) ? tree.get(file.slice(SRC.length)) : undefined)
    }).resolvedModule;
    return found ? posix(found.resolvedFileName).slice(SRC.length) : null;
}

const exported = (list: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>) => list.map((one) => (one.propertyName || one.name).text);

function importedNames(node: ts.Node): { specifier: ts.Node | undefined; names: string[] } | null {
    if (ts.isImportDeclaration(node)) {
        const clause = node.importClause, bindings = clause?.namedBindings;
        const names = [
            ...(clause?.name ? ['default'] : []),
            ...(bindings ? (ts.isNamespaceImport(bindings) ? ['*'] : exported(bindings.elements)) : [])
        ];
        return { specifier: node.moduleSpecifier, names: names.length ? names : ['(គ្មានឈ្មោះ)'] };
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        const clause = node.exportClause;
        return { specifier: node.moduleSpecifier, names: clause && ts.isNamedExports(clause) ? exported(clause.elements) : ['*'] };
    }
    if (ts.isImportTypeNode(node)) {
        return { specifier: ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined, names: [node.qualifier?.getText() || '*'] };
    }
    if (ts.isExternalModuleReference(node)) return { specifier: node.expression, names: ['*'] };
    if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) {
            return { specifier: node.arguments[0], names: ['*'] };
        }
        if (/^import\.meta\.glob/.test(callee.getText())) return { specifier: undefined, names: ['*'] };
    }
    return null;
}

function layerImports(tree: Tree, layer: string) {
    const all: Import[] = [], unread: string[] = [];
    for (const [rel, text] of tree) {
        if (!rel.startsWith(layer + '/')) continue;
        const file = parse(rel, text);
        const visit = (node: ts.Node) => {
            const found = importedNames(node);
            if (found) {
                const line = lineOf(file, node.getStart());
                const specifier = found.specifier && ts.isStringLiteralLike(found.specifier) ? found.specifier.text : null;
                const to = specifier === null ? null : resolveInSrc(tree, rel, specifier);
                if (to) all.push({ from: rel, to, names: found.names, line });
                else if (specifier === null || /^(\.|\/|@\/)/.test(specifier)) unread.push(`src/${rel}:${line} ${node.getText().slice(0, 90)}`);
            }
            ts.forEachChild(node, visit);
        };
        visit(file);
    }
    return { all, unread };
}

function importVerdict(tree: Tree, layer: string, allowed = LAYERS[layer]!) {
    const { all, unread } = layerImports(tree, layer);
    const upward = all.filter((one) => UPPER_LAYER.test(one.to));
    const added = upward.flatMap((one) => one.names.filter((name) => !allowed[one.from]?.[one.to]?.names.includes(name))
        .map((name) => `src/${one.from}:${one.line} ⟵ src/${one.to} { ${name} }`));
    const stale = Object.entries(allowed).flatMap(([from, targets]) => Object.entries(targets).flatMap(([to, { names }]) => names
        .filter((name) => !upward.some((one) => one.from === from && one.to === to && one.names.includes(name)))
        .map((name) => `src/${from} ⟵ src/${to} { ${name} }`)));
    return { all, added, stale, unread };
}

type Edge = { from: string; to: string; value: boolean };

/** import ដែលនៅសល់ក្នុង bundle ៖ `import type` · `{ type A }` ទាំងអស់ ➜ បាត់ពេល build ហើយ `import()` ផ្ទុកក្រោយ ➜ មិនបង្កវដ្តពេលបើក */
function staticEdges(tree: Tree): Edge[] {
    return [...tree].flatMap(([rel, text]) => parse(rel, text).statements.flatMap((node) => {
        if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) || !node.moduleSpecifier || !ts.isStringLiteralLike(node.moduleSpecifier)) return [];
        const to = resolveInSrc(tree, rel, node.moduleSpecifier.text);
        if (!to) return [];
        const clause = ts.isImportDeclaration(node) ? node.importClause : undefined, bindings = clause?.namedBindings;
        const typeOnly = ts.isExportDeclaration(node) ? node.isTypeOnly : !!clause && (clause.isTypeOnly
            || !clause.name && !!bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 && bindings.elements.every((one) => one.isTypeOnly));
        return [{ from: rel, to, value: !typeOnly }];
    }));
}

function coreVerdict(tree: Tree, allowed = CORE_TYPES) {
    const upward = staticEdges(tree).filter((one) => one.from.startsWith('core/') && CORE_ABOVE.test(one.to));
    return {
        code: upward.filter((one) => one.value).map((one) => `src/${one.from} ⟵ src/${one.to}`),
        types: upward.filter((one) => !one.value && !allowed[one.from]?.includes(one.to)).map((one) => `src/${one.from} ⟵ src/${one.to}`),
        stale: Object.entries(allowed).flatMap(([from, targets]) => targets.filter((to) => !upward.some((one) => one.from === from && one.to === to)).map((to) => `src/${from} ⟵ src/${to}`))
    };
}

/** សមាសភាគជាប់គ្នាខ្លាំង (Tarjan) នៃ import កូដ ➜ បញ្ជីឯកសារក្នុងវដ្តនីមួយៗ ធំមុន */
function importLoops(tree: Tree): string[][] {
    const next = new Map<string, string[]>([...tree.keys()].map((rel) => [rel, []]));
    for (const one of staticEdges(tree)) if (one.value) next.get(one.from)!.push(one.to);
    const order = new Map<string, number>(), low = new Map<string, number>(), stack: string[] = [], open = new Set<string>(), loops: string[][] = [];
    const visit = (at: string) => {
        order.set(at, order.size); low.set(at, order.get(at)!); stack.push(at); open.add(at);
        for (const to of next.get(at)!) {
            if (!order.has(to)) { visit(to); low.set(at, Math.min(low.get(at)!, low.get(to)!)); }
            else if (open.has(to)) low.set(at, Math.min(low.get(at)!, order.get(to)!));
        }
        if (low.get(at) !== order.get(at)) return;
        const loop: string[] = [];
        for (let one = ''; one !== at;) { one = stack.pop()!; open.delete(one); loop.push(one); }
        if (loop.length > 1 || next.get(at)!.includes(at)) loops.push(loop.sort());
    };
    for (const rel of tree.keys()) if (!order.has(rel)) visit(rel);
    return loops.sort((a, b) => b.length - a.length);
}

function functionName(node: ts.SignatureDeclaration): string {
    if (node.name) return node.name.getText();
    if (ts.isConstructorDeclaration(node)) return 'constructor';
    let at: ts.Node = node, callee = '';
    for (let up = at.parent; ts.isParenthesizedExpression(up) || ts.isAsExpression(up) || ts.isSatisfiesExpression(up)
        || ts.isNonNullExpression(up) || ts.isCallExpression(up); up = up.parent) {
        if (ts.isCallExpression(up) && up.expression !== at && !callee) {
            callee = (ts.isPropertyAccessExpression(up.expression) ? up.expression.name.text : up.expression.getText().slice(0, 40)) + '()';
        }
        at = up;
    }
    const owner = at.parent;
    if ((ts.isVariableDeclaration(owner) || ts.isPropertyAssignment(owner) || ts.isPropertyDeclaration(owner)) && owner.initializer === at) {
        return owner.name.getText();
    }
    if (ts.isBinaryExpression(owner) && owner.right === at && owner.operatorToken.kind === ts.SyntaxKind.EqualsToken) return owner.left.getText();
    if (ts.isExportAssignment(owner)) return 'default';
    return callee || '(គ្មានឈ្មោះ)';
}

function functionsOf(rel: string, text: string): Fn[] {
    const file = parse(rel, text), out: Fn[] = [], used = new Map<string, number>();
    const visit = (node: ts.Node, owner: string) => {
        let scope = owner;
        if (ts.isFunctionLike(node) && (node as ts.FunctionLikeDeclaration).body) {
            const base = owner + ' › ' + functionName(node), twin = (used.get(base) || 0) + 1;
            used.set(base, twin);
            scope = twin > 1 ? base + ' #' + twin : base;
            const line = lineOf(file, node.getStart());
            out.push({ key: scope, line, lines: lineOf(file, node.end) - line + 1 });
        }
        ts.forEachChild(node, (child) => visit(child, scope));
    };
    visit(file, rel);
    return out;
}

function functionVerdict(tree: Tree, allowed = OLD_LONG) {
    const all = [...tree].flatMap(([rel, text]) => functionsOf(rel, text));
    const lines = new Map(all.map((one) => [one.key, one.lines]));
    const added = all.filter((one) => one.lines > MAX_LINES && !Object.hasOwn(allowed, one.key)).map((one) => `src/${one.key} (បន្ទាត់ ${one.line}) = ${one.lines} បន្ទាត់`);
    const stale = Object.keys(allowed).filter((key) => !((lines.get(key) || 0) > RELEASE_LINES))
        .map((key) => `src/${key} = ${lines.has(key) ? lines.get(key) + ' បន្ទាត់' : 'លែងមាន'}`);
    return { all, added, stale };
}

function castsIn(rel: string, text: string): number {
    let count = 0;
    const visit = (node: ts.Node) => {
        if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && node.type.getText() !== 'const') count++;
        ts.forEachChild(node, visit);
    };
    visit(parse(rel, text));
    return count;
}

function castVerdict(tree: Tree, allowed = CASTS) {
    const found: Record<string, number> = {};
    for (const [rel, text] of tree) if (rel.includes('/')) {
        const layer = rel.slice(0, rel.indexOf('/'));
        found[layer] = (found[layer] || 0) + castsIn(rel, text);
    }
    return { found, over: Object.keys(found).filter((layer) => found[layer] > (allowed[layer] ?? 0)).map((layer) => `src/${layer} = ${found[layer]} (កម្រិត ${allowed[layer] ?? 0})`) };
}

const MONEY_SERVICES = ['services/price-operation.ts', 'services/manual-adjust.ts', 'services/scan-pending.ts', 'services/scan-operation.ts'];
const SHOWS_MESSAGE = new Set(['showToast', 'reannounceOrShowToast', 'updateToast', 'alert', 'askInApp', 'confirm']);

function messageVerdict(tree: Map<string, string>) {
    const found: string[] = [];
    for (const [rel, text] of tree) if (rel.startsWith('domain/') || MONEY_SERVICES.includes(rel)) {
        const file = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
        (function visit(node: ts.Node) {
            const name = ts.isImportSpecifier(node) ? (node.propertyName || node.name).text
                : ts.isCallExpression(node) ? (ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : '') : '';
            if (SHOWS_MESSAGE.has(name)) found.push(`src/${rel}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${name}`);
            ts.forEachChild(node, visit);
        })(file);
    }
    return found;
}

function looseWordVerdict(tree: Map<string, string>) {
    return [...tree].flatMap(([rel, text]) => [...text.matchAll(/\.includes\(\s*(?:String\(|`\$\{)/g)]
        .map((hit) => `src/${rel}:${text.slice(0, hit.index).split('\n').length}`));
}

const realImports = { domain: importVerdict(REAL, 'domain'), services: importVerdict(REAL, 'services') };
const realFunctions = functionVerdict(REAL);

const DROP = '⛔ លុបធាតុទាំងនេះចេញពីបញ្ជីអនុញ្ញាត (កូដល្អជាងមុនហើយ ➜ បញ្ជីត្រូវរួញតាម)';

describe.each(['domain', 'services'] as const)('⛔ ច្បាប់ ១ ៖ `src/%s` មិនបន្ថែម import ពី app · features · ui', (layer) => {
    it('គ្មាន import ថ្មីឡើងលើ', () => {
        const { added, unread } = realImports[layer];
        expect(added, '⛔ ឲ្យអ្នកហៅបញ្ជូនតម្លៃ ឬ function ចូលជា parameter · ដាក់របស់រួមក្នុងស្រទាប់ក្រោម · ឬហៅតាម `src/core/app-calls.ts` ⛔ កុំបន្ថែមក្នុង `' + layer.toUpperCase() + '_UPWARD`').toEqual([]);
        expect(unread, '⛔ import ដែលអានគោលដៅមិនបាន ➜ សរសេរផ្លូវជាអត្ថបទថេរទៅឯកសារពិត').toEqual([]);
    });

    it('បញ្ជីអនុញ្ញាតគ្មានធាតុដែលលែងមានក្នុងកូដ', () => {
        expect(realImports[layer].stale, DROP).toEqual([]);
    });
});

describe('⛔ ច្បាប់ ២ ៖ គ្មាន function ថ្មីវែងលើស ' + MAX_LINES + ' បន្ទាត់', () => {
    it('គ្មាន function វែងថ្មី', () => {
        expect(realFunctions.added, '⛔ បំបែកជា function តូចៗ ⛔ កុំបន្ថែមក្នុង `OLD_LONG` · ប្តូរឈ្មោះ ឬផ្លាស់ទី function ចាស់ ➜ ប្តូរឈ្មោះក្នុងបញ្ជី').toEqual([]);
    });

    it('បញ្ជីអនុញ្ញាតគ្មាន function ដែលលែងមាន ឬបំបែករួច', () => {
        expect(realFunctions.stale, DROP).toEqual([]);
    });
});

describe('⛔ ច្បាប់ ៣ ៖ `src/core` ឈរក្រោមគេ', () => {
    const real = coreVerdict(REAL);

    it('គ្មាន import កូដពីស្រទាប់លើ', () => {
        expect(real.code, '⛔ ផ្លាស់របស់រួមចុះ `src/core` ឬហៅតាម `src/core/app-calls.ts`').toEqual([]);
    });

    it('`import type` ពីស្រទាប់លើមានតែក្នុង `CORE_TYPES` ហើយបញ្ជីគ្មានធាតុចាស់', () => {
        expect(real.types).toEqual([]);
        expect(real.stale, DROP).toEqual([]);
        expect(Object.values(CORE_TYPES).flat().length).toBeLessThanOrEqual(15);
    });
});

describe('⛔ ច្បាប់ ៤ ៖ វង់ជុំ import មិនរីក', () => {
    it('វដ្តនីមួយៗមិនធំជាង `LOOPS` ហើយគ្មានវដ្តថ្មី', () => {
        const loops = importLoops(REAL);
        expect(loops.map((one) => one.length), 'រួញបាន ➜ បន្ថយ `LOOPS` · រីក ➜ កាត់ import ថ្មី ៖ ' + loops.map((one) => one.join(' · ')).join(' ‖ ')).toEqual(LOOPS);
    });
});

describe('⛔ ច្បាប់ ៥ ៖ `as` មិនកើន', () => {
    it('ស្រទាប់នីមួយៗមិនលើស `CASTS`', () => {
        const { found, over } = castVerdict(REAL);
        expect(over, '⛔ ពិនិត្យតម្លៃពិត ៖ `fieldsOf` · `isRecord` · `must` (`src/core/check.ts`) ឬប្រកាស type ត្រង់អថេរ ⛔ កុំដំឡើង `CASTS`').toEqual([]);
        expect(found.services).toBeGreaterThan(50);
    });
});

describe('⛔ ច្បាប់ ៦ ៖ កូដលុយត្រឡប់លទ្ធផល មិនបង្ហាញសារ', () => {
    it('`src/domain` និង `MONEY_SERVICES` គ្មានការហៅ toast', () => {
        expect(MONEY_SERVICES.filter((rel) => !REAL.has(rel)), 'ប្តូរឈ្មោះឯកសារ ➜ ប្តូរក្នុងបញ្ជី').toEqual([]);
        expect(messageVerdict(REAL), '⛔ ត្រឡប់លទ្ធផលទៅអ្នកហៅ ឬ `tellMoneyOutcome({ kind })` ហើយដាក់អក្សរក្នុង `src/features/money-messages.ts`').toEqual([]);
    });
});

describe('⛔ ច្បាប់ ៧ ៖ ពាក្យដែលស្គាល់ប្រៀបធៀបដោយផ្ទាល់', () => {
    it('គ្មាន `.includes(String(…))` ក្នុង `src`', () => {
        expect(looseWordVerdict(REAL), '⛔ ប្រើ `===` ឬ `.some((known) => known === v)` ៖ ការបំប្លែងទៅអក្សរឲ្យ array មួយធាតុឆ្លង').toEqual([]);
    });
});

describe('ឧបករណ៍វាស់ឃើញកូដពិត ហើយបញ្ជីមិនរីក', () => {
    it('ជាន់អប្បបរមា ៖ ឯកសារ · import · function', () => {
        expect(REAL.size).toBeGreaterThan(250);
        expect([...REAL.keys()].filter((rel) => rel.startsWith('domain/')).length).toBeGreaterThanOrEqual(15);
        expect([...REAL.keys()].filter((rel) => rel.startsWith('services/')).length).toBeGreaterThanOrEqual(60);
        for (const { all } of Object.values(realImports)) {
            expect(all.length).toBeGreaterThan(100);
            expect(all.some((one) => one.to.startsWith('core/')) && all.some((one) => one.to.startsWith('services/'))).toBe(true);
        }
        expect(realFunctions.all.length).toBeGreaterThan(3000);
    });

    it('⛔ បញ្ជីអនុញ្ញាតមិនធំជាងថ្ងៃដាក់សោ ហើយធាតុនីមួយៗមានហេតុផល', () => {
        for (const layer of ['domain', 'services'] as const) {
            const files = Object.entries(LAYERS[layer]!), targets = files.flatMap(([, one]) => Object.values(one));
            expect(files.filter(([from]) => !from.startsWith(layer + '/'))).toEqual([]);
            expect(files.length).toBeLessThanOrEqual(START[layer].files);
            expect(targets.length).toBeLessThanOrEqual(START[layer].imports);
            expect(targets.flatMap((one) => one.names).length).toBeLessThanOrEqual(START[layer].names);
            expect(targets.filter((one) => !one.why.trim())).toEqual([]);
        }
        expect(Object.keys(OLD_LONG).length).toBeLessThanOrEqual(START.functions);
        expect(Object.values(OLD_LONG).filter((why) => !why.trim())).toEqual([]);
    });
});

const long = (lines: number, inside = '') => '{' + inside + '\n'.repeat(lines - 1) + '}';

const SAMPLE: Tree = new Map([
    ['core/state.ts', 'export const state = {};\n'],
    ['ui/toast.ts', 'export function showToast() {}\nexport type Probe = string;\nexport default showToast;\n'],
    ['domain/clean.ts', "import { state } from '../core/state';\nexport const total = state;\n"],
    ['domain/money.ts', "import { showToast } from '../ui/toast';\nexport const paid = showToast;\n"],
    ['features/old.ts', 'export async function oldLong() ' + long(230, ' const step = () => ' + long(190) + ';') + '\n']
]);
const SAMPLE_UPWARD: Record<string, Allowed> = { 'domain/money.ts': { 'ui/toast.ts': { names: ['showToast'], why: 'គំរូ' } } };
const SAMPLE_LONG = { 'features/old.ts › oldLong': 'គំរូ', 'features/old.ts › oldLong › step': 'គំរូ' };

const withFile = (rel: string, text: string): Tree => new Map(SAMPLE).set(rel, text);
const appended = (rel: string, line: string) => withFile(rel, SAMPLE.get(rel) + line + '\n');
const imports = (tree: Tree) => { const { added, stale, unread } = importVerdict(tree, 'domain', SAMPLE_UPWARD); return { added, stale, unread }; };
const functions = (tree: Tree) => { const { added, stale } = functionVerdict(tree, SAMPLE_LONG); return { added, stale }; };

describe('ទិសផ្ទុយ ៖ បំពានច្បាប់លើគំរូតូច (មិនពឹងលើកូដពិត ➜ ការរួញបញ្ជីមិនប៉ះ)', () => {
    it('គំរូស្អាត ➜ បៃតង', () => {
        expect(imports(SAMPLE)).toEqual({ added: [], stale: [], unread: [] });
        expect(functions(SAMPLE)).toEqual({ added: [], stale: [] });
    });

    it.each([
        ['import', "import { showToast } from '../ui/toast';", ['showToast']],
        ['import type', "import type { Probe } from '../ui/toast';", ['Probe']],
        ['alias `@/` និងឈ្មោះក្លែង', "import { showToast as say } from '@/ui/toast';", ['showToast']],
        ['default និង namespace', "import first, * as rest from '../ui/toast';", ['default', '*']],
        ['គ្មានឈ្មោះ', "import '../ui/toast';", ['(គ្មានឈ្មោះ)']],
        ['export { }', "export { showToast } from '../ui/toast';", ['showToast']],
        ['export *', "export * from '../ui/toast';", ['*']],
        ['import()', "export const later = () => import('../ui/toast');", ['*']],
        ['import().Type', "export type Late = import('../ui/toast').Probe;", ['Probe']],
        ['import = require()', "import old = require('../ui/toast');", ['*']]
    ])('ច្បាប់ ១ ៖ %s ក្នុងឯកសារ domain ស្អាត', (_form, line, names) => {
        expect(imports(appended('domain/clean.ts', line)).added).toEqual(names.map((name) => `src/domain/clean.ts:3 ⟵ src/ui/toast.ts { ${name} }`));
    });

    it('ច្បាប់ ១ ៖ ឈ្មោះថ្មីពីឯកសារដែលអនុញ្ញាតរួច · ឯកសារ domain ថ្មីក្នុងថតរង · ស្រទាប់ app និង features', () => {
        expect(imports(appended('domain/money.ts', "import { Probe } from '../ui/toast';")).added).toEqual(['src/domain/money.ts:3 ⟵ src/ui/toast.ts { Probe }']);
        expect(imports(withFile('domain/deep/new.ts', "import { oldLong } from '../../features/old';\n")).added).toEqual(['src/domain/deep/new.ts:1 ⟵ src/features/old.ts { oldLong }']);
        const app = withFile('app/refs.ts', 'export const box = 1;\n').set('domain/clean.ts', "import { box } from '../app/refs';\n");
        expect(imports(app).added).toEqual(['src/domain/clean.ts:1 ⟵ src/app/refs.ts { box }']);
    });

    it('⛔ កូដពិត + import ឡើងលើមួយ ➜ ក្រហម ក្នុង domain និង services ទាំងពីរ', () => {
        for (const [layer, rel, line] of [['domain', 'domain/cleanup.ts', "import { showToast as say } from '../ui/toast';"],
            ['services', 'services/network.ts', "import { showToast as say } from '../ui/toast';"],
            ['services', 'services/palm-sign-transport.ts', "import { ztoStatusSweepReady } from '../features/zto-status';"]] as const) {
            const { added } = importVerdict(new Map(REAL).set(rel, REAL.get(rel) + '\n' + line + '\n'), layer);
            expect(added).toEqual([expect.stringMatching(new RegExp(`^src/${rel}:\\d+ ⟵ src/(ui/toast|features/zto-status)\\.ts `))]);
        }
    });

    it.each(["export const any = (name) => import('../ui/' + name);", "export const many = import.meta.glob('../ui/*.ts');", "import '../ui/nowhere';"])(
        'ច្បាប់ ១ ៖ ផ្លូវដែលអានមិនបានក៏ក្រហម ៖ %s', (line) => {
            expect(imports(appended('domain/clean.ts', line)).unread).toEqual([expect.stringContaining('src/domain/clean.ts:3 ')]);
        });

    it('ច្បាប់ ១ ៖ ស្រទាប់ក្រោម · កញ្ចប់ npm · អត្ថបទក្នុង comment ឬ string មិនជាប់', () => {
        const text = "import { state as again } from '@/core/state';\nimport npm from 'some-package';\n// import { showToast } from '../ui/toast';\nexport const note = \"import '../ui/toast'\";";
        expect(imports(appended('domain/clean.ts', text))).toEqual({ added: [], stale: [], unread: [] });
    });

    it('ច្បាប់ ៣ ៖ import កូដ ឬ type ថ្មីក្នុង core ➜ ក្រហម · `{ type A }` រាប់ជា type', () => {
        const core = (line: string) => coreVerdict(withFile('core/state.ts', line + '\n'), {});
        expect(core("import { showToast } from '../ui/toast';").code).toEqual(['src/core/state.ts ⟵ src/ui/toast.ts']);
        expect(core("export { showToast } from '../ui/toast';").code).toEqual(['src/core/state.ts ⟵ src/ui/toast.ts']);
        expect(core("import { type Probe, showToast } from '../ui/toast';").code).toEqual(['src/core/state.ts ⟵ src/ui/toast.ts']);
        expect(core("import { type Probe } from '../ui/toast';")).toMatchObject({ code: [], types: ['src/core/state.ts ⟵ src/ui/toast.ts'] });
        expect(core("import type { Probe } from '../ui/toast';")).toMatchObject({ code: [], types: ['src/core/state.ts ⟵ src/ui/toast.ts'] });
        expect(coreVerdict(SAMPLE, { 'core/state.ts': ['ui/toast.ts'] }).stale).toEqual(['src/core/state.ts ⟵ src/ui/toast.ts']);
    });

    it('ច្បាប់ ៤ ៖ វដ្តថ្មីត្រូវបានឃើញ · `import type` និង `import()` មិនបង្កវដ្ត', () => {
        expect(importLoops(SAMPLE)).toEqual([]);
        expect(importLoops(appended('ui/toast.ts', "import { paid } from '../domain/money';"))).toEqual([['domain/money.ts', 'ui/toast.ts']]);
        expect(importLoops(appended('ui/toast.ts', "import type { paid } from '../domain/money';"))).toEqual([]);
        expect(importLoops(appended('ui/toast.ts', "export const later = () => import('../domain/money');"))).toEqual([]);
    });

    it('ច្បាប់ ៥ ៖ `as` និង `<T>` ថ្មីត្រូវបានរាប់ · `as const` និងពាក្យ as ក្នុង import មិនរាប់', () => {
        const over = (text: string) => castVerdict(withFile('domain/clean.ts', text), {}).over;
        expect(over("import { state as held } from '../core/state';\nexport const total = [held] as const;\n")).toEqual([]);
        expect(over('export const total = (1 as unknown) as string;\n')).toEqual(['src/domain = 2 (កម្រិត 0)']);
        expect(over('export const total = <string>probe;\n')).toEqual(['src/domain = 1 (កម្រិត 0)']);
    });

    it.each([
        ['domain/new.ts', "import { showToast } from '../core/app-calls';\n", ['src/domain/new.ts:1 showToast']],
        ['domain/sub/new.ts', "import { showToast as say } from '../../core/app-calls';\nsay('x');\n", ['src/domain/sub/new.ts:1 showToast']],
        ['domain/new.ts', "import * as calls from '../core/app-calls';\ncalls.reannounceOrShowToast('x');\n", ['src/domain/new.ts:2 reannounceOrShowToast']],
        ['services/price-operation.ts', "window.alert('x');\n", ['src/services/price-operation.ts:1 alert']],
        ['services/history-write.ts', "import { showToast } from '../core/app-calls';\nshowToast('x');\n", []]
    ])('ច្បាប់ ៦ ៖ %s ហៅ toast ➜ ក្រហម (សេវាទូទៅមិនជាប់)', (rel, source, found) => {
        expect(messageVerdict(new Map([[rel, source]]))).toEqual(found);
    });

    it('ច្បាប់ ៧ ៖ `.includes(String(v))` ក្រហម · ការប្រៀបធៀបផ្ទាល់បៃតង', () => {
        expect(looseWordVerdict(new Map([['features/new.ts', "\nif (!['palm', 'cookie'].includes(String(v.mode))) stop();\n"]]))).toEqual(['src/features/new.ts:2']);
        expect(looseWordVerdict(new Map([['features/new.ts', "if (!WORDS.some((known) => known === v.mode) || ids.includes(v.id)) stop();\n"]]))).toEqual([]);
    });

    it('ច្បាប់ ១ ៖ ដក import ចាស់ ➜ ធាតុចាស់ត្រូវលុប', () => {
        expect(imports(withFile('domain/money.ts', 'export const paid = 1;\n'))).toEqual({ added: [], stale: ['src/domain/money.ts ⟵ src/ui/toast.ts { showToast }'], unread: [] });
    });

    it.each([
        ['function', (body: string) => 'export function probe() ' + body, 'probe'],
        ['arrow', (body: string) => 'export const probe = async () => ' + body + ';', 'probe'],
        ['method', (body: string) => 'export class Box { probe() ' + body + ' }', 'probe'],
        ['assignment', (body: string) => 'db.probe = () => ' + body + ';', 'db.probe'],
        ['callback', (body: string) => 'useEffect(() => ' + body + ', []);', 'useEffect()'],
        ['memo()', (body: string) => 'export const Probe = memo(function () ' + body + ');', 'Probe']
    ])('ច្បាប់ ២ ៖ %s ថ្មី ២០១ បន្ទាត់ក្រហម · ២០០ បៃតង', (_form, source, name) => {
        expect(functions(withFile('app/new.tsx', source(long(MAX_LINES + 1)))).added).toEqual([`src/app/new.tsx › ${name} (បន្ទាត់ 1) = 201 បន្ទាត់`]);
        expect(functions(withFile('app/new.tsx', source(long(MAX_LINES)))).added).toEqual([]);
    });

    it('ច្បាប់ ២ ៖ function វែងថ្មីខាងក្នុង function ចាស់ · ឈ្មោះស្ទួននឹង function ចាស់', () => {
        const step = ' const step = () => ' + long(190) + ';', fresh = ' const fresh = () => ' + long(210) + ';';
        expect(functions(withFile('features/old.ts', 'export async function oldLong() ' + long(230, step + fresh))).added)
            .toEqual(['src/features/old.ts › oldLong › fresh (បន្ទាត់ 190) = 210 បន្ទាត់']);
        expect(functions(appended('features/old.ts', 'function oldLong() ' + long(210))).added).toEqual([expect.stringContaining('› oldLong #2 (')]);
    });

    it('ច្បាប់ ២ ៖ កែកំហុសក្នុង function ចាស់ (វែងជាង ឬខ្លីជាងបន្តិច) មិនជាប់ · ខាងក្នុងវាក៏ដូចគ្នា', () => {
        const old = (outer: number, inner: number) => functions(withFile('features/old.ts', 'export async function oldLong() ' + long(outer, ' const step = () => ' + long(inner) + ';')));
        expect(old(300, 190)).toEqual({ added: [], stale: [] });
        expect(old(230, 260)).toEqual({ added: [], stale: [] });
        expect(old(2, RELEASE_LINES + 1)).toEqual({ added: [], stale: [] });
    });

    it('ច្បាប់ ២ ៖ function ចាស់ដែលប្តូរឈ្មោះ ឬបំបែករួច ➜ ធាតុចាស់ត្រូវលុប', () => {
        const split = functions(withFile('features/old.ts', 'export async function oldLong() ' + long(RELEASE_LINES) + '\nconst renamed = () => ' + long(230) + ';\n'));
        expect(split.stale).toEqual(['src/features/old.ts › oldLong = 150 បន្ទាត់', 'src/features/old.ts › oldLong › step = លែងមាន']);
        expect(split.added).toEqual([expect.stringContaining('› renamed (')]);
    });
});
