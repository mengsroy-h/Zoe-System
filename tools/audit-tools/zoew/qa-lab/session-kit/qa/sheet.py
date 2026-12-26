# sheet.py <out.png> <columns> <height> <pictures…> : pictures side by side for reading by eye
import sys
from PIL import Image
out,cols,h=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); ims=[Image.open(p).convert('RGB') for p in sys.argv[4:]]
ims=[i.resize((max(1,round(i.width*h/i.height)),h),Image.LANCZOS) for i in ims]
rows=[ims[k:k+cols] for k in range(0,len(ims),cols)]; W=max(sum(i.width+8 for i in r) for r in rows); H=len(rows)*(h+8)
s=Image.new('RGB',(W,H),(255,0,255)); y=0
for r in rows:
    x=0
    for i in r: s.paste(i,(x,y)); x+=i.width+8
    y+=h+8
s.save(out); print(s.size)
