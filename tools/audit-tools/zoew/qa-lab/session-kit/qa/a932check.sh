#!/bin/bash
# a932check.sh : every check of the money fix on a frozen copy (mt)
S=/tmp/claude-0/s/055719161725/scratchpad
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd $S/qa && bash tomt.sh; cd $S/mt || exit 1
npm --prefix ZoeW run -s typecheck > $S/qa/a932-type.log 2>&1; echo "typecheck exit $?"
npm --prefix ZoeW run -s lint > $S/qa/a932-lint.log 2>&1; echo "lint exit $?"
node tools/audit-tools/strip-comments.js --check > $S/qa/a932-strip.log 2>&1; echo "strip-comments exit $?"
npm --prefix ZoeW run -s purity:check > $S/qa/a932-purity.log 2>&1; echo "purity exit $?"
M=$(ZOE_MEASURE_ONLY=1 timeout 900 bash tools/audit-tools/run-all.sh 2>$S/qa/a932-measure.err | tail -1); echo "measure $M"
cd "$M" || exit 1
for x in daily-collected-test collected-mirror-lifecycle-test collected-mirror-fuzz-test collected-value-fuzz-test late-commit-test price-edit-abort-test pickup-barcode-identity-test connection-recovery-test stall-lock-release-test state-hygiene partial-pickup-cleanup-test revenue-fuzz-test; do
  ZOE_REPO_ROOT=$S/mt timeout 900 node tools/audit-tools/$x.js > $S/qa/a932-$x.log 2>&1; echo "$x exit $? $(grep -cE '^ *FAIL' $S/qa/a932-$x.log) FAIL"
done
echo finished
