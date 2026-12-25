#!/bin/bash
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; export TREE=chk
date -u +%H:%M:%S; TAG=a909 T=900 bash $Q/prepush.sh lookup-freshness-test,lookup-prefetch-test,lookup-config-secret-test,network-pressure-test,sheet-import-test,health-check-test,auth-recovery-test,repository-file-coverage
date -u +%H:%M:%S; bash $Q/related.sh a909 HEAD; date -u +%H:%M:%S; bash $Q/extra.sh; date -u +%H:%M:%S
