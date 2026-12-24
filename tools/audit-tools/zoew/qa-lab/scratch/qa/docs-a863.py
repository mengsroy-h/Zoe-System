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
assert head.endswith('· បើក App ពេលអ៊ីនធឺណិតយឺត (A823–A862)'),head[-80:]
sub(H,[
 (head, head.replace('· បើក App ពេលអ៊ីនធឺណិតយឺត (A823–A862)','· បើក App ពេលអ៊ីនធឺណិតយឺត · Setup Link មុនចូលគណនី (A823–A863)')),
 (" · **`scan-queue.ts`** `persistScanQueue()` (A862)។\n",
  " · **`scan-queue.ts`** `persistScanQueue()` (A862) · **`src/features/config.ts`** `setupLinkInUse()` · `continueSetupLink()` · **`src/features/session.ts`** `showLoginModalWithPrefill()` · **`src/core/session-verification.ts`** `SIGNED_OUT_ACTIONS` · **`src/app/actions.ts`** `onAct()` (A863)។\n"),
 ("- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/two-tabs-login-browser.test.ts` (ថ្មី ៩ · SDK Auth ពិត)",
  "- ឧបករណ៍មាន Config រួច តែគ្មានគណនីចូល (ផុត ៤ ម៉ោង · បានចាកចេញ) ៖ បើក Setup Link ➜ App សុំ PIN ពីលើផ្ទាំងចូល ➜ កាត Server ➜ «✅ ភ្ជាប់» (មុន ៖ ផ្ទាំង PIN បិទក្នុងពាក់កណ្តាលវិនាទី ហើយ Link បាត់គ្មានសារ)។ ការចាកចេញគាំងក្នុងឧបករណ៍ ➜ ប៊ូតុងក្នុងផ្ទាំង PIN និងផ្ទាំងភ្ជាប់ហាងនៅដើរ (មុន ៖ ចុចមិនដើរ ហើយ Enter ផ្ទុកទំព័រឡើងវិញ)។\n"
  "- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx` (ថ្មី ១០) · `tools/audit-tools/zoew/tests/two-tabs-login-browser.test.ts` (ថ្មី ៩ · SDK Auth ពិត)"),
 ("ឱ្យជ្រៅ និងគ្រប់ជ្រុងជ្រោយ» (A829–A862 · ZoeW 2.50.299)","ឱ្យជ្រៅ និងគ្រប់ជ្រុងជ្រោយ» (A829–A863 · ZoeW 2.50.299)"),
 (" · បើក App ពេល Server ចូលគណនីយឺត ឬគាំង។ បញ្ហាខាងក្រោម",
  " · បើក App ពេល Server ចូលគណនីយឺត ឬគាំង · Setup Link · ចុះឈ្មោះ · ភ្លេចពាក្យសម្ងាត់ (កូដ Edge Function ពិត) លើឧបករណ៍ថ្មី និងឧបករណ៍ដែលមិនទាន់ចូលគណនី។ បញ្ហាខាងក្រោម"),
])
s=open(H,encoding='utf-8').read()
m=re.search(r'^- \*\*A862 · .*$',s,re.M).group(0)
new=("- **A863 · Setup Link បាត់ពេលឧបករណ៍មិនទាន់ចូលគណនី (Medium · backend ទាំង ២ · មានក្នុងកំណែមុនដែរ)**៖ បើក Link ➜ App សុំ PIN ➜ ចម្លើយ «គ្មានគណនី» មកដល់ ~0.1–0.5 វិនាទីក្រោយ ➜ `showLoginModalWithPrefill()` បិទគ្រប់ផ្ទាំង ➜ នៅសល់តែផ្ទាំងចូល ហើយ Link ត្រូវដកចេញពីអាសយដ្ឋានរួច ➜ ហាងដែលប្តូរ Server ឬបុគ្គលិកដែលមានកូដអញ្ជើញថ្មីភ្ជាប់មិនបាន (☰ នៅក្រោយផ្ទាំងចូល)។ "
     "ឥឡូវ Link ដែលកំពុងប្រើនៅពីលើផ្ទាំងចូល ៖ PIN កំពុងសួរ ➜ នៅដដែល · កាត Server បើករួច ➜ សួរ PIN ម្តងទៀត (key របស់ PIN លុបជាមួយវគ្គ) រួចកាតដដែលត្រឡប់មក · Link ដែលបោះបង់ និង PIN របស់មុខងារផ្សេង ➜ បិទដូចមុន។ "
     "ផ្នែកទី ២ ៖ SDK ចាកចេញមិនចប់ (គាំង) ➜ `sessionUserActionAllowed()` បដិសេធប៊ូតុងទាំង ១៥ ក្នុងផ្ទាំង PIN · កំណត់ PIN · ភ្ជាប់ហាង · ស្កេន QR ហើយ Enter ក្នុងប្រអប់ PIN ផ្ទុកទំព័រឡើងវិញ (Chrome ពិត)។ ទម្រង់ដែលត្រូវបដិសេធ មិនផ្ទុកទំព័រទៀតទេ។ មុនកែ តេស្តថ្មីធ្លាក់ ៨/១០ (២ ជា control) · App ពិត ៨ ស្ថានភាព × កុំព្យូទ័រ និង Android ៖ ១២៦/១២៦។")
sub(H,[(m+"\n",m+"\n"+new+"\n")])
s=open(H,encoding='utf-8').read()
i=s.rindex('| Checker') if '| Checker' in s else None
rows=[l for l in s.split('\n') if l.startswith('| `tools/audit-tools/zoew/tests/')]
name='tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx'
after=max((l for l in rows if re.match(r'\| `([^`]+)`',l).group(1)<name), key=lambda l: re.match(r'\| `([^`]+)`',l).group(1))
assert s.count(after+'\n')==1
s=s.replace(after+'\n',after+'\n| `'+name+'` | ផ្នែក ១ | — |\n')
open(H,'w',encoding='utf-8').write(s)
p='tools/audit-tools/repository-file-coverage.json'
t=open(p,encoding='utf-8').read()
keys=re.findall(r'^    "(tools/audit-tools/zoew/tests/[^"]+)": \{$',t,re.M)
print([k for k in keys if 'setup-l' in k])
print(re.search(r'    "tools/audit-tools/zoew/tests/setup-link-hashchange.test.tsx": \{[\s\S]*?\n    \},?\n',t).group(0))
