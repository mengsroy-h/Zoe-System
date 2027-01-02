// ⛔ ថ្នាក់កំហុស ៖ **ម៉ាស៊ីនរត់ `run-all.sh` ខ្លួនវា**។
//
// `run-all.sh` ជា CI តែមួយគត់ដែលនៅសល់ (កូតា GitHub Actions អស់) ហើយវារត់ checker ១៨០+ ។
// វាស់បាន (2026-09-28 · 4 CPU) ៖ ការរត់ពេញជាជួរ ~១៤៤៥ វិ. (២៤ នាទី) ➜ session ដែលអស់កូតាកណ្តាលទី
// **បាត់លទ្ធផលទាំងមូល** ហើយម្ចាស់គម្រោងត្រូវផ្គុំ log មួយផ្នែកៗដោយដៃ។ ម៉ាស៊ីនរត់ថ្មីមានកិច្ចសន្យា ៖
//   ១. lane ស្របគ្នាមានព្រំដែន (RUNALL_JOBS) — emu/* ម្តងមួយ · checker meta ដែលសរសេរ/បោស `.tmp-poison-*`
//      រត់ម្នាក់ឯង · browser មានពិដានដាច់ (RUNALL_BROWSER_JOBS)
//   ២. output **តាមលំដាប់បញ្ជីជានិច្ច** ទោះ checker ចប់តាមលំដាប់ណាក៏ដោយ
//   ៣. ពេលវេលាក្នុងមួយ checker · សេចក្តីសង្ខេបរាយឈ្មោះ FAIL/PARTIAL/SKIPPED · ១០ យឺតជាងគេ
//   ៤. RUNALL_STATE (១ បន្ទាត់/checker ភ្លាមពេលចប់) · RUNALL_RESUME=1 (តែធ្លាក់/បាត់ · tree ដដែល) ·
//      RUNALL_ONLY (ឈ្មោះមិនស្គាល់ ➜ បដិសេធ មិនមែនបៃតងទទេ)
//   ៥. ការរំខាន (TERM) បញ្ឈប់ checker ដែលកំពុងរត់ — មិនបន្សល់ process កំព្រា
// ⛔ ការវាស់ជា **ឥរិយាបថ** ៖ ស្រង់ប្លុក `#@runner-begin`…`#@runner-end` ពិតពី `run-all.sh` ទៅរត់ជាមួយ
//    checker ក្លែង (ដេក · ធ្លាក់ · SKIP · ព្យួរ) ដែលកត់ start/end ចូល log ➜ ភាពស្របគ្នាវាស់ពី **ចន្លោះពេល
//    ជាន់គ្នាពិត** មិនមែនពីពាក្យក្នុង script។ tree ចាស់ (`run()` ជាជួរ) ➜ ស្រង់ `run()` ជំនួស ➜ ឯកសារនេះ
//    **ធ្លាក់ដោយឥរិយាបថ** (ស្របគ្នា ១ · គ្មាន state) មិនមែនត្រឹម «រកសញ្ញាមិនឃើញ»។
// ⛔ lane ដេរីវេពីប្រភព ៖ ផ្នែក ៦ ផ្ទៀងថា lane នៃបញ្ជី **ពិត** ត្រូវនឹងភស្តុតាងក្នុងប្រភព checker
//    (អ្នកសរសេរ/បោស `.tmp-poison-*` ➜ excl · អ្នកប្រើ emulator ➜ emu · `chromium.launch(` ➜ browser)
//    ទាំង ២ ទិស ➜ បញ្ជីលើកលែងក្នុង `runall_lane()` មិនអាចចាស់ស្ងាត់ៗបាន។
'use strict';
process.exitCode = 1;

const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const cp = require('child_process');

const ROOT = path.resolve(process.env.RUNALLRUNNER_APP_DIR || path.join(__dirname, '../..'));
const RUNALL = path.join(ROOT, 'tools/audit-tools', 'run-all.sh');
// ⛔ សញ្ញាទាំង ២ ផ្គុំពីបំណែក ៖ ឯកសារនេះមិនបើក browser និងមិនប្រើ emulator ➜ ផ្នែក ៦ មិនត្រូវចាត់វាខុស lane
const BROWSER_MARK = 'chromium' + '.launch(';
const EMU = 'tools/audit-tools/' + 'emu/';
const F03 = EMU + 'registry-purge-atomic-sdk-test.js';

let pass = 0, fail = 0;
function ok(label, cond, detail) {
    if (cond) { pass++; console.log('  ok    ' + label); }
    else {
        fail++;
        console.log('  FAIL  ' + label + (detail !== undefined
            ? '\n        ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).split('\n').join('\n        ')
            : ''));
    }
}

let runall = '';
try { runall = fs.readFileSync(RUNALL, 'utf8'); } catch (e) { runall = ''; }
ok('ជាន់អប្បបរមា ៖ អាន tools/audit-tools/run-all.sh បាន', runall.length > 1000, RUNALL);

// ── ប្លុកម៉ាស៊ីនរត់ ─────────────────────────────────────────────────────────────────────────────
const blockAt = runall.search(/^#@runner-begin$/m);
const blockEnd = runall.search(/^#@runner-end$/m);
let block = '';
if (blockAt !== -1 && blockEnd > blockAt) block = runall.slice(blockAt, blockEnd) + '\n';
else if (/^run\(\) \{/m.test(runall)) {
    const runFn = runall.slice(runall.search(/^run\(\) \{/m));
    block = runFn.slice(0, runFn.indexOf('\n}\n') + 3);
}
ok('រកឃើញម៉ាស៊ីនរត់ចន្លោះ `#@runner-begin` / `#@runner-end`', blockAt !== -1 && blockEnd > blockAt);

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-runall-runner-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} });
let caseNo = 0;

// checker ក្លែង ៖ កត់ «start/end <ឈ្មោះ> <ms> <pid>» ចូល FX_LOG · ដេក ms · បោះពុម្ព out · ចេញ code
function fixture(dir, rel, opts) {
    const o = Object.assign({ ms: 0, code: 0, out: ['   ok    ' + rel], hang: false, browser: false, envProbe: false }, opts || {});
    const name = JSON.stringify(rel);
    const lines = [
        rel.endsWith('.mjs') ? "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" : '',
        "const fs = require('fs');",
        o.browser ? '// ' + BROWSER_MARK + ' — សញ្ញា lane browser (មិនបើក browser ពិតទេ)' : '',
        "const log = (w) => fs.appendFileSync(process.env.FX_LOG, w + ' ' + " + name + " + ' ' + Date.now() + ' ' + process.pid + '\\n');",
        "log('start');",
        o.ownedProbe ? "if(!process.env.FX_OWNED_SCOPE){console.log('FAIL missing owned fixture');process.exit(1);}fs.appendFileSync(process.env.FX_LOG+'.owners',JSON.stringify({owner:process.env.FX_OWNED_SCOPE})+'\\n');" : '',
        o.envProbe ? "fs.writeFileSync(process.env.FX_LOG + '.env', JSON.stringify(Object.keys(process.env).filter((k) => /^RUNALL_(SHARD|GROUP|ONLY|RESUME)$/.test(k))));" : ''
    ];
    if (o.hang) lines.push('setInterval(() => {}, 1 << 30);');
    else if (o.drain) {
        for (const l of o.out) lines.push('console.log(' + JSON.stringify(l) + ');');
        if (o.drain === 'await') lines.push('(async () => { await new Promise(() => {}); log(\'end\'); process.exit(0); })();');
        else if (o.drain === 'lowered') lines.push("log('end');", 'process.exitCode = 0;');
        else lines.push("log('end');");
    } else {
        lines.push('setTimeout(() => {');
        if (o.bigLine) lines.push('    console.log(' + JSON.stringify(o.bigText || 'ក ') + '.repeat(' + Number(o.bigLine) + '));');
        for (const l of o.out) lines.push('    console.log(' + JSON.stringify(l) + ');');
        if (o.dependencyEnv) lines.push('    if (!process.env[' + JSON.stringify(o.dependencyEnv) + ']) console.log("SKIP dependency unavailable");' +
            (o.out.length === 0 ? ' else console.log("  ok    dependency available");' : ''));
        lines.push("    log('end');", '    process.exit(' + o.code + ');', '}, ' + o.ms + ');');
    }
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.join('\n') + '\n');
}

// ⛔ ម៉ាស៊ីនរត់ preload `runall-exit-guard.cjs` របស់ tree ខ្លួន (`$PWD/tools/audit-tools/`) ➜ ករណីនីមួយៗទទួលច្បាប់ចម្លងពិតរបស់ tree នេះ
const EXIT_GUARD = path.join(ROOT, 'tools/audit-tools', 'runall-exit-guard.cjs');
const NAME_GUARD = path.join(ROOT, 'tools/audit-tools', 'missing-name-guard.cjs');
function newCase(fixtures) {
    const dir = path.join(TMP, 'c' + (++caseNo));
    fs.mkdirSync(path.join(dir, 'tools/audit-tools', 'emu'), { recursive: true });
    for (const file of [EXIT_GUARD, NAME_GUARD]) if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dir, 'tools/audit-tools', path.basename(file)));
    for (const [rel, opts] of fixtures) fixture(dir, rel, opts);
    return dir;
}

// ⛔ env ស្អាត ៖ checker នេះរត់ជាកូនរបស់ run-all ពិត ➜ RUNALL_STATE/RUNALL_ONLY/RUNALL_RESUME ពិតមិនត្រូវ
//    លេចចូល harness (បើមិនដូច្នេះ fixture សរសេរចូល state ពិត ឬត្រូវត្រងចោល)
function harnessEnv(dir, extra) {
    const env = Object.assign({}, process.env);
    for (const k of Object.keys(env)) if (/^RUNALL_/.test(k)) delete env[k];
    return Object.assign(env, { FX_LOG: path.join(dir, 'fx.log'), RUNALL_STATE: '' }, extra || {});
}

function privateOwnedFixture(dir) {
    const file = path.join(dir, 'owned-fixture.cjs');
    fs.writeFileSync(file, "const fs=require('fs'),cp=require('child_process');const result=cp.spawnSync(process.argv[2],process.argv.slice(3),{stdio:'inherit',env:{...process.env,FX_OWNED_SCOPE:String(process.pid)}});process.exitCode=result.status===null?1:result.status;\n");
    return '\nrunall_prepare_command() { RUNALL_COMMAND=("$@"); if runall_needs_rtdb "$@"; then RUNALL_COMMAND=(node ' + JSON.stringify(file) + ' "$@"); fi; }\n';
}
function writeHarness(dir, body, timeoutSecs) {
    const h = path.join(dir, 'harness.sh');
    fs.writeFileSync(h,
        'pass=0; fail=0; skip=0; partial=0\n' +
        'CHECKER_TIMEOUT=' + (timeoutSecs || 30) + '\n' +
        'if command -v timeout >/dev/null 2>&1; then HAS_TIMEOUT=1; else HAS_TIMEOUT=0; fi\n' +
        block + '\n' + privateOwnedFixture(dir) + body + '\n' +
        'if declare -F runall_drain >/dev/null; then runall_drain || exit $?; fi\n' +
        'if declare -F runall_cleanup_owned >/dev/null; then runall_cleanup_owned; fi\n' +
        'if declare -F runall_summary >/dev/null; then runall_summary; fi\n' +
        'if declare -F runall_exit_status >/dev/null; then runall_exit_status; exit $?; fi\n' +
        'exit "$fail"\n');
    return h;
}

function runHarness(dir, body, extraEnv, timeoutSecs, limitMs) {
    try { fs.rmSync(path.join(dir, 'fx.log'), { force: true }); } catch (e) {}
    const h = writeHarness(dir, body, timeoutSecs);
    const t0 = Date.now();
    // limitMs ➜ SIGKILL ៖ shell ដែលជាប់ក្នុង expansion មិនរត់ trap TERM ទេ ➜ ពិដានត្រូវបញ្ចប់វាពិតប្រាកដ
    const r = cp.spawnSync('bash', [h], { cwd: dir, env: harnessEnv(dir, extraEnv), encoding: 'utf8', timeout: limitMs || 90000,
        killSignal: limitMs ? 'SIGKILL' : 'SIGTERM', maxBuffer: 64 * 1024 * 1024 });
    if (r.error || r.signal || !Number.isInteger(r.status) || [126, 127, 137, 143].includes(r.status)) throw new Error('ម៉ាស៊ីនរត់ក្លែងមិនបានបញ្ចប់ដោយ exit code ដែលអាចវាស់បាន');
    return { rc: r.status, out: String(r.stdout || '') + String(r.stderr || ''), ms: Date.now() - t0, events: readLog(dir) };
}


{
    const invoke=result=>vm.runInNewContext('('+runHarness.toString()+')',{
        fs:{rmSync(){}},path,writeHarness:()=>'/synthetic/harness.sh',harnessEnv:()=>({}),Date,
        cp:{spawnSync:()=>result},readLog:()=>[]
    })('/synthetic','');
    const failures=[{status:null,error:{code:'EAGAIN'}},{status:null,error:{code:'ETIMEDOUT'}},{status:null,signal:'SIGKILL'},
        {status:1,error:{code:'ENOBUFS'}},...[126,127,137,143].map(status=>({status}))];
    ok('ម៉ាស៊ីនរត់ក្លែងបដិសេធ spawn/timeout/signal/overflow និង shell crash ប៉ុន្តែរក្សា exit code ពិត',
        failures.every(result=>{try{invoke(result);return false;}catch(_){return true;}})
        && [0,1,2,5].every(status=>invoke({status}).rc===status));
}

function readLog(dir) {
    let text = '';
    try { text = fs.readFileSync(path.join(dir, 'fx.log'), 'utf8'); } catch (e) { return []; }
    return text.split('\n').filter(Boolean).map((l) => {
        const [kind, name, at, pid] = l.split(' ');
        return { kind, name, at: Number(at), pid: Number(pid) };
    });
}

// ចន្លោះពេល [start,end] ក្នុងមួយ fixture ➜ ចំនួនជាន់គ្នាអតិបរមា (តាម predicate)
function intervals(events) {
    const map = new Map();
    for (const e of events) {
        const cur = map.get(e.name) || { name: e.name };
        if (e.kind === 'start') cur.start = e.at;
        if (e.kind === 'end') cur.end = e.at;
        map.set(e.name, cur);
    }
    return [...map.values()].filter((x) => x.start !== undefined);
}
function maxOverlap(events, pick) {
    const pts = [];
    for (const iv of intervals(events)) {
        if (pick && !pick(iv.name)) continue;
        pts.push([iv.start, 1], [iv.end === undefined ? Infinity : iv.end, -1]);
    }
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let cur = 0, max = 0;
    for (const [, d] of pts) { cur += d; max = Math.max(max, cur); }
    return max;
}
function started(events) { return new Set(events.filter((e) => e.kind === 'start').map((e) => e.name)); }
function checkerLines(out) {
    return out.split('\n').filter((l) => /^ {2}\S/.test(l) && !/^ {2}(ok|FAIL) /.test(l));
}
function stripTime(line) { return line.replace(/\s+(?:\d+\.\ds|—)\s{2}/, '  ').replace(/\s+/g, ' ').trim(); }

// ═══ ១. ស្របគ្នាពិត · លំដាប់ output ស្ថិតស្ថេរ · ពេលវេលា · សេចក្តីសង្ខេប ═══
console.log('=== ១. lane ស្របគ្នា ➜ output តាមលំដាប់បញ្ជី · ពេលក្នុងមួយ checker · សេចក្តីសង្ខេប ===');
const SLEEPS = [1300, 900, 800, 700, 600, 500, 400, 300, 200, 100, 50, 0];
const c1 = newCase(SLEEPS.map((ms, i) => ['tools/audit-tools/fx-' + String(i).padStart(2, '0') + '.js',
    i === 4 ? { ms, code: 1, out: ['  FAIL  ក្លែង'] }
        : i === 7 ? { ms, out: ['   ok    a', 'SKIP គ្មាន emulator'] }
            : i === 9 ? { ms, out: ['SKIP គ្មាន browser'] }
                : { ms, out: ['   ok    a', '   ok    b'] }]));
const body1 = 'section "== ក្រុម ក =="\n' +
    'for t in fx-00 fx-01 fx-02 fx-03 fx-04 fx-05; do run "$t" node "tools/audit-tools/$t.js"; done\n' +
    'section "== ក្រុម ខ =="\n' +
    SLEEPS.slice(6).map((_, k) => { const t = 'fx-' + String(k + 6).padStart(2, '0'); return 'run "' + t + '" node tools/audit-tools/' + t + '.js'; }).join('\n');
const par = runHarness(c1, body1, { RUNALL_JOBS: '4', RUNALL_BROWSER_JOBS: '2' });
const seq = runHarness(c1, body1, { RUNALL_JOBS: '1' });
const sumSleep = SLEEPS.reduce((a, b) => a + b, 0);
const parOverlap = maxOverlap(par.events);
ok('⛔ RUNALL_JOBS=4 ➜ checker រត់ជាន់គ្នាពិត ៤ (វាស់ពីចន្លោះ start/end · ឃើញ ' + parOverlap + ')',
    parOverlap === 4, { overlap: parOverlap, events: par.events.length });
ok('⛔ ពេលរត់ស្របគ្នា < ៦០% នៃផលបូកពេលដេក (' + par.ms + 'ms ធៀប ' + sumSleep + 'ms)',
    par.ms < sumSleep * 0.6, { par: par.ms, sum: sumSleep });
const seqOverlap = maxOverlap(seq.events);
ok('RUNALL_JOBS=1 ➜ ជាជួរពិត (ជាន់គ្នាអតិបរមា ១ · ឃើញ ' + seqOverlap + ')', seqOverlap === 1 && seq.events.length >= 24,
    { overlap: seqOverlap, events: seq.events.length });
const names = SLEEPS.map((_, i) => 'fx-' + String(i).padStart(2, '0'));
const parOrder = checkerLines(par.out).map((l) => l.trim().split(/\s+/)[0]).filter((n) => names.includes(n));
ok('⛔ output តាមលំដាប់បញ្ជី ទោះ checker ចប់ក្រោយគេនៅខាងមុខ', JSON.stringify(parOrder) === JSON.stringify(names), parOrder);
const endOrder = par.events.filter((e) => e.kind === 'end').map((e) => e.name);
ok('probe ៖ ការវាស់លំដាប់មានន័យ — fx-00 (ដំបូងក្នុងបញ្ជី) ពិតជាចប់ក្រោយ fx-01 · fx-02 · fx-03',
    endOrder.length >= 10 && ['tools/audit-tools/fx-01.js', 'tools/audit-tools/fx-02.js', 'tools/audit-tools/fx-03.js']
        .every((n) => endOrder.indexOf(n) !== -1 && endOrder.indexOf(n) < endOrder.indexOf('tools/audit-tools/fx-00.js')), endOrder);
const hdrA = par.out.indexOf('== ក្រុម ក =='), hdrB = par.out.indexOf('== ក្រុម ខ ==');
ok('ក្បាលផ្នែកឈរត្រូវកន្លែង (ក មុន fx-00 · ខ ចន្លោះ fx-05 និង fx-06)',
    hdrA !== -1 && hdrA < par.out.indexOf('  fx-00 ') && par.out.indexOf('  fx-05 ') < hdrB && hdrB < par.out.indexOf('  fx-06 '),
    { hdrA, hdrB });
const parLines = checkerLines(par.out).filter((l) => names.includes(l.trim().split(/\s+/)[0]));
const seqLines = checkerLines(seq.out).filter((l) => names.includes(l.trim().split(/\s+/)[0]));
ok('output ស្របគ្នា ≡ output ជាជួរ (លើកលែងជួរពេល)',
    parLines.length === 12 && JSON.stringify(parLines.map(stripTime)) === JSON.stringify(seqLines.map(stripTime)),
    { par: parLines.map(stripTime), seq: seqLines.map(stripTime) });
ok('ជួរ checker នីមួយៗមានពេលវេលា (ឧ. «1.8s»)', parLines.length === 12 && parLines.every((l) => /\s\d+\.\ds\s{2}/.test(l)),
    parLines.slice(0, 3));
const want = { 'fx-00': 'PASS  (2)', 'fx-04': '*** FAIL ***', 'fx-07': 'PARTIAL PASS (1; SKIP គ្មាន emulator)', 'fx-09': 'SKIPPED (គ្មាន browser)' };
const verdictOk = Object.entries(want).every(([n, v]) => parLines.some((l) => l.trim().startsWith(n) && l.includes(v)));
ok('សាលក្រមដូច run() ជំនាន់មុន (PASS (n) · PARTIAL PASS · SKIPPED · *** FAIL ***)', verdictOk, parLines);
ok('FAIL បង្ហាញ output របស់ checker (ចូលបន្ទាត់)', /\*\*\* FAIL \*\*\*\n {6}\s*FAIL {2}ក្លែង/.test(par.out),
    par.out.slice(0, 600));
ok('exit code = ចំនួន FAIL (១)', par.rc === 1 && seq.rc === 1, { par: par.rc, seq: seq.rc });
ok('សេចក្តីសង្ខេបរាយឈ្មោះ ❌/◐/⊘', /❌ ធ្លាក់ \(1\) ៖ fx-04/.test(par.out) && /◐ មួយផ្នែក \(1\) ៖ fx-07/.test(par.out)
    && /⊘ រំលង \(1\) ៖ fx-09/.test(par.out), par.out.split('===')[par.out.split('===').length - 1]);
const slowAt = par.out.indexOf('យឺតជាងគេ');
const slow = slowAt === -1 ? [] : par.out.slice(slowAt).split('\n').slice(1)
    .filter((l) => /^\s+\d+\.\ds\s{2}\S/.test(l)).map((l) => l.trim().split(/\s+/));
const slowMs = slow.map((p) => Math.round(parseFloat(p[0]) * 1000));
ok('១០ យឺតជាងគេ ៖ ១០ ជួរ · តម្រៀបចុះ · fx-00 នៅលើគេ', slow.length === 10 && slow[0][1] === 'fx-00'
    && slowMs.every((v, k) => k === 0 || slowMs[k - 1] >= v), slow);
ok('បន្ទាត់ចុងក្រោយរក្សាទម្រង់ដើម («❌ ធ្លាក់ N  (ជោគជ័យ …)»)',
    /\n❌ ធ្លាក់ 1 {2}\(ជោគជ័យ 9, មួយផ្នែក 1, រំលង 1\)\s*$/.test(par.out), par.out.slice(-200));

const incomplete = newCase([
    ['tools/audit-tools/fx-pass.js', {}],
    ['tools/audit-tools/fx-skip.js', { out: [], dependencyEnv: 'FX_DEPENDENCY_READY' }],
    ['tools/audit-tools/fx-partial.js', { dependencyEnv: 'FX_DEPENDENCY_READY' }]
]);
const incompleteBody = ['pass', 'skip', 'partial'].map((name) => 'run "fx-' + name + '" node tools/audit-tools/fx-' + name + '.js').join('\n');
const incompleteState = path.join(incomplete, 'state.tsv');
const unavailable = runHarness(incomplete, incompleteBody, { RUNALL_STATE: incompleteState, RUNALL_TREE_HASH: 'dependency-boundary' });
ok('⛔ SKIPPED/PARTIAL ដោយគ្មាន FAIL នៅតែមិនពេញលេញ — គ្មានស្លាកបៃតង «ទាំងអស់»',
    unavailable.rc === 0 && /◐ មួយផ្នែក \(1\)/.test(unavailable.out) && /⊘ រំលង \(1\)/.test(unavailable.out)
    && /⚠️[^\n]*មិនពេញលេញ/.test(unavailable.out) && !/✅|ជោគជ័យទាំងអស់/.test(unavailable.out), unavailable.out.slice(-600));
for (const name of ['skip', 'partial']) {
    const singleBody = 'run "fx-' + name + '" node tools/audit-tools/fx-' + name + '.js';
    for (const selected of [false, true]) {
        const one = runHarness(incomplete, selected ? incompleteBody : singleBody, selected ? { RUNALL_ONLY: 'fx-' + name } : {});
        ok('⛔ ' + name + ' តែមួយ (' + (selected ? 'RUNALL_ONLY' : 'ពេញបញ្ជី') + ') ក៏ត្រូវរាយមិនពេញលេញ',
            one.rc === 0 && /⚠️[^\n]*មិនពេញលេញ/.test(one.out) && !/✅|ជោគជ័យទាំងអស់/.test(one.out), one.out.slice(-300));
    }
}
const available = runHarness(incomplete, incompleteBody, {
    RUNALL_STATE: incompleteState, RUNALL_TREE_HASH: 'dependency-boundary', RUNALL_RESUME: '1', FX_DEPENDENCY_READY: '1'
});
ok('⛔ dependency មកវិញ ៖ RESUME រត់ SKIPPED និង PARTIAL ឡើងវិញ ហើយរក្សាតែ PASS',
    JSON.stringify([...started(available.events)].sort()) === JSON.stringify(['tools/audit-tools/fx-partial.js', 'tools/audit-tools/fx-skip.js'])
    && /↺ យកពី state មុន 1 · រត់ក្នុងជុំនេះ 2/.test(available.out), available.out.slice(-600));
ok('ទិសផ្ទុយ ៖ checker គ្រប់វាស់ពេញលេញ ទើបប្រកាសជោគជ័យទាំងអស់',
    available.rc === 0 && /✅ ជោគជ័យទាំងអស់[^\n]*3 ពេញលេញ, 0 មួយផ្នែក, រំលង 0/.test(available.out), available.out.slice(-300));

// ⛔ ការចេញ 0 មិនអាចលាក់ FAIL · output ទទេ · SKIP មានចន្លោះបានទេ។
const falseGreen = newCase([
    ['tools/audit-tools/fx-empty.js', { out: [] }],
    ['tools/audit-tools/fx-cross.js', { out: ['  ❌ ក្លែង'] }],
    ['tools/audit-tools/fx-mention.js', { out: ['  ok    រាយពាក្យ FAIL និង ❌ តែមិនមែនសាលក្រមធ្លាក់'] }],
    ['tools/audit-tools/fx-false-green.js', { out: ['  FAIL  ក្លែង', '   ok    ក្លែង'] }],
    ['tools/audit-tools/fx-indented-skip.js', { out: ['  SKIP គ្មាន dependency'] }]
]);
for (const name of ['empty', 'false-green', 'cross']) {
    const r = runHarness(falseGreen, 'run "fx-' + name + '" node tools/audit-tools/fx-' + name + '.js');
    ok('⛔ exit 0 ប៉ុន្តែ ' + name + ' ត្រូវ FAIL', r.rc !== 0 && /FAIL/.test(r.out), r.out);
}
const mentionedFailure = runHarness(falseGreen, 'run "fx-mention" node tools/audit-tools/fx-mention.js');
ok('ទិសផ្ទុយ ៖ ពាក្យ FAIL/❌ ក្នុងការអះអាងដែលជោគជ័យ មិនមែន FAIL', mentionedFailure.rc === 0 && /PASS/.test(mentionedFailure.out), mentionedFailure.out);
const indentedSkip = runHarness(falseGreen, 'run "fx-indented-skip" node tools/audit-tools/fx-indented-skip.js');
ok('⛔ SKIP មានចន្លោះខាងមុខ មិនមែន PASS', /SKIPPED/.test(indentedSkip.out) && !/✅/.test(indentedSkip.out), indentedSkip.out);
const strictSkip = runHarness(falseGreen, 'run "fx-indented-skip" node tools/audit-tools/fx-indented-skip.js', { RUNALL_STRICT: '1' });
ok('⛔ RUNALL_STRICT=1 ៖ dependency មិនបានវាស់ ត្រូវ exit មិនសូន្យ', strictSkip.rc !== 0, strictSkip.out);
// ⛔ សាលក្រមអាន output ជាឯកសារក្នុងពេលលីនេអ៊ែរ ៖ checker ដែលបោះពុម្ពបន្ទាត់ធំ (របាយការណ៍ JSON ច្រើន MB) មិនអាចបង្កក
//    shell មេបានទេ (`${out//[[:space:]]/}` ក្នុង locale UTF-8 ប្រើពេល quadratic ➜ shell មេរវល់ ១០០% CPU · មិន reap ·
//    មិនចាប់ផ្តើម checker ថ្មី ហើយ `timeout` របស់ checker មិនការពារវា) ➜ ១ MB ក្នុង C.UTF-8 ត្រូវចប់ក្នុងពេលខ្លី និងរក្សាសាលក្រមដដែល។
const UTF8 = { LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' };
const bigOutput = newCase([
    ['tools/audit-tools/fx-big-pass.js', { bigLine: 500000, out: ['  ok    បន្ទាត់ធំ'] }],
    ['tools/audit-tools/fx-big-fail.js', { bigLine: 500000, out: ['  ok    មុន', '  FAIL  ក្រោយបន្ទាត់ធំ'] }],
    ['tools/audit-tools/fx-big-blank.js', { bigLine: 500000, bigText: ' \t', out: [] }],
    ['tools/audit-tools/fx-big-skip.js', { bigLine: 500000, out: ['  SKIP គ្មាន dependency'] }]
]);
const bigPass = runHarness(bigOutput, 'run "fx-big-pass" node tools/audit-tools/fx-big-pass.js', UTF8, undefined, 45000);
ok('⛔ output ១ MB (C.UTF-8) ៖ សាលក្រម PASS ក្នុងពេលខ្លី (មិនបង្កក shell មេ)', bigPass.rc === 0
    && /fx-big-pass[^\n]*PASS {2}\(1\)/.test(bigPass.out) && bigPass.ms < 30000, { ms: bigPass.ms, rc: bigPass.rc, tail: bigPass.out.slice(-300) });
const bigFail = runHarness(bigOutput, 'run "fx-big-fail" node tools/audit-tools/fx-big-fail.js', UTF8, undefined, 45000);
ok('⛔ output ធំ ៖ បន្ទាត់ FAIL ក្រោយបន្ទាត់ធំនៅតែជា FAIL', bigFail.rc !== 0 && /fx-big-fail[^\n]*\*\*\* FAIL/.test(bigFail.out)
    && bigFail.ms < 30000, { ms: bigFail.ms, rc: bigFail.rc });
const bigBlank = runHarness(bigOutput, 'run "fx-big-blank" node tools/audit-tools/fx-big-blank.js', UTF8, undefined, 45000);
ok('⛔ output ធំដែលមានតែចន្លោះ ៖ នៅតែជា output ទទេ (FAIL)', bigBlank.rc !== 0 && /fx-big-blank[^\n]*output ទទេ/.test(bigBlank.out)
    && bigBlank.ms < 30000, { ms: bigBlank.ms, rc: bigBlank.rc });
const bigSkip = runHarness(bigOutput, 'run "fx-big-skip" node tools/audit-tools/fx-big-skip.js', UTF8, undefined, 45000);
ok('⛔ output ធំ ៖ SKIP ក្រោយបន្ទាត់ធំនៅតែជា SKIPPED', /fx-big-skip[^\n]*SKIPPED/.test(bigSkip.out) && bigSkip.ms < 30000,
    { ms: bigSkip.ms, tail: bigSkip.out.slice(-200) });
// ⛔ exit 0 ដោយ event loop ហូរអស់ ≠ សេចក្តីសង្ខេប ៖ checker ដែល `await` promise ដែលមិនដែល settle បោះពុម្ព ok ខ្លះ ហើយ
//    Node ចេញ 0 ដោយគ្មានការអះអាងនៅសល់ ➜ ម៉ាស៊ីនរត់ត្រូវទាមទារការសម្រេច exit code ពី checker (`process.exitCode = 0` ·
//    `process.exit(0)`) មិនមែនទទួល exit 0 ធម្មជាតិ។ ទិសផ្ទុយ ៖ checker ដែលបន្ថយ exit code ខ្លួនឯង នៅ PASS។
const drained = newCase([
    ['tools/audit-tools/fx-hung-await.js', { drain: 'await', out: ['  ok    ក្បាល', '  ok    មុន await ដែលមិនដែល settle'] }],
    ['tools/audit-tools/fx-fall-off.js', { drain: 'fall', out: ['  ok    គ្មានការសម្រេច exit code'] }],
    ['tools/audit-tools/fx-lowered.js', { drain: 'lowered', out: ['  ok    សេចក្តីសង្ខេបបន្ថយ exit code'] }]
]);
for (const name of ['hung-await', 'fall-off']) {
    const r = runHarness(drained, 'run "fx-' + name + '" node tools/audit-tools/fx-' + name + '.js', { RUNALL_STRICT: '1' });
    ok('⛔ exit 0 ដោយ event loop ហូរអស់ (' + name + ') ត្រូវ FAIL មិនមែន PASS', r.rc !== 0
        && new RegExp('fx-' + name + '[^\\n]*\\*\\*\\* FAIL').test(r.out) && !/✅/.test(r.out), r.out);
}
const hungAwait = runHarness(drained, 'run "fx-hung-await" node tools/audit-tools/fx-hung-await.js');
ok('⛔ checker ដែល await មិនដែល settle ៖ output ប្រាប់ថាគ្មានការសម្រេច exit code (មិនមែន FAIL គ្មានមូលហេតុ)',
    /ZOE_RUNALL_EXIT_GUARD/.test(hungAwait.out) && !hungAwait.events.some((e) => e.kind === 'end'), hungAwait.out);
const lowered = runHarness(drained, 'run "fx-lowered" node tools/audit-tools/fx-lowered.js', { RUNALL_STRICT: '1' });
ok('ទិសផ្ទុយ ៖ checker ដែលសេចក្តីសង្ខេបបន្ថយ exit code ខ្លួនឯង នៅ PASS', lowered.rc === 0
    && /fx-lowered[^\n]*PASS/.test(lowered.out) && !/ZOE_RUNALL_EXIT_GUARD/.test(lowered.out), lowered.out);
// ⛔ កិច្ចសន្យាជារបស់ checker job តែប៉ុណ្ណោះ ៖ កូនរបស់វា (`spawn` · `fork`) មិនទទួល env/ការ preload ដែលសកម្ម ➜ vitest ·
//    emulator · checker កូនរបស់ meta-checker ដែលចេញ 0 ធម្មជាតិមិនត្រូវប្រែជា exit 1 ទេ។
fs.writeFileSync(path.join(drained, 'tools/audit-tools', 'fx-children.js'), [
    "const cp = require('child_process');",
    "const env = cp.spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.env.ZOE_RUNALL_EXIT_GUARD || \"\"))'], { encoding: 'utf8' });",
    "const spawned = cp.spawnSync(process.execPath, ['-e', 'console.log(1)'], { encoding: 'utf8' });",
    "const forked = cp.fork(require('path').join(__dirname, '../..', 'fx-forked-child.js'), [], { silent: true });",
    "forked.on('exit', (code) => {",
    "    const good = env.stdout === '' && spawned.status === 0 && code === 0;",
    "    console.log(good ? '  ok    កូនមិនទទួលកិច្ចសន្យា exit' : '  FAIL  កូនទទួលកិច្ចសន្យា ' + JSON.stringify([env.stdout, spawned.status, code]));",
    "    process.exitCode = good ? 0 : 1;",
    "});"
].join('\n') + '\n');
fs.writeFileSync(path.join(drained, 'fx-forked-child.js'), "if (!process.execArgv.some((a) => /runall-exit-guard/.test(a))) process.exitCode = 3;\nconsole.log('forked');\n");
const children = runHarness(drained, 'run "fx-children" node tools/audit-tools/fx-children.js');
ok('ទិសផ្ទុយ ៖ កូន spawn/fork របស់ checker មិនទទួល env ឬកិច្ចសន្យា exit (ចេញ 0 ធម្មជាតិនៅ 0)',
    children.rc === 0 && /fx-children[^\n]*PASS/.test(children.out), children.out);
// ⛔ deadline ពិតរបស់ job ទៅដល់ checker (`RUNALL_JOB_TIMEOUT` = ពិដាន · `RUNALL_JOB_STARTED_MS` = ពេលចាប់ផ្តើម) ➜ meta-checker
//    ចែកថវិកាកូនតាមវា ជំនួសលេខថេរ (exit-code-integrity)។
fs.writeFileSync(path.join(drained, 'tools/audit-tools', 'fx-deadline.js'),
    "require('fs').writeFileSync(process.env.FX_LOG + '.deadline', JSON.stringify([process.env.RUNALL_JOB_TIMEOUT, Number(process.env.RUNALL_JOB_STARTED_MS), Date.now()]));\n"
    + "console.log('  ok    deadline');\nprocess.exitCode = 0;\n");
const deadlineEnvT0 = Date.now();
const deadlineEnv = runHarness(drained, 'run "fx-deadline" node tools/audit-tools/fx-deadline.js', {}, 37);
let deadlineSeen = null;
try { deadlineSeen = JSON.parse(fs.readFileSync(path.join(drained, 'fx.log.deadline'), 'utf8')); } catch (e) {}
ok('⛔ checker ទទួល deadline ពិតរបស់ job ៖ RUNALL_JOB_TIMEOUT = CHECKER_TIMEOUT · RUNALL_JOB_STARTED_MS ក្នុងចន្លោះការរត់',
    deadlineEnv.rc === 0 && Array.isArray(deadlineSeen) && deadlineSeen[0] === '37'
    && deadlineSeen[1] >= deadlineEnvT0 && deadlineSeen[1] <= deadlineSeen[2], { seen: deadlineSeen, out: deadlineEnv.out.slice(-400) });
const unguarded = newCase([['tools/audit-tools/fx-plain.js', {}]]);
fs.rmSync(path.join(unguarded, 'tools/audit-tools', 'runall-exit-guard.cjs'), { force: true });
const missingGuard = runHarness(unguarded, 'run "fx-plain" node tools/audit-tools/fx-plain.js');
ok('⛔ ឯកសារកិច្ចសន្យា exit បាត់ ➜ job node FAIL (មិនរត់ដោយគ្មានកិច្ចសន្យាស្ងាត់ៗ)',
    missingGuard.rc !== 0 && /fx-plain[^\n]*\*\*\* FAIL/.test(missingGuard.out), missingGuard.out);
// ⛔ `missing-name-guard.cjs` (preload ដដែល) ៖ កូដ App ក្នុង sandbox ហៅឈ្មោះពិតដែលខ្វះ ហើយ `catch` លេប ➜ checker មិនបៃតង។
//    ករណីរត់ក្រោម preload ពិតរបស់ tree នេះ (បញ្ជីឈ្មោះពិតរបស់ App) មិនមែនច្បាប់ចម្លង
function guardedChecker(body, env) {
    const file = path.join(TMP, 'fx-names-' + (++caseNo) + '.js');
    fs.writeFileSync(file, "const vm = require('vm'); const ctx = vm.createContext({ seen: [] });\n" + body + "\nconsole.log('  ok    fixture');\nprocess.exitCode = 0;\n");
    const r = cp.spawnSync(process.execPath, ['--require', EXIT_GUARD, file], { encoding: 'utf8', timeout: 60000, env: Object.assign({}, process.env, { ZOE_RUNALL_EXIT_GUARD: '1' }, env || {}) });
    return { rc: r.status, out: r.stdout + r.stderr };
}
const swallowed = (name) => "vm.runInContext('function work() { try { return " + name + "(1); } catch (error) { return null; } }', ctx); vm.runInContext('work()', ctx);";
const missingApp = guardedChecker(swallowed('getServerNow'));
ok('⛔ sandbox ខ្វះ function ពិតរបស់ App ដែល `catch` លេប ➜ checker FAIL ដោយប្រាប់ឈ្មោះ និង function ដែលហៅ',
    missingApp.rc === 1 && /missing-name-guard[^\n]*1[\s\S]*`getServerNow` ×1 ក្នុង work/.test(missingApp.out), missingApp);
const missingKeygen = guardedChecker(swallowed('refreshKeyList'));
ok('⛔ ឈ្មោះពិតរបស់ ZoeKeyGen ដែលខ្វះ ➜ FAIL ដូចគ្នា', missingKeygen.rc === 1 && /`refreshKeyList` ×1/.test(missingKeygen.out), missingKeygen);
const missingBrowser = guardedChecker(swallowed('someBrowserOnlyApi') + swallowed('indexedDB'));
ok('ទិសផ្ទុយ ៖ ឈ្មោះបរិស្ថានដែលមិនមែនរបស់ App ខ្វះ ➜ មិន FAIL', missingBrowser.rc === 0 && !/missing-name-guard/.test(missingBrowser.out), missingBrowser);
const completeNames = guardedChecker("ctx.getServerNow = () => 5;" + swallowed('getServerNow'));
ok('ទិសផ្ទុយ ៖ sandbox មានឈ្មោះគ្រប់ ➜ PASS', completeNames.rc === 0 && !/missing-name-guard/.test(completeNames.out), completeNames);
const blindNames = guardedChecker("require('inspector').url; " + swallowed('getServerNow') + " process.exit(0);");
ok('⛔ checker ចេញដោយ `process.exit(0)` ➜ ឈ្មោះដែលខ្វះនៅតែ FAIL', blindNames.rc === 1 && /`getServerNow`/.test(blindNames.out), blindNames);
// ⛔ A1109 ៖ thread អ្នកមើលដែលចេញភ្លាមក្រោយ `session.disconnect()` បំផ្លាញផ្នែករបស់វា ខណៈ thread មេកំពុងឆ្លើយទៅវា ➜ Node abort (exit 134)
//    ម្តងៗ ទោះ checker ចប់ត្រឹមត្រូវ។ thread ត្រូវនៅរស់រហូតដល់ process មេបិទ ៖ រាប់ thread ពិតរបស់ process ក្រោយ handler របស់អ្នកយាម។
if (process.platform === 'linux') {
    const watcherAlive = guardedChecker("const tasks = () => require('fs').readdirSync('/proc/self/task').length; const before = tasks();\n"
        + "process.on('exit', () => { const until = Date.now() + 500; while (Date.now() < until); console.log('  ok    threads ' + before + ' ' + tasks()); });");
    const threads = /threads (\d+) (\d+)/.exec(watcherAlive.out) || [];
    ok('⛔ thread របស់ missing-name-guard នៅរស់រហូតដល់ checker បិទ (ចេញមុន ➜ Node abort ម្តងៗ)',
        watcherAlive.rc === 0 && Number(threads[1]) > 1 && threads[1] === threads[2], watcherAlive);
}
const shellJob = runHarness(unguarded, 'run "fx-shell" bash -c \'printf "  ok    shell\\n"\'');
ok('ទិសផ្ទុយ ៖ job ដែលមិនមែន node (bash) មិនត្រូវការឯកសារកិច្ចសន្យា', shellJob.rc === 0 && /fx-shell[^\n]*PASS/.test(shellJob.out), shellJob.out);
const stablePlan = newCase([['tools/audit-tools/fx-plan.js', {}]]);
const stableBody = 'if [ "$FX_SKIP" = 1 ]; then skipm "fx-plan"; else run "fx-plan" node tools/audit-tools/fx-plan.js; fi\n' +
    'printf "IDENTITY=%s LANE=%s\\n" "${J_ID[0]}" "${J_LANE[0]}"';
const planReady = runHarness(stablePlan, stableBody);
const planMissing = runHarness(stablePlan, stableBody, { FX_SKIP: '1' });
ok('⛔ dependency បាត់មិនប្តូរអត្តសញ្ញាណ ឬ lane សម្រាប់ shard',
    /IDENTITY=fx-plan LANE=any/.test(planReady.out) && /IDENTITY=fx-plan LANE=any/.test(planMissing.out), { ready: planReady.out, missing: planMissing.out });

const hashFunction = runall.slice(runall.indexOf('runall_tree_hash() '), runall.indexOf('zoe_build_audit() {'));
ok('⛔ ស្រង់ hash function ពិតបាន', hashFunction.startsWith('runall_tree_hash() ') && hashFunction.includes('sha1sum'));
const hashRepo = fs.mkdtempSync(path.join(TMP, 'hash-'));
cp.spawnSync('git', ['init', '-q'], { cwd: hashRepo });
fs.writeFileSync(path.join(hashRepo, 'tracked'), 'guard');
cp.spawnSync('git', ['add', 'tracked'], { cwd: hashRepo });
const hashReady = cp.spawnSync('bash', ['-c', hashFunction + '\nrunall_tree_hash \"$1\"', '_', hashRepo], { encoding: 'utf8' });
ok('ទិសផ្ទុយ ៖ hash tree ដែលអានបាន ចេញ 0 និង hash', hashReady.status === 0 && /^[a-f0-9]{16}\s*$/.test(hashReady.stdout), hashReady);
// ⛔ seed និងទំហំ matrix ប្តូរ ភស្តុតាងចាស់មិនអាចជំនួសការរត់ថ្មី។
const coverageKeys = ['FUZZ_RUN0', 'FUZZ_RUNS', 'FUZZ_OPS', 'FUZZ_APPS', 'CFUZZ_RUN0', 'CONNFUZZ_OPS',
    'MFUZZ_RUNS', 'APPWRITES_RUNS', 'MONEYMD_RUN0', 'SBMONEY_SHOPS', 'SBPARITY_SEED', 'ZTOBANNER_FUZZ_RUNS',
    'FBPROVISION_MUTATIONS', 'SBDATA_MUTATIONS', 'SCANREMOVE_STATIC_ONLY', 'SCANSDK_MONTH_WIRE',
    'KHMERTZ_PROBE', 'EXITCODE_CHILD', 'CI', 'GITHUB_ACTIONS', 'RUNNER_ENVIRONMENT', 'NODE_ENV',
    'CHECKER_TIMEOUT', 'EXITCODE_TIMEOUT_MS', 'ZOEWSUITE_STEP_TIMEOUT_MS'];
const externalKeys = ['FUZZ_APP_DIR', 'ZOE_REPO_ROOT', 'VERSIONSCOPE_BASE', 'SCANRULES_RULES_FILE', 'LICENSE_JS',
    'CHROMIUM_PATH', 'PLAYWRIGHT_BROWSERS_PATH', 'SUPABASE_MIGRATION_BASE', 'KEYLIST_APP_JS', 'PURITY_SRC',
    'SLOTCHECK_SRC', 'NOTICE_FILE', 'DIST_DIR', 'ANDROIDCHECK_ROOT', 'ZOEW_HISTORY_TEST_DIST',
    'SUPABASE_ADMIN_SESSION_BASELINE', 'SUPABASE_RESET_BASELINE', 'FBPROVISION_DEPS_DIR', 'SUPABASE_DEPS_DIR',
    'SUPABASE_PG_BIN', 'ZOEW_TEST_BROWSER', 'ZOE_RTDB_JAR', 'NODE_OPTIONS', 'VERSIONSCOPE_GIT_DIR',
    'NODE_PATH', 'ZOE_NODE_MODULES', 'F03_NATIVE_EMULATOR_URL', 'SCANRULES_EMU_PORT',
    'FIREBASE_DATABASE_EMULATOR_HOST', 'LEDGEREMU_PORT', 'IMPORTPAIRED_BASE_SOURCE'];
function coverageHash(extra) {
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
        if (coverageKeys.includes(key) || externalKeys.includes(key) || /(?:_APP_DIR|_CHROME|_PORT)$/.test(key)) delete env[key];
    }
    const result = cp.spawnSync('bash', ['-c', hashFunction + '\nrunall_tree_hash "$1"', '_', hashRepo],
        { encoding: 'utf8', env: { ...env, ...extra } });
    return result.status === 0 ? result.stdout.trim() : null;
}
const defaultCoverageHash = coverageHash({});
for (const key of coverageKeys) {
    const first = coverageHash({ [key]: '1' }), changed = coverageHash({ [key]: '2' });
    ok('⛔ RESUME hash ត្រូវស្គាល់ការប្តូរ ' + key,
        first !== null && changed !== null && first !== changed && first !== defaultCoverageHash
            && coverageHash({ [key]: '' }) !== defaultCoverageHash, { first, changed });
}
for (const key of externalKeys) {
    const first = coverageHash({ [key]: 'same-input' }), second = coverageHash({ [key]: 'same-input' });
    ok('⛔ input ខាងក្រៅមិនអាចយក PASS ចាស់ដោយ path ដដែល ៖ ' + key,
        first !== null && second !== null && first !== second && first !== defaultCoverageHash);
}
const runtimeBin = fs.mkdtempSync(path.join(TMP, 'runtime-bin-'));
const runtimeNode = path.join(runtimeBin, 'node');
fs.writeFileSync(runtimeNode, '#!/bin/sh\nprintf "v24.0.0\\n"\n', { mode: 0o755 });
const runtimeEnv = { PATH: runtimeBin + path.delimiter + process.env.PATH };
const runtimeFirst = coverageHash(runtimeEnv);
fs.writeFileSync(runtimeNode, '#!/bin/sh\nprintf "v25.0.0\\n"\n', { mode: 0o755 });
const runtimeChanged = coverageHash(runtimeEnv);
ok('⛔ runtime version ថ្មីមិនអាចប្រើ PASS ចាស់',
    runtimeFirst !== null && runtimeChanged !== null && runtimeFirst !== runtimeChanged);
ok('ទិសផ្ទុយ ៖ dependency path ដែល runner បង្កើត មិនបិទ resume',
    coverageHash({ ZOE_NODE_MODULES: path.join(hashRepo, 'ZoeW', 'node_modules') }) === defaultCoverageHash);
ok('ទិសផ្ទុយ ៖ secret មិនត្រូវអាន ឬបញ្ចូលក្នុង hash',
    coverageHash({ ZTO_COOKIE: 'private-control' }) === defaultCoverageHash);
ok('ទិសផ្ទុយ ៖ lane និងការជ្រើសបន្តមិនប្តូរ hash',
    coverageHash({ RUNALL_JOBS: '1', RUNALL_RESUME: '1' }) === defaultCoverageHash);
const coverageCase = newCase([['tools/audit-tools/fx-coverage.js', {}]]);
const coverageState = path.join(coverageCase, 'state.tsv');
const coverageBody = 'run "fx-coverage" node tools/audit-tools/fx-coverage.js';
const seedZeroHash = coverageHash({ FUZZ_RUN0: '0' });
const coverageFirst = runHarness(coverageCase, coverageBody, { RUNALL_STATE: coverageState, RUNALL_TREE_HASH: seedZeroHash });
const coverageSame = runHarness(coverageCase, coverageBody,
    { RUNALL_STATE: coverageState, RUNALL_TREE_HASH: seedZeroHash, RUNALL_RESUME: '1' });
const coverageChanged = runHarness(coverageCase, coverageBody,
    { RUNALL_STATE: coverageState, RUNALL_TREE_HASH: coverageHash({ FUZZ_RUN0: '100' }), RUNALL_RESUME: '1' });
ok('ទិសផ្ទុយ ៖ seed ដដែលអាចយក PASS ពី state',
    coverageFirst.rc === 0 && coverageFirst.events.length === 2 && coverageSame.rc === 0 && coverageSame.events.length === 0);
ok('⛔ seed ថ្មីមិនអាចរាយ PASS ចាស់ ដោយគ្មានការវាស់ថ្មី',
    coverageChanged.rc === 2 && coverageChanged.events.length === 0
        && /ការកំណត់|input ខាងក្រៅ/.test(coverageChanged.out), coverageChanged.out);
fs.rmSync(path.join(hashRepo, 'tracked'));
const hashMissing = cp.spawnSync('bash', ['-c', hashFunction + '\nrunall_tree_hash "$1"', '_', hashRepo], { encoding: 'utf8' });
ok('⛔ hash អាន tracked file មិនបាន ត្រូវបដិសេធ មិនអាច RESUME លើភស្តុតាងខ្វះ', hashMissing.status === 1, hashMissing);
const copyFunction = runall.slice(runall.indexOf('zoe_measure_root() '), runall.indexOf('runall_tree_hash() '));
ok('⛔ ស្រង់ copy function ពិតបាន', copyFunction.startsWith('zoe_measure_root() ') && copyFunction.includes('tar -xf'));
const copyRepo = fs.mkdtempSync(path.join(TMP, 'copy-'));
fs.mkdirSync(path.join(copyRepo, 'ZoeW', 'dist-audit', 'ZoeW'), { recursive: true });
fs.writeFileSync(path.join(copyRepo, 'present'), 'guard');
const copyMissing = cp.spawnSync('bash', ['-c', copyFunction +
    '\ngit() { printf "present\\0missing\\0"; }; export ZOE_NODE_MODULES="$1/modules"; zoe_measure_root "$1" "$1/dest" git', '_', copyRepo], { encoding: 'utf8' });
ok('⛔ tar ប្រភពខ្វះ file ត្រូវបដិសេធ ទោះ tar ខាងទទួលចេញ 0', copyMissing.status === 1 && /missing/.test(copyMissing.stderr), copyMissing);

const copyReady = cp.spawnSync('bash', ['-c', copyFunction +
    '\ngit() { printf "present\\0"; }; export ZOE_NODE_MODULES="$1/modules"; zoe_measure_root "$1" "$1/dest" git', '_', copyRepo], { encoding: 'utf8' });
ok('ទិសផ្ទុយ ៖ copy tree ពេញ ចេញ 0 និងឯកសារពិត', copyReady.status === 0 && fs.readFileSync(path.join(copyRepo, 'dest', 'present'), 'utf8') === 'guard', copyReady);
for (const out of ['SKIP: dependency', 'SKIPPED dependency', 'PARTIAL PASS (1; SKIP dependency)']) {
    const dir = newCase([['tools/audit-tools/fx-summary.js', { out: [out] }]]);
    const result = runHarness(dir, 'run "fx-summary" node tools/audit-tools/fx-summary.js', { RUNALL_STRICT: '1' });
    ok('⛔ សេចក្តីសង្ខេបវាស់មិនពេញ ត្រូវ exit មិនសូន្យ ៖ ' + out, result.rc !== 0 && !/✅/.test(result.out), result.out);
}
const saturated = runHarness(newCase([]), 'fail=256');
ok('⛔ FAIL 256 មិនអាច wrap ទៅ exit 0', saturated.rc !== 0, saturated);

// ⛔ វាស់ command ខ្លីពីបញ្ជីពិត មិនមែនច្បាប់ចម្លងក្នុង fixture។
const inlineBlock = runall.slice(runall.indexOf('section "== ទម្លាប់គម្រោង =="'), runall.indexOf('\n# ⛔ ត្រង់នេះ ទើបបញ្ជី'));
ok('⛔ ស្រង់ command គម្រោងពិតបាន', inlineBlock.startsWith('section ') && (inlineBlock.match(/^run /gm) || []).length === 5);
function inlineCase(poison) {
    const dir = newCase([]);
    fs.mkdirSync(path.join(dir, 'tools/audit-tools'), { recursive: true });
    for (const name of ['react-view.js', 'source-locator.js']) fs.copyFileSync(path.join(ROOT, 'tools/audit-tools', name), path.join(dir, 'tools/audit-tools', name));
    for (const app of ['ZoeW', 'ZoeKeyGen']) {
        fs.mkdirSync(path.join(dir, app), { recursive: true });
        for (const name of ['app.js', 'license-verify.js', 'error-reporting.js']) fs.writeFileSync(path.join(dir, app, name), 'const valid = 1;\n');
    }
    fs.writeFileSync(path.join(dir, 'firebase-database.rules.json'), '{}');
    fs.writeFileSync(path.join(dir, 'ZoeKeyGen', 'firebase-database.rules.json'), '{}');
    if (poison) poison(dir);
    return runHarness(dir, inlineBlock, { RUNALL_JOBS: '2' });
}
const inlineClean = inlineCase();
ok('⛔ command គម្រោងទាំង ៥ មានភស្តុតាងជោគជ័យពេល input ត្រឹមត្រូវ',
    inlineClean.rc === 0 && /5 ពេញលេញ, 0 មួយផ្នែក, រំលង 0/.test(inlineClean.out), inlineClean.out);
const inlinePoisoned = inlineCase(dir => {
    fs.writeFileSync(path.join(dir, 'ZoeW', 'app.js'), 'const invalid = ;  \n');
    fs.writeFileSync(path.join(dir, 'firebase-database.rules.json'), '{');
    fs.writeFileSync(path.join(dir, 'ZoeW', 'license-verify.js'), 'const changed = 2;\n');
    fs.writeFileSync(path.join(dir, 'ZoeW', 'error-reporting.js'), 'const changed = 2;\n');
});
ok('⛔ command ពិត ៖ syntax/JSON/ឯកសារខុសគ្នា/whitespace ទាំង ៥ ត្រូវ FAIL',
    inlinePoisoned.rc === 5 && /ធ្លាក់ 5/.test(inlinePoisoned.out), inlinePoisoned.out);
const inlineMissing = inlineCase(dir => { fs.rmSync(path.join(dir, 'ZoeW'), { recursive: true }); });
ok('⛔ command ពិត ៖ input បាត់មិនអាចជោគជ័យតាមភាពស្ងាត់ ឬ hash តែមួយ',
    inlineMissing.rc === 4 && /rules JSON valid[^\n]*PASS/.test(inlineMissing.out), inlineMissing.out);

const inlineModules = inlineCase(dir => {
    const parts = { first: 'const text = 1;\n', second: 'const text = 2;\n' };
    fs.writeFileSync(path.join(dir, 'ZoeW', 'app.js'), Object.values(parts).join(''));
    fs.writeFileSync(path.join(dir, 'ZoeW', 'audit-module-views.json'), JSON.stringify(parts));
});
ok('⛔ syntax module ៖ private bindings ស្ទួនឆ្លង module ត្រឹមត្រូវ', inlineModules.rc === 0, inlineModules.out);
const inlineStaleModule = inlineCase(dir => {
    fs.writeFileSync(path.join(dir, 'ZoeW', 'audit-module-views.json'), JSON.stringify({ stale: 'const stale = 1;' }));
});
ok('⛔ syntax module ៖ manifest មិនត្រូវនឹង source ត្រូវធ្លាក់', inlineStaleModule.rc === 1, inlineStaleModule.out);

// ═══ ២. lane ៖ emu ម្តងមួយ · excl ម្នាក់ឯង · browser មានពិដាន ═══
console.log('\n=== ២. lane ៖ emu ម្តងមួយ · meta ម្នាក់ឯង · browser ≤ RUNALL_BROWSER_JOBS ===');
const laneFx = [
    [F03, { ms: 400, ownedProbe: true }],
    [EMU + 'fx-e1.js', { ms: 400 }], [EMU + 'fx-e2.js', { ms: 400 }], [EMU + 'fx-e3.js', { ms: 400 }],
    ['tools/audit-tools/fx-b1.js', { ms: 400, browser: true }], ['tools/audit-tools/fx-b2.js', { ms: 400, browser: true }],
    ['tools/audit-tools/fx-b3.js', { ms: 400, browser: true }], ['tools/audit-tools/fx-b4.js', { ms: 400, browser: true }],
    ['tools/audit-tools/checker-coverage.js', { ms: 400 }], ['tools/audit-tools/exit-code-integrity.js', { ms: 400 }],
    ['tools/audit-tools/fx-a1.js', { ms: 400 }], ['tools/audit-tools/fx-a2.js', { ms: 400 }], ['tools/audit-tools/fx-a3.js', { ms: 400 }]
];
const c2 = newCase(laneFx);
const body2 = laneFx.map(([rel]) => 'run "' + path.basename(rel, '.js') + '" node ' + rel).join('\n');
const lane = runHarness(c2, body2, { RUNALL_JOBS: '4', RUNALL_BROWSER_JOBS: '2' });
const isEmu = (n) => n.indexOf('/emu/') !== -1;
const isBrowser = (n) => /fx-b\d/.test(n);
const isExcl = (n) => /checker-coverage|exit-code-integrity|registry-purge-atomic-sdk-test/.test(n);
ok('⛔ emu/* មិនដែលជាន់គ្នា (emulator តែមួយ)', maxOverlap(lane.events, isEmu) === 1 && lane.events.length >= 24,
    { overlap: maxOverlap(lane.events, isEmu), events: lane.events.length });
ok('⛔ browser ≤ RUNALL_BROWSER_JOBS (២)', maxOverlap(lane.events, isBrowser) === 2, maxOverlap(lane.events, isBrowser));
const laneIntervals = intervals(lane.events), exclIv = laneIntervals.filter((iv) => isExcl(iv.name));
const exclAlone = exclIv.length === 3 && exclIv.every((x) => laneIntervals.every((o) => o === x
    || o.end <= x.start || o.start >= x.end));
ok('⛔ checker meta និង F03 ដែលវាស់ deadline រត់ម្នាក់ឯង — គ្មានអ្វីជាន់', exclAlone, exclIv);
const purgeOwners = fs.existsSync(path.join(c2, 'fx.log.owners')) ? fs.readFileSync(path.join(c2, 'fx.log.owners'), 'utf8').trim().split('\n').map(JSON.parse) : [];
ok('F03 រក្សា owned emulator scope ពេលរត់ម្នាក់ឯង', lane.rc === 0 && purgeOwners.length === 1 && /^\d+$/.test(purgeOwners[0].owner),
    { rc: lane.rc, owners: purgeOwners, out: lane.out });
ok('ពិដានរួម ≤ RUNALL_JOBS (៤) ហើយនៅតែស្របគ្នា (≥ ៣)', maxOverlap(lane.events) <= 4 && maxOverlap(lane.events) >= 3,
    maxOverlap(lane.events));

// Vitest មាន workers ផ្ទាល់ខ្លួន ហើយ build/browser បើកក្នុង child scripts៖ គ្រប់ផ្នែកត្រូវនៅម្នាក់ឯង។
const suiteParts = [...runall.matchAll(/\bnode\s+tools\/audit-tools\/zoew-suite-test\.js\s+--part=(\d+\/\d+)/g)].map(match => match[1]);
ok('⛔ ផ្នែក suite ពិតមានគ្រប់ មិនស្ទួន ហើយមានយ៉ាងតិច ៣', suiteParts.length >= 3 && new Set(suiteParts).size === suiteParts.length
    && suiteParts.every((part, index) => part === (index + 1) + '/' + suiteParts.length), suiteParts);
for (const part of suiteParts) {
    const suiteCase = newCase([
        ['tools/audit-tools/zoew-suite-test.js', { ms: 900 }],
        ['tools/audit-tools/supabase-money-multishop-test.js', { ms: 900 }]
    ]);
    const suiteRun = runHarness(suiteCase,
        'run "suite" node tools/audit-tools/zoew-suite-test.js --part=' + part + '\n'
        + 'run "money" node tools/audit-tools/supabase-money-multishop-test.js',
        { RUNALL_JOBS: '2', RUNALL_BROWSER_JOBS: '1' });
    const ranges = intervals(suiteRun.events);
    ok('⛔ zoew-suite ' + part + ' រត់ម្នាក់ឯង ទោះមាន money checker រង់ចាំ',
        suiteRun.rc === 0 && ranges.length === 2 && ranges.every((x) => ranges.every((other) => other === x
            || other.end <= x.start || other.start >= x.end)),
        { rc: suiteRun.rc, ranges });
}

// ZTO evidence មាន Vitest workers ផ្ទាល់ខ្លួន; fixture នេះមិនរត់ App ឬ network ទេ។
{
    const parts = [...runall.matchAll(/^run "ZTO\/native evidence[^"]*" node tools\/audit-tools\/zoew\/scripts\/zto-ci-evidence\.mjs --part=(\d+\/\d+)$/gm)].map(match => match[1]);
    ok('⛔ ZTO evidence មានគ្រប់ផ្នែក មិនស្ទួន ហើយមានយ៉ាងតិច ២ (បញ្ជីទាំងមូលលើសពិដាន ៣០០ វិនាទីលើ runner យឺត)', parts.length >= 2
        && parts.every((part, index) => part === (index + 1) + '/' + parts.length), parts);
    const evidenceCase = newCase([
        ['tools/audit-tools/zoew/scripts/zto-ci-evidence.mjs', { ms: 900 }],
        ['tools/audit-tools/supabase-money-multishop-test.js', { ms: 900 }]
    ]);
    const result = runHarness(evidenceCase,
        'run "evidence" node tools/audit-tools/zoew/scripts/zto-ci-evidence.mjs\n'
        + 'run "money" node tools/audit-tools/supabase-money-multishop-test.js',
        { RUNALL_JOBS: '2', RUNALL_BROWSER_JOBS: '1' });
    const ranges = intervals(result.events);
    ok('⛔ ZTO evidence .mjs រត់ម្នាក់ឯង ទោះមាន checker ផ្សេងរង់ចាំ',
        result.rc === 0 && ranges.length === 2 && ranges.every(x => ranges.every(other => other === x
            || other.end <= x.start || other.start >= x.end)), { rc: result.rc, ranges });
}

// Money guardian មាន child pool ផ្ទាល់ខ្លួន៖ checker ធ្ងន់ផ្សេងមិនត្រូវចែក CPU ក្នុងពិដានរបស់វា។
const guardianParts = [...runall.matchAll(/^run "money-guardian [^"]+" node tools\/audit-tools\/money-guardian-test\.js --part=(\d+\/\d+)$/gm)].map(match => match[1]);
ok('⛔ ផ្នែក money-guardian ពិតមានគ្រប់ មិនស្ទួន និង denominator ដូចគ្នា', guardianParts.length >= 4
    && guardianParts.every((part, index) => part === (index + 1) + '/' + guardianParts.length), guardianParts);
for (const [part, wrapped] of [...guardianParts.map(part => [part, false]), [guardianParts[0], true]]) {
    const guardianCase = newCase([
        ['tools/audit-tools/money-guardian-test.js', { ms: 900, ownedProbe: true }],
        ['tools/audit-tools/supabase-money-multishop-test.js', { ms: 900, browser: true }],
        [EMU + 'fx-guardian-neighbor.js', { ms: 900, ownedProbe: true }]
    ]);
    const guardianRun = runHarness(guardianCase,
        'run "guardian" node ' + (wrapped ? '--require ./tools/audit-tools/runall-exit-guard.cjs ' : '') + 'tools/audit-tools/money-guardian-test.js --part=' + part + '\n'
        + 'run "money" node tools/audit-tools/supabase-money-multishop-test.js\n'
        + 'run "emulator" node ' + EMU + 'fx-guardian-neighbor.js',
        { RUNALL_JOBS: '2', RUNALL_BROWSER_JOBS: '1' });
    const ranges = intervals(guardianRun.events), guardian = ranges.find(x => x.name === 'tools/audit-tools/money-guardian-test.js');
    ok('⛔ money-guardian ' + part + (wrapped ? ' មាន preload' : '') + ' រត់ម្នាក់ឯង ទោះមាន money/browser និង emulator រង់ចាំ',
        guardianRun.rc === 0 && ranges.length === 3 && guardian && ranges.every(other => other === guardian
            || other.end <= guardian.start || other.start >= guardian.end),
        { rc: guardianRun.rc, ranges });
    const owners = fs.existsSync(path.join(guardianCase, 'fx.log.owners')) ? fs.readFileSync(path.join(guardianCase, 'fx.log.owners'), 'utf8').trim().split('\n').map(JSON.parse) : [];
    ok('money-guardian និង emulator នៅរក្សា owned scopes ដាច់ដោយឡែក',
        guardianRun.rc === 0 && owners.length === 2 && owners.every(value => /^\d+$/.test(value.owner)) && new Set(owners.map(value => value.owner)).size === 2,
        owners);
}

// ស៊ុមចលនា live ត្រូវការពេល CPU ដាច់ពី browser និង emulator ផ្សេង; ផ្នែក geometry នៅតែស្របគ្នា។
const modalDeviceScript = 'tools/audit-tools/modal-keyboard-device-test.js';
for (const [part, wrapped, isolated] of [['3/4', false, true], ['4/4', false, true], ['', false, true], ['3/4', true, true], ['1/4', false, false], ['2/4', false, false]]) {
    const modalCase = newCase([
        [modalDeviceScript, { ms: 500, browser: true }],
        ['tools/audit-tools/fx-modal-browser.js', { ms: 500, browser: true }],
        [EMU + 'fx-modal-emulator.js', { ms: 500, ownedProbe: true }],
        ['tools/audit-tools/fx-modal-cpu.js', { ms: 500 }]
    ]);
    const modalRun = runHarness(modalCase,
        'run "modal" node ' + (wrapped ? '--require ./tools/audit-tools/runall-exit-guard.cjs ' : '') + modalDeviceScript + (part ? ' --part=' + part : '') + '\n'
        + 'run "browser" node tools/audit-tools/fx-modal-browser.js\n'
        + 'run "emulator" node ' + EMU + 'fx-modal-emulator.js\n'
        + 'run "cpu" node tools/audit-tools/fx-modal-cpu.js',
        { RUNALL_JOBS: '4', RUNALL_BROWSER_JOBS: '2' });
    const ranges = intervals(modalRun.events), modal = ranges.find(x => x.name === modalDeviceScript);
    const overlaps = ranges.filter(other => other !== modal && modal && other.start < modal.end && other.end > modal.start);
    ok('⛔ modal device ' + (part || 'ទាំងអស់') + (wrapped ? ' មាន preload' : '') + (isolated ? ' វាស់ស៊ុមម្នាក់ឯង' : ' geometry នៅស្របគ្នា'),
        modalRun.rc === 0 && ranges.length === 4 && !!modal && (isolated ? overlaps.length === 0 : overlaps.length === 3),
        { rc: modalRun.rc, ranges, overlaps: overlaps.length });
    ok('browser · emulator · CPU នៅស្របគ្នាក្រៅពេលវាស់ស៊ុម', maxOverlap(modalRun.events, name => name !== modalDeviceScript) === 3);
}

// ═══ ៣. ការព្យួរ ➜ FAIL ដែលមានឈ្មោះ · checker ដទៃមិនរង ═══
console.log('\n=== ៣. checker ព្យួរ ➜ «ព្យួរ» FAIL ក្នុងពិដាន ខណៈ lane ផ្សេងបន្ត ===');
const c3 = newCase([['tools/audit-tools/fx-hang.js', { hang: true }], ['tools/audit-tools/fx-ok1.js', { ms: 300 }], ['tools/audit-tools/fx-ok2.js', { ms: 300 }]]);
const hang = runHarness(c3, 'run "fx-hang" node tools/audit-tools/fx-hang.js\nrun "fx-ok1" node tools/audit-tools/fx-ok1.js\nrun "fx-ok2" node tools/audit-tools/fx-ok2.js',
    { RUNALL_JOBS: '2' }, 2);
ok('⛔ checker ព្យួរ ➜ «*** FAIL *** (ព្យួរ …)» ក្រោម CHECKER_TIMEOUT', /fx-hang[^\n]*FAIL[^\n]*ព្យួរ/.test(hang.out) && hang.ms < 20000,
    { ms: hang.ms, out: hang.out.slice(0, 400) });
ok('checker ដទៃចប់ជា PASS ខណៈ fx-hang ព្យួរ', /fx-ok1[^\n]*PASS/.test(hang.out) && /fx-ok2[^\n]*PASS/.test(hang.out)
    && hang.rc === 1, hang.out.slice(0, 400));

// ⛔ A1109 ៖ process ដែលដាច់ដោយសញ្ញា (Node abort = 134) មិនមែនជា assertion ធ្លាក់ ➜ បន្ទាត់សាលក្រមត្រូវប្រាប់លេខ ទើបរកមូលហេតុបាន
const crashed = newCase([['tools/audit-tools/fx-crash.js', {}], ['tools/audit-tools/fx-red.js', { code: 1 }]]);
fs.writeFileSync(path.join(crashed, 'tools/audit-tools', 'fx-crash.js'), "console.log('  ok    មុនដាច់');\nprocess.kill(process.pid, 'SIGABRT');\nsetInterval(() => {}, 1000);\n");
const crash = runHarness(crashed, 'run "fx-crash" node tools/audit-tools/fx-crash.js\nrun "fx-red" node tools/audit-tools/fx-red.js');
ok('⛔ checker ដាច់ដោយសញ្ញា ➜ «*** FAIL *** (ដាច់ដោយសញ្ញា 6 · exit 134)»', crash.rc === 2 && /fx-crash[^\n]*\*\*\* FAIL \*\*\* \(ដាច់ដោយសញ្ញា 6 · exit 134\)/.test(crash.out), crash.out);
ok('ទិសផ្ទុយ ៖ checker ធ្លាក់ធម្មតា (exit 1) ➜ «*** FAIL ***» ដដែល', /fx-red[^\n]*\*\*\* FAIL \*\*\*\s*$/m.test(crash.out), crash.out);

// Run the complete script so its default/override initialization is measured too.
// The timeout shim records real arguments, then delegates to GNU timeout unchanged.
console.log('\n=== ៣ខ. scoped money matrix deadlines · explicit override · ordinary hang guard ===');
const deadlineScripts = [EMU + 'money-multidevice-emu-test.js',
    'tools/audit-tools/supabase-money-multishop-test.js', 'tools/audit-tools/rules-duplicate-keys.js',
    'tools/audit-tools/supabase-rls-test.js'];
const realTimeout = String(cp.spawnSync('sh', ['-c', 'command -v timeout'], { encoding: 'utf8' }).stdout || '').trim();
function runDeadlineFixture(override, hanging) {
    const dir = newCase(deadlineScripts.map((rel) => [rel, { hang: hanging }]));
    fs.writeFileSync(path.join(dir, 'tools/audit-tools', 'run-all.sh'), runall.replace(/^#@runner-end$/m, '\nrunall_prepare_command() { RUNALL_COMMAND=("$@"); }\n#@runner-end'));
    for (const app of ['ZoeW', 'ZoeKeyGen']) {
        fs.mkdirSync(path.join(dir, app), { recursive: true });
        fs.writeFileSync(path.join(dir, app, 'sw.js'), '');
    }
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    // ⛔ script = argument `tools/audit-tools/*` ដំបូង មិនមែនទីតាំងថេរ ៖ `node --require <exit guard> <script>` ផ្លាស់ទីតាំងវា
    fs.writeFileSync(path.join(bin, 'timeout'), '#!/bin/sh\n' +
        'script=""; for a in "$@"; do case "$a" in tools/audit-tools/*) script="$a"; break ;; esac; done\n' +
        'printf \'%s\\t%s\\n\' "$3" "$script" >> "$FX_TIMEOUT_LOG"\n' +
        'exec "$FX_REAL_TIMEOUT" "$@"\n', { mode: 0o755 });
    const env = harnessEnv(dir, { RUNALL_ONLY: deadlineScripts.join(','), RUNALL_JOBS: '3',
        PATH: bin + path.delimiter + process.env.PATH, FX_REAL_TIMEOUT: realTimeout,
        FX_TIMEOUT_LOG: path.join(dir, 'deadlines.tsv') });
    delete env.CHECKER_TIMEOUT;
    if (override !== undefined) env.CHECKER_TIMEOUT = override;
    const t0 = Date.now();
    const r = cp.spawnSync('bash', ['tools/audit-tools/run-all.sh'], { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
    let deadlines = [];
    try { deadlines = fs.readFileSync(env.FX_TIMEOUT_LOG, 'utf8').trim().split('\n').map((line) => line.split('\t')); } catch (e) {}
    return { rc: r.status, out: String(r.stdout || '') + String(r.stderr || ''),
        ms: Date.now() - t0, deadlines: Object.fromEntries(deadlines.map(([limit, file]) => [file, limit])), events: readLog(dir) };
}
const deadlineDefaults = runDeadlineFixture(undefined, false);
ok('money matrix defaults use 2400s RTDB / 3000s Supabase; supabase-rls and ordinary checker keep 300s',
    deadlineDefaults.rc === 0 && deadlineDefaults.deadlines[deadlineScripts[0]] === '2400'
    && deadlineDefaults.deadlines[deadlineScripts[1]] === '3000' && deadlineDefaults.deadlines[deadlineScripts[2]] === '300'
    && deadlineDefaults.deadlines[deadlineScripts[3]] === '300',
    deadlineDefaults);
ok('default deadlines execute all four fixtures to completion',
    deadlineDefaults.events.filter((event) => event.kind === 'end').length === 4, deadlineDefaults.events);
const deadlineOverride = runDeadlineFixture('1', true);
ok('explicit CHECKER_TIMEOUT overrides both money budgets, supabase-rls and ordinary checker',
    deadlineScripts.every((file) => deadlineOverride.deadlines[file] === '1'), deadlineOverride.deadlines);
ok('all four hanging fixtures fail within the explicit budget, with named timeout failures',
    deadlineOverride.rc === 4 && deadlineOverride.ms < 20000
    && ['emu/money-multidevice', 'supabase-money-multishop', 'rules-duplicate-keys', 'supabase-rls'].every((label) =>
        deadlineOverride.out.split('\n').some((line) => line.trim().startsWith(label) && /FAIL.*ព្យួរ.*1s/.test(line)))
    && deadlineOverride.events.filter((event) => event.kind === 'end').length === 0, deadlineOverride);
for (const override of ['', '0', '2m']) {
    const result = runDeadlineFixture(override, false);
    const expected = override ? [override, override, override, override] : ['2400', '3000', '300', '300'];
    ok('CHECKER_TIMEOUT=' + JSON.stringify(override) + ' preserves empty/default, disabled and GNU duration semantics',
        result.rc === 0 && deadlineScripts.every((file, index) => result.deadlines[file] === expected[index]), result.deadlines);
}

// ═══ ៤. RUNALL_STATE · RUNALL_RESUME · RUNALL_ONLY ═══
console.log('\n=== ៤. RUNALL_STATE · RUNALL_RESUME=1 (tree ដដែលប៉ុណ្ណោះ) · RUNALL_ONLY ===');
const c4 = newCase([['tools/audit-tools/fx-p1.js', { ms: 50 }], ['tools/audit-tools/fx-p2.js', { ms: 50 }],
    ['tools/audit-tools/fx-f1.js', { ms: 50, code: 1, out: ['  FAIL  x'] }], ['tools/audit-tools/fx-p3.js', { ms: 50 }],
    [EMU + 'fx-s1.js', { ms: 50, out: ['SKIP គ្មាន emulator'] }]]);
const body4 = ['fx-p1', 'fx-p2', 'fx-f1', 'fx-p3'].map((t) => 'run "' + t + '" node tools/audit-tools/' + t + '.js').join('\n')
    + '\nrun "emu/fx-s1" node ' + EMU + 'fx-s1.js';
const state = path.join(c4, 'state.tsv');
runHarness(c4, body4, { RUNALL_JOBS: '3', RUNALL_STATE: state, RUNALL_TREE_HASH: 'aaaa1111' });
let rows = [];
try { rows = fs.readFileSync(state, 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('\t')); } catch (e) {}
ok('⛔ state ៖ ១ បន្ទាត់/checker (ស្លាក · សាលក្រម · វិនាទី · hash · អត្ថបទ)', rows.length === 5
    && rows.every((r) => r.length === 5 && /^\d+\.\d{3}$/.test(r[2]) && r[3] === 'aaaa1111'), rows);
ok('state ៖ សាលក្រមត្រូវ (fx-f1 FAIL · emu/fx-s1 SKIPPED · ផ្សេង PASS)',
    rows.some((r) => r[0] === 'fx-f1' && r[1] === 'FAIL') && rows.some((r) => r[0] === 'emu/fx-s1' && r[1] === 'SKIPPED')
    && rows.filter((r) => r[1] === 'PASS').length === 3, rows);
// «បាត់» ៖ លុបបន្ទាត់ fx-p3 (ដូច session ដែលងាប់មុន checker នោះចប់)
try {
    fs.writeFileSync(state, fs.readFileSync(state, 'utf8').split('\n').filter((l) => !/^fx-p3\t/.test(l)).join('\n'));
} catch (e) {}
const st2 = runHarness(c4, body4, { RUNALL_JOBS: '3', RUNALL_STATE: state, RUNALL_TREE_HASH: 'aaaa1111', RUNALL_RESUME: '1' });
const st2Started = [...started(st2.events)].sort();
ok('⛔ RESUME ៖ រត់ឡើងវិញ checker ធ្លាក់ + បាត់ + រំលង (fx-f1 · fx-p3 · emu/fx-s1)',
    JSON.stringify(st2Started) === JSON.stringify([EMU + 'fx-s1.js', 'tools/audit-tools/fx-f1.js', 'tools/audit-tools/fx-p3.js']), st2Started);
ok('RESUME ៖ លទ្ធផលមុនបង្ហាញជា ↺ ហើយរាប់ក្នុងសេចក្តីសង្ខេបពេញលេញ',
    /fx-p1[^\n]*PASS[^\n]*↺/.test(st2.out) && /↺ យកពី state មុន 2 · រត់ក្នុងជុំនេះ 3/.test(st2.out)
    && /❌ ធ្លាក់ 1 /.test(st2.out) && !/មិនពេញលេញ/.test(st2.out), st2.out.slice(-700));
const st3 = runHarness(c4, body4, { RUNALL_JOBS: '3', RUNALL_STATE: state, RUNALL_TREE_HASH: 'bbbb2222', RUNALL_RESUME: '1' });
ok('⛔ RESUME លើ tree ផ្សេង ➜ បដិសេធ (exit 2 · គ្មាន checker រត់)',
    st3.rc === 2 && st3.events.length === 0 && /បដិសេធ/.test(st3.out), { rc: st3.rc, events: st3.events.length, out: st3.out.slice(0, 300) });
const st4 = runHarness(c4, body4, { RUNALL_JOBS: '3', RUNALL_STATE: path.join(c4, 'nope.tsv'), RUNALL_TREE_HASH: 'aaaa1111', RUNALL_RESUME: '1' });
ok('RESUME គ្មាន state ➜ បដិសេធ (exit 2) មិនមែនរត់ពេញស្ងាត់ៗ', st4.rc === 2 && st4.events.length === 0, { rc: st4.rc, out: st4.out.slice(0, 200) });
const st5 = runHarness(c4, body4, { RUNALL_JOBS: '3', RUNALL_ONLY: 'fx-p2, emu/fx-s1' });
ok('⛔ RUNALL_ONLY ៖ រត់តែឈ្មោះដែលស្នើ (ស្លាក · id ឯកសារ)',
    JSON.stringify([...started(st5.events)].sort()) === JSON.stringify([EMU + 'fx-s1.js', 'tools/audit-tools/fx-p2.js']),
    [...started(st5.events)]);
ok('RUNALL_ONLY ៖ សេចក្តីសង្ខេបប្រកាស «មិនពេញលេញ» មិនមែន «ជោគជ័យទាំងអស់»',
    /មិនពេញលេញ ៖ វាស់ 2\/5/.test(st5.out) && !/ជោគជ័យទាំងអស់/.test(st5.out), st5.out.slice(-400));
const st6 = runHarness(c4, body4, { RUNALL_JOBS: '3', RUNALL_ONLY: 'fx-p2,គ្មាន-ឈ្មោះ' });
ok('⛔ RUNALL_ONLY ឈ្មោះមិនស្គាល់ ➜ បដិសេធ (exit 2 · គ្មាន checker រត់) មិនមែនបៃតងទទេ',
    st6.rc === 2 && st6.events.length === 0 && /គ្មាន-ឈ្មោះ/.test(st6.out), { rc: st6.rc, out: st6.out.slice(0, 300) });

// ═══ ៧ក. RUNALL_SHARD=k/n ៖ ផ្នែកមិនជាន់ · មិនខ្វះ · ប្រកាស «មិនពេញលេញ» · តម្លៃខុស ➜ បដិសេធ ═══
console.log('\n=== ៧ក. RUNALL_SHARD ៖ ផ្នែកទាំង n រួមគ្នា = បញ្ជីពេញ · គ្មានការជាន់ · ផ្នែកមួយមិនមែនភស្តុតាងនៃ tree ===');
const shardNames = Array.from({ length: 11 }, (_, i) => 'fx-s' + String(i).padStart(2, '0'));
const c7 = newCase(shardNames.map((t, i) => ['tools/audit-tools/' + t + '.js', i === 5 ? { ms: 20, code: 1, out: ['  FAIL  ក្លែង'] } : { ms: 20 }]));
const body7 = 'section "== ក ==" \n' + shardNames.map((t) => 'run "' + t + '" node tools/audit-tools/' + t + '.js').join('\n');
const shardRuns = [1, 2, 3].map((k) => runHarness(c7, body7, { RUNALL_JOBS: '2', RUNALL_SHARD: k + '/3' }));
const shardSets = shardRuns.map((r) => [...started(r.events)].sort());
const shardAll = shardSets.flat();
ok('⛔ ផ្នែកទាំង ៣ រួមគ្នា = បញ្ជីពេញ ហើយមិនជាន់ (' + shardSets.map((x) => x.length).join('+') + ')',
    shardAll.length === shardNames.length && new Set(shardAll).size === shardNames.length && shardSets.every((x) => x.length > 0), shardSets);
const again = runHarness(c7, body7, { RUNALL_JOBS: '1', RUNALL_SHARD: '2/3' });
ok('ការបែងចែកមិនអាស្រ័យលើ RUNALL_JOBS (ផ្នែក 2/3 ដដែលពេល JOBS=1)',
    JSON.stringify([...started(again.events)].sort()) === JSON.stringify(shardSets[1]), [...started(again.events)]);
ok('⛔ ផ្នែកនីមួយៗប្រកាស «មិនពេញលេញ» + RUNALL_SHARD មិនមែន «ជោគជ័យទាំងអស់»',
    shardRuns.every((r) => /មិនពេញលេញ ៖ វាស់ \d+\/11 checker \(RUNALL_SHARD \d\/3/.test(r.out) && !/ជោគជ័យទាំងអស់/.test(r.out)),
    shardRuns.map((r) => r.out.slice(-300)));
const failShard = shardRuns.findIndex((r) => started(r.events).has('tools/audit-tools/fx-s05.js'));
ok('FAIL ក្នុងផ្នែកមួយ ➜ តែផ្នែកនោះ exit ≠ 0', failShard !== -1
    && shardRuns.every((r, k) => (k === failShard ? r.rc === 1 : r.rc === 0)), shardRuns.map((r) => r.rc));
const badShard = ['0/3', '4/3', 'x/3', '1/0', '1/3 x', '2'].map((v) => [v, runHarness(c7, body7, { RUNALL_JOBS: '2', RUNALL_SHARD: v })]);
ok('⛔ RUNALL_SHARD ខុស (0/3 · 4/3 · x/3 · 1/0 · «1/3 x» · 2) ➜ បដិសេធ (exit 2 · គ្មាន checker រត់)',
    badShard.every(([, r]) => r.rc === 2 && r.events.length === 0 && /RUNALL_SHARD/.test(r.out)),
    badShard.map(([v, r]) => v + ' ➜ rc ' + r.rc + ' · ' + r.events.length));

// ═══ ៧ខ. checker កូនមិនទទួល RUNALL_SHARD/ONLY/RESUME ═══
// ⛔ ការជ្រើសជារបស់ run-all **ខាងក្រៅ** តែប៉ុណ្ណោះ ៖ checker ដែលរត់ម៉ាស៊ីននេះខាងក្នុង (hang-guard · runall-runner-test) ទទួល
//    RUNALL_SHARD របស់ CI ➜ fixture របស់វាត្រូវបែងចែកចោល ➜ «checker ដែលព្យួរ ➜ FAIL» ធ្លាក់តែលើ GitHub (វាស់បាន run 480 ផ្នែក ២/៤)
console.log('\n=== ៧ខ. env របស់ checker កូន ៖ គ្មាន RUNALL_SHARD/ONLY/RESUME ===');
const c7b = newCase([['tools/audit-tools/fx-env.js', { envProbe: true }], ['tools/audit-tools/fx-other.js', {}]]);
const body7b = 'run "fx-env" node tools/audit-tools/fx-env.js\nrun "fx-other" node tools/audit-tools/fx-other.js';
const envRun = runHarness(c7b, body7b, { RUNALL_JOBS: '1', RUNALL_SHARD: '1/1', RUNALL_GROUP: 'code', RUNALL_ONLY: 'fx-env' });
let childEnv = null;
try { childEnv = JSON.parse(fs.readFileSync(path.join(c7b, 'fx.log.env'), 'utf8')); } catch (e) {}
ok('ការជ្រើសនៅដើរ ៖ RUNALL_ONLY=fx-env ➜ រត់តែ fx-env', started(envRun.events).has('tools/audit-tools/fx-env.js')
    && !started(envRun.events).has('tools/audit-tools/fx-other.js'), [...started(envRun.events)]);
ok('⛔ checker កូនមិនទទួល RUNALL_SHARD · RUNALL_GROUP · RUNALL_ONLY · RUNALL_RESUME (env)', Array.isArray(childEnv) && childEnv.length === 0, childEnv);

// ═══ ៥. ការរំខាន ➜ បញ្ឈប់ checker ដែលកំពុងរត់ ═══
async function sectionFive() {
    console.log('\n=== ៥. TERM ➜ checker ដែលកំពុងរត់ត្រូវបញ្ឈប់ (គ្មាន process កំព្រា) ===');
    const c5 = newCase([['tools/audit-tools/fx-long1.js', { ms: 30000 }], ['tools/audit-tools/fx-long2.js', { ms: 30000 }]]);
    const h = writeHarness(c5, 'run "fx-long1" node tools/audit-tools/fx-long1.js\nrun "fx-long2" node tools/audit-tools/fx-long2.js', 60);
    const child = cp.spawn('bash', [h], { cwd: c5, env: harnessEnv(c5, { RUNALL_JOBS: '2' }), stdio: 'ignore' });
    let exitCode = null;
    const done = new Promise((resolve) => child.on('exit', (code, sig) => { exitCode = code === null ? sig : code; resolve(); }));
    const waitFor = (fn, ms) => new Promise((resolve) => {
        const end = Date.now() + ms;
        (function poll() { if (fn() || Date.now() > end) resolve(); else setTimeout(poll, 100); })();
    });
    await waitFor(() => readLog(c5).filter((e) => e.kind === 'start').length >= 2, 15000);
    const pids = readLog(c5).filter((e) => e.kind === 'start').map((e) => e.pid);
    const t0 = Date.now();
    child.kill('SIGTERM');
    let exitDeadline;
    try {
        await Promise.race([done, new Promise((r) => { exitDeadline = setTimeout(r, 20000); })]);
    } finally { clearTimeout(exitDeadline); }
    await new Promise((r) => setTimeout(r, 300));
    const alive = pids.filter((pid) => { try { process.kill(pid, 0); return true; } catch (e) { return false; } });
    for (const pid of alive) { try { process.kill(pid, 'SIGKILL'); } catch (e) {} }
    if (exitCode === null) { try { child.kill('SIGKILL'); } catch (e) {} }
    ok('⛔ TERM ➜ run-all ចេញ (130) ក្នុង < ១០ វិ.', exitCode === 130 && Date.now() - t0 < 10000, { exitCode, ms: Date.now() - t0 });
    ok('⛔ TERM ➜ checker ទាំង ២ ដែលកំពុងរត់ត្រូវបញ្ឈប់ (មិនបន្សល់ process កំព្រា)', pids.length === 2 && alive.length === 0,
        { pids, alive });
}

// ═══ ៦. lane នៃបញ្ជី **ពិត** ↔ ភស្តុតាងក្នុងប្រភព checker (ទាំង ២ ទិស) ═══
async function sectionSix() {
    console.log('\n=== ៦. lane នៃបញ្ជីពិត ↔ ភស្តុតាងក្នុងប្រភព · ស្លាកមិនស្ទួន · លំនាំដើម RUNALL_JOBS ===');
    const listAt = runall.search(/^#@runner-end$/m);
    const listEnd = runall.search(/^runall_drain \|\| exit/m);
    let plan = [];
    if (blockAt !== -1 && listAt !== -1 && listEnd > listAt) {
        const dir = path.join(TMP, 'plan');
        fs.mkdirSync(dir, { recursive: true });
        const h = path.join(dir, 'plan.sh');
        fs.writeFileSync(h, 'cd ' + JSON.stringify(ROOT) + ' || exit 1\n' + block + '\n'
            + runall.slice(listAt, listEnd).replace(/^#@runner-end$/m, '') + '\n'
            + 'for i in "${!J_KIND[@]}"; do eval "set -- ${J_CMD[$i]}"; owned=0; runall_needs_rtdb "$@" && owned=1; printf \'%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n\' "${J_KIND[$i]}" "${J_LABEL[$i]}" "${J_ID[$i]}" "${J_LANE[$i]}" "$owned" "${J_CMD[$i]}"; done\n'
            + 'for h in $RUNALL_HINTS; do printf \'hint\\t%s\\t%s\\t-\\n\' "${h%%:*}" "${h##*:}"; done\n');
        const r = cp.spawnSync('bash', [h], { encoding: 'utf8', timeout: 60000, env: harnessEnv(dir) });
        plan = String(r.stdout || '').split('\n').filter(Boolean).map((l) => l.split('\t'))
            .filter((p) => p[0] !== 'hdr').map(([kind, label, id, laneName, owned, command]) => ({ kind, label, id, lane: laneName, owned, command }));
    }
    const modalJobs = plan.filter(j => j.kind === 'job' && j.id === 'modal-keyboard-device-test');
    ok('⛔ modal device រក្សាផ្នែក 1/4 ដល់ 4/4 ម្តងគត់; geometry នៅ browser · ស៊ុម live នៅ excl',
        modalJobs.length === 4 && [1, 2, 3, 4].every(part => {
            const rows = modalJobs.filter(j => new RegExp('--part=' + part + '/4(?:\\s|$)').test(j.command || ''));
            return rows.length === 1 && rows[0].lane === (part <= 2 ? 'browser' : 'excl');
        }), modalJobs);
    const hintRows = plan.filter((p) => p.kind === 'hint');
    plan = plan.filter((p) => p.kind !== 'hint');
    const jobs = plan.filter((p) => p.kind === 'job');
    ok('ជាន់អប្បបរមា ៖ ដេរីវេបញ្ជីពិតបាន >= 150 checker (ឃើញ ' + jobs.length + ')', jobs.length >= 150, jobs.length);
    // RUNALL_HINTS ប៉ះតែលំដាប់រត់ — តែឈ្មោះខ្មោច (checker ដែលលែងមាន/ប្តូរឈ្មោះ) = ការបញ្ជាក់ក្លែងថា «វានៅរត់មុនគេ»
    const planIds = new Set(jobs.map((j) => j.id));
    const ghostHints = hintRows.filter((h) => !planIds.has(h.label) || !/^\d+$/.test(h.id)).map((h) => h.label + ':' + h.id);
    ok('RUNALL_HINTS ៖ >= 5 ធាតុ · រាល់ឈ្មោះជា checker ក្នុងបញ្ជីពិត · វិនាទីជាលេខ (ឃើញ ' + hintRows.length + ')',
        hintRows.length >= 5 && ghostHints.length === 0, ghostHints);
    // ពេលវាស់ជាប់នឹងស្លាក sub-suite ពិត; state/CPU របស់ runner មិនប្ដូរម្ចាស់ checker។
    const shardProbe = (body, extra) => cp.spawnSync('bash', ['-c', block + '\n' + body], {
        cwd: ROOT, encoding: 'utf8', timeout: 30000, env: harnessEnv(TMP, extra)
    });
    const labelProbe = shardProbe('for label in "${!RUNALL_LABEL_HINTS[@]}"; do printf \'%s\\t%s\\n\' "$label" "${RUNALL_LABEL_HINTS[$label]}"; done');
    const labelHints = String(labelProbe.stdout || '').trim().split('\n').filter(Boolean).map(row => row.split('\t'));
    ok('ពេល sub-suite ៖ រាល់ស្លាកជាការរត់ពិត ហើយពេលជាចំនួនគត់វិជ្ជមាន',
        labelProbe.status === 0 && labelHints.length >= 2 && labelHints.every(([label, duration]) => jobs.some(job => job.label === label) && /^[1-9]\d*$/.test(duration))
        && jobs.filter(job => job.id && jobs.filter(other => other.id === job.id).length > 1).every(job => labelHints.some(([label]) => label === job.label)), labelHints);
    const synthetic = 'J_KIND=(job job job job job job job job); J_LABEL=(a b c d e f g h); J_ID=(a b c d e f g h); '
        + 'J_LANE=(browser browser emu emu any any excl any); RUNALL_HINTS="a:100 b:90 c:80 d:70 e:60 f:50 g:40 h:30"; '
        + 'for k in 1 2 3 4; do RUNALL_SHARD="$k/4"; runall_shard_pick || exit 7; '
        + 'for i in "${!RUNALL_MINE[@]}"; do printf \'%s\\t%s\\n\' "$i" "$k"; done; done';
    const shardA = shardProbe(synthetic);
    const shardB = shardProbe(synthetic, { RUNALL_JOBS: '32', RUNALL_BROWSER_JOBS: '17', RUNALL_TREE_HASH: 'another-tree', RUNALL_STATE: path.join(TMP, 'unrelated-state') });
    const assigned = String(shardA.stdout || '').trim().split('\n').map(row => row.split('\t')[0]).sort();
    ok('shard ៖ checker នីមួយៗមានម្ចាស់មួយ ហើយ JOBS/browser/state មិនប្ដូរការបែងចែក',
        shardA.status === 0 && shardB.status === 0 && shardA.stdout === shardB.stdout && assigned.join(',') === '0,1,2,3,4,5,6,7',
        { a: shardA.stdout, b: shardB.stdout, error: shardA.stderr || shardB.stderr });
    for (const [lane, expected] of [['browser', 190], ['emu', 190], ['any', 100], ['excl', 190]]) {
        const probe = shardProbe('J_KIND=(job job); J_LABEL=(a b); J_ID=(a b); J_LANE=(' + lane + ' ' + lane + '); '
            + 'RUNALL_HINTS="a:100 b:90"; RUNALL_SHARD=1/1; runall_shard_pick || exit 7; echo "$RUNALL_SHARD_LOAD"');
        ok('ពេល shard គោរព lane ' + lane + ' (100s + 90s ➜ ' + expected + 's)',
            probe.status === 0 && Number(String(probe.stdout || '').trim()) === expected, { out: probe.stdout, error: probe.stderr });
    }
    const balancedProbe = shardProbe('J_KIND=(job job job job job job job job job job job job); '
        + 'J_LABEL=(a b c d e f g h i j k l); J_ID=(a b c d e f g h i j k l); '
        + 'J_LANE=(any any emu any any any browser emu any emu browser emu); '
        + 'RUNALL_HINTS="a:120 b:50 c:10 d:170 e:30 f:180 g:130 h:150 i:60 j:80 k:40 l:170"; '
        + 'for k in 1 2 3 4; do RUNALL_SHARD="$k/4"; runall_shard_pick || exit 7; echo "$RUNALL_SHARD_LOAD"; done');
    const balancedLoads = String(balancedProbe.stdout || '').trim().split('\n').map(Number);
    ok('បែងចែកតាម lane ៖ fixture emulator ដែល LPT ផលបូកចំណាយ 250s ត្រូវបញ្ចប់ត្រឹម 180s ក្នុងគំរូ',
        balancedProbe.status === 0 && balancedLoads.length === 4 && Math.max(...balancedLoads) === 180, balancedLoads);
    const decimalShard = shardProbe('RUNALL_SHARD=01/04; runall_shard_pick');
    const badShards = ['0/4', '5/4', '1/0', '1/33', 'x/4', '999999999999999999999/4', '1/99999999999999999999'];
    ok('shard ៖ 01/04 ជាលេខគោលដប់; លេខខុស/លើសព្រំដែនបដិសេធមុនគណនា',
        decimalShard.status === 0 && badShards.every(value => shardProbe('RUNALL_SHARD=' + value + '; runall_shard_pick').status !== 0));
    const dup = plan.map((p) => p.label).filter((l, i, a) => a.indexOf(l) !== i);
    ok('⛔ ស្លាក checker មិនស្ទួន (ជាកូនសោរបស់ RUNALL_STATE · RUNALL_ONLY)', dup.length === 0, dup);

    let acorn = null;
    try { acorn = require('acorn'); } catch (e) { acorn = null; }
    ok('ត្រូវការ acorn (កាត់ comment មុនរកភស្តុតាង) — វាស់មិនបាន ≠ ត្រឹមត្រូវ', !!acorn);
    const code = (src) => {  // ប្រភពដែលកាត់ comment ចេញ (ខ្សែអក្សរនៅដដែល) · parse មិនបាន ➜ null (មិនមែនប្រភពឆៅ)
        if (!acorn) return null;
        for (const sourceType of ['script', 'module']) {
            const cuts = [];
            try {
                acorn.parse(src, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true,
                    allowAwaitOutsideFunction: true, onComment: (b, t, st, en) => cuts.push([st, en]) });
            } catch (e) { continue; }
            let out = '', at = 0;
            for (const [st, en] of cuts.sort((a, b) => a[0] - b[0])) { out += src.slice(at, st); at = en; }
            return out + src.slice(at);
        }
        return null;
    };
    const EMU_EVIDENCE = /emuNamespace\s*\(|['"`](?:\.{1,2}\/)?(?:tools\/audit-tools\/)?emu\/[A-Za-z0-9_-]+\.js['"`]|127\.0\.0\.1:9000/;
    const wrong = [], unjustified = [];
    let emuN = 0, exclN = 0, browserN = 0;
    for (const j of jobs) {
        if (!j.id) continue;
        let src = '';
        for (const relative of [j.id + '.js', j.id + '.mjs', j.id]) {
            try { src = fs.readFileSync(path.join(ROOT, 'tools/audit-tools', relative), 'utf8'); break; } catch (e) {}
            try { src = fs.readFileSync(path.join(ROOT, relative), 'utf8'); break; } catch (e) {}
        }
        if (!src) continue;
        const c = code(src);
        if (c === null) { wrong.push(j.id + ' ៖ parse មិនបាន ➜ វាស់ភស្តុតាងមិនបាន'); continue; }
        const poison = c.indexOf('.tmp-poison-') !== -1 && /\bunlinkSync\s*\(/.test(c);
        const emu = j.id.indexOf('emu/') === 0 || EMU_EVIDENCE.test(c);
        const browser = src.indexOf(BROWSER_MARK) !== -1;
        const isolatedPurge = j.id === F03.slice('tools/audit-tools/'.length, -3) && c.includes('controlledDeadlinePass(');
        const isolatedSuite = j.id === 'zoew-suite-test' && /\bcp\.spawn(?:Sync)?\s*\(/.test(c) && c.includes("'npm'")
            && c.includes("'--maxWorkers='");
        const isolatedEvidence = j.id === 'zoew/scripts/zto-ci-evidence.mjs' && /\bspawnSync\s*\(\s*process\.execPath/.test(c)
            && c.includes('node_modules/vitest/vitest.mjs') && c.includes("'--maxWorkers'");
        const isolatedGuardian = j.id === 'money-guardian-test' && /\bexecFile\s*\(\s*process\.execPath\b/.test(c)
            && c.includes('await runPool(tasks.map(');
        const isolatedModal = j.id === 'modal-keyboard-device-test' && browser && c.includes('requestAnimationFrame(tick)')
            && c.includes('smooth(') && /--part=[34]\/4(?:\s|$)/.test(j.command || '');
        if (j.lane === 'excl') exclN++;
        if (j.lane === 'emu') emuN++;
        if (j.lane === 'browser') browserN++;
        if (poison && j.lane !== 'excl') wrong.push(j.id + ' ៖ សរសេរ/បោស .tmp-poison-* តែ lane=' + j.lane + ' (ត្រូវ excl)');
        if (isolatedPurge && j.lane !== 'excl') wrong.push(j.id + ' ៖ F03 វាស់ deadline តែ lane=' + j.lane + ' (ត្រូវ excl)');
        if (isolatedSuite && j.lane !== 'excl') wrong.push(j.id + ' ៖ Vitest workers ក្នុង npm child តែ lane=' + j.lane + ' (ត្រូវ excl)');
        if (isolatedEvidence && j.lane !== 'excl') wrong.push(j.id + ' ៖ Vitest evidence workers ត្រូវ excl');
        if (isolatedGuardian && j.lane !== 'excl') wrong.push(j.id + ' ៖ mutation child pool តែ lane=' + j.lane + ' (ត្រូវ excl)');
        if (isolatedModal && j.lane !== 'excl') wrong.push(j.id + ' ៖ វាស់ស៊ុម live តែ lane=' + j.lane + ' (ត្រូវ excl)');
        if (emu && j.lane !== 'emu' && j.lane !== 'excl') wrong.push(j.id + ' ៖ ប្រើ emulator តែ lane=' + j.lane + ' (ត្រូវ emu)');
        if (!poison && !emu && !isolatedModal && browser && j.lane !== 'browser') wrong.push(j.id + ' ៖ បើក browser តែ lane=' + j.lane);
        if (j.lane === 'excl' && !poison && !isolatedPurge && !isolatedSuite && !isolatedEvidence && !isolatedGuardian && !isolatedModal) unjustified.push(j.id + ' ៖ excl គ្មានភស្តុតាង .tmp-poison-* ឬ F03 deadline ឬ Vitest child ឬ mutation child pool ឬស៊ុម live');
        if (j.lane === 'emu' && !emu) unjustified.push(j.id + ' ៖ emu គ្មានភស្តុតាង emulator');
        if (j.lane === 'browser' && !browser) unjustified.push(j.id + ' ៖ browser គ្មាន ' + BROWSER_MARK);
    }
    ok('ជាន់អប្បបរមា ៖ lane excl >= 2 · emu >= 6 · browser >= 25 (ឃើញ ' + [exclN, emuN, browserN].join(' · ') + ')',
        exclN >= 2 && emuN >= 6 && browserN >= 25, { exclN, emuN, browserN });
    ok('⛔ រាល់ checker ដែលប្រភពបង្ហាញភស្តុតាង (.tmp-poison-* · emulator · browser) ឈរ lane ត្រូវ', wrong.length === 0, wrong.join('\n'));
    ok('⛔ ទិសផ្ទុយ ៖ lane លើកលែងទាំងអស់មានភស្តុតាងក្នុងប្រភព (គ្មានធាតុចាស់)', unjustified.length === 0, unjustified.join('\n'));

    // ═══ ៧ខ. matrix ក្នុង audit.yml ↔ ការបែងចែកបញ្ជី **ពិត** ═══
    // ⛔ CI ពេញ = ផ្នែកទាំង N បៃតង ➜ matrix ដែលភ្លេចផ្នែកណាមួយ (ឧ. [1, 2, 3] ជាមួយ «/4») បោះបង់ checker មួយភាគបួនដោយស្ងាត់។
    // ⛔ browser និង Postgres មាន job ដាច់ដោយឡែក (`RUNALL_GROUP`) ៖ GitHub public (CPU ៤) = code ៤ · browser ៣ · postgres ១;
    //    ឯកជន/self-hosted (CPU ២) = ២ · ២ · ១; scale run រត់តែ postgres។
    let wf = '';
    try { wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'audit.yml'), 'utf8'); } catch (e) { wf = ''; }
    const shardEnv = /RUNALL_SHARD:\s*\$\{\{\s*matrix\.shard\s*\}\}\/\$\{\{\s*matrix\.n\s*\}\}/.test(wf);
    const matrixExpr = /^\s*include: \$\{\{\s*(.*)\s*\}\}\s*$/m.exec(wf);
    const matrixFor = (mode, isPrivate, scale) => {
        if (!matrixExpr) return null;
        try {
            return vm.runInNewContext(matrixExpr[1], {
                vars: { ZOE_RUNNER_MODE: mode },
                github: { event_name: scale ? 'workflow_dispatch' : 'pull_request', event: { repository: { private: isPrivate } } },
                inputs: { multishop_scale: scale }, fromJSON: JSON.parse
            });
        } catch (e) { return null; }
    };
    const expectedMatrix = (...sizes) => ['code', 'browser', 'postgres'].flatMap((group, g) => Array.from({ length: sizes[g] }, (_, i) => ({ group, shard: i + 1, n: sizes[g] })));
    const publicMatrix = matrixFor('github', false, false);
    const privateMatrix = matrixFor('github', true, false);
    const selfMatrix = matrixFor('self-hosted', true, false);
    const scalePublic = matrixFor('github', false, true);
    const scaleSelf = matrixFor('self-hosted', true, true);
    ok('audit.yml ៖ matrix public = code ៤ · browser ៣ · postgres ១ · ឯកជន/self-hosted = ២ · ២ · ១ · scale = postgres តែមួយ',
        shardEnv && /RUNALL_GROUP:\s*\$\{\{\s*matrix\.group\s*\}\}/.test(wf)
        && JSON.stringify(publicMatrix) === JSON.stringify(expectedMatrix(4, 3, 1))
        && JSON.stringify(privateMatrix) === JSON.stringify(expectedMatrix(2, 2, 1))
        && JSON.stringify(selfMatrix) === JSON.stringify(expectedMatrix(2, 2, 1))
        && JSON.stringify(scalePublic) === JSON.stringify([{ group: 'postgres', shard: 1, n: 1 }])
        && JSON.stringify(scaleSelf) === JSON.stringify([{ group: 'postgres', shard: 1, n: 1 }])
        && /^\s*max-parallel:\s*8\s*$/m.test(wf),
        { shardEnv, publicMatrix, privateMatrix, selfMatrix, scalePublic, scaleSelf });
    const matrixGroups = (rows) => {
        const groups = new Map();
        for (const row of rows || []) groups.set(row.group, [...(groups.get(row.group) || []), row]);
        return groups;
    };
    const matrixComplete = (rows) => {
        const groups = matrixGroups(rows);
        return ['browser', 'code', 'postgres'].join() === [...groups.keys()].sort().join()
            && [...groups.values()].every((list) => list.every((row, i) => row.shard === i + 1 && row.n === list.length));
    };
    ok('audit.yml ៖ ក្រុមទាំង៣ មាន ហើយលេខផ្នែកក្នុងក្រុមនីមួយៗ = 1..n ពេញ (ខ្វះផ្នែក ឬក្រុម ➜ ក្រហម)',
        [publicMatrix, privateMatrix, selfMatrix].every(matrixComplete)
        && !matrixComplete((publicMatrix || []).slice(1)) && !matrixComplete((publicMatrix || []).filter((row) => row.group !== 'browser')), publicMatrix);
    const runbook = (() => {
        const rules = path.join(ROOT, '.claude/rules');
        try { return [path.join(ROOT, 'CLAUDE.md'), ...fs.readdirSync(rules).filter((f) => f.endsWith('.md')).sort().map((f) => path.join(rules, f))].map((f) => fs.readFileSync(f, 'utf8')).join('\n'); }
        catch (e) { return ''; }
    })();
    const rbLine = (runbook.match(/^[A-Z_=1 ]*_STRICT=1[A-Z_=1 ]* bash tools\/audit-tools\/run-all\.sh/m) || [''])[0];
    const rbFlags = [...rbLine.matchAll(/([A-Z0-9_]+_STRICT)=1/g)].map((m) => m[1]);
    const shardStep = (wf.match(/^      - name: run-all\.sh \(ផ្នែក[^\n]*(?:\n(?!      -)[^\n]*)*/m) || [''])[0];
    ok('⛔ CI មិនប្រើ state របស់ runner ចាស់ ហើយ SKIP/PARTIAL មិនអាចបៃតង',
        /^\s*RUNALL_STATE: *'' *$/m.test(shardStep) && /^\s*RUNALL_STRICT: *'1' *$/m.test(shardStep), shardStep);
    const missingFlags = rbFlags.filter((f) => !new RegExp('\\b' + f + ":\\s*'1'").test(shardStep));
    ok('⛔ ជំហាន run-all ក្នុង CI មានទង់ STRICT ទាំងអស់របស់ Runbook (' + rbFlags.length + ') ➜ CI ស្មើការរត់ក្នុង session',
        rbFlags.length >= 4 && shardStep.includes('bash tools/audit-tools/run-all.sh') && missingFlags.length === 0, { rbFlags, missingFlags });
    const ownerGuardSource = fs.readFileSync(path.join(ROOT, 'tools/audit-tools/runall-runner-test.js'), 'utf8');
    const ownerGuardActive = source => {
        let ast; try { ast = acorn.parse(source, { ecmaVersion: 'latest' }); } catch (_) { return false; }
        const nodes = []; const visit = node => { if (!node || typeof node !== 'object') return; if (node.type) nodes.push(node); for (const value of Object.values(node)) { if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value); } }; visit(ast);
        return nodes.some(node => node.type === 'FunctionDeclaration' && node.id?.name === 'sectionOwnedRuntime')
            && nodes.some(node => node.type === 'CallExpression' && ['ArrowFunctionExpression', 'FunctionExpression'].includes(node.callee?.type)
                && node.callee.body?.body?.some(statement => statement.type === 'ExpressionStatement' && statement.expression.type === 'AwaitExpression'
                    && statement.expression.argument.type === 'CallExpression' && statement.expression.argument.callee.name === 'sectionOwnedRuntime'));
    };
    ok('owned helper ដែលមិនរាប់ជា checker មាន readiness/ownership guard សកម្ម; missing-guard mutant ត្រូវចាប់',
        ownerGuardActive(ownerGuardSource) && !ownerGuardActive(ownerGuardSource.replace(/^    await sectionOwnedRuntime\(\);$/m, '')));
    const internalOwnedRunner = job => job.id === 'emu/import-paired-ci-runner';
    const internalOwnerContractTest = job => job.id === 'import-paired-ci-runner-test';
    const expectedOwned = job => !internalOwnedRunner(job) && !internalOwnerContractTest(job) && (job.id.startsWith('emu/') || job.lane === 'emu' || ['checker-coverage', 'exit-code-integrity', 'money-guardian-test'].includes(job.id));
    const ownershipMatches = rows => rows.every(job => (job.owned === '1') === expectedOwned(job));
    const ownershipMismatches = jobs.filter(job => (job.owned === '1') !== expectedOwned(job))
        .map(job => ({ id: job.id, label: job.label, lane: job.lane, owned: job.owned, expected: expectedOwned(job) }));
    ok('CI គ្មាន global JVM ហើយ normal tasks ដែលត្រូវការ RTDB ឆ្លង owned scope ពេញ',
        !/java -jar|zoe-emulator\.pid/.test(wf) && shardStep.length > 0 && wf.includes('real.rules.json')
        && jobs.length >= 150 && ownershipMatches(jobs)
        && jobs.filter(job => job.owned === '1').length >= 26, ownershipMismatches);
    const guardianJobs = jobs.filter(job => job.id === 'money-guardian-test');
    ok('money-guardian គ្រប់ផ្នែកនៅតែត្រូវការ owned RTDB ទោះរត់ម្នាក់ឯង',
        guardianJobs.length === guardianParts.length && guardianParts.length >= 4
        && guardianJobs.every(job => job.lane === 'excl' && expectedOwned(job)) && ownershipMatches(guardianJobs), guardianJobs);
    ok('ទិសផ្ទុយ ៖ ដក owned scope ពី money-guardian ត្រូវបានចាប់ ទោះ lane នៅ excl',
        guardianJobs.length === guardianParts.length && guardianParts.length >= 4
        && guardianJobs.every(target => !ownershipMatches(jobs.map(job => job === target ? { ...job, owned: '0' } : job))));
    const base = runall.slice(runall.search(/^if \[ -n "\$BASE" \]/m));
    const baseCommands = [...base.matchAll(/^\s*([A-Z0-9_]+_APP_DIR)="\$BASE" (runall_owned )?node (tools\/audit-tools\/[A-Za-z0-9_/-]+\.js)/gm)];
    const requiredBase = entry => entry[3].startsWith(EMU) || ['money-guardian-test.js', 'money-checker-truthfulness-test.js', 'exit-code-integrity.js', 'supabase-scan-rules-test.js'].some(name => entry[3] === 'tools/audit-tools/' + name);
    const missingOwned = text => [...text.matchAll(/^\s*([A-Z0-9_]+_APP_DIR)="\$BASE" (runall_owned )?node (tools\/audit-tools\/[A-Za-z0-9_/-]+\.js)/gm)].filter(entry => requiredBase(entry) && !entry[2]);
    ok('BASE RTDB consumers ប្រើ owned API ដូច normal ដោយរក្សា source overrides ទាំងអស់',
        baseCommands.filter(requiredBase).length === 19 && missingOwned(base).length === 0
        && baseCommands.some(entry => entry[1] === 'ZTOATTEST_APP_DIR' && entry[2] && entry[3] === EMU + 'zto-restore-attestation-emu-test.js')
        && /runall_prepare_command "\$@"/.test(runall));
    const pairedJobs = jobs.filter(internalOwnedRunner);
    const pairedContractJobs = jobs.filter(job => job.id === 'import-paired-ci-runner-test');
    const pairedContractLaneValid = rows => rows.length === 1 && rows[0].lane === 'emu' && rows[0].owned === '0';
    ok('paired contract lane mutant rejected without an outer owner', pairedContractLaneValid(pairedContractJobs)
        && !pairedContractLaneValid(pairedContractJobs.map(row => ({ ...row, lane: 'any' }))));
    const cases = ['I100-cookie-unsigned', 'I100-cookie-signed', 'I100-cookie-mixed', 'I100-cookie-mixed-same-group',
        'I100-palm-unsigned', 'I100-palm-signed', 'I100-palm-mixed', 'I100-palm-mixed-same-group'];
    const pairedValid = rows => rows.length === cases.length && cases.every(id => rows.some(row => row.label === 'emu/import-native-' + id))
        && rows.every(row => row.lane === 'emu' && row.owned === '0');
    const pairedCalls = [...runall.matchAll(/^run "emu\/import-native-([^"\n]+)" node tools\/audit-tools\/emu\/import-paired-ci-runner\.js --case=([^\s]+) --provider=native$/gm)];
    ok('eight distinct native profiles are serial emu jobs without an outer owner', pairedValid(pairedJobs)
        && !pairedValid(pairedJobs.map((row, i) => i ? row : ({ ...row, lane: 'any' })))
        && pairedCalls.length === 8 && pairedCalls.every(match => match[1] === match[2] && cases.includes(match[1])));
    const prepare = shardProbe('RUNALL_OWNED_DIR=/tmp/synthetic-owner; runall_prepare_command node tools/audit-tools/emu/import-paired-ci-runner.js --case=I100-cookie-unsigned --provider=native; printf \'%s\\n\' "${RUNALL_COMMAND[@]}"; runall_timeout_for node tools/audit-tools/emu/import-paired-ci-runner.js', { CHECKER_TIMEOUT: '300' });
    ok('actual command preparation injects the existing owner state; timeout remains 300', prepare.status === 0
        && prepare.stdout.trim().split('\n').join('|') === 'env|IMPORTPAIRED_OWNER_STATE=/tmp/synthetic-owner|node|tools/audit-tools/emu/import-paired-ci-runner.js|--case=I100-cookie-unsigned|--provider=native|300', prepare.stdout);
    ok('BASE explicitly reports one native diagnostic and passes chosen source and owner scope',
        /IMPORTPAIRED_BASE_SOURCE="\$BASE"/.test(runall) && /export [^\n]*IMPORTPAIRED_BASE_SOURCE/.test(runall)
        && /IMPORTPAIRED_OWNER_STATE="\$RUNALL_OWNED_DIR" IMPORTPAIRED_APP_DIR="\$IMPORTPAIRED_BASE_SOURCE" node tools\/audit-tools\/emu\/import-paired-ci-runner\.js --case=I100-cookie-unsigned --provider=native/.test(base)
        && /one case[,;] SQL UNRUN/.test(base) && /PAIRED_BASE_RC=\$\?/.test(base) && /runall_native_summary/.test(base));
    const pairedDir = newCase([]), pairedScript = path.join(pairedDir, EMU, 'import-paired-ci-runner.js');
    fs.writeFileSync(pairedScript, "const fs=require('fs'),path=require('path');const d=process.env.IMPORTPAIRED_OWNER_STATE;const name=process.argv[2].slice(7);"
        + "if(!d||process.env.FX_OWNED_SCOPE)process.exit(4);"
        + "const log=(x)=>fs.appendFileSync(process.env.FX_LOG,x+' '+name+' '+Date.now()+' '+process.pid+'\\n');"
        + "if(fs.existsSync(path.join(d,'active'))||fs.existsSync(path.join(d,'blocked.json'))){log('refused');console.log('FAIL owned state');process.exit(1)}"
        + "fs.mkdirSync(path.join(d,'active'));log('start');if(process.env.FX_HANG==='1')setInterval(()=>{},1<<30);else setTimeout(()=>{if(process.env.FX_UNKNOWN!=='1')fs.rmdirSync(path.join(d,'active'));log('end');"
        + "if(process.env.FX_FAILURE==='1')console.log('FAIL fixture');else console.log('IMPORT_PAIRED_CI_RESULT '+JSON.stringify({status:'PASS',scope:'NATIVE_ONLY',sql:'UNRUN',crossProviderParity:'UNRUN_SINGLE_PROVIDER',profiles:[{id:name,status:'PASS',outcome:'PROVEN',phase:null,category:null,ownerDiagnostic:null,childDiagnostic:null,output:{stdoutBytes:1,stderrBytes:0,unexpectedLines:0,failureLines:0,skipLines:0,warningLines:0,vmWarnings:0,vmErrors:0,vmUnsupported:0,vmCountStatus:'FINAL',overflow:false,streamCountsComplete:true,countsComplete:true}}],sourceHashes:{raw:'a'.repeat(64),instrumented:'b'.repeat(64)},nativeRulesSha256:'c'.repeat(64),nativeRulesHashStatus:'VERIFIED_AFTER',emulatorJarSHA256:'d'.repeat(64),emulatorJarHashStatus:'REPORTED_BY_OWNER',batchSha256:'e'.repeat(64)}));process.exit(process.env.FX_FAILURE==='1'?1:0)},20);");
    const pairedBody = cases.slice(0,2).map(id => 'run "emu/import-native-' + id + '" node tools/audit-tools/emu/import-paired-ci-runner.js --case=' + id + ' --provider=native').join('\n');
    // Restore actual command preparation: the generic fixture overrides it to avoid real owner startup.
    const actualPrep = runall.slice(runall.indexOf('runall_prepare_command() {'), runall.indexOf('\nrunall_owned() {'));
    const safeFakeBody = actualPrep + '\n' + pairedBody;
    const summaryId='I100-cookie-unsigned', summaryLabel='emu/import-native-'+summaryId;
    const validSummary={status:'PASS',scope:'NATIVE_ONLY',sql:'UNRUN',crossProviderParity:'UNRUN_SINGLE_PROVIDER',profiles:[{id:summaryId,status:'PASS',outcome:'PROVEN',phase:null,category:null,ownerDiagnostic:null,childDiagnostic:null,output:{stdoutBytes:1,stderrBytes:0,unexpectedLines:0,failureLines:0,skipLines:0,warningLines:0,vmWarnings:0,vmErrors:0,vmUnsupported:0,vmCountStatus:'FINAL',overflow:false,streamCountsComplete:true,countsComplete:true}}],sourceHashes:{raw:'a'.repeat(64),instrumented:'b'.repeat(64)},nativeRulesSha256:'c'.repeat(64),nativeRulesHashStatus:'VERIFIED_AFTER',emulatorJarSHA256:'d'.repeat(64),emulatorJarHashStatus:'REPORTED_BY_OWNER',batchSha256:'e'.repeat(64)};
    const summaryPrefix='IMPORT_PAIRED_CI_RESULT ';
    function summaryFixture(lines,code=0,id=summaryId){
        const d=newCase([[EMU+'import-paired-ci-runner.js',{out:lines,code}]]);
        const result=runHarness(d,actualPrep+'\nrun "emu/import-native-'+id+'" node tools/audit-tools/emu/import-paired-ci-runner.js --case='+id+' --provider=native',{RUNALL_JOBS:'2',TMPDIR:d});
        const events=result.events,name=EMU+'import-paired-ci-runner.js';
        if(events.length!==2||events[0].kind!=='start'||events[1].kind!=='end'||events.some(event=>event.name!==name)||!Number.isSafeInteger(events[0].pid)||events[0].pid<=0||events[0].pid!==events[1].pid||events[1].at<events[0].at)throw new Error('សេចក្តីសង្ខេបក្លែងខ្វះភស្តុតាងចាប់ផ្តើម និងបញ្ចប់របស់កូនដដែល');
        return result;
    }
    {
        const invoke=events=>vm.runInNewContext('('+summaryFixture.toString()+')',{
            newCase:()=>'/synthetic',EMU,actualPrep,summaryId,Number,Error,
            runHarness:()=>({rc:1,out:'',events})
        })([]);
        const started={kind:'start',name:EMU+'import-paired-ci-runner.js',pid:123,at:1},ended={...started,kind:'end',at:2};
        ok('សេចក្តីសង្ខេបអវិជ្ជមានទាមទារកូនដដែលចាប់ផ្តើម និងបញ្ចប់ពិត',
            [[],[started],[started,{...ended,pid:456}]].every(events=>{try{invoke(events);return false;}catch(_){return true;}})
            && invoke([started,ended]).rc===1);
    }
    const summaryOkay=summaryFixture([summaryPrefix+JSON.stringify(validSummary)]);
    const summaryHostile=summaryFixture([summaryPrefix+JSON.stringify({...validSummary,hostile:'SYNTHETIC_SECRET_CANARY'}),'SYNTHETIC_EXTRA_CANARY']);
    ok('native success prints validated case and identities; extra canary output fails without disclosure', summaryOkay.rc===0
        && summaryOkay.out.includes('native-result:') && summaryOkay.out.includes('UNRUN_SINGLE_PROVIDER')
        && summaryOkay.out.includes(validSummary.sourceHashes.raw) && summaryHostile.rc!==0
        && !/SYNTHETIC_(SECRET|EXTRA)_CANARY/.test(summaryHostile.out),summaryHostile.out);
    const summaryInvalid=summaryFixture([summaryPrefix+'{not-json']);
    const summaryDuplicate=summaryFixture([summaryPrefix+JSON.stringify(validSummary),summaryPrefix+JSON.stringify(validSummary)]);
    const summaryHashArray=summaryFixture([summaryPrefix+JSON.stringify({...validSummary,sourceHashes:{...validSummary.sourceHashes,raw:['a'.repeat(64)]}})]);
    const summaryMissing=summaryFixture(['ok fixture']);const summarySkip=summaryFixture(['SKIP SYNTHETIC_SKIP_CANARY']);
    const summaryWrong=summaryFixture([summaryPrefix+JSON.stringify({...validSummary,profiles:[{...validSummary.profiles[0],id:'I100-palm-signed'}]})]);
    const summaryContradiction=summaryFixture([summaryPrefix+JSON.stringify({...validSummary,profiles:[{...validSummary.profiles[0],output:{...validSummary.profiles[0].output,vmWarnings:1}}]})]);
    const summaryFailure=summaryFixture([summaryPrefix+JSON.stringify(validSummary),'SYNTHETIC_FAILURE_CANARY'],1);
    ok('invalid JSON, duplicate anchored summaries and nonzero exit never produce a success summary',
        summaryInvalid.rc!==0 && summaryDuplicate.rc!==0 && summaryHashArray.rc!==0 && summaryMissing.rc!==0 && summarySkip.rc!==0 && summaryWrong.rc!==0 && summaryContradiction.rc!==0
        && !summarySkip.out.includes('SYNTHETIC_SKIP_CANARY') && !summaryInvalid.out.includes('native-result:') && !summaryDuplicate.out.includes('native-result:')
        && summaryFailure.rc!==0 && !summaryFailure.out.includes('native-result:') && !summaryFailure.out.includes('SYNTHETIC_FAILURE_CANARY'),
        {invalid:summaryInvalid.out,duplicate:summaryDuplicate.out,failure:summaryFailure.out});
    const validFailure={...validSummary,status:'FAIL',profiles:[{id:summaryId,status:'FAIL',outcome:'UNKNOWN',phase:'CHILD_EVIDENCE',category:'ASSERTION_FAILED',ownerDiagnostic:null,childDiagnostic:null,output:null}],sourceHashes:null,nativeRulesHashStatus:'OBSERVED_PRECHECK',emulatorJarHashStatus:'REPORTED_BY_OWNER',batchSha256:null};
    const projectedFailure=summaryFixture([summaryPrefix+JSON.stringify(validFailure),'FAIL native import case; evidence retained'],1);
    ok('validated native failure projects phase/category, observed hashes and UNKNOWN only',projectedFailure.rc!==0
        && projectedFailure.out.includes('native-failure:') && projectedFailure.out.includes('CHILD_EVIDENCE')
        && projectedFailure.out.includes('ASSERTION_FAILED') && projectedFailure.out.includes('OBSERVED_PRECHECK')
        && projectedFailure.out.includes('UNKNOWN') && projectedFailure.out.includes(validFailure.nativeRulesSha256),projectedFailure.out);
    const lowerBoundCounts={stdoutBytes:50,stderrBytes:17,unexpectedLines:2,failureLines:1,skipLines:0,warningLines:1,vmWarnings:2,vmErrors:1,vmUnsupported:0,vmCountStatus:'LOWER_BOUND',overflow:false,streamCountsComplete:false,countsComplete:false};
    const countsFailure=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],output:lowerBoundCounts}]})],1);
    let countProjection=null;try{countProjection=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(countsFailure.out)||[])[1]);}catch(_){}
    const preflightFailure=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],phase:'PREFLIGHT',category:'PREFLIGHT_FAILED',output:null}],nativeRulesSha256:null,nativeRulesHashStatus:'UNAVAILABLE',emulatorJarSHA256:null,emulatorJarHashStatus:'UNAVAILABLE'})],1);
    let preflightProjection=null;try{preflightProjection=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(preflightFailure.out)||[])[1]);}catch(_){}
    const unknownCounts={...lowerBoundCounts,vmWarnings:null,vmErrors:null,vmUnsupported:null,vmCountStatus:'UNKNOWN'};
    const unknownFailure=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],output:unknownCounts}]})],1);
    let unknownProjection=null;try{unknownProjection=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(unknownFailure.out)||[])[1]);}catch(_){}
    ok('failure counts are validated and projected with lower-bound status; preflight stays null',countsFailure.rc!==0
        && JSON.stringify(countProjection?.output)===JSON.stringify(lowerBoundCounts) && preflightFailure.rc!==0 && preflightProjection?.output===null
        && unknownFailure.rc!==0 && JSON.stringify(unknownProjection?.output)===JSON.stringify(unknownCounts),
        {counts:countsFailure.out,preflight:preflightFailure.out});
    const invalidCount=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],output:{...lowerBoundCounts,vmWarnings:'SYNTHETIC_COUNTER_CANARY'}}]})],1);
    const contradictoryCount=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],output:{...lowerBoundCounts,countsComplete:true}}]})],1);
    const extraCount=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],output:{...lowerBoundCounts,secret:'SYNTHETIC_EXTRA_CANARY'}}]})],1);
    ok('malformed or contradictory counts stay UNKNOWN without publishing canaries',
        [invalidCount,contradictoryCount,extraCount].every(x=>x.rc!==0&&x.out.includes('native outcome UNKNOWN')&&!x.out.includes('native-failure:'))
        && !/SYNTHETIC_(COUNTER|EXTRA)_CANARY/.test(invalidCount.out+extraCount.out));
    const badHash=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,nativeRulesSha256:'SYNTHETIC_HASH_CANARY'})],1);
    const badHashArray=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,nativeRulesSha256:['c'.repeat(64)]})],1);
    const badOutcome=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],outcome:'APPLIED'}]})],1);
    const badExtra=summaryFixture([summaryPrefix+JSON.stringify(validFailure),'SYNTHETIC_FAILURE_EXTRA_CANARY'],1);
    ok('malformed hash, false definite outcome and extra failure output stay fixed UNKNOWN without canaries',
        [badHash,badHashArray,badOutcome,badExtra].every(x=>x.rc!==0&&x.out.includes('native outcome UNKNOWN')&&!x.out.includes('native-failure:'))
        && !/SYNTHETIC_(HASH|FAILURE_EXTRA)_CANARY/.test(badHash.out+badExtra.out),{badHash:badHash.out,badOutcome:badOutcome.out,badExtra:badExtra.out});
    const diagnosticOwner={status:'FAIL',cleanup:'WRAPPER_CONFIRMED',commandStarted:true,commandCompleted:true,childCode:1,childSignal:'NONE',outputPresent:true,failureLine:true,skipLine:false,snapshot:'OBSERVED_POINT_IN_TIME_ONLY',snapshotReason:null};
    const diagnosticChild={evidence:'PRIVATE_CHILD_REPORTED',ledger:'FAIL',category:'WAIT_TIMEOUT_REPORTED',wait:'AUTHORITATIVE_100',location:{file:'import-paired-sdk-test.js',function:'until'},assertionDiagnostic:null,aggregate:null};
    const diagnosticFailure=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:diagnosticChild}]})],1);
    let diag=null;try{diag=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(diagnosticFailure.out)||[])[1]);}catch(_){}
    ok('native FAIL projects only wrapper-confirmed, bounded private child attribution',diagnosticFailure.rc!==0&&diag?.outcome==='UNKNOWN'
        && JSON.stringify(diag.ownerDiagnostic)===JSON.stringify(diagnosticOwner)&&JSON.stringify(diag.childDiagnostic)===JSON.stringify(diagnosticChild),diagnosticFailure.out);
    const aggregateCounts={historyGroups:8,historyBarcodes:99,historyUniqueBarcodes:99,registryEntries:99,operationsAdmitted:1,operationsPrepared:0,operationsCommitted:99,operationsCancelled:0,operationsOther:0,journalStorageKeys:1,capturedEvents:0,pendingJournalOperations:null};
    const aggregate={schema:1,evidence:'PRIVATE_CHILD_REPORTED',availability:'AVAILABLE',consistency:'POST_TIMEOUT_NONATOMIC',case:'I100-cookie-unsigned',phase:'FIRST_IMPORT',error:'AUTHORITATIVE_100_TIMEOUT',counts:aggregateCounts};
    const aggregateSummary=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,aggregate}}]})],1);
    let aggregateOut=null;try{aggregateOut=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(aggregateSummary.out)||[])[1]);}catch(_){}
    ok('only synthetic post-timeout checkpoint counts project as child-reported UNKNOWN',aggregateSummary.rc!==0&&aggregateOut?.outcome==='UNKNOWN'&&JSON.stringify(aggregateOut.childDiagnostic.aggregate)===JSON.stringify(aggregate),aggregateSummary.out);
    const emptyAggregate={...aggregate,counts:{...aggregateCounts,historyGroups:0,historyBarcodes:0,historyUniqueBarcodes:0,registryEntries:0,operationsAdmitted:0,operationsPrepared:0,operationsCommitted:0,operationsCancelled:0,operationsOther:0}};
    const emptyAggregateRun=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,aggregate:emptyAggregate}}]})],1);
    ok('observed empty root counts stay zero but outcome remains UNKNOWN',emptyAggregateRun.rc!==0&&emptyAggregateRun.out.includes('\"outcome\":\"UNKNOWN\"')&&emptyAggregateRun.out.includes('\"historyBarcodes\":0')&&emptyAggregateRun.out.includes('\"pendingJournalOperations\":null'));
    const duplicate101={...aggregate,counts:{...aggregateCounts,historyBarcodes:101,historyUniqueBarcodes:100,registryEntries:100}};
    const duplicate101Run=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,aggregate:duplicate101}}]})],1);
    let duplicate101Out=null;try{duplicate101Out=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(duplicate101Run.out)||[])[1]);}catch(_){}
    ok('101 barcode entries with 100 distinct fixture codes remain a valid UNKNOWN observation',duplicate101Run.rc!==0&&duplicate101Out?.outcome==='UNKNOWN'&&JSON.stringify(duplicate101Out?.childDiagnostic?.aggregate)===JSON.stringify(duplicate101),duplicate101Run.out);
    const aggregateUnavailable={...aggregate,availability:'UNAVAILABLE',counts:Object.fromEntries(Object.keys(aggregateCounts).map(key=>[key,null]))};
    const unavailableAggregateRun=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,aggregate:aggregateUnavailable}}]})],1);
    ok('unavailable checkpoint remains UNKNOWN with null counts',unavailableAggregateRun.rc!==0&&unavailableAggregateRun.out.includes('\"availability\":\"UNAVAILABLE\"')&&unavailableAggregateRun.out.includes('\"historyBarcodes\":null'));
    const invalidAggregates=[{...aggregate,raw:'SYNTHETIC_AGGREGATE_CANARY'},{...aggregate,case:'I100-palm-signed'},{...aggregate,counts:{...aggregateCounts,historyBarcodes:10001}},{...aggregate,counts:{...aggregateCounts,pendingJournalOperations:0}},{...aggregate,counts:{...aggregateCounts,operationsOther:1}},{...aggregate,counts:{...aggregateCounts,historyUniqueBarcodes:100}},{...aggregate,counts:{...aggregateCounts,historyBarcodes:101,historyUniqueBarcodes:101}},{...aggregate,counts:{...aggregateCounts,registryEntries:101}},{...aggregate,counts:{...aggregateCounts,historyGroups:0}},{...aggregate,counts:{...aggregateCounts,historyUniqueBarcodes:0}},{...aggregate,counts:{...aggregateCounts,operationsAdmitted:10000}},{...aggregate,availability:'UNAVAILABLE'}];
    const invalidAggregateRuns=invalidAggregates.map(a=>summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,aggregate:a}}]})],1));
    const wrongWaitAggregate=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,wait:'ORIGINS_ACK_FENCE',aggregate}}]})],1);
    ok('foreign case, wrong wait, forged keys, overflow and false pending counts reject aggregate without leakage',
        [...invalidAggregateRuns,wrongWaitAggregate].every(x=>x.rc!==0&&x.out.includes('native outcome UNKNOWN')&&!x.out.includes('native-failure:'))
        && !invalidAggregateRuns.some(x=>x.out.includes('SYNTHETIC_AGGREGATE_CANARY')));
    const mixedId='I100-cookie-mixed-same-group',mixedCounts={...aggregateCounts,originsMatched:97,originsMissingOrOther:2},mixedAggregate={...aggregate,case:mixedId,error:'ORIGINS_ACK_FENCE_TIMEOUT',counts:mixedCounts};
    const mixedResult=child=>({...validFailure,profiles:[{...validFailure.profiles[0],id:mixedId,ownerDiagnostic:diagnosticOwner,childDiagnostic:child}]});
    const mixedChild={...diagnosticChild,wait:'ORIGINS_ACK_FENCE',aggregate:mixedAggregate};
    const mixedRun=summaryFixture([summaryPrefix+JSON.stringify(mixedResult(mixedChild))],1,mixedId);let mixedOut=null;try{mixedOut=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(mixedRun.out)||[])[1]);}catch(_){}
    const mixedBad=summaryFixture([summaryPrefix+JSON.stringify(mixedResult({...mixedChild,aggregate:{...mixedAggregate,counts:{...mixedCounts,originsMatched:98}}}))],1,mixedId);
    const mixedSecret=summaryFixture([summaryPrefix+JSON.stringify(mixedResult({...mixedChild,aggregate:{...mixedAggregate,counts:{...mixedCounts,originsMatched:'SYNTHETIC_ORIGIN_CANARY'}}}))],1,mixedId);
    const assertionChild={...diagnosticChild,category:'ASSERTION_REPORTED',wait:null,assertionDiagnostic:{phase:'FIRST_ORACLE',assertionId:'core.prices-incarnations.mirrors'}};
    const assertionRun=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:assertionChild}]})],1);let assertionOut=null;try{assertionOut=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(assertionRun.out)||[])[1]);}catch(_){}
    const assertionSecret=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...assertionChild,assertionDiagnostic:{...assertionChild.assertionDiagnostic,extra:'SYNTHETIC_LABEL_CANARY'}}}]})],1);
    ok('mixed origins and fixed assertion labels project only bounded child evidence; canaries fail closed',mixedRun.rc!==0&&mixedOut?.outcome==='UNKNOWN'&&JSON.stringify(mixedOut?.childDiagnostic?.aggregate)===JSON.stringify(mixedAggregate)&&assertionRun.rc!==0&&JSON.stringify(assertionOut?.childDiagnostic?.assertionDiagnostic)===JSON.stringify(assertionChild.assertionDiagnostic)&&[mixedBad,mixedSecret,assertionSecret].every(x=>x.rc!==0&&!x.out.includes('native-failure:'))&&!/SYNTHETIC_(ORIGIN|LABEL)_CANARY/.test(mixedSecret.out+assertionSecret.out));
    const eventCounts={categories:{SCAN_EVIDENCE_PENDING:1,LIST_PICKUP:0,LISTENER:0,SUBSCRIPTION:0,TRANSPORT:0,SWEEP:0,CALLBACK:0,CONSOLE:0,HISTORY_PATCH:0,PICKUP_COLLECTED:0,PICKUP_RECOVERY:0,CLEANUP_COLLECTED:0,CLEANUP_RECOVERY:0,TX_OUTCOME:0,OTHER:1},codes:{PERMISSION:0,PENDING:0,JOURNAL_UNAVAILABLE:0,EVIDENCE_UNAVAILABLE:0,SDK_UNAVAILABLE:0,TRANSPORT:0,SCOPE_CHANGED:0,OTHER:2},overflow:false};
    const eventChild={...assertionChild,assertionDiagnostic:{phase:'SAME_BATCH_REPEAT',assertionId:'core.no-source-errors',eventCounts}};
    const eventRun=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:eventChild}]})],1);let eventOut=null;try{eventOut=JSON.parse((/native-failure: (\{[^\n]+\})/.exec(eventRun.out)||[])[1]);}catch(_){}
    const eventPoisons=[{...eventCounts,categories:{...eventCounts.categories,OTHER:'SYNTHETIC_EVENT_CANARY'}},{...eventCounts,EXTRA:'SYNTHETIC_EVENT_CANARY'},{...eventCounts,codes:{...eventCounts.codes,OTHER:10001}},{...eventCounts,categories:{...eventCounts.categories,OTHER:-1}},{...eventCounts,overflow:'SYNTHETIC_EVENT_CANARY'}];
    const eventBad=eventPoisons.map(c=>summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...eventChild,assertionDiagnostic:{...eventChild.assertionDiagnostic,eventCounts:c}}}]})],1));
    ok('captured event categories are bounded and never change native UNKNOWN or expose canaries',eventRun.rc!==0&&eventOut?.outcome==='UNKNOWN'&&JSON.stringify(eventOut.childDiagnostic.assertionDiagnostic.eventCounts)===JSON.stringify(eventCounts)&&eventBad.every(x=>x.rc!==0&&!x.out.includes('native-failure:')&&!x.out.includes('SYNTHETIC_EVENT_CANARY')));
    const diagnosticBadCleanup=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:{...diagnosticOwner,cleanup:'UNKNOWN'},childDiagnostic:diagnosticChild}]})],1);
    const diagnosticCanary=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,location:{...diagnosticChild.location,file:'SYNTHETIC_PRIVATE_CANARY'}}}]})],1);
    const diagnosticExtra=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:{...diagnosticOwner,secret:'SYNTHETIC_EXTRA_CANARY'},childDiagnostic:null}]})],1);
    const diagnosticFunction=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,location:{...diagnosticChild.location,function:'SYNTHETIC_FUNCTION_CANARY'}}}]})],1);
    const diagnosticNumeric=summaryFixture([summaryPrefix+JSON.stringify({...validFailure,profiles:[{...validFailure.profiles[0],ownerDiagnostic:diagnosticOwner,childDiagnostic:{...diagnosticChild,location:{...diagnosticChild.location,line:867530,column:4137}}}]})],1);
    const diagnosticPass=summaryFixture([summaryPrefix+JSON.stringify({...validSummary,profiles:[{...validSummary.profiles[0],ownerDiagnostic:diagnosticOwner}]})]);
    ok('unconfirmed cleanup, invalid location, extra fields and diagnostics on PASS fail without leaks',
        [diagnosticBadCleanup,diagnosticCanary,diagnosticExtra,diagnosticFunction,diagnosticNumeric,diagnosticPass].every(x=>x.rc!==0&&!x.out.includes('native-failure:')&&!x.out.includes('native-result:'))
        && !/SYNTHETIC_(PRIVATE|EXTRA|FUNCTION)_CANARY|867530|4137/.test(diagnosticCanary.out+diagnosticExtra.out+diagnosticFunction.out+diagnosticNumeric.out));
    const baseStart=base.indexOf('    if [ -n "$IMPORTPAIRED_BASE_SOURCE" ]'), baseEnd=base.indexOf('    SUPABASE_APP_DIR=',baseStart);
    const baseBody=baseStart>=0&&baseEnd>baseStart?base.slice(baseStart,baseEnd):'';
    const baseDir=path.join(TMP,'native-base');fs.mkdirSync(path.join(baseDir,'ZoeW/src'),{recursive:true});fs.writeFileSync(path.join(baseDir,'ZoeW/src/main.tsx'),'synthetic');
    const baseOwned=path.join(baseDir,'owned');fs.mkdirSync(baseOwned);const baseCapture=path.join(baseDir,'env.txt');
    const baseProgram='RUNALL_OWNED_DIR='+JSON.stringify(baseOwned)+'\nnode() { if [ "$1" = "-e" ]; then command node "$@"; else printf \'%s|%s\' "$IMPORTPAIRED_APP_DIR" "$IMPORTPAIRED_OWNER_STATE" > "$FX_BASE_CAPTURE"; printf \'%s\\n\' "$FX_BASE_OUTPUT"; return "$FX_BASE_RC"; fi; }\n'+baseBody;
    const baseEnv={IMPORTPAIRED_BASE_SOURCE:baseDir,FX_BASE_CAPTURE:baseCapture,FX_BASE_OUTPUT:summaryPrefix+JSON.stringify(validSummary),FX_BASE_RC:'0'};
    const goodBase=shardProbe(baseProgram,baseEnv);
    const baseIdentity=fs.existsSync(baseCapture)?fs.readFileSync(baseCapture,'utf8'):'';
    const hostileBase=shardProbe(baseProgram,{...baseEnv,FX_BASE_OUTPUT:baseEnv.FX_BASE_OUTPUT+'\nSYNTHETIC_BASE_CANARY'});
    const failedBase=shardProbe(baseProgram,{...baseEnv,FX_BASE_OUTPUT:'SYNTHETIC_BASE_FAILURE_CANARY',FX_BASE_RC:'17'});
    ok('BASE diagnostic uses selected source and owner, hides hostile success/failure output',baseBody.length>0
        && goodBase.status===0&&goodBase.stdout.includes('native-result:')&&baseIdentity===baseDir+'|'+baseOwned
        && /FAIL/.test(hostileBase.stdout)&&/native outcome UNKNOWN/.test(hostileBase.stdout)&&!/SYNTHETIC_BASE_CANARY/.test(hostileBase.stdout)
        && /FAIL.*17/.test(failedBase.stdout)&&!/SYNTHETIC_BASE_FAILURE_CANARY/.test(failedBase.stdout),
        {good:goodBase.stdout,hostile:hostileBase.stdout,failed:failedBase.stdout});
    const invalidOwner=path.join(baseDir,'SYNTHETIC_OWNER_PATH_CANARY','missing');
    const badNativeOpen=shardProbe(baseProgram.replace(JSON.stringify(baseOwned),JSON.stringify(invalidOwner)),baseEnv);
    ok('BASE native open failure reports fixed FAIL and UNKNOWN without leaking owner path', /FAIL/.test(badNativeOpen.stdout)
        && /native outcome UNKNOWN/.test(badNativeOpen.stdout) && !/SYNTHETIC_OWNER_PATH_CANARY/.test(badNativeOpen.stdout+badNativeOpen.stderr),
        {out:badNativeOpen.stdout,error:badNativeOpen.stderr});
    const testBaseStart=base.indexOf('    if runall_owned_init 2>/dev/null; then'),testBaseEnd=base.indexOf('    SUPABASE_DS_APP_DIR=',testBaseStart);
    const testBaseBody=testBaseStart>=0&&testBaseEnd>testBaseStart?base.slice(testBaseStart,testBaseEnd):'';
    const testProgram='BASE='+JSON.stringify(baseDir)+'\nRUNALL_OWNED_DIR='+JSON.stringify(invalidOwner)
        +'\nrunall_owned_init() { return 0; }\nnode() { printf \'%s\\n\' "$FX_BASE_OUTPUT"; return "$FX_BASE_RC"; }\n'+testBaseBody;
    const badTestOpen=shardProbe(testProgram,baseEnv);
    const badTestInit=shardProbe(testProgram.replace('runall_owned_init() { return 0; }','runall_owned_init() { echo SYNTHETIC_INIT_CANARY >&2; return 1; }'),baseEnv);
    ok('BASE runner-test init/open failures remain fixed FAIL without leaking private paths',testBaseBody.length>0
        && /FAIL \(BASE exit/.test(badTestOpen.stdout)&&!/SYNTHETIC_OWNER_PATH_CANARY/.test(badTestOpen.stdout+badTestOpen.stderr)
        && /FAIL \(private output unavailable\)/.test(badTestInit.stdout)&&!/SYNTHETIC_INIT_CANARY/.test(badTestInit.stdout+badTestInit.stderr),
        {open:badTestOpen.stdout,init:badTestInit.stdout});
    const pairOk = runHarness(pairedDir, safeFakeBody, { RUNALL_JOBS: '4', TMPDIR: pairedDir });
    ok('two native fake profiles share one owner state and run serially without outer owner',
        pairOk.rc === 0 && pairOk.events.length === 4 && maxOverlap(pairOk.events, () => true) === 1, pairOk.out);
    const pairOnly = runHarness(pairedDir, safeFakeBody, { RUNALL_JOBS: '4', RUNALL_ONLY: 'emu/import-native-I100-cookie-signed', TMPDIR: pairedDir });
    ok('unique profile label selects exactly that native fake case', pairOnly.rc === 0
        && pairOnly.events.filter(event => event.kind === 'start').length === 1
        && pairOnly.events.find(event => event.kind === 'start')?.name === 'I100-cookie-signed', pairOnly.out);
    const pairById = runHarness(pairedDir, safeFakeBody, { RUNALL_JOBS: '4', RUNALL_ONLY: 'emu/import-paired-ci-runner', TMPDIR: pairedDir });
    ok('shared script identity selects both fake cases', pairById.rc === 0
        && pairById.events.filter(event => event.kind === 'start').length === 2, pairById.out);
    const pairFail = runHarness(pairedDir, safeFakeBody, { RUNALL_JOBS: '4', FX_FAILURE: '1', TMPDIR: pairedDir });
    ok('settled failures remain failures and later independent profile runs', pairFail.rc !== 0
        && pairFail.events.filter(event => event.kind === 'start').length === 2, pairFail.out);
    const pairUnknown = runHarness(pairedDir, safeFakeBody, { RUNALL_JOBS: '4', FX_FAILURE: '1', FX_UNKNOWN: '1', TMPDIR: pairedDir });
    ok('unresolved active owner prevents later fake profile and remains a failure', pairUnknown.rc !== 0
        && pairUnknown.events.filter(event => event.kind === 'start').length === 1
        && pairUnknown.events.filter(event => event.kind === 'refused').length === 1, pairUnknown.out);
    const pairTimeout = runHarness(pairedDir, safeFakeBody, { RUNALL_JOBS: '4', FX_HANG: '1', TMPDIR: pairedDir }, 1);
    ok('native fake timeout stays FAIL and prevents a later profile after unresolved ownership', pairTimeout.rc !== 0
        && pairTimeout.events.filter(event => event.kind === 'start').length === 1
        && pairTimeout.events.filter(event => event.kind === 'refused').length === 1, pairTimeout.out);
    const blockedBody = 'runall_owned_init() { RUNALL_OWNED_DIR="$(mktemp -d "${TMPDIR:-/tmp}/zoe-runall-blocked.XXXXXX")"; touch "$RUNALL_OWNED_DIR/blocked.json"; }\n' + safeFakeBody;
    const pairBlocked = runHarness(pairedDir, blockedBody, { RUNALL_JOBS: '4', TMPDIR: pairedDir });
    ok('blocked owner prevents both later fake profile admissions', pairBlocked.rc !== 0
        && pairBlocked.events.filter(event => event.kind === 'start').length === 0
        && pairBlocked.events.filter(event => event.kind === 'refused').length === 2, pairBlocked.out);
    const blockedProbe = shardProbe('d="$FX_LOG.blocked"; mkdir -p "$d"; touch "$d/blocked.json"; RUNALL_OWNED_DIR="$d"; runall_cleanup_owned >/dev/null && exit 9; [ -f "$d/blocked.json" ]');
    ok('blocked owner makes cleanup fail and preserves evidence', blockedProbe.status === 0, blockedProbe.stderr);
    const baseFixture = 'F03_APP_DIR="$BASE" runall_owned node ' + EMU + 'registry-purge-atomic-sdk-test.js';
    ok('BASE lost-wrapper mutant ត្រូវបានចាប់ មិនមែនជាការលុប startup guard',
        missingOwned(baseFixture).length === 0 && missingOwned(baseFixture.replace('runall_owned ', '')).length === 1);
    if (matrixComplete(publicMatrix) && blockAt !== -1 && listAt !== -1 && listEnd > listAt) {
        const planned = plan.filter((p) => p.kind === 'job');
        const allJobs = planned.map((p) => p.label);
        const coverage = [['public', publicMatrix], ['private', privateMatrix]].map(([name, rows]) => {
            const dir2 = path.join(TMP, 'shards-' + name);
            fs.mkdirSync(dir2, { recursive: true });
            const h2 = path.join(dir2, 'shards.sh');
            fs.writeFileSync(h2, 'cd ' + JSON.stringify(ROOT) + ' || exit 1\npass=0; fail=0; skip=0; partial=0\n' + block + '\n'
                + runall.slice(listAt, listEnd).replace(/^#@runner-end$/m, '') + '\n'
                + rows.map((row) => 'RUNALL_GROUP=' + row.group + '; RUNALL_SHARD=' + row.shard + '/' + row.n + '; runall_select >/dev/null || exit 3; '
                + 'for i in "${!J_KIND[@]}"; do [ "${J_ST[$i]}" = queue ] && printf \'%s\\t%s\\t%s\\n\' "' + row.group + ' ' + row.shard + '" "${J_LABEL[$i]}" "$RUNALL_SHARD_LOAD"; done').join('\n') + '\nexit 0\n');
            const r2 = cp.spawnSync('bash', [h2], { encoding: 'utf8', timeout: 180000, env: harnessEnv(dir2) });
            const rowsS = String(r2.stdout || '').split('\n').filter(Boolean).map((l) => l.split('\t'));
            const loads = [...new Map(rowsS.map((x) => [x[0], Number(x[2])]))];
            return { name, status: r2.status, labels: rowsS.map((x) => x[1]), groupOf: new Map(rowsS.map((x) => [x[1], x[0].split(' ')[0]])), loads };
        });
        ok('⛔ បញ្ជីពិត ៖ ក្រុមទាំង៣ រួមគ្នា = checker ' + allJobs.length + ' គ្មានការជាន់ គ្មានការខ្វះ (public · ឯកជន)',
            coverage.every((c) => c.status === 0 && c.labels.length === allJobs.length
                && new Set(c.labels).size === c.labels.length && allJobs.every((l) => c.labels.includes(l))),
            coverage.map((c) => ({ name: c.name, status: c.status, got: c.labels.length, unique: new Set(c.labels).size, want: allJobs.length })));
        for (const c of coverage) for (const group of ['code', 'browser', 'postgres']) {
            const loads = c.loads.filter(([key]) => key.startsWith(group + ' ')).map(([, load]) => load);
            ok('បញ្ជីពិត ' + c.name + ' ក្រុម ' + group + ' ៖ ទម្ងន់ផ្នែកស្មើគ្នាក្នុង ២០% (' + loads.join(' · ') + ')',
                loads.length >= 1 && Math.max(...loads) <= Math.min(...loads) * 1.2, loads);
        }
        // ⛔ ប្រភពជាអ្នកកំណត់ក្រុម ៖ checker ដែលបើក Postgres ឬ Chromium មិនអាចលេចក្នុង job «code»។
        const evidenceOf = (job) => {
            const script = (String(job.command || '').match(/tools\/audit-tools\/[^\s'"\\]+\.m?js/) || [''])[0];
            let source = ''; try { source = script && fs.readFileSync(path.join(ROOT, script), 'utf8'); } catch (e) { return ''; }
            return /createPgHarness/.test(source) ? 'postgres' : /chromium\.launch\(/.test(source) ? 'browser' : '';
        };
        const misplaced = planned.filter((job) => { const want = evidenceOf(job); return want && job.id !== 'zoew-suite-test' && coverage[0].groupOf.get(job.label) !== want; }).map((job) => job.label);
        const suiteGroups = allJobs.filter((l) => /^zoew-suite \d+\/14 /.test(l)).map((l) => coverage[0].groupOf.get(l));
        ok('⛔ ក្រុមត្រូវតាមប្រភព ៖ Postgres ពិត ➜ postgres · Chromium ➜ browser · suite ២/១៣ ➜ browser · ១៤ ➜ postgres',
            misplaced.length === 0 && planned.filter((job) => evidenceOf(job) === 'postgres').length >= 5 && planned.filter((job) => evidenceOf(job) === 'browser').length >= 25
            && suiteGroups.join() === 'code,browser,code,code,code,code,code,code,code,code,code,code,browser,postgres', { misplaced, suiteGroups });
        // ⛔ ការនាំចូល `--provider=native` មិនបើក Postgres ហើយ fsync ក្នុង ៣ វិនាទី ➜ មិនរត់ក្បែរ Postgres ពិត; បើបើកទាំងពីរ backend ត្រូវចូល postgres។
        const pairedGroup = (...args) => String(shardProbe('runall_group node tools/audit-tools/emu/import-paired-ci-runner.js ' + args.join(' ')).stdout || '').trim();
        const nativeImports = allJobs.filter((l) => /^emu\/import-native-/.test(l));
        ok('⛔ ការនាំចូល Firebase សុទ្ធ ៨ ករណី ➜ code (ដាច់ពី disk របស់ Postgres) · ការនាំចូលទាំងពីរ backend ➜ postgres',
            nativeImports.length === 8 && coverage.every((c) => nativeImports.every((l) => c.groupOf.get(l) === 'code'))
            && pairedGroup('--case=I100-palm-mixed', '--provider=native') === 'code'
            && pairedGroup('--case=I100-palm-mixed', '--provider=both') === 'postgres' && pairedGroup('--case=I100-palm-mixed') === 'postgres',
            { groups: nativeImports.map((l) => coverage.map((c) => c.groupOf.get(l))), native: pairedGroup('--provider=native'), both: pairedGroup('--provider=both'), bare: pairedGroup() });
        const badGroup = shardProbe('RUNALL_GROUP=xyz; runall_select');
        ok('⛔ RUNALL_GROUP ខុស ➜ បដិសេធ មិនរំលង checker ស្ងាត់ៗ', badGroup.status !== 0 && /RUNALL_GROUP/.test(String(badGroup.stdout || '')), badGroup.stdout);
    }

    // លំនាំដើម RUNALL_JOBS = CPU ក្នុងព្រំដែន 2–6 (nproc ក្លែងក្នុង PATH)
    const dir = path.join(TMP, 'nproc');
    fs.mkdirSync(dir, { recursive: true });
    const jobsFor = (cpus, extra) => {
        fs.writeFileSync(path.join(dir, 'nproc'), '#!/bin/sh\necho ' + cpus + '\n', { mode: 0o755 });
        const h = path.join(dir, 'j.sh');
        fs.writeFileSync(h, block + '\necho "JOBS=$RUNALL_JOBS BROWSER=$RUNALL_BROWSER_JOBS"\n');
        const env = harnessEnv(dir, Object.assign({ PATH: dir + path.delimiter + process.env.PATH }, extra || {}));
        const r = cp.spawnSync('bash', [h], { encoding: 'utf8', timeout: 20000, env });
        const m = /JOBS=(\d+) BROWSER=(\d+)/.exec(String(r.stdout || ''));
        return m ? { jobs: Number(m[1]), browser: Number(m[2]), err: String(r.stderr || '') } : { jobs: -1, browser: -1, err: String(r.stderr || '') };
    };
    const j1 = jobsFor(1), j4 = jobsFor(4), j16 = jobsFor(16), jBad = jobsFor(4, { RUNALL_JOBS: 'abc' }), jOne = jobsFor(16, { RUNALL_JOBS: '1' });
    ok('លំនាំដើម RUNALL_JOBS = CPU ក្នុងព្រំដែន 2–6 (1➜2 · 4➜4 · 16➜6)', j1.jobs === 2 && j4.jobs === 4 && j16.jobs === 6,
        { j1, j4, j16 });
    ok('RUNALL_JOBS មិនមែនលេខ ➜ លំនាំដើម + ព្រមាន · RUNALL_JOBS=1 ➜ ជាជួរ · browser ≤ jobs',
        jBad.jobs === 4 && /abc/.test(jBad.err) && jOne.jobs === 1 && jOne.browser === 1 && j16.browser <= j16.jobs,
        { jBad, jOne, j16 });
}

function sectionBaselineInput() {
    console.log('\n=== មែកធាងមុនកែ ៖ ផ្លូវខុសមិនអាចក្លាយជាការរត់ធម្មតា ===');
    const start = runall.indexOf('zoe_measure_root() '), end = runall.indexOf('runall_tree_hash() ');
    const stop = runall.indexOf('\nfor d in node_modules');
    let startup = runall.slice(0, stop);
    startup = startup.slice(0, start) + 'zoe_measure_root() { return 0; }\n' + startup.slice(end);
    const buildStart = startup.indexOf('zoe_build_audit() {'), buildEnd = startup.indexOf('if [ -z "$ZOE_MEASURE_ROOT" ]');
    startup = startup.slice(0, buildStart) + 'zoe_build_audit() { printf \'%s\\n\' "$1" >> "$FX_BUILD_LOG"; }\n' + startup.slice(buildEnd);
    const forward = '    exec bash "$MEASURE/tools/audit-tools/run-all.sh" ${BASE_MEASURE:+"$BASE_MEASURE"}';
    const extracted = start > 0 && end > start && stop > end && buildStart > 0 && buildEnd > buildStart && startup.includes(forward);
    ok('ស្រង់ច្រកចូល និងការបញ្ជូនមែកធាងពិតបាន ដោយជំនួសតែការបង្កើត artifact', extracted);
    if (!extracted) return;
    startup = startup.replace(forward, '    printf \'FORWARDED_BASE=%s\\n\' "$BASE_MEASURE"\n    exit 0');
    const dir = path.join(TMP, 'baseline-input'), repo = path.join(dir, 'repo'), caller = path.join(dir, 'caller');
    fs.mkdirSync(path.join(repo, 'tools/audit-tools'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'ZoeW', 'src'), { recursive: true });
    for (const name of ['vite', 'playwright-core']) fs.mkdirSync(path.join(repo, 'ZoeW', 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(repo, 'ZoeW', 'src', 'main.tsx'), '');
    fs.mkdirSync(path.join(caller, 'baseline with spaces'), { recursive: true });
    fs.mkdirSync(path.join(caller, '-'));
    fs.mkdirSync(path.join(dir, 'cdpath', 'baseline with spaces'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'baseline with spaces'));
    fs.mkdirSync(path.join(repo, 'repo-only'));
    fs.writeFileSync(path.join(caller, 'not-directory'), 'fixture');
    cp.spawnSync('git', ['init', '-q'], { cwd: repo });
    const script = path.join(repo, 'tools/audit-tools', 'run-all.sh');
    fs.writeFileSync(script, startup);
    let probeNo = 0;
    const probe = (args, extra) => {
        const log = path.join(dir, 'build-' + (++probeNo));
        const result = cp.spawnSync('bash', [script, ...args], {
            cwd: caller, encoding: 'utf8', timeout: 10000,
            env: harnessEnv(dir, { RUNALL_STATE: '', ZOE_MEASURE_ONLY: '0', ZOE_MEASURE_ROOT: '', FX_BUILD_LOG: log, ...extra })
        });
        const builds = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
        const forwarded = /^FORWARDED_BASE=(.*)$/m.exec(String(result.stdout || ''));
        return { code: result.status, builds, forwarded: forwarded && forwarded[1], out: String(result.stdout || '') + String(result.stderr || '') };
    };
    for (const [label, args] of [
        ['ផ្លូវមិនមាន', [path.join(caller, 'missing')]],
        ['ឯកសារជំនួសថត', [path.join(caller, 'not-directory')]],
        ['argument ទទេ', ['']],
        ['ផ្លូវទាក់ទងមានតែក្នុង repo', ['repo-only']]
    ]) {
        const result = probe(args);
        ok(label + ' ត្រូវបដិសេធ exit 2 មុន build ឬការបញ្ជូនបន្ត',
            result.code === 2 && result.builds.length === 0 && result.forwarded === null && /FAIL/.test(result.out), result);
    }
    const none = probe([]);
    ok('គ្មាន baseline នៅរត់មែកធាងបច្ចុប្បន្នម្តង ដោយគ្មានការបដិសេធខុស',
        none.code === 0 && none.builds.length === 1 && none.builds[0] === repo && none.forwarded === '', none);
    const existing = path.join(caller, 'baseline with spaces');
    for (const [label, arg] of [['ដាច់ខាត', existing], ['ទាក់ទងពីថតអ្នកហៅ', 'baseline with spaces']]) {
        const result = probe([arg]);
        ok('baseline ' + label + ' ដែលមានពិត ត្រូវបញ្ជូនថតត្រឹមត្រូវ ទោះ repo មានឈ្មោះដូចគ្នា',
            result.code === 0 && result.builds.length === 1 && result.builds[0] === repo && result.forwarded === existing, result);
    }
    const cdpath = probe(['baseline with spaces'], { CDPATH: path.join(dir, 'cdpath') });
    ok('CDPATH មិនអាចប្តូរ baseline ឬបញ្ចូល output របស់ cd ក្នុងផ្លូវ',
        cdpath.code === 0 && cdpath.forwarded === existing && cdpath.builds.length === 1, cdpath);
    const dash = probe(['-'], { OLDPWD: path.join(dir, 'cdpath') });
    ok('ថតឈ្មោះ - ត្រូវប្រើថតអ្នកហៅ មិនមែន OLDPWD',
        dash.code === 0 && dash.forwarded === path.join(caller, '-') && dash.builds.length === 1, dash);
}

// ═══ ៨. សោ root វាស់ ៖ build ទី ២ ខណៈ run-all កំពុងរត់ ➜ បដិសេធ (មិនលុប ZoeW/dist-audit ពីក្រោម checker) ═══
//    វាស់ `run-all.sh` ពិតលើ repo fixture (React ៖ `ZoeW/src/main.tsx` · គ្មានទិដ្ឋភាព build) ៖ សោកាន់ ➜ exit 2 + សារ · សោទំនេរ ➜ ឆ្លងច្រកទ្វារ
function sectionLock() {
    console.log('\n=== ៨. សោ root វាស់ (ការរត់ទី ២ ខណៈ run-all កំពុងរត់) ===');
    if (!fs.existsSync('/usr/bin/flock') && cp.spawnSync('sh', ['-c', 'command -v flock']).status !== 0) {
        ok('សោ root វាស់ ៖ គ្មាន flock លើម៉ាស៊ីននេះ ➜ run-all រំលងសោ (fail-open)', /command -v flock/.test(runall));
        return;
    }
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-runall-lock-'));
    try {
        fs.mkdirSync(path.join(repo, 'tools/audit-tools'), { recursive: true });
        fs.mkdirSync(path.join(repo, 'ZoeW', 'src'), { recursive: true });
        ['vite', 'playwright-core'].forEach((m) => fs.mkdirSync(path.join(repo, 'ZoeW', 'node_modules', m), { recursive: true }));
        fs.writeFileSync(path.join(repo, 'ZoeW', 'src', 'main.tsx'), '');
        fs.copyFileSync(RUNALL, path.join(repo, 'tools/audit-tools', 'run-all.sh'));
        cp.spawnSync('git', ['init', '-q'], { cwd: repo });
        const lock = path.join(repo, '.git', 'zoe-runall-measure.lock');
        const env = Object.assign({}, process.env, { ZOE_MEASURE_ONLY: '1' });
        Object.keys(env).forEach((k) => { if (/^(RUNALL_|ZOE_MEASURE_ROOT|ZOE_REPO_ROOT)/.test(k)) delete env[k]; });
        const holder = cp.spawn('bash', ['-c', 'exec 9>"$1"; flock 9; exec sleep 30', '_', lock], { stdio: 'ignore' });
        const until = Date.now() + 5000;
        while (Date.now() < until && cp.spawnSync('flock', ['-n', lock, 'true']).status === 0) cp.spawnSync('sleep', ['0.1']);
        const held = cp.spawnSync('bash', ['tools/audit-tools/run-all.sh'], { cwd: repo, env, encoding: 'utf8', timeout: 30000 });
        holder.kill('SIGKILL');
        const freeUntil = Date.now() + 5000;
        while (Date.now() < freeUntil && cp.spawnSync('flock', ['-n', lock, 'true']).status !== 0) cp.spawnSync('sleep', ['0.1']);
        const free = cp.spawnSync('bash', ['tools/audit-tools/run-all.sh'], { cwd: repo, env, encoding: 'utf8', timeout: 30000 });
        ok('សោកាន់ (run-all មួយទៀតកំពុងរត់) ➜ build ទី ២ បដិសេធ exit 2 មុនប៉ះ ZoeW/dist-audit',
            held.status === 2 && /កំពុងរត់លើ repo នេះរួចហើយ/.test(held.stdout || ''),
            JSON.stringify({ status: held.status, out: String(held.stdout || '').slice(0, 200) }));
        ok('ទិសផ្ទុយ ៖ សោទំនេរ ➜ ឆ្លងច្រកទ្វារទៅ build (មិនបដិសេធខុស)',
            !/កំពុងរត់លើ repo នេះរួចហើយ/.test(free.stdout || '') && /build វាស់ពីប្រភពពិត/.test(free.stdout || ''),
            JSON.stringify({ status: free.status, out: String(free.stdout || '').slice(0, 200) }));
    } finally {
        fs.rmSync(repo, { recursive: true, force: true });
    }
}

async function sectionProgress() {
    const dir = newCase([
        ['tools/audit-tools/fx-first.js', { ms: 700 }],
        ['tools/audit-tools/fx-early.js', { ms: 200 }],
        ['tools/audit-tools/fx-fail.js', { ms: 900, code: 1, out: ['  FAIL  ក្លែង'] }]
    ]);
    const body = 'RUNALL_HINTS="fx-first:1 fx-early:20 fx-fail:30"\n' +
        ['first', 'early', 'fail'].map(name => 'run "fx-' + name + '" node tools/audit-tools/fx-' + name + '.js').join('\n');
    const h = writeHarness(dir, body);
    const child = cp.spawn('bash', [h], { cwd: dir, env: harnessEnv(dir, { RUNALL_JOBS: '2' }), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', data => { out += data; });
    child.stderr.on('data', data => { out += data; });
    const done = new Promise(resolve => child.on('close', resolve));
    const until = Date.now() + 10000;
    while (Date.now() < until && !readLog(dir).some(event => event.kind === 'end' && event.name.endsWith('fx-early.js'))) {
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    await new Promise(resolve => setTimeout(resolve, 100));
    const early = out;
    ok('⛔ progress រាយ checker ដែលចប់ភ្លាម មុនលទ្ធផលលម្អិតដែលនៅរង់ចាំតាមលំដាប់',
        /▶ ចាប់ផ្តើម ៖ fx-early/.test(early) && /● ចប់ \[1\/3\] ៖ fx-early · PASS/.test(early)
        && !/^  fx-first\s+.*PASS/m.test(early), early);
    const status = await done;
    ok('progress រាយសាលក្រមពិត និងចំនួនពេញ ដោយរក្សាលទ្ធផលលម្អិតតាមលំដាប់',
        status === 1 && /● ចប់ \[3\/3\]/.test(out) && /● ចប់ [^\n]*fx-fail · FAIL/.test(out)
        && out.indexOf('  fx-first ') < out.indexOf('  fx-early ') && out.indexOf('  fx-early ') < out.indexOf('  fx-fail '), out);
    const silent = runHarness(dir, body, { RUNALL_JOBS: '2', RUNALL_PROGRESS: '0' });
    ok('RUNALL_PROGRESS=0 បិទតែ progress មិនលាក់ FAIL ឬលទ្ធផល checker',
        silent.rc === 1 && !/▶ ចាប់ផ្តើម|● ចប់/.test(silent.out) && /^  fx-first\s+.*PASS/m.test(silent.out)
        && /^  fx-fail\s+.*FAIL/m.test(silent.out), silent.out);
}

async function sectionOwnedRuntime() {
    const helper = require(path.join(ROOT, 'tools/audit-tools/owned-rtdb-command.js'));
    const make = options => {
        let time = 0, count = 0, engine, changed = false; const calls = [];
        const handle = kind => { let finish; const value = { child: { pid: ++count }, spawned: Promise.resolve(), done: false };
            value.exit = new Promise(resolve => { finish = resolve; }); value.ended = () => value.done;
            value.finish = code => { value.done = true; finish({ code, signal: null, outputPresent: true, failureLine: false, skipLine: false }); }; value.kind = kind; return value; };
        const adapter = { validateSource() {}, now: () => time, delay: async ms => { time += ms; }, verifyJar: () => ({ jar: '/fake/jar', sha256: 'a'.repeat(64) }),
            portFree: async () => { if (options.foreign) throw new Error('foreign port'); },
            launch: () => { calls.push('launch'); engine = handle('engine'); return engine; },
            identity: pid => ({ pid, start: changed ? 'changed' : 'owned', exe: '/java', args: ['java', ...helper.javaArguments('/fake/jar')] }),
            ownsListener: () => true, readyRead: async () => { if (options.change) changed = true; return true; },
            command: () => { calls.push('command'); const child = handle('command'); queueMicrotask(() => child.finish(options.fail ? 17 : 0)); return child; },
            signal: child => { calls.push('signal'); if (!options.unsettled) child.finish(0); },
            within: async promise => { if (options.unsettled) throw new Error('cleanup deadline'); return promise; } };
        return { adapter, calls };
    };
    const run = async options => { const fake = make(options); const dir = fs.mkdtempSync(path.join(TMP, 'owned-')); return { fake, dir,
        value: await helper.runOwnedCommand({ stateDir: dir, args: ['node', 'synthetic.js'], env: { RUNALL_STRICT: '1' } }, fake.adapter) }; };
    const ownedDir = newCase([[EMU + 'owned-a.js', { ownedProbe: true }], [EMU + 'owned-b.js', { ownedProbe: true }]]);
    const ownedBody = 'run a node ' + EMU + 'owned-a.js\nrun b node ' + EMU + 'owned-b.js';
    const owned = runHarness(ownedDir, ownedBody, { RUNALL_JOBS: '2' });
    let owners = []; try { owners = fs.readFileSync(path.join(ownedDir, 'fx.log.owners'), 'utf8').trim().split('\n').map(line => JSON.parse(line)); } catch (_) {}
    ok('actual runner tasks require two successive private owner scopes', owned.rc === 0 && owners.length === 2 && new Set(owners.map(row => row.owner)).size === 2, owned.out);
    const lost = runHarness(ownedDir, 'runall_prepare_command() { RUNALL_COMMAND=("$@"); }\n' + ownedBody, { RUNALL_JOBS: '2' });
    ok('lost-wrapper behavior mutant cannot run green without owned readiness', lost.rc !== 0 && /missing owned fixture/.test(lost.out), lost.out);
    const healthy = await run({});
    ok('owned readiness មុន command ម្តង ហើយ cleanup ពេញ', healthy.value.code === 0 && healthy.value.report.cleanup && healthy.fake.calls.join(',') === 'launch,command,signal');
    const foreign = await run({ foreign: true });
    ok('foreign port មិន launch/adopt/signal ឬ dispatch', foreign.value.code !== 0 && foreign.fake.calls.length === 0);
    const changed = await run({ change: true });
    ok('foreign PID/start-time mutant មិន signal និងមិនអាច PASS', changed.value.code !== 0 && changed.value.report.cleanup === false && !changed.fake.calls.includes('signal'));
    const next = make({});
    const blocked = await helper.runOwnedCommand({ stateDir: changed.dir, args: ['node', 'synthetic.js'], env: { RUNALL_STRICT: '1' } }, next.adapter);
    ok('cleanup unknown blocks task បន្ទាប់ មិនដាក់ engine ទីពីរ', blocked.code !== 0 && next.calls.length === 0);
    const failed = await run({ fail: true });
    ok('original FAIL17 នៅ FAIL17 ទោះ owned cleanup ជោគជ័យ', failed.value.code === 17 && failed.value.report.cleanup === true && failed.value.report.childResult.code === 17);
}

(async () => {
    await sectionOwnedRuntime();
    await sectionProgress();
    await sectionFive();
    await sectionSix();
    sectionBaselineInput();
    sectionLock();
    console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')' : '✅ ជោគជ័យ ' + pass));
    process.exitCode = fail ? 1 : 0;
})().catch((error) => {
    console.log('  FAIL  runall-runner-test គាំង ➜ ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
});
