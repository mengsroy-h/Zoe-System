# seeds.py <in rows> <out rows> <add> : the same rows with new random seeds for the money and barcode labs (books, storm, race, walk)
import re,sys
add=int(sys.argv[3]); n=0; out=[]
for l in open(sys.argv[1],encoding='utf-8'):
    if re.match(r'(books|storm|race|walk) ',l): l,k=re.subn(r'LAB_SEED=(\d+)',lambda m:'LAB_SEED=%d'%(int(m[1])+add),l); n+=k
    out.append(l)
open(sys.argv[2],'w',encoding='utf-8').writelines(out); print(sys.argv[2],len(out),'rows',n,'new seeds')
