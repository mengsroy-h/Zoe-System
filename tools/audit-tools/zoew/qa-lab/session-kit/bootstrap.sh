#!/bin/bash
# bootstrap.sh <scratch directory> : rebuild the working place of the PR 510 QA in a fresh Linux container.
# Run it from any clone of the repository:  bash <this folder>/bootstrap.sh /absolute/scratch/dir
# Every step can be repeated. It only reads GitHub, npm, nodejs.org and the Ubuntu mirror; it pushes nothing.
set -u; S=${1:?give an absolute scratch directory}; K=$(cd "$(dirname "$0")" && pwd); R=$(git rev-parse --show-toplevel) || exit 1
PRB=claude/qa-second-pass; OLD=/tmp/claude-0/s/055719161725/scratchpad; mkdir -p "$S"; say() { echo "== $*"; }
say "1 scripts"; for d in qa labwf emustress float ft fc; do mkdir -p "$S/$d"; cp -r "$K/$d"/. "$S/$d/"; done
[ "$S" = "$OLD" ] || grep -rlF "$OLD" "$S/qa" "$S/labwf" "$S/emustress" "$S/float" "$S/ft" "$S/fc" | xargs -r sed -i "s#$OLD#$S#g"
sed -i "s#/home/user/Zoe-System#$R#g" "$S"/ft/run.sh "$S"/qa/*.sh
say "2 Node 24"; if [ ! -x /opt/node24/bin/node ]; then D=$(mktemp -d); ( cd "$D" && U=https://nodejs.org/dist/latest-v24.x && curl -fsSLO $U/SHASUMS256.txt && F=$(grep -o 'node-v24[^ ]*-linux-x64.tar.xz' SHASUMS256.txt | head -1) && curl -fsSLO "$U/$F" && grep " $F\$" SHASUMS256.txt | sha256sum -c - && mkdir -p /opt/node24 && tar -xJf "$F" -C /opt/node24 --strip-components=1 ); fi
export PATH=/opt/node24/bin:$PATH; node -v; npm -v
say "3 worktree of the PR"; git -C "$R" fetch -q origin "$PRB" main; [ -d "$S/pr510" ] || git -C "$R" worktree add -q -B "$PRB" "$S/pr510" "origin/$PRB"
git -C "$S/pr510" log --oneline -1 | cut -c1-90; X=$(git -C "$R" rev-parse --git-common-dir); case $X in /*) ;; *) X=$R/$X;; esac
for l in tools/audit-tools/zoew/qa-lab/ ZoeW/lab-dist/ ZoeW/lab-old/ ZoeW/lab-cov/ ZoeW/lab-new/ ZoeW/lab-apk/ ZoeW/lab-apk-prod/; do grep -qxF "$l" "$X/info/exclude" || echo "$l" >> "$X/info/exclude"; done
L=$S/pr510/tools/audit-tools/zoew/qa-lab; mkdir -p "$L"; cp -r "$K/.."/. "$L"/
say "4 packages"; cd "$S/pr510" && npm ci --prefix ZoeW --no-audit --no-fund 2>&1 | tail -1; npm ci --prefix supabase --no-audit --no-fund 2>&1 | tail -1; npm ci --prefix tools/firebase-provision --ignore-scripts --no-audit --no-fund 2>&1 | tail -1
[ -e tools/audit-tools/zoew/node_modules ] || ln -s ../../../ZoeW/node_modules tools/audit-tools/zoew/node_modules
say "5 browser where the checkers look"; C=$(ls -d /opt/pw-browsers/chromium-*/chrome-linux* 2>/dev/null | grep -v chromium-1194 | head -1); [ -n "$C" ] && mkdir -p /opt/pw-browsers/chromium-1194 && ln -sfn "$C" /opt/pw-browsers/chromium-1194/chrome-linux; ls -d /opt/pw-browsers/chromium-1194/chrome-linux/chrome
say "6 fonts (the owner asked for the real ones in every picture)"; bash tools/actions-runners/prepare-audit-cache.sh fonts 2>&1 | tail -2; mkdir -p /root/.fonts/zoe-lab; for u in kantumruypro/KantumruyPro%5Bwght%5D.ttf notosanskhmer/NotoSansKhmer%5Bwdth%2Cwght%5D.ttf; do f=/root/.fonts/zoe-lab/$(basename "${u%%%*}").ttf; [ -s "$f" ] || curl -fsSL -o "$f" "https://raw.githubusercontent.com/google/fonts/main/ofl/$u"; done; fc-cache -f; fc-match "Kantumruy Pro"
say "7 Postgres that another user can read"; mkdir -p /tmp/zoe-lab-pg; [ -d /tmp/zoe-lab-pg/native ] || cp -a supabase/node_modules/@embedded-postgres/linux-x64/native /tmp/zoe-lab-pg/native; chmod -R a+rX /tmp/zoe-lab-pg; ls /tmp/zoe-lab-pg/native/bin | tr '\n' ' '; echo
say "8 database emulator"; J=/root/.cache/firebase/emulators/firebase-database-emulator-v4.11.2.jar; [ -s $J ] || ( cd tools/firebase-provision && npx --no-install firebase setup:emulators:database 2>&1 | tail -1 ); ls -la /root/.cache/firebase/emulators/ | tail -2
say "9 Java 25 as in CI (the image has another one)"; if [ ! -x "$S/jdk25/root/usr/lib/jvm/java-25-openjdk-amd64/bin/java" ]; then mkdir -p "$S/jdk25/deb" "$S/jdk25/root"; ( cd "$S/jdk25/deb" && apt-get update -qq 2>/dev/null; apt-get download openjdk-25-jre-headless 2>&1 | tail -1; dpkg -x openjdk-25-jre-headless_*.deb ../root ); fi
J=$S/jdk25/root/usr/lib/jvm/java-25-openjdk-amd64   # the package links its settings to /etc, which stays inside our unpacked copy
find "$J" \( -type l -o -type f -size -200c \) | while read -r f; do if [ -L "$f" ]; then t=$(readlink "$f"); else t=$(head -c 200 "$f" | tr -d '\0'); fi; case $t in /etc/java-25-openjdk/*) [ -f "$S/jdk25/root$t" ] && cp --remove-destination "$S/jdk25/root$t" "$f";; esac; done
"$J/bin/java" -version 2>&1 | tail -1
say "10 copies for long checks"; for t in mt chk mt2; do [ -d "$S/$t" ] || git worktree add -q --detach "$S/$t" HEAD; for d in ZoeW supabase tools/firebase-provision; do [ -d "$S/$t/$d/node_modules" ] || cp -al "$S/pr510/$d/node_modules" "$S/$t/$d/node_modules"; done; [ -e "$S/$t/tools/audit-tools/zoew/node_modules" ] || ln -s ../../../ZoeW/node_modules "$S/$t/tools/audit-tools/zoew/node_modules"; done
say "11 lab builds"; bash "$S/qa/build.sh"; bash "$S/qa/build-prod.sh"
say "ready: S=$S · read $K/HANDOFF.md"
