#!/bin/bash
# actsum.sh <run id> : fetch the finished jobs, then print the totals that are not clean and a count of the clean ones
S=/tmp/claude-0/s/055719161725/scratchpad; bash $S/qa/actlogs.sh $1 > /dev/null 2>&1; D=$S/qa/act/$1
python3 - "$D" <<'PY'
import sys,os,re
D=sys.argv[1]; good=0; bad=[]
for line in open(D+'/jobs.tsv',encoding='utf-8'):
    i,con,name=line.rstrip('\n').split('\t'); f=D+'/'+re.sub(r"[ =/,]",'-',name)+'.log'
    try: t=open(f,encoding='utf-8',errors='replace').read()
    except OSError: bad.append((name,con,'no log')); continue
    tot=[l for l in t.split('\n') if 'TOTAL' in l and 'grep' not in l and 'NO TOTAL' not in l]
    last=tot[-1].strip()[:120] if tot else ('NO TOTAL' if 'set +e' in t else 'the lab never started')
    m=re.search(r'exit (\d+)',t[t.rfind('\nexit '):] if '\nexit ' in t else '')
    if con=='success': good+=1
    else:
        fails=[l.strip()[:300] for l in t.split('\n') if re.match(r'^ *FAIL',l)]
        bad.append((name,con,last+' · exit '+(m.group(1) if m else '?'),fails[:6]))
print('clean',good,'not clean',len(bad))
for b in bad:
    print('✗',b[0],'·',b[2])
    for x in (b[3] if len(b)>3 else []): print('     ',x)
PY
