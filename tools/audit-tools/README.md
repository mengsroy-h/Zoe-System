# audit-tools

ឧបករណ៍ static-check + តេស្តសម្រាប់ការធ្វើ audit លើ Zoe-System។
ឧបករណ៍នៅ `tools/audit-tools/` ហើយរត់ពី **root** នៃ repo។ **មិនមែនជាផ្នែកនៃ App ណាមួយទេ — មិន deploy ទេ។**

> 📖 ឯកសារនេះសរសេរតែ **កំណែ · មុខងារ · របៀបប្រើប្រាស់ · ប្រព័ន្ធសុវត្ថិភាព ·
> អាជ្ញាប័ណ្ណ**។ **ហេតុអ្វី** checker នីមួយៗមាន និងលេខដែលវាស់បាន ស្ថិតក្នុង
> **[docs/HISTORY.md](../../docs/HISTORY.md)**។

---

## កំណែ

ឧបករណ៍ទាំងនេះ **គ្មានកំណែផ្ទាល់ខ្លួន** ហើយ **មិនប៉ះ `APP_VERSION` ឬ
`CACHE_VERSION`** របស់ App ណាមួយឡើយ (`version-bump-scope.js` លើកលែងផ្លូវ
`tools/audit-tools/`)។ ចំនួន assertion ពិតរបស់ checker នីមួយៗ **បោះពុម្ពពេលរត់** —
⛔ កុំចម្លងលេខទាំងនោះចូលឯកសារ ព្រោះវាចាស់លឿន។

---

## មុខងារ

តេស្តរបស់ ZoeW ស្ថិតនៅ `tools/audit-tools/zoew/tests/`; scripts សម្រាប់វាស់ និង fixtures ស្ថិតនៅ `tools/audit-tools/zoew/scripts/` និង `tools/audit-tools/zoew/runtime/`។ តេស្ត Apps Script ស្ថិតនៅ `tools/audit-tools/zto-import/test.js`។ រត់ Vitest តាម `npm --prefix ZoeW test` ដដែល; បើជ្រើសឯកសារ ប្រើផ្លូវថ្មី `tools/audit-tools/zoew/tests/`។ README របស់ App នៅ [`ZoeW/README.md`](../../ZoeW/README.md) និង [`ZoeKeyGen/README.md`](../../ZoeKeyGen/README.md); ឯកសារណែនាំផ្សេងរបស់ ZoeW នៅ [`docs/zoew/`](../../docs/zoew/DEVELOPMENT.md)។

`run-all.sh` រត់បញ្ជីការត្រួតពិនិត្យដែលចុះឈ្មោះក្នុង script; សង្ខេបតាមប្រធានបទ (ក្រុមលម្អិត ៖ ចំណងជើងក្នុងផ្នែក ៦) ៖

| ក្រុម | គ្របអ្វី |
|---|---|
| **តក្កវិជ្ជាអាជីវកម្ម** | ច្បាប់លុប/ដក · ធុងសំរាម · ការសម្អាតស្វ័យប្រវត្តិ · ស្ថិតិយក · ចំណូល |
| **បណ្តាញ និងការតភ្ជាប់** | timeout · retry · ការស្តារ listener · សម្ពាធសំណើ · បណ្តាញ «ភ្ជាប់តែស្លាប់» |
| **Service Worker** | សំបក cache · ការធ្វើឲ្យស្រស់ · ការធ្លាក់របស់ Cache API · ល្បឿនបើក App |
| **UI និងទម្រង់បង្ហាញ** | កាយវិការ · ចលនាផ្ទាំង · មាត្រដ្ឋានអក្សរ · ទម្រង់លើអេក្រង់ ៣២០–១៤៤០px (ទូរស័ព្ទ · ថេប្លេត · ផ្តេក · desktop ៖ `SIZES` ក្នុង `layout-check.js`) |
| **សុវត្ថិភាព** | CSP · XSS · ការលាក់ secret · storage · License · ចាក់សោ App |
| **Meta (ឧបករណ៍ត្រួតពិនិត្យឧបករណ៍)** | checker អាចធ្លាក់បានទេ · ព្យួរបានទេ · ការធ្លាក់ឡើងដល់ exit code ទេ |

ការត្រួតពិនិត្យដែលហៅ `chromium.launch(` (រាប់បាន ៖ `grep -l 'chromium\.launch(' tools/audit-tools/*.js tools/audit-tools/emu/*.js`) បើក **Chromium ពិត** ហើយវាស់ឥរិយាបថពិត មិនមែនអានកូដទេ — ⛔ កុំចម្លងចំនួនមកទីនេះ (វាចាស់លឿន)។

---

## របៀបប្រើប្រាស់

សម្រាប់របាយការណ៍ function ពី TypeScript source ដើម រត់ `node tools/audit-tools/zoew/scripts/source-function-reachability.mjs [tsconfig.app.json] [source-root]` ពី root repo។ លំនាំដើមវាស់ `ZoeW/src` ជាមួយ config របស់ app; មិនរត់ជា gate ក្នុង `run-all.sh` ទេ។ JSON បែងចែក `retained`, `candidate`, `unknown`; `candidate` មិនមែនជាសិទ្ធិលុប។ Public exports ត្រូវរក្សាទុកដោយប្រុងប្រយ័ត្ន។ Input មិនពេញលេញ ឬ dynamic scope ដែលមិនគាំទ្រ ចេញ code 2; source hashes ជា snapshot មិនមែនជំនួស backend/browser ឬ generated audit consumer verification ទេ។

### ១. ដំឡើង dependency (ម្តងក្នុងមួយ session)

```bash
npm ci --prefix ZoeW
npm ci --prefix supabase      # អ្នកយាម Supabase ៖ Postgres ពិត (`@embedded-postgres`) · Deno ដូច Edge Function · `pg` · supabase-js · typescript
npm ci --prefix tools/firebase-provision --ignore-scripts   # firebase-tools ពិតសម្រាប់ firebase-provision-test
bash tools/actions-runners/prepare-audit-cache.sh fonts     # font ពិតរបស់ App (Kantumruy Pro · Inter)
```

ZoeW ជា React ➜ dependency របស់វា (`vite` · `acorn` · `playwright-core` · `esbuild`) ក៏ជា dependency របស់ checker ដែរ
(`run-all.sh` ប្រើ `ZoeW/node_modules` ជា `NODE_PATH`)។

| Package | ត្រូវការសម្រាប់ |
|---|---|
| `acorn` | checker ស្តាទិចដែល parse តាម AST |
| `playwright-core` | តេស្តដែលបើក Chromium ពិត |
| `xlsx` | ការត្រួតពិនិត្យ XML ដែល Export emit ចេញ |
| `firebase-tools` (`tools/firebase-provision/node_modules`) · `openssl` | `firebase-provision-test` ៖ រត់ CLI បង្កើតអតិថិជនពិតទល់ Google ក្លែងលើ HTTPS |

បើខ្វះ dependency ត្រូវអានលទ្ធផល checker នីមួយៗ៖ ខ្លះរាយ **SKIP** ខ្លះ **FAIL** (ឧ. `zoew-suite-test` ខ្វះ `node_modules`)។ `run-all.sh` ប្រមូលលទ្ធផល
ហើយរាយ `SKIPPED`/`PARTIAL PASS` **ដាច់ពី `PASS`** ដើម្បីកុំឲ្យការគ្របតេស្ត
មើលទៅពេញខណៈ browser មិនបានរត់។ មានមួយផ្នែក ឬរំលង ➜ សេចក្ដីសង្ខេប ⚠️ «មិនពេញលេញ»;
`exit 0` ដោយគ្មានទង់ STRICT បញ្ជាក់តែគ្មាន checker ដែលរាយ FAIL មិនបញ្ជាក់ការគ្របដណ្តប់ពេញទេ។

Chromium នៅ `/opt/pw-browsers/chromium-*/chrome-linux/chrome` — ប្តូរបានតាម
env `*_CHROME` របស់ checker នីមួយៗ។ checker browser កាត់បណ្តាញ ➜ font ត្រូវមានក្នុងម៉ាស៊ីន ៖ ខ្វះវា
`layout-check` បង្ហាញ `NOTE` (ឬធ្លាក់ពេល `RUNALL_STRICT=1`) ព្រោះទំហំអត្ថបទមិនដូចអ្វីដែលអតិថិជនឃើញ។

### ២. រត់ទាំងអស់

```bash
bash tools/audit-tools/run-all.sh
```

ការរត់ធម្មតាប្រើ owned command lifecycle លើ Linux/WSL ដែលអាន `/proc` បាន និងមាន Java/JAR ត្រៀមរួច។ ត្រូវ export `ZOE_RTDB_JAR` ទៅ prepared JAR ដែលផ្ទៀងតាម metadata ដើម; CI ផ្តល់វាតាម cache-preparation។ កុំ prestart global9000៖ helper បើក JVM ផ្ទាល់ម្តងមួយក្នុង canonical task ហើយបញ្ចប់មុន task បន្ទាប់; listener របស់អ្នកផ្សេងមិនត្រូវ adopt/kill។ Setup ពេញរស់នៅ Runbook; helper មិន install/download emulator។

**លំដាប់សម្រាប់ session រស់នៅ [CLAUDE.md — Runbook](../../CLAUDE.md#-runbook)**៖ ពិនិត្យលឿនតាមផ្នែកដែលកែ ហើយឱ្យ CI រត់គ្រប់ផ្នែក៖ ៥ លើ GitHub public ឬ ៤ លើ self-hosted runner។ ពាក្យបញ្ជារត់ពេញខាងលើសម្រាប់ CI ឬករណី fallback ដែល Runbook អនុញ្ញាត។ បៃតងបញ្ជាក់តែផ្លូវ និង assertions ដែលបានវាស់។
ត្រូវផ្ទៀង state ពិត និងសាក mutation ដើម្បីរក checker ដែលបៃតងទោះទិន្នន័យខុស; មិនស្មើគ្មានកំហុសគ្រប់ករណីទេ។

លើ ZoeW React វា **build tree វាស់** (`tools/audit-tools/zoew/scripts/build-audit.mjs` ➜ `ZoeW/dist-audit/measure-root` ៖ ឯកសារ repo
ទាំងអស់ លើកលែង `ZoeW/` ដែលជំនួសដោយ build វាស់) រួចរត់ checker ទាំងអស់នៅទីនោះ។

**ប្រភព និង artifact មិនមែនឯកសារតែមួយ**៖ `ZoeW/src/**` ជាប្រភព React/TypeScript; `ZoeW/dist/` ជា build សម្រាប់ App។
`ZoeW/dist-audit/ZoeW/app.js` ជាទិដ្ឋភាពអត្ថបទដែលផលិតពីប្រភពសម្រាប់ checker ស្រង់ function មិនមែនឯកសារដែលត្រូវកែដោយដៃទេ។
`react-render.cjs` គូរ JSX ពិតសម្រាប់តេស្ត SSR ដោយចាក់ state ជាបណ្តោះអាសន្ន ហើយស្តារវាក្រោយសេណារីយ៉ូនីមួយៗ។
ការវាស់ function/SSR មិនជំនួសការវាស់ browser ពិត ឬឧបករណ៍ពិតទេ; build ធ្លាក់ ឬតេស្តមិនរត់ មិនរាប់ជា PASS។

**lane ស្របគ្នា** — checker រត់ស្របគ្នាក្នុងព្រំដែន; វឌ្ឍនភាពចាប់ផ្តើម/ចប់បង្ហាញភ្លាម ហើយ output លម្អិត **តាមលំដាប់បញ្ជីជានិច្ច** (checker នីមួយៗសរសេរ
ចូលឯកសារដាច់ ➜ បោះពុម្ពពេលអ្នកនៅខាងមុខចប់)។ ជួរនីមួយៗមានពេលវេលា ហើយចុងក្រោយមានសេចក្តីសង្ខេប ៖ ពេលរត់ ·
ឈ្មោះ checker **❌ ធ្លាក់ · ◐ មួយផ្នែក · ⊘ រំលង** · **១០ យឺតជាងគេ**។

| env | លំនាំដើម | អត្ថន័យ |
|---|---|---|
| `RUNALL_JOBS` | ចំនួន CPU ក្នុងព្រំដែន 2–6 | ចំនួន checker ស្របគ្នា · `1` = ជាជួរ (លំដាប់ដូចបញ្ជី) |
| `RUNALL_PROGRESS=0` | បើក (`1`) | បន្ទាត់ចាប់ផ្តើម និងចប់បង្ហាញភ្លាមតាមការរត់ពិត; `0` បិទតែវឌ្ឍនភាព មិនបិទលទ្ធផលលម្អិតតាមលំដាប់ ឬសេចក្តីសង្ខេបទេ |
| `RUNALL_BROWSER_JOBS` | ស្មើ `RUNALL_JOBS` | checker ដែលបើក Chromium ស្របគ្នាអតិបរមា (បន្ថយបើសង្ស័យថាការធ្លាក់ browser មកពីការប្រជែង CPU) |
| `CHECKER_TIMEOUT` | checker ទូទៅ ៣០០វិ · money RTDB ២៤០០វិ · money Supabase ៣០០០វិ | កំណត់តម្លៃដោយផ្ទាល់ ដើម្បី override ពិដានគ្រប់ checker; timeout នៅតែរាប់ជា FAIL |
| `RUNALL_STRICT=1` | បិទក្នុង session · បើកក្នុង CI | checker រំលង ឬវាស់តែមួយផ្នែក ➜ exit មិនមែនសូន្យ; មិនបម្លែង SKIP ទៅ PASS |
| `RUNALL_STATE` | `<git-dir>/zoe-runall-state.tsv` ក្នុង session · ទទេក្នុង CI | ឯកសារលទ្ធផល ៖ ១ បន្ទាត់/checker (ស្លាក · សាលក្រម · វិនាទី · hash របស់ tree · អត្ថបទ) សរសេរ **ភ្លាមពេល checker ចប់** · ទទេ (`RUNALL_STATE=`) = បិទ |
| `RUNALL_RESUME=1` | បិទ | រត់ checker ដែល **ធ្លាក់ · គ្មានលទ្ធផល · SKIPPED · PARTIAL** · យកតែ `PASS` ពេញលេញពី state (សម្គាល់ `↺`) · ⛔ **បដិសេធ** (exit 2) បើ tree ប្រែ |
| `RUNALL_ONLY=a,b` | — | រត់តែ checker ដែលមានឈ្មោះ (ស្លាកក្នុង output ឬ `tools/audit-tools/<ឈ្មោះ>.js` ដូច `money-guardian-test` · `emu/ledger-revert-emu-test`) · ឈ្មោះមិនស្គាល់ ➜ បដិសេធ · សេចក្តីសង្ខេបប្រកាស «មិនពេញលេញ» |
| `RUNALL_SHARD=k/n` | — | រត់តែផ្នែកទី k ក្នុង n (CI ៖ `audit.yml` បែងចែកក្នុងក្រុមនីមួយៗរបស់ `RUNALL_GROUP`) · ការបែងចែកដេរីវេពីបញ្ជី + `RUNALL_HINTS` តែប៉ុណ្ណោះ ➜ ផ្នែកទាំង n មិនជាន់ · មិនខ្វះ · តម្លៃខុស ➜ បដិសេធ · សេចក្តីសង្ខេបប្រកាស «មិនពេញលេញ» (tree បៃតងតែពេលផ្នែកទាំង n បៃតង) |
| `RUNALL_GROUP=code\|browser\|postgres` | — | រត់តែក្រុមមួយ ➜ តេស្ត browser និង Postgres ពិតមាន CI job ដាច់ដោយឡែក · ក្រុមដេរីវេពីប្រភព checker (`runall_group`) និងពីប្រភពតេស្ត Vitest (`zoew/test-kinds.mjs`) មិនមែនបញ្ជីដៃ · ការនាំចូល Firebase សុទ្ធ (`--provider=native`) នៅ code ព្រោះវា fsync បង្កាន់ដៃក្នុង ៣ វិនាទី មិនអាចដណ្តើម disk ជាមួយ Postgres · ក្រុមទាំង៣ រួមគ្នា = បញ្ជីពេញ មិនជាន់ មិនខ្វះ · ឈ្មោះខុស ➜ បដិសេធ |

```bash
bash tools/audit-tools/run-all.sh                                   # ពេញ (lane ស្របគ្នា)
RUNALL_RESUME=1 bash tools/audit-tools/run-all.sh                   # បន្តអ្វីដែលខ្វះ/ធ្លាក់/រំលង/មួយផ្នែក
RUNALL_ONLY=layout-check,emu/crud-rules-flow bash tools/audit-tools/run-all.sh   # រត់ឡើងវិញតែ ២
RUNALL_GROUP=code RUNALL_SHARD=2/4 bash tools/audit-tools/run-all.sh   # ក្រុមកូដ ផ្នែកទី ២ ក្នុង ៤ (ដូច job CI មួយ)
cat "$(git rev-parse --absolute-git-dir)/zoe-runall-state.tsv"               # មើលវឌ្ឍនភាពខណៈកំពុងរត់
```

- ការបែង shards ប្រើពេល checker និងពេលនៃការហៅដែលខុសគ្នា ជាមួយគំរូ CI ថេរ៖ lane ២ · browser ១ · emulator ១ · checker ឯកោ។ ពេលដែលបង្ហាញជាការប៉ាន់ស្មាន; ការវាស់ល្បឿនពិតត្រូវអាន CI លើ commit ថ្មី។
- ពេលកែការប៉ាន់ស្មាន ប្រើ median នៃ checker ដែល PASS ពី CI ដែលមាន CPU និងករណីត្រូវគ្នា ហើយបង្គត់ឡើងទៅវិនាទី។ ករណីដែលប្ដូរ heap ឬភាពឯកោ ត្រូវប្រើការវាស់ក្រោយការប្ដូរ; កុំយកពេល FAIL ជាថវិកា។ ផ្ទៀងបញ្ជីគ្រប់ checker ម្តងគត់ និង CI ថ្មី មុនអះអាងថាលឿនជាងមុន។
- **hash របស់ tree** = មាតិកាឯកសារដែល git ឃើញ (tracked + untracked មិន ignore) · `tools/audit-tools/emu/real.rules.json` ·
  ទង់ `*_STRICT` ➜ ការកែឯកសារណាមួយ ឬការប្តូរទង់ STRICT = tree ថ្មី ➜ `RUNALL_RESUME=1` បដិសេធ ហើយត្រូវរត់ពេញ។
- `RUNALL_ONLY` (គ្មាន RESUME) រត់ឡើងវិញ **ទោះលទ្ធផលមុនជាអ្វីក៏ដោយ** (ឧ. `PARTIAL` ព្រោះ emulator មិនទាន់ឡើង) ហើយ
  បន្ថែមលទ្ធផលចូល state របស់ tree ដដែល។
- lane ៖ `emu/*` និង `money-guardian` **ម្តងមួយ** (owned RTDB JVM resident តែមួយក្នុង task scope) · `checker-coverage` និង `exit-code-integrity`
  **រត់ម្នាក់ឯង** (ពួកវាសរសេរ/បោសឯកសារស្រមោល `.tmp-poison-*` ក្នុង `tools/audit-tools/` ហើយ fan out ខាងក្នុងរួចស្រាប់) ·
  `emu/registry-purge-atomic-sdk` **រត់ម្នាក់ឯង** ដើម្បីវាស់ deadline ដើមដោយគ្មាន checker ផ្សេងប្រជែង CPU ហើយរក្សា owned emulator scope ដដែល ·
  `modal-keyboard-device` ផ្នែក 3/4 និង 4/4 ដែលវាស់ស៊ុមចលនា live ក៏រត់ម្នាក់ឯង; ផ្នែក geometry 1/4 និង 2/4 នៅ lane browser។
  checker ដែលប្រភពមាន `chromium.launch(` ➜ lane browser។ Same owned API គ្រប emu tasks, exclusive meta ដែលបើក emu children និង BASE diagnostics; nested children ចែក engine របស់ outer task។ Lane ដេរីវេពីប្រភព ហើយ `runall-runner-test.js` ផ្ទៀងវា។
- កិច្ចសន្យា exit ៖ job `node …` នីមួយៗរត់ជាមួយ `--require tools/audit-tools/runall-exit-guard.cjs` ➜ exit code ចាប់ផ្តើម «មិនទាន់សម្រេច»
  ហើយ checker ត្រូវបន្ថយវាខ្លួនឯងក្នុងសេចក្តីសង្ខេប (`process.exitCode = 0` · `process.exit(fail ? 1 : 0)`) ➜ checker ដែល `await`
  promise ដែលមិនដែល settle ឬចប់ដោយមិនសម្រេច ➜ FAIL (`ZOE_RUNALL_EXIT_GUARD`) មិនមែន PASS · កូនរបស់ checker មិនទទួលកិច្ចសន្យានេះ ·
  job ទទួល `RUNALL_JOB_TIMEOUT` និង `RUNALL_JOB_STARTED_MS` (deadline ពិត)។
- **កន្លែងកំហុស** ៖ ក្រោមសារ FAIL នីមួយៗមានបន្ទាត់ `📍` ៖ `កន្លែងបោះកំហុស` និង `កូដ` = ឯកសារ:បន្ទាត់ពិតក្នុង `ZoeW/src/**` · ZoeKeyGen · Function · SQL ·
  `តេស្ត` = បន្ទាត់ការអះអាងក្នុង checker · `ឯកសារ` = ឯកសារដែលសារនិយាយដល់ · `កូដដែល checker វាស់` = function ដែលកំពុងវាស់ ពេលសារមិនប្រាប់ឈ្មោះ
  (ចំណុចចាប់ផ្តើមរក មិនមែនការចោទប្រកាន់)។ ចុងការរត់មានបញ្ជី `📍 កន្លែងកំហុស` នៃ checker ធ្លាក់ទាំងអស់។ លើ GitHub បញ្ជីដដែលលេចជា annotation លើបន្ទាត់កូដ
  និងជាតារាងក្នុង job summary។ `ZOE_SOURCE_LOCATOR=0` បិទបន្ទាត់ទាំងនេះ។
- រត់ checker មួយដោយដៃឲ្យមានទីតាំង ៖ `(cd "$M" && node --require ./tools/audit-tools/runall-exit-guard.cjs tools/audit-tools/<x>.js)` (`$M` = root វាស់)។
- `Ctrl-C` / `TERM` ➜ checker ដែលកំពុងរត់ត្រូវបញ្ឈប់ · លទ្ធផលដែលចប់រួចនៅក្នុង state ➜ `RUNALL_RESUME=1`។
- លំដាប់ **រត់** (មិនមែនលំដាប់បោះពុម្ព) ៖ meta ម្នាក់ឯងមុន រួច checker យូរជាងគេមុន — ពេលពី state មុន ឬពី `RUNALL_HINTS` ក្នុង
  `run-all.sh` ពេល session ថ្មីគ្មាន state (ប៉ះតែលំដាប់ មិនប៉ះសាលក្រម)។

សម្រាប់សាកច្រើនហាង៖ GitHub Actions ➜ **Audit** ➜ **Run workflow** ➜ ជ្រើស branch ហើយគូស `multishop_scale`។
វារត់ `supabase-money-multishop-test` តែមួយ លើ **៨ ហាង × ៣ ឧបករណ៍** ជាមួយ Postgres/browser សាកល្បង និងទង់ STRICT;
មិនសរសេរទៅហាងផលិតកម្ម ហើយមិនជំនួស CI ពេញទេ។ ទុក checkbox បិទ ➜ dispatch ធម្មតា និង PR/push រត់គ្រប់ក្រុម៖ កូដ ៤ · browser ៣ · Postgres ១ job លើ GitHub public ឬ ២ · ២ · ១ លើ runner CPU ២។
Scale run មាន concurrency group ដាច់ ដូច្នេះវាមិន cancel full run របស់ branch ដដែល។

សម្រាប់វាស់ purge លើ JVM ថ្មី៖ workflow `F03 native fresh JVM` រត់ស្វ័យប្រវត្តិលើ PR ដែលប៉ះ input ដែលវាតាមដាន។ Job នីមួយៗបើក emulator JVM និង loopback port ផ្ទាល់; GitHub mode វាស់ heap1024MiB ទាំងពីរលំដាប់ ហើយ self-hosted រក្សា matrix heap512/1024MiB ដដែល; លំដាប់ចំនួន barcode គឺ `249,250,251` និង `251,249,250`។ Fresh JVM មិនធានា fresh host លើ self-hosted runner ទេ។ វាកត់ passive GC/heap counters និង original-effect readback ពេលបរាជ័យ ដោយមិន replay ឬបោស pending evidence។ Deadline15s និង atomic-effect checks នៅដដែល; late complete ឬ HOLD មិនក្លាយជា PASS។ លទ្ធផលនេះមិនជំនួស Audit ពេញតាមចំនួន shards ដែល workflow កំណត់ទេ។ `F03_TIMING_ORDER` ទទួលតែលំដាប់ទាំងពីរនេះ; runtime/cleanup/measurement ខ្វះត្រូវ FAIL។

### ៣. រត់តែមួយ

```bash
M=$(ZOE_MEASURE_ONLY=1 bash tools/audit-tools/run-all.sh | tail -1)   # build tree វាស់ ហើយឈប់
cd "$M" && node tools/audit-tools/policy-test.js
```

⛔ checker ដែលស្រង់ `ZoeW/app.js` ឬអាន markup ដែល build ផលិត ត្រូវរត់លើ root វាស់ មិនមែន source root ទេ៖ React source គ្មាន `ZoeW/app.js` ➜ «រកកូដមិនឃើញ» មិនមែនកំហុស App។ Checker ដែលវាស់ repository/source ដោយផ្ទាល់ ប្រើ root តាម contract របស់វា; កុំបង្កើត artifact ក្លែងដើម្បីឱ្យតេស្តជាប់។

### ៤. រត់លើ tree ផ្សេង (បញ្ជាក់ថាតេស្តមិនទទេ)

រាល់ checker ភាគច្រើនទទួល env override ដើម្បីចង្អុលទៅថតផ្សេង។

⛔ **ពាក្យបញ្ជាពិតរស់នៅ [`../../CLAUDE.md`](../../CLAUDE.md) ➜ Runbook ជំហានទី ២
តែមួយកន្លែង — សូមចម្លងពីទីនោះ។** ⛔ **បើតេស្តថ្មីជោគជ័យលើ tree មុនកែ នោះវា
មិនចាប់អ្វីទេ — សរសេរវាឡើងវិញ។**

### ៥. Firebase RTDB runtime និង standalone rules diagnostics

⛔ **Prepared JAR និង owned lifecycle របស់ ordinary run-all រស់នៅ [`.claude/rules/checkers.md`](../../.claude/rules/checkers.md) តែមួយកន្លែង។** ការណែនាំនេះមិនផ្តល់សិទ្ធិ install/start local runtime ដោយខ្លួនឯងទេ; ការរត់ត្រូវតាម scope ដែលបានអនុញ្ញាត។ STRICT runtime/ownership/cleanup ខ្វះត្រូវ FAIL; source/fake-process checks មិនជំនួស actual JVM CI។ Startup/cleanup ប្រើ outer budget ដើម; helper រក្សា deadline ហើយមិន replay UNKNOWN។ ក្នុង GitHub-hosted CI តែ canonical F03 command ប្រើ heap1024MiB; checker ផ្សេង និង self-hosted/បរិស្ថានដែលមិនផ្ទៀង នៅ heap512MiB។ Heap ដែលជ្រើសត្រូវចងនឹង argv និង owner record; គ្មានការប្ដូរ container/WSL limits ឬចំនួន workers។

សម្រាប់ **standalone** `emu/rules.sh` ឬ direct individual checker ប៉ុណ្ណោះ៖ ត្រូវមាន external emulator ដែលម្ចាស់វាផ្ទៀង ownership/readiness រួច។ ផ្លូវនេះមិនមែន fallback របស់ normal CI ហើយមិនត្រូវរត់ជាមួយ normal run-all លើ port ដូចគ្នា។ បន្ទាប់មក៖

```bash
cp firebase-database.rules.json tools/audit-tools/emu/real.rules.json
bash tools/audit-tools/emu/rules.sh
```

`real.rules.json` ជាឯកសារបង្កើតឡើងវិញរាល់ដង (gitignored) — **ចម្លងពី
`firebase-database.rules.json` ជានិច្ចមុនរត់** ដើម្បីកុំឲ្យតេស្តលើ rules ចាស់។

**អន្ទាក់ ៤ ដែលខាតពេលច្រើន** ៖

1. កុំជំនួស owned scheduler ដោយ global/CLI launcher; direct diagnostic ត្រូវប្រើ runtime ដែលបានផ្គត់ផ្គង់ និងផ្ទៀងរួច។
2. `.settings/rules.json` និង `auth_variable_override` **ទាំងពីរត្រូវការ**
   `-H "Authorization: Bearer owner"` — បើគ្មាន rules មិន load ទេ ហើយ
   **តេស្តទាំងអស់ជោគជ័យក្លែងក្លាយ**។
3. ⛔ កុំប្រើ `pkill -f <លំនាំ>` សម្រាប់ **លំនាំណាក៏ដោយ** ដែលលេចក្នុង
   ពាក្យបញ្ជារបស់អ្នក — វាផ្គូផ្គងនឹង shell របស់ខ្លួនឯង ➜ សម្លាប់ session
   (មើល `.claude/rules/checkers.md`)។ Normal helper បិទតែ captured own child; standalone runtime ជាការទទួលខុសត្រូវរបស់ម្ចាស់ process ដែលផ្ទៀងបាន។
4. request ដែលមាន `Bearer owner` **ដោយគ្មាន** `auth_variable_override`
   ត្រូវចាត់ទុកជា project owner ➜ **រំលង rules ទាំងស្រុង**។ សម្រាប់តេស្ត
   «unauthenticated ត្រូវ DENIED» **កុំផ្ញើ Authorization header សោះ**។

⛔ **តែងតែពិនិត្យថា write ដែលគួរ DENIED ពិតជា DENIED** មុននឹងជឿលទ្ធផល។

### ៦. បញ្ជី checker និង env override

#### Meta — ត្រួតពិនិត្យឧបករណ៍ខ្លួនឯង (**មើលលទ្ធផល checker `(meta)` មុនគេ ៖ `checker-coverage` · `hang-guard` · `runall-runner-test` · `exit-code-integrity`**)

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `checker-coverage.js` | checker ត្រូវ **អាចធ្លាក់បាន** — ថតទទេ ➜ គ្មានមួយណាបៃតង; រាល់ checker ត្រូវភ្ជាប់ការរត់ធម្មតា និង baseline; CLI ដែលត្រូវការ dump ត្រូវមាន fixture checker; CI និង runner ត្រូវស៊ីគ្នា; `pageerror` ត្រូវឃើញការបដិសេធ promise ដែរ · វាស់ checker `emu/*` ដែល run-all រត់ដូចគ្នា (បញ្ជីដេរីវេពី run-all ៖ ឯកសារ `emu/` ដែលមិនរត់ និងមិនមែន helper/កូនដែលមានហេតុផល ➜ ធ្លាក់ · probe ថតទទេម្តងមួយ ៖ បញ្ចប់ដោយ SKIP ➜ បន្ទាត់ SKIP ដែលមានឈ្មោះ · STRICT ➜ FAIL) | — |
| `repository-file-coverage.js` | ឯកសារគម្រោងទាំងអស់ត្រូវមានធាតុក្នុងបញ្ជីការគ្របដណ្ដប់; ឯកសារថ្មី ការយាមដែលបាត់ និងតំណឯកសារសកម្មដែលបាក់ ត្រូវធ្លាក់; ប្រភេទ manual/integrity មិនមែន behavioral coverage · ឯកសារ `vendor/` ចាក់សោ SHA-256 | `REPOCOVER_APP_DIR` |
| `repository-contract-test.js` | ផ្ទៀងផ្ទាត់ Apps Script manifest, CSV template, backup config example និង package lock ធៀបនឹងកិច្ចសន្យាកូដដែលប្រើវា · រត់ `android-launch-check.sh` លើ SDK ក្លែងដែល `adb` ជាប់ | `REPOCONTRACT_APP_DIR` |
| `android-launch-check.sh` | Workflow `android-build-check.yml` ដំឡើង APK ដែល Gradle build ពិត លើ emulator ហើយបើក App ៖ `MainActivity` នៅមុខ · គ្មាន crash · plugin Capacitor ផ្ទុកគ្រប់ · អត្ថបទ App មិនស្ថិតក្រោមរបាស្ថានភាព ឬរបា Back; រូបអេក្រង់ និង logcat ជា artifact។ `adb` មិនឆ្លើយ ➜ ឈប់ភ្លាម ហើយប្រាប់ពាក្យបញ្ជាដែលជាប់។ key បណ្ដោះអាសន្ន ➜ មិនជំនួសការសាកលើទូរស័ព្ទពិត | — |
| `android-signing-preflight.cjs` · `android-signing-environments.json` | Workflow ផ្ទៀង signing environment តាម GitHub metadata មុនអាន keystore៖ main មាន branch policy តែ main; preview ត្រូវ exact branch និងម្ចាស់អនុម័ត។ កិច្ចសន្យា និងកំហុស API ត្រូវវាស់ដោយ Vitest; មិនបញ្ជាក់ថា environments/secrets ត្រូវបានរៀបចំលើ GitHub ពិតទេ | `GITHUB_REPOSITORY` · `GITHUB_REF` · `GITHUB_EVENT_NAME` · `GH_TOKEN` |
| `money-reality-test.js` | រត់ CLI របាយការណ៍ និង redaction លើ fixture ពិត; លទ្ធផលមុន/ក្រោយត្រូវស៊ីគ្នា; ទិន្នន័យរសើបត្រូវលាក់; launcher មិនប្រកាសជោគជ័យពេល redaction ធ្លាក់។ ⛔ **ការឃ្លាតរវាងកញ្ចក់ `zoew_daily_collected_cod_dod` និងប្រវត្តិ ត្រូវចេញ exit 1 ពិត** (៥ អ័ក្ស បូកជាន់អប្បបរមា «វិសាលភាពទទេ») ហើយ ៤ សេណារីយ៉ូទិសផ្ទុយត្រូវ **នៅ exit 0** ៖ កញ្ចក់ស៊ីគ្នា (រួម barcode បិទក្នុងធុងសំរាម) · កូនសោគ្មានម្ចាស់ · ថ្ងៃខុស · barcode ដែលបិទមុនកញ្ចក់ចាប់ផ្តើម | `MONEYREALTEST_APP_DIR` |
| `hang-guard.js` | checker ត្រូវអាចធ្លាក់បាន **ក្នុងពេលកំណត់** — ការព្យួរ ≠ ការធ្លាក់ · ស្កេន checker ថតកំពូល និង `emu/*` (រាល់ `emu/*` ដែល run-all រត់ ត្រូវមានប្រភព) · រត់ `exit-code-integrity.js` លើ fixture ៤០ checker ៖ កូនដែលព្យួរពេលពុល ➜ FAIL ដែលមានឈ្មោះ · ការពុលរត់ស្របគ្នា · ថវិកាពុលតាម deadline របស់ job (កូនព្យួរមានឈ្មោះមុនពិដាន job · កូនយឺតដែលចប់មុន deadline ទទួលសាលក្រមពិត) | `HANGGUARD_APP_DIR` |
| `import-paired-ci-runner-test.js` | តេស្តសំយោគលើ runner នាំចូល៖ ការជ្រើសប្រភព និង profile · owner និង cleanup · លទ្ធផលមិនច្បាស់ · ការច្រោះ output និងភស្តុតាង។ ប្រើ fake adapters មិនបើក backend ពិត | `IMPORTPAIRED_RUNNER_TEST_APP_DIR` · `ZOE_REPO_ROOT` |
| `runall-runner-test.js` | ម៉ាស៊ីនរត់ `run-all.sh` ខ្លួនវា (ប្លុក `#@runner-begin`…`#@runner-end` ពិត លើ checker ក្លែង) ៖ ស្របគ្នាពិត (វាស់ពីចន្លោះ start/end) · output តាមលំដាប់បញ្ជី ≡ ជាជួរ · emu ម្តងមួយ · meta ម្នាក់ឯង · browser មានពិដាន · ព្យួរ ➜ FAIL · state/`RUNALL_RESUME` (tree ផ្សេង ➜ បដិសេធ)/`RUNALL_ONLY` (ឈ្មោះមិនស្គាល់ ➜ បដិសេធ) · TERM មិនបន្សល់ process កំព្រា · lane នៃបញ្ជីពិតត្រូវនឹងភស្តុតាងក្នុងប្រភព (ទាំង ២ ទិស) · `RUNALL_SHARD` (ផ្នែកមិនជាន់ · មិនខ្វះ លើ fixture និងបញ្ជីពិត · matrix `audit.yml` ↔ n · ទង់ STRICT ↔ Runbook · តម្លៃខុស ➜ បដិសេធ) | `RUNALLRUNNER_APP_DIR` |
| `exit-code-integrity.js` | ការធ្លាក់ត្រូវឡើងដល់ **exit code** — «FAIL» ដែលចេញ exit 0 = បៃតងក្លែងក្លាយ · ពុល checker កូន **ស្របគ្នា** (`emu/*` ម្តងមួយ) ក្រោមកិច្ចសន្យា exit ដូច run-all (`runall-exit-guard.cjs`) · ច្បាប់ AST ៖ គ្មានការបន្ថយ exit code ក្នុង listener `exit`/`beforeExit` · នៅ top-level ក្រោយការងារ async ចាប់ផ្តើម · ឬ `process.exitCode = 0` top-level មុនការងារ async ដោយមិនចេញភ្លាម · កូនទទួលពេលដែលនៅសល់រហូតដល់ deadline របស់ job (`RUNALL_JOB_TIMEOUT` + `RUNALL_JOB_STARTED_MS` ពី run-all · រត់ផ្ទាល់ ➜ លំនាំដើម `CHECKER_TIMEOUT` ក្នុង run-all.sh · ដក ២០ វិ. សម្រាប់ settle) · កូនដែលផុត deadline ឬស្លាប់ដោយ signal ខណៈពុល = FAIL (វាស់មិនបាន · មានចុង output) · `--part=k/5` ➜ run-all រត់ផ្នែកទាំង ៥ ដោយ checker ពុលមិនខ្វះឬស្ទួន · ផ្នែកចុងក្រោយ (k = n) ពុលតែ checker `ISOLATED_LANE` (`supabase-datastore-test`) គ្មានកូនផ្សេងចែក deadline · កូនផ្សេងចែកវេនគ្នាលើផ្នែក 1..n−1 · worker ទំនេរទទួល job បន្ទាប់ដោយគោរពពិដាន និង `emu/*` ម្តងមួយ (គ្មាន `--part` ➜ ទាំងអស់) · បោះពុម្ពពេលសរុប និងកូនយឺតជាងគេ ៥ | `EXITCODE_APP_DIR` · `EXITCODE_CONCURRENCY` (លំនាំដើម = CPU ដែលប្រើបានតាម affinity/quota ត្រឹម ៨ · override ≤ ១៦ · កូនភាគច្រើនរង់ចាំ timer) · `EXITCODE_TIMEOUT_MS` (ពិដានកូនមួយច្បាស់លាស់ · គ្មាន ➜ deadline របស់ job) |
| `shared-fns.js` | helper ដែលចែករំលែក ZoeW ↔ ZoeKeyGen ត្រូវ byte-identical | `SHAREDFNS_APP_DIR` |
| `version-check.js` | `app.js` ↔ `manifest.json` ↔ `index.html` ក្នុង App នីមួយៗ | `VERSION_APP_DIR` |
| `version-bump-scope.js` | ឡើងកំណែ **តែ App ដែលកែពិត** · `package.json` របស់ ZoeW រាប់តែវាលក្រៅ `version` និង script ក្នុងការបិទនៃច្រកផ្សាយ (`command` Netlify · `npm run … --prefix ZoeW` ក្នុង workflow · lifecycle ដំឡើង · `pre`/`post`) — រកច្រកមិនឃើញ ➜ script ទាំងអស់រាប់ | `VERSIONSCOPE_APP_DIR` · `VERSIONSCOPE_BASE` · `VERSIONSCOPE_GIT_DIR` |
| `semantic-ui-color-test.js` | ពណ៌ប៊ូតុងតាមអត្ថន័យ និងស្ថានភាព បិទ/បើក · ពណ៌ទឹកប្រាក់ យករួច/មិនទាន់យក/សរុប · ស្លាកតារាងតូចមិនមានពាក្យស្ថានភាពស្ទួន | `SEMANTIC_UI_APP_DIR` |
| `user-guide-test.js` | សៀវភៅណែនាំ HTML ពេញលេញ · accessibility · តំណពីលេខកំណែទាំង ២ បើកក្នុងផ្ទាំង App ដដែលសម្រាប់ PWA/WebView · cache Offline · SW មិនបង្វែរ `guide.html` ឬ Netlify `/guide` ទៅ `index.html` · ⛔ **រាល់កុងតាក់របា Slide ត្រូវមានការពន្យល់ក្នុងសៀវភៅ** — បញ្ជីពាក្យ **ដេរីវេពី `index.html` ពិត** មិនមែនបញ្ជីរឹង (បញ្ជីរឹង = កាលបរិច្ឆេទផុតកំណត់) | `USER_GUIDE_APP_DIR` |
| `netlify-config-scope-test.js` | ⛔ **គ្មាន root `netlify.toml`** (វាបង្វែរ build របស់ App មួយទៀត) · config ត្រូវស៊ីនឹងអ្វីដែល App ship · រាល់ config ត្រូវមាន checker អាន | `NETLIFYSCOPE_APP_DIR` |
| `function-surface-test.js` | ផ្ទៃ function ទាំងមូល · ទប់ declaration ឈ្មោះស្ទួន · រាល់ `data-act` មាន function ពិត | `FNSURFACE_APP_DIR` |
| `code-duplication-test.js` | តក្កវិជ្ជាដដែលរស់ **២ កន្លែង** ក្នុងឯកសារ ship តែមួយ (តួ function · ប្លុក statement) ➜ ជុំក្រោយកែមួយ ភ្លេចមួយ | `DUPCODE_APP_DIR` |

#### Supabase (Project តែមួយ · ហាងច្រើន) — Postgres ពិត · RTDB emulator ជា oracle

គ្មាន `supabase/node_modules` ➜ SKIP/PARTIAL · `SUPABASE_STRICT=1` ➜ FAIL។ env រួម ៖ `SUPABASE_STRICT` · `SUPABASE_DEPS_DIR` (ថត node_modules ផ្សេង) ·
`SUPABASE_PG_BIN` (ថត `bin` របស់ Postgres ផ្សេង · major ត្រូវស្មើ `supabase/config.toml`)។

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `supabase-rls-test.js` | RLS/grant លើ migration ពិត ជា `postgres` (មិនមែន superuser) ៖ role · schema `auth` ដូច Supabase ពិត · ធ្វើត្រាប់ PostgREST · ២ របៀប grant លំនាំដើម · បញ្ជីអ្នកមានសិទ្ធិដេរីវេពី catalog ពិត · mutation លើ migration ➜ ក្រហម (mutation នីមួយៗលើ DB ចម្លងពី database គំរូនៃ migration មុនឯកសារដែលប្តូរ រត់ស្របគ្នា · សាលក្រមបោះពុម្ពតាមលំដាប់ដដែល) | `SUPABASE_APP_DIR` · `SUPABASE_RLS_JOBS` (mutation ស្របគ្នា · លំនាំដើម ≤ ២ តាម CPU · override ≤ ៨) |
| `supabase-datastore-test.js` | ឃ្លាំងទិន្នន័យដូច RTDB (`zoe_write`/`zoe_read`/`zoe_pull`) ៖ ការឆ្លង tenant · រូបរាង RTDB · CAS · `op_id` idempotent · delta/tombstone/paging · broadcast តាម topic · ⛔ **`*_zoe_rules.sql` ស្មើ `rulesSql(compileRules(firebase-database.rules.json))`** (កែ rules ➜ `node supabase/scripts/generate-rules-sql.mjs`) · mutation ➜ ក្រហម (mutation នីមួយៗលើ DB ថ្មីរបស់ខ្លួន រត់ស្របគ្នា · សាលក្រមបោះពុម្ពតាមលំដាប់ដដែល) | `SUPABASE_DS_APP_DIR` · `SUPABASE_DS_JOBS` (mutation ស្របគ្នា · លំនាំដើម ≤ ២ តាម CPU · override ≤ ៨) |
| `supabase-functions-test.js` | Edge Function `register`/`reset-password` (TS ពិត) ៖ លំដាប់ការហៅ · rollback តែលើការបដិសេធច្បាស់ · លទ្ធផលមិនដឹង ➜ មិនលុបគណនី · CORS/ទំហំ/កំហុស · supabase-js ពិតទល់នឹងម៉ាស៊ីនមេក្លែង · tsc strict · mutation ➜ ក្រហម | `SUPABASE_FN_APP_DIR` |
| `keygen-supabase-admin-test.js` | ផ្ទាំងអ្នកលក់ «🏪 ហាង Supabase» ក្នុង ZoeKeyGen ៖ ស្នាមភ្ជាប់ `app.js` ↔ `index.html` ↔ migration (regex សាខា · ប្រវែង · ម៉ោងកូដ · ឈ្មោះគណនី · កូដកំហុស RPC ទាំង ២ ទិស) និង ↔ ZoeW (`supabaseKeyIsSecret`/`supabaseUrlIsAllowed` ពី build វាស់) · function `sb*` ពិតក្នុង `vm` ទល់នឹងម៉ាស៊ីនមេក្លែងលើ Postgres ពិត ៖ Secret key · គណនីមិនមែន Admin · XSS · កូដអញ្ជើញក្នុង DB ប្រើចុះឈ្មោះបាន · Setup Link ដែល `decodeSetupPayload()`/`normalizeSupabaseConfig()` ពិតរបស់ ZoeW ទទួល · សាខាស្ទួន · ពន្យារ · បិទ/បើក · កូដប្តូរពាក្យសម្ងាត់ · JWT ផុត · ចាកចេញពី ZoeKeyGen (`showLoginModalWithPrefill()` ពិត) កណ្តាលការងារ ➜ គ្មាន toast/សំណើ/DOM ក្រោយ · `sbAdminReset()` លុបរាល់តម្លៃរសើប | `KEYGEN_SBADMIN_APP_DIR` |
| `supabase-data-tools-test.js` | **backup ហាង Supabase + CLI ផ្ទេរ** (ឧបករណ៍ពិតជា child process ទល់ម៉ាស៊ីនមេក្លែងលើ Postgres ពិត) ៖ RPC `zoe_admin_tenants`/`zoe_admin_export` (service_role តែប៉ុណ្ណោះ · ទំព័រមានព្រំដែនជួរ/byte · keyset មិនរំលង/មិនស្ទួនពេលហាងកំពុងសរសេរ · tombstone · មិនឆ្លង tenant) · ខ្សែ CI ពេញ `ci-config` ➜ `backup.js` ➜ `crypt.js seal` ➜ ជំហានស្កេន plaintext ពិតរបស់ `backup.yml` ➜ `migrate.js` (`.enc`) ចូលហាងទី ២ ➜ backup ម្តងទៀត ➜ ដូចគ្នាបេះបិទ · CLI ៖ dry-run · Firebase `.json`/`.gz`/`.enc` · op id ពីខ្លឹមសារ (ចម្លើយបាត់ ➜ op id ដដែល · `zoe_ops` មិនស្ទួន) · ព្យួរ/503/401 · ហាងមានទិន្នន័យ ➜ REFUSED · `--replace` គ្មាន `p_replace` · ឧបករណ៍ផ្សេងសរសេរ ➜ exit ≠ 0 · record ដែល App អានមិនបាន ➜ `[ERROR]` · secret មិនលេច · mutation លើ migration និងលើ tool ➜ ក្រហម (`SBDATA_MUTATIONS=0` ➜ រំលង · `SBDATA_JOBS`) | `SBDATA_APP_DIR` · `SBDATA_MUTATIONS` · `SBDATA_JOBS` |
| `supabase-audit-archive-test.js` | Supabase trusted audit archive v2៖ ទំព័រ BigInt cursor/byte មានព្រំដែន · encrypted backup និង CLI export→retarget→restore លើ Postgres ពិត · audit-only owners · replay/response loss មិនស្ទួន · legacy v1 · malformed/unsupported input និង partial publication បដិសេធ · isolated data-loss mutations។ Normal mode ត្រូវការ PG; `--unit` = PARTIAL PASS និងបដិសេធនៅ strict mode | `SBAUDITARCHIVE_APP_DIR` |
| `supabase-docs-cache-test.js` | **cache `zoe_docs` របស់ហាង Supabase លើ IndexedDB ពិត** (Chromium · ប្រភព TS ពិតតាម esbuild) ៖ រក្សាទុក ➜ ផ្ទុកវិញ (ក្រោយ reload ទំព័រ) ស្មើបេះបិទ · scope ផ្សេង ➜ null · កំណត់ត្រាតែមួយ · កំណត់ត្រាខូច/កំណែផ្សេង ➜ null · `forgetSupabaseDocsCache()` (ចាកចេញ) លុប database · storage រាំង ➜ fail-open ភ្លាម · `indexedDB.open()` ព្យួរ ➜ null ក្នុងពិដាន · ថ្នេរ adapter ពិត ↔ cache ពិត (សម័យ ២ ទាញតែពី cursor · ចាកចេញ ➜ ទទេ) | `DOCSCACHE_APP_DIR` · `DOCSCACHE_CHROME` |
| `supabase-app-network-e2e-test.js` | **App ZoeW ពិតលើហាង Supabase ពេលបណ្តាញខូច** (Chromium · build វាស់ · adapter + supabase-js ពិត · fake GoTrue/PostgREST លើ Postgres ពិត · migration/rules ពិត) ៖ ចូលដោយឈ្មោះ ➜ «ភ្ជាប់ Server រួចរាល់» + ទិន្នន័យ · offline ➜ «ក្រៅបណ្ដាញ» ➜ online ➜ ទិន្នន័យដែលប្រែពេលដាច់មកដល់ · server ធ្លាក់/ព្យួរ (វដ្ត ៦០ វិ. · ភ្ញាក់ពី background) ➜ ឈប់រាយបៃតងក្នុងពិដាន ➜ ភ្ជាប់វិញដោយខ្លួនឯង · realtime ងាប់ ➜ ការទាញតាមវដ្តនាំការប្រែមកដល់ · គ្មាន unhandledrejection | `SBNETE2E_APP_DIR` · `SBNETE2E_CHROME` · `SBNETE2E_STRICT` |
| `supabase-money-multishop-test.js` | **គម្រោង Supabase តែមួយ · ហាងច្រើន × ឧបករណ៍ ៣ ក្នុងហាង** (Chromium · App ZoeW ពិត · adapter + supabase-js ពិត · fake GoTrue/PostgREST លើ Postgres ពិត · migration/rules ពិត) ធ្វើប្រតិបត្តិការលុយ **ស្របគ្នា** ឆ្លងហាង (ស្កេន · បិទ · ដក · លុប · ស្តារ · កែតម្លៃ · ការសម្អាតប្រជែង · «ZTO ត្រឡប់» លើ barcode ដដែលពីគ្រប់ឧបករណ៍) ខណៈ offline រួចភ្ជាប់វិញ ឬ reload ➜ ក្រោយស្ងប់ អានដើមឈើ `zoe_docs` របស់ហាងនីមួយៗ ៖ អថេរលុយរួម (`money-multidevice-core.js`) · barcode ហាងមួយមិនលេចចូល server ឬទិដ្ឋភាពឧបករណ៍ហាងផ្សេង · គ្មានឧបករណ៍ `blocked` · ជាន់អប្បបរមា ៖ ស្របគ្នាឆ្លងហាង · «ZTO ត្រឡប់» ប្រជែង · offline+online · offline+reload ត្រូវបាញ់ពិត | `SBMONEY_APP_DIR` · `SBMONEY_CHROME` · `SBMONEY_STRICT` · `SBMONEY_SHOPS` · `SBMONEY_DEVICES` · `SBMONEY_OPS` · `SBMONEY_RUN0` · `SBMONEY_DEBUG` |
| `emu/supabase-rules-parity-test.js` | rules RTDB ដែល Postgres អនុវត្ត ធៀប **RTDB emulator ពិត** (verdict ទល់ verdict) ៖ probe semantics · policy ធុងសំរាមផ្ទៀង verdict ដែលរំពឹង និង barcode/លុយមិនប្រែក្រោយការបដិសេធ (មិនគ្រប់គ្រាន់ឲ្យ backend ទាំងពីរខុសដូចគ្នា) · purge តាម slot ៖ matrix receipt/certificate ចំនួន (ទទួល · បដិសេធ · replay · incarnation ថ្មី) លើប្រភព និង `firebase-database.rules.min.json` ➜ verdict និងស្ថានភាពដូចគ្នា · ការសរសេរពិតរបស់ App (`revenue-fuzz-test` + `FUZZ_CAPTURE`) · ការសរសេរបំប្លែងចៃដន្យ ➜ ស្ថានភាពចុងក្រោយដូចគ្នា | `SBPARITY_APP_DIR` · `SBPARITY_STRICT` · `SBPARITY_RUNS` · `SBPARITY_OPS` · `SBPARITY_SEED` · `SBPARITY_PROBE_ONLY` · `SBPARITY_POLICY_ONLY` (debug ទាំងពីរមិនចេញបៃតង) |
| `emu/supabase-adapter-parity-test.js` | adapter `fb` របស់ ZoeW លើ Supabase (ប្រភព TS ពិត) ធៀប **SDK Firebase ពិត** + emulator ៖ val() · លំដាប់កូនសោ · update ជ្រៅ · increment · transaction · listener · ផ្លូវបរាជ័យ HTTP (ចម្លើយបាត់ក្រោយ commit ➜ មិនអនុវត្ត ២ ដង · token ផុត ➜ refresh · ហាងបិទ ➜ ចាកចេញ) | `SBADAPTER_APP_DIR` · `SBADAPTER_STRICT` |
| `emu/import-paired-ci-runner.js` | រៀបចំការសាកល្បង import សំយោគតាម profile ក្នុង owned runtime ហើយផ្ទៀងលទ្ធផល និង cleanup។ ផ្លូវ CI ជ្រើស Firebase មួយ profile ក្នុងមួយការរត់; SQL និង parity ត្រូវរាយ UNRUN នៅលទ្ធផល native តែមួយ | `IMPORTPAIRED_APP_DIR` · `IMPORTPAIRED_OWNER_STATE` · `ZOE_REPO_ROOT` |
| `emu/import-paired-sdk-test.js` | តេស្ត import ទិន្នន័យសំយោគរបៀប Cookie និង Palm៖ កញ្ចប់ថ្មី · sign រួច · ក្រុមចម្រុះ · import ដដែលម្ដងទៀត; ផ្ទៀងប្រវត្តិ · registry · ចំនួន · ទឹកប្រាក់ · pending។ ប្រភពមានផ្លូវ Firebase និង Supabase ប៉ុន្តែលទ្ធផល native មិនបញ្ជាក់ parity | `IMPORTPAIRED_APP_DIR` · `IMPORTPAIRED_STRICT` · `ZOE_REPO_ROOT` |
| `emu/supabase-pg-owned.js` | helper សម្រាប់ Postgres សំយោគរបស់តេស្ត import៖ បើក runtime ដាច់ដោយឡែក · រក្សាទុកថតទិន្នន័យ · រាយ UNKNOWN បើការបញ្ចប់ ឬទំហំនៅមិនច្បាស់។ ជា helper មិនមែនភស្តុតាងថា backend ដំណើរការត្រឹមត្រូវដោយខ្លួនឯង | `SUPABASE_PG_BIN` |
| `emu/registry-purge-atomic-sdk-test.js` | purge ក្រុមធុងសំរាមដែលមានស្រាប់ លើ SDK Firebase/canonical emulator និង SDK Supabase/loopback HTTP/PostgreSQL ជាមួយ fixture ដូចគ្នា៖ full receipts តាម slot · Unicode keys · source/holder changes · lost ACK · storage refusal · post-GC read-only proof · packet ខូចផ្ញើផ្ទាល់ (count mirror · ß/SS · certificate ខ្វះ link/ordinal/ចំនួន · receipt ខ្ចី/ចែក/លើស · ជួរ ២) ត្រូវបដិសេធទាំង native និង Supabase (`zoe_write_v2` + `zoe_purge_execute_v1`) · packet ជួរចាស់ ៖ native បដិសេធ · Supabase ពង្រីកលើ server។ Money sentinels វាស់ថាគ្មាន effects ថ្មី មិនមែន full financial lifecycle។ ត្រូវមាន owned emulator និង Supabase dependencies; normal run-all ផ្គត់ផ្គង់ owned scope ខណៈ direct checker ទាមទារ external runtime ដែលផ្ទៀងរួច និងមិន install/start វា។ Local មិន opt-in រាយ UNRUN/SKIP; STRICT missing runtime ឬ fixtures-only ជា FAIL។ Preparation mode មិនមែន backend parity proof។ | `F03_APP_DIR` · `ZOE_REPO_ROOT` · `F03_RUN_NATIVE_ENGINE` · `F03_NATIVE_EMULATOR_URL` · `F03_TIMING_ORDER` · `CRUD_FLOW_STRICT` · `RUNALL_STRICT` |
| `emu/pickup-reset-applied-sdk-test.js` | Reset តាម Firebase SDK និង canonical rules ក្នុង owned loopback emulator៖ original CAS/receipt, source contexts ឯករាជ្យពីរ, status-only recovery, ordinary pickup preservation, mixed-client refusal និង session/storage fences។ មិនមាន local opt-in រាយ SKIP/UNRUN; STRICT ត្រូវ actual engine ហើយបដិសេធ plan-only។ Normal run-all ផ្គត់ផ្គង់ owned scope; direct checker ទាមទារ external runtime ដែលផ្ទៀងរួច និងមិន install/start វា។ Native proof មិនជំនួស SQL membership/quota/receipt expiry ឬ browser crash proof។ | `PICKUPRESET_APP_DIR` · `ZOE_REPO_ROOT` · `F09_RUN_NATIVE_ENGINE` · `SCANRULES_EMU_PORT` · `CRUD_FLOW_STRICT` · `RUNALL_STRICT` |
| `supabase-pickup-reset-applied-test.cjs` · `tools/audit-tools/zoew/tests/supabase-pickup-reset-applied.pg.test.ts` | driver និង source wrapper សម្រាប់ Reset លើ PostgreSQL ពិត៖ ប្រើ migrations បច្ចុប្បន្នទាំងអស់ · original CAS/typed receipt និង day proof ក្នុង transaction ដូចគ្នា · real-lock races · membership/quota · expiry និង status-only recovery។ Wrapper ទាមទារ no skip/infrastructure failure និងផ្ទៀង source integrity; failed scratch រក្សាទុក ហើយ `F09_PG_EVIDENCE_FILE` ទទួល raw result មុន assertions; មិនជំនួស native engine, browser crash ឬ hosted proof។ | `SUPABASE_RESET_APP_DIR` · `ZOE_REPO_ROOT` · `SUPABASE_RESET_RESULT` · `SUPABASE_RESET_BASELINE` |
| `reviewed-business-audit-schema.cjs` | helper របស់ C04 PostgreSQL និង Reset driver៖ ផ្ទៀងផ្ទាត់ schema/ACL នៃ audit relations ដែលបាន review ជាក់លាក់ មុនបំបែក delta ដែលបានអនុញ្ញាត; រក្សា schema/engine/quota/receipt comparison ដើម និង mutation negatives។ មិនមែនជាការរំលងតារាង ឬ engine ផ្សេងទៀត។ | guard៖ `zoew-suite` · caller source root |
| `supabase-pickup-reset-paired-sdk-test.cjs` · `tools/audit-tools/zoew/tests/supabase-pickup-reset-paired-sdk.pg.test.ts` | Actual production SDK/transport/public Reset តាម owned loopback HTTP ទៅ PostgreSQL migrations បច្ចុប្បន្ន។ ប្រើ shared native business fixtures និងរាយ cold-SDK/receipt-retention differences ដាច់; ត្រូវ actual SQL outcomes, source integrity, no outbound និង cleanup។ `--plan` មិនមែន PASS; មិនជំនួស native engine, browser/device crash ឬ hosted Auth/Realtime proof។ | `SUPABASE_RESET_PAIRED_APP_DIR` · `ZOE_REPO_ROOT` · `SUPABASE_RESET_PAIRED_OUT` · `SUPABASE_RESET_PAIRED_RESULT` · `SUPABASE_RESET_PAIRED_CASE` |
| `supabase-pg.js` | helper ៖ Postgres ពិតតាម major (initdb/postgres ជា user មិនមែន root · port ចៃដន្យលើ 127.0.0.1 · ស្លាប់តាមអ្នកយាម) · template role/schema ពី `supabase-shim/*.sql` · database ថ្មីក្នុងមួយសេណារីយ៉ូ · ធ្វើត្រាប់ PostgREST | — |
| `supabase-fake-server.js` | helper ៖ ម៉ាស៊ីនមេ Supabase ក្លែងលើ Postgres ពិត ៖ GoTrue (JWT HS256 ពិត · refresh · logout) · PostgREST (`rpc/<fn>` តាមឈ្មោះ argument · GET តារាងជាមួយ `select`/`order` · កំហុស + status ដូច PostgREST · `sb_secret_…` ក្នុង `apikey` ➜ service_role · សោខុស ➜ 401) · Edge Function · របៀបបរាជ័យ (`down` · `hang` · `drop-response` · `setRpcHook()` តាមសំណើ មុន/ក្រោយ commit) · `expireTokens()` | — |
| `money-cookie-blob.js` | helper របស់ checker ពហុឧបករណ៍ទាំង ២ ៖ App និង Function ពិត + Cookie ពី Blob និង Palm Login/session ហាងសាកល្បង (Login ១ ➜ ៣ devices); ផ្ទៀង ledger/barcode ក្រោយ Delete/Remove/cleanup/Restore; Palm pickup cleanup និង ZTO signed បដិសេធស្តារ; unsigned Palm/Cookie ផ្ទៀងស្ថានភាពថ្មីមុនស្តារ · duplicate · offline/reconnect · slow write · បិទ page មុន write និងក្រោយ server commit មុន ACK | — |
| `money-multidevice-core.js` | helper ៖ អថេរលុយលើទិន្នន័យ server (ledger ថ្ងៃ = ផលបូក barcode មិនទាន់ដក · ខែ = ផលបូកថ្ងៃ · ស្ថិតិយក · registry · barcode មិនស្ទួន/មិនបាត់) និង `PAGE_OPS` ដែលហៅទ្វារលុយពិតក្នុង App (build វាស់) ➜ ប្រើដោយ `emu/money-multidevice-emu-test` និង `supabase-money-multishop-test` | — |
| `money-operation-trace.js` | helper សង្កេត HTTP/WebSocket របស់ Firebase emulator និងភ្ជាប់ភស្តុតាងមានកំណត់ទៅអ្នកវាស់ពហុឧបករណ៍; ACK នៅព្រំដែន server មិនបញ្ជាក់ការបញ្ចប់ក្នុង App | — |

**ព្រំដែន matrix Supabase**៖ លំនាំដើម `SBMONEY_SHOPS=2` × `SBMONEY_DEVICES=3`។ Matrix Cookie/Palm ពេញរត់លើហាង ០ ហើយផ្ទៀងថាហាងជិតខាងមិនប្រែ; ជុំប្រជែងបន្ទាប់រត់គ្រប់ហាង។ ទិន្នន័យ fixture មានជួរអតិថិជនតិច (៥ ក្នុងមួយហាង និង ១–៣ barcode ក្នុងមួយជួរ), fake server មិនផ្ដល់ realtime production ហើយ interval ចាប់ពី 60 វិនាទីត្រូវផ្អាកក្នុង harness។ ការឡើងចំនួនហាងក្នុង scale run មិនស្មើ benchmark សមត្ថភាពផលិតកម្ម ឬភស្តុតាងថាវដ្តយូរ/realtime ពិតដំណើរការត្រឹមត្រូវទេ។

#### តក្កវិជ្ជាអាជីវកម្ម — លុយ · ធុងសំរាម · ការសម្អាត

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `policy-test.js` | គោលការណ៍ **លុប ទល់នឹង ដក**; `deleteSingleItem` និង `buildClearHistoryTrashItem` **មិនប៉ះលុយ** | `POLICY_APP_DIR` |
| `trash-modal-test.js` | ស្លាកធុងសំរាម ↔ ថេរ · ការ merge · តួលេខសរុប ២ ក្រុម ⛔ **បូក ៖ រត់ `renderTrashSummary()` ពិត ➜ អានលេខចេញពី HTML** (ក្រុម ២ ដេរីវេពី `TRASH_REASON_META` · រក្សាសេន · ការអភិរក្សចំនួន) | `TRASH_APP_DIR` |
| `partial-pickup-cleanup-test.js` | ច្បាប់ ២ ម៉ោង / ថ្ងៃទី ៨ ដើរតាម **barcode** មិនមែនកញ្ចប់ | `PARTIAL_APP_DIR` |
| `returned-trash-retention-test.js` | ថេររក្សាទុក ២ ថ្ងៃ / ៣០ ថ្ងៃ និង `DB_OP_TIMEOUT_MS` មិនត្រូវឃ្លាតពីគ្នា | `RETURNEDTRASH_APP_DIR` |
| `restore-marker-hygiene-test.js` | marker របស់ប្រវត្តិ មិនធ្លាក់ចូលធុងសំរាម · ការសម្អាតមិនដណ្តើមធាតុដែលកំពុងស្តារ | `MARKER_APP_DIR` |
| `pickup-ledger-test.js` | អតិថិជនយក ↔ កញ្ចប់យក រាប់លើ **មូលដ្ឋានតែមួយ** | `PICKUP_APP_DIR` |
| `restore-pickup-guard-cases.cjs` | helper fixture សម្រាប់ `emu/scan-operation-rules-test.js` និង `emu/supabase-rules-parity-test.js` មិនមែន checker ដាច់ដោយឡែក។ Payload `restoreGuard` មានទិសទទួល/បដិសេធ៖ រូបរាងវាល · F/K · raw phone និង phoneKey · Barcode/lifecycle/slot · Reset epoch/revision · stale read និង guard ដែលទុកដដែល · ថ្ងៃដែលមានកញ្ចប់យករួចផ្សេង (key មិនប្តូរឆ្លង · key ផ្សេងថ្មី ឬប្តូរម្ចាស់ត្រូវបដិសេធ · A654)។ Native checker ផ្ញើ payload ទៅ RTDB emulator ពិតលើ canonical rules និង artifact; parity checker ផ្ញើទៅ RTDB និង PostgreSQL ពិត ហើយការបដិសេធត្រូវទុក Server ទាំងមូលដដែល។ លទ្ធផល source/helper តែមួយមិនជំនួសការរត់ backend ទាំងនេះ ឬ hosted/device proof ទេ។ | — |
| `pickup-reset-test.js` | Reset ស្ថិតិយក ៖ node នៅមានជាមួយ `0` · គោរពតម្រង · មិនប៉ះលុយ | `PICKUPRESET_APP_DIR` |
| `pickup-barcode-identity-test.js` | ស្ថិតិយករាប់តាម **សំណុំ barcode** ៖ ឧបករណ៍ ២ ចែក store តែមួយ · rules ពិត · ការចូជួរក្រៅបណ្តាញ | `PICKUPID_APP_DIR` |
| `revenue-fuzz-test.js` | invariant ចំណូល/ស្ថិតិ លើលំដាប់ចៃដន្យ (rules ពិត · ស្កេន និងកែតម្លៃវាយ COD និង DOD ផ្សេងគ្នា ហើយជួរប្រវត្តិត្រូវស្មើតម្លៃដែលវាយ · អថេរ registry និងធុងសំរាម · `ledgerBlip` ៖ ledger ចុះ/មិនដល់ + ឧបករណ៍ផ្សេង + `disconnect`) · `FUZZ_CAPTURE=<file>` ➜ សរសេរការសរសេរទាំងអស់ដែល fake ទទួល (សម្រាប់ `emu/app-writes-rules-test.js`) | `FUZZ_APP_DIR` · `FUZZ_CAPTURE` |
| `ledger-clamp-symmetry-test.js` | «អនុវត្ត ➜ ដកវិញ» ត្រូវជាគូបញ្ច្រាសពិត — ការ clamp ត្រឹម 0 មិនត្រូវបង្កើតចំណូល | `CLAMPSYM_APP_DIR` |
| `emu/ledger-revert-emu-test.js` | ដដែល តែវាស់លើ **RTDB emulator ពិត ជាមួយ rules ពិត** (មិនមែន stub) | `LEDGEREMU_APP_DIR` |
| `ledger-failed-apply-revert-test.js` | ការសរសេរ ledger **ធ្លាក់** រួចការដកវិញ **ជោគជ័យ** ➜ មិនត្រូវដកលេខដែលមិនដែលត្រូវបូក | `LEDGERFAIL_APP_DIR` |
| `tx-outcome-test.js` | transaction ដែល SDK បដិសេធដោយ `disconnect` អាន **ចុះលើ server រួច** ➜ wrapper `runTransaction` សម្រេចលទ្ធផលពិតដោយអាន server (REST) · ការសម្អាតមិនបាត់ធុងសំរាម · ledger មិនដក ២ ដង · `disconnect` គ្មានគ្រោះមិនផ្ញើ Sentry money · registry (`true` ថេរ) ក្រោយ `disconnect` មិនត្រូវជា `claimed` (updater លើ cache ទទេដូច SDK ពិត) · ledger ៖ ឧបករណ៍ផ្សេងសរសេរតម្លៃដូចគ្នា ➜ ការដករបស់យើងមិនបាត់ (token `op`) · ឧបករណ៍ផ្សេងសរសេរចន្លោះ commit និងការអាន ➜ ring `ops` សម្រេច (ដកតែម្តង) · សម្រេចមិនបាន ➜ មិន ok · rules ចាស់បដិសេធ `op` ➜ សរសេរ ១ ដង | `TXOUTCOME_APP_DIR` |
| `monthly-ledger-agreement-test.js` | `monthly[M]` ត្រូវស្មើផលបូក `daily[d ∈ M]` — clamp ក្នុងមួយធុង · ការសរសេរធ្លាក់ខាងម្ខាង · សាលក្រមរបស់ខែដែល node កាត់ចោល · float ឆៅក្នុងការស្តារ ⛔ **បូក ៖ ការស្តារត្រូវបូកត្រឡប់គ្រប់វាល (COD·DOD·count) ចូលទាំងធុងថ្ងៃ និងធុងខែ** | `MONTHLYAGREE_APP_DIR` |
| `revenue-rules-clamp-test.js` | ⛔ តម្លៃដែល **rules ពិតបដិសេធ** ត្រូវ clamp មុនសរសេរ · revert ត្រូវដក **delta ដែល server អនុវត្ត** (ចំណូល **និង** ស្ថិតិយក) | `REVCLAMP_APP_DIR` |
| `duplicate-money-test.js` | barcode ស្ទួន ➜ លុយបូកស្ទួន — ការរក្សាទុកត្រូវការសាលក្រម `'claimed'` ពិតពី server | `DUPMONEY_APP_DIR` |
| `item-money-integrity-test.js` | **លុយសរុបរបស់ *ជួរដេក*** (⚠️ `item` = អតិថិជនម្នាក់ក្នុងថ្ងៃមួយ · `barcode` = កញ្ចប់ ១) ៖ `item.cod/.dod/.price` ត្រូវស្មើផលបូក barcodes — ជាន់ ១ AST (ការសរសេរលុយត្រូវឆ្លងកាត់ helper) · ជាន់ ២ helper លើ input ច្រើន · ជាន់ ៣ invariant លើ item **ក្នុងសតិ និងលើ server** ក្រោយ operation កំណត់ ៧ | `ITEMMONEY_APP_DIR` |
| `stats-collected-truth-test.js` | អានលេខចំណូលពី DOM នៃស្ថិតិប្រចាំថ្ងៃក្នុង browser ពិត៖ យករួច · មិនទាន់យក · ដករួច; ចំណូល = ledger ដកមិនទាន់យក ហើយតម្លៃកញ្ចប់ទាំងអស់មិនត្រូវកាត់ | `STATSTRUTH_APP_DIR` |
| `stats-screen-agreement-test.js` | រត់ `openDailyStatsModal()` និង `buildMonthlyReport()` ពិតក្នុង `vm` ហើយអាន HTML៖ ទឹកប្រាក់ប្រចាំថ្ងៃត្រូវស៊ីនឹងផលបូកក្នុងរបាយការណ៍ខែ រួមករណី `open_d > cod_d` | `STATSAGREE_APP_DIR` |
| `stats-measurable-gate-test.js` | **អេក្រង់ស្ថិតិមិនត្រូវរាយលេខលើអ្វីដែលវាស់មិនបាន** ៖ រូបមន្ត «ចំណូល» គឺ `ledger − កញ្ចប់មិនទាន់យក` ➜ ច្រកទ្វារ `collectedValueIsMeasurable()` ត្រូវគ្រប **ទាំងសងខាង** (`history` · `deleted` **និង `dailyRevenue`**)។ រត់អេក្រង់ពិត ក្នុង `vm` ដោយដាក់ listener ក្នុងរបៀប **ព្យួរ** និង **ងាប់** រួចអានលេខចេញពី HTML ➜ ត្រូវឃើញ `—` មិនមែន `$0.00` | `STATSGATE_APP_DIR` |
| `collected-value-fuzz-test.js` | **លេខលុយលើអេក្រង់ត្រូវត្រឹមត្រូវលើ *លំដាប់ចៃដន្យ*** ៖ សាងស្ថានភាពចៃដន្យ (រួមទាំងការឃ្លាតពិត ៖ «កែទឹកប្រាក់» ដោយដៃ · ថ្ងៃគ្មានជួរ ledger · ledger ខែឃ្លាតពីថ្ងៃ · listener ព្យួរ/ងាប់) រួចរត់អេក្រង់ **ពិត** ក្នុង `vm` ហើយអានលេខចេញពី HTML។ អះអាងអថេរ ៥ ៖ (ក) ថ្ងៃ↔របាយការណ៍ខែ · (ខ) ខែ=ផលបូកថ្ងៃ · (គ) វាស់មិនបាន➜`—` · (ឃ) ចំណូល=Σ barcode `isClosed && !isDeducted` · (ង) ចំណូល+មិនទាន់យក=តម្លៃទាំងអស់។ ⛔ តម្លៃសាកល្បង**មានសេន** (លេខមូលលាក់ mutation នៃការបង្គត់) | `COLLECTFUZZ_APP_DIR` · `CFUZZ_RUNS` · `CFUZZ_RUN0` |
| `empty-state-truth-test.js` | **អេក្រង់មិនត្រូវអះអាង «គ្មានទិន្នន័យ» ខណៈការពិតគឺ «មិនទាន់មកដល់»** ៖ ច្បាប់ «ទិដ្ឋភាពមិនស្រស់ ➜ វាស់មិនបាន» លើ **ករណីបញ្ជីទទេ**។ រត់អេក្រង់ **ពិត** (ស្ថិតិប្រចាំថ្ងៃ · **ចំណូលប្រចាំថ្ងៃ** · របាយការណ៍ខែ · ធុងសំរាម · តារាងប្រវត្តិ) ក្នុង `vm` ដោយដាក់ listener ក្នុងរបៀប **ព្យួរ (pending)** និង **ងាប់ (failed)** រួច **អានអត្ថបទដែលអ្នកប្រើឃើញ** ➜ ត្រូវជា «វាស់មិនបាន» មិនមែន «គ្មានទិន្នន័យ»។ ⛔ ទិសផ្ទុយ ៣ ៖ listener រស់ + ទទេពិត ➜ សារដើមដដែល · តម្រងស្វែងរករកមិនឃើញ ➜ «រកមិនឃើញ» · បញ្ជីមិនទទេ ➜ ជួរដេកធម្មតា។ ⛔ **អេក្រង់ទី ៦ ៖ ប្រអប់ «ZTO មិនទាន់បិទ»** (វាធ្លាប់ត្រូវ **stub ចោល** ➜ គ្មានតេស្តសោះ) បូក **របា** និង **toast 🔄** ៖ ទាំង ៣ អានប្រភព **២** ➜ ច្រកទ្វារ `ZTO_SYNC_VIEW_KEYS` ត្រូវគ្រប **២**។ បូក ៖ ភាពមិនពេញត្រូវចូល **signature** (cache មិនបង្កកអត្ថបទចាស់ ពេល listener ងាប់ *ក្រោយ*) | `EMPTYSTATE_APP_DIR` |
| `daily-collected-test.js` | ចំណូលតាមថ្ងៃយក៖ អត្តសញ្ញាណ barcode · តម្លៃ server ក្រោយ close · ផ្លាស់ថ្ងៃទាំងគូ · បដិសេធ/late write · repair មានពិដាន · auth/database fence · delete/restore/reopen · កែតម្លៃផ្ទៀង server ទោះ listener យឺត និងមិនបង្កើតធាតុថ្មី · cleanup ៧ ថ្ងៃមុន write ចុះ server · អធ្រាត្រ/late ACK · native set-cancel retry មានពិដាន · listener rollback និងស្នាមភ្ជាប់ rules។ មិនអះអាង atomicity រវាង history និង mirror | `COLLECTED_APP_DIR` |
| `collected-mirror-lifecycle-test.js` | កញ្ចក់ `zoew_daily_collected_cod_dod` ត្រូវដើរតាម ledger ៖ «ដក» កញ្ចប់ដែលយករួច ➜ លុបធាតុកញ្ចក់ · «ស្តារ» ➜ សាងវាឡើងវិញ **តែមួយ** លើថ្ងៃនៃ `closedAt` ថ្មី (រួមទាំងការផ្លាស់ចេញពីថ្ងៃចាស់) · ⛔ ទិសផ្ទុយ ៖ «លុប» មិនប៉ះ ledger ➜ ក៏មិនប៉ះកញ្ចក់។ App ពិតក្នុង Chromium + fake RTDB ដែលបដិសេធតាម rules ពិត | `COLLECTEDMIRROR_APP_DIR` |
| `collected-mirror-fuzz-test.js` | **កញ្ចក់ `zoew_daily_collected_cod_dod` ត្រូវត្រឹមត្រូវលើ *លំដាប់ចៃដន្យ*** ៖ បិទ · បើកវិញ · ដក · លុប · ស្តារ · កែទឹកប្រាក់ តាមលំដាប់ចៃដន្យក្នុង App **ពិត** (Chromium + fake RTDB ដែលបដិសេធតាម rules ពិត)។ អយស្ករ**ឯករាជ្យ** ៖ Σ កញ្ចក់ = Σ barcode `isClosed && !isDeducted` គ្រប់កន្លែង (ដេរីវេពី `collected = ledger − open`) ➜ ការធ្លាក់ = អេក្រង់លុយ ២ និយាយផ្ទុយគ្នា។ បូកអះអាង ៖ គ្មានកូនសោឈរលើ ២ ថ្ងៃ · គ្មានធាតុកំព្រា · តម្លៃត្រូវនឹង barcode ពិត · គ្មានការបដិសេធពី rules។ ⛔ ការវាស់ធ្វើ **ក្រោយរាល់ប្រតិបត្តិការ** មិនមែនត្រឹមចុងលំដាប់ — ការអះអាងតែនៅចុងធ្វើឲ្យប្រតិបត្តិការក្រោយៗ **លុបភស្តុតាង** នៃការធ្លាក់មុន (ស្នាមភ្ជាប់ «ដក» និង «ស្តារ» ត្រូវការលំដាប់ **ផ្ទុយគ្នា** ➜ ការចាប់មួយបាត់មួយទៀត) | `MIRRORFUZZ_APP_DIR` · `MFUZZ_RUNS` (៥) · `MFUZZ_RUN0` · `MFUZZ_OPS` (៨) |
| `loop-termination-test.js` | **រង្វិលជុំក្នុងកូដ ship ត្រូវឈប់លើ input អាក្រក់** ៖ ស្រង់តួ function ពិតរួចរត់ក្នុង child process ដាច់ដោយឡែក (ពិដានពេល + ពិដាន heap) ➜ ការមិនចេះឈប់ក្លាយជាការធ្លាក់ដែលមានឈ្មោះ ជំនួស **tab ដែលជាប់ស្ងាត់ៗ**។ គ្រប ៖ `sheetImportColumnLetter` (`Infinity` ➜ `Math.floor(Infinity/26)-1` នៅ `Infinity`) បូកទិសផ្ទុយ (តម្លៃធម្មតានៅត្រឹមត្រូវ) និងអ្នកយាមរចនាសម្ព័ន្ធលើ `while` **គ្រប់កន្លែង** ក្នុង `app.js` **របស់ App ទាំង ២** | `LOOPTERM_APP_DIR` |
| `money-reality-check.js` ⚠️ **មិនរត់ក្នុង `run-all.sh`** (ត្រូវការឯកសារ dump) | 🩺 **ការវាស់លុយលើទិន្នន័យផលិតកម្មពិត — អានសុទ្ធសាធ** ៖ `node tools/audit-tools/money-reality-check.js <dump.json ឬ .json.gz>` (Firebase Console ➜ Realtime Database ➜ ⋮ ➜ Export JSON)។ យកកូដលុយ **ពិត** (`ZoeW/app.js` ឬ លើ repo ZoeW React ៖ `money-core.js`) មករត់លើ dump ➜ ពិនិត្យ ៩ ៖ ledger ខែ = Σ ថ្ងៃ · លុយជួរដេក = Σ barcodes · ស្ថិតិយកជាអត្តសញ្ញាណ · លេខអវិជ្ជមាន/NaN · «ចំណូល (យករួច)» ដែលអេក្រង់នឹងបង្ហាញ · **កញ្ចក់ `zoew_daily_collected_cod_dod` ↔ ប្រវត្តិ** (❌ កូនសោបាត់ · ថ្ងៃទាំងមូលបាត់ · រាប់ស្ទួន · ទឹកប្រាក់ខុស · កូនសោនៅសល់ក្រោយបើកវិញ; ⚠️ ថ្ងៃខុស · កូនសោគ្មានម្ចាស់) · barcode ស្ទួន · កូនសោ registry កំព្រា · **«ស្កេនតាមថ្ងៃ» (`totalCount`) ↔ កញ្ចប់ដែលនៅក្នុងប្រព័ន្ធ** (⚠️ លម្អៀង ➜ ledger រាប់កញ្ចប់ដែលលែងមាន ➜ ចំណូលធំជាងការពិត)។ ⛔ **មិនបោះពុម្ពលេខទូរស័ព្ទ ឬ barcode** · **មិនភ្ជាប់បណ្តាញ** · **មិនសរសេរអ្វី** | `MONEYREAL_APP_DIR` |
| `money-core.js` (ទិន្នន័យ មិនមែន checker) | កូដលុយពិត (function + ថេរ) ដែល `redact-dump.js` ប្រើ encoder និង `money-reality-check.js` អានលើ repo ZoeW React ដែលគ្មាន build (ឧ. `check-money.cmd` លើ Windows)។ ⛔ **កុំកែដោយដៃ** ៖ ផលិតដោយ `npm --prefix ZoeW run money:core` ពី src ពិត ហើយ `money-reality-test` ធ្លាក់ពេលវាចាស់ជាងកូដ | — |
| `app-sandbox.cjs` (ម៉ូឌុលរួម មិនមែន checker) | `completeSandbox(ctx, ROOT)` បំពេញ sandbox `vm` របស់ checker ដោយ declaration ពិតរបស់ App ដែលបញ្ជីឈ្មោះខ្វះ ➜ កូដ App មិនឈប់ពាក់កណ្តាលទីដោយ `ReferenceError` ដែល `catch` លេប។ stub របស់ checker ឈ្នះជានិច្ច | — |
| `missing-name-guard.cjs` (ម៉ូឌុលរួម មិនមែន checker) | `runall-exit-guard.cjs` បើកវាលើ job `node` គ្រប់មួយ ៖ កូដ App ក្នុង sandbox `vm` ហៅឈ្មោះពិតដែល sandbox ខ្វះ (`ReferenceError` ដែល `catch` លេប) ➜ checker FAIL ដោយប្រាប់ឈ្មោះ និង function ដែលហៅ។ ឈ្មោះបរិស្ថាន (`window` …) មិនរាប់ | `runall-runner-test.js` |
| `redact-dump.js` ⚠️ **មិនរត់ក្នុង `run-all.sh`** | 🔒 **សម្អាត dump ➜ ឯកសារដែលផ្ញើបាន** ៖ `node tools/audit-tools/redact-dump.js <dump.json> [out.json]`។ ជំនួសលេខទូរស័ព្ទ · barcode · Locker · id ដោយ hash (salt **ចៃដន្យរាល់ការរត់** ➜ បញ្ច្រាសមិនបាន) · លុបឈ្មោះ/token។ ⛔ រក្សា **រចនាសម្ព័ន្ធ ទឹកប្រាក់ និងត្រាភស្តុតាង** (ពេល · ជំហាន · ប្រភេទកំណត់ចំណាំ) ➜ `money-reality-check` ឲ្យលទ្ធផល **ដូចគ្នាបេះបិទ** (វាស់បាន ៖ ការវាស់លុយ **មុន/ក្រោយសម្អាត ដូចគ្នាបេះបិទ** ➜ កំហុសដែលបញ្ចូល ត្រូវចាប់បានទាំង ២ ខាង)។ ត្រូវមាន `money-core.js` ក្នុងថតដដែល; barcode ប្រើ encoder ពិតដើម្បីភ្ជាប់នឹងកូនសោដែល encode រួច។ Numeric phone/barcode/id និងលេខនៅវាលមិនស្គាល់ត្រូវ hash; រក្សាទឹកប្រាក់ និង phone counters តាម schema។ មានជាន់ស្កេនរកលេខទូរស័ព្ទសល់ ➜ exit 1 | — |
| `registry-orphan-list.js` ⚠️ **មិនរត់ក្នុង `run-all.sh`** | 🔑 **បញ្ជីកូនសោ `zoew_barcode_registry` កំព្រា ➜ ឯកសារ payload** ៖ `node tools/audit-tools/registry-orphan-list.js <dump.json ឬ .json.gz> [out.json]`។ ប្រើ `barcodeRegistryKey()` **ពិតចេញពី `app.js`**; ម្ចាស់រាប់ទាំង **ប្រវត្តិ និងធុងសំរាម**។ បញ្ចេញ `{"KEY":null,…}` សម្រាប់ `curl -X PATCH` (merge ➜ កូនសោដទៃមិនប៉ះ)។ ⛔ **មិនភ្ជាប់បណ្តាញ · មិនលុបអ្វី · មិនបោះពុម្ព barcode លើអេក្រង់**។ ច្រកទ្វារបដិសេធ **៤** ៖ គ្មាន node registry · dump គ្មានប្រវត្តិ+ធុងសំរាម · កំព្រា ១០០% · **dump ដែល `redact-dump.js` សម្អាតរួច** (កូនសោពិតជាអក្សរធំជានិច្ច ➜ បច្ច័យ hash អក្សរតូច = ស្នាមច្បាស់)។ បំបែកជាកញ្ចប់ ៥,០០០ | `REGORPHAN_APP_DIR` |
| `registry-orphan-list-test.js` | **អ្នកយាមរបស់ឧបករណ៍ខាងលើ** ៖ រត់ឧបករណ៍ពិតជា process ដាច់ដោយឡែក លើ dump ក្លែង រួច **អានឯកសារលទ្ធផលពិត**។ ការអះអាងស្នូល ៖ ⛔ **កូនសោដែលមានម្ចាស់ មិនត្រូវចូលបញ្ជីលុបដាច់ខាត** (រួម barcode ក្នុងធុងសំរាម · barcodes ជា object · កូនសោអក្សរតូច)។ ⛔ ទិសផ្ទុយ ៖ barcode ពិតដែល *មើលទៅដូច* hash (អក្សរធំ) មិនត្រូវបដិសេធ | `REGORPHANTEST_APP_DIR` |
| `registry-release-test.js` | កូនសោ `zoew_barcode_registry` កំព្រា ➜ barcode ជាប់អន្ទាក់ · ជួរដោះត្រូវមានច្រកចេញទី ២ | `REGISTRY_APP_DIR` |
| `money-checker-truthfulness-test.js` | ផ្ទៀងច្រកទទួលលទ្ធផលរបស់ money matrix ក្នុង VM៖ blocked និងកំហុសអាន settled មិនអាចជាជោគជ័យ; return/sweep race ត្រូវចាប់ផ្ដើមគ្រប់ឧបករណ៍ ហើយគ្រប់ហាងត្រូវមាន return/offline-online/offline-reload ពិត; ការចាក់ network failure ដែលបរាជ័យមិនអាចលាក់; ទិន្នន័យតេស្តប្រើថ្ងៃខ្មែរ (`shopDayKey()`) មិនមែនប្រតិទិនម៉ាស៊ីន; `revenue-fuzz` ពិនិត្យអថេរលុយគ្រប់ថ្ងៃ និង ledger ខែ = ផលបូកថ្ងៃ ហើយវាយ DOD លើសសូន្យពេលស្កេន និងកែតម្លៃ។ មិនជំនួស matrix browser/database ពិត | `MONEYTRUTH_APP_DIR` |
| `money-guardian-test.js` | ⛔ **«សំណុំបៃតង» មិនមែនភស្តុតាង** — បំបែកតក្កវិជ្ជាលុយ រួចទាមទារថាអ្នកយាមយ៉ាងតិច ១ ក្រហម · អ្នកយាមរត់ស្របគ្នា (ក្នុងពិដានរបស់ `run-all.sh`) · `--part=k/7` បែង mutation ជា ៧ ផ្នែកមិនខ្វះឬស្ទួន ហើយអ្នកយាមលើ tree ស្អាតរត់គ្រប់ផ្នែក | `MONEYGUARD_APP_DIR` · `MONEYGUARD_JOBS` |
| `price-edit-abort-test.js` | ⛔ transaction ដែល **បោះបង់** ➜ ការបញ្ច្រាសលុយត្រូវរត់ដដែល · ការ **ព្យួរ** ≠ ការបរាជ័យ | `PRICEABORT_APP_DIR` |
| `stale-write.js` | គ្មានការសរសេរ item ទាំងមូលពីសតិ · មើលគ្រប់កន្លែងដែលហៅការសរសេរ (`fb` · alias · `owner.sdk`) | `STALEWRITE_APP_DIR` |
| `compensation-order.js` | `.then(A).catch(B)` ដែល B ជាការសង្គ្រោះ | `COMP_APP_DIR` |
| `payload-schema.js` | payload ដែលសរសេរទៅ Firebase ↔ schema ក្នុង rules (**២ ទិស**) · កំណត់ត្រាក្នុងឧបករណ៍ដែលមានឈ្មោះដូចកញ្ចប់ (`LOCAL_RECORDS` ៖ object literal · គ្មាន Firebase · guard រូបរាង · ធាតុងាប់ = FAIL) ↔ schema ផ្ទាល់ · root ដែល rules មិនស្គាល់ ➜ FAIL | `PAYLOAD_APP_DIR` |
| `field-shape-test.js` | រូបរាងវាលឆៅ (លេខជាចំនួន · null · XSS) | `FIELDSHAPE_APP_DIR` |
| `raw-read-shape-test.js` | រូបរាងទិន្នន័យដែលអានចេញ | `RAWREAD_APP_DIR` |
| `concurrent-scan-test.js` | ការស្កេនស្របគ្នា | `CONCSCAN_APP_DIR` |
| `slow-write-test.js` | ការសរសេរដែលចុះយឺតក្រោយ timeout | `SLOWWRITE_APP_DIR` |
| `restore-race-test.js` · `restore-finalization-fence-test.js` | ការស្តារស្របគ្នា និង fence | `RESTORERACE_APP_DIR` · `RESTOREFENCE_APP_DIR` |
| `clear-history-claim-test.js` · `clear-history-finalization-fence-test.js` | «លុបទាំងអស់» claim និង fence | `CLEARCLAIM_APP_DIR` · `CLEARFENCE_APP_DIR` |
| `emu/crud-rules-flow.js` | payload ពិត ធៀបនឹង **rules ពិត** លើ emulator | `CRUDFLOW_APP_DIR` |
| `emu/restore-deadlock-test.js` | witness ដែលបន្សល់ មិនត្រូវចាក់សោ id (deadlock ៣ ខាង) | `DEADLOCK_APP_DIR` |
| `emu/zto-restore-attestation-emu-test.js` | trusted restore policy និង DB grant · source freeze · actor/lifecycle/expiry · ប្រាក់ និង receipt ក្រោម retry | `ZTOATTEST_APP_DIR` |
| `emu/restore-mutation-emu-test.js` | លុប/ដក/កែតម្លៃចន្លោះ Restore · marker fence · cached history និង retry · អាយុ Barcode ស្តារធៀប siblings; sandbox ផ្គត់ផ្គង់ auth/database និង collected ref, អាន collected snapshot ពិត និងស្រង់ថេរពី App; ព្យួរ price write មុន HTTP acceptance រួច cleanup ឆ្លងអធ្រាត្រ និងកែ sibling ដោយ client ផ្សេង ដើម្បីវាស់ ETag conflict/retry; rules និង RTDB ពិត | `RESTOREMUTATION_APP_DIR` |
| `emu/rules.sh` | rules ពិតលើ emulator ពិត | — |
| `idtoken-fixture.js` | helper ៖ វិញ្ញាបនបត្រ និងការចុះហត្ថលេខា **Firebase ID token សាកល្បង** (RS256 ពិត) ➜ checker ដែលរត់ `zto-order-detail-core.cjs` ពិត វាស់ការផ្ទៀងផ្ទាត់ token ដោយមិនចម្លងតក្កវិជ្ជា (សោសាកល្បងប៉ុណ្ណោះ — គ្មានសិទ្ធិលើផលិតកម្ម) | — |
| `browser-clock-fixture.cjs` | helper នាឡិកាសម្រាប់ browser/native fixtures៖ sample កើតតែពេល sync ហើយ getter មិនបន្តអាយុ sample · `shopDayKey()` ឲ្យថ្ងៃខ្មែរសម្រាប់ទិន្នន័យតេស្ត; អ្នកយាម `browser-clock-fixture-contract.test.ts` · `money-checker-truthfulness-test` | — |
| `emu/sdk-clock-fixture.cjs` | helper រៀបចំ clock ពិតក្នុង SDK fixtures ដោយ frozen sample និង reset generation; អ្នកយាម `sdk-audit-clock-fixture.test.ts` | — |
| `emu/sdk-session-fixture.cjs` | helper ផ្ទៀង Config ដែល caller ប្រកាស ហើយទទួលយក SDK actor ដោយ policy ពិតក្នុង source bundle; មិនជំនួស auth guard។ `sdk-audit-clock-fixture.test.ts` បដិសេធ Config បាត់/ប្រែ; checker SDK ពិតរត់លើ RTDB | — |
| `local-auth-runtime.cjs` | helper VM ផ្ទុក logout-intent និង accepted-session modules ពិតពី target ដែលបានជ្រើស; បដិសេធ aggregate/module មិនស៊ីគ្នា។ `static-checker-contracts.test.ts` វាស់ UID/Config, witness និង target mutation | caller `*_APP_DIR` |
| `firebase-business-audit-runtime-test.cjs` | candidate-only: dedicated CI job `firebase-audit-candidate` ដំឡើង package ដាច់ដោយឡែក ហើយផ្ទៀង Gen1 definitions និង negative controls ជាមួយ SDK ពិត។ រត់ផ្ទាល់ដោយ Node 22 ក្រោយ `npm ci --prefix tools/firebase-provision/business-audit-functions --ignore-scripts`; normal `run-all.sh` មិនដំឡើង package នេះ។ មិន deploy ឬអះអាង trigger delivery; Spark target = `BLOCKED_TARGET_PLAN` | `ZOE_AUDIT_RUNTIME_DIR` |
| `emu/firebase-business-audit-rules-test.cjs` | candidate-only bounded proof: actual Admin handler/RTDB/canonical rules ជាមួយ provider context សំយោគ; ត្រូវការ package ខាងលើ និង owned RTDB scope។ ជា proof ដាច់ដោយឡែក មិននៅក្នុង normal `run-all.sh` ហើយមិនមែន Cloud Functions emulator ឬ hosted delivery | owned `F03_NATIVE_EMULATOR_URL` |
| `static-checker-contracts.cjs` | helper សម្រាប់ guard រចនាសម្ព័ន្ធ clock, cleanup, dispatch និង listener; អ្នកយាម `static-checker-contracts.test.ts` | — |
| `payload-local-cache.cjs` | helper ផ្ទៀង module និងប្រភព local cache មុនលើកលែង assignment ពី backend schema; អ្នកយាម `payload-local-cache.test.ts` | — |
| `answer-asks.js` | helper មិនមែន checker ដាច់ដោយឡែក៖ `acceptAsks(page)` ចុចប៊ូតុងយល់ព្រមរបស់ផ្ទាំងសួរ `askModal` ជំនួស `page.on('dialog')`; ប្រើដោយ checker browser ៧។ អ្នកយាម៖ `tools/audit-tools/zoew/tests/ask-dialog-scanner.test.tsx` | — |
| `audit-module-ast.js` | helper មិនមែន checker ដាច់ដោយឡែក៖ parse source modules តាម manifest ដែលផ្ទៀង bytes និងរក្សា lexical scope/offset ដើម; ប្រើដោយ AST checkers។ អ្នកយាម៖ `tools/audit-tools/zoew/tests/audit-module-ast.test.ts` | — |
| `module-runtime-scope-test.js` | checker កិច្ចសន្យា `moduleRuntime`៖ private bindings ដាច់តាម module, explicit exposure ពិត, live state និងការបដិសេធ duplicate/missing bindings។ `run-all.sh` រត់ធម្មតា និង baseline; override ជ្រើស repo ដែលមាន `tools/audit-tools/react-view.js` ពិត។ `tools/audit-tools/zoew/tests/audit-module-runtime-scope.test.ts` ផ្ទៀង tree ទទេ និង helper ខូច; មិនជំនួស browser integration | `MODULE_RUNTIME_SCOPE_APP_DIR` |
| `source-locator.js` | helper ៖ បន្ថែម `📍` ក្រោមសារ FAIL · ប្តូរលេខបន្ទាត់ទិដ្ឋភាព build ទៅ `ZoeW/src/<ឯកសារ>:<បន្ទាត់>` តាម `audit-source-map.json` (ផលិតដោយ `zoew/scripts/audit-source-map.mjs`)។ `at()` · `offsetAt()` · `moduleAt()` សម្រាប់ checker ដែលស្កេនកូដ។ មិនប្តូរសាលក្រម | — |
| `runall-report.cjs` | helper របស់ `run-all.sh` ៖ បញ្ជីកន្លែងកំហុសចុងការរត់ · annotation និង job summary របស់ GitHub; output ឯកជនមិនត្រូវអាន | — |
| `react-view.js` | helper ៖ **ស្រទាប់ React** របស់ ZoeW (`createStore` · ឃ្លាំង · `fieldValue` · ប្រអប់ · `document-io`) ស្រង់ជា **កូដពិត** ពីទិដ្ឋភាព `app.js` ➜ checker ដែលស្រង់ function ចូល `vm` រត់តួអាជីវកម្មដែលហៅ helper ទាំងនោះបាន (DOM ក្លែងរបស់ checker នៅតែជាអ្វីដែលត្រូវវាស់) | — |
| `owned-rtdb-command.js` | helper របស់ normal/BASE runner៖ prepared-JAR checksum · own process/listener/readiness · JVM resident មួយ ដែលពិនិត្យ rules ដោយ worker តែ ១ · child argv/status ដើម · raw output/backpressure · cleanup uncertainty block · ពេលធ្លាក់ ៖ របាយការណ៍រាយបន្ទាត់ WARN និង ERROR របស់ emulator (`engineLog`)។ មិនមែន standalone checker ឬ external-server fallback; អ្នកយាម `runall-runner-test.js` និង `tools/audit-tools/zoew/tests/owned-rtdb-command.test.ts`។ Source/fake controls មិនបញ្ជាក់ actual JVM | `ZOE_RTDB_JAR` · `ZOE_REPO_ROOT` · `RUNALL_STRICT` · `CRUD_FLOW_STRICT` |
| `emu/ns.js` | helper ៖ RTDB namespace **តែមួយក្នុងមួយការរត់** (`emuNamespace()`) ➜ checker `emu/*` ដែលរត់ស្របគ្នា មិនជាន់ទិន្នន័យគ្នា | — |
| `rules-duplicate-keys.js` | rules JSON គ្មានកូនសោស្ទួន · វង់ក្រចកស្មើ · **node ដែលរំពឹង object ទាមទារ object** (`newData.hasChildren(…)` ➜ primitive ត្រូវបដិសេធ · បញ្ជីដេរីវេពី rules ពិតទាំង ២) · `firebase-database.rules.min.json` ដូចប្រភពគ្រប់ token · compile ទៅ SQL ដូចគ្នា · ក្រោម `RULES_PUBLISH_MAX_BYTES` (ទិសផ្ទុយ ៖ artifact ចាស់ · token ប្តូរ · guard ប្តូរ · ធំលើស) | `RULESDUP_APP_DIR` |
| `rules-shape.js` | helper ៖ ដេរីវេ node ដែលរំពឹង object ពី rules ពិត (មាន schema កូន · អាចសរសេរបាន) និងការវាស់ពីរជំហានលើ emulator (control ដក guard របស់ node ➜ primitive ទទួល · rules ពិត ➜ បដិសេធ) សម្រាប់ `rules-duplicate-keys` · `emu/crud-rules-flow` · `emu/license-seat-rules-test` | — |
| `license-app-code-test.js` | rules របស់ License មិនរាយ App ដែលលុបចោលរួច · ZoeW និង ZoeKeyGen ប្រើកូដតែមួយ · ឈ្មោះ slot កៅអី និងពិដាន `maxDevices` ស៊ីគ្នាទាំង ៣ ឯកសារ | `APPCODE_APP_DIR` |
| `connection-state-fuzz-test.js` | ស្ថានភាព listener លើ **លំដាប់ចៃដន្យ** ៖ ទង់សរុប ↔ សំណុំតាមកូនសោ · «គ្មានទិន្នន័យ» ខណៈវាស់មិនបាន · បងប្អូនប្រកាសជំនួស · សារ «ភ្ជាប់មកវិញ» មុនពេល | `CONNFUZZ_APP_DIR` |
| `ledger-count-integrity-test.js` | ការដកលុយស្វ័យប្រវត្តិត្រូវដក **ចំនួនកញ្ចប់** (`totalCount`) ជាមួយលុយ លើ ledger **ពិត** (មិន stub) ៖ ថ្ងៃ · ខែ · សតិ ត្រូវស៊ីគ្នា; «យករួច» មិនប៉ះទាំង ២ | `LEDGERCOUNT_APP_DIR` |
| `cleanup-interrupt-atomicity-test.js` | ការរំខានពាក់កណ្តាល (deploy · PTR · បិទ tab · បណ្តាញដាច់) មិនត្រូវធ្វើឲ្យកញ្ចប់បាត់ពីទាំងប្រវត្តិ ទាំងធុងសំរាម ៖ សម្លាប់ការសរសេរនៅគ្រប់ចំណុច រួចអះអាងការអភិរក្ស barcode បូកទិសផ្ទុយ (សាលក្រម ledger មិនច្បាស់ ➜ មិនប៉ះលុយ · មិនដាស់កញ្ចប់ដែល purge រួច) · ការដកមានសោ (record មាន ring `ops`) ៖ មិនទាន់ចុះ ➜ ការស្តារដកតែម្តង · ចុះហើយ (ចម្លើយបាត់ · token ត្រូវរុញចេញ តែសោនៅ) ➜ មិនដកលើកទី ២ · គ្មានភស្តុតាង ➜ មិនប៉ះលុយ · អ្នកស្តាររត់ចំកណ្តាលការសម្អាតដែល **នៅរស់** (tab ដដែល · tab ទី ២ តាម Web Locks ក្លែង) ➜ លុយដកម្តងគត់ · tab ស្លាប់ ➜ ត្រូវបញ្ចប់ | `CLEANUPATOMIC_APP_DIR` |

#### នាឡិកា និងពេលវេលា

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `clock-hygiene.js` | retention ប្រើ `getServerNow()` មិនមែន `Date.now()` | `CLOCK_APP_DIR` |
| `clock-basis-test.js` | ត្រាដែលវាស់ដោយ `elapsedSince()` ត្រូវបោះដោយ `Date.now()` (មូលដ្ឋានលាយគ្នា ➜ ពិដានល្បឿនរលាយ) — ទាំងត្រាដែលជា **អថេរ** និងត្រាដែលជា **property** (`{P: …}` · `x.P = …`) បូកអាគុយម៉ង់ដែលមិនមែន Identifier; ⛔ ឈ្មោះ property តែមួយមិនត្រូវផ្ទុក **មូលដ្ឋាន ២** | `CLOCKBASIS_APP_DIR` |
| `zto-import/test.js` | តេស្ត Apps Script សម្រាប់ការនាំចូល និង Lookup API; រត់ពី root ដោយ `node tools/audit-tools/zto-import/test.js` | — |
| `checker-location-test.js` | សារកំហុសប្រាប់កន្លែងពិត ៖ ផែនទីគ្រប់បន្ទាត់ត្រូវនឹងប្រភព · checker ក្លែងដែលធ្លាក់ ឬបោះ error ចង្អុលឯកសារ:បន្ទាត់ត្រឹមត្រូវ · output បៃតងមិនប្រែ · checker ស្កេនកូដពិតដែលរត់លើកំហុសចាក់ចូល ប្រាប់បន្ទាត់នោះ · គ្មាន tool ឬ workflow ណាហៅឯកសារដែលមិនមាន · បញ្ជីចុងការរត់ · annotation · job summary | `CHECKERLOC_APP_DIR` |
| `test-placement-test.js` | `test-placement` ផ្ទៀងថាតេស្ត · fixtures · audit helpers របស់គម្រោងស្ថិតក្នុង `tools/audit-tools/` តែមួយ; ករណី poison ដាក់តេស្តក្រៅទីតាំងអនុញ្ញាតត្រូវធ្លាក់ ខណៈ source/build/runtime របស់ App នៅអនុញ្ញាត | — |
| `doc-scope-test.js` | README ទាំងអស់ និង `ZTO-SETUP-KH.md` សរសេរតែ **របៀបប្រើ** ៖ ផ្នែក ៥ តាមលំដាប់ · គ្មានប្រវត្តិកំហុស · គ្មានកំណត់ត្រាតាមកំណែ · គ្មានចំនួន assertion ជា literal។ **ផ្នែក ៥** ៖ ការអះអាងកំណែ **បច្ចុប្បន្ន** (ជួរតារាង root · «កំណែបច្ចុប្បន្ន» របស់ README នីមួយៗ · តារាងក្បាល `CLAUDE.md` រួម `CACHE_VERSION`) ត្រូវដេរីវេពី `APP_VERSION` ពិត — ⛔ ការយោង *ប្រវត្តិ* មិនប៉ះ។ ⛔ **បញ្ជីឯកសារត្រូវប្រៀបនឹងថតពិត** (`listReadmeFiles()`) ➜ README ថ្មីណាដែលមិនចូលបញ្ជី **ធ្វើឲ្យ checker ធ្លាក់** ជំនួសការរអិលកាត់ស្ងាត់ៗ។ **ផ្នែក ៦** ៖ ⛔ **ការរៀបរាប់ផ្ទៃ និងចំនួន ត្រូវដេរីវេពីកូដ ship** ៖ ធាតុរបា Slide និងម៉ឺនុយ (...) ស្រង់ចេញពី `index.html`/`app.js` ពិត · ចំនួនជួរ 🩺 ស្រង់ពី `runHealthCheck()` · ចំនួនអេក្រង់ដែលប្រើ `collectedValueOf()` · ទំហំ `app.js` (±១២%) · ចំនួនតំបន់ 📝 ស្មើចំនួនជួរ 📝 ពិត · ហើយ **ឈ្មោះ helper ដែលឯកសារយោង ត្រូវត្រូវបានប្រកាសនៅណាមួយក្នុង repo** (វាស់ជា *និយមន័យ* មិនមែន *វត្តមានអក្សរ* ➜ string literal របស់ checker មិនអាចធ្វើឲ្យវាងងឹត) · ហើយ **រាល់ `.js` ក្នុង `tools/audit-tools/` ត្រូវមានឈ្មោះក្នុងកាតាឡុកនេះ** (⛔ លើកលែងឯកសារស្រមោល `.tmp-poison-*`) · ហើយចំនួនការវាស់ដែល `tools/money-check-windows/README-KH.md` អះអាង ត្រូវស្មើចំនួនផ្នែករបស់ `money-reality-check.js` ពិត · ⛔ កំណត់ត្រាតាមកំណែចាប់បានទោះមានពាក្យឈរកណ្តាល (`មុនកំណែ ZoeW …`) ហើយបញ្ជីអនុញ្ញាតដេរីវេពីការអះអាង «កំណែបច្ចុប្បន្ន» ដែលផ្ទៀងផ្ទាត់រួច · ⛔ គ្មានអក្សរថៃ (U+0E00–U+0E7F · ស្រដៀងខ្មែរ) ក្នុងឯកសារអត្ថបទណាមួយនៃ repo រួមប្រភព ZoeW React (ដេរីវេពីទីតាំង root វាស់ · probe ទិសផ្ទុយ ៖ អក្សរខ្មែរមិនត្រូវចាប់) · ⛔ អត្ថបទ App ទាំង ២ និងសៀវភៅណែនាំ គ្មានពាក្យខ្មែរសរសេរខុស (បញ្ជីទម្រង់ដែលគ្មានន័យផ្សេង · probe ២ ទិស) | `DOCSCOPE_APP_DIR` |
| `monotonic-gate-test.js` | រយៈពេលកន្លងផុតឆ្លងកាត់ `elapsedSince()` (ថយក្រោយ ➜ fail-open) | `MONOGATE_APP_DIR` |
| `khmer-timezone-test.js` | ប្រតិទិនអាជីវកម្មជា `Asia/Phnom_Penh` គ្រប់ឧបករណ៍ · ប្រភពទាំង ២ App មិនយកថ្ងៃពីនាឡិកាឧបករណ៍ (`getDate()` · `toLocaleDateString()` គ្មាន `timeZone`) | `KHMERTZ_APP_DIR` |
| `cleanup-clock-guard-test.js` | ការសម្អាតដែលបំផ្លាញ ត្រូវការនាឡិកា server **និងការភ្ជាប់រស់** | `CLEANUPCLOCK_APP_DIR` |

#### បណ្តាញ · ការតភ្ជាប់ · Service Worker

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `connection-recovery-test.js` | listener ដែលធ្លាក់ត្រូវត្រឡប់មកវិញ · បងប្អូនមិនប្រកាសជំនួស · `.info/*` ដែរ · **Reconfig កណ្តាលការផ្ទុក SDK ក្នុង App ទាំង ២** · ⛔ **ច្រកទ្វារជំនាន់ (`listenerGeneration`) ត្រូវមានគ្រប់ listener** — វដ្តដេរីវេពី `DB_LISTENER_KEYS` ពិត (callback ចាស់មិនប្រកាសទិដ្ឋភាពស្រស់ · មិនសរសេរជាន់) បូកទិសផ្ទុយ ៖ callback ថ្មី **ត្រូវ** ដក pending | `CONNRECOVERY_APP_DIR` |
| `reconnect-ladder-test.js` | វដ្តភ្ជាប់ឡើងវិញមិនកាត់ handshake | `LADDER_APP_DIR` |
| `network-timeout-test.js` | រាល់ `fetch` ត្រូវ abort ពិត · `window.fetch` · `globalThis.fetch` · `XMLHttpRequest` · `sendBeacon` រាប់ដូច `fetch` | `NETTIMEOUT_APP_DIR` |
| `network-pressure-test.js` | ពិដានចំនួនសំណើស្របគ្នា | `NETPRESSURE_APP_DIR` |
| `license-network-pressure-test.js` | ផ្លូវបណ្តាញទី ៣ (`license-verify.js`) មានពិដានដែរ | `LICPRESSURE_APP_DIR` |
| `stall-guard-test.js` | បណ្តាញ «ភ្ជាប់តែស្លាប់» ព្យួរ — មិនបោះកំហុស | `STALLGUARD_APP_DIR` |
| `db-stall-guard-test.js` | RTDB មិនបដិសេធពេលក្រៅបណ្តាញ ➜ សោ in-flight ជាប់រហូត · ការអាន/សរសេរតាម `owner.sdk` · `sdk` រាប់ដូច `fb` | `DBSTALL_APP_DIR` |
| `write-stall-guard-test.js` | ការសរសេរដែលព្យួរ **ខាងក្រោយ helper** ➜ ការសម្អាតស្វ័យប្រវត្តិងាប់ · គ្មានសារដល់អ្នកប្រើ | `WRITESTALL_APP_DIR` |
| `stall-lock-release-test.js` | សោការងារដែលឈរខាងក្រោយ **ការសរសេរធុងសំរាមដែលព្យួរ** ➜ ច្បាប់ ២ម៉ោង/៧ថ្ងៃ ងាប់លើកញ្ចប់នោះ (លុយមិនត្រូវដក) · របៀបស្កេនដកងាប់ទាំងស្រុង | `STALLLOCK_APP_DIR` |
| `locker-claim-guard-test.js` | ការកំណត់ Locker ជាន់នឹង «លុបទាំងអស់» ដែល claim រួច ➜ ការប្តូរបាត់ស្ងាត់ៗ ខណៈ toast រាយ ✅ | `LOCKERCLAIM_APP_DIR` |
| `stale-clear-claim-test.js` | `clearClaim` ដែល lease ផុត ជាអន្ទាក់ស្ថាពរ ➜ ច្បាប់ ២ម៉ោង/៧ថ្ងៃ ងាប់លើកញ្ចប់នោះ (លុយមិនត្រូវដក) | `STALECLAIM_APP_DIR` |
| `zoew-suite-test.js` | suite ផ្ទាល់ខ្លួនរបស់ ZoeW React (typecheck · lint · vitest រួមសោតំបន់ហាម · slot/purity · doc · android · build · sw · smoke · native · rules) ត្រូវរត់ពិតក្នុង run-all ➜ tests/scripts/android/config មិនខូចស្ងាត់ៗ; គ្មាន node_modules ➜ FAIL មានឈ្មោះ (មិនមែន SKIP) · គ្មានជំហានណាត្រូវការប្រវត្តិ git · `--part=1/9` (ឋិតិវន្ត · Vitest កូដ 1/6), `--part=2/9` (build និងផ្លូវ browser តាមលំដាប់), `--part=3/9`…`--part=7/9` (Vitest កូដ 2/6…6/6), `--part=8/9` (Vitest browser) និង `--part=9/9` (Vitest Postgres) ➜ run-all រត់គ្រប់ផ្នែក ដោយ Vitest មិនខ្វះឬស្ទួន (គ្មាន `--part` ➜ ជំហានទាំងអស់) · ត្រូវប្រើ POSIX ដូច Linux/WSL មិនមែន native Windows/Git Bash · ក្រុម process កូនត្រូវសម្អាតមុនបន្ត; ផ្ទៀងការសម្អាតមិនបាន ➜ FAIL និងឈប់ · តេស្ត Vitest ធ្លាក់ ➜ សារ FAIL មួយក្នុងមួយតេស្ត (ឯកសារ · ឈ្មោះ · diff · បន្ទាត់) | `ZOEWSUITE_APP_DIR` · `ZOEWSUITE_TEST_WORKERS` (`auto` = CPU តាម affinity និង root cgroup quota ដែលអានបាន ត្រឹម 8; override 1–8; តម្លៃខុស ➜ FAIL មុនរត់) |
| `late-commit-test.js` | ⛔ ការព្យួរ ≠ ការមិនកើត — transaction ដែល commit **យឺតក្រោយពិដាន** ត្រូវបញ្ចប់ការងារក្រោយ commit | `LATECOMMIT_APP_DIR` |
| `periodic-network-guard-test.js` | callback Activate ចាស់មិនប្ដូរ UI/listener របស់ auth/database ថ្មី · ការងារតាមវដ្តមិនស៊ីបណ្តាញខុសពេល · ⛔ **ច្រកទ្វារ `sessionExpiryCheck` ដែលជាប់ `'pending'`** ➜ វដ្ត ៦០ វិ. មិនដែលរត់ ➜ ច្បាប់វគ្គ ៤ ម៉ោងងាប់ ៖ រាល់ផ្លូវដែលធ្វើឲ្យ App ប្រើបាន ត្រូវ arm វា (ការចូលប្រព័ន្ធ **និង** ការ Activate) | `PERIODICGUARD_APP_DIR` |
| `adaptive-link-test.js` | ការងារស្រេចចិត្តសម្របតាម 2G/Data Saver (**fail open**) | `ADAPTIVE_APP_DIR` |
| `history-patch-retry-test.js` | ការដាច់បណ្តាញ ≠ ការបរាជ័យ — ការសរសេរត្រូវរត់ឡើងវិញ · ជាមួយ wrapper `disconnect` ពិត (ក្រៅបណ្តាញ · `fetch` ធ្លាក់) ការសម្គាល់ខលនៅតែចូលជួរ · ការព្យួរសុទ្ធនៅតែ revert | `HISTPATCH_APP_DIR` |
| `sw-install-integrity-test.js` | SW មិន activate ដោយសំបកមិនពេញ · HTTP cache ចាស់មិនពុល cache SW · deploy ថ្មីដែល install ធ្លាក់ ➜ SW ចាស់មិនចាក់ឯកសារកំណែថ្មីចូល cache ចាស់ (asset ដែលសំបកយោងមានក្រៅបណ្តាញ) · ធនធាន OPTIONAL ព្យួរ ➜ SW activate ក្នុងពិដាន `OPTIONAL_INSTALL_TIMEOUT_MS` ខណៈ CORE ព្យួរ ➜ មិន activate (App ទាំង ២) | `SWINTEG_APP_DIR` |
| `sw-shell-latency-test.js` | សំបកដែល cache រួច មិនរង់ចាំបណ្តាញ | `SWLATENCY_APP_DIR` |
| `sw-backend-chunk-test.js` | chunk `supabase-backend` ទាញតែលើឧបករណ៍ដែលប្រើ Supabase (ហាង Firebase មិនដែលទាញ) · ហាង Supabase ៖ ប្រើលើកដំបូង ➜ cache · ក្រៅបណ្តាញ · កំណែក្រោយ install វាក្នុងក្រុមតែមួយ (ទំព័របើកជាប់ ២ កំណែក៏ដោយ) · cache មុនមាន `__zoew-backend-used` ➜ install chunk; គ្មាន marker ទោះមាន chunk ➜ មិនទាញ · deploy ថ្មី ៖ server ឆ្លើយ `index.html` ជំនួស chunk ➜ HTML មិនចូល cache ក្រោម key chunk · Chromium ពិត + `sw.js` ពិត | `SWBACKEND_APP_DIR` |
| `sw-cache-key-test.js` | URL រសើប (Setup Link) មិនជាប់ក្នុង Cache Storage · `guide.html` និង Netlify `/guide` មាន route ផ្ទាល់ · direct navigation ទៅ `/app.js` នៅតែត្រឡប់ `index.html` | `SWKEY_APP_DIR` |
| `sw-cache-failure-test.js` | Cache API បរាជ័យ ≠ App ដាច់ | `SWFAIL_APP_DIR` |
| `sw-revalidate-pressure-test.js` | ការធ្វើឲ្យសំបកស្រស់ មិនស៊ីកូតាការតភ្ជាប់ | `SWREVAL_APP_DIR` |
| `sw-abort-propagation-test.js` | SW គោរព caller abort | `SWABORT_APP_DIR` |
| `sw-client-wiring-test.js` | ខ្សែភ្ជាប់ SW ↔ ទំព័រ ក្នុង `registerServiceWorker()` លើ App · SW · Chromium ពិត ៖ សារដែល SW ពិតផ្ញើ (`zoew-open-notify` ➜ ផ្ទាំង 🔔 · `zoew-push` ➜ ទាញដំណឹង · ប្រភេទដេរីវេពី `sw.js`) · `visibilitychange`/`focus`/`online` ➜ `reg.update()` ក្រោយពិដាន ១៥ នាទី · deploy ថ្មី ➜ `controllerchange` ➜ ផ្ទាំង «មានកំណែថ្មី» (ទិសផ្ទុយ ៖ ការដំឡើងដំបូង · សារមិនស្គាល់ · មុនពិដាន) | `SWWIRE_APP_DIR` |
| `offline-shell-test.js` | ស្កេនដើរពេលបណ្តាញដាច់ (គ្មានការពឹងលើ CDN) | `OFFLINE_APP_DIR` |
| `sdk-surface.js` | `fb.X` និង member តាម alias SDK (`const sdk = fb`) ដែល loader មិន export ➜ `undefined` ស្ងាត់ · ឈ្មោះតែក្នុង adapter Supabase ត្រូវមានច្រកទ្វារមុនការហៅ · `owner.sdk` · `const { x } = fb` រាប់ដូច `fb.X` | `SDKSURFACE_APP_DIR` |
| `sdk-offline-boot-test.js` | បើកក្រៅបណ្តាញ ➜ ស្ថានភាព «ក្រៅបណ្ដាញ» មិនមែនប្រអប់ Config | `SDKBOOT_APP_DIR` |

#### Lookup API និង ZTO

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `lookup-prefetch-test.js` | ការទាញតារាងជាមុន ៖ ព្យាយាមវិញលឿន តែមិនបាញ់ចំពេលស្កេន · ការដោះសោ PIN ➜ Lookup បន្តភ្លាម · Keyboard មិនលោតកាត់ការស្វែងរក | `LOOKUPPREFETCH_APP_DIR` |
| `lookup-freshness-test.js` | នាំចូលរួច ➜ ទិន្នន័យត្រូវមកភ្លាម (client **និង** Apps Script) | `LOOKUPFRESH_APP_DIR` |
| `lookup-failure-identity-test.js` | `lookupCode` ត្រូវរស់រានពីការព្យាយាមឡើងវិញ · 401 ត្រូវណែនាំ Windows sync tool ➜ Netlify Blobs មិនមែន paste Cookie ដោយដៃ | `LOOKUPFAILURE_APP_DIR` |
| `lookup-burst-test.js` | ការស្កេនជាបន្តបន្ទាប់ ៖ ការរវល់ជា *ការរង់ចាំ* មិនមែន *ការបញ្ចប់* | `LOOKUPBURST_APP_DIR` |
| `lookup-config-secret-test.js` | Secret របស់ Lookup API ត្រូវអ៊ិនគ្រីប | `LOOKUPSEC_APP_DIR` |
| `google-sheets-cache-test.js` | cache ខាង Apps Script | `SHEETCACHE_APP_DIR` |
| `sheet-import-test.js` | នាំចូល Excel ៖ PIN ជាច្រកទ្វារ · *simple request* · secret អ៊ិនគ្រីប · លេខ ០ នាំមុខ | `SHEETIMPORT_APP_DIR` |
| `zto-proxy-test.js` | ZTO proxy ៖ ការដក auto-login · ថវិកាពេល · «រកមិនឃើញ» ≠ កំហុស · `?diag=1` គ្មាន secret | `ZTOPROXY_APP_DIR` |
| `zto-cookie-store-test.js` | Cookie ក្នុង Netlify Blobs · Blobs មិនមែនចំណុចដាច់តែមួយ · ការបន្តអាយុ (ពិដានទប់ការសរសេរ តែមិនទប់ការចងចាំ) | `ZTOSTORE_APP_DIR` |
| `zto-budget-test.js` | ⛔ ថវិកាពេលត្រូវគ្របដណ្តប់ handler ទាំងមូល (អាន Cookie + upstream + ការបន្តអាយុ) · 401 ដោយ Cookie ចាស់ក្នុង cache ➜ អានឡើងវិញ ១ ដង | `ZTOBUDGET_APP_DIR` |
| `zto-negative-cache-test.js` | ⛔ សាលក្រម «រកមិនឃើញ» ត្រូវចូល cache (TTL ខ្លី) ដោយ **ការបរាជ័យបណ្តោះអាសន្នមិនចូល** · ស្នាមភ្ជាប់ ៖ លេខលំនាំដើមក្នុង `ZTO-SETUP-KH.md` ត្រូវស៊ីនឹងកូដ | `ZTONEG_APP_DIR` |
| `zto-cookie-sync-test.js` | Windows helper ៖ ចាប់ header ពិត · DPAPI · signed URL · របៀប `--auto` · ការព្យាយាមឡើងវិញមានពិដានពេលបណ្តាញដាច់ | `ZTO_SYNC_APP_DIR` |
| `zto-network-boundaries-test.js` | HTTP body ព្យួរ/លើសទំហំ/ដាច់កណ្តាល · រក្សា HTTP rejection · Cookie ថ្មីប្រើ single-flight តែមួយ | `ZTO_BOUNDARIES_APP_DIR` |
| `zto-cookie-session-test.js` | ការបន្ត Cookie ឆ្លង TTL · ទប់ write ចាស់ជាន់ Sync ថ្មី · សាលក្រម auth តាម Cookie | `ZTO_SESSION_APP_DIR` |
| `zto-cookie-capture-test.js` | រង់ចាំ Order Detail response ពិត · Cookie ក្រោយ renewal · បែងចែក fingerprint និងសុពលភាព | `ZTO_CAPTURE_APP_DIR` |
| `zto-signed-status-test.js` | ⛔ សាលក្រម «បិទរួចនៅ ZTO» មាន **៣** (`true`/`false`/`null`) · ការកំណត់ខុសបិទតែមុខងារនេះ **មិនសម្លាប់ Lookup** · cache ដាច់តាមការកំណត់ · តម្លៃមិនលេចក្នុង `?diag=1` | `ZTOSIGNED_APP_DIR` · **ឯកសារត្រូវនឹងកូដ** (មូលហេតុ `signedReason` · ពិដានចំនួន · វាល `?diag=1` ក្នុង `ZTO-SETUP-KH.md`) |
| `zto-list-sync-test.js` | ⛔ ការទាញ **បញ្ជី** ពី ZTO (`?list=1`) ៖ ការកំណត់ខុសបិទតែមុខងារបញ្ជី **មិនសម្លាប់ការស្កេន** · ការបញ្ចាំង PII នៅ server (ឈ្មោះ · អាសយដ្ឋានមិនឆ្លងកាត់; `fcAmount` ➜ **DOD លើផ្លូវបញ្ជីតែម្យ៉ាង**) · កូនសោ cache ផ្សេងពី barcode · ផ្លូវបណ្តាញ ZTO រួម (`ztoFetch(` ម្តងគត់ក្នុង Function · `fetch(` ZTO តែមួយក្នុង `_shared/zto-palm.js`) · **ការអភិរក្សនៃការចាត់ថ្នាក់ ៤ ក្រុម** · barcode ស្ទួនក្នុងទំព័រតែមួយ ➜ ធាតុចុងក្រោយឈ្នះ · ⛔ **ការមើលជាមុនមិនសរសេរអ្វីសោះ** · **ការបញ្ចូលឆ្លងទ្វារដដែលនឹងការស្កេន** · **វដ្តជីវិត ៣ ស្កេន (`03`/`04`/`05`) លើ barcode ដដែល ➜ កញ្ចប់ ១ មិនមែន ៣** · ⛔ **កាលបរិច្ឆេទដេរីវេពី *ថ្ងៃស្កេន ZTO* ទាំងស្រុង** (`scanDate` · `time` · `createdAt` · **ថ្ងៃ/ខែរបស់ ledger**) ហើយ **ជួរដេកដែលចាស់ជាងច្បាប់សម្អាត ➜ ក្រុម «រំលង»** (បើបញ្ចូល ➜ ចូលធុងសំរាមភ្លាម ➜ ដកលុយ) · **រាល់មូលហេតុរំលងមានអត្ថបទដល់អ្នកប្រើ** · ⛔ **លេខសាខាមកពី *សំណើ* មិនមែន env** ៖ វាចូល **កូនសោ cache** (សាខា ២ លើ instance តែមួយ ➜ ជួរដេកមិនលាយ) · មិនលេចក្នុង `?diag=1` · រូបរាងដេរីវេពី Function · គ្មានលេខសាខា ➜ **បោះ មិនប៉ះបណ្តាញ** · `ZTO_LIST_SITE_CODE` ដែលសល់ក្នុង Netlify **មិនដើរ** · ⛔ **ទាញតែ «មកដល់»** (ស្កេនប្រភេទផ្សេងចេញពី `rows` ➜ រាប់ក្នុង `otherScans`) · **បញ្ជី «ចុះហត្ថលេខា» (`withSigned=1` · `signed=1`)** ៖ ស្របគ្នាក្នុងការហៅតែមួយ · ភស្តុតាងវិជ្ជមានតែប៉ុណ្ណោះ · ការធ្លាក់មិនចូល cache · ជួរដេកក្មេងដែល ZTO បិទរួច ➜ **កើតមកជាបិទ ហើយចូលស្ថិតិតាម `applyBarcodeCloseChange()`** · កញ្ចប់បើកក្នុង ZoeW ➜ បិទតាមទ្វារដដែល · ឈ្មោះសាខា `scanSite` | `ZTOLIST_APP_DIR` · **ជាន់ការពារទី ២ តាម `scanTypeDesc`** («មិនអាចផ្ទៀងផ្ទាត់ ≠ ខុស» ៖ វាលអវត្តមាន ឬទទេ **មិនរំលង**) · ច្រកទ្វារ «វាស់បាន» លើក្រុម «ថ្មី»/«មានរួច» · ពិដានទំព័រខាង client មិនលើសខាង server · ការចុចរបស់អ្នកប្រើមិនទប់ដោយ `linkIsFrugal()` · ⛔ **របៀបបរាជ័យ «ព្យួរ» និង «យឺតតែជោគជ័យ» លើផ្លូវបញ្ចូល** ៖ `withTimeout()` ជា `Promise.race` ➜ claim ដែល timeout ត្រូវដោះ **យឺត** បើវាចុះជា `claimed`; ការសរសេរដែល timeout ⛔ **មិនដោះកូនសោ ភ្លាម** (commit យឺត ➜ **COD បូកស្ទួន**); សារត្រូវរាយ «⏳ កំពុងរក្សាទុក» មិនមែន «បរាជ័យ» |
| `zto-sync-banner-test.js` | ⛔ របា «ZTO មិនទាន់បិទ» ៖ «មិនទាន់វាស់» មិនក្លាយជា «មិនទាន់បិទ» · មុខងារដេកលក់ពេលគ្មានការកំណត់ · Barcode បើកវិញ ➜ របាបាត់ · XSS · ការចាកចេញលុបទាំង DOM ទាំង storage | `ZTOBANNER_APP_DIR` · **ការហៅជាប់រហូតពេលដេកលក់** · ការបោះចោលតាមតម្លៃ (`false` រស់ចុងក្រោយ **និងសាលក្រមថ្មីមិនបោះខ្លួនឯង**) · **ការទប់ពេល upstream ធ្លាក់ជាប់ៗ និងការកាត់ឲ្យខ្លីពេលបណ្ដាញត្រឡប់មកវិញ** · ច្រកទ្វារ 2G/ប្រអប់ (ចេតនាអ្នកប្រើឈ្នះ) · ការទប់វែងមិនភ្ញាក់រហូត · ស្នាមភ្ជាប់ឈ្មោះវាល ២ ឯកសារ · ទទឹងលើទូរស័ព្ទ ៣៦០px · អ្នកយាមលុយស្កេនម៉ូឌុលពិត · **fuzz លំដាប់ចៃដន្យ** · **ព្រំដែន TTL និងមូលដ្ឋាននាឡិកានៃផ្លូវធុងសំរាម** (រូបរាងឆៅ · នាឡិកាឃ្លាត ៣ ទិស · ត្រា `at` ឈរលើនាឡិកាឧបករណ៍) · **ការអត់ឃ្លាននៃជួរបោស** (barcode ដែល ZTO បដិសេធជានិច្ច មិនត្រូវជាប់ក្បាលជួរ ➜ កញ្ចប់បើកទទួលវេន ➜ ការបិទស្វ័យប្រវត្តិមិនស្លាប់; ⛔ ទិសផ្ទុយ ៖ មិនបង្កើតការហៅបន្ថែម) · **cursor ត្រូវរស់រានពីការបោះក្នុងរង្វិលជុំ** · **ច្រកទ្វារ `autoLookupInFlight`** (ទប់ទាំងជុំស្វ័យប្រវត្តិ ទាំងការចុច — ពិដានសំណើស្របគ្នា) · **ជាន់ទី ២ នៃកុងតាក់បិទស្វ័យប្រវត្តិ វាស់ដាច់ពីជាន់ទី ១** · **ធាតុដែលមាន `clearClaim` ឬ marker ស្តារ មិនចូលជួរបិទ** · ⛔ **«Fast Mode» ជាច្រកទ្វារនៃកុងតាក់ ZTO ទាំង ២** ៖ វាស់ការលេច/លាក់ដោយ `getComputedStyle()` ក្រោយ `openSideDrawer()` ពិត ហើយ **ការលាក់ត្រូវបិទមុខងារ** ដែរ (លំនាំដើម «បើក» មិនឈ្នះ Fast Mode ដែលដកគ្រីស) |

⛔ ក្រុមតេស្តរបស់ `zto-proxy-test.js` រត់ **តាមលំដាប់** ព្រោះពួកវាចែក
`process.env` និង `global.fetch` — ការរត់ស្របគ្នាបង្កើត **ការធ្លាក់ក្លែងក្លាយ**។

#### សុវត្ថិភាព · License · Storage

ការវាស់ JSON ម៉ោង server ប្រើ source checkout ពេល audit runner កំណត់ `ZOE_REPO_ROOT`; `LICENSETIME_APP_DIR` ជ្រើស tree ផ្សេងសម្រាប់ regression/baseline ដោយច្បាស់។ Browser checker រាយ SKIP ពេល Chromium បើកមិនបាន; `LICENSETIME_BROWSER_STRICT=1` ឬ `RUNALL_STRICT=1` ធ្វើឱ្យការរំលងនេះចេញជាបរាជ័យ។ Origin loopback/opaque ធ្វើត្រាប់ CORS; វាមិនបញ្ជាក់ routing/CSP ដែល deploy រួច ឬ WebView Android/iOS ពិតទេ។

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `csp-enforced-test.js` | បម្រើ App ជាមួយ **header CSP ពិត** ➜ គ្មានការរំលោភ ហើយ UI នៅដើរ | `CSP_APP_DIR` |
| `csp-lazy-resource-test.js` | ធនធានផ្ទុក **យឺត** ក៏ត្រូវឆ្លង CSP ដែរ · `cspAllows()` គោរព path និង wildcard ដូច browser (ប្រភព `https://www.gstatic.com/firebasejs/` អនុញ្ញាតតែថតនោះ) | `CSPLAZY_APP_DIR` |
| `inline-handler-xss-test.js` | ខ្សែអក្សរពី Firebase មិនធ្លាក់ចូល attribute របស់ handler | `INLINEXSS_APP_DIR` |
| `html-sink-escaping.js` | រាល់តម្លៃចូល HTML ត្រូវ `sanitizeInput()` (**ទាំង ២ ទម្រង់**) | `SINK_APP_DIR` |
| `security-guard-test.js` | repo **public** + App ដែល ship ៖ secret ក្នុងឯកសារ repo · env និងឈ្មោះ secret server ក្នុងកូដ client · លេខទូរស័ព្ទ/waybill ពិត (fixture ត្រូវជាលេខសំយោគ) · CSP/header · CORS របស់ Function · GitHub Actions (fork · សិទ្ធិ · pin SHA · `persist-credentials` · comment trigger ៖ ពាក្យបញ្ជានៅដើម · `author_association` · បដិសេធ PR ពី fork មុនជំហាន secret) · Firebase rules សាធារណៈ · Supabase `verify_jwt`/RLS · **bundle ផលិតកម្មពិត** (`vite build` ទៅថតបណ្តោះអាសន្នរាល់ដង ៖ sourcemap · secret · bridge build វាស់) · APK (WebView debug · cleartext · component exported) ➜ បញ្ជីអនុញ្ញាតមានហេតុផល · គ្មានធាតុងាប់ · ទិសផ្ទុយគ្រប់ផ្នែក | `SECURITYGUARD_APP_DIR` |
| `secret-hygiene.js` | credential ក្នុង DOM · ការលាក់ secret មុនផ្ញើទៅ Sentry · ⛔ **បញ្ជីកូនសោសម្ងាត់ត្រូវគ្រប secret ដែល *ប្រព័ន្ធនេះកាន់*** — ឈ្មោះ **ដេរីវេពីកូដពិត** (អាគុយម៉ង់របស់ `encrypt/decryptLookupSecret()` · `PROXY_KEY_HEADER` · `process.env.ZTO_*KEY` · `SESSION_COOKIE_NAME`) មិនមែនបញ្ជីរឹង ➜ secret ថ្មីនៅជុំក្រោយមិនរអិលកាត់។ ⛔ ទិសផ្ទុយ ៖ ឈ្មោះមិនមែន secret ដែលមើលទៅស្រដៀង (`path` · `patch` · `dispatch` · `headerName`) មិនត្រូវលាក់ | `SECRET_APP_DIR` |
| `storage-guard.js` | រាល់ការប៉ះ storage ត្រូវការពារ (getter ខ្លួនវាក៏បោះដែរ) | `STORAGE_APP_DIR` |
| `storage-blocked-boot-test.js` | storage ដែលត្រូវបិទ ➜ App នៅតែបើកបាន | `STORAGEBOOT_APP_DIR` · `STORAGEBOOT_CHROME` |
| `dom-hygiene.js` · `state-hygiene.js` | គ្មានទិន្នន័យអតិថិជនសល់ក្រោយចាកចេញ · id ដែល React គូរ និងអថេរ `const` ដែលជាឃ្លាំងទិន្នន័យក៏រាប់ | `DOMHYG_APP_DIR` · `STATEHYG_APP_DIR` |
| `setup-link-logout-test.js` | Setup Link មិនរស់រានក្រោយចាកចេញ | `SETUP_APP_DIR` |
| `setup-link-roundtrip-test.js` · `setup-link-browser-test.js` | ZoeKeyGen encode ↔ ZoeW decode | `SETUPRT_APP_DIR` · `SETUPLINK_APP_DIR` |
| `pin-prompt-test.js` | សារប្រអប់ PIN ត្រូវតាមប៊ូតុងដែលហៅ · សកម្មភាពក្រោយ PIN មិនអាចហៅដោយផ្ទាល់ពីប៊ូតុង (រំលង PIN) · ប្រអប់កំណត់ PIN បើកតែពេលគ្មាន PIN | `PINPROMPT_APP_DIR` |
| `biometric-unlock-test.js` | ជីវមាត្រជាការ **ដោះសោ PIN** មិនមែនជំនួស PIN | `BIOMETRIC_APP_DIR` |
| `app-lock-test.js` | ចាក់សោ App ៖ មិនប៉ះ session ៤ ម៉ោង · Refresh និងការខលមិនចាក់សោ · កុងតាក់ប្តូរបានទាំង ២ ទិស (បើក និងបិទ) | `APPLOCK_APP_DIR` · `APPLOCK_CHROME` |
| `health-check-test.js` | 🩺 ពិនិត្យសុខភាពប្រព័ន្ធ ៖ **អានសុទ្ធសាធ** · មិនបង្ខំ PIN · «ពិនិត្យមិនបាន» ជា ⚠️ មិនមែន ❌ **និងទិសផ្ទុយ ៖ ✅ ក៏ត្រូវវាស់ដែរ** · secret មិនឡើងដល់ DOM · ផ្លូវ Apps Script មិនផ្ញើ header · `fetchWithTimeout` ពិត មិន stub · ចំនួនជួរដែលគូរពិត | `HEALTH_APP_DIR` |
| `license-grace-test.js` | «ផ្ទៀងផ្ទាត់មិនបាន» ≠ «ហត្ថលេខាខុស» — កុំលុប record · Server ឆ្លើយ 5xx/429 · ការកក់ seat បាត់ដោយបណ្តាញ ➜ `ok: null` (មិនលុប · មិនមែន `seat-taken`) | `LICGRACE_APP_DIR` |
| `license-clock-trust-test.js` | ទង់ «sync រួច» បើកតែដោយតម្លៃពី server ពិត | `LICENSECLOCK_APP_DIR` |
| `scan-month-orchestration-test.js` | Node 24៖ រត់ predicate និង budget helper ពិតជាមួយ save/month queue ពី TypeScript; digest និង prepared read យឺតត្រូវរង់ចាំមុនរំកិលម៉ោង។ predicate ទីបីត្រូវវាស់ដែរ; poison បួនត្រូវធ្លាក់; មិនជំនួស Vitest ឬ emulator | `SCANMONTHORCH_APP_DIR` (source root) |
| `scan-month-fixture-date-test.js` | វាស់ថ្ងៃ fixture នៃ SDK import, ពេលប្ដូរថ្ងៃភ្នំពេញ និងព្រំដែនអាយុទិន្នន័យ | `SCANMONTHDATE_APP_DIR` |
| `license-time-endpoint-test.js` | Server time endpoint, response, offline និង concurrent requests សម្រាប់ App ទាំងពីរ | `LICENSETIME_APP_DIR` |
| `license-time-json-test.js` | ផ្ទៀង JSON, nonce, HTTP និងភាពទុកចិត្តក្នុង App ទាំងពីរ | `LICENSETIME_APP_DIR` |
| `license-time-cors-browser-test.js` | វាស់ការអានម៉ោង cross-origin ក្នុង Chromium ពិត | `LICENSETIME_APP_DIR` |
| `server-time-function-test.mjs` | វាស់ GET, nonce, CORS និង no-store របស់ function | `LICENSETIME_APP_DIR` |
| `license-clock-rollback-test.js` | ម៉ោងមិនអាចថយក្រោយ; Activate ត្រូវការសាលក្រម server | `LICROLLBACK_APP_DIR` |
| `license-record-race-test.js` | សាលក្រម License ចាស់មិនលុប/សរសេរជាន់ activation ថ្មី ឬស្តារ record ដែលបានលុប; ECDSA ពិត និងវគ្គពីរចែក storage | `LICRACE_APP_DIR` |
| `license-seat-test.js` | **Key ១ ➜ ឧបករណ៍តាមពិដាន** ៖ ពិដានលំនាំដើម ១ ➜ ឧបករណ៍ទី ២ បដិសេធ · ពិដាន ២ ➜ ឧបករណ៍ទី ២ ត្រូវបាន តែទី ៣ បដិសេធ · ការប្រណាំងរំកិលទៅ slot ទំនេរ · ឧបករណ៍ដដែល Activate ម្តងទៀតបាន · អានកៅអីមិនបាន ➜ **មិនលុប** record | `LICSEAT_APP_DIR` |
| `emu/license-seat-rules-test.js` | ច្បាប់ដដែល តែវាស់លើ **rules ពិត** របស់ License Project (RTDB emulator) ៖ អ្នកសម្រេចត្រូវឈរនៅ server មិនមែន client · ការដោះឧបករណ៍ជារបស់ admin តែម្នាក់ · **ដំណឹង `license_announcements`** ៖ payload/id ពី `buildNoticePayload()`/`newNoticeId()` ពិត · admin តែម្នាក់សរសេរ/លុប · ZoeW អានតាម `announcementsUrl()` ពិតដោយគ្មាន auth (`limitToLast`) · schema បដិសេធប្រភេទ `update` និងប្រវែងលើស | `LICSEATEMU_APP_DIR` · `LICSEATEMU_PORT` |
| `emu/tx-disconnect-emu-test.js` | ថ្នាក់ `disconnect` វាស់លើ **SDK Firebase ពិត** (កំណែដដែលនឹង CDN) · RTDB emulator ពិត · proxy TCP ៖ ack បាត់ក្រោយ server អនុវត្ត ➜ SDK បដិសេធ `disconnect` ខណៈ server ប្រែរួច · wrapper ពិតរបស់ App សម្រេចត្រូវទាំង ២ ករណី · registry ៖ SDK ពិតរត់ updater លើ cache ទទេ ➜ សញ្ញាម្ចាស់ពិត (`scanRegistryOwned()`) មិនរាប់កូនសោរបស់កញ្ចប់ផ្សេងជារបស់យើង · ledger ៖ ឧបករណ៍ផ្សេងសរសេរតម្លៃដូចគ្នាមុន put របស់យើងត្រូវកាត់ ➜ `runLedgerTransaction()` ពិតមិន `committed` · A699 ៖ ថ្ងៃក្រៅបង្អួច (query `startAt`) ➜ SDK ពិតរត់ updater លើ `null` ➜ wrapper ពិតភ្ជាប់ថ្ងៃនោះមុន ➜ ការដកចុះដល់ server | `TXEMU_APP_DIR` · `TXEMU_PORT` |
| `emu/scan-operation-rules-test.js` | ចាក់ payload scan operation · price admission · registry release · trash generation តាមលំដាប់លើ canonical RTDB rules; control ទទួល/បដិសេធ និងព្រំដែនជំនាន់ | `SCANRULES_APP_DIR` · `SCANRULES_EMU_PORT` |
| `emu/scan-operation-sdk-test.js` | bundle source ពិតជាមួយ Firebase SDK និង RTDB emulator; reboot/unknown ACK, cold-cache, month witness និង `--month-wire=delay` / `--month-wire=reconnect`។ គ្មាន emulator ឬភស្តុតាងមិនពេញត្រូវ FAIL | `SCANSDK_APP_DIR` · `SCANRULES_EMU_PORT` |
| `emu/trash-generation-sdk-test.js` | SDK ពិតលើ rules ពិត៖ journal ចាស់ក្រោយ Restore/purge មិនបង្កើត trash ឡើងវិញ និងមិនដោះ registry របស់ lifecycle ថ្មី | `SCANSDK_APP_DIR` · `SCANRULES_EMU_PORT` |
| `emu/cleanup-consumed-sdk-test.js` | Firebase SDK ពិត៖ COLLECTED ក្រោយ Remove→Restore មាន receipt ត្រឹមត្រូវបញ្ចប់; receipt ខ្វះ/ជំនាន់ខុសរក្សា HOLD និងលុយដដែល |
| `emu/scan-month-coordination-sdk-test.js` | Firebase SDK ពិត និង rules ផ្លូវការ៖ import 4 lanes ជាមួយ production listeners ផ្ទៀង operation receipts, pending និង monthly totals; ប្រើទិន្នន័យសាកល្បងលើ loopback emulator |
| `emu/manual-adjust-sdk-test.js` | Firebase SDK ពិត និង rules ផ្លូវការ (A1017)៖ «កែប្រែស្ថិតិដោយដៃ» ចុះថ្ងៃ និងខែក្នុង update តែមួយ; ចម្លើយបាត់ ➜ SDK ផ្ញើ increment ម្តងទៀត ➜ បង្កាន់ដៃបដិសេធ; បិទទូរស័ព្ទមុន/ក្រោយចុះ ➜ ម្តងគត់ ទោះអ្នកដទៃសរសេរ ១៣ ដង ឬបើកវិញក្រោយ ៣ ថ្ងៃ |
| `emu/empty-delete-sdk-test.js` | Firebase SDK ពិត៖ manual Delete ជួរចាស់គ្មាន barcode ត្រូវមាន source transaction បញ្ជាក់; malformed និង lock នៅ HOLD |
| `supabase-scan-rules-test.js` | payload/control ដូច scan-operation-rules ប៉ុន្តែលើ migration និង Postgres ពិត; លទ្ធផល backend មួយមិនជំនួសមួយទៀត | `SBSCAN_APP_DIR` |
| `emu/app-writes-rules-test.js` | **ការសរសេរពិតរបស់ App ↔ rules ពិត** ៖ រត់ `revenue-fuzz-test.js` (App ពិតក្នុង Chromium · ស្កេន · បិទ/បើក · ដក · លុប · ស្តារ · កែតម្លៃ · សម្អាត ២ម៉ោង/៧ថ្ងៃ · ឧបករណ៍ផ្សេង) ជាមួយ `FUZZ_CAPTURE` ➜ ចាក់ការសរសេរតាមលំដាប់ពិតទៅ RTDB emulator ជាមួយ `firebase-database.rules.json` ពិត ៖ App ➜ user · harness ➜ owner ➜ ការបដិសេធណាមួយ = FAIL · probe ទិសផ្ទុយ (record ប្រវត្តិ `.validate: false` ➜ ត្រូវបដិសេធ) · ជាន់ ≥ ១៥០ ការសរសេរ · គ្រប root ៩ | `APPWRITES_APP_DIR` · `APPWRITES_STRICT` · `APPWRITES_RUNS` · `APPWRITES_OPS` |
| `emu/app-network-e2e-test.js` | **App ពិត** (build វាស់ក្នុង Chromium) · **SDK Firebase ពិត** (កំណែដដែលនឹង CDN · បម្រើក្នុងស្រុក) · RTDB emulator ពិត + rules ពិត · proxy TCP ៖ offline/online ពិត ➜ ស្ថានភាព និងទិន្នន័យ · ការតភ្ជាប់ «ងាប់ស្ងាត់» (socket បើកតែឈប់បញ្ជូន · `navigator.onLine` នៅ `true`) ➜ App ត្រូវឈប់រាយ «ភ្ជាប់ Server រួចរាល់» ហើយភ្ជាប់វិញពេលបណ្តាញមកវិញ តាមទ្វារ ៣ (ការសរសេរព្យួរ · ភ្ញាក់ពី background · វដ្ត ៦០ វិ.) · ទិសផ្ទុយ ៖ យឺតតែរស់ ➜ មិនផ្តាច់ · listener មិនស្ទួនលើ SDK ពិត | `NETE2E_APP_DIR` · `NETE2E_EMU_PORT` · `NETE2E_STRICT` · `NETE2E_CHROME` · `NETE2E_DEBUG` |
| `emu/money-multidevice-emu-test.js` | **ឧបករណ៍ ៣ ពិតក្នុងសាខាមួយ** (`MONEYMD_DEVICES`) (App ពិត ២ context · SDK Firebase ពិត · RTDB emulator ពិត · rules ពិត) ធ្វើប្រតិបត្តិការលុយ **ស្របគ្នា** លើទិន្នន័យតែមួយ (បិទ · ដក · លុប · ស្តារ · កែតម្លៃ · ស្កេន · ការសម្អាត ២h/៧ថ្ងៃប្រជែងគ្នា · «ZTO ត្រឡប់» លើ barcode ដដែលពីគ្រប់ឧបករណ៍) ខណៈបណ្តាញដាច់ (`goOffline`) រួចភ្ជាប់វិញ ឬ **reload** (queue បាត់ ➜ journal សម្រេច) · អថេរអានពី server (REST owner) ក្រោយឧបករណ៍ស្ងប់ ៖ ledger ថ្ងៃ = ផលបូក barcode មិនទាន់ដក · ledger ខែ = ផលបូកថ្ងៃ · ស្ថិតិយក = barcode បិទ · barcode មិនស្ទួន · registry មិនកំព្រា · barcode ដែលដល់ server មិនបាត់ · គ្មានឧបករណ៍ `blocked` · ជាន់អប្បបរមា ៖ ការចាក់ offline+reload · offline+online · ការសម្អាតប្រជែង ត្រូវបាញ់ពិត · CI លំនាំដើមរត់ seed ការពារ 31 (OPS 16 · A625 ករណី ខ) បន្ថែមលើ seed 0–2 (កំណត់ `MONEYMD_RUN0` ឬ `MONEYMD_RUNS` ➜ រត់តែជួរដែលស្នើ) | `MONEYMD_APP_DIR` · `MONEYMD_EMU_PORT` · `MONEYMD_STRICT` · `MONEYMD_CHROME` · `MONEYMD_RUNS` · `MONEYMD_OPS` · `MONEYMD_RUN0` · `MONEYMD_DEVICES` · `MONEYMD_DEBUG` |
| `license-invitation-default-ui-test.js` | ផ្លូវដាក់ Key ដោយដៃនៅមុខ និងការអញ្ជើញជាជម្រើសបន្ថែម; ផ្ទៀងទំហំ ចន្លោះជម្រើសបន្ថែម ពណ៌ contrast និងស្ថានភាពប៊ូតុង Activation តាម CSS ពិត | `LICENSE_INVITATION_UI_APP_DIR` |
| `keygen-pin-flow-test.js` · `keygen-session-security-test.js` | ផ្លូវ PIN និង session របស់ ZoeKeyGen; Load Signing Key កណ្ដាល Generate មិនចាក់សោប៊ូតុងជាប់ | `KEYGEN_APP_DIR` |
| `keygen-biometric-test.js` | ការដោះសោ PIN ដោយក្រយៅដៃ/មុខក្នុង ZoeKeyGen (កូដពិត · WebAuthn PRF ក្លែង · AES-GCM ពិត) ៖ ⛔ តែរបៀប PRF (គ្មាន PRF ➜ បដិសេធ មិនរក្សា PIN ក្បែរសោ) · PIN ស្រាយចេញផ្ទៀងនឹង hash · ការប្តូរ PIN ➜ លុបការចង · ផ្លូវជោគជ័យ `completePinUnlock()` · lockout · PIN modal បិទ/ចាកចេញកណ្តាលការស្កេន ➜ មិនដោះ · ខ្សែភ្ជាប់ HTML/ACTION_ALLOWLIST | `KEYGEN_APP_DIR` |
| `keygen-notice-test.js` | ដំណឹង ZoeKeyGen ➜ ZoeW (ផ្ទាំង 🔔) ៖ ប្រភេទ · ព្រំដែនប្រវែង · ទម្រង់ id ស៊ីគ្នារវាង `app.js` ↔ `index.html` ↔ rules · `sendNotice()`/`deleteNotice()` ពិតក្នុងរបៀបបរាជ័យ (បដិសេធ · ព្យួរហើយ commit យឺត · ការអានធ្លាក់ · logout កណ្តាលទី) ➜ toast ✅ តែក្រោយ commit · បញ្ជី escape HTML | `KEYGEN_APP_DIR` |
| `keylist-consistency-test.js` | meta ចាស់/ថ្មី merge ត្រឹមត្រូវ; ស្លាកឧបករណ៍មានសាលក្រម ៣ (ចងរួច · ទំនេរ · **ពិនិត្យមិនបាន**) ហើយលេខសម្គាល់ឧបករណ៍ពេញមិនឡើងដល់ DOM | `KEYLIST_APP_DIR` |
| `auth-recovery-test.js` | ការស្ដារ session ពេលបណ្ដាញយឺត (ZoeKeyGen) | `AUTH_APP_DIR` |
| `devtools-guard-test.js` | ការរកឃើញ DevTools (ZoeKeyGen) | `DEVGUARD_APP_DIR` |
| `dependency-security-test.js` | dependency ដែល vendor ត្រូវចាក់សោដោយ hash | `DEPSEC_APP_DIR` |
| `firebase-config-paste-test.js` · `firebase-backup-test.js` | ការ paste Config និង CLI បម្រុងទុក; native HTTP body ព្យួរ/បដិសេធត្រូវមានពិដាន និងបិទ socket (target Supabase ៖ `supabase-data-tools-test.js`) | `CFGPASTE_APP_DIR` · `FBACKUP_APP_DIR` |
| `firebase-provision-test.js` | **ឧបករណ៍បង្កើតអតិថិជនថ្មី** (`tools/firebase-provision/`) ៖ កិច្ចសន្យាឆ្លងឯកសារ (អ៊ីមែល ↔ `siteCodeFromEmail()` ពិតរបស់ Function ZTO · Project ID ↔ `PROJECT_ID_RE` · Setup Link ↔ `decodeSetupPayload()` ពិតរបស់ ZoeW (គ្មាន DSN) · `.cmd` ASCII+CRLF · pin កំណែ · លេខក្នុង README) · **CLI ពិត + `firebase-tools` ពិត ទល់ Google ក្លែងលើ HTTPS** (CA ពី openssl ➜ ផ្លូវ token ពិត) ដែលមានស្ថានភាព (API បិទ/បើក · updateMask · sign-up · rules · គណនី) ៖ ការបង្កើត · បន្តក្រោយធ្លាក់ · ID មានគេយក · `--adopt` · sign-up ដែល server មិនអនុវត្ត · rules ឃ្លាត/ដំឡើងឡើងវិញ · យឺតតែជោគជ័យ · 409 លើ Project ខ្លួនឯង · state គ្មាន secret · របៀបស្តាររបស់ `new` និង `verify` (ខ្វះ · scope · សាខា · មិនសរសេរជាន់) · `main()` ពិត/ filesystem មូលដ្ឋានជាមួយ API ក្លែងវាស់ local invocation lock និងការរក្សា lock ក្រោយ `new` timeout (`firebase-provision-state-lock.test.cjs`) · **mutation លើ tool ត្រូវក្រហម** (`FBPROVISION_MUTATIONS=0` ➜ រំលង) · សេណារីយ៉ូ/mutation រត់ស្របគ្នា (`FBPROVISION_JOBS`) តែការអះអាងចេញតាមលំដាប់ថេរ | `FBPROVISION_APP_DIR` · `FBPROVISION_STRICT` · `FBPROVISION_DEPS_DIR` · `FBPROVISION_JOBS` |

#### UI · ទម្រង់បង្ហាញ · កាយវិការ

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `layout-check.js` | CSS បំបែក/លើសទទឹង លើ 320–1440px (**អះអាង ២ ខាង**) | `LAYOUT_APP_DIR` |
| `fluid-type-focus-test.js` | មាត្រដ្ឋានអក្សរ ៣ ជំហាន និងសញ្ញាផ្តោត | `FLUIDTYPE_APP_DIR` |
| `keygen-modal-scroll-test.js` | ZoeKeyGen៖ modal ទាំងអស់ទប់ scroll ផ្ទៃខាងក្រោយ · ប្រអប់ជាន់គ្នា · បិទ/បើកឡើងវិញ · មាតិកាក្នុងប្រអប់នៅតែរមូរបាន · ទូរស័ព្ទ/tablet/desktop | `KEYGEN_MODAL_APP_DIR` · `KEYGEN_MODAL_CHROME` |
| `modal-keyboard-test.js` | ប្រអប់ (modal) ដែលមានប្រអប់វាយ ៖ keyboard បាំង ➜ ប្រអប់នៅទីតាំងដដែល មានតែបាតខ្លីត្រឹម keyboard · ប្រអប់វាយមើលឃើញ · backdrop ពណ៌តែមួយក្រោយ keyboard (គ្រប់ប្រអប់ពី DOM · ទំហំទូរស័ព្ទ ៣ · រំកិល · APK · pixel ពីរូបថត) · ចុចប្រអប់វាយលើ iPhone · ប្រអប់ចូល/Activate/PIN និងផ្ទាំងចាក់សោមិនអាចរំលង · វាស់ទីតាំងសម្រាក (រង់ចាំចលនាកាតចប់) · `--part=1/3` (ទូរស័ព្ទ ៤ ទំហំ) · `--part=2/3` (ទូរស័ព្ទផ្តេក · iPad) · `--part=3/3` (ផ្នែកផ្សេង) ➜ run-all រត់ផ្នែកទាំង ៣ (គ្មាន `--part` ➜ ទាំងអស់) | `MODALKB_APP_DIR` |
| `modal-keyboard-device-test.js` | App ពិតក្នុង Chromium ជាមួយ bridge Capacitor និង visualViewport ក្លែង (មិនជំនួសឧបករណ៍ Android/iOS ពិត)៖ ប្រអប់ + keyboard តាមប្រភេទឧបករណ៍ ៖ Android (APK ទូរស័ព្ទតូច/ធំ · ផ្តេក · tablet បញ្ឈរ/ផ្តេក · PWA Chrome) ➜ ប្រអប់ផ្លាស់ទីតែម្តងពេល keyboard លោត (ទីតាំងពេលលោត = ក្រោយ viewport បង្រួម) · iPhone · iPad ➜ ចុចប្រអប់វាយដែល focus ដោយកូដ (គ្មាន keyboard) មិនឲ្យ iOS រំកិលទំព័រ · «បញ្ចូលច្រើន» ពិត · ទិសផ្ទុយ Android/iPhone (គ្រប់ប្រអប់ពី DOM) · Android keyboard លេខ ៖ keyboard ប្រាប់កម្ពស់ចាស់ ➜ កាតមិនចុះ · ចាំកម្ពស់ពិត ➜ លើកក្រោយទៅទីតាំងពិតតែម្តង · ប្រអប់រអិលតាម keyboard (បើក · បិទ · keyboard ប្តូរកម្ពស់កណ្តាលចលនា ៖ ស៊ុមម្តងៗ ចាប់ពីទីតាំងចាស់ · គ្មានលោត · ឈប់ត្រឹមទីតាំងត្រូវ · visual viewport រំកិល ➜ នៅនឹង · «បន្ថយចលនា» ➜ ភ្លាម) · លំដាប់ព្រឹត្តិការណ៍ iPhone ៖ ចុចប្រអប់វាយ + keyboard ប្រាប់កម្ពស់ច្រើនដង (លោតហួស ➜ ស្ងប់) ➜ រអិលតែម្តង · Done ➜ រអិលចុះតែម្តង · ∨ ទៅ keyboard ប្រភេទផ្សេង ➜ រអិលតែម្តង · ∨/∧ លើ keyboard (ច្បាប់ focus WebKit ក្លែង) ➜ preventScroll គ្រប់ផ្ទាំង (Android មិនប៉ះ) · ចុចកន្លែងវាយ Barcode (បញ្ចូល · ដក · Locker) ➜ keyboard លោត (កម្ពស់ចន្លោះ) ➜ App មិនហៅ `scrollTo` · keyboard បាត់ ➜ ទាញ ០ (Android ដូចមុន) · iPhone របៀបដក ៖ ប្រអប់ដែល keyboard នឹងបាំង ➜ `#appPages` ឡើងត្រឹមត្រូវការ (navbar នៅនឹង · document ០) ➜ ចុចស្វែងរក ➜ ប្រអប់ស្វែងរកក្រោម navbar · ✓ ➜ ចុះវិញ · `--part=1/4` (Android · iPhone ប្រអប់) · `--part=2/4` (keyboard លេខ · ចុចកន្លែងវាយ Barcode · ម៉ាស៊ីនស្កេន · zoom · ទិសផ្ទុយ) · `--part=3/4` (ចលនា) · `--part=4/4` (iPhone ចុច · ∨/∧ · ស្កេនដក) ➜ run-all រត់ផ្នែកទាំង ៤ (គ្មាន `--part` ➜ ផ្នែកទាំងអស់) | `MODALKB_DEVICE_APP_DIR` |
| `gesture-test.js` | PTR · ការលាក់របា Tab · ចង្វាក់ស៊ុម | `GESTURE_APP_DIR` |
| `history-menu-dismiss-test.js` | Chromium ពិត៖ ម៉ឺនុយ (...) បិទពេលអូសផ្ទាំង/រមូរខាងក្រៅ · ចលនាបើក និង Reduce Motion · ចុច/រមូរក្នុងម៉ឺនុយ | `HISTORYMENU_APP_DIR` |
| `panel-motion-test.js` | ចលនាផ្ទាំង ១:១ (កម្ពស់ស្មើ · snap ↔ PTR) · ស៊ុមក្រោមកាតលើ Android ដូច iOS (ប្រៀបរូបថត pixel) | `PANELMOTION_APP_DIR` · `PANELMOTION_SHOT_DIR` (រក្សារូបថត) |
| `panel-snap-ownership-test.js` | កូដពិតក្នុង VM៖ callback ចាស់ក្រោយ watchdog/cleanup មិនដោះ pause ថ្មី · ចលនាស្របគ្នា · deadline · ផ្លូវ finish/reject | `PANELSNAP_APP_DIR` |
| `ios-panel-glide-test.js` | ចលនាលើ iOS មិនឃ្លាតពី Android | `IOSGLIDE_APP_DIR` |
| `phone-search-swipe-test.js` | កាយវិការអូស និង auto pull up | `SWIPE_APP_DIR` |
| `phone-suggest-test.js` | ការណែនាំលេខទូរស័ព្ទ | `PHONE_APP_DIR` |
| `page-nav-test.js` | រចនាសម្ព័ន្ធទំព័រ · របា Slide · Locker | `PAGENAV_APP_DIR` |
| `ui-flow-test.js` | អន្តរកម្មជម្រៅ · ការប្រណាំងឧបករណ៍ច្រើន · ផ្លូវបរាជ័យ · ប្រអប់ជាន់លើបិទ ➜ ផ្លូវលុប/កែ មិនខូច | `UIFLOW_APP_DIR` |
| `toast-truth-test.js` | Toast និយាយការពិត realtime | `TOAST_APP_DIR` |
| `toast-action-truth-test.js` | Toast សកម្មភាពសរសេរ៖ pending/reject/commit ពិត · static semantic marker ទាំង ២ App | `TOAST_ACTION_APP_DIR` |
| `boot-runtime.js` · `boot-animation-test.js` | កំហុស runtime ពេល boot · ចលនា boot · ធនធានឆ្លង origin; សេណារីយ៉ូធម្មតាទប់សំណើក្រៅ origin ដើម្បីមិនពឹង CDN | `BOOT_APP_DIR` · `BOOTANIM_APP_DIR` |
| `animation-cost.js` · `layout-thrash.js` | ចលនាដែលបង្កើត layout/paint រាល់ស៊ុម | `ANIM_APP_DIR` · `THRASH_APP_DIR` |
| `css-classes.js` · `css-media-override.js` | class គ្មានច្បាប់ (ស្កេន markup ដំបូង · `app.js` · **JSX ទាំងអស់** ក្នុង `components.js` — class ដែលមិនគូរពេលដំបូង ក៏ត្រូវមានច្បាប់) · **ទិសបញ្ច្រាស ៖ ច្បាប់ CSS ដែលគ្មាន markup/កូដណាប្រើ** (CSS ស្លាប់ ➜ ធ្លាក់ · ច្បាប់ស្លាប់ក្នុង `app.css` ជាប់សោនៅ `DEAD_ALLOWED` ដោយហេតុផល) · ច្បាប់ `@media` ដែលស្លាប់ · **class variant ដែលឈរមុន base របស់វា** (specificity ស្មើ ➜ លំដាប់ឈ្នះ ➜ ការប្រកាសស្លាប់ស្ងាត់ៗ) | `CSSCLASS_APP_DIR` · `CSSMEDIA_APP_DIR` |
| `css-var-test.js` | `var(--x)` ដែលគ្មានការប្រកាស `--x` ➜ ច្បាប់ CSS ស្លាប់ស្ងាត់ៗ | `CSSVAR_APP_DIR` |
| `listener-leak-test.js` | listener/node កកកុញឆ្លងវដ្តពិត | `LEAK_APP_DIR` · `LEAK_CHROME` |
| `wiring.js` | HTML ↔ JS មិនត្រូវគ្នា (`id` · `data-act` · `data-close`) | `WIRING_APP_DIR` |
| `action-binding-test.js` | ធាតុ `data-act` ដែលទទួល `on*=` ខាង JS ➜ ការចុចរត់ ២ ផ្លូវ | `ACTIONBIND_APP_DIR` |
| `perf-check.js` | ដំណើរការនៅទិន្នន័យធំ | `PERF_APP_DIR` |
| `sentry-load-race-test.js` | Sentry មកយឺត ➜ កំហុសមិនធ្លាក់ចោល · ព្យុះ event ដដែលត្រូវទប់ តែ event លើកញ្ចប់/path ផ្សេងគ្នាត្រូវទៅដល់ (ពិដាន) · គ្មាន Sentry Loader ក្នុងទំព័រ · DSN តែ `APP_DSN` (DSN ក្នុង storage ចាស់មិនប្រើ · CDN បិទ ➜ `console.warn`) · គ្រប់ការហៅ `Sentry.init()` បិទ Session Replay · tracing · logs · PII (ទាំងនោះមិនឆ្លង `beforeSend`) · SDK ផ្ទុកជាមួយ SRI (hash ជារបស់កំណែក្នុង URL · ទិសផ្ទុយ ៖ SDK ដែលកែត្រូវ browser បិទ) | `SENTRYRACE_APP_DIR` |

#### ការស្កេន · Export · ទម្លាប់គម្រោង

| File | ចាក់សោអ្វី | Override |
|---|---|---|
| `scan-engine-test.js` | ល្បឿន · ជួរអាន · ភាពត្រឹមត្រូវនៃ Barcode (ITF ត្រូវបដិសេធ) | `SCAN_APP_DIR` |
| `scan-remove-mode-test.js` | របៀបស្កេនដក៖ preview · transaction/trash/ledger · duplicate/no-op/XSS · responsive ៤ ទំហំ | `SCANREMOVE_APP_DIR` |
| `duplicate-scan-test.js` | ការទប់ស្កាត់ Barcode ស្ទួន ៥ ជាន់ | `DUP_APP_DIR` |
| `barcode-shape-test.js` | រូបរាង Barcode | `BARCODE_APP_DIR` |
| `camera-resume-test.js` | កាមេរ៉ាកកក្រោយប្រអប់ native · dependency អវត្តមាន | `CAMERA_APP_DIR` |
| `export-cells-test.js` | លេខទូរស័ព្ទ/Barcode ជា TEXT ក្នុង XML · CSV មិនក្លាយជារូបមន្ត · ក្រឡាលេខសម្គាល់មានទម្រង់ «Text» ➜ ការកែក្នុង Excel មិនបាត់លេខ 0 | `EXPORT_APP_DIR` |
| `monthly-report-test.js` | របាយការណ៍ខែ ៖ មូលដ្ឋានតែមួយ (ថ្ងៃ) · អានសុទ្ធសាធ · រូបរាងឆៅ · ថ្ងៃជា TEXT ក្នុង Excel ⛔ **បូក ៖ គ្រប់ជួរឈរនាំចេញត្រូវផ្ទុកវាលរបស់របាយការណ៍ដែលចំណងជើងសន្យា** (ដេរីវេពីចំណងជើង) · ក្រឡាថ្ងៃមានទម្រង់ «Text» | `MREPORT_APP_DIR` |
| `listener-pending-key-test.js` | កូនសោដែលសួរ ត្រូវជាកូនសោដែលដាក់ចូល ⛔ និង listener នីមួយៗត្រូវរាយការណ៍ **កូនសោរបស់ខ្លួន** (`noteDbListenerAlive` / `handleDbListenerError` ត្រូវផ្គូផ្គង `listenerRefs`) | `PENDINGKEY_APP_DIR` |
| `comments.js` · `strip-comments.js` · `ts-comments.js` | កូដ App ដែល ship ត្រូវគ្មាន comment — JS/CSS ដែល ship ដោយផ្ទាល់ · ប្រភព ZoeW React (`src/**` · Netlify Function · config ៖ `ts-comments.js` ប្រើ TypeScript AST ហើយផ្ទៀងផ្ទាត់ថា esbuild compile មុន/ក្រោយដូចគ្នា) · Gradle (lexer Groovy/properties · token ក្រៅ comment ដូចគ្នា · ឯកសារដែល Capacitor សាងឡើងវិញលើកលែង) · XML Android (`android/app/src/main` ៖ `AndroidManifest.xml` · `res/**/*.xml` ៖ មានតែ comment template របស់ Capacitor តាម allowlist បេះបិទ ដែលផ្ទៀងជាមួយ template ដែលដំឡើង) · HTML ដែល ship | `COMMENTS_APP_DIR` · `STRIP_APP_DIR` |
| `trimws.js <files>` | លុប trailing whitespace | — |

### ៧. Allowlist — កុំបន្ថែមដោយគ្មានហេតុផល

`dom-hygiene.js` (`ACCEPTED`) · `state-hygiene.js` · `css-classes.js`
(`IGNORE` · `DEAD_ALLOWED`) · `shared-fns.js` (`EXPECTED_DIVERGENT`) · `code-duplication-test.js`
(`ACCEPTED`) មាន allowlist ដែល
**រាល់ធាតុមានហេតុផលសរសេរជាប់**។

⛔ **ធាតុគ្មានហេតុផលនឹងលាក់កំហុសបន្ទាប់។** បើបន្ថែម helper ចែករំលែកថ្មី
ដែលត្រូវតែដូចគ្នា **កុំដាក់វាចូល `EXPECTED_DIVERGENT`** — ចម្លងឲ្យដូចគ្នាវិញ។

### ៨. 🔑 លុបកូនសោ `zoew_barcode_registry` **កំព្រា** (ជំហានពេញលេញ)

> **រោគសញ្ញា** ៖ ស្កេន barcode មួយ ➜ «⚠️ ត្រូវបានបញ្ចូលរួចហើយ» ខណៈកញ្ចប់នោះ
> **គ្មានក្នុងប្រវត្តិ និងគ្មានក្នុងធុងសំរាមសោះ**។ នេះជាបេក្ខភាពត្រូវស៊ើបអង្កេត មិនមែនភស្តុតាងថាអាចលុបកូនសោបានទេ។

⛔ **គ្មានផ្លូវស្វ័យប្រវត្តិទេ ហើយនោះជាចេតនា** ៖ registry ជា **ជាន់ការពារខាង
server តែមួយគត់** ប្រឆាំង barcode ស្ទួន (ជាន់ ១–៣ អានសតិរបស់ទូរស័ព្ទនោះ)។
ការលុបខុសមួយ ➜ barcode នោះស្កេនចូលបានម្តងទៀត ➜ **លុយបូកស្ទួន** ហើយ
**គ្មានផ្លូវសាង registry ឡើងវិញក្នុងកូដទេ**។ ការសម្រេចចុងក្រោយត្រូវជារបស់
**មនុស្ស**។ ការជាប់អន្ទាក់ថ្លៃតិចជាងលុយស្ទួន។

**ជំហានទី ១ — យក dump**

Firebase Console ➜ Realtime Database ➜ ⋮ (ខាងស្តាំ) ➜ **Export JSON** ➜
រក្សាទុកជា `dump.json` (ឬ `.json.gz`)។ ⛔ dump ត្រូវជា **root ទាំងមូល**
មិនមែនត្រឹម node `zoew_barcode_registry` ទេ — ឧបករណ៍ត្រូវការ `zoew_scan_history_cod_dod`
និង `zoew_recently_deleted_cod_dod` ដើម្បីដឹងថា **អ្នកណាជាម្ចាស់**។

**ជំហានទី ២ — បញ្ចេញបញ្ជី**

```bash
M=$(ZOE_MEASURE_ONLY=1 bash tools/audit-tools/run-all.sh | tail -1)
test -f "$M/ZoeW/app.js" || exit 1
REGORPHAN_APP_DIR="$M" node tools/audit-tools/registry-orphan-list.js dump.json orphans.json
```

ឧបករណ៍ **មិនភ្ជាប់បណ្តាញ · មិនលុបអ្វី · មិនបោះពុម្ព barcode លើអេក្រង់**
(មានតែចំនួន)។ វាបញ្ចេញ `{"KEY": null, …}` ចូល `orphans.json` សម្រាប់តែ legacy claim ដែលតម្លៃជា `true` និងគ្មានម្ចាស់ក្នុង dump។
Claim ប្រភេទ nonlegacy ដែលគ្មាន lifecycle/operation proof នៅ **HOLD**; កុំបម្លែងវាទៅ `true` ឬលុបដោយដៃដើម្បីឱ្យបញ្ជីចេញ។
បើគ្មាន candidate ថ្មី CLI មិនសរសេរឯកសារទេ; កុំយក `orphans.json` ពីការរត់មុនមកផ្ញើ។
មុនលុប ត្រូវមានការអនុញ្ញាតជាក់លាក់ ផ្អាក writer ទាំងអស់ និងផ្ទៀង server evidence ថ្មីរបស់កូនសោនីមួយៗ; dump ចាស់មិនបញ្ជាក់ស្ថានភាពបច្ចុប្បន្នទេ។
បើកំព្រាច្រើន វាបំបែកជា `orphans.1.json` · `orphans.2.json` … (៥,០០០/ឯកសារ)។

⛔ **ការបដិសេធជាលទ្ធផលត្រឹមត្រូវ មិនមែនកំហុសទេ** ៖

| សារបដិសេធ | មានន័យថា |
|---|---|
| គ្មាន node `zoew_barcode_registry` | dump ខុស ឬ registry ទទេពិត |
| ប្រវត្តិ **និង** ធុងសំរាមទទេទាំង ២ | dump មិនពេញ ➜ អ្វីៗនឹងមើលទៅដូចកំព្រា |
| កំព្រា **១០០%** | ស្ទើរតែជានិច្ចជា **ទម្រង់កូនសោមិនត្រូវគ្នា** មិនមែន barcode ជាប់អន្ទាក់ |
| dump ដែល `redact-dump.js` សម្អាតរួច | កូនសោពិតជាអក្សរធំជានិច្ច ➜ បច្ច័យ hash អក្សរតូច = ស្នាមច្បាស់ |

**ជំហានទី ៣ — មើលដោយភ្នែក (⛔ ជំហានដែលរំលងមិនបាន)**

បើក `orphans.json` រួចផ្ទៀងផ្ទាត់ថាកូនសោនីមួយៗពិតជាគ្មានម្ចាស់។ វិធីលឿន ៖
យកលេខ barcode ២–៣ ទៅស្វែងរកក្នុង App (តារាងប្រវត្តិ និងធុងសំរាម) —
បើរកឃើញសូម្បីតែមួយ ⛔ **ឈប់ភ្លាម** ៖ dump មិនពេញ។

**ជំហានទី ៤ — ផ្ញើដោយខ្លួនឯង**

ប្រើ OAuth access token របស់ម្ចាស់គម្រោងដែលមានសិទ្ធិ Firebase RTDB ក្នុង private curl config ក្រៅ repo (មិនមែន API key សាធារណៈ)។ ក្នុង config ដាក់ `header = "Authorization: Bearer <OAUTH_ACCESS_TOKEN>"`; កំណត់ឯកសារឱ្យអានបានតែម្ចាស់ (`chmod 600` លើ Linux ឬ Windows ACL) ហើយកុំបោះពុម្ព/ចែកឯកសារនោះ។ កុំវាយ token ក្នុង URL ឬ argument ដែលចូល shell history/process list។

```bash
curl --config /path/to/private-auth.cfg -X PATCH \
  'https://<PROJECT>-default-rtdb.<REGION>.firebasedatabase.app/zoew_barcode_registry.json' \
  -H 'Content-Type: application/json' \
  --data-binary @orphans.json
```

⛔ **លើ Windows ត្រូវសរសេរជា ១ បន្ទាត់ ហើយប្រើសញ្ញាសម្រង់ *ទ្វេ*** — CMD
មិនស្គាល់ `\` (បន្តបន្ទាត់) និង `'...'` ទេ ហើយ `<` ជា **redirect** ➜
ការទុកសញ្ញា `<URL>` ក្នុងពាក្យបញ្ជាបង្កើតសារ «Bad hostname» ៖

```
curl.exe --config "C:\private\firebase-auth.cfg" -i -X PATCH "https://<PROJECT>-default-rtdb.<REGION>.firebasedatabase.app/zoew_barcode_registry.json" -H "Content-Type: application/json" --data-binary "@orphans.json"
```

ក្នុង **PowerShell** ត្រូវសរសេរ **`curl.exe`** (ពាក្យ `curl` ទទេជា alias របស់
`Invoke-WebRequest` ➜ ទទួល argument ខុសគ្នា)។ ⛔ សញ្ញា `@` នៅមុខឈ្មោះឯកសារ
ជាផ្នែកនៃវាក្យសម្ព័ន្ធ `curl` («អាន body ចេញពី**ឯកសារ**នេះ») — គ្មានវា
`curl` ផ្ញើ **អក្សរ** `orphans.json` ជា body។

⛔ **`PATCH` ជា merge** ៖ កូនសោដែលមិនរៀបរាប់ក្នុងឯកសារ **នៅដដែល**។
⛔ **កុំប្រើ «Import JSON» ក្នុង Firebase Console ដាច់ខាត** — នោះជា
**REPLACE** ➜ វា **លុប registry ទាំងមូល** ➜ រាល់ barcode ក្នុងប្រព័ន្ធ
អាចស្កេនចូលស្ទួនបាន។ បើមានឯកសារច្រើន ផ្ញើ **មួយៗតាមលំដាប់**។

**ជំហានទី ៥ — ផ្ទៀងផ្ទាត់**

ស្កេន barcode ដែលធ្លាប់ជាប់ ➜ ត្រូវចូលបានធម្មតា។ បើនៅជាប់ដដែល ➜ កូនសោនោះ
មិនមែនកំព្រាទេ (កញ្ចប់នៅរស់នៅកន្លែងណាមួយ) ➜ ⛔ **កុំលុបបន្ថែម**។

### ៩. អន្ទាក់ក្នុង harness (បើសាង harness ថ្មី)

1. **`snapshot.val()` ត្រូវត្រឡប់ច្បាប់ចម្លងជ្រៅ** — បើត្រឡប់ reference
   ទៅ store នោះទិន្នន័យក្នុងសតិក្លាយជា alias ➜ ការកែត្រូវរាប់ពីរដង។
2. **អថេរ `let` កម្រិត module មិនស្ថិតលើ `window`** — មានតែ `function`
   declaration ទេ។ អានវាដោយឈ្មោះទទេ (`typeof x !== 'undefined' ? x : {}`)។
3. **seed ត្រូវប្រាកដនិយម** — ចំណូលថ្ងៃ **≥** ផលបូក item បើមិនដូច្នេះ
   clamp-to-0 បាញ់ ហើយការ revert មើលទៅដូចមិនស៊ីមេទ្រី ខណៈវាត្រឹមត្រូវ។
4. **Fake SDK ត្រូវគាំទ្រ `increment()`** — បើគ្មាន វា throw ហើយ invariant បែក។
5. **ការធ្វើតេស្តការប្រណាំង** ត្រូវដាក់ការសរសេររបស់ឧបករណ៍ផ្សេង **ក្នុងចន្លោះ**
   នៃការអាន និងការសរសេរ មិនមែនក្រោយវាទេ។

---

## ប្រព័ន្ធសុវត្ថិភាព

### ច្បាប់សម្រាប់ checker ខ្លួនឯង

| ច្បាប់ | មូលហេតុ |
|---|---|
| **`listen(0, '127.0.0.1')` ជានិច្ច** | port ថេរ ➜ ការរត់ ២ ស្របគ្នាធ្លាក់ដោយ `EADDRINUSE` (សញ្ញាក្លែងក្លាយ); `listen(port)` ទទេ bind `0.0.0.0` ➜ បើកថត App ចំហលើគ្រប់ interface |
| **ការពុលត្រូវធ្វើលើឯកសារស្រមោល** | `exit-code-integrity.js` ពុលច្បាប់ចម្លង `.tmp-poison-*` ➜ SIGKILL មិនអាចធ្វើឲ្យ repo ខូច |
| **ការអះអាង *អវត្តមាន* ត្រូវមានជាន់អប្បបរមា** | «គ្មានលំនាំអាក្រក់ទេ» ពិតដោយស្វ័យប្រវត្តិលើ input ទទេ |
| **កុំបញ្ឈប់ checker ពេលរកឈ្មោះមិនឃើញ** | `process.exit(1)` បិទបាំងការអះអាងខាងក្រោម ➜ រាយវាជាការធ្លាក់ **ដែលមានឈ្មោះ** រួច stub ជំនួស |
| **SKIP តែសម្រាប់ dependency របស់បរិស្ថាន** | SKIP លើឯកសាររបស់ repo ខ្លួនឯង ជាបៃតងក្លែងក្លាយ |
| **គ្មាន secret ក្នុងតេស្ត** | តម្លៃសាកល្បងត្រូវជាតម្លៃក្លែង; response body ដែលអាចមាន secret ត្រូវបោះចោល |

### សំណួរ ១៣ មុនជឿថា checker ថ្មីមួយដំណើរការ

⛔ **បញ្ជីនោះរស់នៅ [`.claude/rules/checkers.md`](../../.claude/rules/checkers.md) ផ្នែក «Checker discipline» ➜
«13 questions before believing a checker» តែមួយកន្លែង — សូមអានវានៅទីនោះ។** ឯកសារនេះជា **កាតាឡុក** នៃ checker
(«ឧបករណ៍ណាវាស់អ្វី») មិនមែនឯកសារច្បាប់ទេ។

⛔ **Mutation testing ៖ សួរថា *អ្នកណាចាប់* មិនមែន *តើចាប់បានទេ*។** ពេល
mutation មួយត្រូវចាប់បាន ត្រូវសួរបន្តថា «តើ checker ណាទៀត *គួរ* ចាប់វា
តែមិនចាប់?» — ចម្លើយបង្ហាញព្រំដែនពិតនៃការគ្របដណ្តប់។

---

## អាជ្ញាប័ណ្ណ

**កម្មសិទ្ធិឯកជន** — រក្សាសិទ្ធិគ្រប់យ៉ាង © 2026 **ហ៊ុន ម៉េង ស្រូយ (MENGSROY HEN)**។

ផ្នែកមួយនៃ Zoe-System។ ឧបករណ៍ទាំងនេះមិន deploy និងមិនត្រូវការ Activation Key
ទេ។

⛔ **អត្ថបទអាជ្ញាប័ណ្ណពេញលេញជាឯកសារគ្រប់គ្រង** — សេចក្តីសង្ខេបខាងលើមិន
ជំនួសវាទេ ៖

| ឯកសារ | ខ្លឹមសារ |
|---|---|
| **[`LICENSE`](../../LICENSE)** | កម្មសិទ្ធិលើ source code · ការហាមឃាត់ · ការចូលរួមរបស់អ្នកអភិវឌ្ឍ · ច្បាប់គ្រប់គ្រង |
| **[`NOTICE`](../../NOTICE)** | attribution របស់កូដភាគីទីបីដែល ship (Apache-2.0 · MIT) |
