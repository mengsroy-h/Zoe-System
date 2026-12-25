#!/bin/bash
# diff.sh <test file> <name pattern> [lines] : run matching tests of pr510 (or TREE) and print the assertion diffs
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=/tmp/claude-0/s/055719161725/scratchpad/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd ${TREE:-/tmp/claude-0/s/055719161725/scratchpad/pr510}/ZoeW || exit 1
timeout ${T:-100} node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "../tools/audit-tools/zoew/tests/$1" -t "$2" 2>&1 | sed -n '/Failed Tests/,$p' | grep -av "^ *$" | cut -c1-${W:-190} | head -${3:-80}
