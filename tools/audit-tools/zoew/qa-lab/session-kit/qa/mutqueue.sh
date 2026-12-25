#!/bin/bash
# mutqueue.sh <name>… : run the named A965–A968 mutation lists one after another (each split over mt + mt2)
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; cd $Q
t() { local x=; for n in "$@"; do x=$x,$n.test.ts; done; echo ${x#,}; }
one() { local f T; case $1 in
 owner|owner2) f=domain/unproven-write.ts; T=$(t unproven-write-owner);;
 native) f=services/native-write-recovery.ts; T=$(t unproven-write-recovery native-live-failure scan-never-sent registry-purge-large-group-native);;
 supabase|supabase2) f=services/supabase-rtdb.ts; T=$(t unproven-write-recovery registry-purge-transport scan-transport-proof supabase-journal-recovery supabase-startup-recovery supabase-op-retention supabase-live-op-retention supabase-cross-tab-journal supabase-tenant-switch exchange-rate-unsaved cleanup-anchor-recovery);;
 scan) f=services/scan-operation.ts; T=$(t scan-never-sent);;
  wait2|wait3) f=services/scan-operation.ts; T=$(cd $S/pr510/tools/audit-tools/zoew/tests; ls scan-*.test.ts | tr '\n' ',' | sed 's/,$//');;
 wait) f=services/scan-operation.ts; T=$(t scan-never-sent scan-operation-recovery scan-recovery-fairness scan-pending);;
 round) f=services/native-write-recovery.ts; T=$(t scan-never-sent);;
 sync) f=services/network.ts; T=$(t scan-never-sent scan-reboot-closure);;
 lock) f=services/write-lock.ts; T=$(t write-lock-gate);;
 act) f=app/actions.ts; T=$(t write-lock-gate);;
 action) f=features/scan-action.ts; T=$(t write-lock-gate);;
 queue) f=features/scan-queue.ts; T=$(t write-lock-gate);;
 batch) f=features/batch-scan.ts; T=$(t write-lock-gate);;
 ledger|ledger2) f=domain/ledger.ts; T=$(t ledger-rolled-ring cleanup-ledger-key);;
 rate) f=features/exchange-rate.ts; T=$(t exchange-rate-unsaved);;
 note) f=services/write-recovery-note.ts; T=$(t exchange-rate-unsaved supabase-app-env);;
 init) f=services/firebase-init.ts; T=$(t exchange-rate-unsaved unproven-write-recovery supabase-app-env);;
 flow) f=services/connection-flow.ts; T=$(t exchange-rate-unsaved unproven-write-recovery);;
 sbsdk) f=services/supabase-sdk.ts; T=$(t supabase-sdk-edges);;
 esac; s=$(date +%s); bash mutsplit.sh $Q/mut965/$1.json ZoeW/src/$f $T > mut965/$1.out 2>&1; cp ms-a.log mut965/$1.a.log; cp ms-b.log mut965/$1.b.log; echo "== $1 $(( $(date +%s) - s ))s :: $(tr '\n' '|' < mut965/$1.out | cut -c1-900)"; }
for n in "$@"; do one $n; done; echo "== queue done"
