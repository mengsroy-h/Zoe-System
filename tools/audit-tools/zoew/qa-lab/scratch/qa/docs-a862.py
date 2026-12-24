import json,re
def sub(p,pairs):
    s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(p,a[:120],s.count(a))
        s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
H='docs/HISTORY.md'
s=open(H,encoding='utf-8').read()
head=re.search(r'^### ZoeW \[2\.50\.299\].*$',s,re.M).group(0)
assert head.endswith('(A823–A849)')
sub(H,[
 (head, head.replace('· ការស្តារ និងស្កេនដែលដាច់ពាក់កណ្តាល (A823–A849)','· ការស្តារ និងស្កេនដែលដាច់ពាក់កណ្តាល · ផ្ទាំង browser ២ · បើក App ពេលអ៊ីនធឺណិតយឺត (A823–A862)')),
 ("`burstField()` · `burstLostItsField()` (A857) · **`refs.ts`** `replaceFieldText()`។\n",
  "`burstField()` · `burstLostItsField()` · `leftWindowOf()` (A857) · **`refs.ts`** `replaceFieldText()`។\n"
  "- **`src/services/firebase-auth-owner.ts`** `setPersistence()` · `askAuthStorage()` · **`public/firebase-loader.js`** (A858) · **`src/features/auth.ts`** `recoverStuckAuth()` · `attemptAuthStorageRecovery()` · **`src/ui/toast.ts`** `liveToastState('start')` (A859) · **`src/features/scan-action.ts`** `pendingScanSession.early` · **`db-listeners.ts`** `emptyViewMessage()` · **`src/ui/entry-list.ts`** · **`PageEntry.tsx`** · **`phone-view.ts`** · **`locker-assign.ts`** · **`trash.ts`** · **`src/services/scan-pending.ts`** (A860) · **`auth.ts`** `closeLocalSession()` · `logoutApp()` · **`app-lock.ts`** `forgetAppLockPin()` (A861) · **`scan-queue.ts`** `persistScanQueue()` (A862)។\n"),
 ("- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/supabase-scan-lost-request.test.ts` (ថ្មី ១៤)",
  "- ZoeW បើកក្នុងផ្ទាំង browser ២ ៖ ហាង Firebase ➜ ផ្ទាំងទាំង ២ នៅចូលប្រព័ន្ធពេលបើកផ្ទាំងថ្មី ឬ Refresh (មុន ៖ ផ្ទាំងម្ខាងត្រូវចាកចេញ) · ជួរ «📥» ➜ លេខដែលស្កេនក្នុងផ្ទាំងម្ខាងនៅដដែលពេលផ្ទាំងម្ខាងទៀតស្កេន ឬបញ្ចូល (មុន ៖ លេខទាំងនោះបាត់ពេលបើក App វិញ) · ផុតវគ្គ ៤ ម៉ោង ➜ ឈ្មោះ និងពាក្យសម្ងាត់ដែលចងចាំនៅបំពេញក្នុងផ្ទាំងទាំង ២ · «ចាកចេញ» ➜ លុបចេញពីផ្ទាំងទាំង ២ (មុន ៖ ផ្ទុយគ្នា)។\n"
  "- បើក App ពេលអ៊ីនធឺណិតយឺត (Firebase · Server ចូលគណនីមិនឆ្លើយក្នុង ៨ វិនាទី) ➜ «🔄 អ៊ីនធឺណិតយឺត — កំពុងបើកគណនីរបស់អ្នក មិនបាច់ចូលឡើងវិញទេ...» ហើយគណនីបើកដោយឯងពេលបណ្តាញមកវិញ (មុន ៖ App លុបការចូលប្រើ ហើយសុំពាក្យសម្ងាត់ម្តងទៀត)។\n"
  "- គណនីមិនទាន់បើករួច ៖ កញ្ចប់ដែលស្កេន និងលេខដែលវាយនៅដដែល ➜ រក្សាទុកបានភ្លាមពេលគណនីមកដល់ (មុន ៖ «ហាង ឬគណនីបានប្តូរ» ហើយត្រូវស្កេនម្តងទៀត) · បញ្ជីកញ្ចប់ · Locker · «🔎 មើលលេខ» · ធុងសំរាម ➜ «⏳ ទិន្នន័យមិនទាន់មកដល់គ្រប់» (មុន ៖ «មិនទាន់មានកញ្ចប់» ឬ «រកមិនឃើញ» ទាំងកញ្ចប់មាន)។ ស្វែងរកក្នុងបញ្ជីកញ្ចប់ ឬ Locker ហើយគ្មានអ្វីត្រូវ ➜ «រកមិនឃើញកញ្ចប់ដែលត្រូវនឹងការស្វែងរកនេះទេ» (មុន ៖ «មិនទាន់មានកញ្ចប់បញ្ចូលថ្ងៃនេះទេ»)។\n"
  "- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/two-tabs-login-browser.test.ts` (ថ្មី ៩ · SDK Auth ពិត) · `tools/audit-tools/zoew/tests/scan-before-account.test.tsx` (ថ្មី ១៩) · `tools/audit-tools/zoew/tests/two-tabs-signout-memory.test.tsx` (ថ្មី ៤) · `auth-flow-race.test.ts` · `tools/audit-tools/zoew/tests/supabase-scan-lost-request.test.ts` (ថ្មី ១៤)"),
 ("ឱ្យជ្រៅ និងគ្រប់ជ្រុងជ្រោយ» (A829–A857 · ZoeW 2.50.299)","ឱ្យជ្រៅ និងគ្រប់ជ្រុងជ្រោយ» (A829–A862 · ZoeW 2.50.299)"),
 ("1200ms ≈ 20 វិនាទីក្នុងមួយ Barcode · Supabase 0.5–1.2 វិនាទី)។ បញ្ហា ២១ ខាងក្រោមត្រូវបង្កើតឡើងវិញមុនកែ។",
  "1200ms ≈ 20 វិនាទីក្នុងមួយ Barcode · Supabase 0.5–1.2 វិនាទី) · App បើកក្នុងផ្ទាំង browser ២ លើឧបករណ៍តែមួយ (ចូល · ចាកចេញ · Refresh · ផុតវគ្គ · លុយ និង Barcode ព្រមគ្នា) · បើក App ពេល Server ចូលគណនីយឺត ឬគាំង។ បញ្ហាខាងក្រោមទាំងអស់ត្រូវបង្កើតឡើងវិញមុនកែ។"),
])
