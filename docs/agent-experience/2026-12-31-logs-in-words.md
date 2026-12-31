# A log answers in words (2026-12-31)

- A stored reason or code (`EmailLog.error`, an automation step's `detail`) is for the database. A screen reads it through one
  rule and shows a sentence: `mailReason()` + `useMailText()`, `automations.stepDetail`. The unit test reads the **writers**, so a
  new code without words fails.
- Explain a figure on the page (`<details>`), never with a link to a file under `docs/`
  (`scripts/test/screens-explain-themselves.test.mjs`).
- A browser run in `unshare -n` has no DNS: a test that registers a webhook on `example.com` gets 400 there and passes outside.
- Two delayed test chains on one database copy produce failures that look real. Start one, by hand, after the build.
