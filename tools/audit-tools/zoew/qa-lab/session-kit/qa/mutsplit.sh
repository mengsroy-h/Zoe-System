#!/bin/bash
# mutsplit.sh <list.json> <file> <tests,…> [name filter] : run a mutation list in two helper trees at once (mt, mt2), print every line that is not «caught»
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; L=$1; F=$2; T=$3; N=$4
bash $Q/sync.sh mt >/dev/null; bash $Q/sync.sh mt2 >/dev/null
python3 - "$L" <<'P'
import json,sys
a=json.load(open(sys.argv[1])); q='/tmp/claude-0/s/055719161725/scratchpad/qa/'
json.dump(a[0::2],open(q+'ms-a.json','w')); json.dump(a[1::2],open(q+'ms-b.json','w'))
P
(MUT_ROOT=$S/mt python3 $Q/mut.py "$F" "$T" ${N:+"$N"} < $Q/ms-a.json > $Q/ms-a.log 2>&1) & (MUT_ROOT=$S/mt2 python3 $Q/mut.py "$F" "$T" ${N:+"$N"} < $Q/ms-b.json > $Q/ms-b.log 2>&1) & wait
cat $Q/ms-a.log $Q/ms-b.log | grep -c '^caught'; cat $Q/ms-a.log $Q/ms-b.log | grep -v '^caught'
