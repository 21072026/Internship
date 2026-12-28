## 2026-12-28 — CI watchdog: the flaky line under an already-fixed red run (#4267)

- **Read the `flaky` line of a red run, not only the `failed` one.** The e2e-full run on `7ae02bb`
  had two failures, both already fixed on `main` by #4267, and one flaky test
  (`portal-archived-mentorship.spec.ts`) that nobody had looked at: a plain `page.goto` followed by a
  strict locator, i.e. the streamed-Suspense duplicate. `gotoSettled` is the fix.
- **Run local e2e checks against a production build, as CI does.** Under `next dev` three specs hit
  the 15–20 s timeouts while routes compiled, which looks like a regression and is not one. Build with
  `NEXT_SKIP_BUILD_CHECKS=1 npm run build`, then run Playwright with `CI=1` so its config starts
  `next start`. Passing `BASE_URL` instead skips the config's own server, and with it `MARKETING_HOSTS`.
