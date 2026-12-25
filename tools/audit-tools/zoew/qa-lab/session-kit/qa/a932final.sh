#!/bin/bash
# a932final.sh : the last checks of the money fix on a frozen copy (mt): static checks, documents, money checkers, tests of the area, then every condition switched off
S=/tmp/claude-0/s/055719161725/scratchpad
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd $S/qa && bash tomt.sh; cd $S/mt || exit 1
for c in "npm --prefix ZoeW run -s typecheck" "npm --prefix ZoeW run -s lint" "node tools/audit-tools/strip-comments.js --check" "npm --prefix ZoeW run -s purity:check"; do $c > $S/qa/a932f-static.log 2>&1; echo "$c ➜ exit $?"; done
M=$(ZOE_MEASURE_ONLY=1 timeout 900 bash tools/audit-tools/run-all.sh 2>$S/qa/a932f-measure.err | tail -1); echo "measure $M"
( cd "$M" && for x in doc-scope-test version-check version-bump-scope daily-collected-test late-commit-test price-edit-abort-test pickup-barcode-identity-test collected-mirror-lifecycle-test collected-mirror-fuzz-test collected-value-fuzz-test connection-recovery-test state-hygiene; do
  ZOE_REPO_ROOT=$S/mt VERSIONSCOPE_GIT_DIR=$S/mt timeout 900 node tools/audit-tools/$x.js > $S/qa/a932f-$x.log 2>&1; echo "$x exit $? $(grep -cE '^ *FAIL' $S/qa/a932f-$x.log) FAIL"; done )
cd $S/mt/ZoeW && t=(); for f in $(grep -lE "reconcileCollectedHistory|resumePickupIntents|pickupCollectedKeys|readPickupTruthViews|settlePickupCollected" ../tools/audit-tools/zoew/tests/*.test.ts*) ../tools/audit-tools/zoew/tests/{static-checker-contracts,zto-lock,forbidden-zone-lock}.test.ts; do t+=("$f"); done
timeout 900 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts "${t[@]}" > $S/qa/a932f-area.log 2>&1; echo "area ${#t[@]} files exit $?"; grep -aE "^ +×|FAIL |Tests |Test Files" $S/qa/a932f-area.log | cut -c1-200 | head -12
cd $S/qa; export MUT_ROOT=$S/mt
python3 -u mut.py ZoeW/src/domain/collected.ts close-pickup-key-race.test.ts,remove-pickup-key.test.ts,collected-mirror-durable.test.ts,collected-price-day-scope.test.ts < mut-a932-collected.json 2>&1 | cut -c1-170
python3 -u mut.py ZoeW/src/domain/pickup.ts close-pickup-key-race.test.ts,remove-pickup-key.test.ts < mut-a932-pickup.json 2>&1 | cut -c1-170
echo finished
