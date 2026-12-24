#!/bin/bash
# snap.sh : freeze the present state of the PR worktree in a second worktree (chk) for long checks
S=/tmp/claude-0/s/055719161725/scratchpad; cd $S/pr510 || exit 1; H=$(git rev-parse HEAD)
[ -d $S/chk ] || git worktree add -q --detach $S/chk $H
for d in ZoeW supabase tools/firebase-provision; do [ -d $S/chk/$d/node_modules ] || cp -al $S/pr510/$d/node_modules $S/chk/$d/node_modules; done
cd $S/chk && git checkout -q -f --detach $H && git clean -fdq && git -C $S/pr510 diff --binary HEAD > $S/qa/snap.patch && { [ ! -s $S/qa/snap.patch ] || git apply --whitespace=nowarn $S/qa/snap.patch; }
git -C $S/pr510 ls-files -z --others --exclude-standard | while IFS= read -r -d '' f; do mkdir -p "$(dirname "$f")"; cp "$S/pr510/$f" "$f"; done
echo "chk = $(git rev-parse --short HEAD) + $(git status --porcelain | wc -l) changed files; same tree: $(diff <(cd $S/pr510 && git ls-files --cached --others --exclude-standard | sort | xargs -d '\n' sha1sum 2>/dev/null) <(git ls-files --cached --others --exclude-standard | sort | xargs -d '\n' sha1sum 2>/dev/null) > /dev/null && echo yes || echo NO)"
