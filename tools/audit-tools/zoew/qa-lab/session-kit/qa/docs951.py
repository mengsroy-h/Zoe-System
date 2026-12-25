import re
p='docs/HISTORY.md'; s=open(p,encoding='utf-8').read()
def one(a,b,where=None):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
one("ពេលសម្អាត (A858–A946)\n","ពេលសម្អាត · ស្លាកព្រីនដាច់កណ្តាលទី · លេខមុនទិន្នន័យដំបូង · ដំណើរការ «លុបទាំងអស់» និង Reset (A858–A951)\n")
# technical bullets, after the pickup/collected pair (A932 · A933)
a="- **`src/domain/collected.ts`** `healPickupKeysLeftRow()` · **`src/domain/pickup.ts`** `admitPickupKeysClosedAgain()`"
i=s.index(a); j=s.index("\n",i)+1
s=s[:j]+"""- **`src/domain/pickup.ts`** `readPickupRestoreEvidence()` · `finishPickupRestore()` · `pickupRestoreCannotLand()` · `pickupRestoreMovedKeys()` ៖ ការស្តារដែល App បិទកណ្តាលទី បញ្ចប់ការផ្ទៀងតាមអ្វីដែល server កាន់ ទោះឧបករណ៍ផ្សេងបានបើក លុប ឬដកកញ្ចប់នោះ (A951)។
- **`src/features/label-printer.ts`** `waitPageFed()` · `printBatch()` · `missingLabelsText()` ៖ បាច់ដែលដាច់កណ្តាល រាប់តែស្លាកដែលម៉ាស៊ីនបញ្ជាក់ (A947) · **`src/services/db-listeners.ts`** `viewIsMeasurable()` · `viewCountText()` · **`src/core/view-state.ts`** · **`src/features/daily-stats.ts`** ៖ «—» ពេលមិនទាន់មានទិន្នន័យ (A948)។
- **`src/ui/toast.ts`** `startJobToast()` · **`src/features/clear-history.ts`** `clearHistory()` · **`src/domain/collected.ts`** `resetPickupStats()` ៖ សារ n/N ដែលនៅដដែលរហូតចប់ · ចុចម្តងទៀត ➜ ប្រាប់ថាការងារមុនកំពុងដំណើរការ (A950)។
"""+s[j:]
# user bullets
a="(មុន ៖ បញ្ជីរកម៉ាស៊ីនបើកទទេ ដោយគ្មានមូលហេតុ)។\n"
one(a,a+"""- 🖨️ ព្រីនច្រើនស្លាកហើយដាច់កណ្តាលទី (អស់ក្រដាស · គម្របបើក · Bluetooth ដាច់) ➜ របាប្រាប់ចំនួនដែលចេញ ចំនួនដែលខ្វះ និងលេខទូរស័ព្ទដំបូងដែលខ្វះ ហើយស្កេនកញ្ចប់ដែលខ្វះម្តងទៀត ➜ ព្រីនតែស្លាកទាំងនោះ (មុន ៖ App រាប់ទាំងបាច់ថាមិនចេញ ➜ ៧ កញ្ចប់បាន ៩ ស្លាក) (A947)។
- បើក App ពេលអ៊ីនធឺណិតយឺត ៖ ចំនួនកញ្ចប់ «យករួច» COD និង DOD បង្ហាញ «—» រហូតទិន្នន័យមកដល់ (មុន ៖ 0 និង $0.00 ដូចហាងគ្មានកញ្ចប់) (A948)។
- «🗑️ លុបទាំងអស់» និង Reset «យករួច» ៖ សារ «⏳ កំពុងលុប 12/25 ធាតុ...» នៅលើអេក្រង់រហូតចប់ · ចុចម្តងទៀត ➜ «⏳ ការលុបមុនកំពុងដំណើរការ…» (មុន ៖ ស្ងាត់រហូតដល់ ៤០ វិនាទី ហើយចុចម្តងទៀតគ្មានចម្លើយ) (A950)។
""")
a="(មុន ៖ «⏳ … រង់ចាំផ្ទៀងផ្ទាត់» ខណៈគ្មានអ្វីរង់ចាំ) (A933)។\n"
one(a,a+"""- «🔄 ស្តារ» កញ្ចប់ដែលយករួច ហើយបណ្តាញដាច់ និង App បិទមុនពេលចប់ ៖ បើកវិញ ➜ «⏳ ការផ្ទៀងទិន្នន័យ» បាត់ដោយខ្លួនឯង ហើយ «យករួច» និងលុយត្រូវ ទោះឧបករណ៍ផ្សេងបានបើកវិញ លុប ឬដកកញ្ចប់នោះនៅចន្លោះ (មុន ៖ សារនៅជាប់ជារៀងរហូតលើទូរស័ព្ទនោះ · កញ្ចប់ដែលឧបករណ៍ផ្សេងលុប ➜ «យករួច» ខ្វះមួយ) (A951)។
""")
one("· `tools/audit-tools/zoew/tests/remove-pickup-key.test.ts` (+៥) ·","· `tools/audit-tools/zoew/tests/remove-pickup-key.test.ts` (+៤០) · `tools/audit-tools/zoew/tests/pickup-stats-measurable.test.ts` (+៥) · `tools/audit-tools/zoew/tests/toast-visibility.test.tsx` (+៤) · `tools/audit-tools/zoew/tests/clear-history-foreign-slot.test.ts` (+២) · `tools/audit-tools/zoew/tests/pickup-reset-session.test.ts` (+១) ·")
one("`tools/audit-tools/zoew/tests/label-printer.test.ts` (+២៥)","`tools/audit-tools/zoew/tests/label-printer.test.ts` (+៤១)")
# part two
a="### 2026-12-25 · ស្វែងរក Barcode ពេលក្តារចុចជាខ្មែរ · តេស្តជិតពិដាន ៥ វិនាទី (A945–A946 · ZoeW 2.50.301)\n"
one(a,"""### 2026-12-25 · ស្លាកព្រីនដាច់កណ្តាលបាច់ · លេខមុនទិន្នន័យដំបូង · ការងារវែងគ្មានសញ្ញា · ការស្តារដាច់កណ្តាលទី (A947–A951 · ZoeW 2.50.301)

- **A951 · ការស្តារកញ្ចប់យករួចដែល App បិទកណ្តាលទី ➜ «⏳ ការផ្ទៀងទិន្នន័យ» ជាប់ជារៀងរហូត ហើយ «យករួច» អាចខ្វះ (Medium · «យករួច» និងលុយយករួច · ledger ថ្ងៃត្រូវ · `main` ក៏មាន)**៖ lab `restorestuck` លើ App ពិត (ទូរស័ព្ទ A ដាច់បណ្តាញត្រង់ការសរសេរ «យករួច» · ការបញ្ចប់ · ឬ claim ហើយទំព័របិទ · ទូរស័ព្ទ B ធ្វើការលើកញ្ចប់នោះ · A ត្រឡប់មក) ៖ B លុប ➜ «យករួច» និងលុយយករួចខ្វះមួយកញ្ចប់ · B បើកវិញ · បិទវិញ · ដក · ឬដាច់ត្រង់ claim ➜ សារជាប់ជារៀងរហូត ហើយរាល់ការប្តូរក្នុងហាងអានប្រវត្តិ និងធុងសំរាមទាំងមូល ៣ ដង។ ក្រោយកែ ៖ 40/40 លើ Supabase និង 40/40 លើ Firebase។ មូលហេតុ ៖ ច្បាប់ចាស់ទាមទារឲ្យជួរនៅដូចពេលស្តារបេះបិទ បើមិនដូច ➜ រង់ចាំ។ កែ ៖ អានបង្កាន់ដៃនៃការស្តារមុន ➜ (ក) មិនបានចុះ ហើយមិនអាចចុះទៀត ➜ បិទ journal · (ខ) ចុះហើយ តែជួរប្តូរ ➜ សរសេរ «យករួច» ពីស្ថានភាពពិតនៅលើ server ដោយផ្ទៀងលេខកំណែនៃថ្ងៃ (`pickupRevision`) · (គ) កញ្ចប់ដែលលុបជាអចិន្ត្រៃយ៍ ឬស្កេនជាកញ្ចប់ថ្មី ➜ មិនជំពាក់អ្វី (ត្រូវការ registry ទទេ ឬថ្ងៃកំណើតថ្មីជាង)។ នៅរង់ចាំដដែល ៖ រកមិនឃើញតែនៅក្នុង registry · មានពីរច្បាប់ · កំពុងមានប្រតិបត្តិការលើជួរ · ថ្ងៃខូចទម្រង់ · ការបញ្ចប់ដែលនៅអាចមកដល់ (≤ ២ ថ្ងៃ)។ អ្នកយាម ៖ `tools/audit-tools/zoew/tests/remove-pickup-key.test.ts` (+៣៥) និង `tools/audit-tools/zoew/tests/restore-terminal-cancel.test.ts` ៖ ៣៨ ធ្លាក់លើកូដមុនកែ · 39 mutation ចាប់បានទាំងអស់។

- **A950 · «លុបទាំងអស់» និង Reset «យករួច» គ្មានសញ្ញាថាកំពុងដំណើរការ (Medium · UX · `main` ក៏មាន)**៖ lab `bulkslow` (Supabase · ទូរស័ព្ទ · RTT 250 ms) ៖ លុប ២៥ ជួរ = 39.7 វិនាទីស្ងាត់ · Reset ១៣ ថ្ងៃ = 6.8 វិនាទីស្ងាត់ · ចុចម្តងទៀត ➜ គ្មានអ្វីកើត ➜ បុគ្គលិកគិតថា App គាំង ហើយបិទវា។ កែ ៖ `startJobToast()` បង្ហាញ n/N ក្រោយ 0.7 វិនាទី ហើយមិនត្រូវសារផ្សេងដេញចេញ · ការចុចទី ២ ប្រាប់មុនសុំ PIN ឬសួរ។ ⛔ ជួរនៅលុបម្តងមួយដដែល (claim របស់ជួរនីមួយៗការពារលុយ)។ 19 mutation ចាប់បានទាំងអស់។

- **A949 · CI របស់ `d89b6bb` ក្រហម ៖ checker ២ ខ្វះមុខងារថ្មី (ឧបករណ៍តែប៉ុណ្ណោះ)**៖ A945 ធ្វើឲ្យ `renderRecentlyDeleted()` និង `trashCodeMatchesQuery()` ហៅ `searchText()` ហើយ `trash-modal-test` និង `empty-state-truth-test` ដែលដកកូដទៅរត់ដាច់ដោយឡែក មិនបានដកវា ➜ `ReferenceError` (`exit-code-integrity` ក្រហមតាម)។ បំពេញបញ្ជីមុខងាររបស់ checker ទាំង ២ · គ្មានការអះអាងណាប្រែ។

- **A948 · លេខ 0 និង $0.00 មុនទិន្នន័យដំបូង (Low · UX · `main` ក៏មាន)**៖ lab `firstdata` ៖ ២–១០ វិនាទីដំបូងលើបណ្តាញយឺត ទំព័រ «ទិន្នន័យ» និង «ស្ថិតិ» បង្ហាញ 0 កញ្ចប់ $0.00 ទាំងដែលហាងមានកញ្ចប់ ➜ បុគ្គលិកអាចគិតថាទិន្នន័យបាត់។ កែ ៖ លេខដែលមិនទាន់វាស់បានជា «—» (`viewIsMeasurable()`) ដូចរបាយការណ៍ប្រចាំខែធ្វើរួចហើយ។ 17 mutation ចាប់បានទាំងអស់។

- **A947 · បាច់ស្លាកដាច់កណ្តាលទី ➜ App ប្រាប់ចំនួនខុស ហើយព្រីនស្ទួន (Medium · 🖨️ Niimbot · `main` ក៏មាន)**៖ lab `printcut` (ម៉ាស៊ីនក្លែងលើ protocol ពិតនៃបណ្ណាល័យ) ៖ B1 នៅសល់ក្រដាស ៣ ស្លាក បាច់ ៧ ➜ App ថាខ្វះ ៦ (ពិត ៤) ហើយព្រីនម្តងទៀតបាន ៩ ស្លាកសម្រាប់ ៧ កញ្ចប់។ កែ ៖ រាប់តែទំព័រដែលម៉ាស៊ីនរាយការណ៍ថាព្រីន និងរុញចេញរួច ➜ ៧ ស្លាកគត់ (27/27 ករណី)។ B21 (V1) និង D11 (V1) មិនដែលរាយការណ៍ទំព័រ ➜ App ប្រាប់ចំនួនដែល «ប្រហែលចេញហើយ» និងឲ្យមើលស្លាកមុនស្កេនម្តងទៀត។ 20 mutation ចាប់បានទាំងអស់។

"""+a)
open(p,'w',encoding='utf-8').write(s)

p='.claude/rules/money.md'; s=open(p,encoding='utf-8').read()
one("a list emptied by its search or filter says so, never \"no parcels yet\" |","a list emptied by its search or filter says so, never \"no parcels yet\" · a number from a view that cannot be measured yet is «—» (`VIEW_UNKNOWN_VALUE` · `viewIsMeasurable()` · `viewCountText()`; `viewState` starts with it) ⛔ never `0` or `$0.00` before the first data |")
one("· `tools/audit-tools/zoew/tests/scan-before-account.test.tsx` |","· `tools/audit-tools/zoew/tests/scan-before-account.test.tsx` · `tools/audit-tools/zoew/tests/pickup-stats-measurable.test.ts` |") if s.count("· `tools/audit-tools/zoew/tests/scan-before-account.test.tsx` |")==1 else print('scan-before-account x',s.count("· `tools/audit-tools/zoew/tests/scan-before-account.test.tsx` |"))
open(p,'w',encoding='utf-8').write(s)

p='.claude/rules/ui.md'; s=open(p,encoding='utf-8').read()
a="so a warning never vanishes under a burst of successes ·"
one(a,a+" a job over many rows or days shows one n/N toast from `startJobToast()` (after `JOB_TOAST_DELAY_MS`, ended in its `finally`, never evicted) and another press names the running job before any PIN or question ·")
open(p,'w',encoding='utf-8').write(s)

p='.claude/rules/pickup-cleanup.md'; s=open(p,encoding='utf-8').read()
a="- «យករួច» follows money (owner decision): a closed copy in trash that deducted money"
one(a,"""- A restore cut off by a closed page (protocol 3) settles from server evidence, read after the lists (`readPickupRestoreEvidence()` ➜ `finishPickupRestore()`; owner decision A625). Receipts absent and
  the finalize unable to arrive any more (no plan bound: `bindRestore()` is saved before that write · the trash row lost this claim · older than `NATIVE_RECEIPT_RETENTION_MS` on the trusted clock) ➜ it retires, unless a key of it is closed in
  the truth but absent from the day. Receipts present but the row moved on ➜ each target still alive must rest once (`pickupTargetsAtRest()`), the keys owed are written from the truth with a compare on `pickupRevision` ⛔ never without it, the collected
  mirror answers, then it retires; a Reset adds nothing. A target owes nothing only when its lifecycle ended: found nowhere **and** `zoew_barcode_registry/<key>` null, or found once with a later birth ⛔ never "found nowhere" alone. Two copies,
  a busy row, a malformed day or a failed read keep holding · ⛔ never add a field to a protocol 3 entry: an older tab then refuses its whole journal.
"""+a)
open(p,'w',encoding='utf-8').write(s)

p='docs/zoew/DEVELOPMENT.md'; s=open(p,encoding='utf-8').read()
a="Journal protocol ២ ដែលគ្មាន Restore plan មិនត្រូវបម្លែងឬទាយភស្តុតាងឡើងវិញ។"
one(a,a+" ពេលជួរបានប្រែក្រោយការស្តារ (ឧបករណ៍ផ្សេងបើក លុប ឬដកកញ្ចប់) journal បញ្ចប់តាមស្ថានភាពដែល Server កាន់ ៖ `finishPickupRestore()` ក្នុង `src/domain/pickup.ts` ហើយលក្ខខណ្ឌពេញនៅក្នុង [ច្បាប់ pickup](../../.claude/rules/pickup-cleanup.md)។")
a="K នៅជាភស្តុតាង lifecycle តាម retention ដែលមានស្រាប់; គ្មាន TTL ថ្មីសម្រាប់ដោះ UNKNOWN។"
one(a,"K នៅជាភស្តុតាង lifecycle តាម retention ដែលមានស្រាប់; គ្មាន TTL ថ្មីសម្រាប់ដោះ UNKNOWN (ការបញ្ចប់ដែលហួសអាយុ receipt មិនអាចចុះទៀត ➜ ប្រើពិដានដដែល)។")
open(p,'w',encoding='utf-8').write(s)
