import re,json,sys
for l in open(sys.argv[1],encoding='utf-8'):
    m=re.match(r'.*?(PASS|FAIL) (\d+)(?: font=\w+ ::)? (\{.*\})',l)
    if not m: 
        if 'TOTAL' in l or 'Error' in l: print(l.strip()[:300])
        continue
    d=json.loads(m[3]); print(m[1],m[2],' · '.join(f"{k} {v['need']}/{v['room']}" for k,v in d.items()))
