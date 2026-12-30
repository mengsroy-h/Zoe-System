// ⛔ **meta-checker៖ តើ checker ខ្លួនវាពិតជាមើលកូដមែនទេ?**
//
// 🔴 នេះជាឧបករណ៍ដែលឆ្លើយសំណួររបស់អ្នកប្រើ៖ «ហេតុអ្វី audit លើកណាក៏ជួប
// កំហុសមិនចេះចប់?»។ មូលហេតុមិនមែនថាកូដ App អាក្រក់ទេ — មូលហេតុគឺថា
// **checker ខ្លួនវាបៃតងក្លែងក្លាយ** ដូច្នេះកំហុសរអិលកាត់ជុំមួយទៅជុំមួយ។
//
// ថ្នាក់បៃតងក្លែងក្លាយដែលឯកសារនេះបិទ៖
//
// ១. **ការអះអាងអវត្តមានលើ input ទទេ។** «គ្មានលំនាំអាក្រក់ទេ» ពិតដោយ
//    ស្វ័យប្រវត្តិពេលគ្មានឯកសារ។ ការប្តូរឈ្មោះឯកសារ · ការផ្លាស់កូដទៅ
//    ឯកសារថ្មី · ឬការ refactor ដែលដក function ចេញ ➜ checker បៃតង
//    **ខណៈវាមិនបានពិនិត្យអ្វីសោះ**។ វាស់បានក្នុងជុំនេះ៖ checker **៦**
//    រាយការណ៍ជោគជ័យលើថតទទេ (`animation-cost` · `compensation-order` ·
//    `css-media-override` · `stale-write` · `storage-guard` · `comments`)
//    ហើយ `scan-engine-test` ចេញជា SKIP (exit 0)។
//
// ២. **checker ដែលមិនអាចចង្អុលទៅ tree ផ្សេងបាន។** `CLAUDE.md` ចែងថា
//    រាល់តេស្តថ្មីត្រូវរត់លើ `git archive origin/main` ដើម្បីបញ្ជាក់ថា
//    វាមិនទទេ — តែ **១៧ checker គ្មាន `*_APP_DIR` សោះ** ហើយ **១៥ ទៀត**
//    មានវា តែមិនត្រូវបានហៅក្នុងផ្នែក baseline របស់ `run-all.sh`។ សរុប
//    **៣២/៨១ (៤០%)** មិនអាចផ្ទៀងផ្ទាត់បានទេ។
//
// ៣. **ការបញ្ឈប់ខ្លួនភ្លាមពេលរកឈ្មោះ function មិនឃើញ។** checker ដែល
//    `process.exit(1)` ដោយ «រកមុខងារមិនឃើញ» **បិទបាំងការអះអាងឥរិយាបថ
//    ទាំងអស់ខាងក្រោមវា** ➜ លើ tree មុនកែ អ្នកឃើញកំហុសតែ ១ ជំនួសឲ្យ
//    ការធ្លាក់ពិតដែលបង្ហាញ *អ្វី* ខូច។ ត្រូវ stub ជំនួស។
//
// របៀបធ្វើការ៖ ឯកសារនេះ **រត់ checker នីមួយៗពិត** ដោយចង្អុល `*_APP_DIR`
// ទៅថតទទេ។ checker ណាដែលនៅតែចេញ exit 0 គឺ **មិនអាចធ្លាក់បានទេ** ➜ ធ្លាក់។
// នេះជាការវាស់ឥរិយាបថ មិនមែន grep — វាមិនអាចត្រូវបញ្ឆោតដោយ comment ទេ។
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, execFileSync } = require('child_process');

const TOOLS = path.resolve(__dirname);
const RUNALL = path.join(TOOLS, 'run-all.sh');
const CHECKER_DIRS = [TOOLS, path.join(TOOLS, 'emu'), path.join(TOOLS, 'zto-import')];
const EXTERNAL_CHECKERS = [{ f: 'zto-import/test.js', env: 'ZTO_IMPORT_APP_DIR' }];

// ឯកសារដែលមិនមែនជា checker — ពួកវាជាឧបករណ៍កែកូដ
// ⛔ រាល់ធាតុត្រូវមានហេតុផលសរសេរជាប់ — កុំបន្ថែមដើម្បីឲ្យបៃតង
//   trimws · strip-comments ៖ ឧបករណ៍សម្អាតកូដ មិនអះអាងអ្វី
//   checker-coverage      ៖ ខ្លួនវាផ្ទាល់
//   redact-dump           ៖ ឧបករណ៍សម្អាតទិន្នន័យ — **មិនអាន `app.js` សោះ**
//                           ➜ `*_APP_DIR` គ្មានន័យសម្រាប់វា (អ្នកយាមរបស់វា
//                           ជា `money-reality-test` ដែលបញ្ជាក់ថាលទ្ធផល
//                           មុន/ក្រោយសម្អាត ដូចគ្នាបេះបិទ)
//   money-reality-check · registry-orphan-list ៖ CLI ដែលត្រូវការ dump ពិត។
//       usage exit 2 មិនមែនភស្តុតាង checker ទេ — ត្រូវមាន fixture checker ខាងក្រោម។
// ⛔ `idtoken-fixture.js` ជា **ម៉ូឌុលរួម** មិនមែន checker ៖ វាគ្មានការអះអាង
// ផ្ទាល់ខ្លួន ➜ ការទាមទារ `*_APP_DIR` លើវាគ្មានន័យ។ អ្នកយាមរបស់វាគឺ checker
// ទាំង ២ ដែល require វា (ចុះក្នុង `repository-file-coverage.json`) — ដូច
// `emu/ns.js` ដែលត្រូវរំលងក្នុងការស្កេន `emu/` ដដែល។ `react-view.js` ក៏ជាម៉ូឌុលរួមដូចគ្នា ៖ ស្រទាប់ React
// (ឃ្លាំង · helper DOM/ប្រអប់) ពីទិដ្ឋភាព `app.js` សម្រាប់ checker ដែលស្រង់ function ចូល `vm`។
// `money-core.js` ជា **ទិន្នន័យ** (កូដលុយពិតដែលផលិតពី src របស់ ZoeW React សម្រាប់ `money-reality-check.js` លើ repo
// ដែលគ្មាន build) មិនមែន checker ៖ អ្នកយាមរបស់វាគឺ `money-reality-test` (ភាពស្រស់ + ការវាស់ដូច app.js)។
// `ts-comments.js` ជា **ម៉ូឌុលរួម** របស់ `comments.js` (អ្នកយាម · មាន `COMMENTS_APP_DIR`) និង `strip-comments.js` ៖ គ្មានការអះអាង
// ផ្ទាល់ខ្លួន ➜ អ្នកយាមរបស់វាគឺ `repository-contract-test` (TSX ពិត · ករណី ASI ត្រូវបោះបង់)។
// `rules-shape.js` ជា **ម៉ូឌុលរួម** ៖ ដេរីវេ node ដែលរំពឹង object ពី rules ពិត ➜ អ្នកយាមរបស់វាគឺ `rules-duplicate-keys` (ស្តាទិច)
// · `emu/crud-rules-flow` · `emu/license-seat-rules-test` (ការវាស់ពីរជំហានលើ emulator)។
// `supabase-pg.js` · `supabase-fake-server.js` ជា **harness រួម** (Postgres ពិត · ម៉ាស៊ីនមេ Supabase ក្លែង) ៖ «ម៉ូឌុលនេះមិនអះអាងអ្វីទេ» ➜
// អ្នកយាមរបស់វាគឺ checker ដែល require វា (`supabase-rls` · `supabase-datastore` · `keygen-supabase-admin` · `emu/supabase-*` ៖ មាន `*_APP_DIR`)។
// `money-multidevice-core.js` ជា **harness រួម** (អថេរលុយលើ server · PAGE_OPS) ៖ មិនអះអាងអ្វីទេ ➜ អ្នកយាមរបស់វាគឺ checker ដែល require វា
// (`emu/money-multidevice-emu-test` · `supabase-money-multishop-test` ៖ មាន `*_APP_DIR`)។
// `answer-asks.js` ជា helper គ្មាន assertion ផ្ទាល់៖ ចុចផ្ទាំងសួរ `askModal` ជំនួស checker browser; អ្នកយាម `ask-dialog-scanner.test.tsx`។
// `audit-module-ast.js` ជា helper គ្មាន assertion ផ្ទាល់៖ អ្នកយាម `audit-module-ast.test.ts` និង AST checkers ដែលប្រើវា។
// `money-operation-trace.js` ជា helper សង្កេតគ្មាន assertion ផ្ទាល់៖ ប្រើដោយ `money-cookie-blob.js`; អ្នកយាម `money-operation-trace.test.ts` និង checker ពហុឧបករណ៍។
// `source-locator.js` ជា **ម៉ូឌុលរួម** ៖ បន្ថែម `📍 ឯកសារ:បន្ទាត់` ក្រោមសារ FAIL របស់ checker ដទៃ មិនអះអាងអ្វី ➜ អ្នកយាមរបស់វាគឺ `checker-location-test`។
const NOT_CHECKERS = new Set(['trimws.js', 'source-locator.js', 'strip-comments.js', 'checker-coverage.js',
    'owned-rtdb-command.js', 'redact-dump.js', 'money-reality-check.js', 'registry-orphan-list.js',
    'idtoken-fixture.js', 'react-view.js', 'answer-asks.js', 'audit-module-ast.js', 'money-core.js', 'ts-comments.js', 'rules-shape.js',
    'supabase-pg.js', 'supabase-fake-server.js', 'money-multidevice-core.js', 'money-cookie-blob.js', 'money-operation-trace.js']);
const CLI_GUARDS = new Map([
    ['owned-rtdb-command.js', 'runall-runner-test.js'],
    ['money-reality-check.js', 'money-reality-test.js'],
    ['redact-dump.js', 'money-reality-test.js'],
    ['registry-orphan-list.js', 'registry-orphan-list-test.js']
]);

// checker ដែលរត់ browser ពិត — ការ probe ថតទទេនៅតែធ្វើ តែឲ្យពេលវែងជាង
const SLOW = new Set([
    'gesture-test.js', 'ui-flow-test.js', 'layout-check.js', 'scan-engine-test.js',
    'panel-motion-test.js', 'boot-animation-test.js', 'csp-enforced-test.js',
    'fluid-type-focus-test.js', 'modal-keyboard-test.js', 'modal-keyboard-device-test.js', 'toast-truth-test.js', 'revenue-fuzz-test.js',
    'perf-check.js', 'duplicate-scan-test.js', 'sw-shell-latency-test.js'
]);

let pass = 0, fail = 0;
function ok(label) { pass++; console.log('   ok    ' + label); }
function bad(label, detail) {
    fail++;
    console.log('  FAIL   ' + label + (detail !== undefined ? '\n         '
        + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
}

const runall = fs.readFileSync(RUNALL, 'utf8');

// ឈ្មោះ checker ដែល `run-all.sh` រត់ — ទាំងក្នុងរង្វិលជុំ `for t in …`
// និងទាំងជាបន្ទាត់ `run "…" node tools/audit-tools/x.js` ដាច់ដោយឡែក
function runnableNames(source, withExtensions = false) {
    const text = source.replace(/^\s*#.*$/gm, '');
    const names = new Set();
    for (const m of text.matchAll(/for t in ([\s\S]*?); do([\s\S]*?)\bdone\b/g)) {
        const command = /^\s*run\s+"\$t"\s+node\s+"tools\/audit-tools\/\$t\.([cm]?js)"(?=\s|$)/m.exec(m[2]);
        if (!command) continue;
        for (const name of m[1].split(/\s+/)) {
            if (/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(name)) names.add(name + (withExtensions ? '.' + command[1] : ''));
        }
    }
    for (const m of text.matchAll(/^\s*(?:run\s+"[^"]*"\s+|(?:[A-Z0-9_]+="[^"]*"\s+)*)(?:runall_owned\s+)?node\s+tools\/audit-tools\/([A-Za-z0-9._/-]+)\.([cm]?js)(?=\s|$)/gm)) names.add(m[1] + (withExtensions ? '.' + m[2] : ''));
    return names;
}
const baselineAt = runall.search(/if \[ -n "\$BASE" \]/);
const mainSection = baselineAt === -1 ? runall : runall.slice(0, baselineAt);
const baselineSection = baselineAt === -1 ? '' : runall.slice(baselineAt);
const runNames = runnableNames(mainSection);
function externalWiringFailures(normal, baseline) {
    const active = (source) => source.replace(/^\s*#.*$/gm, '');
    const failures = [];
    if (!/^\s*run\s+"[^"]*"\s+node\s+tools\/audit-tools\/zto-import\/test\.js(?=\s|$)/m.test(active(normal))) failures.push('tools/audit-tools/zto-import/test.js (normal)');
    const base = active(baseline);
    const selected = /^\s*ZTO_IMPORT_BASE="\$BASE\/tools\/zto-import"\s*$/m.test(base)
        && /^\s*\[ -d "\$ZTO_IMPORT_BASE" \] \|\| ZTO_IMPORT_BASE="\$BASE\/zto-import"\s*$/m.test(base);
    if (!selected || !/^\s*ZTO_IMPORT_APP_DIR="\$ZTO_IMPORT_BASE"\s+node\s+tools\/audit-tools\/zto-import\/test\.js(?=\s|$)/m.test(base)) failures.push('tools/audit-tools/zto-import/test.js (baseline)');
    return failures;
}
// ⛔ `$BASE` = root វាស់របស់ baseline (គ្មាន `ZoeW/src`) ៖ checker ដែលវាស់ **ប្រភព repo** (root របស់វាដើរតាម `ZOE_REPO_ROOT` ក្នុង
// ការរត់ធម្មតា ៖ checker SDK emu ដែល build `ZoeW/src`) ត្រូវចង្អុលទៅប្រភព baseline `$IMPORTPAIRED_BASE_SOURCE` វិញ — បើមិនដូច្នោះ BASE
// ធ្លាក់ព្រោះ «រកប្រភពមិនឃើញ» មិនមែនព្រោះកំហុស។ ការទទួល `$IMPORTPAIRED_BASE_SOURCE` ដេរីវេពីប្រភព checker មិនមែនបញ្ជីដៃ។
function wiringFailures(entries, normal, baseline, sourceRooted = new Set()) {
    const names = runnableNames(normal, true);
    const activeBaseline = baseline.replace(/^\s*#.*$/gm, '');
    const failures = [];
    for (const [file, env] of entries) {
        const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const root = sourceRooted.has(file) ? '\\$(?:BASE|IMPORTPAIRED_BASE_SOURCE)' : '\\$BASE';
        if (!names.has(file)) failures.push(file + ' (normal)');
        if (!new RegExp('^\\s*(?:[A-Z0-9_]+="[^"\\n]*"\\s+)*' + env + '="' + root + '"\\s+(?:runall_owned\\s+)?node\\s+tools/audit-tools/' + escaped + '(?=\\s|$)', 'm').test(activeBaseline)) failures.push(file + ' (baseline)');
    }
    return failures;
}

// ⛔ ឯកសារស្រមោលរបស់ `exit-code-integrity.js` (`.tmp-poison-*`) មិនមែនជា
// checker ទេ — បើវាត្រូវរាប់ នោះការរត់ស្របគ្នា ២ នឹងរាយការធ្លាក់ក្លែងក្លាយ។
const topCheckers = fs.readdirSync(TOOLS)
    .filter((f) => /\.m?js$/.test(f) && !NOT_CHECKERS.has(f) && !f.startsWith('.tmp-poison-'))
    .sort();

// ⛔ checker `emu/*` ក៏ជា checker ដែល `run-all.sh` រត់ដែរ (ផ្នែក emulator · lane `emu`) ➜ ផ្នែក ១ · ២ · ៣ · ៤ · ៨ ត្រូវវាស់វា
// ដូច checker ថតកំពូល។ ជំនាន់មុនអានតែ `readdirSync(TOOLS)` ➜ checker emu ២១ មិនដែលត្រូវបានពិនិត្យ `*_APP_DIR` · ការភ្ជាប់ BASE ·
// probe ថតទទេ · សញ្ញា SKIP ទេ (វាស់បាន ៖ checker SDK ៥ គ្មាន BASE · `restore-deadlock` ឆ្លើយ tree ទទេដោយ SKIP «emulator មិនបាន»)។
// បញ្ជីដេរីវេពី `run-all.sh` (ឈ្មោះ `emu/<x>` ក្នុងផ្នែករត់ធម្មតា) ➜ ឯកសារ `emu/*.js` ដែលមិនរត់ និងមិនមានក្នុងបញ្ជីខាងក្រោម ➜ ធ្លាក់
// (មិនរំលងស្ងាត់ៗ)។ ⛔ រាល់ធាតុមានហេតុផល ហើយហេតុផលនោះត្រូវបានវាស់ (helper ត្រូវមាន checker emu require · កូនត្រូវមានឪពុកដែលរត់)។
const EMU = path.join(TOOLS, 'emu');
const EMU_HELPERS = new Map([
    ['ns.js', 'namespace helper `emuNamespace()` (ផ្នែក ៦ វាស់ឥរិយាបថវា)'],
    ['supabase-fake-server.js', 'harness PostgREST/GoTrue ក្លែង (គ្មានការអះអាង)'],
    ['supabase-pg-owned.js', 'harness Postgres ពិត (គ្មានការអះអាង)']
]);
const EMU_CHILDREN = new Map([
    ['import-paired-sdk-test.js', 'import-paired-ci-runner.js']
]);
let emuFiles = [];
try { emuFiles = fs.readdirSync(EMU).filter((f) => /\.m?js$/.test(f) && !f.startsWith('.tmp-poison-')).sort(); } catch (e) {}
const emuRun = emuFiles.filter((f) => runNames.has('emu/' + f.replace(/\.m?js$/, '')));
const emuChildren = emuFiles.filter((f) => EMU_CHILDREN.has(f) && !emuRun.includes(f));
const emuCheckers = emuRun.concat(emuChildren).map((f) => 'emu/' + f);
const isEmu = (f) => f.startsWith('emu/');
const checkers = topCheckers.concat(emuCheckers);

console.log('=== ១. រាល់ checker ត្រូវអាចចង្អុលទៅ tree ផ្សេងបាន (`*_APP_DIR`) ===');
const envOf = new Map();
const missingEnv = [];
for (const f of checkers) {
    const src = fs.readFileSync(path.join(TOOLS, f), 'utf8');
    const m = src.match(/process\.env\.([A-Z0-9_]+_APP_DIR)/);
    if (m) envOf.set(f, m[1]);
    else missingEnv.push(f);
}
if (missingEnv.length) bad('checker ' + missingEnv.length + ' គ្មាន `*_APP_DIR` ➜ បញ្ជាក់មិនបានថាវាមិនទទេ',
    missingEnv.join(', '));
else ok('checker ទាំង ' + checkers.length + ' មាន `*_APP_DIR` override');

console.log('\n=== ១ខ. checker `emu/*` ៖ បញ្ជីដេរីវេពី run-all.sh (គ្មានឯកសារណារំលងស្ងាត់ៗ) ===');
{
    const named = [...runNames].filter(isEmu).flatMap((name) => {
        const base = name.slice(4);
        const matches = emuFiles.filter(file => file.replace(/\.m?js$/, '') === base);
        return matches.length ? matches : [base + '.js'];
    });
    const ghost = named.filter((f) => !emuFiles.includes(f)).map((f) => 'emu/' + f);
    const orphan = emuFiles.filter((f) => !emuRun.includes(f) && !EMU_HELPERS.has(f) && !EMU_CHILDREN.has(f)).map((f) => 'emu/' + f);
    const sources = new Map();
    let emuNames = [];
    try { emuNames = fs.readdirSync(EMU).filter((f) => /\.c?js$/.test(f) && !f.startsWith('.tmp-poison-')); } catch (e) {}
    for (const f of emuNames) { try { sources.set(f, fs.readFileSync(path.join(EMU, f), 'utf8')); } catch (e) {} }
    const requiredBy = (helper) => [...sources].filter(([f, src]) => f !== helper
        && new RegExp("require\\(\\s*['\"]\\./" + helper.replace(/\.js$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "(?:\\.js)?['\"]").test(src)).map(([f]) => f);
    const helperProblems = [...EMU_HELPERS.keys()].filter((f) => !emuFiles.includes(f) || emuRun.includes(f) || !requiredBy(f).length)
        .map((f) => 'emu/' + f + (!emuFiles.includes(f) ? ' (បាត់)' : emuRun.includes(f) ? ' (run-all រត់វា ➜ វាជា checker)' : ' (គ្មាន checker emu require)'));
    const childProblems = [...EMU_CHILDREN].filter(([child, parent]) => !emuFiles.includes(child) || emuRun.includes(child)
        || !emuRun.includes(parent) || !String(sources.get(parent) || '').includes(child))
        .map(([child, parent]) => 'emu/' + child + ' ➜ emu/' + parent);
    if (emuFiles.length < 1 || emuRun.length < 1) bad('ជាន់អប្បបរមា៖ run-all រត់ checker emu/ >= 1', { files: emuFiles.length, run: emuRun.length });
    else ok('ជាន់អប្បបរមា៖ run-all រត់ checker emu/ ' + emuRun.length + ' · កូន ' + emuChildren.length + ' · helper ' + EMU_HELPERS.size);
    if (ghost.length) bad('⛔ run-all ហៅ checker emu/ ដែលគ្មានឯកសារ', ghost.join(', '));
    else ok('រាល់ checker emu/ ដែល run-all ហៅ មានឯកសារពិត');
    if (orphan.length) bad('⛔ ឯកសារ emu/ ' + orphan.length + ' មិនរត់ក្នុង run-all ហើយមិនមែន helper/កូនដែលមានហេតុផល', orphan.join(', '));
    else ok('រាល់ឯកសារ emu/*.js ជា checker ដែល run-all រត់ ឬ helper/កូនដែលមានហេតុផល');
    if (helperProblems.length || childProblems.length) bad('⛔ បញ្ជី helper/កូន emu/ ត្រូវតែពិត (មាន · មិនរត់ផ្ទាល់ · មានអ្នកប្រើ)', helperProblems.concat(childProblems).join(', '));
    else ok('បញ្ជី helper/កូន emu/ ពិតទាំងអស់ (គ្មានធាតុងាប់)');
}

console.log('\n=== ១គ. តេស្ត `.cjs` · `.mjs` ៖ ឯកសារនីមួយៗមានអ្នករត់ពិត ===');
// ⛔ ផ្នែក ១ និង ១ខ អានតែ `.js`/`.mjs` ក្នុងថតកំពូល និង `.js` ក្នុង `emu/` ➜ តេស្ត `.cjs` ដែលគ្មានអ្នកហៅ មិនដែលរត់ ហើយគ្មានអ្នកណាប្រាប់។
// អ្នករត់ = workflow · `run-all.sh` · script របស់ package · checker ឬតេស្តផ្សេងដែលដាក់ឈ្មោះវាក្នុង string (មិនមែនក្នុង comment)។
{
    const MANUAL_PROOFS = new Map([
        ['emu/firebase-business-audit-rules-test.cjs', 'ភស្តុតាងដាច់ដោយឡែករបស់ candidate audit Firebase ដែលមិន deploy (ជួររបស់វាក្នុង README) · runtime របស់ candidate មាន job CI ផ្ទាល់']
    ]);
    const isModuleTest = (rel) => /(?:test|check|controls)\.[cm]js$/.test(rel);
    const callsIt = (rel, text) => {
        const name = rel.split('/').pop().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const code = text.replace(/^\s*(?:\/\/|#|\*|\/\*).*$/gm, '');
        return new RegExp('[\'"`/ ]' + name + '(?=[\'"`\\s\\\\]|$)', 'm').test(code);
    };
    const orphans = (tests, runners) => tests.filter((rel) => !runners.some(([name, text]) => !name.endsWith(rel) && callsIt(rel, text)));
    const at = 'tools/audit-tools/';
    const probe = orphans(['a-test.cjs', 'b.test.mjs', 'emu/c-controls.cjs', 'd-test.cjs'], [
        ['tools/audit-tools/run-all.sh', 'run "a" node ' + at + 'a-test.cjs\n# node ' + at + 'd-test.cjs\n'],
        ['tools/audit-tools/x-test.js', "spawn('node', [path.join(__dirname, 'emu/c-controls.cjs')]);\n// 'd-test.cjs'\n"],
        ['tools/audit-tools/d-test.cjs', "require('./d-test.cjs');\n"]
    ]);
    if (probe.join() !== 'b.test.mjs,d-test.cjs') bad('⛔ reverse probe ៖ រកតេស្តគ្មានអ្នករត់ខុស', probe.join(', '));
    else ok('reverse probe ៖ តេស្តគ្មានអ្នករត់ ២ ត្រូវបានរាយ (comment និងការហៅខ្លួនឯងមិនរាប់)');

    const repo = [path.resolve(TOOLS, '../..'), process.env.ZOE_REPO_ROOT ? path.resolve(process.env.ZOE_REPO_ROOT) : null]
        .filter(Boolean).reverse().find((dir) => fs.existsSync(path.join(dir, 'tools/audit-tools/zoew/tests'))) || path.resolve(TOOLS, '../..');
    const tools = path.join(repo, 'tools/audit-tools');
    const files = [];
    const collect = (dir) => {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        for (const entry of entries) {
            if (entry.name === 'node_modules' || entry.name.startsWith('.tmp-poison-')) continue;
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) collect(file); else if (/\.(?:[cm]?js|tsx?|sh)$/.test(entry.name)) files.push(file);
        }
    };
    collect(tools);
    const runners = files.filter((file) => path.basename(file) !== 'checker-coverage.js');
    try { for (const name of fs.readdirSync(path.join(repo, '.github/workflows'))) runners.push(path.join(repo, '.github/workflows', name)); } catch (e) {}
    for (const name of ['ZoeW/package.json', 'supabase/package.json']) if (fs.existsSync(path.join(repo, name))) runners.push(path.join(repo, name));
    const tests = files.map((file) => path.relative(tools, file).split(path.sep).join('/')).filter(isModuleTest).sort();
    const texts = runners.map((file) => [path.relative(repo, file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')]);
    const lonely = orphans(tests, texts);
    const strangers = lonely.filter((rel) => !MANUAL_PROOFS.has(rel));
    const dead = [...MANUAL_PROOFS.keys()].filter((rel) => tests.length && !lonely.includes(rel));
    if (tests.length < 15 || texts.length < 100) bad('ជាន់អប្បបរមា ៖ តេស្ត .cjs/.mjs >= 15 · អ្នករត់ >= 100', { tests: tests.length, runners: texts.length });
    else ok('ជាន់អប្បបរមា ៖ តេស្ត .cjs/.mjs ' + tests.length + ' · ឯកសារដែលអាចហៅវា ' + texts.length);
    if (strangers.length) bad('⛔ តេស្ត .cjs/.mjs ' + strangers.length + ' គ្មានអ្នករត់ ➜ វាមិនដែលវាស់អ្វីទេ', strangers.join(', '));
    else ok('រាល់តេស្ត .cjs/.mjs មានអ្នករត់ (លើកលែងដោយហេតុផល ' + MANUAL_PROOFS.size + ')');
    if (dead.length) bad('⛔ ការលើកលែងនៃភស្តុតាងដាច់ដោយឡែក លែងចាំបាច់', dead.join(', '));
    else ok('ការលើកលែងនីមួយៗនៅមានឯកសារ ហើយគ្មានអ្នករត់ពិត');
}

console.log('\n=== ២. រាល់ checker ត្រូវរត់ធម្មតា និងមាន baseline override ===');
const wiredEntries = new Map([...envOf].filter(([f]) => !(isEmu(f) && EMU_CHILDREN.has(f.slice(4)))));
const sourceRooted = new Set([...wiredEntries.keys()].filter((f) => /process\.env\.ZOE_REPO_ROOT\b/.test(fs.readFileSync(path.join(TOOLS, f), 'utf8'))));
const notWired = wiringFailures(wiredEntries, mainSection, baselineSection, sourceRooted).concat(externalWiringFailures(mainSection, baselineSection));
if (notWired.length) bad('checker ដែលខ្វះការភ្ជាប់ក្នុង run-all.sh',
    notWired.join(', '));
else ok('រាល់ checker រត់ក្នុងផ្នែកធម្មតា និង baseline ដោយ override របស់ខ្លួន');
{
    const entries = new Map([['fixture-test.js', 'FIXTURE_APP_DIR']]);
    const normal = 'run "fixture" node tools/audit-tools/fixture-test.js';
    const baseline = 'FIXTURE_APP_DIR="$BASE" node tools/audit-tools/fixture-test.js';
    const cases = [
        ['ការភ្ជាប់ពេញលេញត្រូវឆ្លង', normal, baseline, 0],
        ['owned BASE wrapper ត្រឹមត្រូវត្រូវឆ្លង', normal, baseline.replace(' node ', ' runall_owned node '), 0],
        ['owned BASE មិនជំនួស normal', '', baseline.replace(' node ', ' runall_owned node '), 1],
        ['owned BASE comment មិនមែនការរត់', normal, '# ' + baseline.replace(' node ', ' runall_owned node '), 1],
        ['owned BASE foreign override មិនត្រូវរាប់', normal, baseline.replace('FIXTURE_APP_DIR', 'FOREIGN_APP_DIR').replace(' node ', ' runall_owned node '), 1],
        ['wrapper ផ្សេងមិនអាចជំនួស owned API', normal, baseline.replace(' node ', ' foreign_wrapper node '), 1],
        ['owned wrapper ស្ទួនមិនមែន command ពិត', normal, baseline.replace(' node ', ' runall_owned runall_owned node '), 1],
        ['checker ដែលភ្លេចភ្ជាប់ត្រូវធ្លាក់', '', '', 2],
        ['baseline តែមួយមិនជំនួសការរត់ធម្មតា', '', baseline, 1],
        ['comment មិនអាចជំនួសការរត់ពិត', '# ' + normal, '# ' + baseline, 2],
        ['override របស់ checker ផ្សេងមិនត្រូវរាប់', normal, baseline.replace('fixture-test.js', 'other-test.js'), 1],
        ['ឯកសារបម្រុង .js.bak មិនមែន checker ពិត', normal + '.bak', baseline + '.bak', 2],
        ['ឯកសារបិទ .js-disabled មិនមែន checker ពិត', normal + '-disabled', baseline + '-disabled', 2],
        ['រង្វិលជុំ runner ត្រឹមត្រូវត្រូវឆ្លង', 'for t in fixture-test; do\nrun "$t" node "tools/audit-tools/$t.js"\ndone', baseline, 0],
        ['ការរាយឈ្មោះក្នុងរង្វិលជុំដែលមិនរត់មិនត្រូវរាប់', 'for t in fixture-test; do\ntrue\ndone', baseline, 1]
    ];
    for (const [label, main, base, expected] of cases) {
        const actual = wiringFailures(entries, main, base);
        if (actual.length === expected) ok(label); else bad(label, actual);
    }
    const emuEntries = new Map([['emu/fixture-test.js', 'FIXTURE_APP_DIR']]);
    const emuNormal = 'run "emu/fixture" node tools/audit-tools/emu/fixture-test.js --mode=a';
    const emuBase = 'FIXTURE_APP_DIR="$BASE" runall_owned node tools/audit-tools/emu/fixture-test.js';
    const sourceBase = 'OWNER_STATE="$RUNALL_OWNED_DIR" FIXTURE_APP_DIR="$IMPORTPAIRED_BASE_SOURCE" node tools/audit-tools/emu/fixture-test.js --mode=a';
    const emuCases = [
        ['checker emu/ ដែលភ្ជាប់ពេញលេញត្រូវឆ្លង', emuNormal, emuBase, new Set(), 0],
        ['checker emu/ គ្មាន BASE ត្រូវធ្លាក់', emuNormal, '', new Set(), 1],
        ['checker emu/ ដែលវាស់ប្រភព ៖ BASE ប្រភព + env នាំមុខត្រូវឆ្លង', emuNormal, sourceBase, new Set(['emu/fixture-test.js']), 0],
        ['checker emu/ មិនវាស់ប្រភព ៖ BASE ប្រភពមិនជំនួស root វាស់', emuNormal, sourceBase, new Set(), 1],
        ['checker emu/ ៖ ឈ្មោះ checker ថតកំពូលដូចគ្នាមិនជំនួស', emuNormal.replace('emu/fixture-test', 'fixture-test'), emuBase.replace('emu/fixture-test', 'fixture-test'), new Set(), 2]
    ];
    for (const [label, main, base, rooted, expected] of emuCases) {
        const actual = wiringFailures(emuEntries, main, base, rooted);
        if (actual.length === expected) ok(label); else bad(label, actual);
    }
}
const missingCliGuards = [...CLI_GUARDS].filter(([file, guard]) =>
    !fs.existsSync(path.join(TOOLS, file)) || !checkers.includes(guard) || !runNames.has(guard.replace(/\.js$/, '')));
if (missingCliGuards.length) bad('CLI ត្រូវមាន fixture checker ដែលរត់ក្នុង suite', missingCliGuards);
else ok('CLI ដែលទាមទារ dump ត្រូវបានយាមដោយ fixture checker ពិត មិនរាប់ usage exit ជាភស្តុតាង');
{
    const normal = 'run "tools/audit-tools/zto-import/test.js" node tools/audit-tools/zto-import/test.js';
    const baseline = 'ZTO_IMPORT_BASE="$BASE/tools/zto-import"\n[ -d "$ZTO_IMPORT_BASE" ] || ZTO_IMPORT_BASE="$BASE/zto-import"\nZTO_IMPORT_APP_DIR="$ZTO_IMPORT_BASE" node tools/audit-tools/zto-import/test.js';
    const cases = [[normal, baseline, 0], ['', baseline, 1], [normal, '', 1],
        ['# ' + normal, baseline.split('\n').map(line => '# ' + line).join('\n'), 2], ['echo ' + normal, baseline, 1],
        [normal + '.bak', baseline + '.bak', 2], [normal, baseline.replace('$BASE/zto-import', '$BASE'), 1], [normal, baseline.replace('$BASE/tools/zto-import', '$BASE'), 1], [normal, baseline.replace('$ZTO_IMPORT_BASE" node', '$BASE" node'), 1]];
    const mismatches = cases.filter(([main, base, count]) => externalWiringFailures(main, base).length !== count);
    if (mismatches.length) bad('ការភ្ជាប់ checker ខាងក្រៅត្រូវវាស់ការរត់ពិត និង baseline ត្រឹមត្រូវ', mismatches);
    else ok('ការភ្ជាប់ checker ខាងក្រៅ៖ ករណីត្រឹមត្រូវ និងការបំបែក ៩ ករណីត្រូវបានស្គាល់');
    const missing = EXTERNAL_CHECKERS.filter(({ f, env }) => {
        try { return !fs.readFileSync(path.join(TOOLS, f), 'utf8').includes('process.env.' + env); }
        catch (_) { return true; }
    });
    if (missing.length) bad('checker ខាងក្រៅត្រូវមានឯកសារ និង override ដែលប្រើបាន', missing);
    else ok('checker ខាងក្រៅមានឯកសារ និង override សម្រាប់ការរត់លើថតទទេ');
}

function workflowRunsAll(source) {
    const lines = source.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(/^(\s*)(-\s+)?run:\s*(.*?)\s*$/);
        if (!match) continue;
        let script = match[3];
        if (/^[|>][+-]?(?:\s*#.*)?$/.test(script)) {
            const indent = match[1].length + (match[2] || '').length;
            const body = [];
            for (let j = i + 1; j < lines.length; j++) {
                if (!lines[j].trim()) { body.push(''); continue; }
                if (lines[j].match(/^\s*/)[0].length <= indent) break;
                body.push(lines[j].trim());
            }
            script = body.join(script[0] === '>' ? ' ' : '\n');
        }
        let pipefail = false;
        for (const command of script.split(/\r?\n/)) {
            if (/^[ \t]*set[ \t]+-o[ \t]+pipefail[ \t]*(?:#.*)?$/.test(command)) pipefail = true;
            if (/^[ \t]*set[ \t]+\+o[ \t]+pipefail[ \t]*(?:#.*)?$/.test(command)) pipefail = false;
            if (/^[ \t]*bash[ \t]+tools\/audit-tools\/run-all\.sh[ \t]*(?:#.*)?$/.test(command)) return true;
            // បំពង់ log ត្រូវរក្សាសាលក្រម runner មុននឹងរាប់ជាការរត់ suite ពិត។
            if (pipefail && /^[ \t]*bash[ \t]+tools\/audit-tools\/run-all\.sh[ \t]+2>&1[ \t]*\|[ \t]*tee[ \t]+"\$AUDIT_LOG"[ \t]*(?:#.*)?$/.test(command)) return true;
        }
    }
    return false;
}

function ciCheckerNames(source) {
    const names = new Set(), lines = source.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const match = lines[i].match(/^(\s*)(-\s+)?run:\s*(.*?)\s*$/);
        if (!match) continue;
        let script = match[3];
        if (/^[|>][+-]?(?:\s*#.*)?$/.test(script)) {
            const indent = match[1].length + (match[2] || '').length, body = [];
            for (let j = i + 1; j < lines.length; j++) {
                if (!lines[j].trim()) { body.push(''); continue; }
                if (lines[j].match(/^\s*/)[0].length <= indent) break;
                body.push(lines[j].trim());
            }
            script = body.join(script[0] === '>' ? ' ' : '\n');
        } else if (/^(['"])[\s\S]*\1$/.test(script)) script = script.slice(1, -1);
        for (const command of script.split(/\r?\n/)) {
            const call = command.match(/^\s*(?:[A-Z0-9_]+=(?:"[^"]*"|'[^']*'|[^\s]+)\s+)*node\s+(["']?)(?:\.\/)?tools\/audit-tools\/(?<file>[A-Za-z0-9._/-]+\.[cm]?js)\1(?=\s|$|[;&|])/);
            if (call) names.add(call.groups.file);
        }
    }
    return names;
}

// This supplemental job installs only the optional candidate package. Normal
// Spark provisioning/run-all must not install Cloud Functions dependencies.
// Keep the exception exact; all other CI-only .js/.mjs/.cjs checkers still fail.
function firebaseAuditCandidateContract(source, pkg, lock) {
    const markers = [...source.matchAll(/^  firebase-audit-candidate:[ \t]*$/gm)];
    if (markers.length !== 1 || !/^jobs:[ \t]*$/m.test(source.slice(0, markers[0].index))) return false;
    const remaining = source.slice(markers[0].index + markers[0][0].length);
    const end = remaining.search(/^  [A-Za-z0-9_-]+:[ \t]*$/m);
    const lines = (end < 0 ? remaining : remaining.slice(0, end)).split(/\r?\n/)
        .filter(line => line.trim() && !/^\s*#/.test(line))
        .map(line => /^    name: /.test(line) ? '    name: <label>'
            : /^      - name: /.test(line) ? '      - name: <label>' : line.replace(/\s+$/, ''));
    const expected = [
        '    name: <label>',
        '    needs: ci-config',
        "    if: (vars.ZOE_RUNNER_MODE == 'github' || github.event.repository.private == true) && (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) && !(github.event_name == 'workflow_dispatch' && inputs.multishop_scale)",
        "    runs-on: ${{ fromJSON(vars.ZOE_RUNNER_MODE == 'github' && '[\"ubuntu-latest\"]' || '[\"self-hosted\",\"Linux\",\"X64\",\"wsl-zoe-audit\"]') }}",
        '    timeout-minutes: 10',
        '    steps:',
        '      - uses: actions/checkout@v7',
        '      - uses: actions/setup-node@v7',
        '        with:',
        "          node-version: '22'",
        '          package-manager-cache: false',
        '          cache: npm',
        '          cache-dependency-path: tools/firebase-provision/business-audit-functions/package-lock.json',
        '      - name: <label>',
        '        run: npm ci --prefix tools/firebase-provision/business-audit-functions --ignore-scripts --no-fund',
        '      - name: <label>',
        '        run: npm audit --prefix tools/firebase-provision/business-audit-functions --omit=dev --audit-level=high',
        '      - name: <label>',
        '        run: node tools/audit-tools/firebase-business-audit-runtime-test.cjs'
    ];
    if (JSON.stringify(lines) !== JSON.stringify(expected)) return false;
    if (!pkg || pkg.name !== 'zoe-business-audit-functions' || pkg.private !== true || pkg.main !== 'index.cjs' || pkg.engines?.node !== '22'
        || !lock || lock.lockfileVersion !== 3 || lock.packages?.['']?.engines?.node !== '22') return false;
    const versions = { 'firebase-admin': '14.7.0', 'firebase-functions': '7.4.1' };
    if (Object.keys(pkg.dependencies || {}).length !== 2 || Object.keys(lock.packages[''].dependencies || {}).length !== 2) return false;
    return Object.entries(versions).every(([name, version]) => pkg.dependencies[name] === version
        && lock.packages[''].dependencies[name] === version && lock.packages['node_modules/' + name]?.version === version
        && /^sha512-[A-Za-z0-9+/]+=*$/.test(lock.packages['node_modules/' + name]?.integrity || ''));
}

function ciUnscheduledCheckers(source, normalScripts, pkg, lock) {
    const candidate = firebaseAuditCandidateContract(source, pkg, lock);
    return [...ciCheckerNames(source)].filter(name => !normalScripts.has(name)
        && !(name === 'firebase-business-audit-runtime-test.cjs' && candidate));
}

console.log('\n=== ២ខ. CI មិនត្រូវរត់ checker ដែល `run-all.sh` មិនរត់ ===');
// ⛔ ថ្នាក់កំហុស៖ **checker ដែលរស់តែក្នុង CI**។ `run-all.sh` ជាការត្រួតពិនិត្យ
// ដែលអ្នកអភិវឌ្ឍន៍រត់មុន push — បើ CI រត់អ្វីមួយបន្ថែម នោះការប្តូរដែលធ្វើឲ្យ
// checker នោះខូច **បង្ហាញជាបៃតងនៅមូលដ្ឋាន រួចក្រហមនៅ CI ក្រោយ push**។
//
// 🔴 កើតឡើងពិតក្នុងកំណែ 2.20.1៖ `emu/crud-rules-flow.js` រត់តែក្នុង CI ➜
// ការបន្ថែមថេរថ្មីក្នុង `app.js` ធ្វើឲ្យ sandbox របស់វាបោះ `ReferenceError`
// ➜ `33 ok, 10 fail` នៅ CI ខណៈ `run-all.sh` នៅមូលដ្ឋាន **បៃតងទាំង ៩៥**។
//
// ការជួសជុលមិនមែនត្រឹមតែការកែ sandbox នោះទេ — វាជាការធានាថា **អ្វីដែល CI
// រត់ ត្រូវរត់នៅមូលដ្ឋានដែរ** (គ្មាន emulator ➜ SKIP ស្អាត; CI ដាក់
// `CRUD_FLOW_STRICT=1` ដែលធ្វើឲ្យ SKIP នោះក្លាយជាការធ្លាក់)។
{
    const wf = path.join(TOOLS, '../..', '.github', 'workflows', 'audit.yml');
    if (!fs.existsSync(wf)) {
        bad('រកឃើញ .github/workflows/audit.yml', 'គ្មានឯកសារ ➜ បញ្ជាក់មិនបានថា CI និងមូលដ្ឋានស៊ីគ្នា');
    } else {
        const ciText = fs.readFileSync(wf, 'utf8');
        const ciCheckers = ciCheckerNames(ciText);
        // ជាន់អប្បបរមា — CI ដែលមិនរត់អ្វីសោះ មិនត្រូវបៃតងស្ងាត់ៗ ៖ `bash tools/audit-tools/run-all.sh` (បញ្ជីពេញ · ផ្នែកនៃ matrix
        // ផ្ទៀងដោយ runall-runner-test) ឬ checker ផ្ទាល់ >= ៣
        const ciRunsAll = workflowRunsAll(ciText);
        if (!ciRunsAll && ciCheckers.size < 3) {
            bad('ជាន់អប្បបរមា៖ CI រត់ run-all.sh ឬ checker >= ៣', 'រកឃើញ ' + ciCheckers.size);
        } else {
            ok('ជាន់អប្បបរមា៖ CI រត់ ' + (ciRunsAll ? 'run-all.sh' : '') + (ciCheckers.size ? ' + checker ' + ciCheckers.size : ''));
        }
        // ⛔ ពិនិត្យតែ **ផ្នែករត់ធម្មតា** — ផ្នែក baseline (`if [ -n "$BASE" ]`)
        // រត់តែពេលមាន argument ដូច្នេះការលេចត្រឹមទីនោះ **មិនធានាថា checker
        // នោះរត់ក្នុងការហៅធម្មតាទេ** ➜ ចន្លោះនៅដដែល។
        // ⛔ ត្រូវអាន **ទាំង ២ ទម្រង់** ដូច `runNames` ខាងលើ — រង្វិលជុំ
        // `for t in …; do` និងបន្ទាត់ `node tools/audit-tools/x.js` ដាច់ដោយឡែក។
        // ការអានតែទម្រង់ទី ២ ធ្វើឲ្យ checker ភាគច្រើន (ដែលហៅតាមរង្វិលជុំ)
        // ត្រូវរាយខុសថា «រត់តែក្នុង CI»។
        let candidatePkg, candidateLock;
        try {
            const candidateRoot = path.join(TOOLS, '../firebase-provision/business-audit-functions');
            candidatePkg = JSON.parse(fs.readFileSync(path.join(candidateRoot, 'package.json'), 'utf8'));
            candidateLock = JSON.parse(fs.readFileSync(path.join(candidateRoot, 'package-lock.json'), 'utf8'));
        } catch (_) {}
        const mainNames = runnableNames(mainSection, true);
        if (/^  firebase-audit-candidate:/m.test(ciText)) {
            if (firebaseAuditCandidateContract(ciText, candidatePkg, candidateLock)) ok('Optional Firebase audit runtime CI job has the exact reviewed dependency/execution contract');
            else bad('Optional Firebase audit runtime CI contract changed', 'Node22, pinned package/lock, ignored lifecycle scripts, vulnerability audit and exact checker command are required');
        }
        const ciOnly = ciUnscheduledCheckers(ciText, mainNames, candidatePkg, candidateLock);
        if (ciOnly.length) bad('⛔ checker ' + ciOnly.length + ' រត់តែក្នុង CI ➜ ការខូចមិនលេចនៅមូលដ្ឋាន',
            ciOnly.join(', '));
        else ok('CI checkers មាន normal run-all registration ឬ exact optional Firebase candidate job contract');
    }
}
{
    const cases = [
        ['run មួយបន្ទាត់', '  run: bash tools/audit-tools/run-all.sh', true],
        ['run literal block', '  run: |\n    export RUNALL_ONLY=""\n    bash tools/audit-tools/run-all.sh', true],
        ['step run shorthand', '  - run: bash tools/audit-tools/run-all.sh', true],
        ['បំពង់ log រក្សាសាលក្រម', '  run: |\n    set -o pipefail\n    bash tools/audit-tools/run-all.sh 2>&1 | tee "$AUDIT_LOG"', true],
        ['បំពង់ log គ្មាន pipefail', '  run: bash tools/audit-tools/run-all.sh 2>&1 | tee "$AUDIT_LOG"', false],
        ['បិទ pipefail មុនរត់', '  run: |\n    set -o pipefail\n    set +o pipefail\n    bash tools/audit-tools/run-all.sh 2>&1 | tee "$AUDIT_LOG"', false],
        ['បំពង់ log លាក់សាលក្រម', '  run: |\n    set -o pipefail\n    bash tools/audit-tools/run-all.sh 2>&1 | tee "$AUDIT_LOG" || true', false],
        ['comment មិនមែន run', '  # run: bash tools/audit-tools/run-all.sh', false],
        ['block comment មិនមែន command', '  run: |\n    # bash tools/audit-tools/run-all.sh', false],
        ['echo មិនមែន command', '  run: |\n    echo bash tools/audit-tools/run-all.sh', false],
        ['env មិនមែន run block', '  run: echo ready\n  env:\n    SCRIPT: bash tools/audit-tools/run-all.sh', false],
        ['run block បន្ទាប់ដាច់', '  run: |\n    echo ready\n  name: |\n    bash tools/audit-tools/run-all.sh', false],
        ['script បម្រុងមិនមែន runner', '  run: bash tools/audit-tools/run-all.sh.bak', false],
        ['folded block មិនបំបែក command', '  run: >\n    echo ready\n    bash tools/audit-tools/run-all.sh', false],
        ['literal block chomping', '  run: |-\n    bash tools/audit-tools/run-all.sh # suite', true],
        ['គ្មាន command', '  run: |\n    true', false]
    ];
    for (const [label, source, expected] of cases) {
        const actual = workflowRunsAll(source);
        if (actual === expected) ok('CI parser៖ ' + label); else bad('CI parser៖ ' + label, { expected, actual });
    }
}

console.log('\n=== ៣. checker មិនត្រូវបញ្ឈប់ខ្លួនពេលរកឈ្មោះ function មិនឃើញ ===');
// ការបញ្ឈប់បែបនោះបិទបាំងការអះអាងឥរិយាបថទាំងអស់ខាងក្រោម ➜ tree មុនកែ
// បង្ហាញកំហុសតែ ១ ជំនួសឲ្យការធ្លាក់ពិតដែលប្រាប់ថា *អ្វី* ខូច។
const HARD_EXIT = /មិនមានក្នុង app\.js[\s\S]{0,200}?process\.exit\(1\)/;
const hardExit = checkers.filter((f) => HARD_EXIT.test(fs.readFileSync(path.join(TOOLS, f), 'utf8')));
if (hardExit.length) bad('checker ' + hardExit.length + ' បញ្ឈប់ខ្លួនពេលរក function មិនឃើញ — ត្រូវ stub ជំនួស',
    hardExit.join(', '));
else ok('គ្មាន checker ណាបិទបាំងការអះអាងឥរិយាបថដោយការបញ្ឈប់មុនពេលទេ');

console.log('\n=== ៤. ថតទទេ ➜ គ្មាន checker ណាមួយអាចជោគជ័យបានទេ ===');
console.log('    (ការវាស់ឥរិយាបថពិត — រត់ checker នីមួយៗលើថតទទេ)');
const EMPTY_PROBE_CONCURRENCY = 12;

// ⛔ សញ្ញា SKIP ដូចចៅក្រម `run-all.sh` (`^\s*(SKIP|PARTIAL PASS)`) ៖ «SKIPPED» និង «PARTIAL PASS» ក៏មិនមែន PASS ដែរ។
const SKIP_LINE = /(^|\n)\s*(SKIP|PARTIAL PASS)/;
function probeCheckerOnEmpty(f, env, empty, withoutStrict) {
    return new Promise((resolve) => {
        const childEnv = Object.assign({}, process.env, { [env]: empty });
        if (withoutStrict) for (const key of Object.keys(childEnv)) if (/_STRICT$/.test(key)) delete childEnv[key];
        execFile(process.execPath, [path.join(TOOLS, f)], {
            env: childEnv,
            encoding: 'utf8',
            timeout: SLOW.has(f) ? 180000 : 90000,
            maxBuffer: 4 * 1024 * 1024
        }, (error, stdout, stderr) => {
            const output = String(stdout || '') + '\n' + String(stderr || '');
            const skipped = SKIP_LINE.test(output);
            resolve({ f, green: !error && !skipped, unmeasured: !error && skipped, timedOut: !!(error && error.killed) });
        });
    });
}

// ⛔ checker `emu/*` ភាគច្រើនភ្ជាប់ RTDB emulator មុនអាន tree ➜ គ្មាន emulator ➜ SKIP (exit 0) ដែល **មិនមែនការវាស់** ថាវាធ្លាក់លើ
// ថតទទេ។ ដូច្នេះ ៖ probe ម្តងមួយ (emulator តែមួយ ដូច lane `emu`) · គ្មាន emulator ➜ ដកទង់ `*_STRICT` ពី probe (ការខ្វះ emulator ចេញជា SKIP
// មិនមែន FAIL ក្លែងថា «ធ្លាក់លើថតទទេ») · probe ដែលបញ្ចប់ដោយ SKIP = **មិនទាន់វាស់** ➜ រាយឈ្មោះជាបន្ទាត់ SKIP (STRICT ➜ FAIL) · ព្យួរ ➜ FAIL។
// ក្នុង `run-all.sh` checker នេះរត់ក្នុង scope emulator ផ្ទាល់ (`runall_needs_rtdb`) ➜ probe emu វាស់ពិត។
const EMU_PORT = 9000;
function rtdbEmulatorAnswers() {
    return new Promise((resolve) => {
        const socket = require('net').connect({ host: '127.0.0.1', port: EMU_PORT });
        const done = (up) => { socket.destroy(); resolve(up); };
        socket.setTimeout(1000, () => done(false));
        socket.once('connect', () => done(true));
        socket.once('error', () => done(false));
    });
}

(async () => {
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-empty-'));
const greenOnEmpty = [];
let probed = 0;
const jobs = checkers.map((f) => ({ f, env: envOf.get(f) })).filter((job) => job.env).concat(EXTERNAL_CHECKERS);
const emuJobs = jobs.filter((job) => isEmu(job.f));
const poolJobs = jobs.filter((job) => !isEmu(job.f));
probed = jobs.length;
let nextJob = 0;
await Promise.all(Array.from({ length: Math.min(EMPTY_PROBE_CONCURRENCY, poolJobs.length) }, async () => {
    for (;;) {
        const index = nextJob++;
        if (index >= poolJobs.length) return;
        const job = poolJobs[index];
        const result = await probeCheckerOnEmpty(job.f, job.env, empty, false);
        if (result.green) greenOnEmpty.push(result.f);
    }
}));
const emulatorUp = emuJobs.length ? await rtdbEmulatorAnswers() : false;
const emuUnmeasured = [], emuTimedOut = [];
for (const job of emuJobs) {
    const result = await probeCheckerOnEmpty(job.f, job.env, empty, !emulatorUp);
    if (result.green) greenOnEmpty.push(result.f);
    if (result.unmeasured) emuUnmeasured.push(result.f);
    if (result.timedOut) emuTimedOut.push(result.f);
}
try { fs.rmSync(empty, { recursive: true, force: true }); } catch (e) {}

if (greenOnEmpty.length) {
    bad('checker ' + greenOnEmpty.length + '/' + probed + ' ជោគជ័យលើថតទទេ — ពួកវាមិនអាចធ្លាក់បានទេ',
        greenOnEmpty.join(', ')
        + '\n         ដំណោះស្រាយ៖ បន្ថែម **ជាន់អប្បបរមា** — អះអាងថា checker ពិតជាបានឃើញ'
        + '\n         ឯកសារ/ការប្រកាស/ការហៅ ក្នុងចំនួនអប្បបរមាមួយ មុននឹងអះអាងថា «ស្អាត»។');
} else {
    ok('checker ទាំង ' + probed + ' ធ្លាក់លើថតទទេ (រាល់ការអះអាងអវត្តមានមានជាន់អប្បបរមា)');
}
const strictProbe = process.env.RUNALL_STRICT === '1' || process.env.CRUD_FLOW_STRICT === '1';
if (!emuJobs.length) bad('ជាន់អប្បបរមា៖ probe checker emu/ លើថតទទេ >= 1', emuJobs.length);
else ok('probe checker emu/ ' + emuJobs.length + ' លើថតទទេ ម្តងមួយ (RTDB emulator ' + (emulatorUp ? 'ឆ្លើយ' : 'មិនឆ្លើយ ➜ probe គ្មានទង់ *_STRICT') + ')');
if (emuTimedOut.length) bad('⛔ probe ថតទទេរបស់ checker emu/ ' + emuTimedOut.length + ' ព្យួរ ➜ ការព្យួរ ≠ ការធ្លាក់លើថតទទេ', emuTimedOut.join(', '));
else ok('គ្មាន probe ថតទទេរបស់ checker emu/ ណាព្យួរ');
if (!emuUnmeasured.length) ok('រាល់ probe ថតទទេរបស់ checker emu/ វាស់បាន (គ្មាន SKIP)');
else if (strictProbe) bad('⛔ STRICT ៖ probe ថតទទេរបស់ checker emu/ ' + emuUnmeasured.length + ' បញ្ចប់ដោយ SKIP ➜ វាស់មិនបាន ≠ ធ្លាក់', emuUnmeasured.join(', '));
else console.log('SKIP — probe ថតទទេរបស់ checker emu/ ' + emuUnmeasured.length + ' បញ្ចប់ដោយ SKIP (ត្រូវការ RTDB emulator) ➜ មិនទាន់វាស់ ៖ ' + emuUnmeasured.join(', '));

console.log('\n=== ៥. ការសម្លាប់ `exit-code-integrity.js` មិនត្រូវធ្វើឲ្យ checker ខូច ===');
// ⛔ 🔴 ថ្នាក់អាក្រក់ជាងបៃតងក្លែងក្លាយ ៖ **ឧបករណ៍ audit ដែលខូចដោយស្ងាត់**។
// `exit-code-integrity.js` ពុលការអះអាងរបស់ checker នីមួយៗ ដើម្បីវាស់ថា
// ការធ្លាក់ឡើងដល់ exit code។ ជំនាន់មុនរបស់វាពុល **ឯកសារដើម** រួចពឹងលើ
// handler របស់ signal ដើម្បីស្តារ — តែរង្វិលជុំនោះហៅ `execFileSync` ដែល
// **ទប់ event loop** ➜ handler រត់មិនបាន ➜ `timeout -k 10` របស់
// `run-all.sh` បញ្ចប់ដោយ **SIGKILL** ➜ checker នៅពុលក្នុង working tree ➜
// `git commit -a` បន្ទាប់ ship checker ដែលបាក់។
//
// ការវាស់នេះជា **ឥរិយាបថ** មិនមែន grep ៖ ថត hash ➜ បើកដំណើរការ ➜
// **SIGKILL** កណ្តាលផ្លូវ ➜ hash ត្រូវនៅដដែលបេះបិទ។
if (process.env.EXITCODE_CHILD) {
    // ⛔ `exit-code-integrity.js` ពុល **ឯកសារនេះ** រួចរត់វា ដើម្បីវាស់ថា
    // ការធ្លាក់ឡើងដល់ exit code។ បើផ្នែកនេះបើកដំណើរការ
    // `exit-code-integrity.js` វិញ នោះកើតជា **រង្វិលជុំទៅវិញទៅមក**
    // (checker-coverage ➜ exit-code-integrity ➜ checker-coverage ➜ …) ➜
    // ដំណើរការស្ទួន · ពេលវេលាហួសពិដាន · និងឯកសារស្រមោលបន្សល់។
    // ក្នុងការរត់ជាកូន ការអះអាងទាំងអស់ត្រូវពុលឲ្យធ្លាក់ស្រាប់ ➜ ការរំលង
    // ត្រង់នេះមិនបាត់បង់ការវាស់អ្វីទេ។
    console.log('    (រំលង — កំពុងរត់ជាកូនរបស់ exit-code-integrity)');
} else {
    const crypto = require('crypto');
    const { spawn, execFileSync: runSync } = require('child_process');
    const snapshot = () => {
        const out = new Map();
        for (const dir of CHECKER_DIRS) {
            let names = [];
            try { names = fs.readdirSync(dir); } catch (e) { continue; }
            for (const n of names) {
                // ⛔ ឯកសារស្រមោលជាវត្ថុបណ្តោះអាសន្នដោយការរចនា — ការរាប់វា
                // ធ្វើឲ្យការបោសសំណល់របស់ការរត់មុន មើលទៅដូច «SIGKILL កែឯកសារ»
                // ➜ ការធ្លាក់ក្លែងក្លាយ (វាស់បានក្នុងជុំនេះ)។
                if (!/\.m?js$/.test(n) || n.startsWith('.tmp-poison-')) continue;
                const f = path.join(dir, n);
                try { out.set(f, crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')); } catch (e) {}
            }
        }
        return out;
    };
    const before = snapshot();
    // ជាន់អប្បបរមា ៖ ថតទទេ ➜ ការវាស់នេះមិនអះអាងអ្វីទេ
    if (before.size < 40) {
        bad('ជាន់អប្បបរមា៖ ថត hash checker >= ៤០', before.size);
    } else {
        const child = spawn(process.execPath, [path.join(TOOLS, 'exit-code-integrity.js')],
            { stdio: 'ignore', env: Object.assign({}, process.env, { EXITCODE_TIMEOUT_MS: '60000' }) });
        let killed = false;
        try {
            runSync(process.execPath, ['-e', 'setTimeout(()=>{},2500)'], { stdio: 'ignore' });
            process.kill(child.pid, 'SIGKILL');
            killed = true;
        } catch (e) {}
        try { runSync(process.execPath, ['-e', 'setTimeout(()=>{},700)'], { stdio: 'ignore' }); } catch (e) {}
        // ⛔ `exit-code-integrity` រត់ checker ពុលស្របគ្នា ក្រោម `timeout` (ម្ចាស់ក្រុម process របស់ខ្លួន) ➜ SIGKILL
        // របស់វាបន្សល់កូនកំព្រារហូតដល់ពិដាន ៦០ វិ. (វាស់បាន ៖ money-guardian ពុល + អ្នកយាមកូន ៤ ជាន់ដំណាក់កាលបន្ទាប់
        // របស់ run-all) ➜ សម្លាប់ក្រុម process ដែល cmdline មានស្រមោល `.tmp-poison-<pid កូន>-` តាម **PID ជាក់លាក់**
        // (មិនមែន `pkill -f` ៖ លំនាំនោះផ្គូផ្គង shell ខ្លួនឯង)។ Linux តែប៉ុណ្ណោះ (`/proc`) · ផ្សេង ➜ ពិដាន ៦០ វិ. នៅដដែល។
        const orphanTag = '.tmp-poison-' + child.pid + '-';
        let reaped = 0;
        let procs = [];
        try { procs = fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)); } catch (e) {}
        for (const pid of procs) {
            let cmd = '';
            try { cmd = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8'); } catch (e) { continue; }
            if (cmd.indexOf(orphanTag) === -1) continue;
            try { process.kill(-Number(pid), 'SIGKILL'); reaped++; }
            catch (e) { try { process.kill(Number(pid), 'SIGKILL'); reaped++; } catch (e2) {} }
        }
        if (reaped) console.log('    (សម្លាប់ checker ពុលកំព្រា ' + reaped + ' process ក្រោយ SIGKILL)');
        const after = snapshot();
        const changed = [];
        for (const [f, h] of before) if (after.get(f) !== h) changed.push(path.basename(f));
        const strays = [...after.keys()].filter((f) => !before.has(f) && !path.basename(f).startsWith('.tmp-poison-'));
        ok('បានសម្លាប់ `exit-code-integrity.js` កណ្តាលផ្លូវ (SIGKILL)');
        if (!killed) bad('សម្លាប់មិនបាន ➜ ការវាស់នេះមិនអះអាងអ្វីទេ');
        if (changed.length) bad('⛔ SIGKILL បន្សល់ checker ' + changed.length + ' ដែលត្រូវកែ — ការពុលត្រូវធ្វើលើឯកសារស្រមោល',
            changed.join(', '));
        else ok('⛔ SIGKILL មិនប៉ះឯកសារ checker ណាមួយសោះ (' + before.size + ' ឯកសារ)');
        if (strays.length) bad('⛔ បន្សល់ឯកសារ .js ដែលមិនស្គាល់', strays.join(', '));
        else ok('គ្មានឯកសារ .js ចម្លែកបន្សល់');
    }
    // បោសសំណល់ `.tmp-poison-*` របស់ដំណើរការដែលត្រូវសម្លាប់
    for (const dir of CHECKER_DIRS) {
        let names = [];
        try { names = fs.readdirSync(dir); } catch (e) { continue; }
        for (const n of names) {
            if (!n.startsWith('.tmp-poison-')) continue;
            try { fs.unlinkSync(path.join(dir, n)); } catch (e) {}
        }
    }
}

console.log('\n=== ៦. checker មិនត្រូវចែករំលែកធនធានថេរ (port · RTDB namespace) ===');
// ⛔ ច្បាប់នេះរស់នៅក្នុង `CLAUDE.md` តាំងពីយូរ **ដោយគ្មានឧបករណ៍ចាក់សោ** —
// ហើយវាត្រូវបានរំលោភពិត ៖ checker **៥** ប្រើ port ថេរ រហូតដល់កំណែ 2.20.7
// (វាស់ដោយផ្ទាល់ខណៈធ្វើ mutation testing ស្របគ្នា ៖ `layout-check` និង
// `fluid-type-focus-test` ដែល **គ្មានទាក់ទងនឹង mutation សោះ** បង្ហាញ FAIL
// ➜ សញ្ញាក្លែងក្លាយ) ហើយ **២ ទៀតរអិលកាត់ជុំនោះ** (`csp-lazy-resource-test`
// 8620 · `toast-truth-test` 8560)។ នោះជាភស្តុតាងផ្ទាល់នៃច្បាប់ទី ១៣៖
// **អ្វីដែលគ្មានឧបករណ៍ចាក់សោ នឹងវិលមកវិញ។**
//
// ថ្នាក់កំហុស ២ ដែលវាបិទ៖
//   ១. **សញ្ញាក្លែងក្លាយ** — ការរត់ ២ ស្របគ្នា ➜ `EADDRINUSE` ➜ FAIL ដែល
//      មើលទៅដូចកំហុសកូដ ➜ ជុំក្រោយដេញតាមកំហុសដែលមិនមាន។
//   ២. **ការលាតត្រដាង** — `listen(port)` ទទេ bind `0.0.0.0` ➜ ថត App
//      (រួមទាំង config និង Setup Link ក្នុងតេស្ត) បើកចំហលើគ្រប់ interface។
// ⛔ ត្រូវស្កេន **កូដ** មិនមែនអត្ថបទ — checker ខ្លះមានខ្សែអក្សរសារដែលផ្ទុក
// លំនាំដែលយើងដេញតាម (`exit-code-integrity.js` រក្សាតារាង POISON ជាខ្សែអក្សរ)
// ➜ ការស្កេនឆៅរាយការណ៍ពួកវាខុស។ ដូច្នេះលុប comment និងខ្សែអក្សរចេញជាមុន
// ជំនួសការសរសេរបញ្ជីលើកលែង ដែលនឹងក្លាយជាការការពារដែលងាប់។
function stripLiterals(src) {
    const blank = text => text.replace(/[^\r\n]/g, ' ');
    const tokens = require('acorn').tokenizer(src, { ecmaVersion: 'latest', sourceType: 'module' });
    let out = '', end = 0;
    for (const token of tokens) {
        out += blank(src.slice(end, token.start));
        const raw = src.slice(token.start, token.end), type = token.type.label;
        out += type === 'regexp' || type === 'template' || type === 'string' && token.value !== '127.0.0.1' ? blank(raw) : raw;
        end = token.end;
    }
    out += blank(src.slice(end));
    return out;
}

function staticVmPrograms(source, commonJS) {
    const parser = require('acorn');
    let tree;
    try { tree = parser.parse(source, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: !!commonJS }); }
    catch (_) { tree = parser.parse(source, { ecmaVersion: 'latest', sourceType: 'module' }); }
    const owners = new WeakMap(), calls = [];
    const frame = (parent, functionScope = false) => ({ parent, functionScope, bindings: new Map() });
    const bind = (scope, name, value = null) => scope.bindings.set(name, scope.bindings.has(name) ? null : value);
    const names = (pattern, scope) => {
        if (!pattern) return;
        if (pattern.type === 'Identifier') bind(scope, pattern.name);
        else if (pattern.type === 'RestElement') names(pattern.argument, scope);
        else if (pattern.type === 'AssignmentPattern') names(pattern.left, scope);
        else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(part => names(part, scope));
        else if (pattern.type === 'ObjectPattern') pattern.properties.forEach(part => names(part.type === 'Property' ? part.value : part.argument, scope));
    };
    const visit = (node, parent) => {
        if (!node || typeof node !== 'object') return;
        let scope = parent;
        const functionNode = ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type);
        if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') if (node.id) bind(parent, node.id.name);
        if (['Program', 'BlockStatement', 'CatchClause', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'SwitchStatement'].includes(node.type) || functionNode) scope = frame(parent, functionNode || node.type === 'Program');
        owners.set(node, scope);
        if (functionNode) { if (node.id) bind(scope, node.id.name); node.params.forEach(param => names(param, scope)); }
        if (node.type === 'CatchClause') names(node.param, scope);
        if (node.type === 'VariableDeclaration') for (const declaration of node.declarations) {
            let target = scope;
            if (node.kind === 'var') while (target.parent && !target.functionScope) target = target.parent;
            if (declaration.id.type === 'Identifier') bind(target, declaration.id.name, node.kind === 'const' ? { init: declaration.init, scope } : null);
            else names(declaration.id, target);
        }
        if (node.type === 'ImportDeclaration') node.specifiers.forEach(specifier => bind(scope, specifier.local.name));
        if (node.type === 'CallExpression') calls.push(node);
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) value.forEach(part => part?.type && visit(part, scope));
            else if (value?.type) visit(value, scope);
        }
    };
    visit(tree, frame(null));
    const lookup = (scope, name) => { for (; scope; scope = scope.parent) if (scope.bindings.has(name)) return { value: scope.bindings.get(name) }; return null; };
    const methods = new Set(['runInNewContext', 'runInContext', 'runInThisContext']);
    const resolve = (node, scope, seen = new Set()) => {
        if (!node) return null;
        if (node.type === 'Literal' && typeof node.value === 'string') return { text: node.value };
        if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return { text: node.quasis[0].value.cooked };
        if (node.type === 'Identifier') {
            const binding = lookup(scope, node.name)?.value;
            if (!binding || seen.has(binding)) return null;
            return resolve(binding.init, binding.scope, new Set([...seen, binding]));
        }
        if (node.type === 'BinaryExpression' && node.operator === '+') {
            const a = resolve(node.left, scope, seen), b = resolve(node.right, scope, seen);
            return typeof a?.text === 'string' && typeof b?.text === 'string' ? { text: a.text + b.text } : null;
        }
        if (node.type === 'CallExpression' && node.callee.name === 'require' && !lookup(scope, 'require')
            && node.arguments.length === 1 && ['vm', 'node:vm'].includes(node.arguments[0]?.value)) return { vm: true };
        if (node.type === 'MemberExpression' && !node.computed && methods.has(node.property.name) && resolve(node.object, scope, seen)?.vm) return { method: node.property.name };
        return null;
    };
    const programs = []; let unresolved = 0;
    for (const call of calls) if (resolve(call.callee, owners.get(call))?.method) {
        const value = resolve(call.arguments[0], owners.get(call));
        if (typeof value?.text === 'string') programs.push(value.text); else unresolved++;
    }
    return { programs, unresolved };
}

function ownedPortProbeRanges(file, source) {
    if (path.resolve(file) !== path.resolve(TOOLS, 'owned-rtdb-command.js')) return [];
    try {
        const parser = require('acorn'), ast = parser.parse(source, { ecmaVersion: 'latest' });
        const top = ast.body, functions = top.filter(node => node.type === 'FunctionDeclaration');
        const declarations = top.filter(node => node.type === 'VariableDeclaration' && node.kind === 'const').flatMap(node => node.declarations);
        const exports = top.find(node => node.type === 'ExpressionStatement' && node.expression.type === 'AssignmentExpression'
            && node.expression.left.type === 'MemberExpression' && node.expression.left.object.name === 'module' && node.expression.left.property.name === 'exports')?.expression.right;
        const factoryName = exports?.properties?.find(node => node.key.name === 'productionAdapters')?.value.name;
        const factory = functions.find(node => node.id.name === factoryName);
        const adapters = factory?.body.body.find(node => node.type === 'ReturnStatement')?.argument;
        const probeName = adapters?.properties?.find(node => node.key.name === 'portFree')?.value.name;
        const probe = functions.find(node => node.id.name === probeName);
        if (!probe?.async || probe.generator || probe.params.length || probe.body.body.length !== 3) return [];
        const [creation, listenWait, closeWait] = probe.body.body;
        const created = creation.declarations?.[0], server = created?.id.name, init = created?.init;
        const callback = init?.arguments?.[0], socket = callback?.params?.[0]?.name, netName = init?.callee?.object?.name;
        const listenPromise = listenWait.expression?.argument, listenAction = listenPromise?.arguments?.[0];
        const listen = listenAction?.body?.body?.[1]?.expression, portName = listen?.arguments?.[0]?.name;
        const closePromise = closeWait.expression?.argument, closeAction = closePromise?.arguments?.[0];
        const close = closeAction?.body, error = close?.arguments?.[0]?.params?.[0]?.name;
        const netBindings = declarations.filter(node => node.init?.type === 'CallExpression' && node.init.callee.name === 'require' && node.init.arguments[0]?.value === 'net');
        if (netBindings.length !== 1 || netBindings[0].id.name !== netName
            || declarations.find(node => node.id.name === portName)?.init?.value !== 9000) return [];
        const all = []; const visit = node => { if (!node || typeof node !== 'object') return; if (node.type) all.push(node);
            for (const value of Object.values(node)) { if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value); } }; visit(ast);
        if (all.filter(node => node.type === 'Identifier' && node.name === netName).length !== 2
            || all.some(node => (node.type === 'VariableDeclarator' || node.type === 'FunctionDeclaration') && node.id?.name === 'Promise')) return [];
        const names = new Map();
        for (const [actual, canonical] of [[probeName, 'probe'], [server, 'server'], [socket, 'socket'], [netName, 'net'], [portName, 'PORT'],
            [listenAction?.params?.[0]?.name, 'resolve'], [listenAction?.params?.[1]?.name, 'reject'],
            [closeAction?.params?.[0]?.name, 'resolve'], [closeAction?.params?.[1]?.name, 'reject'], [error, 'error']]) {
            if (!actual || names.has(actual) && names.get(actual) !== canonical) return [];
            names.set(actual, canonical);
        }
        const canonical = node => {
            if (Array.isArray(node)) return node.map(canonical);
            if (!node || typeof node !== 'object') return node;
            const out = {};
            for (const [key, value] of Object.entries(node)) {
                if (['start', 'end', 'loc', 'raw'].includes(key)) continue;
                out[key] = node.type === 'Identifier' && key === 'name' ? names.get(value) || value : canonical(value);
            }
            return out;
        };
        const identifier = name => ({ type: 'Identifier', name });
        const literal = value => ({ type: 'Literal', value });
        const member = (object, property) => ({ type: 'MemberExpression', object: identifier(object), property: identifier(property), computed: false, optional: false });
        const call = (callee, args) => ({ type: 'CallExpression', callee, arguments: args, optional: false });
        const statement = expression => ({ type: 'ExpressionStatement', expression });
        const body = statements => ({ type: 'BlockStatement', body: statements });
        const arrow = (params, value) => ({ type: 'ArrowFunctionExpression', id: null, expression: value.type !== 'BlockStatement', generator: false, async: false, params: params.map(identifier), body: value });
        const awaitedPromise = value => statement({ type: 'AwaitExpression', argument: { type: 'NewExpression', callee: identifier('Promise'), arguments: [arrow(['resolve', 'reject'], value)] } });
        const expected = {
            type: 'FunctionDeclaration', id: identifier('probe'), expression: false, generator: false, async: true, params: [], body: body([
                { type: 'VariableDeclaration', declarations: [{ type: 'VariableDeclarator', id: identifier('server'), init: call(member('net', 'createServer'), [arrow(['socket'], call(member('socket', 'destroy'), []))]) }], kind: 'const' },
                awaitedPromise(body([
                    statement(call(member('server', 'once'), [literal('error'), identifier('reject')])),
                    statement(call(member('server', 'listen'), [identifier('PORT'), literal('127.0.0.1'), identifier('resolve')]))
                ])),
                awaitedPromise(call(member('server', 'close'), [arrow(['error'], {
                    type: 'ConditionalExpression', test: identifier('error'), consequent: call(identifier('reject'), [identifier('error')]), alternate: call(identifier('resolve'), [])
                })]))
            ])
        };
        if (JSON.stringify(canonical(probe)) !== JSON.stringify(canonical(expected))) return [];
        return [{ start: listen.start, end: listen.end }];
    } catch (_) { return []; }
}


function listenSourceAudit(file, source) {
    const probes = ownedPortProbeRanges(file, source);
    let masked = source;
    for (const probe of probes.slice().sort((a, b) => b.start - a.start)) masked = masked.slice(0, probe.start)
        + masked.slice(probe.start, probe.end).replace(/[^\n]/g, ' ') + masked.slice(probe.end);
    const queue = [{ source: masked, label: '', commonJS: true }], seen = new Set(), offenders = [];
    let listenCalls = probes.length, unresolved = 0, programNumber = 0;
    for (const input of queue) {
        if (seen.has(input.source)) continue;
        seen.add(input.source);
        const generated = staticVmPrograms(input.source, input.commonJS);
        unresolved += generated.unresolved;
        for (const program of generated.programs) queue.push({ source: program, label: ':vm-' + (++programNumber), commonJS: false });
        const code = stripLiterals(input.source), pattern = /\.listen\s*\(([^)]*?)(?:,\s*(?:\(\)|function)[^)]*)?\)/g;
        let match;
        while ((match = pattern.exec(code)) !== null) {
            listenCalls++;
            const args = match[1], first = args.split(',')[0].trim();
            if (first !== '0' || !/['"]127\.0\.0\.1['"]/.test(args)) {
                const line = code.slice(0, match.index).split('\n').length;
                offenders.push(path.basename(file) + input.label + ':' + line + '  ' + match[0].trim().slice(0, 60));
            }
        }
    }
    return { listenCalls, offenders, unresolved };
}

{
    const files = [];
    for (const dir of CHECKER_DIRS) {
        let names = [];
        try { names = fs.readdirSync(dir); } catch (e) { continue; }
        for (const n of names) {
            if (!/\.m?js$/.test(n) || n.startsWith('.tmp-poison-')) continue;
            files.push(path.join(dir, n));
        }
    }
    let listenCalls = 0, unresolved = 0;
    const offenders = [];
    for (const file of files) {
        try {
            const result = listenSourceAudit(file, fs.readFileSync(file, 'utf8'));
            listenCalls += result.listenCalls;
            unresolved += result.unresolved;
            offenders.push(...result.offenders);
        } catch (error) { bad('listener scan ត្រូវ parse source បាន មិនមែនរំលងស្ងាត់', path.basename(file) + ': ' + error.message); }
    }
    // ⛔ ថតទទេ ឬ scanner ដែលឈប់ផ្គូផ្គង មិនត្រូវបៃតងស្ងាត់ៗ។
    const MIN_LISTEN = 10;
    if (listenCalls < MIN_LISTEN) {
        bad('ជាន់អប្បបរមា៖ រកឃើញការហៅ `.listen(` >= ' + MIN_LISTEN, listenCalls);
    } else {
        ok('ជាន់អប្បបរមា៖ ស្កេនការហៅ `.listen(` ' + listenCalls + ' កន្លែង');
    }
    if (offenders.length) {
        bad('⛔ checker ' + offenders.length + ' bind port ថេរ ឬ 0.0.0.0 — ត្រូវជា `listen(0, \'127.0.0.1\')`',
            offenders.join('\n         '));
    } else {
        ok('រាល់ការហៅ `.listen(` ដែលស្កេនបាន ជា random loopback server ឬ awaited owned-port availability probe');
    }
    if (unresolved) console.log('         កំណត់ scope៖ dynamic VM program ' + unresolved + ' មិនអាច resolve ជា literal/static program; មិនអះអាងថាបានស្កេនវា។');
}

{
    const ownerFile = path.join(TOOLS, 'owned-rtdb-command.js'), ownerSource = fs.readFileSync(ownerFile, 'utf8');
    const cases = [
        ['owned preflight ត្រូវបិទ listener មុន resolve', ownerFile, ownerSource, 1],
        ['filename មួយឯងមិនផ្តល់ exception', ownerFile, "const server=require('net').createServer();server.listen(9000,'127.0.0.1');", 0],
        ['helper copy នៅឯកសារផ្សេងមិនបាន exception', ownerFile + '.other.js', ownerSource, 0],
        ['wildcard interface មិនមែន ownership probe', ownerFile, ownerSource.replace("server.listen(PORT, '127.0.0.1'", "server.listen(PORT, '0.0.0.0'"), 0],
        ['close មិន await មិនបាន exception', ownerFile, ownerSource.replace('await new Promise((resolve, reject) => server.close', 'new Promise((resolve, reject) => server.close'), 0],
        ['listener អាច escape មិនបាន exception', ownerFile, ownerSource.replace('const server = net.createServer(socket => socket.destroy());', 'const server = net.createServer(socket => socket.destroy()); return server;'), 0],
        ['connection មិន destroy មិនបាន exception', ownerFile, ownerSource.replace('net.createServer(socket => socket.destroy())', 'net.createServer()'), 0]
    ];
    for (const [label, file, source, expected] of cases) {
        const found = ownedPortProbeRanges(file, source).length;
        if (found === expected) ok(label); else bad(label, { expected, found });
    }
}

{
    const checkerFile = path.join(TOOLS, 'checker-coverage.js'), checkerSource = fs.readFileSync(checkerFile, 'utf8');
    const unsafe = "require('http').createServer().listen(9000,'127.0.0.1');";
    const cases = [
        ['whole checker source មិនចាត់ AST model ជា server', checkerSource, 0, 0],
        ['unsafe server បន្ថែមនៅចុង whole source ត្រូវចាប់', checkerSource + '\n' + unsafe, 1, 0],
        ['VM fixture program បន្ថែមនៅចុង source ត្រូវចាប់', checkerSource + '\nconst vm=require("vm");const program=' + JSON.stringify(unsafe) + ';vm.runInNewContext(program);', 1, 0],
        ['ordinary model/message string មិនមែន executable source', 'const message=' + JSON.stringify(unsafe) + ';', 0, 0],
        ['CommonJS checker អនុញ្ញាត top-level return ដូច Node wrapper', 'if (!process.env.CHECKER_FIXTURE) return;', 0, 0],
        ['safe VM loopback program ត្រូវឆ្លង', 'require("node:vm").runInNewContext("require(\\\"http\\\").createServer().listen(0,\\\"127.0.0.1\\\");");', 0, 0],
        ['static VM method alias និង string concatenation ត្រូវស្កេន', 'const vm=require("vm"),run=vm.runInThisContext;run("require(\\\"http\\\").createServer()"+".listen(9000,\\\"127.0.0.1\\\");");', 1, 0],
        ['loop-local shadow មិនលុប outer VM binding', 'const vm=require("vm");for(let vm of []){}vm.runInThisContext(' + JSON.stringify(unsafe) + ');', 1, 0],
        ['scope ដាច់ដោយឡែកមិនយក outer program ជំនួស parameter', 'const program=' + JSON.stringify(unsafe) + ';function check(program){require("vm").runInContext(program,{});}', 0, 1],
        ['dynamic VM program ត្រូវរាយថាមិនបាន resolve', 'require("vm").runInNewContext(programFromCaller);', 0, 1]
    ];
    for (const [label, source, expected, unresolved] of cases) {
        try {
            const result = listenSourceAudit(checkerFile, source);
            if (result.offenders.length === expected && result.unresolved === unresolved) ok(label);
            else bad(label, { expected, unresolved, result });
        } catch (error) { bad(label, error.message); }
    }
    let refused = false;
    try { listenSourceAudit(checkerFile, 'const incomplete ='); } catch (_) { refused = true; }
    if (refused) ok('source parse មិនបានត្រូវធ្លាក់ មិនមែនរំលង'); else bad('source parse មិនបានត្រូវធ្លាក់ មិនមែនរំលង');
    let vmRefused = false;
    try { listenSourceAudit(checkerFile, 'require("vm").runInNewContext("return;");'); } catch (_) { vmRefused = true; }
    if (vmRefused) ok('VM script មិនអាចយក CommonJS top-level return មកប្រើ'); else bad('VM script មិនអាចយក CommonJS top-level return មកប្រើ');
}

// ⛔ ច្បាប់ដដែល **នៅកម្រិត RTDB namespace**។ checker `emu/*` ចែក emulator
// តែមួយ (127.0.0.1:9000) ➜ namespace ថេរ ធ្វើឲ្យការរត់ ២ ស្របគ្នាសរសេរចូល
// node ដដែល។ វាកើតឡើងពិត (2026-09-04) ៖ `emu/ledger-revert` រាយ
// `❌ ធ្លាក់ 5 (ok 7)` លើ tree ដែល **មិនប៉ះកូដ ledger សោះ** ព្រោះ suite ២
// រត់ជាន់គ្នា។ វាស់មុនកែ ៖ ledger-revert ×2 ➜ ធ្លាក់ ១ និង ៣;
// restore-deadlock ×2 ➜ ធ្លាក់ ៣ និង ២។
// ⛔ ការធ្លាក់ក្លែងក្លាយគ្រោះថ្នាក់ជាងវាមើលទៅ ៖ វាបង្រៀនឲ្យជុំក្រោយចាត់ទុក
// ការធ្លាក់របស់ `emu/*` ជា «flake» — ខណៈ checker ទាំងនោះជា **ground truth
// នៃលុយ** (rules ពិត លើ RTDB ពិត)។
{
    const EMU = path.join(TOOLS, 'emu');
    let names = [];
    try { names = fs.readdirSync(EMU); } catch (e) {}

    const nsAssigns = [];
    const literalNs = [];
    for (const n of names) {
        if (!/\.m?js$/.test(n) || n === 'ns.js' || n.startsWith('.tmp-poison-')) continue;
        let src = '';
        try { src = fs.readFileSync(path.join(EMU, n), 'utf8'); } catch (e) { continue; }
        const re = /const\s+NS\s*=\s*([^;]+);/g;
        let m;
        while ((m = re.exec(src)) !== null) {
            nsAssigns.push(n);
            if (!/emuNamespace\s*\(/.test(m[1])) literalNs.push(n + '  ' + m[1].trim().slice(0, 60));
        }
    }
    const MIN_NS = 3;
    if (nsAssigns.length < MIN_NS) {
        bad('ជាន់អប្បបរមា៖ រកឃើញ `const NS =` ក្នុង emu/ >= ' + MIN_NS, nsAssigns.length);
    } else {
        ok('ជាន់អប្បបរមា៖ ស្កេន namespace របស់ emu/ ' + nsAssigns.length + ' កន្លែង');
    }
    if (literalNs.length) {
        bad('⛔ checker emu/ ' + literalNs.length + ' ប្រើ namespace ថេរ — ត្រូវឆ្លងកាត់ `emuNamespace()`',
            literalNs.join('\n         '));
    } else {
        ok('រាល់ checker emu/ យក namespace ពី `emuNamespace()` (តែមួយក្នុងមួយការរត់)');
    }

    let sh = '';
    try { sh = fs.readFileSync(path.join(EMU, 'rules.sh'), 'utf8'); } catch (e) {}
    const shNs = (sh.match(/^NS=.*$/m) || [''])[0];
    if (shNs && /\$\$|urandom|RANDOM/.test(shNs)) {
        ok('⛔ emu/rules.sh ក៏មាន namespace តែមួយក្នុងមួយការរត់ដែរ');
    } else {
        bad('⛔ emu/rules.sh ប្រើ namespace ថេរ', shNs || '(រក NS= មិនឃើញ)');
    }

    // ⛔ ការអះអាង **ឥរិយាបថ** ៖ ការស្កេនស្តាទិចខាងលើចាក់សោត្រឹម *ឈ្មោះ*។
    // បើថ្ងៃណា `emuNamespace()` ត្រឡប់តម្លៃថេរវិញ ការស្កេននោះនៅតែបៃតង។
    let emuNs = null;
    try { ({ emuNamespace: emuNs } = require(path.join(EMU, 'ns.js'))); } catch (e) {}
    if (typeof emuNs !== 'function') {
        bad('⛔ emu/ns.js ត្រូវ export `emuNamespace()`', String(emuNs));
    } else {
        const a = emuNs('demo-zoe-probe');
        const b = emuNs('demo-zoe-probe');
        if (a !== b) ok('⛔ `emuNamespace()` ត្រឡប់តម្លៃ *ខុសគ្នា* រាល់ការហៅ');
        else bad('⛔ `emuNamespace()` ត្រឡប់តម្លៃដដែល ➜ ការរត់ ២ ស្របគ្នានៅតែប៉ះគ្នា', a);
        if (a.startsWith('demo-zoe-probe-') && /^[a-z0-9-]+$/.test(a)) {
            ok('namespace រក្សាបុព្វបទដែលអានបាន និងតួអក្សរសុវត្ថិភាព');
        } else {
            bad('namespace មិនរក្សាបុព្វបទ ឬមានតួអក្សរមិនសុវត្ថិភាព', a);
        }
        let threw = false;
        try { emuNs('Bad NS!'); } catch (e) { threw = true; }
        if (threw) ok('⛔ slug មិនត្រឹមត្រូវត្រូវបោះ មិនមែនសាង namespace ខូច');
        else bad('⛔ slug មិនត្រឹមត្រូវត្រូវបានទទួលយក ➜ namespace ខូចស្ងាត់ៗ');
    }
}

console.log('\n=== ៦ខ. ការអះអាងត្រូវ *អាចធ្លាក់បាន* — `ok()` មិនត្រូវលេបលក្ខខណ្ឌ ===');
// ⛔⛔ 🔴 **កើតឡើងពិត ២ ដង** ៖ checker ខ្លះកំណត់ `ok` ជា `(label) => { pass++ }`
// ដែលទទួល **តែស្លាក**។ ការហៅវាជា `ok(label, condition)` ធ្វើឲ្យលក្ខខណ្ឌ
// **ត្រូវបោះចោលស្ងាត់ៗ** ➜ ការអះអាងនោះ **មិនអាចធ្លាក់បានទេ** ➜ បៃតងក្លែងក្លាយ
// ដែលមើលទៅដូចការការពារពិត។
//   · `html-sink-escaping.js` — ជាន់អប្បបរមារបស់ការស្កេន «HTML តាមការ
//     តភ្ជាប់ខ្សែអក្សរ» ងាប់ ➜ បើ scanner នោះឈប់ផ្គូផ្គង គ្មានអ្វីនិយាយទេ។
//   · ការបន្ថែមផ្នែក ៦ ខាងលើ (2026-09-04) ធ្លាក់ចូលអន្ទាក់ដដែល ៤ កន្លែង —
//     ចាប់បានដោយ mutation testing មុន commit។
// ⛔ ការរាប់អាគុយម៉ង់ត្រូវធ្វើដោយ **parser ពិត** មិនមែនការស្កេនអក្សរ ៖
// ជំនាន់ដំបូងរបស់ការត្រួតពិនិត្យនេះប្រើ `stripLiterals()` ➜ វារាយ
// `zto-cookie-sync-test.js:182` ខុស ព្រោះ **regex literal** ដែលផ្ទុក `'` និង
// `,` (`/-File', scriptPath, .../`) មិនត្រូវបានស្គាល់ ➜ សញ្ញាក្លែងក្លាយ។
// ⛔ acorn បាត់ ➜ **ធ្លាក់** មិនមែនស្ងាត់ ៖ «វាស់មិនបាន» ≠ «ត្រឹមត្រូវ»។
{
    let acornMod = null;
    try { acornMod = require('acorn'); } catch (e) {}
    if (!acornMod) {
        bad('⛔ ការត្រួតពិនិត្យនេះត្រូវការ acorn — វាស់មិនបាន ≠ ត្រឹមត្រូវ', 'npm i acorn');
    } else {
        const walk = (node, fn) => {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) { for (const n of node) walk(n, fn); return; }
            if (node.type) fn(node);
            for (const k of Object.keys(node)) {
                if (k === 'type' || k === 'start' || k === 'end' || k === 'loc') continue;
                walk(node[k], fn);
            }
        };
        const files = [];
        for (const dir of CHECKER_DIRS) {
            let names = [];
            try { names = fs.readdirSync(dir); } catch (e) { continue; }
            for (const n of names) {
                if (!/\.m?js$/.test(n) || n.startsWith('.tmp-poison-')) continue;
                files.push(path.join(dir, n));
            }
        }
        const parseChecker = (src) => {
            for (const sourceType of ['script', 'module']) {
                try {
                    return acornMod.parse(src, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true });
                } catch (e) {}
            }
            return null;
        };
        const scanOkArity = (name, src) => {
            const ast = parseChecker(src);
            if (!ast) return { parsed: false, defs: 0, calls: 0, offenders: [] };
            const arities = [];
            walk(ast, (nd) => {
                if (nd.type === 'FunctionDeclaration' && nd.id && nd.id.name === 'ok') arities.push(nd.params.length);
                if (nd.type === 'VariableDeclarator' && nd.id && nd.id.name === 'ok' && nd.init
                    && (nd.init.type === 'ArrowFunctionExpression' || nd.init.type === 'FunctionExpression')) {
                    arities.push(nd.init.params.length);
                }
            });
            if (!arities.length) return { parsed: true, defs: 0, calls: 0, offenders: [] };
            const arity = Math.max.apply(null, arities);
            const found = [];
            let callCount = 0;
            walk(ast, (nd) => {
                if (nd.type !== 'CallExpression') return;
                if (!nd.callee || nd.callee.type !== 'Identifier' || nd.callee.name !== 'ok') return;
                callCount++;
                if (nd.arguments.length > arity) {
                    found.push(name + ':' + src.slice(0, nd.start).split('\n').length
                        + '  ok() ទទួល ' + arity + ' តែហៅដោយ ' + nd.arguments.length);
                }
            });
            return { parsed: true, defs: 1, calls: callCount, offenders: found };
        };
        const PROBE = '#!/usr/bin/env node\nfunction ok(label) {}\nif (!process.env.PROBE) return;\nok(1 === 2, \'probe\');\n';
        const probe = scanOkArity('probe.js', PROBE);
        if (probe.parsed && probe.offenders.length === 1) {
            ok('reverse probe ៖ ឯកសារមាន `#!` និង `return` កម្រិតខាងក្រៅ នៅតែស្កេន ហើយរកឃើញការហៅ `ok()` ខុស');
        } else {
            bad('⛔ reverse probe ៖ ឯកសារមាន `#!` ឬ `return` កម្រិតខាងក្រៅ ត្រូវតែស្កេនបាន', JSON.stringify(probe));
        }
        let defs = 0, calls = 0;
        const offenders = [];
        const unparsed = [];
        for (const f of files) {
            let src = '';
            try { src = fs.readFileSync(f, 'utf8'); } catch (e) { unparsed.push(path.basename(f) + ' (អានមិនបាន)'); continue; }
            const res = scanOkArity(path.basename(f), src);
            if (!res.parsed) { unparsed.push(path.basename(f)); continue; }
            defs += res.defs;
            calls += res.calls;
            offenders.push(...res.offenders);
        }
        if (unparsed.length) {
            bad('⛔ checker ' + unparsed.length + ' parse មិនបាន ➜ ការហៅ `ok()` របស់វាមិនត្រូវបានវាស់ (វាស់មិនបាន ≠ ត្រឹមត្រូវ)',
                unparsed.join(' · '));
        } else {
            ok('checker ' + files.length + ' ទាំងអស់ parse បាន (គ្មានឯកសាររំលងដោយស្ងាត់)');
        }
        const MIN_OK_DEFS = 40;
        if (defs < MIN_OK_DEFS) {
            bad('ជាន់អប្បបរមា៖ រកឃើញនិយមន័យ `ok()` >= ' + MIN_OK_DEFS, defs);
        } else {
            ok('ជាន់អប្បបរមា៖ ស្កេននិយមន័យ `ok()` ' + defs + ' · ការហៅ ' + calls);
        }
        if (offenders.length) {
            bad('⛔ ការអះអាង ' + offenders.length + ' បញ្ជូនលក្ខខណ្ឌទៅ `ok()` ដែលមិនអានវា ➜ ធ្លាក់មិនបាន',
                offenders.join('\n         '));
        } else {
            ok('គ្មានការហៅ `ok()` ណាបញ្ជូនអាគុយម៉ង់លើសពីអ្វីដែលនិយមន័យអាន');
        }
    }
}

console.log('\n=== ៦គ. ថេរ sandbox អានពីកូដដែលដឹកជាមួយ App — គ្មាន `|| \'const X = …\'` ចម្លងដោយដៃ ===');
// ⛔ fallback `extractConst('X') || 'const X = 15000;'` បៃតងលើលេខក្លែង ពេលការស្រង់បរាជ័យ (ការប្រកាសប្តូរទម្រង់ ·
//    ឈ្មោះប្តូរ) ៖ វាស់ ៩២ កន្លែងក្នុង ១៧ checker · មួយខុសរួច (`zoew_cleanup_journal_v1` ខណៈកូដពិត `v2:`) · `phone-suggest-test`
//    ប្រើ 8 · 30 ខណៈកូដពិត 12 · 300 ហើយ mutation `= 50 * 2` នៅ 50/50 បៃតង។ ការស្រង់ដែលអាចបរាជ័យឆ្លងតាម `shippedDecl()`
//    (បាត់ ➜ FAIL) ➜ ផ្នែកនេះរាប់ `||`/`??` ដែលផ្នែកស្តាំជាអត្ថបទប្រកាស (`const`/`let`/`var`) ដោយ parser ពិត។
{
    let acornMod = null;
    try { acornMod = require('acorn'); } catch (e) {}
    if (!acornMod) {
        bad('⛔ ការត្រួតពិនិត្យ fallback ត្រូវការ acorn — វាស់មិនបាន ≠ ត្រឹមត្រូវ', 'npm i acorn');
    } else {
        const DECL_TEXT = /^\s*(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=/;
        const textOf = (n) => {
            if (!n) return null;
            if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
            if (n.type === 'TemplateLiteral') return n.quasis.map((q) => q.value.cooked).join('');
            if (n.type === 'BinaryExpression' && n.operator === '+') return textOf(n.left);
            if (n.type === 'ArrayExpression' && n.elements.length === 1) return textOf(n.elements[0]);
            return null;
        };
        const scanFallbacks = (name, src) => {
            let ast = null;
            for (const sourceType of ['script', 'module']) {
                try { ast = acornMod.parse(src, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true }); break; } catch (e) {}
            }
            if (!ast) return null;
            const found = [];
            const visit = (node) => {
                if (!node || typeof node.type !== 'string') return;
                if (node.type === 'LogicalExpression' && (node.operator === '||' || node.operator === '??')) {
                    const text = textOf(node.right);
                    if (text !== null && DECL_TEXT.test(text)) {
                        found.push(name + ':' + src.slice(0, node.start).split('\n').length + '  ' + text.slice(0, 60));
                    }
                }
                for (const k of Object.keys(node)) {
                    const v = node[k];
                    if (Array.isArray(v)) v.forEach(visit);
                    else if (v && typeof v.type === 'string') visit(v);
                }
            };
            visit(ast);
            // ⛔ helper ដែលត្រឡប់ stub ស្ងាត់ៗពេលការស្រង់បរាជ័យ (`catch (e) { return fallback; }` · `return read() || fallback`)
            //    ជាថ្នាក់ដដែល ៖ `optionalConst(src, 'X', 'const X = 15000;')` បៃតងលើលេខក្លែងដូច `||` ដែរ (វាស់ ៨១ កន្លែងក្នុង checker
            //    លុយ ៣) ➜ រកប៉ារ៉ាម៉ែត្រដែល helper ត្រឡប់ផ្ទាល់ ហើយរាប់ការហៅដែលបញ្ជូនអត្ថបទប្រកាសទៅទីតាំងនោះ។
            const silent = new Map();
            const paramIndex = (fn, node) => (node && node.type === 'Identifier')
                ? fn.params.findIndex((p) => p.type === 'Identifier' && p.name === node.name) : -1;
            const noteSilent = (name, fn) => {
                const idx = new Set();
                const walk = (node) => {
                    if (!node || typeof node.type !== 'string') return;
                    if (node !== fn && /Function/.test(node.type)) return;
                    if (node.type === 'CatchClause') {
                        const body = node.body && node.body.body;
                        if (body && body.length === 1 && body[0].type === 'ReturnStatement') {
                            const i = paramIndex(fn, body[0].argument);
                            if (i >= 0) idx.add(i);
                        }
                    }
                    if (node.type === 'LogicalExpression' && (node.operator === '||' || node.operator === '??')) {
                        const i = paramIndex(fn, node.right);
                        if (i >= 0) idx.add(i);
                    }
                    for (const k of Object.keys(node)) {
                        const v = node[k];
                        if (Array.isArray(v)) v.forEach(walk);
                        else if (v && typeof v.type === 'string') walk(v);
                    }
                };
                walk(fn.body);
                if (idx.size) silent.set(name, idx);
            };
            const collect = (node) => {
                if (!node || typeof node.type !== 'string') return;
                if (node.type === 'FunctionDeclaration' && node.id) noteSilent(node.id.name, node);
                if (node.type === 'VariableDeclarator' && node.id && node.id.type === 'Identifier' && node.init
                    && /^(ArrowFunctionExpression|FunctionExpression)$/.test(node.init.type)) noteSilent(node.id.name, node.init);
                for (const k of Object.keys(node)) {
                    const v = node[k];
                    if (Array.isArray(v)) v.forEach(collect);
                    else if (v && typeof v.type === 'string') collect(v);
                }
            };
            collect(ast);
            const DECL_OR_FN = /^\s*(?:(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=|(?:async\s+)?function\s*\*?\s*[A-Za-z_$])/;
            const calls = (node) => {
                if (!node || typeof node.type !== 'string') return;
                if (node.type === 'CallExpression' && node.callee && node.callee.type === 'Identifier' && silent.has(node.callee.name)) {
                    for (const i of silent.get(node.callee.name)) {
                        const text = textOf(node.arguments[i]);
                        if (text !== null && DECL_OR_FN.test(text)) {
                            found.push(name + ':' + src.slice(0, node.start).split('\n').length + '  ' + node.callee.name + '(… ' + text.slice(0, 50) + ')');
                        }
                    }
                }
                for (const k of Object.keys(node)) {
                    const v = node[k];
                    if (Array.isArray(v)) v.forEach(calls);
                    else if (v && typeof v.type === 'string') calls(v);
                }
            };
            calls(ast);
            return found;
        };
        const PROBES = [
            "const a = extractConst('X') || 'const X = 15000;';",
            "const b = (src.match(/^let y = .*$/m) || ['let y = 0;'])[0];",
            'const c = sliceConst(src, "Z") ?? `const Z = {};`;',
            "const optionalConst = (s, n, fb) => { try { return x(s, n); } catch (e) { return fb; } }; optionalConst(src, 'A', 'const A = 1;');",
            "function optionalPart(read, fallback) { return read() || fallback; } optionalPart(() => y(), 'function f() { return 0; }');"
        ];
        const caught = PROBES.filter((p) => (scanFallbacks('probe.js', p) || []).length === 1).length;
        const control = scanFallbacks('probe.js', "const d = shippedDecl(extractConst('X'), 'X', 'const X = 1;'); const e = v || 'text';"
            + " function loud(read, stub) { let d = null; try { d = read(); } catch (e) {} if (d) return d; fail++; return stub; } loud(() => 1, 'const B = 2;');");
        if (caught === PROBES.length && control && control.length === 0) {
            ok('reverse probe ៖ fallback ៥ ទម្រង់ (`||` · `[…][0]` · `??` · helper `catch` · helper `||`) ត្រូវចាប់ · `shippedDecl()` · helper ដែលរាប់ FAIL និងអត្ថបទធម្មតាមិនចាប់');
        } else {
            bad('⛔ reverse probe ៖ ការស្កេន fallback ខុស', 'ចាប់ ' + caught + '/' + PROBES.length + ' · control ' + JSON.stringify(control));
        }
        const offenders = [];
        const unparsed = [];
        let scanned = 0;
        for (const dir of CHECKER_DIRS) {
            let names = [];
            try { names = fs.readdirSync(dir); } catch (e) { continue; }
            for (const n of names) {
                if (!/\.m?js$/.test(n) || n.startsWith('.tmp-poison-')) continue;
                let src = '';
                try { src = fs.readFileSync(path.join(dir, n), 'utf8'); } catch (e) { unparsed.push(n); continue; }
                const res = scanFallbacks(n, src);
                if (!res) { unparsed.push(n); continue; }
                scanned++;
                offenders.push(...res);
            }
        }
        if (scanned < 100 || unparsed.length) {
            bad('ជាន់អប្បបរមា ៖ ស្កេន fallback លើ checker >= 100 · គ្មានឯកសារ parse មិនបាន', scanned + ' · ' + unparsed.join(' · '));
        } else {
            ok('ស្កេន fallback លើ checker ' + scanned);
        }
        if (offenders.length) {
            bad('⛔ fallback ចម្លងដោយដៃ ' + offenders.length + ' ➜ ការស្រង់បរាជ័យបៃតងលើតម្លៃក្លែង (ប្រើ `shippedDecl()` ដែលបាត់ ➜ FAIL)',
                offenders.join('\n         '));
        } else {
            ok('គ្មាន fallback `|| \'const X = …\'` ចម្លងដោយដៃក្នុង checker');
        }
    }
}

console.log('\n=== ៦ឃ. ការអះអាង «គ្មានពាក្យ X» ៖ ពាក្យខ្មែរ X ត្រូវនៅមានអ្នកសរសេរវា ===');
// ⛔ `!/អត្ថបទ/.test(x)` · `!x.includes('អត្ថបទ')` · `.not.toContain('អត្ថបទ')` បៃតងជានិច្ច ពេល App ប្តូរពាក្យ ៖
// checker ដេញរកប្រយោគដែលគ្មានអ្នកណាសរសេរទៀត ហើយកំហុសដដែលជាមួយពាក្យថ្មីរអិលកាត់។ ដូច្នេះពាក្យខ្មែរនីមួយៗក្នុង
// ការអះអាងអវត្តមាន ត្រូវមាន (១) ក្នុង App/ឧបករណ៍/ឯកសារ ឬ (២) ក្នុងទិន្នន័យតេស្តដែលឯកសារដដែលចាក់ចូលនៅកន្លែងផ្សេង។
// ⛔ ស្លាករបស់ការអះអាងខ្លួនវា (statement ដដែល) និង comment មិនរាប់ — វាចម្លងពាក្យចាស់តាមទម្លាប់។
{
    let ts = null;
    try { ts = require('typescript'); } catch (e) {}
    if (!ts) {
        bad('⛔ ការត្រួតពិនិត្យនេះត្រូវការ typescript — វាស់មិនបាន ≠ ត្រឹមត្រូវ', 'npm ci --prefix ZoeW');
    } else {
        const KHMER = /[\u1780-\u17FF]/;
        const listFiles = (dir, skip, want) => {
            const out = [];
            const walkDir = (d) => {
                let entries = [];
                try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
                for (const entry of entries) {
                    const file = path.join(d, entry.name);
                    if (skip.test(file.slice(dir.length))) continue;
                    if (entry.isDirectory()) walkDir(file); else if (want.test(entry.name)) out.push(file);
                }
            };
            walkDir(dir);
            return out;
        };
        const khmerParts = (text) => text.replace(/\\[bBdDsSwWnrt]/g, '\u0001').replace(/[\\^$]/g, '')
            .split(/[^\u1780-\u17FF\u200b ]+/).map((part) => part.trim())
            .filter((part) => [...part].length >= 3 && KHMER.test(part));
        const staleNeedles = (name, src, corpus) => {
            const sf = ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true,
                /x$/.test(name) ? ts.ScriptKind.TSX : /ts$/.test(name) ? ts.ScriptKind.TS : ts.ScriptKind.JSX);
            const literals = [], needles = [];
            const negated = (node) => {
                let up = node.parent;
                while (up && ts.isParenthesizedExpression(up)) up = up.parent;
                return !!up && ts.isPrefixUnaryExpression(up) && up.operator === ts.SyntaxKind.ExclamationToken;
            };
            const equals = (node, value) => !!node && ts.isBinaryExpression(node) && /^={2,3}$/.test(node.operatorToken.getText(sf))
                && node.right.getText(sf) === value;
            const inEmptyList = (node) => {
                let up = node.parent;
                while (up && !ts.isArrowFunction(up) && !ts.isFunctionExpression(up) && !ts.isStatement(up)) up = up.parent;
                const call = up && !ts.isStatement(up) ? up.parent : null;
                if (!call || !ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return false;
                if (call.expression.name.text === 'some') return negated(call);
                const length = call.parent;
                return call.expression.name.text === 'filter' && !!length && ts.isPropertyAccessExpression(length)
                    && length.name.text === 'length' && equals(length.parent, '0');
            };
            const visit = (node) => {
                if ((ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node) || ts.isTemplateHead(node)
                    || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) && KHMER.test(node.text)) literals.push(node);
                if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
                    const method = node.expression.name.text, receiver = node.expression.expression, arg = node.arguments[0];
                    const text = arg && ts.isStringLiteralLike(arg);
                    if (method === 'test' && ts.isRegularExpressionLiteral(receiver) && negated(node) !== inEmptyList(node)) needles.push(receiver);
                    else if (method === 'includes' && text && negated(node) !== inEmptyList(node)) needles.push(arg);
                    else if (method === 'indexOf' && text && equals(node.parent, '-1') && !inEmptyList(node)) needles.push(arg);
                    else if ((method === 'toContain' || method === 'toMatch') && ts.isPropertyAccessExpression(receiver)
                        && receiver.name.text === 'not' && arg && (text || ts.isRegularExpressionLiteral(arg))) needles.push(arg);
                }
                ts.forEachChild(node, visit);
            };
            visit(sf);
            const stale = [];
            const khmer = needles.filter((node) => KHMER.test(node.text));
            for (const node of khmer) {
                let statement = node;
                while (statement.parent && !ts.isStatement(statement)) statement = statement.parent;
                const planted = (part) => literals.some((other) => (other.end <= statement.getStart(sf) || other.getStart(sf) >= statement.end)
                    && other.text.includes(part));
                for (const part of khmerParts(node.text)) {
                    if (corpus.includes(part) || planted(part)) continue;
                    stale.push(name + ':' + (sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1) + ' «' + part + '»');
                }
            }
            return { count: khmer.length, stale };
        };

        const probes = [
            ['ពាក្យដែលគ្មានអ្នកសរសេរ (regex)', "ok('គ្មាន «ពាក្យចាស់ងាប់»', !/ពាក្យចាស់ងាប់/.test(out));", '', 1],
            ['ពាក្យដែលគ្មានអ្នកសរសេរ (includes · indexOf)', "ok('a', !out.includes('ពាក្យចាស់ងាប់') && out.indexOf('ពាក្យងាប់ទី២') === -1);", '', 2],
            ['ពាក្យដែលគ្មានអ្នកសរសេរ (not.toContain · filter ទទេ)', "expect(x).not.toContain('ពាក្យចាស់ងាប់'); ok('b', list.filter((t) => /ពាក្យងាប់/.test(t)).length === 0);", '', 2],
            ['ស្លាក និង comment ដែលចម្លងពាក្យចាស់ មិនរាប់', "// ពាក្យចាស់ងាប់\nok('ពាក្យចាស់ងាប់', !/ពាក្យចាស់ងាប់/.test(out));", '', 1],
            ['App នៅសរសេរពាក្យនោះ ➜ ត្រូវឆ្លង', "ok('a', !/ពាក្យចាស់ងាប់/.test(out));", 'showToast("⚠️ ពាក្យចាស់ងាប់!")', 0],
            ['ទិន្នន័យតេស្តចាក់ពាក្យនោះ ➜ ត្រូវឆ្លង', "const row = { name: 'ពាក្យចាស់ងាប់' };\nok('a', !render(row).includes('ពាក្យចាស់ងាប់'));", '', 0],
            ['ការអះអាងវិជ្ជមាន មិនមែនជាវិសាលភាព', "ok('a', /ពាក្យចាស់ងាប់/.test(out) && out.includes('ពាក្យចាស់ងាប់'));", '', 0],
            ['ពាក្យនៅមាន តែភ្ជាប់នឹងលេខ/អក្សរឡាតាំង ➜ ត្រូវឆ្លង', "ok('a', !/នៅសល់ 12 ថ្ងៃទៀត/.test(out));", "'នៅសល់ ' + n + ' ថ្ងៃទៀត'", 0]
        ];
        const wrong = probes.filter(([, src, corpus, expected]) => staleNeedles('probe.test.tsx', src, corpus).stale.length !== expected)
            .map(([label, src, corpus]) => label + ' ➜ ' + JSON.stringify(staleNeedles('probe.test.tsx', src, corpus).stale));
        if (wrong.length) bad('⛔ reverse probe ៖ ឧបករណ៍រកពាក្យងាប់អានខុស', wrong.join('\n         '));
        else ok('reverse probe ៖ ពាក្យងាប់ ៤ ទម្រង់ត្រូវបានចាប់ · App/ទិន្នន័យតេស្តនៅមានពាក្យ ➜ ឆ្លង');

        const repo = path.resolve(TOOLS, '../..');
        const trees = [...new Set([repo, process.env.ZOE_REPO_ROOT ? path.resolve(process.env.ZOE_REPO_ROOT) : repo])];
        const SKIP_APP = /\/(?:node_modules|dist|dist-audit|\.git|vendor|LICENSES)(?:\/|$)|\/tools\/audit-tools(?:\/|$)|\/docs\/HISTORY|_zoe_rules\.sql$/;
        const TEXT = /\.(?:js|cjs|mjs|ts|tsx|html|css|json|md|java|xml|sql|toml|yml|gs|cmd|ps1|sh|py|txt)$/;
        const unescape = (text) => text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
        let corpus = '';
        for (const tree of trees) for (const file of listFiles(tree, SKIP_APP, TEXT)) corpus += '\n' + unescape(fs.readFileSync(file, 'utf8'));
        for (const file of ['run-all.sh', 'runall-report.cjs', 'runall-exit-guard.cjs', 'missing-name-guard.cjs', 'app-sandbox.cjs', ...[...NOT_CHECKERS].filter((name) => name !== 'checker-coverage.js')]) {
            try { corpus += '\n' + fs.readFileSync(path.join(TOOLS, file), 'utf8'); } catch (e) {}
        }
        const testRoot = trees.map((tree) => path.join(tree, 'tools/audit-tools')).reverse().find((dir) => fs.existsSync(path.join(dir, 'zoew/tests'))) || TOOLS;
        const ABSENCE = /![^\n]*[\u1780-\u17FF]|={2,3}\s*-1|\.not\.to(?:Contain|Match)|\.length\s*={2,3}\s*0/;
        let measured = 0;
        const stale = [];
        for (const file of listFiles(testRoot, /\/node_modules(?:\/|$)|\.tmp-poison-|\/checker-coverage\.js$/, /\.(?:js|cjs|mjs|ts|tsx)$/)) {
            const src = fs.readFileSync(file, 'utf8');
            if (!KHMER.test(src) || !ABSENCE.test(src)) continue;
            const result = staleNeedles(path.relative(testRoot, file), src, corpus);
            measured += result.count;
            stale.push(...result.stale);
        }
        if (measured < 100) bad('ជាន់អប្បបរមា ៖ ការអះអាងអវត្តមានដែលមានពាក្យខ្មែរ >= 100', measured);
        else ok('ជាន់អប្បបរមា ៖ ការអះអាងអវត្តមានដែលមានពាក្យខ្មែរ មាន ' + measured);
        if (stale.length) bad('⛔ ការអះអាងដេញរកពាក្យដែល App លែងសរសេរ ➜ មិនអាចធ្លាក់បាន (សរសេរវាឡើងវិញតាមពាក្យបច្ចុប្បន្ន)', stale.join('\n         '));
        else ok('រាល់ពាក្យខ្មែរក្នុងការអះអាងអវត្តមាន នៅមានអ្នកសរសេរវា');
    }
}

console.log('\n=== ៧. គ្មាន checker ណានៅផ្ទុកសំណល់នៃការពុល ===');
// ⛔⛔ 🔴 **កើតឡើងពិតក្នុងជុំ 2.20.8។** ជំនាន់ចាស់របស់
// `exit-code-integrity.js` ពុលការអះអាង **នៅនឹងកន្លែង** រួចពឹងលើ handler
// របស់ signal ដើម្បីស្តារ — ការការពារនោះដំណើរការមិនបាន (មើលផ្នែក ៥) ➜
// ការរត់ដែលត្រូវសម្លាប់បន្សល់សំណល់។ **ឯកសារនេះខ្លួនឯង** ត្រូវរកឃើញថា
// មាន `fail++` ចាក់បន្ថែម **១៤ ដង** ក្នុង working tree ➜ វារាយការណ៍
// «ធ្លាក់ 14» ខណៈការអះអាងទាំងអស់បោះ `ok` — **ការធ្លាក់ដែលគ្មានឈ្មោះ**។
//
// ការកែឫសគល់គឺឯកសារស្រមោល (ផ្នែក ៥)។ ផ្នែកនេះជា **សំណាញ់ទី ២** ៖ បើ
// សំណល់ណាមួយវិលមកវិញ (checkout ចាស់ · ការថយក្រោយនាពេលអនាគត) វាត្រូវ
// លេចជាការធ្លាក់ **ដែលមានឈ្មោះ** ជំនួសលេខអាថ៌កំបាំង។
{
    const POISON_SIGNS = [
        [/function\s+ok\s*\([^)]*\)\s*\{\s*(?:cond|condition)\s*=\s*false\s*;/,
            'ok() ត្រូវបង្ខំឲ្យធ្លាក់ (`cond = false`)'],
        [/results\s*\.\s*push\s*\(\s*\[\s*\w+\s*,\s*false\s*,/,
            'អ្នកប្រមូលលទ្ធផលត្រូវបង្ខំឲ្យធ្លាក់'],
        [/(?:let|var)[^;\n]*\b(fail|fails|failed|failures|problem|problems|gap|gaps|offend|offenders|bad|error|errors|miss|missing|dirty|totalGaps)\s*=\s*[^;,\n]*[;,]\s*\1\s*\+\+\s*;/,
            'អថេររាប់ការធ្លាក់ត្រូវចាក់ `++` បន្ថែមភ្លាមក្រោយការប្រកាស']
    ];
    let scanned = 0;
    const poisoned = [];
    for (const dir of CHECKER_DIRS) {
        let names = [];
        try { names = fs.readdirSync(dir); } catch (e) { continue; }
        for (const n of names) {
            if (!/\.m?js$/.test(n) || n.startsWith('.tmp-poison-')) continue;
            let code = '';
            try { code = stripLiterals(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (e) { continue; }
            scanned++;
            for (const [re, why] of POISON_SIGNS) {
                if (re.test(code)) { poisoned.push(n + ' — ' + why); break; }
            }
        }
    }
    const MIN_SCANNED = 40;
    if (scanned < MIN_SCANNED) bad('ជាន់អប្បបរមា៖ ស្កេន checker >= ' + MIN_SCANNED, scanned);
    else ok('ជាន់អប្បបរមា៖ ស្កេន checker ' + scanned + ' ឯកសាររកសំណល់នៃការពុល');
    if (poisoned.length) {
        bad('⛔ checker ' + poisoned.length + ' នៅផ្ទុកសំណល់នៃការពុល — ការអះអាងរបស់ពួកវាបាក់',
            poisoned.join('\n         '));
    } else {
        ok('គ្មាន checker ណានៅផ្ទុកសំណល់នៃការពុលទេ');
    }
}

// ⛔ ផ្នែក ៨ ៖ `pageerror` របស់ Playwright ចាប់តែ **ការបោះ synchronous**។
// កូដ App នេះស្ទើរតែទាំងអស់ជា `async`/`.then()` ➜ **ការបដិសេធ promise
// ដែលគ្មានអ្នកចាប់** (unhandledrejection) គឺ **មើលមិនឃើញ** សម្រាប់ checker
// ទាំងអស់។ នោះមានន័យថាផ្លូវដែលស្លាប់កណ្តាលទី (spinner ជាប់ · សោមិនដោះ ·
// ស្ថានភាពចាស់) អាចរអិលកាត់ ខណៈ checker រាយ «គ្មានកំហុស runtime»។
//
// ដូច្នេះរាល់ checker browser ដែលអះអាងលើ `pageerror` ត្រូវដំឡើង
// **អ្នកបម្លែង** តាម `addInitScript` ដែលបង្វែរ `unhandledrejection`
// ទៅជាការបោះ ➜ ការអះអាងដដែលគ្របទាំង ២ ថ្នាក់។
//
// ⛔ ហើយវាត្រូវឈរ **មុន** `page.goto` ដំបូង — `addInitScript` ក្រោយ
// ការ navigate មិនអនុវត្តលើទំព័រដែលកំពុងបើកទេ ➜ **ការការពារដែលងាប់**។
console.log('\n=== ៨. checker ដែលមើល pageerror ត្រូវមើល unhandledrejection ដែរ ===');
{
    const dir = __dirname;
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { names = []; }
    names = names.concat(emuFiles.map((f) => 'emu/' + f));
    const missing = [];
    const lateInstall = [];
    let watched = 0;
    for (const n of names) {
        if (!/\.m?js$/.test(n) || n.startsWith('.tmp-poison-')) continue;
        let raw = '';
        try { raw = fs.readFileSync(path.join(dir, n), 'utf8'); } catch (e) { continue; }
        if (raw.indexOf("page.on('pageerror'") === -1 && raw.indexOf('page.on("pageerror"') === -1) continue;
        watched++;
        const at = raw.indexOf('unhandledrejection');
        if (at === -1) { missing.push(n); continue; }
        // ⛔ ច្បាប់ត្រឹមត្រូវគឺ «មាន `.goto()` **ក្រោយ** ការដំឡើង» មិនមែន
        // «ការដំឡើងមកមុន `.goto()` ដំបូង» ទេ — checker ខ្លះបើកទំព័រកម្តៅ
        // សំបកជាមុន រួចទើបចាប់ផ្តើមវាស់លើ navigate បន្ទាប់។ ការប្រៀបធៀប
        // នឹង `.goto()` ដំបូងផ្តល់ false positive ២ (វាស់បានក្នុងជុំនេះ)។
        if (raw.indexOf('.goto', at) === -1) lateInstall.push(n);
    }
    const MIN_WATCHERS = 10;
    if (watched < MIN_WATCHERS) bad('ជាន់អប្បបរមា៖ checker ដែលមើល pageerror >= ' + MIN_WATCHERS, watched);
    else ok('ជាន់អប្បបរមា៖ checker ដែលមើល pageerror មាន ' + watched);
    if (missing.length) bad('⛔ checker ' + missing.length + ' មើល pageerror តែមិនមើល unhandledrejection', missing.join(', '));
    else ok('រាល់ checker ដែលមើល pageerror ក៏មើល unhandledrejection ដែរ');
    if (lateInstall.length) bad('⛔ អ្នកបម្លែងដំឡើង **ក្រោយ** page.goto ➜ ការការពារដែលងាប់', lateInstall.join(', '));
    else ok('អ្នកបម្លែងដំឡើងមុន page.goto គ្រប់កន្លែង');
}

// ⛔ សញ្ញា SKIP ត្រូវនៅ **ដើមបន្ទាត់** ៖ ចៅក្រម `run-all.sh` ស្គាល់តែ `^\s*SKIP` ➜ «— SKIP» កណ្តាលបន្ទាត់
// ធ្វើឲ្យ checker ដែលរំលងផ្នែក browser ចេញជា PASS ពេញ សូម្បីក្រោម STRICT (វាស់បាន ៖ toast-truth 48 · csp-lazy-resource 17)។
// បន្ទាត់ពន្យល់ ២ ខាងក្រោមមិនមែនការរំលង (ពាក្យ SKIP ក្នុងប្រយោគពន្យល់)។
// ⛔ ការស្កេនប្រើ parser ពិត ហើយអានគ្រប់ខ្សែអក្សរនៃការតភ្ជាប់ `+` (មិនមែនតែខ្សែអក្សរដំបូង) ៖ `'  --    ' + file + ' — SKIP'`
// រត់ផុតពី regex ចាស់ (money-guardian)។ «0 SKIP» ថេរក្នុងបន្ទាត់សង្ខេប (ចំនួនសូន្យ) មិនមែនការរំលងទេ។
// ⛔ checker `emu/*` ត្រូវស្កេនដូចគ្នា (ផ្នែក emulator របស់ run-all)។ បន្ទាត់ដែលចាប់ផ្តើមដោយសញ្ញា FAIL/PARTIAL ដែលចៅក្រមស្គាល់
// (`FAIL ` · `❌ ` · `*** FAIL ***` · `PARTIAL PASS`) មិនអាចក្លាយជា PASS ទេ ➜ ពាក្យ SKIP ក្នុងវាមិនមែនការរំលងលាក់។
{
    const EXPLAINS = new Set(['exit-code-integrity.js', 'version-bump-scope.js']);
    const JUDGED = /^\s*(?:SKIP\b|PARTIAL PASS\b|FAIL\s|❌\s|\*\*\* FAIL \*\*\*)/;
    let acornSkip = null;
    try { acornSkip = require('acorn'); } catch (e) {}
    const HOLE = '\u0000';
    const textsOf = (node) => {
        if (!node) return [HOLE];
        if (node.type === 'Literal' && typeof node.value === 'string') return [node.value];
        if (node.type === 'TemplateLiteral') return [node.quasis.map((q) => q.value.cooked || '').join(HOLE)];
        if (node.type === 'BinaryExpression' && node.operator === '+') {
            const out = [];
            for (const l of textsOf(node.left)) for (const r of textsOf(node.right)) if (out.length < 32) out.push(l + r);
            return out;
        }
        if (node.type === 'ConditionalExpression') return textsOf(node.consequent).concat(textsOf(node.alternate)).slice(0, 32);
        return [HOLE];
    };
    const skipLines = (name, src) => {
        let ast = null;
        for (const sourceType of ['script', 'module']) {
            try { ast = acornSkip.parse(src, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true }); break; } catch (e) {}
        }
        if (!ast) return null;
        const found = [];
        const visit = (nd) => {
            if (!nd || typeof nd !== 'object') return;
            if (Array.isArray(nd)) { nd.forEach(visit); return; }
            if (nd.type === 'CallExpression' && nd.callee && nd.callee.type === 'MemberExpression'
                && nd.callee.object && nd.callee.object.name === 'console' && nd.callee.property && nd.callee.property.name === 'log'
                && nd.arguments.length) {
                for (const text of textsOf(nd.arguments[0])) {
                    for (const line of text.split('\n')) {
                        if (/\bSKIP\b/.test(line.replace(/(^|[^\d\u0000])0 SKIP\b/g, '$1'))) found.push({ name, judged: JUDGED.test(line) });
                    }
                }
            }
            for (const k of Object.keys(nd)) if (k !== 'type' && k !== 'start' && k !== 'end' && k !== 'loc') visit(nd[k]);
        };
        visit(ast);
        return found;
    };
    const midLine = [];
    const unreadable = [];
    let skipLogs = 0;
    if (!acornSkip) {
        bad('⛔ ការត្រួតពិនិត្យទីតាំង SKIP ត្រូវការ acorn — វាស់មិនបាន ≠ ត្រឹមត្រូវ', 'npm i acorn');
    } else {
        const probe = skipLines('probe.js', "console.log('  --    ' + file + ' — SKIP (dependency)');\nconsole.log('  SKIP  ' + file);");
        if (probe && probe.length === 2 && !probe[0].judged && probe[1].judged) ok('reverse probe ៖ SKIP ក្នុងខ្សែអក្សរបន្ទាប់នៃការតភ្ជាប់ ត្រូវបានស្គាល់');
        else bad('⛔ reverse probe ៖ SKIP ក្នុងខ្សែអក្សរតភ្ជាប់ត្រូវស្គាល់', JSON.stringify(probe));
        for (const f of fs.readdirSync(TOOLS).concat(emuFiles.map((n) => 'emu/' + n))) {
            if (!/\.m?js$/.test(f) || f.indexOf('.tmp-poison-') === 0 || EXPLAINS.has(f)) continue;
            const found = skipLines(f, fs.readFileSync(path.join(TOOLS, f), 'utf8'));
            if (!found) { unreadable.push(f); continue; }
            for (const entry of found) {
                skipLogs++;
                if (!entry.judged) midLine.push(f);
            }
        }
    }
    if (unreadable.length) bad('⛔ checker parse មិនបាន ➜ ទីតាំង SKIP មិនត្រូវបានវាស់', unreadable.join(', '));
    if (skipLogs < 10) bad('ជាន់អប្បបរមា៖ សញ្ញា SKIP ក្នុង checker >= 10', skipLogs);
    else ok('ជាន់អប្បបរមា៖ សញ្ញា SKIP ក្នុង checker មាន ' + skipLogs);
    if (midLine.length) bad('⛔ checker បោះពុម្ព SKIP កណ្តាលបន្ទាត់ ➜ run-all រាប់ជា PASS ពេញ', [...new Set(midLine)].join(', '));
    else ok('រាល់សញ្ញា SKIP នៅដើមបន្ទាត់ (ចៅក្រម run-all ស្គាល់)');
}

console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')' : '✅ ជោគជ័យ ' + pass));
process.exitCode = fail ? 1 : 0;
})().catch((error) => {
    console.error('  FAIL   checker-coverage គាំង ➜ ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
});
