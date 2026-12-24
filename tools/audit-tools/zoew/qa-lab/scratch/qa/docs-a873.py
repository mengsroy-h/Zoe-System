import re,json
def load(p): return open(p,encoding='utf-8').read()
def save(p,s): open(p,'w',encoding='utf-8').write(s)
p='docs/HISTORY.md'; s=load(p)
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90])
    s=s.replace(a,b)
line=[l for l in s.split('\n') if l.startswith('### ZoeW [2.50.299]')][0]
assert 'A823–A872' in line,line[-200:]
rep(line,line.replace('A823–A872','A823–A873'))
rep('(A829–A872 · ZoeW 2.50.299)','(A829–A873 · ZoeW 2.50.299)')
rep("· **`src/app/components/health/model.ts`** `healthWaitingRow()` (A872)។","· **`src/app/components/health/model.ts`** `healthWaitingRow()` (A872) · **`src/features/label-printer.ts`** `errorText()` · `printFaultText()` · **`src/platform/niimbot-transport.ts`** `connect()` (A873)។")
old="- ផ្ទាំង «🔐 ចុះឈ្មោះឧបករណ៍» ដែលបើកពី ☰ ៖"
rep(old,"- 🖨️ ម៉ាស៊ីនព្រីនស្លាក ៖ អស់ក្រដាស · គម្របបើក · ថ្មខ្សោយ · ក្តៅពេក · Bluetooth ដាច់ ➜ សារជាភាសាខ្មែរ ប្រាប់អ្វីត្រូវធ្វើ (មុន ៖ អត្ថបទអង់គ្លេសពីបណ្ណាល័យ ដូច «Print error 2: LackPaper»)។ App Android ៖ Bluetooth របស់ទូរស័ព្ទបិទ ➜ ប្រាប់ឱ្យបើកភ្លាម (មុន ៖ បញ្ជីរកម៉ាស៊ីនបើកទទេ ដោយគ្មានមូលហេតុ)។\n"+old)
g="- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/health-truthful-rows.test.ts` (+៣) · "
rep(g,"- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/label-printer.test.ts` (+១៣) · `tools/audit-tools/zoew/tests/niimbot-transport-fast.test.ts` (+២) · `tools/audit-tools/zoew/tests/health-truthful-rows.test.ts` (+៣) · ")
a=[l for l in s.split('\n') if l.startswith('- **A872 · ')][0]
rep(a,a+"\n- **A873 · ម៉ាស៊ីនព្រីនស្លាក ៖ សារកំហុសជាអង់គ្លេស និង Bluetooth បិទមិនប្រាប់ (Low · មានក្នុងកំណែមុនដែរ)**៖ លេខកំហុសរបស់ម៉ាស៊ីន (`PrintError.reasonId`) និងអត្ថបទ Bluetooth ចេញលើរបាព្រីនដើមៗ ➜ បុគ្គលិកមិនដឹងថាត្រូវដាក់ក្រដាស ឬបិទគម្រប។ `printFaultText()` ប្តូរលេខដែលស្គាល់ជាខ្មែរ · លេខមិនស្គាល់ ➜ «ម៉ាស៊ីនប្រាប់កំហុស N» · ខ្សែដាច់ ➜ «ដាក់ទូរស័ព្ទឱ្យជិត»។ លើ APK plugin Bluetooth មិនបដិសេធពេល Bluetooth បិទ (វាស្កេនលើ scanner ទទេ រហូតអ្នកប្រើបោះបង់) ➜ `connect()` សួរ `isEnabled()` មុន; សួរមិនបាន ➜ បន្តដូចមុន។ ការអានកូដ plugin និងតេស្តជាមួយ plugin ក្លែង — មិនទាន់សាកលើទូរស័ព្ទពិត។ តេស្ត ១៤ ធ្លាក់លើកូដចាស់។")
save(p,s)
p='.claude/rules/scanning.md'; s=load(p)
rep("HIGH connection priority while printing, BALANCED after `NIIMBOT_LINK_IDLE_MS` idle |","HIGH connection priority while printing, BALANCED after `NIIMBOT_LINK_IDLE_MS` idle · a printer fault or a lost link reaches staff in Khmer with the next step (`printFaultText()` · `errorText()`) ⛔ never the library's raw text for a known fault · phone Bluetooth off ➜ said before the device chooser opens |")
save(p,s)
p='ZoeW/public/guide.html'; s=load(p)
rep("                    <li>ព្រីនបានក្នុង App Android និង Chrome លើ Android។ iPhone","                    <li>ព្រីនមិនចេញ ➜ របាប្រាប់មូលហេតុ ៖ អស់ក្រដាស · គម្របបើក · ថ្មខ្សោយ · Bluetooth ដាច់។ ដោះស្រាយរួច ស្កេនកញ្ចប់នោះម្តងទៀត ឬចុច <strong>ព្រីនម្តងទៀត</strong>។</li>\n                    <li>ព្រីនបានក្នុង App Android និង Chrome លើ Android។ iPhone")
save(p,s)
