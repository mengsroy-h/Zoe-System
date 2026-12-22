const { modulePrograms } = require('./audit-module-ast');
const fs = require('fs');
let acorn;
try { acorn = require('acorn'); } catch (e) { acorn = null; }
// កូដ App ដែល ship ទាំងអស់ត្រូវគ្មាន comment — មើលច្បាប់ ៣ ក្នុង CLAUDE.md។
// `vendor/`, `qrcode.js` (library ខាងក្រៅ) និង `*/test.js` ត្រូវលើកលែង។
const path = require('path');
const { at } = require('./source-locator.js');
// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` និង
// `checker-coverage.js` បញ្ជាក់បានថា checker នេះពិតជាអានកូដមែន។
const APP_ROOT = process.env.COMMENTS_APP_DIR ? path.resolve(process.env.COMMENTS_APP_DIR) : path.resolve(__dirname, '../..');
const isMeasureTree = fs.existsSync(path.join(APP_ROOT, 'ZoeW', 'audit-source-files.json'));
const MEASURE_SUFFIX = path.join('ZoeW', 'dist-audit', 'measure-root');
const GENERATED_MEASURE_VIEWS = new Set(['components.js', 'react-render.cjs']);
let auditSourceFiles = null;
if (isMeasureTree) {
  try {
    const sourceFiles = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'ZoeW', 'audit-source-files.json'), 'utf8'));
    if (Array.isArray(sourceFiles) && sourceFiles.every((file) => typeof file === 'string')) auditSourceFiles = new Set(sourceFiles);
  } catch (e) {}
}
const measureSource = isMeasureTree && APP_ROOT.endsWith(path.sep + MEASURE_SUFFIX) ? reactSourceDir() : null;
const APPS = ['ZoeW', 'ZoeKeyGen'];
const EXTERNAL = new Set(['qrcode.js', 'test.js']);
const files = [];
for (const app of APPS) {
  // ZoeW React (ប្រភព) ៖ ឯកសារដែល ship ដដែលៗ រស់នៅ `public/` (src ឆ្លង build ដែលលុប comment)
  const base = fs.existsSync(path.join(APP_ROOT, app, 'src', 'main.tsx')) ? app + '/public' : app;
  const dir = path.join(APP_ROOT, base);
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir).sort()) {
    if (!/\.(?:js|mjs|cjs)$/.test(name) || EXTERNAL.has(name) || !fs.statSync(path.join(dir, name)).isFile()) continue;
    // ទិដ្ឋភាព JSX និង renderer ជា build សម្រាប់ checker; manifest និង source ពិតបញ្ជាក់ប្រភព មុនរំលង។
    if (measureSource && auditSourceFiles && app === 'ZoeW' && base === app && GENERATED_MEASURE_VIEWS.has(name)
      && !auditSourceFiles.has(name) && !auditSourceFiles.has('public/' + name)) continue;
    files.push(base + '/' + name);
  }
}
if (!acorn) { console.log('acorn not available — falling back to regex scan'); }
const dirty = [];
// ទិដ្ឋភាពដែល build បង្កើតក្នុង root វាស់ (`app.js` …) ៖ ប្រភពពិតត្រូវស្កេនផ្ទាល់ខាងក្រោម ➜ លេខបន្ទាត់របស់ទិដ្ឋភាពមិនមានន័យ
const isGeneratedView = (rel) => !!measureSource && !!auditSourceFiles && /^ZoeW\/[^/]+$/.test(rel)
  && !auditSourceFiles.has(rel.slice(5)) && !auditSourceFiles.has('public/' + rel.slice(5));
/** `<ឯកសារ>: <ស្លាក>=<ចំនួន> -> <ឯកសារ>:<បន្ទាត់>` ហើយសារធ្លាក់ចុងក្រោយយកកន្លែងដំបូង */
const placeAt = (rel, line) => (isGeneratedView(rel) ? at(rel.slice(5), line, 'ZoeW') : rel + ':' + line);
const brokenAt = (rel, error) => (error.loc ? placeAt(rel, error.loc.line) : rel) + ' (parse)';
function report(rel, label, lines, detail) {
  const places = lines.map((line) => placeAt(rel, line));
  console.log(`${rel}: ${label}=${lines.length}` + (lines.length ? ' -> ' + (detail || places.slice(0, 5).join(', ')) : ''));
  if (lines.length) dirty.push(places[0] + ' (' + lines.length + ')');
}
const lineAt = (src, pos) => src.slice(0, pos).split('\n').length;
const linesOf = (src, list) => list.map((c) => lineAt(src, c.pos));
const structural = [];
let scanned = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(APP_ROOT, f), 'utf8');
  scanned++;
  if (acorn) {
    const comments = [];
    try {
      try { modulePrograms(src, path.join(APP_ROOT, f), { ecmaVersion: 2022, onComment: comments, locations: true, sourceType: 'script' }); }
      catch (e) { comments.length = 0; modulePrograms(src, path.join(APP_ROOT, f), { ecmaVersion: 2022, onComment: comments, locations: true, sourceType: 'module' }); }
    } catch (e) { console.log(`${f}: PARSE ERROR ${e.message}`); dirty.push(brokenAt(f, e)); continue; }
    report(f, 'comments', comments.map((c) => c.loc.start.line));
  }
  if (isGeneratedView(f)) continue;
  const lines = src.split('\n');
  const trail = lines.map((l,i)=>[i+1,l]).filter(([,l])=>/[ \t]+$/.test(l)).map(([n])=>n);
  const blanks = [];
  let run = 0;
  lines.forEach((l,i)=>{ if(l.trim()===''){run++;} else {if(run>=2) blanks.push(`L${i-run+1}-${i}`); run=0;} });
  if (trail.length) console.log(`   trailing-ws lines: ${trail.slice(0,10).join(',')}${trail.length>10?' ...(+'+(trail.length-10)+')':''}`);
  if (blanks.length) console.log(`   consecutive-blank runs: ${blanks.join(', ')}`);
}

// CSS ដែល ship ក៏ត្រូវគ្មាន comment ដែរ
for (const app of APPS) {
  const f = app + '/style.css';
  const p = path.join(APP_ROOT, f);
  if (!fs.existsSync(p)) continue;
  const src = fs.readFileSync(p, 'utf8');
  scanned++;
  report(f, 'comments', [...src.matchAll(/\/\*/g)].map((m) => lineAt(src, m.index)));
}

// ZoeW React ៖ ប្រភព `src/**` · Netlify Function · config ក៏ត្រូវគ្មាន comment ដែរ (សំណើម្ចាស់គម្រោង)។
// ⛔ root វាស់ (`ZoeW/dist-audit/measure-root`) មិនផ្ទុក `src/` ទេ ➜ ប្រភពដេរីវេពីទីតាំង root វាស់ខ្លួនឯង
//    (`<ប្រភព>/ZoeW/dist-audit/measure-root`) ➜ ដើរទាំង tree បច្ចុប្បន្ន ទាំង baseline ដោយគ្មាន env។
// ⛔ root វាស់ (`audit-source-files.json`) ដែលរកប្រភពមិនឃើញ = FAIL (មិនមែនរំលងស្ងាត់)។
const tsComments = require('./ts-comments');
function reactSourceDir() {
  if (fs.existsSync(path.join(APP_ROOT, 'ZoeW', 'src', 'main.tsx'))) return path.join(APP_ROOT, 'ZoeW');
  if (APP_ROOT.endsWith(path.sep + MEASURE_SUFFIX)) {
    const src = path.join(APP_ROOT.slice(0, -MEASURE_SUFFIX.length), 'ZoeW');
    if (fs.existsSync(path.join(src, 'src', 'main.tsx'))) return src;
  }
  return null;
}
const reactDir = reactSourceDir();
let reactScanned = 0;
if (isMeasureTree && !reactDir) {
  console.log('\n❌ root វាស់របស់ ZoeW React តែរកប្រភព `ZoeW/src` មិនឃើញ — comment ក្នុង React វាស់មិនបាន');
  process.exit(1);
}
if (reactDir) {
  if (!tsComments.available()) {
    console.log('\n❌ ត្រូវការ typescript + esbuild ដើម្បីវាស់ comment ក្នុង ZoeW React (npm ci --prefix ZoeW)');
    process.exit(1);
  }
  for (const file of tsComments.reactShippedFiles(reactDir)) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = 'ZoeW/' + path.relative(reactDir, file).split(path.sep).join('/');
    let found;
    try { found = tsComments.commentsOf(src, file); } catch (e) { console.log(`${rel}: PARSE ERROR ${e.message}`); dirty.push(brokenAt(rel, e)); continue; }
    scanned++;
    reactScanned++;
    if (found.length) report(rel, 'comments', linesOf(src, found));
  }
  console.log(`ZoeW React ៖ ស្កេន ${reactScanned} ឯកសារ`);
  // Gradle (`android/**/*.gradle` · `gradle.properties`) ៖ ⛔ ឯកសារដែល Capacitor សាងឡើងវិញ (header «DO NOT EDIT») លើកលែង
  //    រួមទាំងថត Cordova បង្កើតដោយ `cap sync` និងរំលងក្នុង .gitignore (សម្គាល់ក្នុង `ts-comments.js`)
  const gradleFiles = tsComments.gradleShippedFiles(reactDir);
  for (const file of gradleFiles) {
    const rel = 'ZoeW/' + path.relative(reactDir, file).split(path.sep).join('/');
    const src = fs.readFileSync(file, 'utf8');
    const found = tsComments.gradleScan(src, file).comments;
    scanned++;
    if (found.length) report(rel, 'comments', linesOf(src, found));
  }
  console.log(`ZoeW Gradle ៖ ស្កេន ${gradleFiles.length} ឯកសារ`);
  if (fs.existsSync(path.join(reactDir, 'android')) && gradleFiles.length < 3) {
    console.log('\n❌ ជាន់អប្បបរមា Gradle ៖ រំពឹង >= 3 តែឃើញ ' + gradleFiles.length);
    process.exit(1);
  }
  // XML Android ដែលគម្រោងថែទាំ (`android/app/src/main` ៖ `AndroidManifest.xml` · `res/**/*.xml`) ៖ មានតែ comment template របស់
  //    Capacitor (allowlist បេះបិទក្នុង `ts-comments.js` ផ្ទៀងជាមួយ template ដែលដំឡើង) · allowlist ដែលលែងប្រើ ឬលែងនៅក្នុង template = FAIL
  if (fs.existsSync(path.join(reactDir, 'android'))) {
    const xmlFiles = tsComments.androidXmlShippedFiles(reactDir);
    const allowedSeen = new Map();
    for (const file of xmlFiles) {
      const rel = 'ZoeW/' + path.relative(reactDir, file).split(path.sep).join('/');
      const src = fs.readFileSync(file, 'utf8');
      const scan = tsComments.androidXmlScan(src, file);
      scanned++;
      allowedSeen.set(tsComments.androidXmlKey(file), scan.allowed.map((c) => c.text));
      if (scan.disallowed.length) {
        const lines = linesOf(src, scan.disallowed);
        report(rel, 'xml-comments', lines, scan.disallowed.slice(0, 3).map((c, i) => rel + ':' + lines[i] + ' ' + JSON.stringify(c.text.slice(0, 60))).join(', '));
      }
    }
    console.log(`ZoeW Android XML ៖ ស្កេន ${xmlFiles.length} ឯកសារ`);
    if (!xmlFiles.some((file) => path.basename(file) === 'AndroidManifest.xml' && path.dirname(file) === path.join(reactDir, 'android', 'app', 'src', 'main'))) {
      structural.push('ជាន់អប្បបរមា XML Android ៖ រក android/app/src/main/AndroidManifest.xml មិនឃើញ');
    }
    for (const [key, texts] of Object.entries(tsComments.ANDROID_XML_TEMPLATE_COMMENTS)) {
      const seen = (allowedSeen.get(key) || []).slice();
      for (const text of texts) {
        const at = seen.indexOf(text);
        if (at === -1) structural.push('allowlist XML Android ដែលលែងប្រើ (dead entry) ៖ ' + key + ' ' + text);
        else seen.splice(at, 1);
      }
    }
    const template = tsComments.capacitorAndroidTemplate(reactDir);
    if (template.error) structural.push(template.error + (template.path ? ' (' + template.path + ')' : ''));
    else structural.push(...tsComments.androidXmlTemplateProblems(template.files));
  }
  const MIN_REACT_FILES = 50;
  if (reactScanned < MIN_REACT_FILES) {
    console.log('\n❌ ជាន់អប្បបរមា React ៖ រំពឹង >= ' + MIN_REACT_FILES + ' តែឃើញ ' + reactScanned);
    process.exit(1);
  }
}

// HTML ដែល ship (`index.html` ប្រភព · `guide.html` · ZoeKeyGen) ៖ `<!-- … -->` ចេញដល់ browser ដដែល
// ⛔ `index.html` ក្នុង root វាស់ជាលទ្ធផល prerender របស់ React (វាអាចមាន `<!-- -->` ជាសញ្ញាបំបែក text) ➜ វាស់ប្រភព
const htmlFiles = [];
if (reactDir) {
  htmlFiles.push(path.join(reactDir, 'index.html'));
  const pub = path.join(reactDir, 'public');
  if (fs.existsSync(pub)) for (const name of fs.readdirSync(pub).sort()) if (/\.html$/.test(name)) htmlFiles.push(path.join(pub, name));
}
const keygenDir = path.join(APP_ROOT, 'ZoeKeyGen');
if (fs.existsSync(keygenDir)) for (const name of fs.readdirSync(keygenDir).sort()) if (/\.html$/.test(name)) htmlFiles.push(path.join(keygenDir, name));
for (const file of htmlFiles) {
  if (!fs.existsSync(file)) continue;
  const src = fs.readFileSync(file, 'utf8');
  const lines = [...src.matchAll(/<!--/g)].map((m) => lineAt(src, m.index));
  scanned++;
  const rel = path.relative(reactDir && file.startsWith(reactDir) ? path.dirname(reactDir) : APP_ROOT, file).split(path.sep).join('/');
  if (lines.length) report(rel, 'html-comments', lines);
}

// `netlify.toml` ទាំង ២ App (config build/deploy ៖ ច្បាប់ ៣) ៖ comment TOML `#` ក្រៅ string · ⛔ ZoeW React ដែលគ្មាន
// `netlify.toml` = FAIL (ការអះអាងអវត្តមានលើឯកសារដែលបាត់)
const tomlFiles = tsComments.netlifyConfigFiles(reactDir, fs.existsSync(keygenDir) ? keygenDir : null);
for (const file of tomlFiles) {
  const src = fs.readFileSync(file, 'utf8');
  scanned++;
  const rel = path.relative(file.startsWith(APP_ROOT + path.sep) || !reactDir ? APP_ROOT : path.dirname(reactDir), file).split(path.sep).join('/');
  report(rel, 'toml-comments', linesOf(src, tsComments.tomlScan(src).comments));
}
if (reactDir && !tomlFiles.some((file) => file.startsWith(reactDir))) {
  console.log('\n❌ ជាន់អប្បបរមា TOML ៖ រក `ZoeW/netlify.toml` មិនឃើញ');
  process.exit(1);
}

// ⛔ **ជាន់អប្បបរមា (positive floor)។** «គ្មាន comment ទេ» ជាការអះអាង
// **អវត្តមាន** — វាពិតដោយស្វ័យប្រវត្តិលើថតទទេ។ ដូច្នេះត្រូវអះអាងជាមុនសិន
// ថា checker នេះពិតជាបានឃើញឯកសារ។ មើល `checker-coverage.js`។
const MIN_SHIPPED_FILES = 6;
if (scanned < MIN_SHIPPED_FILES) {
  console.log('\n❌ ជាន់អប្បបរមា៖ រំពឹងឯកសារ App ដែល ship >= ' + MIN_SHIPPED_FILES
    + ' តែឃើញ ' + scanned + ' — checker នេះមិនបានឃើញកូដទេ');
  process.exit(1);
}
console.log('\nជាន់អប្បបរមា៖ ស្កេនឯកសារ App ដែល ship ' + scanned);

if (structural.length) {
  console.log('\n❌ វិសាលភាព comment វាស់មិនពេញ ៖\n   ' + structural.join('\n   '));
}
if (dirty.length) {
  console.log('\n❌ នៅមាន comment ក្នុងកូដ App ដែល ship: ' + dirty.join(', '));
  console.log('   រត់៖ node tools/audit-tools/strip-comments.js');
}
if (structural.length || dirty.length) process.exit(1);
console.log('\n✅ កូដ App ដែល ship គ្មាន comment');
process.exitCode = 0;
