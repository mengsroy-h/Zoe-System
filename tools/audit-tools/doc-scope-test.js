// ⛔ **អ្នកយាមនៃ *វិសាលភាពឯកសារ* — README សរសេរតែ «របៀបប្រើ»។**
//
// ច្បាប់ទី ៩ របស់ `CLAUDE.md` ចែងថា README ត្រូវសរសេរតែ **របៀបប្រើ** ៖
// ⛔ គ្មានប្រវត្តិកំហុស · គ្មានកំណត់ត្រាតាមកំណែ · គ្មានចំនួន assertion ចាក់
// ជា literal។ ប្រវត្តិទាំងអស់ទៅ `docs/HISTORY.md` / `docs/HISTORY-ARCHIVE.md` **តែមួយកន្លែងគត់**។
//
// 🔴 ហេតុអ្វីវាមាន (2026-09-10) ៖ ច្បាប់នោះសរសេររួចនៅ **២ កន្លែង**
// (`CLAUDE.md` ច្បាប់ ៩ និង `tools/audit-tools/README.md` ខ្លួនឯង) — ហើយវានៅតែ
// ត្រូវបំពាន ៖ `tools/zto-import/README.md` រាយ «បច្ចុប្បន្នមាន **៥០ assertions**»
// ខណៈតេស្តពិតបោះពុម្ព **៦៩** ➜ ឯកសារខុស **១៩** ដោយគ្មាននរណាដឹង។
// **អ្នកប្រើចាប់បានដោយភ្នែក មិនមែនឧបករណ៍ទេ** — នេះជាថ្នាក់ «ការកត់ត្រា
// មិនមែនជាការអនុវត្ត» ដដែលដែល `CLAUDE.md` ដាស់តឿននៅដើមឯកសារ។
//
// ⛔ គ្មាន checker ណាមួយអាន README សោះមុននេះ (វាស់បាន ៖ ៣ ឯកសារយោង README
// តែសុទ្ធតែប្រើវាដោយចៃដន្យ — `strip-comments` លើកលែងវា · `version-bump-scope`
// ប្រើផ្លូវ · `zto-cookie-sync-test` យោងឈ្មោះ)។

const fs = require('fs');
const path = require('path');

const ROOT = process.env.DOCSCOPE_APP_DIR || path.join(__dirname, '../..');

let pass = 0, fail = 0;
function ok(n) { console.log('  ok    ' + n); pass++; }
function bad(n, d) { console.log('  FAIL  ' + n + (d ? '\n        ' + d : '')); fail++; }
function check(c, n, d) { c ? ok(n) : bad(n, d); }

// README ដែលច្បាប់ទី ៩ គ្រប ➜ ត្រូវមានផ្នែក ៥ តាមលំដាប់
const SECTIONED = [
    'README.md',
    'ZoeW/README.md',
    'ZoeKeyGen/README.md',
    'tools/audit-tools/README.md',
    'tools/firebase-backup/README.md',
    'tools/zto-import/README.md',
    'supabase/README.md',
    'tools/zto-cookie-sync-windows/README-KH.md',
    'tools/zto-cookie-sync-windows/README-ANDROID-KH.md',
    'tools/money-check-windows/README-KH.md',
    'tools/firebase-provision/README-KH.md',
    'tools/supabase-migrate/README.md',
    'tools/zto-import/google-sheets-api/README.md'
];
// ឯកសារ «របៀបប្រើ» ដទៃ (មិនមែន README) ៖ ច្បាប់ **ខ្លឹមសារ** អនុវត្តដែរ តែមិនមានផ្នែក ៥ ទេ
const CONTENT_ONLY = [
    'docs/zoew/ZTO-SETUP-KH.md',
    'docs/SELF-HOSTED-RUNNERS.md'
];

const SECTIONS = ['កំណែ', 'មុខងារ', 'របៀបប្រើប្រាស់', 'ប្រព័ន្ធសុវត្ថិភាព', 'អាជ្ញាប័ណ្ណ'];

// ⛔ បញ្ជីរឹងខាងលើជា **កាលបរិច្ឆេទផុតកំណត់** ៖ README ដែលកើត *ក្រោយ* វា
// មិនចូលបញ្ជី ➜ ច្បាប់ ៩ នៅរស់ តែឯកសារនោះ **គ្មានអ្នកយាមសោះ**។ វាស់បាន
// (2026-09-11) ៖ `tools/money-check-windows/README-KH.md` រស់ក្នុង repo
// ដោយគ្មានឈ្មោះក្នុងបញ្ជីណាមួយ — ហើយក៏គ្មានឯកសារណាយោងវាដែរ។ ដូច្នេះ
// បញ្ជីត្រូវ **ប្រៀបធៀបនឹងថតពិត** មិនមែនជឿខ្លួនឯង។
function listReadmeFiles(dir, rel, out) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
    entries.forEach((entry) => {
        if (entry.name === 'node_modules' || entry.name === '.git') return;
        const next = rel ? rel + '/' + entry.name : entry.name;
        if (entry.isDirectory()) listReadmeFiles(path.join(dir, entry.name), next, out);
        else if (/^README.*\.md$/i.test(entry.name)) out.push(next);
    });
    return out;
}

// ⛔ **ច្បាប់ «ប្រវត្តិកំហុសរស់នៅ `docs/HISTORY.md` តែមួយកន្លែង» គ្រប
// *គ្រប់ឯកសារ* មិនត្រឹម README ទេ** (សំណើម្ចាស់គម្រោង)។ `listReadmeFiles()`
// ឃើញតែ `README*.md` ➜ ឯកសារ «របៀបប្រើ» ឈ្មោះផ្សេង (`ZTO-SETUP-KH.md` ជាដើម)
// ពឹងលើ **បញ្ជីរឹង** `CONTENT_ONLY` ➜ ឯកសារថ្មីឈ្មោះផ្សេងរអិលកាត់ទាំងស្រុង។
// នេះជាថ្នាក់ «បញ្ជីរឹង = កាលបរិច្ឆេទផុតកំណត់» ដដែល ➜ ដេរីវេពី **ថតពិត**។
// ⛔ លើកលែង ៖ `docs/` **នៅ root តែប៉ុណ្ណោះ** (ផ្ទះរបស់ប្រវត្តិ) និង `CLAUDE.md` (ឯកសារច្បាប់ ➜ វា
// *ត្រូវតែ* យោងការវាស់ជាហេតុផលនៃច្បាប់)។ ⛔ ថត `docs` ក្នុង App (`docs/zoew/`) **មិនមែន** ផ្ទះរបស់ប្រវត្តិ ៖
// ការលើកលែងតាម *ឈ្មោះថត* គ្រប់ជម្រៅ ធ្លាប់ធ្វើឲ្យ `docs/zoew/*.md` (លទ្ធផល parity ឆៅ · ប្រវត្តិការរកឃើញ)
// **គ្មាននរណាស្កេនសោះ** ➜ ប្រវត្តិរស់នៅ ២ កន្លែង ខណៈច្បាប់និយាយ «តែមួយ»។
function listAllDocs(dir, rel, out) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
    entries.forEach((entry) => {
        if (entry.name === 'node_modules' || entry.name === '.git') return;
        const next = rel ? rel + '/' + entry.name : entry.name;
        if (next === 'docs/HISTORY.md' || next === 'docs/HISTORY-ARCHIVE.md') return;
        if (next === '.claude/rules') return;
        if (entry.isDirectory()) listAllDocs(path.join(dir, entry.name), next, out);
        else if (/\.md$/i.test(entry.name) && next !== 'CLAUDE.md' && next !== 'AGENTS.md') out.push(next);
    });
    return out;
}

const KNOWN_DOCS = SECTIONED.concat(CONTENT_ONLY);
const FOUND_READMES = listReadmeFiles(ROOT, '', []);
check(FOUND_READMES.length >= 7,
    'ជាន់អប្បបរមា ៖ រកឃើញ README យ៉ាងតិច ៧ ក្នុងថតពិត', String(FOUND_READMES.length));
check(['ZoeW/README.md', 'ZoeKeyGen/README.md'].every((rel) => FOUND_READMES.includes(rel)),
    'ជាន់អប្បបរមា ៖ រកឃើញ README របស់ App ទាំងពីរក្នុងថតរបស់វា');
const UNGUARDED_DOCS = FOUND_READMES.filter((rel) => KNOWN_DOCS.indexOf(rel) === -1);
check(UNGUARDED_DOCS.length === 0,
    '⛔ រាល់ README ក្នុង repo ត្រូវឈរក្នុងបញ្ជីរបស់ checker នេះ (បញ្ជីរឹង = កាលបរិច្ឆេទផុតកំណត់)',
    'គ្មានអ្នកយាម ៖ ' + UNGUARDED_DOCS.join(' · '));

// ⛔ លំនាំដែលហាម — រាល់មួយមានហេតុផល ៖
const BANNED = [
    { re: /បច្ចុប្បន្នមាន\s*\*{0,2}[0-9០-៩,]+\s*assertion/,
      why: 'ចំនួន assertion ចាក់ជា literal — វាចាស់លឿន (ច្បាប់ ៩)' },
    { re: /\*{0,2}[0-9០-៩,]+\s*(assertions|ការអះអាង)\*{0,2}\s*(។|$)/m,
      why: 'ចំនួន assertion ចាក់ជា literal — វាចាស់លឿន (ច្បាប់ ៩)' },
    { re: /កំហុស(ផលិតកម្ម|លុយ)ពិត/,
      why: 'ប្រវត្តិកំហុស — ត្រូវទៅ docs/HISTORY.md' },
    { re: /ជុំ\s*2\.[0-9]+\.[0-9]+/,
      why: 'កំណត់ត្រាតាមកំណែ — ត្រូវទៅ docs/HISTORY.md' },
    { re: /កំណែ\s*2\.[0-9]+\.[0-9]+\s*(កែ|ដក|បន្ថែម|ធានា|ប្តូរ)/,
      why: 'កំណត់ត្រាតាមកំណែ — ត្រូវទៅ docs/HISTORY.md' },
    { re: /វាស់បាន\s*\(\s*2\.[0-9]+\.[0-9]+/,
      why: 'ការវាស់ចងនឹងកំណែ — ត្រូវទៅ docs/HISTORY.md' },
    // ⛔ លំនាំ ៣ ខាងក្រោមបន្ថែមក្រោយការវាស់ ៖ ជំនាន់មុនរបស់បញ្ជីនេះទាមទារ
    // **កិរិយាសព្ទ** ជាប់នឹងលេខកំណែ (`កំណែ 2.x.y កែ|ដក|បន្ថែម…`) ➜ ប្រយោគ
    // បែប «ចាប់ពីកំណែ 2.35.1 **ការអាន**វាលនេះ…» រអិលកាត់ ព្រោះ «ការអាន»
    // មិននៅក្នុងបញ្ជីកិរិយាសព្ទ។ កំណត់ត្រាតាមកំណែ **គ្រប់ទម្រង់** ត្រូវទៅ
    // `docs/HISTORY.md` ➜ ចាក់សោលេខកំណែខ្លួនវា មិនមែនពាក្យជុំវិញវា។
    { re: /(សំណើម្ចាស់គម្រោង|សំណើអ្នកប្រើ)\s*20[0-9]{2}-[0-9]{2}-[0-9]{2}/,
      why: 'សំណើចងនឹងកាលបរិច្ឆេទ (ប្រវត្តិ) — ត្រូវទៅ docs/HISTORY.md' },
    { re: /វាស់បាន\s*\(\s*20[0-9]{2}-[0-9]{2}-[0-9]{2}/,
      why: 'ការវាស់ចងនឹងកាលបរិច្ឆេទ — ត្រូវទៅ docs/HISTORY.md' }
];

let scanned = 0;
const offenders = [];

function scanContent(rel) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) return null;
    scanned++;
    const text = fs.readFileSync(file, 'utf8');
    text.split('\n').forEach((line, i) => {
        // ⛔ លំនាំ ២ អាចត្រូវនឹងបន្ទាត់ដដែល ➜ រាយ **ម្តង** ក្នុងមួយបន្ទាត់
        const hit = BANNED.find((b) => b.re.test(line));
        if (hit) offenders.push(rel + ':' + (i + 1) + '  ' + hit.why + '\n          ' + line.trim().slice(0, 100));
    });
    return text;
}

for (const rel of SECTIONED) {
    const text = scanContent(rel);
    if (text === null) { bad('រកមិនឃើញ ' + rel); continue; }
    const heads = (text.match(/^## .+$/gm) || []).map((h) => h.replace(/^##\s*/, '').trim());
    const idx = SECTIONS.map((s) => heads.findIndex((h) => h === s));
    check(idx.every((i) => i !== -1), rel + ': មានផ្នែកទាំង ៥ របស់ច្បាប់ ៩',
        SECTIONS.filter((s, i) => idx[i] === -1).join(' · ') + '  |  ឃើញ: ' + heads.join(' · '));
    const present = idx.filter((i) => i !== -1);
    check(present.every((v, i, a) => i === 0 || a[i - 1] < v), rel + ': ផ្នែក ៥ តាមលំដាប់ត្រឹមត្រូវ',
        heads.join(' · '));
}

for (const rel of CONTENT_ONLY) scanContent(rel);

// ⛔ **ការបោសសំអាតតាមផ្ទៃ** ៖ បន្ថែមលើបញ្ជីដែលសរសេរដោយដៃខាងលើ ត្រូវស្កេន
// **រាល់ `.md` ក្នុង repo** (ក្រៅពី `docs/` និង `CLAUDE.md`) ➜ ឯកសារថ្មី
// ឈ្មោះណាក៏ដោយ ធ្លាក់ក្រោមច្បាប់នេះភ្លាម ដោយមិនចាំបាច់ចុះឈ្មោះ។
const ALL_DOCS = listAllDocs(ROOT, '', []);
const alreadyScanned = new Set(KNOWN_DOCS);
for (const rel of ALL_DOCS) {
    if (alreadyScanned.has(rel)) continue;
    alreadyScanned.add(rel);
    scanContent(rel);
}
check(ALL_DOCS.length >= FOUND_READMES.length,
    'ជាន់អប្បបរមា ៖ ការស្កេន `.md` ទាំងអស់ គ្របយ៉ាងតិចស្មើចំនួន README',
    ALL_DOCS.length + ' ធៀប ' + FOUND_READMES.length);
check(ALL_DOCS.indexOf('docs/zoew/ZTO-SETUP-KH.md') !== -1,
    'ជាន់អប្បបរមា ៖ ការដេរីវេចាប់បានឯកសារ «របៀបប្រើ» ដែលមិនមែន README',
    ALL_DOCS.join(' · '));

check(offenders.length === 0,
    '⛔ គ្មានប្រវត្តិកំហុស · កំណត់ត្រាតាមកំណែ · ចំនួន assertion ក្នុងឯកសារ «របៀបប្រើ»',
    offenders.join('\n        '));

// ជាន់អប្បបរមា ៖ ការស្កេនត្រូវពិតជាបានឃើញឯកសារ មិនមែនស្កេនអ្វីទទេ
check(scanned >= 7, 'ជាន់អប្បបរមា ៖ ស្កេនឯកសារយ៉ាងតិច ៧', 'ស្កេនបាន ' + scanned);
check(scanned === alreadyScanned.size,
    'ជាន់អប្បបរមា ៖ រាល់ឯកសារក្នុងបញ្ជីត្រូវបានស្កេនពិត (គ្មានផ្លូវបាត់)',
    scanned + ' ធៀប ' + alreadyScanned.size);

// ⛔ ទិសផ្ទុយ ៖ ច្បាប់ខ្លួនវាត្រូវនៅរស់ក្នុង CLAUDE.md — បើនរណាលុបច្បាប់ ៩
// ចោល នោះ checker នេះក្លាយជាការចាក់សោដោយគ្មានមូលដ្ឋាន។
// ច្បាប់រស់នៅ `CLAUDE.md` (ការងារគ្រប់ប្រភេទ) + `.claude/rules/*.md` (តាមផ្នែក) ➜ ការពិនិត្យអានទាំងអស់ជាអត្ថបទតែមួយ
// (ផ្នែក ៩ ចាក់សោរចនាសម្ព័ន្ធ · ទំហំ · ការគ្របដណ្តប់)។
const claudeCore = fs.existsSync(path.join(ROOT, 'CLAUDE.md')) ? fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8') : '';
const RULES_DIR = path.join(ROOT, '.claude/rules');
const ruleFiles = (fs.existsSync(RULES_DIR) ? fs.readdirSync(RULES_DIR) : []).filter((name) => name.endsWith('.md')).sort()
    .map((name) => ({ name, text: fs.readFileSync(path.join(RULES_DIR, name), 'utf8') }));
const RULE_HEAD_RE = /^---\npaths:\n((?: {2}- "[^"\n]+"\n)+)---\n\n# [^\n]+\n\n> One area of \[CLAUDE\.md\]\(\.\.\/\.\.\/CLAUDE\.md\): [^\n]+\n/;
const claude = [claudeCore, ...ruleFiles.map((file) => file.text.replace(RULE_HEAD_RE, ''))].join('\n');
check(/README files describe\s+\*{0,2}usage only/.test(claude) && /Never\s+copy\s+assertion\s+counts\s+into\s+a\s+README/.test(claude),
    '⛔ ទិសផ្ទុយ ៖ ច្បាប់ ៩ នៅរស់ក្នុង CLAUDE.md (មូលដ្ឋាននៃ checker នេះ)');
// ⛔ ទិសផ្ទុយ ៖ ច្បាប់ដែលពង្រីកវិសាលភាពទៅ **គ្រប់ `.md`** ក៏ត្រូវរស់ក្នុង
// `CLAUDE.md` ដែរ — បើអត់ ការស្កេនទូលាយក្លាយជាការចាក់សោគ្មានមូលដ្ឋាន។
check(/history lives only in `docs\/HISTORY\.md`\s+and\s+`docs\/HISTORY-ARCHIVE\.md`/.test(claude)
    && /no third history file/.test(claude)
    && /every `\*\.md` file/.test(claude),
    '⛔ ទិសផ្ទុយ ៖ ច្បាប់ «ប្រវត្តិកំហុស ➜ HISTORY.md តែមួយកន្លែង» គ្របគ្រប់ `.md` នៅរស់ក្នុង CLAUDE.md');

// ⛔ ទិសផ្ទុយ ២ ៖ docs/HISTORY.md ត្រូវ **ពិតជាកាន់** ប្រវត្តិនោះ — បើវាទទេ
// នោះមានន័យថាប្រវត្តិត្រូវបានលុប មិនមែនផ្លាស់ទី។
// ប្រវត្តិរស់នៅ ២ ឯកសារ (សំណើម្ចាស់គម្រោង ៖ សម័យ React ➜ `HISTORY.md` · សម័យ vanilla ➜ `HISTORY-ARCHIVE.md`) ➜
// ការវាស់ត្រូវបូកទាំង ២ ហើយ `HISTORY.md` ត្រូវតភ្ជាប់ទៅ archive (បើអត់ ➜ archive ក្លាយជាឯកសារដែលគ្មាននរណារកឃើញ)។
const readDoc = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');
const hist = readDoc('docs/HISTORY.md');
const histArchive = readDoc('docs/HISTORY-ARCHIVE.md');
check(/កំណែ|ជុំ/.test(hist) && /កំណែ|ជុំ/.test(histArchive) && hist.length + histArchive.length > 50000,
    '⛔ ទិសផ្ទុយ ៖ ប្រវត្តិត្រូវ *ផ្លាស់ទី* ទៅ docs/HISTORY.md · docs/HISTORY-ARCHIVE.md មិនមែនត្រូវលុប',
    'ទំហំ HISTORY.md = ' + hist.length + ' · HISTORY-ARCHIVE.md = ' + histArchive.length);
// ⛔ archive ជាលិបិក្រម ៖ អត្ថបទពេញនៅក្នុង commit ដែលឯកសារនោះដាក់ឈ្មោះ ➜ ធាតុនីមួយៗត្រូវមានលេខបន្ទាត់ ហើយឯកសារមិនរីកទៅជា 7 MB វិញ។
const ARCHIVE_MAX_CHARS = 420000;
const archiveEntries = histArchive.split(/^### /m).slice(1);
const archiveLost = archiveEntries.filter((entry) => !/^[^\n]*\n(?:L|`?[0-9a-f]{7,40}:docs\/HISTORY\.md`? L)\d+(?:–\d+)?(?: ·|\n|$)/.test(entry)).map((entry) => entry.split('\n')[0].slice(0, 80));
check(/^> ARCHIVE=[0-9a-f]{40}$/m.test(histArchive) && archiveEntries.length >= 900 && archiveLost.length === 0,
    '⛔ docs/HISTORY-ARCHIVE.md ៖ ធាតុនីមួយៗមានចំណងជើង និងលេខបន្ទាត់ទៅអត្ថបទពេញក្នុង Git', 'ធាតុ ' + archiveEntries.length + ' · ខ្វះលេខបន្ទាត់ ៖ ' + archiveLost.slice(0, 5).join(' · '));
check(histArchive.length <= ARCHIVE_MAX_CHARS, '⛔ docs/HISTORY-ARCHIVE.md ≤ ' + ARCHIVE_MAX_CHARS + ' តួ (ផ្លាស់តែចំណងជើង មិនមែនអត្ថបទពេញ)', 'តួ ' + histArchive.length);
check(/\]\(HISTORY-ARCHIVE\.md\)/.test(hist),
    '⛔ docs/HISTORY.md តភ្ជាប់ទៅ docs/HISTORY-ARCHIVE.md (archive ត្រូវរកឃើញបាន)');
// ⛔ ឯកសារប្រវត្តិទី ៣ ក្នុង `docs/` = ប្រវត្តិដែលគ្មាននរណាអាន ➜ ច្បាប់ ៩ «គ្មានឯកសារប្រវត្តិទី ៣»។
const extraHistory = (fs.existsSync(path.join(ROOT, 'docs')) ? fs.readdirSync(path.join(ROOT, 'docs')) : [])
    .filter((n) => /\.md$/.test(n) && /HISTORY|ARCHIVE|CHANGELOG/i.test(n) && !['HISTORY.md', 'HISTORY-ARCHIVE.md'].includes(n));
check(extraHistory.length === 0, '⛔ ច្បាប់ ៩ ៖ គ្មានឯកសារប្រវត្តិទី ៣ ក្នុង docs/', extraHistory.join(' · '));

// ============================================================================
// ផ្នែក ៥ — «README ចាស់ គឺជាឯកសារខុស» (ច្បាប់ ៩)
// ============================================================================
//
// 🔴 ហេតុអ្វីវាមាន (2026-09-10) ៖ ច្បាប់ ៩ ចែងថា README ត្រូវពិនិត្យ **រាល់ជុំ**
// ហើយ «**README ចាស់ គឺជាឯកសារខុស**» — តែផ្នែក ១–៣ ខាងលើវាស់ត្រឹម *រចនាសម្ព័ន្ធ*
// (ផ្នែក ៥ តាមលំដាប់) និង *លំនាំហាម*។ គ្មាននរណាវាស់ **លេខកំណែ** ដែល README
// អះអាងទេ ➜ វាចាស់ស្ងាត់ៗ ៖
//
//   README.md      រាយ ZoeW `2.31.12`  ខណៈ App ship `2.31.14`  (ចាស់ ២ ជុំ)
//   ZoeW/README.md រាយ      `2.31.13`  ខណៈ App ship `2.31.14`
//
// ⛔ **អ្នកប្រើចាប់បាន មិនមែនឧបករណ៍ទេ** — ជាលើកទី ២ ក្នុងជុំដដែល (ឯកសារ prompt audit ដែលលុបចោលរួច ជាលើកទី ១)។
// នេះជាភស្តុតាងនៃបច្ចេកទេស «បោសសំអាតតាមផ្ទៃ» ៖ ក្រោយបិទថ្នាក់មួយ
// (ឯកសារ prompt ចាស់) ត្រូវសួរ «**ឯកសារណាទៀតផ្ទុកកំណែដែលអាចចាស់?**»។
//
// ⛔ អ្វីដែលចាក់សោគឺ **ការអះអាងអំពីកំណែ *បច្ចុប្បន្ន*** ប៉ុណ្ណោះ — ការយោង
// ប្រវត្តិ («ដាច់ពីគ្នាតាំងពី 2.19.4») មិនត្រូវប៉ះទេ។ តម្លៃដែលប្រៀបធៀបត្រូវ
// **ដេរីវេពី `APP_VERSION` ពិត** មិនមែន literal ២ ខាងឯករាជ្យ។

const APPS = { ZoeW: 'ZoeW/app.js', ZoeKeyGen: 'ZoeKeyGen/app.js' };
const shippedVersion = {};
for (const app of Object.keys(APPS)) {
    const f = path.join(ROOT, APPS[app]);
    if (!fs.existsSync(f)) continue;
    const m = fs.readFileSync(f, 'utf8').match(/APP_VERSION\s*=\s*'([0-9]+\.[0-9]+\.[0-9]+)'/);
    if (m) shippedVersion[app] = m[1];
}
check(Object.keys(shippedVersion).length === 2,
    'README ៖ អានបាន APP_VERSION ពិតរបស់ App ទាំង ២ (មូលដ្ឋាននៃការប្រៀបធៀប)',
    'អានបាន ' + Object.keys(shippedVersion).join(', '));

const versionClaims = [];   // { rel, app, claimed, line }
function claimFrom(rel, re, app) {
    const f = path.join(ROOT, rel);
    if (!fs.existsSync(f)) return;
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
        const m = re.exec(lines[i]);
        if (m) { versionClaims.push({ rel, app, claimed: m[1], line: i + 1 }); return; }
    }
}
// ជួរតារាងរបស់ root ៖ ជួរដែលភ្ជាប់ទៅ README របស់ App នោះ
claimFrom('README.md', /\[ZoeW\]\(ZoeW\/README\.md\).*`([0-9]+\.[0-9]+\.[0-9]+)`/, 'ZoeW');
claimFrom('README.md', /\[ZoeKeyGen\]\(ZoeKeyGen\/README\.md\).*`([0-9]+\.[0-9]+\.[0-9]+)`/, 'ZoeKeyGen');
// ផ្នែក «កំណែ» របស់ README នីមួយៗ ៖ ការអះអាង «កំណែបច្ចុប្បន្ន»
claimFrom('ZoeW/README.md', /កំណែបច្ចុប្បន្ន[^0-9]*`([0-9]+\.[0-9]+\.[0-9]+)`/, 'ZoeW');
claimFrom('ZoeKeyGen/README.md', /កំណែបច្ចុប្បន្ន[^0-9]*`([0-9]+\.[0-9]+\.[0-9]+)`/, 'ZoeKeyGen');

check(versionClaims.length >= 4,
    'ជាន់អប្បបរមា ៖ រកឃើញការអះអាងកំណែបច្ចុប្បន្នយ៉ាងតិច ៤',
    'រកឃើញ ' + versionClaims.length + ' ➜ ការស្កេនប្រហែលរអិលចេញពីគោលដៅ');

const staleDocs = versionClaims.filter((c) => shippedVersion[c.app] && c.claimed !== shippedVersion[c.app]);
check(staleDocs.length === 0,
    '⛔ README ៖ កំណែដែលរាយ ត្រូវជាកំណែដែល App **ពិតជា ship** (ច្បាប់ ៩ ៖ README ចាស់ = ឯកសារខុស)',
    staleDocs.map((c) => c.rel + ':' + c.line + '  រាយ `' + c.claimed
        + '` ខណៈ ' + c.app + ' ship `' + shippedVersion[c.app] + '`').join('\n        '));

// ⛔ **ចន្លោះនៃលំនាំហាម ៖ វាទាមទារលេខកំណែ *ជាប់* នឹងពាក្យ «កំណែ»។**
// លំនាំចាស់ `/កំណែ\s*`?2\.[0-9]+\.[0-9]+/` ចាប់បាន «កំណែ 2.21.0» តែ **មិន**
// ចាប់ «មុនកំណែ ZoeW `2.21.0`» ព្រោះមានពាក្យឈរកណ្តាល ➜ កំណត់ត្រាតាមកំណែ
// រអិលកាត់ដោយគ្រាន់តែរៀបពាក្យខុសបន្តិច។ វាស់បាន ៖ `tools/zto-import/README.md`
// ផ្ទុកប្រយោគបែបនោះពិត ខណៈ checker រាយ **PASS**។
//
// ⛔ ការកែជា **ការពង្រីកច្បាប់ដើម មិនមែនលំនាំទី ១០** (ច្បាប់ ១២) ៖ ធាតុតូច
// ចង្អៀតក្នុង `BANNED` ត្រូវដកចេញ ហើយការវាស់រស់នៅ **ត្រង់នេះតែមួយកន្លែង**
// ព្រោះត្រង់នេះទើបស្គាល់ `versionClaims` ➜ វាបែងចែក «ការអះអាងកំណែ
// *បច្ចុប្បន្ន*» (ចាំបាច់តាមច្បាប់ ៩ ហើយ `staleDocs` ចាក់សោភាពស្រស់រួចហើយ)
// ចេញពី «កំណត់ត្រាតាមកំណែ» បាន។ បញ្ជីអនុញ្ញាតត្រូវ **ដេរីវេពី
// `versionClaims`** មិនមែនបញ្ជីរឹងទី ២ (បញ្ជីរឹង ២ ខាងនឹងឃ្លាតគ្នា)។
//
// ⛔ អ្វីដែល **មិន** ប៉ះ ៖ ការយោងប្រវត្តិដែលគ្មានពាក្យ «កំណែ» ជាប់នឹងវា
// («ដាច់ពីគ្នាតាំងពី 2.19.4») — នោះជាការសម្រេចដោយចេតនារបស់គម្រោង ហើយមាន
// ការអះអាង **ទិសផ្ទុយ** ចាក់សោវានៅខាងក្រោម។ រូបរាង `2\.[0-9]+\.[0-9]+`
// ជាកំណែ App ➜ វាមិនត្រូវនឹង `22.17.0` (Node.js) ឬ `0.20.3` (SheetJS)។
const CLAIM_LINES = new Set(versionClaims.map((c) => c.rel + ':' + c.line));
check(CLAIM_LINES.size >= 4,
    'ជាន់អប្បបរមា ៖ បញ្ជីអនុញ្ញាតដេរីវេពីការអះអាងកំណែបច្ចុប្បន្នយ៉ាងតិច ៤',
    'ដេរីវេបាន ' + CLAIM_LINES.size);

const VERSION_NOTE_RE = /កំណែ[^\n]{0,24}?`?\b2\.[0-9]+\.[0-9]+/;
const versionOffenders = [];
for (const rel of ALL_DOCS) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (!VERSION_NOTE_RE.test(line)) return;
        if (CLAIM_LINES.has(rel + ':' + (i + 1))) return;
        versionOffenders.push(rel + ':' + (i + 1) + '  ' + line.trim().slice(0, 110));
    });
}
check(versionOffenders.length === 0,
    '⛔ កំណត់ត្រាតាមកំណែ («…កំណែ … 2.x.y») ត្រូវទៅ docs/HISTORY.md (ច្បាប់ ៩)',
    versionOffenders.join('\n        '));

// ⛔ ទិសផ្ទុយ ៖ ការអះអាងកំណែ **បច្ចុប្បន្ន** ត្រូវឆ្លងកាត់ — បើវាធ្លាក់ នោះ
// ច្បាប់នេះកំពុងហាមផ្នែក «កំណែ» ដែលច្បាប់ ៩ **តម្រូវឲ្យមាន**។
check(versionClaims.every((c) => !CLAIM_LINES.has(c.rel + ':' + c.line)
    || !versionOffenders.some((o) => o.indexOf(c.rel + ':' + c.line + ' ') === 0)),
    '⛔ ទិសផ្ទុយ ៖ ការអះអាង «កំណែបច្ចុប្បន្ន» មិនត្រូវរាប់ជាកំណត់ត្រាតាមកំណែ');

// ⛔ ច្បាប់ដដែលគ្រប **តារាងក្បាលរបស់ `CLAUDE.md`** ដែរ — វាជាឯកសារដែល session
// ថ្មីអានមុនគេ ➜ លេខចាស់ត្រង់នោះនាំច្រឡំរាល់ជុំ។ ⛔ ចន្លោះនេះ **វាស់រួច មិនមែន
// សន្មត** (2026-09-10) ៖ តារាងនោះធ្លាប់ចាស់ **៤ commit** — កំណែ `2.31.4` និង
// `2.31.5` ដើរដោយ `CLAUDE.md` រាយ `2.31.3`។ វាចាក់សោ **ទាំង** `APP_VERSION`
// **ទាំង** `CACHE_VERSION` ព្រោះជួរនោះអះអាងទាំង ២។
const cacheVersion = {};
for (const app of Object.keys(APPS)) {
    const f = path.join(ROOT, app + '/sw.js');
    if (!fs.existsSync(f)) continue;
    const m = fs.readFileSync(f, 'utf8').match(/CACHE_VERSION\s*=\s*'([^']+)'/);
    if (m) cacheVersion[app] = m[1];
}
const claudeText = claude;
const headRows = [];
for (const app of Object.keys(APPS)) {
    const re = new RegExp('^\\| \\*\\*' + app + '\\*\\* \\|.*?`([0-9]+\\.[0-9]+\\.[0-9]+)`\\s*\\(`([^`]+)`\\)', 'm');
    const m = re.exec(claudeText);
    if (m) headRows.push({ app, ver: m[1], cache: m[2] });
}
check(headRows.length === 2, 'ជាន់អប្បបរមា ៖ អានជួរតារាងក្បាលរបស់ CLAUDE.md បានទាំង ២',
    'អានបាន ' + headRows.length);
const claudeStale = headRows.filter((r) =>
    (shippedVersion[r.app] && r.ver !== shippedVersion[r.app])
    || (cacheVersion[r.app] && r.cache !== cacheVersion[r.app]));
check(claudeStale.length === 0,
    '⛔ CLAUDE.md ៖ តារាងក្បាលត្រូវរាយ `APP_VERSION` និង `CACHE_VERSION` ដែល App **ពិតជា ship**',
    claudeStale.map((r) => r.app + ' ៖ តារាងរាយ `' + r.ver + '` (`' + r.cache
        + '`) ខណៈកូដ ship `' + shippedVersion[r.app] + '` (`' + cacheVersion[r.app] + '`)').join('\n        '));

// ⛔ CLAUDE.md ផ្ទុកតែច្បាប់ និងការហាមឃាត់ (សំណើម្ចាស់គម្រោង) ៖ រឿងរ៉ាវ «វាស់បានក្នុងកំណែ x.y.z» · លេខកំណែ · កាលបរិច្ឆេទ
// រស់ក្នុង docs/HISTORY.md តែប៉ុណ្ណោះ ➜ លើកលែងតែជួរតារាងក្បាល (កំណែ ship ដែលការពិនិត្យខាងលើដេរីវេពីកូដ)។
const CLAUDE_NARRATIVE_RE = /(?<![\w.])\d+\.\d+\.\d+(?![\w.])|\b20\d\d-\d\d-\d\d\b/;
const claudeNarrative = claudeText.split('\n')
    .map((line, i) => ({ line: line, n: i + 1 }))
    .filter((x) => !/^\| \*\*(ZoeW|ZoeKeyGen)\*\* \|/.test(x.line) && CLAUDE_NARRATIVE_RE.test(x.line));
check(CLAUDE_NARRATIVE_RE.test('ក្នុងកំណែ 2.31.7 (2026-09-03)') && !CLAUDE_NARRATIVE_RE.test("listen(0, '127.0.0.1')"),
    'ជាន់អប្បបរមា ៖ ការស្កេនលេខកំណែ/កាលបរិច្ឆេទចាប់ទម្រង់ពិត ហើយមិនចាប់ IP');
check(claudeText.length > 20000 && claudeNarrative.length === 0,
    '⛔ CLAUDE.md ៖ គ្មានលេខកំណែ ឬកាលបរិច្ឆេទក្រៅតារាងក្បាល (ប្រវត្តិ ➜ docs/HISTORY.md)',
    claudeNarrative.slice(0, 8).map((x) => 'CLAUDE.md:' + x.n + ' ៖ ' + x.line.trim().slice(0, 90)).join('\n        '));

const agentsText = fs.existsSync(path.join(ROOT, 'AGENTS.md')) ? fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8') : '';
check(agentsText.includes('CLAUDE.md') && !CLAUDE_NARRATIVE_RE.test(agentsText),
    'AGENTS.md ៖ យោងច្បាប់រួម និងគ្មានលេខកំណែ/កាលបរិច្ឆេទ');

// ⛔ ទិសផ្ទុយ ៖ ការយោង **ប្រវត្តិ** មិនត្រូវធ្វើឲ្យធ្លាក់ — បើច្បាប់នេះហាមរាល់
// លេខកំណែក្នុង README នោះវាជាទោស មិនមែនការការពារ។
const zwReadme = fs.existsSync(path.join(ROOT, 'ZoeW/README.md'))
    ? fs.readFileSync(path.join(ROOT, 'ZoeW/README.md'), 'utf8') : '';
check(/តាំងពី 2\.19\.4/.test(zwReadme) && staleDocs.length === 0,
    '⛔ ទិសផ្ទុយ ៖ ការយោងកំណែ *ប្រវត្តិ* ក្នុង README ត្រូវឆ្លងកាត់',
    'ការយោងប្រវត្តិបាត់ ឬត្រូវរាយខុសជាការធ្លាក់');


// ============================================================================
// ផ្នែក ៦ — `CLAUDE.md` ៖ ការរៀបរាប់ផ្ទៃ និងចំនួន ត្រូវ **ដេរីវេពីកូដ ship**
// ============================================================================
//
// 🔴 ហេតុអ្វីវាមាន ៖ ផ្នែក ៤–៥ ខាងលើចាក់សោ **លេខកំណែ** ប៉ុណ្ណោះ។ អ្វីដែល
// session ថ្មីពិតជាអានដើម្បីតម្រង់ទិសគឺ **តារាងរចនាសម្ព័ន្ធ UI** និង
// **ចំនួន** ក្នុង `CLAUDE.md` — ហើយពួកវាគ្មានអ្នកយាមសោះ ៖ របា Slide បន្ថែម
// ធាតុ ៤ · ម៉ឺនុយ (...) បន្ថែម ១ · ជួរ health check ឡើងពី ៨ ➜ ៩ ·
// `app.js` រីកជាង ៣,០០០ បន្ទាត់ — ខណៈឯកសារនៅរាយលេខចាស់។ នេះជាថ្នាក់
// «ផ្ទៃដែលកើត *ក្រោយ* ច្បាប់» ៖ ច្បាប់នៅរស់ តែផ្ទៃថ្មីមិនចូលបញ្ជី។
//
// ⛔ ការកែត្រឹមត្រូវ **មិនមែន** ការចាក់បញ្ជីថ្មីជា literal ក្នុង checker
// (នោះជាកាលបរិច្ឆេទផុតកំណត់ទី ២) — ត្រូវ **ដេរីវេ** បញ្ជីចេញពី `index.html`
// និង `app.js` ពិត រួចទាមទារឲ្យឯកសារនិយាយអំពីវា។ ⛔ ហើយវានៅតែធ្លាក់បាន ៖
// ផ្ទៃថ្មីដែលឯកសារភ្លេច ➜ ឈ្មោះរបស់វាអវត្តមាន ➜ FAIL។

const uiIndex = fs.existsSync(path.join(ROOT, 'ZoeW/index.html'))
    ? fs.readFileSync(path.join(ROOT, 'ZoeW/index.html'), 'utf8') : '';
const uiApp = fs.existsSync(path.join(ROOT, 'ZoeW/app.js'))
    ? fs.readFileSync(path.join(ROOT, 'ZoeW/app.js'), 'utf8') : '';

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
function khmerToInt(text) {
    const plain = String(text || '').replace(/[០-៩]/g, (c) => String(KHMER_DIGITS.indexOf(c)))
        .replace(/[^0-9]/g, '');
    return plain === '' ? null : parseInt(plain, 10);
}
// --- ក. របា Slide ៖ ស្លាកដេរីវេពី `index.html` ពិត -------------------------
const drawerBlock = (() => {
    const at = uiIndex.indexOf('id="sideDrawer"');
    if (at === -1) return '';
    const end = uiIndex.indexOf('</aside>', at);
    return uiIndex.slice(at, end === -1 ? at + 6000 : end);
})();
const drawerLabels = (drawerBlock.match(/<button[^>]*class="drawer-item[^"]*"[\s\S]*?<\/button>/g) || [])
    .map((block) => (block.match(/<span(?![^>]*class="(?:ico|drawer-toggle-state)")[^>]*>([^<]+)<\/span>/) || [])[1])
    .map((label) => String(label || '').trim())
    .filter((label) => label.length >= 6);

// --- ខ. ម៉ឺនុយ (...) ៖ ស្លាកដេរីវេពី `toggleHeaderMoreDropdown` ពិត ---------
const moreMenuBlock = (() => {
    const at = uiApp.indexOf('function toggleHeaderMoreDropdown');
    if (at === -1) return '';
    // ⛔ ព្រំដែនត្រូវឈប់ត្រឹម function នោះ — ស្លាយវែងរអិលចូល `toggleMoreDropdown`
    // (ម៉ឺនុយ **តាមជួរ**) ➜ ការអះអាងនឹងទាមទារធាតុរបស់ម៉ឺនុយផ្សេង។
    const rest = uiApp.slice(at + 10);
    const end = rest.indexOf('\n    function ');
    return rest.slice(0, end === -1 ? 1600 : end);
})();
const moreMenuLabels = (moreMenuBlock.match(/<button[^>]*>([^<]+)<\/button>/g) || [])
    .map((block) => (block.match(/<button[^>]*>([^<]+)<\/button>/) || [])[1])
    .map((label) => String(label || '').replace(/\$\{[^}]*\}/g, '').replace(/\s*\([^)]*\)\s*$/, '').trim())
    // ⛔ ដកតែ emoji ខាងមុខ — អត្ថបទពិតត្រូវនៅដដែល
    .map((label) => label.replace(/^[^\p{L}\p{N}]+/u, '').trim())
    .filter((label) => label.length >= 5)
    // App React ៖ ធាតុម៉ឺនុយជា view-model `{ label: '…', action }` (JSX គូរ) ➜ ស្លាកជា string literal ទី ១ របស់ `label`
    .concat((moreMenuBlock.match(/\blabel:\s*'([^']+)'/g) || [])
        .map((m) => /'([^']+)'/.exec(m)[1].replace(/\s*\($/, '').replace(/\s*\([^)]*\)\s*$/, ''))
        .map((label) => label.replace(/^[^\p{L}\p{N}]+/u, '').trim())
        .filter((label) => label.length >= 5));

// --- គ. ជួរ 🩺 ពិនិត្យសុខភាព ៖ ចំនួនដេរីវេពី `runHealthCheck()` ពិត --------
// រាប់ធាតុ array ដែលដាក់ចូល state មិនរាប់ឈ្មោះ helper ឬជួរបណ្ដោះអាសន្ន។
// រាងថ្មីដែលចំនួនមិនអាចវាស់បាន ត្រូវធ្លាក់ មិនទាយចំនួនជំនួស។
function deriveHealthRowCount(source) {
    const acorn = require('acorn');
    const trees = (Array.isArray(source) ? source : [source]).map(part => acorn.parse(part, { ecmaVersion: 'latest', sourceType: 'module' }));
    const functions = new Map();
    const children = (node) => Object.values(node).flatMap((value) =>
        Array.isArray(value) ? value.filter((item) => item && typeof item.type === 'string')
            : value && typeof value.type === 'string' ? [value] : []);
    const isFunction = (node) => /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type);
    const walk = (node, visit, descendFunctions = true) => {
        if (!node) return;
        visit(node);
        if (!descendFunctions && isFunction(node)) return;
        for (const child of children(node)) walk(child, visit, descendFunctions);
    };
    for (const tree of trees) walk(tree, (node) => {
        const name = node.type === 'FunctionDeclaration' && node.id ? node.id.name
            : node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init && isFunction(node.init) ? node.id.name : null;
        if (name) {
            const fn = node.type === 'VariableDeclarator' ? node.init : node;
            functions.set(name, functions.has(name) ? null : fn);
        }
    }, false);
    const fail = () => { throw new Error('មិនអាចកំណត់ចំនួនជួរសុខភាពពី array ពិតបាន'); };
    const literalInteger = (node) => {
        if (node && node.type === 'Literal' && Number.isSafeInteger(node.value)) return node.value;
        if (node && node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'Literal'
            && Number.isSafeInteger(node.argument.value)) return -node.argument.value;
        return fail();
    };
    const arraySize = (node) => {
        if (!node || node.type !== 'ArrayExpression' || node.elements.some((element) => !element || element.type === 'SpreadElement')) return fail();
        return node.elements.length;
    };
    const isTarget = (node) => node && node.type === 'MemberExpression' && !node.computed
        && node.object.type === 'Identifier' && node.object.name === 'uiState' && node.property.name === 'healthRows';
    const contains = (node, name) => {
        let found = false;
        walk(node, (child) => { if (child.type === 'Identifier' && child.name === name) found = true; });
        return found;
    };
    const countAssignment = (assignment, statements, statementIndex) => {
        if (assignment.operator !== '=') return fail();
        if (assignment.right.type === 'ArrayExpression') return arraySize(assignment.right);
        if (assignment.right.type !== 'Identifier') return fail();
        const name = assignment.right.name;
        let count = null;
        for (let i = 0; i < statementIndex; i++) {
            const statement = statements[i];
            if (!contains(statement, name)) continue;
            if (statement.type === 'VariableDeclaration') {
                for (const declaration of statement.declarations) {
                    if (declaration.id.type === 'Identifier' && declaration.id.name === name && count === null) {
                        count = arraySize(declaration.init);
                        if (contains(declaration.init, name)) return fail();
                    } else if (contains(declaration, name)) return fail();
                }
                continue;
            }
            if (count === null || statement.type !== 'ExpressionStatement') return fail();
            const expression = statement.expression;
            if (expression.type === 'AssignmentExpression' && expression.operator === '='
                && expression.left.type === 'MemberExpression' && expression.left.computed
                && expression.left.object.type === 'Identifier' && expression.left.object.name === name) {
                const index = literalInteger(expression.left.property);
                if (index < 0 || index >= count || contains(expression.right, name)) return fail();
                continue;
            }
            if (expression.type !== 'CallExpression' || expression.callee.type !== 'MemberExpression'
                || expression.callee.computed || expression.callee.object.type !== 'Identifier'
                || expression.callee.object.name !== name || expression.arguments.some((arg) => arg.type === 'SpreadElement' || contains(arg, name))) return fail();
            const args = expression.arguments;
            if (expression.callee.property.name === 'push') count += args.length;
            else if (expression.callee.property.name === 'splice' && args.length >= 2) {
                const rawStart = literalInteger(args[0]);
                const start = rawStart < 0 ? Math.max(count + rawStart, 0) : Math.min(rawStart, count);
                const removed = Math.min(Math.max(literalInteger(args[1]), 0), count - start);
                count += args.length - 2 - removed;
            } else return fail();
        }
        return count === null ? fail() : count;
    };
    const counts = [];
    const visited = new Set();
    const inspect = (name) => {
        if (visited.has(name)) return;
        visited.add(name);
        const fn = functions.get(name);
        if (!fn) return fail();
        const scan = (node, statements = [], statementIndex = -1, inCatch = false) => {
            if (!node || isFunction(node)) return;
            if (node.type === 'BlockStatement') {
                node.body.forEach((statement, index) => scan(statement, node.body, index, inCatch));
                return;
            }
            if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && functions.has(node.callee.name)) inspect(node.callee.name);
            if (node.type === 'AssignmentExpression' && isTarget(node.left) && !inCatch) {
                const rhs = node.right;
                const pending = rhs.type === 'ArrayExpression' && rhs.elements.length === 1 && rhs.elements[0]
                    && rhs.elements[0].type === 'CallExpression' && rhs.elements[0].callee.type === 'Identifier'
                    && rhs.elements[0].callee.name === 'healthPendingRow';
                if (!pending) counts.push(countAssignment(node, statements, statementIndex));
            }
            for (const child of children(node)) scan(child, statements, statementIndex, inCatch || node.type === 'CatchClause');
        };
        scan(fn.body);
    };
    inspect('runHealthCheck');
    if (!counts.length || counts.some((count) => count !== counts[0])) return fail();
    return counts[0];
}
let healthRowCount = null;
let healthRowCountError = '';
try { healthRowCount = deriveHealthRowCount(typeof ROOT === 'string'
    ? require('./react-view').auditModuleSources(path.join(ROOT, 'ZoeW'), uiApp) : uiApp); }
catch (error) { healthRowCountError = error.message; }

// --- ឃ. អេក្រង់ដែលប្រើ helper ចំណូល ៖ ចំនួនកន្លែងហៅ `collectedValueOf()` ---
const collectedCallers = (uiApp.match(/collectedValueOf\(/g) || []).length
    - (/function collectedValueOf\(/.test(uiApp) ? 1 : 0);

const appLineCount = uiApp ? uiApp.split('\n').length : 0;

// ⛔ ជាន់អប្បបរមា ៖ បើការដេរីវេរអិលចេញពីគោលដៅ ការអះអាងខាងក្រោមក្លាយជាទទេ
check(drawerLabels.length >= 8, 'ជាន់អប្បបរមា ៖ ដេរីវេស្លាករបា Slide បានយ៉ាងតិច ៨',
    'ដេរីវេបាន ' + drawerLabels.length + ' ៖ ' + drawerLabels.join(' · '));
check(moreMenuLabels.length >= 5, 'ជាន់អប្បបរមា ៖ ដេរីវេស្លាកម៉ឺនុយ (...) បានយ៉ាងតិច ៥',
    'ដេរីវេបាន ' + moreMenuLabels.length + ' ៖ ' + moreMenuLabels.join(' · '));
check(healthRowCount >= 7, 'ជាន់អប្បបរមា ៖ រាប់ជួរ `runHealthCheck()` បានយ៉ាងតិច ៧',
    'រាប់បាន ' + healthRowCount + (healthRowCountError ? ' · ' + healthRowCountError : ''));
check(collectedCallers >= 2, 'ជាន់អប្បបរមា ៖ រាប់កន្លែងហៅ `collectedValueOf()` បានយ៉ាងតិច ២',
    'រាប់បាន ' + collectedCallers);
check(appLineCount > 1000, 'ជាន់អប្បបរមា ៖ អាន `ZoeW/src/**` បានពិត', String(appLineCount));
// --- ង. `setInterval` ៖ ចំនួនដេរីវេពី `app.js` ពិត ------------------------
// ⛔ ច្បាប់ «កុំបន្ថែមច្រកទ្វារ `document.hidden`» ក្នុង `CLAUDE.md` អះអាង
// **ចំនួន** timer ➜ វាជាលេខដេរីវេបាន ➜ វារលួយ។ វាស់បាន (ជុំនេះ) ៖ ឯកសារ
// រាយ ៥ ខណៈកូដមាន ៦ ➜ session ក្រោយអានច្បាប់ដែលមិនត្រូវនឹងកូដ។
// --- ច. នីតិវិធីស្ទួនឆ្លងឯកសារ (ច្បាប់ ១២) -------------------------------
// ⛔ ប្លុកពាក្យបញ្ជាដដែលក្នុងឯកសារ ២ ជា **កាលបរិច្ឆេទផុតកំណត់** ៖ ជុំក្រោយ
// កែមួយ ភ្លេចមួយ ➜ ២ នីតិវិធីផ្ទុយគ្នា។ វាស់បាន (ជុំនេះ) ៖
// `tools/audit-tools/README.md` រាយ `java -jar` ជា **foreground** (បិទ shell របស់
// session) ខណៈ `CLAUDE.md` រាយ `setsid nohup … &` — ហើយការព្រមាន `pkill`
// របស់វាចង្អៀតជាងច្បាប់ដើម។ ⛔ `docs/` ជាផ្ទះរបស់ប្រវត្តិ ➜ លើកលែង។
const fenceOwners = new Map();
listAllDocs(ROOT, "", []).concat(["CLAUDE.md", "AGENTS.md"], ruleFiles.map((file) => '.claude/rules/' + file.name)).forEach((rel) => {
    if (/^docs[\\/]/.test(rel)) return;
    let text = '';
    try { text = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return; }
    const fences = text.match(/```[a-z]*\n[\s\S]*?```/g) || [];
    fences.forEach((f) => {
        const lines = f.split('\n').slice(1, -1).map((l) => l.trim()).filter(Boolean);
        if (lines.length < 3) return;
        const key = lines.join('\n');
        if (!fenceOwners.has(key)) fenceOwners.set(key, new Set());
        fenceOwners.get(key).add(rel);
    });
});
const dupFences = [...fenceOwners.entries()].filter(([, owners]) => owners.size > 1);
check(fenceOwners.size >= 5, 'ជាន់អប្បបរមា ៖ ដេរីវេប្លុកពាក្យបញ្ជាបានយ៉ាងតិច ៥',
    'ដេរីវេបាន ' + fenceOwners.size);
check(dupFences.length === 0,
    '⛔ ច្បាប់ ១២ ៖ ប្លុកពាក្យបញ្ជាដដែល មិនត្រូវរស់នៅ ២ ឯកសារ (ត្រូវយោង មិនចម្លង)',
    dupFences.map(([k, o]) => [...o].join(' ↔ ') + ' ៖ ' + k.split('\n')[0]).join('\n        '));

// App React ៖ timer ចុះឈ្មោះតាម `scope.every(ms, fn)` (lifecycle ដកវិញពេល unmount) ➜ `setInterval(` តែមួយរស់ក្នុងតួ
// `every()` ខ្លួនវា ➜ ការរាប់ = `setInterval(` ផ្ទាល់ (ក្រៅតួនោះ) + `scope.every(`
const everyImpl = /\bevery\(ms, fn\) \{[^}]*\bsetInterval\(/.test(uiApp) ? 1 : 0;
const intervalCount = (uiApp.match(/\bsetInterval\(/g) || []).length - everyImpl
    + (uiApp.match(/\bscope\.every\(/g) || []).length;
check(intervalCount >= 3, 'ជាន់អប្បបរមា ៖ រាប់ `setInterval` ក្នុង `ZoeW/src/**` បានយ៉ាងតិច ៣',
    'រាប់បាន ' + intervalCount);
const intervalClaim = /All ([0-9]+) ZoeW `setInterval` timers/.exec(claudeText);
check(!!intervalClaim, '⛔ `CLAUDE.md` នៅរក្សាច្បាប់ `setInterval` ↔ `document.hidden`',
    'រកប្រយោគនោះមិនឃើញ');
check(!intervalClaim || intervalClaim[1] === String(intervalCount),
    '⛔ ចំនួន `setInterval` ក្នុង `CLAUDE.md` ត្រូវស្មើចំនួនក្នុង `ZoeW/src/**` ពិត',
    intervalClaim ? 'ឯកសាររាយ ' + intervalClaim[1] + ' · កូដមាន ' + intervalCount : '');


// ⛔ ទិសផ្ទុយ ៖ តារាង UI ត្រូវនៅរស់ក្នុង CLAUDE.md — បើនរណាលុបវាចោល នោះ
// ការអះអាងខាងក្រោមក្លាយជាការចាក់សោដោយគ្មានមូលដ្ឋាន។
check(/\|[^|\n]*\|\s*`sideDrawer`\s*\|/.test(claudeText)
    && /\|[^|\n]*\|\s*`globalMoreMenu`\s*\|/.test(claudeText),
    '⛔ ទិសផ្ទុយ ៖ តារាងរចនាសម្ព័ន្ធ UI នៅរស់ក្នុង CLAUDE.md',
    'តារាងបាត់ ➜ ការអះអាងផ្ទៃខាងក្រោមគ្មានមូលដ្ឋាន');

const missingDrawer = drawerLabels.filter((label) => claudeText.indexOf(label) === -1);
check(missingDrawer.length === 0,
    '⛔ CLAUDE.md ៖ រាល់ធាតុរបា Slide ដែល JSX (`ZoeW/src/app`) **ពិតជា ship** ត្រូវមានឈ្មោះក្នុងឯកសារ',
    'បាត់ពីឯកសារ ៖ ' + missingDrawer.join(' · '));

const missingMenu = moreMenuLabels.filter((label) => claudeText.indexOf(label) === -1);
check(missingMenu.length === 0,
    '⛔ CLAUDE.md ៖ រាល់ធាតុម៉ឺនុយ (...) ដែល `ZoeW/src/**` **ពិតជា ship** ត្រូវមានឈ្មោះក្នុងឯកសារ',
    'បាត់ពីឯកសារ ៖ ' + missingMenu.join(' · '));

// ⛔ ចំនួនជួរ 🩺 ត្រូវពិនិត្យ **គ្រប់ឯកសារដែលអះអាងវា** — មិនត្រឹម CLAUDE.md។
// វាស់បាន ៖ តារាងក្នុង `ZoeW/README.md` មាន ៩ ជួរពិត ខណៈប្រយោគខាងលើវារាយ
// «**៨ ជួរ**» ➜ បញ្ជីត្រូវ update តែលេខភ្លេច។
// ⛔ **បញ្ជីរឹង = កាលបរិច្ឆេទផុតកំណត់** ៖ កំណែមុនរាយត្រឹម
// `['CLAUDE.md', 'ZoeW/README.md']` ខណៈ **root `README.md`** ក៏អះអាងលេខនោះ
// ដែរ ➜ វាអាចចាស់ដោយស្ងាត់។ វាស់បាន (mutation ពិត) ៖ ការប្តូរ root README
// ទៅ «៨ ជួរ» **រស់រាន** `PASS (64)`។ ដូច្នេះបញ្ជីត្រូវ **ដេរីវេពីថតពិត** ៖
// ឯកសារ `.md` ណាដែល *អះអាងលេខនោះ* ត្រូវស្ថិតក្នុងការវាស់ដោយស្វ័យប្រវត្តិ។
const HEALTH_CLAIM_RE = /ពិនិត្យសុខភាពប្រព័ន្ធ\*{0,2}[^\n]*?(?:ជួរ \*{0,2}([០-៩0-9]+)|\*{0,2}([០-៩0-9]+) ជួរ|\*{0,2}([0-9]+)\*{0,2} rows)/;
function listMarkdownFiles(dir, rel, out) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
    entries.forEach((entry) => {
        if (entry.name === 'node_modules' || entry.name === '.git') return;
        const next = rel ? rel + '/' + entry.name : entry.name;
        if (entry.isDirectory()) listMarkdownFiles(path.join(dir, entry.name), next, out);
        else if (/\.md$/i.test(entry.name)) out.push(next);
    });
    return out;
}
const healthClaims = listMarkdownFiles(ROOT, '', [])
    .map((rel) => {
        let text = '';
        try { text = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (_) { return null; }
        const hit = text.match(HEALTH_CLAIM_RE);
        return hit ? { rel: rel, claimed: khmerToInt(hit[1] || hit[2] || hit[3]) } : null;
    })
    .filter(Boolean);
check(healthClaims.length >= 3,
    'ជាន់អប្បបរមា ៖ ដេរីវេឯកសារដែលអះអាងចំនួនជួរ 🩺 បានយ៉ាងតិច ៣',
    healthClaims.map((c) => c.rel + '=' + c.claimed).join(' · '));
const healthStale = healthClaims.filter((c) => c.claimed !== healthRowCount);
check(healthStale.length === 0,
    '⛔ ចំនួនជួរ 🩺 ក្នុងឯកសារ ត្រូវស្មើចំនួនដែល `runHealthCheck()` ផលិតពិត',
    healthStale.map((c) => c.rel + ' រាយ ' + c.claimed).join(' · ')
    + ' ខណៈកូដផលិត ' + healthRowCount);

const screensClaim = khmerToInt((claudeText.match(/\*{0,2}([0-9]+)\*{0,2} stats screens use the same helper/) || [])[1]);
check(screensClaim !== null && screensClaim === collectedCallers,
    '⛔ CLAUDE.md ៖ ចំនួនអេក្រង់ដែលប្រើ `collectedValueOf()` ត្រូវស្មើចំនួនកន្លែងហៅពិត',
    'ឯកសាររាយ ' + screensClaim + ' ខណៈកូដហៅ ' + collectedCallers);

const lineClaim = khmerToInt((claudeText.match(/`ZoeW\/app\.js`[^\n]*?~\s*([០-៩0-9,]+) បន្ទាត់/) || [])[1]);
// ⛔ App React ៖ `ZoeW/dist-audit/ZoeW/app.js` ជា *ទិដ្ឋភាពវាស់* (មិនមែនឯកសារដែលមនុស្សកែ) ➜ CLAUDE.md លែងរាយទំហំវា។
//    ការអះអាងដែល **មាន** នៅតែត្រូវស្រស់ (±១២%) — អវត្តមានមិនមែនការអះអាងខុសទេ។
check(lineClaim === null || Math.abs(lineClaim - appLineCount) / appLineCount <= 0.12,
    '⛔ CLAUDE.md ៖ ទំហំ `ZoeW/src/**` ដែលរាយ (បើមាន) ត្រូវនៅក្នុង ±១២% នៃការពិត',
    'ឯកសាររាយ ~' + lineClaim + ' ខណៈឯកសារពិតមាន ' + appLineCount + ' បន្ទាត់');

// ⛔ ចំនួនតំបន់ 📝 ៖ ការអះអាងក្នុងក្បាលតារាងស្នូល ត្រូវស្មើចំនួនជួរ 📝 ពិត
const penRows = (claudeText.match(/^\|[^\n]*\|\s*📝[^\n]*\|$/gm) || []).length;
const penClaim = khmerToInt((claudeText.match(/\*{0,2}([0-9]+)\*{0,2} 📝 rows remain/) || [])[1]);
check(penRows >= 2, 'ជាន់អប្បបរមា ៖ តារាងស្នូលមានជួរ 📝 យ៉ាងតិច ២', 'រាប់បាន ' + penRows);
check(penClaim !== null && penClaim === penRows,
    '⛔ CLAUDE.md ៖ ចំនួនតំបន់ 📝 ដែលអះអាង ត្រូវស្មើចំនួនជួរ 📝 ក្នុងតារាងស្នូល',
    'អះអាង ' + penClaim + ' ខណៈតារាងមាន ' + penRows + ' ជួរ');

// ⛔ ច្បាប់ដដែលគ្រប **កាតាឡុកនៃអ្វីដែលឧបករណ៍វាស់** ៖ `money-reality-check.js`
// បោះពុម្ពផ្នែកជា `── N. …` ហើយ `tools/money-check-windows/README-KH.md`
// អះអាងចំនួននោះ។ វាស់បាន ៖ ការបន្ថែមផ្នែក **៥ខ (ចំណូលប្រចាំថ្ងៃ)** ក្នុង
// ជុំមុន ធ្វើឲ្យឧបករណ៍មាន ៧ ផ្នែក ខណៈ README នៅរាយ «ពិនិត្យ ៦»។
const moneyRealSrc = fs.existsSync(path.join(ROOT, 'tools/audit-tools/money-reality-check.js'))
    ? fs.readFileSync(path.join(ROOT, 'tools/audit-tools/money-reality-check.js'), 'utf8') : '';
// ⛔ ស្លាកលេចឡើង **២ ដង** (comment ក្បាលផ្នែក និង `say()` ពិត) ➜ ត្រូវ dedupe
const moneyRealSections = new Set((moneyRealSrc.match(/──\s*[០-៩]+[ខគឃ]?\./g) || [])
    .map((m) => m.replace(/[──\s]/g, ''))).size;
// ⛔ ហើយច្បាប់ដដែលគ្រប **គ្រប់ឯកសារដែលអះអាងចំនួននោះ** មិនត្រឹមឯកសារតែមួយ
// (ថ្នាក់ដដែលនឹងចំនួនជួរ 🩺 ៖ បញ្ជីត្រូវ update តែលេខសង្ខេបភ្លេច)។ វាស់បាន
// (2026-09-13) ៖ `tools/audit-tools/README.md` រាយ «ពិនិត្យ ៦» ខណៈឧបករណ៍មាន ៨
// ផ្នែក — ជុំមុនកែតែ README របស់ Windows ព្រោះអ្នកយាមមើលតែឯកសារនោះ។
const MONEY_CLAIM_DOCS = ['tools/money-check-windows/README-KH.md', 'tools/audit-tools/README.md', 'README.md'];
check(moneyRealSections >= 5, 'ជាន់អប្បបរមា ៖ `money-reality-check.js` មានផ្នែកយ៉ាងតិច ៥',
    'រាប់បាន ' + moneyRealSections);
MONEY_CLAIM_DOCS.forEach((rel) => {
    const text = fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '';
    // ⛔ លេខត្រូវឈរក្បែរ **ពាក្យដែលអះអាងវា** ➜ «ការត្រួតពិនិត្យ ៣៥ បើក Chromium»
    // (ការអះអាងផ្សេង ក្នុងឯកសារដដែល) មិនត្រូវអានខុសជាចំនួនផ្នែករបស់ CLI
    const claim = khmerToInt((text.match(/(?:ពិនិត្យ|ការវាស់លុយ) \*{0,2}([០-៩0-9]+) (?:៖|លើ)/) || [])[1]);
    check(claim !== null && claim === moneyRealSections,
        '⛔ `' + rel + '` ៖ ចំនួនការវាស់ត្រូវស្មើចំនួនផ្នែកពិតរបស់ឧបករណ៍',
        'ឯកសាររាយ ' + claim + ' ខណៈឧបករណ៍មាន ' + moneyRealSections + ' ផ្នែក');
});

// ⛔ ច្បាប់ «បញ្ជីត្រូវប្រៀបនឹងថតពិត» (ផ្នែក ១ សម្រាប់ README) អនុវត្តលើ
// **កាតាឡុក checker** ដែរ ៖ `tools/audit-tools/README.md` ជាកន្លែងតែមួយដែលប្រាប់ថា
// checker នីមួយៗវាស់អ្វី ➜ checker ដែលមិនចូលបញ្ជី គឺ **មើលមិនឃើញ** សម្រាប់
// ជុំក្រោយ ➜ វាអាចត្រូវសាងស្ទួន ឬត្រូវភ្លេចពេលច្បាប់ប្រែ។
// វាស់បាន ៖ `health-check-test.js` (អ្នកយាមនៃជួរ 🩺 ទាំង ៩) និង `emu/ns.js`
// (namespace តែមួយក្នុងមួយការរត់) **គ្មានឈ្មោះក្នុង README សោះ**។
const toolsReadme = fs.existsSync(path.join(ROOT, 'tools/audit-tools/README.md'))
    ? fs.readFileSync(path.join(ROOT, 'tools/audit-tools/README.md'), 'utf8') : '';
function listCheckerFiles(dir, rel, out) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
    entries.forEach((entry) => {
        if (entry.name === 'node_modules') return;
        // ⛔ ឯកសារស្រមោលរបស់ការពុល (`checker-coverage`) ជាសំណល់បណ្តោះអាសន្ន
        if (entry.name.indexOf('.tmp-poison-') === 0) return;
        const next = rel ? rel + '/' + entry.name : entry.name;
        if (entry.isDirectory()) listCheckerFiles(path.join(dir, entry.name), next, out);
        else if (entry.name.endsWith('.js')) out.push(next);
    });
    return out;
}
const checkerFiles = listCheckerFiles(path.join(ROOT, 'tools/audit-tools'), '', []);
// ⛔ ខ្លះសរសេរជាមួយអាគុយម៉ង់ (`trimws.js <files>`) ➜ ផ្គូផ្គងត្រឹម
// «backtick ភ្លាមមុនឈ្មោះ» មិនមែនតង្កៀបបិទ។
function catalogued(name) {
    const at = toolsReadme.indexOf('`' + name);
    if (at === -1) return false;
    const after = toolsReadme.charAt(at + name.length + 1);
    return after === '`' || after === ' ';
}
const uncatalogued = checkerFiles.filter((rel) =>
    !catalogued(rel) && !catalogued(rel.split('/').pop()));
// ⛔ លិបិក្រមនៅចុង `docs/HISTORY.md` ជាផ្លូវដែល session ក្រោយរកហេតុផលនៃ checker មួយ ➜ checker ណាដែលលេចក្នុង
// ឯកសារប្រវត្តិ (ឈ្មោះដេរីវេពីថតពិត) តែគ្មានជួរក្នុងលិបិក្រម = ការពន្យល់ដែលរកមិនឃើញ។
const histIndexAt = hist.indexOf('## 🔎 លិបិក្រម');
const histIndex = histIndexAt === -1 ? '' : hist.slice(histIndexAt);
const histBodies = (histIndexAt === -1 ? hist : hist.slice(0, histIndexAt)) + '\n' + histArchive;
const unindexed = checkerFiles.map((rel) => rel.replace(/\.js$/, '')).filter((name) =>
    new RegExp('(?<![\\w/-])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])').test(histBodies)
    && histIndex.indexOf('`' + name + '`') === -1);
check(histIndex.length > 2000 && unindexed.length === 0,
    '⛔ docs/HISTORY.md ៖ លិបិក្រមគ្រប checker ដែលលេចក្នុងឯកសារប្រវត្តិទាំង ២',
    histIndexAt === -1 ? 'រកលិបិក្រមមិនឃើញ' : 'ខ្វះក្នុងលិបិក្រម ៖ ' + unindexed.join(' · '));
// ⛔ DOCS-2 ៖ ជួរនីមួយៗត្រូវប្រាប់ **ផ្នែកដែលឈ្មោះលេចពិត** (ទិសទាំងពីរ ៖ ផ្នែកដែលបាត់ពីជួរ · ផ្នែកក្នុងជួរដែលឈ្មោះលែងលេច) ·
//    ជួរក៏គ្របអ្នកយាម vitest (`tools/audit-tools/zoew/tests/**/*.test.ts(x)`) ដែលឯកសារប្រវត្តិយោង។ បញ្ជី tests អានពី repo ពិត (`ZOE_REPO_ROOT` ៖ root វាស់គ្មាន `ZoeW/tests`)។
const KH_DIGITS = '០១២៣៤៥៦៧៨៩';
function historyParts(text) {
    const stop = text.indexOf('## 🔎 លិបិក្រម');
    const heads = [];
    const re = /^## [^\n]*?ផ្នែក ([០-៩])/gm;
    let m;
    while ((m = re.exec(text))) heads.push({ at: m.index, n: m[1] });
    const out = {};
    heads.forEach((h, i) => { out[h.n] = text.slice(h.at, i + 1 < heads.length ? heads[i + 1].at : (stop === -1 ? text.length : stop)); });
    return out;
}
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const testsRoot = [process.env.ZOE_REPO_ROOT, ROOT].filter(Boolean).find((d) => fs.existsSync(path.join(d, 'tools/audit-tools/zoew/tests')));
function listTestFiles(dir, rel, out) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
    entries.forEach((e) => {
        if (e.isDirectory()) listTestFiles(path.join(dir, e.name), rel + e.name + '/', out);
        else if (/\.test\.tsx?$/.test(e.name)) out.push(rel + e.name);
    });
    return out;
}
const vitestFiles = testsRoot ? listTestFiles(path.join(testsRoot, 'tools/audit-tools/zoew/tests'), '', []) : [];
const histPartsMap = historyParts(hist);
const archPartsMap = historyParts(histArchive);
const indexKeys = [];
checkerFiles.forEach((rel) => {
    const name = rel.replace(/\.js$/, '');
    indexKeys.push({ key: name, re: new RegExp('(?<![\\w/-])' + escRe(name) + '(?![\\w-])') });
});
vitestFiles.forEach((rel) => {
    const base = rel.replace(/\.test\.tsx?$/, '');
    indexKeys.push({ key: 'tools/audit-tools/zoew/tests/' + rel, re: new RegExp('(?<![\\w-])' + escRe(base) + '\\.test\\.tsx?(?![\\w-])') });
});
const partList = (map, re) => Object.keys(map).sort((x, y) => KH_DIGITS.indexOf(x) - KH_DIGITS.indexOf(y)).filter((n) => re.test(map[n]));
const fmtParts = (list) => list.length ? list.map((n) => 'ផ្នែក ' + n).join(' · ') : '—';
const expectedIndex = new Map();
indexKeys.forEach(({ key, re }) => {
    const h = partList(histPartsMap, re);
    const a = partList(archPartsMap, re);
    if (h.length || a.length) expectedIndex.set(key, '| `' + key + '` | ' + fmtParts(h) + ' | ' + fmtParts(a) + ' |');
});
const actualIndexRows = histIndex.split('\n').filter((l) => l.startsWith('| `'));
const actualIndex = new Map(actualIndexRows.map((l) => [l.split('`')[1], l.trim()]));
const indexWrong = [];
expectedIndex.forEach((row, key) => { if (actualIndex.get(key) !== row) indexWrong.push(key); });
actualIndex.forEach((row, key) => {
    if (expectedIndex.has(key)) return;
    if (!key.startsWith('tools/audit-tools/zoew/tests/') || testsRoot) indexWrong.push(key);
});
check(expectedIndex.size >= 150 && (!testsRoot || vitestFiles.length >= 50) && indexWrong.length === 0,
    '⛔ docs/HISTORY.md ៖ លិបិក្រមស្មើការលេចពិត (ផ្នែកក្នុងជួរនីមួយៗ · ទិសទាំងពីរ · checker + អ្នកយាម vitest)',
    'ជួរខុស/ខ្វះ/លើស ' + indexWrong.length + ' ៖ ' + indexWrong.slice(0, 12).join(' · ') + ' · រំពឹង ' + expectedIndex.size + ' ជួរ · vitest ' + vitestFiles.length);
check(checkerFiles.length >= 100, 'ជាន់អប្បបរមា ៖ រកឃើញ checker យ៉ាងតិច ១០០ ក្នុងថតពិត',
    'រកបាន ' + checkerFiles.length);
check(uncatalogued.length === 0,
    '⛔ `tools/audit-tools/README.md` ៖ រាល់ឯកសារ `.js` ក្នុង `tools/audit-tools/` ត្រូវមានឈ្មោះក្នុងកាតាឡុក',
    'គ្មានឈ្មោះក្នុង README ៖ ' + uncatalogued.join(' · '));

// ⛔ ទិសផ្ទុយទី ២ ៖ ឯកសារមិនត្រូវយោង helper ដែល **លែងមាន** — ការដកមុខងារចេញ
// (ឧ. អេក្រង់ដែលដកក្នុងជុំមុន) បន្សល់ឈ្មោះងាប់ក្នុងច្បាប់ ➜ ជុំក្រោយ `grep`
// រកមិនឃើញ រួចសន្មតថាកូដបាត់ ឬអាក្រក់ជាង ៖ សាងវាឡើងវិញ។
//
// ⛔ «មានពិត» ត្រូវវាស់ជា **និយមន័យ** មិនមែន **វត្តមានអក្សរ** ៖ checker ខ្លះ
// អះអាង *អវត្តមាន* នៃឈ្មោះមួយ (`SRC.indexOf('X') === -1`) ➜ ឈ្មោះនោះលេចជា
// string literal ➜ ការស្កេនអក្សរជឿថាវានៅរស់ ➜ probe **ងងឹតទាំងស្រុង**។
// ដូច្នេះយើងសួរថា «តើវាត្រូវ *ប្រកាស* ឬត្រូវ *ហៅជា method* នៅណាមួយទេ?»។
//
// ⚠️ **ព្រំដែនដែលមិនចាក់សោ (សរសេរជាប់ដោយចេតនា)** ៖ ការ *ប្តូរឈ្មោះ* helper
// ក្នុង `app.js` តែម្យ៉ាង **មិន** ធ្វើឲ្យ probe នេះក្រហមទេ ព្រោះ sandbox
// របស់ checker នៅហៅឈ្មោះចាស់ (`s.oldName(...)`) ➜ វានៅ «រស់»។ ករណីនោះជា
// កម្មសិទ្ធិរបស់ checker នោះខ្លួនឯង (វាស្រង់តាមឈ្មោះ ➜ វាធ្លាក់មុន)។
// អ្វីដែល probe នេះចាក់សោគឺ **ការដកចេញពិត** ៖ ឈ្មោះលែងត្រូវប្រកាស ឬហៅ
// នៅណាទាំងអស់ក្នុង repo ខណៈច្បាប់នៅយោងវា។
const SOURCE_DIRS = ['ZoeW', 'ZoeKeyGen', 'tools'];
function readSources(dir, out) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
    entries.forEach((entry) => {
        if (entry.name === 'node_modules' || entry.name === '.git') return;
        const next = path.join(dir, entry.name);
        if (entry.isDirectory()) readSources(next, out);
        else if (/\.(js|cjs|mjs|gs)$/.test(entry.name)) out.push(fs.readFileSync(next, 'utf8'));
    });
    return out;
}
const sourceText = SOURCE_DIRS.map((d) => path.join(ROOT, d))
    .reduce((acc, dir) => readSources(dir, acc), []).join('\n');
// ⛔ ច្បាប់ក៏យោង function របស់ **shell** ដែរ (ឧ. `runall_lane()` ក្នុង `tools/audit-tools/run-all.sh`) ➜ ស្កេន `.sh` ដាច់ដោយឡែក
// តែលើទម្រង់ប្រកាស bash (`ឈ្មោះ() {`) ប៉ុណ្ណោះ ➜ លំនាំ JS ខាងលើមិនធូរដោយសារអត្ថបទ shell។
function readShellSources(dir, out) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
    entries.forEach((entry) => {
        if (entry.name === 'node_modules' || entry.name === '.git') return;
        const next = path.join(dir, entry.name);
        if (entry.isDirectory()) readShellSources(next, out);
        else if (/\.sh$/.test(entry.name)) out.push(fs.readFileSync(next, 'utf8'));
    });
    return out;
}
const shellText = SOURCE_DIRS.map((d) => path.join(ROOT, d))
    .reduce((acc, dir) => readShellSources(dir, acc), []).join('\n');
// ⛔ ច្បាប់ក៏យោង function **SQL** របស់ Supabase ដែរ (ឧ. `zoe_merge()` · `zoe_json_object()` ដែលហៅតែក្នុង SQL) ➜ ស្កេន
// `supabase/migrations/*.sql` **តាមលំដាប់ migration** ៖ migration ជា append-only ➜ ឈ្មោះដែល migration ចាស់បង្កើត ហើយ
// migration ក្រោយ `drop function` នៅតែលេចជាអក្សរ ➜ «រស់» ត្រូវវាស់ពីស្ថានភាពចុងក្រោយ មិនមែនវត្តមានអក្សរ។ overload (ឈ្មោះដដែល
// អាគុយម៉ង់ផ្សេង) ៖ `drop function x(a, b)` សម្លាប់តែ arity នោះ · `drop function x` គ្មានវង់ក្រចក សម្លាប់ទាំងអស់។
function sqlTopLevelArity(args) {
    let depth = 0;
    let commas = 0;
    for (const ch of args) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 0) commas++;
    }
    return args.trim() ? commas + 1 : 0;
}
function sqlArgsAt(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i);
    }
    return '';
}
function sqlFunctionsAliveIn(sqlTexts) {
    const alive = new Map();
    const re = /\b(create(?:\s+or\s+replace)?|drop)\s+function\s+(?:if\s+exists\s+)?(?:"?[A-Za-z_][A-Za-z0-9_]*"?\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?\s*(\()?/gi;
    sqlTexts.forEach((text) => {
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(text))) {
            const name = m[2].toLowerCase();
            const set = alive.get(name) || new Set();
            const arity = m[3] ? sqlTopLevelArity(sqlArgsAt(text, m.index + m[0].length - 1)) : null;
            if (/^create/i.test(m[1])) set.add(arity);
            else if (arity === null) set.clear();
            else set.delete(arity);
            alive.set(name, set);
        }
    });
    return new Set([...alive].filter(([, set]) => set.size > 0).map(([name]) => name));
}
const sqlMigrationDir = path.join(ROOT, 'supabase', 'migrations');
const sqlMigrationTexts = (() => {
    try {
        return fs.readdirSync(sqlMigrationDir).filter((n) => /\.sql$/.test(n)).sort()
            .map((n) => fs.readFileSync(path.join(sqlMigrationDir, n), 'utf8'));
    } catch (_) { return []; }
})();
const sqlFunctionsAlive = sqlFunctionsAliveIn(sqlMigrationTexts);
function nameIsDefined(name) {
    return new RegExp('(?:function|const|let|var|class)\\s+' + name + '\\b').test(sourceText)
        || new RegExp('\\b' + name + '\\s*[:=]\\s*(?:async\\s*)?(?:function|\\()').test(sourceText)
        || new RegExp('\\.' + name + '\\s*\\(').test(sourceText)
        || new RegExp('^\\s*' + name + '\\s*\\(\\)\\s*\\{', 'm').test(shellText)
        || sqlFunctionsAlive.has(name.toLowerCase());
}
check(sqlMigrationTexts.length >= 10 && sqlFunctionsAlive.size >= 40,
    'ជាន់អប្បបរមា ៖ អាន migration Supabase តាមលំដាប់ ហើយរកឃើញ function SQL រស់ពិត',
    'migration ' + sqlMigrationTexts.length + ' · function រស់ ' + sqlFunctionsAlive.size);
(function sqlAliveProbe() {
    const probe = sqlFunctionsAliveIn([
        'create or replace function private.p_gone(a jsonb) returns int as $$ select 1 $$;\n'
        + 'create function public.p_over(a jsonb, b numeric(10,2)) returns int as $$ select 1 $$;\n'
        + 'create function public.p_over(a jsonb) returns int as $$ select 1 $$;\n'
        + 'create function private.p_back() returns int as $$ select 1 $$;',
        'drop function private.p_gone(jsonb);\ndrop function if exists public.p_over(jsonb, numeric(10,2));\n'
        + 'drop function private.p_back;',
        'create or replace function private.p_back() returns int as $$ select 2 $$;'
    ]);
    check(!probe.has('p_gone') && probe.has('p_over') && probe.has('p_back') && probe.size === 2,
        'probe SQL ទិសទាំង ២ ៖ drop ក្រោយ create ➜ ស្លាប់ · drop overload មួយ ➜ overload ផ្សេងនៅរស់ · បង្កើតឡើងវិញ ➜ រស់',
        [...probe].join(' · '));
})();
// ⛔ ស្កេន **រាល់ការហៅក្នុង backtick** មិនត្រឹម `x()` ទទេ ៖ ច្បាប់ភាគច្រើន
// សរសេរ helper ជាមួយអាគុយម៉ង់ (`emptyViewMessage(pathKeys, emptyText)`) ➜
// ការទាមទារវង់ក្រចកទទេ បន្សល់ **៤៣** ឈ្មោះក្រៅការយាម។
// ⚠️ អនុគមន៍ **CSS** មិនមែន helper ➜ លើកលែងដោយមានហេតុផលសរសេរជាប់។
const CSS_FUNCTIONS = new Set(['var', 'calc', 'translateX']);
const docFns = [...new Set((claudeText.match(/`([A-Za-z_][A-Za-z0-9_]*)\(/g) || [])
    .map((s) => s.replace(/[`(]/g, '')))].filter((n) => !CSS_FUNCTIONS.has(n));
const deadFns = docFns.filter((n) => !nameIsDefined(n));
check(sourceText.length > 200000, 'ជាន់អប្បបរមា ៖ អានកូដប្រភពរបស់ repo បានពិត',
    'អានបាន ' + sourceText.length + ' តួ');
check(docFns.length >= 150, 'ជាន់អប្បបរមា ៖ CLAUDE.md យោង helper យ៉ាងតិច ១៥០',
    'រកបាន ' + docFns.length);
check(deadFns.length === 0,
    '⛔ CLAUDE.md ៖ ឈ្មោះ helper ដែលឯកសារយោងជា `x()` ត្រូវ **ត្រូវបានប្រកាស** នៅណាមួយក្នុង repo',
    'លែងមានក្នុងកូដ ៖ ' + deadFns.join(' · ')
    + '\n        ➜ មុខងារត្រូវដកចេញ តែច្បាប់នៅយោងវា (ឬឈ្មោះត្រូវប្តូរ)');

// ════════════════════════════════════════════════════════════════════════
// ផ្នែក ៧ — ⛔ **ផ្ទៃដែល *ដកចេញរួច* មិនត្រូវនៅរស់ក្នុងឯកសារ**
// ════════════════════════════════════════════════════════════════════════
//
// ផ្នែក ៥–៦ ខាងលើវាស់ **ទិសមួយ** ៖ ផ្ទៃថ្មីក្នុងកូដ ត្រូវលេចក្នុងឯកសារ។
// ⛔ **ទិសផ្ទុយគ្មានអ្នកវាស់សោះ** ៖ ផ្ទៃដែលកូដ **ដកចេញ** នៅតែអង្គុយក្នុង
// ឯកសារ ➜ អ្នកប្រើដើរតាមសៀវភៅ រកប្រអប់ដែលមិនលេច ➜ សន្និដ្ឋានថា App ខូច។
// 🔴 វាស់បាន (2.36.6) ៖ លេខសាខា ZTO ផ្លាស់ទៅ **អត្តសញ្ញាណគណនី** ហើយប្រអប់
// បំពេញត្រូវលុបចេញពី `index.html` — តែ `guide.html` · `README.md` ២ និង
// `ZTO-SETUP-KH.md` នៅប្រាប់ថា «ចុចកុងតាក់ ➜ **បំពេញលេខសាខា** ➜ រក្សាទុក»
// ហើយ `CLAUDE.md` នៅរាយកូនសោ `zoew_zto_list_site_v1` ជា **ច្បាប់រស់** ➜
// ជំនាន់ក្រោយអានច្បាប់ដែលផ្ទុយនឹងកូដ។ `doc-scope-test` និង `user-guide-test`
// **បៃតងទាំង ២** លើ tree នោះ។

// ⛔ `license-verify.js` និង `error-reporting.js` ក៏ជាកូដ ship ដែរ ➜ កូនសោ
// ដែលរស់នៅទីនោះ (ឧ. record របស់ License) មិនត្រូវរាយជា «ងាប់»។
const SHIPPED_APP_TEXT = ['ZoeW/app.js', 'ZoeKeyGen/app.js', 'ZoeW/sw.js',
    'ZoeKeyGen/sw.js', 'ZoeW/index.html', 'ZoeKeyGen/index.html',
    'ZoeW/license-verify.js', 'ZoeW/error-reporting.js']
    .map((rel) => { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (_) { return ''; } })
    .join('\n');
// ⛔ ផ្នែក server របស់ Supabase (migration · Edge Function) ក៏ deploy ពិតដែរ ➜ ឈ្មោះ table/RPC ដែល CLAUDE.md យោង ត្រូវរស់នៅទីនោះ (ដេរីវេពីថតពិត)
const SUPABASE_SERVER_TEXT = (() => {
    const out = [];
    const walkDir = (dir) => {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        for (const e of entries) {
            const abs = path.join(dir, e.name);
            if (e.isDirectory()) walkDir(abs);
            else if (/\.(sql|ts)$/.test(e.name)) out.push(fs.readFileSync(abs, 'utf8'));
        }
    };
    walkDir(path.join(ROOT, 'supabase', 'migrations'));
    walkDir(path.join(ROOT, 'supabase', 'functions'));
    return out.join('\n');
})();

check(SHIPPED_APP_TEXT.length > 200000, 'ជាន់អប្បបរមា ៖ អានកូដ ship ទាំង ២ App បានពិត',
    'អានបាន ' + SHIPPED_APP_TEXT.length + ' តួ');

// ⛔ តំណក្នុងស្រុកដែល **បាក់** ជាអន្ទាក់ស្ងាត់ ៖ session ក្រោយចុចតាមវា ➜
// រកឯកសារមិនឃើញ ➜ ចំណាយពេលរក រួចសន្និដ្ឋានថាឯកសារនោះត្រូវលុប។
// ⛔ ការវាស់ត្រូវ **ដេរីវេពីថតពិត** មិនមែនបញ្ជីរឹង។
// ⛔ **គ្មានការលើកលែងសម្រាប់បណ្ណសារទៀតទេ** ៖ ប្រវត្តិរស់នៅ `docs/HISTORY.md` តែមួយ (បណ្ណសារចាស់ជាផ្នែក ៣ · ៤
//    របស់វា ហើយតំណដែលបាក់ក្នុងនោះត្រូវបម្លែងជាអត្ថបទពេលបញ្ចូល) ➜ ឯកសារ `*ARCHIVE*` ថ្មីក៏ត្រូវវាស់ដូចឯកសារដទៃ។
{
    const mdFiles = [];
    const walkMd = (dir) => {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        entries.forEach((e) => {
            if (e.name === '.git' || e.name === 'node_modules' || e.name === 'vendor') return;
            const full = path.join(dir, e.name);
            if (e.isDirectory()) return walkMd(full);
            if (e.name.endsWith('.md')) mdFiles.push(full);
        });
    };
    walkMd(ROOT);
    const living = mdFiles;
    let linkCount = 0;
    const broken = [];
    // App React ៖ tree វាស់ (`ZoeW/dist-audit/ZoeW`) មិនដឹក `src/` ➜ តំណទៅប្រភពវាស់តាមបញ្ជីឯកសារប្រភពពិត
    // (`audit-source-files.json` — build-audit ដើរថតប្រភពពិត) ⛔ មិនមែនការលើកលែងងងឹត ៖ ផ្លូវត្រូវមានក្នុងបញ្ជី
    let sourceFiles = null;
    try { sourceFiles = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'ZoeW', 'audit-source-files.json'), 'utf8'))); } catch (e) { sourceFiles = null; }
    const zoewDir = path.join(ROOT, 'ZoeW');
    const existsInSource = (abs) => {
        if (!sourceFiles) return false;
        const rel = path.relative(zoewDir, abs).split(path.sep).join('/');
        if (rel.startsWith('..')) return false;
        return sourceFiles.has(rel) || [...sourceFiles].some((f) => f.startsWith(rel.replace(/\/$/, '') + '/'));
    };
    living.forEach((f) => {
        let txt = '';
        try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { return; }
        const re = /\[[^\]]*\]\(([^)\s]+)\)/g;
        let m;
        while ((m = re.exec(txt))) {
            const target = m[1].split('#')[0].trim();
            if (!target || /^(https?:|mailto:)/.test(target)) continue;
            linkCount++;
            const abs = path.resolve(path.dirname(f), target);
            if (!fs.existsSync(abs) && !existsInSource(abs)) {
                broken.push(path.relative(ROOT, f) + ' ➜ ' + target);
            }
        }
    });
    check(living.length >= 8, 'ជាន់អប្បបរមា ៖ ឯកសារ `.md` រស់យ៉ាងតិច ៨ (ដេរីវេពីថតពិត)', living.length);
    check(linkCount >= 100, 'ជាន់អប្បបរមា ៖ តំណក្នុងស្រុកយ៉ាងតិច ១០០', linkCount);
    check(broken.length === 0, '⛔ ឯកសាររស់ ៖ តំណក្នុងស្រុកទាំងអស់ត្រូវចង្អុលទៅឯកសារដែលមានពិត',
        broken.slice(0, 8).join(' · '));

    // ⛔ ផ្លូវឯកសារក្នុង inline code (`src/….json` · `tools/….mjs`) ចាស់ស្ងាត់ដូចតំណបាក់ដែរ ៖ ការផ្លាស់ឯកសារទុកតារាង
    //    «ប្រភពការពិត» ចង្អុលទៅឯកសារដែលលែងមាន ហើយអ្នកយាមតំណ `[x](y)` មើលមិនឃើញ (A781)។ ប្រវត្តិលើកលែង ៖ វារៀបរាប់
    //    ឯកសារដែលបានដក។ ឯកសារផលិត (gitignore · build វាស់) លើកលែងតាមឈ្មោះច្បាស់។
    const PATH_ROOTS = /^(?:tools|ZoeW|ZoeKeyGen|supabase|docs|src|\.github|\.claude)\//;
    const GENERATED_PATHS = /^(?:ZoeW\/dist-audit\/|tools\/audit-tools\/emu\/real\.rules\.json$)/;
    const pathExists = (rel, docDir) => existsInSource(path.join(zoewDir, rel))
        || [ROOT, testsRoot].filter(Boolean).some((base) => [rel, path.join('ZoeW', rel), path.join('supabase', rel), path.join(docDir, rel)]
            .some((candidate) => fs.existsSync(path.join(base, candidate))));
    const ghostPaths = (text, docDir) => {
        const out = { seen: 0, ghosts: [] };
        for (const match of text.matchAll(/`([A-Za-z0-9_.@/-]+\.(?:tsx?|m?js|cjs|json|sql|md|ya?ml|sh|css|html|toml|gs|cmd|ps1|java|xml|gradle))`/g)) {
            const rel = match[1];
            if (!PATH_ROOTS.test(rel) || GENERATED_PATHS.test(rel)) continue;
            out.seen++;
            if (!pathExists(rel, docDir)) out.ghosts.push(rel);
        }
        return out;
    };
    let pathCount = 0;
    const goneFiles = [];
    living.forEach((f) => {
        const rel = path.relative(ROOT, f).split(path.sep).join('/');
        if (/^docs\/HISTORY/.test(rel)) return;
        const found = ghostPaths(fs.readFileSync(f, 'utf8'), path.dirname(rel));
        pathCount += found.seen;
        found.ghosts.forEach((ghost) => goneFiles.push(rel + ' ➜ ' + ghost));
    });
    if (testsRoot) {
        check(pathCount >= 150, 'ជាន់អប្បបរមា ៖ ផ្លូវឯកសារក្នុង inline code យ៉ាងតិច ១៥០', 'រកបាន ' + pathCount);
        check(goneFiles.length === 0, '⛔ ឯកសាររស់ ៖ ផ្លូវឯកសារក្នុង inline code ត្រូវចង្អុលទៅឯកសារដែលមានពិត (មិនរាប់ប្រវត្តិ)',
            [...new Set(goneFiles)].slice(0, 8).join(' · '));
        const probe = ghostPaths('`src/_zz-gone.json` · `src/main.tsx` · `tools/audit-tools/run-all.sh` · `.github/workflows/audit.yml` · `ZoeW/dist-audit/ZoeW/app.js`', 'docs/zoew');
        check(probe.seen === 4 && probe.ghosts.join() === 'src/_zz-gone.json', 'probe ទិសទាំង ២ ៖ ផ្លូវខ្មោចធ្លាក់ · ផ្លូវពិត ៣ ឆ្លង · ឯកសារផលិតមិនរាប់', JSON.stringify(probe));
        // ⛔ កូដ (comment · សារកំហុស) ដែលបញ្ជូនអ្នកអានទៅ `docs/….md` ដែលបានផ្លាស់ទី ក៏ជាផ្លូវខ្មោចដែរ (A781)។
        //    ថត `tests/` លើកលែង ៖ តេស្តបង្កើតឈ្មោះក្លែងដោយចេតនា។
        const DOC_IN_CODE = /(?<![A-Za-z0-9_./-])(?:\.\.\/)*(docs\/[A-Za-z0-9_/-]+\.md)/g;
        const ghostDocs = (text) => [...text.matchAll(DOC_IN_CODE)].map((match) => match[1]).filter((rel) => !fs.existsSync(path.join(testsRoot, rel)));
        const codeGhosts = [];
        let codeDocs = 0;
        const walkCode = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
            if (['node_modules', 'vendor', 'tests', 'dist-audit', 'test-results'].includes(entry.name)) return;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) return walkCode(full);
            if (!/\.(?:tsx?|m?js|cjs|sh|css|gs|cmd|ps1)$/.test(entry.name)) return;
            const text = fs.readFileSync(full, 'utf8');
            codeDocs += (text.match(DOC_IN_CODE) || []).length;
            ghostDocs(text).forEach((rel) => codeGhosts.push(path.relative(testsRoot, full) + ' ➜ ' + rel));
        });
        ['ZoeW/src', 'ZoeW/netlify', 'ZoeKeyGen', 'supabase', 'tools'].forEach((dir) => walkCode(path.join(testsRoot, dir)));
        check(codeDocs >= 40, 'ជាន់អប្បបរមា ៖ កូដយោង `docs/….md` យ៉ាងតិច ៤០', 'រកបាន ' + codeDocs);
        check(codeGhosts.length === 0, '⛔ កូដ ៖ រាល់ `docs/….md` ដែលយោង ត្រូវជាឯកសារដែលមានពិត', [...new Set(codeGhosts)].slice(0, 8).join(' · '));
        const gone = 'docs/' + 'zz-gone.md';
        check(ghostDocs('មើល `' + gone + '` · `docs/HISTORY.md` · ../docs/zoew/DEVELOPMENT.md').join() === gone, 'probe ទិសទាំង ២ ៖ `docs/….md` ខ្មោចក្នុងកូដធ្លាក់ · ឯកសារពិត ២ ឆ្លង');
    }
}

// ⛔ កូនសោ storage ជា **ស្នាមភ្ជាប់ដែលដេរីវេបាន** ៖ ឈ្មោះមានទម្រង់ច្បាស់
// ហើយវារស់នៅកូដ ship ពិត ➜ ការប្រៀបមិនមានសំឡេងរំខាន (វាស់បាន ៖ ២៤ កូនសោ
// ក្នុង CLAUDE.md ➜ ១ ដែលងាប់ ➜ ០ false positive)។
const docKeys = [...new Set((claudeText.match(/zoe[a-z]*_[a-z0-9_]{3,}/g) || []))];
const deadKeys = docKeys.filter((k) => SHIPPED_APP_TEXT.indexOf(k) === -1 && SUPABASE_SERVER_TEXT.indexOf(k) === -1);
check(docKeys.length >= 15, 'ជាន់អប្បបរមា ៖ CLAUDE.md យោងកូនសោ storage យ៉ាងតិច ១៥',
    'រកបាន ' + docKeys.length);
check(deadKeys.length === 0,
    '⛔ CLAUDE.md ៖ កូនសោ storage ដែលឯកសារយោង ត្រូវ **នៅមានក្នុងកូដ ship**',
    'លែងមានក្នុងកូដ ៖ ' + deadKeys.join(' · ')
    + '\n        ➜ ផ្ទៃត្រូវដកចេញ តែច្បាប់នៅរៀបរាប់វាជាផ្ទៃរស់');

// ⛔ ច្រកទ្វារ **ដេរីវេ** ៖ ដរាបណា `index.html` គ្មានវាលបំពេញលេខសាខា
// ឯកសារណាក៏មិនត្រូវប្រាប់អ្នកប្រើឲ្យបំពេញវាក្នុង App ដែរ។ បើថ្ងៃណាវាល
// នោះត្រឡប់មកវិញ ការពិនិត្យនេះ **ធូរដោយខ្លួនឯង** (ទិសផ្ទុយ)។
const zoewHtml = (() => {
    try { return fs.readFileSync(path.join(ROOT, 'ZoeW/index.html'), 'utf8'); } catch (_) { return ''; }
})();
const siteInputExists = /ztoListSite/i.test(zoewHtml);
// ⛔ បញ្ជីត្រូវ **ដេរីវេពីថតពិត** មិនមែនបញ្ជីរឹង (បញ្ជីរឹង = កាលបរិច្ឆេទ
// ផុតកំណត់ ➜ ឯកសារថ្មីដែលរៀបរាប់ផ្ទៃដដែល រអិលកាត់ស្ងាត់ៗ)។ `CLAUDE.md`
// និងសៀវភៅណែនាំក្នុង App ចូលរួមដែរ ព្រោះទាំង ២ ណែនាំអ្នកអាន។
const SITE_DOC_FILES = listAllDocs(ROOT, '', [])
    .concat(['CLAUDE.md', 'AGENTS.md', 'ZoeW/guide.html', 'ZoeKeyGen/guide.html'], ruleFiles.map((file) => '.claude/rules/' + file.name))
    .filter((rel) => fs.existsSync(path.join(ROOT, rel)));
// «បំពេញលេខសាខា…» · «លេខសាខា…បំពេញក្នុង App» · «លេខសាខា…រស់ក្នុងឧបករណ៍»
const SITE_MANUAL_RE = /(បំពេញ[^។\n]{0,40}លេខសាខា|លេខសាខា[^។\n]{0,40}(?:បំពេញក្នុង App|បំពេញក្នុង|រស់ក្នុងឧបករណ៍|រស់ក្នុង ZoeW))/;
// ⛔ ការបដិសេធជាប្រយោគត្រឹមត្រូវ («**គ្មាន**ផ្ទៃបំពេញលេខសាខា…») មិនមែន
// ការណែនាំទេ ➜ បើមិនលើកលែង អ្នកយាមនឹងហាមការសរសេរការពិត។
const SITE_NEGATION_RE = /(គ្មាន|លែង|មិនមែន|មិនមាន)/;
const siteOffenders = siteInputExists ? [] : SITE_DOC_FILES.filter((rel) => {
    let txt = '';
    try { txt = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (_) { return false; }
    const re = new RegExp(SITE_MANUAL_RE.source, 'g');
    let m;
    while ((m = re.exec(txt)) !== null) {
        if (!SITE_NEGATION_RE.test(txt.slice(Math.max(0, m.index - 28), m.index))) return true;
    }
    return false;
});
check(SITE_DOC_FILES.length >= 8, 'ជាន់អប្បបរមា ៖ ដេរីវេបញ្ជីឯកសារពីថតពិតបានយ៉ាងតិច ៨',
    SITE_DOC_FILES.length + ' ៖ ' + SITE_DOC_FILES.join(' · '));
check(siteOffenders.length === 0,
    '⛔ វាលបំពេញលេខសាខាដកចេញពី JSX (`ZoeW/src/app`) ➜ គ្មានឯកសារណាត្រូវប្រាប់ឲ្យបំពេញវាក្នុង App',
    'ឯកសារដែលនៅរៀបរាប់ ៖ ' + siteOffenders.join(' · ')
    + '\n        ➜ លេខសាខាមកពី email របស់គណនី (`@zoew<លេខ>.com`) មិនមែនពីឧបករណ៍');

// ⛔ **កាតាឡុក `emu/*` ៖ បញ្ជីក្នុងឯកសារ ត្រូវប្រៀបនឹង `run-all.sh` ពិត។**
// Runbook ពន្យល់ថា «គ្មាន emulator ➜ checker ណាខ្លះធ្លាក់ចុះ» ដោយ **រាយ
// ឈ្មោះ** ។ បញ្ជីរឹងបែបនោះជា **កាលបរិច្ឆេទផុតកំណត់** ៖ checker `emu/*`
// ថ្មីនៅជុំក្រោយមិនលេចក្នុងបញ្ជី ➜ session ដែលរត់ដោយគ្មាន emulator ឃើញ
// ការធ្លាក់ចុះច្រើនជាងឯកសារ ➜ សន្និដ្ឋានខុសថាមានការធ្លាក់ពិត ហើយចំណាយ
// ជុំមួយទៅរកកំហុសដែលមិនមាន។ វាស់បាន (2.37.3) ៖ ឯកសាររាយ **៤** ខណៈ
// `run-all.sh` រត់ **៥** — `emu/license-seat-rules` (2.37.0) គ្មានឈ្មោះសោះ។
function emuRunnerTargets(runAll) {
    const targets = new Map();
    for (const line of runAll.split('\n')) {
        const match = /^run "(emu\/[a-z0-9-]+)"\s+node\s+(tools\/audit-tools\/emu\/[a-zA-Z0-9_-]+\.js)(?:\s|$)/.exec(line.trim());
        if (match) {
            const files = targets.get(match[1]) || [];
            files.push(match[2]);
            targets.set(match[1], files);
        }
    }
    return targets;
}
(function () {
    let runAll = '';
    try { runAll = fs.readFileSync(path.join(ROOT, 'tools/audit-tools', 'run-all.sh'), 'utf8'); } catch (_) { runAll = ''; }
    const labels = [];
    const re = /run "(emu\/[a-z0-9-]+)"/g;
    let m;
    while ((m = re.exec(runAll)) !== null) if (labels.indexOf(m[1]) === -1) labels.push(m[1]);
    check(labels.length >= 4, 'ជាន់អប្បបរមា ៖ ដេរីវេ checker `emu/*` ពី `run-all.sh` បានយ៉ាងតិច ៤',
        'ឃើញ ' + labels.length + ' ៖ ' + labels.join(' · '));
    // ⛔ វិសាលភាពត្រូវជា **កថាខណ្ឌនៃការធ្លាក់ចុះ** មិនមែនឯកសារទាំងមូល ៖
    // ឈ្មោះដដែលលេចក្នុងតារាងស្នូល (`emu/license-seat-rules-test.js`) ធ្វើឲ្យ
    // ការស្វែងរកទូទាំងឯកសារ **ពិតដោយចៃដន្យ** ➜ អ្នកយាមងងឹតទាំងស្រុង។
    const degradeAt = claudeText.indexOf('No RTDB emulator');
    check(degradeAt !== -1, 'ជាន់អប្បបរមា ៖ រកកថាខណ្ឌ «No RTDB emulator» ក្នុង CLAUDE.md បាន',
        'រកមិនឃើញ');
    const degradeBlock = degradeAt === -1 ? '' : claudeText.slice(degradeAt, degradeAt + 1400);
    const missing = labels.filter((label) => degradeBlock.indexOf(label) === -1);
    check(missing.length === 0,
        '⛔ CLAUDE.md ៖ រាល់ checker `emu/*` ដែល `run-all.sh` រត់ ត្រូវមានឈ្មោះក្នុងកថាខណ្ឌធ្លាក់ចុះ',
        'គ្មានឈ្មោះ ៖ ' + missing.join(' · '));
    // ⛔ ទិសផ្ទុយ ៖ ឯកសារមិនត្រូវរាយ checker `emu/*` ដែល **លែងមាន**
    const runnerTargets = emuRunnerTargets(runAll);
    const ghosts = (claudeText.match(/`emu\/[a-z0-9-]+/g) || [])
        .map((raw) => raw.replace(/^`/, ''))
        .filter((name, i, all) => all.indexOf(name) === i)
        .filter((name) => name !== 'emu/ns')
        .filter((name) => {
            const declared = runnerTargets.get(name);
            if (declared) return declared.some(file => !fs.existsSync(path.join(ROOT, file)));
            const base = name.slice(4);
            return !fs.existsSync(path.join(ROOT, 'tools/audit-tools', 'emu', base + '.js'))
                && !fs.existsSync(path.join(ROOT, 'tools/audit-tools', 'emu', base + '-test.js'))
                && !fs.existsSync(path.join(ROOT, 'tools/audit-tools', 'emu', base + '-emu-test.js'));
        });
    check(ghosts.length === 0,
        '⛔ ទិសផ្ទុយ ៖ CLAUDE.md មិនត្រូវរាយ checker `emu/*` ដែលលែងមានក្នុងថត',
        'ឈ្មោះខ្មោច ៖ ' + ghosts.join(' · '));
})();

// ⛔ ឈ្មោះអ្នកយាមក្នុង CLAUDE.md ត្រូវជាឯកសារពិត (មិនត្រឹម `emu/*`) ៖ ច្បាប់មួយដែលយោងអ្នកយាមខ្មោច
// = ច្បាប់គ្មានអ្នកយាម ➜ session ក្រោយជឿថាវាត្រូវបានវាស់។ វាស់បាន ៖ «Hang ≠ fail» យោង
// `money-multidevice-harness` ដែលគ្មានក្នុង repo (harness ពិត ៖ `money-cookie-blob.js` ក្នុង
// `emu/money-multidevice-emu-test` · `supabase-money-multishop-test` · vitest ២)។
// ឈ្មោះដេរីវេពីទម្រង់ (`<x>-test` · `-check` · `-harness` … និង `*.test.ts(x)`) ➜ ផ្ទៀងនឹង audit-tools ·
// ZoeW/scripts · zto-import · ZoeW/tests (tree វាស់ ៖ បញ្ជីប្រភពពិត `audit-source-files.json`)។
(function () {
    let sourceList = [];
    try { sourceList = JSON.parse(fs.readFileSync(path.join(ROOT, 'ZoeW', 'audit-source-files.json'), 'utf8')); } catch (_) { sourceList = []; }
    const inZoeW = (rel) => sourceList.indexOf(rel) !== -1 || fs.existsSync(path.join(ROOT, 'ZoeW', rel))
        || (testsRoot ? fs.existsSync(path.join(testsRoot, 'ZoeW', rel)) : false);
    const inAudit = (rel) => fs.existsSync(path.join(ROOT, 'tools/audit-tools', rel))
        || (testsRoot ? fs.existsSync(path.join(testsRoot, 'tools/audit-tools', rel)) : false);
    const GUARD_NAME = /^(?:emu\/)?[a-z0-9][a-z0-9-]*-(?:test|check|harness|guard|hygiene|fuzz|flow|parity|integrity|pressure|latency|surface|fns|coverage|truthfulness)(?:\.m?js)?$/;
    const guardExists = (name) => {
        const base = name.replace(/\.m?js$/, '');
        const tries = [base + '.js', base + '-test.js', 'emu/' + base + '.js', 'emu/' + base + '-test.js', 'emu/' + base + '-emu-test.js'];
        if (tries.some((t) => fs.existsSync(path.join(ROOT, 'tools/audit-tools', t)))) return true;
        if (fs.existsSync(path.join(ROOT, 'tools/zto-import', base + '.js'))) return true;
        return inAudit('zoew/scripts/' + base + '.mjs') || inAudit('zoew/tests/' + base + '.test.ts')
            || inAudit('zoew/tests/' + base + '.test.tsx') || inAudit('tools/zto-import/' + base + '.js')
            || inZoeW('scripts/' + base + '.mjs');
    };
    const testExists = (raw) => {
        const rel = raw.replace(/^(?:tools\/audit-tools\/zoew\/|ZoeW\/)?tests\//, '');
        return inAudit('zoew/tests/' + rel);
    };
    const ghostsIn = (text) => {
        const out = [];
        const re = /`([^`\s]+)`/g;
        let m;
        while ((m = re.exec(text))) {
            const tok = m[1];
            if (/\.test\.tsx?$/.test(tok)) {
                if (sourceList.length || testsRoot) { if (!testExists(tok)) out.push(tok); }
            } else if (GUARD_NAME.test(tok) && !guardExists(tok)) out.push(tok);
        }
        return [...new Set(out)];
    };
    const ghosts = ghostsIn(claudeText);
    const seen = (claudeText.match(/`(?:emu\/)?[a-z0-9-]+-(?:test|check)`/g) || []).length;
    check(seen >= 100, 'ជាន់អប្បបរមា ៖ CLAUDE.md យោងឈ្មោះអ្នកយាមយ៉ាងតិច ១០០', 'រកបាន ' + seen);
    check(ghosts.length === 0,
        '⛔ CLAUDE.md ៖ រាល់ឈ្មោះអ្នកយាម (`<x>-test` · `-check` · `-harness` … · `*.test.ts(x)`) ត្រូវមានឯកសារពិត',
        'ឈ្មោះខ្មោច ៖ ' + ghosts.join(' · '));
    const probe = ghostsIn('`doc-scope-test` · `shared-fns` · `zz-ghost-harness` · `tests/zz-ghost-x.test.ts` · `tools/audit-tools/zoew/tests/zz-ghost-new.test.ts`');
    check(probe.indexOf('zz-ghost-harness') !== -1 && probe.indexOf('doc-scope-test') === -1 && probe.indexOf('shared-fns') === -1
        && ((!sourceList.length && !testsRoot) || (probe.indexOf('tests/zz-ghost-x.test.ts') !== -1 && probe.indexOf('tools/audit-tools/zoew/tests/zz-ghost-new.test.ts') !== -1)),
        'probe ទិសទាំង ២ ៖ ឈ្មោះខ្មោចធ្លាក់ · ឈ្មោះពិតឆ្លង', probe.join(' · '));
})();

// ── អក្សរថៃ ធៀបនឹងអក្សរខ្មែរ ──────────────────────────────────────────────────────────
// ⛔ ច្បាប់ ៧ ៖ រាល់ការសរសេរជាភាសាខ្មែរ។ អក្សរថៃ (U+0E00–U+0E7F) មើលទៅស្រដៀងខ្មែរ ➜ ពាក្យថៃដែលលាយចូល (ឧ. ពាក្យថៃដែលមានន័យ
// ថា «ជុំ» សរសេរជំនួស «ជុំ») រអិលកាត់ភ្នែក។ វាស់បាន (2026-09-26) ៖ ម្ចាស់គម្រោងចាប់បានក្នុងការសន្ទនា មិនមែនឧបករណ៍ ➜ ឥឡូវស្កេន
// គ្រប់ឯកសារអត្ថបទ (ដេរីវេពីថតពិត) រួមទាំងប្រភព ZoeW React ដែល root វាស់មិនផ្ទុក (ដេរីវេពីទីតាំង root វាស់ ដូច `comments.js`)។
// ⛔ កុំសរសេរឧទាហរណ៍ជាអក្សរថៃ សូម្បីក្នុង comment នេះ ៖ probe សាងពី code point។
(function () {
    const THAI = /[\u0E00-\u0E7F]/;
    const probeThai = String.fromCharCode(0x0E23, 0x0E2D, 0x0E1A);
    const probeKhmer = String.fromCharCode(0x1787, 0x17BB, 0x17C6);
    check(THAI.test(probeThai) && !THAI.test(probeKhmer),
        'probe ៖ ការស្កេនចាប់អក្សរថៃ ហើយមិនចាប់អក្សរខ្មែរ (ទិសផ្ទុយ)', JSON.stringify({ thai: THAI.test(probeThai), khmer: THAI.test(probeKhmer) }));
    const TEXT_EXT = /\.(md|js|mjs|cjs|ts|tsx|mts|css|html|json|sh|cmd|bat|ps1|gs|ya?ml|txt|toml|xml|gradle|java|properties)$/i;
    const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', 'dist', 'dist-audit', 'build', '.gradle', 'assets']);
    const hits = [];
    let scanned = 0;
    const walk = (dir, rel) => {
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
        entries.forEach((entry) => {
            const next = rel ? rel + '/' + entry.name : entry.name;
            if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name) && !/^\.tmp-/.test(entry.name)) walk(path.join(dir, entry.name), next); return; }
            if (!entry.isFile() || !TEXT_EXT.test(entry.name) || /\.min\.js$/.test(entry.name)) return;
            let text = '';
            try { text = fs.readFileSync(path.join(dir, entry.name), 'utf8'); } catch (_) { return; }
            scanned++;
            if (!THAI.test(text)) return;
            text.split('\n').forEach((line, i) => {
                if (THAI.test(line)) hits.push(next + ':' + (i + 1) + '  ' + line.trim().slice(0, 80));
            });
        });
    };
    walk(ROOT, '');
    const root = path.resolve(ROOT);
    const suffix = path.join('ZoeW', 'dist-audit', 'measure-root');
    const measureTree = fs.existsSync(path.join(root, 'ZoeW', 'audit-source-files.json'));
    let reactSource = '';
    if (root.endsWith(path.sep + suffix)) {
        const candidate = path.join(root.slice(0, -suffix.length), 'ZoeW');
        if (fs.existsSync(path.join(candidate, 'src', 'main.tsx'))) reactSource = candidate;
    }
    if (reactSource) walk(reactSource, 'ZoeW(ប្រភព)');
    check(!measureTree || !!reactSource, 'root វាស់ ៖ រកប្រភព ZoeW React ឃើញ (អក្សរថៃក្នុង `src/**` វាស់បាន)',
        'root វាស់ ' + root + ' តែរក `ZoeW/src/main.tsx` មិនឃើញ');
    check(scanned >= 300, 'ជាន់អប្បបរមា ៖ ស្កេនឯកសារអត្ថបទយ៉ាងតិច ៣០០ រកអក្សរថៃ', 'ស្កេនបាន ' + scanned);
    check(hits.length === 0, '⛔ គ្មានអក្សរថៃ (U+0E00–U+0E7F) ក្នុងឯកសារ repo — ច្បាប់ ៧ ៖ សរសេរជាភាសាខ្មែរ',
        'រកឃើញ ' + hits.length + ' ជួរ ៖\n        ' + hits.slice(0, 10).join('\n        '));
})();

// ── លេខក្នុងជួរតែមួយ ៖ ខ្មែរ ឬឡាតាំង មិនលាយ ───────────────────────────────────────────────
// ⛔ ជួរ «ក–ខ» ដែលក្បាលជាលេខខ្មែរ ហើយចុងជាថេរ JS (បង្ហាញជាលេខឡាតាំង) ➜ អ្នកប្រើឃើញ «(១–3650)»។ វាស់បាន ៖ ម្ចាស់គម្រោងចាប់បាន
// លើប្រអប់ «ពន្យារហាង» របស់ ZoeKeyGen (រូបថត) មិនមែនឧបករណ៍។ ការស្កេន ៖ literal ដែលបញ្ចប់ដោយ «លេខខ្មែរ–» រួចភ្ជាប់ `+`/`${` (តម្លៃ
// ឡាតាំង) · ទិសផ្ទុយ «–លេខខ្មែរ» នៅក្រោយ `+` · និងជួរលាយក្នុងអក្សរតែមួយ។ App ទាំង ២ (កូដ ship · HTML · សៀវភៅ)។
(function () {
    const KH = '[\u17E0-\u17E9]';
    const MIXED = new RegExp(KH + '[\u2013-](?:[\'"`]\\s*\\+|\\$\\{|[0-9])|(?:\\+\\s*[\'"`]|\\})[\u2013-]' + KH + '|[0-9][\u2013-]' + KH);
    const bad = "alert('ថ្ងៃ \u17E1\u2013' + MAX)";
    const good = "alert('ថ្ងៃ 1\u2013' + MAX + ' · \u17E1\u2013\u17E5')";
    check(MIXED.test(bad) && MIXED.test('(\u17E1\u2013${MAX})') && MIXED.test('1\u2013\u17E5') && !MIXED.test(good),
        'probe ៖ ការស្កេនចាប់ជួរលេខលាយ ហើយមិនចាប់ជួរខ្មែរសុទ្ធ/ឡាតាំងសុទ្ធ (ទិសផ្ទុយ)');
    const files = ['ZoeKeyGen/app.js', 'ZoeKeyGen/index.html', 'ZoeW/app.js', 'ZoeW/index.html', 'ZoeW/guide.html', 'ZoeW/public/guide.html']
        .filter((f) => fs.existsSync(path.join(ROOT, f)));
    const hits = [];
    files.forEach((f) => {
        fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
            if (MIXED.test(line)) hits.push(f + ':' + (i + 1) + '  ' + line.trim().slice(0, 100));
        });
    });
    check(files.includes('ZoeKeyGen/app.js') && files.includes('ZoeW/app.js'), 'ជាន់អប្បបរមា ៖ ស្កេនកូដ ship របស់ App ទាំង ២ រកជួរលេខលាយ', files.join(' · '));
    check(hits.length === 0, '⛔ ជួរលេខ «ក–ខ» មិនលាយលេខខ្មែរ និងឡាតាំង (ឧ. «(១–3650)») — App ទាំង ២',
        'រកឃើញ ' + hits.length + ' ៖\n        ' + hits.slice(0, 10).join('\n        '));
})();

// ── អក្ខរាវិរុទ្ធខ្មែរក្នុងអត្ថបទ App ──────────────────────────────────────────────────────────
// ⛔ ពាក្យខ្វះសញ្ញា ឬសរសេរតាមសំឡេង («ដាចការ» គ្មាន «់») មិនធ្វើឲ្យកូដខូច ហើយគ្មានតេស្តណាអានវា ➜ អ្នកប្រើឃើញជារៀងរាល់ដងដែល Server ដាច់។
// បញ្ជីខាងក្រោមមានតែទម្រង់ដែលគ្មានន័យផ្សេង (lookbehind `(?<!្)` ៖ «ភ្លឺ» មាន «លឺ» ជាជើងអក្សរ) ⛔ មិនបន្ថែមពាក្យដែលវចនានុក្រមទទួលទាំង ២ ទម្រង់។
(function () {
    const WRONG = [
        ['\u178A\u17B6\u1785(?!\u17CB)', 'ដាច់'], ['(?<!\u17D2)\u179B\u17BA', 'ឮ'], ['\u179F(?:\u1798\u17D2\u179B|\u17C6\u179B)\u17C1\u1784', 'សំឡេង'],
        ['\u178F\u17D2\u179A\u179B\u1794\u17CB', 'ត្រឡប់'], ['\u17A2\u17C4\u1799', 'ឲ្យ'], ['\u179F\u17C6\u179A\u17B6\u1794\u17CB', 'សម្រាប់'],
        ['\u1785\u17C6\u179B\u1784', 'ចម្លង'], ['\u178F\u17C6\u179B\u17C3', 'តម្លៃ'], ['\u1796\u178F\u17CC\u1798\u17B6\u1793', 'ព័ត៌មាន'],
        ['\u1796\u17B7\u1793\u17B7\u178F(?!\u17D2\u1799)', 'ពិនិត្យ'], ['\u1780\u1789\u17D2\u1785\u1794(?!\u17CB)', 'កញ្ចប់'], ['\u1785\u17B6\u179F(?!\u17CB)', 'ចាស់']
    ].map(([wrong, right]) => [new RegExp(wrong), right]);
    const misspelled = (text) => WRONG.filter(([re]) => re.test(text)).map(([re, right]) => text.match(re)[0] + ' ➜ ' + right);
    check(misspelled('\u178A\u17B6\u1785\u1780\u17B6\u179A').length === 1 && misspelled('ដាច់ការ · ភ្លឺ · ឮសំឡេង · ត្រឡប់ · ពិនិត្យ · កញ្ចប់ចាស់').length === 0,
        'probe ៖ ការស្កេនចាប់ពាក្យខ្វះសញ្ញា ហើយមិនចាប់ពាក្យត្រឹមត្រូវ (ទិសផ្ទុយ)', JSON.stringify(misspelled('ដាច់ការ · ភ្លឺ · ឮសំឡេង · ត្រឡប់ · ពិនិត្យ · កញ្ចប់ចាស់')));
    const files = ['ZoeKeyGen/app.js', 'ZoeKeyGen/index.html', 'ZoeW/app.js', 'ZoeW/index.html', 'ZoeW/guide.html', 'ZoeW/public/guide.html', 'ZoeW/announcements.json', 'ZoeW/public/announcements.json']
        .filter((f) => fs.existsSync(path.join(ROOT, f)));
    const hits = [];
    files.forEach((f) => {
        fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
            misspelled(line).forEach((hit) => hits.push(f + ':' + (i + 1) + '  ' + hit));
        });
    });
    check(files.includes('ZoeKeyGen/app.js') && files.includes('ZoeW/app.js') && files.some((f) => /guide\.html$/.test(f)), 'ជាន់អប្បបរមា ៖ ស្កេនអត្ថបទ App ទាំង ២ និងសៀវភៅណែនាំ រកពាក្យសរសេរខុស', files.join(' · '));
    check(hits.length === 0, '⛔ អត្ថបទ App គ្មានពាក្យខ្មែរសរសេរខុស — App ទាំង ២ និងសៀវភៅណែនាំ', 'រកឃើញ ' + hits.length + ' ៖\n        ' + hits.slice(0, 10).join('\n        '));
})();

// ════════════════════════════════════════════════════════════════════════
// ⛔ អត្ថបទក្នុង App មិននិយាយពីអ្វីដែល «លែងមាន» ឬ «ធ្លាប់ដក» (ច្បាប់ ៧ · សំណើម្ចាស់គម្រោង ៖ «ក្នុង App ទាំងអស់កុំ mention អ្វីដែលលែងមាន
//    អ្វីដែលធ្លាប់ដក») ➜ សរសេរតែ «វាដើរបែបនេះ» (បច្ចុប្បន្នកាល)។ វាស់បាន ៖ កំណត់ចំណាំកំណែក្នុង 🔔 រាយ «លែងបាំងរបា…ទៀតហើយ» ·
//    «(មុននេះបៃតងជាប់…)» · «ដូចមុន» ហើយសៀវភៅរាយ «ប៊ូតុងដកដោយដៃ…លែងមានទៀតហើយ» ខណៈច្បាប់ ៧ ជា 📝 (គ្មានអ្នកយាម)។
//    ⛔ ជាន់ ២ ៖ អត្ថបទឋិតិវន្ត (សៀវភៅ · HTML · កំណត់ចំណាំកំណែ) ហាមពាក្យ «អតីតកាល» ទាំងអស់; សារក្នុងកូដ (toast/alert) ហាមតែការប្រៀប
//    ធៀបនឹងកំណែ/ប្រព័ន្ធមុន — «កញ្ចប់នេះលែងមានក្នុងប្រព័ន្ធទៀតហើយ» ជា **ស្ថានភាពទិន្នន័យពេលនោះ** (ឧបករណ៍ផ្សេងលុប) មិនមែនមុខងារដែលដក។
// ════════════════════════════════════════════════════════════════════════
(function inAppTextTense() {
    // ⛔ «លែង» នៅក្នុង «កន្លែង» (ន្ + លែង) ➜ lookbehind `(?<!្)` · «លែងដៃ» (ទាញ PTR) ជាពាក្យធម្មតា ➜ មិននៅក្នុងបញ្ជី
    const STATIC_RE = /មុននេះ|ដូចមុន|ជាងមុន|ពីមុន|កំណែមុន|កំណែចាស់|ប្រព័ន្ធចាស់|ទៀតហើយ|ឈប់ប្រើ|ដកចេញរួច|(?<!្)លែង(?:មាន|ប្រើ|រត់|លិច|ជាប់|ស៊ី|វាស់|បាំង)/;
    // ⛔ សារក្នុងកូដ ៖ «ពីមុន» · «ដូចមុនវិញ» · «លែងប្រើបាន» ពិពណ៌នា **ព្រឹត្តិការណ៍ ឬផលវិបាកពេលនោះ** (ការសម្អាតដែលត្រូវរំខានពីមុន ·
    //    ការចងក្រយៅដៃចាស់ក្រោយប្តូរក្រយៅដៃ · ឧបករណ៍លើសពិដាន) ➜ ហាមតែការប្រៀបនឹងកំណែ/ប្រព័ន្ធមុន
    const CODE_RE = /មុននេះ|កំណែមុន|កំណែចាស់|ប្រព័ន្ធចាស់|ដកចេញរួច/;
    // ⛔ កំណត់ចំណាំកំណែ (🔔) ពិពណ៌នាឥរិយាបថ មិនមែនរបាយការណ៍ការកែ ៖ «កែការស៊ីង… និងពង្រឹង…» (A263 DOC-4) ជាការប្រៀបធៀបនឹងកំណែមុន
    //    ➜ ហាមតែពាក្យ «កែការ/កែបញ្ហា/កែកំហុស/កែលម្អ/ពង្រឹង/ជួសជុល» ក្នុង announcements · «កែតម្លៃ» · «កែលេខ» (សកម្មភាពអ្នកប្រើ) នៅបាន
    const NOTE_CHANGE_RE = /ពង្រឹង|កែលម្អ|កែ(?:ការ|បញ្ហា|កំហុស)|ជួសជុល/;
    // ⛔ «លឿនជាង» ដោយមិនប្រាប់ថាជាងអ្វី = ជាងកំណែមុន (A786) · «លឿនជាង Cookie» ប្រៀបជម្រើស ២ ដែលមានស្រាប់ ➜ នៅបាន
    const NOTE_COMPARE_RE = /(?:លឿន|រហ័ស|យឺត|រលូន|ស្រាល|ងាយ|ច្បាស់|ល្អ|ស្អាត|រឹងមាំ|ឆ្លាត|ត្រឹមត្រូវ)ជាង(?=\s*(?:$|[។,·;)»]|ហើយ|និង|ទោះ|ពេល))/;
    // ⛔ កំណត់ចំណាំកំណែដាច់ខាត ៖ «(មុន ៖ ការស្កេនបាត់)» · «ការស្កេនលែងបាត់» · «លែងបិទ App» ប្រៀបនឹងកំណែមុន (2.50.301) ខណៈ STATIC_RE ស្គាល់តែកិរិយាសព្ទ ៨ ក្រោយ «លែង»
    const NOTE_PAST_RE = /មុន\s*៖|(?<!្)លែង(?!ដៃ|អាច)/;
    const first = (cands) => cands.map((c) => path.join(ROOT, c)).find((f) => fs.existsSync(f)) || '';
    const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };
    const htmlText = (src) => src.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '\n');
    const literals = (src) => (src.match(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g) || []);
    const walkFiles = (dir, re) => {
        const out = [];
        (function w(d) {
            let ents = [];
            try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
            ents.forEach((e) => {
                const f = path.join(d, e.name);
                if (e.isDirectory()) { if (e.name !== 'node_modules') w(f); } else if (re.test(e.name)) out.push(f);
            });
        })(dir);
        return out;
    };
    const hits = [];
    const scanText = (label, text, re) => text.split('\n').forEach((line, i) => {
        const m = re.exec(line);
        if (m) hits.push(label + ':' + (i + 1) + ' «' + m[0] + '» ' + line.trim().slice(0, 70));
    });
    const sources = [];
    const guide = first(['ZoeW/public/guide.html', 'ZoeW/guide.html']);
    const notes = first(['ZoeW/public/announcements.json', 'ZoeW/announcements.json']);
    const kgHtml = first(['ZoeKeyGen/index.html']);
    if (guide) { sources.push(guide); scanText(path.relative(ROOT, guide), htmlText(read(guide)), STATIC_RE); }
    if (kgHtml) { sources.push(kgHtml); scanText(path.relative(ROOT, kgHtml), htmlText(read(kgHtml)), STATIC_RE); }
    let noteItems = 0;
    if (notes) {
        sources.push(notes);
        let parsed = null;
        try { parsed = JSON.parse(read(notes)); } catch (e) {}
        const items = (parsed && Array.isArray(parsed.items)) ? parsed.items : [];
        noteItems = items.length;
        items.forEach((it) => [it.title, it.body].concat(it.points || []).forEach((t) => {
            if (typeof t === 'string' && STATIC_RE.test(t)) hits.push(path.relative(ROOT, notes) + ' [' + it.id + '] «' + STATIC_RE.exec(t)[0] + '» ' + t.slice(0, 70));
            if (typeof t === 'string' && NOTE_COMPARE_RE.test(t)) hits.push(path.relative(ROOT, notes) + ' [' + it.id + '] «' + NOTE_COMPARE_RE.exec(t)[0] + '» ' + t.slice(0, 70));
            if (typeof t === 'string' && NOTE_PAST_RE.test(t)) hits.push(path.relative(ROOT, notes) + ' [' + it.id + '] «' + NOTE_PAST_RE.exec(t)[0] + '» ' + t.slice(0, 70));
            if (typeof t === 'string' && NOTE_CHANGE_RE.test(t)) hits.push(path.relative(ROOT, notes) + ' [' + it.id + '] «' + NOTE_CHANGE_RE.exec(t)[0] + '» ' + t.slice(0, 70));
        }));
    }
    const jsx = walkFiles(path.join(ROOT, 'ZoeW', 'src', 'app', 'components'), /\.tsx$/);
    const shell = first(['ZoeW/index.shipped.html']);
    if (jsx.length) jsx.forEach((f) => { sources.push(f); scanText(path.relative(ROOT, f), read(f).replace(/\{[^{}]*\}/g, ' ').replace(/<[^>]+>/g, '\n'), STATIC_RE); });
    else if (shell) { sources.push(shell); scanText(path.relative(ROOT, shell), htmlText(read(shell)), STATIC_RE); }
    const codeFiles = walkFiles(path.join(ROOT, 'ZoeW', 'src'), /\.tsx?$/).concat(['ZoeW/app.js', 'ZoeKeyGen/app.js'].map((c) => path.join(ROOT, c)).filter((f) => fs.existsSync(f)));
    codeFiles.forEach((f) => literals(read(f)).forEach((lit) => {
        const m = CODE_RE.exec(lit);
        if (m) hits.push(path.relative(ROOT, f) + ' «' + m[0] + '» ' + lit.slice(0, 80));
    }));
    const probeBad = ['សញ្ញាលេចក្រោមរបា Tab មិនបាំងរបាទៀតហើយ', '(មុននេះបៃតងជាប់រាប់នាទី)', 'ប្រអប់នៅតែរីកចុះដូចមុន', 'ជួរដេកលែងរត់ចូលក្រោមរបា', 'ប៊ូតុងដកដោយដៃលែងមាន'];
    const probeGood = ['ចុចកន្លែងណាក៏បាន', 'រក្សាទុកនៅកន្លែងមានសុវត្ថិភាព', 'ទាញគ្រប់ ➜ លែងដៃដើម្បីផ្ទុក', 'Key នេះ លែងអាច Activate លើគ្រឿងថ្មី'];
    check(probeBad.every((t) => STATIC_RE.test(t)) && probeGood.every((t) => !STATIC_RE.test(t)),
        'អត្ថបទក្នុង App ៖ probe ទិសទាំង ២ (ពាក្យអតីតកាលត្រូវចាប់ · «កន្លែង» · «លែងដៃ» · ច្បាប់បច្ចុប្បន្ន មិនចាប់)');
    const noteBad = ['កែការស៊ីងពេលប្រើច្រើនឧបករណ៍', 'ពង្រឹងការរង់ចាំ Sign', 'កែបញ្ហាស្កេនយឺត', 'កែលម្អល្បឿនបញ្ជី'];
    const noteGood = ['កែតម្លៃកញ្ចប់បានពីម៉ឺនុយជួរ', 'ចុច ✏️ កែលេខ ដើម្បីប្តូរលេខទូរស័ព្ទ', 'ឧបករណ៍ទាំងអស់ក្នុងហាងអនុវត្តច្បាប់ធុងសំរាមដូចគ្នា'];
    check(noteBad.every((t) => NOTE_CHANGE_RE.test(t)) && noteGood.every((t) => !NOTE_CHANGE_RE.test(t)),
        'កំណត់ចំណាំកំណែ ៖ probe ទិសទាំង ២ (ពាក្យរាយការណ៍ការកែត្រូវចាប់ · «កែតម្លៃ» · «កែលេខ» · ឥរិយាបថបច្ចុប្បន្ន មិនចាប់)');
    const compareBad = ['ហាង Supabase រក្សាទុកលឿនជាង', 'ការដក បានលឿនជាង ហើយការចាកចេញស្អាត', 'បញ្ជីរលូនជាង។'];
    const compareGood = ['ការបញ្ជូនតាម Palm លឿនជាង Cookie', 'ថ្ងៃចាស់ជាងនោះ App ទាញពេលបើក', 'រក្សាទុកបានរហ័ស ទោះ App ទើបភ្ជាប់'];
    check(compareBad.every((t) => NOTE_COMPARE_RE.test(t)) && compareGood.every((t) => !NOTE_COMPARE_RE.test(t)),
        'កំណត់ចំណាំកំណែ ៖ probe ទិសទាំង ២ (ការប្រៀបដែលមិនប្រាប់ថាជាងអ្វីត្រូវចាប់ · ប្រៀបជម្រើសពីរ · ល្បឿនបច្ចុប្បន្ន មិនចាប់)');
    const pastBad = ['ផ្ទាំងស្កេនបើកវិញ (មុន ៖ ការស្កេនបាត់)', 'ការស្កេនលែងបាត់ពេលអូសបញ្ជីឡើង', 'ប៊ូតុង Back លើ Android លែងបិទ App ទាំងមូល'];
    const pastGood = ['ស្កេនបានគ្រប់កន្លែង', 'ទាញបញ្ជី ➜ លែងដៃ ➜ App ផ្ទុក', 'App ពិនិត្យថ្ងៃមុនរក្សាទុក', 'Back បិទផ្ទាំង មុនចេញពី App'];
    check(pastBad.every((t) => NOTE_PAST_RE.test(t)) && pastGood.every((t) => !NOTE_PAST_RE.test(t)),
        'កំណត់ចំណាំកំណែ ៖ probe ទិសទាំង ២ («(មុន ៖ …)» · «លែងបាត់» · «លែងបិទ» ត្រូវចាប់ · «កន្លែង» · «លែងដៃ» · «មុនរក្សាទុក» មិនចាប់)');
    check(!!guide && !!kgHtml && !!notes && noteItems >= 1 && codeFiles.length >= 2,
        'អត្ថបទក្នុង App ៖ ជាន់អប្បបរមា — សៀវភៅ · ZoeKeyGen · កំណត់ចំណាំកំណែ (≥ ១ ៖ ម្ចាស់គម្រោងទុកតែធាតុ update ចុងក្រោយ) · កូដ App ទាំង ២',
        JSON.stringify({ guide: !!guide, kgHtml: !!kgHtml, notes: noteItems, code: codeFiles.length }));
    check(hits.length === 0, '⛔ អត្ថបទក្នុង App មិននិយាយពីអ្វីដែលលែងមាន/ធ្លាប់ដក ឬប្រៀបនឹងកំណែមុន (សរសេរ «វាដើរបែបនេះ»)',
        'រកឃើញ ' + hits.length + ' ៖\n        ' + hits.slice(0, 12).join('\n        '));
})();

// ============================================================================
// ផ្នែក ៨ — ⛔ **គ្មានការសរសេរស្ទួន · ប្រវត្តិមានសណ្តាប់ធ្នាប់** (សំណើម្ចាស់គម្រោង ៖ «រៀបចំ ឯកសារ CLAUDE.md HISTORY.md
// អោយមានសន្តាប់ធ្នាប់ និងការពារការសរសេរស្ទួន»)
// ============================================================================
//
// វាស់បានមុនរៀបចំ ៖ ផ្នែក «📌» របស់ HISTORY.md ២០០+ បន្ទាត់ (ខ្សែ branch/PR ចាស់ · ធាតុ ⏳ ដែលបញ្ជាក់រួច) · ផ្នែក ២ មានកាលបរិច្ឆេទ
// មិនតាមលំដាប់ (2026-10-04 ក្រោយ 2026-10-03) · ជួរ A135–A158 (2026-10-16) នៅក្នុងតារាង 2026-10-15 · លិបិក្រមមិនតម្រៀប (២ តារាង) ·
// ច្បាប់ ZTO ដដែលសរសេរ ២ កន្លែងក្នុង CLAUDE.md (ជួរតារាងស្នូល + ផ្នែក ZTO) ➜ ច្បាប់ស្ទួនក្លាយជាច្បាប់ផ្ទុយគ្នាពេលកែតែមួយ។
(function noDuplicateWriting() {
    const dupsOf = (list) => [...new Set(list.filter((x, i) => list.indexOf(x) !== i))];
    // ក្បាលកំណែមាន ៣ ទម្រង់ ៖ `### [X.Y.Z]` · `### ZoeW [X.Y.Z]` · `### ZoeKeyGen [X.Y.Z]` (+ `· ZoeKeyGen [X.Y.Z]` ក្នុងក្បាលតែមួយ)។
    // មុននេះ regex ស្គាល់តែទម្រង់ទី ១ ➜ ក្បាល `### ZoeW […]` ទាំងអស់ (កំណែថ្មីៗ) រួចពីការពិនិត្យស្ទួន/លំដាប់ (បៃតងក្លែង)។
    // សោ ៖ ZoeW គ្មានបុព្វបទ (ទម្រង់ទី ១ និងទី ២ ប៉ះគ្នា) · ZoeKeyGen/ZoeImport មានបុព្វបទ (លេខដូចគ្នាជាកំណែផ្សេង)។
    const versionHeads = (t) => [...t.matchAll(/^### (?:(ZoeW|ZoeKeyGen|ZoeImport) )?\[(\d+\.\d+\.\d+[^\]]*)\](?: · ZoeKeyGen \[(\d+\.\d+\.\d+)\])?/gm)]
        .flatMap((m) => [(m[1] && m[1] !== 'ZoeW' ? m[1] + ' ' : '') + m[2]].concat(m[3] ? ['ZoeKeyGen ' + m[3]] : []));
    const findingIds = (t) => [...t.matchAll(/^\| (A\d+) \|/gm)].map((m) => m[1]);
    // ការរកឃើញថ្មីៗសរសេរជា bullet `- **A692 · …**` មិនមែនជួរតារាង `| A692 |` ➜ ពិនិត្យ «លេខមួយ ➜ ផ្នែកកាលបរិច្ឆេទមួយ»
    // (bullet ច្រើនក្នុងផ្នែកដដែល = ការរកឃើញតែមួយ · កំណត់ត្រាកំណែយោងលេខ A ដោយមិនកំណត់វា ➜ មិនរាប់)។
    function findingSections(t, tag) {
        const out = new Map();
        let sec = null;
        t.split('\n').forEach((l, i) => {
            if (/^#{1,3} /.test(l)) { sec = /^### (?:(?:ZoeW|ZoeKeyGen|ZoeImport) )?\[\d/.test(l) || !/^### /.test(l) ? null : tag + ':' + (i + 1); return; }
            const m = sec && /^(?:\| |[-*] \*\*)(A\d+)(?=[ *:·|—])/.exec(l);
            if (!m) return;
            if (!out.has(m[1])) out.set(m[1], new Set());
            out.get(m[1]).add(sec);
        });
        return out;
    }
    function findingIdsInManySections(...docs) {
        const all = new Map();
        docs.forEach(([t, tag]) => findingSections(t, tag).forEach((secs, id) => {
            if (!all.has(id)) all.set(id, new Set());
            secs.forEach((s) => all.get(id).add(s));
        }));
        return [...all].filter(([, s]) => s.size > 1).map(([id, s]) => id + ' (' + [...s].join(' · ') + ')');
    }
    const semver = (s) => ((/(\d+)\.(\d+)\.(\d+)/.exec(s) || []).slice(1, 4).map(Number));
    const newerOrEqual = (x, y) => { for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; } return true; };
    function partSlice(text, startRe) {
        const at = text.search(startRe);
        if (at === -1) return '';
        const next = text.slice(at + 3).search(/^## /m);
        return next === -1 ? text.slice(at) : text.slice(at, at + 3 + next);
    }
    function versionOrderProblems(text) {
        const v = versionHeads(text).filter((s) => !/^Zoe/.test(s)).map((s) => ({ s, n: semver(s) })).filter((x) => x.n.length === 3);
        const out = [];
        for (let i = 1; i < v.length; i++) if (!newerOrEqual(v[i - 1].n, v[i].n)) out.push(v[i - 1].s + ' ➜ ' + v[i].s);
        return out;
    }
    function dateOrderProblems(text) {
        const d = [...text.matchAll(/^### (\d{4}-\d{2}-\d{2})/gm)].map((m) => m[1]);
        const out = [];
        for (let i = 1; i < d.length; i++) if (d[i] > d[i - 1]) out.push(d[i - 1] + ' ➜ ' + d[i]);
        return out;
    }
    function pendingLines(text) {
        const p = partSlice(text, /^## 📌 /m);
        return p ? p.trimEnd().split('\n').length : -1;
    }
    const PENDING_MAX_CHARS = 20000;
    function pendingChars(text) {
        const p = partSlice(text, /^## 📌 /m);
        return p ? [...p.trimEnd()].length : -1;
    }
    function repeatedPhrases(text) {
        const lines = text.split('\n');
        const seen = new Map();
        let fence = false;
        lines.forEach((line, i) => {
            if (/^\s*```/.test(line)) { fence = !fence; return; }
            if (fence || /^\|[-| ]+\|$/.test(line.trim())) return;
            const words = line.replace(/[`*|⛔➜·()«»:;,]/g, ' ').split(/\s+/).filter(Boolean);
            const mine = new Set();
            for (let k = 0; k + 10 <= words.length; k++) {
                const g = words.slice(k, k + 10).join(' ');
                if (g.length < 60 || mine.has(g)) continue;
                mine.add(g);
                if (!seen.has(g)) seen.set(g, []);
                seen.get(g).push(i + 1);
            }
        });
        const out = [];
        seen.forEach((at, g) => { if (at.length > 1) out.push(at.join(',') + ' «' + g.slice(0, 80) + '»'); });
        return out;
    }
    function indexOrderProblems(text) {
        const at = text.indexOf('## 🔎 លិបិក្រម');
        const keys = (at === -1 ? '' : text.slice(at)).split('\n').filter((l) => l.startsWith('| `')).map((l) => l.split('`')[1]);
        const checkers = keys.filter((k) => !k.startsWith('tools/audit-tools/zoew/tests/'));
        const tests = keys.filter((k) => k.startsWith('tools/audit-tools/zoew/tests/'));
        const want = checkers.slice().sort().concat(tests.slice().sort());
        return keys.length && keys.join('\n') === want.join('\n') ? [] : ['លំដាប់ ' + keys.length + ' ជួរ'];
    }

    const allVersions = versionHeads(hist).concat(versionHeads(histArchive));
    const allIds = findingIds(hist).concat(findingIds(histArchive));
    check(versionHeads(hist).length >= 10 && allVersions.length >= 400 && dupsOf(allVersions).length === 0,
        '⛔ ប្រវត្តិ ៖ ក្បាលកំណែ `### [X.Y.Z]` មួយក្នុងមួយកំណែ ក្នុង HISTORY.md + HISTORY-ARCHIVE.md (កុំសរសេរកំណែដដែល ២ ដង)',
        'ស្ទួន ៖ ' + dupsOf(allVersions).join(' · ') + ' · សរុប ' + allVersions.length);
    check(allIds.length >= 100 && dupsOf(allIds).length === 0,
        '⛔ ប្រវត្តិ ៖ លេខការរកឃើញស៊េរី A (`| A123 |`) មួយក្នុងមួយ ក្នុងឯកសារប្រវត្តិទាំង ២ (លេខក្នុងជុំមួយៗ M1 · T1 ជាលេខមូលដ្ឋាន)',
        'ស្ទួន ៖ ' + dupsOf(allIds).join(' · ') + ' · សរុប ' + allIds.length);
    const idSections = findingSections(hist, 'H').size + findingSections(histArchive, 'A').size;
    const reusedIds = findingIdsInManySections([hist, 'HISTORY.md'], [histArchive, 'HISTORY-ARCHIVE.md']);
    check(idSections >= 400 && reusedIds.length === 0,
        '⛔ ប្រវត្តិ ៖ លេខ A មួយកំណត់ក្នុងផ្នែកកាលបរិច្ឆេទតែមួយ (ជួរតារាង `| A123 |` ឬ bullet `- **A123 ·`) ក្នុងឯកសារប្រវត្តិទាំង ២',
        'លេខ A ' + idSections + ' · ប្រើក្នុងច្រើនផ្នែក ៖ ' + reusedIds.slice(0, 6).join(' · '));
    const p1 = partSlice(hist, /^## 📗 ផ្នែក ១/m);
    const p2 = partSlice(hist, /^## 🐛 ផ្នែក ២/m);
    check(p1.length > 10000 && versionOrderProblems(p1).length === 0,
        '⛔ HISTORY.md ផ្នែក ១ ៖ កំណែថ្មីនៅលើ (លំដាប់ចុះ)', versionOrderProblems(p1).slice(0, 8).join(' · '));
    check(p2.length > 10000 && [...p2.matchAll(/^### \d{4}-\d{2}-\d{2}/gm)].length >= 20 && dateOrderProblems(p2).length === 0,
        '⛔ HISTORY.md ផ្នែក ២ ៖ ផ្នែកតាមកាលបរិច្ឆេទ ថ្មីនៅលើ (លំដាប់ចុះ)', dateOrderProblems(p2).slice(0, 8).join(' · '));
    const pending = pendingLines(hist);
    const pendingSize = pendingChars(hist);
    check(pending > 10 && pending <= 80 && pendingSize > 2000 && pendingSize <= PENDING_MAX_CHARS,
        '⛔ HISTORY.md «📌 ការងារដែលនៅសល់» ≤ ៨០ បន្ទាត់ និង ≤ ' + PENDING_MAX_CHARS + ' តួ — តែការងារដែលនៅបើក (ធាតុបញ្ជាក់រួច ➜ លុប · ធាតុដែលកំណែក្រោយប្តូរឥរិយាបថដដែល ➜ បញ្ចូលគ្នា · គ្មានខ្សែ branch/PR ចាស់)',
        'បន្ទាត់ ' + pending + ' · តួ ' + pendingSize);
    const claudeRepeats = repeatedPhrases(claude);
    check(claude.length > 50000 && claudeRepeats.length === 0,
        '⛔ CLAUDE.md ៖ គ្មានឃ្លា ១០ ពាក្យដដែលលើ ២ បន្ទាត់ (ច្បាប់ ១២ ៖ ច្បាប់ស្ទួន ➜ ច្បាប់ផ្ទុយគ្នា · ផ្នែកផ្សេង *យោង* មិនចម្លង)',
        claudeRepeats.slice(0, 6).join('\n        '));
    check(indexOrderProblems(hist).length === 0,
        '⛔ HISTORY.md លិបិក្រម ៖ តារាងតែមួយ តម្រៀប (checker ➜ អ្នកយាម vitest)', indexOrderProblems(hist).join(' · '));

    const probeDoc = '## 📌 x\n' + 'a\n'.repeat(85) + '## 📗 ផ្នែក ១\n### [1.2.0] — x\n### [1.10.0] — y\n### [1.2.0] — z\n'
        + '## 🐛 ផ្នែក ២\n### 2026-10-01 — a\n| A1 | x |\n### 2026-10-03 — b\n| A1 | y |\n## 🔎 លិបិក្រម\n| `b` | x |\n| `a` | x |\n';
    const probeClaude = 'Verdicts only in localStorage never touch money and writes only via applyBarcodeCloseChange here\n'
        + '| row | Verdicts only in localStorage never touch money and writes only via applyBarcodeCloseChange here |\n';
    const probeForms = '## 📗 ផ្នែក ១\n### ZoeW [2.0.1] · ZoeKeyGen [1.0.1] — x\n### ZoeKeyGen [1.0.1] — y\n### [2.0.2] — z\n### ZoeW [2.0.1] — w\n'
        + '## 🐛 ផ្នែក ២\n### 2026-10-03 · a\n- **A7 · x**\n- **A7 · ការបន្ត**\n### 2026-10-01 · b\n- **A7 · y**\n';
    const probeFormsHeads = versionHeads(probeForms);
    check(dupsOf(probeFormsHeads).sort().join(',') === '2.0.1,ZoeKeyGen 1.0.1' && versionOrderProblems(probeForms).length === 1
        && findingIdsInManySections([probeForms, 'p']).length === 1
        && findingIdsInManySections(['## 🐛 ផ្នែក ២\n### 2026-10-03 · a\n- **A7 · x**\n- **A7 · ការបន្ត**\n| A8 | y |\n', 'p']).length === 0,
        'ផ្នែក ៨ ៖ probe ក្បាល `### ZoeW […]` · `ZoeKeyGen […]` ស្ទួន/លំដាប់ខុស និងលេខ A bullet ក្នុង ២ ផ្នែក ➜ ចាប់ · bullet បន្តក្នុងផ្នែកដដែល ➜ មិនចាប់');
    check(dupsOf(versionHeads(probeDoc)).length === 1 && dupsOf(findingIds(probeDoc)).length === 1
        && versionOrderProblems(probeDoc).length === 1 && dateOrderProblems(probeDoc).length === 1
        && pendingLines(probeDoc) > 80 && pendingChars('## 📌 x\n' + ('ក'.repeat(1000) + '\n').repeat(21) + '## 📗 y\n') > PENDING_MAX_CHARS
        && pendingChars('## 📌 x\n' + 'a\n'.repeat(85) + '## 📗 y\n') <= PENDING_MAX_CHARS && repeatedPhrases(probeClaude).length >= 1 && indexOrderProblems(probeDoc).length === 1
        && repeatedPhrases('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda\nmu nu\n').length === 0,
        'ផ្នែក ៨ ៖ probe ទិសទាំង ២ (កំណែស្ទួន · លេខស្ទួន · លំដាប់ខុស · 📌 វែង (បន្ទាត់ · តួ) · ឃ្លាស្ទួន · លិបិក្រមមិនតម្រៀប ➜ ចាប់ · អត្ថបទធម្មតា ➜ មិនចាប់)');
})();

// ============================================================================
// ផ្នែក ៩ — ច្បាប់តាមផ្នែក `.claude/rules/*.md` (A777 · សំណើម្ចាស់ ៖ «ងាយស្រួល session ក្រោយធ្វើការ»)
// ============================================================================
//
// មុននេះ `CLAUDE.md` តែមួយមាន ~៤៥០ ០០០ តួ ➜ រាល់ session ផ្ទុកច្បាប់ទាំងអស់ ទោះកែតែបន្ទាត់ CSS មួយ។ Claude Code ផ្ទុក
// `.claude/rules/<x>.md` តែពេលបើកឯកសារដែលត្រូវនឹង `paths` ➜ ចន្លោះថ្មីដែលត្រូវយាម ៖ (១) ស្នូលរីកធំវិញ · (២) ឯកសារ source ដែល
// គ្មាន `paths` ណាគ្រប (ច្បាប់មិនដែលផ្ទុក) · (៣) glob ងាប់ · (៤) ឯកសារច្បាប់ដែលផែនទីមិនរាយ។
(function areaRules() {
    const CORE_MAX_CHARS = 32000;
    check(claudeCore.length > 20000 && claudeCore.length <= CORE_MAX_CHARS,
        '⛔ CLAUDE.md ៖ ស្នូល ≤ ' + CORE_MAX_CHARS + ' តួ (ច្បាប់តាមផ្នែក ➜ `.claude/rules/`)', 'តួ ' + claudeCore.length);
    check(ruleFiles.length >= 10, 'ជាន់អប្បបរមា ៖ ឯកសារច្បាប់តាមផ្នែក ≥ ១០', 'រកបាន ' + ruleFiles.length);
    const front = (text) => {
        const m = RULE_HEAD_RE.exec(text);
        return m ? m[1].trimEnd().split('\n').map((line) => line.slice(5, -1)) : null;
    };
    const shapes = ruleFiles.map((file) => ({ name: file.name, globs: front(file.text) }));
    check(shapes.every((x) => x.globs), '⛔ ច្បាប់តាមផ្នែក ៖ frontmatter `paths` ត្រឹមត្រូវ · ចំណងជើង · តំណទៅ CLAUDE.md',
        shapes.filter((x) => !x.globs).map((x) => x.name).join(' · '));
    const unlisted = ruleFiles.filter((file) => !claudeCore.includes('](.claude/rules/' + file.name + ') |')).map((file) => file.name);
    const phantom = [...claudeCore.matchAll(/\.claude\/rules\/([a-z0-9-]+\.md)/g)].map((m) => m[1]).filter((name) => !ruleFiles.some((file) => file.name === name));
    check(unlisted.length === 0 && phantom.length === 0, '⛔ ផែនទី CLAUDE.md រាយឯកសារច្បាប់ទាំងអស់ ហើយគ្មានឈ្មោះខ្មោច',
        'មិនរាយ ' + unlisted.join(' · ') + ' · ខ្មោច ' + phantom.join(' · '));
    const expand = (glob) => {
        const m = /\{([^{}]*)\}/.exec(glob);
        return m ? m[1].split(',').flatMap((part) => expand(glob.slice(0, m.index) + part + glob.slice(m.index + m[0].length))) : [glob];
    };
    const matcher = (glob) => {
        const body = glob.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*/g, (x) => (x === '**/' ? '(?:.*/)?' : x === '**' ? '.*' : '[^/]*'));
        return new RegExp('^' + body + '$');
    };
    check(matcher('a/**').test('a/b/c.ts') && !matcher('a/*.ts').test('a/b/c.ts') && expand('x/{a,b}.ts').length === 2,
        'ជាន់អប្បបរមា ៖ ឧបករណ៍ផ្គូផ្គង glob ស្គាល់ ** · * · {a,b}');
    const source = process.env.ZOE_REPO_ROOT || ROOT;
    const files = [];
    (function walk(rel) {
        for (const entry of fs.readdirSync(path.join(source, rel), { withFileTypes: true })) {
            const next = rel ? rel + '/' + entry.name : entry.name;
            if (['node_modules', '.git', 'dist', 'dist-audit', '.gradle', 'build'].includes(entry.name) || /^\.tmp-|\.tsbuildinfo$/.test(entry.name)) continue;
            if (entry.isDirectory()) walk(next); else files.push(next);
        }
    })('');
    const patterns = shapes.flatMap((x) => (x.globs || []).flatMap((glob) => expand(glob).map((one) => ({ name: x.name, glob, one, re: matcher(one) }))));
    check(patterns.length > 100 && files.length > 700, 'ជាន់អប្បបរមា ៖ glob និងឯកសារ repo ត្រូវបានរាប់ពិត', patterns.length + ' glob · ' + files.length + ' ឯកសារ');
    const dead = patterns.filter((x) => !files.some((file) => x.re.test(file)));
    check(dead.length === 0, '⛔ ច្បាប់តាមផ្នែក ៖ គ្មាន glob ងាប់ (ឯកសារប្តូរឈ្មោះ ➜ កែ `paths`)', dead.slice(0, 12).map((x) => x.name + ' «' + x.one + '»').join('\n        '));
    const SOURCE_RE = /^(?:ZoeW\/(?:src|netlify|public|android|scripts|resources)\/|ZoeW\/[^/]+$|ZoeKeyGen\/|supabase\/|tools\/|\.github\/|firebase-database\.rules)/;
    const NO_RULE_RE = /(?:^|\/)(?:README[^/]*\.md|LICENSE|\.gitignore|\.gitattributes|\.npmrc)$/;
    const wanted = files.filter((file) => SOURCE_RE.test(file) && !NO_RULE_RE.test(file));
    const naked = wanted.filter((file) => !patterns.some((x) => x.re.test(file)));
    check(wanted.length > 500 && naked.length === 0, '⛔ រាល់ឯកសារ source មានច្បាប់តាមផ្នែកយ៉ាងតិចមួយគ្រប (`paths`)',
        naked.length + ' គ្មានច្បាប់ ៖ ' + naked.slice(0, 40).join(' · '));
})();

// BEGIN operational-doc-contracts
{
    const orphanGuide = fs.readFileSync(path.join(ROOT, 'tools/audit-tools/README.md'), 'utf8').split('### ៨.')[1]?.split('### ៩.')[0] || '';
    check(/REGORPHAN_APP_DIR=/.test(orphanGuide) && /ZOE_MEASURE_ONLY=1/.test(orphanGuide),
        'registry guide requires generated measurement input');
    check(/HOLD/.test(orphanGuide) && /nonlegacy/.test(orphanGuide) && /true/.test(orphanGuide),
        'registry guide distinguishes legacy candidates from unresolved claims');
    for (const rel of ['tools/firebase-backup/README.md', 'tools/supabase-migrate/README.md']) {
        const document = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        const guide = document.split(rel.startsWith('tools/firebase') ? '### ការស្តារទិន្នន័យមកវិញ' : '### ស្តារហាង Supabase ពី backup')[1]?.split('\n##')[0] || '';
        check(/zoe_docs/.test(guide) && /zoe_ops/.test(guide) && /pending\/unknown/.test(guide),
            rel + ' states archive and recovery-proof limits');
    }
}
// END operational-doc-contracts

console.log('\n' + (fail ? 'FAIL ' + fail : 'PASS') + '  (' + pass + ')');
process.exit(fail ? 1 : 0);
