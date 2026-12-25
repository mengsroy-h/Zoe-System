#!/bin/bash
# mutold.sh : do the OLD versions (90ba8f3) of the two re-timed tests catch any mutation the NEW versions miss?
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; export FONTCONFIG_FILE=$S/fc/fonts-ci.conf
rm -f $Q/mutold.done
bash $Q/sync.sh mt; bash $Q/sync.sh mt2
T=tools/audit-tools/zoew/tests
for t in mt mt2; do for f in pickup-reopen-delete-race.test.ts second-tap-browser.test.ts; do git -C $S/pr510 show 90ba8f3:$T/$f > $S/$t/$T/$f; done; done
python3 - <<'P'
import json,re
q='/tmp/claude-0/s/055719161725/scratchpad/qa/'
names=[l.split('SURVIVED ')[1].split(' ::')[0] for l in open(q+'mutrace.out') if l.startswith('SURVIVED')]
a=[m for m in json.load(open(q+'mutall952.json')) if m[0] in names]
seen=set(); u=[]
for m in a:
    k=(m[1],m[2])
    if k in seen: continue
    seen.add(k); u.append(m)
json.dump(u[0::2],open(q+'mo-a.json','w')); json.dump(u[1::2],open(q+'mo-b.json','w'))
names=[l.split('SURVIVED ')[1].split(' ::')[0] for l in open(q+'muttap.out') if l.startswith('SURVIVED')]
json.dump([m for m in json.load(open(q+'muttap.json')) if m[0] in names],open(q+'mo-c.json','w'))
print(len(u),'race',names)
P
(MUT_ROOT=$S/mt python3 $Q/mut.py ZoeW/src/domain/pickup.ts pickup-reopen-delete-race.test.ts < $Q/mo-a.json > $Q/mo-a.log 2>&1; MUT_ROOT=$S/mt python3 $Q/mut.py ZoeW/src/app/behaviors/second-tap.ts second-tap-browser.test.ts < $Q/mo-c.json > $Q/mo-c.log 2>&1) &
(MUT_ROOT=$S/mt2 python3 $Q/mut.py ZoeW/src/domain/pickup.ts pickup-reopen-delete-race.test.ts < $Q/mo-b.json > $Q/mo-b.log 2>&1) & wait
echo done > $Q/mutold.done
