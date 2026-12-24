import json
R='/tmp/claude-0/s/055719161725/scratchpad/pr510/'
def sub(path, pairs):
    s = open(R+path, encoding='utf-8').read()
    for a, b in pairs:
        assert s.count(a) == 1, (path, s.count(a), a[:90])
        s = s.replace(a, b)
    open(R+path, 'w', encoding='utf-8').write(s)
sub('docs/HISTORY.md', [
 ('· «🔔» ពីលើផ្ទាំងដែលកំពុងប្រើ (A823–A866)', '· «🔔» ពីលើផ្ទាំងដែលកំពុងប្រើ · ផ្ទាំង Activation Key (A823–A870)'),
 ('`openNotifyDrawer()` (A865) · **`src/features/push.ts`** `subscribeWeb()` (A866)។\n',
  '`openNotifyDrawer()` (A865) · **`src/features/push.ts`** `subscribeWeb()` (A866)។\n'
  '- **`src/features/license.ts`** `submitActivationKey()` · `UNREACHED_REASONS` (A867) · `pendingActivation` · `activationRetryWaits()` · `recoverPendingActivation()` · `runPeriodicLicenseCheck()` · `scheduleActivationRetry()` (A868) · **`src/core/modals.ts`** `isRootScreen()` · `BACKDROP_KEEP_MODALS` · **`web-back.ts`** `setupWebBack()` ស្តាប់ `viewState` ផង · **`native-shell.ts`** (A869) · **`ActivationModal.tsx`** · **`src/core/view-state.ts`** `activationAsksKey` (A869 · A870)។\n'),
 ('(មុន ៖ «Server មិនទាន់កំណត់ការជូនដំណឹង — សូមទាក់ទងអ្នកលក់»)។\n',
  '(មុន ៖ «Server មិនទាន់កំណត់ការជូនដំណឹង — សូមទាក់ទងអ្នកលក់»)។\n'
  '- «ដាក់ Active» ពេលភ្ជាប់ Server មិនបាន ➜ Key នៅក្នុងប្រអប់ ចុចម្តងទៀតបាន (មុន ៖ App ប្រាប់ឲ្យសាកម្តងទៀត តែលុប Key វែងចោល) · Key ខុស ឬផុតកំណត់ ➜ ប្រអប់ទទេ · សារមាន ⚠️ ពណ៌លឿង។\n'
  '- ឧបករណ៍មិនបានផ្ទៀងផ្ទាត់ Key លើស ៣ ថ្ងៃ ហើយ License Server មិនទាន់ឆ្លើយ ➜ ផ្ទាំង Key បិទដោយខ្លួនឯងពេល Server ឆ្លើយវិញ ឬពេលចុច «ដាក់ Active» ដោយប្រអប់ទទេ (មុន ៖ ផ្ទាំងនៅជាប់រហូតបិទបើក App ហើយប៊ូតុងសុំ Key ដែលឧបករណ៍មានរួច)។\n'
  '- ផ្ទាំង «🔐 ចុះឈ្មោះឧបករណ៍» ដែលបើកពី ☰ ៖ Back និង Escape បិទផ្ទាំង (មុន ៖ Back ចេញពី App ឬបង្រួមវា · Escape មិនធ្វើអ្វី) · ចុចខាងក្រៅផ្ទាំងមិនបិទ ➜ សំណើដែលរៀបចំរួចនៅដដែល។\n'
  '- ផ្ទាំង Key បើកខណៈកំពុងស្កេន (Key ត្រូវដកហូតសិទ្ធិ ឬលើស ៣ ថ្ងៃ) ➜ App ប្រាប់លេខ Barcode ដែលមិនបានបញ្ចូល (មុន ៖ លេខកញ្ចប់ចូលប្រអប់ Key ស្ងាត់ៗ) · ឧបករណ៍ថ្មីលើកុំព្យូទ័រ ➜ cursor នៅក្នុងប្រអប់ Key ភ្លាម។\n'),
 ('- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/bell-over-window.test.tsx` (ថ្មី ១១) ·', '- អ្នកយាម ៖ `tools/audit-tools/zoew/tests/activation-window.test.tsx` (ថ្មី ៣១) · `tools/audit-tools/zoew/tests/bell-over-window.test.tsx` (ថ្មី ១១) ·'),
 ('(A829–A866 · ZoeW 2.50.299)', '(A829–A870 · ZoeW 2.50.299)'),
 ('- **A866 · បើកការជូនដំណឹងពេលដាច់អ៊ីនធឺណិត ➜ ប្រាប់ឲ្យទាក់ទងអ្នកលក់ (Low',
  '- **A867 · «ដាក់ Active» ពេលភ្ជាប់ Server មិនបាន ➜ Key បាត់ពីប្រអប់ (Low · Firebase · មានក្នុងកំណែមុនដែរ)**៖ `submitActivationKey()` លុបប្រអប់គ្រប់ពេលចម្លើយមិនមែន `valid` ទោះមូលហេតុជាបណ្តាញ ➜ សារថា «សាកម្តងទៀត» តែម្ចាស់ហាងត្រូវស្វែងរក Key វែង (២០០+ តួ) មក paste ឡើងវិញ។ ឥឡូវមូលហេតុ ៦ ដែលមិនមែនអំពី Key (`UNREACHED_REASONS`) រក្សាទុកវា · មូលហេតុអំពី Key នៅតែលុប។ តេស្តដើម `manual-activation-edit-race` ប្រើ `network` ជា Key ខុស ➜ ប្តូរទៅ `revoked`។\n'
  '- **A868 · លើស ៣ ថ្ងៃមិនបានផ្ទៀងផ្ទាត់ ➜ ផ្ទាំង Key នៅជាប់ ទោះ Server ត្រឡប់មកវិញ (Medium · Firebase · មានក្នុងកំណែមុនដែរ)**៖ កុំព្យូទ័រដែលបើក App ចោលពេលហាងឈប់ ហើយភ្ញាក់មុនបណ្តាញ ➜ `getStatus()` ឆ្លើយ `offline-grace-exceeded` គ្មានមូលហេតុ ➜ `pendingActivation` មិនកត់ ➜ គ្មានការសាកដោយស្វ័យប្រវត្តិ។ License Server ពិតក្នុងបន្ទប់ពិសោធន៍ ៖ មុនកែ ផ្ទាំងនៅបិទហាងលើស ១០០ វិនាទីក្រោយ Server ត្រឡប់មក (បើកបានតែពេល Refresh) · ក្រោយកែ បិទដោយខ្លួនឯង ១០ វិនាទី (ពេលបើក App) និង ៤ វិនាទី (ខណៈធ្វើការ) · ចុចប៊ូតុងដោយប្រអប់ទទេ ➜ ០,២ វិនាទី។ ការសាករង់ចាំខណៈមនុស្សកំពុងចុះឈ្មោះឧបករណ៍ ឬឆ្លើយផ្ទាំងផ្សេង មិនបាត់ជំហាន។\n'
  '- **A869 · «🔐 ចុះឈ្មោះឧបករណ៍» ពី ☰ ➜ Back ចេញពី App (Low · Firebase · មានក្នុងកំណែមុនដែរ)**៖ ផ្ទាំងតែមួយបម្រើ ២ ករណី (App ទាមទារ Key · មនុស្សបើកខ្លួនឯង) តែ `noDismiss` ជានិច្ច ➜ Back លើ browser ចេញពី App · លើ APK បង្រួម · Escape មិនធ្វើអ្វី។ `isRootScreen()` ពិនិត្យ `seatEnrollmentOnly` · ចុចផ្ទៃងងឹតមិនបិទ (សំណើដែលរៀបចំរួចបាត់)។ កំណែដំបូងនៃការកែអានលក្ខណៈផ្ទាំងដែល React ចុះឈ្មោះ ➜ Back នៅតែចេញពី App ពេលផ្ទាំងប្តូរប្រភេទខណៈបើក ➜ អានពីស្ថានភាពផ្ទាល់ និងស្តាប់ `viewState`។\n'
  '- **A870 · ផ្ទាំង Key លោតខណៈកំពុងស្កេន ➜ លេខកញ្ចប់ចូលប្រអប់ Key (Medium · ម៉ាស៊ីនស្កេន · Firebase · មានក្នុងកំណែមុនដែរ)**៖ `ensureAppActivated()` ដាក់ cursor ក្នុងប្រអប់ជានិច្ច ➜ កញ្ចប់ដែលស្កេនបន្ទាប់ពី Key ត្រូវដកហូតសិទ្ធិ ចូលប្រអប់នោះគ្មានសារ ➜ កញ្ចប់បាត់ពីការកត់ត្រាដោយមិនដឹង។ ផ្ទុយទៅវិញ ឧបករណ៍ថ្មីលើកុំព្យូទ័រ (ពេលត្រូវការ cursor) ផ្ទាំងបើកក្រោមគម្របផ្ទៀងផ្ទាត់វគ្គ ➜ `focus()` មិនដំណើរការ។ ឥឡូវ `activationAsksKey` ត្រូវបើតែឧបករណ៍គ្មាន Key · focus ក្រោយគម្របបាត់ · ទូរស័ព្ទ និង tablet មិនលោត keyboard។ តេស្តថ្មី ៣១ ៖ ២៧ ធ្លាក់លើកូដមុន។\n'
  '- **A866 · បើកការជូនដំណឹងពេលដាច់អ៊ីនធឺណិត ➜ ប្រាប់ឲ្យទាក់ទងអ្នកលក់ (Low'),
])
s=open(R+'docs/HISTORY.md',encoding='utf-8').read(); row='| `tools/audit-tools/zoew/tests/activation-window.test.tsx` | ផ្នែក ១ | — |\n'
key='| `tools/audit-tools/zoew/tests/activation-retry.test.ts`'; i=s.index(key); j=s.index('\n',i)+1; assert row not in s; s=s[:j]+row+s[j:]; open(R+'docs/HISTORY.md','w',encoding='utf-8').write(s)
sub('.claude/rules/ui.md', [('«✍️ Sign · ZTO Palm» follows it: closing drops its photos, name and stage)', '«✍️ Sign · ZTO Palm» follows it: closing drops its photos, name and stage · the key window: closing drops a prepared device request)')])
sub('.claude/rules/android-push.md', [
 ('Back on a root screen (`ROOT_SCREEN_MODALS`: login · activation, both `noDismiss`; no drawer over it) minimizes the app; other\n',
  'Back on a root screen (`isRootScreen()`: login · the key window the app demands, both `noDismiss`; no drawer over it) minimizes the app; the key\n  window a person opened (`seatEnrollmentOnly`) closes ⛔ never read this from the metadata React registers (it lags the state) · other\n')])
s=open(R+'.claude/rules/security-license.md',encoding='utf-8').read()
a='post-login verification over 20s retries per `ACTIVATION_RETRY_STEPS_MS` (session switch aborts; exhausted ➜ guidance)'
assert s.count(a)==1
s=s.replace(a,a+' · a Key that only needs the server (`pendingActivation`: `clock-unverified`, or the offline ceiling without a reason) is retried the same way after sign-in and during work, waits (`activationRetryWaits()`) while the person registers the device or answers another window, and «ដាក់ Active» with an empty box retries it at once ⛔ never ask for a Key the device holds · `UNREACHED_REASONS` leave the typed Key in the box, only a verdict about the Key empties it · the caret enters the key box only for a device without a Key (`activationAsksKey`), on a computer, after the verification cover is gone ⛔ never when the window opens over work (a scan would land in the box unseen)')
b='`tools/audit-tools/zoew/tests/activation-retry.test.ts` ·'
line=[l for l in s.split('\n') if a in l][0]; assert line.count(b)==1
s=s.replace(line,line.replace(b,b+' `tools/audit-tools/zoew/tests/activation-window.test.tsx` ·')); open(R+'.claude/rules/security-license.md','w',encoding='utf-8').write(s)
sub('ZoeW/README.md', [
 ('2. បើក URL ➜ paste **Activation Key** (ត្រូវការអ៊ីនធឺណិត)។ ⛔ **Key ១ ប្រើ\n   បានតែតាមចំនួនឧបករណ៍ដែលអ្នកលក់កំណត់** (លំនាំដើម ១) — ត្រូវការឧបករណ៍\n   បន្ថែម ឬប្តូរទូរស័ព្ទ ➜ សុំអ្នកលក់ចុច **📱 ចំនួនឧបករណ៍** ឬ\n   **🔓 ដោះឧបករណ៍** សិន។\n3. **ភ្ជាប់ប្រព័ន្ធ** ៖ ⚙️', '2. បើក URL ➜ **ភ្ជាប់ប្រព័ន្ធ** ៖ ⚙️'),
 ('4. **ចូលប្រព័ន្ធ** ដោយអ៊ីមែល/ពាក្យសម្ងាត់ Firebase។\n5. កំណត់ **Security PIN** ➜ ⚙️',
  '3. **ចូលប្រព័ន្ធ** ដោយអ៊ីមែល/ពាក្យសម្ងាត់ Firebase។\n4. ផ្ទាំង «🔑 ត្រូវការ Activation Key» បើក ➜ paste **Activation Key** ➜ «ដាក់ Active» (ត្រូវការអ៊ីនធឺណិត)។ ភ្ជាប់ Server មិនបាន ➜ Key នៅក្នុងប្រអប់ ចុចម្តងទៀតបាន។\n   ⛔ **Key ១ ប្រើបានតែតាមចំនួនឧបករណ៍ដែលអ្នកលក់កំណត់** (លំនាំដើម ១) — ត្រូវការឧបករណ៍\n   បន្ថែម ឬប្តូរទូរស័ព្ទ ➜ សុំអ្នកលក់ចុច **📱 ចំនួនឧបករណ៍** ឬ\n   **🔓 ដោះឧបករណ៍** សិន។\n5. កំណត់ **Security PIN** ➜ ⚙️'),
])
sub('ZoeW/public/guide.html', [
 ('                    <li><strong>ដាក់ Activation Key</strong><br>ការផ្ទៀងផ្ទាត់លើកដំបូងត្រូវការអ៊ីនធឺណិត។ ហាងដែលចូលប្រើដោយ <a href="#shop-account">កូដអញ្ជើញ</a> ➜ មើលផ្នែក ៣ខ។</li>\n                    <li><strong>កំណត់ Firebase និងចូលប្រព័ន្ធ</strong><br>ប្រើ Setup Link/QR ឬបញ្ចូល Config ដោយដៃ រួចចូលដោយគណនី Firebase។</li>\n',
  '                    <li><strong>កំណត់ Firebase និងចូលប្រព័ន្ធ</strong><br>ប្រើ Setup Link/QR ឬបញ្ចូល Config ដោយដៃ រួចចូលដោយគណនី Firebase។ ហាងដែលចូលប្រើដោយ <a href="#shop-account">កូដអញ្ជើញ</a> ➜ មើលផ្នែក ៣ខ។</li>\n                    <li><strong>ដាក់ Activation Key</strong><br>ផ្ទាំង «🔑 ត្រូវការ Activation Key» បើកក្រោយចូលប្រព័ន្ធ ➜ paste Key រួចចុច «ដាក់ Active»។ ការផ្ទៀងផ្ទាត់លើកដំបូងត្រូវការអ៊ីនធឺណិត ៖ ភ្ជាប់ Server មិនបាន ➜ Key នៅក្នុងប្រអប់ ចុចម្តងទៀតបាន។</li>\n'),
 ('Offline អនុគ្រោះបានរហូតដល់ ៣ ថ្ងៃតាមគោលការណ៍អាជ្ញាប័ណ្ណ</td>', 'Offline អនុគ្រោះបានរហូតដល់ ៣ ថ្ងៃតាមគោលការណ៍អាជ្ញាប័ណ្ណ។ លើសពីនេះ ផ្ទាំង Key បើក ហើយបិទដោយខ្លួនឯងពេលភ្ជាប់ Server បាន ឬចុច «ដាក់ Active» ដោយមិនបាច់ paste Key ម្តងទៀត</td>'),
])
p=R+'ZoeW/public/announcements.json'; s=open(p,encoding='utf-8').read(); a='· Setup Link ៖ បើកបានទោះមិនទាន់ចូលគណនី'; assert s.count(a)==1
s=s.replace(a,a+' · Activation Key ៖ នៅក្នុងប្រអប់ពេលបណ្តាញដាច់'); json.loads(s); open(p,'w',encoding='utf-8').write(s)
sub('tools/audit-tools/repository-file-coverage.json', [('    "tools/audit-tools/zoew/tests/bell-over-window.test.tsx": {\n', '    "tools/audit-tools/zoew/tests/activation-window.test.tsx": {\n      "policy": "zoew-self-verification"\n    },\n    "tools/audit-tools/zoew/tests/bell-over-window.test.tsx": {\n')])
sub('tools/audit-tools/zoew/tests/activation-window.test.tsx', [
 ('ហើយកញ្ចប់ដែលស្កេនចូលប្រអប់នោះ មិនចូលជួរ «📥» ·', 'ហើយកញ្ចប់ដែលស្កេនចូលប្រអប់នោះស្ងាត់ៗ ·'),
 ("const h = vi.hoisted(() => ({ toasts: [] as string[], queued: [] as string[], listening: false, init: 0 }));", "const h = vi.hoisted(() => ({ toasts: [] as string[], listening: false, init: 0 }));"),
 ("vi.mock('../../../../ZoeW/src/features/batch-scan', async (orig) => ({ ...(await orig<any>()), queueScannedCode: (code: string) => { h.queued.push(code); } }));\n", ''),
 ("h.toasts.length = 0; h.queued.length = 0; h.listening", "h.toasts.length = 0; h.listening"),
 ("➜ កញ្ចប់ចូលជួរ «📥» មិនចូលប្រអប់ Key', async", "➜ App ប្រាប់លេខដែលមិនបានបញ្ចូល · លេខមិនចូលប្រអប់ Key', async"),
 ("        expect([h.queued, box().value]).toEqual([[CODE], '']);\n", "        expect([h.toasts, box().value]).toEqual([[`⚠️ Barcode (${CODE}) មិនបានបញ្ចូល — បិទផ្ទាំងនេះ រួចស្កេនម្ដងទៀត។`], '']);\n"),
])
print('ok')
