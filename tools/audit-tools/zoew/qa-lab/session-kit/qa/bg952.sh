#!/bin/bash
# waits for the Firebase lab to free port 9000, then the six emulator checks in chk
S=/tmp/claude-0/s/055719161725/scratchpad
until [ -e $S/qa/labs/a952c-fb.done ]; do sleep 2; done
bash $S/qa/sync.sh chk > $S/qa/bg952.log 2>&1
TREE=chk bash $S/qa/emu25.sh "emu/crud-rules-flow,emu/money-multidevice,emu/restore-mutation,emu/cleanup-consumed-sdk,emu/trash-generation-sdk,emu/pickup-reset-applied-sdk" a952 2400 >> $S/qa/bg952.log 2>&1
echo DONE >> $S/qa/bg952.log
