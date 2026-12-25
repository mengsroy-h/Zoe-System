import sys
def lum(h):
    h=h.lstrip('#'); v=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    v=[c/12.92 if c<=.03928 else ((c+.055)/1.055)**2.4 for c in v]; return .2126*v[0]+.7152*v[1]+.0722*v[2]
def ratio(a,b):
    a,b=sorted((lum(a),lum(b)),reverse=True); return (a+.05)/(b+.05)
if __name__=='__main__':
    for p in sys.argv[1:]:
        a,b=p.split('/'); print(p,round(ratio('#'+a,'#'+b),2))
