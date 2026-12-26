#!/usr/bin/env python3
"""labels.py <checker files, comma separated, with or without -test> : the RUNALL_ONLY labels of run-all.sh for them (comma separated; unknown ones on stderr)"""
import re,sys
s=open('/tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/run-all.sh',encoding='utf-8').read()
direct={}
for m in re.finditer(r'^\s*(?:run|run_\w+|run\w*)\s+"([^"$]+)"\s+(.*)$',s,re.M):
    for f in re.findall(r'tools/audit-tools/([\w/.-]+?)\.(?:js|cjs|mjs|sh)',m.group(2)): direct.setdefault(f,m.group(1))
loops=set()
flat=s.replace('\\\n',' ')
for m in re.finditer(r'\bfor \w+ in ([^;\n]+)',flat):
    for w in re.findall(r'[\w/.-]+',m.group(1)): loops.add(w)
out=[];bad=[]
for n in sys.argv[1].split(','):
    c=[n,n+'-test',re.sub(r'-test$','',n)]
    l=next((direct[x] for x in c if x in direct),None) or next((x for x in c if x in loops),None)
    (out if l else bad).append(l or n)
print(','.join(dict.fromkeys(out)))
if bad: print('unknown: '+' '.join(bad),file=sys.stderr)
