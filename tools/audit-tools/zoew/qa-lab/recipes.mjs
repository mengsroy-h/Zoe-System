// Temporary QA lab: opens every dialog of the app with long, realistic, fake content. Never merged.
import { bigSeed, dayKey } from './kit.mjs';
export const PIN = '482951';
export function heavySeed() {
    const now = Date.now(); const s = bigSeed(60); const today = dayKey(now); const H = s.zoew_scan_history_cod_dod;
    const b = (code, cod, dod, extra = {}) => ({ code, cod, dod, locker: 'A1', isClosed: false, isDeducted: false, isFromDeletion: false, createdAt: now - 3600000, time: `09:00:00 (${today})`, ...extra });
    const put = (id, phone, codes, extra = {}) => { const cod = codes.reduce((n, x) => n + x.cod, 0), dod = codes.reduce((n, x) => n + x.dod, 0); H[id] = { id, phone, cod, dod, price: cod + dod, count: codes.length, isClosed: codes.every((x) => x.isClosed), isCalled: false, barcodes: codes, time: `09:10:00 (${today})`, scanDate: today, createdAt: now - 60000, ...extra }; codes.forEach((x) => { s.zoew_barcode_registry[x.code] = id; }); };
    put('L1', '+855 96 123 4567 890', Array.from({ length: 30 }, (_, i) => b('SPXKH0277100' + String(10000 + i), 1234.56, 987.65, { locker: 'VIP-ROOM-0' + (i % 9), isClosed: i % 4 === 0, ...(i % 4 === 0 ? { closedAt: now - 60000 } : {}) })), { callMark: 'no-answer', callMarkTime: now - 60000 });
    put('L2', 'គ្មានលេខ', [b('ZTO-VERY-LONG-BARCODE-0123456789-ABCDEFGH', 99999.99, 0)]);
    put('L3', '0123456789012345', [b('771000099001', 0, 0, { locker: '' })], { callMark: 'wrong-number', callMarkTime: now - 60000 });
    const T = s.zoew_recently_deleted_cod_dod; const reasons = ['remove', 'delete', 'pickup', 'returned'];
    for (let i = 0; i < 45; i++) { const r = reasons[i % 4]; const id = 't' + i; T[id] = { id, phone: i % 7 ? '01' + String(5000000 + i * 311) : 'គ្មានលេខ', cod: 5.5, dod: i % 3, price: 5.5 + i % 3, count: 1 + i % 3, isClosed: r === 'pickup', trashReason: r, isDeducted: r === 'remove' || r === 'returned', isFromDeletion: r === 'delete' || r === 'pickup', deletedAt: now - i * 5400000,
        barcodes: Array.from({ length: 1 + i % 3 }, (_, k) => b('TR' + String(77000000 + i * 10 + k), 5.5, i % 3, { isDeducted: r === 'remove' || r === 'returned' })), time: `07:00:00 (${today})`, scanDate: today, createdAt: now - 8 * 3600000 - i * 5400000 }; }
    for (let i = 0; i < 80; i++) { const d = dayKey(now - i * 86400000); s.zoew_daily_revenue_cod_dod[d] = { codDollar: 1234.5 + i, dodDollar: 98.75 + i, totalPackages: 120 + i, totalCount: 120 + i }; }
    for (const [m, n] of [[0, 1], [31, 2], [62, 3], [93, 4]]) s.zoew_monthly_revenue_cod_dod[dayKey(now - m * 86400000).slice(0, 7)] = { codDollar: 123456.78 * n, dodDollar: 9876.54 * n, totalPackages: 12345 * n, totalCount: 12345 * n };
    for (let i = 0; i < 7; i++) { const d = dayKey(now - i * 86400000); s.zoew_daily_collected_cod_dod[d] = Object.fromEntries(Array.from({ length: 12 }, (_, k) => ['CL' + i + 'x' + k, { c: 25.5 + k, d: k % 3, p: 1, by: k % 4 ? 'web-device-' + (k % 4) + 'abcd' : undefined }])); }
    return s;
}
const show = (p, id) => p.evaluate((i) => window.openModalHelper(i), id);
// every entry: [dialog id, how a person gets there]
export const RECIPES = [
    ['pinSetupModal', (p) => p.evaluate(() => { window.localStorage.removeItem('zoew_security_pin_hash'); window.requestPinBeforeConfig(null, 'sheetImport'); })],
    ['pinModal', (p) => p.evaluate(() => { window.localStorage.setItem('zoew_security_pin_hash', 'pbkdf2$1$aa$bb'); window.requestPinBeforeConfig(null, 'sheetImport'); })],
    ['changePinModal', (p) => p.evaluate(() => { if (!window.localStorage.getItem('zoew_security_pin_hash')) window.localStorage.setItem('zoew_security_pin_hash', 'pbkdf2$1$aa$bb'); window.openChangePinModal('482951'); })],
    ['configModal', (p) => p.evaluate(() => window.openConfigModal())],
    ['configModal:manual', (p) => p.evaluate(() => { window.openConfigModal(); window.toggleConfigManual(); })],
    ['configQrScanModal', (p) => show(p, 'configQrScanModal')],
    ['lookupApiConfigModal', (p) => p.evaluate(() => window.openLookupApiConfigModal())],
    ['sheetImportModal', (p) => p.evaluate(() => window.openSheetImportModal())],
    ['exchangeRateModal', (p) => p.evaluate(() => window.openExchangeRateModal())],
    ['loginModal', (p) => p.evaluate(() => window.showLoginModalWithPrefill())],
    ['manualAdjustModal', async (p) => { await p.evaluate(() => window.openManualAdjustModal()); if (!await p.evaluate(() => window.modalIsOpen('manualAdjustModal'))) await show(p, 'manualAdjustModal'); }],
    ['phoneModal', (p) => p.evaluate(() => { window.switchAppPage('entry'); window.triggerScanAction('SPXKH027710099999999'); })],
    ['scanRemoveModal', (p) => p.evaluate(() => { window.showScannedRemovalPreview({ itemId: 'L1', code: 'SPXKH027710010001', item: window.scanHistory.find((r) => r.id === 'L1') }); window.openModalHelper('scanRemoveModal'); })],
    ['ztoSyncModal', (p) => show(p, 'ztoSyncModal')],
    ['ztoPalmSignModal', (p) => p.evaluate(() => { const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        const codes = ['SPXKH027710010001', 'SPXKH027710010002', 'SPXKH027710010003', 'ZTO-VERY-LONG-BARCODE-0123456789-ABCDEFGH'];
        Object.assign(window.palmSignState, { itemId: 'L1', codes, itemOf: { 'ZTO-VERY-LONG-BARCODE-0123456789-ABCDEFGH': 'L2' }, checked: { [codes[0]]: true, [codes[1]]: true, [codes[2]]: true, [codes[3]]: true }, photos: { [codes[0]]: px, [codes[1]]: px }, checking: false, busy: false, signMan: 'អតិថិជនឈ្មោះវែងណាស់ សុខសប្បាយ',
            problemScans: { [codes[2]]: { action: '11', time: '2026-12-23 09:00:00', message: 'អ្នកទទួលមិនលើកទូរស័ព្ទ ហើយស្នើប្ដូរថ្ងៃទៅថ្ងៃស្អែក' } }, warnings: { [codes[1]]: '⚠️ ZTO ព្រមាន ៖ កញ្ចប់នេះមាន COD មិនទាន់ទទួល' }, message: 'សូមស្កេន Barcode ហើយថតរូបកញ្ចប់នីមួយៗ', dispatchResults: [{ code: codes[0], state: 'dispatched', message: '✅ បានបញ្ជូន' }, { code: codes[1], state: 'failed', message: '❌ ZTO បដិសេធ ៖ កញ្ចប់នេះមិននៅសាខាអ្នកទេ' }], results: [{ code: codes[2], state: 'unknown', message: '⏳ មិនទាន់ដឹងលទ្ធផល — App នឹងពិនិត្យម្តងទៀត' }] }); window.openModalHelper('ztoPalmSignModal'); })],
    ['palmSignQueueModal', async (p) => { await p.evaluate(() => window.openModalHelper('palmSignQueueModal')); await p.waitForTimeout(250); await p.evaluate(() => { const row = (id, code, extra) => ({ id, code, message: '⏳ រង់ចាំបណ្ដាញ ➜ App ផ្ញើឡើងវិញដោយស្វ័យប្រវត្តិ', phase: 'action', busy: false, ...extra }); window.__signRows = [row('q1', 'SPXKH027710010001', { warning: '⚠️ ZTO ព្រមាន ៖ កញ្ចប់នេះមាន COD មិនទាន់ទទួល' }), row('q2', 'ZTO-VERY-LONG-BARCODE-0123456789-ABCDEFGH', { restartAllowed: true }), row('q3', '771000099001', { signed: true, photoVerified: true, cleanupAt: Date.now() + 8.64e7 })]; const st = window.palmSignOutboxState; const pin = (k, v) => Object.defineProperty(st, k, { configurable: true, enumerable: true, get: () => v, set() {} }); pin('rows', window.__signRows); pin('message', '⚠️ ការងារ Sign ២ អានមិនបានដោយ PIN បច្ចុប្បន្ន។'); pin('unreadable', 2); window.__signHold = 1; st.recoveryRows = []; st.owner = 'lab' + Math.random(); }); await p.waitForTimeout(150); await p.locator('#palmSignQueueModal .sign-queue-menu-toggle').nth(1).click(); }],
    ['ztoListSyncModal', (p) => p.evaluate(() => { const r = (i, n) => ({ barcode: i % 5 ? 'SPXKH0277100' + (20000 + i) : 'ZTO-VERY-LONG-BARCODE-0123456789-' + i, primary: '096123' + (4000 + i) + ' · COD $1,234.56 · DOD $99.99', origin: i % 2 ? '🇨🇳 ចិន' : '🇻🇳 វៀតណាម', notes: n }); window.ztoState.ztoListPreview = { empty: null, groups: [{ title: '✅ បញ្ចូលថ្មី (30)', tone: 'is-new', rows: Array.from({ length: 30 }, (_, i) => r(i, i % 3 ? [] : ['មានលេខទូរស័ព្ទរួច ➜ ចូលជួរដដែល', 'COD ខុសពី ZTO'])), more: 12 }, { title: '⏭️ រំលង (2)', tone: 'is-skip', rows: [r(50, ['មានក្នុងប្រវត្តិរួច'])], more: 0 }, { title: 'គ្មាន', tone: 'is-none', rows: [], more: 0 }] }; window.openModalHelper('ztoListSyncModal'); })],
    ['editPhoneModal', (p) => p.evaluate(() => window.openEditModal('L1'))],
    ['callMarkModal', (p) => p.evaluate(() => window.openCallMarkModal('L1'))],
    ['editBarcodePriceModal', async (p) => { await p.evaluate(() => window.openEditBarcodePriceModal('L1', 'SPXKH027710010001')); if (!await p.evaluate(() => window.modalIsOpen('editBarcodePriceModal'))) await show(p, 'editBarcodePriceModal'); }],
    ['viewListModal', (p) => p.evaluate(() => window.openViewListModal('L1'))],
    ['dailyStatsModal', (p) => p.evaluate(() => window.openDailyStatsModal())],
    ['collectedStatsModal', (p) => p.evaluate(() => window.openCollectedStatsModal())],
    ['customerDataTableModal', (p) => show(p, 'customerDataTableModal')],
    ['recentlyDeletedModal', (p) => p.evaluate(() => window.openRecentlyDeletedModal())],
    ['restoreWarningModal', (p) => p.evaluate(() => window.promptRestoreDeletedItem('t0'))],
    ['logoutConfirmModal', (p) => p.evaluate(() => window.promptLogout())],
    ['permanentDeleteWarningModal', (p) => p.evaluate(() => window.promptPermanentDelete('t0'))],
    ['exportDataModal', (p) => p.evaluate(() => window.openExportDataModal())],
    ['monthlyReportModal', (p) => p.evaluate(() => window.openMonthlyReportModal())],
    ['activationModal', (p) => show(p, 'activationModal')],
    ['healthCheckModal', (p) => p.evaluate(() => { window.openHealthCheck(); })],
    ['lockerPickerModal', (p) => p.evaluate(() => window.openLockerPicker())],
    ['lockerSettingsModal', (p) => p.evaluate(() => window.openLockerSettingsModal())],
    ['locationWarningModal', (p) => p.evaluate(() => { window.viewState.locationWarningText = 'កញ្ចប់ "SPXKH027710010001" (+855961234567890) កំពុងស្ថិតនៅទីតាំង VIP-ROOM-01 ។ តើអ្នកចង់ផ្លាស់ទីកញ្ចប់នេះទៅ VIP-ROOM-02 មែនទេ? (ចំណាំ៖ ទីតាំង VIP-ROOM-02 មានកញ្ចប់ "SPXKH027710010002" (+855961234567890) ស្ថិតនៅរួចហើយ)'; window.openModalHelper('locationWarningModal'); })],
    ['batchScanModal', (p) => p.evaluate(() => window.openBatchScanModal())],
    ['scanQueueModal', (p) => p.evaluate(() => { const mk = (code, state, extra) => ({ code, state, phone: '0961234567', cod: 1234.5, dod: 99.99, from: 'Shopee SHPE', note: '', at: Date.now(), ...extra }); window.scanQueueState.rows = [mk('SPXKH027710090001', 'found'), mk('SPXKH027710090002', 'found', { note: '⚠️ លេខទូរស័ព្ទនេះមានកញ្ចប់ផ្សេងដែលមិនទាន់យក ១២ កញ្ចប់' }), mk('SPXKH027710090003', 'looking'), mk('SPXKH027710090004', 'missing', { note: '⚠️ រកមិនឃើញក្នុង ZTO និង Google Sheet' }), mk('ZTO-VERY-LONG-BARCODE-0123456789-ABCDEFGH', 'failed', { note: '⚠️ បណ្ដាញយឺត' })]; window.openModalHelper('scanQueueModal'); })],
    ['nextStepModal', (p) => show(p, 'nextStepModal')],
    ['askModal', (p) => p.evaluate(() => { window.askInApp('តើអ្នកពិតជាចង់លុបកញ្ចប់ទាំង ៣០ របស់ +855 96 123 4567 890 មែនទេ? ទឹកប្រាក់ COD $37,036.80 និង DOD $29,629.50 នៅក្នុងរបាយការណ៍ដដែល ហើយអាចស្ដារពីធុងសំរាមបាន។', '🗑️ លុប'); })]
];
// a code scanned while a window was open opens its own window as soon as that one closes (by design): stop that row first, or the next step of a lab finds a window in its way
export const cleanUp = (p) => p.evaluate(() => { if (window.stopBatchScan) window.stopBatchScan(); if (window.__signHold) { window.__signHold = 0; const st = window.palmSignOutboxState; for (const [k, v] of [['rows', []], ['message', ''], ['unreadable', 0]]) Object.defineProperty(st, k, { configurable: true, enumerable: true, writable: true, value: v }); st.owner = 'lab' + Math.random(); } for (const id of [...window.openModalIds()]) window.closeModal(id); if (window.scanQueueState) window.scanQueueState.rows = []; window.uiState.drawerOpen = false; });
