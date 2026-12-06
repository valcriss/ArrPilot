# ArrPilot contributor instructions

- Start from the linked issue and read the relevant [canonical chapters](docs/specifications/index.md), [acceptance criteria](docs/specifications/acceptance-criteria.md), and [backlog](BACKLOG.md). Do not treat provisional consolidation details as approved product rules.
- Follow [ARCHITECTURE.md](ARCHITECTURE.md). Keep transport outside application services, and keep domain code independent of databases, UI and HTTP clients. Use public workspace exports, strict TypeScript and checked input boundaries.
- Keep secrets out of logs, fixtures, clients and version control. Test only with fake Arr instances, isolated databases and controlled test destinations. Never use real accounts or instances for tests without a specifically authorized test scope.
- For UI, use [DESIGN.md](DESIGN.md), FR/EN copy, keyboard access and responsive tests. The maintainer must approve the fixture prototype before generalizing the design.
- Keep one coherent branch/PR per lot. Include requirement IDs, tests run and not run, limits, migration/security impact, and UI screenshots where applicable. Keep user-facing guides synchronized in French and English.
- Never bypass required checks, reviewers or branch protection. Never create a production tag, release or image without explicit authorization. Report blockers rather than calling an incomplete requirement done.
