#!/bin/bash
# onet.sh "<part of the test name>" <test files…> : like one.sh, but only the tests whose name holds the text
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=/tmp/claude-0/s/055719161725/scratchpad/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd ${TREE:-/tmp/claude-0/s/055719161725/scratchpad/pr510}/ZoeW || exit 1; n=$1; shift; f=(); for t in "$@"; do f+=("../tools/audit-tools/zoew/tests/$t"); done
timeout ${T:-110} node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts -t "$n" "${f[@]}" 2>&1 | grep -aE "^ +×|FAIL |Tests |Test Files|Error:|Unhandled|expected" | cut -c1-${W:-240} | head -${L:-20}
