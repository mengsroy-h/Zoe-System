# បន្តការវាស់ checker (ឯកសារនេះនៅក្នុងប្រវត្តិ commit ប៉ុណ្ណោះ)

1. `. $SCR/env.sh` · ស្រាយ `state.tar.xz` ចូល `$SCR` បើ container ថ្មី · `tools/pending.patch` = ការកែដែលមិនទាន់ commit (`restore-cycle-money.test.ts` ៖ តេស្តឧបករណ៍ ២ ចំនួន ៩ · ត្រូវបញ្ជាក់ថាក្រហមដោយ `tools/h6.cjs` ➜ លទ្ធផល `vt/h6.log`)។
2. វាស់បន្តពេលផ្អាក ៖ `setsid nohup bash $SCR/tools/pause-run.sh 115` (multi3 ➜ plan1 · លក្ខខណ្ឌស្កេន · nt4 · ck3 ៖ គ្រប់ខ្សែបន្តពីកំណត់ត្រា)។ លទ្ធផល ៖ `vt/res3.jsonl` · `res1.jsonl` · `res-scan.jsonl` · `nt4.jsonl` · `ck3.jsonl`។
3. សរុប ៖ `node tools/tally.cjs` · នៅសល់ ៖ `node tools/open.cjs '<regex>' 250`។
4. បន្ទាប់ ៖ អានអ្នករស់ក្នុង nt4/ck3/scan ➜ សរសេរតេស្ត (លុយ · ធុងសំរាម · ស្កេន · Supabase · ការតភ្ជាប់មុន) ឬកត់ `vt/judged.txt`។
5. checker ដែលគ្មានភស្តុតាងក្រហម ៖ money-guardian · checker-coverage · exit-code-integrity · hang-guard · runall-runner · zto-ci-evidence · modal-keyboard(-device) · layout-check · supabase-money-multishop · supabase-rls · supabase-datastore · supabase-data-tools · supabase-audit-archive · supabase-app-network-e2e · emu/supabase-rules-parity · emu/supabase-adapter-parity · emu/restore-deadlock · emu/restore-mutation។
6. ចុងក្រោយ ៖ HISTORY A824/A825 តួលេខចុងក្រោយ · ពិនិត្យ `main` · Runbook ជំហាន ៣ លើ measure tree ថ្មី · push · CI workflow_dispatch លើ branch ➜ ៥ shard បៃតង · របាយការណ៍ខ្មែរ។ គ្មាន PR · គ្មាន merge ដោយគ្មានសំណើ។
