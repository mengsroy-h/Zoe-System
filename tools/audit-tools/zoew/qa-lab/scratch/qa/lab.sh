#!/bin/bash
# lab.sh "<name>;ENV=val;ENV=val" …   run several labs at the same time (P at a time), print only the total and the failures
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/pr510/tools/audit-tools/zoew/qa-lab || exit 1
export PATH=/opt/node24/bin:$PATH LAB_DIST=${LAB_DIST:-lab-dist} SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
export L=$S/qa/labs; mkdir -p $L
one() { IFS=';' read -ra a <<< "$1"; n=${a[0]}; t=$(echo "$1" | tr ';=/, ' '-----'); e=("${a[@]:1}"); s=$(date +%s)
  mkdir -p $L/$t; env "${e[@]}" LAB_OUT=$L/$t timeout ${T:-540} node $n.mjs > $L/$t.log 2>&1; r=$?
  echo "exit $r $(( $(date +%s) - s ))s $1 :: $(grep -E 'TOTAL|pass=|PASS|total' $L/$t.log | tail -1 | cut -c1-160)"; grep -E '^FAIL|^Error|Error:' $L/$t.log | head -${F:-8} | cut -c1-420; }
export -f one
printf '%s\n' "$@" | xargs -P ${P:-3} -d '\n' -I{} bash -c 'one "$1"' _ {}
