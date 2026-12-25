#!/usr/bin/env python3
# affected.py [base]: the checkers and tests that take the source of a function changed since `base` (default: the pushed head) as text.
import re, subprocess, sys, os
R='/tmp/claude-0/s/055719161725/scratchpad/pr510'
base=sys.argv[1] if len(sys.argv)>1 else 'origin/claude/qa-second-pass'
git=lambda *a: subprocess.run(['git','-C',R,*a],capture_output=True,text=True).stdout
files=[f for f in git('diff','--name-only',base,'--','ZoeW/src','ZoeW/public','ZoeW/netlify').split('\n') if re.search(r'\.(ts|tsx|js|mjs|cjs)$',f)]
names=set(); consts=set()
for f in files:
    try: src=open(os.path.join(R,f),encoding='utf-8').read().split('\n')
    except FileNotFoundError: continue
    lines=set()
    for m in re.finditer(r'^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@',git('diff','-U0',base,'--',f),re.M):
        a=int(m[1]); n=int(m[2]) if m[2] is not None else 1; lines.update(range(a,a+max(n,1)))
    cur=None; owner=[]
    for i,l in enumerate(src,1):
        m=re.match(r'(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)',l) or re.match(r'(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|function)',l)
        k=re.match(r'(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)',l)
        if m: cur=m[1]
        elif k: cur=None; 
        if i in lines:
            if k and not m: consts.add(k[1])
            elif cur: names.add(cur)
        if l=='}': cur=None
allowed=names|{c for c in consts if len(c)>5}
hits={}
T=os.path.join(R,'tools/audit-tools')
for d,_,fs in os.walk(T):
    if 'node_modules' in d or 'qa-lab' in d: continue
    for f in fs:
        if not re.search(r'\.(js|mjs|cjs|ts|tsx)$',f): continue
        p=os.path.join(d,f); s=open(p,encoding='utf-8',errors='ignore').read()
        found=[n for n in allowed if re.search(r'(?<![\w$])'+re.escape(n)+r'(?![\w$])',s)]
        if found: hits[os.path.relpath(p,T)]=found
print('changed functions:',' '.join(sorted(names))); print('changed constants:',' '.join(sorted(consts)))
top=[k for k in sorted(hits) if '/' not in k]; rest=[k for k in sorted(hits) if '/' in k]
print('checkers (%d):'%len(top)); [print('  '+k+' :: '+' '.join(hits[k])[:150]) for k in top]
print('tests (%d):'%len(rest)); [print('  '+k+' :: '+' '.join(hits[k])[:110]) for k in rest if re.search(r'emu/|\.mjs',k) or '-v' in sys.argv]
run=open(os.path.join(T,'run-all.sh'),encoding='utf-8').read()
name={}
for l in run.split('\n'):
    m=re.match(r'\s*(?:run|check|emu|run_[a-z_]+|[a-z_]+)\s+"?([a-z0-9][\w./-]*)"?\s+.*?([\w./-]+\.js)\b',l)
    if m: name.setdefault(os.path.basename(m[2]),m[1])
top=[k for k in top if k.endswith('.js')]
names=[k[:-3] for k in top]
names=[n for n in names if re.search(r'(?<![\w/-])'+re.escape(n)+r'(?![\w-])',run)]
open(os.path.join(R,'../qa/affected.txt'),'w').write(','.join(names))
