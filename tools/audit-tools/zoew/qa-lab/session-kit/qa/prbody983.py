import json,sys
S='/tmp/claude-0/s/055719161725/scratchpad'
s=open(S+'/pr-body-current.md',encoding='utf-8').read()
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
rep("ធាតុ A858–A982 ក្នុង `docs/HISTORY.md`","ធាតុ A858–A983 ក្នុង `docs/HISTORY.md`")
i=s.index("| **ទូរស័ព្ទពេញ** |"); j=s.index("\n",i); row=s[i:j]
new=row.replace("| A971 |","· Export លើ App Android បរាជ័យ ➜ ប្រាប់ឈ្មោះឯកសារត្រូវ និងមូលហេតុជាខ្មែរ | A971 · A983 |"); assert new!=row
s=s[:i]+new+s[j:]
rep("- [ ] CI ទាំងអស់លើ commit ចុងក្រោយ (A980–A982)","- [ ] CI ទាំងអស់លើ commit ចុងក្រោយ (A980–A983)")
rep("- ធាតុ audit បន្ទាប់ ៖ A983។","- ធាតុ audit បន្ទាប់ ៖ A984។")
open(S+'/pr-body-983.md','w',encoding='utf-8').write(s)
json.dump({'body':s,'title':sys.argv[1]} if len(sys.argv)>1 else {'body':s},open(S+'/pr-983.json','w',encoding='utf-8'),ensure_ascii=False)
print(len(s)); print(new)
