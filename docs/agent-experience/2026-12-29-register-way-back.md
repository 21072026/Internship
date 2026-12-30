# 2026-12-29 — Registration keeps the way back

- **Every door to `/auth/register` or `/auth/signin` that has a page to return to uses `withTarget()`**
  (`src/lib/signInTarget.ts`). Registration confirms the address in another tab, so the target also stays in
  the browser and `/auth/verify` reads it with `peekSignInTarget()`.
- **A query parameter that names a record must not leave the demo.** `demoHandoff()` copies the query to the
  main site; anything pointing at a demo row has to be dropped there.
