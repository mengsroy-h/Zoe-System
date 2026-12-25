#!/bin/bash
# base952.sh : both labs on the build before the fix, one after the other
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/pr510/tools/audit-tools/zoew/qa-lab; export PATH=/opt/node24/bin:$PATH SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin LAB_DIST=${1:-lab-new}; T=${2:-base}
one() { LAB_VERBOSE=1 LAB_BACKEND=$1 LAB_ONLY="$3" timeout 900 node $2.mjs > $S/qa/labs/$T-$2-$1-$4.log 2>&1; }
one supabase closetwo "reopen: answer lost" rlost; one supabase closetwo "reopen cut at the count" rcount
one firebase closetwo "close: answer lost" clost; one firebase closetwo "reopen: answer lost" rlost
one firebase closetwo "close cut at the list" clist; one firebase closetwo "reopen cut at the list" rlist
echo done > $S/qa/labs/$T.done
