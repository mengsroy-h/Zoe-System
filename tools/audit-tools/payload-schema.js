const { modulePrograms } = require('./audit-module-ast');
const { localCacheWrites } = require('./payload-local-cache.cjs');
const fs = require('fs');
const path = require('path');
const { at } = require('./source-locator.js');
const acorn = require('acorn');

// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` និង
// `checker-coverage.js` បញ្ជាក់បានថា checker នេះពិតជាអានកូដមែន។
const ROOT = process.env.PAYLOAD_APP_DIR ? path.resolve(process.env.PAYLOAD_APP_DIR) : path.resolve(__dirname, '../..');
const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-database.rules.json'), 'utf8')).rules;

function schemaFields(node) {
    return new Set(Object.keys(node).filter((k) => !k.startsWith('.') && !k.startsWith('$')));
}
function allowsOther(node) {
    if (!node.$other) return true;
    const v = node.$other['.validate'];
    return !(v === false || v === 'false');
}

// item-shaped objects and the rules node each is ultimately written to
const TARGETS = {
    'zoew_scan_history_cod_dod/$itemId': rules.zoew_scan_history_cod_dod.$itemId,
    'zoew_recently_deleted_cod_dod/$itemId': rules.zoew_recently_deleted_cod_dod.$itemId,
    'zoew_scan_history_cod_dod/$itemId/barcodes/$idx': rules.zoew_scan_history_cod_dod.$itemId.barcodes.$idx,
    'zoew_recently_deleted_cod_dod/$itemId/barcodes/$idx': rules.zoew_recently_deleted_cod_dod.$itemId.barcodes.$idx
};

// variables in ZoeW/src/** that hold an object destined for each node
const ITEM_VARS = new Set(['item', 'newItem', 'entry', 'updated', 'targetItem', 'itemToRestore',
    'currentItem', 'freshItem', 'revertItem', 'existingItem']);
const TRASH_VARS = new Set(['trashItem', 'removed', 'deletedItem']);
const BARCODE_VARS = new Set(['b', 'bc', 'barcode', 'restoredBc', 'newBarcode', 'revertB']);
// ⛔ ZoeW ជា React ៖ view model ក្នុងឃ្លាំង (មិនមែន payload Firebase) ដែលកូដហៅថា `item` ដែរ ➜ ការសម្គាល់តាម **ប្រភពនៃ
//    ការប្រកាស** ៖ អថេរដែល `const <ឈ្មោះ> = <function>(...)` ក្នុង function ដដែល ជា view model មិនមែនកំណត់ត្រា
//    ⛔ រាល់ធាតុមានហេតុផល — កុំបន្ថែមដោយគ្មានការតាមដានពិត
const VIEW_MODEL_SOURCES = {
    toastItem: 'toast ក្នុង `uiState.toasts` (`ToastList.tsx` គូរ) — គ្មានផ្លូវណាសរសេរវាទៅ Firebase'
};
// ⛔ កំណត់ត្រាក្នុងឧបករណ៍ (localStorage) ដែលកូដហៅថា `entry` ដែរ ➜ មិនមែន payload Firebase ទេ ➜ ប្រៀបនឹង schema **ផ្ទាល់របស់វា** នៅទីនេះ
//    (មិនមែន rules) ៖ គន្លឹះ = `<function>:<អថេរ>` · អថេរប្រកាសពី object literal ក្នុង function នោះ (មិនមែនកញ្ចប់ដែលយកពីកន្លែងផ្សេង) ·
//    function មិនហៅ Firebase ផ្ទាល់ · field នីមួយៗមានរូបរាង (`shape`) និង guard ដែលការពារតម្លៃ (`if (<guard>(x)) entry.f = x`)
//    ⛔ field មិនមានក្នុង schema នេះ · គ្មាន guard · ធាតុ ឬ field ងាប់ (គ្មានការសរសេរ) ➜ FAIL
const LOCAL_RECORDS = {
    'beginPickupIntent:entry': {
        store: 'zoew_pickup_journal_v2:',
        reason: 'journal ស្ថិតិយក (`writePickupJournal()` ➜ localStorage តែប៉ុណ្ណោះ)',
        fields: { item: { shape: 'string item id (`[a-zA-Z0-9_-]+`)', guard: 'pickupJournalItemId' },
            serverAt: { shape: 'positive safe integer ms on the trusted server clock (start of the wait `PICKUP_PHONE_HOLD_MS` of an entry without `closePlan`)', guard: 'pickupServerStampValid' } }
    },
    'markCleanupJournalStage:entry': {
        store: 'zoew_cleanup_journal_v2:',
        reason: 'វាល stage របស់ journal cleanup ក្នុងឧបករណ៍; ប្រភព readCleanupJournal/filter និងច្រក writeCleanupJournal មិនមែន Firebase។',
        source: 'readCleanupJournal', persist: 'writeCleanupJournal',
        fields: { stage: { shape: 'parameter stage របស់ protocol cleanup', parameter: 'stage' } }
    }
};

// Map នេះរក្សា runtime ZTO observations; `entry` ជា callback value មិនមែន
// package payload។ លើកលែងតែ field ដែលបានតាមដាន និង binding ពិតខាងក្រោម។
const RUNTIME_MAP_RECORDS = {
    'pruneZtoReturnedEvidence:entry': { source: 'ztoReturnedEvidence', fields: ['noted'],
        reason: 'clock observation ក្នុង runtime Map; pruning មិនសរសេរ Firebase' }
};
function runtimeMapValue(fnNode, name, parents, source) {
    const bindings = node => !node ? [] : node.type === 'Identifier' ? [node.name]
        : node.type === 'RestElement' ? bindings(node.argument)
        : node.type === 'AssignmentPattern' ? bindings(node.left)
        : node.type === 'ArrayPattern' ? node.elements.flatMap(bindings)
        : node.type === 'ObjectPattern' ? node.properties.flatMap(property => bindings(property.type === 'RestElement' ? property.argument : property.value)) : [];
    const shadows = node => bindings(node).some(value => [name, source].includes(value));
    let rebound = false;
    (function scan(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'VariableDeclarator' && shadows(node.id)
            || node.type === 'AssignmentExpression' && shadows(node.left)
            || node.type === 'UpdateExpression' && shadows(node.argument)
            || node.type === 'CatchClause' && shadows(node.param)
            || node.type === 'FunctionDeclaration' && [name, source].includes(node.id?.name)
            || /Function/.test(node.type) && node.params.some(param => bindings(param).includes(source))) rebound = true;
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) value.forEach(scan);
            else if (value && typeof value === 'object' && value.type) scan(value);
        }
    })(fnNode);
    if (rebound || fnNode.params.some(shadows)) return false;
    const index = parents.findLastIndex(node => /Function/.test(node.type));
    const callback = parents[index], call = parents[index - 1];
    return callback?.type === 'ArrowFunctionExpression' && callback.params[0]?.name === name
        && call?.type === 'CallExpression' && call.arguments[0] === callback
        && call.callee.type === 'MemberExpression' && !call.callee.computed
        && call.callee.object.name === source && call.callee.property.name === 'forEach';
}

function sliceLimitFor(src, at) {
    let depth = 0;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return i - at + 1; }
    }
    return 4000;
}

let problems = 0;
for (const app of ['ZoeW']) {
    const src = fs.readFileSync(path.join(ROOT, app, 'app.js'), 'utf8');
    const programs = modulePrograms(src, path.join(ROOT, app, 'app.js'), { ecmaVersion: 2022, locations: true });

    const moduleFile = path.join(ROOT, app, 'audit-module-views.json');
    const cacheWrites = localCacheWrites(src, programs, fs.existsSync(moduleFile) ? JSON.parse(fs.readFileSync(moduleFile, 'utf8')) : {});

    const found = { item: new Map(), trash: new Map(), barcode: new Map() };
    const viewModelHits = new Map();
    const localHits = new Map();
    const localFieldHits = new Set();
    const localProblems = [];
    const runtimeHits = new Set();
    const mapDeclarations = new WeakMap();
    for (const ast of programs) {
        const names = new Set();
        for (const node of ast.body) if (node.type === 'VariableDeclaration' && node.kind === 'const') {
            for (const declaration of node.declarations) if (declaration.id.type === 'Identifier'
                && declaration.init?.type === 'NewExpression' && declaration.init.callee.name === 'Map'
                && declaration.init.arguments.length === 0) names.add(declaration.id.name);
        }
        mapDeclarations.set(ast, names);
    }
    for (const [body, expected] of [
        ['ztoReturnedEvidence.forEach(entry => { entry.noted = now; });', true],
        ['scanHistory.forEach(entry => { entry.noted = now; });', false],
        ['ztoReturnedEvidence.forEach(entry => { entry = barcode; entry.noted = now; });', false],
        ['((ztoReturnedEvidence) => { ztoReturnedEvidence.forEach(entry => { entry.noted = now; }); })(scanHistory);', false],
        ['const ztoReturnedEvidence = scanHistory; ztoReturnedEvidence.forEach(entry => { entry.noted = now; });', false],
        ['const {ztoReturnedEvidence} = holder; ztoReturnedEvidence.forEach(entry => { entry.noted = now; });', false],
        ['ztoReturnedEvidence.forEach(entry => { ({entry} = holder); entry.noted = now; });', false],
        ['ztoReturnedEvidence.forEach(entry => { (() => { entry.noted = now; })(); });', false],
        ['ztoReturnedEvidence.map(entry => { entry.noted = now; });', false],
        ['ztoReturnedEvidence.forEach(other => { entry.noted = now; });', false]
    ]) {
        const fn = acorn.parse('function sample() {' + body + '}', { ecmaVersion: 2022 }).body[0], parents = [];
        let actual;
        (function visit(node) {
            if (!node || typeof node !== 'object') return;
            if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && node.left.object.name === 'entry')
                actual = runtimeMapValue(fn, 'entry', parents, 'ztoReturnedEvidence');
            parents.push(node);
            for (const value of Object.values(node)) {
                if (Array.isArray(value)) value.forEach(visit);
                else if (value && typeof value === 'object' && value.type) visit(value);
            }
            parents.pop();
        })(fn);
        if (actual !== expected) { console.log('   FAIL  runtime Map lineage probe: ' + body); problems++; }
    }
    const localRecordIsLiteral = (fnNode, name) => {
        let literal = 0;
        let other = 0;
        (function scan(n) {
            if (!n || typeof n !== 'object') return;
            if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.id.name === name) {
                if (n.init && n.init.type === 'ObjectExpression') literal++;
                else other++;
            }
            for (const k of Object.keys(n)) {
                const v = n[k];
                if (Array.isArray(v)) v.forEach(scan);
                else if (v && typeof v === 'object' && v.type) scan(v);
            }
        })(fnNode.body);
        return literal > 0 && other === 0;
    };
    const localRecordFromCollection = (fnNode, name, parents, record) => {
        if (!record.source || !record.persist) return false;
        const declarations = new Map();
        for (const statement of fnNode.body.body) if (statement.type === 'VariableDeclaration' && statement.kind === 'const') {
            for (const item of statement.declarations) if (item.id.type === 'Identifier') declarations.set(item.id.name, item.init);
        }
        const fromSource = (node, seen = new Set()) => {
            if (node?.type === 'Identifier') {
                if (seen.has(node.name)) return false;
                seen.add(node.name);
                return fromSource(declarations.get(node.name), seen);
            }
            if (node?.type !== 'CallExpression') return false;
            if (node.callee.type === 'Identifier') return node.callee.name === record.source;
            return node.callee.type === 'MemberExpression' && !node.callee.computed && node.callee.property.name === 'filter'
                && fromSource(node.callee.object, seen);
        };
        for (let i = parents.length - 1; i >= 0; i--) {
            const callback = parents[i], call = parents[i - 1];
            if (callback.type !== 'ArrowFunctionExpression' || callback.params[0]?.name !== name || call?.type !== 'CallExpression'
                || call.arguments[0] !== callback || call.callee.type !== 'MemberExpression' || call.callee.computed
                || call.callee.property.name !== 'forEach' || call.callee.object.type !== 'Identifier') continue;
            const collection = call.callee.object;
            const persisted = fnNode.body.body.some(statement => {
                const write = statement.type === 'IfStatement' ? statement.consequent : statement;
                return write.type === 'ExpressionStatement' && write.expression.type === 'CallExpression'
                    && write.expression.callee.name === record.persist && write.expression.arguments[0]?.name === collection.name;
            });
            return persisted && fromSource(collection);
        }
        return false;
    };
    const lineageProbes = [
        ['const list = readCleanupJournal();', true],
        ['const list = scanHistory;', false],
        ['let list = readCleanupJournal(); list = scanHistory;', false],
        ['const list = changed;', false]
    ];
    for (const [declaration, expected] of lineageProbes) {
        const probe = acorn.parse('function update(stage) { ' + declaration + ' const changed = list.filter(e => true); changed.forEach(entry => { entry.stage = stage; }); if (changed.length) writeCleanupJournal(changed); }', { ecmaVersion: 2022 });
        const fn = probe.body[0];
        let measured = null;
        const ancestors = [];
        (function visit(node) {
            if (!node || typeof node.type !== 'string') return;
            if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && node.left.object.name === 'entry') {
                measured = localRecordFromCollection(fn, 'entry', ancestors, LOCAL_RECORDS['markCleanupJournalStage:entry']);
            }
            ancestors.push(node);
            for (const value of Object.values(node)) {
                if (Array.isArray(value)) value.forEach(visit);
                else if (value && typeof value.type === 'string') visit(value);
            }
            ancestors.pop();
        })(fn);
        if (measured !== expected) { console.log('   FAIL  probe ប្រភព journal មិនត្រឹមត្រូវ៖ ' + declaration); problems++; }
    }
    const guardedBy = (guard, assign, parents) => {
        if (!assign.right || assign.right.type !== 'Identifier') return false;
        for (let i = parents.length - 1; i >= 0; i--) {
            const p = parents[i];
            if (/Function/.test(p.type)) return false;
            if (p.type !== 'IfStatement') continue;
            const child = i + 1 < parents.length ? parents[i + 1] : assign;
            const test = p.test;
            if (p.consequent === child && test && test.type === 'CallExpression' && test.callee.type === 'Identifier' && test.callee.name === guard
                && test.arguments[0] && test.arguments[0].type === 'Identifier' && test.arguments[0].name === assign.right.name) return true;
        }
        return false;
    };
    // ឈ្មោះដែលប្រកាសពី VIEW_MODEL_SOURCES ក្នុង function នីមួយៗ (រួម closure ខាងក្នុង)
    const viewModelNamesIn = (fnNode) => {
        const names = new Set();
        (function scan(n) {
            if (!n || typeof n !== 'object') return;
            if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && n.init.type === 'CallExpression'
                && n.init.callee.type === 'Identifier' && VIEW_MODEL_SOURCES[n.init.callee.name]) names.add(n.id.name);
            for (const k of Object.keys(n)) {
                const v = n[k];
                if (Array.isArray(v)) v.forEach(scan);
                else if (v && typeof v === 'object' && v.type) scan(v);
            }
        })(fnNode);
        return names;
    };
    let viewModelNames = new Set();
    let fnNode = null;
    const parents = [];
    programs.forEach(ast => (function walk(n) {
        if (!n || typeof n !== 'object') return;
        const outer = viewModelNames;
        const outerFn = fnNode;
        if (n.type === 'FunctionDeclaration') {
            viewModelNames = viewModelNamesIn(n);
            fnNode = n;
        }
        if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' &&
            !n.left.computed && n.left.object.type === 'Identifier' &&
            n.left.property.type === 'Identifier') {
            let obj = n.left.object.name;
            const prop = n.left.property.name;
            let bucket = null;
            if (viewModelNames.has(obj)) {
                viewModelHits.set(obj + '.' + prop, n.loc.start.line);
                obj = null;
            }
            const localKey = fnNode && fnNode.id ? fnNode.id.name + ':' + obj : '';
            const runtime = RUNTIME_MAP_RECORDS[localKey];
            if (runtime && ast.body.includes(fnNode) && mapDeclarations.get(ast).has(runtime.source) && runtimeMapValue(fnNode, obj, parents, runtime.source)) {
                if (/\bfirebaseState\.fb\b|\bfb\.[A-Za-z]+\(/.test(src.slice(fnNode.start, fnNode.end)))
                    localProblems.push(`${localKey}: runtime collection reader ហៅ Firebase`);
                else if (!runtime.fields.includes(prop)) localProblems.push(`${localKey}: runtime field '${prop}' មិនបាន review`);
                else runtimeHits.add(localKey + '.' + prop);
                obj = null;
            }
            const local = obj && Object.prototype.hasOwnProperty.call(LOCAL_RECORDS, localKey) ? LOCAL_RECORDS[localKey] : null;
            if (local && (localRecordIsLiteral(fnNode, obj) || localRecordFromCollection(fnNode, obj, parents, local))) {
                localHits.set(localKey, (localHits.get(localKey) || 0) + 1);
                const where = at('app.js', n.loc.start.line, app);
                const field = Object.prototype.hasOwnProperty.call(local.fields, prop) ? local.fields[prop] : null;
                const body = src.slice(fnNode.start, fnNode.end);
                if (/\bfirebaseState\.fb\b|\bfb\.[A-Za-z]+\(/.test(body)) {
                    localProblems.push(`${where}  ${fnNode.id.name} ហៅ Firebase ➜ '${obj}' មិនមែនកំណត់ត្រាក្នុងឧបករណ៍តែប៉ុណ្ណោះទៀតទេ`);
                } else if (!field) {
                    localProblems.push(`${where}  '${prop}' មិនមានក្នុង schema កំណត់ត្រាក្នុងឧបករណ៍ ${localKey} (${local.store})`);
                } else if (!(field.guard ? guardedBy(field.guard, n, parents)
                    : field.parameter && n.right.type === 'Identifier' && n.right.name === field.parameter && fnNode.params.some(param => param.name === field.parameter))) {
                    localProblems.push(`${where}  '${prop}' គ្មាន ${field.guard}(…) ការពាររូបរាង (${field.shape})`);
                } else {
                    localFieldHits.add(localKey + '.' + prop);
                }
                obj = null;
            }
            if (cacheWrites.has(n.start)) obj = null;
            if (ITEM_VARS.has(obj)) bucket = 'item';
            else if (TRASH_VARS.has(obj)) bucket = 'trash';
            else if (BARCODE_VARS.has(obj)) bucket = 'barcode';
            if (bucket && !found[bucket].has(prop)) found[bucket].set(prop, n.loc.start.line);
        }
        parents.push(n);
        for (const k of Object.keys(n)) {
            const v = n[k];
            if (Array.isArray(v)) v.forEach(walk);
            else if (v && typeof v === 'object' && v.type) walk(v);
        }
        parents.pop();
        viewModelNames = outer;
        fnNode = outerFn;
    })(ast));
    // ⛔ ជាន់អប្បបរមា ៖ ការលើកលែងត្រូវមានអ្នកប្រើពិត (ធាតុងាប់ = សិទ្ធិលើស)
    if (viewModelHits.size === 0) {
        console.log('   FAIL  VIEW_MODEL_SOURCES គ្មានការសរសេរណាត្រូវលើកលែង ➜ ធាតុងាប់');
        problems++;
    } else {
        console.log('   ok    view model មិនមែន payload ៖ ' + [...viewModelHits.keys()].join(' · '));
    }
    for (const [key, record] of Object.entries(LOCAL_RECORDS)) {
        const deadFields = Object.keys(record.fields).filter((f) => !localFieldHits.has(key + '.' + f));
        if (typeof record.reason !== 'string' || !record.reason.trim()) {
            localProblems.push(`LOCAL_RECORDS '${key}' គ្មានហេតុផលសរសេរជាប់`);
        } else if (!localHits.get(key)) {
            localProblems.push(`LOCAL_RECORDS '${key}' គ្មានការសរសេរណា (object literal ក្នុង function នោះ) ➜ ធាតុងាប់`);
        } else if (deadFields.length) {
            localProblems.push(`LOCAL_RECORDS '${key}' field ងាប់ ៖ ${deadFields.join(' · ')}`);
        } else if (!src.includes("'" + record.store + "'")) {
            localProblems.push(`LOCAL_RECORDS '${key}' ឃ្លាំង ${record.store} មិនមានក្នុងកូដ`);
        }
    }
    for (const [key, record] of Object.entries(RUNTIME_MAP_RECORDS)) {
        if (!record.reason || record.fields.some(field => !runtimeHits.has(key + '.' + field))) {
            localProblems.push(`RUNTIME_MAP_RECORDS '${key}' មានធាតុងាប់ ឬខ្វះហេតុផល`);
        }
    }
    localProblems.forEach((line) => { console.log('   FAIL  ' + line); problems++; });
    if (!localProblems.length) {
        console.log('   ok    កំណត់ត្រាក្នុងឧបករណ៍ (មិនមែន payload) ស្រប schema ផ្ទាល់ ៖ ' + Object.keys(LOCAL_RECORDS).map((k) => k + ' ➜ ' + LOCAL_RECORDS[k].store
            + ' (' + Object.keys(LOCAL_RECORDS[k].fields).map((f) => f + ' = ' + LOCAL_RECORDS[k].fields[f].shape).join(' · ') + ')').join(' · '));
    }

    // an item-shaped var travels BOTH ways (live record and trash record), so it is
    // checked against the union; the direction-specific danger is covered below.
    const liveFields = schemaFields(TARGETS['zoew_scan_history_cod_dod/$itemId']);
    const trashOnly = [...schemaFields(TARGETS['zoew_recently_deleted_cod_dod/$itemId'])]
        .filter((f) => !liveFields.has(f));
    const clearBuilderAt = src.indexOf('function buildClearHistoryTrashItem(');
    const clearBuilderEnd = clearBuilderAt === -1 ? -1 : src.indexOf('async function claimHistoryItemForClear(', clearBuilderAt);
    const clearBuilder = clearBuilderAt === -1 ? '' : src.slice(clearBuilderAt, clearBuilderEnd === -1 ? clearBuilderAt + 3000 : clearBuilderEnd);
    const itemFieldsStrippedBeforeTrash = new Set();
    const strippedFieldPattern = /delete\s+trashItem\.([A-Za-z_$][\w$]*)/g;
    let strippedFieldMatch;
    while ((strippedFieldMatch = strippedFieldPattern.exec(clearBuilder))) itemFieldsStrippedBeforeTrash.add(strippedFieldMatch[1]);
    // helper រួម៖ អ្វីដែល stripHistoryOnlyMarkers() លុប ក៏រាប់ថាលុបរួចដែរ
    if (clearBuilder.includes('stripHistoryOnlyMarkers')) {
        const helperAt = src.indexOf('function stripHistoryOnlyMarkers(');
        if (helperAt !== -1) {
            const helper = src.slice(helperAt, helperAt + sliceLimitFor(src, helperAt));
            const helperPattern = /delete\s+item\.([A-Za-z_$][\w$]*)/g;
            let helperMatch;
            while ((helperMatch = helperPattern.exec(helper))) itemFieldsStrippedBeforeTrash.add(helperMatch[1]);
        }
    }

    const CHECKS = [
        ['item', 'zoew_recently_deleted_cod_dod/$itemId'],
        ['trash', 'zoew_recently_deleted_cod_dod/$itemId'],
        ['barcode', 'zoew_scan_history_cod_dod/$itemId/barcodes/$idx']
    ];
    for (const [bucket, target] of CHECKS) {
        const node = TARGETS[target];
        const allowed = schemaFields(node);
        const open = allowsOther(node);
        const unknown = [...found[bucket].entries()].filter(([f]) => !allowed.has(f) &&
            !(bucket === 'item' && target === 'zoew_recently_deleted_cod_dod/$itemId' && itemFieldsStrippedBeforeTrash.has(f)));
        console.log(`\n=== ${app} — ${bucket} ➜ ${target} ${open ? '($other បើក)' : '($other បិទ)'} ===`);
        if (!unknown.length) { console.log('   ok    គ្រប់ field ដែលកូដកំណត់ មានក្នុង schema'); continue; }
        for (const [f, line] of unknown) {
            const fatal = !open;
            console.log(`   ${fatal ? 'FAIL ' : 'note '} ${app}/app.js:${line}  '${f}' មិនមានក្នុង schema`);
            if (fatal) problems++;
        }
    }

    // Direction-specific: writing a trash-only field back into scan_history is rejected
    // by the live schema ($other: false). Every restore path must strip them first.
    console.log(`\n=== ${app} — ផ្លូវស្តារត្រូវលុប field ធុងសំរាម មុនសរសេរទៅ scan_history ===`);
    // `executeRestoreItem` លុប field តាម refreshRestoredItem ➜ ទាមទារការហៅមុនសរសេរ និង `delete` ច្បាស់សម្រាប់ field *នីមួយៗ*
    // (គ្មានការលើកលែង «មិនមាននៅក្នុងតួ» ៖ ការបំបែកធ្វើឲ្យតួលែងនិយាយពី field ដែលភ្លេចលុប)
    const bodyOf = (fn) => { const at = src.indexOf('function ' + fn + '('); return at === -1 ? '' : src.slice(at, at + sliceLimitFor(src, at)); };
    const restoreMain = bodyOf('executeRestoreItem');
    const stripAt = restoreMain.indexOf('refreshRestoredItem(itemToRestore, restoreClock)');
    if (restoreMain && (stripAt === -1 || stripAt > restoreMain.indexOf('applyClaimedRestoreToHistory('))) {
        console.log('   FAIL  executeRestoreItem មិនហៅ refreshRestoredItem មុនសរសេរ scan_history'); problems++;
    }
    for (const fn of ['executeRestoreItem', 'restoreClaimedItemToScanHistory']) {
        const at = src.indexOf('function ' + fn + '(');
        if (at === -1) { console.log(`   note  ${fn} មិនមានក្នុង ${app}`); continue; }
        // ⛔ តួ function ពិត (ផ្គូ brace) មិនមែន ៤០០០ តួអក្សរថេរ ៖ function បន្ទាប់ដែលអាន `deletedAt` ត្រឹមត្រូវ
        //    (ឧ. `cleanupClaimAccountedElsewhere`) ធ្លាប់ធ្លាក់ចូល window ➜ FAIL ក្លែង
        const split = fn === 'executeRestoreItem', body = split ? bodyOf('refreshRestoredItem') : bodyOf(fn);
        for (const f of trashOnly) {
            const stripped = body.includes('delete ' + 'itemToRestore.' + f + ';') ||
                body.includes('delete ' + 'updated.' + f) ||
                !split && !body.includes(f);
            if (stripped) { console.log(`   ok    ${fn} មិនបញ្ជូន '${f}' ទៅ scan_history`); }
            else { console.log(`   FAIL  ${fn} អាចសរសេរ '${f}' ទៅ scan_history (schema បដិសេធ)`); problems++; }
        }
    }

    // ទិសផ្ទុយ៖ វាលដែលជាកម្មសិទ្ធិរបស់ scan_history តែម្យ៉ាង (marker ស្តារ/លុបជាក្រុម)
    // មិនត្រូវធ្លាក់ចូល zoew_recently_deleted_cod_dod ឡើយ — $other: false បដិសេធ
    // ការសរសេរ **ទាំងមូល** ➜ «ដក/លុប» ស្លាប់ជារៀងរហូតលើធាតុនោះ (កំហុសផលិតកម្ម 2.17.3)។
    console.log(`\n=== ${app} — ផ្លូវសរសេរធុងសំរាមត្រូវលុប marker របស់ scan_history ===`);
    const trashSchemaFields = schemaFields(TARGETS['zoew_recently_deleted_cod_dod/$itemId']);
    const HISTORY_ONLY = ['restoreClaimId', 'restoreClaimToken', 'clearClaim']
        .filter((f) => !trashSchemaFields.has(f));
    const TRASH_WRITERS = ['deleteSingleItem', 'removeSingleBarcode', 'claimAndCleanupItem', 'buildClearHistoryTrashItem'];
    if (!HISTORY_ONLY.length) {
        console.log('   note  schema ធុងសំរាមទទួល marker ទាំងនោះ ➜ គ្មានអ្វីត្រូវពិនិត្យ');
    } else {
        for (const fn of TRASH_WRITERS) {
            const at = src.indexOf('function ' + fn + '(');
            if (at === -1) { console.log(`   note  ${fn} មិនមានក្នុង ${app}`); continue; }
            // ជួរធុងសំរាមនៃការដក និងការលុប សាងក្នុង removalTrashOf · deletedTrashOf ➜ ត្រូវសរសេរជួរដែលវាសាង មិនមែនជួរផ្សេង
            // · ការសម្អាត ៖ cleanupMoveOf ។ ជួរដែលចូលព្រមគ្នាជាមួយការចេញពីបញ្ជី (`txPartner` · A1072) ត្រូវមកពីអ្នកសាងដដែល
            const split = fn === 'removeSingleBarcode', deletion = fn === 'deleteSingleItem', cleanup = fn === 'claimAndCleanupItem';
            const body = bodyOf(split ? 'removalTrashOf' : deletion ? 'deletedTrashOf' : cleanup ? 'cleanupMoveOf' : fn);
            const used = deletion ? bodyOf(fn).includes('finishDeletion(deletion, ')
                && /const removed = landed && deletion\.landedTrash \|\| deletedTrashOf\(deletion\);[\s\S]*await saveDeletedTrash\(deletion, removed, /.test(bodyOf('finishDeletion'))
                && bodyOf('deletionUpdaterOf').includes('(deletion.landedTrash = deletion.claimedWhole ? deletedTrashOf(deletion) : null)')
                : cleanup ? bodyOf(fn).includes('await finishCleanup(run, result)') && bodyOf('finishCleanup').includes('= landed && run.landed || cleanupMoveOf(run);')
                    && bodyOf('prepareCleanupMove').includes('(run.landed = takenOf(run) ? cleanupMoveOf(run) : null) && run.landed.trashItem')
                : !split || bodyOf(fn).includes('finishRemoval(removal, ')
                && /const itemToTrash = landed && removal\.removalTrash \|\| removalTrashOf\(removal\);[\s\S]*saveRemovalTrash\(removal, itemToTrash, /.test(bodyOf('finishRemoval'))
                && bodyOf('removalUpdaterOf').includes('(removal.removalTrash = removal.claimedBarcode ? removalTrashOf(removal) : null)');
            const strips = used && (split ? /const itemToTrash = stripHistoryOnlyMarkers\([\s\S]*return itemToTrash;/.test(body)
                : deletion ? /const removed = stripHistoryOnlyMarkers\([\s\S]*return removed;/.test(body) : body.includes('stripHistoryOnlyMarkers')) ||
                HISTORY_ONLY.every((f) => new RegExp('delete\\s+\\w+\\.' + f).test(body));
            if (strips) console.log(`   ok    ${fn} លុប marker មុនសរសេរចូលធុងសំរាម`);
            else { console.log(`   FAIL  ${fn} អាចសរសេរ ${HISTORY_ONLY.join('/')} ចូលធុងសំរាម (rules បដិសេធទាំងមូល)`); problems++; }
        }
    }
}

// ── ផ្លូវ DB ដែលសរសេរក្នុងកូដ ត្រូវមាន rule ────────────────────────────────
// ច្បាប់ ១០ (`CLAUDE.md`) ៖ path ថ្មីត្រូវមាន rule ក្នុង commit ដដែល។ SDK ក្លែងរបស់តេស្តទទួលគ្រប់ path និងគ្រប់ field ➜ ការខ្វះ rule
// លេចតែលើ Firebase ពិត (`permission_denied`)។ នៅទីនេះអាន `ref(db, PATH)` · `updates[PATH] = …` · object literal ដែលសរសេរទៅវា
// ហើយដើរតាម rules ពិតរបស់ App នីមួយៗ។ ផ្នែកដែលគណនាពេលរត់ (`${id}`) = `*` ៖ ត្រូវនឹងកូនណាមួយ។
const DYNAMIC = '\u0001';
function pathSegments(node, consts) {
    const textOf = (n) => {
        if (!n) return null;
        if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
        if (n.type === 'Identifier' && consts.has(n.name)) return consts.get(n.name);
        if (n.type === 'TemplateLiteral') return n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? textOf(n.expressions[i]) ?? DYNAMIC : '')).join('');
        if (n.type === 'BinaryExpression' && n.operator === '+') return (textOf(n.left) ?? DYNAMIC) + (textOf(n.right) ?? DYNAMIC);
        return null;
    };
    const text = textOf(node);
    if (text === null) return null;
    const segments = text.split('/').filter(Boolean).map((part) => (part.includes(DYNAMIC) ? DYNAMIC : part));
    return segments.length && segments[0] !== DYNAMIC ? segments : null;
}
function rulesRefusal(tree, segments) {
    if (segments[0] === '.info') return '';
    const grants = (node) => ['.read', '.write'].some((rule) => node[rule] !== undefined && node[rule] !== false && node[rule] !== 'false');
    let node = tree, granted = grants(tree);
    for (let i = 0; i < segments.length; i++) {
        const named = segments[i] !== DYNAMIC && !segments[i].startsWith('.') && Object.hasOwn(node, segments[i]) ? node[segments[i]] : null;
        const children = Object.keys(node).filter((key) => !key.startsWith('.'));
        const wild = children.find((key) => key.startsWith('$'));
        if (!named && segments[i] === DYNAMIC && children.some((key) => !key.startsWith('$'))) return granted ? '' : 'គ្មាន .read/.write';
        const next = named || (wild ? node[wild] : null);
        const shown = segments.slice(0, i + 1).map((part) => (part === DYNAMIC ? '*' : part)).join('/');
        if (!next) return granted && children.length === 0 ? '' : 'rules មិនស្គាល់ ' + shown;
        if (!named && wild === '$other' && (next['.validate'] === false || next['.validate'] === 'false')) return '$other បិទ ៖ rules បដិសេធ ' + shown;
        node = next;
        granted = granted || grants(node);
    }
    return granted ? '' : 'គ្មាន .read/.write នៅ ' + segments.map((part) => (part === DYNAMIC ? '*' : part)).join('/');
}
function databaseUses(programs, src) {
    const consts = new Map(), refs = new Map(), uses = [];
    const isRef = (n) => !!n && n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed
        && n.callee.property.name === 'ref' && n.arguments.length >= 2;
    const each = (n, fn, owner = '') => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach((child) => each(child, fn, owner)); return; }
        if (typeof n.type !== 'string') return;
        const name = n.type === 'FunctionDeclaration' && n.id ? n.id.name : owner;
        fn(n, name);
        for (const key of Object.keys(n)) if (!['type', 'start', 'end', 'loc'].includes(key)) each(n[key], fn, name);
    };
    each(programs, (n) => {
        if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init && n.init.type === 'Literal' && typeof n.init.value === 'string'
            && /^[A-Z][A-Z0-9_]+$/.test(n.id.name)) consts.set(n.id.name, n.init.value);
    });
    const define = (name, value) => { if (isRef(value)) refs.set(name, refs.has(name) ? null : pathSegments(value.arguments[1], consts)); };
    each(programs, (n, owner) => {
        if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier') define(n.left.name.startsWith('dbRef') ? n.left.name : owner + ':' + n.left.name, n.right);
        if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier') define(owner + ':' + n.id.name, n.init);
    });
    const returned = (updater) => {
        if (!updater || !/Function/.test(updater.type)) return [];
        if (updater.body.type !== 'BlockStatement') return [updater.body];
        const out = [];
        (function scan(n) {
            if (!n || typeof n !== 'object') return;
            if (Array.isArray(n)) { n.forEach(scan); return; }
            if (typeof n.type !== 'string' || /Function/.test(n.type)) return;
            if (n.type === 'ReturnStatement' && n.argument) out.push(n.argument);
            for (const key of Object.keys(n)) if (!['type', 'start', 'end', 'loc'].includes(key)) scan(n[key]);
        })(updater.body.body);
        return out;
    };
    const fields = (segments, value, line, owner) => {
        if (!value || value.type !== 'ObjectExpression') return;
        for (const prop of value.properties) {
            if (prop.type !== 'Property') continue;
            const key = prop.computed ? pathSegments(prop.key, consts) || [DYNAMIC] : String(prop.key.name ?? prop.key.value).split('/').filter(Boolean);
            const at = segments.concat(key);
            if (at[0] === DYNAMIC) continue;
            uses.push({ kind: 'field', segments: at, line: prop.loc ? prop.loc.start.line : line, owner });
            fields(at, prop.value, line, owner);
        }
    };
    let unresolved = 0;
    each(programs, (n, owner) => {
        const line = n.loc ? n.loc.start.line : 0;
        if (isRef(n)) {
            const segments = pathSegments(n.arguments[1], consts);
            if (segments) uses.push({ kind: 'path', segments, line, owner }); else unresolved++;
        } else if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && n.left.computed && n.left.object.type === 'Identifier'
            && /^(?:updates?|patch)$/i.test(n.left.object.name)) {
            const segments = pathSegments(n.left.property, consts);
            if (segments) { uses.push({ kind: 'path', segments, line, owner }); fields(segments, n.right, line, owner); } else unresolved++;
        } else if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed
            && ['set', 'update', 'runTransaction'].includes(n.callee.property.name) && n.arguments.length >= 2) {
            const target = n.arguments[0];
            const root = target.type === 'CallExpression' && target.callee.type === 'MemberExpression' && target.callee.property.name === 'ref' && target.arguments.length === 1;
            const segments = root ? [] : isRef(target) ? pathSegments(target.arguments[1], consts)
                : target.type === 'Identifier' ? refs.get(target.name) || refs.get(owner + ':' + target.name) : null;
            if (!segments) return;
            (n.callee.property.name === 'runTransaction' ? returned(n.arguments[1]) : [n.arguments[1]]).forEach((value) => fields(segments, value, line, owner));
        }
    });
    return { uses, unresolved };
}

{
    const probeRules = { zoew_known: { '.read': 'auth != null', $id: { '.write': 'auth != null', a: {}, nested: { b: {}, $other: { '.validate': false } }, $other: { '.validate': false } } } };
    const probe = (text) => databaseUses([acorn.parse(text, { ecmaVersion: 2022, locations: true })], text).uses.map((use) => rulesRefusal(probeRules, use.segments)).filter(Boolean).length;
    for (const [text, count] of [
        ["fb.update(fb.ref(db, 'zoew_known/' + id), { a: 1, nested: { b: 2 } });", 0],
        ["fb.get(fb.ref(db, `zoew_known/${id}/${field}`)); fb.ref(db, '.info/connected');", 0],
        ["fb.set(fb.ref(db, 'zoew_new_root/' + id), true);", 1],
        ["fb.update(fb.ref(db, `zoew_known/${id}`), { zzField: 1 });", 1],
        ["const ROOT = 'zoew_known'; updates[ROOT + '/' + id + '/nested/zz'] = 1;", 1],
        ["dbRefKnown = fb.ref(db, 'zoew_known'); function f() { fb.update(dbRefKnown, { [id]: { a: 1, zz: 2 } }); }", 1],
        ["fb.runTransaction(fb.ref(db, `zoew_known/${id}`), (current) => { if (!current) return; return { ...current, zz: 1 }; });", 1]
    ]) {
        const found = probe(text);
        if (found === count) console.log('   ok    reverse probe ផ្លូវ DB ៖ ' + text.slice(0, 90) + ' ➜ ' + count);
        else { problems++; console.log('   FAIL  reverse probe ផ្លូវ DB ៖ រំពឹង ' + count + ' ឃើញ ' + found + ' ៖ ' + text); }
    }
    for (const [app, rulesFile, minPaths, minFields] of [['ZoeW', 'firebase-database.rules.json', 80, 4], ['ZoeKeyGen', 'ZoeKeyGen/firebase-database.rules.json', 10, 4]]) {
        const file = path.join(ROOT, app, 'app.js');
        const src = fs.readFileSync(file, 'utf8');
        const tree = JSON.parse(fs.readFileSync(path.join(ROOT, rulesFile), 'utf8')).rules;
        const { uses, unresolved } = databaseUses(modulePrograms(src, file, { ecmaVersion: 2022, locations: true }), src);
        console.log(`\n=== ${app} — ផ្លូវ DB ក្នុងកូដ ➜ ${rulesFile} ===`);
        const paths = uses.filter((use) => use.kind === 'path').length, fieldCount = uses.length - paths;
        const refused = uses.map((use) => ({ ...use, why: rulesRefusal(tree, use.segments) })).filter((use) => use.why);
        if (paths < minPaths || fieldCount < minFields) { problems++; console.log(`   FAIL  ជាន់អប្បបរមា ៖ ផ្លូវ >= ${minPaths} · field >= ${minFields} តែឃើញ ${paths} · ${fieldCount}`); }
        else console.log(`   ok    ជាន់អប្បបរមា ៖ ផ្លូវ ${paths} · field ${fieldCount} (ផ្លូវគណនាពេលរត់ ${unresolved} មិនអាចអានពីកូដ)`);
        if (!refused.length) console.log('   ok    គ្រប់ផ្លូវ និង field ដែលកូដសរសេរត្រង់ៗ មាន rule');
        for (const use of refused) { problems++; console.log(`   FAIL  ${at('app.js', use.line, app)}  ${use.owner || '(កម្រិត module)'} ៖ ${use.why}`); }
    }
}

console.log('\n' + (problems ? 'FAIL ' + problems : 'PASS') + ' — payload ↔ rules schema');
process.exit(problems ? 1 : 0);
