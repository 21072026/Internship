# 2026-12-22 — sweeping the daily screens (sales, mentor, portal, company, shared pages)

- **Run a local spec set against a production build, not `next dev`.** `npm run build` (about 6
  minutes, types and lint included), then `CI=1 npx playwright test …`: Playwright starts
  `next start` itself. A set that needed over 30 minutes on `next dev` finished in under 3, and the
  "timeouts" it had shown (`waitForURL`, `waitForResponse`) were cold compiles.
- **Let Playwright start the server.** A hand-started `next start` lacks the mock endpoints and
  secrets `playwright.config.ts` passes in; the Slack and Google specs then fail with 401 / "not
  configured", which reads like a regression and is not one. After stopping a run half way, its mock
  servers (`e2e/support/*-mock.mjs`, ports 4599–4608) stay up and block the next `CI=1` run.
- **`next dev` grows to about 9 GB here;** `tsc` next to it gets one of them OOM-killed.
- **A page every role shares needs a frame decision, not a layout copy.** `RoleShell` draws only
  ADMIN / MENTOR / MENTEE, redirects anyone the 2FA policy holds, and has no menu for a lead of a
  vertical without mentorship. `SharedPageShell` holds those exceptions; use it for the next one.
- **`border-gray-50` had no dark counterpart** in `globals.css`, so row lines were near-white.
  `check:dark-mode` looks at backgrounds only: look at a dark screenshot too.
- **Moving a block off a page breaks readiness probes elsewhere** (`a11y-scan` waited for the full
  journey tracker on `/portal`). Grep the block's testids over all of `e2e/`, not just its own spec.
