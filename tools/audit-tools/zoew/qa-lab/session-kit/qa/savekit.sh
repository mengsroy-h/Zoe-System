#!/bin/bash
# savekit.sh : copy the scripts of $S/qa and $S/labwf (own files, not logs) into session-kit with the path the bootstrap rewrites
S=/tmp/claude-0/s/055719161725/scratchpad; OLD=/tmp/claude-0/s/055719161725/scratchpad; K=$S/pr510/tools/audit-tools/zoew/qa-lab/session-kit
mkdir -p $K/qa $K/labwf; n=0
for f in $S/qa/*.sh $S/qa/*.py $S/qa/*.mjs $S/qa/mut-*.json $S/qa/plans-*.cmd $S/qa/left-9b.txt $S/labwf/*.sh $S/labwf/*.py $S/labwf/round-*.txt; do
  [ -f "$f" ] || continue; d=$K/$(basename "$(dirname "$f")")/$(basename "$f"); t=$(mktemp); sed "s#$S#$OLD#g" "$f" > "$t"
  if ! cmp -s "$t" "$d"; then cp "$t" "$d"; [ -x "$f" ] && chmod +x "$d"; n=$((n+1)); echo "kit: $(basename "$f")"; fi; rm -f "$t"
done; echo "$n changed"
# work not yet committed (source, tests, docs) as one patch on the pushed head: git apply --index session-kit/wip.patch
( cd $S/pr510 && export GIT_INDEX_FILE=$S/labwf/index-wip && git read-tree HEAD && git -c advice.addIgnoredFile=false add -A -- ZoeW/src ZoeW/netlify ZoeW/public ZoeW/index.html ZoeW/README.md README.md ZoeKeyGen/README.md tools docs .claude CLAUDE.md supabase ':!tools/audit-tools/zoew/qa-lab' 2>/dev/null; git diff --cached --binary HEAD > $K/wip.patch; echo "wip.patch $(wc -c < $K/wip.patch) bytes on $(git rev-parse --short HEAD)" )
sed "s#$S#\$S#g" $S/HANDOFF.md > $K/HANDOFF.md
grep -rnIE 'gmail|outlook\.|gh[pousr]_[A-Za-z0-9]{20,}|eyJhbGciOi|-----BEGIN .*PRIVATE' $S/pr510/tools/audit-tools/zoew/qa-lab --include=* -l | grep -v node_modules | head
