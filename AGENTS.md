# Repository instructions

Read [CLAUDE.md](CLAUDE.md) before changing this repository, then open every file of [`.claude/rules/`](.claude/rules/) that its map names for the area you touch (only some tools load them automatically). Follow its canonical "Repository layout" rule: create project-owned tests, fixtures and audit helpers only under `tools/audit-tools/`, never in application or source directories. Keep each application README in its original application directory alongside source/build/runtime essentials; keep other product documentation under root `docs/`.
