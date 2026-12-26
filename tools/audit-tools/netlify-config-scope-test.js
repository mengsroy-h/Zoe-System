const fs = require('fs');
const path = require('path');

// ថ្នាក់៖ **config របស់ Netlify ដែលផលិតកម្មអាន តែគ្មាន checker ណាមើល។**
//
// 🔴 រកឃើញពិត (2026-09-03, PR #150) ៖ agent របស់ Netlify បើក PR ដែល
// **បន្ថែម `netlify.toml` នៅ root** ដោយអះអាងថា «base setting ក្នុង
// netlify.toml របស់អ្នកខុស»។ ការអះអាងនោះមិនពិតទេ — គ្មានពាក្យ `base`
// ក្នុងឯកសារណាមួយ ហើយក៏គ្មាន root file ដែរ។
//
// ⛔ ហេតុអ្វីវាគ្រោះថ្នាក់ ៖ repo នេះ deploy ជា Netlify site **២**
// (`zoew` និង `zoekeygen`) ពីថតតែមួយ។ Netlify អាន `netlify.toml` នៅ
// **root** សម្រាប់ site ទាំង ២ ហើយ `netlify.toml` ឈ្នះលើការកំណត់ក្នុង UI
// ➜ `base = "ZoeKeyGen"` នៅ root បង្វែរ build របស់ **ZoeW** ទៅថតខុស។
// បូកនឹងនោះ CSP របស់ root file នោះគ្មាន `'wasm-unsafe-eval'` (ម៉ាស៊ីនស្កេន
// ZXing-WASM ស្លាប់) · គ្មាន `https://script.google.com` (Lookup API និង
// នាំចូល Excel ស្លាប់) · គ្មាន `functions = "netlify/functions"`
// (ZTO Function មិន deploy)។
//
// ⛔⛔ ហើយចំណុចធ្ងន់បំផុត ៖ **គ្មាន checker ណាឃើញវាទេ។** checker ដែលអាន
// netlify.toml (`csp-enforced` · `csp-lazy-resource` · `scan-engine` ·
// `offline-shell` · `sheet-import` · `zto-proxy`) សុទ្ធតែបើក
// `ZoeW/netlify.toml` ឬ `ZoeKeyGen/netlify.toml` **ដោយផ្លូវផ្ទាល់** ➜
// root file អាចបម្រើ CSP ខុសលើផលិតកម្ម ខណៈ `run-all.sh` បៃតងទាំងអស់។
//
// ដូច្នេះ checker នេះមិនត្រឹមចាក់សោ PR នោះទេ — វា **វាស់អថេរ** ៖
//   ១. សំណុំឯកសារ config ដែលមានពិត ត្រូវជាសំណុំដែល checker អាន
//   ២. គ្មាន config ណាអាចបង្វែរ build របស់ App មួយទៀត (`base`)
//   ៣. config របស់ App នីមួយៗ ត្រូវស៊ីនឹងអ្វីដែល App នោះ **ពិតជាត្រូវការ**
//      (ដេរីវេចេញពីឯកសារដែល ship ពិត — មិនមែន literal ក្នុង checker)
//
// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` និង
// `checker-coverage.js` បញ្ជាក់បានថា checker នេះពិតជាអានឯកសារមែន។

const ROOT = process.env.NETLIFYSCOPE_APP_DIR ? path.resolve(process.env.NETLIFYSCOPE_APP_DIR) : path.join(__dirname, '../..');
const TOOLS = __dirname;
const EXPECTED = ['ZoeKeyGen/netlify.toml', 'ZoeW/netlify.toml'];
const SKIP_DIRS = new Set(['node_modules', '.git', '.netlify', 'backups', 'secrets']);

let pass = 0;
let fail = 0;

function ok(label, condition, detail) {
    if (condition) {
        pass++;
        console.log('  ok    ' + label);
    } else {
        fail++;
        console.log('  FAIL  ' + label + (detail === undefined ? '' : '  ' + JSON.stringify(detail)));
    }
}

function walk(dir, rel, out) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
    entries.forEach((entry) => {
        if (entry.name.startsWith('.') && entry.name !== '.github') return;
        const abs = path.join(dir, entry.name);
        const next = rel ? rel + '/' + entry.name : entry.name;
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) return;
            walk(abs, next, out);
        } else if (entry.name === 'netlify.toml') {
            out.push(next);
        }
    });
    return out;
}

function read(rel) {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n?/g, '\n'); } catch (e) { return ''; }
}

function cspOf(toml) {
    const m = /Content-Security-Policy\s*=\s*"([^"]+)"/.exec(toml);
    return m ? m[1] : '';
}

function directive(csp, name) {
    const parts = csp.split(';').map((s) => s.trim()).filter(Boolean);
    const hit = parts.find((p) => p === name || p.indexOf(name + ' ') === 0);
    return hit ? hit.slice(name.length).trim() : '';
}

function hasWasm(app) {
    const found = [];
    (function scan(dir) {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        entries.forEach((entry) => {
            if (SKIP_DIRS.has(entry.name)) return;
            const abs = path.join(dir, entry.name);
            if (entry.isDirectory()) scan(abs);
            else if (entry.name.endsWith('.wasm')) found.push(abs);
        });
    })(path.join(ROOT, app));
    return found.length > 0;
}

console.log('netlify-config-scope — សំណុំ config របស់ Netlify ↔ អ្វីដែល App ត្រូវការ');
console.log('Root: ' + ROOT + '\n');

// ១ — សំណុំឯកសារ config ដែលមានពិត
const found = walk(ROOT, '', []).sort();
console.log('=== ១. សំណុំឯកសារ `netlify.toml` ក្នុង repo ===');

// ⛔ ជាន់អប្បបរមា ៖ ថតទទេ ➜ 0 ឯកសារ ➜ ធ្លាក់។ បើគ្មានជួរនេះ ការអះអាង
//    «គ្មាន root file» នឹងពិតដោយស្វ័យប្រវត្តិលើថតទទេ (បៃតងក្លែងក្លាយ)។
ok('⛔ ជាន់អប្បបរមា៖ រកឃើញ netlify.toml យ៉ាងតិច ' + EXPECTED.length,
    found.length >= EXPECTED.length, found);

ok('⛔ គ្មាន `netlify.toml` នៅ **root** — វាត្រូវអានសម្រាប់ site ទាំង ២ ➜ អាចបង្វែរ build របស់ App មួយទៀត',
    found.indexOf('netlify.toml') === -1, found);

ok('សំណុំ config ត្រូវជាសំណុំដែលរំពឹងទុក (មួយក្នុងមួយ App)',
    found.length === EXPECTED.length && EXPECTED.every((f) => found.indexOf(f) !== -1),
    { found: found, expected: EXPECTED });

// ២ — គ្មាន `base` ៖ វាឈ្នះលើការកំណត់ក្នុង Netlify UI
console.log('\n=== ២. គ្មាន `base` ក្នុង config ណាមួយ ===');
found.forEach((rel) => {
    const src = read(rel);
    ok(rel + ' ៖ គ្មានពាក្យ `base` (Base directory ជារបស់ Netlify UI ក្នុងមួយ site)',
        !/^\s*base\s*=/m.test(src));
});

// ៣ — ស្នាមភ្ជាប់ ៖ config ត្រូវស៊ីនឹងអ្វីដែល App **ពិតជាត្រូវការ**
//     ⛔ រាល់តម្រូវការដេរីវេចេញពីឯកសារដែល ship ពិត — មិនមែន literal ក្នុង checker
//     ➜ App ដែលមិនត្រូវការ មិនត្រូវបង្ខំ (ទិសផ្ទុយត្រូវរក្សា)។
console.log('\n=== ៣. config ↔ អ្វីដែល App ត្រូវការពិត (ដេរីវេ) ===');
let derived = 0;
EXPECTED.forEach((rel) => {
    const app = rel.split('/')[0];
    const src = read(rel);
    if (!src) { ok(rel + ' ៖ អានបាន', false); return; }
    const csp = cspOf(src);

    ok(app + ' ៖ មាន `publish`', /^\s*publish\s*=/m.test(src));
    ok(app + ' ៖ មាន header Content-Security-Policy', csp.indexOf('script-src') !== -1, csp.slice(0, 40));

    // ក. WASM ៖ App ដែល ship `.wasm` ត្រូវការ `'wasm-unsafe-eval'` និង Content-Type
    const wasm = hasWasm(app);
    if (wasm) {
        derived++;
        ok(app + ' ៖ ship `.wasm` ➜ CSP ត្រូវមាន `wasm-unsafe-eval`',
            directive(csp, 'script-src').indexOf("'wasm-unsafe-eval'") !== -1);
        ok(app + ' ៖ ship `.wasm` ➜ header `application/wasm`',
            /Content-Type\s*=\s*"application\/wasm"/.test(src));
    } else {
        // ⛔ ទិសផ្ទុយ ៖ App ដែលគ្មាន wasm **មិនត្រូវបង្ខំ** ឲ្យមានវាទេ
        ok(app + ' ៖ គ្មាន `.wasm` ➜ មិនបង្ខំ `wasm-unsafe-eval` (ទិសផ្ទុយ)', true);
    }

    // ខ. Netlify Function ៖ ថត functions មាន ➜ toml ត្រូវចង្អុលទៅវា
    const fnDir = path.join(ROOT, app, 'netlify', 'functions');
    let fnCount = 0;
    try {
        fnCount = fs.readdirSync(fnDir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && /\.(js|mjs|cjs)$/.test(entry.name)).length;
    } catch (e) { fnCount = 0; }
    if (fnCount > 0) {
        derived++;
        const m = /^\s*functions\s*=\s*"([^"]+)"/m.exec(src);
        ok(app + ' ៖ មាន Function ' + fnCount + ' ➜ toml ត្រូវមាន `functions = `', !!m);
        if (m) {
            ok(app + ' ៖ `functions` ចង្អុលទៅថតដែលមានពិត',
                fs.existsSync(path.join(ROOT, app, m[1])), m[1]);
        }
    } else {
        ok(app + ' ៖ គ្មាន Function ➜ មិនបង្ខំ `functions` (ទិសផ្ទុយ)', true);
    }

    // គ. Apps Script ៖ ប្រអប់កំណត់ URL មាន ➜ connect-src ត្រូវអនុញ្ញាត host នោះ
    const html = read(app + '/index.html');
    if (html.indexOf('script.google.com') !== -1) {
        derived++;
        ok(app + ' ៖ index.html សុំ URL `script.google.com` ➜ `connect-src` ត្រូវអនុញ្ញាតវា',
            directive(csp, 'connect-src').indexOf('https://script.google.com') !== -1);
    } else {
        ok(app + ' ៖ គ្មានប្រអប់ Apps Script ➜ មិនបង្ខំ host នោះ (ទិសផ្ទុយ)', true);
    }

    // ឃ. ការវាស់ការឈានដល់ host របស់ SDK (`FIREBASE_SDK_PROBE_URL` ដែល fetch មុនផ្ទុកទំព័រឡើងវិញ) ➜ connect-src ត្រូវអនុញ្ញាត
    //     origin នោះ ⛔ បើ CSP ទប់ ➜ fetch បោះដូចបណ្តាញដាច់ ➜ App **មិនដែលផ្ទុកឡើងវិញ** ➜ SDK មិនស្តារ (ច្រកទ្វារបិទជាប់ស្ងាត់ៗ)
    const probe = /const FIREBASE_SDK_PROBE_URL = '([^']+)'/.exec(read(app + '/app.js'));
    if (probe) {
        derived++;
        const origin = new URL(probe[1]).origin;
        const connect = directive(csp, 'connect-src').split(/\s+/);
        ok(app + ' ៖ App វាស់ `' + origin + '` មុនផ្ទុក SDK ឡើងវិញ ➜ `connect-src` ត្រូវអនុញ្ញាតវា', connect.indexOf(origin) !== -1,
            directive(csp, 'connect-src'));
    } else {
        ok(app + ' ៖ គ្មានការវាស់ host SDK ➜ មិនបង្ខំ (ទិសផ្ទុយ)', true);
    }

    // ង. backend Supabase ៖ App ship adapter (`createSupabaseTransport` · URL ពី Config dynamic) ➜ connect-src ត្រូវអនុញ្ញាត REST (https)
    //     និង Realtime (wss) របស់ `*.supabase.co` ⛔ បើ CSP ទប់ ➜ fetch បោះដូចបណ្តាញដាច់ ➜ adapter ជាប់ «ក្រៅបណ្ដាញ» ជារៀងរហូតលើផលិតកម្ម
    //     ខណៈតេស្តគ្មាន CSP ជោគជ័យ · ទិសផ្ទុយ ៖ App ដែលគ្មាន adapter មិនបង្ខំ
    if (read(app + '/app.js').indexOf('function createSupabaseTransport(') !== -1) {
        derived++;
        const connect = directive(csp, 'connect-src').split(/\s+/);
        ok(app + ' ៖ ship adapter Supabase ➜ `connect-src` អនុញ្ញាត `https://*.supabase.co` និង `wss://*.supabase.co`',
            connect.indexOf('https://*.supabase.co') !== -1 && connect.indexOf('wss://*.supabase.co') !== -1, directive(csp, 'connect-src'));
    } else {
        ok(app + ' ៖ គ្មាន adapter Supabase ➜ មិនបង្ខំ host នោះ (ទិសផ្ទុយ)', true);
    }
});

ok('⛔ ជាន់អប្បបរមា៖ តម្រូវការដេរីវេយ៉ាងតិច ៣ បានបាញ់ពិត', derived >= 3, derived);

// ៤ — meta ៖ រាល់ config ដែលផលិតកម្មអាន ត្រូវមាន checker អាន
//     នេះជាចន្លោះពិតដែល PR #150 បង្ហាញ ៖ ឯកសារ config ដែលគ្មានអ្នកវាស់។
console.log('\n=== ៤. រាល់ config ត្រូវមាន checker អានវា ===');
let toolSrc = '';
fs.readdirSync(TOOLS).filter((f) => f.endsWith('.js') && f !== path.basename(__filename))
    .forEach((f) => { try { toolSrc += fs.readFileSync(path.join(TOOLS, f), 'utf8'); } catch (e) {} });

ok('⛔ ជាន់អប្បបរមា៖ អាន source របស់ audit-tools បាន', toolSrc.length > 50000, toolSrc.length);

found.forEach((rel) => {
    const app = rel.split('/')[0];
    const referenced = rel === 'netlify.toml'
        ? false
        : toolSrc.indexOf(rel) !== -1 || (toolSrc.indexOf("'" + app + "'") !== -1 && toolSrc.indexOf("'netlify.toml'") !== -1);
    ok('config ' + rel + ' ៖ មាន checker យ៉ាងតិច ១ ដែលអានវា', referenced);
});

// ៥ — header cache យូរ (`immutable` · `max-age` ធំ) ត្រូវតែលើឯកសារដែល **ឈ្មោះមាន hash** ប៉ុណ្ណោះ
//     ឈ្មោះគ្មាន hash + `immutable` ➜ ការ deploy ថ្មីមិនដល់ឧបករណ៍ដែលធ្លាប់ទាញវា (HTTP cache រហូតដល់ ១ ឆ្នាំ)
//     ➜ `vendor/zxing_reader.wasm` ចាស់ជួប `zxing-wasm.js` ថ្មី ➜ `LinkError` ➜ iPhone ស្កេនមិនបាន។
//     បញ្ជីឯកសារដេរីវេពីអ្វីដែល App ship ពិត (មិនមែនបញ្ជីរឹង)។
console.log('\n=== ៥. cache យូរ តែលើឯកសារដែលឈ្មោះមាន hash ===');
//     A990 ៖ hash របស់ Vite អាចជាអក្សរតូចសុទ្ធ (`index-mdjtnifm.js`) ➜ ពាក្យ ៨ អក្សរ («error-fallback.js») ញែកដោយឈ្មោះ ៖ ឯកសារដែល App
//     មានស្រាប់ក្នុងកូដ ឬឈ្មោះ chunk ក្នុង `vite.config.mts` = គ្មាន hash · ឈ្មោះដែលកើតពេល build ប៉ុណ្ណោះ = មាន hash។
const HASHED = /[-.]([A-Za-z0-9_-]{8})\.[A-Za-z0-9]+$/;
function isHashedName(rel, ownNames) {
    const base = path.basename(rel);
    const m = HASHED.exec(base);
    if (!m) return false;
    return /[0-9A-Z_]/.test(m[1]) || !ownNames.has(base.replace(/\.[A-Za-z0-9]+$/, ''));
}
//     ⛔ root វាស់ (`dist-audit`) ៖ `ZoeW/` = លទ្ធផល build ➜ `ZoeW/assets/` ខ្លួនវាជាអ្វីដែលត្រូវវិនិច្ឆ័យ មិនមែនភស្តុតាង ៖ ឈ្មោះ App អានពី repo ពិត (`ZOE_REPO_ROOT`)។
function ownNamesOf(app) {
    const names = new Set();
    const scan = (dir, top) => {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        for (const entry of entries) {
            if (!entry.isDirectory()) { names.add(entry.name.replace(/\.[A-Za-z0-9]+$/, '')); continue; }
            if (['node_modules', 'dist', 'dist-audit', 'android', '.netlify'].includes(entry.name) || entry.name.startsWith('lab-') || (top && entry.name === 'assets')) continue;
            scan(path.join(dir, entry.name), false);
        }
    };
    for (const root of new Set([ROOT, process.env.ZOE_REPO_ROOT ? path.resolve(process.env.ZOE_REPO_ROOT) : ROOT])) {
        scan(path.join(root, app), true);
        let viteConfig = '';
        try { viteConfig = fs.readFileSync(path.join(root, app, 'vite.config.mts'), 'utf8'); } catch (e) { /* root វាស់គ្មាន vite.config */ }
        for (const quoted of viteConfig.matchAll(/['"`]([A-Za-z0-9_.-]+)['"`]/g)) names.add(quoted[1]);
    }
    return names;
}
function servedFiles(app) {
    const out = [];
    const skip = new Set(['node_modules', 'android', 'src', 'scripts', 'tests', 'netlify', 'docs', 'dist-audit', 'resources', '.netlify']);
    (function scan(dir, url) {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        for (const entry of entries) {
            if (entry.isDirectory()) {
                if (skip.has(entry.name)) continue;
                if (url === '' && (entry.name === 'public' || entry.name === 'dist')) scan(path.join(dir, entry.name), '');
                else scan(path.join(dir, entry.name), url + '/' + entry.name);
            } else out.push(url + '/' + entry.name);
        }
    })(path.join(ROOT, app), '');
    return [...new Set(out)];
}
function longCacheBlocks(src) {
    const blocks = [];
    const re = /\[\[headers\]\]\s*\n\s*for\s*=\s*"([^"]+)"([\s\S]*?)(?=\n\s*\[\[|$)/g;
    let m;
    while ((m = re.exec(src))) {
        const cc = /Cache-Control\s*=\s*"([^"]*)"/.exec(m[2]);
        if (!cc) continue;
        const maxAge = /max-age\s*=\s*(\d+)/.exec(cc[1]);
        if (/immutable/.test(cc[1]) || (maxAge && Number(maxAge[1]) > 3600)) blocks.push({ pattern: m[1], value: cc[1] });
    }
    return blocks;
}
let hashedAccepted = 0;
EXPECTED.forEach((rel) => {
    const app = rel.split('/')[0];
    const src = read(rel);
    if (!src) return;
    const files = servedFiles(app);
    const ownNames = ownNamesOf(app);
    ok(app + ' ៖ ជាន់អប្បបរមា ៖ រកឯកសារដែល ship ឃើញ', files.length >= 5, files.length);
    for (const b of longCacheBlocks(src)) {
        const re = new RegExp('^' + b.pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
        const matched = files.filter((f) => re.test(f));
        const unhashed = matched.filter((f) => !isHashedName(f, ownNames));
        ok(app + ' ៖ `' + b.pattern + '` (' + b.value + ') ត្រូវតែលើឯកសារដែលឈ្មោះមាន hash',
            !unhashed.length, unhashed.slice(0, 6).join(' · '));
        if (matched.length && !unhashed.length) hashedAccepted += matched.length;
    }
});
// ⛔ ទិសផ្ទុយ ៖ asset ដែលមាន hash (Vite `/assets/*`) ត្រូវតែទទួល cache យូរបាន (អ្នកកំណត់ hash មិនតឹងពេក)
ok('ទិសផ្ទុយ ៖ ឯកសារដែលមាន hash ទទួល cache យូរបាន (យ៉ាងតិច ១)', hashedAccepted >= 1, hashedAccepted);
ok('ទិសផ្ទុយ ៖ អ្នកកំណត់ hash ៖ `index-Px_7oZO9.js` មាន · `zxing_reader.wasm` · `icon-192.png` · `error-reporting.js` គ្មាន',
    isHashedName('/assets/index-Px_7oZO9.js', new Set()) && !isHashedName('/vendor/zxing_reader.wasm', new Set()) &&
    !isHashedName('/icon-192.png', new Set()) && !isHashedName('/error-reporting.js', new Set()));
ok('ទិសផ្ទុយ ៖ hash អក្សរតូចសុទ្ធ ៖ `index-mdjtnifm.js` មាន · `error-fallback.js` ដែល App មានស្រាប់ គ្មាន',
    isHashedName('/assets/index-mdjtnifm.js', new Set(['index', 'error-fallback'])) && !isHashedName('/assets/error-fallback.js', new Set(['index', 'error-fallback'])));

// ៦ — header សុវត្ថិភាពលើគ្រប់ទំព័រ ៖ ⛔ មុននេះគ្មាន checker ណាវាស់វាទេ ➜ ការលុប `frame-ancestors` (clickjacking ផ្ទាំង admin) ·
//     `nosniff` · HSTS ដោយចៃដន្យ រអិលកាត់ស្ងាត់ៗ។ សិទ្ធិកាមេរ៉ាដេរីវេពីកូដ ship (`getUserMedia`) ➜ App ដែលមិនប្រើ ត្រូវបិទ។
console.log('\n=== ៦. header សុវត្ថិភាពលើគ្រប់ទំព័រ (`/*`) ===');
function globalHeaders(src) {
    const m = /for\s*=\s*"\/\*"\s*\n\s*\[headers\.values\]([\s\S]*?)(?=\n\s*\[\[|$)/.exec(src);
    const out = {};
    if (!m) return out;
    for (const line of m[1].split('\n')) {
        const kv = /^\s*([A-Za-z-]+)\s*=\s*"(.*)"\s*$/.exec(line);
        if (kv) out[kv[1].toLowerCase()] = kv[2];
    }
    return out;
}
function usesCamera(app) {
    return usesApi(app, /getUserMedia\s*\(/);
}

function usesGeolocation(app) {
    return usesApi(app, /navigator\.geolocation\b/);
}

function usesApi(app, re) {
    let hit = false;
    (function scan(dir) {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        for (const e of entries) {
            if (hit || e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist' || e.name.startsWith('dist-')) continue;
            const full = path.join(dir, e.name);
            if (e.isDirectory()) scan(full);
            else if (/\.(js|ts|tsx)$/.test(e.name)) {
                let text = '';
                try { text = fs.readFileSync(full, 'utf8'); } catch (readError) { continue; }
                if (re.test(text)) hit = true;
            }
        }
    })(path.join(ROOT, app));
    return hit;
}
let headerApps = 0;
EXPECTED.forEach((rel) => {
    const app = rel.split('/')[0];
    const h = globalHeaders(read(rel));
    if (Object.keys(h).length) headerApps++;
    const csp = h['content-security-policy'] || '';
    const hsts = /max-age=(\d+)/.exec(h['strict-transport-security'] || '');
    const scriptSrc = (/script-src([^;]*)/.exec(csp) || ['', ''])[1];
    ok(app + ' ៖ X-Frame-Options DENY + CSP frame-ancestors \'none\' (clickjacking)', h['x-frame-options'] === 'DENY' && /frame-ancestors 'none'/.test(csp), h['x-frame-options']);
    ok(app + ' ៖ CSP default-src/base-uri/form-action \'self\' · object-src \'none\'',
        /default-src 'self'/.test(csp) && /base-uri 'self'/.test(csp) && /form-action 'self'/.test(csp) && /object-src 'none'/.test(csp));
    ok(app + ' ៖ script-src គ្មាន \'unsafe-inline\' · \'unsafe-eval\'', scriptSrc.length > 0 && !/'unsafe-inline'|'unsafe-eval'/.test(scriptSrc), scriptSrc.trim());
    ok(app + ' ៖ X-Content-Type-Options nosniff', h['x-content-type-options'] === 'nosniff');
    ok(app + ' ៖ HSTS ≥ ១ ឆ្នាំ', !!hsts && Number(hsts[1]) >= 31536000, h['strict-transport-security']);
    ok(app + ' ៖ Referrer-Policy មិនបញ្ជូន path/query ឆ្លង origin', /^(strict-origin-when-cross-origin|strict-origin|same-origin|no-referrer)$/.test(h['referrer-policy'] || ''), h['referrer-policy']);
    ok(app + ' ៖ Cross-Origin-Opener-Policy same-origin (បំបែក window ពីទំព័រឆ្លង origin)', h['cross-origin-opener-policy'] === 'same-origin', h['cross-origin-opener-policy']);
    const pp = h['permissions-policy'] || '';
    const camera = usesCamera(app);
    const geo = usesGeolocation(app);
    ok(app + ' ៖ Permissions-Policy បិទ microphone · payment · កាមេរ៉ា ' + (camera ? '(self) ព្រោះ App ស្កេន' : '() ព្រោះ App មិនប្រើ')
        + ' · geolocation ' + (geo ? '(self) ព្រោះរូប Sign មានកូអរដោនេ' : '() ព្រោះ App មិនប្រើ'),
        /microphone=\(\)/.test(pp) && pp.indexOf(geo ? 'geolocation=(self)' : 'geolocation=()') !== -1 && /payment=\(\)/.test(pp)
        && pp.indexOf(camera ? 'camera=(self)' : 'camera=()') !== -1, pp);
});
EXPECTED.forEach((rel) => {
    const src = read(rel);
    const app = rel.split('/')[0];
    const omitKeys = (src.match(/^\s*SECRETS_SCAN_OMIT_KEYS\s*=\s*"([^"]*)"/m) || [])[1];
    ok(app + ' ៖ ⛔ មិនបិទការស្កេន secret របស់ Netlify (`SECRETS_SCAN_ENABLED` · `SECRETS_SCAN_OMIT_PATHS` · `SECRETS_SCAN_SMART_DETECTION_ENABLED`)',
        !/SECRETS_SCAN_ENABLED|SECRETS_SCAN_OMIT_PATHS|SECRETS_SCAN_SMART_DETECTION/.test(src), rel);
    ok(app + ' ៖ ⛔ `SECRETS_SCAN_OMIT_KEYS` លើកលែងតែ `SUPABASE_URL` (URL សាធារណៈ · មិនមែន secret)',
        omitKeys === undefined || omitKeys === 'SUPABASE_URL', omitKeys);
    const routeFile = [app + '/src/platform/zto-palm-route.ts', app + '/app.js'].find((f) => fs.existsSync(path.join(ROOT, f))) || app + '/src/platform/zto-palm-route.ts';
    const edge = fs.existsSync(path.join(ROOT, routeFile)) && /ZTO_PALM_EDGE_ORIGIN = ztoPalmEdgeOriginFromEnv\(typeof __ZTO_PALM_EDGE_ORIGIN__ === 'string' \? __ZTO_PALM_EDGE_ORIGIN__ : ''\)/.test(read(routeFile));
    if (app === 'ZoeW') ok('ZoeW ៖ ជាន់អប្បបរមា ៖ រក origin ZTO Palm ពី env ឃើញក្នុង `' + routeFile + '`', edge, routeFile);
    if (edge) {
        ok(app + ' ៖ bundle មាន origin ZTO Palm ពី env `SUPABASE_URL` (A712) ➜ Netlify ស្កេនឃើញតម្លៃ ហើយ build ធ្លាក់ ➜ ត្រូវ `SECRETS_SCAN_OMIT_KEYS = "SUPABASE_URL"` ក្នុង `[build.environment]`',
            omitKeys === 'SUPABASE_URL' && /\[build\.environment\][^\[]*SECRETS_SCAN_OMIT_KEYS/.test(src), omitKeys);
    }
});
ok('⛔ ជាន់អប្បបរមា ៖ រក header `/*` ឃើញក្នុង App ទាំង ' + EXPECTED.length, headerApps === EXPECTED.length, headerApps);

console.log('');
console.log(fail ? ('❌ ធ្លាក់ ' + fail + ' (ok ' + pass + ')') : ('✅ គ្មានបញ្ហា — ok ' + pass));
process.exit(fail ? 1 : 0);
