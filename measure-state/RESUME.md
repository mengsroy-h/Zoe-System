# ស្ថានភាពការវាស់ checker ៖ របៀបបន្តដោយមិនចាប់ពីសូន្យ

ឯកសារ `state.tar.xz` មានឧបករណ៍ ផែនការ និងលទ្ធផលទាំងអស់នៃការបំបែក App ដោយចេតនា (គោល ៖ commit `2109c73`)។

- `vt/plan1.json` ➜ `vt/res1.jsonl` ៖ មុខងារ ZoeW `src/**` (6,362)។ `vt/plan2.json` ➜ `vt/res2.jsonl` ៖ Netlify · ZoeKeyGen · Service Worker (1,218)។
- `by:null` = រស់ (គ្មានតេស្តចាប់)។ `vt/judged.txt` = id ដែលវិនិច្ឆ័យរួច។ `vt/ckmut.jsonl` = ជុំតាម checker។ `cov.json` = checker ណារត់មុខងារណា។
- `mutrun.mjs` រំលង key ដែលមានក្នុងឯកសារលទ្ធផល ➜ បន្តពីកន្លែងឈប់។

## បន្ត

1. `mkdir -p $SCR && tar xJf state.tar.xz -C $SCR` (SCR = ថត scratchpad ដែល `env.sh` ចង្អុល ឬកែផ្លូវក្នុង `env.sh` · `ns.sh` · `one.sh` · `tools/run-mut-ns.sh`)។
2. បើ `$SCR/w/two` · `$SCR/w/mut` បាត់ ៖ `git archive 2109c73` ចូលថតនីមួយៗ · `npm ci --prefix ZoeW` · សម្រាប់ `w/mut` រត់ `node tools/apply-schemata.cjs $SCR/w/mut $SCR/vt/manifest.json`។
3. `VT_WORKERS=3 VT_BATCH=300 $SCR/ns.sh two /mnt/t/run-mut-ns.sh $SCR/vt/plan1.json $SCR/vt/res1.jsonl 112`
4. `VT_CONFIG=mutdisk.config.mts VT_ACTIVE_DIR=$SCR/vt/active2 VT_WORKERS=1 VT_BATCH=60 $SCR/ns.sh mut /mnt/t/run-mut-ns.sh $SCR/vt/plan2.json $SCR/vt/res2.jsonl 100`
5. `node $SCR/tools/newsurv.cjs` ➜ អ្នករស់ដែលមិនទាន់វិនិច្ឆ័យ · `node $SCR/tools/real.cjs t|c|k <តេស្ត> <id>` ➜ កែកូដពិតដើម្បីបញ្ជាក់។

## ផ្អាកនៅ 2026-12-23 03:52 UTC (10:52 កម្ពុជា) តាមសំណើអ្នកប្រើ · បន្ត 12:05 កម្ពុជា

1. ដំណាក់ ១ ៖ 1,993 / 6,362 · ដំណាក់ ២ ៖ 1,020 / 1,218 (ពាក្យបញ្ជាខាងលើ · ជួរដែលរួចត្រូវរំលង)។
2. ជុំតាម checker ៖ `LANES=1 K=10 MIN=45 node $SCR/tools/ckmut.cjs` (112 រួច · រំលងស្វ័យប្រវត្តិ)។
3. ជួរកែកូដពិត ៖ `bash $SCR/q/run.sh` បន្តពីការងារទី 8 / 18 (`q/done.txt`)។
4. អ្នករស់ + checker ៖ `LANES=1 node $SCR/tools/surv.cjs 2422,2652,7171,7093,7004,8409,8241,8413,8022,8674,8679,7059,8414,8179,8822,1461` (រំលង id ដែលរួច)។
5. នៅត្រូវវិនិច្ឆ័យ ឬសរសេរតេស្ត ៖ KeyGen 8595/8596 (`khmerMinutes`) · 8116 · 8243 (`seatLimitOf`) · 8303 · 8409/8413/8414 (បន្ថែមសុពលភាព) · 8478 · 9017 (sw.js timeout) · 8024 · 7945 · 8425 · 8687 · 1461 (លំដាប់ barcode ក្នុង `cleanupTrashLifecycleMatches`) · checker ៣ ដែលក្រហមដោយគាំង (`license-time-json-test` · `layout-thrash` · `sw-revalidate-pressure-test`)។
6. មិនទាន់បញ្ជាក់ដោយកែកូដពិត ៖ 6991/6992 (`zto-proxy-test`) · `forceSheetTextCells` (`export-cells-test` · `monthly-report-test`) · `db-stall-guard-test` តាម `owner.sdk` · 2510។
7. ចុងក្រោយ ៖ HISTORY A803/A804 តួលេខចុងក្រោយ · typecheck · lint · strip-comments --check · vitest ឯកសារដែលកែ · push · CI workflow_dispatch លើ branch ➜ គ្រប់ shard បៃតង · របាយការណ៍ខ្មែរ។ គ្មាន PR · គ្មាន merge ដោយគ្មានសំណើ។
