// ⛔ **អ្នកយាមលុយសរុបរបស់ *ជួរដេក* — មិនមែន ledger។**
//
// ⚠️ វាក្យស័ព្ទ (ងាយច្រឡំ) ៖ **`barcode` = កញ្ចប់ ១** (អីវ៉ាន់ ១ មាន barcode ១)។
// **`item` = ជួរដេកមួយក្នុងតារាង = អតិថិជនម្នាក់ក្នុងថ្ងៃមួយ** — `addOrUpdateEntry`
// merge តាម `phone` + `scanDate` ➜ `item.barcodes[]` ជាកញ្ចប់ទាំងអស់របស់អតិថិជននោះ
// ហើយ `item.count = item.barcodes.length` = **ចំនួនកញ្ចប់** ➜ ស្លាក «កញ្ចប់សរុប»
// លើកាតស្ថិតិ **ត្រឹមត្រូវ**។ ⛔ កុំហៅ `item` ថា «កញ្ចប់»។
//
// 🔴 ហេតុអ្វីវាមាន (វាស់បាន 2026-09-05) ៖ ការចាក់កំហុស **០.០១ ដុល្លារ** ចូល
// រូបមន្តលុយរួម `recalcItemMoneyFromBarcodes()` រួចរត់ **checker ១៣១** លើ tree
// នោះ ➜ **១ តែមួយគត់** ចាប់បាន (`concurrent-scan-test` ដែលពិនិត្យ `price`
// **ដោយចៃដន្យ** — វាជា checker សម្រាប់ការស្កេនស្របគ្នា មិនមែនសម្រាប់លុយ)។
// អ្នកយាមលុយធំៗទាំងអស់បៃតង ៖ `revenue-fuzz` (PASS 2/2 លើ ១២ លំដាប់ × ៤៥ ops) ·
// `money-guardian` · `ledger-clamp-symmetry` · `revenue-rules-clamp` ·
// `emu/ledger-revert-emu` · `duplicate-money` · `pickup-ledger` · `monthly-report`។
//
// មូលហេតុនៃចន្លោះ ៖ អ្នកយាមទាំងអស់មើល **ledger**
// (`zoew_daily_revenue_cod_dod`) ខណៈ `item.cod/.dod/.price` ជា **លេខផ្សេង** —
// វាជាអ្វីដែលអ្នកប្រើ **មើលឃើញលើអេក្រង់** និងអ្វីដែលចេញក្នុង **Excel export**។
// លុយអាចខុសនៅទីនោះ ខណៈ ledger ត្រឹមត្រូវ ➜ គ្មាននរណាដឹង។
//
// ⛔ Invariant មាន **លក្ខខណ្ឌ** ៖ item ចាស់អាចគ្មាន `barcodes` សោះ
// (`initDatabaseListeners` normalize ពួកវាពី `price`) ➜ ការអះអាងឈរតែពេល
// `barcodes` ជា array មិនទទេ។
//
//   ជាន់ ១ (AST)      ៖ រាល់ការសរសេរលុយលើ item ត្រូវឆ្លងកាត់ helper ឬមានហេតុផល
//   ជាន់ ២ (vm)       ៖ helper ត្រឹមត្រូវលើ input ច្រើន រួម rounding
//   ជាន់ ៣ (browser)  ៖ operation **កំណត់** ➜ invariant លើ item ពិតទាំងអស់
//
// ⛔ ជាន់ ៣ ជាអ្នកចាប់ពិត ហើយវា **កំណត់** មិនមែនចៃដន្យ — «រត់ជ្រៅជាងមុន»
// ជាការសំណាង មិនមែនយុទ្ធសាស្ត្រ។

let chromium;
try { chromium = require('playwright-core').chromium; } catch (e) {
    console.log('SKIP — ត្រូវការ playwright-core (npm i playwright-core)');
    process.exit(0);
}
let acorn;
try { acorn = require('acorn'); } catch (e) {
    console.log('SKIP — ត្រូវការ acorn (npm i acorn)');
    process.exit(0);
}
const fs = require('fs');
const { acceptAsks } = require('./answer-asks.js');
const http = require('http');
const path = require('path');
const { moduleAt } = require('./source-locator.js');
const CHROME = process.env.ITEMMONEY_CHROME || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
if (!fs.existsSync(CHROME)) { console.log('SKIP — រកមិនឃើញ Chromium នៅ ' + CHROME); process.exit(0); }

const ROOT = process.env.ITEMMONEY_APP_DIR || path.join(__dirname, '../..');
const APP_JS = path.join(ROOT, 'ZoeW', 'app.js');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };

let pass = 0, fail = 0;
function ok(n) { console.log('  ok    ' + n); pass++; }
function bad(n, d) { console.log('  FAIL  ' + n + (d ? '\n        ' + d : '')); fail++; }
function check(c, n, d) { c ? ok(n) : bad(n, d); }

if (!fs.existsSync(APP_JS)) { bad('រកមិនឃើញ ' + APP_JS + ' ➜ គ្មានអ្វីត្រូវពិនិត្យ'); console.log('\nFAIL 1'); process.exit(1); }
const SRC = fs.readFileSync(APP_JS, 'utf8');
const MODULE_VIEWS_PATH = path.join(ROOT, 'ZoeW', 'audit-module-views.json');
const MODULE_VIEWS = fs.existsSync(MODULE_VIEWS_PATH) ? JSON.parse(fs.readFileSync(MODULE_VIEWS_PATH, 'utf8')) : {};
const MODULE_ASTS = require('./react-view').auditModuleSources(path.join(ROOT, 'ZoeW'), SRC)
    .map(source => {
        const paths = Object.keys(MODULE_VIEWS).filter(key => MODULE_VIEWS[key] === source);
        return { source, modulePath: paths.length === 1 ? paths[0] : null, ast: acorn.parse(source, { ecmaVersion: 2022 }) };
    });

// ⛔ ច្បាប់បង្គត់ពិតរបស់ App (`src/core/money.ts`) ត្រូវស្ថិតក្នុង sandbox ដែលរត់រូបមន្ត
const MONEY_SOURCE = MODULE_VIEWS['src/core/money.ts'];
if (typeof MONEY_SOURCE !== 'string' || !MONEY_SOURCE.includes('function roundMoney(')) throw new Error('src/core/money.ts must be in the audit module views');
// រូបមន្តរំពឹង **ឯករាជ្យ** ពី App ៖ អានខ្ទង់ទសភាគជាអក្សរ ហើយបង្គត់កន្លះសេនឡើង (ដូច `round(numeric, 2)` របស់ PostgreSQL)
const centsText = (x) => {
    const [whole, part = ''] = x.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }).split('.');
    return Number(BigInt(whole + part.padEnd(2, '0').slice(0, 2)) + (part[2] >= '5' ? 1n : 0n)) / 100;
};

// ═══ ជាន់ ១ ៖ AST — កន្លែងសរសេរលុយលើ item ═══
// ⛔ allowlist ៖ រាល់ធាតុមានហេតុផលសរសេរជាប់។ ធាតុគ្មានហេតុផលនឹងលាក់កំហុសបន្ទាប់។
const WRITE_ALLOW = {
    recalcItemMoneyFromBarcodes: 'helper រួម — ជាប្រភពតែមួយនៃរូបមន្ត',
    slotPricedRow: 'ភស្តុតាង price operation៖ គណនាផលបូក barcode array/object ដោយរូបមន្តដែល guard ខាងក្រោមផ្ទៀងឯករាជ្យ (pricedRow តម្លៃថ្មី · priceOperationFromRow ទិដ្ឋភាពមុន history សម្រាប់ resume · A526)',
    movePriceOperation: 'ចម្លងតម្លៃពី pricedRow ដែលបានផ្ទៀង ownership ក្នុង transaction; guard ខាងក្រោមរក្សាប្រភពនៃការចម្លង',
    initDatabaseListeners: 'normalize ពេលអាន ៖ item ចាស់គ្មាន barcodes ➜ ដេរីវេពី price',
    removalTrashOf: 'removeSingleBarcode ៖ itemToTrash មាន barcode តែ ១ (`barcodes: [removedBc]`) ➜ ស្មើផលបូក',
    appendRestoreRevenueIncrements: 'ledger (daily/monthly) មិនមែន item',
    buildMonthlyReport: 'សរុបរបាយការណ៍ មិនមែន item',
    buildTrashGroups: 'ក្រុមបង្ហាញក្នុងធុងសំរាម មិនមែន item',
    // ⛔ React ៖ `renderTrashSummary()` គ្រាន់តែសរសេរ view model ➜ ការគណនាតួលេខសរុបរស់ក្នុង `buildTrashSummaryModel()`
    buildTrashSummaryModel: 'តួលេខសរុបបង្ហាញ (view model របស់ TrashSummaryBox) មិនមែន item',
    uncollectedItemValue: 'តម្លៃមិនទាន់យក (out) មិនមែន item',
    uncollectedValueByDate: 'bucket សរុប មិនមែន item',
    claimAndCleanupItem: 'តែ `count` — លុយឆ្លងកាត់ helper',
    dropOptimisticBarcode: 'តែ `count` — លុយឆ្លងកាត់ helper',
    restoreMergeInto: 'តែ `count` (ស្តារបញ្ចូលក្នុងជួរមានស្រាប់) — លុយឆ្លងកាត់ helper',
    restoreClaimedItemToScanHistory: 'តែ `count` — លុយឆ្លងកាត់ helper',
    runScanQueueLookup: 'ជួរ «📥» ៖ កំណត់ត្រាក្នុងឧបករណ៍ (zoew_scan_queue_v1) កត់ COD/DOD ពីចម្លើយ Lookup មុនការរក្សាទុក v2 ផ្ទៀង — មិនមែន item'
};
// These new exceptions belong to exact top-level declarations in one source module,
// not any identically named function elsewhere (including nested declarations).
const PRICE_WRITERS = new Set(['slotPricedRow', 'movePriceOperation']);
function moneyWrites(modules) {
    const hits = [];
    for (const module of modules) (function walk(n, fnName, declaration) {
        if (!n || typeof n !== 'object') return;
        let fn = fnName, owner = declaration;
        if ((n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression') && n.id) {
            fn = n.id.name; owner = n;
        }
        if (n.type === 'AssignmentExpression' && n.left?.type === 'MemberExpression'
            && ['cod', 'dod', 'price'].includes(n.left.property?.name)) {
            hits.push({ fn: fn || '(top)', line: module.source.slice(0, n.start).split('\n').length,
                modulePath: module.modulePath, declaration: owner, ast: module.ast });
        }
        for (const value of Object.values(n)) {
            if (Array.isArray(value)) value.forEach(x => walk(x, fn, owner));
            else if (value && typeof value === 'object' && value.type) walk(value, fn, owner);
        }
    })(module.ast, null, null);
    return hits;
}
function moneyWriteAllowed(hit) {
    if (!WRITE_ALLOW[hit.fn]) return false;
    if (!PRICE_WRITERS.has(hit.fn)) return true; // Existing policies unchanged.
    return hit.modulePath === 'src/services/row-operation-lock.ts'
        && hit.declaration?.type === 'FunctionDeclaration'
        && hit.ast.body.includes(hit.declaration)
        && hit.ast.body.filter(node => node.type === 'FunctionDeclaration' && node.id?.name === hit.fn).length === 1;
}
{
    const hits = moneyWrites(MODULE_ASTS);
    check(hits.length >= 20, '⛔ ជាន់អប្បបរមា ៖ AST ឃើញការសរសេរលុយ >= 20 (' + hits.length + ')',
        'ស្កេនមិនឃើញអ្វី ➜ ការអះអាងអវត្តមានខាងក្រោមពិតដោយស្វ័យប្រវត្តិ');
    const rogue = hits.filter((h) => !moneyWriteAllowed(h));
    check(rogue.length === 0, 'រាល់ការសរសេរ `.cod/.dod/.price` ស្ថិតក្នុង function ដែលមានហេតុផលកត់ត្រា',
        rogue.map((r) => r.fn + ' ' + moduleAt(r.modulePath, r.line)).join(' · '));
    const priceModule = MODULE_ASTS.find(module => module.modulePath === 'src/services/row-operation-lock.ts');
    check(!!priceModule && [...PRICE_WRITERS].every(name => hits.some(hit => hit.fn === name))
        && hits.filter(hit => PRICE_WRITERS.has(hit.fn)).every(moneyWriteAllowed),
        'price writer exceptions bind to actual unique top-level declarations in row-operation-lock');
    for (const name of PRICE_WRITERS) {
        const foreignSource = 'function ' + name + '(row) { row.cod = 999; }';
        const nestedSource = 'function wrapper() { ' + foreignSource + ' }';
        for (const [modulePath, source] of [
            ['src/services/rogue.ts', foreignSource],
            ['src/services/rogue.ts', nestedSource],
            ['src/services/row-operation-lock.ts', nestedSource],
            ['src/services/row-operation-lock.ts', foreignSource + '\n' + foreignSource],
        ]) {
            const mutant = { modulePath, source, ast: acorn.parse(source, { ecmaVersion: 2022 }) };
            const rogueHits = moneyWrites([mutant]);
            check(rogueHits.length >= 1 && rogueHits.every(hit => !moneyWriteAllowed(hit)),
                'price writer name cannot bypass provenance: ' + name + ' / ' + modulePath + ' / ' + (source === nestedSource ? 'nested' : source === foreignSource ? 'foreign' : 'duplicate'));
        }
    }
    // ⛔ allowlist មិនត្រូវមានធាតុងាប់
    const seen = new Set(hits.map((h) => h.fn).concat(
        // `count`-only entries នៅតែជាធាតុស្របច្បាប់ ➜ រាប់ពួកវាដែរ
        (function () {
            const c = [];
            for (const { ast } of MODULE_ASTS) (function walk2(n, fnName) {
                if (!n || typeof n !== 'object') return;
                let fn = fnName;
                if (n.type === 'FunctionDeclaration' && n.id) fn = n.id.name;
                if (n.type === 'AssignmentExpression' && n.left && n.left.type === 'MemberExpression'
                    && n.left.property && n.left.property.name === 'count') c.push(fn || '(top)');
                for (const k of Object.keys(n)) {
                    const v = n[k];
                    if (Array.isArray(v)) v.forEach((x) => walk2(x, fn));
                    else if (v && typeof v === 'object' && v.type) walk2(v, fn);
                }
            })(ast, null);
            return c;
        })()));
    const dead = Object.keys(WRITE_ALLOW).filter((k) => !seen.has(k));
    check(dead.length === 0, '⛔ allowlist គ្មានធាតុងាប់ (ធាតុដែលលែងបិទបាំងអ្វី)', dead.join(' · '));
    const noReason = Object.keys(WRITE_ALLOW).filter((k) => String(WRITE_ALLOW[k]).length < 20);
    check(noReason.length === 0, '⛔ រាល់ធាតុ allowlist មានហេតុផលសរសេរជាប់', noReason.join(' · '));
}

// ═══ ជាន់ ២ ៖ vm — helper ត្រឹមត្រូវលើ input ច្រើន ═══
{
    const vm = require('vm');
    let helper = null;
    for (const { source, ast } of MODULE_ASTS) for (const n of ast.body) if (n.type === 'FunctionDeclaration' && n.id && n.id.name === 'recalcItemMoneyFromBarcodes') {
        if (helper) throw new Error('recalcItemMoneyFromBarcodes must have exactly one declaration');
        helper = source.slice(n.start, n.end);
    }
    check(!!helper, 'ស្រង់ `recalcItemMoneyFromBarcodes` ចេញពី ZoeW/src/** ពិត');
    if (helper) {
        const ctx = { Math, parseFloat, Number, Array, Object, JSON };
        ctx.authGeneration = 0;
        vm.createContext(ctx);
        vm.runInContext(MONEY_SOURCE + '\n' + helper, ctx);
        const round2 = centsText;
        const CASES = [];
        const V = [0, 1, 2.5, 10, 20.5, 0.005, 0.1, 0.2, 7.75, 1e6, '3.3', '', 'abc', null, undefined, NaN, Infinity, true];
        for (const a of V) for (const b of V) CASES.push([{ cod: a, dod: b }]);
        CASES.push([{ cod: 0.1, dod: 0 }, { cod: 0.2, dod: 0 }]);          // float ៖ 0.1+0.2
        CASES.push([{ cod: 1.005, dod: 0 }]);                              // rounding edge
        CASES.push([{ cod: 1.015, dod: 2.675 }], [{ cod: 10.075, dod: 8.325 }], [{ cod: 1.004, dod: 1.0049 }]);
        CASES.push([{ cod: 33.33, dod: 0 }, { cod: 33.33, dod: 0 }, { cod: 33.34, dod: 0 }]);
        let bad2 = 0, ran = 0;
        for (const bcs of CASES) {
            // ⛔ រូបមន្តរំពឹងត្រូវគណនាលើ **ច្បាប់ចម្លងដដែល** ដែល helper ឃើញ ៖
            // `JSON.parse(JSON.stringify())` បម្លែង `Infinity` ➜ `null` ➜ ការគណនា
            // លើ input ដើម ធ្វើឲ្យ checker ធ្លាក់ដោយ **កំហុសរបស់អ្នកវាស់** មិនមែនកូដ។
            const t = { barcodes: JSON.parse(JSON.stringify(bcs)) };
            const seenBcs = t.barcodes;
            ctx.recalcItemMoneyFromBarcodes(t);
            const eCod = round2(seenBcs.reduce((s, b) => s + (parseFloat(b.cod) || 0), 0));
            const eDod = round2(seenBcs.reduce((s, b) => s + (parseFloat(b.dod) || 0), 0));
            const ePrice = round2(eCod + eDod);
            ran++;
            if (t.cod !== eCod || t.dod !== eDod || t.price !== ePrice) {
                bad2++;
                if (bad2 <= 3) console.log('        ' + JSON.stringify(bcs) + ' ➜ ' + JSON.stringify({ cod: t.cod, dod: t.dod, price: t.price }) + ' រំពឹង ' + JSON.stringify({ cod: eCod, dod: eDod, price: ePrice }));
            }
        }
        const edge = { barcodes: [{ cod: 1.005, dod: 2.675 }] };
        ctx.recalcItemMoneyFromBarcodes(edge);
        check(edge.cod === 1.01 && edge.dod === 2.68 && edge.price === 3.69, '⛔ កន្លះសេនបង្គត់ឡើង ៖ 1.005 ➜ 1.01 · 2.675 ➜ 2.68', JSON.stringify(edge));
        check(ran >= 300, '⛔ ជាន់អប្បបរមា ៖ ករណី helper >= 300 (' + ran + ')');
        check(bad2 === 0, 'helper ៖ ' + ran + ' ករណី ➜ `cod`/`dod`/`price` ត្រឹមត្រូវទាំងអស់ (រួម float · string · NaN · rounding)');
    }
}

{
    const vm = require('vm');
    const named = (name) => {
        const found = MODULE_ASTS.flatMap(({ source, ast }) => ast.body.filter(node => node.type === 'FunctionDeclaration' && node.id?.name === name)
            .map(node => ({ source, node, text: source.slice(node.start, node.end), ast })));
        if (found.length !== 1) throw new Error('Expected one source declaration: ' + name);
        return found[0];
    };
    const priced = named('pricedRow');
    if (!MODULE_ASTS.some(module => module.modulePath === 'src/services/row-operation-lock.ts' && module.ast === priced.ast)) throw new Error('pricedRow provenance mismatch');
    const copy = priced.ast.body.flatMap(node => node.type === 'VariableDeclaration' ? node.declarations : []).find(node => node.id?.name === 'copy');
    if (!copy) throw new Error('Missing actual price copy binding');
    const setup = MONEY_SOURCE + '\nconst ' + priced.source.slice(copy.start, copy.end) + ';\n' + named('barcodeEntriesOf').text + '\n' + named('must').text + '\n';
    const inspect = (code) => {
        const ctx = { Math, parseFloat, Number, Array, Object, JSON };
        vm.createContext(ctx); vm.runInContext(setup + code, ctx);
        let ran = 0, wrong = 0;
        const values = [0, 0.01, 0.1, 0.2, 33.33, 1000000];
        for (const shape of ['array', 'object', 'sparse']) for (const cod of values) for (const dod of values) {
            const first = { code: 'A', cod: 2, dod: 3 };
            const second = { code: 'B', cod: 0.1, dod: 0.2 };
            const barcodes = shape === 'array' ? [first, second] : shape === 'object' ? { 0: first, 1: second } : { 0: first, 7: second };
            const handle = { expected: { id: 'row', barcodes, cod: 2.1, dod: 3.2, price: 5.3 }, marker: { slot: '0', wantCod: cod, wantDod: dod } };
            const before = JSON.stringify(handle);
            const row = ctx.pricedRow(handle);
            const wantCod = Math.round((cod + 0.1) * 100) / 100, wantDod = Math.round((dod + 0.2) * 100) / 100;
            ran++;
            if (row.cod !== wantCod || row.dod !== wantDod || row.price !== Math.round((wantCod + wantDod) * 100) / 100
                || row.barcodes[0].cod !== cod || row.barcodes[0].dod !== dod || JSON.stringify(handle) !== before) wrong++;
        }
        return { ran, wrong };
    };
    const slotted = named('slotPricedRow');
    if (slotted.ast !== priced.ast) throw new Error('slotPricedRow provenance mismatch');
    const clean = inspect(slotted.text + '\n' + priced.text);
    const changedSlot = slotted.text.replace(/row\.cod = [^\n]+;/, 'row.cod = 999;');
    check(clean.ran === 108 && clean.wrong === 0, 'price proof៖ 108 array/object/sparse cases ផលបូកពិត ហើយមិនប្តូរ input', JSON.stringify(clean));
    check(changedSlot !== slotted.text && inspect(changedSlot + '\n' + priced.text).wrong === 108, '⛔ price proof ពុលផលបូក ➜ guard ចាប់បានគ្រប់ករណី');
    const copies = (code) => {
        const ast = acorn.parse(code, { ecmaVersion: 2022 });
        const writes = [];
        (function walk(node) {
            if (!node || typeof node !== 'object') return;
            if (node.type === 'AssignmentExpression' && node.left?.type === 'MemberExpression' && node.left.object?.name === 'next'
                && ['cod', 'dod', 'price'].includes(node.left.property?.name)) writes.push(node);
            for (const value of Object.values(node)) {
                if (Array.isArray(value)) value.forEach(walk);
                else if (value && typeof value === 'object' && value.type) walk(value);
            }
        })(ast);
        return writes.length === 3 && new Set(writes.map(node => node.left.property.name)).size === 3 && writes.every(node => node.operator === '='
            && node.right.type === 'MemberExpression' && node.right.object.name === 'priced' && node.right.property.name === node.left.property.name);
    };
    const moveDeclaration = named('movePriceOperation');
    if (moveDeclaration.ast !== priced.ast) throw new Error('movePriceOperation provenance mismatch');
    const move = moveDeclaration.text;
    check(copies(move), 'price transition៖ តម្លៃ item ទាំងបីចម្លងតែពី priced proof');
    check(!copies(move.replace('next.cod = priced.cod', 'next.cod = 999')), '⛔ price transition លួចបន្ថែមតម្លៃ ➜ guard បដិសេធ');
}

// ═══ ជាន់ ៣ ៖ browser ពិត — invariant លើ item ក្រោយ operation **កំណត់** ═══
// ⛔ BOOT (fake SDK ដែលអនុវត្ត `.validate` ពិត) អានចេញពី `revenue-fuzz-test.js`
// **មិនចម្លង** — ការចម្លងបង្កើតច្បាប់ចម្លងទី ២ ដែលនឹងឃ្លាតគ្នាជុំក្រោយ។
const FUZZ_PATH = path.join(__dirname, 'revenue-fuzz-test.js');
const FUZZ = fs.readFileSync(FUZZ_PATH, 'utf8');
function slice(from, to, what) {
    const a = FUZZ.indexOf(from), b = FUZZ.indexOf(to);
    if (a === -1 || b === -1 || b <= a) { bad('ស្រង់ ' + what + ' ចេញពី revenue-fuzz-test.js មិនបាន'); return null; }
    return FUZZ.slice(a, b);
}
const BOOT_SRC = slice('const BOOT = function (seed) {', 'function seedData()', 'BOOT');
const SEED_SRC = slice('function seedData()', '// deterministic PRNG', 'seedData');
const LIC_A = FUZZ.indexOf('const LICENSE_STUB = `');
const LICENSE_STUB = LIC_A === -1 ? null : FUZZ.slice(LIC_A + 'const LICENSE_STUB = `'.length, FUZZ.indexOf('};`') + 2) + require('./browser-clock-fixture.cjs').CLOCK_FIXTURE;
check(!!(BOOT_SRC && SEED_SRC && LICENSE_STUB), 'ស្រង់ BOOT · seedData · LICENSE_STUB ចេញពី `revenue-fuzz-test.js` (មិនចម្លង)');

function serve(dir) {
    return new Promise((res) => {
        const s = http.createServer((req, rsp) => {
            let p = decodeURIComponent(req.url.split('?')[0]);
            if (p === '/') p = '/index.html';
            const f = path.join(dir, p);
            if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
            rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'text/plain' });
            rsp.end(fs.readFileSync(f));
        });
        s.listen(0, '127.0.0.1', () => res(s));   // ⛔ port 0 ជានិច្ច
    });
}

(async () => {
    if (!BOOT_SRC || !SEED_SRC || !LICENSE_STUB) { console.log('\n' + (fail ? 'FAIL ' + fail + ' / ok ' + pass : 'PASS')); process.exit(fail ? 1 : 0); }
    const mod = new Function('shopDayKey', BOOT_SRC + SEED_SRC + '\nreturn { BOOT: BOOT, seedData: seedData };')(require('./browser-clock-fixture.cjs').shopDayKey);
    const dir = path.join(ROOT, 'ZoeW');
    const browser = await chromium.launch({ executablePath: CHROME });
    const server = await serve(dir);
    const port = server.address().port;
    const ctx = await browser.newContext({ viewport: { width: 412, height: 780 } });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.accept());
    await acceptAsks(page);
    await page.route('**', (r) => {
        const u = r.request().url();
        if (u.indexOf('/license-verify.js') !== -1) return r.fulfill({ status: 200, contentType: 'application/javascript', body: LICENSE_STUB });
        if (u.startsWith('http://127.0.0.1:' + port)) return r.continue();
        return r.abort();
    });
    const seed = mod.seedData();
    await page.addInitScript(`window.localStorage.setItem('zoew_firebase_config', ${JSON.stringify(JSON.stringify({ apiKey: 'k', databaseURL: 'https://fake-default-rtdb.firebaseio.com', projectId: 'p' }))});`);
    await page.addInitScript('(' + mod.BOOT.toString() + ')(' + JSON.stringify(seed) + ');');
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(1800);

    // ⛔ operation **កំណត់** — លំដាប់ដដែលរាល់ការរត់
    const OPS = [
        ['បិទ barcode ១', async () => { const it = scanHistory[0]; await window.toggleIndividualBarcodeClose(it.id, it.barcodes[0].code); }],
        ['បិទកញ្ចប់ទាំងមូល', async () => { await window.toggleCloseStatus(scanHistory[1].id); }],
        ['ដក barcode ១', async () => { const it = scanHistory.find(x => x.barcodes && x.barcodes.length > 1); if (it) await window.removeSingleBarcode(it.id, it.barcodes[0].code); }],
        ['លុបកញ្ចប់', async () => { await window.deleteSingleItem(scanHistory[scanHistory.length - 1].id); }],
        ['ស្តារពីធុងសំរាម', async () => { if (deletedItems.length) { window.promptRestoreDeletedItem(deletedItems[0].id); await window.executeRestoreItem(); } }],
        ['បើកវិញ', async () => { const it = scanHistory.find(x => x.barcodes && x.barcodes.some(b => b.isClosed)); if (it) { const b = it.barcodes.find(y => y.isClosed); await window.toggleIndividualBarcodeClose(it.id, b.code); } }],
        ['សម្អាតស្វ័យប្រវត្តិ', async () => { window.runAutomaticCleanupRules(); }]
    ];
    const results = await page.evaluate(async (opsSrc) => {
        const round2 = (x) => Math.round(x * 100) / 100;
        // ⛔ Invariant **មានលក្ខខណ្ឌ** ៖ ឈរតែពេល `barcodes` ជា array មិនទទេ
        // (item ចាស់គ្មាន barcodes ➜ `initDatabaseListeners` ដេរីវេពី `price`)។
        // ⛔ **ត្រូវពិនិត្យទិន្នន័យលើ server ដែរ មិនត្រឹមសតិ។** វាស់បាន ៖
        // `initDatabaseListeners` គណនា `item.price` **ឡើងវិញពេលអាន**
        // (`item.price = Math.round((item.cod + item.dod) * 100) / 100`) ➜ វា
        // **ព្យាបាល** កំហុសក្នុងសតិ ➜ invariant លើ `scanHistory` តែម្យ៉ាង
        // **បៃតងក្លែងក្លាយ** ខណៈលេខខុសអង្គុយលើ server (និងចេញក្នុង Excel)។
        function storeItems() {
            const st = window.__fakeStore || {};
            const out = [];
            for (const node of ['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod']) {
                const bag = st[node];
                if (!bag) continue;
                for (const k of Object.keys(bag)) { const v = bag[k]; if (v && typeof v === 'object') out.push(Object.assign({ id: v.id || k }, v)); }
            }
            return out;
        }
        function violations(tag) {
            const out = [];
            const lists = [['scanHistory', typeof scanHistory !== 'undefined' ? scanHistory : []],
                           ['deletedItems', typeof deletedItems !== 'undefined' ? deletedItems : []],
                           ['server', storeItems()]];
            for (const [where, arr] of lists) {
                for (const it of (arr || [])) {
                    if (!it || !Array.isArray(it.barcodes) || !it.barcodes.length) continue;
                    const eCod = round2(it.barcodes.reduce((s, b) => s + (parseFloat(b && b.cod) || 0), 0));
                    const eDod = round2(it.barcodes.reduce((s, b) => s + (parseFloat(b && b.dod) || 0), 0));
                    const ePrice = round2(eCod + eDod);
                    if (round2(parseFloat(it.cod) || 0) !== eCod) out.push(tag + '/' + where + '/' + it.id + ' cod ' + it.cod + ' រំពឹង ' + eCod);
                    if (round2(parseFloat(it.dod) || 0) !== eDod) out.push(tag + '/' + where + '/' + it.id + ' dod ' + it.dod + ' រំពឹង ' + eDod);
                    if (round2(parseFloat(it.price) || 0) !== ePrice) out.push(tag + '/' + where + '/' + it.id + ' price ' + it.price + ' រំពឹង ' + ePrice);
                }
            }
            return out;
        }
        function counted() {
            let n = 0, srv = 0;
            for (const arr of [typeof scanHistory !== 'undefined' ? scanHistory : [], typeof deletedItems !== 'undefined' ? deletedItems : []])
                for (const it of (arr || [])) if (it && Array.isArray(it.barcodes) && it.barcodes.length) n++;
            for (const it of storeItems()) if (it && Array.isArray(it.barcodes) && it.barcodes.length) srv++;
            return { mem: n, srv: srv };
        }
        const bad = [];
        let checked = 0, checkedSrv = 0, ran = 0;
        bad.push(...violations('ដើម'));
        { const c = counted(); checked += c.mem; checkedSrv += c.srv; }
        for (const [label, fnSrc] of opsSrc) {
            try { await (new Function('return (' + fnSrc + ')')())(); ran++; } catch (e) { bad.push('op «' + label + '» បោះ ៖ ' + (e && e.message)); }
            await new Promise((r) => setTimeout(r, 220));
            bad.push(...violations(label));
            { const c = counted(); checked += c.mem; checkedSrv += c.srv; }
        }
        return { bad, checked, checkedSrv, ran };
    }, OPS.map(([l, f]) => [l, f.toString()]));

    check(results.ran === OPS.length, '⛔ ជាន់អប្បបរមា ៖ operation ទាំង ' + OPS.length + ' រត់ពិត (' + results.ran + ')',
        'op ខ្លះមិនរត់ ➜ ការវាស់មិនឈានដល់ផ្លូវដែលចង់វាស់');
    check(results.checked >= 20, '⛔ ជាន់អប្បបរមា ៖ item ក្នុងសតិដែលពិនិត្យ >= 20 (' + results.checked + ')',
        'គ្មាន item ➜ «គ្មានការបំពាន» ពិតដោយស្វ័យប្រវត្តិ');
    check(results.checkedSrv >= 20, '⛔ ជាន់អប្បបរមា ៖ item **លើ server** ដែលពិនិត្យ >= 20 (' + results.checkedSrv + ')',
        'listener normalize `price` ក្នុងសតិ ➜ បើមិនពិនិត្យ server ទេ ការវាស់នេះបៃតងក្លែងក្លាយ');
    check(results.bad.length === 0, 'invariant ៖ `item.cod/.dod/.price` ស្មើផលបូក barcodes ក្រោយ operation ទាំង ' + OPS.length + ' (សតិ ' + results.checked + ' · server ' + results.checkedSrv + ')',
        results.bad.slice(0, 6).join('\n        '));

    const fractionalEdit = await page.evaluate(async () => {
        const store = window.__fakeStore;
        const history = store.zoew_scan_history_cod_dod || {};
        const item = Object.values(history).find((entry) => entry && entry.barcodes && entry.barcodes.length);
        if (!item) return { reached: false };
        const barcode = item.barcodes[0];
        const before = JSON.parse(JSON.stringify(store.zoew_daily_revenue_cod_dod[item.scanDate]));
        const original = { cod: barcode.cod, dod: barcode.dod };
        const itemId = item.id;
        const code = barcode.code;
        openEditBarcodePriceModal(itemId, code);
        document.getElementById('editBcCodInput').value = '0.005';
        document.getElementById('editBcDodInput').value = '0.005';
        await saveEditedBarcodePrice();
        const settled = store.zoew_scan_history_cod_dod[itemId].pricePending;
        if (settled?.phase !== 'settled' || settled.outcome !== 'committed') return { reached: true, priceSettled: false };
        const edited = JSON.parse(JSON.stringify(store.zoew_scan_history_cod_dod[itemId].barcodes.find((entry) => entry.code === code)));
        await removeSingleBarcode(itemId, code);
        await new Promise((resolve) => setTimeout(resolve, 300));
        const removed = JSON.parse(JSON.stringify(store.zoew_daily_revenue_cod_dod[item.scanDate]));
        const trash = Object.values(store.zoew_recently_deleted_cod_dod || {}).find((entry) => entry && entry.barcodes && entry.barcodes.some((b) => b.code === code));
        return { reached: true, priceSettled: true, before, original, edited, removed, trash: !!trash, trashMarkerFree: !!trash && !Object.hasOwn(trash, 'pricePending') && !Object.hasOwn(trash, 'scanPending') };
    });
    check(fractionalEdit.reached && fractionalEdit.priceSettled && fractionalEdit.trash && fractionalEdit.trashMarkerFree, 'កែទឹកប្រាក់មានខ្ទង់លើសសេន រួចដក Barcode ពិតទៅធុងសំរាម', JSON.stringify(fractionalEdit));
    if (fractionalEdit.reached && fractionalEdit.priceSettled) {
        check(fractionalEdit.edited.cod === 0.01 && fractionalEdit.edited.dod === 0.01,
            'ទឹកប្រាក់ដែលរក្សាទុកលើ Barcode ត្រូវមានភាពច្បាស់ដល់សេនដូច ledger', JSON.stringify(fractionalEdit.edited));
        const round2 = (value) => Math.round(value * 100) / 100;
        check(fractionalEdit.removed.codDollar === round2(fractionalEdit.before.codDollar - fractionalEdit.original.cod) &&
            fractionalEdit.removed.dodDollar === round2(fractionalEdit.before.dodDollar - fractionalEdit.original.dod),
            'កែទៅកន្លះសេន រួចដក មិនបន្សល់លុយពី Barcode ដែលចេញរួច', JSON.stringify(fractionalEdit));
    }

    const fractionalScan = await page.evaluate(async () => {
        document.querySelectorAll('.modal').forEach((modal) => closeModal(modal.id));
        setEntryScanMode('parcel');
        const code = 'CENTINPUT001';
        triggerScanAction(code);
        const modal = document.getElementById('phoneModal');
        if (!modal || getComputedStyle(modal).display === 'none' || pendingBarcode !== code) return { reached: false };
        document.getElementById('modalPhoneInput').value = '0990000123';
        document.getElementById('modalCodInput').value = '0.005';
        document.getElementById('modalDodInput').value = '0.005';
        await confirmPhone();
        await new Promise((resolve) => setTimeout(resolve, 300));
        const row = Object.values(window.__fakeStore.zoew_scan_history_cod_dod || {}).find((entry) => entry && entry.barcodes && entry.barcodes.some((b) => b.code === code));
        return { reached: true, barcode: row && row.barcodes.find((b) => b.code === code) };
    });
    check(fractionalScan.reached && !!fractionalScan.barcode, 'ស្កេនថ្មីប្រើ confirmPhone និងរក្សាទុក Barcode ពិត', JSON.stringify(fractionalScan));
    check(fractionalScan.barcode && fractionalScan.barcode.cod === 0.01 && fractionalScan.barcode.dod === 0.01,
        'ការស្កេនថ្មីរក្សាទុកទឹកប្រាក់ដល់សេនដូចការកែតម្លៃ', JSON.stringify(fractionalScan));

    // ⛔ BOOT របស់ fuzz ផ្តល់ម៉ោង Server ពិត ➜ ច្បាប់សម្អាតស្វ័យប្រវត្តិរត់ពិត ហើយយកជួរចាស់ ៨ ថ្ងៃមុនការហៅផ្ទាល់ ៖ ផ្អាកទ្វារស្វ័យប្រវត្តិ
    // តែក្នុងសេណារីយ៉ូនេះ (ជួរដែលបានផ្ទុក ត្រូវវាស់តម្លៃចាស់ មុន claimAndCleanupItem ផ្ទាល់) ហើយយកមកវិញក្រោយ។
    const legacyRemovals = await page.evaluate(async () => {
        const realCleanupRules = window.runAutomaticCleanupRules;
        let heldCleanupRuns = 0;
        window.runAutomaticCleanupRules = () => { heldCleanupRuns++; };
        try {
        const store = window.__fakeStore;
        const day = getFormattedDate();
        const month = day.slice(0, 7);
        const copy = (value) => JSON.parse(JSON.stringify(value));
        const wait = () => new Promise((resolve) => setTimeout(resolve, 300));
        const results = [];
        const cases = [
            { amounts: [0.005, 0.015], reason: 'remove' },
            { amounts: [0.015, 0.005], reason: 'remove' },
            { amounts: [0.005, 0.015], reason: 'abandon' },
            { amounts: [0.015, 0.005], reason: 'abandon' },
            { amounts: [0.005, 0.005], reason: 'abandon', quantity: 2, partial: true }
        ];
        for (const [index, { amounts, reason, quantity = 1, partial = false }] of cases.entries()) {
            const id = 'legacy_cent_remove_' + index;
            const code = 'LEGACYCENT' + index;
            const unitCod = Math.round(amounts[0] * 100) / 100;
            const unitDod = Math.round(amounts[1] * 100) / 100;
            const cod = unitCod * quantity;
            const dod = unitDod * quantity;
            const empty = { codDollar: 0, dodDollar: 0, totalCount: 0 };
            const beforeDaily = copy((store.zoew_daily_revenue_cod_dod || {})[day] || empty);
            const beforeMonthly = copy((store.zoew_monthly_revenue_cod_dod || {})[month] || empty);
            if (partial) {
                beforeDaily.totalCount++;
                beforeMonthly.totalCount++;
            }
            const add = (record) => ({ ...record, codDollar: record.codDollar + cod,
                dodDollar: record.dodDollar + dod, totalCount: record.totalCount + quantity });
            window.__setPath('zoew_daily_revenue_cod_dod/' + day, add(beforeDaily));
            window.__setPath('zoew_monthly_revenue_cod_dod/' + month, add(beforeMonthly));
            const createdAt = Date.now() - (reason === 'abandon' ? 8 * 86400000 : 0);
            const barcodes = Array.from({ length: quantity }, (_, index) => ({
                code: code + (index ? '_' + index : ''), cod: amounts[0], dod: amounts[1], time: '10:00',
                locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt
            }));
            if (partial) barcodes.push({ code: 'KEEPCENT' + index, cod: 0, dod: 0, time: '10:00',
                locker: 'A1', isClosed: true, closedAt: Date.now(), isDeducted: false,
                isFromDeletion: false, createdAt: Date.now() });
            window.__setPath('zoew_scan_history_cod_dod/' + id, {
                id, phone: '099100000' + index, scanDate: day, createdAt,
                cod: reason === 'abandon' ? amounts[0] * quantity : cod,
                dod: reason === 'abandon' ? amounts[1] * quantity : dod,
                price: Math.round((cod + dod) * 100) / 100, count: barcodes.length,
                barcode: code, time: '10:00', isClosed: false,
                barcodes
            });
            await wait();
            const loaded = scanHistory.find((item) => item.id === id);
            const rawLoaded = loaded && loaded.barcodes[0].cod === amounts[0] && loaded.barcodes[0].dod === amounts[1];
            const status = reason === 'abandon'
                ? await claimAndCleanupItem(id, reason)
                : await removeSingleBarcode(id, code);
            await wait();
            const trash = Object.values(store.zoew_recently_deleted_cod_dod || {}).find((item) =>
                item && item.barcodes && item.barcodes.some((barcode) => barcode.code === code));
            const removedDaily = copy(store.zoew_daily_revenue_cod_dod[day]);
            const removedMonthly = copy(store.zoew_monthly_revenue_cod_dod[month]);
            const savedTrash = trash && copy(trash);
            const remaining = store.zoew_scan_history_cod_dod[id];
            const removed = partial
                ? !!remaining && remaining.barcodes.length === 1 && remaining.barcodes[0].code === 'KEEPCENT' + index
                : !remaining;
            if (trash) {
                promptRestoreDeletedItem(trash.id);
                await executeRestoreItem();
                await wait();
            }
            const restoredItem = Object.values(store.zoew_scan_history_cod_dod || {}).find((item) =>
                item && item.barcodes && item.barcodes.some((barcode) => barcode.code === code));
            results.push({ code, cod, dod, unitCod, unitDod, quantity, partial, reason,
                rawLoaded, status, removed, beforeDaily, beforeMonthly,
                removedDaily, removedMonthly, trash: savedTrash, restored: !!restoredItem,
                restoredDaily: copy(store.zoew_daily_revenue_cod_dod[day]),
                restoredMonthly: copy(store.zoew_monthly_revenue_cod_dod[month]) });
        }
        window.__heldCleanupRuns = heldCleanupRuns;
        return results;
        } finally { window.runAutomaticCleanupRules = realCleanupRules; }
    });
    const heldCleanupRuns = await page.evaluate(() => window.__heldCleanupRuns);
    check(heldCleanupRuns > 0, 'ទ្វារសម្អាតស្វ័យប្រវត្តិពិតត្រូវបានហៅក្នុងសេណារីយ៉ូចាស់ (ការផ្អាកមានប្រសិទ្ធភាព មិនមែនម៉ោង Server មិនទុកចិត្ត)', String(heldCleanupRuns));
    check(legacyRemovals.length === 5, 'ករណីដក និង «ត្រឡប់» ទាំងមូល/មួយផ្នែក លើទិន្នន័យចាស់ 0.005 និង 0.015 រត់ក្នុង Chromium ទាំង COD និង DOD');
    for (const result of legacyRemovals) {
        const equalMoney = (left, right) => ['codDollar', 'dodDollar', 'totalCount'].every((key) =>
            Math.round(left[key] * 100) === Math.round(right[key] * 100));
        const expectedRestore = (before) => ({ codDollar: before.codDollar + result.cod,
            dodDollar: before.dodDollar + result.dod, totalCount: before.totalCount + result.quantity });
        check(result.rawLoaded && result.removed && (result.reason === 'abandon' || result.status === 'done') && !!result.trash,
            result.code + ' ' + result.reason + '៖ ដក Barcode ចាស់ដែលនៅមានខ្ទង់លើសសេនពិត', JSON.stringify(result));
        check(equalMoney(result.removedDaily, result.beforeDaily) && equalMoney(result.removedMonthly, result.beforeMonthly),
            result.code + '៖ ដកប្រាក់ដល់សេនពេញពីស្ថិតិថ្ងៃ និងខែ ដោយមិនបន្សល់កន្លះសេន', JSON.stringify(result));
        const trash = result.trash;
        check(trash && trash.cod === result.cod && trash.dod === result.dod &&
            trash.barcodes.length === result.quantity && trash.barcodes.every((barcode) =>
                barcode.cod === result.unitCod && barcode.dod === result.unitDod),
            result.code + '៖ លុយក្នុងធុងសំរាម និង Barcode ស្មើប្រាក់ដែលបានដក', JSON.stringify(trash));
        check(result.restored && equalMoney(result.restoredDaily, expectedRestore(result.beforeDaily)) &&
            equalMoney(result.restoredMonthly, expectedRestore(result.beforeMonthly)),
            result.code + '៖ ស្ដារមកវិញបូកចំនួនសេនដដែលមួយដង', JSON.stringify(result));
    }

    await ctx.close();
    server.close();
    await browser.close();
    console.log('\n' + (fail ? 'FAIL ' + fail + ' / ok ' + pass : 'PASS ' + pass + '/' + pass));
    process.exit(fail ? 1 : 0);
})();
