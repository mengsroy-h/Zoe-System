// ⛔ ថ្នាក់កំហុស ៖ **ការសរសេរ ledger ដកលុយ តែភ្លេចដកចំនួនកញ្ចប់** (ឬបញ្ច្រាស)។
//
// 🔴 សំណួររបស់ម្ចាស់គម្រោង (2026-09-17) ៖ *«កញ្ចប់ចូលធុងសំរាមជាផុតកំណត់មែន
// ហើយ ចឹងមានន័យថាការដកដោយស្វ័យប្រវត្តិមិនដកចំនួនកញ្ចប់ ដកតែទឹកប្រាក់»*។
//
// លេខ «ស្កេនតាមថ្ងៃ» លើអេក្រង់ = `zoew_daily_revenue_cod_dod/<ថ្ងៃ>/totalCount`
// — វារស់នៅ **កំណត់ត្រាដដែល** នឹង `codDollar`/`dodDollar` ➜ ការដកលុយ និង
// ការដកចំនួន ជា **ការសរសេរតែមួយ**។ បើថ្ងៃណាមួយក្នុងចំណោមទាំង ៣ ធ្លាក់ចេញ
// លេខលើអេក្រង់ និងលុយ **ឈប់ស៊ីគ្នាជាអចិន្ត្រៃយ៍**។
//
// ⛔ អ្នកយាមដែលមានស្រាប់មើលមិនឃើញថ្នាក់នេះ ៖ `db-stall-guard-test` រត់
// `claimAndCleanupItem('abandon')` ពិត តែវា **stub `addRevenueToDailyAndMonthly
// Record` ចោល** ➜ វាវាស់ត្រឹម «ការហៅកើតឡើង» មិនមែន «អ្វីដែលចុះលើ server»។
// នេះជាច្បាប់ «⛔ ការ stub ស្នាមភ្ជាប់ដែលអ្នកកំពុងវាស់ = ការវាស់អ្វីផ្សេង»។
//
// ⛔ ដូច្នេះឯកសារនេះរត់ **ខ្សែសង្វាក់ ledger ពិតទាំងមូល** ៖
// `claimAndCleanupItem` ➜ `addRevenueToDailyAndMonthlyRecord` ➜
// `applyLedgerBucketDelta` ➜ `commitDailyRevenueDelta` ➜ `ledgerDeltaWithClamp`
// ➜ transaction ➜ រួចអាន **តម្លៃដែលចុះលើ server ពិត**។
'use strict';

process.exitCode = 1;

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { localAuthRuntime } = require('./local-auth-runtime.cjs');
const { moduleRuntime, memoryStorage } = require('./react-view');

const ROOT = process.env.LEDGERCOUNT_APP_DIR ? path.resolve(process.env.LEDGERCOUNT_APP_DIR) : path.resolve(__dirname, '../..');
const FILE = path.join(ROOT, 'ZoeW/app.js');

let pass = 0, fail = 0;
function ok(label, cond, detail) {
    if (cond) { pass++; console.log('  ✅ ' + label); return; }
    fail++;
    console.log('  ❌ ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : ''));
}

if (!fs.existsSync(FILE)) {
    console.log('  ❌ រកមិនឃើញ ' + FILE);
    console.log('\n❌ ធ្លាក់ 1 / ok 0');
    process.exitCode = 1;
    return;
}
const SRC = fs.readFileSync(FILE, 'utf8');

function sliceFrom(src, name) {
    let start = src.indexOf('function ' + name + '(');
    if (start === -1) return '';
    if (src.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
    let depth = 0, i = src.indexOf('{', start), started = false;
    for (; i < src.length; i++) {
        if (src[i] === '{') { depth++; started = true; }
        else if (src[i] === '}') { depth--; if (started && depth === 0) { i++; break; } }
    }
    return src.slice(start, i);
}
function sliceConst(src, name) {
    const m = new RegExp('^\\s*const ' + name + '\\s*=\\s*[^;]+;', 'm').exec(src);
    return m ? m[0].trim() : '';
}

const FNS = ['appZoneParts', 'getZoneDateKey', 'getFormattedDate', 'elapsedSince', 'withTimeout', 'dbOp', 'dbOpStalled',
    'getZtoTrashMode', 'ztoTrashModeOf', 'getShopZtoTrashMode', 'getManualZtoTrashMode', 'lastSeenShopZtoTrashMode', 'effectiveZtoTrashMode', 'shopZtoTrashMode', 'getLookupApiConfig', 'shopOwnsSetting', 'sameShop', 'lookupApiIsZto', 'lookupApiIsPalm', 'stampTrashPolicy', 'barcodeZtoSigned',
    'barcodeEntriesOf', 'normalizeBarcodesOf', 'applyBarcodeCloseState', 'latestBarcodeCloseStamp', 'settleRemovedRow', 'settleRowCloseState', 'barcodeCloseIsRipe', 'barcodeAbandonIsRipe', 'barcodeAbandonBasis', 'itemAbandonRipeAt',
    'itemHasRestoreMarkers', 'stripHistoryOnlyMarkers', 'trashClaimPolicy', 'newTrashClaimToken', 'trashClaimAge', 'trashClaimHeldByOther', 'ownLeftoverTrashClaim', 'trashClaimOwned', 'stripTrashClaim', 'itemHasLiveTrashClaim', 'trashClaimRecords', 'writeTrashClaimRecords', 'noteTrashClaim', 'dropTrashClaim', 'handTrashClaimToJournal', 'trashClaimOnlyOurs', 'trashMoveWitness', 'forgetTrashClaim', 'pendingTrashClaims', 'trashClaimOwner', 'trashClaimOwnerIsCurrent', 'claimTrashBarcodes', 'releaseTrashClaims', 'beginTrashClaim', 'releaseLeftoverTrashClaims', 'parseTimestampFromId',
    'generateUniqueId', 'retryAsync', 'cloneRestoreItem', 'shopScope', 'liveShopScope', 'prepareCleanupClaim', 'cleanupLockManager', 'beginCleanupOperation', 'releaseCleanupOperation', 'markCleanupJournalLive', 'releaseCleanupJournalLive',  'isActiveRestoreClaim',
    'recalcItemMoneyFromBarcodes', 'armLateCommit', 'notifyIfSlow', 'settleLockWithin',
    'ledgerNumber', 'ledgerZeroDelta', 'ledgerRejectionVerdict', 'ledgerMarkUnknown', 'ledgerServerVerdict', 'alignMonthlyLedgerToDaily', 'correctRevenueLedgerToActual',
    'ledgerDeltaWithClamp', 'ledgerAppliedDelta', 'revertLedgerRecordInMemory', 'ledgerMemoryCompensationClaimed',
    'applyLedgerBucketDelta', 'runLedgerTransaction', 'ledgerDedOf', 'ledgerDedValue', 'ledgerCarryDed', 'captureLedgerSession', 'commitDailyRevenueDelta', 'commitMonthlyRevenueDelta',
    'ledgerOpRingOf', 'ledgerOpRing', 'ledgerOpWitness', 'ledgerTagged', 'ledgerDeltaIntent', 'ledgerDeltaCompanion', 'ledgerCompanionState', 
    'addRevenueToDailyAndMonthlyRecord', 'revertRevenueLedgerDelta', 'cleanupClockIsTrustworthy',
    'cleanupTrashCodes', 'markCleanupTrashDeducted', 'cleanupHistoryForRecovery', 'settleCleanupDeduction', 'ledgerEventToken', 'ledgerRecordTokens', 'ledgerTokenSeen', 'ledgerPriorSeen', 'ledgerReceiptsStand', 'ledgerTotalsOf', 'ledgerLatestMonths', 'ledgerMonthTrimmed', 'ledgerMirrorStep', 'ledgerEventDecision', 'commitLedgerEventStep', 'cleanupScanDateOf', 'cleanupEventAt', 'cleanupEventAmounts', 'cleanupLedgerUnanchored', 'anchorCleanupLedger', 'cleanupLedgerPrior', 'readRestoreServerNode', 'txRestUrl', 'txReadServerValue', 'deductCleanupLedgerKeyed', 'deductCleanupRevenue', 'cleanupJournalClaimMatches', 'cleanupPartialTrashId', 'patchCleanupJournalEntry', 'noteCleanupLedgerTry', 'cleanupLedgerResult', 'cleanupMoveLanding', 'cleanupTrashStanding', 'cleanupWhereabouts', 'cleanupNowhereHeld', 'rekeyCleanupEntry', 'cleanupRestoreMovedOn', 'cleanupClaimJournaled', 'claimCleanupTrashSlot', 'ensureBarcodeArrayForItem', 'collectedSettleHolds', 'collectedSettleHeld', 'claimAndCleanupItem'];
// ⛔ journal នៃការសម្អាត (2.37.2) ៖ លើ tree មុនកែវាអវត្តមាន ➜ stub ដើម្បីឲ្យ
//    ការអះអាងឥរិយាបថនៅតែរត់ (មេរៀន 2.19.3 ៖ កុំបញ្ឈប់ checker)។
const OPTIONAL_FNS = {
    cleanupPartialTrashId: 'function cleanupPartialTrashId() { return generateUniqueId(); }',
    trashSlotSharesClaim: 'function trashSlotSharesClaim() { return true; }',
    safeStoreGet: 'function safeStoreGet(store, key) { try { return store ? store.getItem(key) : null; } catch (e) { return null; } }',
    safeStoreSet: 'function safeStoreSet(store, key, value) { try { return store ? (store.setItem(key, String(value)), true) : false; } catch (e) { return false; } }',
    safeStoreRemove: 'function safeStoreRemove(store, key) { try { return store ? (store.removeItem(key), true) : false; } catch (e) { return false; } }',
    cleanupJournalScope: "function cleanupJournalScope() { return ''; }",
    cleanupJournalScopeMismatch: 'function cleanupJournalScopeMismatch() { return false; }',
    readCleanupJournal: 'function readCleanupJournal() { return []; }',
    writeCleanupJournal: 'function writeCleanupJournal() {}',
    noteCleanupJournalEntry: 'function noteCleanupJournalEntry() {}',
    markCleanupJournalStage: 'function markCleanupJournalStage() {}',
    clearCleanupJournalEntry: 'function clearCleanupJournalEntry() {}'
};
const CONSTS = ['COLLECTED_SETTLE_HOLD_MS', 'CLEANUP_LIVE_LOCK_PREFIX', 'cleanupJournalLive', 'cleanupResumeBarrier', 'APP_TIME_ZONE', 'APP_TIME_ZONE_OFFSET_MINUTES', 'DB_OP_TIMEOUT_MS', 'TWO_HOURS_MS', 'LEDGER_OP_RING_MAX',
    'ABANDON_AGE_MS', 'TRASH_WRITE_SLOW_NOTICE_MS', 'LOCK_STALL_RELEASE_MS',
    'CLEANUP_JOURNAL_KEY', 'CLEANUP_JOURNAL_MAX', 'CLEANUP_STAGE_MOVED', 'CLEANUP_STAGE_LEDGER', 'CLEANUP_STAGE_FLIP', 'CLEANUP_STAGE_SLOT', 'CLEANUP_NOWHERE_HOLD_MS', 'CLEANUP_NOWHERE_BREAK_MS', 'CLEANUP_LEDGER_KEYED', 'CLEANUP_LEDGER_RETRY_MAX', 'CLEANUP_NO_PRIOR'];

const NOW = Date.UTC(2026, 8, 17, 6, 0, 0);
const DAY = '2026-09-10';
const MONTH = '2026-09';

// ⛔ ស្ថានភាពចាប់ផ្តើមត្រូវឆ្លុះបញ្ចាំងករណីពិត ៖ ថ្ងៃដែលមានកញ្ចប់ច្រើន
//    រួចកញ្ចប់មួយ (ឬច្រើន) ចូល «ត្រឡប់»។
async function runCleanup(reason, barcodes, opts) {
    opts = opts || {};
    const startCod = 236.24, startCount = 54;
    const store = { ['zoew_daily_revenue_cod_dod/' + DAY]: { codDollar: startCod, dodDollar: 3, totalCount: startCount } };
    const monthStore = { [MONTH]: { codDollar: startCod, dodDollar: 3, totalCount: startCount } };
    store['zoew_daily_revenue_cod_dod/' + DAY].op = 'op_server_daily_prior';
    monthStore[MONTH].op = 'op_server_monthly_prior';
    const timers = [];
    const fb = {
        ref: (_d, p) => ({ path: p || 'zoew_monthly_revenue_cod_dod' }),
        runTransaction: (ref, fn) => {
            const p = ref.path;
            const isMonthly = p === 'zoew_monthly_revenue_cod_dod';
            const cur = isMonthly ? JSON.parse(JSON.stringify(monthStore)) : (store[p] ? JSON.parse(JSON.stringify(store[p])) : null);
            const out = fn(cur);
            if (out === undefined) return Promise.resolve({ committed: false, snapshot: { val: () => cur } });
            if (isMonthly) { Object.keys(monthStore).forEach((k) => delete monthStore[k]); Object.assign(monthStore, out); }
            else store[p] = out;
            return Promise.resolve({ committed: true, snapshot: { val: () => out } });
        },
        update: () => Promise.resolve(),
        get: (ref) => {
            const prefix = 'zoew_monthly_revenue_cod_dod/';
            const value = ref.path.startsWith(prefix) ? monthStore[ref.path.slice(prefix.length)] : store[ref.path];
            const snapshot = value == null ? null : JSON.parse(JSON.stringify(value));
            return Promise.resolve({ exists: () => snapshot !== null, val: () => snapshot });
        }
    };
    const box = { ztoState: { ztoTrashMode: { state: 'off', palmAt: 0, cookieAt: 0, failedAt: 0 }, ztoTrashModeWrote: { palmAt: 0, cookieAt: 0 } }, ZTO_TRASH_MODE_ACTIVE_MS: 7 * 24 * 60 * 60 * 1000, 
        console: { ...console, log: () => {}, warn: () => {} },
        Date: class extends Date { static now() { return NOW; } }, JSON, Math, Object, Set, Map, Array, String, Number, Boolean,
        parseFloat, parseInt, isNaN, isFinite, Promise, RegExp, Intl, Error,
        setTimeout: (fn, ms) => { const id = setTimeout(fn, Math.min(ms || 0, 25)); timers.push(id); return id; },
        clearTimeout: (id) => clearTimeout(id),
        window: {}, ZoeErrors: null,
        db: {}, fb,
        dbRefDeleted: { path: 'zoew_recently_deleted_cod_dod' },
        dbRefHistory: { path: 'zoew_scan_history_cod_dod' },
        dbRefDailyRevenue: { path: 'zoew_daily_revenue_cod_dod' },
        dbRefMonthlyRevenue: { path: 'zoew_monthly_revenue_cod_dod' },
        // នាឡិកាទុកចិត្តបែបសាកល្បង សម្រាប់ ledger/network; រក្សាម៉ោង fixture ដើម។
        sessionExpiryCheck: 'live', serverTimeOffsetMs: 0, serverClockTrusted: true,
        getServerNow: () => NOW,
        showToast: () => {},
        refreshCurrentHistoryView: () => {},
        releaseBarcodesInRegistry: () => Promise.resolve(),
        scanHistory: [], deletedItems: [],
        dailyRevenueData: { [DAY]: { codDollar: startCod, dodDollar: 3, totalCount: startCount } },
        monthlyRevenueData: { [MONTH]: { codDollar: startCod, dodDollar: 3, totalCount: startCount } }
    };
    box.authGeneration = 0;
    const ctx = vm.createContext(box);
    const declaredConfig = { databaseURL: 'https://fixture-ledger-count-integrity-test.invalid' };
    const authRuntime = localAuthRuntime(ROOT, SRC);
    ctx.__storage = memoryStorage({ zoew_firebase_config: JSON.stringify(declaredConfig) });
    ctx.appLocalStore = ctx.__storage;
    authRuntime.prepare(ctx, declaredConfig);
    const parts = CONSTS.map((c) => sliceConst(SRC, c)).filter(Boolean);
    parts.push('let serverClockTrusted = true, isDatabaseConnected = true;');
    parts.push('const cleanupInFlight = new Set(); const liveTrashClaims = new Set(); const trashClaimPage = Math.random().toString(36).slice(2); const cleanupOperationOwners = new Map();', 'const activeRestoreClaims = new Map();');
    Object.keys(OPTIONAL_FNS).forEach((fn) => {
        const body = sliceFrom(SRC, fn);
        parts.push(body || OPTIONAL_FNS[fn]);
    });
    const missing = [];
    FNS.forEach((fn) => {
        const body = sliceFrom(SRC, fn);
        if (!body) { missing.push(fn); return; }
        parts.push(body);
    });
    const protocol = moduleRuntime(ROOT, SRC, [{ path: 'src/core/session-verification.ts', expose: ['sessionVerificationRequired'] }, { path: 'src/core/clock.ts', expose: ['captureClockOperation', 'serverClockIsTrustworthy', 'cleanupClockIsTrustworthy', 'getServerClockBounds'] }, 'src/domain/barcode-key.ts', { path: 'src/domain/origin-hold.ts', expose: ['originText', 'originCountry', 'originHoldMs', 'itemStoredOrigin'] }, { path: 'src/features/origin-probe.ts', expose: ['barcodeOrigin', 'barcodeHoldMs', 'originProbeAvailable', 'originProbeHolds'] }, 'src/services/row-operation-lock.ts', 'src/domain/trash-generation.ts', 'src/services/trash-generation.ts', 'src/core/storage-keys.ts', 'src/core/shop-scope.ts', { path: 'src/domain/pickup-reset-proof.ts', expose: ['assertPickupResetApplied', 'preservePickupResetApplied'] }, 'src/domain/pickup.ts', 'src/domain/cleanup.ts', { path: 'src/services/connection-flow.ts', expose: ['captureConnectionOperation'] }, { path: 'src/domain/restore-claim.ts', expose: ['clearRestoreFinalization'] }, { path: 'src/features/restore.ts', expose: ['resumeBlockedRestoreCancellations'] }]);
    ctx.auth = { currentUser: { uid: 'fixture-user' } };
    ctx.dataState = { pickupPendingVersion: 0 };
    ctx.pickupPendingVersion = 0;
    ctx.navigator = { onLine: true };
    vm.runInContext(authRuntime.code + '\n' + authRuntime.withoutBindings(protocol.code + '\n' + protocol.withoutBindings(parts.join('\n\n'))), ctx);
    authRuntime.seed(ctx, declaredConfig);

    const prior = await vm.runInContext('cleanupLedgerPrior(' + JSON.stringify(DAY) + ')', ctx);
    const item = {
        id: 'id_probe', phone: '0760007142', scanDate: DAY,
        isClosed: barcodes.every((b) => b.isClosed),
        createdAt: NOW - (opts.ageDays || 9) * 24 * 3600 * 1000,
        barcodes: barcodes.map((b) => Object.assign({ isDeducted: false, isFromDeletion: false }, b))
    };
    store['zoew_scan_history_cod_dod/id_probe'] = JSON.parse(JSON.stringify(item));
    box.scanHistory.push(JSON.parse(JSON.stringify(item)));

    vm.runInContext("claimAndCleanupItem('id_probe', '" + reason + "');", ctx);
    return new Promise((resolve) => {
        setTimeout(() => {
            timers.forEach(clearTimeout);
            resolve({
                missing: missing, prior,
                start: { cod: startCod, count: startCount },
                server: store['zoew_daily_revenue_cod_dod/' + DAY],
                memory: box.dailyRevenueData[DAY],
                monthly: monthStore[MONTH],
                trash: box.deletedItems.map((t) => ({ reason: t.trashReason, cod: t.cod, n: (t.barcodes || []).length }))
            });
        }, 800);
    });
}

const r2 = (n) => Math.round(n * 100) / 100;

(async () => {
    console.log('=== ledger-count-integrity — ការដកលុយត្រូវដកចំនួនកញ្ចប់ជាមួយ ===');

    // ── ១. «ត្រឡប់» ៨ ថ្ងៃ ៖ កញ្ចប់តែមួយ ────────────────────────────
    const one = await runCleanup('abandon', [{ code: 'BC1', cod: 2.71, dod: 0, isClosed: false }]);
    one.missing.forEach((n) => ok('ត្រូវមាន `' + n + '()` ក្នុងកូដ ship', false, 'អវត្តមាន'));
    ok('លក្ខខណ្ឌចាំបាច់ ៖ កញ្ចប់ចូលធុងសំរាមជា «ត្រឡប់»',
        one.trash.length === 1 && one.trash[0].reason === 'returned', one.trash);
    ok('prior អាន token ពី server ទាំងថ្ងៃនិងខែ ទោះសតិគ្មាន token',
        one.prior.d.includes('op_server_daily_prior') && one.prior.m.includes('op_server_monthly_prior'), one.prior);
    ok('⛔ លុយចុះលើ server ត្រឹមត្រូវ',
        !!one.server && r2(one.server.codDollar) === r2(one.start.cod - 2.71), one.server);
    ok('⛔⛔ **ចំនួនកញ្ចប់ក៏ចុះដែរ** (លេខ «ស្កេនតាមថ្ងៃ»)',
        !!one.server && one.server.totalCount === one.start.count - 1, one.server);
    ok('⛔ សតិ និង server និយាយដូចគ្នា',
        !!one.memory && one.memory.totalCount === one.server.totalCount
        && r2(one.memory.codDollar) === r2(one.server.codDollar), { memory: one.memory, server: one.server });
    ok('⛔ ledger ខែចុះស្របគ្នា',
        !!one.monthly && one.monthly.totalCount === one.start.count - 1
        && r2(one.monthly.codDollar) === r2(one.start.cod - 2.71), one.monthly);

    // ── ២. «ត្រឡប់» លើកញ្ចប់ច្រើន ៖ ចំនួនត្រូវចុះតាមចំនួន barcode ពិត ──
    const many = await runCleanup('abandon', [
        { code: 'BC1', cod: 2.71, dod: 0, isClosed: false },
        { code: 'BC2', cod: 6.43, dod: 1, isClosed: false },
        { code: 'BC3', cod: 1.93, dod: 0, isClosed: false }
    ]);
    ok('⛔ កញ្ចប់ ៣ ចូល «ត្រឡប់» ➜ ចំនួនចុះ ៣ (មិនមែន ១)',
        !!many.server && many.server.totalCount === many.start.count - 3, many.server);
    ok('⛔ ហើយលុយចុះតាមផលបូកពិត',
        !!many.server && r2(many.server.codDollar) === r2(many.start.cod - (2.71 + 6.43 + 1.93)), many.server);

    // ── ៣. ⛔ ទិសផ្ទុយ ៖ «យករួច» (២ ម៉ោង) **មិនត្រូវប៉ះ** ledger ─────
    // (ជួរ ៧ នៃតារាងសេណារីយ៉ូ ៖ លុយមិនប៉ះ ➜ ចំនួនក៏មិនប៉ះដែរ)
    const closed = await runCleanup('close', [
        { code: 'BC9', cod: 9.99, dod: 0, isClosed: true, closedAt: NOW - 3 * 3600 * 1000 }
    ], { ageDays: 1 });
    ok('លក្ខខណ្ឌចាំបាច់ ៖ កញ្ចប់បិទចូលធុងសំរាមជា «យករួច»',
        closed.trash.length === 1 && closed.trash[0].reason === 'pickup', closed.trash);
    ok('⛔ ទិសផ្ទុយ ៖ «យករួច» មិនប៉ះលុយ',
        !!closed.server && r2(closed.server.codDollar) === r2(closed.start.cod), closed.server);
    ok('⛔ ទិសផ្ទុយ ៖ «យករួច» ក៏មិនប៉ះចំនួនកញ្ចប់ដែរ',
        !!closed.server && closed.server.totalCount === closed.start.count, closed.server);

    // ── ៤. កញ្ចប់លាយ ៖ បិទ ១ + បើក ១ ➜ ដកតែកញ្ចប់ដែលចូល «ត្រឡប់» ────────
    const mixed = await runCleanup('abandon', [
        { code: 'BCa', cod: 4.00, dod: 0, isClosed: true, closedAt: NOW - 3 * 3600 * 1000 },
        { code: 'BCb', cod: 5.00, dod: 0, isClosed: false }
    ]);
    ok('⛔ កញ្ចប់លាយ ៖ ដកតែ barcode ដែលមិនទាន់យក (ចំនួន −1)',
        !!mixed.server && mixed.server.totalCount === mixed.start.count - 1, mixed.server);
    ok('⛔ ហើយលុយដកតែតម្លៃរបស់វា',
        !!mixed.server && r2(mixed.server.codDollar) === r2(mixed.start.cod - 5.00), mixed.server);

    console.log('');
    if (fail) { console.log('❌ ធ្លាក់ ' + fail + ' / ok ' + pass); process.exitCode = 1; }
    else if (!pass) { console.log('❌ គ្មានការអះអាងណារត់សោះ'); process.exitCode = 1; }
    else { console.log('✅ ជោគជ័យ ' + pass); process.exitCode = 0; }
})();
