# HANDOFF — PR 510 (ZoeW 2.50.301 · ZoeKeyGen 2.25.5) for **Claude Duet**

> Temporary file on the lab branch `claude/affectionate-archimedes-ifsvi4`, never merged. This file is the plan: it is newer than the two beside it.
> `HANDOFF-REFERENCE.md` = newest facts (code, labs, tools, lab settings, errors made). `HANDOFF-OLD.md` = older background. Read the reference before you touch code or start a lab.
> `$S` = your scratch directory · `$Q` = `$S/qa` · PR worktree = `$S/pr510` (local branch `claude/qa-second-pass`).

## 0. What the owner wants (their words, still active)

- «សូមបន្តការងារទាំងអស់ក្នុង PR 510» · deep QA of the whole ZoeW: UI/UX, touch, scroll, modal, focus, hardware scanner, money and barcodes on Firebase **and** Supabase.
- «មិនចាំសួរការសម្រេចចិត្តពីខ្ញុំទេ ៖ វាស់ឃើញកំហុស ឬចន្លោះ សូមកែឱ្យត្រឹមត្រូវ រួមទាំងឯកសារចាក់សោ។ ត្រូវស្វែងយល់ និង research ផលប៉ះពាល់ដល់ការប្រើប្រាស់មុនកែ មិនមែនកែតាម checker red/green ទេ។»
- «ផ្ទៀងផ្ទាត់ម្តងហើយម្តងទៀត រហូតស្អាត 2 ជុំជាប់គ្នាលើ commit តែមួយ។ កុំ merge រហូតដល់ខ្ញុំសរសេរ «Merge»។» — **the two clean rounds are your job** (0 of 2 done).
- «ការងារ … ត្រៀមការផ្ទេរការងារនៅសល់ទាំងស្រុង ទៅធ្វើក្នុង Claude Duet» — everything in section 3 is yours.
- Screenshots with the real font (Kantumruy Pro). Save to GitHub after every step. Answer in Khmer, short.

**Never** (CLAUDE.md and the owner): merge before «Merge» · force-push or rebase · push to a branch other than `claude/qa-second-pass` and `claude/affectionate-archimedes-ifsvi4` · write to a real Supabase, Netlify, Firebase, Sentry or ZTO (also not through connected tools; a Sign on the preview link is a **real** ZTO Sign) · skip, weaken or delete a test · empty commit to start CI · put an e-mail, token or shop data in a file, commit or comment (public repository) · touch the scheduled tasks «Morning brief» and «Heartbeat».
Khmer for commits, PR text, docs; English only for `CLAUDE.md`, `.claude/rules` and code names; no comments in shipped source; every test, lab and tool lives under `tools/audit-tools/`.

## 1. Start (a few minutes, repeatable, pushes nothing)

```bash
cd <clone of the repository>; git fetch origin claude/affectionate-archimedes-ifsvi4 claude/qa-second-pass main
mkdir -p <scratch>/hand && git archive origin/claude/affectionate-archimedes-ifsvi4 tools/audit-tools/zoew/qa-lab | tar -x -C <scratch>/hand
bash <scratch>/hand/tools/audit-tools/zoew/qa-lab/session-kit/bootstrap.sh <absolute scratch>
```
It rebuilds scripts, worktrees `pr510` · `mt` · `chk` · `mt2`, packages, fonts, Postgres, database emulator, Java 25 and the lab builds. Tried at the hand-over in a fresh clone: ready after about 45 s, all 19 checks of the lab `dropfile` passed from that copy. Read its output all the same. Then check yourself: `git ls-remote origin claude/qa-second-pass main`, the workflow runs of the head, `gh api repos/mengsroy-h/zoe-system/pulls/510`. If `main` is no longer `fbd944f`: merge it into the PR branch, renumber version/cache/`A<n>` after main's, rounds back to 0.

## 2. State on 2026-12-26 (13:35 UTC, second session)

| What | Value |
|---|---|
| PR 510 head | **`2e822bef`** = A991 (message when a row is busy with a price edit) + A990 repaired for the measure root (before it: `d9cd4750`, `a65753b2` A989, `b6279dd1` A987–A988, `2256e7b4` A985–A986, `59ed447` A984 = green in all 4 workflows) |
| CI | `2e822bef`: **all 4 workflows green** (Registration `51947606567` · Audit `51947606595` 8/8 · F03 `51947606573` · Android build check `51947606606`); the CI line of the PR text is ticked |
| Versions | ZoeW `2.50.301` / `zoew-v565` · ZoeKeyGen `2.25.5` / `zoekeygen-v177`. `main` = `fbd944f` (2.50.300 / `zoew-v564`, 2.25.4 / `zoekeygen-v176`), already inside the PR branch |
| Findings | A858–A991 fixed, each in `docs/HISTORY.md`; **next free id A992** |
| Manual steps of the PR | no database rules, no SQL. A977 and A982 change a Function (Netlify + Supabase Edge bundle), deployed automatically at the merge. A961 changes Java ➜ a **new APK** must be installed |
| Whole diff | 392 files, about +21 700 / −1 700 lines (`git diff origin/main...HEAD`) |
| Clean rounds | 0 of 2; round 1 on `2e822bef` since 12:27 UTC in three lab runs A (round-x + round-d rows, `51947616737`), B (round-n, `51947628437`), C (round-c, `51947640943`), rows in `rounds/r1-{A,B,C}.txt` (seeds +2000). Lab flaws found and repaired, their rows run again: `midtap firefox` (a waiting scanned code opened its window between two cleaning steps) ➜ `rounds/r1-fix.txt` run `51949140982`; `pages android` (the lab took a row's «✕» for the closer of the dialog) ➜ `rounds/r1-fixc.txt` run `51949445409` 3/3 clean; `shiftios iphone` (a parcel arrived while the list still sent scroll events; the app waits 150 ms on purpose) ➜ run `51951278892` 3/3 clean; `days supabase seed 121` (the lab moved the phones' clocks before every server process had the new time) ➜ run `51952503813` 3/3 clean; `storm firefox seed 2804` (a parcel refused at step 7 waited in the list of scans, the lab pressed «បញ្ចូល» for new parcels and did not expect the old one) ➜ run `51954054534`. `bash $Q/poll.sh <seconds> <run>…` prints one line per run and every red row that `$Q/known.txt` does not explain. Round 2 = `rounds/r2-*` (seeds +3000), not started. Done for round 1: `related.sh` 574 files / 12 458 tests, `textread.sh` 5 831 tests (180 skipped, 8 browser files run on Actions), whole diff reread. Done for round 2: whole app diff reread again from `domain` to `sw`, styles, Functions, ZoeKeyGen, Java, `.github`, guide, rules and every deleted test line: nothing found |
| Lab branch | PR head + `tools/audit-tools/zoew/qa-lab/`. Save with `bash $Q/savekit.sh`, then `bash $S/labwf/backup.sh "<Khmer message>"` (pushes at once, no help option) |

## 3. What remains, in this order

**3.1 CI of the head.** `gh api "repos/mengsroy-h/zoe-system/actions/runs?branch=claude/qa-second-pass&per_page=6"`; red job: `gh api repos/mengsroy-h/zoe-system/actions/jobs/<id>/logs | grep -aE "● ចប់.*FAIL| × "`. When green, tick the CI line of the PR text (copy the live body, change it, `gh api -X PATCH …/pulls/510 --input <json>`).

**3.2 Open measurements: finished** (Android copy on both backends incl. installer with app lock, push for another person, first CAMERA question; moved clock; `upgrade`; all 47 windows read by eye; functions without a lab are covered by unit tests). A container without Chromium runs every browser lab on Actions: `droid`, `terms`, `dropfile`, `fingerlist` and the 14 Vitest files that need a browser are the rows of `round-d.txt`.

**3.3 Final checks on the final head** (no code change after them):
- `bash $Q/related.sh final fbd944f` (all Vitest files that depend on the PR's source) · `bash $Q/textread.sh final` · `bash $Q/pre2trees.sh "<area checkers>"` · typecheck, lint, `strip-comments.js --check`.
- 22 emulator checks: `bash $Q/emu25.sh "emu/<name>,…" <tag>` (Java 25; names in the reference). The 8 `emu/import-native-I100-*` stop at `PREFLIGHT_FAILED` in a container; CI runs them.

**3.4 Two clean rounds on one unchanged head.** One round =
- (a) the whole diff reread as if it were wrong (money, barcodes, recovery, locks, texts, deletions: `git diff origin/main -- ZoeW/src ZoeW/public ZoeKeyGen | grep '^-'` explained);
- (b) all 4 workflows green on that head;
- (c) labs on Actions: `round-n.txt` (185 rows, Safari + Firefox) · `round-c.txt` (182, Chrome) · `round-x.txt` (178 rows added since: Sign stumbles, connect key, sign-in server, page exit, storms, races, second-phone delay, Cookie 🩺). Start: `python3 $S/labwf/gen.py <abs out.yml> $S/labwf/round-n.txt 20`, then `bash $S/labwf/push2.sh <abs out.yml> HEAD`; read with `bash $Q/actsum.sh <run id>` and `bash $Q/labpart.sh <run id> "<file pattern>" 40`. Wait for one round before the next (one push cancels nothing on the PR branch, but the lab branch holds one workflow at a time);
- (d) `round-d.txt` (33 rows) on Actions where no Chromium is installed, else local: `droid` and `terms` (Android copy), `dropfile` (Chrome only: `LAB_DEVICES=pc-chrome;pc-1920`, 38/0), the CDP labs `touch pages turn twice bio printcut tapqueue khbatch ptr fingerlist`;
- (e) money and barcode with **new seeds** on both backends: on Actions `python3 $S/labwf/seeds.py $S/labwf/round-x.txt <out> <add>` gives the same rows with other seeds (round 1: +2000, round 2: +3000); local: `P=1 LAB_DIST=lab-new bash $Q/race.sh 16 supabase:<seed> firebase:<seed>` and `P=2 LAB_DIST=lab-new bash $Q/storm.sh 12 firebase:<seed> supabase:<seed>`; `restday` with `LAB_OPS=…` (phone dies at write n) on both.
Any fix ➜ count back to 0. Every red row is either an app fault (fix) or explained and repaired in the lab and rerun.

**3.5 Final report to the owner in Khmer** (section 6 lists what it must say), then wait for «Merge».

**3.6 After «Merge»:** squash to **one** commit on `main` ➜ check Netlify versions of both sites, the Supabase Edge deploy of `zto-order-detail`, the APK Release `zoew-android-v2.50.301`, CI on `main` ➜ delete the PR branch and the lab branch (its older commits hold an e-mail name) ➜ remove the helper worktrees.

## 4. When you find a fault

Reproduce it in the real app (lab) ➜ search the history (`rg` in `docs/HISTORY.md`: it may be an owner decision) ➜ think through daily use on phone, PC, both backends, slow and lost internet ➜ failing test first (must fail on the unrepaired commit) ➜ smallest correction ➜ typecheck, lint, strip-comments, `related.sh`, area checkers, emulator checks if a Firebase path changed ➜ `docs/HISTORY.md` part 1 (text + manual check) and part 2 (`A985`…), index with `python3 $Q/histindex.py --write` (it prints missing rows; add them by hand in sorted order) ➜ a line in `tools/audit-tools/repository-file-coverage.json` for each new file ➜ rule line in `.claude/rules/` when a rule changes ➜ Khmer commit ➜ push ➜ PR text. Locked files (`zto-lock.test.ts`, `forbidden-zone-lock.test.ts`): only for a measured fault, then new sha256 in `LOCK` + record. The versions stay as they are (this PR is not released yet). A HOLD of the current protocol stays a HOLD unless an authoritative receipt decides it.

## 5. Reds that were no app fault (do not chase them again)

Playwright's Safari/Firefox are not installed locally ➜ Actions only · `shiftios OLD=2` is a negative control · a lab without a `TOTAL` line counts as red in Actions (list in the reference) · pretend camera picture can freeze in WebKit (`camfreeze` proves it without the app) · `closetwo` and `pricecut` must be split into one case per job · 409 `conflict` of the sign-in server may be answered once only · parcels saved through the scan queue have locker `N/A` · two taps closer than 450 ms are one tap on purpose · on a phone without Palm a restore in Palm mode is refused on purpose · the pretend slow line swapped messages (repaired in `net.mjs`, `lagorder.mjs` must print «swapped 0») · CDP `dragCancel` and Khmer file names do not reach the page · container-only failures: keyboard check, Supabase `.pg.test.ts` without `SUPABASE_PG_BIN=/tmp/zoe-lab-pg/native/bin`, the 8 import preflights · tests that needed a fast machine were repaired (hash speed, timers); a new one of that kind is a test fault, repair the test's waiting, never its assertion.

## 6. What the final report must say

- What changed: A858–A984 in plain words, grouped (scanning, touch/Back, money and barcodes after a cut, app lock, lists and bin, slow or lost internet, full phone, Sign and connect key, 🩺, texts and colours, import on PC); ZoeKeyGen 2.25.5 = start and reconnect only (A973/A974).
- What the owner does: install the new APK · checks on real phones (list in `docs/HISTORY.md` part 1 «សកម្មភាពដោយដៃ») · after «ភ្លេច PIN» enter the connect key again · let the ✍️ list finish before changing a shop's connect key · Cookie restore needs the three env fields of `docs/zoew/ZTO-SETUP-KH.md`.
- Owner decisions refined by measured faults: A546 (C04), A842/A847 ➜ A965; A606/A647 ➜ A967. Locked files changed: A926–A930.
- For their decision only: purge traffic (≈ 2 MB per purged row with 3000 bin rows ➜ ≈ 240 MB/day at 100 parcels/day); Firebase saves 2 parcels in 10–11 s at 300 ms delay and ≈ 40 s at 1200 ms, Supabase in 0.5–1.1 s; printers B21 and D11 never confirm a page.
- **Left on purpose**, one line each — the list «Candidates (task #4)» in the reference, plus: a file dropped outside the import window is the browser's own business · 🩺 «Cookie មិនទាន់ដែលប្រើ» after a ZTO renewal (not reachable today) · accepted scanner limits (HISTORY A888 and the reference).
- CI reds of the branch that were test faults, and the A962 speed fault CI caught (list in the reference, point 13).
- A976 rests on Supabase's own pages: [HTTP status codes](https://supabase.com/docs/guides/troubleshooting/http-status-codes) · [sessions](https://supabase.com/docs/guides/auth/sessions) · [Auth error codes](https://supabase.com/docs/guides/auth/debugging/error-codes).

## 7. Traps

- Container restart kills background work, files stay: `setsid nohup … &`, results to a file, save to GitHub after each step.
- Never edit a tree while a checker works in it: sync a helper tree with `bash $Q/sync.sh <chk|mt|mt2>`. Only one emulator run or `money-guardian` at a time. Database labs and the shifted tests not together.
- `backup.sh` and `push2.sh` write the commit trailers of the ended session: put your own session's lines there first.
- A push cancels the running CI of the PR branch. Commit with `git add -u` or explicit paths in `pr510`, never `-A` (the labs lie inside).
- Changed function that calls a new one ➜ checkers that cut functions out of the source break: `rg -l '<function>' tools/audit-tools` and run each.
- `doc-scope-test`: no version or date in the rules, no comparison with older versions in app text, exact HISTORY index, «📌» ≤ 80 lines and 20 000 characters (it is nearly full).
- Lab scripts and lab rows: names, settings and expected results are in `HANDOFF-REFERENCE.md` sections 3 and 5.
