import re
R='/tmp/claude-0/s/055719161725/scratchpad/pr510/'
def edit(path, pairs):
    p=R+path; s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(path,s.count(a),a[:110]); s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)

edit('docs/HISTORY.md',[
 ('«🔎 មើលលេខ» ពេល ZTO យឺត (A823–A864)','«🔎 មើលលេខ» ពេល ZTO យឺត · «🔔» ពីលើផ្ទាំងដែលកំពុងប្រើ (A823–A866)'),
 ('**`phone-view.ts`** `putPhoneViewEntry()` (A864)។\n','**`phone-view.ts`** `putPhoneViewEntry()` (A864)។\n'
  '- **`src/app/lifecycle/layers.ts`** `closeTopmostLayer()` · **`web-back.ts`** `backLayerOpen()` · **`native-shell.ts`** `handleNativeBack()` · **`modal-focus-trap.ts`** `focusTrapLayer()` · **`scanner-input.ts`** `scannerHoldScope()` · **`src/features/notifications.ts`** `openNotifyDrawer()` (A865) · **`src/features/push.ts`** `subscribeWeb()` (A866)។\n'),
 ('- Android (Chrome · PWA) ៖ Back បិទម៉ឺនុយ ➜ ប្រអប់ ➜ របា Slide ម្តងមួយ · ','- Android (Chrome · PWA) ៖ Back បិទម៉ឺនុយ ➜ របា Slide ➜ ប្រអប់ ម្តងមួយ · '),
 ('- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/phone-view-scan.test.ts` · ',
  '- ចុចការជូនដំណឹងលើទូរស័ព្ទ ឬកុំព្យូទ័រ ខណៈផ្ទាំងមួយកំពុងបើក ➜ «🔔» បើកពីលើ ៖ Back និង Escape បិទ «🔔» មុន ហើយផ្ទាំងក្រោមនៅដដែល ទាំងលេខដែលវាយ និងរូប Sign · លេខដែលវាយ ឬស្កេន មិនចូលផ្ទាំងដែលនៅក្រោម (មុន ៖ Back បិទផ្ទាំងក្រោម ➜ លេខ និងរូប Sign បាត់ ខណៈ «🔔» នៅបើក · លើផ្ទាំងកញ្ចប់ និងផ្ទាំងចូល Back មិនបិទ «🔔»)។\n'
  '- «🔔 បើកការជូនដំណឹង» ពេលដាច់អ៊ីនធឺណិត ➜ «⚠️ បើកការជូនដំណឹងមិនបាន — ពិនិត្យអ៊ីនធឺណិត រួចសាកម្តងទៀត» (មុន ៖ «Server មិនទាន់កំណត់ការជូនដំណឹង — សូមទាក់ទងអ្នកលក់»)។\n'
  '- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/bell-over-window.test.tsx` (ថ្មី ១១) · `push-client.test.tsx` · `tools/audit-tools/zoew/tests/phone-view-scan.test.ts` · '),
 ('ចុច Back ម្តងទៀត ➜ App បង្រួម · ម៉ាស៊ីនស្កេនពិត','ចុច Back ម្តងទៀត ➜ App បង្រួម · ចុចការជូនដំណឹងពេលប្រអប់កញ្ចប់បើក ➜ Back ➜ «🔔» បិទ ប្រអប់នៅដដែល · ម៉ាស៊ីនស្កេនពិត'),
 ('(A829–A864 · ZoeW 2.50.299)','(A829–A866 · ZoeW 2.50.299)'),
 ('- **A864 · «🔎 មើលលេខ» ៖ ចម្លើយ ZTO យឺតជាន់លេខ',
  '- **A865 · ចុចការជូនដំណឹងខណៈផ្ទាំងបើក ➜ Back · focus · ស្កេន បម្រើផ្ទាំងដែលមើលមិនឃើញ (Medium · backend ទាំង ២ · មានក្នុងកំណែមុនដែរ)**៖ ☰ និង 🔔 គូរពីលើផ្ទាំងទាំងអស់ (`z-index` 1201 ធៀប 1000) តែកូដគិតថាផ្ទាំងនៅលើ ➜ Back និង Escape បិទផ្ទាំងដែលនៅក្រោម (រូប Sign និងលេខដែលវាយបាត់ដោយមិនដឹង) · លើផ្ទាំងដែល Back មិនបិទ (កញ្ចប់ · ចូលគណនី) «🔔» បិទមិនបានដោយ Back ហើយ APK បង្រួម App · Tab ទៅប៊ូតុងដែលមើលមិនឃើញ · លេខដែលវាយចូលប្រអប់ក្រោម (ពាក្យសម្ងាត់ · តម្លៃ) · ការស្កេនលើ «📋 បញ្ចូលច្រើន» បាត់គ្មានសារ ហើយ Enter ចុចប៊ូតុងដែល focus · ការស្កេនលើ Sign ធ្វើការងារក្រោម «🔔»។ មូលហេតុ ៖ អ្នកសម្រេចស្រទាប់ ៤ កន្លែង (`closeTopmostLayer()` · `backLayerOpen()` · `handleNativeBack()` · `focusTrapLayer()`) ដាក់ផ្ទាំងមុនរបា។ App ពិត ផ្ទាំងទាំងអស់ × កុំព្យូទ័រ និង Android ៖ មុនកែខុស ២៨២/៧៩០ (Back បិទផ្ទាំងក្រោម ៧០ ករណី = ផ្ទាំង ៣៥ × ២ ឧបករណ៍) · ក្រោយកែ ០/៨៦០។ តេស្តថ្មីធ្លាក់លើកូដមុន ៨/១១ (៣ ជា control)។ តេស្ត `web-back` ២ ករណីដែល A824 សរសេរតាមលំដាប់ខុស (ប្រអប់មុនរបា) ត្រូវកែតាមអ្វីដែលមើលឃើញ។\n'
  '- **A866 · បើកការជូនដំណឹងពេលដាច់អ៊ីនធឺណិត ➜ ប្រាប់ឲ្យទាក់ទងអ្នកលក់ (Low · web/PWA · មានក្នុងកំណែមុនដែរ)**៖ `fetchPushConfig()` ត្រឡប់ `null` ទាំងពេលអានមិនបាន ទាំងពេល Server ឆ្លើយខុស ➜ `subscribeWeb()` អានវាថា «Server មិនទាន់កំណត់»។ ឥឡូវ `null` ➜ `error` (ពិនិត្យអ៊ីនធឺណិត) · Server ឆ្លើយថាគ្មាន VAPID ➜ `server-off` ដដែល។ តេស្តថ្មីធ្លាក់លើកូដមុន ២ (គ្មានបណ្តាញ · HTTP 502)។ App ពិតជាមួយ Function `push` · `push-cron` ពិត និងសារ Push ពិតរបស់ Chrome ៖ បើក · បិទ · បដិសេធ · អនុញ្ញាតវិញក្នុង Settings · Server បិទ · ដាច់ · រំលឹកម៉ោង ៨ · ចុចសារ · «📦» «📤» ទំព័រ ២០ ជួរ ➜ កុំព្យូទ័រ · Android ២ ទំហំ · tablet គ្មានការធ្លាក់។\n'
  '- **A864 · «🔎 មើលលេខ» ៖ ចម្លើយ ZTO យឺតជាន់លេខ'),
])
edit('.claude/rules/ui.md',[
 ('the app lock screen while locked, else the topmost modal, else the open ☰ or 🔔 drawer): a `focusin`',
  'the app lock screen while locked, else the open ☰ or 🔔 drawer, else the topmost modal; a drawer is drawn above every modal and a pressed push opens 🔔 over the window in use ➜ `closeTopmostLayer()` · `backLayerOpen()` · `handleNativeBack()` · the scanner keep the same order and that window stays as it was ⛔ never a modal before an open drawer): a `focusin`'),
 ('`tools/audit-tools/zoew/tests/modal-backdrop-keep.test.tsx` · `tools/audit-tools/zoew/tests/modal-focus-trap.test.ts` ·',
  '`tools/audit-tools/zoew/tests/modal-backdrop-keep.test.tsx` · `tools/audit-tools/zoew/tests/modal-focus-trap.test.ts` · `tools/audit-tools/zoew/tests/bell-over-window.test.tsx` ·'),
])
edit('.claude/rules/android-push.md',[
 ('Back on a root screen (`ROOT_SCREEN_MODALS`: login · activation, both `noDismiss`) minimizes the app; other','Back on a root screen (`ROOT_SCREEN_MODALS`: login · activation, both `noDismiss`; no drawer over it) minimizes the app; other'),
 ('exactly while `backLayerOpen()` (menu · modal · drawer; not app lock, session check or a root screen)','exactly while `backLayerOpen()` (menu · drawer · modal; not app lock, session check or a bare root screen)'),
 ('· accept tokens only when the user wants it on · status tells the truth ·','· accept tokens only when the user wants it on · status tells the truth (an unread `?op=config` — no internet · 5xx — is `error` ⛔ never `server-off`, which sends staff to the seller) ·'),
])
edit('.claude/rules/scanning.md',[
 ('(`scannerHoldScope()`; a select or a date/time input counts as a field:','(`scannerHoldScope()`; under an open 🔔 «📋 បញ្ចូលច្រើន» and Sign count as any other modal; a select or a date/time input counts as a field:'),
])
edit('docs/zoew/EXTENDING.md',[('- **ស្រទាប់** (ម៉ឺនុយ · ប្រអប់ · របា Slide) ៖ `closeTopmostLayer()`','- **ស្រទាប់** (ម៉ឺនុយ ➜ របា Slide ➜ ប្រអប់ ៖ លំដាប់ដែលមើលឃើញ) ៖ `closeTopmostLayer()`')])
edit('ZoeW/README.md',[
 ('- **ប៊ូតុង Back** ៖ បិទម៉ឺនុយ/ប្រអប់/របា Slide ជាមុន ➜','- **ប៊ូតុង Back** ៖ បិទម៉ឺនុយ/របា Slide/ប្រអប់ ជាមុន ➜'),
 ('  Android ៖ Back បិទម៉ឺនុយ/ប្រអប់/របា Slide ម្តងមួយដូចគ្នា ➜','  Android ៖ Back បិទម៉ឺនុយ/របា Slide/ប្រអប់ ម្តងមួយដូចគ្នា ➜'),
])
edit('docs/zoew/ANDROID.md',[
 ('Android Chrome · PWA ៖ បិទម៉ឺនុយ/ប្រអប់/របា Slide ម្តងមួយ (','Android Chrome · PWA ៖ បិទម៉ឺនុយ/របា Slide/ប្រអប់ ម្តងមួយ ('),
 ('| បិទម៉ឺនុយ/ប្រអប់/របា Slide ➜ **ប្រវត្តិថយក្រោយ**','| បិទម៉ឺនុយ/របា Slide/ប្រអប់ ➜ **ប្រវត្តិថយក្រោយ**'),
 ('| ៦ | Back ៖ ម៉ឺនុយ · ប្រអប់ · របា Slide · ទំព័រ/របៀបស្កេន |','| ៦ | Back ៖ ម៉ឺនុយ · របា Slide · ប្រអប់ · ទំព័រ/របៀបស្កេន |'),
])
edit('ZoeW/public/guide.html',[('ចុចលើការជូនដំណឹង ➜ បើកផ្ទាំងនេះ។','ចុចលើការជូនដំណឹង ➜ បើកផ្ទាំងនេះ ពីលើអ្វីដែលអ្នកកំពុងធ្វើ (បិទវិញ ➜ ប្រអប់ដែលបើកនៅ និងលេខដែលវាយ នៅដដែល)។')])
edit('ZoeW/public/announcements.json',[
 ('Back លើ Android (Chrome) ៖ បិទម៉ឺនុយ ប្រអប់ ឬរបាចំហៀង ម្តងមួយ · ប្រអប់កញ្ចប់ដែលកំពុងវាយលេខ នៅបើក','Back លើ Android (Chrome) ៖ បិទម៉ឺនុយ របាចំហៀង ឬប្រអប់ ម្តងមួយ · ប្រអប់កញ្ចប់ដែលកំពុងវាយលេខ នៅបើក · ចុចការជូនដំណឹង ៖ «🔔» បើកពីលើ ហើយការងារខាងក្រោមនៅដដែល'),
])
edit('tools/audit-tools/repository-file-coverage.json',[
 ('    "tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx": {\n      "policy": "zoew-self-verification"\n    },\n',
  '    "tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx": {\n      "policy": "zoew-self-verification"\n    },\n    "tools/audit-tools/zoew/tests/bell-over-window.test.tsx": {\n      "policy": "zoew-self-verification"\n    },\n'),
])
