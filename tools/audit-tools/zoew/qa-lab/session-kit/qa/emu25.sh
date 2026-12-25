#!/bin/bash
# emu25.sh <names,comma separated> <tag> [seconds] ៖ ដូច emu.sh ប៉ុន្តែលើ Java 25 (ដូច CI) ក្នុងច្បាប់ចម្លង chk
cd /tmp/claude-0/s/055719161725/scratchpad/${TREE:-chk} || exit 1
export PATH=/tmp/claude-0/s/055719161725/scratchpad/jdk25/root/usr/lib/jvm/java-25-openjdk-amd64/bin:/opt/node24/bin:$PATH
export ZOE_RTDB_JAR=/root/.cache/firebase/emulators/firebase-database-emulator-v4.11.2.jar SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin CRUD_FLOW_STRICT=1 SUPABASE_STRICT=1
export RUNALL_ONLY=$1
L=/tmp/claude-0/s/055719161725/scratchpad/qa/emu25-${2:-run}.log
java -version 2>&1 | tail -1 | cut -c1-90
timeout ${3:-2400} bash tools/audit-tools/run-all.sh > $L 2>&1
echo "exit $?"
grep -aE "FAIL|SKIP|PARTIAL|❌" $L | grep -v "0 FAIL" | cut -c1-240 | head -20
tail -n 6 $L | cut -c1-220
