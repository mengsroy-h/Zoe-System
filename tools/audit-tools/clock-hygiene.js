const { modulePrograms } = require('./audit-module-ast');
// ថ្នាក់កំហុស៖ **ការសម្រេចលើ retention/revenue ធ្វើតាមនាឡិកា *ឧបករណ៍* ជំនួសនាឡិកា server។**
//
// បង្អួច ២ ម៉ោង · ៨ ថ្ងៃ · ១៥ ថ្ងៃ សុទ្ធតែប្រៀបធៀប timestamp ធៀបនឹង «ឥឡូវ»។ បើ
// «ឥឡូវ» នោះជា `Date.now()` ឆៅ នោះឧបករណ៍ដែលនាឡិកាខុស (ដែលកើតឡើងពិតលើទូរស័ព្ទ
// ដែលបិទ «កាលបរិច្ឆេទស្វ័យប្រវត្តិ») នឹង៖
//   · ផ្លាស់កញ្ចប់ចូលធុងសំរាម **មុនពេល** ឬ **យឺតជាង** ការពិត
//   · ដកលុយចេញពីស្ថិតិដោយផ្អែកលើបង្អួចដែលមិនទាន់ដល់
// ហើយ **គ្មានអ្វីក្នុង rules ចាប់វាបានទេ** ព្រោះ payload នៅត្រឹមត្រូវតាម schema។
//
// ច្បាប់គម្រោង (CLAUDE.md ➜ «នាឡិកា»)៖ រាល់ timestamp ដែលចូលរួមក្នុងការសម្រេច
// retention/revenue ត្រូវមកពី `getServerNow()`; timer ដែលជា **cosmetic/local
// សុទ្ធសាធ** (PIN lockout · scan debounce · TTL cache · deadline ផ្ទុក script ·
// ចង្វាក់ស៊ុម) នៅតែប្រើ `Date.now()` ឆៅ **ដោយចេតនា**។
//
// ⚠️ មេរៀនដែលកត់ទុកក្នុង CLAUDE.md៖ **ការស្វែងរកតែ `Date.now()` ខកខានចំណុចពិត**
// — `new Date()` (គ្មាន argument) ក៏ជានាឡិកាឧបករណ៍ដែរ (`processScannedCode`
// ធ្លាប់ប្រើវា)។ ដូច្នេះ checker នេះចាប់ **ទាំង ២ ទម្រង់** តាម AST មិនមែន regex។
//
// មេរៀនទី ២ (`network-timeout-test.js` 2.12.1 · `fluid-type-focus-test.js` 2.16.0 ·
// `payload-schema.js` 2.17.3)៖ **ពេលសរសេរ checker ត្រូវសួរថា វាស្កេនឯកសារណាខ្លះ។**
// ដូច្នេះវាស្កេន App ទាំង ២ បូក `license-verify.js` — មិនមែនតែ ZoeW ទេ។
let acorn;
try { acorn = require('acorn'); } catch (e) { console.log('SKIP — ត្រូវការ acorn (npm i acorn)'); process.exit(0); }
const fs = require('fs');
const path = require('path');

const ROOT = process.env.CLOCK_APP_DIR || path.join(__dirname, '../..');

// វាលដែល rules ទទួល ហើយដែលការសម្រេច retention/revenue ពឹងលើ
const SERVER_TIME_FIELDS = new Set([
    'createdAt', 'closedAt', 'deletedAt', 'lockerUpdatedAt',
    'claimedAt', 'finalizedAt', 'issuedAt', 'expiresAt', 'signQueuedAt', 'userRetryAt', 'signedVerifiedAt', 'signedCleanupAt'
]);

// function ដែលអនុញ្ញាតឲ្យប្រើនាឡិកាឧបករណ៍ឆៅ — **រាល់ធាតុមានហេតុផលសរសេរជាប់**។
// កុំបន្ថែមធាតុដោយគ្មានហេតុផលពិត — ធាតុគ្មានហេតុផលនឹងលាក់កំហុសបន្ទាប់។
const LOCAL_CLOCK_OK = {
    'ZoeW/app.js': {
        '<top>': 'ថេរពេល boot splash និង throttle `reg.update()` — cosmetic/local',
        // ⛔ React ៖ ការចុះឈ្មោះ Service Worker ផ្លាស់ពីកម្រិតកំពូលចូល function (lifecycle scope) — កូដដដែល
        registerServiceWorker: 'throttle `reg.update()` ១៥ នាទី — cosmetic/local ហើយវាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ update ភ្លាម)',
        elapsedSince: 'ជាមូលដ្ឋាននៃពិដានល្បឿនទាំងអស់ — អានក្លាក់ឆៅ **ដើម្បីធ្វើឲ្យវាមានសុវត្ថិភាព** (ថយក្រោយ ➜ Infinity); ចាក់សោដោយ `monotonic-gate-test.js`',
        getServerNow: 'និយមន័យរបស់នាឡិកា server ខ្លួនឯង',
        ztoPalmRouteStamp: 'ត្រាពេល cache ផ្លូវ ZTO Palm (Singapore ⇄ Netlify) ក្នុង localStorage និងពេលអានផ្លូវបរាជ័យចុងក្រោយ ៖ វាស់តែតាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ អានផ្លូវម្តងទៀត · ត្រានៅអនាគតមិនទុកចិត្ត) · មិនមែនម៉ោង Sign · retention ឬលុយ ហើយផ្លូវពិតជារបស់ Server',
        serverClockIsTrustworthy: 'ផ្ទៀង wall clock ជាមួយ monotonic ដើម្បីសម្គាល់ភាពមិនប្រាកដ និងស្នើ sample ថ្មី; មិនសម្រេចអាយុកញ្ចប់ដោយ wall clock។',
        noteServerClockSuspensionBase: 'អានមូលដ្ឋានរយៈពេលដេករបស់ APK ពេល wall clock និង monotonic នៅត្រូវគ្នា ដើម្បីសម្គាល់ភាពមិនប្រាកដ; មិនសម្រេចអាយុកញ្ចប់ វគ្គ ឬលុយដោយ wall clock។',
        bridgeServerClockSuspension: 'ផ្ទៀង sample ដែលផ្សារដោយរយៈពេលដេកជាមួយ wall clock និង monotonic ម្តងទៀត; មិនត្រូវ ➜ invalidateServerClock ដដែល។ មិនសម្រេចអាយុកញ្ចប់ វគ្គ ឬលុយដោយ wall clock។',
        getServerClockBounds: 'គណនាព្រំដែនម៉ោង Server ពី sample ដើម និងភាពបន្ត wall/monotonic; session និង retention ប្រើ interval ដោយឡែកពី timestamp estimate។',
        acceptServerClockOffset: 'បង្កើត anchor ពេលទទួល sample Server តែប៉ុណ្ណោះ; ការអានបន្ទាប់ប្រើ monotonic មិនយក wall clock ថ្មី។',
        getZtoPickupVerdict: 'Local import-proof cache freshness only; candidate identity/provider/actor/scope must match and future observations are rejected. Not parcel age, receipt time or revenue time; scan-import-proof and scan-reboot-closure cover TTL boundaries and backward clock.',
        persistZtoImportVerdict: 'Publishes local import-proof observation cache with original verified stamp; device clock only checks bounded freshness, never invents server Sign time or financial receipt.',
        createScanImportProofCache: 'Default device clock for local persisted proof cache inspect/publish/lookup; ageOf rejects future/non-finite stamps, TTL only expires Sign evidence. Binding and exact evidence still required; no money or parcel retention timestamps.',
        runZtoListSyncPreview: 'verifiedAt records local response observation for import-proof cache; verifiedServerAt separately captures server time for business timestamps. Future observations are rejected on recovery.',
        finishCommittedScan: 'Local import-proof TTL only, after committed financial receipt and exact journal identity proof. Future clock stamp holds; expiry retires proven journal without publishing Sign. Exact TTL and backward-clock regression coverage in scan-reboot-closure.',
        finishLocal: 'Sign outbox local retry deadline only; parcel close uses the server clock in applyBarcodeCloseChange. Never a retention or revenue timestamp.',
        processJob: 'Sign outbox local IndexedDB lease/retry deadlines shared by tabs on this device; server journal CAS independently guards photo/05 and uncertain sends are polled, never replayed.',
        signQueueView: 'Sign outbox busy indicator from the local IndexedDB lease; UI only, no receipt or money verdict.',
        discardUnreadablePalmSignJobs: 'Sign outbox local lease check before the explicit owner discard; revision CAS guards the IndexedDB delete, no receipt or money verdict.',
        runPalmSignOutbox: 'Sign outbox local lease/retry scheduling; authoritative receipt ACK and parcel identity checks remain required before local close.',
        actOnQueuedSign: 'Sign outbox local lease check before an explicit user action; revision CAS guards the IndexedDB write, server validates confirmation separately.',
        openChangePinModal: 'ត្រាពេលបើកវគ្គ «🔑 ប្តូរ PIN» (`changeSession.openedAt` · ក្នុង page) — ពិដាន local `PIN_CHANGE_SESSION_MS` វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ ផុតពេល ➜ ផ្ទៀង PIN ម្តងទៀត ដែលជាទិសសុវត្ថិភាព) · មិនប៉ះ retention ឬលុយ',
        changeSecurityPin: 'ពិនិត្យ lease ការងារ Sign ក្នុង IndexedDB មុនអ៊ិនគ្រីបឡើងវិញដោយ PIN ថ្មី — មូលដ្ឋាននាឡិកា local ដដែលនឹងជួរ Sign (`Date.now() + SIGN_OUTBOX_LEASE_MS`) · CAS revision ការពារការ commit · មិនសម្រេចបង្កាន់ដៃ ឬលុយ',
        catchUpSignJobs: 'ជុំតាមក្រោយនៃការអ៊ិនគ្រីបការងារ Sign ឡើងវិញ (ការងារដែល tab ផ្សេងបន្ថែមក្នុងចន្លោះ) — lease local ដូច `changeSecurityPin` · CAS revision · មិនសម្រេចបង្កាន់ដៃ ឬលុយ',
        scheduleScanQueueRetry: 'ត្រាពេលសាក Lookup ម្ដងទៀតនៃ Barcode ក្នុងជួរ «📥» (`retryMark` · ក្នុង page) — ពិដានល្បឿន local វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកភ្លាម) · ម៉ោងចូលប្រវត្តិប្រើ `getServerNow()` ពេលចុច «បញ្ចូល» · មិនប៉ះ retention ឬលុយ',

        verifySecurityPin: 'ការជាប់សោ PIN — local ដោយចេតនា (server មិនស្គាល់វា)',
        appLockLockoutSecondsLeft: 'ការអានវិនាទីដែលនៅសល់នៃការជាប់សោ PIN — local ដោយចេតនា · នាឡិកាថយក្រោយ ➜ រង់ចាំ ១ នាទីពេញពីពេលអាន មិនលើសនេះ (`pin-lockout-clock.test.ts`)',
        registerAppLockFailure: 'ការជាប់សោ PIN នៃអេក្រង់ចាក់សោ App — local ដោយចេតនា ដូច `verifySecurityPin`; ការថយក្រោយមិនដោះសោមុនពេល ហើយ `appLockLockoutSecondsLeft()` កំណត់ត្រឹម ១ នាទី',
        noteAppLockExcuse: 'ត្រាពេលនៃសកម្មភាពដែលនាំអ្នកប្រើចេញពី App ដោយចេតនា (ខល · រើសឯកសារ · ស្កេនជីវមាត្រ) — local សុទ្ធសាធ ហើយអ្នកអានវា (`noteAppLockAway`) ឆ្លងកាត់ `elapsedSince()` ➜ នាឡិកាថយក្រោយ ➜ Infinity ➜ **ចាក់សោ** ដែលជាទិសសុវត្ថិភាព',
        noteAppLockAway: 'ត្រាពេលចេញពី App ក្នុង `sessionStorage` (`zoew_app_away_v1` ៖ ម៉ោងចេញ + រយៈពេលដែលអនុញ្ញាត) — local សុទ្ធសាធ ហើយអ្នកអានវា (`appLockAbsenceNeedsPin`) ឆ្លងកាត់ `elapsedSince()` ➜ នាឡិកាថយក្រោយ ➜ Infinity ➜ **ចាក់សោ** ដែលជាទិសសុវត្ថិភាព',
        fetchCustomerDataTableRows: 'TTL cache និង cooldown ក្រោយបរាជ័យ — local',
        noteTxOutcomeUnknown: 'បង្អួច dedup Sentry «Transaction outcome unknown» ១០ នាទីក្នុង key (database ឬ Project + tenant របស់ adapter + path) — local សុទ្ធសាធ (Firebase និង Supabase ឆ្លងកាត់ function នេះ) · នាឡិកាលោត ➜ key ថ្មី ➜ រាយការណ៍ម្តងទៀតតែប៉ុណ្ណោះ · មិនប៉ះទិន្នន័យ ឬលុយ',
        recheckZtoPickupStatus: 'ត្រាពេលចាប់ផ្តើមជុំ «🔄 ពិនិត្យម្តងទៀត» ដើម្បីរាប់ធាតុរបាដែលជុំនោះមិនបានសួរ — ប្រៀបនឹង `at` នៃសាលក្រម ZTO ដែលជាត្រាពេល local ដដែល · តែចំនួនក្នុង toast · មិនប៉ះទិន្នន័យ ឬលុយ',
        settleServerPickupCleanup: 'ត្រាពេលកញ្ចប់ដែល RPC សម្អាត «យករួច» ជាក្រុមមិនបញ្ចប់ (`pickupCleanupBatch.retryAt` · ក្នុង page) ដើម្បីរំលងវា ១ នាទី ខណៈផ្លូវចាស់ដំណើរការ — ពិដានល្បឿន local វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកភ្លាម) · Server សម្រេចអាយុ ២ ម៉ោងដោយនាឡិកាខ្លួនឯង · មិនសម្រេចលុយ',
        createRetryPace: 'ត្រាពេលសាកចុងក្រោយនៃការងារដែលមិនទាន់ចប់ (`triedAt` · ក្នុង page) ដើម្បីសម្រាកកាន់តែយូរ (≤ ៥ នាទី) មុនសាកម្ដងទៀត — ពិដានល្បឿន local វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកភ្លាម) · មិនសម្រេចលុយ',
        notifyIfSlow: 'ត្រាពេលសារ «យឺត» ចុងក្រោយ (`notifyIfSlow.shownAt` · ក្នុង page) ដើម្បីបង្ហាញសារដដែលតែ ១ ក្នុងគម្លាត — cosmetic/local វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ បង្ហាញ) · មិនសម្រេច retention/លុយ',
        fetchNotifyFeed: 'ពិដានល្បឿនការទាញសារជូនដំណឹង ៦០ វិ. — local ហើយវាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ ទាញ)',
        probeApkRelease: 'ពិដានល្បឿនការសួរ GitHub Release (APK ថ្មី) ២ នាទី · ៣០ វិ. — ត្រាពេល local ដែល `checkApkRelease()` វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សួរម្តងទៀត) · មិនប៉ះទិន្នន័យ ឬលុយ',
        checkForAppUpdate: 'ត្រាស្ថានភាពប៊ូតុង «🔄 ពិនិត្យកំណែថ្មី» (`appUpdateCheck.at` · local · គ្មានការសម្រេចណាអានវា) — ការរង់ចាំការទាញសារដែលកំពុងរត់មានព្រំដែនរចនាសម្ព័ន្ធ (`APP_UPDATE_CHECK_WAIT_MAX` ជុំ) មិនពឹងនាឡិកា · មិនប៉ះទិន្នន័យ ឬលុយ',
        markReleaseAbsent: 'ត្រាពេលដដែលនឹង `probeApkRelease()` (Release ឆ្លើយ 404 ពេលទាញ) — local · វាស់តាម `elapsedSince()`',
        downloadWithStallGuard: 'ពិដាន «ការទាញ APK ឈប់រីក» ៤៥ វិ. — ត្រាពេល progress ចុងក្រោយ local · វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ បោះបង់ ➜ ចុចម្តងទៀតបាន) · មិនប៉ះទិន្នន័យ ឬលុយ',
        sampleScrollHz: 'ចន្លោះ ៥ វិ. រវាងការវាស់ Hz ពេលរមូរ (រៀន Hz ខ្ពស់បំផុតរបស់ឧបករណ៍) — local ហើយវាស់តាម `elapsedSince()` · មិនប៉ះទិន្នន័យ ឬលុយ',
        subscribeWeb: 'ត្រាពេលចុះឈ្មោះ Push/ផ្ញើកាលវិភាគចុងក្រោយ — ពិដានល្បឿន local (២៤ ម៉ោង · ១០ នាទី · ៦ ម៉ោង) វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ ចុះឈ្មោះ/ផ្ញើម្តងទៀត) · មិនប៉ះ retention ឬលុយ · ម៉ោងផុតកំណត់ដែលផ្ញើទៅ server មកពី `getServerNow()`',
        onNativeToken: 'ត្រាពេលចុះឈ្មោះ Push/ផ្ញើកាលវិភាគចុងក្រោយ — ពិដានល្បឿន local (២៤ ម៉ោង · ១០ នាទី · ៦ ម៉ោង) វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ ចុះឈ្មោះ/ផ្ញើម្តងទៀត) · មិនប៉ះ retention ឬលុយ · ម៉ោងផុតកំណត់ដែលផ្ញើទៅ server មកពី `getServerNow()`',
        releaseCameraCaptures: 'ព្រំដែន `before` នៃការបោសឯកសារកាមេរ៉ាបណ្ដោះអាសន្ន JPEG_*.jpg របស់ APK — Java ប្រៀបនឹង `File.lastModified()` ដែលជានាឡិកាឧបករណ៍ដដែល (System.currentTimeMillis) ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() មិនមែន getServerNow() (offset server ធ្វើឲ្យព្រំដែនរំកិល ហើយអាចលុបរូបដែលទើបថត) · ឯកសារដែលការអានកាមេរ៉ាកំពុងហោះ ➜ before = 0 · មិនសរសេរទៅ server · មិនប៉ះ retention ឬលុយ',
        notePalmSignPosition: 'ត្រាពេលទីតាំង GPS ចុងក្រោយក្នុងផ្ទាំង Sign — local សុទ្ធសាធ វាស់តាម `elapsedSince()` (`palmSignCurrentFix()` ៖ ចាស់ជាង ២ នាទី ឬថយក្រោយ ➜ Infinity ➜ មិនប្រើកូអរដោនេ ➜ រូបមានតែម៉ោង) · ម៉ោងលើរូបមកពី `getServerNow()` · មិនប៉ះ retention ឬលុយ',
        startPalmSignCamera: 'ត្រាការរមូរ · ការចាប់ផ្តើមប៉ះ · wheel ចុងក្រោយ ដើម្បីផ្អាកការអាន Barcode ផ្ទាល់របស់ផ្ទាំង Sign រហូតស្ងប់ `PALM_SIGN_SCROLL_PAUSE_MS` (A687 ៖ main thread ទំនេរឲ្យការរមូរ) — local សុទ្ធសាធ វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ អានបន្តភ្លាម) ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (ត្រា getServerNow() ➜ Infinity ➜ មិនផ្អាក) · មិនប៉ះ retention ឬលុយ',
        noteShopDevice: 'ត្រាពេលការផ្ញើឧបករណ៍ហាង Supabase ជោគជ័យ ឬធ្លាក់ (`note_my_device`) — គម្លាតសញ្ញាប្រើ local ៥ នាទី (`SHOP_DEVICE_HEARTBEAT_MS`) និងគម្លាតសាកម្តងទៀត local ៥ នាទី (`SHOP_DEVICE_RETRY_MS`) វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកម្តងទៀត) · មិនសរសេរត្រាពេលទៅ server (ថ្ងៃ `last_seen` មកពី now() របស់ Postgres) · មិនប៉ះ retention ឬលុយ',
        resyncPush: 'ត្រាពេលចុះឈ្មោះ Push/ផ្ញើកាលវិភាគចុងក្រោយ — ពិដានល្បឿន local (២៤ ម៉ោង · ១០ នាទី · ៦ ម៉ោង) វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ ចុះឈ្មោះ/ផ្ញើម្តងទៀត) · មិនប៉ះ retention ឬលុយ · ម៉ោងផុតកំណត់ដែលផ្ញើទៅ server មកពី `getServerNow()`',
        syncExpirySchedule: 'ត្រាពេលចុះឈ្មោះ Push/ផ្ញើកាលវិភាគចុងក្រោយ — ពិដានល្បឿន local (២៤ ម៉ោង · ១០ នាទី · ៦ ម៉ោង) វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ ចុះឈ្មោះ/ផ្ញើម្តងទៀត) · មិនប៉ះ retention ឬលុយ · ម៉ោងផុតកំណត់ដែលផ្ញើទៅ server មកពី `getServerNow()`',
        refreshShopDeviceDirectory: 'ត្រាពេលអានបញ្ជីទូរស័ព្ទហាង Supabase ជោគជ័យ (`list_my_shop_devices` ៖ ឈ្មោះម៉ូដែលក្នុង «💵 ចំណូលប្រចាំថ្ងៃ») — ពិដានល្បឿន local ≤ ១ ដង / `SHOP_DEVICE_LIST_TTL_MS` វាស់តាម elapsedSince() (ថយក្រោយ ➜ Infinity ➜ អានម្តងទៀត) · មិនសរសេរ server · មិនប៉ះ retention ឬលុយ',
        recheckAccountExpiry: 'ត្រាពេលអាន `my_account` ផ្ទាល់នៃការរំលឹកគណនីហាងជិតផុតកំណត់ (`shopExpiryRuntime.checkedAt` · ក្នុង page) — ពិដានល្បឿន local ≤ ១ ដង / `SHOP_EXPIRY_RECHECK_MS` វាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() · មិនសរសេរ server · មិនប៉ះ retention ឬលុយ (ថ្ងៃនៅសល់គណនាពី getServerNow())',
        noteLicenseExpiry: 'ត្រាពេល License ឆ្លើយផ្ទាល់ (`getStatus()` `checkedOnline`) នៃការរំលឹកគណនីហាងជិតផុតកំណត់ (`shopExpiryRuntime.license.at` · ក្នុង page) — វាស់តាម elapsedSince() ថាស្រស់ ≤ `SHOP_EXPIRY_CONFIRM_MS` · `SHOP_EXPIRY_TOAST_FRESH_MS` ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() · មិនសរសេរ server · មិនប៉ះ retention ឬលុយ (ថ្ងៃនៅសល់គណនាពី getServerNow())',
        shopExpiryWantsLicenseCheck: 'ត្រាពេលសុំពិនិត្យ License សម្រាប់ toast រំលឹកគណនីហាង (`shopExpiryRuntime.licenseAskedAt` · ក្នុង page) — ពិដានល្បឿន local ≤ ១ ដង / `SHOP_EXPIRY_RETRY_MS` វាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() · មិនសរសេរ server · មិនប៉ះ retention ឬលុយ',
        settlePushUnsubscribe: 'ត្រាពេល Server ឆ្លើយបដិសេធការបិទ Push (`offFailedAt`) — ពិដានសាកម្តងទៀត local (១៥ នាទី) វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកម្តងទៀត) · មិនប៉ះ retention ឬលុយ',
        seedCustomerTableFromImport: 'ត្រាថា cache តារាងអតិថិជនស្រស់ពេលណា — TTL local ដដែល គ្មានទំនាក់ទំនងនឹង retention ឬលុយ',
        setFastLookupRow: 'ត្រាពេល cache Lookup ក្នុងសតិ — TTL local សុទ្ធសាធ គ្មានទំនាក់ទំនងនឹង retention ឬលុយ',
        scheduleCustomerTableSoonRefresh: 'ត្រាពេលតាំងម៉ោងទាញឡើងវិញ — វាស់តាម elapsedSince() ដែល fail-open ពេលនាឡិកាថយក្រោយ',
        scheduleZtoWarmSoon: 'ត្រាពេលតាំងម៉ោងត្រៀម ZTO ឡើងវិញពេលរវល់ — local សុទ្ធសាធ (មិនប៉ះ retention ឬលុយ) ហើយវាស់តាម elapsedSince() ដែល fail-open ➜ នាឡិកាថយក្រោយ ➜ បោះបង់ ជំនួសការភ្ញាក់រហូត',
        armLookupFocus: 'ត្រាពេលនៃការរង់ចាំ Lookup មុនលើក Keyboard — local សុទ្ធសាធ (មិនប៉ះ retention ឬលុយ) ហើយវាស់តាម elapsedSince() ដែល fail-open ➜ នាឡិកាថយក្រោយ ➜ Keyboard មកភ្លាម មិនជាប់អន្ទាក់',
        scheduleAutoLookupQueueRetry: 'ត្រាពេលចូលជួររង់ចាំ Lookup — វាស់តាម elapsedSince() ដែល fail-open ពេលនាឡិកាថយក្រោយ; local សុទ្ធសាធ គ្មានទំនាក់ទំនងនឹង retention ឬលុយ',
        warmZtoLookupProxyIfConfigured: 'ត្រាពេល warm-up ZTO ក្នុង cooldown ១០ នាទី — local សុទ្ធសាធ និងមិនប៉ះ retention/revenue',
        startLookup: 'ត្រាចាប់ផ្តើមការស្វែងរក សម្រាប់បង្ហាញរយៈពេល «(X វិ.)» — តម្លៃបង្ហាញ local វាស់តាម elapsedSince() (មិនសរសេរ server · មិនប៉ះ retention ឬលុយ)',
        noteLookupFailure: 'cooldown ក្រោយ Lookup បរាជ័យ — local',
        setZtoPickupVerdict: 'ត្រាពេលនៃសាលក្រម ZTO ក្នុង cache localStorage — TTL local សុទ្ធសាធ (មិនចូល Firebase · មិនប៉ះ retention ឬលុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now(): មូលដ្ឋានលាយគ្នាធ្វើឲ្យសាលក្រម *ថ្មី* ត្រូវបោះចោល រាល់ការផ្ទុកឡើងវិញ ➜ ការហៅឥតឈប់ (`clock-basis-test.js`)',
        txReadServerValue: 'ថវិកាអាន token + fetch + body ក្នុងសំណើតែមួយ; elapsedSince() មិនមែន timestamp ទិន្នន័យ ឬច្បាប់លុយ',
        closeZtoSignedBarcodes: 'ត្រាពេលនៃការអានបញ្ជី «ចុះហត្ថលេខា» ZTO ចុងក្រោយ (ព្យាយាម · ជោគជ័យ) — ចន្លោះ `ZTO_SIGNED_SWEEP_GAP_MS`/`ZTO_SIGNED_SWEEP_IDLE_MS` និងការជ្រើសជួរថ្ងៃ local សុទ្ធសាធ (មិនប៉ះ retention ឬលុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() មិនមែន getServerNow(): មូលដ្ឋានលាយគ្នាធ្វើឲ្យ elapsedSince() ត្រឡប់ Infinity ➜ ចន្លោះរលាយ ➜ សួរ ZTO រាល់ជុំ (`clock-basis-test.js`) · ថ្ងៃរបស់សំណួរយកពី getServerNow() ដដែល',
        noteZtoUserActivity: 'ត្រាសកម្មភាពអ្នកប្រើ (ការប៉ះ · គ្រាប់ចុច/scanner) សម្រាប់ល្បឿនអានបញ្ជី «ចុះហត្ថលេខា» (`ztoSignedSweepCadenceMs()` ៖ ZTO_USER_ACTIVE_WINDOW_MS) — ពិដានល្បឿន local សុទ្ធសាធ (មិនសរសេរ Firebase · មិនប៉ះ retention/លុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (ត្រា getServerNow() ➜ Infinity ➜ ល្បឿនបាត់)',
        ztoAbandonCleanupIsHeld: 'ត្រាពេលនៃការរង់ចាំបញ្ជី «ចុះហត្ថលេខា» មុនការសម្អាត ៧ ថ្ងៃ (ZTO-E1 ៖ ពិដាន `ZTO_ABANDON_HOLD_MAX_MS` · ការអានពេញលេញស្រស់ `ZTO_SIGNED_FRESH_MS` · ការភ្ញាក់ពី background `ZTO_ABANDON_RESUME_GAP_MS`) — ពិដានរង់ចាំ local សុទ្ធសាធ (មិនសរសេរ Firebase · មិនប្តូរថេរ retention) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() ដូច `closeZtoSignedBarcodes` (ត្រា `ztoSignedCompleteAt` មកពីទីនោះ) · អាយុកញ្ចប់នៅតែវាស់ដោយ getServerNow() ក្នុង `runAutomaticCleanupRules()`',
        noteZtoShopSweep: 'ត្រាពេលដែល `completeAt` នៃសញ្ញាហាង ZTO ឡើង (`advancedAt` ៖ ការរង់ចាំការសម្អាត ៧ ថ្ងៃលើឧបករណ៍គ្មាន ZTO ចាប់វគ្គថ្មី) — ប្រៀបធៀបតែជាមួយ `ztoAbandonHoldSince` (Date.now() ក្នុង `ztoAbandonCleanupIsHeld`) ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (មូលដ្ឋានដូចគ្នា) · ត្រាដែលចែករំលែកក្នុង database (`activeAt` · `completeAt`) នៅជាម៉ោង Server (getServerNow())',
        fetchZtoPalmListAllPages: 'ត្រាចាប់ផ្តើមការទាញបញ្ជី Palm សម្រាប់បង្ហាញរយៈពេល «⏱ X វិ» (A183 ៖ ម្ចាស់គម្រោងវាស់ល្បឿនធៀប Cookie) — តម្លៃបង្ហាញ local សុទ្ធសាធ (មិនសរសេរ Firebase · មិនប៉ះ retention/លុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (ត្រា getServerNow() ➜ Infinity)',
        palmConfigFor: 'ត្រាពេល Login ZTO Palm (`palmLoginAt`) ៖ អាយុ session វាស់តាម elapsedSince() ដើម្បីដឹងពេល Login ឡើងវិញនៅ background — local សុទ្ធសាធ (fail-open ពេលនាឡិកាថយក្រោយ ➜ Login ឡើងវិញ) មិនប៉ះ retention ឬលុយ',
        noteZtoPalmSessionRejected: 'ពិដានល្បឿន Login ZTO Palm ឡើងវិញពេល ZTO បដិសេធ session (≤ ១ ដង/៦០ វិ.) — local សុទ្ធសាធ (ការពារ risk control ZTO) មិនប៉ះ retention ឬលុយ',
        runZtoPalmRefresh: 'ត្រា `palmLoginAt` · ពេលបរាជ័យ (រង់ចាំ ២ នាទី) នៃ Login ZTO Palm ឡើងវិញ — local វាស់តាម elapsedSince() មិនប៉ះ retention ឬលុយ',
        fetchZtoSignedCodes: 'ត្រាពេលដែលបញ្ជី «ចុះហត្ថលេខា» លើសពិដានទំព័រ (`ztoSignedSplitAt` ៖ ការអានបន្ទាប់ក្នុង `ZTO_SIGNED_SPLIT_MEMO_MS` ទៅតាមថ្ងៃភ្លាម) — ការចងចាំ quota local សុទ្ធសាធ (មិនសរសេរ Firebase · មិនប៉ះ retention/លុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (ត្រា getServerNow() ➜ Infinity ➜ ការចងចាំរលាយ)',
        noteZtoShopSweepError: 'ត្រាពេលដែល listener សញ្ញាហាង ZTO ត្រូវបដិសេធ/បរាជ័យ (`failedAt` ៖ ការភ្ជាប់ឡើងវិញ ≤ ១ ដងក្នុង `ZTO_SHOP_SWEEP_MARK_GAP_MS`) — ពិដានល្បឿន local សុទ្ធសាធ (មិនសរសេរ Firebase) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (ត្រា getServerNow() ➜ Infinity ➜ ភ្ជាប់រាល់ជុំ)',
        retryZtoShopSweepListener: 'ត្រាពេលនៃការភ្ជាប់ listener សញ្ញាហាងឡើងវិញ (`failedAt`) — ពិដានល្បឿន local សុទ្ធសាធ (មិនសរសេរ Firebase) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() ដូច `noteZtoShopSweepError`',
        noteZtoTrashModeError: 'ត្រាពេល listener សញ្ញារបៀបធុងសំរាមហាង (`zoew_settings/zto_trash_mode`) ទទួលកំហុស (`failedAt`) — ពិដានល្បឿនភ្ជាប់ឡើងវិញ local សុទ្ធសាធ (មិនសរសេរ Firebase · មិនប៉ះ retention/លុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (ត្រា getServerNow() ➜ Infinity ➜ ពិដានរលាយ)',
        retryZtoTrashModeListener: 'ត្រាពេលនៃការភ្ជាប់ listener សញ្ញារបៀបធុងសំរាមហាងឡើងវិញ (`failedAt`) — ពិដានល្បឿន local សុទ្ធសាធ ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() ដូច `noteZtoTrashModeError`',
        noteZtoSweepLaneError: 'ត្រាពេល listener វេនអានសាខា (`zoew_settings/zto_sweep_lead`) ទទួលកំហុស (`failedAt`) — ពិដានល្បឿនភ្ជាប់ឡើងវិញ local សុទ្ធសាធ (មិនសរសេរ Firebase · មិនប៉ះ retention/លុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() (ត្រា getServerNow() ➜ Infinity ➜ ពិដានរលាយ) · ត្រាវេន `at` ខ្លួនវាជា getServerNow()',
        retryZtoSweepLaneListener: 'ត្រាពេលនៃការភ្ជាប់ listener វេនអានសាខាឡើងវិញ (`failedAt`) — ពិដានល្បឿន local សុទ្ធសាធ ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() ដូច `noteZtoSweepLaneError`',
        claimZtoSweepLane: 'ត្រាពេលផ្អាកការកក់វេន (`pausedAt`) ពេលការកក់ត្រូវបដិសេធ ឬលើសពិដាន — ការផ្អាក `ZTO_SWEEP_LANE_RETRY_MS` ក្នុង memory សុទ្ធសាធ (មិនសរសេរ Firebase) វាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now(); ត្រាវេនដែលសរសេរ (`at`) ជា getServerNow()',
        holdCollectedSettle: 'ត្រាពេលដែលការបិទកញ្ចប់លើឧបករណ៍នេះចាប់ផ្តើមរង់ចាំ ACK + ការ Sync ចំណូលតាមថ្ងៃយក — ពិដាន `COLLECTED_SETTLE_HOLD_MS` ក្នុង memory សុទ្ធសាធ (ការសម្អាត «យករួច» រង់ចាំ ≤ ២ នាទី) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now(); មិនសរសេរទៅ server ឡើយ',
        sendZtoTrashModeWithdrawal: 'ត្រាពេលដែលឧបករណ៍ផ្ញើការដកត្រារបៀបធុងសំរាមនៃសោខ្លួនឯង (`ztoTrashModeWithdrawnAt` · ពី `withdrawZtoTrashMode()` និង `withdrawLeftZtoTrashModes()`) — ពិដានល្បឿនផ្ញើឡើងវិញ local សុទ្ធសាធ (`withdrawLeftZtoTrashModes()` ៖ ≤ ១ ដង / `ZTO_TRASH_MODE_RETRY_MS` ក្នុងមួយសោ) វាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() · ការលុបសោខ្លួនឯងមិនផ្អែកលើនាឡិកាទេ ➜ មិនប៉ះ retention ឬលុយ',
        ztoTrashModeGapStamp: 'ត្រាពេលផ្ញើនៃពិដានល្បឿនសរសេររបៀបធុងសំរាម (`ztoTrashModeWrote` របស់ `markZtoTrashMode()`) — ផែនទីគម្លាតផ្ញើ local សុទ្ធសាធ (≤ ១ ដង / `ZTO_TRASH_MODE_RETRY_MS`) វាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() · function ជំនួយនេះត្រឡប់តែផែនទីគម្លាត មិនមែនលេខ ➜ `markZtoTrashMode()` និង `markLegacyZtoTrashMode()` លែងនៅក្នុងបញ្ជីនេះ ដូច្នេះ Date.now() ណាមួយក្នុងពួកវា (ឧ. តម្លៃត្រាដែលសរសេរទៅ server ត្រូវតែជា getServerNow()) ក្លាយជាកំហុស',
        noteZtoTrashModeRefused: 'ត្រាពេលដែល rules បដិសេធការសរសេររបៀបធុងសំរាម (`ztoTrashModeRefusal.at`) — ការផ្អាកការសរសេរតាមឧបករណ៍ `ZTO_TRASH_MODE_REFUSED_RETRY_MS` ក្នុង memory សុទ្ធសាធ វាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now(); មិនសរសេរទៅ server ឡើយ',
        pruneZtoTrashMode: 'ត្រាពេលនៃជុំសម្អាតត្រារបៀបធុងសំរាមហាងដែលចាស់ជាង `ZTO_TRASH_MODE_ACTIVE_MS` (`ztoTrashModePrunedAt`) — ពិដានល្បឿន local សុទ្ធសាធ (≤ `ZTO_TRASH_MODE_PRUNE_MAX` សោ / `ZTO_TRASH_MODE_RETRY_MS`) វាស់តាម elapsedSince() · ការសម្រេចថាត្រាចាស់ប្រើ getServerNow() ដែលទុកចិត្តបាន (`cleanupClockIsTrustworthy()`) ➜ មិនប៉ះ retention ឬលុយ',
        runZtoStatusSweep: 'ត្រាពេលនៃជុំបោស ZTO ចុងក្រោយ — ពិដានល្បឿន local សុទ្ធសាធ (មិនប៉ះ retention ឬលុយ) ហើយវាស់តាម elapsedSince() ➜ ⛔ វា **ត្រូវតែ** ជា Date.now() មិនមែន getServerNow(): មូលដ្ឋានលាយគ្នាធ្វើឲ្យ elapsedSince() ត្រឡប់ Infinity ➜ ពិដានរលាយ (`clock-basis-test.js`)',
        sweepZtoReturned: 'ត្រាពេលនៃការអានបញ្ជី «ត្រឡប់» ចុងក្រោយ (`ztoReturnedSweepAt`) — ពិដានល្បឿន local សុទ្ធសាធ វាស់តាម elapsedSince() (មិនប៉ះ retention ឬលុយ)',
        planZtoPalmLap: 'ត្រាពេលចាប់ផ្តើមជុំអានផ្លូវដឹក Palm ជាបាច់ (`ztoPalmLap.at` · A1119) — ពិដានល្បឿន local សុទ្ធសាធ វាស់តាម elapsedSince() (មិនប៉ះ retention ឬលុយ)',
        readZtoPalmLap: 'អាយុភស្តុតាងក្នុងសតិថាកញ្ចប់ផុតកំណត់មិនទាន់ចុះហត្ថលេខា (`ztoPalmProofs` · A1120) និងចម្លើយមិនច្បាស់ (`zto-palm-waits.ts` · A1126) — អាយុ local វាស់តាម elapsedSince() · ការប្រៀបនឹងថ្ងៃផុតកំណត់ប្រើ `serverAt` (ព្រំក្រោមនៃម៉ោង server) ដាច់ដោយឡែក',
        settleZtoPalmRipe: 'ពិដានលើនៃអាយុបញ្ជី «ចុះហត្ថលេខា» ពេញ (`ztoSignedCompleteAt` ≤ ភស្តុតាងចាស់បំផុត · A1120) — អាយុ local វាស់តាម elapsedSince()',
        tickZtoPalmWaits: 'នាឡិការាប់ពេលដែលកញ្ចប់មួយរង់ចាំចម្លើយ ZTO (`kept.tickAt` · A1126) — បូកតែរយៈពេល local រវាងពីរជុំ (ការដេករាប់មិនលើស `ZTO_SIGNED_FRESH_MS`) · ថ្ងៃផុតកំណត់ប្រើ `serverAt`',
        sweepZtoPalmLap: 'ត្រាពេលសួរកញ្ចប់ផុតកំណត់ចុងក្រោយ (`ztoPalmRipe.askedAt` · A1120) — ចន្លោះសាកម្តងទៀត local វាស់តាម elapsedSince() (មិនប៉ះ retention ឬលុយ)',
        settleZtoSignedRead: 'ត្រាពេលនៃបញ្ជី «ចុះហត្ថលេខា» ពេញ (`ztoSignedCompleteAt`) — អាយុ local វាស់តាម elapsedSince() · ការប្រៀបនឹងថ្ងៃផុតកំណត់ប្រើ `ztoSignedCompleteServerAt`',
        closeZtoSignedEntries: 'ត្រាពេលការបិទតាម ZTO ដែលបរាជ័យ (`ztoSignedCloseFailedAt`) — ចន្លោះសាកម្តងទៀត local វាស់តាម elapsedSince() (មិនប៉ះ retention ឬលុយ)',
        askZtoDetails: 'ត្រាពេលសួរ ZTO ម្តងមួយកញ្ចប់ (`ztoStatusAskedAt` · `ztoReturnedTrashAskedAt`) — លំដាប់សួរ និងពិដានល្បឿន local សុទ្ធសាធ (មិនប៉ះ retention ឬលុយ)',
        recordZtoAnswer: 'ត្រាពេលសួរម៉ោងចុះហត្ថលេខាពិត (`ztoSignedTimeProbeAt`) — ពិដានល្បឿន local សុទ្ធសាធ (មិនប៉ះ retention ឬលុយ)',
        notePickupCommitRefused: 'ត្រាពេលការសរសេរ «យករួច» ដែល rules បដិសេធដល់ពិដាន (A657 · `commitRefusedAt` ក្នុង journal លើឧបករណ៍) — គម្លាតសាកម្តងទៀត local (`PICKUP_COMMIT_REFUSED_RETRY_MS` ១០ នាទី) វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកម្តងទៀត) · មិនសរសេរទៅ server · មិនប៉ះ retention ឬលុយ',
        holdTrashPurge: 'ត្រាពេលនៃជួរធុងសំរាមដែល purge មិនទាន់លុបបាន (A942 · `purgeHolds`) ៖ `since` = លើកដំបូង (ប្រាប់ក្រោយ `PURGE_HOLD_NOTICE_MS`) · `at` = លើកចុងក្រោយ (គម្លាត `PURGE_DEDUCTION_RETRY_MS` កើនទ្វេ) — ពិដានល្បឿន local ក្នុង memory សុទ្ធសាធ មិនប៉ះ retention ឬលុយ ហើយវាស់តាម elapsedSince() ➜ ថយក្រោយ = Infinity = សាកភ្លាម',
        notePurgeDeductionWait: 'ត្រាពេលនៃការដកដែល purge ធ្វើជំនួស (A522 · `purgeDeductionWaits`) មិនចុះ — ពិដានល្បឿនព្យាយាមម្តងទៀត local សុទ្ធសាធ (`PURGE_DEDUCTION_RETRY_MS` កើនទ្វេ) វាស់តាម elapsedSince() ➜ ថយក្រោយ = Infinity = ព្យាយាមភ្លាម · មិនប៉ះ retention ឬប្រាក់ (rules + keyed event សម្រេច)',
        notePriceOperationsStuck: 'ត្រាពេលដែលឧបករណ៍នេះឃើញ marker ការកែតម្លៃនីមួយៗលើកដំបូង (`priceOperationSeen`) — grace មុន resume (`PRICE_RESUME_GRACE_MS`) និងមុនបង្ហាញផ្លូវចេញម្ចាស់ (`PRICE_EXIT_GRACE_MS`) local សុទ្ធសាធ វាស់តាម elapsedSince() ➜ ថយក្រោយ = Infinity = មិនរង់ចាំ · មិនប៉ះប្រាក់ (rules + commit atomic សម្រេចម្តងគត់ · A526)',
        attemptDbListenerRecovery: 'ពិដានល្បឿននៃការស្តារ listener — local',
        noteDbListenerAlive: 'ត្រាពេលនៃវឌ្ឍនភាព resync — វាស់ចន្លោះពេលក្នុងវគ្គដដែល មិនមែនការសម្រេច retention/revenue',
        scheduleFirebaseSdkRetry: 'កត់ត្រាពេលព្យាយាមផ្ទុក SDK — ចូលរួមក្នុងពិដានល្បឿន local',
        retryFirebaseSdkNow: 'ពិដានល្បឿននៃការផ្ទុក SDK ឡើងវិញ — local (ដូច attemptDbListenerRecovery)',
        reloadForFirebaseSdk: 'គម្លាតអប្បបរមារវាងការផ្ទុកទំព័រឡើងវិញ — local សុទ្ធសាធ (server មិនស្គាល់វា ហើយវាមិនប៉ះ retention/revenue សោះ)',
        forceDatabaseReconnect: 'គម្លាតអប្បបរមារវាងវដ្តភ្ជាប់ឡើងវិញ — local',
        noteDatabaseLinkUnresponsive: 'ត្រាពេលនៃការផ្តាច់ socket «ងាប់ស្ងាត់» ចុងក្រោយ (≤ ១ ដង/៣០ វិ.) — ពិដានល្បឿន local វាស់តាម `elapsedSince()` · មិនប៉ះ retention ឬលុយ',
        probeDatabaseLiveness: 'ត្រាពេលនៃ round trip ដែលឆ្លើយចុងក្រោយ — local សុទ្ធសាធ ហើយអ្នកអាន (`probeDatabaseLivenessIfIdle`) ឆ្លង `elapsedSince()` ➜ ថយក្រោយ ➜ Infinity ➜ វាស់ (ទិសសុវត្ថិភាព) · ⛔ ត្រូវតែជា Date.now() (`clock-basis-test.js`)',
        scheduleObservation: 'ត្រាពេល REST ដែលទើបអានបាន សម្រាប់អាយុសារបណ្ដាញក្នុងឧបករណ៍ប៉ុណ្ណោះ; មិនសរសេរ timestamp អាជីវកម្ម និងមិនសម្រេចលុយ ឬ retention។',
        setupConnectionRecovery: 'ត្រាពេលដែលទំព័រ hidden ➜ រយៈពេលនៅ background វាស់តាម `elapsedSince()` ដើម្បីសម្រេចវាស់ភាពរស់ពេលត្រឡប់មក — local សុទ្ធសាធ',
        attachInfoListeners: 'ត្រាពេលដែល `.info/connected` ក្លាយជា true (round trip ថ្មី) — local វាស់តាម `elapsedSince()` · មិនប៉ះ retention ឬលុយ',
        createJournalRpc: 'adapter Supabase ៖ RTT របស់ RPC (t0/t1 ➜ offset នាឡិកា server ដូច `.info/serverTimeOffset` ៖ ត្រង់នេះជាអ្នកផ្តល់ getServerNow() មិនមែនអ្នកប្រើ) · ត្រា `queuedAt` របស់ជួរ journal — local សុទ្ធសាធ មិនប៉ះ retention ឬលុយ',
        createPurgeRpc: 'adapter Supabase ៖ RTT របស់ RPC លុបអចិន្ត្រៃយ៍ (ដូច `createJournalRpc`) — local សុទ្ធសាធ មិនសម្រេច retention',
        createLedgerRows: 'ត្រា `queuedAt` របស់ជួរ journal នៃការកែលុយដោយដៃ — local សុទ្ធសាធ មិនប៉ះ retention ឬលុយ',
        createWriteQueue: 'ត្រា `queuedAt` របស់ជួរ journal ដែលរង់ចាំ recovery — local សុទ្ធសាធ មិនប៉ះ retention ឬលុយ',
        generateUniqueId: 'salt នៃ id — មិនមែនការសម្រេច retention',
        syncZtoFinalMarks: 'ត្រាពេលបរាជ័យ/rules បដិសេធ នៃការកត់ Sign · ត្រឡប់ ZTO លើ barcode (`ztoFinalFailedAt` · `ztoFinalRefusedAt`) — គម្លាតសាកម្តងទៀត local វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកម្តងទៀត) · តម្លៃដែលសរសេរទៅ server (`ztoSignedAt`) មកពី `getServerNow()` · មិនប៉ះ retention ឬលុយ',
        beginPickupIntent: 'ត្រាបង្កើត journal v2 ក្នុងឧបករណ៍សម្រាប់ diagnosis; មិនមាន TTL ឬបោះចោល pending តាមអាយុ ហើយមិនសម្រេចលុយ/retention ឬសិទ្ធិ replay។',
        waitForZXingThenInitScanEngine: 'deadline ផ្ទុក script — local',
        confirmLiveScan: 'បង្អួច «២ ស៊ុមជាប់គ្នា» — local',
        processScannedCode: 'debounce ការស្កេនស្ទួន ២.៥ វិ. — local',
        renderLoop: 'ចង្វាក់ស៊ុម (fallback ពី performance.now)',
        loop: 'ចង្វាក់ស៊ុមនៃការស្កេន (fallback ពី performance.now)',
        failDailyArchive: 'ត្រាពេលទាញថ្ងៃចាស់ (A695) បរាជ័យ (`dailyArchiveFailedAt`) — គម្លាតសាកម្តងទៀត local `DAILY_ARCHIVE_RETRY_MS` វាស់តាម `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សាកម្តងទៀត) · បង្ហាញតែប៉ុណ្ណោះ · មិនប៉ះ retention ឬលុយ'
    },
    'ZoeKeyGen/app.js': {
        '<top>': 'ថេរពេល boot splash និង throttle `reg.update()` — cosmetic/local',
        elapsedSince: 'ជាមូលដ្ឋាននៃពិដានល្បឿនទាំងអស់ — អានក្លាក់ឆៅ **ដើម្បីធ្វើឲ្យវាមានសុវត្ថិភាព** (ថយក្រោយ ➜ Infinity); ចាក់សោដោយ `monotonic-gate-test.js`',
        getServerNow: 'និយមន័យរបស់នាឡិកា server ខ្លួនឯង',
        keygenIdleStamp: 'ត្រាសកម្មភាព local ជាគូ wall/monotonic; ភាពមិនប្រាកដបិទ credential idle ដោយសុវត្ថិភាព; keygen-idle-clock វាស់ rollback និង suspension។',
        pinLockoutSecondsLeft: 'វិនាទីដែលនៅសល់នៃការជាប់សោ PIN — local ដោយចេតនា · នាឡិកាថយក្រោយ ➜ រង់ចាំ ១ នាទីពេញពីពេលអាន មិនលើសនេះ (`keygen-pin-session.test.ts`)',
        verifySecurityPin: 'ការជាប់សោ PIN — local ដោយចេតនា',
        forceDatabaseReconnect: 'គម្លាតអប្បបរមារវាងវដ្តភ្ជាប់ឡើងវិញ — local',
        scheduleFirebaseSdkRetry: 'កត់ត្រាពេលព្យាយាមផ្ទុក SDK — ចូលរួមក្នុងពិដានល្បឿន local',
        retryFirebaseSdkNow: 'ពិដានល្បឿននៃការផ្ទុក SDK ឡើងវិញ — local',
        reloadForFirebaseSdk: 'គម្លាតអប្បបរមារវាងការផ្ទុកទំព័រឡើងវិញ — local សុទ្ធសាធ (server មិនស្គាល់វា ហើយវាមិនប៉ះ retention/revenue សោះ)',
        sbApplyDeviceRead: 'ត្រាពេលអានឧបករណ៍ហាងចុងក្រោយ (វាស់តាម `elapsedSince()` សម្រាប់ចន្លោះអាន ១ នាទី) និង offset ម៉ោង Postgres (`zoe_now` ដក ម៉ោងឧបករណ៍ពេលទទួល) — សម្រាប់ចំណុច 🟢 ប៉ុណ្ណោះ · មិនសរសេរ server · មិនប៉ះ retention ឬលុយ',
        sbActivityNow: 'ម៉ោង Postgres ប៉ាន់ = ម៉ោងឧបករណ៍ + offset ពី `zoe_now` (ធ្វើឲ្យស្រស់រាល់នាទី) ➜ អាយុ `last_seen` មិនពឹងម៉ោងកុំព្យូទ័រ Admin · សម្រាប់បង្ហាញប៉ុណ្ណោះ',
    },
    'ZoeW/license-verify.js': {
        getServerNow: 'និយមន័យរបស់នាឡិកា server ខ្លួនឯង',
        readClock: 'អាន wall/monotonic សម្រាប់ភាពបន្ត និងអាយុ request; authoritative status ប្រើ trusted clock; license-clock regression វាស់សំណើឆ្លងការផ្អាក។',
    },
};

// អនុញ្ញាតតែចំណុចកំណត់ពេល local ជាក់លាក់ មិនមែន function ទាំងមូល; server fields/retention នៅផ្ទៀងដដែល។
const LOCAL_CLOCK_SITES = [
    { fn: 'palmSignBackgroundOpen', expression: 'hiddenSince=Date.now()', reason: 'ពេលទំព័រ APK លាក់ដំបូង វាស់ដោយ elapsedSince() សម្រាប់ចន្លោះផ្ញើ Sign ក្នុង background (នាឡិកាថយក្រោយ ➜ Infinity ➜ ឈប់ផ្ញើ fail-closed) · មិនមែនម៉ោង Sign · retention ឬលុយ។' },
    { fn: 'pumpOriginProbes', property: 'at', expression: 'Date.now()', reason: 'ត្រាពេលសួរប្រភពពី ZTO ក្នុង memory ប៉ុណ្ណោះ វាស់ដោយ elapsedSince() សម្រាប់ចន្លោះ ១០ នាទីរវាងការសួរ (នាឡិកាថយក្រោយ ➜ Infinity ➜ សួរម្តងទៀត មានពិដាន ៣ ដង) · មិនមែនអាយុកញ្ចប់ retention ឬលុយ ព្រោះព្រំការដកប្រើនាឡិកា Server។' },
    { fn: 'originSettling', expression: 'stamp=Date.now()', reason: 'ត្រាពេលដែលទូរស័ព្ទនេះឃើញកញ្ចប់មិនស្គាល់ប្រភពហួសពេលដំបូង ក្នុង memory ប៉ុណ្ណោះ វាស់ដោយ elapsedSince() សម្រាប់ការរង់ចាំប្រភព ១៥ នាទី (នាឡិកាថយក្រោយ ➜ Infinity ➜ នៅរង់ចាំ រហូតនាឡិកាហួសត្រាវិញ មិនដកមុន) · មិនមែនអាយុកញ្ចប់ retention ឬលុយ ព្រោះព្រំការដកប្រើនាឡិកា Server។' },
    { fn: 'resaveOrigin', expression: 'state.resaved.set(key,Date.now())', reason: 'ត្រាពេលសាករក្សាប្រភពដែលស្គាល់ក្នុង memory ទុកក្នុងកញ្ចប់ម្តងទៀត វាស់ដោយ elapsedSince() សម្រាប់ចន្លោះ ១ នាទី (នាឡិកាថយក្រោយ ➜ Infinity ➜ សាកម្តងទៀត) · មិនមែនអាយុកញ្ចប់ retention ឬលុយ។' },
    { fn: 'noteKnownOrigins', property: 'at', expression: 'Date.now()', reason: 'ត្រាពេលដែលទូរស័ព្ទនេះស្គាល់ប្រភព ក្នុង memory ប៉ុណ្ណោះ វាស់ដោយ elapsedSince() សម្រាប់រង់ចាំ ១ នាទីមុនរក្សាទុកម្តងទៀត (នាឡិកាថយក្រោយ ➜ Infinity ➜ រក្សាទុកភ្លាម ដែលមិនខុសតម្លៃ); មិនមែនអាយុកញ្ចប់ retention ឬលុយ។' },
    { fn: 'earlyResaveSweep', expression: 'state.earlyAt=Date.now()', reason: 'ចន្លោះ ១ នាទីរវាងការបោសប្រភពដែលស្គាល់ ក្នុង memory ប៉ុណ្ណោះ វាស់ដោយ elapsedSince() (នាឡិកាថយក្រោយ ➜ Infinity ➜ បោសម្តងទៀត); មិនមែនអាយុកញ្ចប់ retention ឬលុយ។' },
    { fn: 'resetOriginProbe', expression: 'originProbeState.baseline=Date.now()', reason: 'ពេលចាប់ផ្តើមការចងចាំប្រភពក្នុង memory សម្រាប់ដឹងថាកញ្ចប់ចាស់ទើបមកដល់ក្រោយ (elapsedSince() ៖ នាឡិកាថយក្រោយ ➜ Infinity ➜ មិនរាប់ថាមកយឺត ៖ រង់ចាំតែពេលទូរស័ព្ទ ZTO កំពុងពិនិត្យ) · មិនមែនអាយុកញ្ចប់ retention ឬលុយ។' },
    { fn: 'runEvidenceRetentionSweep', expression: 'evidenceSweep.at=Date.now()', reason: 'ចន្លោះពេលរវាងការបោសភស្តុតាងក្នុង page (វាស់តាម elapsedSince() ៖ នាឡិកាថយក្រោយ ➜ បោសម្តងទៀត fail-open) · ព្រំអាយុលុបប្រើ getServerNow() និង rules ពិនិត្យ now របស់ server។' },
    { fn: 'runPickupResetBatch', binding: 'value', property: 'at', expression: 'Date.now()', reason: 'ត្រាពេល diagnostic ក្នុង local Reset intent ប៉ុណ្ណោះ; pending reader ផ្ទៀង key/scope/UID មិនអានអាយុ ឬផ្តល់សិទ្ធិ replay ពីត្រានេះ។' },
    { fn: 'restartQueuedSign', expression: 'pendingDeadline(value.row.leaseUntil,Date.now(),SIGN_OUTBOX_LEASE_MS)', reason: 'ផ្ទៀង lease local មុនស្នើចាប់ផ្ដើមថ្មី; Server នៅផ្ទៀង lease/អាយុរបស់ខ្លួន។' },
    { fn: 'restartQueuedSign', call: 'updateJob', argument: 4, expression: 'Date.now()+SIGN_OUTBOX_LEASE_MS', reason: 'កក់សិទ្ធិ IndexedDB ក្នុងឧបករណ៍សម្រាប់ការស្នើដោយដៃ; មិនអនុញ្ញាត Sign ឬកំណត់អាយុកញ្ចប់។' },
    { fn: 'restartQueuedSign', property: 'at', expression: 'Date.now()', reason: 'ត្រាប្រវត្តិការងារនិងការផ្ទៀងក្នុងឧបករណ៍; មិនមែនម៉ោង Sign ឬ retention/លុយ។' },
    { fn: 'restartQueuedSign', property: 'archivedAt', expression: 'Date.now()', reason: 'ត្រាផ្លាស់ទៅសង្គ្រោះ local ប៉ុណ្ណោះ; មិនលុបរូប ឬបញ្ជាក់អាយុសំណើ Server។' },
    { fn: 'createServerClock', expression: 'wallNow=Date.now()', reason: 'ពេលឧបករណ៍ទទួលចម្លើយ Server ៖ គណនា offset និងប្រៀបនាឡិកាពីរ ➜ នេះជាអ្នកផ្តល់ getServerNow() មិនមែនអ្នកប្រើ។ មិនសម្រេចលុយ ឬ retention។' },
    { fn: 'sbTxRun', expression: 'sentAt=Date.now()', reason: 'ត្រាចាប់ផ្តើមការរង់ចាំលទ្ធផល transaction របស់ Supabase វាស់តាម elapsedSince() ៖ ជួនយកអាយុពី zoe_now របស់ Server មុនផ្ញើឡើងវិញ។ អាយុ op សម្រេចដោយម៉ោង Server។' },
    { fn: 'createPickupResetRpc', expression: 'wallStarted=Date.now()', reason: 'ពេលឧបករណ៍ផ្ញើ RPC Reset «យករួច» ៖ បញ្ជូនទៅ noteServerTime() ដើម្បីគណនា offset នាឡិកា server ពីការទៅមក។ មិនសម្រេចលុយ ឬ retention។' },
    { fn: 'createDocsCacheLink', expression: 'lastCacheSaveAt=Date.now()', reason: 'ត្រាពេលរក្សាទុក cache ឯកសារចុងក្រោយ ក្នុង memory ប៉ុណ្ណោះ វាស់ដោយ elapsedSince() សម្រាប់ចន្លោះរវាងការរក្សាទុក (នាឡិកាថយក្រោយ ➜ Infinity ➜ រក្សាទុកឆាប់ជាង)។ មិនប៉ះ retention ឬលុយ។' },
    { fn: 'createWriteSlot', property: 'queuedAt', expression: 'Date.now()', reason: 'ត្រាពេលចូលជួររង់ចាំសរសេរ ក្នុង memory ប៉ុណ្ណោះ វាស់ដោយ elapsedSince() សម្រាប់ឲ្យអ្នករង់ចាំយូរបានវេន (នាឡិកាថយក្រោយ ➜ Infinity ➜ បានវេនមុន)។ មិនសម្រេចលុយ ឬ retention។' },
    { fn: 'sbTransportRpc', expression: 'current.expires_at*1000<=Date.now()', reason: 'ពិនិត្យ expiry របស់ token ដែលបានរក្សាទុកសម្រាប់ health អានសុទ្ធដោយមិន refresh; server នៅផ្ទៀងសិទ្ធិពិត។ មិនសម្រេច retention/លុយ ហើយពិដាន network ប្រើ performance.now។' },
    { fn: 'sbTransportSignOut', expression: 'stored.expires_at*1000>Date.now()+60000', reason: 'ពិនិត្យថាតើ access token ក្នុង storage នៅស្រស់ដើម្បីលុប session ក្នុងឧបករណ៍ភ្លាមមុន best-effort /auth/v1/logout; មិនសម្រេច retention/លុយ។' },
    { fn: 'maintainQueueLifecycle', expression: 'pendingDeadline(value.row.leaseUntil,Date.now(),SIGN_OUTBOX_LEASE_MS)', reason: 'ផ្ទៀង lease ក្នុងឧបករណ៍; កាលលុបប្រើនាឡិកា server ដែលទុកចិត្ត។' },
    { fn: 'deleteQueuedSign', expression: 'pendingDeadline(value.row.leaseUntil,Date.now(),SIGN_OUTBOX_LEASE_MS)', reason: 'ទប់ការលុបពេល worker កំពុងកាន់ lease ក្នុងឧបករណ៍។' },
    { fn: 'deleteQueuedSign', call: 'updateJob', argument: 4, expression: 'Date.now()+SIGN_OUTBOX_LEASE_MS', reason: 'កក់ lease មុនការបោះបង់សំណើលើ server; មិនមែនកាលលុបស្វ័យប្រវត្តិ។' },
    { fn: 'retainSignedJob', property: 'archivedAt', expression: 'Date.now()', reason: 'ត្រារក្សា original ក្នុងឧបករណ៍ មិនបញ្ជាក់ Sign ឬលុបរូប; completion ត្រូវការចម្លើយ status ថ្មី។' },
    { fn: 'previousSignCheck', property: 'at', expression: 'Date.now()', reason: 'ត្រាស្ថានភាពផ្ទៀង local ដែលរក្សាភស្តុតាងមុន; មិនមែនពេល Sign, server proof, retention ឬលុយ។' },
    { fn: 'reconcileHeldSign', call: 'updateJob', argument: 4, expression: 'Date.now()+SIGN_OUTBOX_LEASE_MS', reason: 'lease local សម្រាប់ការអាន status តែមួយ; CAS និងការផ្ទៀង barcode នៅតែចាំបាច់។' },
    { fn: 'checkTrashedParent', property: 'at', expression: 'Date.now()', reason: 'ត្រាពេលផ្ទៀងក្នុង recoveryCheck local ប៉ុណ្ណោះ; Sign/រូបត្រូវការភស្តុតាង server មិនពឹងត្រានេះ។' },
    { fn: 'archiveQueuedSign', expression: 'pendingDeadline(value.row.leaseUntil,Date.now(),SIGN_OUTBOX_LEASE_MS)', reason: 'ផ្ទៀង lease local ក្នុង IndexedDB មុនផ្លាស់ទៅការងារសង្គ្រោះ; មិនជំនួស server CAS។' },
    { fn: 'archiveQueuedSign', property: 'at', expression: 'Date.now()', reason: 'ត្រាពេល diagnosis ក្នុង IndexedDB មិនមែនម៉ោង Sign ឬ retention។' },
    { fn: 'archiveQueuedSign', property: 'archivedAt', expression: 'Date.now()', reason: 'ប្រវត្តិផ្លាស់ទៅ recovery ក្នុងឧបករណ៍; មិនមាន TTL ឬការលុបរូបតាមត្រានេះ។' },
    { fn: 'setRetainedVisibility', expression: 'pendingDeadline(value.row.leaseUntil,Date.now(),SIGN_OUTBOX_LEASE_MS)', reason: 'ផ្ទៀង lease local ក្នុង IndexedDB មុនប្ដូរការបង្ហាញការងាររក្សាទុក; មិនជំនួស server CAS។' },
    { fn: 'recoverQueuedSign', property: 'resumedAt', expression: 'Date.now()', reason: 'ប្រវត្តិចុចបន្តក្នុងឧបករណ៍; request ដើម និង server proof នៅតែចាំបាច់។' },
    { fn: 'recoverQueuedSign', expression: 'pendingDeadline(value.row.leaseUntil,Date.now(),SIGN_OUTBOX_LEASE_MS)', reason: 'អាន lease local ក្នុង IndexedDB ដើម្បីទប់ប្រតិបត្តិការស្របគ្នា; មិនជំនួស server CAS។' },
    { fn: 'recoverQueuedSign', call: 'updateJob', argument: 4, expression: 'Date.now()+SIGN_OUTBOX_LEASE_MS', reason: 'កក់ lease local តាម revision CAS មុនផ្ទៀងសំណើ; មិនមែន server token expiry ឬសិទ្ធិ replay។' },
    { fn: 'waitForPhoto', expression: 'photoGraceEnded(value.job,Date.now())', reason: 'ពិដានពេល local polling ប្តូរទៅ manual hold ប៉ុណ្ណោះ; មិនបញ្ជាក់ signed/photo proof ឬពេលកញ្ចប់។' },
    { fn: 'waitForPhoto', expression: 'value.job.photoGraceStartedAt+PHOTO_GRACE_MS-Date.now()', reason: 'បន្ថយ local poll delay មិនឱ្យលើស grace ដែលចាប់ផ្តើមរួច; មិន reset budget និងមិនមែន server expiry។' },
    { fn: 'waitForPhoto', call: 'updateJob', argument: 3, expression: 'Date.now()+(poll.photoPollDelay||15000)', reason: 'ចង្វាក់សាក photo poll ក្នុង local encrypted queue; proof មកពី server ដដែល។' },
    { fn: 'cancelJob', call: 'updateJob', argument: 3, expression: 'Date.now()+15000', reason: 'រង់ចាំសាក cancellation មិនច្បាស់ម្ដងទៀត មិនបញ្ជាក់ cancel/discard។' },
    { fn: 'refreshBeforeWrite', expression: 'pendingDeadline(value.job.warningRefreshRetryAfter||0,Date.now(),300000)', reason: 'ចង្វាក់ local warning/prewrite refresh; server ផ្ទៀង one-shot intent។' },
    { fn: 'refreshBeforeWrite', call: 'updateJob', argument: 3, expression: 'Date.now()+15000', reason: 'ពេលសាក local queue ខណៈរង់ចាំ authoritative refresh។' },
    { fn: 'refreshBeforeWrite', property: 'warningRefreshRetryAfter', expression: 'Date.now()+300000', reason: 'រក្សាតែ local refresh throttle មិនមែន server token expiry។' },
    { fn: 'refreshDispatchProof', expression: 'pendingDeadline(retryAfter,Date.now(),DISPATCH_REFRESH_GAP_MS)', reason: 'ចង្វាក់ local ការផ្ញើឡើងវិញក្រោយភស្តុតាងចែកចាយថ្មី (ផ្ញើភ្លាមលើកដំបូង ក្នុង ៥ នាទីបន្ទាប់រង់ចាំ ១៥ វិ.); Server ផ្ទៀងភស្តុតាង និង reservation ដដែល។' },
    { fn: 'refreshDispatchProof', property: 'dispatchRefreshRetryAfter', expression: 'Date.now()+DISPATCH_REFRESH_GAP_MS', reason: 'រក្សាតែ local throttle នៃការផ្ញើឡើងវិញ មិនមែនអាយុភស្តុតាងលើ Server។' },
    { fn: 'refreshDispatchProof', expression: 'Date.now()+15000', reason: 'ពេលសាក local queue (ផ្ញើឡើងវិញ ឬអាន status មិនច្បាស់); ក្រោមពិដាន ១៥ វិ. របស់ waiting(); មិនផ្ញើចែកចាយ ឬ Sign ស្ទួន។' },
    { fn: 'createNativeWriteRecovery', call: 'safeStoreSet', argument: 2, expression: 'Date.now()', reason: 'ត្រាពិដានការអាន root `zoew_write_receipts` ក្នុងឧបករណ៍ (≤ ១ ដងក្នុង `NATIVE_RECEIPT_PURGE_GAP_MS`) វាស់ដោយ `elapsedSince()` (ថយក្រោយ ➜ Infinity ➜ សម្អាតភ្លាម); receipt ដែលលុបនៅធៀប `at` នឹង `getServerNow()` ហើយ rules ផ្ទៀង `now` របស់ server — មិនមែន retention ឬលុយ។' }
];

// ឯកសារដែលមាននាឡិកា server ផ្ទាល់ខ្លួន ➜ ត្រូវមាន getServerNow() និងផ្លូវធ្វើឲ្យ offset ស្រស់
const CLOCK_OWNERS = {
    'ZoeW/app.js': /\.info\/serverTimeOffset/,
    'ZoeKeyGen/app.js': /ZoeLicense\.syncServerTime/,
    'ZoeW/license-verify.js': /headers\.get\(\s*['"]date['"]\s*\)/i
};

const CLOCK_ACCESSORS = {
    'ZoeW/app.js': /function getServerNow\(\)/,
    'ZoeKeyGen/app.js': /function getServerNow\(\)\s*\{[\s\S]{0,120}?ZoeLicense\.getServerNow\(\)/,
    'ZoeW/license-verify.js': /function getServerNow\(\)\s*\{[\s\S]{0,120}?getTrustedServerNow\(\)/
};

const FILES = Object.keys(LOCAL_CLOCK_OK);

let pass = 0, fail = 0;
function ok(label) { pass++; console.log('   ok    ' + label); }
function bad(label, detail) {
    fail++;
    console.log('  FAIL   ' + label + (detail !== undefined ? '\n         ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
}
function check(cond, label, detail) { cond ? ok(label) : bad(label, detail); }

function isRawClock(node) {
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed &&
        node.callee.object.type === 'Identifier' && node.callee.object.name === 'Date' &&
        node.callee.property.name === 'now') return true;
    return node.type === 'NewExpression' && node.callee.type === 'Identifier' &&
        node.callee.name === 'Date' && node.arguments.length === 0;
}

// The wall-clock fragment is an opaque logout-intent nonce fallback, never a time verdict.
// Match only the exact token assignment inside note()'s randomUUID failure handler.
const LOCAL_LOGOUT_NONCE_REASON = 'ត្រានាឡិកាក្នុង nonce local បម្រុងពេល randomUUID បរាជ័យ; គ្រាន់តែ identity សម្រាប់ logout/ACK មិនមែន timestamp, expiry, retention ឬលុយ។';
function localLogoutNonceSite(rel, fn, ancestors, code, node) {
    if (!['ZoeW/app.js', 'ZoeKeyGen/app.js'].includes(rel) || fn !== 'createLocalLogoutIntentStore') return false;
    const assignment = ancestors.find(a => a.type === 'AssignmentExpression' && a.operator === '='
        && a.left.type === 'Identifier' && a.left.name === 'token' && a.right.start <= node.start && a.right.end >= node.end
        && code.slice(a.right.start, a.right.end).replace(/\s+/g, '') === "Date.now().toString(36)+':'+Math.random().toString(36).slice(2)");
    return !!(LOCAL_LOGOUT_NONCE_REASON && assignment
        && ancestors.some(a => a.type === 'CatchClause' && a.body.start <= assignment.start && a.body.end >= assignment.end)
        && ancestors.some(a => a.type === 'Property' && !a.computed && fieldNameOf(a) === 'note'
            && a.value.type === 'FunctionExpression' && a.value.body.start <= assignment.start && a.value.body.end >= assignment.end));
}

function containsRawClock(node) {
    let found = false;
    (function scan(n) {
        if (!n || typeof n.type !== 'string' || found) return;
        if (isRawClock(n)) { found = true; return; }
        for (const k of Object.keys(n)) {
            if (k === 'loc' || k === 'start' || k === 'end') continue;
            const v = n[k];
            if (Array.isArray(v)) v.forEach(scan);
            else if (v && typeof v.type === 'string') scan(v);
        }
    })(node);
    return found;
}

function fieldNameOf(node) {
    if (node.type === 'Property') {
        if (node.computed) return null;
        return node.key.type === 'Identifier' ? node.key.name : (node.key.type === 'Literal' ? String(node.key.value) : null);
    }
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && !node.left.computed) {
        return node.left.property.type === 'Identifier' ? node.left.property.name : null;
    }
    return null;
}

function memberFieldOf(node) {
    if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') return node.property.name;
    return null;
}

function nonceClassification(code, rel = 'ZoeW/app.js') {
    const ancestors = [];
    const decisions = [];
    (function walk(node) {
        if (!node || typeof node.type !== 'string') return;
        ancestors.push(node);
        if (isRawClock(node)) decisions.push(localLogoutNonceSite(rel, 'createLocalLogoutIntentStore', ancestors, code, node));
        for (const [key, value] of Object.entries(node)) {
            if (['loc', 'start', 'end'].includes(key)) continue;
            if (Array.isArray(value)) value.forEach(walk);
            else if (value && typeof value.type === 'string') walk(value);
        }
        ancestors.pop();
    })(acorn.parse(code, { ecmaVersion: 'latest' }));
    return decisions;
}
const nonceControl = "function createLocalLogoutIntentStore(){ return { note(){ let token; try { token=crypto.randomUUID(); } catch(e){ token=Date.now().toString(36)+':'+Math.random().toString(36).slice(2); } } }; }";
check(nonceClassification(nonceControl).join() === 'true' && nonceClassification(nonceControl, 'ZoeKeyGen/app.js').join() === 'true',
    'nonce classifier: opaque fallback token នៅក្នុង catch របស់ note() ទទួលបានទាំងពីរ App');
check(nonceClassification(nonceControl.replace('token=Date.now()', 'createdAt=Date.now()')).join() === 'false',
    'nonce classifier: timestamp assignment ក្នុង method ដដែលនៅតែបដិសេធ');
check(nonceClassification(nonceControl.replace('note(){', 'restore(){')).join() === 'false',
    'nonce classifier: method ផ្សេងក្នុង factory ដដែលនៅតែបដិសេធ');
check(nonceClassification(nonceControl.replace("try { token=crypto.randomUUID(); } catch(e){", '{')).join() === 'false',
    'nonce classifier: token assignment ក្រៅ catch នៅតែបដិសេធ');

for (const rel of FILES) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) { bad(rel + ': រកឯកសារមិនឃើញ'); continue; }
    const code = fs.readFileSync(file, 'utf8');
    let programs;
    try { programs = modulePrograms(code, file, { ecmaVersion: 2022, locations: true }); }
    catch (e) { bad(rel + ': parse មិនបាន', e.message); continue; }

    const allow = LOCAL_CLOCK_OK[rel];
    const stack = [];
    const ancestors = [];
    const seenSites = new Set();
    let seenLogoutNonce = 0;
    const offenders = [];
    const seenFns = new Set();
    const fieldViolations = [];
    const compareViolations = [];

    programs.forEach(ast => (function walk(node) {
        if (!node || typeof node.type !== 'string') return;
        ancestors.push(node);
        let pushed = false;
        if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
            stack.push((node.id && node.id.name) || '<anon>');
            pushed = true;
        }

        if (isRawClock(node)) {
            const named = stack.filter((n) => n !== '<anon>');
            const fn = named.length ? named[named.length - 1] : '<top>';
            seenFns.add(fn);
            const nonceSite = localLogoutNonceSite(rel, fn, ancestors, code, node);
            if (nonceSite) seenLogoutNonce++;
            const site = rel === 'ZoeW/app.js' && LOCAL_CLOCK_SITES.find((entry) => entry.fn === fn && ancestors.some((ancestor) => {
                let expression = ancestor;
                if (entry.call) {
                    if (ancestor.type !== 'CallExpression' || ancestor.callee.type !== 'Identifier' || ancestor.callee.name !== entry.call) return false;
                    expression = ancestor.arguments[entry.argument];
                } else if (entry.property) {
                    if (ancestor.type !== 'Property' || fieldNameOf(ancestor) !== entry.property) return false;
                    if (entry.binding && !ancestors.some((owner) => owner.type === 'VariableDeclarator'
                        && owner.id.type === 'Identifier' && owner.id.name === entry.binding
                        && owner.init?.type === 'ObjectExpression' && owner.init.properties.includes(ancestor))) return false;
                    expression = ancestor.value;
                }
                return expression && expression.start <= node.start && expression.end >= node.end
                    && code.slice(expression.start, expression.end).replace(/\s+/g, '') === entry.expression;
            }));
            if (site) seenSites.add(site);
            if (!nonceSite && !site && !Object.prototype.hasOwnProperty.call(allow, fn)) {
                offenders.push(rel + ':' + node.loc.start.line + '  ក្នុង `' + fn + '()`');
            }
        }

        // វាល timestamp ដែលចូល Firebase ត្រូវមកពី getServerNow() — មិនមែននាឡិកាឧបករណ៍
        const fieldName = fieldNameOf(node);
        if (fieldName && SERVER_TIME_FIELDS.has(fieldName)) {
            const value = node.type === 'Property' ? node.value : node.right;
            if (value && containsRawClock(value)) {
                fieldViolations.push(rel + ':' + node.loc.start.line + '  `' + fieldName + '` សរសេរពីនាឡិកាឧបករណ៍');
            }
        }

        // ការប្រៀបធៀបបង្អួច (`now - item.closedAt > TWO_HOURS_MS`) ត្រូវប្រើនាឡិកា server
        if (node.type === 'BinaryExpression') {
            const leftField = memberFieldOf(node.left);
            const rightField = memberFieldOf(node.right);
            if (leftField && SERVER_TIME_FIELDS.has(leftField) && containsRawClock(node.right)) {
                compareViolations.push(rel + ':' + node.loc.start.line + '  `' + leftField + '` ធៀបនឹងនាឡិកាឧបករណ៍');
            }
            if (rightField && SERVER_TIME_FIELDS.has(rightField) && containsRawClock(node.left)) {
                compareViolations.push(rel + ':' + node.loc.start.line + '  `' + rightField + '` ធៀបនឹងនាឡិកាឧបករណ៍');
            }
        }

        for (const k of Object.keys(node)) {
            if (k === 'loc' || k === 'start' || k === 'end') continue;
            const v = node[k];
            if (Array.isArray(v)) v.forEach(walk);
            else if (v && typeof v.type === 'string') walk(v);
        }
        if (pushed) stack.pop();
        ancestors.pop();
    })(ast));

    check(offenders.length === 0,
        rel + ': នាឡិកាឧបករណ៍ឆៅ ស្ថិតតែក្នុង function ដែលមានហេតុផលសរសេរជាប់',
        offenders.join('\n         '));

    check(fieldViolations.length === 0,
        rel + ': គ្មានវាល timestamp ណាសរសេរពី `Date.now()`/`new Date()`',
        fieldViolations.join('\n         '));

    check(compareViolations.length === 0,
        rel + ': គ្មានការប្រៀបធៀបបង្អួច retention នឹងនាឡិកាឧបករណ៍',
        compareViolations.join('\n         '));

    // ២ ខាង៖ ធាតុ allowlist ដែលលែងប្រើ ត្រូវដកចេញ បើមិនដូច្នេះវាលាក់កំហុសបន្ទាប់
    if (rel === 'ZoeW/app.js') check(LOCAL_CLOCK_SITES.every((site) => site.reason && seenSites.has(site)),
        'ZoeW/src/**: local scheduling sites មានហេតុផល និងមិនមានធាតុងាប់', LOCAL_CLOCK_SITES.filter((site) => !seenSites.has(site)).map((site) => site.fn + ': ' + site.expression));

    if (rel === 'ZoeW/app.js' || rel === 'ZoeKeyGen/app.js') check(seenLogoutNonce === 1,
        rel + ': nonce fallback មានហេតុផល និងមានតែកន្លែងចាត់តាំង token ត្រឹមត្រូវក្នុង catch នៃ note()', seenLogoutNonce);

    const dead = Object.keys(allow).filter((fn) => !seenFns.has(fn));
    check(dead.length === 0, rel + ': បញ្ជីអនុញ្ញាតគ្មានធាតុងាប់ (សិទ្ធិតូចបំផុត)', dead);

    if (CLOCK_OWNERS[rel]) {
        check(CLOCK_ACCESSORS[rel].test(code),
            rel + ': មាន accessor នាឡិកា Server រួម (ឥរិយាបថវាស់ដោយ clock, license និង keygen regression)');
        check(CLOCK_OWNERS[rel].test(code),
            rel + ': offset នៃនាឡិកា server ត្រូវធ្វើឲ្យស្រស់ពីប្រភពពិត');
    }
}

// ការសម្រេចរបស់ការសម្អាតស្វ័យប្រវត្តិ ត្រូវឈរលើនាឡិកា server ទាំងស្រុង
const zoew = fs.existsSync(path.join(ROOT, 'ZoeW/app.js')) ? fs.readFileSync(path.join(ROOT, 'ZoeW/app.js'), 'utf8') : '';
if (zoew) {
    for (const fn of ['runAutomaticCleanupRules', 'claimAndCleanupItem', 'proveCleanupCollected', 'selectCleanupRow', 'cleanupMoveOf', 'finishCleanup', 'barcodeCloseIsRipe']) {
        const m = new RegExp('function ' + fn + '\\s*\\([^)]*\\)\\s*\\{').exec(zoew);
        if (!m) { bad('ZoeW/src/**: រក `' + fn + '()` មិនឃើញ'); continue; }
        let i = zoew.indexOf('{', m.index), depth = 0, end = i;
        for (; end < zoew.length; end++) {
            if (zoew[end] === '{') depth++;
            else if (zoew[end] === '}') { depth--; if (!depth) break; }
        }
        const body = zoew.slice(i, end + 1);
        check(!/\bDate\.now\(\)/.test(body) && !/new Date\(\s*\)/.test(body),
            'ZoeW/src/**: `' + fn + '()` មិនប៉ះនាឡិកាឧបករណ៍សោះ');
    }
}

console.log('\n' + (fail ? 'FAIL ' + fail + ' / ជោគជ័យ ' + pass : 'PASS ' + pass + '/' + pass));
process.exit(fail ? 1 : 0);
