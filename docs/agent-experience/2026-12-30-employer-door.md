# Employer sign-up as a public page (2026-12-30)

- A page is language-addressable, in the sitemap and in llms.txt only through `PUBLIC_ROUTES`
  (`src/lib/publicRoutes.ts`). `/for-companies/signup` was linked from three places and in none of them.
- When a self-service way is added, search the older copy that says "we open the account" / "talk to us":
  the pitch kept denying a sign-up that had existed for weeks.
- `grep -L PublicShell` over the pages in the sitemap finds public pages without header and footer:
  `/projects/<id>` was one, because it also serves signed-in teams with a bar of its own.
- Reading the session in a route listed in `scripts/route-auth-baseline.json` turns `check:route-auth`
  red until the entry is removed, even when the route stays public. #4728 merged that way, because
  `Lint · Typecheck · Build` is not a required check: run every `check:*` before the push.
