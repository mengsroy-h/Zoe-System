# TypeScript ៖ វិន័យ និងផ្លូវតឹងបន្តិចម្តងៗ

## ១. ស្ថានភាពបច្ចុប្បន្ន

`ZoeW/tsconfig.app.json` បើកជម្រើសតឹងសម្រាប់ **គ្រប់ឯកសារ** ក្នុង `src/` គ្មានឯកសារលើកលែង ៖

| ជម្រើស | ការពារអ្វី |
|---|---|
| `strict` (រួម `strictNullChecks` · `noImplicitAny` · `useUnknownInCatchVariables`) | តម្លៃទទេត្រូវពិនិត្យមុនប្រើ · parameter ត្រូវមាន type · កំហុសក្នុង `catch` ជា `unknown` |
| `noFallthroughCasesInSwitch` | `case` មិនធ្លាក់ចូល `case` បន្ទាប់ដោយភ្លេច |
| `noUncheckedIndexedAccess` | `rows[i]` និង `map[key]` អាចគ្មានតម្លៃ ➜ ត្រូវពិនិត្យមុនប្រើ |
| `exactOptionalPropertyTypes` | field ដែល «អាចខ្វះ» មិនដូច field ដែលមានតម្លៃ `undefined` (RTDB បដិសេធ `undefined`) |
| `noImplicitOverride` | method ដែលជំនួសថ្នាក់មេ ត្រូវសរសេរ `override` |
| `noUnusedLocals` · `noUnusedParameters` | អថេរ និង parameter ដែលមិនប្រើ; parameter ដែលត្រូវទុក ដាក់ឈ្មោះដើមដោយ `_` |

ការពិនិត្យទាំងនេះមិនជំនួសតេស្តឥរិយាបថ ឬការផ្ទៀងទិន្នន័យពីបណ្ដាញទេ។

`npm --prefix ZoeW run typecheck` រត់ ៣ យ៉ាង ៖

១. `tsc -b` លើ App និងតេស្ត។ តេស្តប្រើ fixture មិនពេញលេញដោយចេតនា ➜ `tools/audit-tools/zoew/tsconfig.json` បិទជម្រើស null និង `any` សម្រាប់តេស្តតែប៉ុណ្ណោះ
២. កិច្ចសន្យា type ក្នុង `tools/audit-tools/zoew/tsconfig.domain-strict.json`
៣. `tools/audit-tools/zoew/scripts/domain-strict-check.mjs` ៖

- ជម្រើសក្នុងតារាងខាងលើត្រូវបើកជានិច្ច (`STRICT_FLAGS`) ហើយគ្រប់ឯកសារក្នុង `src/` ត្រូវគ្មានកំហុស។
- `any` ថ្មី · សញ្ញា `!` · `@ts-ignore` ➜ ក្រហម។ `ANY_ALLOWED` កត់ `any` ដែលមានហេតុ ហើយចំនួនវារីកមិនបាន។

ឯកសារជាប់សោ (ZTO · កាយវិការ) ក៏ឆ្លងជម្រើសដដែល ៖ ការកែវានៅតែត្រូវការសំណើម្ចាស់គម្រោង និង sha256 ថ្មីក្នុង `LOCK`
([CLAUDE](../../CLAUDE.md) «Locked zone — ZTO» · «Forbidden zone»)។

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
`src/core/zto-types.ts` ពិពណ៌នាទិន្នន័យបញ្ជី ZTO ៖ field ពីបណ្ដាញ (`ZtoWireRow`) ជា `unknown` រហូតដល់ឆ្លងការពិនិត្យ;
សាលក្រម (`ZtoVerdict`) និងចន្លោះថ្ងៃ (`ZtoDayRange`) មាន type ច្បាស់។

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

## ២. ការអានតម្លៃដែលអាចគ្មាន

`rows[i]` · `map[key]` · `text.split(':')[1]` មាន type `T | undefined`។ ជ្រើសវិធីតាមអត្ថន័យ ៖

| ស្ថានភាព | សរសេរ |
|---|---|
| ដើរគ្រប់ធាតុ | `for (const row of rows)` ឬ `for (const [i, row] of rows.entries())` |
| ធាតុទីមួយដែលអាចគ្មាន | `const [first] = rows; if (!first) return null;` |
| មានតែមួយទើបប្រើ | `const [match] = found; if (found.length !== 1 \|\| !match) return false;` |
| កូន object | `Object.entries(map)` · `Object.values(map)` ជំនួស `Object.keys(map)` រួច `map[key]` |
| អក្សរបង្ហាញ | `labels[key] ?? ''` |
| តម្លៃដែលខ្វះជាកំហុសកូដ | `must(rows[i], 'ឈ្មោះ')` |
| ចម្លើយនៃការសរសេរមួយបាច់ | `scanVerdictAt(answer, i)` ៖ ខ្វះចម្លើយ ➜ «មិនទាន់ដឹង» ហើយសោនៅជាប់ |

⛔ **`?? null` ឬ `?? 0` មុនការសរសេរទិន្នន័យ** ៖ តម្លៃ `undefined` ដែលធ្លាប់បញ្ឈប់ការងារ (`toCanonical(undefined)` បោះកំហុស) អាចក្លាយជាការសរសេរ `null`
លើថ្ងៃចំណូល។ ក្នុងផ្លូវលុយ សោ និងធុងសំរាម ត្រូវឈប់ ឬប្រើ `must()` មិនមែនដាក់តម្លៃជំនួស។

field ដែលអាចទទួល `undefined` ដោយចេតនា សរសេរ `name?: T | undefined`; field ដែលចូល database មិនទទួល `undefined`។

ការចូលប្រើ DOM មាន type រួចហើយ ៖ `elementOf<T>()` ក្នុង `src/app/refs.ts` ត្រឡប់ `T | null` (ផ្នែក ៣)។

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
