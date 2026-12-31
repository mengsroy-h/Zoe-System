// ⛔ ថ្នាក់កំហុស ៖ **checker ប្រាប់កន្លែងកំហុសខុស ឬប្រាប់ឯកសារដែលគ្មានក្នុង project**។
//
// ZoeW ជា React (`ZoeW/src/**`) តែ checker វាស់ទិដ្ឋភាពដែល build បង្កើត។ «FAIL … ZoeW/dist-audit/ZoeW/app.js បន្ទាត់ 8763» នាំអ្នកជួសជុលទៅ
// ឯកសារដែលមិនកែបាន។ `source-locator.js` + `audit-source-map.json` ប្តូរវាទៅ `ZoeW/src/<ឯកសារ>:<បន្ទាត់>` ➜ អ្នកយាមនេះវាស់ ៖
//   ១. ផែនទី ៖ រាល់បន្ទាត់នៃទិដ្ឋភាពចង្អុលទៅបន្ទាត់ប្រភពដែលមានឈ្មោះដដែលពិត
//   ២. ឥរិយាបថ ៖ checker ក្លែងដែលធ្លាក់ ឬបោះ error ក្នុង `vm` ➜ output ប្រាប់ឯកសារ:បន្ទាត់ត្រឹមត្រូវ · output បៃតងមិនប្រែ
//   ៣. អត្ថបទ ៖ គ្មាន tool ណាហៅឈ្មោះឯកសារ project ដែលមិនមាន (string · comment)
//   ៤. `run-all.sh` ៖ រាយកន្លែងកំហុសនៅចុង · annotation និង job summary របស់ GitHub · output ឯកជនមិនលេច
//   ៥. checker ស្កេនកូដពិត ១៨ ៖ កំហុសចាក់ចូលបន្ទាត់ដែលស្គាល់ ➜ output ប្រាប់បន្ទាត់នោះ មិនមែនលេខរបស់ទិដ្ឋភាព build
'use strict';
process.exitCode = 1;
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(process.env.CHECKERLOC_APP_DIR || path.join(__dirname, '../..'));
const REPO = ROOT.split(path.sep).join('/').split('/ZoeW/dist-audit/')[0];
const TOOLS = path.join(ROOT, 'tools/audit-tools');
const VIEWS = [path.join(ROOT, 'ZoeW'), path.join(ROOT, 'ZoeW/dist-audit/ZoeW')].find((dir) => fs.existsSync(path.join(dir, 'app.js'))) || path.join(ROOT, 'ZoeW');
const acorn = require(require.resolve('acorn', { paths: [path.join(REPO, 'ZoeW'), path.join(__dirname, '../../ZoeW'), __dirname] }));

let pass = 0, fail = 0;
function check(condition, label, detail) {
    if (condition) { pass++; console.log('  ok    ' + label); return true; }
    fail++;
    console.log('  FAIL  ' + label + (detail === undefined ? '' : '\n        ' + (Array.isArray(detail) ? detail.slice(0, 20).join('\n        ') : String(detail))));
}
const read = (file) => { try { return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); } catch (e) { return ''; } };
const words = (text) => text.match(/[A-Za-z_$][\w$-]{3,}/g) || [];

// ── ១. ផែនទីបន្ទាត់ ────────────────────────────────────────────────────────
console.log('=== checker-location ៖ សារកំហុសចង្អុលទៅឯកសារ និងបន្ទាត់ពិតក្នុង project ===');
let map = null;
try { map = JSON.parse(read(path.join(VIEWS, 'audit-source-map.json'))); } catch (e) {}
check(!!map, 'build វាស់ផលិតផែនទីបន្ទាត់ `audit-source-map.json`', 'រកមិនឃើញក្នុង ' + VIEWS + ' ➜ checker មិនអាចប្រាប់បន្ទាត់ក្នុង ZoeW/src');
const sources = new Map();
const sourceLines = (file) => {
    if (!sources.has(file)) sources.set(file, read(path.join(REPO, file)).split('\n'));
    return sources.get(file);
};
// ⛔ build ប្តូរតួ function ពីរក្នុង `core/modals.ts` (ប្រអប់ React ➜ promise) ➜ បន្ទាត់ជំនួសចង្អុលត្រឹមការប្រកាស
const REPLACED = { file: 'ZoeW/src/core/modals.ts', max: 10 };
// ពាក្យដែល JSX transform បង្កើតក្នុង `components.js` (មិនមានក្នុង `.tsx`)
const JSX_RUNTIME = /^(?:jsxs?|__PURE__|import|export|from|react|jsx-runtime|jsx-?|Fragment|children|className|void|null|true|false)$/;
const FLOOR = { 'app.js': 40000, 'sw.js': 300, 'style.css': 3000, 'components.js': 3000 };
if (map) {
    const missing = map.files.filter((file) => !fs.existsSync(path.join(REPO, file)));
    check(map.files.length >= 200 && !missing.length, 'រាល់ឯកសារក្នុងផែនទីមានពិតក្នុង project (' + map.files.length + ')', missing);
    for (const [view, floor] of Object.entries(FLOOR)) {
        const text = read(path.join(VIEWS, view)).split('\n');
        const covered = new Set();
        const wrong = [];
        let compared = 0, replaced = 0;
        for (const [from, id, lines] of map.views[view] || []) {
            lines.forEach((number, i) => {
                covered.add(from + i);
                const shown = text[from - 1 + i] || '';
                const names = words(shown.replace(/\\u\{?[0-9A-Fa-f]+\}?|\\x[0-9A-Fa-f]{2}/g, ' ')).filter((name) => view !== 'components.js' || !JSX_RUNTIME.test(name));
                if (!number && view === 'components.js') return;
                if (!number) { if (shown.trim()) wrong.push(view + ':' + (from + i) + ' គ្មានបន្ទាត់ប្រភព ៖ ' + shown.trim().slice(0, 80)); return; }
                compared++;
                const original = sourceLines(map.files[id])[number - 1] || '';
                if (!names.length || names.some((name) => original.includes(name)) || /\b__[A-Z_]+__\b/.test(original)) return;
                if (map.files[id] === REPLACED.file && ++replaced <= REPLACED.max) return;
                wrong.push(map.files[id] + ':' + number + ' ≠ ' + shown.trim().slice(0, 80));
            });
        }
        text.forEach((line, i) => { if (line.trim() && !/^\/\/ === src\//.test(line) && !covered.has(i + 1)) wrong.push(view + ':' + (i + 1) + ' ក្រៅផែនទី ៖ ' + line.trim().slice(0, 80)); });
        // ⛔ `components.js` ៖ JSX transform រួមធាតុបិទ និងធាតុបន្ទាប់ក្នុងបន្ទាត់តែមួយ ➜ អនុញ្ញាតត្រឹម ២% · ទិដ្ឋភាពផ្សេង ០
        const allowed = view === 'components.js' ? compared * 0.02 : 0;
        check(compared >= floor && wrong.length <= allowed, 'ទិដ្ឋភាព ' + view + ' ៖ រាល់បន្ទាត់ចង្អុលទៅបន្ទាត់ប្រភពត្រឹមត្រូវ (' + compared + ' ≥ ' + floor + ')', wrong.length ? [wrong.length + ' បន្ទាត់ខុស', ...wrong] : compared);
    }
    for (const table of ['names', 'nested', 'ids']) {
        const wrong = [];
        let total = 0;
        for (const [name, places] of Object.entries(map[table] || {})) for (const [id, line] of places) {
            total++;
            if (!(sourceLines(map.files[id])[line - 1] || '').includes(name)) wrong.push(name + ' ➜ ' + map.files[id] + ':' + line);
        }
        check(total >= 150 && !wrong.length, ({ ids: 'id ក្នុង JSX', nested: 'function ក្នុង function' }[table] || 'function និងថេរ') + ' ៖ បន្ទាត់ប្រកាសត្រឹមត្រូវ (' + total + ')', wrong.length ? wrong : total);
    }
    // ⛔ ឈ្មោះដូចគ្នាច្រើនឯកសារ (`runRow` · `isCurrent`) ៖ គ្រប់កន្លែងត្រូវចុះបញ្ជី បើមិនដូច្នេះកន្លែងដំបូងត្រូវចោទជំនួសកន្លែងពិត
    const hidden = [];
    let functions = 0;
    map.files.filter((file) => /\.tsx?$/.test(file)).forEach((file) => sourceLines(file).forEach((line, i) => {
        const name = (/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([\w$]+)\s*[(<]/.exec(line) || [])[1];
        if (!name) return;
        functions++;
        const known = [map.names, map.nested || {}].flatMap((table) => (Object.prototype.hasOwnProperty.call(table, name) ? table[name] : []));
        if (!known.some(([id, at]) => map.files[id] === file && at === i + 1)) hidden.push(name + '() ' + file + ':' + (i + 1));
    }));
    check(functions >= 2000 && !hidden.length, 'គ្មាន function ណាត្រូវលាក់ដោយឈ្មោះដូចគ្នាក្នុងឯកសារផ្សេង (' + functions + ')', hidden);
}

// ── ២. ឥរិយាបថ ៖ checker ក្លែងដែលធ្លាក់ ───────────────────────────────────────────
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-location-')));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} });
const FAKE = path.join(TMP, 'ZoeW/dist-audit/measure-root');
const FAKE_TOOLS = path.join(FAKE, 'tools/audit-tools');
fs.mkdirSync(FAKE_TOOLS, { recursive: true });
fs.symlinkSync(VIEWS, path.join(FAKE, 'ZoeW'));
fs.symlinkSync(path.join(REPO, 'ZoeW/src'), path.join(TMP, 'ZoeW/src'));
fs.symlinkSync(path.join(REPO, 'docs'), path.join(TMP, 'docs'));
for (const name of ['firebase-database.rules.json', 'ZoeKeyGen']) fs.symlinkSync(path.join(REPO, name), path.join(TMP, name));
fs.mkdirSync(path.join(TMP, 'tools'), { recursive: true });
fs.symlinkSync(FAKE_TOOLS, path.join(TMP, 'tools/audit-tools'));
for (const name of ['zto-cookie-sync-windows', 'zto-import', 'firebase-backup', 'actions-runners']) fs.symlinkSync(path.join(REPO, 'tools', name), path.join(TMP, 'tools', name));
for (const base of [FAKE, TMP]) fs.symlinkSync(path.join(REPO, 'supabase'), path.join(base, 'supabase'));
fs.symlinkSync(path.join(REPO, 'ZoeKeyGen'), path.join(FAKE, 'ZoeKeyGen'));
for (const name of ['netlify', 'package.json', 'public', 'index.html']) fs.symlinkSync(path.join(REPO, 'ZoeW', name), path.join(TMP, 'ZoeW', name));
fs.symlinkSync(path.dirname(path.dirname(require.resolve('acorn', { paths: [path.join(REPO, 'ZoeW'), path.join(__dirname, '../../ZoeW'), __dirname] }))).replace(/\/acorn$/, ''), path.join(TMP, 'ZoeW/node_modules'));
for (const name of ['source-locator.js', 'react-view.js', 'runall-exit-guard.cjs', 'missing-name-guard.cjs', 'app-sandbox.cjs', 'runall-report.cjs']) if (fs.existsSync(path.join(TOOLS, name))) fs.copyFileSync(path.join(TOOLS, name), path.join(FAKE_TOOLS, name));
function runFixture(name, source, env, preload = ['--require', path.join(FAKE_TOOLS, 'runall-exit-guard.cjs')]) {
    const file = path.join(FAKE_TOOLS, name);
    fs.writeFileSync(file, source);
    const clean = Object.assign({}, process.env, { ZOE_RUNALL_EXIT_GUARD: '1' }, env || {});
    delete clean.CHECKERLOC_APP_DIR;
    const r = cp.spawnSync(process.execPath, [...preload, file], { cwd: FAKE, env: clean, encoding: 'utf8', timeout: 60000 });
    return { status: r.status, out: String(r.stdout || '') + String(r.stderr || '') };
}
const lineOf = (file, text) => file + ':' + (fs.readFileSync(path.join(REPO, file), 'utf8').split('\n').findIndex((row) => row.includes(text)) + 1);
/** កន្លែងប្រកាស function រកដោយអានប្រភពផ្ទាល់ (មិនប្រើផែនទី) */
function declared(name) {
    const pattern = new RegExp('^\\s*(?:export\\s+)?(?:async\\s+)?function\\s+' + name.replace(/\$/g, '\\$') + '\\s*[(<]');
    const found = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(path.join(REPO, dir), { withFileTypes: true })) {
            const rel = dir + '/' + entry.name;
            if (entry.isDirectory()) walk(rel);
            else if (/\.tsx?$/.test(entry.name)) sourceLines(rel).forEach((line, i) => { if (pattern.test(line)) found.push(rel + ':' + (i + 1)); });
        }
    })('ZoeW/src');
    return found;
}
const SAMPLES = ['removeSingleBarcode', 'claimAndCleanupItem', 'executeRestoreItem', 'toggleCloseStatus', 'deleteSingleItem', 'initFirebase'];
for (const name of SAMPLES) {
    const places = declared(name);
    const r = runFixture('fx-named-test.js', [
        "'use strict';",
        'function check(ok, label) { console.log((ok ? \'  ok    \' : \'  FAIL  \') + label); }',
        "check(true, 'ករណីបៃតង');",
        'check(false, ' + JSON.stringify(name + '() ឆ្លើយខុស') + ');',
        'process.exitCode = 1;'
    ].join('\n'));
    check(places.length === 1 && r.out.includes('📍 កូដ   ៖ ' + places[0] + ' ' + name + '()') && r.out.includes('📍 តេស្ត ៖ tools/audit-tools/fx-named-test.js:4'),
        'FAIL ដែលនិយាយពី ' + name + '() ➜ កូដ ' + (places[0] || '?') + ' និងបន្ទាត់ការអះអាង', r.out.trim().slice(0, 600));
}
for (const name of SAMPLES.slice(0, 4)) {
    const file = (declared(name)[0] || ':').split(':')[0];
    const r = runFixture('fx-thrown-test.js', [
        "'use strict';",
        "const fs = require('fs'), path = require('path'), vm = require('vm');",
        "const source = fs.readFileSync(path.join(__dirname, '../../ZoeW/app.js'), 'utf8');",
        'const at = source.search(/^ *(?:async )?function ' + name + '\\(/m);',
        "const code = source.slice(at, source.slice(at).search(/^ {0,4}\\}$/m) + at + 5).trim();",
        'const context = vm.createContext({});',
        "vm.runInContext('// បន្ទាត់បន្ថែម\\n\\n' + code, context);",
        'vm.runInContext(' + JSON.stringify(name + '({}, {}, {})') + ', context);'
    ].join('\n'));
    const place = /📍 កន្លែងបោះកំហុស ៖ (\S+):(\d+)/.exec(r.out);
    // ⛔ អានបន្ទាត់ពីលេខក្នុង stack មិនមែនពីបន្ទាត់ដែល Node បោះពុម្ព ៖ ពេល inspector ភ្ជាប់ (`missing-name-guard.cjs`) Node មិនបោះពុម្ពវា
    const view = read(path.join(VIEWS, 'app.js')), at = view.search(new RegExp('^ *(?:async )?function ' + name + '\\(', 'm'));
    const script = ['', ''].concat(view.slice(at).split('\n'));
    const shown = script[Number((/\(evalmachine\.<anonymous>:(\d+):/.exec(r.out) || [])[1]) - 1] || '';
    const original = place ? sourceLines(place[1])[Number(place[2]) - 1] || '' : '';
    check(r.status !== 0 && !!place && place[1] === file && words(shown).length > 0 && words(shown).every((word) => original.includes(word)),
        'error ដែលបោះក្នុង vm ពី ' + name + '() ➜ បន្ទាត់ប្រភពពិតដែលបោះ' + (place ? ' (' + place[1] + ':' + place[2] + ')' : ''), r.out.trim().slice(0, 700));
}
{
    const [segment] = map ? (map.views['app.js'] || []).filter((s) => map.files[s[1]] === 'ZoeW/src/features/barcode-ops.ts') : [];
    const offset = segment ? segment[2].findIndex((line, i) => i > 50 && line) : -1;
    const number = segment ? segment[0] + offset : 1;
    const exact = segment ? 'ZoeW/src/features/barcode-ops.ts:' + segment[2][offset] : 'គ្មាន';
    const legacy = 'ZoeW/' + 'app.js';
    const r = runFixture('fx-line-test.js', "console.log('  FAIL  claimAndCleanupItem() ខុស');\nconsole.log('        " + legacy + ':' + number + "  លម្អិត');\nconsole.log('  ok    " + legacy + " ត្រឹមត្រូវ');\nprocess.exitCode = 1;\n");
    check(r.out.includes(exact + '  លម្អិត'), 'លេខបន្ទាត់របស់ទិដ្ឋភាពក្នុងសារ ➜ ' + exact, r.out.trim());
    check(!/📍 កូដ/.test(r.out) && /📍 តេស្ត/.test(r.out), 'checker ប្រាប់ឯកសារ:បន្ទាត់រួច ➜ មិនបន្ថែមការទាយពីឈ្មោះ function', r.out.trim());
    check(r.out.includes('ok    ZoeW/src/** ត្រឹមត្រូវ') && !r.out.includes(legacy), 'ឈ្មោះទិដ្ឋភាពដែលគ្មានក្នុង project ត្រូវជំនួសដោយប្រភពពិត', r.out.trim());
    const document = runFixture('fx-document-test.js', "console.log('  FAIL  docs/HISTORY.md ខ្វះជួរ');\nprocess.exitCode = 1;\n");
    check(document.out.includes('📍 ឯកសារ ៖ docs/HISTORY.md') && !/📍 កូដ/.test(document.out), 'សារដែលនិយាយពីឯកសារ project ➜ ចង្អុលឯកសារនោះ មិនទាយ function', document.out.trim());
    const component = runFixture('fx-document-test.js', "console.log('  FAIL  ខ្វះ glob');\nconsole.log('  FAIL  ZoeW/src/app/components/NotifyDrawer.tsx ក្រៅ glob · core/sessionStore.ts');\nprocess.exitCode = 1;\n");
    check(component.out.includes('📍 ឯកសារ ៖ ZoeW/src/app/components/NotifyDrawer.tsx') && !/📍 កូដ/.test(component.out), 'ឈ្មោះឯកសារក្នុងសារ មិនមែន function ឈ្មោះដូចឯកសារ', component.out.trim());
    const guessed = runFixture('fx-guess-test.js', "const wanted = ['removeSingleBarcode'];\nconst found = wanted.length > 1;\nconsole.log((found ? '  ok    ' : '  FAIL  ') + 'លទ្ធផលមិនត្រូវ');\nprocess.exitCode = 1;\n");
    check(!/📍 កូដ +៖/.test(guessed.out) && /📍 តេស្ត/.test(guessed.out), 'សារដែលមិនប្រាប់ឈ្មោះ ➜ មិនប្រកាសការទាយជា «កូដ» ប្រាកដ', guessed.out.trim());
    const green = "console.log('  ok    ១ 📍 ទីតាំង');\nconsole.log({ a: 1 });\nconsole.log('❌ ធ្លាក់ (2)');\nconsole.log('សរុប 1 ok, 0 FAIL');\nprocess.exitCode = 0;\n";
    const on = runFixture('fx-green-test.js', green), off = runFixture('fx-green-test.js', green, { ZOE_SOURCE_LOCATOR: '0' });
    check(on.status === 0 && on.out === off.out, 'output បៃតង និងបន្ទាត់សង្ខេប នៅដដែលបេះបិទ', on.out);
}
{
    // ផ្លូវដែលរត់ដោយដៃ ៖ គ្មាន exit guard មានតែ `react-view.js` (ផ្លូវ run-all ត្រូវវាស់ដោយ fixture ខាងលើទាំងអស់)
    const [place] = declared('removeSingleBarcode');
    const source = "console.log('  FAIL  removeSingleBarcode() ខុស');\nprocess.exitCode = 1;\n";
    const byHand = runFixture('fx-hand-test.js', "require('./react-view.js');\n" + source, {}, []);
    const without = runFixture('fx-hand-test.js', source, {}, []);
    check(byHand.out.includes('📍 កូដ   ៖ ' + place + ' removeSingleBarcode()') && !without.out.includes('📍'), 'checker ដែលរត់ដោយដៃ (តាម react-view.js គ្មាន run-all) ក៏ប្រាប់កន្លែងពិត', byHand.out.trim().slice(0, 600));
}
{
    // App ត្រូវ ៖ function ឈ្មោះដូចគ្នាក្នុង ZoeW និង ZoeKeyGen ➜ កន្លែងមកពី App ដែល checker បើកវាស់ មិនមែន ZoeW ជានិច្ច
    const keygen = sourceLines('ZoeKeyGen/app.js');
    const inKeygen = (name) => 'ZoeKeyGen/app.js:' + (keygen.findIndex((line) => new RegExp('^\\s*(?:async\\s+)?function\\s+' + name + '\\(').test(line)) + 1) + ' ' + name + '()';
    const inZoeW = declared('withTimeout')[0] + ' withTimeout()';
    const open = (app) => "require('fs').readFileSync(require('path').join(__dirname, '../../" + app + "/app.js'), 'utf8');\n";
    const failing = (label) => "console.log('  FAIL  " + label + "');\nprocess.exitCode = 1;\n";
    const code = (r) => (/📍 កូដ.*/.exec(r.out) || ['គ្មានបន្ទាត់កូដ'])[0];
    const only = code(runFixture('fx-keygen-test.js', open('ZoeKeyGen') + "const peer = 'ZoeW/netlify/functions/push.mjs';\n" + failing('withTimeout() ខុស')));
    check(only.includes(inKeygen('withTimeout')) && !only.includes('ZoeW/src'), 'checker របស់ ZoeKeyGen ➜ កន្លែងក្នុង ZoeKeyGen មិនមែន function ឈ្មោះដូចគ្នាក្នុង ZoeW', only);
    const peer = code(runFixture('fx-keygen-test.js', open('ZoeKeyGen') + failing('refreshNoticeList() មិនស៊ីនឹង ZoeW')));
    check(peer.startsWith('📍 កូដ   ៖ ' + inKeygen('refreshNoticeList')), 'checker របស់ ZoeKeyGen ដែលសារនិយាយដល់ ZoeW ជាគូប្រៀប ➜ នៅចង្អុល ZoeKeyGen', peer);
    const both = code(runFixture('fx-dual-test.js', open('ZoeW') + open('ZoeKeyGen') + failing('withTimeout() ខុស')));
    check(both.includes(inKeygen('withTimeout')) && both.includes(inZoeW), 'checker វាស់ App ទាំង ២ ហើយសារមិនប្រាប់ App ➜ បង្ហាញទាំង ២ កន្លែង', both);
    const chosen = code(runFixture('fx-dual-test.js', open('ZoeW') + open('ZoeKeyGen') + failing('ZoeW ៖ withTimeout() ខុស')));
    check(chosen.includes(inZoeW) && !chosen.includes('ZoeKeyGen/'), 'checker វាស់ App ទាំង ២ ហើយសារប្រាប់ App ➜ តែ App នោះ', chosen);
    const word = code(runFixture('fx-word-test.js', open('ZoeW') + failing('ចម្លើយខ្វះវាល `rows`')));
    check(!word.startsWith('📍 កូដ   ៖'), 'ពាក្យធម្មតាក្នុងសារ (`rows`) ដែលត្រូវនឹងឈ្មោះអថេរ ➜ មិនប្រកាសជា «កូដ» ប្រាកដ', word);
    const hyphen = code(runFixture('fx-word-test.js', open('ZoeW') + failing('គ្មាន `font-size` ថេរ')));
    check(!hyphen.startsWith('📍 កូដ   ៖'), 'ផ្នែកនៃពាក្យមានសហសញ្ញា (`font-size`) មិនមែន function `font()`', hyphen);
    // ឈ្មោះទិដ្ឋភាពទទេ + លេខបន្ទាត់ ក្នុងបន្ទាត់លម្អិត ➜ App មកពីសារ FAIL ខាងលើ
    const [from, id, lines] = map ? map.views['style.css'].find((s) => s[2].length > 60) : [1, 0, []];
    const detail = (label) => runFixture('fx-dual-test.js', open('ZoeW') + open('ZoeKeyGen') + "console.log('  FAIL  " + label + " ខុស');\nconsole.log('        style' + '.css:" + (from + 50) + ": x');\nprocess.exitCode = 1;\n").out;
    const styled = map ? map.files[id] + ':' + lines[50] + ': x' : 'គ្មាន';
    check(detail('ZoeW ៖').includes('        ' + styled) && detail('ZoeKeyGen ៖').includes('        ZoeKeyGen/style.css:' + (from + 50) + ': x'), 'លេខបន្ទាត់ទិដ្ឋភាពគ្មានឈ្មោះ App ➜ បន្ទាត់ពិតតាម App ក្នុងសារ', detail('ZoeW ៖'));
    // error ក្នុង `vm` ៖ កូដ ZoeKeyGen មាន ១ ពាន់បន្ទាត់ដូច ZoeW បេះបិទ ➜ App មកពីកូដដែលរត់ មិនមែន ZoeW ជានិច្ច
    const slice = (app, name) => "(() => { const s = require('fs').readFileSync(require('path').join(__dirname, '../../" + app + "/app.js'), 'utf8'); const i = s.search(/^ *(?:async )?function " + name + "\\(/m); return s.slice(i, i + s.slice(i).search(/^\\}$/m) + 1); })()";
    const runs = (parts, end) => "const vm = require('vm');\nconst context = vm.createContext({});\nvm.runInContext([" + parts.join(', ') + "].join('\\n'), context);\n" + end;
    const fatal = "vm.runInContext('matchingBraceIndex(1, Symbol())', context);\n";
    const threw = (r) => (/📍 កន្លែងបោះកំហុស ៖ (.*)/.exec(r.out) || ['', 'គ្មានបន្ទាត់កន្លែង'])[1];
    const same = (file) => file + ':' + (sourceLines(file).findIndex((line, i, all) => /Math\.floor\(Number\(start\)\)/.test(line) && /function matchingBraceIndex\(/.test(all[i - 2])) + 1);
    const inA = same('ZoeW/src/features/config.ts'), inK = same('ZoeKeyGen/app.js');
    const single = runFixture('fx-keygen-test.js', runs([slice('ZoeKeyGen', 'matchingBraceIndex')], fatal));
    check(threw(single) === inK && !/📍[^\n]*ZoeW\/src/.test(single.out), 'error ក្នុង vm ពីកូដ ZoeKeyGen ➜ ' + inK + ' មិនមែនបន្ទាត់ដូចគ្នាក្នុង ZoeW', single.out.trim().slice(-700));
    const weighed = runFixture('fx-dual-test.js', open('ZoeW') + runs([slice('ZoeKeyGen', 'matchingBraceIndex'), slice('ZoeKeyGen', 'refreshNoticeList')], fatal));
    check(threw(weighed) === inK && !/📍[^\n]*ZoeW\/src/.test(weighed.out), 'checker វាស់ App ទាំង ២ ➜ App ដែលកូដ vm ដូចជាង (ទាំងកន្លែងបោះ ទាំង «កូដ»)', weighed.out.trim().slice(0, 700));
    const twin = threw(runFixture('fx-dual-test.js', open('ZoeW') + runs([slice('ZoeKeyGen', 'matchingBraceIndex')], fatal)));
    check(twin.includes(inA) && twin.includes(inK), 'កូដ vm ដូចគ្នាបេះបិទក្នុង App ទាំង ២ ➜ បង្ហាញទាំង ២ កន្លែង', twin);
    const caught = runFixture('fx-dual-test.js', open('ZoeW') + runs([slice('ZoeKeyGen', 'matchingBraceIndex')], "try { " + fatal.trim() + " } catch (e) { console.log('  FAIL  ZoeKeyGen ៖ ' + e.stack); }\nprocess.exitCode = 1;\n")).out;
    check(caught.includes('(' + inK + ')') && !caught.includes('ZoeW/src'), 'stack ក្នុងសារដែលប្រាប់ App ➜ App នោះ (ផ្លូវពេញរបស់ checker មិនមែនឈ្មោះ App)', caught.trim().slice(0, 700));
    // `main().catch((e) => console.error(e))` ៖ error ជា object មិនមែនអត្ថបទ ➜ stack ត្រូវប្រាប់ប្រភពពិតដែរ (រួមទាំង `cause` · តួអក្សរ `%`)
    const printed = (end) => runFixture('fx-keygen-test.js', runs([slice('ZoeKeyGen', 'matchingBraceIndex')], '(async () => { ' + fatal.trim() + ' })().catch((e) => { ' + end + ' process.exitCode = 1; });\n')).out;
    const forms = ['console.error(e);', "console.error('FAIL ', e);", "console.log(e, '100%d');", "console.error(new Error('ក្រៅ %s', { cause: e }));"].map((end) => [end, printed(end)])
        .filter(([, out]) => !out.includes('(' + inK + ')') || /evalmachine\.<anonymous>:(?!1:1\b)/.test(out));
    check(!forms.length, 'error ដែល checker បោះពុម្ពជា object ➜ stack ប្រាប់ ' + inK, forms.map(([end, out]) => end + ' ➜ ' + out.trim().slice(0, 260)));
    check(printed("console.log(e, '100%d');").includes(' 100%d\n'), 'អត្ថបទក្រោយ error object មិនត្រូវបកស្រាយជាទម្រង់ `%`');
    const entry = fs.existsSync(path.join(FAKE_TOOLS, 'runall-report.cjs')) && require(path.join(FAKE_TOOLS, 'runall-report.cjs')).failuresOf(REPO, printed('console.error(e);'))[0];
    check(!!entry && entry.code.some((place) => place.file + ':' + place.line === inK), 'បញ្ជីកន្លែងកំហុសចុងការរត់យកបន្ទាត់ App ពី error object', JSON.stringify(entry));
    const plain = "const e = Object.assign(new Error('ធម្មតា'), { code: 7 });\nconsole.log(e, 'ក');\nconsole.error({ e });\n";
    check(runFixture('fx-plain-test.js', plain).out === runFixture('fx-plain-test.js', plain, { ZOE_SOURCE_LOCATOR: '0' }).out, 'error object ដែលគ្មានកូដ App ➜ output នៅដដែលបេះបិទ');
    // ឈ្មោះឯកសារខុសនៅបន្ទាត់លម្អិត (console.log ដាច់) ➜ ឯកសារនោះ មិនមែនការទាយ · កន្លែងប្រាកដពីសារមិនត្រូវជំនួស
    const detailOf = (message, detail) => (/📍 (?!តេស្ត)[^\n]*/.exec(runFixture('fx-detail-test.js', open('ZoeW') + "console.log('  FAIL  " + message + "');\nconsole.log('         " + detail + "');\nprocess.exitCode = 1;\n").out) || ['គ្មាន'])[0];
    const details = [detailOf('checker 1 ខុស', 'source-locator.js'), detailOf('ចំនួនខុស', 'docs/HISTORY.md រាយ 9'), detailOf('toggleCloseStatus() ខុស', 'docs/HISTORY.md រាយ 9'), detailOf('ZoeW/src/core/clock.ts:5 ខុស', 'docs/HISTORY.md រាយ 9')];
    check(details[0] === '📍 ឯកសារ ៖ tools/audit-tools/source-locator.js' && details[1] === '📍 ឯកសារ ៖ docs/HISTORY.md' && details[2].startsWith('📍 កូដ   ៖ ZoeW/src/features/entry-ops.ts:') && details[3] === 'គ្មាន',
        'បន្ទាត់លម្អិតប្រាប់ឈ្មោះឯកសារ ➜ 📍 ឯកសារនោះ', JSON.stringify(details));
    // ផ្លូវឯកសារ ឬប្រយោគក្នុងបន្ទាត់លម្អិត មិនមែនស្លាកនៃការអះអាងផ្សេង ➜ បន្ទាត់តេស្តនៅត្រង់ការអះអាងដែលធ្លាក់
    const quotedSource = open('ZoeW') + "const bad = (label, detail) => console.log('  FAIL  ' + label + '\\n         ' + detail);\nbad('App ' + 'អានបាន', process.env.FX_DETAIL);\nconst later = () => moduleRuntime([{ path: 'src/core/clock.ts', expose: ['captureClockOperation'] }], 'រកមិនឃើញឯកសារនេះទេ');\nprocess.exitCode = 1;\n";
    const quoted = runFixture('fx-quoted-test.js', quotedSource, { FX_DETAIL: 'missing module src/core/clock.ts ៖ រកមិនឃើញឯកសារនេះទេ' });
    const asserted = quotedSource.split('\n').findIndex((line) => line.startsWith("bad('App ")) + 1;
    check(quoted.out.includes('📍 តេស្ត ៖ tools/audit-tools/fx-quoted-test.js:' + asserted + '\n') && !/📍 កូដ   ៖[^\n]*captureClockOperation/.test(quoted.out),
        'ផ្លូវឯកសារ ឬប្រយោគក្នុងបន្ទាត់លម្អិត មិនត្រូវយល់ជាស្លាកនៃការអះអាងផ្សេង', quoted.out.trim().slice(0, 400));
    // សារប្រាប់ឯកសារដោយផ្ទាល់ ➜ ឯកសារនោះ មិនមែន function ដែលការអះអាងហៅ
    const spoken = runFixture('fx-spoken-test.js', open('ZoeW') + "const say = (label, run) => { try { run(); } catch (e) { console.log('  FAIL  ' + label + ' (គាំង)  ➜ ' + e.message); } };\nconst api = { historyPatchErrorIsDisconnect() { throw new Error(process.env.FX_DETAIL); } };\nsay('ការចាត់ថ្នាក់កំហុស', () => api.historyPatchErrorIsDisconnect());\nprocess.exitCode = 1;\n", { FX_DETAIL: 'missing module src/domain/scan-protocol.ts' }).out;
    const below = runFixture('fx-spoken-test.js', open('ZoeW') + "const say = (label, run) => { console.log('  FAIL  ' + label); console.log('         ' + process.env.FX_DETAIL); };\nsay('ការចាត់ថ្នាក់កំហុស', () => historyPatchErrorIsDisconnect());\nprocess.exitCode = 1;\n", { FX_DETAIL: 'missing module src/domain/scan-protocol.ts' }).out;
    check(below.includes('📍 ឯកសារ ៖ ZoeW/src/domain/scan-protocol.ts\n') && !/📍 កូដ/.test(below), 'បន្ទាត់លម្អិតប្រាប់ឈ្មោះឯកសារ ➜ ឯកសារនោះឈ្នះការទាយពីតួការអះអាងដែរ', below.trim().slice(0, 300));
    check(spoken.includes('📍 ឯកសារ ៖ ZoeW/src/domain/scan-protocol.ts\n') && !/📍 កូដ/.test(spoken), 'សារប្រាប់ឈ្មោះឯកសារ ➜ ឯកសារនោះឈ្នះការទាយពីតួការអះអាង', spoken.trim().slice(0, 300));
    // server បដិសេធការសរសេរ ➜ បន្ទាត់ node ក្នុង rules ពិត · checker ដែលមិនបើក rules មិនចោទ rules
    const RULES = 'firebase-database.rules.json', KEY_RULES = 'ZoeKeyGen/' + RULES;
    const nodeLine = (file, node) => file + ':' + (read(path.join(REPO, file)).split('\n').findIndex((line) => line.startsWith('    "' + node + '": {')) + 1);
    const denied = (rules, message, detail) => (/📍 (?!តេស្ត)[^\n]*/.exec(runFixture('fx-rules-test.js', open('ZoeW') + (rules ? "const RULES = require('path').join(process.cwd(), '" + rules + "');\n" : '')
        + "const used = ['removeSingleBarcode', 'claimAndCleanupItem'];\nconst bad = (label, detail) => { console.log('  FAIL  ' + label); if (detail) console.log('        ' + detail); };\nbad(process.env.FX_A, process.env.FX_B);\nprocess.exitCode = 1;\n", { FX_A: message, FX_B: detail || '' }).out) || ['គ្មាន'])[0];
    const revenue = nodeLine(RULES, 'zoew_daily_revenue_cod_dod'), seats = nodeLine(KEY_RULES, 'license_seats');
    const [byDetail, byMessage, byCode, unnamed, plainRules, noRules, allowed, keyRules, crowded] = [denied(RULES, 'ដក ➜ rules ទទួល', 'បដិសេធនៅ zoew_daily_revenue_cod_dod/2026-08-26'),
        denied(RULES, 'សរសេរ zoew_daily_revenue_cod_dod/2026-08-26 ➜ status=401'), denied(RULES, 'removeSingleBarcode() ➜ rules ទទួល', 'បដិសេធនៅ zoew_daily_revenue_cod_dod/2026-08-26'),
        denied(RULES, 'ការសរសេរធម្មតា — status=401 {'), denied(RULES, 'ចំនួនខុស'), denied('', 'សរសេរ zoew_daily_revenue_cod_dod/x ➜ status=401'), denied(RULES, 'តម្លៃនៅ zoew_daily_revenue_cod_dod ខុស'), denied(KEY_RULES, 'សរសេរ license_seats/k ➜ PERMISSION_DENIED'),
        denied(RULES, 'removeSingleBarcode() · claimAndCleanupItem() · toggleCloseStatus() ➜ rules ទទួល', 'បដិសេធនៅ zoew_daily_revenue_cod_dod/2026-08-26')];
    check(!/:0$/.test(revenue + seats) && byDetail.includes(' ៖ ' + revenue) && byMessage.includes(' ៖ ' + revenue) && byCode.startsWith('📍 កូដ   ៖ ' + declared('removeSingleBarcode')[0]) && byCode.endsWith(' · ' + revenue)
        && unnamed.startsWith('📍 កូដដែល checker វាស់ ៖ ' + RULES) && plainRules.startsWith('📍 កូដដែល checker វាស់ ៖ ' + RULES + ' · ') && !noRules.includes('rules.json') && !allowed.includes(revenue) && keyRules.includes(' ៖ ' + seats) && crowded.split(' · ').length === 3 && crowded.endsWith(' · ' + revenue),
        'server បដិសេធការសរសេរ ➜ បន្ទាត់ node ក្នុង firebase-database.rules.json ពិត', JSON.stringify([byDetail, byMessage, byCode, unnamed, plainRules, noRules, allowed, keyRules, crowded], null, 1));
    const headed = runFixture('fx-headed-test.js', open('ZoeW') + "console.log('  FAIL  toggleCloseStatus() ខុស');\nconsole.log('        លម្អិត');\nconsole.log('\\n── ២. ផ្នែកថ្មី ──');\nprocess.exitCode = 1;\n").out;
    check(headed.indexOf('📍 កូដ') > headed.indexOf('លម្អិត') && headed.indexOf('📍 កូដ') < headed.indexOf('── ២'), 'ចំណងជើងផ្នែកថ្មី ➜ 📍 នៅក្រោមសារ FAIL របស់វា មិនមែនក្រោមចំណងជើង', headed.trim());
    // checker បើកឯកសារតាមអថេរ (`path.join(TOOL_DIR, 'x.cmd')`) ➜ ឯកសារនោះ មិនមែន function ដែលគ្រាន់តែឈ្មោះដូចគ្នា
    const openedBy = (name, body, message) => (/📍 (?!តេស្ត)[^\n]*/.exec(runFixture(name, "const fs = require('fs'), path = require('path');\nconst ROOT = process.env.FX_APP_DIR ? path.resolve(process.env.FX_APP_DIR) : path.join(__dirname, '../..');\n" + body, { FX_M: message || 'តម្លៃខុស' }).out) || ['គ្មាន'])[0];
    const WINDOWS = "const TOOL_DIR = path.join(ROOT, 'tools', 'zto-cookie-sync-windows');\nconst RUN_PATH = path.join(TOOL_DIR, 'sync-zto-cookie.cmd'), SETUP_PATH = path.join(TOOL_DIR, 'setup.cmd');\nconst load = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; } };\nconst runText = load(RUN_PATH);\nlet setupText = '';\ntry { setupText = load(SETUP_PATH); } catch (e) {}\nconst used = ['toggleCloseStatus'];\n"
        + "const check = (label, ok) => { if (!ok) console.log('  FAIL  ' + label); };\n";
    const SHEET = "const root = path.join(ROOT, 'tools/zto-import');\nconst code = [path.join(root, 'Code.gs'), path.join(root, 'Code.gs'), path.join(root, 'Watch.gs')];\nconst names = ['parseSheetRows', path.join(ROOT, 'ZoeW', 'src', 'features', 'sheet-import.ts')];\nconsole.log('  FAIL  ' + process.env.FX_M);\n";
    const opened = [openedBy('fx-open-test.js', WINDOWS + "check(process.env.FX_M, false);\n", 'ឃើញ sync-zto-cookie.cmd ជា ASCII'), openedBy('fx-open-test.js', WINDOWS + "check(process.env.FX_M, runText.length < 0);\n"),
        openedBy('fx-sheet-test.js', SHEET), openedBy('repository-contract-test.js', "const scenario = (label, run) => { try { run(); } catch (e) { console.log('  FAIL  ' + label); } };\nscenario('ផ្សេង', () => path.join(ROOT, 'tools/zto-import/Watch.gs'));\nscenario('គំរូ config', () => { const file = 'tools/firebase-backup/config.example.json'; throw new Error('ខុស'); });\n"),
        openedBy('fx-open-test.js', WINDOWS + "check(process.env.FX_M, setupText.length < 0);\n"),
        openedBy('fx-backup-test.js', "const backup = path.join(ROOT, 'tools/firebase-backup/backup.js'), appDir = path.join(ROOT, 'ZoeW');\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'run ខូច ➜ nowMs is not a function'),
        // អថេរឈ្មោះដូចគ្នាក្នុង scope ផ្សេង · ឈ្មោះក្នុងអត្ថបទ ឬ property មិនមែនអថេរ
        openedBy('fx-open-test.js', WINDOWS + "function other() { const item = load(SETUP_PATH); return item; }\n{ const item = load(RUN_PATH), seen = { setupText: 1 };\ncheck(process.env.FX_M + ' setupText', item.length < 0 && seen.setupText); }\nother();\n"),
        // ផ្លូវក្រៅ project (ឯកសារបណ្ដោះអាសន្ន) មិនមែនកន្លែងកំហុស
        openedBy('fx-open-test.js', WINDOWS + "check(process.env.FX_M, runText.length < 0);\n", 'tsc ➜ ' + '../'.repeat(20) + path.relative('/', __filename) + ' error TS2307'),
        // mock ក្នុង helper របស់ checker (`{ getWithMetadata() {} }`) មិនមែនកូដដែលវាវាស់
        openedBy('zto-order-test.js', "const core = path.join(ROOT, 'ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs'), peer = 'zto-palm-store';\nfunction store() { return { getWithMetadata() {} }; }\nconst r = store();\nconsole.log('  FAIL  ' + process.env.FX_M, r.x);\n", 'B ឆ្លើយជា JSON (ZTO_TIMEOUT)')];
    const wanted = ['📍 ឯកសារ ៖ tools/zto-cookie-sync-windows/sync-zto-cookie.cmd', '📍 កូដដែល checker វាស់ ៖ tools/zto-cookie-sync-windows/sync-zto-cookie.cmd', '📍 កូដដែល checker វាស់ ៖ tools/zto-import/Code.gs · tools/zto-import/Watch.gs · ', '📍 កូដដែល checker វាស់ ៖ tools/firebase-backup/config.example.json',
        '📍 កូដដែល checker វាស់ ៖ tools/zto-cookie-sync-windows/setup.cmd', '📍 កូដដែល checker វាស់ ៖ tools/firebase-backup/backup.js',
        '📍 កូដដែល checker វាស់ ៖ tools/zto-cookie-sync-windows/sync-zto-cookie.cmd', '📍 កូដដែល checker វាស់ ៖ tools/zto-cookie-sync-windows/sync-zto-cookie.cmd', '📍 កូដដែល checker វាស់ ៖ ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs'];
    check(wanted.every((text, i) => ([1, 2, 4, 6, 7, 8].includes(i) ? opened[i].startsWith(text) && !(i === 6 && opened[i].includes('setup.cmd')) : opened[i] === text)), 'ឯកសារដែល checker បើកតាមអថេរ ➜ 📍 ឯកសារនោះ (.cmd · .gs · .json)', JSON.stringify(opened, null, 1));
    // Edge Function ៖ method ក្នុង object · ស្លាកក្នុងតារាង · helper របស់ checker · `package.json` ដែល checker បើក · stack ក្នុងបន្ទាត់លម្អិត
    const EDGE = "const SB = path.join(ROOT, 'supabase');\nconst pkg = path.join(SB, 'package.json');\nconst check = (label, ok, detail) => { if (!ok) console.log('  FAIL  ' + label + (detail ? '\\n        ' + JSON.stringify(detail) : '')); };\n"
        + "function setup() { return { createUser: () => ({}), handleRegister: () => ({ status: 200 }) }; }\nconst D = setup();\nfunction send(body) { return D.handleRegister(body); }\n";
    const CORE = lineOf('supabase/functions/_shared/account-core.ts', 'function handleRegister(') + ' handleRegister()';
    const edge = [
        ["check(process.env.FX_M, D.createUser('a@b') === null);\n", 'adapter ៖ GoTrue 500 ➜ unavailable', '📍 កូដ   ៖ ' + lineOf('supabase/functions/_shared/admin-deps.ts', 'async createUser(') + ' createUser()'],
        ["const made = D.createUser('a@b');\ncheck(process.env.FX_M, JSON.stringify(made) === JSON.stringify({ invite_code_hash: 1 }));\n", 'adapter ៖ body មាន metadata', '📍 កូដដែល checker វាស់ ៖ ' + lineOf('supabase/functions/_shared/admin-deps.ts', 'async createUser(') + ' createUser()'],
        ["for (const [name, body] of [['គ្មានកូដអញ្ជើញសោះ', {}]]) { const r = D.handleRegister(body); check(name, r.status === 400); }\n", 'x', '📍 កូដដែល checker វាស់ ៖ ' + CORE],
        ["const table = [\n['តារាង ៖ កូដខុសទម្រង់', {}]];\nconst found = [];\nfor (const [name, body] of table) { const r = D.handleRegister(body); found.push([name, r.status === 400]); }\n{\nfor (const [name, ok] of found) check(name, ok); }\n", 'x', '📍 កូដដែល checker វាស់ ៖ ' + CORE],
        ["const res = send({});\ncheck(process.env.FX_M, res.status === 413);\n", 'HTTP ៖ body ធំ ➜ 413', '📍 កូដដែល checker វាស់ ៖ ' + CORE],
        // helper ដែលប៉ះតែអថេរ App មិនជំនួសឯកសារដែល checker បើក · តារាងធំមិនមែនការហៅ · mock ដែលមានឈ្មោះដូច function មិនបិទឈ្មោះក្នុងការអះអាង
        ["function reset() { D.scanHistory = []; }\nreset();\ncheck(process.env.FX_M, false);\n", 'ទិន្នន័យសល់', '📍 កូដដែល checker វាស់ ៖ supabase/package.json'],
        ["const KNOWN = [\n['ធាតុលើកលែងដែលលែងត្រូវការ', 'reconcilePickupDeltaWithServer'], ['ផ្សេង', 'toggleCloseStatus']];\nconst hits = KNOWN.length;\nfor (const [name] of KNOWN) check(name, hits < 0);\n", 'x', '📍 កូដដែល checker វាស់ ៖ ZoeW/src/features/entry-ops.ts · supabase/package.json'],
        ["const context = { normalizeInviteCode: (x) => x };\ncheck(process.env.FX_M, /x/.test(String(context.y) + 'normalizeInviteCode('));\n", 'កូដអញ្ជើញ', '📍 កូដ   ៖ ' + lineOf('supabase/functions/_shared/invite-code.ts', 'function normalizeInviteCode(') + ' normalizeInviteCode()'],
        ["check(process.env.FX_M, pkg.length === 0);\n", 'កំណែ SDK ស្មើ package.json', '📍 ឯកសារ ៖ supabase/package.json'],
        ["check(process.env.FX_M, false, \"error: 'x'\\n stack: |-\\n  prepareActivation (file://\" + path.join(ROOT, 'supabase/scripts/registration-onboarding.mjs') + ':58:15)');\n", 'preflight ខុស', '📍 កូដ   ៖ supabase/scripts/registration-onboarding.mjs:58']
    ].map(([body, message, wantedPlace]) => [openedBy('supabase-functions-test.js', EDGE + body, message), wantedPlace]);
    check(edge.every(([got, wantedPlace]) => got === wantedPlace), 'Edge Function ៖ method · តារាង · helper · package.json · stack លម្អិត ➜ ឯកសារពិត', JSON.stringify(edge, null, 1));
    // ឈ្មោះឯកសារទទេ ៖ App ដែលសារនិយាយដល់ · ច្បាប់ចម្លងទាំង ២ App · ឯកសារតែមួយក្នុង project · tool ដែល checker សាក · ការអានទិដ្ឋភាព App មិនទាយពីឯកសារបន្ទាប់បន្សំ
    fs.writeFileSync(path.join(FAKE_TOOLS, 'fx-ledger-check.js'), '');
    const bareNames = [
        ['fx-shell-test.js', "for (const app of ['ZoeW', 'ZoeKeyGen']) path.join(ROOT, app, 'sw.js');\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'ZoeKeyGen ៖ navigation ទាញ index.html ពិត', '📍 ឯកសារ ៖ ZoeKeyGen/index.html'],
        ['fx-shell-test.js', "for (const [app, file] of [['ZoeW', 'ZoeW/public/license-verify.js'], ['ZoeKeyGen', 'ZoeKeyGen/license-verify.js']]) app + file;\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'កូដ license-verify.js ទាំងពីរដូចគ្នា', '📍 ឯកសារ ៖ ZoeW/public/license-verify.js · ZoeKeyGen/license-verify.js'],
        ['fx-shell-test.js', "console.log('  FAIL  ' + process.env.FX_M);\n", 'mutation «admin-deps.ts ៖ claim» ៖ anchor ត្រូវលេចម្តង', '📍 ឯកសារ ៖ supabase/functions/_shared/admin-deps.ts'],
        ['supabase-fx-test.js', "const area = 'supabase';\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'mutation «admin-deps.ts ៖ spent_invite_member គ្មានពិដាន» ៖ anchor ខ្វះ', '📍 កូដ   ៖ ' + lineOf('supabase/migrations/20261003091742_zoe_register_spent_invite.sql', 'function public.spent_invite_member(') + ' spent_invite_member() · supabase/functions/_shared/admin-deps.ts'],
        ['fx-shell-test.js', "const x = { errorText: 1 };\nconsole.log('  FAIL  ' + process.env.FX_M, x.errorText);\n", 'preview https://a--zoew.netlify.app / ZoeW/public/license-verify.js: {\"ok\":false}', '📍 ឯកសារ ៖ ZoeW/public/license-verify.js'],
        // ការទាយពី statement ខាងលើ ➜ ឯកសារកូដដែល checker បើកនៅតែត្រូវរាយ
        ['fx-proxy-test.js', "const core = path.join(ROOT, 'ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');\nconst urls = ['toggleCloseStatus'];\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'សមាជិកសកម្ម ➜ 200', '📍 កូដដែល checker វាស់ ៖ ' + lineOf('ZoeW/src/features/entry-ops.ts', 'function toggleCloseStatus(') + ' toggleCloseStatus() · ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs'],
        // helper របស់ checker បើកឯកសារ ➜ លទ្ធផលរបស់វានាំទៅឯកសារនោះ · ឯកសារគ្មានកន្ទុយ
        ['fx-helper-test.js', "const DIR = path.join(ROOT, 'tools/zto-cookie-sync-windows');\nconst files = [path.join(DIR, 'setup.cmd'), path.join(DIR, 'sync-zto-cookie.js')];\nconst CAPTURE = path.join(DIR, 'android-cdp-capture.js');\nfunction load() { return CAPTURE.length; }\nfunction run(port) { return load() + port; }\nconst check = (label, ok) => { if (!ok) console.log('  FAIL  ' + label); };\nconst result = run(3);\ncheck(process.env.FX_M, result < 0);\n", 'ADB បង្កើត forward មិនបាន', '📍 កូដដែល checker វាស់ ៖ tools/zto-cookie-sync-windows/android-cdp-capture.js · tools/zto-cookie-sync-windows/setup.cmd · tools/zto-cookie-sync-windows/sync-zto-cookie.js'],
        ['fx-image-test.js', "const image = path.join(ROOT, 'tools/actions-runners/Dockerfile');\nconst check = (label, ok) => { if (!ok) console.log('  FAIL  ' + label); };\ncheck(process.env.FX_M, image.length < 0);\n", 'runtime ក្នុង image', '📍 កូដដែល checker វាស់ ៖ tools/actions-runners/Dockerfile'],
        // អថេរដែលយោងខ្លួនឯង ៖ ការគណនាផ្លូវមិនព្យួរ
        ['fx-loop-test.js', "const part = () => 'a';\nlet out = part();\n" + "out = path.join(out, part(), out);\n".repeat(10) + "const cmd = path.join(ROOT, 'tools/zto-cookie-sync-windows/setup.cmd');\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'ផ្លូវវែង', '📍 កូដដែល checker វាស់ ៖ tools/zto-cookie-sync-windows/setup.cmd'],
        ['fx-ledger-test.js', "const cmd = path.join(ROOT, 'tools/zto-cookie-sync-windows/setup.cmd');\nconst tool = 'fx-ledger-check.js';\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'លុយខុស', '📍 កូដដែល checker វាស់ ៖ tools/audit-tools/fx-ledger-check.js · tools/zto-cookie-sync-windows/setup.cmd'],
        ['fx-scan-test.js', "const files = ['ZoeW/app.js', 'ZoeW/public/boot-flags.js', 'ZoeW/public/firebase-loader.js', 'ZoeW/public/error-reporting.js', 'ZoeW/public/license-verify.js'];\nconsole.log('  FAIL  ' + process.env.FX_M);\n", 'inventory មិនទទេ', 'គ្មាន']
    ].map(([name, body, message, wantedPlace]) => [openedBy(name, body, message), wantedPlace]);
    check(bareNames.every(([got, wantedPlace]) => got === wantedPlace), 'ឈ្មោះឯកសារទទេ និង tool ដែល checker សាក ➜ ឯកសារត្រឹមត្រូវ', JSON.stringify(bareNames, null, 1));
    // ឈ្មោះដូចគ្នាក្នុងឯកសារ ZoeW ច្រើន ➜ frame ដែលបោះ · ឈ្មោះតែមួយគត់ក្នុងសារ · ឯកសារដែល checker បើក សម្រេច មិនមែនឯកសារដំបូងតាមអក្ខរក្រម
    const [nativeRow, supabaseRow] = ['native-write-recovery.ts', 'supabase-write-recovery.ts'].map((name) => 'ZoeW/src/services/' + name)
        .map((file) => file + ':' + (sourceLines(file).findIndex((line) => /^\s*const holdRow = \(/.test(line)) + 1) + ' holdRow()');
    const nestedSlice = (param) => "(() => { const s = require('fs').readFileSync(require('path').join(__dirname, '../../ZoeW/app.js'), 'utf8'); const i = s.search(/^ *const holdRow = \\(" + param + "\\)/m); const pad = /^ */.exec(s.slice(i))[0]; return s.slice(i, i + s.slice(i).indexOf('\\n' + pad + '};') + pad.length + 3); })()";
    const inRow = (param) => code(runFixture('fx-row-test.js', runs([nestedSlice(param)], "for (const [, name] of vm.runInContext('holdRow.toString()', context).matchAll(/= (\\w+)\\(row/g)) context[name] = () => 1;\nvm.runInContext('holdRow(null, null)', context);\n")));
    const [first, second] = [inRow('row'), inRow('row, error')];
    // បន្ទាត់ដែលបោះហៅ function ផ្សេងដែរ ➜ វាឈរបន្ទាប់ពីកន្លែងពិត · កន្លែងឈ្មោះដូចគ្នានៃឯកសារផ្សេងមិនបង្ហាញ
    const onlyAt = (row, here, other) => row.split(' · ')[0] === '📍 កូដ   ៖ ' + here && !row.includes(other);
    check(onlyAt(first, nativeRow, supabaseRow) && onlyAt(second, supabaseRow, nativeRow), 'error ក្នុង function ដែលឈ្មោះដូចគ្នាក្នុងឯកសារ ២ ➜ ឯកសារដែលបោះពិត', [first, second]);
    const either = code(runFixture('fx-row-test.js', open('ZoeW') + failing('holdRow() ខុស')));
    check(either.includes(nativeRow) && either.includes(supabaseRow), 'សារប្រាប់តែឈ្មោះដែលមាន ២ កន្លែង ➜ បង្ហាញទាំង ២', either);
    const byPeer = code(runFixture('fx-row-test.js', open('ZoeW') + failing('recoverWrites() ➜ holdRow() ខុស')));
    const byFile = code(runFixture('fx-row-test.js', open('ZoeW') + "const file = 'src/services/supabase-write-recovery.ts';\n" + failing('holdRow() ខុស')));
    check([byPeer, byFile].every((row) => row.includes(supabaseRow) && !row.includes(nativeRow)), 'ឈ្មោះជិតខាងក្នុងសារ ឬឯកសារដែល checker បើក ➜ ជ្រើសតែកន្លែងត្រូវ', [byPeer, byFile]);
    const many = code(runFixture('fx-row-test.js', open('ZoeW') + failing('isCurrent() ខុស')));
    check(!many.startsWith('📍 កូដ   ៖'), 'ឈ្មោះដែលមានកន្លែងច្រើនពេក ➜ មិនចោទកន្លែងណាមួយជា «កូដ» ប្រាកដ', many);
    const lib = code(runFixture('fx-lib-test.js', "const target = '../../ZoeW/netlify/lib/push-core.mjs';\n" + failing('settleWithin() ខុស')));
    check(/^📍 កូដ   ៖ ZoeW\/netlify\/lib\/push-core\.mjs:\d+ settleWithin\(\)$/.test(lib), 'function របស់ Netlify ដែលឈ្មោះដូចគ្នា ➜ ឯកសារដែល checker បើកវាស់', lib);
    // វាក្យសម្ព័ន្ធខូច ៖ acorn ប្រាប់តែ `(បន្ទាត់:ជួរឈរ)` គ្មានឈ្មោះឯកសារ
    const broken = path.join(TMP, 'broken');
    fs.mkdirSync(path.join(broken, 'ZoeKeyGen'), { recursive: true });
    fs.symlinkSync(path.join(FAKE, 'ZoeW'), path.join(broken, 'ZoeW'));
    fs.writeFileSync(path.join(broken, 'ZoeKeyGen/app.js'), keygen.slice(0, 40).join('\n') + '\nfunction broken( {\n');
    const parse = open('ZoeW').replace(/__dirname, '..\/..\//, "process.env.FX_APP_DIR, '") + "const text = require('fs').readFileSync(require('path').join(process.env.FX_APP_DIR, 'ZoeKeyGen/app.js'), 'utf8');\nconst parse = () => require('acorn').parse(text, { ecmaVersion: 'latest' });\n";
    const syntax = ['parse();\n', "try { parse(); } catch (e) { console.log('  FAIL  ស្រង់មិនបាន ➜ ' + e); process.exitCode = 1; }\n", 'try { parse(); } catch (e) { console.error(e); process.exitCode = 1; }\n'].map((end) => runFixture('fx-syntax-test.js', parse + end, { FX_APP_DIR: broken, NODE_PATH: path.join(TMP, 'ZoeW/node_modules') }).out);
    check(syntax.every((out) => /(?:📍 [^\n]*|SyntaxError: [^\n]*\()ZoeKeyGen\/app\.js:4[1-3]\b/.test(out)), 'SyntaxError គ្មានឈ្មោះឯកសារ ➜ ឯកសារ App ដែលខូច និងបន្ទាត់របស់វា', syntax.map((out) => out.trim().slice(0, 400)));
    const shell = code(runFixture('fx-shell-test.js', "const swOf = (app) => require('path').join(__dirname, '../..', app, 'sw.js');\n" + failing('ZoeW ៖ ក្រៅបណ្តាញនៅជា HTML')));
    check(shell === '📍 កូដដែល checker វាស់ ៖ ZoeW/src/sw/sw.ts', 'checker របស់ Service Worker ដែលសារមិនប្រាប់ឈ្មោះ ➜ `ZoeW/src/sw/sw.ts`', shell);
    // error ក្នុង browser ៖ checker ទទួលតែ `e.message` ➜ កន្លែងមកពី stack របស់ Playwright (bundle ➜ `ZoeW/src` · ZoeKeyGen ➜ `app.js` ផ្ទាល់)
    const literal = 'toggleCloseStatus late transaction failed';
    const bundled = fs.existsSync(path.join(VIEWS, 'assets')) ? fs.readdirSync(path.join(VIEWS, 'assets')).filter((name) => /^index-.*\.js$/.test(name)).map((name) => [name, read(path.join(VIEWS, 'assets', name))]).find(([, text]) => text.includes(literal)) : null;
    const before = bundled ? bundled[1].slice(0, bundled[1].indexOf(literal)).split('\n') : [''];
    const inSource = 'ZoeW/src/features/entry-ops.ts:' + (sourceLines('ZoeW/src/features/entry-ops.ts').findIndex((line) => line.includes(literal)) + 1);
    const paged = (url, tail) => runFixture('fx-page-test.js', "const { chromium } = require('playwright-core');\nlet message = '';\nchromium.on('pageerror', (e) => { message = String(e && e.message).slice(0, 140); });\nconst error = new Error('zoeProbe is not defined');\nerror.stack = 'ReferenceError: zoeProbe is not defined\\n    at x (http://127.0.0.1:4000/" + url + ")';\nsetTimeout(() => {\nchromium.emit('pageerror', error);\n" + tail + 'process.exitCode = 1;\n}, 20);\n', { NODE_PATH: path.join(TMP, 'ZoeW/node_modules') }).out;
    const asset = 'assets/' + (bundled || ['index-x.js'])[0] + ':' + before.length + ':' + (before[before.length - 1].length + 1);
    const pages = [[asset, inSource, "console.log('  FAIL  គ្មានកំហុស runtime ➜ ' + message);\n"], [asset, inSource, "console.log('  FAIL  គ្មានកំហុស runtime');\nconsole.log('        ' + message);\n"], ['app.js:41:3', 'ZoeKeyGen/app.js:41', "console.log('  FAIL  ZoeKeyGen ៖ ' + message);\n"]]
        .map(([url, place, tail]) => [place, paged(url, tail)]).filter(([place, out]) => !out.includes('📍 កន្លែងបោះកំហុស ៖ ' + place));
    check(!pages.length, 'error ក្នុង browser ដែល checker បោះពុម្ពតែសារ ➜ បន្ទាត់ប្រភពពិត ' + inSource, pages.map(([place, out]) => place + ' ≠ ' + out.trim().slice(0, 300)));
    const mocked = runFixture('fx-keygen-test.js', "const vm = require('vm');\nconst context = vm.createContext({ Number() { throw new Error('mock'); }, Math });\nvm.runInContext(" + slice('ZoeKeyGen', 'matchingBraceIndex') + ", context);\n" + fatal.replace('Symbol()', '1')).out;
    check(threw({ out: mocked }) === 'គ្មានបន្ទាត់កន្លែង' && mocked.includes('📍 កូដដែល checker វាស់ ៖ ' + inK), 'mock របស់ checker បោះ error ➜ កូដ App ជាអ្នកហៅ មិនមែនកន្លែងបោះកំហុស', mocked.trim().slice(0, 700));
    // ឯកសារវាស់ពេញក្រោមឈ្មោះរបស់វា ៖ លេខបន្ទាត់ជារបស់ទិដ្ឋភាព ➜ ប្តូរបានត្រង់
    const worker = runFixture('fx-worker-test.js', "const source = require('fs').readFileSync(require('path').join(__dirname, '../../ZoeW/sw.js'), 'utf8');\nrequire('vm').runInNewContext(source, {}, { filename: 'ZoeW' + '/sw.js' });\n");
    const at = /^(ZoeW\/src\/sw\/[\w.-]+):(\d+)$/.exec(threw(worker));
    const raw = (/ZoeW\/sw\.js:\d+\n(.*)\n/.exec(worker.out) || [])[1] || '';
    check(!!at && words(raw).length > 0 && words(raw).every((word) => (sourceLines(at[1])[Number(at[2]) - 1] || '').includes(word)), 'error ក្នុង Service Worker ពេញ ➜ បន្ទាត់ប្រភពពិត', worker.out.trim().slice(0, 700));
    const constant = code(runFixture('fx-keygen-test.js', open('ZoeKeyGen') + failing('SB_ADMIN_CONFIG_KEY ខុស')));
    check(/📍 កូដ   ៖ ZoeKeyGen\/app\.js:\d+ SB_ADMIN_CONFIG_KEY$/.test(constant), 'ថេរមិនត្រូវបង្ហាញជា function', constant);
    const near = code(runFixture('fx-near-test.js', open('ZoeKeyGen') + "const peer = 'ZoeW/netlify/functions/push.mjs';\nconst app = { refreshNoticeList() { return 0; } };\nconst seen = app.refreshNoticeList();\n" + "console.log((seen ? '  ok    ' : '  FAIL  ') + 'បញ្ជីមិនត្រូវ');\nprocess.exitCode = 1;\n"));
    check(near.startsWith('📍 កូដដែល checker វាស់') && near.includes(inKeygen('refreshNoticeList')), 'សារមិនប្រាប់ឈ្មោះ ➜ function ដែលការអះអាងទើបហៅ ក្នុង App ត្រឹមត្រូវ', near);
    const far = code(runFixture('fx-far-test.js', "const target = '../../ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs';\nconst extracted = ['ztoScanStampMillis', 'getServerNow'].map((name) => name.length);\nfunction ask() { return target.length > 0 ? 500 : 200; }\n(function main() {\n    const reply = ask();\n    console.log((reply === 200 ? '  ok    ' : '  FAIL  ') + 'ចម្លើយមិនត្រូវ');\n})();\nprocess.exitCode = 1;\n"));
    check(far.startsWith('📍 កូដដែល checker វាស់') && far.includes('ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs') && !/ztoScanStampMillis|getServerNow/.test(far),
        'statement ក្រៅតួដែលអះអាង មិនមែនកន្លែងដែលសង្ស័យ ➜ ចង្អុលឯកសារដែល checker បើកវាស់', far);
}

// ── ៣. ឈ្មោះឯកសារក្នុង tool ត្រូវមានពិត ──────────────────────────────────────────
const PROJECT_REF = /(?<![\w./@$}*-])((?:ZoeW|ZoeKeyGen|supabase|tools|docs|\.github|\.claude)\/[\w./@-]+\.(?:tsx?|[cm]?js|css|html|json|sql|md|sh|ya?ml|gs|cmd|ps1|kt|java|xml))(?![\w*])/g;
// ឈ្មោះទិដ្ឋភាពដែលរង់ចាំលេខបន្ទាត់ (`' (app' + '.js:' + line`) ៖ លេខនោះមិនមែនជាបន្ទាត់របស់ឯកសារណាក្នុង project
const GLUED_VIEW = /(?<![\w./-])(?:app|sw|components)\.js:$|(?<![\w./-])style\.css:$/;
const BARE_VIEW = /(?<![\w./-])(?:app|components)\.js(?![\w])|(?<![\w./-])style\.css(?![\w])/;
// ⛔ ឈ្មោះដែលជាឧទាហរណ៍ ឬឯកសារដែល build ផលិតក្រៅ `ZoeW/dist-audit` ៖ មួយធាតុ = មួយហេតុផល
const NAMED_EXAMPLES = new Set([
    'tools/audit-tools/x.js',              // «ឧ. tools/audit-tools/x.js» ក្នុងការពន្យល់ទម្រង់ពាក្យបញ្ជា
    'tools/audit-tools/other.js'           // mutation របស់ repository-contract-test ៖ wrapper ខុសឈ្មោះត្រូវបដិសេធ
]);
// ឈ្មោះ fixture ដែល checker បង្កើតក្នុងថតបណ្តោះអាសន្នរបស់ខ្លួន (`fx-*` · `fixture-*` · `zz-*`)
const FIXTURE_NAME = /(?:^|\/)(?:fx|fixture|zz)-[\w.-]+$/;
const exists = (rel) => fs.existsSync(path.join(REPO, rel)) || rel.startsWith('ZoeW/dist-audit/') || NAMED_EXAMPLES.has(rel) || FIXTURE_NAME.test(rel);
/** string ដែលមនុស្សអាន (មានដកឃ្លា ឬអក្សរខ្មែរ) + comment ➜ `[{ line, text, comment }]` */
function prose(file, source) {
    const out = [];
    const comments = [];
    const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: file.endsWith('.mjs') ? 'module' : 'script', allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, locations: true, onComment: comments });
    for (const c of comments) c.value.split('\n').forEach((text, i) => out.push({ line: c.loc.start.line + i, text, comment: true }));
    (function walk(node) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(walk); return; }
        if (typeof node.type !== 'string') return;
        const text = node.type === 'Literal' && typeof node.value === 'string' ? node.value : node.type === 'TemplateElement' ? node.value.cooked : null;
        if (text && (/[\u1780-\u17FF]/.test(text) || /\S \S/.test(text) || GLUED_VIEW.test(text))) out.push({ line: node.loc.start.line, text, comment: false });
        for (const key in node) if (key !== 'loc') walk(node[key]);
    })(ast);
    return out;
}
function ghostNames(file, source) {
    const out = [];
    const dual = /ZoeKeyGen/.test(source);
    for (const { line, text, comment } of prose(file, source)) {
        const khmer = /[\u1780-\u17FF]/.test(text);
        if (!comment && !khmer && /[;={}]/.test(text)) continue;
        for (const m of text.matchAll(PROJECT_REF)) if (!exists(m[1])) out.push(file + ':' + line + ' ' + m[1]);
        const bare = !comment && (GLUED_VIEW.exec(text) || khmer && !dual && BARE_VIEW.exec(text));
        if (bare) out.push(file + ':' + line + ' ' + bare[0]);
    }
    return out;
}
{
    const legacy = 'ZoeW/' + 'app.js';
    const probes = [["x('FAIL ក្នុង " + legacy + "');", 1], ['// ស្រង់ពី `' + legacy + '`\n', 1], ["x('រកក្នុង app" + ".js');", 1], ["x('ZoeKeyGen/app.js ខុស');", 0],
        ["x('ក្នុង ZoeW/dist-audit/ZoeW/app.js');", 0], ["x('/app.js?a ជា URL ខ្មែរ');", 0], ["read('" + legacy + "');", 0], ["x('ZoeW/src/features/" + "gone-module.ts ខុស');", 1],
        ["x('ZoeKeyGen'); x(' (app" + ".js:' + n);", 1], ["x(app + '/app" + ".js:' + n);", 0]];
    const wrong = probes.filter(([source, count]) => ghostNames('probe.js', source).length !== count).map(([source]) => source.trim());
    check(!wrong.length, 'ការស្កេនឈ្មោះអាចធ្លាក់ ៖ ឈ្មោះចាស់ត្រូវចាប់ · ផ្លូវពិត URL និងការអានឯកសារវាស់មិនត្រូវចោទ', wrong);
    const files = [];
    (function walk(dir) {
        for (const entry of fs.readdirSync(path.join(TOOLS, dir), { withFileTypes: true })) {
            if (entry.name === 'node_modules' || entry.isSymbolicLink()) continue;
            const rel = dir ? dir + '/' + entry.name : entry.name;
            if (entry.isDirectory()) walk(rel);
            else if (/\.[cm]?js$/.test(entry.name)) files.push(rel);
        }
    })('');
    const ghosts = [];
    let unread = 0;
    for (const file of files) { try { ghosts.push(...ghostNames(file, read(path.join(TOOLS, file)))); } catch (e) { unread++; ghosts.push(file + ' parse មិនបាន ៖ ' + e.message); } }
    check(files.length >= 240 && !unread, 'ស្កេន tool គ្រប់ឯកសារ (' + files.length + ' ≥ 240)', unread);
    check(!ghosts.length, 'គ្មាន tool ណាហៅឯកសារ project ដែលមិនមាន' + (ghosts.length ? ' (' + ghosts.length + ')' : ''), ghosts);
}

// ផ្លូវក្នុងពាក្យបញ្ជារបស់ workflow (`node …` · `bash …` · vitest) ៖ ពី root ឬពី `ZoeW/` (`npm --prefix ZoeW`)
function workflowGhosts(file, source) {
    const out = [];
    source.split('\n').forEach((text, i) => {
        if (/^\s*#/.test(text)) return;
        for (const m of text.matchAll(/(?<![\w./@$}*{:\\-])((?:\.\.\/)*(?:[\w.@-]+\/)+[\w.@-]+\.(?:[cm]?js|tsx?|sh|ps1|cmd))(?![\w*])/g)) {
            if (/(?:^|\/)(?:dist|dist-audit|node_modules)\//.test(m[1])) continue;
            if (![REPO, path.join(REPO, 'ZoeW')].some((base) => fs.existsSync(path.join(base, m[1])))) out.push(file + ':' + (i + 1) + ' ' + m[1]);
        }
    });
    return out;
}
// កូដ **ស្រង់** ក្នុង `vm` មិនត្រូវយកឈ្មោះទិដ្ឋភាព ៖ លេខបន្ទាត់ក្នុង stack ជារបស់អត្ថបទស្រង់ ➜ ប្រកាសបន្ទាត់ខុស (គ្មានឈ្មោះ ➜ locator រកបន្ទាត់ពិត)
{
    const NAMED = /\bfilename\s*:[^\n]*?\b(?:app|components)\.js\b/;
    const files = fs.readdirSync(TOOLS).filter((name) => /\.c?js$/.test(name)).concat(fs.readdirSync(path.join(TOOLS, 'emu')).filter((name) => /\.c?js$/.test(name)).map((name) => 'emu/' + name));
    const rows = files.flatMap((name) => read(path.join(TOOLS, name)).split('\n').map((line, i) => [name + ':' + (i + 1), line]).filter(([, line]) => /\bfilename\s*:/.test(line)));
    const borrowed = rows.filter(([place, line]) => !place.startsWith('checker-location-test.js') && NAMED.test(line)).map(([place]) => place);
    check(rows.length >= 10 && NAMED.test("{ filename: app + '/app" + ".js' }") && !NAMED.test("{ filename: app + '/sw.js' }") && !borrowed.length, 'កូដស្រង់ក្នុង vm មិនយកឈ្មោះទិដ្ឋភាព build (' + rows.length + ' ≥ 10)', borrowed);
}
{
    const dir = path.join(ROOT, '.github/workflows');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)) : [];
    const ghosts = files.flatMap((name) => workflowGhosts('.github/workflows/' + name, read(path.join(dir, name))));
    const probe = workflowGhosts('probe.yml', '  run: npm --prefix ZoeW run test -- tests/' + 'gone.test.ts\n  run: node tools/audit-tools/checker-location-test.js\n');
    check(files.length >= 5 && probe.length === 1 && !ghosts.length, 'workflow ហៅតែឯកសារដែលមានពិត (' + files.length + ' ≥ 5)', ghosts);
}

// ── ៤. run-all.sh ៖ កន្លែងកំហុសនៅចុងការរត់ និងក្នុង GitHub ─────────────────────────────────
const runall = read(path.join(TOOLS, 'run-all.sh'));
const begin = runall.search(/^#@runner-begin$/m), end = runall.search(/^#@runner-end$/m);
const engine = begin !== -1 && end > begin ? runall.slice(begin, end) : '';
const reporter = path.join(FAKE_TOOLS, 'runall-report.cjs');
check(/^RUNALL_REPORT="\$PWD\/tools\/audit-tools\/runall-report\.cjs"$/m.test(runall.slice(end)) && !/RUNALL_REPORT=/.test(engine),
    'run-all.sh បើករបាយការណ៍ទីតាំងក្រៅប្លុកម៉ាស៊ីន ➜ meta-checker មិនសរសេរ annotation ក្លែង');
function runEngine(enabled) {
    fs.mkdirSync(path.join(FAKE_TOOLS, 'emu'), { recursive: true });
    fs.writeFileSync(path.join(FAKE_TOOLS, 'fx-red-test.js'), "console.log('  ok    ១');\nconsole.log('  FAIL  removeSingleBarcode() ខុស 100% ៖ ក, ខ');\nconsole.log('❌ ធ្លាក់ 1/2');\nprocess.exitCode = 1;\n");
    fs.writeFileSync(path.join(FAKE_TOOLS, 'fx-quiet-test.js'), "console.log('  ok    ១');\nprocess.exitCode = 0;\n");
    fs.writeFileSync(path.join(FAKE_TOOLS, 'emu', 'import-paired-ci-runner.js'), "console.log('  FAIL  ZZPRIVATE ក្នុង ZoeW/src/main.tsx:1');\nprocess.exitCode = 1;\n");
    const summary = path.join(TMP, 'summary.md');
    fs.writeFileSync(summary, '');
    const harness = path.join(TMP, 'harness.sh');
    fs.writeFileSync(harness, 'pass=0; fail=0; skip=0; partial=0\nCHECKER_TIMEOUT=30\nif command -v timeout >/dev/null 2>&1; then HAS_TIMEOUT=1; else HAS_TIMEOUT=0; fi\n' + engine + '\n'
        + 'runall_prepare_command() { RUNALL_COMMAND=("$@"); }\n' + (enabled ? 'RUNALL_REPORT="$PWD/tools/audit-tools/runall-report.cjs"\n' : '')
        + 'run "ក្រហម" node tools/audit-tools/fx-red-test.js\nrun "បៃតង" node tools/audit-tools/fx-quiet-test.js\nrun "ឯកជន" node tools/audit-tools/emu/import-paired-ci-runner.js\nrunall_drain\nrunall_summary\n');
    const env = Object.assign({}, process.env);
    for (const key of Object.keys(env)) if (/^RUNALL_|^GITHUB_|^ZOE_REPO_ROOT$|^CHECKERLOC_/.test(key)) delete env[key];
    Object.assign(env, { RUNALL_STATE: '', GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summary, GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'abc', ZOE_REPO_ROOT: enabled ? TMP : REPO });
    const r = cp.spawnSync('bash', [harness], { cwd: FAKE, env, encoding: 'utf8', timeout: 90000 });
    const out = String(r.stdout || '') + String(r.stderr || '');
    return { out, tail: out.slice(Math.max(0, out.indexOf('================'))), summary: read(summary) };
}
if (engine && fs.existsSync(reporter)) {
    const place = declared('removeSingleBarcode')[0];
    const [file, line] = place.split(':');
    const on = runEngine(true), off = runEngine(false);
    check(on.tail.includes('📍 កន្លែងកំហុស') && on.tail.includes(place + ' removeSingleBarcode()') && on.tail.includes('tools/audit-tools/fx-red-test.js:2'),
        'សេចក្តីសង្ខេបចុងក្រោយរាយ checker ធ្លាក់ ជាមួយកូដ និងតេស្ត ឯកសារ:បន្ទាត់', on.tail.slice(0, 900));
    const row = on.tail.split('\n').find((text) => text.startsWith('::error ')) || '';
    check(row.startsWith('::error file=' + file + ',line=' + line + ',title=') && row.includes('100%25') && !on.tail.split('\n').some((text) => /^::(?!error )/.test(text)),
        'GitHub annotation ចង្អុលបន្ទាត់កូដពិត និង escape `%`', row || on.tail.slice(0, 600));
    check(on.summary.includes('| **ក្រហម** |') && on.summary.includes('](https://github.com/o/r/blob/abc/' + file + '#L' + line + ')'),
        'job summary មានតារាងតំណទៅបន្ទាត់កូដ', on.summary.slice(0, 600));
    check(!(on.out + on.summary).includes('ZZPRIVATE') && on.tail.includes('ឯកជន'), 'output ឯកជននៃ paired runner មិនលេចក្នុងរបាយការណ៍', on.tail.slice(0, 600));
    check(!on.tail.split('\n').some((text) => /^\s*(?:FAIL\s|\*\*\* FAIL|SKIP|ok    )/.test(text)), 'បន្ទាត់របាយការណ៍មិនមើលទៅដូចលទ្ធផល checker', on.tail.slice(0, 600));
    check(!off.out.includes('::error') && !off.summary, 'ម៉ាស៊ីនដែលរត់លើ fixture (គ្មាន RUNALL_REPORT) មិនសរសេរ annotation ឬ summary', off.out.slice(0, 600));
    // `Error: …` ធម្មតា (មិនមែន `TypeError`) ដែល checker បោះពុម្ពជា stack ➜ សារពិត និងឯកសារដែលវាប្រាប់ មិនមែន «បន្ទាត់ចុងក្រោយ»
    const frameOf = (name, line) => '    at build (' + path.join(REPO, 'ZoeW/dist-audit/measure-root/tools/audit-tools', name) + ':' + line + ':3)\n';
    fs.writeFileSync(path.join(TMP, '0.out'), 'Error: missing or mismatched actual module src/domain/cleanup.ts\n' + frameOf('react-view.js', 20) + frameOf('checker-location-test.js', 30));
    const { failures: [generic, ...rest] } = require(reporter).report(REPO, TMP, ['0', 'checker-location-test', 'x', 'FAIL']);
    check(!rest.length && generic.message.startsWith('Error: missing') && generic.code.some((place) => place.file === 'ZoeW/src/domain/cleanup.ts' && place.whole)
        && generic.test.map((place) => place.file + ':' + place.line).join() === 'tools/audit-tools/checker-location-test.js:30,tools/audit-tools/react-view.js:20',
        'បញ្ជីចុង ៖ `Error: …` ធម្មតាមានសារ ឯកសារ និងបន្ទាត់ checker (មុន helper) ពី stack', JSON.stringify([generic, ...rest]));
    const [wide] = require(reporter).failuresOf(REPO, '  FAIL  ក្រៅបណ្តាញ\n         📍 កូដដែល checker វាស់ ៖ ZoeW/src/sw/sw.ts · ZoeW/src/core/clock.ts\n');
    check(wide.measured.map((place) => place.file).join() === 'ZoeW/src/sw/sw.ts,ZoeW/src/core/clock.ts', 'បញ្ជីចុង ៖ ឯកសារដែល checker វាស់ (គ្មានលេខបន្ទាត់) មិនបាត់', JSON.stringify(wide));
    // បន្ទាត់លម្អិតក្រោម FAIL (ឈ្មោះឯកសារខុស · តម្លៃដែលវាស់បាន) ត្រូវមានក្នុងបញ្ជីចុង និង annotation មិនមែនតែក្នុង log វែង
    const told = (rows) => require(reporter).failuresOf(REPO, '  FAIL  ខុស\n' + rows)[0];
    const [byName, byValue, byDoc, noDetail, framed] = [told('         comments.js\n         📍 តេស្ត ៖ tools/audit-tools/checker-coverage.js:1341\n'), told('        {"toast":1}\n        បន្ទាត់ទី ២\n'),
        told('        .claude/rules/ui.md រាយ 9 ខណៈកូដផលិត 8\n'), told('  ok    ផ្សេង\n        មិនមែនលម្អិត\n'), told('    at build (/x/y.js:1:2)\n')];
    check(byName.message === 'ខុស — comments.js' && byName.code[0].file === 'tools/audit-tools/comments.js' && byName.code[0].whole && byValue.message === 'ខុស — {"toast":1}'
        && byDoc.code[0].file === '.claude/rules/ui.md' && noDetail.message === 'ខុស' && framed.message === 'ខុស',
        'បញ្ជីចុង ៖ បន្ទាត់លម្អិតដំបូងភ្ជាប់នឹងសារ ហើយឯកសារដែលវាប្រាប់ត្រូវរាយ', JSON.stringify([byName, byValue, byDoc, noDetail, framed]));
    const mixed = require(reporter).failuresOf(REPO, 'Error: permission_denied\n  ok    ក\nError: គាំង\n' + frameOf('react-view.js', 20) + '  FAIL  លុយខុស ZoeW/src/domain/ledger.ts:5\n');
    check(mixed.map((entry) => entry.message.split(' ')[0]).join() === 'លុយខុស,Error:' && mixed[1].test.length === 1, 'បញ្ជីចុង ៖ សារ FAIL នៅមុន error · error ដែល App គ្រាន់តែកត់ត្រា (គ្មានកន្លែង) មិនត្រូវរាយ', JSON.stringify(mixed));
    const three = ['ZoeW/src/sw/sw.ts', 'ZoeW/src/core/clock.ts', 'ZoeW/src/domain/ledger.ts'];
    fs.writeFileSync(path.join(TMP, '1.out'), '  FAIL  ក្រៅបណ្តាញ\n         📍 កូដដែល checker វាស់ ៖ ' + three.join(' · ') + '\n');
    const item = require(reporter).report(REPO, TMP, ['1', 'checker-location-test', 'x', 'FAIL']);
    const listed = [require(reporter).terminal([item]), require(reporter).annotations([item]), [require(reporter).markdown([item], {})]].map((rows) => rows.join('\n'));
    check(listed.every((text) => three.every((file) => text.includes(file))), 'បញ្ជីចុង · annotation · job summary ៖ ឯកសារទាំង ៣ ដែល checker វាស់ត្រូវរាយ', listed);
    fs.writeFileSync(path.join(TMP, '4.out'), '  FAIL  ក\n         📍 កូដ   ៖ ZoeW/src/features/entry-ops.ts:211 toggleCloseStatus() · ZoeW/package.json\n');
    const blended = require(reporter).report(REPO, TMP, ['4', 'fx-mixed-test', 'x', 'FAIL']).failures[0].code.map((place) => place.file + ':' + (place.whole ? 'ទាំងមូល' : place.line));
    check(blended.join() === 'ZoeW/src/features/entry-ops.ts:211,ZoeW/package.json:ទាំងមូល', 'បញ្ជីចុង ៖ បន្ទាត់ 📍 លាយ «ឯកសារ:បន្ទាត់» និងឯកសារទាំងមូល ➜ រាយទាំង ២', JSON.stringify(blended));
    // `node --test` មិនបោះពុម្ព FAIL ➜ ឯកសារដែល checker បើក
    fs.copyFileSync(path.join(__dirname, 'server-time-function-test.mjs'), path.join(FAKE_TOOLS, 'server-time-function-test.mjs'));
    fs.writeFileSync(path.join(TMP, '2.out'), 'AssertionError [ERR_ASSERTION]: Expected values to be strictly equal\n' + frameOf('server-time-function-test.mjs', 25));
    const bare = require(reporter).report(REPO, TMP, ['2', 'server-time-function-test', 'x', 'FAIL']);
    const backupTest = 'firebase-backup-test.js';
    fs.copyFileSync(path.join(__dirname, backupTest), path.join(FAKE_TOOLS, backupTest));
    fs.writeFileSync(path.join(TMP, '3.out'), "TypeError: Cannot read properties of undefined (reading 'node')\n" + frameOf(backupTest, Number(lineOf('tools/audit-tools/' + backupTest, '.engines.node').split(':')[1])));
    const crash = require(reporter).report(REPO, TMP, ['3', 'firebase-backup-test', 'x', 'FAIL']);
    check(((crash.failures[0] || { measured: [] }).measured[0] || {}).file === 'tools/firebase-backup/package.json', 'បញ្ជីចុង ៖ checker គាំង ➜ ឯកសារដែលបន្ទាត់គាំងប្រើ មុនគេ', JSON.stringify(crash));
    check(bare.failures.some((entry) => entry.measured.some((found) => found.file === 'ZoeW/netlify/functions/server-time.mjs')), 'បញ្ជីចុង ៖ checker `node --test` ➜ ឯកសារដែលវា import', JSON.stringify(bare));
    // `FAIL: …` · `FAIL — …` គ្មានសញ្ញាដើមសារ · សេចក្តីប្រាប់របស់អ្នករុំ emulator មិនមែនកំហុសទី ២
    const wrapped = require(reporter).failuresOf(REPO, 'FAIL: Error: initdb\n  FAIL — អានមិនបាន\n  FAIL  -4 ខុស\nFAIL owned RTDB command; original/cleanup evidence retained\n').map((entry) => entry.message);
    const alone = require(reporter).failuresOf(REPO, 'FAIL owned RTDB command; original/cleanup evidence retained\n').map((entry) => entry.message);
    check(wrapped.join('|') === 'Error: initdb|អានមិនបាន|-4 ខុស' && alone.length === 1, 'បញ្ជីចុង ៖ សារគ្មានសញ្ញាដើម ហើយអ្នករុំ emulator មិនបង្កើតកំហុសក្លែង', JSON.stringify([wrapped, alone]));
    // ប្រភេទឯកសារដែលកែដោយដៃ ក្រៅ js/ts ៖ `ឯកសារ:បន្ទាត់` ក្នុងសារ ត្រូវចូលរបាយការណ៍ (annotation · តារាង)
    const kinds = ['ZoeW/netlify.toml', 'ZoeW/android/gradle.properties', 'ZoeW/android/app/proguard-rules.pro', 'tools/zto-import/Code.gs', 'tools/firebase-provision/deploy-rules.cmd'];
    const lost = kinds.filter((file) => {
        const [entry] = require(reporter).failuresOf(REPO, '  FAIL  តម្លៃខុស\n        ' + file + ':2 លម្អិត\n');
        return !entry || !entry.code.some((place) => place.file === file && place.line === 2);
    });
    check(!lost.length, 'របាយការណ៍ស្គាល់ឯកសារកំណត់រចនាសម្ព័ន្ធ (.toml · .properties · .pro · .gs · .cmd)', lost);
} else check(false, 'run-all.sh មានរបាយការណ៍ទីតាំង `runall-report.cjs`', 'រកមិនឃើញក្នុង tree នេះ');

// ── ៥. checker ស្កេនកូដ **ពិត** លើកំហុសដែលចាក់ចូលបន្ទាត់តែមួយ ───────────────────────────────
// ⛔ ឈ្មោះដែលផ្គុំពេលរត់ (`'(app' + '.js:' + line`) អានពីអត្ថបទ tool មិនឃើញ ➜ វាស់ output ពិត ៖ ត្រូវមាន `ZoeW/src/…:<បន្ទាត់>`
//    ហើយមិនត្រូវមានលេខបន្ទាត់របស់ទិដ្ឋភាព build
const ANCHOR = '    async function toggleCloseStatus(id) {';
const BROKEN = "    function zzLoop(n) { while (n > 0) { n -= 1; } } async function toggleCloseStatus(id) { const zzItem = scanHistory[0]; const newItem = {}; const zzPend = new Set(); const zzS = { t: 0 }; "
    + "fb.set(fb.ref(db, 'zoew_scan_history_cod_dod/' + id), scanHistory[0]); zzS.t = getServerNow(); if (elapsedSince(zzS.t) > 5 || Date.now() - zzS.at > 5) return; zzItem.cod = 5; newItem.zzField = 1; "
    + "zzPend.add('a'); if (zzPend.has('b')) return; document.addEventListener('touchmove', () => { document.body.style.height = '1px'; const zzH = document.body.offsetHeight; }, { passive: false }); "
    + "requestPinBeforeConfig(() => {}, zzKey); await fb.get(zzS); showToast('ZZ សាកល្បង'); document.getElementById('zzNope').textContent = zzItem.phone; document.body.innerHTML = '<b>' + zzItem.phone + '</b>'; "
    + "localStorage.setItem('zzk', '1'); fb.noSuchExportZz(zzS); Promise.resolve().then(() => { JSON.parse('x'); saveZz(); }).catch(() => { revertPickupMarks(zzItem); }); await fetch('https://x');";
const SCANNERS = ['clock-basis-test', 'clock-hygiene', 'compensation-order', 'db-stall-guard-test', 'dom-hygiene', 'html-sink-escaping', 'item-money-integrity-test', 'layout-thrash', 'listener-pending-key-test',
    'loop-termination-test', 'monotonic-gate-test', 'network-timeout-test', 'payload-schema', 'pin-prompt-test', 'sdk-surface', 'stale-write', 'storage-guard', 'toast-action-truth-test'];
// HTML ឆៅក្នុង JSX ៖ ចាក់ចូល `components.js` ➜ បន្ទាត់ `.tsx` ពិត
const JSX = { file: 'ZoeW/src/app/components/entry/LabelPrinterBar.tsx', source: 'className="label-printer-note">{p.note}', view: 'jsx("span", { className: "label-printer-note", children: p.note })' };
async function scanBroken() {
    const view = read(path.join(VIEWS, 'app.js'));
    const place = declared('toggleCloseStatus')[0];
    if (!check(view.split(ANCHOR).length === 2 && !!place, 'រកឃើញបន្ទាត់សម្រាប់ចាក់កំហុស (' + place + ')')) return;
    const number = view.slice(0, view.indexOf(ANCHOR)).split('\n').length;
    const components = read(path.join(VIEWS, 'components.js'));
    const jsxLine = sourceLines(JSX.file).findIndex((line) => line.includes(JSX.source)) + 1;
    if (!check(components.split(JSX.view).length === 2 && jsxLine > 0, 'រកឃើញបន្ទាត់ JSX សម្រាប់ចាក់កំហុស (' + JSX.file + ':' + jsxLine + ')')) return;
    const wanted = { 'html-sink-escaping': [place, JSX.file + ':' + jsxLine] };
    const SCAN = path.join(TMP, 'ZoeW/dist-audit/scan-root');
    fs.mkdirSync(path.join(SCAN, 'ZoeW'), { recursive: true });
    for (const name of fs.readdirSync(REPO)) if (!/^(?:ZoeW|node_modules|\.git)$/.test(name)) fs.symlinkSync(path.join(REPO, name), path.join(SCAN, name));
    for (const name of fs.readdirSync(VIEWS)) if (!/^(?:app\.js|components\.js|audit-module-views\.json|node_modules)$/.test(name)) fs.symlinkSync(path.join(VIEWS, name), path.join(SCAN, 'ZoeW', name));
    const breakIt = (text) => text.replace(ANCHOR, () => BROKEN);
    fs.writeFileSync(path.join(SCAN, 'ZoeW/app.js'), breakIt(view));
    fs.writeFileSync(path.join(SCAN, 'ZoeW/components.js'), components.replace(JSX.view, () => JSX.view.replace('{ ', '{ dangerouslySetInnerHTML: { __html: p.note }, ')));
    const modules = JSON.parse(read(path.join(VIEWS, 'audit-module-views.json')) || '{}');
    for (const name in modules) modules[name] = breakIt(modules[name]);
    fs.writeFileSync(path.join(SCAN, 'ZoeW/audit-module-views.json'), JSON.stringify(modules));
    const queue = SCANNERS.slice();
    await Promise.all([1, 2, 3].map(async () => {
        for (let name = queue.shift(); name; name = queue.shift()) {
            const file = path.join(TOOLS, name + '.js');
            const env = Object.assign({}, process.env, { ZOE_RUNALL_EXIT_GUARD: '1', ZOE_REPO_ROOT: REPO, NODE_PATH: [path.join(REPO, 'ZoeW/node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter) });
            for (const m of read(file).matchAll(/process\.env\.([A-Z][A-Z0-9_]*_APP_DIR)\b/g)) env[m[1]] = SCAN;
            const r = await new Promise((resolve) => cp.execFile(process.execPath, ['--require', path.join(TOOLS, 'runall-exit-guard.cjs'), file],
                { cwd: SCAN, env, encoding: 'utf8', timeout: 90000, maxBuffer: 64 << 20 }, (error, stdout, stderr) => resolve({ failed: !!error, out: stdout + stderr })));
            const rows = r.out.split('\n');
            const raw = rows.filter((text) => new RegExp('\\b' + number + '\\b').test(text));
            const places = wanted[name] || [place];
            check(r.failed && places.every((text) => r.out.includes(text)) && !raw.length, name + ' ៖ កំហុសដែលចាក់ចូល ➜ បន្ទាត់ពិត ' + places.join(' · '),
                raw.length ? raw.map((text) => text.trim().slice(0, 200)) : rows.filter((text) => /FAIL|❌|📍|⚠/.test(text)).map((text) => text.trim().slice(0, 200)).slice(0, 5).concat(r.failed ? [] : ['មិនធ្លាក់']));
        }
    }));
}
scanBroken().catch((error) => check(false, 'ស្កេនកំហុសដែលចាក់ចូលរត់ចប់', error && error.stack)).then(() => {
    console.log(fail ? '\n❌ ធ្លាក់ ' + fail + ' / ok ' + pass : '\n✅ checker-location ' + pass + '/' + pass);
    process.exitCode = fail ? 1 : 0;
});
