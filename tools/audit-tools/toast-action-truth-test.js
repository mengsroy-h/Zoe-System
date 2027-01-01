const fs = require('fs');
const { acceptAsks } = require('./answer-asks.js');
const http = require('http');
const path = require('path');
const { at } = require('./source-locator.js');
const acorn = require('acorn');
const { modulePrograms } = require('./audit-module-ast');
const vm = require('vm');
const { reactRuntime, memoryStorage } = require('./react-view.js');

const ROOT = path.resolve(process.env.TOAST_ACTION_APP_DIR || path.join(__dirname, '../..'));
const APP_DIR = path.join(ROOT, 'ZoeW');
const APP_FILE = path.join(APP_DIR, 'app.js');
const KEYGEN_FILE = path.join(ROOT, 'ZoeKeyGen', 'app.js');
const APP = fs.existsSync(APP_FILE) ? fs.readFileSync(APP_FILE, 'utf8') : '';
const KEYGEN = fs.existsSync(KEYGEN_FILE) ? fs.readFileSync(KEYGEN_FILE, 'utf8') : '';
const authRuntime = require('./local-auth-runtime.cjs').localAuthRuntime(ROOT, APP);
let pass = 0;
let fail = 0;
process.exitCode = 1;

function ok(label, condition, detail) {
    if (condition) {
        pass++;
        console.log('  ok    ' + label);
        return;
    }
    fail++;
    console.log('  FAIL  ' + label + (detail === undefined ? '' : '\n        ' + JSON.stringify(detail)));
}

// ⛔ ពិដាន `DB_OP_TIMEOUT_MS` អានពីកូដដែលដឹកជាមួយ App ៖ បាត់ ➜ FAIL (stub 0 តែដើម្បីឲ្យការអះអាងផ្សេងនៅរត់) · ⛔ មិនចម្លងលេខដោយដៃ
const DB_OP_TIMEOUT_MATCH = /\bconst DB_OP_TIMEOUT_MS = (\d+);/.exec(APP);
ok('ថេរ DB_OP_TIMEOUT_MS ស្រង់ពីកូដដែលដឹកជាមួយ App (⛔ មិនចម្លងដោយដៃ)', !!DB_OP_TIMEOUT_MATCH);
const DB_OP_TIMEOUT_VALUE = DB_OP_TIMEOUT_MATCH ? Number(DB_OP_TIMEOUT_MATCH[1]) : 0;
const DB_OP_TIMEOUT_DECL = 'const DB_OP_TIMEOUT_MS = ' + DB_OP_TIMEOUT_VALUE + ';';

function sliceFn(source, name) {
    let start = source.indexOf('function ' + name + '(');
    if (start === -1) return '';
    if (source.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
    let depth = 0;
    let started = false;
    for (let i = source.indexOf('{', start); i < source.length; i++) {
        if (source[i] === '{') { depth++; started = true; }
        if (source[i] === '}' && --depth === 0 && started) return source.slice(start, i + 1);
    }
    return '';
}

function countToastCalls(source) {
    if (!source) return 0;
    let count = 0;
    const programs = source === APP ? modulePrograms(source, APP_FILE, { ecmaVersion: 'latest', sourceType: 'script' })
        : [acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script' })];
    function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression' && node.callee && node.callee.type === 'Identifier' &&
            ['showToast', 'showLiveToast', 'reannounceOrShowToast'].includes(node.callee.name)) count++;
        Object.keys(node).forEach((key) => {
            if (key === 'start' || key === 'end') return;
            const value = node[key];
            if (Array.isArray(value)) value.forEach(walk);
            else walk(value);
        });
    }
    programs.forEach(walk);
    return count;
}

const TOAST_SEMANTIC_MARK = /^(?:⚠️|❌|⛔|🚫|✅|🎉|🔓|⏱️|⏳|🔄|ℹ️|📍|🔒)/u;

function staticToastHeads(node) {
    if (!node) return [];
    if (node.type === 'Literal' && typeof node.value === 'string') return [node.value];
    if (node.type === 'TemplateLiteral') return [node.quasis[0] && node.quasis[0].value ? node.quasis[0].value.cooked || '' : ''];
    if (node.type === 'ConditionalExpression') return staticToastHeads(node.consequent).concat(staticToastHeads(node.alternate));
    if (node.type === 'SequenceExpression') return staticToastHeads(node.expressions[node.expressions.length - 1]);
    if (node.type === 'BinaryExpression' && node.operator === '+') return staticToastHeads(node.left);
    if (node.type === 'LogicalExpression') return staticToastHeads(node.left).concat(staticToastHeads(node.right));
    return [];
}

function unmarkedStaticToasts(source) {
    if (!source) return ['missing source'];
    const rows = [];
    const programs = source === APP ? modulePrograms(source, APP_FILE, { ecmaVersion: 'latest', sourceType: 'script', locations: true })
        : [acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script', locations: true })];
    function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression' && node.callee && node.callee.type === 'Identifier' && node.callee.name === 'showToast') {
            const explicitKind = node.arguments[1] && node.arguments[1].type === 'Literal' && node.arguments[1].value;
            if (!explicitKind) {
                staticToastHeads(node.arguments[0]).forEach((head) => {
                    if (head && !TOAST_SEMANTIC_MARK.test(head)) rows.push((source === APP ? at('app.js', node.loc.start.line) : 'probe:' + node.loc.start.line) + ': ' + head.slice(0, 80));
                });
            }
        }
        Object.keys(node).forEach((key) => {
            if (key === 'start' || key === 'end' || key === 'loc') return;
            const value = node[key];
            if (Array.isArray(value)) value.forEach(walk);
            else walk(value);
        });
    }
    programs.forEach(walk);
    return rows;
}

// ⛔ «✅ មុនការសរសេរ» ៖ ការសរសេរ DB ដែលនៅ **ក្រោយ** toast ✅ ក្នុង function ដដែល (ឡើងតាម block រហូតដល់ `return`/`throw`)
//    មានន័យថា App ប្រកាសជោគជ័យមុនដឹងលទ្ធផល ➜ អានតាម AST · មិនពឹងលើអត្ថបទសារ
const FUNCTION_NODE = /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/;
const DB_WRITE_METHODS = new Set(['set', 'update', 'remove', 'push', 'runTransaction']);
function childNodes(node) {
    return Object.keys(node).filter((key) => !['type', 'start', 'end', 'loc'].includes(key))
        .flatMap((key) => (Array.isArray(node[key]) ? node[key] : [node[key]]))
        .filter((child) => child && typeof child.type === 'string');
}
function isSuccessToast(node) {
    return node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'showToast'
        && staticToastHeads(node.arguments[0]).some((head) => head.startsWith('✅'));
}
function isDbWrite(node) {
    if (node.type !== 'CallExpression') return false;
    if (node.callee.type === 'Identifier') return /^(?:dbOp|patchHistoryItemFields|saveSingle\w+ToFirebase|run\w*Transaction)$/.test(node.callee.name);
    if (node.callee.type !== 'MemberExpression' || node.callee.computed || !DB_WRITE_METHODS.has(node.callee.property.name)) return false;
    const owner = node.callee.object;
    const name = owner.type === 'Identifier' ? owner.name : owner.type === 'MemberExpression' && !owner.computed ? owner.property.name : '';
    return /(?:^|[a-z])(?:fb|Fb|sdk|Sdk)$/.test(name);
}
function runsDbWrite(node) {
    return !FUNCTION_NODE.test(node.type) && (isDbWrite(node) || childNodes(node).some(runsDbWrite));
}
function successBeforeWrite(programs, place) {
    const found = { toasts: 0, early: [] };
    function walk(node, trail) {
        if (isSuccessToast(node)) {
            found.toasts++;
            for (let i = trail.length - 1; i > 0 && !FUNCTION_NODE.test(trail[i - 1].type); i--) {
                const list = trail[i - 1].type === 'SwitchCase' ? trail[i - 1].consequent : trail[i - 1].body;
                if (!Array.isArray(list)) continue;
                const rest = list.slice(list.indexOf(trail[i]) + 1);
                const stop = rest.findIndex((statement) => /^(?:Return|Throw|Break|Continue)Statement$/.test(statement.type));
                if ((stop === -1 ? rest : rest.slice(0, stop + 1)).some(runsDbWrite)) {
                    found.early.push(place(node.loc.start.line) + ': ' + staticToastHeads(node.arguments[0]).join(' | ').slice(0, 80));
                }
                if (stop !== -1) break;
            }
        }
        childNodes(node).forEach((child) => walk(child, trail.concat(child)));
    }
    programs.forEach((program) => walk(program, [program]));
    return found;
}
// toast ✅ ទាំងអស់របស់ function ត្រូវនៅក្នុងអ្នកបញ្ចប់ (`const settle… = …`) ដែលហៅតែពេល Server ឆ្លើយ
function successOutsideSettle(fnSource) {
    const found = { toasts: 0, outside: [] };
    if (!fnSource) return found;
    (function walk(node, settled) {
        if (isSuccessToast(node)) {
            found.toasts++;
            if (!settled) found.outside.push(staticToastHeads(node.arguments[0]).join(' | ').slice(0, 80));
        }
        const owns = node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && /^settle/.test(node.id.name)
            && node.init && FUNCTION_NODE.test(node.init.type);
        childNodes(node).forEach((child) => walk(child, settled || owns));
    })(acorn.parse(fnSource, { ecmaVersion: 'latest' }), false);
    return found;
}

ok('អាន App ទាំងពីរបាន និង parse JavaScript ពិត', APP.length > 100000 && KEYGEN.length > 10000);
const appToastCalls = countToastCalls(APP);
const keygenToastCalls = countToastCalls(KEYGEN);
ok('inventory គ្របដណ្ដប់ ZoeW toast/live-toast >= 130 call-sites', appToastCalls >= 130, appToastCalls);
ok('inventory គ្របដណ្ដប់ ZoeKeyGen toast/live-toast >= 20 call-sites', keygenToastCalls >= 20, keygenToastCalls);
const appUnmarkedToasts = unmarkedStaticToasts(APP);
const keygenUnmarkedToasts = unmarkedStaticToasts(KEYGEN);
ok('ZoeW static toast ទាំងអស់កំណត់ន័យ success/warning/pending/error/info ច្បាស់', appUnmarkedToasts.length === 0, appUnmarkedToasts);
ok('ZoeKeyGen static toast ទាំងអស់កំណត់ន័យ success/warning/pending/error/info ច្បាស់', keygenUnmarkedToasts.length === 0, keygenUnmarkedToasts);
{
    const parse = (source) => [acorn.parse(source, { ecmaVersion: 'latest', locations: true })];
    const probe = (body) => successBeforeWrite(parse('async function p(){' + body + '}'), String).early.length;
    ok('ឧបករណ៍វាស់ «✅ មុនការសរសេរ» ចាប់រាងខុស និងមិនចាប់រាងត្រូវ',
        probe("showToast('✅ x'); await dbOp(1);") === 1 && probe("if (a) { showToast(`✅ ${n}`); } return fb.update(r, v);") === 1
        && probe("showToast(late ? '✅ x' : '⏳ y'); await firebaseState.fb.runTransaction(r, f);") === 1
        && probe("await dbOp(1); showToast('✅ x');") === 0 && probe("if (a) { showToast('✅ x'); return; } await dbOp(1);") === 0
        && probe("fb.update(r, v).then(() => { showToast('✅ x'); }); await fb.set(r, v);") === 0);
    const app = APP ? successBeforeWrite(modulePrograms(APP, APP_FILE, { ecmaVersion: 'latest', sourceType: 'script', locations: true }),
        (line) => at('app.js', line)) : { toasts: 0, early: [] };
    const keygen = KEYGEN ? successBeforeWrite(parse(KEYGEN), (line) => 'ZoeKeyGen/app.js:' + line) : { toasts: 0, early: [] };
    ok('⛔ ZoeW ៖ គ្មាន toast ✅ ណាលោតមុនការសរសេរ DB ក្នុង function ដដែល', app.toasts >= 40 && app.early.length === 0, app);
    ok('⛔ ZoeKeyGen ៖ គ្មាន toast ✅ ណាលោតមុនការសរសេរ DB ក្នុង function ដដែល', keygen.toasts >= 20 && keygen.early.length === 0, keygen);
}
ok('ZTO auto-fill មិនប្រើ success toast ខណៈកំពុងរក្សាទុក',
    !/showToast\(["'`]✅[^"'`]*កំពុងរក្សាទុក/.test(APP));

const rateFn = sliceFn(APP, 'saveExchangeRate');
const lockerSettingsFn = sliceFn(APP, 'saveLockerSettings');
const lockerScanFn = sliceFn(APP, 'handleLockerScan');
const allCloseFn = sliceFn(APP, 'toggleCloseStatus');
const markFn = sliceFn(APP, 'setCallMark');
const phoneFn = sliceFn(APP, 'saveEditedPhone');
const logoutFn = sliceFn(APP, 'logoutApp');
const clearBiometricFn = sliceFn(APP, 'clearBiometricRecord');
const toggleBiometricFn = sliceFn(APP, 'toggleBiometricUnlock');
const forgetPinFn = sliceFn(APP, 'forgetAppLockPin');
const closeCoreFn = sliceFn(APP, 'applyBarcodeCloseChange');
const deleteFn = sliceFn(APP, 'deleteSingleItem');
const queuePatchFn = sliceFn(APP, 'queueHistoryPatchRetry');
const flushPatchFn = sliceFn(APP, 'flushPendingHistoryPatches');
const prepareScanFn = sliceFn(APP, 'preparePendingScan');
const saveScanFn = sliceFn(APP, 'addOrUpdateEntry');
const trashSlotFn = sliceFn(APP, 'claimCleanupTrashSlot');

ok('អត្រាប្រាក់៖ success ចងក្រោយ dbOp និងមាន late-write outcome',
    /^\s*async function saveExchangeRate/.test(rateFn) && /await dbOp\(/.test(rateFn) && /armLateWrite\(/.test(rateFn));
ok('ការកំណត់ Locker៖ ពិនិត្យលទ្ធផល localStorage មុន success',
    /safeStoreSet[\s\S]*safeStoreSet[\s\S]*if\s*\([^)]*(?:saved|Saved)/.test(lockerSettingsFn));
ok('Locker lookup៖ មិនអះអាង not-found/already-there ពេល listener stale',
    /dbListenerViewIsStale\(DB_LISTENER_KEY_HISTORY\)/.test(lockerScanFn));
// អត្ថបទ ✅ នៃការបិទ/បើកស្ថិតតែក្នុង `saved` របស់បញ្ជីពាក្យ ហើយអ្នកបញ្ចប់រួម (`settleClose`) បង្ហាញវាតែក្រោយ committed ពិត
const settleCloseFn = sliceFn(APP, 'settleClose');
const successKeys = (fnSource) => {
    const keys = [];
    if (!fnSource) return keys;
    (function walk(node, key) {
        if (node.type === 'TemplateElement' && node.value.raw.startsWith('✅') || node.type === 'Literal' && typeof node.value === 'string' && node.value.startsWith('✅')) keys.push(key);
        childNodes(node).forEach((child) => walk(child, node.type === 'Property' && node.key.type === 'Identifier' ? node.key.name : key));
    })(acorn.parse(fnSource, { ecmaVersion: 'latest' }), '');
    return keys;
};
ok('បិទ/បើក៖ អ្នកបញ្ចប់រួមបង្ហាញ success តែក្រោយ committed ពិត និងការទទួលស្គាល់របស់ server',
    /if \(!run\.serverApplied \|\| !\(closeResult && closeResult\.committed\) \|\| acknowledged === null\) \{[\s\S]*?return false;\s*\}[\s\S]*if \(!steps\.silent && collectedSaved && pickupSaved\) showToast\(steps\.words\.saved\(late\)\)/.test(settleCloseFn)
    && (APP.match(/\bwords\.saved\(/g) || []).length === 1 && successKeys(settleCloseFn).length === 0, settleCloseFn.slice(0, 200));
for (const [label, action, words] of [['បិទ/បើក Barcode', closeCoreFn, 'barcodeCloseWords'], ['បិទ/បើកបញ្ជី', allCloseFn, 'rowCloseWords']]) {
    const keys = successKeys(sliceFn(APP, words));
    ok(label + '៖ success ស្ថិតតែក្នុងពាក្យ `saved` ហើយ action បញ្ជូនវាទៅអ្នកបញ្ចប់រួម',
        keys.length === 2 && keys.every((key) => key === 'saved') && successOutsideSettle(action).toasts === 0
        && new RegExp('return sendClose\\(run, \\{\\s*words: ' + words + '\\(').test(action), { keys, toasts: successOutsideSettle(action) });
}
ok('សម្គាល់ការខល៖ success ពិនិត្យ saved outcome មិនប្រកាសភ្លាម',
    /patchHistoryItemFields[\s\S]*\.then\([\s\S]*if\s*\(saved/.test(markFn));
ok('កែលេខទូរស័ព្ទ៖ success ស្ថិតក្នុង saved branch (ផ្ទាល់ក្នុង `.then` ឬក្នុង settle ដែល `.then` ហៅ ពេលមិន `pending`)',
    (/\.then\((?:async )?\(saved\)[\s\S]*if\s*\(saved\)[\s\S]*showToast/.test(phoneFn)
        || (/const (\w+) = (?:async )?\(saved\) => \{[\s\S]*?if\s*\(saved\)\s*\{[\s\S]*?showToast/.test(phoneFn)
            && new RegExp('\\.then\\((?:async )?\\(saved\\)[\\s\\S]*if\\s*\\(saved !== \'pending\'\\)\\s*(?:await )?' + /const (\w+) = (?:async )?\(saved\) => \{/.exec(phoneFn)[1] + '\\(saved\\)').test(phoneFn))) &&
    successOutsideSettle(phoneFn).toasts >= 1 && successOutsideSettle(phoneFn).outside.length === 0, successOutsideSettle(phoneFn));
ok('signOut បរាជ័យ៖ សាខា `.catch` ព្រមានអ្នកប្រើ និងមិនប្រកាស success',
    /\.catch\([\s\S]*showToast\([\s\S]*⚠️/.test(logoutFn) && !/✅/.test(logoutFn.slice(logoutFn.lastIndexOf('.catch('))));
ok('បិទ biometric៖ storage failure ត្រូវរក្សាស្ថានភាពចាស់ និងមិនប្រកាស success',
    /return true/.test(clearBiometricFn) && /return false/.test(clearBiometricFn) &&
    /if\s*\(!clearBiometricRecord\(\)\)[\s\S]*return/.test(toggleBiometricFn));
ok('ភ្លេច PIN៖ ពិនិត្យ removeItem និងបំបែក signOut success/failure',
    /if\s*\(!safeStoreRemove\(appLocalStore, 'zoew_security_pin_hash'\)\)/.test(forgetPinFn) &&
    /finish\(true\)/.test(forgetPinFn) && /finish\(false\)/.test(forgetPinFn));
ok('លុបកញ្ចប់៖ outer failure មិនអះអាង rollback ដែលមិនបានផ្ទៀងផ្ទាត់',
    /មិនអាចបញ្ជាក់ថាទិន្នន័យបានផ្លាស់ប្តូរឡើយ/.test(deleteFn));
ok('offline call-mark៖ queue រក្សា success toast រហូតដល់ reconnect commit',
    /successToast/.test(queuePatchFn) && /entry\.successToast[\s\S]*showToast/.test(flushPatchFn));
ok('scan/trash helper៖ database ឬម្ចាស់វគ្គអវត្តមានត្រូវ reject មិនមែន resolve ជោគជ័យ',
    /if \(!scope \|\| !db \|\| !fb\) throw /.test(prepareScanFn) &&
    /preparePendingScan\([\s\S]*?catch \((\w+)\) \{\s*return Promise\.reject\(\1\);/.test(saveScanFn) &&
    /if \(!owner \|\| admission !== 'ok'\) throw /.test(trashSlotFn));

async function runRateSessionChecks() {
    const names = ['saveExchangeRate', 'usableExchangeRate', 'dbOp', 'dbOpStalled', 'withTimeout', 'armLateWrite'];
    const functions = names.map((name) => {
        const found = sliceFn(APP, name);
        ok('អត្រាប្រាក់៖ ស្រង់ helper ពិត ' + name, !!found);
        return found || 'async function ' + name + '() { return false; }';
    }).join('\n') + '\n' + (sliceFn(APP, 'captureAuthDatabaseGuard') || 'function captureAuthDatabaseGuard() { return () => true; }');
    const changes = {
        'ជំនាន់ auth': (c) => { c.authGeneration++; },
        'database': (c) => { c.db = {}; },
        'អ្នកប្រើ': (c) => { c.auth.currentUser = { uid: 'u2' }; },
        'អង្គភាព auth': (c) => { c.auth = { currentUser: c.auth.currentUser }; }
    };
    const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    let writesReached = 0, lateReached = 0;
    for (const schedule of ['ភ្លាម', 'ពិដានមុនប្ដូរ', 'ពិដានក្រោយប្ដូរ']) {
        for (const accepted of [true, false]) {
            for (const change of [null, ...Object.keys(changes)]) {
                let resolveWrite, rejectWrite;
                const effects = [];
                const timers = new Map();
                let timerId = 0;
                const context = vm.createContext({
                    Promise, Error, console: { error() {} }, window: { ZoeErrors: null },
                    authGeneration: 7, auth: { currentUser: { uid: 'u1' } }, db: {}, dbRefExchangeRate: {},
                    EXCHANGE_RATE_MIN: 4000, EXCHANGE_RATE_MAX: 4200,
                    exchangeRateRiel: 4100, exchangeRateObservedVersion: 0, exchangeRateSaveInFlight: false,
                    fb: { set: () => { writesReached++; return new Promise((resolve, reject) => { resolveWrite = resolve; rejectWrite = reject; }); } },
                    appLocalStore: memoryStorage(),
                    safeStoreSet: (store, key, value) => { store.setItem(key, value); effects.push('store:' + value); return true; },
                    showToast: (message) => effects.push('toast:' + message),
                    refreshCurrentHistoryView: () => effects.push('render'), closeModal() {},
                    document: { getElementById: () => ({ value: '4200' }) },
                    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
                    clearTimeout: (id) => timers.delete(id),
                    queueMicrotask
                });
                // ⛔ ស្រទាប់ React (`fieldValue` · ប្រអប់) — កូដពិតពីទិដ្ឋភាពដដែល (`react-view.js`)
                const declaredConfig = { databaseURL: 'https://toast-rate-fixture.firebaseio.com' };
                authRuntime.prepare(context, declaredConfig);
                vm.runInContext(authRuntime.withoutBindings(reactRuntime(APP, { exclude: names, context })), context);
                authRuntime.install(context, declaredConfig);
                // ⛔ `dbOp` ពិតហៅ `probeDatabaseLiveness()` ពេលព្យួរ (ការវាស់ភាពរស់ ៖ `emu/app-network-e2e-test`) ➜ stub «មិនវាស់»
                vm.runInContext('var probeDatabaseLiveness = function () { return Promise.resolve(null); };', context);
                vm.runInContext(DB_OP_TIMEOUT_DECL + '\n' + functions, context);
                const pending = context.saveExchangeRate();
                const timeout = [...timers.values()].find((entry) => entry.ms === DB_OP_TIMEOUT_VALUE);
                if (schedule === 'ពិដានមុនប្ដូរ' && timeout) { timeout.fn(); await pending; lateReached++; }
                if (change) {
                    changes[change](context);
                    context.exchangeRateRiel = 4400;
                }
                effects.length = 0;
                if (schedule === 'ពិដានក្រោយប្ដូរ' && timeout) { timeout.fn(); await pending; lateReached++; }
                if (accepted && resolveWrite) resolveWrite();
                if (!accepted && rejectWrite) rejectWrite(new Error('permission_denied'));
                await pending;
                await tick();
                const label = schedule + ' · ' + (accepted ? 'ទទួលយក' : 'បដិសេធ') + ' · ' + (change || 'វគ្គដដែល');
                if (change) {
                    ok('អត្រាប្រាក់ចាស់មិនជាន់ 4400 របស់វគ្គថ្មី ឬបង្ហាញសារ ៖ ' + label,
                        context.exchangeRateRiel === 4400 && effects.length === 0 && context.exchangeRateSaveInFlight === false,
                        { rate: context.exchangeRateRiel, effects, locked: context.exchangeRateSaveInFlight });
                } else {
                    ok('អត្រាប្រាក់ទិសផ្ទុយ៖ វគ្គដដែលនៅបញ្ចប់/ដកវិញត្រឹមត្រូវ ៖ ' + label,
                        context.exchangeRateRiel === (accepted ? 4200 : 4100)
                        && effects.some((effect) => effect.startsWith('toast:')) && context.exchangeRateSaveInFlight === false,
                        { rate: context.exchangeRateRiel, effects });
                }
            }
        }
    }
    ok('អត្រាប្រាក់៖ ជាន់អប្បបរមាសរសេរពិត និងពិដានពិត', writesReached === 30 && lateReached === 20,
        { writesReached, lateReached });
}

let chromium = null;
try { chromium = require('playwright-core').chromium; } catch (e) {}
const CHROME = process.env.TOAST_ACTION_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png' };

function serve(dir) {
    return new Promise((resolve) => {
        const server = http.createServer((request, response) => {
            let requestPath = decodeURIComponent(request.url.split('?')[0]);
            if (requestPath === '/') requestPath = '/index.html';
            const file = path.join(dir, requestPath);
            if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
                response.writeHead(404);
                response.end();
                return;
            }
            response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
            response.end(fs.readFileSync(file));
        });
        server.listen(0, '127.0.0.1', () => resolve(server));
    });
}

const LICENSE_STUB = `window.ZoeLicense={getStatus:()=>Promise.resolve({state:'active'}),setServerTimeOffset(){},syncServerTime:()=>Promise.resolve(),activate:()=>Promise.resolve({ok:true}),verifyKeyString:()=>Promise.resolve({ok:true}),clearActivation(){}};` + require('./browser-clock-fixture.cjs').CLOCK_FIXTURE;

const BOOT = function (seed) {
    const store = JSON.parse(JSON.stringify(seed));
    const listeners = [];
    let historyMode = 'normal';
    let historyPath = '';
    let historyFixtureError = '';
    let exchangeMode = 'normal';
    let heldHistory = null;
    let heldExchange = null;
    function clone(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
    function getPath(rawPath) {
        if (!rawPath || rawPath === '/') return store;
        let current = store;
        for (const part of rawPath.split('/').filter(Boolean)) {
            if (!current || typeof current !== 'object') return null;
            current = current[part];
        }
        return current === undefined ? null : current;
    }
    function setPath(rawPath, value) {
        const parts = rawPath.split('/').filter(Boolean);
        let current = store;
        for (let i = 0; i < parts.length - 1; i++) {
            if (!current[parts[i]] || typeof current[parts[i]] !== 'object') current[parts[i]] = {};
            current = current[parts[i]];
        }
        if (!parts.length) return;
        const key = parts[parts.length - 1];
        if (value === null) delete current[key]; else current[key] = clone(value);
    }
    function snapshot(rawPath) {
        const value = getPath(rawPath);
        return { val: () => clone(value), exists: () => value !== null && value !== undefined };
    }
    function fireAll() {
        listeners.forEach((entry) => entry.callback(entry.path === '.info/connected' ? { val: () => true } : snapshot(entry.path)));
    }
    function applyTransaction(ref, updater) {
        const current = getPath(ref.path);
        const next = updater(clone(current));
        if (next === undefined) return { committed: false, snapshot: snapshot(ref.path) };
        setPath(ref.path, next);
        fireAll();
        return { committed: true, snapshot: snapshot(ref.path) };
    }
    window.__toastTruthControl = {
        holdHistory(id) {
            if (!id || heldHistory) { historyFixtureError = 'History fixture hold unavailable'; throw new Error(historyFixtureError); }
            historyPath = 'zoew_scan_history_cod_dod/' + id;
            historyMode = 'hold';
        },
        historyError() { return historyFixtureError; },
        historyHeld(id) { return !!heldHistory && heldHistory.ref.path === 'zoew_scan_history_cod_dod/' + id; },
        resolveHistory(ok, id) {
            if (!heldHistory || heldHistory.ref.path !== 'zoew_scan_history_cod_dod/' + id) return false;
            const held = heldHistory;
            heldHistory = null;
            historyMode = 'normal';
            if (!ok) held.reject(new Error('permission_denied'));
            else held.resolve(applyTransaction(held.ref, held.updater));
            return true;
        },
        holdExchange() { exchangeMode = 'hold'; },
        resolveExchange(ok) {
            const held = heldExchange;
            heldExchange = null;
            exchangeMode = ok ? 'normal' : 'reject';
            if (!held) return false;
            if (!ok) held.reject(new Error('permission_denied'));
            else { if (held.values) Object.keys(held.values).forEach(key => setPath((held.ref.path ? held.ref.path + '/' : '') + key, held.values[key])); else setPath(held.ref.path, held.value); fireAll(); held.resolve(); }
            return true;
        }
    };
    const user = { uid: 'toast-user', email: 'toast@example.test', getIdToken: () => Promise.resolve('token'), metadata: { lastSignInTime: new Date().toISOString() } };
    window.firebaseSDK = {
        initializeApp: () => ({ name: 'toast' }), getApps: () => [], deleteApp: () => Promise.resolve(),
        getAuth: () => ({ currentUser: user }), onAuthStateChanged: (auth, cb) => { setTimeout(() => cb(user), 0); return () => {}; },
        signInWithEmailAndPassword: () => Promise.resolve({ user }), signOut: () => Promise.resolve(),
        setPersistence: () => Promise.resolve(), browserLocalPersistence: {}, browserSessionPersistence: {},
        getIdTokenResult: () => Promise.resolve({ authTime: new Date().toISOString(), claims: {} }),
        getDatabase: () => ({}), ref: (db, rawPath) => ({ path: rawPath === undefined ? '' : String(rawPath) }),
        onValue: (ref, callback) => { listeners.push({ path: ref.path, callback }); setTimeout(() => callback(ref.path === '.info/connected' ? { val: () => true } : snapshot(ref.path)), 0); return () => {}; },
        off: () => {}, goOnline: () => {}, get: (ref) => Promise.resolve(snapshot(ref.path)),
        set: (ref, value) => {
            if (ref.path === 'zoew_settings/exchange_rate' && exchangeMode === 'reject') return Promise.reject(new Error('permission_denied'));
            if (ref.path === 'zoew_settings/exchange_rate' && exchangeMode === 'hold') {
                return new Promise((resolve, reject) => { heldExchange = { ref, value, resolve, reject }; });
            }
            setPath(ref.path, value); fireAll(); return Promise.resolve();
        },
        update: (ref, values) => { const exchange = Object.keys(values).some(key => (ref.path ? ref.path + '/' : '') + key === 'zoew_settings/exchange_rate'); if (exchangeMode === 'reject' && exchange) return Promise.reject(new Error('permission_denied')); if (exchangeMode === 'hold' && exchange) return new Promise((resolve, reject) => { heldExchange = { ref, values, resolve, reject }; }); const base = ref.path ? ref.path + '/' : ''; Object.keys(values).forEach((key) => setPath(base + key, values[key])); fireAll(); return Promise.resolve(); },
        runTransaction: (ref, updater) => {
            if (ref.path === historyPath && historyMode === 'hold') {
                if (heldHistory) { historyFixtureError = 'History fixture transaction overlap'; throw new Error(historyFixtureError); }
                return new Promise((resolve, reject) => { heldHistory = { ref, updater, resolve, reject }; });
            }
            return Promise.resolve(applyTransaction(ref, updater));
        }
    };
    window.dispatchEvent(new Event('firebasesdkready'));
};

function seedData() {
    const now = Date.now();
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Phnom_Penh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const parcel = (id, code, phone) => ({ id, phone, scanDate: date, createdAt: now, cod: 1, dod: 0, price: 1, count: 1, barcode: code, time: '10:00', isClosed: false, barcodes: [{ code, cod: 1, dod: 0, isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now }] });
    return {
        zoew_scan_history_cod_dod: {
            id_close: parcel('id_close', 'CLOSE1', '010000001'),
            id_mark: parcel('id_mark', 'MARK1', '010000002'),
            id_phone: parcel('id_phone', 'PHONE1', '010000003')
        },
        zoew_recently_deleted_cod_dod: {}, zoew_daily_revenue_cod_dod: {}, zoew_monthly_revenue_cod_dod: {},
        zoew_daily_pickup_cod_dod: {}, zoew_barcode_registry: {}, zoew_settings: { exchange_rate: 4100 }
    };
}

async function runBrowser() {
    const server = await serve(APP_DIR);
    const browser = await chromium.launch({ executablePath: CHROME });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const port = server.address().port;
    try {
        page.on('dialog', (dialog) => dialog.accept());
        await acceptAsks(page);
        await page.route('**', (route) => {
            const url = route.request().url();
            if (url.includes('/license-verify.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
            if (url.startsWith('http://127.0.0.1:' + port)) return route.continue();
            return route.abort();
        });
        await page.addInitScript(`window.localStorage.setItem('zoew_firebase_config', ${JSON.stringify(JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }))});`);
        await page.addInitScript('(' + BOOT.toString() + ')(' + JSON.stringify(seedData()) + ');');
        await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForFunction(() => typeof window.toggleCloseStatus === 'function' && document.getElementById('toastContainer'));
        await page.waitForTimeout(800);

        // ⛔ មិនលុប DOM របស់ `#toastContainer` ផ្ទាល់ ៖ React ជាម្ចាស់កូនរបស់វា ➜ ការលុបត្រង់ៗធ្វើឲ្យ tree ដួល។
        //    «សម្អាត» = ចងចាំ toast ដែលមានរួច ➜ `toastText()` អានតែ toast **ថ្មី** (អ្វីដែលអ្នកប្រើឃើញក្រោយសកម្មភាព)។
        const clearToasts = () => page.evaluate(() => {
            window.__seenToasts = new WeakSet(Array.from(document.getElementById('toastContainer').children));
        });
        const toastText = () => page.evaluate(() => Array.from(document.getElementById('toastContainer').children)
            .filter((el) => !(window.__seenToasts && window.__seenToasts.has(el))).map((el) => el.textContent).join(' '));

        const settleHistory = (id, accepted) => page.evaluate(async ({ id, accepted }) => {
            const control = window.__toastTruthControl;
            if (control.historyError()) throw new Error(control.historyError());
            if (!control.historyHeld(id) || !control.resolveHistory(accepted, id)) throw new Error('History fixture ACK target missing: ' + id);
            if (!window.__truthAction || typeof window.__truthAction.then !== 'function') throw new Error('Action completion promise missing: ' + id);
            const result = await window.__truthAction;
            if (control.historyError()) throw new Error(control.historyError());
            return result;
        }, { id, accepted });

        await clearToasts();
        await page.evaluate(() => { window.__toastTruthControl.holdHistory('id_close'); window.__truthAction = window.toggleCloseStatus('id_close'); });
        await page.waitForTimeout(80);
        let before = await toastText();
        ok('browser៖ បិទបញ្ជីកំពុងរង់ចាំ transaction មិនប្រកាស success មុន', !/✅|ជោគជ័យ|រួចរាល់/.test(before), before);
        await settleHistory('id_close', true);
        await page.waitForTimeout(80);
        let after = await toastText();
        ok('browser៖ បិទបញ្ជី commit រួច ទើបប្រកាស success', /Firebase/.test(after) && /បញ្ជី/.test(after), after);

        await clearToasts();
        await page.evaluate(() => { window.__toastTruthControl.holdHistory('id_close'); window.__truthAction = window.toggleCloseStatus('id_close'); });
        await page.waitForTimeout(50);
        await settleHistory('id_close', false);
        await page.waitForTimeout(80);
        after = await toastText();
        ok('browser៖ បិទបញ្ជី Firebase reject ➜ rollback warning គ្មាន success',
            /⚠️|❌/.test(after) && !/✅/.test(after), after);

        await clearToasts();
        await page.evaluate(() => { window.openCallMarkModal('id_mark'); window.__toastTruthControl.holdHistory('id_mark'); window.__truthAction = window.setCallMark('no-answer'); });
        await page.waitForTimeout(80);
        before = await toastText();
        ok('browser៖ សម្គាល់ការខល មិនប្រកាសរួចរាល់មុន commit', !/✅/.test(before), before);
        await settleHistory('id_mark', true);
        await page.waitForTimeout(100);
        after = await toastText();
        ok('browser៖ សម្គាល់ការខល commit រួច ទើបប្រកាស success', /សម្គាល់/.test(after) && /Firebase/.test(after), after);

        await clearToasts();
        await page.evaluate(() => { window.openCallMarkModal('id_mark'); window.__toastTruthControl.holdHistory('id_mark'); window.__truthAction = window.setCallMark('wrong-number'); });
        await page.waitForTimeout(50);
        await settleHistory('id_mark', false);
        await page.waitForTimeout(100);
        after = await toastText();
        ok('browser៖ សម្គាល់ការខល Firebase reject ➜ warning គ្មាន success',
            /⚠️|❌/.test(after) && !/✅/.test(after), after);

        await clearToasts();
        await page.evaluate(() => { window.openEditModal('id_phone'); document.getElementById('editPhoneInput').value = '012345678'; window.__toastTruthControl.holdHistory('id_phone'); window.__truthAction = window.saveEditedPhone(); });
        await page.waitForTimeout(80);
        before = await toastText();
        ok('browser៖ កែលេខទូរស័ព្ទ មិនប្រកាសរួចរាល់មុន commit', !/✅/.test(before), before);
        await settleHistory('id_phone', true);
        await page.waitForTimeout(100);
        after = await toastText();
        ok('browser៖ កែលេខទូរស័ព្ទ commit រួច ទើបប្រកាស success', /លេខទូរស័ព្ទ/.test(after) && /Firebase/.test(after), after);

        await clearToasts();
        await page.evaluate(() => { window.openEditModal('id_phone'); document.getElementById('editPhoneInput').value = '011111111'; window.__toastTruthControl.holdHistory('id_phone'); window.__truthAction = window.saveEditedPhone(); });
        await page.waitForTimeout(50);
        await settleHistory('id_phone', false);
        await page.waitForTimeout(80);
        after = await toastText();
        ok('browser៖ កែលេខទូរស័ព្ទ Firebase reject ➜ rollback warning គ្មាន success',
            /⚠️|❌/.test(after) && !/✅/.test(after), after);

        await clearToasts();
        await page.evaluate(() => { window.openExchangeRateModal(); document.getElementById('exchangeRateInput').value = '4200'; window.__toastTruthControl.holdExchange(); window.__truthAction = window.saveExchangeRate(); });
        await page.waitForTimeout(80);
        before = await toastText();
        ok('browser៖ អត្រាប្រាក់ មិនប្រកាសរក្សាទុកមុន Firebase', !/✅/.test(before), before);
        await page.evaluate(() => window.__toastTruthControl.resolveExchange(true));
        await page.evaluate(async () => { if (window.__truthAction) await window.__truthAction; });
        await page.waitForTimeout(80);
        after = await toastText();
        ok('browser៖ អត្រាប្រាក់ Firebase resolve រួច ទើប success', /អត្រាប្រាក់/.test(after) && /Firebase/.test(after), after);

        await clearToasts();
        await page.evaluate(() => { window.openExchangeRateModal(); document.getElementById('exchangeRateInput').value = '4180'; window.__toastTruthControl.holdExchange(); window.__truthAction = window.saveExchangeRate(); });
        await page.waitForTimeout(50);
        await page.evaluate(() => window.__toastTruthControl.resolveExchange(false));
        await page.evaluate(async () => { if (window.__truthAction) await window.__truthAction; });
        await page.waitForTimeout(80);
        after = await toastText();
        ok('browser៖ អត្រាប្រាក់ Firebase reject ➜ warning គ្មាន success ក្លែងក្លាយ', /⚠️|❌/.test(after) && !/បានរក្សាទុកអត្រាប្រាក់/.test(after), after);
    } finally {
        await browser.close();
        server.close();
    }
}

(async () => {
    await runRateSessionChecks();
    if (!chromium || !fs.existsSync(CHROME) || !APP) {
        ok('browser truth test អាចចាប់ផ្តើមបាន', false, 'Chromium/app unavailable');
    } else {
        try { await runBrowser(); }
        catch (error) { ok('browser truth flow បញ្ចប់ដោយគ្មាន exception', false, error && error.stack ? error.stack : String(error)); }
    }
    console.log('\n' + (fail ? 'FAIL ' + fail + ' / ជោគជ័យ ' + pass : 'PASS ' + pass + '/' + pass));
    process.exit(fail ? 1 : 0);
})();
