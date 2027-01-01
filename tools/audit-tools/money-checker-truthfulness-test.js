// វាស់អ្នកវាស់៖ អថេរលុយ និងទ្វារស្ងប់ពិត តាម VM ដោយគ្មាន browser/DB។
// មិនមែនជាភស្តុតាងទំហំផ្ទុក ឬ throughput របស់ backend ទេ។
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const acorn = require('acorn');
const ROOT = path.resolve(process.env.MONEYTRUTH_APP_DIR || path.join(__dirname, '../..'));
const coreRequire = createRequire(path.join(ROOT, 'tools/audit-tools/money-multidevice-core.js'));
let pass = 0, fail = 0;
function check(label, condition, detail) {
    if (condition) { pass++; console.log('  ok    ' + label); }
    else { fail++; console.log('  FAIL  ' + label + (detail ? '\n        ' + detail : '')); }
}
function scenario(label, fn) {
    try { fn(); } catch (e) { check(label, false, e.message); }
}
function nodes(source) {
    const out = [];
    (function visit(n) {
        if (!n || typeof n !== 'object') return;
        if (n.type) out.push(n);
        Object.values(n).forEach((v) => Array.isArray(v) ? v.forEach(visit) : visit(v));
    })(acorn.parse(source, { ecmaVersion: 2022 }));
    return out;
}
// ទទួលតែ call sites ដែលជាទ្វាររបស់ scope ពិត; មិនអនុញ្ញាត helper/shadow binding ផ្សេង។
function settlementProof(source, historicalRequired) {
    const all = nodes(source);
    const call = (n, name, args) => n && n.type === 'CallExpression' && n.callee.type === 'Identifier'
        && n.callee.name === name && n.arguments.length === args.length
        && n.arguments.every((a, i) => a.type === 'Identifier' && a.name === args[i]);
    const inside = (n, scope) => n.start > scope.start && n.end < scope.end;
    const ownedBy = (n, scope) => inside(n, scope) && !all.some(parent => parent !== scope
        && ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(parent.type)
        && inside(parent, scope) && inside(n, parent));
    const directLoopGate = (gate, scope) => scope.body.body.some(loop => loop.type === 'ForStatement'
        && loop.test === null && loop.body.type === 'BlockStatement' && loop.body.body.includes(gate));
    const mains = all.filter(n => n.type === 'VariableDeclarator' && n.id.name === 'settle'
        && n.init && n.init.type === 'ArrowFunctionExpression' && n.init.async);
    const histories = all.filter(n => n.type === 'FunctionDeclaration' && n.id.name === 'waitForHistoricalSettlement' && n.async);
    if (mains.length !== 1 || histories.length !== (historicalRequired ? 1 : 0)) return null;
    const main = mains[0].init;
    const mainGates = all.filter(n => n.type === 'IfStatement' && inside(n, main)
        && n.consequent.type === 'ReturnStatement' && n.consequent.argument
        && n.consequent.argument.type === 'Literal' && n.consequent.argument.value === null);
    if (mainGates.length !== 1 || !directLoopGate(mainGates[0], main) || !call(mainGates[0].test, 'devicesSettled', ['states', 'done'])) return null;
    const mainReturns = all.filter(n => n.type === 'ReturnStatement' && ownedBy(n, main));
    if (mainReturns.length !== 2 || mainReturns.filter(n => n.argument?.type === 'Identifier' && n.argument.name === 'states').length !== 1) return null;
    const owned = [{ scope: main, gate: mainGates[0].test }];
    if (historicalRequired) {
        const scope = histories[0];
        const returns = all.filter(n => n.type === 'ReturnStatement' && inside(n, scope));
        const gates = all.filter(n => n.type === 'IfStatement' && inside(n, scope)
            && n.consequent === returns[0]);
        const test = gates[0] && gates[0].test;
        if (returns.length !== 1 || returns[0].argument?.type !== 'Identifier' || returns[0].argument.name !== 'dump'
            || gates.length !== 1 || !directLoopGate(gates[0], scope) || test.type !== 'LogicalExpression' || test.operator !== '&&'
            || !call(test.left, 'devicesSettled', ['states', 'done']) || !call(test.right, 'accepts', ['dump'])) return null;
        owned.push({ scope, gate: test.left });
    }
    const imports = all.filter(n => n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern')
        .flatMap(n => n.id.properties).filter(p => p.type === 'Property' && p.key.name === 'devicesSettled' && p.value.name === 'devicesSettled');
    if (imports.length !== 1) return null;
    const allowed = new Set([imports[0].key.start, imports[0].value.start, ...owned.map(o => o.gate.callee.start)]);
    const refs = new Set(all.filter(n => n.type === 'Identifier' && n.name === 'devicesSettled').map(n => n.start));
    if (refs.size !== allowed.size || [...refs].some(at => !allowed.has(at))) return null;
    // ការអាន ACK ត្រូវមាន catch fail-closed មួយ ក្នុង scope នីមួយៗ មិនមែនរាប់សរុបប៉ុណ្ណោះ។
    const fallbacks = all.filter(n => n.type === 'CallExpression' && n.callee.type === 'MemberExpression'
        && n.callee.property.name === 'catch' && n.callee.object.type === 'CallExpression'
        && n.callee.object.callee.type === 'MemberExpression' && n.callee.object.callee.property.name === 'evaluate'
        && source.slice(n.callee.object.start, n.callee.object.end).includes('window.__settled()'));
    if (fallbacks.length !== owned.length) return null;
    for (const owner of owned) {
        const local = fallbacks.filter(n => ownedBy(n, owner.scope));
        if (local.length !== 1 || local[0].arguments.length !== 1
            || vm.runInNewContext('(' + source.slice(local[0].arguments[0].start, local[0].arguments[0].end) + ')()') !== false) return null;
    }
    return { gate: owned[0].gate, historical: histories[0], owned };
}
const day = '2026-10-01', month = '2026-10';
function fixture() {
    return {
        zoew_scan_history_cod_dod: { item: { id: 'item', phone: '012345678', scanDate: day,
            barcodes: [{ code: 'ONE', cod: 12.25, dod: 1.5, isClosed: true, closedAt: Date.parse('2026-10-01T09:00:00+07:00') }, { code: 'TWO', cod: 3, dod: 0, isClosed: false }] } },
        zoew_daily_revenue_cod_dod: { [day]: { codDollar: 15.25, dodDollar: 1.5, totalCount: 2 } },
        zoew_monthly_revenue_cod_dod: { [month]: { codDollar: 15.25, dodDollar: 1.5, totalCount: 2 } },
        zoew_daily_pickup_cod_dod: { [day]: { packagesPickedUp: 1, pickedUpPhones: { '012345678': 1 }, pickedUpBarcodes: { ONE: '012345678' } } },
        zoew_barcode_registry: { ONE: true, TWO: true },
        zoew_daily_collected_cod_dod: { [day]: { ONE: { c: 12.25, d: 1.5 } } }
    };
}
scenario('អថេរលុយរួមពិត', () => {
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tools/audit-tools/money-multidevice-core.js'), 'utf8'), { module, require: coreRequire });
    const { invariant, invariantBroken } = module.exports;
    const verdict = (dump, known = ['ONE', 'TWO']) => invariantBroken(invariant(dump, day, month, known, undefined, Date.parse('2026-10-01T12:00:00+07:00')));
    check('ទិន្នន័យត្រឹមត្រូវមិនក្រហម', verdict(fixture()) === null);
    const poisons = [
        ['collected root បាត់ទាំងមូល', d => { delete d.zoew_daily_collected_cod_dod; }],
        ['collected កូនសោដំបូងបាត់', d => { delete d.zoew_daily_collected_cod_dod[day].ONE; }],
        ['collected COD/DOD ប្រែទិស សរុបដដែល', d => { d.zoew_daily_collected_cod_dod[day].ONE = { c: 11.25, d: 2.5 }; }],
        ['collected ថ្ងៃស្ទួន', d => { d.zoew_daily_collected_cod_dod['2026-09-30'] = { ONE: { c: 12.25, d: 1.5 } }; }],
        ['collected ខុសថ្ងៃបិទ', d => { d.zoew_daily_collected_cod_dod['2026-09-30'] = d.zoew_daily_collected_cod_dod[day]; delete d.zoew_daily_collected_cod_dod[day]; }],
        ['ledger ថ្ងៃបូកស្ទួន', (d) => { d.zoew_daily_revenue_cod_dod[day].codDollar += 12.25; }],
        ['ledger ខែបូកស្ទួន', (d) => { d.zoew_monthly_revenue_cod_dod[month].dodDollar += 1.5; }],
        ['ចំនួនយកស្ទួន', (d) => { d.zoew_daily_pickup_cod_dod[day].packagesPickedUp++; }],
        ['pickup អត្តសញ្ញាណខុស តែចំនួនដដែល', (d) => { d.zoew_daily_pickup_cod_dod[day].pickedUpBarcodes = { TWO: '012345678' }; }],
        ['pickup ម្ចាស់ខុស', (d) => { d.zoew_daily_pickup_cod_dod[day].pickedUpBarcodes.ONE = '099'; }],
        ['pickup លេខទូរស័ព្ទខុស តែផលបូកដដែល', (d) => { d.zoew_daily_pickup_cod_dod[day].pickedUpPhones = { '099': 1 }; }],
        ['barcode ស្ទួនក្នុងធុងសំរាម', (d) => { d.zoew_recently_deleted_cod_dod = { duplicate: d.zoew_scan_history_cod_dod.item }; }],
        ['registry កំព្រា', (d) => { d.zoew_barcode_registry.GHOST = true; }],
        ['registry ខ្វះ', (d) => { delete d.zoew_barcode_registry.ONE; }],
        ['ដកលុយគ្មាន ledger', (d) => { d.zoew_scan_history_cod_dod.item.barcodes[0].isDeducted = true; }]
    ];
    for (const [label, poison] of poisons) {
        const dump = fixture(); poison(dump);
        check(label, !!verdict(dump));
    }
    check('barcode ដែលធ្លាប់មានត្រូវរកឃើញថាបាត់', !!verdict(fixture(), ['ONE', 'TWO', 'LOST']));
});
scenario('journal observation follows current v2 entries and preserves legacy HOLD', () => {
    const entries = new Map();
    const localStorage = {
        get length() { return entries.size; },
        key: (i) => [...entries.keys()][i] ?? null,
        getItem: (key) => entries.get(key) ?? null,
        setItem: (key, value) => { entries.set(key, String(value)); },
        removeItem: (key) => { entries.delete(key); }
    };
    const cleanupPrefix = 'zoew_cleanup_journal_v2:', pickupPrefix = 'zoew_pickup_journal_v2:';
    const read = (prefix) => [...entries].filter(([key]) => key.startsWith(prefix)).map(([, value]) => JSON.parse(value));
    const window = {
        CLEANUP_JOURNAL_KEY: cleanupPrefix, CLEANUP_LEGACY_JOURNAL_KEY: 'zoew_cleanup_journal_v1',
        PICKUP_JOURNAL_V2_PREFIX: pickupPrefix, PICKUP_JOURNAL_KEY: 'zoew_pickup_journal_v1',
        readCleanupJournal: () => read(cleanupPrefix), readPickupJournal: () => read(pickupPrefix),
        connectionFlowSnapshot: () => ({ phase: 'ready' }), scanHistory: [], deletedItems: []
    };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tools/audit-tools/money-multidevice-core.js'), 'utf8'),
        { module, require: coreRequire, window, localStorage, document: { getElementById: () => null } });
    module.exports.PAGE_OPS();
    check('empty current and legacy journals are settled', window.__state().cleanupJournal === 0 && window.__state().pickupJournal === 0);
    // RPC សម្អាត «យករួច» ជាក្រុម (Supabase) គ្មាន journal ទេ ៖ ទ្វារស្ងប់ត្រូវឃើញវាកំពុងហោះ · បាត់ object ➜ -1 (មិនស្ងប់ មិនទាយ)។
    check('pickup batch object absent is not settled', window.__state().pickupBatch === -1);
    window.pickupCleanupBatch = { inFlight: true };
    check('pickup batch in flight is not settled', window.__state().pickupBatch === 1);
    window.pickupCleanupBatch = { inFlight: false };
    check('idle pickup batch is settled', window.__state().pickupBatch === 0);
    localStorage.setItem(cleanupPrefix + 'current', JSON.stringify({ id: 'current', stage: 'collected' }));
    localStorage.setItem(pickupPrefix + 'intent', JSON.stringify({ id: 'intent', protocol: 2, stage: 'started' }));
    localStorage.setItem(window.CLEANUP_LEGACY_JOURNAL_KEY, '[]');
    localStorage.setItem(window.PICKUP_JOURNAL_KEY, '[]');
    check('empty cleanup v1 cannot hide current cleanup v2', window.__state().cleanupJournal === 1);
    check('empty pickup v1 cannot hide current pickup v2', window.__state().pickupJournal === 1);
    localStorage.setItem(window.CLEANUP_LEGACY_JOURNAL_KEY, JSON.stringify([{ id: 'old-cleanup' }]));
    localStorage.setItem(window.PICKUP_JOURNAL_KEY, JSON.stringify([{ id: 'old-pickup' }]));
    check('legacy cleanup HOLD remains pending beside v2', window.__state().cleanupJournal === 2);
    check('legacy pickup HOLD remains pending beside v2', window.__state().pickupJournal === 2);
    entries.delete(window.CLEANUP_LEGACY_JOURNAL_KEY); entries.delete(window.PICKUP_JOURNAL_KEY);
    const oldReader = window.readCleanupJournal;
    window.readCleanupJournal = () => [];
    check('reader silently omitting stored current cleanup fails closed', window.__state().cleanupJournal === -1);
    window.readCleanupJournal = oldReader;
    localStorage.setItem(pickupPrefix + 'intent', '{broken');
    check('malformed current pickup fails closed', window.__state().pickupJournal === -1);
    localStorage.setItem(pickupPrefix + 'intent', JSON.stringify({ id: 'intent' }));
    localStorage.setItem(window.CLEANUP_LEGACY_JOURNAL_KEY, 'null');
    check('malformed legacy cleanup cannot look empty', window.__state().cleanupJournal === -1);
    entries.clear();
    delete window.CLEANUP_JOURNAL_KEY;
    check('missing current cleanup key export fails closed', window.__state().cleanupJournal === -1);
    window.CLEANUP_JOURNAL_KEY = cleanupPrefix;
    delete window.readPickupJournal;
    check('missing current pickup reader fails closed', window.__state().pickupJournal === -1);
});
for (const file of [path.join('emu', 'money-multidevice-emu-test.js'), 'supabase-money-multishop-test.js']) {
    scenario(file + ' ទ្វារស្ងប់', () => {
        const source = fs.readFileSync(path.join(ROOT, 'tools/audit-tools', file), 'utf8');
        const all = nodes(source);
        const imports = all.filter((n) => n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern'
            && n.id.properties.some((p) => p.type === 'Property' && p.key.name === 'devicesSettled' && p.value.name === 'devicesSettled'));
        const imported = imports[0] && imports[0].init;
        const corePath = path.join(ROOT, 'tools/audit-tools/money-multidevice-core.js');
        const realImport = imports.length === 1 && imported && imported.type === 'CallExpression'
            && imported.callee.name === 'require' && imported.arguments.length === 1
            && typeof imported.arguments[0].value === 'string'
            && path.resolve(ROOT, 'tools/audit-tools', path.dirname(file), imported.arguments[0].value) === corePath;
        check(file + ' ទ្វារស្ងប់នាំចូល helper រួមពិត', realImport);
        const historicalRequired = file.startsWith('emu');
        const proof = settlementProof(source, historicalRequired);
        const realGate = !!proof;
        const gate = proof && proof.gate;
        check(file + ' ទ្វារស្ងប់មានម្ចាស់ scope ពិត និងគ្មាន helper ជំនួស', realGate);
        // មិនប្រើ `false` ជំនួស helper ដែលបាត់៖ វាធ្វើឱ្យ negative controls បៃតងដោយគ្មានការវាស់។
        if (!realImport || !realGate) return;
        const core = { exports: {} };
        vm.runInNewContext(fs.readFileSync(corePath, 'utf8'), { module: core, require: coreRequire });
        const devicesSettled = core.exports.devicesSettled;
        check(file + ' helper ទ្វារស្ងប់រួមមាន implementation ពិត', typeof devicesSettled === 'function');
        if (typeof devicesSettled !== 'function') return;
        const good = { pending: 0, rows: 0, phase: 'ready', cleanupJournal: 0, pickupJournal: 0, blocked: 0, trashClaims: 0, pickupBatch: 0 };
        const settled = (states, done) => vm.runInNewContext(source.slice(gate.start, gate.end), { states, done, devicesSettled });
        check(file + ' គ្មានឧបករណ៍ មិនមែនស្ងប់', !settled([], []));
        for (const count of [2, 3]) {
            const states = Array.from({ length: count }, () => ({ ...good }));
            const done = states.map(() => true);
            check(file + ' ឧបករណ៍ ' + count + ' ស្ងប់ពិត', settled(states, done));
            for (const key of ['pending', 'rows', 'cleanupJournal', 'pickupJournal', 'blocked', 'trashClaims', 'pickupBatch']) {
                for (const value of [1, -1, undefined]) {
                    states[count - 1][key] = value;
                    check(file + ' ឧបករណ៍ចុងក្រោយ ' + key + '=' + String(value) + ' មិនត្រូវស្ងប់', !settled(states, done));
                }
                states[count - 1][key] = 0;
            }
            done[count - 1] = false;
            check(file + ' operation មិនទាន់ចប់', !settled(states, done));
            done[count - 1] = 1;
            check(file + ' operation គ្មាន ACK true ពិត', !settled(states, done));
            done[count - 1] = true;
            check(file + ' ចំនួន ACK ខ្វះមិនមែនស្ងប់', !settled(states, done.slice(1)));
            check(file + ' ចំនួន ACK លើសមិនមែនស្ងប់', !settled(states, done.concat(true)));
            states[count - 1].phase = 'recovering';
            check(file + ' recovering មិនមែន ready', !settled(states, done));
        }
        const raceGates = all.filter((n) => n.type === 'IfStatement' &&
            /injections\.returnRace\+\+/.test(source.slice(n.consequent.start, n.consequent.end)))
            .filter((n, _, candidates) => !candidates.some((child) => child !== n && child.start > n.start && child.end < n.end));
        check(file + ' រកឃើញច្រករាប់ return race មួយ', raceGates.length === 1);
        const race = raceGates[0] ? source.slice(raceGates[0].start, raceGates[0].end) : '';
        for (const outcomes of [[null, null, null], ['zreturn', null, null], ['zreturn', 'zreturn', 'zreturn']]) {
            const shop = { trail: [], coverage: { returnRace: 0 } };
            const plan = outcomes.map(() => ({ wanted: 'zreturn', shop }));
            const injections = { returnRace: 0 };
            vm.runInNewContext(race, { target: { code: 'ONE' }, trail: [], shop, plan, plans: plan, started: outcomes, injections,
                runCoverage: { returnRace: 0 } });
            check(file + ' return race រាប់តែឧបករណ៍ទាំងអស់ចាប់ផ្តើម ' + JSON.stringify(outcomes),
                injections.returnRace === (outcomes.every((outcome) => outcome === 'zreturn') ? 1 : 0));
        }
        const sweepGates = all.filter((n) => n.type === 'IfStatement' &&
            /injections\.sweepRace\+\+/.test(source.slice(n.consequent.start, n.consequent.end)))
            .filter((n, _, candidates) => !candidates.some((child) => child !== n && child.start > n.start && child.end < n.end));
        check(file + ' រកឃើញច្រករាប់ sweep race មួយ', sweepGates.length === 1);
        const sweep = sweepGates[0] ? source.slice(sweepGates[0].test.start, sweepGates[0].test.end) : 'false';
        for (const outcomes of [[null, null, null], ['sweep', null, null], ['sweep', 'sweep', 'sweep']]) {
            const shop = {};
            const plan = outcomes.map(() => ({ wanted: 'sweep', shop }));
            check(file + ' sweep race មិនរាប់តែផែនការ ' + JSON.stringify(outcomes),
                !!vm.runInNewContext(sweep, { item: {}, ids: ['item'], shop, plan, plans: plan, started: outcomes }) ===
                outcomes.every((outcome) => outcome === 'sweep'));
        }
        if (file.startsWith('supabase')) {
            const modeNode = all.find((n) => n.type === 'VariableDeclarator' && n.id.name === 'mode');
            check('Supabase រកឃើញការកំណត់ mode', !!modeNode);
            for (const count of [2, 3]) {
                const modes = Array.from({ length: count }, (_, deviceIndex) => modeNode ? vm.runInNewContext(
                    source.slice(modeNode.init.start, modeNode.init.end), { i: 1, deviceIndex, randomMode: 'online', r: () => 0 }) : null);
                check('Supabase ជុំកំណត់មាន offline ទាំងពីរ សម្រាប់ឧបករណ៍ ' + count,
                    modes.includes('offline-online') && modes.includes('offline-reload'));
            }
            const returnFloors = all.filter((n) => n.type === 'CallExpression' && n.callee.name === 'check' && n.arguments[0] &&
                source.slice(n.arguments[0].start, n.arguments[0].end).includes('returnRace'));
            check('Supabase រកឃើញជាន់ return មួយ', returnFloors.length === 1);
            const returnFloor = returnFloors[0] ? source.slice(returnFloors[0].arguments[0].start, returnFloors[0].arguments[0].end) : 'false';
            for (const missing of [false, true]) {
                const shops = [{ coverage: { returnRace: 2 } }, { coverage: { returnRace: missing ? 0 : 1 } }];
                check('Supabase return race ត្រូវដល់គ្រប់ហាង missing=' + missing,
                    vm.runInNewContext(returnFloor, { shops, SHOPS: 2, injections: { returnRace: 2 } }) === !missing);
            }
            const floors = all.filter((n) => n.type === 'CallExpression' && n.callee.name === 'check' && n.arguments[0] &&
                source.slice(n.arguments[0].start, n.arguments[0].end).includes('offlineOnline'));
            check('Supabase រកឃើញជាន់ offline មួយ', floors.length === 1);
            const floor = floors[0] ? source.slice(floors[0].arguments[0].start, floors[0].arguments[0].end) : 'false';
            for (const missing of [false, true]) {
                const shops = [{ coverage: { offlineOnline: 2, offlineReload: 2 } },
                    { coverage: { offlineOnline: missing ? 0 : 1, offlineReload: missing ? 0 : 1 } }];
                check('Supabase offline ត្រូវដល់គ្រប់ហាង missing=' + missing,
                    vm.runInNewContext(floor, { shops, injections: { offlineOnline: 2, offlineReload: 2 } }) === !missing);
            }
        }
        check(file + ' ការអាន operation បរាជ័យត្រូវ fail closed តាម scope នីមួយៗ',
            proof.owned.length === (historicalRequired ? 2 : 1));
        if (historicalRequired) {
            const mutations = [
                ['dead nested historical gate', source.replace('if (devicesSettled(states, done) && accepts(dump)) return dump;', 'function unusedHistoricalGuard() { if (devicesSettled(states, done) && accepts(dump)) return dump; }')],
                ['dead conditional historical gate', source.replace('if (devicesSettled(states, done) && accepts(dump)) return dump;', 'if (false) { if (devicesSettled(states, done) && accepts(dump)) return dump; }')],
                ['main extra success return', source.replace('const settle = async () => {', 'const settle = async () => { return null;')],
                ['callback shadow helper', source.replace('const started = now();', 'const unused = (devicesSettled) => devicesSettled([], []); const started = now();')],
                ['dead nested main gate', source.replace('if (devicesSettled(states, done)) return null;', 'function unusedSettlementGuard() { if (devicesSettled(states, done)) return null; }')],
                ['dead conditional main gate', source.replace('if (devicesSettled(states, done)) return null;', 'if (false) { if (devicesSettled(states, done)) return null; }')],
                ['main helper replacement', source.replace('if (devicesSettled(states, done)) return null;', 'if (true) return null;')],
                ['historical helper replacement', source.replace('devicesSettled(states, done) && accepts(dump)', 'true && accepts(dump)')],
                ['server predicate bypass', source.replace('devicesSettled(states, done) && accepts(dump)', 'devicesSettled(states, done)')],
                ['OR predicate bypass', source.replace('devicesSettled(states, done) && accepts(dump)', 'devicesSettled(states, done) || accepts(dump)')],
                ['historical early return', source.replace('const started = now();', 'return {}; const started = now();')],
                ['shadow helper', source.replace('const started = now();', 'const devicesSettled = () => true; const started = now();')],
                ['wrong ACK identity', source.replace('devicesSettled(states, done) && accepts(dump)', 'devicesSettled(states, states) && accepts(dump)')],
                ['historical ACK catch accepts error', source.replace('window.__settled()).catch(() => false)', 'window.__settled()).catch(() => true)')]
            ];
            for (const [label, mutant] of mutations) check('settlement structural negative: ' + label,
                mutant !== source && settlementProof(mutant, true) === null);
        }
    });
}
// ⛔ ថ្ងៃរបស់ទិន្នន័យតេស្ត = ថ្ងៃរបស់ហាង (ម៉ោងខ្មែរ) មិនមែនថ្ងៃរបស់ម៉ាស៊ីនដែលរត់ (A796)។ ម៉ោង ១៧:០០–២៤:០០ UTC ម៉ាស៊ីន CI នៅថ្ងៃម្សិលមិញ ➜
//    កញ្ចប់ដែល App ស្កេនថ្មីធ្លាក់ថ្ងៃផ្សេងពីថ្ងៃដែលអថេរលុយវាស់ (មិនត្រូវបានវាស់ ហើយបៃតង) និងលំដាប់ fuzz ប្រែតាមម៉ោងរត់។
async function shopDayGuards() {
    const TOOLS = path.join(ROOT, 'tools/audit-tools');
    const read = (rel) => fs.readFileSync(path.join(TOOLS, rel), 'utf8');
    // ថ្ងៃខ្មែរ = ពេល + 7 ម៉ោង មុនកាត់ជាថ្ងៃ (ឬ `timeZone` ជាក់លាក់)។ អ្វីផ្សេងពីនេះ = ប្រតិទិនម៉ាស៊ីន ឬ UTC។
    const SHIFTED = /\b7\s*\*\s*(?:3600000|3600e3|H\b|HOUR\b|60\s*\*\s*60\s*\*\s*1000)|Date\.(?:UTC|parse)\(|^\s*['"]/;
    const closes = (text, from, step) => {
        const [open, shut] = step > 0 ? '()' : ')(';
        for (let i = from, depth = 0; i >= 0 && i < text.length; i += step) {
            if (text[i] === open) depth++;
            else if (text[i] === shut && --depth === 0) return i;
        }
        return -1;
    };
    const hostDayUses = (source) => {
        const text = source.split('\n').map((line) => (/^\s*(?:\/\/|\*|\/\*)/.test(line) ? '' : line)).join('\n');
        const found = [];
        const note = (at) => found.push(text.slice(0, at).split('\n').length);
        for (const m of text.matchAll(/\.get(?:FullYear|Month|Date|Day)\(\)/g)) note(m.index);
        for (const m of text.matchAll(/\.toISOString\(\)(?:\.replace\([^()]*\))?\s*\.(?:(?:slice|substring|substr)\(0,\s*(?:7|10)\)|split\(['"]T['"]\)\[0\])/g)) {
            const before = text.slice(0, m.index);
            let made = null;
            if (before.endsWith(')')) {
                const open = closes(before, before.length - 1, -1);
                if (/new Date$/.test(before.slice(0, open))) made = before.slice(open + 1, -1);
            } else {
                const name = (/([A-Za-z_$][\w$]*)$/.exec(before) || [])[1];
                const set = name ? before.lastIndexOf(name + ' = new Date(') : -1;
                if (set !== -1) { const open = set + name.length + 11; made = text.slice(open + 1, closes(text, open, 1)); }
            }
            if (made === null || !SHIFTED.test(made)) note(m.index);
        }
        for (const m of text.matchAll(/new Intl\.DateTimeFormat\(|\.toLocale(?:Date)?String\((?=\s*['"](?:en-CA|fr-CA|sv))/g)) {
            const open = m.index + m[0].length - 1;
            if (!/\btimeZone\b/.test(text.slice(open, closes(text, open, 1)))) note(m.index);
        }
        return found;
    };
    // `§` ត្រូវដកចេញមុនវាស់ ៖ ឯកសារនេះខ្លួនឯងក៏ត្រូវបានស្កេនដែរ
    const spell = (list) => list.map((code) => code.replace(/§/g, ''));
    const HOST_SPELLINGS = spell(["d.§getFullYear() + '-' + m", '`${d.§getFullYear()}-${m}`', "[y, d.§getMonth() + 1, d.§getDate()].join('-')",
        'new Date().§toISOString().slice(0, 10)', 'new Date(Date.now()).§toISOString().slice(0, 10)', 'new Date(now - 5 * DAY).§toISOString().substring(0, 10)',
        "new Date().§toISOString().split('T')[0]", 'new Date().§toISOString().substr(0, 10)', 'new Date().§toISOString().slice(0, 7)',
        'const t = new Date(now); const k = t.§toISOString().slice(0, 10)', "new Date().§toLocaleDateString('en-CA')", "new Intl.§DateTimeFormat('en-CA').format(now)"]);
    const SHOP_SPELLINGS = spell(['new Date(Date.now() + 7 * 3600000 - back * DAY).§toISOString().slice(0, 10)', 'new Date(at + 7*60*60*1000).§toISOString().slice(0,10)',
        "new Date(Date.parse(k + 'T00:00:00Z') - 86400000).§toISOString().slice(0, 10)", 'const d = new Date(Date.UTC(y, m + n, 1)); return d.§toISOString().slice(0, 7)',
        "new Intl.§DateTimeFormat('en-CA', {\n timeZone: 'Asia/Phnom_Penh', year: 'numeric' }).format(now)", 'new Date(ms).§toISOString().slice(0, 19)', "// d.§getFullYear() + '-'"]);
    check('⛔ អ្នកយាមស្គាល់គ្រប់ទម្រង់នៃប្រតិទិនម៉ាស៊ីន/UTC (' + HOST_SPELLINGS.length + ')', HOST_SPELLINGS.every((code) => hostDayUses(code).length),
        HOST_SPELLINGS.filter((code) => !hostDayUses(code).length).join(' ┃ '));
    check('អ្នកយាមមិនចោទថ្ងៃខ្មែរត្រឹមត្រូវ (' + SHOP_SPELLINGS.length + ')', !SHOP_SPELLINGS.some((code) => hostDayUses(code).length),
        SHOP_SPELLINGS.filter((code) => hostDayUses(code).length).join(' ┃ '));
    const files = [];
    (function walk(dir, rel) {
        fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
            if (entry.name === 'node_modules') return;
            const next = rel ? rel + '/' + entry.name : entry.name;
            if (entry.isDirectory()) walk(path.join(dir, entry.name), next);
            else if (/\.(?:js|cjs|mjs|ts|tsx)$/.test(entry.name)) files.push(next);
        });
    })(TOOLS, '');
    const hostDay = files.flatMap((rel) => hostDayUses(read(rel)).map((line) => rel + ':' + line));
    check('⛔ គ្មាន checker ណាគណនា «ថ្ងៃនេះ» តាមប្រតិទិនរបស់ម៉ាស៊ីន (' + files.length + ' ឯកសារ)', files.length >= 150 && !hostDay.length,
        hostDay.map((rel) => 'tools/audit-tools/' + rel).join(' · '));

    const NIGHT = Date.parse('2026-12-22T19:05:00Z');
    class NightDate extends Date { constructor(...args) { if (args.length) super(...args); else super(NIGHT); } static now() { return NIGHT; } }
    const hostZone = process.env.TZ;
    process.env.TZ = 'UTC';
    try {
        const fixture = { module: { exports: {} }, Date: NightDate };
        vm.runInNewContext(read('browser-clock-fixture.cjs'), fixture);
        const SEEDS = [['revenue-fuzz-test.js', 'seedData'], ['duplicate-money-test.js', 'seedEmpty'], ['duplicate-scan-test.js', 'seedEmpty'],
            ['ledger-clamp-symmetry-test.js', 'TODAY_KEY'], ['inline-handler-xss-test.js', 'D'], ['network-pressure-test.js', 'D'],
            ['csp-enforced-test.js', 'D'], ['field-shape-test.js', 'D'], ['price-edit-abort-test.js', 'DATE_KEY']];
        SEEDS.forEach(([rel, name]) => scenario(rel + ' ថ្ងៃ seed', () => {
            const source = read(rel);
            const all = nodes(source);
            const made = all.find((n) => n.type === 'FunctionDeclaration' && n.id.name === name)
                || all.find((n) => n.type === 'VariableDeclarator' && n.id.name === name);
            const text = made.type === 'FunctionDeclaration' ? '(' + source.slice(made.start, made.end) + ')()' : source.slice(made.init.start, made.init.end);
            const value = vm.runInNewContext(text, { Date: NightDate, Math, Object, String, shopDayKey: fixture.module.exports.shopDayKey });
            const day = typeof value === 'string' ? value : value._dateKey;
            check(rel + ' ' + name + ' ៖ ម៉ោង ១៩:០៥ UTC ➜ ថ្ងៃខ្មែរ 2026-12-23', day === '2026-12-23', 'បាន ' + day);
        }));
    } finally {
        if (hostZone === undefined) delete process.env.TZ; else process.env.TZ = hostZone;
    }

    let fuzz = '';
    try { fuzz = read('revenue-fuzz-test.js'); } catch (e) { check('revenue-fuzz-test.js អានបាន', false, e.message); return; }
    const fuzzNodes = nodes(fuzz);
    scenario('revenue-fuzz អថេរលុយគ្រប់ថ្ងៃ', () => {
        const measure = (store, call) => {
            const window = { __fakeStore: store, __ruleRejects: 0 };
            ['__invariant', '__invariantEveryDay'].forEach((name) => {
                const set = fuzzNodes.find((n) => n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && n.left.property.name === name);
                if (set) vm.runInNewContext(fuzz.slice(set.start, set.end), { window });
            });
            return window[call]('2026-12-22');
        };
        const row = (id, day, cod) => ({ id, phone: '0960000421', scanDate: day, cod, dod: 0, count: 1, barcode: id, isClosed: false,
            barcodes: [{ code: id, cod, dod: 0, isClosed: false }] });
        const store = (nextDayCod, monthCod) => ({ zoew_scan_history_cod_dod: { a: row('a', '2026-12-22', 4), b: row('b', '2026-12-23', 5) },
            zoew_daily_revenue_cod_dod: { '2026-12-22': { codDollar: 4, dodDollar: 0, totalCount: 1 }, '2026-12-23': { codDollar: nextDayCod, dodDollar: 0, totalCount: 1 } },
            zoew_monthly_revenue_cod_dod: { '2026-12': { codDollar: monthCod === undefined ? 4 + nextDayCod : monthCod, dodDollar: 0, totalCount: 2 } } });
        check('⛔ revenue-fuzz ៖ ledger ខុសនៅថ្ងៃផ្សេងពីថ្ងៃ seed ➜ អថេរឃើញ', measure(store(9), '__invariantEveryDay').strayDays.length === 1);
        check('revenue-fuzz ៖ ledger ត្រូវគ្រប់ថ្ងៃ ➜ គ្មានការចោទ', measure(store(5), '__invariantEveryDay').strayDays.length === 0);
        const months = (s) => (measure(s, '__invariantEveryDay').strayMonths || [{}, {}]).length;
        const lostMonth = store(5);
        delete lostMonth.zoew_monthly_revenue_cod_dod;
        check('⛔ revenue-fuzz ៖ ledger ខែខុសពីផលបូក ledger ថ្ងៃ (ខុសចំនួន · បាត់ទាំងខែ) ➜ អថេរឃើញ · ត្រូវ ➜ គ្មានការចោទ',
            months(store(5, 8)) === 1 && months(lostMonth) === 1 && months(store(5)) === 0);
        const orphan = store(5);
        delete orphan.zoew_scan_history_cod_dod.b;
        check('⛔ revenue-fuzz ៖ ledger ថ្ងៃផ្សេងនៅមានប្រាក់ តែគ្មានកញ្ចប់ ➜ អថេរឃើញ', measure(orphan, '__invariantEveryDay').strayDays.length === 1);
    });
    // ⛔ រត់កូដអានពិតក្រោយ op (មិនមែនតែរកអក្សរ) ៖ អានក្រោយស្ងប់ · មិនស្ងប់ ➜ រាយការណ៍ · លុយខុសនៅខណៈស្ងប់ ➜ អ្នកឃ្លាំមើលចាប់ · កណ្តាលប្រតិបត្តិការ ➜ មិនចោទ (A1111)
    try {
        const settle = fuzzNodes.find((n) => n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && n.id.properties.some((p) => p.key.name === 'unsettled'));
        const call = settle.init.argument, loop = fuzz.slice(settle.end);
        const readAfter = async (restAt) => {
            let clock = 0;
            const window = { __atRest: () => clock >= restAt, __busy: () => ({ cleanup: 1 }), __invariantEveryDay: (day) => ({ day, at: clock }), __watch: { restBroken: 'R' } };
            return vm.runInNewContext('(' + fuzz.slice(call.arguments[0].start, call.arguments[0].end) + ')',
                { window, performance: { now: () => clock }, JSON, Promise, setTimeout: (done, ms) => { clock += ms; Promise.resolve().then(done); } })('2026-12-22');
        };
        const calm = await readAfter(0), later = await readAfter(300), never = await readAfter(Infinity);
        check('⛔ revenue-fuzz ៖ ការពិនិត្យក្រោយ op នីមួយៗហៅអថេរគ្រប់ថ្ងៃ តែក្រោយប្រតិបត្តិការចប់ · មិនចប់ ➜ រាយការណ៍ មិនអានលេខពាក់កណ្តាល',
            calm.inv.day === '2026-12-22' && later.inv.at >= 300 && later.restBroken === 'R' && never.unsettled === '{"cleanup":1}' && !never.inv
            && fuzz.slice(call.arguments[1].start, call.arguments[1].end) === 'seed._dateKey', JSON.stringify({ calm, later, never }));
        check('⛔ revenue-fuzz ៖ ឈប់ពេលមិនស្ងប់ · `strayDays` · `strayMonths` · លុយខុសនៅខណៈស្ងប់',
            ['unsettled', 'inv.strayDays.length', 'inv.strayMonths.length', 'restBroken'].every((when) => loop.includes('if (' + when + ') { broke = ')));

        const assigned = (name) => { const set = fuzzNodes.find((n) => n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression' && n.left.property.name === name); return fuzz.slice(set.start, set.end); };
        const off = fuzzNodes.find((n) => n.type === 'VariableDeclarator' && n.id.name === 'moneyOff');
        const good = { expectCod: 5, gotCod: 5, expectDod: 2, gotDod: 2, expectCount: 1, gotCount: 1, strayDays: [], strayMonths: [] };
        const watch = (inv, busy) => {
            const world = { window: { __invariantEveryDay: () => inv }, db: {}, setTimeout: () => {}, Object,
                nativeWriteRecoveryState: () => ({ pending: busy.pending || 0 }), cleanupInFlight: { size: busy.cleanup || 0 }, restoreInFlight: { size: busy.restore || 0 } };
            vm.runInNewContext('const ' + fuzz.slice(off.start, off.end) + ';' + ['__busy', '__atRest', '__watch', '__watchRest'].map(assigned).join(';') + ";window.__watchRest('2026-12-22')", world);
            return world.window.__watch;
        };
        const wrong = [{ gotCod: 4 }, { gotDod: 1 }, { gotCount: 0 }, { strayDays: [{}] }, { strayMonths: [{}] }].map((part) => ({ ...good, ...part }));
        check('⛔ revenue-fuzz អ្នកឃ្លាំមើល ៖ COD · DOD · ចំនួន · ថ្ងៃផ្សេង · ខែ ខុសនៅខណៈស្ងប់ ➜ ចាប់បានគ្រប់ប្រភេទ', wrong.every((inv) => watch(inv, {}).restBroken === inv));
        check('⛔ revenue-fuzz អ្នកឃ្លាំមើល ៖ ខុសកណ្តាលការសរសេរ · ការសម្អាត/ដក · ការស្តារ ➜ រាប់ មិនចោទ · លុយត្រូវ ➜ ស្ងាត់',
            [{ pending: 1 }, { cleanup: 1 }, { restore: 1 }].every((busy) => { const seen = watch(wrong[4], busy); return seen.midway === 1 && !seen.restBroken; })
            && watch(good, {}).midway === 0 && !watch(good, {}).restBroken);
        check('revenue-fuzz អ្នកឃ្លាំមើល ៖ ចាប់ផ្តើមលើទំព័រនីមួយៗ មុន op ទី ១', /window\.__watchRest\(k\), seed\._dateKey\);\s+const r = rng\(/.test(fuzz));
    } catch (e) { check('revenue-fuzz ការអានក្រោយ op នីមួយៗ', false, e.message); }

    // ⛔ op `ztoFinal` ដែល «ឧបករណ៍ផ្សេង» យក Barcode ទៅមុន ➜ គ្មានការសរសេរ ➜ ប្រភេទនោះមិនទាន់បានសាក ត្រូវសាកម្តងទៀត
    try {
        const op = fuzzNodes.find((n) => n.type === 'IfStatement' && fuzz.slice(n.test.start, n.test.end) === "wanted === 'ztoFinal'");
        const next = fuzzNodes.find((n) => n.type === 'FunctionDeclaration' && n.id.name === 'nextZtoFinalSeq');
        const step = vm.runInNewContext('(' + fuzz.slice(next.start, next.end) + ')');
        const FIELD = { returned: 'ztoReturnedAt', misplaced: 'ztoMisplacedAt', sent: 'ztoSentOutAt' };
        const run = (ztoKind, taken) => {
            const b = { code: 'AA1', isClosed: false }, it = { id: 'it_a', barcodes: [b] }, trash = {};
            const window = { __fakeStore: { zoew_recently_deleted_cod_dod: trash }, setZtoPickupVerdict: () => {}, noteZtoReturnedEvidence: () => {},
                claimAndCleanupItem: async () => { trash.t = { barcodes: [{ code: 'AA1' }] }; },
                syncZtoFinalMarks: async () => { if (taken) return 0; if (FIELD[ztoKind]) trash.t.barcodes[0][FIELD[ztoKind]] = NIGHT; return 1; } };
            return vm.runInNewContext('(async () => { ' + fuzz.slice(op.start, op.end) + ' })()',
                { wanted: 'ztoFinal', ztoKind, live: [it], at: (list) => list[0], bcOf: () => b, window, Date: NightDate, Object });
        };
        for (const kind of ['returned', 'misplaced', 'sent']) {
            const landed = await run(kind, false), missed = await run(kind, true);
            check('revenue-fuzz ztoFinal:' + kind + ' ៖ សរសេរបាន ➜ ប្រភេទបន្ទាប់ · Barcode ត្រូវយកទៅមុន ➜ ប្រភេទដដែល',
                step(6, landed) === 7 && step(6, missed) === 6, JSON.stringify({ landed, missed }));
        }
    } catch (e) { check('revenue-fuzz ការវិលប្រភេទ ztoFinal', false, e.message); }
}

// ⛔ ការស្កេន និងការកែតម្លៃក្នុង `revenue-fuzz` ត្រូវបញ្ចូល COD **និង DOD** (A799) ៖ DOD = 0 ជានិច្ច ➜ App ដែលបាត់ ឬបូក DOD ខុសពេលស្កេននៅបៃតង។
//    អថេរលុយគណនាពីជួរប្រវត្តិ ➜ តម្លៃក្នុងជួរត្រូវស្មើតម្លៃដែលបានវាយ បើមិនដូច្នោះ App ដែលបាត់ DOD ទាំងក្នុងជួរ និង ledger ក៏នៅបៃតង។
async function fuzzDodGuards() {
    let fuzz = '';
    try { fuzz = fs.readFileSync(path.join(ROOT, 'tools/audit-tools/revenue-fuzz-test.js'), 'utf8'); } catch (e) { return; }
    const all = nodes(fuzz);
    const maker = all.find((n) => n.type === 'FunctionDeclaration' && n.id.name === 'fuzzDod');
    check('⛔ revenue-fuzz ៖ មាន `fuzzDod()` ហើយបញ្ជូនទៅ op គ្រប់ជំហាន', !!maker && /const dod = fuzzDod\(pick, amt\);/.test(fuzz) && /\}, \{ wanted, pick, amt, dod, /.test(fuzz));
    if (maker) {
        const dodOf = vm.runInNewContext('(' + fuzz.slice(maker.start, maker.end) + ')', { Math });
        const sample = [];
        for (let i = 0; i < 50; i++) for (let j = 0; j <= 40; j++) sample.push([Math.round(j * 101.3) / 100, dodOf(i / 50, Math.round(j * 101.3) / 100)]);
        const share = (test) => sample.filter(([cod, dod]) => test(cod, dod)).length / sample.length;
        check('⛔ revenue-fuzz ៖ DOD លើសសូន្យភាគច្រើន · សូន្យខ្លះ · មានសេន · ខុសពី COD (COD ↔ DOD ច្រឡំត្រូវឃើញ)',
            sample.every(([, dod]) => dod >= 0 && dod <= 100 && Math.round(dod * 100) / 100 === dod) && share((c, d) => d > 0) >= 0.6 && share((c, d) => d === 0) >= 0.1
            && share((c, d) => d % 1 !== 0) >= 0.4 && share((c, d) => d > 0 && c === d) <= 0.05);
    }
    const opOf = (name) => all.find((n) => n.type === 'IfStatement' && fuzz.slice(n.test.start, n.test.end) === "wanted === '" + name + "' && isAdmin");
    const run = async (name, stored) => {
        const op = opOf(name), fields = {}, typed = {};
        const field = (id) => fields[id] || (fields[id] = { value: '', id });
        const row = { id: 'it_a', scanPending: null, barcodes: [{ code: 'AA1', cod: 1, dod: 2, isClosed: false }] };
        const store = { zoew_scan_history_cod_dod: { it_a: row }, zoew_scan_operations: { op_a: { phase: 'committed' } } };
        const save = (cod, dod) => { typed.cod = field(cod).value; typed.dod = field(dod).value; Object.assign(row.barcodes[0], stored(parseFloat(typed.cod), parseFloat(typed.dod))); };
        const window = { __fakeStore: store, closeModal: () => {}, openEditBarcodePriceModal: () => {},
            triggerScanAction: (code) => { field('modalBarcodeText').innerText = code; Object.assign(row.barcodes[0], { code, scanIntent: 'op_a' }); },
            confirmPhone: async () => save('modalCodInput', 'modalDodInput'), saveEditedBarcodePrice: () => save('editBcCodInput', 'editBcDodInput') };
        const done = await vm.runInNewContext('(async () => { ' + fuzz.slice(op.start, op.end) + ' })()', { wanted: name, isAdmin: true, pick: 0.3, amt: 12.34, dod: 7.65,
            live: [row], at: (list) => list[0], bcOf: (it) => it.barcodes[0], waitFor: async (test) => !!test(), window, getComputedStyle: () => ({ display: 'block' }),
            document: { querySelectorAll: () => [], getElementById: field }, Promise, Object, Array, Math, String, parseFloat, setTimeout });
        return { done, typed };
    };
    for (const [name, landed] of [['scan', 'scan:saved'], ['editPrice', 'editPrice:landed']]) {
        try {
            const kept = await run(name, (cod, dod) => ({ cod, dod }));
            check('⛔ revenue-fuzz ' + name + ' ៖ វាយ COD 12.34 និង DOD 7.65 ➜ ' + landed, kept.typed.cod === '12.34' && kept.typed.dod === '7.65' && kept.done === landed, JSON.stringify(kept));
            for (const [label, stored] of [['DOD បាត់', (cod) => ({ cod, dod: 0 })], ['COD ↔ DOD ច្រឡំ', (cod, dod) => ({ cod: dod, dod: cod })]]) {
                const lost = await run(name, stored);
                check('⛔ revenue-fuzz ' + name + ' ៖ ' + label + 'ក្នុងជួរប្រវត្តិ ➜ FAIL ប្រាប់តម្លៃដែលវាយ', String(lost.done).startsWith('threw:' + name + ':') && lost.done.includes('COD 12.34 · DOD 7.65'), JSON.stringify(lost));
            }
            if (name !== 'editPrice') continue;
            const refused = await run(name, () => ({}));
            check('revenue-fuzz editPrice ៖ App បដិសេធការកែ (តម្លៃដើមនៅដដែល) ➜ មិនមែន FAIL', refused.done === 'editPrice', JSON.stringify(refused));
        } catch (e) { check('revenue-fuzz ' + name + ' បញ្ចូល COD និង DOD', false, e.message); }
    }
    check('⛔ revenue-fuzz ៖ ជាន់អប្បបរមាសម្រាប់ការស្កេន និងការកែតម្លៃដែលមាន DOD លើសសូន្យ', /check\(scanDodSaved > 0 && editDodLanded > 0, /.test(fuzz));
}

(async () => {
    // រត់ historical gateway ពិត ជាមួយ helper រួមពិត និងនាឡិកាកំណត់បាន; គ្មាន browser/DB claim។
    const historicalSource = fs.readFileSync(path.join(ROOT, 'tools/audit-tools/emu/money-multidevice-emu-test.js'), 'utf8');
    const historicalProof = settlementProof(historicalSource, true);
    check('historical executable gateway has the verified AST owner', !!historicalProof);
    if (historicalProof) {
        const core = { exports: {} };
        vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tools/audit-tools/money-multidevice-core.js'), 'utf8'), { module: core, require: coreRequire });
        const fn = historicalProof.historical;
        const wait = vm.runInNewContext('(' + historicalSource.slice(fn.start, fn.end) + ')',
            { devicesSettled: core.exports.devicesSettled, Date, sleep: async () => {} });
        const ready = { pending: 0, rows: 0, phase: 'ready', cleanupJournal: 0, pickupJournal: 0, blocked: 0, trashClaims: 0, pickupBatch: 0 };
        const cases = ['valid', 'server-not-accepted', 'ACK-false', 'ACK-not-boolean', 'ACK-throws', 'no-devices',
            ...['pending', 'rows', 'cleanupJournal', 'pickupJournal', 'blocked', 'trashClaims'].flatMap(k => [k + ':1', k + ':-1', k + ':missing'])];
        for (const kind of cases) {
            let tick = 0;
            const state = { ...ready };
            if (kind.includes(':')) {
                const [key, value] = kind.split(':');
                if (value === 'missing') delete state[key]; else state[key] = Number(value);
            }
            const device = { state: async () => state, page: { evaluate: async () => {
                if (kind === 'ACK-throws') throw new Error('injected ACK transport error');
                return kind === 'ACK-false' ? false : kind === 'ACK-not-boolean' ? 1 : true;
            } } };
            const dump = { accepted: kind !== 'server-not-accepted', receipt: 'synthetic-operation' };
            let result, error;
            try {
                result = await wait(kind === 'no-devices' ? [] : [device], async () => dump, value => value.accepted,
                    600, () => tick * 300, async () => { tick++; });
            } catch (e) { error = e; }
            check('historical actual bounded gateway: ' + kind, kind === 'valid'
                ? result === dump && !error && tick === 0
                : !result && error?.message === 'Historical v2 operation did not settle with its expected server state' && tick === 2);
        }
    }
    for (const file of [path.join('emu', 'money-multidevice-emu-test.js'), 'supabase-money-multishop-test.js']) {
        try {
            const source = fs.readFileSync(path.join(ROOT, 'tools/audit-tools', file), 'utf8');
            const all = nodes(source);
            const proof = settlementProof(source, file.startsWith('emu'));
            check(file + ' main executable gateway has verified ownership', !!proof);
            if (proof) {
                const core = { exports: {} };
                vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'tools/audit-tools/money-multidevice-core.js'), 'utf8'), { module: core, require: coreRequire });
                for (const kind of ['valid', 'pending', 'journal', 'claim', 'batch', 'ACK-false', 'ACK-throws']) {
                    let tick = 0;
                    const state = { pending: kind === 'pending' ? 1 : 0, rows: 0, phase: 'ready', cleanupJournal: 0,
                        pickupJournal: kind === 'journal' ? 1 : 0, blocked: 0, trashClaims: kind === 'claim' ? 1 : 0, pickupBatch: kind === 'batch' ? 1 : 0 };
                    const device = { sync: async () => {}, state: async () => state, page: { evaluate: async () => {
                        if (kind === 'ACK-throws') throw new Error('injected main ACK transport failure');
                        return kind !== 'ACK-false';
                    } } };
                    const main = proof.owned[0].scope;
                    const settle = vm.runInNewContext('(' + source.slice(main.start, main.end) + ')', {
                        devices: [device], devicesSettled: core.exports.devicesSettled, DEBUG: false,
                        Date: { now: () => tick * 61000 }, sleep: async () => { tick++; }
                    });
                    const result = await settle();
                    check(file + ' actual main bounded gateway: ' + kind, kind === 'valid'
                        ? result === null && tick === 0
                        : Array.isArray(result) && result.length === 1 && result[0] === state && tick === 1);
                }
            }
            for (const action of ['reload', 'goOffline']) {
                const statements = all.filter((n) => n.type === 'ExpressionStatement' && n.expression.type === 'AwaitExpression')
                    .filter((n) => {
                        const text = source.slice(n.start, n.end);
                        return action === 'reload' ? text.startsWith('await p.dev.page.reload(') : text.startsWith('await p.dev.page.evaluate(') && text.includes('fb.goOffline(db)');
                    });
                check(file + ' រកឃើញការចាក់ ' + action + ' មួយ', statements.length === 1);
                const reject = async () => { throw new Error('injected transport failure'); };
                let failed = false;
                try {
                    await vm.runInNewContext('(async () => {' + (statements[0] ? source.slice(statements[0].start, statements[0].end) : '') + '})()',
                        { p: { dev: { page: { reload: reject, evaluate: reject } } } });
                } catch (e) { failed = e.message === 'injected transport failure'; }
                check(file + ' ការចាក់ ' + action + ' បរាជ័យ មិនត្រូវបៃតង', failed);
            }
        } catch (e) { check(file + ' ការចាក់បណ្តាញ', false, e.message); }
    }
    await shopDayGuards();
    await fuzzDodGuards();
    console.log('\n' + (fail ? 'FAIL ' + fail + ' / ok ' + pass : 'PASS ' + pass + '/' + pass));
    process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
