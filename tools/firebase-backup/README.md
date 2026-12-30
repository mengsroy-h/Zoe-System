# Firebase Backup Tool

Script សម្រាប់ Backup ទិន្នន័យ Firebase Realtime Database របស់ជំនួញនីមួយៗ (ZoeW)
ព្រមទាំង Project License របស់ ZoeKeyGen **និងហាងទាំងអស់ក្នុង Supabase Project** ទៅជា File JSON (Compress ជា `.gz`)
ដាក់ក្នុងម៉ាស៊ីនក្នុងស្រុក ជាទៀងទាត់ដោយស្វ័យប្រវត្តិ (តាម Task Scheduler/Cron)។ នេះជា **Script ដាច់ដោយឡែក** ដំណើរការ
ដោយអ្នកគ្រប់គ្រង (Vendor) ខ្លួនឯង — មិនមែនផ្នែកមួយនៃ App ទាំង ២ ទេ។

> 📖 ឯកសារនេះសរសេរតែ **កំណែ · មុខងារ · របៀបប្រើប្រាស់ · ប្រព័ន្ធសុវត្ថិភាព ·
> អាជ្ញាប័ណ្ណ**។ ប្រវត្តិកំហុស ស្ថិតក្នុង
> **[docs/HISTORY.md](../../docs/HISTORY.md)**។

## កំណែ

CLI ដាច់ដោយឡែក — **មិន deploy ទេ** ហើយវា **មិនប៉ះ `APP_VERSION` ឬ
`CACHE_VERSION`** របស់ App ណាមួយឡើយ។ វាប្រើ Node.js 18+ ជាមួយ native
HTTPS/OAuth REST ➜ **គ្មាន third-party dependency**។

## មុខងារ

### របៀបរត់ ២ (ជ្រើសយកមួយ ឬទាំងពីរ)

| របៀប | រត់នៅឯណា | សមនឹង |
|---|---|---|
| **ដោយដៃ / Task Scheduler** | ម៉ាស៊ីនរបស់អ្នក | អ្នកចង់ទុក backup លើ Disk ខ្លួនឯង |
| **GitHub Actions** (`.github/workflows/backup.yml`) | GitHub រៀងរាល់ថ្ងៃ ០២:០០ ម៉ោងកម្ពុជា | អ្នកចង់ឲ្យវារត់ទោះម៉ាស៊ីនបិទ |

ទាំង ២ ប្រើ `backup.js` ដដែល។ របៀប GitHub Actions បន្ថែម **ការអ៊ិនគ្រីប**
(`crypt.js`) ព្រោះ artifact ដេកនៅលើ server របស់អ្នកដទៃ។

### Target ២ ប្រភេទ

| ប្រភេទ | អ្វីដែលត្រូវ backup | ឯកសារលទ្ធផល |
|---|---|---|
| Firebase (លំនាំដើម) | Realtime Database ទាំងមូលនៃ Project មួយ (ជំនួញមួយ ឬ Project License) | `<name>/<ពេល>-<ចៃដន្យ>.json.gz` |
| Supabase (`"type": "supabase"`) | **ហាងនីមួយៗ** និងម្ចាស់ audit ដែលហាងត្រូវបានលុបរួច ក្នុង Project ដាច់ពីគ្នា | `<name>/<tenant-id>/<ពេល>-<ចៃដន្យ>.json.gz` |

ឯកសារហាង Supabase ថ្មី = JSON ៖ `{"format": "zoe-supabase-tenant", "version": 2, "manifest": {…}, "data": {…}, "audit": {…}}` ៖

- `data` ៖ មែកធាងរូបរាងដូច **Firebase RTDB export របស់ហាងមួយ** (`{"<root>": {"<key>": <តម្លៃ>}}`) — record ដែលលុបរួចមិនរួម។
- `manifest` ៖ `tenant` (id · ឈ្មោះ · លេខសាខា · ថ្ងៃផុត · បិទ/បើក) · `seq` (ចំណុច snapshot) · `docs` · `roots` (ចំនួនតាម root) · `exported_at` · `source`។
- `audit` ៖ ប្រវត្តិ `zoe_business_audit` ទាំងមូលដល់ cursor `through` ដែលកំណត់នៅទំព័រដំបូង។ រក្សា event ID, operation, actor, ពេលដើមដល់ microsecond និង `origin_tenant_id`; `seq` និង cursor ជា decimal string ដើម្បីរក្សា bigint។ `manifest.audit` មាន version, ចំនួន event និង SHA-256 សម្រាប់ផ្ទៀងភាពពេញលេញ។
- ម្ចាស់ audit ដែលហាងត្រូវបានលុប ឬហាងដែលគ្មាន document តែមានប្រវត្តិ៖ archive មាន `audit_only: true` ក្នុង manifest។ មិនប្រឌិតឈ្មោះ/សាខារបស់ហាងដែលបាត់ទេ; ស្តារតែប្រវត្តិដោយមិនលុប document របស់គោលដៅ។
- ⛔ គ្មានគណនី · ពាក្យសម្ងាត់ · hash កូដអញ្ជើញ/កូដប្តូរពាក្យសម្ងាត់ · secret key។
- ការ export តាមទំព័រមានព្រំដែន (ជួរ · byte)។ `manifest.seq` របស់ document និង `audit.through` ជា watermark ពីរផ្សេងគ្នា មិនមែន transaction snapshot តែមួយទេ; បញ្ឈប់ការសរសេរបើត្រូវការចំណុចពេលដូចគ្នា។
- Audit មានពិដានសរុបក្នុង CLI **១០០,០០០ event និង 160 MiB compact JSON ក្នុង tenant មួយ**។ ពិនិត្យទំហំសរុបមុនរក្សា event បន្ថែម និងមុន serialize/hash។ លើសពិដាន៖ backup បរាជ័យជាក់លាក់, មិនកាត់ប្រវត្តិ, មិនបោះពុម្ព archive មានតែ document និងមិនលុប backup មុន។ អត្រាប្រតិបត្តិការខ្ពស់អាចដល់ពិដាននេះលឿន; នេះមិនមែនភស្តុតាងសមត្ថភាពទ្រទ្រង់ទំហំធំទេ។ ប្រវត្តិធំជាងនេះត្រូវការ database backup ដោយម្ចាស់ប្រព័ន្ធ ឬការងារ export/restore តាមទំព័រដែលមានការគ្រប់គ្រងដាច់ដោយឡែក។ CLI full archive នេះមិនទាន់គាំទ្រការចែកផ្នែកស្វ័យប្រវត្តិទេ; ពិដាននេះមិនហាមសកម្មភាពអាជីវកម្ម ឬការរក្សា audit ក្នុង DB ទេ។
- Archive v2 ត្រូវការ migrator ថ្មី; ឧបករណ៍ចាស់ដែលគាំទ្រតែ v1 បដិសេធ v2។ Migrator ថ្មីនៅតែអាន v1 ដែលគ្មាន audit ដោយមិនប្រឌិតប្រវត្តិចាស់។
- ស្តារ/ផ្ទេរ ៖ CLI [`tools/supabase-migrate/`](../supabase-migrate/README.md) (ទទួលឯកសារ `.json.gz` និង `.enc` ផ្ទាល់)។

### ហេតុអ្វីត្រូវការ

ទិន្នន័យអាជីវកម្ម (Parcel/Revenue/COD/DOD) ស្ថិតនៅលើ backend ដែលហាងជ្រើស៖ Firebase Project របស់ជំនួញ ឬ tenant ក្នុង Supabase។
បើ Project មានបញ្ហា (លុបខុសទាំង Database, Account ត្រូវបានលុប, Billing issue) គ្មានវិធីសង្គ្រោះទិន្នន័យ
មកវិញបានទេ លុះត្រាតែមាន Backup ដាច់ដោយឡែក។

---

## របៀបប្រើប្រាស់

### ជំហានទី ១ — តម្រូវការ

ពាក្យបញ្ជាខាងក្រោមប្រើថត `tools/firebase-backup/` ជាថតធ្វើការ។ ពី root repo រត់ `cd tools/firebase-backup` មុន។

ប្រើ **Node.js 18 ឬថ្មីជាងនេះ**។ Script ប្រើតែ API ដែលមានស្រាប់ក្នុង Node
(`fetch`, `AbortController`, `crypto`) និង **គ្មាន third-party runtime dependency** ទេ —
មិនចាំបាច់ `npm install`។

**Supabase** ៖ Project ត្រូវមាន migration ទាំងអស់ក្នុង [`supabase/migrations/`](../../supabase/migrations) រួម RPC `zoe_admin_tenants`,
`zoe_admin_export`, `zoe_admin_audit_tenants` និង `zoe_admin_audit_export` ដែលអនុញ្ញាតតែ service role។ ខ្វះ audit RPC៖ backup បរាជ័យ មិនរំលងប្រវត្តិទេ ➜ [`supabase/README.md`](../../supabase/README.md)។

### ជំហានទី ២ — យក Service Account Key (សម្រាប់ជំនួញនីមួយៗ)

សម្រាប់ Firebase Project នីមួយៗដែលចង់ Backup (ជំនួញនីមួយៗ + Project License របស់ ZoeKeyGen)៖

1. ចូល [Google Cloud Console](https://console.cloud.google.com) → ជ្រើសរើស Project ដដែល → **IAM & Admin → Service Accounts → Create service account**។ បង្កើតគណនីដាច់សម្រាប់ backup។
2. ផ្ដល់ Role តែ **`Firebase Realtime Database Viewer`** ប៉ុណ្ណោះ (កុំដាក់ Owner, Editor ឬ Firebase Admin) → **Keys → Add key → Create new key → JSON** → ទាញយក File JSON។ មិនប្រើសោរបស់ Firebase Admin SDK ដែលមានសិទ្ធិសរសេរជំនួសទេ។
3. ដាក់ File នេះទុកក្នុង folder `tools/firebase-backup/secrets/` (Folder នេះមិនត្រូវបាន Commit ចូល Git ទេ
   ដោយសារ `.gitignore` — សូមកុំផ្លាស់ប្តូរ `.gitignore` ដើម្បីអនុញ្ញាតវា Key ទាំងនេះជា Credential ពិត
   មិនមែន Firebase Config ធម្មតាទេ — បើលេចធ្លាយ អ្នកកាន់សោអាចអានទិន្នន័យអតិថិជនបាន ទោះមិនអាចសរសេរ ឬលុបក៏ដោយ)

**Supabase (secret key)** ៖ Supabase Dashboard ➜ **Project Settings ➜ API Keys ➜ Secret keys** ➜ បង្កើតសោថ្មី **សម្រាប់ backup តែប៉ុណ្ណោះ**
(ឧ. `zoe-backup`) ➜ ដាក់វាក្នុង File មួយក្នុង `secrets/` (ឧ. `secrets/supabase-secret.key` · បន្ទាត់តែមួយ)។ ⛔ Publishable key ប្រើមិនបាន
(script បដិសេធ)។

### ជំហានទី ៣ — កំណត់រចនាសម្ព័ន្ធ

```
cp config.example.json config.json
```

កែ `config.json` ដាក់ជំនួញនីមួយៗ (មួយ Object ក្នុង Array `businesses` ក្នុងមួយ Project)៖

```json
{
  "backupDir": "./backups",
  "keepCount": 30,
  "requestTimeoutMs": 120000,
  "retryCount": 2,
  "retryDelayMs": 1000,
  "lockStaleMs": 43200000,
  "businesses": [
    {
      "name": "business-a",
      "serviceAccountPath": "./secrets/xxx-service-account.json",
      "databaseURL": "https://xxx-default-rtdb.firebaseio.com"
    }
  ]
}
```

- `keepCount` — ចំនួន Backup ថ្មីបំផុតដែលរក្សាទុកក្នុងមួយជំនួញ (លំនាំដើម 30) — ចាស់ជាងនេះលុបចោលស្វ័យប្រវត្តិ
- សម្រាប់ថត local ដែលប្រើឡើងវិញ៖ `node tools/firebase-backup/crypt.js seal <backupDir> 30` រក្សា 30 ជំនាន់អ៊ិនគ្រីបថ្មីបំផុតក្នុងមួយថតហាង។ ប្តូរ `30` តាមតម្រូវការ; `config.keepCount` គ្រប់គ្រង plaintext ហើយមិនបញ្ជូនទៅ `seal` ស្វ័យប្រវត្តិទេ។ មិនផ្តល់ចំនួនមានន័យថាមិន prune archive អ៊ិនគ្រីប។
- Retention ពិនិត្យ gzip/JSON ថ្មី ហើយរង់ចាំការអ៊ិនគ្រីប ស្រាយផ្ទៀងផ្ទាត់ និងសរសេរទាំងអស់រួច។ មុនលុប វាស្រាយនិងពិនិត្យ archive ដែលនឹងរក្សា; បើមានកំហុស មិន prune archive ចាស់ទេ។ timestamp និង nonce ដូចគ្នារាប់ជាជំនាន់តែមួយ; ឈ្មោះក្រៅទម្រង់ដែលឧបករណ៍បង្កើតនៅដដែល។ គ្មាន backup ថ្មីមិន cleanup ទេ។ GitHub artifact retention នៅដដែល។
  ដើម្បីកុំឲ្យ Disk ពេញ។ បើ Run ជារៀងរាល់ថ្ងៃ 30 មានន័យថារក្សាទុកបាន ១ខែ។ ត្រូវជាចំនួនគត់ចាប់ពី 1 ឡើងទៅ —
  បើដាក់តម្លៃមិនត្រឹមត្រូវ (0, អវិជ្ជមាន, ឬមិនមែនលេខ) Script បញ្ឈប់ភ្លាមដោយបង្ហាញកំហុស ជាជាងលុបទិន្នន័យខុស។
- `name` — ប្រើជាឈ្មោះថតលទ្ធផលផងដែរ ដូច្នេះអនុញ្ញាតតែ អក្សរឡាតាំង/លេខ/`.`/`-`/`_` ប៉ុណ្ណោះ។
- **Supabase Project** ៖ Object `{"name": "…", "type": "supabase", "url": "https://<ref>.supabase.co", "secretKeyPath": "./secrets/…key"}`
  (មើល `config.example.json`) ➜ ហាងទាំងអស់ក្នុង Project ត្រូវ backup ម្តងមួយ ហើយ `keepCount` រាប់ក្នុងមួយហាង។ `url` ត្រូវជា HTTPS
  (HTTP តែ `127.0.0.1`/`localhost` សម្រាប់ Supabase CLI ក្នុងស្រុក)។
- `requestTimeoutMs` — ពិដានពេលក្នុង request នីមួយៗ រហូតអាន JSON body ពេញ (លំនាំដើម 120 វិនាទី)។ HTTP បដិសេធក៏បិទ body ដែលនៅសល់ ដើម្បីឲ្យ process ចេញបាន។
- `retryCount` និង `retryDelayMs` — retry សម្រាប់ timeout, 408/429/5xx ដោយ exponential backoff;
  កំហុស 401/403 មិន retry ទេ។
- `lockStaleMs` — ទប់ backup ពីររត់ជាន់គ្នា; lock ចាស់ជាង 12 ម៉ោងបង្ហាញសារព្រមាន តែមិនលុបដោយស្វ័យប្រវត្តិ។ មុនលុបតែ `.zoe-backup.lock` ដែលបង្ហាញក្នុងសារ សូមផ្អាកកាលវិភាគទាំងអស់ និងផ្ទៀងផ្ទាត់ថា backup គ្មាន process កំពុងរត់លើថតនោះ។ រួចចាប់ផ្ដើម Backup ម្តងទៀត។ អាយុ lock មិនមែនភស្តុតាងថា process ឈប់ទេ។

Backup សរសេរចូល File បណ្ដោះអាសន្ន `.partial` សិន រួចទើប Rename; ការបញ្ឈប់ process កណ្ដាល write មិនផ្សាយ file មិនទាន់ពេញ ហើយ `.partial` មិនរាប់ចូល `keepCount` ទេ។ វាមិនធានា durability ពេលដាច់ចរន្តនៅគ្រប់ filesystem/hardware ទេ; រក្សា backup មុន និងសាក restore ដាច់ដោយឡែក។
OAuth access token មានអាយុខ្លីត្រូវបានបង្កើតពី service-account key ក្នុង memory ហើយបញ្ជូនទៅ
Firebase តាម `Authorization: Bearer` — token/private key មិនត្រូវដាក់ក្នុង URL ឬ output log ទេ។

`config.json` ក៏មិនត្រូវបាន Commit ចូល Git ដែរ (មាន Path ទៅ Secret Files) ។

### ជំហានទី ៤ — Run ដោយដៃម្តងសាកល្បង

```
npm run backup
```

នឹងឃើញលទ្ធផលដូចជា៖
```
[OK]   business-a -> ./backups/business-a/2026-08-19T12-00-00-000Z-a1b2c3.json.gz (42.3 KB)
[OK]   zoekeygen-license-project -> ./backups/zoekeygen-license-project/2026-08-19T12-00-05-000Z-d4e5f6.json.gz (3.1 KB)

All 2 backup(s) completed.
```

បើជំនួញណាមួយបរាជ័យ Script នៅតែបន្តទៅជំនួញបន្ទាប់ (មិនឈប់ទាំងស្រុង) ហើយចប់ដោយ Exit code មិនមែន 0
ដើម្បីឲ្យ Task Scheduler/Cron ដឹងថាមានបញ្ហា។ Object ក្នុង `businesses` ដែលខុសទម្រង់ (`type` មិនស្គាល់ · `databaseURL`/`url` ខុស ·
ខ្វះផ្លូវសោ · ឈ្មោះស្ទួន) ក៏ដូចគ្នា ៖ `[FAIL] <ឈ្មោះ ឬ #លេខរៀង>: <មូលហេតុ>` ហើយជំនួញផ្សេងនៅតែ Backup (ឈ្មោះស្ទួន ➜ Object ទីមួយ
Backup · Object ក្រោយ `[FAIL]`)។ Target Supabase ៖ បន្ទាត់ `[OK]` មួយក្នុងមួយហាង · ហាងមួយធ្លាក់ (ឧ. បណ្តាញព្យួរ)
មិនបញ្ឈប់ហាងផ្សេង ➜ `[FAIL]` រាយ id ហាងដែលធ្លាក់។

### ជំហានទី ៥ — កំណត់ឲ្យ Run ស្វ័យប្រវត្តិជាប្រចាំ

### Windows (Task Scheduler)

1. បើក **Task Scheduler** → **Create Basic Task**
2. Trigger: **Daily** (ឧ. ម៉ោង 2 ព្រឹក)
3. Action: **Start a program**
   - Program/script: `node`
   - Arguments: `backup.js`
   - Start in: Path ពេញលេញទៅ folder `tools/firebase-backup` (ឧ. `C:\Users\<ឈ្មោះគណនី>\Zoe-System\tools\firebase-backup`)

### Linux/Mac (Cron)

```
crontab -e
```
បន្ថែមបន្ទាត់ (Run រៀងរាល់ថ្ងៃ 2 ព្រឹក)៖
```
0 2 * * * cd /path/to/Zoe-System/tools/firebase-backup && /usr/bin/node backup.js >> backup.log 2>&1
```

### ជំហានទី ៦ — រត់ដោយស្វ័យប្រវត្តិលើ GitHub Actions (ជម្រើសទី ២)

Workflow `.github/workflows/backup.yml` រត់រៀងរាល់ថ្ងៃម៉ោង **០២:០០ ម៉ោងកម្ពុជា**
(cron `0 19 * * *` ជា UTC) ហើយអាចចុច **Run workflow** ដោយដៃបានផងដែរ។

**Secret ២ ត្រូវកំណត់** នៅ GitHub ➜ **Settings ➜ Secrets and variables ➜
Actions ➜ New repository secret** ៖

| ឈ្មោះ | តម្លៃ |
|---|---|
| `ZOE_BACKUP_TARGETS` | JSON array (ទម្រង់ខាងក្រោម) |
| `ZOE_BACKUP_PASSPHRASE` | ពាក្យសម្ងាត់ **យ៉ាងតិច ១៦ តួ** — រក្សាទុកក្រៅ GitHub |

ទម្រង់ `ZOE_BACKUP_TARGETS` — **មួយ Object ក្នុងមួយ Firebase Project · មួយ Object ក្នុងមួយ Supabase Project** ៖

```json
[
  {
    "name": "biz-a",
    "databaseURL": "https://xxx-default-rtdb.firebaseio.com",
    "serviceAccount": { "client_email": "...", "private_key": "...", "token_uri": "..." }
  },
  {
    "name": "zoekeygen-license",
    "databaseURL": "https://yyy-default-rtdb.firebaseio.com",
    "serviceAccount": { "client_email": "...", "private_key": "...", "token_uri": "..." }
  },
  {
    "type": "supabase",
    "name": "supabase-shops",
    "url": "https://<ref>.supabase.co",
    "secretKey": "sb_secret_..."
  }
]
```

`serviceAccount` ជាខ្លឹមសារ File JSON របស់គណនី backup អានតែម្យ៉ាង ដែលទាញពី Google Cloud Console (ជំហានទី ២)
ដាក់ចូលទាំងស្រុង — ឬជា String មួយក៏បាន។ `secretKey` ជា Secret key របស់ Supabase (ជំហានទី ២) ៖ `ci-config.js` សរសេរវាចូល
`secrets/<name>.key` (mode 0600) ក្រៅ checkout ហើយ workflow លុបវាចោលដូចសោ Firebase។ `name` អនុញ្ញាតតែអក្សរឡាតាំង/លេខ/`.`/`-`/`_`។

⛔ **ពាក្យសម្ងាត់នេះជាកូនសោតែមួយ** — បើភ្លេច នោះ backup ទាំងអស់លែងបើកបាន។
GitHub មិនអាចប្រាប់វាមកវិញទេ។ សូមរក្សាទុកក្នុងកន្លែងផ្សេង (Password Manager)។

⚠️ GitHub **ផ្អាក** workflow តាមកាលកំណត់ ក្រោយ repo ស្ងាត់ ៦០ ថ្ងៃ — បើគ្មាន
commit យូរ សូមចូលទៅ Actions រួចចុច **Enable workflow** ម្តងទៀត។

### អាជីវកម្មច្រើន ➜ Database ច្រើន ៖ តើ backup ចូល GitHub តែមួយកើតទេ?

**កើត** — `ZOE_BACKUP_TARGETS` ជា Array ដូច្នេះ Project ប៉ុន្មានក៏បាន។ ជុំមួយ
ទាញគ្រប់ Project រួចដាក់ **ថតដាច់ដោយឡែកក្នុងមួយអាជីវកម្ម** ក្នុង artifact តែមួយ ៖

```
zoe-backup-<run_id>/
  biz-a/2026-09-04T19-00-00-000Z-a1b2c3.json.gz.enc
  biz-b/2026-09-04T19-00-05-000Z-d4e5f6.json.gz.enc
  zoekeygen-license/2026-09-04T19-00-08-000Z-778899.json.gz.enc
  supabase-shops/<tenant-id-ហាង-1>/2026-09-04T19-00-10-000Z-aabbcc.json.gz.enc
  supabase-shops/<tenant-id-ហាង-2>/2026-09-04T19-00-11-000Z-ddeeff.json.gz.enc
```

អាជីវកម្មមួយធ្លាក់ (សោខូច · Project ត្រូវលុប) **មិនបញ្ឈប់អាជីវកម្មផ្សេងទេ** —
`backup.js` បន្តទៅ Project បន្ទាប់ ហើយ backup **ដែលជោគជ័យនៅតែត្រូវរក្សាទុក
ជា artifact ដដែល**។ បន្ទាប់មក job ទើបក្លាយជា **ក្រហម** ➜ GitHub ផ្ញើ Email
ប្រាប់អ្នក។ សូមមើល log ជំហាន «ទាញទិន្នន័យពី Firebase · Supabase» ដើម្បីដឹងថាមួយណាធ្លាក់។
Object ក្នុង `ZOE_BACKUP_TARGETS` ដែលខូច (`serviceAccount` កាត់ខ្លី ឬមិនមែន JSON · គ្មាន `private_key` · Publishable key ·
URL ខុស · ឈ្មោះស្ទួន · មិនមែន Object) ក៏ដូចគ្នា ៖ ជំហាន «ត្រៀម config និងសោ (ក្រៅ checkout)» រាយ `[FAIL] <ឈ្មោះ ឬ #លេខរៀង>: <មូលហេតុ>`
(មិនបង្ហាញសោ) ហើយទុក Object នោះចោល · អាជីវកម្មផ្សេងនៅតែ backup និង upload · job ក្រហមនៅជំហានចុងក្រោយ។ Object ទាំងអស់ខូច ➜
គ្មាន backup ទេ ហើយ job ក្រហម។

តែមានព្រំដែន **ពិត ២** ដែលត្រូវសម្រេចជាមុន ៖

**១. អ្នកត្រូវមានសោ Service Account របស់ Project នោះ។** ZoeW ឲ្យអតិថិជននីមួយៗ
paste Firebase Config **របស់ខ្លួន** ➜ ទិន្នន័យស្ថិតក្នុង Project **របស់អតិថិជន**
មិនមែនរបស់អ្នកទេ។ ដូច្នេះ ៖

- Project ដែល **អ្នកជាម្ចាស់** (អាជីវកម្មរបស់អ្នក + Project License របស់
  ZoeKeyGen) ➜ ដាក់ចូលបានតែម្ដង។
- Project **របស់អតិថិជន** ➜ ត្រូវឲ្យអតិថិជនផ្ដល់សោមកជាមុន។ នេះជាការសម្រេច
  **ទំនុកចិត្ត** មិនមែនបច្ចេកទេស — អ្នកនឹងកាន់ទិន្នន័យអតិថិជនគេ។ បើធ្វើ សូម
  ស្នើសោ **អានតែម្យ៉ាង** (ខាងក្រោម) និងប្រាប់អតិថិជនឲ្យដឹងជាមុន។

**សោអានតែម្យ៉ាង (សូមប្រើជានិច្ចសម្រាប់ backup)** ៖ ប្រើគណនីដាច់ដែលមានតែ Role **`Firebase Realtime Database Viewer`** តាមជំហានទី ២។ សោបែបនេះ **អាន** បាន តែ **សរសេរ ឬលុបមិនបាន**។ បើវាលេចធ្លាយ អ្នកដទៃអាចអានទិន្នន័យអតិថិជនបាន ➜ ត្រូវដកសោនោះ និងបង្កើតសោថ្មី។ សិទ្ធិអានតែម្យ៉ាងកាត់បន្ថយការកែ/លុបខុស ប៉ុន្តែមិនការពារការលេចទិន្នន័យទេ។

**២. កូតាទំហំរបស់ GitHub Actions។** ពិនិត្យកូតា និងការប្រើ artifact/cache/minutes ពិតក្នុង **Settings ➜ Billing and plans ➜ Plans and usage** របស់គណនី។ តម្លៃអាស្រ័យលើ plan និង runner ដែលប្រើ; កុំយកកូតាគំរូជាតម្លៃថេរសម្រាប់គណនីទាំងអស់។ រូបមន្តប៉ាន់ទំហំ៖

```
ទំហំដែលស៊ីកូតា ≈ ទំហំមួយជុំ (គ្រប់អាជីវកម្មរួម) × ចំនួនថ្ងៃរក្សាទុក
```

ជុំនីមួយៗរាយ **ទំហំពិត** ក្នុង Summary របស់ Actions ➜ គុណនឹងចំនួនថ្ងៃ រួច
ធៀបនឹងកូតាពិតរបស់គណនី។ ឧទាហរណ៍ ៖ ៥ អាជីវកម្ម × ២ MB = ១០ MB/ជុំ × ៣០ ថ្ងៃ = **៣០០ MB**។ ១៥ អាជីវកម្ម × ៣ MB = ៤៥ MB/ជុំ × ៣០ ថ្ងៃ ≈ **១.៣ GB**។

រយៈពេលមួយជុំយកពី run summary ពិត; ទំហំទិន្នន័យ និងបណ្តាញអាចធ្វើឱ្យពេលរត់ប្រែ។

ដើម្បីកែ ៖ **Settings ➜ Secrets and variables ➜ Actions ➜ Variables** បង្កើត
`ZOE_BACKUP_RETENTION_DAYS` (លំនាំដើម `30`, តម្លៃត្រឹមត្រូវ **1–90**)។ ដាក់
`7` ឬ `14` ពេលអាជីវកម្មច្រើន ហើយទាញ artifact ដែលចង់ទុកយូរមកដាក់ Disk ខ្លួនឯង។

### ការស្តារទិន្នន័យមកវិញ (Restore) — ធ្វើដោយដៃ

⛔ ផ្នែក data របស់ archive ហាង Supabase គ្រប record ក្នុង `zoe_docs`; format v2 រក្សា និងស្តារ business audit ដាច់ដោយឡែកផង។ វាមិនរក្សា `zoe_ops` ឬស្តារ operation receipt ទាំងនោះទេ។ `VERIFIED` បញ្ជាក់ record ក្នុងវិសាលភាពនាំចូលស្មើ input; `AUDIT VERIFIED` បញ្ជាក់ប្រវត្តិដើមដែលបានរក្សា មិនមែន Database និងភស្តុតាង recovery ទាំងមូលស្មើ backup ទេ។ រក្សា journal **pending/unknown** និងផ្ទៀង authoritative outcome ដាច់ដោយឡែក; កុំចាត់ receipt ដែលបាត់ជា NOT_APPLIED ឬ replay លុយស្វ័យប្រវត្តិ។ ផែនការ rollout/Reset និងព្រំដែន recovery នៅ [Supabase README](../../supabase/README.md)។

Script នេះមិនរួមបញ្ចូល Auto-restore ទេ ដោយចេតនា (Restore គឺជាសកម្មភាពគ្រោះថ្នាក់ — អាចសរសេរជាន់ពីលើ
ទិន្នន័យផ្ទាល់ដែលកំពុងប្រើ) ។ បើត្រូវការស្តារជាក់ស្តែង៖

0. **បើទាញពី GitHub artifact** (ឈ្មោះ File បញ្ចប់ដោយ `.enc`) ត្រូវស្រាយសោជាមុន៖
   ```
   ZOE_BACKUP_PASSPHRASE=... node crypt.js open backup-file.json.gz.enc backup-file.json.gz
   ```
   (លើ Windows PowerShell ៖ `$env:ZOE_BACKUP_PASSPHRASE='...'` រួចរត់ `node crypt.js open backup-file.json.gz.enc backup-file.json.gz` ដោយគ្មាន POSIX assignment នៅខាងមុខ។)
1. Unzip File Backup ដែលចង់ស្តារ (`gunzip -k backup-file.json.gz` ឬប្រើ 7-Zip លើ Windows)
2. ចូល Firebase Console → Realtime Database → ⋮ → **Import JSON** ហើយជ្រើស file ដែលបានបើក។

**សូមប្រុងប្រយ័ត្នខ្លាំង** — Import នៅ root អាចសរសេរជាន់/លុបទិន្នន័យបច្ចុប្បន្ន។ សាកល្បងលើ
Firebase project បណ្ដោះអាសន្នសិន ហើយបិទការសរសេររបស់ App មុន restore production។

**ហាង Supabase** ៖ ប្រើ CLI [`tools/supabase-migrate/`](../supabase-migrate/README.md) — dry-run មុន រួច
`--apply --replace` ទៅហាងដដែល (ឬ `--apply` ទៅហាងថ្មីទទេ)។ CLI ទទួល `.json.gz.enc` ផ្ទាល់ (`ZOE_BACKUP_PASSPHRASE`) ហើយផ្ទៀងផ្ទាត់ហាងទាំងមូលក្រោយសរសេរ។

---

## ប្រព័ន្ធសុវត្ថិភាព

Supabase app archive ទប់ការបោះពុម្ព backup ពេលមាន pending sealed source ឬ private restore authority ដែលនៅចងនឹងវដ្តធុងសំរាមបច្ចុប្បន្ន។ ទិន្នន័យ private grant/key មិនមានក្នុង ordinary app archive ទេ; ប្រើ backup កម្រិត DB ដែលសាក restore បានសម្រាប់ស្ថានភាពនេះ។ Firebase whole-database backup រក្សា private authority roots ដដែល; កុំលុប marker ដើម្បីបង្ខំ export/import។

ការផ្ទេរ business data ត្រូវធ្វើក្នុង maintenance window ផ្ដាច់មុខ ដោយបញ្ឈប់ និង drain client/issuer writes ជាមុន តាម [ការកំណត់ ZTO](../../docs/zoew/ZTO-SETUP-KH.md)។ Preflight ជាការត្រួតពិនិត្យ snapshot; វាមិនមែនជា lock ទប់ការសរសេរឆ្លងបាច់ទេ។

- សំណើ Firebase/OAuth និង Supabase មិនតាម HTTP redirect ទេ ដើម្បីមិនផ្ញើសោ ឬ request body ទៅគោលដៅផ្សេង។ ប្រើ URL គោលដៅត្រឹមត្រូវដោយផ្ទាល់។

- **Service-account key ជា credential ពិត** — `config.json` · `secrets/` និង
  `backups/` ស្ថិតក្នុង `.gitignore`។ ⛔ កុំ commit វា។
- **Secret key របស់ Supabase មានសិទ្ធិពេញលើគ្រប់ហាង** (Supabase គ្មានសោអានតែម្យ៉ាង) ➜ បង្កើតសោដាច់សម្រាប់ backup ដើម្បីលុបវាបានដោយមិនប៉ះ
  Edge Function · វាផ្ញើតែក្នុង header `apikey` លើ HTTPS · មិនដែលបោះពុម្ព · មិនសរសេរចូល backup ឬ config (ផ្ទុកតែផ្លូវ `secretKeyPath`)។
- **RPC export ជា service_role តែប៉ុណ្ណោះ** ៖ anon/authenticated ហៅ `zoe_admin_tenants` · `zoe_admin_export` មិនបាន ➜ ហាងមួយមិនអាចទាញទិន្នន័យហាងផ្សេង។
- **ការសរសេរជា atomic** — សរសេរទៅ `.partial` រួច `renameSync()` ចូលកន្លែង ➜
  ការរត់ដែលដាច់ពាក់កណ្តាល **មិនបន្សល់ `.json.gz` កាត់ខ្លី** ដែលមើលទៅដូច
  backup ល្អទេ។
- **Timeout និង retry** សម្រាប់បណ្តាញដែលដាច់បណ្តោះអាសន្ន។
- **Lock** ការពារ process ពីររត់ជាន់គ្នា។
- **គ្មាន third-party dependency** ➜ ផ្ទៃវាយប្រហារតូចបំផុត។
- **Artifact អ៊ិនគ្រីបជានិច្ច** — `crypt.js` ប្រើ AES-256-GCM ជាមួយកូនសោដេរីវេ
  តាម scrypt។ ការកែ ១ byte ឬពាក្យសម្ងាត់ខុស ➜ **ស្រាយមិនបាន** (មិនមែនចេញ
  ទិន្នន័យខូចទេ)។ ការអ៊ិនគ្រីប **ផ្ទៀងផ្ទាត់ដោយស្រាយត្រឡប់វិញ** មុនសរសេរ ➜
  backup ដែលបើកមិនរួច មិនអាចកើតឡើងស្ងាត់ៗបានទេ។
- **Repo `Zoe-System` ជាសាធារណៈ** ➜ artifact `.enc` របស់ workflow អ្នកមានគណនី GitHub ណាក៏ទាញបាន ➜ សុវត្ថិភាពទិន្នន័យពឹងលើ
  `ZOE_BACKUP_PASSPHRASE` តែមួយ ៖ ប្រើពាក្យសម្ងាត់ **ចៃដន្យ ≥ ៣២ តួ** (ពីកម្មវិធីគ្រប់គ្រងពាក្យសម្ងាត់ មិនមែនឃ្លាដែលទាយបាន) ឬរត់ workflow
  នេះក្នុង repo **ឯកជន** ដាច់ដោយឡែក។
- **plaintext ត្រូវលុបមុន upload** ហើយ workflow មានជំហានផ្ទៀងផ្ទាត់ដាច់ដោយឡែក
  ដែល **ធ្លាក់** បើនៅសល់ `.json.gz` ណាមួយ។
- **សោ Service Account មិនដែលចុះលើ checkout** — `ci-config.js` បដិសេធផ្លូវ
  ណាមួយក្នុង repo ហើយ workflow លុបសោចោល **ទោះជុំនោះធ្លាក់ក៏ដោយ** (`if: always()`)។
- **សិទ្ធិ Token របស់ workflow ត្រឹម `contents: read`**។
- **សូមប្រើសោអានតែម្យ៉ាង** (`Firebase Realtime Database Viewer`) សម្រាប់ backup —
  សោដែលសរសេរបាន គឺជាហានិភ័យដែលមិនចាំបាច់។

ត្រា server `restorePublication` និង `ztoTerminalDecision` ត្រូវរក្សាទុកទោះបាន release claim រួច។ Ordinary archive/import បដិសេធ source ដែលមានត្រាទាំងនេះ; ប្រើ DB-level recovery ដែលរក្សា private authority និង drain ប្រតិបត្តិការមុន rollback។ Decision ជាការហាមស្តារ មិនមែនត្រាម៉ោង Sign/Return ថ្មីទេ។

---

## អាជ្ញាប័ណ្ណ

**កម្មសិទ្ធិឯកជន** — រក្សាសិទ្ធិគ្រប់យ៉ាង © 2026 **ហ៊ុន ម៉េង ស្រូយ (MENGSROY HEN)**។

ផ្នែកមួយនៃ Zoe-System សម្រាប់ប្រើក្នុងអាជីវកម្មរបស់ម្ចាស់ប៉ុណ្ណោះ។ ឧបករណ៍នេះ
មិនត្រូវការ Activation Key ទេ ព្រោះវាមិនមែនជា App របស់អតិថិជន។

⛔ **អត្ថបទអាជ្ញាប័ណ្ណពេញលេញជាឯកសារគ្រប់គ្រង** — សេចក្តីសង្ខេបខាងលើមិន
ជំនួសវាទេ ៖

| ឯកសារ | ខ្លឹមសារ |
|---|---|
| **[`LICENSE`](../../LICENSE)** | កម្មសិទ្ធិលើ source code · ការហាមឃាត់ · ការចូលរួមរបស់អ្នកអភិវឌ្ឍ · ច្បាប់គ្រប់គ្រង |
| **[`NOTICE`](../../NOTICE)** | attribution របស់កូដភាគីទីបីដែល ship (Apache-2.0 · MIT) |
