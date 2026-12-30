# 2026-12-31 — The demo from the company's side

- **A path list cannot refuse a file on a route that also takes text.** The demo's middleware
  sees the address, not the body, so messages, support and announcements took files from
  anonymous visitors. The route itself asks `demoFileRefusal()`; `check:demo-blocklist` now
  derives the routes from `formData()` instead of a hand-kept list.
- **A refusal without a `code` reads as a missing permission.** `apiFailure()` words a bare
  403 as "no permission". Anything the middleware refuses needs a code and a sentence in
  `apiErrors.codes`.
- **Nothing travels to the demo but the address.** It is another host: no cookie, no
  referrer page. Language is the path, the side is `?role=`; `demoUrl()` takes both.
- To try the demo locally: push the schema to a database of its own, `node prisma/seed-demo.mjs`,
  then `DEMO_MODE=true npm run start` over a normal build.
- **Walk the demo in every role after a feature lands.** The first-visit redirect to the
  mentor's profile wizard had swallowed the demo mentor's dashboard, and the inbox, calendar and
  news were empty although each screen worked. `scripts/demo-fidelity.json` now pins them.
- **Seed rows must stay inert.** A seeded meeting needs `reminderLeadMinutes: 0` and
  `feedbackAskedAt`, a seeded unread message needs `digestedAt`, or a topic environment mails.
- **Test a phone fix at 320 px and by `scrollWidth`.** Moving the overflowing link looked right
  at 390 px; the assertion showed that the step line itself was still too wide.
