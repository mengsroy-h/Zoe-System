#!/bin/bash
# mutlist.sh : switch-off runs of the two list files in the mutation copy
Q=/tmp/claude-0/s/055719161725/scratchpad/qa; bash $Q/tomt.sh | tail -1; cd $Q/../mt || exit 1; export MUT_ROOT=$PWD; T=history-reading-place-browser.test.ts
python3 -u $Q/mut.py ZoeW/src/app/components/history/ReadingPlace.tsx $T "Safari ចាស់" < $Q/mut-a930b.json > $Q/mut-a930b.txt 2>&1
python3 -u $Q/mut.py ZoeW/src/app/components/history/HistoryTableBody.tsx $T "Android" < $Q/mut-a927d.json > $Q/mut-a927d.txt 2>&1
python3 -u $Q/mut.py ZoeW/src/app/components/history/HistoryTableBody.tsx $T "Android" < $Q/mut-a927c.json > $Q/mut-a927c.txt 2>&1
cut -c1-120 $Q/mut-a930b.txt $Q/mut-a927d.txt $Q/mut-a927c.txt
