# 2026-12-30: values as people type them

Imports, duplicates, phone numbers, addresses and e-mail domains (#4566 to #4595).

- **A validator can block a whole form over a field nobody touched.** An import had stored `030/1234567`,
  the profile form refused it, and nothing on the profile could be saved. Test a form with values the
  other doors (import, apply, mentor entry) accept.
- **`'İ'.toLowerCase()` is two code points.** Never compare typed text with `toLowerCase()`; use
  `plainTextKey()` for equality and `searchWhere()` / `matchesSearch()` for search.
- **An unrounded Excel number can look like a thousands group** (`45.225`). `numberText()` reads a cell as its
  format shows it. Any new reader of workbook numbers goes through it.
- **A line that appears on blur moves the button being pressed,** and the click is lost. Show such a hint when
  typing pauses (`EmailInput`).
- **A wrapper around `Input` escapes source-scan tests** that look for `<Input`. `affected-specs` does not list
  those scans either: run all `e2e/*.unit.spec.ts` before pushing a UI change (under a minute, no browser).
- **Mass failures locally:** look for "Can't reach database server" first. MariaDB in the cloud container stops
  between turns, and an old local schema gives 500s on one route (`npx prisma db push` on the local database).
