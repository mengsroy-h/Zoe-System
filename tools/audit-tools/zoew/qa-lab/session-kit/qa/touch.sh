#!/bin/bash
# touch.sh <log-tag> '<regex of source modules>' [shards]   Vitest files whose text imports one of the modules, in parallel shards of the tree $TREE
S=/tmp/claude-0/s/055719161725/scratchpad
export PATH=/opt/node24/bin:$PATH SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
N=${3:-3}
cd $S/${TREE:-pr510}/ZoeW || exit 1
mapfile -t files < <(grep -rlE "$2" --include=*.ts --include=*.tsx ../tools/audit-tools/zoew/tests | sort)
for i in $(seq 0 $((N-1))); do
  part=(); for j in "${!files[@]}"; do [ $((j % N)) = $i ] && part+=("${files[$j]}"); done
  (node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "${part[@]}" > $S/qa/touch-$1-$i.log 2>&1; echo "exit $?" >> $S/qa/touch-$1-$i.log) &
done
wait
echo "files ${#files[@]}"
grep -hE '^ +× |Tests |Test Files|Errors |Unhandled|^ FAIL|^exit' $S/qa/touch-$1-*.log | sort -u | cut -c1-240 | head -50
