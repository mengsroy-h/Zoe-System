def sub(p,pairs):
    s=open(p,encoding='utf-8').read()
    for a,b in pairs:
        assert s.count(a)==1,(p,a[:120],s.count(a))
        s=s.replace(a,b)
    open(p,'w',encoding='utf-8').write(s)
sub('docs/HISTORY.md',[
 ("(មុន ៖ ផ្ទាំង PIN បិទក្នុងពាក់កណ្តាលវិនាទី ហើយ Link បាត់គ្មានសារ)","(មុន ៖ ផ្ទាំង PIN បិទភ្លាមពេលចម្លើយគណនីមកដល់ ហើយ Link បាត់គ្មានសារ)"),
 ("ចម្លើយ «គ្មានគណនី» មកដល់ ~0.1–0.5 វិនាទីក្រោយ ➜ `showLoginModalWithPrefill()`","ចម្លើយ «គ្មានគណនី» មកដល់ ➜ `showLoginModalWithPrefill()`"),
 ("បដិសេធប៊ូតុងទាំង ១៥ ក្នុងផ្ទាំង PIN","បដិសេធសកម្មភាពទាំង ១៥ ក្នុងផ្ទាំង PIN"),
])
sub('tools/audit-tools/repository-file-coverage.json',[
 ('    "tools/audit-tools/zoew/tests/setup-link-hashchange.test.tsx": {\n      "policy": "zoew-self-verification"\n    },\n',
  '    "tools/audit-tools/zoew/tests/setup-link-hashchange.test.tsx": {\n      "policy": "zoew-self-verification"\n    },\n    "tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx": {\n      "policy": "zoew-self-verification"\n    },\n'),
])
sub('.claude/rules/imports-tools.md',[
 ("abandoned links don't survive logout, active PIN flows keep them (`isPinFlowPending()`).",
  "a link in use (its PIN window or its server card) stays on top of the sign-in window when nobody is signed in or the session ends (`setupLinkInUse()`; the card asks the PIN again, its key died with the session), an abandoned link or another PIN flow closes (`tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx`)."),
])
sub('.claude/rules/network.md',[
 ("runs (ceiling `SERVER_CLOCK_SUSPENSION_PROBE_MS`) every consumer sees an untrusted clock, user actions wait",
  "runs (ceiling `SERVER_CLOCK_SUSPENSION_PROBE_MS`) every consumer sees an untrusted clock, user actions wait"),
])
sub('ZoeW/public/announcements.json',[
 ("លុបទិន្នន័យក្នុង Sheet ទាំងអស់ និងលុប Sign ដែលរង់ចាំ ៖ ម៉ាស៊ីនស្កេនមិនអាចឆ្លើយជំនួសអ្នក\"",
  "លុបទិន្នន័យក្នុង Sheet ទាំងអស់ និងលុប Sign ដែលរង់ចាំ ៖ ម៉ាស៊ីនស្កេនមិនអាចឆ្លើយជំនួសអ្នក · Setup Link ៖ បើកបានទោះមិនទាន់ចូលគណនី\""),
])
