# mut.py <file> <test,test…> [only tests whose name matches] <<< JSON [[name, old, new], …]   change one thing, run the tests, put the file back; a mutation that stays green is reported
import json, subprocess, sys, os, signal
for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP): signal.signal(sig, lambda *_: sys.exit(3))   # a stop still puts the file back
R=os.environ.get('MUT_ROOT','/tmp/claude-0/s/055719161725/scratchpad/pr510')
f=os.path.join(R,sys.argv[1]); tests=sys.argv[2].split(','); keep=open(f,encoding='utf-8').read()
env=dict(os.environ, PATH='/opt/node24/bin:'+os.environ['PATH'])
try:
    for name,a,b in json.load(sys.stdin):
        if keep.count(a)<1: print('NOT FOUND',name); continue
        open(f,'w',encoding='utf-8').write(keep.replace(a,b,1))
        try: r=subprocess.run(['node','node_modules/vitest/vitest.mjs','run','--config','../tools/audit-tools/zoew/vitest.config.mts',*['../tools/audit-tools/zoew/tests/'+t for t in tests], *(['-t',sys.argv[3]] if len(sys.argv)>3 else [])],cwd=R+'/ZoeW',env=env,capture_output=True,text=True,timeout=280)
        except subprocess.TimeoutExpired: print('TIMEOUT ',name,flush=True); continue
        line=[l.strip() for l in (r.stdout+r.stderr).splitlines() if l.strip().startswith('Tests ')]
        print(('caught  ' if r.returncode else 'SURVIVED'),name,'::',line[-1] if line else r.stdout[-200:],flush=True)
finally:
    open(f,'w',encoding='utf-8').write(keep)
