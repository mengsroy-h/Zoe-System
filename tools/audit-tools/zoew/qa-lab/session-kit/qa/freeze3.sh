#!/bin/bash
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/qa
for i in 1 2 3; do LOG=$S/qa/freeze-all-$i.log T=1700 python3 freeze.py $S/mt 300 700 $(cat changed-tests.txt) > freeze-all-$i.out 2>&1; done; echo done > freeze3.done
