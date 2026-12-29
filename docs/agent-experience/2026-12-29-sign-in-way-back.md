# 2026-12-29: the way back after signing in

- A server layout knows neither the path nor the query of its request. The middleware passes both on
  (`x-locale-path`, `x-request-search`); a page that needs a session writes
  `redirect(await signInHere())`, never a bare `/auth/signin`. A unit spec fails on a new bare one.
- Layout and page of one route render in parallel, and whichever redirects first wins. Both need the
  same target, or the way back is there only sometimes.
- A spec that signs a second person in on the same page object races with the first one's session poll.
  Use a new browser context.
- These specs are red against a hand-started server without the variables of `playwright.config.ts`,
  whatever the change: Teams, SSO logout, Google Calendar, the postal campaign (`MARKETING_OPERATOR_*`).
