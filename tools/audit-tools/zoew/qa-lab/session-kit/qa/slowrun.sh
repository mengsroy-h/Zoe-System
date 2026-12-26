#!/bin/bash
# slowrun.sh <tag> <tree> <ms> <workers> [test files] : the Vitest suite with every crypto.subtle call slowed by <ms> real milliseconds (finds tests that count turns instead of waiting). SLOW_ALL=1 = also the browser and database tests. Result: qa/slow/<tag>.log
S=/tmp/claude-0/s/055719161725/scratchpad; Q=$S/qa; tag=$1 tree=$2 ms=$3 w=$4; shift 4; bash $Q/sync.sh $tree || exit 1; mkdir -p $Q/slow
cat > $S/$tree/tools/audit-tools/zoew/slow-crypto.ts <<'TS'
import { setTimeout as real } from 'node:timers';
const ms = Number(process.env.SLOW_MS || 8); const proto = Object.getPrototypeOf(crypto.subtle);
for (const name of ['digest', 'encrypt', 'decrypt', 'deriveBits', 'deriveKey', 'importKey', 'generateKey', 'sign', 'verify']) {
  const f = proto[name]; if (f.slowed) continue;
  const slow = async function (this: any, ...a: any[]) { const out = await f.apply(this, a); await new Promise((r) => real(r as any, ms)); return out; };
  (slow as any).slowed = true; Object.defineProperty(proto, name, { configurable: true, writable: true, value: slow });
}
TS
cat > $S/$tree/tools/audit-tools/zoew/vitest.slow.mts <<'TS'
import { mergeConfig } from 'vitest/config';
import base from './vitest.config.mts';
export default mergeConfig(base as any, { test: { setupFiles: ['../tools/audit-tools/zoew/slow-crypto.ts'], reporters: ['default'], silent: true, exclude: process.env.SLOW_ALL ? [] : ['../tools/audit-tools/zoew/tests/**/*browser*', '../tools/audit-tools/zoew/tests/**/*.pg.test.ts'] } });
TS
cd $S/$tree/ZoeW || exit 1
export FONTCONFIG_FILE=$S/fc/fonts-ci.conf SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin PATH=/opt/node24/bin:$PATH NO_COLOR=1
SLOW_MS=$ms node node_modules/vitest/vitest.mjs run --config ../tools/audit-tools/zoew/vitest.slow.mts --maxWorkers=$w "$@" > $Q/slow/$tag.log 2>&1; echo "slow $tag exit $?" >> $Q/slow/$tag.log
rm -f $S/$tree/tools/audit-tools/zoew/slow-crypto.ts $S/$tree/tools/audit-tools/zoew/vitest.slow.mts
