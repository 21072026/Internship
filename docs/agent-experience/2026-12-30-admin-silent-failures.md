## 2026-12-30 — admin screens that hide a failed read (#4568, #4588)

- **Walk every page once per product and per width, with a script, before reading code.** 94 admin
  pages × (InternCRM, marketing) × (1280, 390) took under two minutes against `next start` and the demo
  data: console errors, 4xx answers, sideways overflow, several `<h1>`, unnamed buttons, repeated
  requests, `{placeholder}` left in the text. Then a second walk with all `GET /api` answering 500
  finds the screens that show "none" instead of an error.
- **An editor that loads its value needs its Save disabled until the value is there.** The
  safeguarding card swallowed a failed load and offered Save on an empty form: one click would have
  replaced every keyword with none. Grep for `.catch(() => {})` next to a `PUT`.
- **`usePanelData()` / `useOptions()` + `<OptionsError>` instead of `fetch(…).catch(() => {})`.** An
  empty picker reads as "there are none".
- **Export `CI=1` in the same command as `npx playwright test`.** Without it the config starts
  `next dev`, which overwrites the production build in `.next`.
- **Never run a build beside `tsc` or a test run** in the 15 GB container: one of them is OOM-killed.
- **A spec that needs a paid feature creates its own organization with `plan: 'ENTERPRISE'`.** The demo
  database has one, CI's empty database does not.
