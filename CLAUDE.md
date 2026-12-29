# Zoe-System — rules for Claude sessions

## Start here

- **Architecture:** ZoeW renders React state; features call domain operations through the `fb` adapter. Device Config selects Firebase **or** Supabase. There is no automatic dual-write. ZoeKeyGen is a separate administration app. The production action boundary is `ACTION_REGISTRY`; `core/runtime.ts` supplies the audit mirror.
- **Recovery:** retryable SDK updater callbacks are speculative, never commit proof. Capture operation identity and Reset epoch before effects; preserve unknown outcomes as durable pending evidence. Pickup additions require a proven committed history transition or proven prior membership. Never infer money reversal from missing history or release a registry claim before proven compensation.
- **Authority:** committed backend records and operation receipts decide outcomes. Browser journals preserve unfinished intent; listener snapshots supply views. A local queue entry cannot prove completion. Supabase uses tenant-scoped RPC/RLS; Firebase isolates customers by project. Recovery must retain the original session and inspect current server evidence before replay or compensation.
- **Business invariants:** preserve barcode identity across history, trash and the registry. Delete retains value; Remove reverses the counted barcode once; Restore reverses the proven deduction once. Local Close does not establish upstream Sign. Unknown evidence stays unresolved. Consult the scenario table below and the restore policy in `.claude/rules/money.md` before changing either.
- **Working order:** verify branch, SHA and dirty files; inspect related current work; reproduce the failure; add a failing behavioral regression; make the smallest correction; rerun affected checks and document limits. Never replace a user's uncommitted work.
- **Commands:** install with `npm ci --prefix ZoeW` on the CI toolchain (Node 24 and its npm 11: npm 10 rejects the lockfile overrides; Node 22 skips the `worker_threads.locks` tests); use `npm --prefix ZoeW run typecheck`, `npm --prefix ZoeW run lint` and focused Vitest paths. Generate the audit measurement tree before extraction/browser checkers; [Runbook](#-runbook) defines environment, strict flags and publication conditions.
- **Boundaries:** this document supplies no authority to publish, deploy, change production data, disclose credentials or invoke real ZTO mutations. Resolve authorization from the active request. Preserve the locked gesture and ZTO constraints below.
- **Evidence:** label unrun, simulated and blocked checks accurately. A successful mock or an older CI revision cannot establish current backend/device behavior. Keep findings, rollout prerequisites and unresolved business decisions in [HISTORY](docs/HISTORY.md).

> Written for **Claude**. English by owner request; **everything else stays Khmer** (rule 7).
> ⛔ **This file and `.claude/rules/*.md` hold only rules and prohibitions.** Bug history, measured numbers, versions and dates live in
> [`docs/HISTORY.md`](docs/HISTORY.md) (React era · pending user verification at the top) and
> [`docs/HISTORY-ARCHIVE.md`](docs/HISTORY-ARCHIVE.md) (older releases, including archived React rounds). Want the *why* of a rule? `rg` its tool name
> there (index at the end of `docs/HISTORY.md`). `doc-scope-test` fails on any version number or date outside the version
> table below. A rule states a required constraint; its tool column names related guards, not proof of complete coverage.
> Open violations and unmeasured cases belong in the pending section of `docs/HISTORY.md`; documentation alone never marks them fixed.

## ⛔ The one lesson

**Writing a lesson down is not enforcing it.** Bug found ➜ **build the tool first** ➜ prove it fails on the pre-fix tree
➜ only then fix the code. Rules with a tool are short because **the tool is the memory**; rules marked 📝 have no tool —
only this text protects them.

## 🗺️ Map

> `CLAUDE.md` holds what every task needs. Each file of `.claude/rules/` holds one area and loads by itself when a file matching its `paths` is
> opened with the Read, Edit or Write tool. ⛔ A shell read or edit (`sed` · `grep` · a script) may not load it ➜ **open the rule file of the area
> yourself before touching it.** Find a rule, table row or section by name: `rg -n '<name>' CLAUDE.md .claude/rules`.

| Rule file | Read before touching |
|---|---|
| [`checkers.md`](.claude/rules/checkers.md) | writing, changing, running or trusting any checker, test or workflow |
| [`money.md`](.claude/rules/money.md) | money, parcel rows, trash, restore, prices, statistics or reports |
| [`pickup-cleanup.md`](.claude/rules/pickup-cleanup.md) | pickup counts, Reset, the 2-hour/8-day cleanup, trash purge, the barcode registry or their journals |
| [`writes-recovery.md`](.claude/rules/writes-recovery.md) | any database write, transaction, journal, receipt, late reply or retry |
| [`network.md`](.claude/rules/network.md) | connection state, listeners, fetch, the Service Worker, the clock or 🩺 |
| [`backend-supabase.md`](.claude/rules/backend-supabase.md) | SQL, Edge Functions, RTDB rules, the Supabase adapter or backend tools |
| [`security-license.md`](.claude/rules/security-license.md) | secrets, HTML sinks, CSP, error reports, License, the PIN, the app lock or ZoeKeyGen |
| [`zto.md`](.claude/rules/zto.md) | the ZTO Function, Palm login or Cookie, lists, verdicts, auto-close, returns or parcel origin (locked zone) |
| [`zto-palm-sign.md`](.claude/rules/zto-palm-sign.md) | the Sign dialog, its camera and photos, the dispatch/receipt calls or the Sign queue |
| [`ui.md`](.claude/rules/ui.md) | a component, modal, list, toast, theme or stylesheet |
| [`gestures-keyboard.md`](.claude/rules/gestures-keyboard.md) | any gesture, panel motion, scroll, bar hiding, safe area or on-screen keyboard code |
| [`scanning.md`](.claude/rules/scanning.md) | the camera, hardware scanner, scan dialog, scan queue, customer table or label printer |
| [`android-push.md`](.claude/rules/android-push.md) | Android, native plugins, 🔔, Push or the release workflow |
| [`imports-tools.md`](.claude/rules/imports-tools.md) | imports, Apps Script, Setup Links, Netlify config, backup or provisioning |
| [`docs/HISTORY.md`](docs/HISTORY.md) «📌» | the user asks "what should I test?" · open findings |

Each rule file starts with its **rule ➜ tool** table: **📝 = no tool** ➜ build a tool before touching that area. **3** 📝 rows remain in these tables —
all intentional acceptances (`doc-scope-test` part 6 locks the count). Existing guard names do not establish that every operation, retry or session
transition has a scenario; inspect those scenarios before claiming coverage.

Start with the current request, verified checkout and pending items. Session-specific permissions and restrictions in old history
are evidence about that session; resolve today's authorization from the active conversation before publishing or contacting live services.

---

## 🛑 Warnings for every audit round

1. **`run-all.sh` green ≠ no bugs.** Green proves only that *measured* bugs didn't return. The same bug returning through
   several doors = broken **structure**: count **identities** (sets) instead of **numbers**. Always ask "does this number
   have an identity?"
2. **Bugs live in gaps tools don't watch**: stubs accepting everything (fake SDK never rejects like real rules) · states
   never entered (ledger smaller than the delta · stale local view · a `fetch` that **hangs** · a promise resolving
   **after** the ceiling) · seams between two files (writer locked, reader locked, nobody checks they agree).
3. **Ask "what is *not yet* measured?"**, not "which checker is red?". Methods: fake SDK in **real-rules reject mode** ·
   dependencies in new failure modes (hang · slow success · absent) · fuzz outside the default seed range:
   `FUZZ_RUN0=100 FUZZ_RUNS=14 FUZZ_OPS=50 node tools/audit-tools/revenue-fuzz-test.js` (deeper runs find **new** classes;
   they don't protect old ones) · compare sibling paths (two apps · two backends) on their **failure modes**, not their
   shape · `grep` every caller of a shared resource · surfaces added *after* a rule (re-derive its scope from code) · a
   queue walked in the same order every round starves its tail · a test ceiling must be tighter than the backup door's
   ceiling, or a mutation of the main door survives.
4. **Review deleted lines in every fix**: `git diff "$BASE_REF" -- ZoeW/src ZoeW/public ZoeKeyGen | grep '^-'` — **an
   unexplained deletion is a regression** (step 1 of 6 of the impact verification, Runbook step 3).
5. **Don't change verified areas on suspicion** (Forbidden zone). **Measurement is evidence, reading code is not.**

---

## What the system is

**Two PWAs**, separate Netlify sites: **ZoeW** = **React + TypeScript + Vite** (build step); **ZoeKeyGen** = vanilla JS.

| App | Role | Current version | Sentry tag |
|---|---|---|---|
| **ZoeW** | Business app — parcels, COD/DOD, Locker positions, stats, Export, Excel import · also an **Android app** (Capacitor) · backend **Firebase or Supabase** per Config | `2.50.328` (`zoew-v592`) | `zoew` |
| **ZoeKeyGen** | Seller tool — create/Revoke/Extend Activation Keys, Setup Link/QR · tab "🏪 ហាង" (Supabase shops · invite codes · password-reset codes · devices per shop) · **separate Firebase project** | `2.25.6` (`zoekeygen-v178`) | `zoekeygen` |

- ZoeW code lives in `ZoeW/src/**` (the single hand-edited source; same function names and storage keys as vanilla ZoeW)
  and builds to `ZoeW/dist/`. Where this file says `ZoeW/app.js` · `index.html` · `sw.js`, the code is `src/**` · JSX ·
  `src/sw/sw.ts`. Docs: [`docs/zoew/ARCHITECTURE.md`](docs/zoew/ARCHITECTURE.md) ·
  [`docs/zoew/DEVELOPMENT.md`](docs/zoew/DEVELOPMENT.md).
- 🔬 Checkers read the **audit build**, not the source checkout: `bash tools/audit-tools/run-all.sh` builds `ZoeW/dist-audit/measure-root`
  first (`.claude/rules/checkers.md`). "Code not found" on the source checkout is that mistake, not an app bug.
- 📱 **Android** is the same web bundle in a Capacitor shell (`.claude/rules/android-push.md`); web and iOS never load native code.
- ⛔ React is in production (`git cat-file -e origin/main:ZoeW/src/main.tsx`). Real iPhone + Android testing
  ([`docs/zoew/DEVELOPMENT.md`](docs/zoew/DEVELOPMENT.md) «Deploy preview · ឧបករណ៍ពិត · ការថយក្រោយ») can't be done on this machine.
- ⚛️ **React 100%**: React is the single DOM owner ➜ feature code (`src/core` · `domain` · `features` · `services` · `ui` ·
  `platform`) writes **state/refs only**; `src/app/**` writes DOM only through exits (`refs.ts` · `DocumentEffects`).
- **No roles in the business app** — every signed-in user (`auth != null`) has the same rights. ZoeKeyGen's `admin` role
  lives in its own License Project.
- 🏪 **Two backends per device Config** (`.claude/rules/backend-supabase.md`): Firebase ➜ one project per customer · Supabase ➜ one
  project, many shops (`tenant_id` + RLS). Both stay supported customer choices; feature code never branches on the backend. ⛔ RTDB rules
  are the single source of both: edit `firebase-database.rules.json`, then run `node supabase/scripts/generate-rules-sql.mjs`.
- Other dirs: `tools/audit-tools/` (catalog: [`tools/audit-tools/README.md`](tools/audit-tools/README.md) section 6 ⛔ don't copy counts) ·
  `tools/zto-import/` (Apps Script) · `tools/zto-cookie-sync-windows/` · `tools/firebase-provision/` (new customer project ·
  rules to all customers · [`README-KH.md`](tools/firebase-provision/README-KH.md)) · `tools/firebase-backup/` · `supabase/`
  (migrations · Edge Functions · rules generator; not Netlify) · `tools/money-check-windows/` (money check on Windows) ·
  `tools/supabase-migrate/` (optional Firebase ➜ Supabase move per customer) · `tools/actions-runners/` (self-hosted runner kit ·
  [`docs/SELF-HOSTED-RUNNERS.md`](docs/SELF-HOSTED-RUNNERS.md)) · `.github/workflows/` (`audit.yml` · `backup.yml` · `android-release.yml` ·
  `android-shell-check.yml` · `android-build-check.yml` · `f03-native-diagnostic.yml` · `opencode.yml` · `registration-auth.yml`; repo variable `ZOE_RUNNER_MODE` = `github` ➜ GitHub-hosted runners; anything else ➜ self-hosted labels
  `wsl-zoe-audit` · `windows-zoe-android` while the repo is private; a public repo requires `github`, otherwise a `ci-config` preflight fails
  instead of skipping silently (no false-green CI evidence) · `backup.yml`, `opencode.yml`
  and `registration-auth.yml` always run on `ubuntu-latest`).

---

## ⛔ Non-negotiable rules

1. **Real customers and real money (COD/DOD).** Never merge to `main` without an explicit user request; propose the merge only after
   **two consecutive clean verification rounds** on one unchanged head (whole diff reread as if wrong · money and barcode flows on both backends · every CI
   job green); any fix restarts the count (owner rule). Each PR lands on `main` as **one commit** (squash merge; owner request) ⛔ never rewrite, force-push or squash existing `main` history.
   Pre-launch (owner decision D1): only the owner's test data exists. A cleanup that drops a legacy data shape, an old journal
   version, a compatibility shim or an old-client path is allowed when the code becomes correct or simpler, a new guard fails on
   the old behavior, and the history entry lists the manual actions (test devices, test data, rules Publish, SQL). Unknown or
   HOLD outcomes of the **current** protocol are not legacy and stay protected. Test COD/DOD is handled exactly like real money.
2. **"Delete" vs "Remove" is a business rule, not a bug** — read "Core business rule" before touching money code.
3. **Shipped app source has no explanatory comments**: app JS/CSS, `ZoeW/src/**`, Netlify code, build configs,
   hand-maintained Gradle and shipped HTML. The enforcement scope is derived by `comments.js`/`ts-comments.js`;
   a file outside that scan is not an exemption (hand-maintained Android XML under `ZoeW/android/app/src/main` is scanned; only the exact Capacitor template comments are allowed) for new shipped code. Tests (`tools/audit-tools/zoew/tests/**` · `*/test.js`),
   `tools/audit-tools/`, development-only `tools/audit-tools/zoew/scripts/**`, third-party `vendor/`/`qrcode.js`, declaration files,
   Capacitor-generated files marked "DO NOT EDIT" and the Capacitor template text of Android resource XML and
   `proguard-rules.pro` retain their necessary comments. Keep TypeScript triple-slash
   `reference`/`amd-module`/`amd-dependency` directives. For source changes finish with
   `node tools/audit-tools/strip-comments.js` (token/declaration/compiled-output equivalence); for documentation-only work use
   its `--check` mode, which writes nothing (including in the Runbook commands). `comments.js` checks the result. ⛔ No empty `catch`
   or empty rejection handler: a failure the code goes on without calls `quietFailure(zone, e)` / `quietly(zone)`
   (`src/core/quiet.ts`: a Sentry breadcrumb, no toast, no customer data); eslint enforces it, locked files excepted. Rules and
   change history stay in their designated documents.
4. **`license-verify.js` and `error-reporting.js` are byte-identical in both apps** (`cp` + `md5sum`).
5. **Never claim git/branch/merge state without verifying** (`git rev-list --count origin/main..origin/<branch>`). Git is
   evidence, this file is not.
6. **Version only apps whose shipped behavior changed.** `APP_VERSION` identifies the app release; `CACHE_VERSION`
   identifies its matching Service Worker shell. Keep the app/manifest/HTML values aligned through their real source
   and build paths. `version-bump-scope.js` enforces both versions against the verified base; neither a cache-only
   bump nor a version-only app edit substitutes for a real change. See rule 8 for the release obligation.
7. **Language.** `CLAUDE.md` is English. **Everything else is Khmer**: chat replies · commit messages · PR titles/bodies ·
   other docs · user-facing app text. Code identifiers English. ⛔ **No Thai script (U+0E00–U+0E7F)** anywhere in repo
   text, not even examples (third-party `vendor/` and `*.min.js` excepted). ⛔ Number ranges in app text never mix Khmer and Latin digits. ⛔ In-app text (`index.html` ·
   `guide.html` · messages · release notes in `announcements.json`) describes **current behavior in present tense** —
   never compares with old versions and never mentions removed things (real data status like "this parcel is no longer in
   the system" is fine). Guard: `doc-scope-test`.
8. **A shipped app change bumps `APP_VERSION`** (PATCH for fixes) **and its `CACHE_VERSION`** (which apps: rule 6)
   and adds that release to `docs/HISTORY.md` part 1 in the same commit with the required manual actions. The core-table
   Versions row defines shipped scope, including native Android and build dependencies. Documentation, tests,
   `tools/audit-tools/` and server-only changes do not force a client release; record such work in history part 2.
9. **README files describe **usage only**.** Every README has **5** sections in order:
   **កំណែ · មុខងារ · របៀបប្រើប្រាស់ · ប្រព័ន្ធសុវត្ថិភាព · អាជ្ញាប័ណ្ណ**. ⛔ No bug history or per-version notes. Never copy
   assertion counts into a README. Checked every round: root · `ZoeW/` · `ZoeKeyGen/` · `tools/audit-tools/` ·
   `tools/zto-cookie-sync-windows/` (and `README-ANDROID-KH.md`) · `tools/firebase-provision/` · `tools/money-check-windows/` ·
   `tools/supabase-migrate/` · `tools/firebase-backup/` · `tools/zto-import/` (and `google-sheets-api/`) · `supabase/` ·
   plus two usage docs without the 5 sections (content rules apply): [`docs/zoew/ZTO-SETUP-KH.md`](docs/zoew/ZTO-SETUP-KH.md) ·
   [`docs/SELF-HOSTED-RUNNERS.md`](docs/SELF-HOSTED-RUNNERS.md) (in root `docs/`; the root `docs/` exception covers only the two
   history files) — the README list is derived from real dirs. A stale README is a wrong
   document. ⛔⛔ **Scope is every `*.md` file in the repo**: bug history lives only in `docs/HISTORY.md` and
   `docs/HISTORY-ARCHIVE.md` — `HISTORY.md` = React era (all new entries) · `HISTORY-ARCHIVE.md` = vanilla era + React
   migration + history moved out of `HISTORY.md` (read; new entries never go there) · no third history file. Exceptions:
   root `docs/` (history files), `CLAUDE.md` and `.claude/rules/`
   (rules only — rule 12). ⛔ `docs/zoew/` is not an exception. Usage docs describe current operation, not bug-version
   narratives or dated requests/measurements. Current-version tables and installation requirements must match their real sources.
   File lists are derived from real dirs. Guard: `doc-scope-test.js`.
10. **Firebase rules don't deploy automatically.** Every new path gets its rule in the same commit, and **tell the user to
    paste it in Firebase Console ➜ Publish**. Files: `firebase-database.rules.json` (Business source; Publish its artifact `firebase-database.rules.min.json`) ·
    `ZoeKeyGen/firebase-database.rules.json` (License). Business alternative: `tools/firebase-provision/deploy-rules.cmd`
    (still a manual action to report). License: paste. For app writes needing new rules, prepare each affected backend
    **before** merge: publish Business rules on its Firebase projects, or apply the newest Supabase `*_zoe_rules.sql`
    (merging deploys the app at once). Measure the old client's whole operation: a rejected pickup write does not prove
    that history or money writes stopped. If compatibility fails, require an owner-approved coordinated upgrade with no
    mixed-version operations; preserve unresolved journals, drain confirmed writes, and verify every affected tab/device
    before resuming business. Never force reload or clear storage to finish an upgrade. ⛔ Never pause shops through
    ZoeKeyGen for a rollout: a Key Revoke stops no database write and deletes the Activation record of every device that
    checks (staff re-enter the Key after «សង្គ្រោះ»); closing a Supabase shop signs every device out and refuses its writes
    for good.
11. **⛔ Don't touch PTR · history-panel motion · scroll smoothness without an explicit request.**
12. **`CLAUDE.md` and `.claude/rules/*.md` hold only rules and prohibitions.** `CLAUDE.md` = what every task needs (≤ the size `doc-scope-test`
    allows); a rule about one area goes to that area's rule file, whose `paths` load it when a matching file is opened ⛔ never the same rule in
    two files, never a source file outside every `paths` list. ⛔ No bug stories, "measured in x.y.z" numbers, versions or dates
    there (except the version table) — they go to `docs/HISTORY.md` (part 2 for bugs and measurements); history that is no
    longer useful moves to `docs/HISTORY-ARCHIVE.md` or is deleted. ⛔ `rg` before adding anything to the rules or
    `docs/HISTORY.md`; extend existing rules — duplicates become contradictory rules; delete duplication when you see it.
    ⛔ Other docs **reference** these rules, never copy them. A new core-table row only when the rule gets a **new guard**.
    `doc-scope-test` fails on versions/dates in the rules outside the version table and on the same ```` ``` ```` block in 2
    files (`docs/` exempt). ⛔ No duplicate writing (owner request): no 10-word phrase repeats on two lines of the rules ·
    `docs/HISTORY.md` «📌» holds only open items (≤ 80 lines and ≤ 20000 characters; a confirmed or done item is deleted · items whose behavior a later version changed merge into one current checklist ⛔ never a chain of old
    branches/PRs — git is the evidence) · one `### [X.Y.Z]` heading per version and one `A<n>` id per finding across both
    history files · part 1 newest version first · part 2 newest date first · the 🔎 index is one sorted table.

---

## Repository layout

- Create all project-owned tests, test fixtures, checker helpers and audit-only runtime code only under `tools/audit-tools/`; never add them under application or source directories, including `ZoeW/` and `ZoeKeyGen/`. ZoeW tests belong in `tools/audit-tools/zoew/tests/`, audit scripts in `tools/audit-tools/zoew/scripts/`, and audit runtime adapters in `tools/audit-tools/zoew/runtime/`. Other product tests use their own subdirectory under `tools/audit-tools/`.
- Keep application source, runtime assets, build configuration and required build/runtime scripts with their application. Build dependencies may support checks without making the application directory a home for test code.
- Keep each application README beside its source (`ZoeW/README.md` and `ZoeKeyGen/README.md`); keep other product documentation under root `docs/`, grouped by product (`docs/zoew/`). Update imports, commands, checker contracts and document links whenever files move; never overwrite an existing destination.

## ⛔ Forbidden zone — PTR · history-panel motion · scrolling

- Verified on **real iPhone and Android**. ⛔ Never "fix" on suspicion, code reading or WebKit theory. The right fix for
  snap fighting motion is **pausing snap**, never removing motion.
- Green `run-all.sh` proves only the scenarios run. Guards: `gesture-test.js` · `panel-motion-test.js` ·
  `ios-panel-glide-test.js` · `panel-snap-ownership-test.js` · `phone-search-swipe-test.js`.
- ⛔ Locked text: `tools/audit-tools/zoew/tests/forbidden-zone-lock.test.ts` pins the sha256 (LF-normalised) of `src/app/behaviors/pull-to-refresh.ts` ·
  `panel-motion.ts` · `panels.ts` · `chrome-autohide.ts` · `phone-search.ts` · `src/ui/chrome-autohide.ts` · `src/ui/page-nav.ts` ·
  `src/styles/app.css` ➜ any byte changed = red. After a change allowed above (behavior guards green, both real devices), put the new
  sha256 in `LOCK` and record the request in `docs/HISTORY.md` ⛔ never weaken, skip or delete the lock.
- Change only on a **real user report** (video or precise description). If you must: read the 5-point table in `.claude/rules/gestures-keyboard.md`,
  **measure** iOS vs Android directly, and test on **real devices of both** before merge.

## ⛔ Locked zone — ZTO list · sign sync · status

- Locked at the owner's request after two verification rounds (races · gaps · duplicates): `ZoeW/netlify/functions/zto-order-detail.mjs` · `ZoeW/netlify/functions/_shared/zto-order-detail-core.cjs` ·
  `src/features/zto-list-sync.ts` · `src/features/zto-status.ts` · `src/services/zto-shop-sweep.ts` · `src/services/zto-sweep-lane.ts` · `src/features/auto-lookup.ts` · `src/features/lookup-api.ts` ·
  `src/app/components/zto/model.ts` · `zto/ZtoListSyncBody.tsx` · `modals/ZtoListSyncModal.tsx` · `src/features/zto-palm-login.ts` ·
  `ZoeW/netlify/functions/_shared/zto-palm.js` (the `LOCK` keys are the list). `tools/audit-tools/zoew/tests/zto-lock.test.ts` pins each file's sha256 (LF-normalised) ➜ any byte changed = red.
- ⛔ Change only on an **explicit owner request** or a real owner report — never on suspicion, code reading, refactors, renames or "cleanup"
  (a shared-helper change that would touch these files needs the same request). Then: a guard that fails on the pre-change tree ➜ fix ➜
  every ZTO guard green ➜ put the new sha256 in `LOCK` and record the request and reason in `docs/HISTORY.md`.
- ⛔ Never weaken, skip or delete a ZTO guard (`zto-list-sync-test` · `zto-sync-banner-test` · `tools/audit-tools/zoew/tests/zto-signed-sync.test.tsx` ·
  `tools/audit-tools/zoew/tests/zto-lock.test.ts`) to get past the lock. Netlify env (`ZTO_LIST_SIGNED_SCAN_TYPE` · `ZTO_LIST_SCAN_TYPE` …) is configuration, not code.

## Accepted by design — don't report as bugs

- **Users can write revenue/pickup numbers directly** (these paths do not recompute and validate deltas or aggregates on a trusted server).
- **"Inspect element" protection can't be hardened** (`devtools-guard` is an obstacle, not protection) ⛔ don't try.
- **`tools/zto-import/google-sheets-api/Code.gs` is a template** — repo edits don't change the deployed script (paste into
  script.google.com and deploy a new version by hand).
- **Netlify Base directory lives in the UI**: `zoew` ➜ **`ZoeW`** · `zoekeygen` ➜ **`ZoeKeyGen`** (**case-sensitive**).
- **Clearing site data loses License `seenMax`** — grants nothing without the server (`activate()` needs
  `checkOnline().ok === true`).

⛔ The first four are intentional acceptances (three of them carry a 📝 row) — don't build tools for them unasked.

---

# 💰 Core business rule — "Delete" vs "Remove"

- **Delete (លុប)** moves a customer row and its barcodes to trash. It preserves COD, DOD, parcel count and each barcode's existing `isDeducted`; it never creates a revenue delta. Delete all follows the same policy.
- **Remove (ដក)** moves the chosen barcode to trash and deducts its COD, DOD and one parcel once if still counted; a closed barcode also leaves «យករួច» (owner decision · rules under «Pickup stats»). A successful restore adds back that deduction (and that pickup key) once; removing the restored barcode is a new deduction. Parent totals reflect only the barcodes left behind.
- `isDeducted` is the **business flag for settled money**, not proof that an interrupted write finished. Between a ledger commit and the flag flip, consult the keyed ledger event and pending journal. Restore finalization marks the event returned together with its revenue change; never increment blindly from a stale flag. The durable protocol and its guards live under **Network · Hang ≠ fail**.
- Diagnose money from fresh barcode/history/trash and ledger evidence. `isFromDeletion`, `trashReason`, labels and trash grouping describe provenance or presentation; none authorizes an extra debit or credit.

## 📋 Scenario table — single source of truth

| # | Action | Function | `trashReason` | `isFromDeletion` | `isDeducted` | **Money** | `closedAt` |
|---|---|---|---|---|---|---|---|
| 1 | Close "picked up" 1 barcode | `toggleIndividualBarcodeClose` | — | — | — | untouched | stamped on that barcode |
| 2 | Close whole parcel | `toggleCloseStatus` | — | — | — | untouched | stamped on every barcode |
| 3 | Reopen (both paths) | same | — | — | — | untouched | stamp removed |
| 4 | **Remove** 1 barcode | `removeSingleBarcode` | `remove` | `false` | **`true`** | **deducted** | kept |
| 5 | **Delete** parcel | `deleteSingleItem` | `delete` | `true` | untouched | untouched | kept |
| 6 | Delete all | `buildClearHistoryTrashItem` | `delete` | `true` | untouched | untouched | kept |
| 7 | Mode-aware pickup cleanup (rules below) | `claimAndCleanupItem('close')` | `pickup` | `true` | untouched | untouched | decider |
| 8 | hold-time cleanup (not picked up · 7 d / China 10 d / domestic never · A746) | `claimAndCleanupItem('abandon')` | `returned` | `false` | **`true`** | **deducted** | — |
| 8b | ZTO returned (core-table row «ZTO returned ➜ trash «ត្រឡប់»») | `claimAndCleanupItem('abandon', { codes })` | `returned` | `false` | **`true`** | **deducted** | — |
| 9 | **Restore** | `executeRestoreItem` | removed | removed | **reset** | **added back** if deducted | closed: now; open: removed |
| 10 | Permanent delete | `executePermanentDelete` | — | — | — | untouched | — |

**The table describes completed operations.** Pending deduction/restore follows the evidence rule above. `trashReason` never substitutes for that evidence.

---

# 📘 Runbook

## Step 0 — setup (once per session)

Verify the checkout and remote first (`git status --short --branch`, `git remote -v`, `git fetch origin main`).
Keep existing local changes intact; compare the fetched commit before updating and pin the revision under review.
Read the latest pending items in `docs/HISTORY.md` before relying on a rule as implemented.
A Linux container whose preinstalled Playwright Chromium is another revision: link it where the checkers look, as `audit.yml`
does (`/opt/pw-browsers/chromium-1194/chrome-linux` ➜ the installed `chrome-linux*` folder · `/opt/pw-browsers/chromium` ➜ its
`chrome`) ⛔ otherwise browser checkers report a missing browser (SKIP).
A container whose system Node/npm is older than the CI toolchain (`npm ci` then reports the lockfile out of sync): fetch the
Node 24 Linux tarball and its `SHASUMS256.txt` from nodejs.org into the session scratch directory, verify the checksum and
prepend its `bin` to `PATH` for every npm, Vitest and checker command ⛔ never regenerate the lockfile to satisfy an older npm.

```bash
npm ci --prefix ZoeW          # ZoeW React: vite · acorn · playwright-core · firebase (real SDK for emu/tx-disconnect · emu/app-network-e2e)
npm ci --prefix supabase      # Supabase guards: real Postgres (@embedded-postgres) · Deno of the edge runtime · pg · supabase-js · typescript
npm ci --prefix tools/firebase-provision --ignore-scripts   # real firebase-tools for firebase-provision-test
bash tools/actions-runners/prepare-audit-cache.sh fonts     # the app's real fonts for layout checkers and every screenshot sent to the user
```

If the managed host makes the default npm cache read-only, pass `--cache /tmp/zoe-audit-npm-cache` to these install commands; keep the home environment unchanged.

- `run-all.sh` builds the measure tree itself; use that tree for guards that consume generated app text/markup. One such checker:
  `M=$(ZOE_MEASURE_ONLY=1 bash tools/audit-tools/run-all.sh | tail -1)` then `(cd "$M" && node tools/audit-tools/<x>.js)`.
- ⚠️ **Never `pkill -f <pattern>`** — any pattern appearing in your own command kills your shell. Let processes finish, use
  `timeout`, or stop only an authorized standalone process whose captured identity and ownership you have verified;
  a PID or port match alone is not ownership proof.
- Emulator, strict flags, resume and lane rules: `.claude/rules/checkers.md` ⛔ read it before a local `run-all.sh` or emulator run.

⛔ The full run belongs to GitHub CI (owner request: the session has few CPUs, a local full run is slower than CI and
competes with the work). Finish the round ➜ the fast checks of Step 3 in the session ➜ **only when publication is authorized**, push ➜ wait for
`.github/workflows/audit.yml`: **parallel jobs per group: code 4 · browser 3 · postgres 1 on GitHub public, 2 · 2 · 1 on 2-CPU runners** (`RUNALL_GROUP` + `RUNALL_SHARD=k/n`, serial owned emulator scopes within each job, STRICT flags below) ➜
CI green = every job of every group green ⛔ never report a round done before every shard is green. A red shard ➜ read its log, reproduce
only that checker in the session (`RUNALL_ONLY` or the measure tree below), fix, and publish again within the authorized scope. A full local run (below)
is a fallback only when CI cannot run (outage · runner mode without runners); reproducing a red shard normally stays targeted.
An audit-only report must name its inspected commit, completed checks and missing coverage. Cite verified CI with its exact SHA;
never present stale CI or unrun checks as validation of a changed tree. Without publication permission, stop at the local result and disclose that CI on the changed tree remains unverified; this runbook grants no permission to push, open a PR, merge or deploy.

## Step 1 — read real code, try uncovered scenarios

Read real paths (`await` points · session switches · late callbacks) and try behavior. Priorities: new tool classes ·
newly shipped code (`git log`) · real user reports (Sentry, videos).

## Step 2 — rules for every test

Tests extract **real** code into `vm` or run a real browser — never a copy — and must fail on the pre-fix tree:

```bash
git fetch origin main
BASE_REF=$(git rev-parse origin/main)     # or a verified commit before your change
BASE_DIR=$(mktemp -d "${TMPDIR:-/tmp}/zoe-baseline.XXXXXX")
git archive "$BASE_REF" | tar -x -C "$BASE_DIR"
RUNALL_ONLY='<checker-name>' bash tools/audit-tools/run-all.sh "$BASE_DIR"
```

Archive the **pre-fix** tree, not `HEAD`. Replace the checker placeholder with the relevant guard; a focused run is not a full-suite verdict.
Keep the unique baseline directory until its evidence is recorded. Mutations must be real — `grep` that they landed in the real file.

## Step 3 — before commit

```bash
node --check <edited .js files>
node tools/audit-tools/strip-comments.js --check                     # documentation-only; omit --check after source edits
npm --prefix ZoeW run typecheck                                # builds the referenced app project, not the empty solution config
npm --prefix ZoeW run lint
npm --prefix ZoeW test -- tools/audit-tools/zoew/tests/<files of the area>          # never the whole suite: CI runs it
M=$(ZOE_MEASURE_ONLY=1 bash tools/audit-tools/run-all.sh | tail -1)    # then the checkers of the area: (cd "$M" && node tools/audit-tools/<x>.js)
git diff "$BASE_REF" -- ZoeW/src ZoeW/public ZoeKeyGen | grep '^-'   # unexplained deletions = regressions
```

Apply non-negotiable rules 6 and 8 for version scope and the history entry; documentation-only work never needs an app bump.
`version-check` · `version-bump-scope` · `doc-scope-test` run on the measure tree, never directly on the repo (they fail
falsely there); `doc-scope-test` also needs `ZOE_REPO_ROOT=<repo>` (the measure tree has no `tools/audit-tools/zoew/tests`). Repository-level guards are the reverse: they read the source checkout through the `*_APP_DIR` variables `run-all.sh` exports as the repo (`ZOEWSUITE_APP_DIR` · `REPOCOVER_APP_DIR` · `VERSIONSCOPE_GIT_DIR` · `DOCSCACHE_APP_DIR` · `SECURITYGUARD_APP_DIR`) ➜ by hand, run `security-guard-test` and `repository-file-coverage` from the repo root or set that variable; inside the measure tree without it they report false floor failures. Follow the publication and CI conditions in Step 0.
If the audit build stops before browser prerender, its generated source view is incomplete: name that limited input and each failed or unrun stage, not a full measure-root PASS.

### ⛔ Impact verification — end of every task (user request)

| # | Question | How |
|---|---|---|
| 1 | What was deleted? | `git diff "$BASE_REF" -- <shipped dirs> \| grep '^-'` — every line explained |
| 2 | How much existing code changed? | `git diff "$BASE_REF" -U3` — separate new code from edits to old code |
| 3 | Who uses what I changed? | `grep` every user of changed shapes/return values/fields |
| 4 | Did behavior change? | run the function **before** (`git show "$BASE_REF":<file>`) and **after** in `vm` on the same cases |
| 5 | Can a new hot-path helper throw? | run it on `undefined` · `null` · `NaN` · object · array |
| 6 | Shared helper? | `error-reporting.js` · `license-verify.js` ship in both apps ➜ bump both |

Green `run-all.sh` is not the answer — step 4 is the strongest proof.

---

# ⚠️ Expected error patterns — don't "fix"

- `"<X> timed out"` — intentional `withTimeout()`; the Error is built synchronously at the call site.
- `permission_denied` at `repoRerunTransactionQueue` / reconnect — offline transactions replayed after auth/rules changes.
- `"Daily/Monthly revenue underflow clamped to 0"` — safety net (frequent for one day/month ➜ suspect duplicate deduction).
- "⚠️ ទិន្នន័យនេះលែងមានក្នុងប្រព័ន្ធ!" — item gone on the server (frequent ➜ check the device clock).
- `ReferenceError: WebAssembly is not defined` from HeadlessChrome on deploy-preview hosts (`<hash>--zoew.netlify.app`) — a
  crawler without WebAssembly; `noteScanEngineLoadFailed()` reports it once per page. Investigate only from a real device.
- False positives: `ResizeObserver` (guarded) · `navigator.credentials` (`biometricPlatformAvailable()` + `try`) ·
  `crypto.subtle` (absent only where the app can't run).
- `waitForZXingThenInitScanEngine()` uses the raw clock on purpose.
- All 8 ZoeW `setInterval` timers run while hidden ⛔ never add a `document.hidden` gate (exception inside a cycle:
  `probeDatabaseLivenessIfIdle()` skips while `hidden`; `noteShopDevice()` sends no Supabase device heartbeat while `hidden`; the Sign outbox wakes and refreshes its view but starts network jobs only while visible, unlocked and online, or on native Android inside its background window (Durable Sign queue row)).
- `revenue-fuzz` doesn't cover "7 days + mixed parcel" — `partial-pickup-cleanup-test` does.
- ZTO ⛔ no global circuit breaker (`ZTO_AUTH_EXPIRED` is already `noRetry`).

---

# 📖 References

| Need | File |
|---|---|
| Rules | this file · [`.claude/rules/`](.claude/rules/) |
| Pending user verification · manual actions per version | [`docs/HISTORY.md`](docs/HISTORY.md) top section · part 1 |
| Why a rule exists · measured numbers · mutation results | [`docs/HISTORY.md`](docs/HISTORY.md) part 2 · [`docs/HISTORY-ARCHIVE.md`](docs/HISTORY-ARCHIVE.md) parts 9 · 7 · 2 |
| Find a checker's explanation | [`docs/HISTORY.md`](docs/HISTORY.md) 🔎 index |
| Vanilla era · React migration · older removed `CLAUDE.md` text | [`docs/HISTORY-ARCHIVE.md`](docs/HISTORY-ARCHIVE.md) · git history of `CLAUDE.md` |
| Usage of each app/tool | app and tool READMEs in their respective directories; other ZoeW guides in `docs/zoew/` |
| Checker catalog | [`tools/audit-tools/README.md`](tools/audit-tools/README.md) |
| ZTO Lookup setup | [`docs/zoew/ZTO-SETUP-KH.md`](docs/zoew/ZTO-SETUP-KH.md) |
