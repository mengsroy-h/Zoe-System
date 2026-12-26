# unreached.py : functions no lab reached (left-c.txt) whose name no test or checker mentions either
import re,subprocess,collections,sys
S='/tmp/claude-0/s/055719161725/scratchpad'; T=S+'/pr510'
rows=[l.rstrip('\n') for l in open(S+'/qa/left-c.txt',encoding='utf-8') if ':' in l]
named=[]
for l in rows:
    m=re.match(r'(src/\S+?):(\d+)\s+(.*)$',l)
    if not m: continue
    t=m.group(3); n=re.search(r'(?:function\s*\*?\s+|const\s+|let\s+)([A-Za-z_$][\w$]*)\s*(?:=|\(|<)',t) or re.match(r'\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{]+)?\{',t) or re.match(r'\s*([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?(?:\(|function)',t)
    if n and n.group(1) not in ('if','for','while','switch','catch','return'): named.append((m.group(1),int(m.group(2)),n.group(1)))
print(len(rows),'rows',len(named),'named')
text=subprocess.run(['bash','-c',f"cd {T} && git ls-files tools/audit-tools | grep -v qa-lab | grep -E '\\.(js|mjs|cjs|ts|tsx)$' | xargs cat"],capture_output=True).stdout.decode('utf-8','replace')
words=collections.Counter(re.findall(r'[A-Za-z_$][\w$]*',text))
out=[x for x in named if words[x[2]]==0]
print(len(out),'not named in any test')
by=collections.defaultdict(list)
for f,l,n in out: by[f].append(f'{n}:{l}')
for f in sorted(by,key=lambda k:-len(by[k])): print(len(by[f]),f,' '.join(by[f]))
