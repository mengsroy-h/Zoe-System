#!/bin/bash
# related.sh <log-tag>   run every Vitest file that depends on a source file changed against a base ref
S=/tmp/claude-0/s/055719161725/scratchpad
export PATH=/opt/node24/bin:$PATH SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
cd $S/${TREE:-pr510}/ZoeW || exit 1
base=${2:-HEAD}
files=$(git diff --name-only "$base" -- src | sed 's#^ZoeW/##')
node node_modules/vitest/vitest.mjs related $files --run --config ../tools/audit-tools/zoew/vitest.config.mts > $S/qa/related-$1.log 2>&1
grep -E ' × |Tests |Test Files|Errors |Unhandled|export is defined on|^ FAIL' $S/qa/related-$1.log | sort -u | cut -c1-230 | head -40
