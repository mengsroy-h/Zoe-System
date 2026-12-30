// ⛔ ថ្នាក់កំហុស៖ **ប៊ូតុង «Reset ចំនួនយករួច» ត្រូវ reset តែតម្រងដែលឈរលើ
// ហើយត្រូវទុក node ចោលឲ្យ *មាន* ជាមួយ `packagesPickedUp: 0`។**
//
// អន្ទាក់សំខាន់បំផុតនៃមុខងារនេះ (រកឃើញពេលអានផ្លូវបង្ហាញ)៖
// `updateDailyScheduleStats()` អានលេខយករួចពី `dailyPickupData[targetDateKey]`
// **តែពេល node នោះមាន** ។ បើគ្មាន វា **ធ្លាក់ទៅរាប់ពីប្រវត្តិវិញ**៖
//
//     } else {
//         selectedClosedCount = new Set(filteredList.filter(i => i.isClosed)…).size;
//
// ដូច្នេះ Reset ដែលសរសេរ `null` (លុប node ចោល) ➜ លេខ **លោតត្រឡប់មកវិញ
// ភ្លាមៗ** ព្រោះ barcode នៅតែបិទក្នុងប្រវត្តិ។ ការ Reset ត្រូវសរសេរ
// `{ packagesPickedUp: 0 }` ដែលជា node **មាន** តម្លៃ 0 — មិនមែន `null` ទេ។
//
// ច្បាប់ដែលឯកសារនេះចាក់សោ៖
//   ១. **មូលដ្ឋានតែមួយ** — ការបង្ហាញ និងការ Reset ត្រូវប្រើ
//      `getFilterTargetDateKey()` ដដែល។ ការគណនាថ្ងៃឡើងវិញដោយឡែក = ការឃ្លាត
//      (មេរៀនដដែលនឹង 2.19.4៖ អតិថិជន ↔ កញ្ចប់ រាប់លើមូលដ្ឋានពីរ)។
//   ២. **វិសាលភាព** — «ម្សិលមិញ» ត្រូវប៉ះតែថ្ងៃម្សិលមិញ។
//   ៣. ⛔ **លុយមិនត្រូវប៉ះ** — `isDeducted` នៅតែជាវាលតែមួយដែលកំណត់លុយ;
//      Reset ជាការកែ *ស្ថិតិយក* មិនមែនចំណូលទេ ➜ គ្មានការសរសេរទៅ
//      `zoew_daily_revenue_cod_dod` / `zoew_monthly_revenue_cod_dod`។
//   ៤. **អថេរ** `sum(pickedUpPhones) === packagesPickedUp` ត្រូវនៅតែកាន់។
//   ៥. **PIN** — ផ្លូវតែមួយទៅ `resetPickupStats` គឺឆ្លងកាត់ PIN gate។
//   ៦. **ការបរាជ័យមិនត្រូវអះអាងជោគជ័យ** (ច្បាប់ toast និយាយការពិត)។
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('node:crypto');
const { TextEncoder } = require('node:util');
const { moduleRuntime, memoryStorage } = require('./react-view');

const ROOT = process.env.PICKUPRESET_APP_DIR || path.join(__dirname, '../..');
const APP = path.join(ROOT, 'ZoeW');

let pass = 0, fail = 0;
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
function ok(label, cond, detail) {
    if (cond) { pass++; console.log('   ok    ' + label); }
    else { fail++; console.log('  FAIL   ' + label + (detail !== undefined ? '\n         ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
}

let SRC = '', HTML = '';
try {
    SRC = require('./react-view').readAppCode(ROOT, 'ZoeW');
} catch (e) {
    console.log('  FAIL   មិនអាចវាស់ tree ដែលបានជ្រើស ➜ ' + e.message);
    console.log('\n❌ ធ្លាក់ — មិនអាចអានកូដសម្រាប់ checker ពី tree ដែលបានជ្រើស');
    process.exit(1);
}
try { HTML = fs.readFileSync(path.join(APP, 'index.html'), 'utf8'); } catch (e) { HTML = ''; }

function sliceFn(name) {
    const at = SRC.search(new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\('));
    if (at === -1) return null;
    let depth = 0, start = SRC.indexOf('{', SRC.indexOf(')', at));
    for (let k = start; k < SRC.length; k++) {
        if (SRC[k] === '{') depth++;
        else if (SRC[k] === '}') { depth--; if (!depth) return SRC.slice(at, k + 1); }
    }
    return null;
}

// ── ០. ជាន់អប្បបរមា — checker នេះត្រូវពិតជាបានឃើញកូដ ─────────────────
console.log('\n=== ០. ជាន់អប្បបរមា (checker នេះត្រូវអាចធ្លាក់បាន) ===');
ok('ZoeW/src/** មិនទទេ (>= 4000 បន្ទាត់)', SRC.split('\n').length >= 4000, SRC.split('\n').length);
ok('JSX (ZoeW/src/app) មិនទទេ (>= 400 បន្ទាត់)', HTML.split('\n').length >= 400, HTML.split('\n').length);

const REQUIRED_FNS = [
    'getFilterTargetDateKey', 'getPickupResetTargetDates', 'getCurrentFilterLabel',
    'countPickedUpCustomers', 'toldPickupResetRuns', 'resetPickupStats', 'requestPinBeforeResetPickup',
    'moreMenuResetPickup', 'collectPickupMarks',
    'pickupBarcodeKey', 'barcodeRegistryKey', 'pickupSetSize', 'ledgerNumber',
    'getPickupPhoneKey', 'updateDailyScheduleStats', 'pickupStatsAreMeasurable', 'dbListenerViewIsStale'
];
function sliceConstDecl(name) {
    const m = new RegExp('\\n\\s*(const|let) ' + name + ' = ([^;]+);').exec(SRC);
    if (!m) throw new Error('const not found: ' + name);
    return m[1] + ' ' + name + ' = ' + m[2] + ';';
}

const fnSrc = {};
const missingFns = [];
for (const n of REQUIRED_FNS) {
    fnSrc[n] = sliceFn(n);
    if (!fnSrc[n]) missingFns.push(n);
}
ok('រកឃើញ function ទាំង ' + REQUIRED_FNS.length + ' ដែលមុខងារនេះពឹងលើ',
    missingFns.length === 0, missingFns);
// ⛔ កុំ process.exit() ត្រង់នេះ — stub ជំនួស ដើម្បីឲ្យការអះអាងឥរិយាបថ
// ខាងក្រោមនៅតែរត់ ហើយប្រាប់ថា *អ្វី* ខូច (មេរៀន checker-coverage ចំណុច ៣)។
for (const n of missingFns) {
    fnSrc[n] = (n === 'resetPickupStats' ? 'async ' : '') + 'function ' + n + '() { return undefined; }';
}

// ── ១. មូលដ្ឋានតែមួយ ────────────────────────────────────────────────
console.log('\n=== ១. ការបង្ហាញ និងការ Reset ដើរលើមូលដ្ឋានថ្ងៃ *តែមួយ* ===');
const statsSrc = fnSrc['updateDailyScheduleStats'];
ok('updateDailyScheduleStats() យកថ្ងៃពី getFilterTargetDateKey()',
    /getFilterTargetDateKey\s*\(/.test(statsSrc));
ok('updateDailyScheduleStats() មិនគណនាថ្ងៃឡើងវិញដោយឡែក (គ្មាន setDate)',
    !/setDate\s*\(/.test(statsSrc),
    'ការគណនាថ្ងៃស្ទួន = ការឃ្លាតរវាងលេខដែលឃើញ និងលេខដែល Reset');
ok('getPickupResetTargetDates() ក៏យកពី getFilterTargetDateKey() ដដែល',
    /getFilterTargetDateKey\s*\(/.test(fnSrc['getPickupResetTargetDates']));

// ── ២. PIN gate ─────────────────────────────────────────────────────
console.log('\n=== ២. ផ្លូវតែមួយទៅ Reset គឺឆ្លងកាត់ PIN ===');
ok('requestPinBeforeResetPickup() ហៅ requestPinBeforeConfig ជាមួយ resetPickupStats',
    /requestPinBeforeConfig\s*\(\s*resetPickupStats\s*,\s*'resetPickup'\s*\)/.test(fnSrc['requestPinBeforeResetPickup']),
    fnSrc['requestPinBeforeResetPickup']);
ok('moreMenuResetPickup() ហៅតាមផ្លូវ PIN មិនហៅ resetPickupStats ផ្ទាល់',
    /requestPinBeforeResetPickup\s*\(/.test(fnSrc['moreMenuResetPickup'])
    && !/[^a-zA-Z]resetPickupStats\s*\(/.test(fnSrc['moreMenuResetPickup']),
    fnSrc['moreMenuResetPickup']);
ok("PIN_PROMPT_MESSAGES មានធាតុ 'resetPickup'", /resetPickup\s*:\s*\{/.test(SRC));
// ⛔ រាប់តែ *កន្លែងហៅ* — មិនរាប់ការប្រកាស `async function resetPickupStats()`
const directCalls = (SRC.match(/(?<!function\s)(?<![a-zA-Z_.])resetPickupStats\s*\(/g) || []).length;
ok('គ្មានកន្លែងហៅ resetPickupStats() ដោយផ្ទាល់ (រំលង PIN)', directCalls === 0, directCalls);

// ── ៣. ការតភ្ជាប់ម៉ឺនុយ ──────────────────────────────────────────────
console.log('\n=== ៣. ប៊ូតុងក្នុងម៉ឺនុយ (...) នៅខាងលើ «លុបទាំងអស់» ===');
// ⛔ ZoeW ជា React ៖ ម៉ឺនុយ (...) ជា view model (`uiState.moreMenuItems`) ដែល `MoreMenuContent.tsx` គូរ ➜ រត់
//    `toggleHeaderMoreDropdown()` ពិតក្នុង vm រួចគូរ **JSX ពិត** ហើយវាស់ HTML ដែលអ្នកប្រើឃើញ។ ស្លាកតម្រងជា sentinel
//    ដែលមាន `<` ➜ វាស់ទាំង «ស្លាកដេរីវេពីតម្រង» ទាំង «ការ escape»។
let menuError = null;
const menuHtml = (() => {
    try {
        const { reactRuntime, renderFromContext } = require('./react-view');
        const box = { console, queueMicrotask, exchangeRateRiel: 4100, document: { getElementById: () => null },
            getCurrentFilterLabel: () => '<b>FILTER-9</b>',
            showGlobalMoreMenu: (btn, event, items) => { box.__items = items; } };
        vm.createContext(box);
        vm.runInContext(reactRuntime(SRC, { context: box }), box);
        const fn = sliceFn('toggleHeaderMoreDropdown');
        if (!fn) return '';
        vm.runInContext(fn, box);
        box.toggleHeaderMoreDropdown(null, null);
        vm.runInContext('uiState.moreMenuItems = ' + JSON.stringify(box.__items || null) + ';', box);
        return renderFromContext(ROOT, box, 'src/app/components/menu/MoreMenuContent.tsx', 'MoreMenuContent');
    } catch (error) {
        menuError = error;
        return '';
    }
})();
ok('គូរម៉ឺនុយ React ពិតបាន', !menuError, menuError && menuError.message);
const menuAt = menuHtml.indexOf('data-act="moreMenuResetPickup"');
const clearAt = menuHtml.indexOf('data-act="moreMenuClearHistory"');
ok('ម៉ឺនុយមានប៊ូតុង data-act="moreMenuResetPickup"', menuAt !== -1, menuHtml.slice(0, 200));
ok('ប៊ូតុង Reset នៅ *ខាងលើ* ប៊ូតុងលុបទាំងអស់',
    menuAt !== -1 && clearAt !== -1 && menuAt < clearAt, [menuAt, clearAt]);
ok('"moreMenuResetPickup" មានក្នុង ACTION_ALLOWLIST',
    /"moreMenuResetPickup"/.test(SRC) || /\bmoreMenuResetPickup,/.test(SRC));
const resetButton = menuAt === -1 ? '' : menuHtml.slice(menuAt, menuHtml.indexOf('</button>', menuAt));
ok('ស្លាកប៊ូតុងបង្ហាញតម្រងដែលឈរលើ (អ្នកប្រើដឹងថា Reset អ្វី)',
    resetButton.indexOf('&lt;b&gt;FILTER-9&lt;/b&gt;') !== -1 && resetButton.indexOf('<b>FILTER-9') === -1, resetButton);

// ── ៤. ឥរិយាបថពិត — រត់ resetPickupStats() ក្នុង vm ──────────────────
console.log('\n=== ៤. ឥរិយាបថពិត (កូដពិតក្នុង vm) ===');

const NOW = Date.UTC(2026, 7, 27, 6, 0, 0);
const patternDecl = (SRC.match(/const\s+PICKUP_DATE_KEY_PATTERN\s*=\s*\/.*?\/\s*;/) || [])[0];
ok('PICKUP_DATE_KEY_PATTERN ត្រូវបានប្រកាសក្នុងកូដពិត', !!patternDecl, patternDecl);

const pickupRuntime = moduleRuntime(ROOT, SRC, ['src/domain/barcode-key.ts', 'src/services/row-operation-lock.ts', 'src/domain/trash-generation.ts', 'src/services/trash-generation.ts', 'src/core/storage-keys.ts', 'src/core/shop-scope.ts',
    { path: 'src/domain/pickup-reset-proof.ts', expose: ['assertPickupResetApplied', 'preservePickupResetApplied', 'pickupResetAppliedReceipt', 'pickupResetAttemptId', 'pickupResetBatchHash', 'pickupResetBoundReceipt', 'pickupResetCasOf', 'pickupResetCasText', 'pickupResetContextOf', 'pickupResetReceiptMatches'] },
    'src/domain/pickup.ts',
    { path: 'src/services/tx-outcome.ts', expose: ['executeNativePickupReset', 'nativePickupResetStatus'] },
    { path: 'src/services/pickup-reset.ts', expose: ['PICKUP_RESET_CHECKED_TEXT', 'PICKUP_RESET_PENDING_TEXT', 'PICKUP_RESET_UNAVAILABLE_TEXT', 'pickupResetPendingState', 'resumePickupResetOutcomes', 'runPickupResetBatch'] },
    'src/domain/parcel-number.ts', 'src/domain/collected.ts', 'src/features/pickup-reset-flow.ts', { path: 'src/domain/restore-claim.ts', expose: ['clearRestoreFinalization'] }]);
const toastRuntime = moduleRuntime(ROOT, SRC, [{ path: 'src/ui/toast.ts', expose: ['toastKindOf'] }]);

function makeCtx(opts) {
    const writes = [];
    const serverPickup = JSON.parse(JSON.stringify(opts.ledger || {}));
    const config = { databaseURL: 'http://127.0.0.1:1', projectId: 'pickup-reset-fixture' };
    const baseStorage = opts.storage || memoryStorage({ zoew_firebase_config: JSON.stringify(config) });
    // journal ដែល settled ចេញពី storage ➜ កត់តម្លៃចុងក្រោយដែល App សរសេរ ដើម្បីនៅតែផ្ទៀងខ្លឹមសាររបស់វាបាន
    const written = new Map();
    const storage = {
        get length() { return baseStorage.length; },
        key: (index) => baseStorage.key(index),
        getItem: (key) => baseStorage.getItem(key),
        setItem: (key, value) => { written.set(String(key), String(value)); baseStorage.setItem(key, value); },
        removeItem: (key) => baseStorage.removeItem(key),
        clear: () => baseStorage.clear()
    };
    const toasts = [];
    const sandbox = {
        __written: written, __baseStorage: baseStorage,
        console, crypto: webcrypto, TextEncoder, URL,
        window: {},
        appLocalStore: storage, appSessionStore: storage,
        auth: { currentUser: { uid: 'pickup-reset-owner', getIdToken: async () => 'synthetic-fixture-token' } }, firebaseConfig: config,
        isInitializingFirebase: false, pickupPendingVersion: 0, dataState: { pickupPendingVersion: 0 },
        txRestUrl: () => '',
        // ⛔ `withTimeout()` ពិត ត្រូវការនាឡិកា host — vm context ទទេគ្មានវាទេ
        setTimeout,
        clearTimeout,
        askInApp: async () => (opts.confirmResult !== false),
        showToast: (m) => toasts.push(m),
        startJobToast: () => ({ step() {}, end() {} }),
        refreshCurrentHistoryView: () => { sandbox.__refreshed = (sandbox.__refreshed || 0) + 1; },
        getServerNow: () => NOW,
        getServerClockBounds: () => ({ estimateMs: NOW, lowerMs: NOW, upperMs: NOW }),
        db: opts.db === undefined ? { app: { options: config } } : opts.db,
        dbRefDailyPickup: opts.dbRefDailyPickup === undefined ? {} : opts.dbRefDailyPickup,
        fb: opts.fb === undefined ? {
            ref: (_db, p) => ({ path: p }),
            get: async ref => ({ val: () => JSON.parse(JSON.stringify(serverPickup[ref.path.split('/').pop()] || null)) }),
            runTransaction: (ref, fn) => {
                const date = ref.path.split('/').pop();
                const value = fn(JSON.parse(JSON.stringify(serverPickup[date] || null)));
                if (opts.unknownDates && opts.unknownDates.includes(date)) {
                    return Promise.reject(Object.assign(new Error('synthetic outcome unknown'), { txOutcome: 'unknown' }));
                }
                if (value !== undefined) serverPickup[date] = JSON.parse(JSON.stringify(value));
                return Promise.resolve({ committed: value !== undefined, snapshot: { val: () => JSON.parse(JSON.stringify(serverPickup[date] || null)) } });
            }
        } : opts.fb,
        __writes: writes,
        __serverPickup: serverPickup,
        __toasts: toasts
    };
    const ctx = vm.createContext(sandbox);
    const rawSdk = sandbox.fb;
    sandbox.__rawTransactions = 0;
    const rawTransaction = rawSdk.runTransaction.bind(rawSdk);
    rawSdk.runTransaction = (...args) => { sandbox.__rawTransactions++; return rawTransaction(...args); };
    const rawRef = rawSdk.ref.bind(rawSdk);
    rawSdk.ref = (db, p) => Object.assign(rawRef(db, p), { toString: () => config.databaseURL + '/' + p });
    sandbox.fetchWithTimeout = async url => {
        const target = new URL(url);
        if (target.origin !== config.databaseURL || !/^\/zoew_daily_pickup_cod_dod\/\d{4}-\d{2}-\d{2}\.json$/.test(target.pathname)) throw new Error('Unexpected fixture read');
        return { body: (await rawSdk.get(rawSdk.ref(sandbox.db, target.pathname.slice(1, -5)))).val() };
    };
    const owner = current => ({ tenant: config.projectId, actorUid: sandbox.auth.currentUser.uid,
        tokenRealm: async () => config.projectId, sessionCurrent: current });
    rawSdk.executePickupReset = (ref, request, current) => {
        writes.push({ path: ref.path, value: JSON.parse(request.casText).v, request: JSON.parse(JSON.stringify(request)) });
        if (opts.failDates?.includes(ref.path.split('/').pop())) return Promise.reject(Object.assign(new Error('permission_denied'), { txOutcome: 'not-applied' }));
        return ctx.executeNativePickupReset(rawSdk, ref, request, current, owner(current));
    };
    rawSdk.pickupResetStatus = (ref, request, current) => ctx.nativePickupResetStatus(ref, request, current, owner(current));
    vm.runInContext(shippedDecl(patternDecl, 'PICKUP_DATE_KEY_PATTERN', 'const PICKUP_DATE_KEY_PATTERN = /^\\d{4}-\\d{2}-\\d{2}$/;'), ctx);
    vm.runInContext(pickupRuntime.withoutBindings('let pickupResetInFlight = false; let pickupResetOwner = null; let authGeneration = 0;'), ctx);
    vm.runInContext('let currentFilterMode = ' + JSON.stringify(opts.mode || 'today') + ';', ctx);
    vm.runInContext('let customFilterDate = ' + JSON.stringify(opts.customDate || '') + ';', ctx);
    vm.runInContext('let dailyPickupData = ' + JSON.stringify(opts.ledger || {}) + ';', ctx);
    // ⛔ `getFilterTargetDateKey()` គណនាថ្ងៃតាមប្រតិទិនកម្ពុជា ➜ sandbox
    // ត្រូវផ្ទុក helper តំបន់ម៉ោងពិត បើមិនដូច្នេះវាធ្លាក់ដោយ ReferenceError
    // ដែលបិទបាំងការអះអាងឥរិយាបថទាំងអស់ (មេរៀន checker-coverage ចំណុច ៣)។
    // ⛔ ពិដានការហៅ Firebase (db-stall-guard) ➜ ត្រូវផ្ទុក function ពិត
    vm.runInContext(sliceConstDecl('DB_OP_TIMEOUT_MS'), ctx);
    vm.runInContext(sliceFn('withTimeout'), ctx);
    vm.runInContext(sliceFn('dbOp'), ctx);
    vm.runInContext(sliceFn('dbOpStalled'), ctx);
    vm.runInContext(sliceFn('elapsedSince'), ctx);
    vm.runInContext(sliceConstDecl('APP_TIME_ZONE'), ctx);
    vm.runInContext(sliceConstDecl('APP_TIME_ZONE_OFFSET_MINUTES'), ctx);
    vm.runInContext(sliceFn('appZoneParts'), ctx);
    vm.runInContext(sliceFn('getZoneDateKey'), ctx);
    vm.runInContext(sliceFn('getFormattedDate'), ctx);
    vm.runInContext(sliceConstDecl('DB_LISTENER_KEY_DAILY_PICKUP'), ctx);
    vm.runInContext('const dbListenerPendingPaths = new Set(' + JSON.stringify(opts.stalePickup ? ['dailyPickup'] : []) + '); const dbListenerFailedPaths = new Set();', ctx);
    vm.runInContext(['safeStoreGet', 'safeStoreSet', 'safeStoreRemove', 'generateUniqueId'].map(sliceFn).join('\n'), ctx);
    vm.runInContext(pickupRuntime.code, ctx);
    vm.runInContext(toastRuntime.code, ctx);
    // ⛔ រយៈថ្ងៃ (A695) ៖ `dailyScopeLoaded()` · `pickupStatsScope()` ពិត ➜ checker នេះរត់ជាមួយ `window: 'ready'` (មូលហេតុនៅបន្ទាត់ខាងក្រោម)
    // ⛔ លំនាំដើមនៃ checker នេះ ៖ រយៈបើក + ថ្ងៃចាស់មកដល់រួច ('ready') ➜ «ទាំងអស់» វាស់បាន · `opts.window` = 'pending' វាស់ច្រក ៤.៤ខ
    vm.runInContext(require('./react-view').dailyWindowRuntime(SRC, { context: sandbox, window: opts.window || 'ready' }), ctx);
    ['getFilterTargetDateKey', 'getPickupResetTargetDates', 'getCurrentFilterLabel',
     'dbListenerViewIsStale', 'pickupStatsAreMeasurable', 'resetPickupStats'].filter((n) => !pickupRuntime.names.has(n)).forEach((n) => vm.runInContext(fnSrc[n], ctx));
    require('./app-sandbox.cjs').completeSandbox(ctx, ROOT);
    return { ctx, sandbox };
}

const LEDGER = {
    '2026-08-27': { packagesPickedUp: 3, pickedUpPhones: { '011111111': 2, '022222222': 1 } },
    '2026-08-26': { packagesPickedUp: 5, pickedUpPhones: { '033333333': 5 } },
    '2026-08-25': { packagesPickedUp: 2, pickedUpPhones: { '044444444': 2 } }
};

async function runReset(opts) {
    const { ctx, sandbox } = makeCtx(opts);
    await vm.runInContext('resetPickupStats()', ctx);
    return {
        writes: sandbox.__writes,
        toasts: sandbox.__toasts,
        ledger: vm.runInContext('dailyPickupData', ctx),
        inFlight: vm.runInContext('pickupResetInFlight', ctx),
        storage: sandbox.__baseStorage,
        pendingKeys: Array.from({ length: sandbox.appLocalStore.length }, (_, index) => sandbox.appLocalStore.key(index))
            .filter((key) => key.startsWith('zoew_pickup_reset_pending_v2:') && !JSON.parse(sandbox.appLocalStore.getItem(key)).settled),
        evidence: [...new Set([...sandbox.__written.keys(), ...Array.from({ length: sandbox.appLocalStore.length }, (_, index) => sandbox.appLocalStore.key(index))])]
            .filter(key => key.startsWith('zoew_pickup_reset_pending_v2:'))
            .map(key => JSON.parse(sandbox.appLocalStore.getItem(key) ?? sandbox.__written.get(key))),
        storedEvidence: Array.from({ length: sandbox.appLocalStore.length }, (_, index) => sandbox.appLocalStore.key(index))
            .filter(key => key.startsWith('zoew_pickup_reset_pending_v2:')),
        serverPickup: sandbox.__serverPickup, rawTransactions: sandbox.__rawTransactions,
        toastKinds: sandbox.__toasts.map((message) => ctx.toastKindOf(message)),
        refreshed: sandbox.__refreshed || 0
    };
}

(async () => {
    // ៤.០ ទិដ្ឋភាព pickup មិនទាន់ស្រស់ (listener pending/failed) ➜ Reset រង់ចាំ ៖ ថ្ងៃដែលត្រូវ Reset យកពីទិដ្ឋភាពនោះ
    {
        const r = await runReset({ mode: 'all', ledger: JSON.parse(JSON.stringify(LEDGER)), stalePickup: true });
        ok('⛔ ទិដ្ឋភាព pickup មិនទាន់ស្រស់ ➜ មិនសរសេរ · ប្រាប់ «មិនទាន់ Sync»', r.writes.length === 0 && r.toasts.some((t) => t.indexOf('មិនទាន់ Sync') !== -1), r);
    }
    // ៤.១ «ម្សិលមិញ» ➜ ប៉ះតែម្សិលមិញ
    {
        const r = await runReset({ mode: 'yesterday', ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('«ម្សិលមិញ» ➜ សរសេរតែ ១ ថ្ងៃ', r.writes.length === 1, r.writes);
        ok('«ម្សិលមិញ» ➜ ថ្ងៃត្រូវជា 2026-08-26',
            r.writes[0] && r.writes[0].path === 'zoew_daily_pickup_cod_dod/2026-08-26', r.writes);
        ok('«ម្សិលមិញ» ➜ ថ្ងៃនេះ និងម្សិលម្ងៃ **មិនប៉ះ**',
            r.ledger['2026-08-27'].packagesPickedUp === 3 && r.ledger['2026-08-25'].packagesPickedUp === 2,
            r.ledger);
        // ⛔ ចំណុចសំខាន់បំផុត — node ត្រូវ *មាន* ជាមួយ 0 មិនមែន null
        const v = r.writes[0] && r.writes[0].value;
        ok('⛔ តម្លៃដែលសរសេរជា object ដែល *មាន* មិនមែន null/undefined',
            !!v && typeof v === 'object', v);
        ok('⛔ Reset លើក revision និង epoch របស់ record legacy', v && v.pickupRevision === 1 && v.pickupResetEpoch === 1, v);
        ok('⛔ packagesPickedUp === 0 (លេខ មិនមែន null)',
            v && v.packagesPickedUp === 0, v);
        ok('⛔ pickedUpPhones ត្រូវទទេ/គ្មាន ➜ ចំនួនអតិថិជន = 0',
            v && !(v.pickedUpPhones && Object.keys(v.pickedUpPhones).length), v);
        ok('អថេរ sum(pickedUpPhones) === packagesPickedUp នៅតែកាន់',
            v && Object.values(v.pickedUpPhones || {}).reduce((a, b) => a + b, 0) === v.packagesPickedUp, v);
        ok('ledger ក្នុងសតិត្រូវ update ភ្លាម (node មាន, 0)',
            r.ledger['2026-08-26'] && r.ledger['2026-08-26'].packagesPickedUp === 0,
            r.ledger['2026-08-26']);
        ok('ការបង្ហាញត្រូវ refresh ក្រោយ Reset', r.refreshed >= 1, r.refreshed);
        ok('toast ជោគជ័យចេញ (ចាប់ផ្តើមដោយ ✅)',
            r.toasts.length && r.toasts[r.toasts.length - 1].startsWith('✅'), r.toasts);
        ok('សោ in-flight ត្រូវដោះវិញ', r.inFlight === false);
        ok('typed Reset ប្រើ raw CAS ពិតមួយ ហើយ server proof ត្រូវនឹង immutable original attempt',
            r.rawTransactions === 1 && r.serverPickup['2026-08-26'].packagesPickedUp === 0
            && r.serverPickup['2026-08-26'].pickupResetApplied.attemptId === r.writes[0].request.attemptId,
            { rawTransactions: r.rawTransactions, server: r.serverPickup['2026-08-26'] });
        ok('ACK ដែលបានបញ្ជាក់ ៖ journal ចុងក្រោយ settled · complete · receipt ត្រូវនឹង server ហើយចេញពី storage (មិនបំពេញ localStorage)',
            r.evidence.length === 1 && r.evidence[0].settled && r.evidence[0].complete
            && JSON.stringify(r.evidence[0].days[0].attempts[0].receipt) === JSON.stringify(r.serverPickup['2026-08-26'].pickupResetApplied)
            && r.storedEvidence.length === 0, { evidence: r.evidence, stored: r.storedEvidence });
    }

    {
        const modern = JSON.parse(JSON.stringify(LEDGER));
        modern['2026-08-27'] = { ...modern['2026-08-27'], pickupRevision: 9, pickupResetEpoch: 4 };
        const r = await runReset({ mode: 'today', ledger: modern });
        ok('⛔ Reset លើក revision/epoch ពី record server បច្ចុប្បន្ន មិនត្រឡប់ទៅ 1',
            r.writes.length === 1 && r.writes[0].value.pickupRevision === 10 && r.writes[0].value.pickupResetEpoch === 5, r.writes);
    }

    // ៤.២ ⛔ គ្មានការសរសេរទៅផ្លូវលុយ
    {
        const r = await runReset({ mode: 'today', ledger: JSON.parse(JSON.stringify(LEDGER)) });
        const moneyPaths = r.writes.filter((w) => /revenue/i.test(w.path));
        ok('⛔ Reset មិនសរសេរទៅ zoew_daily/monthly_revenue សោះ', moneyPaths.length === 0, moneyPaths);
        ok('រាល់ការសរសេរស្ថិតក្រោម zoew_daily_pickup_cod_dod/ តែប៉ុណ្ណោះ',
            r.writes.every((w) => w.path.indexOf('zoew_daily_pickup_cod_dod/') === 0), r.writes);
    }
    ok('⛔ តួ resetPickupStats() មិនហៅ addRevenueToDailyAndMonthlyRecord',
        !/addRevenueToDailyAndMonthlyRecord/.test(fnSrc['resetPickupStats']));
    ok('⛔ តួ resetPickupStats() មិនប៉ះ isDeducted', !/isDeducted/.test(fnSrc['resetPickupStats']));

    // ៤.៣ ថ្ងៃផ្សេង (custom)
    {
        const r = await runReset({ mode: 'custom', customDate: '2026-08-25', ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('«ថ្ងៃផ្សេង» ➜ សរសេរតែថ្ងៃដែលជ្រើស',
            r.writes.length === 1 && r.writes[0].path.endsWith('/2026-08-25'), r.writes);
    }

    // ៤.៤ «ទាំងអស់» ➜ គ្រប់ថ្ងៃ
    {
        const r = await runReset({ mode: 'all', ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('«ទាំងអស់» ➜ សរសេរគ្រប់ថ្ងៃក្នុង ledger', r.writes.length === 3, r.writes.map((w) => w.path));
        ok('«ទាំងអស់» ➜ គ្រប់ថ្ងៃក្លាយជា 0',
            Object.keys(r.ledger).every((d) => r.ledger[d].packagesPickedUp === 0), r.ledger);
    }

    // ៤.៤ខ ⛔ រយៈថ្ងៃបើក ថ្ងៃចាស់មិនទាន់មក (A695) ៖ «ទាំងអស់» មិនសរសេរ · ថ្ងៃក្នុងរយៈ («ម្សិលមិញ») Reset ធម្មតា
    {
        const r = await runReset({ mode: 'all', window: 'pending', ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('⛔ ថ្ងៃចាស់មិនទាន់មក ➜ «ទាំងអស់» មិនសរសេរ', r.writes.length === 0, r.writes.map((w) => w.path));
        ok('⛔ ថ្ងៃចាស់មិនទាន់មក ➜ ប្រាប់ «មិនទាន់ Sync»', r.toasts.some((t) => String(t).indexOf('មិនទាន់ Sync') !== -1), r.toasts);
        const y = await runReset({ mode: 'yesterday', window: 'pending', ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('រយៈបើក ➜ «ម្សិលមិញ» (ក្នុងរយៈ) Reset ធម្មតា', y.writes.length === 1 && y.writes[0].path.endsWith('/2026-08-26'), y.writes);
    }

    // ៤.៥ កូនសោមិនមែនកាលបរិច្ឆេទ ត្រូវរំលង (កុំសរសេរទៅផ្លូវចម្លែក)
    {
        const dirty = Object.assign({ 'not-a-date': { packagesPickedUp: 9 } }, JSON.parse(JSON.stringify(LEDGER)));
        const r = await runReset({ mode: 'all', ledger: dirty });
        ok('កូនសោដែលមិនមែនជា YYYY-MM-DD ត្រូវរំលង',
            r.writes.every((w) => /\/\d{4}-\d{2}-\d{2}$/.test(w.path)), r.writes.map((w) => w.path));
    }

    // ៤.៦ បោះបង់ confirm ➜ គ្មានការសរសេរ
    {
        const r = await runReset({ mode: 'today', confirmResult: false, ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('បោះបង់ប្រអប់បញ្ជាក់ ➜ គ្មានការសរសេរសោះ', r.writes.length === 0, r.writes);
        ok('បោះបង់ ➜ ledger មិនប្រែ', r.ledger['2026-08-27'].packagesPickedUp === 3, r.ledger);
    }

    // ៤.៧ លេខ 0 រួចហើយ ➜ មិនសរសេរ ហើយប្រាប់ការពិត
    {
        const r = await runReset({ mode: 'today', ledger: { '2026-08-27': { packagesPickedUp: 0, pickedUpPhones: {} } } });
        ok('ថ្ងៃដែល 0 រួចហើយ ➜ គ្មានការសរសេរឥតប្រយោជន៍', r.writes.length === 0, r.writes);
        ok('ថ្ងៃដែល 0 រួចហើយ ➜ toast ព្រមាន មិនមែនជោគជ័យ',
            r.toasts.length === 1 && r.toasts[0].startsWith('⚠️'), r.toasts);
    }

    // ៤.៨ ⛔ ការបរាជ័យមិនត្រូវអះអាងជោគជ័យ
    {
        const r = await runReset({ mode: 'today', failDates: ['2026-08-27'], ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('⛔ transaction បរាជ័យ ➜ គ្មាន toast ជោគជ័យ',
            !r.toasts.some((t) => t.startsWith('✅')), r.toasts);
        ok('transaction បរាជ័យ ➜ toast កំហុស (❌)',
            r.toasts.some((t) => t.startsWith('❌')), r.toasts);
        ok('transaction បរាជ័យ ➜ ledger ក្នុងសតិមិនកុហកថា 0',
            r.ledger['2026-08-27'].packagesPickedUp === 3, r.ledger['2026-08-27']);
        ok('transaction បរាជ័យ ➜ សោ in-flight នៅតែដោះវិញ', r.inFlight === false);
    }
    {
        const r = await runReset({ mode: 'all', failDates: ['2026-08-26'], ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('បរាជ័យខ្លះ ➜ ថ្ងៃដែលជោគជ័យនៅតែចេញ (មិនបោះបង់ក្រុមទាំងមូល)',
            r.ledger['2026-08-27'].packagesPickedUp === 0 && r.ledger['2026-08-25'].packagesPickedUp === 0,
            r.ledger);
        ok('បរាជ័យខ្លះ ➜ ថ្ងៃដែលបរាជ័យមិនត្រូវសម្អាតក្នុងសតិ',
            r.ledger['2026-08-26'].packagesPickedUp === 5, r.ledger['2026-08-26']);
        ok('បរាជ័យខ្លះ ➜ toast ព្រមាន មិនមែនជោគជ័យពេញ',
            r.toasts.some((t) => t.startsWith('⚠️')) && !r.toasts.some((t) => t.startsWith('✅')), r.toasts);
    }

    {
        const r = await runReset({ mode: 'all', unknownDates: ['2026-08-26'], ledger: JSON.parse(JSON.stringify(LEDGER)) });
        const pending = r.toasts[r.toasts.length - 1] || '';
        ok('⛔ Reset មិនច្បាស់ក្រោយថ្ងៃជោគជ័យមួយ ➜ ឈប់មុនថ្ងៃបន្ទាប់ និងរក្សា marker ដើម',
            JSON.stringify(r.writes.map((write) => write.path.split('/').pop())) === '["2026-08-25","2026-08-26"]'
            && r.pendingKeys.length === 1 && !r.inFlight && r.ledger['2026-08-25'].packagesPickedUp === 0
            && r.ledger['2026-08-26'].packagesPickedUp === 5 && r.ledger['2026-08-27'].packagesPickedUp === 3, r);
        ok('⛔ សារផ្នែកជោគជ័យ និង unknown ចាប់ផ្ដើមដោយ ⏳ ហើយរក្សាន័យមិនទាន់ផ្ទៀងផ្ទាត់',
            pending.startsWith('⏳') && pending.includes('មិនទាន់ផ្ទៀងផ្ទាត់') && !pending.startsWith('✅')
            && r.toastKinds[r.toastKinds.length - 1] === 'info', { pending, kinds: r.toastKinds });
        const replay = await runReset({ mode: 'all', ledger: JSON.parse(JSON.stringify(r.ledger)), storage: r.storage });
        ok('⛔ pending marker ដើមក្រោយ restart ➜ មិនបញ្ជូន Reset ថ្មី និងរក្សា evidence',
            replay.writes.length === 0 && JSON.stringify(replay.pendingKeys) === JSON.stringify(r.pendingKeys)
            && replay.toasts.some((message) => message.startsWith('⏳') && message.includes('មិនទាន់ផ្ទៀងផ្ទាត់')), replay);
    }

    // ៤.៩ គ្មានការតភ្ជាប់ ➜ មិនកុហក
    {
        const r = await runReset({ mode: 'today', db: null, dbRefDailyPickup: null, ledger: JSON.parse(JSON.stringify(LEDGER)) });
        ok('គ្មានការតភ្ជាប់ Firebase ➜ គ្មាន toast ជោគជ័យ',
            !r.toasts.some((t) => t.startsWith('✅')), r.toasts);
        ok('គ្មានការតភ្ជាប់ ➜ ledger មិនប្រែ', r.ledger['2026-08-27'].packagesPickedUp === 3);
    }

    // ៤.១០ ⛔ កែលេខទូរស័ព្ទក្រោយ Reset ៖ ផ្ទេរតែ key ដែលនៅរាប់ (existingOnly) ➜ Reset មិនត្រូវរស់ឡើងវិញ
    //       ផ្លូវពិតទាំងមូល ៖ resetPickupStats() ➜ saveEditedPhone() ➜ patchHistoryItemFields() ➜ markPickupBarcodes()
    {
        const PHONE_FNS = ['saveEditedPhone', 'latinDigits', 'normalizeStoredPhone', 'normalizeOneStoredPhone', 'getPickupPhoneKey',
            'collectPickupMarks', 'pickupBarcodeKey', 'barcodeRegistryKey', 'markPickupBarcodes', 'applyPickupMarksInMemory',
            'pickupSetFromRecord', 'applyPickupMarksToSet', 'buildPickupRecordFromSet', 'pickupSetSize', 'tallyPickupPhones',
            'commitPickupMarks', 'notePickupKeyAdds', 'revertPickupMarks', 'reapplyPickupMarks', 'patchHistoryItemFields',
            'transactionDisconnectPending', 'historyPatchErrorIsDisconnect', 'queueHistoryPatchRetry', 'armLateCommit',
            'normalizeBarcodesOf', 'barcodeEntriesOf'];
        const phoneMissing = PHONE_FNS.filter((n) => !sliceFn(n));
        ok('រកឃើញ function ពិតនៃផ្លូវកែលេខទូរស័ព្ទទាំង ' + PHONE_FNS.length, phoneMissing.length === 0, phoneMissing);
        const DAY = '2026-08-27';
        const OLD = '011111111', NEW = '022222222';
        const counted = () => ({ packagesPickedUp: 2, pickedUpPhones: { [OLD]: 2 }, pickedUpBarcodes: { PR1: OLD, PR2: OLD } });
        const parcel = () => ({ id: 'p1', phone: OLD, scanDate: DAY, isClosed: true, closedAt: NOW,
            barcodes: [{ code: 'PR1', isClosed: true, closedAt: NOW }, { code: 'PR2', isClosed: true, closedAt: NOW }] });
        const copy = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
        async function phoneEdit(resetFirst) {
            const store = { zoew_scan_history_cod_dod: { p1: parcel() }, zoew_daily_pickup_cod_dod: { [DAY]: counted() } };
            const at = (p) => p.split('/').filter(Boolean).reduce((c, k) => (c && typeof c === 'object' ? c[k] : undefined), store);
            const put = (p, v) => {
                const parts = p.split('/').filter(Boolean);
                const last = parts.pop();
                let c = store;
                parts.forEach((k) => { if (!c[k] || typeof c[k] !== 'object') c[k] = {}; c = c[k]; });
                if (v === null || v === undefined) delete c[last]; else c[last] = copy(v);
            };
            const fb = {
                ref: (_db, p) => ({ path: p }),
                get: async (ref) => ({ val: () => copy(at(ref.path)) }),
                runTransaction: (ref, fn) => Promise.resolve().then(() => {
                    const next = fn(copy(at(ref.path)));
                    if (next !== undefined) put(ref.path, next);
                    return { committed: next !== undefined, snapshot: { val: () => copy(at(ref.path)) } };
                })
            };
            const { ctx, sandbox } = makeCtx({ mode: 'today', ledger: { [DAY]: counted() }, fb: fb });
            Object.assign(sandbox, {
                dbRefHistory: {}, scanHistory: [parcel()], editingItemId: 'p1',
                fieldValue: () => NEW, setFieldValue: () => {}, closeModal: () => {}, modalIsOpen: () => true,
                uiState: {}, viewState: {},
                updateRecentPhonesList: () => {}, applyCurrentFilter: () => {},
                probeDatabaseLiveness: () => Promise.resolve(null)
            });
            vm.runInContext(pickupRuntime.withoutBindings(['PICKUP_PHONE_KEY_MAX', 'HISTORY_PATCH_RETRY_MAX', 'HISTORY_PATCH_QUEUE_MAX',
                'pendingHistoryPatches', 'txDisconnectResolving', 'txMutationSources', 'PICKUP_KEY_ADD_MAX', 'pickupAddClock', 'pickupKeyLastAdd'].map(sliceConstDecl).join('\n')), ctx);
            PHONE_FNS.filter((n) => phoneMissing.indexOf(n) === -1 && !pickupRuntime.names.has(n)).forEach((n) => vm.runInContext(sliceFn(n), ctx));
            if (resetFirst) await vm.runInContext('resetPickupStats()', ctx);
            const afterReset = copy(at('zoew_daily_pickup_cod_dod/' + DAY));
            const saved = await vm.runInContext('saveEditedPhone()', ctx);
            for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
            return { saved: !!saved, afterReset: afterReset, phone: (at('zoew_scan_history_cod_dod/p1') || {}).phone,
                server: copy(at('zoew_daily_pickup_cod_dod/' + DAY)) || {},
                mem: copy((vm.runInContext('dailyPickupData', ctx) || {})[DAY]) || {} };
        }
        const keysOf = (o) => Object.keys(o || {});
        const reset = await phoneEdit(true);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ Reset ពិតសរសេរ { packagesPickedUp: 0 } មុនការកែលេខ',
            !!reset.afterReset && reset.afterReset.packagesPickedUp === 0 && !keysOf(reset.afterReset.pickedUpBarcodes).length, reset.afterReset);
        ok('លក្ខខណ្ឌចាំបាច់ ៖ លេខថ្មីដល់ server ពិត', reset.saved && reset.phone === NEW, reset);
        ok('⛔ កែលេខក្រោយ Reset ➜ server នៅ 0 (គ្មាន key barcode ឬលេខទូរស័ព្ទរស់ឡើងវិញ)',
            (parseFloat(reset.server.packagesPickedUp) || 0) === 0 && !keysOf(reset.server.pickedUpBarcodes).length
            && !keysOf(reset.server.pickedUpPhones).length, reset.server);
        ok('⛔ កែលេខក្រោយ Reset ➜ សតិក៏នៅ 0', (parseFloat(reset.mem.packagesPickedUp) || 0) === 0
            && !keysOf(reset.mem.pickedUpBarcodes).length, reset.mem);
        const moved = await phoneEdit(false);
        ok('⛔ ទិសផ្ទុយ ៖ គ្មាន Reset ➜ key ដែលរាប់រួចផ្ទេរទៅលេខថ្មី (កញ្ចប់ 2 · អតិថិជន 1)',
            moved.saved && moved.server.packagesPickedUp === 2 && keysOf(moved.server.pickedUpPhones).join() === NEW
            && (moved.server.pickedUpBarcodes || {}).PR1 === NEW && (moved.server.pickedUpBarcodes || {}).PR2 === NEW, moved.server);
    }

    console.log('\n===================================');
    console.log(`ok ${pass}  ·  FAIL ${fail}`);
    if (fail) {
        console.log('❌ ធ្លាក់ ' + fail + ' — ប៊ូតុង Reset ចំនួនយករួច ខុសពីច្បាប់');
        process.exit(1);
    }
    console.log('✅ ជោគជ័យ (' + pass + ')');
    process.exitCode = 0;
})();
