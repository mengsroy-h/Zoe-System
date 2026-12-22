// ⛔ ម៉ូឌុលរួម (មិនមែន checker) ៖ **ចង្អុលកន្លែងកំហុសពិត**។
//
// ZoeW ជា React (`ZoeW/src/**`) តែ checker វាស់ឯកសារដែល build បង្កើតក្នុង `ZoeW/dist-audit` (`app.js` · `sw.js` ·
// `components.js` · `style.css` · `index.html` prerender · `assets/*.js`)។ លេខបន្ទាត់របស់ឯកសារទាំងនោះមិនមានក្នុង project ➜
// ម៉ូឌុលនេះប្តូរវាទៅ `ZoeW/src/…:<បន្ទាត់>` តាម `audit-source-map.json` ហើយបន្ថែមក្រោមសារ FAIL នីមួយៗ ៖
//
//   📍 កូដ   ៖ ZoeW/src/features/barcode-ops.ts:84 removeSingleBarcode()
//   📍 តេស្ត ៖ tools/audit-tools/money-guardian-test.js:120
//
//   - `at(view, line, app?)` ៖ បន្ទាត់ទិដ្ឋភាព ➜ អត្ថបទ `ZoeW/src/…:<បន្ទាត់>` (App vanilla ZoeKeyGen ➜ ឯកសារពិតរបស់វា)
//   - `install()` ៖ ភ្ជាប់ទៅ `console` នៃ process របស់ checker (`run-all.sh` preload · `react-view.js` ហៅវា)
//
// ⛔ ម៉ូឌុលនេះ **មិនប្តូរសាលក្រម** ៖ វាបន្ថែមបន្ទាត់ពន្យល់ក្រោយសារ FAIL ប៉ុណ្ណោះ។ កំហុសខាងក្នុងត្រូវលេប (checker នៅតែធ្លាក់
//    ដោយមូលហេតុដើម) ហើយបន្ទាត់ដែលវាបន្ថែមមិនចាប់ផ្តើមដោយ FAIL · ❌ · SKIP · ok ទេ (`runall_judge` អានសញ្ញាទាំងនោះ)។
// ⛔ ផែនទីផ្ទុកតែពេលមានសារកំហុស ឬលេខបន្ទាត់ត្រូវប្តូរ ➜ ការរត់បៃតងមិនចំណាយអ្វី។
'use strict';
const fs = require('fs');
const path = require('path');

const TOOLS = __dirname;
const VIEW_FILES = ['app.js', 'sw.js', 'components.js', 'style.css', 'index.html'];
const FAIL_LINE = /^\s*(?:FAIL\b|\[FAIL\]|\*\*\* FAIL|❌|✗)/;
// សេចក្តីសង្ខេបចុងក្រោយ («❌ ធ្លាក់ 3/71» · «FAIL 2 / ok 40») មិនមានព័ត៌មានកន្លែង ➜ មិនពន្យល់ម្តងទៀត
const SUMMARY_LINE = /^\s*(?:❌\s*(?:ធ្លាក់)?|FAIL)\s*\d|^\s*❌\s*ធ្លាក់\s*(?:$|\()/;
const EXACT_PLACE = /(?:^|[^\w./-])(?:ZoeW|ZoeKeyGen|supabase|tools|docs)\/[\w./@-]+\.\w+:\d+/;
const CONTINUES = /^(?!\s*\n\S)\s+(?!(?:ok|FAIL|SKIP|PASS)\b|❌|✅|✗|\*\*\*|===|---)\S/;
const VIEW_REF = /\bZoeW\/(app\.js|sw\.js|components\.js|style\.css|index\.html):(\d+)(?::\d+)?/g;
const BUNDLE_REF = /(?:https?:\/\/[^\s/()]+\/)?(assets\/[\w.-]+\.js):(\d+):(\d+)/g;
// ឈ្មោះទិដ្ឋភាពគ្មាន App (`style.css:1653`) ៖ App មកពីសារ FAIL ខាងលើ ឬពី checker
const BARE_REF = /(?<![\w./@-])(app\.js|sw\.js|components\.js|style\.css|index\.html):(\d+)\b/g;
const REWRITE = /ZoeW\/[\w.-]+\.(?:js|css|html|json)\b|assets\/[\w.-]+\.js:\d|evalmachine\.|SyntaxError: [^\n]*\(\d+:\d+\)/;
const MAX_NOTES = 25;

const realOf = (file) => { try { return fs.realpathSync(file); } catch (e) { return path.resolve(file); } };
const posix = (file) => file.split(path.sep).join('/');
const toolsReal = realOf(TOOLS);

// ── root ដែល checker កំពុងវាស់ ─────────────────────────────────────────────────────────
let mainSource = null;
function mainFile() { return process.argv[1] ? realOf(process.argv[1]) : ''; }
function readMain() {
    if (mainSource === null) { try { mainSource = fs.readFileSync(mainFile(), 'utf8'); } catch (e) { mainSource = ''; } }
    return mainSource;
}
function measuredRoot() {
    for (const m of readMain().matchAll(/process\.env\.([A-Z][A-Z0-9_]*_APP_DIR)\b/g)) {
        if (process.env[m[1]]) return path.resolve(process.env[m[1]]);
    }
    return path.resolve(TOOLS, '../..');
}
/** ឈ្មោះប្រភពពិតសម្រាប់សារ checker ៖ ZoeW ជា React ➜ ថត/ឯកសារក្នុង `ZoeW/src` · ZoeKeyGen ជា vanilla ➜ ឯកសារផ្ទាល់ */
const ZOEW_SOURCE = { 'app.js': 'ZoeW/src/**', 'sw.js': 'ZoeW/src/sw/sw.ts', 'style.css': 'ZoeW/src/styles/*.css', 'index.html': 'JSX (ZoeW/src/app)', 'components.js': 'ZoeW/src/app (*.tsx)' };
function sourceLabel(app, view) {
    return app === 'ZoeW' && ZOEW_SOURCE[view] ? ZOEW_SOURCE[view] : app + '/' + view;
}
/** root នៃ project ដែលអ្នកកែ (root វាស់រស់ក្រោម `ZoeW/dist-audit/measure-root`) */
function repoRoot(root) {
    const parts = posix(root).split('/ZoeW/dist-audit/');
    return parts.length > 1 ? parts[0] : root;
}

// `async createUser(email: string) {` ក្នុង object ដែល Edge Function ប្រគល់
const METHOD = /^\s+(?:async\s+)?(?!(?:if|for|while|switch|catch|function|return|with)\b)([A-Za-z_$][\w$]*)\s*\([^;]*\{\s*$/;
const loaded = new Map();
function locator(root) {
    const base = path.resolve(root || measuredRoot());
    if (!loaded.has(base)) loaded.set(base, createLocator(base));
    return loaded.get(base);
}

function createLocator(root) {
    const project = repoRoot(root);
    const readJson = (name) => {
        for (const dir of [path.join(root, 'ZoeW'), root, path.join(root, 'ZoeW/dist-audit/ZoeW')]) {
            const file = path.join(dir, name);
            if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
        }
        return null;
    };
    let map;
    let bundles;
    const sourceMap = () => (map === undefined ? (map = readJson('audit-source-map.json')) : map);
    const decoded = new Map();

    const stale = new Map();
    const staleNote = (id) => {
        if (!stale.has(id)) {
            let note = '';
            try {
                const text = fs.readFileSync(path.join(project, map.files[id]), 'utf8').replace(/\r\n/g, '\n');
                if (require('crypto').createHash('sha1').update(text).digest('hex').slice(0, 12) !== map.hashes[id]) note = ' (ប្រភពប្រែក្រោយ build វាស់ ➜ សាង root វាស់ម្តងទៀត)';
            } catch (e) {}
            stale.set(id, note);
        }
        return stale.get(id);
    };

    /** បន្ទាត់ក្នុងទិដ្ឋភាព ➜ `{ file, line }` ពិត ឬ null */
    function line(view, number) {
        const m = sourceMap();
        const segments = m && m.views[view];
        if (!segments) return null;
        let low = 0;
        let high = segments.length - 1;
        while (low < high) {
            const mid = (low + high + 1) >> 1;
            if (segments[mid][0] <= number) low = mid; else high = mid - 1;
        }
        const [from, id, lines] = segments[low];
        if (number < from) return null;
        const offset = number - from;
        if (view !== 'index.html' && offset >= lines.length) return null;
        let k = Math.min(offset, lines.length - 1);
        while (k > 0 && !lines[k]) k--;
        return lines[k] ? { file: m.files[id], line: lines[k], id } : null;
    }

    /** បន្ទាត់ក្នុងទិដ្ឋភាព **module មួយ** (`audit-module-views.json` · ផ្នែក `// === …` នៃ `components.js`) ➜ ទីតាំងពិត */
    function moduleAt(modulePath, number, view) {
        const m = sourceMap();
        const target = 'ZoeW/' + modulePath;
        const segment = m && (m.views[view || 'app.js'] || []).find((s) => m.files[s[1]] === target);
        return segment ? at(view || 'app.js', segment[0] + Number(number) - 1) : target + ':' + number;
    }

    /** ឯកសារវាស់ដែលជាច្បាប់ចម្លងផ្ទាល់ ➜ ផ្លូវពិត (`boot-flags.js` ក្នុង root វាស់ ➜ `ZoeW/public/boot-flags.js`) */
    function file(rel) {
        const name = posix(rel);
        if (!name.startsWith('ZoeW/') || fs.existsSync(path.join(project, name))) return name;
        const pub = 'ZoeW/public/' + name.slice(5);
        return fs.existsSync(path.join(project, pub)) ? pub : name;
    }

    /** អត្ថបទទីតាំងសម្រាប់បោះពុម្ព */
    function at(view, number, app) {
        const name = String(app || 'ZoeW').replace(/\/.*$/, '');
        if (name === 'ZoeW' && VIEW_FILES.includes(view)) {
            const found = line(view, Number(number));
            if (found) return found.file + ':' + found.line + staleNote(found.id);
            if (sourceMap()) return sourceLabel(name, view) + ' (ទិដ្ឋភាព build ' + view + ' បន្ទាត់ ' + number + ')';
        }
        return file(name + '/' + view) + ':' + number;
    }

    function bundle(asset, number, column) {
        if (bundles === undefined) bundles = readJson('audit-bundle-maps.json');
        if (!bundles || !bundles[asset]) return null;
        if (!decoded.has(asset)) decoded.set(asset, new (require('module').SourceMap)(bundles[asset]));
        const entry = decoded.get(asset).findEntry(Number(number) - 1, Math.max(0, Number(column) - 1));
        if (!entry || !entry.originalSource) return null;
        return entry.originalSource + ':' + (entry.originalLine + 1) + (entry.name ? ' ' + entry.name + '()' : '');
    }

    // ── ឈ្មោះដែលប្រកាសក្រៅ `ZoeW/src` ៖ Function Netlify · SQL · Edge Function · ZoeKeyGen ──────────
    let extra;
    function extraNames() {
        if (extra) return extra;
        extra = { ZoeKeyGen: Object.create(null), other: Object.create(null), methods: Object.create(null) };
        const scan = (dir, table, filter) => {
            let names;
            try { names = fs.readdirSync(path.join(root, dir)).sort(); } catch (e) { return; }
            for (const name of names) {
                if (name === 'node_modules' || name === 'vendor' || name.startsWith('.')) continue;
                const rel = dir + '/' + name;
                let info;
                try { info = fs.statSync(path.join(root, rel)); } catch (e) { continue; }
                if (info.isDirectory()) { scan(rel, table, filter); continue; }
                if (!filter.test(name) || info.size > 4e6) continue;
                fs.readFileSync(path.join(root, rel), 'utf8').split('\n').forEach((text, i) => {
                    const m = /^\s*(?:export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*[(<]/.exec(text)
                        || /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(text)
                        || /^\s*create\s+(?:or\s+replace\s+)?function\s+(?:[\w"]+\.)?"?([A-Za-z_][\w]*)"?\s*\(/i.exec(text);
                    const method = !m && /^supabase\/functions\//.test(rel) && METHOD.exec(text);
                    if (method) (extra.methods[method[1]] = extra.methods[method[1]] || []).push({ file: rel, line: i + 1, isFunction: true, nested: true });
                    // SQL ៖ និយមន័យចុងក្រោយ (migration ថ្មីជាងគេ) ជារបស់ដែលរត់
                    if (!m) return;
                    const sql = name.endsWith('.sql');
                    (table[m[1]] = (table[m[1]] || []).filter((old) => !sql || !old.file.endsWith('.sql')))
                        .push({ file: rel, line: i + 1, isFunction: /\bfunction\b|=>/i.test(text), nested: !sql && /^\s/.test(text) });
                });
            }
        };
        scan('ZoeKeyGen', extra.ZoeKeyGen, /\.m?js$/);
        for (const dir of ['ZoeW/netlify', 'supabase/functions', 'tools/zto-import', 'tools/firebase-provision']) scan(dir, extra.other, /\.(?:[cm]?js|ts)$/);
        scan('supabase/migrations', extra.other, /\.sql$/);
        return extra;
    }

    /** ឈ្មោះ ➜ គ្រប់កន្លែងប្រកាសពិត `[{ file, line, isFunction, nested }]` (function ក្នុង function មាន `nested`) */
    function sites(symbol, app) {
        const m = sourceMap();
        const own = (table) => (table && Object.prototype.hasOwnProperty.call(table, symbol) ? table[symbol] : []);
        const mapped = (table, nested) => own(table).map(([id, number, fn]) => ({ file: m.files[id], line: number, id, isFunction: fn === 1, nested }));
        const other = (table) => (/[A-Z_]/.test(symbol.slice(1)) ? table[symbol] || [] : []);
        let found = [];
        if (app === 'ZoeKeyGen') found = other(extraNames().ZoeKeyGen);
        else if (m) {
            found = mapped(m.names, false).concat(mapped(m.nested, true));
            if (!found.length) found = mapped(m.ids, false).slice(0, 1);
        }
        return found.length ? found : other(extraNames().other);
    }

    const methods = (symbol) => extraNames().methods[symbol] || [];
    /** ឈ្មោះឯកសារទទេ (`admin-deps.ts`) ដែលមានតែមួយគត់ក្នុងកូដ project ➜ ផ្លូវពេញ */
    let basenames;
    function only(name) {
        if (!basenames) {
            basenames = new Map();
            const scan = (dir) => {
                let entries;
                try { entries = fs.readdirSync(path.join(project, dir), { withFileTypes: true }); } catch (e) { return; }
                for (const entry of entries) {
                    const rel = dir + '/' + entry.name;
                    if (/^(?:node_modules|vendor|dist|dist-audit|build|audit-tools|\..*)$/.test(entry.name)) continue;
                    if (fs.statSync(path.join(project, rel), { throwIfNoEntry: false })?.isDirectory()) scan(rel);
                    else basenames.set(entry.name, basenames.has(entry.name) ? '' : rel);
                }
            };
            ['ZoeW', 'ZoeKeyGen', 'supabase', 'tools'].forEach(scan);
        }
        return basenames.get(name) || '';
    }

    const placeOf = (site) => site.file + ':' + site.line + (site.id === undefined ? '' : staleNote(site.id));

    /** លេខបន្ទាត់របស់ឯកសារវាស់ក្នុងអត្ថបទ ➜ ទីតាំងពិត */
    function rewrite(text) {
        let out = text;
        if (out.includes('ZoeW/')) {
            out = out.replace(VIEW_REF, (whole, view, number) => {
                const found = line(view, Number(number));
                return found ? found.file + ':' + found.line : whole;
            });
            out = out.replace(/(?<![\w/.-])ZoeW\/([\w.-]+\.(?:js|html|json)):(\d+)/g, (whole, name, number) => file('ZoeW/' + name) + ':' + number);
            if (sourceMap()) out = out.replace(/(?<![\w/-])ZoeW\/(app\.js|sw\.js|style\.css|components\.js)(?!:\d|\w)/g, (whole, view) => sourceLabel('ZoeW', view));
        }
        if (out.includes('assets/')) out = out.replace(BUNDLE_REF, (whole, asset, number, column) => bundle(asset, number, column) || whole);
        return out;
    }

    return { root, project, line, at, moduleAt, file, sites, methods, only, placeOf, bundle, rewrite, hasMap: () => !!sourceMap() };
}

// ── កន្លែងក្នុង checker ───────────────────────────────────────────────────────────────
const parsed = new Map();
function acorn() {
    return require(require.resolve('acorn', { paths: [path.join(repoRoot(path.resolve(TOOLS, '../..')), 'ZoeW'), TOOLS, process.cwd(), ...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)] }));
}
function each(node, visit, parents) {
    if (!node || typeof node.type !== 'string') return;
    visit(node, parents);
    const chain = parents.concat(node);
    for (const key in node) {
        if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') continue;
        const value = node[key];
        if (Array.isArray(value)) for (const item of value) each(item, visit, chain);
        else if (value && typeof value === 'object') each(value, visit, chain);
    }
}
const FUNCTION = /^(?:Function|ArrowFunction)/;
function checkerInfo(file) {
    if (parsed.has(file)) return parsed.get(file);
    let info = null;
    try {
        const source = fs.readFileSync(file, 'utf8');
        const ast = acorn().parse(source, { ecmaVersion: 'latest', sourceType: file.endsWith('.mjs') ? 'module' : 'script', locations: true, allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true });
        const functions = [];
        const calls = [];
        const strings = [];
        const local = new Set();
        const mocked = new Set();
        const joined = [];
        const declared = [];
        const assigned = [];
        const identifiers = [];
        const names = (pattern, scope, init) => {
            if (!pattern) return;
            if (pattern.type === 'Identifier') { local.add(pattern.name); declared.push({ name: pattern.name, scope, init }); }
            else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((p) => names(p.value || p.argument, scope));
            else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((p) => names(p, scope));
            else if (pattern.type === 'AssignmentPattern') names(pattern.left, scope);
            else if (pattern.type === 'RestElement') names(pattern.argument, scope);
        };
        each(ast, (node, parents) => {
            if (FUNCTION.test(node.type)) { functions.push({ node, parents }); if (node.id) local.add(node.id.name); node.params.forEach((param) => names(param, node)); }
            else if (node.type === 'CallExpression') {
                calls.push({ node, parents });
                if (node.callee.type === 'MemberExpression' && /^(?:join|resolve)$/.test(node.callee.property.name)) joined.push(node.arguments.filter((a) => typeof a.value === 'string').map((a) => a.value).join('/'));
            }
            else if (node.type === 'VariableDeclarator') names(node.id, [...parents].reverse().find((parent) => FUNCTION.test(parent.type) || /^(?:BlockStatement|Program|For\w*Statement)$/.test(parent.type)), node.init);
            else if (node.type === 'AssignmentExpression' && node.operator === '=' && node.left.type === 'Identifier') assigned.push({ name: node.left.name, start: node.start, init: node.right });
            else if (node.type === 'Identifier') {
                const parent = parents[parents.length - 1];
                if (!parent || parent.computed || (parent.type !== 'MemberExpression' || parent.property !== node) && (parent.type !== 'Property' || parent.shorthand || parent.key !== node)) identifiers.push({ name: node.name, start: node.start });
            }
            else if (node.type === 'Property' && FUNCTION.test(node.value.type) && node.key.type === 'Identifier') mocked.add(node.key.name);
            else if (node.type === 'Literal' && typeof node.value === 'string') strings.push({ text: node.value, node, parents });
            else if (node.type === 'TemplateLiteral') for (const q of node.quasis) strings.push({ text: q.value.cooked || '', node: q, parents: parents.concat(node) });
        }, []);
        const values = new Set(strings.map((s) => s.text));
        info = { file, source, functions, calls, strings, declared, assigned, identifiers, local, mocked, values, paths: [...new Set([...joined, ...values])].filter((text) => text && !/\s/.test(text)) };
        info.apps = checkerApps(info);
    } catch (e) {}
    parsed.set(file, info);
    return info;
}
/** App ដែល checker បើកវាស់ ៖ ផ្លូវឯកសារ និងឈ្មោះ App ក្នុង string របស់វា (មិនមែន comment ឬស្លាក) */
function checkerApps(info) {
    const zoew = info.paths.some((text) => /(?:^|\/)ZoeW(?:$|\/(?:$|app\.js|sw\.js|components\.js|index\.html|style\.css|src|dist))/.test(text)) || /\breadAppCode\((?![^)]*ZoeKeyGen)|audit-module-ast/.test(info.source);
    const keygen = info.paths.some((text) => /(?:^|\/)ZoeKeyGen(?:$|\/)/.test(text));
    if (!keygen) return ['ZoeW'];
    if (!zoew) return ['ZoeKeyGen'];
    return /^key(?:gen|list)-/.test(path.basename(info.file)) ? ['ZoeKeyGen', 'ZoeW'] : ['ZoeW', 'ZoeKeyGen'];
}
/** App ដែលសារកំហុសនិយាយដល់ ៖ សារប្រាប់ឈ្មោះ App ➜ App នោះ · មិនប្រាប់ ➜ App ដែល checker បើកវាស់ · ប្រាប់តែ App គូប្រៀប ➜ App ដែលវាស់មុន */
function appsOf(info, message) {
    // ផ្លូវពេញក្នុង stack (`/…/Zoe-System/ZoeW/dist-audit/…`) ប្រាប់ទីតាំងរបស់ checker មិនមែនឈ្មោះ App
    const text = message.replace(/(?<![\w.*-])\/(?:[\w.@-]+\/)+[\w.@-]*/g, '');
    const named = ['ZoeW', 'ZoeKeyGen'].filter((app) => new RegExp('\\b' + app + '\\b').test(text));
    if (!info) return named.length ? named : ['ZoeW'];
    if (!named.length) return info.apps;
    const peer = named.length === 1 && named[0] !== info.apps[0] && (info.apps.length === 1 || info.apps[0] === 'ZoeKeyGen');
    return peer ? [info.apps[0], named[0]] : named;
}
/** Function · SQL · tool ៖ checker ដែលមិននិយាយដល់ថតនោះសោះ មិនកំពុងវាស់វាទេ */
function measures(info, site) {
    if (!info || /^(?:ZoeW\/src|ZoeKeyGen)\//.test(site.file)) return true;
    const [top, area] = site.file.split('/');
    return top === 'supabase' ? /supabase/i.test(info.source) : info.source.includes(area) || info.source.includes(path.basename(site.file).replace(/\.\w+$/, ''));
}

function checkerFrames(stack) {
    const out = [];
    for (const row of String(stack || '').split('\n').slice(1)) {
        const m = /\(?((?:file:\/\/)?\/[^()]*?):(\d+):(\d+)\)?$/.exec(row.trim());
        if (!m) continue;
        const file = realOf(m[1].replace(/^file:\/\//, ''));
        if (!file.startsWith(toolsReal + path.sep) || file === realOf(__filename) || file.includes(path.sep + 'node_modules' + path.sep)) continue;
        out.push({ file, line: Number(m[2]), column: Number(m[3]) - 1 });
    }
    return out;
}
const covers = (node, frame) => {
    const { start, end } = node.loc;
    return (start.line < frame.line || (start.line === frame.line && start.column <= frame.column)) && (end.line > frame.line || (end.line === frame.line && end.column >= frame.column));
};
const innermost = (list, frame) => list.filter((item) => covers(item.node, frame)).sort((a, b) => (a.node.end - a.node.start) - (b.node.end - b.node.start))[0];

/** frame ដែលជា **អ្នកអះអាង** ៖ រំលង helper (`check(label, ok)`) ដែលបោះពុម្ពអ្វីដែល parameter របស់វាប្រាប់ */
function assertionFrame(frames) {
    for (let i = 0; i < frames.length; i++) {
        const info = checkerInfo(frames[i].file);
        if (!info) return frames[i];
        const fn = innermost(info.functions, frames[i]);
        const call = innermost(info.calls, frames[i]);
        if (!fn || !call || !fn.node.params.length || !frames[i + 1]) return Object.assign({ call }, frames[i]);
        const params = new Set();
        each({ type: 'Params', list: fn.node.params }, (n) => { if (n.type === 'Identifier') params.add(n.name); }, []);
        let passes = false;
        for (const arg of call.node.arguments) each(arg, (n) => { if (n.type === 'Identifier' && params.has(n.name)) passes = true; }, []);
        if (!passes) return Object.assign({ call }, frames[i]);
    }
    return null;
}

/** ស្លាកក្នុងតារាងករណី (`[['ស្លាក', input], …]` គ្មានការហៅជុំវិញ) ➜ statement ដែលកាន់តារាងនោះ */
function tableOf(parents) {
    for (let i = parents.length - 1; i > 0; i--) if (Array.isArray(parents[i - 1].body)) return { node: parents[i], parents: parents.slice(0, i), table: true };
    return null;
}
/** ស្លាកដែលសរសេរពិតក្នុង checker ហើយលេចក្នុង **បន្ទាត់ FAIL** ➜ ការអះអាងនោះ (ធន់នឹង `await` និងបញ្ជីដែលបោះពុម្ពចុងក្រោយ)
 *  ⛔ ប្រយោគក្នុងបន្ទាត់លម្អិត និងផ្លូវឯកសារទទេ (`src/core/clock.ts`) មិនមែនស្លាក */
function assertionByLabel(info, message, near) {
    const rows = message.split('\n');
    const text = rows.find((row) => FAIL_LINE.test(row) && !SUMMARY_LINE.test(row)) || rows[0];
    let best = null;
    for (const item of info.strings) {
        const label = item.text.trim();
        if (label.length < 10 || !/[^\s\d\W]|[\u1780-\u17FF]/.test(label) || /^[\w.@/-]+\/[\w.@/-]+$/.test(label) || !text.includes(label)) continue;
        const call = item.parents.slice().reverse().find((p) => p.type === 'CallExpression');
        const direct = call && call.callee.type === 'MemberExpression' && call.callee.object.name === 'console' && !item.parents.some((p) => FUNCTION.test(p.type) && p.params.length);
        const distance = near ? Math.abs(item.node.loc.start.line - near.line) : 0;
        if (!best || label.length > best.length || (label.length === best.length && distance < best.distance)) {
            best = { line: item.node.loc.start.line, length: label.length, distance, call: call ? { node: call, parents: item.parents.slice(0, item.parents.indexOf(call)) } : tableOf(item.parents), direct };
        }
    }
    return best;
}

const NEAR = 12;
/** កូដ checker ដែលនាំទៅដល់ការអះអាង ៖ តួការហៅ · statement ជិតជាងគេមុនវា **ក្នុង function ដដែល** (ក្រៅ function = ការរៀបចំទូទៅ មិនមែនសេណារីយ៉ូនេះ) */
function scenarioText(info, call) {
    if (!call) return ['', []];
    // តារាងករណី ៖ statement ខ្លួនឯង និងបន្ទាប់ពីវា (រង្វិលជុំដែលប្រើតារាង) មុន statement ខាងលើ
    const own = call.table ? '' : info.source.slice(call.node.start, call.node.end);
    const before = [];
    if (call.table) {
        const { body } = call.parents[call.parents.length - 1];
        const at = body.indexOf(call.node);
        for (const statement of body.slice(at, at + 4)) if (!FUNCTION.test(statement.type) && !(statement === call.node && statement.type === 'VariableDeclaration')) before.push(info.source.slice(statement.start, statement.end));
    }
    for (const block of call.parents.slice().reverse()) {
        if (FUNCTION.test(block.type)) break;
        if (!Array.isArray(block.body)) continue;
        const index = block.body.findIndex((s) => s.start <= call.node.start && s.end >= call.node.end);
        for (let i = index - 1; i >= 0 && before.length < NEAR; i--) {
            if (!FUNCTION.test(block.body[i].type)) before.push(info.source.slice(block.body[i].start, block.body[i].end));
        }
    }
    return [own, before];
}

const TOKEN = /[A-Za-z_$][\w$]{3,}/g;
// ឈ្មោះ method ស្តង់ដារ (`push` · `parse` · `then` …) មិនមែនការយោង function របស់ App
const BUILTIN = new Set([Object, Array, String, Number, Date, RegExp, Promise, Map, Set, Function, JSON, Math, console]
    .flatMap((o) => Object.getOwnPropertyNames(o).concat(o.prototype ? Object.getOwnPropertyNames(o.prototype) : [])));
/** ឈ្មោះដូចគ្នាច្រើនកន្លែង ➜ frame ដែលបោះសម្រេចមុន · រួច function កម្រិតលើ · រួចឯកសារដែលមានភស្តុតាង · នៅសល់ច្រើនពេក ➜ មិនចោទ */
function settle(list, frames, evidence) {
    if (list.length < 2) return list;
    const thrown = frames.map((frame) => list.filter((site) => site.file === frame.file && site.line <= frame.line).sort((a, b) => b.line - a.line)[0]).filter(Boolean);
    if (thrown.length) return thrown;
    const top = list.filter((site) => !site.nested);
    let kept = top.length ? top : list;
    for (const has of evidence) {
        const near = kept.filter((site) => has(site.file));
        if (near.length) kept = near;
    }
    return kept.length > 3 ? [] : kept;
}
const FILE_TAIL = /^\.(?:[cm]?[jt]sx?|css|html|json|sql|md|sh)\b(?!\()/;
function codeSites(loc, info, text, call, thrown) {
    const apps = appsOf(info, text);
    const found = new Map();
    const thrownNames = [...thrown.keys()].map((symbol) => symbol + '()').join(' ');
    const [own, before] = info ? scenarioText(info, call) : ['', []];
    // ឯកសារនៃឈ្មោះតែមួយគត់ក្នុងសារដដែល · នៃ frame ➜ ភស្តុតាងសម្រាប់ឈ្មោះដូចគ្នា
    const near = new Set([...thrown.values()].flat().map((frame) => frame.file));
    for (const [symbol] of (thrownNames + ' ' + text + ' ' + own).matchAll(TOKEN)) {
        if (BUILTIN.has(symbol) || !/[A-Z_$]/.test(symbol.slice(1))) continue;
        for (const app of apps) { const list = loc.sites(symbol, app); if (list.length === 1) near.add(list[0].file); }
    }
    const evidence = [(file) => near.has(file), (file) => !!info && info.source.includes('/' + path.basename(file))];
    const take = (source, trusted, helper) => {
        for (const m of source.matchAll(TOKEN)) {
            const symbol = m[0];
            if (found.has(symbol) || BUILTIN.has(symbol)) continue;
            // `font-size` · `data-font` ៖ ផ្នែកនៃពាក្យមានសហសញ្ញា មិនមែនឈ្មោះកូដ
            if (source[m.index + symbol.length] === '-' || source[m.index - 1] === '-') continue;
            // `components/NotifyDrawer.tsx` ៖ ឈ្មោះឯកសារ មិនមែន function
            if (FILE_TAIL.test(source.slice(m.index + symbol.length, m.index + symbol.length + 8))) continue;
            const compound = /[A-Z_$]/.test(symbol.slice(1));
            const ahead = source[m.index - 1];
            const callish = source[m.index + symbol.length] === '(' || ahead === '`' || ahead === '#';
            if (!compound && (!callish || !trusted)) continue;
            if (!trusted && info && info.local.has(symbol) && !info.values.has(symbol)) continue;
            // `{ getWithMetadata() {…} }` ក្នុង helper ៖ mock ដែល checker សរសេរ មិនមែនការហៅកូដ App
            if (helper && info.mocked.has(symbol) && ahead !== '.') continue;
            // `{ invite_code_hash: x }` ៖ ឈ្មោះវាលទិន្នន័យ មិនមែនការហៅ
            if (!trusted && /^:(?!:)/.test(source.slice(m.index + symbol.length))) continue;
            let sites = apps.flatMap((app) => settle(loc.sites(symbol, app).filter((site) => measures(info, site)), thrown.get(symbol) || [], evidence)).filter((site, i, all) => (compound || ahead === '#' || site.isFunction) && all.findIndex((o) => o.file === site.file && o.line === site.line) === i);
            // `deps.createUser(…)` ៖ method ក្នុង object ដែល Edge Function ប្រគល់
            if (!sites.length && compound && ahead === '.' && source[m.index + symbol.length] === '(') sites = loc.methods(symbol).filter((site) => measures(info, site));
            // `nowMs` ក្នុង `tools/firebase-backup/backup.js` ដែល checker បើក ៖ មិនមែន function ឈ្មោះដូចគ្នារបស់ App ដែលវាមិនដែលស្រង់
            if (sites.length && info && !info.values.has(symbol) && !thrown.has(symbol) && sites.every((site) => APP_SOURCE.test(site.file)) && usedByOpened(loc, info, symbol)) continue;
            if (sites.length && (!helper || sites.some((site) => site.isFunction))) found.set(symbol, sites);
        }
    };
    take(thrownNames, true);
    take(text, true);
    const spoken = found.size > 0;
    take(own, false);
    // ⛔ ឈ្មោះពីសារ · stack · ការអះអាងខ្លួនឯង = **ប្រាកដ**; ឈ្មោះពីសេចក្តីថ្លែងមុនៗរបស់ checker = កូដដែលវាវាស់ប៉ុណ្ណោះ (មិនមែនការចោទ)
    const certain = found.size > 0;
    const enough = () => [...found.values()].some((sites) => sites.some((site) => site.isFunction));
    for (const statement of before) { if (enough()) break; take(statement, false); }
    // helper របស់ checker (`send(…)`) ដែលការអះអាងហៅ ➜ កូដក្នុងតួរបស់វា
    if (info && !enough()) {
        const called = new Set([own, ...before].flatMap((source) => [...source.slice(0, 2000).matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1])));
        for (const name of [...called].filter((word) => info.local.has(word)).slice(0, 8)) {
            const helper = info.functions.find(({ node, parents }) => (node.id && node.id.name === name) || (parents.length && parents[parents.length - 1].type === 'VariableDeclarator' && parents[parents.length - 1].id.name === name));
            if (helper) take(info.source.slice(helper.node.body.start, helper.node.body.end).slice(0, 3000), false, true);
            if (enough()) break;
        }
    }
    const rows = [...found].flatMap(([symbol, sites]) => sites.map((site) => ({ symbol, site })));
    return { spoken, certain, places: rows.sort((a, b) => (b.site.isFunction ? 1 : 0) - (a.site.isFunction ? 1 : 0)).slice(0, enough() ? 3 : 2)
        .map(({ symbol, site }) => loc.placeOf(site) + ' ' + symbol + (site.isFunction ? '()' : '')) };
}
/** ឯកសារ project ដែល checker បើក ៖ គណនា `path.join(ROOT, 'tools', DIR, 'x.cmd')` ពីអថេរក្នុង checker · `read('tools/…')` · `import '../x.mjs'`
 *  ➜ `within(ដើម, ចុង)` ៖ ឯកសារដែលកូដត្រង់នោះប្រើផ្ទាល់ ឬតាមអថេរដែលកាន់ផ្លូវ ឬមាតិការបស់វា (គិត scope ពិត) */
function openedFiles(loc, info) {
    if (info.opened) return info.opened;
    const base = path.resolve(toolsReal, '../..');
    const here = path.dirname(info.file);
    const bindings = new Map();
    for (const { name, scope, init } of info.declared) {
        if (!bindings.has(name)) bindings.set(name, []);
        const known = bindings.get(name).find((binding) => binding.scope === scope);
        if (!known) bindings.get(name).push({ scope, inits: init ? [init] : [] });
        else if (init) known.inits.push(init);
    }
    const bindingAt = (name, at) => (bindings.get(name) || []).filter(({ scope }) => scope && scope.start <= at && at < scope.end).sort((a, b) => a.scope.end - a.scope.start - (b.scope.end - b.scope.start))[0];
    for (const { name, start, init } of info.assigned) { const binding = bindingAt(name, start); if (binding) binding.inits.push(init); }
    const first = (nodes, depth) => { for (const node of nodes) { const found = value(node, depth); if (found !== null) return found; } return null; };
    // អថេរនីមួយៗគណនាតែម្តង · `out = path.join(out, …)` យោងខ្លួនឯង ➜ null មិនមែនរង្វិល
    const valueOf = (binding, depth) => {
        if (!binding || binding.busy) return null;
        if (binding.value === undefined) { binding.busy = true; binding.value = first(binding.inits, depth); binding.busy = false; }
        return binding.value;
    };
    const value = (node, depth) => {
        if (!node || depth > 40) return null;
        if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : null;
        if (node.type === 'TemplateLiteral') {
            const parts = node.quasis.flatMap((q, i) => [q.value.cooked, ...(node.expressions[i] ? [value(node.expressions[i], depth + 1)] : [])]);
            return parts.includes(null) ? null : parts.join('');
        }
        if (node.type === 'Identifier') return node.name === '__dirname' ? here : valueOf(bindingAt(node.name, node.start), depth + 1);
        if (node.type === 'ConditionalExpression') return first([node.alternate, node.consequent], depth + 1);
        if (node.type === 'LogicalExpression') return first([node.left, node.right], depth + 1);
        if (node.type !== 'CallExpression') return null;
        const method = node.callee.type === 'MemberExpression' ? node.callee.property.name : node.callee.name;
        if (method === 'fileURLToPath') return /import\.meta\.url/.test(info.source.slice(node.start, node.end)) ? info.file : null;
        if (method === 'realpathSync' || method === 'dirname') { const inner = value(node.arguments[0], depth + 1); return inner && method === 'dirname' ? path.dirname(inner) : inner; }
        if (method !== 'join' && method !== 'resolve') return null;
        const parts = node.arguments.map((arg) => value(arg, depth + 1));
        return !parts.length || parts.includes(null) || !path.isAbsolute(parts[0]) ? null : path.join(...parts);
    };
    const known = new Map();
    const fileOf = (text) => {
        if (!text || text.length > 300 || /[\s*]/.test(text) || !/\.\w+$|\/Dockerfile$/.test(text)) return null;
        const full = /^\.\.?\//.test(text) ? path.resolve(here, text) : path.isAbsolute(text) ? text : text.includes('/') ? path.join(base, text) : null;
        if (!full) return null;
        if (!known.has(full)) {
            const rel = loc.file(posix(path.relative(base, full)));
            let found = null;
            if (!rel.startsWith('..') && !/^tools\/audit-tools\/|(?:^|\/)(?:vendor|node_modules|dist|dist-audit)\//.test(rel) && !(rel.startsWith('ZoeW/') && VIEW_FILES.includes(rel.slice(5)))) {
                try { if (fs.statSync(path.join(loc.project, rel)).isFile()) found = rel; } catch (e) {}
            }
            known.set(full, found);
        }
        return known.get(full);
    };
    const refs = [];
    for (const { node } of info.calls) {
        if (node.callee.type !== 'MemberExpression' || !/^(?:join|resolve)$/.test(node.callee.property.name)) continue;
        const file = fileOf(value(node, 0));
        if (file) refs.push({ file, start: node.start });
    }
    for (const { text, node } of info.strings) { const file = fileOf(text); if (file) refs.push({ file, start: node.start }); }
    // `const text = read(PATH)` ➜ `text` កាន់មាតិការបស់ឯកសារដដែល
    // `const result = run(…)` ➜ ឯកសារដែល helper `run()` បើក
    for (const { node, parents } of info.functions) if (node.id && parents.length) {
        const scope = [...parents].reverse().find((parent) => FUNCTION.test(parent.type) || /^(?:BlockStatement|Program)$/.test(parent.type));
        if (!bindings.has(node.id.name)) bindings.set(node.id.name, []);
        bindings.get(node.id.name).push({ scope, inits: [node.body] });
    }
    const words = info.identifiers.map(({ name, start }) => ({ start, binding: bindingAt(name, start) })).filter((word) => word.binding).sort((a, b) => a.start - b.start);
    const from = (start) => { let low = 0, high = words.length; while (low < high) { const mid = (low + high) >> 1; if (words[mid].start < start) low = mid + 1; else high = mid; } return low; };
    const held = new Map();
    const within = (start, end) => {
        const files = new Set(refs.filter((ref) => ref.start >= start && ref.start < end).map((ref) => ref.file));
        for (let i = from(start); i < words.length && words[i].start < end; i++) for (const file of held.get(words[i].binding) || []) files.add(file);
        return files;
    };
    const holders = [...bindings.values()].flat();
    for (let round = 0; round < 5; round++) {
        for (const binding of holders) {
            if (held.has(binding)) continue;
            const files = new Set(binding.inits.flatMap((init) => [...within(init.start, init.end)]));
            if (files.size && files.size <= 3) held.set(binding, files);
        }
    }
    return (info.opened = { refs, within });
}
const APP_SOURCE = /^(?:ZoeW\/src|ZoeKeyGen)\//;
const openedText = new Map();
function usedByOpened(loc, info, symbol) {
    const files = new Set(openedFiles(loc, info).refs.map((ref) => ref.file).filter((file) => !APP_SOURCE.test(file) && /\.(?:[cm]?[jt]s|gs|html|sh|ps1)$/.test(file)));
    return files.size <= 20 && [...files].some((file) => {
        const full = path.join(loc.project, file);
        if (!openedText.has(full)) { let text = ''; try { if (fs.statSync(full).size < 1e6) text = fs.readFileSync(full, 'utf8'); } catch (e) {} openedText.set(full, text); }
        return new RegExp('(?<![\\w$])' + symbol.replace(/\$/g, '\\$') + '(?![\\w$])').test(openedText.get(full));
    });
}
/** ឯកសារ project ដែលសារប្រាប់ឈ្មោះដោយខ្លួនឯង (គ្មានលេខបន្ទាត់) ៖ `docs/HISTORY.md` · `firebase-database.rules.json` · ឈ្មោះទទេ (`setup.cmd`) ដែល checker បើក */
function namedFiles(loc, text, info, call) {
    const found = new Set();
    const apps = appsOf(info, text);
    const said = ['ZoeW', 'ZoeKeyGen'].some((app) => new RegExp('\\b' + app + '\\b').test(text));
    const sameName = (files, name) => [...new Set(files)].filter((file) => path.basename(file) === name && !(said && /^Zoe/.test(file) && !apps.includes(file.split('/')[0])));
    // ឈ្មោះទទេ ➜ ឯកសារដែលការអះអាងប្រើផ្ទាល់ · ច្បាប់ចម្លងទាំង ២ App · ឯកសារដែល checker បើកមុនគេ
    const opened = (name) => {
        if (!info) return [];
        const used = call ? sameName(openedFiles(loc, info).within(call.node.start, call.node.end), name) : [];
        const all = sameName(openedFiles(loc, info).refs.map((ref) => ref.file), name);
        return used.length ? used : all.length === 2 && all.every((file) => /^Zoe/.test(file)) ? all : all.slice(0, 1);
    };
    for (const m of text.matchAll(/(?<![\w./@$}*-])((?:[\w.@-]+\/)*[\w@-][\w.@-]*\.(?:tsx?|[cm]?js|css|html|json|sql|md|sh|ya?ml|gs|xml|gradle|toml|properties|pro|cmd|bat|ps1))(?![\w*]|:\d)/g)) {
        // ឈ្មោះទទេ (`react-view.js`) ដែលគ្មានក្នុង root និង ZoeW ➜ tool
        const bare = !m[1].includes('/');
        const known = bare ? opened(m[1]) : [];
        if (known.length) { known.forEach((file) => found.add(file)); continue; }
        for (const name of [m[1], ...apps.map((app) => loc.file(app + '/' + m[1])), loc.file('ZoeW/' + m[1]), ...(bare ? ['tools/audit-tools/' + m[1], loc.only(m[1])] : [])]) {
            if (/(?:^|\/)(?:dist-audit|dist|node_modules|\.\.)\//.test(name) || found.has(name) || !name) continue;
            try { if (fs.statSync(path.join(loc.project, name)).isFile()) { found.add(name); break; } } catch (e) {}
        }
    }
    return [...found].slice(0, 3);
}

// meta-checker វាស់ tool ដទៃ មិនវាស់កូដ App ➜ function ដែលវាហៅឈ្មោះគ្រាន់តែជា fixture
const META = /^(?:checker-(?:coverage|location-test)|hang-guard|runall-runner-test|exit-code-integrity|test-placement-test|repository-(?:file-coverage|contract-test)|doc-scope-test|shared-fns)\.js$/;
/** checker ដែលសារមិនប្រាប់ឈ្មោះអ្វី ➜ ឯកសារប្រភពដែលវាបើកផ្ទាល់ រួចឯកសារដែលវាស្រង់ function មកវាស់ (`only` ➜ ឯកសារកូដដែលវាបើកច្រើនជាងគេតែមួយ) */
function measuredFiles(loc, info, text, only) {
    if (!info) return [];
    const apps = appsOf(info, text);
    const opened = new Set();
    const uses = new Map();
    for (const { file } of openedFiles(loc, info).refs) if (!/\.md$/.test(file) && (!/^Zoe/.test(file) || apps.includes(file.split('/')[0]))) uses.set(file, (uses.get(file) || 0) + 1);
    for (const value of info.paths) {
        const m = /(?:^|\/)((?:ZoeW|ZoeKeyGen|supabase|tools)\/[\w./@-]+\.(?:[cm]?js|tsx?|sql|gs|sh))$/.exec(value);
        // `path.join(ROOT, app, 'sw.js')` ៖ ទិដ្ឋភាព ZoeW គ្មានក្នុង project ➜ Service Worker មានឯកសារប្រភពតែមួយ · `app.js` = ទាំង `src/**`
        if (/(?:^|\/)sw\.js$/.test(value)) for (const app of apps) if (!m || m[1].startsWith(app + '/')) opened.add(sourceLabel(app, 'sw.js'));
        const rel = m && loc.file(m[1]);
        if (rel && !(rel.startsWith('ZoeW/') && VIEW_FILES.includes(rel.slice(5))) && !/^tools\/audit-tools\/|\/vendor\//.test(rel) && (!/^Zoe/.test(rel) || apps.includes(rel.split('/')[0])) && fs.existsSync(path.join(loc.project, rel))) opened.add(rel);
    }
    const count = new Map();
    for (const value of info.values) {
        if (!/^[A-Za-z_$][\w$]{4,}$/.test(value) || !/[A-Z_]/.test(value.slice(1))) continue;
        for (const app of apps) {
            const files = [...new Set(loc.sites(value, app).filter((site) => measures(info, site)).map((site) => site.file))];
            if (files.length === 1) count.set(files[0], (count.get(files[0]) || 0) + 1);
            if (files.length) break;
        }
    }
    // ឯកសារដែល checker យោងច្រើនដងជាងគេមុន · checker ដែលបើកឯកសារច្រើនពេក ➜ មិនទាយពីបញ្ជីនោះ
    //   checker ដែលអានទិដ្ឋភាព App ➜ កូដ App ជាអ្វីដែលវាវាស់ មិនមែនឯកសារ `ZoeW/public` ដែលវាបើកបន្ទាប់បន្សំ
    const view = /\breadAppCode\(|audit-module-ast/.test(info.source) || info.paths.some((text) => /(?:^|\/)ZoeW\/(?:app|components)\.js$/.test(text));
    const often = uses.size <= 8 ? [...uses].filter(([name]) => !view || !/^Zoe/.test(name)).sort((a, b) => b[1] - a[1]).map(([name]) => name) : [];
    // `money-reality-test.js` ➜ `money-reality-check.js` ៖ tool ក្នុង audit-tools ដែល checker សាកដោយផ្ទាល់
    const stem = path.basename(info.file).replace(/-test\.[cm]?js$/, '');
    for (const text of info.values) if (stem !== path.basename(info.file) && /^[\w-]+\.[cm]?js$/.test(text) && text.startsWith(stem) && text !== path.basename(info.file) && fs.existsSync(path.join(TOOLS, text))) often.unshift('tools/audit-tools/' + text);
    // ឯកសារកំណត់រចនាសម្ព័ន្ធចុងក្រោយ ៖ កូដជាកន្លែងដែលទំនងជាង
    const config = (file) => /\.(?:json|toml|ya?ml|xml|properties)$/.test(file) && !file.endsWith(RULES);
    if (only) return often.filter((file) => !config(file)).slice(0, 1);
    const all = [...new Set([...often, ...(opened.size <= 3 ? opened : []), ...[...count].sort((a, b) => b[1] - a[1]).map(([name]) => name)])];
    return [...all.filter((file) => !config(file)), ...all.filter(config)].slice(0, 3);
}

/** rules RTDB ពិតដែល checker ផ្ទុកទៅ emulator (`emu/real.rules.json` ជាច្បាប់ចម្លងរបស់ Business rules) */
const RULES = 'firebase-database.rules.json';
function rulesFiles(loc, info) {
    if (!info || META.test(path.basename(info.file))) return [];
    const files = info.paths.filter((text) => /(?:^|\/)(?:real\.rules|firebase-database\.rules(?:\.min)?)\.json$/.test(text)).map((text) => (/(?:^|\/)ZoeKeyGen\//.test(text) ? 'ZoeKeyGen/' : '') + RULES);
    return [...new Set(files)].filter((file) => fs.existsSync(path.join(loc.project, file)));
}
/** server បដិសេធការសរសេរ ➜ បន្ទាត់ node ដែលសារប្រាប់ក្នុង rules ពិត (មិនប្រាប់ node ➜ ឯកសារ rules) */
const ruleNodes = new Map();
function deniedBy(loc, info, text) {
    const files = rulesFiles(loc, info);
    if (!files.length || !/\b401\b|permission.?denied|បដិសេធ/i.test(text)) return [];
    const places = [];
    for (const file of files) {
        const full = path.join(loc.project, file);
        if (!ruleNodes.has(full)) ruleNodes.set(full, fs.readFileSync(full, 'utf8').split('\n').flatMap((row, i) => { const m = /^ {4}"(\w+)": \{/.exec(row); return m ? [[m[1], i + 1]] : []; }));
        for (const [node, line] of ruleNodes.get(full)) if (new RegExp('\\b' + node + '\\b').test(text)) places.push(file + ':' + line);
    }
    if (places.length) return places.slice(0, 2);
    return /\b401\b|permission.?denied|\brules?\b/i.test(text) ? files : [];
}
/** កូដ App ដែលប្រាកដនៅមុន rules · កូដដែលគ្រាន់តែវាស់នៅក្រោយ rules ដែលបដិសេធពិត */
function withRules(code, rules) {
    const [, label, list] = /^(📍 [^៖]*៖ )(.*)$/.exec(code || '📍 កូដដែល checker វាស់ ៖ ') || [];
    const certain = /^📍 កូដ\s+៖/.test(label || '');
    if (!rules.length || !(certain || /វាស់/.test(label || ''))) return code;
    const places = list.split(' · ').filter(Boolean);
    if (places.some((place) => place.includes(RULES + ':'))) return code;
    const app = places.filter((place) => !place.endsWith(RULES));
    return label + (certain ? app.slice(0, 3 - rules.length).concat(rules) : rules.concat(app).slice(0, 3)).join(' · ');
}

/** frame របស់កូដ App ក្នុង stack ➜ `ឈ្មោះ function ➜ [{ file, line }]` ក្នុងប្រភពពិត */
const APP_FRAME = /\bat (?:async )?(?:new )?(?:[\w$]+\.)*([\w$]+)(?: \[as [^\]]+\])? \((evalmachine\.<anonymous>|[^()\s]*\bapp\.js):(\d+)(?::(\d+))?\)/g;
function appFrames(loc, stack) {
    const out = new Map();
    for (const [, symbol, where, number, column] of stack.matchAll(APP_FRAME)) {
        const place = where.startsWith('evalmachine') ? vmSite(loc, stack, symbol, Number(number), Number(column) || 0)
            : loc.at('app.js', Number(number), where.includes('/ZoeKeyGen/') ? 'ZoeKeyGen' : 'ZoeW');
        const sites = [...String(place || '').matchAll(/([\w./@-]+\.\w+):(\d+)/g)].map((m) => ({ file: m[1], line: Number(m[2]) }));
        out.set(symbol, (out.get(symbol) || []).concat(sites));
    }
    return out;
}

/** `SyntaxError: Unexpected token (969:16)` របស់ acorn គ្មានឈ្មោះឯកសារ ➜ App ដែល checker វាស់ ហើយធ្លាក់ត្រង់បន្ទាត់ដដែល */
const syntax = new Map();
function syntaxSite(loc, info, text) {
    const m = /\((\d+):(\d+)\)/.exec(text);
    if (!m || !/SyntaxError|Unexpected|parse/i.test(text)) return null;
    for (const app of appsOf(info, text)) {
        const file = path.join(measuredRoot(), app, 'app.js');
        if (!syntax.has(file)) {
            let where = null;
            try { acorn().parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true }); } catch (e) { where = e.loc || null; }
            syntax.set(file, where);
        }
        const where = syntax.get(file);
        if (where && where.line === Number(m[1]) && where.column === Number(m[2])) return loc.at('app.js', where.line, app);
    }
    return null;
}

/** `file:///…/supabase/scripts/x.mjs:58:15` ក្នុងសារ ឬបន្ទាត់លម្អិត ➜ កន្លែងពិត (frame ដំបូងជារបស់ checker ➜ កូដគ្រាន់តែជាអ្នកហៅ) */
function framedPlace(loc, text) {
    let own = true;
    for (const [, file, number] of text.matchAll(/((?:file:\/\/)?\/[^\s()'"\\]+\.[cm]?[jt]sx?):(\d+)/g)) {
        const full = file.replace(/^file:\/\//, '');
        const rel = [full, realOf(full)].flatMap((name) => [path.resolve(toolsReal, '../..'), loc.project].map((base) => posix(path.relative(base, name)))).find((name) => !name.startsWith('..')) || '';
        if (!rel || /(?:^|\/)node_modules\//.test(rel)) continue;
        if (rel.startsWith('tools/audit-tools/')) { own = false; continue; }
        const real = loc.file(rel);
        if (!fs.existsSync(path.join(loc.project, real)) || (real.startsWith('ZoeW/') && VIEW_FILES.includes(real.slice(5)))) continue;
        return (own ? '📍 កូដ   ៖ ' : '📍 កូដដែល checker វាស់ ៖ ') + real + ':' + number;
    }
    return null;
}

/** ការពន្យល់សម្រាប់សារកំហុសមួយ ៖ `{ code, test, sure }` (អត្ថបទបន្ទាត់ ឬ null · `sure` = សារប្រាប់ដោយខ្លួនឯង មិនមែនការទាយ) */
function explain(text, stack, root) {
    const loc = locator(root);
    const frame = assertionFrame(checkerFrames(stack));
    const info = checkerInfo(frame ? frame.file : mainFile());
    const label = info ? assertionByLabel(info, text, frame) : null;
    const site = label && !(label.direct && frame) ? { line: label.line, call: label.call } : frame;
    let code = null;
    const inPage = EXACT_PLACE.test(text) ? null : pageErrorPlace(text);
    const broken = inPage || EXACT_PLACE.test(text) ? null : syntaxSite(loc, info, text);
    let sure = !!(inPage || broken) || EXACT_PLACE.test(text);
    if (inPage) code = inPage;
    else if (broken) code = '📍 កូដ   ៖ ' + broken;
    else if (!EXACT_PLACE.test(text)) {
        const thrown = appFrames(loc, String(stack));
        const { spoken, certain, places } = codeSites(loc, info, text, site && site.call, thrown);
        // សារប្រាប់ function ➜ វា · បើមិនប្រាប់ តែប្រាប់ឯកសារ ➜ ឯកសារនោះ · ចុងក្រោយ ➜ function ដែលការអះអាងហៅ
        const files = namedFiles(loc, text, info, site && site.call);
        const named = spoken ? [] : files;
        // សារប្រាប់ function **និង** ឯកសារកូដផ្សេង ➜ ទាំង ២
        const also = spoken ? files.filter((file) => !/\.md$|^tools\/audit-tools\//.test(file) && !places.some((place) => place.startsWith(file + ':'))) : [];
        const framed = framedPlace(loc, text);
        sure = spoken || named.length > 0 || !!framed;
        const meta = info && META.test(path.basename(info.file));
        const near = certain || named.length || !info ? [] : (site && site.call ? [...openedFiles(loc, info).within(site.call.node.start, site.call.node.end)] : []).filter((file) => !places.some((place) => place.startsWith(file + ':')));
        const measured = named.length ? [] : [...new Set([...near, ...(meta ? [] : places.length ? places.concat(near.length ? [] : measuredFiles(loc, info, text, true).filter((file) => !places.some((place) => place.startsWith(file + ':')))) : measuredFiles(loc, info, text))])];
        // checker របស់ rules ➜ rules មុន · checker ផ្សេងលើ emulator ➜ rules ក្រោយកូដ App
        const tool = certain || named.length || !info ? '' : posix(path.relative(toolsReal, info.file));
        if (/rules/.test(tool)) measured.unshift(...rulesFiles(loc, info));
        else if (/^emu\//.test(tool)) measured.push(...rulesFiles(loc, info));
        if (named.length) code = '📍 ឯកសារ ៖ ' + named.join(' · ');
        else if (!spoken && framed) code = framed;
        else if (certain) code = '📍 កូដ   ៖ ' + places.concat(also).slice(0, 3).join(' · ');
        else if (measured.length) code = '📍 កូដដែល checker វាស់ ៖ ' + measured.slice(0, 3).join(' · ');
        code = withRules(code, deniedBy(loc, info, text));
    }
    return { code, sure, info, test: info && site ? '📍 តេស្ត ៖ tools/audit-tools/' + posix(path.relative(toolsReal, info.file)) + ':' + site.line : null };
}

// ── កូដ App ដែលរត់ក្នុង `vm` ៖ `evalmachine.<anonymous>:12:5` ➜ បន្ទាត់ពិត ─────────────────────────────
// checker ស្រង់ function ពីទិដ្ឋភាព ហើយផ្គុំជាអត្ថបទថ្មី ➜ លេខបន្ទាត់ក្នុង stack មានន័យតែក្នុងអត្ថបទនោះ។ អត្ថបទចុងក្រោយៗត្រូវចងចាំ
// ហើយបន្ទាត់ដែលបោះកំហុស ត្រូវផ្គូផ្គងជាមួយទិដ្ឋភាព (បូកបន្ទាត់ជុំវិញ) ➜ `ZoeW/src/…:<បន្ទាត់>`។
const VM_REF = /(\bat (?:async )?(?:new )?([\w$.<>]+)(?: \[as [^\]]+\])? \()?evalmachine\.<anonymous>:(\d+)(?::(\d+))?/g;
const VM_KEEP = 40;
const SHORT = 40;
// អត្ថបទខ្លី = ការហៅរបស់ checker (`run({})`) ៖ ចងចាំដាច់ ដើម្បីកុំឲ្យវារុញកូដ App ចេញពីការចងចាំ
const vmCodes = { long: [], short: [], order: 0 };
function rememberVm(code, options) {
    const named = typeof options === 'string' ? options : options && options.filename;
    if (typeof code !== 'string' || named) return;
    const list = code.length < SHORT ? vmCodes.short : vmCodes.long;
    const last = list[list.length - 1];
    if (last && last.code === code) { last.order = ++vmCodes.order; return; }
    list.push({ code, order: ++vmCodes.order });
    if (list.length > VM_KEEP) list.shift();
}
function watchVm() {
    const vm = require('vm');
    for (const [method, at] of [['runInContext', 2], ['runInNewContext', 2], ['runInThisContext', 1]]) {
        const original = vm[method];
        vm[method] = function (...args) { rememberVm(args[0], args[at]); return original.apply(this, args); };
    }
    const Original = vm.Script;
    vm.Script = new Proxy(Original, { construct(target, args, self) { rememberVm(args[0], args[1]); return Reflect.construct(target, args, self === vm.Script ? target : self); } });
}
const views = new Map();
function viewOf(loc, app) {
    if (!views.has(app)) {
        let view = null;
        try {
            const text = fs.readFileSync(path.join(loc.root, app, 'app.js'), 'utf8').split('\n').map((l) => l.trim());
            const index = new Map();
            text.forEach((l, i) => { if (l.length > 3) { const list = index.get(l); if (list) list.push(i); else index.set(l, [i]); } });
            view = { text, index };
        } catch (e) {}
        views.set(app, view);
    }
    return views.get(app);
}
/** បន្ទាត់ `number` នៃអត្ថបទ vm ➜ លេខបន្ទាត់តែមួយគត់ក្នុងទិដ្ឋភាពរបស់ App ឬ 0 */
function viewLine(view, lines, number) {
    if (!view) return 0;
    const own = (lines[number - 1] || '').trim();
    let hits = view.index.get(own) || [];
    for (let d = 1; d <= 12 && hits.length > 1; d++) {
        const near = hits.filter((i) => [-d, d].some((o) => view.text[i + o] === (lines[number - 1 + o] || '').trim() && view.text[i + o]));
        if (near.length) hits = near;
    }
    if (hits.length !== 1) return 0;
    const around = [-1, 1].some((o) => view.text[hits[0] + o] === (lines[number - 1 + o] || '').trim());
    return around || own.length > 40 ? hits[0] + 1 : 0;
}
// ទីតាំង frame ចង្អុលការហៅ ឬ `throw` មិនដែលចង្អុលការប្រកាស ➜ អត្ថបទដែលមានការប្រកាសនៅត្រង់នោះ មិនមែនអត្ថបទដែលកំពុងរត់
const DECLARES = /^(?:(?:export\s+)?(?:async\s+)?function|const|let|var|class|import|export)\b/;
function vmSite(loc, text, frame, number, column) {
    const info = checkerInfo(mainFile());
    const symbol = (/[\w$]+$/.exec(frame || '') || [''])[0];
    for (const { code } of [...vmCodes.long, ...vmCodes.short].sort((a, b) => b.order - a.order)) {
        const lines = code.split('\n');
        const own = lines[number - 1];
        if (!own || !own.trim() || (symbol && !code.includes(symbol))) continue;
        if (column && (column > own.length || DECLARES.test(own.slice(column - 1)))) continue;
        let hits = (info ? info.apps : ['ZoeW']).map((app) => ({ app, line: viewLine(viewOf(loc, app), lines, number) })).filter((hit) => hit.line);
        if (!hits.length) {
            // frame គ្មានឈ្មោះ function ត្រូវនឹង script របស់ checker ➜ មិនទាយពីអត្ថបទចាស់ជាង
            if (column && !symbol) return null;
            continue;
        }
        if (hits.length > 1) {
            // App ទាំង ២ មានបន្ទាត់ដូចគ្នា ➜ App ដែលអត្ថបទ vm ដូចជាង · ស្មើគ្នា ➜ App ក្នុងសារ
            const weigh = (app) => lines.filter((l) => l.trim().length > 3 && viewOf(loc, app).index.has(l.trim())).length;
            const most = Math.max(...hits.map((hit) => (hit.weight = weigh(hit.app))));
            hits = hits.filter((hit) => hit.weight === most);
            const named = appsOf(info, text);
            if (hits.some((hit) => named.includes(hit.app))) hits = hits.filter((hit) => named.includes(hit.app));
        }
        return hits.map((hit) => loc.at('app.js', hit.line, hit.app)).join(' · ');
    }
    return null;
}
function rewriteAll(loc, text) {
    let out = loc.rewrite(text).replace(/(SyntaxError: [^\n]*\()(\d+:(\d+)\))/g, (whole, head, tail, column) => {
        const place = syntaxSite(loc, checkerInfo(mainFile()), whole);
        return place ? head + place + ':' + column + ')' : whole;
    });
    if (vmCodes.order && out.includes('evalmachine.')) {
        out = out.replace(VM_REF, (whole, head, frame, number, column) => {
            const place = vmSite(loc, text, frame, Number(number), Number(column) || 0);
            return place ? (head || '') + place : whole;
        });
    }
    return out;
}
function rewriteBare(loc, text, headline) {
    if (text.search(BARE_REF) === -1) return text;
    const info = checkerInfo(mainFile());
    if (!info || META.test(path.basename(info.file))) return text;
    return text.split('\n').map((row) => {
        const apps = appsOf(info, headline + ' ' + row);
        return apps.length === 1 ? row.replace(BARE_REF, (whole, view, number) => loc.at(view, Number(number), apps[0])) : row;
    }).join('\n');
}

/** `console.error(error)` ៖ error ជា object ដែល stack (ឬ `cause`) មានកូដ App ➜ អត្ថបទដដែលដែល Node បោះពុម្ព ដើម្បីឲ្យបន្ទាត់ប្តូរបាន */
function printable(args) {
    if (typeof args[0] === 'string' && args[0].includes('%')) return args;
    const out = args.map((a) => {
        const text = a && typeof a === 'object' && typeof a.stack === 'string' ? require('util').inspect(a) : '';
        return REWRITE.test(text) ? text : a;
    });
    return typeof out[0] === 'string' && typeof args[0] !== 'string' && out.length > 1 ? ['%s', ...out] : out;
}

// ── error ក្នុង browser ៖ checker ទទួលតែ `e.message` ពីព្រឹត្តិការណ៍ `pageerror` ➜ stack របស់ Playwright ត្រូវចងចាំដើម្បីប្រាប់បន្ទាត់ ─────
const pageErrors = new Map();
function rememberPageError(error) {
    const message = String((error && error.message) || '').split('\n')[0].slice(0, 100);
    if (message.length < 6 || pageErrors.has(message) || pageErrors.size >= 50) return;
    const stack = String(error.stack || '');
    const place = [...stack.matchAll(BUNDLE_REF)].map(([, asset, number, column]) => locator().bundle(asset, number, column)).find((found) => found && found.startsWith('ZoeW/src/'));
    const vanilla = /https?:\/\/[^\s/()]+\/(?:ZoeKeyGen\/)?app\.js:(\d+)/.exec(stack);
    if (place || vanilla) pageErrors.set(message, place || 'ZoeKeyGen/app.js:' + vanilla[1]);
}
function pageErrorPlace(text) {
    for (const [message, place] of pageErrors) if (text.includes(message)) return '📍 កន្លែងបោះកំហុស ៖ ' + place;
    return null;
}
/** ⛔ មិនរុំ `require` (វាបន្ថែម frame ក្នុង stack របស់ checker) ៖ រក `playwright-core` ដែលផ្ទុករួច មុន browser ឆ្លើយ */
let browserWatched = false;
let modulesSeen = 0;
function watchBrowser() {
    if (browserWatched) return;
    const files = Object.keys(require.cache);
    if (files.length === modulesSeen) return;
    modulesSeen = files.length;
    const file = files.find((name) => /[\\/]playwright-core[\\/]index\.js$/.test(name) && require.cache[name].loaded);
    if (!file) return;
    browserWatched = true;
    let owner = require.cache[file].exports.chromium;
    while (owner && !Object.prototype.hasOwnProperty.call(owner, 'emit')) owner = Object.getPrototypeOf(owner);
    if (!owner) return;
    const emit = owner.emit;
    owner.emit = function (event, ...args) {
        if (event === 'pageerror') { try { rememberPageError(args[0]); } catch (e) {} }
        return emit.call(this, event, ...args);
    };
}

// ── ភ្ជាប់ទៅ console ────────────────────────────────────────────────────────────────
let installed = false;
function eligible() {
    if (process.env.ZOE_SOURCE_LOCATOR === '0') return false;
    const main = mainFile();
    if (!main.startsWith(toolsReal + path.sep)) return false;
    const rel = posix(path.relative(toolsReal, main));
    // ⛔ `emu/import-paired-*` ផ្ទៀង output របស់ខ្លួនជាទម្រង់បិទ (បន្ទាត់ណាមួយដែលមិនស្គាល់ = ភស្តុតាងមិនពេញ) · `zoew/` មាន reporter ផ្ទាល់
    return !rel.startsWith('zoew/') && !/^emu\/import-paired-/.test(rel);
}
const later = setImmediate;
function install() {
    if (installed || !eligible()) return installed;
    installed = true;
    watchVm();
    later(() => { try { watchBrowser(); } catch (e) {} }).unref();
    const noted = new Set();
    // ⛔ ការពន្យល់រង់ចាំ **បន្ទាត់លម្អិត** របស់សារដដែល (បន្ទាត់ចូលបន្ទាត់ក្រោម FAIL) ៖ បើ checker ប្រាប់ `ឯកសារ:បន្ទាត់` ដោយខ្លួនឯង
    //    នោះកន្លែងដែលទាយពីឈ្មោះមិនត្រូវបោះពុម្ពទៀត
    let pending = null;
    let headline = '';
    const flush = () => {
        const note = pending;
        pending = null;
        if (note) for (const row of [note.code, note.test]) if (row) note.print('         ' + row);
    };
    for (const method of ['log', 'error', 'warn', 'info']) {
        const original = console[method];
        const print = (row) => original.call(console, row);
        console[method] = function (...args) {
            let note = null;
            try {
                watchBrowser();
                args = printable(args);
                if (typeof args[0] === 'string') {
                    for (let i = 0; i < args.length; i++) if (typeof args[i] === 'string' && REWRITE.test(args[i])) args[i] = rewriteAll(locator(), args[i]);
                    if (!CONTINUES.test(args[0])) headline = args[0];
                    for (let i = 0; i < args.length; i++) if (typeof args[i] === 'string') args[i] = rewriteBare(locator(), args[i], headline);
                    const text = args.map((a) => (typeof a === 'string' ? a : a && a.stack ? a.stack : '')).join(' ');
                    if (pending) {
                        if (!CONTINUES.test(text)) flush();
                        else if (EXACT_PLACE.test(text)) { pending.code = null; pending.sure = true; }
                        else {
                            const inPage = pageErrorPlace(text);
                            // បន្ទាត់លម្អិតប្រាប់ឈ្មោះឯកសារ ➜ ជំនួសតែការទាយ មិនជំនួសកន្លែងប្រាកដ
                            const framed = inPage || pending.sure ? null : framedPlace(locator(), text);
                            const named = inPage || framed || pending.sure ? [] : namedFiles(locator(), text, pending.info);
                            if (inPage) pending.code = inPage;
                            else if (framed) { pending.code = framed; pending.sure = true; }
                            else if (named.length) { pending.code = '📍 ឯកសារ ៖ ' + named.join(' · '); pending.sure = true; }
                            else if (!inPage) pending.code = withRules(pending.code, deniedBy(locator(), pending.info, text));
                        }
                    }
                    const failed = text.split('\n').find((row) => FAIL_LINE.test(row) && !SUMMARY_LINE.test(row));
                    if (failed && noted.size < MAX_NOTES && !noted.has(text)) {
                        noted.add(text);
                        const limit = Error.stackTraceLimit;
                        Error.stackTraceLimit = 40;
                        const stack = new Error().stack;
                        Error.stackTraceLimit = limit;
                        note = Object.assign(explain(text, stack), { print });
                    }
                }
            } catch (e) { note = null; }
            original.apply(console, args);
            if (note) {
                flush();
                pending = note;
                later(flush).unref();
            }
        };
    }
    process.on('exit', flush);
    process.on('uncaughtExceptionMonitor', (error) => {
        try {
            flush();
            const stack = String((error && error.stack) || error);
            const frames = [...stack.matchAll(VM_REF)];
            const [whole = '', , frame, number, column] = frames.find((m) => m[4]) || frames[0] || [];
            const viewed = number ? [] : stack.match(VIEW_REF) || [];
            const at = number ? vmSite(locator(), stack, frame, Number(number), Number(column) || 0) : viewed.length ? locator().rewrite(viewed[0]) : null;
            // mock របស់ checker បោះដោយខ្លួនឯង ➜ កូដ App គ្រាន់តែជាអ្នកហៅ មិនមែនកន្លែងដែលបោះ
            const own = !stack.split(toolsReal)[0].includes(whole || viewed[0]);
            const thrower = ['ZoeW', 'ZoeKeyGen'].filter((app) => at && at.includes(app + '/'));
            const note = explain(thrower.length === 1 ? stack + ' ' + thrower[0] : stack, stack);
            for (const row of [at && (own ? '📍 កូដដែល checker វាស់ ៖ ' : '📍 កន្លែងបោះកំហុស ៖ ') + at, note.code, note.test]) if (row) process.stderr.write('         ' + row + '\n');
        } catch (e) {}
    });
    return true;
}

/** ឯកសារដែល checker មួយបើក (output គ្មានសារ FAIL ៖ `node --test` · checker គាំង) ៖ ឯកសារដែលបន្ទាត់គាំងប្រើ មុនគេ */
function measuredBy(root, script, number) {
    const info = checkerInfo(realOf(path.join(TOOLS, path.relative('tools/audit-tools', script))));
    if (!info || META.test(path.basename(info.file))) return [];
    const rows = info.source.split('\n');
    const start = number ? rows.slice(0, number - 1).join('\n').length : 0;
    const near = number ? openedFiles(locator(root), info).within(start, start + 1 + (rows[number - 1] || '').length) : [];
    return [...new Set([...near, ...measuredFiles(locator(root), info, '')])].slice(0, 3);
}

module.exports = {
    measuredBy,
    install, locator, explain, sourceLabel, SUMMARY_LINE,
    at: (view, line, app) => locator().at(view, line, app),
    moduleAt: (modulePath, line, view) => locator().moduleAt(modulePath, line, view),
    offsetAt: (view, source, offset, app) => locator().at(view, source.slice(0, offset).split('\n').length, app)
};
