# 2026-12-01 — CI watchdog: a popover that closes on scroll vs. Playwright's auto-scroll

- **A menu that closes on any `scroll` (capture) races Playwright's click.** When the target
  sits under a sticky column, `click()` scrolls the box, gets "intercepts pointer events",
  and scrolls again. The last scroll event can fire *after* the click has opened the menu,
  which closes it again, so the next click waits on an element that is "detached from the DOM".
  Fix in the test: scroll the trigger clear yourself, wait two `requestAnimationFrame`s,
  then click (`openColumnFilter()` in `e2e/affiliate-admin-list-filters.spec.ts`, #4044).
- **The dev server hid it.** The test passed under `npm run dev` and failed only on a
  production build. Reproduce with `npm run build` and then `CI=1 npx playwright test …`
  (`CI` makes the config run `npm run start`). The build takes about 10 minutes in this container.
- **The CI trace is reachable without the GitHub UI.**
  `gh api repos/<o>/<r>/actions/artifacts/<id>/zip > a.zip` works for `playwright-report-*`.
  The traces are `data/*.zip`. Read the `before`/`log`/`input` events in `<n>-trace.trace`
  with a few lines of Python; that is where the "intercepts pointer events" retries showed up.
- `gh api` (REST) works in this environment even though the routine prompt says to use the
  `mcp__github__` tools. Those tools were not available here.
- Playwright 1.65 wants browser build `-1255`, while `/opt/pw-browsers` ships `-1243`.
  `ln -sfn chromium_headless_shell-1243 chromium_headless_shell-1255` (and the same for
  `chromium-`) is enough.
