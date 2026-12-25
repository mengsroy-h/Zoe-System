R='/tmp/claude-0/s/055719161725/scratchpad/pr510/'
def edit(p,pairs):
    s=open(R+p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(p,s.count(a),a[:110]); s=s.replace(a,b)
    open(R+p,'w',encoding='utf-8').write(s)
T='`tools/audit-tools/zoew/tests/'
edit('docs/HISTORY.md',[
 ('🩺 និងធុងសំរាមពេលសម្អាត (A858–A934 · A936–A942)','🩺 និងធុងសំរាមពេលសម្អាត (A858–A942)'),
 ('`importZtoListRows()` ១ កន្លែង (A926 · ឯកសារជាប់សោ)។\n','`importZtoListRows()` ១ កន្លែង (A926 · ឯកសារជាប់សោ) · **`src/features/app-lock.ts`** `askForgetAppLockPin()` + `AppLockScreen.tsx` `ForgotPinCard` · **`src/features/biometric.ts`** · **`src/features/license.ts`** `repairSeatEnrollmentIdentity()` · **`src/features/stats-modals.ts`** `submitManualAdjustment()` · `renameShopDevice()` · **`src/ui/ask.ts`** ផ្លូវបម្រុងផ្ទៀងទិន្នន័យម្តងទៀតដូចផ្ទាំង (A935)។\n'),
 ('«📥 ទាញបញ្ជីចូលជួរ» ពី Sheet ៖ ផ្ទាំងសួររបស់ App ➜ ម៉ាស៊ីនស្កេនមិនឆ្លើយជំនួស។\n','«📥 ទាញបញ្ជីចូលជួរ» ពី Sheet · បិទការចូលដោយក្រយៅដៃ · ជួសជុលកូនសោឧបករណ៍ · កែស្ថិតិខែចាស់ · លុបឈ្មោះទូរស័ព្ទ ៖ ផ្ទាំងសួររបស់ App ➜ ម៉ាស៊ីនស្កេនមិនឆ្លើយជំនួស។\n- អេក្រង់ចាក់សោ ៖ «ភ្លេច PIN?» ➜ កាតចាក់សោសួរដោយខ្លួនឯង · «ត្រឡប់ក្រោយ» ឬ Enter ➜ ប្រអប់ PIN វិញ · មានតែ «លុប PIN ហើយចាកចេញ» ដែលលុប PIN។\n'),
 ('- អ្នកយាម ៖ '+T+'trash-cleanup-pace.test.ts` (ថ្មី ១៤)','- អ្នកយាម ៖ '+T+'ask-dialog-scanner.test.tsx` (+១៩ · បញ្ជីកន្លែងដែលអនុញ្ញាត `confirm()` និង `prompt()` ជាប់សោ) · '+T+'app-lock-ownership-fixes.test.ts` (+៥) · `biometric-unlock-test` · '+T+'trash-cleanup-pace.test.ts` (ថ្មី ១៤)'),
 ('scanner-guarded-boxes.test.tsx` (ថ្មី ៩០)','scanner-guarded-boxes.test.tsx` (ថ្មី ៩៩)'),
 ('`app-lock-test` (+៣ · បញ្ជីរើសរូប','`app-lock-test` (+៧ · បញ្ជីរើសរូប'),
 ('**៖ ព្រំដែនដែល A814 ទុក។','**៖ ព្រំដែនដែល A814 ទុក (កន្លែងដែលនៅសល់ ➜ A935)។'),
 ('នៅប្រើ `confirm()`។\n','នៅប្រើ `confirm()` (ប្តូររួចក្នុង A858 · A879 · A926 · A935)។\n'),
 ('### 2026-12-25 · QA ម៉ាស៊ីនស្កេន ៖ ស្កេនលើអេក្រង់ចាក់សោ · PIN · ចូលប្រព័ន្ធ · តម្លៃ (A934 · ZoeW 2.50.301)\n','### 2026-12-25 · QA ម៉ាស៊ីនស្កេន ៖ ស្កេនលើអេក្រង់ចាក់សោ · PIN · ចូលប្រព័ន្ធ · តម្លៃ · សំណួរ `confirm()` ចុងក្រោយ (A934–A935 · ZoeW 2.50.301)\n\n- **A935 · សំណួរ ៥ កន្លែងចុងក្រោយនៅប្រើ `confirm()` ➜ Enter របស់ម៉ាស៊ីនស្កេនឆ្លើយ «OK» (Medium · «ភ្លេច PIN?» លុប PIN ហើយចាកចេញ · `main` ក៏មាន)**៖ `confirm()` របស់ browser ទទួលគ្រាប់ចុចដោយ `noteScannerKeyDown()` មិនឃើញ ➜ Barcode ដែលស្កេនបន្ទាប់ពីប្រអប់លេច = យល់ព្រម ៖ PIN ត្រូវលុប ឧបករណ៍ចាកចេញ ហើយការងារ Sign ដែលអ៊ិនគ្រីបដោយ PIN នោះអានមិនបាន · សោក្រយៅដៃបិទ · កូនសោឧបករណ៍ត្រូវជំនួស (អ្នកលក់ត្រូវអនុម័តឡើងវិញ) · ស្ថិតិលុយខែចាស់ត្រូវកែ · ឈ្មោះទូរស័ព្ទបាត់។ កែ ៖ ៤ កន្លែងប្រើ `askInApp()` ហើយផ្ទៀងម្តងទៀតក្រោយយល់ព្រម (សោនៅបើក · Key និងផ្ទាំងដដែល · ចំនួនក្នុងប្រអប់ដដែល · ឈ្មោះដដែល)។ «ភ្លេច PIN?» មិនអាចប្រើផ្ទាំងនោះទេ ព្រោះផ្ទាំងទាំងអស់លាក់ពេល App ចាក់សោ ➜ សំណួរជាផ្នែកនៃកាតចាក់សោ ៖ focus លើ «ត្រឡប់ក្រោយ» · ម៉ាស៊ីនស្កេនមិនចុចប៊ូតុងណា · ចុច ២ ដងលឿនលើ «ភ្លេច PIN?» មិនដល់ប៊ូតុងលុប · សោថ្មី ឬការដោះសោលុបសំណួរ។ ផ្លូវបម្រុងរបស់ `askInApp()` (ផ្ទាំងមិនទាន់ mount) ធ្លាប់ធ្វើភ្លាមក្រោយ «OK» ដោយមិនផ្ទៀងទិន្នន័យ ➜ ផ្ទៀងដូចគ្នា។ `prompt()` នៅតែ ២ កន្លែង (ឈ្មោះទូរស័ព្ទ · Barcode សាកល្បងរបស់ Lookup) ៖ អក្សរដែលស្កេនចូលឃើញក្នុងប្រអប់ ហើយកែបាន។ វាស់លើ App ពិត (lab `forget` · `asktwo` · `bio`) ៖ ៥ ទំហំអេក្រង់ ស្កេន ៨ ដងពេលសំណួរបើក ➜ PIN និងគណនីនៅដដែល។ តេស្ត ៖ ១៧ ករណីក្រហមលើកូដមុន · mutation ២៨។\n'),
])
edit('.claude/rules/ui.md',[
 ('⛔ close · delete · drop · bulk-import questions, and any question that appears after a wait, go through `askInApp()` (`askModal`), never `confirm()`: a scanner\'s Enter accepts the browser\'s own dialog unseen by `noteScannerKeyDown()`; «ត្រឡប់ក្រោយ» holds focus,',
  '⛔ every question goes through `askInApp()` (`askModal`), never `confirm()`: a scanner\'s Enter accepts the browser\'s own dialog unseen by `noteScannerKeyDown()` (the guard lists the only calls left: its fallback before mount and the unreachable branch of `removeSingleBarcode()`); on the lock screen, where windows are hidden, the question is part of the card (`askForgetAppLockPin()`); «ត្រឡប់ក្រោយ» holds focus,'),
])
edit('.claude/rules/security-license.md',[
 ('"ភ្លេច PIN?" exit required.','"ភ្លេច PIN?" exit required: the card asks first, and only its second button deletes the PIN and signs out.'),
])
edit('ZoeW/public/announcements.json',[
 ('លុបទិន្នន័យក្នុង Sheet ទាំងអស់ លុប Sign ដែលរង់ចាំ និងបញ្ចូលបញ្ជី ZTO ៖ ម៉ាស៊ីនស្កេនមិនអាចឆ្លើយជំនួសអ្នក','លុបទិន្នន័យក្នុង Sheet ទាំងអស់ លុប Sign ដែលរង់ចាំ បញ្ចូលបញ្ជី ZTO និង «ភ្លេច PIN?» ៖ ម៉ាស៊ីនស្កេនមិនអាចឆ្លើយជំនួសអ្នក'),
])
