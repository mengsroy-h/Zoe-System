---
paths:
  - "**/*.md"
  - "ZoeW/public/{announcements.json,guide.html}"
---

# Documentation, rule files and history

> One area of [CLAUDE.md](../../CLAUDE.md): the rules for every task live there, and its map says when to read this file.

## README and usage docs

**README files describe **usage only**.** Every README has **5** sections in order:
**កំណែ · មុខងារ · របៀបប្រើប្រាស់ · ប្រព័ន្ធសុវត្ថិភាព · អាជ្ញាប័ណ្ណ**. ⛔ No bug history or per-version notes. Never copy
assertion counts into a README. Checked every round: root · `ZoeW/` · `ZoeKeyGen/` · `tools/audit-tools/` ·
`tools/zto-cookie-sync-windows/` (and `README-ANDROID-KH.md`) · `tools/firebase-provision/` · `tools/money-check-windows/` ·
`tools/supabase-migrate/` · `tools/firebase-backup/` · `tools/zto-import/` (and `google-sheets-api/`) · `supabase/` ·
plus two usage docs without the 5 sections (content rules apply): [`docs/zoew/ZTO-SETUP-KH.md`](../../docs/zoew/ZTO-SETUP-KH.md) ·
[`docs/SELF-HOSTED-RUNNERS.md`](../../docs/SELF-HOSTED-RUNNERS.md) (in root `docs/`; the root `docs/` exception covers only the two
history files) — the README list is derived from real dirs. A stale README is a wrong
document. ⛔⛔ **Scope is every `*.md` file in the repo**: bug history lives only in `docs/HISTORY.md` and
`docs/HISTORY-ARCHIVE.md` — `HISTORY.md` = React era (all new entries) · `HISTORY-ARCHIVE.md` = vanilla era + React
migration + history moved out of `HISTORY.md` (read; new entries never go there) · no third history file. Exceptions:
root `docs/` (history files), `CLAUDE.md` and `.claude/rules/`
(rules only — rule 12). ⛔ `docs/zoew/` is not an exception. Usage docs describe current operation, not bug-version
narratives or dated requests/measurements. Current-version tables and installation requirements must match their real sources.
File lists are derived from real dirs. Guard: `doc-scope-test.js`.

## Rule files and history

**`CLAUDE.md` and `.claude/rules/*.md` hold only rules and prohibitions.** `CLAUDE.md` = what every task needs (≤ the size `doc-scope-test`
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

## The archive is an index

- `docs/HISTORY-ARCHIVE.md` keeps one heading per old entry, the guards it names and a line range; the full text stays in git at the commit named at its
  top (the commands to read or search it are there). ⛔ Never paste full entries back into it.
- Moving an entry out of `docs/HISTORY.md`: keep its `###` heading in the matching archive part, add `<sha>:docs/HISTORY.md L…–…` with a commit that is
  already on `main`, then the guard names in backticks (the 🔎 index reads them). `doc-scope-test` caps the size.
