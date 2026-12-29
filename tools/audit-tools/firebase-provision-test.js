'use strict';

// ⛔ អ្នកយាមរបស់ `tools/firebase-provision/` (ឧបករណ៍បង្កើតអតិថិជនថ្មីលើ Firebase)។
//
// ឧបករណ៍នោះប៉ះ **Project ផលិតកម្មរបស់អតិថិជន** (Rules · sign-up · គណនី) ➜ កំហុសតែមួយ = ទិន្នន័យ
// អតិថិជនបើកចំហ។ ការវាស់ ៖
//   ក. កិច្ចសន្យាឆ្លងឯកសារ (គ្មាន dependency) ៖ អ៊ីមែល ↔ `siteCodeFromEmail()` ពិតរបស់ Function ZTO ·
//      Project ID ↔ `PROJECT_ID_RE` ពិត · Setup Link ↔ `decodeSetupPayload()` ពិតរបស់ ZoeW (គ្មាន DSN) ·
//      .cmd ASCII+CRLF · pin កំណែ · លេខក្នុង README ដេរីវេពីកូដ
//   ខ. ឥរិយាបថ ៖ CLI ពិត + `firebase-tools` ពិត (កំណែ pin) ទល់នឹង Google ក្លែងលើ **HTTPS** (CA ពី openssl ➜
//      `NODE_EXTRA_CA_CERTS`) ➜ ផ្លូវ token ពិតរបស់ firebase-tools (refresh ➜ Bearer) ត្រូវរត់ ⛔ មិនមែន
//      `Bearer owner` ដែល firebase-tools ផ្ញើលើ http:// ។ Google ក្លែងមាន **ស្ថានភាព** (sign-up · rules ·
//      updateMask · API បិទ/បើក) ➜ ការសរសេរដែលមិនចូលពិត លេចជាការវាស់ធ្លាក់
//   គ. mutation លើ tool ពិត ➜ សេណារីយ៉ូត្រូវក្រហម
// ⛔ គ្មាន dependency/openssl ➜ SKIP (ឬ PARTIAL) · `FBPROVISION_STRICT=1` ➜ FAIL (ដូច emu/*)។

process.exitCode = 1;

const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const http = require('http');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.FBPROVISION_APP_DIR ? path.resolve(process.env.FBPROVISION_APP_DIR) : path.resolve(__dirname, '../..');
const REPO = process.env.ZOE_REPO_ROOT ? path.resolve(process.env.ZOE_REPO_ROOT) : path.resolve(__dirname, '../..');
const STRICT = process.env.FBPROVISION_STRICT === '1';
const TOOL = path.join(ROOT, 'tools', 'firebase-provision');
const DEPS_DIRS = [process.env.FBPROVISION_DEPS_DIR, path.join(TOOL, 'node_modules'),
    path.join(REPO, 'tools', 'firebase-provision', 'node_modules')].filter(Boolean);
const RUN_TIMEOUT_MS = 90 * 1000;

let pass = 0;
let fail = 0;
function ok(label, condition, detail) {
    if (condition) {
        console.log('   ok    ' + label);
        pass += 1;
    } else {
        console.log('   FAIL  ' + label + (detail === undefined ? '' : '  ➜ ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400)));
        fail += 1;
    }
}

function read(rel) {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
}

function sliceFn(src, name) {
    const start = src.indexOf('function ' + name + '(');
    if (start === -1) return '';
    let i = src.indexOf('{', start);
    let depth = 0;
    let inStr = null;
    let prev = '';
    for (; i < src.length; i += 1) {
        const c = src[i];
        if (inStr) {
            if (c === inStr && prev !== '\\') inStr = null;
        } else if (c === '"' || c === "'" || c === '`') inStr = c;
        else if (c === '{') depth += 1;
        else if (c === '}') {
            depth -= 1;
            if (depth === 0) return src.slice(start, i + 1).replace(/^export\s+/, '');
        }
        prev = prev === '\\' ? '' : c;
    }
    return '';
}

// readProjectEntries() ពិតរបស់ Function ZTO (និង constant ដែលវាប្រើ) ➜ វាស់ថាធាតុ FIREBASE_PROJECT_IDS ដែលឧបករណ៍ណែនាំ ចងសាខាពិត
function projectEntriesParser() {
    const src = read('ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
    const fn = sliceFn(src, 'readProjectEntries');
    const names = ['PROJECT_ID_RE', 'PROJECT_ID_MAX', 'PROJECT_BRANCHES_MAX', 'LIST_SITE_CODE_RE'];
    const values = names.map((name) => (src.match(new RegExp('^const ' + name + ' = ([^\\n]+);$', 'm')) || [])[1]);
    if (!fn || values.some((value) => !value)) return null;
    const context = vm.createContext({});
    vm.runInContext(names.map((name, i) => 'const ' + name + ' = ' + values[i] + ';').join('\n') + '\n' + fn
        + '\nthis.readProjectEntries = readProjectEntries;', context);
    return context.readProjectEntries;
}

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
function khmerNumber(n) {
    return String(n).replace(/[0-9]/g, (d) => KHMER_DIGITS[Number(d)]);
}

function isAscii(text) {
    return /^[\x09\x0a\x0d\x20-\x7e]*$/.test(String(text));
}

// ── ក. កិច្ចសន្យាឆ្លងឯកសារ ─────────────────────────────────────────────────────────────

function staticContract() {
    console.log('\n── ក. កិច្ចសន្យាឆ្លងឯកសារ ──');
    const files = ['provision.js', 'firebase-api.js', 'package.json', 'package-lock.json', 'README-KH.md',
        'setup.cmd', 'new-customer.cmd', 'deploy-rules.cmd'];
    const missing = files.filter((f) => !fs.existsSync(path.join(TOOL, f)));
    ok('ឯកសាររបស់ឧបករណ៍មានគ្រប់ (' + files.length + ')', missing.length === 0, missing);
    if (missing.indexOf('provision.js') !== -1 || missing.indexOf('firebase-api.js') !== -1) return null;

    let pkg = null;
    let lock = null;
    try { pkg = JSON.parse(read('tools/firebase-provision/package.json')); } catch (e) { pkg = null; }
    try { lock = JSON.parse(read('tools/firebase-provision/package-lock.json')); } catch (e) { lock = null; }
    const pin = pkg && pkg.dependencies && pkg.dependencies['firebase-tools'];
    ok('firebase-tools ត្រូវ pin កំណែពិតប្រាកដ (គ្មាន ^/~) ➜ function ខាងក្នុងដែលឧបករណ៍ប្រើ មិនប្តូរស្ងាត់ៗ',
        typeof pin === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(pin), pin);
    ok('package-lock ៖ root ស្នើ pin ដដែល និងដំឡើងកំណែដដែល',
        !!lock && lock.packages && lock.packages[''] && lock.packages[''].dependencies
        && lock.packages[''].dependencies['firebase-tools'] === pin
        && lock.packages['node_modules/firebase-tools'] && lock.packages['node_modules/firebase-tools'].version === pin);
    ok('engines.node ស្របនឹង locked dependencies និង lock root', !!pkg && pkg.engines
        && pkg.engines.node === '^22.22.2 || ^24.15.0 || ^26.0.0'
        && !!lock && !!lock.packages && !!lock.packages[''] && !!lock.packages[''].engines
        && lock.packages[''].engines.node === pkg.engines.node);

    ['setup.cmd', 'new-customer.cmd', 'deploy-rules.cmd'].forEach((name) => {
        const raw = fs.readFileSync(path.join(TOOL, name), 'latin1');
        const lines = raw.split('\n');
        const crlf = lines.slice(0, -1).every((l) => l.endsWith('\r')) && lines[lines.length - 1] === '';
        ok(name + ' ៖ ASCII សុទ្ធ + CRLF (cmd.exe)', isAscii(raw) && crlf);
        ok(name + ' ៖ រត់ពីថតរបស់ខ្លួន (cd /d "%~dp0")', raw.indexOf('cd /d "%~dp0"') !== -1);
    });
    const setupCmd = read('tools/firebase-provision/setup.cmd');
    ok('setup.cmd ដំឡើងតាម lock (npm ci) ហើយ Login តាម firebase-tools',
        /npm ci --ignore-scripts/.test(setupCmd) && /provision\.js login/.test(setupCmd));

    let tool;
    try {
        tool = require(path.join(TOOL, 'provision.js'));
    } catch (e) {
        ok('provision.js ផ្ទុកបានដោយគ្មាន firebase-tools (ការផ្ទុកយឺត)', false, e.message);
        return null;
    }
    ok('provision.js ផ្ទុកបានដោយគ្មាន firebase-tools (ការផ្ទុកយឺត)', true);

    const fnSrc = read('ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs');
    const fnPrefix = (fnSrc.match(/const SITE_EMAIL_PREFIX_DEFAULT = '([a-z0-9-]+)';/) || [])[1];
    const fnProjectRe = (fnSrc.match(/const PROJECT_ID_RE = (\/[^\n]+\/);/) || [])[1];
    const fnProjectMax = Number((fnSrc.match(/const PROJECT_ID_MAX = ([0-9]+);/) || [])[1]);
    const siteFn = sliceFn(fnSrc, 'siteCodeFromEmail');
    ok('Function ZTO ៖ រកឃើញ prefix · PROJECT_ID_RE · PROJECT_ID_MAX · siteCodeFromEmail()',
        !!fnPrefix && !!fnProjectRe && fnProjectMax > 0 && !!siteFn);
    const parseEntries = projectEntriesParser();
    const unbound = parseEntries ? parseEntries({ FIREBASE_PROJECT_IDS: 'zoew-881859' }) : null;
    const bound = parseEntries ? parseEntries({ FIREBASE_PROJECT_IDS: 'zoew-881859:881859' }) : null;
    ok('Function ZTO ៖ readProjectEntries() ពិតរត់បាន ➜ Project ID ទទេមិនចងសាខា · «Project ID:សាខា» ចង',
        !!unbound && !!bound && !unbound.branches['zoew-881859'] && JSON.stringify(bound.branches['zoew-881859']) === '["881859"]',
        { unbound, bound });
    ok('prefix អ៊ីមែលលំនាំដើមរបស់ឧបករណ៍ = SITE_EMAIL_PREFIX_DEFAULT របស់ Function', tool.EMAIL_PREFIX_DEFAULT === fnPrefix,
        tool.EMAIL_PREFIX_DEFAULT + ' ≠ ' + fnPrefix);
    if (siteFn && fnProjectRe) {
        const ctx = vm.createContext({});
        vm.runInContext(siteFn + '; this.siteCodeFromEmail = siteCodeFromEmail; this.PROJECT_ID_RE = ' + fnProjectRe + ';', ctx);
        const branches = ['881859', '7700', '0', '12345678901234567890123456789012'];
        const derived = branches.map((b) => ctx.siteCodeFromEmail(tool.userEmail('sok', fnPrefix, b), fnPrefix));
        ok('អ៊ីមែលដែលឧបករណ៍បង្កើត ➜ Function ដេរីវេលេខសាខាដដែល (siteCodeFromEmail ពិត)',
            JSON.stringify(derived) === JSON.stringify(branches), derived);
        const custom = ctx.siteCodeFromEmail(tool.userEmail('chan', 'abc-9', '4242'), 'abc-9');
        ok('ទិសដដែលលើ prefix ផ្ទាល់ខ្លួន (ZTO_SITE_EMAIL_PREFIX)', custom === '4242', custom);
        const full = tool.userEmail('Dara@ZOEW7700.com', fnPrefix, '881859');
        ok('អ៊ីមែលពេញរក្សាសាខារបស់វា (មិនបង្ខំសាខា --branch)', ctx.siteCodeFromEmail(full, fnPrefix) === '7700', full);
        const ids = ['881859', '7700', '12345678901234567890123'].map((b) => tool.derivedProjectId(b))
            .concat([tool.suffixedProjectId('zoew-881859'), tool.suffixedProjectId('zoew-123456789012345678901234567')]);
        ok('Project ID ដែលឧបករណ៍បង្កើត ឆ្លង PROJECT_ID_RE របស់ឧបករណ៍ និងរបស់ Function (FIREBASE_PROJECT_IDS)',
            ids.every((id) => (tool.PROJECT_ID_RE.test(id) || id.length > 30) && (id.length > 30 || ctx.PROJECT_ID_RE.test(id)))
            && tool.PROJECT_ID_RE.test(ids[3]) && tool.PROJECT_ID_RE.test(ids[4]) && ctx.PROJECT_ID_RE.test(ids[4]), ids);
    }
    const GCP_NAME_RE = /^[A-Za-z0-9 '!-]{4,30}$/;
    const names = ['1', '881859', '12345678901234567890123456789012'].map((b) => tool.defaultDisplayName(b));
    ok('ឈ្មោះ Project លំនាំដើមឆ្លងច្បាប់ Google (អក្សរ · លេខ · ដកឃ្លា · - \' ! · ៤–៣០ តួ) សូម្បីសាខា ៣២ ខ្ទង់',
        names.every((n) => GCP_NAME_RE.test(n) && tool.displayNameIsValid(n)), names);
    ok('--name ដែល Google បដិសេធ (_ · . · វែងពេក) ➜ ឧបករណ៍បដិសេធមុនហៅ Google',
        ['Shop_1', 'Shop.1', 'x'.repeat(31), 'abc'].every((n) => !tool.displayNameIsValid(n)));
    let badName = false;
    try { tool.userEmail('bad name', 'zoew', '1'); } catch (e) { badName = true; }
    let noBranch = false;
    try { tool.userEmail('sok', 'zoew', ''); } catch (e) { noBranch = true; }
    ok('ឈ្មោះអ្នកប្រើខុសទម្រង់ ឬគ្មានសាខា ➜ បដិសេធ (មិនបង្កើតអ៊ីមែលចម្លែក)', badName && noBranch);

    const readme = read('tools/firebase-provision/README-KH.md');
    ok('README ៖ ពិដាន Project ID របស់ Function (' + fnProjectMax + ') ដេរីវេពីកូដពិត',
        fnProjectMax > 0 && readme.indexOf('**' + khmerNumber(fnProjectMax) + '** Project ID') !== -1);
    ok('README ៖ ប្រវែងពាក្យសម្ងាត់ (' + tool.PASSWORD_LENGTH + ') ដេរីវេពីកូដពិត',
        readme.indexOf('ចៃដន្យ ' + khmerNumber(tool.PASSWORD_LENGTH) + ' តួ') !== -1
        && readme.indexOf('(' + khmerNumber(tool.PASSWORD_LENGTH) + ' តួ ·') !== -1);
    const pw = Array.from({ length: 50 }, () => tool.generatePassword());
    ok('ពាក្យសម្ងាត់ ៖ ប្រវែង · តួអក្សរ · មិនស្ទួន',
        pw.every((p) => p.length === tool.PASSWORD_LENGTH && [...p].every((c) => tool.PASSWORD_ALPHABET.indexOf(c) !== -1))
        && new Set(pw).size === pw.length);

    ok('Rules លំនាំដើម = firebase-database.rules.json របស់ repo',
        path.resolve(tool.DEFAULT_RULES_FILE) === path.resolve(ROOT, 'firebase-database.rules.json')
        && fs.existsSync(tool.DEFAULT_RULES_FILE), tool.DEFAULT_RULES_FILE);
    let rules = null;
    try { rules = tool.readRulesFile(tool.DEFAULT_RULES_FILE); } catch (e) { rules = null; }
    const artifactText = read('firebase-database.rules.min.json');
    ok('Rules លំនាំដើម ៖ ឧបករណ៍ផ្ញើ firebase-database.rules.min.json (ឯកសារ Publish) មិនមែនប្រភពអានបានទេ',
        !!rules && !!artifactText && rules.text === artifactText && path.resolve(rules.file) === path.resolve(ROOT, 'firebase-database.rules.min.json')
        && rules.canonical === tool.canonicalJson(JSON.parse(artifactText)), rules && rules.file);
    const staleDir = tempDir('zoe-provision-stale-');
    try {
        const staleTool = path.join(staleDir, 'tools', 'firebase-provision'), scripts = path.join(staleDir, 'supabase', 'scripts');
        fs.mkdirSync(staleTool, { recursive: true }); fs.mkdirSync(scripts, { recursive: true });
        ['provision.js', 'firebase-api.js'].forEach((f) => fs.copyFileSync(path.join(TOOL, f), path.join(staleTool, f)));
        ['rtdb-rules-artifact.cjs', 'rtdb-canonical-key.cjs'].forEach((f) => fs.copyFileSync(path.join(ROOT, 'supabase', 'scripts', f), path.join(scripts, f)));
        const source = read('firebase-database.rules.json');
        const staleSource = source.replace(/\bauth\s*!=\s*null\b/, 'auth === null');
        if (staleSource === source) throw new Error('stale-artifact control did not change the source');
        fs.writeFileSync(path.join(staleDir, 'firebase-database.rules.json'), staleSource);
        fs.writeFileSync(path.join(staleDir, 'firebase-database.rules.min.json'), artifactText || '');
        const copyTool = require(path.join(staleTool, 'provision.js'));
        let staleError = null;
        try { copyTool.readRulesFile(copyTool.DEFAULT_RULES_FILE); } catch (e) { staleError = e; }
        ok('artifact ចាស់ (ប្រភពប្តូរ) ➜ ឧបករណ៍បដិសេធមុនផ្ញើ (UsageError)', !!staleError && /stale or invalid/.test(staleError.message), staleError && staleError.message);
        fs.writeFileSync(path.join(staleDir, 'firebase-database.rules.json'), source);
        fs.unlinkSync(path.join(staleDir, 'firebase-database.rules.min.json'));
        let missingError = null;
        try { copyTool.readRulesFile(copyTool.DEFAULT_RULES_FILE); } catch (e) { missingError = e; }
        ok('គ្មាន artifact ➜ ឧបករណ៍បដិសេធ (មិនផ្ញើប្រភពធំ)', !!missingError && /publish file/.test(missingError.message), missingError && missingError.message);
        const big = path.join(staleDir, 'big.rules.json');
        fs.writeFileSync(big, JSON.stringify({ rules: { '.read': false, '.write': false, x: { '.validate': "'" + 'a'.repeat(require(path.join(ROOT, 'supabase', 'scripts', 'rtdb-rules-artifact.cjs')).RULES_PUBLISH_MAX_BYTES) + "' !== ''" } } }));
        let bigError = null;
        try { copyTool.readRulesFile(big); } catch (e) { bigError = e; }
        ok('--rules ផ្ទាល់ខ្លួនធំលើសដែន Publish ➜ បដិសេធ', !!bigError && /larger than/.test(bigError.message), bigError && bigError.message);
    } catch (e) {
        ok('ការវាស់ artifact ចាស់/ធំ រត់បាន', false, e.message);
    } finally {
        fs.rmSync(staleDir, { recursive: true, force: true });
    }
    const node = rules ? tool.signedInReadNode(rules) : '';
    ok('node សម្រាប់វាស់ «អានក្រោយ Login» ដេរីវេពី rules ពិត (.read មាន auth != null)',
        !!node && /\bauth\s*!=\s*null\b/.test(String(rules.parsed.rules[node]['.read'])), node);

    const zoewSrc = read('ZoeW/app.js') || read('ZoeW/src/features/config.ts');
    const keysLine = (zoewSrc.match(/const FIREBASE_CONFIG_KEYS = (\[[^\]]+\]);/) || [])[1];
    const decodeFn = sliceFn(zoewSrc, 'decodeSetupPayload');
    ok('ZoeW ៖ រកឃើញ FIREBASE_CONFIG_KEYS · decodeSetupPayload()', !!keysLine && !!decodeFn);
    if (keysLine && decodeFn) {
        const ctx = vm.createContext({ atob: (s) => Buffer.from(s, 'base64').toString('binary'), escape, URL });
        vm.runInContext(decodeFn + '\nthis.decode = decodeSetupPayload; this.KEYS = ' + keysLine + ';', ctx);
        ok('វាល config ដែលឧបករណ៍ចេញ = FIREBASE_CONFIG_KEYS របស់ ZoeW',
            JSON.stringify(Array.from(ctx.KEYS)) === JSON.stringify(tool.FIREBASE_CONFIG_KEYS));
        const cfg = tool.pickConfig({ apiKey: 'AIza+/=x', authDomain: 'zoew-881859.firebaseapp.com', projectId: 'zoew-881859',
            appId: '1:1:web:a', storageBucket: 'b', messagingSenderId: '1', locationId: 'asia', extra: 'x' },
        'https://zoew-881859-default-rtdb.asia-southeast1.firebasedatabase.app');
        ok('pickConfig ៖ ដកវាលក្រៅបញ្ជី ហើយដាក់ databaseURL ពី Database ពិត',
            !('locationId' in cfg) && !('extra' in cfg) && /firebasedatabase\.app$/.test(cfg.databaseURL));
        const link = tool.buildSetupLink('https://zoew.example.app', cfg);
        let decoded = null;
        try { decoded = ctx.decode(new URL(link).searchParams.get('setup')); } catch (e) { decoded = { error: e.message }; }
        ok('Setup Link របស់ឧបករណ៍ ➜ decodeSetupPayload() ពិតរបស់ ZoeW ផ្តល់ config ដដែល (គ្មាន DSN)',
            !!decoded && JSON.stringify(cfg) === JSON.stringify(decoded), decoded);
        ok('Setup Link ចាប់ផ្តើមដោយ URL របស់ App + /?setup=', link.indexOf('https://zoew.example.app/?setup=') === 0);
        ok('ឧបករណ៍គ្មានជម្រើស DSN (ការសម្រេចម្ចាស់ ៖ កំហុសទៅតែ APP_DSN)', !('sentryDsnIsValid' in tool) && tool.buildSetupLink.length === 2, Object.keys(tool));
    }
    let badUrl = false;
    try { tool.normalizeAppUrl('http://insecure.example'); } catch (e) { badUrl = true; }
    ok('App URL ត្រូវជា https (Setup Link មិនដឹក config តាម http)', badUrl && tool.normalizeAppUrl('https://x.app///') === 'https://x.app');
    return { tool, rules };
}

// ── ខ. Google ក្លែង (HTTPS · មានស្ថានភាព) ─────────────────────────────────────────────────

function makeTls(dir) {
    const run = (args) => cp.spawnSync('openssl', args, { cwd: dir, encoding: 'utf8', timeout: 30000 });
    const steps = [
        ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=zoe-provision-test-ca'],
        ['req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', 'srv.key', '-out', 'srv.csr', '-subj', '/CN=127.0.0.1']
    ];
    for (const args of steps) {
        const r = run(args);
        if (r.error || r.status !== 0) return null;
    }
    fs.writeFileSync(path.join(dir, 'ext.cnf'), 'subjectAltName=IP:127.0.0.1,DNS:localhost\n');
    const r = run(['x509', '-req', '-in', 'srv.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'srv.crt', '-days', '2', '-extfile', 'ext.cnf']);
    if (r.error || r.status !== 0) return null;
    return {
        caFile: path.join(dir, 'ca.crt'),
        key: fs.readFileSync(path.join(dir, 'srv.key')),
        cert: fs.readFileSync(path.join(dir, 'srv.crt'))
    };
}

function getPath(obj, key) {
    return key.split('.').reduce((cur, p) => (cur && typeof cur === 'object' ? cur[p] : undefined), obj);
}
function setPath(obj, key, value) {
    const parts = key.split('.');
    let cur = obj;
    parts.slice(0, -1).forEach((p) => {
        if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
        cur = cur[p];
    });
    cur[parts[parts.length - 1]] = value;
}

function defaultAuthConfig() {
    return {
        signIn: { email: { enabled: false, passwordRequired: true } },
        client: { permissions: { disabledUserSignup: false, disabledUserDeletion: false } },
        emailPrivacyConfig: { enableImprovedEmailPrivacy: false },
        authorizedDomains: ['localhost']
    };
}

function createFake(tls) {
    const F = {
        knobs: {
            pollsBeforeDone: 1, authInitOnCreate: true, ignoreMask: new Set(), rejectMask: new Set(), failOnce: [],
            neverFinishCreate: false, createConflictButCreates: false, signUpStatus: 0, servicesEnabledOnCreate: false
        },
        log: [], tokens: new Set(), tokenRequests: [], ops: {}, opSeq: 0, projects: {}, idTokens: new Map(),
        servers: [], sockets: new Set(), seq: 1000
    };

    function newProject(id, owner) {
        const n = String(++F.seq);
        F.projects[id] = {
            id: id, owner: owner, number: n, firebase: false,
            services: F.knobs.servicesEnabledOnCreate ? { 'firebasedatabase.googleapis.com': true, 'identitytoolkit.googleapis.com': true } : {},
            apps: [], instances: {}, defaultDb: '',
            auth: { initialized: F.knobs.authInitOnCreate, config: defaultAuthConfig() },
            users: {}, apiKey: 'AIzaFake' + crypto.randomBytes(8).toString('hex')
        };
        return F.projects[id];
    }

    function newOp(response, never) {
        const name = 'operations/op' + (++F.opSeq);
        F.ops[name] = { polls: 0, response: response, never: !!never };
        return { name: name };
    }

    function send(res, status, body, type) {
        const text = type === 'text' ? String(body) : JSON.stringify(body === undefined ? {} : body);
        res.writeHead(status, { 'content-type': type === 'text' ? 'application/json; charset=utf-8' : 'application/json' });
        res.end(text);
    }
    function err(res, status, message, extra) {
        send(res, status, { error: Object.assign({ code: status, message: message, status: extra || '' }) });
    }

    function authed(req) {
        const h = String(req.headers.authorization || '');
        return h.startsWith('Bearer ') && F.tokens.has(h.slice(7));
    }

    function takeFailOnce(method, pathname) {
        const i = F.knobs.failOnce.findIndex((f) => f.method === method && f.re.test(pathname));
        if (i === -1) return 0;
        const status = F.knobs.failOnce[i].status;
        F.knobs.failOnce.splice(i, 1);
        return status;
    }

    function projectByApiKey(key) {
        return Object.values(F.projects).find((p) => p.apiKey === key) || null;
    }

    function publicAuth(res, action, key, body) {
        const p = projectByApiKey(key);
        if (!p) return err(res, 400, 'API_KEY_INVALID');
        const cfg = p.auth.config;
        if (action === 'signUp' && F.knobs.signUpStatus) return err(res, F.knobs.signUpStatus, 'INTERNAL_ERROR');
        if (!p.auth.initialized || !cfg.signIn.email.enabled) return err(res, 400, 'OPERATION_NOT_ALLOWED');
        const email = String(body.email || '').toLowerCase();
        if (action === 'signUp') {
            if (cfg.client.permissions.disabledUserSignup) return err(res, 400, 'ADMIN_ONLY_OPERATION');
            if (p.users[email]) return err(res, 400, 'EMAIL_EXISTS');
            const localId = 'u' + (++F.seq);
            p.users[email] = { localId: localId, password: String(body.password || ''), viaPublicSignUp: true };
            const token = 'idt-' + p.id + '-' + localId + '-' + crypto.randomBytes(4).toString('hex');
            F.idTokens.set(token, p.id);
            return send(res, 200, { localId: localId, email: email, idToken: token });
        }
        const u = p.users[email];
        if (!u || u.password !== String(body.password || '')) return err(res, 400, 'INVALID_LOGIN_CREDENTIALS');
        const token = 'idt-' + p.id + '-' + u.localId + '-' + crypto.randomBytes(4).toString('hex');
        F.idTokens.set(token, p.id);
        return send(res, 200, { localId: u.localId, email: email, idToken: token, registered: true });
    }

    function evalRule(rule, authedUser) {
        if (rule === true) return true;
        if (typeof rule !== 'string') return false;
        if (rule.trim() === 'true') return true;
        return /\bauth\s*!=\s*null\b/.test(rule) ? authedUser : false;
    }

    function startDb(p, name) {
        const db = { name: name, rules: '{"rules":{".read":false,".write":false}}', puts: [], reads: [], policy: null, policyPuts: [], beforePolicyPut: null, policyReadStatus: 0, losePolicyReply: false, afterPolicyPut: null };
        const policyEtag = () => db.policy === null ? 'null_etag' : crypto.createHash('sha1').update(JSON.stringify(db.policy)).digest('base64');
        const srv = https.createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
            let body = '';
            req.on('data', (c) => { body += c; });
            req.on('end', () => {
                const u = new URL(req.url, 'https://x');
                F.log.push({ host: 'db:' + name, method: req.method, path: u.pathname + u.search, auth: String(req.headers.authorization || '') });
                if (u.pathname === '/.settings/rules.json') {
                    if (!authed(req)) return err(res, 401, 'Unauthorized request.');
                    if (req.method === 'GET') return send(res, 200, db.rules, 'text');
                    if (req.method === 'PUT') {
                        try { JSON.parse(body); } catch (e) { return send(res, 400, { error: 'Parse error' }); }
                        const dry = u.searchParams.get('dryRun') === 'true';
                        db.puts.push({ dry: dry, text: body });
                        if (!dry) db.rules = body;
                        return send(res, 200, { status: 'ok' });
                    }
                }
                if (u.pathname === '/zoew_restore_policy/shop.json') {
                    if (!authed(req)) return err(res, 401, 'Unauthorized request.');
                    if (req.method === 'GET') {
                        if (db.policyReadStatus) return err(res, db.policyReadStatus, 'backend error');
                        const headers = { 'content-type': 'application/json' };
                        if (String(req.headers['x-firebase-etag'] || '') === 'true') headers.etag = policyEtag();
                        res.writeHead(200, headers);
                        return res.end(JSON.stringify(db.policy));
                    }
                    if (req.method === 'PUT') {
                        if (typeof db.beforePolicyPut === 'function') { const hook = db.beforePolicyPut; db.beforePolicyPut = null; hook(); }
                        const ifMatch = String(req.headers['if-match'] || '');
                        db.policyPuts.push({ ifMatch: ifMatch });
                        if (req.headers['if-match'] !== undefined && ifMatch !== policyEtag()) {
                            res.writeHead(412, { 'content-type': 'application/json', etag: policyEtag() });
                            return res.end(JSON.stringify({ error: 'ETag mismatch.' }));
                        }
                        try { db.policy = JSON.parse(body); } catch (e) { return send(res, 400, { error: 'Invalid data; couldn\'t parse JSON object.' }); }
                        if (db.afterPolicyPut) { const change = db.afterPolicyPut; db.afterPolicyPut = null; change(); }
                        if (db.losePolicyReply) { db.losePolicyReply = false; return err(res, 500, 'reply lost after the write'); }
                        return send(res, 200, db.policy);
                    }
                }
                if (req.method === 'GET' && /\.json$/.test(u.pathname)) {
                    const node = decodeURIComponent(u.pathname.slice(1, -5));
                    const token = u.searchParams.get('auth') || '';
                    const admin = authed(req);
                    const user = !!token && F.idTokens.get(token) === p.id;
                    db.reads.push({ node: node, admin: admin, user: user });
                    let parsed = null;
                    try { parsed = JSON.parse(db.rules); } catch (e) { parsed = null; }
                    const top = parsed && parsed.rules ? parsed.rules : {};
                    const allowed = admin || evalRule(top['.read'], user) || (!!node && top[node] && evalRule(top[node]['.read'], user));
                    return allowed ? send(res, 200, null) : send(res, 401, { error: 'Permission denied' });
                }
                return err(res, 404, 'not found');
            });
        });
        srv.on('connection', (s) => { F.sockets.add(s); s.on('close', () => F.sockets.delete(s)); });
        F.servers.push(srv);
        return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => {
            db.url = 'https://127.0.0.1:' + srv.address().port;
            resolve(db);
        }));
    }

    async function route(req, res, body, u) {
        const m = req.method;
        const p = u.pathname;
        let hit;
        if (m === 'POST' && p === '/oauth2/v3/token') {
            const rt = (body.match(/name="refresh_token"\r\n\r\n([^\r\n]+)/) || [])[1] || '';
            F.tokenRequests.push(rt);
            if (rt !== 'RT-OWNER') return send(res, 400, { error: 'invalid_grant' });
            const at = 'AT-' + crypto.randomBytes(6).toString('hex');
            F.tokens.add(at);
            return send(res, 200, { access_token: at, expires_in: 3600, token_type: 'Bearer', scope: 'https://www.googleapis.com/auth/cloud-platform' });
        }
        let json = {};
        try { json = body ? JSON.parse(body) : {}; } catch (e) { json = {}; }
        if (m === 'POST' && (hit = p.match(/^\/v1\/accounts:(signUp|signInWithPassword)$/))) {
            return publicAuth(res, hit[1], u.searchParams.get('key') || '', json);
        }
        if (!authed(req)) return err(res, 401, 'Request had invalid authentication credentials.', 'UNAUTHENTICATED');
        const forced = takeFailOnce(m, p);
        if (forced) return err(res, forced, 'injected failure', 'UNAVAILABLE');

        if ((hit = p.match(/^\/v1(beta1)?\/(operations\/[^/]+)$/)) && m === 'GET') {
            const op = F.ops[hit[2]];
            if (!op) return err(res, 404, 'no op');
            op.polls += 1;
            if (op.never || op.polls < F.knobs.pollsBeforeDone) return send(res, 200, { name: hit[2], done: false });
            return send(res, 200, { name: hit[2], done: true, response: op.response });
        }
        if (m === 'POST' && p === '/v1/projects') {
            const id = json.projectId;
            if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(String(id || '')) || !/^[A-Za-z0-9 '!-]{4,30}$/.test(String(json.name || ''))) {
                return err(res, 400, 'Request contains an invalid argument.', 'INVALID_ARGUMENT');
            }
            if (F.projects[id]) return err(res, 409, 'Requested entity already exists', 'ALREADY_EXISTS');
            const proj = newProject(id, 'owner');
            proj.displayName = json.name;
            if (F.knobs.createConflictButCreates) {
                F.knobs.createConflictButCreates = false;
                return err(res, 409, 'Requested entity already exists', 'ALREADY_EXISTS');
            }
            return send(res, 200, newOp({ projectId: id, name: json.name, lifecycleState: 'ACTIVE' }, F.knobs.neverFinishCreate));
        }
        if (m === 'GET' && (hit = p.match(/^\/v1\/projects\/([^/:]+)$/))) {
            const proj = F.projects[hit[1]];
            if (!proj || proj.owner !== 'owner') return err(res, 403, 'The caller does not have permission', 'PERMISSION_DENIED');
            return send(res, 200, { projectId: proj.id, projectNumber: proj.number, lifecycleState: 'ACTIVE', name: proj.displayName || proj.id });
        }
        const pid = (p.match(/^\/v1(?:beta1)?\/projects\/([^/:]+)/) || [])[1]
            || (p.match(/^\/admin\/v2\/projects\/([^/]+)/) || [])[1]
            || (p.match(/^\/v1beta\/projects\/([^/]+)/) || [])[1];
        const proj = pid && pid !== '-' ? F.projects[pid] : null;
        if (pid && pid !== '-' && (!proj || proj.owner !== 'owner')) return err(res, 403, 'The caller does not have permission', 'PERMISSION_DENIED');

        if (m === 'GET' && /^\/v1beta1\/projects\/[^/:]+$/.test(p)) {
            if (!proj.firebase) return err(res, 404, 'Firebase project not found', 'NOT_FOUND');
            return send(res, 200, { projectId: proj.id, projectNumber: proj.number, displayName: proj.displayName,
                resources: proj.defaultDb ? { realtimeDatabaseInstance: proj.defaultDb } : {} });
        }
        if (m === 'POST' && /^\/v1beta1\/projects\/[^/:]+:addFirebase$/.test(p)) {
            if (proj.firebase) return err(res, 409, 'already exists', 'ALREADY_EXISTS');
            proj.firebase = true;
            return send(res, 200, newOp({ projectId: proj.id, projectNumber: proj.number }));
        }
        if ((hit = p.match(/^\/v1\/projects\/[^/]+\/services\/([^/:]+)(:enable)?$/))) {
            if (m === 'POST' && hit[2]) {
                proj.services[hit[1]] = true;
                return send(res, 200, { name: 'operations/noop', done: true });
            }
            if (m === 'GET' && !hit[2]) return send(res, 200, { name: hit[1], state: proj.services[hit[1]] ? 'ENABLED' : 'DISABLED' });
        }
        if (/^\/v1beta1\/projects\/[^/]+\/webApps$/.test(p)) {
            if (!proj.firebase) return err(res, 404, 'Firebase project not found', 'NOT_FOUND');
            if (m === 'GET') return send(res, 200, proj.apps.length ? { apps: proj.apps } : {});
            if (m === 'POST') {
                const app = { name: 'projects/' + proj.id + '/webApps/x', appId: '1:' + proj.number + ':web:' + crypto.randomBytes(6).toString('hex'),
                    displayName: json.displayName, projectId: proj.id, platform: 'WEB' };
                proj.apps.push(app);
                return send(res, 200, newOp(app));
            }
        }
        if (m === 'GET' && (hit = p.match(/^\/v1beta1\/projects\/-\/webApps\/([^/]+)\/config$/))) {
            const owner = Object.values(F.projects).find((x) => x.apps.some((a) => a.appId === hit[1]));
            if (!owner) return err(res, 404, 'app not found');
            const cfg = { projectId: owner.id, appId: hit[1], storageBucket: owner.id + '.firebasestorage.app', locationId: 'asia-southeast1',
                apiKey: owner.apiKey, authDomain: owner.id + '.firebaseapp.com', messagingSenderId: owner.number };
            if (owner.defaultDb) cfg.databaseURL = owner.instances[owner.defaultDb].url;
            return send(res, 200, cfg);
        }
        if (/^\/v1beta\//.test(p)) {
            if (!proj.services['firebasedatabase.googleapis.com']) return err(res, 403, 'Firebase Realtime Database Management API has not been used in project', 'PERMISSION_DENIED');
            if (m === 'POST' && (hit = p.match(/^\/v1beta\/projects\/[^/]+\/locations\/([^/]+)\/instances$/))) {
                const name = u.searchParams.get('databaseId');
                if (['us-central1', 'europe-west1', 'asia-southeast1'].indexOf(hit[1]) === -1) return err(res, 400, 'bad location');
                const isDefault = String(json.type || '').toUpperCase() === 'DEFAULT_DATABASE';
                const conflict = !!proj.instances[name] || (isDefault && !!proj.defaultDb);
                if (u.searchParams.get('validateOnly') === 'true') {
                    return conflict ? send(res, 400, { error: { code: 400, message: 'taken', details: [{ metadata: {} }] } }) : send(res, 200, {});
                }
                if (conflict) return err(res, 400, 'Instance already exists', 'FAILED_PRECONDITION');
                const db = await startDb(proj, name);
                proj.instances[name] = db;
                db.location = hit[1];
                if (isDefault) proj.defaultDb = name;
                return send(res, 200, { name: 'projects/' + proj.number + '/locations/' + hit[1] + '/instances/' + name,
                    project: 'projects/' + proj.number, databaseUrl: db.url, type: 'DEFAULT_DATABASE', state: 'ACTIVE' });
            }
            if (m === 'GET' && (hit = p.match(/^\/v1beta\/projects\/[^/]+\/locations\/-\/instances\/([^/]+)$/))) {
                const db = proj.instances[hit[1]];
                if (!db) return err(res, 404, 'not found', 'NOT_FOUND');
                return send(res, 200, { name: 'projects/' + proj.number + '/locations/' + db.location + '/instances/' + db.name,
                    project: 'projects/' + proj.number, databaseUrl: db.url, type: 'DEFAULT_DATABASE', state: 'ACTIVE' });
            }
        }
        if (/^\/admin\/v2\/projects\/[^/]+\/config$/.test(p)) {
            if (!proj.services['identitytoolkit.googleapis.com']) return err(res, 403, 'Identity Toolkit API has not been used in project', 'PERMISSION_DENIED');
            if (String(req.headers['x-goog-user-project'] || '') !== proj.id) return err(res, 403, 'quota project required', 'PERMISSION_DENIED');
            if (!proj.auth.initialized) return err(res, 404, 'CONFIGURATION_NOT_FOUND', 'NOT_FOUND');
            if (m === 'GET') return send(res, 200, proj.auth.config);
            if (m === 'PATCH') {
                const mask = String(u.searchParams.get('updateMask') || u.searchParams.get('update_mask') || '').split(',').filter(Boolean);
                if (mask.some((key) => F.knobs.rejectMask.has(key))) return err(res, 400, 'INVALID_CONFIG : field not supported', 'INVALID_ARGUMENT');
                mask.forEach((key) => {
                    if (F.knobs.ignoreMask.has(key)) return;
                    const v = getPath(json, key);
                    setPath(proj.auth.config, key, v === undefined ? false : v);
                });
                return send(res, 200, proj.auth.config);
            }
        }
        if (m === 'POST' && p === '/v1alpha/firebase:provisionFirebaseApp') {
            const target = F.projects[String(json.parent || '').replace(/^projects\//, '')];
            if (!target || target.owner !== 'owner') return err(res, 403, 'denied');
            target.auth.initialized = true;
            if (json.firebaseAuthInput && json.firebaseAuthInput.emailAuthProviderMode === 'PROVIDER_ENABLED') target.auth.config.signIn.email.enabled = true;
            F.provisionCalls = (F.provisionCalls || 0) + 1;
            return send(res, 200, newOp({ appId: json.appNamespace }));
        }
        if ((hit = p.match(/^\/v1\/projects\/[^/]+\/accounts(:query|:update|:delete)?$/)) && m === 'POST') {
            if (!proj.services['identitytoolkit.googleapis.com']) return err(res, 403, 'Identity Toolkit API disabled');
            const action = hit[1] || '';
            if (!action) {
                const email = String(json.email || '').toLowerCase();
                if (proj.users[email]) return err(res, 400, 'EMAIL_EXISTS');
                if (String(json.password || '').length < 6) return err(res, 400, 'WEAK_PASSWORD : Password should be at least 6 characters');
                const localId = 'u' + (++F.seq);
                proj.users[email] = { localId: localId, password: String(json.password) };
                return send(res, 200, { localId: localId, email: email });
            }
            const byId = (id) => Object.keys(proj.users).find((e) => proj.users[e].localId === id);
            if (action === ':query') {
                const want = String((json.expression && json.expression[0] && json.expression[0].email) || '').toLowerCase();
                const u2 = proj.users[want];
                return send(res, 200, u2 ? { recordsCount: '1', userInfo: [{ localId: u2.localId, email: want }] } : { recordsCount: '0' });
            }
            const email = byId(json.localId);
            if (!email) return err(res, 400, 'USER_NOT_FOUND');
            if (action === ':update') {
                proj.users[email].password = String(json.password);
                return send(res, 200, { localId: json.localId });
            }
            delete proj.users[email];
            return send(res, 200, {});
        }
        return err(res, 404, 'fake: no route for ' + m + ' ' + p);
    }

    const srv = https.createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
        let body = '';
        req.setEncoding('latin1');
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            const u = new URL(req.url, 'https://x');
            F.log.push({ host: 'api', method: req.method, path: u.pathname + u.search, auth: String(req.headers.authorization || ''),
                userProject: String(req.headers['x-goog-user-project'] || '') });
            Promise.resolve(route(req, res, body, u)).catch((e) => err(res, 500, 'fake crashed: ' + e.message));
        });
    });
    srv.on('connection', (s) => { F.sockets.add(s); s.on('close', () => F.sockets.delete(s)); });
    F.servers.push(srv);
    F.start = () => new Promise((resolve) => srv.listen(0, '127.0.0.1', () => {
        F.base = 'https://127.0.0.1:' + srv.address().port;
        resolve(F);
    }));
    F.stop = () => {
        F.sockets.forEach((s) => s.destroy());
        return Promise.all(F.servers.map((s) => new Promise((r) => s.close(() => r()))));
    };
    F.count = (method, re) => F.log.filter((e) => e.method === method && re.test(e.path)).length;
    return F;
}

function tempDir(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeEnvironment(fake, deps, caFile, loggedIn) {
    const base = tempDir('zoe-provision-');
    const xdg = path.join(base, 'xdg');
    fs.mkdirSync(path.join(xdg, 'configstore'), { recursive: true });
    if (loggedIn !== false) {
        fs.writeFileSync(path.join(xdg, 'configstore', 'firebase-tools.json'), JSON.stringify({
            user: { email: 'owner@example.com' },
            tokens: { refresh_token: 'RT-OWNER', access_token: '', expires_at: 0 },
            usage: false
        }));
    }
    const cwd = path.join(base, 'cwd');
    fs.mkdirSync(cwd);
    return { base: base, xdg: xdg, cwd: cwd, stateDir: path.join(base, 'state'), deps: deps, caFile: caFile, fake: fake };
}

// input ៖ ចម្លើយនៅ Terminal ក្លែង (stdin.isTTY) សម្រាប់សំណួររបស់ឧបករណ៍ ⛔ គ្មាន input ➜ stdin បិទ ដូច CI
function runTool(toolDir, args, env, extra, timeoutMs, input) {
    const asTty = typeof input === 'string';
    if (asTty) fs.writeFileSync(path.join(env.base, 'tty.cjs'), 'process.stdin.isTTY = true;\n');
    return new Promise((resolve) => {
        const childEnv = {
            PATH: process.env.PATH || '',
            HOME: env.base,
            USERPROFILE: env.base,
            XDG_CONFIG_HOME: env.xdg,
            NODE_EXTRA_CA_CERTS: env.caFile,
            NODE_PATH: env.deps,
            ZOE_PROVISION_STATE_DIR: env.stateDir,
            ZOE_PROVISION_API_POLL_MS: '100',
            FIREBASE_API_URL: env.fake.base,
            FIREBASE_RESOURCEMANAGER_URL: env.fake.base,
            FIREBASE_IDENTITY_URL: env.fake.base,
            FIREBASE_RTDB_MANAGEMENT_URL: env.fake.base,
            FIREBASE_SERVICE_USAGE_URL: env.fake.base,
            FIREBASE_TOKEN_URL: env.fake.base
        };
        Object.assign(childEnv, extra || {});
        const started = Date.now();
        const child = cp.spawn(process.execPath, (asTty ? ['-r', path.join(env.base, 'tty.cjs')] : []).concat(path.join(toolDir, 'provision.js'), args),
            { cwd: env.cwd, env: childEnv, stdio: [asTty ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
        if (asTty) child.stdin.end(input);
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (c) => { stdout += c; });
        child.stderr.on('data', (c) => { stderr += c; });
        let killed = false;
        const timer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, timeoutMs || RUN_TIMEOUT_MS);
        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({ code: killed ? null : code, killed: killed, stdout: stdout, stderr: stderr, ms: Date.now() - started });
        });
    });
}

function passwordsFrom(stdout) {
    const out = {};
    String(stdout).split('\n').forEach((line) => {
        const m = line.match(/^\s+(\S+@\S+)\s+password: (\S+)/);
        if (m) out[m[1]] = m[2];
    });
    return out;
}

function stateOf(env, id) {
    try { return JSON.parse(fs.readFileSync(path.join(env.stateDir, id + '.json'), 'utf8')); } catch (e) { return null; }
}

function canonical(v) {
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
    return JSON.stringify(v);
}

function sameRules(text, rulesText) {
    try { return canonical(JSON.parse(text)) === canonical(JSON.parse(rulesText)); } catch (e) { return false; }
}

function securityLine(stdout, name) {
    const line = String(stdout).split('\n').find((l) => l.indexOf('] ' + name) !== -1) || '';
    return (line.match(/\[(OK  |FAIL|WARN|SKIP)\]/) || [])[1] || '';
}

// ── សេណារីយ៉ូ (t = អ្នកកត់ ៖ ok ធម្មតា ឬស្ងាត់ពេលវាស់ mutation) ─────────────────────────────

const NEW_ARGS = ['new', '--branch', '881859', '--user', 'sok,chan', '--app-url', 'https://zoew.example.app', '--restore-mode', 'palm'];

async function scenarioCore(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    fake.knobs.pollsBeforeDone = 3;
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    try {
        const r = await runTool(toolDir, NEW_ARGS, env);
        const all = r.stdout + r.stderr;
        t('ហ.១ new ៖ exit 0 (បង្កើត ➜ វាស់ឆ្លងទាំងអស់)', r.code === 0, r.code + '\n' + all.slice(-1500));
        t('ហ.១ output ទាំងអស់ជា ASCII (cmd.exe)', isAscii(all));
        const proj = fake.projects['zoew-881859'];
        t('ហ.១ Project zoew-881859 · Firebase បើក · បង្កើតតែម្តង', !!proj && proj.firebase && fake.count('POST', /^\/v1\/projects$/) === 1);
        t('ហ.១ API ដែលបិទពីដើម ត្រូវបានបើក (Database · Identity Toolkit)', !!proj
            && proj.services['firebasedatabase.googleapis.com'] === true && proj.services['identitytoolkit.googleapis.com'] === true);
        t('ហ.១ Web App «ZoeW» តែមួយ', !!proj && proj.apps.length === 1 && proj.apps[0].displayName === 'ZoeW');
        const db = proj && proj.defaultDb ? proj.instances[proj.defaultDb] : null;
        t('ហ.១ Database លំនាំដើមនៅ asia-southeast1', !!db && db.location === 'asia-southeast1' && db.name === 'zoew-881859-default-rtdb');
        t('ហ.១ Rules លើ Database = firebase-database.rules.min.json (Publish) របស់ repo', !!db && sameRules(db.rules, ctx.rulesText));
        const cfg = proj ? proj.auth.config : {};
        t('ហ.១ Authentication ៖ Email/Password បើក · sign-up បិទ · delete បិទ · enumeration protection បើក',
            cfg.signIn && cfg.signIn.email.enabled === true && cfg.client.permissions.disabledUserSignup === true
            && cfg.client.permissions.disabledUserDeletion === true && cfg.emailPrivacyConfig.enableImprovedEmailPrivacy === true, cfg);
        const pw = passwordsFrom(r.stdout);
        const emails = Object.keys(pw).sort();
        t('ហ.១ គណនីបុគ្គលិក ២ បង្ហាញជាមួយពាក្យសម្ងាត់', JSON.stringify(emails) === JSON.stringify(['chan@zoew881859.com', 'sok@zoew881859.com']), emails);
        t('ហ.១ ពាក្យសម្ងាត់ដែលបង្ហាញ = ពាក្យសម្ងាត់ពិតលើ server', !!proj && emails.length === 2
            && emails.every((e) => proj.users[e] && proj.users[e].password === pw[e]));
        t('ហ.១ ការវាស់ sign-up សាធារណៈមិនបន្សល់គណនី probe', !!proj && !Object.keys(proj.users).some((e) => /^probe-/.test(e)));
        t('ហ.១ ការវាស់ ៖ sign-up ត្រូវបដិសេធ · rules ដូចគ្នា · អានគ្មាន Login បដិសេធ · Login · អានក្រោយ Login',
            securityLine(r.stdout, 'public sign-up blocked') === 'OK  ' && securityLine(r.stdout, 'database rules') === 'OK  '
            && securityLine(r.stdout, 'anonymous read denied') === 'OK  ' && securityLine(r.stdout, 'signed-in read allowed') === 'OK  '
            && securityLine(r.stdout, 'staff login sok@zoew881859.com') === 'OK  '
            && securityLine(r.stdout, 'auth settings') === 'OK  ' && securityLine(r.stdout, 'e-mail enumeration protection') === 'OK  ');
        const mgmt = fake.log.filter((e) => e.host === 'api' && !/^\/(oauth2|v1\/accounts:)/.test(e.path));
        t('ហ.១ ⛔ ផ្លូវ token ពិតរបស់ firebase-tools ៖ refresh ដោយ RT-OWNER ➜ រាល់ការហៅ management មាន Bearer ដែល token endpoint ចេញ',
            fake.tokenRequests.length >= 1 && fake.tokenRequests.every((rt) => rt === 'RT-OWNER')
            && mgmt.length > 10 && mgmt.every((e) => e.auth.startsWith('Bearer AT-')), mgmt.filter((e) => !e.auth.startsWith('Bearer AT-')).slice(0, 3));
        const adminCfg = fake.log.filter((e) => /^\/admin\/v2\//.test(e.path));
        t('ហ.១ ការហៅ Authentication settings មាន x-goog-user-project ត្រឹមត្រូវ', adminCfg.length >= 2 && adminCfg.every((e) => e.userProject === 'zoew-881859'));
        const st = stateOf(env, 'zoew-881859');
        const stText = st ? JSON.stringify(st) : '';
        t('ហ.១ state ៖ ជំហានទាំងអស់ · អ្នកប្រើ · complete', !!st && st.complete === true
            && ['project', 'firebase', 'apis', 'app', 'database', 'rules', 'auth', 'users'].every((s) => st.steps[s] === true)
            && st.users.length === 2);
        t('ហ.១ ⛔ state មិនផ្ទុកពាក្យសម្ងាត់ ឬ token', !!st && Object.values(pw).every((p) => stText.indexOf(p) === -1)
            && !/AT-|RT-OWNER|password/i.test(stText));
        if (process.platform !== 'win32') {
            const mode = st ? fs.statSync(path.join(env.stateDir, 'zoew-881859.json')).mode & 0o777 : 0;
            t('ហ.១ state mode 600', mode === 0o600, mode.toString(8));
        }
        const link = (r.stdout.match(/Setup Link: (https:\S+)/) || [])[1] || '';
        let decoded = null;
        try { decoded = ctx.decode ? ctx.decode(new URL(link).searchParams.get('setup')) : null; } catch (e) { decoded = null; }
        t('ហ.១ Setup Link ➜ ZoeW decode ៖ apiKey · databaseURL ពិត · គ្មាន DSN', !!decoded && !!proj && decoded.apiKey === proj.apiKey
            && !!db && decoded.databaseURL === db.url && decoded.projectId === 'zoew-881859' && !('dsn' in decoded), decoded);
        const manualAt = r.stdout.indexOf('Still manual:');
        const manual = manualAt === -1 ? '' : r.stdout.slice(manualAt);
        const entries = manual.match(/zoew-881859(?::[^\s,]+)?/g) || [];
        const parseEntries = ctx.readProjectEntries;
        const entriesBind = !!parseEntries && entries.length > 0 && entries.every((entry) => {
            const parsed = parseEntries({ FIREBASE_PROJECT_IDS: entry });
            return parsed.ids.indexOf('zoew-881859') !== -1 && JSON.stringify(parsed.branches['zoew-881859']) === '["881859"]';
        });
        t('ហ.១ កាត «Still manual» ៖ ធាតុ FIREBASE_PROJECT_IDS ដែលណែនាំ ចងសាខា 881859 តាម readProjectEntries() ពិត (មិនមែន Project ID ទទេ) · ប្រាប់ថាត្រូវការសម្រាប់ /detail ផង',
            entriesBind && /FIREBASE_PROJECT_IDS/.test(manual) && /\/detail/.test(manual), { entries, manual: manual.slice(0, 500) });
        const stray = ['firebase-debug.log', 'database-debug.log'].filter((f) => fs.existsSync(path.join(env.cwd, f)) || fs.existsSync(path.join(toolDir, f)));
        t('ហ.១ គ្មាន firebase-debug.log (អាចផ្ទុក token) ក្នុង cwd ឬថតឧបករណ៍', stray.length === 0, stray);

        // show ពីម៉ាស៊ីនដែលគ្មាន state (សាខាមិនស្គាល់) ➜ មិនបោះពុម្ពធាតុ FIREBASE_PROJECT_IDS ដែល readProjectEntries() បដិសេធ
        // (ធាតុខូចមួយ ➜ បញ្ជីទាំងមូលទទេ ➜ បញ្ជី ZTO និងការចងសាខា /detail បិទសម្រាប់អតិថិជនទាំងអស់)
        const statePath = path.join(env.stateDir, 'zoew-881859.json');
        const hadState = fs.existsSync(statePath);
        if (hadState) fs.renameSync(statePath, statePath + '.away');
        let shown = { code: null, stdout: '', stderr: '' }, shownBranch = shown, shownWrong = shown;
        try {
            shown = await runTool(toolDir, ['show', '--project', 'zoew-881859'], env);
            shownBranch = await runTool(toolDir, ['show', '--project', 'zoew-881859', '--branch', '881859'], env);
        } finally {
            if (hadState) fs.renameSync(statePath + '.away', statePath);
        }
        shownWrong = await runTool(toolDir, ['show', '--project', 'zoew-881859', '--branch', '990001'], env);
        const manualOf = (out) => { const at = String(out).indexOf('Still manual:'); return at === -1 ? '' : String(out).slice(at); };
        const entryTokens = (out) => manualOf(out).match(/zoew-881859:[^\s,]*/g) || [];
        const listAccepts = (entry) => !!parseEntries && parseEntries({ FIREBASE_PROJECT_IDS: 'zoew-other1,' + entry }).ids.indexOf('zoew-other1') !== -1;
        const bindsBranch = (entry) => !!parseEntries && JSON.stringify(parseEntries({ FIREBASE_PROJECT_IDS: entry }).branches['zoew-881859']) === '["881859"]';
        t('ហ.១ show គ្មាន state (សាខាមិនស្គាល់) ៖ exit 0 · គ្មានធាតុ «zoew-881859:…» ដែលធ្វើឲ្យ readProjectEntries() បដិសេធបញ្ជីទាំងមូល · WARNING ប្រាប់ --branch · ASCII',
            shown.code === 0 && hadState && !!parseEntries && entryTokens(shown.stdout).every(listAccepts) && /WARNING/.test(manualOf(shown.stdout))
            && /--branch/.test(manualOf(shown.stdout)) && isAscii(shown.stdout + shown.stderr),
            { code: shown.code, tokens: entryTokens(shown.stdout), manual: manualOf(shown.stdout).slice(0, 600) });
        t('ហ.១ show --branch 881859 គ្មាន state ៖ ធាតុដែលណែនាំចងសាខា 881859 តាម readProjectEntries() ពិត',
            shownBranch.code === 0 && entryTokens(shownBranch.stdout).length > 0 && entryTokens(shownBranch.stdout).every(bindsBranch),
            { code: shownBranch.code, tokens: entryTokens(shownBranch.stdout), err: shownBranch.stderr.slice(-300) });
        t('ហ.១ show --branch ផ្សេងពីសាខាក្នុង state ➜ បដិសេធ (exit 2) មិនណែនាំធាតុខុសសាខា',
            shownWrong.code === 2 && entryTokens(shownWrong.stdout).length === 0, { code: shownWrong.code, out: (shownWrong.stdout + shownWrong.stderr).slice(-400) });

        if (!proj || !db) {
            t('ហ.២ ត្រូវការ Project + Database ពីជំហាន ហ.១', false);
            return;
        }
        if (ctx.quick) return;
        const again = await runTool(toolDir, NEW_ARGS, env);
        t('ហ.២ រត់ម្តងទៀត ៖ exit 0 គ្មានការបង្កើតស្ទួន (Project · App · Database · គណនី)', again.code === 0
            && fake.count('POST', /^\/v1\/projects$/) === 1 && proj.apps.length === 1 && Object.keys(proj.instances).length === 1
            && Object.keys(passwordsFrom(again.stdout)).length === 0, again.stdout.slice(-800));

    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function seeded(t, ctx, label, args) {
    const fake = await createFake(ctx.tls).start();
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    const seed = await runTool(ctx.toolDir, args, env);
    const proj = fake.projects['zoew-881859'];
    const db = proj && proj.defaultDb ? proj.instances[proj.defaultDb] : null;
    if (seed.code !== 0 || !proj || !db) t(label + ' ត្រូវការ Project ដែលបង្កើតរួច (new exit 0)', false, seed.stderr + seed.stdout.slice(-500));
    return { fake, env, seed, proj, db, ok: seed.code === 0 && !!proj && !!db,
        done: async () => { await fake.stop(); fs.rmSync(env.base, { recursive: true, force: true }); } };
}

async function scenarioDrift(t, ctx, toolDir) {
    const w = await seeded(t, Object.assign({}, ctx, { toolDir }), 'ហ.៣', ['new', '--branch', '881859', '--user', 'sok', '--restore-mode', 'palm']);
    try {
        if (!w.ok) return;
        const { env, db } = w;
        db.rules = '{"rules":{".read":true,".write":true}}';
        const drift = await runTool(toolDir, ['verify', '--project', 'zoew-881859'], env);
        t('ហ.៣ rules ឃ្លាត (.read true) ➜ verify exit 1 · rules FAIL · អានគ្មាន Login FAIL', drift.code === 1
            && securityLine(drift.stdout, 'database rules') === 'FAIL' && securityLine(drift.stdout, 'anonymous read denied') === 'FAIL', drift.stdout.slice(-900));
        const refused = await runTool(toolDir, ['rules', '--project', 'zoew-881859'], env);
        t('ហ.៣ rules ដោយគ្មាន --yes (non-TTY) ➜ បដិសេធ exit 2 មិនប៉ះ Database', refused.code === 2 && db.rules.indexOf('".read":true') !== -1);
        const dry = await runTool(toolDir, ['rules', '--all', '--dry-run'], env);
        t('ហ.៣ rules --dry-run ៖ exit 0 · ផ្ញើតែ dryRun · rules នៅដដែល', dry.code === 0 && db.puts[db.puts.length - 1].dry === true
            && db.rules.indexOf('".read":true') !== -1, dry.stdout.slice(-500));
        const fixed = await runTool(toolDir, ['rules', '--all', '--yes'], env);
        t('ហ.៣ rules --all --yes ➜ ដំឡើងឡើងវិញ ហើយអានត្រឡប់ស្មើ repo', fixed.code === 0 && sameRules(db.rules, ctx.rulesText), fixed.stdout.slice(-500));
        const clean = await runTool(toolDir, ['verify', '--all'], env);
        t('ហ.៣ verify ក្រោយជួសជុល ➜ exit 0', clean.code === 0, clean.stdout.slice(-900));
    } finally {
        await w.done();
    }
}

async function scenarioRestorePolicy(t, ctx, toolDir) {
    const w = await seeded(t, Object.assign({}, ctx, { toolDir }), 'ហ.៨', ['new', '--branch', '881859', '--user', 'sok', '--restore-mode', 'palm']);
    try {
        if (!w.ok) return;
        const { env, db } = w;
        const origin = new URL(db.url).origin;
        const logOf = () => ((stateOf(env, 'zoew-881859') || {}).restorePolicyLog || []);
        db.policy = null;
        db.policyPuts.length = 0;
        const seededLog = logOf().length;
        const refused = await runTool(toolDir, ['restore-policy', '--project', 'zoew-881859', '--mode', 'palm'], env);
        t('ហ.៨ restore-policy ដោយគ្មាន --yes (non-TTY) ➜ បដិសេធ exit 2 · មិនប៉ះ Database', refused.code === 2 && db.policy === null && db.policyPuts.length === 0);
        for (const bad of [['--mode', 'PALM'], ['--mode', 'manual'], ['--mode', 'palm', '--branch', '99'], ['--mode', 'palm', '--branch', 'abc']]) {
            const r = await runTool(toolDir, ['restore-policy', '--project', 'zoew-881859', '--yes'].concat(bad), env);
            t('ហ.៨ restore-policy ' + bad.join(' ') + ' ➜ exit 2 · មិនប៉ះ Database', r.code === 2 && db.policy === null && db.policyPuts.length === 0, r.stderr + r.stdout.slice(-300));
        }
        const first = await runTool(toolDir, ['restore-policy', '--project', 'zoew-881859', '--mode', 'palm', '--yes'], env);
        t('ហ.៨ restore-policy palm ➜ policy {v:1 · palm · scope = origin Database · branch = សាខា Project · epoch 1} · if-match ETag · អានត្រឡប់ស្មើ',
            first.code === 0 && JSON.stringify(db.policy) === JSON.stringify({ v: 1, mode: 'palm', scope: origin, branch: '881859', epoch: 1 })
            && db.policyPuts.length === 1 && db.policyPuts[0].ifMatch === 'null_etag', { code: first.code, policy: db.policy, puts: db.policyPuts, out: first.stdout.slice(-400) });
        const local = await runTool(toolDir, ['restore-policy', '--project', 'zoew-881859', '--mode', 'local', '--yes'], env);
        t('ហ.៨ restore-policy local ➜ branch ទទេ · epoch 2 (បង្កើន ១ ពីតម្លៃក្នុង Database)', local.code === 0
            && JSON.stringify(db.policy) === JSON.stringify({ v: 1, mode: 'local', scope: origin, branch: '', epoch: 2 }), db.policy);
        db.beforePolicyPut = () => { db.policy = { v: 1, mode: 'cookie', scope: origin, branch: '881859', epoch: 3 }; };
        const raced = await runTool(toolDir, ['restore-policy', '--project', 'zoew-881859', '--mode', 'palm', '--yes'], env);
        t('ហ.៨ ⛔ Admin ផ្សេងកែរវាងការអាន និងការសរសេរ ➜ 412 · exit 1 · policy របស់គេមិនត្រូវសរសេរជាន់',
            raced.code === 1 && db.policy.mode === 'cookie' && db.policy.epoch === 3, { code: raced.code, policy: db.policy, out: raced.stdout.slice(-300) });
        db.policy = { v: 1, mode: 'cookie', scope: 'https://other-project.firebaseio.com', branch: '881859', epoch: 'x' };
        const repaired = await runTool(toolDir, ['restore-policy', '--project', 'zoew-881859', '--mode', 'cookie', '--yes'], env);
        t('ហ.៨ policy ខូច (epoch មិនមែនលេខ · scope ផ្សេង) ➜ សរសេរថ្មីពី epoch 1 · scope = origin Database នេះ', repaired.code === 0
            && JSON.stringify(db.policy) === JSON.stringify({ v: 1, mode: 'cookie', scope: origin, branch: '881859', epoch: 1 }), db.policy);
        const log = logOf().slice(seededLog);
        t('ហ.៨ state កត់ការប្តូរនីមួយៗ (ពី ➜ ទៅ · ពេល) តែការដែលសរសេរបាន', log.length === 3 && log[0].from === null && log[0].to.mode === 'palm'
            && log[1].from.mode === 'palm' && log[1].to.mode === 'local' && log[2].to.mode === 'cookie' && log.every((e) => !Number.isNaN(Date.parse(e.at))), log);
    } finally {
        await w.done();
    }
}

function editState(env, id, change) {
    const file = path.join(env.stateDir, id + '.json');
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    change(state);
    fs.writeFileSync(file, JSON.stringify(state));
}

async function scenarioNewPolicy(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    const base = ['new', '--branch', '881859', '--user', 'sok', '--app-url', 'https://zoew.example.app'];
    const run = (more, input) => runTool(toolDir, base.concat(more || []), env, null, 0, input);
    const forgetStep = () => editState(env, 'zoew-881859', (state) => {
        delete state.steps.restore;
        delete state.restorePolicyLog;
    });
    try {
        for (const [label, more, input] of [['គ្មាន --restore-mode (non-TTY)', []], ['--restore-mode manual', ['--restore-mode', 'manual']],
            ['--restore-mode ទទេ', ['--restore-mode']], ['ឆ្លើយខុសនៅ Terminal', [], 'manual\n']]) {
            const r = await run(more, input);
            t('ហ.៩ new ' + label + ' ➜ exit 2 ប្រាប់របៀបទាំង ៣ · មិនហៅ Google · គ្មាន state', r.code === 2 && /palm/.test(r.stderr) && /cookie/.test(r.stderr) && /local/.test(r.stderr)
                && fake.log.length === 0 && !stateOf(env, 'zoew-881859'), { code: r.code, calls: fake.log.length, err: r.stderr });
            if (!stateOf(env, 'zoew-881859')) continue;
            t('ហ.៩ ត្រូវការ Project ថ្មីសុទ្ធសម្រាប់ជំហានបន្ទាប់', false, 'new បានបង្កើត Project រួចហើយ');
            return;
        }
        const first = await run([], 'cookie\n');
        const proj = fake.projects['zoew-881859'];
        const db = proj && proj.defaultDb ? proj.instances[proj.defaultDb] : null;
        if (!db) { t('ហ.៩ new ដែលឆ្លើយ cookie ➜ បង្កើត Project + Database', false, first.stderr); return; }
        const want = { v: 1, mode: 'cookie', scope: new URL(db.url).origin, branch: '881859', epoch: 1 };
        const same = (value) => JSON.stringify(db.policy) === JSON.stringify(value);
        t('ហ.៩ new សួររបៀប ➜ policy {v:1 · cookie · scope = origin · សាខា · epoch 1} ដោយ ETag របស់ node ទទេ · វាស់ OK', first.code === 0
            && /palm/.test(first.stdout) && same(want) && db.policyPuts.length === 1 && db.policyPuts[0].ifMatch === 'null_etag'
            && securityLine(first.stdout, 'restore policy') === 'OK  ', { code: first.code, policy: db.policy, puts: db.policyPuts, out: first.stdout.slice(-900), err: first.stderr });
        const st = stateOf(env, 'zoew-881859') || { steps: {} };
        t('ហ.៩ state កត់ជំហាន restore និងការប្តូរ (ពីទទេ ➜ cookie)', st.steps.restore === true && Array.isArray(st.restorePolicyLog) && st.restorePolicyLog.length === 1
            && st.restorePolicyLog[0].from === null && st.restorePolicyLog[0].to.mode === 'cookie', st);
        const again = await run();
        t('ហ.៩ រត់ម្តងទៀតគ្មាន flag ➜ exit 0 · មិនសួរ · មិនសរសេរ', again.code === 0 && same(want) && db.policyPuts.length === 1, again.stderr + again.stdout.slice(-400));
        forgetStep();
        const kept = await run(['--restore-mode', 'palm']);
        t('ហ.៩ ⛔ policy មានស្រាប់ក្នុង Database (state បាត់ជំហាន) ➜ រក្សា cookie epoch 1 · គ្មាន PUT · ប្រាប់ថារក្សាទុក', kept.code === 0
            && same(want) && db.policyPuts.length === 1 && /kept/.test(kept.stdout), { code: kept.code, policy: db.policy, puts: db.policyPuts, out: kept.stdout.slice(-900) });
        forgetStep();
        db.policy = null;
        db.afterPolicyPut = () => { db.policy = Object.assign({}, db.policy, { mode: 'local', branch: '' }); };
        const differs = await run(['--restore-mode', 'cookie']);
        t('ហ.៩ អានត្រឡប់មកវិញខុសពីអ្វីដែលសរសេរ ➜ exit 1 · ជំហានមិនរាប់ថាចប់', differs.code === 1 && /read back/.test(differs.stderr) && db.policyPuts.length === 2
            && !(stateOf(env, 'zoew-881859') || { steps: {} }).steps.restore, { code: differs.code, err: differs.stderr });
        db.policy = want;
        db.policyPuts.length = 1;
        if (ctx.quick) return;
        editState(env, 'zoew-881859', (state) => {
            delete state.steps.restore;
            state.restorePolicyLog = [{ at: '2026-01-01T00:00:00.000Z', from: null, to: { mode: 'cookie', branch: '881859', epoch: 1 } }];
        });
        const viaCommand = await run();
        t('ហ.៩ policy ដែល restore-policy ធ្លាប់សរសេរ (មាន log) ➜ មិនតម្រូវ --restore-mode · មិនសរសេរ', viaCommand.code === 0 && same(want) && db.policyPuts.length === 1, viaCommand.stderr);
        forgetStep();
        const older = await run();
        t('ហ.៩ Project ចាស់មិនទាន់មានជំហាននេះ គ្មាន flag (non-TTY) ➜ exit 2 · មិនប៉ះ Database', older.code === 2 && same(want) && db.policyPuts.length === 1, older.stderr);
        const other = { v: 1, mode: 'local', scope: want.scope, branch: '', epoch: 5 };
        db.policy = null;
        db.beforePolicyPut = () => { db.policy = other; };
        const raced = await run(['--restore-mode', 'palm']);
        t('ហ.៩ ⛔ Admin ផ្សេងសរសេររវាងការអាន និងការសរសេរ ➜ 412 · រក្សា policy របស់គេ', raced.code === 0 && same(other) && db.policyPuts.length === 2
            && /kept/.test(raced.stdout), { code: raced.code, policy: db.policy, out: raced.stdout.slice(-600), err: raced.stderr });
        forgetStep();
        db.policy = null;
        db.losePolicyReply = true;
        const lost = await run(['--restore-mode', 'palm']);
        const landed = { v: 1, mode: 'palm', scope: want.scope, branch: '881859', epoch: 1 };
        t('ហ.៩ ចម្លើយបាត់ក្រោយសរសេរចូល ➜ exit 1 · ជំហានមិនរាប់ថាចប់', lost.code === 1 && same(landed) && !(stateOf(env, 'zoew-881859') || { steps: {} }).steps.restore, lost.stderr);
        const resumed = await run(['--restore-mode', 'cookie']);
        t('ហ.៩ រត់ម្តងទៀត ➜ ទទួលស្គាល់ policy ដែលចូលរួច · epoch មិនឡើង · គ្មាន PUT ទី ២', resumed.code === 0 && same(landed) && db.policyPuts.length === 3, { code: resumed.code, policy: db.policy, puts: db.policyPuts.length });
        forgetStep();
        db.policyReadStatus = 500;
        const unread = await run(['--restore-mode', 'cookie']);
        t('ហ.៩ អាន policy មិនបាន ➜ exit 1 · មិនសរសេរទស្សន៍ទាយ', unread.code === 1 && same(landed) && db.policyPuts.length === 3, unread.stderr);
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function scenarioVerifyPolicy(t, ctx, toolDir) {
    const w = await seeded(t, Object.assign({}, ctx, { toolDir }), 'ហ.១០', ['new', '--branch', '881859', '--user', 'sok', '--restore-mode', 'palm']);
    try {
        if (!w.ok) return;
        const { env, db, fake } = w;
        const good = { v: 1, mode: 'palm', scope: new URL(db.url).origin, branch: '881859', epoch: 1 };
        const puts = db.policyPuts.length;
        const verify = async (policy, args) => {
            db.policy = policy;
            const r = await runTool(toolDir, ['verify'].concat(args || ['--project', 'zoew-881859']), env);
            return Object.assign(r, { line: securityLine(r.stdout, 'restore policy'), untouched: db.policyPuts.length === puts && JSON.stringify(db.policy) === JSON.stringify(policy) });
        };
        const missing = await verify(null);
        t('ហ.១០ verify ៖ គ្មាន policy ➜ FAIL · exit 1 · ប្រាប់ពាក្យបញ្ជា restore-policy · មិនសរសេរអ្វី', missing.code === 1 && missing.line === 'FAIL' && missing.untouched
            && /restore-policy --project zoew-881859/.test(missing.stdout), missing.stdout.slice(-900));
        const scope = await verify(Object.assign({}, good, { scope: 'https://other-project.firebaseio.com' }));
        t('ហ.១០ verify ៖ scope របស់ Database ផ្សេង ➜ FAIL · បង្ហាញ scope នោះ · មិនកែ', scope.code === 1 && scope.line === 'FAIL' && scope.untouched
            && /other-project\.firebaseio\.com/.test(scope.stdout), scope.stdout.slice(-900));
        if (ctx.quick) return;
        const slash = await verify(Object.assign({}, good, { scope: good.scope + '/' }));
        t('ហ.១០ verify ៖ scope លើស «/» (App បដិសេធ) ➜ FAIL', slash.code === 1 && slash.line === 'FAIL' && slash.untouched);
        for (const [label, bad] of [['សាខាផ្សេង', Object.assign({}, good, { branch: '99' })], ['mode មិនស្គាល់', Object.assign({}, good, { mode: 'manual' })],
            ['epoch 0', Object.assign({}, good, { epoch: 0 })], ['v 2', Object.assign({}, good, { v: 2 })], ['អក្សរ', 'palm'], ['palm គ្មានសាខា', Object.assign({}, good, { branch: '' })]]) {
            const r = await verify(bad);
            t('ហ.១០ verify ៖ policy មិនត្រូវ (' + label + ') ➜ FAIL · មិនកែ', r.code === 1 && r.line === 'FAIL' && r.untouched, r.stdout.slice(-500));
        }
        const local = await verify({ v: 1, mode: 'local', scope: good.scope, branch: '', epoch: 7 });
        t('ហ.១០ verify ៖ local គ្មានសាខា ➜ OK · exit 0', local.code === 0 && local.line === 'OK  ' && local.untouched, local.stdout.slice(-500));
        db.policyReadStatus = 500;
        const unread = await verify(good);
        t('ហ.១០ verify ៖ អាន policy មិនបាន ➜ WARN · exit 3 (មិនថា «ខ្វះ»)', unread.code === 3 && unread.line === 'WARN' && unread.untouched, unread.stdout.slice(-500));
        db.policyReadStatus = 0;
        const second = await runTool(toolDir, ['new', '--branch', '7700', '--user', 'sok', '--restore-mode', 'local'], env);
        const all = await verify(null, ['--all']);
        const blocks = Object.fromEntries(all.stdout.split(/^== /m).slice(1).map((block) => [block.split(' ')[0], securityLine(block, 'restore policy')]));
        t('ហ.១០ verify --all ➜ ឈ្មោះ Project ដែលខ្វះ policy · Project ដែលត្រូវនៅ OK', second.code === 0 && all.code === 1
            && blocks['zoew-881859'] === 'FAIL' && blocks['zoew-7700'] === 'OK  ' && all.untouched, blocks);
        t('ហ.១០ verify មិនដែលសរសេរលើ policy', fake.log.filter((e) => e.method !== 'GET' && e.path.indexOf('/zoew_restore_policy') === 0).length === puts + 1);
    } finally {
        await w.done();
    }
}

async function scenarioUsers(t, ctx, toolDir) {
    const w = await seeded(t, Object.assign({}, ctx, { toolDir }), 'ហ.៤', ['new', '--branch', '881859', '--user', 'sok,chan', '--restore-mode', 'palm']);
    try {
        if (!w.ok) return;
        const { env, proj } = w;
        const pw = passwordsFrom(w.seed.stdout);
        const noReset = await runTool(toolDir, ['user', '--project', 'zoew-881859', '--user', 'sok'], env);
        t('ហ.៤ user មានរួច ដោយគ្មាន --reset ➜ មិនប្តូរពាក្យសម្ងាត់ (exit 2)', noReset.code === 2 && proj.users['sok@zoew881859.com'].password === pw['sok@zoew881859.com']);
        const reset = await runTool(toolDir, ['user', '--project', 'zoew-881859', '--user', 'sok', '--reset'], env);
        const newPw = passwordsFrom(reset.stdout)['sok@zoew881859.com'];
        t('ហ.៤ user --reset ➜ ពាក្យសម្ងាត់ថ្មីដើរ · ចាស់លែងដើរ', reset.code === 0 && !!newPw && newPw !== pw['sok@zoew881859.com']
            && proj.users['sok@zoew881859.com'].password === newPw, reset.stdout.slice(-600));
        const added = await runTool(toolDir, ['user', '--project', 'zoew-881859', '--user', 'dara'], env);
        t('ហ.៤ user ថ្មី ➜ បង្កើត · Login ដើរ · ចូល state', added.code === 0 && !!proj.users['dara@zoew881859.com']
            && (stateOf(env, 'zoew-881859') || { users: [] }).users.indexOf('dara@zoew881859.com') !== -1, added.stdout.slice(-400));
    } finally {
        await w.done();
    }
}

async function scenarioUnmeasured(t, ctx, toolDir) {
    const w = await seeded(t, Object.assign({}, ctx, { toolDir }), 'ហ.៥', ['new', '--branch', '881859', '--user', 'sok', '--restore-mode', 'palm']);
    try {
        if (!w.ok) return;
        const { env, fake } = w;
        fake.knobs.signUpStatus = 500;
        const unmeasured = await runTool(toolDir, ['verify', '--project', 'zoew-881859'], env);
        t('ហ.៥ sign-up endpoint ធ្លាក់ 500 ➜ «វាស់មិនបាន» exit 3 (មិនមែន 0 ឬ 1)', unmeasured.code === 3
            && securityLine(unmeasured.stdout, 'public sign-up blocked') === 'WARN', unmeasured.stdout.slice(-600));
        fake.knobs.signUpStatus = 0;
    } finally {
        await w.done();
    }
}

async function scenarioNotLoggedIn(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile, false);
    try {
        const r = await runTool(toolDir, ['new', '--branch', '881859', '--user', 'sok', '--restore-mode', 'palm'], env);
        t('ច.១ មិនទាន់ Login ➜ exit 1 ប្រាប់ឲ្យ Login · គ្មានការហៅ Google', r.code === 1 && /Not logged in/.test(r.stderr) && fake.log.length === 0, r.stderr);
        const d = await runTool(toolDir, ['doctor'], env);
        t('ច.១ doctor ៖ ពិនិត្យ library ឆ្លង · រាយថាមិនទាន់ Login (exit 1)', d.code === 1 && /library check  : ok/.test(d.stdout) && /logged in      : NO/.test(d.stdout));
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function scenarioResume(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    fake.knobs.failOnce.push({ method: 'POST', re: /\/webApps$/, status: 400 });
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    try {
        const first = await runTool(toolDir, ['new', '--branch', '7700', '--user', 'sok', '--restore-mode', 'palm'], env);
        const st = stateOf(env, 'zoew-7700');
        t('ឆ.១ ធ្លាក់ត្រង់ Web App ➜ exit 1 · state ចងចាំជំហានមុន (project · firebase · apis)', first.code === 1 && !!st
            && st.steps.project && st.steps.firebase && st.steps.apis && !st.steps.app, first.stderr + first.stdout.slice(-400));
        const second = await runTool(toolDir, ['new', '--branch', '7700', '--user', 'sok', '--restore-mode', 'palm'], env);
        const proj = fake.projects['zoew-7700'];
        t('ឆ.១ រត់ម្តងទៀត ➜ បន្តរហូតចប់ · Project/App តែមួយ', second.code === 0 && fake.count('POST', /^\/v1\/projects$/) === 1
            && !!proj && proj.apps.length === 1, second.stdout.slice(-600));
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function scenarioIds(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    fake.projects['zoew-4242'] = { id: 'zoew-4242', owner: 'other', apps: [], instances: {}, users: {}, auth: { config: defaultAuthConfig() } };
    fake.projects['shop-taken-1'] = { id: 'shop-taken-1', owner: 'other', apps: [], instances: {}, users: {}, auth: { config: defaultAuthConfig() } };
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    try {
        const r = await runTool(toolDir, ['new', '--branch', '4242', '--user', 'sok', '--restore-mode', 'palm'], env);
        const ids = Object.keys(fake.projects).filter((id) => fake.projects[id].owner === 'owner');
        t('ជ.១ ID ដេរីវេមានគេយក ➜ បច្ច័យ ៤ តួ · state ផ្លាស់ឈ្មោះ', r.code === 0 && ids.length === 1 && /^zoew-4242-[a-z0-9]{4}$/.test(ids[0])
            && !!stateOf(env, ids[0]) && !fs.existsSync(path.join(env.stateDir, 'zoew-4242.json')), ids.concat([r.stdout.slice(-400)]));
        const before = fake.log.length;
        const x = await runTool(toolDir, ['new', '--branch', '5555', '--project-id', 'shop-taken-1', '--user', 'sok', '--restore-mode', 'palm'], env);
        const after = fake.log.slice(before);
        t('ជ.២ --project-id មានគេយក ➜ exit 2 · គ្មាន addFirebase/App', x.code === 2 && !after.some((e) => /addFirebase|webApps/.test(e.path)), x.stderr);
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function scenarioAdopt(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    try {
        const seed = await runTool(toolDir, ['new', '--branch', '1234', '--user', 'sok', '--restore-mode', 'palm'], env);
        fs.rmSync(env.stateDir, { recursive: true, force: true });
        const proj = fake.projects['zoew-1234'];
        const creates = fake.count('POST', /^\/v1\/projects$/);
        if (!proj || !proj.defaultDb) {
            t('ឈ.* ត្រូវការ Project + Database ពីការរត់ដំបូង', false, seed.stderr);
            return;
        }
        const putsBefore = proj.instances[proj.defaultDb].puts.length;
        const refused = await runTool(toolDir, ['new', '--branch', '1234', '--user', 'sok', '--restore-mode', 'palm'], env);
        t('ឈ.១ Project មានស្រាប់ គ្មាន state គ្មាន --adopt ➜ exit 2 · មិនប៉ះ rules', seed.code === 0 && refused.code === 2
            && /--adopt/.test(refused.stderr) && proj.instances[proj.defaultDb].puts.length === putsBefore, refused.stderr);
        const adopted = await runTool(toolDir, ['new', '--branch', '1234', '--adopt', '--restore-mode', 'palm'], env);
        t('ឈ.២ --adopt ➜ exit 0 · មិនបង្កើត Project ថ្មី · Database ដដែល · គណនីចាស់មិនប៉ះ', adopted.code === 0
            && fake.count('POST', /^\/v1\/projects$/) === creates && Object.keys(proj.instances).length === 1
            && Object.keys(passwordsFrom(adopted.stdout)).length === 0, adopted.stdout.slice(-700));
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function scenarioLockdownIgnored(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    fake.knobs.ignoreMask.add('client.permissions.disabledUserSignup');
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    try {
        const r = await runTool(toolDir, ['new', '--branch', '3030', '--user', 'sok', '--restore-mode', 'palm'], env);
        const st = stateOf(env, 'zoew-3030');
        t('ញ.១ server មិនអនុវត្ត disabledUserSignup ➜ ជំហាន auth ធ្លាក់ (did not stick) · គណនីមិនទាន់បង្កើត',
            r.code === 1 && /did not stick/.test(r.stderr) && !!st && !st.steps.auth && !st.steps.users, r.stderr);
        const v = await runTool(toolDir, ['verify', '--project', 'zoew-3030'], env);
        const proj = fake.projects['zoew-3030'];
        t('ញ.២ verify ៖ sign-up សាធារណៈបើក ➜ FAIL · exit 1', v.code === 1 && securityLine(v.stdout, 'public sign-up blocked') === 'FAIL', v.stdout.slice(-700));
        t('ញ.២ គណនី probe ដែលចុះឈ្មោះបាន ត្រូវលុបចោលភ្លាម', !!proj && !Object.keys(proj.users).some((e) => /^probe-/.test(e))
            && fake.count('POST', /accounts:delete$/) >= 1);
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function scenarioSlow(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    fake.knobs.neverFinishCreate = true;
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    try {
        const r = await runTool(toolDir, ['new', '--branch', '6060', '--user', 'sok', '--restore-mode', 'palm'], env, { ZOE_PROVISION_STEP_TIMEOUT_MS: '1500' }, 12000);
        const st = stateOf(env, 'zoew-6060');
        t('ដ.១ ការបង្កើត Project មិនចប់ ➜ tool ចេញក្នុងពិដាន (timed out) · state ចងចាំ pendingProject', r.code === 1 && !r.killed && r.ms < 15000
            && /timed out/.test(r.stderr) && !!st && st.pendingProject === 'zoew-6060', { code: r.code, ms: r.ms, err: r.stderr });
        const stateLock = path.join(env.stateDir, '.provision.lock');
        t('ដ.១ timeout រក្សា local lock សម្រាប់ការផ្ទៀងមុនសង្គ្រោះ', fs.existsSync(stateLock));
        fake.knobs.neverFinishCreate = false;
        const beforeRetry = fake.log.length;
        const blocked = await runTool(toolDir, ['new', '--branch', '6060', '--user', 'sok', '--restore-mode', 'palm'], env);
        t('ដ.១ retry មុនសង្គ្រោះបដិសេធមុន API', blocked.code === 2 && fake.log.length === beforeRetry);
        // child ដើមបាន close ហើយ; server ក្លែងបញ្ជាក់ Project ដែលបង្កើតមុន។ សាកតែការសង្គ្រោះដោយដៃ។
        t('ដ.១ server ក្លែងមាន Project ដើមមុនដោះ lock', !!fake.projects['zoew-6060']);
        if (fs.existsSync(stateLock)) fs.unlinkSync(stateLock);
        const r2 = await runTool(toolDir, ['new', '--branch', '6060', '--user', 'sok', '--restore-mode', 'palm'], env);
        t('ដ.២ ⛔ យឺតតែជោគជ័យ ➜ រត់ម្តងទៀតទទួលស្គាល់ Project ខ្លួនឯង ដោយគ្មាន --adopt · គ្មានការបង្កើតទី ២',
            r2.code === 0 && fake.count('POST', /^\/v1\/projects$/) === 1, r2.stderr + r2.stdout.slice(-500));

        fake.knobs.createConflictButCreates = true;
        const r3 = await runTool(toolDir, ['new', '--branch', '6161', '--user', 'sok', '--restore-mode', 'palm'], env);
        const mine = Object.keys(fake.projects).filter((id) => /^zoew-6161/.test(id));
        t('ដ.៣ ⛔ 409 លើ Project ដែលការហៅរបស់យើងទើបបង្កើត ➜ មិនបោះបង់ហើយបង្កើតទី ២ (zoew-6161-xxxx)', r3.code === 0
            && JSON.stringify(mine) === JSON.stringify(['zoew-6161']), mine);
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

async function scenarioAuthInit(t, ctx, toolDir) {
    const fake = await createFake(ctx.tls).start();
    fake.knobs.authInitOnCreate = false;
    fake.knobs.servicesEnabledOnCreate = true;
    const env = makeEnvironment(fake, ctx.deps, ctx.tls.caFile);
    try {
        const r = await runTool(toolDir, ['new', '--branch', '9090', '--user', 'sok', '--restore-mode', 'palm'], env);
        const proj = fake.projects['zoew-9090'];
        t('ឋ.១ Authentication មិនទាន់ initialize (404) ➜ ផ្លូវ provisioning ផ្លូវការ ➜ PATCH ម្តងទៀត ➜ exit 0',
            r.code === 0 && fake.provisionCalls === 1 && !!proj && proj.auth.config.client.permissions.disabledUserSignup === true, r.stderr + r.stdout.slice(-600));
        fake.knobs.authInitOnCreate = true;
        fake.knobs.rejectMask.add('emailPrivacyConfig.enableImprovedEmailPrivacy');
        const r2 = await runTool(toolDir, ['new', '--branch', '9191', '--user', 'sok', '--restore-mode', 'palm'], env);
        const p2 = fake.projects['zoew-9191'];
        t('ឋ.២ server បដិសេធវាលស្រេចចិត្ត (enumeration protection) ➜ PATCH វាលចាំបាច់ម្តងទៀត ➜ sign-up នៅតែបិទ · exit 0 · រាយ SKIP',
            r2.code === 0 && !!p2 && p2.auth.config.client.permissions.disabledUserSignup === true
            && securityLine(r2.stdout, 'e-mail enumeration protection') === 'SKIP' && securityLine(r2.stdout, 'public sign-up blocked') === 'OK  ',
            r2.stderr + r2.stdout.slice(-700));
    } finally {
        await fake.stop();
        fs.rmSync(env.base, { recursive: true, force: true });
    }
}

// ── គ. mutation ─────────────────────────────────────────────────────────────────────────

const MUTATIONS = [
    { name: 'ដក disabledUserSignup ចេញពី AUTH_LOCKDOWN', file: 'firebase-api.js', from: "    'client.permissions.disabledUserSignup': true,\n", to: '', scenario: 'core' },
    { name: 'sign-up ដែលបើក រាយ ok', file: 'provision.js', from: "add('public sign-up blocked', 'fail', 'ANYONE", to: "add('public sign-up blocked', 'ok', 'ANYONE", scenario: 'lockdown' },
    { name: 'state ផ្ទុកពាក្យសម្ងាត់', file: 'provision.js', from: '    state.complete = true;\n', to: '    state.complete = true;\n    state.lastPasswords = passwords;\n', scenario: 'core' },
    { name: 'មិនដំឡើង rules', file: 'provision.js', from: '            await api.deployRules(state.databaseURL, rules.text, false);\n', to: '', scenario: 'core' },
    { name: 'គ្មាន x-goog-user-project', file: 'firebase-api.js', from: "        headers: { 'x-goog-user-project': projectId },\n        body: nestedPatch", to: '        body: nestedPatch', scenario: 'core' },
    { name: 'យក Project មានស្រាប់ដោយគ្មាន --adopt', file: 'provision.js', from: "if (state.pendingProject !== id && opts.adopt !== true) {", to: 'if (false) {', scenario: 'adopt' },
    { name: 'មិនកត់ pendingProject មុនបង្កើត', file: 'provision.js', from: '        state.pendingProject = id;\n        saveState(state);\n', to: '', scenario: 'slow' },
    { name: 'មិនពិនិត្យ 409 លើ Project ខ្លួនឯង', file: 'provision.js', from: '        if ((await api.cloudProject(id)).accessible) return;\n', to: '', scenario: 'slow' },
    { name: 'អានគ្មាន Login ដែលបើក រាយ ok', file: 'provision.js', from: "else if (res.status === 200) add('anonymous read denied', 'fail'", to: "else if (res.status === 200) add('anonymous read denied', 'ok'", scenario: 'drift' },
    { name: 'គ្មាន requireAuth (token seam)', file: 'firebase-api.js', from: '    await m.requireAuth.requireAuth({ user: account.user, tokens: account.tokens });\n', to: '', scenario: 'core' },
    { name: 'គ្មានពិដានជំហាន', file: 'provision.js', from: "    return api.withDeadline(fn(), STEP_TIMEOUT_MS, 'step \"' + name + '\"');", to: '    return fn();', scenario: 'slow' },
    { name: 'user --reset មិនបាច់ ➜ ប្តូរពាក្យសម្ងាត់គណនីមានស្រាប់', file: 'provision.js', from: '    } else if (opts.reset === true) {', to: '    } else if (true) {', scenario: 'users' },
    { name: 'វាលស្រេចចិត្តត្រូវបដិសេធ ➜ មិន PATCH វាលចាំបាច់ម្តងទៀត', file: 'firebase-api.js', from: '    if (res.status === 400) res = await patchAuthConfig(projectId, AUTH_LOCKDOWN);\n', to: '', scenario: 'authinit' },
    { name: 'Authentication មិនទាន់ initialize ➜ មិនហៅ provisioning', file: 'firebase-api.js', from: '        await initAuth(projectId, appId);\n', to: '', scenario: 'authinit' },
    { name: 'កាតណែនាំ Project ID ទទេក្នុង FIREBASE_PROJECT_IDS (មិនចងសាខា)', file: 'provision.js', from: "    return BRANCH_RE.test(branch) ? state.projectId + ':' + branch : '';", to: '    return state.projectId;', scenario: 'core' },
    { name: 'កាតបោះពុម្ពធាតុ «Project ID:<branch>» ពេលសាខាមិនស្គាល់ (បញ្ជីទាំងមូលត្រូវបដិសេធ)', file: 'provision.js',
        from: "    return BRANCH_RE.test(branch) ? state.projectId + ':' + branch : '';", to: "    return state.projectId + ':' + (branch || '<branch>');", scenario: 'core' },
    { name: 'show មិនអាន --branch', file: 'provision.js', from: "    const branchFlag = flagText(opts, 'branch');", to: "    const branchFlag = '';", scenario: 'core' },
    { name: 'restore-policy សរសេរដោយគ្មាន if-match (ជាន់ការកែរបស់ Admin ផ្សេង)', file: 'firebase-api.js',
        from: "        headers: { 'if-match': etag },", to: '        headers: {},', scenario: 'restore' },
    { name: 'restore-policy មិនបង្កើន epoch', file: 'provision.js',
        from: '    const policy = restorePolicyFor(url, mode, branch, restorePolicyEpoch(current.value) + 1);', to: '    const policy = restorePolicyFor(url, mode, branch, 1);', scenario: 'restore' },
    { name: 'restore-policy scope ជា URL ដើម (មិនមែន origin)', file: 'provision.js',
        from: "    return { v: 1, mode: mode, scope: new URL(databaseUrl).origin,", to: "    return { v: 1, mode: mode, scope: databaseUrl + '/',", scenario: 'restore' },
    { name: 'new សរសេរជាន់ policy ដែលមានស្រាប់', file: 'provision.js', from: '    if (current.value === null) {\n        if (!mode)', to: '    if (mode || current.value === null) {\n        if (!mode)', scenario: 'newpolicy' },
    { name: 'policy មិនប្រៀបធៀបក្រោយអានត្រឡប់មកវិញ', file: 'provision.js', from: 'if (canonicalJson(back.value) !== canonicalJson(policy)) throw', to: 'if (false) throw', scenario: 'newpolicy' },
    { name: 'new មិនតម្រូវរបៀបមុនបង្កើត Project', file: 'provision.js', from: "const restoreMode = flagMode || (policyKnown ? '' : ", to: "const restoreMode = flagMode || (true ? '' : ", scenario: 'newpolicy' },
    { name: 'verify មិនប្រៀបធៀប scope', file: 'provision.js', from: '    if (value.scope !== scope) return', to: '    if (false) return', scenario: 'verifypolicy' },
    { name: 'verify រាយ policy ដែលខ្វះថា ok', file: 'provision.js', from: "return 'missing';", to: "return '';", scenario: 'verifypolicy' }
];

const SCENARIOS = {
    core: scenarioCore, drift: scenarioDrift, users: scenarioUsers, lockdown: scenarioLockdownIgnored, adopt: scenarioAdopt,
    slow: scenarioSlow, authinit: scenarioAuthInit, restore: scenarioRestorePolicy,
    newpolicy: scenarioNewPolicy, verifypolicy: scenarioVerifyPolicy
};
const JOBS = (() => {
    const asked = parseInt(process.env.FBPROVISION_JOBS || '', 10);
    if (Number.isFinite(asked) && asked >= 1) return Math.min(asked, 16);
    return Math.min(6, Math.max(2, os.cpus().length || 2));
})();

// ⛔ រត់ស្របគ្នា (សេណារីយ៉ូនីមួយៗមាន Google ក្លែង · state · port ផ្ទាល់ខ្លួន) តែការអះអាង **ចាក់ចូល ok() តាមលំដាប់ថេរ**
//    ក្រោយចប់ ➜ output មិនប្រែតាមពេល ហើយការពុល ok() របស់ exit-code-integrity គ្របគ្រប់ការអះអាង។
async function pool(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const k = next++;
            out[k] = await fn(items[k], k);
        }
    }));
    return out;
}

async function mutationRound(ctx) {
    console.log('\n── គ. mutation លើ tool ពិត ➜ សេណារីយ៉ូត្រូវក្រហម ──');
    const results = await pool(MUTATIONS, JOBS, async (mut) => {
        const dir = tempDir('zoe-provision-mut-');
        try {
            const toolDir = path.join(dir, 'tools', 'firebase-provision');
            fs.mkdirSync(toolDir, { recursive: true });
            ['provision.js', 'firebase-api.js'].forEach((f) => fs.copyFileSync(path.join(TOOL, f), path.join(toolDir, f)));
            fs.copyFileSync(path.join(ROOT, 'firebase-database.rules.json'), path.join(dir, 'firebase-database.rules.json'));
            fs.copyFileSync(path.join(ROOT, 'firebase-database.rules.min.json'), path.join(dir, 'firebase-database.rules.min.json'));
            fs.mkdirSync(path.join(dir, 'supabase', 'scripts'), { recursive: true });
            ['rtdb-rules-artifact.cjs', 'rtdb-canonical-key.cjs'].forEach((f) => fs.copyFileSync(path.join(ROOT, 'supabase', 'scripts', f), path.join(dir, 'supabase', 'scripts', f)));
            const file = path.join(toolDir, mut.file);
            const src = fs.readFileSync(file, 'utf8');
            if (src.indexOf(mut.from) === -1) return { applied: false, red: 0 };
            fs.writeFileSync(file, src.replace(mut.from, mut.to));
            let red = 0;
            try {
                await SCENARIOS[mut.scenario]((label, cond) => { if (!cond) red += 1; }, Object.assign({}, ctx, { quick: true }), toolDir);
            } catch (e) {
                red += 1;
            }
            return { applied: true, red: red };
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    MUTATIONS.forEach((mut, i) => {
        const r = results[i];
        if (!r.applied) ok('M ' + mut.name + ' ៖ mutation ចុះលើកូដពិត', false, 'រកមិនឃើញអត្ថបទគោលដៅ');
        else ok('M ' + mut.name + ' ➜ ក្រហម (' + r.red + ')', r.red > 0);
    });
}

function skip(reason) {
    if (STRICT) {
        ok('FBPROVISION_STRICT=1 ៖ ' + reason, false);
        return;
    }
    console.log('SKIP — ' + reason + ' (រត់ ៖ npm ci --prefix tools/firebase-provision)');
}

async function checkWatcherContract(deps) {
    const { createRequire } = require('module');
    const installedRequire = createRequire(path.join(deps, 'firebase-tools', 'lib', 'emulator', 'databaseEmulator.js'));
    const chokidar = installedRequire('chokidar');
    const pkg = JSON.parse(read('tools/firebase-provision/package.json'));
    const lock = JSON.parse(read('tools/firebase-provision/package-lock.json'));
    const bracesConsumers = Object.entries(lock.packages).filter(([, value]) =>
        ['dependencies', 'optionalDependencies', 'peerDependencies'].some(field => Object.hasOwn(value[field] || {}, 'braces')));
    ok('CLI graph ៖ គ្មាន braces dependency/override/vendor ដែលលែងមាន consumer',
        !Object.hasOwn(pkg.dependencies || {}, 'braces') && !Object.hasOwn(pkg.overrides || {}, 'braces')
        && bracesConsumers.length === 0 && !Object.keys(lock.packages).some(name => /(?:^|\/)node_modules\/braces$/.test(name))
        && !fs.existsSync(path.join(TOOL, 'vendor', 'braces')), bracesConsumers.map(([name]) => name));
    const temp = tempDir('zoe-cli-watch-');
    for (const name of ['a', 'b', 'c']) { fs.mkdirSync(path.join(temp, name)); fs.writeFileSync(path.join(temp, name, 'file.txt'), 'first'); }
    const observe = async paths => {
        const seen = []; let watcher;
        try {
            await new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('literal watcher timed out')), 5000);
                watcher = chokidar.watch(paths, { ignoreInitial: false });
                watcher.on('add', name => seen.push(path.relative(temp, name).replace(/\\/g, '/')));
                watcher.on('error', error => { clearTimeout(timer); reject(error); });
                watcher.on('ready', () => { clearTimeout(timer); resolve(); });
            });
            return seen.sort();
        } finally { if (watcher) await watcher.close(); }
    };
    try {
        const expected = ['a/file.txt', 'b/file.txt'];
        const selected = await observe(['a', 'b'].map(name => path.join(temp, name, 'file.txt')));
        ok('CLI-resolved chokidar literal paths ពិត ➜ a/b តែប៉ុណ្ណោះ', JSON.stringify(selected) === JSON.stringify(expected), selected);
        const literalGlob = await observe(path.join(temp, '{a,b}', '*.txt'));
        ok('CLI-resolved chokidar ៖ glob string មិនត្រូវបកស្រាយជា paths', literalGlob.length === 0, literalGlob);
        const unintendedSibling = await observe(['a', 'b', 'c'].map(name => path.join(temp, name, 'file.txt')));
        ok('Negative control ៖ c ដែលបញ្ចូលខុសធ្វើឱ្យ a/b-only invariant បរាជ័យ',
            unintendedSibling.includes('c/file.txt') && JSON.stringify(unintendedSibling) !== JSON.stringify(expected), unintendedSibling);
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

async function redirectGuards() {
    const source = read('tools/firebase-provision/firebase-api.js');
    const probe = sliceFn(source, 'probeFetch');
    const deadline = sliceFn(source, 'withDeadline');
    const context = vm.createContext({ fetch, AbortController, setTimeout, clearTimeout, PROBE_TIMEOUT_MS: 3000 });
    vm.runInContext(deadline + '\nasync ' + probe + '\nthis.probe = probeFetch;', context);
    for (const status of [301, 302, 303, 307, 308]) {
        let redirected = 0;
        const target = http.createServer((req, res) => { redirected++; req.resume(); res.end('{}'); });
        await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
        const first = http.createServer((req, res) => {
            req.resume(); res.writeHead(status, { Location: 'http://127.0.0.1:' + target.address().port + '/redirected' }); res.end();
        });
        await new Promise(resolve => first.listen(0, '127.0.0.1', resolve));
        let rejected = false;
        try { await context.probe('http://127.0.0.1:' + first.address().port, { method: 'POST', body: 'synthetic-password-only' }); }
        catch { rejected = true; }
        finally {
            first.closeAllConnections(); target.closeAllConnections();
            await Promise.all([new Promise(resolve => first.close(resolve)), new Promise(resolve => target.close(resolve))]);
        }
        ok('probe HTTP ' + status + ' ៖ មិនបញ្ជូន password/body តាម redirect', rejected && redirected === 0, { rejected, redirected });
    }
    const requests = [];
    class Client {
        constructor(options) { this.options = options; }
        request(options) { requests.push({ owner: this, options }); return Promise.resolve('ok'); }
    }
    const clients = vm.createContext({ load: () => ({ apiv2: { Client } }) });
    const guarded = sliceFn(source, 'guardedClient');
    vm.runInContext(guarded + '\n' + sliceFn(source, 'client') + '\n' + sliceFn(source, 'databaseClient') + '\nthis.apiClient = client; this.dbClient = databaseClient;', clients);
    for (const instance of [clients.apiClient('https://api.example.test', 'v1'), clients.dbClient('https://db.example.test')]) {
        const result = await instance.request({ method: 'POST', redirect: 'follow' });
        const sent = requests.at(-1);
        ok('Firebase admin/DB client ៖ រក្សា context និងហាម redirect ទោះ caller ស្នើ follow', result === 'ok' && sent.owner === instance && sent.options.redirect === 'error');
    }
}

async function partialUserHandoff() {
    const source = read('tools/firebase-provision/provision.js');
    const state = { projectId: 'fixture-project', users: [], pendingUsers: {} };
    const messages = [], saved = [], accounts = new Map();
    let secondFails = true, serial = 0;
    const context = vm.createContext({
        say: line => messages.push(line === undefined ? '' : String(line)),
        saveState: value => saved.push(JSON.stringify(value)),
        generatePassword: () => 'synthetic-ephemeral-' + (++serial),
        api: { createUser: async (_project, email, password) => {
            if (email === 'second@example.test' && secondFails) throw new Error('synthetic network failure');
            if (accounts.has(email)) return { created: false };
            accounts.set(email, password);
            return { created: true };
        } }
    });
    const formatter = sliceFn(source, 'printStaffPasswords');
    vm.runInContext(formatter + '\nasync ' + sliceFn(source, 'stepUsers') + '\nthis.run = stepUsers;', context);
    let failed = false;
    try { await context.run(state, ['first@example.test', 'second@example.test'], {}, []); }
    catch (e) { failed = e.message === 'synthetic network failure'; }
    const firstPassword = accounts.get('first@example.test');
    ok('បង្កើតម្នាក់ជោគជ័យមុនម្នាក់ទៀតធ្លាក់ ផ្តល់ពាក្យសម្ងាត់ដែលបញ្ជាក់រួចភ្លាម', failed && firstPassword && messages.some(line => line.includes('first@example.test') && line.includes('password: ' + firstPassword)));
    ok('ពាក្យសម្ងាត់មិនចូល state ទោះ partial success', saved.every(value => !value.includes('synthetic-ephemeral-')));
    messages.length = 0;
    secondFails = false;
    await context.run(state, ['first@example.test', 'second@example.test'], {}, []);
    ok('retry មិនប្តូរពាក្យសម្ងាត់គណនីដែលបានបង្កើត', accounts.get('first@example.test') === firstPassword && accounts.has('second@example.test'));
    ok('retry ប្រាប់វិធី reset ដោយចេតនា បើបាត់ handoff ចាស់', messages.some(line => line.includes('--user first@example.test --reset')));
    ok('retry បង្ហាញតែពាក្យសម្ងាត់គណនីថ្មី', !messages.some(line => line.includes('password: ' + firstPassword)) && messages.some(line => line.includes('password: ' + accounts.get('second@example.test'))));
    const ambiguous = { projectId: 'fixture-project', users: [], pendingUsers: { 'first@example.test': true } };
    messages.length = 0;
    const notes = [];
    await context.run(ambiguous, ['first@example.test'], {}, notes);
    ok('លទ្ធផលមុនមិនច្បាស់ មិនបង្ហាញ password ដែលមិនបានបញ្ជាក់', !messages.some(line => line.includes('password:')) && accounts.get('first@example.test') === firstPassword && notes.some(line => line.includes('--reset')));
}

(async () => {
    await require('./firebase-provision-state-lock.test.cjs').run(ROOT, ok);
    await partialUserHandoff();
    await redirectGuards();
    const contract = staticContract();
    if (!contract) {
        console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
        process.exit(1);
    }
    const pin = JSON.parse(read('tools/firebase-provision/package.json') || '{}').dependencies || {};
    const deps = DEPS_DIRS.find((d) => {
        try { return JSON.parse(fs.readFileSync(path.join(d, 'firebase-tools', 'package.json'), 'utf8')).version === pin['firebase-tools']; } catch (e) { return false; }
    });
    const tlsDir = tempDir('zoe-provision-tls-');
    try {
        if (!deps) {
            skip('firebase-tools ' + pin['firebase-tools'] + ' មិនទាន់ដំឡើង');
        } else {
            await checkWatcherContract(deps);
            const tls = makeTls(tlsDir);
            if (!tls) {
                skip('openssl មិនមាន (ត្រូវការសម្រាប់ Google ក្លែងលើ HTTPS)');
            } else {
                const zoewSrc = read('ZoeW/app.js') || read('ZoeW/src/features/config.ts');
                const decodeFn = sliceFn(zoewSrc, 'decodeSetupPayload');
                const dctx = vm.createContext({ atob: (s) => Buffer.from(s, 'base64').toString('binary'), escape });
                if (decodeFn) vm.runInContext(decodeFn + '\nthis.decode = decodeSetupPayload;', dctx);
                const ctx = { tls: tls, deps: deps, rulesText: read('firebase-database.rules.min.json'), decode: decodeFn ? dctx.decode : null,
                    readProjectEntries: projectEntriesParser() };
                console.log('\n── ខ. ឥរិយាបថ ៖ CLI ពិត + firebase-tools ' + pin['firebase-tools'] + ' ពិត ទល់ Google ក្លែង (HTTPS) ──');
                const fns = [scenarioCore, scenarioDrift, scenarioUsers, scenarioUnmeasured, scenarioNotLoggedIn, scenarioResume,
                    scenarioIds, scenarioAdopt, scenarioLockdownIgnored, scenarioSlow, scenarioAuthInit, scenarioRestorePolicy,
                    scenarioNewPolicy, scenarioVerifyPolicy];
                const recorded = await pool(fns, JOBS, async (fn) => {
                    const rec = [];
                    try {
                        await fn((label, cond, detail) => rec.push([label, !!cond, detail]), ctx, TOOL);
                    } catch (e) {
                        rec.push([fn.name + ' ៖ រត់ចប់ដោយគ្មាន exception', false, e && e.stack ? e.stack : String(e)]);
                    }
                    return rec;
                });
                recorded.forEach((rec) => rec.forEach(([label, cond, detail]) => ok(label, cond, detail)));
                if (process.env.FBPROVISION_MUTATIONS !== '0') await mutationRound(ctx);
            }
        }
    } finally {
        fs.rmSync(tlsDir, { recursive: true, force: true });
    }
    console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
    process.exit(fail ? 1 : 0);
})().catch((e) => {
    console.error(e && e.stack ? e.stack : e);
    process.exit(1);
});
