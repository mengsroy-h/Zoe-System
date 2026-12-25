#!/bin/bash
S=/tmp/claude-0/s/055719161725/scratchpad; export MUT_ROOT=$S/mt
T=close-pickup-key-race.test.ts,pickup-reopen-delete-race.test.ts,deep-audit-wave1-money-restore.test.ts
python3 -u $S/qa/mut.py ZoeW/src/domain/collected.ts $T < $S/qa/mut-a933.json
python3 -u $S/qa/mut.py ZoeW/src/domain/pickup.ts $T < $S/qa/mut-a933b.json
echo done
