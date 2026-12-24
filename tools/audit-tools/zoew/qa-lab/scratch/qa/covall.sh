#!/bin/bash
# covall.sh <lab[:ENV=val[;ENV=val]]>...  P at a time, function coverage on, final build with source maps
export PATH=/opt/node24/bin:$PATH SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
export Q=/tmp/claude-0/s/055719161725/scratchpad/qa; export LAB_DIST=lab-cov LAB_COV=$Q/cov/raw LAB_ENGINE=chromium; mkdir -p $Q/cov/raw $Q/cov/log; cd /tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab
run() { l=${1%%:*}; e=${1#*:}; [ "$e" = "$1" ] && e=''; n=$l-$(echo "$e" | tr -c 'A-Za-z0-9\n' '_' | cut -c1-60); t0=$(date +%s); env $(echo "$e" | tr ';' ' ') timeout 1500 node $l.mjs > $Q/cov/log/$n.log 2>&1; x=$?; echo "$n exit $x $(( $(date +%s) - t0 ))s :: $(grep -E 'TOTAL|pass=' $Q/cov/log/$n.log | tail -1 | cut -c1-160) FAIL=$(grep -c '^FAIL' $Q/cov/log/$n.log)"; }
export -f run; printf '%s\n' "$@" | xargs -P ${P:-3} -I{} bash -c 'run "{}"'
