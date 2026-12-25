#!/bin/bash
Q=/tmp/claude-0/s/055719161725/scratchpad/qa; bash $Q/tomt.sh | tail -1; cd $Q/../mt || exit 1; export MUT_ROOT=$PWD; T=history-reading-place-browser.test.ts; F=ZoeW/src/app/components/history/HistoryTableBody.tsx
python3 -u $Q/mut.py $F $T "Android" < $Q/mut-a927e.json; python3 -u $Q/mut.py $F $T "PC ៖" < $Q/mut-a927f.json; python3 -u $Q/mut.py $F $T "Safari ចាស់" < $Q/mut-a927g.json
