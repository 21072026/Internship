# 2026-12-29 — Links on a language URL

- A language prefix is only as good as the links behind it. `/de/pricing` was fine on its own and its
  body still sent readers to `/signup`. Crawl each language's HTML and list same-site hrefs without
  the prefix; `e2e/public-link-language.spec.ts` now does.
- `usePathname()` cannot supply the prefix: on the server it returns the rewritten path, in the
  browser the visible one. Pass the language down from the server instead (`UrlLocaleProvider`).
