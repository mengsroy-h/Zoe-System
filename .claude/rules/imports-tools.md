---
paths:
  - "tools/zto-import/**"
  - "tools/firebase-backup/**"
  - "tools/firebase-provision/**"
  - "tools/supabase-migrate/**"
  - "ZoeW/netlify.toml"
  - "ZoeKeyGen/netlify.toml"
  - "ZoeW/{package.json,package-lock.json,tsconfig*.json,eslint.config.mjs,vite.config.mts}"
  - "ZoeW/src/features/{sheet-*,customer-table*,config,config-form,lookup-store,config-qr,export,lookup-config}.ts"
  - "ZoeW/src/services/{lookup-mode,setup-lookup}.ts"
  - "ZoeW/src/app/components/sheet/**"
  - "ZoeW/src/app/components/modals/SheetImportModal.tsx"
  - "ZoeW/src/app/behaviors/sheet-drop.ts"
  - ".github/workflows/backup.yml"
  - "tools/audit-tools/zto-import/**"
---

# Excel and Sheet import, Setup Link, Netlify, backup and provisioning tools

> One area of [CLAUDE.md](../../CLAUDE.md): the rules for every task live there, and its map says when to read this file.

## Rule ➜ tool that locks it

| Area | Short rule | Tool |
|---|---|---|
| **New Firebase project tool** | One project per customer · sign-up disabled **and measured** by a real sign-up attempt · Auth settings and rules read back · ⛔ never silently adopt (`--adopt`) or reset passwords (`--reset`) · `pendingProject` recorded before creation · step ceilings · passwords never in files · email ↔ `siteCodeFromEmail()` · Setup Link ↔ `decodeSetupPayload()` · `firebase-tools` pinned · the restore policy (`restore-policy`) is written only with the read ETag as `if-match` (another writer ➜ nothing written) at epoch + 1, scope = the Database origin, then read back and logged in the project state · `new` asks its mode (`--restore-mode`) before anything is created and writes only when the Database holds none ⛔ never over an existing one · `verify` reports a missing policy, or one the App refuses (scope · branch · shape), and writes nothing · measured with real `firebase-tools` over HTTPS | `firebase-provision-test` |
| **Netlify config** | ⛔ No root `netlify.toml` (read by both sites) · CSP · `functions` · headers match what the app ships | `netlify-config-scope-test` |
| **Netlify Base directory** | «Accepted by design» (Netlify UI only) | 📝 |
| **Excel import to Sheet** | PIN is the gate · simple requests · secrets encrypted · leading zeros kept (`raw` only for text) · «បន្ថែមថ្មី + កែអ្វីដែលប្រែ» refuses a file whose DOD · COD · Phone column is «— មិនប្រើ —» (`SHEET_IMPORT_VALUE_FIELDS`) and the writer keeps existing values of unmapped columns (`keptFields_()`) · a request that may have reached the script (timeout · network drop) reports an unknown outcome (`outcomeUnknown`: the table is dropped and pulled again) ⛔ never ❌ · a late `prepare` reply or file read never overwrites a newer file (generation counters) and a failed read clears the previous file | `sheet-import-test` · `tools/audit-tools/zoew/tests/sheet-lookup-freshness.test.ts` · `tools/audit-tools/zto-import/test.js` |
| **Apps Script ↔ simple requests** | Lookup path too — no custom header, no PIN for it | `lookup-prefetch-test` |
| **`zto-import` · Apps Script** | `SCRIPT_VERSION` rises on every response from one exit point · the reader cache (`CACHE_TTL_SECONDS`) stays 10–60 s (owner decision: an import made outside ZoeW reaches other devices within a minute; a `fresh=1` read rewrites the shared cache) · reader: `API_KEY` trimmed · no `Customers` tab ➜ an `error` answer ⛔ never `found:false` · money text parsed like the writer (`toMoney`) · a phone holding no digit answers empty (a `-` placeholder must not auto-save) · writer `LOCK_WAIT_MS` + 5 s ≤ ZoeW `SHEET_IMPORT_TIMEOUT_MS` (`tools/audit-tools/zto-import/test.js` reads it from the source or the measure tree's `ZoeW/app.js`, never silently) · the writer reports `written` and a failed mapping save after a write is non-fatal · reader `SCRIPT_VERSION` = ZoeW `SHEET_SCRIPT_VERSION_EXPECTED` · Watch: oldest file first, non-spreadsheets moved to Failed, a failed move never stops the run, a title row never wins over a header row holding value columns · the web page reads CSV/TSV as text | `google-sheets-cache-test` · `health-check-test` · `tools/audit-tools/zto-import/test.js` |

## Excel import · `zto-import` · Export · Setup Link · Backup

- Replace grows the grid and writes new data before clearing extra rows; rejected writes never delete (`tools/audit-tools/zto-import/test.js`).
- The dialog opens only via `requestPinBeforeConfig(openSheetImportModal, 'sheetImport')` ⛔ not in `ACTION_ALLOWLIST`.
- Salts never change: `zoew_sheet_import_secret_v1` · `zoeadmin_pin_verify_v2` · `zoeadmin_lookup_api_secret_v1` ·
  `LICENSE_APP_CODE` = `'ZOE'` (inside signatures `payload.a`, a Firebase path and key `zoe_license_activation_` + code ➜
  changing it breaks every Key; `license-app-code-test`).
- Wrong PIN ➜ setup form, never delete the record; logout ➜ `clearSheetImportSession()` keeps the encrypted connection.
- `sheetImportReadOptions(bytes)`: `raw: true` only for non-containers (ZIP `50 4b` · OLE `d0 cf 11 e0`, by bytes)
  ⛔ never for `.xlsx`.
- A file dropped anywhere on the import window goes through the same action as the file button; drags without `Files` stay native, and before the connection step nothing is read
  ⛔ never tell «left the window» from `relatedTarget` (Safari leaves it empty): compare with the last entered element. Reader failures are shown as Khmer reasons (`sheet-import-drop.test.tsx`).
- SheetJS is vendored (`ZoeW/public/vendor/xlsx.full.min.js`) ⛔ no CDN ⛔ no plaintext `IMPORT_PASSWORD` in storage.
- `tools/zto-import/` (standalone, writes) and `tools/zto-import/google-sheets-api/` (bound, reads) are separate projects with separate
  `CacheService`; `Code.gs` fails closed without ScriptProperty `API_KEY`.
- Folder imports persist a destination-scoped file intent before effects. Pending, unknown or corrupt receipts never replay; completed imports retry movement only. Retire completed markers only after confirmed movement away, and preserve unresolved evidence. Modification time, script versions and elapsed time cannot authorize another import. Guard: `tools/audit-tools/zto-import/test.js`.
- PDF export uses browser print-to-PDF ⛔ no jsPDF (can't shape Khmer).
- Phones and barcodes are TEXT: `XLSX.writeFile(..., { bookSST: true })` + `forceExportTextCells()`
  (`EXPORT_TEXT_COLUMN_INDEXES = [1, 2]`); check the emitted XML.
- `csvSafeText()` prefixes `'` to `=` `+` `-` `@` ⛔ never on all of `csvEscape` (`sheetsText()` starts with `=` on purpose).
- Setup Link: `applySetupLinkFromUrl()` goes through the PIN gate, no auto-save (destination card `configPendingLink` +
  one tap ⛔ never auto-save a URL link — it can come from anyone); in-modal QR/image/paste save at once via
  `connectSetupPayload()` (a rejected config ➜ not saved, manual section opens); ZoeKeyGen emits the payload in the fragment
  (`#setup=` ➜ never in server logs, `Referer` or Service Worker requests) and ZoeW reads `#setup=` first, still accepts `?setup=`
  (provisioning tool · printed QR) and removes both via `history.replaceState`; a link opened in a tab that already runs ZoeW changes only the fragment ➜ the same read runs on `hashchange` (`listenSetupLinkNavigation()`); a link in use (its PIN window with the digits already typed, or its server card) stays on top of the sign-in window when nobody is signed in or the session ends (`setupLinkInUse()`; the card asks the PIN again, its key died with the session), an abandoned link or another PIN flow closes (`tools/audit-tools/zoew/tests/setup-link-signed-out.test.tsx`); clearing the session's fields forgets `pinTargetAction` only while no PIN window is open (`isPinFlowPending()`).
- Signed out, the sign-in window covers ☰ ➜ it has its own way to Config on both backends (`loginConfigBtn` ➜ `drawerConfigFlow()` ➜ PIN ➜ Config above it; cancel returns to what was typed), usable while a sign-in still waits for a dead server ⛔ else a wrong or old Config locks the device out. Each action reachable from that window is listed in `SIGNED_OUT_ACTIONS` (the SDK may still hold the old user) · same test file.
  Lookup-only links require an existing shop; combined links accept Firebase/Supabase. Lookup metadata (including HTTPS URL and optional Supabase project/tenant `shop` target)
  is authenticated with AES-GCM; `keyEnc` (`v: 2`, AAD prefix `zoe-setup-lookup-v2`) uses PBKDF2-SHA256 and a separately delivered
  cryptographically random 16-character Crockford code (80 bits, `XXXX-XXXX-XXXX-XXXX`; `lookupSetupCodeText()` in both apps
  normalizes case · spaces · hyphens and Unicode dashes · invisible format characters · Khmer digits ០–៩ · O/I/L) ⛔ never a short numeric code (an offline guess of a leaked Link) · `v: 1` is refused.
  Wrong code/cancel/session change writes nothing. Re-encrypt Header under the PIN `lookupSecretKey`, bind to
  `shopScope()` (untargeted Supabase links bind once tenant is known; targeted links keep their authenticated tenant and reject project mismatches), clear customer/ZTO caches and refresh shop UI. Never persist or
  report plaintext Header/code; seller logout clears them. A lookup URL never carries a secret-named query parameter (`lookupSetupSecretName()`,
  byte-identical in both apps: long words anywhere in the name — `token` · `secret` · `password` · `apikey` · … —, short words only as a whole
  part of it — `key` · `pin` · `auth` · …; the ZoeKeyGen alert and README list its words; both apps' `lookupSetupMetadata()` refuse it, and so
  does ZoeW's lookup dialog (`lookupUrlSecretParams()` ➜ put the secret in the encrypted Header); the Sentry redactor hides every such
  name in strings (`SECRET_PARAM_INFIX_RE` + `SECRET_PARAM_PATTERN` ⊇ its words, `secret-hygiene` derives them from the function) · an
  Apps Script `key=` is moved by ZoeKeyGen into the code-sealed secret (`secretParam: 'key'`, part of the AAD ➜ an App that does not know it
  fails closed) · ZoeKeyGen removes the key from its URL field only after a successful
  generation (the field still holding the URL it read; logout and the session lock scrub it too) · an Apps Script lookup without a non-empty
  `key` is refused with its own alert, and one with `key` plus a Header name or secret too (ZoeW never sends a Header to Apps Script).
  ZoeW keeps an Apps Script `key` only encrypted under the PIN key like the Header (owner decision): `urlKeyEnc`, with the stored and shown URL
  without it — Setup Link · the lookup dialog (a pasted `&key=…` is split off by `lookupUrlSplitKey()`; a keyless Apps Script URL keeps the
  stored key; another API drops it) ·
  every request attaches it when sent (`lookupKeyedUrl()` ➜ `lookupUrlWithKey()`: scan lookup · customer table · 🧪 test), percent-encoded completely
  (`'()*!~` included ⛔ never a raw «'»: the redactor ends a query value there and the rest of the key reached Sentry) · locked PIN
  (`lookupSecretLocked()`, Header or URL key) ➜ the scan asks for the PIN and the table is not pulled ⛔ never a request without its key.
  ZoeKeyGen's session lock wipes the code together with the Link and QR it seals (a Link without its code opens nothing).
  Guards: `tools/audit-tools/zoew/tests/setup-lookup.test.tsx` · `tools/audit-tools/zoew/tests/apps-script-key-encrypted.test.tsx` · `tools/audit-tools/zoew/tests/apps-script-key-redaction.test.ts` · `tools/audit-tools/zoew/tests/setup-link-hashchange.test.tsx` ·
  `setup-link-browser-test` (open tab) · `setup-link-roundtrip-test` (README form) · `secret-hygiene` · `lookup-config-secret-test` · `keygen-session-security-test`.
- `tools/firebase-backup/`: Node.js 18+ CLI, no dependencies; `config.json` · `secrets/` · `backups/` gitignored ⛔ never commit
  service-account keys; `.partial` ➜ `renameSync()`; runs by hand/Task Scheduler and via `backup.yml` (cron `0 19 * * *`):
  `ci-config.js` ➜ `backup.js` ➜ `crypt.js seal` (AES-256-GCM via scrypt) ⛔ artifacts never hold plaintext (seal deletes
  `.json.gz`, verification fails before upload, decrypt-verify before writing) ⛔ keys never in the checkout (`if: always()`
  cleanup, `contents: read`) · `ZOE_BACKUP_TARGETS` array (separate folders; customer keys with role
  `Firebase Realtime Database Viewer`; artifact quota = round size × `ZOE_BACKUP_RETENTION_DAYS`) · `continue-on-error`
  on pulls and a final failing step **after** upload ⛔ never move it up · GitHub pauses schedules after 60 quiet days
  (📝-type: check Actions first).

## ⛔ Netlify: 2 sites, one repo

- Base directory per site: «Accepted by design»; "base directory does not exist" ➜ check its case in the Netlify UI first.
- ⛔ No root `netlify.toml` and no `base` key anywhere.
- Config matches what each app ships (derived): `.wasm` ➜ `'wasm-unsafe-eval'` + `Content-Type = "application/wasm"` ·
  `netlify/functions/*.{js,cjs,mjs}` ➜ `functions = ` to a real dir · `script.google.com` in `connect-src` when used · reverse:
  apps without them aren't forced.
- Every config production reads has a checker reading it. ⛔ Bot-proposed fixes get the same scrutiny: verify the claimed
  cause with `grep` (`netlify-config-scope-test.js`).

## Directories

- `tools/audit-tools/` (catalog: [`tools/audit-tools/README.md`](../../tools/audit-tools/README.md) section 6 ⛔ don't copy counts) ·
  `tools/zto-import/` (Apps Script) · `tools/zto-cookie-sync-windows/` · `tools/firebase-provision/` (new customer project ·
  rules to all customers · [`README-KH.md`](../../tools/firebase-provision/README-KH.md)) · `tools/firebase-backup/` · `supabase/`
  (migrations · Edge Functions · rules generator; not Netlify) · `tools/money-check-windows/` (money check on Windows) ·
  `tools/supabase-migrate/` (optional Firebase ➜ Supabase move per customer) · `tools/actions-runners/` (self-hosted runner kit ·
  [`docs/SELF-HOSTED-RUNNERS.md`](../../docs/SELF-HOSTED-RUNNERS.md)) · `.github/workflows/` (`audit.yml` · `backup.yml` · `android-release.yml` ·
  `android-shell-check.yml` · `android-build-check.yml` · `f03-native-diagnostic.yml` · `opencode.yml` · `registration-auth.yml`; repo variable `ZOE_RUNNER_MODE` = `github` ➜ GitHub-hosted runners; anything else ➜ self-hosted labels
  `wsl-zoe-audit` · `windows-zoe-android` while the repo is private; a public repo requires `github`, otherwise a `ci-config` preflight fails
  instead of skipping silently (no false-green CI evidence) · `backup.yml`, `opencode.yml`
  and `registration-auth.yml` always run on `ubuntu-latest`).
