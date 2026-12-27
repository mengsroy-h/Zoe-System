// @vitest-environment node
/**
 * ⛔ សោរចនាសម្ព័ន្ធ ZoeW ៖ កូដមិនអាក្រក់ជាងថ្ងៃដាក់សោ (សំណើម្ចាស់គម្រោង)។ អាន `ZoeW/src` តាម TypeScript AST។
 *
 *   ១. `src/domain` (ច្បាប់លុយ) មិន import ពី `src/app` · `src/features` · `src/ui` លើសពី `DOMAIN_UPWARD`។
 *      ចាក់សោដល់ឈ្មោះ ៖ ឈ្មោះថ្មីពីឯកសារដែលអនុញ្ញាតរួច ក៏ជា import ថ្មី។
 *   ២. គ្មាន function ថ្មីវែងលើស `MAX_LINES` បន្ទាត់ (រាប់ពីបន្ទាត់ដើមដល់ `}` · រាប់ function ខាងក្នុងដែរ)។
 *      function ចាស់ក្នុង `OLD_LONG` វែងប៉ុណ្ណាក៏បាន ➜ ការកែកំហុសក្នុងវាមិនជាប់។
 *
 * ⛔ បញ្ជីទាំងពីររួញបាន តែរីកមិនបាន (`START`)។ របស់ដែលលែងមានក្នុងកូដ ត្រូវលុបចេញពីបញ្ជីក្នុង PR ដដែល។
 *    ប្តូរឈ្មោះ ឬផ្លាស់ទី function ចាស់ ➜ ប្តូរឈ្មោះក្នុងបញ្ជី (ចំនួនដដែល)។
 * `RELEASE_LINES` ៖ function ចាស់ចេញពីបញ្ជីពេលបំបែកដល់ ១៥០ ឬតិចជាង — កែឲ្យខ្លីបន្តិចពី ២០៥ មក ១៩៨ មិនធ្វើឲ្យក្រហម ហើយកែវិញមិនជាប់។
 *    ដោយហេតុដដែល function ខាងក្នុងនៃ function ចាស់ ដែលវែងជាង ១៥០ រួចហើយ ក៏នៅក្នុងបញ្ជី។
 * វង់ជុំ import មិនវាស់ទេ ៖ `docs/zoew/ARCHITECTURE.md` ផ្នែក ២ ទទួលយកវា។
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
const START = { files: 8, imports: 25, names: 51, functions: 27 };

type Allowed = Record<string, { names: string[]; why: string }>;

const DOMAIN_UPWARD: Record<string, Allowed> = {
    'domain/barcode.ts': {
        'features/session.ts': { names: ['ABANDON_AGE_MS', 'TWO_HOURS_MS'], why: 'រយៈពេលទុកកញ្ចប់ និង ២ ម៉ោងក្រោយបិទ' }
    },
    'domain/cleanup.ts': {
        'features/clear-history.ts': { names: ['releaseStaleClearHistoryClaim'], why: 'ដោះ claim «លុបទាំងអស់» ដែលជាប់ មុនសម្អាត' },
        'features/lookup-config.ts': { names: ['getManualZtoTrashMode', 'getShopZtoTrashMode'], why: 'របៀបធុងសំរាម ZTO ដែលហាងកំណត់' },
        'features/origin-probe.ts': { names: ['barcodeHoldMs', 'originProbeAvailable', 'originProbeHolds'], why: 'រយៈពេលទុកតាមប្រភពកញ្ចប់' },
        'features/restore.ts': {
            names: ['activeRestoreClaims', 'cloneRestoreItem', 'isActiveRestoreClaim', 'readRestoreServerNode', 'releaseStaleRestoreClaimForPurge',
                'restoreAwaitsCancellation', 'restorePendingCode', 'resumeBlockedRestoreCancellations'],
            why: 'ការសម្អាតមិនប៉ះកញ្ចប់ដែលកំពុងស្តារ'
        },
        'features/session.ts': {
            names: ['ABANDON_AGE_MS', 'RETURNED_TRASH_RETENTION_MS', 'TRASH_RETENTION_MS', 'TRASH_WRITE_SLOW_NOTICE_MS', 'TWO_HOURS_MS'],
            why: 'រយៈពេលទុក និងពេលប្រាប់ថាយឺត'
        },
        'features/trash.ts': { names: ['trashReasonOf'], why: 'អានមូលហេតុក្នុងធុងសំរាម' },
        'features/zto-status.ts': {
            names: ['ZTO_STATUS_TTL_MS', 'getZtoPickupVerdict', 'loadZtoPickupStatusOnce', 'ztoAbandonCleanupIsHeld', 'ztoAutoCloseEnabled',
                'ztoVerdictCandidate'],
            why: 'សាលក្រម ZTO សម្រេចថាសម្អាតបានឬអត់'
        },
        'ui/modal-stack.ts': { names: ['recalcItemMoneyFromBarcodes'], why: 'រូបមន្តបូកលុយពី barcode រស់ក្នុង ui' },
        'ui/toast.ts': { names: ['showToast'], why: 'សារប្រាប់អ្នកប្រើ' }
    },
    'domain/collected.ts': {
        'features/export.ts': {
            names: ['getCurrentFilterLabel', 'getPickupResetTargetDates', 'pickupStatsAreMeasurable', 'pickupStatsScope'],
            why: 'ថ្ងៃ និងតម្រងដែល Reset ប៉ះ'
        },
        'features/monthly-report.ts': { names: ['statsMoney'], why: 'បង្គត់លុយក្នុងស្ថិតិ' },
        'features/pin.ts': { names: ['requestPinBeforeConfig'], why: 'សួរ PIN មុន Reset' },
        'ui/ask.ts': { names: ['askInApp'], why: 'សំណួរបញ្ជាក់មុន Reset' },
        'ui/history-refresh.ts': { names: ['refreshCurrentHistoryView'], why: 'គូរប្រវត្តិវិញក្រោយ Reset' },
        'ui/toast.ts': { names: ['showToast', 'startJobToast'], why: 'សារប្រាប់អ្នកប្រើ' }
    },
    'domain/ledger.ts': {
        'ui/history-refresh.ts': { names: ['refreshCurrentHistoryView'], why: 'គូរតួលេខវិញក្រោយ ledger ប្រែ' },
        'ui/toast.ts': { names: ['showToast'], why: 'សារប្រាប់អ្នកប្រើ' }
    },
    'domain/origin-hold.ts': {
        'features/session.ts': { names: ['ABANDON_AGE_MS'], why: 'រយៈពេលទុកពេលមិនស្គាល់ប្រភព' }
    },
    'domain/pickup-cleanup-batch.ts': {
        'features/lookup-config.ts': { names: ['getShopZtoTrashMode'], why: 'ក្រុមសម្អាតឈប់ពេលហាងប្តូររបៀប' }
    },
    'domain/pickup.ts': {
        'features/restore.ts': { names: ['clearRestoreFinalization', 'restorePendingCode'], why: 'ការរាប់ «យករួច» រង់ចាំការស្តារចប់' },
        'features/trash.ts': { names: ['trashReasonDeducted'], why: 'ដឹងថាលុយដករួចឬនៅ' },
        'ui/toast.ts': { names: ['reannounceOrShowToast', 'showToast'], why: 'សារប្រាប់អ្នកប្រើ' }
    },
    'domain/registry.ts': {
        'features/scan-action.ts': { names: ['triggerScanAction'], why: 'ស្កេនបន្តក្រោយពិនិត្យបញ្ជី barcode' },
        'ui/toast.ts': { names: ['showToast'], why: 'សារប្រាប់អ្នកប្រើ' }
    }
};

const RTDB = 'services/supabase-rtdb.ts › createSupabaseDatabase';

const OLD_LONG: Record<string, string> = {
    'app/behaviors/chrome-autohide.ts › setupChromeAutoHide': 'តំបន់ហាម (`forbidden-zone-lock`)',
    'app/behaviors/pull-to-refresh.ts › setupIOSPullToRefresh': 'តំបន់ហាម (`forbidden-zone-lock`)',
    'domain/cleanup.ts › claimAndCleanupItem': 'សម្អាតមួយកញ្ចប់ ៖ claim ➜ ធុងសំរាម ➜ លុយ',
    'domain/cleanup.ts › claimAndCleanupItem › finishCleanup': 'ខាងក្នុង ៖ ជំហានក្រោយ claim ចុះ',
    'domain/pickup.ts › pickupIntentTracker': 'តាមដានការបិទមួយរហូតមានភស្តុតាង',
    'features/auto-lookup.ts › attemptAutoLookup': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'features/barcode-ops.ts › applyBarcodeCloseChange': 'បិទ/បើក barcode មួយ',
    'features/barcode-ops.ts › removeSingleBarcode': 'ដក barcode មួយ ព្រមទាំងលុយ',
    'features/entry-ops.ts › deleteSingleItem': 'លុបកញ្ចប់ទៅធុងសំរាម',
    'features/entry-ops.ts › toggleCloseStatus': 'បិទ/បើកកញ្ចប់ទាំងមូល',
    'features/restore.ts › executeRestoreItem': 'ស្តារពីធុងសំរាម ព្រមទាំងលុយ',
    'features/scan-action.ts › addOrUpdateEntry': 'រក្សាទុកការស្កេន',
    'features/scan-action.ts › confirmPhone': 'បញ្ជាក់លេខទូរស័ព្ទក្រោយស្កេន',
    'features/scan-queue.ts › importScanQueue': 'បញ្ចូលជួរស្កេន',
    'features/zto-list-sync.ts › fetchZtoPalmListAllPages': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'features/zto-list-sync.ts › importZtoListRows': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'features/zto-status.ts › runZtoStatusSweep': 'តំបន់ ZTO ចាក់សោ (`zto-lock`)',
    'services/native-write-recovery.ts › createNativeWriteRecovery': 'closure នៃ journal សង្គ្រោះ Firebase',
    [RTDB]: 'closure នៃអាដាប់ទ័រ Supabase ទាំងមូល',
    [RTDB + ' › db.runTransaction']: 'ខាងក្នុង ៖ transaction',
    [RTDB + ' › db.runTransaction › run']: 'ខាងក្នុង ៖ តួរបស់ transaction',
    [RTDB + ' › enqueueWrite']: 'ខាងក្នុង ៖ ជួរសរសេរ',
    [RTDB + ' › recoverWrites']: 'ខាងក្នុង ៖ សង្គ្រោះការសរសេរ',
    [RTDB + ' › recoverWrites › running']: 'ខាងក្នុង ៖ ជុំសង្គ្រោះមួយ',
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

function domainImports(tree: Tree) {
    const all: Import[] = [], unread: string[] = [];
    for (const [rel, text] of tree) {
        if (!rel.startsWith('domain/')) continue;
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

function importVerdict(tree: Tree, allowed = DOMAIN_UPWARD) {
    const { all, unread } = domainImports(tree);
    const upward = all.filter((one) => UPPER_LAYER.test(one.to));
    const added = upward.flatMap((one) => one.names.filter((name) => !allowed[one.from]?.[one.to]?.names.includes(name))
        .map((name) => `src/${one.from}:${one.line} ⟵ src/${one.to} { ${name} }`));
    const stale = Object.entries(allowed).flatMap(([from, targets]) => Object.entries(targets).flatMap(([to, { names }]) => names
        .filter((name) => !upward.some((one) => one.from === from && one.to === to && one.names.includes(name)))
        .map((name) => `src/${from} ⟵ src/${to} { ${name} }`)));
    return { all, added, stale, unread };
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

const realImports = importVerdict(REAL);
const realFunctions = functionVerdict(REAL);

const DROP = '⛔ លុបធាតុទាំងនេះចេញពីបញ្ជីអនុញ្ញាត (កូដល្អជាងមុនហើយ ➜ បញ្ជីត្រូវរួញតាម)';

describe('⛔ ច្បាប់ ១ ៖ `src/domain` មិនបន្ថែម import ពី app · features · ui', () => {
    it('គ្មាន import ថ្មីឡើងលើ', () => {
        const { added, unread } = realImports;
        expect(added, '⛔ `src/domain` ជាច្បាប់លុយ ➜ ឲ្យអ្នកហៅបញ្ជូនតម្លៃ ឬ function ចូលជា parameter ឬដាក់របស់រួមក្នុង `src/domain` · `src/core` ⛔ កុំបន្ថែមក្នុង `DOMAIN_UPWARD`').toEqual([]);
        expect(unread, '⛔ import ដែលអានគោលដៅមិនបាន ➜ សរសេរផ្លូវជាអត្ថបទថេរទៅឯកសារពិត').toEqual([]);
    });

    it('បញ្ជីអនុញ្ញាតគ្មានធាតុដែលលែងមានក្នុងកូដ', () => {
        expect(realImports.stale, DROP).toEqual([]);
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

describe('ឧបករណ៍វាស់ឃើញកូដពិត ហើយបញ្ជីមិនរីក', () => {
    it('ជាន់អប្បបរមា ៖ ឯកសារ · import · function', () => {
        expect(REAL.size).toBeGreaterThan(250);
        expect([...REAL.keys()].filter((rel) => rel.startsWith('domain/')).length).toBeGreaterThanOrEqual(15);
        const { all } = realImports;
        expect(all.length).toBeGreaterThan(100);
        expect(all.some((one) => one.to.startsWith('core/')) && all.some((one) => one.to.startsWith('services/'))).toBe(true);
        expect(realFunctions.all.length).toBeGreaterThan(3000);
    });

    it('⛔ បញ្ជីអនុញ្ញាតមិនធំជាងថ្ងៃដាក់សោ ហើយធាតុនីមួយៗមានហេតុផល', () => {
        const targets = Object.values(DOMAIN_UPWARD).flatMap((one) => Object.values(one));
        expect(Object.keys(DOMAIN_UPWARD).length).toBeLessThanOrEqual(START.files);
        expect(targets.length).toBeLessThanOrEqual(START.imports);
        expect(targets.flatMap((one) => one.names).length).toBeLessThanOrEqual(START.names);
        expect(Object.keys(OLD_LONG).length).toBeLessThanOrEqual(START.functions);
        expect([...targets.map((one) => one.why), ...Object.values(OLD_LONG)].filter((why) => !why.trim())).toEqual([]);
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
const imports = (tree: Tree) => { const { added, stale, unread } = importVerdict(tree, SAMPLE_UPWARD); return { added, stale, unread }; };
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

    it.each(["export const any = (name) => import('../ui/' + name);", "export const many = import.meta.glob('../ui/*.ts');", "import '../ui/nowhere';"])(
        'ច្បាប់ ១ ៖ ផ្លូវដែលអានមិនបានក៏ក្រហម ៖ %s', (line) => {
            expect(imports(appended('domain/clean.ts', line)).unread).toEqual([expect.stringContaining('src/domain/clean.ts:3 ')]);
        });

    it('ច្បាប់ ១ ៖ ស្រទាប់ក្រោម · កញ្ចប់ npm · អត្ថបទក្នុង comment ឬ string មិនជាប់', () => {
        const text = "import { state as again } from '@/core/state';\nimport npm from 'some-package';\n// import { showToast } from '../ui/toast';\nexport const note = \"import '../ui/toast'\";";
        expect(imports(appended('domain/clean.ts', text))).toEqual({ added: [], stale: [], unread: [] });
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
