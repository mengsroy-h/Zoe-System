import os,re,subprocess
S='/tmp/claude-0/s/055719161725/scratchpad'
R=re.compile(r'[\u1780-\u17d3\u17dc\u17dd]+')
def text(root,f):
    try: return open(os.path.join(root,f),encoding='utf-8').read()
    except Exception: return ''
fs=subprocess.run(['git','ls-files'],capture_output=True,text=True,cwd=S+'/base').stdout.split('\n')
old=set()
for f in fs:
    if f.endswith(('.ts','.tsx','.js','.mjs','.md','.html','.json','.css')): old.update(R.findall(text(S+'/base',f)))
changed=subprocess.run('git diff --name-only HEAD; git ls-files --others --exclude-standard',shell=True,capture_output=True,text=True,cwd=S+'/pr510').stdout.split()
seen={}
for f in changed:
    for r in R.findall(text(S+'/pr510',f)):
        if r not in old and r not in seen: seen[r]=f.split('/')[-1]
print(len(seen),'new runs')
for r,f in seen.items(): print(r,'|',f)
