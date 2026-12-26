# imgs.py <log…> : take the pictures (@@IMG … @@END) out of Actions logs into $S/shots/<log name>/
import sys,os,re,base64
S='/tmp/claude-0/s/055719161725/scratchpad'
for f in sys.argv[1:]:
    d=os.path.join(S,'shots',os.path.basename(f).removesuffix('.log')); name=None; buf=[]
    for l in open(f,encoding='utf-8',errors='replace'):
        l=l.rstrip('\n')
        if l.startswith('@@IMG '): name=l.split(' ')[1]; buf=[]
        elif l.startswith('@@D ') and name: buf.append(l[4:])
        elif l.startswith('@@END') and name:
            os.makedirs(d,exist_ok=True); o=os.path.join(d,re.sub(r'[^\w.-]','_',name)+'.jpg'); open(o,'wb').write(base64.b64decode(''.join(buf))); print(o,os.path.getsize(o)); name=None
