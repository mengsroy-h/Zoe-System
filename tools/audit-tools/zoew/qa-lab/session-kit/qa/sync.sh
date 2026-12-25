#!/bin/bash
# sync.sh <tree> : make a helper worktree (chk, mt, mt2) equal to pr510 now: HEAD + uncommitted changes + new files
S=/tmp/claude-0/s/055719161725/scratchpad; T=$S/$1; [ "$1" != pr510 ] && cd $T || exit 1
git checkout -q -- . && git clean -fdq -e node_modules tools ZoeW/src docs .claude supabase && git checkout -q --detach $(git -C $S/pr510 rev-parse HEAD) || exit 1
git -C $S/pr510 diff --binary HEAD > $S/qa/sync-$1.patch; [ -s $S/qa/sync-$1.patch ] && git apply $S/qa/sync-$1.patch
git -C $S/pr510 ls-files --others --exclude-standard > $S/qa/sync-$1.new; [ -s $S/qa/sync-$1.new ] && tar cf - -C $S/pr510 -T $S/qa/sync-$1.new | tar xf - -C $T
echo "$1 = $(git rev-parse --short HEAD) + $(git status --short | wc -l) files"
