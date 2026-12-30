# Refusals that travel in a redirect (2026-12-30)

- A route that answers with `?error=<code>` needs a reader for every code it can send. Compare the two
  lists: `grep -rn "NextResponse.redirect(" src/app/api` against the `params.get(...)` of the target page.
  Three `sso_*` codes and `/account?linked=` had none.
- `/auth/signin` sends a signed-in person straight home, so a flow started while signed in must not
  report its refusal there.
