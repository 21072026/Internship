# 2026-12-29 — The mentor's application link

- **List the public forms from the routes, not from the pages you know.** `POST /api/apply` was the one
  public form without `looksAutomated()`, and the only one that opens an account and mails a typed address.
- **A spec that fills a public form must wait 3.2 s before it sends.** The filter answers "ok" and drops the
  submission, so the page shows success and only the database check fails.
- **An error at the top of a long card is invisible on a phone.** Put it beside the button that caused it.
