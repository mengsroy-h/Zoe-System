#!/bin/bash
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/mt2/ZoeW || exit 1
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
s=$(date +%s); timeout 900 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts $(sed 's#^#../tools/audit-tools/zoew/tests/#' $S/qa/a939-tests.txt) > $S/qa/bg939.log 2>&1; echo "exit $? $(( $(date +%s) - s ))s" > $S/qa/bg939.done
