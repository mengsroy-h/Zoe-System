// ថ្នាក់៖ **«សំណុំបៃតង» មិនមែនភស្តុតាងទេ — ត្រូវបញ្ជាក់ថាវា *អាចក្រហម* បាន។**
//
// 🔴 សំណួររបស់ម្ចាស់គម្រោង (2026-09-03) ៖ *«ពេលកែហើយ ឃើញថាបៃតងទាំងអស់ តែពេល
// ខ្ញុំឲ្យពិនិត្យ checker ទៅជា checker ងងឹតវិញ»* — គាត់ត្រូវ។ checker បៃតង
// មានន័យ **២ យ៉ាងខុសគ្នាឆ្ងាយ** ៖ (ក) វាបានវាស់ ហើយត្រូវ · (ខ) វាមិនបានវាស់
// អ្វីសោះ។ **ពណ៌បៃតងមិនបែងចែកវាទេ។**
//
// ⛔ ការវាស់ (2026-09-03) ៖ mutation «ដកផ្លូវដកវិញនៃ ledger ចេញ» ➜ ក្នុងចំណោម
// checker **១៦** ដែលប៉ះ ledger មានតែ **៥** ដែលក្រហម · **១១ នៅបៃតង**។
// ការងងឹតនោះមិនមែនកំហុសរបស់ ១១ នោះទេ (សេណារីយ៉ូរបស់ពួកវាមិនធ្វើឲ្យការសរសេរ
// ធ្លាក់) — តែវាមានន័យថា **ថ្នាក់លុយនេះពឹងលើអ្នកយាមតិចជាងអ្វីដែលគេស្មាន**។
//
// ឧបករណ៍នេះចាក់សោការពិតនោះ ៖ សម្រាប់ **mutation លុយនីមួយៗ** ត្រូវមាន
// **អ្នកយាមយ៉ាងតិច ១** ដែលក្រហម។ បើថ្ងៃណាការ refactor ធ្វើឲ្យអ្នកយាមចុងក្រោយ
// ងងឹត នោះឧបករណ៍នេះធ្លាក់ **មុន** កំហុសលុយបន្ទាប់ ship។
//
// ⛔ អ្នកយាមដែលជ្រើស ត្រូវ **លឿន** (គ្មាន browser) ដើម្បីឲ្យវារត់រាល់ជុំបាន ៖
//   · `emu/ledger-revert-emu-test.js` — RTDB ពិត · rules ពិត (SKIP ពេលគ្មាន emulator)
//   · `price-edit-abort-test.js`      — `vm` លើកូដ ship ពិត
const fs = require('fs');
const os = require('os');
const path = require('path');
const { at } = require('./source-locator.js');
const { execFile } = require('child_process');
const { observeChildProc } = require('./child-proc-diagnostic.cjs');

const ROOT = process.env.MONEYGUARD_APP_DIR ? path.resolve(process.env.MONEYGUARD_APP_DIR) : path.join(__dirname, '../..');
const APP = path.join(ROOT, 'ZoeW', 'app.js');
let pass = 0, fail = 0;
process.exitCode = 1;
const ok = (c, label, detail) => {
    if (c) { pass++; console.log('  ok    ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (detail !== undefined ? '\n        ' + detail : '')); }
};

if (!fs.existsSync(APP)) { console.log('  FAIL  រកមិនឃើញ ' + APP); process.exit(1); }
const SRC = fs.readFileSync(APP, 'utf8');

// អ្នកយាម ៖ [ឈ្មោះឯកសារ, env override, តើវា SKIP បានទេ]
// `needs` ៖ dependency ខាងក្រៅដែលអ្នកយាមនោះទាមទារ។ ពេលវាបាត់ (ឧ.
// `run-all.sh` ដែលរត់គ្មាន emulator) នោះ mutation ដែល **មានតែវាទេដែលឃើញ**
// ត្រូវរាយជា `--` ព្រមទាំងមូលហេតុ — មិនមែនជាការធ្លាក់ដែលច្រឡំអ្នកអានទេ។
// ⛔ តែក្នុង CI ដែលមាន emulator ត្រូវដាក់ `MONEYGUARD_STRICT=1` ➜ `--`
// នោះក្លាយជាការធ្លាក់ (ថ្នាក់ «SKIP ធំពេក» — មេរៀន 2.25.8 §៣ង)។
const STRICT = process.env.MONEYGUARD_STRICT === '1';
const GUARDS = [
    { file: 'emu/ledger-revert-emu-test.js', env: 'LEDGEREMU_APP_DIR', needs: 'RTDB emulator' },
    { file: 'price-edit-abort-test.js', env: 'PRICEABORT_APP_DIR', needs: null },
    { file: 'revenue-rules-clamp-test.js', env: 'REVCLAMP_APP_DIR', needs: null },
    { file: 'ledger-failed-apply-revert-test.js', env: 'LEDGERFAIL_APP_DIR', needs: null },
    { file: 'pickup-barcode-identity-test.js', env: 'PICKUPID_APP_DIR', needs: null },
    { file: 'pickup-ledger-test.js', env: 'PICKUP_APP_DIR', needs: null },
    { file: 'tx-outcome-test.js', env: 'TXOUTCOME_APP_DIR', needs: null },
    { file: 'cleanup-interrupt-atomicity-test.js', env: 'CLEANUPATOMIC_APP_DIR', needs: null }
];

// mutation នៃ **តក្កវិជ្ជាលុយ** — នីមួយៗជាថ្នាក់កំហុសពិតដែលធ្លាប់កើត ឬអាចកើត
const MUTATIONS = [
    {
        // 📌 **ធ្លាប់ជា equivalent mutant — លែងមែនទៀតហើយ (2026-09-03ខ).**
        // ការវិភាគចាស់ ៖ ការត្រឡប់ delta ដែល *ស្នើ* ធ្វើឲ្យ **សតិ** ខុស
        // បណ្តោះអាសន្ន តែ `onValue(dbRefDailyRevenue)` សរសេរជាន់វិញ ➜
        // អ្នកប្រើមិនឃើញភាពខុស។ ការវិភាគនោះពិត **រហូតដល់ថ្ងៃដែល
        // `revenue-rules-clamp-test` ចូលជាអ្នកយាម** — វាអះអាង «សតិ == server»
        // ដោយផ្ទាល់ ➜ mutation នេះក្លាយជា **ចាប់បាន**។
        // ⛔ មេរៀន ៖ «equivalent» ជាការវាស់នៃ *ថ្ងៃនោះ* មិនមែនលក្ខណៈអចិន្ត្រៃយ៍ទេ។
        // ការសរសេរវាជា **ព័ត៌មាន** (មិនមែន `ok(caught.length === 0)`) ជាមូលហេតុ
        // ដែលការដំឡើងនេះមិនធ្វើឲ្យ CI ធ្លាក់ក្លែងក្លាយ។
        name: 'ការដកវិញប្រើ delta ដែល *ស្នើ* ជំនួស delta ដែល *អនុវត្ត* (សតិតែម្យ៉ាង)',
        from: '        return ledgerAppliedDelta(before, bucket);',
        to: '        return { cod: Math.round(((parseFloat(codToAdd) || 0)) * 100) / 100, dod: Math.round(((parseFloat(dodToAdd) || 0)) * 100) / 100, count: (parseFloat(countToAdd) || 0) };'
    },
    {
        needs: 'RTDB emulator',
        name: 'ចំនួនដែលរាយថា server អនុវត្ត យកពីសតិ (សតិឃ្លាតពី server ➜ ខែ និងការកែតម្រូវគណនាខុស)',
        from: 'return ledgerAppliedDelta(serverBefore, serverAfter);',
        to: 'return applied;'
    },
    {
        needs: 'RTDB emulator',
        name: 'ការ clamp ត្រូវដកចេញ (rules នឹងបដិសេធការសរសេរ)',
        from: '        if (codDollar < 0) codDollar = 0;\n        if (dodDollar < 0) dodDollar = 0;\n        if (totalCount < 0) totalCount = 0;\n        return { codDollar, dodDollar, totalCount };',
        to: '        return { codDollar, dodDollar, totalCount };'
    },
    {
        // ⛔ ថ្នាក់ ៖ ការបើក «យក» ក្លាយជា no-op ➜ លេខឡើងហើយមិនចេះចុះ។
        name: 'ស្ថិតិយក ៖ ការបើកមិនដកកូនសោ barcode ចេញពីសំណុំ',
        from: '            } else delete set[mark.key];',
        to: '            }'
    },
    {
        // ⛔ ថ្នាក់ ៖ កញ្ចក់ `pickedUpPhones` លែងដេរីវេពីសំណុំ ➜ អថេរ
        // `sum(pickedUpPhones) === packagesPickedUp` បែក។
        name: 'ស្ថិតិយក ៖ ការរាប់អតិថិជនលែងដេរីវេពីសំណុំ barcode',
        from: '            phones.set(phone, (phones.get(phone) || 0) + 1);',
        to: '            phones.set(phone, 1);'
    },
    {
        // 🔴 ថ្នាក់ដដែលនឹង 2.26.0–2.26.2 តាមទ្វារថ្មី ៖ transaction សរសេរ
        // ចេញពី **ទិដ្ឋភាពក្នុងសតិ** ជំនួសតម្លៃដែល server ផ្តល់ ➜ ទិដ្ឋភាព
        // ចាស់របស់ឧបករណ៍មួយ សរសេរជាន់ការពិតរបស់ server។
        name: 'ស្ថិតិយក ៖ transaction សរសេរចេញពីសតិ ជំនួសតម្លៃ server',
        from: '                const set = pickupSetFromRecord(current);',
        to: '                const set = pickupSetFromRecord(dailyPickupData[scanDateStr] || null);'
    },
    {
        // ⛔ ថ្នាក់ ៖ ការដកវិញលែងស្តារ **ស្ថានភាពដើម** ➜ ការដកវិញក្លាយជា no-op។
        name: 'ស្ថិតិយក ៖ ការដកវិញមិនស្តារស្ថានភាពដើម',
        from: '            const marks = pickupTruthMarks(scanDate, keys, views.history, views.trash);',
        to: '            const marks = pickupTruthMarks(scanDate, keys, views.history, views.trash).map((mark) => ({ ...mark, ...(applied.marks || []).find((own) => own.key === mark.key) }));'
    },
    {
        name: 'transaction ដែលបដិសេធ `disconnect` ចាត់ទុកជា «មិនបានអនុវត្ត» (wrapper បិទ ➜ ដកលុយ ២ ដង)',
        from: "        if (!transactionOutcomeUnknown(error) || !ran || sent === undefined) throw error;",
        to: "        throw error;"
    },
    {
        // ⛔ ការសម្អាតគ្រប់ផ្លូវ (ទាំងមូល · ពាក់កណ្តាល · ធម្មតា · `applied`) សម្រេចម្ចាស់តាម slot create-if-absent ➜ slot ដែលសរសេរជាន់ = មិនពិនិត្យ
        name: 'ការសម្អាតក្រោយ `disconnect` មិនពិនិត្យថាឧបករណ៍ផ្សេងដកលុយរួច (slot ធុងសំរាមសរសេរជាន់)',
        from: '!trashGenerationOwnerCurrent(owner) || current ? undefined : trashItem);',
        to: '!trashGenerationOwnerCurrent(owner) ? undefined : trashItem);'
    },
    {
        name: 'អ្នកស្តារ journal បញ្ចប់ការសម្អាតដែល *នៅរស់* ក្នុង tab ដដែល (ដកលុយ ២ ដង)',
        from: '        const live = cleanupJournalLive.get(trashId);',
        to: '        const live = null;'
    },
    {
        name: 'registry ៖ កូនសោណាក៏រាប់ជារបស់ការស្កេននេះ (ម្ចាស់មិនប្រៀប ➜ barcode ស្ទួន ➜ COD បូក ២ ដង)',
        from: '            && Object.keys(expected).every(key => value[key] === expected[key]);',
        to: '            && true;'
    },
    {
        name: 'ledger ថ្ងៃលែងផ្ទុក token `op` (wrapper ច្រឡំការសរសេរតម្លៃដូចគ្នារបស់ឧបករណ៍ផ្សេង ➜ ការដកបាត់)',
        from: '        return ledgerTagged(ledgerManualNoted(serverBefore, serverAfter, op, manualAt), op, ring);',
        to: '        return ledgerManualNoted(serverBefore, serverAfter, op, manualAt);'
    },
    {
        name: 'ledger ៖ token របស់យើងក្នុង ring លែងជាភស្តុតាង «applied» (MONEY-4 ៖ ឧបករណ៍ផ្សេងសរសេរចន្លោះ commit និងការអាន ➜ ដកពីរដង)',
        from: "    if (server.op === op || has(op)) return 'applied';",
        to: ''
    },
    {
        name: 'wrapper មិនសួរភស្តុតាង ring របស់ ledger (MONEY-4 ៖ unknown ដែលអានបាន ➜ ដកពីរដង)',
        from: '            witnessed = typeof witness === \'function\' ? witness(server, priorValue) : null;',
        to: '            witnessed = null;'
    },
    {
        name: 'ការដកមានសោ ៖ token ការដកក្នុង ring លែងជាភស្តុតាង «រួចហើយ» (KC-15 ៖ ការស្តារដកខែលើកទី ២)',
        from: "        if (ledgerTokenSeen(record, ledgerEventToken(trashId, at, 'd'))) return { state: 'already' };",
        to: ''
    },
    {
        name: 'ការដកមានសោ ៖ សោ `ded/<trashId>` ក្នុង ledger ថ្ងៃលែងជាភស្តុតាង (token ត្រូវរុញចេញ ➜ «unverified» មិន flip)',
        from: "        if (entry && entry.at === at) return { state: entry.back ? 'restored' : 'already', entry };",
        to: ''
    },
    {
        name: 'ការដកមានសោ ៖ ការរត់ម្តងទៀតមិនទាមទារ token មុនការដក (គ្មានភស្តុតាង ➜ ដកលើកទី ២)',
        from: "        if (prior && !ledgerPriorSeen(record, prior) && !(prior.length && !(entry && entry.at > Number(at)) && ledgerReceiptsStand(record))) return { state: 'unknown' };",
        to: ''
    },
    {
        name: 'ការដកមានសោ ៖ ring មិនទាន់ពេញ ក៏រាប់ថា token មុនការដកត្រូវរុញចេញហើយ (A967 ៖ ដកលើកទី ២)',
        from: '        if (tokens.length < LEDGER_OP_RING_MAX) return false;',
        to: ''
    },
    {
        name: 'ការដកមានសោ ៖ token មានសោដែលគ្មានបង្កាន់ដៃក្នុង `ded` លែងរារាំងការដកម្តងទៀត (A967)',
        from: '!/^op_kd[0-9a-z]{14}$/.test(token) || receipts.includes(token))',
        to: 'true)'
    },
    {
        name: 'ការដកមានសោ ៖ ring ពេញដោយការស្កេនថ្មី ➜ ការដកដែលដាច់កណ្តាលមិនដែលត្រូវបញ្ចប់ (A967 ៖ លុយលើសជារៀងរហូត)',
        from: ' && !(prior.length && !(entry && entry.at > Number(at)) && ledgerReceiptsStand(record))',
        to: ''
    },
    {
        name: 'ការសរសេរ ledger ធ្លាក់ តែសតិមិនដកវិញ (អេក្រង់បង្ហាញលុយដែល server គ្មាន)',
        from: 'recordRef.codDollar = roundMoney(ledgerNumber(recordRef.codDollar) - applied.cod);',
        to: 'recordRef.codDollar = ledgerNumber(recordRef.codDollar);'
    }
];

// ⛔ `--part=k/n` ៖ mutation ទី i ជារបស់ផ្នែក (i mod n) + 1 ➜ ផ្នែកទាំង n រួមគ្នា = mutation ទាំងអស់ (តាមរចនាសម្ព័ន្ធ) ·
//    អ្នកយាមលើ tree ស្អាតរត់គ្រប់ផ្នែក (លក្ខខណ្ឌចាំបាច់)។ មូលហេតុ ៖ runner GitHub (CPU ២ + lane browser ស្របគ្នា) ចំណាយ > ៣០០ វិ.
//    លើការរត់ពេញ (run 480 ផ្នែក ២/៤ ៖ «ព្យួរ — លើសពិដាន 300s») ⛔ មិនមែនបង្កើន CHECKER_TIMEOUT
const PART = (() => {
    const arg = process.argv.slice(2).find((a) => a.startsWith('--part'));
    if (!arg) return { k: 1, n: 1 };
    const m = /^--part=(\d+)\/(\d+)$/.exec(arg);
    if (!m || +m[2] < 1 || +m[2] > MUTATIONS.length || +m[1] < 1 || +m[1] > +m[2]) return null;
    return { k: +m[1], n: +m[2] };
})();
const MINE = PART ? MUTATIONS.filter((_, i) => i % PART.n === PART.k - 1) : [];

function buildMutant(mutation) {
    if (SRC.split(mutation.from).length !== 2) return null;
    const views = JSON.parse(fs.readFileSync(path.join(ROOT, 'ZoeW', 'audit-module-views.json'), 'utf8'));
    const owners = Object.keys(views).filter((name) => views[name].includes(mutation.from));
    if (owners.length !== 1 || !Object.values(views).every((view) => SRC.includes(view))) return null;
    views[owners[0]] = views[owners[0]].replace(mutation.from, mutation.to);
    const source = SRC.replace(mutation.from, mutation.to);
    if (!Object.values(views).every((view) => source.includes(view))) return null;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-moneyguard-'));
    fs.mkdirSync(path.join(dir, 'ZoeW'), { recursive: true });
    // ទិដ្ឋភាពម៉ូឌុល និង app.js ត្រូវផ្ទុក mutation ដូចគ្នា មិនមែនទិដ្ឋភាពចាស់ ឬអវត្តមាន។
    fs.writeFileSync(path.join(dir, 'ZoeW', 'app.js'), source);
    fs.writeFileSync(path.join(dir, 'ZoeW', 'audit-module-views.json'), JSON.stringify(views));
    const rules = path.join(ROOT, 'firebase-database.rules.json');
    if (fs.existsSync(rules)) fs.copyFileSync(rules, path.join(dir, 'firebase-database.rules.json'));
    return dir;
}

function guardVerdict(result) {
    const output = result.out || '';
    if (result.interrupted || /^\s*SKIP/m.test(output)) return 'invalid';
    if (/\b(?:ReferenceError|SyntaxError|TypeError|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND|ENOENT|EACCES|EADDRINUSE)\b|missing or mismatched actual module|តេស្តគាំង|checker បោះកំហុស|checker គាំង|រកមិនឃើញ [^\n]*\.js|មិនអាចវាស់ tree|អាន [^\n]*rules[^\n]*មិនបាន/.test(output)) return 'invalid';
    const lines = output.split('\n');
    const passed = lines.filter((line) => /^\s+(?:ok|✅)\s/.test(line)).length;
    const failed = lines.filter((line) => /^\s+(?:FAIL|❌)\s/.test(line)).length;
    const summaries = lines.filter((line) => /^[✅❌] /.test(line));
    if (!passed && !failed || summaries.length !== 1) return 'invalid';
    const summary = summaries[0];
    const counted = /(\d+) ok, (\d+) FAIL/.exec(summary);
    const success = /ok (\d+)|ជោគជ័យ (\d+)/.exec(summary);
    const failure = /^❌ ធ្លាក់ (\d+)/.exec(summary);
    const expectedPass = counted ? Number(counted[1]) : success ? Number(success[1] || success[2]) : -1;
    const expectedFail = counted ? Number(counted[2]) : failure ? Number(failure[1]) : 0;
    if (expectedPass !== passed || expectedFail !== failed) return 'invalid';
    if (result.code === 0 && summary.startsWith('✅') && passed > 0 && failed === 0) return 'pass';
    if (result.code === 1 && summary.startsWith('❌') && failed > 0) return 'caught';
    return 'invalid';
}

// Diagnostic មិនចាប់ signal និងមិនសម្រេច verdict; ពេលរង់ចាំត្រូវបានគ្រប់គ្រងដោយ execFile ដដែល។
function observeGuardChild(child, metadata) {
    const noop = () => {};
    let timer;
    try {
        const checker = GUARDS.some((guard) => guard.file === metadata?.checker) ? metadata.checker : null;
        const mutation = checker && Number.isInteger(metadata.mutation) && metadata.mutation >= 0 && metadata.mutation <= MUTATIONS.length ? metadata.mutation : null;
        const control = !checker && Number.isInteger(metadata?.control) && metadata.control >= 1 && metadata.control <= 8 ? metadata.control : null;
        if ((!checker || mutation === null) && control === null) return noop;
        const t0 = Date.now(), elapsed = () => Date.now() - t0;
        let ended = false, finished = false;
        const lifecycle = { pid: Number.isSafeInteger(child.pid) ? child.pid : null, spawnMs: null, exitMs: null,
            closeMs: null, finishMs: null, exitCode: null, exitSignal: null, killed: false, error: false, proc: null };
        let sample = () => ({ status: 'unavailable' });
        try { sample = observeChildProc(child.pid, () => !ended); } catch (_) {}
        const emit = (event) => {
            try { console.log('ZOE_MONEYGUARD_CHILD_DIAGNOSTIC ' + JSON.stringify({ event, checker, mutation, control, budgetMs: 240000, elapsedMs: elapsed(), lifecycle })); } catch (_) {}
        };
        emit('start');
        child.once('spawn', () => { if (!finished) { lifecycle.spawnMs = elapsed(); emit('spawn'); } });
        child.once('error', () => { ended = true; lifecycle.error = true; clearTimeout(timer); emit('error'); });
        child.once('exit', (code, signal) => {
            ended = true;
            lifecycle.exitMs = elapsed(); lifecycle.exitCode = Number.isInteger(code) ? code : null;
            lifecycle.exitSignal = signal === null ? null : ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGHUP', 'SIGABRT', 'SIGSEGV', 'SIGBUS', 'SIGPIPE'].includes(signal) ? signal : 'other';
            clearTimeout(timer); emit('exit');
        });
        child.once('close', () => { ended = true; lifecycle.closeMs = elapsed(); clearTimeout(timer); emit('close'); });
        // មួយ snapshot ប៉ុណ្ណោះមុនពិដានដើម; unref មិនរក្សាកូន ឬឪពុកឱ្យនៅរស់។
        timer = setTimeout(() => {
            if (ended || finished) return;
            try { lifecycle.proc = sample(); } catch (_) { lifecycle.proc = { status: 'unavailable' }; }
            emit('slow');
        }, 120000);
        timer.unref();
        return (error) => {
            finished = true; clearTimeout(timer);
            lifecycle.finishMs = elapsed(); lifecycle.killed = !!error?.killed;
            emit('result');
        };
    } catch (_) { clearTimeout(timer); return noop; }
}

function runNode(args, env, metadata) {
    return new Promise((resolve) => {
        let diagnostic = () => {};
        const child = execFile(process.execPath, args,
            { env, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 },
            (err, stdout, stderr) => {
                diagnostic(err);
                if (!err) { resolve({ code: 0, out: stdout || '' }); return; }
                resolve({ code: typeof err.code === 'number' ? err.code : 1, interrupted: !!err.killed || !!err.signal || typeof err.code !== 'number', out: (stdout || '') + (stderr || '') });
            });
        diagnostic = observeGuardChild(child, metadata);
    });
}

function runGuard(guard, appDir, mutation = 0) {
    const env = Object.assign({}, process.env, { [guard.env]: appDir });
    if (process.env.MONEYGUARD_NO_EMU === '1') env.LEDGEREMU_PORT = '9099';
    return runNode([path.join(__dirname, guard.file)], env, { checker: guard.file, mutation });
}

async function verifyGuardVerdicts() {
    const cases = [
        ['dependency បាត់ មិនមែន mutation', "require('node:zoe-guardian-missing-negative-control')", 'invalid'],
        ['syntax ខូច មិនមែន mutation', 'function {', 'invalid'],
        ['ចំនួនសង្ខេបមិនស្មើ assertion មិនមែន PASS', "console.log('  ok    positive control\\n✅ ជោគជ័យ 2')", 'invalid'],
        ['exit បៃតងគ្មានការវាស់ មិនមែន PASS', '', 'invalid'],
        ['assertion ក្រហមមានសេចក្តីសង្ខេប ជា mutation', "console.log('  FAIL  negative control\\n❌ ធ្លាក់ 1 / ok 0'); process.exitCode = 1", 'caught'],
        ['assertion សញ្ញាមានសេចក្តីសង្ខេប ជា mutation', "console.log('  ❌ negative control\\n❌ ធ្លាក់ 1 / ok 0'); process.exitCode = 1", 'caught'],
        ['assertion បៃតងមានសេចក្តីសង្ខេប ជា PASS', "console.log('  ok    positive control\\n✅ ជោគជ័យ 1')", 'pass'],
        ['startup error ទោះមានសេចក្តីសង្ខេបក៏មិនមែន mutation', "console.log('  FAIL  ReferenceError: missing\\n❌ ធ្លាក់ 1 / ok 0'); process.exitCode = 1", 'invalid']
    ];
    for (const [index, [label, code, expected]] of cases.entries()) {
        const result = await runNode(['-e', code], process.env, { control: index + 1 });
        ok(guardVerdict(result) === expected, '⛔ verdict control ៖ ' + label, result.out);
    }
}

// ⛔ អ្នកយាមរត់ **ស្របគ្នា** (`MONEYGUARD_JOBS` · លំនាំដើម ≤ ៤) ៖ ៨ អ្នកយាម × (១ + mutation)
// ការរត់ជាលំដាប់លើសពិដាន ៣០០ វិ. របស់ `run-all.sh` ➜ «ព្យួរ» ក្លែងក្លាយ។ អ្នកយាមនីមួយៗ
// ឯករាជ្យ (emu namespace តាម pid · គ្មាន port ថេរ) ➜ លំដាប់លទ្ធផលនៅតាម mutation ដដែល។
const JOBS = Math.max(1, Math.min(8, parseInt(process.env.MONEYGUARD_JOBS || '', 10) || Math.min(4, os.cpus().length || 1)));
function runPool(tasks) {
    const results = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
        while (next < tasks.length) {
            const i = next++;
            results[i] = await tasks[i]();
        }
    };
    const workers = [];
    for (let i = 0; i < Math.min(JOBS, tasks.length); i++) workers.push(worker());
    return Promise.all(workers).then(() => results);
}

function finish() {
    console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail + ' (ok ' + pass + ')' : '✅ គ្មានបញ្ហា — ok ' + pass));
    process.exit(fail ? 1 : 0);
}

(async () => {
// ⛔ ក្នុងការរត់ជាកូន (ពុល) របស់ `exit-code-integrity` ការអះអាងទាំងអស់ធ្លាក់រួចហើយ ➜ អ្វីដែលត្រូវវាស់មានតែផ្លូវ
// «ធ្លាក់ ➜ exit ≠ 0» ដែល `finish()` ជាអ្នកកាន់។ ការរត់អ្នកយាម × mutation ពេញ (~១៥០ វិ.) មិនអាចចប់ក្នុងថវិកា ៦០ វិ.
// របស់កូន ➜ ជំនាន់មុនរបស់ `exit-code-integrity` រាប់ការផុតម៉ោងនោះជា «ត្រឹមត្រូវ» ហើយវាជាផ្នែកធំជាងគេនៃការរត់ ២៨០–៣៦៧ វិ.
// ⛔ របៀបនេះ **មិនដែលបៃតង** (ok(false)) ➜ បើ `EXITCODE_CHILD` លេចចូលការរត់ធម្មតា វាក្រហម មិនមែនរំលងដោយស្ងាត់។
if (process.env.EXITCODE_CHILD) {
    ok(false, '⛔ EXITCODE_CHILD ៖ រំលងអ្នកយាម និង mutation (វាស់តែផ្លូវ exit) — របៀបនេះមិនដែលបៃតង');
    finish();
}
if (!PART) {
    ok(false, '⛔ --part ត្រូវជា k/n (1 ≤ k ≤ n ≤ ' + MUTATIONS.length + ')', process.argv.slice(2).join(' '));
    finish();
}
await verifyGuardVerdicts();
if (PART.n > 1) {
    console.log('  ផ្នែក ' + PART.k + '/' + PART.n + ' ៖ mutation ' + MINE.length + ' ក្នុង ' + MUTATIONS.length);
    let runall = '';
    try { runall = fs.readFileSync(path.join(__dirname, 'run-all.sh'), 'utf8').replace(/^\s*#.*$/gm, ''); } catch (e) {}
    const listed = [];
    for (let k = 1; k <= PART.n; k++) {
        if (new RegExp('node\\s+tools/audit-tools/money-guardian-test\\.js\\s+--part=' + k + '/' + PART.n + '(?=\\s|$)', 'm').test(runall)) listed.push(k);
    }
    ok(listed.length === PART.n, '⛔ run-all.sh រត់ផ្នែកទាំង ' + PART.n + ' (ផ្នែកដែលបាត់ = mutation ដែលគ្មាននរណាវាស់)', 'ឃើញ ' + listed.join(','));
}
// ⛔ ជាន់ចាំបាច់ ៖ អ្នកយាមត្រូវ **បៃតងលើ tree ស្អាត** បើមិនដូច្នេះ «ក្រហម
// លើ mutant» គ្មានន័យទេ (វាក្រហមជានិច្ច)។
const alive = [];
const absent = new Set();
const cleanRuns = await runPool(GUARDS.map((g) => () => runGuard(g, ROOT)));
GUARDS.forEach((g, i) => {
    const r = cleanRuns[i];
    if (/^SKIP/m.test(r.out)) {
        if (g.needs) absent.add(g.needs);
        if (STRICT) { ok(false, '⛔ STRICT ៖ អ្នកយាម ' + g.file + ' SKIP (ត្រូវការ ' + (g.needs || 'dependency') + ')'); }
        else { console.log('  SKIP  ' + g.file + ' (ត្រូវការ ' + (g.needs || 'dependency') + ') ➜ មិនរាប់ជាអ្នកយាម'); }
        return;
    }
    const detail = r.out.split('\n').filter((line) => /\bFAIL\b|❌|Error:/.test(line)).slice(0, 12)
        .concat(r.out.split('\n').slice(-3)).join('\n');
    ok(guardVerdict(r) === 'pass', 'អ្នកយាម ' + g.file + ' បៃតងលើ tree ស្អាត', detail);
    if (guardVerdict(r) === 'pass') alive.push(g);
});
ok(alive.length > 0, '⛔ ជាន់អប្បបរមា៖ មានអ្នកយាមយ៉ាងតិច ១ ដែលរត់បាន', 'alive=' + alive.length);
if (STRICT) ok(absent.size === 0, '⛔ STRICT ៖ អ្នកយាមទាំងអស់ត្រូវរត់បាន (គ្មាន SKIP)', Array.from(absent).join(', '));

const mutants = MINE.map((m) => ({ m, dir: buildMutant(m) }));
const tasks = [];
mutants.forEach((entry, mi) => {
    if (!entry.dir) return;
    alive.forEach((g) => tasks.push({ mi, g, run: () => runGuard(g, entry.dir, MUTATIONS.indexOf(entry.m) + 1) }));
});
const verdicts = await runPool(tasks.map((t) => t.run));
const caughtBy = mutants.map(() => []);
tasks.forEach((t, i) => {
    const verdict = guardVerdict(verdicts[i]);
    if (verdict === 'invalid') {
        ok(false, '⛔ អ្នកយាមមិនបានវាស់ចប់ មិនមែនចាប់ mutation បាន៖ ' + t.g.file + ' · ' + mutants[t.mi].m.name,
            verdicts[i].out.split('\n').slice(-12).join('\n'));
    } else if (verdict === 'caught') caughtBy[t.mi].push(t.g.file);
});

let applicable = 0;
mutants.forEach(({ m, dir }, mi) => {
    if (!dir) {
        ok(false, '⛔ mutation មិនអាចចាក់បាន (កូដប្រែរូបរាង?): ' + m.name,
            'ខ្សែអក្សរយុថ្កាលែងមានក្នុង ZoeW/src/** ➜ ការវាស់នេះមិនបានវាស់អ្វីទេ');
        return;
    }
    applicable++;
    const caught = caughtBy[mi];
    if (m.equivalent) {
        // ⛔⛔ **កុំអះអាងថាវានៅតែចាប់មិនបាន។** ការសរសេរ `ok(caught.length === 0)`
        // នឹងធ្វើឲ្យតេស្ត **ធ្លាក់ពេលនរណាម្នាក់ធ្វើឲ្យអ្នកយាមខ្លាំងជាងមុន** —
        // នោះជា **ការអះអាងដែលចាក់សោកំហុស** មិនមែនការការពារ (មេរៀន 2.20.6 ៖
        // «តើការអះអាងនេះការពារអ្វី ឬចាក់សោអ្វី?»)។ ត្រង់នេះជាកំណត់ត្រា
        // **ព័ត៌មាន** ៖ វាបានវាស់រួច ហើយលទ្ធផលបច្ចុប្បន្នត្រូវរាយឲ្យឃើញ។
        console.log('  --    equivalent (វាស់រួច — មិនទាមទារអ្នកយាម): ' + m.name);
        console.log('        ស្ថានភាពបច្ចុប្បន្ន: ' + (caught.length
            ? 'ក្លាយជាចាប់បានហើយដោយ ' + caught.join(', ') + ' ➜ ការវិភាគ equivalent លែងពិត (ជាដំណឹងល្អ)'
            : 'នៅតែចាប់មិនបាន — ស៊ីនឹងការវិភាគ (សតិខុសបណ្តោះអាសន្ន តែ listener សរសេរជាន់វិញ)'));
    } else if (caught.length === 0 && m.needs && absent.has(m.needs)) {
        // ⛔ គ្មានអ្នកយាមក្រហម **ព្រោះអ្នកយាមរបស់វាមិនបានរត់** — មិនមែនព្រោះ
        // កូដខូចទេ។ ការរាយវាជាការធ្លាក់ ជា «ការធ្លាក់ក្លែងក្លាយ» ដែលបញ្ជូន
        // ជុំក្រោយទៅដេញតាមខ្យល់ (មេរៀន 2026-08-29)។
        console.log('  SKIP  mutation មិនបានវាស់ (ត្រូវការ ' + m.needs + '): ' + m.name);
    } else {
        ok(caught.length > 0, 'mutation ត្រូវចាប់បាន: ' + m.name,
            '🔴 គ្មានអ្នកយាមណាក្រហម ➜ ថ្នាក់លុយនេះលែងមានអ្នកយាម');
        if (caught.length) console.log('        ចាប់បានដោយ: ' + caught.join(', '));
    }
    fs.rmSync(dir, { recursive: true, force: true });
});
ok(MINE.length > 0 && applicable === MINE.length, '⛔ ជាន់អប្បបរមា៖ mutation ទាំង ' + MINE.length + ' (ផ្នែក ' + PART.k + '/' + PART.n + ') ចាក់បានពិត', 'ចាក់បាន ' + applicable);

// ⛔ រាល់កំហុសក្នុងផ្លូវលុយ ត្រូវ **ជូនដំណឹងបាន** ៖ Sentry alert rule ស្វែងរក
// បានតែលើ **tag** ➜ `ZoeErrors.capture()` ក្នុង function លុយត្រូវបញ្ជូន
// `zone: 'money'`។ បើគ្មានវា កំហុសលុយដេកក្នុង dashboard ដោយគ្មាននរណាដឹង —
// ដែលស្មើនឹងគ្មានការរាយការណ៍សោះសម្រាប់ប្រព័ន្ធដែលមានអ្នកប្រើតែម្នាក់។
if (PART.k === 1) {
    let acorn = null;
    try { acorn = require('acorn'); } catch (e) {}
    if (!acorn) {
        ok(false, '⛔ ការត្រួតពិនិត្យ zone ត្រូវការ acorn — វាស់មិនបាន ≠ ត្រឹមត្រូវ', 'npm i acorn');
    } else {
        const MONEY_FNS = new Set(['armLateCommit', 'claimAndCleanupItem', 'noteCleanupSessionSwitch', 'returnUnsavedCleanup', 'settleCleanupMoney', 'commitDailyRevenueDelta',
            'commitMonthlyRevenueDelta', 'alignMonthlyLedgerToDaily', 'executeRestoreItem', 'showRestoreResult',
            'restoreRefusalShown', 'resyncAfterFailedRestore', 'removeSingleBarcode',
            'admitRemoval', 'noteRemoveSessionSwitch', 'returnUnsavedRemoval', 'armLateRemoval',
            'resetPickupStats', 'saveEditedBarcodePrice', 'toggleCloseStatus', 'toggleIndividualBarcodeClose']);
        const src = fs.readFileSync(APP, 'utf8');
        const modules = require('./react-view').auditModuleSources(path.join(ROOT, 'ZoeW'), src);
        const stack = [];
        const inMoney = [];
        const outside = [];
        // claimAndCleanupItem ឈប់មុនការសរសេរលើ server ដំបូង (`!claimSent`) ➜ គ្មានលុយផ្លាស់ទី
        // ➜ capture នៅទីនោះជា `zone: 'data'` (CLAUDE.md «Error alerts»)។ ការលើកលែងនេះមានតែពេល
        // `claimSent = true` ជា statement មុន `claimTrashBarcodes(` ភ្លាម (ការសរសេរដំបូង) ក្នុង block តែមួយ។
        const PRE_WRITE_FN = 'claimAndCleanupItem', PRE_WRITE_FLAG = 'claimSent', PRE_WRITE_CALL = 'claimTrashBarcodes';
        let preWriteDepth = 0;
        const preWriteGate = { sets: 0, adjacent: 0 };
        const isNotFlag = (test) => test && test.type === 'UnaryExpression' && test.operator === '!'
            && test.argument && test.argument.type === 'Identifier' && test.argument.name === PRE_WRITE_FLAG;
        const setsFlag = (stmt) => stmt && stmt.type === 'ExpressionStatement' && stmt.expression.type === 'AssignmentExpression'
            && stmt.expression.left.type === 'Identifier' && stmt.expression.left.name === PRE_WRITE_FLAG
            && stmt.expression.right.type === 'Literal' && stmt.expression.right.value === true;
        const callsFirstWrite = (stmt) => {
            let found = false;
            (function scan(n) {
                if (found || !n || typeof n !== 'object') return;
                if (Array.isArray(n)) { n.forEach(scan); return; }
                if (n.type === 'CallExpression' && n.callee && n.callee.type === 'Identifier' && n.callee.name === PRE_WRITE_CALL) { found = true; return; }
                for (const k of Object.keys(n)) if (k !== 'loc') scan(n[k]);
            })(stmt);
            return found;
        };
        for (const module of modules) {
        const ast = acorn.parse(module, { ecmaVersion: 2022, locations: true });
        (function walk(node) {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) { node.forEach(walk); return; }
            const fnNow = stack.length ? stack[stack.length - 1] : '(top)';
            if (fnNow === PRE_WRITE_FN && (node.type === 'BlockStatement' || node.type === 'Program')) {
                node.body.forEach((stmt, i) => {
                    if (!setsFlag(stmt)) return;
                    preWriteGate.sets++;
                    if (callsFirstWrite(node.body[i + 1])) preWriteGate.adjacent++;
                });
            }
            if (node.type === 'IfStatement' && fnNow === PRE_WRITE_FN && isNotFlag(node.test)) {
                walk(node.test);
                preWriteDepth++;
                walk(node.consequent);
                preWriteDepth--;
                walk(node.alternate);
                return;
            }
            let pushed = false;
            if ((node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression') && node.id) {
                stack.push(node.id.name); pushed = true;
            }
            if (node.type === 'CallExpression' && node.callee && node.callee.type === 'MemberExpression'
                && node.callee.object && node.callee.object.name === 'ZoeErrors'
                && node.callee.property && node.callee.property.name === 'capture') {
                let zone = null;
                const arg = node.arguments[1];
                if (arg && arg.type === 'ObjectExpression') {
                    for (const prop of arg.properties) {
                        const key = prop.key && (prop.key.name || prop.key.value);
                        if (key === 'zone' && prop.value && prop.value.type === 'Literal') zone = prop.value.value;
                    }
                }
                const fn = stack.length ? stack[stack.length - 1] : '(top)';
                const rec = { fn: fn, zone: zone, line: node.loc.start.line, preWrite: fn === PRE_WRITE_FN && preWriteDepth > 0 };
                if (MONEY_FNS.has(fn)) inMoney.push(rec); else outside.push(rec);
            }
            for (const k of Object.keys(node)) {
                if (k === 'loc' || k === 'start' || k === 'end') continue;
                const v = node[k];
                if (Array.isArray(v)) v.forEach(walk);
                else if (v && typeof v.type === 'string') walk(v);
            }
            if (pushed) stack.pop();
        })(ast);
        }

        const MIN_MONEY_CAPTURES = 18;
        ok(inMoney.length >= MIN_MONEY_CAPTURES,
            '⛔ ជាន់អប្បបរមា៖ capture ក្នុង function លុយ >= ' + MIN_MONEY_CAPTURES,
            'រកឃើញ ' + inMoney.length + ' — ការប្តូរឈ្មោះ function ធ្វើឲ្យការត្រួតពិនិត្យនេះទទេ');
        const preWrite = inMoney.filter((r) => r.preWrite);
        ok(preWriteGate.sets === 1 && preWriteGate.adjacent === 1,
            '⛔ ' + PRE_WRITE_FN + ' ៖ `' + PRE_WRITE_FLAG + ' = true` តែមួយ នៅមុន `' + PRE_WRITE_CALL + '(` ភ្លាម (ការសរសេរ server ដំបូង)',
            'assign ' + preWriteGate.sets + ' · ជាប់មុនការសរសេរ ' + preWriteGate.adjacent);
        ok(preWrite.length === 1 && preWrite[0].zone === 'data',
            '⛔ ' + PRE_WRITE_FN + ' មុនការសរសេរ (`!' + PRE_WRITE_FLAG + '`) ៖ capture តែមួយ `zone: \'data\'` (គ្មានលុយផ្លាស់ទី)',
            preWrite.map((r) => at('app.js', r.line) + ' ' + r.fn + '() zone=' + JSON.stringify(r.zone)).join('\n        ') || 'រកមិនឃើញ');
        const missing = inMoney.filter((r) => r.zone !== 'money' && !(r.preWrite && r.zone === 'data' && preWriteGate.adjacent === 1));
        ok(missing.length === 0, '⛔ រាល់ capture ក្នុងផ្លូវលុយ ផ្ទុក `zone: \'money\'` (alert rule ស្វែងរកបាន)',
            missing.map((r) => at('app.js', r.line) + ' ' + r.fn + '() zone=' + JSON.stringify(r.zone)).join('\n        '));
        ok(outside.some((r) => r.zone !== 'money'),
            '⛔ ទិសផ្ទុយ៖ មិនត្រូវដាក់ `money` លើអ្វីៗទាំងអស់ (alert ដែលបន្លឺគ្រប់ពេល = គ្មាន alert)');
    }
}

finish();
})().catch((e) => { console.log('  FAIL  money-guardian បោះ: ' + (e && e.stack || e)); process.exit(1); });
