# 2026-12-29: splitting emailService.ts

- A split of a hot 7,400-line file is best written as a **script**, not by hand: it moves each
  top-level declaration verbatim, computes the imports and refuses an unmapped name or an import
  cycle. When another PR lands first, reset to `main` and run it again instead of merging.
- Guards that count per file path (`notify-baseline.json`, `tenant-queries-baseline.json`,
  `check-mail-dictionary.mjs`) must keep their **total** across a move. A smaller total means the
  guard went blind, not that the code got better. That is how `check:tenant-queries` was caught
  treating an imported helper near the top of a file as a tenant filter; it now ignores imports.
- Specs that scan the mail service's source read it through `e2e/support/mailServiceSource.ts`.
