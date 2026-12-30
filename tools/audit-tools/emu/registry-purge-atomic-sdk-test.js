'use strict';
process.exitCode = 1;
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const { createHash, webcrypto, randomBytes } = require('crypto');
const { pathToFileURL } = require('url');
const { isDeepStrictEqual } = require('util');
const ROOT = path.resolve(process.env.F03_APP_DIR || process.env.ZOE_REPO_ROOT || path.join(__dirname, '../../..'));
const REPO = path.resolve(process.env.ZOE_REPO_ROOT || ROOT);
const STRICT = process.env.CRUD_FLOW_STRICT === '1' || process.env.RUNALL_STRICT === '1';
const FIXTURES_ONLY = process.argv.includes('--fixtures-only');
const LIMIT = 4194304, WAIT_MS = 15000;
const T = 'zoew_recently_deleted_cod_dod', R = 'zoew_barcode_registry', P = 'zoew_registry_releases';
const G = 'zoew_trash_consumptions', W = 'zoew_write_receipts', D = 'zoew_daily_revenue_cod_dod', M = 'zoew_monthly_revenue_cod_dod';
const DAY = '2026-10-01', MONTH = '2026-10';
const SUPABASE_FIXTURE_USERNAME = 'f03_checker';
const SUPABASE_FIXTURE_EMAIL = SUPABASE_FIXTURE_USERNAME + '@users.zoew.invalid';
const SOURCE_FILES = ['ZoeW/src/domain/registry-purge-proof.ts', 'ZoeW/src/services/registry-purge.ts',
    'ZoeW/src/services/native-write-recovery.ts', 'ZoeW/src/services/supabase-rtdb.ts', 'ZoeW/src/services/supabase-write-slot.ts', 'ZoeW/src/services/supabase-server-clock.ts', 'ZoeW/src/services/supabase-docs-cache-link.ts', 'ZoeW/src/services/supabase-realtime-link.ts', 'ZoeW/src/services/supabase-batch-rpc.ts', 'ZoeW/src/services/supabase-pickup-reset-rpc.ts', 'ZoeW/src/services/supabase-transaction.ts', 'ZoeW/src/services/supabase-write-recovery.ts', 'ZoeW/src/services/supabase-ledger-rows.ts', 'ZoeW/src/services/supabase-db-reads.ts', 'ZoeW/src/services/supabase-db-session.ts', 'ZoeW/src/services/supabase-db-writes.ts', 'ZoeW/src/services/supabase-doc-view.ts', 'ZoeW/src/services/supabase-journal-rpc.ts', 'ZoeW/src/services/supabase-limits.ts', 'ZoeW/src/services/supabase-live.ts', 'ZoeW/src/services/supabase-pull-apply.ts', 'ZoeW/src/services/supabase-purge-rpc.ts', 'ZoeW/src/services/supabase-refusals.ts', 'ZoeW/src/services/supabase-rtdb-nodes.ts', 'ZoeW/src/services/supabase-session-wait.ts', 'ZoeW/src/services/supabase-sync-timers.ts', 'ZoeW/src/services/supabase-sync.ts', 'ZoeW/src/services/supabase-write-locks.ts', 'ZoeW/src/services/supabase-write-outcome.ts', 'ZoeW/src/services/supabase-write-queue.ts', 'ZoeW/src/services/supabase-sdk.ts',
    'ZoeW/src/services/supabase-transport.ts', 'ZoeW/src/services/connection-flow.ts', 'ZoeW/src/services/write-journal.ts',
    'ZoeW/src/services/tx-outcome.ts', 'firebase-database.rules.json'];
const clone = value => JSON.parse(JSON.stringify(value));
const digest = value => createHash('sha256').update(value).digest('hex');
const equal = (left, right) => isDeepStrictEqual(left, right);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const sourceHashes = {}, results = [], activeChecks = [], timingResults = [];
const nativeRulesDiagnostics = [], providerComparisons = [];
const ordinarySourceAdmissions = [];
let ordinaryAdmissionHeldProvider = null;
let infrastructurePrimaryFailure = null, infrastructureCleanupFailures = [];
const guardResults = [], guardChecks = [], guardFixtureChecks = [];
let guardOracleHash = null, guardOracle = null, guardNativeResources = null, guardEngineStarted = false;
let nativePredicateComponents = { status: 'UNRUN', canonicalProof: false, profiles: [] };
function timingOrder(value) {
    const selected = value === undefined ? '249,250,251' : value;
    if (!['249,250,251', '251,249,250'].includes(selected)) throw new Error('Unsupported owned diagnostic timing order');
    return selected.split(',').map(Number);
}
function failureMetadata(error) {
    try {
        return { code: ['INTERNAL_ERROR', 'PERMISSION_DENIED', 'DISCONNECTED', 'write_recovery_pending', 'write_outcome_unknown'].includes(error?.code) ? error.code : 'other',
            txOutcome: ['unknown', 'not-applied', 'committed'].includes(error?.txOutcome) ? error.txOutcome : 'unclassified' };
    } catch (_) { return { code: 'other', txOutcome: 'unclassified' }; }
}
function failureText(error) {
    try { return String(error?.message ?? error); } catch (_) { return 'Unreadable thrown value'; }
}
function rulesParserDiagnostic(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch (_) { return { bodyStatus: 'UNRECOGNIZED_BODY', bodyOutcome: 'UNKNOWN', parserError: null }; }
    const message = typeof parsed?.error === 'string' ? parsed.error : typeof parsed?.message === 'string' ? parsed.message : null;
    if (message === null) return { bodyStatus: 'UNRECOGNIZED_BODY', bodyOutcome: 'UNKNOWN', parserError: null };
    const safe = message.replace(/\b(?:authorization|(?:set-)?cookie)\s*:[^\r\n]*/gi, '[redacted header]')
        .replace(/\bBearer\s+[^\s"'<>]+/gi, 'Bearer [redacted]')
        .replace(/[<>\u0000-\u001F\u007F]/g, character => '\\u' + character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));
    let parserError = Buffer.from(safe).subarray(0, 2048).toString('utf8');
    while (Buffer.byteLength(parserError) > 2048) parserError = parserError.slice(0, -1);
    const truncated = Buffer.byteLength(safe) > 2048;
    return { bodyStatus: truncated ? 'PARSER_ERROR_TRUNCATED' : 'PARSER_ERROR', bodyOutcome: truncated ? 'UNKNOWN' : 'OBSERVED', parserError, truncated, limitBytes: 2048 };
}
const TIMING_COUNTS = timingOrder(process.env.F03_TIMING_ORDER), TIMING_PHASE_MS = 90000;
let pass = 0, fail = 0, activeCase = null, engineStarted = false, bundleHash = null, nativeResources = null;
function ok(label, cond, detail) {
    const entry = { label, pass: !!cond, ...(activeCase ? { caseId: activeCase.id, provider: activeCase.provider } : {}) };
    activeChecks.push(entry);
    if (cond) { pass++; console.log('  ok    ' + label); }
    else { fail++; console.error('  FAIL  ' + label + (detail === undefined ? '' : '\n        ' + JSON.stringify(detail).slice(0, 1600))); }
    return !!cond;
}
function requireCheck(label, condition, detail) {
    if (!ok(label, condition, detail)) throw new Error('Assertion failed: ' + label);
}
async function bounded(promise, label, ms = WAIT_MS) {
    const started = process.hrtime.bigint();
    let timer;
    try {
        const value = await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out: ' + label)), ms); })]);
        if (Number(process.hrtime.bigint() - started) / 1e6 > ms) throw new Error('Timed out: ' + label);
        return value;
    } finally { clearTimeout(timer); }
}
async function until(test, label) {
    const started = Date.now();
    for (;;) { if (await test()) return; if (Date.now() - started > WAIT_MS) throw new Error('Timed out: ' + label); await pause(10); }
}
const UNICODE_CODES = [' ﻿straße😀/é﻿ ', 'iıİß.%$[]/'];
const FIXED_KEYS = new Map([[UNICODE_CODES[0], 'STRASSE😀%2FÉ'], [UNICODE_CODES[1], 'IIİSS%2E%25%24%5B%5D%2F'], ['ß', 'SS'], ['SS', 'SS']]);
function expectedKey(code) {
    if (FIXED_KEYS.has(code)) return FIXED_KEYS.get(code);
    if (/^[A-Z0-9_]+$/.test(code)) return code;
    throw new Error('Missing independent fixed key oracle for fixture code');
}
function source(count, id, scenario = {}) {
    const createdAt = 1700000000000, deletedAt = 1790000000000;
    const row = { id, phone: '012345678', cod: count, dod: 0, price: count, count, isClosed: false, createdAt,
        scanDate: DAY, time: '09:00:00 (' + DAY + ')', barcodes: Object.fromEntries(Array.from({ length: count }, (_, index) =>
            [String(index), { code: scenario.collision ? ['ß', 'SS'][index] : scenario.unicodeOracle ? UNICODE_CODES[index] : 'F03_' + id.toUpperCase() + '_' + index, cod: 1, dod: 0, isClosed: false, createdAt: createdAt + index }])),
        deletedAt, trashGeneration: 1 };
    if (scenario.legacyFallbacks) {
        delete row.createdAt; delete row.trashGeneration;
        for (const barcode of Object.values(row.barcodes)) delete barcode.createdAt;
    }
    if (scenario.arrayContainer) row.barcodes = Object.values(row.barcodes);
    if (scenario.originsBlocked) { row.origins = { [expectedKey(Object.values(row.barcodes)[0].code)]: 'VN' }; row.restoreBlocked = true; }
    return row;
}
function image(row) {
    return { [T]: { [row.id]: clone(row) }, [R]: Object.fromEntries(Object.values(row.barcodes).map(barcode => [expectedKey(barcode.code), true])),
        [D]: { [DAY]: { codDollar: 37, dodDollar: 5, totalCount: 11 } },
        [M]: { [MONTH]: { codDollar: 37, dodDollar: 5, totalCount: 11 } } };
}
function receiptsOf(row, context) {
    const barcodes = Array.isArray(row.barcodes) ? Object.fromEntries(row.barcodes.map((barcode, index) => [String(index), barcode])) : row.barcodes;
    return Object.entries(barcodes).filter(([, barcode]) => barcode !== null && barcode !== undefined).map(([slot, barcode]) => ({ v: 2,
        generation: row.trashGeneration ?? 0, id: 'release_' + digest(row.id + ':' + slot).slice(0, 32), kind: 'legacy', actorUid: context.uid,
        releasedBy: context.uid, scope: context.scope, code: barcode.code, registryKey: expectedKey(barcode.code), birth: barcode.createdAt ?? 0,
        trashId: row.id, slot, deletedAt: row.deletedAt, rowBirth: row.createdAt ?? 0, rowCount: row.count }));
}
function certificateOf(receipts) {
    const ordered = receipts.slice().sort((left, right) => Number(left.slot) - Number(right.slot)), members = {}, keys = {};
    ordered.forEach((receipt, index) => {
        members[receipt.slot] = { o: index, id: receipt.id, ...(index ? { p: ordered[index - 1].slot } : {}), ...(index < ordered.length - 1 ? { n: ordered[index + 1].slot } : {}) };
        keys[receipt.registryKey] = receipt.id;
    });
    return { first: ordered[0].slot, members, keys };
}
function consumptionOf(row, context) {
    return { v: 1, sourceId: row.id, generation: row.trashGeneration ?? 0, kind: 'purge', actorUid: context.uid,
        scope: context.scope, deletedAt: row.deletedAt, rowBirth: row.createdAt ?? 0 };
}
function packet(row, context) {
    const receipts = receiptsOf(row, context), ops = [];
    for (const receipt of receipts) ops.push({ k: 'set', p: [T, row.id, 'barcodes', receipt.slot], v: null },
        { k: 'set', p: [R, receipt.registryKey], v: null }, { k: 'set', p: [P, receipt.id], v: receipt });
    for (const field of Object.keys(row)) if (field !== 'barcodes') ops.push({ k: 'set', p: [T, row.id, field], v: null });
    ops.push({ k: 'set', p: [G, row.id], v: { ...consumptionOf(row, context), ...certificateOf(receipts) } });
    return ops;
}
function legacyPacket(row, context) {
    const receipts = receiptsOf(row, context);
    return [{ k: 'set', p: [T, row.id], v: null }, { k: 'set', p: [G, row.id], v: consumptionOf(row, context) },
        ...receipts.flatMap(receipt => [{ k: 'set', p: [R, receipt.registryKey], v: null }, { k: 'set', p: [P, receipt.id], v: receipt }])];
}
function rowShapeOf(ops) {
    const sources = [...new Set(ops.filter(op => op.p[0] === T).map(op => op.p[1]))];
    const consumptions = ops.filter(op => op.p[0] === G).map(op => {
        const value = clone(op.v);
        if (value && typeof value === 'object') { delete value.first; delete value.members; delete value.keys; }
        return { k: 'set', p: clone(op.p), v: value };
    });
    return [...sources.map(id => ({ k: 'set', p: [T, id], v: null })), ...consumptions, ...clone(ops.filter(op => op.p[0] !== T && op.p[0] !== G))];
}
const opIndex = (ops, root, key) => ops.findIndex(op => op.p.length === 2 && op.p[0] === root && op.p[1] === key);
const receiptOp = (ops, slot, sourceId) => ops.find(op => op.p[0] === P && op.v?.slot === slot && (sourceId === undefined || op.v.trashId === sourceId));
const consumptionOp = (ops, sourceId) => ops.find(op => op.p[0] === G && (sourceId === undefined || op.p[1] === sourceId));
function rekey(ops, slot, key) {
    const receipt = receiptOp(ops, slot), registry = ops[opIndex(ops, R, receipt.v.registryKey)], certificate = consumptionOp(ops, receipt.v.trashId).v;
    delete certificate.keys[receipt.v.registryKey];
    registry.p[1] = key; receipt.v.registryKey = key; certificate.keys[key] = receipt.v.id;
}
const FIELD_COUNT = Object.keys(source(1, 'field_count')).length - 1;
const packetSize = count => 1 + 3 * count + FIELD_COUNT;
function rtdbShape(value) {
    if (Array.isArray(value)) return Object.fromEntries(value.map((item, index) => [String(index), rtdbShape(item)]).filter(([, item]) => item !== null && item !== undefined));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rtdbShape(item)]).filter(([, item]) => item !== null && item !== undefined));
    return value;
}
const rtdbEqual = (left, right) => equal(rtdbShape(left ?? null), rtdbShape(right ?? null));
const updateOf = ops => Object.fromEntries(ops.map(op => [op.p.join('/'), clone(op.v)]));
const moneyOf = value => ({ [D]: value?.[D] || null, [M]: value?.[M] || null });
const rowsOf = value => Object.fromEntries(Object.entries(value || {}).filter(([, child]) => child !== null && child !== undefined));
const projected = value => Object.fromEntries([T, R, P, G, D, M].map(root => [root, rowsOf(value?.[root])]));
const FAMILY = {
    positive: ['applied', 'one-commit', 'full-journal-before-dispatch', 'all-original-effects', 'all-receipt-members', 'money-unchanged'],
    backend: ['backend-attempt-reached', 'backend-refused', 'zero-effects', 'money-unchanged'],
    barrier: ['preflight-gate-reached', 'controller-committed', 'refused', 'intervening-state-preserved', 'money-unchanged'],
    lost: ['commit-before-loss', 'one-commit', 'same-original-intent', 'proof-completed', 'money-unchanged'],
    unknown: { native: ['commit-before-loss', 'proof-fault-reached', 'full-journal-hold', 'no-reexecute', 'proof-completed', 'money-unchanged'],
        supabase: ['commit-before-loss', 'proof-fault-reached', 'row-left-to-next-purge', 'no-reexecute', 'next-purge-proves', 'money-unchanged'] },
    storage: ['storage-fault-reached', 'zero-dispatch', 'zero-effects', 'money-unchanged'],
    postgc: ['real-lost-ack-journal', 'original-op-gone', 'proof-result', 'same-original-intent', 'device-free', 'zero-replay', 'new-incarnation-preserved', 'money-unchanged'],
    bytes: ['otherwise-complete-packet', 'over-byte-envelope', 'zero-dispatch', 'zero-effects', 'money-unchanged'],
    control: ['backend-attempt-reached', 'backend-accepted', 'all-original-effects', 'money-unchanged'],
    replay: ['first-applied', 'backend-attempt-reached', 'backend-refused', 'zero-effects', 'money-unchanged'],
    legacy: { native: ['backend-attempt-reached', 'backend-refused', 'zero-effects', 'money-unchanged'],
        supabase: ['backend-attempt-reached', 'backend-accepted', 'expanded-effects', 'money-unchanged'] }
};
const assertionsFor = (scenario, provider) => Array.isArray(FAMILY[scenario.family]) ? FAMILY[scenario.family] : FAMILY[scenario.family][provider];
const CASES = [
    ...[1, 2, 249, 250, 251].map(count => ({ id: 'positive-' + count, count, family: 'positive', unicodeOracle: count === 2 })),
    ...['wrong-key', 'missing-pair', 'count-mirror'].map(fault => ({ id: 'backend-' + fault, count: 2, family: 'backend', fault, unicodeOracle: fault === 'wrong-key' })),
    { id: 'backend-canonical-collision', count: 2, family: 'backend', fault: 'collision', collision: true },
    ...['source', 'restore', 'holder'].map(fault => ({ id: 'barrier-' + fault, count: 2, family: 'barrier', fault })),
    { id: 'lost-ack', count: 250, family: 'lost' },
    { id: 'read-unknown', count: 250, family: 'unknown' },
    ...['unavailable', 'quota'].map(fault => ({ id: 'storage-' + fault, count: 250, family: 'storage', fault })),
    ...['full', 'partial', 'absent'].map(fault => ({ id: 'postgc-' + fault, count: 250, family: 'postgc', fault })),
    { id: 'byte-oversize', count: 230, family: 'bytes' },
    { id: 'backend-count-mirror-receipted', count: 2, family: 'backend', fault: 'count-mirror-receipted' },
    ...['cert-missing-link', 'cert-wrong-ordinal', 'cert-first-wrong', 'cert-members-missing', 'cert-keys-wrong', 'cert-keys-missing']
        .map(fault => ({ id: 'backend-' + fault, count: 2, family: 'backend', fault, route: 'write' })),
    { id: 'backend-cert-duplicate-ordinal', count: 3, family: 'backend', fault: 'cert-duplicate-ordinal', route: 'write' },
    { id: 'backend-cert-count-larger', count: 2, family: 'backend', fault: 'cert-count-larger' },
    ...['borrowed-receipt', 'shared-receipt', 'extra-receipt', 'slot-delete-without-receipt']
        .map(fault => ({ id: 'backend-' + fault, count: 2, family: 'backend', fault })),
    ...['swapped-pointers', 'container-delete', 'row-delete-with-certificate']
        .map(fault => ({ id: 'backend-' + fault, count: 2, family: 'backend', fault, route: 'write' })),
    ...['cross-row-receipt', 'group-one-malformed'].map(fault => ({ id: 'backend-' + fault, count: 2, family: 'backend', fault, route: 'write', group: true })),
    { id: 'replay-after-apply', count: 2, family: 'replay' },
    ...[['control-slot', {}], ['control-prior-restore', { priorRestore: true }], ['control-legacy-fallbacks', { legacyFallbacks: true }],
        ['control-array-container', { arrayContainer: true }], ['control-two-rows', { group: true }], ['control-origins-blocked', { originsBlocked: true }]]
        .map(([id, extra]) => ({ id, count: 2, family: 'control', ...extra })),
    { id: 'legacy-old-shape', count: 2, family: 'legacy', providersDiffer: true }
];
const EXPECTED = CASES.flatMap(scenario => ['native', 'supabase'].map(provider =>
    ({ id: scenario.id, provider, assertions: assertionsFor(scenario, provider) })));
const EXPECTED_ASSERTIONS = EXPECTED.reduce((sum, entry) => sum + entry.assertions.length, 0);
const manifestHash = digest(JSON.stringify(EXPECTED));
const GUARD_WHITESPACE = [0x0009, 0x000A, 0x000B, 0x000C, 0x000D, 0x0020, 0x00A0, 0x1680,
    0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200A,
    0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF];
const GUARD_VECTORS = [
    ...GUARD_WHITESPACE.map(point => ({ id: 'edge-' + point.toString(16), code: String.fromCharCode(point) + 'A' + String.fromCharCode(point),
        key: 'A', badKey: point === 0xFEFF ? 'A\uFEFF' : point === 0x00A0 ? 'A\u00A0' : 'F03_EDGE_' + point.toString(16).toUpperCase() })),
    { id: 'all-js-whitespace', code: GUARD_WHITESPACE.map(point => String.fromCharCode(point)).join('') + 'A'
        + GUARD_WHITESPACE.map(point => String.fromCharCode(point)).reverse().join(''), key: 'A', badKey: 'F03_ALL_JS_WHITESPACE' },
    { id: 'trailing-lf', code: 'A\n', key: 'A', badKey: 'A%0A' },
    { id: 'interior-tab', code: 'A\tB', key: 'A%09B', badKey: 'A%2509B' },
    { id: 'literal-tab-escape', code: 'A%09B', key: 'A%2509B', badKey: 'A%09B' },
    { id: 'interior-lf', code: 'A\nB', key: 'A%0AB', badKey: 'AB' },
    { id: 'interior-cr', code: 'A\rB', key: 'A%0DB', badKey: 'AB' },
    { id: 'interior-vt', code: 'A\vB', key: 'A%0BB', badKey: 'AB' },
    { id: 'interior-ff', code: 'A\fB', key: 'A%0CB', badKey: 'AB' },
    { id: 'interior-nul-del', code: 'A\u0000\u007FB', key: 'A%00%7FB', badKey: 'AB' },
    { id: 'interior-del', code: 'A\u007FB', key: 'A%7FB', badKey: 'AB' },
    { id: 'repeated-code', code: 'AA', key: 'AA', badKey: 'A' },
    { id: 'dot', code: 'A.B', key: 'A%2EB', badKey: 'AXB' },
    { id: 'backslash', code: 'A\\B', key: 'A\\B', badKey: 'AB' },
    { id: 'regex-metacharacters', code: 'A+*?^(){}|\\B', key: 'A+*?^(){}|\\B', badKey: 'AB' },
    { id: 'reserved-percent', code: 'a%.#$[]/b', key: 'A%25%2E%23%24%5B%5D%2FB', badKey: 'A%2E%23%24%5B%5D%2FB' },
    { id: 'unicode-sharp-s', code: 'ß', key: 'SS', badKey: 'ß' },
    { id: 'unicode-turkish-i', code: 'iıİ', key: 'IIİ', badKey: 'III' },
    { id: 'unicode-emoji', code: '😀', key: '😀', badKey: 'F03_OTHER_EMOJI' },
    { id: 'unicode-interior-separators', code: 'a\u2028\u2029\uFEFF\u00A0é', key: 'A\u2028\u2029\uFEFF\u00A0É', badKey: 'AÉ' },
    { id: 'regex-dot-backslash', code: 'A.B\\+*?^(){}|C', key: 'A%2EB\\+*?^(){}|C', badKey: 'AXB\\+*?^(){}|C' },
    { id: 'unicode-mixed', code: 'straße😀/iıİ', key: 'STRASSE😀%2FIIİ', badKey: 'STRASSE😀%2FIII' },
    { id: 'unicode-recent-1c8a', code: '\u1C8A', key: null, badKey: 'F03_OTHER_UNICODE', runtimeKey: true }
];
for (const vector of GUARD_VECTORS) {
    if (FIXED_KEYS.has(vector.code) && FIXED_KEYS.get(vector.code) !== vector.key) throw new Error('Conflicting guard golden');
    FIXED_KEYS.set(vector.code, vector.key);
}
const GUARD_FAMILY = {
    matching: ['seed-proven', 'backend-attempt-reached', 'backend-accepted', 'all-original-effects', 'all-receipt-members', 'money-history-unchanged', 'raw-bypassed-preflight'],
    mismatch: ['seed-proven', 'backend-attempt-reached', 'backend-typed-denial', 'exact-zero-effects', 'money-history-unchanged', 'raw-bypassed-preflight']
};
const GUARD_ENGINE_IDS = ['all-js-whitespace', 'trailing-lf', 'edge-feff', 'edge-a0', 'interior-tab', 'literal-tab-escape',
    'repeated-code', 'regex-dot-backslash', 'reserved-percent', 'unicode-mixed', 'unicode-recent-1c8a', 'interior-del'];
const GUARD_CASES = GUARD_VECTORS.filter(vector => GUARD_ENGINE_IDS.includes(vector.id))
    .flatMap(vector => ['matching', 'mismatch'].map(mode => ({ id: 'guard-' + vector.id + '-' + mode, vector, mode })));
const GUARD_EXPECTED = GUARD_CASES.flatMap(scenario => ['native', 'supabase'].map(provider => ({ id: scenario.id, provider, assertions: GUARD_FAMILY[scenario.mode] })));
let guardManifestHash = null;
function guardCheck(label, condition, detail, fixture = false) {
    const entry = { label, pass: !!condition, ...(!fixture && activeCase ? { caseId: activeCase.id, provider: activeCase.provider } : {}) };
    (fixture ? guardFixtureChecks : guardChecks).push(entry);
    if (!condition) { fail++; console.error('  FAIL  guard ' + label + (detail === undefined ? '' : '\n        ' + JSON.stringify(detail).slice(0, 1600))); }
    if (!condition) throw new Error('Guard assertion failed: ' + label);
}
function verifyGuardConstruction() {
    const file = 'ZoeW/src/domain/barcode-key.ts', absolute = path.join(ROOT, file);
    const { buildSync } = require(path.join(REPO, 'ZoeW/node_modules/esbuild'));
    const built = buildSync({ absWorkingDir: ROOT, stdin: { contents: "export { canonicalBarcodeRegistryKey } from './ZoeW/src/domain/barcode-key';", resolveDir: ROOT },
        bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'error' });
    const actual = { exports: {} };
    require('vm').runInNewContext(built.outputFiles[0].text, { module: actual, exports: actual.exports });
    guardOracle = actual.exports.canonicalBarcodeRegistryKey;
    guardOracleHash = digest(built.outputFiles[0].text); sourceHashes[file] = digest(fs.readFileSync(absolute));
    for (const vector of GUARD_VECTORS.filter(vector => vector.runtimeKey)) { vector.key = guardOracle(vector.code); FIXED_KEYS.set(vector.code, vector.key); }
    guardManifestHash = digest(JSON.stringify({ vectors: GUARD_VECTORS, engineIds: GUARD_ENGINE_IDS, expected: GUARD_EXPECTED }));
    guardCheck('actual-TS-domain-oracle-and-static-goldens', typeof guardOracle === 'function'
        && GUARD_VECTORS.every(vector => guardOracle(vector.code) === vector.key && vector.badKey !== vector.key), undefined, true);
    guardCheck('all-25-JS-edge-whitespace-and-unique-vectors', GUARD_WHITESPACE.length === 25 && new Set(GUARD_WHITESPACE).size === 25
        && GUARD_WHITESPACE.every(point => GUARD_VECTORS.some(vector => vector.id === 'edge-' + point.toString(16)))
        && GUARD_VECTORS.length === 47 && new Set(GUARD_VECTORS.map(vector => vector.id)).size === 47, undefined, true);
    guardCheck('every-golden-and-negative-key-is-legal-SDK-path', GUARD_VECTORS.every(vector => [vector.key, vector.badKey]
        .every(key => typeof key === 'string' && key.length > 0 && !/[.#$\[\]\/\u0000-\u001F\u007F]/.test(key))), undefined, true);
    guardCheck('guard-manifest-separate-and-complete', GUARD_ENGINE_IDS.length === 12 && GUARD_CASES.length === 24 && GUARD_EXPECTED.length === 48
        && new Set(GUARD_EXPECTED.map(entry => entry.provider + ':' + entry.id)).size === 48
        && GUARD_EXPECTED.reduce((sum, entry) => sum + entry.assertions.length, 0) === 312
        && CASES.length >= 40 && EXPECTED.length === 2 * CASES.length && EXPECTED_ASSERTIONS === CASES.reduce((sum, scenario) =>
            sum + assertionsFor(scenario, 'native').length + assertionsFor(scenario, 'supabase').length, 0), undefined, true);
    guardCheck('full-pure-vector-matrix-has-slot-shape-and-legal-seeded-wrong-key', GUARD_VECTORS.every(vector => {
        const { row, seed } = guardFixture({ vector, mode: 'mismatch' }), ops = packet(row, { uid: 'pure-fixture-owner', scope: 'pure-fixture-scope' });
        const original = clone(ops); rekey(ops, '0', vector.badKey);
        const receipt = receiptOp(ops, '0'), certificate = consumptionOp(ops).v;
        return ops.length === packetSize(2) && seed[R][vector.key] === true && seed[R][vector.badKey] === true
            && receipt.v.code === vector.code && receiptOp(original, '0').v.code === vector.code && receipt.v.registryKey === vector.badKey
            && opIndex(ops, R, vector.badKey) !== -1 && opIndex(ops, R, vector.key) === -1 && certificate.keys[vector.badKey] === receipt.v.id
            && !(vector.key in certificate.keys) && ops.filter((op, index) => !equal(op, original[index])).length === 3;
    }), undefined, true);
}
function verifyConstruction() {
    requireCheck('case manifest nonempty, unique, both providers and exact assertion IDs', CASES.length >= 40 && EXPECTED.length === 2 * CASES.length
        && new Set(EXPECTED.map(entry => entry.provider + ':' + entry.id)).size === EXPECTED.length
        && EXPECTED.every(entry => entry.assertions.length > 0 && new Set(entry.assertions).size === entry.assertions.length));
    for (const count of [1, 2, 249, 250, 251]) {
        const row = source(count, 'matched_' + count, CASES.find(item => item.id === 'positive-' + count)), seed = image(row), ops = packet(row, { uid: 'fixture-user', scope: 'fixture-scope' });
        const certificate = consumptionOp(ops, row.id).v;
        requireCheck('fixture N=' + count + ' complete 1+3N+F slot packet and nonempty matching money', ops.length === packetSize(count)
            && ops.filter(op => op.p[0] === T && op.p.length === 4).length === count && ops.filter(op => op.p[0] === T && op.p.length === 3).length === FIELD_COUNT
            && !ops.some(op => op.p[0] === T && op.p.length < 3) && Object.keys(certificate.members).length === count && Object.keys(certificate.keys).length === count
            && certificate.members[certificate.first].o === 0 && Object.values(certificate.members).every(member => receiptOp(ops, Object.keys(certificate.members)
                .find(slot => certificate.members[slot] === member)).v.id === member.id)
            && Object.keys(row.barcodes).length === count && seed[D][DAY].codDollar === 37 && seed[M][MONTH].totalCount === 11);
        const legacy = legacyPacket(row, { uid: 'fixture-user', scope: 'fixture-scope' });
        requireCheck('fixture N=' + count + ' legacy row packet stays 2+2N and equals row conversion', legacy.length === 2 + 2 * count
            && equal(rowShapeOf(ops), legacy));
    }
    requireCheck('fixed independent Unicode trim/reserved-key oracles', expectedKey(UNICODE_CODES[0]) === 'STRASSE😀%2FÉ'
        && expectedKey(UNICODE_CODES[1]) === 'IIİSS%2E%25%24%5B%5D%2F' && expectedKey('ß') === expectedKey('SS'));
    requireCheck('case assertion manifest exact and nonempty', EXPECTED_ASSERTIONS > 212 && EXPECTED.every(entry => entry.assertions.length >= 4));
    const objectSeed = image(source(2, 'matched_2', { unicodeOracle: true })), arraySeed = clone(objectSeed);
    arraySeed[T].matched_2.barcodes = Object.values(arraySeed[T].matched_2.barcodes);
    requireCheck('comparison maps only known numeric barcode container, preserving original Unicode values',
        equal(logicalForComparison(projected(objectSeed)), logicalForComparison(projected(arraySeed)))
        && objectSeed[T].matched_2.barcodes['0'].code === UNICODE_CODES[0]);
}
function report(status, extra = {}) {
    const summary = { status, pass, fail, engineStarted, cases: results, checks: activeChecks, expected: EXPECTED,
        manifestHash, expectedBehaviorAssertions: EXPECTED.reduce((sum, entry) => sum + entry.assertions.length, 0), sourceHashes, bundleHash, nativeResources, timingResults,
        nativeRulesDiagnostics, providerComparisons, infrastructurePrimaryFailure, infrastructureCleanupFailures,
        nativePredicateComponents, ordinarySourceAdmissions,
        guardVectors: { status: guardResults.length === GUARD_EXPECTED.length && guardResults.every(row => row.pass)
                && guardChecks.length === GUARD_EXPECTED.reduce((sum, row) => sum + row.assertions.length, 0)
                && guardFixtureChecks.every(row => row.pass) && guardNativeResources?.closed === true && guardNativeResources?.uncertain === false
                ? 'EXECUTED' : guardEngineStarted ? 'INCOMPLETE' : 'UNRUN',
            vectors: GUARD_VECTORS, engineIds: GUARD_ENGINE_IDS, expected: GUARD_EXPECTED, results: guardResults, checks: guardChecks, fixtureChecks: guardFixtureChecks,
            oracleRuntime: { node: process.version, unicode: process.versions.unicode, recentUnicodeKeySource: 'actual TS canonicalBarcodeRegistryKey' },
            manifestHash: guardManifestHash, oracleBundleHash: guardOracleHash, nativeResources: guardNativeResources, expectedBehaviorAssertions: GUARD_EXPECTED.reduce((sum, entry) => sum + entry.assertions.length, 0),
            actualBehaviorAssertions: guardChecks.length, scope: 'Raw authenticated SDK/RPC synthetic legacy-key guard vectors; independent of client preflight' },
        timingPlan: { counts: TIMING_COUNTS, deadlineMs: WAIT_MS, observationMs: WAIT_MS, phaseMs: TIMING_PHASE_MS, scope: 'nativeRecovery atomic update only; fresh data/app, shared Node/JVM; main40/212 unchanged' }, driverHash: digest(fs.readFileSync(__filename)), ...extra };
    const destination = process.env.F03_PARITY_RESULT;
    if (destination) fs.writeFileSync(path.resolve(destination), JSON.stringify(summary, null, 2) + '\n');
    console.log(JSON.stringify(summary));
    return summary;
}
function memoryStorage() {
    const data = new Map();
    return { get length() { return data.size; }, key: index => [...data.keys()][index] ?? null,
        getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, String(value)),
        removeItem: key => data.delete(key), clear: () => data.clear() };
}
function parseOrigin(raw, manual) {
    if (!raw) throw new Error(manual ? 'Explicit owned emulator origin required for manual run' : 'Emulator origin unavailable');
    const origin = new URL(raw);
    if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.pathname !== '/' || origin.search || origin.hash
        || origin.username || origin.password || !Number.isInteger(Number(origin.port)) || !(Number(origin.port) > 0)) throw new Error('Only owned explicit 127.0.0.1 HTTP origin allowed');
    return origin;
}
const encodePath = node => String(node).split('/').filter(Boolean).map(encodeURIComponent).join('/');
const allowedOrigins = new Set();
// ពិដាន socket ទៅ emulator ដូច browser ពិត (HTTP/1.1 ៖ connection មានកំណត់ក្នុងមួយ host) ៖ App អាន receipt/owner ស្របគ្នា
// រហូត ~៥០០ ➜ agent លំនាំដើមរបស់ Node (maxSockets គ្មានដែន) បើក socket ~៥០០ ក្នុងពេលតែមួយ (CI1159 · CI1160 shard 2 គាំង)
// socket ទំនេររបស់ client ត្រូវបិទមុន server (Node ៖ keepAliveTimeout លំនាំដើម ៥s · agent Node 24 មិនគោរព hint «Keep-Alive: timeout=5»)
// ➜ បើមិនដូច្នោះ ការអានដំបូងនៃករណីបន្ទាប់ (ក្រោយការរៀបចំ fixture ≥ ៥s) យក socket ដែល server ទើបបិទ ➜ ECONNRESET ចៃដន្យ (F03 CI)
const LOOPBACK_IDLE_MS = 2000;
const LOOPBACK_AGENT = new http.Agent({ keepAlive: true, maxSockets: 16, timeout: LOOPBACK_IDLE_MS });
function request(url, init = {}) {
    const target = new URL(url);
    if (!allowedOrigins.has(target.origin) || target.hostname !== '127.0.0.1' || target.protocol !== 'http:') return Promise.reject(new Error('Request escaped owned loopback'));
    return new Promise((resolve, reject) => {
        let finished = false, timer;
        const finish = (error, value) => {
            if (finished) return; finished = true; clearTimeout(timer);
            if (error) reject(error); else resolve(value);
        };
        const req = http.request(target, { method: init.method || 'GET', headers: init.headers || {}, timeout: WAIT_MS, agent: LOOPBACK_AGENT }, response => {
            let body = ''; response.on('data', part => { body += part; });
            response.on('error', error => finish(error));
            response.on('aborted', () => finish(new Error('Owned loopback response aborted')));
            response.on('end', () => {
                try { finish(null, new Response(body || null, { status: response.statusCode, headers: response.headers })); }
                catch (error) { finish(error); }
            });
        });
        timer = setTimeout(() => { const error = new Error('Loopback request timed out'); finish(error); req.destroy(error); }, WAIT_MS);
        req.on('error', error => finish(error)); req.on('timeout', () => { const error = new Error('Loopback request timed out'); finish(error); req.destroy(error); });
        if (init.body !== undefined) req.write(init.body); req.end();
    });
}
function journalRows() {
    const out = [];
    const storage = window.localStorage;
    for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (!key?.startsWith('zoew_connection_writes_v1:')) continue;
        const text = storage.getItem(key);
        try { out.push({ key, row: JSON.parse(text) }); } catch (error) { throw new Error('Malformed retained journal in fixture'); }
    }
    return out;
}
function originalJournal(sourceId) {
    return journalRows().find(entry => entry.row.ops?.some(op => op.p?.[0] === T && op.p[1] === sourceId));
}
function intentIdentity(entry) {
    return entry && { key: entry.key, opId: entry.row.opId, ops: entry.row.ops, hash: entry.row.hash ?? null, purgeHash: entry.row.purgeHash ?? null,
        scope: entry.row.scope, topic: entry.row.topic, writeProtocol: entry.row.writeProtocol ?? null };
}
function installStorageFault(kind, counters) {
    const oldWindow = Object.getOwnPropertyDescriptor(window, 'localStorage');
    const oldGlobal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const real = window.localStorage;
    const forwarded = { get length() { return real.length; }, key: index => real.key(index), getItem: key => real.getItem(key),
        removeItem: key => real.removeItem(key), clear: () => real.clear(), setItem: (key, value) => {
            if (String(key).startsWith('zoew_connection_writes_v1:')) { counters.storageFailures++; throw new DOMException('Synthetic quota', 'QuotaExceededError'); }
            return real.setItem(key, value);
        } };
    const getter = () => { if (kind === 'unavailable') { counters.storageFailures++; throw new Error('Synthetic storage unavailable'); } return forwarded; };
    Object.defineProperty(window, 'localStorage', { configurable: true, get: getter });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: getter });
    return () => {
        if (oldWindow) Object.defineProperty(window, 'localStorage', oldWindow); else delete window.localStorage;
        if (oldGlobal) Object.defineProperty(globalThis, 'localStorage', oldGlobal); else delete globalThis.localStorage;
    };
}
function physicalWriteEvidence(updates, physical, binding) {
    if (!updates || typeof updates !== 'object' || Array.isArray(updates) || !Object.keys(updates).length
        || physical !== null && (typeof physical !== 'object' || Array.isArray(physical))) return { status: 'UNAVAILABLE', reason: 'invalid-physical-shape' };
    const observed = {}, paths = Object.keys(updates), receiptPath = W + '/' + binding?.opId;
    const captured = updates[receiptPath], exactKeys = value => value && typeof value === 'object' && !Array.isArray(value)
        && equal(Object.keys(value).sort(), ['at', 'hash', 'uid']);
    if (!/^native_[a-f0-9]{32}$/.test(binding?.opId) || typeof binding?.uid !== 'string' || !/^[a-f0-9]{64}$/.test(binding?.hash)
        || paths.filter(key => key.startsWith(W + '/')).length !== 1 || !exactKeys(captured) || captured.uid !== binding.uid || captured.hash !== binding.hash
        || !equal(captured.at, { '.sv': 'timestamp' })) return { status: 'UNAVAILABLE', reason: 'invalid-original-transport-binding' };
    let matchedPaths = 0, originalMatchedPaths = 0;
    for (const key of paths) {
        const parts = key.split('/');
        if (parts.some(part => !part)) return { status: 'UNAVAILABLE', reason: 'invalid-captured-path' };
        let value = physical;
        for (const part of parts) value = value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, part) ? value[part] : null;
        observed[key] = value ?? null;
        if (rtdbEqual(updates[key], observed[key])) { matchedPaths++; if (key !== receiptPath) originalMatchedPaths++; }
    }
    const receipt = observed[receiptPath], receiptShape = exactKeys(receipt), uidHashBound = receipt?.uid === binding.uid && receipt?.hash === binding.hash;
    const timestampResolved = Number.isSafeInteger(receipt?.at) && receipt.at > 0;
    const transportMatched = receiptShape && uidHashBound && timestampResolved;
    const semanticMatchedPaths = originalMatchedPaths + (transportMatched ? 1 : 0), originalPaths = paths.length - 1;
    return { status: 'OBSERVED', effects: semanticMatchedPaths === paths.length ? 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT' : semanticMatchedPaths ? 'MIXED' : 'NONE_MATCHED',
        totalPaths: paths.length, matchedPaths, unmatchedPaths: paths.length - matchedPaths, rootAbsent: physical === null,
        originalEffects: { totalPaths: originalPaths, matchedPaths: originalMatchedPaths, unmatchedPaths: originalPaths - originalMatchedPaths },
        transportReceipt: { status: transportMatched ? 'MATCHED_RESOLVED_TIMESTAMP' : receipt === null ? 'MISSING' : 'MISMATCH',
            exactShape: !!receiptShape, uidHashBound, timestampResolved, originalOpIdBound: true },
        semanticMatchedPaths, semanticUnmatchedPaths: paths.length - semanticMatchedPaths,
        expectedPatchHash: digest(JSON.stringify(updates)), observedPathsHash: digest(JSON.stringify(observed)), physicalRootHash: digest(JSON.stringify(physical)),
        meaning: 'Read snapshot only; original effects exact, bound transport timestamp server-resolved; literal wire hashes remain distinct; no completion, NOT_APPLIED, replay or lease release authorized' };
}
function endNativeFixtureOwner(api, client, trace) {
    const state = api?.firebaseState;
    if (!client || !state || state.db !== client.db || state.fb !== client.sdk || state.auth !== client.auth) return null;
    const probe = state.dbLivenessProbe;
    state.authGeneration++; state.infoListenerGeneration++;
    state.isDatabaseConnected = false; state.hasEverConnectedToDatabase = false;
    let cancelledTimers = 0;
    for (const key of ['reconnectWatchdogTimer', 'infoListenerRecoveryTimer']) {
        if (state[key]) { clearTimeout(state[key]); state[key] = null; cancelledTimers++; }
    }
    state.reconnectWatchdogAttempt = 0; state.infoListenerRecoveryAttempt = 0;
    trace.note('fixture-owner-ended', { cancelledTimers });
    return probe;
}
class NativeWireTrace {
    constructor(base, namespace, clock = () => process.hrtime.bigint()) {
        this.base = base; this.namespace = namespace; this.clock = clock; this.started = clock();
        const wallUtc = new Date().toISOString();
        this.timeAnchor = { wallUtc, monotonicBeforeMs: 0, monotonicAfterMs: Number(clock() - this.started) / 1e6 };
        this.events = []; this.sockets = []; this.connections = 0; this.observerErrors = 0; this.droppedEvents = 0;
    }
    safely(run) { try { return run(); } catch (_) { this.observerErrors++; } }
    note(phase, detail = {}) {
        this.safely(() => {
            if (this.events.length >= 128) { this.droppedEvents++; return; }
            const memory = process.memoryUsage();
            this.events.push({ phase, ms: Number(this.clock() - this.started) / 1e6, heapUsed: memory.heapUsed, rss: memory.rss, ...detail });
        });
    }
    owns(url) {
        try {
            const value = new URL(url);
            return value.protocol === 'ws:' && value.hostname === '127.0.0.1' && value.port === this.base.port
                && value.searchParams.get('ns') === this.namespace && !value.username && !value.password;
        } catch (_) { return false; }
    }
    attach(socket, url) {
        if (!this.owns(url)) return socket;
        this.safely(() => {
            if (this.connections >= 128) { this.note('trace-connection-limit'); return; }
            const connection = ++this.connections, requests = new Map();
            const state = { connection, sentFrames: 0, receivedFrames: 0, sentMessages: 0, receivedMessages: 0, arrivedFrames: 0, arrivedMessages: 0, sendReturnedFalse: 0, awaitingMergeAcks: 0, closed: false };
            this.sockets.push(state);
            const stream = direction => {
                let parts = [], expected = 0, bytes = 0, disabled = false;
                return frame => this.safely(() => {
                    if (disabled || typeof frame !== 'string') return;
                    state[direction === 'sent' ? 'sentFrames' : direction === 'arrived' ? 'arrivedFrames' : 'receivedFrames']++;
                    if (!expected && frame.length <= 6 && /^\d+$/.test(frame)) {
                        expected = Number(frame);
                        if (expected === 0) return;
                        if (expected > 1024) { disabled = true; this.note('trace-frame-limit', { connection, direction }); }
                        return;
                    }
                    if (!expected) expected = 1;
                    bytes += Buffer.byteLength(frame, 'utf8');
                    if (bytes > LIMIT + 65536) { disabled = true; parts = []; this.note('trace-byte-limit', { connection, direction }); return; }
                    parts.push(frame);
                    if (parts.length !== expected) return;
                    const text = parts.join(''), frames = expected, utf8 = bytes;
                    parts = []; expected = 0; bytes = 0;
                    state[direction === 'sent' ? 'sentMessages' : direction === 'arrived' ? 'arrivedMessages' : 'receivedMessages']++;
                    const message = JSON.parse(text), data = message?.t === 'd' ? message.d : null;
                    if (!data || !Number.isSafeInteger(data.r) || data.r < 1) return;
                    if (direction === 'sent' && data.a === 'm' && data.b && data.b.d && typeof data.b.d === 'object' && !Array.isArray(data.b.d)) {
                        const metadata = { request: data.r, paths: Object.keys(data.b.d).length,
                            patchUtf8: Buffer.byteLength(JSON.stringify(data.b.d), 'utf8'), patchHash: digest(JSON.stringify(data.b.d)) };
                        if (requests.size >= 128) { this.note('trace-request-limit', { connection }); return; }
                        requests.set(data.r, metadata); state.awaitingMergeAcks = requests.size;
                        this.note('merge-send-returned', { connection, frames, envelopeUtf8: utf8, root: data.b.p === '/', ...metadata });
                    } else if (direction !== 'sent' && requests.has(data.r)) {
                        const metadata = requests.get(data.r);
                        if (direction === 'received') { requests.delete(data.r); state.awaitingMergeAcks = requests.size; }
                        const status = ['ok', 'permission_denied', 'datastale', 'too_big', 'unavailable', 'internal_error'].includes(data.b?.s) ? data.b.s : 'other';
                        this.note(direction === 'arrived' ? 'merge-ack-frame-arrived' : 'merge-ack-observed', { connection, request: data.r, status, patchHash: metadata.patchHash });
                    }
                });
            };
            const outgoing = stream('sent'), incoming = stream('received'), arrived = stream('arrived'), send = socket.send;
            socket.send = function (...args) {
                let value;
                try { value = send.apply(this, args); }
                catch (error) { thisTrace.safely(() => thisTrace.note('socket-send-threw', { connection })); throw error; }
                thisTrace.safely(() => { if (value === false) state.sendReturnedFalse++; outgoing(args[0]); });
                return value;
            };
            const thisTrace = this;
            socket.on('data', frame => this.safely(() => arrived(frame)));
            socket.addEventListener('message', event => this.safely(() => incoming(event.data)));
            socket.addEventListener('close', () => this.safely(() => { state.closed = true; this.note('socket-closed', { connection, awaitingMergeAcks: requests.size }); }));
            this.note('socket-observer-attached', { connection });
        });
        return socket;
    }
    summary() {
        return { timeAnchor: { ...this.timeAnchor }, events: this.events.slice(), sockets: this.sockets.map(value => ({ ...value })), connections: this.connections, observerErrors: this.observerErrors, droppedEvents: this.droppedEvents,
            meaning: 'send-returned is Faye invocation, not server commit; frame-arrived is Faye data before SDK handler, observed is after SDK handler; neither is independent effect proof' };
    }
}
function verifyNativeTrace() {
    const base = new URL('http://127.0.0.1:9000'), ns = 'demo-f03-purge-trace', url = 'ws://127.0.0.1:9000/.ws?ns=' + ns;
    let ticks = 0n;
    const trace = new NativeWireTrace(base, ns, () => ++ticks);
    const socket = () => {
        const listeners = {}, calls = [];
        return { calls, send(...args) { calls.push({ receiver: this, args }); return false; },
            on(name, fn) { listeners[name] = fn; }, addEventListener(name, fn) { listeners[name] = fn; }, emit(name, data) { listeners[name]?.(data); } };
    };
    const client = socket();
    const foreign = socket(), originalSend = foreign.send; trace.attach(foreign, url.replace(ns, ns + '-other'));
    requireCheck('trace ignores foreign namespace and non-loopback origin', foreign.send === originalSend
        && !trace.owns(url.replace('127.0.0.1', 'localhost')) && !trace.owns(url.replace('ws:', 'wss:')));
    trace.attach(client, url);
    const patch = { 'synthetic/a': null, 'synthetic/b': { safe: '漢' } };
    const merge = JSON.stringify({ t: 'd', d: { r: 7, a: 'm', b: { p: '/', d: patch } } });
    const first = merge.slice(0, 11), second = merge.slice(11);
    const extra = { synthetic: true };
    const sent = [client.send('2'), client.send(first, extra), client.send(second)];
    requireCheck('trace forwards exact frame identities, receiver, order and false returns', sent.every(value => value === false)
        && client.calls.length === 3 && client.calls[0].args[0] === '2' && client.calls[1].args[0] === first
        && client.calls[1].args[1] === extra && client.calls[2].args[0] === second && client.calls.every(call => call.receiver === client));
    const sendEvent = trace.events.find(event => event.phase === 'merge-send-returned');
    requireCheck('trace reconstructs fragmented merge with exact structural hash', sendEvent?.frames === 2 && sendEvent.paths === 2
        && sendEvent.patchHash === digest(JSON.stringify(patch)) && sendEvent.patchUtf8 === Buffer.byteLength(JSON.stringify(patch), 'utf8'));
    const auth = JSON.stringify({ t: 'd', d: { r: 8, a: 'auth', b: { cred: 'SECRET_AUTH_TOKEN' } } });
    client.send('2'); client.send(auth.slice(0, 13)); client.send(auth.slice(13)); client.emit('message', { data: JSON.stringify({ t: 'd', d: { r: 8, b: { s: 'SECRET_STATUS', d: 'SECRET_AUTH_REPLY' } } }) });
    requireCheck('trace ignores auth ACK while an original merge remains pending', trace.sockets[0].awaitingMergeAcks === 1
        && !trace.events.some(event => event.phase === 'merge-ack-observed'));
    const other = socket(); trace.attach(other, url);
    const ack = JSON.stringify({ t: 'd', d: { r: 7, b: { s: 'ok', d: 'SECRET_ACK_BODY' } } });
    other.emit('message', { data: ack });
    requireCheck('trace does not correlate ACK across connections', !trace.events.some(event => event.phase === 'merge-ack-observed'));
    client.emit('data', '2'); client.emit('data', ack.slice(0, 9)); client.emit('data', ack.slice(9));
    const arrivedEvent = trace.events.find(event => event.phase === 'merge-ack-frame-arrived');
    requireCheck('trace early Faye frame boundary retains matching request before SDK message handler', arrivedEvent?.request === 7
        && arrivedEvent.patchHash === sendEvent.patchHash && !trace.events.some(event => event.phase === 'merge-ack-observed'));
    client.emit('message', { data: '2' }); client.emit('message', { data: ack.slice(0, 9) }); client.emit('message', { data: ack.slice(9) });
    const ackEvent = trace.events.find(event => event.phase === 'merge-ack-observed');
    requireCheck('trace correlates fragmented ACK only to its connection and request', ackEvent?.connection === sendEvent.connection
        && ackEvent.request === 7 && ackEvent.patchHash === sendEvent.patchHash && ackEvent.status === 'ok');
    requireCheck('trace early and post SDK ACK boundaries correlate without consuming proof early', arrivedEvent.connection === ackEvent.connection
        && arrivedEvent.request === ackEvent.request && arrivedEvent.ms < ackEvent.ms && trace.sockets[0].awaitingMergeAcks === 0);
    requireCheck('trace excludes auth, payload values and ACK bodies from retained output', !/SECRET_|synthetic\/|漢|cred/.test(JSON.stringify(trace.summary())));
    client.send('not-json'); client.send('0');
    requireCheck('trace malformed observer input cannot throw into SDK dispatch', trace.observerErrors === 1 && client.calls.length === 8);
    const boom = new Error('SECRET_SDK_ERROR'), throwing = socket(); throwing.send = () => { throw boom; }; trace.attach(throwing, url);
    let observed; try { throwing.send(merge); } catch (error) { observed = error; }
    requireCheck('trace preserves original SDK send exception identity without message retention', observed === boom && !JSON.stringify(trace.summary()).includes(boom.message));
    const broken = new NativeWireTrace(base, ns), safe = socket(); broken.attach(safe, url); broken.note = () => { throw new Error('observer only'); };
    requireCheck('trace observer failure preserves original send result', safe.send(merge) === false && broken.observerErrors === 1);
    const capped = new NativeWireTrace(base, ns), busy = socket(); capped.attach(busy, url);
    for (let request = 1; request <= 256; request++) busy.send(JSON.stringify({ t: 'd', d: { r: request, a: 'm', b: { p: '/', d: patch } } }));
    requireCheck('trace bounds retained events and pending merge metadata independently', capped.events.length === 128 && capped.droppedEvents > 0
        && capped.sockets[0].awaitingMergeAcks === 128 && busy.calls.length === 256);
    const limited = new NativeWireTrace(base, ns), huge = socket(); limited.attach(huge, url); huge.send('1025'); huge.send(merge);
    requireCheck('trace fragmented-message cap cannot block or mutate transport', huge.calls.length === 2 && limited.events.some(event => event.phase === 'trace-frame-limit')
        && !limited.events.some(event => event.phase === 'merge-send-returned'));
    requireCheck('trace times are monotonic and helper has no pending task or timer', trace.events.every((event, index) => !index || event.ms >= trace.events[index - 1].ms)
        && !('tasks' in trace) && !('timer' in trace));
}
async function bootstrap(base) {
    const deps = path.join(REPO, 'ZoeW/node_modules');
    const { Window } = await import(pathToFileURL(path.join(deps, 'happy-dom/lib/index.js')).href);
    const dom = new Window({ url: 'https://f03-parity-fixture.invalid' });
    for (const name of ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'HTMLElement', 'HTMLInputElement',
        'HTMLVideoElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLTextAreaElement', 'MutationObserver', 'CustomEvent',
        'FileReader', 'Image', 'Node', 'Element', 'Event', 'DOMException']) {
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: name === 'window' ? dom : dom[name] });
    }
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
    globalThis.requestAnimationFrame = dom.requestAnimationFrame.bind(dom);
    globalThis.cancelAnimationFrame = dom.cancelAnimationFrame.bind(dom);
    globalThis.confirm = () => true;
    const websocket = require(require.resolve('faye-websocket', { paths: [deps] })), OriginalClient = websocket.Client, wireTraces = new Map();
    websocket.Client = function (url, protocols, options) {
        const target = new URL(url), copy = { ...options };
        if (target.protocol === 'ws:' && target.hostname === '127.0.0.1' && target.port === base.port) delete copy.proxy;
        const socket = new OriginalClient(url, protocols, copy);
        const trace = wireTraces.get(target.searchParams.get('ns'));
        if (trace) trace.attach(socket, url);
        return socket;
    };
    const { buildSync } = require(path.join(deps, 'esbuild'));
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'zoe-f03-parity-'));
    const built = path.join(scratch, 'actual-source.cjs');
    const exports = [
        "import { connectAppCalls } from './ZoeW/src/app/lifecycle/app-calls'; connectAppCalls();",
        "export { purgeTrashWithRegistry } from './ZoeW/src/services/registry-purge';",
        "export { withTransactionOutcomeResolution } from './ZoeW/src/services/tx-outcome';",
        "export { nativeWriteRecoveryState } from './ZoeW/src/services/native-write-recovery';",
        "export { createSupabaseSdk } from './ZoeW/src/services/supabase-sdk';",
        "export { acceptLocalAuthSession } from './ZoeW/src/core/local-logout-intent';",
        "export { loginBackendScope } from './ZoeW/src/core/backend-scope';",
        "export { createSupabaseTransport } from './ZoeW/src/services/supabase-transport';",
        "export { SB_OPS_PER_WRITE } from './ZoeW/src/services/supabase-rtdb';",
        "export { boundedRegistryPurgeIntent, registryPurgeIntent, registryPurgeBindingHash, registryPurgeReceiptMatches } from './ZoeW/src/domain/registry-purge-proof';",
        ...(fs.existsSync(path.join(ROOT, 'ZoeW/src/domain/unproven-write.ts')) ? ["export { unprovenWriteOwner } from './ZoeW/src/domain/unproven-write';"] : []),
        "export { liveShopScope } from './ZoeW/src/core/shop-scope';",
        "export { firebaseState, dataState } from './ZoeW/src/core/state';"
    ].join('\n');
    buildSync({ absWorkingDir: ROOT, stdin: { contents: exports, resolveDir: ROOT }, bundle: true, platform: 'node', format: 'cjs',
        outfile: built, logLevel: 'error', define: { 'import.meta.env': '{}' } });
    const api = require(built);
    bundleHash = digest(fs.readFileSync(built));
    requireCheck('generic Supabase limit remains exactly500', api.SB_OPS_PER_WRITE === 500);
    const firebaseApp = require(path.join(deps, 'firebase/app'));
    const database = require(path.join(deps, 'firebase/database'));
    const { createMockUserToken } = require(path.join(deps, '@firebase/util'));
    return { api, database, firebaseApp, createMockUserToken, scratch, wireTraces, restore: async () => { websocket.Client = OriginalClient; if (typeof dom.happyDOM?.abort === 'function') await dom.happyDOM.abort(); } };
}
function activate(api, client) {
    Object.assign(api.firebaseState, { db: client.db, fb: client.sdk, auth: client.auth, firebaseConfig: client.app.options,
        isInitializingFirebase: false, isDatabaseInitialized: true, firebaseSdkUnavailable: false, isDatabaseConnected: true,
        hasEverConnectedToDatabase: true, serverClockTrusted: true, serverTimeOffsetMs: 0, sessionExpiryCheck: 'live', authLoginOperation: null });
    Object.assign(api.dataState, { scanHistory: [], deletedItems: [], dailyRevenueData: {}, monthlyRevenueData: {},
        dailyPickupData: {}, dailyCollectedData: {} });
    window.localStorage.setItem('zoew_firebase_config', JSON.stringify(client.app.options));
    if (!api.acceptLocalAuthSession(client.auth, api.loginBackendScope(client.app.options), client.auth.currentUser)) throw new Error('Synthetic SDK actor was not locally accepted');
    if (typeof client.sdk.resumeAcceptedSession === 'function' && !client.sdk.resumeAcceptedSession(client.auth)) throw new Error('Synthetic SDK accepted actor did not resume');
}
function stats() {
    return { executeRequests: 0, commits: 0, backendAttempts: 0, dropped: 0, deniedReads: 0, storageFailures: 0, captures: [] };
}
function capture(statsValue, sourceId, args) {
    const entry = originalJournal(sourceId);
    if (!entry) throw new Error('Complete original journal missing before dispatch');
    statsValue.captures.push({ journal: clone(entry), args: clone(args) });
}
class NativeNamespace {
    constructor(base, transport = request) {
        const { emuNamespace } = require(path.join(REPO, 'tools/audit-tools/emu/ns.js'));
        this.base = base; this.ns = emuNamespace('demo-f03-purge'); this.active = null; this.transport = transport;
        this.canonicalLoads = 0; this.cleanupRuleWrites = 0; this.beforeEmpty = 0; this.afterEmpty = 0;
        this.uncertain = false; this.closed = false; this.requests = new Set();
    }
    send(target, init) {
        const task = Promise.resolve().then(() => this.transport(target, init)); this.requests.add(task);
        const settled = () => this.requests.delete(task); task.then(settled, settled); return task;
    }
    async owner(node = '', method = 'GET', value) {
        const target = new URL(this.base.origin + '/' + encodePath(node) + '.json'); target.searchParams.set('ns', this.ns);
        if (!/^demo-f03-purge-[a-z0-9-]+$/.test(this.ns) || target.searchParams.get('ns') !== this.ns) throw new Error('Unowned namespace');
        try {
            const response = await this.send(target, { method, headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' },
                ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
            const text = await response.text();
            if (!response.ok) throw new Error('Owned native fixture HTTP ' + response.status);
            return text ? JSON.parse(text) : null;
        } catch (error) { if (method !== 'GET') this.uncertain = true; throw error; }
    }
    async rules(body, cleanup) {
        const target = new URL(this.base.origin + '/.settings/rules.json'); target.searchParams.set('ns', this.ns);
        const diagnostic = { phase: cleanup ? 'cleanup-rules' : 'canonical-rules', httpStatus: null, bodyStatus: 'UNAVAILABLE', bodyOutcome: 'UNKNOWN', parserError: null };
        nativeRulesDiagnostics.push(diagnostic);
        try {
            await bounded((async () => {
                const response = await this.send(target, { method: 'PUT', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body });
                diagnostic.httpStatus = response.status;
                if (response.status === 200) { diagnostic.bodyStatus = 'NOT_NEEDED'; diagnostic.bodyOutcome = 'NOT_NEEDED'; return; }
                diagnostic.bodyStatus = 'READ_PENDING';
                let text;
                try { text = await response.text(); }
                catch (_) { diagnostic.bodyStatus = 'READ_FAILED'; throw new Error('Owned native fixture rules HTTP ' + response.status + '; parser response unreadable'); }
                Object.assign(diagnostic, rulesParserDiagnostic(text));
                throw new Error('Owned native fixture rules HTTP ' + response.status + '; ' + (diagnostic.parserError ?? diagnostic.bodyStatus));
            })(), 'owned native rules PUT and rejection body');
            if (cleanup) this.cleanupRuleWrites++; else this.canonicalLoads++;
        } catch (error) {
            this.uncertain = true;
            if (failureText(error).startsWith('Timed out:')) diagnostic.bodyStatus = 'DEADLINE';
            throw error;
        }
    }
    async start() {
        if (this.canonicalLoads || this.closed) throw new Error('Native namespace already initialized');
        await this.rules(fs.readFileSync(path.join(ROOT, 'firebase-database.rules.json'), 'utf8'), false);
    }
    async acquire(provider) {
        if (this.active || this.closed || this.uncertain || this.canonicalLoads !== 1) throw new Error('Native namespace is not available');
        this.active = provider;
        if (await this.owner() !== null) { this.uncertain = true; throw new Error('Native namespace was not empty before seed'); }
        this.beforeEmpty++;
    }
    async release(provider) {
        if (this.active !== provider || this.uncertain || this.requests.size || provider.tasks.size || provider.startedTasks !== provider.settledTasks
            || provider.client || provider.pendingApp) throw new Error('Native namespace release without quiescence');
        await this.owner('', 'DELETE');
        if (await this.owner() !== null) { this.uncertain = true; throw new Error('Native namespace was not empty after cleanup'); }
        if (this.uncertain) throw new Error('Native namespace became uncertain during cleanup');
        this.afterEmpty++; this.active = null;
    }
    async close() {
        if (this.active || this.uncertain || this.requests.size) throw new Error('Native namespace cleanup incomplete; original work not quiescent');
        if (!this.canonicalLoads) return;
        await this.rules(JSON.stringify({ rules: { '.read': false, '.write': false } }), true);
        await this.owner('', 'DELETE');
        if (await this.owner() !== null) throw new Error('Native namespace final cleanup not empty');
        if (this.uncertain) throw new Error('Native namespace became uncertain during final cleanup');
        this.closed = true;
    }
    resourceReport() {
        return { namespace: this.ns, canonicalLoads: this.canonicalLoads, cleanupRuleWrites: this.cleanupRuleWrites,
            beforeEmpty: this.beforeEmpty, afterEmpty: this.afterEmpty, active: !!this.active, uncertain: this.uncertain,
            pendingRequests: this.requests.size, closed: this.closed };
    }
}
class NativeProvider {
    constructor(runtime, namespace, scenario, row) {
        this.kind = 'native'; this.runtime = runtime; this.namespace = namespace; this.base = namespace.base; this.row = row; this.scenario = scenario;
        this.trace = new NativeWireTrace(this.base, namespace.ns);
        this.uid = 'f03-native-owner'; this.stats = stats(); this.faults = {}; this.client = null; this.serial = 0; this.retired = [];
        this.ns = namespace.ns; this.endpoint = this.base.origin + '/?ns=' + this.ns;
        this.tasks = new Set(); this.taskLabels = new Map(); this.startedTasks = 0; this.settledTasks = 0; this.closing = false; this.clientEpoch = 0;
        for (const name of ['setup', 'owner', 'guardFetch', 'open', 'purge', 'retry', 'patch', 'rawBackend']) {
            const original = this[name].bind(this);
            this[name] = (...args) => this.track(name, () => original(...args));
        }
    }
    assertOpen(epoch) {
        if (this.closing || epoch !== undefined && epoch !== this.clientEpoch) throw new Error('Native fixture dispatch after client close');
    }
    track(label, run) {
        const task = Promise.resolve().then(() => { this.assertOpen(); return run(); });
        this.startedTasks++; this.tasks.add(task); this.taskLabels.set(task, label);
        const settled = () => { this.tasks.delete(task); this.taskLabels.delete(task); this.settledTasks++; };
        task.then(settled, settled);
        return task;
    }
    async sdkWrite(ref, updates, epoch) {
        this.assertOpen(epoch);
        this.trace.safely(() => this.trace.note('raw-sdk-update-call', { paths: Object.keys(updates).length,
            patchUtf8: Buffer.byteLength(JSON.stringify(updates), 'utf8'), patchHash: digest(JSON.stringify(updates)) }));
        try {
            const pending = this.runtime.database.update(ref, updates);
            this.trace.note('raw-sdk-update-returned');
            const out = await pending; this.trace.note('raw-sdk-update-resolved'); return out;
        }
        catch (error) {
            this.trace.note('raw-sdk-update-rejected', { permissionDenied: error?.code === 'PERMISSION_DENIED', ...failureMetadata(error) });
            if (error?.code !== 'PERMISSION_DENIED') this.namespace.uncertain = true;
            throw error;
        }
    }
    async quiesce() {
        const deadline = Date.now() + WAIT_MS;
        while (this.tasks.size) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error('Native fixture original tasks did not quiesce');
            await bounded(Promise.allSettled([...this.tasks]), 'native original task quiescence', remaining);
        }
    }
    resourceReport() {
        return { started: this.startedTasks, settled: this.settledTasks, pending: this.tasks.size,
            pendingKinds: [...this.taskLabels.values()],
            closing: this.closing, activeApp: !!this.client, pendingApp: !!this.pendingApp, ...this.namespace.resourceReport() };
    }
    async failureEvidence(budget = WAIT_MS, originalRejected = false) {
        const capture = this.stats.captures.at(-1), pending = () => [...this.taskLabels.values()].includes('database-update');
        const wasPending = pending();
        if (!capture?.args || !wasPending && originalRejected !== true) return null;
        const epoch = this.clientEpoch;
        if (this.closing || this.namespace.active !== this) return { attempted: false, status: 'UNAVAILABLE', reason: 'inactive-owner' };
        try {
            const updates = clone(capture.args), opId = capture.journal?.row?.opId;
            const binding = Object.freeze({ opId, uid: this.uid, hash: capture.journal?.row?.hash });
            if (typeof opId !== 'string' || !Object.prototype.hasOwnProperty.call(updates, W + '/' + opId)
                || updates[W + '/' + opId] === null) return { attempted: false, status: 'UNAVAILABLE', reason: 'missing-original-receipt-capture' };
            this.trace.note('failure-read-start', { paths: Object.keys(updates).length, patchHash: digest(JSON.stringify(updates)) });
            const physical = await bounded(this.owner(), 'native failure read-only evidence', Math.min(budget, WAIT_MS));
            if (this.closing || this.namespace.active !== this || this.clientEpoch !== epoch) {
                this.trace.note('failure-read-unavailable');
                return { attempted: true, status: 'UNAVAILABLE', reason: 'owner-changed' };
            }
            const evidence = physicalWriteEvidence(updates, physical, binding);
            this.trace.note('failure-read-finished', { status: evidence.status, totalPaths: evidence.totalPaths ?? null, matchedPaths: evidence.matchedPaths ?? null });
            return { attempted: true, sdkPendingAtReadStart: wasPending, originalRejected: originalRejected === true, sdkPendingAtReadEnd: pending(), ...evidence };
        } catch (_) {
            this.trace.note('failure-read-unavailable');
            return { attempted: true, status: 'UNAVAILABLE', reason: 'read-unavailable', sdkPendingAtReadEnd: pending() };
        }
    }
    async owner(node = '', method = 'GET', value) {
        if (this.namespace.active !== this) throw new Error('Native fixture does not own namespace');
        return this.namespace.owner(node, method, value);
    }
    async setup(seed) {
        await this.namespace.acquire(this); this.assertOpen();
        this.runtime.wireTraces?.set(this.ns, this.trace);
        await this.owner('', 'PUT', seed); this.assertOpen(); await this.open();
    }
    guardFetch(url, init, epoch = this.clientEpoch) {
        this.assertOpen(epoch);
        if (String(init?.method || 'GET').toUpperCase() !== 'GET' || init?.body !== undefined) return Promise.reject(new Error('Native proof fetch must be read-only'));
        const target = new URL(String(url));
        if (target.origin !== this.base.origin || target.searchParams.get('ns') !== this.ns) return Promise.reject(new Error('Native proof read escaped namespace'));
        if (this.faults.denyProof && [P, W].some(root => target.pathname.startsWith('/' + root + '/'))) {
            this.stats.deniedReads++; return Promise.resolve(new Response(JSON.stringify({ error: 'synthetic proof READ unavailable' }), { status: 403 }));
        }
        return request(target, init);
    }
    async open() {
        const { api, database, firebaseApp, createMockUserToken } = this.runtime;
        this.assertOpen(); const epoch = ++this.clientEpoch;
        globalThis.fetch = (url, init) => this.guardFetch(url, init, epoch);
        const app = firebaseApp.initializeApp({ projectId: 'demo-f03-purge', databaseURL: this.endpoint }, this.ns + '-' + (++this.serial));
        this.pendingApp = { app, close: () => firebaseApp.deleteApp(app) };
        const db = database.getDatabase(app);
        database.connectDatabaseEmulator(db, '127.0.0.1', Number(this.base.port), { mockUserToken: { sub: this.uid, user_id: this.uid } });
        const token = createMockUserToken({ sub: this.uid, user_id: this.uid }, 'demo-f03-purge');
        const auth = { app, currentUser: { uid: this.uid, getIdToken: async () => token } };
        const raw = { ...database, getAuth: () => auth, getDatabase: () => db, deleteApp: firebaseApp.deleteApp,
            get: ref => this.track('sdk-get', () => { this.assertOpen(epoch); return database.get(ref); }),
            update: (ref, updates) => this.track('sdk-update', async () => {
                this.assertOpen(epoch);
                const isPurge = Object.keys(updates).some(key => key.startsWith(P + '/'));
                if (this.ordinaryAdmissionObserver) this.ordinaryAdmissionObserver.native.push({ updates: clone(updates), journal: clone(originalJournal(this.row.id) ?? null) });
                if (isPurge) {
                    this.stats.executeRequests++; capture(this.stats, this.row.id, updates);
                    this.trace.safely(() => {
                        const journal = this.stats.captures.at(-1)?.journal?.row;
                        this.trace.note('purge-wrapper-entered', { logicalOps: journal?.ops?.length ?? null,
                            opId: /^native_[a-f0-9]{32}$/.test(journal?.opId) ? journal.opId : null,
                            journalHash: /^[a-f0-9]{64}$/.test(journal?.hash) ? journal.hash : null });
                    });
                    const target = new URL(String(ref));
                    if (target.hostname !== '127.0.0.1' || Number(target.port) !== Number(this.base.port)) throw new Error('Native SDK escaped owned origin');
                    this.stats.lastWireBytes = Buffer.byteLength(JSON.stringify(updates), 'utf8');
                    if (this.beforePurge) { const action = this.beforePurge; this.beforePurge = null; await action(); }
                }
                this.assertOpen(epoch);
                const out = await this.track('database-update', () => this.sdkWrite(ref, updates, epoch));
                if (isPurge) {
                    this.stats.commits++;
                    if (this.faults.drop) {
                        this.faults.drop = false; this.stats.dropped++;
                        this.faults.denyProof = !!this.faults.denyAfterDrop;
                        throw new Error('Synthetic lost ACK after canonical native commit');
                    }
                }
                return out;
            }) };
        const sdk = api.withTransactionOutcomeResolution(raw);
        sdk.setConnectionFlowReporter(note => { this.retired.push(...(note?.retired || []).map(row => row.owner)); });
        sdk.getAuth(app); sdk.getDatabase(app);
        this.assertOpen(epoch); this.client = { app, db, auth, sdk }; this.pendingApp = null; activate(api, this.client);
        this.scope = api.liveShopScope();
        return this.client;
    }
    async closeClient() {
        this.clientEpoch++;
        if (this.client) {
            const client = this.client, probe = endNativeFixtureOwner(this.runtime.api, client, this.trace);
            if (probe && typeof probe.then === 'function') {
                const task = Promise.resolve(probe); this.startedTasks++; this.tasks.add(task); this.taskLabels.set(task, 'app-liveness-probe');
                const settled = () => { this.tasks.delete(task); this.taskLabels.delete(task); this.settledTasks++; };
                task.then(settled, settled);
            }
            await this.quiesce();
            await client.sdk.deleteApp(client.app); this.client = null;
        }
        if (this.pendingApp) { await this.pendingApp.close(); this.pendingApp = null; }
        await this.quiesce();
    }
    async close() {
        this.trace.note('fixture-close-start'); this.closing = true; await this.closeClient(); await this.namespace.release(this);
        this.runtime.wireTraces?.delete(this.ns); this.trace.note('fixture-close-complete');
    }
    async purge() {
        this.trace.note('public-purge-start');
        try { const out = await this.runtime.api.purgeTrashWithRegistry(clone(this.row)); this.trace.note('public-purge-resolved', { result: out === true ? 'true' : out === false ? 'false' : 'other' }); return out; }
        catch (error) { this.trace.note('public-purge-rejected'); throw error; }
    }
    async retry() { return this.client.sdk.retryWriteRecovery(this.client.db); }
    recovery() { return this.runtime.api.nativeWriteRecoveryState(this.client.db); }
    async settle() { await until(() => !this.recovery().recovering && !this.recovery().deferred, 'native recovery completion'); }
    async snapshot() { const physical = await this.owner() || {}; return { physical, logical: projected(physical) }; }
    async patch(node, value) { await this.owner(node, value === null ? 'DELETE' : 'PUT', ...(value === null ? [] : [value])); }
    async rawBackend(ops) {
        this.stats.backendAttempts++;
        const epoch = this.clientEpoch;
        return this.track('database-raw-update', () => this.sdkWrite(this.runtime.database.ref(this.client.db), updateOf(ops), epoch));
    }
    async removeOperationReceipt(entry) { await this.patch(W + '/' + entry.row.opId, null); }
    async operationGone(entry) { return await this.owner(W + '/' + entry.row.opId) === null; }
}
async function verifyFailureEvidence() {
    const opId = 'native_' + 'a'.repeat(32), uid = 'f03-native-owner', hash = 'b'.repeat(64);
    const binding = { opId, uid, hash }, receipt = { uid, hash, at: { '.sv': 'timestamp' } };
    const updates = { 'synthetic/delete': null, [W + '/' + opId]: receipt };
    const complete = { [W]: { [opId]: { uid, hash, at: 1790000000000 } }, unrelated: { count: 19 } };
    const all = physicalWriteEvidence(updates, complete, binding);
    requireCheck('failure evidence compares every captured physical path including operation receipt', all.status === 'OBSERVED'
        && all.effects === 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT' && all.totalPaths === 2 && all.matchedPaths === 1 && all.semanticMatchedPaths === 2
        && all.originalEffects.matchedPaths === 1 && all.transportReceipt.status === 'MATCHED_RESOLVED_TIMESTAMP'
        && all.expectedPatchHash !== all.observedPathsHash);
    const mixed = clone(complete); mixed[W][opId].unexpected = true;
    requireCheck('failure evidence requires exact receipt value without subset or logical projection', physicalWriteEvidence(updates, mixed, binding).effects === 'MIXED'
        && physicalWriteEvidence(updates, mixed, binding).matchedPaths === 1 && physicalWriteEvidence(updates, { unrelated: 19 }, binding).effects !== 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT');
    const missing = physicalWriteEvidence(updates, null, binding), none = physicalWriteEvidence(updates, { synthetic: { delete: 'old' } }, binding);
    requireCheck('failure evidence distinguishes missing root and zero matches without NOT_APPLIED inference', missing.rootAbsent && missing.effects === 'MIXED'
        && none.effects === 'NONE_MATCHED' && !('txOutcome' in missing) && !('applied' in missing));
    requireCheck('failure evidence emits only counts hashes and fixed labels', !JSON.stringify(all).includes(opId)
        && !JSON.stringify(all).includes('unrelated') && !JSON.stringify(all).includes('synthetic/'));
    const fixture = () => {
        const p = Object.create(NativeProvider.prototype); p.closing = false; p.clientEpoch = 1; p.uid = uid;
        p.namespace = { active: p }; p.taskLabels = new Map([[{}, 'database-update']]);
        p.stats = { captures: [{ args: clone(updates), journal: { row: { opId, hash } } }] };
        p.trace = new NativeWireTrace(new URL('http://127.0.0.1:9000'), 'demo-f03-purge-proof');
        p.ownerCalls = 0; p.owner = (...args) => { p.ownerCalls++; p.ownerArgs = args; return Promise.resolve(clone(complete)); };
        return p;
    };
    const p = fixture(), evidence = await p.failureEvidence();
    requireCheck('failure probe uses exactly one root GET and retains original task and lease', evidence.attempted && evidence.effects === 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT'
        && p.ownerCalls === 1 && p.ownerArgs.length === 0 && p.taskLabels.size === 1 && p.namespace.active === p && !p.closing);
    const absent = fixture(); absent.taskLabels.clear();
    const unsubmitted = fixture(); unsubmitted.stats.captures = [];
    requireCheck('failure probe never reads without pending original SDK write and actual capture', await absent.failureEvidence() === null
        && await unsubmitted.failureEvidence() === null && absent.ownerCalls === 0 && unsubmitted.ownerCalls === 0);
    const rejected = fixture(); rejected.taskLabels.clear();
    const rejectedEvidence = await rejected.failureEvidence(WAIT_MS, true);
    requireCheck('original rejected write readback is read-only evidence and never completion', rejectedEvidence.attempted
        && rejectedEvidence.originalRejected && !rejectedEvidence.sdkPendingAtReadStart && rejected.ownerCalls === 1
        && rejectedEvidence.effects === 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT' && !('txOutcome' in rejectedEvidence) && !('applied' in rejectedEvidence)
        && rejected.namespace.active === rejected && !rejected.closing);
    const rejectedStale = fixture(); rejectedStale.taskLabels.clear(); rejectedStale.namespace.active = {};
    const rejectedMissing = fixture(); rejectedMissing.taskLabels.clear(); rejectedMissing.stats.captures = [];
    requireCheck('rejected readback still refuses stale ownership and missing original capture',
        !(await rejectedStale.failureEvidence(WAIT_MS, true)).attempted && await rejectedMissing.failureEvidence(WAIT_MS, true) === null
        && rejectedStale.ownerCalls === 0 && rejectedMissing.ownerCalls === 0);
    const refused = fixture(); refused.owner = () => Promise.reject(new Error('SECRET_READ_REFUSAL'));
    const denied = await refused.failureEvidence();
    requireCheck('failure probe refusal stays unavailable with no raw response or error disclosure', denied.status === 'UNAVAILABLE'
        && !JSON.stringify(denied).includes('SECRET_') && !JSON.stringify(refused.trace.summary()).includes('SECRET_'));
    const stale = fixture(); stale.namespace.active = {};
    const staleResult = await stale.failureEvidence();
    requireCheck('failure probe refuses stale ownership before dispatch', staleResult.status === 'UNAVAILABLE' && !staleResult.attempted && stale.ownerCalls === 0);
    const changed = fixture(); let finishChanged;
    changed.owner = () => new Promise(resolve => { finishChanged = resolve; });
    const changing = changed.failureEvidence(); changed.clientEpoch++; finishChanged(clone(complete));
    const changedResult = await changing;
    requireCheck('failure probe discards evidence when ownership epoch changes during read', changedResult.status === 'UNAVAILABLE' && changedResult.reason === 'owner-changed');
    const late = fixture(); let finishLate;
    late.owner = () => new Promise(resolve => { finishLate = resolve; });
    const lateResult = await late.failureEvidence(1), retained = JSON.stringify(lateResult);
    finishLate(clone(complete)); await Promise.resolve();
    requireCheck('failure probe deadline retains unavailable evidence after a late complete read', lateResult.status === 'UNAVAILABLE'
        && JSON.stringify(lateResult) === retained && late.taskLabels.size === 1 && late.namespace.active === late);
    const original = fixture(); let finishOriginal;
    original.owner = () => new Promise(resolve => { finishOriginal = resolve; });
    const waiting = original.failureEvidence(); original.stats.captures[0].args[W + '/' + opId].hash = 'c'.repeat(64);
    original.stats.captures[0].journal.row.hash = 'c'.repeat(64); original.stats.captures[0].journal.row.opId = 'native_' + 'c'.repeat(32); original.uid = 'changed-owner';
    finishOriginal(clone(complete)); const immutable = await waiting;
    requireCheck('failure probe binds immutable updates and original uid hash opId before awaiting read', immutable.effects === 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT'
        && immutable.expectedPatchHash === all.expectedPatchHash);
    let finishOwnedRead, finishOwnedSdk;
    const ownedRead = new Promise(resolve => { finishOwnedRead = resolve; }), ownedSdk = new Promise(resolve => { finishOwnedSdk = resolve; });
    const namespace = { base: new URL('http://127.0.0.1:9000'), ns: 'demo-f03-purge-owned', owner: () => ownedRead };
    const owned = new NativeProvider({}, namespace, {}, { id: 'synthetic' }); namespace.active = owned;
    owned.stats.captures = [{ args: clone(updates), journal: { row: { opId, hash } } }];
    const rawPending = owned.track('database-update', () => ownedSdk);
    const ownedResult = await owned.failureEvidence(1);
    requireCheck('failure probe timeout keeps actual constructor-owned SDK and GET tasks tracked', ownedResult.status === 'UNAVAILABLE'
        && owned.tasks.size === 2 && [...owned.taskLabels.values()].includes('owner') && namespace.active === owned);
    finishOwnedRead(clone(complete)); await Promise.resolve(); await Promise.resolve();
    requireCheck('late GET cannot remove original pending SDK task or release its lease', owned.tasks.has(rawPending)
        && owned.taskLabels.get(rawPending) === 'database-update' && namespace.active === owned && ownedResult.status === 'UNAVAILABLE');
    finishOwnedSdk(); await rawPending; await owned.quiesce();

}
async function verifyReceiptAndFixtureOwnership() {
    const opId = 'native_' + 'a'.repeat(32), uid = 'f03-native-owner', hash = 'b'.repeat(64), binding = { opId, uid, hash };
    const updates = { 'synthetic/delete': null, [W + '/' + opId]: { uid, hash, at: { '.sv': 'timestamp' } } };
    const physical = { [W]: { [opId]: { uid, hash, at: 1790000000000 } } };
    const good = physicalWriteEvidence(updates, physical, binding);
    requireCheck('native resolved timestamp is observed while literal wire mismatch stays visible', good.effects === 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT'
        && good.matchedPaths === 1 && good.unmatchedPaths === 1 && good.semanticMatchedPaths === 2
        && good.originalEffects.totalPaths === 1 && good.originalEffects.matchedPaths === 1 && good.transportReceipt.status === 'MATCHED_RESOLVED_TIMESTAMP');
    for (const [name, receipt] of [
        ['wrong-uid', { ...physical[W][opId], uid: 'other' }], ['wrong-hash', { ...physical[W][opId], hash: 'c'.repeat(64) }],
        ['extra-field', { ...physical[W][opId], extra: true }],
        ...[0, -1, 1.5, '1790000000000', { '.sv': 'timestamp' }, 9007199254740992].map((at, index) => ['invalid-at-' + index, { ...physical[W][opId], at }])
    ]) {
        const bad = physicalWriteEvidence(updates, { [W]: { [opId]: receipt } }, binding);
        requireCheck('native transport receipt rejects ' + name, bad.effects === 'MIXED' && bad.transportReceipt.status === 'MISMATCH'
            && bad.originalEffects.matchedPaths === 1 && bad.semanticMatchedPaths === 1);
    }
    const moved = physicalWriteEvidence(updates, { [W]: { ['native_' + 'c'.repeat(32)]: physical[W][opId] } }, binding);
    requireCheck('native transport receipt binds original opId path and never borrows another holder', moved.transportReceipt.status === 'MISSING' && moved.effects !== 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT');
    for (const bad of [{ ...binding, opId: 'native_' + 'd'.repeat(32) }, { ...binding, uid: 'other' }, { ...binding, hash: 'd'.repeat(64) }]) {
        requireCheck('native captured transport binding must agree with immutable journal identity', physicalWriteEvidence(updates, physical, bad).status === 'UNAVAILABLE');
    }
    const changedEffect = { ...physical, synthetic: { delete: 'new-holder' } }, effect = physicalWriteEvidence(updates, changedEffect, binding);
    requireCheck('valid transport receipt cannot hide a mismatching original purge effect', effect.effects === 'MIXED'
        && effect.originalEffects.unmatchedPaths === 1 && effect.transportReceipt.status === 'MATCHED_RESOLVED_TIMESTAMP');
    const wrongMarker = clone(updates); wrongMarker[W + '/' + opId].at.extra = true;
    requireCheck('timestamp transform applies only to exact captured server marker', physicalWriteEvidence(wrongMarker, physical, binding).status === 'UNAVAILABLE');
    const client = { db: {}, sdk: {}, auth: {}, app: {} }, state = { db: client.db, fb: client.sdk, auth: client.auth,
        authGeneration: 7, infoListenerGeneration: 11, isDatabaseConnected: true, hasEverConnectedToDatabase: true };
    let timerCalls = 0, releaseProbe;
    state.reconnectWatchdogTimer = setTimeout(() => { timerCalls++; }, 2);
    state.infoListenerRecoveryTimer = setTimeout(() => { timerCalls++; }, 2);
    const probe = new Promise(resolve => { releaseProbe = resolve; }); state.dbLivenessProbe = probe;
    const trace = new NativeWireTrace(new URL('http://127.0.0.1:9000'), 'demo-f03-purge-owner');
    const returned = endNativeFixtureOwner({ firebaseState: state }, client, trace);
    requireCheck('owned fixture teardown invalidates auth and info owner before SDK deletion', state.authGeneration === 8 && state.infoListenerGeneration === 12
        && state.isDatabaseConnected === false && state.hasEverConnectedToDatabase === false && returned === probe);
    await pause(4);
    requireCheck('owned fixture teardown cancels only its reconnect timers without settling probe', timerCalls === 0
        && state.reconnectWatchdogTimer === null && state.infoListenerRecoveryTimer === null && state.dbLivenessProbe === probe);
    const foreign = { firebaseState: { ...state, authGeneration: 20, infoListenerGeneration: 30, db: {} } }, before = { ...foreign.firebaseState };
    requireCheck('fixture teardown cannot invalidate another database owner', endNativeFixtureOwner(foreign, client, trace) === null && equal(foreign.firebaseState, before));
    releaseProbe(null);
    for (const result of [true, false, { private: 'SECRET_RETURN' }, undefined]) {
        const namespace = { base: new URL('http://127.0.0.1:9000'), ns: 'demo-f03-purge-result' };
        const provider = new NativeProvider({ api: { purgeTrashWithRegistry: async () => result } }, namespace, {}, { id: 'synthetic' });
        const received = await provider.purge(), event = provider.trace.events.find(event => event.phase === 'public-purge-resolved');
        requireCheck('public purge diagnostic preserves exact result and redacts body', received === result && event.result === (result === true ? 'true' : result === false ? 'false' : 'other')
            && !JSON.stringify(provider.trace.summary()).includes('SECRET_RETURN'));
    }
}
async function makeSqlHarness() {
    const { createPgHarness } = require(path.join(REPO, 'tools/audit-tools/supabase-pg.js'));
    const config = fs.readFileSync(path.join(ROOT, 'supabase/config.toml'), 'utf8');
    const H = createPgHarness({ depsDirs: [process.env.SUPABASE_DEPS_DIR, path.join(REPO, 'supabase/node_modules')].filter(Boolean),
        shimDir: path.join(REPO, 'tools/audit-tools/supabase-shim'), wantMajor: Number((config.match(/^major_version\s*=\s*(\d+)/m) || [])[1]) });
    if (H.unavailableReason()) throw new Error(H.unavailableReason());
    let c, pool, fake;
    const shutdown = async (options = {}) => {
        const errors = [];
        let retained;
        if (options.retainEvidence === true) {
            const stopPromise = options.stopPromise ?? H.stopForEvidence();
            const closers = [() => fake?.close(), () => pool?.end(), () => c?.end(), async () => { retained = await stopPromise; }];
            const outcomes = await Promise.allSettled(closers.map((close, index) => bounded(Promise.resolve().then(close), 'retained SQL resource ' + index)));
            outcomes.forEach((result, index) => { if (result.status === 'rejected') errors.push('resource ' + index + ': ' + failureText(result.reason)); });
            if (errors.length) throw Object.assign(new Error('Owned retained PG cleanup failed: ' + errors.join('; ')), { retentionEvidence: retained });
            return retained;
        }
        for (const close of [() => fake?.close(), () => pool?.end(), () => c?.end(), () => H.stop()]) {
            try { await close(); } catch (error) { errors.push(String(error?.message || error)); }
        }
        if (errors.length) throw new Error('Owned PG cleanup failed: ' + errors.join('; '));
    };
    try {
    await H.start(); const database = await H.freshDb('no-default-grants'); c = database.c; const name = database.name;
    for (const file of fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter(file => /^\d{14}_[a-z0-9_]+\.sql$/.test(file)).sort()) {
        await c.query(fs.readFileSync(path.join(ROOT, 'supabase/migrations', file), 'utf8'));
    }
    const uid = await H.makeAuthUser(c, SUPABASE_FIXTURE_EMAIL);
    pool = new H.PG.Pool({ host: '127.0.0.1', port: c.connectionParameters.port, user: 'postgres', database: name, max: 4 });
    // client ទំនេរក្នុង pool ទទួល 57P01 ពេល Postgres បិទ (stopForEvidence ស្របគ្នាជាមួយ pool.end) ➜ កុំឲ្យ 'error' គ្មាន handler សម្លាប់ process ក្រោយ PASS
    pool.on('error', () => {}); c.on('error', () => {});
    const { startFakeSupabase } = require(path.join(REPO, 'tools/audit-tools/supabase-fake-server.js'));
    fake = await startFakeSupabase({ pool });
    fake.addUser(SUPABASE_FIXTURE_EMAIL, 'f03-synthetic-password', uid);
    allowedOrigins.add(fake.url);
    let active = null;
    fake.setRpcHook(async event => active ? active.hook(event) : undefined);
    return { H, c, fake, uid, pool, setActive: provider => { active = provider; }, close: shutdown };
    } catch (error) { try { await shutdown(); } catch (cleanup) { error.message += '; ' + cleanup.message; } throw error; }
}
// Observational only: never retry, inspect response bodies, or replace operation results/errors.
class SupabasePreflightTrace {
    constructor() { this.events = []; this.total = 0; this.inFlight = 0; this.peak = 0; this.errors = 0; this.firstFailure = null; this.observerErrors = 0; this.ownerSnapshots = []; }
    note(event) {
        try {
            this.total++;
            if (event.kind === 'owner') { if (this.ownerSnapshots.length === 8) this.ownerSnapshots.shift(); this.ownerSnapshots.push(event); }
            if (this.events.length === 128) this.events.shift();
            this.events.push(event);
            if (event.phase === 'rejected' || event.phase === 'threw') {
                this.errors++; if (!this.firstFailure) this.firstFailure = event;
            }
        } catch (_) { this.observerErrors++; }
    }
    observe(kind, operation) {
        const started = performance.now();
        const emit = event => { try { this.note({ kind, ...event }); } catch (_) { this.observerErrors++; } };
        this.inFlight++; this.peak = Math.max(this.peak, this.inFlight);
        emit({ phase: 'started' });
        const finish = (phase, error, value) => {
            try {
                this.inFlight--;
                const code = ['CONNECTION_SCOPE_CHANGED', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', '42501', '22023', 'PT409', 'PGRST301', 'PGRST303', 'write_recovery_pending', 'write_outcome_unknown'].includes(error?.code) ? error.code : error ? 'other' : 'none';
                const reason = ['Client is offline.', 'timeout', 'REGISTRY_PURGE_SESSION', 'Loopback request timed out', 'Owned loopback response aborted'].includes(error?.message) ? error.message : error ? 'other' : 'none';
                emit({ phase, ms: Math.round(performance.now() - started), code, reason,
                    ...(kind === 'public-purge' && phase === 'resolved' ? { outcome: value === true ? 'true' : value === false ? 'false' : value === null ? 'null' : 'other' } : {}),
                    ...(kind.startsWith('http:') && Number.isInteger(value?.status) ? { status: value.status } : {}) });
            } catch (_) { this.observerErrors++; }
        };
        let result;
        try { result = operation(); } catch (error) { finish('threw', error); throw error; }
        // Attach observers but return the original promise/value, preserving identity and timing semantics.
        if (result && typeof result.then === 'function') result.then(value => finish('resolved', null, value), error => finish('rejected', error));
        else finish('resolved', null, result);
        return result;
    }
    summary() { return { events: this.events.slice(), ownerSnapshots: this.ownerSnapshots.slice(), total: this.total, droppedEvents: Math.max(0, this.total - this.events.length),
        inFlight: this.inFlight, peak: this.peak, errors: this.errors, firstFailure: this.firstFailure, observerErrors: this.observerErrors }; }
}
function supabaseReadKind(ref) {
    const root = ref?._path?.[0];
    return [T, R, P, G, W, D, M, 'zoew_scan_history_cod_dod', 'zoew_scan_operations'].includes(root) ? root : 'other';
}
function observeSupabaseSdk(sdk, trace) {
    // SDK ownership adapters are Proxies: assigning a wrapper to them mutates their
    // underlying target and recurses when their captured method delegates to it.
    return new Proxy(sdk, {
        get(target, name) {
            const original = Reflect.get(target, name, target);
            if (name !== 'get' && name !== 'update') return original;
            return (...args) => trace.observe(name === 'get' ? 'get:' + supabaseReadKind(args[0]) : 'update', () => original.apply(target, args));
        }
    });
}
function verifySupabaseSdkObserver() {
    // Firebase captures faye's Client at first require. Running a disposable bootstrap
    // here would poison the parent's later wire observer even after restore().
    const cachedRuntimeModules = () => Object.keys(require.cache).filter(file => /[\\/]node_modules[\\/](?:@firebase|firebase|faye-websocket)[\\/]/.test(file)).sort();
    const before = { modules: cachedRuntimeModules(), window: globalThis.window, document: globalThis.document };
    const { spawnSync } = require('child_process');
    const result = spawnSync(process.execPath, [__filename, '--sdk-observer-fixture-only'], {
        cwd: REPO, env: process.env, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024
    });
    let evidence = null;
    try { evidence = JSON.parse(result.stdout.trim().split('\n').at(-1)); } catch (_) {}
    requireCheck('isolated actual SDK observer regressions pass without parent runtime bootstrap', result.status === 0 && !result.error
        && evidence?.status === 'SDK_OBSERVER_FIXTURE_ONLY_UNRUN' && evidence.pass === 5 && evidence.fail === 0,
        { exit: result.status, signal: result.signal, status: evidence?.status ?? 'missing', pass: evidence?.pass ?? null, fail: evidence?.fail ?? null });
    requireCheck('actual SDK fixture leaves parent Firebase cache and DOM untouched', equal(before.modules, cachedRuntimeModules())
        && before.window === globalThis.window && before.document === globalThis.document);
}
async function verifySupabaseSdkObserverInChild() {
    const runtime = await bootstrap(new URL('http://127.0.0.1:9000'));
    try {
        const app = {}, auth = { app, currentUser: { uid: 'observer-fixture' } }, db = { app };
        const value = {}, failure = new Error('observer-fixture-failure');
        let reads = 0, writes = 0, mode = 'success', release;
        const base = { __supabase: true, getAuth: () => auth, getDatabase: () => db,
            ref: (database, path) => ({ _db: database, _path: path.split('/') }),
            get: () => { reads++; return mode === 'reject' ? Promise.reject(failure) : mode === 'pending' ? new Promise(resolve => { release = resolve; }) : Promise.resolve(value); },
            update: () => { writes++; if (mode === 'throw') throw failure; return mode === 'reject' ? Promise.reject(failure) : Promise.resolve(value); } };
        const originalGet = base.get, originalUpdate = base.update;
        const trace = new SupabasePreflightTrace();
        const sdk = observeSupabaseSdk(runtime.api.withTransactionOutcomeResolution(base), trace);
        sdk.getAuth(app); sdk.getDatabase(app);
        const ref = sdk.ref(db, T + '/observer-fixture');
        requireCheck('actual SDK observer dispatches one read and one write without modifying base', await sdk.get(ref) === value && await sdk.update(ref, {}) === value
            && reads === 1 && writes === 1 && base.get === originalGet && base.update === originalUpdate && trace.peak === 1);
        mode = 'reject';
        requireCheck('actual SDK observer preserves read and write rejection identity', await sdk.get(ref).catch(e => e) === failure
            && await sdk.update(ref, {}).catch(e => e) === failure && reads === 2 && writes === 2);
        mode = 'throw'; let thrown; try { sdk.update(ref, {}); } catch (error) { thrown = error; }
        requireCheck('actual SDK observer preserves synchronous write failure', thrown === failure && writes === 3);
        mode = 'pending'; const pending = sdk.get(ref); auth.currentUser = { uid: 'changed-observer-fixture' }; release(value);
        requireCheck('actual SDK observer preserves ownership refusal after read', (await pending.catch(e => e))?.code === 'CONNECTION_SCOPE_CHANGED'
            && reads === 3 && trace.inFlight === 0 && trace.peak === 1 && trace.events.at(-1).code === 'CONNECTION_SCOPE_CHANGED');
    } finally { await runtime.restore(); fs.rmSync(runtime.scratch, { recursive: true, force: true }); }
}
async function verifyLoopbackIdleRetire() {
    const server = http.createServer((req, res) => { res.writeHead(200); res.end('{}'); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const port = server.address().port, key = '127.0.0.1:' + port + ':';
        const get = () => new Promise((resolve, reject) => {
            const req = http.request({ host: '127.0.0.1', port, path: '/', agent: LOOPBACK_AGENT, timeout: WAIT_MS }, response => {
                response.resume(); response.on('end', () => resolve(req.reusedSocket));
            });
            req.on('error', reject); req.end();
        });
        await get();
        await new Promise(resolve => setTimeout(resolve, 100));
        const pooled = (LOOPBACK_AGENT.freeSockets[key] || []).length;
        const reused = await get();
        await new Promise(resolve => setTimeout(resolve, LOOPBACK_IDLE_MS + 400));
        const idleLeft = (LOOPBACK_AGENT.freeSockets[key] || []).length;
        requireCheck('loopback agent retires idle keep-alive sockets before the server keep-alive timeout',
            LOOPBACK_IDLE_MS > 0 && LOOPBACK_IDLE_MS + 1000 <= server.keepAliveTimeout && pooled === 1 && reused === true && idleLeft === 0,
            { idleMs: LOOPBACK_IDLE_MS, serverKeepAliveMs: server.keepAliveTimeout, pooled, reused, idleLeft });
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
async function verifySupabasePreflightTrace() {
    const trace = new SupabasePreflightTrace(), value = {}, error = Object.assign(new Error('SECRET_BODY'), { code: 'ECONNRESET' });
    let calls = 0;
    const successful = Promise.resolve(value);
    requireCheck('Supabase observer preserves promise and successful result identity', trace.observe('get:other', () => { calls++; return successful; }) === successful && await successful === value);
    const rejected = Promise.reject(error);
    requireCheck('Supabase observer preserves rejected promise and error identity', trace.observe('get:other', () => { calls++; return rejected; }) === rejected && await rejected.catch(e => e) === error);
    let thrown; try { trace.observe('update', () => { calls++; throw error; }); } catch (e) { thrown = e; }
    requireCheck('Supabase observer preserves synchronous throws without retry', thrown === error && calls === 3 && trace.inFlight === 0 && trace.errors === 2);
    for (let i = 0; i < 200; i++) trace.observe('get:other', () => null);
    requireCheck('Supabase observer bounds events and retains first failure without secrets', trace.events.length === 128 && trace.firstFailure.code === 'ECONNRESET'
        && trace.summary().droppedEvents > 0 && !JSON.stringify(trace.summary()).includes('SECRET_BODY'));
    requireCheck('Supabase observer preserves refused and deferred purge outcomes', trace.observe('public-purge', () => false) === false
        && trace.observe('public-purge', () => null) === null && trace.events.at(-1).outcome === 'null');
    trace.note({ kind: 'owner', phase: 'entered', scopeSame: true });
    for (let i = 0; i < 200; i++) trace.observe('get:other', () => null);
    requireCheck('Supabase observer retains bounded owner snapshots after read bursts', trace.summary().ownerSnapshots.length === 1
        && trace.summary().ownerSnapshots[0].phase === 'entered');
    trace.note = () => { throw error; };
    requireCheck('Supabase observer failure cannot alter successful operation', trace.observe('get:other', () => value) === value && trace.observerErrors > 0);
    requireCheck('Supabase observer classifies roots without retaining child paths', supabaseReadKind({ _path: [P, 'SECRET_BODY'] }) === P
        && supabaseReadKind({ _path: ['SECRET_BODY'] }) === 'other');
}
class SupabaseProvider {
    constructor(runtime, harness, scenario, row) {
        this.kind = 'supabase'; this.runtime = runtime; this.harness = harness; this.scenario = scenario; this.row = row;
        this.uid = harness.uid; this.stats = stats(); this.faults = {}; this.client = null; this.rawMode = false; this.retired = [];
        this.preflightTrace = new SupabasePreflightTrace();
    }
    async setup(seed) {
        const c = this.harness.c;
        this.tenant = (await c.query("insert into public.tenants(name,branch_code,expires_at) values($1,$2,now()+interval '30 days') returning id",
            ['F03 ' + this.scenario.id, 'f03_' + randomBytes(6).toString('hex')])).rows[0].id;
        await c.query("insert into public.tenant_members(user_id,tenant_id,username,role) values($1,$2,$3,'owner') on conflict(user_id) do update set tenant_id=excluded.tenant_id",
            [this.uid, this.tenant, SUPABASE_FIXTURE_USERNAME]);
        for (const [root, children] of Object.entries(seed)) for (const [key, value] of Object.entries(children)) {
            await c.query('insert into public.zoe_docs(tenant_id,root,key,value,seq) values($1,$2,$3,$4,1)', [this.tenant, root, key, value]);
        }
        this.harness.setActive(this); await this.open();
    }
    guardFetch(url, init) {
        const target = new URL(String(url));
        if (target.origin !== this.harness.fake.url) return Promise.reject(new Error('Supabase request escaped owned fake HTTP origin'));
        let body = null; try { body = init?.body ? JSON.parse(String(init.body)) : null; } catch (error) {}
        const proofRead = target.pathname.endsWith('/zoe_purge_status_v1')
            || target.pathname.endsWith('/zoe_read') && [P, W].includes(body?.p_root);
        if (this.faults.proofDown && proofRead) { this.stats.deniedReads++; return Promise.reject(new TypeError('synthetic proof READ unreachable')); }
        if (this.faults.denyProof && proofRead) {
            this.stats.deniedReads++; return Promise.resolve(new Response(JSON.stringify({ code: '42501', message: 'synthetic proof READ unavailable' }), { status: 403 }));
        }
        const fn = target.pathname.split('/').pop();
        const kind = ['zoe_read', 'zoe_purge_execute_v1', 'zoe_purge_status_v1', 'zoe_write_v2', 'zoe_sync', 'zoe_bootstrap'].includes(fn) ? fn : 'other';
        return this.preflightTrace.observe('http:' + kind, () => request(target, init));
    }
    async hook(event) {
        if (this.ordinaryAdmissionObserver && event.fn === 'zoe_write_v2') this.ordinaryAdmissionObserver.sql.push({ phase: event.phase, body: clone(event.body), ...(event.phase === 'after' ? { result: clone(event.result) } : {}) });
        if (event.fn !== 'zoe_purge_execute_v1') return;
        if (event.phase === 'before') {
            if (this.rawMode) return;
            this.stats.executeRequests++; capture(this.stats, this.row.id, event.body);
            if (this.beforePurge) { const action = this.beforePurge; this.beforePurge = null; await action(); }
        } else if (event.phase === 'after' && !this.rawMode) {
            const result = event.result?.[0]?.r;
            if (result?.ok === true && result.purge?.outcome === 'applied' && !result.replayed) this.stats.commits++;
            if (this.faults.drop && result?.ok === true) {
                this.faults.drop = false; this.stats.dropped++; this.faults.denyProof = !!this.faults.denyAfterDrop;
                this.faults.proofDown = !!this.faults.downAfterDrop; return 'drop';
            }
        }
    }
    async open() {
        const api = this.runtime.api;
        const local = memoryStorage(), session = memoryStorage();
        const base = api.createSupabaseSdk(cfg => api.createSupabaseTransport(cfg, { localStorage: local, sessionStorage: session,
            fetch: (url, init) => this.guardFetch(url, init) }), {
            onListenerError: () => {}, onAccountBlocked: () => {}, onTxOutcomeUnknown: () => {},
            onWriteRecovery: note => { this.retired.push(...(note?.retired || []).map(row => row.owner)); }, unprovenWrite: api.unprovenWriteOwner,
            docsCache: null, registryPurge: { intent: api.boundedRegistryPurgeIntent, hash: api.registryPurgeBindingHash },
            dbOptions: { retryStepsMs: [50, 100], pollFallbackMs: 600000 }
        });
        const sdk = observeSupabaseSdk(api.withTransactionOutcomeResolution(base), this.preflightTrace);
        const app = sdk.initializeApp({ supabaseUrl: this.harness.fake.url, supabaseKey: 'sb_publishable_f03_synthetic', loginDomain: 'users.zoew.invalid' });
        this.pendingApp = { app, close: () => sdk.deleteApp(app) };
        const auth = sdk.getAuth(app), db = sdk.getDatabase(app);
        await bounded(sdk.signInWithEmailAndPassword(auth, SUPABASE_FIXTURE_USERNAME, 'f03-synthetic-password'), 'synthetic Supabase login');
        this.client = { sdk, app, auth, db }; this.pendingApp = null; activate(api, this.client);
        await until(() => db.isReady() && sdk.tenantScope(auth) === this.tenant, 'Supabase original tenant ready');
        this.scope = api.liveShopScope();
        return this.client;
    }
    async closeClient() {
        if (this.client) { const client = this.client; await client.sdk.deleteApp(client.app); this.client = null; }
        if (this.pendingApp) { await this.pendingApp.close(); this.pendingApp = null; }
    }
    async close() { await this.closeClient(); }
    async purge() {
        const api = this.runtime.api, initial = { db: api.firebaseState.db, sdk: api.firebaseState.fb,
            generation: api.firebaseState.authGeneration, uid: api.firebaseState.auth?.currentUser?.uid, scope: api.liveShopScope() };
        const owner = phase => {
            try { this.preflightTrace.note({ kind: 'owner', phase, dbSame: initial.db === api.firebaseState.db,
                sdkSame: initial.sdk === api.firebaseState.fb, generationSame: initial.generation === api.firebaseState.authGeneration,
                uidSame: initial.uid === api.firebaseState.auth?.currentUser?.uid, scopeSame: initial.scope === api.liveShopScope(),
                uidPresent: typeof initial.uid === 'string' && !!initial.uid, scopePresent: typeof initial.scope === 'string' && !!initial.scope,
                ready: this.client.db.isReady() }); } catch (_) { this.preflightTrace.observerErrors++; }
        };
        owner('entered');
        try { return await this.preflightTrace.observe('public-purge', () => api.purgeTrashWithRegistry(clone(this.row))); }
        finally { owner('finished'); }
    }
    async retry() { return this.client.sdk.retryWriteRecovery(this.client.db); }
    recovery() { return this.client.db.recoveryState(); }
    async settle() { await until(() => this.client.db.isReady() && !this.recovery().recovering, 'Supabase recovery completion'); }
    async snapshot() {
        const c = this.harness.c;
        const docs = (await c.query('select root,key,value,seq from public.zoe_docs where tenant_id=$1 order by root,key', [this.tenant])).rows;
        const logical = {};
        for (const doc of docs) if (doc.value !== null) { logical[doc.root] ||= {}; logical[doc.root][doc.key] = doc.value; }
        const state = (await c.query('select to_jsonb(s) as value from public.zoe_tenant_state s where tenant_id=$1', [this.tenant])).rows[0]?.value;
        const ops = (await c.query('select op_id,result from public.zoe_ops where tenant_id=$1 order by op_id', [this.tenant])).rows;
        return { physical: { docs, state, ops }, logical: projected(logical) };
    }
    async patch(node, value) {
        const [root, key, ...segments] = node.split('/');
        if (!root || !key) throw new Error('SQL controller requires exact owned root/key');
        if (segments.length) {
            if (value === null) await this.harness.c.query('update public.zoe_docs set value=value #- $1::text[] where tenant_id=$2 and root=$3 and key=$4', [segments, this.tenant, root, key]);
            else await this.harness.c.query('update public.zoe_docs set value=jsonb_set(value,$1::text[],$2::jsonb,true) where tenant_id=$3 and root=$4 and key=$5',
                [segments, JSON.stringify(value), this.tenant, root, key]);
        } else await this.harness.c.query('insert into public.zoe_docs(tenant_id,root,key,value,seq) values($1,$2,$3,$4,1) on conflict(tenant_id,root,key) do update set value=excluded.value',
            [this.tenant, root, key, value]);
    }
    async rawBackend(ops, route = 'rpc') {
        this.rawMode = true; this.stats.backendAttempts++; this.lastRoutes = [];
        const call = async (fn, payload) => {
            try { const value = await this.client.app._transport.rpc(fn, { p_expected_tenant: this.tenant, p_op_id: 'f03_raw_' + randomBytes(12).toString('hex'), p_ops: payload }, WAIT_MS);
                this.lastRoutes.push({ fn, fulfilled: true }); return { value }; }
            catch (error) { this.lastRoutes.push({ fn, fulfilled: false, code: String(error?.code || '') }); return { error }; }
        };
        try {
            const outcomes = [];
            if (route !== 'rpc' && ops.length <= 500) outcomes.push(await call('zoe_write_v2', clone(ops)));
            if (route !== 'write') outcomes.push(await call('zoe_purge_execute_v1', rowShapeOf(ops)));
            const applied = outcomes.find(outcome => !outcome.error);
            if (applied) return applied.value;
            throw outcomes[0]?.error || new Error('No SQL route attempted');
        } finally { this.rawMode = false; }
    }
    async removeOperationReceipt(entry) { await this.harness.c.query('delete from public.zoe_ops where tenant_id=$1 and op_id=$2', [this.tenant, entry.row.opId]); }
    async operationGone(entry) { return (await this.harness.c.query('select 1 from public.zoe_ops where tenant_id=$1 and op_id=$2', [this.tenant, entry.row.opId])).rows.length === 0; }
}
function futureHolder(row) {
    return { v: 2, intent: 'scan_' + digest('successor:' + row.id).slice(0, 32), actorUid: 'f03-synthetic-successor', birth: row.createdAt + 999 };
}
async function observePurge(provider) {
    const result = await bounded(provider.purge(), provider.kind + ' public purge');
    await provider.settle();
    return result;
}
async function fullJournalValid(api, provider, entry) {
    if (!entry || entry.row.v !== 1 || !/^[A-Za-z0-9_-]{16,64}$/.test(entry.row.opId)) return false;
    const intent = api.boundedRegistryPurgeIntent(entry.row.ops);
    if (!intent || intent.sourceId !== provider.row.id || intent.receipts.length !== provider.row.count
        || !intent.receipts.every(receipt => receipt.releasedBy === provider.uid && receipt.scope === provider.scope)) return false;
    return provider.kind === 'native' ? entry.row.hash === digest(JSON.stringify(entry.row.ops))
        : entry.row.writeProtocol === 3 && entry.row.purgeHash === await api.registryPurgeBindingHash(entry.row.ops);
}
function originalEffectsMatch(provider, entry, actual) {
    if (!entry) return false;
    return entry.row.ops.every(op => op.p.length > 2 && op.p[0] === T ? (actual[T]?.[op.p[1]] ?? null) === null : rtdbEqual(actual[op.p[0]]?.[op.p[1]], op.v));
}
function fullMembersMatch(api, provider, entry, actual) {
    const members = Object.entries(provider.row.barcodes);
    const receipts = Object.values(actual[P] || {});
    if (receipts.length !== members.length) return false;
    return members.every(([slot, barcode]) => {
        const candidates = receipts.filter(receipt => receipt.slot === slot);
        if (candidates.length !== 1) return false;
        const receipt = candidates[0];
        const expected = { v: 2, generation: provider.row.trashGeneration, id: receipt.id, kind: 'legacy', actorUid: provider.uid,
            releasedBy: provider.uid, scope: provider.scope, code: barcode.code, registryKey: expectedKey(barcode.code), birth: barcode.createdAt,
            trashId: provider.row.id, slot, deletedAt: provider.row.deletedAt, rowBirth: provider.row.createdAt, rowCount: provider.row.count };
        const original = entry.row.ops.find(op => op.p[0] === P && op.p[1] === receipt.id)?.v;
        return equal(receipt, expected) && api.registryPurgeReceiptMatches(original, receipt);
    });
}
/** The answer is lost, the proof cannot be reached and the phone is switched off: the original journal row stays behind. */
async function abandonedAfterLostAck(provider) {
    if (provider.kind === 'native') return retainedAfterLostAck(provider);
    provider.faults.drop = true; provider.faults.downAfterDrop = true;
    const pending = provider.purge().catch(() => false);
    await until(() => provider.stats.dropped === 1 && provider.stats.deniedReads > 0, 'lost ACK with an unreachable proof');
    const entry = originalJournal(provider.row.id);
    if (!entry || provider.stats.commits !== 1) throw new Error('Actual committed lost ACK left no original journal');
    await provider.closeClient();
    if (await bounded(pending, 'purge of the closed client') !== false) throw new Error('A purge without its answer or proof must stay unproven');
    return clone(entry);
}
async function retainedAfterLostAck(provider) {
    provider.faults.drop = true; provider.faults.denyAfterDrop = true;
    const outcome = await observePurge(provider);
    await bounded(provider.retry().catch(() => {}), 'join unknown recovery');
    await provider.settle();
    const entry = originalJournal(provider.row.id);
    if (outcome !== false || !entry || provider.stats.dropped !== 1 || provider.stats.commits !== 1
        || provider.stats.deniedReads < 1 || provider.recovery().blocked < 1) {
        throw new Error('Actual committed lost ACK did not retain unknown original journal: ' + JSON.stringify({
            outcome, journalRetained: !!entry, executeRequests: provider.stats.executeRequests,
            dropped: provider.stats.dropped, commits: provider.stats.commits, deniedReads: provider.stats.deniedReads,
            recovery: provider.recovery(), captureCount: provider.stats.captures.length
        }));
    }
    return clone(entry);
}
function backendSnapshotEvidence(provider, ops, controlled, after, rejection, initialMoney) {
    const unavailable = () => ({ version: 1, status: 'UNAVAILABLE', reason: 'diagnostic-input-unavailable' });
    try {
        const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
        const has = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
        if (!provider || typeof provider.uid !== 'string' || !provider.uid || typeof provider.scope !== 'string' || !provider.scope
            || !Number.isSafeInteger(provider.stats?.backendAttempts) || provider.stats.backendAttempts < 0
            || !object(controlled) || !object(after) || !has(controlled, 'physical') || !has(after, 'physical')
            || !object(controlled.logical) || !object(after.logical) || !object(initialMoney) || !Array.isArray(ops) || !ops.length
            || ops.some(op => !object(op) || op.k !== 'set' || !has(op, 'v') || op.v === undefined || !Array.isArray(op.p)
                || !op.p.length || op.p.some(part => typeof part !== 'string' || !part))) return unavailable();
        const roots = [T, R, P, G, D, M];
        const valueAt = (image, parts) => parts.reduce((value, part) => value !== null && value !== undefined
            && has(value, part) ? value[part] : undefined, image);
        const pathEvidence = ops.map((op, index) => {
            const prior = valueAt(controlled.logical, op.p), actual = valueAt(after.logical, op.p);
            return { index, root: roots.includes(op.p[0]) ? op.p[0] : 'other', pathHash: digest(op.p.join('/')),
                beforePresent: prior !== null && prior !== undefined, afterPresent: actual !== null && actual !== undefined,
                beforeValueHash: digest(JSON.stringify(prior ?? null)), afterValueHash: digest(JSON.stringify(actual ?? null)),
                requestedValueHash: digest(JSON.stringify(op.v)), beforeRequestedEffectMatched: rtdbEqual(prior, op.v),
                afterRequestedEffectMatched: rtdbEqual(actual, op.v) };
        });
        const backendCode = typeof rejection?.code === 'string' ? rejection.code : '';
        return { version: 1, status: 'OBSERVED', operationCount: ops.length, patchHash: digest(JSON.stringify(updateOf(ops))),
            actorHash: digest(provider.uid), scopeHash: digest(provider.scope), backendAttempts: provider.stats.backendAttempts,
            rejectionTruthy: !!rejection, rejectionValueKind: rejection === null ? 'null' : typeof rejection,
            backendCode: ['PERMISSION_DENIED', 'permission_denied', '22023', '42501', 'PT409'].includes(backendCode) ? backendCode : backendCode ? 'other' : 'none',
            exactControlledSnapshotUnchanged: equal(after, controlled), moneyUnchanged: equal(moneyOf(after.logical), initialMoney),
            controlledPhysicalHash: digest(JSON.stringify(controlled.physical)), afterPhysicalHash: digest(JSON.stringify(after.physical)),
            everyRequestedEffectObserved: pathEvidence.every(entry => entry.afterRequestedEffectMatched), pathEvidence,
            roots: roots.map(root => ({ root, beforePresent: controlled.logical[root] !== null && controlled.logical[root] !== undefined,
                afterPresent: after.logical[root] !== null && after.logical[root] !== undefined,
                beforeCount: Object.keys(controlled.logical[root] ?? {}).length, afterCount: Object.keys(after.logical[root] ?? {}).length,
                beforeHash: digest(JSON.stringify(controlled.logical[root] ?? null)), afterHash: digest(JSON.stringify(after.logical[root] ?? null)),
                unchanged: equal(controlled.logical[root], after.logical[root]) })),
            meaning: 'Read-only snapshots of original raw packet; no durable operation receipt, completion, replay or public reachability inferred' };
    } catch (_) { return unavailable(); }
}
function logicalForComparison(logical) {
    const receipts = Object.values(logical[P] || {}).map(receipt => {
        const value = clone(receipt); delete value.id; value.actorUid = '<owner>'; value.releasedBy = '<owner>'; value.scope = '<scope>'; return value;
    }).sort((a, b) => Number(a.slot) - Number(b.slot));
    const slotOf = new Map(Object.values(logical[P] || {}).map(receipt => [receipt.id, receipt.trashId + ':' + receipt.slot]));
    const masked = id => slotOf.has(id) ? '<release ' + slotOf.get(id) + '>' : id;
    const consumptions = Object.fromEntries(Object.entries(logical[G] || {}).map(([id, value]) => {
        const shaped = { ...rtdbShape(value), actorUid: '<owner>', scope: '<scope>' };
        if (shaped.members) shaped.members = Object.fromEntries(Object.entries(shaped.members).map(([slot, member]) => [slot, { ...member, id: masked(member.id) }]));
        if (shaped.keys) shaped.keys = Object.fromEntries(Object.entries(shaped.keys).map(([key, value]) => [key, masked(value)]));
        return [id, shaped];
    }));
    const sources = Object.fromEntries(Object.entries(logical[T] || {}).map(([id, row]) => [id, { ...row,
        barcodes: Object.fromEntries(Object.entries(row.barcodes || {}).filter(([, barcode]) => barcode !== null && barcode !== undefined)) }]));
    return { ...logical, [T]: sources, [P]: receipts, [G]: consumptions };
}
function ordinaryAdmissionImage(physical) {
    const value = clone(physical);
    for (const row of Object.values(value?.[T] || {})) if (row && typeof row === 'object' && row.barcodes && typeof row.barcodes === 'object') {
        row.barcodes = Object.fromEntries(Object.entries(row.barcodes).filter(([, barcode]) => barcode !== null && barcode !== undefined));
    }
    return value;
}
function ordinaryAdmissionTransport(provider, observer, operations, before, after) {
    if (provider.kind === 'native') {
        if (observer.native.length !== 1) return { valid: false, reason: 'native-dispatch-count' };
        const captured = observer.native[0], journal = captured.journal?.row;
        const updates = captured.updates, receiptPath = W + '/' + journal?.opId, originals = { ...updates };
        delete originals[receiptPath];
        const patchHash = digest(JSON.stringify(updates));
        const acks = provider.trace.events.filter(event => event.phase === 'merge-ack-observed' && event.patchHash === patchHash);
        const proof = physicalWriteEvidence(updates, ordinaryAdmissionImage(after.physical), { opId: journal?.opId, uid: provider.uid, hash: journal?.hash });
        const expected = ordinaryAdmissionImage(before.physical);
        expected[T][provider.row.id] = clone(operations[0].v); expected[R].F03_EXTRA_ACTUAL_MEMBER = true;
        expected[W] ||= {}; expected[W][journal?.opId] = after.physical?.[W]?.[journal?.opId];
        const base = observer.native.length === 1 && equal(originals, updateOf(operations)) && equal(journal?.ops, operations)
            && acks.length === 1 && provider.trace.droppedEvents === 0 && provider.trace.observerErrors === 0
            && provider.tasks.size === 0 && provider.startedTasks === provider.settledTasks;
        return { valid: base && acks[0].status === 'ok' && proof.effects === 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT'
                && proof.originalEffects.totalPaths === 2 && equal(ordinaryAdmissionImage(after.physical), expected),
            denialValid: base && acks[0].status === 'permission_denied' && equal(after, before),
            kind: 'ordinary-native-sdk-with-bound-transport-receipt', dispatches: observer.native.length, ackCount: acks.length,
            ackStatus: acks[0]?.status ?? null, wirePatchHash: patchHash, operationReceipt: proof,
            representation: 'Only known T barcode array/object containers normalized; full physical snapshots otherwise exact' };
    }
    const starts = observer.sql.filter(event => event.phase === 'before'), ends = observer.sql.filter(event => event.phase === 'after');
    const request = starts[0]?.body, result = ends[0]?.result?.[0]?.r;
    const bound = starts.length === 1 && request?.p_expected_tenant === provider.tenant && typeof request?.p_op_id === 'string'
        && request.p_op_id.length > 0 && equal(request.p_ops, operations);
    const expected = before.physical.docs.map(doc => clone(doc));
    const changed = new Set(operations.map(op => op.p.join('/')));
    const seq = result?.seq;
    for (const operation of operations) {
        const [root, key] = operation.p, found = expected.find(doc => doc.root === root && doc.key === key);
        const observed = after.physical.docs.find(doc => doc.root === root && doc.key === key);
        if (found) Object.assign(found, { value: clone(operation.v), seq: observed?.seq });
        else expected.push({ root, key, value: clone(operation.v), seq: observed?.seq });
    }
    expected.sort((a, b) => a.root.localeCompare(b.root) || a.key.localeCompare(b.key));
    const beforeState = before.physical.state ?? { tenant_id: provider.tenant, seq: 0, purged_seq: 0, bytes: 0, quota_bytes: 1073741824 };
    const unchangedState = { ...after.physical.state, seq: beforeState.seq, bytes: beforeState.bytes };
    const stored = after.physical.ops.find(op => op.op_id === request?.p_op_id);
    const storedExpected = result && { ok: true, seq, docs: result.docs?.filter(doc => changed.has(doc.r + '/' + doc.k)).map(doc => ({ r: doc.r, k: doc.k, s: doc.s })) };
    const exactDocs = equal(expected, after.physical.docs) && after.physical.docs.filter(doc => changed.has(doc.root + '/' + doc.key))
        .every(doc => String(doc.seq) === String(seq));
    return { valid: bound && ends.length === 1 && result?.ok === true && result.replayed !== true
            && exactDocs && stored && equal(stored.result, storedExpected)
            && after.physical.ops.length === before.physical.ops.length + 1
            && before.physical.ops.every(op => after.physical.ops.some(value => equal(value, op)))
            && equal(unchangedState, beforeState) && String(after.physical.state?.seq) === String(seq)
            && Number.isSafeInteger(after.physical.state?.bytes) && after.physical.state.bytes >= 0,
        denialValid: bound && ends.length === 0 && equal(after, before), kind: 'ordinary-authenticated-zoe_write_v2',
        dispatches: starts.length, replies: ends.length, expectedTenantHash: digest(String(request?.p_expected_tenant)),
        opIdHash: digest(String(request?.p_op_id)), operationsHash: digest(JSON.stringify(request?.p_ops ?? null)),
        exactBusinessDocs: !!exactDocs, stateAccountingBeforeHash: digest(JSON.stringify(before.physical.state ?? null)),
        stateAccountingAfterHash: digest(JSON.stringify(after.physical.state ?? null)), accounting: 'seq bound to reply; bytes observed, no byte-accounting correctness claim' };
}
async function runOrdinaryCountAdmission(provider, changed) {
    const record = { provider: provider.kind, status: 'PENDING', actorHash: digest(String(provider.uid)), scopeHash: digest(String(provider.scope)),
        sourceIdHash: digest(changed.id), expectedCount: 2, expectedActualMembers: 3, publicUiReachability: 'UNPROVEN',
        meaning: 'Ordinary app SDK admission of a synthetic malformed source; separate from raw purge attempt and public UI admission' };
    ordinarySourceAdmissions.push(record); provider.ordinaryAdmissionEvidence = record;
    const held = reason => {
        record.status = 'HOLD'; record.reason = reason; provider.ordinaryAdmissionHold = true;
        ordinaryAdmissionHeldProvider = provider;
        if (provider.kind === 'native') provider.namespace.uncertain = true;
        let retainedJournal;
        try { retainedJournal = journalRows(); } catch (error) { retainedJournal = { unreadable: true, kind: error === null ? 'null' : typeof error }; }
        const checkpoint = { status: 'HOLD', businessOutcome: 'UNKNOWN', rootEmpty: 'UNPROVEN', driverHash: digest(fs.readFileSync(__filename)),
            admission: clone(record), journal: retainedJournal, physical: provider.ordinaryAdmissionPhysical ?? null,
            observer: provider.ordinaryAdmissionObserver ?? null, noCleanupOrReplayAuthorized: true };
        const destination = process.env.F03_PARITY_RESULT ? path.resolve(process.env.F03_PARITY_RESULT) + '.ordinary-admission-hold.json'
            : path.join(os.tmpdir(), 'f03-ordinary-admission-hold-' + process.pid + '-' + randomBytes(4).toString('hex') + '.json');
        record.checkpointPath = destination;
        try {
            fs.writeFileSync(destination, JSON.stringify(checkpoint, null, 2) + '\n');
            record.checkpointHash = digest(fs.readFileSync(destination)); record.checkpointWritten = true;
        } catch (error) {
            record.checkpointWritten = false; record.checkpointWriteFailure = { kind: error === null ? 'null' : typeof error, message: failureText(error) };
            console.error('F03_ORDINARY_ADMISSION_HOLD ' + JSON.stringify(checkpoint)); record.checkpointInLog = true;
        }
        return Object.assign(new Error('Ordinary source admission HOLD: ' + reason), { code: 'F03_ADMISSION_HOLD' });
    };
    const client = provider.client, observer = { native: [], sql: [] };
    let fulfilled = false, rejection, settled = false;
    try {
        if (!['native', 'supabase'].includes(provider.kind) || !client || provider.stats.backendAttempts !== 0 || journalRows().length !== 0
            || changed.id !== provider.row.id || changed.count !== 2 || Object.keys(changed.barcodes || {}).length !== 3) throw held('precondition');
        const origin = parseOrigin(provider.kind === 'native' ? provider.namespace.base.origin : provider.harness.fake.url, true);
        if (!allowedOrigins.has(origin.origin) || provider.kind === 'native' && (provider.namespace.active !== provider || provider.namespace.uncertain)) throw held('foreign-or-uncertain-owner');
        const current = () => provider.client === client && provider.runtime.api.firebaseState.db === client.db
            && provider.runtime.api.firebaseState.fb === client.sdk && provider.runtime.api.liveShopScope() === provider.scope
            && client.auth.currentUser?.uid === provider.uid;
        if (!current()) throw held('actor-or-scope');
        const before = await bounded(provider.snapshot(), 'ordinary admission before snapshot');
        provider.ordinaryAdmissionPhysical = { before, after: null };
        if (!equal(ordinaryAdmissionImage(before.logical)[T]?.[changed.id], provider.row)
            || before.logical[R]?.F03_EXTRA_ACTUAL_MEMBER !== undefined || Object.keys(before.logical[P] || {}).length || Object.keys(before.logical[G] || {}).length
            || before.logical[D]?.[DAY]?.codDollar !== 37 || before.logical[D]?.[DAY]?.dodDollar !== 5 || before.logical[D]?.[DAY]?.totalCount !== 11
            || before.logical[M]?.[MONTH]?.codDollar !== 37 || before.logical[M]?.[MONTH]?.dodDollar !== 5 || before.logical[M]?.[MONTH]?.totalCount !== 11) throw held('original-seed-or-money-sentinels');
        const operations = [{ k: 'set', p: [T, changed.id], v: clone(changed) }, { k: 'set', p: [R, 'F03_EXTRA_ACTUAL_MEMBER'], v: true }];
        const patch = updateOf(operations), expected = ordinaryAdmissionImage(before.logical);
        expected[T][changed.id] = clone(changed); expected[R].F03_EXTRA_ACTUAL_MEMBER = true;
        record.patchHash = digest(JSON.stringify(patch)); record.beforePhysicalHash = digest(JSON.stringify(before.physical));
        provider.ordinaryAdmissionObserver = observer;
        const work = Promise.resolve().then(() => client.sdk.update(client.sdk.ref(client.db), patch));
        work.then(() => { settled = true; fulfilled = true; }, error => { settled = true; rejection = error; });
        try { await bounded(work, 'ordinary authenticated count-mirror admission'); }
        catch (error) { if (!settled) throw held('write-pending-or-deadline'); rejection = error; }
        record.fulfilled = fulfilled; record.rejectionValueKind = rejection === null ? 'null' : typeof rejection;
        record.backendCode = typeof rejection?.code === 'string' ? rejection.code : 'none';
        if (!current()) throw held('owner-changed-after-write');
        const typedDenial = !fulfilled && (provider.kind === 'native' ? /permission[_-]denied/i.test(record.backendCode) : ['22023', '42501', 'PT409'].includes(record.backendCode));
        if (!fulfilled && !typedDenial) throw held('unclassified-rejection');
        await bounded((async () => {
            await provider.settle();
            if (provider.kind === 'native') await provider.quiesce();
        })(), 'ordinary admission SDK quiescence');
        const after = await bounded(provider.snapshot(), 'ordinary admission after snapshot');
        provider.ordinaryAdmissionPhysical.after = after;
        record.afterPhysicalHash = digest(JSON.stringify(after.physical)); record.fullSnapshotUnchanged = equal(after, before);
        record.moneyUnchanged = equal(moneyOf(after.logical), moneyOf(before.logical));
        record.businessImageExact = equal(ordinaryAdmissionImage(after.logical), expected);
        record.countMirrorObserved = after.logical[T]?.[changed.id]?.count === 2
            && Object.values(after.logical[T]?.[changed.id]?.barcodes || {}).filter(value => value !== null && value !== undefined).length === 3;
        record.transport = ordinaryAdmissionTransport(provider, observer, operations, before, after);
        record.rawPurgeAttempts = provider.stats.backendAttempts; record.journalEmpty = journalRows().length === 0;
        if (!current() || provider.stats.backendAttempts !== 0 || !record.journalEmpty || !record.moneyUnchanged) throw held('ownership-counter-journal-or-financial-change');
        if (typedDenial && record.fullSnapshotUnchanged && record.transport.denialValid) {
            record.status = 'DENIED'; throw Object.assign(new Error('Ordinary source admission typed denial: ' + record.backendCode), { code: 'F03_ADMISSION_DENIED' });
        }
        if (!fulfilled || !record.businessImageExact || !record.countMirrorObserved || !record.transport.valid) throw held('ack-or-exact-effects-unproven');
        record.status = 'ACK_EXACT_MALFORMED_STATE'; return record;
    } catch (error) {
        if (record.status !== 'DENIED' && record.status !== 'HOLD') throw held('exception-or-snapshot-unavailable');
        throw error;
    } finally { provider.ordinaryAdmissionObserver = null; }
}
async function runEarlyGuardVectors(runtime, sql, origin, native) {
    requireCheck('early guard requires all controlled PASS empty journal and quiescent owner', fail === 0
        && !controlledTimingOverallFailed(timingResults, 0) && timingResults.every(row => row.canContinue === true)
        && controlledTimingFreshState(journalRows(), native.resourceReport()));
    await runGuardVectors(runtime, sql, origin);
    requireCheck('main cases require complete early guard and empty journal', fail === 0 && guardResults.length === GUARD_EXPECTED.length
        && guardResults.every(row => row.pass) && guardNativeResources?.closed === true && guardNativeResources.uncertain === false
        && controlledTimingFreshState(journalRows(), native.resourceReport()));
}
async function closeOrdinaryAdmissionHold(runtime, sql, provider) {
    const resources = [], errors = [];
    let retained = null, stopPromise;
    try {
        stopPromise = sql ? Promise.resolve(sql.H.stopForEvidence()).then(value => { retained = value; return value; }, error => {
            retained = error?.retentionEvidence ?? null; throw error;
        }) : Promise.resolve(null);
        stopPromise.catch(() => {});
    } catch (error) { stopPromise = Promise.reject(error); stopPromise.catch(() => {}); }
    const closers = [
        ['owned-pg-stop-retain', () => stopPromise],
        ['held-sdk-only', () => provider?.closeClient()],
        ['owned-sql-transports', () => sql?.close({ retainEvidence: true, stopPromise })],
        ['runtime-restore', () => runtime?.restore()]
    ];
    await Promise.all(closers.map(async ([name, close]) => {
        const entry = { name, status: 'PENDING' }; resources.push(entry);
        try { await bounded(Promise.resolve().then(close), 'held admission ' + name); entry.status = 'PASS'; }
        catch (error) { entry.status = 'INCOMPLETE'; entry.error = failureText(error); errors.push(name + ': ' + entry.error); }
    }));
    if (provider?.kind === 'native' && (provider.tasks.size || provider.client || provider.pendingApp || provider.startedTasks !== provider.settledTasks
        || provider.trace.summary().sockets.some(socket => !socket.closed))) errors.push('held native client not quiescent');
    return { status: errors.length ? 'INCOMPLETE' : 'PASS', resources, errors, retainedPg: retained,
        businessOutcome: 'UNKNOWN', rootEmpty: 'UNPROVEN', applicationDataDeleted: false, journalCleared: false, reused: false };
}
const GUARD_HISTORY = 'zoew_scan_history_cod_dod';
const NATIVE_LEXICAL_REFERENCE = Object.freeze({
    forwardHash: "7b0112ad1b7961d2e29d7813a9eb17fc7cc8c795da9ae964a6a5e4404aaf22b0",
    reverseHash: "2bc1d27d1b36f5130fdc8f0c4905ec8fee3a332bdb6f6c51b9d69d7b41defb49",
    baselineDriverHash: "9cbdfeb5c90da97e3736e63516630a88fa48b386cf9fe78d321b05198e798488",
    codeAndKeyPoints: [70, 48, 51, 95, 84, 73, 77, 73, 78, 71, 50, 52, 57, 95, 48],
    rows: [
        ["rules_string_unicode","smoke","b5bea41b6c623f7c09f1bf24dcae58ebab3c0cdd90ad966bc43a45b44867e12b","c8e960d1b3ff9920ca3f8383c0d6d509a20446b54efc895616d5838a41879f40",[],true,true],
        ["rules_string_unicode","escaped_A","a6db086ec8f83c5f3dcf02260587ecc6b0128bbec4780b4296d178d833bbe1f1","7aff1aaba8220421d8fee7b6c4e6c06b882ff9f7a9478f3eb96d61841bdfa062",[65],true,true],
        ["rules_string_unicode","literal_A","a3f2930fc02d28a81593cb863a20c873d59f8906b9de353d7de7dd88b5f013b6","da985307a3cbe390969b2a7564f872a3eb7521a820e63acdac88214a5181196d",[65],true,true],
        ["rules_string_unicode","escaped_u0041","a6db086ec8f83c5f3dcf02260587ecc6b0128bbec4780b4296d178d833bbe1f1","a0c406d6b969dba08b64667919ef339690848de27db6803914bf901e561d8050",[117,48,48,52,49],false,false],
        ["rules_string_unicode","literal_u0041","a3f2930fc02d28a81593cb863a20c873d59f8906b9de353d7de7dd88b5f013b6","754a4b1c06e8c291c080038faaf751696401358f1c5592d69d7479ccec8347aa",[117,48,48,52,49],false,false],
        ["rules_string_unicode","escaped_slash_u0041","a6db086ec8f83c5f3dcf02260587ecc6b0128bbec4780b4296d178d833bbe1f1","ff1e5044b70c894354911458302a13d6282fbe6e483354ba698902fb6b5cdda6",[92,117,48,48,52,49],false,false],
        ["rules_string_unicode","literal_slash_u0041","a3f2930fc02d28a81593cb863a20c873d59f8906b9de353d7de7dd88b5f013b6","f5a55882005f20360f2ece9367c23f796aa38459a18e9d884fa1d3e9c53dc659",[92,117,48,48,52,49],false,false],
        ["regex_unicode_outside","smoke","b5bea41b6c623f7c09f1bf24dcae58ebab3c0cdd90ad966bc43a45b44867e12b","867e3044f0cfa5ab6837225aa369ef5dd1ea26183fb022c04e861c60be6fd2fa",[],true,true],
        ["regex_unicode_outside","A","b96e7f2dd4c475f7a1e6195666ffc8159d94084344a62f22a815ffb46c783485","e014886f0dc8b95d78760a2a0a53fc177e8fdaab3a8e3e8679cff5772c09785d",[65],true,false],
        ["regex_unicode_outside","u0041","b96e7f2dd4c475f7a1e6195666ffc8159d94084344a62f22a815ffb46c783485","42d206c51834d8435718a307c40e8fbc9968e14e7b751851c12cd0877c4d9bae",[117,48,48,52,49],false,true],
        ["regex_unicode_outside","slash_u0041","b96e7f2dd4c475f7a1e6195666ffc8159d94084344a62f22a815ffb46c783485","bd2890a4d1148d32b43bd8f398fc9d5e8a324f73110e1eeb63b25a41c7dae675",[92,117,48,48,52,49],false,false],
        ["regex_unicode_outside","literal_A","4b326b9b4a51368e891ac74f3fc3aebd8a4e0e306da0bed53349e1f15f70540f","a6fbb8fa71d8ea05d3e6e2dd5105c6b74a6c91b523358ea4006788fa233ef709",[65],true,true],
        ["regex_unicode_class","smoke","b5bea41b6c623f7c09f1bf24dcae58ebab3c0cdd90ad966bc43a45b44867e12b","d90c007a9e454e6ec91fee72c23dee3b6f0ed96672010b1e6aa0d1221aafff76",[],true,true],
        ["regex_unicode_class","char_A","7cfe0f04d6be2dd6b0a54e12d5a1a22bc2fa7453fa7a63be612252da0e411ddd","49e414e74d6ef1334450fed8f3186a8e7a965673f87f9b6114228a299b81a544",[65],true,false],
        ["regex_unicode_class","char_u","7cfe0f04d6be2dd6b0a54e12d5a1a22bc2fa7453fa7a63be612252da0e411ddd","1d3100763883bfc3308c9be08cc7a13c17fb3526c4cb990077e2ed3e099a9151",[117],false,true],
        ["regex_unicode_class","char_0","7cfe0f04d6be2dd6b0a54e12d5a1a22bc2fa7453fa7a63be612252da0e411ddd","1b8c5236ad3f81ff9a46ebd83a91f0241e57ad84704359a8d3b2c401eb9e460e",[48],false,true],
        ["regex_unicode_class","char_4","7cfe0f04d6be2dd6b0a54e12d5a1a22bc2fa7453fa7a63be612252da0e411ddd","c13713a3915863b1fde1de0f116d80fc2263aa8e7bce223b7bef820602a8ecbb",[52],false,true],
        ["regex_unicode_class","char_1","7cfe0f04d6be2dd6b0a54e12d5a1a22bc2fa7453fa7a63be612252da0e411ddd","ea809b5781af90bee07416fdd964588c2b4902216f917fc7786b0169c6bc4553",[49],false,true],
        ["regex_unicode_class","literal_A","036ad1dbdce6f1661716b4a0133e3a28803640a90876ace6a7d05048b9218dc2","3ea276b417b4ef7148ec399801283d463ace8539856001b391ad0031f5fb9bc4",[65],true,true],
        ["regex_unicode_range","smoke","b5bea41b6c623f7c09f1bf24dcae58ebab3c0cdd90ad966bc43a45b44867e12b","c7797bea1b9e483b6b66b7b41a9afc13d12e97e67137c493551087e208c0e91c",[],true,true],
        ["regex_unicode_range","char_A","65512e5edd1e5eb9a6a76bc7227c2ebf6857a755028ef5ca595ee252070ef56a","330c16cad5899bd41a507b43a08c735085edbf76682613b50d5854a2323af3c5",[65],true,true],
        ["regex_unicode_range","char_B","65512e5edd1e5eb9a6a76bc7227c2ebf6857a755028ef5ca595ee252070ef56a","05fc80e7abf200b0d9bcdaf05adb74d0a9b6aa1ea67bd50176628db8af590a55",[66],true,true],
        ["regex_unicode_range","char_C","65512e5edd1e5eb9a6a76bc7227c2ebf6857a755028ef5ca595ee252070ef56a","a225f4cfa51d929847c6713c245ed41021f24191b24f2bb6e1b46fbbbb363614",[67],true,true],
        ["regex_unicode_range","char_F","65512e5edd1e5eb9a6a76bc7227c2ebf6857a755028ef5ca595ee252070ef56a","ea6af8389f4a5a6abf87aa039b2392c2e46bbc04655a1fd35ffe159831110b71",[70],false,true],
        ["regex_unicode_range","char_4","65512e5edd1e5eb9a6a76bc7227c2ebf6857a755028ef5ca595ee252070ef56a","cb2cb6144f1ead0e8534fd78209253621e813e10f04ff6a9703ca0d3830376cc",[52],false,true],
        ["regex_unicode_range","char_u","65512e5edd1e5eb9a6a76bc7227c2ebf6857a755028ef5ca595ee252070ef56a","972de0e1e9d611dd7d2f8dbd87ae10a7711e9bf3aabf827b8ce9a1ce101ce663",[117],false,true],
        ["regex_unicode_range","literal_B","f6ec7f5bf57fe95056a344eadadca116bd2c3006377d5860a4a2eb6d9a26fef7","2119ae794752571130a2a1bb46cfd08b694fe89da83630cf8dd3c64078112242",[66],true,true],
        ["regex_unicode_range","literal_F","f6ec7f5bf57fe95056a344eadadca116bd2c3006377d5860a4a2eb6d9a26fef7","385152d0687307058accf6a5bae6bcbb01b0cca96ad535b600300cdf1e6cd885",[70],false,false]
    ]
});
function nativeComponentExpectation(profileId, pair) {
    const lexical = ["rules_string_unicode", "regex_unicode_outside", "regex_unicode_class", "regex_unicode_range"];
    if (!lexical.includes(profileId)) return { expectedNative: pair.expected, nativeReference: null };
    const assert = require("assert/strict"), rows = NATIVE_LEXICAL_REFERENCE.rows.filter(row => row[0] === profileId && row[1] === pair.id);
    assert.equal(rows.length, 1, "Raw lexical pair has no unique measured baseline");
    const row = rows[0], points = value => [...value].map(character => character.codePointAt(0));
    assert.equal(pair.expressionHash, row[2], "Raw lexical expression changed; native remeasurement required");
    assert.equal(pair.payloadHash, row[3], "Raw lexical payload changed; native remeasurement required");
    assert.deepEqual(points(pair.payload.code), NATIVE_LEXICAL_REFERENCE.codeAndKeyPoints);
    assert.deepEqual(points(pair.payload.registryKey), NATIVE_LEXICAL_REFERENCE.codeAndKeyPoints);
    assert.deepEqual(points(pair.payload.probe), row[4]);
    assert.equal(pair.expected, row[5], "JavaScript lexical reference changed");
    return { expectedNative: row[6], nativeReference: { forwardHash: NATIVE_LEXICAL_REFERENCE.forwardHash, reverseHash: NATIVE_LEXICAL_REFERENCE.reverseHash,
        baselineDriverHash: NATIVE_LEXICAL_REFERENCE.baselineDriverHash, expressionHash: row[2], payloadHash: row[3] } };
}
function nativeComponentPlan() {
    const assert = require('assert/strict'), ts = require(path.join(REPO, 'ZoeW/node_modules/typescript'));
    const file = 'supabase/scripts/rtdb-canonical-key.cjs';
    const { NATIVE_F03_CANONICAL_GUARD: guard } = require(path.join(ROOT, file));
    sourceHashes[file] = digest(fs.readFileSync(path.join(ROOT, file)));
    const prefix = 'const value = ', sf = ts.createSourceFile('component.js', prefix + guard + ';', ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    assert.equal(sf.parseDiagnostics.length, 0);
    const unwrap = node => ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node;
    const flatten = node => { node = unwrap(node); return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? [...flatten(node.left), ...flatten(node.right)] : [node]; };
    const clauses = flatten(sf.statements[0].declarationList.declarations[0].initializer);
    assert.equal(clauses.length, 7);
    const match = node => { node = unwrap(node); assert.ok(ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'matches'); return node; };
    for (const index of [3, 4, 5]) assert.ok(ts.isPrefixUnaryExpression(clauses[index]) && clauses[index].operator === ts.SyntaxKind.ExclamationToken);
    const leading = match(clauses[4].operand), trailing = match(clauses[5].operand), marker = match(clauses[6]);
    const stripRegexWhitespace = input => {
        let node = unwrap(input);
        for (const point of [9, 10, 11, 12, 13, 0x2028, 0x2029].reverse()) {
            assert.ok(ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'replace');
            assert.equal(node.arguments.length, 2);
            assert.ok(ts.isStringLiteral(node.arguments[0]) && ts.isStringLiteral(node.arguments[1]));
            assert.equal(node.arguments[0].text, String.fromCodePoint(point)); assert.equal(node.arguments[1].text, ' ');
            node = unwrap(node.expression.expression);
        }
        return node;
    };
    assert.equal(trailing.expression.expression.getText(sf), leading.expression.expression.getText(sf));
    const decodedNode = stripRegexWhitespace(leading.expression.expression), decoded = decodedNode.getText(sf);
    assert.equal(stripRegexWhitespace(trailing.expression.expression).getText(sf), decoded);
    const sentinel = stripRegexWhitespace(marker.expression.expression);
    assert.ok(ts.isCallExpression(sentinel) && ts.isPropertyAccessExpression(sentinel.expression) && sentinel.expression.name.text === 'replace');
    assert.equal(sentinel.arguments.length, 2); assert.equal(sentinel.arguments[0].getText(sf), decoded); assert.equal(sentinel.arguments[1].text, '.');
    const encoded = sentinel.expression.expression.getText(sf), key = clauses[2].left.expression.getText(sf), uppercaseCalls = [];
    const visit = node => { if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'toUpperCase') uppercaseCalls.push(node); ts.forEachChild(node, visit); };
    visit(sentinel); assert.equal(uppercaseCalls.length, 1);
    const uppercase = uppercaseCalls[0], premapped = uppercase.expression.expression, codeType = unwrap(clauses[0]);
    assert.equal(uppercase.arguments.length, 0);
    assert.ok(ts.isCallExpression(premapped) && ts.isPropertyAccessExpression(premapped.expression) && premapped.expression.name.text === 'replace');
    assert.equal(premapped.arguments.length, 2); assert.equal(premapped.arguments[0].text, '\u1c8a'); assert.equal(premapped.arguments[1].text, '\u1c89');
    assert.ok(ts.isCallExpression(codeType) && ts.isPropertyAccessExpression(codeType.expression) && codeType.expression.name.text === 'isString');
    assert.equal(premapped.expression.expression.getText(sf), codeType.expression.expression.getText(sf) + '.val()');
    const upper = uppercase.getText(sf);
    const component = index => clauses[index].getText(sf), conditions = [3, 4, 5, 6].map(index => ({ index, expression: component(index), offset: clauses[index].getStart(sf) - prefix.length }));
    assert.ok(conditions.every(item => guard.slice(item.offset, item.offset + item.expression.length) === item.expression));
    const profiles = [], value = 'F03_TIMING249_0';
    const profile = id => { const out = { id, pairs: [] }; profiles.push(out); return out; };
    const add = (out, id, expression, code, registryKey, probe, expected) => {
        const basis = { id: out.id + '_' + id, expression, code, registryKey, probe };
        const payload = { code, registryKey, probe, diagnosticHash: digest(JSON.stringify(basis)) };
        out.pairs.push({ id, expression, expressionHash: digest(expression), payload, payloadHash: digest(JSON.stringify(payload)), expected });
    };
    const actual = profile('actual_guard_components');
    const casefold = profile('uppercase_contract'), helpers = profile('value_helpers'), literalDot = profile('literal_dot_matcher');
    for (const [mode, registryKey] of [['matching', value], ['wrong_key', 'F03_COMPONENT_WRONG']]) {
        const same = mode === 'matching';
        for (const [id, expression, expected] of [
            ['types', clauses.slice(0, 3).map(node => node.getText(sf)).join(' && '), true],
            ['unsafe', component(3), true], ['leading', component(4), true], ['trailing', component(5), true], ['sentinel_match', component(6), same], ['whole_guard', guard, same]
        ]) add(actual, mode + '_' + id, expression, value, registryKey, '', expected);
        add(casefold, mode + '_uppercase', upper + ' === ' + key, value, registryKey, '', same);
        for (const [id, expression, expected] of [
            ['decoded', decoded + ' === ' + key, true], ['encoded', encoded + ' === ' + key, same],
            ['sentinel_dot', sentinel.getText(sf) + ' === "."', same], ['sentinel_length', sentinel.getText(sf) + '.length === 1', same]
        ]) add(helpers, mode + '_' + id, expression, value, registryKey, '', expected);
    }
    add(literalDot, 'literal_dot', '".".matches(' + marker.arguments[0].getText(sf) + ')', value, value, '', true);
    for (const id of ['unicode-sharp-s', 'unicode-turkish-i', 'unicode-recent-1c8a']) {
        const vector = GUARD_VECTORS.find(item => item.id === id); assert.ok(vector && typeof vector.key === 'string');
        add(casefold, id.replace(/-/g, '_'), upper + ' === ' + key, vector.code, vector.key, '', true);
    }
    for (const [id, code, registryKey, expected] of [
        ['capital_1c89', '\u1c89', '\u1c89', true],
        ['repeated_1c8a', '\u1c8a\u1c8a', '\u1c89\u1c89', true],
        ['mixed_1c8a', '\u1c8aaß', '\u1c89ASS', true],
        ['old_lowercase_key', '\u1c8a', '\u1c8a', false]
    ]) {
        assert.equal(guardOracle(code) === registryKey, expected);
        add(casefold, 'neighbor_' + id + '_uppercase', upper + ' === ' + key, code, registryKey, '', expected);
        add(casefold, 'neighbor_' + id + '_whole_guard', guard, code, registryKey, '', expected);
    }
    const probe = "newData.child('probe').val()";
    const strings = profile('rules_string_unicode');
    for (const [id, text] of [['A', 'A'], ['u0041', 'u0041'], ['slash_u0041', '\\u0041']]) {
        add(strings, 'escaped_' + id, probe + ' === "\\u0041"', value, value, text, text === 'A');
        add(strings, 'literal_' + id, probe + ' === "A"', value, value, text, text === 'A');
    }
    const outside = profile('regex_unicode_outside');
    for (const [id, text] of [['A', 'A'], ['u0041', 'u0041'], ['slash_u0041', '\\u0041']]) add(outside, id, probe + '.matches(/^\\u0041$/)', value, value, text, text === 'A');
    add(outside, 'literal_A', probe + '.matches(/^A$/)', value, value, 'A', true);
    const single = profile('regex_unicode_class');
    for (const text of ['A', 'u', '0', '4', '1']) add(single, 'char_' + text, probe + '.matches(/^[\\u0041]$/)', value, value, text, text === 'A');
    add(single, 'literal_A', probe + '.matches(/^[A]$/)', value, value, 'A', true);
    const range = profile('regex_unicode_range');
    for (const text of ['A', 'B', 'C', 'F', '4', 'u']) add(range, 'char_' + text, probe + '.matches(/^[\\u0041-\\u0043]$/)', value, value, text, ['A', 'B', 'C'].includes(text));
    for (const text of ['B', 'F']) add(range, 'literal_' + text, probe + '.matches(/^[A-C]$/)', value, value, text, text === 'B');
    assert.equal(profiles.length, 8); assert.equal(actual.pairs.length, 12); assert.equal(casefold.pairs.length, 13);
    for (const out of profiles) {
        out.pairs.unshift({ id: 'smoke', expression: 'true', expressionHash: digest('true'), payload: { code: value, registryKey: value, probe: '', diagnosticHash: digest('smoke:' + out.id) }, expected: true });
        for (const pair of out.pairs) {
            pair.payloadHash = digest(JSON.stringify(pair.payload));
            Object.assign(pair, nativeComponentExpectation(out.id, pair));
        }
        assert.equal(new Set(out.pairs.map(pair => pair.id)).size, out.pairs.length);
    }
    const plan = { guardHash: digest(guard), templateHash: sourceHashes[file], conditions,
        receivers: { originalDecoded: decoded, originalEncoded: encoded, originalSentinel: sentinel.getText(sf), effectiveUpper: upper,
            normalizedDecoded: leading.expression.expression.getText(sf), normalizedSentinel: marker.expression.expression.getText(sf) },
        profiles, uid: 'f03-native-owner', canonicalProof: false };
    plan.manifestHash = digest(JSON.stringify(plan));
    const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
    return freeze(plan);
}
function nativeComponentPolicy(profile, uid) {
    const children = {};
    for (const pair of profile.pairs) for (const inverse of [false, true]) {
        const gate = 'auth != null && auth.uid === ' + JSON.stringify(uid) + " && newData.hasChildren(['code','registryKey','probe','diagnosticHash'])"
            + " && newData.child('code').isString() && newData.child('registryKey').isString() && newData.child('probe').isString()"
            + " && newData.child('diagnosticHash').val() === " + JSON.stringify(pair.payload.diagnosticHash);
        children[pair.id + (inverse ? '_not' : '_e')] = { '.write': gate + ' && (' + (inverse ? '!(' + pair.expression + ')' : pair.expression) + ')',
            '.validate': "newData.hasChildren(['code','registryKey','probe','diagnosticHash'])", code: { '.validate': true }, registryKey: { '.validate': true },
            probe: { '.validate': true }, diagnosticHash: { '.validate': true }, '$other': { '.validate': false } };
    }
    return JSON.stringify({ rules: { '.read': false, '.write': false, probes: children } });
}
class NativeComponentNamespace extends NativeNamespace {
    constructor(base, profile, uid, transport = request) { super(base, transport); this.profile = profile; this.uid = uid; this.diagnosticLoads = 0; this.initialEmpty = false; this.loadDiagnostics = []; }
    async rules(body, cleanup) {
        const diagnostic = { profile: this.profile.id, phase: cleanup ? 'diagnostic-cleanup-rules' : 'minimal-component-rules', canonicalProof: false,
            rulesHash: digest(body), httpStatus: null, bodyStatus: 'UNAVAILABLE', bodyOutcome: 'UNKNOWN', parserError: null };
        this.loadDiagnostics.push(diagnostic);
        const target = new URL(this.base.origin + '/.settings/rules.json'); target.searchParams.set('ns', this.ns);
        try {
            const response = await bounded(this.send(target, { method: 'PUT', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body }), 'component rules response');
            diagnostic.httpStatus = response.status;
            if (this.uncertain) throw new Error('Component rules owner became uncertain');
            if (response.status !== 200) {
                const text = await bounded(response.text(), 'component rules rejection body'); Object.assign(diagnostic, rulesParserDiagnostic(text));
                if (this.uncertain) throw new Error('Component rules body owner became uncertain');
                if (!cleanup && response.status === 400 && diagnostic.bodyOutcome === 'OBSERVED') { diagnostic.knownRefused = true; return false; }
                throw new Error('Component rules outcome unavailable: HTTP ' + response.status);
            }
            diagnostic.bodyStatus = 'NOT_NEEDED'; diagnostic.bodyOutcome = 'NOT_NEEDED';
            if (cleanup) this.cleanupRuleWrites++; else this.diagnosticLoads++;
            return true;
        } catch (error) { this.uncertain = true; throw error; }
    }
    async start() {
        if (this.diagnosticLoads || this.closed || await this.owner() !== null) throw new Error('Component namespace was not fresh');
        if (this.uncertain) throw new Error('Component freshness owner became uncertain');
        this.initialEmpty = true; return this.rules(nativeComponentPolicy(this.profile, this.uid), false);
    }
    async owner(node = '', method = 'GET', value) {
        if (method !== 'GET' && (this.uncertain || this.closed)) throw new Error('Component mutation refused after uncertain ownership');
        return super.owner(node, method, value);
    }
    async acquire(provider) {
        if (this.active || this.closed || this.uncertain || this.diagnosticLoads !== 1) throw new Error('Component namespace unavailable');
        this.active = provider;
        if (await this.owner() !== null || this.uncertain) { this.uncertain = true; throw new Error('Component namespace not empty or current before client'); }
        this.beforeEmpty++;
    }
    async close() {
        if (!this.initialEmpty || this.active || this.uncertain || this.requests.size) throw new Error('Component namespace cleanup not proven');
        await this.rules(JSON.stringify({ rules: { '.read': false, '.write': false } }), true);
        if (this.uncertain) throw new Error('Component cleanup became uncertain');
        await this.owner('', 'DELETE');
        const remaining = await this.owner();
        if (this.uncertain || remaining !== null) throw new Error('Component namespace final root not proven empty'); this.closed = true;
    }
    resourceReport() { return { ...super.resourceReport(), canonicalProof: false, diagnosticLoads: this.diagnosticLoads, initialEmpty: this.initialEmpty, loadDiagnostics: this.loadDiagnostics }; }
}
async function observeNativeComponent(provider, pair, inverse, budget) {
    const leaf = pair.id + (inverse ? '_not' : '_e'), payload = clone(pair.payload), ops = [{ k: 'set', p: ['probes', leaf], v: payload }];
    const result = { leaf, inverse, payloadHash: pair.payloadHash, patchHash: digest(JSON.stringify(updateOf(ops))), expressionHash: pair.expressionHash,
        outcome: 'UNKNOWN_HOLD', fulfilled: null, payloadCodePoints: Object.fromEntries(['code', 'registryKey', 'probe'].map(key => [key, [...payload[key]].map(value => value.codePointAt(0))])) };
    try {
        if (digest(JSON.stringify(payload)) !== pair.payloadHash) throw new Error('Component payload changed');
        const beforeBudget = budget(), before = await bounded(provider.owner(), 'component pre-read', beforeBudget);
        result.beforeHash = digest(JSON.stringify(before));
        const quietBudget = budget(); await bounded(provider.quiesce(), 'component trace window quiescence', quietBudget);
        if (provider.trace.droppedEvents || provider.trace.observerErrors || provider.trace.sockets.some(socket => socket.awaitingMergeAcks)) throw new Error('Component trace window is not lossless and settled');
        provider.trace.events.splice(0);
        const priorAttempts = provider.stats.backendAttempts, writeBudget = budget();
        const response = await bounded(provider.rawBackend(ops), 'ordinary authenticated component write', writeBudget)
            .then(value => ({ fulfilled: true, value, rejection: null }), rejection => ({ fulfilled: false, rejection }));
        Object.assign(result, { fulfilled: response.fulfilled, rejectionKind: response.rejection === null ? 'null' : typeof response.rejection,
            backendCode: String(response.rejection?.code || '') });
        const afterBudget = budget(), after = await bounded(provider.owner(), 'component post-read', afterBudget);
        result.afterHash = digest(JSON.stringify(after));
        const acks = provider.trace.events.filter(event => event.phase === 'merge-ack-observed' && event.patchHash === result.patchHash);
        Object.assign(result, { ackCount: acks.length, ackStatus: acks[0]?.status ?? null });
        const expected = clone(before || {}); expected.probes ||= {}; expected.probes[leaf] = payload;
        const attempted = provider.stats.backendAttempts === priorAttempts + 1 && acks.length === 1;
        const lossless = provider.trace.droppedEvents === 0 && provider.trace.observerErrors === 0;
        const accepted = lossless && attempted && response.fulfilled && acks[0].status === 'ok' && equal(after, expected);
        const denied = lossless && attempted && !response.fulfilled && /permission[_-]denied/i.test(result.backendCode) && acks[0].status === 'permission_denied'
            && equal(after, before) && after?.probes?.[leaf] === undefined;
        result.outcome = accepted ? 'ACK_EXACT' : denied ? 'DENIED_ABSENT' : 'UNKNOWN_HOLD';
    } catch (error) { result.error = failureText(error); result.errorKind = error === null ? 'null' : typeof error; }
    result.wireEvents = provider.trace.events.slice(); result.observerErrors = provider.trace.observerErrors; result.droppedEvents = provider.trace.droppedEvents;
    if (result.outcome === 'UNKNOWN_HOLD') provider.namespace.uncertain = true;
    return result;
}
function classifyNativeComponent(observations) {
    if (observations.length !== 2 || observations.some(row => row.outcome === 'UNKNOWN_HOLD')) return { status: 'UNKNOWN_HOLD', value: null };
    const yes = observations.find(row => !row.inverse), no = observations.find(row => row.inverse);
    if (!yes || !no) return { status: 'UNKNOWN_HOLD', value: null };
    if (yes.outcome === 'ACK_EXACT' && no.outcome === 'DENIED_ABSENT') return { status: 'BOOLEAN', value: true };
    if (yes.outcome === 'DENIED_ABSENT' && no.outcome === 'ACK_EXACT') return { status: 'BOOLEAN', value: false };
    return { status: yes.outcome === 'DENIED_ABSENT' && no.outcome === 'DENIED_ABSENT' ? 'GATE_OR_EVALUATION_ERROR' : 'RULE_OR_HARNESS_CONTRADICTION', value: null };
}
function persistNativeComponents() {
    if (process.env.F03_PARITY_RESULT) fs.writeFileSync(path.resolve(process.env.F03_PARITY_RESULT + '.components.json'), JSON.stringify(nativePredicateComponents, null, 2) + '\n');
}
async function runNativePredicateComponents(runtime, origin) {
    const plan = nativeComponentPlan(), started = process.hrtime.bigint();
    const originalJournal = JSON.stringify(journalRows());
    if (originalJournal !== '[]') throw new Error('Component phase refuses any retained original journal');
    nativePredicateComponents = { status: 'RUNNING', canonicalProof: false, manifest: plan, phaseLimitMs: TIMING_PHASE_MS, profiles: [] };
    const budget = () => { const left = TIMING_PHASE_MS - Number(process.hrtime.bigint() - started) / 1e6; if (left <= 0) throw new Error('Component phase deadline exceeded'); return Math.min(WAIT_MS, left); };
    for (const profile of plan.profiles) {
        const ns = new NativeComponentNamespace(origin, profile, plan.uid), record = { id: profile.id, namespace: ns.ns, policyHash: digest(nativeComponentPolicy(profile, plan.uid)), pairs: [], cleanup: false };
        nativePredicateComponents.profiles.push(record); let provider, primary, primaryPresent = false;
        try {
            const loadBudget = budget(), loaded = await bounded(ns.start(), 'fresh component profile rules', loadBudget); record.loaded = loaded; persistNativeComponents();
            if (loaded) {
                provider = new NativeProvider(runtime, ns, { id: 'component-' + profile.id }, source(1, 'component'));
                if (provider.uid !== plan.uid || journalRows().length) throw new Error('Component client owner or empty journal precondition failed');
                const setupBudget = budget(); await bounded(provider.setup({}), 'component client setup', setupBudget);
                record.setupTrace = provider.trace.summary();
                for (const pair of profile.pairs) {
                    const result = { id: pair.id, expectedReference: pair.expected, expectedNative: pair.expectedNative, nativeReference: pair.nativeReference, expressionHash: pair.expressionHash, observations: [] }; record.pairs.push(result);
                    for (const inverse of [false, true]) {
                        const observation = await observeNativeComponent(provider, pair, inverse, budget); result.observations.push(observation); persistNativeComponents();
                        if (observation.outcome === 'UNKNOWN_HOLD') throw new Error('Unknown component write; no new dispatch permitted');
                    }
                    Object.assign(result, classifyNativeComponent(result.observations)); persistNativeComponents();
                    if (result.status === 'RULE_OR_HARNESS_CONTRADICTION') { ns.uncertain = true; throw new Error('Component complementary rules both admitted'); }
                    if (pair.id === 'smoke' && (result.status !== 'BOOLEAN' || result.value !== true)) throw new Error('Component smoke gate failed');
                }
            }
        } catch (error) { ns.uncertain = true; primaryPresent = true; primary = error; record.error = failureText(error); }
        finally {
            try { if (JSON.stringify(journalRows()) !== originalJournal) throw new Error('Component phase changed original journal evidence'); }
            catch (error) { ns.uncertain = true; record.journalError = failureText(error); if (!primaryPresent) { primaryPresent = true; primary = error; } }
            try { if (provider) await bounded(provider.close(), 'component original client quiescence'); await bounded(ns.close(), 'component namespace closed default-deny'); record.cleanup = true; }
            catch (error) { ns.uncertain = true; record.cleanupError = failureText(error); if (!primaryPresent) { primaryPresent = true; primary = error; } }
            record.resources = ns.resourceReport(); record.loadDiagnostics = ns.loadDiagnostics;
            if (provider) record.clientResources = provider.resourceReport();
            try { persistNativeComponents(); }
            catch (error) { record.checkpointError = failureText(error); if (!primaryPresent) { ns.uncertain = true; primaryPresent = true; primary = error; record.resources = ns.resourceReport(); } }
        }
        if (primaryPresent) {
            nativePredicateComponents.status = 'HOLD_ABORT';
            try { persistNativeComponents(); } catch (error) { record.checkpointError = failureText(error); }
            throw primary;
        }
    }
    nativePredicateComponents.status = 'OBSERVATIONS_COMPLETE';
    nativePredicateComponents.jsParity = nativePredicateComponents.profiles.every(profile => profile.loaded && profile.pairs.every(pair => pair.status === 'BOOLEAN' && pair.value === pair.expectedReference));
    nativePredicateComponents.nativeDialectConformant = nativePredicateComponents.profiles.every(profile => profile.loaded && profile.cleanup
        && profile.pairs.every(pair => pair.status === 'BOOLEAN' && pair.value === pair.expectedNative));
    nativePredicateComponents.conformant = nativePredicateComponents.nativeDialectConformant;
    nativePredicateComponents.conformanceBasis = 'Hash-bound native measurements for unchanged finite raw lexical probes; JavaScript canonical contract for all other probes';
    nativePredicateComponents.elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    persistNativeComponents();
    if (!nativePredicateComponents.jsParity) console.log('         JavaScript reference parity is false; raw lexical native dialect observations remain explicit');
    if (!nativePredicateComponents.nativeDialectConformant) { fail++; console.error('  FAIL  native component contract differs; all observations retained before original timing phase'); }
}
function guardFixture(scenario) {
    const row = source(2, 'f03_guard_' + scenario.vector.id.replace(/-/g, '_'));
    row.barcodes['0'].code = scenario.vector.code;
    row.barcodes['1'].code = 'F03_GUARD_NEIGHBOR';
    const seed = image(row), history = source(1, 'f03_guard_history');
    delete history.deletedAt; delete history.trashGeneration;
    seed[GUARD_HISTORY] = { [history.id]: history };
    if (scenario.mode === 'mismatch') seed[R][scenario.vector.badKey] = true;
    return { row, seed };
}
function guardProtected(provider, snapshot) {
    const roots = [GUARD_HISTORY, D, M];
    return provider.kind === 'native' ? Object.fromEntries(roots.map(root => [root, snapshot.physical?.[root] ?? null]))
        : snapshot.physical.docs.filter(doc => roots.includes(doc.root));
}
async function runGuardCase(provider, scenario) {
    const before = await provider.snapshot(), protectedBefore = guardProtected(provider, before);
    const ops = packet(provider.row, { uid: provider.uid, scope: provider.scope });
    const check = (label, condition, detail) => {
        if (!GUARD_FAMILY[scenario.mode].includes(label)) throw new Error('Unknown guard assertion ID ' + label);
        guardCheck(label, condition, detail);
    };
    check('seed-proven', ops.length === packetSize(2) && provider.row.barcodes['0'].code === scenario.vector.code
        && opIndex(ops, R, scenario.vector.key) !== -1 && receiptOp(ops, '0').v.registryKey === scenario.vector.key
        && guardOracle(provider.row.barcodes['0'].code) === scenario.vector.key
        && before.logical[R][scenario.vector.key] === true && before.logical[R].F03_GUARD_NEIGHBOR === true
        && (scenario.mode === 'matching' || before.logical[R][scenario.vector.badKey] === true)
        && Object.keys(before.logical[T]).length === 1 && Object.keys(before.logical[P]).length === 0 && Object.keys(before.logical[G]).length === 0
        && moneyOf(before.logical)[D][DAY].codDollar === 37 && moneyOf(before.logical)[M][MONTH].totalCount === 11
        && (provider.kind === 'native' ? !!protectedBefore[GUARD_HISTORY]?.f03_guard_history : protectedBefore.some(doc => doc.root === GUARD_HISTORY)));
    if (scenario.mode === 'mismatch') rekey(ops, '0', scenario.vector.badKey);
    const originalOps = clone(ops), patchHash = digest(JSON.stringify(updateOf(originalOps)));
    const response = await bounded(provider.rawBackend(ops, 'rpc'), 'guard raw authenticated backend').then(value => ({ fulfilled: true, value, rejection: null }), rejection => ({ fulfilled: false, value: null, rejection }));
    if (provider.kind === 'native' && !response.fulfilled && !/permission[_-]denied/i.test(String(response.rejection?.code || ''))) provider.namespace.uncertain = true;
    const after = await provider.snapshot(), backendCode = String(response.rejection?.code || '');
    const evidence = backendSnapshotEvidence(provider, originalOps, before, after, response.rejection, moneyOf(before.logical));
    provider.guardEvidence = evidence;
    provider.guardOutcome = { backendCode, backendFulfilled: response.fulfilled, rejectionValueKind: response.rejection === null ? 'null' : typeof response.rejection,
        patchHash, operationCount: originalOps.length,
        protectedBeforeHash: digest(JSON.stringify(protectedBefore)), protectedAfterHash: digest(JSON.stringify(guardProtected(provider, after))) };
    const nativeAcks = provider.kind === 'native' ? provider.trace.events.filter(event => event.phase === 'merge-ack-observed' && event.patchHash === patchHash) : [];
    check('backend-attempt-reached', provider.stats.backendAttempts === 1 && (provider.kind !== 'native'
        || nativeAcks.length === 1 && ['ok', 'permission_denied'].includes(nativeAcks[0].status)),
    { backendCode, nativeAckCount: nativeAcks.length });
    if (scenario.mode === 'matching') {
        check('backend-accepted', response.fulfilled === true && (provider.kind === 'native'
            || response.value?.ok === true && response.value?.purge?.outcome === 'applied' && !response.value?.replayed), { backendCode });
        check('all-original-effects', evidence.status === 'OBSERVED' && evidence.everyRequestedEffectObserved
            && Object.keys(after.logical[T]).length === 0 && Object.keys(after.logical[R]).length === 0
            && Object.keys(after.logical[P]).length === 2 && Object.keys(after.logical[G]).length === 1);
        check('all-receipt-members', originalOps.filter(op => op.p[0] === P).every(op => equal(after.logical[P][op.p[1]], op.v)
            && guardOracle(op.v.code) === op.v.registryKey) && after.logical[P][receiptOp(originalOps, '0').p[1]].code === scenario.vector.code
            && rtdbEqual(after.logical[G][provider.row.id], consumptionOp(originalOps).v));
    } else {
        check('backend-typed-denial', response.fulfilled === false && (provider.kind === 'native' ? /permission[_-]denied/i.test(backendCode)
            : ['22023', '42501', 'PT409'].includes(backendCode)), { backendCode });
        check('exact-zero-effects', equal(after, before) && evidence.status === 'OBSERVED' && evidence.exactControlledSnapshotUnchanged);
    }
    check('money-history-unchanged', equal(guardProtected(provider, after), protectedBefore));
    check('raw-bypassed-preflight', provider.stats.executeRequests === 0 && provider.stats.captures.length === 0 && journalRows().length === 0);
    return { logical: logicalForComparison(after.logical) };
}
async function runGuardVectors(runtime, sql, origin) {
    const namespace = new NativeNamespace(origin);
    try {
        await namespace.start(); guardEngineStarted = true;
        for (const scenario of GUARD_CASES) {
            const comparisons = [];
            for (const providerName of ['native', 'supabase']) {
                if (journalRows().length || namespace.uncertain || namespace.active || namespace.requests.size) throw new Error('Guard fresh fixture refused retained intent or uncertain owner');
                window.localStorage.clear(); window.sessionStorage.clear(); runtime.api.firebaseState.authGeneration++;
                const { row, seed } = guardFixture(scenario);
                const provider = providerName === 'native' ? new NativeProvider(runtime, namespace, scenario, row) : new SupabaseProvider(runtime, sql, scenario, row);
                activeCase = { id: scenario.id, provider: providerName };
                const start = guardChecks.length, inputFingerprint = digest(JSON.stringify(seed));
                let value = null, error = null, cleaned = false;
                try { await provider.setup(seed); value = await runGuardCase(provider, scenario); }
                catch (failure) { error = String(failure?.stack || failure); console.error(error); }
                finally {
                    try { await bounded(provider.close(), 'close guard fixture client'); cleaned = true; }
                    catch (failure) { if (providerName === 'native') namespace.uncertain = true; error ||= String(failure?.stack || failure); }
                }
                const checks = guardChecks.slice(start), expected = GUARD_FAMILY[scenario.mode];
                const coherent = !error && cleaned && checks.length === expected.length
                    && expected.every(label => checks.filter(check => check.label === label && check.pass).length === 1);
                guardResults.push({ id: scenario.id, vectorId: scenario.vector.id, mode: scenario.mode, provider: providerName, inputFingerprint,
                    pass: coherent, assertions: checks, cleanup: cleaned, error, rawBackendEvidence: provider.guardEvidence ?? null, ...provider.guardOutcome, ...value,
                    ...(providerName === 'native' ? { resources: provider.resourceReport(), diagnostic: provider.trace.summary() } : {}) });
                activeCase = null;
                if (!coherent) throw new Error('Guard case incomplete; aborting without another backend intent: ' + providerName + ':' + scenario.id);
                comparisons.push(value.logical);
            }
            guardCheck('matched-provider-state:' + scenario.id, equal(comparisons[0], comparisons[1]), undefined, true);
        }
        guardCheck('all-guard-case-provider-assertion-IDs-executed-once', guardResults.length === GUARD_EXPECTED.length
            && GUARD_EXPECTED.every(expected => guardResults.filter(row => row.id === expected.id && row.provider === expected.provider && row.pass).length === 1)
            && guardChecks.length === GUARD_EXPECTED.reduce((sum, entry) => sum + entry.assertions.length, 0), undefined, true);
    } finally {
        try { await bounded(namespace.close(), 'close guard native namespace'); }
        finally { guardNativeResources = namespace.resourceReport(); }
    }
    guardCheck('guard-native-namespace-quiescent-empty-and-closed', guardNativeResources?.canonicalLoads === 1 && guardNativeResources.cleanupRuleWrites === 1
        && guardNativeResources.beforeEmpty === GUARD_CASES.length && guardNativeResources.afterEmpty === GUARD_CASES.length
        && guardNativeResources.closed === true && guardNativeResources.active === false && guardNativeResources.uncertain === false && guardNativeResources.pendingRequests === 0, undefined, true);
}
function secondRow(row) { return source(2, row.id + '_b'); }
function seedOf(scenario, row) {
    const seed = image(row);
    if (scenario.group) {
        const other = image(secondRow(row));
        for (const root of [T, R]) Object.assign(seed[root], other[root]);
    }
    if (scenario.fault === 'cert-count-larger') seed[T][row.id].count = 3;
    return seed;
}
async function faultedPacket(provider, scenario, context) {
    const row = clone(provider.row);
    if (scenario.fault === 'cert-count-larger') row.count = 3;
    if (scenario.priorRestore) await provider.patch(G + '/' + row.id, { v: 1, sourceId: row.id, generation: 0, kind: 'restore', actorUid: provider.uid,
        scope: provider.scope, deletedAt: row.deletedAt - 5, rowBirth: row.createdAt, token: 'f03_prior_restore_token', targetId: 'f03_prior_target' });
    if (scenario.family === 'legacy') return legacyPacket(row, context);
    if (scenario.fault === 'count-mirror' || scenario.fault === 'count-mirror-receipted') {
        const ops = packet(row, context), changed = clone(provider.row);
        changed.barcodes['2'] = { code: 'F03_EXTRA_ACTUAL_MEMBER', cod: 1, dod: 0, isClosed: false, createdAt: changed.createdAt + 2 };
        await runOrdinaryCountAdmission(provider, changed);
        return scenario.fault === 'count-mirror' ? ops : packet(changed, context);
    }
    const ops = packet(row, context), certificate = consumptionOp(ops, row.id).v;
    const first = receiptOp(ops, '0', row.id), next = receiptOp(ops, '1', row.id);
    const without = (list, item) => list.splice(list.indexOf(item), 1);
    switch (scenario.fault) {
    case undefined: case 'collision': break;
    case 'wrong-key': rekey(ops, '0', 'F03_UNRELATED_KEY'); await provider.patch(R + '/F03_UNRELATED_KEY', true); break;
    case 'missing-pair': ops.splice(opIndex(ops, R, first.v.registryKey), 1); break;
    case 'cert-missing-link': delete certificate.members['1'].p; break;
    case 'cert-wrong-ordinal': certificate.members['1'].o = 5; break;
    case 'cert-first-wrong': certificate.first = '1'; break;
    case 'cert-members-missing': delete certificate.members; break;
    case 'cert-keys-wrong': certificate.keys[first.v.registryKey] = next.v.id; break;
    case 'cert-keys-missing': delete certificate.keys; break;
    case 'cert-duplicate-ordinal': certificate.members['2'] = { o: 1, id: certificate.members['2'].id, p: '0' }; break;
    case 'cert-count-larger': break;
    case 'borrowed-receipt': {
        const borrowed = { ...clone(first.v), id: 'release_' + digest('borrowed:' + row.id).slice(0, 32), deletedAt: row.deletedAt - 1000 };
        await provider.patch(P + '/' + borrowed.id, borrowed);
        without(ops, first); certificate.members['0'].id = borrowed.id; certificate.keys[first.v.registryKey] = borrowed.id;
        break;
    }
    case 'shared-receipt': without(ops, next); certificate.members['1'].id = first.v.id; delete certificate.keys[next.v.registryKey]; break;
    case 'extra-receipt': {
        const ghost = { ...clone(first.v), id: 'release_' + digest('ghost:' + row.id).slice(0, 32), slot: '7', code: 'F03_GHOST_MEMBER', registryKey: 'F03_GHOST_MEMBER' };
        ops.splice(ops.length - 1, 0, { k: 'set', p: [R, ghost.registryKey], v: null }, { k: 'set', p: [P, ghost.id], v: ghost });
        certificate.keys[ghost.registryKey] = ghost.id;
        break;
    }
    case 'swapped-pointers': certificate.members['0'].id = next.v.id; certificate.members['1'].id = first.v.id; break;
    case 'slot-delete-without-receipt': without(ops, next); break;
    case 'container-delete': {
        const slots = ops.filter(op => op.p[0] === T && op.p.length === 4);
        for (const op of slots) without(ops, op);
        ops.unshift({ k: 'set', p: [T, row.id, 'barcodes'], v: null });
        break;
    }
    case 'row-delete-with-certificate': {
        for (const op of ops.filter(item => item.p[0] === T)) without(ops, op);
        ops.unshift({ k: 'set', p: [T, row.id], v: null });
        break;
    }
    case 'cross-row-receipt': case 'group-one-malformed': break;
    default: throw new Error('Unknown fault ' + scenario.fault);
    }
    if (!scenario.group) return ops;
    const other = packet(secondRow(row), context), otherCertificate = consumptionOp(other).v;
    if (scenario.fault === 'cross-row-receipt') {
        const borrowed = receiptOp(other, '0');
        without(other, borrowed); otherCertificate.members['0'].id = first.v.id; otherCertificate.keys[borrowed.v.registryKey] = first.v.id;
    }
    if (scenario.fault === 'group-one-malformed') without(other, consumptionOp(other));
    return [...ops, ...other];
}
async function runCase(runtime, provider, scenario) {
    const before = await provider.snapshot();
    const initialMoney = moneyOf(before.logical);
    const context = { uid: provider.uid, scope: provider.scope };
    const check = (label, condition, detail) => {
        if (!assertionsFor(scenario, provider.kind).includes(label)) throw new Error('Unknown assertion ID ' + label);
        requireCheck(label, condition, detail);
    };
    const typedCode = code => provider.kind === 'native' ? /permission[_-]denied/i.test(code) : ['22023', '42501', 'PT409'].includes(code);
    if (scenario.family === 'positive') {
        const success = await observePurge(provider), after = await provider.snapshot();
        const entry = provider.stats.captures[0]?.journal;
        check('applied', success === true);
        check('one-commit', provider.stats.commits === 1 && provider.stats.executeRequests === 1, provider.stats);
        check('full-journal-before-dispatch', await fullJournalValid(runtime.api, provider, entry));
        check('all-original-effects', originalEffectsMatch(provider, entry, after.logical));
        check('all-receipt-members', fullMembersMatch(runtime.api, provider, entry, after.logical));
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), capture: intentIdentity(entry),
            wireBytes: provider.stats.lastWireBytes ?? null, submittedOpsUtf8: Buffer.byteLength(JSON.stringify(entry.row.ops), 'utf8') };
    }
    if (scenario.family === 'backend') {
        const ops = await faultedPacket(provider, scenario, context);
        const controlled = await provider.snapshot();
        const diagnosticOps = clone(ops);
        const rejection = await bounded(provider.rawBackend(ops, scenario.route || 'both'), 'raw authenticated backend negative').then(() => null, error => error);
        const after = await provider.snapshot();
        const backendCode = String(rejection?.code || '');
        const routeCodes = provider.kind === 'native' ? [backendCode] : (provider.lastRoutes || []).map(route => route.code);
        provider.rawBackendEvidence = backendSnapshotEvidence(provider, diagnosticOps, controlled, after, rejection, initialMoney);
        check('backend-attempt-reached', provider.stats.backendAttempts === 1 && !!rejection && routeCodes.length > 0 && routeCodes.every(typedCode),
            { backendCode, routes: provider.lastRoutes });
        check('backend-refused', !!rejection);
        check('zero-effects', equal(after, controlled));
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), backendCode, routes: provider.lastRoutes ?? null, publicReachability: 'UNPROVEN; raw backend adversarial/schema-resilience fixture, not supported public admission proof', barrier: 'raw syntactically valid authenticated attempt; denial code required, not counter alone' };
    }
    if (scenario.family === 'control' || scenario.family === 'legacy') {
        const ops = await faultedPacket(provider, scenario, context);
        const route = scenario.family === 'legacy' ? 'rpc' : 'write';
        const response = await bounded(provider.rawBackend(ops, route), 'raw authenticated backend ' + scenario.family).then(value => ({ value, rejection: null }), rejection => ({ value: null, rejection }));
        const after = await provider.snapshot();
        const backendCode = String(response.rejection?.code || '');
        provider.rawBackendEvidence = backendSnapshotEvidence(provider, clone(ops), before, after, response.rejection, initialMoney);
        if (scenario.family === 'legacy' && provider.kind === 'native') {
            check('backend-attempt-reached', provider.stats.backendAttempts === 1 && !!response.rejection && typedCode(backendCode), { backendCode });
            check('backend-refused', !!response.rejection);
            check('zero-effects', equal(after, before));
        } else {
            check('backend-attempt-reached', provider.stats.backendAttempts === 1, { backendCode });
            check('backend-accepted', !response.rejection && (provider.kind === 'native' || response.value?.ok === true), { backendCode, value: response.value });
            const sources = [...new Set(ops.filter(op => op.p[0] === T).map(op => op.p[1]))];
            const expected = scenario.family === 'legacy' ? ops.map(op => op.p[0] === G ? { ...op, v: { ...op.v, ...certificateOf(ops.filter(item => item.p[0] === P).map(item => item.v)) } } : op) : ops;
            const effects = sources.every(id => after.logical[T]?.[id] === undefined)
                && expected.every(op => op.p[0] === T || rtdbEqual(after.logical[op.p[0]]?.[op.p[1]], op.v));
            check(scenario.family === 'legacy' ? 'expanded-effects' : 'all-original-effects', effects, provider.rawBackendEvidence);
        }
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), backendCode, routes: provider.lastRoutes ?? null };
    }
    if (scenario.family === 'replay') {
        const ops = packet(provider.row, context);
        const first = await bounded(provider.rawBackend(clone(ops), 'write'), 'raw authenticated first apply').then(() => true, () => false);
        const controlled = await provider.snapshot();
        check('first-applied', first && Object.keys(controlled.logical[T] || {}).length === 0 && Object.keys(controlled.logical[P] || {}).length === provider.row.count);
        provider.stats.backendAttempts = 0;
        const rejection = await bounded(provider.rawBackend(clone(ops), 'both'), 'raw authenticated replay').then(() => null, error => error);
        const after = await provider.snapshot();
        const backendCode = String(rejection?.code || '');
        const routeCodes = provider.kind === 'native' ? [backendCode] : (provider.lastRoutes || []).map(route => route.code);
        check('backend-attempt-reached', provider.stats.backendAttempts === 1 && !!rejection && routeCodes.length > 0 && routeCodes.every(typedCode), { backendCode, routes: provider.lastRoutes });
        check('backend-refused', !!rejection);
        check('zero-effects', equal(after, controlled));
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), backendCode, routes: provider.lastRoutes ?? null };
    }
    if (scenario.family === 'barrier') {
        let reached = false, controlled = null;
        provider.beforePurge = async () => {
            reached = true;
            if (scenario.fault === 'source') await provider.patch(T + '/' + provider.row.id + '/deletedAt', provider.row.deletedAt + 1);
            if (scenario.fault === 'restore') await provider.patch(T + '/' + provider.row.id + '/restoreClaim',
                { token: 'f03_fixture_claim', targetId: 'f03_restore_target', claimedAt: 1790000000010 });
            if (scenario.fault === 'holder') await provider.patch(R + '/' + expectedKey(Object.values(provider.row.barcodes)[0].code), futureHolder(provider.row));
            controlled = await provider.snapshot();
        };
        const success = await observePurge(provider), after = await provider.snapshot();
        check('preflight-gate-reached', reached && provider.stats.captures.length === 1);
        check('controller-committed', controlled !== null);
        check('refused', success === false && provider.stats.commits === 0);
        check('intervening-state-preserved', equal(after, controlled));
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), barrier: 'public preflight complete -> synthetic controller commit -> backend admission; not a SQL lock-parity claim' };
    }
    if (scenario.family === 'lost') {
        provider.faults.drop = true; provider.faults.denyAfterDrop = false;
        const success = await observePurge(provider), after = await provider.snapshot();
        const original = provider.stats.captures[0]?.journal;
        check('commit-before-loss', provider.stats.dropped === 1 && provider.stats.commits === 1);
        check('one-commit', provider.stats.executeRequests === 1);
        check('same-original-intent', await fullJournalValid(runtime.api, provider, original));
        check('proof-completed', success === true && !originalJournal(provider.row.id) && provider.recovery().blocked === 0);
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), capture: intentIdentity(original) };
    }
    if (scenario.family === 'unknown' && provider.kind === 'supabase') {
        provider.faults.drop = true; provider.faults.denyAfterDrop = true;
        const outcome = await observePurge(provider), count = provider.stats.executeRequests, original = provider.stats.captures[0]?.journal;
        check('commit-before-loss', provider.stats.dropped === 1 && provider.stats.commits === 1);
        check('proof-fault-reached', provider.stats.deniedReads > 0);
        check('row-left-to-next-purge', outcome === false && await fullJournalValid(runtime.api, provider, original)
            && !originalJournal(provider.row.id) && provider.recovery().blocked === 0);
        provider.faults.denyProof = false;
        const next = await observePurge(provider), after = await provider.snapshot();
        check('no-reexecute', provider.stats.executeRequests === count);
        check('next-purge-proves', next === true && !originalJournal(provider.row.id) && provider.recovery().blocked === 0);
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), capture: intentIdentity(original), readFault: 'transport-only proof READ fault, no Auth/rules mutation' };
    }
    if (scenario.family === 'unknown') {
        const held = await retainedAfterLostAck(provider), count = provider.stats.executeRequests;
        check('commit-before-loss', provider.stats.dropped === 1 && provider.stats.commits === 1);
        check('proof-fault-reached', provider.stats.deniedReads > 0);
        check('full-journal-hold', await fullJournalValid(runtime.api, provider, held) && provider.recovery().blocked > 0
            && equal(intentIdentity(held), intentIdentity(provider.stats.captures[0]?.journal)));
        provider.faults.denyProof = false;
        await bounded(provider.retry(), 'original proof retry'); await provider.settle();
        const after = await provider.snapshot();
        check('no-reexecute', provider.stats.executeRequests === count);
        check('proof-completed', !originalJournal(provider.row.id) && provider.recovery().blocked === 0);
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), capture: intentIdentity(held), readFault: 'transport-only proof READ fault, no Auth/rules mutation' };
    }
    if (scenario.family === 'storage') {
        const undo = installStorageFault(scenario.fault === 'unavailable' ? 'unavailable' : 'quota', provider.stats);
        let success;
        try { success = await observePurge(provider); } finally { undo(); }
        const after = await provider.snapshot();
        check('storage-fault-reached', provider.stats.storageFailures > 0 && success === false);
        check('zero-dispatch', provider.stats.executeRequests === 0 && provider.stats.commits === 0);
        check('zero-effects', equal(after, before));
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical) };
    }
    if (scenario.family === 'postgc') {
        const held = await abandonedAfterLostAck(provider);
        const identity = intentIdentity(held), dispatches = provider.stats.executeRequests;
        check('real-lost-ack-journal', await fullJournalValid(runtime.api, provider, held) && equal(identity, intentIdentity(originalJournal(provider.row.id))));
        await provider.closeClient();
        const existing = originalJournal(provider.row.id);
        if (!existing || !equal(intentIdentity(existing), identity)) throw new Error('Original journal disappeared at close');
        const aged = clone(existing.row);
        aged.queuedAt = Date.now() - 3 * 86400000;
        if (provider.kind === 'supabase') aged.sentAfter = Date.now() - 3 * 86400000;
        window.localStorage.setItem(existing.key, JSON.stringify(aged));
        await provider.removeOperationReceipt(held);
        check('original-op-gone', await provider.operationGone(held));
        const successor = clone(provider.row);
        successor.trashGeneration = 3; successor.createdAt += 999; successor.deletedAt += 999;
        successor.count = 1; successor.cod = 1; successor.price = 1;
        const first = clone(Object.values(successor.barcodes)[0]); first.createdAt = successor.createdAt;
        first.scanIntent = futureHolder(provider.row).intent; successor.barcodes = { '0': first };
        await provider.patch(T + '/' + successor.id, successor);
        await provider.patch(R + '/' + expectedKey(first.code), futureHolder(provider.row));
        await provider.patch(G + '/' + successor.id, { v: 1, sourceId: successor.id, generation: 2, kind: 'purge',
            actorUid: provider.uid, scope: provider.scope, deletedAt: successor.deletedAt - 1, rowBirth: successor.createdAt - 1 });
        const releases = held.row.ops.filter(op => op.p[0] === P);
        if (scenario.fault === 'partial') await provider.patch(P + '/' + releases[0].p[1], null);
        if (scenario.fault === 'absent') for (const release of releases) await provider.patch(P + '/' + release.p[1], null);
        const controlled = await provider.snapshot();
        provider.faults.denyProof = false; provider.faults.proofDown = false; provider.retired.length = 0;
        await provider.open();
        await bounded(provider.retry().catch(() => {}), 'postGC original proof'); await provider.settle();
        const after = await provider.snapshot(), retained = originalJournal(provider.row.id);
        const completed = scenario.fault === 'full';
        check('proof-result', !retained && equal(provider.retired, completed ? [] : ['purge']));
        check('same-original-intent', equal(intentIdentity(existing), identity));
        check('device-free', provider.recovery().blocked === 0);
        check('zero-replay', provider.stats.executeRequests === dispatches);
        check('new-incarnation-preserved', equal(after, controlled));
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), capture: identity,
            aging: 'only timestamps of actual still-retained row changed; no reconstructed/new intent; only exact original remote operation receipt removed' };
    }
    if (scenario.family === 'bytes') {
        const ops = packet(provider.row, context), scope = '\u0002'.repeat(2048);
        consumptionOp(ops).v.scope = scope;
        for (const op of ops) if (op.p[0] === P) {
            op.v.scope = scope; op.v.actorUid = '漢'.repeat(2048); op.v.kind = 'scan';
            op.v.id = 'scan_' + Number(op.v.slot).toString(16).padStart(32, '0'); op.p[1] = op.v.id;
        }
        const raw = JSON.stringify(ops), opsBytes = Buffer.byteLength(raw, 'utf8'), patchBytes = Buffer.byteLength(JSON.stringify(updateOf(ops)), 'utf8');
        check('otherwise-complete-packet', !!runtime.api.boundedRegistryPurgeIntent(packet(provider.row, context)) && raw.length + 2000 < LIMIT);
        check('over-byte-envelope', opsBytes > LIMIT && patchBytes > LIMIT && runtime.api.boundedRegistryPurgeIntent(ops) === null);
        const failure = await bounded(Promise.resolve().then(() => provider.client.sdk.update(provider.client.sdk.ref(provider.client.db), updateOf(ops))), 'predispatch oversized update').then(() => null, error => error);
        const after = await provider.snapshot();
        check('zero-dispatch', ['write_recovery_pending', 'write_purge_oversize'].includes(String(failure?.code || '').toLowerCase())
            && failure?.txOutcome === 'not-applied' && failure?.noRetry === true && provider.stats.executeRequests === 0 && provider.stats.commits === 0,
        { code: failure?.code, txOutcome: failure?.txOutcome, noRetry: failure?.noRetry, dispatches: provider.stats.executeRequests, commits: provider.stats.commits });
        check('zero-effects', equal(after, before));
        check('money-unchanged', equal(moneyOf(after.logical), initialMoney));
        return { logical: logicalForComparison(after.logical), opsUtf8: opsBytes, patchUtf8WithoutOperationReceipt: patchBytes,
            submittedWireBytes: null, scope: 'adversarial complete-shape wrapper byte gate; not public admission or native database max-payload proof' };
    }
    throw new Error('Unknown case family');
}
async function verifyBoundedDeadline() {
    let timedOut = false;
    try {
        await bounded(Promise.resolve().then(() => {
            const end = process.hrtime.bigint() + 12000000n;
            while (process.hrtime.bigint() < end) {}
            return true;
        }), 'blocked microtask proof', 2);
    } catch (error) { timedOut = error?.message === 'Timed out: blocked microtask proof'; }
    requireCheck('bounded rejects overdue blocked microtask even if its promise wins the race', timedOut);
    const value = {};
    requireCheck('bounded preserves fast resolved value identity', await bounded(Promise.resolve(value), 'fast identity', 1000) === value);
    const original = new TypeError('synthetic original rejection');
    const received = await bounded(Promise.reject(original), 'rejection identity', 1000).catch(error => error);
    requireCheck('bounded preserves original rejection identity', received === original);
    const late = pause(5); let rejected = false;
    try { await bounded(late, 'original timer failure', 1); } catch (error) { rejected = error?.message === 'Timed out: original timer failure'; }
    await late;
    requireCheck('bounded retains timer failure after original promise later settles', rejected);
}
function controlledTimingProofReady(row) {
    const expected = packetSize(row.count), proof = row.evidence;
    return TIMING_COUNTS.includes(row.count) && row.workSettled === true && row.acknowledged === true
        && row.fullOriginalJournal === true && row.originalEffectsExact === true && row.releaseMembersExact === true
        && row.nonemptySentinels === true && row.moneyHistoryUnchanged === true && row.journalCompleted === true
        && proof?.status === 'OBSERVED' && proof.effects === 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT'
        && proof.totalPaths === expected + 1 && proof.originalEffects.totalPaths === expected
        && proof.originalEffects.matchedPaths === expected && proof.originalEffects.unmatchedPaths === 0
        && proof.transportReceipt.status === 'MATCHED_RESOLVED_TIMESTAMP' && proof.transportReceipt.exactShape === true
        && proof.transportReceipt.uidHashBound === true && proof.transportReceipt.timestampResolved === true && proof.transportReceipt.originalOpIdBound === true;
}
function controlledTimingCanContinue(row) {
    const resource = row.resources;
    return controlledTimingProofReady(row) && row.phaseWithinBudget === true && row.cleanup === true && row.rootEmpty === true && row.connections > 0 && row.closedSockets === row.connections
        && resource?.pending === 0 && resource.started > 0 && resource.started === resource.settled && resource.activeApp === false && resource.pendingApp === false
        && resource.active === false && resource.uncertain === false && resource.pendingRequests === 0;
}
function controlledTimingOutcome(row) {
    const canContinue = controlledTimingCanContinue(row), pass = canContinue && row.latencyPass === true;
    return { canContinue, pass, status: canContinue ? pass ? 'PASS' : 'LATENCY_FAIL_CORRECTNESS_PROVEN' : 'HOLD_ABORT' };
}
function controlledTimingOverallFailed(rows, existingFailure) {
    return !!existingFailure || rows.length !== TIMING_COUNTS.length
        || TIMING_COUNTS.some(count => rows.filter(row => row.count === count && row.pass === true).length !== 1);
}
function verifyControlledTimingGates() {
    const good = count => ({ count, workSettled: true, acknowledged: true, fullOriginalJournal: true, originalEffectsExact: true,
        releaseMembersExact: true, nonemptySentinels: true, moneyHistoryUnchanged: true, journalCompleted: true, latencyPass: true,
        evidence: { status: 'OBSERVED', effects: 'ALL_ORIGINAL_EFFECTS_AND_BOUND_RECEIPT', totalPaths: packetSize(count) + 1,
            originalEffects: { totalPaths: packetSize(count), matchedPaths: packetSize(count), unmatchedPaths: 0 },
            transportReceipt: { status: 'MATCHED_RESOLVED_TIMESTAMP', exactShape: true, uidHashBound: true, timestampResolved: true, originalOpIdBound: true } },
        phaseWithinBudget: true, cleanup: true, rootEmpty: true, connections: 1, closedSockets: 1,
        resources: { pending: 0, started: 10, settled: 10, activeApp: false, pendingApp: false, active: false, uncertain: false, pendingRequests: 0 } });
    for (const count of TIMING_COUNTS) requireCheck('controlled N=' + count + ' needs complete original evidence and quiescence', controlledTimingCanContinue(good(count)));
    for (const key of ['workSettled', 'acknowledged', 'fullOriginalJournal', 'originalEffectsExact', 'releaseMembersExact', 'nonemptySentinels', 'moneyHistoryUnchanged', 'journalCompleted', 'phaseWithinBudget', 'cleanup', 'rootEmpty']) {
        const bad = good(250); bad[key] = false;
        requireCheck('controlled continuation refuses missing ' + key, !controlledTimingCanContinue(bad));
    }
    for (const [key, value] of [['pending', 1], ['started', 0], ['settled', 9], ['activeApp', true], ['pendingApp', true], ['active', true], ['uncertain', true], ['pendingRequests', 1]]) {
        const bad = good(250); bad.resources[key] = value;
        requireCheck('controlled continuation refuses resource ' + key, !controlledTimingCanContinue(bad));
    }
    const socket = good(250); socket.closedSockets = 0;
    const empty = good(250); empty.connections = 0; empty.closedSockets = 0;
    requireCheck('controlled continuation refuses unclosed or unobserved sockets', !controlledTimingCanContinue(socket) && !controlledTimingCanContinue(empty));
    const effect = good(250); effect.evidence.originalEffects.matchedPaths--;
    const receipt = good(250); receipt.evidence.transportReceipt.uidHashBound = false;
    const missing = good(250); missing.evidence.effects = 'MIXED';
    requireCheck('controlled continuation cannot project away effect or receipt mismatches', !controlledTimingCanContinue(effect) && !controlledTimingCanContinue(receipt) && !controlledTimingCanContinue(missing));
    const late = good(250); late.latencyPass = false; Object.assign(late, controlledTimingOutcome(late));
    requireCheck('late same-original proof can release isolated fixture without converting deadline FAIL', late.canContinue && !late.pass && late.status === 'LATENCY_FAIL_CORRECTNESS_PROVEN');
    const healthy = TIMING_COUNTS.map(count => Object.assign(good(count), controlledTimingOutcome(good(count))));
    requireCheck('controlled deadline failure remains overall failure even if all original case assertions pass', !controlledTimingOverallFailed(healthy, 0)
        && controlledTimingOverallFailed([healthy[0], late, healthy[2]], 0) && controlledTimingOverallFailed(healthy, 1));
    requireCheck('controlled unrun or duplicate target cannot produce overall PASS', controlledTimingOverallFailed(healthy.slice(0, 2), 0)
        && controlledTimingOverallFailed([healthy[0], healthy[0], healthy[2]], 0));
    const emptyOwner = { active: false, uncertain: false, pendingRequests: 0 };
    requireCheck('controlled fresh fixture refuses retained or malformed journal before clearing storage', controlledTimingFreshState([], emptyOwner)
        && !controlledTimingFreshState([{ originalPending: true }], emptyOwner) && !controlledTimingFreshState(null, emptyOwner));
    requireCheck('controlled fresh fixture refuses active uncertain or pending owner', !controlledTimingFreshState([], { ...emptyOwner, active: true })
        && !controlledTimingFreshState([], { ...emptyOwner, uncertain: true }) && !controlledTimingFreshState([], { ...emptyOwner, pendingRequests: 1 }));
    requireCheck('controlled measured deadline rejects overdue work even when Promise.race wins', !controlledDeadlinePass(true, WAIT_MS + 1, WAIT_MS + 1)
        && !controlledDeadlinePass(true, WAIT_MS, WAIT_MS + 1) && controlledDeadlinePass(true, WAIT_MS, WAIT_MS));
    requireCheck('controlled timer failure never becomes PASS from later fast measurement', !controlledDeadlinePass(false, 1, 1)
        && !controlledDeadlinePass(undefined, 1, 1) && !controlledDeadlinePass(true, NaN, 1));
    requireCheck('controlled phase is separate from unchanged main manifest and bounded90s', TIMING_PHASE_MS === 90000 && WAIT_MS === 15000
        && TIMING_COUNTS.length === 3 && [...TIMING_COUNTS].sort().join(',') === '249,250,251' && EXPECTED.length === 2 * CASES.length);
    requireCheck('owned diagnostic orders contain every original target exactly once', timingOrder(undefined).join(',') === '249,250,251'
        && timingOrder('251,249,250').join(',') === '251,249,250');
    for (const invalid of ['', '249,250', '249,250,250', '250,249,251', '251,249,250,1']) {
        let refused = false; try { timingOrder(invalid); } catch (_) { refused = true; }
        requireCheck('owned diagnostic order refuses ' + JSON.stringify(invalid), refused);
    }
    requireCheck('failure metadata whitelists codes without disclosing error text', equal(failureMetadata({ code: 'INTERNAL_ERROR', message: 'SECRET' }), { code: 'INTERNAL_ERROR', txOutcome: 'unclassified' })
        && !JSON.stringify(failureMetadata({ code: 'SECRET', txOutcome: 'SECRET', message: 'SECRET' })).includes('SECRET'));
}
function controlledTimingFreshState(rows, resource) {
    return Array.isArray(rows) && rows.length === 0 && resource?.active === false && resource.uncertain === false && resource.pendingRequests === 0;
}
function controlledMonotonicMs() { return Number(process.hrtime.bigint()) / 1e6; }
function controlledDeadlinePass(raceFulfilled, settledMs, observedMs) {
    return raceFulfilled === true && Number.isFinite(settledMs) && Number.isFinite(observedMs) && settledMs >= 0 && observedMs >= 0
        && settledMs <= WAIT_MS && observedMs <= WAIT_MS;
}
async function runControlledTimings(runtime, namespace) {
    const phaseStarted = controlledMonotonicMs(), deadline = phaseStarted + TIMING_PHASE_MS;
    const budget = (maximum = WAIT_MS, cleanup = false) => {
        const remaining = deadline - controlledMonotonicMs() - (cleanup ? 0 : WAIT_MS);
        if (remaining <= 0) throw new Error('CONTROLLED_PHASE_BUDGET');
        return Math.min(maximum, remaining);
    };
    const blockRemaining = reason => {
        for (const count of TIMING_COUNTS) if (!timingResults.some(row => row.count === count)) timingResults.push({ count, executed: false, status: 'UNRUN_BLOCKED', runtimeBlocker: reason });
        report('CONTROLLED_TIMING_BLOCKED_INCOMPLETE', { nativeRuntime: 'INCOMPLETE', supabaseRuntime: 'INCOMPLETE' });
    };
    for (const count of TIMING_COUNTS) {
        if (deadline - controlledMonotonicMs() < 2 * WAIT_MS) { blockRemaining('controlled90s-phase-budget-before-new-intent'); ok('controlled timing all three targets admitted within phase budget', false); break; }
        let fresh = false;
        try { fresh = controlledTimingFreshState(journalRows(), namespace.resourceReport()); } catch (_) {}
        if (!fresh) { blockRemaining('original-journal-or-owner-evidence-present-before-fresh-fixture'); throw new Error('Controlled timing cannot clear retained evidence'); }
        window.localStorage.clear(); window.sessionStorage.clear(); runtime.api.firebaseState.authGeneration++;
        const sourceRow = source(count, 'timing' + count), seed = image(sourceRow);
        const history = 'zoew_scan_history_cod_dod';
        seed[history] = { timingSentinel: { id: 'timingSentinel', count: 1, cod: 37, dod: 5, isClosed: true,
            createdAt: 1700000000000, scanDate: DAY, barcodes: [{ code: 'TIMING_KEEP', cod: 37, dod: 5, isClosed: true, createdAt: 1700000000000 }] } };
        const provider = new NativeProvider(runtime, namespace, { count, id: 'controlled-' + count }, sourceRow);
        const row = { count, executed: true, wallStartedUtc: new Date().toISOString(), scope: 'nativeRecovery atomic update, not public purge end-to-end',
            freshness: 'new source/app and authoritative empty root; shared Node process/JVM/rules graph', latencyDeadlineMs: WAIT_MS,
            workSettled: false, cleanup: false, rootEmpty: false, status: 'INCOMPLETE' };
        timingResults.push(row); let work = null, failure = null;
        try {
            const setupBudget = budget(TIMING_PHASE_MS);
            await bounded(provider.setup(seed), 'controlled setup ' + count, setupBudget);
            if (deadline - controlledMonotonicMs() < 2 * WAIT_MS) throw new Error('CONTROLLED_PHASE_BUDGET_BEFORE_DISPATCH');
            const operations = packet(sourceRow, { uid: provider.uid, scope: provider.scope }), operationBudget = WAIT_MS, started = controlledMonotonicMs();
            provider.trace.note('controlled-atomic-start', { count });
            work = provider.track('controlled-original-update', () => provider.client.sdk.update(provider.client.sdk.ref(provider.client.db), updateOf(operations)));
            work.then(() => { row.workSettled = true; row.settlementMs = controlledMonotonicMs() - started; }, error => { row.workSettled = true; row.writeRejected = true; row.writeFailure = failureMetadata(error); row.settlementMs = controlledMonotonicMs() - started; });
            try { await bounded(work, 'controlled atomic15s ' + count, operationBudget); row.raceFulfilled = true; }
            catch (error) { row.raceFulfilled = false; row.latencyFailure = String(error?.message || '').startsWith('Timed out: controlled atomic15s') ? 'deadline' : 'write-rejected-or-unknown'; provider.trace.note('controlled15s-failed', { reason: row.latencyFailure }); }
            row.latencyObservedMs = controlledMonotonicMs() - started;
            row.latencyPass = controlledDeadlinePass(row.raceFulfilled, row.settlementMs, row.latencyObservedMs);
            if (row.raceFulfilled && !row.latencyPass) row.latencyFailure = 'measured-deadline';
            ok('controlled atomic15s deadline N=' + count, row.latencyPass === true);
            if (!row.workSettled) {
                const observationBudget = budget();
                await bounded(Promise.resolve(work).catch(() => {}), 'controlled same-original settlement ' + count, observationBudget);
            }
            if (row.writeRejected) {
                const failureReadBudget = budget();
                row.failureReadback = await provider.failureEvidence(failureReadBudget, true);
                throw new Error('CONTROLLED_ORIGINAL_WRITE_REJECTED');
            }
            const recoveryBudget = budget();
            await bounded(provider.track('controlled-recovery-settlement', () => provider.settle()), 'controlled recovery settlement ' + count, recoveryBudget);
            const capture = provider.stats.captures[0], binding = Object.freeze({ opId: capture?.journal?.row?.opId, uid: provider.uid, hash: capture?.journal?.row?.hash });
            if (!capture || provider.stats.captures.length !== 1) throw new Error('CONTROLLED_ORIGINAL_CAPTURE');
            const readBudget = budget();
            const physical = await bounded(provider.owner(), 'controlled physical proof ' + count, readBudget);
            row.evidence = physicalWriteEvidence(capture.args, physical, binding);
            const journalBudget = budget();
            row.fullOriginalJournal = await bounded(provider.track('controlled-original-journal-proof', () => fullJournalValid(runtime.api, provider, capture.journal)), 'controlled original journal proof ' + count, journalBudget);
            const logical = projected(physical);
            row.originalEffectsExact = originalEffectsMatch(provider, capture.journal, logical);
            row.releaseMembersExact = fullMembersMatch(runtime.api, provider, capture.journal, logical);
            row.nonemptySentinels = seed[D][DAY].codDollar === 37 && seed[M][MONTH].totalCount === 11 && Object.keys(seed[history]).length === 1;
            row.moneyHistoryUnchanged = equal(physical?.[D], seed[D]) && equal(physical?.[M], seed[M]) && equal(physical?.[history], seed[history]);
            const recovery = provider.recovery();
            row.journalCompleted = !originalJournal(sourceRow.id) && journalRows().length === 0 && !recovery.blocked && !recovery.recovering && !recovery.deferred;
            const patchHash = digest(JSON.stringify(capture.args));
            row.acknowledged = provider.stats.commits === 1 && provider.stats.executeRequests === 1
                && provider.trace.events.some(event => event.phase === 'merge-ack-observed' && event.status === 'ok' && event.patchHash === patchHash)
                && provider.trace.events.some(event => event.phase === 'raw-sdk-update-resolved');
            if (!controlledTimingProofReady(row)) throw new Error('CONTROLLED_PROOF_INCOMPLETE');
        } catch (error) {
            failure = String(error?.message || '').startsWith('CONTROLLED_PHASE_BUDGET') ? 'controlled90s-phase-budget' : 'original-proof-or-runtime-unavailable';
            row.runtimeBlocker = failure;
            if (work && !controlledTimingProofReady(row)) namespace.uncertain = true;
        } finally {
            const remainingForCleanup = deadline - controlledMonotonicMs();
            if (remainingForCleanup <= 0) {
                namespace.uncertain = true; provider.closing = true;
                row.runtimeBlocker = 'controlled90s-budget-exhausted-before-cleanup'; row.emergencyOwnerStop = true;
                const stopBudget = 1;
                try { await bounded(provider.closeClient(), 'controlled emergency owned SDK stop ' + count, stopBudget); }
                catch (_) { row.emergencyStopUncertain = true; }
            } else {
                const cleanupBudget = Math.min(WAIT_MS, remainingForCleanup);
                try { await bounded(provider.close(), 'controlled cleanup ' + count, cleanupBudget); row.cleanup = true; }
                catch (_) { namespace.uncertain = true; row.runtimeBlocker ||= 'original-tasks-or-cleanup-not-quiescent'; }
            }
            row.phaseElapsedMs = controlledMonotonicMs() - phaseStarted;
            row.phaseWithinBudget = row.phaseElapsedMs <= TIMING_PHASE_MS;
            if (!row.phaseWithinBudget) { namespace.uncertain = true; row.runtimeBlocker ||= 'controlled90s-phase-deadline'; }
            row.resources = provider.resourceReport(); row.connections = provider.trace.connections;
            row.closedSockets = provider.trace.sockets.filter(socket => socket.closed).length;
            row.rootEmpty = row.cleanup && namespace.active === null && namespace.afterEmpty === namespace.beforeEmpty;
            row.trace = provider.trace.summary();
            Object.assign(row, controlledTimingOutcome(row));
            report('CONTROLLED_TIMING_PARTIAL_INCOMPLETE', { nativeRuntime: 'INCOMPLETE', supabaseRuntime: 'INCOMPLETE' });
        }
        if (!row.canContinue) { blockRemaining(row.runtimeBlocker || 'original-proof-or-quiescence-incomplete'); throw new Error('Controlled timing HOLD; aborting before another intent'); }
    }
}
async function main() {
    if (process.argv.includes('--sdk-observer-fixture-only')) {
        await verifySupabaseSdkObserverInChild();
        console.log(JSON.stringify({ status: 'SDK_OBSERVER_FIXTURE_ONLY_UNRUN', pass, fail }));
        process.exitCode = fail ? 1 : 0; return;
    }
    if (FIXTURES_ONLY && STRICT) throw new Error('fixtures-only cannot satisfy CI STRICT');
    verifyConstruction(); verifyNativeTrace(); await verifyFailureEvidence(); await verifyReceiptAndFixtureOwnership(); await verifyBoundedDeadline(); verifyControlledTimingGates();
    verifyGuardConstruction(); await verifyLoopbackIdleRetire(); await verifySupabasePreflightTrace(); await verifySupabaseSdkObserver();
    nativeComponentPlan();
    if (FIXTURES_ONLY) { report('FIXTURES_ONLY_UNRUN', { nativeRuntime: 'UNRUN', supabaseRuntime: 'UNRUN' }); process.exitCode = fail ? 1 : 0; return; }
    for (const file of SOURCE_FILES) requireCheck('source input ' + file, fs.existsSync(path.join(ROOT, file)));
    for (const file of SOURCE_FILES) sourceHashes[file] = digest(fs.readFileSync(path.join(ROOT, file)));
    for (const file of fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter(file => /^\d{14}_[a-z0-9_]+\.sql$/.test(file)).sort()) {
        sourceHashes['supabase/migrations/' + file] = digest(fs.readFileSync(path.join(ROOT, 'supabase/migrations', file)));
    }
    if (!STRICT && process.env.F03_RUN_NATIVE_ENGINE !== '1') {
        console.log('SKIP — F03 native engine not opted in; no backend parity evidence');
        report('UNRUN', { reason: 'No explicit runtime opt-in', nativeRuntime: 'UNRUN' }); process.exitCode = 0; return;
    }
    const origin = parseOrigin(process.env.F03_NATIVE_EMULATOR_URL || (STRICT ? 'http://127.0.0.1:9000' : ''), !STRICT);
    allowedOrigins.add(origin.origin);
    const probeNs = 'demo-f03-purge-probe-' + process.pid + '-' + randomBytes(4).toString('hex');
    let reach = null;
    try { reach = await request(origin.origin + '/.json?ns=' + probeNs); } catch (error) {}
    if (!reach || reach.status >= 500) {
        if (STRICT) requireCheck('owned loopback emulator available', false);
        console.log('SKIP — owned native emulator unavailable; engine UNRUN');
        report('UNRUN', { nativeRuntime: 'UNRUN' }); process.exitCode = 0; return;
    }
    let runtime, sql, native, primaryException, primaryPresent = false;
    try {
        runtime = await bootstrap(origin); sql = await makeSqlHarness(); native = new NativeNamespace(origin); await native.start(); engineStarted = true;
        await runNativePredicateComponents(runtime, origin);
        await runControlledTimings(runtime, native);
        await runEarlyGuardVectors(runtime, sql, origin, native);
        for (const scenario of CASES) {
            const comparisons = [], unavailableProviders = [];
            let providerFailure, providerFailed = false;
            for (const providerName of ['native', 'supabase']) {
                window.localStorage.clear(); window.sessionStorage.clear(); runtime.api.firebaseState.authGeneration++;
                const row = source(scenario.count, scenario.family === 'positive' ? 'matched_' + scenario.count : 'f03_' + scenario.id.replace(/-/g, '_'), scenario);
                const provider = providerName === 'native' ? new NativeProvider(runtime, native, scenario, row) : new SupabaseProvider(runtime, sql, scenario, row);
                activeCase = { id: scenario.id, provider: providerName };
                const start = activeChecks.length;
                const inputFingerprint = digest(JSON.stringify(seedOf(scenario, row)));
                let value = null, error = null, cleaned = false, failureReadback = null;
                try { await provider.setup(seedOf(scenario, row)); value = await runCase(runtime, provider, scenario); }
                catch (failure) {
                    if (providerName === 'native') provider.trace.note('case-failed', { timedOut: String(failure?.message).startsWith('Timed out:') });
                    if (!providerFailed) providerFailure = failure;
                    providerFailed = true;
                    error = String(failure?.stack || failure); console.error(error);
                    if (providerName === 'native') failureReadback = await provider.failureEvidence();
                }
                finally {
                    provider.beforePurge = null; provider.faults.denyProof = false; provider.faults.drop = false;
                    try { if (provider.ordinaryAdmissionHold) throw new Error('Ordinary admission HOLD: retained original work and fixture'); await bounded(provider.close(), 'close fixture client'); cleaned = true; }
                    catch (failure) { if (providerName === 'native') native.uncertain = true; error ||= String(failure?.stack || failure); }
                }
                const checks = activeChecks.slice(start).filter(check => check.caseId === scenario.id && check.provider === providerName);
                const expected = assertionsFor(scenario, providerName);
                const coherent = checks.length === expected.length && expected.every(label => checks.filter(check => check.label === label && check.pass).length === 1)
                    && cleaned && !error;
                if (!coherent) { fail++; console.error('  FAIL  case manifest ' + providerName + ':' + scenario.id); }
                let preflightDiagnostic;
                if (providerName === 'supabase') {
                    try {
                        const trace = provider.preflightTrace;
                        preflightDiagnostic = trace && typeof trace.summary === 'function' ? trace.summary() : null;
                        if (!preflightDiagnostic || typeof preflightDiagnostic !== 'object') preflightDiagnostic = { status: 'UNAVAILABLE', reason: 'observer-missing' };
                    } catch (_) { preflightDiagnostic = { status: 'UNAVAILABLE', reason: 'observer-failed' }; }
                }
                results.push({ id: scenario.id, provider: providerName, inputFingerprint, pass: coherent, assertions: checks, cleanup: cleaned, error,
                    ...(providerName === 'supabase' ? { preflightDiagnostic } : {}),
                    ...(provider.rawBackendEvidence ? { rawBackendEvidence: provider.rawBackendEvidence } : {}),
                    ...(provider.ordinaryAdmissionEvidence ? { ordinarySourceAdmission: provider.ordinaryAdmissionEvidence } : {}),
                    ...(providerName === 'native' ? { resources: provider.resourceReport(), diagnostic: provider.trace.summary(), failureReadback } : {}), ...value });
                if (provider.ordinaryAdmissionHold) throw new Error('Ordinary source admission UNKNOWN; stopping before another provider or intent');
                if (!cleaned) throw new Error('Client cleanup failed; aborting before another provider can reuse globals');
                if (failureReadback?.attempted) throw new Error('Original native pending-write failure retained; aborting after read-only evidence');
                comparisons.push(value?.logical ?? null);
                if (error || !value?.logical) unavailableProviders.push(providerName);
                activeCase = null;
            }
            if (unavailableProviders.length) {
                providerComparisons.push({ id: scenario.id, status: 'UNAVAILABLE', unavailableProviders });
                if (providerFailed) throw providerFailure;
                throw new Error('Provider comparison unavailable: ' + scenario.id);
            }
            const matches = scenario.providersDiffer ? !equal(comparisons[0], comparisons[1]) : equal(comparisons[0], comparisons[1]);
            providerComparisons.push({ id: scenario.id, status: matches ? 'MATCH' : 'MISMATCH' });
            if (scenario.providersDiffer) requireCheck('provider-specific logical state ' + scenario.id, comparisons.every(Boolean) && !equal(comparisons[0], comparisons[1]));
            else requireCheck('matched logical state ' + scenario.id, comparisons.every(Boolean) && equal(comparisons[0], comparisons[1]));
        }
        requireCheck('all expected case/provider IDs executed exactly once', results.length === EXPECTED.length
            && EXPECTED.every(expected => results.filter(result => result.id === expected.id && result.provider === expected.provider && result.pass).length === 1));
        requireCheck('frozen source inputs unchanged after engine run', Object.entries(sourceHashes).every(([file, hash]) => digest(fs.readFileSync(path.join(ROOT, file))) === hash));
    } catch (error) {
        primaryPresent = true; primaryException = error;
        infrastructurePrimaryFailure = { kind: error === null ? 'null' : typeof error, message: failureText(error) };
        throw error;
    } finally {
        const cleanupErrors = [];
        infrastructureCleanupFailures = cleanupErrors;
        if (ordinarySourceAdmissions.some(row => row.status === 'HOLD' || row.status === 'PENDING')) {
            const cleanup = await closeOrdinaryAdmissionHold(runtime, sql, ordinaryAdmissionHeldProvider);
            cleanupErrors.push(...cleanup.errors);
            nativeResources = native?.resourceReport() ?? null;
            for (const row of ordinarySourceAdmissions.filter(row => row.status === 'HOLD' || row.status === 'PENDING')) row.processCleanup = cleanup;
        } else {
        if (native) {
            try { await bounded(native.close(), 'close owned native namespace'); }
            catch (error) { native.uncertain = true; cleanupErrors.push('native namespace: ' + failureText(error)); }
            nativeResources = native.resourceReport();
        }
        if (sql) { try { await bounded(sql.close(), 'close owned Postgres harness'); } catch (error) { cleanupErrors.push('SQL harness: ' + failureText(error)); } }
        if (runtime) {
            try { await bounded(runtime.restore(), 'restore checker runtime'); } catch (error) { cleanupErrors.push('runtime restore: ' + failureText(error)); }
            try { fs.rmSync(runtime.scratch, { recursive: true, force: true }); } catch (error) { cleanupErrors.push('runtime scratch: ' + failureText(error)); }
        }
        }
        if (cleanupErrors.length) throw new Error((primaryPresent ? 'Primary failure: ' + failureText(primaryException) + '; ' : '')
            + 'Final cleanup incomplete: ' + cleanupErrors.join('; '), primaryPresent ? { cause: primaryException } : undefined);
    }
    requireCheck('all three controlled timing targets completed correctness and quiescence', timingResults.length === TIMING_COUNTS.length
        && TIMING_COUNTS.every(count => timingResults.filter(row => row.count === count && row.executed && row.canContinue).length === 1));
    requireCheck('owned native namespace quiescent and empty across all cases', nativeResources?.canonicalLoads === 1
        && nativeResources.cleanupRuleWrites === 1 && nativeResources.beforeEmpty === CASES.length + TIMING_COUNTS.length && nativeResources.afterEmpty === CASES.length + TIMING_COUNTS.length
        && nativeResources.closed === true && nativeResources.active === false && nativeResources.uncertain === false && nativeResources.pendingRequests === 0);
    const overallFailed = controlledTimingOverallFailed(timingResults, fail);
    report(overallFailed ? 'FAIL' : 'PASS', { nativeRuntime: 'EXECUTED', supabaseRuntime: 'EXECUTED', infrastructureCleanup: 'complete',
        semantics: 'Already-trashed synthetic groups; nonempty money sentinels unchanged, not complete public financial lifecycle proof',
        providerDifferences: ['Actor/tenant/scope/op IDs and journal hash protocols differ', 'Native adds one operation receipt; SQL adds typed op cache/seq/accounting',
            'Controller commits are before backend admission; SQL93driver separately proves transaction lock interleavings',
            '4MiB representations are layered; wrapper byte rejection is not native engine size acceptance proof',
            'Only known barcode array/object containers are projected to keyed slots for comparison; original codes, keys, numbers and per-provider snapshots stay exact'] });
    process.exitCode = overallFailed ? 1 : 0;
}
main().catch(error => { console.error(error?.stack || error); report('FAIL', { infrastructureError: failureText(error), nativeRuntime: engineStarted ? 'INCOMPLETE' : 'UNRUN' }); process.exitCode = 1; });
