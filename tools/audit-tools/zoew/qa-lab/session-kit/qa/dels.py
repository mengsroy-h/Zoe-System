# dels.py <from> <to> [paths…] : every hunk with a removed line of the PR diff, with its replacement (short), numbered; prints hunks from..to
import subprocess, sys, re
a,b=int(sys.argv[1]),int(sys.argv[2]); paths=sys.argv[3:] or ['tools/audit-tools']
d=subprocess.run(['git','diff','-U0','origin/main...HEAD','--',*paths],cwd='/tmp/claude-0/s/055719161725/scratchpad/pr510',capture_output=True,text=True).stdout
f='';n=0;h=[]
def out(f,head,rows):
    global n
    if not any(r[0]=='-' for r in rows): return
    n+=1
    if not a<=n<=b: return
    print(f'#{n} {f.replace("tools/audit-tools/","")} {head}')
    m=[r for r in rows if r[0]=='-']; p=[r for r in rows if r[0]=='+']
    for r in m: print('  '+r[:420])
    for r in p[:14]: print('  '+r[:420])
    if len(p)>14: print(f'  … +{len(p)-14}')
head='';rows=[]
for l in d.split('\n'):
    if l.startswith('diff --git'):
        if rows: out(f,head,rows)
        rows=[]; f=l.split(' b/')[-1]; continue
    if l.startswith('@@'):
        if rows: out(f,head,rows)
        rows=[]; head=re.sub(r'@@ (.*?) @@.*',r'\1',l); continue
    if l.startswith(('---','+++','index ','new file','deleted file','similarity','rename')): 
        if l.startswith('deleted file'): print('DELETED FILE',f)
        continue
    if l[:1] and l[:1] in '+-': rows.append(l)
if rows: out(f,head,rows)
print('hunks with removed lines',n)
