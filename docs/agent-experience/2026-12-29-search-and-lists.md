## 2026-12-29 — search and list screens (#4300, #4327, #4330, #4333, #4340, #4355)

- **`contains` on `utf8mb4_unicode_ci` is not one rule.** `ü = u` and `ş = s` hold, `ı = i` does not, and `ß = ss`
  holds for `=` but not inside `LIKE`. That is why a search helper builds spellings (`src/lib/searchText.ts`)
  instead of trusting the collation.
- **`NOT { column: value }` drops NULL rows in MySQL.** "Everything that has another owner" read first and compared
  in code is shorter than the `OR [{ null }, { not }]` form, and also gives the ids for the audit entries.
- **A bulk insert is the test for stable paging.** `createMany` gives every row one timestamp; page through it and
  compare the set of ids with the count. A list ordered by `createdAt` alone can fail it, an `id` at the end cannot.
- **One worktree writes, the other serves.** `next start` in the main checkout, the next change in `/tmp/wt` with
  `node_modules` symlinked. Do not edit a worktree while `next build` runs in it: webpack reads files late, and the
  build is a mix of two states.
- **A module under test by `node --test` imports its siblings relatively** (`./listSort`): the resolver helper adds
  the extension, it does not know `@/`.
