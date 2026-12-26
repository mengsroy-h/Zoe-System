import json,sys
S='/tmp/claude-0/s/055719161725/scratchpad'
s=open(S+'/pr-body-current.md',encoding='utf-8').read()
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
rep("ធាតុ A858–A976 ក្នុង `docs/HISTORY.md`","ធាតុ A858–A979 ក្នុង `docs/HISTORY.md`")
rep("| **ផ្ទៃងងឹត** |","| **Sign ដែល ZTO បដិសេធ ឬបង្ហាញរូបយឺត** | ZTO បដិសេធ Sign ដោយផ្ទាល់ ➜ កញ្ចប់នោះ Sign ពី ZoeW លែងបានរហូត។ ឥឡូវ ៖ លុបការងារ ➜ Sign ម្ដងទៀត ➜ «ចាប់ផ្ដើម Sign ថ្មី…» ក្រោយ ១៥ នាទី · លេខលើ «🗂️» នៅ ២៤ ម៉ោងទោះការងារចប់ហើយ ➜ ឥឡូវបាត់ពេលកញ្ចប់បិទ · ទូរស័ព្ទផ្សេង «ដក» កញ្ចប់ដែលកំពុងរង់ចាំ Sign ➜ ឥឡូវ App ប្រាប់ថា ZTO Sign រួចឬនៅ | A977–A979 |\n| **ផ្ទៃងងឹត** |")
rep("- គ្មាន SQL · rules · Function · env · package ថ្មីក្នុង PR នេះ (package ថ្មីមកពី PR 511 ដែល merge រួច) ➜ មិនត្រូវ Publish អ្វីដោយដៃទេ។","- គ្មាន SQL · rules · env · package ថ្មីក្នុង PR នេះ (package ថ្មីមកពី PR 511 ដែល merge រួច)។ Function ប្តូរតែមួយពាក្យ ៖ `_shared/zto-palm-sign-restart.js` (A977) ➜ Netlify និង Supabase Edge (`zto-order-detail`) deploy ដោយខ្លួនឯងពេល merge ➜ មិនត្រូវ Publish អ្វីដោយដៃទេ។")
rep("- [ ] ស្អាត ២ ជុំជាប់គ្នាលើ commit តែមួយ (អាន diff ទាំងមូលឡើងវិញ · លុយ និង Barcode លើ Firebase និង Supabase · CI) ៖ ០/២","- [ ] CI ទាំងអស់លើ commit ចុងក្រោយ (A977–A979)\n- [ ] ស្អាត ២ ជុំជាប់គ្នាលើ commit តែមួយ (អាន diff ទាំងមូលឡើងវិញ · លុយ និង Barcode លើ Firebase និង Supabase · CI) ៖ ម្ចាស់គម្រោងឱ្យ **Claude Duet** ធ្វើជំហាននេះ")
rep("- ធាតុ audit បន្ទាប់ ៖ A977។","- ធាតុ audit បន្ទាប់ ៖ A980។\n- ការផ្ទៀងផ្ទាត់ ២ ជុំ (Claude Duet) ៖ របៀបរត់ · បញ្ជី lab · អ្វីដែលដឹងរួច ➜ សាខា `claude/affectionate-archimedes-ifsvi4` ឯកសារ `tools/audit-tools/zoew/qa-lab/session-kit/HANDOFF.md`។")
i=s.rindex("https://claude.ai/code/session_")
s=s[:i].rstrip()+"\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nhttps://claude.ai/code/session_012woBW9fzq6wx6Q3z8Yfv7f\n"
open(S+'/pr-body-978.md','w',encoding='utf-8').write(s)
json.dump({'body':s,'title':sys.argv[1]} if len(sys.argv)>1 else {'body':s},open(S+'/pr-978.json','w',encoding='utf-8'),ensure_ascii=False)
print(len(s))
