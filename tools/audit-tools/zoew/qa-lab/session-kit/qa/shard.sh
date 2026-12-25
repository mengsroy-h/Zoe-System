#!/bin/bash
# shard.sh <k> [tree] : run Vitest shard k/4 of a tree the way CI does and keep the time of every file
S=/tmp/claude-0/s/055719161725/scratchpad; T=${2:-chk}; cd $S/$T/ZoeW || exit 1
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
s=$(date +%s); timeout 900 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts --shard=$1/4 --reporter=json --outputFile=$S/qa/shard-$T-$1.json > $S/qa/shard-$T-$1.log 2>&1; echo "exit $? $(( $(date +%s) - s ))s" > $S/qa/shard-$T-$1.done
