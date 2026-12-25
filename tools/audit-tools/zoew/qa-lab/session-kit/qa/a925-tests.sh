#!/bin/bash
# related tests of the changed source + every changed test file + lock and contract tests, on the frozen copy
S=/tmp/claude-0/s/055719161725/scratchpad; export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf
cd $S/chk/ZoeW || exit 1
changed=$(git diff --name-only HEAD -- ../tools/audit-tools/zoew/tests | grep '\.test\.tsx\?$' | sed 's#^#../#')
node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts $changed ../tools/audit-tools/zoew/tests/static-checker-contracts.test.ts ../tools/audit-tools/zoew/tests/zto-lock.test.ts ../tools/audit-tools/zoew/tests/forbidden-zone-lock.test.ts ../tools/audit-tools/zoew/tests/logout-state-sentinel.test.ts > $S/qa/a925-changed.log 2>&1
echo "changed exit $?"; grep -E ' × |Tests |Test Files|Errors |Unhandled|^ FAIL' $S/qa/a925-changed.log | sort -u | cut -c1-200 | head -20
TREE=chk bash $S/qa/related.sh a925 HEAD
