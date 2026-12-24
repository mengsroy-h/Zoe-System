import re
p='docs/HISTORY.md'; s=open(p,encoding='utf-8').read()
def once(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:80]); s=s.replace(a,b)
once('Setup Link មុនចូលគណនី (A823–A863)','Setup Link មុនចូលគណនី · «🔎 មើលលេខ» ពេល ZTO យឺត (A823–A864)')
once('**`src/app/actions.ts`** `onAct()` (A863)។','**`src/app/actions.ts`** `onAct()` (A863) · **`phone-view.ts`** `putPhoneViewEntry()` (A864)។')
i=s.index('- ឧបករណ៍មាន Config រួច តែគ្មានគណនីចូល'); j=s.index('\n',i)
s=s[:j+1]+'- «🔎 មើលលេខ» ពេល ZTO ឆ្លើយយឺត ៖ លេខធំ និង «ព្រីនម្តងទៀត» ជារបស់កញ្ចប់ដែលស្កេនចុងក្រោយ · ចម្លើយយឺតបំពេញជួររបស់កញ្ចប់វា (មុន ៖ លេខកញ្ចប់មុនលោតជាន់លេខធំ)។\n'+s[j+1:]
once('- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx` (ថ្មី ១១) ·','- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/phone-view-scan.test.ts` · `tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx` (ថ្មី ១១) ·')
once('(A829–A863 · ZoeW 2.50.299)','(A829–A864 · ZoeW 2.50.299)')
i=s.index('- **A863 · Setup Link បាត់')
bullet=('- **A864 · «🔎 មើលលេខ» ៖ ចម្លើយ ZTO យឺតជាន់លេខកញ្ចប់ដែលស្កេនចុងក្រោយ (Medium · មានក្នុងកំណែមុនដែរ)**៖ ស្កេនកញ្ចប់ ក (ZTO យឺត) រួចស្កេនកញ្ចប់ ខ ➜ លេខ ខ បង្ហាញធំ ➜ '
 'ចម្លើយរបស់ ក មកដល់ ➜ `putPhoneViewEntry()` ដាក់វានៅលើគេ ➜ បុគ្គលិកដែលកំពុងសរសេរលេខលើ ខ ឃើញលេខអតិថិជនរបស់ ក ហើយ «ព្រីនម្តងទៀត» ចេញស្លាករបស់ ក។ '
 'ឥឡូវធាតុដែលមានក្នុងបញ្ជីរួចប្តូរតែក្នុងជួររបស់វា · ធាតុថ្មីប៉ុណ្ណោះឡើងលើ។ '
 '`phone-view-scan` (ចម្លើយបានលេខ និងចម្លើយរកមិនឃើញ ក្រោយស្កេនកញ្ចប់ផ្សេង) ធ្លាក់លើកូដមុន · App ពិត (ស្កេន ២ កញ្ចប់ខណៈ ZTO យឺត ១.៥ វិនាទី · PIN · ZTO ដាច់ · គ្មានអ៊ីនធឺណិត · ចាកចេញខណៈកំពុងស្វែងរក · 🩺) លើកុំព្យូទ័រ Android ២ ទំហំ និង tablet ៖ គ្មានការធ្លាក់។\n')
s=s[:i]+bullet+s[i:]
open(p,'w',encoding='utf-8').write(s)
p='.claude/rules/scanning.md'; s=open(p,encoding='utf-8').read()
once(' · the same code while waiting ➜ no second ask ·',' · the same code while waiting ➜ no second ask · a late answer fills its own row ⛔ never the large place (which «ព្រីនម្តងទៀត» prints) of the parcel scanned last ·')
open(p,'w',encoding='utf-8').write(s)
p='ZoeW/public/announcements.json'; s=open(p,encoding='utf-8').read()
once('ប្រអប់ស្វែងរក Barcode ៖ ការស្កេនថ្មីជំនួសលេខមុន"','ប្រអប់ស្វែងរក Barcode ៖ ការស្កេនថ្មីជំនួសលេខមុន · «🔎 មើលលេខ» ៖ លេខធំជារបស់កញ្ចប់ដែលស្កេនចុងក្រោយ"')
open(p,'w',encoding='utf-8').write(s)
