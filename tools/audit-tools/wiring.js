const { modulePrograms } = require('./audit-module-ast');
const acorn = require('acorn');
const fs = require('fs');
const path = require('path');
const { actionUsages } = require('./react-view');
const { walk: walkWithParents, onValueGuarded } = require('./static-checker-contracts.cjs');
// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` និង
// `checker-coverage.js` បញ្ជាក់បានថា checker នេះពិតជាអានកូដមែន។
const root = process.env.WIRING_APP_DIR ? path.resolve(process.env.WIRING_APP_DIR) : path.resolve(__dirname, '../..');
const APPS = ['ZoeW', 'ZoeKeyGen'];

let issues = 0;
function bad(app, kind, detail) { console.log('  ⚠ [' + app + '] ' + kind + ': ' + detail); issues++; }

function walk(node, cb) {
    if (Array.isArray(node)) { node.forEach(child => walk(child, cb)); return; }
    if (!node || typeof node.type !== 'string') return;
    cb(node);
    for (const k of Object.keys(node)) {
        const v = node[k];
        if (Array.isArray(v)) v.forEach((c) => walk(c, cb));
        else if (v && typeof v.type === 'string') walk(v, cb);
    }
}

// floor ដេរីវេពីការវាស់ — ទាបជាងចំនួនពិត តែមិនសូន្យ · ZoeW (React) ចូល DOM តាម refs (`src/app/refs.ts`) ➜ គ្មាន `getElementById` អក្សរថេរ
//    ➜ ការពិនិត្យ id មិនពាក់ព័ន្ធ (0 ត្រូវប្រកាសច្បាស់ មិនមែនបៃតងស្ងាត់) · ZoeKeyGen vanilla ➜ floor ពិត
const ID_FLOOR = { ZoeW: 0, ZoeKeyGen: 60 };
const ON_VALUE_FLOOR = { ZoeW: 6, ZoeKeyGen: 2 };
for (const app of APPS) {
    const js = fs.readFileSync(path.join(root, app, 'app.js'), 'utf8');
    const html = fs.readFileSync(path.join(root, app, 'index.html'), 'utf8');
    const ast = modulePrograms(js, path.join(root, app, 'app.js'), { ecmaVersion: 2022, sourceType: 'script' });

    // every top-level (global-reachable) function name
    const globals = new Set();
    walk(ast, (n) => { if (n.type === 'FunctionDeclaration' && n.id) globals.add(n.id.name); });

    // --- 1. HTML ids vs getElementById ---
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const dupIds = {};
    for (const m of html.matchAll(/\bid="([^"]+)"/g)) dupIds[m[1]] = (dupIds[m[1]] || 0) + 1;
    Object.entries(dupIds).filter(([, n]) => n > 1).forEach(([id, n]) => bad(app, 'duplicate HTML id', id + ' x' + n));

    const jsIds = new Set();
    walk(ast, (n) => {
        if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' &&
            n.callee.property.name === 'getElementById' && n.arguments.length === 1 &&
            n.arguments[0].type === 'Literal') jsIds.add(n.arguments[0].value);
    });
    jsIds.delete('zoeUpdateBanner');
    // also ids referenced from generated HTML strings
    const genIds = new Set([...js.matchAll(/\bid="([a-zA-Z][\w-]*)"/g)].map((m) => m[1]));
    for (const id of jsIds) {
        if (!htmlIds.has(id) && !genIds.has(id)) bad(app, 'getElementById with no HTML id', id);
    }
    // ⛔ ការអះអាងអវត្តមាន ("គ្មាន id ខ្វះ") ត្រូវមាន floor ៖ ការស្រង់ដែលរកមិនឃើញអ្វីសោះ (ទម្រង់ build ថ្មី · module views ខុស) នឹងបៃតងលើសំណុំទទេ
    const idFloor = ID_FLOOR[app];
    if (idFloor === undefined) bad(app, 'getElementById floor', 'គ្មាន floor សម្រាប់ App នេះ');
    else if (idFloor === 0 && jsIds.size > 0) bad(app, 'getElementById floor', jsIds.size + ' ការហៅអក្សរថេរ តែ floor = 0 ➜ ដាក់ floor ពិត');
    else if (jsIds.size < idFloor) bad(app, 'getElementById floor', jsIds.size + ' < ' + idFloor + ' ➜ ការស្រង់មិនឃើញការហៅ (វាស់មិនបាន ≠ ស្អាត)');

    // --- 2. data-act handlers in HTML and in generated HTML strings ---
    // ចាប់ពីកំណែ 2.13.0 គ្មាន attribute `on*=` ទៀតទេ (CSP `script-src` លែងមាន
    // `'unsafe-inline'`) — ការចាប់ព្រឹត្តិការណ៍ធ្វើតាម `data-act` + delegation។
    // ច្បាប់ដដែលនៅដដែល៖ អ្វីដែល HTML យោង ត្រូវតែមានពិតក្នុង JS។
    const src = html + '\n' + js;
    const acts = new Set([...src.matchAll(/data-act="([^"$]+)"/g)].map((m) => m[1]));
    // App React ៖ សកម្មភាពហៅតាម `onAct("x")` / `act("x")` ក្នុង JSX និងម៉ឺនុយ (...) ដែលគូរ `data-act={it.action}`
    // ពី view-model ➜ ការដេរីវេតែមួយ `actionUsages()` (រួមជាមួយ `csp-enforced-test`)។
    try {
        const reactActs = actionUsages(path.join(root, app), js);
        if (reactActs) reactActs.forEach((a) => acts.add(a));
    } catch (e) {
        bad(app, 'React action usages unreadable', e.message);
    }
    if (acts.size === 0) bad(app, 'no data-act handlers found', 'ការចាប់ព្រឹត្តិការណ៍បាត់ទាំងស្រុង?');
    const allowBlock = (/const ACTION_ALLOWLIST = \[([\s\S]*?)\];/.exec(js) || [])[1];
    if (allowBlock === undefined) bad(app, 'ACTION_ALLOWLIST missing', 'dispatcher គ្មានបញ្ជីអនុញ្ញាត');
    const allowed = new Set([...(allowBlock || '').matchAll(/"([^"]+)"/g)].map((m) => m[1]));
    for (const a of acts) {
        if (!globals.has(a)) bad(app, 'data-act with no such function', a);
        if (!allowed.has(a)) bad(app, 'data-act not in ACTION_ALLOWLIST', a);
    }
    for (const a of allowed) {
        if (!acts.has(a)) bad(app, 'ACTION_ALLOWLIST entry never used', a);
    }
    // គ្មាន handler ខាងក្នុងណាមួយត្រូវត្រឡប់មកវិញ — CSP នឹងបដិសេធវាស្ងាត់ៗ
    for (const m of src.matchAll(/\son(?:click|change|input|submit|keyup|keydown|keypress|load|error)\s*=\s*(["'])/g)) {
        bad(app, 'inline on*= handler is back (CSP will block it)', m[0].trim());
    }

    // --- 3. data-close targets ---
    for (const m of src.matchAll(/data-close="([^"]+)"/g)) {
        const fn = m[1];
        if (!globals.has(fn)) bad(app, 'data-close target missing', fn);
    }

    // --- 4. onValue(dbRefX) guarded ---
    let onValueChecked = 0;
    ast.forEach(program => walkWithParents(program, (n, parents) => {
        if (n.type !== 'CallExpression') return;
        const callee = n.callee;
        const isOnValue = (callee.type === 'MemberExpression' && callee.property.name === 'onValue');
        if (!isOnValue || !n.arguments.length) return;
        const a0 = n.arguments[0];
        if (a0.type !== 'Identifier' || !/^dbRef/.test(a0.name)) return;
        onValueChecked++;
        const guarded = onValueGuarded(n, parents);
        if (!guarded) {
            bad(app, 'unguarded onValue', a0.name + ' near offset ' + n.start);
        }
    }));
    const onValueFloor = ON_VALUE_FLOOR[app] || 1;
    if (onValueChecked < onValueFloor) bad(app, 'onValue(dbRef*) floor', onValueChecked + ' < ' + onValueFloor + ' ➜ ការស្រង់មិនឃើញ listener (វាស់មិនបាន ≠ ស្អាត)');
    console.log('  [' + app + '] getElementById ' + (ID_FLOOR[app] === 0 ? 'មិនពាក់ព័ន្ធ (React refs)' : jsIds.size) + ' · onValue(dbRef*) ' + onValueChecked);
}
console.log(issues === 0 ? '\n✅ wiring clean' : '\n❌ ' + issues + ' wiring issue(s)');
process.exit(issues === 0 ? 0 : 1);
