# 2026-12-29 — First steps and pages that can be found

- **A new way of signing in must read `takeSignInTarget()`** (`src/lib/signInTarget.ts`). SSO, social and
  mailed-link sign-in leave the page, so the asked address is kept in the browser for 30 minutes and read once.
- **A public page that exists only by link is not found.** When a page can be published, add it to
  `src/app/sitemap.ts` and `isPrefixablePath()` in the same change. The list and the page must resolve the
  tenant with the same function (`employerOrgId()`), or the sitemap names pages that answer 404.
- **Walk the first day with an empty account per role.** Demo data hides every missing first step.
- **Do not assert on a form field that disappears when the API refuses the id.** Read the served page instead
  (`e2e/terminology.spec.ts` was red on a slow runner only).
