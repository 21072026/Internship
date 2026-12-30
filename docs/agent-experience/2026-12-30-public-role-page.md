# 2026-12-30: a public page for each open role (#4565)

- Follow a public page's links **signed out**. The employer page looked complete, but every role on
  it ended at the sign-in form.
- A new public address family needs four places: `isPrefixablePath()` (language URLs, canonical,
  hreflang), `sitemap.ts`, `PublicLink` on every link to it, and a 404 for everything the rule hides.
- Structured data must be complete or absent. Google requires `addressCountry` for a `JobPosting`;
  the country is asked on the company profile instead of being guessed from the city.
- Content that was behind the sign-in gets its **own** opt-in, off for existing rows, before a search
  engine may read it. Reusing an earlier consent ("publish our page") widens it after the fact.
