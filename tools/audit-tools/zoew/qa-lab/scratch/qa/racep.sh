#!/bin/bash
# racep.sh <steps> <plan> <backend:seed>...  the same as race.sh with one forced pair of actions, logs in race/plan-*
export PATH=/opt/node24/bin:$PATH LAB_DIST=${LAB_DIST:-lab-dist} SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
Q=/tmp/claude-0/s/055719161725/scratchpad/qa; cd /tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab; mkdir -p $Q/race; steps=$1; plan=$2; shift 2
run() { IFS=: read -r b s <<< "$1"; f=$Q/race/plan-${plan/,/-}-$b-$s.log; LAB_PLAN=$plan LAB_BACKEND=$b LAB_SEED=$s LAB_STEPS=$steps timeout 1700 node race.mjs > $f 2>&1; echo "$plan $b seed $s exit $? :: $(grep -E '^did|^TOTAL' $f | tr '\n' ' ')"; grep -E '^FAIL|^!!|^db|^dev|^note|Error' $f | cut -c1-1500; }
export -f run; export Q steps plan
printf '%s\n' "$@" | xargs -P ${P:-1} -I{} bash -c 'run {}'
