#!/bin/bash
# storm.sh <steps> <backend:seed[:engine]>...  P at a time (default 1); logs in storm/
export PATH=/opt/node24/bin:$PATH LAB_DIST=${LAB_DIST:-lab-dist} LAB_VERBOSE=1 SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
Q=/tmp/claude-0/s/055719161725/scratchpad/qa; cd /tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab; mkdir -p $Q/storm; steps=$1; shift
run() { IFS=: read -r b s e <<< "$1"; f=$Q/storm/${TAG:-}$b-$s.log; LAB_BACKEND=$b LAB_SEED=$s LAB_ENGINE=${e:-chromium} LAB_STEPS=$steps timeout 3500 node storm.mjs > $f 2>&1; echo "$b seed $s exit $? :: $(grep -E '^did|^TOTAL|^table' $f | tr '\n' ' ')"; }
export -f run; export Q steps
printf '%s\n' "$@" | xargs -P ${P:-1} -I{} bash -c 'run {}'
