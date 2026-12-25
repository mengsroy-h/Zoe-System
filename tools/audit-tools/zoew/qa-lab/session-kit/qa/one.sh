#!/bin/bash
# one.sh <test file> [more files] : run Vitest files of pr510 and print only what matters
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=/tmp/claude-0/s/055719161725/scratchpad/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd ${TREE:-/tmp/claude-0/s/055719161725/scratchpad/pr510}/ZoeW || exit 1; f=(); for t in "$@"; do f+=("../tools/audit-tools/zoew/tests/$t"); done
timeout ${T:-110} node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "${f[@]}" 2>&1 | grep -aE "^ +×|FAIL |Tests |Test Files|Error:|Unhandled|expected" | cut -c1-${W:-240} | head -${L:-20}
