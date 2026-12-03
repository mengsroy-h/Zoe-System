# Google Sheet API ស្វែងរកអតិថិជនស្វ័យប្រវត្តិ (សម្រាប់ ZoeW)

Google Sheet មួយ (៤ column: `Barcode`, `DOD($)`, `COD($)`, `Phone`) ដើរតួជា "database"
សម្រាប់ Apps Script មួយ ដែលបំលែង Sheet នោះទៅជា API — ភ្ជាប់ចូល ZoeW តាមរយៈ Feature
ដែលមានស្រាប់ "🔌 API ស្វែងរកអតិថិជនស្វ័យប្រវត្តិ" (⚙️ របា Slide ➜ ការតភ្ជាប់ និងទិន្នន័យ)។ ពេលវាយ/ស្កេន
Barcode ថ្មីក្នុង ZoeW, វានឹងហៅ API នេះស្វ័យប្រវត្តិ ហើយបំពេញលេខទូរស័ព្ទ/COD/DOD ភ្លាមៗ
ប្រសិនបើរកឃើញ Barcode ត្រូវគ្នា។

> 📖 ឯកសារនេះសរសេរតែ **កំណែ · មុខងារ · របៀបប្រើប្រាស់ · ប្រព័ន្ធសុវត្ថិភាព ·
> អាជ្ញាប័ណ្ណ**។ ប្រវត្តិកំហុស ស្ថិតក្នុង
> **[docs/HISTORY.md](../../../docs/HISTORY.md)**។

## កំណែ

Apps Script **bound** ទៅ Sheet — deploy ដោយដៃដូចគ្នា។ ⛔ វាជាគម្រោង
**ដាច់ដោយឡែក** ពី `tools/zto-import/Code.gs` (standalone) ➜ `CacheService`
របស់ពួកវាមិនចែករំលែកគ្នាទេ។

**`SCRIPT_VERSION`** (បន្ទាត់ទី ១ នៃ `Code.gs`) ត្រូវឡើងរាល់ពេលកែ Script នេះ
ក្នុងរបៀបដែល ZoeW ខ្វល់។ វាត្រូវបានបញ្ជូនត្រឡប់ក្នុង **រាល់ចម្លើយ** ➜ ZoeW
ប្រៀបធៀបនឹងកំណែដែលវារំពឹង ហើយបង្ហាញលទ្ធផលក្នុង **🩺 ពិនិត្យសុខភាពប្រព័ន្ធ**។

⛔ ការកែ `Code.gs` ក្នុង repo **មិនប្តូរ Script ដែល deploy រួច** ទេ។ App ប្រៀបធៀបកំណែពីចម្លើយរបស់ deployment ជាមួយកំណែដែលវារំពឹង៖

| អ្វីដែលឃើញក្នុង 🩺 | មានន័យថា |
|---|---|
| ✅ កំណែ N — ត្រូវគ្នានឹង App | Script ដែល deploy ថ្មីត្រូវហើយ |
| ⚠️ Script ជាកំណែ N តែ App រំពឹង M | **ត្រូវ copy `Code.gs` ថ្មីចូល script.google.com រួច Deploy ជាកំណែថ្មី** |
| ⚠️ Script ថ្មីជាង App | ត្រូវទាញ App (ZoeW) ចុះឡើងវិញ |
| ℹ️ មិនទាន់ដឹង | សូមស្កេនកញ្ចប់ ១ ដង ឬទាញតារាងអតិថិជនជាមុន |

## មុខងារ

បំលែង Google Sheet ជា **Lookup API** ដែល ZoeW ហៅពេលស្កេន ៖
ស្វែងរកតាម Barcode (`?code=`) និងទាញតារាងអតិថិជនទាំងមូល (`?list=1`)
ជាមួយ cache ១ នាទី។

---

## របៀបប្រើប្រាស់

### 1. រចនាសម្ព័ន្ធ Sheet

បង្កើត Google Sheet ថ្មី, ប្តូរឈ្មោះ Tab ដំបូងទៅជា `Customers`, columns តាមលំដាប់ខាងក្រោម
(**កុំប្តូរលំដាប់ column** — script អានតាមទីតាំង A/B/C/D):

| A (Barcode) | B (DOD($)) | C (COD($)) | D (Phone) |
|---|---|---|---|
| ABC123456 | 0 | 15.5 | 0912345678 |

មធ្យោបាយងាយបំផុត៖ នាំចូល `customer-template.csv` (ក្នុង folder នេះ) ចូល Sheet ថ្មី តាម
**File ➜ Import ➜ Upload ➜ Replace current sheet**។

### ការរៀបចំឱ្យស្អាត (Formatting)

1. **View ➜ Freeze ➜ 1 row** — ឲ្យ header ជាប់ពេល scroll
2. Bold + ដាក់ពណ៌ background លើ row ១ (header)
3. ជ្រើស column A (Barcode) ➜ **Format ➜ Number ➜ Plain text** — ការពារកុំឲ្យ `0` នាំមុខបាត់
   ឬក្លាយជា scientific notation បើ Barcode ជាលេខសុទ្ធ
4. ជ្រើស column D (Phone) ➜ **Format ➜ Number ➜ Plain text** — ការពារ `0` នាំមុខលេខទូរស័ព្ទ
5. ជ្រើស column B, C (DOD/COD) ➜ **Format ➜ Number ➜ Number** (2 decimal)
6. ការពារកុំឲ្យ Barcode ស្ទួន៖ ជ្រើស column A ➜ **Data ➜ Data validation ➜ Custom formula**:
   `=COUNTIF(A:A,A1)=1`
7. (ជម្រើស) **Data ➜ Protect sheets and ranges** ➜ ការពារ row ១ កុំឲ្យកែច្រឡំ

### 2. ដំឡើង Apps Script (បំលែង Sheet ➜ API)

1. បើក Sheet ➜ **Extensions ➜ Apps Script**
2. លុបកូដ default ចេញ ចម្លងកូដទាំងមូលពី `Code.gs` (ក្នុង folder នេះ) ដាក់ជំនួស
3. **Project Settings** (រូប ⚙️ខាងឆ្វេង) ➜ **Script Properties** ➜ Add script property:
   - Property: `API_KEY`
   - Value: លេខសម្ងាត់ណាមួយ ដែលអ្នកបង្កើតដោយខ្លួនឯង (ប្រវែងវែងៗ ចៃដន្យ)
   - ⚠️ **ជំហាននេះ​ចាំបាច់ មិនអាចរំលងបានទេ។** បើ `API_KEY` មិនត្រូវបានកំណត់ `Code.gs`
     នឹងបដិសេធរាល់សំណើ ហើយឆ្លើយថា `API_KEY script property is not set`។ ប្រើ `Code.gs` ពី repo នេះ ហើយ Deploy
     កំណែថ្មីបន្ទាប់ពីកំណត់ `API_KEY`។
4. **Deploy ➜ New deployment ➜** ចុច ⚙️ ជ្រើស type **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. ចុច **Deploy**, អនុញ្ញាត (Authorize) គណនី Google, រួចចម្លង **Web app URL**
   (URL បញ្ចប់ដោយ `/exec`)

### 3. ភ្ជាប់ចូល ZoeW

បើក ZoeW ➜ **របា Slide (☰)** ➜ **⚙️ "API ស្វែងរកអតិថិជនស្វ័យប្រវត្តិ"** ហើយបំពេញ (ស្លាកសង្ខេបពីប្រអប់ក្នុង App ៖
«Fast Mode សម្រាប់ ZTO Lookup» និងផ្នែក «🔐 Login ZTO» មិនប្រើជាមួយ Apps Script):

| Field ក្នុង Modal | តម្លៃត្រូវដាក់ |
|---|---|
| ✅ បើកការទាញយកទិន្នន័យស្វ័យប្រវត្តិពេលស្កេន | ធីក |
| URL API | `https://script.google.com/macros/s/XXXXXXXXXX/exec?code={barcode}&key=YOUR_API_KEY` |
| ឈ្មោះ Header | ទុកទទេ (មិនប្រើ — មើលចំណាំសុវត្ថិភាពខាងក្រោម) |
| តម្លៃ Header / API Key / Secret | ទុកទទេ (មិនប្រើ) |
| ឈ្មោះ Field លេខទូរស័ព្ទ | `phone` |
| ឈ្មោះ Field COD | `cod` |
| ឈ្មោះ Field DOD | `dod` |

ជំនួស `XXXXXXXXXX` ដោយ Web app URL ជាក់ស្តែងពី Deploy (step 2.5), និង `YOUR_API_KEY`
ដោយតម្លៃពិតដែលដាក់ក្នុង Script Properties (step 2.3)។ ចុច **"🧪 សាកល្បង"** ជាមួយ Barcode
ណាមួយពី Sheet ជាមុនសិន ដើម្បីប្រាកដថាបានលទ្ធផល JSON ត្រឹមត្រូវ (`{"found":true,"phone":...,
"cod":...,"dod":...}`) មុននឹងចុច **"រក្សាទុក"**។

⚠️ ពេលបើក Lookup នេះ ការស្កេនក្នុងរបៀប «បញ្ចូលកញ្ចប់» ចូលជួរ «📥» ក្នុង ZoeW ៖ Sheet បំពេញលេខទូរស័ព្ទ និង
COD/DOD ដោយស្វ័យប្រវត្តិ ហើយកញ្ចប់ចូលប្រវត្តិពេលអ្នកចុច **«📥 បញ្ចូល»** (Locker = "N/A" — Sheet មិនផ្តល់ Locker ទេ)។
ពិនិត្យបញ្ជីតាម **«👁️ មើល»** មុនចុច «បញ្ចូល» ៖ ទិន្នន័យខុសក្នុង Sheet (ឧ. COD/DOD ខុស) ចូលប្រព័ន្ធតាមនោះ —
ត្រូវប្រាកដថាទិន្នន័យក្នុង Sheet ត្រឹមត្រូវជានិច្ច។ Barcode ដែល Sheet រកមិនឃើញ ឬគ្មានលេខទូរស័ព្ទ នៅក្នុងផ្នែក
«⚠️ រកមិនឃើញ» ឲ្យបំពេញដោយដៃ។

---

### 4. តារាងទិន្នន័យអតិថិជន (Customer Data Table) — ស្វែងរកលឿននៅក្នុង ZoeW

`doGet` ក៏ទទួល `list=1` ជំនួស `code=...` (URL: `...?list=1&key=YOUR_API_KEY`) ដែលឆ្លើយត្រឡប់
ជួរដេកទាំងអស់ក្នុង Sheet ជា `{"rows":[{"barcode":...,"dod":...,"cod":...,"phone":...}, ...]}`
ជំនួសមួយជួរដេកតែម្តង។ ZoeW ប្រើ Endpoint នេះសម្រាប់ Feature **"📊 តារាងអតិថិជន"** (⚙️ របា Slide ➜
ការតភ្ជាប់ និងទិន្នន័យ) — ទាញយកជួរដេកទាំងអស់ម្តងម្កាល (cache ក្នុង ZoeW ៥ នាទី តាម `CUSTOMER_TABLE_CACHE_MS`; cache ខាង Apps Script ១ នាទី តាម `CACHE_TTL_SECONDS`), រួចស្វែងរក/ត្រង Barcode/COD/DOD/Phone
ដោយផ្ទាល់ក្នុងឧបករណ៍ (មិនហៅ API ម្តងទៀតរាល់ពេលវាយអក្សរនោះទេ — លឿនជាង Google Sheet/AppSheet/
Retool ព្រោះមិនចាំបាច់រង់ចាំ Network ក្នុងការស្វែងរកម្តងៗ)។ Config URL ដដែលនឹងប្រើទាំង Lookup
ម្តងមួយ (ពេលស្កេន) និង List ទាំងអស់ (តារាងនេះ) — ZoeW ស្រង់ `list=1` ចេញពី URL Config
ដែលមានស្រាប់ដោយស្វ័យប្រវត្តិ មិនចាំបាច់កំណត់ URL ដាច់ដោយឡែកទេ។ តារាងនេះជា **Read-only** — មិន
អាចកែ/បន្ថែម/លុប ជួរដេកតាមរយៈ ZoeW បានទេ (កែផ្ទាល់ក្នុង Google Sheet វិញ)។

## ប្រព័ន្ធសុវត្ថិភាព

### ចំណាំសុវត្ថិភាព

- Apps Script Web App (`doGet`) មិនអាចអាន HTTP Header ផ្ទាល់បានទេ (Google restriction) —
  ដូច្នេះ field "ឈ្មោះ Header / តម្លៃ Header" ក្នុង Modal ត្រូវទុកទទេ ហើយដាក់លេខសម្ងាត់ជា
  `key=...` ផ្ទាល់ក្នុង URL តាមខាងលើវិញ
- ZoeW រក្សាទុក `key` នេះអ៊ិនគ្រីបក្រោម PIN (ដូច Header field) ហើយ URL ក្នុង Modal បង្ហាញដោយគ្មាន `key` ·
  ចង់ប្តូរ ➜ បិទភ្ជាប់ URL ពេញដែលមាន `&key=…` ម្តងទៀត · PIN មិនទាន់ដោះ ➜ ZoeW សុំ PIN មុនស្វែងរក ·
  កុំប្រើលេខសម្ងាត់ដដែលពីកន្លែងផ្សេង
- Setup Link/QR ពី ZoeKeyGen ៖ `key=` ត្រូវដកចេញពី URL ហើយរុំដោយកូដ ១៦ តួ ➜ Link/QR មិនមាន
  `key` ទេ។ បើធ្លាប់ចែក Link ដែលមាន `key=` ក្នុង URL ➜ ប្តូរ `API_KEY` ក្នុង Script Properties
  ហើយបង្កើត Link ថ្មី
- `API_KEY` ៖ ដកឃ្លា/បន្ទាត់ថ្មីនៅចុងចេញដោយស្វ័យប្រវត្តិ · tab `Customers` បាត់ ➜ ចម្លើយជា `error`
  (ZoeW បង្ហាញថាទាញមិនបាន មិនមែន «គ្មានទិន្នន័យ») · COD/DOD ជាលេខ ឬអក្សរច្បាស់ (`12,50` · `$1,250.50` · `1.250,50`) ត្រូវអានជាលេខ ·
  អក្សរខូច ឬមិនច្បាស់ (`12abc34` · `1,250` · `1.250`) ➜ `invalid-money` មិនបម្លែងទៅលេខសូន្យ ឬទឹកប្រាក់ស្មានទេ ·
  Phone ដែលគ្មានលេខ (`-` · `N/A`) ត្រូវឆ្លើយជាទទេ
- **Who has access: Anyone** មានន័យថា នរណាម្នាក់ដែលដឹង URL នេះអាចហៅបានដោយផ្ទាល់ (URL
  ដើរតួដូច token) — កុំចែក URL នេះជាសាធារណៈ, `key=` ជាការការពារបន្ថែមមួយស្រទាប់ប៉ុណ្ណោះ
- `Code.gs` **fail closed**៖ គ្មាន `API_KEY` ➜ បដិសេធទាំងអស់។ ដូច្នេះការភ្លេចជំហាន 2.3
  ក្លាយជាកំហុសដែលមើលឃើញភ្លាម មិនមែនជារន្ធស្ងាត់ដែលបើកបញ្ជីអតិថិជនជាសាធារណៈទេ
- Sheet មិនមែនជា production database ដែលមាន access rules ដូច Firebase Rules ទេ — វាផ្ទុកតែ
  ទិន្នន័យ Lookup (Barcode/COD/DOD/Phone) មិនមែនកំណត់ត្រាអាជីវកម្មពិតទេ, ហើយវាមិនអាចសរសេរ
  ចូល Firebase បានឡើយ។ ប្រសិនបើចង់សុវត្ថិភាពខ្ពស់ជាងនេះ គួរផ្លាស់ទៅប្រើ Backend ផ្ទាល់ខ្លួន
  (ឧ. Cloud Function) ជំនួស Apps Script

### ដែនកំណត់ (Limitations)

- Apps Script មាន quota និងពេលប្រតិបត្តិដែលអាស្រ័យលើគណនី និងបន្ទុក។
  ពេលសំណើធ្លាក់ សូមពិនិត្យ Executions ក្នុង Apps Script និងសាកឡើងវិញតាមពិដានរបស់ App។
- Script cache ជួរដេកក្នុង Sheet រយៈពេល **១ នាទី** (`CACHE_TTL_SECONDS=60`)។
  កូនសោ `customer_rows_v2_<lastRow>` ធ្វើឲ្យការប្តូរចំនួនជួរដេកទាញទិន្នន័យថ្មី · សំណើ `fresh=1` (ZoeW ក្រោយនាំចូល) អានពី Sheet រួចសរសេរ cache ឡើងវិញសម្រាប់ឧបករណ៍ទាំងអស់។
  ការកែតម្លៃដែលមិនប្តូរចំនួនជួរដេក អាចរង់ចាំរហូតដល់ cache ផុតអាយុ។
- ZoeW ប្រើ `fresh=1` ពេលទាញបង្ខំក្រោយនាំចូល/សម្អាត ឬចុច 🔄។ ត្រូវ deploy `Code.gs` ដែលមានក្នុងគម្រោង។
- Cache ជួយកាត់ការអាន Sheet សម្រាប់ barcode ទាំងអស់; សំណើ API នីមួយៗនៅមាន
  ពេលប្រតិបត្តិរបស់ Apps Script។ ទិន្នន័យ serialized លើស 90,000 bytes មិនចូល cache។
- ការស្វែងរកខាង server អានជួរដេកតាមលំដាប់។ សន្លឹកធំត្រូវវាស់ពេលទាញពិត;
  តារាងអតិថិជនខាងក្រោមផ្តល់ការស្វែងរកក្នុងឧបករណ៍ ក្រោយទាញតាម API ដែលមានសោ។


---

## អាជ្ញាប័ណ្ណ

**កម្មសិទ្ធិឯកជន** — រក្សាសិទ្ធិគ្រប់យ៉ាង © 2026 **ហ៊ុន ម៉េង ស្រូយ (MENGSROY HEN)**។

ផ្នែកមួយនៃ Zoe-System សម្រាប់ប្រើក្នុងអាជីវកម្មរបស់ម្ចាស់ប៉ុណ្ណោះ។ ឧបករណ៍នេះ
មិនត្រូវការ Activation Key ទេ ព្រោះវាមិនមែនជា App របស់អតិថិជន។

⛔ **អត្ថបទអាជ្ញាប័ណ្ណពេញលេញជាឯកសារគ្រប់គ្រង** — សេចក្តីសង្ខេបខាងលើមិន
ជំនួសវាទេ ៖

| ឯកសារ | ខ្លឹមសារ |
|---|---|
| **[`LICENSE`](../../../LICENSE)** | កម្មសិទ្ធិលើ source code · ការហាមឃាត់ · ការចូលរួមរបស់អ្នកអភិវឌ្ឍ · ច្បាប់គ្រប់គ្រង |
| **[`NOTICE`](../../../NOTICE)** | attribution របស់កូដភាគីទីបីដែល ship (Apache-2.0 · MIT) |
