#!/bin/bash
# actlogs.sh <run id> : keep the LAB part of every finished job; print totals and failures
S=/tmp/claude-0/s/055719161725/scratchpad; D=$S/qa/act/$1; mkdir -p $D
for n in 1 2 3; do gh api "repos/mengsroy-h/zoe-system/actions/runs/$1/jobs?per_page=100&page=$n" --jq '.jobs[] | select(.status=="completed") | [.id,.conclusion,.name] | @tsv'; done > $D/jobs.tsv
while IFS=$'\t' read -r id con name; do f="$D/$(echo "$name" | tr ' =/,' '----').log"; [ -s "$f" ] && continue; gh api "repos/mengsroy-h/zoe-system/actions/jobs/$id/logs" 2>/dev/null | sed -E 's/^[0-9T:.-]+Z //' > "$f"; done < $D/jobs.tsv
wc -l < $D/jobs.tsv
