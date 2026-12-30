# 2026-12-29: a target that survives leaving the sign-in page

- `?callbackUrl` only reaches ways of signing in that stay on `/auth/signin`. SSO, social sign-in and
  mailed links finish on `/auth/sso/complete` or `/auth/magic/complete`; those read `takeSignInTarget()`.
  A new way in has to do the same.
- A mailed link opens in another tab, so the note is in `localStorage`, not `sessionStorage`.
- Refusals return to `/auth/signin?error=…` without a target. Anything that resets state on that page has
  to leave it alone when `error` is present.
