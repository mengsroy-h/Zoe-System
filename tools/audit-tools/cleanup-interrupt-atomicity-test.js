// ⛔ ថ្នាក់កំហុស ៖ **ការរំខានពាក់កណ្តាលនៃការសម្អាតស្វ័យប្រវត្តិ ➜ កញ្ចប់បាត់
// ពីទាំង ២ កន្លែង** (មិននៅក្នុងប្រវត្តិ · មិននៅក្នុងធុងសំរាម)។
//
// 🔴 វាស់បានលើទិន្នន័យពិតរបស់ម្ចាស់គម្រោង (2026-09-17) ៖ របាយការណ៍
// `money-reality-check` រាយ **❌ 3/245 កូនសោ registry កំព្រា** ហើយថ្ងៃ
// 2026-09-10 បង្ហាញ «ស្កេនតាមថ្ងៃ 54» ធៀបនឹង «យករួច 51 · នៅសល់ 0» ➜ បាត់ ៣។
//
// មូលហេតុតាមរចនាសម្ព័ន្ធ ៖ `claimAndCleanupItem()` ធ្វើការសរសេរ **ដាច់ពីគ្នា
// ៣–៤** ៖ (១) transaction ដកចេញពីប្រវត្តិ ➜ (២) ledger ➜ (៣) សរសេរធុងសំរាម។
// RTDB **ចាក់ជួរការសរសេរក្នុងសតិរបស់ tab** ➜ transaction ទី ១ ចុះដល់ server
// រួច តែជួរដែលនៅសល់ **រលាយបាត់ជាមួយ tab** ពេល deploy · PTR · បិទ tab ·
// បណ្តាញដាច់ហើយមិនត្រឡប់មកវិញ ➜ ស្នាមជើងបេះបិទនឹងអ្វីដែលវាស់បាន ៖
// កញ្ចប់បាត់ · ledger មិនត្រូវកែ · កូនសោ registry មិនត្រូវដោះ។
//
// ⛔ គ្មានអ្នកយាមណាឃើញថ្នាក់នេះទេ ព្រោះ checker ទាំងអស់ឲ្យការសរសេរ
// **គ្រប់ជំហានចុះ** ➜ របៀបបរាជ័យ «ជំហានទី ១ ចុះ ជំហានទី ២ មិនចុះ» មិនដែល
// ត្រូវដាក់ចូល (ច្បាប់ «⛔ ស្ថានភាពដែលមិនដែលដាក់ចូល»)។
//
// ⛔ ការវាស់ត្រូវជា **រចនាសម្ព័ន្ធ** មិនមែនសេណារីយ៉ូជ្រើសដោយដៃ ៖ យើងសម្លាប់
// ការសរសេរនៅ **គ្រប់ចំណុច** (០ ➜ N) ហើយអះអាងក្រោយរាល់ការរត់ (ច្បាប់ «fuzz
// ត្រូវអះអាងក្រោយរាល់ប្រតិបត្តិការ»)។ អថេររក្សា ៖
//
//   **កញ្ចប់ត្រូវនៅមានលើ server យ៉ាងហោចណាស់ ១ កន្លែង — ឬត្រូវអាចស្តារវិញបាន។**
'use strict';

process.exitCode = 1;

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { localAuthRuntime } = require('./local-auth-runtime.cjs');
const { moduleRuntime } = require('./react-view');

const ROOT = process.env.CLEANUPATOMIC_APP_DIR ? path.resolve(process.env.CLEANUPATOMIC_APP_DIR) : path.resolve(__dirname, '../..');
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
const authRuntime = localAuthRuntime(ROOT, SRC);
const protocolRuntime = moduleRuntime(ROOT, SRC, [{ path: 'src/core/session-verification.ts', expose: ['sessionVerificationRequired'] }, { path: 'src/core/clock.ts', expose: ['captureClockOperation', 'serverClockIsTrustworthy', 'cleanupClockIsTrustworthy', 'getServerClockBounds'] }, 'src/domain/barcode-key.ts', { path: 'src/domain/origin-hold.ts', expose: ['originText', 'originCountry', 'originHoldMs', 'itemStoredOrigin'] }, { path: 'src/features/origin-probe.ts', expose: ['barcodeOrigin', 'barcodeHoldMs', 'originProbeAvailable', 'originProbeHolds'] }, 'src/services/row-operation-lock.ts', 'src/domain/trash-generation.ts', 'src/services/trash-generation.ts', 'src/core/storage-keys.ts', 'src/core/shop-scope.ts', { path: 'src/domain/pickup-reset-proof.ts', expose: ['assertPickupResetApplied', 'preservePickupResetApplied'] }, 'src/domain/pickup.ts', 'src/domain/cleanup.ts', { path: 'src/services/connection-flow.ts', expose: ['captureConnectionOperation'] }, { path: 'src/domain/restore-claim.ts', expose: ['clearRestoreFinalization'] }, { path: 'src/features/restore.ts', expose: ['resumeBlockedRestoreCancellations'] }]);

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
    'getZtoTrashMode', 'ztoTrashModeOf', 'getShopZtoTrashMode', 'getManualZtoTrashMode', 'lastSeenShopZtoTrashMode', 'effectiveZtoTrashMode', 'shopZtoTrashMode', 'getLookupApiConfig', 'shopOwnsSetting', 'lookupApiIsZto', 'lookupApiIsPalm', 'stampTrashPolicy', 'barcodeZtoSigned',
    'safeStoreGet', 'safeStoreSet', 'safeStoreRemove',
    'barcodeEntriesOf', 'normalizeBarcodesOf', 'applyBarcodeCloseState', 'latestBarcodeCloseStamp', 'settleRemovedRow', 'settleRowCloseState', 'barcodeCloseIsRipe', 'barcodeAbandonIsRipe', 'barcodeAbandonBasis', 'itemAbandonRipeAt',
    'itemHasRestoreMarkers', 'stripHistoryOnlyMarkers', 'trashClaimPolicy', 'newTrashClaimToken', 'trashClaimAge', 'trashClaimHeldByOther', 'ownLeftoverTrashClaim', 'trashClaimOwned', 'stripTrashClaim', 'itemHasLiveTrashClaim', 'trashClaimRecords', 'writeTrashClaimRecords', 'noteTrashClaim', 'dropTrashClaim', 'handTrashClaimToJournal', 'trashClaimOnlyOurs', 'trashMoveWitness', 'forgetTrashClaim', 'pendingTrashClaims', 'trashClaimOwner', 'trashClaimOwnerIsCurrent', 'claimTrashBarcodes', 'releaseTrashClaims', 'beginTrashClaim', 'releaseLeftoverTrashClaims', 'parseTimestampFromId',
    'generateUniqueId', 'retryAsync', 'cloneRestoreItem', 'prepareCleanupClaim', 'isActiveRestoreClaim',
    'recalcItemMoneyFromBarcodes', 'armLateCommit', 'notifyIfSlow', 'settleLockWithin',
    'ledgerNumber', 'ledgerZeroDelta', 'ledgerRejectionVerdict', 'ledgerMarkUnknown', 'ledgerServerVerdict', 'alignMonthlyLedgerToDaily', 'correctRevenueLedgerToActual',
    'ledgerDeltaWithClamp', 'ledgerAppliedDelta', 'revertLedgerRecordInMemory', 'ledgerMemoryCompensationClaimed',
    'applyLedgerBucketDelta', 'runLedgerTransaction', 'captureLedgerSession', 'commitDailyRevenueDelta', 'commitMonthlyRevenueDelta',
    'ledgerOpRingOf', 'ledgerOpRing', 'ledgerOpWitness', 'ledgerTagged', 'ledgerDeltaIntent', 'ledgerDeltaCompanion', 'ledgerCompanionState', 
    'ledgerEventToken', 'ledgerRecordTokens', 'ledgerTokenSeen', 'ledgerPriorSeen', 'ledgerReceiptsStand', 'ledgerDedOf', 'ledgerDedValue', 'ledgerCarryDed',
    'ledgerTotalsOf', 'ledgerLatestMonths', 'ledgerMonthTrimmed', 'ledgerMirrorStep', 'ledgerEventDecision', 'commitLedgerEventStep',
    'addRevenueToDailyAndMonthlyRecord', 'revertRevenueLedgerDelta', 'restoreClaimedItemToScanHistory',
    'cleanupTrashCodes', 'markCleanupTrashDeducted', 'cleanupHistoryForRecovery',
    'cleanupScanDateOf', 'cleanupEventAt', 'cleanupEventAmounts', 'cleanupLedgerUnanchored', 'anchorCleanupLedger', 'cleanupLedgerPrior', 'deductCleanupLedgerKeyed', 'deductCleanupRevenue',
    'settleCleanupDeduction', 'cleanupMoveLanding', 'cleanupTrashStanding', 'cleanupWhereabouts', 'cleanupNowhereHeld', 'rekeyCleanupEntry', 'cleanupRestoreMovedOn', 'cleanupClaimJournaled', 'claimCleanupTrashSlot', 'ensureBarcodeArrayForItem', 'collectedSettleHolds', 'collectedSettleHeld', 'claimAndCleanupItem'];
// ⛔ id ធុងសំរាមកំណត់សម្រាប់ការ claim ពាក់កណ្តាល ៖ tree មុនកែគ្មាន ➜ stub (ផ្លូវចាស់មិនហៅវា)
const OPTIONAL_CORE_FNS = { cleanupPartialTrashId: 'function cleanupPartialTrashId() { return generateUniqueId(); }', trashSlotSharesClaim: 'function trashSlotSharesClaim() { return true; }' };
// ⛔ ឈ្មោះទាំងនេះជា **អ្នកស្តារ** ៖ គ្មានពួកវា ➜ ការរំខានមិនអាចសង្គ្រោះបាន។
//    វាមិនត្រូវបញ្ឈប់ checker ទេ (ច្បាប់ «កុំបញ្ឈប់ពេលរកឈ្មោះមិនឃើញ — stub ជំនួស»)។
const RECOVERY_FNS = ['noteCleanupJournalEntry', 'markCleanupJournalStage', 'clearCleanupJournalEntry',
    'readCleanupJournal', 'writeCleanupJournal', 'shopScope', 'liveShopScope', 'shopScopePending', 'cleanupJournalScope', 'cleanupJournalScopeMismatch',
    'cleanupLockManager', 'beginCleanupOperation', 'releaseCleanupOperation', 'markCleanupJournalLive', 'releaseCleanupJournalLive', 'withCleanupEntryOwnership',
    'cleanupJournalClaimMatches', 'cleanupPartialTrashId', 'patchCleanupJournalEntry', 'noteCleanupLedgerTry', 'cleanupLedgerResult',
    'resumeCleanupJournalEntry', 'resumeInterruptedCleanups', 'resumeCleanups', 'dropCleanupCollected', 'finishCleanupCollected', 'cleanupStoredOutcome', 'trashReasonOf', 'trashReasonDeducted', 'restorePendingCode', 'pickupCopyMarks', 'cleanupCollectedKept', 'remarkCleanupCollectedKept', 'collectedDayOfStamp', 'collectedRetentionCutoffKey', 'cleanupDropsMirror',
    'restoreAwaitsCancellation', 'resumeBlockedRestoreCancellations', 'cancelBlockedRestore', 'restoreRowWithout', 'readRestoreServerNode', 'txRestUrl', 'txReadServerValue', 'restoreAddedCodesOf', 'storedRestoreClaims', 'saveRestoreClaim', 'trashRestoreBlockOf', 'trashZtoFinalBlock', 'barcodeZtoReturned', 'barcodeZtoMisplaced', 'barcodeZtoSentOut', 'trashItemLeftBranch', 'trashReturnedEvery', 'barcodeZtoLeftKind', 'barcodeReturnedEvidence', 'barcodeReturnBasis', 'barcodeVerdictSigned', 'pickupBarcodeKey', 'barcodeRegistryKey', 'loadZtoPickupStatusOnce', 'saveZtoPickupStatus', 'ztoSignedTimeMillis', 'ztoScanStampMillis', 'appZoneWallClockToMillis'];
const CONSTS = ['COLLECTED_SETTLE_HOLD_MS', 'RESTORE_INTENTS_KEY', 'RESTORE_CLAIM_FUTURE_MS', 'restoreCancellationInFlight', 'restoreRecoveryHolds', 'RESTORE_RECOVERY_REQUIRED_TEXT', 'ZTO_STATUS_STORE_KEY', 'ZTO_STATUS_TTL_MS', 'APP_TIME_ZONE', 'APP_TIME_ZONE_OFFSET_MINUTES', 'DB_OP_TIMEOUT_MS', 'TWO_HOURS_MS', 'DB_LISTENER_KEY_HISTORY', 'DB_LISTENER_KEY_DELETED', 'LEDGER_OP_RING_MAX',
    'ABANDON_AGE_MS', 'TRASH_WRITE_SLOW_NOTICE_MS', 'LOCK_STALL_RELEASE_MS',
    'CLEANUP_JOURNAL_KEY', 'CLEANUP_JOURNAL_MAX', 'CLEANUP_STAGE_MOVED', 'CLEANUP_STAGE_LEDGER', 'CLEANUP_STAGE_FLIP', 'CLEANUP_STAGE_SLOT',
    'CLEANUP_NOWHERE_HOLD_MS', 'CLEANUP_NOWHERE_BREAK_MS', 'CLEANUP_STAGE_COLLECTED', 'TRASH_REASON_META', 'CLEANUP_LEDGER_KEYED', 'CLEANUP_LEDGER_RETRY_MAX', 'CLEANUP_NO_PRIOR',
    'CLEANUP_LIVE_LOCK_PREFIX', 'CLEANUP_OWNERSHIP_WAIT_MS', 'cleanupJournalLive', 'cleanupResumeBarrier', 'DAILY_COLLECTED_KEEP_DAYS'];

const NOW = Date.UTC(2026, 8, 17, 6, 0, 0);
const DAY = '2026-09-10';
const MONTH = '2026-09';
const START_COD = 236.24, START_COUNT = 54;
const ITEM_ID = 'id_probe';

const missingCore = [];
const missingRecovery = [];

// ── sandbox មួយក្នុងមួយការរត់ ៖ server ជាវត្ថុដាច់ដោយឡែក ─────────────────
function makeRun(opts) {
    opts = opts || {};
    const dieAfter = typeof opts.dieAfter === 'number' ? opts.dieAfter : Infinity;
    const server = opts.server || {
        history: { [ITEM_ID]: null },
        trash: {},
        daily: { [DAY]: { codDollar: START_COD, dodDollar: 3, totalCount: START_COUNT } },
        monthly: { [MONTH]: { codDollar: START_COD, dodDollar: 3, totalCount: START_COUNT } }
    };
    const storage = opts.storage || {};
    if (!storage.zoew_firebase_config) storage.zoew_firebase_config = JSON.stringify({ databaseURL: 'https://cleanup-fixture.invalid' });
    const timers = [];
    const liveTimers = new Set();
    let writes = 0;
    let crashed = false;
    const toasts = [];

    const hung = () => new Promise(() => {});
    const bump = () => { writes++; return crashed || writes > dieAfter; };

    const fb = {
        ref: (_d, p) => ({ path: p || 'zoew_monthly_revenue_cod_dod' }),
        increment: (n) => ({ __inc: n }),
        runTransaction: (ref, fn) => {
            if (bump()) return hung();
            const p = ref.path;
            // ⛔ A652 ៖ record គ្មាន token ➜ App ចង token anchor `op_a…` មុនចាប់ `prior` (A647) ➜ `refuseAnchor` បដិសេធតែ
            //    transaction anchor នោះ ➜ `prior` ទទេ ➜ សេណារីយ៉ូ «សាលក្រមមិនច្បាស់» របស់ protocol បច្ចុប្បន្ន។
            if (opts.refuseAnchor) {
                const peekCur = p === 'zoew_monthly_revenue_cod_dod' ? server.monthly : p.indexOf('zoew_daily_revenue_cod_dod/') === 0 ? server.daily[p.split('/')[1]] : undefined;
                const peek = peekCur === undefined ? undefined : fn(JSON.parse(JSON.stringify(peekCur === undefined ? null : peekCur)));
                const anchorOp = (r) => !!r && typeof r === 'object' && typeof r.op === 'string' && r.op.indexOf('op_a') === 0;
                if (anchorOp(peek) || (peek && typeof peek === 'object' && Object.keys(peek).some((k) => anchorOp(peek[k])))) {
                    return Promise.reject(Object.assign(new Error('PERMISSION_DENIED: anchor refused'), { code: 'PERMISSION_DENIED' }));
                }
            }
            if (opts.stopBeforePath === p || (opts.stopBeforePathPrefix && p.startsWith(opts.stopBeforePathPrefix))) { crashed = true; return hung(); }
            const landed = opts.landAt === writes || opts.loseReplyAtPath === p;
            // ⛔ ការសរសេរធុងសំរាមរបស់ការសម្អាត = transaction create-if-absent លើ `trash/<id>` ➜ ទ្វារដដែលនឹង `update` ត្រូវឆ្លងកាត់ច្រក `trashGate`
            if (opts.trashGate && p.indexOf('zoew_recently_deleted_cod_dod/') === 0 && !opts.trashGate.open) {
                return new Promise((resolve) => { opts.trashGate.waiters.push(() => resolve(fb.runTransaction(ref, fn))); });
            }
            let cur, write;
            if (p === 'zoew_monthly_revenue_cod_dod') {
                cur = JSON.parse(JSON.stringify(server.monthly));
                write = (out) => { server.monthly = out; };
            } else if (p.indexOf('zoew_daily_revenue_cod_dod/') === 0) {
                const k = p.split('/')[1];
                cur = server.daily[k] ? JSON.parse(JSON.stringify(server.daily[k])) : null;
                write = (out) => { if (out === null) delete server.daily[k]; else server.daily[k] = out; };
            } else if (p.indexOf('zoew_scan_history_cod_dod/') === 0) {
                const k = p.split('/')[1];
                cur = server.history[k] ? JSON.parse(JSON.stringify(server.history[k])) : null;
                write = (out) => { if (out === null) delete server.history[k]; else server.history[k] = out; };
            } else if (p.indexOf('zoew_recently_deleted_cod_dod/') === 0) {
                const k = p.split('/')[1];
                cur = server.trash[k] ? JSON.parse(JSON.stringify(server.trash[k])) : null;
                write = (out) => { if (out === null) delete server.trash[k]; else server.trash[k] = out; };
            } else {
                cur = null;
                write = () => {};
            }
            const out = fn(cur);
            if (out === undefined) return Promise.resolve({ committed: false, snapshot: { val: () => cur } });
            if (opts.refuseMarkers && (p === 'zoew_monthly_revenue_cod_dod' || p.indexOf('zoew_daily_revenue_cod_dod/') === 0)) {
                const recs = p === 'zoew_monthly_revenue_cod_dod' ? Object.values(out || {}) : [out];
                if (recs.some((r) => r && typeof r === 'object' && (r.op !== undefined || r.ops !== undefined || r.ded !== undefined))) {
                    return Promise.reject(Object.assign(new Error('PERMISSION_DENIED: permission_denied'), { code: 'PERMISSION_DENIED' }));
                }
            }
            write(out === null ? null : JSON.parse(JSON.stringify(out)));
            if (landed) { crashed = true; return hung(); }
            return Promise.resolve({ committed: true, snapshot: { val: () => out } });
        },
        update: (ref, obj) => {
            if (bump()) return hung();
            const base = (ref && ref.path) || '';
            if (opts.trashGate && base === 'zoew_recently_deleted_cod_dod' && !opts.trashGate.open) {
                return new Promise((resolve) => { opts.trashGate.waiters.push(() => resolve(fb.update(ref, obj))); });
            }
            Object.keys(obj || {}).forEach((k) => {
                const full = base ? base + '/' + k : k;
                const seg = full.split('/');
                const value = obj[k];
                if (seg[0] === 'zoew_recently_deleted_cod_dod') {
                    if (value === null) delete server.trash[seg[1]];
                    else server.trash[seg[1]] = JSON.parse(JSON.stringify(value));
                } else if (seg[0] === 'zoew_scan_history_cod_dod') {
                    if (value === null) delete server.history[seg[1]];
                    else server.history[seg[1]] = JSON.parse(JSON.stringify(value));
                }
            });
            return Promise.resolve();
        },
        set: (ref, value) => {
            if (bump()) return hung();
            const seg = ((ref && ref.path) || '').split('/');
            if (seg[0] === 'zoew_recently_deleted_cod_dod' && seg[1]) {
                if (value === null) delete server.trash[seg[1]]; else server.trash[seg[1]] = JSON.parse(JSON.stringify(value));
            } else if (seg[0] === 'zoew_scan_history_cod_dod' && seg[1]) {
                if (value === null) delete server.history[seg[1]]; else server.history[seg[1]] = JSON.parse(JSON.stringify(value));
            }
            return Promise.resolve();
        },
        get: (ref) => {
            if (bump()) return hung();
            const seg = ((ref && ref.path) || '').split('/');
            let v = null;
            if (seg[0] === 'zoew_recently_deleted_cod_dod') v = seg[1] ? (server.trash[seg[1]] || null) : server.trash;
            else if (seg[0] === 'zoew_scan_history_cod_dod') v = seg[1] ? (server.history[seg[1]] || null) : server.history;
            else if (seg[0] === 'zoew_daily_revenue_cod_dod') v = seg[1] ? (server.daily[seg[1]] || null) : server.daily;
            else if (seg[0] === 'zoew_monthly_revenue_cod_dod') v = seg[1] ? (server.monthly[seg[1]] || null) : server.monthly;
            const snapshot = v == null ? null : JSON.parse(JSON.stringify(v));
            return Promise.resolve({ exists: () => snapshot !== null, val: () => snapshot == null ? null : JSON.parse(JSON.stringify(snapshot)) });
        }
    };

    const store = {
        get length() { return Object.keys(storage).length; },
        key: (index) => Object.keys(storage)[index] ?? null,
        getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
        setItem: (k, v) => {
            if (opts.storageDown) throw Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' });
            storage[k] = String(v);
        },
        removeItem: (k) => { delete storage[k]; }
    };

    const box = { ztoState: { ztoTrashMode: { state: 'off', palmAt: 0, cookieAt: 0, failedAt: 0 }, ztoTrashModeWrote: { palmAt: 0, cookieAt: 0 } }, ZTO_TRASH_MODE_ACTIVE_MS: 7 * 24 * 60 * 60 * 1000, 
        console: { log: () => {}, error: () => {}, warn: () => {} },
        queueMicrotask, Date: class extends Date { static now() { return NOW; } }, JSON, Math, Object, Set, Map, Array, String, Number, Boolean,
        parseFloat, parseInt, isNaN, isFinite, Promise, RegExp, Intl, Error,
        setTimeout: (fn, ms) => {
            const id = setTimeout(() => { liveTimers.delete(id); fn(); }, Math.min(ms || 0, 30));
            liveTimers.add(id);
            timers.push(id);
            return id;
        },
        clearTimeout: (id) => { liveTimers.delete(id); clearTimeout(id); },
        window: {}, ZoeErrors: null,
        navigator: { onLine: true, ...(opts.locks ? { locks: opts.locks } : {}) },
        db: { app: { options: { databaseURL: JSON.parse(storage.zoew_firebase_config || '{}').databaseURL || 'https://cleanup-fixture.invalid' } } }, fb,
        auth: { currentUser: { uid: 'fixture-user' } }, isInitializingFirebase: false,
        dataState: { pickupPendingVersion: 0 }, dailyPickupData: {},
        appLocalStore: store, appSessionStore: store,
        dbRefDeleted: { path: 'zoew_recently_deleted_cod_dod' },
        dbRefHistory: { path: 'zoew_scan_history_cod_dod' },
        dbRefDailyRevenue: { path: 'zoew_daily_revenue_cod_dod' },
        dbRefMonthlyRevenue: { path: 'zoew_monthly_revenue_cod_dod' },
        // offset ទុកចិត្តបែបសាកល្បង សម្រាប់លទ្ធផល transaction មិនមែនការផ្ទៀងនាឡិកា។
        sessionExpiryCheck: 'live', serverTimeOffsetMs: 0,
        getServerNow: () => NOW,
        showToast: (m) => { toasts.push(String(m)); },
        refreshCurrentHistoryView: () => {},
        releaseBarcodesInRegistry: () => Promise.resolve(),
        dbListenerViewIsStale: () => false,
        isDatabaseConnected: true,
        scanHistory: [], deletedItems: [],
        dailyRevenueData: { [DAY]: { codDollar: START_COD, dodDollar: 3, totalCount: START_COUNT } },
        monthlyRevenueData: { [MONTH]: { codDollar: START_COD, dodDollar: 3, totalCount: START_COUNT } }
    };
    box.window.navigator = box.navigator;
    box.authGeneration = 0;
    const ctx = vm.createContext(box);
    const declaredConfig = box.db.app.options;
    authRuntime.prepare(ctx, declaredConfig);
    const parts = CONSTS.map((c) => sliceConst(SRC, c)).filter(Boolean);
    parts.push("let serverClockTrusted = true, cleanupResumeInFlight = false, restoreRecoveryHoldScope = '', ztoStatusLoaded = true; const ztoPickupStatus = new Map(), ztoReturnedEvidence = new Map();");
    parts.push('const cleanupInFlight = new Set(); const liveTrashClaims = new Set(); const trashClaimPage = Math.random().toString(36).slice(2); const cleanupOperationOwners = new Map();', 'const activeRestoreClaims = new Map();');
    FNS.forEach((fn) => {
        const body = sliceFrom(SRC, fn);
        if (!body) { if (missingCore.indexOf(fn) === -1) missingCore.push(fn); return; }
        parts.push(body);
    });
    RECOVERY_FNS.forEach((fn) => {
        const body = sliceFrom(SRC, fn);
        if (!body) { if (missingRecovery.indexOf(fn) === -1) missingRecovery.push(fn); return; }
        parts.push(body);
    });
    Object.keys(OPTIONAL_CORE_FNS).forEach((fn) => parts.push(sliceFrom(SRC, fn) || OPTIONAL_CORE_FNS[fn]));
    // ការអាន ownership លើ server (REST) មិនមាននៅទីនេះ ➜ ឥរិយាបថ «គ្មាន REST» (ដូច Supabase) · ownership វាស់ក្នុង tools/audit-tools/zoew/tests/cleanup-applied-foreign-op.test.ts
    parts.push('function abandonZtoSignedHolds() { return new Set(); }');
    vm.runInContext(require('./react-view').leafRuntime(SRC), ctx);
    vm.runInContext(authRuntime.code + '\n' + authRuntime.withoutBindings(protocolRuntime.code + '\n' + protocolRuntime.withoutBindings(parts.join('\n\n'))), ctx);
    if (authRuntime.names.has('acceptLocalAuthSession')) vm.runInContext("if (!acceptLocalAuthSession(auth, loginBackendScope(), auth.currentUser)) throw new Error('Cleanup fixture SDK actor was not accepted');", ctx);
    // ⛔ `dbOp` ពិតហៅ `probeDatabaseLiveness()` ពេលព្យួរ (ការវាស់ភាពរស់ ៖ `emu/app-network-e2e-test`) ➜ stub «មិនវាស់»
    vm.runInContext('var probeDatabaseLiveness = function () { return Promise.resolve(null); };', ctx);
    require('./app-sandbox.cjs').completeSandbox(ctx, ROOT);
    return { ctx, box, server, storage, toasts, timers, writeCount: () => writes, liveTimers: () => liveTimers.size };
}

function seedItem(run, barcodes, ageDays) {
    const item = {
        id: ITEM_ID, phone: '0760007142', scanDate: DAY,
        isClosed: barcodes.every((b) => b.isClosed),
        createdAt: NOW - (ageDays || 9) * 24 * 3600 * 1000,
        barcodes: barcodes.map((b) => Object.assign({ isDeducted: false, isFromDeletion: false }, b))
    };
    run.server.history[ITEM_ID] = JSON.parse(JSON.stringify(item));
    run.box.scanHistory.push(JSON.parse(JSON.stringify(item)));
    return item;
}

function settle(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
// ⛔ server ក្លែងឆ្លើយភ្លាម ហើយ timer ក្នុង sandbox ≤ 30ms ➜ ការងាររបស់ tab ចប់នៅពេលគ្មាន timer sandbox នៅរង់ចាំ
//    (microtask ទាំងអស់រត់អស់ក្រោយ macrotask មួយ) ➜ ឈប់រង់ចាំភ្លាម · `ceilingMs` = ពិដានដដែលនឹងការរង់ចាំថេរមុន (tab ស្លាប់ត្រឹមនោះ)
async function settleRun(run, ceilingMs) {
    const end = Date.now() + ceilingMs;
    let calm = 0;
    while (Date.now() < end) {
        await new Promise((resolve) => setImmediate(resolve));
        if (run.liveTimers()) { calm = 0; await settle(2); continue; }
        if (++calm >= 3) return;
    }
}

// ⛔ Web Locks ក្លែង ៖ ឈ្មោះ ➜ ត្រូវកាន់ · `ifAvailable` ➜ `null` ពេលកាន់រួច · tab ស្លាប់ ➜ browser ដោះ
//    សោរបស់វា (`kill(name)`) ➜ tab ដែលនៅរស់ទើបអាចបញ្ចប់ការងារដែលត្រូវរំខានបាន។
function makeLockManager() {
    const held = new Map();
    const queues = new Map();
    let requests = 0;
    const next = (name) => {
        held.delete(name);
        const q = queues.get(name);
        if (q && q.length) q.shift()();
    };
    const grant = (name, cb) => {
        const token = {};
        held.set(name, token);
        return Promise.resolve().then(() => cb({ name })).finally(() => { if (held.get(name) === token) next(name); });
    };
    return {
        held,
        requests: () => requests,
        kill: (name) => next(name),
        request(name, a, b) {
            requests++;
            const opts = typeof a === 'function' ? {} : (a || {});
            const cb = typeof a === 'function' ? a : b;
            if (held.has(name)) {
                if (opts.ifAvailable) return Promise.resolve().then(() => cb(null));
                return new Promise((resolve, reject) => {
                    if (!queues.has(name)) queues.set(name, []);
                    queues.get(name).push(() => grant(name, cb).then(resolve, reject));
                });
            }
            return grant(name, cb);
        }
    };
}

const BARCODES = [
    { code: 'BC1', cod: 2.71, dod: 0, isClosed: false },
    { code: 'BC2', cod: 6.43, dod: 0, isClosed: false },
    { code: 'BC3', cod: 1.93, dod: 0, isClosed: false }
];
const TOTAL_COD = 2.71 + 6.43 + 1.93;
// ⛔ record ledger រាងផលិតកម្ម ៖ អ្នកសរសេរ ledger ទាំងអស់ឆ្លង `runLedgerTransaction()` ➜ record មាន `op` + ring `ops`
function ringedServer() {
    return {
        history: { [ITEM_ID]: null },
        trash: {},
        daily: { [DAY]: { codDollar: START_COD, dodDollar: 3, totalCount: START_COUNT, op: 'op_seeddaily01', ops: { op_seeddaily01: 1 } } },
        monthly: { [MONTH]: { codDollar: START_COD, dodDollar: 3, totalCount: START_COUNT, op: 'op_seedmonth01', ops: { op_seedmonth01: 1 } } }
    };
}
const r2 = (n) => Math.round(n * 100) / 100;

function barcodeCount(server) {
    let n = 0;
    ['history', 'trash'].forEach((bucket) => {
        Object.keys(server[bucket]).forEach((k) => {
            const it = server[bucket][k];
            if (it && Array.isArray(it.barcodes)) n += it.barcodes.length;
        });
    });
    return n;
}

function packagePlaces(server) {
    const inHistory = !!server.history[ITEM_ID];
    const trashIds = Object.keys(server.trash);
    const inTrash = trashIds.length > 0;
    return { inHistory, inTrash, trashIds };
}

(async () => {
    // A competing lifecycle may acquire the trash slot after the preflight read.
    // Exercise the actual transaction boundary, not a fixed write-counter offset.
    {
        const gate = { open: false, waiters: [] };
        const run = makeRun({ trashGate: gate });
        const source = { id: 'slot_race', trashGeneration: 1, deletedAt: 100, createdAt: 50,
            scanDate: DAY, barcodes: [{ code: 'SLOT_A', cod: 1, dod: 0 }] };
        run.ctx.slotRaceSource = source;
        const pending = vm.runInContext('claimCleanupTrashSlot(slotRaceSource)', run.ctx).then(() => true, () => false);
        await settle(20);
        ok('slot race reaches real transaction after empty-slot preflight', gate.waiters.length === 1, gate.waiters.length);
        const foreign = { ...source, deletedAt: 200, barcodes: [{ code: 'SLOT_FOREIGN', cod: 9, dod: 0 }] };
        run.server.trash.slot_race = JSON.parse(JSON.stringify(foreign));
        const moneyBefore = JSON.stringify([run.server.daily, run.server.monthly]);
        gate.open = true; gate.waiters.splice(0).forEach(release => release());
        const claimed = await pending;
        ok('foreign lifecycle arriving at commit keeps ownership and returns HOLD', claimed === false, claimed);
        ok('trash transaction never overwrites foreign payload', JSON.stringify(run.server.trash.slot_race) === JSON.stringify(foreign), run.server.trash.slot_race);
        ok('slot collision does not change either money ledger', JSON.stringify([run.server.daily, run.server.monthly]) === moneyBefore);
        run.timers.forEach(clearTimeout);
    }
    console.log('=== cleanup-interrupt-atomicity — ការរំខានពាក់កណ្តាលមិនត្រូវធ្វើឲ្យកញ្ចប់បាត់ ===');

    let fullCutCeiling = 0;
    // ── ១. លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា (គ្មានការរំខាន) ត្រូវដើរពេញលេញ ────
    {
        const run = makeRun({});
        missingCore.forEach((n) => ok('ត្រូវមាន `' + n + '()` ក្នុងកូដ ship', false, 'អវត្តមាន'));
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 600);
        run.timers.forEach(clearTimeout);
        fullCutCeiling = run.writeCount();
        const at = packagePlaces(run.server);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា ➜ កញ្ចប់ចេញពីប្រវត្តិ',
            !at.inHistory, at);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា ➜ កញ្ចប់ចូលធុងសំរាម',
            at.inTrash, at);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា ➜ លុយដក',
            r2(run.server.daily[DAY].codDollar) === r2(START_COD - TOTAL_COD), run.server.daily[DAY]);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា ➜ ចំនួនកញ្ចប់ដក',
            run.server.daily[DAY].totalCount === START_COUNT - 3, run.server.daily[DAY]);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ការសរសេរទៅ server មានច្រើនជាង ១ (ថ្នាក់នេះទើបមានន័យ)',
            run.writeCount() >= 3, run.writeCount());
    }

    // ── ២. ⛔⛔ ការរំខាននៅ *គ្រប់ចំណុច* ៖ កញ្ចប់មិនត្រូវបាត់ ────────────
    //    (ការវាស់ជារចនាសម្ព័ន្ធ ៖ សម្លាប់ការសរសេរទី N តាមចំនួនប្រតិបត្តិការផ្លូវធម្មតា)
    const lost = [];
    const rescued = [];
    for (let dieAfter = 0; dieAfter <= fullCutCeiling; dieAfter++) {
        const run = makeRun({ dieAfter });
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 400);
        run.timers.forEach(clearTimeout);
        const at = packagePlaces(run.server);
        const present = at.inHistory || at.inTrash;
        if (!present) lost.push(dieAfter);

        // ⛔ ការស្តារ ៖ tab ថ្មីបើកឡើង (storage ដដែល · server ដដែល · បណ្តាញរស់)
        if (!present) {
            const next = makeRun({ storage: run.storage });
            next.server.history = run.server.history;
            next.server.trash = run.server.trash;
            next.server.daily = run.server.daily;
            next.server.monthly = run.server.monthly;
            try { vm.runInContext('typeof resumeCleanups === "function" ? resumeCleanups() : null;', next.ctx); } catch (e) {}
            await settleRun(next, 500);
            next.timers.forEach(clearTimeout);
            const after = packagePlaces(next.server);
            if (after.inHistory || after.inTrash) rescued.push(dieAfter);
        }
    }
    const unrecoverable = lost.filter((n) => rescued.indexOf(n) === -1);
    ok('⛔⛔ គ្មានចំណុចរំខានណាមួយធ្វើឲ្យកញ្ចប់បាត់ពីទាំង ២ កន្លែងដោយស្តារមិនបាន',
        unrecoverable.length === 0, { បាត់: lost, ស្តារបាន: rescued, ស្តារមិនបាន: unrecoverable });

    // ── ២ខ. ⛔⛔ លុយតាមចំណុចរំខាននីមួយៗ ៖ ការសរសេរបាត់ (`dieAfter`) និង **ចម្លើយបាត់** (`landAt` ៖ ចុះហើយ តែចម្លើយមិនមក) ──
    //    ផ្នែក ២ វាស់តែ «កញ្ចប់មិនបាត់» ➜ ការស្តារដែលដកលុយ ២ ដង ឬមិនដកសោះ នៅតែបៃតង។ អត្តសញ្ញាណ ៖ ក្រោយការស្តារ
    //    លុយដែលបាត់ពី ledger ថ្ងៃ = ledger ខែ = តម្លៃ barcode ដែលធុងសំរាមដាក់ទង់ `isDeducted` («ទង់តាមលុយ») · មិនលើសតម្លៃកញ្ចប់។
    //    record មាន ring (រាងផលិតកម្ម) ➜ ការស្តារមានភស្តុតាងគ្រប់ចំណុច · record គ្មាន ring (ទិន្នន័យចាស់) ➜ «មិនប៉ះលុយ + ប្រាប់» វាស់ក្នុងផ្នែក ៣។
    const moneyBroken = [];
    let moneyCuts = 0;
    for (const mode of ['dieAfter', 'landAt']) {
        for (let cut = mode === 'landAt' ? 1 : 0; cut <= fullCutCeiling; cut++) {
            const run = makeRun({ [mode]: cut, server: ringedServer() });
            seedItem(run, BARCODES);
            vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
            await settleRun(run, 400);
            run.timers.forEach(clearTimeout);
            const once = await replay(run);
            const last = await replay(once);
            moneyCuts++;
            const server = last.server;
            let flaggedCod = 0, flaggedCount = 0;
            Object.keys(server.trash).forEach((k) => {
                const it = server.trash[k];
                (it && Array.isArray(it.barcodes) ? it.barcodes : []).forEach((b) => {
                    if (b && b.isDeducted === true) { flaggedCod += Number(b.cod) || 0; flaggedCount++; }
                });
            });
            const day = server.daily[DAY] || {};
            const month = server.monthly[MONTH] || {};
            const got = {
                dayCod: r2(START_COD - day.codDollar), dayCount: START_COUNT - day.totalCount,
                monthCod: r2(START_COD - month.codDollar), monthCount: START_COUNT - month.totalCount,
                flaggedCod: r2(flaggedCod), flaggedCount
            };
            const fine = got.dayCod === got.flaggedCod && got.dayCount === got.flaggedCount
                && got.monthCod === got.flaggedCod && got.monthCount === got.flaggedCount
                && got.flaggedCod <= r2(TOTAL_COD) && got.flaggedCount <= BARCODES.length;
            if (!fine) moneyBroken.push(Object.assign({ mode, cut }, got));
        }
    }
    ok('⛔ ជាន់អប្បបរមា ៖ វាស់លុយលើចំណុចរំខានទាំង ២ ប្រភេទ', moneyCuts >= 2 * fullCutCeiling, { moneyCuts, fullCutCeiling });
    ok('⛔⛔ គ្រប់ចំណុចរំខាន (ការសរសេរបាត់ · ចម្លើយបាត់) ➜ ក្រោយការស្តារ លុយដកតែម្តងស្មើទង់ `isDeducted` (ថ្ងៃ = ខែ)',
        moneyBroken.length === 0, moneyBroken.slice(0, 6));

    // ⛔ ការស្តារ ៖ tab ថ្មីបើកឡើង (storage ដដែល · server ដដែល · បណ្តាញរស់)
    async function replay(prev) {
        const next = makeRun({ storage: prev.storage });
        next.server.history = prev.server.history;
        next.server.trash = prev.server.trash;
        next.server.daily = prev.server.daily;
        next.server.monthly = prev.server.monthly;
        try { vm.runInContext('typeof resumeCleanups === "function" ? resumeCleanups() : null;', next.ctx); } catch (e) {}
        await settleRun(next, 500);
        next.timers.forEach(clearTimeout);
        return next;
    }

    // ── ៣. ⛔⛔ ការរំខាន *កណ្តាល ledger* ៖ សាលក្រមមិនច្បាស់ ➜ មិនដកលុយ ────
    //    (ច្បាប់ «មិនអាចផ្ទៀងផ្ទាត់ ≠ ខុស» ៖ ការដកជាសកម្មភាពបំផ្លាញ ➜ ត្រូវ
    //     ទុកសិន ហើយ **ប្រាប់អ្នកប្រើ** មិនមែនស្ងាត់)
    {
        const run = makeRun({ stopBeforePath: 'zoew_monthly_revenue_cod_dod', refuseAnchor: true });
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 500);
        run.timers.forEach(clearTimeout);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ធុងសំរាមចុះរួច តែ ledger មិនទាន់ដក',
            Object.keys(run.server.trash).length === 1 && run.server.daily[DAY].totalCount === START_COUNT,
            { trash: Object.keys(run.server.trash), daily: run.server.daily[DAY] });
        const pending = JSON.parse(JSON.stringify(vm.runInContext('readCleanupJournal()', run.ctx)));
        ok('លក្ខខណ្ឌចាំបាច់ ៖ prior រក្សាទុករួច មុន ledger write ដែលបាត់',
            pending.length === 1 && pending[0].stage === 'ledger' && pending[0].prior
                && pending[0].prior.d.length === 0 && pending[0].prior.m.length === 0, pending);
        const codBefore = r2(run.server.daily[DAY].codDollar);
        const countBefore = run.server.daily[DAY].totalCount;
        const next = await replay(run);
        ok('⛔⛔ សាលក្រម ledger មិនច្បាស់ ➜ ការស្តារ **មិនប៉ះលុយ**',
            r2(next.server.daily[DAY].codDollar) === codBefore && next.server.daily[DAY].totalCount === countBefore,
            { before: { cod: codBefore, count: countBefore }, after: next.server.daily[DAY] });
        ok('⛔ ហើយ ledger ខែក៏មិនប៉ះដែរ',
            r2(next.server.monthly[MONTH].codDollar) === codBefore && next.server.monthly[MONTH].totalCount === countBefore,
            next.server.monthly[MONTH]);
        ok('⛔ ការស្តារមិនស្ងាត់ ៖ អ្នកប្រើត្រូវបានប្រាប់',
            next.toasts.some((t) => t.indexOf('⚠️') === 0), next.toasts);
        ok('⛔ កញ្ចប់នៅក្នុងធុងសំរាមដដែល (មិនស្ទួន)',
            Object.keys(next.server.trash).length === 1, Object.keys(next.server.trash));
        const retained = JSON.parse(JSON.stringify(vm.runInContext('readCleanupJournal()', next.ctx)));
        ok('⛔ មិនអាចផ្ទៀងផ្ទាត់ ➜ journal នៅជាមួយ identity និង prior ដដែល · កត់ថាប្រាប់រួច',
            retained.length === 1 && retained[0].id === pending[0].id && retained[0].trashItem.id === pending[0].trashItem.id
                && JSON.stringify(retained[0].prior) === JSON.stringify(pending[0].prior) && retained[0].unverifiedReported === true, retained);
        ok('⛔ ការស្តារមិនច្បាស់ប្រាប់ ⚠️ តែម្តង', next.toasts.filter((t) => t.indexOf('⚠️') === 0).length === 1, next.toasts);
        const twice = await replay(next);
        ok('⛔ ស្តារដដែលម្តងទៀត ➜ គ្មានប្រាក់ថ្មី ឬការព្រមានស្ទួន ហើយ journal នៅដដែល',
            r2(twice.server.daily[DAY].codDollar) === codBefore && twice.server.daily[DAY].totalCount === countBefore
                && r2(twice.server.monthly[MONTH].codDollar) === codBefore && twice.server.monthly[MONTH].totalCount === countBefore
                && !twice.toasts.some((t) => t.indexOf('⚠️') === 0)
                && JSON.stringify(vm.runInContext('readCleanupJournal()', twice.ctx)) === JSON.stringify(retained),
            { daily: twice.server.daily[DAY], monthly: twice.server.monthly[MONTH], toasts: twice.toasts, storage: twice.storage });
    }

    // ── ៣ខ. ⛔⛔ ការដកមានសោ (KC-15) ៖ record មាន ring `ops` ➜ ការស្តារបញ្ចប់ការដក **តែម្តង** ──
    //    ការដក = transaction ខែ ➜ ថ្ងៃ ដែលផ្ទុក token កំណត់ពី (trashId · deletedAt) · ថ្ងៃផ្ទុកសោ `ded/<trashId>`។
    //    journal កត់ token ដែលមានក្នុង record មុនការដកលើកដំបូង (`prior`) ➜ ការស្តារ ៖ សោ/token ➜ «រួចហើយ» ·
    //    token មុនៗនៅ ➜ មិនទាន់ចុះ ➜ ដក · សម្រេចមិនបាន ➜ មិនប៉ះលុយ + ប្រាប់ (ផ្នែក ៣)។
    //    ⛔ ទិសទាំង ២ ៖ មិនទាន់ចុះ ➜ ដកតែម្តង · ចុះហើយ (ចម្លើយបាត់) ➜ មិនដកលើកទី ២។
    const ringed = ringedServer;
    async function cutKeyed(opts) {
        const run = makeRun(Object.assign({ server: ringed() }, opts));
        run.box.dailyRevenueData = JSON.parse(JSON.stringify(run.server.daily));
        run.box.monthlyRevenueData = JSON.parse(JSON.stringify(run.server.monthly));
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 500);
        run.timers.forEach(clearTimeout);
        return run;
    }
    const churn = (record) => {
        const ops = {};
        for (let i = 0; i < 12; i++) ops['op_churn' + String(i).padStart(4, '0')] = 100 + i;
        return Object.assign({}, record, { op: 'op_churn0011', ops });
    };
    const flipped = (server) => Object.keys(server.trash).length === 1
        && (server.trash[Object.keys(server.trash)[0]].barcodes || []).every((b) => b && b.isDeducted === true);
    const dayIs = (server, cod, count) => r2(server.daily[DAY].codDollar) === r2(cod) && server.daily[DAY].totalCount === count;
    const monthIs = (server, cod, count) => r2(server.monthly[MONTH].codDollar) === r2(cod) && server.monthly[MONTH].totalCount === count;
    {
        const run = await cutKeyed({ stopBeforePath: 'zoew_monthly_revenue_cod_dod' });
        ok('លក្ខខណ្ឌចាំបាច់ (៣ខ-ក) ៖ ធុងសំរាមចុះ · ledger មិនទាន់ដក · journal នៅ stage ledger',
            Object.keys(run.server.trash).length === 1 && dayIs(run.server, START_COD, START_COUNT) && monthIs(run.server, START_COD, START_COUNT)
            && Object.keys(run.storage).some((k) => String(run.storage[k]).indexOf('"stage":"ledger"') !== -1),
            { trash: Object.keys(run.server.trash), daily: run.server.daily[DAY], storage: run.storage });
        const next = await replay(run);
        ok('⛔⛔ (៣ខ-ក) ការដកមិនដល់ server ➜ ការស្តារដក **តែម្តង** (ថ្ងៃ)', dayIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server.daily[DAY]);
        ok('⛔⛔ (៣ខ-ក) ... ហើយ ledger ខែដកតែម្តង', monthIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server.monthly[MONTH]);
        ok('⛔ (៣ខ-ក) ... ហើយធុងសំរាម flip `isDeducted:true`', flipped(next.server), next.server.trash);
        ok('⛔ (៣ខ-ក) ... ហើយគ្មានសារ «មិនអាចផ្ទៀងផ្ទាត់»', !next.toasts.some((t) => t.indexOf('⚠️') === 0), next.toasts);
        ok('⛔ (៣ខ-ក) ... ហើយ journal ទទេ', !Object.keys(next.storage).some((k) => k.indexOf('cleanup') !== -1), next.storage);
    }
    {
        const run = await cutKeyed({ loseReplyAtPath: 'zoew_daily_revenue_cod_dod/' + DAY });
        ok('លក្ខខណ្ឌចាំបាច់ (៣ខ-ខ) ៖ ខែ និងថ្ងៃចុះ (ចម្លើយថ្ងៃបាត់) · សោនៅថ្ងៃ',
            dayIs(run.server, START_COD - TOTAL_COD, START_COUNT - 3) && monthIs(run.server, START_COD - TOTAL_COD, START_COUNT - 3)
            && !!(run.server.daily[DAY].ded && Object.keys(run.server.daily[DAY].ded).length === 1),
            { daily: run.server.daily[DAY], monthly: run.server.monthly[MONTH] });
        const next = await replay(run);
        ok('⛔⛔ (៣ខ-ខ) ការដកចុះតែចម្លើយបាត់ ➜ ការស្តារ **មិនដកលើកទី ២** (ថ្ងៃ)', dayIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server.daily[DAY]);
        ok('⛔⛔ (៣ខ-ខ) ... ហើយខែមិនដកលើកទី ២', monthIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server.monthly[MONTH]);
        ok('⛔ (៣ខ-ខ) ... ហើយធុងសំរាម flip', flipped(next.server), next.server.trash);
        ok('⛔ (៣ខ-ខ) ... ហើយគ្មានសារ ⚠️', !next.toasts.some((t) => t.indexOf('⚠️') === 0), next.toasts);
    }
    // ស្ថានភាព ledger ចាស់៖ គ្មាន ded receipt តែ token នៃការដកនៅក្នុង ring។
    // ត្រូវវាស់ទាំងថ្ងៃនិងខែ ដើម្បីកុំឱ្យ receipt ថ្មីលាក់ការបាត់ផ្លូវ token។
    for (const bucket of ['monthly', 'daily']) {
        const run = await cutKeyed({ loseReplyAtPath: bucket === 'monthly'
            ? 'zoew_monthly_revenue_cod_dod' : 'zoew_daily_revenue_cod_dod/' + DAY });
        const record = bucket === 'monthly' ? run.server.monthly[MONTH] : run.server.daily[DAY];
        delete record.ded;
        const token = vm.runInContext('ledgerEventToken(' + JSON.stringify(ITEM_ID) + ', ' + NOW + ', "d")', run.ctx);
        const priorToken = bucket === 'monthly' ? 'op_seedmonth01' : 'op_seeddaily01';
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ' + bucket + ' ចុះប្រាក់រួច · គ្មាន receipt · token ដកនិង token មុននៅពិត',
            record.ded === undefined && record.ops && record.ops[token] > 0 && record.ops[priorToken] > 0
                && monthIs(run.server, START_COD - TOTAL_COD, START_COUNT - 3)
                && dayIs(run.server, bucket === 'daily' ? START_COD - TOTAL_COD : START_COD, bucket === 'daily' ? START_COUNT - 3 : START_COUNT),
            { token, record, daily: run.server.daily[DAY] });
        const next = await replay(run);
        ok('⛔ ' + bucket + ' token ជាភស្តុតាងថាចុះរួច ➜ បញ្ចប់ថ្ងៃដែលខ្វះ មិនដកថ្ងៃឬខែស្ទួន',
            monthIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3)
                && dayIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server);
        ok('⛔ ' + bucket + ' token មានម្ចាស់ច្បាស់ ➜ flip · journal ចេញ · គ្មានសារ unverified',
            flipped(next.server) && vm.runInContext('readCleanupJournal()', next.ctx).length === 0
                && !next.toasts.some((t) => t.indexOf('⚠️') === 0), { trash: next.server.trash, storage: next.storage, toasts: next.toasts });
        const twice = await replay(next);
        ok('⛔ ' + bucket + ' replay ដដែលម្តងទៀត ➜ ប្រាក់និងចំនួននៅដដែល',
            monthIs(twice.server, START_COD - TOTAL_COD, START_COUNT - 3)
                && dayIs(twice.server, START_COD - TOTAL_COD, START_COUNT - 3), twice.server);
    }
    {
        const run = await cutKeyed({ loseReplyAtPath: 'zoew_daily_revenue_cod_dod/' + DAY });
        run.server.daily[DAY] = churn(run.server.daily[DAY]);
        ok('លក្ខខណ្ឌចាំបាច់ (៣ខ-គ) ៖ ring ថ្ងៃរុញ token ទាំងអស់ចេញ តែសោនៅ',
            !!run.server.daily[DAY].ded && !Object.keys(run.server.daily[DAY].ops).some((k) => k.indexOf('op_k') === 0 || k === 'op_seeddaily01'),
            run.server.daily[DAY]);
        const next = await replay(run);
        ok('⛔⛔ (៣ខ-គ) សោក្នុង ledger ថ្ងៃ ➜ «រួចហើយ» ទោះ token ត្រូវរុញចេញ ➜ មិនដកលើកទី ២', dayIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server.daily[DAY]);
        ok('⛔ (៣ខ-គ) ... ហើយធុងសំរាម flip (សម្រេចបាន មិនមែន «unverified»)', flipped(next.server) && !next.toasts.some((t) => t.indexOf('⚠️') === 0),
            { trash: next.server.trash, toasts: next.toasts });
    }
    {
        const run = await cutKeyed({ loseReplyAtPath: 'zoew_monthly_revenue_cod_dod' });
        run.server.monthly[MONTH] = churn(run.server.monthly[MONTH]);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ខែចុះ ហើយសោ ded នៅទោះ ring ប្រែ · ថ្ងៃមិនទាន់ចុះ',
            monthIs(run.server, START_COD - TOTAL_COD, START_COUNT - 3) && dayIs(run.server, START_COD, START_COUNT)
                && !!run.server.monthly[MONTH].ded, run.server);
        const next = await replay(run);
        ok('⛔ សោ ded ខែជាភស្តុតាង ➜ ដកថ្ងៃដែលខ្វះ មិនដកខែស្ទួន · flip',
            monthIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3)
                && dayIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3) && flipped(next.server), next.server);
        ok('⛔ មានភស្តុតាងពេញលេញ ➜ journal ចេញ គ្មានសារ unverified',
            vm.runInContext('readCleanupJournal()', next.ctx).length === 0 && !next.toasts.some((t) => t.indexOf('⚠️') === 0), next.toasts);
    }
    {
        const run = await cutKeyed({ loseReplyAtPath: 'zoew_monthly_revenue_cod_dod' });
        run.server.monthly[MONTH] = churn(run.server.monthly[MONTH]);
        // ស្ថានភាពចាស់ដែលគ្មានសោ ded៖ ring ក៏បាត់ ទើបមិនអាចសម្រេច។
        delete run.server.monthly[MONTH].ded;
        ok('លក្ខខណ្ឌចាំបាច់ (៣ខ-ឃ) ៖ ខែចុះ (ចម្លើយបាត់) ហើយ ring ខែរុញ token របស់យើង និង token មុនចេញ · ថ្ងៃមិនទាន់ដក',
            monthIs(run.server, START_COD - TOTAL_COD, START_COUNT - 3) && dayIs(run.server, START_COD, START_COUNT), run.server);
        const next = await replay(run);
        ok('⛔⛔ (៣ខ-ឃ) គ្មានភស្តុតាង (token · token មុន ត្រូវរុញចេញ) ➜ **មិនដកខែលើកទី ២**', monthIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server.monthly[MONTH]);
        ok('⛔ (៣ខ-ឃ) ... ហើយមិនប៉ះថ្ងៃ (សម្រេចមិនបាន ➜ មិនប៉ះលុយ)', dayIs(next.server, START_COD, START_COUNT), next.server.daily[DAY]);
        ok('⛔ (៣ខ-ឃ) ... ហើយប្រាប់ការពិត (⚠️ មិនអាចផ្ទៀងផ្ទាត់)', next.toasts.some((t) => t.indexOf('មិនអាចផ្ទៀងផ្ទាត់') !== -1), next.toasts);
    }

    // ── ៣គ. ⛔⛔ A967 ៖ ring ពេញដោយការស្កេនថ្មី ➜ token «មុនការដក» ត្រូវរុញចេញ ──
    //    បង្កាន់ដៃ `ded` មិនដែលត្រូវរុញចេញ ➜ ring ពេញ ហើយការដកមានសោគ្រប់ token នៅមានបង្កាន់ដៃ = record នេះមិនបាត់អ្វី ➜
    //    គ្មានបង្កាន់ដៃរបស់យើង = មិនទាន់ចុះ ➜ ដកតែម្តង។ ខ្វះលក្ខខណ្ឌណាមួយ ➜ «មិនស្គាល់» ➜ មិនប៉ះលុយ។
    const scans = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['op_m' + String(i + 1).padStart(32, '0'), 100 + i]));
    const other = { at: NOW - 5000, cod: 1, dod: 0, count: 1 };
    const tokenOf = (run, id, at) => vm.runInContext('ledgerEventToken(' + JSON.stringify(id) + ', ' + at + ', "d")', run.ctx);
    const ringOf = (record) => Object.keys(record.ops).length;
    for (const [name, shape] of [
        ['ការស្កេន ១២', () => ({ ops: scans(12) })],
        ['ការស្កេន ១១ និងការដកផ្សេងដែលមានបង្កាន់ដៃ', (run) => ({ ops: Object.assign(scans(11), { [tokenOf(run, 'trash_other', other.at)]: 200 }), ded: { trash_other: other } })]
    ]) {
        const run = await cutKeyed({ stopBeforePath: 'zoew_monthly_revenue_cod_dod' });
        const records = [run.server.monthly[MONTH], run.server.daily[DAY]];
        for (const record of records) { delete record.op; Object.assign(record, shape(run)); }
        ok('លក្ខខណ្ឌចាំបាច់ (៣គ · ' + name + ') ៖ មិនទាន់ដក · ring ពេញ · token មុនការដកលែងនៅ',
            monthIs(run.server, START_COD, START_COUNT) && dayIs(run.server, START_COD, START_COUNT)
                && records.every((record) => ringOf(record) === 12 && !Object.keys(record.ops).some((k) => k.indexOf('op_seed') === 0)), run.server);
        const next = await replay(run);
        ok('⛔⛔ (៣គ · ' + name + ') ការដកដែលដាច់កណ្តាល ត្រូវបញ្ចប់ **តែម្តង** (ខែ និងថ្ងៃ)',
            monthIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3) && dayIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3), next.server);
        ok('⛔ (៣គ · ' + name + ') ... ហើយធុងសំរាម flip · journal ចេញ · គ្មានសារ ⚠️',
            flipped(next.server) && vm.runInContext('readCleanupJournal()', next.ctx).length === 0 && !next.toasts.some((t) => t.indexOf('⚠️') === 0), next.toasts);
        const twice = await replay(next);
        ok('⛔ (៣គ · ' + name + ') ... ហើយការស្តារម្តងទៀតមិនដកលើកទី ២',
            monthIs(twice.server, START_COD - TOTAL_COD, START_COUNT - 3) && dayIs(twice.server, START_COD - TOTAL_COD, START_COUNT - 3), twice.server);
    }
    for (const [name, shape] of [
        ['ring មិនទាន់ពេញ', () => ({ ops: scans(11) })],
        ['ការដកផ្សេងមួយបាត់បង្កាន់ដៃ', (run) => ({ ops: Object.assign(scans(11), { [tokenOf(run, 'trash_lost', NOW - 9000)]: 200 }), ded: { trash_other: other } })]
    ]) {
        const run = await cutKeyed({ loseReplyAtPath: 'zoew_monthly_revenue_cod_dod' });
        const record = run.server.monthly[MONTH];
        delete record.op; delete record.ded; Object.assign(record, shape(run));
        ok('លក្ខខណ្ឌចាំបាច់ (៣គ · ' + name + ') ៖ ខែចុះរួច (ចម្លើយបាត់) · បង្កាន់ដៃ និង token របស់យើងលែងនៅ',
            monthIs(run.server, START_COD - TOTAL_COD, START_COUNT - 3) && dayIs(run.server, START_COD, START_COUNT)
                && !(record.ded && record.ded[ITEM_ID]) && !Object.keys(record.ops).includes(tokenOf(run, ITEM_ID, NOW)), run.server);
        const next = await replay(run);
        ok('⛔⛔ (៣គ · ' + name + ') បង្កាន់ដៃមិនពេញលេញ ➜ **មិនដកខែលើកទី ២** ហើយមិនប៉ះថ្ងៃ',
            monthIs(next.server, START_COD - TOTAL_COD, START_COUNT - 3) && dayIs(next.server, START_COD, START_COUNT), next.server);
        ok('⛔ (៣គ · ' + name + ') ... ហើយប្រាប់ការពិត (⚠️ មិនអាចផ្ទៀងផ្ទាត់)', next.toasts.some((t) => t.indexOf('មិនអាចផ្ទៀងផ្ទាត់') !== -1), next.toasts);
    }

    // ── ៤. ⛔ ទិសផ្ទុយ ៖ ការស្តារមិនត្រូវ *ដាស់* កញ្ចប់ដែល purge រួច ──────
    //    សាលក្រម `ledger` = ការសរសេរធុងសំរាមចុះរួចពិត ➜ បើវាបាត់ឥឡូវ នោះ
    //    ជាការសម្រេចរបស់អ្នកប្រើ (purge ឬស្តារ) មិនមែនការបាត់បង់ទេ។
    {
        const run = makeRun({ stopBeforePath: 'zoew_monthly_revenue_cod_dod', refuseAnchor: true });
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 500);
        run.timers.forEach(clearTimeout);
        run.server.trash = {};
        const next = await replay(run);
        ok('⛔ ទិសផ្ទុយ ៖ ការស្តារមិនដាស់កញ្ចប់ដែលចាកចេញរួច',
            Object.keys(next.server.trash).length === 0, Object.keys(next.server.trash));
    }

    // ── ៥. ⛔ ការស្តារនៃសាលក្រម `moved` ត្រូវបញ្ចប់ការងារពេញលេញ ──────────
    {
        const run = makeRun({ stopBeforePathPrefix: 'zoew_recently_deleted_cod_dod/' });
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 500);
        run.timers.forEach(clearTimeout);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ កញ្ចប់បាត់ពីទាំង ២ កន្លែងមុនស្តារ',
            !run.server.history[ITEM_ID] && Object.keys(run.server.trash).length === 0,
            { history: !!run.server.history[ITEM_ID], trash: Object.keys(run.server.trash) });
        const once = await replay(run);
        ok('⛔ ស្តារ ➜ កញ្ចប់ត្រឡប់ចូលធុងសំរាម',
            Object.keys(once.server.trash).length === 1, Object.keys(once.server.trash));
        ok('⛔ ស្តារ ➜ លុយដកត្រឹមត្រូវ',
            r2(once.server.daily[DAY].codDollar) === r2(START_COD - TOTAL_COD), once.server.daily[DAY]);
        ok('⛔ ស្តារ ➜ ចំនួនកញ្ចប់ដកត្រឹមត្រូវ',
            once.server.daily[DAY].totalCount === START_COUNT - 3, once.server.daily[DAY]);
        const twice = await replay(once);
        ok('⛔ ទិសផ្ទុយ ៖ ការស្តារ ២ ដង មិនដកលុយ ២ ដង (idempotent)',
            r2(twice.server.daily[DAY].codDollar) === r2(START_COD - TOTAL_COD), twice.server.daily[DAY]);
        ok('⛔ ទិសផ្ទុយ ៖ ការស្តារ ២ ដង មិនបង្កើតធាតុធុងសំរាមស្ទួន',
            Object.keys(twice.server.trash).length === 1, Object.keys(twice.server.trash));
    }

    // ── ៥ខ. ⛔ ទិសផ្ទុយ ៖ ការរត់ដែល **ចប់ស្រួល** មិនត្រូវទុក journal សល់ ──
    {
        const run = makeRun({});
        seedItem(run, BARCODES);
        const initialStorage = JSON.stringify(run.storage);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 700);
        run.timers.forEach(clearTimeout);
        ok('⛔ ទិសផ្ទុយ ៖ ការសម្អាតដែលចប់ស្រួល មិនបន្សល់ journal',
            JSON.stringify(run.storage) === initialStorage, run.storage);
    }

    // ── ៥គ. ⛔ ទិសផ្ទុយ ៖ «យករួច» (២ ម៉ោង) ៖ មិនបាត់ ហើយលុយមិនប៉ះ ────────
    {
        const run = makeRun({ stopBeforePathPrefix: 'zoew_recently_deleted_cod_dod/' });
        seedItem(run, [{ code: 'BC9', cod: 9.99, dod: 0, isClosed: true, closedAt: NOW - 3 * 3600 * 1000 }], 1);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'close');", run.ctx);
        await settleRun(run, 500);
        run.timers.forEach(clearTimeout);
        const next = await replay(run);
        const at = packagePlaces(next.server);
        ok('⛔ «យករួច» ដែលរំខាន ➜ កញ្ចប់មិនបាត់', at.inHistory || at.inTrash, at);
        ok('⛔ «យករួច» ដែលរំខាន ➜ លុយនៅដដែល (ជួរ ៧ នៃតារាងសេណារីយ៉ូ)',
            r2(next.server.daily[DAY].codDollar) === r2(START_COD)
            && next.server.daily[DAY].totalCount === START_COUNT, next.server.daily[DAY]);
        ok('⛔ «យករួច» ដែលរំខាន ➜ ledger ខែក៏មិនប៉ះដែរ',
            r2(next.server.monthly[MONTH].codDollar) === r2(START_COD)
            && next.server.monthly[MONTH].totalCount === START_COUNT, next.server.monthly[MONTH]);
    }

    // ── ៥ឃ. ⛔⛔ កញ្ចប់ *លាយ* (ការសម្អាតដោយផ្នែក) ៖ barcode ត្រូវអភិរក្ស ──
    //    ⛔ «នៅក្នុងប្រវត្តិ» មិនគ្រប់គ្រាន់ទេ ៖ ផ្លូវផ្នែកទុកសំណល់ក្នុងប្រវត្តិ
    //    ខណៈ barcode ដែលចូល «ត្រឡប់» **បាត់** ➜ អថេរពិតគឺ **ចំនួន barcode សរុប**។
    {
        let mixedCutCeiling = 0;
        const MIXED = [
            { code: 'BCa', cod: 4.00, dod: 0, isClosed: true, closedAt: NOW - 30 * 60 * 1000 },
            { code: 'BCb', cod: 5.00, dod: 0, isClosed: false },
            { code: 'BCc', cod: 3.50, dod: 0, isClosed: false }
        ];
        // ⛔ ផ្លូវធម្មតារបស់ **សាខាផ្នែក** ត្រូវវាស់ដែរ ៖ សេណារីយ៉ូ «ត្រឡប់
        //    ទាំងអស់» ដើរតាមសាខា *ទាំងមូល* ➜ ការដកលុយស្ទួនក្នុងសាខាផ្នែក
        //    រស់រានដោយគ្មានអ្នកវាស់។
        {
            const clean = makeRun({});
            seedItem(clean, MIXED);
            vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", clean.ctx);
            await settleRun(clean, 700);
            clean.timers.forEach(clearTimeout);
            mixedCutCeiling = clean.writeCount();
            ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា (កញ្ចប់លាយ) ➜ លុយដក **ម្តងគត់**',
                r2(clean.server.daily[DAY].codDollar) === r2(START_COD - 8.50), clean.server.daily[DAY]);
            ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា (កញ្ចប់លាយ) ➜ ចំនួនកញ្ចប់ដក ២ ម្តងគត់',
                clean.server.daily[DAY].totalCount === START_COUNT - 2, clean.server.daily[DAY]);
            ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា (កញ្ចប់លាយ) ➜ ledger ខែស្របគ្នា',
                r2(clean.server.monthly[MONTH].codDollar) === r2(START_COD - 8.50)
                && clean.server.monthly[MONTH].totalCount === START_COUNT - 2, clean.server.monthly[MONTH]);
            ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវធម្មតា (កញ្ចប់លាយ) ➜ barcode អភិរក្ស',
                barcodeCount(clean.server) === 3, barcodeCount(clean.server));
        }

        const lostMixed = [];
        for (let dieAfter = 0; dieAfter <= mixedCutCeiling; dieAfter++) {
            const run = makeRun({ dieAfter });
            seedItem(run, MIXED);
            vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
            await settleRun(run, 400);
            run.timers.forEach(clearTimeout);
            let total = barcodeCount(run.server);
            if (total !== 3) {
                const next = await replay(run);
                total = barcodeCount(next.server);
            }
            if (total !== 3) lostMixed.push({ dieAfter, total });
        }
        ok('⛔⛔ កញ្ចប់លាយ ៖ ចំនួន barcode ត្រូវអភិរក្សនៅគ្រប់ចំណុចរំខាន',
            lostMixed.length === 0, lostMixed);

        const run = makeRun({ stopBeforePathPrefix: 'zoew_recently_deleted_cod_dod/' });
        seedItem(run, MIXED);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 500);
        run.timers.forEach(clearTimeout);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ផ្លូវផ្នែកទុកសំណល់ក្នុងប្រវត្តិ ហើយ barcode ២ បាត់',
            !!run.server.history[ITEM_ID] && barcodeCount(run.server) === 1, barcodeCount(run.server));
        const done = await replay(run);
        ok('⛔ ស្តារ ➜ barcode ដែលចូល «ត្រឡប់»ត្រឡប់ចូលធុងសំរាម',
            barcodeCount(done.server) === 3, barcodeCount(done.server));
        ok('⛔ ស្តារ ➜ លុយដក **តែ** តម្លៃ barcode ដែលចូល «ត្រឡប់»',
            r2(done.server.daily[DAY].codDollar) === r2(START_COD - 8.50), done.server.daily[DAY]);
        ok('⛔ ស្តារ ➜ ចំនួនកញ្ចប់ដក ២ (មិនមែន ៣)',
            done.server.daily[DAY].totalCount === START_COUNT - 2, done.server.daily[DAY]);
        const again = await replay(done);
        ok('⛔ ទិសផ្ទុយ ៖ កញ្ចប់លាយ ➜ ស្តារ ២ ដង មិនដកលុយ ២ ដង',
            r2(again.server.daily[DAY].codDollar) === r2(START_COD - 8.50), again.server.daily[DAY]);
    }

    // ── ៥ង. ⛔ journal មិនត្រូវឆ្លង **Firebase Project** ────────────────────
    //    វាជាស្ថានភាពថ្មីដែលរស់នៅ `localStorage` ➜ វារស់រាន Reconfig។ ការ
    //    សរសេរធាតុរបស់អាជីវកម្ម ក ចូល Project របស់អាជីវកម្ម ខ = ការលេចទិន្នន័យ។
    {
        const run = makeRun({ stopBeforePathPrefix: 'zoew_recently_deleted_cod_dod/', storage: { zoew_firebase_config: '{ "apiKey": "k", "databaseURL": "https://old-project.firebaseio.com" }' } });
        run.storage['zoew_firebase_config'] = '{ "apiKey": "k", "databaseURL": "https://old-project.firebaseio.com" }';
        run.box.db.app.options.databaseURL = 'https://old-project.firebaseio.com';
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 500);
        run.timers.forEach(clearTimeout);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ journal ចាប់យក Project ដែលកំពុងប្រើ',
            Object.keys(run.storage).some((k) => k.indexOf('cleanup') !== -1
                && String(run.storage[k]).indexOf('old-project') !== -1), Object.keys(run.storage));

        // Reconfig ➜ Project ថ្មី
        const next = makeRun({ storage: run.storage });
        next.storage['zoew_firebase_config'] = '{ "apiKey": "k", "databaseURL": "https://new-project.firebaseio.com" }';
        next.box.db.app.options.databaseURL = 'https://new-project.firebaseio.com';
        const foreignEvidence = JSON.stringify(Object.entries(next.storage).filter(([key]) => key.startsWith('zoew_cleanup_journal_v2:')));
        next.server.history = run.server.history;
        next.server.trash = run.server.trash;
        next.server.daily = run.server.daily;
        next.server.monthly = run.server.monthly;
        try { vm.runInContext('typeof resumeCleanups === "function" ? resumeCleanups() : null;', next.ctx); } catch (e) {}
        await settleRun(next, 500);
        next.timers.forEach(clearTimeout);
        ok('⛔ Project ផ្សេង ➜ ការស្តារ **មិនសរសេរ** ចូល Project ថ្មី',
            Object.keys(next.server.trash).length === 0, Object.keys(next.server.trash));
        ok('⛔ ហើយវាមិនប៉ះលុយរបស់ Project ថ្មីដែរ',
            r2(next.server.daily[DAY].codDollar) === r2(START_COD), next.server.daily[DAY]);
        ok('⛔ foreign-scope v2 evidence stays byte-for-byte intact for its captured owner',
            JSON.stringify(Object.entries(next.storage).filter(([key]) => key.startsWith('zoew_cleanup_journal_v2:'))) === foreignEvidence
                && JSON.parse(foreignEvidence).length > 0, next.storage);

        // ⛔ ទិសផ្ទុយ ៖ Project **ដដែល** ➜ ការស្តារត្រូវដើរដូចធម្មតា
        const same = makeRun({ storage: { 'zoew_firebase_config': run.storage['zoew_firebase_config'] } });
        const fresh = makeRun({ stopBeforePathPrefix: 'zoew_recently_deleted_cod_dod/', storage: { zoew_firebase_config: '{ "databaseURL": "https://old-project.firebaseio.com" }' } });
        fresh.storage['zoew_firebase_config'] = '{ "databaseURL": "https://old-project.firebaseio.com" }';
        fresh.box.db.app.options.databaseURL = 'https://old-project.firebaseio.com';
        seedItem(fresh, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", fresh.ctx);
        await settleRun(fresh, 500);
        fresh.timers.forEach(clearTimeout);
        const back = await replay(fresh);
        ok('⛔ ទិសផ្ទុយ ៖ Project ដដែល ➜ ការស្តារដើរធម្មតា',
            Object.keys(back.server.trash).length === 1, Object.keys(back.server.trash));
        void same;
    }

    // ── ៥ច. ⛔ កូនសោ journal ត្រូវជា **id របស់ធុងសំរាម** មិនមែន id ប្រវត្តិ ──
    //    ការសម្អាត **ដោយផ្នែក** ទុកកញ្ចប់ក្នុងប្រវត្តិ ➜ id ដដែលអាចត្រូវសម្អាត
    //    ម្ដងទៀត (សោដោះតាម `settleLockWithin` ខណៈការសរសេរមុននៅព្យួរ) ➜ កូនសោ
    //    ជា id ប្រវត្តិ នឹង **សរសេរជាន់ធាតុមុន** ➜ batch ទី ១ ស្តារមិនកើត។
    {
        const run = makeRun({});
        const entryA = { id: 'id_same', reason: 'abandon', stage: 'moved', trashItem: { id: 'trash_a', barcodes: [] }, revenue: null };
        const entryB = { id: 'id_same', reason: 'abandon', stage: 'moved', trashItem: { id: 'trash_b', barcodes: [] }, revenue: null };
        vm.runInContext('typeof noteCleanupJournalEntry === "function" ? (noteCleanupJournalEntry(A), noteCleanupJournalEntry(B)) : null;',
            Object.assign(run.ctx, { A: entryA, B: entryB }));
        let kept = [];
        try { kept = vm.runInContext('typeof readCleanupJournal === "function" ? readCleanupJournal().map(e => e.trashItem.id) : []', run.ctx); } catch (e) { kept = []; }
        ok('⛔ batch ២ របស់ id ប្រវត្តិដដែល ត្រូវរស់នៅជាមួយគ្នា (មិនសរសេរជាន់)',
            kept.length === 2 && kept.indexOf('trash_a') !== -1 && kept.indexOf('trash_b') !== -1, kept);
        vm.runInContext('typeof clearCleanupJournalEntry === "function" ? clearCleanupJournalEntry("trash_a") : null;', run.ctx);
        let left = [];
        try { left = vm.runInContext('typeof readCleanupJournal === "function" ? readCleanupJournal().map(e => e.trashItem.id) : []', run.ctx); } catch (e) { left = []; }
        ok('⛔ ការលុបធាតុ ១ មិនប៉ះធាតុមួយទៀត',
            left.length === 1 && left[0] === 'trash_b', left);
    }

    // ── ៥ឆ. journal មិនអាចរក្សា before-image ➜ ផ្អាកមុន destructive claim ────
    //    ⛔ ធ្លាក់ **ស្រទាប់ storage ពិត** (`setItem` បោះ QuotaExceededError) មិនមែនជំនួស function journal ដោយ throw ៖
    //    helper journal ពិតលេបកំហុស storage (fail-open) ➜ មានតែការអានត្រឡប់ before-image ក្នុង claim ទេដែលផ្អាកបាន ➜
    //    stub ដែល throw បានផ្អាកដោយខ្លួនឯង ហើយធ្វើឲ្យការដកការអានត្រឡប់នោះចេញនៅតែបៃតង។
    {
        const run = makeRun({ storageDown: true });
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settleRun(run, 700);
        run.timers.forEach(clearTimeout);
        ok('⛔ journal ធ្លាក់ ➜ history នៅដដែល ហើយមិនបង្កើត trash',
            !!run.server.history[ITEM_ID] && Object.keys(run.server.trash).length === 0, Object.keys(run.server.trash));
        ok('⛔ journal ធ្លាក់ ➜ COD ថ្ងៃ/ខែនៅដដែល',
            r2(run.server.daily[DAY].codDollar) === START_COD && r2(run.server.monthly[MONTH].codDollar) === START_COD, run.server.daily[DAY]);
        ok('⛔ journal ធ្លាក់ ➜ ចំនួនកញ្ចប់នៅដដែល',
            run.server.daily[DAY].totalCount === START_COUNT, run.server.daily[DAY]);
    }

    // ── ៥ជ. ⛔⛔ ការសម្អាតដែល *នៅរស់* មិនមែន «ការរំខាន» ─────────────────
    //    journal ចុះ **មុន** ការសរសេរធុងសំរាម ➜ ខណៈការសរសេរនោះកំពុងហោះ (បណ្តាញយឺត ·
    //    ដាច់មួយភ្លែត) វដ្ត ៦០ វិ. ឬ `visibilitychange` ក្នុង **tab ដដែល** រត់
    //    `resumeInterruptedCleanups()` ➜ វាឃើញធាតុ `moved` ដូចការរំខាន ➜ សរសេរធុងសំរាម
    //    ម្ដងទៀត ហើយ **ដកលុយ** ➜ ពេលការសរសេរដើមចុះ ការសម្អាតដើមក៏ដកលុយដែរ ➜ ដក ២ ដង។
    //    ⛔ អថេរ ៖ ការសម្អាត ១ ដង ➜ លុយដក **ម្តងគត់** ទោះអ្នកស្តាររត់ចំកណ្តាលក៏ដោយ។
    async function liveCleanupWithResume(resumeCalls, extra) {
        const gate = { open: false, waiters: [] };
        const run = makeRun(Object.assign({ trashGate: gate }, extra || {}));
        seedItem(run, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", run.ctx);
        await settle(200);
        const journaled = Object.keys(run.storage).some((k) => k.indexOf('cleanup') !== -1);
        const waiting = gate.waiters.length;
        const ownerHeld = vm.runInContext('cleanupJournalLive.has(' + JSON.stringify(ITEM_ID) + ')', run.ctx);
        const callsBeforeResume = run.writeCount();
        const storageBeforeResume = JSON.stringify(run.storage);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ ម្ចាស់ cleanup នៅរស់កាន់ journal ខណៈ trash write មិនទាន់ចប់ (' + resumeCalls + ' resume)',
            ownerHeld && journaled && waiting === 1 && Object.keys(run.server.trash).length === 0,
            { ownerHeld, journaled, waiting, callsBeforeResume });
        // ⛔ listener ប្រវត្តិពិតដកកញ្ចប់ចេញពីទិដ្ឋភាពភ្លាមក្រោយ claim commit ➜ ទិដ្ឋភាពក្នុងសតិត្រូវស្របនឹង server មុនអ្នកស្តាររត់ (ទិដ្ឋភាពចាស់ = អ្នកស្តារឆ្លើយ
        //    «elsewhere» ដោយសារ id នៅក្នុងប្រវត្តិ ➜ លាក់ផ្លូវដែលអ្នកស្តារកាន់ slot ជាមួយ `deletedAt` ដដែល ហើយដកលុយម្តងទៀត)
        run.box.scanHistory.splice(0, run.box.scanHistory.length, ...Object.values(run.server.history).map((v) => JSON.parse(JSON.stringify(v))));
        for (let i = 0; i < resumeCalls; i++) {
            try { vm.runInContext('resumeCleanups();', run.ctx); } catch (e) {}
            await settle(150);
        }
        // បង្កាន់ដៃអាចទប់ការដកស្ទួន តែមិនមែនអនុញ្ញាតឱ្យអ្នកស្តារជ្រៀតការងារដែលនៅរស់ទេ។
        ok('⛔ ម្ចាស់នៅរស់ ➜ resume មិនអានឬសរសេរ backend · មិនបន្ថែម trash waiter · journal មិនប្រែ (' + resumeCalls + ' resume)',
            run.writeCount() === callsBeforeResume && gate.waiters.length === waiting
                && JSON.stringify(run.storage) === storageBeforeResume,
            { callsBeforeResume, callsAfterResume: run.writeCount(), waiting, waitersAfterResume: gate.waiters.length, storage: run.storage });
        gate.open = true;
        gate.waiters.splice(0).forEach((w) => w());
        await settleRun(run, 900);
        run.timers.forEach(clearTimeout);
        return { run, journaled, waiting };
    }
    {
        const { run, journaled, waiting } = await liveCleanupWithResume(1);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ journal ចុះ ហើយការសរសេរធុងសំរាមកំពុងហោះ ពេលអ្នកស្តាររត់',
            journaled && waiting === 1, { journaled, waiting });
        ok('⛔⛔ អ្នកស្តាររត់ចំកណ្តាលការសម្អាតដែលនៅរស់ ➜ លុយដក **ម្តងគត់**',
            r2(run.server.daily[DAY].codDollar) === r2(START_COD - TOTAL_COD), run.server.daily[DAY]);
        ok('⛔⛔ ... ហើយចំនួនកញ្ចប់ដក ៣ ម្តងគត់',
            run.server.daily[DAY].totalCount === START_COUNT - 3, run.server.daily[DAY]);
        ok('⛔ ... ហើយ ledger ខែស្របគ្នា',
            r2(run.server.monthly[MONTH].codDollar) === r2(START_COD - TOTAL_COD)
            && run.server.monthly[MONTH].totalCount === START_COUNT - 3, run.server.monthly[MONTH]);
        ok('⛔ ... ហើយធុងសំរាមមានធាតុ ១ (មិនស្ទួន)',
            Object.keys(run.server.trash).length === 1, Object.keys(run.server.trash));
        ok('⛔ ... ហើយ journal ត្រូវលុបពេលការសម្អាតចប់',
            !Object.keys(run.storage).some((k) => k.indexOf('cleanup') !== -1), run.storage);
        ok('⛔ ... ហើយគ្មានសារព្រមាន «មិនអាចផ្ទៀងផ្ទាត់» ក្លែងក្លាយ',
            !run.toasts.some((t) => t.indexOf('មិនអាចផ្ទៀងផ្ទាត់') !== -1), run.toasts);
    }
    {
        const { run } = await liveCleanupWithResume(3);
        ok('⛔⛔ អ្នកស្តាររត់ ៣ ដង (វដ្ត + visibilitychange) ➜ លុយនៅតែដកម្តងគត់',
            r2(run.server.daily[DAY].codDollar) === r2(START_COD - TOTAL_COD)
            && run.server.daily[DAY].totalCount === START_COUNT - 3, run.server.daily[DAY]);
    }
    // ⛔ rules មិនទទួលបង្កាន់ដៃ ➜ មិនថយទៅការដកដោយគ្មានភស្តុតាង។
    {
        const { run, journaled, waiting } = await liveCleanupWithResume(1, { refuseMarkers: true });
        ok('លក្ខខណ្ឌចាំបាច់ ៖ rules ចាស់ · journal ចុះ · trash កំពុងហោះ',
            journaled && waiting === 1, { journaled, waiting });
        ok('⛔ rules ចាស់ ៖ ថ្ងៃមិនដកដោយគ្មានបង្កាន់ដៃ',
            r2(run.server.daily[DAY].codDollar) === START_COD
            && run.server.daily[DAY].totalCount === START_COUNT, run.server.daily[DAY]);
        ok('⛔ rules ចាស់ ៖ ខែមិនដកដោយគ្មានបង្កាន់ដៃ',
            r2(run.server.monthly[MONTH].codDollar) === START_COD
            && run.server.monthly[MONTH].totalCount === START_COUNT, run.server.monthly[MONTH]);
        ok('⛔ rules ចាស់ ៖ trash មួយនៅសម្រាប់បញ្ចប់ការដក', Object.keys(run.server.trash).length === 1, run.server.trash);
        ok('⛔ rules ចាស់ ៖ កញ្ចប់មិនត្រូវដាក់សញ្ញាថាបានដកប្រាក់',
            Object.values(run.server.trash).every((item) => Array.isArray(item.barcodes) && item.barcodes.every((barcode) => barcode.isDeducted !== true)), run.server.trash);
    }

    // ── ៥ឈ. ⛔⛔ tab ២ លើឧបករណ៍ដដែល (`localStorage` រួម) ────────────────────
    //    PWA + tab browser · tab ២ លើកុំព្យូទ័រ ៖ journal រួម តែការសម្អាតដែលនៅរស់រស់ក្នុង tab
    //    **មួយទៀត** ➜ សំណុំក្នុង page មើលមិនឃើញ ➜ ភាពរស់ត្រូវវាស់តាម Web Locks (browser ដោះ
    //    សោពេល tab ស្លាប់)។ ⛔ ទិសទាំង ២ ៖ tab រស់ ➜ មិនប៉ះ · tab ស្លាប់ ➜ ត្រូវបញ្ចប់ការងារ។
    {
        const locks = makeLockManager();
        const storage = {};
        const gate = { open: false, waiters: [] };
        const tabA = makeRun({ trashGate: gate, locks, storage });
        const tabB = makeRun({ locks, storage, server: tabA.server });
        seedItem(tabA, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", tabA.ctx);
        await settle(200);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ tab A កាន់សោរស់ ហើយ journal ចុះ',
            locks.held.size === 1 && Object.keys(storage).some((k) => k.indexOf('cleanup') !== -1),
            { held: [...locks.held.keys()], storage: Object.keys(storage) });
        try { vm.runInContext('resumeCleanups();', tabB.ctx); } catch (e) {}
        await settle(300);
        gate.open = true;
        gate.waiters.splice(0).forEach((w) => w());
        await settle(900);
        try { vm.runInContext('resumeCleanups();', tabB.ctx); } catch (e) {}
        await settle(500);
        tabA.timers.forEach(clearTimeout);
        tabB.timers.forEach(clearTimeout);
        ok('⛔⛔ tab B រត់អ្នកស្តារចំកណ្តាលការសម្អាតរស់របស់ tab A ➜ លុយដកម្តងគត់',
            r2(tabA.server.daily[DAY].codDollar) === r2(START_COD - TOTAL_COD)
            && tabA.server.daily[DAY].totalCount === START_COUNT - 3, tabA.server.daily[DAY]);
        ok('⛔ ... ហើយ ledger ខែស្របគ្នា',
            r2(tabA.server.monthly[MONTH].codDollar) === r2(START_COD - TOTAL_COD)
            && tabA.server.monthly[MONTH].totalCount === START_COUNT - 3, tabA.server.monthly[MONTH]);
        ok('⛔ ... ហើយ tab B មិនបញ្ចេញសារ «មិនអាចផ្ទៀងផ្ទាត់» ក្លែងក្លាយ',
            !tabB.toasts.some((t) => t.indexOf('⚠️') === 0), tabB.toasts);
        ok('⛔ ... ហើយសោត្រូវដោះពេលការសម្អាតចប់', locks.held.size === 0, [...locks.held.keys()]);
    }
    {
        const locks = makeLockManager();
        const storage = {};
        const tabA = makeRun({ stopBeforePathPrefix: 'zoew_recently_deleted_cod_dod/', locks, storage });
        seedItem(tabA, BARCODES);
        vm.runInContext("claimAndCleanupItem('" + ITEM_ID + "', 'abandon');", tabA.ctx);
        await settle(300);
        tabA.timers.forEach(clearTimeout);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ tab A ជាប់ ហើយកាន់សោ',
            locks.held.size === 1 && !tabA.server.history[ITEM_ID] && Object.keys(tabA.server.trash).length === 0,
            { held: [...locks.held.keys()], trash: Object.keys(tabA.server.trash) });
        [...locks.held.keys()].forEach((name) => locks.kill(name));
        const tabB = makeRun({ locks, storage, server: tabA.server });
        try { vm.runInContext('resumeCleanups();', tabB.ctx); } catch (e) {}
        await settle(600);
        tabB.timers.forEach(clearTimeout);
        ok('⛔⛔ ទិសផ្ទុយ ៖ tab A ស្លាប់ (browser ដោះសោ) ➜ tab B បញ្ចប់ការសម្អាត',
            Object.keys(tabB.server.trash).length === 1, Object.keys(tabB.server.trash));
        ok('⛔⛔ ... ហើយលុយដកម្តងគត់',
            r2(tabB.server.daily[DAY].codDollar) === r2(START_COD - TOTAL_COD)
            && tabB.server.daily[DAY].totalCount === START_COUNT - 3, tabB.server.daily[DAY]);
        ok('⛔ ... ហើយអ្នកស្តារពិតជាសួរសោ (មិនមែនរំលងវា)', locks.requests() >= 2, locks.requests());
    }

    // ── ៦. ⛔ អ្នកស្តារត្រូវមានឈ្មោះក្នុងកូដ ship ─────────────────────────
    missingRecovery.forEach((n) => ok('⛔ ត្រូវមានអ្នកស្តារ `' + n + '()`', false, 'អវត្តមាន'));
    ok('⛔ អ្នកស្តារត្រូវត្រូវបានហៅនៅពេល boot',
        (SRC.match(/resumeInterruptedCleanups\s*\(/g) || []).length >= 2 && (SRC.match(/resumeCleanups\s*\(/g) || []).length >= 3,
        [(SRC.match(/resumeInterruptedCleanups\s*\(/g) || []).length, (SRC.match(/resumeCleanups\s*\(/g) || []).length]);

    console.log('');
    if (fail) { console.log('❌ ធ្លាក់ ' + fail + ' / ok ' + pass); process.exitCode = 1; }
    else if (!pass) { console.log('❌ គ្មានការអះអាងណារត់សោះ'); process.exitCode = 1; }
    else { console.log('✅ ជោគជ័យ ' + pass); process.exitCode = 0; }
})();
