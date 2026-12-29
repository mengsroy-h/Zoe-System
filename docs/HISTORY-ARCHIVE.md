# បណ្ណសារប្រវត្តិ Zoe-System — លិបិក្រមទៅអត្ថបទពេញក្នុង Git

> ⛔ **ឯកសារនេះជាលិបិក្រម** ៖ ធាតុនីមួយៗរក្សាចំណងជើង (កំណែ · ថ្ងៃ · លេខ `A<n>`) ឈ្មោះអ្នកយាមដែលវានិយាយដល់ និងលេខបន្ទាត់ `L…–…`។
> អត្ថបទពេញ (37,636 បន្ទាត់) នៅក្នុង commit នេះរបស់ `main` ហើយមិនបាត់ទេ ព្រោះប្រវត្តិ `main` មិនត្រូវសរសេរឡើងវិញ (ច្បាប់ ១ ក្នុង [`CLAUDE.md`](../CLAUDE.md))។
>
> ```bash
> ARCHIVE=cd4635e8fb45047432bf15fb666dc9f83767a267
> git cat-file -e $ARCHIVE 2>/dev/null || git fetch --depth=1 origin $ARCHIVE
> git show $ARCHIVE:docs/HISTORY-ARCHIVE.md | sed -n '132,156p'
> git show $ARCHIVE:docs/HISTORY-ARCHIVE.md | grep -n 'ពាក្យដែលរក'
> ```
>
> បន្ទាត់ទី ៣ អានធាតុមួយ (ដាក់លេខ `L` របស់វា)។ បន្ទាត់ទី ៤ រកពាក្យណាមួយក្នុងអត្ថបទពេញ ហើយឲ្យលេខបន្ទាត់។
>
> ⛔ ច្បាប់ដែលត្រូវអនុវត្តរស់នៅ [`CLAUDE.md`](../CLAUDE.md) និង `.claude/rules/` មិនមែនទីនេះទេ។ ផ្លូវឯកសារ · លេខបន្ទាត់កូដ · ទំហំ · ចំនួន checker ក្នុងអត្ថបទចាស់
> ជាលេខនៃពេលនោះ ហើយការអះអាងថា CI ជាប់ ឬ deploy រួច អនុវត្តតែជុំដែលកត់ត្រា។
> ធាតុថ្មីទៅ [`docs/HISTORY.md`](HISTORY.md)។ ពេលធាតុចាស់មួយចេញពីទីនោះ ៖ ទុកចំណងជើងវានៅទីនេះ ជាមួយ commit ចុងក្រោយដែលមានអត្ថបទពេញ (`<sha>:docs/HISTORY.md L…–…`)។
>
> | ផ្នែក | គ្របអ្វី |
> |---|---|
> | **ផ្នែក ១** | កំណត់ត្រាតាមកំណែ ៖ ZoeW `2.20.0` ➜ `2.37.3` · ZoeKeyGen ➜ `2.20.2` · កំណត់ត្រាការផ្ទៀងផ្ទាត់លើឧបករណ៍ពិត |
> | **ផ្នែក ២** | ប្រវត្តិកំហុស និងលេខដែលវាស់បាន (សម័យ vanilla) |
> | **ផ្នែក ៣** | កំណែមុន 2.20.0 |
> | **ផ្នែក ៤** | អត្ថបទដែលដកចេញពី `CLAUDE.md` (2026-09-03) |
> | **ផ្នែក ៥** | អត្ថបទដែលដកចេញ ឬបង្រួមពី `CLAUDE.md` (2026-09-25) |
> | **ផ្នែក ៦** | សម័យផ្ទេរទៅ React ៖ កំណត់ត្រាតាមកំណែ ZoeW `2.38.0` ➜ `2.42.11` · លទ្ធផល parity ឆៅ (ផ្លាស់ពី `docs/HISTORY.md`) |
> | **ផ្នែក ៧** | សម័យ React ដំបូង ៖ កំណត់ត្រាតាមកំណែ ZoeW `2.43.0` ➜ `2.49.6` · ប្រវត្តិកំហុស 2026-09-29 ➜ 2026-10-02 (ផ្លាស់ពី `docs/HISTORY.md`) |
> | **ផ្នែក ៨** | កំណត់ត្រាកំណែ ZoeW `2.50.0` ➜ `2.50.264` (ZoeKeyGen ➜ `2.24.60`); ការរកឃើញ និងការងារដែលនៅបើកយោង `HISTORY.md` |
> | **ផ្នែក ៩** | ការរកឃើញសម័យ React 2026-10-03 ➜ 2026-12-13 (A1 ➜ A657) ផ្លាស់ពីផ្នែក ២ របស់ `HISTORY.md` |

---

## 📗 ផ្នែក ១ — កំណត់ត្រាតាមកំណែ (សម័យ vanilla)

L27–28

### ✅ កំណត់ត្រាការផ្ទៀងផ្ទាត់លើឧបករណ៍ពិត
L29–131 · `doc-scope-test`

### ZoeW `2.36.5` — 2026-09-16 · លេខសាខា ៖ **ខ្ទង់ប៉ុន្មានក៏បាន** · សម្អាតសំណល់
L132–156 · `zto-list-sync-test`

### ZoeW `2.36.4` — 2026-09-16 · 🔐 **សិទ្ធិសាខា ZTO ៖ អត្តសញ្ញាណជាអ្នកសម្រេច មិនមែន parameter**
L157–248 · `zto-list-sync-test`
- ⛔ សកម្មភាពដែលត្រូវធ្វើដោយដៃ (**ចាំបាច់ — បើអត់ មុខងារបញ្ជីបិទ**)

### [ឧបករណ៍ audit] — 2026-09-17 · ការសង្ស័យលុយរបស់ម្ចាស់គម្រោង ៖ វាស់រួច — កូដត្រឹមត្រូវ
L249–301 · `money-reality-check` · `version-bump-scope` · `ledger-count-integrity-test`

### [2.37.3 · 2.20.2] — 2026-09-18 · Deep Audit — បញ្ជីពាក្យសម្ងាត់ ២ មិនស៊ីគ្នា · ស្នាមភ្ជាប់ SW abort
L302–349 · `sw-abort-propagation-test` · `secret-hygiene` · `doc-scope-test` · `user-guide-test`

### [2.37.2] — 2026-09-18 · ការរំខានពាក់កណ្តាល មិនត្រូវធ្វើឲ្យកញ្ចប់បាត់
L350–404

### [2.37.1 · 2.20.1] — 2026-09-17 · Deep Audit — រង្វិលជុំដែលចំណុចចាប់ផ្តើមមិនរឹង · ស្ថានភាព listener លើលំដាប់ចៃដន្យ
L405–481 · `connection-state-fuzz-test` · `connection-recovery-test` · `html-sink-escaping` · `loop-termination-test` · `doc-scope-test` · `keylist-consistency-test`
- ការវាស់ដែល **មិន** រកឃើញអ្វី (កុំវាស់ឡើងវិញដោយគ្មានហេតុផលថ្មី)

### [2.37.0 · 2.20.0] — 2026-09-17 · 🔑 កូដ App `ADM` ➜ `ZOE` · 📱 Key ១ ដាក់ឧបករណ៍ច្រើនបាន
L482–553 · `license-seat-test` · `doc-scope-test` · `license-app-code-test` · `emu/license-seat-rules-test`

### [2.36.9 · 2.19.28] — 2026-09-16 · 🔐 **Key ១ Activate បានតែ ១ ឧបករណ៍**
L554–617 · `license-seat-test` · `emu/license-seat-rules-test`

### [2.36.8] — 2026-09-16 · Deep Audit — រង្វិលជុំ `for` ដែលគ្មានអ្នកវាស់ · clamp ម្ខាង · នីតិវិធីស្ទួនគ្រោះថ្នាក់
L618–699 · `loop-termination-test` · `doc-scope-test`
- របៀបរកឃើញ — fuzz helper សុទ្ធទាំងអស់ ដោយ input អាក្រក់

### [2.36.7 · 2.19.27] — 2026-09-16 · Setup Link នាំ Sentry DSN ➜ ឧបករណ៍អតិថិជនលែងងងឹត
L700–758 · `setup-link-browser-test` · `setup-link-roundtrip-test`
- បន្ថែម — ការរាយការណ៍កំហុសលែងពឹងលើការចាំ paste ដោយដៃ

### [2.36.6] — 2026-09-16 · Deep Audit — សៀវភៅណែនាំប្រាប់ផ្លូវដែលដកចេញរួច · អ្នកយាម ២ ដែលវាស់ដោយសំណាង
L759–817 · `collected-value-fuzz-test` · `doc-scope-test` · `zto-sync-banner-test`
- ការវាស់ដែលបញ្ជាក់ថាការគ្របនៅរឹងមាំ (កុំសាកឡើងវិញ)

### [ឯកសារ] — 2026-09-16 · 🔴 **ការអះអាងសុវត្ថិភាព «ZTO ជាអ្នកបញ្ចាំង» គឺខុស**
L818–857

### ZoeW `2.36.3` · ZoeKeyGen `2.19.26` — 2026-09-16 · **Deep Audit ៖ redactor មិនស្គាល់ secret របស់ខ្លួនឯង · ច្រកទ្វារជំនាន់ listener គ្មានអ្នកវាស់**
L858–970 · `connection-recovery-test` · `doc-scope-test`
- ១. 🔐 `redactDeep()` មិនលាក់ secret ដែល **ប្រព័ន្ធនេះផ្ទាល់កាន់**
- ២. 🔌 ច្រកទ្វារជំនាន់របស់ listener — ការការពារពិត តែ **គ្មានអ្នកវាស់**
- ៣. 📄 `doc-scope-test` ៖ លំនាំកំណត់ត្រាតាមកំណែ ចាប់មិនបានពេលពាក្យឈរកណ្តាល
- អ្វីដែលវាស់ តែ **មិនរកឃើញអ្វី** (កុំសាកម្តងទៀតដោយគ្មានមូលហេតុថ្មី)

### ZoeW `2.36.2` — 2026-09-15 · **កុងតាក់ «ចាក់សោពេលបើក App» បិទមិនបាន**
L971–1011 · `app-lock-test`

### ZoeKeyGen `2.19.25` — 2026-09-15 · **Deep Audit ៖ Reconfig កណ្តាលការផ្ទុក SDK បាត់ស្ងាត់ៗ**
L1012–1043
- ចំណាត់ថ្នាក់ ៖ **អន្ទាក់រង់ចាំ** មិនមែនកំហុសសកម្ម

### ZoeKeyGen `2.19.24` — 2026-09-15 · **Deep Audit ៖ ប៊ូតុងចូល/ចាកចេញរត់ ២ ផ្លូវ**
L1044–1129 · `wiring` · `doc-scope-test` · `csp-enforced-test` · `action-binding-test`
- កំហុសពិត ១ ៖ `#navAuthBtn` មានអ្នកស្តាប់ ២ លើការចុចតែមួយ
- កំហុសពិត ២ ៖ អ្នកយាមចំនួនជួរ 🩺 ប្រើបញ្ជីរឹង ➜ ឯកសារទី ៣ ងងឹត
- អ្វីដែលវាស់ តែមិនរកឃើញអ្វី (កត់ទុកកុំឲ្យវាស់ឡើងវិញ)
- ⚠️ អ្វីដែលសង្កេតឃើញ តែមិនកែ (ត្រូវការការសម្រេចរបស់ម្ចាស់គម្រោង)

### ZoeW `2.36.1` — 2026-09-15 · **Deep Audit ៖ រង្វិលជុំមិនចេះឈប់ ២ · ប្លុកឯកសារផ្ទុយគ្នា**
L1130–1278 · `collected-value-fuzz-test` · `loop-termination-test` · `zto-proxy-test` · `revenue-fuzz-test` · `collected-mirror-fuzz-test`
- វិធីវាស់ថ្មី ២ (នេះទើបជាអ្វីដែលរកឃើញកំហុស មិនមែន checker ថ្មីលើច្បាប់ចាស់)
- ការពង្រឹង ZTO ៖ ធ្វើឲ្យ «កន្តុំរួម» មើលឃើញ (មិនប្តូរឥរិយាបថ)
- 🔴 មេរៀនពី **អ្នកយាមថ្មីខ្លួនឯង** ៖ ការអះអាងនៅចុងលំដាប់ លុបភស្តុតាង

### ZoeW `2.36.0` — 2026-09-15 · **របា Slide ជា Category · COD/DOD ពណ៌ខុសគ្នា · ផ្លូវ Android របស់ Cookie Sync**
L1279–1404 · `zto-cookie-sync-test` · `camera-resume-test` · `ui-flow-test` · `wiring` · `page-nav-test` · `repository-file-coverage` · `doc-scope-test` · `semantic-ui-color-test` · `zto-sync-banner-test`
- សំណើបន្ថែម ៖ **សួរបញ្ជាក់មុនចាកចេញ** — និងអ្វីដែលវាបង្ហាញ
- ចន្លោះទី ៥ ៖ **ផ្លូវត្រឡប់របស់ Fast Mode គ្មានអ្នកវាស់** (សំណើម្ចាស់គម្រោង)
- ⛔ អន្ទាក់ ២ ដែលអ្នកយាមខ្លួនឯងធ្លាក់ចូល (កែក្នុងជុំដដែល)

### ZoeW `2.35.2` — 2026-09-15 · **Deep Audit ៖ កញ្ចក់ចំណូលឃ្លាតពី ledger · Cookie ត្រជាក់ធ្លាក់ · អ្នកយាមបៃតងក្លាយ**
L1405–1543 · `collected-mirror-lifecycle-test` · `doc-scope-test` · `zto-budget-test`
- លទ្ធផល ៖ អ្វីដែល **ត្រឹមត្រូវ** (ផ្ទៀងផ្ទាត់ជាវិជ្ជមាន មិនមែនសន្មត)
- 🔴 កំហុសទី ១ ៖ កញ្ចក់ «ចំណូលប្រចាំថ្ងៃ» មិនដើរតាម ledger
- 🔴 កំហុសទី ២ ៖ Cookie លើ container ត្រជាក់ ធ្លាក់ទាំងថវិកានៅសល់
- 🔴 កំហុសទី ៣ ៖ អ្នកយាមភាពស្រស់របស់ឯកសារ **បៃតងក្លាយ**

### ZoeW `2.35.1` — 2026-09-15 · **ការស្កេនឲ្យ DOD 0 រាល់កញ្ចប់ — វាលមួយបាំងលុយពិត**
L1544–1671 · `zto-list-sync-test` · `version-bump-scope` · `revenue-rules-clamp-test`
- មូលហេតុពិត ៖ វាលដែល **មាន ហើយជា `0`** បាំងវាលដែលមានលុយ
- ⛔ ការកែទី ២ ៖ លុយអវិជ្ជមាន clamp ត្រឹម `0` (សំណើម្ចាស់គម្រោង)
- ⚠️ រឿងដែលជុំនេះ **ដឹកទៅជាមួយ** ៖ សំបករបស់ #227 ដែលជាប់

### ZoeW `2.35.0` — 2026-09-14 · លេខសាខា ZTO ចូល App · Fast Mode ជាច្រកទ្វារ
L1672–1755 · `zto-list-sync-test` · `money-guardian-test` · `lookup-config-secret-test` · `toast-action-truth-test` · `zto-sync-banner-test`

### ឯកសារ និងឧបករណ៍ audit — 2026-09-13 (ជុំទី ២) · កញ្ចក់ចំណូលប្រចាំថ្ងៃ ↔ ប្រវត្តិ
L1756–1786 · `money-reality-check` · `version-bump-scope`

### ឯកសារ និងឧបករណ៍ audit — 2026-09-13 · ឯកសារចាស់ស្ងាត់ៗ ➜ ការអះអាងត្រូវដេរីវេពីកូដ
L1787–1826 · `money-reality-check` · `health-check-test` · `version-bump-scope` · `emu/ns`

### ZoeW `2.34.3` — 2026-09-13 · ការពារចំណូលថ្ងៃចាស់លេចវិញក្រោយ cleanup
L1827–1838

### ZoeW `2.34.2` និង ZoeKeyGen `2.19.23` — 2026-09-13 · ផ្ទៀង callback ចាស់ និងពិដាន backup
L1839–1852

### ZoeW `2.34.1` និង ZoeKeyGen `2.19.22` — 2026-09-12 · ចំណូល, race, បណ្ដាញ និងសុវត្ថិភាព
L1853–1875 · `raw-read-shape-test`

### ឧបករណ៍ audit — 2026-09-12 · បិទចន្លោះ checker និងសម្អាតការងារដែលចប់
L1876–1892 · `wiring`

### ZoeW `2.34.0` — 2026-09-12 · **«ចំណូលប្រចាំថ្ងៃ» — អ័ក្សលុយទី ២ (តាមថ្ងៃយក)**
L1893–1954 · `money-reality-check` · `function-surface-test` · `daily-collected-test`

### ZoeW `2.33.4` — 2026-09-12 · បញ្ជី ZTO ៖ **«ចាស់» មិនមែនជាអ្នកសម្រេចតែម្នាក់ទៀតទេ**
L1955–2001 · `zto-list-sync-test`

### ZoeW `2.33.3` — 2026-09-12 · ការទាញបញ្ជី ZTO ៖ **កាលបរិច្ឆេទតាមថ្ងៃស្កេនរបស់ ZTO ទាំងស្រុង**
L2002–2036 · `zto-list-sync-test`

### ZoeW `2.33.2` — 2026-09-11 · ច្រកទ្វារវគ្គ ៤ ម៉ោង ងាប់លើឧបករណ៍ដែលទើប Activate
L2037–2056

### ZoeW `2.33.1` — 2026-09-11 · ការបញ្ចូលបញ្ជី ZTO ៖ ការសរសេរដែល **ព្យួរ**
L2057–2086

### ZoeW `2.33.0` — 2026-09-11 · ទាញ និងបញ្ចូលបញ្ជីកញ្ចប់ពី ZTO Argus
L2087–2212 · `empty-state-truth-test`
- ⛔ ការសម្រេច ៣ របស់ការបញ្ចូល (តាមអនុសាសន៍នៃការស្រាវជ្រាវ)
- បន្ថែម — ខាង server (`ZoeW/netlify/functions/zto-order-detail.js`)

### ZoeW `2.32.1` — 2026-09-11 · របា ZTO និយាយការពិត + ជួរបោសឈប់អត់ឃ្លាន
L2213–2312 · `empty-state-truth-test` · `zto-sync-banner-test`
- កំហុសពិត ១ — របា និងប្រអប់ «ZTO មិនទាន់បិទ» អះអាង **✅** លើអ្វីដែលមិនបានវាស់
- កំហុសពិត ២ — ជួរបោស ZTO **អត់ឃ្លាន** ➜ ការបិទស្វ័យប្រវត្តិមិនដែលរត់
- កំហុសទី ៣ — អ្នកយាមខ្លួនវាបៃតង/ក្រហម **ដោយសំណាង**

### ZoeW `2.32.0` — 2026-09-11 · ជុំបោស ZTO គ្មានអ្នកបើក + ការបិទតាម ZTO ស្វ័យប្រវត្តិ
L2313–2382 · `zto-sync-banner-test`
- មុខងារថ្មី — 🔄 បិទតាម ZTO ស្វ័យប្រវត្តិ (សំណើអ្នកប្រើ)

### `[មិនឡើងកំណែ]` 2026-09-11 · helper Windows ចាប់ផ្តើមពី `gate.ztoglobal.com` (ជុំទី ២) + រង្វាស់ពេលចាប់មិនកើត
L2383–2515 · `zto-cookie-capture-test` · `zto-cookie-sync-test` · `version-bump-scope`
- ហេតុអ្វីវាវិលមកម្តងទៀត — ជុំទី ១ ធ្លាក់ដោយមូលហេតុ **ផ្សេង**
- ជុំទី ២ (ថ្ងៃដដែល) ៖ ✅ ចាប់បានពិត ➜ បន្ថែមការចុចបើក Argus ស្វ័យប្រវត្តិ
- ជុំទី ៣ (ថ្ងៃដដែល) ៖ ការថតអេក្រង់ឆ្លើយសំណួរ ➜ បើក tab ថ្មីដោយផ្ទាល់
- ⛔ Cookie អាយុវែងលើ `argus` ជំនួស `BOS-MAN-SESSION` **មិនបាន**

### ZoeW `2.31.14` — 2026-09-10 · មូលដ្ឋាននាឡិកាលាយគ្នា **កន្លែងទី ២ និងទី ៣** — ត្រាដែលរស់នៅជា property
L2516–2643 · `clock-basis-test` · `version-bump-scope` · `doc-scope-test` · `zto-sync-banner-test` · `clock-hygiene`
- កំហុសពិត ២ — ថ្នាក់ដដែលនឹង 2.31.13 តាមទ្វារដែលឧបករណ៍ថ្មីមើលមិនឃើញ
- លេខដែលវាស់បាន (probe ស្រង់កូដពិតចូល `vm` · ផ្លូវសរសេរពិត)
- អ្នកយាម — ⛔ ពង្រីកឧបករណ៍ដើម មិនសាងថ្មី (ច្បាប់ ១២)

### [ឯកសារ] — 2026-09-10 · 🔴 **លើកទី ២ ក្នុងជុំដដែល** ៖ README និង `CLAUDE.md` ក៏ចាស់ដែរ
L2644–2674 · `doc-scope-test`

### [ឯកសារ] — 2026-09-10 · 🔴 `docs/AUDIT-PROMPT.md` ចាស់ **៦ ជុំ** ដោយគ្មាននរណាដឹង
L2675–2706 · `doc-scope-test`

### ZoeW `2.31.13` — 2026-09-10 · **មូលដ្ឋាននាឡិកាលាយគ្នា** ➜ ពិដានល្បឿនរលាយ · ថវិកា ZTO តឹងពេក ➜ 503 លើ cold start
L2707–2856 · `zto-cookie-sync-test` · `clock-basis-test` · `version-bump-scope` · `trash-modal-test` · `policy-test` · `doc-scope-test` · `strip-comments` · `zto-budget-test` · `clock-hygiene`
- ⛔ ចន្លោះទី ៣ ៖ ឯកសារ «របៀបប្រើ» ប្រែជាឯកសារប្រវត្តិ — **អ្នកប្រើចាប់បាន**

### ZoeW `2.31.12` — 2026-09-10 · របា ZTO ៖ សាលក្រម **ថ្មី** ត្រូវបានបោះចោល ➜ ការហៅឥតឈប់
L2857–2936 · `zto-sync-banner-test`

### ZoeW `2.31.11` — 2026-09-10 · ដោះសោ App Lock ម្តង ➜ ZTO Lookup ដោះតាម **ឆ្លងការផ្ទុកឡើងវិញ**
L2937–2984 · `app-lock-test`

### ⛔ ការការពារ ២ ជាន់ឯករាជ្យ — និងហេតុអ្វីត្រូវវាស់ដាច់ពីគ្នា
L2985–3008

### ⛔ ការបន្ថែម helper បំបែក sandbox ២ — **សញ្ញាល្អ** ដែលបង្ហាញភាពផុយពិត
L3009–3038 · `lookup-prefetch-test` · `biometric-unlock-test`

### ZoeW `2.31.10` — 2026-09-10 · ចុចរបា ZTO ➜ បញ្ជី **រូប Barcode** ស្កេនចូល Palm បាន
L3039–3096 · `scan-engine-test`

### ⛔ ការកែទី ២ ក្នុងកំណែដដែល ៖ សោ PIN ទប់ជុំបោស
L3097–3128

### ⛔ ចន្លោះទី ៣ ដែលរកឃើញដោយការផ្ទៀងផ្ទាត់ឡើងវិញ
L3129–3149

### ⛔ ចន្លោះទី ៤ ៖ បញ្ជីសាងឡើងវិញដោយឥតប្រយោជន៍
L3150–3171

### 🔬 យុទ្ធនាការ mutation (១៦ mutation · ២ ជុំ)
L3172–3194 · `html-sink-escaping` · `zto-sync-banner-test`

### ⛔ ចន្លោះទី ៥ ៖ ប្រអប់ PIN រាយ «ដើម្បី **កំណត់** API» ខណៈអ្នកប្រើមិនកំណត់អ្វី
L3195–3230 · `pin-prompt-test`

### ⛔ ចន្លោះទី ៦ ៖ គំរូ round-trip គ្មាន **លេខសេស** ➜ Set C អាចលេបខ្ទង់បាន
L3231–3260

### ⛔ ចន្លោះទី ៧ ៖ អ្នកយាមរាយ ✅ លើ «ធំល្មមស្កេនបាន» ដោយវាស់ត្រឹម **ទទឹងសរុប**
L3261–3293

### ⛔ ចន្លោះទី ៨ ៖ CSS របស់ប្រអប់ **ស្លាប់ស្ងាត់ៗ** (ច្បាប់ដែលមានស្រាប់)
L3294–3327 · `css-classes` · `css-media-override` · `zto-sync-banner-test`

### 🧰 ឧបករណ៍ថ្មីសម្រាប់ថ្នាក់ទី ៨ (ពង្រីក `css-media-override.js`)
L3328–3350 · `css-media-override`

### ⛔ ចន្លោះទី ៩ និង ១០ ៖ mutation ជុំទី ៤ (បន្ទាប់ពី ១៨ mutation)
L3351–3376 · `zto-sync-banner-test`

### ✅ mutation ២ ដែលរស់រាន ហើយ **មិនត្រូវសាងអ្នកយាម** (equivalent mutant)
L3377–3395

### [ឯកសារ] — 2026-09-10 · ✅ វាលស្ថានភាព ZTO ពិតគឺ `billStatus` មិនមែន `signStatus`
L3396–3453

### [ឯកសារ] — 2026-09-10 · 🔴 ឧទាហរណ៍ `ZTO_FIELD_SIGNED` ក្នុងឯកសារខុស
L3454–3488 · `zto-signed-status-test`

### [ZoeW 2.31.9] — 2026-09-09 · 🔄 កញ្ចប់ដែលបិទក្នុង ZoeW តែភ្លេចបិទក្នុង Argus/ZTO
L3489–3854 · `setup-link-logout-test` · `adaptive-link-test` · `state-hygiene` · `lookup-prefetch-test` · `zto-negative-cache-test` · `layout-check` · `phone-search-swipe-test` · `zto-signed-status-test` · `zto-sync-banner-test`
- ⛔ អ្នកប្រើឃើញអ្វីខុសពីមុន ៖ **គ្មានអ្វីសោះ** រហូតដល់មានការកំណត់ដោយដៃ
- 🔴 ចន្លោះទី ២ ដែល **អ្នកប្រើ** ចាប់បាន (មិនមែនឧបករណ៍)
- 🔴 សម្មតិកម្មទី ២ ដែលការវាស់បដិសេធ ៖ «ការស្រង់ helper គ្មានផលប៉ះពាល់»
- 🔴 ចន្លោះទី ៣ និងទី ៤ ដែលរកឃើញដោយការស្វែងរកម្តងទៀត (មុន merge)
- 🔴 ចន្លោះទី ៥ និងទី ៦ ៖ ជុំបោសមិនគោរពច្រកទ្វារដូចផ្លូវ Lookup
- ⚠️ កំហុស ៣ ក្នុង *ឧបករណ៍វាស់* ដែលជុំនេះចាប់បាន
- 🔴 ចន្លោះទី ៧ ៖ ការទប់រយៈពេលវែង តាំងម៉ោងភ្ញាក់ឡើងវិញគ្មានទីបញ្ចប់
- 🔬 ស្នាមភ្ជាប់ ៖ ឈ្មោះវាល `ztoClosed` រស់នៅ ២ ឯកសារ
- ទទឹងរបាលើទូរស័ព្ទតូច — ចន្លោះដែលរបាលាក់បង្កើត
- 🔴 អ្នកយាមលុយដែល *មើលទៅដូច* អ្នកយាម តែចាប់អ្វីមិនបាន
- ជាន់ទី ៥ ៖ លំដាប់ចៃដន្យ (fuzz) — ជាន់ដែលសេណារីយ៉ូដៃមើលមិនឃើញ
- 🔴 ចន្លោះឯកសារ ៖ env ថ្មីមានតែ *ជួរតារាង* គ្មាន *របៀបប្រើ*
- 🔴 អ្នកយាមឯកសារ ៖ គ្មានអ្នកណាពិនិត្យថាឯកសារត្រូវនឹងកូដ

### [ZoeW 2.31.8] — 2026-09-09 · 📊 អេក្រង់អះអាង «គ្មានទិន្នន័យ» ខណៈការពិតគឺ «មិនទាន់មកដល់»
L3855–4028 · `money-reality-check` · `empty-state-truth-test` · `registry-orphan-list-test` · `redact-dump` · `registry-orphan-list` · `revenue-fuzz-test` · `phone-suggest-test` · `zto-budget-test`

### [ZoeW 2.31.7] — 2026-09-09 · 📊 អេក្រង់ស្ថិតិរាយ `$0.00` ជា «ចំណូល» ខណៈវាស់មិនបាន
L4029–4113 · `connection-recovery-test` · `collected-value-fuzz-test` · `trash-modal-test` · `monthly-ledger-agreement-test` · `stats-measurable-gate-test` · `listener-pending-key-test` · `monthly-report-test`

### [ZoeW 2.31.6] — 2026-09-09 · 📊 ស្ថិតិ ៣ ខែ បង្ហាញ «ចំណូល (យករួច)» តិចជាងការពិត
L4114–4174 · `code-duplication-test` · `stats-screen-agreement-test` · `monthly-report-test`

### [ZTO Cookie Sync helper] — 2026-09-09 · ចាប់ Cookie វិញភ្លាមក្រោយ Login
L4175–4206 · `version-bump-scope`

### [ZoeW 2.31.5] — 2026-09-09 · 🩺 បង្ហាញការបន្តអាយុ Cookie របស់ ZTO
L4207–4266 · `health-check-test`

### [ZoeW 2.31.4] — 2026-09-08 · សោការងារដែលជាប់ក្រោមបណ្តាញព្យួរ
L4267–4354 · `late-commit-test` · `db-stall-guard-test` · `locker-claim-guard-test` · `lookup-prefetch-test` · `partial-pickup-cleanup-test` · `stale-clear-claim-test` · `stall-lock-release-test` · `emu/crud-rules-flow`

### [ZoeW 2.31.3] — 2026-09-08 · Snap pause និងចលនាម៉ឺនុយ (...)
L4355–4372

### [ZoeW 2.31.2] — 2026-09-08 · Cookie ក្រោយ Sync និងម៉ឺនុយប្រវត្តិ
L4373–4397

### [ZoeW 2.31.1 / ZoeKeyGen 2.19.21] — 2026-09-08 · លុយ · Restore · បណ្តាញ · Secret · ZTO
L4398–4441

### [ZoeW 2.31.0 / ZoeKeyGen 2.19.20] — 2026-09-08 · 🗑️ ស្កេនដកកញ្ចប់ · 🔔 Toast និយាយតាម commit ពិត
L4442–4501 · `setup-link-logout-test` · `scan-remove-mode-test` · `toast-action-truth-test` · `panel-motion-test` · `history-patch-retry-test` · `lookup-failure-identity-test` · `toast-truth-test`

### [2.30.10] — 2026-09-08 · 💰 បិទចន្លោះ ledger · 🔐 សម្អាត cache key · ⚙️ CI ពិត
L4502–4577 · `zto-cookie-sync-test` · `hang-guard` · `ledger-failed-apply-revert-test` · `checker-coverage` · `sw-cache-key-test`
- កែកំហុសសំខាន់ — កញ្ចប់បានរក្សាទុក តែស្ថិតិប្រាក់អាចខ្វះ ឬបូកស្ទួន
- ច្បាប់ Delete/Remove/Restore/cleanup ដែលបានផ្ទៀងផ្ទាត់ឡើងវិញ

### [2.30.9] — 2026-09-07 · 📖 គាំទ្រ Netlify Pretty URL `/guide` · 📱 សម្រួលអក្សរតារាងតូច
L4578–4616 · `sw-cache-key-test` · `user-guide-test` · `semantic-ui-color-test`
- កែកំហុស — ចុចលេខកំណែហើយត្រឡប់ទៅ Login/App វិញ

### [2.30.8] — 2026-09-07 · 📖 Service Worker បើកសៀវភៅណែនាំត្រឹមត្រូវ
L4617–4645 · `sw-cache-key-test` · `user-guide-test`

### [2.30.7] — 2026-09-07 · 🎨 ពណ៌ប៊ូតុងតាមអត្ថន័យ · 📖 សៀវភៅណែនាំក្នុង App
L4646–4687 · `checker-coverage` · `user-guide-test` · `semantic-ui-color-test`
- ផ្លាស់ប្តូរ — ពណ៌សកម្មភាព និងស្ថានភាពទឹកប្រាក់មិនច្រឡំគ្នា

### [2.30.6] — 2026-09-06 · 🖥️ modal រីកតាមទំហំអេក្រង់ស្វ័យប្រវត្តិ · ©️ កម្មសិទ្ធិក្នុង App
L4688–4754
- ផ្លាស់ប្តូរ — 🖥️ modal ២៦/២៧ ជាប់ទទឹងទូរស័ព្ទលើកុំព្យូទ័រ
- បន្ថែម — ©️ សេចក្តីជូនដំណឹងកម្មសិទ្ធិក្នុងរបា Slide

### [2.30.5] — 2026-09-06 · 🩺 health check រាយ ✅ លើ Cookie ZTO ដែលផុតកំណត់
L4755–4825 · `health-check-test`
- កែកំហុស — 🩺 «ការវិនិច្ឆ័យដែលនិយាយមិនពិត» ក្នុង **ទិសផ្ទុយ**

### [2.30.4] — 2026-09-06 · 💰 ledger ខែឃ្លាតពីផលបូកថ្ងៃ · 🔌 Cookie ZTO ត្រូវលុបដោយការអានដែលធ្លាក់
L4826–4950 · `ledger-failed-apply-revert-test` · `monthly-ledger-agreement-test` · `revenue-rules-clamp-test` · `revenue-fuzz-test` · `zto-budget-test`
- កែកំហុសទី ១ — 💰 ledger ខែ ឃ្លាតពីផលបូក ledger ថ្ងៃ
- កែកំហុសទី ២ — 🔌 «អានឡើងវិញមិនបាន» ≠ «Cookie បាត់» (ZTO Lookup)

### [2.30.3] — 2026-09-06 · 💰 ការដកវិញក្រោយការសរសេរ ledger ដែលធ្លាក់ ➜ ចំណូលកើតឡើងពីអាកាសធាតុ
L4951–5014 · `ledger-failed-apply-revert-test` · `money-guardian-test`

### [មិនឡើងកំណែ] — 2026-09-05 · 🛡️ បាច់ mutation ផ្លូវលុយ ➜ អ្នកយាមថ្មី ២
L5015–5096 · `version-bump-scope` · `stats-collected-truth-test` · `item-money-integrity-test` · `monthly-report-test`
- អ្នកយាមថ្មី `stats-collected-truth-test.js` (browser ពិត)

### [2.30.2] — 2026-09-05 · 🔍 detector រចនាសម្ព័ន្ធ ➜ រូបមន្តលុយ ១១ កន្លែង ➜ ១
L5097–5308 · `code-duplication-test` · `concurrent-scan-test` · `policy-test` · `partial-pickup-cleanup-test` · `item-money-integrity-test` · `revenue-fuzz-test` · `monthly-report-test`
- ⛔ ការជាន់គ្នាដែល **រកឃើញ តែមិនរួបរួម** (ACCEPTED ជាមួយហេតុផល)
- 🔬 ការផ្ទៀងផ្ទាត់ជ្រៅបំផុត (សំណើទទូចរបស់ម្ចាស់គម្រោង · 2026-09-05)
- ⛔ បៃតងក្លែងក្លាយ ៣ ដែលចាប់បាន **ក្នុងឧបករណ៍វាស់ខ្លួនឯង**
- 🛡️ អ្នកយាមថ្មី `item-money-integrity-test.js` (សំណើម្ចាស់គម្រោង)

### [2.30.1] — 2026-09-05 · ⚙️ រួបរួមកូដជាន់គ្នា + checker ថ្មី `code-duplication-test`
L5309–5474 · `late-commit-test` · `shared-fns` · `money-guardian-test` · `code-duplication-test` · `price-edit-abort-test` · `connection-recovery-test` · `panel-motion-test` · `concurrent-scan-test` · `revenue-rules-clamp-test` · `emu/ledger-revert-emu-test`
- ផ្លាស់ប្តូរ — ⛔ គ្មានមុខងារថ្មី គ្មានការប្តូរឥរិយាបថដែលចង់បាន
- ការផ្ទៀងផ្ទាត់ផលប៉ះពាល់ (ជំហានទី ៤ ៖ ឥរិយាបថ មុន ធៀប ក្រោយ)
- ⛔ «អក្សរដូចគ្នា តែមុខងារខុសគ្នា» — សំណួររបស់ម្ចាស់គម្រោង (2026-09-05)
- 🔍 ការផ្ទៀងផ្ទាត់ **កន្លែងម្តងៗ** — ១៨ កន្លែងហៅ (សំណើម្ចាស់គម្រោង)

### [2.30.0] — 2026-09-05 · 💵 «ចំណូល» ក្លាយជាតម្លៃកញ្ចប់ដែល **យករួច**
L5475–5507

### [2.29.0] — 2026-09-05 · 📈 របាយការណ៍អាជីវកម្មប្រចាំខែ · 🔴 គែម CSS ដែលស្លាប់ស្ងាត់
L5508–5607 · `export-cells-test` · `css-classes` · `css-var-test` · `layout-check` · `html-sink-escaping` · `pickup-ledger-test` · `css-media-override` · `monthly-report-test`
- បន្ថែម ៖ 📈 របាយការណ៍អាជីវកម្មប្រចាំខែ (ប៊ូតុង `(...)`)
- 🔴 កំហុសពិត (កំណែ 2.28.0) ៖ `var(--border)` ដែលមិនដែលមាន

### [2.28.2] — 2026-09-04 · 🔔 កំហុសមានស្លាក ➜ ការជូនដំណឹងសរសេរកើត
L5608–5660 · `money-guardian-test` · `version-bump-scope` · `sentry-load-race-test`

### [2.28.1] — 2026-09-04 · 🔴 ជួរ ZTO រាយ ❌ ខុស · 🏷️ កំណែ Apps Script
L5661–5756 · `health-check-test` · `google-sheets-cache-test`
- 🔴 កំហុសពិត ៖ «Server ឆ្លើយ HTTP undefined» លើ Cookie ដែលដំណើរការ
- ⛔⛔ ហេតុអ្វី checker ៦៣ assertion **មិនចាប់បាន**
- កែបន្ថែម ២ (រកឃើញដោយការផ្ទៀងផ្ទាត់ផលប៉ះពាល់ ក្រោយកែ)

### [2.28.0] — 2026-09-04 · 🩺 ប៊ូតុងពិនិត្យសុខភាពប្រព័ន្ធ
L5757–5809 · `css-classes` · `health-check-test` · `html-sink-escaping` · `dom-hygiene` · `clock-hygiene`
- ⛔ ច្បាប់រចនា ៤ (ហេតុអ្វីវាមិនមែនត្រឹមតារាងស្ថានភាព)

### [ឧបករណ៍] — 2026-09-04 · 🔴 ការធ្លាក់ក្លែងក្លាយ ៖ `emu/*` ចែក namespace ថេរ
L5810–5902 · `zto-cookie-sync-test` · `checker-coverage` · `html-sink-escaping`
- 🔴 កំហុសទី ២ ដែលរកឃើញផ្លូវនេះ ៖ ការអះអាងដែល *ធ្លាក់មិនបាន*

### [ឧបករណ៍] — 2026-09-04 · 🛡️ Backup ស្វ័យប្រវត្តិលើ GitHub (អ៊ិនគ្រីប)
L5903–5997 · `version-bump-scope` · `firebase-backup-test`
- កែកំហុស (រកឃើញដោយការអានឡើងវិញបែបប្រឆាំង មុន commit)

### [2.27.3] — 2026-09-04 · 🔴 Lookup ពី Google Sheet ស្លាប់ដោយ Header ផ្ទាល់ខ្លួន
L5998–6038

### [2.27.2] — 2026-09-04 · ⚡ ការត្រៀម ZTO លែងខកខានពេលកំពុងស្កេន
L6039–6075 · `state-hygiene`

### [2.27.1] — 2026-09-04 · 🔴 PIN ដោះសោ Lookup មិនដើរ · Keyboard លោតកាត់ការស្វែងរក
L6076–6166 · `zto-cookie-sync-test` · `ui-flow-test` · `lookup-prefetch-test` · `zto-cookie-store-test` · `clock-hygiene`
- ស្ថេរភាព · ល្បឿន (ZTO Lookup និងឧបករណ៍ Cookie)

### [2.27.0] — 2026-09-04 · 🔴 ស្ថិតិយក ៖ រាប់តាម **barcode** ជំនួសការបូក/ដកលេខ
L6167–6241 · `pickup-reset-test` · `late-commit-test` · `money-guardian-test` · `pickup-ledger-test` · `pickup-barcode-identity-test` · `revenue-rules-clamp-test`
- កែកំហុស (ស្ថិតិយក — ការផ្លាស់ប្តូររចនាសម្ព័ន្ធ)

### [2.26.2] — 2026-09-04 · 🔴 ស្ថិតិយក ៖ ផ្លូវ reconcile (ថ្នាក់ដដែលជាលើកទី ៣)
L6242–6269 · `late-commit-test` · `money-guardian-test` · `pickup-ledger-test` · `revenue-rules-clamp-test`

### [2.26.1] — 2026-09-04 · 🔴 ស្ថិតិយកកើតឡើងពីអាកាសធាតុ
L6270–6299 · `money-guardian-test` · `revenue-rules-clamp-test`

### [2.26.0] — 2026-09-03 · 🔴 ចំណូលកើតឡើងពីអាកាសធាតុ (កំហុសលុយ) · ⚡ ZTO ត្រៀមពេលត្រឡប់មក App
L6300–6347 · `revenue-fuzz-test` · `ledger-clamp-symmetry-test` · `emu/ledger-revert-emu-test`

### [2.25.9] — 2026-09-03 · 🔴 barcode ជាប់អន្ទាក់ក្រោយភ្ជាប់បណ្តាញឡើងវិញ · ⚡ ZTO លឿនលើកញ្ចប់មិនស្គាល់
L6348–6440 · `registry-release-test`

### [2.25.8] — 2026-09-03 · ⛔ ការសម្អាតស្វ័យប្រវត្តិងាប់ស្ងាត់ៗ · ZTO លើសពិដាន Netlify
L6441–6499 · `db-stall-guard-test` · `write-stall-guard-test` · `zto-budget-test` · `emu/crud-rules-flow`

### [2.25.7] — 2026-09-03 · ⛔ លុយឡើងខណៈតម្លៃកញ្ចប់មិនប្រែ · ZTO លឿន និងស្ថិតជាង
L6500–6555 · `price-edit-abort-test` · `zto-budget-test`

### [2.25.6] — 2026-09-03 · ⛔ កញ្ចប់បាត់ស្ងាត់ៗពេលបណ្តាញយឺត · ZTO លឿនជាងមុន
L6556–6604 · `late-commit-test` · `lookup-prefetch-test` · `zto-cookie-store-test`

### [2.25.5] — 2026-09-02 · ⛔ ការថយក្រោយពិតលើលុយ ៖ ចំណូលថ្ងៃលោតឡើងវិញ
L6605–6671 · `registry-release-test` · `revenue-rules-clamp-test`

### [2.25.4] — 2026-09-02 · ⛔ កំហុសលុយ ៖ barcode ស្ទួន ➜ លុយបូកស្ទួន
L6672–6706 · `duplicate-money-test` · `duplicate-scan-test`

### [2.25.3] — 2026-09-02 · ជុំ Deep Audit ៖ ជួរ Lookup កំព្រា · ថវិកាពេល ZTO
L6707–6760 · `zto-cookie-sync-test` · `zto-proxy-test` · `lookup-burst-test` · `monotonic-gate-test`

### [គ្មានការឡើងកំណែ] — 2026-09-02ច · Cookie ចូល Blobs **ដែល Function អានឃើញ**
L6761–6813 · `zto-cookie-sync-test` · `zto-cookie-store-test`

### [គ្មានការឡើងកំណែ] — 2026-09-02ង · ការផ្ទៀងផ្ទាត់ Cookie ត្រូវប្រាប់មូលហេតុពិត
L6814–6859 · `zto-cookie-sync-test` · `zto-proxy-test`

### [គ្មានការឡើងកំណែ] — 2026-09-02ឃ · កែផ្លូវងាប់របស់ `--auto` និង jar Cookie ពិត
L6860–6926 · `zto-cookie-sync-test` · `zto-cookie-store-test`

### [គ្មានការឡើងកំណែ] — 2026-09-02គ · រៀបចំឯកសារឡើងវិញ (README ជា «របៀបប្រើ»)
L6927–6977 · `zto-proxy-test`

### [គ្មានការឡើងកំណែ] — 2026-09-02ខ · Cookie ZTO ៖ ចុចតិចជាង · ផ្ទៀងផ្ទាត់ខ្លួនឯង · តាំងម៉ោង
L6978–7031 · `zto-cookie-sync-test` · `zto-cookie-store-test`

### [គ្មានការឡើងកំណែ] — 2026-09-02 · ប្តូរ Cookie ZTO ដោយ **គ្មាន redeploy** (Netlify Blobs)
L7032–7111 · `zto-cookie-sync-test` · `version-bump-scope` · `zto-proxy-test` · `zto-cookie-store-test`

### [គ្មានការឡើងកំណែ] — 2026-09-01 · Windows helper ប្តូរ Cookie ZTO ដោយមិនប្រើ DevTools
L7112–7160 · `zto-cookie-sync-test`

### [2.25.2] — 2026-09-01 · ការស្កេនលឿនលែងបាត់ការបំពេញស្វ័យប្រវត្តិ
L7161–7230 · `lookup-burst-test` · `monotonic-gate-test`

### [គ្មានការឡើងកំណែ] — 2026-09-01 · ប្តូរ Cookie ZTO ដោយចុច ១ ដង
L7231–7304 · `version-bump-scope`

### [ZoeW 2.25.1 · ZoeKeyGen 2.19.16] — 2026-09-01 · ជុំ Deep Audit ៖ អត្តសញ្ញាណកំហុស ZTO បាត់ · ការចងភ្ជាប់ស្លាកច្បាប់សម្អាត
L7305–7387 · `returned-trash-retention-test` · `zto-proxy-test` · `trash-modal-test` · `policy-test` · `partial-pickup-cleanup-test` · `lookup-failure-identity-test`
- ឧបករណ៍ ៖ ⛔ ស្លាកធុងសំរាម ↔ ថេរ ឥឡូវចងភ្ជាប់គ្នា
- កែកំហុស ៖ ⛔ សារបរាជ័យរបស់ ZTO Lookup មិននិយាយការពិត
- ល្បឿន ៖ ការស្កេនលែងជាប់ ៤០ វិនាទីលើតំណដែលព្យួរ
- ល្បឿន ៖ cooldown បន្ទាប់ពីបរាជ័យ ថយពី ៣០ ➜ ៦ វិនាទី សម្រាប់បញ្ហាបណ្តោះអាសន្ន

### [ZoeW 2.25.0] — 2026-09-01 · ZTO Lookup លឿននិងស្ថិតស្ថេរ · ដក Auto-login ចេញ
L7388–7499 · `zto-proxy-test`
- ផ្លាស់ប្តូរ ៖ ⛔ ដក ZTO Auto-login ចេញទាំងស្រុង
- បន្ថែម ៖ ត្រៀមសម្រាប់ **API ផ្លូវការ** របស់ ZTO (មិនកែកូដ)

### [ZoeW 2.24.7] — 2026-09-01 · ការចូល ZTO តាម Proxy (ឧ. IP កម្ពុជា)
L7500–7536

### [ZoeW 2.24.6] — 2026-08-31 · ការ login មិនត្រូវលើសពិដានពេលរបស់ Netlify
L7537–7580 · `zto-proxy-test`

### [ZoeW 2.24.5] — 2026-08-31 · ZTO login ៖ ស្វែងរកទម្រង់គ្រប់ frame
L7581–7622

### [ZoeW 2.24.4] — 2026-08-31 · ZTO login ៖ សារកំហុសប្រាប់ជំហាន · ប៊ូតុងសាកល្បង
L7623–7713 · `zto-proxy-test`
- កែលម្អ ៖ សារកំហុសរបស់ ZTO login ប្រាប់ថាជាប់ជំហានណា
- កែកំហុស ៖ ZTO ប្រាប់ «មិនទាន់ចូល» ដោយឆ្លើយ URL របស់ OAuth2 IdP
- កែកំហុស ៖ cookie មុនចូល ត្រូវបានរក្សាទុកជា session

### [ZoeW 2.24.3] — 2026-08-31 · នាំចូល CSV ៖ លេខ 0 នាំមុខរបស់លេខទូរស័ព្ទលែងបាត់
L7714–7755 · `sheet-import-test`

### [ZoeW 2.24.2] — 2026-08-31 · ជួសជុល ZTO Auto-login ៖ HTTP 503 «ZTO session store is unavailable»
L7756–7812 · `zto-proxy-test`

### [ZoeW 2.24.1] — 2026-08-31 · ZTO Argus Auto-login
L7813–7857 · `zto-proxy-test`

### [ZoeW 2.24.0] — 2026-08-31 · expired ២ថ្ងៃ · ZTO auth status · Deep Audit
L7858–7904 · `returned-trash-retention-test` · `firebase-backup-test`

### [ZoeW 2.23.6] — 2026-08-31 · បំពេញស្ថានភាព ZTO និងធ្វើឱ្យ Audit ត្រូវនឹងកូដពិត
L7905–7928 · `dom-hygiene` · `clock-hygiene`

### [ZoeW 2.23.5 · ZoeKeyGen 2.19.15] — 2026-08-31 · Retry ZTO ពិត · race fence · SheetJS security
L7929–7989 · `lookup-freshness-test` · `dependency-security-test` · `function-surface-test` · `scan-engine-test`

### [ZoeW 2.23.4 · ZoeKeyGen 2.19.14] — 2026-08-30 · ZTO លឿន · ស្ថានភាព Lookup · `.info/*` attach race
L7990–8036

### [ZoeW 2.23.3 · ZoeKeyGen 2.19.13] — 2026-08-30 · Deep Audit បណ្តាញ · Race · Secret · Service Worker
L8037–8089 · `periodic-network-guard-test` · `sw-abort-propagation-test` · `lookup-config-secret-test` · `lookup-prefetch-test` · `checker-coverage` · `connection-recovery-test` · `zto-proxy-test`

### [ZoeW 2.23.2 · ZoeKeyGen 2.19.12] — 2026-08-29 · listener `.info/*` ដែលងាប់តែឯង · រូបរាងប្រអប់
L8090–8154 · `shared-fns` · `connection-recovery-test` · `layout-check`

### [ZoeW 2.23.1] — 2026-08-29 · តំណ «ភ្ជាប់តែស្លាប់» លែងធ្វើឲ្យមុខងារងាប់ស្ងាត់ៗ
L8155–8221 · `export-cells-test` · `db-stall-guard-test`
- មូលហេតុពិត ១ ៖ ការហៅ Firebase ដែលព្យួរ (វាស់បាន មិនមែនអានកូដ)

### [ZoeW 2.23.0] — 2026-08-29 · នាំចូលរួច ➜ ទិន្នន័យអតិថិជនមកភ្លាម
L8222–8296 · `lookup-freshness-test` · `google-sheets-cache-test` · `lookup-prefetch-test`

### [ឧបករណ៍] — 2026-08-29 · ជុំ deep audit ៖ listener ដែលកកកុញ · ការបដិសេធ promise
L8297–8337 · `checker-coverage` · `version-bump-scope` · `listener-leak-test`

### [2.22.5] — 2026-08-28 · ជុំ deep audit ៖ storage ដែលត្រូវបិទ · កាមេរ៉ាដែលអវត្តមាន
L8338–8434 · `camera-resume-test` · `storage-guard` · `storage-blocked-boot-test`
- កែកំហុស — App ដាច់ទាំងស្រុងពេល browser បិទ site data

### [2.22.4] — 2026-08-28 · ជុំ deep audit ៖ ការរង់ចាំគ្មានពិដាន · មាត្រដ្ឋានថេប្លេត
L8435–8570 · `stall-guard-test` · `gesture-test` · `app-lock-test` · `lookup-prefetch-test` · `layout-check` · `phone-search-swipe-test` · `panel-motion-test` · `ios-panel-glide-test` · `sheet-import-test` · `revenue-fuzz-test` · `fluid-type-focus-test`
- កែកំហុស — App លែងជាប់អស់កល្បលើបណ្តាញ «ភ្ជាប់តែស្លាប់»
- កែកំហុស — របា «មានកំណែថ្មី» លែងគូរពីលើសោ និងប្រអប់
- ផ្លាស់ប្តូរ — មាត្រដ្ឋានអក្សរលើថេប្លេត (ZoeW)

### [2.22.3] — 2026-08-28 · សម្រួលការបង្ហាញជួរប្រវត្តិ និងប្រអប់បញ្ជីអីវ៉ាន់
L8571–8623

### [2.22.2] — 2026-08-28 · សម្រួលរូបរាងប្រអប់ (modal) ទាំងអស់
L8624–8665 · `animation-cost`

### [2.22.1] — 2026-08-28 · ចាក់សោពេល **ត្រឡប់ចូល App វិញ** មិនត្រឹមពេលបើកថ្មី
L8666–8744 · `app-lock-test` · `history-patch-retry-test` · `biometric-unlock-test` · `clock-hygiene`
- ⛔ អ្វីដែល **មិន** ចាក់សោ — ការចាកចេញដោយចេតនាពីក្នុង App

### [2.22.0] — 2026-08-28 · ចាក់សោ App ពេលបើក (PIN ឬក្រយៅដៃ/មុខ)
L8745–8810 · `app-lock-test` · `sdk-offline-boot-test`

### [2.21.0] — 2026-08-28 · បញ្ចូល ZoeImport ចូល ZoeW ៖ «នាំចូល Excel ទៅ Sheet» ក្នុងម៉ឺនុយការកំណត់
L8811–8906 · `layout-check` · `network-timeout-test` · `toast-truth-test` · `monotonic-gate-test` · `sheet-import-test` · `fluid-type-focus-test` · `clock-hygiene`
- បន្ថែម — 📥 «នាំចូល Excel ទៅ Sheet» ក្នុងម៉ឺនុយ ⚙️ ការកំណត់

### [2.20.8] — 2026-08-28 · ជុំ deep audit ៖ listener ដែលងាប់តែឯង · ការលាក់ secret ដែលរអិលកាត់ · ឧបករណ៍ audit ដែលបំផ្លាញខ្លួនឯង
L8907–9042 · `csp-lazy-resource-test` · `secret-hygiene` · `checker-coverage` · `connection-recovery-test` · `listener-pending-key-test` · `toast-truth-test` · `exit-code-integrity`
- កែកំហុស ១ — 🔴 listener ដែលងាប់ **តែឯង** ត្រូវប្រកាសថាជាសះស្បើយដោយ **បងប្អូន** របស់វា
- កែកំហុស ២ — 🔴 ការលាក់ secret **រអិលកាត់ស្ងាត់ៗ** លើវត្ថុដែលសរសេរជាន់មិនបាន
- ឧបករណ៍ audit ១ — ⛔⛔ `exit-code-integrity.js` អាចទុក checker **ពុល** ក្នុង repo
- ឧបករណ៍ audit ២ — ⛔ checker ២ នៅ bind port ថេរ លើ `0.0.0.0`

### [2.20.7] — 2026-08-28 · ជុំ deep audit ZoeW ៖ នាឡិកាថយក្រោយ លែងធ្វើឲ្យ App ជាប់ · ការសម្អាតលែងបំផ្លាញ
L9043–9150 · `boot-runtime` · `secret-hygiene` · `layout-check` · `setup-link-browser-test` · `cleanup-clock-guard-test` · `monotonic-gate-test` · `field-shape-test` · `fluid-type-focus-test` · `emu/crud-rules-flow`
- កែកំហុស ១ — ⛔ នាឡិកាទូរស័ព្ទថយក្រោយ ធ្វើឲ្យ **ការស្តារបណ្តាញជាប់សោជាអចិន្ត្រៃយ៍**
- កែកំហុស ២ — ⛔ ការសម្អាតដែលបំផ្លាញ រត់ដោយនាឡិកាខុស ក្រោយបណ្តាញដាច់
- សុវត្ថិភាព — ការលាក់ secret ៖ អ្នកបំបែក `:` · `Bearer` · JWT

### [2.20.6] — 2026-08-27 · Key រឹងមាំ ៖ ការប្តូរម៉ោង លែង reset ការ Activate បាន
L9151–9224 · `license-clock-trust-test` · `license-grace-test` · `license-clock-rollback-test`
- បន្ថែម — ថ្ងៃផុតកំណត់ជាកម្មសិទ្ធិរបស់ database

### [2.20.5] — 2026-08-27 · ការសម្អាតលែងបំផ្លាញដោយនាឡិកាខុស · ប្រតិទិនកម្ពុជា
L9225–9287 · `pickup-reset-test` · `restore-marker-hygiene-test` · `partial-pickup-cleanup-test` · `khmer-timezone-test` · `cleanup-clock-guard-test`

### [2.20.4] — 2026-08-27 · ជុំ deep audit ZoeW — នាឡិកា License · ការលេច secret · ការ Reconfig ដែលបាត់
L9288–9368 · `license-clock-trust-test` · `secret-hygiene` · `connection-recovery-test` · `license-grace-test`

### [2.20.3] — 2026-08-27 · ជុំ deep audit — ឧបករណ៍ដែលបៃតងក្លែងក្លាយ · ស្ថានភាពតំណ ZoeImport
L9369–9460 · `network-timeout-test` · `exit-code-integrity`

### [2.20.2] — 2026-08-27 · ការសម្គាល់ការខលមិនបាត់ · ការស្កេនលឿនវិញក្រោយតារាងធ្លាក់
L9461–9528 · `lookup-prefetch-test` · `history-patch-retry-test` · `network-pressure-test`

### [2.20.1] — 2026-08-27 · ជុំ deep audit ៖ ការស្តារបណ្តាញ · License · ការការពារដែលងាប់
L9529–9644 · `secret-hygiene` · `sw-revalidate-pressure-test` · `checker-coverage` · `connection-recovery-test` · `version-bump-scope` · `license-grace-test` · `listener-pending-key-test` · `toast-truth-test` · `clock-hygiene` · `emu/crud-rules-flow`


## 🐛 ផ្នែក ២ — ប្រវត្តិកំហុស និងលេខដែលវាស់បាន (សម័យ vanilla)

L9645–9646

### 2026-09-18 · Deep Audit ជុំ 2.37.3 — «សំណុំបៃតង» ត្រូវវាស់ដោយឧបករណ៍ *ក្រៅ* សំណុំ
L9647–9762 · `stall-guard-test` · `money-guardian-test` · `registry-release-test` · `app-lock-test` · `sw-abort-propagation-test` · `secret-hygiene` · `sw-revalidate-pressure-test` · `connection-recovery-test` · `sw-cache-failure-test` · `sw-cache-key-test` · `doc-scope-test` · `user-guide-test` · `zto-sync-banner-test`
- ១. Mutation testing ឯករាជ្យ ៖ mutation ១២ ➜ រស់រាន ១
- ២. ថ្នាក់ដែលរស់រាន ៖ **checker ចាក់សោ helper ខណៈកំហុសរស់នៅ *ស្នាមភ្ជាប់***
- ៣. បញ្ជីពាក្យសម្ងាត់ ២ មិនស៊ីគ្នា (រកឃើញដោយ probe ឯករាជ្យ)
- ៤. ឯកសារ ៖ កាតាឡុក `emu/*` ចាស់ · សៀវភៅខ្វះផ្ទៃដែល ship រួច
- ៥. អ្វីដែលវាស់ តែ **មិន** រកឃើញអ្វី (កុំវាស់ឡើងវិញដោយគ្មានហេតុផលថ្មី)

### 2026-09-18 · ការសរសេរ ៤ ដងដាច់ពីគ្នា ➜ ការរំខានពាក់កណ្តាលលុបកញ្ចប់
L9763–9874 · `money-reality-check` · `clock-basis-test` · `ledger-count-integrity-test` · `cleanup-interrupt-atomicity-test`
- អ្នកយាមដែលមានស្រាប់ ចាប់បាន ៤ បន្ថែម (សំណុំពេញលេញ)

### 2026-09-15 (ជុំទី ៣) · កុងតាក់ដែល **គ្មានទិសបិទ** — អ្នកប្រើចាប់បាន មិនមែនឧបករណ៍
L9875–9993 · `app-lock-test`

### 2026-09-15 (ជុំទី ២) · ច្បាប់ដែលមានអ្នកយាមត្រឹម **App ១** ក្នុងចំណោម ២
L9994–10101 · `connection-recovery-test` · `keygen-session-security-test` · `loop-termination-test`
- កំហុសពិត ៖ ZoeKeyGen បោះ config ថ្មីចោលស្ងាត់ៗ
- ការកែ (⛔ ពង្រីកឧបករណ៍ដើម មិនមែន checker ថ្មី — ច្បាប់ ១២)
- ការផ្ទៀងផ្ទាត់ផលប៉ះពាល់ (ជំហានទី ៤ ៖ ឥរិយាបថ មុន/ក្រោយ)
- ការបោសផ្ទៃ (បច្ចេកទេស ច) — អ្វីដែលវាស់ តែ **មិន** រកឃើញអ្វី
- ការពង្រឹងទី ២ ៖ `loop-termination-test` ➜ App ទាំង ២

### 2026-09-13 (ជុំទី ២) · «អ្នកយាមកូដ» មិនអាចវាស់ **ស្នាមភ្ជាប់ដែលគ្មាន transaction**
L10102–10170 · `money-reality-check` · `money-reality-test` · `redact-dump` · `doc-scope-test`

### 2026-09-13 · ឯកសារ — «ការអះអាងជាលេខ» ជាកាលបរិច្ឆេទផុតកំណត់ ដូចបញ្ជីរឹងក្នុង checker
L10171–10244 · `money-reality-check` · `health-check-test` · `doc-scope-test` · `emu/ns`

### 2026-09-13 · ZoeW `2.34.3` — បិទ cleanup race ដែលនៅសល់ពី PR #222
L10245–10271 · `daily-collected-test` · `emu/restore-mutation-emu-test`

### 2026-09-12–13 · ZoeW `2.34.2` / ZoeKeyGen `2.19.23` — Audit callback និង body ដែលមកយឺត
L10272–10327 · `periodic-network-guard-test` · `boot-runtime` · `keygen-session-security-test` · `toast-action-truth-test` · `boot-animation-test` · `firebase-backup-test` · `daily-collected-test`

### 2026-09-12 — ចន្លោះរវាង state ក្នុងសតិ, server និង callback យឺត
L10328–10351 · `connection-recovery-test` · `history-patch-retry-test` · `daily-collected-test`

### ឧបករណ៍ audit — 2026-09-12 · ការផ្ទៀងផ្ទាត់មុនលុបឯកសាររង់ចាំ
L10352–10368 · `money-reality-test` · `wiring` · `checker-coverage` · `keygen-session-security-test` · `repository-file-coverage` · `firebase-backup-test` · `repository-contract-test` · `emu/crud-rules-flow`

### 2.33.4 — 2026-09-12 · **«ចាស់» មិនមែនជា «ផុតកំណត់» — ការប៉ាន់ស្មានក្លាយជាការវាស់**
L10369–10444 · `zto-list-sync-test`
- ⛔ សំណើនេះកែ *ការប៉ាន់ស្មាន* ដែល 2.33.3 ដាក់ចូល

### 2.33.3 — 2026-09-12 · **កាលបរិច្ឆេទតាមថ្ងៃស្កេន ZTO — និងច្រកទ្វារ ៨ ថ្ងៃដែលវាបើក**
L10445–10528 · `zto-list-sync-test` · `trash-modal-test` · `concurrent-scan-test`
- ⛔ ច្បាប់ដែលសំណើនេះ **ដក** ចេញ — និងហេតុផលដែលវាធ្លាប់មាន
- 🔴 ផលប៉ះពាល់ដែលការអានកូដមិនបានបង្ហាញ ៖ **តម្រងលំនាំដើមជា «ថ្ងៃនេះ»**
- ✅ អ្នកយាមដែល **ចាប់បានភ្លាម** (ឧបករណ៍ដែលមានស្រាប់)
- 📌 មេរៀនឧបករណ៍ ៖ កុំសាងទិន្នន័យតេស្តដោយ helper ដែលអ្នកកំពុងវាស់

### 2.33.2 — 2026-09-11 · **ផ្លូវ ២ ធ្វើឲ្យ App ប្រើបាន តែ ១ ប៉ុណ្ណោះ arm ច្រកទ្វារ**
L10529–10609 · `hang-guard` · `periodic-network-guard-test` · `checker-coverage` · `toast-truth-test` · `exit-code-integrity`
- ⛔ ការកែនេះបំបែក checker ២ — ហើយទាំង ២ ជា *មេរៀន* មិនមែនការរំខាន

### 2.33.1 — 2026-09-11 · «ការព្យួរ ≠ ការធ្លាក់» វិលមកតាមទ្វារ **ថ្មី**
L10610–10696 · `zto-list-sync-test` · `doc-scope-test` · `user-guide-test`
- ថ្នាក់ទី ២ ៖ **បញ្ជីរឹងក្នុង checker ជាកាលបរិច្ឆេទផុតកំណត់** (វិលមក)

### 2.33.0 — 2026-09-11 · ផ្លូវទី ២ ឆ្ពោះទៅ ZTO ៖ អ្វីដែលការវាស់បង្រៀន
L10697–10751 · `code-duplication-test` · `css-classes` · `state-hygiene` · `html-sink-escaping` · `dom-hygiene`
- អ្វីដែលការស្រាវជ្រាវ (ជុំ 2026-09-11 · ឯកសារផែនការ) វាស់រួច
- `tools/audit-tools/zto-list-sync-test.js` — លទ្ធផលដែលវាស់បាន
- ⛔ ចំណុចដែលច្បាប់ដែលមានស្រាប់បង្ខំ (កុំ «សម្រួល» ពួកវា)

### 2.32.1 — 2026-09-11 · 🔴 ផ្ទៃថ្មីដែលកើត *ក្រោយ* ច្បាប់ មិនដែលត្រូវបោសសំអាត
L10752–10841 · `empty-state-truth-test` · `zto-sync-banner-test`
- កំហុស ១ — ផ្លូវបង្ហាញ ZTO មានប្រភព ២ តែច្រកទ្វារ ០
- កំហុស ២ — ជួរបោសអត់ឃ្លាន (ថ្នាក់ «មុខងារដេកលក់ស្ងាត់ៗ»)

### 2.31.14 — 2026-09-10 · 🔴 ឧបករណ៍ថ្មីរបស់ជុំមុន ជាកន្លែងលាក់ខ្លួនរបស់ជុំបន្ទាប់
L10842–10915 · `code-duplication-test` · `clock-basis-test`
- បច្ចេកទេស ៖ សួរទិសបញ្ច្រាសរបស់ **អ្នកយាមដែលទើបសាង**
- 🔴 មេរៀន ៖ ថ្នាក់ដដែលវិលមកតាមទ្វារ **ទី ៣** ➜ សួរអំពី *មូលដ្ឋាន* មិនមែន *កន្លែង*
- ⚠️ mutation ដែលរស់រាន ហើយជា **ព័ត៌មានស្មោះត្រង់**
- 🔴 មេរៀន ៖ ក្រោយសាងអ្នកយាម **ជំហានបន្ទាប់គឺរាយផ្ទៃ មិនមែន commit**

### 2.31.7ខ — 2026-09-09 · 🔴 ហេតុអ្វីថ្នាក់លុយ *បង្ហាញ* វិលមករាល់ជុំ — និងការបញ្ឈប់វា
L10916–11031 · `collected-value-fuzz-test` · `trash-modal-test` · `monthly-ledger-agreement-test` · `revenue-fuzz-test` · `monthly-report-test`
- ភស្តុតាង ៖ វា **ចាប់បានកំហុសទាំង ២ ជុំចុងក្រោយ**
- 🔴 ការបោសសំអាតបន្ត ៖ «តើផ្ទៃលុយ *ណាទៀត* គ្មានលំដាប់ចៃដន្យ?»
- ការកែ ៖ ⛔ **ពង្រីកឧបករណ៍ដើម ៣** (ច្បាប់ ១២ — មិនសាង checker ថ្មី)

### 2.31.7 — 2026-09-09 · ច្រកទ្វារ «វាស់បាន» គ្របតែ *ម្ខាង* នៃការដក
L11032–11098 · `stats-measurable-gate-test` · `listener-pending-key-test`

### 2.31.6 — 2026-09-09 · «ចំណូល (យករួច)» ៖ រូបមន្តដដែល តែ *កម្រិតបូក* ខុសគ្នា
L11099–11217 · `code-duplication-test` · `stats-screen-agreement-test` · `revenue-fuzz-test` · `monthly-report-test`

### 2026-09-09 — helper Windows ចាប់ Cookie មិនបាន ទាល់តែស្កេនកញ្ចប់
L11218–11279 · `zto-cookie-capture-test` · `zto-cookie-sync-test`

### 2.31.4 — 2026-09-08 · សោការងារដែលឈរខាងក្រោយការសរសេរធុងសំរាមដែលព្យួរ
L11280–11446 · `late-commit-test` · `db-stall-guard-test` · `locker-claim-guard-test` · `partial-pickup-cleanup-test` · `write-stall-guard-test` · `stale-clear-claim-test` · `stall-lock-release-test` · `emu/crud-rules-flow`
- កំហុសទី ៤ ៖ `clearClaim` ដែលងាប់ ជាអន្ទាក់ស្ថាពរ
- កំហុសទី ៣ ៖ ការកំណត់ Locker ជាន់នឹង «លុបទាំងអស់»

### 2.31.3 — 2026-09-08 · ម្ចាស់ Snap pause និងចលនាម៉ឺនុយ
L11447–11500 · `setup-link-logout-test` · `panel-snap-ownership-test` · `ios-panel-glide-test` · `history-menu-dismiss-test`

### 2.31.2 — 2026-09-08 · Cookie ក្រោយ Sync និងម៉ឺនុយដែលជាប់ពេលអូស
L11501–11569 · `ios-panel-glide-test` · `zto-cookie-session-test`

### 2.31.1 / 2.19.21 — 2026-09-08 · Deep Audit លើកូដពិត និងការប្រណាំងពិត
L11570–11697 · `zto-network-boundaries-test` · `registry-release-test` · `secret-hygiene` · `policy-test` · `listener-pending-key-test` · `license-record-race-test` · `emu/restore-mutation-emu-test` · `emu/crud-rules-flow`

### 2.31.0 / 2.19.20 — 2026-09-08 · 🔴 Toast success មុន durable commit
L11698–11725 · `toast-action-truth-test` · `history-patch-retry-test` · `toast-truth-test`

### 2.31.0 — 2026-09-08 · 🟠 Modal ZTO ប្រាប់ workflow Cookie ចាស់
L11726–11740 · `lookup-failure-identity-test`

### 2.30.10 — 2026-09-08 · 🔴 Business record និង money ledger មិនមែន atomic
L11741–11784 · `late-commit-test` · `ledger-failed-apply-revert-test` · `concurrent-scan-test` · `partial-pickup-cleanup-test`

### 2.30.10 / 2.19.19 — 2026-09-08 · 🔴 Static query ជាប់ cache និង guide cache ត្រូវ poison
L11785–11807 · `stall-guard-test` · `sw-cache-failure-test` · `sw-cache-key-test`

### tools — 2026-09-08 · 🟠 ZTO helper រាយ cookie ដែលបានរំលងពី capture ចាស់
L11808–11816 · `zto-cookie-sync-test`

### audit — 2026-09-08 · 🔴 Meta-checker ខ្លួនឯងលើសពិដាន ហើយ CI ខាងក្រោយត្រូវ skip
L11817–11829 · `hang-guard` · `checker-coverage`

### 2.30.9 — 2026-09-07 · 🔴 Netlify បម្លែង `guide.html` ទៅ `/guide`
L11830–11848 · `sw-cache-key-test` · `user-guide-test`

### 2.30.8 — 2026-09-07 · 🔴 Service Worker បង្វែរ `guide.html` ទៅ App shell
L11849–11878 · `sw-cache-key-test` · `user-guide-test`

### 2.30.7 — 2026-09-07 · 🔴 ពណ៌សកម្មភាពផ្ទុយគ្នា និងទឹកប្រាក់គ្មានន័យច្បាស់
L11879–11904 · `checker-coverage` · `user-guide-test` · `semantic-ui-color-test`

### 2.30.3 — 2026-09-06 · 🔴 ការដកវិញក្រោយការអនុវត្តដែល *មិនដែលចុះដល់ server*
L11905–11986 · `ledger-failed-apply-revert-test` · `price-edit-abort-test` · `revenue-rules-clamp-test` · `ledger-clamp-symmetry-test` · `emu/ledger-revert-emu-test`
- អ្នកយាមថ្មី ៖ `ledger-failed-apply-revert-test.js`

### 2.30.0 — 2026-09-05 · 🔴 «ចំណូល» ដែលរាប់កញ្ចប់ដែលអតិថិជនមិនទាន់យក
L11987–12063 · `layout-check` · `monthly-report-test`

### 2.29.0 — 2026-09-05 · 🔴 `var(--border)` ដែលមិនដែលមាន ➜ គែម CSS ស្លាប់ស្ងាត់
L12064–12116 · `css-classes` · `health-check-test` · `css-var-test` · `layout-check` · `css-media-override`

### 2.27.1 — 2026-09-04 · 🔴 ស្ថានភាពរបស់ប្រអប់ ត្រូវលុបដោយប្រអប់ **ផ្សេង**
L12117–12150 · `ui-flow-test` · `lookup-prefetch-test`

### 2.27.1 — 2026-09-04 · Keyboard មិនត្រូវលោតកាត់ការស្វែងរក (សំណើអ្នកប្រើ)
L12151–12177

### 2.27.3 — 2026-09-04 · 🔴 Header ផ្ទាល់ខ្លួន ➜ preflight ➜ Apps Script ស្លាប់
L12178–12222 · `lookup-prefetch-test`

### 2.27.2 — 2026-09-04 · ⚡ ZTO ៖ ការត្រៀមដែលបោះបង់ស្ងាត់ពេលរវល់
L12223–12268 · `lookup-freshness-test` · `lookup-prefetch-test`

### 2.27.1 — 2026-09-04 · ⚡ ZTO ៖ ការអាន Blobs ឈរលើផ្លូវឆ្លើយតប
L12269–12312 · `zto-cookie-store-test`

### 2.27.1 — 2026-09-04 · ZTO ៖ Cookie ដែលបន្តអាយុ ត្រូវបោះចោលដោយ**ពិដានល្បឿន**
L12313–12329 · `zto-cookie-store-test`

### 2.27.1 — 2026-09-04 · ឧបករណ៍ Cookie ៖ បណ្តាញដាច់មួយភ្លែត = ចាប់ Cookie ឡើងវិញទាំងអស់
L12330–12347 · `zto-cookie-sync-test`

### 2.27.0 — 2026-09-04 · 🔴 ស្ថិតិយក ៖ **លេខគ្មានអត្តសញ្ញាណ** — ដំណោះស្រាយតាមរចនាសម្ព័ន្ធ
L12348–12457 · `money-guardian-test` · `pickup-ledger-test` · `pickup-barcode-identity-test` · `revenue-rules-clamp-test` · `revenue-fuzz-test` · `emu/crud-rules-flow`

### 2.26.2 — 2026-09-04 · 🔴 ស្ថិតិយក ៖ ផ្លូវ **reconcile** — ថ្នាក់ដដែលជាលើកទី ៣
L12458–12539 · `late-commit-test` · `pickup-ledger-test` · `revenue-fuzz-test`
- ⛔⛔ មេរៀនធំបំផុត ៖ អថេរដែល «ពិតជានិច្ច» មិនអាចជាសញ្ញាបានទេ
- ⚠️ មេរៀន ៖ «កែថ្នាក់មួយ» មិនចប់ត្រឹមកន្លែងដែលធ្លាក់
- 📌 ការវាស់ដែលបញ្ជាក់ថា sandbox រត់កូដ ship ពិត

### 2.26.1 — 2026-09-04 · 🔴 ស្ថិតិយក ៖ ថ្នាក់ 2.26.0 ដែលនៅសល់ក្នុងផ្នែកមួយទៀត
L12540–12630 · `money-guardian-test` · `checker-coverage` · `revenue-rules-clamp-test`
- ⚠️ មេរៀន ១ ៖ ការកែថ្នាក់មួយ ត្រូវសួរ «តើផ្នែកណាទៀតមានរូបរាងដដែល?»
- ⚠️ មេរៀន ២ ៖ «equivalent mutant» ជាការវាស់នៃថ្ងៃនោះ មិនមែនអចិន្ត្រៃយ៍
- 📌 ការសម្រេចរចនាដែលពិចារណារួច — កុំប្តូរដោយគ្មានការវាស់
- 📋 អ្វីដែលជុំនេះវាស់ តែ **មិនបានរកឃើញអ្វី** (កុំសាងឡើងវិញ)

### ✅ 2026-09-03 · ការផ្ទៀងផ្ទាត់ 2.26.0 លើ Firebase ពិត — ដោយម្ចាស់គម្រោង
L12631–12673 · `emu/ledger-revert-emu-test`
- តេស្ត ១ — វដ្តកែតម្លៃ (ការត្រួតពិនិត្យការថយក្រោយ)
- តេស្ត ២–៤ — ផ្លូវលុយ និងស្ថិតិយកខណៈបណ្តាញធ្លាក់
- 🔴 តេស្ត ៥ — ការបង្កើតកំហុសពិតឡើងវិញ (ឧបករណ៍ ២)

### 2026-09-03 · ⛔⛔ root `netlify.toml` របស់ bot — config ដែលគ្មាន checker ណាមើល
L12674–12758 · `netlify-config-scope-test` · `checker-coverage` · `exit-code-integrity`

### 2.26.0ខ — 2026-09-03 · ⛔ «សំណុំបៃតង» មិនមែនភស្តុតាង — វាស់ភាពងងឹតរបស់ checker
L12759–12808 · `money-guardian-test` · `compensation-order` · `policy-test` · `emu/ledger-revert-emu-test`
- ការវាស់ ៖ mutation «ដកផ្លូវដកវិញនៃ ledger ចេញ»
- ចម្លើយចំពោះ «កូដកែហើយ ខុសឬត្រូវ» — វាស់លើ server ពិត

### 2.26.0 — 2026-09-03 · 🔴🔴 ការ clamp ត្រឹម 0 បង្កើតចំណូលពីអាកាសធាតុ
L12809–12879 · `revenue-fuzz-test` · `ledger-clamp-symmetry-test`

### 2.25.8 — 2026-09-03 · ⛔⛔ `SKIP` ដែលអ្នកវាស់រាប់ជា `PASS` ➜ CI ក្រហម
L12880–12916 · `emu/crud-rules-flow`

### 2.25.8 — 2026-09-03 · ⛔ ការសរសេរដែលព្យួរ *ខាងក្រោយ helper*
L12917–12952 · `db-stall-guard-test` · `partial-pickup-cleanup-test`

### 2.25.8 — 2026-09-03 · ⛔ ថវិកា ZTO លើសពិដាន ១០ វិ. របស់ Netlify
L12953–12979 · `zto-budget-test`

### 2.25.7 — 2026-09-03 · ⛔ transaction ដែល **បោះបង់** ➜ លុយឡើងដោយស្ងាត់
L12980–13030 · `ui-flow-test` · `price-edit-abort-test`

### 2.25.7 — 2026-09-03 · ⛔ ថវិកាពេលរបស់ ZTO Function មិនគ្របដណ្តប់ handler
L13031–13077 · `zto-proxy-test` · `zto-cookie-store-test` · `zto-budget-test`

### 2.25.6 — 2026-09-03 · ការ commit យឺតក្រោយពិដាន ➜ កញ្ចប់បាត់ស្ងាត់ៗ
L13078–13113 · `late-commit-test`

### ធនធានខាងក្រៅ និង service worker — READ BEFORE ADDING ANY CDN
L13114–13228 · `sw-install-integrity-test` · `sw-revalidate-pressure-test` · `network-timeout-test` · `sw-shell-latency-test` · `scan-engine-test` · `offline-shell-test`

### សម្របតាមគុណភាពតំណ — `linkIsFrugal()` — កំណែ 2.17.4
L13229–13279 · `adaptive-link-test` · `sw-revalidate-pressure-test`
- ⛔ ផ្លូវ cache-miss របស់ `sw.js` ត្រូវនៅ **គ្មានពេលកំណត់** — កំណែ 2.17.5
- ⛔ ការការពារ «inspect element» ពង្រឹងមិនបានទេ — កុំព្យាយាម

### ការលាក់ secret មុនផ្ញើទៅ Sentry ត្រូវ **ដើរលើ event ទាំងមូល** — កំណែ 2.17.4
L13280–13392 · `shared-fns` · `secret-hygiene` · `connection-recovery-test`

### ⛔ ធនធានដែលផ្ទុក **យឺត** ក៏ត្រូវឆ្លងកាត់ CSP ដែរ — កំណែ 2.19.1
L13393–13449 · `csp-lazy-resource-test` · `export-cells-test` · `network-timeout-test` · `csp-enforced-test` · `fluid-type-focus-test`

### Toast និងស្លាកស្ថានភាព ត្រូវនិយាយការពិត — កំណែ 2.19.0
L13450–13627 · `shared-fns` · `css-classes` · `state-hygiene` · `connection-recovery-test` · `sw-cache-key-test` · `toast-truth-test` · `offline-shell-test`
- Toast ដែល «រស់» — realtime តាមរយៈ DOM មិនមែន module state
- ⛔ «ភ្ជាប់រួច» ក៏មិនដូច «គេនៅចូលប្រព័ន្ធ» ដែរ — កំណែ 2.19.2
- ស្លាកស្ថានភាព ត្រូវប្តូរពណ៌ — កំហុស **CSS សុទ្ធ**

### ចលនាពេលបើក App (boot) — កំណែ 2.14.0
L13628–13647 · `layout-check` · `boot-animation-test`

### មាត្រដ្ឋានអក្សរ `--fs-unit` និងសញ្ញាផ្តោត — កំណែ 2.15.0 · 2.16.0
L13648–13710 · `layout-check` · `network-timeout-test` · `fluid-type-focus-test`

### ទម្រង់បង្ហាញលើអេក្រង់ធំ — កំណែ 2.16.0
L13711–13743 · `layout-check`

### ទម្រង់ឆ្លាតតាមឧបករណ៍ — កំណែ 2.17.0
L13744–13781 · `css-media-override` · `fluid-type-focus-test`

### ជុំ deep audit 2.20.1 — លេខដែលវាស់បាន
L13782–13872 · `version-bump-scope`
- ១. ការស្តារ listener ត្រូវកាត់ផ្តាច់ដោយការសួរស្ទួន
- ២. License ត្រូវលុបដោយនាឡិកាឧបករណ៍ដែលមិនអាចទុកចិត្តបាន
- ៤. Service worker ៖ កន្លែងធ្វើឲ្យសំបកស្រស់លេចធ្លាយ
- ៥. ការលាក់ secret ៖ តម្លៃដែលមិនមែនជាខ្សែអក្សរ
- ៧. ចន្លោះក្នុងឧបករណ៍ខ្លួនវា — `version-bump-scope.js`

### ថ្នាក់កំហុសដែលបានដោះស្រាយរួច — កុំធ្វើឡើងវិញ
L13873–13996 · `barcode-shape-test` · `gesture-test` · `camera-resume-test` · `compensation-order` · `sdk-offline-boot-test` · `page-nav-test` · `state-hygiene` · `slow-write-test` · `inline-handler-xss-test` · `connection-recovery-test` · `stale-write` · `phone-search-swipe-test` · `animation-cost` · `sdk-surface` · `sentry-load-race-test` · `sw-cache-key-test` · `trash-modal-test` · `layout-thrash` · `raw-read-shape-test` · `network-timeout-test` · `network-pressure-test` · `dom-hygiene` · `csp-enforced-test` · `sw-shell-latency-test` · `scan-engine-test` · `offline-shell-test`

### ⛔ Cookie ចូល Blobs តែគ្មាននរណាអាន — បច្ច័យ `site:` (2026-09-02ច)
L13997–14032 · `zto-cookie-sync-test` · `zto-cookie-store-test`

### ⛔ ប្រវត្តិ ZTO Auto-login (កំណែ 2.24.2 ➜ 2.24.7) — **ដកចេញរួចក្នុង 2.25.0**
L14033–14234 · `hang-guard` · `zto-proxy-test`
- ⛔ ការ login មិនត្រូវលើសពិដានពេលរបស់ Netlify (កំណែ 2.24.6)
- ⛔ ZTO login ៖ ទម្រង់អាចនៅក្នុង iframe (កំណែ 2.24.5)
- ⛔ ZTO login ៖ cookie មិនមែនជាភស្តុតាងនៃការចូល (កំណែ 2.24.4)
- ⛔ Netlify Blobs ៖ Lambda-signature function ត្រូវហៅ `connectLambda(event)` (កំណែ 2.24.2)

### ជុំ 2.25.1 — ស្លាកធុងសំរាម និងអត្តសញ្ញាណនៃការបរាជ័យ ZTO (2026-09-01)
L14235–14289 · `zto-proxy-test` · `trash-modal-test` · `lookup-failure-identity-test`
- ⛔ ស្លាក ↔ ថេរ ៖ ការចងភ្ជាប់ដែលបាត់ — និង **ថ្ងៃលំដាប់ ≠ រយៈពេល**
- ⛔ អត្តសញ្ញាណនៃការបរាជ័យ មិនរស់រានពីការព្យាយាមឡើងវិញ

### ជុំ 2.25.2 — ការការពារដែល **បោះបង់ស្ងាត់** ៖ ការស្កេនលឿនបាត់កញ្ចប់
L14290–14317 · `lookup-burst-test` · `lookup-failure-identity-test` · `network-pressure-test`

### 2026-09-02 — Cookie ZTO ត្រូវការ redeploy រាល់ដង (Netlify Blobs)
L14318–14364 · `version-bump-scope` · `zto-cookie-store-test`

### 2026-09-02ខ — ចុចច្រើនពេក · គ្មានភស្តុតាង · គ្មានស្វ័យប្រវត្តិ
L14365–14400 · `zto-cookie-sync-test` · `zto-cookie-store-test`
- របៀបស្វ័យប្រវត្តិដែលបើក browser ដោយមិនដឹងស្ថានភាព

### 2026-09-03 — ⚡ សាលក្រម «រកមិនឃើញ» របស់ ZTO មិនចូល cache · ឯកសារកែសម្រួលចាស់
L14401–14526 · `late-commit-test` · `db-stall-guard-test` · `registry-release-test` · `connection-recovery-test` · `zto-negative-cache-test` · `history-patch-retry-test` · `listener-pending-key-test` · `write-stall-guard-test`
- អ្វីដែលបានផ្ទៀងផ្ទាត់ថា **ត្រឹមត្រូវ** (ដោយឧបករណ៍ឯករាជ្យ មិនមែនដោយ checker)
- ⚡ ចន្លោះល្បឿនដែលរកឃើញ ៖ `notFound` មិនចូល cache
- 🔴 ឯកសារកែសម្រួលចាស់ = ការណែនាំឲ្យបង្កើតកំហុសឡើងវិញ
- ការវាស់ដែល **បដិសេធសម្មតិកម្ម** — កុំសាងឡើងវិញ
- 🔴 កំហុសទី ២ របស់ជុំនេះ ៖ ជួរដោះ registry គ្មានច្រកចេញទី ២ (កំណែ 2.25.9)


## 📦 ផ្នែក ៣ — កំណែមុន 2.20.0 (បណ្ណសារ)

L14527–14533

### [2.20.0] — 2026-08-27 · ប៊ូតុង Reset ចំនួន «យករួច» តាមតម្រងថ្ងៃ
L14534–14592 · `pickup-reset-test`

### [ឧបករណ៍] — 2026-08-27 · checker ដែលព្យួរ ➜ CI ដួលទាំងមូល
L14593–14654 · `hang-guard` · `sw-install-integrity-test` · `inline-handler-xss-test` · `sw-revalidate-pressure-test` · `checker-coverage` · `sw-cache-key-test` · `sw-shell-latency-test` · `offline-shell-test`

### [2.19.5] — 2026-08-27 · ជួសជុលលេខថ្ងៃចាស់ដោយសុវត្ថិភាព
L14655–14707

### [2.19.4] — 2026-08-27 · ចំនួន «អតិថិជនយក» ជាប់គាំងពេលបើកកញ្ចប់វិញ
L14708–14788 · `ui-flow-test` · `version-bump-scope` · `pickup-ledger-test` · `concurrent-scan-test`

### [2.19.3] — 2026-08-26 · ស្តារពីការដាច់បណ្តាញឲ្យ **ដើរបានពិត**
L14789–14941 · `compensation-order` · `state-hygiene` · `secret-hygiene` · `storage-guard` · `checker-coverage` · `connection-recovery-test` · `license-grace-test` · `stale-write` · `html-sink-escaping` · `animation-cost` · `css-media-override` · `sw-cache-failure-test` · `comments` · `dom-hygiene` · `scan-engine-test`
- ⛔⛔ មូលហេតុឫសគល់៖ ឧបករណ៍ audit ខ្លួនវាបៃតងក្លែងក្លាយ
- កែកំហុសបន្ថែម (ជុំសួរ «មានអ្វីមិនទាន់កែទៀតទេ?»)

### [2.19.2] — 2026-08-26 · វគ្គ ៤ ម៉ោងផុតកំណត់ ➜ toast ត្រូវនិយាយការពិត
L14942–15009 · `toast-truth-test`

### [2.19.1] — 2026-08-26 · Export Excel ដើរវិញ — SheetJS ចូលមកក្នុង repo
L15010–15080 · `csp-lazy-resource-test` · `export-cells-test` · `network-timeout-test` · `csp-enforced-test` · `fluid-type-focus-test`

### [2.19.0] — 2026-08-26 · Toast និងស្លាកស្ថានភាព ត្រូវនិយាយការពិត realtime
L15081–15177 · `auth-recovery-test` · `connection-recovery-test` · `toast-truth-test`

### [2.18.0] — 2026-08-26 · ធុងសំរាមរក្សាទុក ៣០ ថ្ងៃ · ដោះ deadlock ៣ ខាង
L15178–15264 · `perf-check` · `connection-recovery-test` · `restore-marker-hygiene-test` · `trash-modal-test` · `restore-finalization-fence-test` · `clear-history-finalization-fence-test` · `emu/restore-deadlock-test`

### [2.17.5] — 2026-08-26 · បិទចន្លោះដែលនៅសល់ពីជុំ 2.17.4
L15265–15328 · `adaptive-link-test` · `secret-hygiene` · `restore-marker-hygiene-test`
- ការសម្រេចដែលកត់ទុក — **កុំ «កែ» វានៅជុំក្រោយ**

### [2.17.4] — 2026-08-26 · ស្ថេរភាពបណ្តាញ · ការលាក់ secret ជ្រៅ · សម្របតាមតំណ
L15329–15407 · `adaptive-link-test` · `secret-hygiene` · `license-grace-test` · `license-network-pressure-test` · `network-timeout-test` · `network-pressure-test` · `fluid-type-focus-test`

### [ឧបករណ៍] — 2026-08-26 · នាឡិកា និងជម្រៅ fuzz
L15408–15441 · `revenue-fuzz-test` · `clock-hygiene`

### [ឧបករណ៍] — 2026-08-26 · CI ស្វ័យប្រវត្តិ
L15442–15468 · `payload-schema` · `restore-marker-hygiene-test` · `rules-duplicate-keys` · `emu/crud-rules-flow`

### [2.17.3] — 2026-08-26
L15469–15524 · `payload-schema` · `restore-marker-hygiene-test` · `emu/crud-rules-flow`

### [2.17.2] — 2026-08-26
L15525–15574 · `policy-test` · `partial-pickup-cleanup-test`

### [2.17.1] — 2026-08-25
L15575–15639 · `sdk-offline-boot-test` · `connection-recovery-test` · `html-sink-escaping` · `sdk-surface` · `trash-modal-test` · `network-timeout-test`

### [2.17.0] — 2026-08-25 · ZoeImport [1.2.1]
L15640–15712 · `setup-link-logout-test` · `trash-modal-test` · `policy-test`

### [2.16.0] — 2026-08-25 · ZoeImport [1.2.0]
L15713–15768 · `layout-check` · `fluid-type-focus-test`
- បន្ថែម — ZoeKeyGen មានទម្រង់បង្ហាញឆ្លាតតាមទំហំអេក្រង់
- កែកំហុស — `style.display` ក្នុង JS សរសេរជាន់ layout របស់ CSS
- ផ្លាស់ប្តូរ — មាត្រដ្ឋានអក្សរតែមួយគ្រប់ App និងជំហាន desktop
- កែកំហុស — `font-size` ថេរ **៤៣ កន្លែង** ដែលរអិលចេញពីមាត្រដ្ឋាន

### [2.15.0] — 2026-08-25
L15769–15806 · `fluid-type-focus-test`
- កែកំហុស — សញ្ញាផ្តោត (focus) សម្រាប់អ្នកប្រើក្តារចុច

### ZoeImport [1.1.0] — 2026-08-25
L15807–15852 · `layout-check` · `boot-animation-test`
- ផ្លាស់ប្តូរ — ទម្រង់បង្ហាញឆ្លាតតាមទំហំអេក្រង់

### ទម្លាប់គម្រោងថ្មី — សម្អាត comment ពេលចប់ការងារ (2026-08-25)
L15853–15872 · `comments`

### README សរសេរឡើងវិញ (2026-08-25)
L15873–15884

### [2.14.0] — 2026-08-25
L15885–16008 · `sw-revalidate-pressure-test` · `connection-recovery-test` · `boot-animation-test`
- ល្បឿន — App លែងឈរនៅអេក្រង់ស ពេល CDN ខាងក្រៅមិនឆ្លើយ
- កែកំហុស — ការស្តារទិន្នន័យលែងបង្កើតរលកសំណើពេលបណ្ដាញរញ្ជួយ
- កែកំហុស — Service Worker លែងស៊ីកូតាការតភ្ជាប់អស់
- ផ្លាស់ប្តូរ — ចំណុចស្ថានភាពលែងប្រាប់ថា «ក្រៅបណ្ដាញ» ខណៈកំពុងភ្ជាប់

### [2.13.0] — 2026-08-25
L16009–16071 · `wiring` · `inline-handler-xss-test` · `connection-recovery-test` · `csp-enforced-test` · `reconnect-ladder-test`
- សុវត្ថិភាព — Browser លែងអនុញ្ញាតឲ្យកូដដែលចាក់ចូល HTML រត់បានទៀតទេ
- ឧបករណ៍ audit — ២ ថ្មី (ការត្រួតពិនិត្យ ៦៩ ➜ ៧១)

### [2.12.1] — 2026-08-25
L16072–16148 · `inline-handler-xss-test` · `network-timeout-test` · `network-pressure-test` · `sw-shell-latency-test`
- កែកំហុស — សំណើកកកុញពេលបណ្ដាញ «ភ្ជាប់តែស្លាប់»
- កែកំហុស — ZoeKeyGen ៖ សំណើពិនិត្យសិទ្ធិ admin ដែល**បោះបង់មិនកើត**
- ឧបករណ៍ audit — ៣ ថ្មី (ការត្រួតពិនិត្យ ៦៦ ➜ ៦៩)

### [2.12.0] — 2026-08-25
L16149–16197 · `firebase-config-paste-test`
- បន្ថែម — ស្គាល់ទម្រង់ដែល Firebase Console ផ្តល់ឲ្យ

### ឧបករណ៍ដាច់ដោយឡែក — `ZoeImport` + `zto-import` (2026-08-25)
L16198–16301
- បន្ថែម — នាំចូល Excel របស់ ZTO ចូល Sheet ដោយស្វ័យប្រវត្តិ

### [2.11.6] — 2026-08-24
L16302–16374 · `shared-fns` · `connection-recovery-test` · `license-grace-test` · `sw-cache-key-test` · `network-timeout-test`
- កែកំហុស — តារាងកកស្ងាត់ៗ ខណៈចំណុចស្ថានភាពនៅបៃតង
- កែកំហុស — ការផ្ទៀងផ្ទាត់ Activation Key អាចព្យួររហូត

### [2.11.5] — 2026-08-24
L16375–16423 · `slow-write-test` · `sentry-load-race-test`
- កែកំហុស — ការរក្សាទុកដែលធ្លាក់ លុបការងារឧបករណ៍ផ្សេងចេញពីអេក្រង់

### [2.11.4] — 2026-08-24
L16424–16494 · `sw-install-integrity-test` · `ios-panel-glide-test` · `network-timeout-test`
- កែកំហុស — ចលនាផ្ទាំងប្រវត្តិលើ iOS (រាយការណ៍ដោយអ្នកប្រើ)

### [2.11.3] — 2026-08-24
L16495–16539 · `gesture-test` · `phone-search-swipe-test`

### [2.11.2] — 2026-08-24
L16540–16573 · `panel-motion-test`

### [2.11.1] — 2026-08-24
L16574–16599 · `gesture-test` · `panel-motion-test`

### [2.11.0] — 2026-08-24
L16600–16636 · `gesture-test` · `panel-motion-test`

### [2.10.0] — 2026-08-24
L16637–16690 · `scan-engine-test` · `offline-shell-test`

### [2.9.0] — 2026-08-24
L16691–16737 · `gesture-test` · `phone-search-swipe-test` · `panel-motion-test`

### [2.8.5] — 2026-08-24
L16738–16775 · `layout-thrash`

### [2.8.4] — 2026-08-24
L16776–16792 · `gesture-test`

### [2.8.3] — 2026-08-24
L16793–16813 · `gesture-test`

### [2.8.2] — 2026-08-24
L16814–16885 · `gesture-test` · `version-check` · `boot-runtime` · `phone-search-swipe-test` · `policy-test` · `offline-shell-test`
- កែកំហុស — តារាងប្រវត្តិលោតឡើងក្រោយ pull-to-refresh លើ iOS
- ផ្លាស់ប្តូរ — pull-to-refresh មិនដណ្ដើមការរមូរធម្មតា

### [2.8.1] — 2026-08-23
L16886–16938 · `gesture-test`
- កែកំហុស — របា Tab បាំងគែមកាតលើ iPhone (កែ *ការវាស់* មិនកែ layout)

### [2.7.0] — 2026-08-23
L16939–16983 · `gesture-test` · `phone-search-swipe-test`
- ផ្លាស់ប្តូរ — គ្មានចន្លោះទទេនៅបាតអេក្រង់ទៀតទេ
- បន្ថែម — ទំព័រ «បញ្ចូលទិន្នន័យ» ហូតឡើងចុះដូចប្រវត្តិដែរ

### [2.6.1] — 2026-08-23
L16984–17015 · `offline-shell-test`

### [2.6.0] — 2026-08-23
L17016–17060
- កែកំហុស — ស្កេនមិនកើតពេលបណ្តាញខ្សោយ ឬ CDN ដាច់ (សំខាន់)

### [2.5.0] — 2026-08-23
L17061–17141 · `gesture-test` · `page-nav-test` · `scan-engine-test`
- កែកំហុស — ចុច Tab «បញ្ចូលទិន្នន័យ» រួច **រមូរមិនកើត** (សំខាន់)
- ផ្លាស់ប្តូរ — របា Tab លែងបាំងកាតប្រវត្តិទៀតទេ

### [2.4.0] — 2026-08-23
L17142–17233 · `setup-link-logout-test` · `gesture-test` · `camera-resume-test` · `animation-cost` · `scan-engine-test`

### [2.3.1] — 2026-08-23
L17234–17268

### [2.3.0] — 2026-08-23
L17269–17316

### [2.2.1] — 2026-08-23
L17317–17348 · `gesture-test`

### [2.2.0] — 2026-08-22
L17349–17394

### [2.1.1] — 2026-08-22
L17395–17451 · `perf-check`

### [2.1.0] — 2026-08-22
L17452–17466

### [2.0.2] — 2026-08-22
L17467–17476

### [2.0.1] — 2026-08-22
L17477–17485

### [2.0.0] — 2026-08-22
L17486–17499

### [1.0.4] និងមុននេះ — 2026-08-21 ដល់ 2026-08-22
L17500–17515


## 📦 ផ្នែក ៤ — អត្ថបទដែលដកចេញពី `CLAUDE.md` (2026-09-03 · បណ្ណសារ)

L17516–17525

### ⛔ របៀបអានឧបសម្ព័ន្ធនេះ
L17526–17538

### ផ្នែកបច្ចេកទេសតាមកំណែ (បន្ទាត់ ៣២០–៣១៩១ នៃ CLAUDE.md ចាស់)
L17539–20414 · `pickup-reset-test` · `stall-guard-test` · `csp-lazy-resource-test` · `export-cells-test` · `late-commit-test` · `zto-cookie-sync-test` · `db-stall-guard-test` · `duplicate-money-test` · `shared-fns` · `license-clock-trust-test` · `registry-release-test` · `lookup-freshness-test` · `app-lock-test` · `state-hygiene` · `secret-hygiene` · `storage-guard` · `google-sheets-cache-test` · `slow-write-test` · `inline-handler-xss-test` · `lookup-prefetch-test` · `checker-coverage` · `connection-recovery-test` · `version-bump-scope` · `license-grace-test` · `zto-negative-cache-test` · `layout-check` · `html-sink-escaping` · `pickup-ledger-test` · `css-media-override` · `restore-marker-hygiene-test` · `duplicate-scan-test` · `zto-proxy-test` · `trash-modal-test` · `policy-test` · `lookup-burst-test` · `history-patch-retry-test` · `listener-leak-test` · `partial-pickup-cleanup-test` · `lookup-failure-identity-test` · `license-clock-rollback-test` · `khmer-timezone-test` · `listener-pending-key-test` · `raw-read-shape-test` · `storage-blocked-boot-test` · `write-stall-guard-test` · `network-pressure-test` · `cleanup-clock-guard-test` · `toast-truth-test` · `sw-shell-latency-test` · `monotonic-gate-test` · `revenue-rules-clamp-test` · `zto-cookie-store-test` · `sheet-import-test` · `offline-shell-test` · `revenue-fuzz-test` · `ledger-clamp-symmetry-test` · `zto-budget-test` · `fluid-type-focus-test` · `exit-code-integrity` · `clock-hygiene` · `emu/crud-rules-flow` · `emu/ledger-revert-emu-test`
- ⛔ ស្ថិតិ «យក» ៖ អតិថិជន និងកញ្ចប់ ត្រូវរាប់លើ **មូលដ្ឋានតែមួយ** — កំណែ 2.19.4
- ⛔ ចាក់សោ App ពេលបើក **និងពេលត្រឡប់មកវិញ** — កំណែ 2.22.0 · 2.22.1
- ⛔ នាំចូលរួច ➜ ទិន្នន័យអតិថិជនត្រូវមកភ្លាម — កំណែ 2.23.0
- ⛔ «នាំចូល Excel ទៅ Sheet» ក្នុង ZoeW — កំណែ 2.21.0
- ⛔ Reset ស្ថិតិ «យក» ៖ node ត្រូវ **នៅមាន** ជាមួយ `0` — កំណែ 2.20.0
- ⛔ «មិនអាចផ្ទៀងផ្ទាត់» ≠ «ខុស» — ច្បាប់ដែលអនុវត្តលើ **គ្រប់អ័ក្ស**
- ⛔ ការសម្អាតដែលបំផ្លាញ ត្រូវការនាឡិកាដែលមកពី server (កំណែ 2.20.5)
- ⛔ ពិដានល្បឿនត្រូវរស់រានពីនាឡិកាដែលថយក្រោយ (កំណែ 2.20.7)
- ⛔ ប្រតិទិនអាជីវកម្មជា `Asia/Phnom_Penh` មិនមែនតំបន់ម៉ោងឧបករណ៍ (កំណែ 2.20.5)
- ⛔ ម៉ោងមិនអាចថយក្រោយបានទេ — Key រឹងមាំនឹងការប្តូរនាឡិកា (កំណែ 2.20.6)
- ⛔ ទង់ «នាឡិកា sync រួច» ត្រូវបើកតែដោយតម្លៃពី server ពិត (កំណែ 2.20.4)
- ⛔ Config ថ្មីដែលមកដល់កណ្តាលការផ្ទុក SDK មិនត្រូវបាត់ (កំណែ 2.20.4)
- ⛔ អ្នកតាមដានវឌ្ឍនភាព មិនត្រូវលេបភស្តុតាងរបស់ខ្លួន (កំណែ 2.20.1)
- ⛔ listener ដែលងាប់ **តែឯង** មិនត្រូវប្រកាសជាសះស្បើយដោយបងប្អូន (កំណែ 2.20.8)
- ⛔ ការលាក់ secret ត្រូវរស់រានលើវត្ថុដែលសរសេរជាន់មិនបាន (កំណែ 2.20.8)
- ⛔⛔ ការពុលរបស់ `exit-code-integrity.js` ត្រូវធ្វើលើ **ឯកសារស្រមោល** (កំណែ 2.20.8)
- ⛔ checker ត្រូវ bind port ចៃដន្យ លើ 127.0.0.1 (កំណែ 2.20.8)
- ⛔ កូនសោដែលសួរ ត្រូវជាកូនសោដែលដាក់ចូល (កំណែ 2.20.1)
- ⛔ ការដាច់បណ្តាញ ≠ ការបរាជ័យ — ការសរសេរត្រូវរស់រាន (កំណែ 2.20.2)
- ⛔ ការទាញតារាងជាមុន ៖ ព្យាយាមវិញលឿន តែកុំជាន់ការស្កេន (កំណែ 2.20.2)
- ⛔ redaction ៖ ចន្លោះ ៣ ដែលបិទក្នុងកំណែ 2.20.3
- ⛔ redaction ត្រូវលាក់តាម **ឈ្មោះកូនសោវត្ថុ** ដែរ មិនមែនតែក្នុងខ្សែអក្សរ
- ⛔ ការរង់ចាំគ្មានពិដាន ➜ App ជាប់ស្ងាត់ៗ (កំណែ 2.22.4)
- ⛔⛔ ការ commit **យឺត** ក្រោយពិដាន ➜ កញ្ចប់បាត់ស្ងាត់ៗ គ្មានធុងសំរាម គ្មានលុយ (កំណែ 2.25.6)
- ⛔⛔ ការសរសេរដែលព្យួរ *ខាងក្រោយ helper* ➜ ការសម្អាតស្វ័យប្រវត្តិងាប់ពេញវគ្គ (កំណែ 2.25.8)
- ⛔⛔ ថវិកាពេលរបស់ ZTO Function លើសពិដានពិតរបស់ Netlify (កំណែ 2.25.8)
- ⛔⛔ ការពន្យារដែលគ្មានច្រកចេញទី ២ = ការជាប់ស្ថាពរ (កំណែ 2.25.9)
- ⛔ សាលក្រម «រកមិនឃើញ» របស់ ZTO ត្រូវចូល cache ដែរ (2026-09-03)
- ⛔ លេខកែសម្រួលក្នុងឯកសារ ត្រូវចងទៅកូដ បើមិនដូច្នេះវាក្លាយជាការណែនាំខុស (2026-09-03)
- ⛔ កូនសោ cache របស់ ZTO មិនត្រូវផ្ទុក fingerprint នៃ Cookie (កំណែ 2.25.8)
- ⛔ ការហៅ Firebase ដែល **ព្យួរ** ➜ សោ in-flight ជាប់រហូត (កំណែ 2.23.1)
- ⛔ listener `.info/*` ដែលងាប់តែឯង (កំណែ 2.23.2)
- ⛔ `min-height: 46px` របស់ 2.22.2 លាត checkbox (កំណែ 2.23.2)
- ⛔ ច្បាប់ដែលឈរខុសលំដាប់ = ច្បាប់ដែលស្លាប់ស្ងាត់ៗ (កំណែ 2.23.2)
- ⛔ CSV Export ៖ ឈ្មោះទូអាចក្លាយជារូបមន្តរស់ (កំណែ 2.23.1)
- ⛔ មាត្រដ្ឋានអក្សរ ៣ ជំហាន — តំបន់ ៤៣០–៩៩១px លែងស្លាប់ (កំណែ 2.22.4)
- ⛔ ការគ្របតូចពេក ក៏ជាបៃតងក្លែងក្លាយដែរ (កំណែ 2.22.4)
- 📋 អ្វីដែលជុំ 2.22.4 វាស់ តែ **មិនបានកែ** — ចាប់ផ្តើមជុំក្រោយត្រង់នេះ
- ក. `revenue-fuzz` មិនកេះផ្លូវ «៨ ថ្ងៃ + កញ្ចប់លាយ» — តែ **មិនមែនចន្លោះទេ**
- ខ. ~~`handleInfoListenerError()` សរសេរ `isDatabaseConnected = false`~~ — **កែរួចក្នុង 2.23.1**
- គ. `setInterval` ទាំង ៥ របស់ ZoeW រត់ខណៈទំព័រ `hidden`
- ឃ. `waitForZXingThenInitScanEngine()` ប្រើនាឡិកាឆៅ
- ច. ~~ការសរសេរធុងសំរាមដែល **ព្យួរ** ➜ គ្មាន toast សោះ~~ — **បិទរួចក្នុង 2.25.8**
- ⛔ storage ដែលត្រូវបិទ ➜ App ដាច់ទាំងស្រុង (កំណែ 2.22.5)
- ⛔⛔ checker ស្តាទិចអាចងងឹតភ្នែក — checker ឥរិយាបថមិនអាចទេ (កំណែ 2.22.5)
- ⛔ ការ refactor ផ្លូវចូលប្រើ ➜ sandbox ១១ បាក់ក្នុងពេលតែមួយ (កំណែ 2.22.5)
- ⛔ dependency អវត្តមាន ៖ `TypeError` synchronous រំលង `.catch()` (កំណែ 2.22.5)
- ⛔ ការវាស់ដែល **រាយការណ៍ខុស** ថ្លៃដូចការវាស់ដែល **បៃតងក្លែងក្លាយ** (2026-08-29)
- ⛔ `pageerror` មិនឃើញការបដិសេធ promise (2026-08-29)
- ⛔ នាំចូល CSV ៖ SheetJS បំបាត់លេខ 0 នាំមុខ (កំណែ 2.24.3)
- ⛔⛔ ZTO Lookup ៖ auto-login ត្រូវដកចេញ · ត្រៀម API ផ្លូវការ (កំណែ 2.25.0)
- ZTO Cookie Sync លើ Windows — ចាប់ Request Header ពិតក្នុង browser មូលដ្ឋាន (2026-09-01)
- ⛔ ចន្លោះពិតរបស់ `version-bump-scope.js` (នៅតែជាធរមាន)
- ⛔ Cookie ZTO រស់នៅ Netlify Blobs — ការប្តូរលែងត្រូវការ redeploy (2026-09-02)
- ⛔⛔ ឈ្មោះ store ២ ខាង ៖ បច្ច័យ `site:` (2026-09-02ច)
- ⛔ ច្រកទ្វារដែលដាក់ឈ្មោះមិនបាន = ផ្លូវងាប់ (2026-09-02ឃ)
- ⛔ jar ពិតរបស់ Argus ៖ គូចម្លែក **តែមួយ** មិនត្រូវសម្លាប់ការចាប់ (2026-09-02ឃ)
- ⛔ ចុចតិចជាង · ផ្ទៀងផ្ទាត់ខ្លួនឯង · របៀបស្វ័យប្រវត្តិ (2026-09-02ខ)
- ⛔ ស្លាក ↔ ថេរ ត្រូវចងភ្ជាប់គ្នា — និង **ថ្ងៃលំដាប់ ≠ រយៈពេល** (កំណែ 2.25.1)
- ⛔⛔ ការ clamp ត្រឹម 0 ធ្វើឲ្យ «អនុវត្ត ➜ ដកវិញ» លែងជាគូបញ្ច្រាស ➜ **ចំណូលកើតឡើងពីអាកាសធាតុ** (កំណែ 2.26.0)
- ⛔⛔ តម្លៃដែល rules ពិតបដិសេធ ➜ លុយ **ឡើង** ជំនួសការចុះ (កំណែ 2.25.5)
- ⛔ កូនសោ `zoew_barcode_registry` កំព្រា ➜ barcode ជាប់អន្ទាក់រហូត (កំណែ 2.25.5)
- ⛔⛔ barcode ស្ទួន ➜ **លុយបូកស្ទួន** ៖ ជាន់ការពារ ៤ ក្នុង ៥ អានតែសតិ (កំណែ 2.25.4)
- ⛔ ធាតុជួរ lookup **កំព្រា** បំពុលការស្កេនក្រោយ (កំណែ 2.25.3)
- ⛔ ថវិកាពេលខាង server ក៏ត្រូវរស់រានពីនាឡិកាថយក្រោយ (កំណែ 2.25.3)
- ⛔ ការអះអាងលើ *ពាក្យ* ក្នុងឯកសារ = ការធ្លាក់ក្លែងក្លាយដែលរង់ចាំកើត (2026-09-02)
- 📋 ការវាស់ដែល **បដិសេធសម្មតិកម្ម** — កុំសាងឡើងវិញ (2026-09-02)
- ⛔ ការការពារដែល **បោះបង់ស្ងាត់** ៖ ការស្កេនលឿនបាត់កញ្ចប់ (កំណែ 2.25.2)
- ⛔ ការគ្របលើផ្លូវ ZTO **គ្រប់គ្រាន់រួចហើយ** — កុំសាងឧបករណ៍ស្ទួន (2026-09-01)
- ⛔ អត្តសញ្ញាណនៃការបរាជ័យ មិនរស់រានពីការព្យាយាមឡើងវិញ (កំណែ 2.25.1)
- ⛔ Mutation testing ៖ សួរថា **អ្នកណាចាប់** មិនមែន **តើចាប់បានទេ**

### មូលហេតុឫសគល់ ៖ checker ខ្លួនវាបៃតងក្លែងក្លាយ · marker · ការបែងចែកតាម barcode · នាឡិកា (បន្ទាត់ ៤០៨៩–៤៤៨៥)
L20415–20814 · `compensation-order` · `payload-schema` · `storage-guard` · `checker-coverage` · `version-bump-scope` · `stale-write` · `html-sink-escaping` · `animation-cost` · `css-media-override` · `restore-marker-hygiene-test` · `comments` · `concurrent-scan-test` · `policy-test` · `partial-pickup-cleanup-test` · `raw-read-shape-test` · `network-timeout-test` · `scan-engine-test` · `fluid-type-focus-test` · `exit-code-integrity` · `clock-hygiene` · `emu/restore-deadlock-test` · `emu/crud-rules-flow`
- ⛔⛔ មូលហេតុឫសគល់៖ **checker ខ្លួនវាបៃតងក្លែងក្លាយ** — `checker-coverage.js`
- ១. ការអះអាង **អវត្តមាន** ត្រូវមាន **ជាន់អប្បបរមា**
- ២. រាល់ checker ត្រូវអាចចង្អុលទៅ tree ផ្សេងបាន — **និងត្រូវបានហៅពិត**
- ៣. ⛔ កុំបញ្ឈប់ checker ពេលរកឈ្មោះ function មិនឃើញ — ត្រូវ **stub** ជំនួស
- ៣ខ. ⛔ checker ដែលរស់ **តែក្នុង CI** — កំណែ 2.20.1
- ៣គ. ⛔ SKIP មិនត្រូវរំលងអ្វីៗទាំងអស់ — កំណែ 2.20.1
- ៣ឃ. ⛔ `version-bump-scope.js` មិនដែលរត់ក្នុង CI — កំណែ 2.20.1
- ៣ង. ⛔⛔ **`SKIP` ដែលអ្នកវាស់រាប់ជា `PASS`** — កំណែ 2.25.8
- ៤. ការវាស់ដ៏សំខាន់បំផុត៖ **ថតទទេ ➜ គ្មាន checker ណាមួយអាចជោគជ័យបានទេ**
- ៥. ⛔⛔ ការធ្លាក់ត្រូវឡើងដល់ **exit code** — កំណែ 2.20.3
- ៦. ⛔ ការអះអាងអំពី **ពិដាន** ត្រូវគណនាធៀបនឹងពិដានពិត — កំណែ 2.20.3
- ⛔ `html-sink-escaping.js` ត្រូវស្កេន HTML **ទាំង ២ ទម្រង់** — កំណែ 2.19.3
- ⛔ marker របស់ `scan_history` មិនត្រូវធ្លាក់ចូលធុងសំរាម (កំណែ 2.17.3)
- កញ្ចប់ដែលយករួច «ខ្លះ» — ការបែងចែកតាម barcode (កំណែ 2.17.2)

### ជណ្តើរភ្ជាប់ឡើងវិញ ៖ លេខដែលវាស់បាន (បន្ទាត់ ៤៧៤៧–៤៧៨៤)
L20815–20856 · `reconnect-ladder-test`
- ✅ ladder ភ្ជាប់ឡើងវិញ — **វាស់រួច ហើយកែរួច** (កំណែ 2.13.0)

### ស្ថាបត្យកម្ម · UI · កាយវិការ · CSS · CSP · ធុងសំរាម · rules fence (បន្ទាត់ ៣១៩២–៤០៨៨)
L20857–21755 · `setup-link-logout-test` · `gesture-test` · `shared-fns` · `sw-install-integrity-test` · `version-check` · `wiring` · `page-nav-test` · `payload-schema` · `inline-handler-xss-test` · `sw-revalidate-pressure-test` · `connection-recovery-test` · `license-grace-test` · `layout-check` · `license-network-pressure-test` · `pin-prompt-test` · `phone-search-swipe-test` · `boot-animation-test` · `panel-motion-test` · `ios-panel-glide-test` · `sentry-load-race-test` · `restore-marker-hygiene-test` · `sw-cache-failure-test` · `sw-cache-key-test` · `trash-modal-test` · `restore-finalization-fence-test` · `biometric-unlock-test` · `clear-history-finalization-fence-test` · `network-timeout-test` · `network-pressure-test` · `csp-enforced-test` · `sw-shell-latency-test` · `scan-engine-test` · `offline-shell-test` · `fluid-type-focus-test` · `emu/restore-deadlock-test`
- ច្បាប់ខ្លីនៃតំបន់ដែលប្រវត្តិរបស់វាផ្លាស់ទៅ `docs/BUG-HISTORY.md`
- `--chrome-bottom` និង safe-area — READ BEFORE TOUCHING LAYOUT
- `license-verify.js` ជាផ្លូវបណ្តាញ **ទី ៣** — READ BEFORE TOUCHING IT
- ⛔ ធនធានឆ្លង origin ក្នុង `<head>` — READ BEFORE TOUCHING index.html
- CSS invariant ដែលចាក់សោ — ⛔ READ BEFORE EDITING style.css
- CSP និង `data-act` — ⛔ កុំនាំ `onclick=` ត្រឡប់មកវិញ
- Core business rule: «លុប» (Delete) ទល់នឹង «ដក» (Remove) — READ BEFORE TOUCHING REVENUE CODE
- 📋 តារាងសេណារីយ៉ូពេញលេញ — លុប · ដក · បិទ/បើក · សម្អាតស្វ័យប្រវត្តិ
- ⛔ witness ដែលបន្សល់ មិនត្រូវចាក់សោ id — DEADLOCK ៣ ខាង (កំណែ 2.18.0)
- ⛔ ការ purge ធុងសំរាមស្វ័យប្រវត្តិ ត្រូវដោះ claim ងាប់ (កំណែ 2.18.0)
- ⛔ ជណ្តើរផ្ទុក SDK ក៏ត្រូវមានពិដានល្បឿនដែរ (កំណែ 2.18.0)
- ⛔ ការស្តារ SDK ត្រូវជា **ការផ្ទុកទំព័រឡើងវិញ** — កំណែ 2.19.3
- ⛔ ជណ្តើរស្តារ listener មិនត្រូវកាត់ផ្តាច់ resync ដែលកំពុងដើរ — កំណែ 2.19.3
- ⛔ Service worker មិនត្រូវធ្វើឲ្យ Cache Storage ក្លាយជាចំណុចដាច់តែមួយ — កំណែ 2.19.3

### នាឡិកា · Error patterns · Style conventions · បញ្ជីផ្ទៀងផ្ទាត់តាមកំណែ (បន្ទាត់ ៤៤៨៦–៤៧៤៦)
L21756–22017
- របៀបធ្វើ audit លើគម្រោងនេះ (runbook — session ថ្មីអានត្រង់នេះ)
- ០ក. កំណែ 2.25.9 — barcode ជាប់អន្ទាក់ · ZTO លឿនលើកញ្ចប់ដែលមិនស្គាល់
- ០. កំណែ 2.25.7 — លុយពេល transaction បោះបង់ · ZTO លឿននិងស្ថិតជាង
- ០ក០. 2026-09-02ច — Cookie ចូល Blobs **ដែល Function អានឃើញ**
- ០ក១. កំណែ 2.25.1 / 2.19.16 — ស្លាកច្បាប់សម្អាត · អត្តសញ្ញាណកំហុស ZTO
- ០ក២. កំណែ 2.25.0 — ZTO Lookup លឿន · ដក Auto-login ចេញ
- ជុំចាស់ជាង 2.25.0 — **ផ្ទៀងផ្ទាត់រួច ហើយ ship រួច**

### Runbook ចាស់ · អន្ទាក់ harness · emulator · rules · Lookup API · zto-import · Setup Link · Backup (បន្ទាត់ ៤៧៨៥–៥០៦៥)
L22018–22303 · `pickup-reset-test` · `stall-guard-test` · `csp-lazy-resource-test` · `setup-link-logout-test` · `export-cells-test` · `gesture-test` · `duplicate-money-test` · `hang-guard` · `shared-fns` · `license-clock-trust-test` · `sw-install-integrity-test` · `camera-resume-test` · `ui-flow-test` · `perf-check` · `registry-release-test` · `lookup-freshness-test` · `adaptive-link-test` · `compensation-order` · `app-lock-test` · `wiring` · `dependency-security-test` · `css-classes` · `sdk-offline-boot-test` · `boot-runtime` · `page-nav-test` · `state-hygiene` · `secret-hygiene` · `payload-schema` · `storage-guard` · `slow-write-test` · `inline-handler-xss-test` · `sw-revalidate-pressure-test` · `lookup-prefetch-test` · `checker-coverage` · `connection-recovery-test` · `stale-write` · `layout-check` · `html-sink-escaping` · `license-network-pressure-test` · `pin-prompt-test` · `phone-search-swipe-test` · `boot-animation-test` · `animation-cost` · `panel-motion-test` · `sdk-surface` · `css-media-override` · `ios-panel-glide-test` · `sentry-load-race-test` · `setup-link-browser-test` · `restore-marker-hygiene-test` · `sw-cache-failure-test` · `comments` · `sw-cache-key-test` · `duplicate-scan-test` · `setup-link-roundtrip-test` · `trash-modal-test` · `function-surface-test` · `history-patch-retry-test` · `listener-leak-test` · `partial-pickup-cleanup-test` · `biometric-unlock-test` · `license-clock-rollback-test` · `layout-thrash` · `khmer-timezone-test` · `network-timeout-test` · `network-pressure-test` · `dom-hygiene` · `cleanup-clock-guard-test` · `toast-truth-test` · `csp-enforced-test` · `sw-shell-latency-test` · `monotonic-gate-test` · `field-shape-test` · `scan-engine-test` · `revenue-rules-clamp-test` · `sheet-import-test` · `reconnect-ladder-test` · `offline-shell-test` · `revenue-fuzz-test` · `fluid-type-focus-test` · `exit-code-integrity` · `clock-hygiene` · `emu/restore-deadlock-test`
- ជំហានទី ២ — ថ្នាក់កំហុសដែលមានឧបករណ៍រួចហើយ (កុំរកដោយភ្នែក)
- អន្ទាក់ក្នុង harness (ចំណាយពេលច្រើនម្តងហើយម្តងទៀត)
- Firebase RTDB emulator (សម្រាប់ការកែ rules តែប៉ុណ្ណោះ)
- zto-import — ខាង server នៃការនាំចូល Excel ចូល Sheet

### ប្រវត្តិពេញលេញនៃតំបន់ហាមចូល (PTR · ចលនាផ្ទាំង · ការរមូរ) — ១១ ជុំ · ថយក្រោយ ២ ដង
L22304–22346 · `gesture-test` · `phone-search-swipe-test` · `panel-motion-test` · `ios-panel-glide-test`
- ⛔ តំបន់ហាមចូល — PTR · ចលនាផ្ទាំងប្រវត្តិ · ការរមូរ


## 📦 ផ្នែក ៥ — អត្ថបទដែលដកចេញ ឬបង្រួមពី `CLAUDE.md` (2026-09-25)

L22347–22353

### តារាងស្នូល «ច្បាប់ ➜ ឧបករណ៍» ៖ ក្រឡាដើមមុនការបង្រួម
L22354–22374 · `money-reality-check` · `zto-list-sync-test` · `license-seat-test` · `code-duplication-test` · `adaptive-link-test` · `app-lock-test` · `clock-basis-test` · `health-check-test` · `secret-hygiene` · `stats-screen-agreement-test` · `empty-state-truth-test` · `collected-value-fuzz-test` · `loop-termination-test` · `zto-proxy-test` · `trash-modal-test` · `doc-scope-test` · `stats-collected-truth-test` · `stats-measurable-gate-test` · `daily-collected-test` · `user-guide-test` · `zto-signed-status-test` · `revenue-rules-clamp-test` · `cleanup-interrupt-atomicity-test` · `revenue-fuzz-test` · `zto-budget-test` · `zto-sync-banner-test` · `monthly-report-test` · `license-app-code-test` · `clock-hygiene` · `emu/restore-mutation-emu-test` · `emu/license-seat-rules-test` · `emu/ns`

### ច្បាប់ ៩ ៖ អត្ថបទដើម (មុនការបំបែកប្រវត្តិជា ២ ឯកសារ)
L22375–22399 · `doc-scope-test`

### ច្បាប់ ១២ ៖ អត្ថបទដើម (ឧប្បត្តិហេតុភាពស្ទួន ៣)
L22400–22431 · `doc-scope-test`

### «📌 ការងារដែលនៅសល់» ៖ អត្ថបទដើម
L22432–22556
- ⏳ ZoeKeyGen `2.19.25` — **Reconfig កណ្តាលការផ្ទុក SDK**
- ⏳ ZoeKeyGen `2.19.24` — **ប៊ូតុងចូល/ចាកចេញ ៖ ១ ចុច = ១ សកម្មភាព**
- ⏳ Backup ស្វ័យប្រវត្តិ — **អ្នកប្រើពន្យារដោយចេតនា (2026-09-13)**
- ✅ Sentry error ពី barcode តេស្ត (2026-09-05) — **អ្នកប្រើសម្រេចថាមិនកែ**


## 📦 ផ្នែក ៦ — សម័យផ្ទេរទៅ React ៖ ZoeW `2.38.0` ➜ `2.42.11` (ផ្លាស់ពី `docs/HISTORY.md` · 2026-10-02)

L22557–22562

### [2.42.11] — 2026-09-29 · ZoeW ៖ **APK ស្នើល្បឿនអេក្រង់ខ្ពស់បំផុត** · **លេខ Hz ពិត និងកំណែ WebView ក្នុងរបា Slide** (merge រួច · PR #266)
L22563–22601

### [2.42.10] — 2026-09-29 · ZoeW ៖ **ជួរដេកច្រើន (filter «ទាំងអស់») ៖ ហូតប្រអប់ប្រវត្តិ · រមូរ · បើកធុងសំរាម លែងគូរតារាងទាំងមូលឡើងវិញ** (merge រួចក្នុង PR #264)
L22602–22659 · `react-view` · `list-render-scope.test.tsx`
- ការវាស់ (Chromium · CPU ×4 · ១៥០០ ជួរលើ ៧ ថ្ងៃ · filter «ទាំងអស់» · ធុងសំរាម ២០០ · web / APK ក្លែង)

### [2.42.9] — 2026-09-28 · ZoeW ៖ **ហូតប្រអប់ប្រវត្តិលឿនជាងមុន ~១០ ដង** (PWA និង APK) · **ស្កេន ZTO លើ APK លែងចំណាយ preflight រាល់ការស្កេន** (merge រួចក្នុង PR #260)
L22660–22696 · `gesture-test` · `page-nav-test` · `layout-check` · `panel-snap-ownership-test` · `phone-search-swipe-test` · `panel-motion-test` · `ios-panel-glide-test` · `zto-proxy-test` · `history-menu-dismiss-test` · `network-timeout-test` · `native/zto-preflight.test.ts`

### [2.42.8] — 2026-09-28 · ZoeW · ZoeKeyGen ៖ Deep audit session/race · timeout ពិត · Service Worker (merge រួចក្នុង PR #259)
L22697–22749 · `zoew-suite-test` · `restore-marker-hygiene-test` · `comments` · `cleanup-clock-guard-test` · `money-core` · `repository-contract-test`

### [2.42.7] — 2026-09-26 · ZoeW · ZoeKeyGen ៖ **Deep audit ៖ 🔴 ការសម្អាតដកលុយ ២ ដង · 🔴 barcode ស្ទួនក្រោយ `disconnect` · 🔴 ការដក ledger បាត់ក្រោយ `disconnect` · 🔴 SW លាយកំណែ ➜ ក្រៅបណ្តាញ App ស** · ការសម្គាល់ខលបាត់ · Sentry លេប id កញ្ចប់ (merge រួចក្នុង PR #256)
L22750–22838 · `sw-install-integrity-test` · `camera-resume-test` · `money-guardian-test` · `adaptive-link-test` · `boot-runtime` · `sentry-load-race-test` · `history-patch-retry-test` · `revenue-rules-clamp-test` · `cleanup-interrupt-atomicity-test` · `tx-outcome-test` · `emu/tx-disconnect-emu-test`
- 🔴 ១. ការសម្អាត ៧ ថ្ងៃ ដកលុយ ២ ដង (អ្នកស្តារ journal រត់ចំកណ្តាលការសម្អាតដែលនៅរស់)
- 🔴 ២. barcode ស្ទួន ➜ COD បូក ២ ដង (registry ក្រោយ `disconnect` · ការថយក្រោយពី 2.42.6)
- 🔴 ២ខ. ការដក ledger បាត់ ពេលឧបករណ៍ ២ ដកចំនួនដូចគ្នា + `disconnect` (ថ្នាក់ដដែលនឹង ២ លើ ledger ថ្ងៃ/ខែ)
- 🔴 ៣. Service Worker ចាក់ឯកសារ deploy ថ្មីចូល cache ចាស់ ➜ ក្រៅបណ្តាញ App ស
- 🟠 ៤. ការសម្គាល់ «ខល» ពេលបណ្តាញដាច់ ➜ revert + «បរាជ័យ» (ការថយក្រោយពី 2.42.6)
- 🟠 ៥. Sentry លេប id កញ្ចប់ (ការដក event ស្ទួន 2.42.6)

### [2.42.6] — 2026-09-26 · ZoeW · ZoeKeyGen ៖ **Deep audit ៖ 🔴 transaction `disconnect` ដែល server អនុវត្តរួច** · Sentry លែងទទួលព្យុះកំហុសដដែល · កូដ React គ្មាន comment (merge រួចក្នុង PR #254)
L22839–22912 · `ts-comments` · `money-guardian-test` · `secret-hygiene` · `connection-recovery-test` · `version-bump-scope` · `sentry-load-race-test` · `comments` · `doc-scope-test` · `strip-comments` · `repository-contract-test` · `tx-outcome-test` · `emu/tx-disconnect-emu-test`
- 🔴 `disconnect` ≠ «មិនបានអនុវត្ត» (កំហុសលុយ · checker ១៨២+ បៃតងលើ tree នោះ)
- ZTO parity · សុវត្ថិភាព · ឯកសារ vanilla · comment

### [2.42.5] — 2026-09-25 · ZoeW ៖ **🔴 hotfix ៖ iPhone ស្កេន Barcode មិនបាន ក្រោយ ZXing-WASM 3.1.4** · APK 2.42.4 build ក្នុង session · pin វិញ្ញាបនបត្រ keystore (merge #252)
L22913–22975 · `sw-install-integrity-test` · `adaptive-link-test` · `netlify-config-scope-test` · `connection-recovery-test` · `scan-engine-test`
- 🔴 iPhone ស្កេនមិនបាន (របាយការណ៍ម្ចាស់គម្រោង ក្រោយ merge 2.42.4)
- APK 2.42.4 build ក្នុង session · keystore · pin

### [2.42.4] — 2026-09-25 · ZoeW · ZoeKeyGen ៖ **ឡើងកំណែ toolchain និងបណ្ណាល័យទៅចុងក្រោយ** · ការថយក្រោយ ២ ដែលការឡើង Vite 8 នាំមក ត្រូវចាប់មុន ship
L22976–23075 · `auth-recovery-test` · `zto-cookie-sync-test` · `doc-scope-test`
- ឯកសារ ៖ `CLAUDE.md` បង្រួម · ប្រវត្តិបំបែកជា ២ ឯកសារ (សំណើម្ចាស់គម្រោង)
- APK ពី GitHub Releases (សំណើម្ចាស់គម្រោង ៖ «Build apk ដាក់ក្នុង Github ជា release ឬ package … ងាយស្រួល download»)

### [2.42.3] — 2026-09-25 · ZoeW ៖ **អេក្រង់សលែងកើតពីកំហុស render តែមួយ** · CI ពេញរត់ក្នុង session · money checker លើ App React (merge រួចក្នុង PR #250)
L23076–23143 · `money-reality-check` · `css-classes` · `zoew-suite-test` · `comments` · `trash-modal-test` · `policy-test` · `doc-scope-test` · `strip-comments` · `native/render-crash.test.tsx`

### [2.42.2] — 2026-09-25 · ZoeW ៖ **`audit-tools` វាស់ App React** · លុបកូដងាប់ ១៩ ដែល checker រកឃើញ (merge រួចក្នុង PR #250)
L23144–23202 · `wiring` · `html-sink-escaping`
- `audit-tools` ៖ ទិដ្ឋភាព App React (`tools/audit-tools/zoew/scripts/build-audit.mjs` ➜ `ZoeW/dist-audit/ZoeW`)

### [2.42.1] — 2026-09-24 · ZoeW ៖ **App Android ៖ រូបតំណាងរបាស្ថានភាព (ម៉ោង · ថ្ម) មើលឃើញវិញ** (merge រួចក្នុង PR #250)
L23203–23243 · `native/status-bar-tone.test.ts`

### [2.42.0] — 2026-09-23 · ZoeW ៖ **React ១០០% ពេញលេញ** — ស្រទាប់ React ខ្លួនឯងលែងសរសេរ DOM ក្រៅច្រកចេញ (merge រួចក្នុង PR #247)
L23244–23314 · `layout-thrash`
- អ្វីដែលខុសពីមុន (អ្នកប្រើ **មិនឃើញ** អ្វីប្រែ — ការរៀបចំខាងក្នុង)

### [2.41.0] — 2026-09-23 · ZoeW ៖ **PTR តាមស្តង់ដា App** (តំបន់ខាងលើ · ស្រទាប់ · ញ័រ) · កំហុស ៥ ដែល `audit-tools` រកឃើញលើ `2.40.0` (merge រួចក្នុង PR #247)
L23315–23378 · `gesture-test` · `repository-file-coverage` · `doc-scope-test` · `native/immediate-ui.test.tsx`
- កំហុសដែល `tools/audit-tools/run-all.sh` (checker ដើម · ឯករាជ្យ) រកឃើញលើ `2.40.0`

### [2.40.0] — 2026-09-23 · ZoeW ៖ **React ១០០%** — React ជាម្ចាស់ DOM តែមួយ (merge រួចក្នុង PR #247)
L23379–23447
- ស្ថាបត្យកម្ម (សម្រាប់ការអភិវឌ្ឍបន្ត ៖ `docs/zoew/ARCHITECTURE.md` ផ្នែក ១១ · `EXTENDING.md`)
- អ្នកយាមថ្មី ៖ `npm run purity:check` (ក្នុង `verify`)

### [2.39.0] — 2026-09-23 · ZoeW ៖ **App Android (Capacitor)** · lifecycle ជាដំណាក់ · ការវាស់ច្បាប់លុយ/សម្អាត (merge រួចក្នុង PR #247)
L23448–23520 · `app-lock-test` · `repository-file-coverage`
- ស្ថាបត្យកម្ម (សម្រាប់ការអភិវឌ្ឍបន្ត ៖ `docs/zoew/EXTENDING.md`)

### [2.38.0] — 2026-09-23 · ZoeW ជា **React + TypeScript + Vite** (merge រួចក្នុង PR #247)
L23521–23585 · `money-reality-check` · `repository-file-coverage` · `comments` · `zto-proxy-test` · `doc-scope-test` · `repository-contract-test`
- អ្វីដែលវាស់បាន (លម្អិត ៖ `docs/zoew/PARITY-RESULTS.md`)
- កំហុសពិតដែល checker ដើមរកឃើញ (parity មើលមិនឃើញ) — កែរួច

### ការផ្ទេរ ZoeW ទៅ React ៖ ការរកឃើញ · ការពង្រឹង · លេខ parity ដែលវាស់បាន (ធ្លាប់ជា `docs/zoew/ADDED-VALUE.md` · `PARITY-RESULTS.md`)
L23586–24061 · `price-edit-abort-test` · `state-hygiene` · `repository-file-coverage` · `comments` · `zto-proxy-test` · `policy-test` · `doc-scope-test` · `repository-contract-test` · `code128-parity.test.tsx` · `toast-parity.test.tsx`
- អ្វីដែល *នៅ* imperative ដោយចេតនា (ច្រកចេញ — React គ្មានទម្រង់ប្រកាស)
- ៣. ទិន្នន័យពិត និងអន្តរកម្ម (`npm run parity:live`)
- ៣ខ. ផ្លូវលុយ · ចាកចេញ · ZTO · Google Sheet · PDF (`npm run parity:deep`)
- កំហុសក្នុង **ឧបករណ៍វាស់ខ្លួនឯង** ដែលរកឃើញ (ក្រោមពួកវា ការវាស់ពីមុនខ្សោយជាងការអះអាង)
- `tools/audit-tools/run-all.sh` លើ App React (tree `dist-audit` ក្នុង repo ស្រមោល)


## 📦 ផ្នែក ៧ — សម័យ React ដំបូង ៖ ZoeW `2.43.0` ➜ `2.49.6` (ផ្លាស់ពី `docs/HISTORY.md` · 2026-10-16)

L24062–24067

### [2.49.6] — 2026-10-06 · ZoeW + ZoeKeyGen ៖ **ប្រអប់ ⚙️ ភ្ជាប់ប្រព័ន្ធ ៖ ស្កេន QR/បិទភ្ជាប់ Setup Link ➜ ភ្ជាប់ភ្លាម · Config ដោយដៃនៅក្រោយ switch · checkbox/radio គ្មានស្រមោលការ៉េ · APK workflow ៖ CRLF លើ Windows** (សំណើ/របាយការណ៍ម្ចាស់គម្រោង · រូបថត)
L24068–24122 · `wiring` · `css-classes` · `setup-link-browser-test` · `repository-contract-test` · `fluid-type-focus-test` · `config-modal.test.tsx`

### [2.49.5] — 2026-10-06 · ZoeW ៖ **ប្រអប់ ⚙️ ភ្ជាប់ប្រព័ន្ធ ៖ ទាក់ទងបង្កើតគណនីតាម Telegram (@mengsroyhun) · ពណ៌ + logo Firebase/Supabase · Setup Link ហាងចុះឈ្មោះរួច ➜ ប្រអប់ចូល ទោះ Server ពិនិត្យកូដមិនបាន · APK ៖ Push មិនជាប់ «សូមចូលប្រព័ន្ធម្តងទៀត» ក្រោយផុត ៤ ម៉ោង** (Deep audit ជុំ ៣ · សំណើ/របាយការណ៍ម្ចាស់គម្រោង)
L24123–24189 · `supabase-datastore-test` · `config-modal.test.tsx` · `reconfig-invite-seam.test.tsx` · `notifications.test.tsx` · `push-client.test.tsx`

### [2.49.4] — 2026-10-04 · ZoeW · ZoeKeyGen `2.24.5` ៖ **ហាង Supabase ៖ បើក App ពេលក្រៅបណ្តាញ + token ផុត ➜ នៅក្នុងប្រព័ន្ធ · ចាកចេញពេលបណ្តាញដាច់ ➜ ចេញពីឧបករណ៍ភ្លាម (អ្នកបន្ទាប់មិនចូលជាគណនីមុន) · Server បញ្ចប់សម័យចូល ➜ ប្រាប់មូលហេតុ · SW ៖ ឯកសារបន្ថែមព្យួរមិនរារាំងការដំឡើង** (Deep audit ជុំ ២ ៖ ចំណុចដែលនៅសល់)
L24190–24294 · `zto-list-sync-test` · `sw-install-integrity-test` · `license-grace-test` · `lookup-failure-identity-test` · `zto-budget-test` · `supabase-pull-paging.test.ts` · `supabase-signout-offline.test.ts` · `zto-list-identity.test.ts` · `supabase-clock-skew.test.ts` · `supabase-realtime-ws.test.ts` · `supabase-unsent-tx.test.ts` · `supabase-offline-restore.test.ts`

### [2.49.3] — 2026-10-04 · ZoeW ៖ **ហាង Supabase ៖ ចូលប្រព័ន្ធវិញក្រោយផុតកំណត់ ៤ ម៉ោង ឃើញទិន្នន័យគ្រប់ · ទិន្នន័យ/ការសរសេររបស់គណនីមួយមិនឆ្លងទៅគណនីផ្សេង · gateway 5xx មិនរាប់ចំណូល ២ ដង** (រាយការណ៍ដោយម្ចាស់គម្រោង + Deep audit ជុំ ២)
L24295–24361 · `money-reality-check` · `zto-list-sync-test` · `supabase-app-network-e2e-test` · `emu/app-network-e2e-test` · `supabase-auth-unavailable.test.ts` · `supabase-gateway-5xx.test.ts` · `ledger-not-applied-retry.test.ts` · `supabase-signout-race.test.ts`

### [2.49.2] — 2026-10-03 · ZoeW · ZoeKeyGen `2.24.4` ៖ **បណ្តាញដាច់ចំពេលរក្សាទុក ➜ App រង់ចាំលទ្ធផលពិត (មិនទាយ) · Sentry Loader ថ្មី** (Deep audit ជុំ ១ ៖ លុយ)
L24362–24394 · `history-patch-retry-test` · `tx-outcome-test` · `tx-outcome-timeout.test.ts` · `supabase-tx-outcome.test.ts`

### [2.49.1] — 2026-10-03 · ZoeW ៖ **ខ្សែរមូរបាត់ភ្លាមពេលប្រអប់ប្រវត្តិធ្លាក់ចុះ**
L24395–24419 · `scroll-thumb.test.tsx`

### [2.49.0] — 2026-10-03 · ZoeW · ZoeKeyGen `2.24.3` ៖ **ចងចាំពាក្យសម្ងាត់ (checkbox) · ខ្សែរមូរលើ APK/iPhone · ហាង Supabase ៖ ការចុះឈ្មោះដែលដាច់កណ្តាលទីបន្តបាន · ZoeKeyGen ៖ modal តាមទំហំអេក្រង់ · គ្មាន emoji មុខឈ្មោះគណនី · 🔔 កញ្ចប់ដែលដករួច · ហាង Supabase ទាញតែទិន្នន័យថ្មី (cache)**
L24420–24520 · `setup-link-logout-test` · `layout-check` · `sw-backend-chunk-test` · `supabase-datastore-test` · `keygen-supabase-admin-test` · `supabase-functions-test` · `supabase-docs-cache-test` · `supabase-rls-test` · `scroll-thumb.test.tsx` · `notifications.test.tsx` · `remember-password.test.tsx`

### [2.48.2] — 2026-10-03 · ZoeW ៖ កូដប្តូរពាក្យសម្ងាត់ Supabase ទទួលសំណើតែមួយ
L24521–24542 · `supabase-functions-test` · `supabase-rls-test` · `supabase-account.test.tsx`

### [2.48.1] — 2026-10-02 · ZoeW ៖ **ហាង Supabase ៖ ការបន្តសម័យចូលប្រព័ន្ធដែលព្យួរមានពិដាន · 🔔 សារកំណែតែមួយ**
L24543–24573 · `registry-session-race.test.ts` · `notifications.test.tsx` · `supabase-transport-hang.test.ts`

### [2.48.0] — 2026-10-01 · ZoeW · ZoeKeyGen `2.24.2` ៖ **Config ➜ ចូលប្រព័ន្ធ ➜ ចុះឈ្មោះ ឆ្លាតវៃ · 🩺 សុពលភាព Activation Key + អាយុ Cookie ZTO ក្នុង Blob ពិត · toast រស់បញ្ចប់ដោយការពិត · License យឺតមិនជាប់ · ZoeKeyGen ការកែ Key ព្យួរ ➜ «⏳ មិនទាន់បញ្ជាក់»**
L24574–24656 · `zto-cookie-sync-test` · `health-check-test` · `keygen-session-security-test` · `supabase-datastore-test` · `supabase-functions-test` · `supabase-rls-test` · `zto-cookie-store-test` · `firebase-loader-gate.test.ts` · `recovery-toast-dedup.test.tsx` · `activation-retry.test.ts` · `login-routing.test.tsx` · `toast-live-expiry.test.tsx`

### [2.47.1] — 2026-10-01 · ZoeW · ZoeKeyGen `2.24.1` ៖ **Push សម្រាប់ហាង Supabase (គ្មាន Activation Key) · ប្រអប់ចូលប្រព័ន្ធលែងលេចមួយភ្លែតពេលរក្សាទុក Config · ZoeKeyGen ៖ ក្រយៅដៃ/មុខលើ Android · QR ចំកណ្តាល + 💾 រក្សាទុក QR · លេខ «1–3650»**
L24657–24694

### [2.47.0] — 2026-10-01 · ZoeW · ZoeKeyGen `2.24.0` ៖ **toast និយាយឈ្មោះ backend ពិត · ប្រអប់ Config ជ្រើស Firebase/Supabase · បិទភ្ជាប់ Setup Link · QR ពីរូបភាព · icon គ្មានគែមស · ZoeKeyGen ៖ Tab លើទូរស័ព្ទ · ក្រយៅដៃ/មុខ · Signing Key ផុតពីសតិក្រោយ ១៥ នាទី**
L24695–24790 · `keygen-pin-flow-test` · `keygen-biometric-test` · `hang-guard` · `runall-runner-test` · `perf-check` · `netlify-config-scope-test` · `state-hygiene` · `secret-hygiene` · `checker-coverage` · `keygen-session-security-test` · `layout-check` · `repository-file-coverage` · `css-media-override` · `doc-scope-test` · `network-pressure-test` · `toast-truth-test` · `clock-hygiene` · `network-toast.test.tsx` · `config-modal.test.tsx` · `pwa-icons.test.ts` · `toast-backend.test.tsx`

### [2.46.0] — 2026-10-01 · ZoeW · ZoeKeyGen `2.23.0` ៖ **ហាងចុះឈ្មោះដោយកូដអញ្ជើញលើ Supabase Project តែមួយ** (merge រួចក្នុង PR #276 · ✅ ម្ចាស់គម្រោង ៖ «Supabase ដំណើរការហើយ»)
L24791–24837 · `firebase-config-paste-test` · `health-check-test` · `sdk-surface` · `supabase-datastore-test` · `keygen-supabase-admin-test` · `tx-outcome-test`

### [2.45.8] — 2026-09-30 · ZoeW ៖ **APK ៖ logo ពេលបើកព្រិល/ការ៉េ · tablet ផ្តេក ៖ សញ្ញា Pull to refresh បាំងរបា Tab** (រាយការណ៍ដោយម្ចាស់គម្រោង ៖ រូបថត + វីដេអូ tablet 11.5")
L24838–24864 · `gesture-test`

### [2.45.7] — 2026-09-30 · ZoeW ៖ **Deep audit ៖ «ភ្ជាប់ Server រួចរាល់» ត្រូវវាស់ពិត — ការតភ្ជាប់ «ងាប់ស្ងាត់» (WiFi គ្មានអ៊ីនធឺណិត · NAT ផុត · ភ្ញាក់ពី background) លែងជាប់បៃតងក្លែងក្លាយ ហើយភ្ជាប់វិញដោយខ្លួនឯង**
L24865–24900 · `health-check-test` · `emu/app-network-e2e-test`

### [2.45.6] — 2026-09-30 · ZoeW ៖ **Push លើ App Android ដើរពិតប្រាកដ ៖ ចុច «បើក» លែងជាប់ «⏳ កំពុងភ្ជាប់…» ជារៀងរហូត** (✅ ម្ចាស់គម្រោងបញ្ជាក់លើឧបករណ៍ពិត ៖ «ដើរហើយ» · APK 2.45.6 sign ក្នុង session Claude ព្រោះកូតា Actions អស់ · server `?op=config` ➜ `web:true · fcm:true`)
L24901–24930 · `push-client.test.tsx`

### [2.45.5] — 2026-09-30 · ZoeW · ZoeKeyGen `2.22.1` ៖ **Deep audit ៖ ភ្ជាប់ Server វិញដោយខ្លួនឯង ក្រោយបណ្តាញ «ភ្ជាប់តែស្លាប់» · App Android ដឹងពេលអ៊ីនធឺណិតដាច់/មកវិញ · បិទ Push លើ APK ឈប់ទទួលពិត · parity ធៀប ZoeW ដើមរស់ឡើងវិញ**
L24931–24978 · `netlify-config-scope-test` · `connection-recovery-test` · `push-server.test.ts` · `push-client.test.tsx`

### [2.45.4] — 2026-09-29 · ZoeW ៖ **Deep audit ៖ ប្រវត្តិ/ធុងសំរាមលែងងាប់ដោយ record ខូចតែមួយ · rules ទាមទារ object · ចំណុច «ភ្ជាប់ Server» និងប៊ូតុង «ខលម្តងទៀត» ឈប់គូរស៊ុមពេលស្ងៀម · Push «⏳ កំពុងភ្ជាប់…» លែងជាប់ជារៀងរហូត**
L24979–25070 · `money-reality-check` · `money-reality-test` · `perf-check` · `health-check-test` · `registry-orphan-list-test` · `sw-client-wiring-test` · `lookup-failure-identity-test` · `rules-duplicate-keys` · `registry-orphan-list` · `field-shape-test` · `money-core` · `reconnect-ladder-test` · `emu/app-writes-rules-test` · `emu/crud-rules-flow` · `emu/license-seat-rules-test` · `push-client.test.tsx`

### [2.45.3] — 2026-09-29 · ZoeW ៖ **ស៊ុមក្រោមប្រអប់ប្រវត្តិលើ Android ដូច iPhone** (merge រួច · PR #270 · ✅ ម្ចាស់គម្រោងបញ្ជាក់លើឧបករណ៍ពិត ៖ «ស្អាតអស់ហើយ»)
L25071–25109 · `gesture-test` · `panel-motion-test` · `ios-panel-glide-test`

### [2.45.2] — 2026-09-29 · ZoeW ៖ **ល្បឿនស៊ុមក្នុងរបា Slide ៖ «ស៊ុម App NNfps · ពេលរមូរ NNfps»** (merge រួច · PR #269)
L25110–25158 · `push-server.test.ts`
- ការវាស់ដែលបដិសេធសម្មតិកម្ម ៖ «ធុងសំរាមអាក់ក្រោយរមូរតារាងដល់ចុង»

### [2.45.1] — 2026-09-29 · ZoeW ៖ **តារាងប្រវត្តិគូរ ៥០ ជួរ រួចទាញបន្ថែមពេលរមូរ** · **«ស៊ុមកក» ក្នុងរបា Slide** (merge រួច · PR #266)
L25159–25206 · `perf-check` · `list-render-scope.test.tsx` · `history-paging.test.tsx`
- លេខដែលវាស់បាន (`perf-check` · Chromium · ១២០០ ធាតុ · filter «ទាំងអស់»)

### [2.45.0] — 2026-09-29 · ZoeW ៖ **ការជូនដំណឹងលើទូរស័ព្ទ (Push) ទោះ App បិទ** · ZoeKeyGen `2.22.0` ៖ **ដាស់ push ភ្លាមក្រោយផ្ញើដំណឹង** (merge រួច · PR #267 ➜ PR #266)
L25207–25253 · `keygen-notice-test` · `push-server.test.ts` · `push-client.test.tsx`

### [2.44.0] — 2026-09-29 · ZoeKeyGen `2.21.0` ៖ **ផ្ញើដំណឹងទៅ ZoeW** · ZoeW ៖ **ដំណឹងពីអ្នកលក់ក្នុងផ្ទាំង 🔔** (merge រួច · PR #267 ➜ PR #266)
L25254–25297 · `keygen-notice-test` · `emu/license-seat-rules-test` · `seller-notices.test.tsx`
- ផ្លូវសារ ៖ ZoeKeyGen ➜ License Project ➜ ZoeW

### [2.43.0] — 2026-09-29 · ZoeW ៖ **ផ្ទាំងជូនដំណឹង 🔔 (ខាងស្តាំ)** · **logo ដូច App icon** · ZoeKeyGen `2.20.7` ៖ **logo ដូច App icon** (merge រួច · PR #266)
L25298–25360 · `version-bump-scope` · `app-icon-logo.test.tsx` · `notifications.test.tsx` · `list-paging.test.tsx`
- ល្បឿន APK · ធុងសំរាម · បញ្ជី ZTO (របាយការណ៍ ៖ «APK នៅតែអាក់ … បើក modal បញ្ជី ZTO និងធុងសំរាម អាក់អាក់» · «PWA រលូនល្អ ទាំង iOS និង Android»)

### សាកសេណារីយ៉ូ «ឧបករណ៍ពិត» ក្នុង Chromium ៖ SDK Firebase នៅទាញសម្រាប់ហាង Supabase (2026-10-02 · ZoeW 2.48.1)
L25361–25373 · `firebase-loader-gate.test.ts`

### Firebase ⇄ Supabase ៖ callback auth ចាស់ប្រណាំងនឹង backend ថ្មី · realtime WebSocket ព្យួរ (2026-10-02 · ZoeW 2.48.1)
L25374–25388 · `connection-recovery-test` · `registry-session-race.test.ts`

### Audit បណ្តាញ ៖ token Supabase ព្យួរ ➜ RPC ព្យួរគ្មានទីបញ្ចប់ (2026-10-02 · ZoeW 2.48.1)
L25389–25411 · `doc-scope-test` · `supabase-transport-hang.test.ts` · `supabase-account.test.tsx`

### សម្អាត HISTORY · announcements តែមួយ · audit `.md` (2026-10-02 · ឯកសារ · អ្នកយាម · ទិន្នន័យ feed តែប៉ុណ្ណោះ)
L25412–25432 · `version-check` · `version-bump-scope` · `repository-file-coverage` · `sw-client-wiring-test` · `doc-scope-test` · `action-binding-test` · `notifications.test.tsx`

### Handoff ក្រោយ merge PR #279 ៖ ផ្ទៀងស្ថានភាព និងវាស់ chunk `supabase-backend` (2026-10-02 · ឯកសារតែប៉ុណ្ណោះ)
L25433–25449

### CI របស់ PR #279 ៖ ភាពខុសគ្នា loader ដែលមានចេតនា (2026-10-02 · audit-tools និងឯកសារតែប៉ុណ្ណោះ)
L25450–25465 · `shared-fns` · `firebase-loader-gate.test.ts`

### Deep Audit 2.48.0 ៖ កំហុសដែល suite បៃតង (១៩៧ + ២) មិនឃើញ (2026-10-01)
L25466–25519 · `version-bump-scope` · `repository-file-coverage` · `supabase-datastore-test` · `doc-scope-test` · `supabase-functions-test` · `supabase-rls-test` · `ledger-clamp-symmetry-test`

### PR #278 ៖ `rules:check` ក្រហម ៖ ម៉ឺនុយ (...) ត្រូវ scroll-snap បិទ **ក្រោយ** harness បើក (2026-10-01 · `ZoeW/scripts/` តែប៉ុណ្ណោះ ➜ គ្មានការឡើងកំណែ)
L25520–25533

### `zoew-parity` ក្រហមលើ main ម្តងទៀត ៖ «13:00:01» ធៀប «13:00:00» មកពី **បង្អួចផ្ទុក** (2026-10-01 · `ZoeW/scripts/parity-deep.mjs`)
L25534–25555 · `keygen-biometric-test` · `shared-fns` · `layout-check` · `doc-scope-test` · `config-modal.test.tsx` · `push-server.test.ts` · `push-client.test.tsx`

### CI លើ main ក្រហម · Release APK ធ្លាក់ · CI GitHub យឺត ២៣ នាទី (2026-10-01 · `tools/audit-tools/` · `ZoeW/scripts/` · workflow តែប៉ុណ្ណោះ ➜ គ្មានការឡើងកំណែ)
L25556–25579 · `runall-runner-test` · `checker-coverage` · `exit-code-integrity`

### Supabase + កូដអញ្ជើញ ៖ អ្វីដែលការវាស់រកឃើញពេលបញ្ចប់ (2026-10-01 · ZoeW 2.46.0 · ZoeKeyGen 2.23.0)
L25580–25624 · `shared-fns` · `health-check-test` · `state-hygiene` · `secret-hygiene` · `checker-coverage` · `html-sink-escaping` · `sdk-surface` · `supabase-pg` · `keygen-supabase-admin-test` · `doc-scope-test` · `dom-hygiene` · `monotonic-gate-test` · `supabase-fake-server` · `tx-outcome-test`

### ឧបករណ៍បង្កើតអតិថិជនថ្មីលើ Firebase (2026-09-30 · `tools/` + `tools/audit-tools/` តែប៉ុណ្ណោះ ➜ គ្មានការឡើងកំណែ)
L25625–25669 · `firebase-provision-test` · `checker-coverage` · `exit-code-integrity`

### ការសម្រេច ៖ មិនផ្ទេរទៅ Supabase (2026-09-30)
L25670–25677

### APK splash · PTR លើ tablet ផ្តេក (2026-09-30 · ZoeW 2.45.8)
L25678–25695

### Deep audit 2.45.7 ៖ ការតភ្ជាប់ «ងាប់ស្ងាត់» លើ SDK ពិត · parity:deep ដែលលាក់ជំហានដែលធ្លាក់ (2026-09-30 · ZoeW 2.45.7)
L25696–25750 · `connection-state-fuzz-test` · `state-hygiene` · `connection-recovery-test` · `zoew-suite-test` · `html-sink-escaping` · `daily-collected-test` · `reconnect-ladder-test` · `clock-hygiene` · `emu/app-network-e2e-test`

### Push លើ APK ព្យួរ ៖ plugin Capacitor ជា thenable (2026-09-30 · ZoeW 2.45.6)
L25751–25767 · `push-client.test.tsx`

### Deep audit 2.45.5 ៖ `navigator.onLine` ដែលកុហក · អ្នកយាម parity ដែលគ្មាននរណារត់ (2026-09-30 · ZoeW 2.45.5 · ZoeKeyGen 2.22.1)
L25768–25821 · `netlify-config-scope-test` · `zoew-suite-test` · `idtoken-fixture` · `push-server.test.ts`

### Mutation testing ជុំ ២ ៖ ១៥ mutation + ៣ ផ្ទៀងផ្ទាត់ ➜ ចន្លោះ ៣ (ខ្សែភ្ជាប់ SW ↔ ទំព័រ) · control ១ (2026-09-29 · ZoeW 2.45.4)
L25822–25863 · `license-clock-trust-test` · `sw-install-integrity-test` · `perf-check` · `lookup-freshness-test` · `adaptive-link-test` · `lookup-prefetch-test` · `zoew-suite-test` · `license-network-pressure-test` · `sw-client-wiring-test` · `lookup-failure-identity-test` · `rules-duplicate-keys` · `field-shape-test` · `reconnect-ladder-test` · `zto-sync-banner-test` · `emu/crud-rules-flow`

### Mutation testing ផ្នែកបណ្តាញ ៖ ១៥ mutation ➜ ចន្លោះ ២ · equivalent ១ · control ១ (2026-09-29 · ZoeW 2.45.4)
L25864–25903 · `shared-fns` · `health-check-test` · `connection-recovery-test` · `zoew-suite-test` · `history-patch-retry-test` · `lookup-failure-identity-test` · `network-timeout-test` · `monotonic-gate-test` · `reconnect-ladder-test` · `sw-revalidation-timeout.test.ts`

### `run-all.sh` ស្របគ្នា · state ដែលបន្តបាន (2026-09-28 · ឧបករណ៍ប៉ុណ្ណោះ ➜ គ្មានការឡើងកំណែ App)
L25904–25926 · `license-seat-test` · `hang-guard` · `runall-runner-test` · `checker-coverage` · `version-bump-scope` · `doc-scope-test` · `exit-code-integrity`

### meta-checker លើសពិដាន ៣០០ វិ. ក្រោយ 2.42.8 ៖ `exit-code-integrity` រត់កូនជាជួរ · timeout ត្រូវរាប់ជា «ធ្លាក់ត្រឹមត្រូវ»
L25927–25950 · `hang-guard` · `money-guardian-test` · `checker-coverage` · `write-stall-guard-test` · `exit-code-integrity`

### Deep audit 2.42.7 ៖ ហេតុអ្វី checker ១៨៣ បៃតងលើកំហុស ៦
L25951–25976 · `sw-install-integrity-test` · `money-guardian-test` · `sentry-load-race-test` · `history-patch-retry-test` · `cleanup-interrupt-atomicity-test` · `tx-outcome-test` · `emu/crud-rules-flow`

### `disconnect` ដែល server អនុវត្តរួច (2.42.6) ៖ ហេតុអ្វី checker ទាំងអស់មើលមិនឃើញ
L25977–25987 · `money-guardian-test` · `tx-outcome-test` · `emu/tx-disconnect-emu-test`

### Sentry storm (2.42.6)
L25988–25995 · `connection-recovery-test`


## 📦 ផ្នែក ៨ — កំណត់ត្រា React ៖ ZoeW `2.50.0` ➜ `2.50.264`

L25996–25999

### ZoeW [2.50.264] · ZoeKeyGen [2.24.60] — 2026-12-13 · 🧮 «យករួច» ៖ ការបិទ និងការលុបជួរដដែលពីឧបករណ៍ពីរព្រមគ្នា មិនបាត់កញ្ចប់ពីស្ថិតិ (A626) · 📦 Service Worker មិនលាយឯកសារ deploy ថ្មីចូល cache ចាស់ (A639) · 💰 ចម្លើយធុងសំរាមបាត់ មិនដាក់កញ្ចប់ត្រឡប់ចូលប្រវត្តិ (A640) · ⚠️ អ្នកយាមចំនួនកញ្ចប់មិនរោទ៍ខុសក្រោយ Reset (A641) · 🖨️ ចាកចេញលុបលេខទូរស័ព្ទពីរបាព្រីន (A642) · 💰 ការសម្អាតដែល App ឈប់កណ្តាលផ្លូវលើថ្ងៃគ្មាន ring កាត់ថ្ងៃម្តងពេលបើកវិញ (A647) · 📦 បើកវិញ offline លើជួរដែលឧបករណ៍ផ្សេងលុប មិនជាប់ «រង់ចាំផ្ទៀងផ្ទាត់» (A648) · 🧮 ស្តារកញ្ចប់បិទលើថ្ងៃដែលមានកញ្ចប់យករួចស្រាប់ រាប់ក្នុង «យករួច» (A654) · 🧮 «យករួច» ដែល rules បដិសេធ ឈប់ព្យាយាមគ្មានឈប់ (A657)
L26000–26036 · `money-reality-check` · `emu/supabase-rules-parity-test` · `emu/scan-operation-rules-test` · `three-device-recovery.test.ts` · `cleanup-trash-unreadable.test.ts` · `license-seat-stage.test.ts` · `supabase-zto-import-perf.test.ts` · `sw-miss-deploy-gate.test.ts` · `zto-lock.test.ts` · `push-server.test.ts` · `label-printer.test.ts` · `pickup-close-plan.test.ts` · `license-invitations-server.test.ts` · `claim-clock-boundaries.test.ts` · `zto-palm-shared.test.ts` · `package-count-guard.test.ts` · `cleanup-deduct-order.test.ts` · `close-pickup-key-race.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.263] — 2026-12-13 · 🖨️ ព្រីនស្លាកលេខទូរស័ព្ទ និងតម្លៃលើម៉ាស៊ីន Niimbot ភ្លាមក្រោយស្កេន (ផ្លូវ NiimBlue) · 📱 Android ៖ ម៉ឺនុយ … · ⋮ បើកបានពេលកំពុងស្វែងរកលេខទូរស័ព្ទ (A636 · A637)
L26037–26054 · `history-menu-dismiss-test` · `more-menu-scroll.test.ts` · `more-menu-follow.test.ts` · `more-menu-keyboard-close.test.ts` · `label-printer.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.262] — 2026-12-13 · 📱 iPhone App លើ Home Screen ៖ បញ្ជីប្រវត្តិដល់បាតពេលរបា Tab លាក់ · របា Tab លាក់/បង្ហាញតាមទិសម្រាមដៃ · ម៉ឺនុយ ⋮ · … នៅជាប់ប៊ូតុង (A630–A635)
L26055–26066 · `gesture-test` · `panel-motion-test` · `history-menu-dismiss-test` · `layout-thrash` · `more-menu-follow.test.ts` · `chrome-autohide-intent.test.tsx` · `ios-home-card-foot.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.252] — 2026-12-12 · 📦 ការសម្អាតស្វ័យប្រវត្តិមិនបាត់កញ្ចប់ពេលអានធុងសំរាមបរាជ័យ · អ្នកយាមចំនួនកញ្ចប់ (A629)
L26067–26078 · `cleanup-trash-unreadable.test.ts` · `package-count-guard.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.251] — 2026-12-12 · 📱 PWA Android ៖ កាតប្រវត្តិឈរលើ keyboard · iPhone ៖ របា Tab លាក់/បង្ហាញតាមទិសអូស (A627 · A628)
L26079–26090 · `android-web-keyboard.test.tsx` · `chrome-autohide-intent.test.tsx` · `keyboard-tabbar.test.tsx` · `forbidden-zone-lock.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.249] — 2026-12-11 · 📱 APK Android ៖ ✍️ Sign ផ្ញើទៅ ZTO បន្តពេលចេញពី App ភ្លាម (A621)
L26091–26103 · `palm-sign-outbox.test.tsx` · `native/sign-keep-alive.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.248] — 2026-12-11 · 🔒 ផ្ទាំងផ្ទៀងផ្ទាត់វគ្គ ៖ App Android មិនលោតពេលបើកទូរស័ព្ទពីការដេក · iPhone ផ្ទៀងម៉ោង Server លឿនជាង (A619 · A620)
L26104–26117 · `periodic-network-guard-test` · `state-hygiene` · `reconnect-ladder-test` · `clock-hygiene` · `session-wake-clock.test.tsx` · `native/boot-clock.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.247] — 2026-12-11 · 📱 iPhone · iPad App លើ Home Screen ៖ កាតប្រវត្តិឈប់លើបន្ទាត់ Home · Scrollbar ដល់បាត · Auto-hide មិនលោតបញ្ជី · ✍️ Sign ចុចម្តងពេល keyboard បើក (A616 · A617 · A618)
L26118–26127 · `panel-motion-test` · `modal-keyboard-button-tap.test.tsx` · `ios-home-card-foot.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.246] — 2026-12-11 · 📱 iPhone · iPad App លើ Home Screen ៖ របាម៉ោងលាបពណ៌ navbar ជំនួសផ្ទៃព្រិល · របា Tab ជាគ្រាប់កញ្ចក់អណ្តែត · កាតប្រវត្តិដល់បាត (A613 · A614 · A615)
L26128–26138 · `layout-check`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.245] — 2026-12-10 · 📱 iPhone · iPad App លើ Home Screen ៖ ក្បាល ☰ · 🔔 ចេញពីផ្ទៃព្រិល · navbar iPad ផ្តេកចេញពីក្រោមម៉ោង · របា Tab ស្តើងជាង · 📥 បញ្ជី ZTO បើកស្រាប់ · 🔒 ចាក់សោពេលបើក App បិទតាមលំនាំដើម · 🔑 ប្តូរ PIN (A608 · A609 · A610 · A611 · A612)
L26139–26150 · `layout-check`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.244] — 2026-12-10 · 📱 iPhone (iOS 26 ឡើង) ៖ logo និងចំណងជើង navbar ចេញពីផ្ទៃព្រិលក្រោមរបាម៉ោង (A607)
L26151–26160 · `layout-check`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.243] · ZoeKeyGen [2.24.59] — 2026-12-10 · 🧭 ភ្ជាប់ហាង និង API ស្វែងរកបានងាយ (សំណើម្ចាស់គម្រោង)
L26161–26174 · `money-cookie-blob` · `next-step-prompt.test.tsx` · `pin-setup-confirm.test.tsx` · `zto-lock.test.ts` · `zto-palm-login.test.tsx` · `keygen-invite-zto-link.test.ts` · `apps-script-key-encrypted.test.tsx` · `lookup-modes.test.tsx` · `setup-lookup.test.tsx`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.242] — 2026-12-10 · 🧹 ការសម្អាត «ត្រឡប់» ពេលបណ្ដាញដាច់ លែងរោទិ៍ Sentry ប្រាក់ក្លែង (A605)
L26175–26182 · `cleanup-deduct-order.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.241] · ZoeKeyGen [2.24.58] — 2026-12-04 · 💵 ចំណូលយករួចមិនដកស្ទួន · កែស្ថិតិខែចាស់ · ស្កេន Supabase ដែល Server បដិសេធ · 🔐 Sentry លាក់កូដអញ្ជើញ License · ត្រាបិទជួរ (A591–A595 · A602–A604)
L26183–26196 · `secret-hygiene` · `zto-certs-waiter-deadline.test.ts` · `row-closed-at-stamp.test.ts` · `collected-deduction-landed.test.ts` · `zto-lock.test.ts` · `push-server.test.ts` · `supabase-scan-refusal-evidence.test.ts` · `manual-adjust-old-month.test.ts` · `scan-queue.test.tsx`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.240] — 2026-12-03 · 📏 ខ្សែរមូរ APK នៅក្នុងស៊ុមតារាង (A590)
L26197–26204 · `scroll-thumb.test.tsx`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.239] — 2026-12-03 · 🔎 របៀបស្កេន «មើលលេខ» ជំនួសការបោះពុម្ពស្លាក (A589)
L26205–26213 · `layout-check` · `print-relayout.test.tsx` · `phone-view-scan.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.238] — 2026-12-03 · 🔁 Login ម្ដងទៀតក្រោយវគ្គផុត មិនបញ្ឈប់ការសរសេរ (Supabase) · `websocket-driver` 0.8.3 · CI PR #447 (A586 · A587 · A588)
L26214–26223 · `payload-schema` · `scan-remove-mode-test` · `connection-recovery-test` · `item-money-integrity-test` · `supabase-purge-relogin.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.237] — 2026-12-03 · 🖨️ ស្កេនកញ្ចប់ ➜ បោះពុម្ពស្លាកលេខទូរស័ព្ទភ្លាម ក្នុងផ្ទាំងបោះពុម្ពស្លាក (A585)
L26224–26234 · `layout-check` · `pin-prompt-test`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.236] — 2026-12-03 · 📥 ស្កេនចូលជួរពេលភ្ជាប់ API Lookup ៖ បញ្ចូលកញ្ចប់ដែលរកឃើញម្តងទាំងអស់ · ប្រភព VN/CN ពី ZTO (A583 · A584)
L26235–26246 · `supabase-money-multishop-test` · `money-cookie-blob` · `layout-check` · `emu/money-multidevice-emu-test` · `lookup-list-lifecycle.test.ts` · `zto-lock.test.ts` · `zto-palm-server.test.ts` · `scanner-modal-queue.test.tsx` · `zto-placeholder-phone.test.tsx` · `lookup-late-answer-busy.test.ts` · `session-switch-fuzz.test.ts` · `scan-queue.test.tsx`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.235] — 2026-11-29 · 🔁 ZTO ៖ កញ្ចប់បិទដែល ZTO ឆ្លើយ «មិនច្បាស់» ពិនិត្យម្តងទៀតម៉ោងម្តង (A581) · Palm ៖ ធុងសំរាម «ត្រឡប់» ៨ ថ្ងៃបាន 🔒 (A582)
L26247–26255 · `zto-sign-evidence-refresh.test.ts` · `zto-lock.test.ts` · `zto-returned-evidence-age.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.234] — 2026-11-27 · 🗑️ ឧបករណ៍ច្រើនសម្អាតធុងសំរាមព្រមគ្នា ៖ ឧបករណ៍ដែលមកក្រោយមិនជាប់ «ការសរសេររង់ចាំ» · Sentry money ខុសពី cleanup ដែលអានបរាជ័យ (A576 · A577 · A578)
L26256–26265 · `pickup-cleanup-collected-race.test.ts` · `supabase-purge-source-conflict.test.ts` · `purge-restore-registry-race.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.233] — 2026-11-26 · 🌙 ពណ៌ងងឹត (Dark mode) ៖ ☰ ➜ ឧបករណ៍ ➜ «🎨 រូបរាង» (A575)
L26266–26275 · `dark-theme.test.tsx`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.232] — 2026-11-26 · 🔄 ស្តារ ៖ URL Server ស្តង់ដារ និងសារពិតពេល Server/ហាងមិនត្រូវគ្នា (A574)
L26276–26284 · `backend-url-canonical.test.ts` · `zto-trash-mode-shop.test.ts` · `zto-restore-proof.test.ts` · `zto-restore-verification.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeKeyGen [2.24.57] — 2026-11-26 · 🏪 កំណត់ការស្តាររបស់ហាង Supabase ក្នុង ZoeKeyGen (A573)
L26285–26292 · `keygen-supabase-admin-test` · `supabase-rls-test` · `supabase-admin-restore-policy.pg.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.231] · ZoeKeyGen [2.24.56] — 2026-11-26 · 🔄 ស្តារ ៖ សារពិតពេលហាងគ្មានការកំណត់ស្តារ (A570) · លុប function ស្លាប់ ២ (A571)
L26293–26301 · `function-surface-test` · `daily-collected-test` · `zto-trash-mode-shop.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.230] — 2026-11-25 · ការបិទដោយភស្តុតាង ZTO (✍️ Sign · auto-close · ទាញបញ្ជី · ការងារ Sign យឺត) ចុះថ្ងៃ Sign ពិត ➜ «ចំណូលប្រចាំថ្ងៃ (តាមថ្ងៃយក)» ត្រឹមថ្ងៃ (A568 · A569)
L26302–26312 · `zto-palm-sign.test.tsx` · `palm-sign-close-day.test.ts` · `zto-close-sign-day.test.ts` · `zto-lock.test.ts` · `zto-palm-sign-server.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.229] — 2026-11-24 · ការកែទឹកប្រាក់ ៖ witness ជំហាន settle សម្រេចតាម token (A564) · ការបិទកញ្ចប់ដែលមិនដែលចុះ ៖ ចប់ journal pickup ដោយភស្តុតាង (A565) · លុប constant ស្លាប់ ៣
L26313–26321 · `cleanup-interrupt-atomicity-test` · `tx-outcome-test` · `emu/crud-rules-flow` · `pickup-close-plan.test.ts` · `price-edit-unknown.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.228] — 2026-11-23 · ជួរ «យករួច» ដែល server ឆ្លើយ `idle` មិនកាន់ slot RPC ក្រុមរៀងរាល់ជុំ (A558) · backoff ការសរសេរ Supabase តាមការសរសេរនីមួយៗ (A559) · COD/DOD ពីបញ្ជី ZTO ជាសេន (A557)
L26322–26330 · `zto-list-sync-test` · `supabase-write-retry-backoff.test.ts` · `zto-list-money-cents.test.ts` · `pickup-cleanup-batch.test.ts` · `zto-list-money-cents.pg.test.ts` · `zto-lock.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.227] — 2026-11-23 · កញ្ចប់ «យករួច» ចូលធុងសំរាមជាក្រុមលើ Supabase · ម៉ោង Sign ZTO ពេលបញ្ចូល · សារសម្អាតមួយ
L26331–26339 · `supabase-rls-test` · `pickup-cleanup-batch.test.ts` · `cleanup-sweep-batch.test.ts` · `supabase-zto-import-perf.test.ts` · `supabase-pickup-cleanup.pg.test.ts` · `session-switch-fuzz.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.226] — 2026-11-23 · Supabase រក្សាទុកការស្កេន និងបញ្ជី ZTO តាម RPC `zoe_scan_commit_v1` តែមួយ
L26340–26347 · `supabase-rls-test` · `supabase-zto-import-perf.test.ts` · `zto-lock.test.ts` · `supabase-scan-commit.pg.test.ts` · `session-switch-fuzz.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.225] — 2026-11-22 · បញ្ចូលបញ្ជី ZTO លើ Supabase តាមលំដាប់ និងផ្អាកការសម្អាតស្វ័យប្រវត្តិពេលកំពុងបញ្ចូល
L26348–26355 · `zto-list-sync-test` · `supabase-zto-import-perf.test.ts` · `zto-lock.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.224] — 2026-11-22 · បំបាត់ `57014` statement timeout លើ Supabase ពេលបញ្ចូលបញ្ជី ZTO (SQL + Client)
L26356–26363 · `repository-file-coverage` · `supabase-zto-import-perf.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.223] — 2026-11-22 · កាត់បន្ថយបន្ទុក CPU Supabase ពេលបញ្ចូលបញ្ជី ZTO (Client + SQL)
L26364–26371 · `supabase-datastore-test` · `supabase-rls-test` · `supabase-zto-import-perf.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### ZoeW [2.50.222] · ZoeKeyGen [2.24.55] — 2026-11-20 · Deep audit ប្រព័ន្ធទាំងមូល (លុយ · ស្តារ · សុវត្ថិភាព · ZTO · Android · PWA)
L26372–26380 · `deep-audit-matrix-and-scale.test.ts` · `zto-lock.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.221] — 2026-11-19 · ការការពារ Claim និង Registry
L26381–26386
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.220] — 2026-11-19 · ការការពារ claim Barcode ស្ទួន
L26387–26392
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.219] — 2026-11-19 · ស្ថិតិយកពេលបិទកញ្ចប់
L26393–26398 · `close-pickup-key-race.test.ts`
- អ្វីដែលខុសពីមុន · អ្នកយាម · សកម្មភាពដែលត្រូវធ្វើដោយដៃ

### [2.50.218] — 2026-11-19 · រូប QR និង Activation Key
L26399–26402

### [2.50.217] — 2026-11-19 · ការបោះបង់ជុំពិនិត្យ Supabase
L26403–26406

### [2.50.216] — 2026-11-19 · ការពិនិត្យសុខភាពពេលផ្លាស់ប្ដូរការតភ្ជាប់
L26407–26410

### [2.50.215] — 2026-11-19 · ភ្លើងកាមេរ៉ា និងសេចក្ដីសរុប Barcode
L26411–26416

### [2.50.214] — 2026-11-19 · ប៊ូតុងពិនិត្យ Palm និង Config Lookup
L26417–26420

### [2.50.213] — 2026-11-19 · ពិដានពេល Health Check
L26421–26424

### [2.50.212] — 2026-11-19 · Health Check ក្រោយភ្ជាប់បណ្ដាញវិញ
L26425–26428

### [2.50.211] — 2026-11-19 · Health Check និង ZTO Palm
L26429–26432

### ZoeW [2.50.210] · ZoeKeyGen [2.24.54] — 2026-11-19 · លទ្ធផលគណនី និងកូដដែលកំពុងរៀបចំ
L26433–26440

### ZoeW [2.50.209] · ZoeKeyGen [2.24.53] — 2026-11-19 · របាយការណ៍ បញ្ជូនការកំណត់ និងការរៀបចំ APK
L26441–26449

### ZoeW [2.50.208] · ZoeKeyGen [2.24.52] — 2026-11-18 · កាមេរ៉ា ការអញ្ជើញ និងភាពត្រឹមត្រូវនៃឯកសារ
L26450–26458

### ZoeW [2.50.207] — 2026-11-18 · ភាពស្រស់នៃផ្ទាំងជូនដំណឹង
L26459–26466 · `notifications.test.tsx`

### ZoeKeyGen [2.24.51] — 2026-11-18 · ស្ថានភាពការអញ្ជើញច្បាស់លាស់
L26467–26474 · `license-invitations-seller.test.ts` · `keygen-secure-inventory.test.ts`

### ZoeW [2.50.206] — 2026-11-15 · ការសង្គ្រោះ Legacy ដែលមានភស្តុតាងពេញ
L26475–26486

### ZoeW [2.50.205] — 2026-11-15 · ការសង្គ្រោះក្រោយ Restore និងការភ្ជាប់ពេលទិន្នន័យជាប់
L26487–26496

### ZoeW [2.50.204] — 2026-11-14 · សិទ្ធិស្តារដែល DB ផ្ទៀងបាន
L26497–26504

### ZoeW [2.50.203] · ZoeKeyGen [2.24.50] — 2026-11-14 · ស្តារតាមភស្តុតាង និងការពារវគ្គបណ្ដាញ
L26505–26513

### ZoeW [2.50.202] · ZoeKeyGen [2.24.49] — 2026-11-14 · បញ្ជីឧបករណ៍សុវត្ថិភាព និងពណ៌ប៊ូតុង
L26514–26525 · `license-invitation-default-ui-test` · `keygen-secure-inventory.test.ts`

### ZoeW [2.50.201] — 2026-11-13 · ទំហំប៊ូតុងការអញ្ជើញ
L26526–26532

### ZoeW [2.50.200] · ZoeKeyGen [2.24.48] — 2026-11-13 · ផ្ទៀង CI ការអញ្ជើញ
L26533–26539

### ZoeW [2.50.199] · ZoeKeyGen [2.24.47] — 2026-11-13 · ការអញ្ជើញអាជ្ញាប័ណ្ណ និងសំណើរង់ចាំ
L26540–26554 · `license-invitation-default-ui-test` · `license-invitations-seller.test.ts` · `license-invitations-server.test.ts` · `license-invitations.test.ts`

### ZoeW [2.50.198] — 2026-11-13 · ប្រមូលឧបករណ៍តេស្ត និងឯកសារ
L26555–26562

### ZoeKeyGen [2.24.46] — 2026-11-13 · ចេញ Key សុវត្ថិភាពដោយមានការណែនាំ
L26563–26571

### ZoeKeyGen [2.24.45] — 2026-11-13 · ផ្ទៀង cache មុនប្ដូរ marker
L26572–26580

### 2026-11-13 · បរិបទ runtime របស់ License stage (Server)
L26581–26588 · `license-seat-runtime-context.test.ts`

### ZoeW [2.50.197] · ZoeKeyGen [2.24.44] — 2026-11-13 · រៀបចំសោសាធារណៈ Receipt
L26589–26596 · `receipt-public-config.test.ts`

### ZoeW [2.50.196] — 2026-11-12 · PIN និងការចាកចេញពីផ្ទាំងឧបករណ៍
L26597–26606 · `license-clock-recovery.test.ts`

### ZoeKeyGen [2.24.43] — 2026-11-12 · ផ្ទេរសុពលភាព legacy ទសភាគ
L26607–26613

### ZoeKeyGen [2.24.42] — 2026-11-12 · បន្តសុពលភាពជាមួយម៉ោងទសភាគ
L26614–26620

### [2.50.195] · ZoeKeyGen [2.24.41] — 2026-11-12 · ផ្ទៀងវគ្គ និងព្រំដែនប្រតិបត្តិការ
L26621–26638

### [2.50.194] · ZoeKeyGen [2.24.40] — 2026-11-10 · ម៉ោងដែលផ្ទៀងបានលើតំណសាក PR
L26639–26646

### [2.50.193] — 2026-11-09 · សិទ្ធិកាន់កាប់ recovery និងលំដាប់ realtime
L26647–26656

### [2.50.192] · ZoeKeyGen [2.24.39] — 2026-11-09 · ស្តារស្ថិតិ និងការពារភស្តុតាងជំនាន់
L26657–26666

### [2.50.191] · ZoeKeyGen [2.24.38] — 2026-11-09 · ម្ចាស់កាមេរ៉ា ការងារហាង និងសំណើចូលប្រើ
L26667–26679

### [2.50.190] — 2026-11-09 · ផ្ទៀង session API និងសោ ZTO
L26680–26687

### [2.50.189] — 2026-11-09 · បន្តផ្ទុកប្រវត្តិក្រោយផ្ទៀងវគ្គ
L26688–26697 · `history-paging.test.tsx` · `history-observer-session-recovery.test.tsx` · `forbidden-zone-lock.test.ts`

### [2.50.188] · ZoeKeyGen [2.24.37] — 2026-11-08 · ម៉ោងដែលផ្ទៀងបាន និងការស្ដារការងារ
L26698–26709 · `zto-list-sync-test` · `zto-sync-banner-test`

### [2.50.187] — 2026-11-07 · ព្រំដែនពេលរំលឹកកញ្ចប់ជិតត្រឡប់
L26710–26717 · `push-server.test.ts`

### [2.50.186] · ZoeKeyGen [2.24.36] — 2026-11-06 · សុវត្ថិភាពវគ្គស្វែងរក និងសាខា Palm
L26718–26729 · `zto-list-sync-test` · `zto-sync-banner-test` · `zto-lock.test.ts`

### [2.50.185] — 2026-11-06 · ភស្តុតាងត្រឡប់តាមវដ្តកញ្ចប់
L26730–26737

### [2.50.184] · ZoeKeyGen [2.24.35] — 2026-11-06 · ម៉ោង Server តាម JSON
L26738–26745

### [2.50.183] — 2026-11-06 · សមកាលកម្មម៉ោង license
L26746–26751

### [2.50.182] — 2026-11-05 · រំលឹកកញ្ចប់ និងការបោសភស្តុតាង
L26752–26759

### [2.50.181] · ZoeKeyGen [2.24.33] — 2026-11-05
L26760–26769

### [2.50.180] · ZoeKeyGen [2.24.32] — 2026-11-01 · ការកែតាម deep audit សម្រាប់ពិនិត្យក្នុង Draft PR
L26770–26849 · `zto-list-sync-test` · `app-lock-test` · `price-edit-abort-test` · `state-hygiene` · `keygen-session-security-test` · `returned-trash-retention-test` · `toast-action-truth-test` · `keygen-notice-test` · `comments` · `keygen-supabase-admin-test` · `daily-collected-test` · `strip-comments` · `user-guide-test` · `supabase-fake-server` · `item-money-integrity-test` · `keylist-consistency-test` · `repository-contract-test` · `clock-hygiene` · `emu/license-seat-rules-test` · `scan-finalize-month-ring.test.ts` · `scan-evidence-owner-exit-provable.test.ts` · `price-operation-resume.test.ts` · `pickup-context-creation-race.test.ts` · `born-closed-public-baseline.test.ts` · `scan-evidence-owner-exit-budget.test.tsx` · `purge-deduction-pending.test.ts` · `reclaim-strips-trash-claim.test.ts` · `supabase-journal-recovery.test.ts` · `scan-evidence.test.ts` · `app-lock-ownership-fixes.test.ts` · `scan-reboot-closure.test.ts` · `scan-price-admission.test.ts` · `zto-lock.test.ts` · `ledger-op-ring.test.ts` · `scan-evidence-live-lock.test.ts` · `zto-import-lanes.test.ts` · `palm-sign-outbox-store-unit.test.ts` · `scan-evidence-owner-exit.test.tsx` · `zto-palm-sign-e2e.test.tsx` · `palm-sign-outbox-idb.test.ts` · `supabase-original-tenant.pg.test.ts` · `supabase-scan-month-token.test.ts` · `supabase-update-contract.test.ts` · `zto-palm-sign-server.test.ts` · `price-operation-lock.test.ts` · `push-client.test.tsx` · `native-receipt-retention.test.ts` · `palm-sign-outbox.test.tsx` · `price-edit-unknown.test.ts` · `setup-lookup.test.tsx` · `native-durable-write.test.ts` · `session-switch-fuzz.test.ts` · `push-online-resync.test.ts` · `registry-purge-large-group-native.test.ts` · `palm-sign-reservation.test.ts` · `pickup-reset-definite-outcome.test.ts` · `native/sign-camera-cleanup.test.tsx` · `native/scan-beep.test.ts` · `native/capture-cleanup-plugin.test.ts`

### [2.50.179] — 2026-10-31 · រក្សាភស្តុតាង born-closed import និងរាប់សារនាំចូលត្រឹមត្រូវ (A475–A478)
L26850–26863

### [2.50.178] — 2026-10-31 · Palm cleanup រង់ចាំភស្តុតាង collected មុនផ្លាស់ជួរ (A474)
L26864–26876

### [2.50.177] — 2026-10-31 · សម្រប write ខែពេល import ស្របគ្នា និងរក្សា pending evidence (A472)
L26877–26889

### [2.50.176] — 2026-10-29 · ZoeW + ZoeKeyGen ៖ trash claim · ledger lifecycle · Palm completeness · License release fence · pending evidence និង pickup Reset (A445–A464)
L26890–26915 · `zoew-suite-test`

### [2.50.175] — 2026-10-28 · ZoeW + ZoeKeyGen ៖ Deep audit ៩ — លុយក្រោយចម្លើយបាត់ · listener តាមវគ្គ · Setup Link កូដ ១៦ តួ · License ដោះឧបករណ៍ · ZTO · checker ក្លែង (A417–A444)
L26916–26942 · `supabase-money-multishop-test` · `license-seat-test` · `license-clock-trust-test` · `css-classes` · `secret-hygiene` · `license-grace-test` · `keygen-session-security-test` · `setup-link-browser-test` · `keygen-supabase-admin-test` · `setup-link-roundtrip-test` · `emu/money-multidevice-emu-test` · `emu/license-seat-rules-test` · `zto-recheck-bar-first.test.tsx` · `tx-outcome-unknown-report.test.ts` · `ledger-replay-companion.test.ts` · `zto-sweep-prefetch.test.ts` · `apps-script-key-redaction.test.ts` · `session-listener-scope.test.ts` · `registry-session-race.test.ts` · `auth-flow-race.test.ts` · `backend-switch-late-sdk.test.ts` · `native-lost-ack-resend.test.ts` · `restore-resync-read-gate.test.ts` · `setup-link-hashchange.test.tsx` · `tx-outcome-unknown-wiring.test.ts` · `supabase-ledger-replay-companion.test.ts` · `zto-sweep-page-shapes.test.ts` · `close-pickup-key-race.test.ts`

### [2.50.174] — 2026-10-28 · ZoeW ៖ ហាង Supabase ចាកចេញភ្លាមពេលប្តូរពាក្យសម្ងាត់ · ការកែក្នុង Dashboard មកដល់ឧបករណ៍ (A415)
L26943–26956 · `supabase-datastore-test` · `supabase-app-network-e2e-test` · `supabase-rls-test` · `supabase-poll-starvation.test.ts` · `supabase-session-revoked.test.ts`

### [2.50.173] — 2026-10-28 · ZoeW + ZoeKeyGen ៖ Phase B ជុំ ៥ — compat ដែលនៅសល់ដកចេញ · ការស្តារដែលជួរ prepare បាត់កូដបញ្ចប់បាន (A412–A413)
L26957–26982 · `restore-finalization-fence-test` · `supabase-rls-test` · `revenue-fuzz-test` · `emu/restore-deadlock-test` · `emu/restore-mutation-emu-test` · `emu/crud-rules-flow` · `compat-paths-gone.test.ts`

### [2.50.172] — 2026-10-28 · ZoeW ៖ Phase B ជុំ ៤ — ផ្នែកលុយ compat ដកចេញ (A411)
L26983–27001 · `money-guardian-test` · `policy-test` · `field-shape-test` · `item-level-rows-gone.test.ts`

### [2.50.171] — 2026-10-28 · ZoeW ៖ Phase B ជុំ ៣ — Header Lookup ធម្មតាដកចេញ (A410)
L27002–27020 · `lookup-config-secret-test` · `lookup-plain-header-gone.test.tsx` · `zto-lock.test.ts`

### [2.50.170] — 2026-10-28 · ZoeW ៖ Phase B ជុំ ២ — compat ដែលប៉ះ rules ដកចេញ (A409)
L27021–27042 · `emu/restore-deadlock-test` · `emu/app-writes-rules-test` · `emu/supabase-rules-parity-test` · `zto-trash-mode-devices.test.ts` · `zto-final-marks.test.tsx` · `native-recovery-plain-cas.test.ts` · `cleanup-resume-session.test.ts`

### [2.50.169] — 2026-10-28 · ZoeW ៖ Phase B ជុំ ១ — ផ្លូវ compat ចាស់ដែលមិនប៉ះ rules ដកចេញ (A408)
L27043–27062 · `sw-backend-chunk-test` · `zto-barcode-shape.test.ts` · `biometric-no-device-mode.test.tsx` · `native/zto-preflight.test.ts`

### [2.50.168] — 2026-10-28 · ZoeW ៖ PIN ផ្ទៀងតែ hash PBKDF2 · ការណែនាំ Login ZTO ប្រើស្លាកពិត (A405–A406)
L27063–27081 · `keygen-pin-flow-test` · `shared-fns` · `app-lock-test` · `pin-prompt-test` · `doc-scope-test` · `biometric-unlock-test` · `user-guide-test` · `pin-salted-hash-only.test.ts`

### [2.50.167] — 2026-10-27 · ZoeW ៖ Barcode មួយមានម្ចាស់ការផ្លាស់ទីតែមួយ (claim ក្នុងជួរប្រវត្តិ) · transaction ដែលបណ្តាញកាត់មិនរារាំង · ការរក្សាទុកដែលចម្លើយបាត់សម្រេចតាម server · ម៉ាស៊ីនស្កេនផ្អាក · Tab ច្រើន · License/SW · Sentry · ZTO · Supabase · checker · Sentry Loader និង DSN · «យករួច» តាមប្រាក់ · key Apps Script អ៊ិនគ្រីប (A362–A404)
L27082–27118 · `sentry-load-race-test` · `security-guard-test` · `emu/crud-rules-flow` · `three-device-recovery.test.ts` · `breadcrumb-redaction-copy.test.ts` · `zto-signed-mismatch-age.test.ts` · `zto-list-close-restore-basis.test.ts` · `setup-link-dsn-pin.test.ts` · `supabase-stale-server-time.test.ts` · `native-live-failure.test.ts` · `pickup-stats-measurable.test.ts` · `tx-updater-throw.test.ts` · `cleanup-applied-foreign-op.test.ts` · `supabase-cross-tab-journal.test.ts` · `scan-save-unknown.test.ts` · `price-edit-unknown.test.ts` · `session-switch-fuzz.test.ts` · `uncollected-restore-window.test.ts`

### [2.50.166] — 2026-10-27 · ZoeW ៖ Deep audit ៧ — ប្រាក់ពហុឧបករណ៍ · ZTO Sign/ត្រឡប់ · tab ហាងខុសគ្នា
L27119–27139 · `trash-modal-test` · `doc-scope-test` · `emu/crud-rules-flow`

### [2.50.165] — 2026-10-27 · ZoeW និង ZoeKeyGen ៖ លាក់សោ · បណ្ដាញ · ស្តារ · សាលក្រម ZTO
L27140–27161

### [2.50.164] — 2026-10-27 · ZoeW ៖ ពិដាន health និងបោះបង់សំណើ Sign ដើម
L27162–27182 · `supabase-health-observation.test.ts` · `palm-sign-restart.test.ts`

### [2.50.163] — 2026-10-26 · ZoeW ៖ ភស្តុតាងបណ្ដាញ និងសំបក offline
L27183–27213 · `wiring` · `state-hygiene` · `clock-hygiene`

### [2.50.162] — 2026-10-26 · ZoeW ៖ Deep audit ប្រចាំថ្ងៃ — cleanup · ស្ថានភាពពិត · session · ជូនដំណឹង (A318–A328)
L27214–27238

### [2.50.161] — 2026-10-26 · ZoeW ៖ ម៉ឺនុយសកម្មភាព Sign បង្រួម (A317)
L27239–27252 · `queued-sign-photo-layout.test.ts` · `queued-sign-photo-ui.test.tsx`

### [2.50.160] — 2026-10-26 · ZoeW ៖ ចំនួនកញ្ចប់នៅទំព័រស្កេន (A312)
L27253–27268 · `zto-palm-sign.test.tsx` · `list-render-scope.test.tsx` · `session-switch-fuzz.test.ts`

### [2.50.159] — 2026-10-26 · ZoeW ៖ កាលកំណត់ queue និងលុបការងារអចិន្ត្រៃយ៍
L27269–27287 · `clock-hygiene`

### [2.50.158] — 2026-10-25 · ZoeW ៖ រក្សាភស្តុតាង Sign ពេលពិនិត្យថ្មីមិនបាន (A311)
L27288–27304 · `palm-sign-outbox.test.tsx` · `queued-sign-photo-layout.test.ts` · `queued-sign-photo-ui.test.tsx`

### [2.50.157] — 2026-10-25 · ZoeW ៖ បញ្ជី Sign ស្រួលប្រើ និងផ្ទៀងប្រាក់តាមថ្ងៃស្កេន (A309–A310)
L27305–27322 · `palm-sign-outbox-idb.test.ts` · `lookup-modes-money.test.ts` · `money-multidevice-oracle.test.ts` · `palm-sign-outbox.test.tsx` · `queued-sign-photo-layout.test.ts` · `queued-sign-photo-ui.test.tsx`

### [2.50.156] — 2026-10-25 · ZoeW ៖ បញ្ជីសង្គ្រោះការងារ Sign និងរូបដើម (A308)
L27323–27340 · `palm-sign-outbox-store-unit.test.ts` · `palm-sign-outbox-idb.test.ts` · `palm-sign-outbox.test.tsx`

### [2.50.155] — 2026-10-25 · ZoeW ៖ ផ្ទៀង queue ក្រោយកញ្ចប់ចូលធុងសំរាមស្វ័យប្រវត្តិ (A307)
L27341–27360 · `pickup-cleanup-collected-race.test.ts` · `palm-sign-journal.test.ts` · `palm-sign-outbox.test.tsx`

### [2.50.154] — 2026-10-25 · ZoeW ៖ Sign ZTO អាន journal តាម modern Function (A306)
L27361–27377 · `zto-modern-entry.test.ts` · `zto-lock.test.ts` · `zto-function-artifact.test.ts`

### [2.50.153] — 2026-10-25 · ZoeW ៖ Sign ដែលត្រៀមរួច · ភស្តុតាងរូបភាព និងលទ្ធផលត្រូវផ្ទៀង (A305)
L27378–27399 · `zto-palm-sign.test.tsx` · `palm-sign-journal.test.ts` · `zto-lock.test.ts` · `zto-palm-sign-e2e.test.tsx` · `zto-palm-sign-server.test.ts` · `palm-sign-outbox.test.tsx`

### [2.50.152] — 2026-10-24 · ZoeW ៖ ផ្ទៀងស្ថិតិ និងប្រាក់ · ការងារយឺតតាមវគ្គគណនី (A299)
L27400–27422 · `three-device-recovery.test.ts` · `supabase-own-keys.test.ts` · `sw-revalidation-timeout.test.ts` · `config-qr-session.test.ts` · `pickup-cleanup-collected-race.test.ts` · `account-session-race.test.ts` · `cleanup-ledger-key.test.ts` · `notify-apk-link.test.tsx` · `daily-stats-mixed-pickup.test.ts` · `trash-retry-session.test.ts`

### [2.50.151] — 2026-10-24 · ZoeW ៖ បង្កើនល្បឿន ZTO Login · ទាញបញ្ជី ZTO និង Sign ពិនិត្យស្ថានភាព (A298)
L27423–27450 · `repository-file-coverage` · `zto-palm-sign.test.tsx` · `zto-lock.test.ts` · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx` · `zto-palm-list.test.tsx` · `zto-palm-sign-server.test.ts` · `zto-palm-shared.test.ts` · `zto-palm-list-e2e.test.tsx` · `native/zto-preflight.test.ts` · `native/zto-cors.test.ts`

### [2.50.150] — 2026-10-24 · ZoeW និង ZoeKeyGen 2.24.25 ៖ កែ R1–R5 ដែល audit បញ្ជាក់ (A297)
L27451–27469 · `keygen-session-security-test` · `supabase-data-tools-test` · `push-server.test.ts` · `phone-pickup-stale-view.test.ts` · `lookup-modes-money.test.ts` · `pickup-reset-session.test.ts`

### [2.50.149] — 2026-10-24 · ZoeW ៖ Sign ចូល queue និងបញ្ជាក់សារដែល ZTO អនុញ្ញាតដោយស្វ័យប្រវត្តិ (A296)
L27470–27490 · `supabase-money-multishop-test` · `emu/money-multidevice-emu-test` · `zto-palm-sign.test.tsx` · `palm-sign-confirmation-transport.test.ts` · `palm-sign-journal.test.ts` · `zto-palm-sign-e2e.test.tsx` · `palm-sign-outbox-idb.test.ts` · `lookup-modes-money.test.ts` · `zto-palm-sign-server.test.ts` · `palm-sign-outbox.test.tsx`

### [2.50.148] — 2026-10-24 · ZoeW ៖ ZTO អានស្របគ្នាមានពិដាន និងចែករំលែកការអានកំពុងដំណើរការ (A294)
L27491–27510 · `zto-list-sync-test` · `zto-cookie-session-test` · `zto-sync-banner-test` · `zto-sweep-prefetch.test.ts` · `zto-signed-sync.test.tsx` · `zto-palm-shared.test.ts` · `zto-read-sharing.test.ts` · `zto-session-race.test.ts`

### [2.50.147] — 2026-10-24 · ZoeW ៖ ដក probe 🔬 ពី PR #349 ក្រោយម្ចាស់គម្រោងបញ្ជាក់ការកែ iPhone PWA ជោគជ័យ
L27511–27530 · `version-check` · `state-hygiene` · `version-bump-scope` · `repository-file-coverage` · `comments` · `doc-scope-test` · `strip-comments` · `ios-adjusted-tap-focus.test.ts` · `modal-keyboard.test.tsx`

### [2.50.146] — 2026-10-24 · ZoeW ៖ iPhone PWA ៖ ∧/∨ លើ keyboard ក្រោយអូសរំកិល ➜ ទំព័រនៅនឹង (A288)
L27531–27551 · `state-hygiene` · `ios-adjusted-tap-focus.test.ts`

### [2.50.145] — 2026-10-24 · ZoeW ៖ iPhone PWA ៖ ផ្ទាំង Sign · ZTO ៖ ចុចស្លាក ឬក្បែរប្រអប់ឈ្មោះ · Barcode ➜ ទំព័រនៅនឹង · probe 🔬 វាស់ផ្ទាំងបើកផង (A287)
L27552–27576 · `state-hygiene` · `ios-adjusted-tap-focus.test.ts`

### [2.50.144] — 2026-10-24 · ZoeW ៖ iPhone PWA ៖ ទំព័រនៅនឹងពេល keyboard លោត — ចាប់ការចុចសំយោគក្បែរប្រអប់ · PIN App Lock · ∨ · ត្រឡប់ចូល App (A286)
L27577–27607 · `ios-adjusted-tap-focus.test.ts`

### [2.50.143] — 2026-10-24 · ZoeW ៖ iPhone (deploy preview តែប៉ុណ្ណោះ) ៖ ឧបករណ៍វាស់ពេលទំព័រស្កេនរុញឡើង — toast 🔬 (A285)
L27608–27636 · `state-hygiene`

### [2.50.142] — 2026-10-23 · ZoeW ៖ ប្រអប់រអិលរលូនស្របជាមួយ keyboard — compositor · ល្បឿនបន្ត · ពេលវេលា IME Android (A282)
L27637–27675 · `state-hygiene` · `modal-keyboard-device-test` · `modal-keyboard.test.tsx`

### [2.50.141] — 2026-10-23 · ZoeW ៖ ប្រអប់ Sign · ZTO ពេល keyboard រំកិលផ្ទៃ APK
L27676–27685 · `modal-keyboard-device-test` · `modal-keyboard.test.tsx`

### [2.50.140] — 2026-10-23 · ZoeW + ZoeKeyGen `2.24.24` ៖ Deep audit — modal · សំណើស្ទួន · ស្ថិតិ · ការសង្គ្រោះប្រាក់
L27686–27710 · `modal-keyboard-test` · `keygen-modal-scroll-test` · `keygen-supabase-admin-test` · `export-request-snapshot.test.ts` · `manual-adjust-number-browser.test.ts` · `phone-pickup-stale-view.test.ts` · `ledger-unknown-no-retry.test.ts` · `manual-adjust-single-flight.test.ts` · `supabase-ledger-replay-companion.test.ts` · `modal-focus-trap.test.ts`

### [2.50.139] — 2026-10-23 · ZoeW + ZoeKeyGen `2.24.23` ៖ Deep audit — PIN · License · ស្ថិតិយក · បោះពុម្ព · camera · cache
L27711–27736 · `keygen-session-security-test` · `supabase-functions-test` · `license-record-race-test` · `print-relayout.test.tsx` · `sw-revalidation-timeout.test.ts` · `supabase-auth-unavailable.test.ts` · `supabase-cross-tab-signout.test.ts` · `pin-flow-race.test.ts` · `scan-camera-session.test.ts` · `native/print-operation.test.ts`

### [2.50.138] — 2026-10-23 · ZoeW ៖ ទាញបញ្ជី ZTO Palm កាត់ទំព័រ hint ចាស់តាមចម្លើយទំព័រដំបូងដែលមកដល់ (A272)
L27737–27754 · `zto-lock.test.ts` · `zto-palm-list-e2e.test.tsx`

### [2.50.137] — 2026-10-22 · ZoeW ៖ ឧបករណ៍ក្នុងសាខាផ្លាស់វេនអាន Sign ពី ZTO · Palm Login ឡើងវិញដោយខ្លួនឯង · Cookie ទុកការភ្ជាប់ (A264 · A265 · A266 · A267 · A268 · A269)
L27755–27775 · `zto-list-sync-test` · `emu/app-writes-rules-test` · `emu/supabase-rules-parity-test` · `zto-upstream-timing.test.ts` · `zto-sweep-lane.test.ts` · `zto-lock.test.ts` · `zto-palm-server.test.ts` · `zto-palm-shared.test.ts` · `zto-signed-cadence.test.tsx` · `session-switch-fuzz.test.ts`

### [2.50.136] — 2026-10-20 · ច្បាប់ធុងសំរាមទូទាំងហាង · ភស្តុតាង Sign · ផ្លូវ Lookup Google Sheet (A261 · A262)
L27776–27809 · `lookup-freshness-test` · `google-sheets-cache-test` · `zto-sync-banner-test` · `emu/restore-deadlock-test` · `emu/app-writes-rules-test` · `emu/supabase-rules-parity-test` · `emu/restore-mutation-emu-test` · `emu/crud-rules-flow` · `restore-terminal-cancel.test.ts` · `close-restamp-idempotent.test.ts` · `collected-mirror-durable.test.ts` · `pickup-cleanup-collected-race.test.ts` · `zto-sign-evidence-refresh.test.ts` · `zto-trash-mode-shop.test.ts` · `lookup-import-race.test.ts` · `zto-lock.test.ts` · `zto-trash-mode-devices.test.ts` · `push-server.test.ts` · `native-recovery-plain-cas.test.ts` · `zto-list-bare-record-probe.test.ts` · `palm-sign-outbox.test.tsx` · `zto-restore-verification.test.ts` · `setup-lookup.test.tsx` · `sheet-lookup-freshness.test.ts`

### [2.50.135] — 2026-10-19 · ZoeW ៖ Sign រង់ចាំខាងក្រោយ · beep ជាប់ · ស្លាក ZTO (A259 · A260)
L27810–27821

### [2.50.134] — 2026-10-19 · ZoeW ៖ បន្ត journal ក្រោយដោះសោ · ផ្ទៀង CI · ត្រួតពិនិត្យប្រភព Palm (A256 · A257 · A258)
L27822–27832

### [2.50.133] — 2026-10-19 · ZoeW ៖ ទំព័រ Palm តាមចំនួនបច្ចុប្បន្ន (A255)
L27833–27841

### [2.50.132] — 2026-10-19 · ZoeW ៖ លុប/ដក/ស្តារ · GPS រូប Sign · សម្លេងស្កេន (A250 · A251 · A252 · A253 · A254)
L27842–27856

### [2.50.131] — 2026-10-19 · ZoeW ៖ Health Check ផ្ទៀង Session Palm ជាមួយ ZTO (A249)
L27857–27869 · `code-duplication-test` · `health-check-test` · `zto-palm-backends.test.tsx` · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx` · `zto-palm-shared-app.test.tsx`

### [2.50.130] — 2026-10-19 · ZoeW + ZoeKeyGen `2.24.21` ៖ Deep audit — ការពារ log · លទ្ធផលសរសេរ Supabase · ផ្ទាំងស្កេនផ្តេក · Palm រៀបចំសំណើព្រមគ្នា
L27870–27892 · `secret-hygiene` · `layout-check` · `supabase-journal-recovery.test.ts` · `supabase-write-bad-body.test.ts` · `pickup-interrupted-close.test.ts`

### [2.50.129] — 2026-10-18 · ZoeW ៖ «ខុសទីតាំង» តែពេល ZTO ស្កេនបញ្ហា «ទីតាំងមិនត្រឹមត្រូវ» មុនបញ្ជូនចេញ · បញ្ជូនចេញតែម្យ៉ាង ➜ «បញ្ជូនចេញ» ស្តារបាន (A234) · ត្រា `ztoSentOutAt` (A239 · A240) · រូប Gallery មានម៉ោងថតពិត (A235) · ពិនិត្យឡើងវិញ (A236–A238)
L27893–27931 · `trash-modal-test` · `revenue-fuzz-test` · `emu/app-writes-rules-test` · `zto-palm-returned.test.tsx` · `zto-returned-cleanup.test.ts` · `palm-sign-camera.test.ts` · `zto-lock.test.ts` · `zto-palm-server.test.ts` · `cleanup-ledger-key.test.ts` · `zto-final-marks.test.tsx` · `zto-signed-cadence.test.tsx` · `zto-returned.test.tsx`

### [2.50.128] — 2026-10-18 · ZoeW ៖ រូប Sign មានម៉ោង និងកូអរដោនេ ដូច ZTO Palm (A231) · កញ្ចប់ខុសទីតាំងចេញពីបញ្ជីទៅធុងសំរាម «ខុសទីតាំង» (A230)
L27932–27971 · `netlify-config-scope-test` · `security-guard-test` · `emu/app-writes-rules-test` · `zto-palm-sign.test.tsx` · `zto-palm-returned.test.tsx` · `zto-returned-cleanup.test.ts` · `palm-sign-camera.test.ts` · `zto-palm-server.test.ts` · `cleanup-ledger-key.test.ts` · `zto-final-marks.test.tsx` · `zto-palm-sign-e2e.test.tsx`

### [2.50.127] — 2026-10-18 · ZoeW ៖ ស្ថិតិ «យករួច» ត្រឹមត្រូវ ទោះ App បិទពាក់កណ្តាលការបិទ/បើកកញ្ចប់ (A225) · កញ្ចប់ Sign/ត្រឡប់ក្នុង ZTO ចាក់សោ · ធុងសំរាមថ្មីនៅលើ (A226) · Sign មួយជុំ លឿន · iOS អាន QR (A227)
L27972–27998 · `scan-engine-test` · `revenue-fuzz-test` · `emu/app-writes-rules-test` · `scan-qr.test.ts` · `zto-palm-sign.test.tsx` · `palm-sign-camera.test.ts` · `scan-image-qr.test.ts` · `zto-final-marks.test.tsx` · `session-switch-fuzz.test.ts` · `pickup-interrupted-close.test.ts`

### [2.50.126] — 2026-10-17 · ZoeW + ZoeKeyGen `2.24.20` ៖ Deep audit ៦ — ហាងសាខាច្រើន (Palm) មិនដកលុយកញ្ចប់ដែលយកនៅសាខាផ្សេង · Push ដល់គ្រប់ហាង/ទូរស័ព្ទ · ផ្ទាំងហាង Supabase លើស ១០០០ · Sign ប្រាប់ឲ្យរង់ចាំ
L27999–28020 · `supabase-money-multishop-test` · `emu/money-multidevice-emu-test` · `zto-palm-sign.test.tsx` · `zto-lock.test.ts` · `push-server.test.ts` · `zto-palm-multibranch-hold.test.tsx`

### [2.50.125] — 2026-10-17 · ZoeW ៖ សារ Login ZTO Palm ប្រាប់មូលហេតុពិត (ឯកសារ LOCK តាមសំណើ)
L28021–28037 · `version-check` · `css-classes` · `doc-scope-test` · `security-guard-test` · `zto-lock.test.ts`

### [2.50.124] — 2026-10-17 · ZoeW ៖ Audit Sign ZTO Palm (PR #330) · ផ្ទាំង Sign រចនាឡើងវិញ · ពង្រឹងពេលប្រើច្រើន
L28038–28053

### [2.50.123] — 2026-10-17 · ZoeW ៖ លេខមួយមានកញ្ចប់ច្រើន និងបិទផ្ទាំង Sign ពេលចប់
L28054–28064 · `css-classes`

### [2.50.122] — 2026-10-17 · ZoeW ៖ ជ្រើសរូបពី Gallery ក្នុង Sign
L28065–28073

### [2.50.121] — 2026-10-17 · ZoeW ៖ ស្គាល់សារកញ្ចប់មានបញ្ហា និងបញ្ជាក់មុនទទួល
L28074–28086

### [2.50.120] — 2026-10-17 · ZoeW ៖ Sign ZTO Palm ពីរជំហាន និងរំលងចែកចាយដែលធ្វើរួច
L28087–28101 · `wiring`

### [2.50.119] — 2026-10-17 · ZoeW ៖ Login ZTO Palm ម្តង ប្រើបានគ្រប់ទូរស័ព្ទក្នុងសាខា (session ទុកលើ Server តាមសាខា) · ដកសំណល់ `expired`
L28102–28150 · `code-duplication-test` · `returned-trash-retention-test` · `zto-cookie-session-test` · `clock-hygiene` · `zto-lock.test.ts` · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx` · `zto-palm-shared-app.test.tsx` · `zto-palm-shared.test.ts` · `forbidden-zone-lock.test.ts`

### [2.50.118] — 2026-10-17 · ZoeW ៖ ZTO Palm ទាញបញ្ជីកញ្ចប់មកដល់រសៀលគ្រប់ · ធុងសំរាម ចុចកាត «➖ ដក + ត្រឡប់» មើលតែប្រភេទនោះ · កញ្ចប់ត្រឡប់ដកតែពេលភស្តុតាងហត្ថលេខាគ្រប់ · Barcode ស្តាររួចមិនដកម្តងទៀត
L28151–28191 · `empty-state-truth-test` · `layout-check` · `trash-modal-test` · `zto-returned-cleanup.test.ts` · `zto-lock.test.ts` · `zto-palm-server.test.ts` · `cleanup-ledger-key.test.ts` · `zto-palm-list-e2e.test.tsx` · `zto-returned.test.tsx` · `trash-reason-filter.test.tsx`

### [2.50.117] — 2026-10-17 · ZoeW ៖ ធុងសំរាម `returned` «ត្រឡប់» (ជំនួស «ផុតកំណត់») · ជូនដំណឹង «ជិតដល់ពេលត្រឡប់ទៅសាខាកណ្តាលវិញ» · លំដាប់ច្បាប់ ៧ ថ្ងៃ
L28192–28227 · `trash-modal-test` · `doc-scope-test` · `security-guard-test` · `revenue-fuzz-test` · `zto-sync-banner-test` · `emu/app-writes-rules-test` · `expiry-return-policy.test.tsx` · `zto-palm-returned.test.tsx` · `zto-returned-cleanup.test.ts` · `push-server.test.ts` · `zto-returned.test.tsx`

### [2.50.116] — 2026-10-17 · ZoeW ៖ កញ្ចប់ត្រឡប់ដកចេញពី ZoeW ដូចផុតកំណត់ (ដកលុយ)
L28228–28247 · `zto-returned-cleanup.test.ts`

### [2.50.115] — 2026-10-17 · ZoeW ៖ កញ្ចប់ត្រឡប់ទៅវិញ (↩️) ក្នុងបញ្ជី ZTO ទាំង Cookie និង Palm
L28248–28266 · `zto-palm-returned.test.tsx` · `zto-returned.test.tsx`

### [2.50.114] — 2026-10-17 · ZoeW ៖ ZTO Palm បង្ហាញឈ្មោះសាខាដូច Cookie
L28267–28281 · `zto-palm-server.test.ts` · `zto-palm-list-e2e.test.tsx`

### [2.50.113] — 2026-10-17 · ZoeW ៖ ទាញបញ្ជី ZTO Palm ផ្ទៀង track ជាក្រុម ៣០ វិញ
L28282–28295 · `zto-palm-server.test.ts` · `zto-palm-list-e2e.test.tsx`

### [2.50.112] — 2026-10-17 · ZoeW ៖ ZTO Palm Login ឡើងវិញនៅ background · ទាញបញ្ជីលឿន · អក្សរប្រអប់ខ្លី
L28296–28322 · `setup-link-logout-test` · `lookup-prefetch-test` · `biometric-unlock-test` · `clock-hygiene` · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx` · `zto-palm-list-e2e.test.tsx` · `zto-palm-refresh.test.tsx`

### [2.50.111] — 2026-10-17 · ZoeW ៖ ZTO Palm ដូច Cookie លើ backend ទាំង ២ — មូលហេតុពិតពេល Server បដិសេធគណនី · តេស្ត race
L28323–28343 · `zto-palm-backends.test.tsx` · `zto-palm-race.test.tsx`

### [2.50.110] — 2026-10-17 · ZoeW ៖ ទាញបញ្ជី ZTO Palm ស្របគ្នា ៦៤ (ការជ្រើសរបស់ម្ចាស់គម្រោង)
L28344–28361 · `zto-palm-list-e2e.test.tsx`

### [2.50.109] — 2026-10-17 · ZoeW ៖ ទាញបញ្ជី ZTO Palm ៖ track ចាប់ពីទំព័រទី ១ · ម្តងមួយ Barcode · ពេលតាមដំណាក់កាល
L28362–28383 · `zto-palm-server.test.ts` · `zto-palm-list-e2e.test.tsx`

### [2.50.108] — 2026-10-17 · ZoeW ៖ ទាញបញ្ជី ZTO Palm លឿន (បេក្ខភាព ១០០ ជួរ · track ជាក្រុមស្របគ្នា)
L28384–28405 · `zto-palm-server.test.ts` · `zto-palm-list-e2e.test.tsx`

### [2.50.107] — 2026-10-17 · ZoeW ៖ ទាញបញ្ជី ZTO Palm ស្ថិរដូច Cookie (សាកម្តងទៀត · កញ្ចប់មួយមិនធ្លាក់ទាំងបញ្ជី)
L28406–28430 · `zto-palm-server.test.ts` · `zto-palm-list-e2e.test.tsx`

### [2.50.106] — 2026-10-17 · ZoeW ៖ ទំព័រចុះហត្ថលេខាអស់មុន មិនត្រូវបិទបញ្ជីមកដល់
L28431–28445

### [2.50.105] — 2026-10-17 · ZoeW ៖ កុំឲ្យ metadata ចុះហត្ថលេខាបិទបញ្ជីមកដល់ Palm
L28446–28462

### [2.50.104] — 2026-10-17 · ZoeW ៖ កាត់បន្ទុកមួយសំណើពេលទាញបញ្ជី Palm
L28463–28479

### [2.50.103] — 2026-10-17 · ZoeW ៖ បើកការទាញបញ្ជី Palm និងស្ថានភាពពេញតាម track
L28480–28504

### [2.50.102] — 2026-10-17 · ZoeW ៖ queryTrackInfo ផ្ញើ mailNos ជា String តាម APK Palm
L28505–28522

### [2.50.101] — 2026-10-16 · ZoeW ៖ COD/DOD Palm ដាច់ពី mapping Cookie
L28523–28538

### [2.50.100] — 2026-10-16 · ZoeW ៖ 🧪 Palm បង្ហាញ billInfoQuery និង queryTrackInfo ពេញ
L28539–28557

### [2.50.99] — 2026-10-16 · ZoeW ៖ របៀប Palm លែងទាញបញ្ជីកញ្ចប់មកដល់ (tab «បញ្ជូន» មិនមែនកញ្ចប់មកដល់)
L28558–28575 · `zto-upstream-timing.test.ts` · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx` · `zto-palm-list.test.tsx`

### [2.50.98] — 2026-10-16 · ZoeW ៖ ZTO Palm ទាញបញ្ជី និងបិទតាម ZTO (Palm ពេញ)
L28576–28609 · `zto-upstream-timing.test.ts` · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx` · `zto-palm-list.test.tsx`

### [2.50.97] — 2026-10-16 · ZoeW ៖ Login ZTO Palm សម្រាប់ Lookup
L28610–28639 · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx`

### [2.50.96] — 2026-10-16 · ZoeW ៖ **កែតម្លៃកញ្ចប់ដែលយករួច ➜ «ចំណូលយករួច» ប៉ះតែថ្ងៃពាក់ព័ន្ធ (មិនមែន root ៧ ថ្ងៃទាំងមូល)**
L28640–28665 · `daily-collected-test` · `collected-price-day-scope.test.ts`

### [2.50.95] — 2026-10-16 · ZoeW ៖ **ផ្ទាំង «📥 បញ្ជីកញ្ចប់ពី ZTO» មិនបិទពេលប៉ះផ្ទៃទទេ**
L28666–28686 · `modal-backdrop-keep.test.tsx`

### [2.50.94] — 2026-10-16 · ZoeW · migration Supabase ៖ **ផ្ទាំង «ផ្ទៀងផ្ទាត់មុនដកកញ្ចប់» · «បញ្ចូលច្រើន» មិនបិទពេលប៉ះផ្ទៃទទេ · Supabase ចំណាយលីនេអ៊ែរ (A154) · ពិដានទំហំក្នុងហាង**
L28687–28718 · `supabase-data-tools-test` · `supabase-datastore-test` · `supabase-rls-test` · `modal-backdrop-keep.test.tsx`

### [2.50.93] — 2026-10-16 · ZoeW · ZoeKeyGen `2.24.19` ៖ **audit សុវត្ថិភាពគម្រោងទាំងមូល ៖ token គណនីទៅតែ ZoeW · Activation Key ចងនឹងហត្ថលេខា · កៅអីអានមិនបាន = ក្រៅបណ្ដាញ · Push គ្មាន sub កំព្រា**
L28719–28756 · `license-seat-test` · `zto-token-origin.test.ts` · `push-server.test.ts`

### [2.50.92] — 2026-10-16 · ZoeW ៖ **🩺 ពិនិត្យសុខភាព ៖ App ទើបដំឡើង (មិនទាន់កំណត់ Config) ➜ ប្រាប់ផ្លូវភ្ជាប់ទាំង Firebase និង Supabase**
L28757–28780 · `health-check-test` · `health-no-backend.test.ts`

### [2.50.91] — 2026-10-16 · ZoeW ៖ **សុវត្ថិភាព ៖ ផ្ទាំង PIN · Activate · ផ្ទាំងផ្សេង ➜ Tab មិនចេញទៅប៊ូតុងទំព័រខាងក្រោយ · តេស្ត flow ឡើងវិញ · Android មិនប្រែ**
L28781–28817 · `modal-keyboard-test` · `state-hygiene` · `doc-scope-test` · `fluid-type-focus-test` · `ios-page-field-raise.test.ts` · `modal-focus-trap.test.ts`
- អ្វីដែលរកឃើញ (browser ពិត · App ពិត · ការវាយប្រហារ ៧ ផ្លូវ × ផ្ទាំង PIN ៧ · Activate · ចាក់សោ App)

### [2.50.90] — 2026-10-16 · ZoeW ៖ **iPhone ស្កេនដក ៖ កន្លែងវាយ Barcode ដែល keyboard នឹងបាំង ➜ ផ្ទាំងស្កេនរអិលឡើងក្នុង `#appPages` (navbar នៅនឹង ដូច Android) · ចុចស្វែងរកពេលកំពុងវាយ ➜ ប្រអប់ស្វែងរកក្រោម navbar · Android មិនប្រែ**
L28818–28855 · `modal-keyboard-device-test` · `ios-page-field-raise.test.ts`
- មូលហេតុ (វាស់ពីវីដេអូ ៖ ស៊ុមពេញ ៤៤៤×៩៦០ ➜ pt)

### [2.50.89] — 2026-10-16 · ZoeW ៖ **របា «ZTO មិនទាន់បិទ» រំលឹក ៣ ថ្ងៃ (មិនមែន ១២ ម៉ោង) — កញ្ចប់ដែលចូលធុងសំរាម «យករួច» ក្រោយ ២ ម៉ោង នៅតែរំលឹក**
L28856–28890 · `zto-lock.test.ts` · `zto-remind-days.test.ts`

### [2.50.88] — 2026-10-16 · ZoeW ៖ **iPhone SE ៖ keyboard ចាប់ផ្តើមលោត ➜ App មិនទាញទំព័រ (បន្ថែម [2.50.87]) · Android មិនប្រែ**
L28891–28911 · `modal-keyboard-device-test` · `ios-synthetic-click-focus.test.ts`

### [2.50.87] — 2026-10-16 · ZoeW ៖ **iPhone ៖ «បង្ការ មិនតទល់» — App លែងទាញទំព័រត្រឡប់ពេល keyboard លោត · សម្អាតកូដ iOS · Android មិនប្រែ**
L28912–28938 · `ios-synthetic-click-focus.test.ts`

### [2.50.86] — 2026-10-16 · ZoeW ៖ **iPhone ៖ ចុចកន្លែងវាយ Barcode ➜ ទំព័រមិនលោតចុះ (ចុចសំយោគ WebKit មិនលុប preventScroll) · Android មិនប្រែ**
L28939–28963 · `ios-synthetic-click-focus.test.ts`

### [2.50.85] — 2026-10-16 · ZoeW ៖ **iPhone ៖ ពីប្រអប់វាយទៅប្រអប់ជ្រើស ឬថ្ងៃខែក្នុងផ្ទាំង ➜ ផ្ទាំងនៅពីលើកង់ជ្រើស · ∨/∧ ទៅប្រអប់ទាំងនោះ ➜ ទំព័រនៅនឹង · Android មិនប្រែ**
L28964–28987 · `ios-accessory-focus.test.ts` · `modal-keyboard.test.tsx`

### [2.50.84] — 2026-10-16 · ZoeW ៖ **iPhone ៖ ផ្ទាំងរអិលតាម keyboard តែម្តង · ចុច ∨/∧ (ប្រអប់បន្ទាប់/មុន) ទំព័រនៅនឹងកន្លែង · Android មិនប្រែ**
L28988–29027 · `modal-keyboard-device-test` · `ios-accessory-focus.test.ts` · `modal-keyboard.test.tsx`

### [2.50.83] — 2026-10-16 · ZoeW ៖ **iPhone ៖ ផ្ទាំងទៅកន្លែងភ្លាមពេល keyboard លោត (មិនកន្ត្រាក់) · ចុចកន្លែងវាយ Barcode ទំព័រនៅនឹងកន្លែង · Android មិនប្រែ**
L29028–29057 · `modal-keyboard-device-test`

### [2.50.82] — 2026-10-15 · ZoeW ៖ **ផ្ទាំងរអិលតាម keyboard (App ទាំងមូល) · Android ៖ ចាំកម្ពស់ keyboard ពិត (keyboard ណាក៏បាន · ពង្រីកទំហំ) ➜ ផ្ទាំង keyboard លេខឡើងតែម្តង · ទូរស័ព្ទនៅបញ្ឈរ tablet បង្វិលបាន · iPhone ៖ ចុចស្លាក «ស្កេន Barcode…» · ⚡ ទំព័រមិនធ្លាក់ · ពង្រីកអេក្រង់ (zoom) មិនមែន keyboard**
L29058–29142 · `modal-keyboard-test` · `modal-keyboard-device-test` · `orientation-lock.test.ts` · `ios-keyboard-pan.test.ts` · `modal-keyboard.test.tsx`

### [2.50.81] — 2026-10-15 · ZoeW ៖ **ម៉ាស៊ីនស្កេន Bluetooth/USB ស្វ័យប្រវត្តិ · ស្កេនពេលផ្ទាំងបើក ➜ ចូលជួរ · Fast Mode មិនរក្សាទុក COD ខុស · iPhone ៖ របៀបស្កេនដក ចុចកន្លែងវាយ ទំព័រមិនធ្លាក់ · App ចាំកម្ពស់ keyboard ពិត · Android (App · Chrome) ៖ កន្លែងវាយ Barcode · ស្វែងរក មិនរំកិលទំព័រ**
L29143–29300 · `zto-list-sync-test` · `state-hygiene` · `lookup-prefetch-test` · `layout-check` · `repository-file-coverage` · `modal-keyboard-device-test` · `user-guide-test` · `zto-sync-banner-test` · `react-view` · `ios-entry-search-tap.test.ts` · `zto-lock.test.ts` · `scanner-modal-queue.test.tsx` · `ios-search-tap-focus.test.ts` · `modal-keyboard.test.tsx` · `hardware-scanner.test.tsx`

### [2.50.80] — 2026-10-15 · ZoeW ៖ **APK ៖ ប្រអប់មិនញ៉ាក់ពេល keyboard លោតចប់ · iPhone ៖ ចុចកន្លែងវាយ Barcode ទំព័រមិនធ្លាក់ · បញ្ជី Locker មិនធ្លាក់ពេលជ្រើសទីតាំង**
L29301–29342 · `modal-keyboard-device-test` · `search-glide-hold.test.ts` · `modal-keyboard.test.tsx`

### [2.50.79] — 2026-10-15 · ZoeW ៖ **បោះពុម្ព ៖ ប្តូរទំហំក្រដាស ➜ ទិន្នន័យនៅ · APK ៖ ប្រអប់ផ្លាស់ទីតែម្តងពេល keyboard លោត · iPhone ៖ «បញ្ចូលច្រើន» ទំព័រមិនធ្លាក់**
L29343–29407 · `modal-keyboard-test` · `layout-check` · `modal-keyboard-device-test` · `print-relayout.test.tsx` · `modal-keyboard.test.tsx`

### [2.50.78] — 2026-10-15 · ZoeW ៖ **តេស្ត App ទាំងមូលតាមការប្រើប្រចាំថ្ងៃ គ្រប់ទំហំអេក្រង់ ➜ ស្លាកបោះពុម្ពសមក្រដាស · ក្រឡាស្ថិតិ · toast ពីលើរបា Tab · Enter ទៅប្រអប់បន្ទាប់**
L29408–29448 · `modal-keyboard-test` · `layout-check`

### [2.50.77] — 2026-10-15 · ZoeW ៖ **ប្រអប់ + keyboard ➜ ទំព័រខាងក្រោយ និង navbar នៅនឹងកន្លែង · វាស់គ្រប់ប្រអប់លើទូរស័ព្ទ និង tablet បញ្ឈរ/ផ្តេក**
L29449–29481 · `modal-keyboard-test` · `ios-search-viewport.test.ts` · `modal-keyboard.test.tsx`

### [2.50.76] — 2026-10-15 · ZoeW ៖ **ប្រអប់ + keyboard ➜ ប្រអប់ខ្លីឃើញទាំងមូល · ប្រអប់វែងប្រើផ្ទៃពេញពីលើ keyboard** (រូបថត iPhone ម្ចាស់គម្រោង)
L29482–29514 · `modal-keyboard-test` · `modal-keyboard.test.tsx`

### [2.50.75] — 2026-10-15 · ZoeW ៖ **CI របស់ PR #317 ធ្លាក់ ៣ ➜ កែ · toast នៅពីលើ keyboard (ផ្ទៀងផ្ទាត់ PR #317 ឡើងវិញ)**
L29515–29554 · `code-duplication-test` · `modal-keyboard-test` · `zoew-suite-test` · `function-surface-test` · `modal-keyboard.test.tsx`

### [2.50.74] — 2026-10-15 · ZoeW ៖ **ប្រអប់ + keyboard ➜ ផ្ទៃក្រោយ keyboard ពណ៌តែមួយ · តេស្តសុវត្ថិភាពផ្ទាំងចាក់សោ**
L29555–29586 · `modal-keyboard-test` · `pin-prompt-test` · `modal-keyboard.test.tsx`

### [2.50.73] — 2026-10-15 · ZoeW ៖ **ប្រអប់ + keyboard ➜ ប្រអប់នៅកន្លែងដដែល មានតែបាតខ្លីត្រឹម keyboard · backdrop គ្របពេញ · តេស្តសុវត្ថិភាព PIN/Login**
L29587–29635 · `modal-keyboard-test` · `state-hygiene` · `repository-file-coverage` · `pin-prompt-test` · `modal-keyboard.test.tsx`

### [2.50.72] — 2026-10-15 · ZoeW ៖ **iPhone PWA ៖ ប្រអប់ + keyboard ➜ អូសផ្ទៃខាងក្រោយ ឬលើប្រអប់ ទំព័រមិនរំកិល (មិនញ៉ាក់)**
L29636–29665 · `gesture-test` · `ios-keyboard-pan.test.ts`

### [2.50.71] — 2026-10-14 · ZoeW ៖ **ប្រអប់ដែលមានកន្លែងវាយអក្សរ/លេខ រំកិលឡើងនៅពីលើ keyboard** (សំណើម្ចាស់គម្រោង)
L29666–29701 · `modal-keyboard-test` · `state-hygiene` · `modal-keyboard.test.tsx`

### [2.50.70] — 2026-10-14 · ZoeW ៖ **iPhone PWA ៖ អូសក្នុងប្រអប់វាយលេខស្វែងរក ➜ ទំព័រ និង navbar មិនរំកិល (ដូច Android)**
L29702–29733 · `gesture-test` · `ios-keyboard-pan.test.ts`

### [2.50.69] — 2026-10-14 · ZoeW ៖ **iPhone PWA ៖ keyboard បើក ➜ អូសលើបញ្ជីលេខដែលស្នើ ទំព័រមិនរំកិល** (ការផ្ទៀងផ្ទាត់ PR #317 ឡើងវិញ)
L29734–29763 · `gesture-test` · `ios-search-resnap.test.tsx`

### [2.50.68] — 2026-10-14 · ZoeW ៖ **iPhone PWA ៖ ស្វែងរក (keyboard បើក) ➜ ទំព័រ និង navbar មិនរំកិល · បិទ keyboard ហើយអូសភ្លាម ➜ snap ទៅកាតបញ្ជីពេញ**
L29764–29798 · `gesture-test` · `state-hygiene` · `ios-search-resnap.test.tsx` · `ios-search-pulldown.test.ts`

### [2.50.67] — 2026-10-14 · ZoeW ៖ **iPhone PWA ៖ PTR កេះគ្រប់ដង (ចាប់ touchmove ដំបូង) · បិទ keyboard ក្រោយស្វែងរក ➜ ប្រអប់ស្វែងរកមិនលាក់ (snap ផ្អាកមុន commit)**
L29799–29846 · `gesture-test` · `doc-scope-test` · `strip-comments` · `ios-search-resnap.test.tsx` · `forbidden-zone-lock.test.ts` · `ios-search-pulldown.test.ts`
- ភស្តុតាង (session · emulator RTDB · Postgres ពិត)

### [2.50.66] — 2026-10-14 · ZoeW ៖ **iPhone PWA ៖ បិទ keyboard ក្រោយស្វែងរក ➜ ប្រអប់ស្វែងរកនៅឃើញ · ស្លាកស្ថិតិបត់បន្ទាត់ · ប៊ូតុង «បញ្ចូលច្រើន» ស្មើ · ផ្ទាំងបោះពុម្ពលើអេក្រង់តូច**
L29847–29891 · `layout-check` · `ios-search-pulldown.test.ts`

### [2.50.65] — 2026-10-14 · ZoeW ៖ **🖨️ បោះពុម្ពស្លាកកញ្ចប់ · 📋 បញ្ចូល Barcode ច្រើន · iPhone PWA ៖ ស្វែងរកលេខពេល keyboard បើក ➜ កាតបញ្ជីចប់ពីលើ keyboard · PTR ញ័រ**
L29892–29968 · `setup-link-logout-test` · `export-cells-test` · `css-classes` · `state-hygiene` · `repository-file-coverage` · `function-surface-test` · `clear-history-claim-test` · `batch-scan.test.ts` · `ios-keyboard-pan.test.ts`
- ភស្តុតាង (run-all STRICT · emulator RTDB · Postgres ពិត)

### [2.50.64] — 2026-10-14 · 🧠 ការណែនាំឆ្លាតវៃក្នុង 🩺 ពិនិត្យសុខភាព · toast រស់និយាយតាមដំណាក់កាលការសរសេរ (Deep audit ជុំទី ៤)
L29969–29988 · `network-toast-phase.test.tsx` · `health-advice.test.ts`

### [ZoeKeyGen 2.24.18] — 2026-10-14 · ZoeKeyGen ៖ ទម្រង់តាមលំដាប់ការងារ · របាស្ថានភាព · កាតវគ្គ · ចាកចេញស្វ័យប្រវត្តិ · CSP គ្មាន inline style
L29989–30009 · `css-classes` · `keygen-session-security-test` · `layout-check` · `keygen-supabase-admin-test` · `dom-hygiene` · `csp-enforced-test`

### [2.50.63] — 2026-10-14 · APK Android ចែកតាម repo Release public ដាច់ដោយឡែក (រៀបចំប្តូរ repo source ជា Private)
L30010–30034 · `version-bump-scope` · `security-guard-test` · `repository-contract-test` · `notify-apk-link.test.tsx`

### [2.50.62] — 2026-10-14 · ប្រាក់ Sync ត្រឹមត្រូវ ទោះបិទ App ពេលក្រៅបណ្តាញ (ledger replay មិនបញ្ចប់ពាក់កណ្តាលប្រតិបត្តិការ)
L30035–30052 · `emu/money-multidevice-emu-test` · `ledger-replay-companion.test.ts` · `supabase-ledger-replay-companion.test.ts`

### [2.50.61] — 2026-10-13 · ផ្លូវចេញសម្រាប់ការសរសេររង់ចាំដែលផ្ទៀងផ្ទាត់មិនបាន (PIN)
L30053–30070 · `pin-prompt-test` · `doc-scope-test` · `discard-pending-writes.test.tsx`

### [2.50.60] — 2026-10-13 · Deep audit PR #313 ឡើងវិញ ៖ ការសរសេររង់ចាំមិនរារាំង App ទាំងមូល
L30071–30098 · `emu/supabase-rules-parity-test` · `supabase-journal-recovery.test.ts` · `connection-scope-discovery.test.ts` · `native-recovery-plain-cas.test.ts` · `native-receipt-retention.test.ts`

### [2.50.59] — 2026-10-13 · Connection flow ទាំង ៦ ចំណុចតាមសំណើម្ចាស់គម្រោង
L30099–30121 · `emu/supabase-rules-parity-test` · `emu/app-network-e2e-test` · `connection-flow-contract.test.ts` · `connection-request-owner.test.ts` · `durable-connection-write.test.ts` · `ledger-native-retry-identity.test.ts` · `native-durable-write.test.ts`

### [2.50.58] — 2026-10-12 · Audit ផ្តោត race, login/security និង Firebase/Supabase listener
L30122–30144 · `supabase-realtime-race.test.ts` · `auth-flow-race.test.ts` · `firebase-auth-write-ownership.test.ts` · `supabase-auth-write-ownership.test.ts` · `session-expiry-race.test.ts` · `exchange-rate-completion-race.test.ts` · `password-save-race.test.ts` · `supabase-sync-owner.test.ts` · `tenant-app-session.test.ts`

### [2.50.57] — 2026-10-12 · PR #312៖ បញ្ចប់ការកែ race និង barcode ពី Deep audit ឡើងវិញ
L30145–30164 · `money-reality-check` · `redact-dump` · `money-core` · `barcode-key-encoding.test.ts` · `audit-checker-outcomes.test.ts` · `audit-lifecycle.test.ts`

### [2.50.56 / ZoeKeyGen 2.24.17] — 2026-10-12 · Deep audit ទាំង Project និង Link Lookup ចងហាង Supabase
L30165–30196 · `dependency-security-test` · `layout-check` · `sw-revalidation-timeout.test.ts` · `shop-bound-settings.test.ts` · `setup-lookup.test.tsx`

### [2.50.55] — 2026-10-12 · iPhone PWA ៖ scrollbar ពីរត្រួតគ្នា · ប្រវត្តិមិនដល់បាត · កាត់ការងារអំឡុងរមូរ
L30197–30222 · `phone-suggest-idle-scroll.test.ts` · `ios-history-bottom.test.ts` · `scroll-thumb.test.tsx`

### [ZoeKeyGen 2.24.16] — 2026-10-11 · Setup Lookup ៖ ទទួល URL របស់ ZTO ដែលចាប់ផ្ដើម `/`
L30223–30241 · `setup-lookup.test.tsx`

### [2.50.54] — 2026-10-10 · ZoeW ៖ **ហាង Supabase ៖ ប៊ូតុង «📥 បញ្ជី ZTO» លេចពេលបើក App (មិនរង់ចាំបើក ☰)** (រាយការណ៍ម្ចាស់គម្រោងក្រោយ merge PR #309 ៖ «ពេលបើក app ដំបូងអត់មានប៊ូតុង បញ្ជីZTO … តែគ្រាន់តែចុចបើក side menu លេចប៊ូតុង បញ្ជីZTO ភ្លាម ។ ដោយឡែក firebase អត់អីទេ») · ZoeW + ZoeKeyGen `2.24.15` ៖ **ហាង Supabase កត់ model · Serial ទូរស័ព្ទ ដូចកៅអី Key** (សំណើម្ចាស់គម្រោង ៖ «ចង់អោយ Supabase រក្សា model និង serrial id ដូច activate key ដែល» ➜ ជ្រើស «កត់ និងបង្ហាញប៉ុណ្ណោះ»)
L30242–30280 · `gesture-test` · `secret-hygiene` · `keygen-supabase-admin-test` · `supabase-rls-test` · `shop-device-note.test.ts` · `shop-bound-ui-refresh.test.ts` · `setup-lookup.test.tsx`

### [2.50.53] — 2026-10-10 · ZoeW ៖ **iPhone បង្ហាញត្រឹម «iPhone» + កំណែ iOS (ដកការទាយ model ពីទំហំអេក្រង់)** (សំណើម្ចាស់គម្រោង ៖ «បើអោយវាស់តាមទំហំអេក្រង់ចិងចេញ model មិនច្បាស់ថាមួយណាទេ សូមអោយអានពី hardware វិញទៅ» ➜ ពន្យល់ថា web/PWA លើ iPhone អាន hardware មិនបាន ➜ ម្ចាស់គម្រោង ៖ «ចិងដាក់អោយឃើញតែ iPhone ដូចមុនចុះ») · ZoeW + ZoeKeyGen `2.24.14` ៖ **Deep audit ៥ ៖ ការសម្អាត/ការលុបលើ id ដែលធុងសំរាមនៅកាន់ជីវិតចាស់ · SW ZoeKeyGen ទាញឯកសារស្រស់ · ប្រអប់ Extend ប្រាប់ការពិត** (សំណើម្ចាស់គម្រោង ៖ «deep audit … commit ចូល PR#309»)
L30281–30396 · `zto-list-sync-test` · `sw-install-integrity-test` · `health-check-test` · `keygen-session-security-test` · `restore-race-test` · `license-clock-rollback-test` · `clear-history-claim-test` · `zto-cookie-store-test` · `zto-cookie-life.test.ts` · `cleanup-foreign-slot.test.ts` · `exchange-rate-shop-switch.test.ts` · `zto-lock.test.ts` · `push-server.test.ts` · `zto-pages-unknown.test.tsx` · `shop-bound-settings.test.ts` · `device-info.test.tsx` · `trash-retry-session.test.ts` · `push-client.test.tsx` · `locker-assign-session.test.ts` · `clear-history-foreign-slot.test.ts` · `cleanup-resume-session.test.ts` · `session-switch-fuzz.test.ts` · `cleanup-deduct-order.test.ts` · `shop-pending-cleanup.test.tsx`

### [2.50.52] — 2026-10-09 · ZoeW + ZoeKeyGen ៖ **model iPhone ពិតពីទំហំអេក្រង់ × pixel ratio × កំណែ iOS · បន្ទាត់ model/serial គ្មាន emoji** (សំណើម្ចាស់គម្រោង ៖ «កែកន្លែងបង្ហាញ model ឧបករណ៍ អោយស្គាល់ model ពិតសម្រាប់ iphone … និងដក emoji ចេញទាំង ២ កន្លែង model និង serial ទាំងក្នុង ZoeKeyGen និង ZoeW»)
L30397–30535 · `gesture-test` · `sw-install-integrity-test` · `money-guardian-test` · `sdk-offline-boot-test` · `page-nav-test` · `connection-recovery-test` · `keygen-session-security-test` · `panel-snap-ownership-test` · `keygen-notice-test` · `phone-search-swipe-test` · `panel-motion-test` · `ios-panel-glide-test` · `keygen-supabase-admin-test` · `function-surface-test` · `policy-test` · `cleanup-interrupt-atomicity-test` · `keylist-consistency-test` · `phone-suggest-test` · `tx-outcome-test` · `emu/crud-rules-flow` · `cleanup-applied-ownership.test.ts` · `cleanup-journal-cap.test.ts` · `device-info.test.tsx` · `exchange-rate-backend-switch.test.ts` · `push-client.test.tsx`

### [2.50.51] — 2026-10-09 · suggestion បិទពេលប្រអប់លាក់ · emoji scanner មិនលេចចូលកាត · Reduce Motion ទាំងពីរ App
L30536–30557 · `boot-animation-test` · `phone-suggest-test`

### [2.50.50] — 2026-10-09 · ZoeW + ZoeKeyGen ៖ **ឯកជនភាព ៖ Sentry ទទួលតែ error ដែលលាក់ secret រួច (Session Replay · tracing · logs របស់ Loader បិទ) · CSP `script-src` តឹង · អ្នកយាម security** (សំណើម្ចាស់គម្រោង ៖ «deep audit security ការពារ និងពង្រឹង និង leak secret» · «បង្កើតអ្នកយាមសម្រាប់ security គ្រប់ផ្នែក … ទាំងក្នុង repo និង app»)
L30558–30589 · `csp-lazy-resource-test` · `sentry-load-race-test` · `security-guard-test`

### [2.50.49] — 2026-10-09 · ZoeW ៖ **ការដកប្រាក់កញ្ចប់ផុតកំណត់ (៨ ថ្ងៃ) ចុះតែម្តង ទោះ App ស្លាប់ពាក់កណ្តាល — សោដកក្នុង ledger** (ហាង KC-15 · Task #16 · ម្ចាស់គម្រោងជ្រើស «សោដកក្នុង ledger»)
L30590–30643 · `money-guardian-test` · `returned-trash-retention-test` · `write-stall-guard-test` · `cleanup-interrupt-atomicity-test` · `emu/crud-rules-flow` · `remove-stale-session.test.ts` · `cleanup-ledger-key.test.ts`

### [2.50.48] — 2026-10-09 · ZoeW ៖ **ស្វែងរក ៖ ប្រអប់ស្នើលេខធ្លាក់ចុះពេលប្រអប់ទៅដល់ · ចលនាមើលឃើញពេញលើ iPhone · សារទទេទំព័រស្កេនមិនលោតតាម keyboard** (វីដេអូម្ចាស់គម្រោង ៣ ៖ APK · PWA Android · PWA iPhone)
L30644–30677 · `gesture-test` · `state-hygiene` · `panel-snap-ownership-test` · `phone-search-swipe-test` · `panel-motion-test` · `ios-panel-glide-test` · `phone-suggest-test` · `search-glide-hold.test.ts`

### [2.50.47] — 2026-10-09 · ZoeW + Function ZTO ៖ **`/detail` ៖ សោតាមហាង · ចងគណនី · កំណត់សាខា** (សំណើម្ចាស់គម្រោង ៖ «ធ្វើ ២ ៣ ៤ ចុះ» · Handoff ៦ច)
L30678–30732 · `zto-cookie-sync-test` · `zto-proxy-test` · `idtoken-fixture` · `zto-lock.test.ts` · `zto-detail-identity.test.ts`

### [2.50.46] — 2026-10-08 · ZoeW ៖ **ស្វែងរករអិលរលូន (ទំព័រទិន្នន័យ · ទំព័រស្កេន) · 🔔 «🔄 ពិនិត្យកំណែថ្មី» · Supabase មិនកាត់ពីរដង · SW មិនផ្ទុក HTML ជា chunk** (Deep audit ៣ · សំណើម្ចាស់គម្រោង)
L30733–30788 · `phone-search-swipe-test` · `sw-cache-failure-test` · `phone-suggest-test` · `clock-hygiene` · `sw-revalidation-timeout.test.ts` · `ios-entry-search-tap.test.ts` · `notify-update-check.test.tsx` · `supabase-op-retention.test.ts`

### [2.50.45] — 2026-10-08 · ZoeW (iPhone PWA) ៖ **ចុចស្វែងរកលេខ ➜ navbar មិនរំកិល · ☰ · 🩺 បង្ហាញកំណែ iOS 26 ពិត** (រាយការណ៍ម្ចាស់គម្រោង · វីដេអូ)
L30789–30818 · `device-info.test.tsx` · `ios-search-tap-focus.test.ts`

### [2.50.44] — 2026-10-08 · ZoeW · ZoeKeyGen ៖ **ស្គាល់ model · serial ទូរស័ព្ទ (APK · PWA) ➜ ☰ · 🩺 · កៅអី Key ក្នុង ZoeKeyGen** (សំណើម្ចាស់គម្រោង)
L30819–30858 · `license-seat-test` · `keylist-consistency-test` · `emu/license-seat-rules-test` · `notify-apk-link.test.tsx` · `device-info.test.tsx`

### [2.50.43] — 2026-10-08 · ZoeW (APK) ៖ **ទាញ APK ថ្មីក្នុង App ➜ ផ្ទាំងដំឡើង · ប៊ូតុងតែពេល Release ពិតមាន** (សំណើ · រាយការណ៍ម្ចាស់គម្រោង)
L30859–30891 · `notify-apk-link.test.tsx`

### [2.50.42] — 2026-10-08 · ZoeW (iPhone PWA) ៖ **ស្វែងរកលេខ ➜ keyboard មិនរំកិលទំព័រឡើង/ចុះទៀត** (រាយការណ៍ម្ចាស់គម្រោង · វីដេអូ)
L30892–30915 · `ios-search-viewport.test.ts`

### [2.50.41] — 2026-10-08 · ZoeW + ZoeKeyGen ៖ **ចូលប្រព័ន្ធ និង Private Key ស្គាល់ Google Password Manager · iOS Passwords · Private Key ដែលចម្លងមក Load បាន** (សំណើម្ចាស់គម្រោង)
L30916–30947 · `keygen-session-security-test` · `layout-check` · `login-autofill.test.tsx`

### [2.50.40] — 2026-10-08 · ZoeW ៖ **PWA លើ Android ចងក្រយៅដៃ/មុខបាន (passkey · WebAuthn PRF)** (រាយការណ៍ម្ចាស់គម្រោង)
L30948–30973 · `keygen-biometric-test` · `shared-fns` · `biometric-unlock-test` · `biometric-android-prf.test.ts`

### [2.50.39] — 2026-10-08 · ZoeW ៖ **🔔 «កញ្ចប់ជិតផុតកំណត់» និង «កញ្ចប់ដែលដករួច» ជាក្រុមពន្លាដូចម៉ឺនុយ ☰ · មើលបានគ្រប់កញ្ចប់** (សំណើម្ចាស់គម្រោង)
L30974–31001 · `layout-check` · `notifications.test.tsx` · `push-client.test.tsx` · `notify-groups.test.tsx`

### [2.50.38] — 2026-10-08 · ZoeW ៖ **🔔 ៖ link ទាញយក APK កំណែថ្មី · ផ្ទាំង 🔔 ធំជាងលើកុំព្យូទ័រ** (សំណើម្ចាស់គម្រោង)
L31002–31023 · `layout-check` · `notify-apk-link.test.tsx`

### [2.50.37] — 2026-10-08 · ZoeW (APK) ៖ **ប្រអប់សុំសិទ្ធិលែងចាក់សោ App · Back លើប្រអប់ចូលបង្រួម App · keyboard លែងគណនា style គ្រប់ធាតុ · រូបតំណាងរបា navigation តាមផ្ទៃពិត** (Deep audit ២ · ជុំ ១៥ · NATIVE-1 · NATIVE-3 · NATIVE-7 · NATIVE-8)
L31024–31053 · `perf-check` · `push-client.test.tsx` · `native/native-back.test.tsx` · `native/app-lock-away.test.tsx`

### [2.50.36] — 2026-10-08 · ZoeW ៖ **banner កំណែថ្មីលែងគ្របរបា Tab · បញ្ជី ZTO ទាញជាទំព័រពិត · ជួរ 🔔 បង្ហាញ Locker ពេញ · ប្រអប់ PIN ចុច Enter បាន** (Deep audit ២ · ជុំ ១៥ · UI-3 · UI-4 · UI-5/6 · UI-7)
L31054–31080 · `app-lock-test` · `lookup-prefetch-test` · `layout-check` · `pin-prompt-test`

### [2.50.35] — 2026-10-08 · ZoeW ៖ **session ផុត/ចាកចេញ ខណៈ ☰ បើក ➜ ប្រអប់ចូលលែងនៅក្រោមរបា Slide** (Deep audit ២ · ជុំ ១៥ · UI-2)
L31081–31099 · `login-over-drawer.test.tsx`

### [2.50.34] — 2026-10-08 · ZoeW ៖ **កុំព្យូទ័រ ៖ បិទប្រអប់ខណៈ cursor នៅក្នុងប្រអប់អក្សរ ➜ scanner ដៃទទួល focus វិញ** (Deep audit ២ · ជុំ ១៥ · UI-1)
L31100–31119 · `scanner-focus-after-close.test.tsx`

### [2.50.33] — 2026-10-08 · ZoeW ៖ **ថ្ងៃ និងម៉ោងកម្ពុជាគណនាដោយ formatter តែមួយ** (Deep audit ២ · ជុំ ១៤ · SCALE-7)
L31120–31140 · `khmer-timezone-test` · `emu/crud-rules-flow` · `zone-format-cache.test.ts`

### [2.50.32] — 2026-10-08 · ZoeW ៖ **ការដោះ Barcode ពីបញ្ជីប្រឆាំងស្ទួនច្រើនរយក្នុងពេលតែមួយ លែងធ្វើឲ្យអេក្រង់កក** (Deep audit ២ · ជុំ ១៤ · SCALE-6)
L31141–31162 · `registry-release-test` · `registry-flush-scale.test.ts`

### [2.50.31] — 2026-10-08 · ZoeW ៖ **ហាង Supabase ៖ ការធ្វើសមកាលកម្មគណនាឡើងវិញតែទិន្នន័យដែលប្រែ** (Deep audit ២ · ជុំ ១៤ · SCALE-3)
L31163–31184 · `supabase-notify-dirty.test.ts`

### [2.50.30] — 2026-10-08 · ZoeW ៖ **ការសម្អាតស្វ័យប្រវត្តិច្រើនរយកញ្ចប់ក្នុងពេលតែមួយ លែងធ្វើឲ្យអេក្រង់កក** (Deep audit ២ · ជុំ ១៤ · SCALE-2)
L31185–31206 · `cleanup-sweep-batch.test.ts`

### [2.50.29] — 2026-10-08 · ZoeW ៖ **ហាង Supabase ៖ `update()` ច្រើនជាង ៥០០ ផ្លូវមានកិច្ចសន្យាច្បាស់ ៖ បំបែកបានតែ payload idempotent · `increment()` ត្រូវបដិសេធមុនសរសេរ** (Deep audit ២ · ជុំ ១៣ · SUPABASE-6)
L31207–31226 · `supabase-update-contract.test.ts`

### [2.50.28] — 2026-10-08 · ZoeW ៖ **ហាង Supabase ៖ ចាកចេញ ឬចូលគណនីផ្សេងក្នុងផ្ទាំងមួយ ➜ ផ្ទាំងផ្សេងបញ្ចប់សម័យ ហើយមិនប្រើ token គណនីផ្សេង** (Deep audit ២ · ជុំ ១៣ · SUPABASE-1)
L31227–31247 · `supabase-cross-tab-signout.test.ts`

### [2.50.27] — 2026-10-08 · ZoeW ៖ **ម៉ាស៊ីនស្កេន Barcode (WASM) ផ្ទុកមិនបានម្តង មិនធ្វើឲ្យការស្កេនស្លាប់រហូតដល់ Refresh** (Deep audit ២ · ជុំ ១២ · SENTRY-2)
L31248–31269 · `scan-engine-test` · `scan-engine-recovery.test.ts`

### [2.50.26] — 2026-10-08 · ZoeW + ZoeKeyGen ៖ **ភ្ជាប់ Server មិនបាន ក្រោយការផ្ទុកទំព័រឡើងវិញស្វ័យប្រវត្តិអស់ពិដាន ➜ App ប្រាប់ «សូម Refresh ទំព័រ» ហើយឈប់ព្យាយាមឥតប្រយោជន៍** (Deep audit ២ · ជុំ ១២ · NETWORK-1)
L31270–31292 · `shared-fns` · `sdk-offline-boot-test` · `connection-recovery-test`

### [2.50.25] — 2026-10-08 · ZoeW ៖ **កញ្ចប់ «យករួច» ពីបញ្ជី ZTO របស់អតិថិជនដដែល ថ្ងៃដដែល នៅក្នុងជួរតែមួយ** (Deep audit ២ · ជុំ ១១ · ZTO-4 · ការសម្រេចម្ចាស់គម្រោង ៖ បញ្ចូលគ្នា)
L31293–31312 · `zto-born-closed-merge.test.ts`

### [2.50.24] — 2026-10-08 · ZoeW ៖ **ចូលដោយក្រយៅដៃ ឬមុខ (web) ការពារ PIN ដោយ WebAuthn PRF តែប៉ុណ្ណោះ** (Deep audit ២ · ជុំ ១០ · SECURITY-1 · ការសម្រេចម្ចាស់គម្រោង ៖ PRF-only)
L31313–31335 · `biometric-unlock-test` · `biometric-no-device-mode.test.tsx`

### [2.50.23] — 2026-10-08 · ZoeW + ZoeKeyGen ៖ **Sentry ៖ secret របស់ Push និងស្នាមម្រាមដៃមិនចេញ · event មានកំណែ App និងព័ត៌មានកំហុស** (Deep audit ២ · ជុំ ៩ · SECURITY-2 · SENTRY-3)
L31336–31358 · `secret-hygiene` · `sentry-load-race-test`

### [2.50.22] — 2026-10-08 · ZoeW ៖ **ចំណូលថ្ងៃ/ខែមិនរាប់ពីរដង ពេលបណ្តាញដាច់ចំពេលរក្សាទុក ខណៈឧបករណ៍ផ្សេងសរសេរចំណូលដដែល** (Deep audit ២ · MONEY-4 · PR ដាច់ · សំណើម្ចាស់គម្រោង)
L31359–31390 · `revenue-fuzz-test` · `ledger-op-ring.test.ts` · `ledger-not-applied-retry.test.ts`

### [2.50.21] — 2026-10-08 · ZoeW ៖ **ទាញបញ្ជី ZTO មិនបញ្ចូលកញ្ចប់ដែល ZoeW យករួចម្តងទៀត ក្រោយធុងសំរាមត្រូវលុប (COD មិនរាប់ពីរដង)** (Deep audit ២ · ជុំ ៨ · ZTO-2 · តំបន់ចាក់សោ · សំណើម្ចាស់គម្រោង)
L31391–31415 · `zto-signed-only-purge.test.ts`

### [2.50.20] — 2026-10-08 · ZoeW ៖ **ការសម្អាត ៧ ថ្ងៃលើឧបករណ៍ Data Saver · 2G · secret ចាក់សោ មិនដកកញ្ចប់ដែល ZTO ចុះហត្ថលេខារួច** (Deep audit ២ · ជុំ ៧ · ZTO-1 · តំបន់ចាក់សោ · សំណើម្ចាស់គម្រោង)
L31416–31441 · `zto-abandon-blocked-sweep.test.tsx` · `zto-lock.test.ts`

### [2.50.19] — 2026-10-08 · ZoeW ៖ **សម្គាល់ការខល · កែលេខទូរស័ព្ទ ពេលបណ្តាញយឺត ៖ រង់ចាំចម្លើយពិត មិនត្រឡប់ដើមខណៈ transaction នៅរស់** (Deep audit ២ · ជុំ ៦ · SENTRY-1 · សំណើម្ចាស់គម្រោង)
L31442–31465 · `toast-action-truth-test` · `history-patch-retry-test` · `history-patch-late-commit.test.ts`

### [2.50.18] — 2026-10-08 · ZoeW ៖ **ការសម្អាត ឬការលុបដែលចម្លើយមកយឺត មិនសរសេរចូលហាងថ្មីក្រោយប្តូរ Config** (Deep audit ២ · ជុំ ៥ · RACES-2)
L31466–31489 · `late-commit-stale-session.test.ts`

### [2.50.17] — 2026-10-08 · ZoeW ៖ **ZTO បិទម្តងទៀតលើទិដ្ឋភាពចាស់ មិនប្តូរម៉ោងបិទ · ប្តូរ backend ផ្តាច់ listener ចាស់តាម SDK ចាស់** (Deep audit ២ · ជុំ ៤ · ZTO-3 · NETWORK-2)
L31490–31515 · `backend-switch-detach.test.ts` · `close-restamp-idempotent.test.ts`

### [2.50.16] — 2026-10-08 · ZoeW ៖ **ហាង Supabase ៖ claim barcode ក្រោយចម្លើយបាត់ · ចម្លើយ zoe_write ខូច · ចាកចេញពាក់កណ្តាលការទាញ · ប្តូរហាងក្នុងសម័យ** (Deep audit ២ · ជុំ ៣ · SUPABASE-2 · 5 · 4 · 3)
L31516–31550 · `supabase-tenant-switch.test.ts` · `registry-claim-proven.test.ts` · `supabase-signout-stage.test.ts` · `supabase-write-bad-body.test.ts`

### [2.50.15] — 2026-10-08 · ZoeW ៖ **ការសម្អាតស្វ័យប្រវត្តិច្រើនជាង ២០០ កញ្ចប់ក្នុងពេលតែមួយ មិនបាត់កញ្ចប់ពេល App ត្រូវបិទពាក់កណ្តាល** (Deep audit ២ · ជុំ ២ · SCALE-1)
L31551–31574 · `cleanup-journal-cap.test.ts`

### [2.50.14] — 2026-10-08 · ZoeW ៖ **កញ្ចប់ដែលឧបករណ៍ផ្សេងដក ឬលុបរួច មិនត្រឡប់ចូលប្រវត្តិវិញ ពេលស្កេន ឬបញ្ចូលបញ្ជី ZTO របស់អតិថិជនដដែល (ដកលុយពីរដង)** (Deep audit ២ · ជុំ ១)
L31575–31640 · `money-reality-test` · `payload-schema` · `repository-file-coverage` · `concurrent-scan-test` · `policy-test` · `money-core` · `cleanup-interrupt-atomicity-test` · `revenue-fuzz-test` · `tx-outcome-test` · `clock-hygiene` · `emu/crud-rules-flow` · `cleanup-applied-ownership.test.ts` · `merge-into-deleted-item.test.ts` · `cleanup-deduct-order.test.ts`

### [2.50.13] — 2026-10-08 · ZoeW ៖ keyboard រំកិលពីលើទំព័រ (APK Android 11+)
L31641–31659

### [2.50.12] — 2026-10-08 · ZoeW ៖ ផ្ទៃក្រោម WebView ពេល keyboard ឡើង · ការរកឃើញពីការពិនិត្យ [2.50.11]
L31660–31677 · `state-hygiene` · `history-menu-dismiss-test` · `more-menu-scroll.test.ts` · `keyboard-tabbar.test.tsx`

### [2.50.11] — 2026-10-08 · ZoeW ៖ របា Tab ពេល keyboard (APK) · ម៉ឺនុយ (…) ពេលរមូរ · modal ៣ មិនបិទពេលប៉ះផ្ទៃងងឹត
L31678–31696 · `history-menu-dismiss-test` · `more-menu-scroll.test.ts` · `modal-backdrop-keep.test.tsx` · `keyboard-tabbar.test.tsx`

### [2.50.10] — 2026-10-07 · ZoeW ៖ របា Tab ស្ងៀមពេលឈប់រមូរ (វីដេអូ APK «ញ៉ាក់» · «របា tap glitch»)
L31697–31715 · `gesture-test` · `function-surface-test` · `chrome-autohide-intent.test.tsx` · `modal-chrome-state.test.tsx`

### [2.50.9] — 2026-10-07 · ZoeW ៖ ចង្វាក់ស៊ុមសម្រប ១០–១២០Hz ស្គាល់អេក្រង់ Hz ខ្ពស់ · អេក្រង់ LTPO មិនត្រូវចាត់ទុកថាយឺត (សំណើម្ចាស់គម្រោង)
L31716–31734 · `adaptive-refresh.test.ts`

### [2.50.8] — 2026-10-07 · ZoeW ៖ តារាងប្រវត្តិរលូនលើ Android ទាំង App និង PWA · ប្តូរតម្រងត្រឡប់កំពូល · ដក telemetry សាក (សំណើម្ចាស់គម្រោង)
L31735–31755 · `repository-contract-test`

### [2.50.7] — 2026-10-07 · ZoeW ៖ កែ class ជួរចន្លោះប្រវត្តិដែលធ្វើឲ្យ audit CI ធ្លាក់
L31756–31768 · `css-classes`

### [2.50.6] — 2026-10-07 · ZoeW ៖ តារាងប្រវត្តិ APK បង្ហាញជួរតាមទីតាំងរមូរ (សំណើម្ចាស់គម្រោង · រង់ចាំសាកទូរស័ព្ទពិត)
L31769–31788

### [2.50.5] — 2026-10-07 · ZoeW ៖ **បើកធុងសំរាម · បញ្ជី ZTO · ប្រអប់ផ្សេងៗ និងម៉ឺនុយ ☰ / 🔔 រលូន ទោះរមូរដល់ចុងតារាង «ទាំងអស់» (កញ្ចប់ច្រើន)** (សំណើម្ចាស់គម្រោង)
L31789–31857 · `gesture-test` · `perf-check` · `state-hygiene` · `repository-contract-test` · `clock-hygiene` · `modal-chrome-state.test.tsx`

### [2.50.4] — 2026-10-07 · ZoeW ៖ **សារជូនដំណឹង (toast) និយាយការពិត ៖ សារព្រមានមិនត្រូវរុញចេញដោយសារជោគជ័យ · សារពេល App ជាប់សោរង់ចាំដោះសោ · ចំណូលប្រចាំថ្ងៃដែលរង់ចាំបណ្តាញប្រាប់ ⏳ រួច ✅ · គ្មានសារ «សូមប្រាប់ Admin» ក្លែងក្រោយចាកចេញ · ZTO ៖ បញ្ចូលបញ្ជីស្របគ្នា ៤ ខ្សែ (លឿន ~៣–៤ ដង) · `?diag=1` ប្រាប់ពេល ZTO ឆ្លើយ** (Deep audit ជុំ ៥ · សំណើម្ចាស់គម្រោង)
L31858–31922 · `zto-list-sync-test` · `repository-file-coverage` · `zto-proxy-test` · `daily-collected-test` · `locker-scan-direct.test.tsx` · `toast-visibility.test.tsx` · `ledger-stale-session.test.tsx` · `zto-lock.test.ts` · `remove-stale-session.test.ts` · `zto-import-lanes.test.ts` · `collected-sync-pending.test.ts`

### [2.50.3] — 2026-10-06 · ZoeW ៖ **បញ្ជី ZTO ៖ កញ្ចប់ដែល ZTO ចុះហត្ថលេខាក្នុងចន្លោះ តែមកដល់មុនចន្លោះ ចូលជា «យករួច» លើថ្ងៃចុះហត្ថលេខា · ជួរនីមួយៗបង្ហាញថ្ងៃមកដល់ និងថ្ងៃបិទ** (សំណើម្ចាស់គម្រោង)
L31923–31958 · `zto-list-sync-test` · `zto-list-origin.test.tsx` · `zto-signed-only-import.test.tsx`

### [2.50.2] — 2026-10-06 · ZoeW ៖ **តារាងប្រវត្តិ ៖ ជួរឈរ «Locker/តម្លៃ/ចំនួន» នៅចំកណ្តាលតារាង · ប៊ូតុង ខល/បិទ ទំហំតែមួយគ្រប់អេក្រង់ (padding 10px) · លុយច្រើនខ្ទង់មិនត្រូវប៊ូតុងបាំង · ZTO ៖ «ចុះហត្ថលេខា» ដែល ZTO ដាក់តួអក្សរមើលមិនឃើញ (U+200B) រាប់ជាភស្តុតាង · បញ្ជីស្គាល់ប្រភេទស្កេនគ្រប់ភាសា Argus (ខ្មែរ · ចិន · អង់គ្លេស) · សារ ⚠️ «ចុះហត្ថលេខា» បង្ហាញអត្ថបទដែល Function ទទួលពី ZTO** (សំណើម្ចាស់គម្រោង ៖ រូបថតទូរស័ព្ទ · screenshot ៩ ទំហំ ✅ «ok ស្អាត»)
L31959–32025 · `zto-list-sync-test` · `health-check-test` · `layout-check` · `zto-sync-banner-test` · `zto-lock.test.ts` · `zto-signed-mismatch.test.tsx`

### [2.50.1] — 2026-10-06 · ZoeW ៖ **ZTO ស្អាត ៖ ការសម្អាត ៧ ថ្ងៃរង់ចាំបញ្ជី «ចុះហត្ថលេខា» (កញ្ចប់ដែលអតិថិជនយករួចលែងត្រូវដកលុយ) · ការបញ្ចូលបញ្ជីសម្រេចដូចការបិទស្វ័យប្រវត្តិ · បញ្ជីចុះហត្ថលេខាវែងអានតាមថ្ងៃ · បិទតាម ZTO លឿនតាមសកម្មភាព (ទោះកំពុងស្កេន) · ប្រភពកញ្ចប់ក្នុងប្រអប់បញ្ជី ZTO · ជួរ «ចុះហត្ថលេខា» អត្ថបទផ្ទុយលែងបាត់ស្ងាត់ · ភស្តុតាងចុះហត្ថលេខាលែងធ្លាក់ក្រោយ Cookie ផុត · របា «ZTO មិនទាន់បិទ» លែងចាស់ · ប្រភពកញ្ចប់ក្នុងប្រវត្តិ (🇨🇳 ចិន · 🇻🇳 វៀតណាម) · ចុច «កញ្ចប់សរុប» បើកបញ្ជី · ប៊ូតុងខល/បិទ និងលេខរៀងលែងជាន់** (ជុំ ZTO ស្អាត · សំណើម្ចាស់គម្រោង)
L32026–32175 · `setup-link-logout-test` · `zto-list-sync-test` · `health-check-test` · `layout-check` · `partial-pickup-cleanup-test` · `cleanup-clock-guard-test` · `zto-sync-banner-test` · `clock-hygiene` · `emu/crud-rules-flow` · `zto-list-origin.test.tsx` · `zto-signed-truncation.test.tsx` · `zto-list-origin-import.test.tsx` · `zto-signed-sync.test.tsx` · `zto-lock.test.ts` · `barcode-origin.test.tsx` · `lookup-late-answer-busy.test.ts` · `zto-signed-cadence.test.tsx` · `zto-stale-bar.test.tsx` · `zto-abandon-signed-gate.test.tsx` · `zto-signed-mismatch.test.tsx`

### [2.50.0] — 2026-10-06 · ZoeW ៖ **ZTO ៖ ទាញបញ្ជីលឿន · ទាញតែកញ្ចប់មកដល់ · កញ្ចប់ដែល ZTO បិទរួចចូលស្ថិតិ «យករួច» ដូចបិទដោយដៃ · បិទតាម ZTO Palm ស្វ័យប្រវត្តិ · ឈ្មោះសាខាក្នុងប្រអប់បញ្ជី** (សំណើម្ចាស់គម្រោង)
L32176–32225 · `zto-list-sync-test` · `zto-signed-sync.test.tsx` · `zto-lock.test.ts`


## 📦 ផ្នែក ៩ — ការរកឃើញសម័យ React ៖ 2026-10-03 ➜ 2026-12-13 (ផ្លាស់ពីផ្នែក ២ របស់ `docs/HISTORY.md`)

L32226–32229

### 2026-12-13 · សំណើម្ចាស់គម្រោង ៖ Deep audit បន្ត (PR 459 ផ្ទេរមកលើ `main` `8208efc`) — checker ក្លែងបៃតង · Service Worker · ធុងសំរាម · អ្នកយាមចំនួនកញ្ចប់ · ព្រីនស្លាក · ZTO Palm Blobs (A638 · A639 · A640 · A641 · A642 · A643 · A644 · A645 · A646 · A647 · A648 · A649 · A650 · A651 · A652 · A653 · A654 · A655 · A656 · A657)
L32230–32255 · `locker-claim-guard-test` · `price-edit-abort-test` · `checker-coverage` · `returned-trash-retention-test` · `toast-action-truth-test` · `repository-file-coverage` · `supabase-datastore-test` · `partial-pickup-cleanup-test` · `strip-comments` · `write-stall-guard-test` · `toast-truth-test` · `money-core` · `supabase-rls-test` · `revenue-rules-clamp-test` · `reconnect-ladder-test` · `phone-suggest-test` · `exit-code-integrity` · `clock-hygiene` · `emu/supabase-rules-parity-test` · `emu/crud-rules-flow` · `emu/scan-operation-rules-test` · `supabase-write-retry-backoff.test.ts` · `cleanup-trash-unreadable.test.ts` · `license-seat-stage.test.ts` · `supabase-zto-import-perf.test.ts` · `zto-lock.test.ts` · `push-server.test.ts` · `pickup-pending-replay.test.ts` · `label-printer.test.ts` · `pickup-close-plan.test.ts` · `license-invitations-server.test.ts` · `zto-palm-shared.test.ts` · `license-seat-seller.test.ts` · `static-checker-contracts.test.ts` · `palm-sign-outbox.test.tsx` · `package-count-guard.test.ts` · `cleanup-deduct-order.test.ts`
- **A638 · helper ស្រង់កូដក្នុង checker លុយត្រឡប់ stub ស្ងាត់ៗ (checker ក្លែងបៃតង)** · L32233
- **A639 · Service Worker ៖ verdict deploy ដែលចាំ ៦០ វិនាទី សម្រេចឯកសារដែលមកក្រោយ deploy ថ្មី** · L32234
- **A640 · ចម្លើយធុងសំរាមចុងក្រោយបាត់ ➜ កញ្ចប់នៅប្រវត្តិ និងធុងសំរាមព្រមគ្នា (លុយ)** · L32235
- **A641 · អ្នកយាមចំនួនកញ្ចប់ ៖ រោទ៍ខុសក្រោយ Reset · រាយការណ៍ស្ទួន · Sentry បាត់ថ្ងៃ** · L32236
- **A642 · ព្រីនស្លាក ៖ លេខទូរស័ព្ទនៅលើរបាព្រីនក្រោយចាកចេញ (ទិន្នន័យអតិថិជនក្រោយ logout)** · L32237
- **A643 · ZTO Palm ៖ `@netlify/blobs` 11.1.3 ឆ្លើយ `{ modified: true, etag: '' }` លើការសរសេរ CAS ដែល Blobs ឆ្លើយ …** · L32238
- **A645 · checker ចម្លងថេរ sandbox ដោយដៃ (ក្លែងបៃតងពេល App ប្តូរតម្លៃ) · CLAUDE.md ផ្ទុយកូដ** · L32239
- **A646 · `toast-truth-test` ចម្លងថេរ `CONNECTING_GRACE_ATTEMPTS = 3` ដោយដៃក្នុង probe ZoeKeyGen (ក្លែងបៃតង)** · L32240
- **A647 · ការកាត់ keyed ដំបូងលើថ្ងៃ ឬខែគ្មាន ring ចាប់ `prior` ទទេ (A606 · ម្ចាស់ជ្រើសជម្រើស ខ ថ្ងៃ 2026-12-13)** · L32241
- **A648 · journal «បើកវិញ» លើជួរដែលឧបករណ៍ផ្សេងលុប ជាប់ `recovery-pending` (A625 ករណី ក · ម្ចាស់ជ្រើសជម្រើស ក ថ្ងៃ …** · L32242
- **A649 · `reconnect-ladder-test` គំរូ SDK សរសេរ backoff max ៣០ វិ. ដោយដៃ (តម្លៃ admin) ➜ ក្លែងបៃតងលើការដាច់ server វែង …** · L32243
- **A650 · `emu/crud-rules-flow` សរសេរ `CLEAR_HISTORY_CLAIM_LEASE_MS = 120000` ដោយដៃក្នុង sandbox** · L32244
- **A651 · anchor ledger របស់ A647 គ្មាន `txOutcomeWitness`** · L32245
- **A652 · CI ធ្លាក់ទាំង ៥ ផ្នែកលើ `2d8aa15` ដោយ anchor របស់ A647** · L32246
- **A653 · seed ការពារ A625 ករណី ខ ក្នុង `emu/money-multidevice`** · L32247
- **A654 · rules បដិសេធការសរសេរ «យករួច» នៃការស្តារ លើថ្ងៃដែលមានកញ្ចប់យករួចផ្សេង (A625 ករណី ខ)** · L32248
- **A655 · rules A654 ធ្វើឲ្យផ្លូវលឿន SQL របស់ Supabase លែងត្រូវ rules (ល្បឿន · មិនមែនលុយ)** · L32249
- **A656 · journal «បើកវិញ» ជាប់ `recovery-pending` ពេលឧបករណ៍ផ្សេង «ដក» ជួរ (A648 មិនគ្រប់)** · L32250
- **A657 · ការសរសេរ «យករួច» ដែល rules បដិសេធ ព្យាយាមម្តងទៀតគ្មានឈប់ (📌 A654 · ម្ចាស់ជ្រើសជម្រើស ក ថ្ងៃ 2026-12-13)** · L32252

### 2026-12-13 · សំណើម្ចាស់គម្រោង ៖ ផ្ទៀងផ្ទាត់ការងារទាំងអស់ក្នុង PR 462 (A637)
L32256–32259 · `more-menu-scroll.test.ts` · `more-menu-follow.test.ts` · `more-menu-keyboard-close.test.ts`
- **A637 · keyboard បិទ ➜ ធាតុដែលផ្ទុកប៊ូតុងរីកធំ ➜ browser ទាញ `scrollTop` មកវិញ ➜ ម៉ឺនុយបិទ** · L32258

### 2026-12-13 · របាយការណ៍ម្ចាស់គម្រោង ៖ APK ម៉ឺនុយ … មិនបើកពេលកំពុងស្វែងរកលេខ (A636)
L32260–32263
- **A636 · Android WebView ៖ keyboard បិទ ➜ `resize` បិទម៉ឺនុយភ្លាមក្រោយវាបើក** · L32262

### 2026-12-12 · សំណើម្ចាស់គម្រោង ៖ ផ្ទៀងផ្ទាត់ការងារទាំងអស់ក្នុង PR 461 (A634 · A635)
L32264–32268 · `gesture-test` · `phone-search-swipe-test` · `panel-motion-test` · `ios-panel-glide-test` · `layout-thrash` · `chrome-autohide-intent.test.tsx`
- **A634 · iOS Home Screen និង Android ៖ របាលាក់ ហើយរមូរចុះពីកំពូលបញ្ជី ➜ របាលោតចេញមក ហើយបាត់វិញ** · L32266
- **A635 · ទាញម្រាមដៃចុះនៅកំពូល ៖ ទីតាំងដែលចាំទុកចាស់រារាំងការបង្ហាញរបា** · L32267

### 2026-12-12 · របាយការណ៍ម្ចាស់គម្រោង ៖ របា Tab មិនលាក់ពេលដល់ចុងបញ្ជី · ម៉ឺនុយ ⋮ · … លោតខុសទីតាំងពេលស្វែងរកលេខ (A632 · A633)
L32269–32273 · `gesture-test` · `state-hygiene` · `history-menu-dismiss-test` · `layout-thrash` · `modal-keyboard-device-test` · `more-menu-follow.test.ts` · `chrome-autohide-intent.test.tsx`
- **A632 · iOS Home Screen ៖ រមូរដល់ចុងបញ្ជីប្រវត្តិ ហើយរបា Tab មិនលាក់** · L32271
- **A633 · ម៉ឺនុយ ⋮ · … លោតខុសទីតាំងពេលស្វែងរកលេខទូរស័ព្ទ** · L32272

### 2026-12-12 · សំណើម្ចាស់គម្រោង ៖ បញ្ជីប្រវត្តិ iPhone មិនដល់បាត · Auto-hide iPhone នៅតែមិនល្អ (A630 · A631)
L32274–32278 · `panel-motion-test` · `chrome-autohide-intent.test.tsx` · `ios-home-card-foot.test.ts`
- **A630 · iOS Home Screen ៖ ចន្លោះទទេក្រោមជួរចុងក្រោយពេលរបា Tab លាក់** · L32276
- **A631 · iOS ៖ អូសម្រាមដៃឡើង តែរបា Tab នៅលេច** · L32277

### 2026-12-12 · សំណើម្ចាស់គម្រោង ៖ កាតប្រវត្តិមិនឈរលើ keyboard លើ PWA Android · របា Tab iPhone មិនតាមទិសអូស (A627 · A628)
L32279–32283 · `android-web-keyboard.test.tsx` · `chrome-autohide-intent.test.tsx` · `keyboard-tabbar.test.tsx`
- **A627 · PWA Android ៖ កាតប្រវត្តិរត់ក្រោម keyboard** · L32281
- **A628 · iPhone ៖ របា Tab លេចមកវិញក្រោយអូសឡើង** · L32282

### 2026-12-11 · សំណើម្ចាស់គម្រោង ៖ Deep audit ទាំងប្រព័ន្ធ — mutation លើ source ពិត · seed fuzz ថ្មី · parity Supabase ↔ Firebase · បន្ទុក · journal «យករួច» ជាប់ (A622 · A623 · A624 · A625)
L32284–32297 · `auth-recovery-test` · `owned-rtdb-command` · `supabase-money-multishop-test` · `license-seat-test` · `hang-guard` · `locker-claim-guard-test` · `connection-state-fuzz-test` · `payload-schema` · `checker-coverage` · `license-grace-test` · `collected-value-fuzz-test` · `trash-modal-test` · `doc-scope-test` · `write-stall-guard-test` · `clear-history-claim-test` · `stale-clear-claim-test` · `revenue-fuzz-test` · `collected-mirror-fuzz-test` · `phone-suggest-test` · `exit-code-integrity` · `monthly-report-test` · `emu/money-multidevice-emu-test` · `collected-deduction-landed.test.ts` · `supabase-pickup-cleanup.pg.test.ts` · `claim-clock-boundaries.test.ts` · `ledger-writer-contract.test.ts` · `close-pickup-key-race.test.ts`
- **A622 · `isActiveClearHistoryClaim()` ៖ claim «លុបទាំងអស់» ដែលចុះពេលហួសព្រំដែនខាងមុខ គ្មានអ្នកយាម** · L32287
- **A626 · key «យករួច» បាត់ ពេលការបិទ និងការលុបជួរដដែលព្រមគ្នា (ស្ថិតិកញ្ចប់ · អតិថិជន · លុយត្រឹមត្រូវ)** · L32290
- **A625 · journal «យករួច» ជាប់ `recovery-pending` ជារៀងរហូត (ភាពរស់ · លុយត្រឹមត្រូវ)** · L32291
- **A623 · parity ៖ ផលបូកជួរ sub-cent បង្គត់ខុសគ្នា (វាស់លើ Postgres ក្នុងម៉ាស៊ីន · ភាពធ្ងន់ទាប)** · L32292
- **A624 · បន្ទុក (ក្លែងពីថេរ មិនមែនវាស់លើ production)** · L32293

### 2026-12-11 · សំណើម្ចាស់គម្រោង ៖ App Android ផ្ញើ Sign ក្នុង background ពេលចុច Sign ហើយបិទ App ភ្លាម (A621)
L32298–32301 · `palm-sign-outbox.test.tsx` · `native/sign-keep-alive.test.ts`
- **A621 · ការងារ Sign ដែលរក្សាទុក ឈប់ភ្លាមពេល App ចេញពីមុខ** · L32300

### 2026-12-11 · សំណើម្ចាស់គម្រោង ៖ ផ្ទាំងផ្ទៀងផ្ទាត់វគ្គលោតពេលបើក App រួចចុចស្វែងរកលេខទូរស័ព្ទ
L32302–32306 · `session-wake-clock.test.tsx` · `native/boot-clock.test.ts`
- **A619 · ទូរស័ព្ទដេក ➜ ម៉ោង Server មិនទុកចិត្ត ➜ ផ្ទាំងផ្ទៀងផ្ទាត់វគ្គលោតពេលចុចដំបូង** · L32304
- **A620 · ការសុំម៉ោង Server ថ្មីជាប់ gap ៣០ វិនាទី** · L32305

### 2026-12-11 · សំណើម្ចាស់គម្រោង ៖ Scrollbar មិនដល់បាត · ជ្រុងកាតប្រវត្តិជ្រុលចូលជ្រុងអេក្រង់ · Auto-hide មិនរលូន · Tab បាំងទំព័រស្កេន · Sign ពេល keyboard បើក
L32307–32312 · `panel-motion-test` · `modal-keyboard-button-tap.test.tsx`
- **A616 · កាតប្រវត្តិ iOS App លើ Home Screen ឈប់ ៨px លើបាតអេក្រង់ ➜ ជ្រុងកាតក្នុងជ្រុងមូលអេក្រង់ · Scrollbar ខ្លី** · L32309
- **A617 · Auto-hide ប្តូរ padding តារាងពី កម្ពស់ Tab ➜ ០ ➜ បញ្ជីលោត** · L32310
- **A618 · ផ្ទាំង Sign iOS ៖ ចុច Sign ពេល keyboard បើក ➜ បិទ keyboard តែប៉ុណ្ណោះ** · L32311

### 2026-12-11 · សំណើម្ចាស់គម្រោង ៖ iOS 27 ផ្ទៃព្រិលខាងលើដោយមិនរុញ header · របា Tab Liquid Glass · កាតប្រវត្តិដល់បាត (A613 · A614 · A615)
L32313–32318 · `layout-check` · `panel-motion-test`
- **A613 · ការរុញ navbar · ☰ · 🔔 គេចផ្ទៃព្រិលទុកចន្លោះទទេខាងលើធំ** · L32315
- **A614 · របា Tab iOS PWA ពេញទទឹង ➜ គ្រាប់កញ្ចក់អណ្តែត · កាតប្រវត្តិដល់បាត** · L32316
- **A615 · iPad ផ្តេក (≥ 992px) App លើ Home Screen ៖ គែមក្រោមកាតចេញពីអេក្រង់ · ជួរចុងក្រោយនៅក្រោមបន្ទាត់ Home** · L32317

### 2026-12-10 · សំណើម្ចាស់គម្រោង ៖ មុខងារ «🔑 ប្តូរ PIN» (A612)
L32319–32322 · `connection-recovery-test` · `pin-change.test.tsx` · `pin-change-outbox-idb.test.ts`
- **A612 · គ្មានផ្លូវប្តូរ PIN ដោយរក្សាការកំណត់** · L32321

### 2026-12-10 · សំណើម្ចាស់គម្រោង ៖ «ចាក់សោពេលបើក App» បិទជាលំនាំដើម (A611)
L32323–32326 · `app-lock-test`
- **A611 · ការចាក់សោពេលបើក App បើកស្វ័យប្រវត្តិពេលមាន PIN** · L32325

### 2026-12-10 · វាស់ Modal លើ iPad គ្រប់ទំហំ ៖ navbar ≥ 992px នៅក្រោមម៉ោង (A610)
L32327–32330 · `gesture-test` · `perf-check` · `modal-keyboard-test` · `layout-check` · `panel-motion-test` · `ios-panel-glide-test`
- **A610 · navbar iPad ផ្តេកនៅក្រោមរបាម៉ោង** · L32329

### 2026-12-10 · សំណើម្ចាស់គម្រោង ៖ «ទាញបញ្ជីពី ZTO» បើកជាលំនាំដើម (A609)
L32331–32334 · `zto-list-sync-test` · `zto-palm-list.test.tsx`
- **A609 · App ថ្មីបិទ «ទាញបញ្ជីកញ្ចប់ពី ZTO»** · L32333

### 2026-12-10 · iOS 27 ពិត ៖ ក្បាល ☰ · 🔔 នៅក្នុងផ្ទៃព្រិល · របា Tab iOS PWA ក្រាស់ (A608)
L32335–32338 · `layout-check` · `panel-motion-test`
- **A608 · ក្បាលផ្ទាំង ☰ · 🔔 នៅក្នុងផ្ទៃព្រិល iOS 26+ · របា Tab iOS PWA ក្រាស់** · L32337

### 2026-12-10 · iOS 27 ៖ ផ្ទៃព្រិលរបស់ប្រព័ន្ធគ្រប navbar App លើ Home Screen (A607)
L32339–32342 · `layout-check`
- **A607 · iOS 26+ «scroll edge effect» គ្រប logo និងចំណងជើង navbar** · L32341

### 2026-12-10 · Sentry ៖ ការសម្អាត «ត្រឡប់» ពេលបណ្ដាញដាច់ (1T) · ការកាត់ keyed ដំបូងលើថ្ងៃគ្មាន ring (D) (A605 · A606)
L32343–32347 · `cleanup-deduct-order.test.ts`
- **A605 · alarm ប្រាក់ក្លែង ពេលការអាន ledger មុនកាត់ធ្លាក់** · L32345
- **A606 · ការកាត់ keyed ដំបូងលើថ្ងៃដែលគ្មាន ring ➜ resume បញ្ជាក់មិនបាន** · L32346

### 2026-12-04 · Deep audit ១០ ដំណាក់កាល ៖ ចំណូលយករួច · ស្ថិតិខែចាស់ · ស្កេន Supabase · Push · certs ZTO · checker បៃតងក្លែង · Sentry · ត្រាបិទជួរ (A591–A604)
L32348–32365 · `money-reality-check` · `late-commit-test` · `supabase-money-multishop-test` · `zto-list-sync-test` · `db-stall-guard-test` · `ledger-failed-apply-revert-test` · `money-reality-test` · `money-guardian-test` · `perf-check` · `code-duplication-test` · `wiring` · `secret-hygiene` · `stats-screen-agreement-test` · `checker-coverage` · `collected-value-fuzz-test` · `sdk-surface` · `zto-proxy-test` · `trash-modal-test` · `function-surface-test` · `pickup-barcode-identity-test` · `stats-measurable-gate-test` · `modal-keyboard-device-test` · `money-core` · `revenue-rules-clamp-test` · `phone-suggest-test` · `zto-budget-test` · `zto-sync-banner-test` · `monthly-report-test` · `zto-certs-waiter-deadline.test.ts` · `remove-pickup-key.test.ts` · `pickup-cleanup-batch.test.ts` · `zto-return-basis-boundary.test.ts` · `row-closed-at-stamp.test.ts` · `collected-deduction-landed.test.ts` · `zto-lock.test.ts` · `push-server.test.ts` · `supabase-pickup-cleanup.pg.test.ts` · `supabase-scan-refusal-evidence.test.ts` · `manual-adjust-old-month.test.ts` · `scan-queue.test.tsx`
- **A591 · កែស្ថិតិដោយដៃលើខែដែលលែងរក្សា** · L32350
- **A592 · «ចំណូល (យករួច)» ដកស្ទួនក្នុងចន្លោះ ledger ➜ ទង់** · L32351
- **A593 · ស្កេន Supabase ដែល Server បដិសេធមុនសរសេរ ជាប់ HOLD រហូត** · L32352
- **A594 · Push ៖ tombstone ច្រើន ➜ ឧបករណ៍ថ្មីទទួល 503 រហូត** · L32353
- **A595 · វិញ្ញាបនបត្រ Firebase ៖ អ្នករង់ចាំក្រោយ រង់ចាំពិដានអ្នកមុន** · L32354
- **A596 · checker បៃតងក្លែង ៣** · L32355
- **A597 · Mutation testing ១៩ លើតក្កវិជ្ជាលុយ និងពេលវេលា** · L32356
- **A598 · CLI លុយលើទិន្នន័យពិត មិនស្គាល់ helper ថ្មីរបស់ A592** · L32357
- **A599 · ថេរ sandbox ចម្លងដោយដៃ ៩២ កន្លែងក្នុង checker ១៧** · L32358
- **A600 · `sdk-surface` មើលរំលង member តាម alias SDK** · L32359
- **A601 · `wiring` អះអាងអវត្តមានដោយគ្មាន floor** · L32360
- **A604 · ជុំសម្អាតចាប់ផ្តើមការសម្អាតឥតប្រយោជន៍** · L32361
- **A603 · ត្រាបិទជួរក្លែងលើផ្លូវដក barcode** · L32362
- **A602 · Sentry លេចកូដអញ្ជើញ License និងភស្តុតាងចែកចាយ Palm** · L32363

### 2026-12-03 · ខ្សែរមូរ APK ធ្លាក់ផុតស៊ុមតារាងក្នុង tab ស្កេន (A590)
L32366–32369 · `scroll-thumb.test.tsx`
- **A590 · របាយការណ៍ម្ចាស់គម្រោង** · L32368

### 2026-12-03 · «🔎 មើលលេខ» ជំនួសការបោះពុម្ពស្លាក (A589)
L32370–32373 · `layout-check` · `print-relayout.test.tsx` · `export-request-snapshot.test.ts` · `phone-view-scan.test.ts`
- **A589 · សំណើម្ចាស់គម្រោង** · L32372

### 2026-12-03 · Sentry 1N/1Q ៖ purge ឆ្លងកាត់ logout បិទការសរសេរ (A586) · `websocket-driver` GHSA (A587) · CI PR #447 (A588)
L32374–32380 · `setup-link-logout-test` · `payload-schema` · `scan-remove-mode-test` · `connection-recovery-test` · `item-money-integrity-test` · `scanner-modal-queue.test.tsx` · `supabase-purge-relogin.test.ts`
- **A586 · Sentry `JAVASCRIPT-REACT-1N` (regressed) + `JAVASCRIPT-REACT-1Q`** · L32376
- **A588 · CI PR #447 ធ្លាក់ ៥ ផ្នែក (ការថយក្រោយពី 2.50.236–237 ដែលតេស្តផ្ដោតមិនឃើញ)** · L32377
- **A587 · `websocket-driver` ≤ 0.8.1 GHSA critical** · L32379

### 2026-12-03 · ស្កេនកញ្ចប់ ➜ បោះពុម្ពស្លាកលេខទូរស័ព្ទភ្លាម (A585)
L32381–32387 · `setup-link-logout-test` · `pin-prompt-test`
- **A585 · សំណើម្ចាស់គម្រោង** · L32383

### 2026-12-03 · ស្កេនចូលជួរ «📥» ពេលភ្ជាប់ Lookup (A583) · ជួររបស់គណនីមួយលុបជួរគណនីផ្សេងលើឧបករណ៍ដដែល (A584)
L32388–32397 · `state-hygiene` · `layout-check` · `function-surface-test` · `clock-hygiene` · `scan-queue.test.tsx`
- **A583 · សំណើម្ចាស់គម្រោង** · L32390
- **A584 · ជួរមួយលើឧបករណ៍ (រកឃើញក្នុងការកែនេះ)** · L32393

### 2026-11-29 · ZTO ៖ verdict «មិនច្បាស់» (`null`) របស់ barcode បិទ មិនដែលសួរម្តងទៀត · ពិនិត្យ ZTO Cookie/Palm (A581)
L32398–32407 · `empty-state-truth-test` · `comments` · `function-surface-test` · `zto-sync-banner-test` · `zto-sign-evidence-refresh.test.ts` · `zto-palm-server.test.ts` · `zto-returned-evidence-age.test.ts`
- **A581 · របាយការណ៍ម្ចាស់គម្រោង** · L32400
- **A582 · Palm ៖ ធុងសំរាម «ត្រឡប់» ៨ ថ្ងៃមិនដែលបាន 🔒 (សំណើម្ចាស់គម្រោង «កែអោយស្អាត»)** · L32405

### 2026-11-29 · ល្បឿន ZTO Sign និងពិនិត្យស្ថានភាព ៖ វាស់លើ production + ម៉ូដែល · ការភ្ជាប់ Supabase និងឃ្លាំងរូបទុក ៦០ វិ · ការហៅ ZTO ប្រើការភ្ជាប់ដែលទើបទំនេរ · អានស្របគ្នាពេលការភ្ជាប់ពីរបើក (A580)
L32408–32421 · `zto-list-sync-test` · `zto-palm-sign-latency.test.ts` · `supabase-server-session.test.ts` · `zto-lock.test.ts` · `zto-palm-sign-server.test.ts` · `palm-sign-reservation.test.ts`
- **A580 · សំណើម្ចាស់គម្រោង** · L32410

### 2026-11-27 · ពិនិត្យ Sentry ដែលនៅសល់លើ production (អានតែប៉ុណ្ណោះ) ៖ គ្មានកំហុសកូដថ្មី (A579)
L32422–32425
- **A579 · production ក្រោយ A576–A578** · L32424

### 2026-11-27 · Sentry JAVASCRIPT-REACT-1J · 1E · Y ៖ cleanup Palm អានបរាជ័យមុនការសរសេរ ➜ Sentry money ខុស (A577 · ZoeW 2.50.234)
L32426–32429 · `money-guardian-test` · `pickup-cleanup-collected-race.test.ts`
- **A577 · read phase មិនមែន money** · L32428

### 2026-11-27 · ឧបករណ៍ដែលចាញ់ការលុបធុងសំរាមព្រមគ្នា បង្ហាញ «⏳» ខុស (A578 · ZoeW 2.50.234)
L32430–32433 · `write-stall-guard-test` · `purge-restore-registry-race.test.ts`
- **A578 · purge ដែលឧបករណ៍ផ្សេងបញ្ចប់** · L32432

### 2026-11-27 · Sentry JAVASCRIPT-REACT-1N ៖ ឧបករណ៍ ២ សម្អាតធុងសំរាមដដែលព្រមគ្នា ➜ «unknown» មិនពិត និងការសរសេរជាប់ (A576 · ZoeW 2.50.234)
L32434–32437 · `supabase-purge-source-conflict.test.ts`
- **A576 · `purge-source-conflict` ជា `not-applied`** · L32436

### 2026-11-26 · Dark mode ៖ ការជាន់ selector មូលដ្ឋានលុបពណ៌ស្ថានភាព · ពណ៌ប៊ូតុងជាអក្សរខ្សោយលើផ្ទៃងងឹត (A575 · ZoeW 2.50.233)
L32438–32441 · `dark-theme.test.tsx`
- **A575 · Dark mode (ម្ចាស់ស្នើ ៖ ☰ ➜ ឧបករណ៍ · លំនាំដើមតាមទូរស័ព្ទ · គ្មាន PIN)** · L32440

### 2026-11-26 · ព្រំដែនស្តារដែលនៅសល់ ៖ URL · Server ខុស project · កំណត់ត្រាការប្តូរ policy · policy ហាង Firebase (A574 · ZoeW 2.50.232)
L32442–32445 · `firebase-provision-test` · `keygen-supabase-admin-test` · `backend-url-canonical.test.ts` · `supabase-pickup-reset-applied.pg.test.ts` · `zto-restore-proof.test.ts` · `supabase-original-tenant.pg.test.ts` · `supabase-admin-restore-policy.pg.test.ts` · `zto-restore-verification.test.ts`
- **A574 · ព្រំដែន ៤ ក្រោយ A573 (ម្ចាស់ស្នើ «ធ្វើអោយត្រឹមត្រូវស្អាត»)** · L32444

### 2026-11-26 · Restore hosted Palm ផ្ទៀងលើ production · ZoeKeyGen កំណត់ការស្តារហាង Supabase (A573 · ZoeKeyGen 2.24.57)
L32446–32450 · `supabase-datastore-test` · `keygen-supabase-admin-test` · `supabase-rls-test` · `supabase-admin-restore-policy.pg.test.ts`
- **A573 · ហាង Supabase ថ្មីត្រូវការ SQL Editor ដើម្បីបើក 🔄 ស្តារ** · L32448

### 2026-11-26 · Deep audit ៖ សារស្តារ «រង់ចាំ» ដែលមិនពិត (A570) · `function-surface-test` បៃតងក្លែង + function ស្លាប់ ២ (A571) · ទិន្នន័យ production ផ្ទៀងស៊ីគ្នា · បើក Restore ZTO លើ production (A572) (ZoeW 2.50.231 · ZoeKeyGen 2.24.56)
L32451–32459 · `license-seat-test` · `license-grace-test` · `function-surface-test` · `pickup-barcode-identity-test` · `daily-collected-test`
- **A570 · 🔄 ស្តារ ប្រាប់ «រង់ចាំ» លើការកំណត់ដែលគ្មាន** · L32453
- **A572 · ការបើក Restore ZTO លើហាង Supabase production (សំណើម្ចាស់ 2026-11-26 ៖ «រៀបចំអោយត្រឹមត្រូវស្អាត» ➜ ជម្រើស …** · L32454
- **A571 · `function-surface-test` បៃតងក្លែងលើ function ស្លាប់** · L32455

### 2026-11-25 · ការបិទដោយភស្តុតាង ZTO ចុះ «ចំណូលប្រចាំថ្ងៃ (តាមថ្ងៃយក)» ថ្ងៃដែល ZoeW ដឹង មិនមែនថ្ងៃ Sign (A568 · A569 · ZoeW 2.50.230)
L32460–32467
- **A568 · របាយការណ៍ម្ចាស់គម្រោង** · L32462
- **A569 · ការងារ Sign durable បិទក្នុង ZoeW យឺត (ម្ចាស់សង្ស័យ ៖ «Sign រួចគេបិទ App ភ្លាម»)** · L32465
- **A568 · កែទិន្នន័យចាស់លើ server តាមសំណើម្ចាស់ (2026-11-25 ៖ «ធ្វើទាំង2ទៅ»)** · L32466

### 2026-11-24 · `exit-code-integrity` ៖ datastore មានផ្នែកផ្ទាល់ខ្លួន · mutation datastore រត់ស្របគ្នា (A567 · ឧបករណ៍ audit តែប៉ុណ្ណោះ)
L32468–32477 · `checker-coverage` · `supabase-datastore-test` · `exit-code-integrity` · `audit-exit-state.test.ts`
- **A567 · ផ្នែក `exit-code-integrity 1/4` នៅរឹមតូចលើម៉ាស៊ីនយឺត (ក្រោយ A566)** · L32470

### 2026-11-24 · Deep audit ជុំ ២ ៖ witness settle ការកែទឹកប្រាក់ (A564) · journal pickup ជាប់ HOLD រហូត (A565) · Supabase ១៦ ហាង × ៤ ឧបករណ៍ · npm audit · inventory ត្រា DB · ការសម្រេចម្ចាស់ សមត្ថភាព
L32478–32490 · `firebase-provision-test` · `supabase-datastore-test` · `write-stall-guard-test` · `cleanup-interrupt-atomicity-test` · `tx-outcome-test` · `exit-code-integrity` · `clock-hygiene` · `pickup-close-plan.test.ts` · `price-edit-unknown.test.ts`
- **A564 · witness ជំហាន settle នៃការកែទឹកប្រាក់ទាមទារ identity ជួរទាំងមូល** · L32481
- **A565 · journal pickup ជាប់ HOLD រហូត ក្រោយ App បិទពាក់កណ្តាល «បិទកញ្ចប់ទាំងមូល» ហើយឧបករណ៍ផ្សេងបិទ sibling** · L32482
- **A566 · ផ្នែក `exit-code-integrity 1/4` ជិតពេញថវិកាជានិច្ច (មានស្រាប់លើ main)** · L32483

### 2026-11-24 · Deep audit ទាំងមូល ៖ witness ការផ្លាស់ទៅធុងសំរាម (A561) · ការបណ្តេញសាលក្រម ZTO (A562) · ភស្តុតាងស្តារជំនាន់ (A563) · ការសម្រេចម្ចាស់ D1 · D2 · dead code
L32491–32507 · `late-commit-test` · `zto-list-sync-test` · `hang-guard` · `runall-runner-test` · `perf-check` · `checker-coverage` · `version-bump-scope` · `cleanup-interrupt-atomicity-test` · `revenue-fuzz-test` · `tx-outcome-test` · `zto-sync-banner-test` · `exit-code-integrity` · `trash-retry-session.test.ts` · `cleanup-applied-foreign-op.test.ts` · `zto-remind-days.test.ts`
- **A561 · witness ការផ្លាស់ barcode ទៅធុងសំរាមគ្មានអ្នកយាម** · L32497
- **A562 · សាលក្រម ZTO ថ្មីអាចត្រូវបណ្តេញភ្លាម (គ្មានអ្នកយាម)** · L32498
- **A563 · ការស្តារទទួលភស្តុតាងការដកនៃជំនាន់មុន (គ្មានអ្នកយាម)** · L32499

### 2026-11-23 · Deep audit ៖ ចម្លើយ RPC ក្រុម `jsonb_agg` ➜ `string_agg` (A556 · SQL-only) · ជួរ `idle` មិនកាន់ slot (A558 · ZoeW `2.50.228`) · COD ក្រោមសេនពី ZTO ➜ សេន (A557 · ZoeW `2.50.228`)
L32508–32524 · `zto-list-sync-test` · `lookup-prefetch-test` · `zto-proxy-test` · `doc-scope-test` · `zto-signed-status-test` · `supabase-rls-test` · `zto-sync-banner-test` · `supabase-batch-reply-linear.pg.test.ts` · `supabase-write-retry-backoff.test.ts` · `zto-list-money-cents.test.ts` · `zto-list-money-cents.pg.test.ts` · `lookup-modes-money.test.ts` · `palm-sign-outbox.test.tsx` · `supabase-batch-concurrency.pg.test.ts`
- **A560 · តេស្ត flaky** · L32520

### 2026-11-23 · កញ្ចប់ «យករួច» ចូលធុងសំរាមយឺតក្រោយបញ្ចូលលឿន ➜ RPC សម្អាតជាក្រុម · ម៉ោង Sign ពេលបញ្ចូល · សារមួយ (ZoeW `2.50.227`)
L32525–32534 · `money-cookie-blob` · `money-checker-truthfulness-test` · `emu/crud-rules-flow` · `pickup-cleanup-batch.test.ts` · `money-cookie-network-gate.test.ts` · `supabase-pickup-cleanup.pg.test.ts`

### 2026-11-23 · RPC ម៉ាស៊ីនមេ `zoe_scan_commit_v1` ជំនួស request រាប់ពាន់ពេលបញ្ចូល ZTO លើ Supabase (ZoeW `2.50.226` · ជម្រើស ៣)
L32535–32543 · `zto-list-sync-test` · `code-duplication-test` · `supabase-rls-test` · `scan-month-orchestration-test` · `clock-hygiene` · `emu/import-paired-sdk-test` · `supabase-zto-import-perf.test.ts` · `supabase-scan-commit.pg.test.ts` · `session-switch-fuzz.test.ts`

### 2026-11-22 · វាស់ផ្ទាល់ក្រោយ SQL `20261122210000` + កែ Client ឈប់ ៦០–៧០/១០០ និង ~10,000 requests (ZoeW `2.50.225`)
L32544–32558 · `supabase-zto-import-perf.test.ts` · `zto-lock.test.ts`

### 2026-11-22 · វាស់ផ្ទាល់លើ Supabase Nano រកឃើញ `zoe_eval_fast` v1 យឺត ២.៤៣ ដងលើ rule chain ជ្រៅ (`20261122210000_zoe_eval_flat_perf.sql` · SQL-only)
L32559–32569 · `repository-file-coverage` · `supabase-zto-import-perf.test.ts`

### 2026-11-22 · បន្ទុក CPU 93% Supabase ពេលបញ្ចូលបញ្ជី ZTO (Client + SQL · 2.50.223)
L32570–32582 · `supabase-datastore-test` · `supabase-rls-test` · `supabase-zto-import-perf.test.ts`

### 2026-11-20 · Deep audit ប្រព័ន្ធទាំងមូល (Waves 1–6) ៖ លុយ · ស្តារ · សុវត្ថិភាព · ZTO · Push · Android · QA
L32583–32607 · `sw-shell-latency-test` · `offline-shell-test` · `exit-code-integrity` · `deep-audit-matrix-and-scale.test.ts` · `deep-audit-wave3-security-sync.test.ts` · `deep-audit-wave4-zto-push-sign.test.ts` · `deep-audit-wave2-purge-attestation.test.ts` · `deep-audit-wave5-platform-qa.test.ts` · `deep-audit-wave1-money-restore.test.ts` · `palm-sign-outbox.test.tsx`

### 2026-11-19 · ចម្លើយយឺតក្នុង Setup QR និង Activation
L32608–32613

### 2026-11-19 · Supabase Health Check និងសំណើដែលត្រូវបោះបង់
L32614–32617

### 2026-11-19 · Health Check ជុំដំបូងរង់ចាំយូរ
L32618–32621

### 2026-11-19 · Firebase Provisioning និងថត State រួម
L32622–32625

### 2026-11-19 · ការរត់ឧបករណ៍ពីរជាន់គ្នា
L32626–32630

### 2026-11-19 · Audit បន្តលើ `c489a45` ៖ កាមេរ៉ា សារបញ្ចូល និង Drive watcher
L32631–32638 · `batch-scan-save-outcome.test.ts` · `camera-acquisition-owner.test.ts`

### 2026-11-19 · Audit ទាំង repo លើ `e8dfee6` និងការកែលទ្ធផលមិនប្រាកដ
L32639–32649 · `supabase-account-transport.test.ts` · `keygen-supabase-code-output.test.ts` · `firebase-provision-runtime.test.ts` · `firebase-business-audit.test.ts` · `firebase-provision-rules-wrapper.test.ts`

### 2026-11-19 · កែ fixture របស់ Audit #1356 លើ `b1f0157`
L32650–32658 · `registry-release-test` · `connection-state-fuzz-test` · `layout-check` · `comments` · `keygen-supabase-admin-test` · `setup-link-roundtrip-test` · `listener-store-vm.test.ts` · `layout-react-node-ownership.test.tsx` · `setup-link-checker-wiring.test.ts`

### 2026-11-19 · ការផ្ទៀងរបាយការណ៍ និងការបញ្ជូនលទ្ធផលលើមូលដ្ឋាន `3b1d57d`
L32659–32669 · `firebase-provision-test` · `lookup-freshness-test` · `empty-state-truth-test` · `semantic-ui-color-test` · `monthly-report-test` · `monthly-report-live-view.test.tsx` · `lookup-freshness-vm.test.ts` · `android-signing-preflight.test.ts` · `keygen-setup-link-output.test.ts` · `report-import-dialog.test.tsx`

### 2026-11-18 · ស្តារការកែ local ដែលបាត់ក្រោយ workspace ចាប់ផ្ដើមឡើងវិញ
L32670–32678 · `firebase-backup-test` · `license-invitation-default-ui-test` · `zto-import/test` · `sheet-import-input-validation.test.ts` · `sheet-import-protocol.test.ts` · `camera-acquisition-owner.test.ts` · `import-prepare-generation.test.ts`

### 2026-11-18 · តភ្ជាប់អ្នកយាម CI ឱ្យស៊ីនឹងផ្ទាំងថ្មី
L32679–32683 · `registry-release-test` · `connection-state-fuzz-test` · `connection-recovery-test` · `exit-code-integrity` · `license-secure-issuance.test.ts`

### 2026-11-18 · ភាពស្រស់នៃជូនដំណឹងក្រោយ listener ដាច់
L32684–32690 · `wiring` · `notifications.test.tsx`

### 2026-11-18 — ព្រំដែនអានចម្លើយ Backup
L32691–32695 · `supabase-audit-archive-test` · `firebase-backup-test`

### 2026-11-18 · កំណែ parser ក្នុង CI
L32696–32699 · `dependency-security-test`

### 2026-11-15 — ផ្ទៀងការចេញផ្សាយ និង Restore ក្នុងបរិស្ថានដាច់ដោយឡែក
L32700–32707

### 2026-11-15 — បន្ត Legacy, TypeScript និងការបំបែក client release ពី SQL cutover
L32708–32718 · `pickup-reset-test`

### 2026-11-15 — បន្តការងារកូដ Recovery, Reset, browser និង signing
L32719–32737 · `money-core`

### 2026-11-15 — ផ្ទៀងការងារដែលបញ្ចប់ និងសម្អាតបញ្ជីនៅសល់
L32738–32749

### 2026-11-14 — បន្ត ZTO attestation និងអាន live Palm/Cookie
L32750–32800 · `hang-guard`

### 2026-11-14 — Deep audit engineering និង QA លើ workspace
L32801–32883

### 2026-11-13 — ទំហំប៊ូតុង Activation
L32884–32890 · `license-invitation-default-ui-test`

### 2026-11-13 — ប្រមូលមូលហេតុ CI ក្នុង PR #413
L32891–32900

### 2026-11-13 — ស្តារ browser audit bridge និងផ្លូវ fixture
L32901–32910 · `hang-guard` · `audit-glob-coverage.test.ts` · `relocated-checker-paths.test.ts`

### 2026-11-13 — បន្តកែផ្លូវ CI ចាស់ · ការផ្ទៀងនៅរង់ចាំ
L32911–32920

### 2026-11-13 — ប្រមូលឧបករណ៍ក្នុង `tools/` និងកែផ្លូវតេស្តក្រោយ CI
L32921–32932 · `repository-file-coverage`

### 2026-11-13 — ផ្ដុំតេស្ត និងឯកសារតាមផលិតផល
L32933–32944 · `repository-file-coverage` · `test-placement-test`

### 2026-11-13 — fixture និង checker សម្អាតផ្ទាំង Key
L32945–32952 · `keygen-pin-flow-test` · `keygen-notice-test` · `keygen-supabase-admin-test` · `doc-scope-test` · `dom-hygiene` · `keygen-sb-lock-ownership-fixes.test.ts` · `audit-dom-cleanup-reachability.test.ts`

### 2026-11-13 — ការចេញ Key សុវត្ថិភាពថ្មី
L32953–32958 · `emu/license-seat-rules-test` · `license-secure-issuance.test.ts`

### 2026-11-13 — cache SDK របស់ seller marker
L32959–32964 · `strip-comments` · `license-seat-seller.test.ts`

### 2026-11-13 — Netlify runtime context
L32965–32969 · `license-seat-runtime-context.test.ts`

### 2026-11-12 — Audit fixes និង License enrollment stage
L32970–32989

### 2026-11-12 — CI៖ GitHub public ប្រើ ៥ shard ដោយមិនបន្ធូរ checker
L32990–32997 · `runall-runner-test` · `repository-contract-test`

### 2026-11-11 — CI៖ public repo ត្រូវ `github` mode និង shard ស្រាលជាងមុនលើ runner ឯកជន
L32998–33006 · `checker-coverage` · `security-guard-test` · `reconnect-ladder-test` · `repository-contract-test` · `exit-code-integrity`

### 2026-11-11 — CI៖ សាកថវិកា money guardian លើ CPU ពីរ
L33007–33015 · `runall-runner-test` · `money-guardian-test` · `audit-exit-state.test.ts`

### 2026-11-10 — CI៖ ភស្តុតាង CAS និង audit bridge ដោយមិនប្ដូរលទ្ធផល
L33016–33022 · `money-operation-trace` · `modal-keyboard-device-test` · `modal-keyboard-device-checker.test.ts`

### 2026-11-10 — F03៖ ភស្តុតាង probe និងដំណាក់កាល cleanup
L33023–33032 · `owned-rtdb-command` · `f03-heap-diagnostic.test.ts`

### 2026-11-10 — CI៖ ផ្ទៀងការចាប់ផ្ដើម និង ownership របស់ JVM
L33033–33048 · `scan-month-fixture-date-test` · `exit-code-integrity`

### 2026-11-10 — Audit 1243៖ រក្សាពិដាន CI និងសម្អាតកូនរបស់ checker
L33049–33102 · `hang-guard` · `runall-runner-test` · `checker-coverage` · `exit-code-integrity`

### 2026-11-10 — Audit 1242៖ បើកផ្លូវផ្ទៀងម៉ោងសម្រាប់ deploy preview
L33103–33125 · `version-check` · `version-bump-scope` · `meta-checker-modules.test.ts`

### 2026-11-09 — Audit 1241៖ Launch audit, ម្ចាស់ប្រតិបត្តិការ និងការវាស់បន្ទុក
L33126–33202 · `money-cookie-blob` · `supabase-data-tools-test` · `strip-comments` · `backup-config-private-files.test.ts` · `supabase-pickup-reset-paired-sdk.pg.test.ts` · `money-cookie-readiness.test.ts` · `zto-palm-server.test.ts` · `exchange-rate-listener-race.test.ts` · `toast-backend.test.tsx`

### 2026-11-09 — Audit 1240៖ បំពេញចន្លោះ prompt តាម flow ពិត និងភស្តុតាងឯករាជ្យ
L33203–33255 · `migration-registry-union.test.ts` · `keygen-auth-recovery-owner.test.ts` · `lookup-modes-money.test.ts`

### 2026-11-09 — Audit 1239៖ បន្ត deep audit ទៅ deduction proof, file ownership និង import recovery
L33256–33284 · `returned-trash-retention-test` · `sw-backend-chunk-test` · `restore-marker-hygiene-test` · `write-stall-guard-test` · `supabase-functions-test` · `purge-deduction-pending.test.ts` · `supabase-probe-session-cleanup.test.ts`

### 2026-11-09 — Audit 1238៖ ការប្ដូរម្ចាស់ការងារ និង baseline ដែលមិនត្រឹមត្រូវ
L33285–33333 · `hang-guard` · `repository-file-coverage` · `strip-comments` · `keygen-login-ownership.test.ts` · `camera-acquisition-owner.test.ts` · `remove-stale-session.test.ts` · `ledger-late-session-notice.test.ts`

### 2026-11-09 — Audit 1237៖ បែងចែកភស្តុតាងចលនា និងកំហុស fixture
L33334–33343

### 2026-11-09 — Audit 1236៖ ផ្ទៀងសោ ZTO និង session wrapper
L33344–33357

### 2026-11-09 — Audit 1235៖ ព្រំសំណាកនាឡិកា និងការបំបែក service worker ក្នុង fixture
L33358–33368

### 2026-11-09 — Audit 1234៖ កែការវាស់ clock/session និង callback ដោយមិនប្ដូរ App
L33369–33385 · `function-surface-test`

### 2026-11-09 — Audit 1233៖ ផ្ទៀង fixture និងការវាស់ដោយមិនបន្ថយ guard
L33386–33399 · `repository-file-coverage` · `browser-clock-fixture-contract.test.ts` · `sdk-audit-clock-fixture.test.ts` · `history-observer-session-recovery.test.tsx` · `static-checker-contracts.test.ts` · `payload-local-cache.test.ts`

### 2026-11-08 — Audit 1232៖ បញ្ចូលការកែដែលមានភស្តុតាងក្នុង candidate ដាច់ដោយឡែក
L33400–33411 · `version-bump-scope` · `repository-file-coverage` · `comments`

### 2026-11-08 — នាឡិកា Server និងព្រំដែនប្រតិបត្តិការដែលកំពុងរង់ចាំ
L33412–33454 · `lookup-list-lifecycle.test.ts` · `keygen-calendar.test.ts` · `palm-calendar-boundaries.test.tsx` · `zto-calendar-validation.test.ts`

### 2026-11-08 — ផ្ទៀង Animation ពិតដោយមិនជំនួសស៊ុម live
L33455–33460 · `modal-keyboard-device-test` · `modal-keyboard-device-checker.test.ts`

### 2026-11-08 — រក្សាភស្តុតាងពេល ZoeW suite ធ្លាក់
L33461–33466 · `zoew-suite-test` · `supabase-pickup-reset-paired-sdk.pg.test.ts` · `zoew-suite-diagnostics.test.ts`

### 2026-11-07 — ពេលរំលឹកត្រឡប់ឆ្លងព្រំដែន ២៤ ម៉ោង
L33467–33476 · `push-schedule-session.test.ts`

### 2026-11-07 — ដានសង្កេតលុយ Firebase ដែលមានកំណត់
L33477–33482 · `money-operation-trace` · `checker-coverage` · `meta-checker-modules.test.ts`

### 2026-11-07 — កញ្ចក់ចំណូលប្រចាំថ្ងៃក្នុងអ្នកវាស់លុយពហុឧបករណ៍
L33483–33504 · `money-multidevice-core` · `comments`

### 2026-11-07 — អ្នកវាស់ callback ចាស់របស់ ios-panel-glide
L33505–33512 · `ios-panel-glide-checker.test.ts`

### 2026-11-07 · លំហូរបើក registration លើ Supabase Project ថ្មី
L33513–33521 · `checker-coverage` · `supabase-functions-test`

### 2026-11-07 · កែការរង់ចាំក្នុង tests និងរក្សាកំហុស F03 ដើម
L33522–33532

### 2026-11-07 · Registration atomic និងភស្តុតាងនៃការបញ្ចូលក្នុង PR393
L33533–33538

### 2026-11-07 · កែ CI registration និងផ្ទៀងភស្តុតាងពី GitHub
L33539–33549

### 2026-11-06 · Repository contract តាម job ដែលវាស់
L33550–33553 · `repository-contract-test`

### 2026-11-06 · F03 រង់ចាំ ordinary admission ស្ងប់
L33554–33557 · `f03-admission-quiescence.test.ts`

### 2026-11-06 · F03 ប្រៀបធៀប heap ក្នុង diagnostic ប៉ុណ្ណោះ
L33558–33562 · `f03-heap-diagnostic.test.ts`

### 2026-11-06 · របាយការណ៍ reachability ពី source ដើម
L33563–33568 · `function-surface-test`

### 2026-11-06 · កែ harness ក្រោយ CI audit PR393
L33569–33575 · `retry-shared-contract.test.ts` · `audit-module-runtime-scope.test.ts`

### 2026-11-06 · PR393 — ឯកសារប្រតិបត្តិការ និងរបាយការណ៍ audit
L33576–33583 · `doc-scope-test` · `audit-daily-report.test.ts`

### 2026-11-06 · ភ្ជាប់ helper ភស្តុតាងត្រឡប់ក្នុង checker
L33584–33589 · `trash-modal-test`

### 2026-11-06 · Meta-checker គ្របម៉ូឌុល .mjs
L33590–33595

### 2026-11-06 · ភស្តុតាង RUNALL_RESUME តាមករណីវាស់
L33596–33601

### 2026-11-06 · Server time JSON និង CORS
L33602–33606 · `license-time-json-test` · `license-time-cors-browser-test`

### 2026-11-05 — ផ្ទៀង Deep audit ចុងក្រោយ មុន commit/push
L33607–33623 · `import-paired-ci-runner-test` · `repository-contract-test` · `exit-code-integrity`

### 2026-11-05 — Apply patch ជុំទី២៖ cleanup មិនជាប់នៅក្បាលបញ្ជី
L33624–33633

### 2026-11-05 — Deep audit លើ main e7115d80 និង apply patch ជុំទី១តាមការអនុម័ត
L33634–33644

### 2026-11-05 — កែ CI ក្រោយ merge PR388 តាម patch ដែលម្ចាស់អនុម័ត
L33645–33653

### 2026-11-05 — ការងារបន្តពី PR385 តាមសំណើម្ចាស់គម្រោង
L33654–33671 · `discard-pending-writes.test.tsx` · `edit-pin-gates.test.tsx`
- **A546 · C04 រក្សា HOLD និងកែច្បាប់តាមកូដ** · L33656
- **A547 · A539 សារបណ្ដាញបិទ WebSocket** · L33658
- **A548 · X6 ដកសមាជិក Supabase** · L33659
- **A549 · S5 បដិសេធ replace** · L33660
- **A550 · A352 ①②⑦ ZTO ទំហំហាង** · L33661
- **A551 · A352 ③⑤⑥ Push និង receipts** · L33662
- **A552 · A352 ④ daily delta** · L33663
- **A553 · Sentry តាមសំណើម្ចាស់** · L33664
- **A554 · PIN សម្រាប់កែតម្លៃ/លេខទូរស័ព្ទ/អត្រាប្រាក់** · L33666
- **A555 · CI លើ draft PR388 និងការផ្ទៀងឥទ្ធិពល** · L33668

### 2026-11-05 — PR385 ជុំបញ្ចប់ ៖ កែការរកឃើញដែលនៅសល់ទាំងអស់ (A532–A541)
L33672–33689 · `zto-list-sync-test` · `checker-coverage` · `connection-recovery-test` · `repository-file-coverage` · `supabase-datastore-test` · `security-guard-test` · `supabase-rls-test` · `import-paired-ci-runner-test` · `exit-code-integrity` · `emu/import-paired-sdk-test` · `emu/supabase-rules-parity-test` · `emu/crud-rules-flow` · `emu/pickup-reset-applied-sdk-test` · `emu/scan-operation-rules-test` · `evidence-retention.test.ts` · `price-operation-resume.test.ts` · `purge-deduction-pending.test.ts` · `cleanup-applied-ownership.test.ts` · `palm-sign-outbox-store-unit.test.ts` · `native-recovery-plain-cas.test.ts` · `rtdb-websocket-only.test.ts` · `session-switch-fuzz.test.ts` · `native/scan-beep.test.ts`
- **A545 · CI main `148e45a5` ៖ F03 ប្រជែង CPU ជាមួយ browser** · L33674
- **A532 · សំឡេងស្កេនលើទូរស័ព្ទដែលទប់ media volume (ផ្ទាល់)** · L33676
- **A533 · «—» ចំណូលកំណត់ត្រឹមថ្ងៃ/ខែ (ផ្ទាល់)** · L33677
- **A534 · journal សម្អាតដែល copy របស់វាត្រូវ purge (ផ្ទាល់)** · L33678
- **A535 · ខែដែល root ខែលែងរក្សា (ផ្ទាល់)** · L33679
- **A536 · Supabase ៖ ការលុបក្នុង Table Editor មុន migration tombstone (ផ្ទាល់)** · L33680
- **A537 · Sign ៖ ការងារបញ្ជាក់រួចស៊ីកន្លែង ៤០ (ផ្ទាល់)** · L33681
- **A538 · OpenCode ទទួលអត្ថបទអ្នកក្រៅពេលមាន API key (ផ្ទាល់)** · L33682
- **A539 · CSP `script-src` ទទួល host database (ផ្ទាល់)** · L33683
- **A540 · root ភស្តុតាងកើនរហូត (ផ្ទាល់)** · L33684
- **A541 · meta-checker មើលមិនឃើញអ្នកយាមថ្មីខ្លះ (📌 meta-checker · ផ្ទាល់)** · L33685
- **A542 · CI1168 ៖ recovery ដែល deferred មិនព្យាយាមម្តងទៀតដោយខ្លួនឯង (ផ្ទាល់ · រកឃើញតាម `emu/app-network-e2e`)** · L33686
- **A543 · CI1169 ៖ shard ៣ · ៤ និង workflow «F03 native fresh JVM» (ផ្ទាល់)** · L33687
- **A544 · CI1171 លើ main (merge PR385) ៖ shard ២ · ៤ (ផ្ទាល់)** · L33688

### 2026-11-04 — PR384 ជុំ ២–៦ ៖ ការកែតាម audit ទូទាំងគម្រោង (A496–A525)
L33690–33772 · `pickup-reset-test` · `owned-rtdb-command` · `zto-list-sync-test` · `ts-comments` · `hang-guard` · `runall-runner-test` · `firebase-provision-test` · `version-check` · `app-lock-test` · `netlify-config-scope-test` · `state-hygiene` · `secret-hygiene` · `checker-coverage` · `connection-recovery-test` · `version-bump-scope` · `keygen-session-security-test` · `returned-trash-retention-test` · `toast-action-truth-test` · `repository-file-coverage` · `supabase-data-tools-test` · `keygen-notice-test` · `firebase-backup-test` · `restore-marker-hygiene-test` · `comments` · `supabase-datastore-test` · `keygen-supabase-admin-test` · `concurrent-scan-test` · `doc-scope-test` · `strip-comments` · `write-stall-guard-test` · `dom-hygiene` · `cleanup-clock-guard-test` · `supabase-fake-server` · `reconnect-ladder-test` · `keylist-consistency-test` · `repository-contract-test` · `exit-code-integrity` · `react-view` · `clock-hygiene` · `emu/import-paired-ci-runner` · `emu/registry-purge-atomic-sdk-test` · `emu/license-seat-rules-test` · `supabase-original-tenant.pg.test.ts` · `zto-function-artifact.test.ts` · `setup-lookup.test.tsx` · `native/scan-beep.test.ts`
- **A531 · owned RTDB wrapper មិនស្គាល់ `SKIPPED` (📌 អ្នកយាម meta · ផ្ទាល់)** · L33692
- **A528 · ស្កេន ៖ ម្ចាស់ជ្រើស (ក) (ផ្ទាល់)** · L33693
- **A529 · Reset journal settled មិនដែលលុប (📌 «Reset នៅបើក» · ផ្ទាល់)** · L33694
- **A530 · Sign ៖ ជួរអានមិនបានក្រោយ PIN ថ្មី (task #20 · 📌 «Palm outbox» · ផ្ទាល់)** · L33695
- **A527 · perf audit backend ទាំងពីរ (ផ្ទាល់ · វាស់ មិនទាន់កែ)** · L33696
- **A516 · receipt purge ទាញ root ទាំងមូលរាល់ session** · L33739
- **A519 · born-closed import · ភស្តុតាងស្កេន (2026-11-04)** · L33740
- **A506 · A508 · A509 (ជុំទី ១ មិនប្តូរ)** · L33748
- **A505 · ការកែឡើងវិញ (ផ្ទាល់)** · L33762
- **A520 · ផ្លូវចេញម្ចាស់ (ផ្ទាល់)** · L33763
- **A521 · replay proof (ផ្ទាល់)** · L33764
- **A522 · ផ្លូវចេញ purge (ផ្ទាល់)** · L33765
- **A526 · pricepending (ផ្ទាល់)** · L33767
- **A526 · ការផ្ទៀងលើ tree រួម (ផ្ទាល់)** · L33770

### 2026-11-03 — PR384 ៖ ការផ្ទៀងឯករាជ្យ · ដក WIP ប្រភពកញ្ចប់ · import Sign · journal Supabase · Reset (A482–A486)
L33773–33797 · `owned-rtdb-command` · `state-hygiene` · `returned-trash-retention-test` · `toast-action-truth-test` · `money-core` · `revenue-fuzz-test` · `exit-code-integrity` · `emu/crud-rules-flow`
- **A492 · A493 audit** · L33790
- **A494 · A495 audit** · L33791
- **A487 · A488** · L33792

### 2026-11-02 — Audit1144 native stabilization និង paired SQL counterpart binding
L33798–33805

### 2026-11-02 — F09 native failures និង legacy checker closure stabilization
L33806–33819

### 2026-11-02 — V10 full source ឆ្លង និង document-only date-order correction
L33820–33825

### 2026-11-02 — V10 រង់ចាំ committed replay និងទទួល concurrent observation order · final validation pending
L33826–33833

### 2026-11-02 — V9 shared Reset fixtures និង actual SQL profiles · native នៅ UNRUN
L33834–33842

### 2026-11-02 — V8 បញ្ចូល F09 លើ verified canonical correction · fresh validation នៅ pending
L33843–33849

### 2026-11-02 — V7 លទ្ធផល local ចុងក្រោយលើ frozen tree6536
L33850–33854

### 2026-11-02 — V7 បញ្ចូល F09 លើ published routine និងរក្សាព្រំដែនភស្តុតាង
L33855–33862

### 2026-11-02 — ordinary-auth source admission និង early guard matrix diagnostic
L33863–33872

### 2026-11-02 — CI1140 ៖ regex Unicode semantics និង canonical key correction
L33873–33880

### 2026-11-02 — CI1139 ៖ native key predicate component diagnostics និង checker self-scan
L33881–33890

### 2026-11-01 — CI1138 ៖ native regex compatibility និង owned-runtime meta contracts
L33891–33900

### 2026-11-01 — V6 បញ្ចូល F09 លើ routine owned runtime និង F03 canonical guard
L33901–33906

### 2026-11-01 — F09 ភស្តុតាង Reset តាមថ្ងៃ និងការផ្ទៀងក្រោយបើក App វិញ · local preparation
L33907–33928

### 2026-11-01 — F03 canonical-key binding និង ordinary runtime ownership
L33929–33936

### 2026-11-01 — CI1133 ៖ original-tenant startup recovery និង native proof diagnostics
L33937–33945

### 2026-11-01 — CI1132 ៖ native250 pending SDK write និង bounded transport trace
L33946–33956

### 2026-11-01 — CI1131 ៖ native fixture ownership, Windows expectation និង C04 diagnostic
L33957–33965

### 2026-11-01 — CI1128 ៖ F02 E6 រក្សា historical closed copy និង current open lifecycle
L33966–33974

### 2026-11-01 — CI1127 និង follow-up local ដែលមិនទាន់បង្ហោះ
L33975–33986

### 2026-11-01 — ការកែ deep audit ក្នុង local branch និងព្រំដែនដែលនៅបើក
L33987–34002

### 2026-10-31 — CI1124៖ ACK false HOLD និង Palm fixture ឆ្លងអធ្រាត្រ (A481)
L34003–34014 · `supabase-money-multishop-test` · `money-cookie-blob` · `pickup-cleanup-collected-race.test.ts` · `born-closed-public-baseline.test.ts`
| A481 | ACK proof ប្រៀប whole holder ធ្វើឱ្យ unrelated sibling change ឬ real Sign metadata … | L34009 |

### 2026-10-31 — CI1123៖ ផ្ទៀងអ្នកយាមមុនចាក់សោ list-sync ឡើងវិញ (A480)
L34015–34022 · `zto-list-sync-test` · `zto-sync-banner-test` · `zto-signed-sync.test.tsx` · `zto-import-lanes.test.ts`

### 2026-10-31 — CI1122៖ real closure exports និងលិបិក្រមប្រវត្តិ (A479)
L34023–34032 · `zto-list-sync-test` · `zoew-suite-test` · `doc-scope-test` · `zto-sync-banner-test` · `exit-code-integrity` · `react-view` · `audit-checker-outcomes.test.ts`
| A479 | VM helper `react-view.js` ដាក់ real scan-pending module ក្នុង closure តែមិន expose `pendingScanIsLive`; … | L34029 |

### 2026-10-31 — Deep audit main ថ្មី៖ born-closed handoff, signed-import counter និង checker evidence (A475–A478)
L34033–34048 · `zto-list-sync-test` · `strip-comments` · `zto-sync-banner-test` · `exit-code-integrity` · `born-closed-public-baseline.test.ts` · `scan-reboot-closure.test.ts` · `zto-lock.test.ts` · `audit-poison-reachability.test.ts`
| A475 | Born-closed scan អាច commit history/ledger រួចលុប scan evidence មុន importer បង្កើត collected/pickup proof។ … | L34039 |
| A476 | `scan-reboot-closure.test.ts` fixture ខ្វះ DailyCollected/Pickup refs; normal និង replay ប្រៀប `null == null` … | L34040 |
| A477 | `takenOver += await …` អាន accumulator មុន await; signed-import 4 lanes commit 4 ប៉ុន្តែសារសរុបបង្ហាញ 1។ … | L34041 |
| A478 | Poison classifier ធ្លាប់រាប់ nonzero exit របស់ startup/syntax/runtime crash ជាភស្តុតាង failure; fallback … | L34042 |

### 2026-10-31 — Palm cleanup ៖ read-only collected proof មុនផ្លាស់ live row (A474)
L34049–34059 · `emu/scan-month-coordination-sdk-test` · `pickup-cleanup-collected-race.test.ts`

### 2026-10-31 — PR #381 · Firebase coordination ៖ Audit 1117 និង parent runner exit integrity (A473)
L34060–34067 · `exit-code-integrity` · `emu/scan-month-coordination-sdk-test`

### 2026-10-31 — Firebase ៖ monthly transaction coordination ក្រោម import 4 lanes (A472)
L34068–34080 · `emu/scan-month-coordination-sdk-test` · `scan-month-coordination.test.ts`

### 2026-10-31 — PR #380 ៖ Audit 1112 និងការផ្ទៀង timing/pin ដោយមិនកែ production (A471)
L34081–34088 · `zto-lock.test.ts` · `zto-import-lanes.test.ts`

### 2026-10-31 — PR #380 ៖ deep review ថ្មីលើ recovery, Config និង ZTO lifecycle (A470)
L34089–34101 · `react-view` · `zto-status-lifecycle-answer.test.ts` · `backend-modal-ownership.test.ts` · `scan-recovery-fairness.test.ts`

### 2026-10-31 — scan v2 ៖ CI ជុំទី៥ ឆ្លង business/backend guards ហើយនៅសល់ SQL comment contract (A469)
L34102–34109 · `supabase-functions-test`

### 2026-10-31 — scan v2 ៖ CI ជុំទី៤, PostgreSQL addition parity និងការបិទ pins តាមភស្តុតាង (A468)
L34110–34122 · `listener-leak-test` · `money-checker-truthfulness-test`

### 2026-10-31 — scan v2 ៖ CI ជុំទី៣ និងការផ្ទៀង checker/fixture ដោយមិនបន្ធូរ business guards (A467)
L34123–34138 · `zto-list-sync-test` · `locker-claim-guard-test` · `module-runtime-scope-test` · `doc-scope-test` · `money-checker-truthfulness-test` · `listener-leak-coverage.test.ts`

### 2026-10-31 — scan v2 ៖ ការផ្ទៀង failures ដែលនៅសល់ក្រោយ CI ជុំទី២ (A466)
L34139–34167 · `zto-list-sync-test` · `runall-runner-test` · `locker-claim-guard-test` · `checker-coverage` · `module-runtime-scope-test` · `audit-module-ast` · `stall-lock-release-test`

### 2026-10-30 — scan v2 ៖ បំបែកកំហុស runtime, CLI និងការវាស់ក្រោយ CI ដំបូង (A465)
L34168–34206 · `money-reality-check` · `audit-module-ast` · `registry-orphan-list` · `money-core` · `collected-measurable-shape.test.ts` · `purge-restore-registry-race.test.ts`

### 2026-10-30 — Close ដើមដែល Server បញ្ជាក់មិនបាន commit · panel fixture ឆ្លងអធ្រាត្រ (A464)
L34207–34221 · `list-render-scope.test.tsx` · `pickup-close-plan.test.ts`
| A464 | Close បានបង្កើត speculative proposal មុនឧបករណ៍ផ្សេង Delete; SDK ដើមឆ្លើយ `committed:false` ប៉ុន្តែ guard … | L34213 |

### 2026-10-30 — Foreign completion proof · admission ថ្មី · ពេល server ច្បាស់លាស់ (A463)
L34222–34231 · `toast-action-truth-test` · `pickup-close-plan.test.ts`
| A463 | `serverTransitionAt` បំបែក clock basis ច្បាស់; អាន `at` ចាស់តែទម្រង់ v1 ត្រឹមត្រូវ មិន fallback … | L34228 |

### 2026-10-30 — Desired-close plan រក្សាមុន effects; Reset លុបតែស្ថិតិ (A462)
L34232–34243 · `pickup-close-plan.test.ts`
| A462 | Close/reopen offline មិនទាន់ commit ទុក journal តែគ្មាន desired action ដែលអាច replay បាន។ Local `closePlan` … | L34238 |

### 2026-10-30 — Checkpoint កែ CI បីក្រុម; matrix HOLD ពីរក្រុមនៅបើក (A461)
L34244–34255 · `supabase-money-multishop-test` · `ui-flow-test` · `toast-action-truth-test` · `money-checker-truthfulness-test` · `emu/money-multidevice-emu-test` · `phone-pickup-stale-view.test.ts`
| A461 | `money-checker-truthfulness-test` នៅអាន inline quiescence ចាស់ ➜ ផ្ទៀង AST និង actual shared gate; … | L34250 |

### 2026-10-30 — បន្ត audit ៖ checker មានភស្តុតាងពិត · pending scan · pickup proof · rollout (A457–A460)
L34256–34272 · `pickup-reset-test` · `money-guardian-test` · `code-duplication-test` · `state-hygiene` · `payload-schema` · `storage-guard` · `pickup-ledger-test` · `function-surface-test` · `history-patch-retry-test` · `pickup-barcode-identity-test` · `raw-read-shape-test` · `supabase-functions-test` · `revenue-rules-clamp-test` · `clock-hygiene` · `pickup-transition-rules.test.ts` · `collected-mirror-durable.test.ts` · `pickup-resume-owner.test.ts` · `scan-late-claim-evidence.test.ts` · `pickup-transition-proof.test.ts` · `pickup-protocol.test.ts` · `audit-checker-outcomes.test.ts` · `money-multidevice-oracle.test.ts`
| A457 | Guardian ធ្លាប់រាប់ startup/dependency error ជា mutation detection; mutant `app.js` និង module views … | L34264 |
| A458 | Journal API `append` ➜ `appendPhase` ដើម្បីមិនច្រឡំនឹង DOM; purity guard មិនបន្ធូរ។ Pending warning ចង … | L34265 |
| A459 | Crash ក្រោយ history commit មុន local permission បង្ហាញ pickup HOLD ទោះ closed history និង collected … | L34266 |
| A460 | Actual local RTDB + authenticated REST ផ្ទៀង old-client payloads ក្រោយ pickup day promote៖ pickup write … | L34267 |

### 2026-10-29 — Audit លើ branch ដែលម្ចាស់កំណត់ (A445–A456)
L34273–34300 · `runall-runner-test` · `zoew-suite-test`
| A445 | `trash-claim.ts` អាន localStorage រួម តែ `liveTrashClaims` ជា tab-local ➜ tab B អាចយក/ដោះ claim រស់របស់ A។ … | L34279 |
| A446 | `zoe_docs_restamp` ជឿ `seq=head+1` និងរាប់ INSERT មុន ON CONFLICT ➜ external SQL អាចធ្វើឱ្យ head/bytes ខុស … | L34280 |
| A447 | `hoursUntilAbandon` និង `abandonAtOf` ពិនិត្យតែ local close ➜ signed barcode ក្នុង open row ចូល return … | L34281 |
| A448 | `zoew-suite-test` ជឿ npm exit 0 ដោយគ្មាន assertion discovery។ ទាមទារ JSON report ថ្មី មាន … | L34282 |
| A449 | A440 បន្ថែម auth recovery ពេល tab លាក់ ប៉ុន្តែ listener visibilitychange នៅសល់ក្រោយ ready/unsubscribe។ ចង … | L34283 |
| A450 | `runall-runner-test` ទុក deadline timer 20s ក្រោយ child ចេញ ➜ poisoned checker លើស 60s។ សម្អាត timer ក្នុង … | L34284 |
| A451 | A441/A443 companion direct lookup ផ្ទៀងតែ code/price ទោះ createdAt ខុស ➜ replay ឬ undo លុយលើ barcode … | L34285 |
| A452 | ម្ចាស់ស្នើ deep audit/កែ ZTO flow និងផ្ទៀង residual ក្នុង user commits។ A444 signed sweep កែ completeness តែ … | L34286 |
| A453 | A433/A440 release race៖ key read ថ្មីរួច seller release មុន seat PUT ➜ device ចាស់ claim empty slot ហើយនៅ … | L34287 |
| A454 | Scan unknown outcome ឬ lifecycle mismatch មិនអាចបញ្ជាក់ apply/reverse លុយ។ Durable per-operation phase … | L34290 |
| A455 | Late ZTO import callback ក្រោយ timeout អាច close lifecycle ថ្មី។ Accept តែ confirmed outcome និង captured … | L34291 |
| A456 | Pickup replay អាន truth មុន device ផ្សេង close ➜ stale deletion/ABA; Reset និង unknown close … | L34292 |

### 2026-10-28 — Deep audit ៩ ៖ ម៉ាទ្រីសលុយ Sheet · ហាងច្រើន × ឧបករណ៍ច្រើន · ការស្តារបរាជ័យ · CSS និង type ស្លាប់ · លុយក្រោយចម្លើយបាត់ · listener តាមវគ្គ · Setup Link · License · ZTO · checker ក្លែង · ឯកសារ · ជុំផ្ទៀងឡើងវិញ (A417–A444)
L34301–34335 · `pickup-reset-test` · `setup-link-logout-test` · `late-commit-test` · `supabase-money-multishop-test` · `license-seat-test` · `license-clock-trust-test` · `code-duplication-test` · `css-classes` · `health-check-test` · `money-cookie-blob` · `secret-hygiene` · `lookup-config-secret-test` · `stats-screen-agreement-test` · `empty-state-truth-test` · `lookup-prefetch-test` · `connection-recovery-test` · `version-bump-scope` · `license-grace-test` · `keygen-session-security-test` · `sdk-surface` · `setup-link-browser-test` · `keygen-supabase-admin-test` · `setup-link-roundtrip-test` · `trash-modal-test` · `function-surface-test` · `policy-test` · `lookup-burst-test` · `history-patch-retry-test` · `partial-pickup-cleanup-test` · `supabase-app-network-e2e-test` · `doc-scope-test` · `lookup-failure-identity-test` · `license-clock-rollback-test` · `pickup-barcode-identity-test` · `daily-collected-test` · `strip-comments` · `user-guide-test` · `monotonic-gate-test` · `money-core` · `revenue-rules-clamp-test` · `cleanup-interrupt-atomicity-test` · `keylist-consistency-test` · `ledger-clamp-symmetry-test` · `phone-suggest-test` · `tx-outcome-test` · `zto-sync-banner-test` · `exit-code-integrity` · `license-record-race-test` · `clock-hygiene` · `emu/tx-disconnect-emu-test` · `emu/crud-rules-flow` · `emu/license-seat-rules-test` · `zto-recheck-bar-first.test.tsx` · `tx-outcome-unknown-report.test.ts` · `ledger-replay-companion.test.ts` · `session-listener-scope.test.ts` · `backend-switch-late-sdk.test.ts` · `native-lost-ack-resend.test.ts` · `restore-resync-read-gate.test.ts` · `zto-sweep-page-shapes.test.ts` · `close-pickup-key-race.test.ts`
| A417 | ម៉ាទ្រីសលុយ (`restoreFlows()` ក្នុង `money-cookie-blob.js`) ៖ Sheet រត់តែ ដក ➜ ស្តារ ➜ លុប ➜ ស្តារ … | L34307 |
| A418 | `executeRestoreItem()` ៖ ការស្តារបរាជ័យអានប្រវត្តិ/ធុងសំរាមឡើងវិញ ហើយសាងបញ្ជីដោយខ្លួនឯង … | L34308 |
| A419 | Dead code ៖ ① `css-classes` វាស់តែ «class ប្រើ ➜ មានច្បាប់» ➜ ច្បាប់គ្មានអ្នកប្រើកកកុញ (`react-root.css` … | L34309 |
| A420 | ឯកសារ ៖ ① `CLAUDE.md` «`ACTION_ALLOWLIST` is the boundary» ខុសសម្រាប់ ZoeW (ព្រំដែនពិត ៖ `ACTION_REGISTRY` … | L34310 |
| A421 | Firebase ៖ ការស្កេនដែល ACK បាត់ ➜ SDK ផ្ញើ `update` ម្តងទៀត ➜ rule receipt «បង្កើតតែម្តង» បដិសេធច្បាប់ចម្លង … | L34311 |
| A422 | `settleRejectedSave()` ៖ ការរក្សាទុក «unknown» ដែល barcode មិននៅក្នុងជួរ (ឧបករណ៍ផ្សេងដក ឬលុបរួច) ➜ … | L34312 |
| A423 | `reapplyPickupMarks()` ៖ ការបិទសរសេរ key «យករួច» ឡើងវិញក្រោយ commit ខណៈឧបករណ៍ផ្សេងបានដក barcode (key លុបរួច) … | L34313 |
| A424 | `deductCleanupLedgerKeyed()` ៖ Remove ដែលត្រូវរំខាន ហើយឧបករណ៍ផ្សេងស្តារ ➜ key ខែឆ្លើយ `restored` ➜ … | L34314 |
| A425 | `mergeScannedBarcodeInto()` នៅបម្លែងជួរគ្មាន `barcodes` (រាងសម័យ vanilla · ការសម្រេចម្ចាស់ ៖ គ្មាន compat មុន … | L34315 |
| A426 | Harness លុយ ៖ ① `restoreFlows()` បញ្ចប់ក្រោមត្រា ZTO Palm ដែលមិនដក (លុបតែ Config ក្នុង storage) ➜ fuzz … | L34316 |
| A427 | Sentry ៖ ① `SECRET_PARAM_PATTERN` ≠ ពាក្យ `lookupSetupSecretName()` ➜ URL Lookup មាន `?apitoken=…` … | L34317 |
| A428 | Setup Link (សិទ្ធិម្ចាស់គម្រោង) ៖ កូដ ៦ ខ្ទង់ (10⁶) + PBKDF2 300000 ➜ Link ដែលលេចទាយ offline បាន (~១៣ … | L34318 |
| A429 | ZTO Function (តំបន់ LOCK · សិទ្ធិម្ចាស់គម្រោង) ៖ ① ទំព័រ Sign ពេញដែល `pages` = null/''/false/0 ឬ ZTO … | L34319 |
| A430 | ZTO (LOCK `zto-status.ts`) ៖ «🔄 ពិនិត្យម្តងទៀត» សួរ `ZTO_STATUS_SWEEP_BATCH` ពី cursor លើ null + កញ្ចប់បើក ➜ … | L34320 |
| A431 | `zto-returned.ts` ៖ ការស្កេនត្រឡប់ក្រោយការដកថ្ងៃទី ៨ ➜ ភស្តុតាងកត់តែ barcode បើក ➜ ធាតុធុងសំរាម `returned` … | L34321 |
| A432 | ZoeKeyGen Extend ៖ `expiresAt = now + days` ជាន់ថ្ងៃផុតកំណត់ដែលវែងជាង ➜ Key បាត់ថ្ងៃ។ កែ ៖ transaction … | L34322 |
| A433 | License ៖ ដោះឧបករណ៍ (`releaseKeySeat`) លុប seat តែ App ក្នុងឧបករណ៍នោះ claim seat ទទេវិញ (ផ្លូវ «record ចាស់ + … | L34323 |
| A434 | License ៖ ① `lastOnlineCheck` យកពីនាឡិកាឧបករណ៍ដែលមិនទាន់ sync ➜ grace offline ពន្យារដោយនាឡិកាលឿន ② `denied` … | L34324 |
| A435 | ZoeKeyGen ៖ ① កាត «វគ្គ និងសុវត្ថិភាព» និយាយថា PIN ការពារច្រើនជាងការពិត ② Reconfig មិនសម្អាត `keyListCache` … | L34325 |
| A436 | Listener ទិន្នន័យស្លាប់ស្ងាត់ក្រោយវគ្គប្តូរ (proxy ownership ចង row ទៅ uid · generation · Config) ខណៈ phase … | L34326 |
| A437 | ប្តូរ Supabase ↔ Firebase ពេល SDK ថ្មីយឺត ឬបរាជ័យ ៖ backend ចាស់នៅរស់ · ទ្វារ retry SDK ទាំង ៣ ឈប់ដោយ … | L34327 |
| A438 | Sentry «Transaction outcome unknown» (`zone: 'money'`) ៖ dedup តាម pathname ពេញអាយុទំព័រ (Firebase + … | L34328 |
| A439 | Checker បៃតងក្លែង (វាស់ mutation លើ shadow copy នៃ tree វាស់ · checker ចាស់ ➜ ថ្មី) ៖ ① view-key list សរសេរដៃ … | L34329 |
| A440 | ជុំផ្ទៀងឡើងវិញ (សំណើម្ចាស់គម្រោង «ផ្ទៀងផ្ទាត់ការងារ និង audit ឡើងវិញ») ៖ reviewer ឯករាជ្យ ៥ អាន diff របស់ … | L34330 |
| A441 | ជុំផ្ទៀងឡើងវិញ (បន្ត) ៖ ការរកឃើញ «អាចកើត» របស់ reviewer ➜ វាស់មុនកែ ៖ ① Firebase ៖ ការសរសេរដែលមាន receipt … | L34331 |
| A442 | run-all STRICT ពេញលើ `f6739bc` (CI GitHub មិនរត់លើ branch គ្មាន PR ➜ រត់ក្នុង session · emulator ពិត … | L34332 |
| A443 | ជុំផ្ទៀងឡើងវិញលើកូដថ្មីរបស់ខ្លួនឯង (A441) ៖ ការស្វែងរកច្បាប់ចម្លង barcode របស់ delta ledger ក្នុង recovery … | L34333 |
| A444 | ជុំផ្ទៀងឡើងវិញ (reviewer ឯករាជ្យ ៣ អានតែកូដ ៖ លុយ/recovery · វគ្គ/License/ZoeKeyGen · ZTO លើ diff … | L34334 |

### 2026-10-28 — Phase B ជុំ ១–៥ (PIN · rules · Header Lookup · លុយ · compat ដែលនៅសល់) · ការស្តារដែលជួរ prepare បាត់កូដ · ការផ្ទៀងក្រោយ merge · Supabase ៖ session ដែលដក និងការកែក្នុង Table Editor · ការពិនិត្យ `.md` ទាំងអស់ទល់នឹងកូដ · comment ក្នុង `netlify.toml` · ការបញ្ជាក់លើឧបករណ៍ពិតដោយម្ចាស់គម្រោង
L34336–34354 · `pickup-reset-test` · `late-commit-test` · `keygen-pin-flow-test` · `supabase-money-multishop-test` · `zto-list-sync-test` · `ts-comments` · `db-stall-guard-test` · `hang-guard` · `shared-fns` · `money-reality-test` · `money-guardian-test` · `lookup-freshness-test` · `app-lock-test` · `health-check-test` · `money-cookie-blob` · `secret-hygiene` · `lookup-config-secret-test` · `lookup-prefetch-test` · `checker-coverage` · `connection-recovery-test` · `registry-orphan-list-test` · `version-bump-scope` · `keygen-session-security-test` · `collected-value-fuzz-test` · `toast-action-truth-test` · `pin-prompt-test` · `sw-backend-chunk-test` · `loop-termination-test` · `pickup-ledger-test` · `comments` · `supabase-datastore-test` · `restore-race-test` · `zto-proxy-test` · `trash-modal-test` · `concurrent-scan-test` · `function-surface-test` · `policy-test` · `lookup-burst-test` · `history-patch-retry-test` · `restore-finalization-fence-test` · `partial-pickup-cleanup-test` · `supabase-app-network-e2e-test` · `doc-scope-test` · `biometric-unlock-test` · `lookup-failure-identity-test` · `security-guard-test` · `pickup-barcode-identity-test` · `daily-collected-test` · `strip-comments` · `registry-orphan-list` · `user-guide-test` · `field-shape-test` · `supabase-rls-test` · `revenue-rules-clamp-test` · `cleanup-interrupt-atomicity-test` · `item-money-integrity-test` · `keylist-consistency-test` · `revenue-fuzz-test` · `collected-mirror-fuzz-test` · `ledger-clamp-symmetry-test` · `repository-contract-test` · `tx-outcome-test` · `zto-sync-banner-test` · `exit-code-integrity` · `clock-hygiene` · `emu/tx-disconnect-emu-test` · `emu/restore-deadlock-test` · `emu/app-writes-rules-test` · `emu/supabase-rules-parity-test` · `emu/restore-mutation-emu-test` · `emu/money-multidevice-emu-test` · `emu/crud-rules-flow` · `emu/ledger-revert-emu-test` · `restore-terminal-cancel.test.ts` · `lookup-plain-header-gone.test.tsx` · `supabase-poll-starvation.test.ts` · `compat-paths-gone.test.ts` · `zto-lock.test.ts` · `item-level-rows-gone.test.ts` · `restore-prepared-retry.test.ts` · `supabase-session-revoked.test.ts` · `pin-salted-hash-only.test.ts`
| A405 | Phase B ជុំ ១ (PIN) ៖ `verifyStoredPin()` ទទួល hash SHA-256 គ្មាន salt ចាស់ (`hashPinLegacy()`) ហើយ … | L34342 |
| A406 | ការពិនិត្យ `.md` ទាំងអស់ទល់នឹងកូដ (subagent ៣ · ការរកឃើញនីមួយៗផ្ទៀងលើកូដមុនកែ) ៖ ① `CLAUDE.md` ៖ ជួរ 🩺 ZTO … | L34343 |
| A407 | `ZoeW/netlify.toml` មាន comment ៣ (ច្បាប់ ៣ «build configs») តែ `comments.js` មិនស្កេន TOML ➜ គ្មានអ្នកយាម។ … | L34344 |
| A408 | Phase B ជុំ ១ (ក) — compat ដែលមិនប៉ះ rules (ការសម្រេចម្ចាស់ ៖ គ្មាន compat មុន launch) ៖ ① ការលុប record … | L34345 |
| A409 | Phase B ជុំ ២ — compat ដែលប៉ះ rules (ការសម្រេចម្ចាស់ ៖ rules + SQL Publish ម្តងមុន merge · PR ដាច់ពី … | L34346 |
| A410 | Phase B ជុំ ៣ — Header Lookup ធម្មតា (ការសម្រេចម្ចាស់ ៖ «អនុញ្ញាតដក» ក្នុងតំបន់ ZTO ចាក់សោ) ៖ `headerValue` … | L34347 |
| A411 | Phase B ជុំ ៤ — ផ្នែកលុយ compat (ការសម្រេចម្ចាស់ ៖ ជួរគ្មាន `barcodes` «លាក់នៅច្រកអាន» · PR ឥឡូវឈរលើ #373 … | L34348 |
| A412 | Phase B ជុំ ៥ — compat ដែលនៅសល់ (ម្ចាស់គម្រោង ៖ «ធ្វើអោយចប់ស្អាតទៅ កុំអោយនៅសល់» · តំបន់ ZTO ចាក់សោ ①②③ … | L34349 |
| A413 | សំណើម្ចាស់គម្រោង «ធ្វើអោយស្អាតដំណើរការត្រឹមត្រូវទៅ · កុំអោយមានអ្វីនៅសល់ទៀត» ៖ ការស្តារដែលជួរ prepare បាត់កូដ … | L34350 |
| A414 | ការផ្ទៀងក្រោយ merge #372–#375 (`main` `6751f92c` · ម្ចាស់ ៖ publish rules · «🔒 Migrate» រួច · អនុញ្ញាតអាន … | L34351 |
| A415 | របាយការណ៍ម្ចាស់គម្រោង (ហាង Supabase) ៖ ① ប្តូរពាក្យសម្ងាត់តាម 🔑 ភ្លេចពាក្យសម្ងាត់ ➜ … | L34352 |
| A416 | ការផ្ទៀងដោយម្ចាស់គម្រោង (សំណួរ ៨ ជុំក្នុង session · ចុចបញ្ជាក់តាមធាតុ) ៖ ធាតុ «📌» ២៨ ([2.50.94]–[2.50.173] … | L34353 |

### 2026-10-27 — ការសម្រេចម្ចាស់ ៖ plain CAS ក្នុង session · Barcode មានម្ចាស់ការផ្លាស់ទីតែមួយ · ការរក្សាទុក «unknown» · Tab ច្រើន · ម៉ាស៊ីនស្កេនផ្អាក · License/SW · Sentry · ZTO · Supabase · checker · Sentry Loader និង DSN · «យករួច» តាមប្រាក់ · key Apps Script អ៊ិនគ្រីប (A362–A404)
L34355–34404 · `pickup-reset-test` · `zto-list-sync-test` · `shared-fns` · `firebase-provision-test` · `license-clock-trust-test` · `ui-flow-test` · `lookup-freshness-test` · `code-duplication-test` · `clock-basis-test` · `boot-runtime` · `health-check-test` · `page-nav-test` · `secret-hygiene` · `lookup-config-secret-test` · `stats-screen-agreement-test` · `scan-remove-mode-test` · `empty-state-truth-test` · `lookup-prefetch-test` · `license-grace-test` · `collected-value-fuzz-test` · `layout-check` · `boot-animation-test` · `collected-mirror-lifecycle-test` · `pickup-ledger-test` · `sw-client-wiring-test` · `sentry-load-race-test` · `setup-link-browser-test` · `sw-cache-failure-test` · `keygen-supabase-admin-test` · `setup-link-roundtrip-test` · `lookup-burst-test` · `partial-pickup-cleanup-test` · `lookup-failure-identity-test` · `security-guard-test` · `stats-collected-truth-test` · `pickup-barcode-identity-test` · `stats-measurable-gate-test` · `daily-collected-test` · `clear-history-claim-test` · `dom-hygiene` · `csp-enforced-test` · `field-shape-test` · `revenue-fuzz-test` · `collected-mirror-fuzz-test` · `tx-outcome-test` · `zto-sync-banner-test` · `monthly-report-test` · `clock-hygiene` · `emu/restore-mutation-emu-test` · `emu/crud-rules-flow` · `breadcrumb-redaction-copy.test.ts` · `remove-pickup-key.test.ts` · `zto-signed-mismatch-age.test.ts` · `close-restamp-idempotent.test.ts` · `config-modal.test.tsx` · `zto-list-close-restore-basis.test.ts` · `setup-link-dsn-pin.test.ts` · `supabase-head-regress.test.ts` · `pickup-repair-truth-contract.test.ts` · `supabase-stale-server-time.test.ts` · `sw-miss-deploy-gate.test.ts` · `zto-lock.test.ts` · `zto-trash-mode-devices.test.ts` · `native-live-failure.test.ts` · `zto-palm-server.test.ts` · `supabase-overlay-increment.test.ts` · `apps-script-key-encrypted.test.tsx` · `pickup-stats-measurable.test.ts` · `notify-apk-link.test.tsx` · `trash-retry-session.test.ts` · `tx-updater-throw.test.ts` · `restore-prepared-retry.test.ts` · `supabase-journal-full.test.ts` · `supabase-cross-tab-journal.test.ts` · `scan-save-unknown.test.ts` · `price-edit-unknown.test.ts` · `ledger-writer-contract.test.ts` · `setup-lookup.test.tsx` · `zto-returned.test.tsx` · `uncollected-restore-window.test.ts`
| A362 | A347 ៖ `createNativeWriteRecovery()` ទម្លាក់ row plain CAS (គ្មាន `op` token · គ្មាន receipt) ពេល transaction … | L34361 |
| A363 | ឫសនៃប្រាក់ស្ទួន A345 · A355 ៖ ការយក Barcode ចេញពីប្រវត្តិមិនអាចបញ្ជាក់ថា «ខ្ញុំជាអ្នកធ្វើ» ពេលចម្លើយបាត់ … | L34362 |
| A364 | ការផ្ទៀងការកែ A363 ៖ ① `session-switch-fuzz` ចាប់ការដោះ claim តាម `firebaseState.db` រស់ ➜ … | L34363 |
| A365 | N1 ៖ SDK Firebase រត់ updater ម្តងទៀតពេល server បដិសេធមូលដ្ឋាន · updater ដែលបោះ Error ក្នុងការរត់ម្តងទៀតនោះ … | L34364 |
| A366 | M1 ៖ ការស្កេនរក្សាទុកដែល transaction/update ដល់ server តែឆ្លើយ `txOutcome: 'unknown'` (Firebase … | L34365 |
| A367 | M3 ៖ ការកែតម្លៃ ១០ ➜ ២០ ដែល transaction ដល់ server តែឆ្លើយ `unknown` ➜ `failEditedPrice()` ត្រឡប់ delta ចំណូល … | L34366 |
| A368 | CI លើ commit A363–A364 ក្រហម ៤ ផ្នែក ២ ៖ ① `emu/money-multidevice` (Cookie · delete/close-before-write) … | L34367 |
| A369 | ការសម្រេចម្ចាស់ «មិនទុកផ្លូវថយ» ៖ `normalizeBarcodeCloseStamps()` ទាយត្រា `closedAt` សម្រាប់ Barcode … | L34368 |
| A370 | S4b · S4 ៖ Tab ទាំងអស់នៃគណនី + ហាងដដែលចែក journal Supabase (localStorage) ➜ recovery របស់ Tab … | L34369 |
| A371 | Z1 (តំបន់ ZTO ចាក់សោ · `zto-palm.js`) ៖ ផ្លូវ Palm `status=1` (`trackingVerdict`) និង `tracks=` … | L34370 |
| A372 | U1 ៖ `confirmScannedRemoval()` ដោះសោរបៀបដកតែពេលលទ្ធផល ≠ `pending` · តែ `removeSingleBarcode()` ឆ្លើយ … | L34371 |
| A373 | U2 · U2b · U3 ៖ ម៉ាស៊ីនស្កេន Bluetooth ផ្អាក ~100ms កណ្តាល Barcode ពេលផ្ទាំងបើក ➜ ក្បាល ≥ ៤ តួបោះចោល (សារ … | L34372 |
| A374 | S1 · S1b ៖ Tab កក ឬដាច់ជាង ១ ថ្ងៃ ផ្ញើលើកដំបូងជាមួយ `sentAfter` អាយុ ១ ថ្ងៃ ➜ conflict លើកដំបូង … | L34373 |
| A375 | S2 (ស្មើ A362) ៖ Supabase នៅរារាំង row CAS ធម្មតា (គ្មាន ledger token · គ្មាន companion) … | L34374 |
| A376 | N2 ៖ transaction Firebase ដែលមាន journal បរាជ័យក្នុង session ➜ `blocked++` សម្រាប់កំហុសស្ទើរទាំងអស់ … | L34375 |
| A377 | CI លើ `32811918` នៅក្រហម `emu/money-multidevice` (Cookie · delete/close-before-write) ទោះមាន A368 ៖ វាស់ក្នុង … | L34376 |
| A378 | N3 ៖ `Date` មិនមែន header ដែល CORS អនុញ្ញាតឲ្យ `fetch` ឆ្លងប្រភពអាន ➜ `syncServerTime()` · `checkOnline()` … | L34377 |
| A379 | N4 ៖ `serverClockTrusted` មិនត្រូវកំណត់ឡើងវិញពេលប្តូរ backend ហើយ listener `.info/serverTimeOffset` ដាក់ … | L34378 |
| A380 | N5 ៖ ផ្លូវ cache ខកខាន (ឯកសារ OPTIONAL ដែល install ផុតពេល · manifest · រូប · xlsx) ទាញពីបណ្តាញហើយដាក់ចូល … | L34379 |
| A381 | N6 ៖ `skipWaiting()` + `clients.claim()` + លុប cache ចាស់ភ្លាម ➜ ទំព័រចាស់ដែលបើកនៅ ហើយក្រោយមកត្រូវការ chunk … | L34380 |
| A382 | X5 ៖ `beforeBreadcrumb` (`redactBreadcrumb()`) លាក់ secret លើអាគុយម៉ង់ `console.*` ផ្ទាល់ ដែលជាវត្ថុរស់របស់ … | L34381 |
| A383 | X2 ៖ SDK Sentry (`browser.sentry-cdn.com/10.75.3/bundle.min.js`) ផ្ទុកចូល origin របស់ App ដោយគ្មាន SRI ➜ … | L34382 |
| A384 | X3 ៖ Setup Link (អ្នកណាក៏ផ្ញើបាន) ទទួល DSN ណាដែល host បញ្ចប់ដោយ `sentry.io` ➜ ក្រោយ PIN រាល់ event កំហុស … | L34383 |
| A385 | X7 ៖ `.github/workflows/opencode.yml` ចាប់ផ្តើម agent (មាន `ANTHROPIC_API_KEY`) ពេល comment មាន `/oc` … | L34384 |
| A386 | X8 ៖ ZoeW ផ្ញើ `X-XSS-Protection: 1; mode=block` (XSS Auditor ចាស់ ៖ អាចបិទ script ស្របច្បាប់ ឬលេចព័ត៌មានឆ្លង … | L34385 |
| A387 | M2 ៖ ចន្លោះ prepare និង finalize នៃការស្តារ Barcode ដដែលនៅក្នុងប្រវត្តិ (បើក · `isDeducted` ត្រូវដក) … | L34386 |
| A388 | M6 ៖ `applyBarcodeCloseChange()` (Barcode មួយ) សរសេរ pickup mark សូម្បី Barcode ដែលទិដ្ឋភាពឧបករណ៍ និង server … | L34387 |
| A389 | តេស្ត · CI ៖ ① CI លើ `f1777b18` ក្រហមតែ `zoew-suite 1/3` — `npm run lint` (`prefer-const` លើ `probe` ក្នុង … | L34388 |
| A390 | Z2 (តំបន់ ZTO ចាក់សោ · `zto-list-sync.ts`) ៖ Cookie — បញ្ជី `-710` ធ្លាក់ (5xx · timeout · ទំព័រខ្វះ) … | L34389 |
| A391 | Z3 (តំបន់ ZTO ចាក់សោ · `zto-palm.js`) ៖ ស្វែងរក Palm ធម្មតា (`palmGet`) ពិនិត្យ «សាខាផ្សេង» តែ session … | L34390 |
| A392 | Z5 (តំបន់ ZTO ចាក់សោ · `zto-list-sync.ts`) ៖ sweep មិនបិទ Barcode លើ Sign ចាស់ជាងការស្តារ … | L34391 |
| A393 | Z6 (តំបន់ ZTO ចាក់សោ · `zto-status.ts`) ៖ `ztoSignedMismatchFrom` មិនចាស់ទៅ ➜ mismatch ដែលនៅ ~២៤ ថ្ងៃក្នុង … | L34392 |
| A394 | M4 ៖ «កញ្ចប់យករួច» · «អតិថិជនយក» · អត្រាយក មកពី listener pickup ប្រចាំថ្ងៃ ខណៈ listener នោះ pending/failed … | L34393 |
| A395 | M7 ៖ ធុងសំរាម «ត្រឡប់»/«ដក» ទំនើបដែលការដកប្រាក់ (keyed) នៅរង់ចាំក្នុង journal របស់ឧបករណ៍ដែលដក/សម្អាត … | L34394 |
| A396 | U4 ៖ APK ៖ ការការពារ «ឈប់រីក» ហៅ `AU.cancel()` ហើយបង្ហាញកំហុសភ្លាម ខណៈ thread ទាញយក Java នៅជាប់ `in.read` … | L34395 |
| A397 | S3 ៖ Supabase — ស្តារគម្រោង (PITR · backup) ➜ head ថយក្រោយ ➜ cursor លើស head ➜ server ឆ្លើយ `reset` … | L34396 |
| A398 | S6 ៖ Supabase — journal ការសរសេរ (localStorage) ទទួល row មិនបាន (ឃ្លាំងពេញលើហាងធំ) ➜ transaction បដិសេធជា … | L34397 |
| A399 | Audit ភាពពិតរបស់ checker (mutation ៦៩ លើបន្ទាត់ប្រាក់/ទិន្នន័យ · ១១ រស់ពីគ្រប់អ្នកយាម) ៖ C1 … | L34398 |
| A400 | X2 (ការសម្រេចម្ចាស់គម្រោងក្នុង session ៖ «ដក Loader ចេញ») ៖ Sentry Loader (`js.sentry-cdn.com/<key>.min.js` … | L34399 |
| A401 | ការសម្រេចម្ចាស់គម្រោងក្នុង session (សំណួរ ២ ជុំ) ៖ subagent ប្រើ Sonnet (ការកំណត់ Claude Code របស់អ្នកប្រើ … | L34400 |
| A402 | M5 (ការសម្រេចម្ចាស់ A401 ៖ «ដក» ដក key យករួចផង) ៖ «ដក» Barcode ដែលបិទរួចកាត់ COD · DOD · ចំនួនកញ្ចប់ តែ key … | L34401 |
| A403 | X9 (ការសម្រេចម្ចាស់ក្នុង session ៖ «ដកប្រអប់ DSN ចេញទាំងអស់») ៖ ក្រោយ A400 ប្រអប់ Sentry DSN ក្នុង Config … | L34402 |
| A404 | X4 (ការសម្រេចម្ចាស់ A401 ៖ «អនុញ្ញាតកែ» ឯកសារ ZTO ចាក់សោ `auto-lookup.ts` · `lookup-api.ts`) ៖ key របស់ … | L34403 |

### 2026-10-27 — Deep audit ៧ ៖ ប្រាក់ពហុឧបករណ៍ · ZTO · tab · checker ក្លែង · ទំហំច្រើនសាខា (A341–A361)
L34405–34434 · `csp-lazy-resource-test` · `checker-coverage` · `policy-test` · `partial-pickup-cleanup-test` · `doc-scope-test` · `toast-truth-test` · `cleanup-interrupt-atomicity-test` · `tx-outcome-test` · `emu/supabase-rules-parity-test` · `emu/crud-rules-flow` · `notify-removed-seen-live.test.ts` · `zto-signed-open-abandon.test.tsx` · `zto-empty-view-refresh.test.ts` · `cleanup-applied-foreign-op.test.ts` · `tx-outcome-session-read.test.ts` · `cross-tab-shop-scope.test.ts` · `zto-returned-evidence-age.test.ts` · `cleanup-remove-flip-sweep.test.ts`
| A341 | CLAUDE.md «Hang ≠ fail» យោងអ្នកយាម `money-multidevice-harness` ដែលគ្មានពិត · `doc-scope-test` វាស់តែឈ្មោះ … | L34411 |
| A342 | Tab ពីរប្រើ localStorage រួម ៖ `shopScope()` អាន Config ក្នុង storage មិនមែន database ដែល tab ភ្ជាប់ ➜ … | L34412 |
| A343 | កញ្ចប់ Sign ក្នុង ZTO តែនៅបើក ៖ verdict `true` ថ្មី (បិទ `/detail` បរាជ័យ ឬមនុស្សបើកវិញ) hold ការបិទ ១ ម៉ោង … | L34413 |
| A344 | ភស្តុតាងត្រឡប់ ZTO ត្រូវ prune តាមពេលស្កេន ➜ ការត្រឡប់ដែលឃើញក្រោយ > ៣ ថ្ងៃ (ចន្លោះយប់/ចុងសប្តាហ៍) នៅដកលុយ … | L34414 |
| A345 | ចម្លើយបាត់ ➜ resolver Firebase ឆ្លើយ `applied` ដោយសមភាពតម្លៃ … | L34415 |
| A346 | ដក/សម្អាតដែលបានឆ្លើយ `not-applied` ច្បាស់ ទុក journal ដែលបានរៀប ➜ resume … | L34416 |
| A347 | M3 (មិនកែ ៖ ការសម្រេចរចនា) ៖ row plain CAS ដែល `unknown` ក្នុង session (ឧ. ត្រា Sign លើ trash ពីឧបករណ៍ ៣) … | L34417 |
| A348 | Sweep គន្លឹះ ledger (`runCleanupLedgerKeySweep()`) flip តែ `returned` ➜ «ដក» ដែលកាត់រួចតែ flip មិនទាន់ … | L34418 |
| A349 | `renderHistory()` ត្រឡប់មុនពេលហៅ ZTO ពេលបញ្ជីដែលបានត្រងទទេ (តម្រង «ថ្ងៃនេះ» ព្រឹក) ➜ … | L34419 |
| A350 | 📤 ids ដែលបានឃើញ `slice(-300)` លើបញ្ជីថ្មីមុន ➜ > ៣០០ ជួរ «ត្រឡប់» ជួរថ្មីបំផុតនៅ «ថ្មី» ហើយ badge លោតត្រឡប់។ … | L34420 |
| A351 | វាស់ checker បៃតងក្លែង (mutation ៥៩ · ចាប់ ៤៩) ៖ SKIP កណ្តាលបន្ទាត់ (`toast-truth-test` … | L34421 |
| A352 | ទំហំ (មិនកែ · ម្ចាស់សម្រេច · ខ្លះ LOCK) ៖ ① `PROJECT_ID_MAX = 16` (`zto-order-detail-core.cjs`) ➜ គម្រោង … | L34422 |
| A353 | Availability/ប្រសិទ្ធភាព (មិនកែ) ៖ ប្តូរ backend ពេល SDK ថ្មីផ្ទុកមិនបាន ➜ នៅលើហាងចាស់ · ការសរសេរបដិសេធ … | L34423 |
| A354 | ចន្លោះអ្នកយាម (មិនកែជុំនេះ) ៖ rule `zoew_write_receipts` វាស់តែអត្ថបទ (`toContain`) និងច្បាប់ចម្លងក្នុង … | L34424 |
| A355 | Review ឯករាជ្យ R1 ៖ ការពិនិត្យម្ចាស់ (A345) អានតែម្តង ➜ ឧបករណ៍ B ដក barcode រួច (history commit) … | L34425 |
| A356 | Review R2 ៖ បញ្ជីបេក្ខជន (item id · abandon · close · remove) មិនមាន slot ផ្លាស់ (`<reason>\|slot`) និង … | L34426 |
| A357 | Review R3 ៖ Delete ផ្ទាល់គ្មានការពិនិត្យម្ចាស់ ➜ B ដក barcode តែមួយ · A (cache ចាស់) លុប ចម្លើយបាត់ ➜ `null` … | L34427 |
| A358 | Review #4 ៖ hold A343 ចាំងជួរទាំងមូល និងមិនគិត auto-close ➜ barcode បងប្អូនមិនទាន់ Sign ដែលទុំរង់ចាំ ≤ ៣ ថ្ងៃ … | L34428 |
| A359 | Review #7 ៖ restore intent រក្សាជាមួយ `shopScope()` (Config ក្នុង storage) មិនស៊ីច្បាប់ journal A342 ➜ tab … | L34429 |
| A360 | Review #8 ៖ 📤 ids បានឃើញ (A350) រក្សាតែជួរក្នុង view ➜ ជួរលាក់បណ្តោះអាសន្ន (restore claim · ហាងផ្សេង) បាត់ ➜ … | L34430 |
| A361 | វាស់ ៖ `cleanup-sweep-batch` «កញ្ចប់ ២០ ដំបូងបរាជ័យភ្លាម» ប្រើ 29.4 វិ. ក្នុងពិដាន 30 វិ. លើម៉ាស៊ីននេះ (base … | L34431 |

### 2026-10-27 — A340 ៖ Journal Firebase បាត់ namespace លើ host រួម
L34435–34444 · `emu/app-network-e2e-test` · `native-durable-write.test.ts`

### 2026-10-27 — Deep audit ៖ សុវត្ថិភាព · ownership · money matrix · ឯកសារ (A334–A339)
L34445–34463 · `supabase-money-multishop-test` · `doc-scope-test` · `money-checker-truthfulness-test` · `emu/money-multidevice-emu-test` · `emu/app-network-e2e-test` · `secret-pem-redaction.test.ts` · `zto-final-mark-return-basis.test.ts` · `connection-request-owner.test.ts` · `lookup-modes-money.test.ts` · `trash-retry-session.test.ts` · `zto-function-artifact.test.ts`
| A334 | `error-reporting.js` រួមក្នុង ZoeW និង ZoeKeyGen អាចបន្សល់ PEM ឯកជនក្នុងអត្ថបទ error។ កែលាក់តម្លៃមុនរាយការណ៍ … | L34451 |
| A335 | `src/services/network.ts` ចាប់ lease/listener/timer មុនហៅ transport; `fetch` បោះកំហុសស្របពេលហៅ ឬគ្មាន … | L34452 |
| A336 | `src/features/restore.ts` ខ្វះ ownership gate ក្រោយ await resync និងក្នុង catch; session … | L34453 |
| A337 | `src/features/zto-final-marks.ts` អាចយក returned/misplaced/sent stamp ចាស់ដាក់លើ barcode ដែលស្តារ/វដ្តថ្មី។ … | L34454 |
| A338 | money matrix អាចទទួល Firebase device blocked, ចាត់ការអាន `__settled` បរាជ័យថាចប់, រាប់ return/sweep race … | L34455 |
| A339 | ពិនិត្យឯកសារ Markdown ទាំង **២៥**៖ កែ README health ដែលនិយាយថាបន្ត write, កម្រិត heading របស់ KeyGen, … | L34456 |

### 2026-10-27 — A333 ៖ checker React · ការបែង ៤ shards · សាលក្រមមិនបៃតងក្លែងក្លាយ
L34464–34477 · `hang-guard` · `dependency-security-test` · `repository-file-coverage` · `repository-contract-test` · `react-view` · `audit-checker-outcomes.test.ts`

### 2026-10-27 — A332 ៖ បំពេញ mapping ឯកសារថ្មីរបស់ Sign និង health
L34478–34485 · `zoew-suite-test` · `repository-file-coverage` · `doc-scope-test` · `security-guard-test` · `strip-comments` · `supabase-health-observation.test.ts` · `palm-sign-restart.test.ts`

### 2026-10-27 — A331 ៖ ui-flow ឆ្លងអធ្រាត្រកម្ពុជា ប៉ុន្តែ fixture នៅថ្ងៃដើម
L34486–34492 · `ui-flow-test`

### 2026-10-27 — A330 ៖ Health រំញោចគ្នា និងលុបការងារ Sign មិនដោះសំណើចាស់
L34493–34503 · `supabase-health-observation.test.ts` · `palm-sign-restart.test.ts`

### 2026-10-26 — A329 ៖ ដក screenshot ពីតេស្ត layout របស់ Sign queue
L34504–34509 · `repository-contract-test` · `queued-sign-photo-layout.test.ts`

### 2026-10-26 — A328 ៖ Journal សម្រាប់ lifecycle ថ្មីមិនត្រូវបាន callback ចាស់លុប
L34510–34517 · `cleanup-journal-claim-race.test.ts`

### 2026-10-26 — A327 ៖ Matrix reconnect ត្រូវទទួលពេល event loop ពិត
L34518–34527 · `money-cookie-blob` · `money-multidevice-oracle.test.ts`

### 2026-10-26 — A326 ៖ សោ IndexedDB មកយឺតក្រោយ lock/logout
L34528–34537 · `app-lock-test` · `secret-hygiene` · `lookup-config-secret-test` · `lookup-key-restore-idb.test.ts`

### 2026-10-26 — A325 ៖ Smoke/SW checker បដិសេធ build ចាស់មុន browser
L34538–34544 · `build-checker-freshness.test.ts`

### 2026-10-26 — A324 ៖ ផ្ទៀង Supabase ផលិតកម្មដោយអានតែប៉ុណ្ណោះ
L34545–34551

### 2026-10-26 — A323 ៖ Supabase live write ក្រោយ operation receipt ផុតអាយុ
L34552–34559 · `supabase-fake-clock-wire.test.ts` · `supabase-live-op-retention.test.ts`

### 2026-10-26 — A322 ៖ ACK របស់ cleanup ចាស់មិនដោះសោ operation ថ្មី
L34560–34568 · `cleanup-applied-ownership.test.ts`

### 2026-10-26 — A321 ៖ ត្រា ZTO និង Push មិនឆ្លង session; ជូនដំណឹងមានពិដានត្រឹមត្រូវ
L34569–34579 · `setup-link-logout-test` · `state-hygiene` · `secret-hygiene` · `lookup-config-secret-test` · `security-guard-test` · `push-schedule-session.test.ts` · `expiry-schedule-cap.test.ts` · `zto-final-mark-session.test.ts`

### 2026-10-26 — A320 ៖ Health Check និង DB liveness ផ្ទៀងលទ្ធផលដែលមានភស្តុតាង
L34580–34589 · `sw-install-integrity-test` · `health-check-test` · `connection-state-fuzz-test` · `connection-recovery-test` · `listener-leak-test` · `network-timeout-test` · `offline-shell-test` · `health-runtime-evidence.test.ts` · `db-liveness.test.ts`

### 2026-10-26 — A319 ៖ គោលការណ៍ Cookie ២ ម៉ោង និងជួរ Palm ចាស់
L34590–34595 · `money-cookie-blob` · `zto-final-marks.test.tsx` · `lookup-modes-money.test.ts`

### 2026-10-26 — A318 ៖ Checker មិនបៃតងពេលខ្វះភស្តុតាង និងឯកសារសម្រាប់ session ក្រោយ
L34596–34609 · `setup-link-logout-test` · `runall-runner-test` · `version-check` · `money-guardian-test` · `app-lock-test` · `wiring` · `checker-coverage` · `repository-file-coverage` · `doc-scope-test` · `repository-contract-test` · `exit-code-integrity`

### 2026-10-26 — A317 ៖ ម៉ឺនុយ Sign បង្រួមតាមរូបម្ចាស់
L34610–34618 · `clock-hygiene` · `queued-sign-photo-ui.test.tsx`

### 2026-10-26 — A316 ៖ CSV វាលថ្ងៃ/ម៉ោង និងការបំបែកជួរដោយ CR
L34619–34624 · `export-request-snapshot.test.ts`

### 2026-10-26 — A315 ៖ Race នាឡិកាមុនលុបរូប Sign និងជុំបូកដកបាត់ ACK
L34625–34630 · `lookup-modes-money.test.ts`

### 2026-10-26 — A314 ៖ Dependency audit លើឧបករណ៍ build/test និង Firebase Provision
L34631–34639 · `dependency-security-test`

### 2026-10-26 — A313 ៖ Backup · Push · Provision ហាមផ្ញើ credential តាម redirect
L34640–34647 · `firebase-provision-test` · `firebase-backup-test` · `push-server.test.ts`

### 2026-10-26 — A312 ៖ QA ចំនួនកញ្ចប់ និងភាពឯករាជ្យរបស់តេស្ត
L34648–34656 · `page-nav-test` · `zto-palm-sign.test.tsx` · `list-render-scope.test.tsx` · `session-switch-fuzz.test.ts`

### CI ជួរ Sign — បែង Vitest ដោយមិនរំលងតេស្ត (2026-10-26)
L34657–34666 · `runall-runner-test` · `repository-file-coverage` · `repository-contract-test` · `zto-palm-sign.test.tsx` · `zto-partial-customer-real-close.test.ts` · `zoew-suite-diagnostics.test.ts`

### 2026-10-25 — A311 ៖ ការពិនិត្យថ្មីមិនបានបាំងភស្តុតាង Sign ដែលមាន
L34667–34679 · `comments` · `clock-hygiene` · `palm-sign-outbox.test.tsx` · `queued-sign-photo-layout.test.ts` · `queued-sign-photo-ui.test.tsx`
| A311 | Sign status និង freshness | L34671 |

### 2026-10-25 — A309 ៖ បញ្ជី Sign តូចចង្អៀត និងការបញ្ចប់ដែលច្រឡំជាមួយការលុបរូប
L34680–34692 · `comments` · `fluid-type-focus-test` · `palm-sign-outbox-idb.test.ts` · `palm-sign-outbox.test.tsx` · `queued-sign-photo-layout.test.ts` · `queued-sign-photo-ui.test.tsx`
| A309 | UI និងការរក្សារូប Sign | L34684 |

### 2026-10-25 — A310 ៖ Money checker រំពឹងថ្ងៃដើមពេល scan ឆ្លងអធ្រាត្រកម្ពុជា
L34693–34705 · `supabase-money-multishop-test` · `lookup-modes-money.test.ts` · `money-multidevice-oracle.test.ts`
| A310 | Checker តាមថ្ងៃ/ខែ | L34697 |

### 2026-10-25 — A308 ៖ ផ្អាក active queue ដោយរក្សាការងារ និងបំបែកភស្តុតាង Sign/រូប
L34706–34718 · `clock-hygiene` · `palm-sign-outbox-store-unit.test.ts` · `palm-sign-outbox-idb.test.ts` · `palm-sign-outbox.test.tsx` · `queued-sign-photo-ui.test.tsx`
| A308 | ការសង្គ្រោះការងារ Sign ដែលផ្អាក | L34710 |

### 2026-10-25 — A307 ៖ auto-trash ចេញពី active history មុន Sign outbox ផ្ទៀងរូបបញ្ចប់
L34719–34730 · `pickup-cleanup-collected-race.test.ts` · `palm-sign-journal.test.ts` · `palm-sign-outbox.test.tsx`
| A307 | ចន្លោះ auto-close និង Sign queue | L34723 |

### 2026-10-25 — A306 ៖ Lambda adapter បាត់ Blobs strong-read context · artifact API2 ពិត
L34731–34747 · `comments` · `repository-contract-test` · `zto-modern-entry.test.ts` · `zto-lock.test.ts` · `zto-function-artifact.test.ts`
| A306 | ZTO Sign journal នៅច្រក runtime/SDK | L34735 |

### 2026-10-25 — A305 ៖ ZTO selected-ready · request-bound photo proof · rejection មិនអាច replay
L34748–34784 · `clock-hygiene` · `queued-photo-output.test.ts` · `zto-palm-sign.test.tsx` · `palm-sign-journal.test.ts` · `queued-sign-photo.test.ts` · `zto-partial-customer-real-close.test.ts` · `zto-lock.test.ts` · `palm-sign-outbox-store-unit.test.ts` · `zto-palm-photo-status.test.ts` · `zto-palm-sign-e2e.test.tsx` · `lookup-modes-money.test.ts` · `zto-receipt-photo-readback.test.ts` · `zto-palm-sign-server.test.ts` · `palm-sign-outbox.test.tsx` · `queued-sign-photo-ui.test.tsx` · `palm-sign-reservation.test.ts`
| A305 | ការកែ ZTO តាមការអនុញ្ញាតម្ចាស់គម្រោង | L34754 |

### 2026-10-25 — A304 ៖ បំពេញ fixtures នៅសល់ · រាយការណ៍ failure គ្រប់ · ផ្គូផ្គង SQL versions ដែលអនុវត្តរួច
L34785–34795 · `zoew-suite-test` · `restore-terminal-cancel.test.ts` · `zto-returned-cleanup.test.ts` · `remove-stale-session.test.ts` · `zto-final-marks.test.tsx` · `session-switch-fuzz.test.ts`
| A304 | Tests/CI diagnostics និងឈ្មោះ migration | L34789 |

### 2026-10-25 — A303 ៖ កែ fixtures និង guards ឱ្យផ្គូផ្គង authoritative reads និង receipt proof
L34796–34806 · `ui-flow-test` · `collected-mirror-lifecycle-test` · `cleanup-interrupt-atomicity-test` · `emu/restore-mutation-emu-test` · `cleanup-foreign-slot.test.ts` · `cleanup-sweep-batch.test.ts` · `cleanup-applied-ownership.test.ts` · `cleanup-journal-cap.test.ts` · `lookup-modes-money.test.ts` · `late-commit-stale-session.test.ts` · `cleanup-resume-session.test.ts` · `cleanup-deduct-order.test.ts`
| A303 | កែ tests/CI contract ប៉ុណ្ណោះ | L34800 |

### 2026-10-25 — A302 ៖ cleanup ក្រោយ restart ត្រូវរក្សា server witnesses និង journal ដែលមិនទាន់ផ្ទៀងច្បាស់
L34807–34818 · `late-commit-test` · `db-stall-guard-test` · `ledger-failed-apply-revert-test` · `restore-marker-hygiene-test` · `ledger-count-integrity-test` · `partial-pickup-cleanup-test` · `stall-lock-release-test` · `three-device-recovery.test.ts` · `cleanup-ledger-key.test.ts`
| A302 | កំហុស recovery ដែលវាស់លើ modules ពិត | L34811 |

### 2026-10-25 — A301 ៖ ស្តារប្រាក់លើសក្រោយ clamp និងភស្តុតាងដាច់តាមថ្ងៃ/ខែ
L34819–34831 · `supabase-rls-test` · `revenue-rules-clamp-test` · `cleanup-interrupt-atomicity-test` · `emu/supabase-rules-parity-test` · `cleanup-ledger-key.test.ts` · `trash-retry-session.test.ts`
| A301 | កំហុសប្រាក់ដែលវាស់លើកូដពិត | L34823 |

### 2026-10-25 — A300 ៖ Supabase quota ពេញ និងទំហំបម្រុងសម្អាតមានពិដាន
L34832–34848 · `sw-install-integrity-test` · `state-hygiene` · `supabase-datastore-test` · `strip-comments` · `supabase-rls-test` · `sw-revalidation-timeout.test.ts` · `account-session-race.test.ts` · `notify-apk-link.test.tsx`
| A300 | កំហុសដែលវាស់លើ Postgres ពិត និងគោលការណ៍សម្អាតមានពិដាន | L34836 |

### 2026-10-24 — A299 ៖ audit ស្ថិតិ · ទិន្នន័យប្រាក់ចាស់ · own keys និងលទ្ធផលយឺត
L34849–34863 · `adaptive-link-test` · `supabase-own-keys.test.ts` · `sw-revalidation-timeout.test.ts` · `config-qr-session.test.ts` · `pickup-cleanup-collected-race.test.ts` · `account-session-race.test.ts` · `auth-flow-race.test.ts` · `notify-apk-link.test.tsx` · `daily-stats-mixed-pickup.test.ts` · `supabase-account.test.tsx` · `pickup-reset-session.test.ts`
| A299 | កំហុសដែលវាស់លើកូដពិតមុនកែ | L34853 |

### 2026-10-24 — A298 ៖ ហេតុអ្វី Lookup លឿន (~0.6s) តែ ZTO Login · ទាញបញ្ជី ZTO (6–15s) និង Sign ពិនិត្យស្ថានភាព (0.5–2s) នៅយឺត
L34864–34879 · `repository-file-coverage` · `security-guard-test` · `zto-palm-sign.test.tsx` · `zto-lock.test.ts` · `zto-palm-server.test.ts` · `zto-palm-login.test.tsx` · `zto-palm-list.test.tsx` · `zto-palm-sign-server.test.ts` · `zto-palm-shared.test.ts`
| A298 | សំណើម្ចាស់គម្រោងផ្ទាល់ (តំបន់ចាក់សោ ZTO) | L34868 |

### 2026-10-24 — A297 ៖ ជួស R1–R5 និងដាក់ regression អចិន្ត្រៃយ៍
L34880–34893 · `state-hygiene` · `money-cookie-blob` · `keygen-session-security-test` · `supabase-data-tools-test` · `push-server.test.ts` · `phone-pickup-stale-view.test.ts` · `pickup-reset-session.test.ts`
| A297 | ការកែបញ្ហាដែលរកឃើញក្នុង A289–A293 | L34884 |

### 2026-10-24 — A296 ៖ Sign បញ្ជាក់សារធម្មតាដោយស្វ័យប្រវត្តិ និងរក្សា queue មុនរង់ចាំ ZTO
L34894–34914 · `supabase-money-multishop-test` · `money-cookie-blob` · `emu/money-multidevice-emu-test` · `zto-palm-sign.test.tsx` · `palm-sign-confirmation-transport.test.ts` · `lookup-modes-money.test.ts` · `palm-sign-outbox.test.tsx`
| A296 | សំណើម្ចាស់៖ កាត់ការសួរបញ្ជាក់ម្តងមួយកញ្ចប់ | L34898 |

### 2026-10-24 — A294–A295 ៖ ZTO performance និង checker ដែលឈប់មុនបញ្ចប់
L34915–34943 · `zto-list-sync-test` · `version-check` · `version-bump-scope` · `repository-file-coverage` · `doc-scope-test` · `zto-cookie-store-test` · `zto-cookie-session-test` · `zto-budget-test` · `zto-sync-banner-test` · `zto-sweep-prefetch.test.ts` · `zto-lock.test.ts` · `zto-palm-shared.test.ts` · `zto-read-sharing.test.ts`
| A294 | ការបង្កើនល្បឿនតាមសំណើម្ចាស់ | L34919 |
| A295 | កំហុស checker ដែលបានកែ | L34920 |

### 2026-10-24 — Audit ពី main ៖ រកឃើញ A289–A293 · រៀបចំឯកសារ និង handoff
L34944–35012 · `phone-pickup-stale-view.test.ts` · `session-switch-fuzz.test.ts`
- R1 · A289 — Reset pickup ឆ្លង session
- R2 · A290 — កែទូរស័ព្ទក្រោយ Reset
- R3 · A291 — Restore ដែលត្រូវបាន deduplicate ជាមួយជុំមុន
- R4 · A292 — Push eviction ត្រូវម្ចាស់ថ្មី
- R5 · A293 — KeyGen retry ក្រោយ admin ប្រែ
| A289 | R1 | L34952 |
| A290 | R2 | L34953 |
| A291 | R3 | L34954 |
| A292 | R4 | L34955 |
| A293 | R5 | L34956 |

### 2026-10-24 — A288 ៖ iPhone PWA ៖ ∧/∨ ក្រោយអូសរំកិល ➜ `keepKeyboardFocusInPlace()` ចាត់ focus ជារបស់ការអូស ➜ ទំព័ររុញ ➜ [2.50.146]
L35013–35031 · `ios-adjusted-tap-focus.test.ts`

### 2026-10-24 — A287 ៖ iPhone PWA ៖ ផ្ទាំង Sign · ZTO ៖ ស្លាក `label[for]` ក្នុងផ្ទាំងមិនត្រូវចាប់ ➜ ទំព័ររុញពេលចុចប្រអប់ឈ្មោះ · Barcode ➜ [2.50.145]
L35032–35046 · `ios-adjusted-tap-focus.test.ts`

### 2026-10-24 — A286 ៖ iPhone PWA ៖ toast 🔬 ពី iPhone ពិត ➜ ផ្លូវ ៥ ដែល focus គ្មាន `preventScroll` ទៅដល់ WebKit ➜ [2.50.144]
L35047–35073 · `ios-adjusted-tap-focus.test.ts`

### 2026-10-24 — A285 ៖ iPhone PWA ៖ ទំព័រស្កេនរុញឡើងទាំង navbar ម្តងម្កាល — រូបថតអេក្រង់ + ប្រភព WebKit ➜ probe [2.50.143]
L35074–35091

### 2026-10-23 — A284 ៖ CI PR #348 ៖ `tests/native/scan-beep.test.ts` (Java ពិត) ហួសពិដាន vitest ៥ វិ.
L35092–35098 · `native/scan-beep.test.ts`

### 2026-10-23 — A283 ៖ APK · Sign ZTO ៖ ចុចកន្លែងវាយ Barcode ➜ WebView រំកិលទំព័រទាំងមូលមួយភ្លែត (`ScrollFocusedEditableElementIntoView`) ➜ [2.50.142]
L35099–35120 · `modal-keyboard-test` · `modal-keyboard-device-test` · `modal-keyboard.test.tsx`

### 2026-10-23 — A282 ៖ ចលនាប្រអប់តាម keyboard ៖ `composite: 'add'` មិនដែលទៅ compositor · ប្តូរគោលដៅកណ្តាលចលនាចាប់ពីស្ងៀម · ផ្ទៃងងឹតបាំងបាតកាត ➜ [2.50.142]
L35121–35152 · `modal-keyboard-test` · `modal-keyboard-device-test` · `modal-keyboard.test.tsx`

### 2026-10-23 — APK · Sign · ZTO ៖ native viewport pan ក្រោយ WebView បង្រួម ➜ [2.50.141]
L35153–35160 · `modal-keyboard-device-test` · `modal-keyboard.test.tsx`

### 2026-10-23 — Modal និងប្រាក់ពេលបាត់ចម្លើយ server ➜ [2.50.140]
L35161–35170 · `ledger-failed-apply-revert-test` · `monthly-ledger-agreement-test` · `ledger-clamp-symmetry-test` · `tx-outcome-test` · `fluid-type-focus-test` · `ledger-unknown-no-retry.test.ts`

### 2026-10-23 — Deep audit ៖ លទ្ធផល async ត្រូវជារបស់ operation និងវគ្គដែលនៅមានសិទ្ធិ
L35171–35186 · `sw-install-integrity-test` · `lookup-freshness-test` · `state-hygiene` · `lookup-prefetch-test` · `keygen-session-security-test` · `pin-prompt-test` · `sw-cache-failure-test` · `sw-cache-key-test` · `keygen-supabase-admin-test` · `biometric-unlock-test` · `supabase-functions-test` · `zto-sync-banner-test` · `license-record-race-test` · `print-relayout.test.tsx` · `sw-revalidation-timeout.test.ts` · `supabase-auth-unavailable.test.ts` · `supabase-cross-tab-signout.test.ts` · `pin-flow-race.test.ts` · `scan-camera-session.test.ts` · `native/print-operation.test.ts`
| A273 | PIN/biometric/setup ឆ្លើយក្រោយបោះបង់ ឬបើកសកម្មភាពថ្មី; Forget PIN ពេល verify កំពុងរង់ចាំអាចស្តារសម័យដោះសោចាស់ | L35177 |
| A274 | Pickup repair របស់ទិដ្ឋភាពចាស់អាចជាន់សំណុំ barcode/លេខទូរស័ព្ទថ្មីនៅចំនួនដដែល | L35178 |
| A275 | Supabase `accessToken()` មិនបញ្ចប់ session ពេល tab ខក logout event ហើយ storage បាត់ | L35179 |
| A276 | Refresh បញ្ជី Key/ហាងក្នុងវគ្គដដែលឆ្លើយខុសលំដាប់ អាចជាន់ revoked/extended state ឬ error ថ្មី | L35180 |
| A277 | Print បរាជ័យទុក report/title ជាប់; native return event ពី job ចាស់អាចលុប report ថ្មី ហើយ resume មុន listener … | L35181 |
| A278 | ZoeKeyGen SW ទទួល HTML fallback 200 ជា asset នៅច្រក install/revalidate/miss | L35182 |
| A279 | Request body លើសទំហំ តែ `await reader.cancel()` ព្យួរ ធ្វើឱ្យ register/reset មិនឆ្លើយ 413 | L35183 |
| A280 | Activation A យឺតជាន់ activation B ឬស្តារ record ក្រោយ deactivate ក្នុង App ទាំងពីរ | L35184 |
| A281 | ZXing/native decode ចាស់ឆ្លើយក្រោយ stop/restart camera អាចបញ្ជាក់ fresh frame តែមួយ ឬបន្ត loop ចាស់ | L35185 |

### 2026-10-23 — A272 ៖ CI PR #343 ៖ `zto-palm-list-e2e` «hint ចាស់ 120» ៖ App កាត់ទំព័រ hint Palm តែពេលទំព័រ ១ ឆ្លើយ
L35187–35208 · `zto-palm-list-e2e.test.tsx`

### 2026-10-23 — A271 ៖ CI PR #343 ៖ `emu/tx-disconnect-emu-test` proxy កាត់ ack របស់ listen ជំនួស ack របស់ put
L35209–35226 · `emu/tx-disconnect-emu-test`

### 2026-10-23 — A270 ៖ CI `main` ក្រោយ merge PR #342 ៖ `history-window-check` «ចលនាស្វែងរកមិនលោត» វាស់ស៊ុមតាមនាឡិកាក្លែងរបស់ Playwright
L35227–35247

### 2026-10-22 — A269 ៖ ការពិនិត្យជុំ ៦ មុន merge (A264 · A266 · A268) ៖ Login ឡើងវិញតែពេលរង់ចាំបានយូរគ្រប់ Login · ម៉ោង Sign មុន restore មិនមែនភស្តុតាង
L35248–35259 · `zto-sweep-lane.test.ts` · `zto-palm-shared.test.ts`

### 2026-10-22 — A268 ៖ ការពិនិត្យជុំ ៥ មុន merge (A264 · A266) ៖ ឧបករណ៍អានផ្ទេរភស្តុតាង Sign របស់គ្រប់កញ្ចប់បិទ · Login ឡើងវិញតែពេលនៅមានពេលរង់ចាំ
L35260–35273 · `emu/money-multidevice-emu-test` · `zto-sweep-lane.test.ts` · `zto-palm-shared.test.ts`

### 2026-10-22 — A267 ៖ ការពិនិត្យជុំ ៣ មុន merge (A264 · A265 · A266) ៖ ZTO ខូចមិនបិទ Login សាខា · session សាខាផ្សេង Login ឡើងវិញ · ហាង Supabase មិនផ្លាស់វេន
L35274–35287 · `zto-sweep-lane.test.ts` · `zto-palm-shared.test.ts`

### 2026-10-22 — A266 ៖ ជម្រើស ឃ ៖ ឧបករណ៍ក្នុងសាខាផ្លាស់វេនគ្នាអានបញ្ជី Sign ZTO
L35288–35304 · `registry-release-test` · `connection-recovery-test` · `clock-hygiene` · `emu/app-writes-rules-test` · `zto-sweep-lane.test.ts` · `session-switch-fuzz.test.ts`

### 2026-10-22 — A265 ៖ ZTO «ដូច realtime» ៖ វាស់ពេលនៃមុខងារ ZTO នីមួយៗ · Cookie ទុកការភ្ជាប់ ZTO ៦០ វិ ដូច Palm
L35305–35314 · `zto-list-sync-test` · `zto-upstream-timing.test.ts` · `zto-palm-server.test.ts`

### 2026-10-22 — A264 ៖ token ZTO Palm របស់ហាងស្លាប់ពេលយប់ ➜ ZTO ឆ្លើយ `SYSTEM_ERROR` (502) ហើយ Function មិន Login ឡើងវិញ
L35315–35320 · `zto-palm-shared.test.ts`

### 2026-10-21 — A263 ៖ បិទការរកឃើញ A262 ដែលបានផ្ទៀង · ផ្លូវ Admin · ការសម្រេចម្ចាស់គម្រោង
L35321–35348 · `runall-runner-test` · `money-guardian-test` · `payload-schema` · `doc-scope-test` · `strip-comments` · `item-money-integrity-test` · `revenue-fuzz-test` · `react-view` · `emu/restore-deadlock-test` · `emu/app-writes-rules-test` · `emu/supabase-rules-parity-test` · `emu/money-multidevice-emu-test` · `emu/crud-rules-flow` · `collected-mirror-durable.test.ts`

### 2026-10-20 — A262 ៖ បន្ត PR340 · ផ្លូវ Lookup Sheet · ចំណូលតាមថ្ងៃយក · ផ្ទៀងឡើងវិញ
L35349–35384 · `google-sheets-cache-test` · `panel-motion-test` · `pickup-barcode-identity-test` · `raw-read-shape-test` · `emu/restore-deadlock-test` · `emu/app-writes-rules-test` · `emu/restore-mutation-emu-test` · `emu/crud-rules-flow` · `close-restamp-idempotent.test.ts` · `pickup-cleanup-collected-race.test.ts` · `zto-lock.test.ts` · `push-server.test.ts`

### 2026-10-19 — A261 ៖ Audit ៥ ដំណាក់កាល · ទិន្នន័យពិត និងច្បាប់ធុងសំរាមថ្មី
L35385–35431 · `runall-runner-test` · `restore-marker-hygiene-test` · `policy-test` · `restore-terminal-cancel.test.ts` · `cleanup-sweep-batch.test.ts` · `zto-final-marks.test.tsx` · `money-multidevice-oracle.test.ts` · `palm-sign-outbox.test.tsx` · `zto-restore-verification.test.ts` · `clear-history-foreign-slot.test.ts` · `cleanup-resume-session.test.ts`

### 2026-10-19 — A260 ៖ Sign រក្សាទុកមុនបិទផ្ទាំង · កញ្ចប់ច្រើនក្នុងលេខមួយ · ស្លាក ZTO
L35432–35441 · `palm-sign-journal.test.ts` · `palm-sign-outbox-idb.test.ts` · `palm-sign-outbox.test.tsx`

### 2026-10-19 — A259 ៖ APK beep ខ្លី និងចាប់ផ្ដើមស្ទួន · រៀបចំសម្លេងទុកជាមុន
L35442–35448

### 2026-10-19 — A258 ៖ Palm សុទ្ធ · បញ្ជីចែកចាយមិនគ្រប arrival-only
L35449–35472

### 2026-10-19 — A257 ៖ ផ្ទៀងឡើងវិញ · recovery មិនបង្កើត trash ក្រោយ peer Restore
L35473–35481

### 2026-10-19 — A256 ៖ CI ក្រហមក្រោយ merge និង cleanup recovery handoff
L35482–35493 · `state-hygiene` · `payload-schema`

### 2026-10-19 — A255 ៖ ធៀប Palm APK និងកាត់ការទាញទំព័រលើស
L35494–35502

### 2026-10-19 — A254 ៖ សម្លេងស្កេនខ្លាំង តាមសំណើម្ចាស់គម្រោង
L35503–35508 · `native/scan-beep.test.ts`

### 2026-10-19 — A253 ៖ APK ខ្វះកូអរដោនេ និង font/Gallery តាម Palm
L35509–35521 · `state-hygiene`

### 2026-10-19 — Cookie Blob និង Palm Login · បណ្តាញ និងបិទ App កណ្តាល flow (A250 · A251 · A252)
L35522–35532 · `late-commit-test` · `ledger-failed-apply-revert-test` · `money-guardian-test` · `money-cookie-blob` · `stale-write` · `doc-scope-test` · `write-stall-guard-test` · `cleanup-interrupt-atomicity-test` · `tx-outcome-test` · `emu/restore-mutation-emu-test` · `trash-retry-session.test.ts`

### 2026-10-19 — Deep audit cloud ៖ ចន្លោះ checker និងលទ្ធផលសរសេរមិនច្បាស់ (A241 · A242 · A243 · A244 · A245 · A246 · A247)
L35533–35547 · `secret-hygiene`

### 2026-10-19 — A248 ៖ ល្បឿន Palm/Cookie តាមសំណើម្ចាស់គម្រោង និង APK ឯកសារយោង
L35548–35557

### 2026-10-19 — A249 ៖ Health Palm មាន Session តែមិនទាន់បញ្ជាក់ការភ្ជាប់
L35558–35566 · `secret-hygiene`

### 2026-10-18 — «ខុសទីតាំង» តាមមូលហេតុ ZTO · រូប Gallery តាម EXIF (សំណើម្ចាស់គម្រោង «ធ្វើទាំងពីអោយស្អាតទៅ» · A234 · A235 · ពិនិត្យឡើងវិញ A236 · A237 · A238) · ត្រា «បញ្ជូនចេញ» (A239 · A240)
L35567–35578 · `revenue-fuzz-test` · `emu/app-writes-rules-test` · `zto-multibranch-signed-hold.test.tsx` · `zto-returned-cleanup.test.ts` · `palm-sign-camera.test.ts` · `zto-palm-server.test.ts` · `cleanup-ledger-key.test.ts` · `zto-final-marks.test.tsx` · `zto-signed-cadence.test.tsx` · `zto-returned.test.tsx`
| A240 | **ត្រា «បញ្ជូនចេញ» អចិន្ត្រៃយ៍ត្រូវការភស្តុតាងពេញ** — ការពិនិត្យនៅខាងក្រោយ (Cookie) អានបញ្ជី `30` … | L35571 |
| A239 | **បញ្ជូនចេញតែម្យ៉ាងគ្មានត្រាក្នុង DB** (សំណើម្ចាស់គម្រោង ៖ «ហេតុអីមិនដាក់ត្រាក្នុង DB?» ➜ «ធ្វើ … … | L35572 |
| A238 | **Cookie ៖ «ទីតាំងមិនត្រឹមត្រូវ» នៃវដ្តមុនធ្វើឲ្យការបញ្ជូនចេញថ្មីជា «ខុសទីតាំង»** … | L35573 |
| A237 | **📷 បើកកម្មវិធីជ្រើសឯកសារ ➜ រូបចាស់ទទួលម៉ោងឥឡូវ** — APK ៖ Capacitor `BridgeWebChromeClient` … | L35574 |
| A236 | **App ចាស់ (2.50.128 ក្នុង APK) + Function 2.50.129 ៖ បញ្ជូនចេញតែម្យ៉ាង ➜ 🔒 ជារៀងរហូត** — Function ថ្មីដក … | L35575 |
| A235 | **រូប 🖼 Gallery ក្នុង Sign ទទួលស្លាកម៉ោង និងទីតាំងពេលជ្រើស** — `palmSignPhotoFromFile()` ដាក់ … | L35576 |
| A234 | **បុគ្គលិកប្រើ «ផ្ញើចេញ» (`02`/`2`) ជំនួស «ត្រឡប់ការស្កេន» (`-710`) ➜ ZoeW ដាក់ «ខុសទីតាំង»** … | L35577 |

### 2026-10-18 — ខុសទីតាំង · រូប Sign មានម៉ោង និងកូអរដោនេ · បញ្ជាក់ពេលចែកចាយ (សំណើម្ចាស់គម្រោង · A230 · A231 · A232 · A233)
L35579–35587 · `netlify-config-scope-test` · `emu/app-writes-rules-test` · `zto-palm-sign.test.tsx` · `zto-palm-returned.test.tsx` · `zto-returned-cleanup.test.ts` · `palm-sign-camera.test.ts` · `zto-palm-server.test.ts` · `zto-final-marks.test.tsx` · `zto-palm-sign-e2e.test.tsx` · `zto-palm-sign-server.test.ts` · `zto-returned.test.tsx`
| A233 | **Cookie មិនស្គាល់កញ្ចប់ខុសទីតាំង** (ភស្តុតាងតែ Palm `tracks`) · Argus មិនផ្តល់ track តាម Barcode ក្នុងផ្លូវ … | L35583 |
| A232 | **ការចែកចាយ `04` កញ្ចប់មានបញ្ហា ៖ ZoeW បដិសេធ ចំណែក ZTO Palm ពិតសួរបញ្ជាក់** — Function ទទួលការបញ្ជាក់តែ … | L35584 |
| A231 | **រូប Sign ពី ZoeW គ្មានម៉ោង និងកូអរដោនេ** (ម្ចាស់គម្រោងផ្ញើរូប ២ ៖ ZTO Palm មាន `2026-10-15 12:03:43` … | L35585 |
| A230 | **កញ្ចប់ខុសទីតាំងនៅក្នុងបញ្ជីបើក** — 🧪 ពិតរបស់ម្ចាស់គម្រោង ៖ `3` មកដល់ 13:25:26 ➜ `4` 13:33:04 ➜ `-582` … | L35586 |

### 2026-10-18 — កញ្ចប់ចប់ក្នុង ZTO ៖ បើកវិញ · ស្តារ · Sign លឿន (សំណើម្ចាស់គម្រោង · A226 · A227 · A228 · A229)
L35588–35596 · `payload-schema` · `connection-recovery-test` · `pickup-barcode-identity-test` · `scan-engine-test` · `emu/app-writes-rules-test` · `emu/crud-rules-flow` · `scan-qr.test.ts` · `zto-palm-sign.test.tsx` · `palm-sign-camera.test.ts` · `cleanup-ledger-key.test.ts` · `scan-image-qr.test.ts` · `zto-final-marks.test.tsx` · `session-switch-fuzz.test.ts`
| A229 | **tab ស្កេន (បញ្ចូល · ដក · Locker) · រូបភាព អានតែ Code128** — សំណើម្ចាស់គម្រោង ៖ «អោយ ការស្កេន ក្នុង tab … | L35592 |
| A228 | **ស្តារជោគជ័យ តែ App ប្រកាស «❌ ស្តារទិន្នន័យបរាជ័យ»** (សំណើ «អានកូដផ្លូវ ស្តារឡើងវិញ … clean up») — ក្រោយ … | L35593 |
| A227 | **Sign យឺត និង iOS អានរូបមិនបាន** — Sign ត្រូវស្កេន ២ ជុំ (ចែកចាយ ➜ ចុចផ្ញើ ➜ ទៅជំហានទទួល ➜ ស្កេនម្តងទៀត ➜ … | L35594 |
| A226 | **កញ្ចប់ Sign ឬស្កេនត្រឡប់ក្នុង ZTO រួច នៅបើកវិញ/ស្តារបានក្នុង ZoeW** — ZTO គ្មានការស្តារ … | L35595 |

### 2026-10-17 — Deep audit ៦ (សំណើម្ចាស់គម្រោង ៖ «deep audit … កុំជឿជាក់លើ checker … ច្រើនសាខា ក្នុងមួយសាខា ប្រើ2-3devices … សម្អាត ឯកសារឈប់ប្រើ ពិនិត្យ CLAUDE.md … HISTORY.md» · គ្មាន agent) ➜ [2.50.126]
L35597–35619 · `late-commit-test` · `supabase-money-multishop-test` · `money-multidevice-core` · `code-duplication-test` · `connection-recovery-test` · `repository-file-coverage` · `keygen-supabase-admin-test` · `security-guard-test` · `pickup-barcode-identity-test` · `daily-collected-test` · `supabase-fake-server` · `clock-hygiene` · `emu/money-multidevice-emu-test` · `emu/crud-rules-flow` · `zto-palm-sign.test.tsx` · `push-server.test.ts` · `zto-palm-multibranch-hold.test.tsx` · `pickup-interrupted-close.test.ts`
| A225 | **ស្ថិតិយក (`packagesPickedUp`) លើស/ខ្វះ barcode បិទ ក្រោយទំព័រស្លាប់ចន្លោះការសរសេរ ២ ដង** — … | L35605 |
| A224 | **ZoeKeyGen ផ្ទាំង «🏪 ហាង Supabase» ទាញ `tenants` · `tenant_members` · `member_devices` ដោយ GET តែមួយ** ➜ … | L35606 |
| A223 |  … | L35607 |
| A222 | **សមត្ថភាពពេលហាងច្រើន (គ្មានកូដ · បន្ថែមលើ A55–A58)** ៖ ឧបករណ៍ ZTO នីមួយៗអានបញ្ជីចុះហត្ថលេខាដោយខ្លួនឯង … | L35608 |
| A221 | **checker ញ័រពេល CPU រវល់** ៖ `panel-motion` (ជាន់អប្បបរមា «តំបន់ប្រៀបមានមាតិកាពិត» ៧៦៨px · តែពេល run-all ២ … | L35609 |
| A220 |  … | L35610 |
| A219 |  … | L35611 |
| A218 | **Sign ៖ ចុច «✍️ Sign» ពេលការផ្ញើមុននៅរង់ចាំ ZTO (បិទផ្ទាំងហើយ) ➜ គ្មានអ្វីកើតឡើង** រហូតដល់ ៤៥ វិ. … | L35612 |
| A217 | **ដំណឹងអ្នកលក់ (📢) ផ្ញើទៅ subscription ទាំងអស់ក្នុង run តែមួយ** ➜ ledger `state/notices` ចាក់សោមុន ➜ run … | L35613 |
| A216 | **ការរំលឹកម៉ោង ៨ ព្រឹកដើរ schedule ម្តងមួយតាមលំដាប់ដដែលរាល់ cron** (អាន schedule + ledger ២ … | L35614 |
| A215 | **ZTO-E14 លើផ្លូវ Palm** ៖ គម្រោង Firebase ចងសាខាច្រើន · ការអាន `?palm=1&list=1&signed=1&exact=1` ប្រើ … | L35615 |

### 2026-10-17 — CI PR #330 ៖ លិបិក្រមប្រវត្តិមិនទាន់តាមកំណត់ត្រាថ្មី
L35620–35624 · `version-check` · `doc-scope-test` · `zto-palm-login.test.tsx` · `zto-palm-shared-app.test.tsx`

### 2026-10-17 — Audit PR #330 ៖ Sign ZTO Palm ធៀប App · ផ្ទាំង Sign · ពេលប្រើច្រើន
L35625–35644 · `layout-check` · `zto-palm-login.test.tsx` · `zto-palm-shared-app.test.tsx`
| A214 | **ម្ចាស់គម្រោងសង្ស័យ App Lock ធ្វើឲ្យ Login Palm «សោមិនត្រឹមត្រូវ»** (Preview ៖ បាត់ក្រោយ clear site data … | L35632 |
| A213 | **សារ Login Palm «សោភ្ជាប់ ZoeW មិនត្រឹមត្រូវ» មិនប្រាប់អ្វីដែលទូរស័ព្ទផ្ញើ** ហើយគ្រប 401 គ្រប់ code … | L35633 |
| A212 | **ជំហានចែកចាយផ្ញើរូប JPEG (base64 ~២០០–៥០០ KB) ដែល Server ផ្ទៀងតែមិនប្រើ** (APK មិនភ្ជាប់រូបចែកចាយ) … | L35634 |
| A211 | **Server `runs` ទុកចម្លើយជោគជ័យ ១០ នាទី ហើយឆ្លើយ 429 ពេលដល់ ២៥៦ ក្នុង container មួយ** — គ្រប់ហាងរួមគ្នា … | L35635 |
| A210 | **ប៉ះផ្ទៃងងឹតបិទផ្ទាំង Sign** ➜ `cancelZtoPalmSign()` លុបរូប ឈ្មោះ ជំហាន (គោលការណ៍ម្ចាស់គម្រោង … | L35636 |
| A209 |  … | L35637 |
| A208 | **Login Palm បន្តស្វ័យប្រវត្តិពេលកំពុងផ្ញើ** ៖ `refreshZtoPalmSession()` សរសេរ `palmTokenEnc`/`palmLoginAt` … | L35638 |
| A207 | **ជួរកញ្ចប់ត្រួតលើគ្នា** ពេលមានស្លាកបញ្ហា + សារព្រមាន + លទ្ធផល (flex column + `max-height: 180px` ➜ ជួរបង្រួម … | L35639 |

### 2026-10-17 — Sign កញ្ចប់មានបញ្ហា៖ ZoeW បដិសេធសារដែល Palm អនុញ្ញាតបញ្ជាក់
L35645–35650

### 2026-10-17 — Deep audit PR #331 ជុំ ២ ៖ Login ZTO Palm ដូច Cookie Blob (session តាមសាខា) · សំណល់ `expired`
L35651–35668 · `code-duplication-test` · `returned-trash-retention-test` · `trash-modal-test` · `zto-cookie-session-test` · `clock-hygiene` · `emu/app-writes-rules-test`
| A206 | **ទូរស័ព្ទមួយ «ផ្តាច់ Palm» ➜ ទូរស័ព្ទមួយទៀតលោត «Session ZTO Palm ផុតកំណត់»** (របាយការណ៍ម្ចាស់គម្រោងលើ … | L35660 |
| A205 | **run-all STRICT លើ commit ទី ១ នៃជុំនេះ ៖ ជោគជ័យ ២០៨ · ធ្លាក់ ៤** (គ្មាន SKIP · emulator រស់) ៖ (១) … | L35661 |
| A204 | **សំណល់មុខងារ «ផុតកំណត់» ក្រោយ 2.50.117** ៖ ធុងសំរាមប្រើតម្លៃតែមួយ `returned` («ត្រឡប់») តែឈ្មោះចាស់នៅ ៖ ថេរ … | L35662 |
| A203 | **Login ZTO Palm ជាប់ទូរស័ព្ទមួយ ⟷ Cookie ជាប់ Server** ៖ Cookie Argus ទុកក្នុង Blob ➜ គ្រប់ទូរស័ព្ទប្រើ … | L35663 |

### 2026-10-17 — Deep audit ផ្លូវ «កញ្ចប់ត្រឡប់ ➜ ធុងសំរាម» ៖ ហត្ថលេខាមិនឈ្នះគ្រប់ទ្វារ · view ចាស់ដក Barcode ស្តាររួចម្តងទៀត
L35669–35684 · `layout-check` · `zto-returned-cleanup.test.ts` · `cleanup-ledger-key.test.ts` · `zto-returned.test.tsx`
| A202 | **ទាញបញ្ជី Palm ខ្វះកញ្ចប់មកដល់រសៀល** (របាយការណ៍ម្ចាស់គម្រោង · រូបប្រអប់ ២) ៖ ថ្ងៃ 2026-10-17 ដដែល ៖ Cookie … | L35677 |
| A201 | **វគ្គថ្មីរង់ចាំការអានបញ្ជីត្រឡប់ដល់ ១ ម៉ោង** ៖ `ztoState.ztoReturnedSweepAt` (≤ ម្តង/`ZTO_OPEN_RECHECK_MS`) … | L35678 |
| A200 | **`layout-check` ធ្លាក់តែពេល run-all រវល់** ៖ run-all STRICT លើ 2.50.117 ៖ «modal លើ tablet/desktop … | L35679 |
| A199 | **ស្តារធាតុ «ត្រឡប់» ពេល ledger ថ្ងៃមិនទាន់ Sync ➜ លុយបាត់** ៖ ធាតុ `returned` ដែល flip មិនទាន់ដល់ (Barcode … | L35680 |
| A198 | **ទាញបញ្ជី (Cookie) ដកកញ្ចប់ត្រឡប់ ទោះបញ្ជីចុះហត្ថលេខាអានមិនបាន** ៖ `runZtoListSyncPreview()` ហៅ … | L35681 |
| A197 | **ពិនិត្យនៅខាងក្រោយ (Cookie) ៖ ហត្ថលេខាមិនឈ្នះ** ៖ `runZtoStatusSweep()` ហៅ … | L35682 |
| A196 | **view ចាស់ដក Barcode ដែលស្តាររួចម្តងទៀត** ៖ `ztoReturnedTargets()` ពិនិត្យ … | L35683 |

### 2026-10-17 — Palm ៖ ល្បឿនជុំ ៣ (ម៉ូដែល) · Login ឡើងវិញនៅ background · អក្សរប្រអប់ខ្លី
L35685–35701 · `doc-scope-test` · `security-guard-test` · `zto-sync-banner-test` · `expiry-return-policy.test.tsx` · `zto-palm-returned.test.tsx` · `zto-returned-cleanup.test.ts` · `zto-palm-server.test.ts` · `zto-palm-refresh.test.tsx` · `zto-returned.test.tsx`
| A195 | **ស្នាមវាល Function ↔ App មិនស្គាល់ `ztoReturnedAt`** ៖ CI 2.50.116 shard ៣/៤ ៖ `zto-sync-banner-test` ផ្នែក … | L35692 |
| A194 | **waybill ពិតក្នុង `docs/HISTORY.md` · លិបិក្រមខ្វះ** ៖ CI 2.50.115 ធ្លាក់ shard ២/៤ (`security-guard-test` … | L35693 |
| A193 | **ការជូនដំណឹងជិតផុតកំណត់មិនប្រាប់ឲ្យស្កេនត្រឡប់ · ធុងសំរាម «ផុតកំណត់» ខណៈកញ្ចប់ជាកញ្ចប់ត្រឡប់** ៖ 🔔 «📦» … | L35694 |
| A192 | **កញ្ចប់ត្រឡប់នៅបើកក្នុង ZoeW រហូតដល់ថ្ងៃទី ៨** ៖ ZoeW ដឹងការត្រឡប់ (A191) តែលុយនៅក្នុងស្ថិតិ ៨ ថ្ងៃ ➜ … | L35695 |
| A191 | **កញ្ចប់ត្រឡប់ទៅវិញចូលបញ្ជីជា «🆕 ថ្មី»** ៖ ម្ចាស់គម្រោងឃើញ កញ្ចប់ត្រឡប់ដែលបាន 🧪 ក្នុង «ថ្មី» ខណៈ track ZTO … | L35696 |
| A190 | **Palm បង្ហាញតែលេខសាខា** ៖ Cookie យកឈ្មោះពីជួរស្កេន (`scanSite` ➜ `siteName`) តែ Palm យកពី `doLogin` … | L35697 |
| A189 | **ក្រុម track ធំ (≤ ៦០) «មានអារម្មណ៍ថាយឺតជាងមុន»** ៖ ម៉ូដែល A187 ទាយ −២១–២៩% តែលើ ZTO ពិត 2.50.112 ៖ 29 ជួរ … | L35698 |
| A187 | **ពេលទាញ Palm បាត់នៅរលកសំណើ មិនមែននៅ ZTO** ៖ ទំព័រ ២.. ចាំទំព័រ ១ (មួយជុំ App ↔ Function) · ក្រុម track ៣០ ➜ … | L35699 |
| A188 | **Session Palm ផុតកំណត់ ៨ ម៉ោង ➜ Login ដោយដៃរាល់ថ្ងៃ** ៖ App មិនរក្សាពាក្យសម្ងាត់ (ត្រឹមត្រូវ) ➜ គ្មានផ្លូវ … | L35700 |

### 2026-10-17 — Palm លើ backend ទាំង ២ ៖ Server បដិសេធគណនី ZoeW ➜ App ថា «Session Palm ផុតកំណត់»
L35702–35710 · `zto-palm-backends.test.tsx` · `zto-palm-race.test.tsx`
| A186 | **សារខុសពេល Server បដិសេធគណនី ZoeW លើបញ្ជី Palm** ៖ បញ្ជី Cookie ទទួល `enabled:false` + `reason` … | L35709 |

### 2026-10-17 — ទាញបញ្ជី Palm 17.5 វិ ៖ ZTO ស្របគ្នាពិតត្រឹម ~១០ ក្នុង ៣២ · តំបន់ Function ជាប់ Ohio
L35711–35719
| A185 | **ZTO ស្របគ្នាពិតត្រឹម ~១០ ក្នុង ៣២** ៖ ការងារ ZTO = 455 × 0.33 = 150 វិ ➜ ស្របគ្នា ៣២ ពេញគួរ ≈ 4.7 វិ តែ … | L35718 |

### 2026-10-17 — ទាញបញ្ជី Palm 16.4 វិ ៖ ZTO មិនឆ្លើយ `mailNos` ច្រើនលេខ · track រង់ចាំបញ្ជីគ្រប់ទំព័រ
L35720–35728
| A184 | **Palm track ច្រើនលេខមិនដំណើរការលើ ZTO ពិត** (សំណើ 452 = 443 + សំណើសាក «A,B» ៩ ៖ មួយ Function container មួយ … | L35727 |

### 2026-10-17 — ទាញបញ្ជី Palm យឺត ១–២ នាទី ៖ មួយសំណើ Function ក្នុង ៥ បេក្ខភាព
L35729–35736
| A183 | **ទាញបញ្ជី Palm យឺត** ៖ ទំព័រមួយ = ៥ បេក្ខភាពក្នុងមួយ tab + track ក្នុង Function តែមួយ ➜ កញ្ចប់ N = សំណើ … | L35735 |

### 2026-10-17 — ទាញបញ្ជី Palm បរាជ័យ ៖ សំណើ ZTO រាប់រយ គ្មានការសាកម្តងទៀត · កញ្ចប់មួយធ្លាក់ទាំងបញ្ជី
L35737–35751 · `phone-search-swipe-test` · `zto-palm-list-e2e.test.tsx`
| A181 | **សំណើ ZTO រាប់រយ គ្មានការសាកម្តងទៀត** ៖ Cookie ទាញបញ្ជីដោយសំណើពីរបី ⟷ Palm ៖ ទំព័រ (៥ បេក្ខភាព/tab) × ៣ tab … | L35744 |
| A182 | **track មួយកញ្ចប់ធ្លាក់ទាំងបញ្ជី** ៖ `arrivalTrackRows()` បោះកំហុស (`track-barcode` · `track-time` … | L35745 |

### 2026-10-16 — បញ្ជី Palm ខុស ៖ tab «បញ្ជូន» មិនមែនកញ្ចប់មកដល់
L35752–35759 · `zto-list-sync-test`
| A180 | **បញ្ជីមកដល់ Palm មិនមែនស្កេនមកដល់** ៖ ថ្ងៃដដែល ប្រអប់ Cookie (ស្កេន `03`) ឆ្លើយ ២៤ ជួរ (អតិថិជនម្នាក់ … | L35758 |

### 2026-10-16 — Lookup Palm យឺតជាង Lookup Cookie (ម្ចាស់គម្រោងវាស់លើទូរស័ព្ទ)
L35760–35775 · `zto-upstream-timing.test.ts` · `zto-palm-server.test.ts` · `zto-palm-list.test.tsx`
| A173 | របៀប Palm មិនកម្តៅ Function (`warmZtoLookupProxyIfConfigured()` ចេញភ្លាមពេល Palm) ខណៈរបៀប Cookie … | L35768 |
| A174 | មូលហេតុនៅសល់វាស់មិនបាន ៖ `upstreamTiming` មិនរាប់ Palm · គ្មានការរាប់ការភ្ជាប់ TLS ថ្មី | L35769 |
| A175 | ម្ចាស់គម្រោងវាស់លើ preview (🩺) ៖ **Palm** ZTO ឆ្លើយមធ្យម ០.៥៨ វិ · ចុងក្រោយ ០.៦២ វិ (៣ ដង) · ភ្ជាប់ថ្មី ៣ ដង … | L35770 |
| A176 | **បញ្ជី Palm ទទេ** ៖ ZTO ផ្ញើ ៨០ ជួរ ➜ ទាញបាន ០ · «ស្កេនប្រភេទផ្សេង ៨០ ជួរ មិនរាប់» ខណៈ Cookie ទាញបាន ១៥១ | L35771 |
| A177 | **មូលហេតុល្បឿន Palm វាស់បានច្បាស់** ៖ Palm ស្កេនលើការភ្ជាប់ដែលបើករួច **០.២២ វិ** (៣) — លឿនជាង Cookie ០.៣៨ វិ … | L35772 |
| A178 | **ទុកការភ្ជាប់ Palm ៦០ វិ** (ម្ចាស់គម្រោងជ្រើស «ក») | L35773 |
| A179 | **ម្ចាស់គម្រោងវាស់ក្រោយទុកការភ្ជាប់ ៦០ វិ** ៖ Palm ZTO ឆ្លើយមធ្យម **០.៣២ វិ** · ចុងក្រោយ ០.២១ វិ (៦ ដង) … | L35774 |

### 2026-10-16 — កាតាឡុក API ZTO Palm ពី APK ដែលម្ចាស់គម្រោងផ្តល់ (ឯកសារតែប៉ុណ្ណោះ)
L35776–35784

### 2026-10-16 — Audit PR (Login ZTO Palm · [2.50.97]) ៖ ចន្លោះ identity · សោ protocol ក្នុង repo · វាល COD/DOD · checker ក្រហម ១៣
L35785–35803 · `security-guard-test` · `clear-history-claim-test`
| A163 | **ផ្លូវ Palm រំលង `ZTO_DETAIL_IDENTITY=require` និង `ZTO_DETAIL_BRANCH_PATHS`** | L35793 |
| A164 | **សោ protocol ZTO Palm (`SIGN_KEY` · `PASSWORD_KEY`) សរសេរក្នុងកូដ** (repo ចាត់ទុកជាសាធារណៈ) | L35794 |
| A165 | **COD/DOD ៖ Palm អាន `cod`/`dod` មុន `agentAmount`/`fcAmount`** (ផ្ទុយ Argus) · boolean/អវិជ្ជមាន ➜ lookup … | L35795 |
| A166 | billCode ZTO អក្សរធំ · ស្កេនអក្សរតូច ➜ 502 | L35796 |
| A167 | កូដ ZTO ដែលមិនស្គាល់ ➜ 502 ទទេ · Login `status:false` គ្រប់ហេតុ ➜ «ពាក្យសម្ងាត់ខុស» | L35797 |
| A168 | preflight Palm (APK) អាន Cookie Argus ពី Blobs (`prewarmCookieCredential`) | L35798 |
| A169 | ពេលរង់ចាំ ZTO Palm ១០ វិ. ថេរ (លើសថវិកា `ZTO_REQUEST_BUDGET_MS` · ប៊ូតុង 🧪 ១១ វិ.) | L35799 |
| A170 | App ៖ អ្នកសម្រេចពីរ (`provider` ទល់ URL `palm=1`) · ឈ្មោះគណនី Palm ក្នុង localStorage · សារ «កំពុងចូល…» ជាប់ … | L35800 |
| A171 | **checker ក្រហម ១៣ ក្នុង CI** (sandbox lookup ខ្វះ `lookupApiIsPalm` · `phone-search-swipe` បង្អួច ២០០ តួ … | L35801 |
| A172 | ព្រំដែនដែលកត់ (មិនកែ) | L35802 |

### 2026-10-16 — Audit ZTO ទាំងមូល (សំណើម្ចាស់គម្រោង) ៖ គម្រោងតែមួយ សាខាច្រើន ➜ ការអានបញ្ជីចុះហត្ថលេខារបស់សាខាមួយដោះការរង់ចាំ ៨ ថ្ងៃទូទាំងហាង (ZTO-E14 · កែ Function)
L35804–35814 · `layout-check` · `doc-scope-test` · `zto-multibranch-signed-hold.test.tsx`
| A161 |  … | L35813 |
| A162 | **Audit ZTO ៖ ផ្លូវដែលវាស់/អានហើយមិនឃើញចន្លោះថ្មី** | L35814 |

### 2026-10-16 — [2.50.96] ៖ កែតម្លៃកញ្ចប់បិទ ➜ «ចំណូលយករួច» តាមថ្ងៃ (បន្តពី A156)
L35815–35820 · `daily-collected-test` · `collected-price-day-scope.test.ts`
| A160 | **កែតម្លៃកញ្ចប់បិទ ➜ `runTransaction` លើ root `zoew_daily_collected_cod_dod` ទាំងមូល (៧ ថ្ងៃ)** | L35819 |

### 2026-10-16 — សំណើម្ចាស់គម្រោង ៖ រៀបចំ `CLAUDE.md` · `HISTORY.md` ឲ្យមានសណ្តាប់ធ្នាប់ · ការពារការសរសេរស្ទួន · សម្អាតឯកសារចាស់
L35821–35841 · `repository-file-coverage` · `doc-scope-test`

### 2026-10-16 — ជុំ 2.50.83 ➜ 2.50.94 ៖ iPhone keyboard · ZTO · 🩺 · audit សុវត្ថិភាព · Supabase ចំណាយលីនេអ៊ែរ
L35842–35871 · `license-seat-test` · `modal-keyboard-test` · `health-check-test` · `supabase-data-tools-test` · `supabase-datastore-test` · `doc-scope-test` · `security-guard-test` · `modal-keyboard-device-test` · `ios-page-field-raise.test.ts` · `zto-token-origin.test.ts` · `push-server.test.ts` · `health-no-backend.test.ts` · `zto-remind-days.test.ts` · `modal-focus-trap.test.ts`
| A135 | **iPhone ៖ ទំព័រធ្លាក់ម្តងម្កាល ក្រោយចុចកន្លែងវាយ Barcode (រាយការណ៍ម្ចាស់គម្រោងលើ 2.50.82)** | L35846 |
| A136 | **iPhone ៖ ផ្ទាំងកន្ត្រាក់ពេល keyboard លោតឡើង (2.50.82 production)** | L35847 |
| A137 | **iPhone ៖ ទំព័រធ្លាក់ក្រោយចុចកន្លែងវាយ Barcode (Sentry JAVASCRIPT-REACT-K)** | L35848 |
| A138 | **Sentry Session Replay នៅថត (ផ្ទុយច្បាប់ «Secret leaks»)** | L35849 |
| A139 |  … | L35850 |
| A140 | **iPhone ៖ ចលនាផ្ទាំងតាម keyboard (សំណើ «ios មិនអាចដាក់ចលនា រអិលដូច android បានទេឬ?»)** | L35851 |
| A141 | **preview មិនផ្ញើ Sentry** | L35852 |
| A142 | **ពិនិត្យកូដ 2.50.84 ៖ focus ពីប្រអប់វាយទៅ select · date ក្នុងផ្ទាំង iPhone** | L35853 |
| A143 | **iPhone ៖ ចុចកន្លែងវាយ Barcode ➜ ទំព័រលោតចុះ ហើយរអិលត្រឡប់ (វីដេអូ preview 2.50.85)** | L35854 |
| A144 | **preview 2.50.86 នៅតែធ្លាក់ · សំណើ «clean up · សរសេរថ្មី · ឆ្លាតវៃដូច Android»** | L35855 |
| A145 | **កញ្ចប់បិទក្នុង ZoeW តែ ZTO Palm មិនទាន់បិទ បាត់ពីរបា «ZTO មិនទាន់បិទ» ក្រោយពីរបីម៉ោង** | L35856 |
| A146 |  … | L35857 |
| A147 | **ពិនិត្យសុវត្ថិភាពក្រោយកែផ្ទាំងច្រើនដង ៖ Tab ចេញពីផ្ទាំង PIN · Activate** | L35858 |
| A148 | **🩺 App ទើបដំឡើង ៖ ប្រាប់តែផ្លូវភ្ជាប់ Firebase ទោះ App គាំទ្រ Server ២ (សំណើម្ចាស់គម្រោង)** | L35859 |
| A149 | **token គណនីហាងទៅ host ណាក៏បាន ដែលផ្លូវដូច Function ZTO (audit សុវត្ថិភាព)** | L35860 |
| A150 | **License ៖ record មិនចងនឹងហត្ថលេខា · អានកៅអីមិនបាន = online ល្អ (audit សុវត្ថិភាព)** | L35861 |
| A151 | **Push ៖ sub កំព្រាក្រោយ index រវល់ ➜ ពេញពិដានគ្រប់ហាង (audit សុវត្ថិភាព)** | L35862 |
| A152 | **CI ៖ keystore ផលិតកម្មអាចប៉ះពី branch ណាក៏បាន (audit សុវត្ថិភាព · តាមការកំណត់)** | L35863 |
| A153 | **ប្រវត្តិ git ៖ លេខទូរស័ព្ទដែលមើលទៅពិត (audit សុវត្ថិភាព)** | L35864 |
| A154 | **Supabase ៖ ការផ្ទៀងផ្ទាត់ rules ចំណាយការ៉េ ➜ DoS ឆ្លងហាង (audit សុវត្ថិភាព)** | L35865 |
| A155 | **ចំណុចតូច/ការណែនាំ (audit សុវត្ថិភាព)** | L35866 |
| A156 | **Supabase ៖ ចំណាយការ៉េក្នុង `zoe_apply` · rules (A154 ពិនិត្យលម្អិត)** | L35867 |
| A157 |  … | L35868 |
| A158 | **mutation របស់ `supabase-datastore-test` អាចធ្លាក់លើកូដស្លាប់** | L35869 |
| A159 |  … | L35870 |

### 2026-10-15 — សំណើម្ចាស់គម្រោងលើ 2.50.81 (`1529f3e`) ៖ ពិនិត្យការវាស់ keyboard ស្វ័យប្រវត្តិ · iOS ទាញទំព័រម្តងម្កាលក្នុង tab ស្កេន
L35872–35883
| A128 | **ពង្រីក (pinch zoom) ➜ App យល់ថាមាន keyboard** | L35876 |
| A129 | **iOS ៖ ចុចកន្លែងវាយ Barcode ទំព័រធ្លាក់ម្តងម្កាល (គ្រប់របៀប)** | L35877 |
| A130 | **ការចាំ keyboard ៖ ចំណុចផ្សេងទៀតដែលពិនិត្យ** | L35878 |
| A131 | **Android ៖ ផ្ទាំង keyboard លេខកន្ត្រាក់ (លោតឡើង ហើយត្រឡប់ចុះ)** | L35879 |
| A132 | **Android ៖ ការចាំ keyboard កត់កម្ពស់ចាស់** | L35880 |
| A133 | **ទូរស័ព្ទបង្វិលផ្តេក (សំណើម្ចាស់គម្រោង ៖ ទូរស័ព្ទមិនផ្តេក · tablet ផ្តេកបាន)** | L35881 |
| A134 | **ផ្ទាំងលោតភ្លាមតាម keyboard (សំណើម្ចាស់គម្រោង ៖ ថែមចលនា App ទាំងមូល)** | L35882 |

### 2026-10-15 — សំណើម្ចាស់គម្រោងលើ 2.50.81 (`b86ed08`) ៖ «ផ្ទៀងផ្ទាត់ការងារ និង តេស្តឡើងវិញ app ទាំងមូល»
L35884–35898

### 2026-10-15 — សំណើម្ចាស់គម្រោងលើ 2.50.81 (`8d66650`) ៖ តេស្តលំហូរប្រើប្រាស់ប្រចាំថ្ងៃ គ្រប់ទំហំអេក្រង់ គ្រប់ឧបករណ៍
L35899–35916 · `layout-check`
| A124 | **Android ផ្តេក 780×360 ៖ «📋 បញ្ចូលច្រើន» នៅក្រោមរបា Tab** | L35912 |
| A125 | **Tablet ៖ ចុច «✅ បិទ» ភ្លាមក្រោយចេញពីស្វែងរក ➜ បិទជួរផ្សេង** | L35913 |
| A126 | **ការវាយលឿន ↔ ម៉ាស៊ីនស្កេន ក្នុងផ្ទាំងលេខទូរស័ព្ទ** | L35914 |
| A127 | **កុំព្យូទ័រ ៖ «🖼️ រក្សាទុកជារូបភាព» ➜ «❌ រក្សាទុករូបភាពស្លាកមិនបាន»** (រាយការណ៍ម្ចាស់គម្រោង) | L35915 |

### 2026-10-15 — វីដេអូ Chrome Android លើ deploy preview 320 · ម៉ាស៊ីនស្កេន Bluetooth/USB ស្វ័យប្រវត្តិ · ការស្កេនពេលផ្ទាំងបើក ➜ ជួរ
L35917–35932 · `layout-check` · `repository-file-coverage` · `modal-keyboard-device-test` · `user-guide-test` · `zto-lock.test.ts` · `scanner-modal-queue.test.tsx`
| A117 | **Chrome Android ៖ ចុចកន្លែងវាយ Barcode (របៀបដក) ➜ ទំព័រ និង navbar រំកិលឡើង ~១៨០px ហើយនៅ** | L35925 |
| A118 | **Chrome Android ៖ ទំព័ររំកិលរួច ➜ ចុចស្វែងរកបញ្ជីកញ្ចប់ ➜ ឃើញតែ «📭» ៣ វិ.** | L35926 |
| A119 | **ម៉ាស៊ីនស្កេន Bluetooth/USB** (សំណើម្ចាស់គម្រោង) | L35927 |
| A120 | **ការផ្ទៀងផ្ទាត់ឡើងវិញ** (សំណើម្ចាស់គម្រោង ៖ «សូមផ្ទៀងផ្ទាត់ការងារឡើងវិញ ក្រែងមានចន្លោះ») | L35928 |
| A121 | **ការស្កេនពេលផ្ទាំងលេខទូរស័ព្ទបើក ↔ Auto save ពី lookup** (សំណើម្ចាស់គម្រោង ៖ «ពិនិត្យផ្លូវ Auto save … | L35929 |
| A122 | **Fast Mode ៖ ម៉ាស៊ីនស្កេនគ្មាន Enter/Tab · COD/DOD ធំខុសធម្មតា** (សំណើម្ចាស់គម្រោង ៖ «ដែលអ្នកថា Fast mode … | L35930 |
| A123 | **Lookup Auto save ↔ មនុស្សកំពុងវាយ (`auto-lookup.ts` ក្នុងសោ ZTO)** (សំណើម្ចាស់គម្រោង ៖ «ត្រូវការកែ … | L35931 |

### 2026-10-15 — វីដេអូម្ចាស់គម្រោងលើ 2.50.80 ៖ iPhone របៀបស្កេនដក ទំព័រធ្លាក់ · Android ស្វែងរក Locker កន្ត្រាក់
L35933–35943
| A114 | **iPhone ៖ របៀបស្កេនដក ➜ ចុចកន្លែងវាយ ➜ ទំព័រ និង navbar ធ្លាក់ ~៩០pt ហើយត្រឡប់** (របៀបកញ្ចប់ ✅) | L35940 |
| A115 | **Android ៖ ចុចប្រអប់ស្វែងរក Locker ➜ ទំព័រកន្ត្រាក់ឡើងលើ** | L35941 |
| A116 | **ហេតុអ្វីតម្លៃ keyboard ដែលវាស់មិនបានជួយក្នុងវីដេអូ** (សំណើម្ចាស់គម្រោង ៖ «ឆ្លាតវៃវាស់ keyboard ដោយខ្លួនឯង») | L35942 |

### 2026-10-15 — វីដេអូម្ចាស់គម្រោងលើ 2.50.79 ៖ APK ប្រអប់នៅញ៉ាក់ · iPhone ចុចកន្លែងវាយ Barcode ទំព័រធ្លាក់ · បញ្ជី Locker ធ្លាក់
L35944–35955 · `state-hygiene`
| A110 | **APK ៖ ប្រអប់លោតឡើងហើយត្រឡប់ពេល keyboard លោតចប់** | L35951 |
| A111 | **iPhone ៖ ចុចកន្លែងវាយ Barcode ➜ ទំព័រធ្លាក់ហើយរអិលត្រឡប់** | L35952 |
| A112 | **ស្វែងរក «📍 បញ្ជីទីតាំង Locker» ឡើង ➜ ចុច «ទីតាំងទាំងអស់» ➜ បញ្ជីធ្លាក់** (រាយការណ៍ម្ចាស់គម្រោង iPhone) | L35953 |
| A113 | **CI លើ PR #319 ៖ ផ្នែក 3/4 ក្រហម** | L35954 |

### 2026-10-15 — វីដេអូម្ចាស់គម្រោងលើ 2.50.78 ៖ ប្តូរ Paper size ➜ ក្រដាសស · APK ប្រអប់កន្ត្រាក់ ២ ដង · iPhone «បញ្ចូលច្រើន» ទំព័រធ្លាក់មួយភ្លែត
L35956–35971 · `code-duplication-test` · `modal-keyboard-test` · `state-hygiene` · `doc-scope-test` · `modal-keyboard-device-test`
| A102 | **បោះពុម្ព ៖ ប្តូរ Paper size ➜ «Page 1 of 1» ស** | L35963 |
| A103 | **APK ៖ ប្រអប់ផ្លាស់ទី ២ ដងពេល keyboard លោត** | L35964 |
| A106 | **បោះពុម្ពស្លាកមិនឆ្លាតវៃ ៖ ទំហំ CSS បង្ខំ** (សំណើ ៖ «អាចឆ្លាស់គ្រប់ប្រភេទក្រដាស») | L35965 |
| A107 | **NIIMBOT B1 ៖ បោះពុម្ពតាម App NIIMBOT ប៉ុណ្ណោះ** (Bluetooth · ទទឹង ២០–៥០mm · 203dpi) | L35966 |
| A105 | **ស្លាក ៖ ក្រដាស A5 + ប្លង់ A4 ៣ ជួរឈរ ➜ លេខ Barcode ហួសស្លាក** (ការវាស់គ្រប់ទំហំក្រដាសតាមសំណើ) | L35967 |
| A108 | **CI លើ PR #318 ៖ ផ្នែកក្រហម** | L35968 |
| A109 | **ម្ចាស់គម្រោង ៖ «checker ទាំងអស់នៅនិយាយ ZoeW/app.js»** | L35969 |
| A104 | **iPhone ៖ «បញ្ចូលច្រើន» ➜ ចុចកន្លែងវាយ ➜ ទំព័រធ្លាក់ ១៣០pt ហើយលោតត្រឡប់** | L35970 |

### 2026-10-15 — សំណើម្ចាស់គម្រោងលើ 2.50.77 ៖ តេស្ត App ទាំងមូលតាមការប្រើប្រចាំថ្ងៃ គ្រប់ទំហំ ធៀបស្តង់ដារ App ទូទៅ
L35972–35988 · `layout-check`
| A96 | **CSS ស្លាកបោះពុម្ពជ្រាបចូលក្រឡាស្ថិតិ** | L35982 |
| A97 | **ស្លាកបោះពុម្ពកាត់លុយ · បំបែកលេខ · លើសក្រដាស** | L35983 |
| A98 | **toast ជាន់របា Tab** | L35984 |
| A99 | **«៛» ធ្លាក់ម្នាក់ឯង** | L35985 |
| A100 | **ប្រអប់ស្កេន ៖ Enter គ្មានប្រសិទ្ធភាព · ✖ តូច** | L35986 |
| A101 | **ផ្ទៃចុច ☰ ៤៤px ➜ PTR លើ APK ស្លាប់** (CI លើ `bc32e1f` ៖ shard ៣/៤) | L35987 |

### 2026-10-15 — រាយការណ៍ម្ចាស់គម្រោងលើ 2.50.76 ៖ «បញ្ចូលច្រើន» + keyboard ➜ ទំព័ររអិលឡើង navbar បាត់ · វាស់គ្រប់ទំហំ រួម tablet
L35989–35998 · `modal-keyboard-test`
| A95 | **ទំព័រខាងក្រោយរអិលឡើងពេល keyboard បើកក្នុងប្រអប់ · ទូរស័ព្ទផ្តេក Sheet import** | L35997 |

### 2026-10-15 — រូបថត iPhone ម្ចាស់គម្រោងលើ 2.50.75 ៖ ប៊ូតុង PIN · ចំណងជើង «បញ្ចូលច្រើន» ត្រូវកាត់
L35999–36007 · `modal-keyboard-test`
| A94 | **ប្រអប់ខ្លីត្រូវកាត់ · ប្រអប់វែងមិនប្រើផ្ទៃពីលើ** | L36006 |

### 2026-10-15 — សំណើម្ចាស់គម្រោង ៖ CI PR #317 ធ្លាក់ · ផ្ទៀងផ្ទាត់ការងារក្នុង PR ឡើងវិញ (ចន្លោះ · មុខងារខុសស្តង់ដារ)
L36008–36018 · `code-duplication-test` · `modal-keyboard-test` · `zoew-suite-test` · `function-surface-test`
| A91 | **CI ៣ ផ្នែកធ្លាក់** | L36015 |
| A92 | **toast នៅក្រោយ keyboard (iPhone · Android Chrome)** | L36016 |
| A93 | **សម្មតិកម្មដែលវាស់ហើយបដិសេធ** | L36017 |

### 2026-10-15 — រាយការណ៍ម្ចាស់គម្រោង ៖ ផ្ទៃពីលើ keyboard ពណ៌ពីរ (ទើសភ្នែក) · តេស្តសុវត្ថិភាពម្តងទៀត
L36019–36026 · `modal-keyboard-test`
| A90 | **ផ្ទៃក្រោយ keyboard ថ្លា ពណ៌ច្រើន · ផ្ទាំងចាក់សោ App ក្រោម keyboard** | L36025 |

### 2026-10-15 — សំណើម្ចាស់គម្រោងលើ 2.50.72 ៖ ប្រអប់វែងផុតអេក្រង់ · ពីលើ keyboard ពណ៌ពីរ · តេស្តសុវត្ថិភាព PIN/Login
L36027–36036 · `modal-keyboard-test` · `pin-prompt-test`
| A88 |  … | L36034 |
| A89 | **ផ្លូវរំលង PIN/Login ដែលអ្នកប្រើធ្វើបាន** | L36035 |

### 2026-10-15 — វីដេអូម្ចាស់គម្រោងលើ 2.50.71 ៖ ប្រអប់ + keyboard ➜ អូសផ្ទៃខាងក្រោយ ➜ ញ៉ាក់
L36037–36044 · `gesture-test` · `ios-keyboard-pan.test.ts`
| A87 | **ប្រអប់ + keyboard ➜ អូសផ្ទៃខាងក្រោយ ➜ ទំព័រ + ប្រអប់រំកិល ហើយលោតត្រឡប់** | L36043 |

### 2026-10-14 — សំណើម្ចាស់គម្រោង ៖ ប្រអប់ដែលមានកន្លែងវាយ ត្រូវ keyboard បាំង
L36045–36052 · `modal-keyboard-test`
| A86 | **ប្រអប់ដែលមានកន្លែងវាយ ៖ keyboard បាំងកាត ឬកន្លែងវាយ** | L36051 |

### 2026-10-14 — រាយការណ៍ម្ចាស់គម្រោង ៖ មានតែការអូសក្នុងប្រអប់វាយលេខស្វែងរកដែលរំកិលទំព័រ (iPhone)
L36053–36061 · `gesture-test` · `ios-keyboard-pan.test.ts`
| A85 | **keyboard បើក ➜ អូសឡើងចុះក្នុងប្រអប់វាយលេខស្វែងរក ➜ ទំព័រ + navbar រំកិល** | L36060 |

### 2026-10-14 — ការផ្ទៀងផ្ទាត់ PR #317 ឡើងវិញ (សំណើម្ចាស់គម្រោង) ៖ keyboard បើក · បញ្ជីលេខដែលស្នើ · ការដោះ snap ភ្លាម
L36062–36073 · `gesture-test`
| A83 | **keyboard បើក ➜ អូសលើបញ្ជីលេខដែលស្នើ ➜ ទំព័ររំកិល** | L36070 |
| A84 | **ការដោះ snap ភ្លាមក្នុង `settleIOSSearchPullDown()` ([2.50.68]) នៅតែលុប snap state?** | L36071 |

### 2026-10-14 — វីដេអូម្ចាស់គម្រោងលើ 2.50.67 ៖ iPhone keyboard បើក ទំព័ររំកិល · ប្រអប់ស្វែងរកលិចពាក់កណ្តាលក្រោយបិទ keyboard
L36074–36084 · `gesture-test` · `ios-search-resnap.test.tsx`
| A81 | **iPhone PWA ៖ keyboard បើក ➜ ទំព័រ + navbar រំកិល** | L36082 |
| A82 | **iPhone PWA ៖ បិទ keyboard ហើយអូស ➜ ប្រអប់ស្វែងរកលិចពាក់កណ្តាល** (រូបថត ៖ កាតបញ្ជីនៅ ~៤៨pt ក្រោមទីតាំង snap … | L36083 |

### 2026-10-14 — វីដេអូម្ចាស់គម្រោងលើ PR #317 ៖ iPhone PTR នៅពិបាក · ប្រអប់ស្វែងរកនៅលាក់ពេលបិទ keyboard ➜ ប្រភព WebKit ពិត
L36085–36096 · `gesture-test` · `ios-search-resnap.test.tsx`
| A79 | **iPhone PWA ៖ PTR ម្តងកេះម្តងអត់** (ម្ចាស់គម្រោង ៖ «PTR នៅតែពិបាក» ក្រោយ switch haptic ដកចេញ · A77 … | L36094 |
| A80 | **iPhone PWA ៖ បិទ keyboard ➜ ប្រអប់ស្វែងរកនៅលាក់ ~១ វិ.** (ការកែ A78 មិនដើរ) | L36095 |

### 2026-10-14 — វីដេអូម្ចាស់គម្រោង ៖ iPhone PWA ស្វែងរកលេខពេល keyboard បើក ➜ ទំព័ររំកិលតាមម្រាមដៃ ហើយលោតត្រឡប់ ➜ [2.50.65]
L36097–36107 · `ios-keyboard-pan.test.ts` · `ios-search-pulldown.test.ts`
| A76 | **iPhone PWA ៖ អូសលើកាតបញ្ជីខណៈស្វែងរកលេខ ➜ ទំព័រទាំងមូលរំកិលឡើង ហើយលោតត្រឡប់** (ម្ចាស់គម្រោង ៖ «ចលនា scroll … | L36104 |
| A77 | **iPhone PWA ៖ PTR អត់ញ័រ** (ម្ចាស់គម្រោង) | L36105 |
| A78 | **iPhone PWA ៖ បិទ keyboard ក្រោយស្វែងរក ➜ ប្រអប់ស្វែងរកលាក់ក្រោម navbar** (ម្ចាស់គម្រោង ៖ «scroll ទៅលាក់ … | L36106 |

### 2026-10-14 — Deep audit ជុំទី ៤ ៖ toast ↔ ដំណាក់កាលការសរសេរ · Supabase replay មិនចូលដំណាក់កាល · 🧠 ការណែនាំ · ZoeW 2.50.64
L36108–36120 · `css-classes` · `health-check-test` · `google-sheets-cache-test` · `version-bump-scope` · `repository-file-coverage` · `doc-scope-test` · `security-guard-test` · `revenue-fuzz-test`

### 2026-10-14 — Deep audit ជុំទី ៣ ៖ ឧបករណ៍ ២ ពិតលើ emulator · ledger replay បញ្ចប់ពាក់កណ្តាលប្រតិបត្តិការ · ZoeW 2.50.62
L36121–36132 · `clear-history-claim-test` · `emu/money-multidevice-emu-test` · `ledger-replay-companion.test.ts` · `supabase-ledger-replay-companion.test.ts`

### 2026-10-13 — CI ធ្លាក់លើ `a5e2f89` (ផ្នែក 2/4) ៖ `shop-device-note.test.ts` រង់ចាំ fake ms ថេរ ខណៈ SHA-256 ពិតដើរលើ thread pool · គ្មាន bump
L36133–36141 · `shop-device-note.test.ts`

### 2026-10-13 — Deep audit PR #313 ឡើងវិញ (probe ពិត · មិនទុកចិត្ត checker) · ZoeW 2.50.60
L36142–36164 · `secret-hygiene` · `repository-file-coverage`

### 2026-10-13 — Connection architecture ទាំង ៦ ចំណុច · ZoeW 2.50.59
L36165–36178 · `connection-recovery-test`

### 2026-10-12 — Audit race/login/network ក្រោយ merge PR #312 · ZoeW 2.50.58
L36179–36196 · `connection-recovery-test` · `firebase-auth-write-ownership.test.ts` · `supabase-auth-write-ownership.test.ts`

### 2026-10-12 — PR #312៖ Deep audit ឡើងវិញ និងកែចន្លោះក្នុង checker
L36197–36210 · `money-reality-check` · `money-reality-test` · `redact-dump` · `money-core`

### 2026-10-12 — CLI braces backport តាមសំណើម្ចាស់គម្រោង
L36211–36221 · `firebase-provision-test` · `keygen-supabase-admin-test`

### 2026-10-12 — Deep audit ទាំង Project និង Supabase Lookup
L36222–36247 · `dependency-security-test` · `sw-revalidation-timeout.test.ts` · `shop-bound-settings.test.ts` · `setup-lookup.test.tsx`

### 2026-10-10 — Deep audit ៥ (សំណើម្ចាស់គម្រោង ៖ «deep audit Network, Race, duplicate listener, sw, firebase, supabase, money, ច្បាប់លុប ដក, zto, Cookie … កុំជឿជាក់លើ checker ក្រែង checker បៃតងក្លែងក្លាយ» · «commit ចូល PR#309» · គ្មាន agent) ➜ [2.50.53]
L36248–36344 · `zto-list-sync-test` · `ui-flow-test` · `locker-claim-guard-test` · `repository-file-coverage` · `policy-test` · `doc-scope-test` · `license-clock-rollback-test` · `emu/crud-rules-flow` · `cleanup-foreign-slot.test.ts` · `clear-history-foreign-slot.test.ts` · `merge-into-deleted-item.test.ts` · `cleanup-resume-session.test.ts` · `session-switch-fuzz.test.ts` · `cleanup-deduct-order.test.ts`

### 2026-10-09 — Deep audit ៤ (សំណើម្ចាស់គម្រោង ៖ «deep audit Network, Race, duplicate listener, sw, firebase, supabase, money, ច្បាប់លុប ដក, zto, Cookie … កុំជឿជាក់លើ checker ក្រែង checker បៃតងក្លែងក្លាយ») ➜ [2.50.52]
L36345–36446 · `late-commit-test` · `zto-list-sync-test` · `shared-fns` · `sw-install-integrity-test` · `sdk-offline-boot-test` · `connection-recovery-test` · `restore-marker-hygiene-test` · `function-surface-test` · `partial-pickup-cleanup-test` · `cleanup-clock-guard-test` · `stale-clear-claim-test` · `zto-cookie-store-test` · `cleanup-interrupt-atomicity-test` · `tx-outcome-test` · `emu/crud-rules-flow` · `push-server.test.ts`

### 2026-10-09 — ចលនាតាមវីដេអូ និងរូប emoji ➜ [2.50.51]
L36447–36454 · `phone-suggest-test`

### 2026-10-09 — Deep audit security (សំណើម្ចាស់គម្រោង ៖ «deep audit security ការពារ និងពង្រឹង និង leak secret» · «អ្នកយាមសម្រាប់ security គ្រប់ផ្នែក») ➜ [2.50.50]
L36455–36480 · `csp-lazy-resource-test` · `sentry-load-race-test` · `security-guard-test`

### 2026-10-09 — ហាង Supabase KC-15 ៖ ការដកផុតកំណត់ត្រូវកាត់ពាក់កណ្តាល ➜ Task #16 «សោដកក្នុង ledger» ➜ [2.50.49]
L36481–36517 · `zto-network-boundaries-test` · `money-guardian-test` · `connection-recovery-test` · `returned-trash-retention-test` · `zoew-suite-test` · `write-stall-guard-test` · `emu/crud-rules-flow` · `cleanup-ledger-key.test.ts`

### 2026-10-09 — វីដេអូម្ចាស់គម្រោង ៖ ប្រអប់ស្នើលេខ · keyboard · សារទទេទំព័រស្កេន ➜ [2.50.48]
L36518–36531 · `panel-snap-ownership-test` · `panel-motion-test` · `doc-scope-test` · `layout-thrash`
| A72 | **ប្រអប់ស្នើលេខនៅទីតាំងចាស់ ហើយលោតតាមក្រោយ** (ទាំង ៣) | L36525 |
| A73 | **«keyboard ដូច glitch»** | L36526 |
| A74 | **iPhone ៖ ចលនាស្វែងរកមើលទៅលោត** | L36527 |
| A75 | **ទំព័រស្កេន ៖ ប្រអប់កញ្ចប់ «ឡើងមកឈរពីលើ keyboard តាមក្រោយ»** | L36528 |

### 2026-10-08 — Deep audit ៣ (សំណើម្ចាស់គម្រោង ៖ «deep audit គ្រប់ជ្រុងជ្រោយ មុនប្រកាសឲ្យប្រើជាផ្លូវការ») ➜ [2.50.46]
L36532–36576 · `hang-guard` · `lookup-freshness-test` · `health-check-test` · `lookup-prefetch-test` · `checker-coverage` · `sw-backend-chunk-test` · `phone-search-swipe-test` · `sw-cache-failure-test` · `zto-proxy-test` · `function-surface-test` · `lookup-burst-test` · `doc-scope-test` · `lookup-failure-identity-test` · `phone-suggest-test` · `exit-code-integrity` · `clock-hygiene` · `sw-revalidation-timeout.test.ts` · `zto-detail-identity.test.ts`
| A49 | **Supabase ៖ CAS ចម្លើយបាត់ ➜ ផ្ញើវិញក្រោយ `zoe_ops` purge ➜ `not-applied` ខុស ➜ ledger កាត់ ២ ដង** (Handoff … | L36539 |
| A50 | **SW ទ្វារ miss ដាក់ចម្លើយ SPA fallback (HTML) ក្រោម key chunk** (Handoff «SW miss-door») | L36540 |
| A51 | **ចុចស្វែងរកលេខ ➜ ផ្ទាំងលោតភ្លាម** (រាយការណ៍ម្ចាស់គម្រោង ៖ «ចលនាអត់ smooth · keyboard លោតមកក៏មិនសូវរលូន») | L36541 |
| A52 | **ទំព័រស្កេន ៖ ប្រអប់ស្វែងរកនៅក្រោម ➜ keyboard គ្របលទ្ធផល** (សំណើម្ចាស់គម្រោង) | L36542 |
| A53 | **🔔 គ្មានវិធីសួរកំណែថ្មីភ្លាម** (សំណើម្ចាស់គម្រោង) | L36543 |
| A54 | **`history-window-check` keyboard ធ្លាក់ក្រោមបន្ទុក run-all** (`zoew-suite` FAIL ក្នុង run-all មុនកែ ២០០/២០២) | L36544 |
| A55 | **ហាង Firebase (Spark ១០ GB/ខែ) ៖ egress ពេលអតិថិជនមមាញឹក** (Handoff ៦ក · គ្មានកូដ) | L36545 |
| A56 | **License Project តែមួយ ៖ egress ដំណឹងអ្នកលក់** (Handoff ៦ខ) | L36546 |
| A57 | **Netlify Functions ៖ ZTO Palm** (Handoff ៦គ) | L36547 |
| A58 | **Supabase Project តែមួយ** (Handoff ៦ឃ) | L36548 |
| A59 | **Push cron · `ZTO_PROXY_KEY`** (Handoff ៦ង · ៦ច) | L36549 |
| A60 |  … | L36550 |
| A61 | **Supabase ៖ បង្អួច `SB_OP_REPLAY_SAFE_MS` វាស់តាមនាឡិកាឧបករណ៍** (workflow ពិនិត្យ diff 2.50.46 … | L36551 |
| A62 | **🔔 «🔄 ពិនិត្យកំណែថ្មី» ✅ ពេល feed កំណែទាញមិនបាន តែដំណឹងអ្នកលក់ឆ្លើយ** (confirmed) … | L36552 |
| A63 |  … | L36553 |
| A64 | **ទំព័រស្កេន ៖ flag «focus ជាអ្នកបង្រួម» ចាស់ · ប្រអប់ Locker លាក់មានអក្សរ ➜ បើកវិញខុស/មិនបើក** (confirmed … | L36554 |
| A65 | **SW ៖ ពាក់កណ្តាល revalidate នៃ `responseFitsKey()` គ្មានអ្នកយាម** (confirmed) | L36555 |
| A66 | **iPhone PWA ៖ FLIP ចាប់ផ្តើមមុន `focus()` ➜ ប្រអប់គូរនៅទីតាំងចាស់ពេល focus** (uncertain · តំបន់ហាម) | L36556 |
| A67 |  … | L36557 |
| A68 | **`ZTO_PROXY_KEY` តែមួយគ្រប់ហាង ៖ `/detail` មិនចងគណនី/សាខា** (Handoff ៦ច · A59 ➜ ម្ចាស់គម្រោង ៖ «ធ្វើ ២ ៣ ៤ … | L36558 |
| A69 | **run-all STRICT ពេញលើ b3c420c ([2.50.47]) ៖ ធ្លាក់ ៦ · ជោគជ័យ ១៩៦ · មួយផ្នែក ០ · រំលង ០** | L36559 |
| A70 | **Claude ២ ៖ ផ្ទៀងឯករាជ្យ 651cb0d (session ផ្សេង · read-only · ម្ចាស់គម្រោងស្នើ)** | L36560 |
| A71 |  … | L36561 |

### 2026-10-08 — iPhone PWA ៖ ចុចស្វែងរកលេខ navbar ធ្លាក់ ហើយរអិលឡើង · iOS 26 បង្ហាញ 18.7 ➜ [2.50.45]
L36577–36583 · `state-hygiene`
| A47 | **iPhone PWA ៖ ចុចស្វែងរកលេខ ➜ navbar «រមូរពីក្រោមឡើងលើ»** (វីដេអូ VID_20261008_210711 · iOS 26.5 · ក្រោយ … | L36581 |
| A48 | **iPhone iOS 26.5 បង្ហាញ «iOS 18.7»** (រាយការណ៍ម្ចាស់គម្រោង) | L36582 |

### 2026-10-08 — ស្គាល់ model · serial ទូរស័ព្ទ ➜ [2.50.44]
L36584–36589 · `periodic-network-guard-test` · `css-classes` · `function-surface-test` · `doc-scope-test` · `keylist-consistency-test`
| A46 | **ស្គាល់ model · serial ទូរស័ព្ទ** (សំណើម្ចាស់គម្រោង · ការសម្រេច ៖ ☰ · 🩺 + ZoeKeyGen · Android ID / ID App) | L36588 |

### 2026-10-08 — APK ៖ ទាញក្នុង App · ប៊ូតុងតែពេល Release ពិតមាន ➜ [2.50.43]
L36590–36595 · `state-hygiene` · `doc-scope-test` · `clock-hygiene`
| A45 | **APK ៖ link ក្រៅ App គ្មានផ្ទាំងដំឡើង · ប៊ូតុងមុន Release ➜ 404** (សំណើ · រាយការណ៍ម្ចាស់គម្រោង · Release … | L36594 |

### 2026-10-08 — iPhone PWA ៖ ស្វែងរកលេខលោតទំព័រ ➜ [2.50.42]
L36596–36601
| A44 | **iPhone PWA ៖ ស្វែងរកលេខ ➜ «⋯» ➜ ស្វែងរក ➜ ទំព័រលោត** (វីដេអូ IMG_1101) | L36600 |

### 2026-10-08 — Password manager · Private Key ចម្លង ➜ [2.50.41]
L36602–36607 · `layout-check`
| A43 | **Password manager · Private Key ចម្លង** (សំណើម្ចាស់គម្រោង) | L36606 |

### 2026-10-08 — ក្រយៅដៃ web លើ Android ➜ [2.50.40]
L36608–36613
| A42 | **Android PWA ៖ ក្រយៅដៃ «មិនគាំទ្រ PRF» ក្លែងក្លាយ** (រូបពីម្ចាស់គម្រោង) | L36612 |

### 2026-10-08 — សំណើម្ចាស់គម្រោង ៖ 🔔 ក្រុមពន្លា ➜ [2.50.39]
L36614–36622 · `layout-check`
| A41 | **🔔 ក្រុមពន្លា** (សំណើម្ចាស់គម្រោង) · «ថ្មី» 📤 លើស ៦០ ជួរ | L36618 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ០ (ឯកសារ · គ្មាន bump)
L36623–36634 · `doc-scope-test`
| A35 | **DOCS-1** Handoff និយាយ «មិនទាន់ merge» ខុស | L36627 |
| A36 | **DOCS-2** លិបិក្រម 🔎 | L36628 |
| A37 | **DOCS-4** បញ្ជី README (ច្បាប់ ៩) · «Other dirs» | L36629 |
| A38 | **DOCS-5** `docs/zoew/MIGRATION.md` | L36630 |
| A39 | **DOCS-6** ច្បាប់ `planPickupLedgerRepair()` | L36631 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ១៥ (UI · NATIVE) ➜ [2.50.34]–[2.50.38]
L36635–36644 · `layout-check`
| A31 | **UI-1** scanner ដៃបាត់ focus ក្រោយ Escape | L36639 |
| A32 | **UI-2** ប្រអប់ចូលនៅក្រោម ☰ | L36640 |
| A33 | **UI-3 · UI-4 · UI-5/6 · UI-7** | L36641 |
| A34 | **NATIVE-1 · 3 · 7 · 8** (+ NATIVE-4 វាស់) | L36642 |
| A40 | **សំណើម្ចាស់គម្រោង** ៖ link APK · 🔔 ធំលើកុំព្យូទ័រ | L36643 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ១៤ (SCALE-2..7) ➜ [2.50.30]–[2.50.33]
L36645–36670 · `app-lock-test` · `connection-recovery-test` · `layout-check` · `money-core` · `emu/crud-rules-flow`
| A26 | **SCALE-2** ការសម្អាតច្រើនរយកញ្ចប់រារាំង main thread | L36649 |
| A27 | **SCALE-3** `notify()` Supabase serialize គ្រប់ root រាល់ការហៅ | L36650 |
| A28 | **SCALE-6** flush registry O(key × barcode) | L36651 |
| A29 | **SCALE-7** `Intl.DateTimeFormat` ថ្មីរាល់ការហៅ | L36652 |
| A30 | **SCALE-4** ធុងសំរាម ៣០ ថ្ងៃ (fixture ៨៥០០) | L36653 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ១៣ (SUPABASE-1 · SUPABASE-6) ➜ [2.50.28]–[2.50.29]
L36671–36680
| A24 | **SUPABASE-1** ចាកចេញ/ចូលគណនីផ្សេងមិនទៅដល់ផ្ទាំងផ្សេង | L36675 |
| A25 | **SUPABASE-6** `update()` > ៥០០ ផ្លូវមិន atomic | L36676 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ១២ (NETWORK-1 · SENTRY-2) ➜ [2.50.26]–[2.50.27]
L36681–36693 · `sdk-offline-boot-test` · `connection-recovery-test` · `monotonic-gate-test` · `scan-engine-test`
| A22 | **NETWORK-1** ពិដានផ្ទុក SDK ឡើងវិញអស់ ➜ ការស្តារឥតប្រយោជន៍ · toast «កំពុងព្យាយាម» | L36685 |
| A23 | **SENTRY-2** WASM ផ្ទុកមិនបានម្តង ➜ ស្កេនស្លាប់រហូត | L36686 |

### 2026-10-08 — Deep audit ២ ៖ D7 (ដកឧបករណ៍ parity ធៀប ZoeW vanilla · ការសម្រេចម្ចាស់គម្រោង ៖ អនុញ្ញាត · PR ដាច់ · គ្មាន bump)
L36694–36705 · `money-guardian-test` · `app-lock-test` · `version-bump-scope` · `layout-check` · `doc-scope-test` · `revenue-fuzz-test` · `emu/app-writes-rules-test` · `forbidden-zone-lock.test.ts`
| A20 | **D7** ឧបករណ៍ parity ទាញ ZoeW vanilla ពីប្រវត្តិ git (`fetch-original.sh`) ហើយប្រៀប ៖ កាតាឡុក … | L36698 |
| A21 | **`version-bump-scope`** រាប់ការកែ `scripts` ក្នុង `ZoeW/package.json` ជាកូដ ship | L36699 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ១០–១១ (SECURITY-1 · ZTO-4 · ការសម្រេចម្ចាស់គម្រោង) ➜ [2.50.24]–[2.50.25]
L36706–36716 · `app-lock-test` · `secret-hygiene` · `concurrent-scan-test`
| A18 | **SECURITY-1** biometric `device` ទុក `wrapKey` ក្បែរ `wrapped` | L36710 |
| A19 | **ZTO-4** ជួរ born-closed មិនបញ្ចូលគ្នា (`!bornClosed`) | L36711 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ៩ (SECURITY-2 · SENTRY-3) ➜ [2.50.23]
L36717–36725
| A16 | **SECURITY-2** `SECRET_KEY_PATTERN` ខ្វះ `auth` · `wrap_key` · `wrapped` · `p256dh` | L36721 |
| A17 | **SENTRY-3** `ZoeErrors.init()` គ្មាន release · វាល Error (`txOutcome` …) មិនទៅ Sentry | L36722 |

### 2026-10-08 — Deep audit ២ ៖ MONEY-4 (ring `ops` ក្នុង ledger · PR ដាច់) ➜ [2.50.22]
L36726–36745 · `tx-outcome-test`
| A15 | **MONEY-4** `unknown` ដែលអានបាន (ឧបករណ៍ផ្សេងសរសេរចន្លោះ commit និងការអាន REST) ➜ `ledgerRejectionVerdict()` … | L36730 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ៦–៨ (SENTRY-1 · ZTO-1 · ZTO-2 · សំណើម្ចាស់គម្រោង) ➜ [2.50.19]–[2.50.21]
L36746–36759 · `zto-list-sync-test` · `code-duplication-test` · `notifications.test.tsx`
| A12 | **SENTRY-1** patch ជាប់គាំង ➜ revert ខណៈ transaction នៅរស់ | L36750 |
| A13 | **ZTO-1** ការអានបញ្ជីចុះហត្ថលេខារំលង (Data Saver · 2G · secret ចាក់សោ) | L36751 |
| A14 | **ZTO-2** `signedOnly` ក្រោយធុងសំរាមលុប ➜ COD ពីរដង | L36752 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ៥ (RACES-2 · late commit ក្រោយប្តូរហាង) ➜ [2.50.18]
L36760–36768
| A11 | **RACES-2** ការងារក្រោយ commit ក្នុងការសម្អាត/លុបអាន refs បច្ចុប្បន្ន · resolver មិនពិនិត្យ session … | L36764 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ៤ (ZTO-3 · NETWORK-2) ➜ [2.50.17]
L36769–36777
| A9 | **ZTO-3** `applyBarcodeCloseChange()` stamp `closedAt` ទោះ server បិទរួច | L36773 |
| A10 | **NETWORK-2** `firebaseState.fb = nextFb` មុន teardown | L36774 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ៣ (Supabase adapter ៖ SUPABASE-2 · 5 · 4 · 3) ➜ [2.50.16]
L36778–36789
| A5 | **SUPABASE-2** `claimBarcodeInRegistry()` `applied` ➜ `unknown` លើ Supabase ទោះ `op_id` បញ្ជាក់ | L36782 |
| A6 | **SUPABASE-5** 2xx body ទទេ/កាត់/stream ➜ ការបដិសេធចុងក្រោយ | L36783 |
| A7 | **SUPABASE-4** `resetForSignOut()` មិនលុប `pullStage` | L36784 |
| A8 | **SUPABASE-3** `tenant` ពិនិត្យតែក្រោយ cache | L36785 |

### 2026-10-08 — Deep audit ២ ៖ ជុំ ២ (SCALE-1 · journal សម្អាតទម្លាក់ entry ដែលកំពុងរស់) ➜ [2.50.15]
L36790–36799 · `cleanup-journal-cap.test.ts`
| A4 | **SCALE-1** `writeCleanupJournal()` `slice(-CLEANUP_JOURNAL_MAX)` ទម្លាក់ entry ចាស់បំផុត … | L36794 |

### 2026-10-07 — Deep audit ២ (workflow ៖ អ្នករក ១១ ➜ ផ្ទៀងផ្ទាត់ ៣ lens · ម្ចាស់គម្រោងអនុញ្ញាត) ៖ ជុំ ១ ➜ [2.50.14]
L36800–36810 · `concurrent-scan-test` · `cleanup-applied-ownership.test.ts` · `merge-into-deleted-item.test.ts` · `cleanup-deduct-order.test.ts`
| A1 | **RACES-1 = MONEY-2** merge ចូលកញ្ចប់ដែល server លែងមាន (`history-write.ts` `return fallbackItem` ពេល `null`) | L36807 |
| A2 | **MONEY-1** cleanup ទាំងមូល + `applied` ➜ `cleanupClaimAccountedElsewhere()` អាន REST (`cleanup.ts`) | L36808 |
| A3 | **MONEY-3** ធុងសំរាម `isDeducted: true` មុន ledger (`cleanup.ts` `finishCleanup`) | L36809 |

### 2026-10-07 — ចង្វាក់ស៊ុមសម្រប ↔ LTPO ៖ perf-lite ខុសលើអេក្រង់ ១២០Hz · ខកខានលើឧបករណ៍យឺត ➜ [2.50.9]
L36811–36815

### 2026-10-07 — accessibility × ទំហំ DOM ៖ ហេតុអ្វី «តែ APK អាក់» · PWA Android · iPhone ➜ [2.50.8]
L36816–36822

### 2026-10-07 — CI ក្រោយ commit `daa120f` ៖ class ជួរចន្លោះគ្មាន CSS និង Maven Central 403 ➜ [2.50.7]
L36823–36828 · `css-classes`

### 2026-10-07 — Sentry APK និង DOM ប្រវត្តិវែង ➜ [2.50.6]
L36829–36836 · `repository-file-coverage`

### 2026-10-07 — modal ↔ របា Tab ៖ បើកធុងសំរាម/បញ្ជី ZTO/ម៉ឺនុយ ☰ អាក់ពេលរមូរដល់ចុង (សំណើម្ចាស់គម្រោង ➜ [2.50.5])
L36837–36861 · `gesture-test` · `perf-check` · `repository-contract-test` · `modal-chrome-state.test.tsx`

### 2026-10-07 — ZTO ៖ ទាញ/បញ្ចូលបញ្ជីយឺត (របាយការណ៍ម្ចាស់គម្រោង «ការទាញកញ្ចប់ពី ZTO យឺត ពេលចុច បញ្ចូលក៏យឺត · ស្កេន auto lookup លឿន 0.6–1.0 វិ.» ➜ [2.50.4])
L36862–36872 · `zto-import-lanes.test.ts`

### 2026-10-07 — Deep audit ជុំ ៧ ៖ ឯកសារ (សំណើម្ចាស់គម្រោង «ធ្វើការងារនៅសល់ទាំងអស់»)
L36873–36884

### 2026-10-07 — Deep audit ជុំ ៥ ៖ Toast (សំណើម្ចាស់គម្រោង «ធ្វើការងារនៅសល់ទាំងអស់» ➜ [2.50.4])
L36885–36902 · `locker-claim-guard-test` · `toast-action-truth-test` · `daily-collected-test` · `toast-truth-test`

### 2026-10-06 — Deep audit ជុំ ៦ ៖ ដំណើរការ និង Layout (សំណើម្ចាស់គម្រោង «ធ្វើ ៤ និង ៦»)
L36903–36915 · `layout-check` · `locker-occupant.test.ts`

### 2026-10-06 — Deep audit ជុំ ៤ ៖ សុវត្ថិភាព (សំណើម្ចាស់គម្រោង «ធ្វើ ៤ និង ៦»)
L36916–36934 · `repository-file-coverage` · `zto-signed-only-import.test.tsx`

### 2026-10-06 — ជុំ ZTO ស្អាត ៖ ការផ្ទៀងផ្ទាត់ឡើងវិញ (សំណើម្ចាស់គម្រោង «ផ្ទៀងផ្ទាត់ ZTO ឡើងវិញសិន» ➜ [2.50.1])
L36935–37024 · `setup-link-logout-test` · `zto-list-sync-test` · `camera-resume-test` · `registry-release-test` · `lookup-prefetch-test` · `connection-recovery-test` · `repository-file-coverage` · `lookup-failure-identity-test` · `zto-sync-banner-test` · `zto-signed-truncation.test.tsx` · `lookup-import-race.test.ts` · `zto-shop-sweep-marker.test.tsx` · `zto-barcode-shape.test.ts` · `zto-placeholder-phone.test.tsx` · `zto-signed-past-range.test.tsx` · `lookup-late-answer-busy.test.ts` · `zto-signed-cadence.test.tsx` · `zto-abandon-signed-gate.test.tsx` · `zto-session-race.test.ts`

### 2026-10-06 — ជុំ ZTO ស្អាត ៖ ZTO-E4 · ZTO-E5 · ZTO-E6 (workflow agent ➜ [2.50.1])
L37025–37035

### 2026-10-06 — ជុំ ZTO ស្អាត ៖ ប្រភពកញ្ចប់ (សំណើម្ចាស់គម្រោង ➜ [2.50.1])
L37036–37044

### 2026-10-06 — ជុំ ZTO ស្អាត ៖ «បិទតាម ZTO យឺត អត់ស្ថេរភាព» (របាយការណ៍ម្ចាស់គម្រោង ➜ [2.50.1])
L37045–37060 · `wiring`

### 2026-10-06 — ជុំ ZTO ស្អាត ៖ ZTO-E1 — ការសម្អាត ៧ ថ្ងៃដកលុយកញ្ចប់ដែល ZTO ចុះហត្ថលេខារួច (➜ [2.50.1])
L37061–37115 · `zto-list-sync-test`

### 2026-10-06 — ZTO ៖ កញ្ចប់ក្មេងដែល ZTO បិទរួចចូលជា «មិនទាន់យក» · ទំព័របញ្ជីមួយៗ · ZTO Palm រង់ចាំរហូត ១ ម៉ោង (➜ [2.50.0])
L37116–37155 · `zto-list-sync-test` · `zto-lock.test.ts`

### 2026-10-06 — APK workflow លើ `windows-latest` ៖ CRLF មិនមែន repo ជាសាធារណៈ (➜ [2.49.6])
L37156–37162 · `repository-contract-test`

### 2026-10-06 — LICENSE · NOTICE មុនដាក់ repo ជាសាធារណៈ (សំណើម្ចាស់គម្រោង · ឯកសារតែប៉ុណ្ណោះ · គ្មានការឡើងកំណែ)
L37163–37176

### 2026-10-06 — Deep audit ជុំ ៣ ៖ Config ➜ Login ➜ Signup (ការកែ ➜ ផ្នែក ១ [2.49.5])
L37177–37194 · `login-routing.test.tsx` · `remember-password.test.tsx`

### 2026-10-05 — Audit ពិត ៤ runner៖ workers ខាងក្នុង និង log របស់អ្នកយាមដែលធ្លាក់
L37195–37201

### 2026-10-05 — Self-hosted shard 3/4៖ `tx-outcome` វាស់មុនការអានដល់ចំនួនចាំបាច់
L37202–37209

### 2026-10-05 — Audit ៤ runner៖ Chromium/RTDB cache រួម និង conditional download
L37210–37216 · `repository-contract-test`

### 2026-10-05 — npm cache សម្រាប់ GitHub-hosted និង prefer-offline សម្រាប់ Audit/APK
L37217–37223 · `runall-runner-test` · `repository-file-coverage` · `comments` · `repository-contract-test`

### 2026-10-05 — Wi-Fi យឺត៖ Linux runners ប្រើ Node/Java ក្នុង image
L37224–37230 · `runall-runner-test` · `repository-file-coverage` · `comments` · `repository-contract-test`

### 2026-10-05 — Windows APK៖ WSL bash បើក script ផ្លូវ Windows មិនបាន
L37231–37237 · `runall-runner-test` · `repository-file-coverage` · `comments` · `repository-contract-test`

### 2026-10-05 — ណែនាំដំឡើង runner សម្រាប់អ្នកចាប់ផ្ដើម
L37238–37243 · `repository-file-coverage`

### 2026-10-05 — GitHub mode៖ Draft PR មិនមែនមូលហេតុ skip
L37244–37249 · `repository-contract-test`

### 2026-10-05 — CI ផ្ទាល់ខ្លួន៖ Linux audit ៤ ក្នុង WSL និង Windows APK ១
L37250–37256 · `runall-runner-test` · `repository-file-coverage` · `doc-scope-test` · `repository-contract-test`

### 2026-10-04 — run-all ៖ `emu/supabase-adapter-parity` · `supabase-app-network-e2e` ផ្នែក ជ ពឹងពេល (audit-tools តែប៉ុណ្ណោះ)
L37257–37269

### 2026-10-04 — Deep audit ជុំ ២ ៖ ចំណុច ១០ — SW + License ក្រោមបណ្តាញខូច (SW ➜ ផ្នែក ១ [2.49.4] · License ៖ អ្នកយាមតែប៉ុណ្ណោះ)
L37270–37286 · `license-grace-test`

### 2026-10-04 — Deep audit ជុំ ២ ៖ realtime websocket ពិត (ឧបករណ៍វាស់ថ្មី · ការកែ = SBD-6)
L37287–37295

### 2026-10-04 — Deep audit ជុំ ២ ៖ G6 — នាឡិកាទូរស័ព្ទលឿន ➜ refresh ញឹក · 429 ➜ ចាកចេញ (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37296–37305 · `shared-fns`

### 2026-10-04 — Deep audit ជុំ ២ ៖ ZTO-G2 + ZTO-G6 — អត្តសញ្ញាណបរាជ័យបណ្តោះអាសន្ន · ថវិកា single-flight (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37306–37317 · `zto-budget-test`

### 2026-10-04 — Deep audit ជុំ ២ ៖ ZTO-G3 + ZTO-G5 — body ខូច ≠ «គ្មានទិន្នន័យ» (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37318–37326 · `html-sink-escaping`

### 2026-10-04 — Deep audit ជុំ ២ ៖ SBD-5 — ការទាញពេញច្រើនទំព័រដាច់កណ្តាល ➜ ទិដ្ឋភាពខ្លី (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37327–37335

### 2026-10-04 — Deep audit ជុំ ២ ៖ ZTO-G4 — ការនាំចូលបញ្ជី ZTO មិនឈប់ក្រោយការព្យួរដំបូង (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37336–37345 · `zto-list-sync-test`

### 2026-10-04 — Deep audit ជុំ ២ ៖ G3 + SBD-6 — សំណើមិនទាន់ផ្ញើ ≠ ចម្លើយបាត់ · realtime `CLOSED` មិន subscribe វិញ (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37346–37356

### 2026-10-04 — Deep audit ជុំ ២ ៖ G4 — ចាកចេញពេល Supabase មិនឆ្លើយ ➜ session នៅក្នុង storage (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37357–37373

### 2026-10-04 — Deep audit ជុំ ២ ៖ G5 — បើក App ពេលក្រៅបណ្តាញ + token ផុត ➜ ប្រអប់ចូលជាប់ (ការកែ ➜ ផ្នែក ១ [2.49.4])
L37374–37391 · `sdk-surface`

### 2026-10-03 — CI ៖ `firebase-backup-test` ធ្លាក់លើ runner រវល់ (audit-tools · តេស្តតែប៉ុណ្ណោះ)
L37392–37398 · `firebase-backup-test`

### 2026-10-03 — ឯកសារ ៖ លុប `docs/AUDIT-PROMPT.md` (សំណើម្ចាស់គម្រោង ៖ «លុបចុះ»)
L37399–37407 · `repository-file-coverage` · `doc-scope-test`

### 2026-10-03 — Deep audit ជុំ ២ ៖ បណ្តាញ — ហាង Supabase ពេលបណ្តាញខូចលើ App ពិត · Firebase លើលំហូរដដែល (ការកែ ➜ ផ្នែក ១ [2.49.3])
L37408–37434 · `supabase-app-network-e2e-test` · `emu/app-network-e2e-test`

### 2026-10-03 — Deep audit ជុំ ១ ៖ លុយ — outcome `unknown` ➜ ការផ្ទៀងចំណូលដក ២ ដងដោយស្ងាត់ · «ដក» ធ្វើឲ្យកញ្ចប់បាត់ (ZoeW 2.49.2)
L37435–37467 · `history-patch-retry-test` · `tx-outcome-test` · `tx-outcome-timeout.test.ts`

### 2026-10-03 — Supabase ៖ GitHub integration មិនអនុវត្ត migration លើ Project ថ្មី (ឯកសារតែប៉ុណ្ណោះ)
L37468–37480

### 2026-10-03 — CI ៖ `supabase-docs-cache` រកប្រភពក្នុង root វាស់ · `remember-password` ផុយក្រោមបន្ទុក (audit-tools · តេស្តតែប៉ុណ្ណោះ)
L37481–37490 · `checker-coverage` · `supabase-docs-cache-test` · `login-routing.test.tsx` · `remember-password.test.tsx`

### 2026-10-03 — Supabase ៖ ការទាញពេញវិលចាប់ផ្តើមម្តងទៀត · ការទាញបាត់ពេលចូល · doc ខ្មោច · cache IndexedDB (ZoeW 2.49.0 · Handoff ៤)
L37491–37506 · `code-duplication-test`

### 2026-10-03 — CI ៖ `exit-code-integrity` លើសពិដាន 300s លើ runner CPU ២ (audit-tools តែប៉ុណ្ណោះ)
L37507–37512 · `exit-code-integrity`

### 2026-10-03 — backup ហាង Supabase · CLI ផ្ទេរ Firebase ➜ Supabase (Handoff ៣ក · ៤ខ)
L37513–37528 · `supabase-data-tools-test`

### 2026-10-03 — ឡើងកំណែ dependency · CI (សំណើម្ចាស់គម្រោង ៖ «update version អ្វីៗទាំងអស់ទៅជំនាន់ចុងក្រោយ»)
L37529–37545 · `hang-guard` · `exit-code-integrity`

### 2026-10-03 — Supabase ៖ register កូដប្រើរួច · ការប្រណាំង admin ៣ (ZoeW 2.49.0 · ZoeKeyGen 2.24.3)
L37546–37559 · `keygen-supabase-admin-test`

### 2026-10-03 — Supabase deep audit ជុំ ២ ៖ ⏸️ ផ្អាកតាមសំណើម្ចាស់គម្រោង (ធ្វើតែផ្នែក SQL គណនី)
L37560–37575

### 2026-10-03 — Supabase audit (Handoff ជំហាន ៣) ៖ live · SQL · adapter · Edge · ZoeKeyGen · ops
L37576–37593 · `supabase-datastore-test` · `supabase-functions-test` · `emu/restore-mutation-emu-test`

### 2026-10-03 — chunk `supabase-backend` ចេញពីហាង Firebase (ZoeW 2.49.0 · សេចក្តីសម្រេចម្ចាស់គម្រោង)
L37594–37601 · `sw-backend-chunk-test`

### 2026-10-03 — modal ZoeKeyGen ចង្អៀតលើ desktop · ខ្សែរមូរ iOS (ZoeW 2.49.0 · ZoeKeyGen 2.24.3)
L37602–37609 · `layout-check`

### 2026-10-03 — Supabase register ៖ createUser ឆ្លើយបាត់ ➜ user កំព្រា · retry ➜ username-taken (ZoeW 2.49.0)
L37610–37620

### 2026-10-03 — បញ្ជាក់ជម្រើស backend ទាំង២
L37621–37625

### 2026-10-03 — Supabase reset៖ កូដតែមួយសរសេរពាក្យសម្ងាត់២ដង
L37626–37636
