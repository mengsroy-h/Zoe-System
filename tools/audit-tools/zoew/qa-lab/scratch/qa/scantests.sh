#!/bin/bash
export PATH=/opt/node24/bin:$PATH
cd /tmp/claude-0/s/055719161725/scratchpad/pr510/ZoeW; T=../tools/audit-tools/zoew/tests; L=/tmp/claude-0/s/055719161725/scratchpad/qa/chain-1.log
node node_modules/typescript/bin/tsc -p tsconfig.app.json --noEmit 2>&1 | head -12
timeout 110 node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.config.mts $T/hardware-scanner.test.tsx $T/scanner-modal-queue.test.tsx $T/scanner-every-page.test.tsx $T/ask-dialog-scanner.test.tsx $T/zto-palm-sign.test.tsx $T/modal-keyboard.test.tsx > $L 2>&1; grep "Tests " $L; grep "×" $L | cut -c1-230 | sort -u | head -40; grep -n "AssertionError\|Error:\|❯ .*test.tsx:" $L | cut -c1-200 | head -${1:-12}
