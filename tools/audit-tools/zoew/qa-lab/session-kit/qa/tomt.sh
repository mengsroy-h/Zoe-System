# tomt.sh : put the present state of the PR worktree into the mutation copy ($S/mt)
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/mt && git checkout -q -f --detach $(git -C $S/pr510 rev-parse HEAD) && git -C $S/pr510 diff --binary HEAD > $S/qa/mt.patch && { [ ! -s $S/qa/mt.patch ] || git apply --whitespace=nowarn $S/qa/mt.patch; }
git -C $S/pr510 ls-files -z --others --exclude-standard | while IFS= read -r -d '' f; do mkdir -p "$(dirname "$f")"; cp "$S/pr510/$f" "$f"; done
git status --short | wc -l
