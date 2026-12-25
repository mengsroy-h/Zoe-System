#!/bin/bash
# extra.sh : the four structural steps of zoew-suite that run-all's quick set does not include (purity, slot, doc, android)
S=/tmp/claude-0/s/055719161725/scratchpad; export PATH=/opt/node24/bin:$PATH; cd $S/${TREE:-pr510}/ZoeW || exit 1
for k in typecheck lint; do npm run -s $k > $S/qa/extra-$k.log 2>&1; echo "$k exit $?"; done
for k in purity slot doc android; do npm run -s $k:check > $S/qa/extra-$k.log 2>&1; echo "$k exit $? · $(tail -1 $S/qa/extra-$k.log | cut -c1-150)"; done
