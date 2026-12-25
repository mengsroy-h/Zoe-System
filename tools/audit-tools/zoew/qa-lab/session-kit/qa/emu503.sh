#!/bin/bash
# emu503.sh <ចំនួនដង> <tag> [tree] ៖ រត់ run 0 នៃ emu/money-multidevice ម្តងហើយម្តងទៀត · រក្សា emulator.log ពេលធ្លាក់
S=/tmp/claude-0/s/055719161725/scratchpad; T=${3:-chk}; M=$S/$T/ZoeW/dist-audit/measure-root
export PATH=/opt/node24/bin:$PATH ZOE_RTDB_JAR=/root/.cache/firebase/emulators/firebase-database-emulator-v4.11.2.jar
export MONEYMD_STRICT=1 MONEYMD_RUNS=1 MONEYMD_RUN0=${RUN0:-0} MONEYMD_OPS=${OPS:-1} MONEYMD_CHROME=/opt/pw-browsers/chromium
O=$S/qa/emu503-$2; mkdir -p $O; [ -e $M/tools/firebase-provision/node_modules ] || ln -s $S/$T/tools/firebase-provision/node_modules $M/tools/firebase-provision/node_modules; cd $M || exit 1
for i in $(seq 1 $1); do
  mkdir -p $O/state-$i; s=$(date +%s)
  timeout 900 node tools/audit-tools/owned-rtdb-command.js --state $O/state-$i -- node tools/audit-tools/emu/money-multidevice-emu-test.js > $O/run-$i.log 2>&1
  c=$?; echo "$(date -u +%H:%M:%S) run $i exit $c · $(($(date +%s)-s)) s · $(grep -acE '^ *FAIL' $O/run-$i.log) FAIL · 503s in emulator log: $(cat $O/state-$i/*/emulator.log 2>/dev/null | grep -aciE 'exception|error|503')"
done
