#!/bin/bash
# stress.sh <n busy loops> <times> <test file> [name filter] : run a test again and again while the CPUs are busy; TREE=absolute tree
S=/tmp/claude-0/s/055719161725/scratchpad; export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd ${TREE:-$S/pr510}/ZoeW || exit 1; pids=(); for ((i = 0; i < $1; i++)); do node -e 'for(;;){}' & pids+=($!); done; trap 'kill "${pids[@]}" 2>/dev/null' EXIT
ok=0; bad=0; for ((r = 0; r < $2; r++)); do if timeout 200 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts ../tools/audit-tools/zoew/tests/$3 ${4:+-t "$4"} > $S/qa/stress-$r.log 2>&1; then ok=$((ok + 1)); else bad=$((bad + 1)); grep -aE "^ +×|AssertionError" $S/qa/stress-$r.log | cut -c1-200 | head -4; fi; done; echo "green=$ok red=$bad"
