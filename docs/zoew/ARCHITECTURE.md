# ស្ថាបត្យកម្មរបស់ ZoeW React

## ១. ហេតុអ្វីរចនាបែបនេះ

ZoeW ប្រើ React + TypeScript ក្នុង `src/**` សម្រាប់អតិថិជនពិត និងលុយពិត។ React ជាម្ចាស់ DOM តែមួយ៖
កូដមុខងារសរសេរ state ហើយ component គូរពី state (មើលផ្នែក ១១)។ ការបំបែកស្រទាប់មិនមែនជាសិទ្ធិកែតក្កវិជ្ជាអាជីវកម្មទេ;
ព្រំដែន និងតារាង លុប/ដក រស់នៅ [`CLAUDE.md`](../../CLAUDE.md) · ច្បាប់តាមផ្នែក (លុយ · ការសរសេរ · បណ្តាញ · ZTO …) រស់នៅ [`.claude/rules/`](../../.claude/rules/)។
ប្រវត្តិផ្ទេរ និងការវាស់ parity រស់នៅ [បណ្ណសារ](../HISTORY-ARCHIVE.md) ផ្នែក ៦ មិនមែនជាភស្តុតាងថា source បច្ចុប្បន្នស្មើ snapshot ចាស់ទេ។

---

## ២. ស្រទាប់

```
┌─────────────────────────────────────────────────────────────┐
│  src/app/          React ៖ ម្ចាស់ DOM តែមួយ                  │
│    components/       សំបក App (AppShell)                     │
│    components/<ផ្នែក>/  ការគូរទាំងអស់ (មើលផ្នែក ១០)            │
│    behaviors/        កាយវិការ · PTR · ចលនាផ្ទាំង · ការលាក់របា │
│                      · ម៉ាស៊ីនស្កេន hardware (តាម ref)         │
│    hooks/            useStore() · useStoreValue() ·          │
│                      useStoreFields()                        │
│    lifecycle/        boot ជាដំណាក់ · scope · សំបក native ·   │
│                      ប្រវត្តិថយក្រោយ · ស្រទាប់ Back/Escape    │
│    refs.ts           ref តាមឈ្មោះ (focus · តម្លៃ input · វាស់) │
│    flush.ts          commitNow() ➜ DOM ចុះមុនការវាស់          │
│    actions.ts        onAct() ➜ ចុះបញ្ជីសកម្មភាព               │
├─────────────────────────────────────────────────────────────┤
│  src/platform/     web ធៀប Android native (Capacitor) ៖       │
│                     អ្នកសម្រេចតែមួយ · Export/Share/Print ·    │
│                     ជីវមាត្រ Keystore · URL របស់ Function     │
├─────────────────────────────────────────────────────────────┤
│  src/ui/           *តក្កវិជ្ជា* នៃការគូរ (ប្រអប់ · ម៉ឺនុយ ·      │
│                     ទំព័រ · toast · ប្រវត្តិ) ➜ សរសេរ state     │
├─────────────────────────────────────────────────────────────┤
│  src/features/     មុខងារអាជីវកម្ម (ស្កេន · Locker · ZTO ·   │
│                     នាំចូល · Export · របាយការណ៍ · សុវត្ថិភាព)  │
├─────────────────────────────────────────────────────────────┤
│  src/domain/       ច្បាប់លុយសុទ្ធសាធ (ledger · pickup ·       │
│                     collected · cleanup · barcode · registry) │
├─────────────────────────────────────────────────────────────┤
│  src/services/     បណ្តាញ · Firebase · អាដាប់ទ័រ Supabase ·   │
│                     listener · crypto · កាមេរ៉ា · ម៉ាស៊ីនស្កេន  │
├─────────────────────────────────────────────────────────────┤
│  src/core/         ឃ្លាំង state (រួម viewState · ប្រអប់) ·    │
│                     នាឡិកា · storage · តំបន់ម៉ោង · សកម្មភាព   │
└─────────────────────────────────────────────────────────────┘
```

### ទិសនៃ import

- `src/core` **មិន import កូដណាមួយពីស្រទាប់លើវា**។ អនុញ្ញាតតែ `import type` (បាត់ពេល build) តាមបញ្ជី `CORE_TYPES` ក្នុង `structure-ratchet.test.ts`។
- `src/domain` និង `src/services` **មិន import ឡើងលើ** ទៅ `src/app` · `src/features` · `src/ui`។ រូបមន្ត ថេរ និង state ដែលប្រើរួម រស់នៅស្រទាប់ក្រោម។
- អ្វីដែលស្រទាប់ក្រោមត្រូវហៅពីលើ (សារ · ការគូរ · PIN · សាលក្រម ZTO) ជាធាតុមាន type ក្នុង `src/core/app-calls.ts`។ `connectAppCalls()`
  (`src/app/lifecycle/app-calls.ts`) ចុះឈ្មោះតារាងទាំងមូលក្នុង `main.tsx` មុន render។ អ្នកហៅមើលឃើញ `showToast(…)` ធម្មតា។
- កូដលុយ (`src/domain` និង `price-operation` · `manual-adjust` · `scan-pending` · `scan-operation` ក្នុង `src/services`) **មិនសរសេរសារ toast** ៖ វាត្រឡប់លទ្ធផល
  ឬពេលលទ្ធផលមកដល់ក្រោយ function ចប់ (ការសរសេរនៅផ្ទៃក្រោយ) រាយ `tellMoneyOutcome({ kind: … })`។ ប្រភេទលទ្ធផលទាំងអស់នៅ `src/core/money-outcome.ts`
  ហើយអក្សរខ្មែរដែលអ្នកប្រើឃើញនៅ `src/features/money-messages.ts` តែមួយកន្លែង។ អ្នកយាម ៖ ច្បាប់ ៦ នៃ `structure-ratchet.test.ts` · `money-messages.test.ts`។
- មិនទាន់ចុះឈ្មោះ ➜ ការហៅ throw និងរាយការណ៍ ហើយ `initFirebase()` ឈប់មុនអាន Config ➜ គ្មាន Database ➜ គ្មានការសម្អាត ឬការសរសេរលុយ។
- លើកលែងតែមួយ ៖ `src/services/palm-sign-transport.ts` import ៥ ឯកសារពី `src/features` ព្រោះ Sign ប្រើច្បាប់បិទ barcode និងឯកសារ ZTO ជាប់សោដោយផ្ទាល់។
  បញ្ជី និងហេតុផលម្តងមួយ ៖ `SERVICES_UPWARD` ក្នុង `structure-ratchet.test.ts` (រួញបាន តែរីកមិនបាន)។

### ឯកសារធំដែលបំបែកតាមទំនួលខុសត្រូវ

អ្នកហៅនៅ import ពីឯកសារដើមដដែល (ឯកសារដើម export បន្ត) ៖ ម៉ូឌុលខាងស្តាំកាន់ផ្នែកសុទ្ធ ឬទំនួលខុសត្រូវតែមួយ។

| ឯកសារដើម | ម៉ូឌុល | ទំនួលខុសត្រូវ |
|---|---|---|
| `domain/pickup.ts` | `pickup-marks` · `pickup-plan` · `pickup-day` · `pickup-journal` | សញ្ញា «យករួច» · ផែនការបិទ/បើក · ថ្ងៃរាប់ · កំណត់ត្រាដែលរក្សាទុក |
| `domain/cleanup.ts` | `cleanup-claim` · `cleanup-finish` (បូក `cleanup-row` · `cleanup-journal` · `cleanup-ledger` · `cleanup-trash-slot`) | ការទាមទារជួរមួយ · ការបញ្ចប់លុយ និងធុង |
| `features/barcode-ops.ts` · `features/entry-ops.ts` | `close-flow` · `barcode-remove` | លំហូររួមនៃការបិទ/បើក (barcode មួយ និងជួរទាំងមូល) · ការដក |
| `features/restore.ts` | `restore-standing` · `restore-merge` · `restore-ledger` · `restore-claims` | សិទ្ធិស្តារ · ការបញ្ចូលជួរ · លុយដែលត្រូវបូកវិញ · registry |
| `features/scan-queue.ts` | `scan-queue-import` · `scan-shared` | ការបញ្ចូលជួរស្កេន · អ្វីដែលអេក្រង់ស្កេនប្រើរួម |
| `features/sheet-import.ts` | `sheet-import-config` · `sheet-import-write` · `customer-table-rows` · `customer-table-timing` | ការកំណត់ និង API · ការសរសេរទៅ Sheet · តារាងអតិថិជន |
| `features/auto-lookup.ts` | `auto-lookup-state` · `lookup-store` · `lookup-answer-text` · `services/lookup-request` | ការស្វែងរកដែលកំពុងរត់ · ចម្លើយក្នុងឧបករណ៍ · អក្សរនៃចម្លើយ · សំណើ |
| `features/zto-list-sync.ts` | `zto-list-model` · `zto-list-fetch` · `zto-palm-pull` · `zto-import-rows` · `zto-import-preview` · `zto-import-text` · `zto-list-import` | រូបរាងបញ្ជី · ការអាន · ការទាញ Palm · ជួរ · ការមើលមុន · អក្សរ · ការនាំចូល |
| `features/zto-status.ts` | `zto-status-queue` · `zto-status-work` · `zto-signed-sweep` · `zto-returned-standing` · `zto-status-reset` · `zto-sync-bar` · `zto-switches` · `services/zto-verdicts` | អ្នកដែលត្រូវសួរ · ការជ្រើសមួយជុំ · បញ្ជីចុះហត្ថលេខា · បញ្ជីត្រឡប់ · ការសម្អាត · របា · កុងតាក់ · សាលក្រម |
| `features/palm-sign-outbox.ts` | `palm-sign-rules` · `palm-sign-context` · `palm-sign-steps` · `palm-sign-queue-view` · `palm-sign-runner` | ការសម្រេច · បរិបទ · ជំហានផ្ញើ · ទិដ្ឋភាពជួរ · អ្នករត់ជួរ |
| `features/pin.ts` · `features/app-lock.ts` | `pin-flow` · `pin-unlock` · `app-lock-screen` · `biometric-state` | ការសួរ PIN · ការដោះសោ · អេក្រង់សោ · ក្រយៅដៃ |
| `app/behaviors/modal-keyboard.ts` | `glide-curve` · `modal-glide` · `keyboard-view` · `keyboard-memory` · `page-field-raise` | ចលនាប្រអប់ · ទំហំពេល keyboard ឡើង · ការចងចាំកម្ពស់ · ប្រអប់អក្សរក្នុងទំព័រ |

ការបំបែកពិនិត្យដោយឧបករណ៍ពីរ ៖ `split-equivalence.mjs` (ប្រកាសដែលផ្លាស់កន្លែងត្រូវដដែលគ្រប់ token) និង `split-trace.mjs` (function ដែលបំបែកខាងក្នុងត្រូវហៅ រង់ចាំ
និងរក្សាទុកដូចមុន លើសេណារីយ៉ូចៃដន្យដដែល)។ function ថ្មីមិនលើស ២០០ បន្ទាត់ ហើយ function ចាស់ដែលវែងជាងនេះមានហេតុផលម្តងមួយក្នុង `OLD_LONG` (`structure-ratchet.test.ts`) ៖
កាយវិការនៅតំបន់ហាម ត្រូវសាកលើទូរស័ព្ទពិត · `createNativeWriteRecovery()` និង `pickupIntentTracker()` ៖ state ក្នុង object មួយ ធ្វើឲ្យ JS ពេលបើក App លើសកម្រិត (`bundle-split.test.ts`) ព្រោះឈ្មោះ property មិនត្រូវបានបង្រួម។

រោងចក្រ closure របស់ Supabase `createSupabaseTransport()` · `createAuth()` · `createSupabaseSdk()` បំបែកដោយមិនបើក state ៖ function កម្រិតម៉ូឌុល (`sbTransport*` · `sbAuth*` · `sbIdTokenResult` · `sbDatabaseOf`)
ទទួល context ដែលមាន type (`TransportParts` · `AuthCore`) ហើយអាន ឬសរសេរ `let` ក្នុង factory តាម getter/setter តែប៉ុណ្ណោះ (`p.live` · `c.st`)។ តួរបស់វាដដែលគ្រប់ token ក្រោយដកបុព្វបទ `p.` · `c.`។

កូដលុយរបស់ Supabase ៖ `runTransaction()` ➜ `sbTxRun()` · `recoverWrites()` ➜ `sbRecoverRunning()` (តួទាំងមូល ហៅដូច IIFE ចាស់)។
⛔ មិនបន្ថែម `await` លើផ្លូវដែលចម្លើយ server ត្រូវបានអនុវត្ត ៖ `await` លើ function async ថ្មីមួយ ពន្យាកូដបន្ទាប់ ១ microtask ហើយ echo របស់ server អាចមកដល់មុន (`supabase-zto-import-perf.test.ts`)។
function ដែលហៅពីចន្លោះ ត្រូវជា function ធម្មតា ឬជាតួទាំងមូលដែលហៅដូច IIFE ចាស់ (`sbTxRun` · `sbRecoverRunning`)។ `split-trace.mjs` ធៀបដានកូដចាស់ និងថ្មី (`supabase-transaction` · `recover-writes`)
តែមិនឃើញលំដាប់ microtask ក្នុងជំហានតែមួយទេ ➜ តេស្តឥរិយាបថពិតនៅតែចាំបាច់។

ESLint ៖ កូដ `src` ទាំងអស់បើកច្បាប់ `recommended` របស់ ESLint និង typescript-eslint។ នៅបិទតែ `no-control-regex` (សោ RTDB បដិសេធតួអក្សរបញ្ជាដោយចេតនា) និង `preserve-caught-error`
(`cause` អាចនាំទិន្នន័យអតិថិជនទៅ Sentry)។ ឯកសារជាប់សោទុក `no-empty` (`LOCKED_WITH_EMPTY_CATCH`) និង `no-useless-assignment` (`LOCKED_WITH_DEAD_STORE`) ៖ បញ្ជីរួញបាន តែរីកមិនបាន (`lint-strict.test.ts`)។

### ការបង្គត់ប្រាក់

`src/core/money.ts` ជាកន្លែងតែមួយដែលបង្គត់ជាសេន ៖ `roundMoney()` (ដុល្លារ) · `moneyCents()` (សេនគត់)។ កន្លះសេនបង្គត់ចេញពីសូន្យ តាមអត្ថបទទសភាគ ដូច `round(numeric, 2)` របស់ PostgreSQL ៖
`1.005` ➜ `1.01` · `2.675` ➜ `2.68` · `-1.005` ➜ `-1.01`។ តម្លៃដែលមិនមែនជាលេខ (`NaN` · `Infinity`) មិនក្លាយជា 0 នៅទីនេះទេ ៖ អ្នកហៅបដិសេធវាមុនរក្សាទុក។

⛔ **វដ្ត import ក្នុងស្រទាប់ `src/features` ត្រូវបានទទួលយក តែរីកមិនបាន** ៖ function នៃដែនមុខងារផ្សេងៗហៅគ្នាទៅវិញទៅមក។ ESM ដោះស្រាយវដ្តនៃ *function declaration* បានត្រឹមត្រូវ
(hoisting) ហើយ bundler រៀបលំដាប់ឲ្យ។ ការបំបែកវដ្តដោយបង្កើតស្រទាប់សិប្បនិម្មិត
នឹងផ្លាស់ទីកូដដោយគ្មានហេតុផលអាជីវកម្ម ➜ ហានិភ័យដោយគ្មានផលចំណេញ។ ទំហំវដ្តនីមួយៗចាក់សោក្នុង `structure-ratchet.test.ts` (`LOOPS`) ៖ វដ្តថ្មី ឬវដ្តដែលធំជាង ➜ ក្រហម; រួញបាន ➜ បន្ថយលេខ។ ឯកសារជាប់សោ (ZTO · កាយវិការ) កាន់វដ្តធំបំផុតភាគច្រើន។

---

## ៣. ឃ្លាំង state ដែលប្រកាសការប្រែ

ឃ្លាំងមុខងារសំខាន់ក្នុង `src/core/state.ts` ៖

| ឃ្លាំង | អ្វីដែលវាកាន់ |
|---|---|
| `firebaseState` | ការតភ្ជាប់ · listener · auth · នាឡិកា server |
| `dataState` | ប្រវត្តិ · ធុងសំរាម · ledger · អត្រាប្រាក់ |
| `scanState` | កាមេរ៉ា · ម៉ាស៊ីនស្កេន · barcode ដែលរង់ចាំ |
| `uiState` | ប្រអប់ (`modalDisplay`) · តម្រង · ទំព័រ · ផ្ទាំង · របា Slide · ម៉ឺនុយ · Locker · ចលនា |
| `securityState` | PIN · ក្រយៅដៃ · សោ App · កូនសោ Lookup |
| `lookupState` | តារាងអតិថិជន · ការត្រៀម ZTO |
| `sheetImportState` | ដំណើរការនាំចូល Excel |
| `ztoState` | សាលក្រម ZTO · ជុំបោស · ការទាញបញ្ជី |

បូក **`viewState`** (`src/core/view-state.ts`) ៖ អត្ថបទ · ស្លាក · ទង់រវល់ ·
ស្ថានភាពប៊ូតុង ជា state ដែល JSX អាន ➜ កូដមុខងារមិនសរសេរ `textContent` ·
`disabled` · `style.display` ចូល DOM ដោយផ្ទាល់ទេ។
`ptrState` · `scrollThumbState` និង `chromeTrackState` ក្នុង `state.ts` កាន់ទិដ្ឋភាពចលនាដាច់ដោយឡែក ដើម្បីឲ្យ component របស់វាជាវតែការប្រែដែលពាក់ព័ន្ធ។
`uiState.chromeTrackShift` ជាវាលស្ងាត់ (`markQuiet`) ៖ ការសរសេររាល់ស៊ុមរមូរមិនប្រែ `uiState` ទេ តែចម្លងទៅ `chromeTrackState` ➜ មានតែ `PageTabBar` (អថេរ `--tabbar-shift` លើរបាផ្ទាល់) និងថ្នាក់ body `chrome-tracking` ជាវ។

ឃ្លាំងនីមួយៗជា **Proxy** ៖ ការសរសេរ `dataState.scanHistory = x` ត្រូវចាប់
ហើយជូនដំណឹងក្នុង microtask តែមួយ។ React ជាវតាម `useSyncExternalStore`។

⛔ **អត្ថប្រយោជន៍សំខាន់** ៖ កូដមុខងារ **មិនបាច់ដឹងអំពី React សោះ**
ហើយ React មិនបាច់ដឹងអំពីកូដមុខងារ។ ស្នាមភ្ជាប់មានតែមួយ។

⚠️ ពេលកែ *ខាងក្នុង* វត្ថុ (ឧ. ប្តូរវាលនៃ item ដោយមិនប្តូរ array) Proxy
មើលមិនឃើញ ➜ ត្រូវហៅ `store.touch()` ។ `renderHistory()` ធ្វើវារួចហើយ។

---

## ៤. ធនធានខាងក្រៅដែល **មិន** bundle

| ឯកសារ | ហេតុអ្វី |
|---|---|
| `public/firebase-loader.js` | ផ្លូវស្តារ «SDK ផ្ទុកមិនបាន» ពឹងលើការពិតដែលថា SDK ជាធនធានខាងក្រៅដែលអាចធ្លាក់ |
| `public/license-seat-config.js` · `public/license-seat-client.js` | ការកំណត់ និង client កៅអី License ដែលផ្ទុកមុន `license-verify.js` |
| `public/license-verify.js` | ⛔ ត្រូវ **byte-identical** ជាមួយ App ដទៃ — bundle ➜ វាលែងដូច |
| `public/error-reporting.js` | ដូចគ្នា; ហើយវាត្រូវផ្ទុក **មុន** កូដ App ដើម្បីចាប់កំហុស boot |
| `public/vendor/zxing-wasm.js` · `.wasm` | ត្រូវនៅ origin ដដែល ➜ ស្កេនដើរក្រៅបណ្តាញ |
| `public/vendor/xlsx.full.min.js` | ផ្ទុកយឺតតាមតម្រូវការ; ឯកសារ vendor នៅ origin របស់ App |
| `public/boot-flags.js` | ត្រូវរត់ **មុន stylesheet** (ច្បាប់ iOS standalone) |

---

## ៥. Service Worker

`src/sw/sw.ts` ដើរ cache-first ហើយបញ្ជីសំបកមិនសរសេរដោយដៃ ៖ `vite.config.mts` អាន `dist/` ពិតក្រោយ build
រួចចាក់វាចូល ៖

- **សំបកស្នូល** (`cache.addAll` — atomic) ៖ `index.html` · `guide.html` ·
  bundle និង CSS ដែលមាន hash · helper · engine ស្កេន
- **សំបកស្រេចចិត្ត** ៖ SheetJS · manifest · រូបតំណាង
- **ឯកសារពេលបើក App** ៖ `index` (អេក្រង់) · `engine` (លុយ និងទិន្នន័យ ៖ core · domain · services · platform) · `react`។ ផ្ទាំង «នាំចូល Excel» ·
  «API ស្វែងរកអតិថិជន» និង «ពិនិត្យសុខភាព» ផ្ទុកពេល App ទំនេរ (`src/app/later-screens.ts`) ហើយនៅក្នុងសំបក offline ដដែល។ កម្រិតទំហំ ៖ `bundle-split.test.ts`។
- **សំបក backend** ៖ chunk `supabase-backend` (`__BACKEND_SHELL__`) ដំឡើងតែពេល cache មុនធ្លាប់ប្រើវា ➜ ហាង Firebase មិនទាញវា
- ⛔ `.map` **មិនចូល cache** (វាធំ ហើយមានតែ devtools ទេដែលសុំ)
- រាល់ការទាញដែលចាក់ចូល cache (install · ធ្វើឲ្យស្រស់ · cache miss) ប្រើ `cache: 'no-cache'` ➜ HTTP cache ចាស់លើឧបករណ៍មិនពុល
  cache របស់ SW
- ⛔ **deploy ថ្មីមកតាម install ជាក្រុមតែមួយផ្លូវ** ៖ ការធ្វើឲ្យស្រស់ខាងក្រោយសរសេរតែពេល `sw.js` លើ server នៅជាកំណែ
  `CACHE_VERSION` ខ្លួនឯង (`shellDeployIsCurrent()`) ➜ SW ចាស់ដែលនៅគ្រប់គ្រង (install ថ្មីធ្លាក់) មិនលាយ `index.html` ថ្មី
  ជាមួយ asset ចាស់ក្នុង cache (ក្រៅបណ្តាញ App ស) — មើល [`.claude/rules/network.md`](../../.claude/rules/network.md) ជួរ «Service worker»

---

## ៦. ចុះបញ្ជីសកម្មភាព

សកម្មភាពដែល React ហៅតាម `onAct()` ឆ្លង `lookupAction()` ដែលអនុញ្ញាតតែ function ក្នុង
`ACTION_REGISTRY` (`src/app/action-registry.ts`)។ ចុះបញ្ជីនេះកែដោយដៃ ហើយ import function ពី module ម្ចាស់របស់វា;
`ACTION_NAMES` ដេរីវេពី key របស់ចុះបញ្ជី។ `data-act` ជា attribute សម្រាប់ពិពណ៌នា និងការវាស់។

TypeScript ផ្ទៀង import ពេល build។ ឈ្មោះសកម្មភាពដែលមិនស្គាល់ត្រូវបដិសេធពេលរត់;
ការភ្ជាប់ឈ្មោះប៊ូតុងត្រូវផ្ទៀងដោយតេស្ត។ `ACTION_ALLOWLIST` ក្នុង `src/core/runtime.ts`
ជាកញ្ចក់សម្រាប់ audit build និង checker; App ផលិតកម្មមិន import វាទេ។

---

## ៧. ដំណើរការចាប់ផ្តើម

1. `index.html` ➜ `boot-flags.js` (ទង់ iOS · ទង់ Android native · font) ➜
   `zxing-wasm` · `firebase-loader` · `license-seat-config` · `license-seat-client` · `license-verify` · `error-reporting`
2. `src/main.tsx` ➜ `createRoot(#root).render(<App/>)`
3. `<App>` ➜ `useLayoutEffect` ➜ microtask ➜ `bootApplication(scope)`
   (`src/app/lifecycle/boot.ts`) ➜ unmount ➜ `scope.dispose()`
4. ដំណាក់ដែលមានឈ្មោះ តាមលំដាប់ ៖
   `bootShell` (សំបក · សោ App · Service Worker · សំបក native) ➜ `load` ➜
   `startCoreServices` (Sentry · License · Setup Link · Firebase) ➜
   `startPeriodicTasks` ➜ `startScanEngine` ➜ `startInteractions` (កាយវិការ ·
   PTR) ➜ `startGlobalDismissals` ➜ `revealAppAfterBoot`

⛔ **ជំហានទី ៣ ប្រើ `useLayoutEffect` + microtask** ៖ boot ត្រូវរត់ក្រោយ DOM ចុះ
តែមុនការគូរ (ដូច `<script>` នៅចុង `<body>`) — ហើយ **ក្រៅ** lifecycle
របស់ React ព្រោះកូដមុខងារហៅ `commitNow()` (`flushSync`) ដែល React ហាមក្នុង effect។

⛔ **`scope.onLoad()` រត់ភ្លាមពេល `load` បាញ់រួច** ៖ React អាច mount *ក្រោយ*
`load` ➜ អ្នកស្តាប់នឹងមិនបាញ់ជារៀងរហូត ➜ App មិនចាប់ផ្តើមសោះ ដោយស្ងាត់។

⛔ **២ ប្រភេទនៃការចាប់ផ្តើម** (`src/platform/lifecycle-scope.ts`) ៖ listener និង
interval ដែលដំណាក់ boot ចាក់ផ្ទាល់ ឆ្លងកាត់ `scope.listen()`/`scope.every()`
(ដកវិញពេល unmount); ការចាប់ផ្តើមដែលចាក់ listener ខាងក្នុងខ្លួន (Firebase ·
កាយវិការ · PTR) ឆ្លងកាត់ `oncePerPage()` ➜ StrictMode/HMR មិនបង្កើតស្ទួន។

---

## ៨. `#root` និង layout

`app.css` សរសេរ `body { display: flex; flex-direction: column; }` ហើយផ្តល់
`order:` ដល់របាខាងលើ និងរបា Tab នៅ `≥992px` ➜ ច្បាប់ទាំងនោះសន្មតថាធាតុ
ជា **កូនផ្ទាល់របស់ body**។

`#root { display: contents; }` (ក្នុង `src/styles/react-root.css`) ដក
ធាតុរុំចេញពីដើមឈើ layout ➜ ខ្សែសង្វាក់ flex · កម្ពស់ · និងម្ចាស់នៃការរមូរ
នៅដដែលបេះបិទ។ ⛔ កុំប្តូរទៅ `display: block`។

---

## ៩. ប្រភពការពិត និងឧបករណ៍ផលិតកូដ

`src/**` ជា **ប្រភពការពិតតែមួយ** ហើយកែដោយដៃ ⛔ គ្មានឧបករណ៍ណាសរសេរជាន់ `src/` ទេ។ ឯកសារដែល **ផលិត** ៖

| ឯកសារ | ផលិតដោយ | ហេតុអ្វី |
|---|---|---|
| `dist-audit/**` | `tools/audit-tools/zoew/scripts/build-audit.mjs` | build វាស់សម្រាប់ `tools/audit-tools/` (មិន commit) |
| `tools/audit-tools/money-core.js` | `npm run money:core` | កូដលុយពិតសម្រាប់ `check-money.cmd` (អ្នកយាមភាពស្រស់) |
| `tools/audit-tools/zoew/runtime/generated-state.json` | ⛔ **ស្ថិរ** (បញ្ជីវាល state ៖ ឈ្មោះ · តម្លៃដំបូង) | build វាស់ (`build-audit` · `checker-view` · `expose-globals`) ប្រើវាដើម្បីបង្ហាញវាលទាំងនោះជាឈ្មោះ global ដែល checker អាន |

បញ្ជី slot (ផ្នែក ១០) រស់នៅ `tools/audit-tools/zoew/scripts/slot-registry.cjs` ហើយ `slot:check` ផ្ទៀងផ្ទាត់វាទល់នឹង `REACT_OWNED_IDS`
(`src/app/slot-resets.ts`) និង component ដែល export ពិត ➜ វាមិនមែនបញ្ជីរឹងឯករាជ្យទេ។

---

## ១០. ការគូរ ៖ slot និង element slot

component របស់ React ឈរក្នុងសំបក (`AppShell`) តាម **id** — បញ្ជីរស់នៅ
`tools/audit-tools/zoew/scripts/slot-registry.cjs`។ មាន ២ រូបរាង ៖

| រូបរាង | React ជាម្ចាស់អ្វី | ហេតុអ្វីប្រើវា |
|---|---|---|
| **slot** | *មាតិកា* នៃធាតុដែលមានស្រាប់ | ធាតុនោះជាផ្នែកនៃសំបក ➜ id · class · style របស់វាត្រូវនៅដដែល |
| **element slot** | *ធាតុទាំងមូល* | form control ដែលតម្លៃរបស់វាជា state ៖ ការទុកឲ្យ DOM កាន់តម្លៃ ខណៈ React គូរជម្រើស បង្កើតការប្រណាំងលំដាប់ |

### បញ្ជីពេញលេញ (28 slot · 7 element slot)

| id ក្នុង `index.html` | Component | រូបរាង |
|---|---|---|
| `historyTableBody` | `HistoryTableBody` | slot |
| `entryListTableBody` | `EntryListTableBody` | slot |
| `lockerListTableBody` | `LockerListTableBody` | slot |
| `trashSummaryBox` | `TrashSummaryBox` | slot |
| `deletedTableBody` | `TrashTableBody` | slot |
| `monthlyReportBody` | `MonthlyReportBody` | slot |
| `dailyStatsContainer` | `DailyStatsCards` | slot |
| `collectedStatsContainer` | `CollectedStatsCards` | slot |
| `customerDataTableBody` | `CustomerTableBody` | slot |
| `healthCheckList` | `HealthCheckList` | slot |
| `barcodeListContainer` | `BarcodeListContainer` | slot |
| `lockerGrid` | `LockerGrid` | slot |
| `menuContentContainer` | `MoreMenuContent` | slot |
| `phoneSuggestBox` | `PhoneSuggestList` | slot |
| `recentPhonesList` | `RecentPhonesOptions` | slot |
| `ztoSyncBanner` | `ZtoSyncBanner` | slot |
| `ztoSyncList` | `ZtoSyncList` | slot |
| `ztoListSyncBody` | `ZtoListSyncBody` | slot |
| `pdfExportPrintArea` | `PdfPrintArea` | slot |
| `toastContainer` | `ToastList` | slot |
| `siConfigSummary` | `SiConfigSummary` | slot |
| `siConfigMsg` | `SiConfigMsg` | slot |
| `siFileMsg` | `SiFileMsg` | slot |
| `siMapMsg` | `SiMapMsg` | slot |
| `siActionMsg` | `SiActionMsg` | slot |
| `siClearMsg` | `SiClearMsg` | slot |
| `siChips` | `SiChips` | slot |
| `siPreviewBody` | `SiPreviewBody` | slot |
| `monthlyReportMonthSel` | `MonthlyReportMonthSelect` | element slot |
| `lockerListFilter` | `LockerListFilterSelect` | element slot |
| `siSheetSel` | `SiSheetSelect` | element slot |
| `siMapBarcode` | `SiMapBarcode` | element slot |
| `siMapDod` | `SiMapDod` | element slot |
| `siMapCod` | `SiMapCod` | element slot |
| `siMapPhone` | `SiMapPhone` | element slot |

### លំនាំតែមួយ

```
renderX()  ➜  គណនា model សុទ្ធ  ➜  uiState.xView = model  ➜  touch()
                                          ↓
                            <XComponent> អាន uiState.xView
```

⛔ កូដមុខងារហៅ `renderX()` ហើយមិនដឹងថា React មានវត្តមានសោះ។

⛔ **ពេលកូដបន្ទាប់ *វាស់* អ្វីដែលទើបផ្សាយ ត្រូវហៅ `commitNow()`**
(`flushSync` លើរាល់ឃ្លាំង) ជាមុន — បើមិនដូច្នេះវាវាស់ DOM **មុនការគូរ** ឧ.
`showGlobalMoreMenu()` វាស់ទទឹងម៉ឺនុយមុនធាតុចុះ ➜ គ្មានការទាញចូលវិញ ➜
ម៉ឺនុយហៀរក្រៅអេក្រង់។ helper របស់ `refs.ts` ដែលវាស់ (`elementSize()` ·
`setScrollTop()` · `focusField()`) ហៅវាខ្លួនឯង។

### ⛔ កូដ imperative មិនត្រូវប៉ះ **កូន** របស់ធាតុដែល React ជាម្ចាស់

`el.textContent = ''` · `innerHTML` · `appendChild` · `removeChild` លើ slot ដកកូនរបស់
React ចេញពីក្រោមវា ➜ ការគូរបន្ទាប់ហៅ `removeChild` លើ node ដែលលែងនៅ ➜
`NotFoundError` ➜ **React បោះបង់ root ទាំងមូល ➜ App ក្លាយជាអេក្រង់ស**។ ហើយទិន្នន័យ
នៅក្នុង store ➜ ការគូរលើកក្រោយនាំវាត្រឡប់មកវិញ (ទិន្នន័យអតិថិជនក្រោយចាកចេញ)។

ការសម្អាត phone suggestions និង logout ត្រូវប្តូរ store តាមម្ចាស់ slot ខាងក្រោម។ ប្រវត្តិ និងការវាស់អានតាម
[`HISTORY.md`](../HISTORY.md) និង [`HISTORY-ARCHIVE.md`](../HISTORY-ARCHIVE.md)។

ច្បាប់ ៖

| ត្រូវការ | ធ្វើ |
|---|---|
| សម្អាតមាតិកា slot | កែ **store** (`uiState.xView = null`) — React សម្អាតខ្លួនឯង |
| សម្អាតតាមបញ្ជី id (ឧ. ពេលចាកចេញ) | `blankElementById(id)` (`src/app/slot-resets.ts`) ៖ slot ➜ store · input ➜ ref · អត្ថបទ ➜ `viewState` — id មិនស្គាល់ ➜ `false` ➜ `npm test` ធ្លាក់ |
| បន្ថែម slot ថ្មី | ចុះឈ្មោះក្នុង `tools/audit-tools/zoew/scripts/slot-registry.cjs` · បន្ថែមករណីក្នុង `resetReactOwned()` និង `REACT_OWNED_IDS` (`slot:check` ធ្លាក់បើ ២ បញ្ជីឃ្លាតគ្នា) · បន្ថែមជួរក្នុងតារាងខាងលើ (`doc:check`) |

អ្នកយាម ៖ `npm run slot:check` (ក្នុង `verify`) ស្កេន AST នៃ `.ts` ទាំងអស់ក្នុង `src/`
(រួម `src/app/` ដែល behavior កាន់ធាតុតាម ref) រកការប៉ះកូនរបស់ id ដែល **ដេរីវេពី
`SLOTS`/`ELEMENT_SLOTS` ពិត** — ទាំងដោយផ្ទាល់ (`const box = elementOf('phoneSuggestBox')`
➜ `phoneSuggestBox` ជាទាំង slot និង ref) និងតាមរង្វិលជុំលើបញ្ជី id។ ការស្កេនមានព្រំដែនអប្បបរមា ដើម្បីមិនចាត់ថតទទេថាជាជោគជ័យ។
ក្នុងកូដមុខងារ `purity:check` ហាមការប៉ះ DOM ទាំងស្រុង។

### ⛔ ប្រភេទរបស់ទិដ្ឋភាពដែល component អាន

`uiState.healthRows` មាន type `HealthRow[]` (មិនមែន `any`) ➜ អ្នកសាងជួរដែលត្រឡប់
**ខ្សែអក្សរ HTML** ត្រូវ TypeScript បដិសេធពេល build។ Component ទទួលទិន្នន័យមានរូបរាង ហើយគូរតាម JSX។

### ⛔ សកម្មភាពនៃធាតុដែល React គូរ

រាល់ការចុចឆ្លងកាត់ **`onAct(...)`** (`onClick` របស់ React) ➜ `act()` ➜
`lookupAction()` ដែលពិនិត្យឈ្មោះក្នុង `ACTION_REGISTRY`។ ⛔ **គ្មាន listener នៅកម្រិត
`document` ទៀតទេ** ៖ ការគូរទាំងអស់ជា JSX (គ្មាន HTML ជាខ្សែអក្សរណាចូល DOM) ➜
listener ទី ២ នឹងធ្វើឲ្យសកម្មភាពរត់ **ពីរដង** (ច្បាប់ ៤ នៃ «CSP and `data-act`» —
ធ្ងន់បំផុតលើការលុប)។

⛔ `data-act` · `data-a1` លើប៊ូតុងម៉ឺនុយ (...) នៅជា attribute **ពណ៌នា** សុទ្ធ
(ឧបករណ៍វាស់ `wiring` · `csp-enforced` អានវា) តែគ្មានអ្វីស្តាប់វាទេ។
⛔ `src/` គ្មាន helper ដែលសាង HTML ជាខ្សែអក្សរ — JSX គូរពី model (`buildHistoryRowModel()` ·
`buildTrashRowModel()` · `healthRow()` · `ztoListGroupModel()`)។

### ⛔ ច្រកចេញ (escape hatch) — អ្វីតែមួយគត់ដែលមិនមែន JSX

React ជាអ្នកសរសេរ **តែមួយ** នៃអ្វីៗក្នុង `#root` ៖ រចនាសម្ព័ន្ធ · class · style · attribute ·
អត្ថបទ · ព្រឹត្តិការណ៍របស់ធាតុ (`onClick` · `onInput` · `onFocus` · `onDrop` …)។ អ្វីខាងក្រោមជា
ប្រតិបត្តិការដែល **React ខ្លួនឯងគ្មានទម្រង់ប្រកាស (declarative)** ហើយឯកសាររបស់ React ណែនាំ
ឲ្យធ្វើតាម ref — ពួកវារស់នៅ **កន្លែងកំណត់** ហើយ `npm run purity:check` រាប់វាជាមួយ **ហេតុផល
និងពិដានចំនួន** (ការសរសេរថ្មីក្រៅកន្លែងទាំងនេះ ➜ ធ្លាក់)៖

| កន្លែង | អ្វី | ហេតុអ្វីមិនមែន JSX |
|---|---|---|
| `src/app/refs.ts` | focus · blur · ជ្រើសអត្ថបទ · បើកផ្ទាំងជ្រើសឯកសារ · `scrollTop` · `scrollIntoView` · `animate()` (FLIP) · តម្លៃ input | React គ្មាន prop សម្រាប់វា — input ជា **uncontrolled** ដោយចេតនា (ផ្នែក ១១) |
| `DocumentEffects` | class/overflow លើ `<body>` · អថេរ CSS លើ `<html>` (`--chrome-*`) · `document.title` | ក្រៅ `#root` ➜ `useLayoutEffect` ពី state (លំនាំរបស់ React សម្រាប់ធាតុក្រៅ root) |
| `<video>` (`srcObject` · `muted` · `play()`) | stream កាមេរ៉ា/QR តាម `videoElement()` · attribute `muted` ក្នុង ref callback | React គ្មាន prop `srcObject` · React មិនសរសេរ attribute `muted` (បញ្ហា React #10389 · iOS autoplay) |
| `app/behaviors/panel-motion.ts` | listener `touch*` native លើផ្ទាំង/តារាង | React ចាក់ listener `touch*` ជា **passive** នៅ root ➜ `preventDefault()` របស់ iOS handoff មិនដើរ |
| listener លើ `document` · `window` · `visualViewport` | កាយវិការ PTR · ម៉ាស៊ីនស្កេន hardware · ការរមូរ/ប្តូរទំហំ | ព្រឹត្តិការណ៍ទូទាំងទំព័រ (មិនមែនធាតុរបស់ React) |
| `src/platform/document-io.ts` | `<link rel=preconnect>` · `<script>` loader · `<a download>` បណ្តោះអាសន្ន · `<canvas>`/`Image` ក្រៅអេក្រង់ · ការរមូរ document | ក្រៅ `#root` ឬមិនដែលភ្ជាប់ document |
| `public/boot-flags.js` | class `ios-standalone` · `native-android` · `boot-instant` លើ `<html>` · ប្តូរ `media` របស់ font | ត្រូវរត់ **មុន** stylesheet និងមុន React ផ្ទុក (បើអត់ ផ្ទាំងលោតពេលបើក) — ⛔ វា **មិនប៉ះ** ធាតុរបស់ React |

⛔ **សញ្ញា PTR** (`PtrIndicator`) គូរពី **`ptrState`** (transform · opacity · class ចលនា) ៖ ឃ្លាំង
ដាច់ដោយឡែកដែលមានអ្នកជាវ **តែមួយ** ហើយកាយវិការហៅ `renderNow(ptrState)` ➜ React គូរ **ក្នុង
ស៊ុមដដែល** នៃ `touchmove` (ការគូរ div មួយ ~០.១ms) ដោយមិនប៉ះ component ផ្សេង។
⛔ **ផ្ទាំងបើក** (`BootSplash`) ជារបស់ React តែមួយ ៖ bundle ដួល ➜ ផ្ទាំងមិនកើតសោះ (មិនមែនជាប់) ·
boot ជាប់ក្រោយ mount ➜ ផ្លូវបម្រុង ៦ វិនាទី (`armBootSplashFallback()`)។

---

## ១១. React ១០០% ៖ ម្ចាស់ DOM តែមួយ

### ច្បាប់

| ស្រទាប់ | អាចធ្វើ | ⛔ មិនអាចធ្វើ |
|---|---|---|
| `src/core` · `domain` · `features` · `services` · `ui` · `platform` | សរសេរ **state** (`uiState` · `viewState` · …) · ហៅ helper របស់ `refs.ts` (focus · តម្លៃ · វាស់) | `document.*` · `getElementById` · `classList` · `style` · `textContent` · `innerHTML` · `setAttribute` · `.focus()` ត្រង់ៗ |
| `src/app/components` | គូរពី state តាម JSX · ចង ref (`ref={refTo('name')}`) · ព្រឹត្តិការណ៍ជា prop (`onClick` · `onInput` · `onKeyDown` · `onDrop` …) | ស្វែងរក DOM តាម id/selector · សរសេរ DOM ក្នុង ref callback/effect (លើកលែងច្រកចេញ ៖ ផ្នែក ១០ «ច្រកចេញ») |
| `src/app/behaviors` · `lifecycle` | listener លើ `document`/`window` · listener `touch*` native (non-passive) · ច្រកចេញតាម `refs.ts` | សរសេរ class/style/attribute/អត្ថបទ (ត្រូវសរសេរ **state**) · listener លើធាតុដែល JSX ធ្វើបាន |

### លំនាំ

```ts
// ប្រអប់ ៖ state មិនមែន style.display
openModalHelper('phoneModal');            // ➜ uiState.modalDisplay.phoneModal = 'flex'
// អត្ថបទ/ទង់ ៖ state មិនមែន textContent/disabled
viewState.lookupStatus = { text: '⏳ …', tone: 'busy' };
// ផ្ទាំង ៖ state មិនមែន classList
setPanelCollapsed('data', true);          // ➜ uiState.dataPanelCollapsed
// focus · តម្លៃ ៖ ref
focusField('modalPhoneInput');            // commitNow() មុន ➜ ប្រអប់ដែលទើបបើកចុះ DOM រួច
const pin = fieldValue('securityPinInput');
```

- **ប្រអប់** ៖ `<Modal id close noDismiss>` (`components/modals/Modal.tsx`) គូរ
  `display` ពី `uiState.modalDisplay[id]` ហើយចុះឈ្មោះ meta (`data-close` ·
  `data-nodismiss`) ➜ `layers.ts` រកប្រអប់លើគេតាម z-index ដែលគណនាពិត។
- **input ជា uncontrolled** ៖ DOM ជាប្រភពការពិតនៃអ្វីដែលអ្នកប្រើវាយ (ម៉ាស៊ីនស្កេន
  hardware វាយលឿនបំផុត) ➜ `defaultValue`/`defaultChecked` មិនមែន `value`/`checked`
  ដែលគ្មាន `onChange`។ ⛔ `onChange` របស់ React ស្តាប់ `input` (រាល់ការវាយ) — ពេល
  ត្រូវការ `change` native ពិត ប្រើ `refWithNative(name, 'change', handler)`។
- **`commitNow()`** មុនរាល់ការវាស់/focus/រមូរ ដែលពឹងលើ state ទើបសរសេរ ➜ DOM «ចុះភ្លាម» មុនការវាស់។

### អ្នកយាម

`npm run purity:check` (`tools/audit-tools/zoew/scripts/react-purity-check.mjs` · AST របស់ TypeScript) ៖

- កូដមុខងារប៉ះ DOM **០** កន្លែង (ការលើកលែងមានតែ `platform/document-io.ts` និង
  ការវាស់ផ្ទៃវីដេអូ/media — រាល់ធាតុមាន **ហេតុផល និងពិដានចំនួន**; ពិដានធូរ ឬធាតុងាប់ ➜ ធ្លាក់)
- **ស្រទាប់ React ខ្លួនឯង** (`src/app/**`) ៖ ការសរសេរ DOM (class · style · attribute · អត្ថបទ ·
  focus · រមូរ · ចលនា · listener លើធាតុ) **០** ក្រៅច្រកចេញក្នុងតារាងខាងលើ (ពិដានតឹង ➜
  ការសរសេរថ្មីក្នុងឯកសារដែលមានការលើកលែងរួច ក៏ធ្លាក់ដែរ)
- `elementOf()` · `modalElement()` ក្នុងកូដមុខងារ រាប់ជាការប៉ះ DOM
- component មិនស្វែងរក DOM តាម id/selector
- **ឈ្មោះ ref គ្រប់ឈ្មោះត្រូវមាន `ref={…}` ពិតចង** (វាស់តាម AST មិនមែនវត្តមានអក្សរ) —
  ឈ្មោះគ្មានអ្នកចង = `elementOf()` ត្រឡប់ `null` ជានិច្ច ➜ មុខងារងាប់ស្ងាត់ៗ
- **គ្មាន input ដែល React ចាក់សោ** ៖ `value`/`checked` ដោយគ្មាន `onChange`/`readOnly` ➜
  React ស្តារតម្លៃក្រោយរាល់ការចុច ➜ អ្នកប្រើប្តូរវាមិនបាន (ឧ. ប្រអប់ធីក
  «ចងចាំអ៊ីមែល» ដោះធីកមិនបាន)

⛔ **checker ខ្លះរបស់ `tools/audit-tools/`** «ដាក់ App ក្នុងស្ថានភាព» ដោយសរសេរ class
លើ DOM ផ្ទាល់ (ឧ. `.collapsed`)។ ក្នុង build វាស់តែប៉ុណ្ណោះ `tools/audit-tools/zoew/runtime/audit-compat.ts`
បកប្រែការសរសេរនោះជា state ដដែល (ការបញ្ចូល) ខណៈ `contains()` អាន DOM ដែល React
គូរពិត (លទ្ធផល) ➜ checker វាស់ App React ពិត។

---

## ១២. ផ្លូវទិន្នន័យ backend (Firebase · Supabase)

ច្បាប់ និងអ្នកយាមនីមួយៗរស់ក្នុង [`.claude/rules/`](../../.claude/rules/) (`backend-supabase.md` · `writes-recovery.md` · `pickup-cleanup.md` ៖ ជួរ «Supabase adapter ↔ Firebase SDK» · «Durable writes · receipts · journal» ·
«Supabase rules in Postgres» · «2h/8d cleanup»)។ ផ្នែកនេះបង្ហាញតែលំហូរ ៖

- **ច្រកតែមួយ** ៖ កូដមុខងារហៅ `fb` (`firebaseState.fb`) ជានិច្ច ➜ Config ឧបករណ៍ជ្រើស Firebase **ឬ** Supabase មួយ (គ្មាន dual-write)។
  Supabase ផ្ទុក chunk `supabase-backend` ដែលបង្ហាញផ្ទៃ `fb` ដូច Firebase SDK (`src/services/supabase-*.ts`)។
- **ប្រភពការពិត** ៖ ឯកសារ backend ដែល commit រួច (ប្រវត្តិ `zoew_scan_history_cod_dod` · ធុងសំរាម · ledger · registry · receipt) ·
  journal ក្នុងឧបករណ៍រក្សាតែចេតនាដែលមិនទាន់ចប់ · listener ផ្តល់ទិដ្ឋភាព ➜ queue ក្នុងឧបករណ៍មិនមែនភស្តុតាងថាបានរួចទេ។
- **Firebase** ៖ SDK RTDB · ការសរសេរនីមួយៗឆ្លង `withConnectionOwnership()` (receipt · journal CAS) · rules `firebase-database.rules.json` ·
  WebSocket តែប៉ុណ្ណោះ។
- **Supabase** ៖ ឯកសារមួយ = ជួរ `public.zoe_docs` (`tenant_id` · `root` · `key` · `value` · `seq`) · ការសរសេរធម្មតាជា `zoe_write_v2`
  (CAS តាម `p_op_id` · journal ក្នុង tab) · rules ដដែលចងក្រងជា SQL (`*_zoe_rules.sql`) · ការអានជា `zoe_pull` / `zoe_pull_delta`
  ដាស់ដោយ broadcast Realtime `seq` · RPC ក្រុមលើម៉ាស៊ីនមេ ៖ `zoe_scan_commit_v3` (ស្កេន និងបញ្ចូលបញ្ជី ZTO ៖ ជំហានប្រូតូកូលស្កេនទាំងអស់ក្នុងការហៅមួយ) ·
  `zoe_pickup_cleanup_v1` (កញ្ចប់ «យករួច» ដែលដល់ពេល ➜ ធុងសំរាម) ➜ ចម្លើយមាន `docs` ដែលបានសរសេរ (សាងពី text) ហើយ App ដាក់ចូលទិដ្ឋភាពភ្លាម ·
  DB ដែលមិនទាន់មាន RPC ឆ្លើយ `PGRST202` ➜ App ត្រឡប់ទៅផ្លូវ `zoe_write_v2` ធម្មតា។
- **ZTO** ៖ App ហៅ Netlify Function (`zto-order-detail`) តែប៉ុណ្ណោះ (Cookie Argus ឬ Palm) ➜ ភស្តុតាង Sign/ត្រឡប់ចូល store ក្នុងឧបករណ៍ ហើយការសរសេរ
  ទិន្នន័យទៅ backend ដើរតាមផ្លូវខាងលើដដែល។
