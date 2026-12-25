# histindex.py : write the rows of the history index again from the real text (same rule as doc-scope-test)
import re,os,sys
R='/tmp/claude-0/s/055719161725/scratchpad/pr510'
KH='០១២៣៤៥៦៧៨៩'
def parts(text):
    stop=text.find('## 🔎 លិបិក្រម'); heads=[(m.start(),m.group(1)) for m in re.finditer(r'^## [^\n]*?ផ្នែក ([០-៩])',text,re.M)]
    out={}
    for i,(at,n) in enumerate(heads): out[n]=text[at:heads[i+1][0] if i+1<len(heads) else (len(text) if stop==-1 else stop)]
    return out
p=R+'/docs/HISTORY.md'; hist=open(p,encoding='utf-8').read(); arch=open(R+'/docs/HISTORY-ARCHIVE.md',encoding='utf-8').read()
H,A=parts(hist),parts(arch)
def fmt(m,rx,stem=''):
    l=[n for n in sorted(m,key=KH.index) if stem in m[n] and rx.search(m[n])]
    return ' · '.join('ផ្នែក '+n for n in l) if l else '—'
at=hist.index('## 🔎 លិបិក្រម'); head,idx=hist[:at],hist[at:]
changed=0; lines=idx.split('\n'); rows={}
for i,l in enumerate(lines):
    if not l.startswith('| `'): continue
    k=l.split('`')[1]; rows[k]=i
    stem=re.sub(r'\.tsx?$','',k[len('tools/audit-tools/zoew/tests/'):]) if k.startswith('tools/audit-tools/zoew/tests/') else k
    if k.startswith('tools/audit-tools/zoew/tests/'):
        rx=re.compile(r'(?<![\w-])'+re.escape(re.sub(r'\.test\.tsx?$','',k[len('tools/audit-tools/zoew/tests/'):]))+r'\.test\.tsx?(?![\w-])')
    else: rx=re.compile(r'(?<![\w/-])'+re.escape(k)+r'(?![\w-])')
    new='| `%s` | %s | %s |'%(k,fmt(H,rx,stem),fmt(A,rx,stem))
    if new!=l.strip(): print('row',k,'::',l.split('|')[2],l.split('|')[3],'->',new.split('|')[2],new.split('|')[3]); lines[i]=new; changed+=1
# tests named in the history that have no row yet
tests=[]
for d,_,fs in os.walk(R+'/tools/audit-tools/zoew/tests'):
    for f in fs:
        if re.search(r'\.test\.tsx?$',f): tests.append(os.path.relpath(os.path.join(d,f),R))
for k in sorted(tests):
    if k in rows: continue
    rx=re.compile(r'(?<![\w-])'+re.escape(re.sub(r'\.test\.tsx?$','',k[len('tools/audit-tools/zoew/tests/'):]))+r'\.test\.tsx?(?![\w-])')
    stem=re.sub(r'\.tsx?$','',k[len('tools/audit-tools/zoew/tests/'):])
    if any(stem in t and rx.search(t) for t in list(H.values())+list(A.values())): print('MISSING ROW',k,fmt(H,rx,stem),fmt(A,rx,stem))
if '--write' in sys.argv and changed: open(p,'w',encoding='utf-8').write(head+'\n'.join(lines))
print('rows',len(rows),'changed',changed)
