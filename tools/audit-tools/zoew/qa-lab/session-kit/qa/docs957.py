import re
R='/tmp/claude-0/s/055719161725/scratchpad/pr510/'
def edit(p, pairs):
    s=open(R+p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(p,s.count(a),a[:90]); s=s.replace(a,b)
    open(R+p,'w',encoding='utf-8').write(s)
edit('.claude/rules/money.md',[
 ("a scan or price row still pending makes only its own day and month unmeasurable (`collectedValueIsMeasurable(scope)`), a pending row without a valid `scanDate` makes every scope unmeasurable",
  "a scan row with broken evidence, or a price row whose value is unproven (`priceValueUnproven()`: its marker is invalid or not v2), makes only its own day and month unmeasurable (`collectedValueIsMeasurable(scope)`); without a valid `scanDate` it makes every scope unmeasurable · an unfinished v2 price change moved row and ledger together ➜ the row's own value counts in the front summary, the revenue and the Export ⛔ never blank a shop's totals for it"),
 ("· `collected-value-fuzz-test` · `tools/audit-tools/zoew/tests/uncollected-restore-window.test.ts`",
  "· `collected-value-fuzz-test` · `tools/audit-tools/zoew/tests/price-pending-totals.test.ts` · `tools/audit-tools/zoew/tests/uncollected-restore-window.test.ts`")])
s=open(R+'docs/HISTORY.md',encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
one("· អក្សរពណ៌ភ្លឺ (A858–A956)","· អក្សរពណ៌ភ្លឺ · តួលេខសរុបពេលកែតម្លៃ (A858–A958)")
i=s.index("- **`src/features/label-printer.ts`** `waitPageFed()`")
s=s[:i]+"- **`src/services/row-operation-lock.ts`** `priceValueUnproven()` · **`src/features/daily-stats.ts`** `updateDailyScheduleStats()` · **`src/features/export.ts`** `collectedValueIsMeasurable()` · `buildExportRows()` ៖ ជួរដែលការកែតម្លៃមិនទាន់ចប់ រាប់តាមតម្លៃលើជួរ (A957) · **`src/features/package-count-guard.ts`** `busyDays()` (A958)។\n"+s[i:]
a=s.index("### ZoeW [2.50.301]"); b=s.index("### ZoeW [2.50.300]")
part=s[a:b]
m=re.search(r"^- «កែទឹកប្រាក់ និងចំនួន» ៖ .*$",part,re.M); assert m
line="- កែតម្លៃកញ្ចប់ ៖ ទូរស័ព្ទផ្សេងនៅឃើញតួលេខសរុប ចំណូល និង Export ដដែល ទោះទូរស័ព្ទដែលកំពុងកែដាច់កណ្តាលទី (មុន ៖ «—» គ្រប់ប្រអប់ ១–២ វិនាទីរាល់ការកែម្តង ហើយបើដាច់ ➜ រហូតគណនីនោះបើក App វិញ)។\n"
part=part[:m.start()]+line+part[m.start():]
s=s[:a]+part+s[b:]
sec='''### 2026-12-25 · តួលេខសរុបក្លាយជា «—» ពេលកែតម្លៃ (A957–A958 · ZoeW 2.50.301)

- **A957 · ការកែតម្លៃកញ្ចប់មួយ ➜ តួលេខសរុបទាំង ១០ ក្លាយជា «—» លើគ្រប់ទូរស័ព្ទ (Medium · ការមើលលុយ · ទិន្នន័យត្រូវ · `main` ក៏មាន)**៖ lab `pricecut` លើ App ពិត (បណ្តាញ 200 ms) ៖ ការកែធម្មតាម្តង ➜ «—» 1.7 វិនាទី រួមទាំងចំនួនកញ្ចប់ និង «យករួច» ដែលតម្លៃមិនប៉ះ · ទូរស័ព្ទដាច់កណ្តាលទី ➜ «—» រហូតគណនីដដែលបើក App វិញ ហើយបូក ១–២ នាទី · Export និងរបាយការណ៍ខែបដិសេធ។ ដូចគ្នាពេលស្កេនកញ្ចប់ថ្មីចូលជួរដែលធ្លាប់កែតម្លៃ។ ការពិត ៖ protocol v2 ផ្លាស់ជួរ និងកំណត់ត្រាប្រាក់ (ថ្ងៃ · ខែ) ក្នុង update តែមួយ ➜ តម្លៃលើជួរត្រូវគ្រប់ phase។ កែ ៖ `priceValueUnproven()` ទុក «—» តែសម្រាប់ marker ខូច ឬ protocol មុន v2។ ក្រោយកែ ៖ 0 ក្នុង ១០ លើ Supabase និង Firebase ៖ ពេលកែធម្មតា និងពេលដាច់ត្រង់ការអនុញ្ញាត ត្រង់ការសរសេរ និងត្រង់ការបញ្ចប់។
- **A958 · អ្នកយាមចំនួនកញ្ចប់រំលងថ្ងៃដែលធ្លាប់កែតម្លៃម្តង (Low · សំណាញ់សុវត្ថិភាព)**៖ marker ដែលចប់ហើយនៅលើជួររហូតជួរចេញពីប្រវត្តិ ➜ `busyDays()` ចាត់ទុកថ្ងៃនោះថារវល់ជានិច្ច ➜ ចន្លោះចំនួនមិនដែលរាយការណ៍។ កែ ៖ រវល់តែពេលប្រតិបត្តិការនៅសកម្ម។
- **នៅដដែលដោយចេតនា** ៖ កញ្ចប់ដែលការកែតម្លៃដាច់កណ្តាលទី នៅចាក់សោរហូតគណនីដែលបានកែបើក App វិញ (rules ៖ `pricePending/actorUid` = `auth.uid`)។ ការដោះដោយគណនីផ្សេងត្រូវការ Publish rules ➜ មិនរួមក្នុងកំណែនេះ។
- **អ្នកយាម** ៖ `tools/audit-tools/zoew/tests/price-pending-totals.test.ts` (២០ ៖ ១០ ធ្លាក់មុនកែ · ១០ រក្សា «—» លើ marker គ្មានភស្តុតាង) · `tools/audit-tools/zoew/tests/package-count-guard.test.ts` (+២) · `tools/audit-tools/zoew/tests/price-operation-resume.test.ts` (ការរំពឹង «—» លើ v2 ➜ «វាស់បាន»)។

'''
k=s.index("### 2026-12-25 · ផ្លូវទៅ Config ពីផ្ទាំងចូលប្រព័ន្ធ"); s=s[:k]+sec+s[k:]
open(R+'docs/HISTORY.md','w',encoding='utf-8').write(s)
