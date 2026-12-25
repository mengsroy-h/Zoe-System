p='docs/HISTORY.md'; s=open(p,encoding='utf-8').read()
def one(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:80]); s=s.replace(a,b)
one('លេខរៀងក្នុងបញ្ជី (A858–A962)','លេខរៀងក្នុងបញ្ជី (A858–A963)')
one('`.col-num` · `.row-num-mark` ៖ ល.រ លើបន្ទាត់តែមួយ (A962)។','`.col-num` · `.row-num-mark` ៖ ល.រ លើបន្ទាត់តែមួយ លើគ្រប់ទទឹងអេក្រង់ (A962 · A963)។')
one('- ទូរស័ព្ទទាំងអស់ ៖ ក្បាលតារាង «ល.រ» និងលេខរៀងដល់ ៤ ខ្ទង់នៅលើបន្ទាត់តែមួយ ➜ ជួរឃើញច្រើនជាងបន្តិច (មុន ៖ «900» បែកជា «90» និង «0» · «ល.រ» ចុះ ២ បន្ទាត់) (A962)។','- ទូរស័ព្ទ ថេប្លេត និងកុំព្យូទ័រ ៖ ក្បាលតារាង «ល.រ» និងលេខរៀងដល់ ៤ ខ្ទង់នៅលើបន្ទាត់តែមួយ ➜ លើទូរស័ព្ទ ជួរឃើញច្រើនជាងបន្តិច (មុន ៖ «900» បែកជា «90» និង «0» · «ល.រ» ចុះ ២ បន្ទាត់) (A962 · A963)។')
one('លេខរៀងបែកជា ២ បន្ទាត់ (A961–A962 · ZoeW 2.50.301)','លេខរៀងបែកជា ២ បន្ទាត់ (A961–A963 · ZoeW 2.50.301)')
g='- **អ្នកយាម** ៖ `tools/audit-tools/zoew/tests/push-client.test.tsx` (+៧ ៖ ៤ ក្នុង ៥ ដំបូង'
one(g,'''- **A963 · លេខរៀងនៅតែបែកលើថេប្លេត និងកុំព្យូទ័រ · លេខ ៤ ខ្ទង់ធំៗលើទូរស័ព្ទតូច (Low · UX · `main` ក៏មាន)**៖ ការវាស់ A962 ប្រើលេខ 1900 និង 2909 លើទូរស័ព្ទ ➜ មិនឃើញតួលេខទូលាយបំផុត («8000» · «9000» · «4444») និងអេក្រង់ចាប់ពី 700px។ វាស់ឡើងវិញដោយលេខទូលាយបំផុតនៃ ១–៤ ខ្ទង់ លើ ២៨ ទទឹង (280–1920) ៖ ៤ ខ្ទង់ហៀរ 0.1–1.8px លើទូរស័ព្ទ 280–402px · ៤ ខ្ទង់បែកលើ 700–820px · **៣ ខ្ទង់បែកលើ 992–1100px** (ត្រូវការ 23.6px មាន 19px ព្រោះលើកុំព្យូទ័រ ជួរឈរនេះត្រឹម ៤% នៃតារាង) · ៤ ខ្ទង់បែកដល់ 1440px។ កែ ៖ គ្មាន padding លើគ្រប់ទទឹង · `row-num-long` តូចជាងបន្តិចទៀតលើទូរស័ព្ទ · ចាប់ពី 992px ទំហំអក្សររបស់ជួរឈរនេះមាន `min()` តាមទទឹងអេក្រង់ ដោយគិតរួមរបារ scroll 15px របស់ Windows។ ក្រោយកែ ៖ មួយបន្ទាត់គ្រប់ទទឹង ទាំងមាន និងគ្មានរបារ scroll។ បញ្ជីស្កេន និងបញ្ជី Locker បង្ហាញត្រឹម ២០០ ជួរ ➜ វាស់រួច ល្មមក្រឡា។
- **ពិនិត្យរួច ➜ មិនមែនកំហុស ZoeW ៖ App បិទខ្លួនឯងម្តងលើ emulator Android ១៣ និង ១៤** ៖ ប្រព័ន្ធបិទដោយមូលហេតុ «dependency died» ព្រោះ WebView ចាស់ក្នុង emulator (109 · 113) នៅកាន់ provider អក្សររបស់ Google Play services ដែលចាប់ផ្តើមឡើងវិញក្នុង ៥–៣៥ វិនាទីដំបូង។ វាស់ដោយបិទ Play services នៅ 8 · 25 · 60 · 150 វិនាទី ៖ Android ១១ និង ១៦ (WebView 133) 16/16 App នៅរស់ · ១៣ និង ១៤ បិទ ១–២ ក្នុង ៤ ដង ទាំងមាន និងគ្មាន emoji2 ➜ គ្មានអ្វីកែក្នុង App ៖ ទូរស័ព្ទពិតទទួល WebView ថ្មីពី Play Store ហើយការបើកឡើងវិញមិនបាត់ទិន្នន័យ។
'''+g)
one('`tools/audit-tools/zoew/tests/list-text-fit-browser.test.ts` (+៩ ៖ ធ្លាក់ទាំងអស់លើ CSS មុន)។ mutation ៖ A961 ១៥/១៥ · A962 ៦/៦។','`tools/audit-tools/zoew/tests/list-text-fit-browser.test.ts` (A962 +៩ · A963 +២០ ៖ ធ្លាក់ទាំងអស់លើ CSS មុន)។ mutation ៖ A961 ១៥/១៥ · A962 ៦/៦ · A963 ៩/៩។')
open(p,'w',encoding='utf-8').write(s)
p='tools/audit-tools/zoew/tests/list-text-fit-browser.test.ts'; s=open(p,encoding='utf-8').read()
one(" *        បាក់ពាក់កណ្តាល («90» លើ «0») ➜ បុគ្គលិកអានលេខរៀងខុស ➜ លេខ និងក្បាលនៅលើបន្ទាត់តែមួយ ក្នុងក្រឡារបស់វា។\n"," *        បាក់ពាក់កណ្តាល («90» លើ «0») ➜ បុគ្គលិកអានលេខរៀងខុស ➜ លេខ និងក្បាលនៅលើបន្ទាត់តែមួយ ក្នុងក្រឡារបស់វា។\n * A963 · តួលេខទូលាយបំផុត («8000» · «9000» · «4444») លើទូរស័ព្ទតូច និងលេខ ៣–៤ ខ្ទង់លើថេប្លេត/កុំព្យូទ័រ (ជួរឈរ ៥% និង ៤%) ក៏បាក់ដែរ។\n *        ទទឹងតារាងក្នុង `WIDE` = App ពិតជាមួយរបារ scroll 15px របស់ Windows (ចង្អៀតបំផុត)។\n")
one("it(`⛔ A962 · ទទឹង ${width}px","it(`⛔ A962 · A963 · ទទឹង ${width}px")
open(p,'w',encoding='utf-8').write(s)
p='.claude/rules/ui.md'; s=open(p,encoding='utf-8').read()
one('the row number and its head stay on one line on every phone (`row-num-long` from the fourth digit)','the row number and its head stay on one line on every phone, tablet and PC width, the widest digits and the classic scroll bar included (`row-num-long` from the fourth digit)')
open(p,'w',encoding='utf-8').write(s)
