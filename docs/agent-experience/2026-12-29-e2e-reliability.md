## 2026-12-29: failures that a retry or a green check hid (#4460, #4464)

- **"The server answered right and the screen stayed old" is a product bug, not a flaky test** (#4460). Open the
  trace's network log and read the `?_rsc=` response that follows the write. If it carries the new value, React lost
  the update (facebook/react#36134, patched in `scripts/react-dom-ping-loader.cjs`). Two specs failed this way
  (`mentoring-agreement-kickoff`, `inbox-filters`).
- **A green gate can fail every first attempt** (#4464). Playwright prints `N flaky` and exits 0. After a change to
  `e2e/support/test.ts` or `playwright.config.ts`, read that line in the job logs, not only the check's colour.
- **A context shared between tests belongs in `beforeAll`.** One that a test opens is closed when that test ends.
- **Several pull requests that are green alone can break `main` together**; it happened twice that day. Merge the
  current `main` locally and run tsc before a late push.
