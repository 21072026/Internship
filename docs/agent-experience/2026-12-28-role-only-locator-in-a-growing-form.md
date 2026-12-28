# 2026-12-28 — A role-only locator breaks when the form grows

- `form.getByRole('combobox')` meant "the type field" only while the interaction form had one
  `<select>`. #4264 added the call direction next to it (shown for `Call`), and two specs went red
  with a strict-mode violation. Neither spec runs on a PR, so the first signal was the scheduled
  full suite. When a shared form gets a new control, grep `e2e/` for role-only locators on it and
  use the field's own testid (`interaction-form-type`).
- Local repro on `next dev`: a first request to an uncompiled API route can pass the 15 s request
  timeout, more so with `tsc` running beside it. Rerun with nothing else on the CPU before
  reading such a timeout as a failure.
- A stress run that starts during a deploy measures the container swap too. Compare its
  `startedAt` with the "Swap production container" job before reading a p95 breach as a regression.
