const { modulePrograms } = require('./audit-module-ast');
const { sharedClockContract } = require('./static-checker-contracts.cjs');
let acorn;
try {
    acorn = require('acorn');
} catch (e) {
    console.error('ត្រូវការ acorn — រត់ `npm i acorn` ជាមុនសិន (ឬកំណត់ NODE_PATH ទៅកន្លែងដែលបានដំឡើង)។');
    process.exit(2);
}
const fs = require('fs');
const path = require('path');

// ថត app អាច override បាន ដើម្បីឲ្យ `run-all.sh <baseline>` និង
// `checker-coverage.js` បញ្ជាក់បានថា checker នេះពិតជាអានកូដមែន។
const root = process.env.SHAREDFNS_APP_DIR ? path.resolve(process.env.SHAREDFNS_APP_DIR) : path.resolve(__dirname, '../..');
const APPS = ['ZoeW', 'ZoeKeyGen'];

const EXPECTED_DIVERGENT = new Set([
    'applySetupLinkFromUrl', 'atTop', 'attemptAuthStorageRecovery', 'cancelPinEntryFlow',
    'cancelPinSetupFlow', 'checkPinAndOpenConfig', 'closeModal', 'ensureAppActivated',
    'forceExpireSession', 'handleConfigQrResult', 'hashPin',
    'initDatabaseListeners', 'initFirebase', 'isPinFlowPending',
    'licenseFailureMessage',
    'loginWithFirebase', 'logoutApp', 'openConfigModal', 'openConfigQrScanner', 'openModalHelper',
    'requestPinBeforeConfig', 'retryPendingRoleCheck', 'sanitizePhoneNumber', 'saveFirebaseConfig',
    'saveNewSecurityPin',
    'setupAuthListener', 'setupIOSPullToRefresh', 'showLoginModalWithPrefill',
    'submitActivationKey', 'updateAuthButton', 'verifySecurityPin', 'verifyStoredPin',
    // normalizeFirebaseConfig · firebaseConfigErrorMessage ៖ ZoeW ទទួល Config **Supabase** ផង (backend អាជីវកម្ម ៖ `supabaseUrl` ➜
    // `normalizeSupabaseConfig()`) ចំណែក ZoeKeyGen ភ្ជាប់តែ License Project Firebase ➜ ផ្នែក Firebase ក្នុង function ទាំង ២ នៅដូចគ្នា
    // (`firebase-config-paste-test` វាស់សារកំហុសរបស់ App ទាំង ២ លើ input ដដែល)
    'normalizeFirebaseConfig', 'firebaseConfigErrorMessage',
    // ZoeW ទាញ SDK Firebase តាមតម្រូវការ ពេលប្តូរ Config Supabase ➜ Firebase (`window.loadFirebaseSDK`) ចំណែក ZoeKeyGen
    // ទាញ SDK ពេលបើកជានិច្ច ព្រោះវាភ្ជាប់តែ License Project Firebase។ ផ្លូវ ZoeW វាស់ដោយ `firebase-loader-gate.test.ts`
    // (មាន SDK រួច · ប្តូរ Config · ទាញម្តងគត់ · storage បោះ) និង `sdk-surface`។
    'waitForFirebaseSDK',
    // ក្រយៅដៃ/មុខ ៖ ZoeKeyGen ទទួល **តែ** WebAuthn PRF (គ្មានរបៀបរក្សា PIN ធម្មតា ➜ `enrollBiometricRecord` ត្រឡប់ `unsupported`) ·
    // UI ជា DOM ផ្ទាល់ (`#pinBiometricBtn` · `#biometricToggleBtn`) ខណៈ ZoeW ជា state React + ផ្លូវ native (APK) · `completePinUnlock`
    // របស់ ZoeKeyGen ដេរីវេសោ Session របស់ Signing Key ➜ ឥរិយាបថរបស់ ZoeKeyGen វាស់ដោយ `keygen-biometric-test` · ZoeW ដោយ `biometric-unlock-test`
    // · `biometricPrfFirst` · `biometricPrfEval` · `biometricPrfBytes` ដូចគ្នាទាំង ២ App (មិនស្ថិតក្នុងបញ្ជីនេះ ៖ ការចុះឈ្មោះឃើញការបោះ ➜ «បោះបង់» ≠ «មិនគាំទ្រ PRF»)
    'biometricPlatformAvailable', 'biometricUnlockPin', 'clearBiometricRecord', 'completePinUnlock', 'enrollBiometricRecord',
    'readBiometricRecord', 'refreshBiometricUi', 'runBiometricUnlock', 'setBiometricBusy', 'startBiometricEnrollment',
    'toggleBiometricUnlock',

    // ស្ថានភាពការតភ្ជាប់៖ **យន្តការភ្ជាប់ឡើងវិញរួមគ្នា** (forceDatabaseReconnect,
    // scheduleReconnectWatchdog, clearReconnectWatchdog, nudgeDatabaseConnection)
    // ត្រូវនៅដូចគ្នាបេះបិទ — ហើយវាដូចគ្នាពិត។ បី function ខាងក្រោមប៉ុណ្ណោះ
    // ដែលបែកគ្នាដោយចេតនា ព្រោះវាជាប់នឹង UI និងទិន្នន័យរបស់ App នីមួយៗ៖
    //   connectionLooksOnline  — ZoeW រាប់បញ្ចូល `dbListenersFailed` ផងដែរ
    //                            (វាមាន onValue លើទិន្នន័យអាជីវកម្ម; ZoeKeyGen
    //                            អានតាម `fb.get` មួយដងៗ ដូច្នេះគ្មានទង់នោះទេ)
    //   renderConnectionStatus — class និងអត្ថបទផ្ទុយគ្នា៖ ZoeW toggle `.offline`
    //                            ជាមួយ «ភ្ជាប់ Server រួចរាល់» ចំណែក ZoeKeyGen
    //                            toggle `.online` ជាមួយ «ភ្ជាប់បណ្ដាញ»
    //   setupConnectionRecovery — ZoeW ស្តារ listener ទិន្នន័យ; ZoeKeyGen ស្តារ
    //                            ការពិនិត្យតួនាទី admin (`retryPendingRoleCheck`)
    //   liveToastState         — សេចក្តីពិតដែល toast រស់ត្រូវរាយការណ៍ ខុសគ្នាតាម App៖
    //                            ZoeW មាន listener ទិន្នន័យ (`dbListenerPendingPaths`,
    //                            `dbListenersFailed`) ដូច្នេះវាបែងចែក «កំពុងទាញទិន្នន័យ»
    //                            ចេញពី «ភ្ជាប់រួច»; ZoeKeyGen អានតាម `fb.get` មួយដងៗ
    //                            ដូច្នេះវាមានតែស្ថានភាព socket ប៉ុណ្ណោះ។
    //   attachInfoListeners     — callback របស់ `.info/connected` ខុសគ្នាដោយចេតនា៖
    //                              ZoeW ស្តារ listener ទិន្នន័យ (`retryFailedDbListenersNow`)
    //                              ចំណែក ZoeKeyGen ស្តារការពិនិត្យតួនាទី admin
    //                              (`retryPendingRoleCheck`) ហើយដោះ `serverTimeSyncWaiters`។
    //                              ⛔ helper ៣ ផ្សេងទៀត (`scheduleInfoListenerRecovery` ·
    //                              `clearInfoListenerRecovery` · `handleInfoListenerError`)
    //                              ត្រូវនៅ byte-identical ទាំង ២ App។
    'connectionLooksOnline', 'renderConnectionStatus', 'setupConnectionRecovery', 'liveToastState',
    'attachInfoListeners',

    // ⛔ ZoeW ជា React (ZoeKeyGen នៅជា vanilla) ៖ helper ខាងក្រោមធ្វើការងារដដែល តែ ZoeW សរសេរ **view model ក្នុងឃ្លាំង**
    //    ដែល JSX គូរ ចំណែក ZoeKeyGen កែ DOM ផ្ទាល់ ➜ byte-identical មិនអាចទៅរួច។ ឥរិយាបថវាស់ដោយ checker របស់វា ៖
    //   toast (`showToast` · `paintToast` · `armToastDismiss` · `dropOldestToast` · `showLiveToast` · `settleLiveToast` ·
    //          `refreshLiveToasts`) — `uiState.toasts` ➜ `ToastList.tsx` (`toast-truth` · `toast-action-truth`)
    //   `anyModalIsOpen` — `openModalIds()` ពី `MODAL_IDS` (ស្ថានភាពប្រអប់ជា state) (`connection-recovery`)
    //   `hideBootSplash` · `showUpdateAvailableBanner` · `renderAppVersionLabels` — `viewState` ➜ JSX (`boot-animation` ·
    //          `version-check`)
    //   `fetchWithTimeout` — App Android បញ្ជូន `/.netlify/` តាម `resolveNativeApiUrl()` (web ៖ URL ដដែល) (`network-timeout`)
    'showToast', 'paintToast', 'armToastDismiss', 'dropOldestToast', 'showLiveToast', 'settleLiveToast',
    'refreshLiveToasts', 'anyModalIsOpen', 'hideBootSplash', 'showUpdateAvailableBanner', 'renderAppVersionLabels',
    'fetchWithTimeout'
]);

function walk(node, cb) {
    if (!node || typeof node.type !== 'string') return;
    cb(node);
    for (const key of Object.keys(node)) {
        const value = node[key];
        if (Array.isArray(value)) value.forEach((child) => walk(child, cb));
        else if (value && typeof value.type === 'string') walk(value, cb);
    }
}

/** `(rows[i] as Row).id` ដែលលុប type ហើយ នៅសល់ `(rows[i]).id` ➜ ដកតែវង់ក្រចកជុំវិញឈ្មោះ ឬ `a.b` · `a[b]` ដែលជា `object` របស់ `.` ឬ `[…]` (អត្ថន័យដដែលជានិច្ច)។ */
function withoutCastParens(text) {
    const cuts = [];
    walk(acorn.parse(text, { ecmaVersion: 2022, preserveParens: true }), (node) => {
        const held = node.type === 'MemberExpression' && node.object.type === 'ParenthesizedExpression' ? node.object : null;
        if (held && ['Identifier', 'MemberExpression'].includes(held.expression.type)) {
            cuts.push([held.start, held.expression.start], [held.expression.end, held.end]);
        }
    });
    return cuts.sort((a, b) => b[0] - a[0]).reduce((out, [start, end]) => out.slice(0, start) + out.slice(end), text);
}
if (withoutCastParens('function f(a) { return (a[0]).b + (a, 1).c + (a.b)(1) + (a || 0).d + ((a[1])[2]).e; }')
    !== 'function f(a) { return a[0].b + (a, 1).c + (a.b)(1) + (a || 0).d + a[1][2].e; }') {
    console.error('withoutCastParens ខុស'); process.exit(2);
}

const fns = {};
for (const app of APPS) {
    const src = fs.readFileSync(path.join(root, app, 'app.js'), 'utf8');
    modulePrograms(src, path.join(root, app, 'app.js'), { ecmaVersion: 2022, sourceType: 'script' }).forEach(ast => walk(ast, (node) => {
        if (node.type !== 'FunctionDeclaration' || !node.id) return;
        // ⛔ ZoeW កត់កំហុសស្ងាត់ (`quietFailure()` · `quietly()`) ចំណែក ZoeKeyGen ទុក handler ទទេ ➜ ការប្រៀបធៀបមើលរំលងតែការកត់នោះ
        // ⛔ TypeScript (`noUnusedParameters`) ដាក់ `_` មុខប៉ារ៉ាម៉ែត្រដែលមិនប្រើ ➜ ដកវាតែពេលតួ function មិនប្រើឈ្មោះនោះពិត
        const unused = node.params.filter((param) => param.type === 'Identifier' && /^_[a-z]/i.test(param.name)
            && !new RegExp('(?<![\\w$])' + param.name + '(?![\\w$])').test(src.slice(node.body.start, node.body.end))).map((param) => param.name);
        const signature = unused.reduce((text, name) => text.replace(new RegExp('(?<![\\w$])' + name + '(?![\\w$])'), name.slice(1)), src.slice(node.start, node.body.start));
        const body = withoutCastParens(signature + src.slice(node.body.start, node.end))
            .replace(/catch\s*(?:\(\w+\))?\s*\{\s*(?:quietFailure\([^;\n]*\);\s*)?\}/g, 'catch {}')
            .replace(/quietly\((["'])[\w-]+\1\)|\(\) => \{\s*\}/g, '() => {}')
            .split('\n').map((l) => l.trim()).join('\n');
        (fns[node.id.name] = fns[node.id.name] || {})[app] = body;
    }));
}

const shared = Object.keys(fns).filter((n) => Object.keys(fns[n]).length >= 2).sort();
const unexpected = [];
let identical = 0;

for (const name of shared) {
    const where = Object.keys(fns[name]);
    const uniq = new Set(where.map((a) => fns[name][a]));
    if (uniq.size === 1) { identical++; continue; }
    if (name === 'getServerNow') {
        // ZoeW កាន់ sample នាឡិកាអាជីវកម្ម; ZoeKeyGen ផ្ទេរទៅ ZoeLicense។ វាស់ប្រភព និងឥរិយាបថ មិនលើកលែងតាមឈ្មោះទទេ។
        const viewsPath = path.join(root, 'ZoeW', 'audit-module-views.json');
        const views = fs.existsSync(viewsPath) ? JSON.parse(fs.readFileSync(viewsPath, 'utf8')) : {};
        const clock = views['src/core/clock.ts'];
        if (typeof clock === 'string' && sharedClockContract(clock, fns[name].ZoeW, fns[name].ZoeKeyGen)) continue;
    }
    if (EXPECTED_DIVERGENT.has(name)) continue;
    unexpected.push(name + '  (' + where.join(', ') + ')');
}

console.log('shared by >=2 apps: ' + shared.length +
    '   identical: ' + identical +
    '   expected-divergent: ' + (shared.length - identical - unexpected.length) +
    '   UNEXPECTED: ' + unexpected.length);

if (unexpected.length) {
    console.log('\nUNEXPECTED DRIFT (a shared helper that should be one implementation):');
    unexpected.forEach((line) => console.log('  - ' + line));
    console.log('\nរត់ `node tools/audit-tools/shared-fns.js --show <name>` ដើម្បីមើលកូដទាំងអស់ជាប់គ្នា។');
    process.exitCode = 1;
} else {
    console.log('\n✅ គ្មានការបែកគ្នាដែលមិនរំពឹងទុកទេ');
    process.exitCode = 0;
}

const showIdx = process.argv.indexOf('--show');
if (showIdx !== -1) {
    process.argv.slice(showIdx + 1).forEach((name) => {
        console.log('\n########## ' + name + ' ##########');
        APPS.forEach((app) => {
            if (!fns[name] || !fns[name][app]) return;
            console.log('--- ' + app + ' ---');
            console.log(fns[name][app]);
        });
    });
}
