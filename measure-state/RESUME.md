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
