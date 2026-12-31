# Supabase — Project តែមួយសម្រាប់ហាងទាំងអស់

**Supabase Project តែមួយ** ជាជម្រើស backend មួយទៀត រួមជាមួយ Firebase ដែលនៅគាំទ្រដដែល។ ហាងនីមួយៗក្នុង Supabase ជា **tenant** មួយ ដែលបែងចែក
ដោយ `tenant_id` + Row Level Security (RLS) ➜ ហាងមិនឃើញទិន្នន័យគ្នា។ អតិថិជន **ចុះឈ្មោះដោយខ្លួនឯង** ក្នុង ZoeW ដោយ **កូដអញ្ជើញ** ដែលអ្នកលក់ចេញពី
ZoeKeyGen (គ្មាន SMS · គ្មានការបង់ប្រាក់សម្រាប់ OTP) ហើយកូដនោះ **ចងលេខសាខា ZTO** របស់ហាងទៅនឹងគណនី។ Login ប្រចាំថ្ងៃប្រើ **ឈ្មោះគណនី + ពាក្យសម្ងាត់**។

> 📖 ឯកសារនេះសរសេរតែ **កំណែ · មុខងារ · របៀបប្រើប្រាស់ · ប្រព័ន្ធសុវត្ថិភាព · អាជ្ញាប័ណ្ណ**។ ប្រវត្តិ និងលេខដែលវាស់បាន ស្ថិតក្នុង
> **[docs/HISTORY.md](../docs/HISTORY.md)**។

## កំណែ

- ⛔ ថតនេះ **មិន deploy តាម Netlify** ៖ migration និង Edge Function deploy ទៅ Supabase ពេល merge ចូល `main` **បើ GitHub integration បានភ្ជាប់ និងកំណត់ production branch ត្រឹមត្រូវ** (ជំហានទី ២) ឬដោយ CLI/SQL Editor តាមផ្លូវដោយដៃ។ ការកែតែក្នុងថតនេះ **មិនប៉ះ
  `APP_VERSION`/`CACHE_VERSION`** របស់ ZoeW/ZoeKeyGen ទេ។
- កំណែ dependency **pin ក្នុង [`package.json`](package.json)** (`@supabase/supabase-js` ដដែលនឹង specifier `npm:` ក្នុង Edge Function) · Postgres major
  ក្នុង [`config.toml`](config.toml) (`[db] major_version`) — អ្នកយាមធ្លាក់បើវាឃ្លាតគ្នា។
- ZoeW ជ្រើស backend **តាម Config នៃឧបករណ៍នីមួយៗ** ៖ Config មាន `supabaseUrl` ➜ Supabase · Config Firebase (`databaseURL`) ➜ Firebase ដដែល
  ➜ អតិថិជនចាស់លើ Firebase **មិនប្រែអ្វីសោះ**។

## មុខងារ

### តារាង (schema `public`)

| តារាង | ខ្លឹមសារ | អ្នកអានបាន |
|---|---|---|
| `tenants` | ហាង ៖ ឈ្មោះ · `branch_code` (លេខសាខា ZTO · មិនស្ទួន) · `expires_at` · `revoked` | សមាជិកនៃហាងនោះ · admin |
| `tenant_members` | គណនី ➜ ហាង ៖ `username` · `role` (`owner`/`member`) | ម្ចាស់គណនីខ្លួនឯង · admin |
| `tenant_invites` | កូដអញ្ជើញ (**hash តែប៉ុណ្ណោះ**) · ចំនួនប្រើ · ថ្ងៃផុត | admin |
| `member_reset_codes` | កូដប្តូរពាក្យសម្ងាត់ (**hash តែប៉ុណ្ណោះ**) · ប្រើ ១ ដង · ថ្ងៃផុត | admin |
| `platform_admins` | អ្នកលក់ (ZoeKeyGen) | ម្នាក់ៗឃើញតែខ្លួនឯង |
| `member_devices` | ទូរស័ព្ទដែលចូលហាង ៖ `serial` · `model` · `platform` · គណនីចុងក្រោយ · `last_seen` (ZoeW សរសេរតាម `note_my_device` ពេលចូលហាង និងរៀងរាល់ ៥ នាទីពេល App នៅលើអេក្រង់ · ព័ត៌មានដដែលក្នុង ៤ នាទី ➜ មិនសរសេរ · ≤ ៣០ ក្នុងមួយហាង · សម្រាប់មើលក្នុង ZoeKeyGen រួមចំណុច 🟢 កំពុងប្រើ) · `label` ឈ្មោះទូរស័ព្ទ (≤ ៤០ តួ · សរសេរតាម `set_my_shop_device_label` តែប៉ុណ្ណោះ · បង្ហាញក្នុង «💵 ចំណូលប្រចាំថ្ងៃ» ជំនួសម៉ូដែល) | admin |
| `zoe_docs` · `zoe_tenant_state` | ទិន្នន័យកញ្ចប់របស់ហាង តាមរូបរាង RTDB (`root`/`key` ➜ JSON) · លេខលំដាប់ `seq` សម្រាប់ទាញតែអ្វីដែលប្រែ · ទំហំហាង `bytes` និងពិដាន `quota_bytes` · កែ ឬលុបជួរក្នុង Table Editor/SQL Editor ➜ trigger ផ្តល់ `seq` ថ្មី (លុប ➜ tombstone) ➜ ឧបករណ៍ទាញឃើញដោយមិនចាកចេញ · ⛔ កុំប្តូរ `root`/`key` (បដិសេធ) | សមាជិកនៃហាងនោះ |

⛔ Client roles `anon` និង `authenticated` មិនសរសេរតារាងដោយផ្ទាល់ទេ ៖ ការសរសេររបស់ App ឆ្លងកាត់ RPC ខាងក្រោម។ RPC ដែល authenticated ហៅ (`my_account` · `zoe_write` · `note_my_device` · `admin_*`) ក្នុង
`public` ជា `security invoker` ដែលហៅ function `security definer` ដែលមានឈ្មោះ · argument · លទ្ធផលដូចគ្នា ក្នុង schema `private` (API មិនបើក)។

### RPC

| RPC | អ្នកហៅ | ធ្វើអ្វី |
|---|---|---|
| `my_account()` | authenticated | គណនីខ្លួនឯង ៖ username · role · ហាង · `branch_code` · `status` (`active`/`expired`/`revoked`) |
| `zoe_write_v2(expected_tenant, op_id, ops)` | authenticated (សមាជិកហាងសកម្ម) | set · update · increment · transaction (CAS) ផ្ញើហាងពី original topic និង lock/ផ្ទៀង membership ក្នុង transaction ជាមួយ effects។ Server dedup ប្រើ `(tenant_id, op_id)` និង receipt retention ដើម; unknown រក្សា journal។ Wire ID ដូចគ្នាក្នុង tenant ផ្សេងមិនមែន global identity ដូចគ្នាទេ។ |
| `zoe_restore_context_v1(source_id, token, target_id, expected_generation)` · `zoe_restore_attest_v1(envelope, signature)` | trusted Function តាម session របស់សមាជិក | Context របស់ប្រតិបត្តិការខ្លួនឯង និង signed server authority សម្រាប់ ZTO Restore; DB ផ្ទៀង HMAC, source/claim/session/revision និងម៉ោងនៅពេលសរសេរ។ ការហៅដោយ client គ្មាន signature ត្រឹមត្រូវមិនផ្ដល់សិទ្ធិ។ |
| `zoe_write(op_id, ops)` | authenticated (client ចាស់) | Contract ចាស់ដែលមិនមាន expected tenant; មិនការពារការផ្ទេរ UID ចាស់ទៅហាងថ្មី។ កុំផ្ទេរ membership ខណៈនៅមាន client ចាស់។ |
| `zoe_read(root, key?)` · `zoe_pull(since, limit, full_head?)` · `zoe_now()` | authenticated (សមាជិកហាងសកម្ម) | អានទិន្នន័យហាង និងម៉ោង server; មិនប្ដូរ tenant របស់ operation ក្នុង journal។ |
| `zoe_evidence_candidates_page(root, before, limit, after)` | authenticated (សមាជិកហាងសកម្ម) | អានភស្តុតាងចាស់របស់ហាងខ្លួនឯង ≤ ២០០ ក្នុងមួយទំព័រ តាម key (`COLLATE "C"`)។ ទំព័រដំបូង `after = null`; ទំព័របន្ទាប់ផ្ញើ key ចុងក្រោយ ដើម្បីអាន key ធំជាង ទោះ key នោះត្រូវលុបហើយ។ ត្រូវមាន RPC នេះមុនប្រើ cleanup client ថ្មី; RPC ចាស់នៅតាមអាយុដដែល។ |
| `note_my_device(serial, model?, platform?)` | authenticated (សមាជិកហាងសកម្ម) | កត់ឧបករណ៍បច្ចុប្បន្នក្នុងហាងខ្លួនឯង |
| `list_my_shop_devices()` · `set_my_shop_device_label(closer, label?)` | authenticated (សមាជិកហាងសកម្ម) | បញ្ជីទូរស័ព្ទហាងខ្លួនឯង (លេខកូដ ៨ hex · ម៉ូដែល · ប្រព័ន្ធ · ឈ្មោះ · គ្មាន serial ពេញ) · ដាក់ឈ្មោះទូរស័ព្ទតាមលេខកូដ (ទទេ ➜ លុបឈ្មោះ · លេខកូដមិនមានក្នុងហាង ➜ `false`) |
| `admin_extend_tenant(tenant_id, days, expected_expires_at)` | admin | ពន្យារសុពលភាពដោយផ្ទៀងតម្លៃមុន ដើម្បីទប់ការពន្យារស្ទួនពេលសំណើជាន់គ្នា |
| `admin_create_tenant(name, branch_code, expires_at)` | admin | បង្កើតហាង (គ្មានការកំណត់ស្តារ ➜ 🔄 ស្តារ ត្រូវទប់រហូតកំណត់) |
| `admin_create_tenant_v2(name, branch_code, expires_at, restore_mode, restore_scope)` | admin | បង្កើតហាង និងការកំណត់ស្តារ `zoew_restore_policy/shop` (`palm` · `cookie` · `local` · epoch ១) ក្នុង transaction តែមួយ ៖ branch = លេខសាខាហាង (`local` ➜ ទទេ) · scope = `restore_scope` (origin `https://…` គ្មាន `/` ចុង) + `#` + tenant id |
| `admin_set_restore_policy(tenant_id, restore_mode, restore_scope, expected_epoch)` | admin | ប្ដូរការកំណត់ស្តារ ៖ `expected_epoch` = epoch ដែលបានឃើញ (គ្មាន ឬខូច ➜ `0`) ➜ epoch + ១; ខុស ➜ `policy-changed` មិនសរសេរ |
| `admin_restore_policies()` | admin | ការកំណត់ស្តាររបស់គ្រប់ហាង (JSON តាម tenant id ៖ mode · scope · branch · epoch · `valid` · ការកែចុងក្រោយ `changedAt` · `changedBy`) · រាល់ការប្តូរ (ZoeKeyGen · SQL Editor · service_role) កត់ក្នុង `private.zoe_restore_policy_events` (អានតាម SQL Editor) |
| `admin_update_tenant(id, name?, branch_code?, expires_at?, revoked?)` | admin | ប្តូរឈ្មោះ · សាខា · ពន្យារ · បិទ/បើកវិញ (មានប្រសិទ្ធភាពភ្លាម) |
| `admin_issue_invite(tenant_id, role, max_uses, valid_hours)` | admin | ចេញកូដអញ្ជើញ `XXXX-XXXX-XXXX-XXXX-XXXX` (**បង្ហាញតែម្តង**) |
| `admin_revoke_invite(code_hash)` | admin | បិទកូដអញ្ជើញ |
| `admin_issue_reset_code(username, valid_hours)` | admin | ចេញកូដប្តូរពាក្យសម្ងាត់ (កូដចាស់របស់គណនីនោះលែងប្រើបាន) |
| `invite_is_usable` · `spent_invite_member` · `finish_registration` · `claim_reset_code` · `settle_reset_code` · `revoke_user_sessions` · `zoe_admin_write` | service_role (Edge Function · ការផ្ទេរទិន្នន័យ) | ចុះឈ្មោះ · ប្តូរពាក្យសម្ងាត់ · សរសេរទិន្នន័យជំនួសហាង |
| `zoe_admin_tenants(after?, limit)` · `zoe_admin_export(tenant, after_seq, after_root, after_key, tombstones_after?, limit, max_bytes)` | service_role (backup · ការផ្ទេរទិន្នន័យ) | បញ្ជីហាង (id · ឈ្មោះ · សាខា · `seq` · ចំនួន record — គ្មានគណនី/hash) · ទាញ record របស់ហាងមួយតាមទំព័រ keyset `(seq, root, key)` ដែលមានព្រំដែន (≤ ២០០០ ជួរ · ≤ 4 MiB) ត្រឹមត្រូវទោះហាងកំពុងសរសេរ |

### Edge Function

| Function | Body (JSON) | លទ្ធផលជោគជ័យ |
|---|---|---|
| `register` | `invite` · `username` · `password` | `200 {ok:true, code:"registered", tenantId, role}` |
| `register` (ពិនិត្យកូដ) | `invite` · `check: true` | `200 {ok:true, code:"invite-usable"}` · `403 invite-invalid` (ប្រើរួច/ផុត) — ⛔ មិនបង្កើតគណនី មិនស៊ីកូដ ៖ ZoeW ប្រើវាសម្រេចថាត្រូវបើកប្រអប់ចុះឈ្មោះ ឬចូលប្រព័ន្ធ |
| `reset-password` | `username` · `resetCode` · `password` | `200 {ok:true, code:"password-reset"}` |
| `zto-order-detail` | ដូច `/.netlify/functions/zto-order-detail` (`palm=1` · `status` · `login` · `refresh` · `sign`) | ZTO Palm តាម Singapore ៖ App ហៅវាតែពេល ZoeKeyGen ប្តូរផ្លូវទៅ Singapore · ច្បាប់ · secret និងជំហានដាក់ឲ្យដំណើរការ មើល [ZTO-PALM.md](../docs/zoew/ZTO-PALM.md) |
| `zto-order-detail` (`GET ?zoe-route=1` · `?zoe-probe=1`) | — | `200 {v:1, route, reason}` ផ្លូវ Palm សម្រាប់ App · `{v:1, side, probed, copied, reason}` សម្រាប់ ZoeKeyGen (Netlify ៖ `copied` = ចម្លង Login ពី Netlify Blobs រួចទាំងអស់ · Singapore ៖ `true` ជានិច្ច · CORS `*` · គ្មាន key) · query ជាន់គ្នា ➜ 404 |
| `zto-palm-store` | `{rpc, args}` តែ RPC ឃ្លាំង Palm ៥ (`zto_palm_blob_get_v1` · `zto_palm_blob_keys_v1` · `zto_palm_blob_set_v1` · `zto_palm_probe_v1` · `zto_palm_route_v1`) | ឆ្លើយលទ្ធផល RPC ដដែល ៖ Netlify ប្រើវាជំនួស key Supabase · សិទ្ធិពិតគឺ secret ឃ្លាំងដែល SQL ពិនិត្យ · ត្រូវការ `ZOE_SECRET_KEY` (⛔ គ្មាន service-role ជំនួស) |

`code` ពេលបរាជ័យ (ZoeW បកប្រែជាអក្សរខ្មែរ) ៖ `bad-request` · `invite-invalid` · `username-invalid` · `password-short` · `password-long` (លើស ៧២ byte) ·
`password-weak` · `username-taken` · `reset-code-invalid` · `account-invalid` · `origin-denied` · `body-too-large` · `server-unconfigured` · `db-unavailable` ·
`auth-unavailable` · `password-reset-unknown` (សាកចូលដោយពាក្យសម្ងាត់ថ្មីជាមុន; បើចូលមិនបាន សុំកូដថ្មីពីអ្នកលក់) · `registration-unknown` (សូមសាក Login មុនចុះឈ្មោះម្តងទៀត) · `registration-incomplete` · `password-reset-incomplete` (ពាក្យសម្ងាត់ប្តូររួច
តែឧបករណ៍ចាស់ខ្លះនៅចូលបានរហូតដល់វាចាកចេញ) · `internal`។

### លំហូរ

1. **អ្នកលក់** (ZoeKeyGen ➜ កាត «🏪 ហាង Supabase») ៖ ចូលជា Admin ➜ បង្កើតហាង (ឈ្មោះ · លេខសាខា · សុពលភាព) ➜ ZoeKeyGen ចេញ **កូដអញ្ជើញម្ចាស់ហាង**
   + **Setup Link/QR** (`{supabaseUrl, supabaseKey, invite}`) ➜ ផ្ញើឲ្យម្ចាស់ហាង។
2. **ម្ចាស់ហាងចុះឈ្មោះ** ៖ បើក Setup Link ➜ វាយ PIN ➜ ចុច «✅ ភ្ជាប់» ➜ ប្រអប់ចូល ➜ **📝 ចុះឈ្មោះដោយកូដអញ្ជើញ** (កូដបំពេញរួច) ➜ ជ្រើសឈ្មោះគណនី
   + ពាក្យសម្ងាត់ ➜ គណនីចងនឹងហាង និងសាខាដោយ server។ បណ្តាញដាច់ ឬ Server ឆ្លើយ «រវល់» ពាក់កណ្តាលការចុះឈ្មោះ ➜ ចុះឈ្មោះម្តងទៀតដោយ
   **កូដ · ឈ្មោះ · ពាក្យសម្ងាត់ដដែល** ➜ Server បញ្ជាក់ពាក្យសម្ងាត់ ហើយបន្តគណនីដដែល (មិនបង្កើតគណនីទី ២ · មិនស៊ីកូដ ២ ដង)។ កូដប្រើបានតែម្តងដែលការចុះឈ្មោះមុនបានស៊ីរួច
   (App អស់ពេលរង់ចាំ ខណៈ Server ចុះឈ្មោះរួច) ➜ `200 registered` ហាង/role ដដែល ពេលពាក្យសម្ងាត់ជារបស់គណនីដែលកូដនោះបានចុះឈ្មោះ;
   ពាក្យសម្ងាត់ខុស ឬគណនីផ្សេង ➜ `invite-invalid`។
3. **បុគ្គលិក** ៖ អ្នកលក់ចុច «🎟️ កូដអញ្ជើញ» លើហាងដែលមានម្ចាស់រួច ➜ កូដ «បុគ្គលិក» (role `member`)។
4. **Login ប្រចាំថ្ងៃ** ៖ ឈ្មោះគណនី + ពាក្យសម្ងាត់ (ZoeW បម្លែងជា `username@<loginDomain>` ខាងក្នុង)។
5. **ភ្លេចពាក្យសម្ងាត់** ៖ អ្នកលក់ចេញ **កូដប្តូរពាក្យសម្ងាត់** (ZoeKeyGen) ➜ អតិថិជនចុច **🔑 ភ្លេចពាក្យសម្ងាត់?** ក្នុងប្រអប់ចូលរបស់ ZoeW ➜ វាយកូដ + ពាក្យសម្ងាត់ថ្មី ➜
   session ចាស់ទាំងអស់ត្រូវដកពេលសង្គ្រោះជោគជ័យ ➜ ឧបករណ៍ដែលនៅចូលដោយពាក្យសម្ងាត់ចាស់ចាកចេញក្នុងប៉ុន្មានវិនាទី (សារ «សម័យចូលប្រព័ន្ធ…បានបញ្ចប់») ដោយមិនរង់ចាំ token ផុតកំណត់។ កូដត្រូវកក់សម្រាប់សំណើតែមួយ; ពាក្យសម្ងាត់ខ្សោយដែល Server បដិសេធច្បាស់ ➜ កូដអាចប្រើវិញ។
   លទ្ធផល Auth មិនដឹង ➜ កូដនៅជាប់ការកក់ (គ្មានការដោះតាមពេលវេលា) ដើម្បីរាំងសំណើដដែលសរសេរជាន់ពាក្យសម្ងាត់។
6. **ផុតកំណត់ / បិទហាង** ៖ គណនីទាំងអស់របស់ហាងនោះចាកចេញ ហើយចូលមិនបាន រហូតដល់អ្នកលក់ពន្យារ ឬបើកវិញ។

## របៀបប្រើប្រាស់

### ជំហានទី ១ — Supabase Project

1. បង្កើត Project (តំបន់ **Singapore** ជិតកម្ពុជា)។ ⚠️ គម្រោង **Free** ៖ 500 MB · 5 GB egress/ខែ · **ផ្អាក Project ក្រោយគ្មានសកម្មភាព ១ សប្តាហ៍** ·
   **គ្មាន backup ស្វ័យប្រវត្តិរបស់ Supabase** ➜ backup ហាងនីមួយៗតាម [`tools/firebase-backup/`](../tools/firebase-backup/README.md) (target `"type": "supabase"` ·
   GitHub Actions អ៊ិនគ្រីប) · ស្តារ/ផ្ទេរតាម [`tools/supabase-migrate/`](../tools/supabase-migrate/README.md) · ពេលអតិថិជនច្រើន Upgrade ទៅ **Pro លើ Project ដដែល**
   (គ្មាន migration)។
2. **Authentication ➜ Sign In / Providers** ៖ Email = បើក · **Allow new users to sign up = បិទ** · **Confirm email = បើក** · Anonymous sign-ins = បិទ ·
   Phone = បិទ។
3. **Authentication ➜ Email** ៖ **Secure email change = បើក** · **Secure password change = បើក** ⛔ កុំកំណត់ SMTP ផ្ទាល់ខ្លួន (គណនីប្រើ domain `.invalid`)។
4. **Project Settings ➜ API Keys** ៖ App ប្រើតែ **publishable key** (`sb_publishable_…`) ⛔ **secret key** (`sb_secret_…`) ដាក់តែក្នុង secret របស់ Edge Function។

### ជំហានទី ២ — Database

**Deploy ពី GitHub (ណែនាំ · ដើរលើគ្រប់គម្រោង រួម Free)** ៖ Project Settings ➜ Integrations ➜ **GitHub** ៖ Repository `mengsroy-h/Zoe-System` ·
**Working directory = `.`** (ថតដែល *ផ្ទុក* `supabase/` មិនមែន `supabase/` ខ្លួនឯង) · **Deploy to production = បើក** · Production branch name = **`main`**។
រាល់ merge ចូល `main` ៖ migration **ថ្មី** (version ដែលមិនទាន់មានក្នុង `supabase_migrations.schema_migrations`) ត្រូវអនុវត្តតាមលំដាប់ឈ្មោះ ម្តងមួយឯកសារក្នុង
transaction និង Edge Function ដែលប្រកាសក្នុង [`config.toml`](config.toml) ត្រូវ deploy ⛔ ការកំណត់ Auth/API ក្នុង `config.toml` **មិន** ត្រូវអនុវត្តលើ Project
ផលិតកម្មទេ (កំណត់ក្នុង Dashboard ៖ ជំហានទី ១)។ លទ្ធផល ៖ សញ្ញា ✓/✗ លើ commit ក្នុង GitHub។

⛔ **ការភ្ជាប់ integration មិន deploy ភ្លាមទេ** ៖ deploy រត់តែពេលមាន push/merge ចូល `main` **ក្រោយ** ការភ្ជាប់ ➜ Project ថ្មីនៅទទេរហូតដល់ merge
បន្ទាប់។ ចង់បាន Database ភ្លាម ➜ `db push` (ផ្លូវដោយដៃខាងក្រោម) ម្តង ៖ វាកត់ version គ្រប់ ➜ merge បន្ទាប់អនុវត្តតែ migration ថ្មី។ ប្តូរ ឬលុប Project ➜
ភ្ជាប់ integration លើ Project ថ្មីម្តងទៀត ៖ តំណ Details នៃសញ្ញា «Supabase Preview» លើ PR មាន `<project-ref>` របស់ Project ដែល repo កំពុងភ្ជាប់។

⛔ **មុនការ deploy លើកដំបូង** ៖ migration ដែលធ្លាប់ paste ក្នុង SQL Editor **មិនត្រូវកត់** ក្នុង `schema_migrations` ➜ ការ deploy រត់វាម្តងទៀត ➜ ធ្លាក់
(`already exists`) ➜ migration ថ្មីមិនត្រូវអនុវត្ត។ ពិនិត្យក្នុង SQL Editor ៖

```sql
select version, name from supabase_migrations.schema_migrations order by version;
```

version ដែលអនុវត្តរួច តែមិនលេច (ឬ `relation … does not exist`) ➜ កត់វាថាអនុវត្តរួច (**មិនរត់ SQL ម្តងទៀត**) ៖

```bash
npx supabase@3.0.0 login
npx supabase@3.0.0 link --project-ref <project-ref>
npx supabase@3.0.0 migration repair --status applied <version> <version> … --remote=<project-ref>
```

⛔ **migration ដែលមានក្នុង `main` រួច កុំកែ កុំលុប កុំប្តូរឈ្មោះ** ៖ ការ deploy អនុវត្តតែ version ថ្មី ➜ ការកែឯកសារចាស់ **មិនទៅដល់ Database ទេ (ស្ងាត់)**។
ការប្តូរ schema = ឯកសារ `YYYYMMDDHHMMSS_<ឈ្មោះ>.sql` **ថ្មី** ដែល version ក្រោយគេ (`supabase-datastore-test` ធ្លាក់ពេលឯកសារក្នុង `origin/main` ប្រែ ឬ version ថ្មីនៅមុន)។

### SQL រង់ចាំអនុវត្តនៅ production

[`pending-production-sql/`](pending-production-sql) រក្សា SQL សម្រាប់ការពិនិត្យមុនអនុវត្តនៅ production។ ថតនេះនៅក្រៅ `migrations/` ដូច្នេះ GitHub integration និង `db push` មិនយក SQL ក្នុងថតនេះទៅអនុវត្ត។ ការបញ្ចូល client ដែលប្រើ schema បច្ចុប្បន្នអាចទុក SQL ទាំងនេះឱ្យរង់ចាំបាន។

តេស្ត `pickup-reset-retention.pg.test.ts` អនុវត្ត migration សកម្មជាមុន រួចអនុវត្ត SQL retention ពីថតនេះដោយបញ្ជាក់ផ្លូវច្បាស់លាស់ ក្នុង PostgreSQL សាកល្បងដែលតេស្តបង្កើតនិងគ្រប់គ្រងផ្ទាល់។ តេស្តធម្មតានិង driver Reset អនុវត្តតែ `migrations/` ដើម្បីផ្ទៀង schema បច្ចុប្បន្ន។

មុនដាក់ SQL រង់ចាំចូល `migrations/` ត្រូវបើក PR Database ដាច់ដោយឡែក ក្រោយម្ចាស់បានរៀបចំ backup និងផ្អាក writer ដែលពាក់ព័ន្ធរួច ហើយបានអនុម័ត target និងការអនុវត្ត។ ពិនិត្យ migration ចុងក្រោយម្ដងទៀត; បើត្រូវការលេខ version ថ្មី ប្រើ `supabase migration new` ហើយផ្ទេរ SQL ដែលបានពិនិត្យទៅឯកសារថ្មី មុនរត់តេស្តឡើងវិញ។ កុំអនុវត្តថតរង់ចាំនេះទាំងមូលទៅ hosted target។

### អនុវត្ត migration សកម្មដោយដៃ

ពាក្យបញ្ជាខាងក្រោម pin CLI `3.0.0`។ មុនប្រើ ពិនិត្យ `npx supabase@3.0.0 --version` និង `--help` របស់ command នោះ។
Hosted target ត្រូវច្បាស់ជា `--remote=<project-ref>`; កុំយកជោគជ័យរបស់ local stack ជា deployment។ CLI សួរបញ្ជាក់មុន hosted change;
automation ប្រើ `--yes` តែក្រោយអនុម័ត project និងសកម្មភាពនោះ។ មិនត្រូវ upgrade/install ឧបករណ៍ដោយស្ងាត់ទេ។
ឯកសារផ្លូវការ៖ [CLI v3 និងការជ្រើស target](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3)។


```bash
npx supabase@3.0.0 login
npx supabase@3.0.0 link --project-ref <project-ref>
npx supabase@3.0.0 db push --remote=<project-ref>
```

ឬ SQL Editor ➜ paste [`migrations/`](migrations) **តាមលំដាប់ឈ្មោះ** ➜ Run ម្តងមួយឯកសារ (ផ្លូវនេះមិនកត់ `schema_migrations` ➜ `migration repair` មុនប្រើ Deploy ពី GitHub)។

**rules** ៖ `migrations/*_zoe_rules.sql` **ដេរីវេពី `firebase-database.rules.json`** ៖ កែ rules ➜ `node supabase/scripts/generate-rules-sql.mjs` ➜ វាបង្កើត
`<ម៉ោង UTC>_zoe_rules.sql` **ថ្មី** (rules មិនប្រែ ➜ «unchanged» គ្មានឯកសារថ្មី) និង `firebase-database.rules.min.json` (ឯកសារ Publish របស់ Firebase) ➜ commit ➜ merge ➜ deploy ស្វ័យប្រវត្តិ (ឬ paste ឯកសារថ្មីនោះក្នុង SQL Editor) ហើយ
Publish `firebase-database.rules.min.json` លើ Firebase។ migration ដែលមិនមែន rules ត្រូវអនុវត្តមុន migration rules ដែលក្រោយវា (លំដាប់ឈ្មោះ)។ ឯកសារ rules **ចុងក្រោយ** ជាអ្វីដែលមានប្រសិទ្ធភាព (`create or replace`) · អ្នកយាមធ្លាក់បើវាចាស់។

**admin ដំបូង** ៖ Authentication ➜ Users ➜ **Add user** (អ៊ីមែលដូច `boss@admin.zoew.invalid` · ពាក្យសម្ងាត់ខ្លាំង · Auto Confirm) រួច SQL Editor ៖

```sql
insert into public.platform_admins (user_id)
select id from auth.users where email = 'boss@admin.zoew.invalid';
```

### ការដាក់ប្រើ write contract និងវគ្គ Admin

ត្រូវអនុញ្ញាត deployment ដោយឡែក មុនអនុវត្តជំហានខាងក្រោមលើគម្រោងពិត៖

1. រក្សាបញ្ជី tab/device និង journal ដើម។ ផ្អាកការផ្ទេរ UID រវាងហាង; បញ្ចប់តែ pending work ដែលអាចផ្ទៀងបាន ពេល membership នៅដដែល។ កុំលុប evidence, បង្ខំ reload ឬប្រើការបិទហាងជាវិធី rollout។
2. ដាក់ migrations ថ្មីតាមលំដាប់ រួម [`zoe_platform_admin_active_session`](migrations/20261101071206_zoe_platform_admin_active_session.sql) និង [`zoe_write_original_tenant`](migrations/20261101071233_zoe_write_original_tenant.sql) មុន app ដែលត្រូវការ v2។ ផ្ទៀង schema/ACL ជាមួយគណនីសិប្បនិម្មិតក្នុង staging ដែលបានអនុញ្ញាត។ Client មិន fallback ទៅ RPC ចាស់ បើ v2 ខ្វះ។
3. ឱ្យ Platform Admin ចូល Supabase ម្តងទៀត បើ session ចាស់គ្មាន `session_id` ត្រឹមត្រូវ។ ក្រោយ revocation commit ការអនុញ្ញាត Admin បន្ទាប់ដែលប្រើ fresh statement snapshot ត្រូវបដិសេធ។ Operation ដែលបានទទួលសិទ្ធិរួច ឬ transaction snapshot ចាស់មិនត្រូវបាន cancel ដោយ helper នេះទេ។
4. ផ្ទៀង client នីមួយៗប្រើ v2 និងរក្សា `writeProtocol: 2` ជាមួយ original topic/ID។ Legacy queued ដែលមិនទាន់ផ្ញើ (`sentAfter: 0`, គ្មាន uncertainty) អាច upgrade; legacy sent/uncertain នៅ HOLD។ កុំផ្ទេរ membership រហូតអស់ client ចាស់ និងដោះស្រាយ unknowns តាម authoritative evidence។
5. គោរព receipt retention និង replay window ដើម។ Journal ចង project/UID/topic/opId ខណៈ server receipt ចង tenant/opId; កុំប្ដូរ topic របស់ intent ចាស់ ឬយក ID ថ្មីដើម្បីឱ្យ unknown អាចបន្ត។ V2 មិនបន្ថែមតារាង binding អចិន្ត្រៃយ៍ ឬកែ quota/backup contract។ Trusted backend maintenance និង bootstrap នៅប្រើ service/database contract ដើម; មិនប្រើ human-admin session bypass។
6. បើ rollback ត្រូវរក្សា receipts និង journals ហើយផ្អាក tenant reassignment។ Client v1 មិនរក្សាការធានា v2; helper Admin ចាស់អនុញ្ញាត revoked JWT រហូត expiry វិញ។ ត្រូវមានការអនុម័តច្បាស់ និង append-only forward repair/rollback plan មុនប្ដូរសិទ្ធិលើ server។

### Reset និងភស្តុតាងក្រោយបើក App វិញ

`zoe_pickup_reset_execute_v1(expected_tenant, attempt_id, context, cas_text)` និង
`zoe_pickup_reset_status_v1(expected_tenant, attempt_id, context, cas_text)` ប្រើសម្រាប់ signed-in member ក្នុងហាងដើមប៉ុណ្ណោះ។
Execute ចង original CAS/actor/day/hash ទៅ atomic operation receipt; status អានភស្តុតាង ដោយមិន Reset ឬផ្ញើ batch tail។
Private codec helpers មិនមាន direct API-role EXECUTE; anon និង service_role មិនប្រើ typed wrappers នេះ។ Trusted maintenance នៅប្រើ contract ដើម។

បើ original day មាន `pickupResetApplied` ពី import/restore រួច Execute ប្ដូរទៅ latest day field ថ្មីក្នុង transaction ដូចគ្នា។
ពាក្យ `native-day` ជាទីតាំង wire metadata មិនមែនសិទ្ធិ native provider លើ SQL។ Status SQL ពឹងតែ typed `zoe_ops` receipt;
embedded field តែមួយមិនបញ្ជាក់ APPLIED ក្រោយ operation receipt បាត់ទេ។ No-proof SQL day រក្សាទម្រង់ធម្មតា។

1. រក្សា original pending journals និង backup ដែលមាន generations/receipts ស្របគ្នា។ កុំសម្អាត evidence ដើម្បី upgrade/rollback។
2. ក្នុង deployment ដែលបានអនុញ្ញាត ដាក់ typed Reset migration និង compiled-rules migration ថ្មីតាមលំដាប់ឈ្មោះ មុន client ថ្មី។
   Firebase ជាជម្រើសដាច់ដោយឡែក ត្រូវ publish canonical rules ដែលត្រូវគ្នាមុន client ដូចគ្នា។ ផ្ទៀងដោយ synthetic staging records មុនប្រើពិត។
3. រៀបចំ tab/device inventory និង update PWA/APK។ Old writer ដែលលុប protected field ត្រូវបដិសេធ; old typed adapter ដែលមិនស្គាល់ conditional
   fresh document អាចរក្សា UNKNOWN ទោះ Server សម្រេចរួច។ គ្មាន fallback RPC ឬ automatic financial replay។
4. Quota និង operation housekeeping ដើមនៅដដែល។ Native day proof មានតែ latest; SQL operation receipt អាចត្រូវ housekeeping លុបក្រោយពីរថ្ងៃ។
   Missing/replaced/expired/legacy proof នៅ HOLD; កុំយក absence ជា NOT_APPLIED ឬ Reset ម្តងទៀតដើម្បីសាក។
5. Docs-only export/backup រក្សា embedded day field ប៉ុន្តែមិនរក្សា `zoe_ops`។ Restore archive មិនបង្កើត SQL operation proof;
   ត្រូវរក្សា unknown journals និងផ្ទៀង authoritative outcome ដាច់ដោយឡែក។ Partial archive មិនធានា coherent financial rollback ឬ lifetime ABA protection។

គ្មានកម្រិតចំនួនថ្ងៃ/ចំនួនដង Reset ឬ TTL ថ្មី។ Browser storage failure នៅ HOLD មិនប្ដូរទៅ memory-only success។

### ជំហានទី ៣ — Edge Function

⛔ វាយ secret ក្នុង terminal របស់អ្នកផ្ទាល់ — កុំ paste ក្នុង chat ឬ commit ចូល repo។

```bash
npx supabase@3.0.0 secrets set --remote=<project-ref> \
  ZOE_SECRET_KEY=<sb_secret_…> \
  ZOE_LOGIN_DOMAIN=users.zoew.invalid \
  ZOE_ALLOWED_ORIGINS=https://<site-zoew>.netlify.app,https://localhost
npx supabase@3.0.0 functions deploy register --no-verify-jwt --remote=<project-ref>
npx supabase@3.0.0 functions deploy reset-password --no-verify-jwt --remote=<project-ref>
```

| Secret | ចាំបាច់ | ច្បាប់ |
|---|---|---|
| `ZOE_SECRET_KEY` | ✅ (បើអត់ ប្រើ `SUPABASE_SERVICE_ROLE_KEY` ដែល Supabase ដាក់ស្រាប់) | ≥ ២០ តួ |
| `ZOE_LOGIN_DOMAIN` | ✅ | ⛔ **ត្រូវបញ្ចប់ដោយ `.invalid`** ហើយស្មើ `loginDomain` ក្នុង Config ZoeW (លំនាំដើម `users.zoew.invalid`) |
| `ZOE_ALLOWED_ORIGINS` | ✅ | origin ពេញ (`https://…` គ្មាន path) បំបែកដោយ `,` · `https://localhost` សម្រាប់ App Android |

Deploy ពី GitHub deploy `register` · `reset-password` · `zto-order-detail` · `zto-palm-store` (ប្រកាសក្នុង `config.toml` ជាមួយ `verify_jwt = false`) រាល់ merge ចូល `main` ➜ ពាក្យបញ្ជា
`functions deploy` ខាងលើចាំបាច់តែលើកដំបូង ឬពេលមិនប្រើ GitHub · secret នៅដដែលឆ្លង deploy ⛔ កុំដាក់ secret ក្នុង `config.toml`។

⛔ Secret របស់ Supabase ប្រើរួមគ្រប់ Function ក្នុង project ៖ `secrets set` ឈ្មោះដដែល សរសេរជាន់តម្លៃចាស់ ➜ secret របស់ `zto-order-detail` · `zto-palm-store` កំណត់តាម [ZTO-PALM.md](../docs/zoew/ZTO-PALM.md) ហើយកុំកំណត់ `ZOE_ALLOWED_ORIGINS` ឡើងវិញសម្រាប់វា។

Secret ខ្វះ/ខុស ➜ function ឆ្លើយ `503 server-unconfigured` (fail closed)។ `--no-verify-jwt` ចាំបាច់ ៖ key ប្រភេទថ្មី (`sb_publishable_…`) មិនមែន JWT ហើយ
អ្នកចុះឈ្មោះមិនទាន់មានគណនី ➜ function ផ្ទៀងកូដអញ្ជើញដោយខ្លួនឯង។

### ជំហានទី ៣ក — បើកការចុះឈ្មោះលើ Project ថ្មី

Migration រក្សា `private.registration_protocol.accepting = false` រហូតដល់ operator បើកដោយចេតនា។ Deploy ជោគជ័យមិនមានន័យថា
registration បើកទេ។ Merge បន្ទាប់មិនបិទឬបើក gate ឡើងវិញ ហើយកុំកែ migration ដែលអនុវត្តរួច។
ធ្វើជំហាននេះ **មុនបង្កើតហាង/កូដអញ្ជើញដំបូងក្នុង ZoeKeyGen**។ Admin ដំបូងដែលមានក្នុង `platform_admins` អាចមានរួច។

1. ផ្ទៀង migrations ទាំងអស់ និង `register` deployment លើ project-ref ដដែល។ រក្សា Auth settings នៅជំហានទី១។
   បញ្ជាក់ថាគ្មាន deployment ចាស់/legacy registration request នៅសល់; សម្រាប់ project ដែលធ្លាប់ប្រើរួច កុំប្រើផ្លូវ new-project នេះ។
   Probe ខាងក្រោមបញ្ជាក់តែ worker ដែលបានឆ្លើយ មិនបញ្ជាក់ថា worker ចាស់ទាំងអស់បានបញ្ចប់ទេ។ កុំផ្ញើ Setup Link មុនបញ្ចប់។
2. ប្រើ Node ដែលដំឡើងស្រាប់ (ត្រូវគាំទ្រ `fetch`) នៅ root repo។ កំណត់ environment variable `SUPABASE_PUBLISHABLE_KEY`
   ជា publishable key របស់ project នោះ។ ឧ. PowerShell៖ `$env:SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_…'` ឬ Bash៖
   `export SUPABASE_PUBLISHABLE_KEY='sb_publishable_…'`។ ឧបករណ៍បដិសេធ secret/service-role key; មិនត្រូវដាក់ key ក្នុង argument ឬ chat។
3. ពិនិត្យតែអាន៖

```bash
node supabase/scripts/registration-onboarding.mjs --project-ref <project-ref> --origin https://<site-zoew>.netlify.app
```

ឧបករណ៍អាន public Auth settings (`disable_signup=true`) និងហៅ POST `register` ជាមួយ `registrationProtocol` ប៉ុណ្ណោះ។
វាផ្ទៀង protocol, response shape និង CORS origin; មិនបង្កើតគណនី មិនស៊ីកូដ និងមិនសរសេរ Database។ `ready=false` មានន័យថា gate/schema
មិនទាន់បញ្ជាក់ថាអាចចុះឈ្មោះបាន; មិនមែន error របស់ពាក្យសម្ងាត់ទេ។ មិនអាចអាន ឬ response ចាស់/មិនស្គាល់ ➜ ឈប់។

4. ក្រោយម្ចាស់អនុម័តឱ្យបើក **project-ref នេះ** និងផ្ទៀង prerequisites រួច ត្រៀម SQL៖

```bash
node supabase/scripts/registration-onboarding.mjs --project-ref <project-ref> --origin https://<site-zoew>.netlify.app --prepare-sql --confirm-project <project-ref> --confirm-auth-settings --confirm-no-legacy-requests
```

Flags `--confirm-*` ជា **ការបញ្ជាក់របស់ operator** មិនមែនការផ្ទៀងដោយម៉ាស៊ីន។ Output ជា SQL ពី
[`activate-new-project-registration.sql`](scripts/activate-new-project-registration.sql); **មិនទាន់បានអនុវត្ត**។ វាមានសុពលភាព៥នាទី;
ផ្ទៀង URL និង project-ref ក្នុង Dashboard SQL Editor ឱ្យស្មើ output មុន Run (SQL មិនអាចដឹង project-ref របស់ Dashboard ដោយខ្លួនឯងទេ)។
កុំរត់ template ដោយផ្ទាល់ ឬយក SQL របស់ project មួយទៅប្រើលើ project ផ្សេង។

Transaction ចាក់សោ gate/Auth/tenants/invites/members/admins, បដិសេធ project ដែលមានហាង/កូដ/សមាជិក ឬ Auth user ដែលមិនមែន platform admin,
ផ្ទៀង protocol និងសិទ្ធិ, បើក gate ហើយពិនិត្យ `registration_capability_v1().ready=true` មុន commit។ កំហុស ➜ rollback គ្មានការលុបឬជួសជុលទិន្នន័យ។
Lock រង់ចាំអតិបរមា៥វិនាទី និង statement១៥វិនាទី។ Gate ដែលបើករួចមិនត្រូវបិទ/បើកឡើងវិញ។ មិនអនុញ្ញាតឱ្យ client role កែ gate ឬហៅ capability RPC ទេ។

5. រត់ពាក្យបញ្ជា read-only ម្តងទៀត៖ ត្រូវ `ready=true`។ ទើបបន្តទៅហាងដំបូង និងសាក invite registration + first login លើ project នោះ។
   `ready=true` មិនជំនួសការសាកគណនីពិត ឬ backup/restore ទេ។ បើ fail កុំប្ដូរ gate ដោយ `UPDATE` ផ្ទាល់ដើម្បីរំលងការផ្ទៀង;
   កត់ project/ref និង failure ដែលគ្មាន secret ហើយពិនិត្យ deployment/schema/permissions។

### ជំហានទី ៤ — Netlify (site ZoeW)

Environment variables ៖ `SUPABASE_URL` · `SUPABASE_PUBLISHABLE_KEY` ➜ «ទាញបញ្ជីកញ្ចប់ពី ZTO» ស្គាល់សាខារបស់ហាងពី token Supabase (`my_account()`) ·
«📲 ជូនដំណឹងលើទូរស័ព្ទ» ស្គាល់ហាងពី token ដដែល (ការជូនដំណឹងចងនឹងគណនីហាង)។
⛔ កុំដាក់ Secret key ក្នុង Netlify។ ការស្កេន/បញ្ចូលដោយដៃ និង Lookup local/Sheet មិនត្រូវការ env Netlify ទាំងនេះទេ។ សម្រាប់ ZTO Lookup របស់ហាង Supabase ដែលកំណត់ `ZTO_DETAIL_IDENTITY=require` ត្រូវមាន `SUPABASE_URL` និង `SUPABASE_PUBLISHABLE_KEY` ដើម្បីផ្ទៀងគណនី; ខ្វះវា ➜ `503 ZTO_CONFIG_INVALID` (`idtoken:supabase-unset`) មុនអាន ZTO។
ព្រំដែន ZTO proxy, cache សិទ្ធិ និងការសាកច្រើនហាង ➜ [ការរៀបចំ ZTO](../docs/zoew/ZTO-SETUP-KH.md#ព្រំដែនពេលបន្ថែមហាង-និងឧបករណ៍)។

### ជំហានទី ៥ — ហាងដំបូង (ZoeKeyGen)

ការបើកសិទ្ធិ Restore របស់ហាង និងកូនសោ attestor ត្រូវត្រៀមតាម [ការកំណត់ ZTO](../docs/zoew/ZTO-SETUP-KH.md) ផ្នែក «សិទ្ធិស្តារ Palm និង Cookie ដែល DB ផ្ទៀងបាន»។ Policy ជារបស់ backend; ការរក្សាទុក Device Config មិនបង្កើតសិទ្ធិនេះទេ។

ត្រូវបញ្ចប់ជំហានទី៣ក និងឃើញ `ready=true` មុនចេញ Setup Link។

1. ZoeKeyGen ➜ កាត «🔗 បង្កើត Setup Link» ➜ បំពេញ **Base URL របស់ ZoeW** (Link កូដអញ្ជើញប្រើវា)។
2. កាត «🏪 ហាង Supabase» ➜ Supabase URL · Publishable key · អ៊ីមែល/ពាក្យសម្ងាត់ Admin ➜ **🔐 ចូល Supabase ជា Admin**។
3. ឈ្មោះហាង · លេខសាខា ZTO · សុពលភាព (ថ្ងៃ) ➜ **➕ បង្កើតហាង + កូដអញ្ជើញម្ចាស់ហាង** ➜ ចម្លង Setup Link (ឬ QR) ផ្ញើឲ្យម្ចាស់ហាង។
   ⛔ កូដ និង Link **បង្ហាញតែម្តង** (DB ផ្ទុកតែ hash) · ប្រើបាន ១ ដង · ផុតក្នុង ៧ ថ្ងៃ ➜ បាត់ ➜ ចុច «🎟️ កូដអញ្ជើញ» ចេញថ្មី។
4. បញ្ជីហាង ៖ **⏳ ពន្យារ** (បូកលើថ្ងៃផុតចាស់ ឬលើថ្ងៃនេះបើផុតរួច) · **⛔ បិទ / ✅ បើកវិញ** · **🔑 ចេញកូដប្តូរពាក្យសម្ងាត់** តាមឈ្មោះគណនី។

### ពេល Upgrade ទៅ Pro

1. **Leaked password protection** ៖ Authentication ➜ Sign In / Providers ➜ Email ➜ **Prevent use of leaked passwords = បើក** (មុខងារ Pro) ➜ Security Advisor
   លែងរាយ «Leaked Password Protection Disabled»។ ពាក្យសម្ងាត់ដែលធ្លាប់លេចធ្លាយ (HaveIBeenPwned) ត្រូវបដិសេធទាំងពេលចុះឈ្មោះ និងពេលប្តូរពាក្យសម្ងាត់ ➜
   Function ឆ្លើយ `password-weak` ➜ ZoeW ៖ «ពាក្យសម្ងាត់នេះខ្សោយពេក ឬធ្លាប់លេចធ្លាយលើអ៊ីនធឺណិត…» (គ្មានការកែកូដ)។
2. **Branching (Database សាកល្បងសម្រាប់ PR)** ៖ Integrations ➜ GitHub ➜ **Automatic branching = បើក** · **Supabase changes only = បើក** (branch តែពេល PR ប្រែ
   `supabase/`) · Branch limit តូច (ឧ. ២)។ branch នីមួយៗ ៖ Database ទទេដែលរត់ migration ទាំងអស់ពីសូន្យ (អ្នកយាមវាស់ផ្លូវនេះលើ Postgres ពិតរាល់ការរត់) ·
   Edge Function deploy ដោយខ្លួនឯង · ការកំណត់ Auth ក្នុង `config.toml` អនុវត្តលើ branch (sign-up បិទ ដូចផលិតកម្ម) · គ្មានទិន្នន័យហាង។
   ⛔ secret ជារបស់ **branch នីមួយៗ** ៖ ដើម្បីសាកការចុះឈ្មោះលើ branch ៖
   `npx supabase@3.0.0 secrets set --remote=<branch-project-ref> ZOE_LOGIN_DOMAIN=users.zoew.invalid ZOE_ALLOWED_ORIGINS=<origin សាកល្បង>`
   (`ZOE_SECRET_KEY` ៖ Function ប្រើ `SUPABASE_SERVICE_ROLE_KEY` របស់ branch ពេលគ្មាន ➜ បើ legacy key បិទ ➜ កំណត់ secret key **របស់ branch**) · គ្មាន secret ➜
   `503 server-unconfigured` (មិនប៉ះផលិតកម្ម) · admin សាកល្បង ៖ insert `platform_admins` ក្នុង SQL Editor **របស់ branch**។
3. **ការពារ `main`** ៖ GitHub ➜ Settings ➜ Branches ➜ `main` ➜ **Require status checks to pass** ➜ ជ្រើស **Supabase Preview** ➜ PR ដែល migration ធ្លាក់លើ
   branch merge មិនបាន (មុនវាទៅដល់ផលិតកម្ម)។

### ជំហានទី ៦ — អ្នកយាម

```bash
npm ci --prefix ZoeW && npm ci --prefix supabase
SUPABASE_STRICT=1 bash tools/audit-tools/run-all.sh
```

`supabase-rls` · `supabase-datastore` · `supabase-functions` · `keygen-supabase-admin` · `supabase-data-tools` (Postgres ពិត) និង `emu/supabase-rules-parity` ·
`emu/supabase-adapter-parity` (RTDB emulator ពិតជា oracle) ត្រូវបៃតង **ពេញលេញ** (មិនមែន PARTIAL)។

### ទំហំហាង (quota)

ហាងនីមួយៗមានពិដានទំហំសរសេរធម្មតា `quota_bytes` (លំនាំដើម 1 GiB)។ `bytes` រាប់ទំហំពិតតាមរូបមន្តរបស់ប្រព័ន្ធ៖ ឯកសារ · tombstone · កំណត់ត្រា `op_id`។ កំណត់ត្រា `op_id` រក្សាយ៉ាងតិច ២ ថ្ងៃ និង tombstone យ៉ាងតិច ៧ ថ្ងៃ។

ពេលការសរសេរធ្វើឲ្យ `bytes` កើនលើស `quota_bytes` ប្រព័ន្ធសម្អាតតែកំណត់ត្រាផុតកាលកំណត់ រួចគណនាពិដានឡើងវិញ។ ការលុបដែលបម្លែងឯកសាររស់ទៅ `null` ទាំងអស់ អាចប្រើទំហំបម្រុងសម្រាប់ receipt រហូតដល់ **1 MiB បន្ថែមក្នុងមួយហាង**៖ ទំហំចុងក្រោយមិនលើស `quota_bytes + 1048576`។ ទំហំបម្រុងមិនត្រូវបានចាប់ទុកជាមុន ហើយមិនប្តូរ `quota_bytes`។

ការបង្កើតថ្មី · ការកែឯកសារដែលនៅរស់ · ការលុបលាយការសរសេរថ្មី · ការសរសេរដែលមិនប្តូរអ្វី មិនអាចខ្ចីទំហំបម្រុងនេះ។ បើបម្រុងពេញ ការលុបដែលនៅធ្វើឲ្យទំហំកើនត្រូវបដិសេធ (`quota_exceeded`) រហូតដល់មានកន្លែងគ្រប់គ្រាន់៖ សាកកញ្ចប់លុបតូចជាងមុន ឬសាកក្រោយកំណត់ត្រាផុតកាលកំណត់។ ខណៈ receipt នៅ ការសាកម្តងទៀតដោយ `op_id` ដដែលមិនបន្ថែមទំហំ។ ការសរសេរដែលបង្រួមទំហំសរុប និងផ្លូវ Admin រក្សាគោលការណ៍របស់ខ្លួន៖ Admin មិនជាប់ពិដាននេះ។ មើល និងកំណត់ពិដានធម្មតាក្នុង SQL Editor៖

```sql
select t.name, t.branch_code, s.bytes, s.quota_bytes
from public.zoe_tenant_state s join public.tenants t on t.id = s.tenant_id
order by s.bytes desc;

update public.zoe_tenant_state set quota_bytes = 2147483648 where tenant_id = '<id ហាង>';
```

### កំណត់ហេតុសកម្មភាព (`zoe_business_audit`)

រាល់ការប្តូរលុយ កញ្ចប់ ធុងសំរាម និង «យករួច» បន្សល់ព្រឹត្តិការណ៍ ១ (អ្នកណា · ពេលណា · មុន និងក្រោយ)។ វាមិនរាប់ក្នុង `bytes` របស់ហាងទេ តែប្រើទំហំរួមរបស់ Project។

- ព្រឹត្តិការណ៍ចាស់ជាង ៦០ ថ្ងៃ ត្រូវលុបម្តងមិនលើស ១,០០០ ពេលហាងនោះកំពុងប្រើ App ➜ ទំហំឈប់រីកក្រោយ ៦០ ថ្ងៃ។ ត្រូវការយូរជាងនេះ ➜ ទុក backup ([`tools/firebase-backup/`](../tools/firebase-backup/README.md))។
- គិតប្រហែល ៣០ KB ក្នុងមួយកញ្ចប់ ៖ ហាង ៤០ កញ្ចប់/ថ្ងៃ ≈ ៧០ MB · ១០០ កញ្ចប់/ថ្ងៃ ≈ ១៨០ MB។ Free (500 MB) គ្រប់តែហាងពីរបី ➜ ហាងច្រើនត្រូវការ Pro។
- ទំហំតារាងមិនថយក្រោយលុប; កន្លែងទំនេរត្រូវប្រើឡើងវិញ។

```sql
select pg_size_pretty(pg_total_relation_size('public.zoe_business_audit')) as audit, pg_size_pretty(pg_database_size(current_database())) as project;
```

### កំណត់ហេតុអ្នកលក់ (`private.zoe_admin_events`)

រាល់ការប្តូរហាង សមាជិក កូដអញ្ជើញ កូដប្តូរពាក្យសម្ងាត់ និងបញ្ជីអ្នកលក់ (`tenants` · `tenant_members` · `tenant_invites` · `member_reset_codes` · `platform_admins`) កត់ដោយ trigger
ក្នុង transaction ដដែល ៖ អ្នកធ្វើ (`actor_uid` · `actor_role`) · តារាង · សកម្មភាព · តម្លៃមុន និងក្រោយ · ម៉ោង Server។ ⛔ គ្មានកូដ ឬ hash ក្នុងនោះ · App និង RPC អានមិនបាន។
ការងារប្រចាំថ្ងៃរបស់ហាងមិនប៉ះតារាងទាំងនេះ ➜ គ្មានការសរសេរថែមលើការស្កេន។ អានក្នុង SQL Editor ៖

```sql
select committed_at, tenant_id, actor_uid, actor_role, subject, action, before_value, after_value
from private.zoe_admin_events order by id desc limit 50;
```

### សោលុយកញ្ចប់ (`private.zoe_sheet_scans`)

កញ្ចប់ដែលលេចឡើងថ្មីក្នុងជួរ (ស្តារ · ផ្លាស់ទី · ប្តូរកូដ · បង្កើតឡើងវិញ) ត្រូវមាន COD · DOD · ថ្ងៃ និងប្រភព ដូចកំណត់ត្រាស្កេនដើម (`zoew_scan_operations`) ➜ ខុស = `permission_denied`។
តារាង `private.zoe_sheet_scans` ទុកតែលេខស្កេនដែលលុយមកពី Sheet ➜ ហាង ZTO មិនសរសេរអ្វីថែម។ ⛔ App និង RPC អានមិនបាន · លុបជាមួយហាង។

### គណនីកំព្រា

ករណីកម្រ (បណ្តាញដាច់ចំពេលចុះឈ្មោះ) អាចបន្សល់គណនី auth គ្មានហាង — វា **មើលអ្វីមិនឃើញ** (RLS) តែ username នោះជាប់។ រាយវា ៖

```sql
select u.id, u.email, u.created_at
from auth.users u
left join public.tenant_members m on m.user_id = u.id
left join public.platform_admins a on a.user_id = u.id
where m.user_id is null and a.user_id is null;
```

ពិនិត្យដោយភ្នែក រួចលុបតាម Authentication ➜ Users។

## ប្រព័ន្ធសុវត្ថិភាព

- **អត្តសញ្ញាណ = `auth.uid()` + `tenant_members`** ដែលមានតែ server សរសេរ; `user_metadata` និង tenant/branch claim មិនផ្ដល់សិទ្ធិ។ Human Platform Admin ត្រូវមាន row ក្នុង `platform_admins` និង `session_id` ជា UUID ដែលផ្គូផ្គង `auth.sessions` របស់ UID ដដែល ព្រមទាំងគោរព `not_after` បើមាន។ Session claim គឺជាអត្តសញ្ញាណសម្រាប់ផ្ទៀង row មិនមែនសិទ្ធិពី user metadata ទេ។
- **RLS លើគ្រប់តារាង** · anon ៖ គ្មានសិទ្ធិអ្វីទាំងអស់ · authenticated ៖ អានតែហាងខ្លួនឯង · ហាងផុតកំណត់/បិទ មានប្រសិទ្ធភាព **ភ្លាម** (មិនរង់ចាំ JWT ផុត)។
- **SECURITY DEFINER មិននៅក្នុង schema ដែល API បើក** ៖ function ដែលរត់ដោយសិទ្ធិម្ចាស់ (`search_path = ''` · ពិនិត្យ admin/ហាងខាងក្នុង) រស់ក្នុង `private` ·
  RPC ក្នុង `public` ដែល anon/authenticated ហៅបាន ជា `security invoker` ➜ Security Advisor (Database Linter) មិនរាយ «Signed-In Users Can Execute SECURITY
  DEFINER Function» (ច្បាប់ 0028/0029 ពិតរត់ក្នុង `supabase-rls-test`) ⛔ កុំបន្ថែម `private` ចូល Exposed schemas (Project Settings ➜ API)។ ការព្រមាន
  «Leaked Password Protection Disabled» នៅលើគម្រោង Free (មុខងារ Pro ៖ «ពេល Upgrade ទៅ Pro»)។
- **ទិន្នន័យកញ្ចប់** ៖ rules ដដែលនឹង Firebase (ប្រភពតែមួយ `firebase-database.rules.json`) អនុវត្តក្នុង Postgres លើរាល់ `zoe_write` ➜ schema · fence ស្តារ/
  លុបទាំងអស់ · លុយមិនអវិជ្ជមាន ដូច Firebase បេះបិទ (វាស់ធៀប RTDB emulator)។
- **ការចាក់សោ និងពិដានដាច់តាមហាង** (ហាងទាំងអស់ចែក Postgres តែមួយ; CPU/I/O/connection នៅចែកគ្នា ដូច្នេះមិនធានាល្បឿនដាច់ពីគ្នាទាំងស្រុង) ៖ ការសរសេរ និងការអាន ចំណាយតាមទំហំទិន្នន័យ (លីនេអ៊ែរ) ·
  ការសរសេររបស់ហាងមួយរត់ម្តងមួយ (tenant lock) · ការសរសេរមួយប៉ះឯកសារសរុប ≤ 8 MiB (`invalid_data`) · ទំព័រ `zoe_pull` ≤ 2 MiB (មិនកាត់ការសរសេរមួយ)
  · ពិដានទំហំក្នុងហាង (`quota_bytes`) · ការសរសេរ/អាននីមួយៗជាប់ `statement_timeout` របស់ Supabase។
- **កូដអញ្ជើញ/កូដប្តូរពាក្យសម្ងាត់** ៖ ចៃដន្យ ១០០ bit · DB ផ្ទុកតែ SHA-256 · ប្រើបានតាម `max_uses` · មានថ្ងៃផុត · ចងនឹងហាងពេលចេញ ➜ អតិថិជនមិនអាច
  ជ្រើសលេខសាខាខ្លួនឯង។
- **ការចុះឈ្មោះ** ៖ កូដអញ្ជើញត្រូវប្រើបាន **មុន** បង្កើតគណនី · RPC idempotent · លុបគណនីវិញតែលើការបដិសេធច្បាស់ · លទ្ធផលមិនដឹង ➜ **មិនលុប**
  (ប្រហែលជាបានចុះឈ្មោះរួច)។ សមាជិកម្នាក់ៗកត់ hash កូដដែលចុះឈ្មោះខ្លួន (`invite_code_hash`) ➜ កូដប្រើរួចបន្តបានតែគណនីដែលកូដនោះចុះឈ្មោះ
  ក្នុងហាង/role របស់កូដ (មិនសរសេរអ្វី · មិនស៊ីកូដ) · sign-in ផ្ទៀងពាក្យសម្ងាត់តែពេល DB ថាកូដនោះប្រើរួចដោយឈ្មោះនោះ (កូដមិនធ្លាប់មាន ➜ គ្មាន
  sign-in) · គណនីមានរួច + កូដរបស់ហាង ឬ role ផ្សេង ➜ `username-taken` (⛔ មិនឆ្លើយ «ចុះឈ្មោះរួច» · មិនប្តូរហាង/role)។
- **domain `.invalid`** (RFC 2606 ៖ ផ្ញើមិនដល់ជានិច្ច) ➜ ផ្លូវ «ភ្លេចពាក្យសម្ងាត់តាមអ៊ីមែល» របស់ Supabase យកគណនីមិនបាន · Confirm email + Secure
  email/password change ➜ ការកំណត់ពាក្យសម្ងាត់ថ្មីមានតែតាមកូដពីអ្នកលក់ ហើយវាផ្តាច់ session ចាស់ទាំងអស់។
- **session ដែលបញ្ចប់ត្រូវបដិសេធភ្លាម** ៖ រាល់សំណើរបស់អ្នកប្រើពិនិត្យ `session_id` ក្នុង JWT ទល់នឹង `auth.sessions` ➜ session ដែលដក (ប្តូរពាក្យសម្ងាត់ · ចាកចេញ)
  ទទួល HTTP 401 ទោះ access token មិនទាន់ផុតកំណត់ ➜ App ចាកចេញ។
- **ZoeKeyGen** ៖ ចូលដោយគណនី Admin (`platform_admins`) · បដិសេធ Secret key/`service_role` មុនផ្ញើអ្វីសោះ · Setup Link ផ្ទុកតែ URL · Publishable key ·
  កូដអញ្ជើញ (⛔ គ្មាន token ឬពាក្យសម្ងាត់ Admin) · ចាកចេញ ➜ កូដ · Link · ឈ្មោះហាង លុបចេញពីអេក្រង់។
- **HTTP** ៖ CORS តែ origin ក្នុង `ZOE_ALLOWED_ORIGINS` · body ≤ 8 KB · កំហុសខាងក្នុងមិនលេចក្នុងចម្លើយ · function មិនសរសេរ log (ពាក្យសម្ងាត់ · កូដ · secret)។
- ⚠️ **ព្រំដែនដែលនៅសល់** ៖ signature របស់ JWT អាចនៅមានសុពលភាពរហូតដល់ token ផុតអាយុ សូម្បីក្រោយប្តូរពាក្យសម្ងាត់។ សិទ្ធិ Database របស់សមាជិក និង Admin នៅតែផ្ទៀង session ដែលនៅមានក្នុង `auth.sessions` ហើយបដិសេធ session ដែលដករួច នៅការផ្ទៀងថ្មីបន្ទាប់; វាមិនលុបសិទ្ធិដែល transaction ទទួលរួច ឬធានាថា Auth endpoint ទាំងអស់បដិសេធ JWT ភ្លាមទេ។ គណនី admin មានអំណាចលើ
  គ្រប់ហាង ➜ ពាក្យសម្ងាត់ខ្លាំង និងកុំចែករំលែក · Free tier គ្មាន backup ពី Supabase ➜ backup ហាងតាម `tools/firebase-backup/` ត្រូវការ secret key ដែល
  មានសិទ្ធិពេញ ➜ បង្កើតសោដាច់សម្រាប់ backup ហើយទុកតែក្នុង GitHub secret។
- **backup · ការផ្ទេរទិន្នន័យ** ៖ `zoe_admin_tenants` · `zoe_admin_export` · `zoe_admin_write` ហៅបានតែ service_role (anon/authenticated ➜ permission denied) ·
  ការ export មិនចេញ hash កូដ · គណនី · ពាក្យសម្ងាត់។
- អ្នកយាម ៖ `tools/audit-tools/supabase-rls-test.js` · `supabase-datastore-test.js` · `supabase-functions-test.js` · `keygen-supabase-admin-test.js` · `supabase-data-tools-test.js` ·
  `emu/supabase-rules-parity-test.js` · `emu/supabase-adapter-parity-test.js` (រួម mutation ដែលត្រូវធ្វើឲ្យវាក្រហម)។

## អាជ្ញាប័ណ្ណ

**កម្មសិទ្ធិឯកជន** — រក្សាសិទ្ធិគ្រប់យ៉ាង © 2026 **ហ៊ុន ម៉េង ស្រូយ (MENGSROY HEN)** — មើល [`LICENSE`](../LICENSE)។

`tools/audit-tools/supabase-shim/` ផ្ទុកច្បាប់ចម្លង SQL ពី Supabase (អ្នកយាមតែប៉ុណ្ណោះ · មិន ship) ក្រោមអាជ្ញាប័ណ្ណរបស់វា ៖
[`LICENSES/PostgreSQL-supabase-postgres.txt`](../LICENSES/PostgreSQL-supabase-postgres.txt) ·
[`LICENSES/MIT-supabase-auth.txt`](../LICENSES/MIT-supabase-auth.txt)។
