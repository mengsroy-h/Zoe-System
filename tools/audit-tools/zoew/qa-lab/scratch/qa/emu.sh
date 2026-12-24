#!/bin/bash
# emu.sh <names,comma separated> ៖ រត់ checker តាម run-all.sh ពិត (emulator ផ្ទាល់ខ្លួន) — បរិស្ថានដូច CI
cd /tmp/claude-0/s/055719161725/scratchpad/pr510 || exit 1
export PATH=/opt/node24/bin:$PATH ZOE_RTDB_JAR=/root/.cache/firebase/emulators/firebase-database-emulator-v4.11.2.jar
export SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
export RUNALL_ONLY=$1
L=/tmp/claude-0/s/055719161725/scratchpad/qa/emu-${2:-run}.log
timeout ${3:-590} bash tools/audit-tools/run-all.sh > $L 2>&1
echo "exit $?"
grep -aE "FAIL|SKIP|PARTIAL|❌" $L | grep -v "0 FAIL" | cut -c1-240 | head -20
tail -n 6 $L | cut -c1-220
