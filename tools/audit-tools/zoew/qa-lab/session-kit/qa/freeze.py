# freeze.py <tree> <pause ms> <every ms> <test files…> : run Vitest files while all processes of that run are stopped again and again (a runner that pauses). Prints red tests.
import os, random, signal, subprocess, sys, time
S = '/tmp/claude-0/s/055719161725/scratchpad'; tree, pause, every, files = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
env = dict(os.environ, PATH='/opt/node24/bin:' + os.environ['PATH'], FONTCONFIG_FILE=S + '/fc/fonts-ci.conf', SUPABASE_PG_BIN='/tmp/zoe-lab-pg/native/bin')
log = open(os.environ.get('LOG', S + '/qa/freeze.log'), 'w'); extra = ['-t', os.environ['ONLY']] if os.environ.get('ONLY') else []
p = subprocess.Popen(['node', 'node_modules/vitest/vitest.mjs', 'run', '--config', '../tools/audit-tools/zoew/vitest.config.mts', *['../tools/audit-tools/zoew/tests/' + f for f in files], *extra], cwd=tree + '/ZoeW', env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
def family(root):
    kids = {}
    for d in os.listdir('/proc'):
        if d.isdigit():
            try: kids.setdefault(int(open('/proc/%s/stat' % d).read().rsplit(')', 1)[1].split()[1]), []).append(int(d))
            except (OSError, IndexError): pass
    out, todo = [], [root]
    while todo: x = todo.pop(); out.append(x); todo += kids.get(x, [])
    return out
def send(pids, sig):
    for x in pids:
        try: os.kill(x, sig)
        except OSError: pass
n = 0; held = []
def leave(*_): send(held, signal.SIGCONT); send(family(p.pid), signal.SIGKILL); sys.exit(3)
for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP): signal.signal(s, leave)
t0 = time.time(); limit = float(os.environ.get('T', 900))
while p.poll() is None:
    time.sleep(random.uniform(0.4, 1.6) * every / 1000)
    if p.poll() is not None: break
    held = family(p.pid); send(held, signal.SIGSTOP); time.sleep(random.uniform(0.6, 1.4) * pause / 1000); send(held, signal.SIGCONT); held = []; n += 1
    if time.time() - t0 > limit: print('TIMEOUT'); leave()
log.close(); text = open(log.name, encoding='utf-8', errors='replace').read().split('\n')
print('exit', p.returncode, 'pauses', n, 'seconds', round(time.time() - t0)); seen = set()
for l in text:
    l = l.strip()
    if (l.startswith('×') or 'AssertionError' in l or l.startswith('Error:') or l.startswith('Tests ') or 'Unhandled' in l) and l not in seen: seen.add(l); print('  ', l[:230])
