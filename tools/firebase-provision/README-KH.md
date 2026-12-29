# 🏗️ បង្កើតអតិថិជនថ្មីលើ Firebase ដោយពាក្យបញ្ជាតែមួយ (Windows)

ឧបករណ៍នេះធ្វើជំនួសអ្នកនូវការងារដែលធ្លាប់ចុចដោយដៃក្នុង Firebase Console រាល់ពេលមាន
អតិថិជនថ្មី ៖ **បង្កើត Project · Realtime Database · ដំឡើង Security Rules · បិទការចុះឈ្មោះ
សាធារណៈ · កំណត់របៀប 🔄 ស្តារ · បង្កើតគណនី Login របស់បុគ្គលិក** ហើយបញ្ចប់ដោយ **វាស់សុវត្ថិភាពពិត** និងបញ្ចេញ
Firebase config (បូក Setup Link បើអ្នកចង់)។

✅ **ឥតគិតថ្លៃ** ៖ អតិថិជននីមួយៗនៅតែមាន Firebase Project **ផ្ទាល់ខ្លួន** លើគម្រោង **Spark**
(គ្មានការភ្ជាប់ Billing) ➜ កូតាឥតគិតថ្លៃរៀងៗខ្លួន ដូចការបង្កើតដោយដៃបេះបិទ។ App ZoeW
**មិនប្រែអ្វីទាំងអស់**។

---

## កំណែ

ឧបករណ៍មូលដ្ឋាន **1.0.3** — **មិន deploy ទេ** ហើយវា **មិនប៉ះ `APP_VERSION` ឬ `CACHE_VERSION` របស់ PWA
ណាមួយឡើយ**។ វាពឹងលើ **`firebase-tools` 16.0.1** (Firebase CLI ផ្លូវការរបស់ Google) ដែលចាក់សោកំណែ
**ពិតប្រាកដ** ក្នុង [`package.json`](package.json) និង [`package-lock.json`](package-lock.json)
របស់ថតនេះ។ ⛔ ការឡើងកំណែ `firebase-tools` ត្រូវរត់ checker `firebase-provision-test`
ជាមុន ៖ ឧបករណ៍ប្រើ function ខាងក្នុងរបស់វា ហើយ checker វាស់ថា function ទាំងនោះនៅមាន។

CLI បច្ចុប្បន្នប្រើ `chokidar` ដែលទទួល paths ជាក់លាក់ និងមិនបកស្រាយ glob strings។ Checker ផ្ទៀងផ្ទាត់ module ដែល resolve ពី consumer របស់ CLI ពិត រួមបញ្ចូលឯកសារក្នុងថត a/b និងមិនយកថត c។ Dependency graph លែងមាន consumer របស់ `braces`; ការដំឡើងពឹងលើ `npm ci` ដោយមិនត្រូវការ local backport ទៀតទេ។

## មុខងារ

| ពាក្យបញ្ជា | ធ្វើអ្វី |
|---|---|
| `setup.cmd` | ដំឡើង `firebase-tools` ក្នុងថតនេះ រួចបើក browser ឲ្យ Login គណនី Google (ម្តងគត់) |
| `new-customer.cmd` | អតិថិជនថ្មី ៖ បង្កើតគ្រប់យ៉ាង ➜ វាស់សុវត្ថិភាព ➜ បង្ហាញ config · ពាក្យសម្ងាត់ |
| `deploy-rules.cmd` | ដំឡើង `firebase-database.rules.min.json` (ឯកសារ Publish ដែលដេរីវេពី `firebase-database.rules.json`) ទៅ **អតិថិជនទាំងអស់** ក្នុងពេលតែមួយ រួចវាស់ឡើងវិញ |
| `node provision.js user …` | បន្ថែមបុគ្គលិក ឬកំណត់ពាក្យសម្ងាត់ថ្មី (`--reset`) |
| `node provision.js verify …` | អាន settings/rules · រាយ Project ដែលខ្វះ policy ស្តារ ឬ `scope` មិនត្រូវ (មិនកែវាទេ) · និងសាកសុវត្ថិភាព Project មួយ ឬទាំងអស់; sign-up probe អាចបង្កើតគណនីសាកល្បងបើ sign-up នៅបើក ហើយព្យាយាមលុបវាវិញ |
| `node provision.js restore-policy …` | កំណត់របៀប 🔄 ស្តារ របស់អតិថិជន (`zoew_restore_policy/shop` ៖ ZTO Palm · ZTO Cookie · Sheet / គ្មាន ZTO) ដោយមិនសរសេរជាន់ការកែរបស់អ្នកផ្សេង រួចអានត្រឡប់មកវិញ |
| `node provision.js show …` | បង្ហាញ config និង Setup Link ម្តងទៀត · ម៉ាស៊ីនដែលគ្មាន state របស់ Project នោះ ដាក់ `--branch <លេខសាខា>` ដើម្បីបង្ហាញធាតុ `FIREBASE_PROJECT_IDS` (គ្មានវា ➜ ការព្រមាន ជំនួសធាតុ) |
| `node provision.js doctor` | ពិនិត្យឧបករណ៍ ៖ Node · `firebase-tools` · ការ Login |

**`new` ធ្វើជំហានទាំងនេះតាមលំដាប់** (ជំហាននីមួយៗកត់ទុក ➜ បើធ្លាក់កណ្តាលទី រត់ពាក្យបញ្ជា
ដដែលម្តងទៀត វាបន្តពីកន្លែងធ្លាក់ ដោយមិនបង្កើតស្ទួន) ៖

1. **Project** ៖ `zoew-<លេខសាខា>` (បើឈ្មោះនោះមានគេយករួច ➜ បន្ថែមបច្ច័យ ៤ តួដោយស្វ័យប្រវត្តិ)
2. **Firebase** បើកលើ Project នោះ
3. បើក API ដែលត្រូវការ (Realtime Database · Authentication)
4. **Web App** ឈ្មោះ `ZoeW`
5. **Realtime Database** លំនាំដើម (តំបន់ `asia-southeast1` = សិង្ហបុរី)
6. **Security Rules** ពី `firebase-database.rules.min.json` របស់ repo ➜ អានត្រឡប់មកវិញ ហើយប្រៀបធៀប
7. **របៀប 🔄 ស្តារ** (`zoew_restore_policy/shop`) តាម `--restore-mode` ➜ អានត្រឡប់មកវិញ ហើយប្រៀបធៀប។ Database ដែលមាន policy រួច ➜ រក្សាទុកដដែល ហើយប្រាប់ក្នុង `note`
8. **Authentication** ៖ បើក Email/Password · **បិទ «Enable create (sign-up)»** · **បិទ «Enable delete»** ·
   បើក Email enumeration protection (ស្រេចចិត្ត ៖ បើ Google មិនទទួលវាលនេះ វារាយ `SKIP` ហើយការបិទ sign-up នៅតែអនុវត្ត)
9. **គណនីបុគ្គលិក** `<ឈ្មោះ>@zoew<លេខសាខា>.com` ជាមួយពាក្យសម្ងាត់ចៃដន្យ ១៤ តួ

បន្ទាប់មកវា **វាស់សុវត្ថិភាពដោយផ្ទាល់** ដូចអ្នកវាយប្រហារនឹងធ្វើ ៖

| ការវាស់ | ត្រូវបាន |
|---|---|
| ការកំណត់ Authentication | sign-up និង delete បិទ · Email/Password បើក |
| **ចុះឈ្មោះដោយ apiKey សាធារណៈ** | ត្រូវបដិសេធ (`ADMIN_ONLY_OPERATION`) — បើចុះឈ្មោះបាន វាលុបគណនីសាកល្បងនោះ ហើយរាយ **FAIL** |
| Security Rules លើ Database | ដូច `firebase-database.rules.min.json` បេះបិទ |
| អានទិន្នន័យដោយគ្មាន Login | ត្រូវបដិសេធ |
| របៀប 🔄 ស្តារ (អានតែប៉ុណ្ណោះ) | មាន policy ត្រឹមត្រូវ · `scope` = URL Database របស់ Project នេះ · សាខាត្រូវគ្នា |
| Login របស់បុគ្គលិកដែលទើបបង្កើត | ចូលបាន |
| អានទិន្នន័យក្រោយ Login | អានបាន (App ដើរ) |

## របៀបប្រើប្រាស់

### ជំហានទី ១ — ដំឡើង (ម្តងគត់)

1. ដំឡើង **Node.js 22 LTS** (យ៉ាងតិច `22.22.2`) · **24 LTS** (យ៉ាងតិច `24.15.0` · CI ប្រើ 24) ឬ **26 LTS** ពី <https://nodejs.org/>។ `setup.cmd` និង package engines ផ្ទៀងខ្សែកំណែទាំងបីតាម dependency ក្នុង lockfile។
2. បើក <https://console.firebase.google.com/> ដោយគណនី Google ដែលអ្នកប្រើបង្កើតអតិថិជន ហើយយល់ព្រម
   **Terms of Service** របស់ Firebase ម្តង (បើមិនទាន់)។
3. ចុចពីរដងលើ **`setup.cmd`** ➜ browser បើក ➜ Login គណនី Google ដដែល ➜ ត្រឡប់មកវិញ ➜
   `doctor` ត្រូវរាយ `logged in : <អ៊ីមែលរបស់អ្នក>`។

រាល់ពេលអាប់ដេតឧបករណ៍ពី GitHub ត្រូវរត់ `setup.cmd` ម្តងទៀត ឬ `npm ci --ignore-scripts` ពីថតនេះ ដើម្បីដំឡើង dependency ដែលចាក់សោក្នុង repo។

### ជំហានទី ២ — អតិថិជនថ្មី

បើក Command Prompt ក្នុងថតនេះ រួចវាយ ៖

```bat
new-customer.cmd --branch 881859 --user sok,chan --restore-mode palm --app-url https://<ZoeW-site-របស់អ្នក>.netlify.app
```

- `--branch` ៖ លេខសាខា ZTO (លេខឡាតាំង ១ ដល់ ៣២ ខ្ទង់) ➜ អ៊ីមែល `sok@zoew881859.com` · `chan@zoew881859.com`
- `--user` ៖ ឈ្មោះបុគ្គលិក (បំបែកដោយ comma) ឬអ៊ីមែលពេញ
- `--restore-mode` ៖ `palm` (ZTO Palm) · `cookie` (ZTO Cookie) · `local` (Sheet / គ្មាន ZTO) ➜ គ្មានវា ឧបករណ៍សួរមុនបង្កើតអ្វីទាំងអស់
- `--app-url` ៖ ដាក់ **ម្តងគត់** ➜ ឧបករណ៍ចងចាំ ហើយបង្ហាញ **Setup Link** រាល់អតិថិជន
- ចុចពីរដងលើ `new-customer.cmd` ដោយគ្មានអ្វីក៏បាន ➜ វាសួរលេខសាខា ឈ្មោះបុគ្គលិក និងរបៀបស្តារ

ពេល Server បញ្ជាក់ថាបង្កើតគណនីបុគ្គលិកម្នាក់រួច វាបង្ហាញ **អ៊ីមែល និងពាក្យសម្ងាត់** ភ្លាម មុនបន្តគណនីបន្ទាប់។ នៅចុងបញ្ចប់ វាបង្ហាញ Firebase config · Setup Link និងលទ្ធផលផ្ទៀងផ្ទាត់។ ការបង្ហាញពាក្យសម្ងាត់មិនមែនជាភស្តុតាងថាការរៀបចំទាំងមូលឆ្លងការផ្ទៀងផ្ទាត់ទេ។
⛔ **ពាក្យសម្ងាត់បង្ហាញតែម្តងគត់ ហើយមិនរក្សាទុកក្នុងឯកសារណាទេ** ➜ ចម្លងវាមុនបិទបង្អួច។
បើគណនីបន្ទាប់បរាជ័យ សូមរក្សាពាក្យសម្ងាត់ដែលបានបង្ហាញ រួចសាកបញ្ជាដដែលឡើងវិញ។ គណនីដែលបានបង្កើតមិនត្រូវ reset ស្វ័យប្រវត្តិទេ។ បើបាត់ពាក្យសម្ងាត់ ឧបករណ៍បង្ហាញបញ្ជា `user --project <id> --user <email> --reset` សម្រាប់អ្នកជ្រើសរើសដោយចេតនា។
បើភ្លេចចម្លង ➜ `node provision.js user --project zoew-881859 --user sok --reset`។

លទ្ធផល (exit code) ៖ `0` រួចរាល់ និងវាស់ឆ្លងទាំងអស់ · `1` មានអ្វីធ្លាក់ (អានសារ ហើយរត់ម្តងទៀត) ·
`2` ពាក្យបញ្ជាខុស ឬបោះបង់ · `3` បង្កើតរួច តែការវាស់ខ្លះវាស់មិនបាន (បណ្តាញ) ➜ រត់ `verify` ពេលក្រោយ។

### ជំហានទី ៣ — អ្វីដែលនៅតែធ្វើដោយដៃ

1. **ZoeKeyGen** ៖ បង្កើត Activation Key សម្រាប់អតិថិជននេះ។
2. ផ្ញើ **Setup Link** (ឬ QR ពី ZoeKeyGen ដោយបិទភ្ជាប់ Firebase config ដែលបង្ហាញ) ទៅអតិថិជន។
3. **ពេលប្រើ ZTO ដែលផ្ទៀងអត្តសញ្ញាណ Firebase** ៖ បន្ថែម Project ID និងសាខាដែលអនុញ្ញាតក្នុង Netlify env
   `FIREBASE_PROJECT_IDS` (ឧ. `zoew-881859:881859`, site `zoew`) រួច **Trigger deploy** — ផ្នែក «Still manual» ចុងបញ្ចប់បង្ហាញធាតុ `Project ID:សាខា` នេះរួចស្រេច។ ការចងសាខាចាំបាច់សម្រាប់ `/detail` ដែលកំណត់ branch restriction; កុំជឿលេខសាខាក្នុងអ៊ីមែលតែឯង។ របៀបកំណត់តាម [`docs/zoew/ZTO-SETUP-KH.md`](../../docs/zoew/ZTO-SETUP-KH.md)។
   ⛔ **ZTO Palm តាម Singapore** ៖ `FIREBASE_PROJECT_IDS` ត្រូវដូចគ្នាក្នុង Supabase Function secrets ផង ហើយបើ ZoeKeyGen បង្ហាញផ្លូវ ZTO Palm = Singapore ➜ **↩️ ត្រឡប់ទៅ Netlify មុន** រង់ចាំ ៥ នាទី ➜ ប្តូរទាំង Netlify និង Supabase ➜ Trigger deploy ➜ ⚡ ប្តូរមក Singapore វិញ។ ប្តូរពេលនៅ Singapore ➜ ZTO Palm ឈប់សម្រាប់ហាងទាំងអស់ (ជំហានជួសជុល ៖ [`docs/zoew/ZTO-PALM.md`](../../docs/zoew/ZTO-PALM.md) «ត្រឡប់ក្រោយ»)។
   ⛔ Function អានបានច្រើនបំផុត **១០២៤** Project ID។ Project លើសពិដានមិនទទួលសិទ្ធិ; ធាតុខុសទម្រង់ (ឧ. សាខាមិនមែនលេខ) បិទតែ Project របស់វា ហើយមិនធ្លាក់ទៅការជឿសាខាក្នុងអ៊ីមែល។

### ដំឡើង Rules ថ្មីទៅអតិថិជនទាំងអស់

ពេល `firebase-database.rules.json` ប្រែ (CLAUDE.md ច្បាប់ ១០) រត់ `node supabase/scripts/generate-rules-sql.mjs` ជាមុន (វាសរសេរ `firebase-database.rules.min.json` ថ្មី) ហើយជំនួសការ paste ក្នុង Console ម្តងមួយៗ ៖

```bat
deploy-rules.cmd
```

វារាយ Project ទាំងអស់ដែលឧបករណ៍នេះស្គាល់ ➜ សួរ **YES** ➜ ដំឡើង ➜ អានត្រឡប់មកវិញ ➜ រត់ `verify`
លើទាំងអស់។ សាកមុន ដោយមិនកែអ្វី ៖ `node provision.js rules --all --dry-run` (Firebase ពិនិត្យទំហំ និងអាន rules ពិត)។
ឧបករណ៍បដិសេធ `firebase-database.rules.min.json` ដែលចាស់ជាងប្រភព ឬធំលើស ២៥២ ១៦០ បៃ ➜ រត់ generator ម្តងទៀត។
តាម Console ៖ paste ខ្លឹមសារ `firebase-database.rules.min.json` ទាំងមូល ➜ Publish (⛔ កុំ paste `firebase-database.rules.json` ៖ ធំលើសដែន Console)។ Project មួយជាក់លាក់ ៖
`node provision.js rules --project zoew-881859`។

### កំណត់ការស្តាររបស់អតិថិជន (🔄 ស្តារ)

App បើក 🔄 ស្តារ លុះត្រាតែ Database មាន `zoew_restore_policy/shop` ត្រឹមត្រូវ (App · ក្បួន Rules មិនអនុញ្ញាតឲ្យសរសេរវាទេ)។ `new` កំណត់វាម្តងសម្រាប់ Project ដែលមិនទាន់មាន; ប្តូររបៀប ឬជួសជុលតាម ៖

```bat
node provision.js restore-policy --project zoew-881859 --mode palm --yes
```

- `--mode` ៖ `palm` (ZTO Palm) · `cookie` (ZTO Cookie) · `local` (Sheet / គ្មាន ZTO)
- សាខាយកពី state របស់ Project (ឬ `--branch <លេខសាខា>` លើម៉ាស៊ីនដែលគ្មាន state) · `local` ➜ សាខាទទេ
- `scope` = URL Database របស់ Project (ទម្រង់ origin) ➜ ដូច Config របស់ App និង Function
- epoch កើន ១ រាល់ការប្តូរ · បើអ្នកផ្សេងកែក្នុងពេលជាមួយគ្នា ➜ មិនសរសេរអ្វីទេ ហើយប្រាប់ឲ្យរត់ម្តងទៀត
- ការប្តូរនីមួយៗ (ពី ➜ ទៅ · ពេល) ត្រូវបានកត់ក្នុង state របស់ Project លើម៉ាស៊ីននេះ (`restorePolicyLog`)

Netlify ក៏ត្រូវការ target របស់ Project នេះដែរ (មើល [`docs/zoew/ZTO-SETUP-KH.md`](../../docs/zoew/ZTO-SETUP-KH.md) «សិទ្ធិស្តារ Palm និង Cookie»)។

### អតិថិជនចាស់ (Project ដែលបង្កើតដោយដៃ)

ដើម្បីឲ្យ `deploy-rules.cmd` ស្គាល់វា និងចាក់សោ sign-up លើវាដែរ ៖

```bat
node provision.js new --project-id <project-id-ចាស់> --branch 881859 --restore-mode palm --adopt
```

⛔ `--adopt` ត្រូវការ ព្រោះ Project នោះមានរួច ៖ ឧបករណ៍មិនយក Project ដែលមានស្រាប់ដោយស្ងាត់ទេ។
វាមិនបង្កើត Database ថ្មី (ប្រើមួយដែលមានរួច) ហើយមិនប៉ះគណនីដែលមានរួច។

### ពេលមានបញ្ហា

| សារ | ធ្វើអ្វី |
|---|---|
| `Not logged in to Firebase` | រត់ `setup.cmd` ម្តងទៀត |
| `... Terms of Service ...` | បើក Firebase Console ដោយគណនីដដែល ➜ យល់ព្រម ➜ រត់ម្តងទៀត |
| project quota / `exceeded` | Google កំណត់ចំនួន Project ក្នុងមួយគណនី ➜ លុប Project ដែលលែងប្រើ ឬស្នើបន្ថែមកូតាពី Google |
| `timed out` | ការងារអាចនៅតែចប់ខាង Google ➜ រត់ពាក្យបញ្ជាដដែលម្តងទៀត |
| `[FAIL] public sign-up blocked` | sign-up នៅបើក ➜ Console ➜ Authentication ➜ Settings ➜ User actions ➜ ដកធីក **Enable create (sign-up)** ➜ `verify` ម្តងទៀត |
| `[FAIL] database rules` | `node provision.js rules --project <id>` |
| `[FAIL] restore policy` | `node provision.js restore-policy --project <id> --mode palm` (ឬ `cookie` · `local`) |

ឯកសារ `state/` ក្នុងថតនេះកត់ Project ដែលឧបករណ៍ស្គាល់ (ដើម្បីបន្តការងារ និង `--all`) ⛔ កុំលុបវា។

បញ្ជា `new` · `user` · `rules` ដែលមិនមែន `--dry-run` និង `show` ដែលរក្សា `--app-url` ឬ `--email-prefix` កក់ឯកសារ `.provision.lock` ក្នុងថត state មុនអាន state ឬហៅ API ហើយរក្សារហូតដល់បញ្ជាបញ្ចប់។ បញ្ជាមួយទៀតដែលចង់សរសេរ state ដូចគ្នាបញ្ឈប់ដោយ exit `2`; រង់ចាំបញ្ជាដំបូងចប់ រួចសាកឡើងវិញ។ `rules --dry-run` · `show` ធម្មតា · `verify` មិនសរសេរ state ហើយមិនកក់ lock នេះទេ; `verify` នៅតែមាន sign-up probe ដែលពិពណ៌នាខាងលើ។

បើបិទដំណើរការកណ្ដាលផ្លូវ lock អាចនៅសល់។ `new` ដែលបញ្ឈប់ដោយ timeout រក្សា lock ព្រោះ step ចាស់អាចនៅបន្តសរសេរ state; កុំសាកបញ្ជាថ្មីរហូតដល់ផ្ទៀង និងសង្គ្រោះដោយដៃ។ ឧបករណ៍មិនលុបវាដោយស្វ័យប្រវត្តិតាមអាយុ ឬ PID ទេ។ មុនលុប **តែ** `.provision.lock` ដោយដៃ៖
1. ផ្ទៀង `pid` · `startedAt` · `command` ក្នុងឯកសារនោះ ហើយបញ្ជាក់ថាដំណើរការដើម និងអ្នកប្រើថត state នេះផ្សេងទៀតបានឈប់ពិត។ កុំលុប ឬជំនួស lock ពេលបញ្ជាមួយនៅរត់។
2. ផ្ទៀងស្ថានភាព Google ប្រសិនបើមាន timeout ឬលទ្ធផលមិនច្បាស់ និងរក្សាច្បាប់ចម្លង state ជាមុន។ Timeout មិនបញ្ជាក់ថាការងារលើ Google បានឈប់ទេ។
3. លុបតែឯកសារ lock រួចសាកបញ្ជាដដែល។ កុំលុបឯកសារ Project ឬថត state ទាំងមូល។

lock នេះសម្របសម្រួលតែបញ្ជារបស់ឧបករណ៍ដែលប្រើថត state ដូចគ្នាលើ filesystem មូលដ្ឋាន។ វាមិនចាក់សោ Google ឬបញ្ជាពីកុំព្យូទ័រ/ថត state ផ្សេងទេ ហើយមិនធានាការងាររួមលើ network filesystem ទេ។


## ប្រព័ន្ធសុវត្ថិភាព

- API client និង login/sign-up probe របស់ឧបករណ៍បដិសេធ HTTP redirect ដើម្បីរក្សា password និង request body នៅគោលដៅដើម។

- **Login ជាការ Login ផ្លូវការរបស់ Firebase CLI** ៖ token រស់ក្នុង configstore របស់ `firebase-tools`
  លើកុំព្យូទ័ររបស់អ្នក (មិនចូល repo · មិនចូល `state/`)។ ចាកចេញ ៖
  `node node_modules/firebase-tools/lib/bin/firebase.js logout`។
- **ពាក្យសម្ងាត់** បង្កើតដោយ `crypto` (១៤ តួ · គ្មានតួអក្សរងាយច្រឡំ) បង្ហាញលើអេក្រង់ **តែម្តង**
  ហើយ **មិនដែលសរសេរចូលឯកសារ**។ `state/` ផ្ទុកព័ត៌មានរៀបចំ Project · សាខា · អ៊ីមែល · ជំហានដែលបានធ្វើ និងការកំណត់ឧបករណ៍; វាមិនផ្ទុកពាក្យសម្ងាត់ ឬ token ទេ។ កូដស្នើ mode 600 នៅពេលសរសេរ; លើ Windows ត្រូវការពារថតដោយសិទ្ធិរបស់ Windows user ផង។
- **sign-up ត្រូវបានវាស់ មិនមែនជឿ** ៖ ឧបករណ៍សាកចុះឈ្មោះគណនីថ្មីដោយ apiKey សាធារណៈ (ដូចអ្នកណាម្នាក់ដែលមាន
  Setup Link) ➜ ត្រូវបដិសេធ។ បើចុះឈ្មោះបាន វាព្យាយាមលុបគណនីនោះវិញ ហើយរាយ **FAIL**; បើលុបមិនបាន ត្រូវលុបតាមការណែនាំក្នុងលទ្ធផល។
  ⛔ Security Rules អនុញ្ញាតគ្រប់គណនីដែល Login ➜ sign-up ដែលបើក = អ្នកណាក៏អាន/សរសេរទិន្នន័យអតិថិជនបាន។
- **Rules មានប្រភពតែមួយ** គឺ `firebase-database.rules.json` របស់ repo ➜ ឧបករណ៍ដំឡើងឯកសារ Publish `firebase-database.rules.min.json`
  ដែល token ដូចប្រភពគ្រប់ rule ➜ ក្រោយដំឡើង វាអានត្រឡប់មកវិញ ហើយប្រៀបធៀប ➜ ការឃ្លាតលេចជា **FAIL**។
- **ឧបករណ៍មិនយក Project ដែលមានស្រាប់ដោយស្ងាត់** (ត្រូវ `--adopt`) · **មិនប្តូរពាក្យសម្ងាត់គណនីដែលមានស្រាប់**
  (ត្រូវ `user --reset`) · `rules` សួរ **YES** មុនដំឡើង។
- សារលើអេក្រង់ជា **ASCII អង់គ្លេស** ព្រោះ `cmd.exe` បំបែកអក្សរខ្មែរ។

## អាជ្ញាប័ណ្ណ

**កម្មសិទ្ធិឯកជន** — រក្សាសិទ្ធិគ្រប់យ៉ាង © 2026 **ហ៊ុន ម៉េង ស្រូយ (MENGSROY HEN)**។

ផ្នែកមួយនៃ Zoe-System សម្រាប់ប្រើក្នុងអាជីវកម្មរបស់ម្ចាស់ប៉ុណ្ណោះ។ ឧបករណ៍នេះមិនត្រូវការ Activation Key ទេ
ព្រោះវាមិនមែនជា App របស់អតិថិជន — វាជាឧបករណ៍ថែទាំដែលរត់លើកុំព្យូទ័ររបស់ម្ចាស់។ `firebase-tools`
(អាជ្ញាប័ណ្ណ MIT របស់ Google) ត្រូវបានដំឡើងដោយ npm លើកុំព្យូទ័ររបស់អ្នក ហើយ **មិនចូល repo** ទេ។

⛔ **អត្ថបទអាជ្ញាប័ណ្ណពេញលេញជាឯកសារគ្រប់គ្រង** — សេចក្តីសង្ខេបខាងលើមិនជំនួសវាទេ ៖

| ឯកសារ | ខ្លឹមសារ |
|---|---|
| **[`LICENSE`](../../LICENSE)** | កម្មសិទ្ធិលើ source code · ការហាមឃាត់ · ការចូលរួមរបស់អ្នកអភិវឌ្ឍ · ច្បាប់គ្រប់គ្រង |
| **[`NOTICE`](../../NOTICE)** | attribution របស់កូដភាគីទីបីដែល ship (Apache-2.0 · MIT) |
