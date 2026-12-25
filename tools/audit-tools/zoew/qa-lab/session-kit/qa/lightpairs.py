# lightpairs.py : every CSS rule (light theme) that sets a text colour; ratio against its own background, or against white/body/surface when it sets none
import re,sys
sys.path.insert(0,'/tmp/claude-0/s/055719161725/scratchpad/qa')
R='/tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW/src/styles/'
def rules(css):
    css=re.sub(r'/\*.*?\*/','',css,flags=re.S); out=[]; stack=[]; buf=''
    for ch in css:
        if ch=='{': stack.append(buf.strip()); buf=''
        elif ch=='}':
            sel=stack.pop()
            if not sel.startswith('@') and buf.strip(): out.append((sel,[a for a in stack if a.startswith('@')],buf))
            buf=''
        else: buf+=ch
    return out
tok={}
files=['app.css','react-root.css','theme-dark.css']
allr=[(f,)+r for f in files for r in rules(open(R+f).read())]
for f,sel,media,body in allr:
    if sel.strip()==':root' and not media:
        for m in re.finditer(r'(--[\w-]+)\s*:\s*([^;]+)',body): tok[m[1]]=m[2].strip()
def res(v):
    v=v.strip().replace('!important','').strip()
    for _ in range(5):
        m=re.fullmatch(r'var\((--[\w-]+)\)',v)
        if not m: break
        v=tok.get(m[1],'?')
    return v
def rgba(v):
    v=res(v)
    m=re.fullmatch(r'#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})',v)
    if m:
        h=m[1]; h=''.join(c*2 for c in h) if len(h)==3 else h
        return [int(h[i:i+2],16) for i in (0,2,4)]+[1]
    m=re.fullmatch(r'rgba?\(([^)]+)\)',v)
    if m: p=[float(x) for x in m[1].split(',')]; return p[:3]+[p[3] if len(p)>3 else 1]
    if v=='white': return [255,255,255,1]
    if v=='black': return [0,0,0,1]
def lum(c):
    v=[x/255 for x in c[:3]]; v=[x/12.92 if x<=.03928 else ((x+.055)/1.055)**2.4 for x in v]; return .2126*v[0]+.7152*v[1]+.0722*v[2]
def ratio(a,b):
    a,b=sorted((lum(a),lum(b)),reverse=True); return (a+.05)/(b+.05)
def over(t,b): return [t[i]*t[3]+b[i]*(1-t[3]) for i in range(3)]+[1]
W=[255,255,255,1]; rows=[]
for f,sel,media,body in allr:
    if 'data-theme="dark"' in sel or sel.strip()==':root' or any('print' in m and 'screen' not in m for m in media): continue
    d={m[1]:m[2] for m in re.finditer(r'(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)',body)}
    if 'color' not in d: continue
    c=rgba(d['color'])
    if not c: continue
    bgv=d.get('background-color') or d.get('background'); bg=rgba(bgv) if bgv else None
    own=bool(bg and bg[3]>0); base=over(bg,W) if own else W
    r=ratio(over(c,base),base); rows.append((r,f,' '.join(sel.split())[:90],res(d['color']),res(bgv) if bgv else '(white)',d.get('font-size','')))
for r in sorted(rows):
    if r[0]<4.6: print('%.2f %s %s | %s on %s | %s'%r)
print(len(rows),'rules with a text colour')
