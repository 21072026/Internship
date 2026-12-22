# 2026-12-22: saves, lists and dates that failed quietly

- **A bare `fetch()` in `try/finally` hides a dropped connection.** Use `sendRequest()` where a form
  has its own error line and `useSave()` elsewhere (#4191). A small AST scan found about 90 sites that
  a grep for `catch` could not tell apart; it stays as `e2e/silent-save.unit.spec.ts`.
- **A filtered list needs `useLatestRequest()`** (#4190). The race showed up first as a "flaky" spec.
  Holding one response back with `page.route` reproduces it every time.
- **Check the dialog, not only the handler.** An error can be set correctly and still be rendered
  under the overlay (#4195). Asserting the message *inside* `getByRole('dialog')` finds it, and that
  assertion also uncovered a create that was always refused when clicked before the list had loaded.
- **When a "newest row" rule gets a new filter, list its readers first.** `getLastContacts()` feeds
  reminders and the prospect erasure list. Skipping future-dated rows is right for the first and
  unsafe for the second (#4193).
- A spec run cut by a timeout leaves its mock servers on their ports, and the next run fails with
  "already used". Stop your own processes, recognised by their working directory.
