/**
 * សាង *tree សម្រាប់ audit* ៖ រូបរាងដូច `ZoeW/` ដើមបេះបិទ តែមាតិកាមកពី
 * កូដថ្មី។ គោលដៅ ៖ ឲ្យ checker ទាំង ១៨០+ ក្នុង `tools/audit-tools/` អាចចង្អុល
 * មករកវា (`*_APP_DIR`) ➜ ឥរិយាបថរបស់ App ថ្មីត្រូវវាស់ដោយ **ឧបករណ៍
 * ដែលសរសេរសម្រាប់ App ចាស់** មិនមែនដោយតេស្តដែលយើងសរសេរខ្លួនឯង។
 */
import { build } from 'esbuild';
import { aliasStateFields, eraseTypes, moduleViewTraced, overrideEdit, refSelectorsFromJsx, scriptViewTraced, stateDeclarations, TracedText } from './checker-view.mjs';
import { compactBundleMap, createSourceMap } from './audit-source-map.mjs';
import { mkdirSync, cpSync, writeFileSync, readFileSync, rmSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../ZoeW');
const OUT = path.join(ROOT, 'dist-audit');
const APP = path.join(OUT, 'ZoeW');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(APP, { recursive: true });

const version = (readFileSync(path.join(ROOT, 'src/core/version.ts'), 'utf8').match(/APP_VERSION\s*=\s*'([^']+)'/) || [])[1];
const cacheVersion = (readFileSync(path.join(ROOT, 'src/sw/cache-version.ts'), 'utf8').match(/CACHE_VERSION\s*=\s*'([^']+)'/) || [])[1];

/* ០. ផែនទីទៅប្រភពពិត ៖ checker ប្រាប់ `ZoeW/src/…:<បន្ទាត់>` ជំនួសលេខបន្ទាត់របស់ឯកសារវាស់ */
const sourceMap = createSourceMap();
{
    const walkMapped = (dir) => {
        for (const name of readdirSync(dir).sort()) {
            const full = path.join(dir, name);
            if (statSync(full).isDirectory()) walkMapped(full);
            else if (/\.(tsx?|css)$/.test(name) && !name.endsWith('.d.ts')) {
                sourceMap.addFile('ZoeW/' + path.relative(ROOT, full).split(path.sep).join('/'), readFileSync(full, 'utf8'));
            }
        }
    };
    walkMapped(path.join(ROOT, 'src'));
    sourceMap.addFile('ZoeW/index.html', readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
}

/* ១. app.js ៖ bundle IIFE ដែល **មិន minify** ➜ ឈ្មោះ function នៅដដែល
 *
 * ⛔ បូក **ស្រទាប់ភាពត្រូវគ្នា** ៖ checker ឥរិយាបថរបស់ ZoeW ដើមហៅ
 *    `window.<function>` និងអាន `window.<stateVar>` ព្រោះ `app.js` ចាស់
 *    ជា script សកល។ ស្រទាប់នេះបង្ហាញផ្ទៃដដែល ដោយ *មិនប្តូរកូដផលិតកម្ម*
 *    សោះ — វាកើតតែក្នុង build សម្រាប់ audit ប៉ុណ្ណោះ។ */
function listModules(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) { if (name !== 'app' && name !== 'sw' && name !== 'types' && name !== 'styles') listModules(full, out); }
        else if (full.endsWith('.ts') && !full.endsWith('.d.ts')) out.push(full);
    }
    return out;
}
// រក្សាលំដាប់ទិដ្ឋភាពដើមសម្រាប់ checker ដែលស្រង់កូដតាមទីតាំង។
const moduleFiles = listModules(path.join(ROOT, 'src')).map((file) => ({ file, order: path.relative(ROOT, file).split(path.sep).join('/') }));
for (const name of ['audit-annotate', 'audit-compat', 'expose-globals']) {
    moduleFiles.push({ file: path.join(ROOT, '../tools/audit-tools/zoew/runtime', name + '.ts'), order: 'src/' + name + '.ts' });
}
const modules = moduleFiles.sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : 0)
    .map(({ file }) => './' + path.relative(OUT, file).split(path.sep).join('/').replace(/\.ts$/, ''));
const stateGroups = JSON.parse(readFileSync(path.join(ROOT, '../tools/audit-tools/zoew/runtime/generated-state.json'), 'utf8'));

const entry = path.join(OUT, '_entry.ts');
writeFileSync(entry, `
${modules.map((m, i) => `import * as m${i} from '${m}';`).join('\n')}
import { firebaseState, dataState, scanState, uiState, securityState, lookupState, sheetImportState, ztoState } from '../src/core/state';
import { bootApplication } from '../src/app/lifecycle/boot';
import { createLifecycleScope } from '../src/platform/lifecycle-scope';

const STORES: Record<string, any> = { firebaseState, dataState, scanState, uiState, securityState, lookupState, sheetImportState, ztoState };
const STATE_MAP: Record<string, string> = ${JSON.stringify(Object.fromEntries(Object.entries(stateGroups).flatMap(([store, fields]) => fields.map((f) => [f.name, store]))))};

const w = window as any;
for (const mod of [${modules.map((_, i) => `m${i}`).join(', ')}]) {
    for (const [key, value] of Object.entries(mod)) {
        if (!(key in w)) w[key] = value;
    }
}
for (const [field, store] of Object.entries(STATE_MAP)) {
    Object.defineProperty(w, field, {
        configurable: true,
        get: () => STORES[store][field],
        set: (v) => { STORES[store][field] = v; }
    });
}
bootApplication(createLifecycleScope());
`);
await build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    minify: false,
    treeShaking: false,
    // ⛔ `keepNames` ចាក់ `__name(fn, "…")` ក្នុងតួ function ទាំងអស់ ➜ checker ដែលស្រង់ function ចូល `vm`
    //    ធ្លាក់ `ReferenceError: __name is not defined` (វាស់បាន ៖ ២២ ដង) · ឈ្មោះ function នៅដដែលដោយគ្មានវា
    //    (`minify: false`)
    keepNames: false,
    legalComments: 'none',
    define: { __APP_VERSION__: JSON.stringify(version), __CACHE_VERSION__: JSON.stringify(cacheVersion), __FCM_CONFIGURED__: 'false' },
    outfile: path.join(APP, 'app.js')
});
rmSync(entry);

/*
 * ⛔ **ទិដ្ឋភាពអត្ថបទសម្រាប់ checker** (`app.js` នេះ **មិនដែលរត់** — `index.html` ផ្ទុក build របស់ Vite)។
 *    bundle របស់ esbuild ខាងលើផ្តល់តែ **លំដាប់ module** (dependency) ៖ អត្ថបទរបស់វាប្តូរទម្រង់ (quote ·
 *    `b =>` ➜ `(b) =>` · indent ២ · `const` ➜ `var`) ➜ marker របស់ checker រកមិនឃើញ។ ទិដ្ឋភាពសាងពី
 *    **ប្រភព TypeScript ផ្ទាល់** តាម `scripts/checker-view.mjs` (លុបតែ syntax របស់ type · ផ្ទៀងផ្ទាត់
 *    token ទល់ token ជាមួយ `stripTypeScriptTypes()` របស់ Node)។ `audit-compat.ts`/`expose-globals.ts`/`sw/`
 *    មិនចូល (វាស់តែ/ផ្សេង)។
 */
{
    const appPath = path.join(APP, 'app.js');
    const bundle = readFileSync(appPath, 'utf8');
    const skip = (rel) => /(^|\/)(audit-compat|audit-annotate|expose-globals)\.ts$/.test(rel) || rel.startsWith('src/sw/');
    const order = [...new Set([...bundle.matchAll(/^ {2}\/\/ (src\/[^\n]+?\.ts)$/gm)].map((m) => m[1]))].filter((rel) => !skip(rel));
    if (order.length < 90) throw new Error('build-audit ៖ រក module ក្នុង bundle បាន ' + order.length + ' (ជាន់អប្បបរមា 90)');
    // ⛔ module `.ts` ដែល bundle មិននាំចូល (ប្រើតែដោយ component) ➜ បន្ថែមចុងក្រោយ (ទិដ្ឋភាពត្រូវពេញលេញ)
    const allTs = [];
    const walkTs = (dir) => {
        for (const name of readdirSync(dir)) {
            const full = path.join(dir, name);
            if (statSync(full).isDirectory()) walkTs(full);
            else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) allTs.push(path.relative(ROOT, full).split(path.sep).join('/'));
        }
    };
    walkTs(path.join(ROOT, 'src'));
    for (const rel of allTs.sort()) if (!skip(rel) && !order.includes(rel)) order.push(rel);
    // ⛔ ស្រទាប់ចូល DOM របស់ React ➜ សមមូលដើម (មើល `checker-view.mjs` ចំណុច ៦)
    const refsSrc = readFileSync(path.join(ROOT, 'src/app/refs.ts'), 'utf8');
    const refNames = [...refsSrc.slice(refsSrc.indexOf('REF_NAMES = ['), refsSrc.indexOf('] as const')).matchAll(/'([A-Za-z0-9_]+)'/g)].map((m) => m[1]);
    const tsxSources = [];
    const walkTsx = (dir) => {
        for (const name of readdirSync(dir)) {
            const full = path.join(dir, name);
            if (statSync(full).isDirectory()) walkTsx(full);
            else if (name.endsWith('.tsx')) tsxSources.push(readFileSync(full, 'utf8'));
        }
    };
    walkTsx(path.join(ROOT, 'src/app'));
    const refSelectors = refSelectorsFromJsx(refNames, tsxSources);
    const VIEW_OVERRIDES = {
        'src/app/refs.ts': {
            elementOf: 'function elementOf(name) {\n        const sel = ' + JSON.stringify(refSelectors) + '[name];\n' +
                '        return sel === undefined ? document.getElementById(name) : (sel ? document.querySelector(sel) : null);\n    }'
        },
        // ⛔ ទិដ្ឋភាពគ្មាន `main.tsx` ➜ គ្មាននរណាចុះឈ្មោះ។ ក្នុង App ពិត `connectAppCalls()` រត់មុន render ជានិច្ច (`app-calls.test.ts`)
        'src/core/app-calls.ts': {
            appCallsRegistered: 'function appCallsRegistered(where) { return true; }'
        },
        'src/app/flush.ts': {
            commitNow: 'function commitNow() {}',
            renderNow: 'function renderNow(store) {}'
        },
        // ⛔ ប្រអប់ ៖ `<Modal>` គូរ `uiState.modalDisplay[id]` ជា `style.display` និង meta ជា `data-close` ·
        //    `data-nodismiss` (`Modal.tsx`) ➜ សមមូលដើមគឺ DOM របស់ធាតុ (`el.style.display = …` ដូច App ដើម)។
        //    `modalDisplay` ត្រូវបានចូលប្រើ **តែតាម function ទាំងនេះ** (វាស់រួច ៖ គ្មានអ្នកអាន `uiState.modalDisplay` ផ្ទាល់
        //    ក្រៅ `core/modals.ts` លើកលែង `Modal.tsx`)។
        'src/core/modals.ts': {
            registerModalMeta: 'function registerModalMeta(id, value) {}',
            unregisterModalMeta: 'function unregisterModalMeta(id) {}',
            modalMeta: 'function modalMeta(id) {\n        const el = document.getElementById(id);\n        if (!el) return null;\n' +
                '        const close = el.getAttribute ? el.getAttribute(\'data-close\') : null;\n' +
                '        return { close: close || undefined, noDismiss: !!(el.getAttribute && el.getAttribute(\'data-nodismiss\') === \'true\') };\n    }',
            modalIsMounted: 'function modalIsMounted(id) {\n        return !!document.getElementById(id);\n    }',
            setModalDisplay: 'function setModalDisplay(id, display) {\n        if (!id || !modalIsMounted(id)) return;\n        const el = document.getElementById(id);\n' +
                '        el.style.display = display;\n    }',
            modalIsOpen: 'function modalIsOpen(id) {\n        const el = document.getElementById(id);\n        return !!(el && el.style && el.style.display === \'flex\');\n    }'
        }
    };
    // ⛔ checker ជាច្រើនរក declaration តាម `\n<ចន្លោះ>function X(` (`app.js` ដើមមិនដែលចាប់ផ្តើមដោយ declaration) ➜ module ដំបូងរបស់
    //    bundle (ឧ. `core/elapsed.ts`) ឈរនៅតួអក្សរទី ០ ➜ រកមិនឃើញ ➜ checker ធ្លាក់ទៅ stub ចាស់ស្ងាត់ៗ ➜ ទិដ្ឋភាពចាប់ផ្តើមដោយបន្ទាត់ទទេ
    let text = '\n';
    // ⛔ តួ **ដើម** នៃ function ដែល override ➜ `view-originals.js` ៖ ការយោងក្នុងតួនោះ (ឧ. `commitNow` ➜ `allStores()`)
    //    ជាការយោងពិតក្នុងកូដ ship ដែលទិដ្ឋភាពជំនួស ➜ `function-surface` រាប់វា (បើអត់ វារាយ function រស់ថា «ងាប់»)
    const originals = [];
    // ⛔ តួ **ជំនួស** ➜ `view-overrides.js` ៖ ការយោងដែលមានតែក្នុងទិដ្ឋភាព checker ➜ `function-surface` ដកវាចេញ
    const overrides = [];
    // ⛔ ព្រំដែន module ៖ `app.js` ដើមរៀបម៉ូឌុលជាប់គ្នាក្នុងឯកសារតែមួយ ➜ checker ខ្លះកាត់ «ម៉ូឌុល» តាមទីតាំងអក្សរ
    //    (ឧ. ម៉ូឌុលស្ថានភាព ZTO)។ ក្នុង App React ម៉ូឌុលជា **ឯកសារ** ➜ `audit-module-views.json` ផ្ទុកទិដ្ឋភាពក្នុងមួយឯកសារ
    const moduleViews = {};
    let viewLine = 2;
    const mapView = (rel, lines) => {
        sourceMap.addSegment('app.js', viewLine, 'ZoeW/' + rel, lines);
        viewLine += lines.length;
    };
    for (const rel of order) {
        const file = path.join(ROOT, rel);
        const traced = moduleViewTraced(readFileSync(file, 'utf8'), file);
        // ⛔ `core/app-calls.ts` ៖ `showToast()` … បញ្ជូនបន្តទៅ function **ឈ្មោះដដែល** ដែលស្រទាប់ App ចុះឈ្មោះ។ `app.js` ដើមជា scope តែមួយ
        //    ➜ ឈ្មោះនោះជា function ពិតរួចហើយ ➜ ដកតែជួរបញ្ជូនបន្ត (ឈ្មោះស្ទួន)។ ជួររូបរាងផ្សេងនៅដដែល ➜ ការប្រកាសស្ទួនធ្វើឲ្យ build ធ្លាក់។
        if (rel === 'src/core/app-calls.ts') traced.replace(/^ {4}const (\w+) = \(\.\.\.args\) => appCall\('\1'\)\(\.\.\.args\);\n/gm, (line) => { originals.push('{ ' + line.trim() + ' }'); return ''; });
        for (const [name, replacement] of Object.entries(VIEW_OVERRIDES[rel] || {})) {
            traced.edit([overrideEdit(traced.text, name, replacement, originals)]);
            overrides.push(replacement);
        }
        const view = traced.text;
        text += view;
        moduleViews[rel] = view;
        mapView(rel, traced.lineMap().slice(0, -1));
        // ⛔ state ដើមជា `let` កម្រិតកំពូល (ដូច `app.js` ដើម) ភ្លាមក្រោយឃ្លាំង ➜ dependency របស់តម្លៃដំបូងប្រកាសរួច
        if (rel === 'src/core/state.ts') {
            const offsets = [];
            text += stateDeclarations(view, stateGroups, offsets);
            const lineAt = traced.lineMap();
            mapView(rel, offsets.map((at) => lineAt[view.slice(0, at).split('\n').length - 1]));
        }
    }
    text = text.replace(/__APP_VERSION__/g, JSON.stringify(version)).replace(/__CACHE_VERSION__/g, JSON.stringify(cacheVersion)).replace(/__FCM_CONFIGURED__/g, 'false');
    const aliased = aliasStateFields(text, stateGroups);
    text = aliased.text;
    if (aliased.count < 500) throw new Error('build-audit ៖ ការប្តូរ `<ឃ្លាំង>.<វាល>` តិចពេក ៖ ' + aliased.count);
    const selfRefs = [...text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\1\s*[;,]/g)]
        .map((m) => m[0] + ' (ជួរ ' + text.slice(0, m.index).split('\n').length + ')');
    if (selfRefs.length) throw new Error('build-audit ៖ ការប្តូរ `<ឃ្លាំង>.<វាល>` បង្កើតការប្រកាសដែលយោងខ្លួនឯង (TDZ ក្នុងទិដ្ឋភាព checker) ➜ ប្តូរឈ្មោះអថេរ local ក្នុងប្រភព ៖ ' + selfRefs.join(' · '));
    if (text.split('\n').length !== viewLine) throw new Error('build-audit ៖ ផែនទី ZoeW/dist-audit/ZoeW/app.js ' + viewLine + ' បន្ទាត់ ≠ ទិដ្ឋភាព ' + text.split('\n').length);
    writeFileSync(appPath, text);
    writeFileSync(path.join(APP, 'view-originals.js'), originals.join('\n\n') + '\n');
    writeFileSync(path.join(APP, 'view-overrides.js'), overrides.join('\n\n') + '\n');
    for (const rel of Object.keys(moduleViews)) {
        const v = moduleViews[rel].replace(/__APP_VERSION__/g, JSON.stringify(version)).replace(/__CACHE_VERSION__/g, JSON.stringify(cacheVersion)).replace(/__FCM_CONFIGURED__/g, 'false');
        moduleViews[rel] = aliasStateFields(v, stateGroups).text;
    }
    writeFileSync(path.join(APP, 'audit-module-views.json'), JSON.stringify(moduleViews));
    console.log('ទិដ្ឋភាព checker ៖ module ' + order.length + ' · <ឃ្លាំង>.<វាល> ➜ <វាល> ' + aliased.count);
}

/* ២. សំបកពិត ៖ build របស់ Vite ដដែលនឹងផលិតកម្ម បូក `VITE_EXPOSE_GLOBALS=1`
 *    ➜ checker browser បើក **App React ពិត** (`index.html` · `assets/` ·
 *    `sw.js`) មិនមែនសំបកចាស់ទេ។ `app.js` ខាងលើ **មិនត្រូវ index.html ផ្ទុក**
 *    ទេ ៖ វាមានសម្រាប់តែ checker ដែលស្រង់អត្ថបទ function ចូល `vm` ប៉ុណ្ណោះ។
 *
 * ⛔ កុំប្រើ `index.html` ឬ `netlify.toml` របស់ ZoeW ដើមនៅទីនេះ — នោះជាការវាស់
 *    ឯកសារចាស់ ហើយរាយការណ៍ថាបៃតងលើអ្វីដែលមិន ship។ */
const appJs = readFileSync(path.join(APP, 'app.js'));
const viewOriginals = readFileSync(path.join(APP, 'view-originals.js'));
const viewOverrides = readFileSync(path.join(APP, 'view-overrides.js'));
const moduleViewsJson = readFileSync(path.join(APP, 'audit-module-views.json'));
execFileSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', APP, '--emptyOutDir', '--sourcemap', 'hidden'], {
    cwd: ROOT,
    env: { ...process.env, VITE_EXPOSE_GLOBALS: '1' },
    stdio: ['ignore', 'ignore', 'inherit']
});
writeFileSync(path.join(APP, 'app.js'), appJs);
writeFileSync(path.join(APP, 'view-originals.js'), viewOriginals);
writeFileSync(path.join(APP, 'view-overrides.js'), viewOverrides);
writeFileSync(path.join(APP, 'audit-module-views.json'), moduleViewsJson);
// ⛔ source map របស់ bundle **មិនស្ថិតក្នុង `assets/`** ៖ build ដែល ship គ្មាន `.map` ➜ សំបកវាស់ត្រូវដូចគ្នា។ `hidden` មិនបន្ថែម
//    `sourceMappingURL` ចូល chunk ➜ កូដដែល browser រត់ដដែល ហើយ stack `assets/index-….js:1:234` ប្តូរទៅប្រភពពិតបាន
{
    const maps = {};
    for (const name of readdirSync(path.join(APP, 'assets'))) {
        if (!name.endsWith('.map')) continue;
        const full = path.join(APP, 'assets', name);
        maps['assets/' + name.slice(0, -4)] = compactBundleMap(JSON.parse(readFileSync(full, 'utf8')), 'ZoeW/dist-audit/ZoeW/assets');
        rmSync(full);
    }
    if (!Object.keys(maps).some((name) => /^assets\/index-[^/]+\.js$/.test(name))) throw new Error('build-audit ៖ គ្មាន source map របស់ bundle ចម្បង');
    writeFileSync(path.join(APP, 'audit-bundle-maps.json'), JSON.stringify(maps));
}

/*
 * ២ក. **Service Worker ដែលអានបាន** ៖ Vite (`serviceWorkerPlugin`) ship `sw.js` ដែល **minify** ➜ checker SW ដើម
 *     (`timedFetch` · `revalidateShell` · `SHELL_PATHS` …) រកឈ្មោះមិនឃើញ។ `sw.js` ដើមគឺ `sw.ts` ដែលលុប type ចេញ
 *     បូកថេរ ៣ ជា literal ➜ ទីនេះសាងវាឡើងវិញពី `src/sw/sw.ts` ពិត ដោយយកថេរទាំង ៣ ពី `sw.js` ដែល Vite សាង។
 *     ⛔ ផ្ទៀងផ្ទាត់ ៖ build `sw.ts` ម្តងទៀតជាមួយតម្លៃដែលស្រង់ ➜ ត្រូវ **ស្មើ byte ទល់ byte** នឹងឯកសារដែល ship ➜
 *     តម្លៃត្រឹមត្រូវ ហើយទិដ្ឋភាពជាប្រភពដដែល (type erasure ផ្ទៀងផ្ទាត់ token ទល់ token រួចហើយ)។
 */
{
    const swPath = path.join(APP, 'sw.js');
    const shipped = readFileSync(swPath, 'utf8');
    const acornMod = await import('acorn');
    const arrays = [];
    const versions = [];
    const walk = (n) => {
        if (!n || typeof n.type !== 'string') return;
        if (n.type === 'VariableDeclarator' && n.init) {
            if (n.init.type === 'ArrayExpression' && n.init.elements.every((e) => e && e.type === 'Literal' && typeof e.value === 'string')) arrays.push(n.init.elements.map((e) => e.value));
            if (n.init.type === 'Literal' && n.init.value === cacheVersion) versions.push(n.init.value);
        }
        for (const v of Object.values(n)) {
            if (Array.isArray(v)) v.forEach(walk);
            else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v);
        }
    };
    walk(acornMod.parse(shipped, { ecmaVersion: 'latest' }));
    const isBackend = (a) => a.every((u) => /^\.\/assets\/supabase-backend-[^/]+\.js$/.test(u));
    const core = arrays.filter((a) => a.includes('./index.html'));
    const backend = arrays.filter((a) => !a.includes('./index.html') && isBackend(a));
    const optional = arrays.filter((a) => !a.includes('./index.html') && !isBackend(a));
    if (core.length !== 1 || optional.length !== 1 || backend.length !== 1 || versions.length !== 1) {
        throw new Error('build-audit ៖ ស្រង់ថេររបស់ sw.js មិនបាន (core ' + core.length + ' · optional ' + optional.length + ' · backend ' + backend.length + ' · version ' + versions.length + ')');
    }
    const swSource = readFileSync(path.join(ROOT, 'src/sw/sw.ts'), 'utf8');
    const defines = {
        __CACHE_VERSION__: JSON.stringify(cacheVersion),
        __CORE_SHELL__: JSON.stringify(core[0]),
        __OPTIONAL_SHELL__: JSON.stringify(optional[0]),
        __BACKEND_SHELL__: JSON.stringify(backend[0])
    };
    const rebuilt = await build({
        entryPoints: [path.join(ROOT, 'src/sw/sw.ts')], bundle: true, format: 'iife', target: 'es2020', minify: true, write: false, define: defines
    });
    if (rebuilt.outputFiles[0].text !== shipped) throw new Error('build-audit ៖ sw.ts + ថេរដែលស្រង់ ≠ sw.js ដែល ship');
    const lit = (list) => '[\n' + list.map((u) => '    ' + JSON.stringify(u).replace(/^"|"$/g, "'")).join(',\n') + '\n]';
    const traced = scriptViewTraced(swSource, 'sw.ts', {
        __CACHE_VERSION__: "'" + cacheVersion + "'",
        __CORE_SHELL__: lit(core[0]),
        __OPTIONAL_SHELL__: lit(optional[0]),
        __BACKEND_SHELL__: lit(backend[0])
    });
    const view = traced.text;
    sourceMap.addSegment('sw.js', 1, 'ZoeW/src/sw/sw.ts', traced.lineMap());
    writeFileSync(swPath, view);
    console.log('sw.js ៖ ទិដ្ឋភាពអានបាន ' + view.split('\n').length + ' បន្ទាត់ (សំបកស្នូល ' + core[0].length + ' · ស្រេចចិត្ត ' + optional[0].length + ' · backend ' + backend[0].length + ')');
}

/*
 * ២ខ. **markup ដំបូងរបស់ React ក្នុង `index.html`** ៖ checker ដើមអាន `index.html` ជា **អត្ថបទ** (id · អត្ថបទ ·
 *     ប្រអប់ · ជាន់អប្បបរមានៃទំហំ) ខណៈ `index.html` របស់ App React មានតែ `<div id="root">`។ ការគូរ
 *     **ដំបូង** របស់ React (មុន boot) ជាសមមូលពិតនៃ markup ថេរក្នុង `index.html` ដើម ៖
 *     Chromium ពិតផ្ទុក build វាស់ ➜ `MutationObserver` ថតមាតិកា `#root` **ភ្លាមក្រោយ commit ដំបូង** (microtask
 *     របស់វាឈរមុន microtask boot ដែល `useLayoutEffect` ចាក់) ➜ សរសេរចូល `#root` នៃ `index.html` វាស់។
 *     ⛔ checker browser នៅតែឃើញ App រស់ ៖ `createRoot()` **សម្អាត** កូនរបស់ container នៅ commit ដំបូង។
 */
{
    const { serveDir } = await import('./serve.mjs');
    const { chromium } = await import('playwright-core');
    const { server, port } = await serveDir(APP);
    const browser = await chromium.launch({ executablePath: process.env.ZOEW_TEST_BROWSER || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
    try {
        const page = await browser.newPage();
        // ⛔ attribute ផ្ទេរសកម្មភាព (`data-act` …) ពី prop ពិតរបស់ React — ប្រភពតែមួយ `tools/audit-tools/zoew/runtime/audit-annotate.ts`
        const annotateJs = eraseTypes(readFileSync(path.join(ROOT, '../tools/audit-tools/zoew/runtime/audit-annotate.ts'), 'utf8'), 'audit-annotate.ts').replace(/^export /gm, '');
        await page.addInitScript({ content: annotateJs + '\nwindow.__zoeAnnotate = annotateActions;' });
        await page.addInitScript(() => {
            const w = window;
            w.__zoePrerender = null;
            const mo = new MutationObserver(() => {
                const root = document.getElementById('root');
                if (w.__zoePrerender === null && root && root.children.length) {
                    w.__zoeAnnotated = w.__zoeAnnotate(root);
                    w.__zoePrerender = root.innerHTML;
                    mo.disconnect();
                }
            });
            mo.observe(document, { childList: true, subtree: true });
        });
        await page.goto('http://127.0.0.1:' + port + '/index.html', { waitUntil: 'load' });
        await page.waitForFunction(() => window.__zoePrerender !== null, null, { timeout: 20000 });
        // ⛔ ធាតុម្តងមួយជួរ (indent ៤) ដូច `index.html` ដើម — checker ខ្លះរាប់ជួរ ឬស្វែងរកតាមជួរ
        const markup = await page.evaluate(() => {
            const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
            const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const attr = (v) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
            const lines = [];
            const walk = (node, depth) => {
                const pad = '    '.repeat(depth);
                if (node.nodeType === 3) { const t = node.data.replace(/\s+/g, ' ').trim(); if (t) lines.push(pad + esc(t)); return; }
                if (node.nodeType !== 1) return;
                const tag = node.tagName.toLowerCase();
                const attrs = Array.from(node.attributes).map((a) => ' ' + a.name + (a.value === '' ? '' : '="' + attr(a.value) + '"')).join('');
                if (VOID.has(tag)) { lines.push(pad + '<' + tag + attrs + '>'); return; }
                const kids = Array.from(node.childNodes);
                const onlyText = kids.every((k) => k.nodeType === 3);
                if (onlyText) { lines.push(pad + '<' + tag + attrs + '>' + esc(node.textContent || '') + '</' + tag + '>'); return; }
                lines.push(pad + '<' + tag + attrs + '>');
                for (const k of kids) walk(k, depth + 1);
                lines.push(pad + '</' + tag + '>');
            };
            const host = document.createElement('template');
            host.innerHTML = window.__zoePrerender;
            for (const k of Array.from(host.content.childNodes)) walk(k, 1);
            return '\n' + lines.join('\n') + '\n';
        });
        const htmlPath = path.join(APP, 'index.html');
        const html = readFileSync(htmlPath, 'utf8');
        if (!html.includes('<div id="root"></div>')) throw new Error('build-audit ៖ រក `<div id="root"></div>` ក្នុង index.html មិនឃើញ');
        const annotated = await page.evaluate(() => window.__zoeAnnotated);
        if (annotated < 80) throw new Error('build-audit ៖ ធាតុដែលមាន `data-act` តិចពេក ៖ ' + annotated);
        if (markup.length < 30000 || markup.split('\n').length < 400) throw new Error('build-audit ៖ markup ដំបូងតូចពេក ៖ ' + markup.length + ' តួ · ' + markup.split('\n').length + ' ជួរ');
        // ⛔ `index.html` ដែល **ship ពិត** (`#root` ទទេ) រក្សាទុកជា `index.shipped.html` ៖ ផ្លូវ «bundle ដួល» ត្រូវវាស់លើ
        //    អ្វីដែលអ្នកប្រើទទួល — markup prerender ខាងក្រោមមិនមែនជារបស់ផលិតកម្មទេ (វានឹងបន្សល់ផ្ទាំង boot ក្លែង)
        writeFileSync(path.join(APP, 'index.shipped.html'), html);
        const measured = html.replace('<div id="root"></div>', '<div id="root">' + markup + '</div>');
        const rootStart = html.slice(0, html.indexOf('<div id="root"></div>')).split('\n').length;
        const mappedRows = sourceMap.addMarkup('index.html', measured, { start: rootStart, end: rootStart + markup.split('\n').length - 1 }, 'ZoeW/index.html');
        if (mappedRows < 400) throw new Error('build-audit ៖ ផែនទី index.html តិចពេក ៖ ' + mappedRows);
        writeFileSync(htmlPath, measured);
        console.log('index.html ៖ markup ដំបូងរបស់ React ' + markup.length + ' តួ · ' + markup.split('\n').length + ' ជួរ · data-act ' + annotated);
    } finally {
        await browser.close();
        server.close();
    }
}

/*
 * ២គ. **component ពិតសម្រាប់ checker `vm`** (`react-render.cjs`) ៖ App ដើមគូរតារាង/កាតដោយ `innerHTML` ក្នុង function
 *     អាជីវកម្ម ➜ checker `vm` អាន HTML នោះ។ ក្នុង App React function អាជីវកម្មសរសេរ **view model** ក្នុងឃ្លាំង ហើយ
 *     **JSX** គូរ ➜ HTML ដែលអ្នកប្រើឃើញ មិនមែនជាលទ្ធផលរបស់ function ទៀតទេ។ bundle នេះ (node · CJS) ផ្ទុក component
 *     ទាំងអស់ក្រោម `src/app/components` បូកឃ្លាំង និង `renderToStaticMarkup()` ➜ `tools/audit-tools/react-view.js`
 *     (`renderComponent()`) ចាក់ view model ដែល function ពិតផលិតក្នុង `vm` ចូលឃ្លាំង ហើយគូរ **JSX ពិត** ជា HTML ។
 *     ⛔ មិនមែនការចម្លង markup ក្នុង checker ៖ mutation លើ JSX ក៏ត្រូវចាប់បានដែរ។
 */
{
    const components = [];
    const walkComponents = (dir) => {
        for (const name of readdirSync(dir).sort()) {
            const full = path.join(dir, name);
            if (statSync(full).isDirectory()) walkComponents(full);
            else if (name.endsWith('.tsx')) components.push(path.relative(ROOT, full).split(path.sep).join('/'));
        }
    };
    walkComponents(path.join(ROOT, 'src/app/components'));
    if (components.length < 50) throw new Error('build-audit ៖ component តិចពេក ៖ ' + components.length);
    // ⛔ module `.ts` (មិនមែន `app/` · `sw/`) ៖ JSX ខ្លះហៅ helper ដែលអាន state កម្រិត module (ឧ. `emptyViewMessage()` ➜
    //    `dbListenerPendingPaths`) ➜ `renderFromContext()` ធ្វើសមកាលកម្ម `Set`/`Map` ដែលបាន export ពី `vm` មុនគូរ
    const stateModules = modules.filter((m) => !/\/(audit-compat|audit-annotate|expose-globals)$/.test(m));
    const ssrEntry = path.join(OUT, '_ssr_entry.tsx');
    writeFileSync(ssrEntry, components.map((rel, i) => `export * as c${i} from '../${rel.replace(/\.tsx$/, '')}';`).join('\n') +
        '\n' + stateModules.map((rel, i) => `export * as s${i} from '${rel}';`).join('\n') +
        `\nexport const STATE_MODULES = ${JSON.stringify(stateModules)};` +
        `\nexport * as stores from '../src/core/state';\nexport { renderToStaticMarkup } from 'react-dom/server';\n` +
        // ⛔ function ពិតហៅឡើងលើតាមតារាង `core/app-calls.ts` ➜ ចុះឈ្មោះដូច App ពិតពេលបើក
        `import { connectAppCalls } from '../src/app/lifecycle/app-calls';\nconnectAppCalls();\n` +
        `export { createElement } from 'react';\nexport const FILES = ${JSON.stringify(components)};\n` +
        // ⛔ វាលដែលទិដ្ឋភាព checker ប្រកាសជា `let` កម្រិតកំពូល (`<ឃ្លាំង>.<វាល>` ➜ `<វាល>`) ➜ `renderFromContext()` ចម្លងវាពី `vm`
        `export const STATE_FIELDS = ${JSON.stringify(Object.fromEntries(Object.entries(stateGroups).map(([store, fields]) => [store, fields.map((f) => f.name)])))};\n`);
    try {
        await build({
            entryPoints: [ssrEntry],
            bundle: true,
            platform: 'node',
            format: 'cjs',
            target: 'node18',
            jsx: 'automatic',
            logLevel: 'error',
            legalComments: 'none',
            define: { __APP_VERSION__: JSON.stringify(version), __CACHE_VERSION__: JSON.stringify(cacheVersion), 'process.env.NODE_ENV': '"production"' },
            loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
            outfile: path.join(APP, 'react-render.cjs')
        });
    } finally {
        rmSync(ssrEntry);
    }
    console.log('react-render.cjs ៖ component ' + components.length);
}

/*
 * ២ឃ. **ទិដ្ឋភាពអត្ថបទនៃ JSX** (`components.js`) ៖ ក្នុង App ដើម ការយោង function (handler · helper) ទាំងអស់រស់ក្នុង
 *     `app.js` ➜ checker ដែលរាប់ការយោង (`function-surface` …) ឃើញវា។ ក្នុង App React ការយោងជាច្រើនរស់ក្នុង `.tsx`
 *     (`onClick={togglePanelFromHandle}` …) ➜ ឯកសារនេះផ្ទុក `.tsx` ទាំងអស់ក្រោម `src/` ដែល esbuild បម្លែង (JSX ➜ JS ·
 *     លុប type) ⛔ **មិនរត់** — សម្រាប់តែការអានជាអត្ថបទ។ ឯកសារនីមួយៗចាប់ផ្តើមដោយ marker `// === <ផ្លូវ>`
 *     ហើយជា **module ដាច់ដោយឡែក** (import/export នៅដដែល) ➜ checker ត្រូវ tokenize មិនមែន parse ទាំងមូល។
 */
{
    const { transform } = await import('esbuild');
    const tsxFiles = [];
    const walkAll = (dir) => {
        for (const name of readdirSync(dir).sort()) {
            const full = path.join(dir, name);
            if (statSync(full).isDirectory()) walkAll(full);
            else if (name.endsWith('.tsx')) tsxFiles.push(full);
        }
    };
    walkAll(path.join(ROOT, 'src'));
    let text = '';
    for (const file of tsxFiles) {
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        const out = await transform(readFileSync(file, 'utf8'), {
            loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'es2020', legalComments: 'none', sourcefile: rel, sourcemap: 'external'
        });
        sourceMap.addSegment('components.js', text.split('\n').length + 1, 'ZoeW/' + rel, sourceMap.linesFromMap(out.code, out.map));
        text += '// === ' + rel + '\n' + out.code + '\n';
    }
    if (tsxFiles.length < 50) throw new Error('build-audit ៖ .tsx តិចពេក ៖ ' + tsxFiles.length);
    writeFileSync(path.join(APP, 'components.js'), text);
    console.log('ZoeW/dist-audit/ZoeW/components.js ៖ .tsx ' + tsxFiles.length + ' ឯកសារ · ' + text.split('\n').length + ' បន្ទាត់');
}

/* ៣. ឯកសារ repo ដែល checker អានជាអត្ថបទ — **ច្បាប់ចម្លងពី tree ថ្មី** */
// ⛔ `style.css` = CSS ដែល **ship ពិត** ៖ រាល់ `.css` ដែល `src/main.tsx` នាំចូល តាមលំដាប់នាំចូល (Vite ប្រមូលវាចូល
//    bundle តែមួយតាមលំដាប់នោះ ➜ cascade ដដែល) · comment ត្រូវលុប (Vite minify លុបវា)។ ⛔ ការចម្លងតែ `app.css`
//    ធ្វើឲ្យ CSS ដែលមានតែក្នុង React (`react-root.css` · `native.css`) **មើលមិនឃើញ** ដោយ checker CSS ស្តាទិច
//    (`css-classes` · `css-media-override` · `fluid-type-focus` · `css-var`)។
{
    const mainTsx = readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf8');
    const cssImports = [...mainTsx.matchAll(/^import '\.\/(styles\/[\w-]+\.css)';$/gm)].map((m) => m[1]);
    if (cssImports[0] !== 'styles/app.css' || cssImports.length < 2) throw new Error('build-audit ៖ អាន CSS ដែល main.tsx នាំចូលមិនបាន ៖ ' + cssImports.join(' · '));
    let cssLine = 1;
    const css = cssImports.map((rel) => {
        const traced = new TracedText(readFileSync(path.join(ROOT, 'src', rel), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
        if (/\/\*|\*\//.test(traced.text)) throw new Error('build-audit ៖ លុប comment ពី ' + rel + ' មិនស្អាត');
        const lines = traced.replace(/(?<=\n\n)\n+/g, '').lineMap();
        sourceMap.addSegment('style.css', cssLine, 'ZoeW/src/' + rel, lines);
        cssLine += lines.length;
        return traced.text;
    }).join('\n');
    writeFileSync(path.join(APP, 'style.css'), css);
    console.log('ZoeW/dist-audit/ZoeW/style.css ៖ ' + cssImports.join(' + '));
}
for (const f of ['netlify.toml', 'package.json', 'package-lock.json', 'README.md', '.env.android']) {
    cpSync(path.join(ROOT, f), path.join(APP, f));
}
cpSync(path.join(ROOT, 'netlify', 'functions'), path.join(APP, 'netlify', 'functions'), { recursive: true });
cpSync(path.join(ROOT, 'netlify', 'lib'), path.join(APP, 'netlify', 'lib'), { recursive: true });
// ⛔ ឯកសារដែល `.md` យោង (`docs/zoew/*` · `ZoeW/public/guide.html`) ត្រូវមានក្នុង tree វាស់ដែរ ➜ `doc-scope` វាស់
//    តំណពិត (បើអត់ វារាយតំណដាច់ ដែលមិនដាច់ក្នុង repo — ឬអាក្រក់ជាងនោះ ៖ ការដាច់ពិតលាក់ក្នុងសំណុំក្លែង)
// ⛔ តំណទៅ **ប្រភព** (`../src/core/version.ts` · `public/guide.html` · `resources/icon.svg`) ៖ tree វាស់មិនដឹក `src/` ទេ
//    (checker ដែលស្កេន `ZoeW/**` នឹងឃើញកូដ ២ ច្បាប់) ➜ បញ្ជីឯកសារប្រភពពិត (ផ្លូវតែប៉ុណ្ណោះ) ឲ្យ `doc-scope` វាស់តំណ
{
    const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-audit', '.git', '.gradle', 'build', '.idea']);
    const files = [];
    const walkSource = (dir, rel) => {
        for (const name of readdirSync(dir).sort()) {
            if (SKIP_DIRS.has(name)) continue;
            const full = path.join(dir, name);
            const next = rel ? rel + '/' + name : name;
            if (statSync(full).isDirectory()) walkSource(full, next);
            else files.push(next);
        }
    };
    walkSource(ROOT, '');
    if (files.length < 200 || !files.includes('src/core/version.ts')) throw new Error('build-audit ៖ បញ្ជីឯកសារប្រភពខ្លីពេក ៖ ' + files.length);
    writeFileSync(path.join(APP, 'audit-source-files.json'), JSON.stringify(files) + '\n');
}

writeFileSync(path.join(APP, 'audit-source-map.json'), JSON.stringify(sourceMap));
console.log('ផែនទីប្រភព ៖ ' + Object.entries(sourceMap.views).map(([name, segs]) => name + ' ' + segs.reduce((n, s) => n + s[2].length, 0)).join(' · '));

console.log('dist-audit រួចរាល់ ៖', APP);
console.log('ទិដ្ឋភាពកូដ App ៖', readFileSync(path.join(APP, 'app.js'), 'utf8').split('\n').length, 'បន្ទាត់');
