#!/bin/bash
# savekit.sh : copy the scripts of $S/qa and $S/labwf (own files, not logs) into session-kit with the path the bootstrap rewrites
S=/tmp/claude-0/s/055719161725/scratchpad; OLD=/tmp/claude-0/s/0557""19161725/scratchpad; K=$S/pr510/tools/audit-tools/zoew/qa-lab/session-kit
mkdir -p $K/qa $K/labwf; n=0
for f in $S/qa/*.sh $S/qa/*.py $S/qa/*.mjs $S/qa/mut-*.json $S/qa/plans-*.cmd $S/qa/*.cjs $S/qa/*.in $S/qa/left-9b.txt $S/qa/left-now2.txt $S/qa/changed-tests.txt $S/qa/known.txt $S/rounds/r*.txt $S/qa/race8/run.sh $S/qa/mut965/*.json $S/labwf/*.sh $S/labwf/*.py $S/labwf/round-*.txt; do
  [ -f "$f" ] || continue; r=${f#$S/}; d=$K/$r; mkdir -p "$(dirname "$d")"; t=$(mktemp); sed "s#$S#$OLD#g" "$f" > "$t"
  if ! cmp -s "$t" "$d"; then cp "$t" "$d"; [ -x "$f" ] && chmod +x "$d"; n=$((n+1)); echo "kit: $(basename "$f")"; fi; rm -f "$t"
done; echo "$n changed"
# work not yet committed (source, tests, docs) as one patch on the pushed head: git apply --index session-kit/wip.patch
( cd $S/pr510 && export GIT_INDEX_FILE=$S/labwf/index-wip && git read-tree HEAD && git -c advice.addIgnoredFile=false add -A -- ZoeW/src ZoeW/netlify ZoeW/public ZoeW/index.html ZoeW/README.md README.md ZoeKeyGen/README.md tools docs .claude CLAUDE.md supabase ':!tools/audit-tools/zoew/qa-lab' 2>/dev/null; git diff --cached --binary HEAD > $K/wip.patch; echo "wip.patch $(wc -c < $K/wip.patch) bytes on $(git rev-parse --short HEAD)" )
for h in HANDOFF HANDOFF-REFERENCE HANDOFF-OLD; do [ -s $S/$h.md ] || continue; sed "s#$S#\$S#g" $S/$h.md > $K/$h.md; done
grep -rnIE 'gmail|outlook\.|gh[pousr]_[A-Za-z0-9]{20,}|eyJhbGciOi|-----BEGIN .*PRIVATE' $S/pr510/tools/audit-tools/zoew/qa-lab --include=* -l | grep -v node_modules | head
