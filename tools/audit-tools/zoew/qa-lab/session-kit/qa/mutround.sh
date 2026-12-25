#!/bin/bash
S=/tmp/claude-0/s/055719161725/scratchpad; export FONTCONFIG_FILE=$S/fc/fonts-ci.conf
bash $S/qa/mutsplit.sh $S/qa/muttap.json ZoeW/src/app/behaviors/second-tap.ts second-tap-browser.test.ts > $S/qa/muttap.out 2>&1
bash $S/qa/mutsplit.sh $S/qa/mutall952.json ZoeW/src/domain/pickup.ts pickup-reopen-delete-race.test.ts > $S/qa/mutrace.out 2>&1
echo done > $S/qa/mutround.done
