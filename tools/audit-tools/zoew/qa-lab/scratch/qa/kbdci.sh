#!/bin/bash
# kbd.sh <tree> <part…> : single parts of the keyboard-device checker on an existing measure tree, one after the other
S=/tmp/claude-0/s/055719161725/scratchpad; M=$S/$1/ZoeW/dist-audit/measure-root; shift; export FONTCONFIG_FILE=$S/fc/fonts-ci.conf PATH=/opt/node24/bin:$PATH; cd $M || exit 1
for p in "$@"; do s=$(date +%s); timeout 900 node tools/audit-tools/modal-keyboard-device-test.js --part=$p/4 > $S/qa/kbd-part$p.log 2>&1; echo "part $p exit $? $(($(date +%s)-s)) s · $(tail -1 $S/qa/kbd-part$p.log | cut -c1-120)"; grep -E "^ *FAIL" $S/qa/kbd-part$p.log | cut -c1-300 | head -5; done
