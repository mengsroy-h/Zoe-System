#!/bin/bash
# round.sh <tag> [extra checkers]   on the frozen copy chk: guards, related Vitest, locks + contracts, structural extras, native bridge check
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; export TREE=chk PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
TAG=$1 T=1500 bash $Q/prepush.sh "$2"
bash $Q/related.sh $1
cd $S/chk/ZoeW && node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts $(cd .. && ls tools/audit-tools/zoew/tests/*lock*.test.ts* tools/audit-tools/zoew/tests/static-checker-contracts.test.ts tools/audit-tools/zoew/tests/*announce*.test.ts* tools/audit-tools/zoew/tests/*spell*.test.ts* 2>/dev/null | sed 's#^#../#') > $Q/locks-$1.log 2>&1; grep -E " × |Tests |Test Files" $Q/locks-$1.log | cut -c1-200
bash $Q/extra.sh
cd $S/chk/ZoeW && timeout 900 npm run -s native:check > $Q/native-$1.log 2>&1; echo "native exit $? · $(tail -2 $Q/native-$1.log | cut -c1-200)"
