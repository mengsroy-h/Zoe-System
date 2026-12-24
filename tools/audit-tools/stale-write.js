const { modulePrograms } = require('./audit-module-ast');
const fs = require('fs');
const path = require('path');
const { at } = require('./source-locator.js');
let acorn;
try { acorn = require('acorn'); } catch (e) {
    console.log('SKIP — ត្រូវការ acorn (npm i acorn)');
    process.exit(0);
}

const ROOT = process.env.STALEWRITE_APP_DIR || path.join(__dirname, '../..');
const APPS = ['ZoeW'];

const MEMORY_ARRAYS = ['scanHistory', 'deletedItems'];

const HISTORY_SINKS = ['saveSingleHistoryItemToFirebase', 'saveSingleDeletedItemToFirebase', 'claimCleanupTrashSlot'];

const WRITE_PATHS = ['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod'];

// ⛔ ផ្លូវដដែលក្រោម ref ដែលទុកក្នុងអថេរ (`dbRefHistory = fb.ref(db, 'zoew_scan_history_cod_dod')`) ៖ ដេរីវេពីកូដ
function storeRefNames(src) {
    const names = new Set();
    for (const m of src.matchAll(/\b(dbRef\w+)\s*=\s*[\w.]+\.ref\([^,()]+,\s*['"`]([\w-]+)['"`]\)/g)) if (WRITE_PATHS.includes(m[2])) names.add(m[1]);
    return names;
}

// function ដែលអានច្បាប់ចម្លងរបស់ server (fb.get) មុនសរសេរ ត្រូវបានទទួលយក —
// នោះជាលំនាំដែលជុំ ១៣ និង ១៥ បានតម្រូវឲ្យប្រើសម្រាប់ការសរសេរ item ទាំងមូល។
const ACCEPTED = {};

let problems = 0;
let checked = 0;
let refsSeen = 0;
const serverBacked = [];

function walk(node, visit, parent) {
    if (!node || typeof node.type !== 'string') return;
    visit(node, parent);
    for (const key of Object.keys(node)) {
        if (key === 'type' || key === 'start' || key === 'end') continue;
        const v = node[key];
        if (Array.isArray(v)) v.forEach((c) => { if (c && typeof c.type === 'string') walk(c, visit, node); });
        else if (v && typeof v.type === 'string') walk(v, visit, node);
    }
}

function isMemoryExpression(node, memoryVars) {
    if (!node) return false;
    if (node.type === 'Identifier') return memoryVars.has(node.name);
    if (node.type === 'MemberExpression') {
        // scanHistory[i] / deletedItems[0]
        if (node.object.type === 'Identifier' && MEMORY_ARRAYS.includes(node.object.name)) return true;
        return isMemoryExpression(node.object, memoryVars);
    }
    if (node.type === 'CallExpression') {
        const callee = node.callee;
        if (callee.type === 'MemberExpression' && callee.object.type === 'Identifier'
            && MEMORY_ARRAYS.includes(callee.object.name)
            && callee.property.type === 'Identifier'
            && ['find', 'splice', 'shift', 'pop'].includes(callee.property.name)) return true;
        return false;
    }
    if (node.type === 'ObjectExpression') {
        return node.properties.some((p) => p.type === 'SpreadElement' && isMemoryExpression(p.argument, memoryVars));
    }
    if (node.type === 'AssignmentExpression') return isMemoryExpression(node.right, memoryVars);
    if (node.type === 'LogicalExpression') return isMemoryExpression(node.left, memoryVars) || isMemoryExpression(node.right, memoryVars);
    if (node.type === 'ConditionalExpression') return isMemoryExpression(node.consequent, memoryVars) || isMemoryExpression(node.alternate, memoryVars);
    return false;
}

function collectMemoryVars(fnNode) {
    const memoryVars = new Set();
    // ដំណើរការពីរជុំ ដើម្បីចាប់ការភ្ជាប់បន្តបន្ទាប់ (a = scanHistory.find(); b = a;)
    for (let pass = 0; pass < 3; pass++) {
        walk(fnNode, (n) => {
            if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) {
                if (isMemoryExpression(n.init, memoryVars)) memoryVars.add(n.id.name);
            }
            if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier') {
                if (isMemoryExpression(n.right, memoryVars)) memoryVars.add(n.left.name);
            }
        });
    }
    return memoryVars;
}

// ការសរសេរ item ពីសតិក្នុង tree មួយ ៖ `{ checked, serverBacked, bad: [{ key, line, parts }] }`
function staleWrites(app, src, programs) {
    const result = { checked: 0, serverBacked: [], bad: [] };
    const sites = new Set();
    const storeRefs = storeRefNames(src);
    result.refs = storeRefs.size;
    const targetsStore = (text) => WRITE_PATHS.some((p) => text.indexOf(p) !== -1)
        || [...storeRefs].some((name) => new RegExp('\\b' + name + '\\b').test(text));

    const functions = [];
    programs.forEach(ast => walk(ast, (n, parent) => {
        if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
            let name = (n.id && n.id.name) || null;
            if (!name && parent) {
                if (parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier') name = parent.id.name;
                if (parent.type === 'Property' && parent.key && parent.key.name) name = parent.key.name;
            }
            n.__name = name;
            functions.push(n);
        }
    }));

    functions.forEach((fn) => {
        // យកតែ function កម្រិតលើ ដែលមានឈ្មោះ ដើម្បីរាយការណ៍ត្រឹមត្រូវ
        if (!fn.__name && !(fn.id && fn.id.name)) return;
        const fnName = fn.__name || fn.id.name;
        const memoryVars = collectMemoryVars(fn);

        // ការអានច្បាប់ចម្លងរបស់ server សម្រាប់ *node ជាក់លាក់* (មិនមែនការ resync ទាំងមូល)
        // ដែលកើតឡើង *មុន* ការសរសេរ ទើបធ្វើឲ្យការសរសេរនោះទុកចិត្តបាន។
        const serverReadStarts = [];
        walk(fn, (n) => {
            if (n.type !== 'CallExpression') return;
            const c = n.callee;
            const isGet = c.type === 'MemberExpression' && c.property.type === 'Identifier' && c.property.name === 'get';
            if (!isGet) return;
            const argSrc = n.arguments.map((a) => src.slice(a.start, a.end)).join(' ');
            if (WRITE_PATHS.some((wp) => argSrc.indexOf(wp + '/') !== -1)) serverReadStarts.push(n.start);
        });

        walk(fn, (n) => {
            let isWrite = false;
            let payloads = [];
            // ការសរសេរច្រើនផ្លូវ ៖ `updates['zoew_scan_history_cod_dod/' + id] = item` ➜ `update(root, updates)`
            if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && n.left.computed
                && targetsStore(src.slice(n.left.property.start, n.left.property.end))) {
                isWrite = true;
                payloads = [n.right];
            }
            if (!isWrite && n.type !== 'CallExpression') return;
            const callee = n.callee || {};

            if (isWrite) {
                // ខាងលើ
            } else if (callee.type === 'Identifier' && HISTORY_SINKS.includes(callee.name)) {
                isWrite = true;
                payloads = n.arguments.slice(0, 1);
            } else if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier'
                && ['update', 'set'].includes(callee.property.name)) {
                if (targetsStore(n.arguments.map((a) => src.slice(a.start, a.end)).join(' '))) {
                    isWrite = true;
                    payloads = n.arguments.slice(1);
                }
            }
            if (!isWrite) return;
            sites.add(n.start);

            payloads.forEach((p) => {
                const bad = [];
                if (p.type === 'ObjectExpression') {
                    p.properties.forEach((prop) => {
                        if (prop.type === 'Property' && isMemoryExpression(prop.value, memoryVars)) {
                            bad.push(src.slice(prop.start, prop.end).slice(0, 90));
                        }
                    });
                } else if (isMemoryExpression(p, memoryVars)) {
                    bad.push(src.slice(p.start, p.end).slice(0, 90));
                }
                if (!bad.length) return;
                const key = app + '/' + fnName;
                if (ACCEPTED[key]) return;
                if (serverReadStarts.some((st) => st < n.start)) { result.serverBacked.push(key); return; }
                result.bad.push({ key, line: n.loc.start.line, parts: bad });
            });
        });
    });
    result.checked = sites.size;
    return result;
}

const PARSE = { ecmaVersion: 2022, locations: true };
for (const [text, count] of [
    ["function f(id) { const item = scanHistory.find(x => x.id === id); fb.update(fb.ref(db, 'zoew_scan_history_cod_dod'), { [id]: item }); }", 1],
    ["function f(id) { const item = scanHistory.find(x => x.id === id); fb.update(dbRefHistory, { [id]: { ...item, note: 1 } }); }", 1],
    ["function f(id) { const item = deletedItems.find(x => x.id === id); const updates = {}; updates['zoew_recently_deleted_cod_dod/' + id] = item; fb.update(fb.ref(db), updates); }", 1],
    ["function f(id) { const item = scanHistory.find(x => x.id === id); fb.update(dbRefDaily, { [id]: item }); }", 0],
    ["function f(item) { return fb.update(dbRefHistory, { [item.id]: item }); }", 0]
]) {
    const src = "dbRefHistory = fb.ref(db, 'zoew_scan_history_cod_dod'); dbRefDaily = fb.ref(db, 'zoew_daily_revenue_cod_dod');\n" + text;
    const found = staleWrites('probe', src, modulePrograms(src, 'probe.js', PARSE)).bad.length;
    if (found === count) console.log('  ok    reverse probe ៖ ' + text.slice(16, 120) + '… ➜ ' + count);
    else { problems++; console.log('  FAIL  reverse probe ៖ រំពឹង ' + count + ' ឃើញ ' + found + ' ៖ ' + text); }
}

APPS.forEach((app) => {
    const file = path.join(ROOT, app, 'app.js');
    if (!fs.existsSync(file)) return;
    const src = fs.readFileSync(file, 'utf8');
    const result = staleWrites(app, src, modulePrograms(src, file, PARSE));
    checked += result.checked;
    refsSeen += result.refs;
    serverBacked.push(...result.serverBacked);
    result.bad.forEach(({ key, line, parts }) => {
        problems++;
        console.log('  FAIL  ' + key + ' នៅ ' + at('app.js', line, app)
            + '\n        សរសេរ object ដែលអានពីសតិ (scanHistory/deletedItems) ទៅ Firebase ដោយផ្ទាល់៖'
            + '\n        ' + parts.join('\n        '));
    });
});

// ⛔ **ជាន់អប្បបរមា (positive floor)។** ការអះអាងបែប «គ្មានលំនាំអាក្រក់ទេ»
// ជាការអះអាង **អវត្តមាន** — វាពិតដោយស្វ័យប្រវត្តិលើ input ទទេ។ ដូច្នេះ
// checker នេះត្រូវអះអាងជាមុនសិនថា **វាពិតជាបានឃើញកូដ**។ បើមិនដូច្នេះ ការ
// ប្តូរឈ្មោះឯកសារ · ការផ្លាស់កូដទៅឯកសារថ្មី · ឬ override ថត ដែលខុស នឹង
// ធ្វើឲ្យវាបៃតង **ខណៈវាមិនបានពិនិត្យអ្វីសោះ**។
// មើល `checker-coverage.js` — វាភ្ជាប់ថតទទេចូល checker នេះ រួចអះអាងថាវាធ្លាក់។
const MIN_WRITE_SITES = 8;
if (checked < MIN_WRITE_SITES || refsSeen < WRITE_PATHS.length) {
    console.log('  FAIL  ជាន់អប្បបរមា៖ រំពឹង >= ' + MIN_WRITE_SITES + ' កន្លែងសរសេរ និង ref ' + WRITE_PATHS.length + ' តែឃើញ ' + checked + ' និង ' + refsSeen
        + ' — checker នេះមិនបានឃើញកូដទេ (ឯកសារបាត់ ឬឈ្មោះ function ប្តូរ)');
    process.exit(1);
}

if (problems === 0) {
    console.log('  ok    ជាន់អប្បបរមា៖ ឃើញកន្លែងសរសេរ ' + checked + ' (>= ' + MIN_WRITE_SITES + ')');
    console.log('  ok    គ្មានការសរសេរ item ទាំងមូលពីច្បាប់ចម្លងក្នុងសតិ (ពិនិត្យ ' + checked + ' កន្លែងសរសេរ)');
    [...new Set(serverBacked)].forEach((k) => console.log('  ok    អានច្បាប់ចម្លង server មុនសរសេរ: ' + k));
    Object.keys(ACCEPTED).forEach((k) => console.log('  ok    ទទួលយក: ' + k + ' — ' + ACCEPTED[k]));
    process.exit(0);
}
console.log('\nFAIL ' + problems);
process.exit(1);
