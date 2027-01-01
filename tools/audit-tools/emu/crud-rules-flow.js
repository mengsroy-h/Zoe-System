// បើកកូដពិតរបស់ ZoeW ក្នុង vm ➜ ចាប់រាល់ការសរសេរ ➜ ចាក់វាទៅ RTDB emulator
// ដែលកំពុងអនុវត្ត firebase-database.rules.json ពិត ➜ អះអាងថាគ្មានការបដិសេធ។
//
//   java -jar ~/.cache/firebase/emulators/firebase-database-emulator-*.jar --port 9000 --host 127.0.0.1
//   node tools/audit-tools/emu/crud-rules-flow.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { auditAcorn, moduleRuntime } = require('../react-view');
const { localAuthRuntime } = require('../local-auth-runtime.cjs');
const http = require('http');
const { isDeepStrictEqual } = require('util');
const { emuNamespace } = require('./ns.js');

// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` បញ្ជាក់បានថា
// ឯកសារនេះពិតជាអានកូដមែន (ច្បាប់ដដែលនឹង checker ទាំងអស់ក្នុងគម្រោង)។
const ROOT = process.env.CRUDFLOW_APP_DIR ? path.resolve(process.env.CRUDFLOW_APP_DIR) : path.join(__dirname, '../../..');
const APP = path.join(ROOT, 'ZoeW', 'app.js');
const BASE = { host: '127.0.0.1', port: 9000 };
const NS = 'ns=' + emuNamespace('demo-zoe-crud');
const AUTH = 'auth_variable_override=' + encodeURIComponent(JSON.stringify({ uid: 'userA' }));

let pass = 0, fail = 0, unmodeledRestoreAuthorityCalls = 0;
// ⛔ ការប្រកាសដែលស្រង់ពីកូដដែលដឹកជាមួយ App ៖ បាត់ ➜ FAIL (stub តែដើម្បីឲ្យការអះអាងផ្សេងនៅរត់) · ⛔ កុំត្រឡប់ទៅ `|| 'const X = …'`
//    ចម្លងដោយដៃ ៖ តម្លៃចម្លងបៃតងលើលេខក្លែងពេលការស្រង់បរាជ័យ (`checker-coverage` ចាប់ fallback ប្រភេទនោះ)។
function shippedDecl(decl, name, stub) {
    if (decl) return decl;
    const missing = shippedDecl.missing || (shippedDecl.missing = new Set());
    if (!missing.has(name)) {
        missing.add(name);
        fail++;
        console.log('  FAIL   ' + name + ' រកមិនឃើញក្នុងកូដដែលដឹកជាមួយ App ➜ ការវាស់ដែលពឹងលើវាប្រើ stub');
    }
    return stub;
}
const check = (c, label, detail) => { if (c) { pass++; console.log('  ok    ' + label); } else { fail++; console.log('  FAIL  ' + label + (detail ? '\n        ' + detail : '')); } };
const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

function req(method, urlPath, body, asOwnerOnly) {
    return new Promise((resolve, reject) => {
        const payload = body === undefined ? null : JSON.stringify(body);
        const r = http.request({ ...BASE, method, path: urlPath, headers: Object.assign(
            { 'Authorization': 'Bearer owner' }, payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) },
            (res) => { let d = ''; res.on('data', (c) => d += c); res.on('end', () => resolve({ status: res.statusCode, body: d })); });
        r.on('error', reject);
        if (payload) r.write(payload);
        r.end();
    });
}
const asOwner = (m, p, b) => req(m, p + (p.includes('?') ? '&' : '?') + NS, b);
const asUser = (m, p, b) => req(m, p + (p.includes('?') ? '&' : '?') + NS + '&' + AUTH, b);
const denied = (r) => r.status >= 400 || /Permission denied/.test(r.body);

function sliceBalanced(src, from) { let d = 0; for (let i = from; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (!d) return src.slice(from, i + 1); } } throw new Error('unbalanced'); }
function extractFn(src, name) {
    const m = new RegExp('\\n(\\s*)(async\\s+)?function ' + name + '\\s*\\(').exec(src);
    if (!m) throw new Error('missing fn: ' + name);
    const head = src.indexOf('function ' + name, m.index);
    const brace = src.indexOf('{', src.indexOf('(', head));
    return (m[2] ? 'async ' : '') + src.slice(head, brace) + sliceBalanced(src, brace);
}
// ⛔ ការស្រង់ពីកូដដែលដឹកជាមួយ App បរាជ័យ ➜ FAIL; stub គ្រាន់តែឲ្យការអះអាងផ្សេងបន្តរត់ (checker-coverage ៦គ)
//    ⛔ កុំត្រឡប់ stub ស្ងាត់ៗ ៖ ការប្តូរឈ្មោះថេរ ឬ helper បៃតងលើតម្លៃក្លែង។
const shippedMissing = new Set();
const shippedStub = (n, stub) => {
    if (!shippedMissing.has(n)) { shippedMissing.add(n); fail++; console.log('  FAIL  ' + n + ' រកមិនឃើញក្នុងកូដដែលដឹកជាមួយ App ➜ ការវាស់ដែលពឹងលើវាប្រើ stub'); }
    return stub;
};
const optionalFn = (src, n, fallback) => { try { return extractFn(src, n); } catch (e) { return shippedStub(n, fallback); } };
const optionalConst = (src, n, fallback) => { try { return extractConst(src, n); } catch (e) { return shippedStub(n, fallback); } };
const extractConst = (src, n) => { const m = new RegExp('\\n\\s*const ' + n + ' = ([^;]+);').exec(src); if (!m) throw new Error('missing const ' + n); return `const ${n} = ${m[1]};`; };

const src = fs.readFileSync(APP, 'utf8').replace(/\r\n?/g, '\n');
const authRuntime = localAuthRuntime(ROOT, src);
let SANDBOX_SOURCE = '';
let acorn = null;
try { acorn = auditAcorn(); } catch (e) {}
const FNS = ['resolveZtoPickupSignTime', 'trashClaimMayBeLive', 'getZtoPickupVerdict', 'ztoVerdictCandidate', 'ztoImportLegacyValid', 'readDurableZtoImportLegacy', 'clearHistoryClaimValid', 'rawSnapshotToItemList', 'txCanonical', 'txSameValue', 'txDelay', 'dbListenerViewIsStale', 'barcodeEntriesOf', 'rowCodes', 'recalcItemMoneyFromBarcodes', 'normalizeBarcodesOf', 'ensureBarcodeArrayForItem', 'stripHistoryOnlyMarkers', 'trashClaimPolicy', 'newTrashClaimToken', 'trashClaimAge', 'trashClaimHeldByOther', 'ownLeftoverTrashClaim', 'trashClaimOwned', 'stripTrashClaim', 'itemHasLiveTrashClaim', 'trashClaimRecords', 'writeTrashClaimRecords', 'noteTrashClaim', 'dropTrashClaim', 'handTrashClaimToJournal', 'trashClaimOnlyOurs', 'trashMoveWitness', 'forgetTrashClaim', 'pendingTrashClaims', 'trashClaimOwner', 'trashClaimOwnerIsCurrent', 'claimTrashBarcodes', 'releaseTrashClaims', 'beginTrashClaim', 'releaseLeftoverTrashClaims', 'itemHasRestoreMarkers', 'dropStaleRestoreMarkers',
    'barcodeSignBasis', 'ztoAutoCloseEnabled', 'ztoFastModeIsOn', 'flushPendingRegistryReleases', 'ownedRegistryKeys', 'registryKeyIsOwned', 'registryReleaseVerdict', 'releaseRegistryKeys', 'queueRegistryReleaseRetry',
    'runAutomaticCollectedCleanup', 'staleCollectedDays', 'reapplyPickupMarks', 'revertPickupMarks', 'healPickupKeysLeftRow', 'admitPickupKeysClosedAgain',
    'getZtoTrashMode', 'ztoTrashModeOf', 'getShopZtoTrashMode', 'getManualZtoTrashMode', 'lastSeenShopZtoTrashMode', 'effectiveZtoTrashMode', 'shopZtoTrashMode', 'getLookupApiConfig', 'shopOwnsSetting', 'sameShop', 'lookupApiIsZto', 'lookupApiIsPalm', 'stampTrashPolicy',
    'applyBarcodeCloseState', 'latestBarcodeCloseStamp', 'settleRemovedRow', 'settleRowCloseState', 'barcodeZtoSigned', 'barcodeCloseIsRipe', 'barcodeAbandonIsRipe', 'barcodeAbandonBasis', 'barcodeReturnBasis', 'barcodeReturnCounts', 'itemAbandonRipeAt', 'parseTimestampFromId',
    'canonicalBarcodeRegistryKey', 'originText', 'originCountry', 'originHoldMs', 'itemStoredOrigin', 'originProbeScoped', 'resetOriginProbe', 'barcodeOrigin', 'barcodeHoldMs',
    'generateUniqueId', 'retryAsync', 'cloneRestoreItem', 'prepareCleanupClaim', 'isActiveRestoreClaim', 'collectItemBarcodes',
    'getPickupPhoneKey', 'barcodeRegistryKey', 'pickupBarcodeKey', 'collectPickupMarks', 'pickupTruthMarks',
    'collectedDayOfStamp', 'collectedDayOfThisScan', 'collectedDayHoldingKey', 'collectedMarkValueOf', 'collectedMarksFor',
    'markCollectedRevenue', 'reconcileCollectedHistory', 'reconcileCollectedPriceState', 'collectedSetFromRecord', 'commitCollectedMarks',
    'getZoneDateKey', 'appZoneParts', 'statsMoney', 'statsPositive', 'ledgerNumber',
    // Extract the real standalone token CAS; a moduleRuntime descriptor includes every restore UI entry point.
    'restoreClaimedItemToScanHistory', 'clearStaleRestoreMarkers', 'releaseStaleRestoreClaimForPurge', 'clearRestoreFinalization',
    'cleanupTrashCodes', 'markCleanupTrashDeducted', 'cleanupHistoryForRecovery', 'settleCleanupDeduction', 'cleanupMoveLanding', 'cleanupTrashStanding', 'cleanupWhereabouts', 'cleanupNowhereHeld', 'rekeyCleanupEntry', 'cleanupRestoreMovedOn', 'cleanupClaimJournaled', 'settlePickupBeforeMove', 'settlePickupCopies', 'withoutRepeatedKeys', 'repeatedPickupKeys', 'pickupOwedOf', 'pickupDayView', 'pickupViews', 'collectedLeavesByKey', 'closingDayOf', 'copyAtRest', 'claimCleanupTrashSlot', 'collectedSettleHolds', 'collectedSettleHeld', 'beginCleanupOperation', 'releaseCleanupOperation', 'transactionOutcomeUnknown', 'claimAndCleanupItem', 'runAutomaticCleanupRules', 'memoBarcodeHold', 'openDeletion', 'noteDeleteSessionSwitch', 'dropShownRow', 'deletionUpdaterOf', 'deletedTrashOf', 'returnUnsavedDeletion', 'saveDeletedTrash', 'finishDeletion', 'armLateDeletion', 'showDeletionRefused', 'prepareDeletedTrash', 'deleteSingleItem', 'removeSingleBarcode', 'admitRemoval', 'openRemoval', 'noteRemoveSessionSwitch', 'takeBarcodeFromRow', 'removalUpdaterOf', 'releaseRemoval', 'dropRemovedFromView', 'removalTrashOf', 'returnUnsavedRemoval', 'saveRemovalTrash', 'finishRemoval', 'armLateRemoval', 'showRemovalRefused',
    'resumeInterruptedCleanups', 'resumeCleanups', 'resumeCleanupJournalEntry', 'cleanupCollectedKept', 'cleanupDropsMirror', 'dropCleanupCollected', 'remarkCleanupCollectedKept', 'finishCleanupCollected', 'cleanupStoredOutcome', 'trashReasonOf', 'collectedRetentionCutoffKey', 'withCleanupEntryOwnership',
    'buildClearHistoryTrashItem', 'trashEntryIsFinal', 'serverClockOffsetIsFromServer', 'holdCollectedSettle', 'toggleIndividualBarcodeClose', 'applyBarcodeCloseChange', 'barcodeSignIdentity', 'stampBarcodeCloser', 'claimBarcodeCloser', 'settleClaimedCloser', 'deviceCloserKey',
    'toggleCloseStatus', 'executePermanentDelete', 'trashRowBusy',
    'must', 'keptFields', 'putFieldsBack', 'closeSession', 'openCloseRun', 'markCloseHere', 'beginCloseAttempt', 'plannedClose', 'closeRowOf', 'admitCloseMarks', 'reconcilePickupDeltaWithServer', 'revertClose',
    'refusedCloseText', 'settleClose', 'sendClose', 'barcodeCloseWords', 'pinnedCloseTime', 'settleRowClose', 'closeBarcodeHere', 'closeBarcodeOnServer', 'barcodeCloseUndo', 'reportBarcodeClose',
    'rowCloseWords', 'closeChangeOf', 'applyWholeClose', 'wholeCloseMarks', 'closeRowHere', 'closedSlots', 'closeRowOnServer', 'rowCloseUndo',
    'restoreAwaitsCancellation', 'resumeBlockedRestoreCancellations', 'cancelBlockedRestore', 'readRestoreServerNode', 'restoreRowWithout', 'restoreAddedCodesOf', 'storedRestoreClaims', 'saveRestoreClaim', 'trashRestoreBlockOf', 'trashZtoFinalBlock', 'trashZtoTerminalDecision', 'barcodeZtoReturned', 'barcodeZtoMisplaced', 'barcodeZtoSentOut', 'trashItemLeftBranch', 'trashReturnedEvery', 'barcodeZtoLeftKind', 'barcodeReturnedEvidence', 'barcodeVerdictSigned', 'loadZtoPickupStatusOnce', 'saveZtoPickupStatus', 'ztoSignedTimeMillis', 'ztoScanStampMillis', 'appZoneWallClockToMillis', 'elapsedSince', 'captureConnectionOperation'];

// ⛔ 2.50.49 ៖ ការដកប្រាក់កញ្ចប់ត្រឡប់ជាព្រឹត្តិការណ៍មានសោ (ខែ ➜ ថ្ងៃ · `ded/<trashId>` ក្នុង transaction ថ្ងៃ) ➜ ផ្ទុក function ពិត
//    ដើម្បីឲ្យ payload `ded` ពិតទៅដល់ rules ពិត (ផ្នែក ៥)។ tree មុនកែ ➜ stub (ផ្លូវចាស់មិនហៅវា)។
const KEYED_FNS = ['ledgerDeltaWithClamp', 'ledgerAppliedDelta', 'applyLedgerBucketDelta', 'ledgerOpRingOf', 'ledgerOpRing', 'ledgerOpWitness',
    'ledgerTagged', 'runLedgerTransaction', 'ledgerEventToken', 'ledgerRecordTokens', 'ledgerTokenSeen', 'ledgerPriorSeen', 'ledgerReceiptsStand', 'ledgerDedOf',
    'ledgerDedValue', 'ledgerCarryDed', 'ledgerTotalsOf', 'ledgerLatestMonths', 'ledgerMonthTrimmed', 'ledgerMirrorStep', 'ledgerEventDecision', 'ledgerWriteDenied', 'commitLedgerEventStep',
    'cleanupScanDateOf', 'cleanupEventAt', 'cleanupEventAmounts', 'cleanupLedgerUnanchored', 'anchorCleanupLedger', 'cleanupLedgerPrior', 'deductCleanupLedgerKeyed', 'deductCleanupRevenue',
    'cleanupJournalClaimMatches', 'patchCleanupJournalEntry', 'noteCleanupLedgerTry', 'cleanupLedgerResult', 'cleanupPartialTrashId', 'trashSlotSharesClaim'];

// អានឈ្មោះដែលប្រើពិតតាម scope៖ ថេរ/state ក៏ជា dependency ដូច function call ដែរ។
// អថេរមូលដ្ឋានរបស់ function មួយ មិនអាចលាក់ global ដែលបាត់ក្នុង function ផ្សេងបានទេ។
function sandboxUnresolvedNames(ast, globals) {
    const root = { parent: null, names: new Set(globals), fn: true };
    const references = [];
    const childScope = (parent, fn = false) => ({ parent, names: new Set(), fn });
    function bind(pattern, target, scope) {
        if (!pattern) return;
        if (pattern.type === 'Identifier') target.names.add(pattern.name);
        else if (pattern.type === 'RestElement') bind(pattern.argument, target, scope);
        else if (pattern.type === 'AssignmentPattern') { bind(pattern.left, target, scope); walk(pattern.right, scope); }
        else if (pattern.type === 'ArrayPattern') pattern.elements.forEach((entry) => bind(entry, target, scope));
        else if (pattern.type === 'ObjectPattern') pattern.properties.forEach((entry) => {
            if (entry.type === 'RestElement') bind(entry.argument, target, scope);
            else { if (entry.computed) walk(entry.key, scope); bind(entry.value, target, scope); }
        });
    }
    function walk(node, scope) {
        if (!node || typeof node.type !== 'string') return;
        if (node.type === 'Identifier') { references.push({ name: node.name, scope }); return; }
        if (/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(node.type)) {
            if (node.type === 'FunctionDeclaration' && node.id) scope.names.add(node.id.name);
            const local = childScope(scope, true);
            if (node.id) local.names.add(node.id.name);
            if (node.type !== 'ArrowFunctionExpression') local.names.add('arguments');
            node.params.forEach((param) => bind(param, local, local));
            walk(node.body, childScope(local, true));
            return;
        }
        if (node.type === 'VariableDeclaration') {
            let target = scope;
            if (node.kind === 'var') while (target.parent && !target.fn) target = target.parent;
            node.declarations.forEach((entry) => { bind(entry.id, target, scope); walk(entry.init, scope); });
            return;
        }
        if (node.type === 'MemberExpression' || node.type === 'Property' || node.type === 'MethodDefinition') {
            if (node.object) walk(node.object, scope);
            if (node.computed) walk(node.property || node.key, scope);
            if (node.value) walk(node.value, scope);
            return;
        }
        if (node.type === 'CatchClause') {
            const local = childScope(scope);
            bind(node.param, local, local);
            walk(node.body, local);
            return;
        }
        if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
            if (node.type === 'ClassDeclaration' && node.id) scope.names.add(node.id.name);
            const local = childScope(scope);
            if (node.id) local.names.add(node.id.name);
            walk(node.superClass, local);
            walk(node.body, local);
            return;
        }
        if (node.type === 'LabeledStatement') { walk(node.body, scope); return; }
        if (node.type === 'BreakStatement' || node.type === 'ContinueStatement' || node.type === 'MetaProperty') return;
        if (/^(BlockStatement|ForStatement|ForInStatement|ForOfStatement|SwitchStatement)$/.test(node.type)) scope = childScope(scope);
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) value.forEach((entry) => walk(entry, scope));
            else if (value && typeof value === 'object') walk(value, scope);
        }
    }
    walk(ast, root);
    return new Set(references.filter(({ name, scope }) => {
        for (let current = scope; current; current = current.parent) if (current.names.has(name)) return false;
        return true;
    }).map(({ name }) => name));
}

// ---- vm ដែលចាប់រាល់ការសរសេរ (មិនអនុវត្ត rules) ----
function makeSandbox(store, now) {
    const w = { store, now, writes: [], toasts: [], revenueCalls: [] };
    const get = (raw) => { let c = store; for (const p of String(raw || '').split('/').filter(Boolean)) { if (!c || typeof c !== 'object') return null; c = c[p]; } return c === undefined ? null : c; };
    const set = (raw, v) => { const parts = String(raw || '').split('/').filter(Boolean); let c = store; for (let i = 0; i < parts.length - 1; i++) { if (!c[parts[i]] || typeof c[parts[i]] !== 'object') c[parts[i]] = {}; c = c[parts[i]]; } const k = parts[parts.length - 1]; if (v === null) delete c[k]; else c[k] = clone(v);
        if (v === null) for (let depth = parts.length - 1; depth > 0; depth--) {
            const container = get(parts.slice(0, depth).join('/'));
            if (!container || typeof container !== 'object' || Object.values(container).some(value => value !== undefined && value !== null)) break;
            delete get(parts.slice(0, depth - 1).join('/'))[parts[depth - 1]];
        } };
    const fb = {
        ref: (db, raw) => ({ path: raw === undefined ? '' : String(raw) }),
        increment: (n) => ({ '.sv': { increment: Number(n) } }),
        get: (ref) => { const v = get(ref.path); return Promise.resolve({ exists: () => v !== null, val: () => clone(v) }); },
        runTransaction: (ref, up) => Promise.resolve().then(() => {
            const next = up(clone(get(ref.path)));
            if (next === undefined) return { committed: false, snapshot: { val: () => clone(get(ref.path)) } };
            w.writes.push({ method: 'PUT', path: ref.path, value: next === null ? null : clone(next) });
            set(ref.path, next);
            return { committed: true, snapshot: { val: () => clone(get(ref.path)) } };
        }),
        update: (ref, updates) => Promise.resolve().then(() => {
            w.writes.push({ method: 'PATCH', path: ref.path, value: clone(updates) });
            Object.entries(updates).forEach(([k, v]) => {
                const full = [ref.path, k].filter(Boolean).join('/');
                set(full, v);
            });
            if (ref.path === 'zoew_daily_collected_cod_dod') {
                const collected = clone(get(ref.path) || {});
                Object.keys(collected).forEach(day => { if (!collected[day] || !Object.keys(collected[day]).length) delete collected[day]; });
                ctx.dailyCollectedData = collected;
            }
        }),
        remove: (ref) => Promise.resolve().then(() => { w.writes.push({ method: 'PUT', path: ref.path, value: null }); set(ref.path, null); })
    };
    const ctx = vm.createContext({ runEvidenceRetentionSweep: async () => 0, sweepScanRowClaims: async () => 0, ztoState: { ztoListSyncInFlight: false, ztoTrashMode: { state: 'off', palmAt: 0, cookieAt: 0, failedAt: 0 }, ztoTrashModeWrote: { palmAt: 0, cookieAt: 0 } }, ztoListSyncInFlight: false, ZTO_TRASH_MODE_ACTIVE_MS: 7 * 24 * 60 * 60 * 1000, ztoTrashModeSeen: null, serverTimeOffsetMs: 0, hasEverConnectedToDatabase: true, 
        console, queueMicrotask, setTimeout, clearTimeout, Promise, Math, Date, performance, JSON, Set, Map, URL, TextEncoder, window: { location: { href: 'https://example.invalid/' } }, ZoeErrors: null,
        navigator: { onLine: true },
        db: { app: { options: { databaseURL: 'https://crud-fixture.invalid' } } }, authGeneration: 0, isInitializingFirebase: false, fb,
        isDatabaseInitialized: true, dbListenersFailed: false, registryReleaseFlushInFlight: false,
        dataState: { pickupPendingVersion: 0 },
        auth: { currentUser: { uid: 'userA' } }, sessionExpiryCheck: 'live',
        dbRefDeleted: fb.ref({}, 'zoew_recently_deleted_cod_dod'),
        dbRefHistory: fb.ref({}, 'zoew_scan_history_cod_dod'),
        dbRefDailyPickup: fb.ref({}, 'zoew_daily_pickup_cod_dod'),
        dbRefDailyCollected: fb.ref({}, 'zoew_daily_collected_cod_dod'),
        dbRefDailyRevenue: fb.ref({}, 'zoew_daily_revenue_cod_dod'),
        dbRefMonthlyRevenue: fb.ref({}, 'zoew_monthly_revenue_cod_dod'),
        dailyRevenueData: {}, monthlyRevenueData: {}, crypto: require('crypto').webcrypto, closerKey: 'a1b2c3d4',
        getServerNow: () => w.now, getFormattedDate: () => '2026-08-26',
        // ⛔ តេស្តនេះវាស់ **payload ↔ rules** មិនមែនលេខ ledger — តែ stub ត្រូវ
        // រក្សា **រូបរាងពិត** (ត្រឡប់ delta ដែលអនុវត្ត) បើមិនដូច្នេះផ្លូវដកវិញ
        // ក្លាយជា no-op ស្ងាត់ ហើយ `ReferenceError` នឹងលេចតែពេលមានសេណារីយ៉ូថ្មី។
        addRevenueToDailyAndMonthlyRecord: (d, cod, dod, count) => {
            w.revenueCalls.push({ scanDate: d, cod, dod, count });
            return {
            scanDate: d,
            daily: { cod: parseFloat(cod) || 0, dod: parseFloat(dod) || 0, count: parseFloat(count) || 0 },
            monthly: { cod: parseFloat(cod) || 0, dod: parseFloat(dod) || 0, count: parseFloat(count) || 0 },
            dailyServer: Promise.resolve(null), monthlyServer: Promise.resolve(null)
            };
        },
        correctRevenueLedgerToActual: () => Promise.resolve({
            ok: true,
            daily: { cod: 0, dod: 0, count: 0 },
            monthly: { cod: 0, dod: 0, count: 0 }
        }),
        dailyPickupData: {},
        dailyCollectedData: {},
        showToast: (m) => w.toasts.push(m), reannounceOrShowToast: (m) => w.toasts.push(m), confirm: () => true, askInApp: async () => true, alert: () => {},
        openViewListModal: () => {}, refreshCurrentHistoryView: () => {}, updateRecentPhonesList: () => {},
        renderRecentlyDeleted: () => {}, openRecentlyDeletedModal: () => {}, closeModal: () => {}, restoreInFlight: new Set(), purgeInFlight: new Set(),
        releaseBarcodesInRegistry: () => Promise.resolve(), collectPhoneSuggestions: () => [],
        clearScannedRemovalInFlight: () => {},
        flushPendingHistoryPatches: () => {},
        document: { getElementById: () => null },
        scanHistory: [], deletedItems: [], pendingPermanentDeleteId: null, activeParentItemId: null, scanRemoveInFlight: null,
        uiState: {},
        // Fixture នេះវាស់ local cleanup/cancellation; authority ZTO ពិតមាន
        // matrix ដាច់ដោយឡែក។ ច្រកមិនបានគំរូត្រូវបរាជ័យ ហើយរាប់នៅចុង suite។
        requestRestoreAuthorization: async () => {
            unmodeledRestoreAuthorityCalls++;
            throw new Error('crud-rules-flow: trusted ZTO authority មិនត្រូវបានគំរូ');
        }
    });
    const assembled = [
        ...['TX_ROOT_READ_TIMEOUT_MS', 'NATIVE_RECEIPT_RETENTION_MS', 'RETURNED_TRASH_RETENTION_MS', 'TRASH_RETENTION_MS', 'DB_LISTENER_KEY_DAILY_REVENUE', 'DB_LISTENER_KEY_DAILY_COLLECTED', 'REGISTRY_RELEASE_RETRY_MAX', 'REGISTRY_RELEASE_QUEUE_MAX', 'DAILY_COLLECTED_DAY_PATTERN', 'PICKUP_HEAL_TRIES', 'STORAGE_FULL_TEXT'].map(name => extractConst(src, name)),
        'const pendingRegistryReleases = new Map();',
        extractConst(src, 'RESTORE_INTENTS_KEY'), extractConst(src, 'restoreCancellationInFlight'), extractConst(src, 'restoreRecoveryHolds'), extractConst(src, 'RESTORE_RECOVERY_REQUIRED_TEXT'),
        extractConst(src, 'ZTO_STATUS_STORE_KEY'), extractConst(src, 'ZTO_STATUS_TTL_MS'),
        "let restoreRecoveryHoldScope = '', ztoStatusLoaded = true; const firebaseState = {}; const connectionLeases = new Set(); let stopConnectionLeaseObserver = null; const ztoPickupStatus = new Map(), ztoReturnedEvidence = new Map();",
        extractConst(src, 'ZTO_SIGNED_REOPEN_TEXT'), extractConst(src, 'barcodeMovedOnText'), extractConst(src, 'TRASH_FINAL_CONFIRM_NOTE'), extractConst(src, 'RESTORE_IN_PROGRESS_CLOSE_TEXT'), extractConst(src, 'TRASH_CLAIM_CLOSE_TEXT'), extractConst(src, 'CLOSE_UNPROVEN_TEXT'), extractConst(src, 'DB_LISTENER_KEY_DAILY_PICKUP'), extractConst(src, 'CLOSING_DAY_SLOT_MS'), extractConst(src, 'DAY_MS'), extractConst(src, 'PLAIN_CODE'), extractConst(src, 'keyOfCode'), extractConst(src, 'healBarcodesOf'), extractConst(src, 'owes'), extractConst(src, 'COLLECTED_SETTLE_HOLD_MS'), extractConst(src, 'TWO_HOURS_MS'), extractConst(src, 'ABANDON_AGE_MS'), extractConst(src, 'ORIGIN_TEXT_MAX'), extractConst(src, 'ORIGIN_CONTROL_RE'), extractConst(src, 'ORIGIN_INVISIBLE_RE'), extractConst(src, 'CHINA_HOLD_MS'), extractConst(src, 'VIETNAM_HOLD_MS'), extractConst(src, 'ORIGIN_COUNTRIES'), extractConst(src, 'originProbeState'), extractConst(src, 'ORIGIN_KNOWN_MAX'), extractConst(src, 'RESTORE_CLAIM_LEASE_MS'), extractConst(src, 'RESTORE_CLAIM_FUTURE_MS'),
        extractConst(src, 'APP_TIME_ZONE'), extractConst(src, 'APP_TIME_ZONE_OFFSET_MINUTES'),
        extractConst(src, 'PICKUP_DATE_KEY_PATTERN'), extractConst(src, 'DAILY_COLLECTED_KEEP_DAYS'),
        shippedDecl(extractConst(src, 'PICKUP_PHONE_KEY_MAX'), 'PICKUP_PHONE_KEY_MAX', 'const PICKUP_PHONE_KEY_MAX = 64;'),
        // ⛔ ពិដានការហៅ Firebase (db-stall-guard) ជាហេដ្ឋារចនាសម្ព័ន្ធរួម ➜ function ពិត
        extractConst(src, 'DB_OP_TIMEOUT_MS'), extractFn(src, 'withTimeout'), extractFn(src, 'dbOp'), extractFn(src, 'dbOpStalled'),
        // ⛔ សារវឌ្ឍនភាពនៃការសរសេរធុងសំរាម (2.25.8) ក៏ជាហេដ្ឋារចនាសម្ព័ន្ធរួមដែរ ➜
        // ផ្ទុក function ពិត។ លើ tree មុនកែវាអវត្តមាន ➜ stub (កុំបញ្ឈប់ checker)។
        optionalConst(src, 'TRASH_WRITE_SLOW_NOTICE_MS', 'const TRASH_WRITE_SLOW_NOTICE_MS = 15000;'),
        optionalFn(src, 'notifyIfSlow', 'function notifyIfSlow(p) { return p; }'),
        optionalFn(src, 'armLateWrite', 'function armLateWrite() { return false; }'),
        // ⛔ ២ ខាងក្រោមឈរក្នុងផ្លូវ **ព្យួរ** របស់ «ដក»/«លុប» ➜ សេណារីយ៉ូនៅទីនេះ
        // មិនប៉ះវា តែការត្រួតពិនិត្យរចនាសម្ព័ន្ធរកឃើញថាវាអវត្តមាន (2.25.8)។
        optionalFn(src, 'armLateCommit', 'function armLateCommit() { return false; }'),
        optionalFn(src, 'viewListModalShowing', 'function viewListModalShowing() { return false; }'),
        // App React ៖ `viewListModalShowing()` អានស្ថានភាពប្រអប់តាម `modalIsOpen()` ➜ function ពិត (ទិដ្ឋភាពអាន DOM
        // ដូច App ដើម ➜ `document.getElementById` ក្នុង sandbox ត្រឡប់ null ➜ «មិនបើក»); tree vanilla ➜ stub ដដែល។
        optionalFn(src, 'modalIsOpen', 'function modalIsOpen() { return false; }'),
        // ⛔ `settleLockWithin` ដោះសោការសម្អាត/ការស្កេនដក តាមពិដាន ដោយមិន
        // បោះបង់ការងារ ➜ ផ្ទុក function ពិត; tree មុនកែ ➜ stub ដែលរក្សា
        // ឥរិយាបថដើម (រង់ចាំពេញ · បញ្ជូនតម្លៃត្រឡប់)។
        optionalConst(src, 'LOCK_STALL_RELEASE_MS', 'const LOCK_STALL_RELEASE_MS = 15000;'),
        optionalFn(src, 'settleLockWithin', 'function settleLockWithin(p) { return Promise.resolve(p); }'),
        // ⛔ អ្នកដោះ `clearClaim` ដែលងាប់ ត្រូវហៅពី `runAutomaticCleanupRules()` ➜
        // sandbox ត្រូវផ្ទុក function ពិត; tree មុនកែ ➜ stub គ្មានផលរំខាន។
        optionalFn(src, 'isActiveClearHistoryClaim', 'function isActiveClearHistoryClaim() { return false; }'),
        optionalFn(src, 'releaseStaleClearHistoryClaim', 'function releaseStaleClearHistoryClaim() {}'),
        // ⛔ ច្រកទ្វារនាឡិការបស់ការសម្អាត (2.20.5) ➜ ផ្ទុក function ពិត បូក
        // `serverClockTrusted = true` ដែលជាស្ថានភាព App ដែលភ្ជាប់រួច។
        // ⛔ journal នៃការសម្អាត (2.37.2) ៖ វាធានាថាការរំខានពាក់កណ្តាលមិនលុប
        // កញ្ចប់ ➜ ផ្ទុក function ពិត; tree មុនកែ ➜ stub គ្មានផលរំខាន។
        optionalConst(src, 'CLEANUP_JOURNAL_KEY', "const CLEANUP_JOURNAL_KEY = 'zoew_cleanup_journal_v2:';"),
        optionalConst(src, 'CLEANUP_JOURNAL_MAX', 'const CLEANUP_JOURNAL_MAX = 200;'),
        optionalConst(src, 'CLEANUP_STAGE_MOVED', "const CLEANUP_STAGE_MOVED = 'moved';"),
        optionalConst(src, 'CLEANUP_STAGE_LEDGER', "const CLEANUP_STAGE_LEDGER = 'ledger';"),
        optionalConst(src, 'CLEANUP_STAGE_FLIP', "const CLEANUP_STAGE_FLIP = 'flip';"),
        optionalConst(src, 'CLEANUP_STAGE_SLOT', "const CLEANUP_STAGE_SLOT = 'slot';"),
        'const appLocalStore = (function () { const d = {}; return { get length() { return Object.keys(d).length; }, key: (index) => Object.keys(d)[index] ?? null, getItem: (k) => (Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null), setItem: (k, v) => { d[k] = String(v); }, removeItem: (k) => { delete d[k]; } }; })();',
        optionalFn(src, 'safeStoreGet', 'function safeStoreGet(store, key) { try { return store ? store.getItem(key) : null; } catch (e) { return null; } }'),
        optionalFn(src, 'safeStoreSet', 'function safeStoreSet(store, key, value) { try { return store ? (store.setItem(key, String(value)), true) : false; } catch (e) { return false; } }'),
        optionalFn(src, 'safeStoreRemove', 'function safeStoreRemove(store, key) { try { return store ? (store.removeItem(key), true) : false; } catch (e) { return false; } }'),
        optionalFn(src, 'shopScope', "function shopScope() { return ''; }"),
        ...['ZTO_TRASH_MODE_HOLD_MS', 'ZTO_TRASH_MODE_HOLD_NOTE_MS', 'ZTO_TRASH_MODE_HOLD_GAP_MS'].map(name => optionalConst(src, name, 0)),
        optionalConst(src, 'ZTO_TRASH_MODE_HOLD_KEY', "''"), 'let ztoTrashModeHold = null;',
        optionalFn(src, 'ztoTrashModeStamp', 'function ztoTrashModeStamp() { return 0; }'),
        optionalFn(src, 'storedZtoTrashModeHold', 'function storedZtoTrashModeHold() { return null; }'),
        optionalFn(src, 'ztoTrashModeStillHeld', 'function ztoTrashModeStillHeld() { return false; }'),
        optionalFn(src, 'liveShopScope', 'function liveShopScope() { return shopScope(); }'),
        'function abandonZtoSignedHolds() { return new Set(); }',
        optionalFn(src, 'shopScopePending', 'function shopScopePending() { return false; }'),
        optionalFn(src, 'cleanupJournalScope', "function cleanupJournalScope() { return ''; }"),
        optionalFn(src, 'cleanupJournalScopeMismatch', 'function cleanupJournalScopeMismatch() { return false; }'),
        optionalFn(src, 'readCleanupJournal', 'function readCleanupJournal() { return []; }'),
        optionalFn(src, 'writeCleanupJournal', 'function writeCleanupJournal() {}'),
        optionalFn(src, 'noteCleanupJournalEntry', 'function noteCleanupJournalEntry() {}'),
        optionalFn(src, 'markCleanupJournalStage', 'function markCleanupJournalStage() {}'),
        optionalFn(src, 'clearCleanupJournalEntry', 'function clearCleanupJournalEntry() {}'),
        // ⛔ ភាពរស់នៃការសម្អាត (2.42.7) ៖ អ្នកស្តារ journal មិនប៉ះការសម្អាតដែលនៅរស់ ➜ function ពិត (គ្មាន `navigator` ➜ គ្មាន Web Locks)
        optionalConst(src, 'cleanupJournalLive', 'const cleanupJournalLive = new Map();'),
        optionalConst(src, 'cleanupResumeBarrier', 'const cleanupResumeBarrier = { settled: Promise.resolve() };'),
        optionalConst(src, 'CLEANUP_OWNERSHIP_WAIT_MS', 'const CLEANUP_OWNERSHIP_WAIT_MS = 3000;'),
        'let cleanupResumeInFlight = false;',
        optionalConst(src, 'CLEANUP_LIVE_LOCK_PREFIX', "const CLEANUP_LIVE_LOCK_PREFIX = 'zoew-cleanup-live-';"),
        optionalFn(src, 'cleanupLockManager', 'function cleanupLockManager() { return null; }'),
        optionalFn(src, 'markCleanupJournalLive', 'function markCleanupJournalLive() {}'),
        optionalFn(src, 'releaseCleanupJournalLive', 'function releaseCleanupJournalLive() {}'),
        optionalFn(src, 'holdCleanupJournalLive', 'function holdCleanupJournalLive() {}'),
        // ⛔ ZTO-E1 ៖ `runAutomaticCleanupRules()` សួរ `ztoAbandonCleanupIsHeld()` មុន `abandon` ➜ sandbox គ្មាន ZTO ➜ ច្រកទ្វារពិតឆ្លើយ
        //    `false` (វាស់ដោយ module ពិតក្នុង `tools/audit-tools/zoew/tests/zto-abandon-signed-gate.test.tsx`)។
        'function ztoAbandonCleanupIsHeld() { return false; }',
        // ⛔ A746 ៖ `runAutomaticCleanupRules()` សួរ ZTO រកប្រភពកញ្ចប់មិនស្គាល់ មុន `abandon` ➜ sandbox គ្មាន ZTO ➜ ច្រកទ្វារពិតឆ្លើយ «មិនមាន ZTO» ·
        //    ពេលទុកតាមប្រភព (`barcodeHoldMs`) ជា function ពិត (វាស់ការសួរ ZTO ដោយ module ពិតក្នុង `tools/audit-tools/zoew/tests/origin-hold-rule.test.ts`)។
        'function originProbeAvailable() { return false; }', 'function originProbeHolds() { return new Set(); }',
        // ⛔ ការសម្អាត «យករួច» ជាក្រុមតាម RPC (`zoe_pickup_cleanup_v1`) មានតែលើ adapter Supabase (`fb.__supabase`) ➜ sandbox នេះជា Firebase
        //    ➜ ច្រកទ្វារពិតក្នុង `runAutomaticCleanupRules()` មិនហៅវាទេ ➜ ហៅ = បោះ ➜ ធ្លាក់ មិនមែនបៃតងស្ងាត់ (វាស់ផ្ទាល់ក្នុង
        //    `tools/audit-tools/zoew/tests/pickup-cleanup-batch.test.ts` · `supabase-money-multishop-test`)។
        optionalConst(src, 'pickupCleanupBatch', 'const pickupCleanupBatch = { inFlight: false, retryAt: new Map(), running: null };'),
        "function serverPickupCleanupReady() { throw new Error('crud-rules-flow: RPC ក្រុម Supabase មិនត្រូវបានគំរូ'); }",
        "function runServerPickupCleanup() { throw new Error('crud-rules-flow: RPC ក្រុម Supabase មិនត្រូវបានគំរូ'); }",
        // ⛔ SCALE-2 ៖ ការហៅដោយគ្មាន limit (sandbox នេះ) មិនអាន state ជុំ batch ទេ ➜ stub តែដើម្បីឲ្យឈ្មោះមានក្នុង scope (ការវាស់ batch ៖ `tools/audit-tools/zoew/tests/cleanup-sweep-batch.test.ts`)
        "const dataState = { pickupPendingVersion: 0, cleanupSweepVisited: new Set(), cleanupSweepTimer: null, get scanHistory() { return typeof scanHistory === 'undefined' ? [] : scanHistory || []; }, get deletedItems() { return typeof deletedItems === 'undefined' ? [] : deletedItems || []; } };", 'function scheduleCleanupSweepContinuation() {}',
        'let serverClockTrusted = true, isDatabaseConnected = true;', extractFn(src, 'cleanupClockIsTrustworthy'),
        'const cleanupInFlight = new Set(); const liveTrashClaims = new Set(); const trashClaimPage = Math.random().toString(36).slice(2); const cleanupOperationOwners = new Map();', 'const staleRestoreMarkerSweeps = new Set();', 'const staleClearClaimSweeps = new Set();', 'const activeClearHistoryClaims = new Map();', extractConst(src, 'CLEAR_HISTORY_CLAIM_LEASE_MS'), 'const dbListenerPendingPaths = new Set();', 'const dbListenerFailedPaths = new Set();', 'const dbListenerReportedFailures = new Set();', "const DB_LISTENER_KEY_DELETED = 'deleted';", "const DB_LISTENER_KEY_HISTORY = 'history';",
        // store ក្លែងមិនបដិសេធ `disconnect` ទេ ➜ `result.txOutcome === 'applied'` មិនកើត ➜ ផ្លូវនេះ **មិនត្រូវហៅ**
        // (ការវាស់របស់វាជារបស់ `tx-outcome-test` · `emu/tx-disconnect-emu-test`) ➜ ហៅ = បោះ ➜ ធ្លាក់ មិនមែនបៃតងស្ងាត់
        'const activeRestoreClaims = new Map();',
        // 🛠️ `readRestoreServerNode()` អាន REST ពេល ref មាន URL ពិត (`txRestUrl`) · ref របស់ sandbox គ្មាន URL ➜ `''` ➜ ផ្លូវពិត
        //    `dbOp(fb.get())` អានពី store របស់ sandbox (= server ថ្មី) · ការអាន REST មិនត្រូវបានគំរូ ➜ ហៅ = បោះ (មិនបៃតងស្ងាត់)
        "function txRestUrl() { return ''; }",
        "async function txReadServerValue() { throw new Error('crud-rules-flow: ការអាន REST មិនត្រូវបានគំរូ'); }",
        'let deletedCleanupInFlight = false;',
        optionalConst(src, 'LEDGER_OP_RING_MAX', 'const LEDGER_OP_RING_MAX = 12;'),
        optionalConst(src, 'DAY_NOTE_MANUAL', "const DAY_NOTE_MANUAL = 'man_';"),
        optionalConst(src, 'DAY_NOTE_GONE', "const DAY_NOTE_GONE = 'gone_';"),
        optionalConst(src, 'DAY_NOTE_PAID', "const DAY_NOTE_PAID = 'paid_';"),
        optionalConst(src, 'DAY_NOTE_FIXED', "const DAY_NOTE_FIXED = 'fix_';"),
        optionalConst(src, 'DAY_NOTES', "const DAY_NOTES = ['man_', 'gone_', 'paid_', 'fix_'];"),
        optionalFn(src, 'anyDbListenerViewIsStale', 'function anyDbListenerViewIsStale() { return true; }'),
        optionalConst(src, 'RETRY_REST_MAX_MS', 'const RETRY_REST_MAX_MS = 300000;'), optionalConst(src, 'RETRY_REST_STEPS', 'const RETRY_REST_STEPS = 10;'),
        optionalFn(src, 'createRetryPace', 'function createRetryPace() { return { resting: () => false, tried() {}, keepOnly() {} }; }'),
        optionalConst(src, 'restoreCancelPace', 'const restoreCancelPace = createRetryPace(3);'), optionalFn(src, 'restoreCancelTurnOf', "function restoreCancelTurnOf() { return ''; }"),
        optionalConst(src, 'CLEANUP_NOWHERE_HOLD_MS', "const CLEANUP_NOWHERE_HOLD_MS = 600000;"),
        optionalConst(src, 'CLEANUP_NOWHERE_BREAK_MS', "const CLEANUP_NOWHERE_BREAK_MS = 180000;"),
        optionalConst(src, 'CLEANUP_STAGE_COLLECTED', "const CLEANUP_STAGE_COLLECTED = 'collected';"),
        optionalConst(src, 'TRASH_REASON_META', 'const TRASH_REASON_META = {};'),
        optionalConst(src, 'CLEANUP_LEDGER_KEYED', "const CLEANUP_LEDGER_KEYED = 'keyed';"),
        optionalConst(src, 'CLEANUP_LEDGER_RETRY_MAX', 'const CLEANUP_LEDGER_RETRY_MAX = 10;'),
        optionalConst(src, 'CLEANUP_NO_PRIOR', 'const CLEANUP_NO_PRIOR = { d: [], m: [] };'),
        ...KEYED_FNS.map((n) => optionalFn(src, n, 'function ' + n + '() { return null; }')),
        ...FNS.map((n) => extractFn(src, n)),
        ...['pickupCopyMarks', 'trashReasonDeducted', 'restorePendingCode'].map((n) => optionalFn(src, n, '')),
        'globalThis.api = { ' + FNS.join(', ') + ' };'
    ].join('\n\n');
    const runtime = moduleRuntime(ROOT, src, [{ path: 'src/core/clock.ts', expose: ['serverClockIsTrustworthy', 'cleanupClockIsTrustworthy', 'captureClockOperation', 'getServerClockBounds', 'acceptServerClockOffset', 'resetServerClock'] }, 'src/core/session-verification.ts', { path: 'src/services/scan-import-proof.ts', expose: ['createScanImportProofCache'] }, 'src/domain/scan-protocol.ts', { path: 'src/domain/registry-purge-proof.ts', expose: ['REGISTRY_RELEASES_ROOT', 'REGISTRY_PURGE_MAX_WRITES', 'boundedRegistryPurgeIntent', 'slotRegistryPurgeIntent', 'registryPurgeReceiptValid', 'registryPurgeReceiptMatches', 'registryPurgeIntent'] }, { path: 'src/services/registry-purge.ts', expose: ['purgeTrashWithRegistry'] }, 'src/domain/barcode-key.ts', 'src/services/row-operation-lock.ts', 'src/domain/trash-generation.ts', 'src/services/trash-generation.ts', 'src/core/storage-keys.ts', 'src/core/shop-scope.ts', { path: 'src/domain/pickup-reset-proof.ts', expose: ['assertPickupResetApplied', 'preservePickupResetApplied'] }, 'src/domain/pickup.ts', 'src/domain/cleanup.ts', 'src/domain/parcel-number.ts', { path: 'src/domain/package-count-guard.ts', expose: ['keptUnpickedOf'] }, { path: 'src/domain/money-check.ts', expose: ['keptMoneyOf'] }, { path: 'src/services/day-count-note.ts', expose: ['noteTrashGone', 'forgetTrashGone'] }]);
    authRuntime.prepare(ctx, ctx.db.app.options);
    // ⛔ រយៈថ្ងៃ (A695) ៖ `applyPickupMarksInMemory()` ពិតហៅ `dailyScopeLoaded()` ➜ ស្រង់តែ helper នោះ និងថេររបស់វាពីកូដពិត
    //    (រយៈបើកលំនាំដើមរបស់ `dailyWindowRuntime()` (ថ្ងៃ fixture នៅក្នុងរយៈ · ថ្ងៃចាស់មិនទាន់មក)) ➜ guard dependency ខាងក្រោមនៅតែផ្ទៀងរាល់ឈ្មោះ
    const { dailyWindowRuntime, DAILY_WINDOW_FNS, DAILY_WINDOW_CONSTS } = require('../react-view');
    const dailyScope = dailyWindowRuntime(src, { context: ctx, exclude: DAILY_WINDOW_FNS.filter((n) => n !== 'dailyScopeLoaded')
        .concat(DAILY_WINDOW_CONSTS.filter((n) => n !== 'DAILY_SCOPE_PATTERN')) });
    SANDBOX_SOURCE = runtime.code + '\n' + authRuntime.withoutBindings(runtime.withoutBindings(assembled)) + '\n' + authRuntime.code + '\n' + dailyScope;
    new vm.Script(SANDBOX_SOURCE).runInContext(ctx);
    authRuntime.seed(ctx, ctx.db.app.options);
    ctx.acceptServerClockOffset(0, Object.freeze({ epochMs: now, wallMs: Date.now(), monotonicMs: performance.now(), uncertaintyMs: 0 }));
    ctx.sessionExpiryCheck = 'live';
    // ⛔ `dbOp` ពិតហៅ `probeDatabaseLiveness()` ពេលព្យួរ (ការវាស់ភាពរស់ ៖ `emu/app-network-e2e-test`) ➜ stub «មិនវាស់»
    vm.runInContext('var probeDatabaseLiveness = function () { return Promise.resolve(null); };', ctx);
    w.ctx = ctx;
    w.sync = () => {
        const h = get('zoew_scan_history_cod_dod') || {};
        ctx.scanHistory.length = 0; Object.keys(h).forEach((k) => ctx.scanHistory.push(clone(h[k])));
        const t = get('zoew_recently_deleted_cod_dod') || {};
        ctx.deletedItems.length = 0; Object.keys(t).forEach((k) => ctx.deletedItems.push(clone(t[k])));
        ctx.dailyCollectedData = clone(get('zoew_daily_collected_cod_dod') || {});
    };
    w.drain = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)); };
    w.sync();
    return w;
}

const T0 = Date.now() - 3600000;
const bc = (code, cod, closed, closedAt) => Object.assign({ code, cod, dod: 0, locker: 'N/A', time: 't', isClosed: !!closed, isDeducted: false, isFromDeletion: false, createdAt: T0 }, closed && closedAt !== undefined ? { closedAt } : {});
const parcel = (id, barcodes, extra) => Object.assign({ id, phone: '098000880', scanDate: '2026-08-26', createdAt: T0, time: 't', barcodes, count: barcodes.length, cod: barcodes.reduce((s, b) => s + b.cod, 0), dod: 0, price: barcodes.reduce((s, b) => s + b.cod, 0), barcode: barcodes[0].code, isClosed: barcodes.every((b) => b.isClosed), isCalled: false }, extra || {});

async function replay(label, writes) {
    await asOwner('PUT', '/zoew_restore_finalizations.json', {});
    let bad = null;
    for (const wr of writes) {
        const r = await asUser(wr.method || 'PUT', `/${wr.path}.json`, wr.value);
        if (denied(r)) { bad = { path: wr.path, body: r.body.slice(0, 120) }; break; }
    }
    check(!bad, label, bad ? `បដិសេធនៅ ${bad.path}` : '');
    return !bad;
}

async function seedServer(store) { await asOwner('PUT', '/.json', store); }

async function clearOrphanBeforeRetry(w, label) {
    const start = w.writes.length;
    const item = clone(w.store.zoew_scan_history_cod_dod.id_x);
    w.ctx.clearStaleRestoreMarkers(item);
    await w.drain();
    w.sync();
    const cleared = w.store.zoew_scan_history_cod_dod.id_x;
    const sweepWrites = w.writes.slice(start);
    check(sweepWrites.length === 1 && sweepWrites[0].path === 'zoew_scan_history_cod_dod/id_x' &&
        sweepWrites[0].value && !sweepWrites[0].value.restoreClaimId && !sweepWrites[0].value.restoreClaimToken &&
        cleared && !cleared.restoreClaimId && !cleared.restoreClaimToken,
        label + ' ➜ async stale sweep សរសេរលុប marker ពិតមុន retry', JSON.stringify(sweepWrites));
    check(w.revenueCalls.length === 0, label + ' ➜ ការដោះ marker មិនប៉ះប្រាក់');
}

(async () => {
    console.log('crud-rules-flow — payload ពិត ធៀបនឹង firebase rules ពិត (RTDB emulator)\n');
    const strictMode = process.env.CRUD_FLOW_STRICT === '1';

    // ⛔ **ការសាង sandbox ជាការងារ local — វា *មិន* ត្រូវការ emulator ទេ។**
    // មុនកំណែ 2.20.1 ការពិនិត្យ emulator មកមុនគេ ➜ គ្មាន emulator ➜ SKIP
    // **ទាំងស្រុង** ➜ ការខូចនៃ sandbox (ថេរដែលបាត់ · function ដែលប្តូរឈ្មោះ ·
    // syntax ដែលបែក) **មើលមិនឃើញនៅមូលដ្ឋានទាល់តែសោះ** ➜ វាលេចតែក្នុង CI។
    //
    // នោះជាអ្វីដែលកើតឡើងពិត៖ ការបន្ថែម `DB_LISTENER_KEY_DELETED` ចូល
    // `ZoeW/src/**` ធ្វើឲ្យ `dropStaleRestoreMarkers()` បោះ `ReferenceError`
    // ក្នុង vm ➜ `run-all.sh` នៅមូលដ្ឋាន **បៃតងទាំង ៩៥** ➜ CI ក្រហម។
    //
    // ច្បាប់ (ដដែលនឹង `scan-engine-test.js` ក្នុង CLAUDE.md)៖ **SKIP ត្រូវ
    // រក្សាទុកសម្រាប់ dependency របស់បរិស្ថានតែប៉ុណ្ណោះ** — ហើយការរត់កូដ
    // របស់ repo ខ្លួនឯងក្នុង `vm` មិនមែនជា dependency បរិស្ថានទេ។
    // ដូច្នេះការស្រង់ + ការសាង + ការហៅ smoke រត់ **មុន** ច្រកទ្វារ emulator
    // ហើយការបរាជ័យរបស់វាជា **ការធ្លាក់ ទោះគ្មាន emulator ក៏ដោយ**។
    try {
        const smoke = makeSandbox({}, Date.now());
        const marked = { id: 'smoke_1', restoreClaimId: 'trash_smoke', restoreClaimToken: 'tok_smoke' };
        smoke.ctx.api.dropStaleRestoreMarkers(marked);
        smoke.ctx.api.itemHasRestoreMarkers(marked);
        smoke.ctx.api.normalizeBarcodesOf({ id: 'smoke_1', barcodes: [{ code: 'A', cod: 1, dod: 0 }] });
        smoke.ctx.api.stripHistoryOnlyMarkers({ id: 'smoke_1', restoreClaimId: 'x' });
        smoke.ctx.api.runAutomaticCleanupRules();
        // រត់ផ្លូវចំណូលពិតមុនភ្ជាប់ emulator៖ state/ref ដែលបាត់ មិនត្រូវលាក់ក្រោយ SKIP។
        const smokeDay = '2026-08-27';
        const smokeStamp = Date.parse('2026-08-26T17:30:00Z');
        const smokeKey = smoke.ctx.api.pickupBarcodeKey('SMOKE_COLLECTED');
        const collectedBarcode = { code: 'SMOKE_COLLECTED', cod: 4.57, dod: 1.25, closedAt: smokeStamp };
        const collectedMarks = smoke.ctx.api.collectedMarksFor(collectedBarcode, true);
        smoke.ctx.api.markCollectedRevenue(collectedMarks);
        await smoke.drain();
        const smokeRecord = { [smokeKey]: { c: 4.57, d: 1.25 } };
        check(isDeepStrictEqual(clone(smoke.ctx.dailyCollectedData[smokeDay]), smokeRecord) &&
            smoke.writes.some((wr) => wr.method === 'PATCH' && wr.path === 'zoew_daily_collected_cod_dod' &&
                isDeepStrictEqual(wr.value[smokeDay + '/' + smokeKey], smokeRecord[smokeKey])),
            'sandbox៖ បិទ barcode ➜ memory និង payload ចំណូលពិតនៅថ្ងៃកម្ពុជា (មុន emulator)');
        smoke.ctx.api.markCollectedRevenue(smoke.ctx.api.collectedMarksFor(collectedBarcode, false));
        await smoke.drain();
        check(!smoke.ctx.dailyCollectedData[smokeDay] &&
            smoke.writes.some((wr) => wr.method === 'PATCH' && wr.path === 'zoew_daily_collected_cod_dod' && wr.value[smokeDay + '/' + smokeKey] === null),
            'sandbox៖ បើក barcode វិញដោយគ្មានត្រាចាស់ ➜ រកថ្ងៃក្នុង state ហើយលុប payload ពិត');
        const normalIntl = smoke.ctx.Intl;
        try {
            smoke.ctx.Intl = { DateTimeFormat() { throw new Error('smoke៖ Intl អវត្តមាន'); } };
            check(smoke.ctx.api.collectedDayOfStamp(smokeStamp) === smokeDay,
                'sandbox៖ Intl បរាជ័យ ➜ ប្រើ offset ពិតរបស់ App ហើយរក្សាថ្ងៃកម្ពុជា');
        } finally {
            if (normalIntl === undefined) delete smoke.ctx.Intl;
            else smoke.ctx.Intl = normalIntl;
        }
        check(true, 'sandbox៖ ស្រង់ និងរត់ function ពិតបាន (គ្មាន ReferenceError) — មិនត្រូវការ emulator');

        // សេណារីយ៉ូមិនអាចរត់គ្រប់ branch បាន៖ ពិនិត្យ dependency ទាំងអស់មុនច្រក emulator។
        const globals = vm.runInContext('Object.getOwnPropertyNames(globalThis)', smoke.ctx);
        let smokeAst = null;
        try { smokeAst = acorn.parse(SANDBOX_SOURCE, { ecmaVersion: 2022 }); } catch (e) {}
        const unresolved = smokeAst ? sandboxUnresolvedNames(smokeAst, globals) : new Set();
        check(!!smokeAst, 'sandbox៖ parse កូដដែលផ្គុំបាន (parse error = ការធ្លាក់)');
        check(unresolved.size === 0,
            '⛔ រាល់ dependency ដែល sandbox ប្រើ ត្រូវមានក្នុង scope ពិត (function · state · ថេរ)',
            Array.from(unresolved).join(', '));
        if (smokeAst) {
            const probeAst = acorn.parse('function first({ value: localOnly }) { return { value: localOnly }; } function second() { return localOnly + absentState.value + absentCall(); } function third(value = bodyOnly) { var bodyOnly = 1; return value; }', { ecmaVersion: 2022 });
            const probeMissing = Array.from(sandboxUnresolvedNames(probeAst, [])).sort();
            check(isDeepStrictEqual(probeMissing, ['absentCall', 'absentState', 'bodyOnly', 'localOnly']),
                'sandbox guard៖ ចាប់ function/state ដែលបាត់ និងអថេរឆ្លង scope ដោយមិនច្រឡំ property key', JSON.stringify(probeMissing));
        }
        if (unresolved.size) {
            console.log('\n❌ sandbox ខ្វះឈ្មោះ ➜ ការធ្លាក់ **ទោះគ្មាន emulator**');
            console.log('   បន្ថែមវាក្នុង `FNS` ឬក្នុង context របស់ `makeSandbox()`។');
            process.exit(1);
        }
        const finalizationWorld = makeSandbox({ zoew_restore_finalizations: { source: { token: 'own', targetId: 'target', finalizedAt: 1 } } }, Date.now());
        await finalizationWorld.ctx.api.clearRestoreFinalization('source', 'other');
        check(finalizationWorld.store.zoew_restore_finalizations.source.token === 'own' && finalizationWorld.writes.length === 0,
            'sandbox៖ clearRestoreFinalization ពិតរក្សាភស្តុតាងរបស់ token ផ្សេង');
        await finalizationWorld.ctx.api.clearRestoreFinalization('source', 'own');
        check(!finalizationWorld.store.zoew_restore_finalizations && finalizationWorld.writes.some(write => write.path === 'zoew_restore_finalizations/source' && write.value === null),
            'sandbox៖ clearRestoreFinalization ពិតដកតែភស្តុតាង token ដែលបានបញ្ជាក់');
        const clockWorld = makeSandbox({}, 1700000000000);
        check(clockWorld.ctx.api.trashZtoTerminalDecision({ ztoTerminalDecision: 'returned', barcodes: [] }) === 'returned'
            && clockWorld.ctx.api.trashZtoTerminalDecision({ ztoTerminalDecision: 'signed', barcodes: [] }) === 'signed'
            && clockWorld.ctx.api.trashZtoTerminalDecision({ ztoTerminalDecision: 'unknown', barcodes: [] }) === '',
            'sandbox៖ helper ពិតបែងចែក terminal decision និងមិនបង្កើតពីតម្លៃមិនស្គាល់');
        check(clockWorld.ctx.api.trashZtoTerminalDecision({ ztoTerminalDecision: 'returned', restoreBlocked: true, barcodes: [] }) === 'signed'
            && clockWorld.ctx.api.trashZtoTerminalDecision({ ztoTerminalDecision: 'returned', barcodes: [{ code: 'SIGNED_DECISION', ztoSignedAt: 1699999999000 }] }) === 'signed',
            'sandbox៖ helper ពិតរក្សាអាទិភាព Signed លើ Returned តាម root និង barcode evidence');
        vm.runInContext("ztoPickupStatus.set('SMOKE_SIGN', { closed: true, signedAtPending: 1699999999000 });", clockWorld.ctx);
        const signed = clockWorld.ctx.api.getZtoPickupVerdict('SMOKE_SIGN');
        check(signed && signed.signedAt === 1699999999000 && signed.signedAtExact === true && !('signedAtPending' in signed),
            'sandbox៖ verdict ពិតដោះ signedAtPending តាម private helper និង clock owner');
        const liveClaim = { trashClaim: 'foreign_claim', trashClaimAt: 1700000000000 };
        const staleClaim = { ...liveClaim, trashClaimAt: 1700000000000 - 2 * 24 * 60 * 60 * 1000 };
        check(clockWorld.ctx.api.trashClaimHeldByOther(liveClaim, 'our_claim', 1700000000000)
            && !clockWorld.ctx.api.trashClaimHeldByOther(staleClaim, 'our_claim', 1700000000000),
            'sandbox៖ private claim helper បែងចែក live និង stale តាម bounds ពិត');
        clockWorld.ctx.resetServerClock();
        vm.runInContext("ztoPickupStatus.set('SMOKE_SIGN', { closed: true, signedAtPending: 1699999999000 });", clockWorld.ctx);
        const untrusted = clockWorld.ctx.api.getZtoPickupVerdict('SMOKE_SIGN');
        check(untrusted && untrusted.signedAtPending === 1699999999000 && !untrusted.signedAt
            && clockWorld.ctx.api.trashClaimHeldByOther(staleClaim, 'our_claim', 1700000000000),
            'sandbox៖ clock មិនទុកចិត្ត រក្សា pending Sign និង claim មិនសន្មតថាផុតអាយុ');
        const purgeRow = parcel('preflight_purge', [bc('PREFLIGHT_PURGE', 1, false)], { deletedAt: Date.now() - 1000, trashGeneration: 1 });
        const purgeMoney = { codDollar: 7, dodDollar: 2, totalCount: 1 };
        const purgeWorld = makeSandbox({ zoew_scan_history_cod_dod: {}, zoew_recently_deleted_cod_dod: { [purgeRow.id]: clone(purgeRow) },
            zoew_barcode_registry: { PREFLIGHT_PURGE: true }, zoew_daily_revenue_cod_dod: { '2026-08-26': clone(purgeMoney) },
            zoew_monthly_revenue_cod_dod: { '2026-08': clone(purgeMoney) } }, Date.now());
        const purged = await purgeWorld.ctx.purgeTrashWithRegistry(clone(purgeRow));
        const atomic = purgeWorld.writes.find(write => write.method === 'PATCH' && write.path === '');
        check(purged === true && purgeWorld.writes.length === 1 && atomic && Object.keys(atomic.value).length === 1 + 3 + Object.keys(purgeRow).filter(key => key !== 'barcodes').length
            && !Object.keys(atomic.value).includes('zoew_recently_deleted_cod_dod/preflight_purge')
            && atomic.value['zoew_recently_deleted_cod_dod/preflight_purge/barcodes/0'] === null
            && !purgeWorld.store.zoew_recently_deleted_cod_dod?.preflight_purge && !purgeWorld.store.zoew_barcode_registry?.PREFLIGHT_PURGE
            && Object.keys(purgeWorld.store.zoew_registry_releases || {}).length === 1
            && purgeWorld.store.zoew_trash_consumptions?.preflight_purge?.kind === 'purge'
            && isDeepStrictEqual(purgeWorld.store.zoew_daily_revenue_cod_dod['2026-08-26'], purgeMoney)
            && isDeepStrictEqual(purgeWorld.store.zoew_monthly_revenue_cod_dod['2026-08'], purgeMoney),
            'sandbox៖ actual bounded N1 purge ចុះ source/registry/receipt/consumption ក្នុង update តែមួយ មិនប៉ះប្រាក់');
        const purgeOps = Object.entries(atomic?.value || {}).map(([key, value]) => ({ k: 'set', p: key.split('/'), v: value }));
        check(!!purgeWorld.ctx.boundedRegistryPurgeIntent(purgeOps) && !!purgeWorld.ctx.slotRegistryPurgeIntent(purgeOps)
            && purgeWorld.ctx.boundedRegistryPurgeIntent(purgeOps.filter(op => op.p[0] !== 'zoew_barcode_registry')) === null,
            'sandbox៖ actual bounded parser ទទួល full effects និងបដិសេធ missing registry pair');
        const malformedRow = { ...clone(purgeRow), count: 2 };
        const malformedWorld = makeSandbox({ zoew_scan_history_cod_dod: {}, zoew_recently_deleted_cod_dod: { [malformedRow.id]: clone(malformedRow) },
            zoew_barcode_registry: { PREFLIGHT_PURGE: true } }, Date.now());
        check(await malformedWorld.ctx.purgeTrashWithRegistry(clone(malformedRow)) === false && malformedWorld.writes.length === 0
            && isDeepStrictEqual(malformedWorld.store.zoew_recently_deleted_cod_dod.preflight_purge, malformedRow)
            && malformedWorld.store.zoew_barcode_registry.PREFLIGHT_PURGE === true,
            'sandbox៖ malformed purge basis នៅ HOLD មិនលុប source/registry');
    } catch (sandboxError) {
        check(false, 'sandbox៖ ស្រង់ និងរត់ function ពិតបាន (គ្មាន ReferenceError) — មិនត្រូវការ emulator',
            String(sandboxError && sandboxError.message || sandboxError));
        console.log('\n❌ sandbox ខូច ➜ ការធ្លាក់ **ទោះគ្មាន emulator** (កុំឲ្យវាលេចតែក្នុង CI)');
        console.log('   ជាធម្មតា៖ `ZoeW/src/**` បន្ថែមថេរ/មុខងារថ្មី តែ sandbox នៅទីនេះមិនប្រកាសវា។');
        process.exit(1);
    }
    if (fail) {
        console.log('\n❌ sandbox មានការអះអាងធ្លាក់ ➜ បញ្ឈប់មុន emulator (គ្មាន SKIP បិទបាំងការធ្លាក់)');
        process.exit(1);
    }

    let load;
    try {
        load = await asOwner('PUT', '/.settings/rules.json', JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-database.rules.json'), 'utf8')));
    } catch (connectError) {
        console.log((strictMode ? 'FAIL' : 'SKIP') + ' — តភ្ជាប់ទៅ emulator មិនបាន (127.0.0.1:9000): ' + connectError.message);
        if (strictMode) console.log('        CRUD_FLOW_STRICT=1 ➜ ការរំលងត្រូវរាប់ជាការធ្លាក់ (កុំឲ្យ CI បៃតងក្លែងក្លាយ)');
        process.exit(strictMode ? 1 : 0);
    }
    if (!/"status"\s*:\s*"ok"/.test(load.body)) {
        console.log((strictMode ? 'FAIL' : 'SKIP') + ' — rules load មិនបាន: ' + load.body.slice(0, 160));
        if (strictMode) console.log('        CRUD_FLOW_STRICT=1 ➜ ការរំលងត្រូវរាប់ជាការធ្លាក់ (កុំឲ្យ CI បៃតងក្លែងក្លាយ)');
        process.exit(strictMode ? 1 : 0);
    }
    const invalidCollected = await asUser('PUT', '/zoew_daily_collected_cod_dod/2026-08-26/invalid_probe.json', { c: -1, d: 0 });
    check(denied(invalidCollected), 'rules ពិត៖ payload ចំណូលអវិជ្ជមានត្រូវបដិសេធ (បញ្ជាក់ថាមិនរំលង rules)');

    const moveBase = { '2026-08-25': { MOVE_KEY: { c: 12.5, d: 0.75 }, KEEP_KEY: { c: 4, d: 0.5 } } };
    const moving = makeSandbox({ zoew_daily_collected_cod_dod: clone(moveBase) }, T0);
    moving.ctx.api.markCollectedRevenue([
        { day: '2026-08-25', key: 'MOVE_KEY', value: null },
        { day: '2026-08-26', key: 'MOVE_KEY', value: { c: 12.5, d: 0.75 } }
    ]);
    await moving.drain();
    const moveWrites = moving.writes.filter((write) => write.path.startsWith('zoew_daily_collected_cod_dod'));
    check(moveWrites.length === 1 && moveWrites[0].method === 'PATCH' && moveWrites[0].path === 'zoew_daily_collected_cod_dod',
        'ការផ្លាស់ថ្ងៃ៖ កូដពិតសាង multipath update តែមួយ មិនមែនសរសេរថ្ងៃពីរដាច់គ្នា');
    if (moveWrites.length === 1 && moveWrites[0].method === 'PATCH') {
        const movePayload = clone(moveWrites[0].value);
        const rejectedPayload = clone(movePayload);
        rejectedPayload['2026-08-26/MOVE_KEY'].c = -1;
        await asOwner('PUT', '/zoew_daily_collected_cod_dod.json', moveBase);
        const rejectedMove = await asUser('PATCH', '/zoew_daily_collected_cod_dod.json', rejectedPayload);
        const afterRejected = await asUser('GET', '/zoew_daily_collected_cod_dod.json');
        check(denied(rejectedMove) && isDeepStrictEqual(JSON.parse(afterRejected.body), moveBase),
            'rules ពិត៖ ថ្ងៃថ្មីបដិសេធ ➜ ការលុបថ្ងៃចាស់ក៏មិនចុះ (atomic)');
        const concurrent = await Promise.all([
            asUser('PATCH', '/zoew_daily_collected_cod_dod.json', movePayload),
            asUser('PATCH', '/zoew_daily_collected_cod_dod.json', { '2026-08-25/KEEP_KEY': { c: 8.25, d: 0.5 } })
        ]);
        const afterConcurrent = JSON.parse((await asUser('GET', '/zoew_daily_collected_cod_dod.json')).body);
        check(concurrent.every((response) => !denied(response)) &&
            !afterConcurrent['2026-08-25'].MOVE_KEY && afterConcurrent['2026-08-25'].KEEP_KEY.c === 8.25 &&
            afterConcurrent['2026-08-26'].MOVE_KEY.c === 12.5,
            'rules ពិត៖ ផ្លាស់ barcode និងកែ barcode ផ្សេងស្របគ្នា ➜ រក្សាលទ្ធផលទាំងពីរ');
    }

    // ---------- record មិនមែន object ----------
    // ⛔ node ដែលរំពឹង object (ដេរីវេពី rules ពិតក្នុង `rules-shape.js`) ៖ primitive **គ្មានកូន** ➜ ការពិនិត្យកូនមិនរត់ ➜ rules ចាស់ទទួល
    //    ខ្សែអក្សរ/លេខ/bool ➜ callback `onValue` របស់គ្រប់ឧបករណ៍ធ្លាក់ (2.45.4)។ ការវាស់ពីរជំហាន ៖ control ដក guard របស់ node ➜ ត្រូវទទួល (probe ទៅដល់)
    //    · rules ពិត ➜ ត្រូវបដិសេធ។ ⚠️ Firebase Console ដោយម្ចាស់ Project រំលង rules ➜ អ្នកយាមនេះវាស់តែការសរសេររបស់អ្នកប្រើ login (`asUser`)។
    console.log('=== ០ខ. node ដែលរំពឹង object ➜ rules ពិតបដិសេធ primitive · ទិសផ្ទុយ ៖ record/វាល/ការលុប ធម្មតាទទួល ===');
    const { probeObjectShapes } = require('../rules-shape.js');
    const realRules = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-database.rules.json'), 'utf8'));
    const shapes = await probeObjectShapes({
        rules: realRules, file: 'firebase-database.rules.json',
        allowedPrimitives: { '/zoew_barcode_registry/$barcodeKey': [true] },
        samples: { $itemId: 'shape_probe', $idx: '0', $date: '2026-08-26', $month: '2026-08', $barcodeKey: 'SHAPEPROBE' },
        loadRules: (r) => asOwner('PUT', '/.settings/rules.json', r).then((x) => /"status"\s*:\s*"ok"/.test(x.body)),
        reset: (p) => asOwner('PUT', p + '.json', null),
        write: (p, v) => asUser('PUT', p + '.json', v),
        denied
    });
    check(shapes.length >= 1, 'ជាន់អប្បបរមា ៖ node ដែលរំពឹង object ដេរីវេពី rules ពិត (' + shapes.length + ')');
    for (const r of shapes) {
        check(r.reachable, 'probe ទៅដល់ ' + r.rulePath + ' (control ដក guard របស់ node ➜ primitive ត្រូវទទួល)', r.detail.join(' · '));
        check(r.rejected, 'rules ពិត៖ ' + r.rulePath + (r.rulePath === '/zoew_barcode_registry/$barcodeKey'
            ? ' ➜ legacy true ទទួល; false/string/number បដិសេធ' : ' ➜ primitive (ខ្សែអក្សរ · លេខ · bool) ត្រូវបដិសេធ'), r.detail.join(' · '));
    }
    for (const node of ['zoew_scan_history_cod_dod', 'zoew_recently_deleted_cod_dod']) {
        await asOwner('PUT', '/' + node + '.json', null);
        const record = node === 'zoew_scan_history_cod_dod'
            ? parcel('id_ok', [bc('B1', 4.57, false)])
            : Object.assign(parcel('id_ok', [bc('B1', 4.57, false)]), { deletedAt: T0, isFromDeletion: true, trashReason: 'delete' });
        const put = await asUser('PUT', '/' + node + '/id_ok.json', record);
        const patch = await asUser('PATCH', '/' + node + '/id_ok.json', { phone: '012345678' });
        const field = await asUser('PUT', '/' + node + '/id_ok/phone.json', '098765432');
        const after = JSON.parse((await asOwner('GET', '/' + node + '/id_ok.json')).body || 'null');
        check(!denied(put) && !denied(patch) && !denied(field) && after && after.phone === '098765432',
            'ទិសផ្ទុយ ៖ ' + node + ' ➜ record ពេញ · PATCH វាល · PUT វាលកូន នៅតែទទួល',
            [put.status, patch.status, field.status, put.body.slice(0, 80)].join(' · '));
        const del = await asUser('PUT', '/' + node + '/id_ok.json', null);
        const gone = (await asOwner('GET', '/' + node + '/id_ok.json')).body.trim() === 'null';
        if (node === 'zoew_recently_deleted_cod_dod') {
            const retained = JSON.parse((await asOwner('GET', '/' + node + '/id_ok.json')).body || 'null');
            check(denied(del) && !gone && JSON.stringify(retained) === JSON.stringify(after),
                'trash direct-null without generation consumption is denied and retains exact source', del.status);
        } else check(!denied(del) && gone, 'ទិសផ្ទុយ ៖ ' + node + ' ➜ ការលុប record (null) នៅតែទទួល', del.status + ' ' + del.body.slice(0, 80));
    }

    // ---------- បិទ / បើក ----------
    console.log('=== ១. បិទ «យក» / បើកវិញ (barcode តែមួយ និងកញ្ចប់ទាំងមូល) ===');
    for (const [label, fn, args, extra] of [
        ['បិទ barcode តែមួយ', 'toggleIndividualBarcodeClose', ['id_x', 'B1'], {}],
        ['បិទកញ្ចប់ទាំងមូល', 'toggleCloseStatus', ['id_x'], {}],
        ['បិទ barcode តែមួយ (កញ្ចប់ជាប់គាំង marker ស្តារ)', 'toggleIndividualBarcodeClose', ['id_x', 'B1'], { restoreClaimId: 'ghost', restoreClaimToken: 'ghost_tok' }],
        ['បិទកញ្ចប់ទាំងមូល (កញ្ចប់ជាប់គាំង marker ស្តារ)', 'toggleCloseStatus', ['id_x'], { restoreClaimId: 'ghost', restoreClaimToken: 'ghost_tok' }]
    ]) {
        const untouchedCollected = { '2026-08-25': { keep_collected: { c: 2.5, d: 0.75 } } };
        const base = { zoew_scan_history_cod_dod: { id_x: parcel('id_x', [bc('B1', 4.57, false), bc('B2', 3.72, false)], extra) },
            zoew_recently_deleted_cod_dod: {}, zoew_daily_collected_cod_dod: clone(untouchedCollected) };
        const w = makeSandbox(clone(base), T0 + 3600000);
        w.sync();
        if (extra.restoreClaimId) await clearOrphanBeforeRetry(w, label);
        await w.ctx[fn](...args); await w.drain();
        await seedServer(base);
        await replay(label + ' ➜ rules ទទួល', w.writes);
        const closed = w.store.zoew_scan_history_cod_dod.id_x.barcodes.filter((b) => b.isClosed);
        check(closed.length > 0 && closed.every((b) => typeof b.closedAt === 'number'), label + ' ➜ បោះត្រា closedAt គ្រប់ barcode ដែលបិទ');
        check(w.store.zoew_scan_history_cod_dod.id_x.restoreClaimId === undefined, label + ' ➜ marker ស្តារដែលងាប់ត្រូវបោសចេញ');
        const closeDay = new Date(w.now + 7 * 3600000).toISOString().slice(0, 10);
        const expectedCollected = clone(untouchedCollected);
        expectedCollected[closeDay] = { [w.ctx.api.pickupBarcodeKey('B1')]: { c: 4.57, d: 0 } };
        if (fn === 'toggleCloseStatus') expectedCollected[closeDay][w.ctx.api.pickupBarcodeKey('B2')] = { c: 3.72, d: 0 };
        const collectedOnServer = await asUser('GET', '/zoew_daily_collected_cod_dod.json');
        check(!denied(collectedOnServer) && isDeepStrictEqual(JSON.parse(collectedOnServer.body), expectedCollected) &&
            isDeepStrictEqual(clone(w.ctx.dailyCollectedData), expectedCollected),
            label + ' ➜ server ពិត និង memory កត់ចំណូលថ្ងៃយក តម្លៃត្រឹមត្រូវ និងរក្សាថ្ងៃមុន');

        const w2 = makeSandbox(clone(w.store), T0 + 3600000);
        w2.sync();
        await w2.ctx[fn](...args); await w2.drain();
        await seedServer(w.store);
        await replay(label.replace('បិទ', 'បើកវិញ') + ' ➜ rules ទទួល', w2.writes);
        const reopened = w2.store.zoew_scan_history_cod_dod.id_x.barcodes;
        check(reopened.every((b) => b.isClosed || b.closedAt === undefined), label.replace('បិទ', 'បើកវិញ') + ' ➜ ត្រា closedAt ត្រូវលុបចេញ');
        const reopenedCollected = await asUser('GET', '/zoew_daily_collected_cod_dod.json');
        check(!denied(reopenedCollected) && isDeepStrictEqual(JSON.parse(reopenedCollected.body), untouchedCollected) &&
            isDeepStrictEqual(clone(w2.ctx.dailyCollectedData), untouchedCollected),
            label.replace('បិទ', 'បើកវិញ') + ' ➜ server ពិត និង memory ដកចំណូលថ្ងៃយក ហើយរក្សាថ្ងៃមុន');
    }

    // ---------- ដក ----------
    console.log('\n=== ២. ដក (removeSingleBarcode) ===');
    for (const [label, extra, liveSource] of [
        ['កញ្ចប់ធម្មតា', {}, false],
        ['កញ្ចប់ដែលនៅសល់ marker ស្តារ (ជាប់គាំងពីមុន)', { restoreClaimId: 'ghost', restoreClaimToken: 'ghost_tok' }, false],
        ['កញ្ចប់ដែលការស្តារ **កំពុងដំណើរការ** (marker នៅរស់)', { restoreClaimId: 'live_src', restoreClaimToken: 'live_tok' }, true]
    ]) {
        const base = { zoew_scan_history_cod_dod: { id_x: parcel('id_x', [bc('B1', 4.57, true, T0), bc('B2', 3.72, false)], extra) },
            zoew_recently_deleted_cod_dod: liveSource ? { live_src: { id: 'live_src', phone: '098000880', scanDate: '2026-08-26', deletedAt: T0, isFromDeletion: true, trashReason: 'delete', restoreClaim: { token: 'live_tok', targetId: 'id_x', claimedAt: T0 + 3600000 } } } : {} };
        // This restore-claim test starts with an initialized pickup day. First-use
        // protocol initialization is tested separately; blocked removal must still
        // produce zero writes and zero money effects against this existing fence.
        base.zoew_daily_pickup_cod_dod = { '2026-08-26': { packagesPickedUp: 0, pickupRevision: 1, pickupResetEpoch: 0 } };
        const w = makeSandbox(clone(base), T0 + 3600000);
        w.sync();
        await w.ctx.removeSingleBarcode('id_x', 'B1'); await w.drain();
        if (extra.restoreClaimId && !liveSource) {
            check(w.writes.length === 0 && w.revenueCalls.length === 0 && w.store.zoew_scan_history_cod_dod.id_x.restoreClaimToken === 'ghost_tok',
                'ដក — orphan marker ➜ រង់ចាំការសម្អាត មិនដកមុន');
            await clearOrphanBeforeRetry(w, 'ដក — ' + label);
            await w.ctx.removeSingleBarcode('id_x', 'B1'); await w.drain();
        }
        await seedServer(base);
        const ok = await replay('ដក — ' + label + ' ➜ rules ទទួល', w.writes);
        const trash = Object.values(w.store.zoew_recently_deleted_cod_dod || {}).find((t) => t && t.trashReason === 'remove');
        if (liveSource) {
            check(JSON.stringify(w.store.zoew_scan_history_cod_dod.id_x) === JSON.stringify(base.zoew_scan_history_cod_dod.id_x),
                'ដក — claim រស់ ➜ barcode និង marker ត្រូវនៅដដែល');
            check(!trash && JSON.stringify(w.store.zoew_recently_deleted_cod_dod) === JSON.stringify(base.zoew_recently_deleted_cod_dod),
                'ដក — claim រស់ ➜ source នៅគ្រប់ និងមិនបង្កើតធុងសំរាមថ្មី');
            check(w.revenueCalls.length === 0 && w.writes.length === 0,
                'ដក — claim រស់ ➜ មិនដកប្រាក់ និងមិនសរសេរ payload', JSON.stringify(w.revenueCalls));
            const saved = await asUser('GET', '/zoew_scan_history_cod_dod/id_x.json');
            check(!denied(saved) && isDeepStrictEqual(JSON.parse(saved.body).barcodes, base.zoew_scan_history_cod_dod.id_x.barcodes) &&
                JSON.parse(saved.body).restoreClaimToken === 'live_tok', 'ដក — claim រស់ ➜ server ពិតរក្សា barcode និង marker');
        } else {
            check(!!trash && trash.trashReason === 'remove', 'ដក — ' + label + ' ➜ ស្លាក «ដក» (remove)', trash && trash.trashReason);
            check(!!trash && trash.barcodes.every((b) => b.isDeducted === true), 'ដក — ' + label + ' ➜ isDeducted = true (ដកលុយ)');
            check(!!trash && trash.restoreClaimId === undefined && trash.restoreClaimToken === undefined, 'ដក — ' + label + ' ➜ គ្មាន marker សល់ក្នុងធុងសំរាម');
        }
        if (!ok) console.log('        (ការបដិសេធនេះជាកំហុសដែល 2.17.3 កែ)');
    }

    // ---------- លុប ----------
    console.log('\n=== ៣. លុប (deleteSingleItem) ===');
    for (const [label, extra] of [['កញ្ចប់ធម្មតា', {}], ['កញ្ចប់ដែលនៅសល់ marker ស្តារ', { restoreClaimId: 'ghost', restoreClaimToken: 'ghost_tok' }]]) {
        const base = { zoew_scan_history_cod_dod: { id_x: parcel('id_x', [bc('B1', 4.57, true, T0), bc('B2', 3.72, false)], extra) }, zoew_recently_deleted_cod_dod: {} };
        const w = makeSandbox(clone(base), T0 + 3600000);
        w.sync();
        await w.ctx.deleteSingleItem('id_x'); await w.drain();
        if (extra.restoreClaimId) {
            check(w.writes.length === 0 && w.revenueCalls.length === 0 && w.store.zoew_scan_history_cod_dod.id_x.restoreClaimToken === 'ghost_tok',
                'លុប — orphan marker ➜ រង់ចាំការសម្អាត មិនលុបមុន');
            await clearOrphanBeforeRetry(w, 'លុប — ' + label);
            await w.ctx.deleteSingleItem('id_x'); await w.drain();
        }
        await seedServer(base);
        await replay('លុប — ' + label + ' ➜ rules ទទួល', w.writes);
        const trash = w.store.zoew_recently_deleted_cod_dod.id_x;
        check(!!trash && trash.trashReason === 'delete', 'លុប — ' + label + ' ➜ ស្លាក «លុប» (delete)', trash && trash.trashReason);
        check(!!trash && trash.barcodes.every((b) => b.isDeducted !== true), 'លុប — ' + label + ' ➜ **មិនដកលុយ**');
        check(!!trash && trash.restoreClaimId === undefined, 'លុប — ' + label + ' ➜ គ្មាន marker សល់');
    }

    // ---------- លុបជាអចិន្ត្រៃយ៍ ----------
    console.log('\n=== ៤. ✖️ លុបជាអចិន្ត្រៃយ៍ ===');
    for (const [label, claim, expectOk] of [
        ['ធាតុធម្មតា', null, true],
        ['ធាតុដែល claim ស្តារងាប់ (ការស្តារធ្លាប់បរាជ័យ)', { token: 't', targetId: 'id_x', claimedAt: T0 }, true],
        ['ធាតុដែល claim ស្តារនៅរស់ (ឧបករណ៍ផ្សេងកំពុងស្តារ)', { token: 't', targetId: 'id_x', claimedAt: T0 + 3600000 }, false]
    ]) {
        const item = Object.assign(parcel('id_t', [bc('B1', 4.57, false)]), { deletedAt: T0, isFromDeletion: true, trashReason: 'delete', scanDate: new Date(T0 - 86400000 + 7 * 3600000).toISOString().slice(0, 10) }, claim ? { restoreClaim: claim } : {});
        const base = { zoew_scan_history_cod_dod: {}, zoew_recently_deleted_cod_dod: { id_t: item }, zoew_daily_revenue_cod_dod: { [item.scanDate]: { codDollar: 4.57, dodDollar: 0, totalCount: 1 } } };
        const w = makeSandbox(clone(base), T0 + 3600000);
        w.sync();
        vm.runInContext("dailyRevenueData = " + JSON.stringify(base.zoew_daily_revenue_cod_dod), w.ctx);
        w.ctx.pendingPermanentDeleteId = 'id_t';
        await w.ctx.executePermanentDelete(); await w.drain();
        await seedServer(base);
        let bad = null;
        for (const wr of w.writes) { const r = await asUser(wr.method || 'PUT', `/${wr.path}.json`, wr.value); if (denied(r)) { bad = wr.path; break; } }
        const gone = (await asUser('GET', '/zoew_recently_deleted_cod_dod/id_t.json')).body.trim() === 'null';
        check(expectOk ? (!bad && gone) : !gone, '✖️ ' + label + (expectOk ? ' ➜ លុបបាន' : ' ➜ ត្រូវការពារ មិនលុប'), bad ? 'បដិសេធនៅ ' + bad : '');
        const noted = JSON.parse((await asUser('GET', `/zoew_daily_revenue_cod_dod/${item.scanDate}/ded.json`)).body);
        check(expectOk ? noted?.gone_id_t?.count === 1 : noted === null, '✖️ ' + label + (expectOk ? ' ➜ rules ទទួលកំណត់ត្រាចំនួន `ded/gone_<trashId>`' : ' ➜ គ្មានកំណត់ត្រាចំនួន'), JSON.stringify(noted));
    }

    // ---------- «ត្រឡប់» ៨ ថ្ងៃ ➜ ការដកមានសោ ----------
    // ⛔ 2.50.49 ៖ ការដកប្រាក់កញ្ចប់ត្រឡប់សរសេរ `ded/<trashId>` ក្នុង record ថ្ងៃ (ផ្លូវសរសេរថ្មី ➜ fuzz គ្មាន op «abandon» ➜ មិនមានអ្នកវាស់
    //    ជាមួយ rules ពិតទេ)។ ការវាស់ ៖ ការសម្អាតពិតក្នុង sandbox ➜ ចាក់ payload ពិតទៅ emulator ➜ rules ពិតទទួល ហើយលទ្ធផលលើ server = ការដកពិត
    //    · ទិសផ្ទុយ ៖ rules ដែលដក `ded` ចេញ ➜ payload ថ្ងៃដដែលត្រូវបដិសេធ (បញ្ជាក់ថា node `ded` ជាអ្នកទទួល មិនមែនបៃតងទទេ)
    //    · ទម្រង់ `ded` ខុស (អវិជ្ជមាន · វាលក្រៅ schema · គ្មាន `at`) ➜ បដិសេធ។
    console.log('\n=== ៥. «ត្រឡប់» ៨ ថ្ងៃ ➜ ការដកមានសោ `ded/<trashId>` ➜ rules ពិតទទួល ===');
    {
        const day = '2026-08-26';
        const month = day.substring(0, 7);
        const base = {
            zoew_scan_history_cod_dod: { id_e: parcel('id_e', [bc('E1', 4.57, false), bc('E2', 3.72, false)]) },
            zoew_recently_deleted_cod_dod: {},
            zoew_daily_revenue_cod_dod: { [day]: { codDollar: 20, dodDollar: 0, totalCount: 5 } },
            zoew_monthly_revenue_cod_dod: { [month]: { codDollar: 120, dodDollar: 0, totalCount: 30 } }
        };
        const probe = makeSandbox({}, T0);
        const ageMs = vm.runInContext('ABANDON_AGE_MS', probe.ctx);
        const w = makeSandbox(clone(base), T0 + ageMs + 3600000);
        w.sync();
        await w.ctx.claimAndCleanupItem('id_e', 'abandon');
        await w.drain();
        const dailyWrites = w.writes.filter((wr) => wr.path.startsWith('zoew_daily_revenue_cod_dod'));
        const keyedDaily = dailyWrites.filter((wr) => wr.value && wr.value.ded && wr.value.ded.id_e);
        check(keyedDaily.length === 1 && w.writes.some((wr) => wr.path === 'zoew_monthly_revenue_cod_dod'),
            '«ត្រឡប់» ➜ កូដពិតសរសេរខែ ហើយសរសេរថ្ងៃដែលមាន `ded/id_e` ម្តង', JSON.stringify(w.writes.map((wr) => wr.path)));
        await seedServer(base);
        await replay('«ត្រឡប់» ➜ rules ពិតទទួល payload ទាំងអស់ (ប្រវត្តិ · ធុងសំរាម · ខែ · ថ្ងៃ+`ded` · flip)', w.writes);
        const server = JSON.parse((await asOwner('GET', '/.json')).body || '{}');
        const dailyRec = server.zoew_daily_revenue_cod_dod && server.zoew_daily_revenue_cod_dod[day];
        const monthlyRec = server.zoew_monthly_revenue_cod_dod && server.zoew_monthly_revenue_cod_dod[month];
        const trash = server.zoew_recently_deleted_cod_dod && server.zoew_recently_deleted_cod_dod.id_e;
        const ded = dailyRec && dailyRec.ded ? dailyRec.ded.id_e : null;
        check(!!dailyRec && Math.abs(dailyRec.codDollar - 11.71) < 1e-9 && dailyRec.totalCount === 3 &&
            !!monthlyRec && Math.abs(monthlyRec.codDollar - 111.71) < 1e-9 && monthlyRec.totalCount === 28,
            '«ត្រឡប់» ➜ server ៖ ថ្ងៃ និងខែ ដក 8.29 · 2 កញ្ចប់ ពិតប្រាកដ', JSON.stringify({ dailyRec, monthlyRec }));
        check(!!ded && ded.at === trash.deletedAt && Math.abs(ded.cod - 8.29) < 1e-9 && ded.dod === 0 && ded.count === 2,
            'ត្រឡប់ ➜ server ៖ `ded/id_e` = { at: deletedAt · cod 8.29 · dod 0 · count 2 }', JSON.stringify(ded));
        check(!!trash && trash.trashReason === 'returned' && trash.barcodes.length === 2 && trash.barcodes.every((b) => b.isDeducted === true),
            'ត្រឡប់ ➜ server ៖ ធុងសំរាម `returned` flip `isDeducted:true` តែក្រោយការដក', JSON.stringify(trash && trash.barcodes));

        const noDed = clone(realRules);
        delete noDed.rules.zoew_daily_revenue_cod_dod.$date.ded;
        const loadedNoDed = /"status"\s*:\s*"ok"/.test((await asOwner('PUT', '/.settings/rules.json', noDed)).body);
        if (keyedDaily.length === 1) {
            await seedServer(base);
            const deniedNoDed = await asUser(keyedDaily[0].method || 'PUT', '/' + keyedDaily[0].path + '.json', keyedDaily[0].value);
            const stripped = clone(keyedDaily[0].value);
            delete stripped.ded;
            const acceptedNoDed = await asUser('PUT', '/' + keyedDaily[0].path + '.json', stripped);
            check(loadedNoDed && denied(deniedNoDed) && !denied(acceptedNoDed),
                'ទិសផ្ទុយ ៖ rules គ្មាន `ded` ➜ payload ថ្ងៃដែលមាន `ded` បដិសេធ · ដក `ded` ចេញ ➜ ទទួល',
                [loadedNoDed, deniedNoDed.status, acceptedNoDed.status].join(' · '));
        } else {
            check(false, 'ទិសផ្ទុយ ៖ rules គ្មាន `ded` ➜ payload ថ្ងៃដែលមាន `ded` បដិសេធ (គ្មាន payload `ded` ឲ្យវាស់)');
        }
        await asOwner('PUT', '/.settings/rules.json', realRules);
        await seedServer(base);
        const dedPath = '/zoew_daily_revenue_cod_dod/' + day + '/ded/probe_x.json';
        const goodDed = await asUser('PUT', dedPath, { at: T0, cod: 1.25, dod: 0, count: 1 });
        const badDed = await Promise.all([
            asUser('PUT', dedPath, { at: T0, cod: -1, dod: 0, count: 1 }),
            asUser('PUT', dedPath, { at: T0, cod: 1, dod: 0, count: 1, extra: 1 }),
            asUser('PUT', dedPath, { cod: 1, dod: 0, count: 1 }),
            asUser('PUT', dedPath, { at: T0, cod: 1, dod: 0, count: 1, back: false })
        ]);
        check(!denied(goodDed) && badDed.every(denied),
            'rules ពិត ៖ `ded` ត្រឹមត្រូវទទួល · អវិជ្ជមាន · វាលក្រៅ schema · គ្មាន `at` · `back:false` ➜ បដិសេធ',
            [goodDed.status].concat(badDed.map((r) => r.status)).join(' · '));
    }

    // ---------- ការស្តារដែលជាប់ ៖ ការលុបចោលពី provenance ----------
    // ⛔ ការស្តារដែល ZTO បិទ (T `restoreBlocked` + claim ➜ H) លុបចោលតែតាម provenance (`restoreAddedCodes`) ៖ កូដពិត `cancelBlockedRestore()`
    //    ដក copy ដែលការស្តារដាក់ចូល និង markers ក្នុង H ហើយដោះ claim T ➜ rules ពិតទទួល ហើយ ledger ដដែល។ ជួរដែលគ្មាន provenance
    //    (ទិន្នន័យខុសទម្រង់ · គ្មាន compat មុន launch) នៅជាប់ ៖ កូដពិតមិនសរសេរ ហើយ rules ពិតបដិសេធការដក markers ទោះដោះ claim T
    //    ក្នុងការសរសេរដដែល (ឃ្លា rules នៃផ្លូវ Admin ចាស់ដកចេញ)។
    console.log('\n=== ៦. ការស្តារដែលជាប់ ➜ លុបចោលតាម provenance (កូដពិត ➜ rules ពិត) · គ្មាន provenance ➜ នៅជាប់ ===');
    {
        const day = '2026-08-26';
        const month = day.substring(0, 7);
        const deletedAt = T0 + 1000;
        const claimedAt = T0 + 2000;
        const sourceBarcode = Object.assign(bc('H1', 4.57, false), { isDeducted: true });
        const heldTrash = Object.assign(parcel('id_held', [sourceBarcode]), {
            deletedAt, isFromDeletion: false, trashReason: 'remove', trashMode: 'local', restoreBlocked: true,
            restoreClaim: { token: 'held_tok', targetId: 'id_tgt', claimedAt }
        });
        const neighborBarcode = bc('N1', 3.72, false);
        const insertedCopy = Object.assign(bc('H1', 4.57, false), { restoredAt: claimedAt });
        const heldTarget = Object.assign(parcel('id_tgt', [neighborBarcode, insertedCopy]),
            { restoreClaimId: 'id_held', restoreClaimToken: 'held_tok', restoreAddedCodes: JSON.stringify(['H1']) });
        const ledger = {
            zoew_daily_revenue_cod_dod: { [day]: { codDollar: 20, dodDollar: 0, totalCount: 5 } },
            zoew_monthly_revenue_cod_dod: { [month]: { codDollar: 120, dodDollar: 0, totalCount: 30 } }
        };
        const base = Object.assign({ zoew_scan_history_cod_dod: { id_tgt: heldTarget }, zoew_recently_deleted_cod_dod: { id_held: heldTrash } }, clone(ledger));
        const w = makeSandbox(clone(base), T0 + 3600000);
        w.sync();
        const outcome = await w.ctx.cancelBlockedRestore('id_held', 'held_tok');
        await w.drain();
        const ledgerWrites = w.writes.filter((wr) => /zoew_(daily|monthly)_revenue_cod_dod/.test(wr.path + ' ' + Object.keys(wr.value || {}).join(' ')));
        check(outcome === 'cancelled' && w.revenueCalls.length === 0 && ledgerWrites.length === 0 && w.writes.length > 0,
            'provenance ➜ cancelBlockedRestore ពិត ➜ cancelled · មិនបូក/ដកប្រាក់', JSON.stringify({ outcome, revenueCalls: w.revenueCalls, ledgerWrites }));
        await seedServer(base);
        await replay('provenance ➜ rules ពិតទទួលការលុបចោល (H គ្មាន copy ស្តារ · គ្មាន markers · claim T ដោះ)', w.writes);
        const server = JSON.parse((await asOwner('GET', '/.json')).body || '{}');
        const row = server.zoew_scan_history_cod_dod && server.zoew_scan_history_cod_dod.id_tgt;
        const source = server.zoew_recently_deleted_cod_dod && server.zoew_recently_deleted_cod_dod.id_held;
        check(!!row && Array.isArray(row.barcodes) && row.barcodes.length === 1 && isDeepStrictEqual(row.barcodes[0], neighborBarcode) &&
            row.count === 1 && Math.abs(row.cod - 3.72) < 1e-9 && row.barcode === 'N1' &&
            row.restoreClaimId === undefined && row.restoreClaimToken === undefined && row.restoreAddedCodes === undefined,
            'provenance ➜ server ៖ H នៅតែ barcode អ្នកជិតខាង (N1) · count/cod គណនាវិញ · គ្មាន markers', JSON.stringify(row));
        check(!!source && source.restoreBlocked === true && source.restoreClaim === undefined && isDeepStrictEqual(source.barcodes, heldTrash.barcodes),
            'provenance ➜ server ៖ T នៅ blocked · គ្មាន claim · barcode (isDeducted) ដដែល', JSON.stringify(source));
        check(isDeepStrictEqual(server.zoew_daily_revenue_cod_dod, ledger.zoew_daily_revenue_cod_dod) &&
            isDeepStrictEqual(server.zoew_monthly_revenue_cod_dod, ledger.zoew_monthly_revenue_cod_dod),
            'provenance ➜ server ៖ ledger ថ្ងៃ និងខែ ដដែល', JSON.stringify({ d: server.zoew_daily_revenue_cod_dod, m: server.zoew_monthly_revenue_cod_dod }));

        // គ្មាន provenance ៖ កូដពិតនៅជាប់ (គ្មានការសរសេរ) · rules បដិសេធការដក markers ទាំងតែម្នាក់ឯង ទាំងរួមនឹងការដោះ claim T
        const unproven = clone(base);
        delete unproven.zoew_scan_history_cod_dod.id_tgt.restoreAddedCodes;
        const u = makeSandbox(clone(unproven), T0 + 3600000);
        u.sync();
        const held = await u.ctx.cancelBlockedRestore('id_held', 'held_tok');
        await u.drain();
        check(held === 'recovery-required' && u.writes.length === 0 && u.revenueCalls.length === 0,
            'គ្មាន provenance ➜ កូដពិតនៅជាប់ (recovery-required) · គ្មានការសរសេរ', JSON.stringify({ held, writes: u.writes }));
        await seedServer(unproven);
        const stripped = clone(unproven.zoew_scan_history_cod_dod.id_tgt);
        delete stripped.restoreClaimId;
        delete stripped.restoreClaimToken;
        stripped.barcodes = [clone(neighborBarcode)];
        stripped.count = 1; stripped.cod = 3.72; stripped.price = 3.72; stripped.barcode = 'N1';
        const atomic = await asUser('PATCH', '/.json', { 'zoew_recently_deleted_cod_dod/id_held/restoreClaim': null, 'zoew_scan_history_cod_dod/id_tgt': stripped });
        const markersOnly = clone(unproven.zoew_scan_history_cod_dod.id_tgt);
        delete markersOnly.restoreClaimId;
        delete markersOnly.restoreClaimToken;
        const single = await asUser('PUT', '/zoew_scan_history_cod_dod/id_tgt.json', markersOnly);
        const afterUnproven = JSON.parse((await asOwner('GET', '/.json')).body || '{}');
        check(denied(atomic) && denied(single) &&
            isDeepStrictEqual(afterUnproven.zoew_scan_history_cod_dod, unproven.zoew_scan_history_cod_dod) &&
            isDeepStrictEqual(afterUnproven.zoew_recently_deleted_cod_dod, unproven.zoew_recently_deleted_cod_dod),
            'rules ពិត ៖ ជួរគ្មាន provenance ➜ ការដក markers (ទោះដោះ claim T ក្នុងការសរសេរដដែល) បដិសេធ · server មិនប្តូរ',
            atomic.status + ' · ' + single.status);
    }

    check(unmodeledRestoreAuthorityCalls === 0, 'local cleanup/cancellation មិនហៅ trusted ZTO authority ដែលមិនបានគំរូ', unmodeledRestoreAuthorityCalls);

    console.log('\n' + pass + ' ok, ' + fail + ' fail');

    if (fail) console.log('  namespace: ' + NS);
    else await asOwner('PUT', '/.json', null);

    // ⛔ សន្ទះការពារ «បៃតងក្លែងក្លាយ»៖ បើចំនួន assertion ធ្លាក់ក្រោមកម្រិតអប្បបរមា
    // នោះមានន័យថាតេស្តត្រូវបានកាត់ចេញ ឬរត់មិនពេញ — CI ត្រូវក្រហម ទោះគ្មាន fail។
    const minAsserts = parseInt(process.env.CRUD_FLOW_MIN_ASSERTS || '80', 10);
    if (minAsserts > 0 && pass < minAsserts) {
        console.log('\n❌ assertion តិចជាងកម្រិតអប្បបរមា៖ ' + pass + ' < ' + minAsserts);
        console.log('   តេស្តត្រូវបានកាត់ចេញ ឬរត់មិនពេញ ➜ រាប់ជាការធ្លាក់។');
        console.log('   បើបន្ថែមតេស្តដោយចេតនា សូមតម្លើង CRUD_FLOW_MIN_ASSERTS ក្នុង .github/workflows/audit.yml');
        process.exit(1);
    }
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
