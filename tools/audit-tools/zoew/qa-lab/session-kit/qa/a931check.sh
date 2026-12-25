#!/bin/bash
# a931check.sh : document, version and runner checks on the emulator part alone (copy mt)
S=/tmp/claude-0/s/055719161725/scratchpad
export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
cd $S/mt || exit 1
git checkout -q -f --detach 02968c8 && git -C $S/pr510 diff --cached --binary > $S/qa/a931.patch && git apply --whitespace=nowarn $S/qa/a931.patch || { echo "patch failed"; exit 1; }
M=$(ZOE_MEASURE_ONLY=1 timeout 900 bash tools/audit-tools/run-all.sh 2>$S/qa/a931-measure.err | tail -1); echo "measure $M"
cd "$M" || exit 1
for x in doc-scope-test version-check version-bump-scope runall-runner-test; do
  ZOE_REPO_ROOT=$S/mt VERSIONSCOPE_GIT_DIR=$S/mt timeout 900 node tools/audit-tools/$x.js > $S/qa/a931-$x.log 2>&1; echo "$x exit $?"
done
echo finished
