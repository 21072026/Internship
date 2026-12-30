## 2026-12-30 — CI watchdog: specs left stale by new confirm dialogs (#4569)

- **When you put `confirm()` in front of an existing button, look for every spec that clicks it.**
  #4569 did this on about a dozen surfaces. `admin-history-edit` and `cv-upload` clicked the button
  by its label ("Delete"), are not tagged `@smoke`, and were not named by `affected-specs`, so the
  merge was green. `admin-history-edit` then failed on an unrelated PR (#4596). Search the button's
  `aria-label` and text, not only its test id, and use `acceptConfirmDialog()` from
  `e2e/helpers/confirm.ts`.
- **To run specs locally, build first and run with `CI=1`.** Against `next dev` the first compile of
  each route took longer than the 15 s `waitForResponse` and looked like a test failure. Against
  `npm run build` the same specs ran in 2–5 s. Export the `.env` values into the shell too: the spec
  helpers use Prisma directly. A run cut off by `timeout` leaves its mock servers on their ports,
  and the next `CI=1` run then refuses to start.
