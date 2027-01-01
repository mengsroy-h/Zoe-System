const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { moduleRuntime, reactRuntime } = require('./react-view');

const ROOT = process.env.SETUP_APP_DIR || path.join(__dirname, '../..');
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
function ok(cond, label, got) {
    if (cond) { pass++; console.log('   ok    ' + label); }
    else { fail++; console.log('   FAIL  ' + label + (got !== undefined ? '  ➜ ' + JSON.stringify(got) : '')); }
}

function sliceFn(src, name) {
    const start = src.indexOf('function ' + name + '(');
    if (start === -1) return '';
    let depth = 0, i = src.indexOf('{', start), started = false;
    for (; i < src.length; i++) {
        if (src[i] === '{') { depth++; started = true; }
        else if (src[i] === '}') { depth--; if (started && depth === 0) { i++; break; } }
    }
    return src.slice(start, i);
}

function fakeDom(pinOpen) {
    const els = {};
    const mk = (id) => (els[id] = els[id] || { id, style: { display: 'none' }, value: '', textContent: '',
        innerText: '', innerHTML: '', classList: { add() {}, remove() {}, contains: () => false },
        setAttribute() {}, removeAttribute() {}, hasAttribute: () => false, getAttribute: () => null });
    ['pinModal', 'pinSetupModal', 'loginModal', 'configModal', 'firebaseConfigInput', 'configInput',
     'loginEmailInput', 'rememberMeCheckbox', 'securityPinInput',
     'ztoPalmUsernameInput', 'ztoPalmPasswordInput'].forEach(mk);
    if (pinOpen) els.pinModal.style.display = 'flex';
    return {
        getElementById: (id) => els[id] || null,
        querySelectorAll: () => [els.pinModal, els.pinSetupModal, els.configModal],
        body: { style: {}, classList: { add() {}, remove() {}, contains: () => false } },
        addEventListener() {},
        _els: els
    };
}

for (const app of ['ZoeW']) {
    const src = fs.readFileSync(path.join(ROOT, app, 'app.js'), 'utf8');
    const stateVar = 'pinTargetAction';

    for (const pinOpen of [false, true]) {
        console.log(`\n=== ${app} — logout while a Setup Link is armed (PIN modal ${pinOpen ? 'OPEN' : 'closed'}) ===`);
        const ctx = {
            console, queueMicrotask,
            document: fakeDom(pinOpen),
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
            hidePhoneSuggestions() {}, restoreAfterPdfExport() {}, closeConfigQrScanner() {}, resetBatchScan() {}, resetScanQueue() {}, resetPhoneView() {}, resetZtoFinalMarks() {},
            clearZtoPickupStatusStore() {},
            setPhoneSearchPulledUp() {},
            scheduleChromeLayoutSettle() {},
            closeModal() {}, openModalHelper() {}, openConfigModal() {}
        };
        ctx[stateVar] = { projectId: 'business-B' };
        // ⛔ Config ដែលកំពុងភ្ជាប់ (store `firebaseState.firebaseConfig` ➜ `firebaseConfig` ក្នុងទិដ្ឋភាពវាស់) ➜ scope ការចងចាំគណនី
        ctx.firebaseConfig = { apiKey: 'A', databaseURL: 'https://business-b.firebaseio.com' };
        ctx.pendingRestoreId = null; ctx.pendingPermanentDeleteId = null;
        ctx.activeParentItemId = null; ctx.lookupSecretKey = 'secret';
        ctx.document._els.ztoPalmUsernameInput.value = 'palm-user';
        ctx.document._els.ztoPalmPasswordInput.value = 'synthetic-palm-password';
        vm.createContext(ctx);
        // ⛔ ZoeW ជា React ៖ ឃ្លាំង (`uiState` · `viewState` · `ztoState`) · `modalIsOpen()` · `blankElementById()` ជាកូដពិត
        //    ដែល `clearSensitiveModalFields()` ឆ្លងកាត់ ➜ ចូល sandbox មុនមុខងារ (stub ក្នុង ctx នៅឈ្នះ)
        vm.runInContext(reactRuntime(src, { context: ctx }), ctx);
        // ⛔ កំណែ 2.22.5 ៖ កូដ ship ចូលប្រើ storage តាម shim `appLocalStore` /
        // `appSessionStore` បូក `safeStoreGet()` ថ្មី។ sandbox ត្រូវផ្តល់ពួកវា
        // បើមិនដូច្នេះ function ដែលស្រង់ចូល vm បោះ ReferenceError។
        // ⚠️ ការចាក់ប្រើ `typeof … === 'undefined'` ➜ កូដពិតដែលស្រង់ចូលក្រោយ
        // **ឈ្នះ** shim នេះជានិច្ច។
        vm.runInContext('if (typeof appLocalStore === \'undefined\') globalThis.appLocalStore = (typeof localStorage !== \'undefined\' ? localStorage : null); if (typeof appSessionStore === \'undefined\') globalThis.appSessionStore = (typeof sessionStorage !== \'undefined\' ? sessionStorage : null); if (typeof safeStoreGet !== \'function\') globalThis.safeStoreGet = function (s, k) { try { return s ? s.getItem(k) : null; } catch (e) { return null; } }; if (typeof safeStoreSet !== \'function\') globalThis.safeStoreSet = function (s, k, v) { try { return s ? (s.setItem(k, String(v)), true) : false; } catch (e) { return false; } }; if (typeof safeStoreRemove !== \'function\') globalThis.safeStoreRemove = function (s, k) { try { return s ? (s.removeItem(k), true) : false; } catch (e) { return false; } };', ctx);
        const entryModeKeyDecl = (shippedDecl(src.match(/^ *const ENTRY_SCAN_MODE_KEY = .*$/m), 'ENTRY_SCAN_MODE_KEY', ["const ENTRY_SCAN_MODE_KEY = 'zoe_entry_scan_mode';"]))[0];
        vm.runInContext(entryModeKeyDecl, ctx);
        ctx.pendingScannedRemoval = { itemId: 'id-secret', barcodeCode: 'ZTO-SECRET' };
        ctx.scanRemoveInFlight = { itemId: 'id-secret', barcodeCode: 'ZTO-SECRET', operationToken: {} };
        ctx.entryScanMode = 'remove';
        vm.runInContext((shippedDecl(src.match(/^ *let chromeHidden = .*$/m), 'chromeHidden', ['let chromeHidden = false;']))[0], ctx);
        vm.runInContext(sliceFn(src, 'showAppChrome'), ctx);
        ['scanConfirmCode', 'scanConfirmCount', 'scanConfirmAt'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *let ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) vm.runInContext(decl, ctx);
        });
        ['pendingLookupUnlockBarcode', 'pendingLookupUnlockResolve', 'lookupLockedNoticeShown'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *let ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) vm.runInContext(decl, ctx);
        });
        const cancelLookupFn = sliceFn(src, 'cancelPendingLookupUnlock');
        if (cancelLookupFn) vm.runInContext(cancelLookupFn, ctx);
        const resetScanFn = sliceFn(src, 'resetScanConfirm');
        if (resetScanFn) vm.runInContext(resetScanFn, ctx);
        // ស្ថានភាពធុងសំរាមដែល clearSensitiveModalFields ត្រូវ reset — ចាក់ការប្រកាស **ពិត**
        // ⛔ `ztoListSignedProbe` ផ្ទុក barcode + សាលក្រម ZTO នៃបញ្ជីដែលមើលជាមុន
        // ➜ វាត្រូវបាត់ពេលចាកចេញ ដូចស្ថានភាពរសើបដទៃ។
        ['deletedSearchQuery', 'expandedTrashGroups', 'pendingHistoryPatches', 'historyPatchFlushInFlight',
            'pendingRegistryReleases', 'registryReleaseFlushInFlight', 'ztoListSignedProbe',
            'ztoListSyncResult', 'ztoListSyncInFlight',
         'appLockExcuseAt', 'appLockVeiled', 'APP_LOCK_AWAY_KEY'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *(?:let|const) ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) vm.runInContext(decl, ctx);
        });
        const absenceFn = sliceFn(src, 'forgetAppLockAbsence');
        if (absenceFn) vm.runInContext(absenceFn, ctx);
        // ស្ថានភាពចលនាផ្ទាំង — ចាក់ **កូដពិត** មិនមែន stub ទទេ ដើម្បីឲ្យ
        // តេស្តពិតជាបញ្ជាក់ថាការចាកចេញដោះការផ្អាក snap។
        ['panelGlideTokens', 'panelGlideEpoch', 'panelGlideRelease'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *let ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) vm.runInContext(decl, ctx);
        });
        ctx.clearTimeout = () => {};
        const glidePauseFn = sliceFn(src, 'endPanelGlideSnapPause');
        if (glidePauseFn) vm.runInContext(glidePauseFn, ctx);
        vm.runInContext('panelGlideTokens = 2; panelGlideRelease = 99; uiState.panelGliding = true;', ctx);
        vm.runInContext('scanConfirmCode = "ZTO9999000111"; scanConfirmCount = 1; scanConfirmAt = 123;', ctx);
        // ស្ថានភាពនាំចូល Excel (កំណែ 2.21.0) — ចាក់ **កូដពិត** មិនមែន stub ទទេ
        // ដូច្នេះតេស្តពិតជាបញ្ជាក់ថាការចាកចេញលុបកូនសោ AES · URL · ពាក្យសម្ងាត់
        // នាំចូល។ ⛔ ការ stub វានឹងធ្វើឲ្យការធានានោះក្លាយជាការការពារដែលងាប់។
        ['SHEET_IMPORT_FIELD_SELECT_IDS', 'SHEET_IMPORT_MSG_CLASSES'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *const ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) vm.runInContext(decl, ctx);
        });
        ['sheetImportKey', 'sheetImportUrl', 'sheetImportPassword', 'sheetImportWorkbook',
         'sheetImportSheetRows', 'sheetImportHeaders', 'sheetImportSignature', 'sheetImportBusy',
         'sheetConfigOwner', 'sheetOperationGeneration', 'sheetPrepareGeneration', 'sheetFileGeneration',
         'sheetPreparePending', 'sheetWriterVersion'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *let ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) vm.runInContext(decl, ctx);
        });
        ['setSheetImportMsg', 'showSheetImportPart', 'forgetSheetImportWriterVersion', 'clearSheetImportSession'].forEach((n) => {
            const fn = sliceFn(src, n);
            if (fn) vm.runInContext(fn, ctx);
        });
        // ⛔ Login ZTO Palm ឡើងវិញនៅ background ៖ ស្ថានភាពពិដាន (បរាជ័យ · បដិសេធ · ត្រូវ Login) ជារបស់គណនីនេះ ➜ មិនរស់រានក្រោយចាកចេញ
        ['palmRefreshFailedAt', 'palmRefreshRejectedAt', 'palmRefreshDue'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *let ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) vm.runInContext(decl, ctx);
        });
        const palmResetFn = sliceFn(src, 'resetZtoPalmRefresh');
        if (palmResetFn) vm.runInContext(palmResetFn, ctx);
        // ⛔ «🔑 ប្តូរ PIN» ៖ វគ្គប្តូរ PIN ផ្ទុកកូនសោដែលដេរីវេពី PIN ដែលផ្ទៀងរួច ➜ ចាកចេញត្រូវបោះចោល (ការប្រកាស និងមុខងារពិត មិនមែន stub)
        const pinChangeDecls = [
            (src.match(/^ *let changeSession = .*$/m) || [])[0],
            sliceFn(src, 'clearChangeFields'),
            sliceFn(src, 'resetChangePin')
        ];
        ok(pinChangeDecls.every(Boolean), 'រកឃើញវគ្គ និងមុខងារពិតសម្រាប់សម្អាតការប្តូរ PIN');
        pinChangeDecls.filter(Boolean).forEach((decl) => vm.runInContext(decl, ctx));
        vm.runInContext("changeSession = { oldKey: { fake: 'pin-derived-key' }, savedHash: 'pbkdf2:aa' };", ctx);
        const pushDecls = [
            (src.match(/^ *const pushRuntime = \{[\s\S]*?^ *\};/m) || [])[0],
            (src.match(/^ *let pushSessionGeneration = .*$/m) || [])[0],
            (src.match(/^ *let pushScheduleRun = .*$/m) || [])[0],
            sliceFn(src, 'resetPushScheduleSession')
        ];
        ok(pushDecls.every(Boolean), 'រកឃើញ state និងមុខងារពិតសម្រាប់សម្អាត Push schedule');
        pushDecls.filter(Boolean).forEach((decl) => vm.runInContext(decl, ctx));
        vm.runInContext('pushScheduleRun = { current: () => true }; pushRuntime.scheduleInFlight = true; pushRuntime.scheduleAttemptAt = 123;', ctx);
        const shopExpiryDecls = [
            (src.match(/^ *const shopExpiryRuntime = \{[\s\S]*?^ *\};/m) || [])[0],
            sliceFn(src, 'resetShopExpiry')
        ];
        ok(shopExpiryDecls.every(Boolean), 'រកឃើញ state និងមុខងារពិតសម្រាប់សម្អាតការរំលឹកគណនីហាងជិតផុតកំណត់');
        shopExpiryDecls.filter(Boolean).forEach((decl) => vm.runInContext(decl, ctx));
        vm.runInContext("shopExpiryRuntime.license = { owner: 'old', expiresAt: 1, at: 1 }; shopExpiryRuntime.licenseWanted = true; shopExpiryRuntime.licenseAskedAt = 9; shopExpiryRuntime.account = { owner: 'old', tenant: 't', active: true, expiresAt: 1, at: 1 };"
            + " shopExpiryRuntime.checkOwner = 'old'; shopExpiryRuntime.checkedAt = 5; shopExpiryRuntime.checkFailed = true; shopExpiryRuntime.seen = 'old|d'; shopExpiryRuntime.toasted = 'old|d';"
            + " uiState.shopExpiryNotice = { shop: 'old', day: 'd', daysLeft: 1, expiresAt: 1, title: 't', detail: 'x', isNew: true };", ctx);
        const keyRestoreDecls = [
            (src.match(/^ *let lookupKeyRestoreOwner = .*$/m) || [])[0],
            sliceFn(src, 'invalidateLookupKeyRestore')
        ];
        ok(keyRestoreDecls.every(Boolean), 'រកឃើញម្ចាស់ និងមុខងារពិតសម្រាប់បោះបង់ការស្តារ key');
        keyRestoreDecls.filter(Boolean).forEach((decl) => vm.runInContext(decl, ctx));
        vm.runInContext('lookupKeyRestoreOwner = {};', ctx);
        vm.runInContext('palmRefreshFailedAt = 111; palmRefreshRejectedAt = 222; palmRefreshDue = true;', ctx);
        vm.runInContext("sheetImportKey = { fake: 'aes-key' }; sheetImportUrl = 'https://script.google.com/macros/s/SECRET/exec';"
            + " sheetImportPassword = 'import-pw'; sheetImportSignature = 'sig'; sheetImportBusy = true;", ctx);
        const helper = sliceFn(src, 'isPinFlowPending');
        if (helper) vm.runInContext(helper, ctx);
        // ⛔ ចម្លើយ Lookup ដែលទុកពេលប្រអប់លេខទូរស័ព្ទកំពុងរក្សាទុក (លេខទូរស័ព្ទ · COD/DOD អតិថិជន)
        //    ➜ ប្រកាស Map **ពិត** ពី ZoeW/src/** ហើយដាក់ធាតុមុនចាកចេញ (map ទទេ = ការការពារដែលងាប់)
        const heldDecl = (src.match(/^ *const lookupAnswersHeldWhileSaving = .*$/m) || [])[0];
        ok(!!heldDecl, 'រកឃើញការប្រកាស lookupAnswersHeldWhileSaving ក្នុង ZoeW/src/**');
        vm.runInContext(shippedDecl(heldDecl, 'lookupAnswersHeldWhileSaving', 'const lookupAnswersHeldWhileSaving = new Map();'), ctx);
        vm.runInContext("lookupAnswersHeldWhileSaving.set('ZTO9999000222', { phone: '0960007345', cod: 5, dod: 1 });", ctx);
        const clearLookupStatusFn = sliceFn(src, 'clearLookupStatus');
        if (clearLookupStatusFn) vm.runInContext(clearLookupStatusFn, ctx);
        // ⛔ cache `zoe_docs` របស់ហាង Supabase (IndexedDB) ផ្ទុកទិន្នន័យអតិថិជន ➜ ការចាកចេញលុប database ទាំងមូល ឯករាជ្យពី backend
        //    (ឧបករណ៍ដែលប្តូរ Config ទៅ Firebase ក៏មិនទុកវា) ➜ ចាក់កូដ **ពិត** + indexedDB ក្លែងដែលកត់ឈ្មោះ database ដែលត្រូវលុប
        const docsCacheDecls = ['SB_DOCS_CACHE_DB', 'SB_DOCS_CACHE_TIMEOUT_MS'].map((n) => (src.match(new RegExp('^ *const ' + n + ' = .*$', 'm')) || [])[0]);
        ok(docsCacheDecls.every(Boolean), 'រកឃើញ SB_DOCS_CACHE_DB · SB_DOCS_CACHE_TIMEOUT_MS ក្នុង ZoeW/src/**');
        docsCacheDecls.filter(Boolean).forEach((d) => vm.runInContext(d, ctx));
        ['docsCacheFactory', 'docsCacheSettle', 'forgetSupabaseDocsCache'].forEach((n) => {
            const fn = sliceFn(src, n);
            ok(!!fn, n + '() មានក្នុង ZoeW/src/**');
            if (fn) vm.runInContext(fn, ctx);
        });
        const deletedIdb = [];
        if (typeof ctx.setTimeout !== 'function') ctx.setTimeout = () => 0;
        ctx.indexedDB = { deleteDatabase: (name) => { deletedIdb.push(name); const req = {}; queueMicrotask(() => { if (req.onsuccess) req.onsuccess(); }); return req; } };
        const healthDecls = ['healthActiveRun', 'healthCompletedRun', 'healthCheckTask', 'lastPalmHealthEvidence'].map((name) =>
            (src.match(new RegExp('^ *let ' + name + ' = .*$', 'm')) || [])[0]);
        const resetHealthFn = sliceFn(src, 'resetHealthCheck');
        const invalidateHealthFn = sliceFn(src, 'invalidateHealthCheck');
        ok(healthDecls.every(Boolean) && !!resetHealthFn && !!invalidateHealthFn, 'រកឃើញ state និងមុខងារសម្អាត health ពិត');
        healthDecls.filter(Boolean).forEach((decl) => vm.runInContext(decl, ctx));
        if (invalidateHealthFn) vm.runInContext(invalidateHealthFn, ctx);
        if (resetHealthFn) vm.runInContext(resetHealthFn, ctx);
        ctx.healthAborted = 0;
        vm.runInContext('healthActiveRun = 41; healthCompletedRun = 40; lastPalmHealthEvidence = { verifiedAt: 1, current: () => true }; healthCheckTask = { owner: { uid: "health-fixture" }, controller: { abort() { healthAborted++; } } };'
            + ' uiState.healthRunSeq = 41; uiState.healthRows = [{ state: "ok" }]; uiState.healthAdvice = { level: "ok" }; viewState.healthRecheckBusy = true;', ctx);
        // ⛔ re-audit (D1) ៖ ការចាកចេញបញ្ចប់លំហូរស្កេន (`endScanFlow()`) ➜ ចាក់កូដ **ពិត** និងបញ្ជីប្រអប់របស់វា
        const scanFlowDecl = (src.match(/^ *const SCAN_FLOW_MODALS = .*$/m) || [])[0];
        const endScanFlowFn = sliceFn(src, 'endScanFlow');
        ok(!!scanFlowDecl && !!endScanFlowFn, 'រកឃើញ endScanFlow() និង SCAN_FLOW_MODALS ពិត');
        if (scanFlowDecl) vm.runInContext(scanFlowDecl, ctx);
        if (endScanFlowFn) vm.runInContext(endScanFlowFn, ctx);
        vm.runInContext(moduleRuntime(ROOT, src, [{ path: 'src/features/license-invitations.ts', expose: ['cancelLicenseInvitation', 'clearLicenseInvitationIntent', 'operation', 'timer', 'activationOwner', 'pendingLink'] }]).code, ctx);
        ctx.invitationAborted = 0;
        vm.runInContext('operation = { abort: { abort() { invitationAborted++; } } }; activationOwner = operation; timer = 123;'
            + ' pendingLink = { code: "ABCDEFGHIJKLMNOP.0123456789ABCDEF", at: 1 };'
            + ' viewState.invitationCode = "ABCDEFGHIJKLMNOP.0123456789ABCDEF"; viewState.invitationBusy = true;'
            + ' viewState.activationBusy = true; viewState.invitationVerificationCode = "12345678"; viewState.invitationMessage = "waiting";', ctx);
        const clearFn = sliceFn(src, 'clearSensitiveModalFields');
        if (clearFn) vm.runInContext(clearFn, ctx);
        // ស្ថានភាព និងមុខងារ toast/session ពិតត្រូវនៅក្នុង scope របស់ម៉ូឌុលដើម។
        // ⛔ `refreshLiveToasts()` អានសំណុំ module `expiredLiveKeys` (toast រស់ដែលផុតពិដាន) ➜ ចាក់ការប្រកាស **ពិត** (មិនមែន stub)
        const expiredDecl = (src.match(/^ *const expiredLiveKeys = .*$/m) || [])[0];
        ok(!!expiredDecl, 'រកឃើញការប្រកាស expiredLiveKeys ក្នុង ZoeW/src/**');
        const appLockDecl = (src.match(/^ *let appIsLocked = .*$/m) || [])[0];
        if (appLockDecl) vm.runInContext(appLockDecl, ctx);
        vm.runInContext(moduleRuntime(ROOT, src, ['src/core/session-verification.ts', 'src/ui/toast.ts']).code, ctx);
        // ⛔ ការបំពេញគណនីចងនឹង backend + Project (`login-memory.ts`) ➜ ចាក់កូដ **ពិត** (ថេរ · function · `loginPrefillScope`)
        ['REMEMBERED_LOGIN_KEY', 'REMEMBERED_LOGIN_SCOPE_KEY'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *const ' + n + ' = .*$', 'm')) || [])[0];
            ok(!!decl, 'រកឃើញ ' + n + ' ក្នុង ZoeW/src/**');
            if (decl) vm.runInContext(decl, ctx);
        });
        const prefillScopeDecl = (src.match(/^ *let loginPrefillScope = .*$/m) || [])[0];
        if (prefillScopeDecl) vm.runInContext(prefillScopeDecl, ctx);
        ['loginBackendScope', 'rememberedLoginKind', 'rememberedLoginFor'].forEach((n) => {
            const fn = sliceFn(src, n);
            ok(!!fn, n + '() មានក្នុង ZoeW/src/**');
            if (fn) vm.runInContext(fn, ctx);
        });
        // ⛔ «ចងចាំពាក្យសម្ងាត់» (`password-memory.ts`) ៖ ការបំពេញពាក្យសម្ងាត់រត់ពី `showLoginModalWithPrefill()` ➜ ចាក់កូដ **ពិត**
        //    (IndexedDB គ្មានក្នុង sandbox ➜ `rememberedPasswordFor()` ឆ្លងផ្លូវ fail-open ពិតរបស់វា)
        const rememberPrefDecl = (src.match(/^ *const REMEMBER_PASSWORD_PREF_KEY = .*$/m) || [])[0];
        ok(!!rememberPrefDecl, 'រកឃើញ REMEMBER_PASSWORD_PREF_KEY ក្នុង ZoeW/src/**');
        if (rememberPrefDecl) vm.runInContext(rememberPrefDecl, ctx);
        ['prefillSeq', 'prefilledPassword'].forEach((n) => {
            const decl = (src.match(new RegExp('^ *let ' + n + ' = .*$', 'm')) || [])[0];
            ok(!!decl, 'រកឃើញ let ' + n + ' ក្នុង ZoeW/src/**');
            if (decl) vm.runInContext(decl, ctx);
        });
        ['loginKey', 'bindingOf', 'rememberPasswordPrefIsOff', 'rememberedPasswordFor', 'syncRememberPasswordBox', 'prefillRememberedPassword'].forEach((n) => {
            const fn = sliceFn(src, n);
            ok(!!fn, n + '() មានក្នុង ZoeW/src/**');
            if (fn) vm.runInContext((src.includes('async function ' + n + '(') ? 'async ' : '') + fn, ctx);
        });
        vm.runInContext("prefilledPassword = 'stale-remembered-secret';", ctx);
        // ⛔ A898 · Setup Link ដែលកំពុងប្រើនៅពីលើផ្ទាំងចូល (`setupLinkInUse()` ➜ `continueSetupLink()`) ➜ ចាក់កូដ **ពិត** ·
        //    Link ដែលបោះបង់រួច (គ្មានផ្ទាំង PIN ឬកាត Server របស់វា) ត្រូវភ្លេចនៅផ្លូវចាកចេញ
        const setupLinkDecl = (src.match(/^ *let urlSetupLink = .*$/m) || [])[0];
        ok(!!setupLinkDecl, 'រកឃើញ let urlSetupLink ក្នុង ZoeW/src/**');
        if (setupLinkDecl) vm.runInContext(setupLinkDecl, ctx);
        ['askPinForSetupLink', 'setupLinkInUse', 'continueSetupLink'].forEach((n) => {
            const fn = sliceFn(src, n);
            ok(!!fn, n + '() មានក្នុង ZoeW/src/**');
            if (fn) vm.runInContext(fn, ctx);
        });
        vm.runInContext("urlSetupLink = { payload: { config: 'abandoned-link-secret' }, open() {} };", ctx);
        vm.runInContext(sliceFn(src, 'showLoginModalWithPrefill'), ctx);

        let threw = null;
        // ⛔ ដាក់ស្ថានភាពរសើបរបស់បញ្ជី ZTO **មុន** ការចាកចេញ — បើមិនដាក់
        // ការអះអាងខាងក្រោមនឹងបៃតងលើ map ទទេ = ការការពារដែលងាប់។
        vm.runInContext("ztoListSignedProbe.set('77130500000001', true);"
            + " ztoListSyncResult = { rows: [{ barcode: '77130500000001', phone: '0960007345' }] };", ctx);
        // ⛔ id ធុងសំរាមដែលរង់ចាំ PIN ៖ ស្តារ (`pendingRestoreId`) · លុបជាអចិន្ត្រៃយ៍ (`pendingPermanentDeleteId`) ជារបស់គណនី/ហាងនេះ ➜
        //    ចាកចេញ ➜ មិនរស់រាន (PIN ក្រោយ Login ហាងផ្សេងមិនត្រូវប៉ះធុងសំរាមចាស់) · ដាក់តម្លៃមុនសិន (null ស្រាប់ = ការការពារដែលងាប់)
        //    · វាលក្នុងទិដ្ឋភាពវាស់ ៖ `let` ដើម (`generated-state.json`) ឬ `uiState.<វាល>`
        const pendingExpr = (n) => {
            const decl = (src.match(new RegExp('^ *let ' + n + ' = .*$', 'm')) || [])[0];
            if (decl) { try { vm.runInContext(decl, ctx); } catch (e) {} return n; }
            return new RegExp('\\buiState\\.' + n + '\\b').test(src) ? 'uiState.' + n : n;
        };
        const pendingTrashFields = ['pendingRestoreId', 'pendingPermanentDeleteId'].map((n) => ({ n, expr: pendingExpr(n) }));
        pendingTrashFields.forEach(({ n, expr }) => vm.runInContext(expr + " = 'trash_" + n + "_secret';", ctx));
        ok(pendingTrashFields.every(({ n, expr }) => vm.runInContext(expr, ctx) === 'trash_' + n + '_secret'),
            'មុនចាកចេញ ៖ id ធុងសំរាមរង់ចាំ PIN (ស្តារ · លុបជាអចិន្ត្រៃយ៍) ត្រូវបានដាក់ពិត', pendingTrashFields.map(({ expr }) => expr));
        try { ctx.showLoginModalWithPrefill(); } catch (e) { threw = e; }
        const pendingTrashAfter = pendingTrashFields.map(({ n, expr }) => ({ n, v: vm.runInContext(expr, ctx) }));
        ok(pendingTrashAfter.every(({ v }) => v === null),
            'ចាកចេញ ➜ id ធុងសំរាមរង់ចាំ PIN (ស្តារ · លុបជាអចិន្ត្រៃយ៍) មិនរស់រាន', pendingTrashAfter);
        ok(!!glidePauseFn, 'endPanelGlideSnapPause មានក្នុង ZoeW/src/**');
        // ⛔ React ៖ `#appPages.panel-gliding` ជា `uiState.panelGliding` ដែល JSX គូរ
        ok(vm.runInContext('uiState.panelGliding', ctx) === false,
            'ចាកចេញ ➜ ដោះការផ្អាក scroll-snap នៃចលនាផ្ទាំង (PTR នៅរស់)',
            vm.runInContext('uiState.panelGliding', ctx));
        // អថេរ `let` ក្នុង vm មិនក្លាយជា property នៃ context ➜ ត្រូវអានតាម expression
        const glideState = vm.runInContext('({ tokens: panelGlideTokens, release: panelGlideRelease })', ctx);
        ok(glideState.tokens === 0 && glideState.release === null,
            'ចាកចេញ ➜ ស្ថានភាពចលនាផ្ទាំងត្រូវសម្អាតអស់', glideState);
        ok(!threw, 'logout runs without throwing', threw && threw.message);
        ok(vm.runInContext('urlSetupLink', ctx) === null, 'ចាកចេញ ➜ Setup Link ដែលបោះបង់រួចមិនរស់រាន');
        const invitationAfter = vm.runInContext('({ operation, timer, activationOwner, pendingLink, code: viewState.invitationCode, busy: viewState.invitationBusy, active: viewState.activationBusy, verification: viewState.invitationVerificationCode, message: viewState.invitationMessage })', ctx);
        ok(ctx.invitationAborted === 1 && invitationAfter.operation === null && invitationAfter.timer === null && invitationAfter.activationOwner === null
            && invitationAfter.code === '' && invitationAfter.busy === false && invitationAfter.active === false && invitationAfter.verification === '' && invitationAfter.message === '',
            'ការបើក Login បោះបង់សំណើអញ្ជើញដែលកំពុងរង់ចាំ និងសម្អាតព័ត៌មានអេក្រង់', invitationAfter);
        ok(invitationAfter.pendingLink && invitationAfter.pendingLink.code === 'ABCDEFGHIJKLMNOP.0123456789ABCDEF',
            'ការបើក Login ដំបូងរក្សាតែ locator របស់តំណដែលរង់ចាំ');
        ctx.auth = { currentUser: { uid: 'invitation-cleanup-fixture' } };
        ctx.clearSensitiveModalFields();
        ok(vm.runInContext('pendingLink === null && viewState.invitationCode === ""', ctx),
            'ការចាកចេញពិតលុប locator របស់តំណអញ្ជើញផងដែរ');
        const healthState = vm.runInContext('({ active: healthActiveRun, completed: healthCompletedRun, task: healthCheckTask, palm: lastPalmHealthEvidence,'
            + ' seq: uiState.healthRunSeq, busy: viewState.healthRecheckBusy, rows: uiState.healthRows, advice: uiState.healthAdvice })', ctx);
        ok(ctx.healthAborted === 1 && healthState.active === 0 && healthState.completed === 0 && healthState.task === null && healthState.palm === null
            && healthState.seq > 41 && healthState.busy === false && healthState.rows === null && healthState.advice === null,
            'ចាកចេញ ➜ សម្អាត context និងលទ្ធផល health ហើយដកសិទ្ធិចម្លើយចាស់', healthState);

        const pushSchedule = vm.runInContext('({ owner: pushScheduleRun, pending: pushRuntime.scheduleInFlight, attempted: pushRuntime.scheduleAttemptAt })', ctx);
        ok(pushSchedule.owner === null && pushSchedule.pending === false && pushSchedule.attempted === 0,
            'ចាកចេញ ➜ សម្អាតម្ចាស់ និងស្ថានភាពរង់ចាំ Push schedule', pushSchedule);
        const shopExpiryAfter = vm.runInContext('({ license: shopExpiryRuntime.license, wanted: shopExpiryRuntime.licenseWanted, asked: shopExpiryRuntime.licenseAskedAt, account: shopExpiryRuntime.account, owner: shopExpiryRuntime.checkOwner,'
            + ' checkedAt: shopExpiryRuntime.checkedAt, failed: shopExpiryRuntime.checkFailed, seen: shopExpiryRuntime.seen, toasted: shopExpiryRuntime.toasted, notice: uiState.shopExpiryNotice })', ctx);
        ok(shopExpiryAfter.license === null && shopExpiryAfter.wanted === false && shopExpiryAfter.asked === 0 && shopExpiryAfter.account === null && shopExpiryAfter.owner === '' && shopExpiryAfter.checkedAt === 0
            && shopExpiryAfter.failed === false && shopExpiryAfter.seen === '' && shopExpiryAfter.toasted === '' && shopExpiryAfter.notice === null,
            'ចាកចេញ ➜ ថ្ងៃផុតកំណត់ និងការរំលឹកគណនីហាងចាស់មិនរស់រាន', shopExpiryAfter);
        ok(vm.runInContext('lookupKeyRestoreOwner', ctx) === null, 'ចាកចេញ ➜ បោះបង់ការស្តារ key ដែលកំពុងរង់ចាំ');
        ok(ctx.document._els.ztoPalmUsernameInput.value === '' && ctx.document._els.ztoPalmPasswordInput.value === '',
            'ចាកចេញ ➜ គណនី និងពាក្យសម្ងាត់ Palm ក្នុងផ្ទាំងត្រូវសម្អាត');
        const docsCacheDbName = docsCacheDecls[0] ? vm.runInContext('SB_DOCS_CACHE_DB', ctx) : '(none)';
        ok(deletedIdb.length >= 1 && deletedIdb.every((n) => n === docsCacheDbName),
            'ចាកចេញ ➜ លុប cache zoe_docs របស់ Supabase (IndexedDB ' + docsCacheDbName + ')', deletedIdb);
        ok(vm.runInContext('prefilledPassword', ctx) === '',
            'ចាកចេញ ➜ ពាក្យសម្ងាត់ដែលបានបំពេញពីការចងចាំមិនរស់រានក្នុងសតិ', vm.runInContext('prefilledPassword', ctx));
        ok(vm.runInContext('scanConfirmCode', ctx) === '' && vm.runInContext('scanConfirmCount', ctx) === 0,
            'the barcode held for scan confirmation does not survive logout',
            vm.runInContext('scanConfirmCode', ctx));
        ok(vm.runInContext('lookupAnswersHeldWhileSaving.size', ctx) === 0,
            'ចាកចេញ ➜ ចម្លើយ Lookup ដែលទុកពេលកំពុងរក្សាទុក (លេខទូរស័ព្ទ · COD/DOD) មិនរស់រាន',
            vm.runInContext('lookupAnswersHeldWhileSaving.size', ctx));
        const scanRemoveState = vm.runInContext(
            '({ pending: pendingScannedRemoval, inFlight: scanRemoveInFlight, mode: entryScanMode })', ctx);
        ok(scanRemoveState.pending === null && scanRemoveState.inFlight === null && scanRemoveState.mode === 'parcel',
            'ចាកចេញ ➜ សម្អាត Barcode ដកដែលកំពុងរង់ចាំ ហើយត្រឡប់ទៅ parcel mode', scanRemoveState);
        const sheetImport = vm.runInContext(
            "({ key: sheetImportKey, url: sheetImportUrl, pw: sheetImportPassword, sig: sheetImportSignature, busy: sheetImportBusy })", ctx);
        ok(sheetImport.key === null && sheetImport.url === '' && sheetImport.pw === '',
            'ចាកចេញ ➜ កូនសោ AES · URL · ពាក្យសម្ងាត់នាំចូល Excel មិនរស់រានទេ', sheetImport);
        ok(sheetImport.sig === '' && sheetImport.busy === false,
            'ចាកចេញ ➜ សម័យនាំចូល Excel ត្រូវ reset អស់ (គ្មានសោជាប់)', sheetImport);
        ok(vm.runInContext('changeSession', ctx) === null, 'ចាកចេញ ➜ វគ្គប្តូរ PIN (កូនសោដែលដេរីវេពី PIN) ត្រូវបោះចោល');
        const palmRefresh = vm.runInContext("({ failed: palmRefreshFailedAt, rejected: palmRefreshRejectedAt, due: palmRefreshDue })", ctx);
        ok(!!palmResetFn && palmRefresh.failed === 0 && palmRefresh.rejected === 0 && palmRefresh.due === false,
            'ចាកចេញ ➜ ស្ថានភាព Login ZTO Palm ឡើងវិញ (ពិដាន · ត្រូវ Login) reset អស់', palmRefresh);
        // ⛔ បញ្ជី ZTO ដែលមើលជាមុន ផ្ទុក **លេខទូរស័ព្ទ និង barcode របស់អតិថិជន**
        // បូកសាលក្រម «បិទរួច» ➜ វាមិនត្រូវរស់រានក្រោយចាកចេញទេ។
        const ztoListState = vm.runInContext(
            '({ probe: ztoListSignedProbe.size, result: ztoListSyncResult })', ctx);
        ok(ztoListState.probe === 0 && ztoListState.result === null,
            'ចាកចេញ ➜ បញ្ជី ZTO និងសាលក្រម «បិទរួច» មិនរស់រានទេ', ztoListState);

        if (!pinOpen) {
            ok(ctx[stateVar] === null,
                `abandoned Setup Link is discarded, so it cannot pre-fill another business's config later (${stateVar})`,
                ctx[stateVar]);
        } else {
            ok(ctx[stateVar] !== null,
                `a Setup Link the operator is actively entering a PIN for is NOT thrown away (${stateVar})`,
                ctx[stateVar]);
        }
    }
}

console.log('\n=== isPinFlowPending behaves correctly in all four apps ===');
for (const app of ['ZoeW', 'ZoeKeyGen']) {
    const src = fs.readFileSync(path.join(ROOT, app, 'app.js'), 'utf8');
    const fn = sliceFn(src, 'isPinFlowPending');
    ok(!!fn, `${app} defines isPinFlowPending`);
    if (!fn) continue;
    const usesActive = app === 'ZoeKeyGen';
    const mkEl = (open) => ({
        style: { display: open && !usesActive ? 'flex' : 'none' },
        classList: { contains: (c) => usesActive && open && c === 'active' }
    });
    for (const open of [false, true]) {
        const ctx = { console, queueMicrotask, document: { getElementById: (id) => (id === 'pinModal' ? mkEl(open) : mkEl(false)) } };
        vm.createContext(ctx);
        if (app === 'ZoeW') vm.runInContext(reactRuntime(src, { context: ctx }), ctx);
        vm.runInContext('if (typeof appLocalStore === \'undefined\') globalThis.appLocalStore = (typeof localStorage !== \'undefined\' ? localStorage : null); if (typeof appSessionStore === \'undefined\') globalThis.appSessionStore = (typeof sessionStorage !== \'undefined\' ? sessionStorage : null); if (typeof safeStoreGet !== \'function\') globalThis.safeStoreGet = function (s, k) { try { return s ? s.getItem(k) : null; } catch (e) { return null; } }; if (typeof safeStoreSet !== \'function\') globalThis.safeStoreSet = function (s, k, v) { try { return s ? (s.setItem(k, String(v)), true) : false; } catch (e) { return false; } }; if (typeof safeStoreRemove !== \'function\') globalThis.safeStoreRemove = function (s, k) { try { return s ? (s.removeItem(k), true) : false; } catch (e) { return false; } };', ctx);
        vm.runInContext(fn, ctx);
        ok(ctx.isPinFlowPending() === open, `${app}: reports ${open ? 'pending' : 'not pending'} correctly`, ctx.isPinFlowPending());
    }
}

console.log('\n' + (fail ? '❌ ' : '✅ ') + pass + '/' + (pass + fail));
process.exit(fail ? 1 : 0);
