# 2026-12-22 — Customer acquisition pass over both products (#4137, #4141, #4147)

- **Two marketing hosts locally.** Specs send `x-forwarded-host: marketing.example.test`, a browser
  needs a name that resolves. `MARKETING_HOSTS=marketing.localhost,marketing.example.test` in `.env`
  serves both; map `Organization.publicHost` to `marketing.localhost` for hand checks.
- **Specs that take over `publicHost` cannot run side by side.** `marketing-demo-form`,
  `marketing-demo-cta` and `marketing-price-list` borrow the same host in `beforeAll`. In parallel
  against one database they fail with "element not found" or a missing record, which looks like a
  product bug. Run them one after another.
- **Warm the routes with `curl` before Playwright against `next dev`.** A first compile takes longer
  than the 15–20 s waits, and the dev server may restart in between (`ERR_CONNECTION_REFUSED`).
- **`MARKETING` demo buttons ask `demoFormOpen()`**, never the vertical: a marketing host no
  organization claims has a closed form, and a button to it would be a dead end.
- **The enquiry's plan and topic live in the first line of the message** (`src/lib/inquiryPlan.ts`),
  because schema changes were on hold. If they get columns, parse nothing back: old rows stay text.
