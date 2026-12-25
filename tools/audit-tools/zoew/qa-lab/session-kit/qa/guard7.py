import re
R='/tmp/claude-0/s/055719161725/scratchpad/pr510/'
p=R+'tools/audit-tools/run-all.sh'; s=open(p,encoding='utf-8').read()
for k in range(1,7):
    a='    ["money-guardian %d/6"]=242\n'%k; assert s.count(a)==1
    b='    ["money-guardian %d/7"]=242\n'%k + ('    ["money-guardian 7/7"]=193\n' if k==6 else '')
    s=s.replace(a,b)
    a='run "money-guardian %d/6" node tools/audit-tools/money-guardian-test.js --part=%d/6\n'%(k,k); assert s.count(a)==1
    b='run "money-guardian %d/7" node tools/audit-tools/money-guardian-test.js --part=%d/7\n'%(k,k) + ('run "money-guardian 7/7" node tools/audit-tools/money-guardian-test.js --part=7/7\n' if k==6 else '')
    s=s.replace(a,b)
assert '/6' not in ''.join(l for l in s.splitlines(True) if 'money-guardian' in l)
open(p,'w',encoding='utf-8').write(s)
p=R+'tools/audit-tools/README.md'; s=open(p,encoding='utf-8').read()
a='`--part=k/6` បែង mutation ជា ៦ ផ្នែក'; assert s.count(a)==1
s=s.replace(a,'`--part=k/7` បែង mutation ជា ៧ ផ្នែក'); open(p,'w',encoding='utf-8').write(s)
print('ok')
