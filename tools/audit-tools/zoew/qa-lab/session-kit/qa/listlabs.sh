#!/bin/bash
# every list lab on the present build; one line per run
cd /tmp/claude-0/s/055719161725/scratchpad/pr510/tools/audit-tools/zoew/qa-lab; export PATH=/opt/node24/bin:$PATH LAB_DIST=${LAB_DIST:-lab-new}
O=/tmp/claude-0/s/055719161725/scratchpad/qa/listlabs; mkdir -p $O
run() { n=$1; shift; ( env "$@" timeout 110 node ${n%%:*}.mjs > "$O/${n//:/-}.txt" 2>&1; echo "exit $?" >> "$O/${n//:/-}.txt" ) & }
for d in android android-sm atab; do run hidetop:$d LAB_DEV=$d; run arrive:$d LAB_DEV=$d TOPS=80,400,900,1500,2600; wait; done
run hiddenlist:android LAB_DEV=android; run fingerlist:android LAB_DEV=android; run paintrow:android LAB_DEV=android; wait
run barlist:android LAB_DEV=android; run bottomfling:android LAB_DEV=android JUMP=1; run tabs:pc LAB_DEVICES=pc-chrome,atab-desk; wait
echo done
