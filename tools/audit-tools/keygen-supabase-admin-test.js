// ថ្នាក់ ៖ **ផ្ទាំងអ្នកលក់ «🏪 ហាង Supabase» ក្នុង ZoeKeyGen** — Admin បង្កើតហាង · ចេញកូដអញ្ជើញ/Setup Link · ពន្យារ/បិទហាង ·
// ចេញកូដប្តូរពាក្យសម្ងាត់។ កំហុសតែមួយ = អតិថិជនចុះឈ្មោះមិនបាន (Link ដែល ZoeW បដិសេធ) · ហាងចងសាខាខុស · Secret key លេចចូល Link ·
// ឬកូដអញ្ជើញ/ពាក្យសម្ងាត់នៅសល់លើអេក្រង់ក្រោយចាកចេញ។
//
//   npm ci --prefix supabase
//   M=$(ZOE_MEASURE_ONLY=1 bash tools/audit-tools/run-all.sh | tail -1); (cd "$M" && node tools/audit-tools/keygen-supabase-admin-test.js)
//
// វាស់ ២ ជាន់ ៖
//   ១. ស្នាមភ្ជាប់ (គ្មាន Postgres) ៖ `ZoeKeyGen/app.js` ↔ `ZoeKeyGen/index.html` ↔ migration ពិត (regex សាខា · ប្រវែងឈ្មោះ · ថ្ងៃ ·
//      ម៉ោងកូដ · ឈ្មោះគណនី · កូដកំហុសដែល RPC បោះ ទាំង ២ ទិស) និង ↔ ZoeW (`supabaseKeyIsSecret` · `supabaseUrlIsAllowed` ពី build វាស់)
//      ➜ ZoeKeyGen មិនត្រូវទទួល URL/key ដែល ZoeW បដិសេធ (ឬផ្ទុយមកវិញ)។
//   ២. ឥរិយាបថ ៖ function `sb*` ពិតក្នុង `vm` + DOM ក្លែងដែលដេរីវេពី index.html ពិត ទល់នឹង `supabase-fake-server.js` (JWT ពិត · RPC លើ
//      **Postgres ពិត + migration ពិត**) ៖ Secret key · គណនីមិនមែន Admin · បង្កើតហាង (XSS) ➜ កូដអញ្ជើញក្នុង DB ប្រើចុះឈ្មោះបាន ·
//      Setup Link ដែល **ZoeW ពិត** decode/normalize បាន · សាខាស្ទួន · ពន្យារ · បិទ/បើក · កូដប្តូរពាក្យសម្ងាត់ · JWT ផុត · ចាកចេញពី
//      ZoeKeyGen (**`showLoginModalWithPrefill()` ពិត**) កណ្តាលការងារ ➜ គ្មាន toast/DOM ក្រោយ · `sbAdminReset()` លុបរាល់តម្លៃរសើប។
// ⛔ គ្មាន `supabase/node_modules` (pg · Postgres) ➜ ផ្នែក ២ SKIP (PARTIAL) · `SUPABASE_STRICT=1` ➜ FAIL។
'use strict';

process.exitCode = 1;

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const acorn = require('acorn');
const { keygenLogoutRuntime } = require('./keygen-logout-runtime.cjs');

const ROOT = process.env.KEYGEN_SBADMIN_APP_DIR ? path.resolve(process.env.KEYGEN_SBADMIN_APP_DIR) : path.join(__dirname, '../..');
const REPO = process.env.ZOE_REPO_ROOT ? path.resolve(process.env.ZOE_REPO_ROOT) : path.join(__dirname, '../..');
const STRICT = process.env.SUPABASE_STRICT === '1';
const DEPS_DIRS = [process.env.SUPABASE_DEPS_DIR, path.join(ROOT, 'supabase', 'node_modules'), path.join(REPO, 'supabase', 'node_modules')].filter(Boolean);

let pass = 0;
let fail = 0;
const skipped = [];
function ok(label, condition, detail) {
    if (condition) { console.log('   ok    ' + label); pass++; }
    else { console.log('  FAIL   ' + label + (detail === undefined ? '' : '\n         ' + JSON.stringify(detail).slice(0, 900))); fail++; }
}
function finish() {
    if (skipped.length) console.log('SKIP ' + skipped.join(' · ') + ' (រត់ ៖ npm ci --prefix supabase)');
    console.log('\n' + (fail === 0 ? (skipped.length ? 'PARTIAL PASS (' + pass + '; SKIP ' + skipped.length + ')' : '✅ ជោគជ័យទាំងអស់ ' + pass)
        : '❌ ធ្លាក់ ' + fail + ' (ជោគជ័យ ' + pass + ')'));
    process.exitCode = fail === 0 ? 0 : 1;
}
process.on('unhandledRejection', (e) => { ok('គ្មាន promise ដែលបដិសេធដោយគ្មានអ្នកចាប់', false, String(e && e.stack || e)); });

function readOr(rel) {
    try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
}
const src = readOr('ZoeKeyGen/app.js');
const html = readOr('ZoeKeyGen/index.html');
const zoewView = readOr('ZoeW/app.js');
const migDir = path.join(ROOT, 'supabase', 'migrations');
const migrationFiles = fs.existsSync(migDir) ? fs.readdirSync(migDir).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort() : [];
const migrationSql = migrationFiles.map((f) => fs.readFileSync(path.join(migDir, f), 'utf8')).join('\n;\n');
const configToml = readOr('supabase/config.toml');

function topLevel(source) {
    const out = new Map();
    let ast;
    try { ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'script' }); } catch (e) { return out; }
    for (const node of ast.body) {
        if (node.type === 'FunctionDeclaration' && node.id) out.set(node.id.name, { kind: 'function', text: source.slice(node.start, node.end) });
        if (node.type === 'VariableDeclaration' && node.declarations.length === 1 && node.declarations[0].id.type === 'Identifier') {
            const text = source.slice(node.start, node.end).replace(/^(const|let)\s/, 'var ');
            out.set(node.declarations[0].id.name, { kind: node.kind, text });
        }
    }
    return out;
}
function sliceNested(source, name) {
    const re = new RegExp('(^|\\n)[ \\t]*(?:async\\s+)?function\\s+' + name + '\\s*\\(');
    const m = re.exec(source);
    if (!m) return null;
    const start = m.index + m[1].length;
    let depth = 0;
    let seen = false;
    try {
        for (const t of acorn.tokenizer(source.slice(start), { ecmaVersion: 'latest' })) {
            if (t.type.label === '{' || t.type.label === '${') { depth++; seen = true; }
            else if (t.type.label === '}') { depth--; if (seen && depth === 0) return source.slice(start, start + t.end).trim(); }
        }
    } catch (e) { return null; }
    return null;
}

const decls = topLevel(src);
const SB_FN_NAMES = [...decls.keys()].filter((n) => decls.get(n).kind === 'function' && /^sb[A-Z]|Sb[A-Z]/.test(n));
const SB_VAR_NAMES = [...decls.keys()].filter((n) => decls.get(n).kind !== 'function' && /^(SB_|sb[A-Z])/.test(n));
const HELPER_FNS = [...['keygenIdleStamp', 'keygenIdleElapsed', 'getTrustedServerNow', 'captureKeygenClock'].filter(n => decls.has(n)), 'fetchWithTimeout', 'elapsedSince', 'captureSensitiveSession', 'isSensitiveSessionCurrent', 'invalidateSensitiveSession', 'clearSecureKeySetup', ...(decls.has('lookupSetupScrubUrl') ? ['lookupSetupScrubUrl', 'lookupSetupSecretName'] : []), 'adminOwnerIsCurrent', 'adminOperationIsCurrent', 'safeStoreGet',
    'safeStoreSet', 'lookupSetupBaseUrl', 'escapeHtml', 'copySensitiveText', 'showLoginModalWithPrefill', 'makeQrCode', 'renderQrInto',
    'downloadQrPng', 'saveQrImage', 'seatMetaText',
    // បញ្ជីហាងជាកាត ៖ helper ស្រង់តែពេលមាន ➜ tree មុនកែ (តារាង) នៅវាស់ឥរិយាបថបាន ហើយការអះអាងខាងក្រោមធ្លាក់ពិត (មិនគាំងពេលស្រង់)
    ...['khmerNumber', 'kgSearchText', 'kgDateText', 'kgDaysLeftText', 'kgSetFilterChips', 'kgAgoText', 'dropSecureKeyStore'].filter(n => decls.has(n))];
const HELPER_VARS = ['SETUP_LINK_URL_KEY', 'QR_MAX_MODULES', 'lookupSetupGeneration', 'secureKeySetup', ...['KG_SOON_MS', 'kgOpenItems', 'secureKeyStore'].filter(n => decls.has(n))];
const REQUIRED_SB = ['sbAdminConfigProblem', 'sbAdminLogin', 'sbAdminLogout', 'sbAdminReset', 'sbAdminRefresh', 'renderSbTenantList', 'sbCreateTenant',
    'sbTenantAction', 'sbIssueInvite', 'sbIssueResetCode', 'copySbInviteLink', 'copySbInviteCode', 'copySbResetCode', 'restoreSbAdminConfig'];
const missing = REQUIRED_SB.filter((n) => SB_FN_NAMES.indexOf(n) === -1)
    .concat(HELPER_FNS.filter((n) => !decls.has(n))).concat(HELPER_VARS.filter((n) => !decls.has(n)))
    .concat(['SB_ADMIN_ERROR_TEXT', 'SB_BRANCH_CODE_RE', 'SB_TENANT_DAYS_MAX', 'SB_INVITE_VALID_HOURS', 'SB_RESET_VALID_HOURS'].filter((n) => !decls.has(n)));

const ZOEW_FNS = ['jwtRole', 'supabaseKeyIsSecret', 'supabaseUrlIsAllowed', 'canonicalServerUrl', 'normalizeSupabaseConfig', 'decodeSetupPayload'];
const zoewSources = ZOEW_FNS.map((n) => [n, sliceNested(zoewView, n)]);
const zoewConfigKeys = (zoewView.match(/^[ \t]*const SB_CONFIG_KEYS = (\[[^\]\n]*\]);/m) || [])[1] || null;
const zoewMissing = zoewSources.filter((x) => !x[1]).map((x) => x[0]).concat(zoewConfigKeys ? [] : ['SB_CONFIG_KEYS']);

function htmlElements(text) {
    const out = new Map();
    for (const m of text.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g)) {
        const attrs = m[2];
        const id = (attrs.match(/\bid="([^"]+)"/) || [])[1];
        if (!id) continue;
        const attr = (name) => { const a = attrs.match(new RegExp('\\b' + name + '="([^"]*)"')); return a ? a[1] : null; };
        out.set(id, { tag: m[1].toLowerCase(), cls: String(attr('class') || '').split(/\s+/).filter(Boolean), value: attr('value'), attr });
    }
    return out;
}
const HTML_EL = htmlElements(html);

function zoewApi() {
    const ctx = vm.createContext({ URL, atob, escape, decodeURIComponent, JSON, Error, Object, String, Array });
    vm.runInContext('var SB_CONFIG_KEYS = ' + zoewConfigKeys + ';\n' + zoewSources.map((x) => x[1]).join('\n\n'), ctx);
    return ctx;
}

console.log('=== keygen-supabase-admin ៖ ផ្ទាំងអ្នកលក់ ZoeKeyGen ↔ index.html ↔ migration ↔ ZoeW · Postgres ពិត ===');
console.log('-- ០. លក្ខខណ្ឌចាំបាច់ --');
ok('⛔ ស្រង់ function/ថេរ sb* និង helper ពី ZoeKeyGen/app.js បានគ្រប់ (parse ដោយ acorn)', missing.length === 0 && SB_FN_NAMES.length >= REQUIRED_SB.length, missing);
ok('⛔ ស្រង់ helper Config Supabase ពិតរបស់ ZoeW ពី build វាស់ (ZoeW/src/**) បានគ្រប់', zoewMissing.length === 0, zoewMissing);
ok('⛔ migration Supabase មាន (tenants · admin_create_tenant · admin_issue_invite · admin_issue_reset_code)',
    /create table public\.tenants/.test(migrationSql) && /create function public\.admin_create_tenant\(/.test(migrationSql)
    && /create function public\.admin_issue_invite\(/.test(migrationSql) && /create function public\.admin_issue_reset_code\(/.test(migrationSql));
const SB_IDS = [...HTML_EL.keys()].filter((id) => /^sb[A-Z]/.test(id));
ok('⛔ index.html មានកាត «ហាង Supabase» (ធាតុ id sb* ≥ 15)', SB_IDS.length >= 15, SB_IDS.length);

// រាល់និយមន័យ (public · private · `create or replace` ក្នុង migration ក្រោយ) ➜ body ពិតរបស់ definer ក្នុង private មិនរលាយក្រោយ wrapper invoker
function sqlFunctionBody(name) {
    const re = new RegExp('create (?:or replace )?function (?:public|private)\\.' + name + '\\(', 'g');
    const parts = [];
    for (const m of migrationSql.matchAll(re)) {
        const open = migrationSql.indexOf('$$', m.index);
        const close = open === -1 ? -1 : migrationSql.indexOf('$$', open + 2);
        if (close !== -1) parts.push(migrationSql.slice(m.index, close + 2));
    }
    return parts.join('\n');
}

function staticSeams() {
    console.log('-- ១. ស្នាមភ្ជាប់ ZoeKeyGen ↔ index.html ↔ migration ↔ ZoeW --');
    const C = vm.createContext({ URL, atob, JSON, Object, String, Number, RegExp });
    vm.runInContext(SB_VAR_NAMES.filter((n) => /^SB_/.test(n)).map((n) => decls.get(n).text).join('\n')
        + '\n' + decls.get('sbAdminJwtRole').text + '\n' + decls.get('sbAdminConfigProblem').text, C);

    const sqlBranch = (migrationSql.match(/branch_code text not null unique check \(branch_code ~ '([^']+)'\)/) || [])[1];
    ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ migration ចាក់សោទម្រង់ branch_code', !!sqlBranch);
    ok('SB_BRANCH_CODE_RE = check របស់ tenants.branch_code (អក្សរដដែល)', !!sqlBranch && C.SB_BRANCH_CODE_RE.source === sqlBranch,
        { app: C.SB_BRANCH_CODE_RE.source, sql: sqlBranch });
    const branchMax = Number(((sqlBranch || '').match(/\{1,(\d+)\}/) || [])[1]);
    const maxAttr = (id) => Number((HTML_EL.get(id) || { attr: () => null }).attr('maxlength'));
    ok('#sbTenantBranchInput maxlength = ព្រំដែនក្នុង regex សាខា', branchMax > 0 && maxAttr('sbTenantBranchInput') === branchMax, maxAttr('sbTenantBranchInput'));
    const nameMax = Number((migrationSql.match(/check \(char_length\(btrim\(name\)\) between 1 and (\d+)\)/) || [])[1]);
    ok('#sbTenantNameInput maxlength = char_length(name) ក្នុង tenants', nameMax > 0 && maxAttr('sbTenantNameInput') === nameMax, { html: maxAttr('sbTenantNameInput'), sql: nameMax });
    ok('sbCreateTenant() ពិនិត្យប្រវែងឈ្មោះដោយព្រំដែនដដែល', decls.get('sbCreateTenant').text.indexOf('name.length > ' + nameMax) !== -1);
    const daysEl = HTML_EL.get('sbTenantDaysInput');
    ok('#sbTenantDaysInput max = SB_TENANT_DAYS_MAX · min = 1', !!daysEl && Number(daysEl.attr('max')) === C.SB_TENANT_DAYS_MAX && Number(daysEl.attr('min')) === 1,
        daysEl && { max: daysEl.attr('max'), min: daysEl.attr('min') });
    const inviteBody = sqlFunctionBody('admin_issue_invite');
    const inviteHours = inviteBody.match(/p_valid_hours not between (\d+) and (\d+)/);
    ok('SB_INVITE_VALID_HOURS ក្នុងព្រំដែនរបស់ admin_issue_invite', !!inviteHours && C.SB_INVITE_VALID_HOURS >= Number(inviteHours[1])
        && C.SB_INVITE_VALID_HOURS <= Number(inviteHours[2]), { app: C.SB_INVITE_VALID_HOURS, sql: inviteHours && inviteHours.slice(1) });
    const resetBody = sqlFunctionBody('admin_issue_reset_code');
    const resetHours = resetBody.match(/p_valid_hours not between (\d+) and (\d+)/);
    ok('SB_RESET_VALID_HOURS ក្នុងព្រំដែនរបស់ admin_issue_reset_code', !!resetHours && C.SB_RESET_VALID_HOURS >= Number(resetHours[1])
        && C.SB_RESET_VALID_HOURS <= Number(resetHours[2]), { app: C.SB_RESET_VALID_HOURS, sql: resetHours && resetHours.slice(1) });
    const sqlUser = (migrationSql.match(/username text not null unique check \(username ~ '([^']+)'\)/) || [])[1];
    const appUser = (decls.get('sbIssueResetCode').text.match(/if \(!\/(.+?)\/\.test\(username\)\)/) || [])[1];
    ok('regex ឈ្មោះគណនីក្នុង sbIssueResetCode() = check របស់ tenant_members.username', !!sqlUser && appUser === sqlUser, { app: appUser, sql: sqlUser });
    const resetInput = HTML_EL.get('sbResetUsernameInput');
    ok('#sbResetUsernameInput maxlength = ព្រំដែនឈ្មោះគណនី', !!resetInput && Number(resetInput.attr('maxlength')) === Number(((sqlUser || '').match(/\{\d+,(\d+)\}/) || [])[1]));

    const extendDays = sqlFunctionBody('admin_extend_tenant').match(/p_days not between (\d+) and (\d+)/);
    ok('SB_TENANT_DAYS_MAX = ព្រំដែនថ្ងៃរបស់ admin_extend_tenant (1–' + (extendDays ? extendDays[2] : '?') + ')', !!extendDays
        && Number(extendDays[1]) === 1 && Number(extendDays[2]) === C.SB_TENANT_DAYS_MAX, { app: C.SB_TENANT_DAYS_MAX, sql: extendDays && extendDays.slice(1) });

    const called = ['admin_create_tenant_v2', 'admin_update_tenant', 'admin_extend_tenant', 'admin_issue_invite', 'admin_issue_reset_code', 'admin_remove_member',
        'admin_set_restore_policy', 'admin_restore_policies', 'admin_set_zto_palm_route', 'admin_zto_palm_route'];
    const usedInApp = called.filter((fn) => src.indexOf("'" + fn + "'") !== -1 || src.indexOf('/rpc/' + fn + "'") !== -1);
    ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ ZoeKeyGen ហៅ RPC admin_* ទាំង ' + called.length, usedInApp.length === called.length, usedInApp);
    ok('ZoeKeyGen មិនហៅ admin_create_tenant ចាស់ទៀត (ហាងថ្មីតែងមាន policy ស្តារក្នុង transaction ដដែល)', src.indexOf("'admin_create_tenant'") === -1);
    const reached = new Set(called);
    for (const fn of called) for (const m of sqlFunctionBody(fn).matchAll(/private\.(admin_[a-z0-9_]+)\(/g)) reached.add(m[1]);
    // ⛔ លើកលែងតែមួយ ៖ `*-collision` បោះតែក្រោយកូដ ~១០០ bit ប៉ះគ្នា ៥ ដងជាប់ (មិនកើតក្នុងការអនុវត្ត) ➜ សារទូទៅ «Supabase បដិសេធ (…)» គ្រប់គ្រាន់
    const COLLISION_RE = /^[a-z]+-collision$/;
    const raised = new Set();
    for (const fn of reached) for (const m of sqlFunctionBody(fn).matchAll(/raise exception '([a-z:-]+)'/g)) raised.add(m[1]);
    for (const m of sqlFunctionBody('zoe_admin_restore_policy_write_v1').matchAll(/raise exception '([a-z:-]+)'/g)) raised.add(m[1]);
    const texts = Object.keys(C.SB_ADMIN_ERROR_TEXT);
    const noText = [...raised].filter((code) => texts.indexOf(code) === -1 && !COLLISION_RE.test(code));
    ok('រាល់កូដដែល RPC admin_* បោះ មានអត្ថបទខ្មែរក្នុង SB_ADMIN_ERROR_TEXT (មិនរាយកូដឆៅដល់អ្នកលក់)', raised.size >= 8 && noText.length === 0,
        { raised: [...raised], noText });
    const deadText = texts.filter((code) => !raised.has(code));
    ok('ទិសផ្ទុយ ៖ SB_ADMIN_ERROR_TEXT គ្មានកូដងាប់ (កូដដែល RPC មិនដែលបោះ)', deadText.length === 0, deadText);
    const sqlModes = (sqlFunctionBody('admin_set_restore_policy').match(/p_restore_mode not in \(([^)]+)\)/) || [])[1];
    const createModes = (sqlFunctionBody('admin_create_tenant_v2').match(/p_restore_mode not in \(([^)]+)\)/) || [])[1];
    const modeKeys = Object.keys(C.SB_RESTORE_MODES || {});
    ok('SB_RESTORE_MODES = របៀបដែល admin_set_restore_policy និង admin_create_tenant_v2 ទទួល (ដូចគ្នាទាំងពីរ)', !!sqlModes && sqlModes === createModes
        && JSON.stringify(sqlModes.split(',').map((x) => x.trim().replace(/'/g, '')).sort()) === JSON.stringify(modeKeys.slice().sort()), { sqlModes, createModes, modeKeys });
    const options = [...html.matchAll(/<select id="sbTenantRestoreModeSelect">([\s\S]*?)<\/select>/g)].map((m) => [...m[1].matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)]);
    const optionPairs = options.length === 1 ? options[0].map((m) => [m[1], m[2]]) : [];
    ok('#sbTenantRestoreModeSelect ៖ ជម្រើសទទេដំបូង (ត្រូវជ្រើសខ្លួនឯង) + របៀបគ្រប់ និងស្លាកដូច SB_RESTORE_MODES', optionPairs.length === modeKeys.length + 1
        && optionPairs[0][0] === '' && optionPairs.slice(1).every(([v, label]) => C.SB_RESTORE_MODES[v] === label), optionPairs);
    const epochMax = (sqlFunctionBody('admin_set_restore_policy').match(/between 1 and (\d+)/) || [])[1];
    ok('SB_RESTORE_EPOCH_MAX = ព្រំដែន epoch ដែល admin_set_restore_policy យល់ថាត្រឹមត្រូវ', !!epochMax && Number(epochMax) === C.SB_RESTORE_EPOCH_MAX, { sql: epochMax, app: C.SB_RESTORE_EPOCH_MAX });

    const Z = zoewMissing.length ? null : zoewApi();
    const jwt = (claims) => 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.sig';
    const PUB = 'sb_publishable_' + 'a'.repeat(30);
    const samples = [
        ['https://abc.supabase.co', PUB], ['https://abc.supabase.co/', PUB], ['http://127.0.0.1:54321', PUB], ['http://localhost:54321', PUB],
        ['https://abc.supabase.co', 'sb_secret_' + 'b'.repeat(30)], ['https://abc.supabase.co', 'SB_SECRET_' + 'b'.repeat(30)],
        ['https://abc.supabase.co', jwt({ role: 'service_role' })], ['https://abc.supabase.co', jwt({ role: 'anon' })],
        ['http://abc.supabase.co', PUB], ['https://abc.supabase.co/rest/v1', PUB], ['https://abc.supabase.co/?x=1', PUB], ['https://abc.supabase.co/#x', PUB],
        ['https://user@abc.supabase.co', PUB], ['https://:pw@abc.supabase.co', PUB], ['https://user:pw@abc.supabase.co', PUB], ['ftp://abc.supabase.co', PUB],
        ['not a url', PUB], ['http://10.0.0.1', PUB]
    ];
    const verdicts = samples.map(([url, key]) => {
        const keygen = C.sbAdminConfigProblem(url, key) === '';
        const zoew = Z ? (Z.supabaseUrlIsAllowed(url) && !Z.supabaseKeyIsSecret(key)) : null;
        return { url, key: key.slice(0, 18), keygen, zoew };
    });
    const mismatch = verdicts.filter((v) => v.keygen !== v.zoew);
    ok('sbAdminConfigProblem() ស្របនឹង ZoeW (supabaseUrlIsAllowed · supabaseKeyIsSecret) លើគំរូ ' + samples.length + ' ➜ គ្មាន Link ដែល ZoeW បដិសេធ',
        !!Z && mismatch.length === 0, mismatch);
    ok('ទិសផ្ទុយ ៖ គំរូមានទាំង «ទទួល» និង «បដិសេធ» (≥ ៣ ម្ខាង)', verdicts.filter((v) => v.keygen).length >= 3 && verdicts.filter((v) => !v.keygen).length >= 3);
    const secretText = C.sbAdminConfigProblem('https://abc.supabase.co', 'sb_secret_' + 'b'.repeat(30));
    ok('Secret key ➜ សារប្រាប់ឲ្យ Rotate (មិនមែនសារ URL)', /Secret key/.test(secretText) && /Rotate/.test(secretText), secretText);
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
async function drain(n) { for (let i = 0; i < (n || 6); i++) await flush(); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function memStorage() {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, _map: m };
}

function makeDom() {
    const elements = new Map();
    const rootClasses = new Set();
    function element(id) {
        if (elements.has(id)) return elements.get(id);
        const spec = HTML_EL.get(id);
        if (!spec) return null;
        const classes = new Set(spec.cls);
        const el = {
            id, tagName: spec.tag.toUpperCase(), value: spec.value || '', textContent: '', innerHTML: '', disabled: false,
            childNodes: [], replaceChildren(...nodes) { this.childNodes = nodes; this.innerHTML = ''; this.textContent = nodes.map(node => typeof node === 'string' ? node : node.textContent || '').join(''); },
            classList: {
                add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
                toggle: (c, on) => { const want = on === undefined ? !classes.has(c) : !!on; if (want) classes.add(c); else classes.delete(c); return want; }
            },
            hidden: () => classes.has('hidden')
        };
        elements.set(id, el);
        return el;
    }
    return {
        document: {
            getElementById: element,
            documentElement: { classList: {
                add: (name) => rootClasses.add(name), remove: (name) => rootClasses.delete(name), contains: (name) => rootClasses.has(name),
                toggle: (name, on) => { const enabled = on === undefined ? !rootClasses.has(name) : !!on; if (enabled) rootClasses.add(name); else rootClasses.delete(name); return enabled; }
            } },
            querySelectorAll: (selector) => selector === '.modal.active' ? [...elements.values()].filter((el) => el.classList.contains('modal') && el.classList.contains('active')) : [],
            createElement: () => ({ value: '', setAttribute() {}, style: {}, select() {}, remove() {} }),
            execCommand: () => false,
            body: { appendChild() {} }
        },
        el: element,
        texts: () => [...elements.values()].map((e) => ({ id: e.id, s: [e.value, e.textContent, e.innerHTML].join(' ') }))
    };
}

{
    const dom = makeDom();
    const queue = dom.el('licenseInvitationQueue');
    const reference = dom.el('licenseInvitationReference');
    ok('លក្ខខណ្ឌសម្អាត៖ មានជួរសំណើ និងលេខយោងក្នុង HTML', !!queue && !!reference);
    if (queue && reference) {
        const row = { textContent: 'សំណើសាកល្បង' };
        queue.replaceChildren(row);
        reference.value = 'synthetic-reference';
        ok('មុនសម្អាត៖ ជួរសំណើមានធាតុសាកល្បង', queue.childNodes.length === 1 && queue.childNodes[0] === row);
        const cleanup = vm.createContext({ document: dom.document });
        vm.runInContext('var secureKeySetup = {};\n' + decls.get('clearSecureKeySetup').text, cleanup);
        cleanup.clearSecureKeySetup();
        ok('សម្អាតការអញ្ជើញ៖ ដកធាតុ និងលេខយោង', queue.childNodes.length === 0 && queue.textContent === '' && queue.innerHTML === '' && reference.value === '');
    }
}

function buildKeygen(env) {
    const dom = makeDom();
    const log = { alerts: [], toasts: [], confirms: [], prompts: [], asks: [], fetches: [], clipboard: [], errors: [] };
    const answers = { confirm: [], prompt: [] };
    let gate = null;
    let responseGate = null;
    const store = memStorage();
    const user = { uid: 'keygen-admin' };
    const config = { apiKey: 'fixture-public-key', projectId: 'keygen-sbadmin-fixture', databaseURL: 'https://keygen-sbadmin-fixture-default-rtdb.firebaseio.com' };
    store.setItem('zoew_firebase_config', JSON.stringify(config));
    const sandbox = {
        console: { log() {}, warn() {}, error: (e) => log.errors.push(String(e && e.message || e)) },
        Promise, Error, JSON, String, Number, Object, Array, Math, Date, RegExp, Set, Map, isFinite, setTimeout, clearTimeout, AbortController, URL,
        atob, btoa, escape, unescape, encodeURIComponent, decodeURIComponent,
        fetch: (url, init) => {
            log.fetches.push({ url: String(url), method: init && init.method, body: init && init.body ? JSON.parse(init.body) : null, auth: init && init.headers && init.headers.Authorization });
            const hold = responseGate && String(url).endsWith('/rest/v1/rpc/' + responseGate.fn) ? responseGate : null;
            if (hold) responseGate = null;
            const go = () => fetch(url, init).then((response) => {
                if (!hold) return response;
                hold.received.resolve();
                return hold.promise.then(() => response);
            });
            return gate ? gate.promise.then(go) : go();
        },
        alert: (m) => log.alerts.push(String(m)),
        confirm: (m) => { log.confirms.push(String(m)); const v = answers.confirm.length ? answers.confirm.shift() : true; return typeof v === 'function' ? v(m) : v; },
        prompt: (m, d) => { log.prompts.push(String(m)); return answers.prompt.length ? answers.prompt.shift() : d; },
        // ប្រអប់ក្នុង App (`kgAsk()`) ៖ ចម្លើយពីជួរដដែល (ចំនួនថ្ងៃ · គន្លឹះរបៀបស្តារ · null = បោះបង់) · ជួរទទេ ➜ តម្លៃដើមរបស់ប្រអប់ (ដូច prompt() ចាស់) · spec កត់ទុកសម្រាប់អះអាងអត្ថបទ និងជម្រើស
        kgAsk: (spec) => { log.asks.push(spec); log.prompts.push(String(spec.text)); return Promise.resolve(answers.prompt.length ? answers.prompt.shift() : (spec.value == null ? null : String(spec.value))); },
        showToast: (m) => log.toasts.push(String(m)),
        getServerNow: () => Date.now(),
        performance: { now: () => Date.now() },
        waitForServerTimeSync: async () => true,
        ZoeLicense: { getTrustedServerNow: () => Date.now(), getServerTimeGeneration: () => 1 },
        document: dom.document,
        navigator: { clipboard: { writeText: (t) => { log.clipboard.push(String(t)); return Promise.resolve(); } }, onLine: true },
        auth: { currentUser: user, app: { options: config } },
        appLocalStore: store, appSessionStore: memStorage(),
        hasUncopiedKeypair: () => false,
        isPinFlowPending: () => false,
        refreshLiveToasts() {}, closeModal() {}, clearGeneratedKeyResult() {}, clearSigningKey() {}, openModalHelper() {}, refreshKgStatus() {}
    };
    sandbox.window = sandbox;
    sandbox.qrcode = (type, level) => {
        const q = { data: '', addData(d) { q.data = d; }, make() {}, createSvgTag() { return '<svg data-qr-len="' + q.data.length + '"></svg>'; } };
        log.qr = q;
        return q;
    };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(`
        var sensitiveSessionGeneration = 0, authGeneration = 1, isSignedInUiActive = true;
        var keypairPrivateCopied = false, isGeneratingKey = false, pinTargetAction = null, keyListSessionGeneration = 0, keyListCache = [];
        var noticeListCache = [], noticeReadFailed = false, noticeSendOwner = null, isSendingNotice = false, NOTICE_SEND_LABEL = 'send';
        var lastGeneratedSetupLink = '';
    `, ctx);
    vm.runInContext(HELPER_VARS.concat(SB_VAR_NAMES).map((n) => decls.get(n).text).join('\n'), ctx);
    vm.runInContext(keygenLogoutRuntime(src), ctx);
    vm.runInContext(HELPER_FNS.concat(SB_FN_NAMES).map((n) => decls.get(n).text).join('\n\n'), ctx);
    // The License-project SDK actor is accepted before the independent Supabase-admin flow.
    vm.runInContext(`{ const scope = keygenAuthScope();
        acceptedLogoutIntents.set(auth, { user: auth.currentUser, scope,
            config: safeStoreGet(appLocalStore, 'zoew_firebase_config'),
            current: localLogoutIntent.witness(scope, auth.currentUser.uid) }); }`, ctx);
    return {
        ctx, log, dom, store, answers, user,
        gate() { gate = deferred(); return gate; },
        holdResponse(fn) { responseGate = Object.assign(deferred(), { fn, received: deferred() }); return responseGate; },
        open() { const g = gate; gate = null; if (g) g.resolve(); },
        set(id, v) { const e = dom.el(id); if (e) e.value = v; },
        relogin() { vm.runInContext('authGeneration++; isSignedInUiActive = true;', ctx); },
        rpcCalls(fn) { return log.fetches.filter((f) => f.url.endsWith('/rest/v1/rpc/' + fn)).length; }
    };
}

function decodeEntities(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

async function adminMutationFailureModes() {
    const actions = ['sb-invite', 'sb-extend', 'sb-revoke', 'reset', 'remove'];
    for (const action of actions) {
        for (const mode of ['reject', 'absent', 'hang', 'late']) {
            const K = buildKeygen();
            const C = K.ctx;
            C.sbAdminSession = { url: 'https://admin.zoe.test', key: 'publishable-test', token: 'test', operation: C.captureSensitiveSession(true) };
            C.sbTenantCache = [{ id: 'tenant-test', name: 'ហាង', expires_at: new Date(Date.now() + 86400000).toISOString(), revoked: false }];
            C.sbMemberCache = [{ tenant_id: 'tenant-test', username: 'sokha', role: 'member' }];
            K.set('sbResetUsernameInput', 'sokha');
            C.SB_ADMIN_TIMEOUT_MS = 20;
            let finishResponse = null;
            if (mode === 'reject') C.fetch = () => Promise.reject(new Error('offline'));
            if (mode === 'absent') C.fetch = undefined;
            if (mode === 'hang' || mode === 'late') C.fetch = () => new Promise((resolve) => { finishResponse = resolve; });
            const busyNow = () => C.sbAdminBusy === true && K.dom.el('sbIssueResetBtn').disabled === true;
            // sb-extend រង់ចាំប្រអប់ក្នុង App (async) មុនការងារចាប់ផ្តើម ➜ វាស់ស្ថានភាពនៅពេលការងារចាប់ផ្តើមពិត (ការហៅ setSbAdminBusy(true) ដំបូង)
            let busyAtStart = null;
            const realSetBusy = C.setSbAdminBusy;
            C.setSbAdminBusy = (b) => { realSetBusy(b); if (b && busyAtStart === null) busyAtStart = busyNow(); };
            const pending = action === 'reset' ? C.sbIssueResetCode() : action === 'remove' ? C.sbRemoveMember('tenant-test', 'sokha') : C.sbTenantAction('tenant-test', action);
            const busySync = busyNow();
            await pending;
            ok(action + ' / ' + mode + ' ៖ ការងារចាប់ផ្តើម ➜ ប៊ូតុងចេញកូដជាប់', action === 'sb-extend' ? busyAtStart === true : busySync && busyAtStart === true, { busySync, busyAtStart });
            ok(action + ' / ' + mode + ' ៖ បរាជ័យ/ដល់ពិដាន ➜ ប្រាប់បញ្ហា · ដោះប៊ូតុង', C.sbAdminBusy === false && K.dom.el('sbIssueResetBtn').disabled === false && K.log.alerts.length === 1);
            if (mode === 'late') {
                const before = JSON.stringify([K.log.alerts, K.log.toasts, C.sbLastInvite, C.sbLastResetCode]);
                finishResponse({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify([{ code: 'late-code', expires_at: new Date().toISOString() }])) });
                await drain();
                ok(action + ' ៖ ចម្លើយយឺតក្រោយពិដាន ➜ មិនជំនួសលទ្ធផល', JSON.stringify([K.log.alerts, K.log.toasts, C.sbLastInvite, C.sbLastResetCode]) === before);
            }
        }
    }
    const K = buildKeygen();
    const C = K.ctx;
    const session = { url: 'https://admin.zoe.test', key: 'publishable-test', token: 'test', operation: C.captureSensitiveSession(true) };
    C.sbAdminSession = session;
    K.set('sbResetUsernameInput', 'sokha');
    const oldResult = deferred();
    C.sbAdminRpc = () => oldResult.promise;
    const oldWork = C.sbIssueResetCode();
    ok('លក្ខខណ្ឌ ៖ ការងារចាស់ជាប់មុនចាកចេញ', C.sbAdminBusy === true);
    C.sbAdminReset(false);
    C.sbAdminSession = Object.assign({}, session);
    K.set('sbResetUsernameInput', 'dara');
    const newResult = deferred();
    C.sbAdminRpc = () => newResult.promise;
    const newWork = C.sbIssueResetCode();
    oldResult.resolve({ ok: true, body: [{ code: 'old-code' }] });
    await oldWork;
    ok('ចាកចេញ/ចូលវិញ ➜ ចម្លើយចាស់មិនដោះការងារថ្មី ឬបង្ហាញកូដចាស់', C.sbAdminBusy === true && K.dom.el('sbIssueResetBtn').disabled === true && C.sbLastResetCode === '');
    newResult.resolve({ ok: true, body: [{ code: 'new-code' }] });
    await newWork;
    ok('ការងារថ្មីចប់ ➜ ដោះប៊ូតុង និងបង្ហាញតែកូដថ្មី', C.sbAdminBusy === false && K.dom.el('sbIssueResetBtn').disabled === false && C.sbLastResetCode === 'new-code');
}
async function liveListPress() {
    console.log('-- ១ខ. 🟢 ធ្វើបច្ចុប្បន្នភាពរាល់នាទី ខណៈកំពុងចុច/focus កាតហាង (function ពិត · DOM ពិត happy-dom) --');
    let Window = null;
    for (const dir of [path.join(REPO, 'ZoeW', 'node_modules'), path.join(ROOT, 'ZoeW', 'node_modules')]) {
        try { ({ Window } = require(require.resolve('happy-dom', { paths: [dir] }))); break; } catch (e) {}
    }
    if (!Window) {
        if (STRICT) ok('SUPABASE_STRICT=1 ៖ ត្រូវការ happy-dom (npm ci --prefix ZoeW)', false);
        else skipped.push('happy-dom');
        return;
    }
    ok('app ៖ ចុចចុះក្នុងបញ្ជីហាង (pointerdown · keydown) ➜ sbListPress · លែង (pointerup · pointercancel · keyup · window blur) ➜ sbListRelease · ការធ្វើបច្ចុប្បន្នភាព 🟢 គូរតាម renderSbTenantListQuiet',
        /\['pointerdown', 'keydown'\]\.forEach\(\(evt\) => document\.addEventListener\(evt, sbListPress, \{ capture: true, passive: true \}\)\)/.test(src)
        && /\['pointerup', 'pointercancel', 'keyup'\]\.forEach\(\(evt\) => document\.addEventListener\(evt, sbListRelease, \{ capture: true, passive: true \}\)\)/.test(src)
        && /window\.addEventListener\('blur', sbListRelease\)/.test(src)
        && /sbDeviceReadFailed = false;\n\s*renderSbTenantListQuiet\(\);\n/.test(sliceNested(src, 'sbActivityRefresh') || ''));
    const win = new Window({ url: 'https://keygen.zoe.test/' });
    try {
        const doc = win.document;
        doc.body.innerHTML = ((html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [])[1] || '').replace(/<script[\s\S]*?<\/script>/gi, '');
        const K = buildKeygen();
        const C = K.ctx;
        C.document = doc;
        const future = new Date(Date.now() + 30 * 86400000).toISOString();
        C.sbAdminSession = { url: 'https://admin.zoe.test', key: 'publishable-test', token: 'test', operation: C.captureSensitiveSession(true) };
        C.sbTenantCache = [
            { id: 't1', name: 'ហាង ១', branch_code: 'B1', expires_at: future, revoked: false },
            { id: 't2', name: 'ហាង ២', branch_code: 'B2', expires_at: future, revoked: false }
        ];
        C.sbMemberCache = [{ tenant_id: 't2', username: 'sokha', role: 'owner' }];
        let reads = 0;
        C.sbAdminList = async () => { reads++; return { ok: true, status: 200, body: [{ tenant_id: 't2', serial: 'a1b2c3d4e5f6071' + (reads % 10), user_id: 'u', model: 'Pixel ' + reads, platform: 'Android', last_seen: new Date().toISOString() }] }; };
        C.sbAdminRequest = async () => ({ ok: true, status: 200, body: Date.now() });
        if (typeof C.sbListPress === 'function' && typeof C.sbListRelease === 'function') {
            ['pointerdown', 'keydown'].forEach((evt) => doc.addEventListener(evt, C.sbListPress, { capture: true, passive: true }));
            ['pointerup', 'pointercancel', 'keyup'].forEach((evt) => doc.addEventListener(evt, C.sbListRelease, { capture: true, passive: true }));
            win.addEventListener('blur', C.sbListRelease);
        }
        const list = doc.getElementById('sbTenantListBody');
        const find = (action, id, user) => list && list.querySelector('[data-action="' + action + '"][data-tenant-id="' + id + '"]' + (user ? '[data-username="' + user + '"]' : ''));
        const refresh = async () => { await C.sbActivityRefresh(true); await drain(); };
        C.renderSbTenantList();
        ok('លក្ខខណ្ឌ ៖ បញ្ជីហាងពិតពី index.html · ប៊ូតុង ••• ហាង ២ · ប៊ូតុងគណនី', !!find('sb-toggle', 't1') && !!find('sb-toggle', 't2') && !!find('sb-reset-member', 't2', 'sokha'));
        const focusCase = async (action, id, user) => {
            const before = find(action, id, user);
            before.focus();
            const readsBefore = reads;
            await refresh();
            const now = doc.activeElement;
            return { read: reads === readsBefore + 1, replaced: !before.isConnected, tag: now && now.tagName, action: now && now.dataset && now.dataset.action,
                tenant: now && now.dataset && now.dataset.tenantId, user: now && now.dataset && now.dataset.username || '' };
        };
        const f1 = await focusCase('sb-toggle', 't2');
        ok('⛔ focus លើ ••• ហាង ២ ➜ ធ្វើបច្ចុប្បន្នភាព 🟢 គូរបញ្ជីថ្មី ➜ focus នៅលើ ••• ហាង ២ ថ្មី (មិនធ្លាក់ទៅ BODY)',
            f1.read && f1.replaced && f1.tag === 'BUTTON' && f1.action === 'sb-toggle' && f1.tenant === 't2', f1);
        const f2 = await focusCase('sb-reset-member', 't2', 'sokha');
        ok('⛔ focus លើប៊ូតុងគណនី sokha ➜ ក្រោយគូរថ្មី focus នៅប៊ូតុងគណនីដដែល', f2.read && f2.replaced && f2.action === 'sb-reset-member' && f2.tenant === 't2' && f2.user === 'sokha', f2);
        const search = doc.getElementById('sbTenantSearchInput');
        if (search) {
            search.focus();
            await refresh();
            ok('focus ក្នុងប្រអប់ស្វែងរក (ក្រៅកាត) ➜ ក្រោយគូរថ្មី focus នៅប្រអប់ដដែល', doc.activeElement === search, doc.activeElement && doc.activeElement.id);
            search.blur();
        }
        const pressCase = async (down, up, target) => {
            const btn = find('sb-toggle', 't1');
            const at = target || btn;
            const readsBefore = reads;
            down(at);
            await refresh();
            const kept = btn.isConnected;
            up(at);
            let clicked = false;
            const onClick = () => { clicked = true; };
            btn.addEventListener('click', onClick);
            if (btn.isConnected) btn.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
            const beforeTimer = btn.isConnected;
            await sleep(5);
            await drain();
            return { read: reads === readsBefore + 1, kept, clicked, beforeTimer, renderedAfter: !btn.isConnected, held: C.sbListRenderHeld === true };
        };
        const PE = win.PointerEvent || win.MouseEvent;
        const ptr = (type) => (el) => el.dispatchEvent(new PE(type, { bubbles: true, composed: true }));
        const key = (type) => (el) => el.dispatchEvent(new win.KeyboardEvent(type, { key: ' ', bubbles: true }));
        const p1 = await pressCase(ptr('pointerdown'), ptr('pointerup'));
        ok('⛔ ចុចម៉ៅស៍ចុះលើ ••• ហាង ១ · ការធ្វើបច្ចុប្បន្នភាព 🟢 មកដល់មុនលែង ➜ ប៊ូតុងនៅដដែល (click ទៅដល់) ➜ លែងហើយទើបគូរថ្មី',
            p1.read && p1.kept && p1.clicked && p1.renderedAfter && !p1.held, p1);
        const p2 = await pressCase(key('keydown'), key('keyup'));
        ok('⛔ ចុច Space លើ ••• (keydown) · ការធ្វើបច្ចុប្បន្នភាពមកដល់មុន keyup ➜ ប៊ូតុងនៅដដែល ➜ keyup ហើយទើបគូរថ្មី',
            p2.read && p2.kept && p2.clicked && p2.renderedAfter && !p2.held, p2);
        const p3 = await pressCase(ptr('pointerdown'), () => win.dispatchEvent(new win.Event('blur')));
        ok('ចុចចុះ ហើយបង្អួចបាត់ focus (គ្មាន pointerup) ➜ ដោះ ហើយគូរថ្មី (មិនជាប់រហូត)', p3.read && p3.kept && p3.renderedAfter && !p3.held, p3);
        const p4 = await pressCase(ptr('pointerdown'), ptr('pointercancel'));
        ok('pointercancel (អូសរមូរលើទូរស័ព្ទ) ➜ ដោះ ហើយគូរថ្មី', p4.read && p4.kept && p4.renderedAfter && !p4.held, p4);
        const outside = await pressCase(ptr('pointerdown'), ptr('pointerup'), doc.getElementById('sbTenantSearchInput') || doc.body);
        ok('ចុចក្រៅបញ្ជីហាង ➜ ការធ្វើបច្ចុប្បន្នភាពគូរភ្លាម (មិនពន្យារ)', outside.read && !outside.kept, outside);
        const btn = find('sb-toggle', 't1');
        const readsIdle = reads;
        await refresh();
        ok('មិនចុចអ្វី ➜ ការធ្វើបច្ចុប្បន្នភាពគូរភ្លាម · ទិន្នន័យថ្មីបង្ហាញ', reads === readsIdle + 1 && !btn.isConnected && list.innerHTML.indexOf('Pixel ' + reads) !== -1, { reads });
        const held = find('sb-toggle', 't1');
        ptr('pointerdown')(held);
        await refresh();
        C.sbAdminReset(false);
        ptr('pointerup')(held);
        await sleep(5);
        await drain();
        ok('ចុចចុះ · ចាកចេញ Supabase មុនលែង ➜ ការគូរពន្យារមិនបង្ហាញហាងចាស់', list.innerHTML.indexOf('data-tenant-card') === -1 && C.sbTenantCache.length === 0, list.innerHTML.slice(0, 200));
        ok('⛔ គ្មាន console.error', K.log.errors.length === 0, K.log.errors);
    } finally {
        try { await win.happyDOM.close(); } catch (e) {}
    }
}

async function liveOwnerRace() {
    console.log('-- ១គ. 🟢 ការអានរាល់នាទី ប្រណាំងជាមួយ Refresh ពេញ · ចាកចេញ · គណនី ZoeKeyGen ផ្សេង (function ពិត · DOM ពិត happy-dom) --');
    let Window = null;
    for (const dir of [path.join(REPO, 'ZoeW', 'node_modules'), path.join(ROOT, 'ZoeW', 'node_modules')]) {
        try { ({ Window } = require(require.resolve('happy-dom', { paths: [dir] }))); break; } catch (e) {}
    }
    if (!Window) {
        if (STRICT) ok('SUPABASE_STRICT=1 ៖ ត្រូវការ happy-dom (npm ci --prefix ZoeW)', false);
        else skipped.push('happy-dom');
        return;
    }
    const win = new Window({ url: 'https://keygen.zoe.test/' });
    try {
        const doc = win.document;
        doc.body.innerHTML = ((html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [])[1] || '').replace(/<script[\s\S]*?<\/script>/gi, '');
        const K = buildKeygen();
        const C = K.ctx;
        C.document = doc;
        const future = new Date(Date.now() + 30 * 86400000).toISOString();
        const tenants = [{ id: 't1', name: 'ហាង ១', branch_code: 'B1', expires_at: future, revoked: false }];
        const login = () => { C.sbAdminSession = { url: 'https://admin.zoe.test', key: 'publishable-test', token: 'test', operation: C.captureSensitiveSession(true) }; return C.sbAdminSession; };
        const waiting = [];
        const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
        const deviceRow = (model) => ({ tenant_id: 't1', serial: 'b1b2c3d4e5f60718', user_id: 'u', model: 'Pixel ' + model, platform: 'Android', last_seen: new Date().toISOString() });
        let reads = 0;
        C.sbAdminList = (session, pathName) => {
            reads++;
            const d = deferred();
            waiting.push({ path: pathName, session, resolve: d.resolve });
            return d.promise;
        };
        C.sbAdminRequest = async (session, pathName) => (/admin_restore_policies/.test(pathName) ? { ok: true, status: 200, body: {} } : { ok: true, status: 200, body: Date.now() });
        const take = (pred) => { const i = waiting.findIndex(pred); return i === -1 ? null : waiting.splice(i, 1)[0]; };
        const answerFull = (model) => {
            for (;;) {
                const w = take((x) => x.path !== C.SB_DEVICES_PATH || x.full);
                if (!w) break;
                w.resolve({ ok: true, status: 200, body: /tenants\?/.test(w.path) ? tenants : /tenant_members/.test(w.path) ? [] : [deviceRow(model)] });
            }
        };
        const list = doc.getElementById('sbTenantListBody');
        const shown = () => (list.innerHTML.match(/Pixel [A-Za-z]+/g) || []).join(',');
        const startFull = () => {
            const n = waiting.length;
            const run = C.sbAdminRefresh();
            waiting.slice(n).forEach((w) => { w.full = true; });
            return run;
        };
        let session = login();
        let full = startFull();
        answerFull('Base');
        await full; await drain();
        ok('លក្ខខណ្ឌ ៖ Refresh ពេញបង្ហាញឧបករណ៍ · គ្មានម្ចាស់ការអាន', shown() === 'Pixel Base' && C.sbActivityOwner === null, shown());

        let r0 = reads;
        const actA = C.sbActivityRefresh(true);
        const oldAct = take((w) => w.path === C.SB_DEVICES_PATH && !w.full);
        full = startFull();
        answerFull('Full');
        await full; await drain();
        oldAct && oldAct.resolve({ ok: true, status: 200, body: [deviceRow('Stale')] });
        await actA; await drain();
        ok('⛔ ក ៖ ការអានរាល់នាទីកំពុងរង់ចាំ · Refresh ពេញចប់មុន ➜ ចម្លើយចាស់មកក្រោយមិនសរសេរពីលើ (នៅ Pixel Full)', !!oldAct && shown() === 'Pixel Full' && C.sbActivityOwner === null,
            { shown: shown(), owner: C.sbActivityOwner, reads: reads - r0 });

        r0 = reads;
        full = startFull();
        const during = C.sbActivityRefresh(true);
        await drain();
        const blocked = reads - r0;
        answerFull('Full2');
        await full; await drain();
        const leaked = take((w) => w.path === C.SB_DEVICES_PATH && !w.full);
        if (leaked) leaked.resolve({ ok: true, status: 200, body: [deviceRow('Leak')] });
        await during; await drain();
        const nextAct = C.sbActivityRefresh(true);
        const after = take((w) => w.path === C.SB_DEVICES_PATH && !w.full);
        after && after.resolve({ ok: true, status: 200, body: [deviceRow('Next')] });
        await nextAct; await drain();
        ok('⛔ គ ៖ Refresh ពេញកំពុងដំណើរការ ➜ ការអានរាល់នាទីមិនចាប់ផ្តើម · Refresh ពេញចប់ ➜ ដោះម្ចាស់ ➜ ការអានបន្ទាប់ដើរ',
            blocked === 3 && !leaked && !!after && shown() === 'Pixel Next' && C.sbActivityOwner === null, { blocked, shown: shown(), owner: C.sbActivityOwner });

        const actB = C.sbActivityRefresh(true);
        const oldSessionAct = take((w) => w.path === C.SB_DEVICES_PATH && !w.full);
        C.sbAdminReset(false);
        session = login();
        full = startFull();
        answerFull('NewLogin');
        await full; await drain();
        oldSessionAct && oldSessionAct.resolve({ ok: true, status: 200, body: [deviceRow('OldSession')] });
        await actB; await drain();
        r0 = reads;
        const freshAct = C.sbActivityRefresh(true);
        const freshRead = take((w) => w.path === C.SB_DEVICES_PATH && !w.full);
        freshRead && freshRead.resolve({ ok: true, status: 200, body: [deviceRow('Fresh')] });
        await freshAct; await drain();
        ok('⛔ ខ ៖ ចាកចេញ ហើយចូល Supabase ម្តងទៀត ខណៈការអានចាស់រង់ចាំ ➜ ចម្លើយ session ចាស់មិនបង្ហាញ · ការអានថ្មីមិនជាប់ម្ចាស់ចាស់',
            !!oldSessionAct && !!freshRead && reads === r0 + 1 && shown() === 'Pixel Fresh' && C.sbActivityOwner === null, { shown: shown(), owner: C.sbActivityOwner });

        const realUser = C.auth && C.auth.currentUser;
        const actC = C.sbActivityRefresh(true);
        const otherAct = take((w) => w.path === C.SB_DEVICES_PATH && !w.full);
        if (C.auth) C.auth.currentUser = { uid: 'keygen-admin-other' };
        otherAct && otherAct.resolve({ ok: true, status: 200, body: [deviceRow('OtherUser')] });
        await actC; await drain();
        const otherShown = shown();
        if (C.auth) C.auth.currentUser = realUser;
        ok('⛔ ឃ ៖ គណនី ZoeKeyGen ផ្សេងចូលខណៈការអានរង់ចាំ ➜ ចម្លើយមិនបង្ហាញ (នៅ Pixel Fresh)', !!otherAct && !!C.auth && otherShown === 'Pixel Fresh', { shown: otherShown });
        ok('⛔ គ្មាន console.error', K.log.errors.length === 0, K.log.errors);
        void session;
    } finally {
        try { await win.happyDOM.close(); } catch (e) {}
    }
}

function rowButtons(innerHTML) {
    return [...String(innerHTML).matchAll(/<button class="btn-mini" data-tenant-id="([^"]*)" data-action="([^"]*)">([^<]*)<\/button>/g)]
        .map((m) => ({ id: decodeEntities(m[1]), action: m[2], text: m[3] }));
}

async function behavior() {
    console.log('-- ២. ឥរិយាបថលើ Postgres ពិត + migration ពិត (supabase-fake-server) --');
    const wantMajor = parseInt((configToml.match(/^major_version\s*=\s*(\d+)\s*$/m) || [])[1] || '0', 10);
    const { createPgHarness } = require('./supabase-pg.js');
    const { startFakeSupabase } = require('./supabase-fake-server.js');
    const H = createPgHarness({ depsDirs: DEPS_DIRS, shimDir: path.join(__dirname, 'supabase-shim'), wantMajor });
    const reason = H.unavailableReason();
    if (reason) {
        if (STRICT) ok('SUPABASE_STRICT=1 ៖ ' + reason, false);
        else skipped.push(reason);
        return;
    }
    let client = null;
    let pool = null;
    let fake = null;
    try {
        await H.start();
        const { c, name } = await H.freshDb('default-grants');
        client = c;
        c.on('error', () => {});
        await c.query(migrationSql);
        const adminId = await H.makeAuthUser(c, 'boss@admin.zoe.test');
        await c.query('insert into public.platform_admins (user_id) values ($1)', [adminId]);
        const clerkId = await H.makeAuthUser(c, 'clerk@admin.zoe.test');
        pool = new H.PG.Pool({ host: '127.0.0.1', port: c.connectionParameters.port, user: 'postgres', database: name, max: 8 });
        pool.on('error', () => {});
        fake = await startFakeSupabase({ pool, pgTypes: H.PG.types });
        fake.addUser('boss@admin.zoe.test', 'boss-pass-123', adminId);
        fake.addUser('clerk@admin.zoe.test', 'clerk-pass-123', clerkId);
        const PUB = 'sb_publishable_' + 'k'.repeat(32);
        const SERVICE = { role: 'service_role' };
        const ADMIN = await H.sessionClaims(c, { role: 'authenticated', sub: adminId });
        // សួរ Server ដោយ token Admin ចាស់រហូតដល់ 401 (ការដក session ដោយ logout ប្រហែលមិនទាន់ចុះ) ឬអស់ពិដាន ➜ status ចុងក្រោយ
        const revokedStatus = async (token) => {
            let status = 0;
            for (let i = 0; i < 40; i++) {
                status = (await fetch(fake.url + '/rest/v1/tenants?select=id&limit=1', { headers: { apikey: PUB, Authorization: 'Bearer ' + token } })).status;
                if (status === 401) break;
                await sleep(25);
            }
            return status;
        };

        const K = buildKeygen();
        const C = K.ctx;
        const el = K.dom.el;
        const fill = (url, key, email, pw) => { K.set('sbAdminUrlInput', url); K.set('sbAdminKeyInput', key); K.set('sbAdminEmailInput', email); K.set('sbAdminPasswordInput', pw); };
        const panelOpen = () => !el('sbAdminPanel').hidden();
        const alertsSince = (n) => K.log.alerts.slice(n);

        console.log('   · Secret key / config ខុស');
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ ផ្ទាំង Admin លាក់ពេលចាប់ផ្តើម (class hidden ក្នុង index.html)', !panelOpen() && el('sbAdminLogoutBtn').hidden());
        const service = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.x';
        for (const [label, key] of [['sb_secret_…', 'sb_secret_' + 's'.repeat(30)], ['JWT service_role', service]]) {
            fill(fake.url, key, 'boss@admin.zoe.test', 'boss-pass-123');
            const a = K.log.alerts.length;
            const f = K.log.fetches.length;
            await C.sbAdminLogin();
            ok('Secret key (' + label + ') ➜ បដិសេធ មុនបណ្តាញ · មិនរក្សាទុក · ផ្ទាំងនៅលាក់',
                K.log.fetches.length === f && /Secret key/.test(alertsSince(a).join()) && !panelOpen()
                && String(K.store.getItem(C.SB_ADMIN_CONFIG_KEY) || '').indexOf(key) === -1, { alerts: alertsSince(a), fetches: K.log.fetches.length - f });
        }

        console.log('   · ពាក្យសម្ងាត់ខុស · គណនីមិនមែន Admin');
        fill(fake.url + '/', PUB, 'Boss@Admin.Zoe.Test', 'wrong-pass');
        let a = K.log.alerts.length;
        await C.sbAdminLogin();
        ok('ពាក្យសម្ងាត់ខុស ➜ «មិនត្រឹមត្រូវ» · ផ្ទាំងលាក់ · វាលពាក្យសម្ងាត់ទទេ', /មិនត្រឹមត្រូវ/.test(alertsSince(a).join()) && !panelOpen()
            && el('sbAdminPasswordInput').value === '', alertsSince(a));
        fill(fake.url, PUB, 'clerk@admin.zoe.test', 'clerk-pass-123');
        a = K.log.alerts.length;
        await C.sbAdminLogin();
        ok('គណនីមិនមែន Admin (គ្មានក្នុង platform_admins) ➜ សារ forbidden · ផ្ទាំងលាក់ · គ្មាន session',
            alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT.forbidden && !panelOpen() && C.sbAdminSession === null, alertsSince(a));
        ok('ពាក្យសម្ងាត់មិនសល់ក្នុងវាល · ក្នុង storage', el('sbAdminPasswordInput').value === '' && [...K.store._map.values()].join().indexOf('clerk-pass-123') === -1);

        console.log('   · Admin ចូល ➜ បញ្ជីហាង');
        fill(fake.url + '/', PUB, 'Boss@Admin.Zoe.Test', 'boss-pass-123');
        a = K.log.alerts.length;
        await C.sbAdminLogin();
        await drain();
        ok('Admin ➜ ផ្ទាំងបើក · ប៊ូតុងចាកចេញបង្ហាញ · ប៊ូតុងចូលលាក់ · toast ✅ · គ្មាន alert', panelOpen() && !el('sbAdminLogoutBtn').hidden()
            && el('sbAdminLoginBtn').hidden()
            && K.log.toasts.some((t) => /Admin/.test(t)) && alertsSince(a).length === 0, alertsSince(a));
        ok('បញ្ជីហាងទទេ ➜ «មិនទាន់មានហាង» (មិនមែន «អានមិនបាន»)', /មិនទាន់មានហាង/.test(el('sbTenantListBody').innerHTML), el('sbTenantListBody').innerHTML);

        // ⛔ បិទប្រអប់ PIN (`closeModal('pinModal')` ពិត ➜ invalidateSensitiveSession — ផ្លូវដដែលនឹង clearSigningKey · Signing Key ផុតពេលទំនេរ) មិនមែនការចាកចេញទេ ៖
        //    ផ្ទាំង Supabase នៅបើក ➜ ប៊ូតុងត្រូវដើរ។ កូដមុនកែ ៖ sbAdminIsCurrent() ពិនិត្យជំនាន់ session រសើបដែលចាប់ពេលចូល ➜ ប៊ូតុងទាំងអស់ return ស្ងាត់។
        console.log('   · បិទប្រអប់ PIN ក្រោយចូល Supabase ➜ ផ្ទាំងនៅប្រើបាន');
        const realCloseModal = vm.runInContext('(function () {\n' + ['closeModal', 'clearPinInputValues', 'clearKeypairOutputs'].map((n) => decls.get(n).text).join('\n')
            + '\nreturn closeModal;\n})()', C);
        const genBeforePin = vm.runInContext('sensitiveSessionGeneration', C);
        const pinModalEl = el('pinModal');
        if (pinModalEl && !pinModalEl.style) pinModalEl.style = {};
        realCloseModal('pinModal');
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ closeModal(\'pinModal\') ពិតឡើងជំនាន់ session រសើប', vm.runInContext('sensitiveSessionGeneration', C) > genBeforePin);
        const fPin = K.log.fetches.length;
        await C.sbAdminRefresh();
        await drain();
        ok('⛔ បិទប្រអប់ PIN ➜ session Supabase នៅ · 🔄 Refresh អានបញ្ជីហាងពិត (មិន return ស្ងាត់)',
            panelOpen() && C.sbAdminIsCurrent(C.sbAdminSession) && K.log.fetches.slice(fPin).some((f) => /\/rest\/v1\/tenants\?/.test(f.url)),
            { current: C.sbAdminIsCurrent(C.sbAdminSession), fetches: K.log.fetches.slice(fPin).map((f) => f.url) });
        const saved = JSON.parse(K.store.getItem(C.SB_ADMIN_CONFIG_KEY) || 'null');
        ok('Config ដែលរក្សាទុក = URL (គ្មាន / ចុង) · key · អ៊ីមែលអក្សរតូច — គ្មានពាក្យសម្ងាត់', !!saved && saved.url === fake.url && saved.key === PUB
            && saved.email === 'boss@admin.zoe.test' && Object.keys(saved).sort().join() === 'email,key,url', saved);
        const K2 = buildKeygen();
        K2.store.setItem(K2.ctx.SB_ADMIN_CONFIG_KEY, K.store.getItem(C.SB_ADMIN_CONFIG_KEY));
        K2.ctx.restoreSbAdminConfig();
        ok('restoreSbAdminConfig() បំពេញ URL/key/អ៊ីមែល ក្នុង tab ថ្មី (មិនមែនពាក្យសម្ងាត់)', K2.dom.el('sbAdminUrlInput').value === fake.url
            && K2.dom.el('sbAdminKeyInput').value === PUB && K2.dom.el('sbAdminPasswordInput').value === '');

        console.log('   · បង្កើតហាង (XSS) ➜ កូដអញ្ជើញម្ចាស់ហាង');
        const XSS = 'ហាង <img src=x onerror=alert(1)> "សុខា"';
        K.set('sbTenantNameInput', XSS);
        K.set('sbTenantBranchInput', '881859');
        K.set('sbTenantDaysInput', '30');
        a = K.log.alerts.length;
        const noModeCalls = K.rpcCalls('admin_create_tenant_v2');
        await C.sbCreateTenant();
        ok('មិនទាន់ជ្រើសរបៀបស្តារ ➜ alert restore-mode-invalid · គ្មាន RPC · គ្មានហាង', K.rpcCalls('admin_create_tenant_v2') === noModeCalls
            && alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['restore-mode-invalid']
            && (await c.query("select count(*)::int as n from public.tenants where branch_code = '881859'")).rows[0].n === 0, alertsSince(a));
        K.set('sbTenantRestoreModeSelect', 'palm');
        a = K.log.alerts.length;
        const t0 = Date.now();
        await C.sbCreateTenant();
        await drain();
        const tRow = (await c.query("select * from public.tenants where branch_code = '881859'")).rows[0];
        ok('ហាងចុះក្នុង DB ៖ ឈ្មោះ · សាខា · ផុតកំណត់ ≈ ឥឡូវ + ៣០ ថ្ងៃ', !!tRow && tRow.name === XSS && !tRow.revoked
            && Math.abs(tRow.expires_at.getTime() - (t0 + 30 * 86400000)) < 60000, tRow);
        ok('toast ✅ · គ្មាន alert · វាលឈ្មោះ/សាខា/របៀបស្តារសម្អាត', K.log.toasts.some((t) => /បានបង្កើតហាង/.test(t)) && alertsSince(a).length === 0
            && el('sbTenantNameInput').value === '' && el('sbTenantBranchInput').value === '' && el('sbTenantRestoreModeSelect').value === '', alertsSince(a));
        const policyOf = async (id) => (await c.query("select value from public.zoe_docs where tenant_id = $1 and root = 'zoew_restore_policy' and key = 'shop'", [id])).rows[0]?.value ?? null;
        const firstPolicy = tRow ? await policyOf(tRow.id) : null;
        ok('ហាងថ្មីមាន policy ស្តារក្នុង DB ៖ palm · scope = URL Supabase របស់ ZoeKeyGen + # + id ហាង · branch = សាខាហាង · epoch 1',
            !!firstPolicy && JSON.stringify(firstPolicy) === JSON.stringify({ v: 1, mode: 'palm', epoch: 1, scope: new URL(fake.url).origin + '#' + tRow.id, branch: '881859' }), firstPolicy);
        ok('បញ្ជីហាងបង្ហាញការស្តារ «ZTO Palm» · title = ការកែចុងក្រោយ (ពេល · អ៊ីមែល Admin)', /<span class="badge badge-active" title="កែចុងក្រោយ [^"]+ · boss@admin\.zoe\.test">ZTO Palm<\/span>/.test(el('sbTenantListBody').innerHTML), el('sbTenantListBody').innerHTML.slice(0, 300));
        const firstCode = el('sbInviteCodeText').textContent;
        const inv1 = (await c.query('select i.*, private.invite_code_hash($1) = i.code_hash as match from public.tenant_invites i where i.tenant_id = $2', [firstCode, tRow && tRow.id])).rows;
        ok('កូដអញ្ជើញម្ចាស់ហាង ៖ ក្នុង DB (hash ត្រូវ) · role owner · ប្រើ ១ ដង · ផុត ≈ ' + C.SB_INVITE_VALID_HOURS + ' ម៉ោង',
            inv1.length === 1 && inv1[0].match && inv1[0].role === 'owner' && inv1[0].max_uses === 1
            && Math.abs(inv1[0].expires_at.getTime() - (t0 + C.SB_INVITE_VALID_HOURS * 3600000)) < 60000, inv1);
        ok('ប្រអប់កូដបង្ហាញ · ស្លាក «ម្ចាស់ហាង»', !el('sbInviteResultBox').hidden() && /ម្ចាស់ហាង/.test(el('sbInviteResultLabel').textContent));
        ok('គ្មាន Base URL ➜ Link ទទេ + សារណែនាំ ⚠️ · គ្មាន QR', C.sbLastInvite && C.sbLastInvite.link === '' && /⚠️/.test(el('sbInviteLinkText').textContent)
            && el('sbInviteQrContainer').innerHTML === '');
        const listHtml = el('sbTenantListBody').innerHTML;
        ok('⛔ XSS ៖ ឈ្មោះហាងក្នុងបញ្ជី escape (គ្មាន <img ឆៅ)', listHtml.indexOf('<img') === -1 && listHtml.indexOf('&lt;img src=x onerror=alert(1)&gt;') !== -1);
        const label1 = el('sbInviteResultLabel').textContent;
        ok('ស្លាកកូដប្រើ textContent (ឈ្មោះហាងឆៅ ➜ មិនមែន HTML)', label1.indexOf(XSS) !== -1);
        let btns = rowButtons(listHtml);
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ ជួរដេកមានប៊ូតុង ៥ (sb-lookup · sb-restore · sb-invite · sb-extend · sb-revoke) ចង id ហាងពិត',
            btns.length === 5 && btns.every((b) => b.id === tRow.id) && btns.map((b) => b.action).sort().join() === 'sb-extend,sb-invite,sb-lookup,sb-restore,sb-revoke', btns);
        ok('ការចុចប៊ូតុងក្នុងបញ្ជីឆ្លង sbTenantAction(dataset.tenantId, dataset.action)',
            /getElementById\('sbTenantListBody'\)[\s\S]{0,400}sbTenantAction\(btn\.dataset\.tenantId, btn\.dataset\.action\)/.test(src));

        console.log('   · Setup Link ➜ ZoeW ពិត');
        K.store.setItem(C.SETUP_LINK_URL_KEY, 'https://zoew.example.app/');
        K.answers.confirm.push(true);
        await C.sbTenantAction(btns.find((b) => b.action === 'sb-invite').id, 'sb-invite');
        await drain();
        const ownerCode = el('sbInviteCodeText').textContent;
        const link = el('sbInviteLinkText').textContent;
        ok('ហាងគ្មានម្ចាស់ ➜ sb-invite ចេញកូដ «ម្ចាស់ហាង» ម្តងទៀត', /ម្ចាស់ហាង/.test(K.log.confirms[K.log.confirms.length - 1]) && ownerCode && ownerCode !== firstCode);
        const setupParam = (link.match(/^https:\/\/zoew\.example\.app\/#setup=([^&#]+)$/) || [])[1];
        ok('Link = <Base URL>/#setup=… (គ្មាន / ស្ទួន · កូដអញ្ជើញក្នុង fragment មិនទៅ server log)', !!setupParam, link);
        let decoded = null;
        let normalized = null;
        if (setupParam && !zoewMissing.length) {
            const Z = zoewApi();
            try { decoded = Z.decodeSetupPayload(decodeURIComponent(setupParam)); } catch (e) { decoded = { error: e.message }; }
            try {
                const linkConfig = Object.assign({}, decoded);
                delete linkConfig.invite;
                normalized = Z.normalizeSupabaseConfig(linkConfig);
            } catch (e) { normalized = { error: e.message }; }
        }
        ok('decodeSetupPayload() ពិតរបស់ ZoeW ➜ {supabaseUrl, supabaseKey, invite} (គ្មាន dsn)', !!decoded && decoded.supabaseUrl === fake.url
            && decoded.supabaseKey === PUB && decoded.invite === ownerCode
            && Object.keys(decoded).sort().join() === 'invite,supabaseKey,supabaseUrl', decoded);
        ok('normalizeSupabaseConfig() ពិតរបស់ ZoeW ទទួល Config ពី Link (គ្មាន extras)', !!normalized && normalized.config
            && normalized.config.supabaseUrl === fake.url && normalized.extras.length === 0, normalized);
        ok('⛔ Link គ្មានពាក្យសម្ងាត់ Admin · token · អ៊ីមែល Admin', link.indexOf('boss') === -1
            && Buffer.from(decodeURIComponent(setupParam || ''), 'base64').toString('utf8').search(/boss|access_token|eyJ/) === -1);
        ok('QR = Link ពេញ', !!K.log.qr && K.log.qr.data === link && /data-qr-len/.test(el('sbInviteQrContainer').innerHTML));
        const firstState = (await c.query('select revoked from public.tenant_invites where code_hash = private.invite_code_hash($1)', [firstCode])).rows[0];
        ok('កូដទី ១ នៅប្រើបាន (ការចេញថ្មីមិនបិទវា — ទាំង ២ ប្រើបាន ១ ដង)', !!firstState && firstState.revoked === false);

        console.log('   · កូដអញ្ជើញ ➜ ចុះឈ្មោះ (finish_registration ពិត)');
        const ownerUid = await H.makeAuthUser(c, 'sokha@users.zoew.invalid');
        const ownerHash = (await c.query('select private.invite_code_hash($1) as h', [ownerCode])).rows[0].h;
        const reg = await H.as(c, SERVICE, 'select * from public.finish_registration($1, $2, $3)', [ownerUid, ownerHash, 'sokha']);
        ok('កូដពីអេក្រង់ ➜ finish_registration ➜ ម្ចាស់ហាងរបស់ហាងដដែល', !!reg.rows && reg.rows[0].tenant_id === tRow.id && reg.rows[0].role === 'owner', reg);
        await C.sbAdminRefresh();
        const ownerListHtml = el('sbTenantListBody').innerHTML;
        ok('បញ្ជីបង្ហាញម្ចាស់ sokha ជាអក្សរដិត (sb-owner) · គ្មាន emoji នៅមុខឈ្មោះ',
            /<span class="sb-member sb-owner" title="ម្ចាស់ហាង">sokha<\/span>/.test(ownerListHtml) && !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*sokha/u.test(ownerListHtml), ownerListHtml.slice(0, 300));
        ok('ហាងគ្មានឧបករណ៍ ➜ គ្មានបន្ទាត់ឧបករណ៍ (មិនមែន «អានមិនបាន»)', ownerListHtml.indexOf('seat-device-line') === -1, ownerListHtml.slice(0, 400));
        console.log('   · ឧបករណ៍របស់ហាង (note_my_device ពិត ➜ member_devices)');
        const DEV_XSS = '<img src=x onerror=alert(2)> Pixel 8';
        const ownerSession = await H.sessionClaims(c, { role: 'authenticated', sub: ownerUid });
        const noted = await H.as(c, ownerSession, 'select public.note_my_device($1, $2, $3) as ok', ['a1b2c3d4e5f60718', DEV_XSS, 'Android 15']);
        ok('សមាជិកកត់ឧបករណ៍ (RPC ពិត)', !!noted.rows && noted.rows[0].ok === true, noted.error);
        await C.sbAdminRefresh();
        const devHtml = el('sbTenantListBody').innerHTML;
        const devLine = (devHtml.match(/<div class="seat-device-line"(?: data-live="[a-z]+")?>([^<]*)<\/div>/) || [])[1] || '';
        ok('បន្ទាត់ឧបករណ៍ក្រោមហាង ៖ model · ប្រព័ន្ធ · Serial · គណនី · ថ្ងៃប្រើចុងក្រោយ (គ្មាន emoji)',
            decodeEntities(devLine).indexOf(DEV_XSS + ' · Android 15 · Serial a1b2c3d4e5f60718 · sokha · ប្រើចុងក្រោយ ') === 0
            && !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(decodeEntities(devLine)), devLine);
        ok('⛔ XSS ៖ model ឧបករណ៍ escape (គ្មាន <img ឆៅ)', devHtml.indexOf('<img') === -1 && devHtml.indexOf('&lt;img src=x onerror=alert(2)&gt;') !== -1);
        if (typeof C.sbActivityRefresh === 'function') {
            console.log('   · 🟢 ហាងកំពុងប្រើ (member_devices.last_seen ពិត · ម៉ោង Postgres zoe_now)');
            const cardOf = (html) => html.split('<div class="kg-item" ').find((part) => part.indexOf('data-tenant-card="' + tRow.id + '"') !== -1) || '';
            const liveCard = cardOf(devHtml);
            ok('🟢 ឧបករណ៍ទើបប្រើ ➜ ចំណុច data-live="on" មុនឈ្មោះហាង · «កំពុងប្រើ · ១ ឧបករណ៍» · បន្ទាត់ឧបករណ៍ data-live="on" «ប្រើចុងក្រោយ ឥឡូវនេះ»',
                /<span class="kg-live" data-live="on" role="img" aria-label="កំពុងប្រើ"[^>]*><\/span><b>/.test(liveCard) && liveCard.indexOf('កំពុងប្រើ · ១ ឧបករណ៍') !== -1
                && /<div class="seat-device-line" data-live="on">[^<]*ប្រើចុងក្រោយ ឥឡូវនេះ<\/div>/.test(liveCard), liveCard.slice(0, 700));
            ok('🟢 ពន្យល់ក្រោមតម្រង ៖ «១០ នាទីចុងក្រោយ» មកពីថេរ SB_DEVICE_LIVE_MS · ម៉ោងធ្វើបច្ចុប្បន្នភាព',
                C.SB_DEVICE_LIVE_MS === 10 * 60 * 1000 && /កំពុងប្រើ = មានឧបករណ៍បើក App ក្នុង ១០ នាទីចុងក្រោយ · ធ្វើបច្ចុប្បន្នភាពរាល់នាទី \(/.test(el('sbLiveLegend').innerHTML),
                el('sbLiveLegend').innerHTML);
            const RealDate = Date;
            const SKEW = 2 * 3600000;
            class SkewDate extends RealDate {
                constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + SKEW); }
                static now() { return RealDate.now() + SKEW; }
            }
            const realGsn = C.getServerNow;
            C.Date = SkewDate;
            C.getServerNow = () => RealDate.now() + SKEW;
            let skewCard = '';
            try {
                await C.sbActivityRefresh(true);
                skewCard = cardOf(el('sbTenantListBody').innerHTML);
            } finally {
                C.Date = RealDate;
                C.getServerNow = realGsn;
            }
            ok('⛔ ម៉ោងកុំព្យូទ័រ Admin លឿន ២ ម៉ោង ➜ ហាងនៅ 🟢 «កំពុងប្រើ» (អាយុ last_seen វាស់តាម Postgres `zoe_now` មិនមែនម៉ោងឧបករណ៍)',
                /data-live="on"/.test(skewCard) && skewCard.indexOf('កំពុងប្រើ · ១ ឧបករណ៍') !== -1 && K.rpcCalls('zoe_now') >= 1, skewCard.slice(0, 500));
            await c.query("update public.member_devices set last_seen = now() - interval '15 minutes' where serial = 'a1b2c3d4e5f60718'");
            const useBefore = C.sbAdminLastUseAt;
            await C.sbActivityRefresh(true);
            const dayCard = cardOf(el('sbTenantListBody').innerHTML);
            ok('ប្រើចុងក្រោយ ១៥ នាទីមុន (> ១០ នាទី) ➜ ចំណុចលឿង data-live="day" · «ប្រើចុងក្រោយ ១៥ នាទីមុន» · ឧបករណ៍ data-live="day"',
                /<span class="kg-live" data-live="day"/.test(dayCard) && dayCard.indexOf('ប្រើចុងក្រោយ ១៥ នាទីមុន') !== -1
                && /<div class="seat-device-line" data-live="day">/.test(dayCard) && !/data-live="on"/.test(dayCard), dayCard.slice(0, 500));
            ok('⛔ ការធ្វើបច្ចុប្បន្នភាពរាល់នាទី មិនរាប់ជាសកម្មភាព Admin (មិនពន្យារការចាកចេញពេលមិនប្រើ)', C.sbAdminLastUseAt === useBefore, { useBefore, after: C.sbAdminLastUseAt });
            await c.query("update public.member_devices set last_seen = now() - interval '50 hours' where serial = 'a1b2c3d4e5f60718'");
            await C.sbActivityRefresh(true);
            const offCard = cardOf(el('sbTenantListBody').innerHTML);
            ok('មិនបានប្រើ ២ ថ្ងៃ ➜ ចំណុចប្រផេះ data-live="off" · «មិនបានប្រើ ២ ថ្ងៃ» · ឧបករណ៍មានថ្ងៃខែ',
                /<span class="kg-live" data-live="off"/.test(offCard) && offCard.indexOf('មិនបានប្រើ ២ ថ្ងៃ') !== -1
                && /<div class="seat-device-line" data-live="off">[^<]*ប្រើចុងក្រោយ ២ ថ្ងៃមុន \(/.test(offCard), offCard.slice(0, 500));
            const fetchesBefore = K.log.fetches.length;
            await C.sbActivityRefresh(false);
            ok('ទើបធ្វើបច្ចុប្បន្នភាព (< SB_ACTIVITY_STALE_MS) ➜ មិនអានម្តងទៀត', K.log.fetches.length === fetchesBefore);
            K.dom.document.hidden = true;
            await C.sbActivityRefresh(true);
            delete K.dom.document.hidden;
            C.sbActivityOwner = {};
            await C.sbActivityRefresh(true);
            C.sbActivityOwner = null;
            ok('ផ្ទាំងលាក់ · ការអានពេញកំពុងដំណើរការ ➜ មិនអាន', K.log.fetches.length === fetchesBefore);
            await c.query('revoke select on table public.member_devices from authenticated');
            await C.sbActivityRefresh(true);
            const staleHtml = el('sbTenantListBody').innerHTML;
            const staleLegend = el('sbLiveLegend').innerHTML;
            await c.query('grant select on table public.member_devices to authenticated');
            ok('⛔ ធ្វើបច្ចុប្បន្នភាពមិនបាន ➜ រក្សាទិន្នន័យចុងក្រោយ (មិនប្រែជា «គ្មាន») · ពន្យល់ «⚠️ ធ្វើបច្ចុប្បន្នភាពមិនបាន — ទិន្នន័យពេល …»',
                /data-live="off"/.test(cardOf(staleHtml)) && staleHtml.indexOf('អានបញ្ជីឧបករណ៍មិនបាន') === -1 && /⚠️ ធ្វើបច្ចុប្បន្នភាពមិនបាន — ទិន្នន័យពេល /.test(staleLegend), staleLegend);
            await C.sbActivityRefresh(true);
            ok('អានបានវិញ ➜ លុបការព្រមាន', !/ធ្វើបច្ចុប្បន្នភាពមិនបាន/.test(el('sbLiveLegend').innerHTML), el('sbLiveLegend').innerHTML);
        }
        await c.query('revoke select on table public.member_devices from authenticated');
        await C.sbAdminRefresh();
        const devFailHtml = el('sbTenantListBody').innerHTML;
        await c.query('grant select on table public.member_devices to authenticated');
        await c.query('revoke select on table public.tenant_members from authenticated');
        await C.sbAdminRefresh();
        const memFailHtml = el('sbTenantListBody').innerHTML;
        const aMem = K.log.alerts.length;
        const rMem = K.rpcCalls('admin_issue_invite');
        await C.sbTenantAction(tRow.id, 'sb-invite');
        await drain();
        await c.query('grant select on table public.tenant_members to authenticated');
        ok('⛔ អានគណនីមិនបាន ➜ «⚠️ អានបញ្ជីគណនីមិនបាន» (មិនមែន «-» ដូចគ្មានគណនី) · 🎟️ មិនចេញកូដអញ្ជើញ (តួនាទីពីបញ្ជីដែលអានមិនបាន ➜ ម្ចាស់ទី ២) ➜ សារឲ្យ Refresh',
            /អានបញ្ជីគណនីមិនបាន/.test(memFailHtml) && memFailHtml.indexOf('>sokha<') === -1 && K.rpcCalls('admin_issue_invite') === rMem
            && /Refresh/.test(K.log.alerts.slice(aMem).join()), { html: memFailHtml.slice(0, 300), alerts: K.log.alerts.slice(aMem) });
        ok('អានឧបករណ៍មិនបាន ➜ «⚠️ អានបញ្ជីឧបករណ៍មិនបាន» (មិនមែន «គ្មាន») · ហាង និងសមាជិកនៅបង្ហាញ',
            /អានបញ្ជីឧបករណ៍មិនបាន/.test(devFailHtml) && /sb-owner" title="ម្ចាស់ហាង">sokha</.test(devFailHtml) && devFailHtml.indexOf('a1b2c3d4e5f60718') === -1, devFailHtml.slice(0, 400));
        await C.sbAdminRefresh();
        K.answers.confirm.push(true);
        await C.sbTenantAction(tRow.id, 'sb-invite');
        await drain();
        const memberCode = el('sbInviteCodeText').textContent;
        const memberInv = (await c.query('select role, tenant_id from public.tenant_invites where code_hash = private.invite_code_hash($1)', [memberCode])).rows[0];
        ok('ហាងមានម្ចាស់ ➜ sb-invite ចេញកូដ «បុគ្គលិក» (role member ក្នុង DB)', /បុគ្គលិក/.test(K.log.confirms[K.log.confirms.length - 1])
            && !!memberInv && memberInv.role === 'member' && memberInv.tenant_id === tRow.id && /បុគ្គលិក/.test(el('sbInviteResultLabel').textContent), memberInv);
        const confirmsBefore = K.log.confirms.length;
        K.answers.confirm.push(false);
        const invCalls = K.rpcCalls('admin_issue_invite');
        await C.sbTenantAction(tRow.id, 'sb-invite');
        ok('បដិសេធ confirm ➜ គ្មាន RPC', K.rpcCalls('admin_issue_invite') === invCalls && K.log.confirms.length === confirmsBefore + 1);

        console.log('   · ការផ្ទៀងផ្ទាត់ · សាខាស្ទួន · ចុចពីរដង');
        const createCalls = () => K.rpcCalls('admin_create_tenant_v2');
        K.set('sbTenantRestoreModeSelect', 'palm');
        for (const [label, nm, br, days] of [['សាខាមានដកឃ្លា', 'X', '88 18', '30'], ['ឈ្មោះ ១២១ តួ', 'ក'.repeat(121), '990001', '30'],
            ['ថ្ងៃ 0', 'X', '990001', '0'], ['ថ្ងៃ ' + (C.SB_TENANT_DAYS_MAX + 1), 'X', '990001', String(C.SB_TENANT_DAYS_MAX + 1)], ['ថ្ងៃ 1.5', 'X', '990001', '1.5']]) {
            K.set('sbTenantNameInput', nm); K.set('sbTenantBranchInput', br); K.set('sbTenantDaysInput', days);
            const before = createCalls();
            a = K.log.alerts.length;
            await C.sbCreateTenant();
            ok('បដិសេធក្នុង App (' + label + ') ➜ alert · គ្មាន RPC', createCalls() === before && alertsSince(a).length === 1, alertsSince(a));
        }
        K.set('sbTenantNameInput', 'ហាងទី ២'); K.set('sbTenantBranchInput', '881859'); K.set('sbTenantDaysInput', '30');
        a = K.log.alerts.length;
        const toastsBefore = K.log.toasts.length;
        await C.sbCreateTenant();
        ok('សាខាស្ទួន ➜ សារ branch-taken (409 ពី Postgres ពិត) · គ្មាន toast · វាលមិនសម្អាត', alertsSince(a).length === 1
            && alertsSince(a)[0].indexOf(C.SB_ADMIN_ERROR_TEXT['branch-taken']) !== -1 && K.log.toasts.length === toastsBefore
            && el('sbTenantBranchInput').value === '881859', alertsSince(a));
        K.set('sbTenantBranchInput', '770001');
        K.set('sbTenantRestoreModeSelect', 'cookie');
        const before2 = createCalls();
        await Promise.all([C.sbCreateTenant(), C.sbCreateTenant()]);
        await drain();
        const n770 = (await c.query("select count(*)::int as n from public.tenants where branch_code = '770001'")).rows[0].n;
        ok('ចុចពីរដងជាប់គ្នា ➜ RPC ១ · ហាង ១', createCalls() === before2 + 1 && n770 === 1, { calls: createCalls() - before2, n770 });
        const policy770 = await policyOf((await c.query("select id from public.tenants where branch_code = '770001'")).rows[0].id);
        ok('ហាង Cookie ➜ policy mode cookie · branch 770001 · epoch 1', !!policy770 && policy770.mode === 'cookie' && policy770.branch === '770001' && policy770.epoch === 1, policy770);
        const failedBranch = await H.as(c, ADMIN, 'select * from public.admin_create_tenant_v2($1, $2, now() + interval \'1 day\', $3, $4)', ['dup', '770001', 'palm', new URL(fake.url).origin]);
        ok('សាខាស្ទួនតាម RPC ថ្មី ➜ branch-taken · មិនមានហាង ឬ policy ទី ២', !!failedBranch.error && failedBranch.error.message === 'branch-taken'
            && (await c.query("select count(*)::int as n from public.tenants where name = 'dup'")).rows[0].n === 0, failedBranch.error);
        ok('ប៊ូតុងដោះក្រោយការងារចប់', el('sbCreateTenantBtn').disabled === false && el('sbAdminLoginBtn').disabled === false && C.sbAdminBusy === false);

        console.log('   · ពន្យារ · បិទ/បើក');
        const tid770 = (await c.query("select id from public.tenants where branch_code = '770001'")).rows[0].id;
        const exp0 = (await c.query('select expires_at from public.tenants where id = $1', [tid770])).rows[0].expires_at.getTime();
        K.answers.prompt.push('10');
        await C.sbTenantAction(tid770, 'sb-extend');
        const exp1 = (await c.query('select expires_at from public.tenants where id = $1', [tid770])).rows[0].expires_at.getTime();
        ok('ពន្យារ ១០ ថ្ងៃលើហាងសកម្ម ➜ ចាស់ + ១០ ថ្ងៃ (មិនមែនឥឡូវ + ១០)', Math.abs(exp1 - (exp0 + 10 * 86400000)) < 2000, { exp0, exp1 });
        await c.query("update public.tenants set expires_at = now() - interval '3 days' where id = $1", [tid770]);
        await C.sbAdminRefresh();
        btns = rowButtons(el('sbTenantListBody').innerHTML);
        ok('ហាងផុតកំណត់ ➜ ស្លាក «ផុតកំណត់»', /badge-expired">ផុតកំណត់/.test(el('sbTenantListBody').innerHTML));
        const t5 = Date.now();
        K.answers.prompt.push(' 5 ');
        await C.sbTenantAction(tid770, 'sb-extend');
        const exp2 = (await c.query('select expires_at from public.tenants where id = $1', [tid770])).rows[0].expires_at.getTime();
        ok('ពន្យារ ៥ ថ្ងៃលើហាងផុតកំណត់ ➜ ឥឡូវ + ៥ ថ្ងៃ', Math.abs(exp2 - (t5 + 5 * 86400000)) < 60000, { exp2, want: t5 + 5 * 86400000 });
        const updCalls = () => K.rpcCalls('admin_update_tenant') + K.rpcCalls('admin_extend_tenant');
        let u0 = updCalls();
        K.answers.prompt.push(null);
        await C.sbTenantAction(tid770, 'sb-extend');
        a = K.log.alerts.length;
        for (const raw of ['abc', '5abc', '2.5', '0']) {
            K.answers.prompt.push(raw);
            await C.sbTenantAction(tid770, 'sb-extend');
        }
        ok('prompt បោះបង់ · មិនមែនចំនួនគត់ពេញ («abc» · «5abc» · «2.5» · «0») ➜ alert · គ្មាន RPC', updCalls() === u0 && alertsSince(a).length === 4, alertsSince(a));
        console.log('   · ពន្យារពីឧបករណ៍ ២ (ជួរ cache ចាស់)');
        await C.sbAdminRefresh();
        const expTxt = async () => (await c.query('select expires_at::text as e from public.tenants where id = $1', [tid770])).rows[0].e;
        await c.query("update public.tenants set expires_at = expires_at + interval '365 days' where id = $1", [tid770]);
        const expOther = await expTxt();
        a = K.log.alerts.length;
        K.answers.prompt.push('7');
        await C.sbTenantAction(tid770, 'sb-extend');
        const expStale = await expTxt();
        ok('ឧបករណ៍ផ្សេងពន្យាររួច (cache ចាស់) ➜ +7 ត្រូវបដិសេធ (tenant-changed) · ថ្ងៃផុតកំណត់មិនខ្លីវិញ (៣៦៥ ថ្ងៃមិនបាត់)',
            expStale === expOther && alertsSince(a).join().indexOf(C.SB_ADMIN_ERROR_TEXT['tenant-changed'] || '\u0000') !== -1, { alerts: alertsSince(a), expOther, expStale });
        K.answers.prompt.push('7');
        await C.sbTenantAction(tid770, 'sb-extend');
        const exp7 = (await c.query("select expires_at = $2::timestamptz + interval '7 days' as ok from public.tenants where id = $1", [tid770, expOther])).rows[0].ok;
        ok('ក្រោយបដិសេធ បញ្ជីធ្វើបច្ចុប្បន្នភាពខ្លួនឯង ➜ ពន្យារ +7 ពីថ្ងៃថ្មី (មិនមែនពីជួរចាស់)', exp7 === true);
        K.answers.confirm.push(true);
        await C.sbTenantAction(tid770, 'sb-revoke');
        const rev1 = (await c.query('select revoked from public.tenants where id = $1', [tid770])).rows[0].revoked;
        btns = rowButtons(el('sbTenantListBody').innerHTML);
        const revBtn = btns.find((b) => b.id === tid770 && b.action === 'sb-revoke');
        ok('បិទហាង ➜ revoked = true · ស្លាក «បិទ» · ប៊ូតុង «បើកវិញ»', rev1 === true && !!revBtn && /បើកវិញ/.test(revBtn.text), revBtn);
        a = K.log.alerts.length;
        K.answers.confirm.push(true);
        await C.sbTenantAction(tid770, 'sb-invite');
        ok('ហាងបិទ ➜ ចេញកូដអញ្ជើញមិនបាន (សារ tenant-inactive ពី RPC ពិត)', alertsSince(a).join().indexOf(C.SB_ADMIN_ERROR_TEXT['tenant-inactive']) !== -1, alertsSince(a));
        K.answers.confirm.push(true);
        await C.sbTenantAction(tid770, 'sb-revoke');
        ok('បើកវិញ ➜ revoked = false', (await c.query('select revoked from public.tenants where id = $1', [tid770])).rows[0].revoked === false);
        u0 = updCalls();
        await C.sbTenantAction('00000000-0000-0000-0000-000000000000', 'sb-extend');
        await C.sbTenantAction(tid770, 'sb-unknown');
        ok('id ហាងមិនស្គាល់ · action មិនស្គាល់ ➜ គ្មាន RPC', updCalls() === u0);

        console.log('   · ការស្តារ (admin_set_restore_policy · admin_restore_policies)');
        const origin = new URL(fake.url).origin;
        const setCalls = () => K.rpcCalls('admin_set_restore_policy');
        await C.sbAdminRefresh();
        let s0 = setCalls();
        K.answers.prompt.push(null);
        await C.sbTenantAction(tid770, 'sb-restore');
        a = K.log.alerts.length;
        for (const raw of ['abc', '0', '4', '1.5', '', 'palm ', 'constructor']) {
            K.answers.prompt.push(raw);
            await C.sbTenantAction(tid770, 'sb-restore');
        }
        ok('ប្រអប់បោះបង់ · តម្លៃមិនមែនគន្លឹះរបៀប («abc» · «0» · «4» · «1.5» · ទទេ · «palm » · «constructor») ➜ alert restore-mode-invalid · គ្មាន RPC', setCalls() === s0
            && alertsSince(a).length === 7 && alertsSince(a).every((t) => t === C.SB_ADMIN_ERROR_TEXT['restore-mode-invalid']), alertsSince(a));
        const restoreAsk = K.log.asks[K.log.asks.length - 1];
        ok('ប្រអប់ការស្តារ ៖ ប្រភេទជ្រើស · របៀបបច្ចុប្បន្ន «ZTO Cookie» ជ្រើសរួច · ការកែចុងក្រោយ · ជម្រើសទាំង ៣ តាម SB_RESTORE_MODES (គន្លឹះ + ស្លាក)',
            !!restoreAsk && restoreAsk.kind === 'choice' && restoreAsk.value === 'cookie'
            && /បច្ចុប្បន្ន ៖ ZTO Cookie · កែចុងក្រោយ [^·]+ · boss@admin\.zoe\.test/.test(restoreAsk.text)
            && JSON.stringify(restoreAsk.options.map((o) => [o.value, o.label])) === JSON.stringify(Object.keys(C.SB_RESTORE_MODES).map((m) => [m, C.SB_RESTORE_MODES[m]])),
            restoreAsk);
        const confirmsBeforeRestore = K.log.confirms.length;
        K.answers.prompt.push('local');
        await C.sbTenantAction(tid770, 'sb-restore');
        ok('ជ្រើសក្នុងប្រអប់ = ការបញ្ជាក់ (គ្មាន confirm() ទី ២)', K.log.confirms.length === confirmsBeforeRestore);
        const local770 = await policyOf(tid770);
        ok('ប្ដូរទៅ «Sheet / គ្មាន ZTO» ➜ mode local · branch ទទេ · epoch 2 · scope ដដែល', !!local770 && local770.mode === 'local' && local770.branch === ''
            && local770.epoch === 2 && local770.scope === origin + '#' + tid770, local770);
        ok('បញ្ជីបង្ហាញ «Sheet / គ្មាន ZTO»', /<span class="badge badge-active" title="កែចុងក្រោយ [^"]+">Sheet \/ គ្មាន ZTO<\/span>/.test(el('sbTenantListBody').innerHTML));
        const other = await H.as(c, ADMIN, 'select public.admin_set_restore_policy($1, $2, $3, $4) as r', [tid770, 'cookie', origin, 2]);
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ ឧបករណ៍ផ្សេងប្ដូរទៅ cookie (epoch 3)', !!other.rows && other.rows[0].r.epoch === 3, other.error);
        a = K.log.alerts.length;
        K.answers.prompt.push('palm');
        await C.sbTenantAction(tid770, 'sb-restore');
        const stale770 = await policyOf(tid770);
        ok('cache ចាស់ (epoch 2) ➜ policy-changed · policy របស់ឧបករណ៍ផ្សេងមិនត្រូវសរសេរជាន់ · បញ្ជីធ្វើបច្ចុប្បន្នភាព', stale770.mode === 'cookie' && stale770.epoch === 3
            && alertsSince(a).join().indexOf(C.SB_ADMIN_ERROR_TEXT['policy-changed']) !== -1 && !!C.sbPolicyCache[tid770] && C.sbPolicyCache[tid770].epoch === 3,
            { stale770, alerts: alertsSince(a) });
        K.answers.prompt.push('palm');
        await C.sbTenantAction(tid770, 'sb-restore');
        const palm770 = await policyOf(tid770);
        ok('ក្រោយ Refresh ➜ ប្ដូរទៅ Palm បាន (epoch 4 · branch = សាខាហាង)', palm770.mode === 'palm' && palm770.epoch === 4 && palm770.branch === '770001', palm770);
        await c.query("update public.tenants set branch_code = '770002' where id = $1", [tid770]);
        await C.sbAdminRefresh();
        ok('ប្ដូរលេខសាខាហាង ➜ ការស្តារ «⚠️ សាខាមិនត្រូវ»', /badge-revoked"(?: title="[^"]*")?>⚠️ សាខាមិនត្រូវ</.test(el('sbTenantListBody').innerHTML));
        K.answers.prompt.push('palm');
        await C.sbTenantAction(tid770, 'sb-restore');
        const fixed770 = await policyOf(tid770);
        ok('កំណត់ម្តងទៀត ➜ branch = សាខាថ្មី 770002 · epoch 5', fixed770.branch === '770002' && fixed770.epoch === 5 && fixed770.mode === 'palm', fixed770);
        await c.query("update public.tenants set branch_code = '770001' where id = $1", [tid770]);
        await C.sbAdminRefresh();
        K.answers.prompt.push('palm');
        await C.sbTenantAction(tid770, 'sb-restore');
        const legacy = await H.as(c, ADMIN, "select * from public.admin_create_tenant($1, $2, now() + interval '30 days')", ['ហាងចាស់', '550001']);
        const tidLegacy = legacy.rows ? legacy.rows[0].id : null;
        await C.sbAdminRefresh();
        ok('ហាងដែលបង្កើតដោយ RPC ចាស់ (គ្មាន policy) ➜ «⚠️ មិនទាន់កំណត់»', !!tidLegacy && /badge-revoked" title="">⚠️ មិនទាន់កំណត់</.test(el('sbTenantListBody').innerHTML), legacy.error);
        K.answers.prompt.push('cookie');
        await C.sbTenantAction(tidLegacy, 'sb-restore');
        const legacyPolicy = tidLegacy ? await policyOf(tidLegacy) : null;
        ok('កំណត់ការស្តារហាងគ្មាន policy (epoch ដែលរំពឹង 0) ➜ cookie · epoch 1 · branch = សាខាហាង', !!legacyPolicy && legacyPolicy.mode === 'cookie'
            && legacyPolicy.epoch === 1 && legacyPolicy.branch === '550001' && legacyPolicy.scope === origin + '#' + tidLegacy, legacyPolicy);
        await H.as(c, SERVICE, 'select public.zoe_admin_write($1, $2, $3::jsonb) as r', [tidLegacy, 'restore_policy_foreign_scope1', JSON.stringify([{ k: 'set',
            p: ['zoew_restore_policy', 'shop'], v: { v: 1, mode: 'cookie', scope: 'https://other-project.supabase.co#' + tidLegacy, branch: '550001', epoch: 2 } }])]);
        await C.sbAdminRefresh();
        ok('policy ដែល scope ជា project ផ្សេង ➜ «⚠️ URL មិនត្រូវ»', /badge-revoked"(?: title="[^"]*")?>⚠️ URL មិនត្រូវ</.test(el('sbTenantListBody').innerHTML));
        K.answers.prompt.push('cookie');
        await C.sbTenantAction(tidLegacy, 'sb-restore');
        const rescoped = await policyOf(tidLegacy);
        ok('កំណត់ម្តងទៀត ➜ scope = URL Supabase របស់ ZoeKeyGen · epoch 3', rescoped.scope === origin + '#' + tidLegacy && rescoped.epoch === 3, rescoped);
        await c.query('revoke execute on function public.admin_restore_policies() from authenticated');
        await C.sbAdminRefresh();
        const readFailHtml = el('sbTenantListBody').innerHTML;
        a = K.log.alerts.length;
        s0 = setCalls();
        await C.sbTenantAction(tid770, 'sb-restore');
        await c.query('grant execute on function public.admin_restore_policies() to authenticated');
        ok('⛔ អាន policy មិនបាន ➜ «⚠️ អានមិនបាន» (មិនមែន «មិនទាន់កំណត់») · ប្ដូរមិនបាន ➜ សារឲ្យ Refresh · គ្មាន RPC',
            /badge-expired">⚠️ អានមិនបាន</.test(readFailHtml) && readFailHtml.indexOf('មិនទាន់កំណត់') === -1 && setCalls() === s0 && /Refresh/.test(alertsSince(a).join()),
            { html: readFailHtml.slice(0, 300), alerts: alertsSince(a) });
        fake.setRpcHook(({ fn, phase }) => fn === 'admin_restore_policies' && phase === 'before'
            ? { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.admin_restore_policies', details: null, hint: null } } : null);
        await C.sbAdminRefresh();
        const missingHtml = el('sbTenantListBody').innerHTML;
        a = K.log.alerts.length;
        s0 = setCalls();
        await C.sbTenantAction(tid770, 'sb-restore');
        fake.setRpcHook(null);
        ok('⛔ Supabase មិនទាន់មាន admin_restore_policies (PGRST202) ➜ «⚠️ អានមិនបាន» · ប្ដូរមិនបាន ➜ សារណែនាំ migration (មិនមែន Refresh ដែលមិនជួយ) · គ្មាន RPC',
            /badge-expired">⚠️ អានមិនបាន</.test(missingHtml) && setCalls() === s0 && alertsSince(a).join() === C.SB_ADMIN_MISSING_RPC_TEXT,
            { html: missingHtml.slice(0, 300), alerts: alertsSince(a) });
        await C.sbAdminRefresh();
        a = K.log.alerts.length;
        const p0 = K.log.prompts.length;
        K.answers.prompt.push(null);
        await C.sbTenantAction(tid770, 'sb-restore');
        ok('ទិសផ្ទុយ ៖ អាន policy បានវិញ ➜ ប្ដូរបើកវិញ (prompt បង្ហាញ · គ្មានសារ)', K.log.prompts.length === p0 + 1 && alertsSince(a).length === 0,
            { prompts: K.log.prompts.length - p0, alerts: alertsSince(a) });
        ok('Supabase គ្មាន RPC ថ្មី (migration មិនទាន់អនុវត្ត ➜ PGRST202) ➜ សារណែនាំ migration មិនមែនកូដឆៅ',
            C.sbAdminErrorText({ ok: false, status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.admin_create_tenant_v2' } }) === C.SB_ADMIN_MISSING_RPC_TEXT);

        console.log('   · កូដប្តូរពាក្យសម្ងាត់');
        const resetCalls = () => K.rpcCalls('admin_issue_reset_code');
        let r0 = resetCalls();
        K.set('sbResetUsernameInput', 'A!');
        a = K.log.alerts.length;
        await C.sbIssueResetCode();
        ok('ឈ្មោះខុសទម្រង់ ➜ alert · គ្មាន RPC', resetCalls() === r0 && alertsSince(a).length === 1);
        K.set('sbResetUsernameInput', 'nobody');
        a = K.log.alerts.length;
        await C.sbIssueResetCode();
        ok('ឈ្មោះមិនស្គាល់ ➜ សារ member-not-found (RPC ពិត)', alertsSince(a).join().indexOf(C.SB_ADMIN_ERROR_TEXT['member-not-found']) !== -1
            && el('sbResetResultBox').hidden(), alertsSince(a));
        K.set('sbResetUsernameInput', ' SoKha ');
        await C.sbIssueResetCode();
        const resetCode1 = C.sbLastResetCode;
        const rc1 = (await c.query('select used, user_id from public.member_reset_codes where code_hash = private.reset_code_hash($1)', [resetCode1])).rows[0];
        ok('កូដប្តូរពាក្យសម្ងាត់ ៖ ក្នុង DB សម្រាប់ sokha · មិនទាន់ប្រើ · បង្ហាញ «sokha ➜ កូដ»', !!rc1 && rc1.user_id === ownerUid && rc1.used === false
            && el('sbResetCodeText').textContent === 'sokha ➜ ' + resetCode1 && !el('sbResetResultBox').hidden(), rc1);
        await C.sbIssueResetCode();
        const rcOld = (await c.query('select used from public.member_reset_codes where code_hash = private.reset_code_hash($1)', [resetCode1])).rows[0];
        ok('ចេញកូដថ្មី ➜ កូដចាស់លែងប្រើបាន', !!rcOld && rcOld.used === true && C.sbLastResetCode !== resetCode1);

        console.log('   · ចុចស្ទួនខណៈ RPC មិនទាន់ចប់ · ចម្លើយត្រឡប់យឺត');
        const holdReset = K.holdResponse('admin_issue_reset_code');
        const resetBefore = resetCalls();
        const resetFirst = C.sbIssueResetCode();
        await holdReset.received.promise;
        ok('កូដចុះ server រួច តែចម្លើយមិនទាន់ដល់ ➜ ការងារនៅជាប់', C.sbAdminBusy === true);
        await C.sbIssueResetCode();
        holdReset.resolve();
        await resetFirst;
        const displayedReset = (await c.query('select used from public.member_reset_codes where code_hash = private.reset_code_hash($1)', [C.sbLastResetCode])).rows[0];
        ok('ចុចចេញកូដប្តូរពាក្យសម្ងាត់ស្ទួន ➜ RPC តែមួយ · កូដដែលបង្ហាញនៅប្រើបាន', resetCalls() === resetBefore + 1 && displayedReset && displayedReset.used === false,
            { calls: resetCalls() - resetBefore, displayedReset });
        ok('ចម្លើយដល់ ➜ ដោះការងារ', C.sbAdminBusy === false);

        for (const [action, rpc] of [['sb-invite', 'admin_issue_invite'], ['sb-extend', 'admin_extend_tenant'], ['sb-revoke', 'admin_update_tenant'], ['sb-restore', 'admin_set_restore_policy']]) {
            await C.sbAdminRefresh();
            const callsBefore = K.rpcCalls(rpc);
            const invitesBefore = (await c.query('select count(*)::int as n from public.tenant_invites where tenant_id = $1', [tid770])).rows[0].n;
            K.gate();
            const first = C.sbTenantAction(tid770, action);
            await drain();
            ok(action + ' ៖ RPC កំពុងរង់ចាំ ➜ ការងារជាប់', C.sbAdminBusy === true);
            const second = C.sbTenantAction(tid770, action);
            await drain();
            const callsPending = K.rpcCalls(rpc) - callsBefore;
            K.open();
            await Promise.all([first, second]);
            const invitesAfter = (await c.query('select count(*)::int as n from public.tenant_invites where tenant_id = $1', [tid770])).rows[0].n;
            ok(action + ' ៖ ចុចស្ទួន ➜ RPC តែមួយ · ដោះការងារក្រោយចប់', callsPending === 1 && C.sbAdminBusy === false, callsPending);
            ok(action + ' ៖ មិនចេញកូដអញ្ជើញលើសសកម្មភាព', invitesAfter - invitesBefore === (action === 'sb-invite' ? 1 : 0), invitesAfter - invitesBefore);
        }
        await C.sbTenantAction(tid770, 'sb-revoke');

        console.log('   · ចម្លង');
        const clip0 = K.log.clipboard.length;
        await C.copySbInviteLink();
        await C.copySbInviteCode();
        await C.copySbResetCode();
        ok('ចម្លង Link · កូដអញ្ជើញ · កូដប្តូរពាក្យសម្ងាត់ ➜ តម្លៃដែលបង្ហាញ', JSON.stringify(K.log.clipboard.slice(clip0))
            === JSON.stringify([C.sbLastInvite.link, C.sbLastInvite.code, C.sbLastResetCode]), K.log.clipboard.slice(clip0));

        console.log('   · ចាកចេញពី Supabase ➜ DOM ស្អាត');
        const secrets = [C.sbLastInvite.code, C.sbLastInvite.link, C.sbLastResetCode, 'sokha', 'ហាងទី ២', XSS, '881859', '770001'];
        const holding = (t) => secrets.filter((s) => t.s.toLowerCase().indexOf(s.toLowerCase()) !== -1);
        const holders = K.dom.texts().filter((t) => holding(t).length).map((t) => t.id);
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ មុនចាកចេញ តម្លៃរសើបនៅលើអេក្រង់ពិត', holders.length >= 4, holders);
        // ⛔ A504 ៖ Admin ដដែលចូល Supabase លើផ្ទាំង/ឧបករណ៍ទី ២ ➜ ការចាកចេញលើផ្ទាំងនេះ (🔒 ចាក់សោវគ្គ · ស្ងៀម ១៥ នាទី) ដកតែ session
        //    របស់ខ្លួន (`scope=local`) ⛔ មិនមែន scope លំនាំដើមរបស់ GoTrue (`global`) ដែលដក session ទាំងអស់របស់ Admin ➜ RPC បន្ទាប់លើ
        //    ផ្ទាំងទី ២ (ឧ. ចេញកូដអញ្ជើញក្រោយបង្កើតហាង) ធ្លាក់ 401 «ផុតកំណត់»
        const Ktab = buildKeygen();
        const typedUrl = fake.url.replace(/^http:/, 'HTTP:') + '/';
        Ktab.set('sbAdminUrlInput', typedUrl); Ktab.set('sbAdminKeyInput', PUB); Ktab.set('sbAdminEmailInput', 'boss@admin.zoe.test'); Ktab.set('sbAdminPasswordInput', 'boss-pass-123');
        await Ktab.ctx.sbAdminLogin();
        await drain();
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ Admin ដដែលចូលលើផ្ទាំងទី ២ (session ទី ២) · អានបញ្ជីបាន', !!Ktab.ctx.sbAdminSession && Ktab.ctx.sbTenantCache.length > 0
            && Ktab.ctx.sbAdminSession.token !== C.sbAdminSession.token);
        if (!zoewMissing.length) {
            const tabSession = Ktab.ctx.sbAdminSession;
            Ktab.store.setItem(Ktab.ctx.SETUP_LINK_URL_KEY, 'https://zoew.example.app/');
            const tabLink = Ktab.ctx.sbInviteSetupLink(tabSession, 'SYNTHETICCODE');
            const tabParam = (/#setup=([^&]+)$/.exec(tabLink) || [])[1] || '';
            let appScope = null;
            try {
                const tabDecoded = zoewApi().decodeSetupPayload(decodeURIComponent(tabParam));
                appScope = zoewApi().normalizeSupabaseConfig({ supabaseUrl: tabDecoded.supabaseUrl, supabaseKey: tabDecoded.supabaseKey }).config.supabaseUrl + '#' + tid770;
            } catch (e) { appScope = { error: e.message }; }
            ok('⛔ URL ដែលវាយ «' + typedUrl + '» ➜ session · Setup Link · policy ប្រើ origin ដូចគ្នា ➜ scope ដែល ZoeW ផ្ទៀង = scope ក្នុង policy (មិនមែន 🔒 ដោយសារអក្សរធំ/«/»)',
                tabSession.url === fake.url && appScope === Ktab.ctx.sbRestoreScopeBase(tabSession) + '#' + tid770
                && JSON.parse(Ktab.store.getItem(Ktab.ctx.SB_ADMIN_CONFIG_KEY) || '{}').url === fake.url,
                { session: tabSession.url, link: !!tabParam, appScope, policyScope: Ktab.ctx.sbRestoreScopeBase(tabSession) + '#' + tid770 });
        }
        const oldToken = C.sbAdminSession.token;
        const f0 = K.log.fetches.length;
        C.sbAdminLogout();
        await drain();
        const left = K.dom.texts().filter((t) => holding(t).length).map((t) => t.id + ' ⊃ ' + holding(t).join('|'));
        ok('sbAdminLogout() ➜ គ្មានកូដ · Link · ឈ្មោះហាង · ឈ្មោះគណនី · សាខា នៅក្នុង DOM', left.length === 0, left);
        ok('ផ្ទាំង · ប្រអប់លទ្ធផល លាក់ · ប៊ូតុងចូលបង្ហាញវិញ · session null · cache ទទេ', !panelOpen() && el('sbInviteResultBox').hidden() && el('sbResetResultBox').hidden()
            && el('sbAdminLogoutBtn').hidden() && !el('sbAdminLoginBtn').hidden() && C.sbAdminSession === null && C.sbTenantCache.length === 0 && C.sbMemberCache.length === 0
            && C.sbLastInvite === null && C.sbLastResetCode === '');
        ok('POST /auth/v1/logout?scope=local ជាមួយ token ចាស់', K.log.fetches.slice(f0).some((f) => /\/auth\/v1\/logout\?scope=local$/.test(f.url) && f.auth === 'Bearer ' + oldToken),
            K.log.fetches.slice(f0).map((f) => f.url));
        const oldTokenStatus = await revokedStatus(oldToken);
        ok('ចាកចេញ ➜ Server ដក session របស់ផ្ទាំងនេះ (token ចាស់ ➜ 401 ភ្លាម)', oldTokenStatus === 401, oldTokenStatus);
        const a2 = Ktab.log.alerts.length;
        Ktab.ctx.sbTenantCache = [];
        await Ktab.ctx.sbAdminRefresh();
        await drain();
        ok('⛔ A504 ៖ ផ្ទាំងទី ២ របស់ Admin ដដែលនៅប្រើបាន (session ផ្ទាល់ខ្លួនមិនត្រូវដក) ៖ អានបញ្ជីបាន · គ្មាន «ផុតកំណត់»',
            !!Ktab.ctx.sbAdminSession && Ktab.ctx.sbTenantReadFailed === false && Ktab.ctx.sbTenantCache.length > 0 && Ktab.log.alerts.length === a2,
            { session: !!Ktab.ctx.sbAdminSession, readFailed: Ktab.ctx.sbTenantReadFailed, tenants: Ktab.ctx.sbTenantCache.length, alerts: Ktab.log.alerts.slice(a2) });
        const clip1 = K.log.clipboard.length;
        await C.copySbInviteLink(); await C.copySbInviteCode(); await C.copySbResetCode();
        ok('ក្រោយចាកចេញ ➜ ចម្លងមិនបានអ្វីសោះ', K.log.clipboard.length === clip1);

        console.log('   · ចាកចេញពី ZoeKeyGen កណ្តាលការងារ (showLoginModalWithPrefill ពិត)');
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await drain();
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ ចូលម្តងទៀតបាន', panelOpen() && !!C.sbAdminSession);
        const midToken = C.sbAdminSession.token;
        K.set('sbTenantNameInput', 'ហាងកណ្តាលទី'); K.set('sbTenantBranchInput', '660001'); K.set('sbTenantDaysInput', '30'); K.set('sbTenantRestoreModeSelect', 'palm');
        const invBeforeMid = K.rpcCalls('admin_issue_invite');
        K.gate();
        a = K.log.alerts.length;
        let t1 = K.log.toasts.length;
        const midCreate = C.sbCreateTenant();
        await drain();
        const fCreate = K.log.fetches.length;
        C.showLoginModalWithPrefill();
        const fMid = K.log.fetches.length;
        K.open();
        await midCreate;
        await drain(12);
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ RPC បង្កើតហាងកំពុងហោះពេលចាកចេញ', K.log.fetches[fCreate - 1] && /admin_create_tenant_v2$/.test(K.log.fetches[fCreate - 1].url));
        // ⛔ A504 ៖ ចាកចេញពី ZoeKeyGen (🚪 · Firebase ចេញ · តួនាទីបរាជ័យ ➜ showLoginModalWithPrefill) ដក session Supabase Admin លើ Server ដូច
        //    «🔒 ចាក់សោវគ្គ» និងការស្ងៀម ១៥ នាទី ⛔ មិនមែនត្រឹមសម្អាតសតិ (token ចាស់ដែលបានលួចចម្លងនៅមានសិទ្ធិ admin_* រហូត JWT ផុត)
        const logoutRevokes = K.log.fetches.slice(fCreate, fMid);
        ok('⛔ ចាកចេញពី ZoeKeyGen ➜ POST /auth/v1/logout?scope=local ១ ដង ដោយ token Admin ចាស់', logoutRevokes.length === 1
            && /\/auth\/v1\/logout\?scope=local$/.test(logoutRevokes[0].url) && logoutRevokes[0].auth === 'Bearer ' + midToken, logoutRevokes.map((f) => f.url));
        const midTokenStatus = await revokedStatus(midToken);
        ok('⛔ ចាកចេញពី ZoeKeyGen ➜ Server បដិសេធ token Admin ចាស់ភ្លាម (401) មិនរង់ចាំ JWT ផុត', midTokenStatus === 401, midTokenStatus);
        ok('ក្រោយចាកចេញ ➜ គ្មានសំណើបន្ថែម (ចេញកូដ · អានបញ្ជី)', K.log.fetches.length === fMid, K.log.fetches.slice(fMid).map((f) => f.url));
        ok('ចាកចេញកណ្តាលការបង្កើតហាង ➜ គ្មាន toast · alert · កូដ · បញ្ជី', K.log.toasts.length === t1 && alertsSince(a).length === 0
            && el('sbInviteResultBox').hidden() && el('sbInviteCodeText').textContent === '' && el('sbTenantListBody').innerHTML === ''
            && !panelOpen() && C.sbAdminSession === null, { toasts: K.log.toasts.slice(t1), alerts: alertsSince(a) });
        ok('ការចាកចេញកណ្តាលទីមិនបន្ត RPC ចេញកូដអញ្ជើញ (ការងារក្រោយ await ឈប់)', K.rpcCalls('admin_issue_invite') === invBeforeMid
            && (await c.query("select count(*)::int as n from public.tenant_invites i join public.tenants t on t.id = i.tenant_id where t.branch_code = '660001'")).rows[0].n === 0);
        K.relogin();
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        K.gate();
        t1 = K.log.toasts.length;
        const midLogin = C.sbAdminLogin();
        await drain();
        C.showLoginModalWithPrefill();
        const fLogin = K.log.fetches.length;
        K.open();
        await midLogin;
        await drain(12);
        ok('ចាកចេញកណ្តាលការចូល ➜ មិនប្រើ token ថ្មីទៀត (គ្មានសំណើក្រោយ /token)', /\/auth\/v1\/token/.test(K.log.fetches[fLogin - 1].url)
            && K.log.fetches.length === fLogin, K.log.fetches.slice(fLogin).map((f) => f.url));
        ok('ចាកចេញកណ្តាលការចូល Supabase ➜ ផ្ទាំងនៅលាក់ · គ្មាន session · គ្មាន toast · ពាក្យសម្ងាត់ទទេ', !panelOpen() && C.sbAdminSession === null
            && K.log.toasts.length === t1 && el('sbAdminPasswordInput').value === '' && C.sbAdminBusy === false && el('sbAdminLoginBtn').disabled === false);
        K.relogin();
        const r1 = resetCalls();
        const c1 = createCalls();
        await C.sbIssueResetCode();
        await C.sbCreateTenant();
        await C.sbAdminRefresh();
        ok('គ្មាន session Supabase ➜ ប៊ូតុងផ្សេងមិនហៅ RPC/អានបញ្ជី', resetCalls() === r1 && createCalls() === c1 && el('sbTenantListBody').innerHTML === '');

        console.log('   · JWT ផុត');
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await drain();
        fake.expireTokens();
        a = K.log.alerts.length;
        await C.sbAdminRefresh();
        await drain();
        ok('JWT ផុត (អានបញ្ជី 401) ➜ sbAdminReset(true) ៖ សារ «ផុតកំណត់» · ផ្ទាំងលាក់ · ប៊ូតុងចូលបង្ហាញវិញ · session null', /ផុតកំណត់/.test(alertsSince(a).join()) && !panelOpen()
            && !el('sbAdminLoginBtn').hidden() && C.sbAdminSession === null, alertsSince(a));
        await sleep(1200);
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await drain();
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ ចូលវិញក្រោយ token ផុត', panelOpen() && !!C.sbAdminSession);
        fake.expireTokens();
        K.set('sbResetUsernameInput', 'sokha');
        a = K.log.alerts.length;
        await C.sbIssueResetCode();
        await drain();
        ok('JWT ផុត (RPC 401) ➜ reset + សារ «ផុតកំណត់» តែមួយ (មិនមែន «ចេញកូដមិនបាន» ទៀត)', alertsSince(a).length === 1 && /ផុតកំណត់/.test(alertsSince(a)[0])
            && !panelOpen() && C.sbAdminSession === null && el('sbResetResultBox').hidden(), alertsSince(a));
        console.log('   · ពិដានស្ងៀម ១៥ នាទី (ដូច Signing Key)');
        const run = (code) => { try { return vm.runInContext(code, C); } catch (e) { return 'ERR ' + e.message; } };
        const signingIdle = Function('return (' + ((src.match(/const SIGNING_KEY_IDLE_MS = ([0-9 *]+);/) || [])[1] || '0') + ')')();
        ok('SB_ADMIN_IDLE_MS = SIGNING_KEY_IDLE_MS (' + signingIdle + 'ms)', signingIdle > 0 && run('typeof SB_ADMIN_IDLE_MS === "number" ? SB_ADMIN_IDLE_MS : 0') === signingIdle);
        K.relogin();
        await sleep(1200);
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await drain();
        ok('⛔ លក្ខខណ្ឌចាំបាច់ ៖ ចូលវិញសម្រាប់ការសាកពិដានស្ងៀម', panelOpen() && !!C.sbAdminSession);
        const idleBy = (ms) => run('sbAdminLastUseAt = keygenIdleStamp(); sbAdminLastUseAt.wall -= SB_ADMIN_IDLE_MS - (' + ms + '); sbAdminLastUseAt.mono -= SB_ADMIN_IDLE_MS - (' + ms + ')');
        const expire = () => run('typeof expireIdleSbAdmin === "function" ? expireIdleSbAdmin() : null');
        const activity = () => run('typeof sbAdminActivity === "function" ? sbAdminActivity() : null');
        ok('ចូលរួច ➜ ត្រាពេលប្រើ = ឥឡូវ (Date.now)', Math.abs(Date.now() - Number(run('sbAdminLastUseAt.wall'))) < 5000);
        idleBy(60000);
        ok('ស្ងៀមតិចជាង ១៥ នាទី ➜ session នៅ', expire() === false && !!C.sbAdminSession && panelOpen());
        idleBy(1000);
        activity();
        ok('សកម្មភាព (pointer/key) មុនដល់ពិដាន ➜ ត្រាពេលថ្មី · session នៅ', Math.abs(Date.now() - Number(run('sbAdminLastUseAt.wall'))) < 5000 && !!C.sbAdminSession);
        idleBy(-1000);
        const fIdle = K.log.fetches.length;
        const tIdle = K.log.toasts.length;
        const aIdle = K.log.alerts.length;
        const expired = expire();
        await drain();
        ok('ស្ងៀម ១៥ នាទី ➜ sbAdminReset (ផ្ទាំងលាក់ · session null · បញ្ជី/កូដទទេ) · POST /auth/v1/logout?scope=local · toast ១ «ចូលម្តងទៀត» · គ្មាន alert',
            expired === true && !panelOpen() && C.sbAdminSession === null && el('sbTenantListBody').innerHTML === ''
            && K.log.fetches.slice(fIdle).some((f) => /\/auth\/v1\/logout\?scope=local$/.test(f.url)) && K.log.toasts.length === tIdle + 1
            && /ចូល/.test(K.log.toasts[tIdle] || '') && K.log.alerts.length === aIdle, { expired, toasts: K.log.toasts.slice(tIdle), fetches: K.log.fetches.slice(fIdle).map((f) => f.url) });
        ok('ក្រោយផុត ➜ ហៅម្តងទៀតមិនធ្វើអ្វី (គ្មាន toast ស្ទួន)', expire() === false && K.log.toasts.length === tIdle + 1);
        K.relogin();
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await drain();
        idleBy(-1000);
        activity();
        ok('សកម្មភាពដំបូងក្រោយស្ងៀមលើស ១៥ នាទី (ភ្ញាក់ពីការដេក) ➜ ផុតមុន មិនពន្យារ session ចាស់', C.sbAdminSession === null && !panelOpen());
        const visBlock = (src.match(/document\.addEventListener\('visibilitychange', \(\) => \{[\s\S]*?\n {4}\}\);/g) || []).join('\n');
        ok('init ៖ setInterval(expireIdleSbAdmin) · visibilitychange ➜ expireIdleSbAdmin() · pointerdown/keydown ➜ sbAdminActivity',
            /setInterval\(expireIdleSbAdmin, \d+\)/.test(src) && /expireIdleSbAdmin\(\);/.test(visBlock)
            && /addEventListener\('pointerdown', sbAdminActivity, /.test(src) && /addEventListener\('keydown', sbAdminActivity, /.test(src));
        console.log('   · ហាង/គណនីច្រើនជាងពិដាន Max rows របស់ PostgREST (Supabase លំនាំដើម ១០០០ ➜ កាត់ស្ងាត់)');
        const bulk = fake.maxRows + 7;
        await c.query("insert into public.tenants (name, branch_code, expires_at) select 'Bulk ' || g, 'BK' || g, now() + interval '30 days' from generate_series(1, $1::int) g", [bulk]);
        await c.query(`with u as (insert into auth.users (instance_id, id, aud, role, email, encrypted_password, created_at, updated_at)
            select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', 'bk' || g || '@bulk.zoe.test', 'x', now(), now()
            from generate_series(1, $1::int) g returning id, email)
            insert into public.tenant_members (user_id, tenant_id, username, role)
            select u.id, t.id, split_part(u.email, '@', 1), 'owner' from u join public.tenants t on t.branch_code = upper(split_part(u.email, '@', 1))`, [bulk]);
        const dbTenants = (await c.query('select count(*)::int as n from public.tenants')).rows[0].n;
        const dbMembers = (await c.query('select count(*)::int as n from public.tenant_members')).rows[0].n;
        K.relogin();
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await drain();
        await C.sbAdminRefresh();
        await drain();
        const lastBulk = 'bk' + bulk;
        ok('⛔ ហាង ' + dbTenants + ' · គណនី ' + dbMembers + ' (> ' + fake.maxRows + ') ➜ ផ្ទាំងទាញគ្រប់ជួរ (មិនកាត់ស្ងាត់ត្រឹម Max rows) · គណនីថ្មីបំផុតបង្ហាញ',
            dbTenants > fake.maxRows && dbMembers > fake.maxRows && C.sbTenantCache.length === dbTenants && C.sbMemberCache.length === dbMembers
            && C.sbTenantReadFailed === false && el('sbTenantListBody').innerHTML.indexOf('>' + lastBulk + '<') !== -1,
            { tenants: C.sbTenantCache.length, dbTenants, members: C.sbMemberCache.length, dbMembers });
        // ⛔ re-audit (K5) ៖ បញ្ជីឧបករណ៍ page តាមលំដាប់ដែលមិនប្រែ (tenant_id · serial) ➜ ឧបករណ៍ដែល `last_seen` ប្រែចំកណ្តាលការអាន page មិនស្ទួន មិនបាត់
        //    (លំដាប់តាម `last_seen` ៖ ជួរដែលប្រែរំកិលចូល page ដែលអានរួច ➜ ជួរមួយស្ទួន ជួរមួយបាត់ស្ងាត់)
        await c.query(`insert into public.member_devices (tenant_id, serial, model, platform, last_seen)
            select t.id, md5(t.id::text), 'Bulk', 'Android', now() - (row_number() over (order by t.id)) * interval '1 minute'
            from public.tenants t where t.branch_code like 'BK%'`);
        const dbDevices = (await c.query('select count(*)::int as n from public.member_devices')).rows[0].n;
        const realFetch = K.ctx.fetch;
        let bumped = false;
        K.ctx.fetch = (url, init) => Promise.resolve(realFetch(url, init)).then(async (response) => {
            if (!bumped && /\/rest\/v1\/member_devices\?/.test(String(url)) && /[?&]offset=0(&|$)/.test(String(url))) {
                bumped = true;
                await c.query("update public.member_devices set last_seen = now() + interval '1 day' where serial = (select serial from public.member_devices order by last_seen asc, serial asc limit 1)");
            }
            return response;
        });
        try {
            await C.sbAdminRefresh();
            await drain();
        } finally {
            K.ctx.fetch = realFetch;
        }
        const seenDevices = new Set(C.sbDeviceCache.map((d) => d.tenant_id + '|' + d.serial));
        ok('⛔ K5 ៖ ឧបករណ៍ ' + dbDevices + ' (> ' + fake.maxRows + ') · last_seen ប្រែចំកណ្តាល page ➜ គ្រប់ឧបករណ៍ · មិនស្ទួន',
            bumped && dbDevices > fake.maxRows && C.sbDeviceCache.length === dbDevices && seenDevices.size === dbDevices,
            { bumped, dbDevices, cached: C.sbDeviceCache.length, distinct: seenDevices.size });
        console.log('   · ដកសមាជិក ៖ សិទ្ធិ · session · ម្ចាស់ចុងក្រោយ · ការដកព្រមគ្នា');
        const removeTenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values('ដកសមាជិក','REMOVE',now()+interval '1 day') returning id")).rows[0].id;
        const removeUsers = [];
        const loginMember = async (email) => {
            const response = await fetch(fake.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: PUB, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'remove-pass' }) });
            return (await response.json()).access_token;
        };
        for (const [username, role] of [['remove_one', 'owner'], ['remove_two', 'owner'], ['remove_staff', 'member']]) {
            const email = username + '@users.zoew.invalid';
            const uid = await H.makeAuthUser(c, email);
            await c.query('insert into public.tenant_members(user_id,tenant_id,username,role) values($1,$2,$3,$4)', [uid, removeTenant, username, role]);
            fake.addUser(email, 'remove-pass', uid);
            removeUsers.push({ uid, username, token: await loginMember(email) });
        }
        const memberRequest = async (user, fn, args) => {
            const response = await fetch(fake.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: PUB, Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
            return { status: response.status, body: await response.json() };
        };
        const argsRemove = (username) => ({ p_tenant_id: removeTenant, p_username: username });
        const deniedRemove = await memberRequest(removeUsers[2], 'admin_remove_member', argsRemove('remove_one'));
        ok('non-admin ដកសមាជិក ➜ forbidden', deniedRemove.body.message === 'forbidden', deniedRemove);
        const noSession = await H.as(c, { role: 'authenticated', sub: adminId }, 'select public.admin_remove_member($1,$2)', [removeTenant, 'remove_staff']);
        ok('platform admin គ្មាន active session ➜ session-revoked', noSession.error?.message === 'session-revoked', noSession);
        await C.sbAdminRpc(C.sbAdminSession, 'admin_issue_reset_code', { p_username: 'remove_staff', p_valid_hours: 24 });
        const seqBeforeRemove = (await c.query('select coalesce(max(seq),0) as seq from public.zoe_tenant_state where tenant_id=$1', [removeTenant])).rows[0].seq;
        await C.sbAdminRefresh();
        ok('បញ្ជីគណនីមានប៊ូតុងដកចេញពីហាង', el('sbTenantListBody').innerHTML.includes('data-username="remove_staff" data-action="sb-remove-member">ដកចេញពីហាង'));
        K.answers.confirm.push(false);
        await C.sbRemoveMember(removeTenant, 'remove_staff');
        ok('បោះបង់ confirm ➜ សមាជិកនៅដដែល', (await c.query('select 1 from public.tenant_members where user_id=$1', [removeUsers[2].uid])).rowCount === 1);
        await C.sbRemoveMember(removeTenant, 'remove_staff');
        const seqAfterRemove = (await c.query('select seq from public.zoe_tenant_state where tenant_id=$1', [removeTenant])).rows[0].seq;
        ok('ដក ➜ refresh បញ្ជី · លុប reset codes · seq កើន', !C.sbMemberCache.some((m) => m.username === 'remove_staff')
            && (await c.query('select 1 from public.member_reset_codes where user_id=$1', [removeUsers[2].uid])).rowCount === 0 && Number(seqAfterRemove) > Number(seqBeforeRemove));
        const removedRead = await memberRequest(removeUsers[2], 'zoe_read', { p_root: 'zoew_barcode_registry' });
        ok('session ដែលដក ➜ request បន្ទាប់ 401', removedRead.status === 401, removedRead);
        const removedWithoutSession = await H.as(c, { role: 'authenticated', sub: removeUsers[2].uid }, 'select public.zoe_read($1,null)', ['zoew_barcode_registry']);
        ok('គ្មាន session claim ➜ strict session gate បដិសេធ', removedWithoutSession.error?.code === 'PT401'
            && removedWithoutSession.error?.message === 'session-revoked', removedWithoutSession);
        // A valid owned SID reaches the membership guard instead of masking it with auth failure.
        const removedSession = await H.sessionClaims(c, { role: 'authenticated', sub: removeUsers[2].uid });
        const removedMemberRead = await H.as(c, removedSession, 'select public.zoe_read($1,null)', ['zoew_barcode_registry']);
        ok('គ្មាន membership ➜ អានទិន្នន័យហាងមិនបាន ទោះមាន session claim ត្រឹមត្រូវ', removedMemberRead.error?.message === 'forbidden', removedMemberRead);
        const unaffected = await memberRequest(removeUsers[0], 'zoe_read', { p_root: 'zoew_barcode_registry' });
        ok('សមាជិកផ្សេងអានបានដដែល', unaffected.status === 200, unaffected);
        const removeRace = await Promise.all(removeUsers.slice(0, 2).map((user) => C.sbAdminRpc(C.sbAdminSession, 'admin_remove_member', argsRemove(user.username))));
        ok('ដកម្ចាស់ពីរនាក់ព្រមគ្នា ➜ មួយជោគជ័យ មួយ last-owner · នៅសល់ម្ចាស់មួយ', removeRace.filter((r) => r.ok).length === 1
            && removeRace.filter((r) => r.body?.message === 'last-owner').length === 1
            && (await c.query("select 1 from public.tenant_members where tenant_id=$1 and role='owner'", [removeTenant])).rowCount === 1, removeRace);
        const unknownRemove = await C.sbAdminRpc(C.sbAdminSession, 'admin_remove_member', argsRemove('remove_staff'));
        ok('ដកសមាជិកមិនស្គាល់ ➜ member-not-found ផ្ទាល់', unknownRemove.body?.message === 'member-not-found', unknownRemove);
        const spare = await H.makeAuthUser(c, 'remove_duplicate@users.zoew.invalid');
        await c.query("insert into public.tenant_members(user_id,tenant_id,username,role) values($1,$2,'remove_duplicate','member')", [spare, removeTenant]);
        const duplicateRemove = await Promise.all([1, 2].map(() => C.sbAdminRpc(C.sbAdminSession, 'admin_remove_member', argsRemove('remove_duplicate'))));
        ok('ដកម្នាក់ពីរដងព្រមគ្នា ➜ មួយជោគជ័យ មួយ member-not-found', duplicateRemove.filter((r) => r.ok).length === 1 && duplicateRemove.filter((r) => r.body?.message === 'member-not-found').length === 1, duplicateRemove);
        {
        console.log('   · កុងតាក់ផ្លូវ ZTO Palm (Singapore ⇄ Netlify)');
        const palmText = () => String(el('sbPalmRouteText').textContent || '');
        const palmButtons = () => [el('sbPalmRouteEdgeBtn').disabled, el('sbPalmRouteNetlifyBtn').disabled];
        const palmRouteNow = async () => (await c.query('select route from private.zto_palm_route')).rows[0].route;
        const palmLiveSettled = async () => { for (let i = 0; i < 2000 && C.sbPalmLive && C.sbPalmLive.checking; i++) await new Promise((r) => setTimeout(r, 5)); };
        const palmRefresh = async () => { await C.sbAdminRefresh(); await palmLiveSettled(); };
        let probeGate = null;
        ok('A712 ៖ គ្មាន URL project Supabase ចងក្នុង ZoeKeyGen · probe Netlify https ?zoe-probe=1 · probe Singapore = Supabase ដែលចូល',
            C.SB_PALM_EDGE_ORIGIN === undefined && !/[a-z0-9]{20}\.supabase\.co/i.test(src)
            && /^https:\/\/[^/]+\/\.netlify\/functions\/zto-order-detail\?zoe-probe=1$/.test(C.SB_PALM_NETLIFY_PROBE)
            && JSON.stringify(C.sbPalmProbeUrls(C.sbAdminSession)) === JSON.stringify([C.SB_PALM_NETLIFY_PROBE, C.sbAdminSession.url + '/functions/v1/zto-order-detail?zoe-probe=1']),
            C.sbPalmProbeUrls(C.sbAdminSession));
        let pf0 = K.log.fetches.length;
        await palmRefresh();
        ok('A712 ៖ Supabase ដែលចូល ➜ អាន admin_zto_palm_route ពី project នោះ (ផ្គូផ្គង project ការពារដោយ pin SUPABASE_URL ក្នុង SQL ➜ secrets-differ)',
            K.log.fetches.slice(pf0).some((f) => f.url === C.sbAdminSession.url + '/rest/v1/rpc/admin_zto_palm_route'), K.log.fetches.slice(pf0).map((f) => f.url));
        a = K.log.alerts.length;
        C.SB_PALM_COPY_GAP_MS = 5;
        const probeLog = [];
        const probeSides = { netlify: 'a'.repeat(64), edge: 'a'.repeat(64) };
        let probeSecret = '';
        const hashOf = (secret) => require('node:crypto').createHash('sha256').update('zoe-zto-palm-store:' + secret, 'utf8').digest('hex');
        const setStoreSecret = (secret) => c.query('select private.set_zto_palm_store_secret_hash($1)', [hashOf(secret)]);
        const sandboxFetch = C.fetch;
        C.fetch = async (url, init) => {
            const side = String(url) === C.SB_PALM_NETLIFY_PROBE ? 'netlify' : C.sbAdminSession && String(url) === C.sbAdminSession.url + C.SB_PALM_EDGE_PROBE_PATH ? 'edge' : null;
            if (!side) return sandboxFetch(url, init);
            probeLog.push({ side, at: K.log.fetches.length, init });
            if (probeGate) await probeGate;
            const fp = probeSides[side];
            if (fp === null) return new Response('upstream down', { status: 503 });
            if (fp === 'nowrite') return new Response(JSON.stringify({ v: 1, side, probed: true, copied: true, reason: '' }), { status: 200 });
            if (fp === 'nov') return new Response(JSON.stringify({ side, probed: true, copied: true, reason: '' }), { status: 200 });
            const copying = fp === 'copying' || (fp === 'copyonce' && !probeLog.some((p, i) => i < probeLog.length - 1 && p.side === side));
            const liar = fp === 'liecopied';
            const realFp = (copying || liar || fp === 'copyonce') ? 'a'.repeat(64) : fp;
            const wrote = await H.as(c, { role: 'service_role' }, 'select public.zto_palm_probe_v1($1,$2,$3,$4) as r', [probeSecret || 'x'.repeat(40), side, realFp, !(copying || liar)]);
            return new Response(JSON.stringify(wrote.error ? { v: 1, side, probed: false, copied: false, reason: 'refused' }
                : copying ? { v: 1, side, probed: true, copied: false, reason: 'copying' } : { v: 1, side, probed: true, copied: true, reason: '' }), { status: 200 });
        };
        const setCalls = () => K.log.fetches.filter((f) => f.url.endsWith('/rpc/admin_set_zto_palm_route'));
        await palmRefresh();
        ok('Supabase របស់ App ➜ អានផ្លូវ · netlify · គ្មានឃ្លាំង ➜ ❌ · ប៊ូតុង Netlify បិទ (ផ្លូវបច្ចុប្បន្ន) · Singapore បើក',
            C.sbPalmRouteState && C.sbPalmRouteState.route === 'netlify' && C.sbPalmRouteState.storeReady === false && C.sbPalmRouteState.pinned === false
            && /^ឥឡូវ ៖ Netlify/.test(palmText()) && /ឃ្លាំងរួម ❌/.test(palmText()) && palmButtons()[0] === false && palmButtons()[1] === true, [C.sbPalmRouteState, palmText()]);
        ok('ឃ្លាំងមិនទាន់កំណត់ ➜ Refresh មិន probe Function ណាទេ (គ្មានអ្វីត្រូវផ្ទៀង) · Netlify ❌ · Singapore ❌ គ្មានមូលហេតុ',
            probeLog.length === 0 && C.sbPalmLive === null && /Netlify ❌ · Singapore ❌ ·/.test(palmText()), [probeLog, palmText()]);
        K.answers.confirm.push(false);
        pf0 = K.log.fetches.length;
        await C.sbSetPalmRoute('edge');
        ok('បោះបង់ confirm ➜ គ្មាន probe · គ្មាន RPC · ផ្លូវនៅ netlify', probeLog.length === 0 && K.log.fetches.length === pf0 && await palmRouteNow() === 'netlify');
        a = K.log.alerts.length;
        let sets0 = setCalls().length;
        await C.sbSetPalmRoute('edge');
        ok('គ្មាន secret ឃ្លាំង ➜ probe ទាំងពីរបរាជ័យ (refused) ➜ មិនហៅ RPC · សារជាខ្មែរ · ផ្លូវនៅ netlify · ប៊ូតុងដោះ',
            probeLog.length === 2 && setCalls().length === sets0
            && alertsSince(a).join() === 'ផ្ទៀងឃ្លាំង ZTO Palm មិនជាប់ ៖ Netlify (refused) · Singapore (refused) — App នៅ Netlify ដដែល!'
            && await palmRouteNow() === 'netlify' && C.sbAdminBusy === false && palmButtons()[0] === false, { alerts: alertsSince(a), probes: probeLog.length });
        probeSecret = 'zoe-palm-store-test-secret-' + 'x'.repeat(16);
        await setStoreSecret(probeSecret);
        probeSides.edge = null;
        probeLog.length = 0;
        a = K.log.alerts.length;
        sets0 = setCalls().length;
        await C.sbSetPalmRoute('edge');
        ok('Function នៅ Singapore មិនឆ្លើយ ➜ មិនហៅ RPC · ផ្លូវនៅ netlify', setCalls().length === sets0 && probeLog.length === 2
            && alertsSince(a).join() === 'ផ្ទៀងឃ្លាំង ZTO Palm មិនជាប់ ៖ Singapore (មិនឆ្លើយ) — App នៅ Netlify ដដែល!' && await palmRouteNow() === 'netlify', alertsSince(a));
        probeSides.edge = 'a'.repeat(64);
        probeSides.netlify = 'nov';
        probeLog.length = 0;
        a = K.log.alerts.length;
        sets0 = setCalls().length;
        await C.sbSetPalmRoute('edge');
        ok('probe Netlify ឆ្លើយទម្រង់ចាស់ (គ្មាន v:1) ➜ មិនរាប់ថាជាប់ · មិនហៅ RPC · ផ្លូវនៅ netlify', setCalls().length === sets0 && probeLog.length === 2
            && alertsSince(a).join() === 'ផ្ទៀងឃ្លាំង ZTO Palm មិនជាប់ ៖ Netlify (មិនឆ្លើយ) — App នៅ Netlify ដដែល!' && await palmRouteNow() === 'netlify', alertsSince(a));
        probeSides.netlify = 'a'.repeat(64);
        await c.query('delete from private.zto_palm_probe');
        probeSides.edge = 'nowrite';
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('edge');
        ok('probe ឆ្លើយ ok តែ DB មិនឃើញ probe Singapore ➜ RPC បដិសេធ edge-not-ready · ផ្លូវនៅ netlify', alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:edge-not-ready']
            && await palmRouteNow() === 'netlify', alertsSince(a));
        probeSides.edge = 'b'.repeat(64);
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('edge');
        ok('Secret Netlify និង Singapore ខុសគ្នា ➜ secrets-differ · ផ្លូវនៅ netlify', alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:secrets-differ']
            && await palmRouteNow() === 'netlify' && /Secret ដូចគ្នា ❌/.test(palmText()), [alertsSince(a), palmText()]);
        await setStoreSecret(probeSecret);
        probeSides.edge = 'a'.repeat(64);
        probeSides.netlify = 'nowrite';
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('edge');
        ok('ប្តូរ secret ឃ្លាំង ➜ probe Netlify ចាស់មិនរាប់ · netlify-not-ready · ផ្លូវនៅ netlify', alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:netlify-not-ready']
            && await palmRouteNow() === 'netlify', alertsSince(a));
        probeSides.netlify = 'copying';
        probeLog.length = 0;
        a = K.log.alerts.length;
        sets0 = setCalls().length;
        await C.sbSetPalmRoute('edge');
        ok('Netlify កំពុងចម្លង Login ពី Netlify Blobs (copied:false) ➜ probe ម្តងទៀត ៣ ដង · មិនហៅ RPC · សារប្រាប់រង់ចាំ · ផ្លូវនៅ netlify',
            probeLog.length === 6 && probeLog.filter((p) => p.side === 'netlify').length === 3 && setCalls().length === sets0
            && alertsSince(a).join() === 'ផ្ទៀងឃ្លាំង ZTO Palm មិនជាប់ ៖ Netlify (copying) — Netlify កំពុងចម្លង Login ZTO ពី Netlify Blobs (កំណត់ត្រា Sign ថ្មីរង់ចាំ ២ នាទី) សូមសាកម្តងទៀតបន្តិចទៀត — App នៅ Netlify ដដែល!'
            && await palmRouteNow() === 'netlify' && C.sbAdminBusy === false, { alerts: alertsSince(a), probes: probeLog.length });
        probeSides.netlify = 'liecopied';
        probeLog.length = 0;
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('edge');
        ok('probe Netlify ឆ្លើយ copied:true តែ DB កត់ថាមិនទាន់ចម្លង ➜ RPC បដិសេធ netlify-not-copied · ផ្លូវនៅ netlify · ចម្លង Login ❌',
            probeLog.length === 2 && alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:netlify-not-copied']
            && await palmRouteNow() === 'netlify' && C.sbPalmRouteState.netlifyCopied === false && /ចម្លង Login ❌/.test(palmText()), [alertsSince(a), palmText()]);
        probeSides.netlify = 'copyonce';
        probeLog.length = 0;
        a = K.log.alerts.length;
        const toastsBefore = K.log.toasts.length;
        const setHold = K.holdResponse('admin_set_zto_palm_route');
        const setting = C.sbSetPalmRoute('edge');
        await setHold.received.promise;
        ok('កំពុងប្តូរ ➜ ប៊ូតុងទាំងពីរបិទ (ចុចស្ទួនមិនបាន) · ប៊ូតុង Refresh បិទ', palmButtons().every(Boolean) && C.sbAdminBusy === true && el('sbAdminRefreshBtn').disabled === true);
        const setCallAt = K.log.fetches.findLastIndex((f) => f.url.endsWith('/rpc/admin_set_zto_palm_route') && f.body && f.body.p_route === 'edge');
        const setBody = K.log.fetches[setCallAt] && K.log.fetches[setCallAt].body;
        setHold.resolve();
        await setting;
        ok('ចម្លងរួចក្នុងការសាកលើកទី ២ · ទាំងពីរត្រៀម · secret ដូចគ្នា ➜ probe មុន RPC (p_expected = netlify) · ផ្លូវ edge ក្នុង DB · pin · toast · Refresh បើកវិញ · ចម្លង Login ✅',
            await palmRouteNow() === 'edge' && probeLog.length === 4 && el('sbAdminRefreshBtn').disabled === false && C.sbPalmRouteState.netlifyCopied === true && /ចម្លង Login ✅/.test(palmText()) && probeLog.every((p) => p.at <= setCallAt && p.init.credentials === 'omit' && p.init.redirect === 'error')
            && setBody && setBody.p_expected === 'netlify' && (await c.query('select pinned_fingerprint from private.zto_palm_route')).rows[0].pinned_fingerprint === 'a'.repeat(64)
            && C.sbPalmRouteState.pinned === true
            && alertsSince(a).length === 0 && K.log.toasts.slice(toastsBefore).some((t) => /Singapore/.test(t))
            && /^ឥឡូវ ៖ Singapore/.test(palmText()) && palmButtons()[0] === true && palmButtons()[1] === false, { probes: probeLog, setCallAt, setBody, alerts: alertsSince(a), text: palmText() });
        const serviceRoute = await H.as(c, { role: 'service_role' }, 'select public.zto_palm_route_v1() as r');
        const anonRoute = await H.as(c, { role: 'anon' }, 'select public.zto_palm_route_v1() as r');
        ok('Function (service_role) អានផ្លូវថ្មី edge · គ្មាន secret ឬ fingerprint ក្នុងចម្លើយ · anon អានផ្ទាល់មិនបាន', serviceRoute.rows && serviceRoute.rows[0].r.route === 'edge'
            && !/[0-9a-f]{64}/.test(JSON.stringify(serviceRoute.rows)) && JSON.stringify(serviceRoute.rows).indexOf(probeSecret) === -1 && H.denied(anonRoute), [serviceRoute, anonRoute]);
        {
        await c.query("update private.zto_palm_probe set seen_at = now() - interval '2 hours'");
        const staleSql = (await H.as(c, ADMIN, 'select public.admin_zto_palm_route() as r')).rows[0].r;
        ok('A733 ៖ ២ ម៉ោងក្រោយប្តូរ (គ្មាន probe ថ្មី) ➜ SQL netlifyCurrent/edgeCurrent = false (ច្រកសម្រាប់ប្តូរ ២ នាទី) ទោះ Function ដំណើរការ',
            staleSql.route === 'edge' && staleSql.netlifyCurrent === false && staleSql.edgeCurrent === false && staleSql.probesMatch === true, staleSql);
        probeLog.length = 0;
        let openGate;
        probeGate = new Promise((resolve) => { openGate = resolve; });
        const readsBefore = K.log.fetches.filter((f) => f.url.endsWith('/rpc/admin_zto_palm_route')).length;
        await C.sbAdminRefresh();
        const whileChecking = palmText();
        ok('A733 ៖ Refresh (ឃ្លាំងរួចរាល់) ➜ probe ទាំងពីរខាងនៅផ្ទៃក្រោយ (credentials omit · redirect error) · កំពុងផ្ទៀង ➜ Netlify ⏳ · Singapore ⏳ · ប៊ូតុង Refresh មិនជាប់រង់ចាំ',
            probeLog.length === 2 && probeLog.map((p) => p.side).sort().join() === 'edge,netlify' && probeLog.every((p) => p.init.credentials === 'omit' && p.init.redirect === 'error')
            && /Netlify ⏳ · Singapore ⏳/.test(whileChecking) && C.sbAdminBusy === false && el('sbAdminRefreshBtn').disabled === false, [probeLog, whileChecking]);
        openGate();
        probeGate = null;
        await palmLiveSettled();
        const liveText = palmText();
        const reads = K.log.fetches.filter((f) => f.url.endsWith('/rpc/admin_zto_palm_route')).length - readsBefore;
        ok('A733 ៖ probe ជាប់ ➜ អានផ្លូវម្តងទៀត ➜ Netlify ✅ · Singapore ✅ ជាមួយម៉ោងផ្ទៀងចុងក្រោយ · មិនមែន ❌ ទៀត',
            reads === 2 && /Netlify ✅ \S+.* · Singapore ✅ \S+/.test(liveText) && !/❌/.test(liveText.split('\n')[1]) && C.sbPalmRouteState.edgeCurrent === true
            && C.sbPalmRouteState.netlifyCurrent === true && C.sbPalmLive && C.sbPalmLive.checking === false, [reads, liveText]);
        probeSides.edge = null;
        probeSides.netlify = 'nowrite';
        await c.query("update private.zto_palm_probe set seen_at = now() - interval '2 hours'");
        await palmRefresh();
        ok('A733 ៖ Singapore មិនឆ្លើយ ➜ Singapore ❌ (មិនឆ្លើយ) · Netlify ឆ្លើយ ok តែ DB មិនឃើញ probe ➜ Netlify ❌ (DB មិនឃើញ probe)',
            /Netlify ❌ \(DB មិនឃើញ probe\) · Singapore ❌ \(មិនឆ្លើយ\)/.test(palmText()), palmText());
        probeSides.edge = 'a'.repeat(64);
        probeSides.netlify = 'a'.repeat(64);
        await c.query("update private.zto_palm_probe set seen_at = now() - interval '2 hours'");
        probeGate = new Promise((resolve) => { openGate = resolve; });
        await C.sbAdminRefresh();
        const firstCheck = C.sbPalmLive;
        probeLog.length = 0;
        await C.sbAdminRefresh();
        const secondCheck = C.sbPalmLive;
        openGate();
        probeGate = null;
        await palmLiveSettled();
        await new Promise((r) => setTimeout(r, 50));
        ok('A733 ៖ Refresh ពីរដងជាន់គ្នា ➜ ការផ្ទៀងថ្មីជាងគេជាម្ចាស់ · ការផ្ទៀងចាស់មិនសរសេរជាន់ · ចប់ ✅',
            firstCheck !== secondCheck && C.sbPalmLive && C.sbPalmLive.owner === secondCheck.owner && C.sbPalmLive.checking === false
            && /Netlify ✅ .* · Singapore ✅ /.test(palmText()), [palmText()]);
        // ការផ្ទៀងចាស់ចប់ក្រោយការផ្ទៀងថ្មី ៖ probe នីមួយៗរង់ចាំច្រកដែលមានពេលវាចាប់ផ្តើម ➜ បើកច្រកថ្មីមុន ➜ ការផ្ទៀងថ្មីចប់ ✅ ➜
        // បើកច្រកចាស់ ➜ ការផ្ទៀងចាស់ត្រូវឈប់មុនអានផ្លូវ (គ្មានការអានទី ២) ហើយមិនយកកាតជាម្ចាស់វិញ
        await c.query("update private.zto_palm_probe set seen_at = now() - interval '2 hours'");
        let openOld;
        probeGate = new Promise((resolve) => { openOld = resolve; });
        await C.sbAdminRefresh();
        const oldCheck = C.sbPalmLive;
        let openNew;
        probeGate = new Promise((resolve) => { openNew = resolve; });
        await C.sbAdminRefresh();
        const newCheck = C.sbPalmLive;
        const lateReadsBefore = K.log.fetches.filter((f) => f.url.endsWith('/rpc/admin_zto_palm_route')).length;
        openNew();
        await palmLiveSettled();
        const newDone = C.sbPalmLive && C.sbPalmLive.owner === newCheck.owner && C.sbPalmLive.checking === false;
        openOld();
        probeGate = null;
        await new Promise((r) => setTimeout(r, 150));
        ok('A733 ៖ ការផ្ទៀងចាស់ចប់ក្រោយការផ្ទៀងថ្មី ➜ ឈប់មុនអានផ្លូវ (អានតែម្តង ពីការផ្ទៀងថ្មី) · កាតនៅជារបស់ការផ្ទៀងថ្មី ✅',
            oldCheck !== newCheck && newDone && C.sbPalmLive && C.sbPalmLive.owner === newCheck.owner && C.sbPalmLive.checking === false
            && K.log.fetches.filter((f) => f.url.endsWith('/rpc/admin_zto_palm_route')).length - lateReadsBefore === 1
            && /Netlify ✅ .* · Singapore ✅ /.test(palmText()), [newDone, palmText()]);
        }
        await c.query("update private.zto_palm_route set route = 'netlify'");
        a = K.log.alerts.length;
        probeLog.length = 0;
        await C.sbSetPalmRoute('netlify');
        ok('ឧបករណ៍ផ្សេងប្តូររួចហើយ (p_expected ចាស់) ➜ zto-palm-route:changed · Refresh · មិនប្តូរជាន់', alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:changed']
            && C.sbPalmRouteState && C.sbPalmRouteState.route === 'netlify' && await palmRouteNow() === 'netlify' && probeLog.length === 1 && probeLog[0].side === 'netlify', [alertsSince(a), C.sbPalmRouteState, probeLog]);
        await c.query("update private.zto_palm_route set route = 'edge'");
        await palmRefresh();
        K.answers.confirm.push(() => {
            c.query("update private.zto_palm_route set route = 'netlify'");
            C.sbPalmRouteState = Object.assign({}, C.sbPalmRouteState, { route: 'netlify' });
            return true;
        });
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('netlify');
        const expectedCall = setCalls().slice(-1)[0];
        ok('Refresh ឃើញការប្តូរពីឧបករណ៍ផ្សេង ខណៈប្រអប់សួរនៅបើក ➜ p_expected ជាផ្លូវពេលសួរ (edge) · zto-palm-route:changed',
            expectedCall && expectedCall.body && expectedCall.body.p_expected === 'edge' && alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:changed']
            && await palmRouteNow() === 'netlify', [expectedCall && expectedCall.body, alertsSince(a)]);
        await c.query("update private.zto_palm_route set route = 'edge'");
        await palmRefresh();
        probeSides.netlify = null;
        probeSides.edge = null;
        await setStoreSecret(probeSecret);
        probeLog.length = 0;
        a = K.log.alerts.length;
        const setsBeforeDown = setCalls().length;
        await C.sbSetPalmRoute('netlify');
        ok('ត្រឡប់ Netlify ពេល Netlify មិនភ្ជាប់ឃ្លាំង ➜ probe តែ Netlify ម្តង មុន RPC · ប្រាប់ · មិនហៅ RPC · ផ្លូវនៅ Singapore (Netlify Blobs ចាស់មិនបើក · A709)',
            probeLog.length === 1 && probeLog[0].side === 'netlify' && probeLog[0].init.redirect === 'error' && alertsSince(a).length === 1 && /Netlify/.test(alertsSince(a)[0])
            && setCalls().length === setsBeforeDown && await palmRouteNow() === 'edge' && /^ឥឡូវ ៖ Singapore/.test(palmText()) && C.sbAdminBusy === false, { probes: probeLog, alerts: alertsSince(a) });
        await setStoreSecret(probeSecret);
        probeSides.netlify = 'nowrite';
        probeLog.length = 0;
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('netlify');
        ok('probe Netlify ឆ្លើយ ok តែ DB មិនឃើញ probe ថ្មី ➜ RPC បដិសេធ netlify-not-ready · ផ្លូវនៅ Singapore', alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:netlify-not-ready']
            && await palmRouteNow() === 'edge', alertsSince(a));
        probeSides.netlify = 'b'.repeat(64);
        probeLog.length = 0;
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('netlify');
        ok('ត្រឡប់ Netlify ពេល env Palm របស់ Netlify ខុស pin ➜ RPC បដិសេធ secrets-differ · សារមិនប្រាប់ថា App នៅ Netlify · ផ្លូវនៅ Singapore (A710)',
            alertsSince(a).join() === C.SB_ADMIN_ERROR_TEXT['zto-palm-route:secrets-differ'] && /ផ្លូវ ZTO Palm មិនប្តូរ/.test(alertsSince(a).join())
            && !/App នៅ Netlify/.test(alertsSince(a).join()) && await palmRouteNow() === 'edge', alertsSince(a));
        probeSides.netlify = 'copying';
        probeLog.length = 0;
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('netlify');
        ok('ត្រឡប់ Netlify ពេល Netlify ភ្ជាប់ឃ្លាំង (ទោះនៅចម្លង · Singapore មិនឆ្លើយ) ➜ ជោគជ័យ · probe តែ Netlify · pin នៅដដែល (Sign ដែលកំពុងរត់នៅ Singapore បញ្ចប់បាន)',
            probeLog.length === 1 && probeLog[0].side === 'netlify' && alertsSince(a).length === 0 && await palmRouteNow() === 'netlify'
            && (await c.query('select pinned_fingerprint from private.zto_palm_route')).rows[0].pinned_fingerprint === 'a'.repeat(64)
            && /^ឥឡូវ ៖ Netlify/.test(palmText()), { probes: probeLog, alerts: alertsSince(a) });
        probeSides.netlify = 'a'.repeat(64);
        await c.query("update private.zto_palm_route set route = 'edge'");
        await palmRefresh();
        const routeHold = K.holdResponse('admin_zto_palm_route');
        const staleRefresh = C.sbAdminRefresh();
        await routeHold.received.promise;
        a = K.log.alerts.length;
        await C.sbSetPalmRoute('netlify');
        const afterSet = C.sbPalmRouteState && C.sbPalmRouteState.route;
        routeHold.resolve();
        await staleRefresh;
        ok('Refresh ដែលចាប់ផ្តើមមុនការប្តូរ ហើយចប់ក្រោយ ➜ មិនសរសេរផ្លូវចាស់ជាន់ (A708) · ឃើញ Netlify ដូច DB', afterSet === 'netlify' && await palmRouteNow() === 'netlify'
            && C.sbPalmRouteState && C.sbPalmRouteState.route === 'netlify' && /^ឥឡូវ ៖ Netlify/.test(palmText()) && alertsSince(a).length === 0,
            [afterSet, C.sbPalmRouteState, palmText(), alertsSince(a)]);
        await palmRefresh();
        ok('Refresh ក្រោយនោះ ➜ អានផ្លូវពី DB ធម្មតា', C.sbPalmRouteState && C.sbPalmRouteState.route === 'netlify', C.sbPalmRouteState);
        for (const mode of ['offline', 'lost']) {
            await c.query("update private.zto_palm_route set route = 'edge'");
            await palmRefresh();
            const before = C.fetch;
            C.fetch = (url, init) => {
                if (!String(url).endsWith('/rpc/admin_set_zto_palm_route')) return before(url, init);
                if (mode === 'offline') return Promise.reject(new Error('offline'));
                return Promise.resolve(before(url, init)).then(() => Promise.reject(new Error('reply lost')));
            };
            a = K.log.alerts.length;
            let threw = null;
            try { await C.sbSetPalmRoute('netlify'); } catch (e) { threw = e; }
            C.fetch = before;
            const want = mode === 'offline' ? 'edge' : 'netlify';
            ok('ប្តូរផ្លូវ ៖ អ៊ីនធឺណិតដាច់ (' + mode + ') ➜ ប្រាប់ជាខ្មែរ · Refresh បង្ហាញផ្លូវពិត (' + want + ') · មិនបោះកំហុស · ប៊ូតុងបើកវិញ (A707)',
                threw === null && alertsSince(a).join() === 'ប្តូរផ្លូវ ZTO Palm មិនបាន — សូមពិនិត្យអ៊ីនធឺណិត ហើយមើលផ្លូវបច្ចុប្បន្នខាងលើ!'
                && await palmRouteNow() === want && C.sbPalmRouteState && C.sbPalmRouteState.route === want && C.sbAdminBusy === false
                && el('sbAdminRefreshBtn').disabled === false, { threw: threw && String(threw), alerts: alertsSince(a), state: C.sbPalmRouteState });
        }
        await c.query("update private.zto_palm_route set route = 'netlify'");
        await palmRefresh();
        const clerkPalm = await H.as(c, await H.sessionClaims(c, { role: 'authenticated', sub: clerkId }), 'select public.admin_set_zto_palm_route($1, $2)', ['edge', 'netlify']);
        ok('គណនីមិនមែន Admin ➜ ប្តូរផ្លូវមិនបាន (forbidden) · ផ្លូវនៅ netlify', clerkPalm.error?.message === 'forbidden' && await palmRouteNow() === 'netlify', clerkPalm);
        {
        let openGate;
        probeGate = new Promise((resolve) => { openGate = resolve; });
        await C.sbAdminRefresh();
        const checking = C.sbPalmLive && C.sbPalmLive.checking === true;
        const readsBefore = K.log.fetches.filter((f) => f.url.endsWith('/rpc/admin_zto_palm_route')).length;
        C.sbAdminLogout();
        openGate();
        probeGate = null;
        await new Promise((r) => setTimeout(r, 100));
        ok('A733 ៖ ចាកចេញ Admin ខណៈកំពុងផ្ទៀង ➜ លទ្ធផលចាស់មិនអានផ្លូវ · មិនបង្ហាញ · ស្ថានភាពសម្អាត',
            checking && C.sbPalmLive === null && C.sbPalmRouteState === null && palmText() === ''
            && K.log.fetches.filter((f) => f.url.endsWith('/rpc/admin_zto_palm_route')).length === readsBefore, [checking, palmText()]);
        }
        {
        // ចាកចេញ ខណៈការផ្ទៀងកំពុងអានផ្លូវម្តងទៀត (probe ចប់រួច) ➜ ចម្លើយដែលមកក្រោយមិនសរសេរស្ថានភាព ឬកាតឡើងវិញ
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await palmLiveSettled();
        const loggedIn = !!C.sbAdminSession && !!C.sbPalmRouteState && C.sbPalmRouteState.storeReady === true;
        let openGate;
        probeGate = new Promise((resolve) => { openGate = resolve; });
        await C.sbAdminRefresh();
        const routeHold = K.holdResponse('admin_zto_palm_route');
        openGate();
        probeGate = null;
        const held = await Promise.race([routeHold.received.promise.then(() => true), new Promise((r) => setTimeout(() => r(false), 3000))]);
        const rereading = held && !!C.sbPalmLive && C.sbPalmLive.checking === true;
        C.sbAdminLogout();
        routeHold.resolve();
        await new Promise((r) => setTimeout(r, 150));
        ok('A733 ៖ ចាកចេញ ខណៈការផ្ទៀងកំពុងអានផ្លូវម្តងទៀត ➜ ចម្លើយក្រោយចាកចេញមិនសរសេរស្ថានភាព · កាតទទេ',
            loggedIn && rereading && C.sbPalmLive === null && C.sbPalmRouteState === null && palmText() === '', [loggedIn, held, rereading, palmText()]);
        }
        {
        // ចាកចេញ ខណៈកំពុងប្តូរផ្លូវ (RPC ប្តូរជាប់) ➜ ទង់ «កំពុងប្តូរ» សម្អាត · ចូលម្តងទៀត ➜ Refresh ផ្ទៀង Function ដូចធម្មតា ·
        // ការប្តូរចាស់ដែលចប់ក្រោយមិនដោះទង់ ឬកាតរបស់ session ថ្មី
        probeSides.netlify = 'a'.repeat(64);
        probeSides.edge = 'a'.repeat(64);
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        await C.sbAdminLogin();
        await palmLiveSettled();
        const routeBefore = C.sbPalmRouteState && C.sbPalmRouteState.route;
        const setHold = K.holdResponse('admin_set_zto_palm_route');
        const oldSwitch = C.sbSetPalmRoute(routeBefore === 'edge' ? 'netlify' : 'edge');
        const reached = await Promise.race([setHold.received.promise.then(() => true), new Promise((r) => setTimeout(() => r(false), 5000))]);
        const flagged = !!C.sbPalmSwitching;
        C.sbAdminLogout();
        const clearedOnLogout = C.sbPalmSwitching === null;
        fill(fake.url, PUB, 'boss@admin.zoe.test', 'boss-pass-123');
        probeLog.length = 0;
        await C.sbAdminLogin();
        await palmLiveSettled();
        const liveProbes = probeLog.length;
        const newLive = C.sbPalmLive;
        ok('A733 ៖ ចាកចេញ ខណៈកំពុងប្តូរផ្លូវ ➜ ទង់កំពុងប្តូរសម្អាត · ចូលម្តងទៀត ➜ Refresh ផ្ទៀង Function ទាំងពីរ',
            reached && flagged && clearedOnLogout && liveProbes === 2 && !!newLive && newLive.checking === false
            && /Netlify ✅ .* · Singapore ✅ /.test(palmText()), { reached, flagged, clearedOnLogout, liveProbes, text: palmText() });
        const routeNow = C.sbPalmRouteState && C.sbPalmRouteState.route;
        const newHold = K.holdResponse('admin_set_zto_palm_route');
        const newSwitch = C.sbSetPalmRoute(routeNow === 'edge' ? 'netlify' : 'edge');
        const newReached = await Promise.race([newHold.received.promise.then(() => true), new Promise((r) => setTimeout(() => r(false), 5000))]);
        const newFlag = C.sbPalmSwitching;
        setHold.resolve();
        await oldSwitch;
        const keptDuringNew = !!newFlag && C.sbPalmSwitching === newFlag;
        newHold.resolve();
        await newSwitch;
        ok('A733 ៖ ការប្តូរចាស់ (session មុន) ចប់ខណៈការប្តូរថ្មីកំពុងរត់ ➜ មិនដោះទង់របស់ការប្តូរថ្មី · ការប្តូរថ្មីចប់ ➜ ទង់សម្អាត',
            newReached && keptDuringNew && C.sbPalmSwitching === null && C.sbPalmRouteState && C.sbPalmRouteState.route !== routeNow,
            { newReached, keptDuringNew, route: C.sbPalmRouteState && C.sbPalmRouteState.route, routeNow });
        }
        C.fetch = sandboxFetch;
        }
        ok('⛔ គ្មាន console.error ពីផ្លូវខាងលើ', K.log.errors.length === 0, K.log.errors);
    } catch (e) {
        ok('ការវាស់មិនគាំង', false, String(e && e.stack || e));
    } finally {
        if (fake) await fake.close();
        if (pool) await pool.end().catch(() => {});
        if (client) await client.end().catch(() => {});
        H.stop();
    }
}

(async () => {
    if (!missing.length && SB_IDS.length) {
        try { staticSeams(); } catch (e) { ok('ផ្នែក ១ មិនគាំង', false, String(e && e.stack || e)); }
        try { await adminMutationFailureModes(); } catch (e) { ok('ការវាស់ចុចស្ទួន/បរាជ័យមិនគាំង', false, String(e && e.stack || e)); }
        try { await liveListPress(); } catch (e) { ok('ការវាស់ចុច/focus ពេលធ្វើបច្ចុប្បន្នភាព 🟢 មិនគាំង', false, String(e && e.stack || e)); }
    try { await liveOwnerRace(); } catch (e) { ok('ការប្រណាំងម្ចាស់ការអាន 🟢 មិនគាំង', false, String(e && e.stack || e)); }
        await behavior();
    }
    finish();
    setTimeout(() => process.exit(process.exitCode), 300).unref();
})();
