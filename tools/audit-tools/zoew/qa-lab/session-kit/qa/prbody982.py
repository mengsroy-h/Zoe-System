import json,sys
S='/tmp/claude-0/s/055719161725/scratchpad'
s=open(S+'/pr-body-current.md',encoding='utf-8').read()
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
rep("ធាតុ A858–A979 ក្នុង `docs/HISTORY.md`","ធាតុ A858–A982 ក្នុង `docs/HISTORY.md`")
i=s.index("| **Sign ដែល ZTO បដិសេធ ឬបង្ហាញរូបយឺត** |"); j=s.index("\n",i)+1
s=s[:j]+("| **សោភ្ជាប់ ZoeW ដែលបើកមិនបាន ឬប្តូរ** | ក្រោយ «ភ្លេច PIN?» App ប្រាប់ថាសោ «មានរួច» ទោះបើកមិនបាន ហើយប្រអប់ Sign បន្ទោសបណ្ដាញ ➜ ឥឡូវប្រាប់ត្រង់ ហើយបើកប្រអប់ឱ្យវាយសោ · អ្នកលក់ប្តូរសោរបស់ហាង ➜ កញ្ចប់ដែល Sign មិនទាន់ចប់ Sign ពី ZoeW លែងបានរហូត ➜ ឥឡូវ លុបការងារ ➜ Sign ម្ដងទៀត ➜ «ចាប់ផ្ដើម Sign ថ្មី…» ក្រោយ ១៥ នាទី (ពិនិត្យ ZTO មុន · មិន Sign ពីរដង) · ផ្ទាំង «ការងារ Sign» លែងមានរបារទទេ | A980–A982 |\n")+s[j:]
rep("- [ ] CI ទាំងអស់លើ commit ចុងក្រោយ (A977–A979)","- [ ] CI ទាំងអស់លើ commit ចុងក្រោយ (A980–A982)")
rep("Function ប្តូរតែមួយពាក្យ ៖ `_shared/zto-palm-sign-restart.js` (A977) ➜","Function ប្តូរ ២ កន្លែងតូច ៖ `_shared/zto-palm-sign-restart.js` (A977) · `_shared/zto-palm-sign-journal.js` (A982) ➜")
rep("- ធាតុ audit បន្ទាប់ ៖ A980។","- ធាតុ audit បន្ទាប់ ៖ A983។")
open(S+'/pr-body-982.md','w',encoding='utf-8').write(s)
json.dump({'body':s,'title':sys.argv[1]} if len(sys.argv)>1 else {'body':s},open(S+'/pr-982.json','w',encoding='utf-8'),ensure_ascii=False)
print(len(s))
