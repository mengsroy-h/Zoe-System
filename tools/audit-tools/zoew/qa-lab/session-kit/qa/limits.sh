#!/bin/bash
# limits.sh <tree> <tag> <files...> : effective time limit and duration of every test of the files (kept in limits-<tag>.txt)
S=/tmp/claude-0/s/055719161725/scratchpad; T=$1; G=$2; shift 2; cd $S/$T/ZoeW || exit 1
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
f=(); for t in "$@"; do f+=("../tools/audit-tools/zoew/tests/$t"); done
timeout 900 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts --maxWorkers=4 "${f[@]}" --reporter=$S/qa/limit-reporter.mjs 2>/dev/null | grep -a "^LIMIT" > $S/qa/limits-$G.txt; echo "exit ${PIPESTATUS[0]} $(wc -l < $S/qa/limits-$G.txt)" > $S/qa/limits-$G.done
