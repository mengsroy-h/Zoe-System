def edit(p, pairs):
    s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1, (p, a[:140], s.count(a))
        s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
edit('.claude/rules/android-push.md', [
 ("«on» needs the phone's own answer too (`checkPermissions()`; the newest answer wins) ⛔ never the saved flag alone.",
  "«on» needs the phone's own answer too (`checkPermissions()`; the newest answer wins) ⛔ never the saved flag alone · that call says «granted» on every Android older than the runtime permission and never reports a blocked channel ➜ a «granted» counts only after the switches in Settings agree, app and channel (`phoneShowsNotifications()` ➜ `ZoeDevice.notifications()`) ⛔ a switch that can't be read (timeout, plugin missing) accuses nobody."),
 ("`tools/audit-tools/zoew/tests/push-client.test.tsx` · `tools/audit-tools/zoew/tests/shop-expiry.test.tsx` · `npm run android:check` · `keygen-notice-test` |",
  "`tools/audit-tools/zoew/tests/push-client.test.tsx` · `tools/audit-tools/zoew/tests/device-info.test.tsx` · `tools/audit-tools/zoew/tests/shop-expiry.test.tsx` · `npm run android:check` · `keygen-notice-test` |"),
])
edit('.claude/rules/ui.md', [
 ("⛔ never over the amount beside it, on the narrowest phone or with Android's larger text · measure text with the app's own web font installed |",
  "⛔ never over the amount beside it, on the narrowest phone or with Android's larger text · the row number and its head stay on one line on every phone (`row-num-long` from the fourth digit) ⛔ a number broken in two reads as another row · measure text with the app's own web font installed |"),
])
edit('docs/HISTORY.md', [
 ("· មូលហេតុពេលវគ្គចប់ · សារពេលអេក្រង់លាក់ (A858–A960)", "· មូលហេតុពេលវគ្គចប់ · សារពេលអេក្រង់លាក់ · 🔔 ពេលទូរស័ព្ទបិទការជូនដំណឹង · លេខរៀងក្នុងបញ្ជី (A858–A962)"),
 ("package ថ្មី · Android native មិនប្រែ · ឯកសារជាប់សោដែលប្រែ", "package ថ្មី · Android native ៖ `DeviceInfoPlugin.java` (A961 ➜ ត្រូវដំឡើង APK ថ្មី) · ឯកសារជាប់សោដែលប្រែ"),
 ("**`src/services/network.ts`** `notifyIfSlow()` ៖ សារលទ្ធផលរង់ចាំពេលទំព័រលាក់ (A960)។\n",
  "**`src/services/network.ts`** `notifyIfSlow()` ៖ សារលទ្ធផលរង់ចាំពេលទំព័រលាក់ (A960)។\n- **`DeviceInfoPlugin.java`** `notifications()` · **`src/features/device-info.ts`** `phoneShowsNotifications()` · `loadDevicePlugin()` · **`src/features/push.ts`** `withPhoneSetting()` ៖ «🔔» សួរកុងតាក់ក្នុង Settings របស់ទូរស័ព្ទ (App និងប្រភេទការជូនដំណឹង) (A961) · **`HistoryRow.tsx`** `row-num-long` · **`src/styles/react-root.css`** `.col-num` · `.row-num-mark` ៖ ល.រ លើបន្ទាត់តែមួយ (A962)។\n"),
 ("- ទូរស័ព្ទតូច ឬអក្សរធំក្នុង Android ៖ Barcode និងលេខទូរស័ព្ទវែងចុះបន្ទាត់ក្នុងក្រឡារបស់វា (មុន ៖ បាំងតម្លៃ)។\n",
  "- ទូរស័ព្ទតូច ឬអក្សរធំក្នុង Android ៖ Barcode និងលេខទូរស័ព្ទវែងចុះបន្ទាត់ក្នុងក្រឡារបស់វា (មុន ៖ បាំងតម្លៃ)។\n- ទូរស័ព្ទទាំងអស់ ៖ ក្បាលតារាង «ល.រ» និងលេខរៀងដល់ ៤ ខ្ទង់នៅលើបន្ទាត់តែមួយ ➜ ជួរឃើញច្រើនជាងបន្តិច (មុន ៖ «900» បែកជា «90» និង «0» · «ល.រ» ចុះ ២ បន្ទាត់) (A962)។\n"),
 ("ក្នុង Settings ➜ «🔔» ប្រាប់ថាបិទ និងវិធីបើកវិញ (មុន ៖ នៅបង្ហាញ «✅ បើករួច»)។ បិទផ្ទាំងចែករំលែក",
  "ក្នុង Settings (ទាំងមូល ឬតែប្រភេទ «ការជូនដំណឹង ZoeW» · គ្រប់ Android រួមទាំង ៨ ដល់ ១២) ➜ «🔔» ប្រាប់ថាបិទ និងវិធីបើកវិញ (មុន ៖ នៅបង្ហាញ «✅ បើករួច») (A909 · A961)។ បិទផ្ទាំងចែករំលែក"),
 ("➜ App មើលមិនឃើញការបិទ។ តេស្ត ២ ធ្លាក់លើកូដចាស់។", "➜ App មើលមិនឃើញការបិទ (កែក្នុង A961)។ តេស្ត ២ ធ្លាក់លើកូដចាស់។"),
])
edit('docs/HISTORY.md', [
 ("· `tools/audit-tools/zoew/tests/bell-over-window.test.tsx` (ថ្មី ១១) · `push-client.test.tsx` ·",
  "· `tools/audit-tools/zoew/tests/bell-over-window.test.tsx` (ថ្មី ១១) · `tools/audit-tools/zoew/tests/push-client.test.tsx` (+៧) · `tools/audit-tools/zoew/tests/device-info.test.tsx` (+២) · `npm run android:check` (+៣) (A961) ·"),
 ("`tools/audit-tools/zoew/tests/list-text-fit-browser.test.ts` (ថ្មី ៧)", "`tools/audit-tools/zoew/tests/list-text-fit-browser.test.ts` (ថ្មី ១៦)"),
 ("- **សកម្មភាពដោយដៃ** ៖ គ្មាន SQL · rules។ ផ្ទៀងលើទូរស័ព្ទ Android ពិត (APK និង Chrome) ៖",
  "- **សកម្មភាពដោយដៃ** ៖ គ្មាន SQL · rules។ ដំឡើង APK ថ្មី (A961) ៖ ទូរស័ព្ទ Android ១២ ឬចាស់ជាង បើ «🔔» បើករួច ➜ Settings ➜ Apps ➜ ZoeW ➜ Notifications ➜ បិទ ➜ ត្រឡប់ទៅ App ➜ «🔔» ប្រាប់ថាបិទ · បើកវិញ ➜ «✅» ដោយខ្លួនឯង។ ផ្ទៀងលើទូរស័ព្ទ Android ពិត (APK និង Chrome) ៖"),
 ("### 2026-12-25 · វគ្គចប់ដោយគ្មានពាក្យ · សារដែលមកពេលទំព័រលាក់ (A959–A960 · ZoeW 2.50.301)\n",
"""### 2026-12-25 · «🔔» ថាបើកទាំងទូរស័ព្ទបិទ · លេខរៀងបែកជា ២ បន្ទាត់ (A961–A962 · ZoeW 2.50.301)

- **A961 · App Android បង្ហាញ «✅ បើករួច» ទាំងទូរស័ព្ទបិទការជូនដំណឹងរបស់ ZoeW (Medium · APK · ការរំលឹកកញ្ចប់ជិតត្រឡប់ និងហាងជិតផុតមិនមកដល់ដោយគ្មាននរណាដឹង · `main` ក៏មាន)**៖ បន្តពីដែនកំណត់របស់ A909។ plugin `@capacitor/push-notifications` ឆ្លើយ `granted` ជានិច្ចលើ Android ចាស់ជាង ១៣ (ឯកសារ Capacitor ប្រាប់ដូចគ្នា) ហើយលើគ្រប់កំណែ មិនប្រាប់ពេលបុគ្គលិកបិទតែប្រភេទការជូនដំណឹង «ការជូនដំណឹង ZoeW»។ វាស់លើ Android ពិត ៧ កំណែ (emulator ក្នុង GitHub Actions · ចុចកុងតាក់ក្នុងអេក្រង់ Settings ពិត) ៖ ១០ · ១១ · ១២ បិទ App ➜ plugin ថា `granted` · ១៣ · ១៤ · ១៥ · ១៦ បិទ App ➜ `prompt` (App បង្ហាញថាបិទ ត្រូវរួចហើយ) · ទាំង ៧ បិទតែ channel ➜ plugin ថា `granted`។ កែ ៖ `ZoeDevice.notifications()` សួរ `NotificationManager.areNotificationsEnabled()` និង `getImportance()` របស់ channel ➜ «granted» រាប់តែពេលកុងតាក់ទាំង ២ បើក ទាំងពេលបង្ហាញស្ថានភាព និងពេលចុច «បើក»។ សួរមិនបាន (កំហុស · ព្យួរ · ចម្លើយទទេ) ➜ មិនចោទ។ ក្រោយកែ ៖ ៧ កំណែឆ្លើយត្រូវគ្រប់ជំហាន (បិទ · បើក · channel បិទ · channel បើក) · lab `droid` លើច្បាប់ចម្លង APK 46/46។
- **A962 · លេខរៀង និងក្បាល «ល.រ» បែកជា ២ បន្ទាត់លើទូរស័ព្ទ (Low · UX · `main` ក៏មាន)**៖ ជួរឈរទី ១ មាន ៦% នៃតារាង = 14.4px (អេក្រង់ 280) ដល់ 23.4px (430) ហើយ padding ២ ខាងយក 4–8px ➜ «ល.រ» ចុះ ២ បន្ទាត់លើទូរស័ព្ទគ្រប់ទំហំ ហើយលេខ ៣ ខ្ទង់ធំៗបែក ៖ «900» លើ 360px ត្រូវការ 17.6px មាន 15.2px ➜ «90» និង «0» = មើលទៅជាជួរផ្សេង។ ហាងដែលមាន ៥០០ កញ្ចប់ឡើងជួបរាល់ថ្ងៃ។ កែ ៖ ដក padding ក្នុងជួរឈរនេះ · ទំហំអក្សរ `min()` តាមទទឹងអេក្រង់ · លេខចាប់ពី ៤ ខ្ទង់ (`row-num-long`) តូចជាងបន្តិច។ `app.css` (ជាប់សោ) មិនប៉ះ។ ក្រោយកែ ៖ 280–430px មួយបន្ទាត់គ្រប់លេខដល់ ៤ ខ្ទង់ រួមទាំងលេខដិតដែលមានសញ្ញាពណ៌ · ក្បាលតារាងទាបជាងមុន 13px លើអេក្រង់ 412px ឡើង។
- **អ្នកយាម** ៖ `tools/audit-tools/zoew/tests/push-client.test.tsx` (+៧ ៖ ៤ ក្នុង ៥ ដំបូងធ្លាក់លើកូដមុន · ២ ទៀតចាប់វគ្គដែលប្តូរខណៈសួរ) · `tools/audit-tools/zoew/tests/device-info.test.tsx` (+២) · `npm run android:check` (+៣ ៖ method ដែល JS ហៅត្រូវមានក្នុង Java) · `tools/audit-tools/zoew/tests/list-text-fit-browser.test.ts` (+៩ ៖ ធ្លាក់ទាំងអស់លើ CSS មុន)។ mutation ៖ A961 ១៤/១៤ · A962 ៦/៦។ ⚠️ តេស្តត្រូវ `import '@capacitor/core'` មុនគេ ៖ ការផ្ទុកលើកដំបូងសរសេរ `window.Capacitor` ជាន់លើការក្លែង។

### 2026-12-25 · វគ្គចប់ដោយគ្មានពាក្យ · សារដែលមកពេលទំព័រលាក់ (A959–A960 · ZoeW 2.50.301)
"""),
])
