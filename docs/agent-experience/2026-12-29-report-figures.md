## 2026-12-29 — reports and analytics that agree with the records (#4274, #4273, #4326)

- **A hand-over makes two rows of one deal, so every count of relations needs a chain rule.** Stock
  counts use `CURRENT_LINK_WHERE`, arrivals use `FIRST_LINK_WHERE` (`src/lib/dealChainWhere.ts`). A
  win-back (`ENDED_CHURNED` predecessor) is a new deal in both. A new count without one of them is
  too high as soon as a tenant hands records over, and no seeded test notices.
- **Won and lost records stay `ACTIVE`.** "Open" is `status = ACTIVE` and a stage outside
  `finished` + `offPath` (`outcomeStageKeysFrom()`), never the status alone.
- **A new sales figure goes through `src/lib/salesOutcomeRule.ts`.** Its unit test compares it with
  `wonCountsByOwner()` / `lostCountsByOwner()`, so the report and the team page cannot drift.
- **Several changes in a row are faster in `git worktree`s.** Each has its own `.next`; symlink
  `node_modules`, copy `.env`, and test one build on port 3000 while the next one compiles.
  `src/i18n/scopes.generated.ts` is gitignored: copy it, or `tsc` fails in a fresh worktree.
