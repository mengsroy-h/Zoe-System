#!/bin/bash
# labs952.sh <tag> : closestuck on both backends, then every closetwo group on both backends, one after the other
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/pr510/tools/audit-tools/zoew/qa-lab; export PATH=/opt/node24/bin:$PATH SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin LAB_DIST=lab-new; T=${1:-a952}
for b in ${2:-supabase firebase}; do LAB_VERBOSE=1 LAB_BACKEND=$b timeout 1500 node closestuck.mjs > $S/qa/labs/$T-closestuck-$b.log 2>&1; done
for b in ${2:-supabase firebase}; do i=0; for g in "close cut at the count" "close cut at the list" "close: answer lost" "reopen cut at the count" "reopen cut at the list" "reopen: answer lost"; do i=$((i + 1)); LAB_VERBOSE=1 LAB_BACKEND=$b LAB_ONLY="$g" timeout 1500 node closetwo.mjs > $S/qa/labs/$T-closetwo-$b-$i.log 2>&1; done; done
echo done > $S/qa/labs/$T.done
