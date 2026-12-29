// ⛔ ថ្នាក់កំហុស៖ **transaction ដែលដោះយឺតជាង `DB_OP_TIMEOUT_MS` ➜ ការងារក្រោយ
// commit (ធុងសំរាម · ដកលុយ · ស្ថិតិយក) មិនដែលរត់ ➜ barcode បាត់ស្ងាត់ៗ
// ដោយគ្មានធុងសំរាម ហើយលុយមិនត្រូវដក។**
//
// នេះជាមេរៀន 2.23.1 (ការព្យួរត្រូវដោះសោ) ដែលមាន **ផលរំខានទី ២** ដែលមិនទាន់
// ត្រូវបានវាស់ ៖ `dbOp()` បោះ `'Database operation stalled'` នៅ ១៥ វិ. តែ
// **transaction ខាងក្រោមនៅរស់ដដែល** ក្នុង SDK ។ RTDB ចាក់ការសរសេរចូលជួរពេល
// ក្រៅបណ្តាញ រួចបាញ់វាទៅ server ពេលភ្ជាប់មកវិញ ➜ **វា commit ក្រោយ timeout**។
//
// លំដាប់ពិត (WiFi ដាច់មួយភ្លែត) ៖
//   ១. អ្នកប្រើចុច «🗑️ ដក» barcode ➜ transaction ចូលជួរ (មិនទាន់ផ្ញើ)
//   ២. ១៥ វិ. ➜ `dbOp` បោះ ➜ toast «ដកមិនបានជោគជ័យ! ទិន្នន័យត្រូវបានត្រឡប់មកវិញ»
//   ៣. ៣០ វិ. ➜ WiFi មកវិញ ➜ SDK ផ្ញើ transaction ➜ **commit** ➜ barcode
//      ចេញពីប្រវត្តិលើ server
//   ៤. ⛔ គ្មានធុងសំរាម · លុយមិនដក · ស្លាកបង្ហាញខុស — **barcode បាត់ស្ងាត់ៗ**
//
// ផ្លូវដែលរងផលដូចគ្នា ៖ `removeSingleBarcode` (ដក ➜ **លុយ**) ·
// `deleteSingleItem` (លុប ➜ ធុងសំរាម) · `claimAndCleanupItem('abandon')`
// (៧ ថ្ងៃ ➜ **លុយ**) · `claimAndCleanupItem('close')` (២ ម៉ោង ➜ ធុងសំរាម) ·
// `toggleIndividualBarcodeClose`/`toggleCloseStatus` (➜ **ស្ថិតិយក**)។
//
// ⚠️ **មូលហេតុដែល checker ១២៣ មិនចាប់** ៖ stub ទាំងអស់ធ្វើឲ្យ `runTransaction`
// **ដោះភ្លាម · បដិសេធ · ឬព្យួរអស់កល្ប** — **គ្មានមួយណាដោះ *យឺតជាងពិដាន*** សោះ
// (សំណួរទី ៩ — របៀបបរាជ័យទី ៤ ៖ «យឺត តែជោគជ័យ»)។
//
// ច្បាប់ដែលឯកសារនេះចាក់សោ ៖
//   ១. ការព្យួរ ➜ promise ដើមត្រូវ **រក្សាទុក** ហើយពេលវា commit យឺត ការងារ
//      ក្រោយ commit ត្រូវរត់ **ដូចផ្លូវធម្មតាបេះបិទ** (ធុងសំរាម · លុយ · ស្ថិតិយក)។
//   ២. ⛔ toast ពេលព្យួរត្រូវ **និយាយការពិត** — មិនអះអាងថា «ត្រឡប់មកវិញ» ខណៈ
//      transaction នៅរស់។
//   ៣. ⛔ ការបញ្ចប់យឺតត្រូវរត់ **តែម្តង** — គ្មានលុយដកស្ទួន · ធុងសំរាមស្ទួន។
//   ៤. ⛔ transaction ដែល **បោះបង់យឺត** (committed:false) ឬ **បដិសេធយឺត**
//      ➜ **មិនត្រូវ** សរសេរធុងសំរាម ឬដកលុយ (ទិសផ្ទុយ)។
//   ៥. ⛔ ទិសផ្ទុយ ៖ បណ្តាញធម្មតា ➜ លទ្ធផលដដែលបេះបិទ ដកម្តងគត់។
const path = require('path');
const vm = require('vm');
const { localAuthRuntime } = require('./local-auth-runtime.cjs');
const { moduleRuntime, memoryStorage } = require('./react-view');
const { reactRuntime } = require('./react-view.js');

const ROOT = process.env.LATECOMMIT_APP_DIR ? path.resolve(process.env.LATECOMMIT_APP_DIR)
    : (process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '../..'));

let pass = 0;
let fail = 0;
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
function check(condition, label, detail) {
    if (condition) { pass++; console.log('   ok    ' + label); }
    else { fail++; console.log('  FAIL   ' + label + (detail !== undefined ? '\n         ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
}

let src = '';
try {
    src = require('./react-view').readAppCode(ROOT, 'ZoeW').replace(/\r\n?/g, '\n');
} catch (e) {
    console.log('  FAIL   មិនអាចវាស់ tree ដែលបានជ្រើស ➜ ' + e.message);
    console.log('\n❌ ធ្លាក់ 1 — មិនអាចអានកូដសម្រាប់ checker ពី tree ដែលបានជ្រើស');
    process.exit(1);
}

function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function sliceBalanced(text, from) {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') { depth--; if (depth === 0) return text.slice(from, i + 1); }
    }
    return null;
}

function extractFn(name) {
    const re = new RegExp('\\n(\\s*)(async\\s+)?function ' + name + '\\s*\\(');
    const m = re.exec(src);
    if (!m) return null;
    const head = src.indexOf('function ' + name, m.index);
    const brace = src.indexOf('{', src.indexOf('(', head));
    const body = sliceBalanced(src, brace);
    if (!body) return null;
    return (m[2] ? 'async ' : '') + src.slice(head, brace) + body;
}

function extractConst(name) {
    const m = new RegExp('\\n\\s*const ' + name + ' = ([^;]+);').exec(src);
    return m ? 'const ' + name + ' = ' + m[1] + ';' : null;
}

console.log('\n=== ០. ជាន់អប្បបរមា ===');
check(src.split('\n').length >= 4000, 'ZoeW/src/** មិនទទេ (>= 4000 បន្ទាត់)', src.split('\n').length);
// Count the same awaited dbOp contract through actual immutable SDK aliases.
const { auditModuleSources, wrappedTransactionCallSites } = require('./react-view');
function awaitedDbOpTransactionCount(sources) {
    const sites = new Set(wrappedTransactionCallSites(sources).map(s => s.module + ':' + s.start));
    let count = 0;
    sources.forEach((source, index) => {
        const ast = require('acorn').parse(source, { ecmaVersion: 'latest' });
        function visit(node, parent, grandparent) {
            if (!node || typeof node.type !== 'string') return;
            if (sites.has(index + ':' + node.start) && parent?.type === 'CallExpression'
                && parent.callee.type === 'Identifier' && parent.callee.name === 'dbOp'
                && parent.arguments[0] === node && grandparent?.type === 'AwaitExpression') count++;
            for (const value of Object.values(node)) {
                if (Array.isArray(value)) value.forEach(child => visit(child, node, parent));
                else if (value && typeof value === 'object') visit(value, node, parent);
            }
        }
        visit(ast);
    });
    return count;
}
const dbOpSites = awaitedDbOpTransactionCount(auditModuleSources(path.join(ROOT, 'ZoeW'), src));
check(awaitedDbOpTransactionCount(['async function x(){ const sdk=fb; await dbOp(sdk.runTransaction(r,f)); }']) === 1,
    'alias-aware count accepts actual awaited SDK alias');
check(awaitedDbOpTransactionCount(['async function x(sdk){ await dbOp(sdk.runTransaction(r,f)); fb.runTransaction(r,f); }']) === 0,
    'alias-aware count rejects foreign SDK and unwrapped calls');
check(dbOpSites >= 6, 'ឃើញ `await dbOp(fb.runTransaction(` >= 6 កន្លែង', dbOpSites);

const REAL_FNS = [
    'getZtoTrashMode', 'ztoTrashModeOf', 'getShopZtoTrashMode', 'getManualZtoTrashMode', 'lastSeenShopZtoTrashMode', 'effectiveZtoTrashMode', 'shopZtoTrashMode', 'getLookupApiConfig', 'shopOwnsSetting', 'lookupApiIsZto', 'lookupApiIsPalm', 'stampTrashPolicy', 'barcodeZtoSigned', 'trashEntryIsFinal',
    'elapsedSince', 'withTimeout', 'dbOp', 'dbOpStalled', 'armLateWrite', 'retryAsync',
    'barcodeEntriesOf', 'normalizeBarcodesOf', 'ensureBarcodeArrayForItem', 'applyBarcodeCloseState', 'latestBarcodeCloseStamp', 'settleRemovedRow', 'settleRowCloseState', 'barcodeCloseIsRipe', 'barcodeAbandonIsRipe', 'barcodeAbandonBasis', 'itemAbandonRipeAt',
    'itemHasRestoreMarkers', 'stripHistoryOnlyMarkers', 'trashClaimPolicy', 'newTrashClaimToken', 'trashClaimAge', 'trashClaimHeldByOther', 'ownLeftoverTrashClaim', 'trashClaimOwned', 'stripTrashClaim', 'itemHasLiveTrashClaim', 'trashClaimRecords', 'writeTrashClaimRecords', 'noteTrashClaim', 'dropTrashClaim', 'handTrashClaimToJournal', 'trashClaimOnlyOurs', 'trashMoveWitness', 'forgetTrashClaim', 'pendingTrashClaims', 'trashClaimOwner', 'trashClaimOwnerIsCurrent', 'claimTrashBarcodes', 'releaseTrashClaims', 'beginTrashClaim', 'releaseLeftoverTrashClaims',
    'dropStaleRestoreMarkers', 'parseTimestampFromId', 'generateUniqueId', 'cloneRestoreItem',
    'ledgerNumber', 'ledgerAppliedDelta', 'ledgerDeltaWithClamp', 'revertLedgerRecordInMemory',
    'recalcItemMoneyFromBarcodes', 'applyLedgerBucketDelta', 'commitRevenueBucketDelta', 'ledgerZeroDelta', 'ledgerRejectionVerdict', 'ledgerMarkUnknown', 'ledgerServerVerdict', 'ledgerMemoryCompensationClaimed', 'revertLedgerBucketOnServer', 'revertRevenueLedgerDelta', 'correctRevenueLedgerToActual', 'addRevenueToDailyAndMonthlyRecord',
    'runLedgerTransaction', 'ledgerDedOf', 'ledgerDedValue', 'ledgerCarryDed', 'captureLedgerSession', 'commitDailyRevenueDelta', 'commitMonthlyRevenueDelta', 'alignMonthlyLedgerToDaily', 'getPickupPhoneKey',
    'ledgerOpRingOf', 'ledgerOpRing', 'ledgerOpWitness', 'ledgerTagged', 'ledgerDeltaIntent', 'ledgerDeltaCompanion', 'ledgerCompanionState',
    'barcodeRegistryKey', 'pickupBarcodeKey', 'pickupSetSize', 'tallyPickupPhones',
    'pickupSetFromRecord', 'buildPickupRecordFromSet', 'applyPickupMarksToSet',
    'collectPickupMarks', 'applyPickupMarksInMemory', 'commitPickupMarks',
    'markPickupBarcodes', 'revertPickupMarks', 'reapplyPickupMarks', 'healPickupKeysLeftRow', 'admitPickupKeysClosedAgain', 'pickupTruthMarks', 'readPickupTruthViews', 'txRestUrl', 'txReadServerValue',
    'getZoneDateKey', 'appZoneParts', 'statsMoney', 'statsPositive', 'ledgerNumber', 'collectedSetFromRecord', 'collectedMarkValueOf', 'collectedDayOfStamp', 'collectedDayHoldingKey',
    'collectedMarksFor', 'commitCollectedMarks', 'markCollectedRevenue', 'reconcileCollectedHistory', 'collectedRetentionCutoffKey',
    'restoreClaimedItemToScanHistory', 'prepareCleanupClaim', 'cleanupLockManager', 'beginCleanupOperation', 'releaseCleanupOperation', 'markCleanupJournalLive', 'releaseCleanupJournalLive', 'holdCleanupJournalLive',
    'cleanupTrashCodes', 'markCleanupTrashDeducted', 'cleanupHistoryForRecovery', 'settleCleanupDeduction', 'ledgerEventToken', 'ledgerRecordTokens', 'ledgerTokenSeen', 'ledgerPriorSeen', 'ledgerReceiptsStand', 'ledgerTotalsOf', 'ledgerLatestMonths', 'ledgerMonthTrimmed', 'ledgerMirrorStep', 'ledgerEventDecision', 'commitLedgerEventStep', 'cleanupScanDateOf', 'cleanupEventAt', 'cleanupEventAmounts', 'cleanupLedgerUnanchored', 'anchorCleanupLedger', 'cleanupLedgerPrior', 'readRestoreServerNode', 'deductCleanupLedgerKeyed', 'deductCleanupRevenue', 'cleanupJournalClaimMatches', 'patchCleanupJournalEntry', 'noteCleanupLedgerTry', 'cleanupLedgerResult', 'cleanupMoveLanding', 'cleanupTrashStanding', 'cleanupWhereabouts', 'cleanupNowhereHeld', 'rekeyCleanupEntry', 'cleanupRestoreMovedOn', 'cleanupClaimJournaled', 'claimCleanupTrashSlot', 'collectedSettleHolds', 'collectedSettleHeld', 'claimAndCleanupItem', 'removeSingleBarcode', 'admitRemoval', 'openRemoval', 'noteRemoveSessionSwitch', 'takeBarcodeFromRow', 'removalUpdaterOf', 'releaseRemoval', 'dropRemovedFromView', 'removalTrashOf', 'returnUnsavedRemoval', 'saveRemovalTrash', 'finishRemoval', 'armLateRemoval', 'showRemovalRefused', 'openDeletion', 'noteDeleteSessionSwitch', 'dropShownRow', 'deletionUpdaterOf', 'deletedTrashOf', 'returnUnsavedDeletion', 'saveDeletedTrash', 'finishDeletion', 'armLateDeletion', 'showDeletionRefused', 'prepareDeletedTrash', 'deleteSingleItem',
    'holdCollectedSettle', 'toggleIndividualBarcodeClose', 'applyBarcodeCloseChange', 'toggleCloseStatus', 'stampBarcodeCloser', 'claimBarcodeCloser', 'settleClaimedCloser', 'deviceCloserKey'
];
// helper ថ្មីដែលការកែនាំមក — លើ tree មុនកែ វាអវត្តមាន ➜ stub ដើម្បីឲ្យការ
// អះអាងឥរិយាបថនៅតែរត់ (មេរៀន 2.19.3 ៖ កុំបញ្ឈប់ checker)
const OPTIONAL_FNS = ['cleanupPartialTrashId', 'trashSlotSharesClaim', 'armLateCommit', 'viewListModalShowing', 'notifyIfSlow', 'settleLockWithin', 'reconcileCollectedPriceState',
    'safeStoreGet', 'safeStoreSet', 'safeStoreRemove',
    'shopScope', 'liveShopScope', 'cleanupJournalScope', 'cleanupJournalScopeMismatch',
    'readCleanupJournal', 'writeCleanupJournal', 'noteCleanupJournalEntry', 'markCleanupJournalStage', 'clearCleanupJournalEntry',
    'cleanupCollectedKept', 'cleanupDropsMirror', 'remarkCleanupCollectedKept', 'restoreAddedCodesOf', 'restorePendingCode', 'pickupCopyMarks', 'trashReasonDeducted', 'trashReasonOf',
    'notePickupKeyAdds', 'pickupAddClockNow', 'pickupKeyAddedSince'];
const fnSrc = {};
const missing = [];
for (const name of REAL_FNS) {
    const s = extractFn(name);
    if (s) fnSrc[name] = s; else missing.push(name);
}
check(missing.length === 0, 'រក function ពិតឃើញទាំង ' + REAL_FNS.length, missing);
for (const name of missing) fnSrc[name] = 'function ' + name + '() { return Promise.resolve(); }';
const optionalSrc = OPTIONAL_FNS.map((name) => extractFn(name)).filter(Boolean).join('\n\n')
    // ⛔ លើ tree មុនកែ `notifyIfSlow` អវត្តមាន ➜ ត្រូវ stub ដើម្បីឲ្យការអះអាង
    // ឥរិយាបថនៅតែរត់ (មេរៀន 2.19.3 ៖ កុំបញ្ឈប់ checker)។
    + (extractFn('notifyIfSlow') ? '' : '\n\nfunction notifyIfSlow(p) { return p; }')
    // ⛔ `settleLockWithin` អវត្តមានលើ tree មុនកែ ➜ stub ដែល **រក្សាឥរិយាបថដើម**
    // (រង់ចាំពេញ · បញ្ជូនតម្លៃត្រឡប់) ដើម្បីឲ្យការអះអាងឥរិយាបថនៅតែរត់។
    + (extractFn('settleLockWithin') ? '' : '\n\nfunction settleLockWithin(p) { return Promise.resolve(p); }')
    + '\n\nfunction clearScannedRemovalInFlight() {}'
    // ⛔ journal នៃការសម្អាត ៖ លើ tree មុនកែវាអវត្តមាន ➜ stub ដើម្បីឲ្យ
    //    ការអះអាងឥរិយាបថនៅតែរត់ (មេរៀន 2.19.3)។
    + (extractFn('noteCleanupJournalEntry') ? '' : '\n\nfunction noteCleanupJournalEntry() {}')
    + (extractFn('markCleanupJournalStage') ? '' : '\n\nfunction markCleanupJournalStage() {}')
    + (extractFn('clearCleanupJournalEntry') ? '' : '\n\nfunction clearCleanupJournalEntry() {}')
    ;

// នាឡិកាមាត្រដ្ឋាន ៖ ពិដាន ១៥ វិ. ក្លាយជា ៣០០ms ➜ តេស្តលឿន តែកូដពិតមិនប្រែ
const TIME_SCALE = 50;
const LATE_REAL_MS = 480;          // ≈ ២៤ វិ. ក្នុងពេល App ➜ ក្រោយពិដាន ១៥ វិ.
const SETTLE_REAL_MS = 900;
const T0 = 1750000000000;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const SCAN_DATE = '2026-08-19';

function buildWorld(seed, opts) {
    opts = opts || {};
    const store = {
        zoew_scan_history_cod_dod: clone(seed.history || {}),
        zoew_recently_deleted_cod_dod: clone(seed.trash || {}),
        zoew_daily_revenue_cod_dod: clone(seed.daily || {}),
        zoew_monthly_revenue_cod_dod: clone(seed.monthly || {}),
        zoew_daily_pickup_cod_dod: clone(seed.pickup || {})
    };
    const world = { store, now: opts.now || T0, toasts: [], txCalls: 0, commits: 0, updates: [], timers: new Set() };

    function getPath(raw) {
        const parts = String(raw || '').split('/').filter(Boolean);
        let cur = store;
        for (const part of parts) {
            if (!cur || typeof cur !== 'object') return null;
            cur = cur[part];
        }
        return cur === undefined ? null : cur;
    }
    function setPath(raw, value) {
        const parts = String(raw || '').split('/').filter(Boolean);
        if (!parts.length) {
            Object.keys(store).forEach((k) => delete store[k]);
            Object.assign(store, clone(value) || {});
            return;
        }
        let cur = store;
        for (let i = 0; i < parts.length - 1; i++) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
            cur = cur[parts[i]];
        }
        const key = parts[parts.length - 1];
        if (value === null || value === undefined) { delete cur[key]; return; }
        cur[key] = clone(value);
    }
    const hostSetTimeout = setTimeout;
    const historyPath = (p) => /^zoew_scan_history_cod_dod\//.test(p);
    const mode = opts.historyMode || 'normal';   // normal · late · lateAbort · lateReject

    const fb = {
        ref: (_db, raw) => ({ path: raw === undefined ? '' : String(raw) }),
        get: (ref) => {
            const value = getPath(ref.path);
            return Promise.resolve({ exists: () => value !== null, val: () => clone(value) });
        },
        increment: (n) => ({ __increment: n }),
        runTransaction: (ref, updater) => {
            const p = ref.path;
            const run = (forceAbort) => {
                world.txCalls++;
                const next = forceAbort ? undefined : updater(clone(getPath(p)));
                if (next === undefined) return { committed: false, snapshot: { val: () => clone(getPath(p)) } };
                world.commits++;
                setPath(p, next);
                return { committed: true, snapshot: { val: () => clone(getPath(p)) } };
            };
            const peek = historyPath(p) && mode !== 'normal' ? updater(clone(getPath(p))) : undefined;
            const claimStep = !!peek && Array.isArray(peek.barcodes) && peek.barcodes.some((b) => b && b.trashClaim);
            if (!historyPath(p) || mode === 'normal' || claimStep) return Promise.resolve().then(() => run(false));
            return new Promise((resolve, reject) => {
                const t = hostSetTimeout(() => {
                    world.timers.delete(t);
                    if (mode === 'lateReject') { reject(new Error('disconnect')); return; }
                    resolve(run(mode === 'lateAbort'));
                }, LATE_REAL_MS);
                world.timers.add(t);
            });
        },
        update: (ref, updates) => Promise.resolve().then(() => {
            world.updates.push({ path: ref.path, keys: Object.keys(updates) });
            Object.keys(updates).forEach((key) => {
                const full = [ref.path, key].filter(Boolean).join('/');
                const v = updates[key];
                if (v && typeof v === 'object' && v.__increment !== undefined) {
                    setPath(full, (parseFloat(getPath(full)) || 0) + v.__increment);
                } else setPath(full, v);
            });
        })
    };

    const scaled = {
        setTimeout: (fn, ms, ...a) => {
            const t = setTimeout(fn, Math.max(0, Math.round((ms || 0) / TIME_SCALE)), ...a);
            world.timers.add(t);
            return t;
        },
        clearTimeout: (t) => { world.timers.delete(t); return clearTimeout(t); }
    };

    const context = vm.createContext({ closerKey: '', ztoState: { ztoTrashMode: { state: 'off', palmAt: 0, cookieAt: 0, failedAt: 0 }, ztoTrashModeWrote: { palmAt: 0, cookieAt: 0 } }, ZTO_TRASH_MODE_ACTIVE_MS: 7 * 24 * 60 * 60 * 1000, 
        console, Promise, Math, Date: class extends Date { static now() { return world.now; } }, JSON, Object, Array, String, Number, Boolean, Map, Set, Error, RegExp,
        parseFloat, parseInt, isNaN, isFinite, queueMicrotask,
        setTimeout: scaled.setTimeout,
        clearTimeout: scaled.clearTimeout,
        window: {},
        document: { getElementById: () => null },
        confirm: () => true, askInApp: async () => true,
        db: {}, authGeneration: 0,
        fb,
        dbRefHistory: fb.ref({}, 'zoew_scan_history_cod_dod'),
        dbRefDeleted: fb.ref({}, 'zoew_recently_deleted_cod_dod'),
        dbRefDailyRevenue: fb.ref({}, 'zoew_daily_revenue_cod_dod'),
        dbRefMonthlyRevenue: fb.ref({}, 'zoew_monthly_revenue_cod_dod'),
        dbRefDailyPickup: fb.ref({}, 'zoew_daily_pickup_cod_dod'),
        dbRefDailyCollected: fb.ref({}, 'zoew_daily_collected_cod_dod'),
        // នាឡិកាទុកចិត្តបែបសាកល្បង សម្រាប់ commit យឺត; រក្សា world.now ដើម។
        sessionExpiryCheck: 'live', serverTimeOffsetMs: 0, serverClockTrusted: true,
        getServerNow: () => world.now,
        getFormattedDate: () => SCAN_DATE,
        showToast: (msg) => { world.toasts.push(String(msg)); },
        closeModal: () => {},
        openViewListModal: () => {},
        refreshCurrentHistoryView: () => {},
        updateRecentPhonesList: () => {},
        dbListenerViewIsStale: () => false,
        isActiveRestoreClaim: () => false,
        DB_LISTENER_KEY_DELETED: 'deleted',
        DB_LISTENER_KEY_HISTORY: 'history',
        scanHistory: [],
        deletedItems: [],
        dailyRevenueData: {},
        monthlyRevenueData: {},
        dailyPickupData: {},
        dailyCollectedData: {},
        activeParentItemId: null,
        isModalOpen: false,
        cleanupInFlight: new Set(), liveTrashClaims: new Set(), trashClaimPage: Math.random().toString(36).slice(2), cleanupOperationOwners: new Map(),
        activeRestoreClaims: new Map()
    });

    const declaredConfig = { databaseURL: 'https://fixture-late-commit-test.invalid' };
    const authRuntime = localAuthRuntime(ROOT, src);
    context.__storage = memoryStorage({ zoew_firebase_config: JSON.stringify(declaredConfig) });
    context.appLocalStore = context.__storage;
    authRuntime.prepare(context, declaredConfig);
    const code = [
        reactRuntime(src, { exclude: REAL_FNS.concat(OPTIONAL_FNS, ['appLocalStore']), context }),
        shippedDecl(extractConst('TWO_HOURS_MS'), 'TWO_HOURS_MS', 'const TWO_HOURS_MS = 7200000;'),
        shippedDecl(extractConst('COLLECTED_SETTLE_HOLD_MS'), 'COLLECTED_SETTLE_HOLD_MS', 'const COLLECTED_SETTLE_HOLD_MS = 120000;'),
        shippedDecl(extractConst('TRASH_FINAL_CONFIRM_NOTE'), 'TRASH_FINAL_CONFIRM_NOTE', "const TRASH_FINAL_CONFIRM_NOTE = '';"),
        shippedDecl(extractConst('RESTORE_IN_PROGRESS_CLOSE_TEXT'), 'RESTORE_IN_PROGRESS_CLOSE_TEXT', "const RESTORE_IN_PROGRESS_CLOSE_TEXT = '';"),
        shippedDecl(extractConst('TRASH_CLAIM_CLOSE_TEXT'), 'TRASH_CLAIM_CLOSE_TEXT', "const TRASH_CLAIM_CLOSE_TEXT = '';"),
        shippedDecl(extractConst('ABANDON_AGE_MS'), 'ABANDON_AGE_MS', 'const ABANDON_AGE_MS = 604800000;'),
        shippedDecl(extractConst('TRASH_REASON_META'), 'TRASH_REASON_META', "const TRASH_REASON_META = { remove: { deducted: true }, returned: { deducted: true }, pickup: { deducted: false }, delete: { deducted: false } };"),
        shippedDecl(extractConst('DB_OP_TIMEOUT_MS'), 'DB_OP_TIMEOUT_MS', 'const DB_OP_TIMEOUT_MS = 15000;'),
        shippedDecl(extractConst('LEDGER_OP_RING_MAX'), 'LEDGER_OP_RING_MAX', 'const LEDGER_OP_RING_MAX = 12;'),
        shippedDecl(extractConst('PICKUP_PHONE_KEY_MAX'), 'PICKUP_PHONE_KEY_MAX', 'const PICKUP_PHONE_KEY_MAX = 64;'),
        shippedDecl(extractConst('PICKUP_KEY_ADD_MAX'), 'PICKUP_KEY_ADD_MAX', 'const PICKUP_KEY_ADD_MAX = 2000;'),
        shippedDecl(extractConst('PICKUP_HEAL_TRIES'), 'PICKUP_HEAL_TRIES', 'const PICKUP_HEAL_TRIES = 4;'),
        (shippedDecl(src.match(/\blet pickupAddClock = [^;\n]+;/), 'pickupAddClock', ['let pickupAddClock = 0;']))[0],
        (shippedDecl(src.match(/\bconst pickupKeyLastAdd = new Map\(\);/), 'pickupKeyLastAdd', ['const pickupKeyLastAdd = new Map();']))[0],
        shippedDecl(extractConst('APP_TIME_ZONE'), 'APP_TIME_ZONE', "const APP_TIME_ZONE = 'Asia/Phnom_Penh';"),
        shippedDecl(extractConst('APP_TIME_ZONE_OFFSET_MINUTES'), 'APP_TIME_ZONE_OFFSET_MINUTES', 'const APP_TIME_ZONE_OFFSET_MINUTES = 420;'),
        shippedDecl(extractConst('DAILY_COLLECTED_KEEP_DAYS'), 'DAILY_COLLECTED_KEEP_DAYS', 'const DAILY_COLLECTED_KEEP_DAYS = 7;'),
        shippedDecl(extractConst('PICKUP_DATE_KEY_PATTERN'), 'PICKUP_DATE_KEY_PATTERN', 'const PICKUP_DATE_KEY_PATTERN = /^\\d{4}-\\d{2}-\\d{2}$/;'),
        shippedDecl(extractConst('TRASH_WRITE_SLOW_NOTICE_MS'), 'TRASH_WRITE_SLOW_NOTICE_MS', 'const TRASH_WRITE_SLOW_NOTICE_MS = 15000;'),
        shippedDecl(extractConst('LOCK_STALL_RELEASE_MS'), 'LOCK_STALL_RELEASE_MS', 'const LOCK_STALL_RELEASE_MS = 15000;'),
        shippedDecl(extractConst('CLEANUP_LIVE_LOCK_PREFIX'), 'CLEANUP_LIVE_LOCK_PREFIX', "const CLEANUP_LIVE_LOCK_PREFIX = 'zoew-cleanup-live-';"),
        shippedDecl(extractConst('cleanupJournalLive'), 'cleanupJournalLive', 'const cleanupJournalLive = new Map();'),
        shippedDecl(extractConst('cleanupResumeBarrier'), 'cleanupResumeBarrier', 'const cleanupResumeBarrier = { settled: Promise.resolve() };'),
        shippedDecl(extractConst('CLEANUP_JOURNAL_KEY'), 'CLEANUP_JOURNAL_KEY', "const CLEANUP_JOURNAL_KEY = 'zoew_cleanup_journal_v2:';"),
        shippedDecl(extractConst('CLEANUP_JOURNAL_MAX'), 'CLEANUP_JOURNAL_MAX', 'const CLEANUP_JOURNAL_MAX = 200;'),
        shippedDecl(extractConst('CLEANUP_STAGE_MOVED'), 'CLEANUP_STAGE_MOVED', "const CLEANUP_STAGE_MOVED = 'moved';"),
        shippedDecl(extractConst('CLEANUP_STAGE_LEDGER'), 'CLEANUP_STAGE_LEDGER', "const CLEANUP_STAGE_LEDGER = 'ledger';"),
        shippedDecl(extractConst('CLEANUP_STAGE_FLIP'), 'CLEANUP_STAGE_FLIP', "const CLEANUP_STAGE_FLIP = 'flip';"),
        shippedDecl(extractConst('CLEANUP_STAGE_SLOT'), 'CLEANUP_STAGE_SLOT', "const CLEANUP_STAGE_SLOT = 'slot';"),
        shippedDecl(extractConst('CLEANUP_NOWHERE_HOLD_MS'), 'CLEANUP_NOWHERE_HOLD_MS', "const CLEANUP_NOWHERE_HOLD_MS = 600000;"),
        shippedDecl(extractConst('CLEANUP_NOWHERE_BREAK_MS'), 'CLEANUP_NOWHERE_BREAK_MS', "const CLEANUP_NOWHERE_BREAK_MS = 180000;"),
        shippedDecl(extractConst('CLEANUP_STAGE_COLLECTED'), 'CLEANUP_STAGE_COLLECTED', "const CLEANUP_STAGE_COLLECTED = 'collected';"),
        shippedDecl(extractConst('CLEANUP_LEDGER_KEYED'), 'CLEANUP_LEDGER_KEYED', "const CLEANUP_LEDGER_KEYED = 'keyed';"),
        shippedDecl(extractConst('CLEANUP_LEDGER_RETRY_MAX'), 'CLEANUP_LEDGER_RETRY_MAX', 'const CLEANUP_LEDGER_RETRY_MAX = 10;'),
        shippedDecl(extractConst('CLEANUP_NO_PRIOR'), 'CLEANUP_NO_PRIOR', 'const CLEANUP_NO_PRIOR = { d: [], m: [] };'),
        ...['txCanonical', 'txSameValue'].map((name) => {
            const code = extractFn(name);
            if (!code) throw new Error('late commit: missing actual function ' + name);
            return code;
        }),
        ...REAL_FNS.map((name) => fnSrc[name]),
        optionalSrc
    ].join('\n\n');
    const protocol = moduleRuntime(ROOT, src, [{ path: 'src/core/session-verification.ts', expose: ['sessionVerificationRequired'] }, { path: 'src/core/clock.ts', expose: ['captureClockOperation', 'serverClockIsTrustworthy', 'cleanupClockIsTrustworthy', 'getServerClockBounds'] }, 'src/domain/barcode-key.ts', { path: 'src/domain/origin-hold.ts', expose: ['originText', 'originCountry', 'originHoldMs', 'itemStoredOrigin'] }, { path: 'src/features/origin-probe.ts', expose: ['barcodeOrigin', 'barcodeHoldMs', 'originProbeAvailable', 'originProbeHolds'] }, 'src/services/row-operation-lock.ts', 'src/domain/trash-generation.ts', 'src/services/trash-generation.ts', 'src/core/storage-keys.ts', 'src/core/shop-scope.ts', 'src/domain/barcode.ts', { path: 'src/domain/pickup-reset-proof.ts', expose: ['assertPickupResetApplied', 'preservePickupResetApplied'] }, 'src/domain/pickup.ts', 'src/domain/cleanup.ts', { path: 'src/services/connection-flow.ts', expose: ['captureConnectionOperation'] }, { path: 'src/domain/restore-claim.ts', expose: ['clearRestoreFinalization'] }, { path: 'src/features/restore.ts', expose: ['resumeBlockedRestoreCancellations'] }]);
    context.auth = { currentUser: { uid: 'fixture-user' } };
    context.dataState = { pickupPendingVersion: 0 };
    context.pickupPendingVersion = 0;
    context.navigator = { onLine: true };
    vm.runInContext(authRuntime.code + '\n' + authRuntime.withoutBindings(protocol.code + '\n' + protocol.withoutBindings(code)), context);
    // ⛔ រយៈថ្ងៃ (A695) ៖ `applyPickupMarksInMemory()` ពិតហៅ `dailyScopeLoaded()` ➜ helper ពិត · រយៈបើកលំនាំដើមរបស់ `dailyWindowRuntime()` (ថ្ងៃ fixture នៅក្នុងរយៈ · ថ្ងៃចាស់មិនទាន់មក)
    vm.runInContext(require('./react-view').dailyWindowRuntime(src, { context }), context);
    authRuntime.seed(context, declaredConfig);
    // ⛔ `dbOp` ពិតហៅ `probeDatabaseLiveness()` ពេលព្យួរ (ការវាស់ភាពរស់ ៖ `emu/app-network-e2e-test`) ➜ stub «មិនវាស់»
    vm.runInContext('var probeDatabaseLiveness = function () { return Promise.resolve(null); };', context);
    require('./app-sandbox.cjs').completeSandbox(context, ROOT);

    world.context = context;
    world.getPath = getPath;
    world.syncListener = () => {
        const raw = getPath('zoew_scan_history_cod_dod') || {};
        context.scanHistory.length = 0;
        Object.keys(raw).forEach((key) => context.scanHistory.push(clone(raw[key])));
        const trash = getPath('zoew_recently_deleted_cod_dod') || {};
        context.deletedItems.length = 0;
        Object.keys(trash).forEach((key) => context.deletedItems.push(clone(trash[key])));
        context.dailyRevenueData = clone(getPath('zoew_daily_revenue_cod_dod') || {});
        context.monthlyRevenueData = clone(getPath('zoew_monthly_revenue_cod_dod') || {});
        context.dailyPickupData = clone(getPath('zoew_daily_pickup_cod_dod') || {});
        context.dailyCollectedData = clone(getPath('zoew_daily_collected_cod_dod') || {});
    };
    world.wait = (ms) => new Promise((resolve) => hostSetTimeout(resolve, ms));
    world.dispose = () => { world.timers.forEach(clearTimeout); world.timers.clear(); };
    world.trashItems = () => Object.values(getPath('zoew_recently_deleted_cod_dod') || {});
    world.daily = () => getPath('zoew_daily_revenue_cod_dod/' + SCAN_DATE) || {};
    world.monthly = () => getPath('zoew_monthly_revenue_cod_dod/' + SCAN_DATE.slice(0, 7)) || {};
    world.pickupDay = () => getPath('zoew_daily_pickup_cod_dod/' + SCAN_DATE) || {};
    world.syncListener();
    return world;
}

function bc(code, cod, dod, closed, closedAt) {
    const b = { code, cod, dod, locker: 'N/A', time: 't', isClosed: !!closed, isDeducted: false, isFromDeletion: false, createdAt: T0 };
    if (closed) b.closedAt = closedAt || T0;
    return b;
}
function parcel(id, barcodes, extra) {
    return Object.assign({
        id, phone: '012345678', scanDate: SCAN_DATE, createdAt: T0, barcodes, count: barcodes.length,
        cod: barcodes.reduce((s, b) => s + b.cod, 0), dod: barcodes.reduce((s, b) => s + b.dod, 0),
        price: barcodes.reduce((s, b) => s + b.cod + b.dod, 0), barcode: barcodes[0].code,
        isClosed: barcodes.every((b) => b.isClosed), isCalled: false, time: 't'
    }, extra || {});
}
const ledgerSeed = () => ({
    daily: { [SCAN_DATE]: { codDollar: 100, dodDollar: 40, totalCount: 5 } },
    monthly: { [SCAN_DATE.slice(0, 7)]: { codDollar: 100, dodDollar: 40, totalCount: 5 } }
});
// ⛔ វាស់ **ការពិត** មិនមែន **ការជ្រើសពាក្យ** ៖ សារដែលកុហកគឺសារដែលអះអាងថា
// ការផ្លាស់ប្តូរ **ត្រូវបានដកវិញ** ខណៈ transaction នៅរស់ ហើយនឹង commit។
// «បណ្តាញត្រឡប់មកវិញ» មិនមែនជាការអះអាងបែបនោះទេ ➜ វាមិនត្រូវរាប់ជាការកុហក។
const stallToastLies = (toasts) => toasts.filter((t) =>
    /ទិន្នន័យត្រូវបានត្រឡប់មកវិញ|កំពុងត្រឡប់ស្ថានភាពដើមវិញ|ស្ថានភាពត្រូវបានត្រឡប់ដើមវិញ/.test(t));
const stallToastWaits = (toasts) => toasts.filter((t) => /^⏳/.test(t));

async function scenarioRemove(mode) {
    const label = mode === 'normal' ? 'បណ្តាញធម្មតា' : 'commit យឺតក្រោយពិដាន';
    console.log('\n=== ១' + (mode === 'normal' ? 'ក' : 'ខ') + '. removeSingleBarcode — ' + label + ' ===');
    const seed = Object.assign({ history: { id_rm: parcel('id_rm', [bc('AAA111', 10, 0, false), bc('BBB222', 0, 25, false)]) } }, ledgerSeed());
    const world = buildWorld(seed, { historyMode: mode });
    const ran = world.context.removeSingleBarcode('id_rm', 'AAA111');
    await world.wait(LATE_REAL_MS + SETTLE_REAL_MS);
    await ran.catch(() => {});
    world.dispose();

    const live = world.getPath('zoew_scan_history_cod_dod/id_rm');
    const trash = world.trashItems();
    check(!!live && live.barcodes.length === 1 && live.barcodes[0].code === 'BBB222',
        'barcode A ចេញពីប្រវត្តិលើ server (transaction commit)', live && live.barcodes.map((b) => b.code));
    check(trash.length === 1 && trash[0].trashReason === 'remove' && trash[0].barcodes[0].code === 'AAA111',
        '⛔ ស្នូល ៖ ធុងសំរាមមាន A ជា «ដក» **១ ធាតុគត់**', trash.map((t) => t.trashReason + ':' + t.barcodes.map((b) => b.code)));
    check(trash.length === 1 && trash[0].barcodes[0].isDeducted === true, 'barcode ក្នុងធុងសំរាមមាន isDeducted = true (ស្តារ ➜ បូកវិញ)');
    check(world.daily().codDollar === 90 && world.daily().totalCount === 4,
        '⛔ លុយ ៖ ចំណូលថ្ងៃដក $10 និង ១ កញ្ចប់ **ម្តងគត់**', world.daily());
    check(world.monthly().codDollar === 90, 'ចំណូលខែដកដដែល', world.monthly());
    if (mode !== 'normal') {
        check(stallToastLies(world.toasts).length === 0,
            '⛔ toast ពេលព្យួរមិនអះអាងថាការដកត្រូវបានដកវិញ (transaction នៅរស់)', world.toasts);
        check(stallToastWaits(world.toasts).length === 1,
            '⛔ ២ ខាង ៖ អ្នកប្រើត្រូវដឹងថាវានឹងបញ្ចប់ដោយស្វ័យប្រវត្តិ (សារ ⏳ ១)', world.toasts);
    } else {
        check(world.toasts.some((t) => /កាត់ប្រាក់/.test(t)), 'toast ជោគជ័យធម្មតា', world.toasts);
    }
}

async function scenarioRemoveLateAbort(mode) {
    console.log('\n=== ១គ. removeSingleBarcode — transaction ' + (mode === 'lateAbort' ? 'បោះបង់យឺត' : 'បដិសេធយឺត (disconnect)') + ' ➜ ទិសផ្ទុយ ===');
    const seed = Object.assign({ history: { id_rm: parcel('id_rm', [bc('AAA111', 10, 0, false), bc('BBB222', 0, 25, false)]) } }, ledgerSeed());
    const world = buildWorld(seed, { historyMode: mode });
    const ran = world.context.removeSingleBarcode('id_rm', 'AAA111');
    await world.wait(LATE_REAL_MS + SETTLE_REAL_MS);
    await ran.catch(() => {});
    world.dispose();
    check(world.trashItems().length === 0, '⛔ គ្មានធុងសំរាម ពេល transaction មិន commit', world.trashItems().length);
    check(world.daily().codDollar === 100 && world.daily().totalCount === 5, '⛔ លុយមិនប្រែ ពេល transaction មិន commit', world.daily());
    const live = world.getPath('zoew_scan_history_cod_dod/id_rm');
    check(!!live && live.barcodes.length === 2, 'barcode ទាំង ២ នៅដដែលក្នុងប្រវត្តិ', live && live.barcodes.length);
    // ⛔ ផ្លូវបរាជ័យយឺត ៖ បុគ្គលិកត្រូវដឹង · សោត្រូវដោះ · server ឆ្លើយថា «មិន commit» ➜ journal លុប · ដាច់ (មិនដឹងលទ្ធផល) ➜ journal នៅជាភស្តុតាង
    check(world.toasts.filter((t) => t.startsWith('⚠️ ដកកញ្ចប់ (AAA111) មិនបានជោគជ័យ!')).length === 1,
        '⛔ បុគ្គលិកត្រូវបានប្រាប់ម្តងថា ការដកមិនបានជោគជ័យ', world.toasts);
    check(!world.context.cleanupInFlight.has('id_rm') && world.context.liveTrashClaims.size === 0,
        '⛔ សោការដកត្រូវបានដោះ (ដកម្តងទៀតបាន)', [Array.from(world.context.cleanupInFlight), world.context.liveTrashClaims.size]);
    const kept = world.context.readCleanupJournal().length;
    check(kept === (mode === 'lateAbort' ? 0 : 1),
        mode === 'lateAbort' ? '⛔ server ឆ្លើយ «មិន commit» ➜ journal ត្រូវលុប' : '⛔ ដាច់ (មិនដឹងលទ្ធផល) ➜ journal ត្រូវនៅ', kept);
}

async function scenarioDelete(mode) {
    console.log('\n=== ២. deleteSingleItem — ' + (mode === 'normal' ? 'បណ្តាញធម្មតា' : 'commit យឺតក្រោយពិដាន') + ' ===');
    const seed = Object.assign({ history: { id_del: parcel('id_del', [bc('CCC333', 12, 3, false)]) } }, ledgerSeed());
    const world = buildWorld(seed, { historyMode: mode });
    const ran = world.context.deleteSingleItem('id_del');
    await world.wait(LATE_REAL_MS + SETTLE_REAL_MS);
    await ran.catch(() => {});
    world.dispose();
    const trash = world.trashItems();
    check(world.getPath('zoew_scan_history_cod_dod/id_del') === null, 'កញ្ចប់ចេញពីប្រវត្តិ');
    check(trash.length === 1 && trash[0].trashReason === 'delete' && trash[0].id === 'id_del',
        '⛔ ស្នូល ៖ ធុងសំរាមមានកញ្ចប់ជា «លុប» ១ ធាតុគត់', trash.map((t) => t.id + ':' + t.trashReason));
    check(world.daily().codDollar === 100 && world.daily().totalCount === 5, '⛔ «លុប» មិនប៉ះលុយ (ទាំង ២ ផ្លូវ)', world.daily());
    if (mode !== 'normal') {
        check(stallToastLies(world.toasts).length === 0, '⛔ toast ពេលព្យួរមិនអះអាងថាការលុបត្រូវបានដកវិញ', world.toasts);
        check(stallToastWaits(world.toasts).length === 1, '⛔ ២ ខាង ៖ មានសារ ⏳ ប្រាប់ថានឹងបញ្ចប់ដោយស្វ័យប្រវត្តិ', world.toasts);
    }
}

async function scenarioCleanupAbandon(mode) {
    console.log('\n=== ៣. claimAndCleanupItem(abandon) ៧ ថ្ងៃ — ' + (mode === 'normal' ? 'បណ្តាញធម្មតា' : 'commit យឺតក្រោយពិដាន') + ' ===');
    const seed = Object.assign({ history: { id_old: parcel('id_old', [bc('DDD444', 30, 0, false)]) } }, ledgerSeed());
    const world = buildWorld(seed, { historyMode: mode, now: T0 + 7 * DAY + 60000 });
    const ran = world.context.claimAndCleanupItem('id_old', 'abandon');
    await world.wait(LATE_REAL_MS + SETTLE_REAL_MS);
    await ran.catch(() => {});
    world.dispose();
    const trash = world.trashItems();
    check(world.getPath('zoew_scan_history_cod_dod/id_old') === null, 'កញ្ចប់ចេញពីប្រវត្តិ');
    check(trash.length === 1 && trash[0].trashReason === 'returned' && trash[0].barcodes[0].isDeducted === true,
        '⛔ ស្នូល ៖ ធុងសំរាមមាន «ត្រឡប់» ១ ធាតុ ជាមួយ isDeducted', trash.map((t) => t.trashReason));
    check(world.daily().codDollar === 70 && world.daily().totalCount === 4, '⛔ លុយ ៖ ដក $30 · ១ កញ្ចប់ ម្តងគត់', world.daily());
    check(!world.context.cleanupInFlight.has('id_old'), 'សោ cleanupInFlight ដោះក្រោយបញ្ចប់', Array.from(world.context.cleanupInFlight));
}

async function scenarioCleanupPickup(mode) {
    console.log('\n=== ៤. claimAndCleanupItem(close) ២ ម៉ោង — ' + (mode === 'normal' ? 'បណ្តាញធម្មតា' : 'commit យឺតក្រោយពិដាន') + ' ===');
    const seed = Object.assign({ history: { id_pk: parcel('id_pk', [bc('EEE555', 8, 0, true, T0)], { isClosed: true, closedAt: T0 }) } }, ledgerSeed());
    const world = buildWorld(seed, { historyMode: mode, now: T0 + 3 * HOUR });
    const ran = world.context.claimAndCleanupItem('id_pk', 'close');
    await world.wait(LATE_REAL_MS + SETTLE_REAL_MS);
    await ran.catch(() => {});
    world.dispose();
    const trash = world.trashItems();
    check(world.getPath('zoew_scan_history_cod_dod/id_pk') === null, 'កញ្ចប់ចេញពីប្រវត្តិ');
    check(trash.length === 1 && trash[0].trashReason === 'pickup', '⛔ ស្នូល ៖ ធុងសំរាមមាន «យករួច» ១ ធាតុ', trash.map((t) => t.trashReason));
    check(world.daily().codDollar === 100 && world.daily().totalCount === 5, '⛔ «យករួច» មិនប៉ះលុយ', world.daily());
}

async function scenarioToggle(mode, whole) {
    const fnName = whole ? 'toggleCloseStatus' : 'toggleIndividualBarcodeClose';
    console.log('\n=== ៥' + (whole ? 'ខ' : 'ក') + '. ' + fnName + ' — ' + (mode === 'normal' ? 'បណ្តាញធម្មតា' : 'commit យឺតក្រោយពិដាន') + ' ===');
    const seed = Object.assign({ history: { id_tg: parcel('id_tg', [bc('FFF666', 5, 0, false)]) } }, ledgerSeed());
    const world = buildWorld(seed, { historyMode: mode });
    const ran = whole ? world.context.toggleCloseStatus('id_tg') : world.context.toggleIndividualBarcodeClose('id_tg', 'FFF666');
    await world.wait(LATE_REAL_MS + SETTLE_REAL_MS);
    await ran.catch(() => {});
    world.dispose();
    const live = world.getPath('zoew_scan_history_cod_dod/id_tg');
    const day = world.pickupDay();
    check(!!live && live.isClosed === true && live.barcodes[0].isClosed === true, 'barcode បិទលើ server (commit)', live);
    check(day.packagesPickedUp === 1, '⛔ ស្ថិតិយក ៖ កញ្ចប់យក = 1 (មិនត្រូវត្រឡប់ជា 0 ក្រោយ commit យឺត)', day);
    check(!!day.pickedUpPhones && day.pickedUpPhones['012345678'] === 1, '⛔ ស្ថិតិយក ៖ អតិថិជនយក = 1', day);
    const sum = Object.values(day.pickedUpPhones || {}).reduce((s, n) => s + n, 0);
    check(sum === (day.packagesPickedUp || 0), 'អថេរ sum(pickedUpPhones) === packagesPickedUp', { sum, packages: day.packagesPickedUp });
    if (mode !== 'normal') {
        check(stallToastLies(world.toasts).length === 0, '⛔ toast ពេលព្យួរមិនអះអាងថាស្ថានភាពត្រូវត្រឡប់ដើមវិញ', world.toasts);
        check(world.toasts.filter(t => t === (whole ? '⏳ បណ្តាញឆ្លើយមិនចេញ — ស្ថានភាពបញ្ជីនឹងធ្វើបច្ចុប្បន្នភាពពេលបណ្តាញត្រឡប់មកវិញ។' : '⏳ បណ្តាញឆ្លើយមិនចេញ — ស្ថានភាព (FFF666) នឹងធ្វើបច្ចុប្បន្នភាពពេលបណ្តាញត្រឡប់មកវិញ។')).length === 1,
            '⛔ ២ ខាង ៖ សារបណ្តាញដើមតែម្តង', world.toasts);
        const pending = world.context.readPickupJournal();
        check(world.toasts.filter(t => t.startsWith('✅ បណ្តាញត្រឡប់មកវិញ — បានបិទ')).length === 1 && world.toasts.length === 2 && pending.length === 0,
            '⛔ commit មកដល់យឺត ➜ «យករួច» ចប់ពេញ ៖ ✅ ម្តង គ្មានសាររង់ចាំ គ្មាន journal សល់', { toasts: world.toasts, pending });
    }
}

// ── ០ខ. កិច្ចសន្យារបស់ `armLateCommit` ខ្លួនវា ─────────────────────────
// ⛔ `committed: false` (updater ត្រឡប់ undefined ➜ transaction បោះបង់) **មិនមែន
// ជាជោគជ័យទេ** ។ ការបញ្ជូនវាទៅ `onCommitted` នឹងធ្វើឲ្យផ្លូវក្រោយ commit រត់
// លើការងារដែល server **មិនបានទទួល** ➜ ធុងសំរាមស្ទួន ឬលុយដកខុស។
async function scenarioArmContract() {
    console.log('\n=== ០ខ. កិច្ចសន្យា armLateCommit ៖ committed:false ➜ onFailed ===');
    const world = buildWorld({ history: {} }, {});
    const ctx = world.context;
    if (typeof ctx.armLateCommit !== 'function') {
        check(false, 'រក armLateCommit ឃើញក្នុងកូដ ship', 'អវត្តមាន ➜ ការការពារ late commit មិនមានទេ');
        world.dispose();
        return;
    }
    const log = [];
    ctx.armLateCommit(Promise.resolve({ committed: true, snapshot: { val: () => null } }),
        () => log.push('ok:committed'), () => log.push('failed:committed'), 'test');
    ctx.armLateCommit(Promise.resolve({ committed: false, snapshot: { val: () => null } }),
        () => log.push('ok:aborted'), () => log.push('failed:aborted'), 'test');
    ctx.armLateCommit(Promise.reject(new Error('disconnect')),
        () => log.push('ok:rejected'), () => log.push('failed:rejected'), 'test');
    await world.wait(60);
    world.dispose();
    check(log.indexOf('ok:committed') !== -1, 'commit ពិត ➜ ផ្លូវជោគជ័យរត់', log);
    check(log.indexOf('ok:aborted') === -1 && log.indexOf('failed:aborted') !== -1,
        '⛔ committed:false ➜ **ផ្លូវបរាជ័យ** មិនមែនផ្លូវជោគជ័យ', log);
    check(log.indexOf('ok:rejected') === -1 && log.indexOf('failed:rejected') !== -1,
        '⛔ promise បដិសេធ ➜ ផ្លូវបរាជ័យ', log);
}

(async () => {
    await scenarioArmContract();
    await scenarioRemove('normal');
    await scenarioRemove('late');
    await scenarioRemoveLateAbort('lateAbort');
    await scenarioRemoveLateAbort('lateReject');
    await scenarioDelete('normal');
    await scenarioDelete('late');
    await scenarioCleanupAbandon('normal');
    await scenarioCleanupAbandon('late');
    await scenarioCleanupPickup('normal');
    await scenarioCleanupPickup('late');
    await scenarioToggle('normal', false);
    await scenarioToggle('late', false);
    await scenarioToggle('normal', true);
    await scenarioToggle('late', true);

    console.log('\n' + (fail ? '❌ ធ្លាក់ ' + fail : '✅ គ្មានបញ្ហា') + ' — ok ' + pass);
    process.exit(fail ? 1 : 0);
})().catch((e) => {
    console.log('  FAIL   តេស្តគាំង ➜ ' + (e && e.stack ? e.stack : e));
    process.exit(1);
});
