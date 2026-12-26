import json
S='/tmp/claude-0/s/055719161725/scratchpad'
s=open(S+'/pr-body-current.md',encoding='utf-8').read()
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
rep("ធាតុ A858–A983 ក្នុង `docs/HISTORY.md`","ធាតុ A858–A984 ក្នុង `docs/HISTORY.md`")
i=s.index("| **ទូរស័ព្ទពេញ** |"); j=s.index("\n",i)
s=s[:j]+"\n| **កុំព្យូទ័រ ៖ នាំចូល Excel** | ទម្លាក់ឯកសារគ្រប់កន្លែងក្នុងផ្ទាំងនាំចូល ➜ App អាន (មុន ៖ ខុសប្រអប់បន្តិច Chrome បើកក្នុង tab ថ្មី) · ឯកសារចាក់ពាក្យសម្ងាត់ ឬខូច ➜ មូលហេតុជាខ្មែរ | A984 |"+s[j:]
rep("- [ ] CI ទាំងអស់លើ commit ចុងក្រោយ (A980–A983)","- [x] CI ទាំងអស់លើ `0290503` (A977–A983 · run-all ៥/៥ ផ្នែក · ZTO/native · F03 · APK)\n- [ ] CI ទាំងអស់លើ commit ចុងក្រោយ (A984)")
rep("- ធាតុ audit បន្ទាប់ ៖ A984។","- ធាតុ audit បន្ទាប់ ៖ A985។")
rep("- ការផ្ទៀងផ្ទាត់ ២ ជុំ (Claude Duet) ៖ របៀបរត់ · បញ្ជី lab · អ្វីដែលដឹងរួច","- ការងារនៅសល់ និងការផ្ទៀងផ្ទាត់ ២ ជុំ (Claude Duet) ៖ លំដាប់ការងារ · របៀបរត់ · បញ្ជី lab · អ្វីដែលដឹងរួច")
open(S+'/pr-body-984.md','w',encoding='utf-8').write(s)
json.dump({'body':s,'title':'ZoeW 2.50.301 · ZoeKeyGen 2.25.5 ៖ QA ជ្រៅលើ App ទាំងមូល — ស្កេន · ចុច · Back · លុយ · Sign · ចាក់សោ · បញ្ជី · អ៊ីនធឺណិតយឺត · ទូរស័ព្ទបិទកណ្តាលទី (A858–A984)'},open(S+'/pr-984.json','w',encoding='utf-8'),ensure_ascii=False)
i=s.index("| **ទូរស័ព្ទពេញ** |"); print(s[i-200:i+700])
