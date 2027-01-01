// ⛔ ថ្នាក់កំហុស ៖ អេក្រង់អះអាងថា «គ្មានទិន្នន័យ» ខណៈការពិតគឺ «ទិន្នន័យមិនទាន់មកដល់»។
//
// នេះជាច្បាប់ដដែលនឹងកំណែ 2.31.7 (អេក្រង់ស្ថិតិរាយ $0.00 ជា «ចំណូល» ខណៈវាស់
// មិនបាន) និងនឹងជួរ ZTO ក្នុង 🩺 ពិនិត្យសុខភាព ៖
//     «ការរាយអ្វីមួយលើអ្វីដែល *មិនបានវាស់* អាក្រក់ជាងការរាយ ❌ ក្លែងក្លាយ
//      ព្រោះវាបញ្ជូនអ្នកប្រើទៅរកមូលហេតុខុស។»
//
// 🔴 វាស់បាន (2026-09-09, tree ដែល checker ១៦០ បៃតងទាំងអស់ · SKIP 0) ៖ ពេល
// listener `dailyRevenue` **មិនទាន់មកដល់** ឬ **ងាប់** ៖
//     dailyRevenueData = {}  ➜  📊 ស្ថិតិប្រចាំថ្ងៃ រាយ «គ្មានទិន្នន័យប្រចាំថ្ងៃទេ»
// ដែលជាអត្ថបទ **ដូចគ្នាបេះបិទ** នឹងករណីដែលអាជីវកម្មពិតជាគ្មានប្រតិបត្តិការ។
// ម្ចាស់ហាងដែលបើក 📊 ខណៈ listener ងាប់ អាន «គ្មានទិន្នន័យ» ➜ សន្និដ្ឋានថា
// **កំណត់ត្រាលុយបាត់**។ ដូចគ្នាសម្រាប់ ៖ ស្ថិតិ ៣ ខែ · របាយការណ៍ខែ ·
// ធុងសំរាម (អ្នកប្រើសម្រេចថាត្រូវស្តារឬអត់) · តារាងប្រវត្តិ (អេក្រង់មេ)។
//
// ⛔ តេស្តនេះរត់ **កូដពិត** របស់អេក្រង់ក្នុង `vm` ជាមួយ DOM ក្លែង រួច **អាន
// អត្ថបទដែលអ្នកប្រើមើលឃើញ** — មិនមែនអះអាងលើឈ្មោះ function ទេ។
// ⛔ ទិសផ្ទុយត្រូវរក្សា ៖ listener រស់ទាំងអស់ + ទិន្នន័យទទេពិត ➜ ត្រូវរាយ
// «គ្មានទិន្នន័យ» ដដែល (បើអត់ ការកែ «និយាយ រង់ចាំ ជានិច្ច» នឹងបៃតង)។
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { reactRuntime, renderedContainer } = require('./react-view');

const ROOT = process.env.EMPTYSTATE_APP_DIR || path.join(__dirname, '../..');
const APP_JS = path.join(ROOT, 'ZoeW', 'app.js');

let pass = 0, fail = 0;
function ok(label, cond, detail) {
    if (cond) { console.log('  ok    ' + label); pass++; }
    else { console.log('  FAIL  ' + label + (detail !== undefined ? '\n        ' + String(detail).slice(0, 400) : '')); fail++; }
}
function scenario(name, fn) {
    console.log('\n=== ' + name + ' ===');
    try { fn(); } catch (e) { ok(name + ' រត់ដល់ចប់', false, (e && e.stack) || e); }
}

if (!fs.existsSync(APP_JS)) {
    console.log('  FAIL  រកមិនឃើញ ' + APP_JS + ' ➜ គ្មានអ្វីត្រូវពិនិត្យ');
    console.log('\n❌ ធ្លាក់ 1');
    process.exit(1);
}
const SRC = fs.readFileSync(APP_JS, 'utf8');

function sliceFn(src, name) {
    let start = src.indexOf('function ' + name + '(');
    if (start === -1) return null;
    if (src.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
    let depth = 0, started = false, i = src.indexOf('{', start);
    for (; i < src.length; i++) {
        if (src[i] === '{') { depth++; started = true; }
        else if (src[i] === '}') { depth--; if (started && depth === 0) { i++; break; } }
    }
    return src.slice(start, i);
}
function readConst(name, fallback) {
    const m = new RegExp('const\\s+' + name + "\\s*=\\s*'([^']*)'").exec(SRC);
    return m ? m[1] : fallback;
}
function readProductConst(name, fallback) {
    const m = new RegExp('const\\s+' + name + '\\s*=\\s*([\\d\\s*]+);').exec(SRC);
    return m ? m[1].split('*').reduce((acc, part) => acc * parseInt(part, 10), 1) : fallback;
}

function readNumConst(name, fallback) {
    const m = new RegExp('const\\s+' + name + '\\s*=\\s*(\\d+)').exec(SRC);
    return m ? parseInt(m[1], 10) : fallback;
}

// ⛔ រកឈ្មោះមិនឃើញ ➜ **stub** មិនមែន exit (បើអត់ ការអះអាងខាងក្រោមត្រូវបិទបាំង)។
const WANT = ['latinDigits', 'searchText', 'sanitizePhoneNumber', 'normalizePhoneDigits', 'phoneNumbersOf', 'phoneQueryDigits', 'everyPartIn', 'phoneHasDigits', 'sanitizeInput', 'ledgerNumber', 'statsMonthOf', 'statsPositive', 'statsMoney',
    'statsCount', 'countPickedUpCustomers', 'uncollectedBarcodeValue', 'uncollectedItemValue',
    'uncollectedValueByDate', 'collectedValueOf', 'collectedMoneyText',
    'collectedRielText', 'monthlyReportRiel', 'buildStatCardItem', 'buildMonthlyReport', 'buildMonthlyReportView',
    'openDailyStatsModal', 'renderDailyStatsView', 'openCollectedStatsModal', 'renderCollectedStatsView', 'renderMonthlyReport',
    'monthlyReportMismatchNote', 'renderHistory', 'renderRecentlyDeleted',
    'buildTrashGroups', 'trashPhoneDigits', 'trashGroupMatchesQuery', 'trashCodeMatchesQuery', 'trashCodesFoundFirst', 'trashFilterOf', 'trashGroupInFilter', 'renderTrashSummary', 'trashGroupRowHtml',
    'trashSummaryCardHtml', 'trashReasonOf', 'trashItemTotals', 'parseTimestampFromId',
    'trashGroupKeyOf', 'trashGroupSignature', 'trashItemCodes', 'trashItemPhone',
    'barcodeEntriesOf', 'formatScanStamp', 'buildHistoryRowContent', 'escapeAttr',
    'buildHistoryRowHtml',
    // ⛔ React ៖ ធុងសំរាមផលិត view model (`trashSummary` · `trashView`) ជំនួស HTML
    'buildTrashSummaryModel', 'buildTrashRowModel',
    'collectedValueIsMeasurable', 'pickupStatsAreMeasurable', 'dbListenerViewIsStale',
    'anyDbListenerViewIsStale', 'viewIsMeasurable', 'emptyViewMessage', 'viewCountText',
    // ⛔ អេក្រង់ទី ៦ និងទី ៧ ៖ របា និងប្រអប់ «ZTO មិនទាន់បិទ» — ពួកវាកើតក្រោយ
    // ច្បាប់នេះ ហើយជុំមុន **stub ពួកវាចោល** ➜ ស្នាមភ្ជាប់គ្មានតេស្តសោះ។
    'barcodeRegistryKey', 'pickupBarcodeKey', 'loadZtoPickupStatusOnce',
    // ⛔ ស្លាក «ខុសទីតាំង» ៖ `buildTrashGroups()` ដាក់ក្រុមតាម `trashDisplayReasonOf()` (ពិត · មិន stub)
    'trashDisplayReasonOf', 'trashItemMisplaced', 'barcodeMisplacedInZto', 'barcodeZtoMisplaced',
    'trashItemSentOut', 'barcodeSentOutInZto', 'barcodeZtoSentOut', 'barcodeZtoLeftKind', 'barcodeReturnedEvidence', 'barcodeReturnBasis', 'trashReturnedEvery',
    'ztoStatusTrashItemCounts', 'trashZtoTerminalDecision', 'barcodeZtoSigned', 'barcodeSignBasis', 'ztoVerdictCandidate', 'resolveZtoPickupSignTime', 'getZtoPickupVerdict', 'ztoImportLegacyValid', 'readDurableZtoImportLegacy', 'collectClosedBarcodesForZtoStatus',
    'hasOpenZtoVerdict', 'ztoStatusPendingList', 'ztoStatusPendingCodes', 'ztoStatusUnmeasuredCount',
    'ztoStatusFeatureConfig', 'ztoSyncModalIsOpen',
    'renderZtoSyncBanner', 'renderZtoSyncModalList'];
const missing = [];
const bodies = WANT.map((n) => {
    const body = sliceFn(SRC, n);
    if (body) return body;
    missing.push(n);
    return 'function ' + n + '() { return undefined; }';
}).join('\n');

const NOT_MEASURABLE = readConst('VIEW_NOT_MEASURABLE_TEXT', '\u0001NO-SUCH-CONST\u0001');

// ⛔ ថេរដែលអេក្រង់អាន ត្រូវយកចេញពី ZoeW/src/** ពិត — កុំចាក់ literal ក្នុង checker
function sliceConstObject(name) {
    const at = SRC.indexOf('const ' + name + ' = {');
    if (at === -1) return 'const ' + name + ' = {};';
    let depth = 0, started = false, i = SRC.indexOf('{', at);
    for (; i < SRC.length; i++) {
        if (SRC[i] === '{') { depth++; started = true; }
        else if (SRC[i] === '}') { depth--; if (started && depth === 0) { i++; break; } }
    }
    return SRC.slice(at, i) + ';';
}
const CONSTS = ['TRASH_REASON_META', 'TRASH_FILTER_META'].map(sliceConstObject)
    .concat(['PHONE_QUERY_PATTERN', 'PHONE_NUMBER_SEPARATORS', 'SPACED_PHONE_MIN_DIGITS'].map((name) => (new RegExp('^ *const ' + name + ' = .*$', 'm').exec(SRC) || [''])[0])).join('\n');

function textOf(html) {
    return String(html === undefined || html === null ? '' : html)
        .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

// ⛔ ZoeW ជា React ៖ អេក្រង់សរសេរ view model ក្នុងឃ្លាំង ហើយ **JSX ពិត** គូរ ➜ «ធាតុផ្ទុក» នីមួយៗគូរ component
//    ដែលឈរលើ id នោះ ពីស្ថានភាពរបស់ sandbox រាល់ការអាន (`react-view.js` ៖ `renderedContainer()`)
const SCREEN_COMPONENTS = {
    dailyStatsContainer: ['src/app/components/stats/StatsCards.tsx', 'DailyStatsCards'],
    collectedStatsContainer: ['src/app/components/stats/StatsCards.tsx', 'CollectedStatsCards'],
    monthlyReportBody: ['src/app/components/reports/MonthlyReportBody.tsx', 'MonthlyReportBody'],
    historyTableBody: ['src/app/components/history/HistoryTableBody.tsx', 'HistoryTableBody'],
    deletedTableBody: ['src/app/components/trash/TrashTableBody.tsx', 'TrashTableBody'],
    trashSummaryBox: ['src/app/components/trash/TrashSummaryBox.tsx', 'TrashSummaryBox'],
    ztoSyncBanner: ['src/app/components/zto/ZtoSyncBanner.tsx', 'ZtoSyncBanner'],
    ztoSyncList: ['src/app/components/zto/ZtoSyncList.tsx', 'ZtoSyncList']
};

function buildSandbox(state) {
    const sandbox = {
        console, queueMicrotask, Set, Map, Array, Object, Math, JSON, String, Number,
        isNaN, parseFloat, parseInt, isFinite, Date,
        scanHistory: state.scanHistory || [],
        deletedItems: state.deletedItems || [],
        dailyRevenueData: state.dailyRevenueData || {},
        dailyPickupData: state.dailyPickupData || {},
        dailyCollectedData: state.dailyCollectedData || {},
        DAILY_COLLECTED_KEEP_DAYS: 7,
        DAILY_COLLECTED_DAY_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
        monthlyRevenueData: state.monthlyRevenueData || {},
        exchangeRateRiel: 4100,
        renderZtoSyncViews() {}, scheduleZtoStatusSweep() {},
        // ⛔ ម៉ូឌុល ZTO ៖ តម្លៃត្រូវអានចេញពី ZoeW/src/** ពិត — កុំចាក់ literal
        RegExp: RegExp,
        ztoPickupStatus: new Map(state.verdicts || []),
        ztoStatusLoaded: true,
        ztoStatusBannerSig: '', ztoStatusModalSig: '',
        ZTO_STATUS_BANNER_CODES: readNumConst('ZTO_STATUS_BANNER_CODES', 3),
        ZTO_STATUS_TTL_MS: readProductConst('ZTO_STATUS_TTL_MS', 12 * 60 * 60 * 1000),
        ZTO_STATUS_STORE_KEY: readConst('ZTO_STATUS_STORE_KEY', 'zoew_zto_pickup_status_v1'),
        appLocalStore: null,
        elapsedSince: (m) => { if (!m) return Infinity; const d = Date.now() - m; return d >= 0 ? d : Infinity; },
        getLookupApiConfig: () => ({ enabled: true, url: 'https://x/.netlify/functions/zto-order-detail?code={barcode}' }),
        lookupApiIsZto: () => true,
        lookupApiIsPalm: () => false,
        deletedSearchQuery: state.query || '',
        expandedTrashGroups: new Set(), trashRowBusy: () => false,
        DELETED_LIST_MAX_ROWS: 200,
        PICKUP_DATE_KEY_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
        MONTHLY_REPORT_MONTH_PATTERN: /^\d{4}-\d{2}$/,
        MONTHLY_REPORT_UNKNOWN: '—',
        MONTHLY_REPORT_MONEY_TOLERANCE: 0.005,
        MONTHLY_REPORT_HEADERS: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
        // ⛔ កូនសោ និងអត្ថបទត្រូវអានចេញពី ZoeW/src/** ពិត — កុំចាក់ literal
        DB_LISTENER_KEY_HISTORY: readConst('DB_LISTENER_KEY_HISTORY', 'history'),
        DB_LISTENER_KEY_DELETED: readConst('DB_LISTENER_KEY_DELETED', 'deleted'),
        DB_LISTENER_KEY_DAILY_REVENUE: readConst('DB_LISTENER_KEY_DAILY_REVENUE', 'dailyRevenue'),
        DB_LISTENER_KEY_DAILY_PICKUP: readConst('DB_LISTENER_KEY_DAILY_PICKUP', 'dailyPickup'),
        DB_LISTENER_KEY_MONTHLY_REVENUE: readConst('DB_LISTENER_KEY_MONTHLY_REVENUE', 'monthlyRevenue'),
        DB_LISTENER_KEY_DAILY_COLLECTED: readConst('DB_LISTENER_KEY_DAILY_COLLECTED', 'dailyCollected'),
        VIEW_NOT_MEASURABLE_TEXT: NOT_MEASURABLE,
        VIEW_NOT_MEASURABLE_NOTICE: '⏳ ' + NOT_MEASURABLE,
        VIEW_UNKNOWN_VALUE: readConst('VIEW_UNKNOWN_VALUE', '\u0001NO-SUCH-CONST\u0001'),
        isDatabaseInitialized: state.opened !== false,
        dbListenerPendingPaths: new Set(state.pending || []),
        dbListenerFailedPaths: new Set(state.failed || []), dbListenerReportedFailures: new Set(),
        monthlyReportMonth: state.month || '2026-09',
        getFormattedDate: () => '2026-09-09',
        getServerNow: () => Date.parse('2026-09-09T03:00:00Z'),
        openModalHelper: () => {},
        refreshShopDeviceDirectory: () => Promise.resolve(false),
        scheduleZtoFinalMarks: () => {},
        ztoReturnedEvidence: new Map(),
        document: { getElementById: () => null }
    };
    for (const name of ['ZTO_SYNC_VIEW_KEYS', 'STATS_DAILY_VIEW_KEYS', 'STATS_COLLECTED_VIEW_KEYS']) {
        const m = new RegExp('const\\s+' + name + '\\s*=\\s*\\[([^\\]]*)\\]').exec(SRC);
        sandbox[name] = m ? m[1].split(',').map((x) => x.trim()).filter(Boolean).map((id) => sandbox[id]) : null;
    }
    vm.createContext(sandbox);
    vm.runInContext(require('./react-view').moduleRuntime(ROOT, SRC, ['src/domain/barcode-key.ts', 'src/domain/scan-protocol.ts', 'src/services/row-operation-lock.ts']).code, sandbox);
    vm.runInContext(reactRuntime(SRC, { exclude: WANT, context: sandbox }), sandbox);
    // រយៈបើក ថ្ងៃចាស់មកដល់រួច ('ready') ៖ checker នេះវាស់ listener ព្យួរ/ងាប់ · ពេលថ្ងៃចាស់មិនទាន់មក អេក្រង់បង្ហាញ `dailyArchiveNote()` ➜ `daily-window.test.ts`
    vm.runInContext(require('./react-view').dailyWindowRuntime(SRC, { exclude: WANT, context: sandbox, window: 'ready' }), sandbox);
    vm.runInContext(CONSTS + '\n' + bodies, sandbox);
    sandbox.__containers = {};
    for (const [id, [rel, name]] of Object.entries(SCREEN_COMPONENTS)) {
        sandbox.__containers[id] = renderedContainer(ROOT, sandbox, rel, name);
    }
    // ⛔ កំណត់ចំណាំរបស់ប្រអប់ ZTO ជា `viewState.ztoSyncModalNote` (`ZtoSyncModal.tsx` គូរវាជាអត្ថបទ `<p>`)
    Object.defineProperty(sandbox.__containers, 'ztoSyncModalNote', {
        get: () => ({ innerText: vm.runInContext('viewState.ztoSyncModalNote', sandbox) })
    });
    return sandbox;
}

// អេក្រង់ទាំង ៥ ដែលអះអាង «គ្មានទិន្នន័យ» ៖ ឈ្មោះ · របៀបរត់ · កន្លែងអាន
const SCREENS = [
    { name: '📊 ស្ថិតិប្រចាំថ្ងៃ', run: (s) => s.openDailyStatsModal(), read: 'dailyStatsContainer',
        breaks: ['dailyRevenue', 'history', 'deleted'] },
    // ⛔ អេក្រង់ទី ៨ (2.34.0) ៖ «💵 ចំណូលប្រចាំថ្ងៃ» — វាអានប្រភព **ផ្សេង**
    // (`zoew_daily_collected_cod_dod`) ➜ «មិនទាន់មានកញ្ចប់ណាបិទ យក» ជា
    // **ការអះអាងអំពីអាជីវកម្ម** ដដែល ➜ ត្រូវមានច្រកទ្វារផ្ទាល់ខ្លួន។
    { name: '💵 ចំណូលប្រចាំថ្ងៃ', run: (s) => s.openCollectedStatsModal(), read: 'collectedStatsContainer',
        breaks: ['dailyCollected'] },
    { name: '📊 របាយការណ៍ខែ', run: (s) => vm.runInContext("uiState.modalDisplay = { monthlyReportModal: 'flex' }; renderMonthlyReport();", s), read: 'monthlyReportBody',
        breaks: ['dailyRevenue', 'history', 'deleted'] },
    { name: '🗑️ ធុងសំរាម', run: (s) => s.renderRecentlyDeleted(), read: 'deletedTableBody',
        breaks: ['deleted'] },
    { name: '📦 តារាងប្រវត្តិ', run: (s) => s.renderHistory(s.scanHistory), read: 'historyTableBody',
        breaks: ['history'] },
    // ⛔ អេក្រង់ទី ៦ ៖ ប្រអប់ «ZTO មិនទាន់បិទ» — រូបមន្តអានប្រភព **២**
    // (`scanHistory` និង `deletedItems`) ➜ ច្រកទ្វារត្រូវគ្រប **២** ដែរ។
    { name: '🔄 ប្រអប់ ZTO មិនទាន់បិទ', run: (s) => s.renderZtoSyncModalList(), read: 'ztoSyncList',
        breaks: ['history', 'deleted'] }
];

// ⛔ សាលក្រម ZTO រស់ក្នុង localStorage ➜ វា **រស់រាន reload** ខណៈទិដ្ឋភាព
// Firebase មិនទាន់មកដល់ ➜ នោះជាលក្ខខណ្ឌដែលបង្កើតការអះអាង «✅ គ្មានកញ្ចប់ណា…»
// ខណៈការពិតគឺ «មិនទាន់ដឹង»។ រាល់សេណារីយ៉ូត្រូវចាប់ផ្តើមពីសាលក្រមទាំងនេះ។
const ZTO_VERDICTS = [['AAA111', { closed: false, at: Date.now() - 5000 }],
    ['BBB222', { closed: false, at: Date.now() - 5000 }]];
const ZTO_CLOSED_ITEM = { id: 'z1', phone: '011222333', scanDate: '2026-09-09',
    barcodes: [{ code: 'AAA111', cod: 10, dod: 0, isClosed: true,
        closedAt: Date.now() - 1000, isDeducted: false }] };
const ZTO_TRASHED_ITEM = { id: 'z2', phone: '012999888', scanDate: '2026-09-09',
    trashReason: 'pickup', isFromDeletion: true, deletedAt: Date.now() - 60000,
    barcodes: [{ code: 'BBB222', cod: 5, dod: 0, isClosed: true,
        closedAt: Date.now() - 70000, isDeducted: false }] };

const LIVE_ITEM = [{ id: 'a', scanDate: '2026-09-09', phone: '011', barcodes: [
    { code: 'A1', cod: 10, dod: 0, isClosed: false, isDeducted: false }] }];

function screenText(screen, state) {
    const sandbox = buildSandbox(Object.assign({ verdicts: ZTO_VERDICTS }, state));
    screen.run(sandbox);
    return textOf(sandbox.__containers[screen.read].innerHTML);
}

// ------------------------------------------------------------------
scenario('លក្ខខណ្ឌចាំបាច់៖ កូដពិតត្រូវរកឃើញ (បើ stub ➜ ការវាស់ខាងក្រោមទទេ)', () => {
    ok('⛔ ជាន់អប្បបរមា៖ រក function ពិតបានយ៉ាងតិច 40',
        WANT.length - missing.length >= 40, 'បាត់៖ ' + missing.join(', '));
    ok('អេក្រង់ទាំងអស់ និងច្រកទ្វារមានក្នុង ZoeW/src/** ពិត',
        ['openDailyStatsModal', 'openCollectedStatsModal', 'renderMonthlyReport',
            'buildMonthlyReportView', 'renderRecentlyDeleted', 'renderHistory', 'dbListenerViewIsStale',
            'renderZtoSyncModalList', 'renderZtoSyncBanner']
            .every((n) => missing.indexOf(n) === -1), 'បាត់៖ ' + missing.join(', '));
    ok('⛔ អត្ថបទ «វាស់មិនបាន» ត្រូវអានចេញពីថេរក្នុង ZoeW/src/** ពិត',
        NOT_MEASURABLE.length >= 8 && SRC.indexOf(NOT_MEASURABLE) !== -1, NOT_MEASURABLE);
});

// ------------------------------------------------------------------
// ⛔ ទិសផ្ទុយ ៖ គ្រប់ listener រស់ + ទិន្នន័យទទេពិត ➜ ត្រូវរាយ «គ្មានទិន្នន័យ»
scenario('⛔ ទិសផ្ទុយ៖ listener រស់ + ទទេពិត ➜ សារ «គ្មានទិន្នន័យ» ត្រូវនៅដដែល', () => {
    SCREENS.forEach((screen) => {
        const text = screenText(screen, { pending: [], failed: [] });
        ok(screen.name + ' ➜ រាយ «គ្មានទិន្នន័យ» មិនមែន «វាស់មិនបាន»',
            text.length > 0 && text.indexOf(NOT_MEASURABLE) === -1, text);
    });
});

// ------------------------------------------------------------------
// ⛔ ជាន់អប្បបរមា ៖ អេក្រង់ត្រូវ *ពិតជា* បង្ហាញអ្វីមួយក្នុងករណីទទេ
scenario('ជាន់អប្បបរមា៖ ករណីទទេត្រូវផលិតអត្ថបទពិត (មិនមែនទទេស្អាត)', () => {
    let produced = 0;
    SCREENS.forEach((screen) => {
        if (screenText(screen, { pending: [], failed: [] }).length >= 5) produced++;
    });
    ok('អេក្រង់ទាំងអស់ផលិតសារករណីទទេ', produced === SCREENS.length,
        'produced=' + produced + '/' + SCREENS.length);
});

// ------------------------------------------------------------------
// ថ្នាក់កំហុសពិត ៖ listener មិនទាន់មកដល់ (pending) ➜ មិនត្រូវអះអាង «គ្មានទិន្នន័យ»
scenario('⛔ listener មិនទាន់មកដល់ (pending) ➜ ត្រូវរាយ «វាស់មិនបាន»', () => {
    SCREENS.forEach((screen) => {
        screen.breaks.forEach((key) => {
            const text = screenText(screen, { pending: [key], failed: [], scanHistory: [] });
            ok(screen.name + ' · ' + key + ' pending ➜ មិនអះអាង «គ្មានទិន្នន័យ»',
                text.indexOf(NOT_MEASURABLE) !== -1, text);
        });
    });
});

// ------------------------------------------------------------------
// ថ្នាក់កំហុសពិត (A895) ៖ គណនីមិនទាន់បើករួច ➜ គ្មាន listener ណាភ្ជាប់ ដូច្នេះគ្មាន pending គ្មាន failed
// ក៏នៅតែមិនទាន់ដឹងអ្វីទាំងអស់ — រួមទាំងការស្វែងរកក្នុងធុងសំរាម
scenario('⛔ ទិន្នន័យមិនទាន់បើក (គណនីកំពុងមក) ➜ ត្រូវរាយ «វាស់មិនបាន»', () => {
    SCREENS.forEach((screen) => {
        const text = screenText(screen, { opened: false, pending: [], failed: [], scanHistory: [] });
        ok(screen.name + ' · មុនទិន្នន័យបើក ➜ មិនអះអាង «គ្មានទិន្នន័យ»', text.indexOf(NOT_MEASURABLE) !== -1, text);
    });
    const searched = screenText(SCREENS[3], { opened: false, pending: [], failed: [], query: 'zzz' });
    ok('🗑️ ស្វែងរកក្នុងធុងសំរាម មុនទិន្នន័យបើក ➜ មិនអះអាង «រកមិនឃើញ»', searched.indexOf(NOT_MEASURABLE) !== -1, searched);
    const waiting = screenText(SCREENS[3], { pending: ['deleted'], failed: [], query: 'zzz' });
    ok('🗑️ ស្វែងរកក្នុងធុងសំរាម ពេលធុងសំរាមកំពុងទាញ ➜ មិនអះអាង «រកមិនឃើញ»', waiting.indexOf(NOT_MEASURABLE) !== -1, waiting);
});

// ------------------------------------------------------------------
// ថ្នាក់កំហុសពិត ៖ listener ងាប់ (failed) ➜ មិនត្រូវអះអាង «គ្មានទិន្នន័យ»
scenario('⛔ listener ងាប់ (failed) ➜ ត្រូវរាយ «វាស់មិនបាន»', () => {
    SCREENS.forEach((screen) => {
        screen.breaks.forEach((key) => {
            const text = screenText(screen, { pending: [], failed: [key], scanHistory: [] });
            ok(screen.name + ' · ' + key + ' failed ➜ មិនអះអាង «គ្មានទិន្នន័យ»',
                text.indexOf(NOT_MEASURABLE) !== -1, text);
        });
    });
});

// ------------------------------------------------------------------
// ⛔ ទិសផ្ទុយទី ២ ៖ ការស្វែងរកក្នុងធុងសំរាមដែល *រកមិនឃើញ* មិនមែនការវាស់មិនបាន
scenario('⛔ ទិសផ្ទុយ៖ តម្រងស្វែងរកធុងសំរាមរកមិនឃើញ ➜ សារ «រកមិនឃើញ» ដដែល', () => {
    const text = screenText(SCREENS[3], { pending: [], failed: [], query: 'zzz',
        deletedItems: [{ id: 'd1', scanDate: '2026-09-09', phone: '011', trashReason: 'remove',
            barcodes: [{ code: 'B1', cod: 1, dod: 0, isDeducted: true }] }] });
    ok('ធុងសំរាមមានធាតុ តែតម្រងមិនត្រូវ ➜ «រកមិនឃើញ» មិនមែន «វាស់មិនបាន»',
        text.length > 0 && text.indexOf(NOT_MEASURABLE) === -1, text);
});

// ------------------------------------------------------------------
// ⛔ listener ងាប់ តែមានទិន្នន័យបង្ហាញ ➜ បញ្ជីត្រូវបង្ហាញធម្មតា (មិនលាក់)
scenario('⛔ ទិសផ្ទុយ៖ listener ងាប់ តែបញ្ជីមិនទទេ ➜ បង្ហាញជួរដេកធម្មតា', () => {
    const sandbox = buildSandbox({ pending: [], failed: ['history'], scanHistory: LIVE_ITEM });
    sandbox.renderHistory(sandbox.scanHistory);
    const text = textOf(sandbox.__containers.historyTableBody.innerHTML);
    ok('ប្រវត្តិមានជួរដេក ➜ មិនត្រូវជំនួសដោយសារ «វាស់មិនបាន»',
        text.indexOf(NOT_MEASURABLE) === -1, text);
});

// ------------------------------------------------------------------
// 🔴 ថ្នាក់កំហុសពិត (វាស់បាន 2026-09-11, tree ដែល checker ១៦៦ បៃតង · SKIP 0) ៖
// របា និងប្រអប់ «ZTO មិនទាន់បិទ» អានប្រភព **២** (`scanHistory` ·
// `deletedItems`) តែមាន **ច្រកទ្វារ ០** ➜
//   listener ងាប់ទាំង ២ ➜ ប្រអប់រាយ «✅ គ្មានកញ្ចប់ណាដែល ZTO មិនទាន់បិទទេ»
//   `deleted` ងាប់ម្នាក់ឯង  ➜ របារាយ «1 កញ្ចប់» ខណៈការពិតគឺ «2»
// អ្នកប្រើអាន ✅ ➜ មិនបើក Palm ➜ កញ្ចប់នៅតែបើកក្នុង ZTO។
// ⛔ នេះជាច្បាប់ «✅ ក៏ត្រូវវាស់ដែរ» ដដែលនឹងជួរ ZTO ក្នុង 🩺 ពិនិត្យសុខភាព។
function ztoBannerText(state) {
    const sandbox = buildSandbox(Object.assign({ verdicts: ZTO_VERDICTS }, state));
    sandbox.renderZtoSyncBanner();
    return textOf(sandbox.__containers.ztoSyncBanner.innerHTML);
}
const ZTO_BOTH_LIVE = { scanHistory: [ZTO_CLOSED_ITEM], deletedItems: [ZTO_TRASHED_ITEM] };

scenario('⛔ server terminal decision មិនត្រូវក្លាយជាការរំលឹកមិនទាន់បិទ', () => {
    for (const decision of ['signed', 'returned']) {
        const sandbox = buildSandbox({ verdicts: ZTO_VERDICTS, pending: [], failed: [],
            scanHistory: [ZTO_CLOSED_ITEM], deletedItems: [{ ...ZTO_TRASHED_ITEM, ztoTerminalDecision: decision }] });
        const pending = sandbox.collectClosedBarcodesForZtoStatus();
        sandbox.renderZtoSyncBanner();
        const text = textOf(sandbox.__containers.ztoSyncBanner.innerHTML);
        ok('terminal ' + decision + ' ➜ រំលឹកតែ barcode ដែលនៅមិនទាន់បិទពិត',
            pending.length === 1 && pending[0].code === 'AAA111'
            && text.includes('AAA111') && !text.includes('BBB222') && !text.includes(NOT_MEASURABLE), text);
    }
});

scenario('⛔ របា ZTO ៖ លេខត្រូវនិយាយការពិត ពេលទិដ្ឋភាពមិនពេញ', () => {
    const live = ztoBannerText(Object.assign({ pending: [], failed: [] }, ZTO_BOTH_LIVE));
    ok('ជាន់អប្បបរមា៖ listener រស់ទាំង ២ ➜ របារាប់ ២ កញ្ចប់ពិត',
        live.indexOf('2') !== -1 && live.indexOf('AAA111') !== -1
        && live.indexOf('BBB222') !== -1, live);
    ok('⛔ ទិសផ្ទុយ៖ listener រស់ ➜ របាមិនត្រូវរាយ «វាស់មិនបាន»',
        live.indexOf(NOT_MEASURABLE) === -1, live);
    [['history', 'pending'], ['deleted', 'pending'],
        ['history', 'failed'], ['deleted', 'failed']].forEach((pair) => {
        const state = Object.assign({ pending: [], failed: [] }, ZTO_BOTH_LIVE);
        state[pair[1]] = [pair[0]];
        if (pair[0] === 'history') state.scanHistory = [];
        else state.deletedItems = [];
        const text = ztoBannerText(state);
        ok('របា · ' + pair[0] + ' ' + pair[1] + ' ➜ លេខខ្វះត្រូវមានសញ្ញា «វាស់មិនបាន»',
            text.length === 0 || text.indexOf(NOT_MEASURABLE) !== -1, text);
    });
});

scenario('⛔ ប្រអប់ ZTO ៖ កំណត់ចំណាំ (note) ក៏ជាការអះអាងដែរ', () => {
    const build = (state) => {
        const sandbox = buildSandbox(Object.assign({ verdicts: ZTO_VERDICTS }, state));
        sandbox.renderZtoSyncModalList();
        return String(sandbox.__containers.ztoSyncModalNote.innerText || '');
    };
    const live = build({ pending: [], failed: [] });
    ok('⛔ ទិសផ្ទុយ៖ listener រស់ + ទទេពិត ➜ «ត្រូវគ្នានឹង ZTO ទាំងអស់» ដដែល',
        live.length > 0 && live.indexOf(NOT_MEASURABLE) === -1, live);
    ['history', 'deleted'].forEach((key) => {
        const p = build({ pending: [key], failed: [] });
        ok('note · ' + key + ' pending ➜ មិនអះអាង «ត្រូវគ្នាទាំងអស់»',
            p.indexOf(NOT_MEASURABLE) !== -1, p);
        const f = build({ pending: [], failed: [key] });
        ok('note · ' + key + ' failed ➜ មិនអះអាង «ត្រូវគ្នាទាំងអស់»',
            f.indexOf(NOT_MEASURABLE) !== -1, f);
    });
    // 🔴 សាខា **ដែលមានធាតុ** ជាសាខាដាច់ដោយឡែក ៖ សេណារីយ៉ូខាងលើរត់លើបញ្ជីទទេ
    // ជានិច្ច ➜ វាមិនដែលដាក់ប្រព័ន្ធក្នុងស្ថានភាពដែលសាខានោះទប់សោះ។
    // (វាស់បាន ៖ mutation ដែលដកការអះអាងចេញពីសាខានោះ **រស់រាន** មុនការបន្ថែមនេះ។)
    const partial = build({ pending: [], failed: ['deleted'],
        scanHistory: [ZTO_CLOSED_ITEM], deletedItems: [] });
    ok('⛔ note · មានធាតុ + `deleted` ងាប់ ➜ ត្រូវប្រាប់ថាទិដ្ឋភាពមិនពេញ',
        partial.indexOf('AAA111') === -1 && partial.indexOf(NOT_MEASURABLE) !== -1, partial);
    const fullLive = build({ pending: [], failed: [],
        scanHistory: [ZTO_CLOSED_ITEM], deletedItems: [ZTO_TRASHED_ITEM] });
    ok('⛔ ទិសផ្ទុយ៖ មានធាតុ + listener រស់ ➜ note មិនមានសញ្ញា «វាស់មិនបាន»',
        fullLive.length > 0 && fullLive.indexOf(NOT_MEASURABLE) === -1, fullLive);
});

// ------------------------------------------------------------------
// 🔴 cache នៃការគូរ ៖ របា និងប្រអប់ចងចាំ signature ➜ **ការគូរទី ២ ត្រូវរំលង**
// បើ signature មិនប្រែ។ ដូច្នេះការដាក់សញ្ញា «វាស់មិនបាន» ចូលអត្ថបទ **មិន
// គ្រប់គ្រាន់** ៖ បើភាពមិនពេញនៃទិដ្ឋភាពមិនចូល signature ផង នោះទិដ្ឋភាព
// ដែល *ក្លាយជា* មិនពេញ (listener ងាប់ក្រោយ) នឹងរក្សាអត្ថបទចាស់រហូត។
// (វាស់បាន 2026-09-11 ៖ mutation «ដក stale ចេញពី signature របស់របា»
//  **រស់រាន** លើការអះអាងអត្ថបទតែម្យ៉ាង។)
scenario('⛔ cache ៖ ទិដ្ឋភាពដែលក្លាយជាមិនពេញ ត្រូវគូរឡើងវិញ', () => {
    const sandbox = buildSandbox({ verdicts: ZTO_VERDICTS,
        pending: [], failed: [], scanHistory: [ZTO_CLOSED_ITEM], deletedItems: [] });
    sandbox.renderZtoSyncBanner();
    const before = textOf(sandbox.__containers.ztoSyncBanner.innerHTML);
    ok('ជាន់អប្បបរមា៖ ការគូរទី ១ ផលិតរបាពិត',
        before.indexOf('AAA111') !== -1 && before.indexOf(NOT_MEASURABLE) === -1, before);
    // listener ងាប់ក្រោយមក — **បញ្ជីមិនប្រែ** ➜ មានតែ `stale` ដែលប្រែ
    sandbox.dbListenerFailedPaths.add(sandbox.DB_LISTENER_KEY_DELETED);
    sandbox.renderZtoSyncBanner();
    const after = textOf(sandbox.__containers.ztoSyncBanner.innerHTML);
    ok('⛔ របាត្រូវគូរឡើងវិញ ➜ សញ្ញា «វាស់មិនបាន» លេចចេញ',
        after.indexOf(NOT_MEASURABLE) !== -1, after);
    // ⛔ ទិសផ្ទុយ ៖ ត្រឡប់ទៅរស់វិញ ➜ សញ្ញាត្រូវ **បាត់**
    sandbox.dbListenerFailedPaths.delete(sandbox.DB_LISTENER_KEY_DELETED);
    sandbox.renderZtoSyncBanner();
    const back = textOf(sandbox.__containers.ztoSyncBanner.innerHTML);
    ok('⛔ ទិសផ្ទុយ៖ listener ត្រឡប់មករស់ ➜ សញ្ញាត្រូវបាត់វិញ',
        back.indexOf(NOT_MEASURABLE) === -1 && back.indexOf('AAA111') !== -1, back);
});

// ⛔ ច្រកទ្វារត្រូវ **ដេរីវេ** ពីបញ្ជីកូនសោតែមួយ មិនមែនចាក់ literal ២ ខាង
scenario('⛔ ច្រកទ្វារ ZTO ត្រូវគ្របប្រភពទាំង ២ របស់រូបមន្ត', () => {
    const keys = /const\s+ZTO_SYNC_VIEW_KEYS\s*=\s*\[([^\]]*)\]/.exec(SRC);
    ok('⛔ `ZTO_SYNC_VIEW_KEYS` មានក្នុង ZoeW/src/** ពិត', !!keys, keys && keys[1]);
    if (keys) {
        ok('⛔ វាគ្រប DB_LISTENER_KEY_HISTORY និង DB_LISTENER_KEY_DELETED',
            keys[1].indexOf('DB_LISTENER_KEY_HISTORY') !== -1
            && keys[1].indexOf('DB_LISTENER_KEY_DELETED') !== -1, keys[1]);
    }
    // ⛔ សារ toast របស់ការចុច 🔄 ជាការអះអាងទី ៣ នៃថ្នាក់ដដែល
    const recheck = /async function recheckZtoPickupStatus[\s\S]*?\n    \}/.exec(SRC);
    ok('⛔ ជាន់អប្បបរមា៖ រក `recheckZtoPickupStatus` ឃើញ', !!recheck);
    if (recheck) {
        ok('⛔ toast «ត្រូវគ្នានឹង ZTO ទាំងអស់» ត្រូវឆ្លងកាត់ `emptyViewMessage`',
            /emptyViewMessage\(\s*ZTO_SYNC_VIEW_KEYS/.test(recheck[0]), recheck[0].slice(-400));
    }
});

// ⛔ cache នៃការគូរមិនត្រូវបង្កកអត្ថបទចាស់ (ច្បាប់ដដែលនឹង 2.31.10 ៖ `waiting`
// ត្រូវចូល signature) — ឥឡូវ **ភាពមិនពេញនៃទិដ្ឋភាព** និង **meta ដែលគូរពិត**
// (លេខទូរស័ព្ទ · Locker) ក៏ត្រូវចូលដែរ បើមិនដូច្នេះការប្តូរពីឧបករណ៍ផ្សេង
// មិនដែលលេចលើអេក្រង់ទេ។
scenario('⛔ signature របស់ប្រអប់ត្រូវគ្រប់អ្វីដែលវាគូរ', () => {
    const body = /function renderZtoSyncModalList[\s\S]*?\n    \}/.exec(SRC);
    ok('⛔ ជាន់អប្បបរមា៖ រក `renderZtoSyncModalList` ឃើញ', !!body);
    if (!body) return;
    const sig = /const signature = ([^;]+);/.exec(body[0]);
    ok('⛔ រក signature ឃើញ', !!sig, sig && sig[1]);
    if (!sig) return;
    ['waiting', 'stale', 'phone', 'locker'].forEach((part) => {
        ok('signature ផ្ទុក «' + part + '»', sig[1].indexOf(part) !== -1, sig[1]);
    });
});

console.log('');
if (fail) { console.log('❌ ធ្លាក់ ' + fail + ' / ok ' + pass); process.exit(1); }
console.log('✅ ជោគជ័យ ' + pass);
process.exitCode = 0;
