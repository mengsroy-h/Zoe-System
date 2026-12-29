# TypeScript ៖ វិន័យ និងផ្លូវតឹងបន្តិចម្តងៗ

## ១. ស្ថានភាពបច្ចុប្បន្ន

`tsconfig.app.json` បើក `strict: true` ជាមួយ **ការលើកលែង ៣** ៖

| ជម្រើស | តម្លៃ | ហេតុអ្វី |
|---|---|---|
| `strictNullChecks` | `false` | កូដមួយចំនួនពឹងលើតម្លៃមានស្រាប់; compiler មិនបង្ខំការពិនិត្យ `null`។ ការបន្ថែម branch ថ្មីត្រូវវាស់ **ឥរិយាបថ** ផង |
| `noImplicitAny` | `false` | Parameter ដែលគ្មាន annotation អាចជា implicit `any`; ការដាក់ `any` ដោយដៃមិនធ្វើឱ្យ type តឹងឡើងទេ |
| `useUnknownInCatchVariables` | `false` | តម្លៃក្នុង `catch` មិនត្រូវបង្ខំជា `unknown`; អ្នកហៅត្រូវផ្ទៀងរូបរាងមុនប្រើ |

**អ្វីដែលនៅតែពិនិត្យ** — ហើយវាចាប់កំហុសពិត ៖

- ឈ្មោះដែលមិនមាន · import ខុស · export ដែលបាត់
- **ចំនួនអាគុយម៉ង់** និងការហៅតាម `bind`/`call`/`apply` (`strictBindCallApply`)
- Property ដែលមិនមានលើ type ដែលស្គាល់
- `strictFunctionTypes` · `noImplicitThis` · `alwaysStrict`

ការពិនិត្យទាំងនេះមិនជំនួសតេស្តឥរិយាបថ ឬការផ្ទៀងទិន្នន័យពីបណ្ដាញទេ។

`npm --prefix ZoeW run typecheck` ពិនិត្យ project ដាច់ដោយឡែក
`tools/audit-tools/zoew/tsconfig.domain-strict.json` ផងដែរ។ វាបើក `strictNullChecks`,
`noImplicitAny` និង `useUnknownInCatchVariables` សម្រាប់ `src/domain/parcel.ts`,
`parcel-number.ts`, `barcode-key.ts`, `statistics.ts`, `pickup-reset-proof.ts`, `trash-generation.ts`,
`registry-purge-proof.ts`, `scan-protocol.ts`, `scan-transport-proof.ts` និង `src/services/backend-types.ts` ព្រមទាំងកិច្ចសន្យា type របស់វា។ វិសាលភាពនេះមិនបើក
ការពិនិត្យ `null` សកលសម្រាប់ App ឬការចូលប្រើ DOM ទេ។

ពាក្យបញ្ជាដដែលរត់ `tools/audit-tools/zoew/scripts/domain-strict-check.mjs` ផង។ វាអានជម្រើសតឹងពី tsconfig ខាងលើ
ហើយរាប់កំហុសក្នុង `src/app` · `src/core` · `src/domain` · `src/features` · `src/platform` · `src/services` · `src/ui` (រួមថតរង និង `.tsx`) លើកលែងតែឯកសារក្នុង `PENDING` ៖

- **គ្រប់ឯកសារ** ក្នុងថតទាំង ៧ ត្រូវតឹង ➜ ឯកសារថ្មីត្រូវតឹងដោយស្វ័យប្រវត្តិ។
- បញ្ជីលើកលែង `PENDING` មានតែឯកសារជាប់សោ ១២ ៖
  - ZTO ៧ ៖ `zto-list-sync` · `zto-status` · `zto-palm-login` · `auto-lookup` · `lookup-api` · `zto-shop-sweep` · `zto-sweep-lane`
  - កាយវិការ និងរមូរ ៥ ៖ `pull-to-refresh` · `panel-motion` · `chrome-autohide` (`src/app/behaviors`) · `phone-search` · `page-nav`

  ការដាក់ type ប្តូរ sha256 របស់វា ➜ ត្រូវការសំណើម្ចាស់គម្រោង ([CLAUDE](../../CLAUDE.md) «Locked zone — ZTO» · «Forbidden zone»)។ បញ្ជីនេះរួញបាន ⛔ ហាមបន្ថែមឈ្មោះ។
- `any` ថ្មី · សញ្ញា `!` · `@ts-ignore` ក្នុងឯកសារដែលពិនិត្យ ➜ ក្រហម។ `ANY_ALLOWED` កត់ `any` ដែលមានហេតុ ហើយចំនួនវាក៏រីកមិនបានដែរ។

`ParcelRow`, `DeletedParcelRow` និង `ParcelBarcode` ក្នុង `src/domain/parcel.ts` ជា interface
របស់ `scanHistory` និង `deletedItems` ក្នុង `src/core/state.ts`។ Field ដែលទិន្នន័យចាស់អាចខ្វះ
រក្សាជា optional; ចំនួនប្រាក់ និងត្រាពេលមាន type `number`។ Recovery marker ក្នុង view អាចនៅមិនពេញលេញ;
interface របស់វាមិនជំនួសការផ្ទៀង Server ឬ validated marker មុនអនុវត្តការងារទេ។

`statistics.ts` ផ្ដល់ models សម្រាប់ ledger, pickup និង collected។ Bucket ក្នុង state ជា
`Partial<Record<string, ...>>`; ទិន្នន័យចាស់អាចខ្វះ field។ Deduction និង Reset/Restore proof
ដែលមិនទាន់ផ្ទៀងនៅជា `unknown`; validators ទើបអាចផ្ដល់ validated receipt ឬ guard។

ភស្តុតាងស្កេន និងការលុបអចិន្ត្រៃយ៍ (`scan-protocol.ts`, `scan-transport-proof.ts`, `registry-purge-proof.ts`,
`trash-generation.ts`) ទទួលទិន្នន័យឆៅជា `unknown` ហើយ validators ជាអ្នកផ្ដល់ type។ ពីរកន្លែងនៅទទួល `any` ៖
`scanOperationValid()` និង `registryPurgeReceiptValid()` ដែលខ្លួនទាំងមូលជាការពិនិត្យរូបរាង; `scanConfirmedBarcodes()`
នៅត្រឡប់ `any[]` ដោយសារ `src/features/export.ts` អានចំនួនប្រាក់ដោយ `parseFloat`។

`backend-types.ts` ពិពណ៌នា public SDK ports និង schema-aware reference/snapshot/transaction។
Path ដែលស្គាល់ផ្ដល់ type នៃ row ឬ nested field; path ផ្សេងរក្សា payload ជា `unknown`។
`supabase-types.ts` ពិពណ៌នា app/auth/user/database handles របស់ Supabase factory។
Ports ទាំងនេះមិនបញ្ជាក់ថា reference របស់ provider មួយអាចប្រើជាមួយ SDK ផ្សេងបានទេ;
អ្នកហៅត្រូវរក្សា original SDK, session និង generation តាម [Recovery rules](../../CLAUDE.md#start-here)។

`src/ui/view-types.ts` ភ្ជាប់ `UiState` ទៅ interfaces របស់ consumers ដើម សម្រាប់ history,
locker, trash, reports, labels និង dialogs។ Raw setup payload នៅជា `unknown` មុន validation។
ឯកសារជាប់សោទាំង ១២ នៅក្រៅការពិនិត្យតឹង ➜ អនុគមន៍ដែលវានាំចេញអាចទទួល ឬត្រឡប់ `any`
ដូច្នេះអ្នកហៅត្រូវដាក់ type លើលទ្ធផលរបស់វា។

### ការបម្លែង type ដោយ `as`

`as` មិនបង្កើត JavaScript ➜ វាមិនការពារពេលរត់។ ទិន្នន័យពី Server, storage ឬបណ្ដាញចូលជា `unknown` ហើយឆ្លង validator មុនប្រើ។
ចំនួន `as` ក្នុងស្រទាប់នីមួយៗចាក់សោក្នុង `structure-ratchet.test.ts` (`CASTS`) ៖ រួញបាន តែកើនមិនបាន។ ជំនួស `as` ដោយការពិនិត្យពិត ៖

| ត្រូវការ | ប្រើ |
|---|---|
| ចម្លើយ RPC របស់ Supabase | មុខអានក្នុង `src/services/supabase-wire.ts` ៖ រូបរាងខុស ➜ `bad_response` (លទ្ធផល «មិនស្គាល់» ដែល journal ទុកផ្ទៀង) ⛔ មិនមែន «ទទេ» |
| អាន field ពីតម្លៃ `unknown` | `isRecord(v)` · `fieldsOf(v)` ក្នុង `src/core/check.ts` |
| ពាក្យដែលស្គាល់ | `v === 'palm'` ឬ `WORDS.some((known) => known === v)` ⛔ មិន `.includes(String(v))` (`['palm']` ឆ្លង) |
| កំហុសដែលចាប់បាន | `failureOf(e)` (field) · `failureText(e)` (អក្សរ) |
| តម្លៃដែលអាចទទេ តែត្រូវមាន | `must(v, 'ឈ្មោះ')` ៖ បោះ `TypeError` ដែលប្រាប់ឈ្មោះ ⛔ មិនប្រើពេលកូដចាស់ទទួល `null` បាន |
| ជួរកញ្ចប់ពីឃ្លាំង | `parcelRowOf(v)` ក្នុង `src/domain/parcel-row.ts` |
| គោលដៅនៃ event | `elementTarget` · `htmlTarget` · `nodeTarget` ក្នុង `src/ui/dom-target.ts` |

តេស្ត ឬ checker ដែលស្វែងរកកូដតាមអក្សរ (`fb.update(` …) ត្រូវអានកូដក្រោយលុប type ៖ `plainSource()` ក្នុង
`tools/audit-tools/zoew/tests/helpers/plain-source.ts` ⛔ បើមិនដូច្នោះ `(x as T).update(` និង `must(x, 'x').update(` លាក់ការសរសេរទិន្នន័យពីវា។

---

## ២. ផ្លូវតឹងបន្តិចម្តងៗ

⛔ **កុំបើក `strictNullChecks` សកលក្នុងជំហានតែមួយ** — វានឹងបញ្ចេញកំហុស
រាប់រយ ហើយការ «ជួសជុល» ពួកវាទាំងអស់ក្នុងពេលតែមួយ គឺជាការកែឥរិយាបថ
ដោយគ្មានអ្នកវាស់។

វិធីដែលសុវត្ថិភាព ៖ ធ្វើ **តាម module** ។

TypeScript គ្មាន pragma `@ts-strict-check-null` សម្រាប់បើកការត្រួតពិនិត្យនេះតាមឯកសារទេ។
ប្រើ tsconfig ដាច់ដោយឡែកសម្រាប់ពិនិត្យវិសាលភាពដែលជ្រើស ហើយពិនិត្យ dependency របស់វាផង។

១. អ្វីដែលនៅសល់ ៖ ឯកសារជាប់សោក្នុង `PENDING` (ត្រូវការសំណើម្ចាស់គម្រោង) និង `src/sw` ដែលនៅក្រៅ `STRICT_DIRS`
២. ការចូលប្រើ DOM មាន type រួចហើយ ៖ `elementOf<T>()` ក្នុង `src/app/refs.ts` ត្រឡប់ `T | null` ➜ កូដដែលប្រើវា
   ត្រូវពិនិត្យ `null` ពេលប្រើ (មើលផ្នែក ៣); `strictNullChecks: false` មិនធានាថាអ្នកហៅទាំងអស់បានពិនិត្យរួចទេ
៣. ប្រើ models និង public SDK/view contracts ដែលមានស្រាប់សម្រាប់ implementation ខាងក្នុង។
   ផ្ទៀងរូបរាងជាមួយ Firebase rules (`firebase-database.rules.json`); ការដាក់ type លើ state
   មិនធ្វើឱ្យ parameter ដែលនៅជា `any` ក្នុង producers តឹងដោយស្វ័យប្រវត្តិទេ។
   តំបន់ LOCK ត្រូវគោរពលក្ខខណ្ឌវាស់ និងឧបករណ៍ពិតតាម [CLAUDE](../../CLAUDE.md)
៤. រត់ typecheck · lint និងតេស្តតាមសេណារីយ៉ូដែលកែក្នុង session ហើយរង់ចាំ suite ពេញក្នុង CI តាម [Runbook](../../CLAUDE.md#-runbook); បៃតងមិនធានាថាឥរិយាបថទាំងអស់ដូចដើមទេ
៥. ពេល module ទាំងអស់រឹងរួច ➜ បើក `strictNullChecks` សកល រួចលុបផ្នែកនេះចោល

---

## ៣. ការចូលប្រើ DOM ៖ `src/app/refs.ts`

App ជា React ១០០% ➜ ⛔ **គ្មាន `byId()`** ៖ កូដមុខងារមិនប៉ះ DOM ដោយផ្ទាល់ (`npm run purity:check`) ហើយ
ការចូលប្រើដែលនៅសល់ឆ្លងកាត់ ref ដែលមានឈ្មោះក្នុង `REF_NAMES` (ចងដោយ `ref={refTo('…')}` ក្នុង JSX) ៖

| helper | ត្រឡប់ | ពេល ref មិនទាន់ចង |
|---|---|---|
| `elementOf<T>(name)` | `T \| null` | `null` ➜ អ្នកហៅត្រូវពិនិត្យ |
| `fieldValue(name)` | `string` | `''` (ឥរិយាបថដូច `value` របស់វាលទទេ) |
| `setFieldValue` · `setFieldChecked` · `focusField` | `void` | មិនធ្វើអ្វី |

⛔ ឈ្មោះ ref ត្រូវមាននៅក្នុង `REF_NAMES` (type `RefName`) ➜ ឈ្មោះខុសជាកំហុស `tsc` មិនមែន `null` ស្ងាត់ៗពេលរត់។

---

## ៤. ការបន្ថែម type លើកូដដែលមានស្រាប់

> **ការបន្ថែម type ត្រូវជាការពិពណ៌នាប៉ុណ្ណោះ** (cast · annotation · `?` · generic)។ បើការកែណាមួយប្តូរ
> *ឥរិយាបថ* វាមិនមែនជាការបន្ថែម type ទេ — វាជាការកែកូដ ហើយត្រូវមានអ្នកវាស់ដាច់ដោយឡែក។

## ៥. Partial provider fixtures

Tests ដែលចង់សាក provider មិនពេញលេញអាចប្រើ
`tools/audit-tools/zoew/tests/helpers/backend-fixture.ts` ដើម្បីដាក់ raw fixture ដោយរក្សា
object identity និងរូបរាងដើម។ Helper នេះនៅតែសម្រាប់ tests; មិនបង្កើត default SDK methods
ឬចាត់ partial fixture ថាជា complete provider ទេ។ Compile contracts របស់ production SDK
និង factory ត្រូវពិនិត្យជាមួយ types ពិត ហើយមិនឆ្លងកាត់ fixture helper នេះ។
