import re,json
def load(p): return open(p,encoding='utf-8').read()
def save(p,s): open(p,'w',encoding='utf-8').write(s)
p='docs/HISTORY.md'; s=load(p)
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90])
    s=s.replace(a,b)
line=[l for l in s.split('\n') if l.startswith('### ZoeW [2.50.299]')][0]
assert 'A823–A871' in line,line[-200:]
rep(line,line.replace('A823–A871','A823–A872'))
rep('(A829–A871 · ZoeW 2.50.299)','(A829–A872 · ZoeW 2.50.299)')
rep("· **`src/services/connection.ts`** `syncVerifiedTime()` · `observeNativeTime()` (A871)។","· **`src/services/connection.ts`** `syncVerifiedTime()` · `observeNativeTime()` (A871) · **`src/features/health-check.ts`** `healthTenantRow()` · **`src/features/health-advice.ts`** `licenseStep()` · `databaseStep()` · **`src/app/behaviors/health-live.ts`** `invalidate()` · **`src/app/components/health/model.ts`** `healthWaitingRow()` (A872)។")
old="- ផ្ទាំង «🔐 ចុះឈ្មោះឧបករណ៍» ដែលបើកពី ☰ ៖"
rep(old,"- 🩺 ហាង Supabase ៖ នៅសល់ ៧ ថ្ងៃ ឬតិចជាង ➜ ជួរ «ហាង (Supabase)» ជា ⚠️ «ជិតផុតកំណត់» និង 💡 ឱ្យទាក់ទងអ្នកលក់ (មុន ៖ ✅ និង «ដំណើរការធម្មតា» រហូតដល់ថ្ងៃផុត)។ ហាងផុតរួច ➜ 💡 លែងអះអាងថាដាច់ការតភ្ជាប់។ ស្ថានភាពប្តូរក្នុងចន្លោះ ៣០ វិនាទី ➜ «ស្ថានភាពទើបប្តូរ» និងប្រាប់ឱ្យចុច «ពិនិត្យម្តងទៀត» បើចង់ដឹងភ្លាម (មុន ៖ «កំពុងពិនិត្យ…» រហូត ៣០ វិនាទី ទាំងមិនកំពុងពិនិត្យ)។\n"+old)
g="- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/native-server-clock-bridge.test.ts` (+៦) · "
rep(g,"- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/health-truthful-rows.test.ts` (+៣) · `tools/audit-tools/zoew/tests/health-live.test.ts` (+២) · `health-check-test` (+៥) · `tools/audit-tools/zoew/tests/native-server-clock-bridge.test.ts` (+៦) · ")
a871=[l for l in s.split('\n') if l.startswith('- **A871 · ')][0]
rep(a871,a871+"\n- **A872 · «🩺 ពិនិត្យសុខភាពប្រព័ន្ធ» ប្រាប់ខុស ៣ កន្លែង (Low · មានក្នុងកំណែមុនដែរ)**៖ (១) ហាង Supabase សល់ ២ ថ្ងៃ ➜ ជួរ ✅ និង 💡 «ដំណើរការធម្មតា» ខណៈ Activation Key របស់ Firebase ជា ⚠️ តាំងពី ៧ ថ្ងៃ និង «🔔» រំលឹកពី ៣ ថ្ងៃ។ `healthTenantRow()` មើលតែ «ផុតឬអត់» ➜ ឥឡូវប្រើ `shopExpiryDaysLeft()` ជាមួយព្រំដែនដូចគ្នា និងមានជំហានក្នុង 💡។ (២) ហាងផុតខណៈ App បើក ➜ ការអានត្រូវបដិសេធ ហើយ 💡 ជំហានទី ២ ថា «ដាច់ការតភ្ជាប់ Supabase» ទាំងខ្សែមិនដាច់ ➜ ឥឡូវ «មិនទាន់បញ្ជាក់បានថា Supabase ឆ្លើយ»។ (៣) ប្តូរទៅ App ផ្សេងហើយត្រឡប់មកវិញ ឬ database ភ្ជាប់វិញ ➜ បញ្ជីជំនួសដោយ «⏳ កំពុងពិនិត្យ…» តែជុំបន្ទាប់ចាប់ផ្តើមក្រោយ ២៧–២៨ វិនាទី (វាស់លើ App ពិត) ➜ ឥឡូវ `healthWaitingRow()` ប្រាប់ត្រង់ៗ។ ចន្លោះ ៣០ វិនាទីនៅដដែល។ តេស្ត ៣ ធ្លាក់លើកូដចាស់។")
save(p,s)
p='.claude/rules/network.md'; s=load(p)
rep("License row shows Key validity (≤ `LICENSE_NEAR_EXPIRY_DAYS` ➜ ⚠️)","License row shows Key validity, the Supabase shop row its end date (both ≤ `LICENSE_NEAR_EXPIRY_DAYS` ➜ ⚠️ with a 💡 step) · a change inside the automatic gap shows `healthWaitingRow()` ⛔ never «checking» while nothing runs")
rep("· `tools/audit-tools/zoew/tests/health-advice.test.ts` · `tools/audit-tools/zoew/tests/health-no-backend.test.ts` |","· `tools/audit-tools/zoew/tests/health-advice.test.ts` · `health-live.test.ts` · `health-truthful-rows.test.ts` · `tools/audit-tools/zoew/tests/health-no-backend.test.ts` |")
save(p,s)
p='ZoeW/README.md'; s=load(p)
rep("| អាជ្ញាប័ណ្ណ (ហាង Supabase ៖ «ហាង (Supabase)») | សកម្មឬអត់ |","| អាជ្ញាប័ណ្ណ (ហាង Supabase ៖ «ហាង (Supabase)») | សកម្មឬអត់ · ថ្ងៃផុត (នៅសល់ ៧ ថ្ងៃ ឬតិចជាងនេះ ➜ ⚠️) |")
save(p,s)
p='ZoeW/public/guide.html'; s=load(p)
rep("ហាង Supabase ៖ ជួរ <strong>ហាង (Supabase)</strong> បង្ហាញស្ថានភាពហាងជំនួស។</li>","ហាង Supabase ៖ ជួរ <strong>ហាង (Supabase)</strong> បង្ហាញស្ថានភាព និងថ្ងៃផុតរបស់ហាងជំនួស (⚠️ ពីពេលនៅសល់ ៧ ថ្ងៃដូចគ្នា)។</li>\n                    <li><strong>ស្ថានភាពទើបប្តូរ</strong> ៖ ពេលត្រឡប់មក App វិញ ឬ Server ទើបភ្ជាប់ បញ្ជីរង់ចាំជុំបន្ទាប់ក្នុង 30 វិនាទី។ ចង់ដឹងភ្លាម ចុច <strong>ពិនិត្យម្តងទៀត</strong>។</li>")
save(p,s)
