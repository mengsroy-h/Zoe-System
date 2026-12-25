# cleanread.py <log…> : what cleantime.mjs measured, in one line each (rows, time, rows that came back, messages about the bin)
import re, sys, os
for f in sys.argv[1:]:
    t=open(f,encoding='utf-8',errors='replace').read(); m=re.search(r'\| (\d+ rows in \d+ ms = \d+ ms a row)',t); b=re.search(r'came back into the list (\d+) times',t)
    said=[(int(a),x) for a,x in re.findall(r'\[(\d+),"\{\\"id\\":\d+,\\"msg\\":\\"([^"\\]*)',t) if 'ធុងសំរាម' in x]
    lt=re.search(r'long tasks .*',t)
    print(os.path.basename(f)[10:-4],'::',m and m[1],'· back',b and b[1],'· about the bin',said,'·',lt and lt[0][:90])
