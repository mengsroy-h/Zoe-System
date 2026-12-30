'use strict';
// ⛔ ម៉ូឌុលរួម (មិនមែន checker) ៖ **sandbox `vm` ដែលមាន declaration ពិតរបស់ App គ្រប់ឈ្មោះ**។
//
// checker ភាគច្រើនស្រង់ function ពិតតាម «បញ្ជីឈ្មោះ» ចូល `vm`។ ពេលកូដ App ហៅ helper ថ្មី បញ្ជីនោះខ្វះវា ៖
// កូដ App លេប `ReferenceError` ក្នុង `catch` របស់វា ហើយ checker នៅបៃតងដោយវាស់តែមួយផ្នែក។
//
//   - `completeSandbox(ctx, root)` ៖ ឈ្មោះណាដែល context មិនទាន់មាន ➜ declaration ពិតពីម៉ូឌុលរបស់វា បង្កើតពេលត្រូវការ
//     លើកដំបូង។ អ្វីដែល checker ផ្តល់ (stub · ស្ថានភាព) ឈ្នះជានិច្ច ទោះផ្តល់មុន ឬក្រោយការហៅនេះ។
//   - `appNames(root)` ៖ ឈ្មោះកម្រិតកំពូលទាំងអស់នៃកូដដែលដឹក (`missing-name-guard.cjs` វិនិច្ឆ័យតាមវា)
//
// ⛔ ឈ្មោះដែលមានក្នុងម៉ូឌុលច្រើនជាងមួយ (`text` · `integer` …) មិនបង្ហាញជាសកលទេ ៖ function នីមួយៗឃើញច្បាប់ចម្លងនៃម៉ូឌុលខ្លួន។
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const STATE = 'state';
const indexes = new Map();

/** `Map(ឈ្មោះ ➜ [{ name, file, kind, code }])` ពីទិដ្ឋភាពម៉ូឌុល បូកអថេរស្ថានភាពដែលទិដ្ឋភាពប្រកាសរវាងម៉ូឌុល */
function appIndex(root) {
    const app = path.join(path.resolve(root), 'ZoeW');
    if (indexes.has(app)) return indexes.get(app);
    const acorn = require('./react-view.js').auditAcorn();
    const views = JSON.parse(fs.readFileSync(path.join(app, 'audit-module-views.json'), 'utf8'));
    const source = fs.readFileSync(path.join(app, 'app.js'), 'utf8');
    const index = new Map();
    const note = (name, file, kind, code) => {
        if (!index.has(name)) index.set(name, []);
        index.get(name).push({ name, file, kind, code });
    };
    const read = (file, text) => {
        for (const node of acorn.parse(text, { ecmaVersion: 'latest' }).body) {
            if (node.type === 'FunctionDeclaration') note(node.id.name, file, 'function', text.slice(node.start, node.end));
            else if (node.type === 'ClassDeclaration') note(node.id.name, file, 'class', text.slice(node.start, node.end));
            else if (node.type === 'VariableDeclaration') for (const item of node.declarations) {
                if (item.id.type !== 'Identifier') throw new Error('app-sandbox ៖ ទម្រង់ប្រកាសមិនស្គាល់ក្នុង ' + file);
                note(item.id.name, file, node.kind, item.init ? text.slice(item.init.start, item.init.end) : 'undefined');
            }
        }
    };
    const placed = Object.entries(views).map(([file, text]) => ({ file, text, at: source.indexOf(text) }));
    if (!placed.length || placed.some(({ at }) => at < 0)) throw new Error('app-sandbox ៖ ទិដ្ឋភាពម៉ូឌុលមិនត្រូវនឹងកូដដែល build');
    let end = 0;
    for (const { file, text, at } of placed.sort((a, b) => a.at - b.at)) {
        read(STATE, source.slice(end, at));
        read(file, text);
        end = at + text.length;
    }
    indexes.set(app, index);
    return index;
}

function completeSandbox(ctx, root) {
    const index = appIndex(root);
    const shared = new Map();
    for (const places of index.values()) if (places.length > 1) for (const place of places) {
        if (!shared.has(place.file)) shared.set(place.file, []);
        shared.get(place.file).push(place);
    }
    const own = [...index].filter(([, places]) => places.length === 1).map(([name]) => name);
    // ⛔ ឈ្មោះដែល declaration របស់ checker បរាជ័យពាក់កណ្តាលទី បោះ `ReferenceError` ពេលសាក ➜ មិនចាត់ទុកថាខ្វះ ហើយបោះម្តងទៀតពេលកូដ App ហៅវាពិត
    const absent = vm.runInContext('{ const absent = []; ' + own.map((name) =>
        `try { if (typeof ${name} === 'undefined' && !('${name}' in globalThis)) absent.push('${name}'); } catch (e) {}`).join('\n') + '\nabsent; }', ctx);
    const scopes = new Map();
    const scopeOf = (file) => {
        if (scopes.has(file)) return scopes.get(file);
        const declarations = (shared.get(file) || []).map(({ name, kind, code }) =>
            kind === 'function' || kind === 'class' ? code : `${kind} ${name} = ${code};`);
        const scope = vm.runInContext('(function () {' + declarations.join('\n') + '\nreturn function () { return eval(arguments[0]); };\n})()', ctx);
        scopes.set(file, scope);
        return scope;
    };
    const make = (name) => {
        const { file, code } = index.get(name)[0];
        return scopeOf(file)('(' + code + '\n)\n//# sourceURL=app-sandbox/' + file);
    };
    vm.runInContext(`(function (names, make) {
        const settle = (name, value) => Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: true });
        for (const name of names) Object.defineProperty(globalThis, name, {
            configurable: true, enumerable: false,
            get() { const value = make(name); settle(name, value); return value; },
            set(value) { settle(name, value); }
        });
    })`, ctx)(absent, make);
    return ctx;
}

/** ឈ្មោះកម្រិតកំពូលនៃកូដ App ដែលដឹក ៖ ម៉ូឌុល ZoeW · អថេរស្ថានភាព · script របស់ App ទាំង ២ (`license-verify.js` …) */
function appNames(root) {
    const names = new Set(fs.existsSync(path.join(root, 'ZoeW/audit-module-views.json')) ? appIndex(root).keys() : []);
    for (const app of ['ZoeW', 'ZoeKeyGen']) {
        const dir = path.join(root, app);
        if (!fs.existsSync(dir)) continue;
        for (const file of fs.readdirSync(dir)) {
            if (!file.endsWith('.js') || /^(?:view-originals|view-overrides|components|qrcode)\.js$/.test(file) || app === 'ZoeW' && file === 'app.js') continue;
            for (const found of fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/^ {0,4}(?:async function\*?|function\*?|const|let|var|class) ([A-Za-z_$][\w$]*)/gm)) names.add(found[1]);
        }
    }
    return names;
}

module.exports = { completeSandbox, appNames };
