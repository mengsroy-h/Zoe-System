import re,json
def load(p): return open(p,encoding='utf-8').read()
def save(p,s): open(p,'w',encoding='utf-8').write(s)
p='docs/HISTORY.md'; s=load(p)
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90])
    s=s.replace(a,b)
line=[l for l in s.split('\n') if l.startswith('### ZoeW [2.50.299]')][0]
assert 'A823–A870' in line,line[-200:]
rep(line,line.replace('A823–A870','A823–A871'))
rep('(A829–A870 · ZoeW 2.50.299)','(A829–A871 · ZoeW 2.50.299)')
rep("**`src/core/view-state.ts`** `activationAsksKey` (A869 · A870)។","**`src/core/view-state.ts`** `activationAsksKey` (A869 · A870) · **`src/services/connection.ts`** `syncVerifiedTime()` · `observeNativeTime()` (A871)។")
old="- ផ្ទាំង «🔐 ចុះឈ្មោះឧបករណ៍» ដែលបើកពី ☰ ៖"
rep(old,"- ហាង Firebase ៖ បើក App (ឬទូរស័ព្ទភ្ញាក់) នៅកន្លែងអ៊ីនធឺណិតមិនដើរ រួចអ៊ីនធឺណិតត្រឡប់មកវិញ ➜ ហាងបើកឯងភ្លាមពេល database ភ្ជាប់ (មុន ៖ ផ្ទាំង «ផ្ទៀងផ្ទាត់វគ្គ» នៅបាំងរហូតដល់ ៥៥ វិនាទីទៀត លុះត្រាតែចុច «ផ្ទៀងផ្ទាត់ម្ដងទៀត»)។\n"+old)
g="- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/activation-window.test.tsx` (ថ្មី ៣១) · "
rep(g,"- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/native-server-clock-bridge.test.ts` (+៦) · `tools/audit-tools/zoew/tests/activation-window.test.tsx` (ថ្មី ៣១) · ")
a870=[l for l in s.split('\n') if l.startswith('- **A870 · ')][0]
rep(a870,a870+"\n- **A871 · អ៊ីនធឺណិតត្រឡប់មកវិញ ➜ ហាងនៅបាំងរហូតដល់ ៥៥ វិនាទី (Medium · Firebase · មានក្នុងកំណែមុនដែរ)**៖ ទូរស័ព្ទប្រាប់ថា «មានអ៊ីនធឺណិត» ទាំងដែលខ្សែមិនដើរ ➜ សំណើម៉ោង Server ដំបូងបរាជ័យ ➜ សំណើបន្ទាប់រង់ចាំចន្លោះ ៣០ វិនាទី ហើយអ្នកសួរមានតែការពិនិត្យវគ្គរាល់ ៦០ វិនាទី ទោះ database ភ្ជាប់វិញហើយ។ App ពិតជាមួយ SDK Firebase ពិត ៖ ខ្សែត្រឡប់មកក្រោយ ៦ និង ១៥ វិនាទី ➜ database ភ្ជាប់ក្នុង ០,២–១,១ វិនាទី តែហាងបើកក្រោយ ៥៤,៩ និង ៤៥,៩ វិនាទី។ ឥឡូវការភ្ជាប់របស់ database សួរម៉ោងភ្លាម · ការសួរដែលមកខណៈសំណើចាស់នៅព្យួរ ត្រូវសួរម្តងទៀតពេលសំណើនោះចប់ ➜ ហាងបើកក្រោយ database ០–១,៣ វិនាទី លើខ្សែដែលបដិសេធ · ក្រោយខ្សែដែលស្ងាត់ (ព្យួរ) ក្នុង ៦,៣ វិនាទី។ ខ្សែដាច់ភ្ជាប់ច្រើនដងមិនបង្កើនសំណើ បើម៉ោងទុកចិត្តបានរួច។ មុនកែ តេស្តថ្មីធ្លាក់ ៤/៦ (២ ជា control)។")
save(p,s)
p='.claude/rules/network.md'; s=load(p)
rep("  `requestServerClockRefresh()` clears the refresh gap on `online` and on «ផ្ទៀងផ្ទាត់ម្ដងទៀត»; the session card shows\n",
"  `requestServerClockRefresh()` clears the refresh gap on `online`, on «ផ្ទៀងផ្ទាត់ម្ដងទៀត» and when the native shop\n  database connects; an ask made while another hangs runs once that one ends ⛔ never drop it. The session card shows\n")
rep("  `session-wake-clock.test.tsx` · `native/boot-clock.test.ts` · `npm run android:check`.\n","  `session-wake-clock.test.tsx` · `native-server-clock-bridge.test.ts` · `native/boot-clock.test.ts` · `npm run android:check`.\n")
save(p,s)
p='ZoeW/public/announcements.json'; s=load(p)
rep("បណ្តាញយឺត ៖ បើក App ➜ គណនីនៅចូលប្រព័ន្ធ មិនបាច់វាយពាក្យសម្ងាត់ · ","បណ្តាញយឺត ៖ បើក App ➜ គណនីនៅចូលប្រព័ន្ធ មិនបាច់វាយពាក្យសម្ងាត់ · អ៊ីនធឺណិតត្រឡប់មកវិញ ➜ ហាងបើកឯងភ្លាម · ")
json.loads(s); save(p,s)
