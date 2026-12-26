#!/bin/bash
# sync.sh <tree> : make a helper worktree (chk, mt, mt2) equal to pr510 now: HEAD + uncommitted changes + new files
S=/tmp/claude-0/s/055719161725/scratchpad; T=$S/$1; [ "$1" != pr510 ] && cd $T || exit 1
# a tree in use is never touched: a process of mine that works inside it stops the sync (this shell itself does not count)
for p in /proc/[0-9]*; do n=${p#/proc/}; [ "$n" = "$$" ] && continue; w=$(readlink $p/cwd 2>/dev/null) || continue; case "$w/" in "$T/"*) echo "⛔ $1 is in use by process $n ($(tr '\0' ' ' < $p/cmdline 2>/dev/null | cut -c1-90)) — not synced"; exit 1;; esac; done
git checkout -q -- . && git clean -fdq -e node_modules tools ZoeW/src docs .claude supabase && git checkout -q --detach $(git -C $S/pr510 rev-parse HEAD) || exit 1
git -C $S/pr510 diff --binary HEAD > $S/qa/sync-$1.patch; [ -s $S/qa/sync-$1.patch ] && git apply $S/qa/sync-$1.patch
git -C $S/pr510 ls-files --others --exclude-standard > $S/qa/sync-$1.new; [ -s $S/qa/sync-$1.new ] && tar cf - -C $S/pr510 -T $S/qa/sync-$1.new | tar xf - -C $T
echo "$1 = $(git rev-parse --short HEAD) + $(git status --short | wc -l) files"
