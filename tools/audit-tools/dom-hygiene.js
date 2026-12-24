const { modulePrograms } = require('./audit-module-ast');
const acorn = require('acorn');
const fs = require('fs');
const path = require('path');
const { at, moduleAt } = require('./source-locator.js');
// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` និង
// `checker-coverage.js` បញ្ជាក់បានថា checker នេះពិតជាអានកូដមែន។
const root = process.env.DOMHYG_APP_DIR ? path.resolve(process.env.DOMHYG_APP_DIR) : path.resolve(__dirname, '../..');

// ids that hold no customer data, or that a documented path already clears.
// Add here only with a reason — an unexplained entry hides the next real leak.
const ACCEPTED = {
    firebaseConfigInput: 'Firebase client config is deliberately not a secret in this project',
    biometricToggleState: 'បើក/បិទ/មិនគាំទ្រ label for the device biometric setting — no customer data',
    pinModalMsg: 'status text only',
    newPrivateKeyOutput: "closeModal('keypairModal') wipes it on every dismiss path",
    newPublicKeyOutput: 'public half of the keypair, not a secret',
    setupLinkUrlInput: 'Base URL of the target site, deliberately remembered in localStorage',
    firebaseStatusText: 'connection status label',
    navAuthBtn: 'auth button label',
    kgNextBtn: 'ZoeKeyGen ៖ ស្លាកប៊ូតុង «ជំហានបន្ទាប់» (អត្ថបទថេរ · គ្មានទិន្នន័យអ្នកប្រើ)'
};

// ⛔ App React ៖ វាល JSX ដែលគ្មាន `value`/`checked` (uncontrolled) រក្សាអ្វីដែលបុគ្គលិកវាយ **ក្នុង DOM ផ្ទាល់** ➜ `state-hygiene`
//    មើលមិនឃើញ · ការស្កេន `getElementById()` ខាងក្រោមឃើញ ០ លើ ZoeW។ វាលនីមួយៗត្រូវមានផ្លូវសម្អាតពេលចាកចេញ ឬហេតុផលខាងក្រោម។
const UNCONTROLLED_ACCEPTED = {
    customDateInput: 'ថ្ងៃនៃតម្រង · គ្មានទិន្នន័យអតិថិជន',
    fileInput: 'រូបដែលទើបជ្រើស · `phone-suggest.ts` សម្អាតភ្លាមក្រោយអាន',
    configQrImageInput: 'រូប QR នៃការកំណត់ · `config-qr.ts` សម្អាតភ្លាមក្រោយអាន',
    palmSignPhotoInput: 'រូបថតចុះហត្ថលេខា · `onChange` សម្អាតមុនប្រើឯកសារ',
    palmSignGalleryInput: 'រូបពីវិចិត្រសាល · `onChange` សម្អាតមុនប្រើឯកសារ',
    firebaseConfigInput: 'ការកំណត់ឧបករណ៍ · មិនមែនអាថ៌កំបាំងក្នុងគម្រោងនេះ',
    sbUrlInput: 'ការកំណត់ឧបករណ៍ · URL សាធារណៈរបស់ Supabase',
    sbKeyInput: 'ការកំណត់ឧបករណ៍ · publishable key សាធារណៈ (`supabaseKeyIsSecret` បដិសេធ secret)',
    sbDomainInput: 'ការកំណត់ឧបករណ៍ · ដែនអ៊ីមែលរបស់ហាង',
    lookupApiUrlInput: 'ការកំណត់ឧបករណ៍ · អាសយដ្ឋាន API (តម្លៃសម្ងាត់ជាវាលដាច់ ហើយត្រូវសម្អាត)',
    lookupApiHeaderNameInput: 'ការកំណត់ឧបករណ៍ · ឈ្មោះ header (តម្លៃជាវាលដាច់ ហើយត្រូវសម្អាត)',
    lookupApiPhoneFieldInput: 'ការកំណត់ឧបករណ៍ · ឈ្មោះវាលក្នុងចម្លើយ API',
    lookupApiCodFieldInput: 'ការកំណត់ឧបករណ៍ · ឈ្មោះវាលក្នុងចម្លើយ API',
    lookupApiDodFieldInput: 'ការកំណត់ឧបករណ៍ · ឈ្មោះវាលក្នុងចម្លើយ API',
    exchangeRateInput: 'អត្រាប្រាក់របស់ហាង · មិនមែនទិន្នន័យអតិថិជន',
    lockerPrefixInput: 'ការកំណត់ឈ្មោះ Locker · មិនមែនទិន្នន័យអតិថិជន',
    lockerCountInput: 'ការកំណត់ឈ្មោះ Locker · មិនមែនទិន្នន័យអតិថិជន',
    loginEmailInput: 'ឈ្មោះចូលដែល App ចងចាំដោយចេតនា (`showLoginModalWithPrefill`)',
    registerUsernameInput: 'ឈ្មោះចូលរបស់បុគ្គលិកខ្លួនឯង · ពាក្យសម្ងាត់ និងកូដអញ្ជើញជាវាលដាច់ ហើយត្រូវសម្អាត',
    resetUsernameInput: 'ឈ្មោះចូលរបស់បុគ្គលិកខ្លួនឯង · ពាក្យសម្ងាត់ និងកូដប្តូរជាវាលដាច់ ហើយត្រូវសម្អាត'
};
// ប្រភេទដែលមិនរក្សាអត្ថបទ ៖ បើក/បិទ ឬទីតាំងរំកិល
const VALUELESS_TYPES = new Set(['checkbox', 'radio', 'range']);

function uncontrolledFields(text) {
    const out = [];
    const parts = text.split(/^\/\/ === (.+)$/m);
    const key = (p) => (p.type === 'Property' && !p.computed ? (p.key.type === 'Identifier' ? p.key.name : String(p.key.value)) : null);
    for (let i = 1; i < parts.length; i += 2) {
        const file = parts[i].trim();
        const ast = acorn.parse(parts[i + 1], { ecmaVersion: 'latest', sourceType: 'module', locations: true });
        // ref ដែលរក្សាក្នុងថេររបស់ module (`const headerRowRef = refWithNative('siHeaderRowInput', …)`)
        const refConsts = new Map();
        const refName = (node) => {
            if (!node) return null;
            if (node.type === 'Identifier') return refConsts.get(node.name) || null;
            if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier' || !/^ref(?:To|WithNative)$/.test(node.callee.name)) return null;
            const first = node.arguments[0];
            return first && first.type === 'Literal' ? String(first.value) : null;
        };
        walk(ast, (n) => { if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && refName(n.init)) refConsts.set(n.id.name, refName(n.init)); });
        walk(ast, (n) => {
            if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || !/^jsxs?$/.test(n.callee.name)) return;
            const tag = n.arguments[0];
            const props = n.arguments[1];
            if (!tag || tag.type !== 'Literal') return;
            const own = new Map(((props && props.properties) || []).filter(key).map((p) => [key(p), p.value]));
            const editable = own.has('contentEditable');
            if (!/^(?:input|textarea|select)$/.test(tag.value) && !editable) return;
            if (own.has('value') || own.has('checked')) return;
            const type = own.get('type');
            if (type && type.type === 'Literal' && VALUELESS_TYPES.has(type.value)) return;
            const id = own.get('id');
            out.push({ name: refName(own.get('ref')), id: id && id.type === 'Literal' ? String(id.value) : '', tag: tag.value,
                where: moduleAt(file, n.loc.start.line - 1, 'components.js') });
        });
    }
    return out;
}

function walk(n, cb) {
    if (!n || typeof n.type !== 'string') return;
    cb(n);
    for (const k of Object.keys(n)) {
        const v = n[k];
        if (Array.isArray(v)) v.forEach((c) => walk(c, cb));
        else if (v && typeof v.type === 'string') walk(v, cb);
    }
}

let totalGaps = 0;
const acceptedUsed = new Set();
// ⚠️ App `ZoeImport` ត្រូវលុបចេញពី repo ក្នុងកំណែ 2.21.0 — មុខងារនាំចូល
// របស់វាផ្លាស់ចូល **ZoeW ផ្ទាល់**។ ដូច្នេះ **ពាក្យសម្ងាត់នាំចូល**
// (`sheetImportPassword`) និង **កូនសោ AES** (`sheetImportKey`) ព្រមទាំងវាល
// `siApiPasswordInput` ក្នុង DOM ឥឡូវរស់នៅក្នុង `ZoeW/src/**` ➜ ការស្កេន
// ZoeW គ្របពួកវារួចហើយ។ ⛔ កុំបន្ថយវិសាលភាពនៃឯកសារដែលស្កេន — នោះជាថ្នាក់
// «checker ស្កេនឯកសារណាខ្លះ» ដដែលនឹង 2.12.1 · 2.16.0 · 2.19.1។
// `node dom-hygiene.js ZoeKeyGen` ៖ វាស់តែ app មួយ (តេស្តនៃ checker នេះបង្កើតតែកូដ KeyGen) · `run-all.sh` មិនដាក់ឈ្មោះ ➜ វាស់ទាំងពីរ
const APPS = ['ZoeW', 'ZoeKeyGen'];
const only = process.argv.slice(2);
if (only.some((app) => !APPS.includes(app))) {
    console.log('❌ មិនស្គាល់ app ៖ ' + only.join(' '));
    process.exit(2);
}
for (const app of only.length ? only : APPS) {
    const src = fs.readFileSync(root + '/' + app + '/app.js', 'utf8');
    const programs = modulePrograms(src, path.join(root, app, 'app.js'), { ecmaVersion: 2022, sourceType: 'script' });

    // ids that get written with data at runtime
    const written = new Map();

    // Resolve `const x = document.getElementById('id')` with real lexical scoping.
    // A single global name->id map silently keeps only the LAST binding, and this codebase
    // reuses generic names heavily (`tbody`, `container`, `el`, `btn`, `input`) — that blind
    // spot hid a real leak (`deletedTableBody`) for twelve audit rounds. Keep the scoping.
    const FN_TYPES = ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'];

    // walk a subtree WITHOUT descending into nested functions
    function walkOwn(root, cb) {
        (function rec(n, isRoot) {
            if (!n || typeof n.type !== 'string') return;
            if (!isRoot && FN_TYPES.includes(n.type)) return;
            cb(n);
            for (const k of Object.keys(n)) {
                const v = n[k];
                if (Array.isArray(v)) v.forEach((c) => rec(c, false));
                else if (v && typeof v.type === 'string') rec(v, false);
            }
        })(root, true);
    }

    function directChildFunctions(root) {
        const out = [];
        (function rec(n, isRoot) {
            if (!n || typeof n.type !== 'string') return;
            if (!isRoot && FN_TYPES.includes(n.type)) { out.push(n); return; }
            for (const k of Object.keys(n)) {
                const v = n[k];
                if (Array.isArray(v)) v.forEach((c) => rec(c, false));
                else if (v && typeof v.type === 'string') rec(v, false);
            }
        })(root, true);
        return out;
    }

    const scopes = [];
    programs.forEach(ast => (function build(node, parent) {
        const scope = { node: node, parent: parent, bind: new Map() };
        scopes.push(scope);
        walkOwn(node, (n) => {
            if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init &&
                n.init.type === 'CallExpression' && n.init.callee.type === 'MemberExpression' &&
                n.init.callee.property.name === 'getElementById' &&
                n.init.arguments[0] && n.init.arguments[0].type === 'Literal') {
                if (!scope.bind.has(n.id.name)) scope.bind.set(n.id.name, new Set());
                scope.bind.get(n.id.name).add(n.init.arguments[0].value);
            }
        });
        directChildFunctions(node).forEach((c) => build(c, scope));
    })(ast, null));

    for (const scope of scopes) {
        walkOwn(scope.node, (n) => {
            if (n.type !== 'AssignmentExpression' || n.left.type !== 'MemberExpression') return;
            const prop = n.left.property && n.left.property.name;
            if (!['value', 'innerText', 'textContent', 'innerHTML'].includes(prop)) return;
            // skip constant assignments (literals) — those aren't leaked data
            if (n.right.type === 'Literal') return;
            const obj = n.left.object;
            const ids = [];
            if (obj.type === 'Identifier') {
                let s = scope;
                while (s) {
                    if (s.bind.has(obj.name)) { ids.push(...s.bind.get(obj.name)); break; }
                    s = s.parent;
                }
            } else if (obj.type === 'CallExpression' && obj.callee.type === 'MemberExpression' &&
                     obj.callee.property.name === 'getElementById' && obj.arguments[0] &&
                     obj.arguments[0].type === 'Literal') {
                ids.push(obj.arguments[0].value);
            }
            if (!ids.length) return;
            const line = src.slice(0, n.start).split('\n').length;
            for (const id of ids) {
                if (!written.has(id) || written.get(id) > line) written.set(id, line);
            }
        });
    }

    // what clearSensitiveModalFields / showLoginModalWithPrefill actually blanks
    const cleared = new Set();
    const clearFns = ['clearSensitiveModalFields', 'clearLookupStatus', 'showLoginModalWithPrefill', 'clearGeneratedKeyResult'];
    // ⛔ helper សម្អាតរបស់មុខងារមួយ (ឧ. `sbAdminReset()` ក្នុង ZoeKeyGen) រាប់ **តែពេល** ផ្លូវចាកចេញ (`showLoginModalWithPrefill`) ហៅវាពិត
    const REACHABLE_CLEAR_FNS = ['sbAdminReset'];
    const bodyOf = (fn) => {
        const i = src.indexOf('function ' + fn + '(');
        if (i === -1) return '';
        let d = 0, j = src.indexOf('{', i), started = false, end = j;
        for (; j < src.length; j++) {
            if (src[j] === '{') { d++; started = true; }
            else if (src[j] === '}') { d--; if (started && d === 0) { end = j; break; } }
        }
        return src.slice(i, end);
    };
    const logoutBody = bodyOf('showLoginModalWithPrefill');
    for (const fn of REACHABLE_CLEAR_FNS) {
        if (new RegExp('\\b' + fn + '\\(').test(logoutBody)) clearFns.push(fn);
    }
    for (const fn of clearFns) {
        const body = bodyOf(fn);
        for (const m of body.matchAll(/'([A-Za-z][\w-]*)'/g)) cleared.add(m[1]);
    }

    if (app === 'ZoeKeyGen') {
        const functions = new Map(programs.flatMap(program => program.body)
            .filter(node => node.type === 'FunctionDeclaration').map(node => [node.id.name, node]));
        const callsDirectly = (caller, callee) => {
            for (const statement of functions.get(caller)?.body.body || []) {
                if (['ReturnStatement', 'ThrowStatement'].includes(statement.type)) break;
                const call = statement.type === 'ExpressionStatement' && statement.expression;
                if (call?.type === 'CallExpression' && call.callee.type === 'Identifier' && call.callee.name === callee) return true;
            }
            return false;
        };
        if (callsDirectly('showLoginModalWithPrefill', 'invalidateSensitiveSession') &&
            callsDirectly('invalidateSensitiveSession', 'clearSecureKeySetup')) {
            for (const statement of functions.get('clearSecureKeySetup')?.body.body || []) {
                if (['ReturnStatement', 'ThrowStatement'].includes(statement.type)) break;
                const call = statement.type === 'ExpressionStatement' && statement.expression;
                if (call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression' ||
                    call.callee.computed || call.callee.property.name !== 'forEach' || call.callee.object.type !== 'ArrayExpression') continue;
                const callback = call.arguments[0];
                if (!callback || !['ArrowFunctionExpression', 'FunctionExpression'].includes(callback.type) ||
                    callback.params[0]?.type !== 'Identifier' || callback.body.type !== 'BlockStatement' || callback.body.body.length !== 2) continue;
                const [declaration, guard] = callback.body.body;
                const binding = declaration?.type === 'VariableDeclaration' && declaration.declarations.length === 1 && declaration.declarations[0];
                const select = binding?.init;
                if (binding?.id?.type !== 'Identifier' || select?.type !== 'CallExpression' ||
                    select.callee.type !== 'MemberExpression' || select.callee.object.name !== 'document' ||
                    select.callee.computed || select.callee.property.name !== 'getElementById' ||
                    select.arguments[0]?.type !== 'Identifier' || select.arguments[0].name !== callback.params[0].name ||
                    guard?.type !== 'IfStatement' || guard.test.type !== 'Identifier' || guard.test.name !== binding.id.name ||
                    guard.alternate || guard.consequent.type !== 'ExpressionStatement') continue;
                const blank = guard.consequent.expression;
                if (blank.type !== 'AssignmentExpression' || blank.operator !== '=' || blank.left.type !== 'MemberExpression' ||
                    blank.left.object.type !== 'Identifier' || blank.left.object.name !== binding.id.name || blank.left.computed ||
                    !['value', 'innerText', 'textContent', 'innerHTML'].includes(blank.left.property.name) ||
                    blank.right.type !== 'Literal' || blank.right.value !== '') continue;
                for (const id of call.callee.object.elements) {
                    if (id?.type === 'Literal' && typeof id.value === 'string') cleared.add(id.value);
                }
            }
        }
    }

    if (app === 'ZoeW') {
        const componentsPath = path.join(root, app, 'components.js');
        const fields = fs.existsSync(componentsPath) ? uncontrolledFields(fs.readFileSync(componentsPath, 'utf8')) : [];
        // មុខងារដែល `clearSensitiveModalFields()` ហៅផ្ទាល់ ➜ `setFieldValue('<វាល>', '')` របស់វារាប់ជាការសម្អាត
        const blanked = new Set();
        const sessionBody = bodyOf('clearSensitiveModalFields');
        const list = /\bconst fieldsToBlank = \[([^\]]*)\];/.exec(sessionBody);
        if (list && /\bfieldsToBlank\.forEach\(\((\w+)\) => \{\s*blankElementById\(\1\);\s*\}\);/.test(sessionBody)) {
            for (const m of list[1].matchAll(/['"]([A-Za-z][\w-]*)['"]/g)) blanked.add(m[1]);
        }
        for (const call of sessionBody.matchAll(/^\s*(?:void )?([a-z]\w*)\([^()]*\);/gm)) {
            for (const m of bodyOf(call[1]).matchAll(/\bsetFieldValue\(['"]([\w-]+)['"], ['"]{2}\)/g)) blanked.add(m[1]);
        }
        const used = new Set(fields.map((f) => f.name || f.id));
        const problems = fields.filter((f) => !blanked.has(f.name) && !(Object.hasOwn(UNCONTROLLED_ACCEPTED, f.name || f.id)))
            .map((f) => (f.name || f.id || '(គ្មានឈ្មោះ)') + ' <' + f.tag + '>' + (f.name ? '' : ' គ្មាន `ref={refTo(…)}` ➜ ផ្លូវចាកចេញសម្អាតមិនបាន') + '   (' + f.where + ')');
        Object.keys(UNCONTROLLED_ACCEPTED).filter((id) => !used.has(id)).forEach((id) => problems.push(id + ' ៖ ការលើកលែងគ្មានវាលប្រើទៀត'));
        Object.keys(UNCONTROLLED_ACCEPTED).filter((id) => blanked.has(id)).forEach((id) => problems.push(id + ' ៖ ត្រូវសម្អាតរួចហើយ មិនត្រូវការការលើកលែង'));
        if (fields.length < 40) problems.push('ស្កេនឃើញវាល JSX តែ ' + fields.length + ' (រំពឹង ≥ 40)');
        if (blanked.size < 40) problems.push('ផ្លូវចាកចេញសម្អាតតែ ' + blanked.size + ' ធាតុ (រំពឹង ≥ 40)');
        totalGaps += problems.length;
        console.log('--- ZoeW (JSX) --- uncontrolled fields: ' + fields.length + ' · kept after logout without a reason: ' + problems.length);
        problems.forEach((text) => console.log('    ⚠ ' + text));
    } else if (written.size < 20) {
        totalGaps++;
        console.log('    ⚠ ' + app + ' ៖ ស្កេនឃើញតែ ' + written.size + ' id ដែលទទួលទិន្នន័យ (រំពឹង ≥ 20)');
    }

    const gaps = [...written.entries()]
        .filter(([id]) => {
            if (cleared.has(id)) return false;
            if (Object.hasOwn(ACCEPTED, id)) { acceptedUsed.add(id); return false; }
            return true;
        })
        .sort((a, b) => a[1] - b[1]);
    totalGaps += gaps.length;
    console.log('--- ' + app + ' --- ids written with data but never blanked on logout: ' + gaps.length);
    gaps.forEach(([id, line]) => console.log('    ⚠ ' + id + '   (first written at ' + at('app.js', line, app) + ')'));
}
// ការលើកលែងដែលគ្មាន id ណាប្រើ នឹងលាក់ការលេចធ្លាយពិតពេលឈ្មោះនោះត្រូវប្រើឡើងវិញ ➜ លុបចេញពីបញ្ជី
const deadAccepted = only.length ? [] : Object.keys(ACCEPTED).filter((id) => !acceptedUsed.has(id));
totalGaps += deadAccepted.length;
deadAccepted.forEach((id) => console.log('    ⚠ ACCEPTED.' + id + ' ៖ គ្មាន id ណាប្រើការលើកលែងនេះទៀត'));
console.log(totalGaps === 0
    ? '\n✅ គ្មានវាលដែលនៅសល់ទិន្នន័យក្នុង DOM ក្រោយចាកចេញទេ' + (only.length ? ' (វាស់តែ ' + only.join(' · ') + ')' : '')
    : '\n❌ ' + totalGaps + ' វាល');
process.exit(totalGaps === 0 ? 0 : 1);
