const { modulePrograms } = require('./audit-module-ast');
// ⛔ ថ្នាក់កំហុស៖ **ការហៅ Firebase ដែល *ព្យួរ* (មិនឆ្លើយ មិនបដិសេធ) ធ្វើឲ្យ
// សោ in-flight ជាប់ជារៀងរហូត ➜ មុខងារងាប់ស្ងាត់ៗរហូតដល់បិទបើក App។**
//
// នេះជា **មេរៀន 2.22.4 (សំណួរទី ៩ — «តើ checker ដាក់ dependency ក្នុង
// *របៀបបរាជ័យ* ណា?») ដែលអនុវត្តលើ Firebase SDK ជំនួស `fetch`**។
//
// RTDB **មិនបដិសេធការសរសេរពេលក្រៅបណ្តាញទេ** — វាចាក់ជួរក្នុងឧបករណ៍ ហើយ
// promise ដោះ **តែពេល server ឆ្លើយតប**។ ដូច្នេះលើតំណ «ភ្ជាប់តែស្លាប់»
// (WiFi សាធារណៈមុន login · តំបន់សេវាអន់ · proxy ដែលទទួល TCP រួចស្ងាត់)
// រាល់ `await fb.runTransaction(...)` ដែលគ្មានពិដាន **ព្យួរអស់កល្ប**។
//
// វាស់បានលើ tree មុនកែ (stub ដែលព្យួរ)៖
//   · `resetPickupStats`        ➜ `pickupResetInFlight` ជាប់ `true` · **គ្មាន toast**
//     ➜ ប៊ូតុង «♻️ Reset ចំនួនយករួច» **ងាប់ស្ងាត់ៗ** រហូតដល់បិទបើក App
//   · `clearHistory`            ➜ `clearHistoryInFlight` ជាប់ដដែល
//   · `flushPendingHistoryPatches` ➜ `historyPatchFlushInFlight` ជាប់ ➜
//     **ជួរព្យាយាមវិញនៃការសម្គាល់ការខល (2.20.2) ងាប់ទាំងស្រុង**
//   · `patchHistoryItemFields`  ➜ ព្យួរ ➜ **ការសម្គាល់ការខលបាត់ស្ងាត់ៗ**
//     (ថ្នាក់ដដែលនឹង 2.20.2 ដែលវិលមកតាមទ្វារផ្សេង ៖ ការព្យួរ **មិនបោះ
//     កំហុស** ➜ `historyPatchErrorIsDisconnect()` មិនដែលត្រូវហៅ ➜ មិនចូលជួរ)
//
// ⛔ **គ្មាន checker ណាក្នុងចំណោម ២៥ ដែល stub `runTransaction` ដាក់វាក្នុង
// របៀបព្យួរសោះ** — ទាំងអស់ធ្វើឲ្យវា **ឆ្លើយ ឬបដិសេធ** ➜ ថ្នាក់នេះមើលមិនឃើញ។
// (`slow-write-test.js` ពន្យារការសរសេរ តែលើ **ផ្លូវស្កេន** ដែលការពារ
// ដោយ `withTimeout` រួចស្រាប់ — មិនមែនផ្លូវ admin ទេ។)
//
// ⚠️ **ZoeKeyGen ដោះស្រាយថ្នាក់នេះរួចហើយ** (`withTimeout` លើ `fb.get`/`fb.update`
// ក្នុង `refreshKeyList` · `revokeKey` · `extendKey` · migration) ➜ ការកែ
// ត្រឹមតែនាំ ZoeW មកតាមទម្លាប់ដដែលរបស់គម្រោង។
//
// ច្បាប់ដែលឯកសារនេះចាក់សោ៖
//   ១. **គ្មាន `await fb.<dataOp>(…)` ដោយផ្ទាល់** — ត្រូវឆ្លងកាត់ពិដាន។
//   ២. ការព្យួរត្រូវ **ដោះសោ** ក្នុងពេលកំណត់ (មិនមែនរង់ចាំអស់កល្ប)។
//   ៣. ការព្យួរត្រូវ **ប្រាប់ការពិត** — ⛔ មិនត្រូវអះអាងជោគជ័យ។
//   ៤. ⛔ **ទិសផ្ទុយត្រូវរក្សា** — បណ្តាញធម្មតា ➜ ជោគជ័យដដែល, សោដោះ,
//      ការសរសេរត្រឹមត្រូវ។ («ធ្វើឲ្យវាធ្លាក់ជានិច្ច» ក៏ដោះសោបានដែរ។)
//   ៥. ពិដានត្រូវស្ថិតក្នុងជួរសមហេតុផល (៥–៦០ វិ.) — ១ms ក៏បំផ្លាញការប្រើពិត។
const fs = require('fs');
const path = require('path');
const { at, sourceLabel } = require('./source-locator.js');
const vm = require('vm');
const { localAuthRuntime } = require('./local-auth-runtime.cjs');
const { webcrypto } = require('node:crypto');
const { TextEncoder } = require('node:util');
const { moduleRuntime, memoryStorage } = require('./react-view');

let acorn;
try { acorn = require('acorn'); } catch (e) {

    console.log('SKIP — ត្រូវការ acorn (npm i acorn)');
    process.exit(0);
}

// ⛔ **stub ledger ត្រូវស៊ីនឹងកិច្ចសន្យាពិត។** `addRevenueToDailyAndMonthlyRecord()`
// ពិត clamp ត្រឹម 0 ហើយ **ត្រឡប់ delta ដែលអនុវត្តពិត** ដែល
// `revertRevenueLedgerDelta()` ត្រូវការ។ stub ដែលត្រឡប់ `undefined` ឬលទ្ធផល
// របស់ `.push()` (ជា *លេខ*) ធ្វើឲ្យផ្លូវដកវិញក្លាយជា **no-op ស្ងាត់** ➜
// checker បៃតងខណៈវាមើលមិនឃើញការដកវិញសោះ (វាស់បាន 2026-09-03)។
// ជាគូ ៖ ការអនុវត្ត និងការដកវិញត្រូវចែក ledger **តែមួយ** បើមិនដូច្នេះ
// ការដកវិញមិនប៉ះអ្វីដែលការអនុវត្តបានធ្វើទេ ➜ ការវាស់ក្លាយជាការក្លែង។
function makeLedgerStub(onEntry) {
    const buckets = {};
    const add = function (d, cod, dod, count) {
        if (onEntry) onEntry(d, cod, dod, count);
        const b = buckets[d] || (buckets[d] = { codDollar: 0, dodDollar: 0, totalCount: 0 });
        const before = { codDollar: b.codDollar, dodDollar: b.dodDollar, totalCount: b.totalCount };
        b.codDollar = Math.round((b.codDollar + (parseFloat(cod) || 0)) * 100) / 100;
        b.dodDollar = Math.round((b.dodDollar + (parseFloat(dod) || 0)) * 100) / 100;
        b.totalCount = b.totalCount + (parseFloat(count) || 0);
        if (b.codDollar < 0) b.codDollar = 0;
        if (b.dodDollar < 0) b.dodDollar = 0;
        if (b.totalCount < 0) b.totalCount = 0;
        const applied = {
            cod: Math.round((b.codDollar - before.codDollar) * 100) / 100,
            dod: Math.round((b.dodDollar - before.dodDollar) * 100) / 100,
            count: b.totalCount - before.totalCount
        };
        return { scanDate: d, daily: applied, monthly: applied, dailyServer: Promise.resolve(applied), monthlyServer: Promise.resolve(applied) };
    };
    const revert = function (applied) {
        if (!applied || !applied.scanDate || !applied.daily) return null;
        const dd = applied.daily;
        if (!dd.cod && !dd.dod && !dd.count) return applied;
        add(applied.scanDate, -dd.cod, -dd.dod, -dd.count);
        return applied;
    };
    const addPickup = function (d, key, cust, pkg) {
        return { scanDate: d, phoneKey: key || null, packages: parseFloat(pkg) || 0, customer: parseFloat(cust) || 0 };
    };
    const revertPickup = function (applied) {
        if (!applied || !applied.scanDate) return null;
        if (!applied.packages && !applied.customer) return applied;
        return applied;
    };
    return { add: add, revert: revert, addPickup: addPickup, revertPickup: revertPickup, buckets: buckets };
}

const ROOT = process.env.DBSTALL_APP_DIR || path.join(__dirname, '../..');

let pass = 0, fail = 0;
// ⛔ ការប្រកាសដែលស្រង់ពីកូដដែលដឹកជាមួយ App ៖ បាត់ ➜ FAIL (stub តែដើម្បីឲ្យការអះអាងផ្សេងនៅរត់) · ⛔ កុំត្រឡប់ទៅ `|| 'const X = …'`
//    ចម្លងដោយដៃ ៖ តម្លៃចម្លងបៃតងលើលេខក្លែងពេលការស្រង់បរាជ័យ (`checker-coverage` ចាប់ fallback ប្រភេទនោះ)។
function shippedDecl(decl, name, stub) {
    if (decl) return decl;
    const missing = shippedDecl.missing || (shippedDecl.missing = new Set());
    if (!missing.has(name)) {
        missing.add(name);
        fail++;
        console.log('  FAIL   ' + name + ' រកមិនឃើញក្នុងកូដដែលដឹកជាមួយ App ➜ ការវាស់ដែលពឹងលើវាប្រើ stub');
    }
    return stub;
}
function ok(label) { pass++; console.log('   ok    ' + label); }
function bad(label, detail) {
    fail++;
    console.log('  FAIL   ' + label + (detail !== undefined
        ? '\n         ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
}
function check(cond, label, detail) { cond ? ok(label) : bad(label, detail); }

const DATA_OPS = ['runTransaction', 'update', 'get', 'set', 'remove'];
const GUARD_NAMES = ['withTimeout', 'dbOp'];

// ⛔ បញ្ជីលើកលែង — **រាល់ធាតុត្រូវមានហេតុផលសរសេរជាប់** (ទម្លាប់គម្រោង)។
// ធាតុទាំងនេះជាកម្មសិទ្ធិរបស់ **ផ្លូវស្កេន-រក្សាទុក** ដែលមានការរចនា
// ពិដានពេញលេញរួចហើយនៅ **កន្លែងហៅ** ៖
//     const claimPromise = claimBarcodeInRegistry(...);
//     claim = await withTimeout(claimPromise, 15000, 'Barcode claim timed out');
//     catch: claimPromise.then((lateClaim) => { … releaseBarcodesInRegistry(…) });
// ⛔ **ការដាក់ពិដានខាងក្នុងនឹងបំផ្លាញការរាយការណ៍យឺតនោះ** ៖ promise នឹង
// **បដិសេធ** នៅ ១៥ វិ. ជំនួសការដោះយឺតជា `'claimed'` ➜ barcode ដែល claim
// ជោគជ័យយឺត **មិនដែលត្រូវដោះចេញពី `zoew_barcode_registry`** ➜ barcode នោះ
// **ស្កេនចូលមិនបានទៀតជារៀងរហូត** (ថ្នាក់ដដែលនឹងមេរៀន «claim ងាប់» 2.18.0)។
// ⛔ `sdk.<op>` · `owner.sdk.<op>` (SDK ដែលចាប់ទុកជាមួយ session) ជា SDK ដដែល ➜ រាប់ដូច `fb.<op>` ៖ ជំនាន់មុនមើលតែ `fb` ➜ ការសរសេរ
// ភាគច្រើននៃ service ថ្មីៗនៅក្រៅការវាស់។ ធាតុខាងក្រោមមានពិដាន ឬភស្តុតាងយូរអង្វែងនៅ **ស្រទាប់ហៅ** ៖
const STALL_GUARD_EXEMPT = {
    ZoeW: [
        'claimBarcodeInRegistry',
        // ការកែតម្លៃ ៖ marker `pricePending` លើ server ជាភស្តុតាង · `notifyIfSlow()` ប្រាប់អ្នកប្រើ · `resumePriceOperations()` បញ្ចប់ពេលភ្ជាប់វិញ
        'admitPriceOperation', 'movePriceOperation',
        // ស្កេន ៖ `scan-action.ts` ដាក់ `withTimeout()` លើការ claim និងការរក្សាទុក · ចម្លើយយឺតត្រូវដោះស្រាយតាម `zoew_scan_operations`
        'admittedOperation', 'claimScanOperation', 'cancelScanOperation', 'saveScanOperation', 'swapClaim',
        // ការសម្អាត ៖ សោដោះតាមពិដានរបស់ `claimAndCleanupItem()` (`stall-lock-release-test`)
        'claimCleanupTrashSlot',
        // Reset ស្ថិតិយក ៖ `pickup-reset.ts` ដាក់ពិដាន ហើយទុក marker HOLD
        'executeNativePickupReset',
        // journal Firebase ៖ ការសរសេរថ្មីរង់ចាំ recovery ដោយចេតនា · ការសម្អាត receipt រត់ផ្ទៃខាងក្រោយ
        // `replay` = transaction តែមួយរបស់ `settleRow` និង `undoAppliedDelta` (A997) ៖ អានតម្លៃពី server សិន · វគ្គប្តូរ ➜ ឈប់ភ្លាម
        'purgeReceipts', 'replay'
    ]
};

function readApp(name) {
    try { return fs.readFileSync(path.join(ROOT, name, 'app.js'), 'utf8'); }
    catch (e) { return null; }
}

// ── ១. ស្តាទិច ៖ គ្មាន `await fb.<dataOp>(…)` ដែលគ្មានពិដាន ────────────────
function unwrappedAwaits(src, label) {
    let programs;
    try { programs = modulePrograms(src, path.join(ROOT, label, 'app.js'), { ecmaVersion: 2022, locations: true }); }
    catch (e) { return { parseError: e.message, hits: [], total: 0 }; }

    const hits = [];
    let total = 0;

    // ដោះខ្សែសង្វាក់ `.then(…)` / `.catch(…)` ចេញ ដើម្បីរកការហៅ **ខាងក្នុងបំផុត**
    function unchain(node) {
        while (node && node.type === 'CallExpression'
            && node.callee.type === 'MemberExpression'
            && !node.callee.computed
            && ['then', 'catch', 'finally'].indexOf(node.callee.property.name) !== -1) {
            node = node.callee.object;
        }
        return node;
    }
    // `fb` · `sdk` (parameter ឬ `const sdk = fb`) · `<owner>.sdk` ⛔ មិនមែន Map/Set ដែលមាន `.get()`/`.set()` ដូចគ្នា
    function isSdk(node) {
        return node.type === 'Identifier' ? node.name === 'fb' || node.name === 'sdk'
            : node.type === 'MemberExpression' && !node.computed && node.property.name === 'sdk';
    }
    function isFbDataCall(node) {
        return node && node.type === 'CallExpression'
            && node.callee.type === 'MemberExpression'
            && !node.callee.computed
            && isSdk(node.callee.object)
            && DATA_OPS.indexOf(node.callee.property.name) !== -1;
    }
    function isGuardCall(node) {
        return node && node.type === 'CallExpression'
            && node.callee.type === 'Identifier'
            && GUARD_NAMES.indexOf(node.callee.name) !== -1;
    }

    const exempt = STALL_GUARD_EXEMPT[label] || [];
    const exemptSeen = new Set();

    programs.forEach(ast => (function walk(node, fnName) {
        if (!node || typeof node.type !== 'string') return;
        if (node.type === 'FunctionDeclaration' && node.id) fnName = node.id.name;
        if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init && /Function/.test(node.init.type)) fnName = node.id.name;
        if (node.type === 'CallExpression' && isFbDataCall(node)) total++;
        if (node.type === 'AwaitExpression') {
            const inner = unchain(node.argument);
            if (isFbDataCall(inner)) {
                if (exempt.indexOf(fnName) !== -1) exemptSeen.add(fnName);
                else hits.push({ op: inner.callee.property.name, line: node.loc.start.line, fn: fnName });
            }
        }
        for (const key of Object.keys(node)) {
            if (key === 'loc' || key === 'start' || key === 'end') continue;
            const v = node[key];
            if (Array.isArray(v)) v.forEach((c) => walk(c, fnName));
            else if (v && typeof v.type === 'string') walk(v, fnName);
        }
    })(ast, '<top>'));

    const deadExempt = exempt.filter((n) => !exemptSeen.has(n));
    return { parseError: null, hits, total, deadExempt };
}

console.log('== ១. ស្តាទិច ៖ រាល់ `await fb.<dataOp>(…)` ត្រូវមានពិដាន ==');

let totalFbCalls = 0;
let scannedApps = 0;
for (const app of ['ZoeW', 'ZoeKeyGen']) {
    const src = readApp(app);
    if (src === null) { bad(`${sourceLabel(app, 'app.js')} អានបាន`, 'ឯកសារបាត់ពី tree ដែលពិនិត្យ'); continue; }
    scannedApps++;
    const res = unwrappedAwaits(src, app);
    if (res.parseError) { bad(`${sourceLabel(app, 'app.js')} parse បាន`, res.parseError); continue; }
    totalFbCalls += res.total;
    check(res.hits.length === 0,
        `${app} ៖ គ្មាន await លើ fb.<dataOp> ដែលគ្មានពិដាន`,
        res.hits.length ? `ធ្លាក់ ${res.hits.length} កន្លែង ➜ `
            + res.hits.slice(0, 12).map(h => `${at('app.js', h.line, app)} ${h.fn}(fb.${h.op})`).join(', ')
            + (res.hits.length > 12 ? ' …' : '') : undefined);
    // ⛔ បញ្ជីលើកលែងគ្មានធាតុងាប់ — ធាតុដែលលែងប្រើនឹងលាក់កំហុសបន្ទាប់
    check(res.deadExempt.length === 0, `${app} ៖ បញ្ជីលើកលែងគ្មានធាតុងាប់`,
        res.deadExempt.length ? 'ធាតុដែលលែងត្រូវនឹងកូដ ៖ ' + res.deadExempt.join(', ') : undefined);
}

// ជាន់អប្បបរមា ៖ ថតទទេ ឬការប្តូរឈ្មោះមិនត្រូវឆ្លងកាត់ស្ងាត់ៗ
check(scannedApps === 2, 'ជាន់អប្បបរមា ៖ ស្កេន App ទាំង ២', `ស្កេនបាន ${scannedApps}`);
{
    const probe = (text) => unwrappedAwaits(text, 'probe').hits.length;
    check(probe('async function a() { await sdk.get(ref); await owner.sdk.update(ref, x).catch(() => {}); await fb.set(ref, 1); }') === 3
        && probe('async function a() { await dbOp(sdk.get(ref)); await cache.get(key); const p = owner.sdk.set(ref, 1); return withTimeout(p, 9000, "x"); }') === 0,
    'reverse probe ៖ `sdk.` · `owner.sdk.` · `fb.` ដែល await គ្មានពិដានត្រូវបានចាប់ · dbOp()/Map.get() មិនត្រូវរាយ');
}
check(totalFbCalls >= 70, 'ជាន់អប្បបរមា ៖ រកឃើញការហៅ fb/sdk.<dataOp> >= 70',
    `រកឃើញត្រឹម ${totalFbCalls} ➜ checker នេះប្រហែលមិនបានឃើញកូដពិត`);

// ── ២. ពិដានត្រូវសមហេតុផល ───────────────────────────────────────────────
console.log('\n== ២. ពិដានស្ថិតក្នុងជួរសមហេតុផល ==');
const zoewSrc = readApp('ZoeW') || '';
const authRuntime = localAuthRuntime(ROOT, zoewSrc);
const capMatch = zoewSrc.match(/const\s+DB_OP_TIMEOUT_MS\s*=\s*(\d+)\s*;/);
check(!!capMatch, 'ZoeW ប្រកាស DB_OP_TIMEOUT_MS',
    capMatch ? undefined : 'រកមិនឃើញ ➜ គ្មានពិដានរួមសម្រាប់ការហៅ Firebase');
if (capMatch) {
    const ms = parseInt(capMatch[1], 10);
    check(ms >= 5000 && ms <= 60000, `DB_OP_TIMEOUT_MS (${ms}ms) ស្ថិតក្នុង ៥–៦០ វិ.`,
        'ពិដានតូចពេកបំផ្លាញការប្រើពិត; ធំពេកស្មើនឹងការព្យួរ');
}

// ── ៣. ឥរិយាបថ ៖ រត់កូដពិតជាមួយ stub ដែល **ព្យួរ** ─────────────────────
function sliceFrom(src, name) {
    const at = src.search(new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\('));
    if (at === -1) return null;
    let depth = 0;
    const start = src.indexOf('{', src.indexOf(')', at));
    for (let k = start; k < src.length; k++) {
        if (src[k] === '{') depth++;
        else if (src[k] === '}') { depth--; if (!depth) return src.slice(at, k + 1); }
    }
    return null;
}
function sliceConst(src, name) {
    const m = src.match(new RegExp('const\\s+' + name + '\\s*=\\s*[^;]+;'));
    return m ? m[0] : '';
}

// នាឡិកាមាត្រដ្ឋាន ៖ ពិដាន ១៥ វិ. ក្លាយជា ~៣០០ms ➜ តេស្តលឿន តែកូដពិតមិនប្រែ
const TIME_SCALE = 50;
function scaledTimers() {
    const timers = new Set();
    return {
        setTimeout: (fn, ms, ...a) => {
            const t = setTimeout(fn, Math.max(0, Math.round((ms || 0) / TIME_SCALE)), ...a);
            timers.add(t);
            return t;
        },
        clearTimeout: (t) => { timers.delete(t); return clearTimeout(t); },
        dispose: () => { timers.forEach(clearTimeout); timers.clear(); }
    };
}

function baseSandbox(extra) {
    const timers = scaledTimers();
    const box = Object.assign({ ztoState: { ztoTrashMode: { state: 'off', palmAt: 0, cookieAt: 0, failedAt: 0 }, ztoTrashModeWrote: { palmAt: 0, cookieAt: 0 } }, ZTO_TRASH_MODE_ACTIVE_MS: 7 * 24 * 60 * 60 * 1000,
        console, Date, JSON, Math, Object, Set, Map, Array, String, Number, Boolean,
        parseFloat, parseInt, isNaN, Promise, RegExp, Intl, Error,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
        __timers: timers,
        window: {},
        ZoeErrors: null
    }, extra || {});
    return box;
}

function loadCommon(ctx, src) {
    vm.runInContext(sliceConst(src, 'APP_TIME_ZONE'), ctx);
    vm.runInContext(sliceConst(src, 'APP_TIME_ZONE_OFFSET_MINUTES'), ctx);
    for (const fn of ['appZoneParts', 'getZoneDateKey', 'getFormattedDate', 'elapsedSince', 'withTimeout', 'dbOp', 'dbOpStalled']) {
        const s = sliceFrom(src, fn);
        if (s) vm.runInContext(s, ctx);
    }
    // ⛔ `dbOp` ពិតហៅ `probeDatabaseLiveness()` ពេលព្យួរ (ការវាស់ភាពរស់ ៖ `emu/app-network-e2e-test`) ➜ stub «មិនវាស់»
    vm.runInContext('var probeDatabaseLiveness = function () { return Promise.resolve(null); };', ctx);
    const cap = sliceConst(src, 'DB_OP_TIMEOUT_MS');
    if (cap) vm.runInContext(cap, ctx);
}

// ---- ៣ក. resetPickupStats ------------------------------------------------
function runResetPickup(mode, opts) {
    opts = opts || {};
    const toasts = [];
    const writes = [];
    const hang = mode === 'hang';
    const config = { databaseURL: 'http://127.0.0.1:1', projectId: 'db-stall-reset-fixture' };
    const baseStorage = memoryStorage({ zoew_firebase_config: JSON.stringify(config) });
    // journal ដែល settled ចេញពី storage ➜ កត់តម្លៃចុងក្រោយដែល App សរសេរ ដើម្បីនៅតែផ្ទៀងខ្លឹមសាររបស់វាបាន
    const written = new Map();
    const storage = {
        get length() { return baseStorage.length; },
        key: (index) => baseStorage.key(index),
        getItem: (key) => baseStorage.getItem(key),
        setItem: (key, value) => { written.set(String(key), String(value)); baseStorage.setItem(key, value); },
        removeItem: (key) => baseStorage.removeItem(key),
        clear: () => baseStorage.clear()
    };
    let serverPickup = {};
    const box = baseSandbox({
        appLocalStore: storage, appSessionStore: storage,
        auth: { currentUser: { uid: 'db-stall-reset-owner', getIdToken: async () => 'synthetic-fixture-token' } }, isInitializingFirebase: false,
        firebaseConfig: config, crypto: webcrypto, TextEncoder, URL, txRestUrl: () => '',
        confirm: () => true, askInApp: async () => true,
        showToast: (m) => toasts.push(String(m)),
        startJobToast: () => ({ step() {}, end() {} }),
        refreshCurrentHistoryView: () => {},
        getCurrentFilterLabel: () => 'ថ្ងៃនេះ',
        countPickedUpCustomers: (b) => (b && b.pickedUpPhones) ? Object.keys(b.pickedUpPhones).length : 0,
        // នាឡិកាទុកចិត្តបែបសាកល្បង សម្រាប់ ledger/network; រក្សាម៉ោង fixture ដើម។
        sessionExpiryCheck: 'live', serverTimeOffsetMs: 0, serverClockTrusted: true,
        getServerNow: () => Date.now(),
        db: { app: { options: config } }, dbRefDailyPickup: {},
        fb: {
            ref: (_db, p) => ({ path: p, toString: () => config.databaseURL + '/' + p }),
            get: async ref => ({ val: () => JSON.parse(JSON.stringify(serverPickup[ref.path.split('/').pop()] || null)) }),
            runTransaction: (ref, fn) => {
                const day = ref.path.split('/').pop();
                const value = fn(JSON.parse(JSON.stringify(serverPickup[day] || null)));
                if (hang) return new Promise(() => {});
                if (value !== undefined) serverPickup[day] = JSON.parse(JSON.stringify(value));
                return Promise.resolve({ committed: value !== undefined, snapshot: { val: () => value } });
            }
        }
    });
    const ctx = vm.createContext(box);
    vm.runInContext(require('./react-view').leafRuntime(zoewSrc), ctx);
    const resetRuntime = moduleRuntime(ROOT, zoewSrc, [{ path: 'src/core/session-verification.ts', expose: ['sessionVerificationRequired'] }, { path: 'src/core/clock.ts', expose: ['captureClockOperation', 'serverClockIsTrustworthy', 'cleanupClockIsTrustworthy', 'getServerClockBounds'] }, 'src/domain/barcode-key.ts', { path: 'src/domain/origin-hold.ts', expose: ['originText', 'originCountry', 'originHoldMs', 'itemStoredOrigin'] }, { path: 'src/features/origin-probe.ts', expose: ['barcodeOrigin', 'barcodeHoldMs', 'originProbeAvailable', 'originProbeHolds'] }, 'src/services/row-operation-lock.ts', 'src/domain/trash-generation.ts', 'src/services/trash-generation.ts', 'src/core/storage-keys.ts', 'src/core/shop-scope.ts',
        { path: 'src/domain/pickup-reset-proof.ts', expose: ['assertPickupResetApplied', 'preservePickupResetApplied', 'pickupResetAppliedReceipt', 'pickupResetAttemptId', 'pickupResetBatchHash', 'pickupResetBoundReceipt', 'pickupResetCasOf', 'pickupResetCasText', 'pickupResetContextOf', 'pickupResetReceiptMatches'] },
        'src/domain/pickup.ts',
        { path: 'src/services/tx-outcome.ts', expose: ['executeNativePickupReset', 'nativePickupResetStatus'] },
        { path: 'src/services/pickup-reset.ts', expose: ['PICKUP_RESET_CHECKED_TEXT', 'PICKUP_RESET_PENDING_TEXT', 'PICKUP_RESET_UNAVAILABLE_TEXT', 'pickupResetPendingState', 'resumePickupResetOutcomes', 'runPickupResetBatch'] },
        'src/domain/parcel-number.ts', 'src/domain/collected.ts', 'src/features/pickup-reset-flow.ts', { path: 'src/domain/restore-claim.ts', expose: ['clearRestoreFinalization'] }]);
    const rawSdk = box.fb;
    const owner = current => ({ tenant: config.projectId, actorUid: box.auth.currentUser.uid,
        tokenRealm: async () => config.projectId, sessionCurrent: current });
    box.fetchWithTimeout = async url => {
        const target = new URL(url);
        if (target.origin !== config.databaseURL || !/^\/zoew_daily_pickup_cod_dod\/\d{4}-\d{2}-\d{2}\.json$/.test(target.pathname)) throw new Error('Unexpected fixture read');
        return { body: (await rawSdk.get(rawSdk.ref(box.db, target.pathname.slice(1, -5)))).val() };
    };
    rawSdk.executePickupReset = (ref, request, current) => {
        writes.push({ path: ref.path, value: JSON.parse(request.casText).v, request: JSON.parse(JSON.stringify(request)) });
        return ctx.executeNativePickupReset(rawSdk, ref, request, current, owner(current));
    };
    rawSdk.pickupResetStatus = (ref, request, current) => ctx.nativePickupResetStatus(ref, request, current, owner(current));
    for (const name of ['safeStoreGet', 'safeStoreSet', 'safeStoreRemove', 'generateUniqueId', 'armLateCommit']) {
        const helper = sliceFrom(zoewSrc, name);
        if (!helper) return { missing: name };
        vm.runInContext(helper, ctx);
    }
    authRuntime.prepare(ctx, config);
    vm.runInContext(authRuntime.withoutBindings(resetRuntime.code) + '\n' + authRuntime.code, ctx);
    authRuntime.seed(ctx, config);
    loadCommon(ctx, zoewSrc);
    vm.runInContext(shippedDecl(sliceConst(zoewSrc, 'PICKUP_DATE_KEY_PATTERN'), 'PICKUP_DATE_KEY_PATTERN', 'const PICKUP_DATE_KEY_PATTERN=/^\\d{4}-\\d{2}-\\d{2}$/;'), ctx);
    vm.runInContext(resetRuntime.withoutBindings('let pickupResetInFlight = false; let pickupResetOwner = null; let authGeneration = 0;'), ctx);
    vm.runInContext('let currentFilterMode = ' + JSON.stringify(opts.filterMode || 'today') + ';', ctx);
    vm.runInContext("let customFilterDate = '';", ctx);
    vm.runInContext((shippedDecl(sliceConst(zoewSrc, 'DB_LISTENER_KEY_DAILY_PICKUP'), 'DB_LISTENER_KEY_DAILY_PICKUP', "const DB_LISTENER_KEY_DAILY_PICKUP = 'dailyPickup';"))
        + ' const dbListenerPendingPaths = new Set(); const dbListenerFailedPaths = new Set();', ctx);
    vm.runInContext(resetRuntime.withoutBindings(sliceConst(zoewSrc, 'PICKUP_PROTOCOL_MAX')), ctx);
    // ⛔ រយៈថ្ងៃ (A695) ៖ `pickupStatsScope()` · `dailyScopeLoaded()` ពិត · checker នេះរត់ជាមួយ `window: 'ready'` (មូលហេតុនៅបន្ទាត់ខាងក្រោម)
    // រយៈបើក ថ្ងៃចាស់មកដល់រួច ('ready') ៖ checker នេះវាស់ការព្យួរនៃ Reset «ទាំងអស់» លើទិដ្ឋភាពពេញ · ការបដិសេធពេលថ្ងៃចាស់មិនទាន់មក ➜ `pickup-reset-test` ៤.៤ខ
    vm.runInContext(require('./react-view').dailyWindowRuntime(zoewSrc, { context: box, window: 'ready' }), ctx);
    for (const fn of ['pickupMetadata', 'pickupResetRecord', 'buildPickupRecordFromSet', 'pickupSetSize', 'tallyPickupPhones', 'getFilterTargetDateKey', 'getPickupResetTargetDates', 'dbListenerViewIsStale', 'pickupStatsAreMeasurable', 'resetPickupStats']) {
        const s = sliceFrom(zoewSrc, fn);
        if (!s) return { missing: fn };
        if (!resetRuntime.names.has(fn)) vm.runInContext(s, ctx);
    }
    const day = vm.runInContext('getFilterTargetDateKey()', ctx);
    let ledger = { [day]: { packagesPickedUp: 3, pickedUpPhones: { '0970008508': 3 } } };
    if (opts.days && opts.days > 1) {
        ledger = {};
        for (let i = 0; i < opts.days; i++) {
            const d = vm.runInContext('getZoneDateKey(' + Date.now() + ', ' + (-i) + ')', ctx);
            ledger[d] = { packagesPickedUp: 2, pickedUpPhones: { '0970008508': 2 } };
        }
    }
    vm.runInContext('let dailyPickupData = ' + JSON.stringify(ledger) + ';', ctx);
    serverPickup = JSON.parse(JSON.stringify(ledger));
    vm.runInContext('resetPickupStats();', ctx);

    return new Promise((resolve) => {
        setTimeout(() => {
            const locked = vm.runInContext('pickupResetInFlight', ctx);
            box.__timers.dispose();
            const pendingKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
                .filter((key) => key.startsWith('zoew_pickup_reset_pending_v2:') && !JSON.parse(storage.getItem(key)).settled);
            const storedEvidence = Array.from({ length: storage.length }, (_, index) => storage.key(index))
                .filter((key) => key.startsWith('zoew_pickup_reset_pending_v2:'));
            const evidence = [...new Set([...written.keys(), ...storedEvidence])].filter((key) => key.startsWith('zoew_pickup_reset_pending_v2:'))
                .map(key => JSON.parse(storage.getItem(key) ?? written.get(key)));
            resolve({ locked, toasts, writes, day, pendingKeys, evidence, storedEvidence, serverPickup });
        }, 1200);
    });
}

// ---- ៣ខ. patchHistoryItemFields -----------------------------------------
function runPatch(mode) {
    const toasts = [];
    const hang = mode === 'hang';
    const item = { id: 'id_abc', callMark: 'called' };
    const box = baseSandbox({
        showToast: (m) => toasts.push(String(m)),
        refreshCurrentHistoryView: () => {},
        normalizeBarcodesOf: (o) => o,
        // នាឡិកាទុកចិត្តបែបសាកល្បង សម្រាប់ ledger/network; រក្សាម៉ោង fixture ដើម។
        sessionExpiryCheck: 'live', serverTimeOffsetMs: 0, serverClockTrusted: true,
        getServerNow: () => Date.now(),
        db: {}, dbRefHistory: {}, authGeneration: 0,
        fb: {
            ref: (_db, p) => ({ path: p }),
            runTransaction: (ref, fn) => {
                if (hang) return new Promise(() => {});
                const cur = { id: 'id_abc', barcodes: [] };
                const out = fn(cur);
                return Promise.resolve({ committed: true, snapshot: { val: () => out } });
            }
        }
    });
    const ctx = vm.createContext(box);
    vm.runInContext(require('./react-view').leafRuntime(zoewSrc), ctx);
    vm.runInContext(moduleRuntime(ROOT, zoewSrc, ['src/services/row-operation-lock.ts']).code, ctx);
    loadCommon(ctx, zoewSrc);
    vm.runInContext(shippedDecl(sliceConst(zoewSrc, 'HISTORY_PATCH_RETRY_MAX'), 'HISTORY_PATCH_RETRY_MAX', 'const HISTORY_PATCH_RETRY_MAX = 5;'), ctx);
    vm.runInContext(shippedDecl(sliceConst(zoewSrc, 'HISTORY_PATCH_QUEUE_MAX'), 'HISTORY_PATCH_QUEUE_MAX', 'const HISTORY_PATCH_QUEUE_MAX = 50;'), ctx);
    vm.runInContext('const pendingHistoryPatches = new Map();', ctx);
    vm.runInContext('let scanHistory = [' + JSON.stringify(item) + '];', ctx);
    vm.runInContext(shippedDecl(sliceConst(zoewSrc, 'txDisconnectResolving'), 'txDisconnectResolving', 'const txDisconnectResolving = new WeakMap();'), ctx);
    const aliases = sliceConst(zoewSrc, 'txMutationSources');
    if (aliases) vm.runInContext(aliases, ctx);
    for (const fn of ['historyPatchErrorIsDisconnect', 'queueHistoryPatchRetry', 'transactionDisconnectPending', 'armLateCommit', 'patchHistoryItemFields']) {
        const s = sliceFrom(zoewSrc, fn);
        if (!s) return Promise.resolve({ missing: fn });
        vm.runInContext(s, ctx);
    }
    box.__settled = null;
    vm.runInContext(
        'patchHistoryItemFields(scanHistory[0], { callMark: "noanswer" }, { callMark: "called" }, null, {})'
        + '.then((v) => { __settled = { ok: true, value: v }; }, (e) => { __settled = { ok: false, err: String(e && e.message || e) }; });',
        ctx);

    return new Promise((resolve) => {
        setTimeout(() => {
            const settled = vm.runInContext('__settled', ctx);
            const reverted = vm.runInContext('scanHistory[0].callMark', ctx);
            box.__timers.dispose();
            resolve({ settled, reverted, toasts });
        }, 1200);
    });
}


// ---- ៣គ. ⛔ លុយ ៖ ការសម្អាតស្វ័យប្រវត្តិ ៨ ថ្ងៃ (ផ្លូវតែមួយក្នុងការសម្អាត
//        ដែលប៉ះលុយ) មិនត្រូវកាត់លុយពេលតំណស្លាប់ ------------------------
// ⛔ សំណួរដែលអ្នកប្រើសួរដោយផ្ទាល់ ៖ «តើពិដានថ្មីធ្វើឲ្យលុយកាត់ខុសទេ?»
// ចម្លើយត្រូវជា **ការវាស់** មិនមែនការអះអាង ៖ ការកាត់លុយកើតឡើង **ក្រោយ**
// transaction ដោះ ➜ ការព្យួរ ➜ គ្មានការកាត់សោះ ➜ លុយមិនប្រែ។
const CLEANUP_FNS = ['barcodeEntriesOf', 'normalizeBarcodesOf', 'applyBarcodeCloseState',
    'getZtoTrashMode', 'ztoTrashModeOf', 'getShopZtoTrashMode', 'getManualZtoTrashMode', 'lastSeenShopZtoTrashMode', 'effectiveZtoTrashMode', 'shopZtoTrashMode', 'getLookupApiConfig', 'shopOwnsSetting', 'sameShop', 'lookupApiIsZto', 'lookupApiIsPalm', 'stampTrashPolicy', 'barcodeZtoSigned',
    'latestBarcodeCloseStamp', 'settleRemovedRow', 'settleRowCloseState', 'barcodeCloseIsRipe', 'barcodeAbandonIsRipe', 'barcodeAbandonBasis', 'itemAbandonRipeAt', 'itemHasRestoreMarkers',
    'stripHistoryOnlyMarkers', 'trashClaimPolicy', 'newTrashClaimToken', 'trashClaimAge', 'trashClaimHeldByOther', 'ownLeftoverTrashClaim', 'trashClaimOwned', 'stripTrashClaim', 'itemHasLiveTrashClaim', 'trashClaimRecords', 'writeTrashClaimRecords', 'noteTrashClaim', 'dropTrashClaim', 'handTrashClaimToJournal', 'trashClaimOnlyOurs', 'trashMoveWitness', 'forgetTrashClaim', 'pendingTrashClaims', 'trashClaimOwner', 'trashClaimOwnerIsCurrent', 'claimTrashBarcodes', 'releaseTrashClaims', 'beginTrashClaim', 'releaseLeftoverTrashClaims', 'parseTimestampFromId', 'generateUniqueId', 'retryAsync',
    'cloneRestoreItem', 'prepareCleanupClaim', 'cleanupLockManager', 'beginCleanupOperation', 'releaseCleanupOperation', 'markCleanupJournalLive', 'releaseCleanupJournalLive', 'isActiveRestoreClaim',
    'recalcItemMoneyFromBarcodes', 'armLateCommit', 'notifyIfSlow', 'settleLockWithin',
    'ledgerNumber', 'ledgerZeroDelta', 'ledgerRejectionVerdict', 'ledgerMarkUnknown', 'ledgerServerVerdict', 'alignMonthlyLedgerToDaily',
    'ledgerDeltaWithClamp', 'ledgerAppliedDelta', 'applyLedgerBucketDelta', 'ledgerOpRingOf', 'ledgerOpRing', 'ledgerOpWitness', 'ledgerTagged', 'runLedgerTransaction',
    'correctRevenueLedgerToActual', 'cleanupTrashCodes', 'markCleanupTrashDeducted', 'cleanupHistoryForRecovery', 'settleCleanupDeduction', 'ledgerEventToken', 'ledgerRecordTokens', 'ledgerTokenSeen', 'ledgerPriorSeen', 'ledgerReceiptsStand', 'ledgerDedOf', 'ledgerDedValue', 'ledgerCarryDed', 'ledgerTotalsOf', 'ledgerLatestMonths', 'ledgerMonthTrimmed', 'ledgerMirrorStep', 'ledgerEventDecision', 'commitLedgerEventStep', 'cleanupScanDateOf', 'cleanupEventAt', 'cleanupEventAmounts', 'cleanupLedgerUnanchored', 'anchorCleanupLedger', 'cleanupLedgerPrior', 'readRestoreServerNode', 'txRestUrl', 'txReadServerValue', 'deductCleanupLedgerKeyed', 'deductCleanupRevenue', 'cleanupJournalClaimMatches', 'patchCleanupJournalEntry', 'noteCleanupLedgerTry', 'cleanupLedgerResult', 'cleanupMoveLanding', 'cleanupTrashStanding', 'cleanupWhereabouts', 'cleanupNowhereHeld', 'rekeyCleanupEntry', 'cleanupRestoreMovedOn', 'cleanupClaimJournaled', 'claimCleanupTrashSlot', 'ensureBarcodeArrayForItem', 'collectedSettleHolds', 'collectedSettleHeld', 'claimAndCleanupItem'];

function runAbandonCleanup(mode) {
    const revenueLog = [];
    const errors = [];
    const ledger = makeLedgerStub((d, cod, dod, c) => revenueLog.push({ d, cod, dod, c }));
    ledger.buckets['2026-08-21'] = { codDollar: 5, dodDollar: 2, totalCount: 1 };
    const writes = [];
    const store = {
        // ⛔ record ledger រាងផលិតកម្ម (`op` + ring `ops`) ➜ គ្មាន anchor A647 ចូលរាប់ជាការកាត់ (A652)
        'zoew_daily_revenue_cod_dod/2026-08-21': { codDollar: 5, dodDollar: 2, totalCount: 1, op: 'op_seeddaily01', ops: { op_seeddaily01: 1 } },
        'zoew_monthly_revenue_cod_dod': { '2026-08': { codDollar: 5, dodDollar: 2, totalCount: 1, op: 'op_seedmonth01', ops: { op_seedmonth01: 1 } } }
    };
    const hang = mode === 'hang';
    const NOW = Date.UTC(2026, 7, 29, 6, 0, 0);
    const fb = {
        ref: (_d, p) => ({ path: p }),
        runTransaction: (ref, fn) => {
            const cur = store[ref.path] ? JSON.parse(JSON.stringify(store[ref.path])) : null;
            const out = fn(cur);
            if (hang) return new Promise(() => {});
            if (out === undefined) return Promise.resolve({ committed: false, snapshot: { val: () => cur } });
            store[ref.path] = out;
            writes.push(ref.path);
            return Promise.resolve({ committed: true, snapshot: { val: () => out } });
        },
        update: (ref, upd) => {
            if (hang) return new Promise(() => {});
            Object.keys(upd).forEach((k) => writes.push((ref.path ? ref.path + '/' : '') + k));
            return Promise.resolve();
        },
        get: (ref) => {
            if (hang) return new Promise(() => {});
            const prefix = 'zoew_monthly_revenue_cod_dod/';
            const value = ref.path.startsWith(prefix) ? store.zoew_monthly_revenue_cod_dod[ref.path.slice(prefix.length)] : store[ref.path];
            const snapshot = value == null ? null : JSON.parse(JSON.stringify(value));
            return Promise.resolve({ exists: () => snapshot !== null, val: () => snapshot });
        }
    };
    const box = baseSandbox({
        db: {}, fb,
        dbRefDeleted: { path: 'zoew_recently_deleted_cod_dod' },
        dbRefHistory: { path: 'zoew_scan_history_cod_dod' },
        dbRefDailyRevenue: { path: 'zoew_daily_revenue_cod_dod' },
        dbRefMonthlyRevenue: { path: 'zoew_monthly_revenue_cod_dod' },
        dailyRevenueData: {}, monthlyRevenueData: {},
        // នាឡិកាទុកចិត្តបែបសាកល្បង សម្រាប់ ledger/network; រក្សាម៉ោង fixture ដើម។
        sessionExpiryCheck: 'live', serverTimeOffsetMs: 0, serverClockTrusted: true,
        Date: class extends Date { static now() { return NOW; } },
        getServerNow: () => NOW,
        getFormattedDate: () => '2026-08-21',
        addRevenueToDailyAndMonthlyRecord: ledger.add,
        revertRevenueLedgerDelta: ledger.revert,
        console: { ...console, error: (...args) => { errors.push(args.map(String).join(' ')); console.error(...args); } },
        commitRevenueBucketDelta: () => { throw new Error('Unexpected ledger correction'); },
        commitMonthlyRevenueDelta: () => { throw new Error('Unexpected monthly correction'); },
        showToast: () => {},
        releaseBarcodesInRegistry: () => Promise.resolve(),
        scanHistory: [], deletedItems: []
    });
    const ctx = vm.createContext(box);
    vm.runInContext(require('./react-view').leafRuntime(zoewSrc), ctx);
    vm.runInContext(moduleRuntime(ROOT, zoewSrc, ['src/services/row-operation-lock.ts']).code, ctx);
    loadCommon(ctx, zoewSrc);
    const parts = [
        sliceConst(zoewSrc, 'TWO_HOURS_MS'), sliceConst(zoewSrc, 'ABANDON_AGE_MS'), sliceConst(zoewSrc, 'COLLECTED_SETTLE_HOLD_MS'),
        sliceConst(zoewSrc, 'TRASH_WRITE_SLOW_NOTICE_MS'),
        sliceConst(zoewSrc, 'LOCK_STALL_RELEASE_MS'),
        sliceConst(zoewSrc, 'LEDGER_OP_RING_MAX'),
        'let serverClockTrusted = true, isDatabaseConnected = true;',
        // RACES-2 ៖ `claimAndCleanupItem()` ចាប់ `db` + `authGeneration` ពេលចាប់ផ្តើម (store field ក្នុង text view)
        'let authGeneration = 0;',
        sliceFrom(zoewSrc, 'cleanupClockIsTrustworthy'),
        'const cleanupInFlight = new Set(); const liveTrashClaims = new Set(); const trashClaimPage = Math.random().toString(36).slice(2); const cleanupOperationOwners = new Map();', 'const activeRestoreClaims = new Map();',
        // ⛔ journal នៃការសម្អាត (2.37.2) ៖ ការហៅរបស់វា fail-open ➜ បើ sandbox
        //    ខ្វះឈ្មោះ វា **លាក់** ReferenceError ក្នុង `console.error` ➜ ផ្នែក
        //    «dependency បាត់» របស់ checker នេះចាប់វា។ ដូច្នេះត្រូវផ្ទុកពិត។
        sliceConst(zoewSrc, 'CLEANUP_LIVE_LOCK_PREFIX'), sliceConst(zoewSrc, 'cleanupJournalLive'), sliceConst(zoewSrc, 'cleanupResumeBarrier'),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_JOURNAL_KEY'), 'CLEANUP_JOURNAL_KEY', "const CLEANUP_JOURNAL_KEY = 'zoew_cleanup_journal_v2:';"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_JOURNAL_MAX'), 'CLEANUP_JOURNAL_MAX', 'const CLEANUP_JOURNAL_MAX = 200;'),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_STAGE_MOVED'), 'CLEANUP_STAGE_MOVED', "const CLEANUP_STAGE_MOVED = 'moved';"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_STAGE_LEDGER'), 'CLEANUP_STAGE_LEDGER', "const CLEANUP_STAGE_LEDGER = 'ledger';"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_STAGE_FLIP'), 'CLEANUP_STAGE_FLIP', "const CLEANUP_STAGE_FLIP = 'flip';"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_STAGE_SLOT'), 'CLEANUP_STAGE_SLOT', "const CLEANUP_STAGE_SLOT = 'slot';"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_NOWHERE_HOLD_MS'), 'CLEANUP_NOWHERE_HOLD_MS', "const CLEANUP_NOWHERE_HOLD_MS = 600000;"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_NOWHERE_BREAK_MS'), 'CLEANUP_NOWHERE_BREAK_MS', "const CLEANUP_NOWHERE_BREAK_MS = 180000;"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_LEDGER_KEYED'), 'CLEANUP_LEDGER_KEYED', "const CLEANUP_LEDGER_KEYED = 'keyed';"),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_LEDGER_RETRY_MAX'), 'CLEANUP_LEDGER_RETRY_MAX', 'const CLEANUP_LEDGER_RETRY_MAX = 10;'),
        shippedDecl(sliceConst(zoewSrc, 'CLEANUP_NO_PRIOR'), 'CLEANUP_NO_PRIOR', 'const CLEANUP_NO_PRIOR = { d: [], m: [] };'),
        'const appLocalStore = __storage;',
        sliceFrom(zoewSrc, 'safeStoreGet') || 'function safeStoreGet(store, key) { try { return store ? store.getItem(key) : null; } catch (e) { return null; } }',
        sliceFrom(zoewSrc, 'safeStoreSet') || 'function safeStoreSet(store, key, value) { try { return store ? (store.setItem(key, String(value)), true) : false; } catch (e) { return false; } }',
        sliceFrom(zoewSrc, 'safeStoreRemove') || 'function safeStoreRemove(store, key) { try { return store ? (store.removeItem(key), true) : false; } catch (e) { return false; } }',
        sliceFrom(zoewSrc, 'shopScope') || "function shopScope() { return ''; }",
        sliceFrom(zoewSrc, 'liveShopScope') || "function liveShopScope() { return shopScope(); }",
        "function abandonZtoSignedHolds() { return new Set(); }",
        sliceFrom(zoewSrc, 'cleanupJournalScope') || "function cleanupJournalScope() { return ''; }",
        sliceFrom(zoewSrc, 'cleanupJournalScopeMismatch') || 'function cleanupJournalScopeMismatch() { return false; }',
        sliceFrom(zoewSrc, 'readCleanupJournal') || 'function readCleanupJournal() { return []; }',
        sliceFrom(zoewSrc, 'writeCleanupJournal') || 'function writeCleanupJournal() {}',
        sliceFrom(zoewSrc, 'noteCleanupJournalEntry') || 'function noteCleanupJournalEntry() {}',
        sliceFrom(zoewSrc, 'markCleanupJournalStage') || 'function markCleanupJournalStage() {}',
        sliceFrom(zoewSrc, 'clearCleanupJournalEntry') || 'function clearCleanupJournalEntry() {}',
        sliceFrom(zoewSrc, 'cleanupPartialTrashId') || 'function cleanupPartialTrashId() { return generateUniqueId(); }',
        sliceFrom(zoewSrc, 'trashSlotSharesClaim') || 'function trashSlotSharesClaim() { return true; }'
    ];
    for (const fn of CLEANUP_FNS) {
        const body = sliceFrom(zoewSrc, fn);
        if (!body) return Promise.resolve({ missing: fn });
        parts.push(body);
    }
    parts.push('globalThis.__inflight = () => cleanupInFlight.size;');
    const protocol = moduleRuntime(ROOT, zoewSrc, [{ path: 'src/core/session-verification.ts', expose: ['sessionVerificationRequired'] }, { path: 'src/core/clock.ts', expose: ['captureClockOperation', 'serverClockIsTrustworthy', 'cleanupClockIsTrustworthy', 'getServerClockBounds'] }, 'src/domain/barcode-key.ts', { path: 'src/domain/origin-hold.ts', expose: ['originText', 'originCountry', 'originHoldMs', 'itemStoredOrigin'] }, { path: 'src/features/origin-probe.ts', expose: ['barcodeOrigin', 'barcodeHoldMs', 'originProbeAvailable', 'originProbeHolds'] }, 'src/services/row-operation-lock.ts', 'src/domain/trash-generation.ts', 'src/services/trash-generation.ts', 'src/core/storage-keys.ts', 'src/core/shop-scope.ts', { path: 'src/domain/pickup-reset-proof.ts', expose: ['assertPickupResetApplied', 'preservePickupResetApplied'] }, 'src/domain/pickup.ts', 'src/domain/cleanup.ts', { path: 'src/services/connection-flow.ts', expose: ['captureConnectionOperation'] }, { path: 'src/domain/restore-claim.ts', expose: ['clearRestoreFinalization'] }, { path: 'src/features/restore.ts', expose: ['resumeBlockedRestoreCancellations'] }]);
    ctx.__storage = memoryStorage({ zoew_firebase_config: JSON.stringify({ databaseURL: 'https://fixture-db-stall-guard-test.invalid' }) });
    ctx.auth = { currentUser: { uid: 'fixture-user' } };
    ctx.dataState = { pickupPendingVersion: 0 };
    ctx.pickupPendingVersion = 0;
    ctx.navigator = { onLine: true };
    const authConfig = { databaseURL: 'https://fixture-db-stall-guard-test.invalid' };
    ctx.appLocalStore = ctx.__storage;
    authRuntime.prepare(ctx, authConfig);
    vm.runInContext(authRuntime.withoutBindings(protocol.code + '\n' + protocol.withoutBindings(parts.join('\n\n'))) + '\n' + authRuntime.code, ctx);
    authRuntime.seed(ctx, authConfig);

    // កញ្ចប់ហួស ៨ ថ្ងៃ ហើយ **មិនទាន់យក** ➜ ផ្លូវ `abandon` = ដកលុយ
    const item = {
        id: 'id_abandon', phone: '0970008508', scanDate: '2026-08-21', isClosed: false,
        createdAt: NOW - 9 * 24 * 3600 * 1000,
        barcodes: [{ code: 'BC1', cod: 5, dod: 2, isClosed: false, isDeducted: false, isFromDeletion: false }]
    };
    store['zoew_scan_history_cod_dod/id_abandon'] = JSON.parse(JSON.stringify(item));
    box.scanHistory.push(JSON.parse(JSON.stringify(item)));
    vm.runInContext("claimAndCleanupItem('id_abandon', 'abandon');", ctx);

    return new Promise((resolve) => {
        setTimeout(() => {
            const inflight = vm.runInContext('__inflight()', ctx);
            box.__timers.dispose();
            const day = store['zoew_daily_revenue_cod_dod/2026-08-21'] || {};
            const deductions = writes.filter((p) => p === 'zoew_daily_revenue_cod_dod/2026-08-21').map(() => 'keyed');
            resolve({ revenueLog: revenueLog.concat(deductions), writes, inflight, errors, trash: box.deletedItems,
                ledger: { codDollar: day.codDollar, dodDollar: day.dodDollar, totalCount: day.totalCount } });
        }, 1200);
    });
}

(async () => {
    console.log('\n== ៣. ឥរិយាបថ ៖ `resetPickupStats` លើតំណដែលព្យួរ ==');
    const hung = await runResetPickup('hang');
    if (hung.missing) {
        bad('រក function ' + hung.missing + ' ឃើញ', 'checker មិនអាចវាស់ឥរិយាបថបានទេ');
    } else {
        check(hung.writes.length >= 1, 'ការសរសេរត្រូវបានព្យាយាមពិត (stub ត្រូវបានហៅ)',
            'ការវាស់មិនបានឈានដល់ផ្លូវសរសេរសោះ ➜ លទ្ធផលមិនមានន័យ');
        check(hung.locked === false, '⛔ ការព្យួរ ➜ `pickupResetInFlight` ត្រូវដោះវិញ',
            'សោជាប់ `true` ➜ ប៊ូតុង «♻️ Reset ចំនួនយករួច» ងាប់រហូតដល់បិទបើក App');
        const said = hung.toasts.join(' | ');
        check(hung.toasts.length >= 1, '⛔ ការព្យួរ ➜ ត្រូវប្រាប់អ្នកប្រើ',
            'គ្មានសារសោះ ➜ អ្នកប្រើមិនដឹងថាមានអ្វីកើតឡើង');
        check(!/បានលុប|ជោគជ័យ|✅/.test(said) , '⛔ ការព្យួរ ➜ មិនត្រូវអះអាងជោគជ័យ', said);
        check(hung.pendingKeys.length === 1, '⛔ ការព្យួរ ➜ durable Reset marker នៅ HOLD មិនលុបជាភស្តុតាង success', hung.pendingKeys);
    }

    console.log('\n== ៤. ទិសផ្ទុយ ៖ បណ្តាញធម្មតាមិនត្រូវប្រែ ==');
    const fine = await runResetPickup('fast');
    if (!fine.missing) {
        check(fine.locked === false, 'បណ្តាញធម្មតា ➜ សោដោះ');
        check(fine.writes.length === 1 && fine.writes[0].value
            && fine.writes[0].value.packagesPickedUp === 0,
            'បណ្តាញធម្មតា ➜ សរសេរ `{ packagesPickedUp: 0 }` ដដែល', fine.writes);
        check(/Reset/i.test(fine.toasts.join(' | ')) || fine.toasts.length >= 1,
            'បណ្តាញធម្មតា ➜ មានសាររបាយការណ៍', fine.toasts);
        check(fine.pendingKeys.length === 0, 'បណ្តាញធម្មតា ➜ ACK ដែលបានបញ្ជាក់បិទ pending', fine.pendingKeys);
        check(fine.evidence.length === 1 && fine.evidence[0].settled && fine.evidence[0].complete
            && fine.evidence[0].days[0].attempts[0].receipt.attemptId === fine.writes[0].request.attemptId
            && JSON.stringify(fine.evidence[0].days[0].attempts[0].receipt) === JSON.stringify(fine.serverPickup[fine.day].pickupResetApplied),
            'typed ACK ៖ journal ចុងក្រោយមាន full original receipt ដូច actual raw server CAS', fine.evidence);
        check(fine.storedEvidence.length === 0, 'typed ACK ៖ journal settled ចេញពី storage (មិនបំពេញ localStorage)', fine.storedEvidence);
    }

    console.log('\n== ៤ខ. រង្វិលជុំត្រូវបោះបង់ភ្លាមពេលតំណស្លាប់ ==');
    // ⛔ បើគ្មានការបោះបង់ ការ Reset «ទាំងអស់» លើ ៥ ថ្ងៃ = ៥ × ១៥ វិ. = ៧៥ វិ.
    // ដែលសោជាប់ពេញរយៈពេលនោះ ➜ អ្នកប្រើគិតថា App គាំង។
    const many = await runResetPickup('hang', { filterMode: 'all', days: 5 });
    if (!many.missing) {
        check(many.writes.length >= 1, 'ការវាស់ឈានដល់ផ្លូវសរសេរពិត', many.writes.length);
        check(many.writes.length === 1,
            '⛔ តំណស្លាប់ ➜ បោះបង់ក្រោយការព្យួរ **ដំបូង** (មិនមែន N × ពិដាន)',
            `ព្យាយាមសរសេរ ${many.writes.length} ដង ➜ សោជាប់ ${many.writes.length} × ១៥ វិ.`);
        check(many.locked === false, 'តំណស្លាប់ ➜ សោដោះវិញ (ពហុថ្ងៃ)');
        check(many.toasts.some((message) => message.startsWith('⏳') && message.includes('Reset') && message.includes('មិនទាន់ផ្ទៀងផ្ទាត់')),
            'តំណស្លាប់ ➜ សារប្រាប់ Reset មិនទាន់ផ្ទៀងផ្ទាត់ ដោយមិនសន្និដ្ឋានថាមិនបានអនុវត្ត', many.toasts);
    }
    const manyFine = await runResetPickup('fast', { filterMode: 'all', days: 5 });
    if (!manyFine.missing) {
        check(manyFine.writes.length === 5,
            '⛔ ទិសផ្ទុយ ៖ បណ្តាញធម្មតា ➜ Reset គ្រប់ ៥ ថ្ងៃដដែល',
            `សរសេរ ${manyFine.writes.length}/៥ ➜ ការបោះបង់មិនត្រូវប៉ះការរត់ធម្មតា`);
    }

    console.log('\n== ៤គ. ⛔ លុយ ៖ ការសម្អាត ៨ ថ្ងៃ លើតំណដែលព្យួរ ==');
    const abHang = await runAbandonCleanup('hang');
    const abFine = await runAbandonCleanup('ok');
    if (abHang.missing || abFine.missing) {
        bad('រក function ' + (abHang.missing || abFine.missing) + ' ឃើញ',
            'checker មិនអាចវាស់ផ្លូវលុយបានទេ');
    } else {
        check(abFine.errors.length === 0 && abHang.errors.length === 0,
            'កូដសម្អាតទាំងពីរផ្លូវគ្មាន dependency បាត់ ឬកំហុសដែលត្រូវលាក់',
            { fast: abFine.errors, hang: abHang.errors });
        check(JSON.stringify(abFine.ledger) === JSON.stringify({ codDollar: 0, dodDollar: 0, totalCount: 0 }),
            'ទិសផ្ទុយ ៖ បណ្តាញធម្មតាកាត់លុយពី ledger ដែលបាន seed ពិត', abFine.ledger);
        check(JSON.stringify(abHang.ledger) === JSON.stringify({ codDollar: 5, dodDollar: 2, totalCount: 1 }),
            'តំណព្យួរ ៖ ledger ដែលមានប្រាក់ដើមរក្សាដដែល', abHang.ledger);
        check(abFine.writes.some(p => p.includes('zoew_recently_deleted_cod_dod')) && abFine.trash.length === 1,
            'ទិសផ្ទុយ ៖ បណ្តាញធម្មតាសរសេរធុងសំរាមពិតមួយធាតុ', { writes: abFine.writes, trash: abFine.trash });
        check(abFine.revenueLog.length === 1,
            'ជាន់អប្បបរមា ៖ បណ្តាញធម្មតា ➜ ផ្លូវ `abandon` ពិតជាកាត់លុយ ១ ដង',
            'បើ 0 នោះការវាស់មិនបានឈានដល់ផ្លូវលុយសោះ ➜ លទ្ធផលគ្មានន័យ');
        check(abHang.revenueLog.length === 0,
            '⛔ តំណព្យួរ ➜ **មិនកាត់លុយសោះ** (`isDeducted` មិនត្រូវប៉ះ)',
            JSON.stringify(abHang.revenueLog));
        check(abHang.writes.length === 0,
            '⛔ តំណព្យួរ ➜ គ្មានការសរសេរទៅធុងសំរាម',
            JSON.stringify(abHang.writes));
        check(abHang.inflight === 0,
            '⛔ តំណព្យួរ ➜ `cleanupInFlight` ត្រូវដោះវិញ',
            'សោជាប់ ➜ កញ្ចប់នោះលែងត្រូវសម្អាតពេញវគ្គ');
    }

    console.log('\n== ៥. ឥរិយាបថ ៖ `patchHistoryItemFields` (ការសម្គាល់ការខល) ==');
    const p = await runPatch('hang');
    if (p.missing) {
        bad('រក function ' + p.missing + ' ឃើញ');
    } else {
        check(p.settled !== null && p.settled !== undefined,
            '⛔ ការព្យួរ ➜ promise ត្រូវដោះ (មិនរង់ចាំអស់កល្ប)',
            'promise មិនដែលដោះ ➜ អ្នកហៅ (`flushPendingHistoryPatches`) ជាប់សោជារៀងរហូត');
        check(p.toasts.length >= 1, '⛔ ការព្យួរ ➜ ត្រូវប្រាប់អ្នកប្រើ', p.toasts);
    }
    const p2 = await runPatch('fast');
    if (!p2.missing) {
        check(p2.settled && p2.settled.ok, 'ទិសផ្ទុយ ៖ បណ្តាញធម្មតា ➜ ការសម្គាល់ជោគជ័យដដែល', p2.settled);
    }

    console.log('\n' + (fail ? `❌ ធ្លាក់ ${fail} (ok ${pass})` : `✅ ជោគជ័យទាំងអស់ (${pass})`));
    process.exit(fail ? 1 : 0);
})().catch((e) => {
    console.log('  FAIL   checker បោះកំហុស ➜ ' + (e && e.stack || e));
    process.exit(1);
});
