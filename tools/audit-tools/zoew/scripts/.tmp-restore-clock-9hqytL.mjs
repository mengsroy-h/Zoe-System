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
const OUT = "/home/user/Zoe-System/ZoeW/.tmp-restore-clock-9hqytL";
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

