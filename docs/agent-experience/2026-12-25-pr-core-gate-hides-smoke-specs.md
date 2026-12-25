# 2026-12-25 — A green PR gate does not run most `@smoke` specs

- #4251 added a "?" help tip to the partner's commission-terms card. The `@smoke` spec that asserts
  "no button in this box" went red on `main` only: a PR runs the CORE subset (`E2E_SCOPE` in
  `e2e.yml`), the push to `main` runs all of `@smoke`. When you change a screen, run the specs that
  name its `data-testid`s locally (`grep -rl '<testid>' e2e`).
- `page.goto('/same/path#anchor')` on the page that is already open is a same-document navigation:
  nothing reloads and React state (a search filter, an open dialog) survives.
- Several specs at once against a cold `next dev` time out in the sign-in helper while routes
  compile. `npm run build`, then `CI=1 npx playwright test <specs> --retries=0`, ran 20 tests in 47 s.
