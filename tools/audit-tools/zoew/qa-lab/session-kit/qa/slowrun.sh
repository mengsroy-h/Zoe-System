#!/bin/bash
# slowrun.sh <tag> <tree> <ms> <workers> [test files] : the Vitest suite with every crypto.subtle call slowed by <ms> real milliseconds (finds tests that count turns instead of waiting). Result: qa/slow/<tag>.log
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; tag=$1 tree=$2 ms=$3 w=$4; shift 4; bash $Q/sync.sh $tree || exit 1
cp $Q/slow/slow-crypto.ts $Q/slow/vitest.slow.mts $S/$tree/tools/audit-tools/zoew/; cd $S/$tree/ZoeW || exit 1
export FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin PATH=/opt/node24/bin:$PATH NO_COLOR=1
SLOW_MS=$ms node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.slow.mts --maxWorkers=$w "$@" > $Q/slow/$tag.log 2>&1; echo "slow $tag exit $?" >> $Q/slow/$tag.log
rm -f $S/$tree/tools/audit-tools/zoew/slow-crypto.ts $S/$tree/tools/audit-tools/zoew/vitest.slow.mts
