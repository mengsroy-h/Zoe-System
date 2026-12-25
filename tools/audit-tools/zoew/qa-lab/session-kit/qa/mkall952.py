import json
S='/tmp/claude-0/s/055719161725/scratchpad'
src=open(S+'/pr510/ZoeW/src/domain/pickup.ts',encoding='utf-8').read()
seen=set(); out=[]; skip=[]
for f in ('mut952d','mut952b','mut952'):
    for n,a,b in json.load(open(S+'/qa/%s.json'%f)):
        if src.count(a)!=1: skip.append(n); continue
        k=(a,b)
        if k in seen: continue
        seen.add(k); out.append([n,a,b])
json.dump(out,open(S+'/qa/mutall952.json','w'),ensure_ascii=False)
print(len(out),'skipped',skip)
