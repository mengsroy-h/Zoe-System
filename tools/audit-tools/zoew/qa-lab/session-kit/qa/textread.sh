#!/bin/bash
# textread.sh <tag>   run every Vitest file that reads files as text (vitest «related» does not see those)
S=/tmp/claude-0/s/055719161725/scratchpad
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd $S/${TREE:-pr510}/ZoeW || exit 1
f=(); while read -r t; do f+=("../tools/audit-tools/zoew/tests/$t"); done < <(cd ..; grep -lE "readFileSync|readdirSync|readFile\(|\?raw" -r tools/audit-tools/zoew/tests --include=*.test.ts --include=*.test.tsx | xargs -n1 basename | sort -u)
node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "${f[@]}" > $S/qa/textread-$1.log 2>&1
grep -aE ' × |Tests |Test Files|Errors |Unhandled|^ FAIL' $S/qa/textread-$1.log | sort -u | cut -c1-260 | head -40
