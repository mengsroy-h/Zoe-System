#!/bin/bash
# part.sh <out log> <test file> [name pattern] : run one part of a test file in the background, full log kept
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=/tmp/claude-0/s/055719161725/scratchpad/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd ${TREE:-/tmp/claude-0/s/055719161725/scratchpad/pr510}/ZoeW || exit 1
a=(); [ -n "$3" ] && a=(-t "$3")
timeout ${T:-170} node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "../tools/audit-tools/zoew/tests/$2" "${a[@]}" > "$1" 2>&1
echo "exit $?" >> "$1"
