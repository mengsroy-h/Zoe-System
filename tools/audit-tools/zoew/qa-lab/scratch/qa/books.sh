#!/bin/bash
# books.sh <steps> <backend:seed[:engine]>...  two at a time
export PATH=/opt/node24/bin:$PATH LAB_DIST=${LAB_DIST:-lab-dist} SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
Q=/tmp/claude-0/s/055719161725/scratchpad/qa; cd /tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab; mkdir -p $Q/books; steps=$1; shift
run() { IFS=: read -r b s e <<< "$1"; LAB_WILD=${LAB_WILD:-} LAB_BACKEND=$b LAB_SEED=$s LAB_ENGINE=${e:-chromium} LAB_STEPS=$steps timeout 1500 node books.mjs > $Q/books/$b-$s.log 2>&1; echo "$b seed $s exit $? :: $(grep -E '^did|^TOTAL' $Q/books/$b-$s.log | tr '\n' ' ')"; grep -E '^FAIL|^!!|^note' $Q/books/$b-$s.log | cut -c1-1100; }
export -f run; export Q steps
printf '%s\n' "$@" | xargs -P 2 -I{} bash -c 'run {}'
