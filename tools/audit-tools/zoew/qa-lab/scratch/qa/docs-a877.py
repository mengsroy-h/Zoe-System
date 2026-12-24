import re,json
def load(p): return open(p,encoding='utf-8').read()
def save(p,s): open(p,'w',encoding='utf-8').write(s)
def edit(p,pairs):
    s=load(p)
    for a,b in pairs:
        assert s.count(a)==1,(p,s.count(a),a[:100]); s=s.replace(a,b)
    save(p,s)
p='docs/HISTORY.md'; s=load(p)
line=[l for l in s.split('\n') if l.startswith('### ZoeW [2.50.299]')][0]
assert line.endswith('(A823–A873)'),line[-60:]
new=line.replace('(A823–A873)','(A823–A877)').replace('· ផ្ទាំង Activation Key (','· ផ្ទាំង Activation Key · 🔒 ចាក់សោពេលបើក App (')
assert new!=line and '🔒' in new
last=[l for l in s.split('\n') if l.startswith('- **A873 · ')][0]
edit(p,[
 (line,new),
 ('(A829–A873 · ZoeW 2.50.299)','(A829–A877 · ZoeW 2.50.299)'),
 ("· **`src/platform/niimbot-transport.ts`** `connect()` (A873)។","· **`src/platform/niimbot-transport.ts`** `connect()` (A873) · **`src/features/push.ts`** `nativeOnStatus()` · `checkNativePermission()` · `loadNativePush()` (A874) · **`src/features/app-lock.ts`** `endAppLockExcuse()` ហៅពី `camera.ts` · `palm-sign-camera.ts` · `config-qr.ts` · `biometric.ts` · `push.ts` · `niimbot-transport.ts` · `app-lock-guard.ts` (A875) · **`label-printer.ts`** `PRINTER_PHYSICAL_FAULTS` (A876) · **`src/platform/file-output.ts`** `SHARE_CLOSED_NOTICE` · **`export.ts`** · **`monthly-report.ts`** (A877)។"),
 ("- ផ្ទាំង «🔐 ចុះឈ្មោះឧបករណ៍» ដែលបើកពី ☰ ៖","- 🔒 «ចាក់សោពេលបើក App» ៖ ចេញពី App រួចត្រឡប់មកវិញ ➜ App សុំ PIN ទោះទើបបើកកាមេរ៉ា ស្កេនក្រយៅដៃ/មុខ រើសរូប ឬភ្ជាប់ម៉ាស៊ីនព្រីន (មុន ៖ ចេញក្នុង ១ នាទីក្រោយសកម្មភាពទាំងនោះ ➜ ត្រឡប់មកវិញពេលណាក៏ App បើកភ្លាម គ្មានសោ)។ ប្រអប់សុំសិទ្ធិ និងការខល នៅមិនចាក់សោដដែល។\n- App Android ៖ ទូរស័ព្ទបិទការជូនដំណឹងរបស់ ZoeW ក្នុង Settings ➜ «🔔» ប្រាប់ថាបិទ និងវិធីបើកវិញ (មុន ៖ នៅបង្ហាញ «✅ បើករួច»)។ បិទផ្ទាំងចែករំលែកពេល Export Excel/CSV ➜ App ប្រាប់ថាបិទផ្ទាំង មិនប្រកាសជោគជ័យ។ ម៉ាស៊ីនព្រីនអស់ក្រដាស គម្របបើក ឬថ្មខ្សោយ ➜ «⚡ ផ្ញើលឿន» នៅបើក។\n- ផ្ទាំង «🔐 ចុះឈ្មោះឧបករណ៍» ដែលបើកពី ☰ ៖"),
 ("- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/label-printer.test.ts` (+១៣) · `tools/audit-tools/zoew/tests/niimbot-transport-fast.test.ts` (+២) · ","- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/app-lock-excuse-end.test.ts` (ថ្មី ១៥) · `tools/audit-tools/zoew/tests/export-share-cancel.test.ts` (ថ្មី ១២) · `tools/audit-tools/zoew/tests/palm-sign-camera.test.ts` (+៥) · `tools/audit-tools/zoew/tests/label-printer.test.ts` (+២៥) · `tools/audit-tools/zoew/tests/niimbot-transport-fast.test.ts` (+៥) · "),
 (last,last+"\n"+"\n".join([
  "- **A874 · «🔔» ថា «✅ បើករួច» ទាំងទូរស័ព្ទបិទការជូនដំណឹង (Low · APK · មានក្នុងកំណែមុនដែរ)**៖ App Android ជឿតែកំណត់ត្រារបស់ខ្លួន (`saved.on`) ឯ web សួរ `Notification.permission`។ អ្នកប្រើបិទ ZoeW ក្នុង Settings ➜ ការរំលឹក ៨ ព្រឹកបាត់ស្ងាត់ ហើយ App ថាបើក។ `refreshPushStatus()` សួរ `PN.checkPermissions()` ៖ `denied` ➜ «⛔ ទូរស័ព្ទបដិសេធ…» · អនុញ្ញាតវិញ ➜ ✅ ដោយខ្លួនឯង · ចម្លើយយឺតមិនជាន់ចម្លើយថ្មី ឬការបិទ (`nativePermissionSeq`)។ ដែនកំណត់ ៖ Android ១២ ចុះ plugin ឆ្លើយ `granted` ជានិច្ច ➜ App មើលមិនឃើញការបិទ។ តេស្ត ២ ធ្លាក់លើកូដចាស់។",
  "- **A875 · «🔒 ចាក់សោពេលបើក App» មិនចាក់សោក្រោយសកម្មភាពដែលមិនបានចេញពី App (Medium · សុវត្ថិភាព · មានក្នុងកំណែមុនដែរ)**៖ `noteAppLockExcuse()` លើកលែងការចាកចេញមួយក្នុង ៦០ វិនាទី ដើម្បីឱ្យប្រអប់សុំសិទ្ធិ និងការខលមិនសុំ PIN។ សិទ្ធិមានរួច ឬ iPhone (ផ្ទាំង Face ID · កាមេរ៉ា · រើសរូប មិនបាំង App) ➜ គ្មានអ្វីស៊ីការលើកលែងនោះ ➜ បើក App ដោយក្រយៅដៃ មើលមួយភ្លែត ដាក់ចុះ ហើយអ្នកផ្សេងបើកវិញប៉ុន្មានម៉ោងក្រោយ ➜ ចូលដោយគ្មាន PIN។ វាស់លើ App ពិតក្នុងទូរស័ព្ទក្លែង ៖ បើកកាមេរ៉ា ១.៦ វិនាទី ➜ Home ➜ ត្រឡប់មក ➜ មិនចាក់សោ។ កែ ៖ `noteAppLockExcuse()` ប្រគល់ត្រា ហើយ `endAppLockExcuse(ត្រា)` បញ្ចប់វាពេល `getUserMedia` · ក្រយៅដៃ · Bluetooth · សិទ្ធិជូនដំណឹង · ទីតាំងឆ្លើយ (ជោគជ័យ ឬបដិសេធ) និងពេលប្រអប់ឯកសារ `change`/`cancel`; ត្រាចាស់មិនលុបការលើកលែងថ្មីរបស់ការខល។ នៅដដែល ៖ ការខល · បោះពុម្ព · ចែករំលែក · ដំឡើង APK (ចេញពី App ពិត)។ តេស្ត ១៨ ធ្លាក់លើកូដចាស់។",
  "- **A876 · គម្របម៉ាស៊ីនព្រីនបើកម្តង ➜ «⚡ ផ្ញើលឿន» បិទរហូតភ្ជាប់ឡើងវិញ (Low · មានក្នុងកំណែមុនដែរ)**៖ ការងារធ្លាក់ពេល ⚡ ➜ App សន្មតថាម៉ាស៊ីនទទួលកញ្ចប់ធំមិនបាន ➜ ប្តូររមូរក្រដាសម្តង ស្លាកទាំងអស់ក្រោយមកយឺត ផ្ទុយនឹងសំណើ «print label ឲ្យលឿនបំផុត»។ ម៉ាស៊ីនប្រាប់មូលហេតុរូបវន្ត (គម្រប · ក្រដាស · ថ្ម · កម្តៅ ៖ `PRINTER_PHYSICAL_FAULTS`) ➜ ⚡ នៅបើក; កំហុសទិន្នន័យ រវល់ ឬខ្សែ ➜ ធ្លាក់ទៅម្តងមួយជួរដដែល។ តេស្ត ៨ ធ្លាក់លើកូដចាស់។",
  "- **A877 · បិទផ្ទាំងចែករំលែក ➜ App នៅតែថា «✅ Export ជោគជ័យ» (Low · APK · មានក្នុងកំណែមុនដែរ)**៖ ឯកសារនៅតែក្នុងថតឯកជនរបស់ App រហូតអ្នកប្រើជ្រើសកន្លែងរក្សាទុក។ `shareNativeFile()` លេបសញ្ញាបោះបង់ ➜ Excel · CSV · របាយការណ៍ខែ ប្រកាសជោគជ័យដោយគ្មានឯកសារ។ ឥឡូវវាប្រគល់ `false` ➜ `SHARE_CLOSED_NOTICE` (អត្ថបទមានលក្ខខណ្ឌ ព្រោះ Android ក៏ប្រាប់ «canceled» ពេលគោលដៅជាផ្ទាំងតូចពីលើ App)។ តេស្ត ៣ ធ្លាក់លើកូដចាស់។",
 ])),
])
edit('.claude/rules/security-license.md',[
 ("  when a prompt can appear (`checkPermissions()` neither granted nor denied) (`tools/audit-tools/zoew/tests/native/app-lock-away.test.tsx` · `tools/audit-tools/zoew/tests/push-client.test.tsx`).\n",
  "  when a prompt can appear (`checkPermissions()` neither granted nor denied) (`tools/audit-tools/zoew/tests/native/app-lock-away.test.tsx` · `tools/audit-tools/zoew/tests/push-client.test.tsx`).\n"
  "  An excuse ends with its operation: `endAppLockExcuse(stamp)` once the camera, finger, Bluetooth, push or location request settles and when a file\n"
  "  input reports `change`/`cancel` ⛔ never leave the stamp behind an operation that did not hide the app; an older stamp never ends a newer excuse\n"
  "  (`tools/audit-tools/zoew/tests/app-lock-excuse-end.test.ts`). Calls, print, share and the APK installer keep the whole window.\n"),
])
edit('.claude/rules/scanning.md',[
 ("a task failing under ⚡ falls back to row-by-row until reconnect ·","a task failing under ⚡ falls back to row-by-row until reconnect, except a physical fault the printer itself names (`PRINTER_PHYSICAL_FAULTS`: cover, paper, battery, heat) ·"),
])
edit('ZoeW/README.md',[
 ("  ស្កេនជីវមាត្រ · សុំសិទ្ធិកាមេរ៉ា · Export PDF។ ការលើកលែងប្រើ **តែជុំនោះមួយ**។\n","  ស្កេនជីវមាត្រ · សុំសិទ្ធិកាមេរ៉ា · Export PDF។ ការលើកលែងប្រើ **តែជុំនោះមួយ** ហើយចប់ភ្លាម\n  ពេលកាមេរ៉ាបើក ការស្កេនជីវមាត្រ ឬការរើសឯកសារចប់ ➜ ចេញពី App ក្រោយនោះ ត្រូវវាយ PIN។\n"),
])
edit('ZoeW/public/guide.html',[
 ("ព្រីនមិនចេញពេល ⚡ បើក ➜ App ផ្ញើម្តងមួយជួររហូតដល់ភ្ជាប់ម្តងទៀត។</li>","ព្រីនមិនចេញពេល ⚡ បើក ដោយម៉ាស៊ីនមិនប្រាប់ថា អស់ក្រដាស គម្របបើក ឬថ្មខ្សោយ ➜ App ផ្ញើម្តងមួយជួររហូតដល់ភ្ជាប់ម្តងទៀត។</li>"),
])
p='tools/audit-tools/repository-file-coverage.json'; t=load(p); d=json.loads(t)
print(type(d), list(d)[:4])
