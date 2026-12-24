#!/bin/bash
# the pushed commit in the comparison copy: build its measure tree, then the keyboard part that failed on the changed tree
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/base || exit 1
export FONTCONFIG_FILE=$S/fc/fonts.conf PATH=/opt/node24/bin:$PATH
git checkout -q --detach 4ec531e && git log -1 --format=%h
ZOE_MEASURE_ONLY=1 timeout 900 bash tools/audit-tools/run-all.sh > $S/qa/base-measure.log 2>&1; echo "measure exit $?"; tail -1 $S/qa/base-measure.log
cp $S/qa/kbd-part2.log $S/qa/kbd-part2-a866.log 2>/dev/null
bash $S/qa/kbd.sh base 2
