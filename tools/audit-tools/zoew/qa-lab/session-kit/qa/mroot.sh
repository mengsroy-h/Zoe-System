#!/bin/bash
# mroot.sh <checker.js>… : a measure root without Chromium (the build stops before the React markup is drawn into index.html): checkers that read index.html as text cannot be judged here, all others can. Helper tree mt2, result in $S/mroot
S=/tmp/claude-0/s/055719161725/scratchpad; T=$S/mt2; M=$S/mroot; export PATH=/opt/node24/bin:$PATH FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin
bash $S/qa/sync.sh mt2 || exit 1; cd $T; (cd ZoeW && node ../tools/audit-tools/zoew/scripts/build-audit.mjs) > $S/qa/mroot-build.log 2>&1; ls ZoeW/dist-audit/ZoeW/app.js || { tail -5 $S/qa/mroot-build.log; exit 1; }
rm -rf "$S/mroot"; mkdir -p $M; git ls-files -z --cached --others --exclude-standard | grep -zv '^ZoeW/' | tar --null -T - -cf - | tar -xf - -C $M; cp -r ZoeW/dist-audit/ZoeW $M/ZoeW
for f in netlify.toml package.json package-lock.json README.md .env.android; do cp ZoeW/$f $M/ZoeW/; done; mkdir -p $M/ZoeW/netlify; cp -r ZoeW/netlify/functions ZoeW/netlify/lib $M/ZoeW/netlify/; ln -s $T/ZoeW/node_modules $M/node_modules; mkdir -p $M/ZoeW/public; 
export ZOE_REPO_ROOT=$T ZOE_MEASURE_ROOT=$M NODE_PATH=$T/ZoeW/node_modules ZOEWSUITE_APP_DIR=$T REPOCOVER_APP_DIR=$T VERSIONSCOPE_GIT_DIR=$T DOCSCACHE_APP_DIR=$T SECURITYGUARD_APP_DIR=$T; mkdir -p $S/qa/area; cd $M
printf '%s\n' "$@" | xargs -P ${P:-3} -I{} bash -c 'n=$(basename {} .js); s=$(date +%s); timeout 170 node tools/audit-tools/{} > '$S/qa/area'/$n.log 2>&1; r=$?; echo "$r $(($(date +%s)-s))s {}"' | sort -n
