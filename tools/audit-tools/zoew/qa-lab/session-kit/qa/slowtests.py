#!/usr/bin/env python3
"""slowtests.py [ms] : tests that came near the 5 s default limit in the kept shard runs and whether they carry their own limit"""
import glob, json, re, sys, os
S='/tmp/claude-0/s/055719161725/scratchpad'; R=S+'/pr510/'; lim=int(sys.argv[1]) if len(sys.argv)>1 else 1500
rows=[]
for f in sorted(glob.glob(S+'/qa/shard-chk-*.json')):
    for t in json.load(open(f))['testResults']:
        name=t['name'].split('/tools/audit-tools/zoew/tests/')[-1]
        for a in t['assertionResults']:
            d=a.get('duration') or 0
            if d>=lim: rows.append((d,name,a['title'],a.get('location')))
def own(name,title):
    s=open(R+'tools/audit-tools/zoew/tests/'+name,encoding='utf-8').read()
    if re.search(r'testTimeout',s): return 'config'
    key=title[:18]; i=s.find(key)
    if i<0: return '?'
    # find the end of this call by matching brackets from the last "it" before the title
    j=max(s.rfind('it(',0,i),s.rfind(')(',0,i)); j=s.find('(',j+(0 if s[j]=='(' else 1)) if j>=0 else i
    if s[j:j+2]==')(' : j+=1
    depth=0; k=j; q=None
    while k<len(s):
        c=s[k]
        if q:
            if c=='\\': k+=1
            elif c==q: q=None
        elif c in '\'"`': q=c
        elif c=='/' and s[k+1]=='/':
            k=s.find('\n',k)
        elif c in '([{': depth+=1
        elif c in ')]}':
            depth-=1
            if depth==0: break
        k+=1
    tail=s[max(j,k-60):k+1]
    m=re.search(r',\s*([\w_.]+(?:\s*[*+]\s*[\w_.]+)*)\s*\)$',tail)
    m2=re.search(r'timeout:\s*([\d_]+)',s[j:j+260])
    return (m2 and m2.group(1)) or (m and m.group(1)) or '-'
for d,n,t,l in sorted(rows,reverse=True): 
    o=own(n,t)
    if o in('-','?'): print(f'{d:7.0f} ms  limit {o:>8}  {n}  «{t[:70]}»')
print(len(rows),'tests at or over',lim,'ms')
