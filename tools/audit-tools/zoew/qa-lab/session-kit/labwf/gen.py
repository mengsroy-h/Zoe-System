# gen.py <out.yml> <rows file> : the lab workflow from a list "lab engine ENV=val,ENV=val" (one job per line)
import sys
rows=[l.split() for l in open(sys.argv[2],encoding='utf-8') if l.strip() and not l.startswith('#')]
head='''name: QA lab (temporary)
on:
  push:
    branches: ['claude/affectionate-archimedes-ifsvi4']
permissions:
  contents: read
concurrency:
  group: qa-lab-${{ github.sha }}
  cancel-in-progress: true
jobs:
  lab:
    name: ${{ matrix.lab }} ${{ matrix.engine }} ${{ matrix.set }}
    runs-on: ubuntu-latest
    timeout-minutes: 24
    strategy:
      fail-fast: false
      max-parallel: %(par)s
      matrix:
        include:
%(rows)s
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: '24'
          package-manager-cache: false
          cache: npm
          cache-dependency-path: ZoeW/package-lock.json
      - run: npm ci --prefix ZoeW --prefer-offline --no-audit --no-fund
      - run: npm ci --prefix supabase --prefer-offline --no-audit --no-fund
      - uses: actions/setup-java@v6
        if: contains(matrix.set, 'firebase')
        with:
          distribution: temurin
          java-version: '21'
      - name: database emulator
        if: contains(matrix.set, 'firebase')
        run: npm ci --prefix tools/firebase-provision --prefer-offline --ignore-scripts --no-audit --no-fund && bash tools/actions-runners/prepare-audit-cache.sh database
      - run: echo 'Acquire::Retries "6"; Acquire::http::Timeout "15"; Acquire::https::Timeout "15";' | sudo tee /etc/apt/apt.conf.d/99lab > /dev/null
      - run: for n in 1 2 3 4; do timeout 200 node ZoeW/node_modules/playwright-core/cli.js install --with-deps ${{ matrix.engine }} ${{ contains(fromJSON('["bell","account"]'), matrix.lab) && 'chromium' || '' }} > /tmp/pw.log 2>&1 && exit 0; sudo fuser -k -w /var/lib/dpkg/lock-frontend || true; sudo dpkg --configure -a || true; done; tail -40 /tmp/pw.log; exit 1
      - run: cd ZoeW && VITE_EXPOSE_GLOBALS=1 node node_modules/vite/bin/vite.js build ${{ matrix.engine == 'chromium' && '--sourcemap' || '' }} --outDir lab-dist --logLevel error
      - name: the Android copy
        if: contains(fromJSON('["droid","droid2","terms"]'), matrix.lab)
        run: cd ZoeW && test ! -e android/app/google-services.json && echo '{}' > android/app/google-services.json && VITE_EXPOSE_GLOBALS=1 node node_modules/vite/bin/vite.js build --mode android --sourcemap --outDir lab-apk --logLevel error && node node_modules/vite/bin/vite.js build --mode android --outDir lab-apk-prod --logLevel error && rm android/app/google-services.json
      - name: the live version
        if: contains(fromJSON('["upgrade","leftover","flingtrace","fingerlist"]'), matrix.lab)
        run: |
          git fetch -q --depth 1 origin main && git worktree add -q --detach /tmp/live FETCH_HEAD && ln -s "$PWD/ZoeW/node_modules" /tmp/live/ZoeW/node_modules
          (cd /tmp/live/ZoeW && VITE_EXPOSE_GLOBALS=1 node node_modules/vite/bin/vite.js build --outDir lab-old --logLevel error) && mv /tmp/live/ZoeW/lab-old ZoeW/lab-old
          grep -o "zoew-v[0-9]*" ZoeW/lab-old/sw.js | sort -u | head -2; grep -o "zoew-v[0-9]*" ZoeW/lab-dist/sw.js | sort -u | head -2
      - name: screen tools
        if: matrix.lab == 'confirm'
        run: sudo apt-get install -y -qq xvfb xdotool openbox > /tmp/apt.log 2>&1 || (tail -20 /tmp/apt.log; exit 1)
      - name: a clock that can be moved
        if: contains(fromJSON('["days","pgclock"]'), matrix.lab)
        run: (sudo apt-get update -qq && sudo apt-get install -y -qq faketime) > /tmp/apt.log 2>&1 || (tail -20 /tmp/apt.log; exit 1)
      - name: axe
        if: contains(fromJSON('["axeall","a11y","contrast","contrastbar","lightlook"]'), matrix.lab)
        run: npm install --prefix /tmp/axe --no-audit --no-fund --ignore-scripts axe-core@4.14.1 && ls -la /tmp/axe/node_modules/axe-core/axe.min.js
      - name: the App's own fonts
        if: matrix.lab == 'vt'
        run: bash tools/actions-runners/prepare-audit-cache.sh fonts
      - name: LAB
        env: { LAB_AXE: /tmp/axe/node_modules/axe-core/axe.min.js, LAB_OUT: /tmp/out, LAB_COV: "${{ matrix.engine == 'chromium' && '/tmp/cov' || '' }}", LAB_DIST: lab-dist, LAB_TAG: new, LAB_ENGINE: '${{ matrix.engine }}', LAB: '${{ matrix.lab }}', SET: '${{ matrix.set }}' }
        run: |
          set +e; mkdir -p /tmp/out /tmp/shots
          for one in ${SET//,/ }; do one="${one//;/,}"; export "${one//\\~/ }"; done
          if [ "$LAB" = confirm ]; then export LAB_HEADED=1; xvfb-run -a -s "-screen 0 1440x900x24" bash -c 'openbox & sleep 1; timeout 900 node tools/audit-tools/zoew/qa-lab/confirm.mjs' > /tmp/lab.log 2>&1; elif [ "$LAB" = days ]; then LAB_VERBOSE=1 bash tools/audit-tools/zoew/qa-lab/clockrun.sh timeout 1000 node tools/audit-tools/zoew/qa-lab/days.mjs > /tmp/lab.log 2>&1; else timeout 900 node tools/audit-tools/zoew/qa-lab/$LAB.mjs > /tmp/lab.log 2>&1; fi
          code=$?; cut -c1-900 /tmp/lab.log; echo "exit $code"
          [ -n "$(ls /tmp/shots)" ] && LAB_COV= node tools/audit-tools/zoew/qa-lab/shotlog.mjs /tmp/shots
          [ -d /tmp/cov ] && node tools/audit-tools/zoew/qa-lab/cov.mjs /tmp/cov --bits
          grep -q TOTAL /tmp/lab.log || { echo 'NO TOTAL'; exit 3; }
          ! grep -qE '^ *FAIL' /tmp/lab.log
'''
out=[]
for r in rows:
    out.append("          - { lab: %s, engine: %s, set: '%s' }"%(r[0],r[1],r[2] if len(r)>2 else ''))
par=sys.argv[3] if len(sys.argv)>3 else '20'
open(sys.argv[1],'w',encoding='utf-8').write(head.replace('%(rows)s','\n'.join(out)).replace('%(par)s',par))
print(len(rows),'jobs')
