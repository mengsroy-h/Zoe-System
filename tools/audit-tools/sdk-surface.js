// ⛔ ថ្នាក់កំហុស៖ `ZoeW/src/**` ហៅ `fb.<name>(...)` ដែល `firebase-loader.js`
// **មិនបាន export ចូល `window.firebaseSDK`** ➜ វា `undefined` លើផលិតកម្ម។
//
// 🔴 នេះជាកំហុសពិតដែលរស់នៅស្ងាត់ៗរហូតដល់ជុំ deep audit៖
//   `firebase-loader.js` នាំចូល `goOnline` **តែមិននាំចូល `goOffline` ទេ**។
//   `forceDatabaseReconnect()` សរសេរថា៖
//       if (canCycleDatabaseConnection() && typeof fb.goOffline === 'function')
//   ➜ លក្ខខណ្ឌនោះ **មិនពិតជានិច្ច** លើផលិតកម្ម ➜ វដ្ត goOffline()+goOnline()
//   ដែល CLAUDE.md ពិពណ៌នាយ៉ាងវែង និងដែល `connection-recovery-test.js`
//   ចាក់សោដោយ ៧៦ assertion **មិនដែលរត់សោះ**។ ផលចំពោះអ្នកប្រើ៖ ក្រោយ
//   បាត់ WiFi យូរ ចំណុចក្រហម «ក្រៅបណ្ដាញ» អាចនៅជាងមួយនាទី ខណៈបណ្តាញ
//   ត្រឡប់មកវិញហើយ — ជាការណ៍ដែលវដ្តនោះមានដើម្បីការពារ។
//
// **មូលហេតុដែលតេស្តមិនចាប់វា**៖ fake SDK ក្នុងតេស្តផ្តល់ `goOffline` ឲ្យ។
// នេះជាថ្នាក់ «តេស្តជាមួយ SDK ក្លែងក្លាយ ជោគជ័យក្លែងក្លាយ» ដដែលនឹងមេរៀន
// CDN ក្នុង CLAUDE.md។ ការការពារតែមួយគត់គឺ **ប្រៀបធៀបផ្ទៃ API ពិត**។
//
// `typeof fb.X === 'function'` ជា guard ដែល **លាក់** កំហុសនេះ — កូដមិន throw
// ទេ វាគ្រាន់តែ **ឈប់ធ្វើការស្ងាត់ៗ**។ ដូច្នេះឧបករណ៍នេះរាយវាជាកំហុស
// ដដែល មិនលើកលែងទេ។
const fs = require('fs');
const path = require('path');
const { at, offsetAt } = require('./source-locator.js');

const ROOT = process.env.SDKSURFACE_APP_DIR || path.join(__dirname, '../..');
const APPS = ['ZoeW', 'ZoeKeyGen'];

let pass = 0, fail = 0;
const ok = (n, d) => { console.log('   ok    ' + n + (d ? '  ' + d : '')); pass++; };
const bad = (n, d) => { console.log('   FAIL  ' + n + (d ? '\n         ' + d : '')); fail++; };

function sdkAliasMembers(appSrc, app) {
    let programs;
    try {
        programs = require('./audit-module-ast').modulePrograms(appSrc, path.join(ROOT, app, 'app.js'), { ecmaVersion: 2022, sourceType: 'script' });
    } catch (e) {
        return null;
    }
    const visit = (n, cb) => {
        if (!n || typeof n.type !== 'string') return;
        cb(n);
        for (const k of Object.keys(n)) {
            const v = n[k];
            if (Array.isArray(v)) v.forEach((c) => visit(c, cb));
            else if (v && typeof v.type === 'string') visit(v, cb);
        }
    };
    const isFb = (e) => !!e && ((e.type === 'Identifier' && e.name === 'fb')
        || (e.type === 'MemberExpression' && !e.computed && e.object.type === 'Identifier' && e.object.name === 'firebaseState' && e.property.name === 'fb'));
    const out = new Map();
    out.sites = [];
    const add = (name, alias, index) => {
        out.sites.push({ name, alias, index });
        if (!out.has(name)) out.set(name, appSrc.slice(0, index).split('\n').length);
    };
    // ផ្លូវពីរទៀតដែលយក member ពី SDK ៖ `const { get, ref } = firebaseState.fb` · `owner.sdk.get(…)` (SDK ដែលចាប់ទុកជាមួយ session)
    programs.forEach((program) => visit(program, (n) => {
        if (n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && isFb(n.init)) {
            n.id.properties.forEach((prop) => { if (prop.type === 'Property' && !prop.computed) add(prop.key.name || String(prop.key.value), '{…} = fb', prop.start); });
        }
        if (n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier' && n.object.type === 'MemberExpression'
            && !n.object.computed && n.object.property.name === 'sdk' && n.object.object.type === 'Identifier') {
            add(n.property.name, n.object.object.name + '.sdk', n.start);
        }
    }));
    programs.forEach((program) => visit(program, (fn) => {
        if (!/Function/.test(fn.type) || !fn.body) return;
        const names = new Set();
        visit(fn.body, (n) => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && isFb(n.init)) names.add(n.id.name); });
        if (!names.size) return;
        visit(fn.body, (n) => {
            if (n.type !== 'MemberExpression' || n.computed || n.object.type !== 'Identifier' || !names.has(n.object.name) || n.property.type !== 'Identifier') return;
            add(n.property.name, n.object.name, n.start);
        });
    }));
    return out;
}

// ឈ្មោះដែល `fb.X` សំដៅ តែមិនមែនជា export របស់ Firebase (property ផ្ទាល់ខ្លួន)
const NOT_SDK_EXPORTS = new Set([]);

for (const app of APPS) {
    console.log('\n=== ' + app + ' — `fb.X` ↔ `window.firebaseSDK` ===');
    const appFile = path.join(ROOT, app, 'app.js');
    const loaderFile = path.join(ROOT, app, 'firebase-loader.js');
    if (!fs.existsSync(appFile) || !fs.existsSync(loaderFile)) {
        bad(app + ' ៖ រកមិនឃើញកូដ App ឬ firebase-loader.js');
        continue;
    }
    const appSrc = fs.readFileSync(appFile, 'utf8');
    const loaderSrc = fs.readFileSync(loaderFile, 'utf8');

    // ផ្ទៃដែល loader ប្រកាស៖ ប្លុក `window.firebaseSDK = { ... };`
    const decl = /window\.firebaseSDK\s*=\s*\{([\s\S]*?)\};/.exec(loaderSrc);
    if (!decl) { bad(app + ' ៖ រកមិនឃើញការប្រកាស window.firebaseSDK'); continue; }
    const exported = new Set(
        decl[1].split(',').map((s) => s.split(':')[0].trim()).filter((s) => /^[A-Za-z_$][\w$]*$/.test(s))
    );
    ok(app + ' ៖ loader export ' + exported.size + ' ឈ្មោះ');

    // ការនាំចូល ESM ពិត — ឈ្មោះដែល export តែមិនបាននាំចូល នឹងជា ReferenceError
    const imported = new Set();
    (loaderSrc.match(/import\s*\{([\s\S]*?)\}\s*from/g) || []).forEach((blk) => {
        const inner = /\{([\s\S]*?)\}/.exec(blk);
        if (!inner) return;
        inner[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop().trim())
            .filter((s) => /^[A-Za-z_$][\w$]*$/.test(s)).forEach((n) => imported.add(n));
    });
    // ⛔ ZoeW (React) ៖ loader ជា script ធម្មតាដែលផ្ទុក SDK តាម `import()` ថាមវន្ត ➜ `name: xMod.name` ជំនួស
    //    `import { name } from` ។ «បាននាំចូល» = member ដែលអានពី **module ដែលភ្ជាប់ពី `import()` ពិត** ហើយឈ្មោះ key
    //    **ស្មើ** ឈ្មោះ member (key ≠ member ➜ ការប្រើ fn ខុស ដោយស្ងាត់ៗ)
    const dynamicMods = new Set();
    const dynImports = (loaderSrc.match(/import\(BASE \+ '[^']+'\)/g) || []).length;
    for (const m of loaderSrc.matchAll(/var (\w+) = mods\[(\d+)\];/g)) {
        if (Number(m[2]) < dynImports) dynamicMods.add(m[1]);
    }
    const mismatched = [];
    for (const m of decl[1].matchAll(/(\w+)\s*:\s*(\w+)\.(\w+)/g)) {
        if (!dynamicMods.has(m[2])) continue;
        if (m[1] === m[3]) imported.add(m[1]);
        else mismatched.push(m[1] + ' ➜ ' + m[2] + '.' + m[3]);
    }
    if (dynamicMods.size) {
        mismatched.length === 0
            ? ok(app + ' ៖ loader ថាមវន្ត ៖ key នីមួយៗអានពី member ឈ្មោះដដែលនៃ module `import()` (' + dynamicMods.size + ' module)')
            : bad(app + ' ៖ loader ថាមវន្ត ៖ key ≠ member (ការប្រើ function ខុសដោយស្ងាត់)', mismatched.join(', '));
    }
    const exportedNotImported = [...exported].filter((n) => !imported.has(n) && !NOT_SDK_EXPORTS.has(n));
    exportedNotImported.length === 0
        ? ok(app + ' ៖ គ្រប់ឈ្មោះដែល export ត្រូវបាននាំចូលពិត')
        : bad(app + ' ៖ export ឈ្មោះដែលមិនបាននាំចូល ➜ ReferenceError ពេលផ្ទុក',
            exportedNotImported.join(', '));

    // ការប្រើ `fb.X` ក្នុង ZoeW/src/**
    const used = new Map();
    const re = /\bfb\.([A-Za-z_$][\w$]*)/g;
    let m;
    while ((m = re.exec(appSrc))) {
        const line = appSrc.slice(0, m.index).split('\n').length;
        if (!used.has(m[1])) used.set(m[1], line);
    }
    ok(app + ' ៖ កូដ App ប្រើ `fb.X` ' + used.size + ' ឈ្មោះ');
    // ⛔ `const sdk = firebaseState.fb;` (ចាប់ SDK មុន `await` ដើម្បីភាពជាម្ចាស់ session) ហៅ member តាម alias ➜ ការស្កេនតែ `fb.X`
    //    មើលរំលង ១៣ ឈ្មោះ (`signInWithEmailAndPassword` · `setPersistence` · `browserSessionPersistence` · `onAuthStateChanged` · `signOut` …)
    //    ➜ ដក export ទាំងនោះពី loader នៅតែបៃតង ខណៈ Login ខូចលើផលិតកម្ម។ alias ដេរីវេពី AST ក្នុងវិសាលភាព function ដែលប្រកាសវា។
    const aliasUsed = sdkAliasMembers(appSrc, app);
    if (aliasUsed === null) {
        bad(app + ' ៖ ស្រង់ alias SDK (`const x = fb`) ពី AST មិនបាន', 'វាស់មិនបាន ≠ ត្រឹមត្រូវ');
    } else {
        let added = 0;
        for (const [name, line] of aliasUsed) if (!used.has(name)) { used.set(name, line); added++; }
        app === 'ZoeW' && aliasUsed.size < 10
            ? bad(app + ' ៖ ជាន់អប្បបរមា ៖ member ដែលហៅតាម alias SDK >= 10', aliasUsed.size)
            : ok(app + ' ៖ member តាម alias SDK ' + aliasUsed.size + ' ឈ្មោះ (ថ្មី ' + added + ') ចូលការផ្ទៀងដូច `fb.X`');
    }

    // ⛔ ZoeW ៖ `fb` អាចជា SDK Firebase **ឬ** adapter Supabase (`createSupabaseSdk()` · តាម Config) ➜ ផ្ទៃ adapter ដេរីវេពីកូដពិត ៖
    //    (ក) រាល់ `fb.X` ដែល loader export ត្រូវមានក្នុង adapter ដែរ (បើអត់ ➜ `undefined` លើហាង Supabase)
    //    (ខ) ឈ្មោះដែលមានតែក្នុង adapter ត្រូវប្រើក្រោមច្រកទ្វារ (`typeof fb.X === 'function'` ឬ function ដែលពិនិត្យ `__supabase`)
    const sbStart = appSrc.search(/\n[ \t]*function createSupabaseSdk\(/);
    const sbSurface = new Set();
    if (sbStart !== -1) {
        let i = appSrc.indexOf('{', sbStart);
        let depth = 0;
        for (; i < appSrc.length; i++) {
            if (appSrc[i] === '{') depth++;
            else if (appSrc[i] === '}') { depth--; if (depth === 0) break; }
        }
        const body = appSrc.slice(sbStart, i);
        const fnIndent = (body.match(/^\n([ \t]*)function/) || ['', ''])[1].length;
        const top = ' '.repeat(fnIndent + 4);
        const ret = body.match(new RegExp('\\n' + top + 'return (?:([A-Za-z_$][\\w$]*);|\\{)'));
        const open = !ret ? -1 : ret[1]
            ? body.search(new RegExp('\\n' + top + '(?:const|let|var) ' + ret[1].replace(/\$/g, '\\$') + ' = \\{\\n'))
            : ret.index;
        if (open !== -1) {
            const close = body.indexOf('\n' + top + '}', open + 1);
            const literal = body.slice(open, close === -1 ? body.length : close);
            const keyIndent = fnIndent + 8;
            for (const mm of literal.matchAll(new RegExp('^ {' + keyIndent + '}(?:async\\s+)?([A-Za-z_$][\\w$]*)\\s*(?:\\(|:)', 'mg'))) sbSurface.add(mm[1]);
        }
        sbSurface.size >= 15
            ? ok(app + ' ៖ ផ្ទៃ adapter Supabase ដេរីវេពី createSupabaseSdk() ពិត ' + sbSurface.size + ' ឈ្មោះ')
            : bad(app + ' ៖ ជាន់អប្បបរមា ៖ ស្រង់ផ្ទៃ adapter Supabase មិនបាន (< ១៥)', [...sbSurface].join(', '));
        const notOnSupabase = [...used.keys()].filter((n) => exported.has(n) && !sbSurface.has(n));
        notOnSupabase.length === 0
            ? ok(app + ' ៖ រាល់ `fb.X` ដែល SDK Firebase មាន ក៏មានក្នុង adapter Supabase ដែរ')
            : bad(app + ' ៖ `fb.X` គ្មានក្នុង adapter Supabase ➜ `undefined` លើហាង Supabase',
                notOnSupabase.map((n) => 'fb.' + n + ' (' + at('app.js', used.get(n), app) + ')').join(', '));
        const enclosing = (index) => {
            const before = appSrc.slice(0, index);
            const fnAt = Math.max(before.lastIndexOf('\n    function '), before.lastIndexOf('\n    async function '));
            const name = (appSrc.slice(fnAt).match(/^\n    (?:async )?function (\w+)/) || [])[1];
            const end = appSrc.indexOf('\n    }\n', index);
            return { name, text: appSrc.slice(fnAt, end === -1 ? appSrc.length : end) };
        };
        // ⛔ ច្រកទ្វារ ៖ `typeof <fb|alias>.X ===|!== 'function'` ឬ `<fb|alias>.__supabase` **មុន**ការហៅក្នុង function ដដែល ·
        //    helper ដែល function នោះហៅ (ជម្រៅ ≤ 2 ៖ `runServerPickupCleanup()` ➜ `serverPickupCleanupReady()` ➜ `serverPickupCleanupAvailable()`)
        //    រាប់តែ `typeof …X` ឈ្មោះដដែល ឬ `__supabase` លើ SDK ខ្លួនឯង ⛔ មិនមែន `<អ្វីក៏ដោយ>.__supabase`
        const typeofRe = (n) => new RegExp('typeof [A-Za-z_$][\\w$.]*\\.' + n.replace(/\$/g, '\\$') + " [!=]== 'function'");
        const gateRe = (n) => new RegExp(typeofRe(n).source + '|\\b[A-Za-z_$][\\w$]*\\.__supabase\\b');
        const fnStarts = new Map();
        for (const m of appSrc.matchAll(/\n    (?:async )?function ([A-Za-z_$][\w$]*)\(/g)) if (!fnStarts.has(m[1])) fnStarts.set(m[1], m.index);
        const bodyCache = new Map();
        const fnBodyOf = (name) => {
            if (!bodyCache.has(name)) bodyCache.set(name, fnStarts.has(name) ? enclosing(fnStarts.get(name) + 2).text : '');
            return bodyCache.get(name);
        };
        // helper ដែលពិនិត្យ backend លើ SDK ខ្លួនឯង (`fb.__supabase` · `const sdk = fb; … sdk.__supabase` ៖ `accountApp()`) ជាច្រកទ្វារ
        const sdkBackendCheck = (body) => /(?:\bfb|\bfirebaseState\.fb)\.__supabase\b/.test(body)
            || [...body.matchAll(/\b(?:const|let|var) ([A-Za-z_$][\w$]*) = (?:fb|firebaseState\.fb)\b/g)].some((m) => new RegExp('\\b' + m[1].replace(/\$/g, '\\$') + '\\.__supabase\\b').test(body));
        // helper រាប់ជាច្រកទ្វារតែពេលលទ្ធផលរបស់វាសម្រេចលក្ខខណ្ឌ ៖ ហៅក្នុង `if (…)`/`while (…)` · `return …` · បន្ទាត់បន្ត `&&`/`||`
        //    ឬ `const x = [await] h(…)` ដែល `if (…x…)` ពិនិត្យនៅខាងក្រោយ ⛔ មិនមែនគ្រប់ការហៅ (`withTimeout()` ហៅ helper ផ្សេងៗ ➜ ច្រកទ្វារក្លែង)
        const gateCallsIn = (text) => {
            const lines = text.split('\n');
            const out = new Set();
            const callsOf = (t) => (t.match(/\b([A-Za-z_$][\w$]*)\(/g) || []).map((x) => x.slice(0, -1));
            lines.forEach((line, i) => {
                const t = line.trim();
                if (/^(?:\}\s*else\s+)?(?:if|while)\s*\(|^return\b|^(?:&&|\|\|)/.test(t)) callsOf(t).forEach((h) => out.add(h));
                const m = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?([A-Za-z_$][\w$]*)\(/.exec(t);
                if (m && lines.slice(i + 1).some((l) => new RegExp('^\\s*(?:\\}\\s*else\\s+)?if\\s*\\(.*\\b' + m[1].replace(/\$/g, '\\$') + '\\b').test(l))) out.add(m[2]);
            });
            return [...out];
        };
        const gateMemo = new Map();
        const helperGates = (text, self, n, depth) => {
            if (depth > 2) return false;
            const calls = gateCallsIn(text).filter((h) => h !== self && fnStarts.has(h));
            return calls.some((h) => {
                const key = h + '|' + n + '|' + depth;
                if (!gateMemo.has(key)) {
                    const body = fnBodyOf(h);
                    gateMemo.set(key, !!body && (typeofRe(n).test(body) || sdkBackendCheck(body) || helperGates(body, h, n, depth + 1)));
                }
                return gateMemo.get(key);
            });
        };
        const siteIsGated = (index, n) => {
            const fn = enclosing(index);
            const fnStart = appSrc.indexOf(fn.text);
            const before = fnStart < 0 ? fn.text : appSrc.slice(fnStart, index);
            const lineEnd = appSrc.indexOf('\n', index);
            const upToLine = fnStart < 0 ? fn.text : appSrc.slice(fnStart, lineEnd < 0 ? appSrc.length : lineEnd);
            return gateRe(n).test(before) || gateRe(n).test(upToLine) || helperGates(before, fn.name, n, 1);
        };
        const unguarded = [];
        for (const n of [...used.keys()].filter((x) => !exported.has(x) && sbSurface.has(x) && x !== '__supabase')) {
            for (const mm of appSrc.matchAll(new RegExp('\\bfb\\.' + n.replace(/\$/g, '\\$') + '\\b', 'g'))) {
                if (siteIsGated(mm.index, n)) continue;
                unguarded.push('fb.' + n + ' (' + offsetAt('app.js', appSrc, mm.index, app) + ')');
            }
            for (const site of (aliasUsed && aliasUsed.sites || []).filter((x) => x.name === n)) {
                if (siteIsGated(site.index, n)) continue;
                unguarded.push(site.alias + '.' + n + ' (' + offsetAt('app.js', appSrc, site.index, app) + ')');
            }
        }
        unguarded.length === 0
            ? ok(app + ' ៖ ឈ្មោះដែលមានតែក្នុង adapter Supabase ប្រើក្រោមច្រកទ្វារគ្រប់កន្លែង')
            : bad(app + ' ៖ `fb.X` មានតែក្នុង adapter Supabase តែគ្មានច្រកទ្វារ ➜ `undefined` លើហាង Firebase', unguarded.join(', '));
    }
    const facadeStart = appSrc.indexOf('function withConnectionOwnership(');
    const facadeEnd = facadeStart < 0 ? -1 : appSrc.indexOf('\n    function ', facadeStart + 1);
    const facadeBody = facadeStart < 0 ? '' : appSrc.slice(facadeStart, facadeEnd < 0 ? appSrc.length : facadeEnd);
    const facadeSurface = new Set([...facadeBody.matchAll(/if \(prop === '([A-Za-z_$][\w$]*)'\) return/g)].map(m => m[1]));
    const missing = [...used.keys()].filter((n) => !exported.has(n) && !sbSurface.has(n) && !facadeSurface.has(n));
    missing.length === 0
        ? ok(app + ' ៖ **គ្រប់ `fb.X` មានក្នុង window.firebaseSDK**')
        : bad(app + ' ៖ `fb.X` ដែល loader មិន export ➜ `undefined` លើផលិតកម្ម',
            missing.map((n) => 'fb.' + n + ' (' + at('app.js', used.get(n), app) + ')').join(', '));

    // ⛔ ការអះអាងខាងទីពីរ ៖ ឈ្មោះដែល export តែ **គ្មានអ្នកប្រើ** = ទម្ងន់លើស
    //    (សិទ្ធិតូចបំផុត — ច្បាប់ដដែលនឹង ACTION_ALLOWLIST)
    const unusedExports = [...exported].filter((n) => !used.has(n));
    unusedExports.length === 0
        ? ok(app + ' ៖ គ្មាន export ណាដែលគ្មានអ្នកប្រើ')
        : console.log('   note  ' + app + ' ៖ export ដែលមិនប្រើ ៖ ' + unusedExports.join(', '));
}

// === ការអះអាងជាក់លាក់៖ វដ្ត reset backoff ត្រូវរត់បានពិត ===
console.log('\n=== វដ្ត goOffline()+goOnline() ត្រូវអាចរត់លើផលិតកម្ម ===');
for (const app of APPS) {
    const appSrc = fs.readFileSync(path.join(ROOT, app, 'app.js'), 'utf8');
    const loaderSrc = fs.readFileSync(path.join(ROOT, app, 'firebase-loader.js'), 'utf8');
    if (!/fb\.goOffline/.test(appSrc)) { ok(app + ' ៖ មិនប្រើ goOffline'); continue; }
    /\bgoOffline\b/.test(loaderSrc)
        ? ok(app + ' ៖ `goOffline` នាំចូល និង export ➜ វដ្ត reset backoff រត់បានពិត')
        : bad(app + ' ៖ កូដ App ហៅ `fb.goOffline` តែ loader មិន export ➜ '
            + '**វដ្ត reset backoff មិនដែលរត់សោះ** ខណៈតេស្តជោគជ័យ (fake SDK ផ្តល់វាឲ្យ)');
}

console.log('\n' + (fail === 0 ? '✅ ជោគជ័យទាំងអស់ (' + pass + ')' : '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')'));
process.exit(fail === 0 ? 0 : 1);
