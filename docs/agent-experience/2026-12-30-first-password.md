# After the "set your password" mail (2026-12-30)

- A refusal code an API returns "so the page can say so" is worth grepping for on the page: `sso_required`
  from `GET /api/auth/reset` had no reader, and `/auth/signin?reset=true` had no notice either.
- Where a person lands after signing in is `homeAfterSignIn()` (`src/lib/homeAfterSignIn.ts`); three pages
  had written the sales exception by hand.
- A page that spends a link on load must tell "no answer" from "refused": the link is still good.
