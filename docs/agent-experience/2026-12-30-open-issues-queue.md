## 2026-12-30 — finishing open issues, several branches waiting on one another (#4238, #3475, #2286, #1577, #1515)

- **Write the test before the fix and run it against the old build.** For access rules this
  turned a suspicion into a list: 20 open paths for a programme admin, 10 writes for an
  observer, 13 more on the hiring side. `expect.soft()` lists them all in one run.
- **Server-rendered pages skip every API guard.** After the routes were clean, the account page
  (`loadCompanyDetail()`) still listed other programmes' people. When you close an access gap in
  `src/app/api`, also grep the `page.tsx` files that call `prisma.` or a `load…()` helper.
- **Rehearse a queue of waiting branches on current `main`.** Cherry-pick them in order in a
  `git worktree`, then run tsc, the CI checks and one build. It found a conflict that had stopped
  CI on the open PR, and two checks (`check:erasure-coverage`, `sanitize-coverage`) that were
  added to `main` after the branch was written.
- **`next build` needs more than a 4 GB heap now.** With `--max-old-space-size=4096` it dies in
  the type-check worker; CI uses 7168 or 8192. Never run it beside `tsc` or a sharded e2e run on a
  16 GB machine: the timeouts that follow look like flaky tests.
- **`visual-regression.spec.ts` fails in the web container** because the system fonts differ from
  the runner's. Look at the diff image first: the same text with other letter widths is the font.
