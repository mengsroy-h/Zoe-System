#!/bin/bash
# labpart.sh <run id> <file pattern> [lines] : only what the lab itself printed in an Actions log
D=/tmp/claude-0/s/055719161725/scratchpad/qa/act/$1; for f in $D/$2; do echo "== $(basename "$f" .log)"; python3 - "$f" "${3:-20}" <<'PY'
import sys
t=open(sys.argv[1],encoding='utf-8',errors='replace').read().split('\n'); n=int(sys.argv[2])
a=max([i for i,l in enumerate(t) if 'set +e' in l] or [0]); b=next((i for i in range(a,len(t)) if t[i].startswith('##[endgroup]')),a); e=next((i for i in range(b,len(t)) if t[i].startswith('exit ')),len(t))
for l in t[b+1:e+1][-n:]: print('  '+l[:420])
PY
done
